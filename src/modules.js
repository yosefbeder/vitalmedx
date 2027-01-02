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
    CREATE TABLE IF NOT EXISTS module_log(id INTEGER PRIMARY KEY, module_id INTEGER NOT NULL, action TEXT NOT NULL, reason TEXT, by_id INTEGER, at INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS mod_batch ON modules(batch_id);
    CREATE TABLE IF NOT EXISTS module_exams(id INTEGER PRIMARY KEY, module_id INTEGER NOT NULL, date TEXT NOT NULL, title TEXT, coord_done_at INTEGER, coord_by INTEGER, sup_ok_at INTEGER, sup_by INTEGER, sup_note TEXT, notified_at INTEGER, created_at INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS mex_mod ON module_exams(module_id, date);`);
  for (const [c, d] of [['module_id', 'INTEGER'], ['show_module', 'INTEGER NOT NULL DEFAULT 0']]) { try { D.cur().exec(`ALTER TABLE lectures ADD COLUMN ${c} ${d}`); } catch {} }
  try { D.cur().exec('ALTER TABLE modules ADD COLUMN done_ok INTEGER'); } catch { /* */ } try { D.cur().exec('ALTER TABLE modules ADD COLUMN no_rev INTEGER NOT NULL DEFAULT 0'); } catch { /* */ } // v2.46.24 a module with no revisions (the follower / the supervisor sets it) // v2.46.11 «انتهى» by hand before its end date: confirmed
  D.cur().exec('CREATE TABLE IF NOT EXISTS module_subjects(module_id INTEGER NOT NULL, subject_id INTEGER NOT NULL, PRIMARY KEY(module_id, subject_id))'); try { D.cur().exec('DELETE FROM module_subjects WHERE module_id NOT IN (SELECT id FROM modules)'); } catch { /* first run */ } // v2.29 the subjects of each module (leaders pick from them)
}
const modSubjects = mid => all('SELECT s.id, s.name FROM module_subjects ms JOIN subjects s ON s.id=ms.subject_id WHERE ms.module_id=? ORDER BY s.name', mid);
function setSubjects(mid, ids, names) {
  const want = new Set((ids || []).map(Number).filter(Boolean));
  for (const n of (names || []).map(x => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 60)).filter(x => x.length >= 2)) { const ex = require('./subjmerge').canonRow(one('SELECT id, active, merged_into FROM subjects WHERE name=? COLLATE NOCASE', n)); if (ex) { if (!ex.active) run('UPDATE subjects SET active=1 WHERE id=?', ex.id); want.add(ex.id); } else want.add(Number(run('INSERT INTO subjects(name,active,created_at) VALUES(?,1,?)', n, Date.now()).lastInsertRowid)); }
  run('DELETE FROM module_subjects WHERE module_id=?', mid); for (const sid of want) run('INSERT OR IGNORE INTO module_subjects(module_id,subject_id) VALUES(?,?)', mid, sid);
}
const fail = (s, m) => { throw Object.assign(new Error(m), { status: s }); };
const batchOf = id => one('SELECT * FROM batches WHERE id=?', id);
const canManage = (u, bid) => u.role === 'admin' || (u.role === 'supervisor' && (batchOf(bid) || {}).supervisor_id === u.id);
const canSee = (u, bid) => { const b = batchOf(bid) || {}; return u.role === 'admin' || u.role === 'cs' || b.supervisor_id === u.id || b.coordinator_id === u.id; };
const day = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
const daysTo = d => Math.round((Date.parse(d + 'T12:00:00Z') - Date.parse(L.dayStr() + 'T12:00:00Z')) / 864e5);

function list(u, bid) {
  ensure(); if (!canSee(u, bid)) fail(403, 'مش مسموح'); let subs = {}; try { if (L.seeSubs(u)) subs = require('./nerdio').subsList(); /* v2.53 */ } catch { /* */ }
  return all('SELECT * FROM modules WHERE batch_id=? ORDER BY term, ord, id', bid).map(m => ({ ...m, subscribers: m.nerdio_ok && m.nerdio_course_id && subs[m.id] && subs[m.id].course_id === m.nerdio_course_id ? subs[m.id] : null, state: modState(m), track_label: TRACK[m.track] || '', term_label: TERM[m.term] || '', exams: all('SELECT * FROM module_exams WHERE module_id=? ORDER BY date', m.id).map(e => ({ ...e, no_rev: revExempt(m.id) })), subjects: modSubjects(m.id), lectures: (one('SELECT COUNT(*) n FROM lectures WHERE module_id=?', m.id) || {}).n }));
}
function save(u, b) {
  ensure(); const bid = Number(b.batch_id), id = Number(b.id) || null; if (!batchOf(bid)) fail(400, 'الدفعة مش موجودة'); if (!canManage(u, bid)) fail(403, 'المشرف بتاع الدفعة أو الأدمن بس');
  const name = String(b.name || '').trim().slice(0, 150) || fail(400, 'اكتب اسم الموديول');
  const code = String(b.code || '').trim().slice(0, 40) || null, track = TRACK[b.track] ? b.track : fail(400, 'اختار بشري ولا تمريض'), term = TERM[b.term] ? b.term : fail(400, 'اختار الترم');
  const ord = Number.parseInt(L.toEn(b.ord), 10); if (!(ord >= 1 && ord <= 50)) fail(400, 'اكتب ترتيب الموديول (رقم)');
  const parallel = b.parallel === true || b.parallel === 1 || b.parallel === '1' || b.parallel === 'on' ? 1 : 0;
  const was = id ? one('SELECT start_date, end_date FROM modules WHERE id=?', id) || {} : {}; // v2.46.14 a save that doesn't send a date keeps the one there (only an empty field clears it)
  const sd = b.start_date === undefined ? (was.start_date || null) : day(b.start_date), ed = b.end_date === undefined ? (was.end_date || null) : day(b.end_date); if (sd && ed && ed < sd) fail(400, 'النهاية قبل البداية');
  // same order in the same batch + term: only allowed when every module on it runs in parallel
  const same = all('SELECT * FROM modules WHERE batch_id=? AND term=? AND ord=? AND id<>?', bid, term, ord, id || 0);
  if (same.length && (!parallel || same.some(m => !m.parallel))) fail(400, `الترتيب ${ord} واخده «${same[0].name}»${parallel ? ' وهو مش بالتوازي' : ''}. ${parallel ? 'خلي الموديولين «بالتوازي»' : 'اختار ترتيب تاني أو علّم «بيمشي بالتوازي»'}.`);
  if (code && one('SELECT 1 FROM modules WHERE batch_id=? AND lower(code)=lower(?) AND id<>?', bid, code, id || 0)) fail(400, 'الكود ده مستخدم لموديول تاني في نفس الدفعة');
  let mid = id;
  if (id) { const m = one('SELECT * FROM modules WHERE id=? AND batch_id=?', id, bid) || fail(404, 'مش موجود'); run('UPDATE modules SET name=?, code=?, track=?, term=?, ord=?, parallel=?, start_date=?, end_date=? WHERE id=?', name, code, track, term, ord, parallel, sd, ed, m.id);
    if ((m.start_date || null) !== (sd || null) || (m.end_date || null) !== (ed || null)) { const t = (a, b2) => `${a || '—'} ← ${b2 || '—'}`; run('INSERT INTO module_log(module_id,action,reason,by_id,at) VALUES(?,?,?,?,?)', m.id, 'dates', `البداية ${t(m.start_date, sd)} · النهاية ${t(m.end_date, ed)}`, (typeof u === 'object' && u && u.id) || null, Date.now()); } } // v2.46.12 who changed the dates, when, from what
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
// v2.46.11 the state of a module from its dates: لسه ما بدأش · شغال · في آخره (last 7 days) · انتهى. «انتهى» by hand before its end only when confirmed
const ST_L = { soon: 'لسه ما بدأش', running: 'شغال', ending: 'في آخره', done: 'انتهى', nodates: 'من غير تواريخ', noend: 'ناقص تاريخ النهاية' };
function modState(m, day = L.dayStr()) { let k;
  if (m.status === 'done' && (m.done_ok || (m.end_date && m.end_date < day))) k = 'done';
  else if (m.status === 'done' && !m.end_date) k = m.start_date ? 'noend' : 'nodates'; // v2.46.12 marked «انتهى» with no end date: not trusted, the dates are asked for
  else if (!m.start_date && !m.end_date) k = 'nodates';
  else if (m.start_date && day < m.start_date) k = 'soon';
  else if (m.end_date && day > m.end_date) k = 'done';
  else if (m.end_date && (Date.parse(m.end_date) - Date.parse(day)) / 864e5 <= 7) k = 'ending';
  else k = 'running';
  return { k, label: ST_L[k], early: m.status === 'done' && !!m.end_date && m.end_date >= day }; }
function setStatus(u, id, done, reason, confirmEarly = false) {
  ensure(); const m = one('SELECT * FROM modules WHERE id=?', id) || fail(404, 'مش موجود'); if (!canManage(u, m.batch_id)) fail(403, 'مش مسموح');
  if (done && m.end_date && m.end_date >= L.dayStr() && !confirmEarly) { const e = new Error(`الموديول ده تواريخه لسه شغالة (لحد ${m.end_date}). متأكد إنه انتهى؟`); e.status = 409; e.need_confirm = true; throw e; }
  if (done && !m.end_date && !confirmEarly) { const e = new Error('الموديول ده مالوش تاريخ نهاية. الأحسن تحط تاريخ النهاية وهو هيقفل لوحده. متأكد إنه انتهى؟'); e.status = 409; e.need_confirm = true; throw e; } // v2.46.12
  const why = String(reason || '').trim().slice(0, 300); if (!done && m.status === 'done' && !why) fail(400, 'اكتب سبب إعادة فتح الموديول');
  run('UPDATE modules SET status=?, done_at=?, done_ok=? WHERE id=?', done ? 'done' : 'open', done ? Date.now() : null, done && confirmEarly ? 1 : null, id);
  run('INSERT INTO module_log(module_id,action,reason,by_id,at) VALUES(?,?,?,?,?)', id, done ? 'done' : 'reopen', why || null, u.id, Date.now());
  D.audit(u.id, done ? 'module_done' : 'module_reopen', { id, reason: why || undefined }); return { ok: true };
}
const statusLog = mid => { ensure(); return all('SELECT ml.*, u.name by_name FROM module_log ml LEFT JOIN users u ON u.id=ml.by_id WHERE module_id=? ORDER BY at DESC LIMIT 30', mid); };
// v2.42 lectures without a module: the module of the same batch whose dates hold the day the lecture was sent (one module only, else left alone)
// v2.46.11 the module of a lecture: the batch's module running that day (dates), narrowed by the subject when several run together; one → it, several → the follower / supervisor picks
function moduleFor(bid, sid, at = Date.now(), openOnly = false) {
  ensure(); const day = L.dayStr(at), ms = all(`SELECT * FROM modules WHERE batch_id=?${openOnly ? " AND status='open'" : ''} ORDER BY term, ord, id`, bid); if (!ms.length) return { id: null, choices: [] };
  const run_ = ms.filter(m => m.start_date && m.start_date <= day && (!m.end_date || m.end_date >= day));
  let c = run_.length ? run_ : ms.filter(m => m.status === 'open' && !m.start_date); if (!c.length && ms.length === 1) c = ms;
  if (sid && c.length > 1) { const w = c.filter(m => one('SELECT 1 x FROM module_subjects WHERE module_id=? AND subject_id=?', m.id, sid)); if (w.length) c = w; }
  return c.length === 1 ? { id: c[0].id, choices: c } : { id: null, choices: c.map(m => ({ id: m.id, name: m.name, code: m.code })) }; }
function linkLectures() {
  ensure(); let n = 0; // v2.46.11 every lecture (also the old ones), by its date and subject
  for (const l of all('SELECT id, batch_id, subject_id, sent_at FROM lectures WHERE module_id IS NULL ORDER BY id DESC LIMIT 5000')) { const r = moduleFor(l.batch_id, l.subject_id, l.sent_at); if (r.id) { run('UPDATE lectures SET module_id=? WHERE id=? AND module_id IS NULL', r.id, l.id); n++; } }
  return n;
}
// the lectures that couldn't be placed by themselves: the team picks their module
function unplaced(u) { ensure(); const ids = L.batchIds(u), inB = ids ? ` AND l.batch_id IN (${(ids.length ? ids : [0]).join(',')})` : '';
  return all(`SELECT l.id, l.name, l.batch_id, l.subject_id, l.sent_at, b.code batch FROM lectures l JOIN batches b ON b.id=l.batch_id WHERE l.module_id IS NULL${inB} ORDER BY l.sent_at DESC LIMIT 300`).map(l => ({ ...l, subject: l.subject_id ? (one('SELECT name FROM subjects WHERE id=?', l.subject_id) || {}).name : null, choices: (() => { const r = moduleFor(l.batch_id, l.subject_id, l.sent_at); return r.choices.length ? r.choices : all('SELECT id, name, code FROM modules WHERE batch_id=? ORDER BY term, ord, id', l.batch_id); })() })); }
// v2.46.14 a lecture whose subject is in more than one module (or has no subject) stays without a module: the batch follower is asked once, with a button per module
async function askPlace() {
  ensure(); const k = 'mp_asked'; let asked = {}; try { asked = JSON.parse(D.setting(k) || '{}'); } catch { /* */ }
  const rows = unplaced({ role: 'admin' }).filter(l => l.sent_at > Date.now() - 14 * 864e5 && !asked[l.id] && (l.choices || []).length >= 2).slice(0, 10); if (!rows.length) return 0;
  const AC = require('./autocoord'), bot = require('./bot');
  for (const l of rows) { asked[l.id] = Date.now();
    const kb = { inline_keyboard: l.choices.slice(0, 6).map(c => [{ text: `${c.name}${c.code ? ` (${c.code})` : ''}`, callback_data: `ac:mp:${l.id}:${c.id}` }]) };
    const b = one('SELECT coordinator_id FROM batches WHERE id=?', l.batch_id) || {}, f = b.coordinator_id ? one('SELECT tg_id FROM users WHERE id=? AND active=1', b.coordinator_id) : null;
    const t = `📚 محاضرة #${l.id} «${l.name}» (${l.batch})${l.subject ? ` مادتها «${l.subject}»` : ''} مش متحطة على موديول${l.subject ? '، والمادة دي في أكتر من موديول' : ''}.\nتبع أنهي موديول؟ (من غيره مش هتترفع على نيرديو لوحدها)`;
    if (f && f.tg_id) await bot.send(f.tg_id, t, { reply_markup: kb }).catch(() => null); else await AC.tellAll(l.batch_id, t, kb).catch(() => null); }
  D.run("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", k, JSON.stringify(Object.fromEntries(Object.entries(asked).filter(([, t]) => t > Date.now() - 30 * 864e5))));
  return rows.length;
}
function placeLecture(u, lid, mid) { ensure(); const l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l) throw Object.assign(new Error('المحاضرة مش موجودة'), { status: 404 }); const ids = L.batchIds(u); if (ids && !ids.includes(l.batch_id)) throw Object.assign(new Error('مش مسموح'), { status: 403 });
  const m = one('SELECT id FROM modules WHERE id=? AND batch_id=?', mid, l.batch_id); if (!m) throw Object.assign(new Error('الموديول ده مش تبع دفعة المحاضرة'), { status: 400 }); run('UPDATE lectures SET module_id=? WHERE id=?', m.id, l.id); D.audit && D.audit(u.id, 'lecture_module', { lecture: l.id, module: m.id }); return { ok: true }; }
function remove(u, id) {
  ensure(); const m = one('SELECT * FROM modules WHERE id=?', id) || fail(404, 'مش موجود'); if (!canManage(u, m.batch_id)) fail(403, 'مش مسموح');
  if ((one('SELECT COUNT(*) n FROM lectures WHERE module_id=?', id) || {}).n) fail(400, 'الموديول ده عليه محاضرات، اعمله «انتهى» بدل ما تمسحه');
  run('DELETE FROM module_exams WHERE module_id=?', id); run('DELETE FROM module_subjects WHERE module_id=?', id); try { run('DELETE FROM nerdio_subj WHERE module_id=?', id); } catch { /* table not there yet */ } run('DELETE FROM modules WHERE id=?', id); return { ok: true };
}
// open modules a lecture can be sent under
const openFor = bid => { ensure(); return all("SELECT id, name, code, term, ord FROM modules WHERE batch_id=? AND status='open' ORDER BY term, ord", bid); };

/* ---------- exams ---------- */
// v2.47 a module whose batch is «🚫 معفية من المراجعات» or the module itself is exempted: no revisions asked, warned or counted
function revExempt(mid) { try { const r = one("SELECT COALESCE(m.no_rev,0) no_rev, b.rev_mode FROM modules m JOIN batches b ON b.id=m.batch_id WHERE m.id=?", mid); return !!r && (!!r.no_rev || r.rev_mode === 'none'); } catch { return false; } }
function examRow(e) {
  const m = one('SELECT m.*, b.code bcode, b.coordinator_id, b.supervisor_id, un.name uni FROM modules m JOIN batches b ON b.id=m.batch_id JOIN universities un ON un.id=b.university_id WHERE m.id=?', e.module_id) || {};
  const nm = id => (one('SELECT name FROM users WHERE id=?', id) || {}).name || null;
  return { ...e, module: m.name, module_code: m.code, batch_id: m.batch_id, batch: m.bcode, uni: m.uni, coordinator: nm(m.coordinator_id), supervisor: nm(m.supervisor_id), coordinator_id: m.coordinator_id, supervisor_id: m.supervisor_id,
    days: daysTo(e.date), coord_name: nm(e.coord_by), sup_name: nm(e.sup_by), frac: examFrac(e), no_rev: revExempt(e.module_id) };
}
// v2.46.7 the batch's follower adds / changes / removes exam dates too (only the dates; the module itself stays the supervisor's). A change by him → the supervisor is told (old → new) and it's logged with its reason
function examEdit(u, x) {
  ensure(); const byId = x.id ? one('SELECT * FROM module_exams WHERE id=?', Number(x.id)) : null; if (x.id && !byId) throw Object.assign(new Error('مش موجود'), { status: 404 });
  const mid = byId ? byId.module_id : Number(x.module_id), m = one('SELECT m.*, b.code bcode, b.supervisor_id, b.coordinator_id FROM modules m JOIN batches b ON b.id=m.batch_id WHERE m.id=?', mid); if (!m) throw Object.assign(new Error('اختار المديول'), { status: 400 });
  const okU = u.role === 'admin' || (u.role === 'supervisor' && m.supervisor_id === u.id) || (u.role === 'coordinator' && m.coordinator_id === u.id); if (!okU) throw Object.assign(new Error('مش مسموح'), { status: 403 });
  const why = String(x.reason || '').trim().slice(0, 300); if (byId && u.role === 'coordinator' && why.length < 3) throw Object.assign(new Error('اكتب سبب التعديل أو المسح'), { status: 400, need_reason: true });
  const d = x.del ? null : day(x.date); if (!x.del && !d) throw Object.assign(new Error('اكتب تاريخ الامتحان'), { status: 400 }); const t = x.del ? null : String(x.title || '').trim().slice(0, 100) || null;
  const toM = byId && x.move_to && Number(x.move_to) !== mid ? one('SELECT * FROM modules WHERE id=? AND batch_id=?', Number(x.move_to), m.batch_id) : null; if (byId && x.move_to && Number(x.move_to) !== mid && !toM) throw Object.assign(new Error('الموديول ده مش في نفس الدفعة'), { status: 400 }); // v2.46.12 move an exam to another module of the batch
  if (toM && one('SELECT 1 FROM module_exams WHERE module_id=? AND date=?', toM.id, d)) throw Object.assign(new Error(`الميعاد ده متسجل لموديول ${toM.name} قبل كده`), { status: 400 });
  if (d && one('SELECT 1 FROM module_exams WHERE module_id=? AND date=? AND id<>?', mid, d, byId ? byId.id : 0)) throw Object.assign(new Error('الميعاد ده متسجل للمديول ده قبل كده'), { status: 400 });
  let id = byId && byId.id, what;
  if (x.del) { run('DELETE FROM module_exams WHERE id=?', id); what = `اتمسح ميعاد امتحان ${byId.date}${byId.title ? ` (${byId.title})` : ''}`; }
  else if (byId) { run('UPDATE module_exams SET date=?, title=?, module_id=?, notified_at=CASE WHEN date<>? THEN NULL ELSE notified_at END WHERE id=?', d, t, toM ? toM.id : mid, d, id); what = toM ? `امتحان ${d}${t ? ` (${t})` : ''} اتنقل من ${m.name} لـ ${toM.name}` : `ميعاد الامتحان اتغير: ${byId.date} ← ${d}${t ? ` (${t})` : ''}`; }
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
  const ex = all(`SELECT e.* FROM module_exams e JOIN modules m ON m.id=e.module_id JOIN batches b ON b.id=m.batch_id WHERE m.batch_id IN (${bids.map(Number).join(',')}) AND COALESCE(m.no_rev,0)=0 AND COALESCE(b.rev_mode,'')<>'none' AND e.date>=? AND e.date<=?`, f, t) /* v2.46.24 an exempted batch / module isn't counted */.map(e => examFrac(e)).filter(x => x != null);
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
  // v2.46.11 a module whose end date passed is closed by itself; one marked «انتهى» by hand before its dates (not confirmed) opens again once
  for (const m of all("SELECT * FROM modules WHERE status='open' AND end_date IS NOT NULL AND end_date<>'' AND end_date<?", today)) { run("UPDATE modules SET status='done', done_at=? WHERE id=?", Date.now(), m.id); run('INSERT INTO module_log(module_id,action,reason,by_id,at) VALUES(?,?,?,?,?)', m.id, 'done', 'خلص بتاريخه (لوحده)', null, Date.now()); }
  if (!D.setting('v24611_subtask')) { try { run("UPDATE task_defs SET active=0 WHERE role='cs' AND title LIKE '%أرقام الاشتراكات%'"); } catch { /* */ } run("INSERT INTO settings(key,value) VALUES('v24611_subtask','1') ON CONFLICT(key) DO NOTHING"); } // v2.46.11 the numbers come from Nerdio every day now
  for (const m of all("SELECT * FROM modules WHERE status='done' AND COALESCE(done_ok,0)=0 AND (end_date IS NULL OR end_date='' OR end_date>=?) AND id IN (SELECT module_id FROM module_exams WHERE date>=?)", today, today)) { // v2.46.12 «انتهى» but an exam is still ahead → open again
    run("UPDATE modules SET status='open', done_at=NULL WHERE id=?", m.id); run('INSERT INTO module_log(module_id,action,reason,by_id,at) VALUES(?,?,?,?,?)', m.id, 'reopen', 'اتعلّم انتهى وعليه امتحان لسه جاي: رجع شغال لوحده', null, Date.now()); }
  if (!D.setting('v24612_exams')) { try { const SD = require('./subjdict'); for (const e of all('SELECT e.*, m.batch_id, m.name mname, m.nerdio_module mnx FROM module_exams e JOIN modules m ON m.id=e.module_id WHERE e.title IS NOT NULL')) { // v2.46.12 «امتحان كيسز باطنة» put under Movement → Internal Medicine
      if (Math.max(SD.fit(e.title, e.mname), SD.fit(e.title, e.mnx || '')) > 0) continue; const f = all('SELECT * FROM modules WHERE batch_id=? AND id<>?', e.batch_id, e.module_id).filter(m => Math.max(SD.fit(e.title, m.name), SD.fit(e.title, m.nerdio_module || '')) === 2);
      if (f.length === 1 && !one('SELECT 1 x FROM module_exams WHERE module_id=? AND date=?', f[0].id, e.date)) run('UPDATE module_exams SET module_id=? WHERE id=?', f[0].id, e.id); } } catch (er) { console.error('v24612 exams', er.message); }
    run("INSERT INTO settings(key,value) VALUES('v24612_exams','1') ON CONFLICT(key) DO NOTHING"); }
  if (!D.setting('v24611_exams')) { mergeExams(); run("INSERT INTO settings(key,value) VALUES('v24611_exams','1') ON CONFLICT(key) DO NOTHING"); } // v2.46.11 one source of exams
  else if (one('SELECT 1 x FROM exams LIMIT 1')) mergeExams();
  if (!D.setting('v24614_dates')) { run("INSERT INTO settings(key,value) VALUES('v24614_dates',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(Date.now())); // v2.46.14 the end date that disappeared (Endocrine 2-3-3, was 15/02/2027)
    for (const m of all("SELECT id FROM modules WHERE (end_date IS NULL OR end_date='') AND lower(code)='2-3-3' AND lower(name) LIKE 'endocrine%reproductive%'")) { run("UPDATE modules SET end_date='2027-02-15' WHERE id=?", m.id); run('INSERT INTO module_log(module_id,action,reason,by_id,at) VALUES(?,?,?,?,?)', m.id, 'dates', 'النهاية — ← 2027-02-15 (رجعت بعد ما اتمسحت)', null, Date.now()); } }
  if (!D.setting('v24611_mod')) { for (const m of all("SELECT * FROM modules WHERE status='done' AND COALESCE(done_ok,0)=0 AND end_date IS NOT NULL AND end_date>=?", today)) { run("UPDATE modules SET status='open', done_at=NULL WHERE id=?", m.id); run('INSERT INTO module_log(module_id,action,reason,by_id,at) VALUES(?,?,?,?,?)', m.id, 'reopen', 'اتعلّم انتهى قبل تاريخه: رجع شغال حسب تواريخه', null, Date.now()); } run("INSERT INTO settings(key,value) VALUES('v24611_mod','1') ON CONFLICT(key) DO NOTHING"); }
  { const k = 'mnd:' + today; if (!one('SELECT 1 FROM alert_log WHERE key=?', k)) { run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', k, Date.now()); const by = {};
    for (const m of all("SELECT m.*, b.code, b.supervisor_id FROM modules m JOIN batches b ON b.id=m.batch_id WHERE (m.status='open' OR COALESCE(m.done_ok,0)=0) AND b.active=1 AND (m.start_date IS NULL OR m.start_date='' OR m.end_date IS NULL OR m.end_date='')")) (by[m.supervisor_id] ||= []).push(m);
    // v2.48 exactly what's missing (a module with its start date only was listed as «من غير تواريخ»)
    const miss = m => { const s0 = !m.start_date, e0 = !m.end_date; return s0 && e0 ? 'ناقص البداية والنهاية' : s0 ? `ناقص تاريخ البداية (النهاية ${m.end_date})` : `ناقص تاريخ النهاية (البداية ${m.start_date})`; };
    for (const [sid, ms] of Object.entries(by)) notify([Number(sid)], `📚 فيه ${ms.length} موديول مفتوح تواريخه ناقصة:\n${ms.slice(0, 15).map(m => `• ${m.code} · ${m.name}: ${miss(m)}`).join('\n')}\nكمّل التواريخ من «📚 الموديولات» عشان حالتها تتحسب صح.`); } }
  if (Date.now() - (lastLink[D.aid()] || 0) > 30 * 60e3) { lastLink[D.aid()] = Date.now(); try { linkLectures(); } catch (e) { console.error('link lectures', e.message); } }
  for (const e of all('SELECT * FROM module_exams WHERE date>=? AND date<=?', today, L.dayStr(Date.now() + 7 * 864e5))) {
    if (revExempt(e.module_id)) continue; // v2.47 a batch / module exempted from revisions: no «finish the revisions» messages
    const r = examRow(e), key = `mx:${e.id}:${r.days <= 1 ? 'last' : 'week'}`;
    if (one('SELECT 1 FROM alert_log WHERE key=?', key)) continue; if (r.days <= 1 && e.sup_ok_at) continue;
    run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', key, Date.now());
    const head = `📅 امتحان موديول «${r.module}» (دفعة ${r.batch} · ${r.uni}) ${r.days === 0 ? 'النهارده' : r.days === 1 ? 'بكرة' : `بعد ${r.days} أيام`} — ${e.date}${e.title ? ` · ${e.title}` : ''}`;
    if (!e.coord_done_at) notify([r.coordinator_id], `${head}\nلازم المراجعات على الموديول كله تخلص. كل ما تخلّصها بدري، كل ما تاخد نقط «تنظيم المراجعات» كاملة (قبلها بأسبوع = كاملة، وكل يوم بعد كده بينقص).`, [[{ text: '✅ المراجعات خلصت', callback_data: `mx:c:${e.id}` }]]);
    notify([r.supervisor_id], `${head}\n${e.sup_ok_at ? `✅ اتوافق إن المراجعات كاملة (${L.dayStr(e.sup_ok_at)})، مفيش حاجة مطلوبة منك.` : e.coord_done_at ? 'ماسك الدفعة أكد إن المراجعات خلصت، ومستني موافقتك.' : 'ماسك الدفعة لسه ما أكدش إن المراجعات خلصت.'}`, e.coord_done_at && !e.sup_ok_at ? [[{ text: '✅ موافق، المراجعات كاملة', callback_data: `mx:s:${e.id}` }], [{ text: '↩️ لسه ناقصة', callback_data: `mx:n:${e.id}` }]] : null);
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
    for (const e of ex) { const d = daysTo(e.date); if (d < 0 || d > 14 || (e.coord_done_at && e.sup_ok_at) || revExempt(m.id)) continue; // v2.47 exempted: nothing to confirm
      out.push({ key: `exam:${e.id}`, text: `امتحان «${m.name}»${e.title ? ` (${e.title})` : ''} ${d === 0 ? 'النهارده' : `بعد ${d} يوم`} (${e.date}) · ${e.coord_done_at ? 'ماسك الدفعة أكد المراجعات، مستني موافقة المشرف' : 'المراجعات لسه ما اتأكدتش'}`, sev: d <= 7 ? 3 : 1 }); }
  }
  return out;
}
function allModules(u) { ensure(); const ids = L.batchIds(u), inB = ids ? ` AND m.batch_id IN (${(ids.length ? ids : [0]).join(',')})` : '';
  let subs = {}; try { if (L.seeSubs(u)) subs = Object.fromEntries(all('SELECT * FROM module_subs').map(r => [r.module_id, r])); /* v2.53 */ } catch { /* not yet */ }
  return all(`SELECT m.*, b.code batch_code, b.year batch_year, un.name uni FROM modules m JOIN batches b ON b.id=m.batch_id JOIN universities un ON un.id=b.university_id WHERE b.active=1${inB} ORDER BY b.code, m.term, m.ord, m.id`).map(m => ({ id: m.id, name: m.name, code: m.code || null, batch: { id: m.batch_id, code: m.batch_code, year: m.batch_year, uni: m.uni }, start_date: m.start_date || null, end_date: m.end_date || null, state: modState(m),
    nerdio: m.nerdio_course_id ? { course_id: m.nerdio_course_id, title: m.nerdio_module || null, linked: !!m.nerdio_ok } : null, exams: all('SELECT id, date, title, coord_done_at, sup_ok_at FROM module_exams WHERE module_id=? ORDER BY date', m.id), lectures: (one('SELECT COUNT(*) n FROM lectures WHERE module_id=?', m.id) || {}).n, subscribers: subs[m.id] || null })); }
// v2.46.11 one source of exams: the module. An old batch exam goes to its module (the one running around its date, or by its name); the same exam twice is kept once
function examModule(bid, date, name) { ensure(); const ms = all('SELECT * FROM modules WHERE batch_id=? ORDER BY term, ord, id', bid); if (!ms.length) return null; if (ms.length === 1) return ms[0].id;
  const nm = String(name || '').toLowerCase(), byName = ms.filter(m => nm && (nm.includes(String(m.name).toLowerCase()) || (m.code && nm.includes(String(m.code).toLowerCase())))); if (byName.length === 1) return byName[0].id;
  { const SD = require('./subjdict'), t = Date.parse(date), live = m => !m.start_date || Date.parse(m.start_date) - 30 * 864e5 <= t; // v2.46.12 the subject in the exam's title («باطنة» → Internal Medicine), by the dictionary
    for (const lvl of [2, 1]) { const f = ms.filter(m => live(m) && (SD.fit(name || '', m.name) >= lvl || SD.fit(name || '', m.nerdio_module || '') >= lvl)); if (f.length === 1) return f[0].id; } }
  const t = Date.parse(date), near = ms.filter(m => m.start_date && Date.parse(m.start_date) <= t && (!m.end_date || Date.parse(m.end_date) + 21 * 864e5 >= t)).sort((a, b) => Math.abs(Date.parse(a.end_date || date) - t) - Math.abs(Date.parse(b.end_date || date) - t));
  if (near.length) return near[0].id; const open = ms.filter(m => m.status === 'open'); return open.length === 1 ? open[0].id : null; }
function addExam(bid, date, title, uid, mid = null) { ensure();
  if (!mid && !one('SELECT 1 x FROM modules WHERE batch_id=?', bid)) { if (!one('SELECT 1 x FROM exams WHERE batch_id=? AND date=?', bid, date)) run('INSERT INTO exams(batch_id,date,name,created_by,created_at) VALUES(?,?,?,?,?)', bid, date, title || null, uid || null, Date.now()); return { ok: true, module_id: null }; } // a batch with no modules yet: kept on the batch, moved to its module once there is one
  const m = mid || examModule(bid, date, title); if (!m) { const e = new Error('اختار الموديول اللي الامتحان ده تبعه (الدفعة فيها كذا موديول)'); e.status = 400; e.need_module = true; throw e; }
  if (one('SELECT 1 x FROM module_exams WHERE module_id=? AND date=?', m, date)) return { ok: true, module_id: m, dup: true };
  run('INSERT INTO module_exams(module_id,date,title,created_at) VALUES(?,?,?,?)', m, date, title || null, Date.now()); return { ok: true, module_id: m }; }
function mergeExams() { ensure(); let moved = 0, dropped = 0;
  try { for (const e of all('SELECT * FROM exams ORDER BY id')) { const m = examModule(e.batch_id, e.date, e.name); if (!m) continue;
    if (one('SELECT 1 x FROM module_exams WHERE module_id=? AND date=?', m, e.date)) dropped++; else { run('INSERT INTO module_exams(module_id,date,title,created_at) VALUES(?,?,?,?)', m, e.date, e.name || null, e.created_at || Date.now()); moved++; }
    run('DELETE FROM exams WHERE id=?', e.id); } } catch (er) { console.error('merge exams', er.message); }
  for (const d of all('SELECT module_id, date, COUNT(*) n FROM module_exams GROUP BY module_id, date HAVING n>1')) { const rows = all('SELECT * FROM module_exams WHERE module_id=? AND date=? ORDER BY (sup_ok_at IS NOT NULL) DESC, (coord_done_at IS NOT NULL) DESC, (title IS NOT NULL) DESC, id', d.module_id, d.date); for (const r of rows.slice(1)) { run('DELETE FROM module_exams WHERE id=?', r.id); dropped++; } }
  return { moved, dropped }; }
module.exports = { revExempt, askPlace, examModule, addExam, mergeExams, allModules, modState, ST_L, moduleFor, unplaced, placeLecture, examEdit, statusLog, linkLectures, modSubjects, setSubjects, batchIssues, TRACK, TERM, ensure, list, save, setStatus, remove, openFor, exams, confirm, reviewsFrac, tick, onCallback, examFrac };
