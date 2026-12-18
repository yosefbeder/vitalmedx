'use strict';
// v2.46.14 «📋 مراجعة الرفع على نيرديو»: every lecture marked «اترفعت» is looked up on Nerdio by itself.
//   ✅ found in its module's course, in the right part (نظري / عملي / مراجعة) · ⚠️ found somewhere else · 🔴 not on Nerdio · ⏳ not checked yet
//   A 🔴 / ⚠️ tells the batch follower + the supervisor (then every 3 hours until it is fixed). Nothing on Nerdio is changed here.
const D = require('./db');
const { one, all, run, setting } = D;
const NX = () => require('./nerdiomcp');
const L = () => require('./logic');
let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid();
  D.cur().exec(`CREATE TABLE IF NOT EXISTS nx_check(lecture_id INTEGER PRIMARY KEY, state TEXT NOT NULL, course_id TEXT, course TEXT, path TEXT, content_id TEXT, quiz INTEGER, note TEXT, at INTEGER, alert_at INTEGER, alerts INTEGER NOT NULL DEFAULT 0, manual_by INTEGER, manual_at INTEGER)`);
  try { D.cur().exec('ALTER TABLE nx_check ADD COLUMN items TEXT'); } catch { /* there */ } // v2.46.15 what is up there: videos / files / quiz (2 of the same = a copy too many)
}
const KIND_OF = l => (l.type === 'revision' ? 'review' : l.type === 'practical' ? 'practical' : 'theory');
const STOP = new Set(['revision', 'revesion', 'rev', 'review', 'part', 'lecture', 'lec', 'the', 'and', 'of', 'in', 'to', 'a', 'an', 'for', 'with', 'on', 'mcq', 'notes', 'quiz', 'جزء', 'من', 'مراجعة', 'محاضرة']);
const words = s => String(s || '').toLowerCase().replace(/[​-‏]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
function sig(s) { const w = words(s); return { words: new Set(w.filter(x => !/^\d+$/.test(x) && !STOP.has(x) && x.length > 1)), nums: new Set(w.filter(x => /^\d+$/.test(x))) }; }
// same lecture? its words (without numbers / «revision» / «part») all in the title, or nearly all both ways; different numbers never match («Neoplasia 1» ≠ «Neoplasia 2»)
function same(lname, title) {
  const a = sig(lname), b = sig(title); if (!a.words.size || !b.words.size) return false;
  if (a.nums.size && b.nums.size && ![...a.nums].some(n => b.nums.has(n))) return false;
  let hit = 0; for (const x of a.words) if (b.words.has(x)) hit++;
  return hit / a.words.size >= 0.8 && hit / Math.min(a.words.size, b.words.size) >= 0.8;
}
function where(c, secId) { const S = new Map((c.sections || []).map(s => [s.id, s])), p = []; let s = S.get(secId); while (s) { p.unshift(s.title); s = S.get(s.parentSectionId); } return p.join(' ← '); }
function topOf(c, secId) { const S = new Map((c.sections || []).map(s => [s.id, s])); let s = S.get(secId); while (s && s.parentSectionId && S.get(s.parentSectionId)) s = S.get(s.parentSectionId); return s; }
// the lecture's video (or, with no video match, any of its files) in one course
function findIn(c, l) {
  const from = (l.sent_at || 0) - 12 * 3600e3, hits = [];
  for (const s of c.sections || []) for (const x of s.content || []) { if (Date.parse(x.createdAt || 0) < from) continue; if (same(l.name, x.title)) hits.push({ s, x }); }
  if (!hits.length) return null;
  const v = hits.find(h => h.x.type === 'VIDEO') || hits[0], sec = v.s;
  const quiz = (sec.quizzes || []).some(q => (q.generatedBy && q.generatedBy.content && hits.some(h => h.x.id === q.generatedBy.content.id)) || same(l.name, q.title));
  const vids = hits.filter(h => h.x.type === 'VIDEO').length, pdfs = hits.filter(h => h.x.type !== 'VIDEO').length, places = new Set(hits.map(h => h.s.id)).size;
  return { section: sec, content: v.x, video: vids > 0, quiz, vids, pdfs, places };
}
// v2.46.21 it was there and now it isn't: written in the lecture's record (when, where it was, who last saw it), so the one who removed it can be traced
const set = (lid, o) => { try { const pv = one('SELECT state, path, at FROM nx_check WHERE lecture_id=?', lid); if (pv && pv.state === 'ok' && o.state === 'missing') { const l = one('SELECT auto_chk_by, uploaded_by FROM lectures WHERE id=?', lid) || {};
  D.audit && D.audit(null, 'nx_vanished', { lecture: lid, was: pv.path || null, last_ok: pv.at || null, last_seen_by: l.auto_chk_by || l.uploaded_by || null }); } } catch { /* the check goes on */ } return set0(lid, o); };
const set0 = (lid, o) => run(`INSERT INTO nx_check(lecture_id,state,course_id,course,path,content_id,quiz,note,at,items) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(lecture_id) DO UPDATE SET state=excluded.state, course_id=excluded.course_id, course=excluded.course, path=excluded.path, content_id=excluded.content_id, quiz=excluded.quiz, note=excluded.note, at=excluded.at, items=excluded.items`,
  lid, o.state, o.course_id || null, o.course || null, o.path || null, o.content_id || null, o.quiz ? 1 : 0, o.note || null, Date.now(), o.items || null);
// v2.46.20 the place chosen in the first review: the video + the file + the quiz must be THERE; any of them missing, somewhere else or twice → said exactly, with what to do
function placeCheck(c, l, pl) {
  const from = (l.sent_at || 0) - 12 * 3600e3, secs = c.sections || [], sec = secs.find(s => s.id === pl.nx_section), want = pl.nx_place || '';
  if (!sec) return { state: 'wrong', note: `المكان اللي اتختار «${want}» مش موجود على نيرديو دلوقتي (اتمسح أو اتنقل). الحل: اختار مكانها تاني من كارت الملف` };
  const hits = []; for (const s of secs) for (const x of s.content || []) { if (Date.parse(x.createdAt || 0) < from) continue; if (same(l.name, x.title)) hits.push({ s, x }); }
  const here = hits.filter(h => h.s.id === sec.id), away = hits.filter(h => h.s.id !== sec.id), wantPdf = !!(l.sum_path || (l.q_file && !l.no_q) || l.guide_id), wantQuiz = wantPdf && setting('nx_quiz_on') !== '0';
  const vids = here.filter(h => h.x.type === 'VIDEO').length, pdfs = here.filter(h => h.x.type !== 'VIDEO').length, maxV = Math.max(1, Number(l.parts) || 1);
  const quiz = (sec.quizzes || []).some(q => (q.generatedBy && q.generatedBy.content && here.some(h => h.x.id === q.generatedBy.content.id)) || same(l.name, q.title));
  const awayAt = [...new Set(away.map(h => where(c, h.s.id)))], items = JSON.stringify({ v: vids, p: pdfs, q: quiz ? 1 : 0 });
  if (!here.length && !away.length) return { state: 'missing', path: want, note: `ما لقيتهاش في «${want}» ولا في أي مكان تاني في الكورس. الحل: ارفعها في «${want}»`, items };
  if (!here.length) return { state: 'wrong', path: awayAt[0], content_id: away[0].x.id, note: `ما لقيتهاش في «${want}»، لقيتها في «${awayAt.join('» و«')}». الحل: انقلها لـ «${want}»`, items };
  const miss = [!vids ? '🎬 الفيديو' : null, wantPdf && !pdfs ? '📄 الملف' : null, wantQuiz && !quiz ? '📝 الكويز' : null].filter(Boolean), probs = [];
  if (miss.length) probs.push(`${miss.join(' و')} مش موجود في «${want}». الحل: ${miss.map(m => (/الكويز/.test(m) ? 'اعمل الكويز من الملف على نيرديو' : /الفيديو/.test(m) ? 'ارفع الفيديو هناك' : 'ارفع الملف هناك')).join('، و')}`);
  if (vids > maxV || pdfs > 1) probs.push(`متكررة في نفس المكان: ${vids} فيديو و${pdfs} ملف (المفروض ${maxV} فيديو وملف واحد). الحل: امسح الزيادة`);
  if (away.length) probs.push(`فيه نسخة تانية في «${awayAt.join('» و«')}». الحل: امسحها من هناك`);
  const ok = !probs.length, got = ['🎬 الفيديو', wantPdf ? '📄 الملف' : null, wantQuiz ? '📝 الكويز' : null].filter(Boolean).join(' و');
  return { state: ok ? 'ok' : 'wrong', path: where(c, sec.id), content_id: (here.find(h => h.x.type === 'VIDEO') || here[0]).x.id, quiz, note: ok ? `✅ لقيت ${got} في مكانها: «${want}»` : probs.join(' · '), items };
}
// check one lecture (courses: a cache for this pass)
async function check(l, cache = new Map()) {
  ensure(); const get = async id => { if (!cache.has(id)) cache.set(id, await NX().course(id).catch(() => null)); return cache.get(id); };
  const m = l.module_id ? one('SELECT * FROM modules WHERE id=?', l.module_id) : null;
  if (!m) { set(l.id, { state: 'nomodule', note: 'المحاضرة مش متسجلة على موديول' }); return 'nomodule'; }
  if (!m.nerdio_ok || !m.nerdio_course_id) { set(l.id, { state: 'nocourse', note: `موديول «${m.name}» مش مربوط بكورس على نيرديو` }); return 'nocourse'; }
  const c = await get(m.nerdio_course_id); if (!c) { set(l.id, { state: 'pending', note: 'مقدرتش أفتح الكورس على نيرديو دلوقتي' }); return 'pending'; }
  { let pl = null; try { pl = require('./nxplace').placeOfLecture(l); } catch { /* */ } // v2.46.20 a place chosen in the first review: checked exactly there
    if (pl && pl.nx_course === m.nerdio_course_id) { const r = placeCheck(c, l, pl); set(l.id, { ...r, course_id: m.nerdio_course_id, course: c.title }); return r.state; } }
  const f = findIn(c, l), kind = KIND_OF(l), KR = NX().KIND_RE;
  if (f) {
    const top = topOf(c, f.section.id), okPart = !top || !Object.values(KR).some(re => re.test(top.title)) || KR[kind].test(top.title);
    const maxV = Math.max(1, Number(l.parts) || 1), extra = f.vids > maxV || f.pdfs > 1 ? `متكررة: ${f.vids} فيديو و${f.pdfs} ملف (المفروض ${maxV} فيديو وملف واحد)` : null; // v2.46.15 a copy too many is a problem too
    const note = !f.video ? 'ملفاتها موجودة بس الفيديو مش لاقيه' : !okPart ? `في «${top.title}» والمفروض ${kind === 'practical' ? 'العملي' : kind === 'review' ? 'المراجعة' : 'النظري'}` : extra;
    const bad = !f.video || !okPart || !!extra;
    set(l.id, { state: bad ? 'wrong' : 'ok', course_id: c.id, course: c.title, path: where(c, f.section.id), content_id: f.content.id, quiz: f.quiz, note, items: JSON.stringify({ v: f.vids, p: f.pdfs, q: f.quiz ? 1 : 0 }) });
    return bad ? 'wrong' : 'ok';
  }
  // not in its course: the batch's other courses (uploaded to the wrong module?)
  for (const o of all('SELECT id, nerdio_course_id FROM modules WHERE batch_id=? AND id<>? AND nerdio_ok=1 AND nerdio_course_id IS NOT NULL', l.batch_id, m.id)) {
    const c2 = await get(o.nerdio_course_id); const f2 = c2 && findIn(c2, l);
    if (f2) { set(l.id, { state: 'wrong', course_id: c2.id, course: c2.title, path: where(c2, f2.section.id), content_id: f2.content.id, quiz: f2.quiz, note: `في كورس «${c2.title}» والمفروض «${c.title}»` }); return 'wrong'; }
  }
  set(l.id, { state: 'missing', course_id: c.id, course: c.title, note: `مش موجودة على نيرديو (دورت في «${c.title}» وباقي كورسات الدفعة)` }); return 'missing';
}
const DAYS = 3;
// every 10 minutes (from the Nerdio tick): lectures marked «اترفعت» in the last 3 days — first look 15 minutes after the mark, then every hour while not ✅
async function tick() {
  ensure(); if (!NX().connected()) return; const k = 'nxrev_at'; if (Date.now() - Number(setting(k) || 0) < 10 * 60e3) return;
  run("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", k, String(Date.now()));
  const T = Date.now(), cache = new Map();
  const rows = all(`SELECT l.* FROM lectures l LEFT JOIN nx_check c ON c.lecture_id=l.id WHERE l.uploaded_at>? AND l.uploaded_at<? AND (c.lecture_id IS NULL OR (c.state<>'ok' AND c.manual_at IS NULL AND c.at<?)) ORDER BY l.uploaded_at DESC LIMIT 15`, T - DAYS * 864e5, T - 15 * 60e3, T - 3600e3);
  for (const l of rows) { let st; try { st = await check(l, cache); } catch (e) { console.error('nx review', e.message); continue; } if ((st === 'missing' || st === 'wrong') && T - l.uploaded_at > 45 * 60e3) await alert(l).catch(() => null); } // a bit of time first (a person may still be fixing it)
}
async function alert(l) {
  const c = one('SELECT * FROM nx_check WHERE lecture_id=?', l.id); if (!c || c.manual_at || (c.alert_at && Date.now() - c.alert_at < 3 * 3600e3)) return;
  run('UPDATE nx_check SET alert_at=?, alerts=alerts+1 WHERE lecture_id=?', Date.now(), l.id);
  const b = one('SELECT code FROM batches WHERE id=?', l.batch_id) || {}, by = l.uploaded_by ? (one('SELECT name FROM users WHERE id=?', l.uploaded_by) || {}).name : null;
  const t = `${c.state === 'missing' ? '🔴' : '⚠️'} مراجعة الرفع على نيرديو: محاضرة #${l.id} «${l.name}» (${b.code || ''})\n${l.uploaded_by ? `اتعلّم عليها «اترفعت»${by ? ` (${by})` : ''}` : 'اترفعت لوحدها'} الساعة ${L().localHM(l.uploaded_at)}، بس ${c.state === 'missing' ? 'مش لاقيها على نيرديو' : c.note || 'مش في مكانها'}.${c.path ? `\nلقيتها في: ${c.course} ← ${c.path}` : ''}\nارفعها/انقلها لمكانها، أو من الداشبورد: 🎓 الجامعات والدفعات ← 🔗 المديولات ونيرديو ← «📋 مراجعة الرفع».`;
  try { await require('./autocoord').tellAll(l.batch_id, t); } catch { /* */ }
  if (l.uploaded_by) { const u = one('SELECT tg_id FROM users WHERE id=? AND active=1', l.uploaded_by); const b2 = one('SELECT supervisor_id, coordinator_id FROM batches WHERE id=?', l.batch_id) || {};
    if (u && u.tg_id && ![b2.supervisor_id, b2.coordinator_id].includes(l.uploaded_by)) await require('./bot').send(u.tg_id, t).catch(() => null); }
}
// the page: one day (Cairo), every lecture marked «اترفعت» that day with its check
function view(day, bids = null) {
  ensure(); const d = /^\d{4}-\d{2}-\d{2}$/.test(String(day || '')) ? day : L().dayStr(), from = L().dayStart(Date.parse(d + 'T12:00:00Z')), to = from + 864e5;
  const rows = all(`SELECT l.id, l.name, l.type, l.batch_id, l.module_id, l.uploaded_at, l.uploaded_by, b.code batch, m.name module, s.name subject, u.name by_name, c.state, c.course, c.path, c.quiz, c.note, c.items, c.at checked_at, c.manual_at, j.status job, j.place
    FROM lectures l LEFT JOIN batches b ON b.id=l.batch_id LEFT JOIN modules m ON m.id=l.module_id LEFT JOIN subjects s ON s.id=l.subject_id LEFT JOIN users u ON u.id=l.uploaded_by LEFT JOIN nx_check c ON c.lecture_id=l.id LEFT JOIN nerdio_jobs j ON j.lecture_id=l.id
    WHERE l.uploaded_at>=? AND l.uploaded_at<? ${bids ? `AND l.batch_id IN (${bids.map(Number).join(',') || 0})` : ''} ORDER BY l.uploaded_at DESC`, from, to);
  for (const r of rows) { r.state = r.manual_at ? 'ok' : r.state || 'pending'; r.auto = r.job === 'sent' && !r.uploaded_by; try { r.items = r.items ? JSON.parse(r.items) : null; } catch { r.items = null; } }
  try { for (const c of require('./nxclone').dayRows(from, to, bids)) rows.push({ id: c.src_lecture, clone: c.id, name: c.title, batch: c.batch, module: c.module, subject: c.subject, uploaded_at: c.done_at || c.created_at, by_name: '♻️ استنساخ', auto: true, state: c.status === 'done' ? 'ok' : c.status === 'error' ? 'missing' : 'pending', place: c.place, note: c.status === 'done' ? `نسخة من محاضرة #${c.src_lecture}` : c.error || 'مستنية المحاضرة الأصلية تترفع' }); } catch (e) { console.error('nx clone rows', e.message); } // v2.46.15 the copies for another batch
  const n = k => rows.filter(r => r.state === k).length;
  return { day: d, connected: NX().connected(), rows, sum: { all: rows.length, ok: n('ok'), wrong: n('wrong'), missing: n('missing'), pending: n('pending'), other: n('nomodule') + n('nocourse') } };
}
async function recheck(u, lid) { ensure(); const l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l) throw Object.assign(new Error('مش موجود'), { status: 404 }); if (!NX().connected()) throw Object.assign(new Error('نيرديو مش متربط'), { status: 424 });
  run('UPDATE nx_check SET manual_at=NULL, manual_by=NULL WHERE lecture_id=?', lid); const st = await check(l); return { state: st, row: one('SELECT * FROM nx_check WHERE lecture_id=?', lid) }; }
function markOk(u, lid) { ensure(); if (!one('SELECT id FROM lectures WHERE id=?', lid)) throw Object.assign(new Error('مش موجود'), { status: 404 });
  run("INSERT INTO nx_check(lecture_id,state,at,manual_by,manual_at,note) VALUES(?, 'ok', ?, ?, ?, 'اتأكد بإيده') ON CONFLICT(lecture_id) DO UPDATE SET manual_by=excluded.manual_by, manual_at=excluded.manual_at", lid, Date.now(), u.id, Date.now());
  D.audit && D.audit(u.id, 'nx_check_ok', { lecture: lid }); return { ok: true }; }
module.exports = { _set: set, placeCheck, ensure, check, tick, view, recheck, markOk, same, alert };
