'use strict';
// v2.46.8 a doctor asks for a subject that isn't on the list; the supervisor / admin approves → the subject is added and he's one of its doctors
const D = require('./db'), { one, all, run } = D;
const err = (m, s = 400) => Object.assign(new Error(m), { status: s });
const ensure = () => D.cur().exec("CREATE TABLE IF NOT EXISTS subj_reqs(id INTEGER PRIMARY KEY, doctor_id INTEGER NOT NULL, name TEXT NOT NULL, level TEXT, status TEXT NOT NULL DEFAULT 'pending', at INTEGER NOT NULL, by INTEGER, decided_at INTEGER)");
async function create(u, name0, level) {
  ensure(); const name = String(name0 || '').trim().slice(0, 80); if (name.length < 2) throw err('اكتب اسم المادة');
  const ex = require('./subjmerge').canonRow(one('SELECT * FROM subjects WHERE name=? COLLATE NOCASE', name)); if (ex && ex.active) throw err('المادة دي موجودة في القايمة: اختارها من هناك');
  if (one("SELECT 1 FROM subj_reqs WHERE doctor_id=? AND name=? COLLATE NOCASE AND status='pending'", u.id, name)) return { ok: true, pending: true };
  const id = Number(run('INSERT INTO subj_reqs(doctor_id,name,level,at) VALUES(?,?,?,?)', u.id, name, level || null, Date.now()).lastInsertRowid), bot = require('./bot');
  for (const x of all("SELECT tg_id FROM users WHERE role IN ('admin','supervisor') AND active=1 AND tg_id IS NOT NULL")) await bot.send(x.tg_id, `📚 ${u.name} عايز يشرح مادة مش في القايمة: «${name}»\nتضيفها وتوافق إنه يشرحها؟`, { reply_markup: { inline_keyboard: [[{ text: '✅ ضيفها ووافق', callback_data: `sr:ok:${id}` }, { text: '❌ لأ', callback_data: `sr:no:${id}` }]] } }).catch(() => null);
  return { ok: true, pending: true, id };
}
const mine = u => { ensure(); return all('SELECT * FROM subj_reqs WHERE doctor_id=? ORDER BY id DESC LIMIT 20', u.id); };
const pending = () => { ensure(); return all("SELECT r.*, d.name doctor FROM subj_reqs r JOIN users d ON d.id=r.doctor_id WHERE r.status='pending' ORDER BY r.id"); };
async function decide(u, id, ok) {
  if (!['admin', 'supervisor'].includes(u.role)) throw err('مش مسموح', 403); ensure(); const r = one('SELECT * FROM subj_reqs WHERE id=?', id); if (!r) throw err('مش موجود', 404); if (r.status !== 'pending') return { msg: 'اتاخد فيه قرار قبل كده' };
  run('UPDATE subj_reqs SET status=?, by=?, decided_at=? WHERE id=?', ok ? 'approved' : 'rejected', u.id, Date.now(), id);
  if (ok) { let sb = require('./subjmerge').canonRow(one('SELECT * FROM subjects WHERE name=? COLLATE NOCASE', r.name)); if (!sb) sb = { id: Number(run('INSERT INTO subjects(name,active,created_at) VALUES(?,1,?)', r.name, Date.now()).lastInsertRowid) }; else if (!sb.active) run('UPDATE subjects SET active=1 WHERE id=?', sb.id);
    run("INSERT INTO doctor_subjects(doctor_id,subject_id,level,status,created_at,decided_by,decided_at) VALUES(?,?,?,'approved',?,?,?) ON CONFLICT(doctor_id,subject_id) DO UPDATE SET status='approved', decided_by=excluded.decided_by, decided_at=excluded.decided_at", r.doctor_id, sb.id, r.level, Date.now(), u.id, Date.now()); }
  D.audit && D.audit(u.id, 'subject_request', { id, ok }); const d = one('SELECT tg_id FROM users WHERE id=?', r.doctor_id);
  if (d && d.tg_id) require('./bot').send(d.tg_id, ok ? `✅ مادة «${r.name}» اتضافت، وبقيت من دكاترتها.` : `❌ طلب مادة «${r.name}» ما اتوافقش عليه.`).catch(() => null);
  return { msg: ok ? `✓ «${r.name}» اتضافت` : '✓ اترفض' };
}
module.exports = { ensure, create, mine, pending, decide };
