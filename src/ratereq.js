'use strict';
// v2.46.8 «طلب تعديل الريت»: the doctor asks for another daily rate (lectures a day); the supervisor / admin approves → his rate changes
const D = require('./db'), { one, all, run } = D;
const err = (m, s = 400) => Object.assign(new Error(m), { status: s });
const ensure = () => D.cur().exec("CREATE TABLE IF NOT EXISTS rate_reqs(id INTEGER PRIMARY KEY, doctor_id INTEGER NOT NULL, from_cap INTEGER, to_cap INTEGER NOT NULL, reason TEXT, status TEXT NOT NULL DEFAULT 'pending', at INTEGER NOT NULL, by INTEGER, decided_at INTEGER)");
const capOf = id => (one('SELECT capacity FROM doctors WHERE user_id=?', id) || {}).capacity || 3;
async function create(u, n, reason) {
  ensure(); const to = Math.round(Number(n)); if (!(to >= 1 && to <= 20)) throw err('اكتب الريت الجديد (عدد المحاضرات في اليوم) من 1 لـ 20');
  const why = String(reason || '').trim().slice(0, 300); if (why.length < 3) throw err('اكتب السبب');
  const cur = capOf(u.id); if (to === cur) throw err(`ده الريت بتاعك دلوقتي (${cur})`);
  run("UPDATE rate_reqs SET status='replaced' WHERE doctor_id=? AND status='pending'", u.id);
  const id = Number(run('INSERT INTO rate_reqs(doctor_id,from_cap,to_cap,reason,at) VALUES(?,?,?,?,?)', u.id, cur, to, why, Date.now()).lastInsertRowid), bot = require('./bot');
  const sups = all("SELECT DISTINCT u.tg_id FROM users u WHERE u.active=1 AND u.tg_id IS NOT NULL AND (u.role='admin' OR (u.role='supervisor' AND u.id IN (SELECT b.supervisor_id FROM lectures l JOIN batches b ON b.id=l.batch_id WHERE l.doctor_id=? AND l.sent_at>?)))", u.id, Date.now() - 60 * 864e5);
  const to_ = sups.length ? sups : all("SELECT tg_id FROM users WHERE role IN ('admin','supervisor') AND active=1 AND tg_id IS NOT NULL");
  for (const x of to_) await bot.send(x.tg_id, `📈 ${u.name} عايز يغيّر الريت اليومي بتاعه من ${cur} لـ ${to} محاضرة في اليوم\nالسبب: ${why}`, { reply_markup: { inline_keyboard: [[{ text: `✅ وافق (${to})`, callback_data: `rr:ok:${id}` }, { text: '❌ لأ', callback_data: `rr:no:${id}` }]] } }).catch(() => null);
  return { ok: true, pending: true, id };
}
const mine = u => { ensure(); return { cap: capOf(u.id), list: all('SELECT * FROM rate_reqs WHERE doctor_id=? ORDER BY id DESC LIMIT 10', u.id) }; };
const pending = () => { ensure(); return all("SELECT r.*, d.name doctor FROM rate_reqs r JOIN users d ON d.id=r.doctor_id WHERE r.status='pending' ORDER BY r.id"); };
async function decide(u, id, ok) {
  if (!['admin', 'supervisor'].includes(u.role)) throw err('مش مسموح', 403); ensure(); const r = one('SELECT * FROM rate_reqs WHERE id=?', id); if (!r) throw err('مش موجود', 404); if (r.status !== 'pending') return { msg: 'اتاخد فيه قرار قبل كده' };
  run('UPDATE rate_reqs SET status=?, by=?, decided_at=? WHERE id=?', ok ? 'approved' : 'rejected', u.id, Date.now(), id);
  if (ok) run('UPDATE doctors SET capacity=? WHERE user_id=?', r.to_cap, r.doctor_id);
  D.audit && D.audit(u.id, 'rate_request', { id, ok, to: r.to_cap }); const d = one('SELECT tg_id FROM users WHERE id=?', r.doctor_id);
  if (d && d.tg_id) require('./bot').send(d.tg_id, ok ? `✅ الريت اليومي بتاعك بقى ${r.to_cap} محاضرة في اليوم.` : `❌ طلب تغيير الريت لـ ${r.to_cap} ما اتوافقش عليه.`).catch(() => null);
  return { msg: ok ? `✓ الريت بقى ${r.to_cap}` : '✓ اترفض' };
}
module.exports = { ensure, create, mine, pending, decide };
