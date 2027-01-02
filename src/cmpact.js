'use strict';
// v2.53 the decisions of the new comparison screen (🔍 قارن):
//  nx_show  «المكان صح: اظهر الفيديو للطلبة»        → the Nerdio video is shown (if hidden), the file closes «مش هتتشرح»
//  nx_copy  «المكان غلط: انسخه لمكان تاني»           → the video is copied into the place chosen (module · section · name · shown), file closes
//  dup      «هي نفسها: اتبعتت قبل كده» (this year)   → closed as a copy of that lecture / file
//  reused   «هي نفسها: مش متغيرة عن السنة اللي فاتت» → closed, last year's explanation is shown (the usual way)
//  clone    «انسخها للدفعة دي» (explained for another batch) → copied on Nerdio into this batch's course, in the place chosen
//  extract  «اشرح الصفحات دي بس»                      → a new PDF with only the pages not in the old one goes on the normal way
//  explain  «مش هي: اشرحها»                            → while any box is red, every red item must be opened and the note is REQUIRED
const D = require('./db'), { one, all, run } = D;
const err = (m, s = 400, x = {}) => Object.assign(new Error(m), { status: s, ...x });
const LD = () => require('./leaders'), X = () => require('./docindex'), AC = () => require('./autocoord');
function ensure() { for (const c of ['explain_note TEXT', 'explain_by INTEGER', 'explain_at INTEGER']) { try { D.cur().exec(`ALTER TABLE lfiles ADD COLUMN ${c}`); } catch { /* there */ } } }
const subjName = f => f.subject_name || (f.subject_id ? (one('SELECT name FROM subjects WHERE id=?', f.subject_id) || {}).name : null);
const fileOf = id => { LD().ensure(); ensure(); const f = one('SELECT * FROM lfiles WHERE id=?', Number(id)); if (!f) throw err('الملف مش موجود', 404); return f; };
const curResult = f => { try { return X().result('f' + f.id); } catch { return null; } };
const reopen = f => { if (['dup', 'reused'].includes(f.status)) run("UPDATE lfiles SET status='new', dup_of=NULL, dup_lecture=NULL, closed_at=NULL, closed_by=NULL WHERE id=?", f.id); };
// the pages of the new file that aren't in this old one (a lecture / file / last year's)
function extraOf(f, ref) { const r = curResult(f); const x = r && [...(r.current || []), ...(r.old || [])].find(y => y.ref === ref); return x && x.extra ? x.extra : []; }

async function act(u, id, b = {}) {
  const f = fileOf(id), a = String(b.act || ''); if (!LD().canAct(u, f)) throw err('مش مسموح', 403);
  const open = ['new', 'sup'].includes(f.status), T = Date.now();
  if (a === 'explain') {
    const bx = LD().boxesOf(f), note = String(b.note || '').trim();
    if (bx.red) { const seen = new Set((b.opened || []).map(String)), miss = bx.reds.filter(x => !seen.has(x.box)); if (miss.length) throw err(`افتح الأول: ${miss.map(x => `«${x.title}» (${x.label})`).join('، ')}`, 400, { need_open: miss.map(x => x.box) });
      if (note.length < 5) throw err('اكتب إيه اللي مختلف عن اللي اتشرح قبل كده (إجباري)', 400, { need_note: true }); }
    run('UPDATE lfiles SET explain_note=?, explain_by=?, explain_at=? WHERE id=?', note || null, u.id, T, f.id);
    if (note) run("UPDATE lfiles SET note=CASE WHEN note IS NULL OR note='' THEN ? ELSE note || ' · ' || ? END WHERE id=?", `📝 مش هي: ${note}`, `📝 مش هي: ${note}`, f.id);
    try { X().decide('f' + f.id, (bx.reds[0] || {}).ref || null, bx.red ? 'full' : 'new', u.id); } catch { /* */ }
    const wasBy = ['dup', 'reused'].includes(f.status) ? f.closed_by || null : null; // v2.53 who had closed it (his decision turned back, for «دقة القرارات»)
    reopen(f); D.audit && D.audit(u.id, 'lfile_explain', { id: f.id, note: note || null, reds: bx.reds.map(x => `${x.box}:${x.pct}`), ...(wasBy ? { was_closed_by: wasBy } : {}) });
    return { ok: true, msg: 'تمام، الملف هيكمّل ويتشرح', go: true };
  }
  if (!open && !(a === 'explain')) { if (!['dup', 'reused'].includes(f.status) || !['nx_copy', 'clone', 'extract'].includes(a)) throw err('الملف ده اتقفل أو اتبعت للدكتور خلاص'); }
  if (a === 'nx_show') {
    const cid = String(b.content_id || ''); if (!cid) throw err('مفيش فيديو'); let hidden = !!b.hidden; try { const r = one('SELECT hidden FROM nx_contents WHERE content_id=?', cid); if (r) hidden = !!r.hidden; } catch { /* */ }
    if (hidden) await require('./nerdio').unhide(cid);
    LD().act(u, f, 'reused', { nx_show: { state: 'done', title: b.title || null, content: cid, by: u.id, at: T, how: 'place_ok' } });
    try { X().decide('f' + f.id, null, 'same', u.id); } catch { /* */ } D.audit && D.audit(u.id, 'cmp_nx_show', { id: f.id, content: cid });
    return { ok: true, msg: hidden ? '👁 الفيديو اتظهر للطلبة، والملف اتقفل ومش هيتشرح' : '✓ الفيديو ظاهر أصلًا للطلبة، والملف اتقفل ومش هيتشرح' };
  }
  if (a === 'nx_copy') {
    const cid = String(b.content_id || ''); if (!cid) throw err('مفيش فيديو'); const mid = Number(b.module_id) || f.module_id; if (!mid) throw err('اختار المديول', 400, { need_module: true });
    const m = one('SELECT id, name, batch_id, nerdio_ok, nerdio_course_id FROM modules WHERE id=?', mid); if (!m) throw err('المديول مش موجود');
    if (!m.nerdio_ok || !m.nerdio_course_id) throw err(`مديول «${m.name}» مش مربوط بكورس على نيرديو. اربطه الأول من 🔗 المديولات ونيرديو`);
    if (!b.section_id) throw err('📍 اختار القسم اللي هيتنسخ فيه', 400, { need_place: true });
    const r = await require('./nerdio').copyInto(cid, m.id, f.type, subjName(f), String(b.section_id)), nid = r && r.id;
    const patch = {}; if (b.title && String(b.title).trim()) patch.title = String(b.title).trim().slice(0, 200); if (b.show !== undefined) patch.isHidden = !b.show;
    if (nid && Object.keys(patch).length) { try { await require('./nerdiomcp').change('patch:contents/[id]', { id: nid }, patch); } catch (e) { console.error('nx copy patch', e.message); } }
    if (open) LD().act(u, f, 'reused', { nx_show: { state: 'done', title: patch.title || b.title || null, content: nid || null, copied_from: cid, by: u.id, at: T, how: 'copied' } });
    try { X().decide('f' + f.id, null, 'same', u.id); } catch { /* */ } D.audit && D.audit(u.id, 'cmp_nx_copy', { id: f.id, content: cid, to_module: m.id, section: String(b.section_id), new_id: nid || null });
    try { await LD().tellSender(f.id, { key: 'nerdio', st: '🎬 اتنسخت على نيرديو في المديول بتاعها', code: '', title: '' }); } catch { /* */ }
    return { ok: true, msg: `🎬 الفيديو اتنسخ في «${m.name}»${b.show === false ? ' (مستخبي)' : ''} والملف اتقفل ومش هيتشرح` };
  }
  if (a === 'dup') {
    const ref = String(b.ref || ''); if (!/^[lf]\d+$/.test(ref)) throw err('اختار المحاضرة اللي هي نفسها');
    let x = ref[0] === 'l' ? { dup_lecture: Number(ref.slice(1)) } : { dup_of: Number(ref.slice(1)) }; if (x.dup_of) { const o = one('SELECT lecture_id FROM lfiles WHERE id=?', x.dup_of); if (o && o.lecture_id && one('SELECT 1 x FROM lectures WHERE id=?', o.lecture_id)) x = { dup_lecture: o.lecture_id }; }
    LD().act(u, f, 'dup', x); try { X().decide('f' + f.id, ref, 'same', u.id); } catch { /* */ }
    let ps = null; try { ps = LD().prevStatus(ref); if (ps) await LD().tellSender(f.id, ps); } catch { /* */ }
    return { ok: true, msg: `اتقفلت: هي نفسها، مش هتتشرح تاني${ps ? `\n📌 ${ps.st}` : ''}` };
  }
  if (a === 'reused') { LD().act(u, f, 'reused'); try { X().decide('f' + f.id, b.ref || null, 'same', u.id); } catch { /* */ } return { ok: true, msg: 'اتقفلت: مش متغيرة عن السنة اللي فاتت، وشرحها بيتظهر للطلبة' }; }
  if (a === 'clone') {
    const NC = require('./nxclone'), ref = String(b.ref || ''); NC.ensure();
    const src = NC.srcOf({ ref }, f); if (!src) throw err('المحاضرة دي مش من دفعة تانية، أو لسه ما اتشرحتش');
    let j = one("SELECT * FROM ac_jobs WHERE kind='clone' AND lfile_id=? AND status='pending' ORDER BY id DESC LIMIT 1", f.id);
    if (!j) { await NC.propose(f, { ref }, Number(b.pct) || 90); j = one("SELECT * FROM ac_jobs WHERE kind='clone' AND lfile_id=? AND status='pending' ORDER BY id DESC LIMIT 1", f.id); }
    if (!j) throw err('مقدرتش أجهّز النسخ، جرّب تاني');
    const r = await NC.approve(u, j, { module_id: b.module_id, subject_id: b.subject_id, type: b.type, section_id: b.section_id });
    run("UPDATE ac_jobs SET status='done', decided_at=?, decided_by=?, result=? WHERE id=?", T, u.id, 'اتنسخت من دفعة تانية', j.id);
    return { ok: true, msg: (r && r.msg) || '♻️ هتتنسخ من الدفعة التانية على نيرديو في المكان اللي اخترته' };
  }
  if (a === 'extract') {
    const ref = String(b.ref || ''), pages = extraOf(f, ref); if (!pages.length) throw err('مفيش صفحات جديدة في الملف ده مش موجودة في القديم');
    const buf = await X().extractPages('f' + f.id, pages); if (!buf) throw err('مقدرتش أطلع الصفحات الجديدة');
    const path = require('node:path'), fs = require('node:fs'), fp = path.join(D.DATA_DIR, 'clean', `a${D.aid()}-f${f.id}-new-${T}.pdf`); fs.mkdirSync(path.dirname(fp), { recursive: true }); fs.writeFileSync(fp, buf);
    run('UPDATE lfiles SET part_path=?, part_pages=? WHERE id=?', fp, pages.join(','), f.id); try { X().decide('f' + f.id, ref, 'extract', u.id); } catch { /* */ }
    reopen(f); D.audit && D.audit(u.id, 'cmp_extract', { id: f.id, from: ref, pages: pages.length });
    await AC().onFile(one('SELECT * FROM lfiles WHERE id=?', f.id), { cmpDone: true, old: true });
    return { ok: true, msg: `تمام، الملف الجديد فيه ${pages.length} صفحة بس، وهيكمّل عادي للدكتور` };
  }
  throw err('مش فاهم المطلوب');
}
async function extractPdf(u, id, ref) {
  const f = fileOf(id); if (!LD().canAct(u, f) && u.role !== 'cs') throw err('مش مسموح', 403);
  const pages = extraOf(f, String(ref || '')); if (!pages.length) throw err('مفيش صفحات جديدة', 404);
  const buf = await X().extractPages('f' + f.id, pages); if (!buf) throw err('مقدرتش أطلع الصفحات الجديدة', 500);
  return { buf, name: `${(f.title || f.file_name || 'ملف').replace(/\.[a-z0-9]+$/i, '')} - الصفحات الجديدة (${pages.length}).pdf`, pages };
}
module.exports = { ensure, act, extractPdf, extraOf };
