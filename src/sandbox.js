'use strict';
// v2.46.23 «🧪 جامعة تجريبية»: training data made in one go and removed in one go
// a university marked test (never counted: scores, rankings, reports, money), 5 batches (one per batch follower, the supervisor as in real life),
// a module in each with two subjects of its own (Anatomy / Histology «تجربة», so no real doctor is ever picked for them and no fake one for a real lecture),
// 4 doctors with no Telegram and price 0: a main and a backup for each subject. Nerdio courses are made and linked separately (their ids come back here).
const D = require('./db');
const { one, all, run, tx } = D;
const CODE = 'TEST';
const PLAN = [['ولاء', 'د. محمد صالح'], ['حسناء', 'د. محمد صالح'], ['أحمد الطنطاوي', 'د. محمد صالح'], ['محمود صالح', 'د. منة'], ['صلاح', 'د. منة']];
const DOCS = [['د. تجربة أحمد', 'Anatomy (تجربة)', 1], ['د. تجربة كريم', 'Anatomy (تجربة)', 2], ['د. تجربة سارة', 'Histology (تجربة)', 1], ['د. تجربة منى', 'Histology (تجربة)', 2]];
const uni = () => one('SELECT * FROM universities WHERE code=? AND COALESCE(test,0)=1', CODE);
const err = (m, s = 400) => Object.assign(new Error(m), { status: s });
const byName = (name, role) => one('SELECT id, name FROM users WHERE name=? AND role=? AND active=1', name, role) || one("SELECT id, name FROM users WHERE REPLACE(name,'د. ','')=REPLACE(?,'د. ','') AND role=? AND active=1", name, role);

function state() { const U = uni(); if (!U) return { exists: false };
  const bs = all('SELECT b.id, b.code, c.name coordinator, s.name supervisor FROM batches b LEFT JOIN users c ON c.id=b.coordinator_id LEFT JOIN users s ON s.id=b.supervisor_id WHERE b.university_id=? ORDER BY b.code', U.id);
  require('./modules').ensure(); const ms = bs.length ? all(`SELECT id, batch_id, name, nerdio_course_id FROM modules WHERE batch_id IN (${bs.map(() => '?').join(',')})`, ...bs.map(b => b.id)) : [];
  return { exists: true, university: { id: U.id, name: U.name }, batches: bs.map(b => ({ ...b, modules: ms.filter(m => m.batch_id === b.id) })), doctors: all("SELECT id, name, email FROM users WHERE COALESCE(test,0)=1 AND role='doctor' ORDER BY id") }; }

function create(u) {
  if (uni()) throw err('الجامعة التجريبية موجودة خلاص');
  if (one('SELECT 1 FROM universities WHERE code=?', CODE)) throw err(`فيه جامعة كودها ${CODE} ومش تجريبية: غيّر كودها الأول`);
  require('./modules').ensure(); const A = require('./auth'), T = Date.now(), day = n => new Date(T + n * 864e5 + 3 * 3600e3).toISOString().slice(0, 10), miss = [];
  const out = tx(() => {
    const uid = Number(run('INSERT INTO universities(code,name,test) VALUES(?,?,1)', CODE, '🧪 جامعة تجريبية').lastInsertRowid); try { require('./clean').resetCache(); } catch { /* */ }
    const sub = n => (one('SELECT id FROM subjects WHERE name=?', n) || { id: Number(run('INSERT INTO subjects(name,created_at) VALUES(?,?)', n, T).lastInsertRowid) }).id;
    const docs = DOCS.map(([name, sn, rank], i) => { const email = `sandbox.doctor${i + 1}@test.local`; let d = one('SELECT id FROM users WHERE email=?', email);
      if (!d) { d = { id: Number(run("INSERT INTO users(name,email,pass,role,salary,created_at,test) VALUES(?,?,?,'doctor',0,?,1)", name, email, A.hash(require('crypto').randomBytes(18).toString('hex')), T).lastInsertRowid) };
        run('INSERT INTO doctors(user_id,price_theory,price_practical,price_revision,capacity) VALUES(?,0,0,0,3)', d.id); }
      run('UPDATE users SET test=1, active=1 WHERE id=?', d.id); const sid = sub(sn);
      run("INSERT INTO doctor_subjects(doctor_id,subject_id,level,staff_level,by_staff,status,rank,created_at,decided_by,decided_at) VALUES(?,?,'excellent','excellent',1,'approved',?,?,?,?) ON CONFLICT(doctor_id,subject_id) DO UPDATE SET status='approved', rank=excluded.rank", d.id, sid, rank, T, u.id, T);
      return { id: d.id, name, subject: sn, rank }; });
    const sids = [...new Set(DOCS.map(x => sub(x[1])))];
    const batches = PLAN.map(([cn, sn], i) => { const c = byName(cn, 'coordinator'), s = byName(sn, 'supervisor'); if (!c) miss.push(`المتابع «${cn}»`); if (!s) miss.push(`المشرف «${sn}»`);
      const code = `T-${i + 1}`, bid = Number(run("INSERT INTO batches(university_id,year,code,supervisor_id,coordinator_id,expected_subs) VALUES(?,'سنة أولى (تجربة)',?,?,?,0)", uid, code, s ? s.id : null, c ? c.id : null).lastInsertRowid);
      const mid = Number(run("INSERT INTO modules(batch_id,name,code,term,ord,status,start_date,end_date,created_by,created_at) VALUES(?,?,?,'1',1,'open',?,?,?,?)", bid, `مديول تجريبي ${code}`, `TM${i + 1}`, day(-1), day(60), u.id, T).lastInsertRowid);
      for (const sid of sids) run('INSERT OR IGNORE INTO module_subjects(module_id,subject_id) VALUES(?,?)', mid, sid);
      return { id: bid, code, coordinator: c ? c.name : null, supervisor: s ? s.name : null, module_id: mid }; });
    return { university_id: uid, batches, doctors: docs }; });
  D.audit && D.audit(u.id, 'sandbox_create', { university: out.university_id });
  return { ...out, missing: miss };
}

// everything of the training university, everywhere it is (Nerdio courses: their ids are returned, removed on Nerdio separately)
function remove(u) {
  const U = uni(); if (!U) throw err('مفيش جامعة تجريبية', 404); require('./modules').ensure();
  const bids = all('SELECT id FROM batches WHERE university_id=?', U.id).map(r => r.id), q = a => (a.length ? a.join(',') : '-1');
  const mods = all(`SELECT id, nerdio_course_id FROM modules WHERE batch_id IN (${q(bids)})`), mids = mods.map(m => m.id);
  const lids = all(`SELECT id FROM lectures WHERE batch_id IN (${q(bids)})`).map(r => r.id);
  let fids = []; try { fids = all(`SELECT id FROM lfiles WHERE batch_id IN (${q(bids)})`).map(r => r.id); } catch { /* */ }
  const docs = all("SELECT id FROM users WHERE COALESCE(test,0)=1 AND role='doctor'").map(r => r.id);
  const subs = all("SELECT id FROM subjects WHERE name IN ('Anatomy (تجربة)','Histology (تجربة)')").map(r => r.id);
  const tables = all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT IN ('audit','sqlite_sequence')").map(r => r.name), n = {};
  tx(() => { // children first (the database checks every link)
    const cut = (t, col, ids) => { if (!ids.length) return; const cols = all(`SELECT name FROM pragma_table_info('${t}')`).map(c => c.name); if (!cols.includes(col)) return; const k = Number(run(`DELETE FROM "${t}" WHERE "${col}" IN (${q(ids)})`).changes || 0); if (k) n[t] = (n[t] || 0) + k; };
    const own = new Set(['lectures', 'lfiles', 'modules', 'batches', 'subjects', 'users', 'doctors', 'universities']);
    for (const t of tables.filter(x => !own.has(x))) { cut(t, 'lecture_id', lids); cut(t, 'lfile_id', fids); cut(t, 'module_id', mids); cut(t, 'batch_id', bids); cut(t, 'doctor_id', docs); cut(t, 'user_id', docs); }
    cut('lfiles', 'id', fids); cut('lectures', 'id', lids); cut('modules', 'id', mids); cut('batches', 'id', bids);
    for (const id of subs) if (!one('SELECT 1 FROM doctor_subjects WHERE subject_id=?', id) && !one('SELECT 1 FROM lectures WHERE subject_id=?', id)) run('DELETE FROM subjects WHERE id=?', id);
    for (const id of docs) { if (one('SELECT 1 FROM lectures WHERE doctor_id=?', id)) { run('UPDATE users SET active=0 WHERE id=?', id); continue; } run('DELETE FROM doctors WHERE user_id=?', id); run('DELETE FROM users WHERE id=?', id); }
    run('DELETE FROM universities WHERE id=?', U.id); try { require('./clean').resetCache(); } catch { /* */ }
  });
  D.audit && D.audit(u.id, 'sandbox_remove', { university: U.id, lectures: lids.length, files: fids.length });
  return { ok: true, removed: { batches: bids.length, modules: mids.length, lectures: lids.length, files: fids.length, doctors: docs.length, rows: n }, nerdio_courses: mods.map(m => m.nerdio_course_id).filter(Boolean) };
}
module.exports = { create, remove, state, CODE, PLAN, DOCS };
