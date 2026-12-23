'use strict';
// v2.16 بوت الفيدباك: a separate bot per academy. Customer service (any linked staff) sends student feedback, one or many,
// says «خلصت», then picks: ⭐ يستحق النشر / 👍 حلو / 😐 عادي / 👎 سيء / 🚨 مشكلة. Bad and problem stay open until someone closes them.
const crypto = require('node:crypto');
const D = require('./db');
const L = require('./logic');
const CAT = { star: '⭐ يستحق النشر', good: '👍 حلو', ok: '😐 عادي', bad: '👎 سيء', problem: '🚨 مشكلة' };
const OPEN = ['bad', 'problem'];
D.core.exec('CREATE TABLE IF NOT EXISTS fb_bots(aid INTEGER PRIMARY KEY, token TEXT, username TEXT, secret TEXT)');
function ensure() {
  D.cur().exec(`CREATE TABLE IF NOT EXISTS feedback(id INTEGER PRIMARY KEY, by INTEGER, category TEXT, items TEXT NOT NULL, batch_id INTEGER, status TEXT, created_at INTEGER NOT NULL, closed_at INTEGER, closed_by INTEGER, resolution TEXT, reminded_at INTEGER);
    CREATE TABLE IF NOT EXISTS fb_drafts(tg_id TEXT PRIMARY KEY, items TEXT NOT NULL, at INTEGER NOT NULL);`);
  for (const c of ['cat TEXT', 'batch_id INTEGER']) { try { D.cur().exec(`ALTER TABLE fb_drafts ADD COLUMN ${c}`); } catch {} }
  try { D.cur().exec('ALTER TABLE feedback ADD COLUMN to_coord INTEGER'); } catch {}
}
const botOf = aid => D.core.prepare('SELECT * FROM fb_bots WHERE aid=?').get(aid) || {};
const TGAPI = () => process.env.TG_API || 'https://api.telegram.org';
async function tg(aid, method, body) {
  const b = botOf(aid); if (!b.token) return null;
  if (body && typeof body.text === 'string') body = { ...body, text: L.toEn(body.text) };
  try { const r = await fetch(`${TGAPI()}/bot${b.token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }); const j = await r.json(); if (!j.ok) console.error('fb tg', method, j.description); return j.ok ? j.result : null; } catch (e) { console.error('fb tg', e.message); return null; }
}
const handlers = () => { try { return JSON.parse(D.one("SELECT value FROM settings WHERE key='fb_handlers'")?.value || '[]').map(Number); } catch { return []; } };
const remindHours = () => Number(D.one("SELECT value FROM settings WHERE key='fb_remind_hours'")?.value || 3) || 3;
const ik = rows => ({ reply_markup: { inline_keyboard: rows } });
const doneKb = n => ik([[{ text: `✅ خلصت (${n})`, callback_data: 'fb:done' }], [{ text: '🗑 إلغاء', callback_data: 'fb:cancel' }]]);
const catKb = () => ik([[{ text: CAT.star, callback_data: 'fb:c:star' }], [{ text: CAT.good, callback_data: 'fb:c:good' }, { text: CAT.ok, callback_data: 'fb:c:ok' }], [{ text: CAT.bad, callback_data: 'fb:c:bad' }, { text: CAT.problem, callback_data: 'fb:c:problem' }]]);

async function onUpdate(aid, u) {
  return D.withAcademy(aid, async () => {
    ensure();
    if (u.callback_query) return onCb(aid, u.callback_query);
    const m = u.message; if (!m || !m.chat || m.chat.type !== 'private') return;
    const chat = String(m.chat.id), user = D.one("SELECT * FROM users WHERE tg_id=? AND active=1 AND role<>'doctor'", chat);
    if (!user) return tg(aid, 'sendMessage', { chat_id: chat, text: 'البوت ده للفريق بس. اربط حسابك ببوت الفريق الأول من الداشبورد (حسابي).' });
    const text = L.toEn((m.text || m.caption || '').trim());
    if (/^\/start/.test(text)) return tg(aid, 'sendMessage', { chat_id: chat, text: `أهلًا ${user.name} 👋\nابعت الفيدباك هنا: كلام، سكرين شوت، فويس… واحد أو أكتر.\nولما تخلص دوس «خلصت» واختار تصنيفه.` });
    if (/^(خلصت|تم|done)$/i.test(text)) return askCat(aid, chat);
    const item = m.photo ? { kind: 'photo', file_id: m.photo[m.photo.length - 1].file_id, text: m.caption || '' } : m.voice ? { kind: 'voice', file_id: m.voice.file_id, text: m.caption || '' } : m.video ? { kind: 'video', file_id: m.video.file_id, text: m.caption || '' } : m.document ? { kind: 'document', file_id: m.document.file_id, name: m.document.file_name, text: m.caption || '' } : m.text ? { kind: 'text', text: m.text } : null;
    if (!item) return null;
    const dr = D.one('SELECT * FROM fb_drafts WHERE tg_id=?', chat), items = dr ? JSON.parse(dr.items) : [];
    items.push(item); D.run('INSERT INTO fb_drafts(tg_id,items,at) VALUES(?,?,?) ON CONFLICT(tg_id) DO UPDATE SET items=excluded.items, at=excluded.at', chat, JSON.stringify(items), Date.now());
    return tg(aid, 'sendMessage', { chat_id: chat, text: `اتضاف ✓ (${items.length}). ابعت كمان، أو دوس «خلصت».`, reply_to_message_id: m.message_id, ...doneKb(items.length) });
  });
}
const askCat = (aid, chat) => { const dr = D.one('SELECT * FROM fb_drafts WHERE tg_id=?', chat); if (!dr) return tg(aid, 'sendMessage', { chat_id: chat, text: 'لسه مبعتش فيدباك. ابعته الأول.' }); return tg(aid, 'sendMessage', { chat_id: chat, text: `الفيدباك ده (${JSON.parse(dr.items).length}) تصنيفه إيه؟`, ...catKb() }); };
async function onCb(aid, q) {
  const chat = String(q.message ? q.message.chat.id : q.from.id), user = D.one("SELECT * FROM users WHERE tg_id=? AND active=1 AND role<>'doctor'", chat); let [, k, v] = String(q.data || '').split(':');
  await tg(aid, 'answerCallbackQuery', { callback_query_id: q.id });
  if (!user) return null;
  const edit = t => tg(aid, 'editMessageText', { chat_id: chat, message_id: q.message && q.message.message_id, text: t });
  if (k === 'cancel') { D.run('DELETE FROM fb_drafts WHERE tg_id=?', chat); return edit('اتلغى 🗑'); }
  if (k === 'done') return askCat(aid, chat);
  // v2.19 bad / problem must be tied to a batch, and the sender picks: supervisor only, or supervisor + coordinator
  if (k === 'c' && OPEN.includes(v)) {
    const dr = D.one('SELECT * FROM fb_drafts WHERE tg_id=?', chat); if (!dr) return edit('الفيدباك ده اتسجل قبل كده ✓');
    D.run('UPDATE fb_drafts SET cat=? WHERE tg_id=?', v, chat);
    const bs = D.all('SELECT b.id, b.code, un.name uni FROM batches b JOIN universities un ON un.id=b.university_id WHERE b.active=1 ORDER BY un.name, b.code');
    const rows = []; for (let i = 0; i < bs.length; i += 2) rows.push(bs.slice(i, i + 2).map(b => ({ text: `${b.code} · ${b.uni}`.slice(0, 40), callback_data: `fb:b:${b.id}` })));
    return edit(`${CAT[v]} — الفيدباك ده تبع أنهي دفعة؟`).then(() => tg(aid, 'sendMessage', { chat_id: chat, text: 'اختار الدفعة:', ...ik(rows.slice(0, 40)) }));
  }
  if (k === 'b') {
    const dr = D.one('SELECT * FROM fb_drafts WHERE tg_id=?', chat); if (!dr || !dr.cat) return edit('ابعت الفيدباك من الأول.');
    D.run('UPDATE fb_drafts SET batch_id=? WHERE tg_id=?', Number(v), chat); const b = D.one('SELECT code FROM batches WHERE id=?', Number(v)) || {};
    return edit(`دفعة ${b.code} ✓ — يتبعت لمين؟`).then(() => tg(aid, 'sendMessage', { chat_id: chat, text: 'يتبعت لمين؟', ...ik([[{ text: '👤 المشرف بس', callback_data: 'fb:to:s' }], [{ text: '👥 المشرف وماسك الدفعة', callback_data: 'fb:to:sc' }]]) }));
  }
  if (k === 'to' || (k === 'c' && CAT[v])) {
    const dr = D.one('SELECT * FROM fb_drafts WHERE tg_id=?', chat); if (!dr) return edit('الفيدباك ده اتسجل قبل كده ✓');
    if (k === 'to') { v = dr.cat; if (!dr.batch_id) return edit('اختار الدفعة الأول.'); }
    const toC = k === 'to' && String(q.data).endsWith(':sc') ? 1 : 0;
    const r = D.run('INSERT INTO feedback(by,category,items,status,batch_id,to_coord,created_at) VALUES(?,?,?,?,?,?,?)', user.id, v, dr.items, OPEN.includes(v) ? 'open' : null, k === 'to' ? dr.batch_id : null, toC, Date.now()); D.run('DELETE FROM fb_drafts WHERE tg_id=?', chat);
    const id = Number(r.lastInsertRowid); await edit(`اتسجل ✓ #${id} · ${CAT[v]}${OPEN.includes(v) ? '\nوصل للإدارة عشان يتحل بسرعة.' : ''}`);
    if (OPEN.includes(v)) await alertOpen(one(id));
  }
  return null;
}
const one = id => D.one('SELECT * FROM feedback WHERE id=?', id);
function preview(f) { const its = JSON.parse(f.items || '[]'); return its.map(i => (i.kind === 'text' ? i.text : `[${({ photo: 'صورة', voice: 'فويس', video: 'فيديو', document: 'ملف' })[i.kind] || i.kind}]${i.text ? ' ' + i.text : ''}`)).join('\n').slice(0, 1500); }
// bad / problem → the admins + the people chosen for feedback, on the team bot
async function alertOpen(f, again = false) {
  const bot = require('./bot'), by = D.one('SELECT name FROM users WHERE id=?', f.by) || {};
  const b = f.batch_id ? D.one('SELECT b.code, b.supervisor_id, b.coordinator_id, un.name uni FROM batches b JOIN universities un ON un.id=b.university_id WHERE b.id=?', f.batch_id) : null;
  const ids = new Set([...D.all("SELECT id FROM users WHERE role='admin' AND active=1").map(x => x.id), ...handlers(), ...(b ? [b.supervisor_id, f.to_coord ? b.coordinator_id : null].filter(Boolean) : [])]);
  const txt = `${again ? '⏰ لسه مفتوح: ' : ''}${CAT[f.category]} فيدباك #${f.id} من ${by.name || f.src || '—'}${b ? `\nالدفعة: ${b.code} · ${b.uni}` : ''}\n\n${preview(f)}\n\nاتعامل معاه وقفله من الداشبورد ← «الفيدباك».`; let sent = false;
  // v2.47.3 from a student's chat: who he is and his chat (the team can tell him once it's fixed)
  const who = us => { if (!f.src_key) return ''; try { const st = require('./customers').fbStudent(f.src_key, us); if (!st) return ''; return `\n👤 الطالب: ${[st.code, st.name].filter(Boolean).join(' · ') || 'على تليجرام'}${st.url && /^https:/.test(st.url) ? `\n💬 محادثته: ${st.url}` : ''}`; } catch { return ''; } };
  for (const id of ids) { const u = D.one('SELECT id, role, tg_id FROM users WHERE id=? AND active=1', id); if (u && u.tg_id) { await bot.send(u.tg_id, txt + who(u)).catch(() => null); sent = true; } }
  if (!sent && bot.sendAdmin) await bot.sendAdmin(txt).catch(() => null);
}
async function tick() { ensure(); const h = remindHours() * L.H; for (const f of D.all("SELECT * FROM feedback WHERE status='open' AND COALESCE(reminded_at, created_at) < ?", Date.now() - h)) { D.run('UPDATE feedback SET reminded_at=? WHERE id=?', Date.now(), f.id); await alertOpen(f, true); } }
async function setBot(aid, token) {
  const call = (tok, m, b) => fetch(`${TGAPI()}/bot${tok}/${m}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json()).catch(() => ({ ok: false }));
  const cur = botOf(aid);
  if (!token) { if (cur.token) await call(cur.token, 'deleteWebhook'); D.core.prepare('DELETE FROM fb_bots WHERE aid=?').run(aid); return { ok: true }; }
  if (!/^\d+:[A-Za-z0-9_-]{30,}$/.test(token)) throw Object.assign(new Error('التوكن شكله غلط. انسخه زي ما هو من @BotFather'), { status: 400 });
  if (D.academies(true).some(a => a.bot_token === token) || D.core.prepare('SELECT 1 FROM fb_bots WHERE token=? AND aid<>?').get(token, aid)) throw Object.assign(new Error('البوت ده مستخدم في حاجة تانية. اعمل بوت جديد للفيدباك'), { status: 400 });
  const me = await call(token, 'getMe'); if (!me.ok) throw Object.assign(new Error('التوكن مش شغال'), { status: 400 });
  const base = (process.env.PUBLIC_URL || '').replace(/\/$/, ''); if (!base) throw Object.assign(new Error('PUBLIC_URL مش متظبط في .env على السيرفر'), { status: 400 });
  const secret = crypto.randomBytes(24).toString('hex');
  const wh = await call(token, 'setWebhook', { url: `${base}/tg/fb/${aid}/${secret}`, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
  if (!wh.ok) throw Object.assign(new Error('تليجرام رفض ربط البوت'), { status: 400 });
  D.core.prepare('INSERT INTO fb_bots(aid,token,username,secret) VALUES(?,?,?,?) ON CONFLICT(aid) DO UPDATE SET token=excluded.token, username=excluded.username, secret=excluded.secret').run(aid, token, me.result.username, secret);
  return { ok: true, username: me.result.username };
}
// stream a feedback attachment (photo / voice …) to the dashboard
async function fileStream(aid, fileId) {
  const b = botOf(aid); if (!b.token) return null;
  const f = await tg(aid, 'getFile', { file_id: fileId }); if (!f || !f.file_path) return null;
  const r = await fetch(`${TGAPI()}/file/bot${b.token}/${f.file_path}`); if (!r.ok) return null;
  return { buf: Buffer.from(await r.arrayBuffer()), path: f.file_path };
}
module.exports = { CAT, OPEN, ensure, onUpdate, tick, setBot, botOf, fileStream, preview, handlers, alertOpen };
