'use strict';
// v2.41 «✅ المهام اليومية» written by hand from the settings, per role (supervisor, customer service, batch follower):
// each task has how often (daily / weekly), whether it repeats for every batch of the person, whether it's required, whether a
// note is needed under it, its order, and it can be just for one person (extra tasks). When a role has tasks written here,
// they replace the old fixed list on «مهام اليوم». The old fixed tasks can be copied in as a start and edited.
const D = require('./db');
const L = require('./logic');
const { one, all, run, setting } = D;
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const ROLES = { supervisor: 'المشرف', cs: 'خدمة العملاء', coordinator: 'متابع الدفعة' };
const FREQ = { daily: 'كل يوم', weekly: 'كل أسبوع' };

const defsOf = role => all('SELECT * FROM task_defs WHERE role=? AND active=1 ORDER BY ord, id', role);
const has = role => !!one('SELECT 1 FROM task_defs WHERE role=? AND active=1 LIMIT 1', role);
function list() { return { roles: ROLES, freq: FREQ, defs: all('SELECT d.*, u.name user_name FROM task_defs d LEFT JOIN users u ON u.id=d.user_id WHERE d.active=1 ORDER BY d.role, d.ord, d.id'), people: all("SELECT id, name, role FROM users WHERE active=1 AND owner_id IS NULL AND role IN ('supervisor','cs','coordinator') ORDER BY role, name") }; }
function save(u, x) {
  const role = ROLES[x.role] ? x.role : null; if (!role) throw err('اختار الدور'); const title = String(x.title || '').trim().slice(0, 200); if (!title) throw err('اكتب المهمة');
  const v = [role, title, FREQ[x.freq] ? x.freq : 'daily', x.per_batch ? 1 : 0, x.required === false || x.required === 0 ? 0 : 1, x.need_note ? 1 : 0, Number(x.ord) || 0, Number(x.user_id) || null];
  if (x.id) { run('UPDATE task_defs SET role=?, title=?, freq=?, per_batch=?, required=?, need_note=?, ord=?, user_id=? WHERE id=?', ...v, Number(x.id)); D.audit && D.audit(u.id, 'task_def_edit', { id: Number(x.id) }); return one('SELECT * FROM task_defs WHERE id=?', Number(x.id)); }
  const id = Number(run('INSERT INTO task_defs(role,title,freq,per_batch,required,need_note,ord,user_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)', ...v, Date.now()).lastInsertRowid); D.audit && D.audit(u.id, 'task_def_add', { id }); return one('SELECT * FROM task_defs WHERE id=?', id);
}
function remove(u, id) { run('UPDATE task_defs SET active=0 WHERE id=?', id); D.audit && D.audit(u.id, 'task_def_remove', { id }); return { ok: true }; }
// the old fixed tasks as a start (he edits them after)
function seed(u, role) {
  if (!ROLES[role]) throw err('اختار الدور'); if (has(role)) throw err('فيه مهام مكتوبة للدور ده بالفعل');
  const src = role === 'supervisor' ? Object.values(L.SUP_DAILY || {}).map(t => [t, 'daily']) : role === 'coordinator' ? [...Object.values(L.DAILY || {}).map(t => [t, 'daily']), ...Object.values(L.WEEKLY || {}).map(t => [t, 'weekly'])]
    : [['الرد على أسئلة الطلبة وإرسال رد الدكتور للطالب خلال 30 دقيقة', 'daily'], ['مراجعة رسايل حساب تليجرام الأكاديمية', 'daily'], ['متابعة الطلبة اللي عليهم أقساط متأخرة', 'daily'], ['تسجيل أرقام الاشتراكات', 'weekly']];
  src.forEach(([t, f], i) => run('INSERT INTO task_defs(role,title,freq,per_batch,required,need_note,ord,created_at) VALUES(?,?,?,0,1,?,?,?)', role, String(t).slice(0, 200), f, role === 'supervisor' ? 1 : 0, (i + 1) * 10, Date.now()));
  D.audit && D.audit(u.id, 'task_def_seed', { role }); return list();
}
const batchesOf = uid => { const x = one('SELECT role FROM users WHERE id=?', uid) || {}; return x.role === 'coordinator' ? all('SELECT id, code FROM batches WHERE coordinator_id=? AND active=1 ORDER BY code', uid) : x.role === 'supervisor' ? all('SELECT id, code FROM batches WHERE supervisor_id=? AND active=1 ORDER BY code', uid) : all('SELECT id, code FROM batches WHERE active=1 ORDER BY code'); };
const periodOf = (freq, day) => (freq === 'weekly' ? L.weekStr(Date.parse(day + 'T12:00:00Z')) : day);
// one person's list for a day (each per-batch task once per batch)
function forUser(uid, day = L.dayStr()) {
  const u = one('SELECT id, name, role FROM users WHERE id=?', uid); if (!u || !ROLES[u.role]) return null;
  const defs = defsOf(u.role).filter(d => !d.user_id || d.user_id === uid), bs = batchesOf(uid), items = [];
  for (const d of defs) for (const b of d.per_batch ? bs : [null]) {
    const per = periodOf(d.freq, day), r = one('SELECT * FROM task_done WHERE def_id=? AND user_id=? AND COALESCE(batch_id,0)=? AND day=?', d.id, uid, b ? b.id : 0, per);
    items.push({ def_id: d.id, batch_id: b ? b.id : null, batch: b ? b.code : null, title: d.title, freq: d.freq, required: !!d.required, need_note: !!d.need_note, extra: !!d.user_id, done: !!r, note: r ? r.note : '', at: r ? r.at : null });
  }
  const req = items.filter(i => i.required); return { user: u, day, custom: true, items, done: items.filter(i => i.done).length, required: req.length, required_done: req.filter(i => i.done).length };
}
function mark(u, x) {
  const d = one('SELECT * FROM task_defs WHERE id=? AND active=1', Number(x.def_id)); if (!d || d.role !== u.role || (d.user_id && d.user_id !== u.id)) throw err('المهمة دي مش ليك', 403);
  const bid = d.per_batch ? Number(x.batch_id) || null : null; if (d.per_batch && !batchesOf(u.id).some(b => b.id === bid)) throw err('الدفعة دي مش معاك', 403);
  const note = String(x.note || '').trim().slice(0, 1000); if (x.done && d.need_note && note.length < 5) throw err('المهمة دي محتاجة تكتب تحتها عملت إيه');
  const per = periodOf(d.freq, L.dayStr());
  if (!x.done) { run('DELETE FROM task_done WHERE def_id=? AND user_id=? AND COALESCE(batch_id,0)=? AND day=?', d.id, u.id, bid || 0, per); return { ok: true }; }
  run('DELETE FROM task_done WHERE def_id=? AND user_id=? AND COALESCE(batch_id,0)=? AND day=?', d.id, u.id, bid || 0, per);
  run('INSERT INTO task_done(def_id,user_id,batch_id,day,note,at) VALUES(?,?,?,?,?,?)', d.id, u.id, bid, per, note || null, Date.now()); return { ok: true };
}
// history: days × done/required for one person (admin: anyone; supervisor: himself + his batch followers)
function history(uid, from, to) {
  const out = []; for (let t = Date.parse(from + 'T12:00:00Z'); t <= Date.parse(to + 'T12:00:00Z') && out.length < 62; t += 86400e3) { const day = new Date(t).toISOString().slice(0, 10), r = forUser(uid, day); if (r) out.push({ day, done: r.required_done, required: r.required, items: r.items.filter(i => i.freq === 'daily').map(i => ({ title: i.title, batch: i.batch, done: i.done, note: i.note })) }); }
  return out;
}
// an hour before the task-list deadline: one reminder to whoever still has required tasks open (roles with written tasks)
async function tick(T = Date.now()) {
  const dl = L.ckDeadline(L.dayStr(T)); if (T < dl - 3600e3 || T > dl) return;
  for (const role of Object.keys(ROLES)) { if (!has(role)) continue;
    for (const u of all('SELECT * FROM users WHERE role=? AND active=1 AND tg_id IS NOT NULL AND owner_id IS NULL', role)) {
      const r = forUser(u.id, L.dayStr(T)), miss = r.items.filter(i => i.required && !i.done && i.freq === 'daily'); if (!miss.length) continue;
      if (run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', `tk2:${u.id}:${L.dayStr(T)}`, T).changes === 0) continue;
      await require('./bot').send(u.tg_id, `📋 فاضل ساعة على مهام النهارده.\nلسه ${miss.length} من ${r.required} مهمة:\n${miss.slice(0, 15).map(i => `• ${i.title}${i.batch ? ` (${i.batch})` : ''}`).join('\n')}\n\nعلّم عليها من الداشبورد ← مهام اليوم.`).catch(() => null);
    } }
}
module.exports = { ROLES, FREQ, has, list, save, remove, seed, forUser, mark, history, tick };
