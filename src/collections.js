'use strict';
// v2.35 «التجميعات»: past-years questions arrive messy. Claude formats them by subject, adds missing options/answers —
// but an answer is only written when it is sure AND a second, independent check gives the same answer. Anything else
// gets a star and no answer until the supervisor solves it. Nothing with a star is ever published.
const fs = require('node:fs'), path = require('node:path');
const D = require('./db');
const { one, all, run } = D;
let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid();
  D.cur().exec(`CREATE TABLE IF NOT EXISTS coll_sets(id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL, module_id INTEGER, lfile_id INTEGER, title TEXT NOT NULL, src_path TEXT, src_name TEXT, src_mime TEXT, status TEXT NOT NULL DEFAULT 'new', error TEXT, created_at INTEGER NOT NULL, created_by INTEGER, done_at INTEGER, published_at INTEGER);
    CREATE TABLE IF NOT EXISTS coll_items(id INTEGER PRIMARY KEY, set_id INTEGER NOT NULL, ord INTEGER NOT NULL, subject TEXT, q TEXT NOT NULL, options TEXT, answer TEXT, star INTEGER NOT NULL DEFAULT 0, note TEXT, src_answer TEXT, ai_answer TEXT, check_answer TEXT, options_added INTEGER NOT NULL DEFAULT 0, approved_by INTEGER, approved_at INTEGER);
    CREATE INDEX IF NOT EXISTS coll_items_s ON coll_items(set_id, ord);
    CREATE TABLE IF NOT EXISTS coll_files(id INTEGER PRIMARY KEY, set_id INTEGER NOT NULL, path TEXT, name TEXT, mime TEXT);`);
  const ic = all('PRAGMA table_info(coll_items)').map(c => c.name); for (const c of ['topic', 'lecture_id']) if (!ic.includes(c)) D.cur().exec(`ALTER TABLE coll_items ADD COLUMN ${c} ${c === 'lecture_id' ? 'INTEGER' : 'TEXT'}`);
}
const parse = t => { try { return JSON.parse(/\{[\s\S]*\}/.exec(t || '')[0]); } catch { return null; } };
const letter = (a, opts) => { if (a == null || a === '') return null; const s = String(a).trim(); if (/^[A-Ha-h]$/.test(s)) return s.toUpperCase(); if (opts && opts.length) { const i = opts.findIndex(o => String(o).trim().toLowerCase() === s.toLowerCase()); if (i >= 0) return 'ABCDEFGH'[i]; } return s; };

async function extract(blocks) {
  const CL = require('./claude'), items = []; let start = 1;
  for (let round = 0; round < 12; round++) {
    const t = await CL.ask('You format past-year medical exam question collections. You never invent an answer you are not sure of. Output JSON only.', [{ role: 'user', content: [...blocks, { type: 'text', text: `Extract the questions from this collection, starting from question #${start} in reading order, at most 40 questions.
For each: the subject it belongs to (Anatomy, Physiology, Pathology, Pharmacology, Microbiology, Biochemistry, Histology, Medicine, Surgery... — guess from the content), the question text cleaned up (fix spacing/typos only, keep the meaning), the options exactly as written (if there are none and it is a single-best-answer type question, write 4-5 plausible options and set options_added=true; if it is an open/essay question leave options empty).
source_answer = the answer written in the file (letter or text) or null. answer = your answer (letter, or short text for open questions) ONLY if you are certain; confident=true only when certain. If the source answer looks wrong to you, say so in note.
Never write any university, college, country or doctor name.
{"items":[{"subject":"","topic":"the lecture/topic it comes from, short, e.g. Cardiac cycle","q":"","options":[],"options_added":false,"source_answer":null,"answer":null,"confident":false,"note":""}],"done":true}
"done" = true when there are no more questions after these.` }] }], 12000);
    if (!t && CL.blocked()) throw new Error('ai blocked');
    const j = parse(t); if (!j || !Array.isArray(j.items)) { if (!items.length) throw Object.assign(new Error('مقدرتش أقرا التجميعة، جرّب ملف أوضح'), { status: 422 }); break; }
    items.push(...j.items.filter(x => x && x.q)); start += j.items.length; if (j.done || !j.items.length) break;
  }
  return items;
}
async function check(items) { // independent second answer, without showing the first one
  const CL = require('./claude'), out = [];
  for (let i = 0; i < items.length; i += 25) {
    const part = items.slice(i, i + 25), t = await CL.ask('You are a medical examiner answering exam questions. Answer only when certain. Output JSON only.', [{ role: 'user', content: `Answer each question. For MCQs give the letter; for open questions a short answer. sure=true only if you are certain.\n${JSON.stringify(part.map((x, k) => ({ n: k + 1, q: x.q, options: x.options || [] })))}\nJSON: {"answers":[{"n":1,"answer":"B","sure":true}]}` }], 4000);
    if (!t && CL.blocked()) throw new Error('ai blocked');
    const j = parse(t) || { answers: [] }; for (let k = 0; k < part.length; k++) { const a = (j.answers || []).find(x => Number(x.n) === k + 1); out.push(a ? { answer: a.answer, sure: !!a.sure } : { answer: null, sure: false }); }
  }
  return out;
}
async function processSet(id) {
  ensure(); const s = one('SELECT * FROM coll_sets WHERE id=?', id); if (!s) return;
  const CL = require('./claude'); if (!CL.enabled()) { run("UPDATE coll_sets SET status='error', error=? WHERE id=?", 'مفتاح الـ AI مش متظبط على السيرفر', id); return; }
  const hold = () => { run("UPDATE coll_sets SET status='new', error=? WHERE id=?", '⏸ مستنية مفتاح الـ AI (الرصيد خلص). هتكمّل لوحدها أول ما يرجع.', id); require('./autocoord').aiHold('coll', id); };
  if (CL.blocked()) return hold();
  run("UPDATE coll_sets SET status='working', error=NULL WHERE id=?", id);
  try {
    // v2.38 one collection from several files: read them all, drop repeated questions, check every answer
    const srcs = all('SELECT * FROM coll_files WHERE set_id=? ORDER BY id', id).map(f => ({ path: f.path, name: f.name }));
    if (!srcs.length) srcs.push({ path: s.src_path, lfile: s.lfile_id });
    let raw = []; const seen = new Set(), key = q => String(q || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
    for (const src of srcs) {
      let buf = src.path && fs.existsSync(src.path) ? fs.readFileSync(src.path) : null; if (!buf && src.lfile) { const f = one('SELECT * FROM lfiles WHERE id=?', src.lfile); buf = f && await require('./leaders').fileBuf(f); }
      const blocks = require('./autocoord').contentBlocks(buf); if (!blocks) throw new Error(`الملف «${src.name || 'التجميعة'}» لازم PDF أو صورة أو Word`);
      for (const x of await extract(blocks)) { const k = key(x.q); if (k && seen.has(k)) continue; seen.add(k); raw.push(x); }
    }
    const chk = await check(raw), CLN = require('./clean');
    // which lecture each question belongs to (the batch's / module's lectures), by topic
    const LD = require('./leaders'), lecs = require('./autocoord')._modLectures(s.batch_id, s.module_id || null).map(l => ({ id: l.id, name: CLN.cleanTitle(l.name), subject: l.subject }));
    const lecOf = x => { const t = String(x.topic || '').trim(); if (!t || !lecs.length) return null; let best = null, bs = 0; for (const l of lecs) { const sc = LD.similarity(t, l.name) + (l.subject && x.subject && String(l.subject).toLowerCase() === String(x.subject).toLowerCase() ? 0.1 : 0); if (sc > bs) { bs = sc; best = l; } } return bs >= 0.55 ? best.id : null; };
    run('DELETE FROM coll_items WHERE set_id=?', id);
    raw.forEach((x, i) => {
      const opts = (x.options || []).map(o => CLN.cleanTitle(String(o)).slice(0, 400)).filter(Boolean), src = letter(x.source_answer, opts), ai = x.confident ? letter(x.answer, opts) : null, ck = chk[i] && chk[i].sure ? letter(chk[i].answer, opts) : null;
      const same = (a, b) => a != null && b != null && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
      let answer = null, star = 1, note = x.note ? String(x.note).slice(0, 300) : '';
      if (src) { if (same(src, ck) || (opts.length === 0 && ck)) { answer = src; star = opts.length === 0 && !same(src, ck) ? 1 : 0; } else note = `الإجابة في الملف ${src}${ck ? `، والتحقق قال ${ck}` : '، والتحقق مش متأكد'}${note ? ' — ' + note : ''}`; }
      else if (ai && same(ai, ck)) { answer = ai; star = 0; note = 'الإجابة مضافة (اتأكدنا منها مرتين)' + (note ? ' — ' + note : ''); }
      else note = (ai || ck ? `إجابتين مختلفين: ${ai || '؟'} / ${ck || '؟'}` : 'محتاجة حل من المشرف') + (note ? ' — ' + note : '');
      if (star) answer = null;
      run('INSERT INTO coll_items(set_id,ord,subject,q,options,answer,star,note,src_answer,ai_answer,check_answer,options_added,topic,lecture_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', id, i + 1, String(x.subject || 'General').slice(0, 60), CLN.cleanTitle(String(x.q)).slice(0, 2000), JSON.stringify(opts), answer, star, note || null, src, ai, ck, x.options_added && opts.length ? 1 : 0, String(x.topic || '').slice(0, 120) || null, lecOf(x));
    });
    const st = stats(id); run("UPDATE coll_sets SET status=?, done_at=? WHERE id=?", st.star ? 'review' : 'ready', Date.now(), id);
    const AC = require('./autocoord'); for (const u of AC._deciders(s.batch_id)) await require('./bot').send(u.tg_id, `📚 التجميعة «${s.title}» اتنسقت: ${st.total} سؤال في ${st.subjects} مادة.\n${st.star ? `⭐ ${st.star} سؤال محتاجين حلك (مش متأكدين من إجابتهم، سيبناهم من غير حل).` : '✓ كل الإجابات اتأكدنا منها مرتين.'}\nراجعها من الداشبورد ← فريق المتابعة ← خدمات الطلبة ← بنك الأسئلة والتجميعات.`).catch(() => null);
    if (st.star) { try { const dpf = await doubtfulPdf(id); const tos = new Set(AC._deciders(s.batch_id).map(u => String(u.tg_id))); for (const t of tos) await require('./bot').sendFile('sendDocument', 'document', t, dpf.buf, dpf.name, `⭐ ${st.star} سؤال في «${s.title}» محتاجين تأكيد إجابتهم من الدكاترة. ابعت الملف ده للدكتور، وحط الإجابات من الداشبورد ← بنك الأسئلة والتجميعات.`, 'application/pdf').catch(() => null); } catch (e) { console.error('doubtful pdf', e.message); } }
  } catch (e) { if (require('./claude').blocked()) return hold(); run("UPDATE coll_sets SET status='error', error=? WHERE id=?", String(e.message || e).slice(0, 300), id); }
}
function stats(id) { const r = one('SELECT COUNT(*) total, SUM(star) star, COUNT(DISTINCT subject) subjects, SUM(CASE WHEN answer IS NOT NULL THEN 1 ELSE 0 END) answered FROM coll_items WHERE set_id=?', id); return { total: r.total || 0, star: r.star || 0, subjects: r.subjects || 0, answered: r.answered || 0 }; }
function create(u, bid, mid, title, file, lfileId, more = []) {
  ensure(); let sp = null, nm = null, mm = null;
  if (file) { const dir = path.join(D.DATA_DIR, 'collections'); fs.mkdirSync(dir, { recursive: true }); sp = path.join(dir, `a${D.aid()}-b${bid}-${Date.now()}-${String(file.name || 'c').replace(/[^\w.\-]+/g, '_').slice(-40)}`); fs.writeFileSync(sp, file.buf); nm = file.name; mm = file.mime; }
  const r = run('INSERT INTO coll_sets(batch_id,module_id,lfile_id,title,src_path,src_name,src_mime,created_at,created_by) VALUES(?,?,?,?,?,?,?,?,?)', bid, mid || null, lfileId || null, require('./clean').cleanTitle(title || nm || 'تجميعات'), sp, nm, mm, Date.now(), u ? u.id : null);
  const id = Number(r.lastInsertRowid), aid = D.aid();
  for (const f of [file, ...more].filter(Boolean)) { const dir = path.join(D.DATA_DIR, 'collections'); fs.mkdirSync(dir, { recursive: true }); const fp = path.join(dir, `a${D.aid()}-s${id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${String(f.name || 'c').replace(/[^\w.\-]+/g, '_').slice(-40)}`); fs.writeFileSync(fp, f.buf); run('INSERT INTO coll_files(set_id,path,name,mime) VALUES(?,?,?,?)', id, fp, f.name || null, f.mime || null); }
  setImmediate(() => D.withAcademy(aid, () => processSet(id)).catch(e => console.error('collection', e.message))); return one('SELECT * FROM coll_sets WHERE id=?', id);
}
const sets = bid => { ensure(); return all('SELECT s.*, m.name module FROM coll_sets s LEFT JOIN modules m ON m.id=s.module_id WHERE s.batch_id=? ORDER BY s.id DESC', bid).map(s => ({ ...s, src_path: undefined, ...stats(s.id) })); };
const items = id => { ensure(); return all('SELECT ci.*, l.name lecture FROM coll_items ci LEFT JOIN lectures l ON l.id=ci.lecture_id WHERE ci.set_id=? ORDER BY ci.star DESC, ci.ord', id).map(x => ({ ...x, options: JSON.parse(x.options || '[]') })); };
function solve(u, itemId, b) {
  ensure(); const it = one('SELECT * FROM coll_items WHERE id=?', itemId); if (!it) throw Object.assign(new Error('السؤال مش موجود'), { status: 404 });
  const opts = Array.isArray(b.options) ? b.options.map(o => String(o).trim()).filter(Boolean).slice(0, 8) : JSON.parse(it.options || '[]');
  const ans = b.answer == null || b.answer === '' ? null : letter(b.answer, opts); if (ans && opts.length && !/^[A-H]$/.test(ans)) throw Object.assign(new Error('اختار الإجابة من الاختيارات'), { status: 400 }); if (ans && opts.length && 'ABCDEFGH'.indexOf(ans) >= opts.length) throw Object.assign(new Error('الإجابة مش من الاختيارات'), { status: 400 });
  if (!ans && !b.keep_star) throw Object.assign(new Error('اكتب الإجابة الصح'), { status: 400 });
  run('UPDATE coll_items SET q=?, options=?, subject=?, answer=?, star=?, note=?, approved_by=?, approved_at=? WHERE id=?', String(b.q ?? it.q).trim().slice(0, 2000) || it.q, JSON.stringify(opts), String(b.subject ?? it.subject).trim().slice(0, 60) || it.subject, ans, ans ? 0 : 1, ans ? `حلّها ${u.name}` : it.note, ans ? u.id : null, ans ? Date.now() : null, it.id);
  const st = stats(it.set_id); run('UPDATE coll_sets SET status=? WHERE id=? AND status IN (\'review\',\'ready\')', st.star ? 'review' : 'ready', it.set_id); return { ok: true, ...st };
}
async function pdf(id, { forPublish, subjects, lectures, from, to } = {}) {
  ensure(); const s = one('SELECT s.*, m.name module FROM coll_sets s LEFT JOIN modules m ON m.id=s.module_id WHERE s.id=?', id); if (!s) throw Object.assign(new Error('مش موجودة'), { status: 404 });
  const st = stats(id); if (forPublish && st.star) throw Object.assign(new Error(`فيه ${st.star} سؤال لسه محتاجين حل المشرف. مينفعش تتنشر وفيها حاجة مش متأكدين منها.`), { status: 400 });
  // v2.38 filters: some subjects / some lectures / lectures that arrived in a period
  let its = all('SELECT ci.*, l.sent_at lec_at, l.name lec_name FROM coll_items ci LEFT JOIN lectures l ON l.id=ci.lecture_id WHERE ci.set_id=? ORDER BY ci.subject, ci.ord', id); const filt = [];
  if (subjects && subjects.length) { const S = new Set(subjects.map(x => String(x).toLowerCase())); its = its.filter(x => S.has(String(x.subject || '').toLowerCase())); filt.push(subjects.join(' + ')); }
  if (lectures && lectures.length) { const S = new Set(lectures.map(Number)); its = its.filter(x => S.has(x.lecture_id)); filt.push(`${lectures.length} محاضرة`); }
  if (from || to) { const a = from ? Date.parse(from + 'T00:00:00Z') : 0, b = to ? Date.parse(to + 'T00:00:00Z') + 86400e3 : Infinity; its = its.filter(x => x.lec_at && x.lec_at >= a && x.lec_at < b); filt.push(`${from || '…'} → ${to || '…'}`); }
  if (filt.length && !its.length) throw Object.assign(new Error('مفيش أسئلة بالاختيار ده'), { status: 400 });
  if (forPublish && its.some(x => x.star)) throw Object.assign(new Error('فيه أسئلة ⭐ لسه محتاجة حل في الاختيار ده'), { status: 400 });
  const by = {}; for (const x of its) (by[x.subject || 'General'] ||= []).push(x);
  if (filt.length) s.title = `${s.title} · ${filt.join(' · ')}`;
  const blocks = [{ note: `${its.length} questions in ${Object.keys(by).length} subjects. Answers are highlighted in green.${st.star ? ` ${st.star} questions are still under review and have no answer yet.` : ''}` }];
  for (const [subj, xs] of Object.entries(by)) { blocks.push({ h: `${subj} (${xs.length})` }); xs.forEach((x, i) => blocks.push({ mcq: { n: i + 1, q: x.q, options: JSON.parse(x.options || '[]'), answer: x.answer, star: !!x.star } })); }
  const BR = require('./autocoord').brandOf(), { brand, theme } = BR, H = require('./htmlpdf'), name = `${s.title.replace(/[^\w\- ]+/g, '').slice(0, 60) || 'collection'}.pdf`;
  if (H.available()) { try { const groups = Object.entries(by).map(([k, xs]) => [k, xs.map(x => ({ q: x.q, options: JSON.parse(x.options || '[]'), answer: x.answer, star: !!x.star }))]);
    return { buf: await H.render(H.collectionHtml(groups, { ...BR, title: s.title, chips: [s.module, `${its.length} questions`, `${groups.length} subjects`].filter(Boolean), note: `${its.length} سؤال في ${groups.length} مادة، اتنسقوا واتراجعوا. الإجابة الصح متعلّمة بالأخضر.${st.star ? ` و${st.star} سؤال ⭐ لسه تحت المراجعة.` : ''} ركزوا عليهم كويس، الأسئلة دي بتتكرر في الامتحانات.` })), name, set: s }; } catch (e) { console.error('html pdf', e.message); } }
  return { buf: require('./pdfdoc').render({ brand, theme, kind: 'Past-years collection', title: s.title, subtitle: s.module ? `Module: ${s.module}` : '', blocks }), name: `${s.title.replace(/[^\w\- ]+/g, '').slice(0, 60) || 'collection'}.pdf`, set: s };
}
async function doubtfulPdf(id) {
  ensure(); const s = one('SELECT * FROM coll_sets WHERE id=?', id); if (!s) throw Object.assign(new Error('مش موجودة'), { status: 404 });
  const its = all('SELECT * FROM coll_items WHERE set_id=? AND star=1 ORDER BY subject, ord', id); if (!its.length) throw Object.assign(new Error('مفيش أسئلة مشكوك فيها'), { status: 400 });
  const by = {}; for (const x of its) (by[x.subject || 'General'] ||= []).push(x); const BR = require('./autocoord').brandOf(), { brand, theme } = BR, H = require('./htmlpdf'), name = `${s.title.replace(/[^\w\- ]+/g, '').slice(0, 50) || 'collection'} - to confirm.pdf`;
  const groups = Object.entries(by).map(([k, xs]) => [k, xs.map(x => ({ q: x.q + (x.note ? `   [${x.note}]` : ''), options: JSON.parse(x.options || '[]'), answer: null, star: true }))]);
  if (H.available()) { try { return { buf: await H.render(H.collectionHtml(groups, { ...BR, title: `أسئلة محتاجة تأكيد · ${s.title}`, chips: [`${its.length} سؤال`], note: `الأسئلة دي الإجابة فيها مش مؤكدة. يا دكتور، اكتب الإجابة الصح جنب كل سؤال وابعته تاني. شكرًا 🤍` })), name }; } catch (e) { console.error('html pdf', e.message); } }
  const blocks = []; for (const [subj, xs] of groups) { blocks.push({ h: subj }); xs.forEach((x, i) => blocks.push({ mcq: { n: i + 1, q: x.q, options: x.options, answer: null, star: true } })); }
  return { buf: require('./pdfdoc').render({ brand, theme, kind: 'To confirm', title: s.title, blocks }), name };
}
async function publish(u, id) {
  const { buf, name, set } = await pdf(id, { forPublish: true }), AC = require('./autocoord'), chan = AC.privChan({ module_id: set.module_id, batch_id: set.batch_id });
  if (!chan) throw Object.assign(new Error('اكتب رقم القناة الخاصة للموديول أو الدفعة الأول'), { status: 400 });
  const r = await require('./bot').sendFile('sendDocument', 'document', chan, buf, name, `📚 تجميعات: ${set.title}`, 'application/pdf'); if (!r) throw Object.assign(new Error('مقدرتش أنشر، اتأكد إن البوت أدمن في القناة'), { status: 400 });
  run('UPDATE coll_sets SET published_at=? WHERE id=?', Date.now(), id); D.audit(u.id, 'coll_publish', { set: id }); return { ok: true };
}
module.exports = { doubtfulPdf, ensure, create, processSet, sets, items, solve, pdf, publish, stats, extract, check };
