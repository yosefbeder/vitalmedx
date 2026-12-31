'use strict';
// v2.35 automatic hand-off to Nerdio.
// When a lecture is fully approved (video + questions reviewed by the AI and the supervisor) it is pushed to Nerdio
// with everything Nerdio needs to place it without asking anyone: module, subject, doctor, title,
// theory/practical, main/review, published (visible to students).
// Transport 1 (works today): the team bot posts the files in a private "Nerdio inbox" channel where Nerdio's bot is admin.
//   Nerdio's bot reads the channel post, the caption carries a machine line «#NERDIO {json}». Files never touch anyone's phone.
// Transport 2 (when Nerdio has an API): the same JSON is POSTed to NERDIO_URL with NERDIO_TOKEN (Bearer).
const D = require('./db');
const { one, all, run, setting } = D;
const set = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
const bot = () => require('./bot');
let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid(); const db = D.cur();
  const cols = all('PRAGMA table_info(modules)').map(c => c.name); if (!cols.includes('nerdio_module')) db.exec('ALTER TABLE modules ADD COLUMN nerdio_module TEXT');
  if (!cols.includes('nerdio_course_id')) db.exec('ALTER TABLE modules ADD COLUMN nerdio_course_id TEXT');
  if (!cols.includes('share_link')) db.exec('ALTER TABLE modules ADD COLUMN share_link TEXT'); // v2.41 the course share link (CS bot «🔗 لينك مديول»)
  if (!cols.includes('nerdio_ok')) { // v2.37 a module is linked only after a person confirms it; older automatic picks become suggestions
    db.exec('ALTER TABLE modules ADD COLUMN nerdio_ok INTEGER NOT NULL DEFAULT 0; ALTER TABLE modules ADD COLUMN nerdio_sug_id TEXT; ALTER TABLE modules ADD COLUMN nerdio_sug_title TEXT; ALTER TABLE modules ADD COLUMN nerdio_sug_no TEXT; ALTER TABLE modules ADD COLUMN nerdio_synced_at INTEGER; ALTER TABLE modules ADD COLUMN nerdio_sync_note TEXT');
    db.exec('UPDATE modules SET nerdio_sug_id=nerdio_course_id, nerdio_sug_title=nerdio_module, nerdio_course_id=NULL WHERE nerdio_course_id IS NOT NULL');
  }
  db.exec(`CREATE TABLE IF NOT EXISTS nerdio_subj(module_id INTEGER NOT NULL, subject_id INTEGER NOT NULL, nerdio_subject TEXT NOT NULL, PRIMARY KEY(module_id, subject_id));
    CREATE TABLE IF NOT EXISTS nerdio_jobs(id INTEGER PRIMARY KEY, lecture_id INTEGER NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'pending', tries INTEGER NOT NULL DEFAULT 0, error TEXT, payload TEXT, msg_ids TEXT, created_at INTEGER NOT NULL, sent_at INTEGER);`);
  try { db.exec('ALTER TABLE nerdio_jobs ADD COLUMN place TEXT'); } catch { /* there */ }
  try { db.exec('ALTER TABLE nerdio_jobs ADD COLUMN claim_at INTEGER'); } catch { /* there */ }
  try { db.exec('ALTER TABLE nerdio_jobs ADD COLUMN hold_at INTEGER'); } catch { /* there */ } // v2.46.24 when the video started waiting for its file
  // v2.46.17 once: lectures the platform put on Nerdio by itself before «up = uploaded» (#239, #249) still showed «ماترفعتش»
  try { if (!(one("SELECT value FROM settings WHERE key='v24617_up'") || {}).value) { db.exec("INSERT INTO settings(key,value) VALUES('v24617_up','1') ON CONFLICT(key) DO UPDATE SET value='1'");
    for (const j of all("SELECT lecture_id, sent_at, msg_ids FROM nerdio_jobs WHERE status='sent' AND msg_ids LIKE '%\"video\":\"%'")) run('UPDATE lectures SET uploaded_at=COALESCE(uploaded_at,?), up_dash=1 WHERE id=? AND uploaded_at IS NULL', j.sent_at || Date.now(), j.lecture_id); } } catch (e) { console.error('v24617 up', e.message); } // v2.46.17 one upload at a time per lecture, even across two processes // v2.46.15 where it went up (course ← part ← folder)
}
const NX = () => require('./nerdiomcp');
const cfg = () => ({ on: setting('nerdio_on') === '1', chan: setting('nerdio_chan') || '', url: process.env.NERDIO_URL || setting('nerdio_url') || '', since: Number(setting('nerdio_since') || 0), mcp: NX().connected() });
// v2.39 may students download the PDFs we put on Nerdio? one switch per kind (lectures on, collections / question banks off by default)
const DL_DEF = { lectures: '1', collections: '0', bank: '0' };
const dlOn = kind => (setting('nerdio_dl_' + kind) ?? DL_DEF[kind]) === '1';
const NOTES_WAIT = 6 * 3600e3;
const notesOf = l => { if (!l || !l.notes_at) return []; try { return (JSON.parse(l.notes_files || '[]') || []).filter(x => x && x.f && x.k === 'pdf').slice(0, 5); } catch { return []; } };
// v2.52 the doctor's notes came after the lecture went up: the same job runs again and adds only what's missing (nothing goes up twice)
function notesLate(lid) { ensure(); const j = one('SELECT * FROM nerdio_jobs WHERE lecture_id=?', lid); if (!j) return false; if (j.status === 'sent') { let d = {}; try { d = JSON.parse(j.msg_ids || '{}') || {}; } catch { /* */ } d.notes_rerun = 1; run("UPDATE nerdio_jobs SET status='pending', tries=0, error=NULL, msg_ids=? WHERE id=?", JSON.stringify(d), j.id); } return true; }
const ready4 = l => !!(l && l.video_file && l.video_ok_at && (l.no_q || l.q_ok_at));
const noPhones = s => String(s || '').replace(/(?:\+?\d[\d\s-]{8,}\d)/g, '').trim();

function payload(l) {
  ensure(); const C = require('./clean');
  const m = l.module_id ? one('SELECT * FROM modules WHERE id=?', l.module_id) : null;
  const s = l.subject_id ? one('SELECT * FROM subjects WHERE id=?', l.subject_id) : null;
  const map = m && s ? one('SELECT nerdio_subject FROM nerdio_subj WHERE module_id=? AND subject_id=?', m.id, s.id) : null;
  const doc = one('SELECT name FROM users WHERE id=?', l.doctor_id) || {};
  const ac = (() => { try { return (D.core.prepare('SELECT name FROM academies WHERE id=?').get(D.aid()) || {}).name; } catch { return null; } })();
  return {
    v: 1, ref: `vm-${D.aid()}-${l.id}`, academy: ac || null,
    module: m ? (m.nerdio_module || C.cleanTitle(m.name)) : null, // a name the admin typed for Nerdio is used exactly as written
    subject: map ? map.nerdio_subject : s ? C.cleanTitle(s.name) : null,
    doctor: noPhones(doc.name) || null,
    title: C.cleanTitle(l.name),
    part: l.type === 'practical' ? 'practical' : 'theory', // نظري / عملي
    kind: l.type === 'revision' ? 'review' : 'main',      // مراجعة / أساسي
    visible: true,                                        // يتنشر للطلبة على طول (مش مخفي)
    guide: !!l.guide_id, gkind: l.guide_id ? ((one('SELECT kind FROM guides WHERE id=?', l.guide_id) || {}).kind || 'full') : null,
    has: { video: true, questions: !!(l.q_file && !l.no_q && !l.guide_id), summary: !!l.sum_path }
  };
}
const PART = { theory: 'نظري', practical: 'عملي' }, KIND = { main: 'أساسي', review: 'مراجعة' };
const human = p => `📤 لنيرديو: ${p.title}\n📚 ${p.module || '—'} ← ${p.subject || '—'}\n👨‍⚕️ ${p.doctor || '—'} · ${PART[p.part]} · ${KIND[p.kind]} · ${p.visible ? 'منشور للطلبة' : 'مخفي'}`;
const caption = p => { let c = `${human(p)}\n#NERDIO ${JSON.stringify(p)}`; return c.length > 1024 ? `#NERDIO ${JSON.stringify(p)}`.slice(0, 1024) : c; };

// queue a lecture once it is fully approved (called on every approval + a safety sweep in tick)
function queue(l) {
  ensure(); const c = cfg(); if (!c.on || !ready4(l)) return null;
  if (c.since && (l.video_ok_at || 0) < c.since) return null; // only lectures approved after the hand-off was switched on
  run('INSERT OR IGNORE INTO nerdio_jobs(lecture_id,created_at) VALUES(?,?)', l.id, Date.now());
  return one('SELECT * FROM nerdio_jobs WHERE lecture_id=?', l.id);
}
// v2.36 direct upload through Nerdio's MCP: course → (نظري/عملي/مراجعة) → subject → video + MCQ + Notes, visible to students
// never guess: a module uploads only to the Nerdio course a person linked (share link, or «أيوه» on the suggestion)
async function courseFor(m) {
  if (m && m.nerdio_course_id && m.nerdio_ok) return m.nerdio_course_id;
  throw Object.assign(new Error(`موديول «${m ? m.name : '—'}» لسه مش مربوط بكورس على نيرديو. اربطه من «🔗 نيرديو» (لينك المشاركة أو «أيوه» على الاقتراح)`), { mapping: true });
}
/* ---------- v2.37 module ↔ course link, suggestions, two-way subject sync ---------- */
const cache = new Map(); // academy → { at, list }
async function courseList(fresh) { const a = D.aid(), c = cache.get(a); if (!fresh && c && Date.now() - c.at < 10 * 60e3) return c.list; const list = await NX().courses(); cache.set(a, { at: Date.now(), list }); return list; }
const codeOf = s => (/(\d+)[.\-_ ](\d+)[.\-_ ](\d+)/.exec(String(s || '')) || []).slice(1).join('.');
function score(m, c) {
  const LD = require('./leaders'), name = require('./clean').cleanTitle(m.name); let sc = LD.similarity(name, c.title);
  const mc = codeOf(m.code) || codeOf(m.name), cc = codeOf(c.title); if (mc && cc) sc += mc === cc ? 0.45 : -0.3;
  return sc;
}
async function suggest(bid) {
  ensure(); const mods = all('SELECT * FROM modules WHERE batch_id=? ORDER BY ord, id', bid); if (!mods.some(m => !m.nerdio_ok)) return mods;
  const list = await courseList(), taken = new Set(all('SELECT nerdio_course_id id FROM modules WHERE nerdio_ok=1 AND nerdio_course_id IS NOT NULL').map(x => x.id));
  for (const m of mods.filter(x => !x.nerdio_ok)) {
    const no = new Set(String(m.nerdio_sug_no || '').split(',').filter(Boolean));
    const r = list.filter(c => !taken.has(c.id) && !no.has(c.id)).map(c => ({ c, s: score(m, c) })).sort((a, b) => b.s - a.s)[0];
    if (r && r.s >= 0.55) run('UPDATE modules SET nerdio_sug_id=?, nerdio_sug_title=? WHERE id=?', r.c.id, r.c.title, m.id); else run('UPDATE modules SET nerdio_sug_id=NULL, nerdio_sug_title=NULL WHERE id=?', m.id);
  }
  return all('SELECT * FROM modules WHERE batch_id=? ORDER BY ord, id', bid);
}
async function link(mid, { link: lk, course_id, accept } = {}) {
  ensure(); const m = one('SELECT * FROM modules WHERE id=?', mid); if (!m) throw Object.assign(new Error('الموديول مش موجود'), { status: 404 });
  const list = await courseList(true); let c = null;
  if (accept) { c = list.find(x => x.id === m.nerdio_sug_id); if (!c) throw Object.assign(new Error('الاقتراح ده مبقاش موجود، حط لينك الموديول'), { status: 400 }); }
  else if (course_id) c = list.find(x => x.id === course_id);
  else c = NX().courseFromLink(lk, list);
  if (!c) throw Object.assign(new Error('مش لاقي الكورس ده على حساب نيرديو المربوط. انسخ لينك المشاركة بتاع الموديول من نيرديو زي ما بتبعته للطلبة'), { status: 400 });
  const other = one('SELECT name FROM modules WHERE nerdio_ok=1 AND nerdio_course_id=? AND id<>?', c.id, m.id);
  if (other) throw Object.assign(new Error(`الكورس «${c.title}» مربوط بموديول «${other.name}» بالفعل`), { status: 400 });
  run('UPDATE modules SET nerdio_course_id=?, nerdio_module=?, nerdio_ok=1, nerdio_sug_id=NULL, nerdio_sug_title=NULL WHERE id=?', c.id, c.title, m.id);
  if (lk && /^https?:\/\/\S+$/i.test(String(lk).trim())) run('UPDATE modules SET share_link=? WHERE id=?', String(lk).trim(), m.id);
  D.audit && D.audit(null, 'nerdio_link', { module: m.id, course: c.id });
  run("UPDATE nerdio_jobs SET status='pending', tries=0, error=NULL WHERE status='error' AND lecture_id IN (SELECT id FROM lectures WHERE module_id=?)", m.id); // v2.46.24 what stopped because the module wasn't linked goes up now
  let sync = null; try { sync = await syncModule(m.id); } catch (e) { sync = { error: e.message }; }
  return { course: c, sync };
}
function reject(mid) { ensure(); const m = one('SELECT * FROM modules WHERE id=?', mid); if (!m) return; const no = [...new Set([...String(m.nerdio_sug_no || '').split(','), m.nerdio_sug_id].filter(Boolean))].slice(-30).join(','); run('UPDATE modules SET nerdio_sug_no=?, nerdio_sug_id=NULL, nerdio_sug_title=NULL WHERE id=?', no, mid); }
function unlink(mid) { ensure(); run('UPDATE modules SET nerdio_ok=0, nerdio_course_id=NULL WHERE id=?', mid); run('DELETE FROM nerdio_subj WHERE module_id=?', mid); }
// subjects added on either side appear on the other: Nerdio → the module's subjects here; here → a subject section on Nerdio (القسم النظري)
async function syncModule(mid) {
  ensure(); const MD = require('./modules'); MD.ensure();
  const m = one('SELECT * FROM modules WHERE id=?', mid); if (!m || !m.nerdio_ok || !m.nerdio_course_id) throw Object.assign(new Error('الموديول مش مربوط'), { status: 400 });
  const course = await NX().course(m.nerdio_course_id); if (!course) throw Object.assign(new Error('الكورس اتمسح من نيرديو'), { status: 400 });
  const there = new Map(); for (const sec of NX().subjectSections(course)) { const k = NX().canon(sec.title); if (k && !there.has(k)) there.set(k, NX().cleanName(sec.title)); }
  const here = new Map(); for (const x of MD.modSubjects(mid)) here.set(NX().canon(x.name), x);
  const allSubj = all('SELECT id, name FROM subjects'), byCanon = new Map(allSubj.map(x => [NX().canon(x.name), x]));
  const addedHere = [], addedThere = [];
  for (const [k, name] of there) {
    let sub = here.get(k);
    if (!sub) { sub = require('./subjmerge').canonRow(byCanon.get(k) ? one('SELECT * FROM subjects WHERE id=?', byCanon.get(k).id) : null); if (!sub) { run('INSERT OR IGNORE INTO subjects(name,active,created_at) VALUES(?,1,?)', name, Date.now()); sub = one('SELECT id, name FROM subjects WHERE name=? COLLATE NOCASE', name); }
      run('INSERT OR IGNORE INTO module_subjects(module_id,subject_id) VALUES(?,?)', mid, sub.id); addedHere.push(name); }
    run('INSERT INTO nerdio_subj(module_id,subject_id,nerdio_subject) VALUES(?,?,?) ON CONFLICT(module_id,subject_id) DO UPDATE SET nerdio_subject=excluded.nerdio_subject', mid, sub.id, name);
  }
  // v2.46.14 a subject here is no longer made as an (empty) folder on Nerdio: lectures go straight into the part (نظري/عملي/مراجعة)
  const note = addedHere.length || addedThere.length ? `${addedHere.length ? `اتضاف هنا: ${addedHere.join('، ')}` : ''}${addedHere.length && addedThere.length ? ' · ' : ''}${addedThere.length ? `اتضاف على نيرديو: ${addedThere.join('، ')}` : ''}` : 'المواد متطابقة';
  run('UPDATE modules SET nerdio_synced_at=?, nerdio_sync_note=? WHERE id=?', Date.now(), note, mid);
  return { added_here: addedHere, added_there: addedThere, subjects: there.size + addedThere.length };
}
// v2.46.14 one time: the empty subject folders the old sync made on Nerdio (it made a folder for every subject of the module).
// Deleted only when: empty (no video, file, quiz, live lesson or folder inside), named exactly like one of our subjects,
// directly under نظري / عملي / مراجعة, and made together with other such empty folders (a sync, not a person). Each one is logged.
async function cleanEmpty() {
  if (setting('nx_clean_done') || !NX().connected()) return; set('nx_clean_done', JSON.stringify({ at: Date.now(), running: true }));
  const subj = new Set(all('SELECT name FROM subjects').map(x => NX().canon(x.name))), KR = NX().KIND_RE, cands = [];
  for (const m of all("SELECT DISTINCT nerdio_course_id id FROM modules WHERE nerdio_ok=1 AND nerdio_course_id IS NOT NULL")) {
    await new Promise(r => setTimeout(r, Number(process.env.VMX_NX_GAP ?? 1500)));
    const c = await NX().course(m.id).catch(() => null); if (!c) continue; const secs = c.sections || [], S = new Map(secs.map(x => [x.id, x]));
    for (const x of secs) { const par = S.get(x.parentSectionId); if (!par || par.parentSectionId || !Object.values(KR).some(re => re.test(par.title))) continue;
      if ((x.content || []).length || (x.quizzes || []).length || (x.liveLessons || []).length || secs.some(y => y.parentSectionId === x.id)) continue;
      if (!subj.has(NX().canon(x.title))) continue; cands.push({ course: c.id, ctitle: c.title, id: x.id, title: x.title, at: Date.parse(x.createdAt || 0) || 0 }); }
  }
  const burst = x => cands.filter(y => y !== x && Math.abs(y.at - x.at) <= 10 * 60e3).length >= 2, del = [];
  for (const x of cands.filter(burst)) { try { await NX().change('delete:sections/[id]', { id: x.id }); del.push({ course: x.ctitle, folder: x.title }); } catch (e) { console.error('nx clean', x.id, e.message); } }
  set('nx_clean_done', JSON.stringify({ at: Date.now(), deleted: del, kept: cands.length - del.length })); D.audit && D.audit(null, 'nerdio_clean', { deleted: del.length });
  return del;
}
async function syncAll() {
  ensure(); if (!NX().connected()) return; const last = Number(setting('nerdio_sync_at') || 0); if (Date.now() - last < 6 * 3600e3) return; set('nerdio_sync_at', Date.now()); // v2.46.14 every 6 hours (was 30 minutes: ~50 big course pages each time slowed everything)
  for (const m of all("SELECT id FROM modules WHERE nerdio_ok=1 AND nerdio_course_id IS NOT NULL AND COALESCE(status,'')<>'done'")) { await new Promise(r => setTimeout(r, Number(process.env.VMX_NX_GAP ?? 1500))); try { await syncModule(m.id); } catch (e) { run('UPDATE modules SET nerdio_sync_note=? WHERE id=?', '⚠️ ' + e.message, m.id); } }
}
async function pushMcp(j, l, p, fail, forceCourse) {
  const m = one('SELECT * FROM modules WHERE id=?', l.module_id), done = (() => { try { return JSON.parse(j.msg_ids || '{}') || {}; } catch { return {}; } })(), tmp = [];
  const save = () => run('UPDATE nerdio_jobs SET msg_ids=? WHERE id=?', JSON.stringify(done), j.id);
  try {
    const courseId = forceCourse || await courseFor(m), kind = p.kind === 'review' ? 'review' : p.part;
    // v2.46.20 the place chosen in the first review (the file's card) when it still exists in the course; else where it goes by itself
    const at = async () => { const c0 = await NX().course(courseId).catch(() => null), pk = c0 && require('./nxplace').pickedFor(l, courseId, c0);
      if (c0 && done.section && done.course === courseId) { const s1 = (c0.sections || []).find(x => x.id === done.section); if (s1) return { section: s1, picked: !!done.picked }; } /* v2.46.24 a try after a failure goes on in the SAME place (never a second copy somewhere else) */ if (pk && pk.section_id) { const s0 = (c0.sections || []).find(x => x.id === pk.section_id); if (s0) return { section: s0, picked: true }; } if (pk && pk.lost) done.place_lost = pk.place; return NX().placeSection(courseId, kind, p.subject); };
    const { section, picked } = await at(), haveId = new Map(((section.content || []).map(x => [`${x.type}:${x.title}`, x.id || 'exists']))), have = { has: k => haveId.has(k) };
    done.course = courseId; done.section = section.id; if (picked) done.picked = 1; save();
    // v2.42 a lecture on several videos → one Nerdio video per part, in order («… - جزء 1 من 3»)
    const pts = l.parts > 1 ? all('SELECT n, file_id FROM lecture_parts WHERE lecture_id=? ORDER BY n', l.id) : [];
    const items = pts.length ? pts.map(x => [x.n === 1 ? 'video' : `video${x.n}`, 'VIDEO', `${p.title} - جزء ${x.n} من ${l.parts}`, () => NX().tgToFile(x.file_id, '.mp4'), 'video/mp4', `part${x.n}.mp4`]) : [['video', 'VIDEO', p.title, () => NX().tgToFile(l.video_file, '.mp4'), 'video/mp4', 'lecture.mp4']];
    const sumOk = p.has.summary && require('node:fs').existsSync(l.sum_path); // v2.46.14 our Notes go up (and become the quiz); the doctor's MCQ PDF only when there are no Notes
    if (p.has.questions && !sumOk) { const nt = require('./logic').notesOn() && (l.q_at || 0) >= Number(setting('notes_from') || 0); items.push(['questions', 'PDF', nt ? `Notes - ${p.title}` : `MCQ ${p.title}`, () => NX().tgToFile(l.q_file, '.pdf'), 'application/pdf', nt ? 'notes.pdf' : 'mcq.pdf']); } // v2.46.10 the doctor's notes
    notesOf(l).forEach((f, i, a) => items.push([i ? `dnotes${i + 1}` : 'dnotes', 'PDF', `Doctor Notes - ${p.title}${a.length > 1 ? ` (${i + 1})` : ''}`, () => NX().tgToFile(f.f, '.pdf'), 'application/pdf', `notes${i ? i + 1 : ''}.pdf`])); // v2.52 the doctor's own notes (his choice)
    if (sumOk) items.push(['summary', 'PDF', p.guide ? `${p.gkind === 'questions' ? 'Lecture + Questions' : 'Lecture Guide'} - ${p.title}` : `Notes ${p.title}`, async () => l.sum_path, 'application/pdf', p.guide ? 'guide.pdf' : 'notes.pdf']);
    for (const [k, type, title, get, mime, fname] of items) {
      if (done[k] || have.has(`${type}:${title}`)) { done[k] = done[k] && done[k] !== 'exists' ? done[k] : haveId.get(`${type}:${title}`) || done[k] || 'exists'; continue; } // v2.46.14 its real id (the quiz is made from it)
      { // v2.46.17 look again right before uploading: the same lecture already there (same video title, or its file under any of our names) → never a second copy
        const fresh = await at().then(r => (r.section && r.section.content) || []).catch(() => []), base = String(p.title).trim();
        const same = fresh.find(x => x.type === type && (x.title === title || (type === 'PDF' && k === 'summary' && [`Notes ${base}`, `Lecture + Questions - ${base}`, `Lecture Guide - ${base}`].includes(String(x.title).trim()))));
        if (same) { done[k] = same.id || 'exists'; save(); continue; } }
      let f; try { f = await get(); } catch (e) { if (/^video/.test(k) && (e.status === 413 || /20 ميجا|too big/i.test(e.message))) { done.video_skipped = 'الفيديو أكبر من 20 ميجا: يترفع بإيدك لحد ما سيرفر تليجرام المحلي يشتغل'; save(); continue; } throw e; }
      if (f !== l.sum_path) tmp.push(f);
      done[k] = await NX().uploadContent({ courseId, sectionId: section.id, title, type, file: f, mime, shareable: dlOn('lectures'), filename: `${p.title.replace(/[^\w\- ]+/g, '').slice(0, 60) || 'lecture'} - ${fname}` }); save();
    }
    if (done.video_skipped) run('UPDATE nerdio_jobs SET error=? WHERE id=?', '⚠️ ' + done.video_skipped, j.id);
    await quizFor(j, l, done, save, p.title).catch(e => { done.quiz_err = String(e.message).slice(0, 200); save(); }); // v2.46.10 the quiz goes up with it (never stops the lecture)
    j._done = done; return true;
  } catch (e) { return fail(e.message); } finally { for (const f of tmp) try { require('node:fs').unlinkSync(f); } catch { /* gone */ } }
}
const ensureSec = (...a) => NX().ensureSection(...a);
// v2.46.10 the end MCQs (+ the cases as written questions) of the lecture's guide → a quiz in the same Nerdio section, published at once. Once per lecture
function quizQs(g) { let j = {}; try { j = JSON.parse(g.json || '{}'); } catch { return []; }
  const L8 = 'ABCDEFGH', qs = (j.mcqs || []).filter(m => m && m.q && (m.options || []).length >= 2).map(m => ({ type: 'MCQ', text: String(m.q), options: m.options.map(String), correctOptionIndex: Math.max(0, L8.indexOf(String(m.answer || 'A').toUpperCase())), explanation: m.why ? String(m.why) : null }));
  for (const c of j.cases || []) (c.questions || []).forEach((q, i) => qs.push({ type: 'WRITTEN', text: `${String(c.scenario || '')}\n\n${String(q)}`, modelAnswer: (c.answers || [])[i] ? String(c.answers[i]) : null }));
  return qs; }
// v2.46.14 the quiz is Nerdio's own «تحويل لاختبار» on our Notes (the same button the team uses): an interactive quiz next to the lecture.
// Started once, then checked on the next ticks until Nerdio finishes; a failure is retried twice, then the follower is told.
async function quizFor(j, l, done, save, title) {
  if (done.quiz || setting('nx_quiz_on') === '0' || !done.section) return false;
  const idOk = v => typeof v === 'string' && v !== 'exists' && v !== 'true', cid = idOk(done.summary) ? done.summary : idOk(done.questions) ? done.questions : null; if (!cid) return false; // nothing to turn into a quiz (yet)
  const st = await NX().read('get:contents/[id]/quiz-generation', { id: cid }).catch(() => null), cur = st && st.current;
  if (cur && cur.status === 'COMPLETED' && cur.quizId) { done.quiz = cur.quizId; done.quiz_n = cur.questionCount || null; delete done.quiz_err; delete done.quiz_gen; save(); D.audit && D.audit(null, 'nerdio_quiz', { lecture: l.id, n: cur.questionCount || 0 }); return true; }
  if (cur && !/FAIL|ERROR|CANCEL/i.test(cur.status || '')) { done.quiz_gen = cur.id; save(); return false; } // Nerdio is still making it
  if ((done.quiz_tries || 0) >= 3) { if (!done.quiz_told) { done.quiz_told = 1; save(); await require('./autocoord').tell(l.batch_id, `⚠️ الكويز التفاعلي بتاع «${l.name}» (#${l.id}) ماتعملش على نيرديو${cur && cur.lastError ? ` (${String(cur.lastError).slice(0, 120)})` : ''}. اعمله بإيدك: افتح ملف الـ Notes على نيرديو ← «تحويل لاختبار».`).catch(() => null); } return false; }
  const name = (title ? `Notes ${title}` : `Notes ${l.name}`).slice(0, 180);
  try {await NX().change('post:contents/[id]/quiz-generation', { id: cid }, { title: name, type: 'ORDINARY', timeZone: 'Africa/Cairo', isHidden: false } /* v2.46.15 no publishedAt: Nerdio refuses a scheduled publish on a visible quiz («يجب إخفاء الاختبار قبل جدولة نشره») */); } catch (e) { done.quiz_tries = (done.quiz_tries || 0) + 1; save(); throw e; } // v2.46.15 a refusal counts as a try (no endless retries)
  done.quiz_tries = (done.quiz_tries || 0) + 1; done.quiz_gen = 'started'; delete done.quiz_err; save(); return false;
}
// the guide arrived after the lecture went up: its quiz now
async function quizLate() { for (const j of all("SELECT * FROM nerdio_jobs WHERE status='sent' AND sent_at>? AND msg_ids LIKE '%section%' AND msg_ids NOT LIKE '%\"quiz\"%' AND msg_ids NOT LIKE '%quiz_told%' ORDER BY id DESC LIMIT 5", Date.now() - 14 * 864e5)) {
  const l = one('SELECT * FROM lectures WHERE id=?', j.lecture_id); if (!l) continue; const done = (() => { try { return JSON.parse(j.msg_ids || '{}') || {}; } catch { return {}; } })();
  await quizFor(j, l, done, () => run('UPDATE nerdio_jobs SET msg_ids=? WHERE id=?', JSON.stringify(done), j.id), require('./clean').cleanTitle(l.name)).catch(e => { done.quiz_err = String(e.message).slice(0, 200); run('UPDATE nerdio_jobs SET msg_ids=? WHERE id=?', JSON.stringify(done), j.id); }); } }
// v2.39 «شيت نيرديو» for Claude's report: every course (= module) with its students, price, pending payments and how much content it has.
//  read once every 6 hours at most (cached), linked to our modules by nerdio_course_id
async function sheet({ fresh = false } = {}) {
  ensure(); let c = null; try { c = JSON.parse(setting('nerdio_sheet') || 'null'); } catch { /* */ }
  if (!fresh && c && Date.now() - c.at < 6 * 3600e3) return c;
  if (!NX().connected()) return c ? { ...c, stale: true } : null;
  try {
    const b0 = await NX().read('get:courses/board'), users = (b0 && b0.users) || [], rows = [];
    for (const us of users.slice(0, 10)) {
      const b = await NX().read('get:courses/board', null, { userId: us.id }), cats = new Map(((b && b.categories) || []).map(x => [x.id, x.title]));
      for (const x of (b && b.courses) || []) { if (x.isDeleted) continue; const sec = x.sections || [];
        rows.push({ id: x.id, title: x.title, owner: us.fullName, year: yearName(cats.get(x.categoryId) || x.year || null), published: !!x.isPublished, price: x.priceCent != null ? x.priceCent / 100 : null, currency: x.currency || '',
          students: (x._count || {}).enrollments || 0, pending_payments: x.pendingPaymentsCount || 0, contents: sec.reduce((a, s) => a + ((s._count || {}).content || 0), 0), quizzes: sec.reduce((a, s) => a + ((s._count || {}).quizzes || 0), 0) }); }
    }
    const mods = all('SELECT m.id, m.name, m.nerdio_course_id, b.code FROM modules m JOIN batches b ON b.id=m.batch_id WHERE m.nerdio_course_id IS NOT NULL');
    for (const r of rows) { const m = mods.find(x => x.nerdio_course_id === r.id); if (m) { r.module = m.name; r.batch = m.code; r.our_lectures = (one('SELECT COUNT(*) n FROM lectures WHERE module_id=?', m.id) || {}).n || 0; } }
    c = { at: Date.now(), rows }; set('nerdio_sheet', JSON.stringify(c)); return c;
  } catch (e) { try { require('./health').log('nerdio', 'الشيت: ' + e.message); } catch { /* */ } return c ? { ...c, stale: true, error: e.message } : { error: e.message, rows: [] }; }
}
// v2.42 Nerdio gives the year as text or as an object ({ name/title… }) → always text (was «[object Object]» in the report)
function yearName(y) { if (y == null) return null; if (typeof y !== 'object') return String(y); return String(y.name || y.title || y.label || y.nameAr || y.nameEn || y.value || '') || null; }
const cachedSheet = () => { try { return JSON.parse(setting('nerdio_sheet') || 'null'); } catch { return null; } };
const sheetText = c => !c || !c.rows ? [] : [`[شيت نيرديو] ${c.rows.length} كورس · ${c.rows.reduce((a, r) => a + r.students, 0)} طالب مشترك · ${c.rows.reduce((a, r) => a + r.pending_payments, 0)} دفعة مستنية مراجعة${c.stale ? ` · (آخر قراءة ${new Date(c.at).toISOString().slice(0, 16).replace('T', ' ')})` : ''}`,
  'الكورس | السنة | منشور | السعر | المشتركين | مدفوعات مستنية | محتوى | كويزات | الموديول عندنا (الدفعة) | محاضراتنا',
  ...c.rows.map(r => `${r.title} | ${yearName(r.year) || '—'} | ${r.published ? 'أيوه' : 'لأ'} | ${r.price != null ? r.price + ' ' + r.currency : '—'} | ${r.students} | ${r.pending_payments} | ${r.contents} | ${r.quizzes} | ${r.module ? `${r.module} (${r.batch})` : 'مش مربوط'} | ${r.our_lectures ?? '—'}`)];
// v2.39 a question bank / collection PDF → the module's course on Nerdio (قسم المراجعة ← the subject), download as the owner set it
async function uploadPdf({ module_id, subject, title, file, kind }) {
  ensure(); if (!NX().connected()) throw Object.assign(new Error('اربط نيرديو الأول'), { status: 400 });
  const m = one('SELECT * FROM modules WHERE id=?', module_id); const courseId = await courseFor(m);
  const { section } = await NX().placeSection(courseId, 'review', subject || (kind === 'bank' ? 'Question Bank' : 'Collections')); // v2.46.14 no new folders
  const id = await NX().uploadContent({ courseId, sectionId: section.id, title, type: 'PDF', file, mime: 'application/pdf', shareable: dlOn(kind), filename: `${String(title).replace(/[^\w\- ]+/g, '').slice(0, 60) || 'file'}.pdf` });
  D.audit && D.audit(null, 'nerdio_pdf', { module: module_id, kind, title }); return { ok: true, id, downloadable: dlOn(kind) };
}
// 🧪 test: push one approved lecture to a chosen course (e.g. «اختبار الداشبورد») without touching the module mapping
async function testUpload(lid, courseId, subject) {
  ensure(); if (!NX().connected()) throw Object.assign(new Error('اربط نيرديو الأول'), { status: 400 });
  const l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l || !l.video_file) throw Object.assign(new Error('المحاضرة مالهاش فيديو'), { status: 400 });
  const p = payload(l); if (subject) p.subject = String(subject).trim().slice(0, 120); if (!p.subject) throw Object.assign(new Error('المحاضرة مالهاش مادة'), { status: 400 });
  let msg = null; const jj = { id: null, msg_ids: '{}' }; const ok = await pushMcp(jj, l, p, async m => { msg = m; return false; }, courseId);
  if (!ok) throw Object.assign(new Error(msg || 'الرفع فشل'), { status: 502 }); return { ok: true, payload: p, done: jj._done || {} };
}
// v2.46.15 the follower is told exactly where the lecture went up: course ← part ← folder, and what went up
async function tellPlaced(l, done) {
  if (!done || !done.course || !done.section) return; let c = null; try { c = await NX().course(done.course); } catch { /* the message still goes, without the names */ }
  const secs = (c && c.sections) || [], sec = secs.find(x => x.id === done.section), par = sec && sec.parentSectionId ? secs.find(x => x.id === sec.parentSectionId) : null;
  const where = [c && c.title, par && par.title, sec && sec.title].filter(Boolean).map(x => require('./nerdiomcp').cleanName(x)).join(' ← ') || 'نيرديو';
  const what = [done.video || done.video2 ? '🎬 الفيديو' : null, done.summary || done.questions ? '📄 الملف' : null].filter(Boolean).join(' + ');
  run('UPDATE nerdio_jobs SET place=? WHERE lecture_id=?', where, l.id);
  await require('./autocoord').tellAll(l.batch_id, `✅ اترفعت على نيرديو لوحدها: #${l.id} «${require('./clean').cleanTitle(l.name)}»\n📍 ${where}${what ? `\n${what}` : ''}\nاتأكد منها من «📋 مراجعة الرفع».`);
}
// v2.46.15 one push per lecture at a time: the approval and the tick used to push the same lecture together → 2-3 copies on Nerdio
const PUSHING = new Set();
async function push(j, opts = {}) {
  if (!j) return false; const key = `${D.aid()}:${j.lecture_id}`; if (PUSHING.has(key)) return false;
  const cur = one('SELECT status FROM nerdio_jobs WHERE id=?', j.id); if (cur && cur.status === 'sent' && !opts.again) return true; /* already up */
  ensure(); const now = Date.now(), aid = D.aid(); if (!run('UPDATE nerdio_jobs SET claim_at=? WHERE id=? AND (claim_at IS NULL OR claim_at<?)', now, j.id, now - 20 * 60e3).changes) return false; // v2.46.17 #239: two uploads at once → two videos
  // v2.46.18 the claim is renewed every 5 minutes while the upload runs: a long video never loses it half way
  let mine = now; const keep = setInterval(() => { try { const t = Date.now(); D.withAcademy(aid, () => { if (run('UPDATE nerdio_jobs SET claim_at=? WHERE id=? AND claim_at=?', t, j.id, mine).changes) mine = t; }); } catch { /* next time */ } }, 5 * 60e3); if (keep.unref) keep.unref();
  PUSHING.add(key); try { return await push0(one('SELECT * FROM nerdio_jobs WHERE id=?', j.id) || j, opts); } finally { clearInterval(keep); PUSHING.delete(key); run('UPDATE nerdio_jobs SET claim_at=NULL WHERE id=? AND claim_at=?', j.id, mine); }
}
async function push0(j, opts = {}) {
  ensure(); const c = cfg(), l = one('SELECT * FROM lectures WHERE id=?', j.lecture_id); if (!l) return run("UPDATE nerdio_jobs SET status='error', error=? WHERE id=?", 'المحاضرة اتمسحت', j.id);
  // v2.47 someone uploaded it on Nerdio by hand and marked it «✅ اترفعت»: no second copy from here. Nothing on Nerdio is ever deleted by the platform
  if (l.uploaded_by && l.up_dash && !opts.again && !opts.force) { run("UPDATE nerdio_jobs SET status='sent', error=? WHERE id=?", '✋ اترفعت بالإيد قبل كده: مااترفعتش تاني', j.id); return true; }
  const fail = async msg => { run("UPDATE nerdio_jobs SET status='error', tries=tries+1, error=? WHERE id=?", msg, j.id); const n0 = (one('SELECT tries FROM nerdio_jobs WHERE id=?', j.id) || {}).tries || 0;
    if (n0 === 3) await require('./autocoord').tell(l.batch_id, `⚠️ مسؤول رفع الملفات: «${l.name}» مارفعتش (${msg}). صلّحها من «🔗 نيرديو» في فريق المتابعة وهتترفع لوحدها.`).catch(() => null);
    if (n0 === 6) await require('./autocoord').tellAll(l.batch_id, `⛔ مسؤول رفع الملفات: «${l.name}» وقفت بعد 6 محاولات ومش هتتعاد لوحدها تاني (${msg}).\n${j._done && j._done.video ? 'الفيديو اترفع، والباقي (الملف / الكويز) لأ. ' : ''}بص عليها في نيرديو، وبعدين دوس «🔁 جرّب تاني» من صفحة المحاضرة أو «🔗 نيرديو».`).catch(() => null); // v2.46.24 a clear stop
    return false; };
  try { if (!opts.force && require('./guide').openFixes(l.id).length) { run("UPDATE nerdio_jobs SET status='pending', error=? WHERE id=?", '⏸ مستنية تصليح غلطة في دليل المحاضرة', j.id); return false; } } catch { /* no guides */ }
  // v2.52 the doctor pressed «📒 إضافة نوتس» and hasn't finished sending them: the lecture waits for them up to 6 hours after it was approved, then goes without (they go up after it when they come)
  if (!opts.force && l.notes_want && !l.notes_at && Date.now() - (l.video_ok_at || 0) < NOTES_WAIT) { run("UPDATE nerdio_jobs SET status='pending', error=? WHERE id=?", '⏳ مستنية نوتس الدكتور (اختارها وهيبعتها)', j.id); return false; }
  const p = payload(l);
  if (!p.module) return fail('المحاضرة مش متسجلة على موديول');
  if (!p.subject) return fail('المحاضرة مالهاش مادة');
  if (!c.mcp && !c.chan && !c.url) return fail('اربط نيرديو الأول من «🔗 نيرديو»');
  // v2.38 the Notes (summary) go up with the lecture: make it first; if the AI key is out, the lecture waits (no half uploads)
  const CL = require('./claude'), fs0 = require('node:fs');
  if (!opts.force && CL.enabled() && !(l.sum_path && fs0.existsSync(l.sum_path))) {
    if (CL.blocked()) { run("UPDATE nerdio_jobs SET status='pending', error=? WHERE id=?", '⏸ مستنية مفتاح الـ AI (دليل المحاضرة)', j.id); require('./autocoord').aiHold('nerdio', j.id); return false; }
    let why = null, inBatch = false;
    let final = false; try { const r = await require('./autocoord').summarize(l.id); inBatch = !!(r && r.batch); Object.assign(l, one('SELECT sum_path FROM lectures WHERE id=?', l.id)); } catch (e) { if (CL.blocked()) { run("UPDATE nerdio_jobs SET status='pending', error=? WHERE id=?", '⏸ مستنية مفتاح الـ AI (دليل المحاضرة)', j.id); require('./autocoord').aiHold('nerdio', j.id); return false; } why = e.message; final = !!(e.nocontent || e.unread || e.status === 422 || /مفيهوش محتوى|ماتقراش|صور ومقدرتش|ولا كلام أقدر/.test(e.message || '')); }
    // v2.41 the video and its file go up next to each other: no file yet → the video waits too
    let vo = (() => { try { return JSON.parse(j.msg_ids || '{}').video_only; } catch { return false; } })();
    // v2.46.24 the file can't be made at all (no scientific content / pages are pictures): the video goes up alone right away, and the follower knows why
    if (!vo && final && !(l.sum_path && fs0.existsSync(l.sum_path))) { vo = true; let d0 = {}; try { d0 = JSON.parse(j.msg_ids || '{}') || {}; } catch { /* */ } d0.video_only = 1; d0.vo_why = String(why).slice(0, 200); run('UPDATE nerdio_jobs SET msg_ids=? WHERE id=?', JSON.stringify(d0), j.id); j.msg_ids = JSON.stringify(d0);
      await require('./autocoord').tellAll(l.batch_id, `⬆️ مسؤول رفع الملفات: «${C0(l.name)}»\nملف المحاضرة مش هيتعمل (${String(why).slice(0, 150)})، فالفيديو بيترفع لوحده دلوقتي.\nلو عندك نسخة تانية من الملف (PDF من الباوربوينت نفسه) ارفعها على نيرديو جنب الفيديو بإيدك.`).catch(() => null); }
    if (!(l.sum_path && fs0.existsSync(l.sum_path)) && !vo) {
      if (inBatch) { run("UPDATE nerdio_jobs SET status='pending', error=? WHERE id=?", '⏳ مستنية ملف المحاضرة (بيتعمل) عشان تترفع جنب الفيديو', j.id); return false; }
      run("UPDATE nerdio_jobs SET status='hold', hold_at=COALESCE(hold_at,?), error=? WHERE id=?", Date.now(), `⏸ ملف المحاضرة ماتعملش${why ? ` (${String(why).slice(0, 120)})` : ''}: الفيديو مستني (لو محدش اتصرف خلال 3 ساعات، الفيديو هيترفع لوحده)`, j.id);
      if (!j.error || !/^⏸ ملف المحاضرة/.test(j.error)) await require('./autocoord').tell(l.batch_id, `⏸ مسؤول رفع الملفات: «${C0(l.name)}»\nملف المحاضرة (الأسئلة) ماتعملش${why ? ` (${String(why).slice(0, 150)})` : ''}، فالفيديو مستني عشان يترفعوا جنب بعض.`, { inline_keyboard: [[{ text: '🔁 جرّب تاني', callback_data: `nxw:r:${j.id}` }], [{ text: '⬆️ ارفع الفيديو لوحده', callback_data: `nxw:v:${j.id}` }]] }).catch(() => null);
      return false;
    }
  }
  Object.assign(p, payload(l));
  run("UPDATE nerdio_jobs SET status='working', payload=? WHERE id=?", JSON.stringify(p), j.id);
  const nOnly = (() => { try { return !!(JSON.parse(j.msg_ids || '{}') || {}).notes_rerun; } catch { return false; } })(); // v2.52 only the doctor's late notes are added: no second «اترفعت»
  if (c.mcp) { if (!(await pushMcp(j, l, p, fail))) return false; run("UPDATE nerdio_jobs SET status='sent', sent_at=?, error=? WHERE id=?", Date.now(), j._done && j._done.video_skipped ? '⚠️ ' + j._done.video_skipped : null, j.id); D.audit && D.audit(null, 'nerdio_push', { lecture: l.id, via: 'mcp' });
    if (!(j._done && j._done.video_skipped)) { run('UPDATE lectures SET uploaded_at=COALESCE(uploaded_at,?), up_dash=1, up_chan=1 WHERE id=?', Date.now(), l.id); if (nOnly) { const d1 = one('SELECT msg_ids FROM nerdio_jobs WHERE id=?', j.id); let d = {}; try { d = JSON.parse((d1 || {}).msg_ids || '{}') || {}; } catch { /* */ } delete d.notes_rerun; run('UPDATE nerdio_jobs SET msg_ids=? WHERE id=?', JSON.stringify(d), j.id); await require('./autocoord').tell(l.batch_id, `📒 نوتس الدكتور اترفعت على نيرديو جنب «${l.name}» ✓`).catch(() => null); } else await tellPlaced(l, j._done).catch(e => console.error('nx placed', e.message)); } // v2.46.15 up on Nerdio = «اترفعت» (no Telegram channel any more) + the follower sees exactly where
    return true; }
  const ids = [];
  if (c.chan) {
    const v = await bot().forwardFile(c.chan, l.video_file, 'video', caption(p)); if (!v) return fail('البوت مقدرش ينشر في قناة نيرديو (اتأكد إنه أدمن)');
    ids.push(v.message_id);
    if (p.has.questions) { const q = await bot().forwardFile(c.chan, l.q_file, 'doc', `#NERDIO_FILE ${p.ref} questions`); if (q) ids.push(q.message_id); }
    const fs = require('node:fs');
    if (p.has.summary && fs.existsSync(l.sum_path)) { const s = await bot().sendFile('sendDocument', 'document', c.chan, fs.readFileSync(l.sum_path), `${p.title.replace(/[^\w\- ]+/g, '').slice(0, 60) || 'lecture'} - summary.pdf`, `#NERDIO_FILE ${p.ref} summary`, 'application/pdf'); if (s) ids.push(s.message_id); }
  }
  if (c.url) {
    try {
      const r = await fetch(c.url, { method: 'POST', headers: { 'content-type': 'application/json', ...(process.env.NERDIO_TOKEN ? { authorization: 'Bearer ' + process.env.NERDIO_TOKEN } : {}) }, body: JSON.stringify({ ...p, channel: c.chan || null, message_ids: ids }), signal: AbortSignal.timeout(20000) });
      if (!r.ok) return fail(`نيرديو رد بـ ${r.status}`);
    } catch (e) { return fail('مقدرتش أوصل لنيرديو: ' + e.message); }
  }
  run("UPDATE nerdio_jobs SET status='sent', sent_at=?, error=NULL, msg_ids=? WHERE id=?", Date.now(), JSON.stringify(ids), j.id);
  D.audit && D.audit(null, 'nerdio_push', { lecture: l.id });
  return true;
}
const C0 = n => require('./clean').cleanTitle(n || '');
async function onWaitCb(data, u) {
  ensure(); const [, a, id] = String(data).split(':'), j = one('SELECT * FROM nerdio_jobs WHERE id=?', Number(id)); if (!j) return { msg: 'الطلب ده مش موجود' };
  if (j.status === 'sent') return { msg: '✓ اترفعت خلاص' };
  if (a === 'v') { let d = {}; try { d = JSON.parse(j.msg_ids || '{}') || {}; } catch { /* */ } d.video_only = 1; run("UPDATE nerdio_jobs SET status='pending', tries=0, error=NULL, msg_ids=? WHERE id=?", JSON.stringify(d), j.id); D.audit && D.audit(u.id, 'nerdio_video_only', { job: j.id }); }
  else run("UPDATE nerdio_jobs SET status='pending', tries=0, error=NULL WHERE id=?", j.id);
  const ok = await push(one('SELECT * FROM nerdio_jobs WHERE id=?', j.id)).catch(() => false);
  return { msg: ok ? `✓ اترفعت${a === 'v' ? ' (الفيديو لوحده، الملف يترفع بعدين لما يتعمل)' : ''}` : a === 'v' ? '⏳ بتترفع (الفيديو لوحده)' : '⏳ بتتجرب تاني… لو فشلت هيوصلك تاني' };
}
// v2.46.21 the line next to a lecture: what the automatic upload is waiting for (and «⬆️ ارفع من غير دليل» when it's the guide)
function autoState(l) { ensure(); if (!l) return null; const c = cfg(), name = id => (one('SELECT name FROM users WHERE id=?', id) || {}).name || '';
  if (l.uploaded_at) return { k: 'done', text: `✅ اترفعت على نيرديو${l.uploaded_by ? ` (علّم عليها ${name(l.uploaded_by)})` : ' لوحدها'}`, at: l.uploaded_at };
  const j = one('SELECT * FROM nerdio_jobs WHERE lecture_id=?', l.id), guideWait = e => /دليل|ملف المحاضرة/.test(e || '');
  if (j) { if (j.status === 'sent') return { k: 'done', text: `✅ اترفعت على نيرديو${j.error ? ` · ${j.error}` : ''}`, at: j.sent_at };
    if (j.status === 'working') return { k: 'working', text: '⏳ بتترفع على نيرديو دلوقتي' };
    if (j.status === 'error') return { k: 'error', text: `⚠️ الرفع التلقائي فشل: ${j.error || ''}`, job: j.id };
    if (j.error) return { k: guideWait(j.error) ? 'guide' : 'wait', text: j.error.replace(/^⏸\s*/, '⏸ الرفع التلقائي: ').replace(/^⏳\s*/, '⏳ الرفع التلقائي: '), job: j.id, video_only: guideWait(j.error) && !!l.video_ok_at };
    return { k: 'queue', text: '⏳ في طابور الرفع التلقائي، هتترفع خلال دقايق', job: j.id }; }
  if (!c.on) return { k: 'off', text: '⚪ الرفع التلقائي على نيرديو مقفول: ارفعها بإيدك' };
  const m = l.module_id ? one('SELECT nerdio_course_id, nerdio_ok FROM modules WHERE id=?', l.module_id) : null;
  if (!m || !m.nerdio_course_id || !m.nerdio_ok) return { k: 'nomod', text: '⚪ مش هتترفع لوحدها: المديول مش مربوط بكورس على نيرديو' };
  if (c.since && l.video_ok_at && l.video_ok_at < c.since) return { k: 'old', text: '⚪ اتعتمدت قبل تشغيل الرفع التلقائي: ارفعها بإيدك' };
  const needV = !l.video_ok_at, needQ = !(l.no_q || l.q_ok_at), vTxt = !l.video_at ? 'فيديو الدكتور' : 'اعتماد الفيديو', qTxt = l.guide_id || !l.q_at ? 'الدليل' : 'اعتماد ملف الأسئلة';
  if (needV && needQ) return { k: 'both', text: `⏳ الرفع التلقائي مستني: ${vTxt} و${qTxt}` };
  if (needV) return { k: 'video', text: `⏳ الرفع التلقائي مستني: ${vTxt}` };
  if (needQ) return { k: 'guide', text: `⏳ الرفع التلقائي مستني: ${qTxt}`, video_only: true };
  return { k: 'queue', text: '⏳ في طابور الرفع التلقائي، هتترفع خلال دقايق' }; }
// «⬆️ ارفع من غير دليل» on a lecture: the approved video goes up alone (a job is made if the guide stopped it before)
async function videoOnly(lid, u) { ensure(); const l = one('SELECT * FROM lectures WHERE id=?', Number(lid)); if (!l) throw Object.assign(new Error('المحاضرة مش موجودة'), { status: 404 });
  if (l.uploaded_at) return { msg: '✓ اترفعت خلاص' }; if (!l.video_ok_at) throw Object.assign(new Error(l.video_at ? 'اعتمد الفيديو الأول' : 'الدكتور لسه ماسلّمش الفيديو'), { status: 400 });
  run('INSERT OR IGNORE INTO nerdio_jobs(lecture_id,created_at) VALUES(?,?)', l.id, Date.now()); const j = one('SELECT * FROM nerdio_jobs WHERE lecture_id=?', l.id);
  return onWaitCb('nxw:v:' + j.id, u); }
async function onApproved(l) { const j = queue(l); if (j && !['sent', 'hold'].includes(j.status) && (j.tries || 0) < 6) return push(j); return false; } // v2.46.24 never past the 6 tries (it was called every few minutes: «عملي اناتومي» was tried 53 times)
// v2.37.1 big videos: once the team bots run on the local Telegram server (TG_API), the videos skipped before (> 20 MB) go up by themselves
const bigFiles = () => { const t = process.env.TG_API || ''; return !!t && !/api\.telegram\.org/.test(t); };
function requeueSkippedVideos() {
  if (!bigFiles()) return 0; let n = 0;
  for (const j of all("SELECT * FROM nerdio_jobs WHERE status='sent' AND msg_ids LIKE '%video_skipped%' LIMIT 20")) { let d = {}; try { d = JSON.parse(j.msg_ids || '{}'); } catch { /* keep */ } delete d.video_skipped; run("UPDATE nerdio_jobs SET status='pending', tries=0, error=NULL, msg_ids=? WHERE id=?", JSON.stringify(d), j.id); n++; }
  return n;
}
const busy = new Set();
// v2.46.13 the link broke → tell the owner and the supervisors at once
async function linkAlert() {
  if (NX().connected() && Date.now() - (Number(setting('nerdio_health_at')) || 0) > 3 * 3600e3) { set('nerdio_health_at', Date.now()); try { await NX().identity(); } catch { /* a broken link marks itself (nerdio_expired) */ } } // every 3 hours: is the link still alive?
  try { const ex = Number(setting('nerdio_expired')) || 0, last = Number(setting('nerdio_alert_at')) || 0, who = [...new Set([...all("SELECT tg_id FROM users WHERE active=1 AND tg_id IS NOT NULL AND role='supervisor'").map(x => String(x.tg_id)), ...(() => { try { return D.core.prepare('SELECT tg_id FROM owners WHERE active=1 AND tg_id IS NOT NULL').all().map(o => String(o.tg_id)); } catch { return []; } })()])].map(tg_id => ({ tg_id })); /* the owner account + the supervisors */
    if (ex && Date.now() - last >= 10 * 60e3) { set('nerdio_alert_at', Date.now()); set('nerdio_was_down', '1'); // v2.46.13 at once, then every 10 minutes until it is linked again
      const t = `🔴 الربط مع نيرديو واقع من ${require('./logic').localHM(ex)} (نيرديو رفض الدخول).\nلحد ما يترجع: المحاضرات مش هتترفع لوحدها، ولا الكويزات، ولا أرقام المشتركين.\n\nالحل (من حساب الأدمن): 🎓 الجامعات والدفعات ← 🔗 المديولات ونيرديو ← أي دفعة ← «🔄 اربط تاني» ← سجّل دخول نيرديو ووافق.\n\nالرسالة دي هتتكرر كل 10 دقايق لحد ما يترجع.`;
      for (const x of who) await bot().send(x.tg_id, t).catch(() => null); }
    else if (!ex && setting('nerdio_was_down') === '1') { set('nerdio_was_down', ''); set('nerdio_alert_at', ''); for (const x of who) await bot().send(x.tg_id, '✅ نيرديو رجع شغال، والرفع رجع لوحده.').catch(() => null); } } catch (e) { console.error('nerdio alert', e.message); }
}
async function tick() {
  try { const c = cachedSheet(); if (NX().connected() && (!c || Date.now() - c.at > 6 * 3600e3)) await sheet({ fresh: true }); } catch (e) { console.error('nerdio sheet', e.message); }
  await linkAlert();
  ensure(); const c = cfg(); const a = D.aid(); if (busy.has(a)) return; busy.add(a);
  try {
  await syncAll().catch(e => console.error('nerdio sync', e.message));
  if (new Date().getUTCHours() >= 3) await subsSync().catch(e => console.error('nerdio subs', e.message)); // v2.46.11 once a day
  await remindSync().catch(e => console.error('nerdio remind', e.message)); // v2.47.3
  if (c.mcp && NX().connected()) await quizLate().catch(e => console.error('nerdio quiz', e.message)); // v2.46.14 also for lectures sent by hand («ارفعها»)
  try { await require('./nxreview').tick(); } catch (e) { console.error('nx review', e.message); } // v2.46.14 «📋 مراجعة الرفع»
  try { await require('./nxlog').tick(); } catch (e) { console.error('nx log', e.message); } // v2.46.21 «📜 سجل نيرديو»
  try { await require('./nxclone').tick(); } catch (e) { console.error('nx clone', e.message); } // v2.46.15 ♻️ copies for another batch
  try { await cleanEmpty(); } catch (e) { console.error('nx clean', e.message); } // v2.46.14 once
  if (!c.on) return;
  requeueSkippedVideos();
  for (const l of all(`SELECT l.* FROM lectures l LEFT JOIN nerdio_jobs j ON j.lecture_id=l.id WHERE j.id IS NULL AND l.video_ok_at IS NOT NULL AND l.video_ok_at>=? AND l.video_file IS NOT NULL AND (COALESCE(l.no_q,0)=1 OR l.q_ok_at IS NOT NULL) LIMIT 20`, c.since || 0)) queue(l);
  run("UPDATE nerdio_jobs SET status='error', error='اتقطع في النص، هيتعاد' WHERE status='working' AND created_at<?", Date.now() - 6 * 3600e3);
  // v2.46.24 a video waiting for its file more than 3 hours (nobody pressed anything): it goes up alone, the file stays waiting, and the follower + the supervisor are told
  for (const j of all("SELECT * FROM nerdio_jobs WHERE status='hold' AND COALESCE(hold_at, created_at)<? LIMIT 5", Date.now() - 3 * 3600e3)) { let d0 = {}; try { d0 = JSON.parse(j.msg_ids || '{}') || {}; } catch { /* */ } d0.video_only = 1; d0.vo_why = 'الملف اتأخر أكتر من 3 ساعات';
    run("UPDATE nerdio_jobs SET status='pending', tries=0, error=NULL, msg_ids=? WHERE id=?", JSON.stringify(d0), j.id); const l = one('SELECT id, name, batch_id FROM lectures WHERE id=?', j.lecture_id);
    if (l) await require('./autocoord').tellAll(l.batch_id, `⬆️ مسؤول رفع الملفات: «${C0(l.name)}»\nالفيديو كان مستني ملف المحاضرة من أكتر من 3 ساعات (${String(j.error || '').replace(/^⏸ /, '').slice(0, 140)})، فبيترفع لوحده دلوقتي.\nملف المحاضرة لسه ناقص: لما يتعمل اتأكد إنه اترفع جنب الفيديو، أو ارفعه بإيدك.`).catch(() => null); }
  for (const j of all("SELECT * FROM nerdio_jobs WHERE status IN ('pending','error') AND tries<6 ORDER BY id LIMIT 10")) await push(j).catch(e => run("UPDATE nerdio_jobs SET status='error', tries=tries+1, error=? WHERE id=?", e.message, j.id));
  } finally { busy.delete(a); }
}
function overview(bids) {
  ensure(); const c = cfg(), inB = (bids.length ? bids : [0]).join(',');
  const modules = all(`SELECT m.id, m.batch_id, m.name, m.code, m.nerdio_module, m.nerdio_course_id, m.nerdio_ok, m.nerdio_sug_id, m.nerdio_sug_title, m.nerdio_synced_at, m.nerdio_sync_note, m.status FROM modules m WHERE m.batch_id IN (${inB}) ORDER BY m.batch_id, m.id`);
  const subjects = all(`SELECT DISTINCT l.module_id, s.id subject_id, s.name, ns.nerdio_subject FROM lectures l JOIN subjects s ON s.id=l.subject_id LEFT JOIN nerdio_subj ns ON ns.module_id=l.module_id AND ns.subject_id=s.id WHERE l.batch_id IN (${inB}) AND l.module_id IS NOT NULL ORDER BY s.name`);
  const jobs = all(`SELECT j.*, l.name lecture, l.batch_id FROM nerdio_jobs j JOIN lectures l ON l.id=j.lecture_id WHERE l.batch_id IN (${inB}) ORDER BY j.id DESC LIMIT 60`).map(j => ({ ...j, payload: j.payload ? JSON.parse(j.payload) : null }));
  let account = null; try { account = JSON.parse(setting('nerdio_account') || 'null'); } catch { /* none */ }
  const recent = all(`SELECT l.id, l.name, l.batch_id, l.type, d.name doctor, s.name subject, l.video_ok_at FROM lectures l LEFT JOIN users d ON d.id=l.doctor_id LEFT JOIN subjects s ON s.id=l.subject_id WHERE l.batch_id IN (${inB}) AND l.video_file IS NOT NULL ORDER BY COALESCE(l.video_at, l.sent_at) DESC LIMIT 60`);
  let test = null; try { test = JSON.parse(setting('nerdio_test') || 'null'); } catch { /* none */ }
  const accounts = D.academies().map(a => D.withAcademy(a.id, () => { let acc = null; try { acc = JSON.parse(setting('nerdio_account') || 'null'); } catch { /* none */ } return { academy: a.name, current: a.id === D.aid(), connected: NX().connected(), account: acc && acc.name || null }; }));
  return { dl: Object.fromEntries(Object.keys(DL_DEF).map(k => [k, dlOn(k)])), big_files: bigFiles(), accounts, test, recent, on: c.on, chan: c.chan, url: !!c.url, mcp: c.mcp, mcp_url: NX().mcpUrl(), account, redirect: NX().redirectUri(), modules, subjects, jobs };
}
function configure(b) {
  ensure();
  if (b.chan !== undefined) { const v = String(b.chan || '').trim(); if (v && !/^(-100\d{6,}|@[A-Za-z0-9_]{5,})$/.test(v)) throw Object.assign(new Error('رقم القناة لازم يبدأ بـ -100 أو @'), { status: 400 }); set('nerdio_chan', v); }
  if (b.mcp_url !== undefined) { const v = String(b.mcp_url || '').trim(); if (v && !/^https:\/\/[^\s]+$/.test(v)) throw Object.assign(new Error('لينك الـ MCP لازم يبدأ بـ https://'), { status: 400 }); if (v !== NX().mcpUrl()) { set('nerdio_mcp_url', v); NX().disconnect(); } }
  if (b.on !== undefined) { const on = !!b.on; if (on && setting('nerdio_on') !== '1') set('nerdio_since', Date.now()); set('nerdio_on', on ? '1' : '0'); }
  if (b.dl && typeof b.dl === 'object') for (const k of Object.keys(DL_DEF)) if (b.dl[k] !== undefined) set('nerdio_dl_' + k, b.dl[k] ? '1' : '0');
  return { ...cfg(), dl: Object.fromEntries(Object.keys(DL_DEF).map(k => [k, dlOn(k)])) };
}
function mapModule(id, name, courseId) { ensure(); if (courseId !== undefined) run('UPDATE modules SET nerdio_course_id=?, nerdio_ok=? WHERE id=?', courseId || null, courseId ? 1 : 0, id); if (name !== undefined) run('UPDATE modules SET nerdio_module=? WHERE id=?', String(name || '').trim().slice(0, 120) || null, id); }
function mapSubject(mid, sid, name) { ensure(); const n = String(name || '').trim().slice(0, 120); if (n) run('INSERT INTO nerdio_subj(module_id,subject_id,nerdio_subject) VALUES(?,?,?) ON CONFLICT(module_id,subject_id) DO UPDATE SET nerdio_subject=excluded.nerdio_subject', mid, sid, n); else run('DELETE FROM nerdio_subj WHERE module_id=? AND subject_id=?', mid, sid); }
async function retry(id) { ensure(); run("UPDATE nerdio_jobs SET status='pending', tries=0, error=NULL WHERE id=?", id); const j = one('SELECT * FROM nerdio_jobs WHERE id=?', id); if (!j) throw Object.assign(new Error('مش موجود'), { status: 404 }); return push(j, { again: true }); } // v2.47 a person asked: it goes up even if it was marked uploaded by hand
async function sendNow(lectureId) { ensure(); const l = one('SELECT * FROM lectures WHERE id=?', lectureId); if (!ready4(l)) throw Object.assign(new Error('المحاضرة لسه متعتمدتش (الفيديو والأسئلة)'), { status: 400 }); run('INSERT OR IGNORE INTO nerdio_jobs(lecture_id,created_at) VALUES(?,?)', l.id, Date.now()); return retry(one('SELECT id FROM nerdio_jobs WHERE lecture_id=?', l.id).id); }
// runs in the background (a video can take minutes, longer than the browser waits)
function startTest(lid, courseId, by, subject) {
  const a = D.aid(), l = one('SELECT name FROM lectures WHERE id=?', lid) || {};
  set('nerdio_test', JSON.stringify({ status: 'working', lecture: l.name, at: Date.now() }));
  D.withAcademy(a, () => testUpload(lid, courseId, subject)).then(r => D.withAcademy(a, () => set('nerdio_test', JSON.stringify({ status: 'done', lecture: l.name, payload: r.payload, done: r.done, at: Date.now() }))), e => D.withAcademy(a, () => set('nerdio_test', JSON.stringify({ status: 'error', lecture: l.name, error: e.message, at: Date.now() }))));
  return { started: true };
}
// v2.43 a Nerdio lecture explained before somewhere else → copied into this module's course (the supervisor presses the button); hidden in this module → shown
async function copyInto(contentId, moduleId, kind, subject, sectionId) { ensure(); const m = one('SELECT * FROM modules WHERE id=?', moduleId); const courseId = await courseFor(m); let section = null; if (sectionId) { const c0 = await NX().course(courseId).catch(() => null); section = c0 && (c0.sections || []).find(s0 => s0.id === sectionId) || null; if (!section) throw new Error('المكان اللي اتختار مش موجود في الكورس دلوقتي'); } /* v2.46.24 the place chosen */ if (!section) ({ section } = await NX().placeSection(courseId, kind === 'practical' ? 'practical' : kind === 'revision' ? 'review' : 'theory', subject || 'Lectures')); const r = await NX().change('post:contents/[id]/copy', { id: contentId }, { sectionId: section.id }); D.audit && D.audit(null, 'nerdio_copy', { content: contentId, module: moduleId }); return { ok: true, id: (r && (r.id || (r.content && r.content.id))) || null }; }
async function unhide(contentId) { ensure(); await NX().change('patch:contents/[id]', { id: contentId }, { isHidden: false }); try { run('UPDATE nx_contents SET hidden=0 WHERE content_id=?', contentId); } catch { /* */ } D.audit && D.audit(null, 'nerdio_unhide', { content: contentId }); return { ok: true }; }
async function hide(contentId) { ensure(); await NX().change('patch:contents/[id]', { id: contentId }, { isHidden: true }); try { run('UPDATE nx_contents SET hidden=1 WHERE content_id=?', contentId); } catch { /* */ } D.audit && D.audit(null, 'nerdio_hide', { content: contentId }); return { ok: true }; } // v2.46.5 «محتاجة شرح جديد» after an automatic show
// v2.48 a lecture's file made clean again (the old lectures checked for logos): the clean one goes up in the SAME place with the SAME name,
//  then the old one is hidden (never deleted: it can be shown again from Nerdio). Only what the platform uploaded itself (its id is known).
function nxFileOf(lid) { ensure(); const j = one("SELECT * FROM nerdio_jobs WHERE lecture_id=? AND status='sent' ORDER BY id DESC LIMIT 1", lid); if (!j) return null;
  let done = {}; try { done = JSON.parse(j.msg_ids || '{}') || {}; } catch { return null; } const id = typeof done.summary === 'string' && !['exists', 'true'].includes(done.summary) ? done.summary : null;
  return id && done.course && done.section ? { job: j, done, id } : null; }
async function replaceFile(lid, by = null) {
  ensure(); if (!NX().connected()) throw Object.assign(new Error('اربط نيرديو الأول'), { status: 400 });
  const l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l) throw Object.assign(new Error('المحاضرة مش موجودة'), { status: 404 });
  if (!l.sum_path || !require('node:fs').existsSync(l.sum_path)) throw Object.assign(new Error('مفيش ملف للمحاضرة دي يترفع'), { status: 400 });
  const x = nxFileOf(lid); if (!x) throw Object.assign(new Error('ملف المحاضرة دي مش مرفوع من المنصة على نيرديو (لو اترفع بإيد، بدّله بإيدك)'), { status: 400 });
  const c = await NX().course(x.done.course), sec = ((c && c.sections) || []).find(s => s.id === x.done.section), old = sec && (sec.content || []).find(k => k.id === x.id);
  if (!old) throw Object.assign(new Error('الملف القديم مش موجود في مكانه على نيرديو (اتنقل أو اتمسح) — بدّله بإيدك'), { status: 400 });
  const title = String(old.title || l.name), nid = await NX().uploadContent({ courseId: x.done.course, sectionId: x.done.section, title, type: 'PDF', file: l.sum_path, mime: 'application/pdf', shareable: dlOn('lectures'), filename: `${title.replace(/[^\w\- ]+/g, '').slice(0, 60) || 'lecture'} - guide.pdf` });
  x.done.replaced = [...(x.done.replaced || []), { old: x.id, at: Date.now(), by }]; if (typeof nid === 'string') x.done.summary = nid; run('UPDATE nerdio_jobs SET msg_ids=? WHERE id=?', JSON.stringify(x.done), x.job.id);
  let hid = true; await hide(x.id).catch(e => { hid = false; console.error('nx replace hide', e.message); });
  D.audit && D.audit(by, 'nerdio_replace', { lecture: lid, old: x.id, new: nid, title }); return { ok: true, title, hidden: hid };
}
/* ---------- v2.46.11 Nerdio subscribers per module, every day ---------- */
// For every module linked to a Nerdio course: subscribers, paid, free, new yesterday, and who has an installment past its date. Saved per module, shown in the batches page and the universities bank.
function subsEnsure() { run('CREATE TABLE IF NOT EXISTS module_subs(module_id INTEGER PRIMARY KEY, course_id TEXT, subs INTEGER, paid INTEGER, free INTEGER, new_y INTEGER, overdue INTEGER, expired INTEGER, at INTEGER, error TEXT)');
  // v2.47.3 every day's number kept (a week ago, a month ago); started with the last numbers there are
  if (!one("SELECT 1 x FROM sqlite_master WHERE name='module_subs_day'")) { D.cur().exec('CREATE TABLE module_subs_day(module_id INTEGER NOT NULL, day TEXT NOT NULL, subs INTEGER, paid INTEGER, free INTEGER, PRIMARY KEY(module_id, day))');
    try { const L = require('./logic'); for (const r of all('SELECT * FROM module_subs WHERE subs IS NOT NULL AND at IS NOT NULL')) run('INSERT OR IGNORE INTO module_subs_day(module_id,day,subs,paid,free) VALUES(?,?,?,?,?)', r.module_id, L.dayStr(r.at), r.subs, r.paid, r.free); } catch (e) { console.error('subs history', e.message); } }
  // v2.51 the money of each module (what it should bring / came / left / late, per currency), kept every day too
  const k = D.aid(); if (!moneyCols.has(k)) { for (const t of ['module_subs', 'module_subs_day']) if (!one(`SELECT 1 x FROM pragma_table_info('${t}') WHERE name='money'`)) { D.cur().exec(`ALTER TABLE ${t} ADD COLUMN money TEXT`); if (t === 'module_subs') set('nx_subs_day', ''); /* read again today, so the money shows from the first day */ } moneyCols.add(k); } }
const moneyCols = new Set();
// v2.51 a module's money, from the same enrollments as its subscribers (free ones out): what its subscriptions should bring, what came,
// what's left and how much of that is late — per currency, in cents. A bundle's money sits whole on every course of it, so each course
// takes its share by its own price among the bundle's courses seen here (sh: bundle id → { course id → price }); evenly when no price
function moneyOf(rows, sh = new Map(), t = Date.now()) { const O = require('./outreach'), out = {};
  for (const e of rows || []) { const bp = e.bundlePurchase || {}; if (e.isFree || bp.isFree || e.forgivenAt || bp.forgivenAt) continue;
    const tot = Number(e.totalAmountCent) || 0, pd = Number(e.amountPaidCent) || 0, rem = e.remainingAmountCent != null ? Math.max(0, Number(e.remainingAmountCent) || 0) : Math.max(0, tot - pd); if (!tot && !pd && !rem) continue;
    const b = e.bundlePurchaseId || bp.id || null, cs = b ? sh.get(String(b)) : null, mine = cs && cs[e.courseId] != null ? cs[e.courseId] : null;
    const all0 = cs ? Object.values(cs) : [], sum = all0.reduce((a, v) => a + (v || 0), 0), share = !cs ? 1 : all0.length < 2 ? (mine > 0 && tot > mine ? mine / tot : 1) /* only this course of it is linked here: its own price */ : sum > 0 && mine > 0 ? mine / sum : 1 / all0.length;
    const xs = O.instOf(e).filter(i => i && !O.instPaid(i) && !/^(CANCEL|VOID|WAIVE|FORGIV)/i.test(String(i.status || ''))), per = b && xs.length ? rem / xs.length : 0;
    const late = Math.min(rem, xs.filter(i => O.instLate(i, t)).reduce((a, i) => a + (b ? per : Number(i.amountCent) || 0), 0));
    const cur = String(e.currency || (e.course && e.course.currency) || 'SAR').toUpperCase(), m = out[cur] || (out[cur] = { t: 0, p: 0, r: 0, l: 0, n: 0 });
    m.t += tot * share; m.p += pd * share; m.r += rem * share; m.l += late * share; m.n++; }
  for (const m of Object.values(out)) for (const f of ['t', 'p', 'r', 'l']) m[f] = Math.round(m[f]);
  return out; }
// v2.51 the bundles seen across the modules' enrollments: bundle id → { course id → its price } (for moneyOf's shares)
function bundleShares(lists) { const sh = new Map();
  for (const rows of lists) for (const e of rows || []) { const b = e.bundlePurchaseId || (e.bundlePurchase && e.bundlePurchase.id); if (!b || !e.courseId) continue;
    const m = sh.get(String(b)) || {}; if (m[e.courseId] == null) m[e.courseId] = Number(e.course && e.course.priceCent) || 0; sh.set(String(b), m); }
  return sh; }
function subsOf(rows, t = Date.now()) { const L = require("./logic"), today0 = L.dayStart(t), y0 = today0 - 864e5, o = { subs: 0, paid: 0, free: 0, new_y: 0, overdue: 0, expired: 0 };
  for (const e of rows || []) { const bp = e.bundlePurchase || {}; if (e.isExpired || bp.isExpired) { o.expired++; continue; } o.subs++;
    const free = !!(e.isFree || bp.isFree || e.forgivenAt || bp.forgivenAt); if (free) o.free++; else o.paid++;
    const c = Date.parse(e.createdAt || ''); if (c >= y0 && c < today0) o.new_y++;
    const ins = require('./outreach').instOf(e); if (!free && ins.some(i => Date.parse(i.dueDate || '') < today0 && !(i.payment && i.payment.status === 'CONFIRMED'))) o.overdue++; } // v2.47.2 a bundle's course: the bundle's installments only
  return o; }
async function subsSync({ force = false } = {}) { ensure(); subsEnsure(); const L = require('./logic'), day = L.dayStr();
  if (!force && setting('nx_subs_day') === day) return { skipped: true }; if (!NX().connected()) return { error: 'Nerdio مش متوصل' };
  if (!force && Date.now() - Number(setting('nx_subs_try') || 0) < 30 * 60e3) return { skipped: true }; set('nx_subs_try', String(Date.now())); // a failed day retries every 30 minutes at most
  set('nx_subs_day', day); let n = 0; const got = [];
  for (const m of all('SELECT m.id, m.nerdio_course_id c FROM modules m JOIN batches b ON b.id=m.batch_id WHERE b.active=1 AND m.nerdio_course_id IS NOT NULL')) {
    try { const rows = []; for (let pg = 1; pg <= 40; pg++) { const r = await NX().read('get:courses/[courseId]/enrollments', { courseId: m.c }, { page: String(pg), limit: '100' }); const d = (r && (r.data || (r.body && r.body.data))) || []; rows.push(...d);
        const meta = (r && (r.metadata || (r.body && r.body.metadata))) || {}; if (!d.length || pg >= (meta.totalPages || 1)) break; }
      got.push({ m, rows }); }
    catch (e) { run('INSERT INTO module_subs(module_id,course_id,at,error) VALUES(?,?,?,?) ON CONFLICT(module_id) DO UPDATE SET error=excluded.error', m.id, m.c, Date.now(), String(e.message || e).slice(0, 200)); } }
  // v2.51 written once every module is read: a bundle's money is shared among its courses (all of them must be seen first)
  let sh = new Map(); try { sh = bundleShares(got.map(g => g.rows)); } catch (e) { console.error('nerdio bundles', e.message); }
  for (const { m, rows } of got) {
    let mo = null; try { mo = JSON.stringify(moneyOf(rows, sh)); } catch (e) { console.error('nerdio money', m.id, e.message); } // the money never stops the subscribers' count
    try { const o = subsOf(rows); run('INSERT INTO module_subs(module_id,course_id,subs,paid,free,new_y,overdue,expired,at,error,money) VALUES(?,?,?,?,?,?,?,?,?,NULL,?) ON CONFLICT(module_id) DO UPDATE SET course_id=excluded.course_id, subs=excluded.subs, paid=excluded.paid, free=excluded.free, new_y=excluded.new_y, overdue=excluded.overdue, expired=excluded.expired, at=excluded.at, error=NULL, money=COALESCE(excluded.money, module_subs.money)', m.id, m.c, o.subs, o.paid, o.free, o.new_y, o.overdue, o.expired, Date.now(), mo); n++;
      run('INSERT INTO module_subs_day(module_id,day,subs,paid,free,money) VALUES(?,?,?,?,?,?) ON CONFLICT(module_id,day) DO UPDATE SET subs=excluded.subs, paid=excluded.paid, free=excluded.free, money=excluded.money', m.id, day, o.subs, o.paid, o.free, mo); } // v2.47.3 the day's number kept (v2.51 + its money)
    catch (e) { run('INSERT INTO module_subs(module_id,course_id,at,error) VALUES(?,?,?,?) ON CONFLICT(module_id) DO UPDATE SET error=excluded.error', m.id, m.c, Date.now(), String(e.message || e).slice(0, 200)); } }
  if (!n && !force) set('nx_subs_day', ''); /* v2.46.14 nothing came (the link was down): try again later today, not tomorrow */ return { ok: true, modules: n }; }
function subsList() { subsEnsure(); return Object.fromEntries(all('SELECT * FROM module_subs').map(r => [r.module_id, r])); }
// v2.47.3 «الاشتراكات» by module, from Nerdio every day (nobody types a number): each module of the batch in order — subscribers now
// (paid / free), the change since a week and a month ago, and against the module before it
// v2.51 opts.money (the owner only): each module's money too — {cur, t: what it should bring, p: came, r: left, l: late, n} in its main currency
//  (whole units), the money that came since a week ago, and the module before it's money
const J0 = v => { try { return JSON.parse(v || 'null'); } catch { return null; } };
function mainCur(mo) { const xs = Object.entries(mo || {}).filter(([, m]) => m && (m.t || m.p)); if (!xs.length) return null; const [cur, m] = xs.sort((a, b) => (b[1].t || 0) - (a[1].t || 0))[0];
  return { cur, t: Math.round((m.t || 0) / 100), p: Math.round((m.p || 0) / 100), r: Math.round((m.r || 0) / 100), l: Math.round((m.l || 0) / 100), n: m.n || 0, more: xs.length > 1 ? xs.filter(([c]) => c !== cur).map(([c, x]) => ({ cur: c, t: Math.round((x.t || 0) / 100), p: Math.round((x.p || 0) / 100), r: Math.round((x.r || 0) / 100) })) : undefined }; }
function modSubs(bid, T = Date.now(), opts = {}) { subsEnsure(); const L = require('./logic'), today = L.dayStr(T), d7 = L.dayStr(T - 7 * 864e5), d28 = L.dayStr(T - 28 * 864e5), clean = t => require('./clean').cleanTitle(t || '');
  const at = (mid, d) => { const r = one('SELECT subs FROM module_subs_day WHERE module_id=? AND day<=? AND subs IS NOT NULL ORDER BY day DESC LIMIT 1', mid, d); return r ? r.subs : null; };
  const paidAt = (mid, d, cur) => { const r = one('SELECT money FROM module_subs_day WHERE module_id=? AND day<=? AND money IS NOT NULL ORDER BY day DESC LIMIT 1', mid, d), m = r && J0(r.money); return m && m[cur] ? Math.round((m[cur].p || 0) / 100) : null; };
  const out = [], DAY = 864e5, days = r => (r.start && r.end ? (Date.parse(r.end) - Date.parse(r.start)) / DAY : null);
  for (const m of all('SELECT id, name, code, status, start_date s, end_date e, nerdio_course_id c FROM modules WHERE batch_id=? AND nerdio_course_id IS NOT NULL AND COALESCE(nerdio_ok,1)=1 ORDER BY term, ord, id', bid)) {
    const x = one('SELECT * FROM module_subs WHERE module_id=? AND course_id=?', m.id, m.c), now = x && x.subs != null ? x.subs : null, w = now != null ? at(m.id, d7) : null, mo = now != null ? at(m.id, d28) : null;
    const state = m.status === 'done' || m.status === 'closed' || (m.e && m.e < today) ? 'done' : m.s && m.s > today ? 'soon' : 'running';
    out.push({ id: m.id, name: clean(m.name), code: m.code || null, start: m.s || null, end: m.e || null, state, now, paid: x ? x.paid : null, free: x ? x.free : null, new_y: x ? x.new_y : null, overdue: x ? x.overdue : null, at: x ? x.at : null, error: x && x.error ? x.error : null,
      week: w != null ? now - w : null, month: mo != null ? now - mo : null, prev: null, vs_prev: null, vs_prev_pct: null });
    if (opts.money) { const r = out[out.length - 1], mm = x ? mainCur(J0(x.money)) : null; r.money = mm; if (mm) { const p7 = paidAt(m.id, d7, mm.cur); r.money.week = p7 != null ? mm.p - p7 : null; } } }
  // «the module before it»: the one that ended just before this one started (a week or two of overlap is fine) — never a module running
  // alongside it, nor a long track that runs all term (both need their dates; 4 months or less)
  for (const r of out) { const dr = days(r); if (r.now == null || dr == null || dr > 120) continue; const s0 = Date.parse(r.start);
    const p = out.filter(q => q !== r && q.now != null && days(q) != null && days(q) <= 120 && Date.parse(q.start) < s0 && q.end < r.end && Date.parse(q.end) <= s0 + 14 * DAY && Date.parse(q.end) >= s0 - 45 * DAY).sort((a, b) => b.start.localeCompare(a.start))[0];
    if (p) { r.prev = { name: p.name, now: p.now }; r.vs_prev = r.now - p.now; r.vs_prev_pct = p.now > 0 ? Math.round((r.now / p.now - 1) * 100) : null;
      if (opts.money && p.money) r.prev.money = { cur: p.money.cur, t: p.money.t, p: p.money.p, r: p.money.r }; } }
  return out; }
// v2.47.3 Nerdio's own reminder before an installment is due (it sends it, not us): turned on once for every course linked to a module
// that takes installments and has none set (3 days and a day before, «nx_remind_days»); a course that already has its days is left as is.
// A refused course is tried again after a week.
async function remindSync() { ensure(); if (setting('nx_remind_on') === '0' || !NX().connected()) return null;
  const days = String(setting('nx_remind_days') || '3,1').split(',').map(Number).filter(x => x >= 1 && x <= 90).slice(0, 5); if (!days.length) return null;
  let done = {}; try { done = JSON.parse(setting('nx_remind') || '{}') || {}; } catch { /* */ } const T = Date.now(), out = { on: 0, had: 0, failed: 0 }; let n = 0;
  for (const m of all('SELECT DISTINCT m.nerdio_course_id c FROM modules m JOIN batches b ON b.id=m.batch_id WHERE b.active=1 AND m.nerdio_course_id IS NOT NULL')) {
    const d = done[m.c]; if (d && (d.ok || T - (d.at || 0) < 7 * 864e5)) continue; if (n++ >= 25) break;
    try { const r = await NX().read('get:courses/dashboard/[courseId]', { courseId: m.c }); const c = (r && (r.course || r.body || r)) || {};
      if (c.installmentEnabled === false || (Array.isArray(c.installmentReminderDays) && c.installmentReminderDays.length)) { done[m.c] = { ok: 1, at: T, had: 1 }; out.had++; continue; }
      await NX().change('patch:courses/dashboard/[courseId]', { courseId: m.c }, { installmentReminderDays: days }); done[m.c] = { ok: 1, at: T }; out.on++; }
    catch (e) { done[m.c] = { ok: 0, at: T, error: String(e.message || e).slice(0, 120) }; out.failed++; } }
  set('nx_remind', JSON.stringify(done)); return out; }

module.exports = { notesLate, notesOf, moneyOf, bundleShares, mainCur, nxFileOf, replaceFile, modSubs, remindSync, autoState, videoOnly, cleanEmpty, linkAlert, subsSync, subsOf, subsList, subsEnsure, quizQs, quizFor, hide, copyInto, unhide, courseFor, onWaitCb, cachedSheet, sheet, sheetText, uploadPdf, dlOn, DL_DEF, requeueSkippedVideos, bigFiles, suggest, link, reject, unlink, syncModule, syncAll, courseList, startTest, testUpload, ensure, cfg, payload, queue, push, onApproved, tick, overview, configure, mapModule, mapSubject, retry, sendNow, caption };
