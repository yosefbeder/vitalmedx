'use strict';
// v2.31 notifications on the phone (Web Push) — no libraries: VAPID (ES256) + RFC 8291 aes128gcm encryption with node:crypto.
// Every message the team bot sends to a person is also pushed to the phones/browsers where that person turned notifications on.
const crypto = require('node:crypto');
const D = require('./db');
const C = D.core;
C.exec(`CREATE TABLE IF NOT EXISTS push_subs(id INTEGER PRIMARY KEY, aid INTEGER NOT NULL, uid INTEGER NOT NULL, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, ua TEXT, created_at INTEGER NOT NULL, last_ok INTEGER, fails INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS platform_settings(key TEXT PRIMARY KEY, value TEXT);`);
const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

function vapid() {
  const r = C.prepare("SELECT value FROM platform_settings WHERE key='vapid'").get();
  if (r) try { return JSON.parse(r.value); } catch {}
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' }), pub = publicKey.export({ format: 'jwk' });
  const v = { d: jwk.d, x: pub.x, y: pub.y, pub: b64u(Buffer.concat([Buffer.from([4]), unb64u(pub.x), unb64u(pub.y)])) };
  C.prepare("INSERT INTO platform_settings(key,value) VALUES('vapid',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(v));
  return v;
}
const publicKey = () => vapid().pub;

function jwt(aud) {
  const v = vapid(), key = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: v.d, x: v.x, y: v.y }, format: 'jwk' });
  const h = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' })), p = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: process.env.PUSH_SUBJECT || 'mailto:admin@vitalmedx.app' }));
  const sig = crypto.sign('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' });
  return `${h}.${p}.${b64u(sig)}`;
}
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
// RFC 8291 / 8188
function encrypt(payload, p256dh, auth) {
  const ua = unb64u(p256dh), secret = unb64u(auth), ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const as = ecdh.getPublicKey(), shared = ecdh.computeSecret(ua), salt = crypto.randomBytes(16);
  const ikm = hmac(hmac(secret, shared), Buffer.concat([Buffer.from('WebPush: info\0'), ua, as, Buffer.from([1])]));
  const prk = hmac(salt, ikm), cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16), nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce), body = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const head = Buffer.alloc(21); salt.copy(head, 0); head.writeUInt32BE(4096, 16); head.writeUInt8(65, 20);
  return Buffer.concat([head, as, body]);
}
async function sendOne(sub, data) {
  try {
    const u = new URL(sub.endpoint), body = encrypt(JSON.stringify(data), sub.p256dh, sub.auth);
    const r = await fetch(sub.endpoint, { method: 'POST', headers: { 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'high', authorization: `vapid t=${jwt(u.origin)}, k=${publicKey()}` }, body, signal: AbortSignal.timeout(15000) });
    if (r.status === 404 || r.status === 410) { C.prepare('DELETE FROM push_subs WHERE id=?').run(sub.id); return false; }
    if (!r.ok) { C.prepare('UPDATE push_subs SET fails=fails+1 WHERE id=?').run(sub.id); C.prepare('DELETE FROM push_subs WHERE id=? AND fails>=20').run(sub.id); return false; }
    C.prepare('UPDATE push_subs SET last_ok=?, fails=0 WHERE id=?').run(Date.now(), sub.id); return true;
  } catch (e) { console.error('push', e.message); return false; }
}
// push to one person (in the current academy): title + short text
async function toUser(uid, text, title) {
  const aid = D.aid(), subs = C.prepare('SELECT * FROM push_subs WHERE aid=? AND uid=?').all(aid, uid); if (!subs.length) return 0;
  const brand = (() => { try { return D.setting('brand') || 'VitalMedX'; } catch { return 'VitalMedX'; } })();
  const lines = String(text || '').split('\n').map(s => s.trim()).filter(Boolean);
  const data = { title: title || (lines[0] || brand).slice(0, 80), body: (title ? lines : lines.slice(1)).join('\n').slice(0, 300) || brand, tag: `vm-${Date.now() % 1e7}`, url: '/', icon: `/icons/${(() => { try { return D.setting('theme') || 'navy'; } catch { return 'navy'; } })()}-192.png` };
  let n = 0; for (const s of subs) if (await sendOne(s, data)) n++; return n;
}
// called by the team bot for every message: find who this Telegram chat belongs to
function mirror(chatId, text) {
  try {
    if (!chatId || Number(chatId) < 0 || typeof text !== 'string') return;
    if (!C.prepare('SELECT 1 FROM push_subs WHERE aid=? LIMIT 1').get(D.aid())) return;
    const u = D.one('SELECT id FROM users WHERE tg_id=? AND active=1', String(chatId)); if (!u) return;
    setImmediate(() => { const ctx = D.aid(); D.withAcademy(ctx, () => toUser(u.id, text)).catch(() => {}); });
  } catch {}
}
function subscribe(uid, sub, ua) {
  const ep = String(sub && sub.endpoint || ''), k = sub && sub.keys || {};
  if (!/^https:\/\//.test(ep) || !k.p256dh || !k.auth) throw Object.assign(new Error('الاشتراك مش صالح'), { status: 400 });
  C.prepare('INSERT INTO push_subs(aid,uid,endpoint,p256dh,auth,ua,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET aid=excluded.aid, uid=excluded.uid, p256dh=excluded.p256dh, auth=excluded.auth, ua=excluded.ua, fails=0').run(D.aid(), uid, ep.slice(0, 1000), String(k.p256dh).slice(0, 200), String(k.auth).slice(0, 100), String(ua || '').slice(0, 200), Date.now());
}
const unsubscribe = (uid, endpoint) => C.prepare('DELETE FROM push_subs WHERE uid=? AND aid=? AND endpoint=?').run(uid, D.aid(), String(endpoint || ''));
const count = uid => C.prepare('SELECT COUNT(*) n FROM push_subs WHERE aid=? AND uid=?').get(D.aid(), uid).n;
module.exports = { jwt, vapid, publicKey, encrypt, toUser, mirror, subscribe, unsubscribe, count, sendOne };
