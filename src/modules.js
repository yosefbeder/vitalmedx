'use strict';
// v2.18 بيانات الموديولات: per batch modules (supervisor fills), exams, review confirmations (coordinator → supervisor) → «تنظيم المراجعات» points
const D = require('./db');
const L = require('./logic');
const { one, all, run } = D;
const TRACK = { human: 'بشري', nursing: 'تمريض' }, TERM = { first: 'ترم أول', second: 'ترم تاني', year: 'طول السنة' };
const done_ = new Set();
function ensure() {
  if (done_.has(D.aid())) return; done_.add(D.aid());
  D.cur().exec(`CREATE TABLE IF NOT EXISTS modules(id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL, name TEXT NOT NULL, code TEXT, track TEXT, term TEXT, ord INTEGER, parallel INTEGER NOT NULL DEFAULT 0,
      start_date TEXT, end_date TEXT, status TEXT NOT NULL DEFAULT 'open', done_at INTEGER, created_by INTEGER, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS module_log(id INTEGER PRIMARY KEY, module_id INTEGER NOT NULL, action TEXT NOT NULL, reason TEXT, by_id INTEGER, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS module_exams(id INTEGER PRIMARY KEY, module_id INTEGER NOT NULL, date TEXT NOT NULL, title TEXT, coord_done_at INTEGER, coord_by INTEGER, sup_ok_at INTEGER, sup_by INTEGER, sup_note TEXT, notified_at INTEGER, created_at INTEGER NOT NULL);`);
  for (const [c, d] of [['module_id', 'INTEGER'], ['show_module', 'INTEGER NOT NULL DEFAULT 0']]) { try { D.cur().exec(`ALTER TABLE lectures ADD COLUMN ${c} ${d}`); } catch {} }
  D.cur().exec('CREATE TABLE IF NOT EXISTS module_subjects(module_id INTEGER NOT NULL, subject_id INTEGER NOT NULL, PRIMARY KEY(module_id, subject_id))'); try { D.cur().exec('DELETE FROM module_subjects WHERE module_id NOT IN (SELECT id FROM modules)'); } catch { /* first run */ } // v2.29 the subjects of each module (leaders pick from them)
}
const modSubjects = mid => all('SELECT s.id, s.name FROM module_subjects ms JOIN subjects s ON s.id=ms.subject_id WHERE ms.module_id=? ORDER BY s.name', mid);
function setSubjects(mid, ids, names) {
  const want = new Set((ids || []).map(Number).filter(Boolean));
  for (const n of (names || []).map(x => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 60)).filter(x => x.length >= 2)) { const ex = one('SELECT id, active FROM subjects WHERE name=? COLLATE NOCASE', n); if (ex) { if (!ex.active) run('UPDATE subjects SET active=1 WHERE id=?', ex.id); want.add(ex.id); } else want.add(Number(run('INSERT INTO subjects(name,active,created_at) VALUES(?,1,?)', n, Date.now()).lastInsertRowid)); }
  run('DELETE FROM module_subjects WHERE module_id=?', mid); for (const sid of want) run('INSERT OR IGNORE INTO module_subjects(module_id,subject_id) VALUES(?,?)', mid, sid);
}
const fail = (s, m) => { throw Object.assign(new Error(m), { status: s }); };
const batchOf = id => one('SELECT * FROM batches WHERE id=?', id);
const canManage = (u, bid) => u.role === 'admin' || (u.role === 'supervisor' && (batchOf(bid) || {}).supervisor_id === u.id);
const canSee = (u, bid) => { const b = batchOf(bid) || {}; return u.role === 'admin' || u.role === 'cs' || b.supervisor_id === u.id || b.coordinator_id === u.id; };
const day = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
const daysTo = d => Math.round((Date.parse(d + 'T12:00:00Z') - Date.parse(L.dayStr() + 'T12:00:00Z')) / 864e5);

function list(u, bid) {
  ensure(); if (!canSee(u, bid)) fail(403, 'مش مسموح');
  return all('SELECT * FROM modules WHERE batch_id=? ORDER BY term, ord, id', bid).map(m => ({ ...m, track_label: TRACK[m.track] || '', term_label: TERM[m.term] || '', exams: all('SELECT * FROM module_exams WHERE module_id=? ORDER BY date', m.id), subjects: modSubjects(m.id), lectures: (one('SELECT COUNT(*) n FROM lectures WHERE module_id=?', m.id) || {}).n }));
}
function save(u, b) {
  ensure(); const bid = Number(b.batch_id), id = Number(b.id) || null; if (!batchOf(bid)) fail(400, 'الدفعة مش موجودة'); if (!canManage(u, bid)) fail(403, 'المشرف بتاع الدفعة أو الأدمن بس');
  const name = String(b.name || '').trim().slice(0, 150) || fail(400, 'اكتب اسم الموديول');
  const code = String(b.code || '').trim().slice(0, 40) || null, track = TRACK[b.track] ? b.track : fail(400, 'اختار بشري ولا تمريض'), term = TERM[b.term] ? b.term : fail(400, 'اختار الترم');
  const ord = Number.parseInt(L.toEn(b.ord), 10); if (!(ord >= 1 && ord <= 50)) fail(400, 'اكتب ترتيب الموديول (رقم)');
  const parallel = b.parallel === true || b.parallel === 1 || b.parallel === '1' || b.parallel === 'on' ? 1 : 0;
  const sd = day(b.start_date), ed = day(b.end_date); if (sd && ed && ed < sd) fail(400, 'النهاية قبل البداية');
  // same order in the same batch + term: only allowed when every module on it runs in parallel
  const same = all('SELECT * FROM modules WHERE batch_id=? AND term=? AND ord=? AND id<>?', bid, term, ord, id || 0);
  if (same.length && (!parallel || same.some(m => !m.parallel))) fail(400, `الترتيب ${ord} واخده «${same[0].name}»${parallel ? ' وهو مش بالتوازي' : ''}. ${parallel ? 'خلي الموديولين «بالتوازي»' : 'اختار ترتيب تاني أو علّم «بيمشي بالتوازي»'}.`);
  if (code && one('SELECT 1 FROM modules WHERE batch_id=? AND lower(code)=lower(?) AND id<>?', bid, code, id || 0)) fail(400, 'الكود ده مستخدم لموديول تاني في نفس الدفعة');
  let mid = id;
  if (id) { const m = one('SELECT * FROM modules WHERE id=? AND batch_id=?', id, bid) || fail(404, 'مش موجود'); run('UPDATE modules SET name=?, code=?, track=?, term=?, ord=?, parallel=?, start_date=?, end_date=? WHERE id=?', name, code, track, term, ord, parallel, sd, ed, m.id); }
  else mid = Number(run('INSERT INTO modules(batch_id,name,code,track,term,ord,parallel,start_date,end_date,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', bid, name, code, track, term, ord, parallel, sd, ed, u.id, Date.now()).lastInsertRowid);
  // exams: the list sent replaces the old one (confirmations kept for unchanged dates)
  if (Array.isArray(b.exams)) {
    const keep = new Set(); for (const e of b.exams) { const d = day(e.date); if (!d) continue; const t = String(e.title || '').trim().slice(0, 100) || null;
      const ex = one('SELECT * FROM module_exams WHERE module_id=? AND date=?', mid, d); if (ex) { run('UPDATE module_exams SET title=? WHERE id=?', t, ex.id); keep.add(ex.id); } else keep.add(Number(run('INSERT INTO module_exams(module_id,date,title,created_at) VALUES(?,?,?,?)', mid, d, t, Date.now()).lastInsertRowid)); }
    for (const ex of all('SELECT id FROM module_exams WHERE module_id=?', mid)) if (!keep.has(ex.id)) run('DELETE FROM module_exams WHERE id=?', ex.id);
  }
  if (b.subject_ids !== undefined || b.new_subjects !== undefined) setSubjects(mid, b.subject_ids, b.new_subjects);
  D.audit(u.id, id ? 'module_edit' : 'module_add', { id: mid, batch: bid });
  return { ok: true, id: mid };
}
// v2.42 a module that ended is «خلص»; opening it again (a summer course…) needs a reason, and every close/open is kept
function setStatus(u, id, done, reason) {
  ensure(); const m = one('SELECT * FROM modules WHERE id=?', id) || fail(404, 'مش موجود'); if (!canManage(u, m.batch_id)) fail(403, 'مش مسموح');
  const why = String(reason || '').trim().slice(0, 300); if (!done && m.status === 'done' && !why) fail(400, 'اكتب سبب إعادة فتح الموديول');
  run('UPDATE modules SET status=?, done_at=? WHERE id=?', done ? 'done' : 'open', done ? Date.now() : null, id);
  run('INSERT INTO module_log(module_id,action,reason,by_id,at) VALUES(?,?,?,?,?)', id, done ? 'done' : 'reopen', why || null, u.id, Date.now());
  D.audit(u.id, done ? 'module_done' : 'module_reopen', { id, reason: why || undefined }); return { ok: true };
}
const statusLog = mid => { ensure(); return all('SELECT ml.*, u.name by_name FROM module_log ml LEFT JOIN users u ON u.id=ml.by_id WHERE module_id=? ORDER BY at DESC LIMIT 30', mid); };
// v2.42 lectures without a module: the module of the same batch whose dates hold the day the lecture was sent (one module only, else left alone)
function linkLectures() {
  ensure(); let n = 0;
  // only lectures sent from v2.42 on: the older ones are on Nerdio already (the owner's call), so they're left as they are
  let since = Number(D.setting('v242_since') || 0); if (!since) { since = Date.now(); D.run("INSERT INTO settings(key,value) VALUES('v242_since',?) ON CONFLICT(key) DO NOTHING", String(since)); since = Number(D.setting('v242_since')); }
  for (const l of all('SELECT id, batch_id, sent_at FROM lectures WHERE module_id IS NULL AND sent_at>=? ORDER BY id DESC LIMIT 2000', since)) {
    const day = L.dayStr(l.sent_at), ms = all("SELECT id FROM modules WHERE batch_id=? AND start_date IS NOT NULL AND start_date<=? AND (end_date IS NULL OR end_date='' OR end_date>=?)", l.batch_id, day, day);
    if (ms.length === 1) { run('UPDATE lectures SET module_id=? WHERE id=? AND module_id IS NULL', ms[0].id, l.id); n++; }
    else if (!ms.length) { const all1 = all('SELECT id FROM modules WHERE batch_id=?', l.batch_id); if (all1.length === 1) { run('UPDATE lectures SET module_id=? WHERE id=? AND module_id IS NULL', all1[0].id, l.id); n++; } }
  }
  return n;
}
function remove(u, id) {
  ensure(); const m = one('SELECT * FROM modules WHERE id=?', id) || fail(404, 'مش موجود'); if (!canManage(u, m.batch_id)) fail(403, 'مش مسموح');
  if ((one('SELECT COUNT(*) n FROM lectures WHERE module_id=?', id) || {}).n) fail(400, 'الموديول ده عليه محاضرات، اعمله «انتهى» بدل ما تمسحه');
  run('DELETE FROM module_exams WHERE module_id=?', id); run('DELETE FROM module_subjects WHERE module_id=?', id); try { run('DELETE FROM nerdio_subj WHERE module_id=?', id); } catch { /* table not there yet */ } run('DELETE FROM modules WHERE id=?', id); return { ok: true };
}
// open modules a lecture can be sent under
const openFor = bid => { ensure(); return all("SELECT id, name, code, term, ord FROM modules WHERE batch_id=? AND status='open' ORDER BY term, ord", bid); };

/* ---------- exams ---------- */
function examRow(e) {
  const m = one('SELECT m.*, b.code bcode, b.coordinator_id, b.supervisor_id, un.name uni FROM modules m JOIN batches b ON b.id=m.batch_id JOIN universities un ON un.id=b.university_id WHERE m.id=?', e.module_id) || {};
  const nm = id => (one('SELECT name FROM users WHERE id=?', id) || {}).name || null;
  return { ...e, module: m.name, module_code: m.code, batch_id: m.batch_id, batch: m.bcode, uni: m.uni, coordinator: nm(m.coordinator_id), supervisor: nm(m.supervisor_id), coordinator_id: m.coordinator_id, supervisor_id: m.supervisor_id,
    days: daysTo(e.date), coord_name: nm(e.coord_by), sup_name: nm(e.sup_by), frac: examFrac(e) };
}
// v2.46.7 the batch's follower adds / changes / removes exam dates too (only the dates; the module itself stays the supervisor's). A change by him → the supervisor is told (old → new) and it's logged with its reason
function examEdit(u, x) {
  ensure(); const byId = x.id ? one('SELECT * FROM module_exams WHERE id=?', Number(x.id)) : null; if (x.id && !byId) throw Object.assign(new Error('مش موجود'), { status: 404 });
  const mid = byId ? byId.module_id : Number(x.module_id), m = one('SELECT m.*, b.code bcode, b.supervisor_id, b.coordinator_id FROM modules m JOIN batches b ON b.id=m.batch_id WHERE m.id=?', mid); if (!m) throw Object.assign(new Error('اختار المديول'), { status: 400 });
  const okU = u.role === 'admin' || (u.role === 'supervisor' && m.supervisor_id === u.id) || (u.role === 'coordinator' && m.coordinator_id === u.id); if (!okU) throw Object.assign(new Error('مش مسموح'), { status: 403 });
  const why = String(x.reason || '').trim().slice(0, 300); if (byId && u.role === 'coordinator' && why.length < 3) throw Object.assign(new Error('اكتب سبب التعديل أو المسح'), { status: 400, need_reason: true });
  const d = x.del ? null : day(x.date); if (!x.del && !d) throw Object.assign(new Error('اكتب تاريخ الامتحان'), { status: 400 }); const t = x.del ? null : String(x.title || '').trim().slice(0, 100) || null;
  if (d && one('SELECT 1 FROM module_exams WHERE module_id=? AND date=? AND id<>?', mid, d, byId ? byId.id : 0)) throw Object.assign(new Error('الميعاد ده متسجل للمديول ده قبل كده'), { status: 400 });
  let id = byId && byId.id, what;
  if (x.del) { run('DELETE FROM module_exams WHERE id=?', id); what = `اتمسح ميعاد امتحان ${byId.date}${byId.title ? ` (${byId.title})` : ''}`; }
  else if (byId) { run('UPDATE module_exams SET date=?, title=?, notified_at=CASE WHEN date<>? THEN NULL ELSE notified_at END WHERE id=?', d, t, d, id); what = `ميعاد الامتحان اتغير: ${byId.date} ← ${d}${t ? ` (${t})` : ''}`; }
  else { id = Number(run('INSERT INTO module_exams(module_id,date,title,created_at) VALUES(?,?,?,?)', mid, d, t, Date.now()).lastInsertRowid); what = `ميعاد امتحان جديد: ${d}${t ? ` (${t})` : ''}`; }
  try { require('./autocoord').ensure(); run('INSERT INTO ld_changes(lfile_id,kind,from_id,to_id,reason,by_id,at,batch_id,subject_id) VALUES(?,?,?,?,?,?,?,?,?)', null, 'exam', null, null, `${m.name}: ${what}${why ? ` · السبب: ${why}` : ''}`, u.id, Date.now(), m.batch_id, null); } catch { /* */ }
  D.audit(u.id, 'exam_edit', { module: mid, id, del: !!x.del, date: d, reason: why || null });
  if (u.role === 'coordinator' && m.supervisor_id) { const sp = one('SELECT tg_id FROM users WHERE id=? AND active=1', m.supervisor_id); if (sp && sp.tg_id) require('./bot').send(sp.tg_id, `📅 ${u.name} · دفعة ${m.bcode} · مديول ${m.name}\n${what}${why ? `\nالسبب: ${why}` : ''}`).catch(() => null); }
  return { ok: true, id };
}
function exams(u, { all: showAll } = {}) {
  ensure(); const bids = u.role === 'admin' || u.role === 'cs' ? null : all(`SELECT id FROM batches WHERE ${u.role === 'supervisor' ? 'supervisor_id' : 'coordinator_id'}=?`, u.id).map(r => r.id);
  if (bids && !bids.length) return [];
  const from = showAll ? '0000' : L.dayStr(Date.now() - 30 * 864e5);
  return all(`SELECT e.* FROM module_exams e JOIN modules m ON m.id=e.module_id WHERE e.date>=? ${bids ? `AND m.batch_id IN (${bids.map(Number).join(',')})` : ''} ORDER BY e.date`, from).map(examRow);
}
// full points if the reviews were confirmed (by both) 7+ days before the exam, minus 1/7 a day, 0 on the day itself
function examFrac(e) {
  if (!e.coord_done_at || !e.sup_ok_at) return daysTo(e.date) < 0 ? 0 : null;
  const before = (Date.parse(e.date + 'T12:00:00Z') - Date.parse(L.dayStr(e.coord_done_at) + 'T12:00:00Z')) / 864e5;
  return Math.max(0, Math.min(1, before / 7));
}
function reviewsFrac(bids, w) {
  ensure(); if (!bids.length) return 0.6;
  const f = L.dayStr(w.from), t = L.dayStr(w.to - 1);
  const ex = all(`SELECT e.* FROM module_exams e JOIN modules m ON m.id=e.module_id WHERE m.batch_id IN (${bids.map(Number).join(',')}) AND e.date>=? AND e.date<=?`, f, t).map(e => examFrac(e)).filter(x => x != null);
  return ex.length ? ex.reduce((a, b) => a + b, 0) / ex.length : 0.6;
}
function confirm(u, id, kind, note) {
  ensure(); const e = one('SELECT * FROM module_exams WHERE id=?', id) || fail(404, 'الامتحان مش موجود'), r = examRow(e);
  if (kind === 'coord') {
    if (!(u.role === 'admin' || u.id === r.coordinator_id)) fail(403, 'ماسك الدفعة بس');
    run('UPDATE module_exams SET coord_done_at=COALESCE(coord_done_at,?), coord_by=COALESCE(coord_by,?) WHERE id=?', Date.now(), u.id, id);
    notify([r.supervisor_id], `📚 ${u.name} أكد إن مراجعات موديول «${r.module}» (دفعة ${r.batch}) خلصت قبل امتحان ${r.date}.\nراجع ووافق:`, [[{ text: '✅ موافق، المراجعات كاملة', callback_data: `mx:s:${id}` }], [{ text: '↩️ لسه ناقصة', callback_data: `mx:n:${id}` }]]);
  } else if (kind === 'sup') {
    if (!(u.role === 'admin' || u.id === r.supervisor_id)) fail(403, 'مشرف الدفعة بس'); if (!e.coord_done_at) fail(400, 'ماسك الدفعة لسه ما أكدش إن المراجعات خلصت');
    run('UPDATE module_exams SET sup_ok_at=?, sup_by=?, sup_note=NULL WHERE id=?', Date.now(), u.id, id);
    notify([r.coordinator_id], `✅ ${u.name} وافق على مراجعات موديول «${r.module}» قبل امتحان ${r.date}. برافو 👏`);
  } else if (kind === 'reject') {
    if (!(u.role === 'admin' || u.id === r.supervisor_id)) fail(403, 'مشرف الدفعة بس');
    run('UPDATE module_exams SET coord_done_at=NULL, coord_by=NULL, sup_ok_at=NULL, sup_by=NULL, sup_note=? WHERE id=?', String(note || '').slice(0, 500) || 'لسه ناقصة', id);
    notify([r.coordinator_id], `↩️ ${u.name} شايف إن مراجعات موديول «${r.module}» لسه ناقصة (امتحان ${r.date}).${note ? `\n${note}` : ''}\nكمّلها وأكّد تاني.`, [[{ text: '✅ المراجعات خلصت', callback_data: `mx:c:${id}` }]]);
  } else fail(400, 'غلط');
  return { ok: true, exam: examRow(one('SELECT * FROM module_exams WHERE id=?', id)) };
}
function notify(ids, text, rows) { const bot = require('./bot'); for (const id of ids.filter(Boolean)) { const p = one('SELECT tg_id FROM users WHERE id=? AND active=1', id); if (p && p.tg_id) bot.send(p.tg_id, text, rows ? { reply_markup: { inline_keyboard: rows } } : {}).catch(() => null); } }
// a week before each exam: tell the coordinator and the supervisor; on the day before: remind if not confirmed
const lastLink = {};
async function tick() {
  ensure(); const today = L.dayStr();
  if (Date.now() - (lastLink[D.aid()] || 0) > 30 * 60e3) { lastLink[D.aid()] = Date.now(); try { linkLectures(); } catch (e) { console.error('link lectures', e.message); } }
  for (const e of all('SELECT * FROM module_exams WHERE date>=? AND date<=?', today, L.dayStr(Date.now() + 7 * 864e5))) {
    const r = examRow(e), key = `mx:${e.id}:${r.days <= 1 ? 'last' : 'week'}`;
    if (one('SELECT 1 FROM alert_log WHERE key=?', key)) continue; if (r.days <= 1 && e.sup_ok_at) continue;
    run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', key, Date.now());
    const head = `📅 امتحان موديول «${r.module}» (دفعة ${r.batch} · ${r.uni}) ${r.days === 0 ? 'النهارده' : r.days === 1 ? 'بكرة' : `بعد ${r.days} أيام`} — ${e.date}${e.title ? ` · ${e.title}` : ''}`;
    if (!e.coord_done_at) notify([r.coordinator_id], `${head}\nلازم المراجعات على الموديول كله تخلص. كل ما تخلّصها بدري، كل ما تاخد نقط «تنظيم المراجعات» كاملة (قبلها بأسبوع = كاملة، وكل يوم بعد كده بينقص).`, [[{ text: '✅ المراجعات خلصت', callback_data: `mx:c:${e.id}` }]]);
    notify([r.supervisor_id], `${head}\n${e.coord_done_at ? 'ماسك الدفعة أكد إن المراجعات خلصت، ومستني موافقتك.' : 'ماسك الدفعة لسه ما أكدش إن المراجعات خلصت.'}`, e.coord_done_at && !e.sup_ok_at ? [[{ text: '✅ موافق، المراجعات كاملة', callback_data: `mx:s:${e.id}` }], [{ text: '↩️ لسه ناقصة', callback_data: `mx:n:${e.id}` }]] : null);
  }
}
async function onCallback(q, u) {
  const bot = require('./bot'), [, k, id] = String(q.data).split(':');
  try { const r = confirm(u, Number(id), k === 'c' ? 'coord' : k === 's' ? 'sup' : 'reject');
    await bot.answer(q, k === 'n' ? 'اتبعت لماسك الدفعة' : 'اتسجل ✓');
    return bot.editKeyboard(q, [[{ text: k === 'c' ? '✅ أكدت، مستني المشرف' : k === 's' ? '✅ وافقت' : '↩️ رجعتها لماسك الدفعة', callback_data: 'noop' }]]);
  } catch (e) { return bot.answer(q, e.message); }
}
// v2.20 open issues for a batch: no modules, open modules without exam dates, exams coming soon without confirmed reviews
function batchIssues(bid, T = Date.now()) {
  ensure(); const out = [], today = L.dayStr(T), ms = all("SELECT * FROM modules WHERE batch_id=?", bid), open = ms.filter(m => m.status === 'open');
  if (!ms.length) out.push({ key: `nomod:${bid}`, text: 'مفيهاش موديولات متسجلة. ضيف موديولات الدفعة ومواعيد امتحاناتها', sev: 2 });
  for (const m of open) {
    const ex = all('SELECT * FROM module_exams WHERE module_id=? ORDER BY date', m.id);
    if (!ex.length) out.push({ key: `noexam:${m.id}`, text: `موديول «${m.name}» لسه ما اتحددلوش مواعيد امتحانات`, sev: 2 });
    for (const e of ex) { const d = daysTo(e.date); if (d < 0 || d > 14 || (e.coord_done_at && e.sup_ok_at)) continue;
      out.push({ key: `exam:${e.id}`, text: `امتحان «${m.name}»${e.title ? ` (${e.title})` : ''} ${d === 0 ? 'النهارده' : `بعد ${d} يوم`} (${e.date}) · ${e.coord_done_at ? 'ماسك الدفعة أكد المراجعات، مستني موافقة المشرف' : 'المراجعات لسه ما اتأكدتش'}`, sev: d <= 7 ? 3 : 1 }); }
  }
  return out;
}
module.exports = { examEdit, statusLog, linkLectures, modSubjects, setSubjects, batchIssues, TRACK, TERM, ensure, list, save, setStatus, remove, openFor, exams, confirm, reviewsFrac, tick, onCallback, examFrac };
