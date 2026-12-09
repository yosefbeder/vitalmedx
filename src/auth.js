'use strict';
const crypto = require('node:crypto');
const D = require('./db');

const SECRET = process.env.SESSION_SECRET || 'dev-secret-change-me';
const DAYS = 14;

function hash(pw) {
  const salt = crypto.randomBytes(16);
  return salt.toString('hex') + ':' + crypto.scryptSync(String(pw), salt, 64).toString('hex');
}
function verify(pw, stored) {
  const [s, h] = String(stored).split(':');
  if (!s || !h) return false;
  const a = crypto.scryptSync(String(pw), Buffer.from(s, 'hex'), 64), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const sign = v => crypto.createHmac('sha256', SECRET).update(v).digest('base64url');
// subject: 'o<ownerId>' (platform owner) or 'a<academyId>u<userId>'
const subj = u => (u.owner_id ? `o${u.owner_id}` : `a${D.aid()}u${u.id}`);
function makeCookie(subject) {
  const v = `${subject}.${Date.now() + DAYS * 864e5}`;
  const secure = process.env.COOKIE_SECURE === '0' ? '' : '; Secure';
  return `sid=${v}.${sign(v)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${DAYS * 86400}${secure}`;
}
const clearCookie = () => 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0';
function impCookie(subject) { const v = `${subject}.${Date.now() + 864e5}`; const secure = process.env.COOKIE_SECURE === '0' ? '' : '; Secure'; return `imp=${v}.${sign('imp:' + v)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400${secure}`; }
const clearImp = () => 'imp=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0';
function readSigned(req, name, prefix = '') {
  const m = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(req.headers.cookie || ''); if (!m) return null;
  const parts = m[1].split('.'); if (parts.length !== 3) return null;
  const v = parts[0] + '.' + parts[1], sig = Buffer.from(parts[2]), exp = Buffer.from(sign(prefix + v));
  if (sig.length !== exp.length || !crypto.timingSafeEqual(sig, exp) || Number(parts[1]) < Date.now()) return null;
  if (/^\d+$/.test(parts[0])) return { aid: 1, uid: Number(parts[0]) }; // sessions from before academies
  const o = /^o(\d+)$/.exec(parts[0]); if (o) return { owner: Number(o[1]) };
  const b = /^b(\d+)$/.exec(parts[0]); if (b) return { bank: Number(b[1]) };
  const a = /^a(\d+)u(\d+)$/.exec(parts[0]); if (a) return { aid: Number(a[1]), uid: Number(a[2]) };
  return null;
}
const sessionFromReq = req => readSigned(req, 'sid');
// generic signed cookie (value without dots)
function signedCookie(name, value, prefix, maxAge) { const v = `${value}.${Date.now() + maxAge * 1000}`, secure = process.env.COOKIE_SECURE === '0' ? '' : '; Secure'; return `${name}=${v}.${sign(prefix + v)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`; }
function readRaw(req, name, prefix) { const m = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(req.headers.cookie || ''); if (!m) return null; const p = m[1].split('.'); if (p.length !== 3) return null; const v = p[0] + '.' + p[1], a = Buffer.from(p[2]), b = Buffer.from(sign(prefix + v)); if (a.length !== b.length || !crypto.timingSafeEqual(a, b) || Number(p[1]) < Date.now()) return null; return p[0]; }
// resolve a session to the user row inside the current academy (owners → their admin row here)
function resolve(s) {
  if (!s) return null;
  if (s.owner) return D.ensureOwner(s.owner);
  if (s.aid !== D.aid()) return null;
  const u = D.one('SELECT id,name,email,role,active,tg_id,owner_id FROM users WHERE id=?', s.uid);
  return u && u.active ? u : null;
}
function impFromReq(req) { const s = readSigned(req, 'imp', 'imp:'); const a = resolve(s); return a && a.role === 'admin' ? { id: a.id, name: a.name, owner_id: a.owner_id } : null; }
const userFromReq = req => resolve(sessionFromReq(req));
const linkCode = () => 'VM-' + Array.from(crypto.randomBytes(5), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');

module.exports = { signedCookie, readRaw, hash, verify, makeCookie, clearCookie, userFromReq, linkCode, impCookie, clearImp, impFromReq, sessionFromReq, readSigned, subj };
