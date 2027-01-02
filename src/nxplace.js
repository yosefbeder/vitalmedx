'use strict';
// v2.46.20 where a lecture goes up on Nerdio, chosen in the first review (and changeable from the file's card before it goes up):
// the module's course → a part (قسم: نظري / عملي / مراجعة …) → a folder inside it (فولدر). Two levels only.
// A new part / folder can be added; a name close to one that is already there is caught first («موجود بالفعل: ننشر فيه؟»).
// The upload goes exactly there; the upload review checks the video + the file + the quiz are there (nxreview).
const D = require('./db');
const { one, all, run } = D;
const NX = () => require('./nerdiomcp'), LD = () => require('./leaders');
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const bot = () => require('./bot');
let ready = null;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid();
  for (const t of ['lfiles', 'lectures']) for (const c of ['nx_course TEXT', 'nx_section TEXT', 'nx_place TEXT', 'nx_place_by INTEGER', 'nx_place_at INTEGER']) { try { D.cur().exec(`ALTER TABLE ${t} ADD COLUMN ` + c); } catch { /* there */ } } // v2.46.21 a lecture has its own place too
}
const kindOf = f => (f.type === 'practical' ? 'practical' : f.type === 'revision' ? 'review' : 'theory');
const KIND_AR = { theory: 'النظري', practical: 'العملي', review: 'المراجعة' };
function subjectOf(f) {
  const s = f.subject_id ? one('SELECT * FROM subjects WHERE id=?', f.subject_id) : null;
  const map = s && f.module_id ? one('SELECT nerdio_subject FROM nerdio_subj WHERE module_id=? AND subject_id=?', f.module_id, s.id) : null;
  return (map && map.nerdio_subject) || (s && s.name) || f.subject_name || null;
}
// v2.46.21 the place belongs to a file (id) or to a lecture («L263»): the same screens for both
const isL = r => /^L\d+$/i.test(String(r));
const fileOf = id => { ensure();
  if (isL(id)) { const l = one('SELECT * FROM lectures WHERE id=?', Number(String(id).slice(1))); if (!l) throw err('المحاضرة مش موجودة', 404);
    const lf = one('SELECT nx_course, nx_section, nx_place FROM lfiles WHERE lecture_id=? AND nx_section IS NOT NULL ORDER BY COALESCE(nx_place_at,0) DESC LIMIT 1', l.id);
    return { ...l, _l: true, ref: 'L' + l.id, title: l.name, nx_course: l.nx_course || (lf && lf.nx_course) || null, nx_section: l.nx_section || (lf && lf.nx_section) || null, nx_place: l.nx_place || (lf && lf.nx_place) || null }; }
  const f = one('SELECT * FROM lfiles WHERE id=?', Number(id)); if (!f) throw err('الملف مش موجود', 404); return { ...f, ref: f.id }; };
const upOf = f => { const l = f._l ? f : f.lecture_id ? one('SELECT uploaded_at FROM lectures WHERE id=?', f.lecture_id) : null; return l && l.uploaded_at ? l.uploaded_at : null; };
const mayEdit = (u, f) => {
  if (f._l) { const ids = require('./logic').batchIds(u); if (!u || !['admin', 'supervisor', 'coordinator'].includes(u.role) || (ids && !ids.includes(Number(f.batch_id)))) throw err('مش مسموح', 403); }
  else if (!LD().canAct(u, f)) throw err('مش مسموح', 403);
  if (upOf(f)) throw err('المحاضرة اترفعت على نيرديو خلاص، مكان النشر اتقفل. لو عايز تنقلها انقلها من نيرديو نفسه.'); };
const clean = s => NX().cleanName(s);
function pathOf(c, secId) { const S = new Map((c.sections || []).map(s => [s.id, s])), p = []; let s = S.get(secId); while (s) { p.unshift(clean(s.title)); s = S.get(s.parentSectionId); } return [clean(c.title), ...p].join(' ← '); }
async function courseOf(f) {
  if (!f.module_id) throw err('الملف مالوش مديول: اختار المديول الأول');
  const m = one('SELECT id, name, nerdio_course_id, nerdio_ok FROM modules WHERE id=?', f.module_id);
  if (!m || !m.nerdio_course_id || !m.nerdio_ok) throw err(`موديول «${m ? m.name : ''}» مش مربوط بكورس على نيرديو. اربطه من «🔗 نيرديو» الأول`);
  if (!NX().connected()) throw err('نيرديو مش مربوط بالمنصة دلوقتي');
  const c = await NX().course(m.nerdio_course_id); if (!c) throw err('مقدرتش أفتح الكورس على نيرديو دلوقتي، جرب كمان شوية', 502);
  return { m, c, courseId: m.nerdio_course_id };
}
// where the platform would put it by itself (the same rule as the upload), without creating anything
function suggest(c, kind, subject) {
  const { parent, create } = NX().pickParent(c, kind); if (create) return { section_id: null, missing: create, kind };
  const secs = c.sections || [], used = s => !!s && ((s.content || []).length > 0 || (s.quizzes || []).length > 0 || secs.some(x => x.parentSectionId === s.id));
  const sub = subject ? NX().findSubject(c, parent && parent.id, subject) : null;
  if (sub && used(sub)) return { section_id: sub.id };
  if (parent) return { section_id: parent.id };
  if (sub) return { section_id: sub.id };
  const tops = secs.filter(s => !s.parentSectionId).sort((a, b) => (b.content || []).length - (a.content || []).length);
  return tops.length ? { section_id: tops[0].id } : { section_id: null, missing: KIND_AR[kind] ? `القسم ${KIND_AR[kind]}` : 'Lectures', kind };
}
async function options(u, fid, o = {}) {
  const f = fileOf(fid); mayEdit(u, f); const { c, courseId } = await courseOf(f), kind = kindOf(f), subject = subjectOf(o.subject_id ? { ...f, subject_id: o.subject_id, subject_name: null } : f) /* v2.53 the subject just chosen in the form */, KR = NX().KIND_RE;
  const secs = c.sections || [], n = s => (s.content || []).length + (s.quizzes || []).length;
  const parts = secs.filter(s => !s.parentSectionId).map(s => ({ id: s.id, title: clean(s.title), kind: Object.keys(KR).find(k => KR[k].test(s.title)) || null, n: n(s),
    folders: secs.filter(x => x.parentSectionId === s.id).map(x => ({ id: x.id, title: clean(x.title), n: n(x) })) }));
  const sg = suggest(c, kind, subject), chosen = f.nx_section && f.nx_course === courseId && secs.some(s => s.id === f.nx_section) ? { section_id: f.nx_section, path: pathOf(c, f.nx_section) } : null;
  return { file: { id: f.id, ref: f.ref, lecture: !!f._l, title: f.title, type: f.type }, course: { id: courseId, title: clean(c.title) }, kind, kind_ar: KIND_AR[kind], subject, parts,
    suggest: { ...sg, path: sg.section_id ? pathOf(c, sg.section_id) : null }, chosen, lost: !!(f.nx_section && !chosen) };
}
function save(u, f, courseId, c, secId) {
  const place = pathOf(c, secId), was = f.nx_section && f.nx_course === courseId ? f.nx_place : null, t = Date.now();
  if (f._l) run('UPDATE lectures SET nx_course=?, nx_section=?, nx_place=?, nx_place_by=?, nx_place_at=? WHERE id=?', courseId, secId, place, u ? u.id : null, t, f.id);
  else { run('UPDATE lfiles SET nx_course=?, nx_section=?, nx_place=?, nx_place_by=?, nx_place_at=? WHERE id=?', courseId, secId, place, u ? u.id : null, t, f.id);
    if (f.lecture_id) run('UPDATE lectures SET nx_course=?, nx_section=?, nx_place=?, nx_place_by=?, nx_place_at=? WHERE id=? AND uploaded_at IS NULL', courseId, secId, place, u ? u.id : null, t, f.lecture_id); } // the lecture made from it follows
  if (was !== place) D.audit && D.audit(u ? u.id : null, 'nx_place', f._l ? { lecture: f.id, place, was } : { file: f.id, lecture: f.lecture_id || undefined, place, was }); return place;
}
async function choose(u, fid, sectionId) {
  const f = fileOf(fid); mayEdit(u, f); const { c, courseId } = await courseOf(f), sec = (c.sections || []).find(s => s.id === String(sectionId || ''));
  if (!sec) throw err('المكان ده مش موجود في الكورس (يمكن اتمسح على نيرديو)، افتح الاختيارات تاني');
  const deep = sec.parentSectionId && (c.sections || []).find(s => s.id === sec.parentSectionId && s.parentSectionId); if (deep) throw err('مستويين بس: قسم وجواه فولدر');
  return { ok: true, place: save(u, f, courseId, c, sec.id), section_id: sec.id };
}
// a name already there? (the same subject in Arabic / English / short, the same words, or one inside the other)
function closeLocal(name, sibs) {
  const N = NX(), a = N.canon(name), b = N.baseSubj(name), low = s => N.norm(s).replace(/\s+/g, ' ').trim(), an = low(name);
  for (const s of sibs) { const t = s.title; if (N.canon(t) === a || (b && N.baseSubj(t) === b) || low(t) === an) return s; }
  for (const s of sibs) { const tn = low(s.title); if (an.length >= 4 && tn.length >= 4 && (tn.includes(an) || an.includes(tn))) return s; if (LD().similarity(an, tn) >= 0.82) return s; }
  return null;
}
async function closeAI(name, sibs) {
  const CL = require('./claude'); if (!sibs.length || !CL.enabled()) return null;
  const t = await CL.ask('You compare short folder names of a medical course (English / Arabic, abbreviations). Reply JSON only.', [{ role: 'user', content: `Existing folders:\n${sibs.map((s, i) => `${i + 1}. ${s.title}`).join('\n')}\n\nNew folder name: «${name}»\nIs the new name the SAME subject/topic as one of the existing folders (e.g. «Chem» = «Chemistry», «كيمياء» = «Chemistry», «Physio» = «Physiology»)? Different topics are not the same. Reply {"same": <number of the existing folder or 0>}` }], 60, { kind: 'nxplace', what: 'اسم فولدر نيرديو' }).catch(() => null);
  try { const k = Number(JSON.parse(String(t || '').replace(/```json|```/g, '').trim()).same); return k >= 1 && k <= sibs.length ? sibs[k - 1] : null; } catch { return null; }
}
const idOf = r => r && (r.id || (r.section && r.section.id) || (r.data && r.data.id) || (r.body && (r.body.id || (r.body.section && r.body.section.id))));
// a new part (parent null) or a folder inside a part; a close name already there → { similar } (nothing made) unless force
async function create(u, fid, parentId, title, force) {
  const f = fileOf(fid); mayEdit(u, f); const name = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 80); if (name.length < 2) throw err('اكتب الاسم');
  const { c, courseId } = await courseOf(f), secs = c.sections || [], par = parentId ? secs.find(s => s.id === String(parentId)) : null;
  if (parentId && !par) throw err('القسم ده مش موجود في الكورس، افتح الاختيارات تاني');
  if (par && par.parentSectionId) throw err('مستويين بس: الفولدر بيتعمل جوه قسم، مش جوه فولدر');
  const sibs = secs.filter(s => (s.parentSectionId || null) === (par ? par.id : null)).map(s => ({ id: s.id, title: clean(s.title) }));
  if (!force) { const near = closeLocal(name, sibs) || await closeAI(name, sibs); if (near) return { similar: { id: near.id, title: near.title, path: pathOf(c, near.id) }, name, kind: par ? 'folder' : 'part' }; }
  const r = await NX().change('post:courses/dashboard/[courseId]', { courseId }, { title: name, parentSectionId: par ? par.id : null });
  const c2 = await NX().course(courseId), made = (c2.sections || []).find(s => s.id === idOf(r)) || (c2.sections || []).find(s => clean(s.title) === name && (s.parentSectionId || null) === (par ? par.id : null));
  if (!made) throw err('مقدرتش أعمله على نيرديو، جرب تاني', 502);
  D.audit && D.audit(u ? u.id : null, 'nx_section_new', { ...(f._l ? { lecture: f.id } : { file: f.id }), title: name, parent: par ? clean(par.title) : null });
  return { ok: true, created: true, section_id: made.id, place: save(u, f, courseId, c2, made.id) };
}
// the upload: the place chosen for this lecture (its file), if it still exists in the course
function pickedFor(l, courseId, c) {
  ensure(); const f = placeOfLecture(l);
  if (!f || f.nx_course !== courseId) return null; if (c && !(c.sections || []).some(s => s.id === f.nx_section)) return { lost: true, place: f.nx_place };
  return { section_id: f.nx_section, place: f.nx_place };
}
function placeOfLecture(l) { ensure(); const x = one('SELECT nx_course, nx_section, nx_place FROM lectures WHERE id=? AND nx_section IS NOT NULL', l.id); // v2.46.21 the lecture's own place first, then its file's
  return x || one('SELECT nx_course, nx_section, nx_place FROM lfiles WHERE lecture_id=? AND nx_section IS NOT NULL ORDER BY COALESCE(nx_place_at,0) DESC LIMIT 1', l.id) || null; }

/* ---------- the bot: the same choice from Telegram (np:…) ---------- */
const short = s => String(s || '').slice(0, 34);
async function tgStart(u, fid) {
  if (!u || !u.tg_id) return null; let o; try { o = await options(u, fid); } catch { return null; } // not linked / no module: nothing asked (the upload goes the usual way)
  const f = fileOf(fid), rows = [];
  if (o.chosen) rows.push([{ text: '✅ تمام، سيبه كده', callback_data: `np:k:${f.ref}` }]); else if (o.suggest.section_id) rows.push([{ text: '✅ تمام، انشر في المقترح', callback_data: `np:y:${f.ref}:${o.suggest.section_id}` }]);
  rows.push([{ text: '📂 اختار مكان تاني / فولدر جديد', callback_data: `np:o:${f.ref}` }]);
  const where = o.chosen ? o.chosen.path : o.suggest.path || `${o.course.title} ← ${o.suggest.missing || ''} (هيتعمل)`;
  return bot().send(u.tg_id, `📍 ${f._l ? `#${f.id} ` : ''}«${f.title}» هتتنشر فين على نيرديو؟\n${o.chosen ? 'المكان المختار' : '⭐ المقترح'}: ${where}`, { reply_markup: { inline_keyboard: rows } }).catch(() => null);
}
async function tgParts(u, chat, fid) {
  const o = await options(u, fid), sg = o.suggest.section_id, rows = o.parts.map(p => [{ text: `${p.folders.some(x => x.id === sg) || p.id === sg ? '⭐ ' : ''}📁 ${short(p.title)}${p.folders.length ? ` (${p.folders.length})` : ''}`, callback_data: `np:p:${fid}:${p.id}` }]);
  rows.push([{ text: '➕ إضافة قسم', callback_data: `np:a:${fid}` }]);
  return bot().send(chat, `📚 ${o.course.title}\nاختار القسم (أو ضيف قسم جديد):`, { reply_markup: { inline_keyboard: rows } });
}
async function tgFolders(u, chat, fid, pid) {
  const o = await options(u, fid), p = o.parts.find(x => x.id === pid); if (!p) return bot().send(chat, 'القسم ده مش موجود دلوقتي، افتح الاختيارات تاني.');
  const sg = o.suggest.section_id, rows = p.folders.map(x => [{ text: `${x.id === sg ? '⭐ ' : ''}📂 ${short(x.title)}`, callback_data: `np:c:${fid}:${x.id}` }]);
  rows.push([{ text: `✅ انشر في «${short(p.title)}» نفسه`, callback_data: `np:c:${fid}:${p.id}` }], [{ text: '➕ إضافة فولدر', callback_data: `np:f:${fid}:${p.id}` }], [{ text: '↩️ رجوع', callback_data: `np:o:${fid}` }]);
  return bot().send(chat, `📁 ${o.course.title} ← ${p.title}\nاختار الفولدر:`, { reply_markup: { inline_keyboard: rows } });
}
async function tgConfirm(u, chat, fid, sid) {
  const f = fileOf(fid); mayEdit(u, f); const { c } = await courseOf(f); if (!(c.sections || []).some(s => s.id === sid)) return bot().send(chat, 'المكان ده مش موجود دلوقتي، افتح الاختيارات تاني.');
  return bot().send(chat, `📍 «${f.title}» هتتنشر في:\n${pathOf(c, sid)}\nمتأكد؟`, { reply_markup: { inline_keyboard: [[{ text: '✅ أكّد', callback_data: `np:y:${fid}:${sid}` }], [{ text: '↩️ رجوع', callback_data: `np:o:${fid}` }]] } });
}
// v2.46.24 the place is a must in the first review: «✅ كمّل تلقائي» from the bot waits for it, and goes on by itself right after it's saved
function goEnsure() { run('CREATE TABLE IF NOT EXISTS np_go(fid INTEGER PRIMARY KEY, uid INTEGER, k TEXT, other TEXT, at INTEGER)'); }
function needPlace(f) { if (!f || !f.module_id || f.nx_section) return false; const m = one('SELECT nerdio_course_id, nerdio_ok FROM modules WHERE id=?', f.module_id); try { return !!(m && m.nerdio_course_id && m.nerdio_ok && NX().connected()); } catch { return false; } }
async function holdGo(u, f, k, other) { ensure(); goEnsure(); run('INSERT OR REPLACE INTO np_go(fid,uid,k,other,at) VALUES(?,?,?,?,?)', f.id, u.id, k, other == null ? null : String(other), Date.now()); const m = await tgStart(u, f.id); if (!m) run('DELETE FROM np_go WHERE fid=?', f.id); return !!m; }
async function goOn(u, fid, chat) { if (isL(fid)) return null; goEnsure(); const g = one('SELECT * FROM np_go WHERE fid=?', Number(fid)); if (!g) return null; run('DELETE FROM np_go WHERE fid=?', g.fid); if (Date.now() - g.at > 24 * 3600e3) return null;
  const f = one('SELECT * FROM lfiles WHERE id=?', g.fid); if (!f || !['new', 'sup'].includes(f.status)) return null; return require('./leaders').goTeam(u, f, g.k, g.other, chat); }
async function onCb(q, u) {
  const [, k, fid, sid] = String(q.data).split(':'), chat = q.message ? q.message.chat.id : u.tg_id, B = bot();
  try {
    await B.answer(q); await B.editKeyboard(q, []).catch(() => null);
    if (k === 'k') return B.send(chat, '✅ تمام، المكان زي ما هو.');
    const T = isL(fid) ? String(fid).toUpperCase() : Number(fid);
    if (k === 'o') return tgParts(u, chat, T);
    if (k === 'p') return tgFolders(u, chat, T, sid);
    if (k === 'c') return tgConfirm(u, chat, T, sid);
    if (k === 'y') { const r = await choose(u, T, sid); await B.send(chat, `✅ اتحفظ: هتتنشر في\n${r.place}`); return goOn(u, T, chat); }
    if (k === 'a' || k === 'f') { B.setFlow(u.tg_id, 'npn', 'name', { fid: T, parent: k === 'f' ? sid : null }); return B.send(chat, k === 'f' ? '✍️ اكتب اسم الفولدر الجديد (مثلًا Chemistry):' : '✍️ اكتب اسم القسم الجديد (مثلًا قسم المراجعه):'); }
    if (k === 'n') { const fl = B.flowNow(u.tg_id), d = fl && fl.kind === 'npn' ? JSON.parse(fl.data || '{}') : null; if (!d || !d.name) return B.send(chat, 'اكتب الاسم تاني من «➕ إضافة».'); B.endFlow(u.tg_id);
      const r = await create(u, d.fid, d.parent, d.name, true); await B.send(chat, `✅ اتعمل «${d.name}» واتحفظ: هتتنشر في\n${r.place}`); return goOn(u, d.fid, chat); }
  } catch (e) { return B.send(chat, '⚠️ ' + e.message).catch(() => null); }
}
// the name typed after «➕ إضافة قسم / فولدر»
async function onName(u, chat, d, text) {
  const B = bot(); try {
    const r = await create(u, d.fid, d.parent, text, false);
    if (r.similar) { B.setFlow(u.tg_id, 'npn', 'sim', { ...d, name: r.name }); return B.send(chat, `فيه ${r.kind === 'folder' ? 'فولدر' : 'قسم'} قريب من الاسم ده: «${r.similar.title}»\n(${r.similar.path})\nننشر فيه ولا تعمل «${r.name}» جديد؟`, { reply_markup: { inline_keyboard: [[{ text: `📂 انشر في «${short(r.similar.title)}»`, callback_data: `np:c:${d.fid}:${r.similar.id}` }], [{ text: `🆕 اعمل «${short(r.name)}» جديد`, callback_data: `np:n:${d.fid}` }]] } }); }
    B.endFlow(u.tg_id); await B.send(chat, `✅ اتعمل «${String(text).trim()}» واتحفظ: هتتنشر في\n${r.place}`); return goOn(u, d.fid, chat);
  } catch (e) { B.endFlow(u.tg_id); return B.send(chat, '⚠️ ' + e.message); }
}
// v2.46.21 the send screen: the course's parts + the suggestion for a lecture not sent yet
async function preview(moduleId, type, subjectId) { const f = { module_id: moduleId, type, subject_id: subjectId }; const { c, courseId } = await courseOf(f), KR = NX().KIND_RE, secs = c.sections || [];
  const parts = secs.filter(s => !s.parentSectionId).map(s => ({ id: s.id, title: clean(s.title), kind: Object.keys(KR).find(k => KR[k].test(s.title)) || null, folders: secs.filter(x => x.parentSectionId === s.id).map(x => ({ id: x.id, title: clean(x.title) })) }));
  const sg = suggest(c, kindOf(f), subjectOf(f)); return { course: { id: courseId, title: clean(c.title) }, parts, suggest: { ...sg, path: sg.section_id ? pathOf(c, sg.section_id) : null } }; }
// v2.46.21 the place line of a lecture card: where it goes / went, who chose it, and whether it can still change
function lineOf(l) { ensure(); const x = one('SELECT nx_place, nx_place_by, nx_place_at, uploaded_at FROM lectures WHERE id=?', l.id) || {}, pl = placeOfLecture(l);
  const by = x.nx_place_by ? (one('SELECT name FROM users WHERE id=?', x.nx_place_by) || {}).name : null;
  return { place: pl ? pl.nx_place : null, by: by || null, at: x.nx_place_at || null, locked: !!x.uploaded_at }; }
module.exports = { ensure, options, choose, create, pickedFor, placeOfLecture, pathOf, suggest, closeLocal, tgStart, onCb, onName, kindOf, lineOf, isL, preview , needPlace, holdGo, goOn };
