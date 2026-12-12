'use strict';
// v2.39 «دليل المحاضرة»: the doctor explains from it, the students study from it.
//  every slide of the (cleaned) lecture on the left, its explanation + the important points on the right,
//  then MCQs + cases + answers at the end. Two copies of the same file:
//   • doctor copy: nothing about us (no logo, no academy name, no Telegram), clean name
//   • platform copy: our name, logo watermark, Telegram contact → students / Nerdio / the private channel
//  Same lecture file again (same bytes) → the old guide is reused (no new cost).
//  Every MCQ / case also goes to the question bank (qbank) so any set of lectures / a whole module can become one file.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), { execFile } = require('node:child_process');
const D = require('./db');
const { one, all, run, setting } = D;
const sh = (cmd, args, opts = {}) => new Promise((ok, no) => execFile(cmd, args, { maxBuffer: 300 * 1024 * 1024, timeout: opts.timeout || 240e3, encoding: opts.enc || 'utf8' }, (e, out) => (e ? no(e) : ok(out))));
const BIG = () => Number(setting('guide_big') || 70); // more slides than this → the owner approves the cost first
const CHUNK = 24; // slides per AI call

let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid(); const db = D.cur();
  db.exec(`CREATE TABLE IF NOT EXISTS guides(id INTEGER PRIMARY KEY, sha TEXT, lfile_id INTEGER, lecture_id INTEGER, title TEXT, status TEXT NOT NULL DEFAULT 'new', slides INTEGER, json TEXT, dir TEXT,
      doc_path TEXT, pub_path TEXT, cost REAL, tin INTEGER, tout INTEGER, error TEXT, reused_from INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER);
    CREATE INDEX IF NOT EXISTS guides_sha ON guides(sha);
    CREATE TABLE IF NOT EXISTS guide_fixes(id INTEGER PRIMARY KEY, guide_id INTEGER, lecture_id INTEGER, by_id INTEGER, note TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', at INTEGER NOT NULL, done_by INTEGER, done_at INTEGER);
    CREATE TABLE IF NOT EXISTS qbank(id INTEGER PRIMARY KEY, guide_id INTEGER, lecture_id INTEGER, batch_id INTEGER, module_id INTEGER, subject_id INTEGER, kind TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS qbank_lec ON qbank(lecture_id); CREATE INDEX IF NOT EXISTS qbank_mod ON qbank(module_id);`);
  const cols = t => db.prepare(`SELECT name FROM pragma_table_info('${t}')`).all().map(r => r.name);
  if (!cols('lectures').includes('guide_id')) db.exec('ALTER TABLE lectures ADD COLUMN guide_id INTEGER');
  try { if (!cols('lfiles').includes('guide_id')) db.exec('ALTER TABLE lfiles ADD COLUMN guide_id INTEGER'); } catch { /* no lfiles yet */ }
  // v2.39 one time: doctors stop sending a questions file → open lectures don't wait for one any more
  if (!setting('v239_noq') && setting('q_required') !== '1') {
    try { db.exec('UPDATE lectures SET no_q=1 WHERE no_q=0 AND q_ok_at IS NULL AND uploaded_at IS NULL'); } catch (e) { console.error('v239 noq', e.message); }
    try { db.exec("UPDATE ac_jobs SET status='skipped', result='ملف الأسئلة اتلغى (v2.39)' WHERE kind='qreview' AND status='pending'"); } catch { /* no auto coordinator yet */ }
    run("INSERT INTO settings(key,value) VALUES('v239_noq','1') ON CONFLICT(key) DO UPDATE SET value='1'");
  }
  // one time: the softer «نسمة» look is the default for every academy
  if (!setting('v239_style')) { if (!setting('file_style') || ['calm', 'breeze'].includes(setting('file_style'))) run("INSERT INTO settings(key,value) VALUES('file_style','serene') ON CONFLICT(key) DO UPDATE SET value='serene'"); run("INSERT INTO settings(key,value) VALUES('v239_style','1') ON CONFLICT(key) DO UPDATE SET value='1'"); }
}
const err = (m, status = 400, x = {}) => Object.assign(new Error(m), { status, ...x });
const sha = buf => crypto.createHash('sha1').update(buf).digest('hex');
const dataDir = () => { const d = path.join(D.DATA_DIR, 'guides'); fs.mkdirSync(d, { recursive: true }); return d; };

/* ---------- 1. the lecture file → one picture per slide/page + its text ---------- */
async function has(cmd) { try { await sh(cmd, ['--version'], { timeout: 20e3 }); return true; } catch (e) { return e.code !== 'ENOENT'; } }
async function toPdf(buf, name) { // pptx / ppt / docx → pdf with LibreOffice (if the server has it)
  const office = (await has('soffice')) ? 'soffice' : (await has('libreoffice')) ? 'libreoffice' : null; if (!office) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vmx-off-')), ext = (/\.(pptx?|docx?|odp|key)$/i.exec(name || '') || [, 'pptx'])[1].toLowerCase(), src = path.join(dir, 'in.' + ext);
  try { fs.writeFileSync(src, buf); await sh(office, ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', dir, src], { timeout: 300e3 }); const out = path.join(dir, 'in.pdf'); return fs.existsSync(out) ? fs.readFileSync(out) : null; }
  catch (e) { console.error('office→pdf', e.message); return null; } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// → { pages: [{ n, file, text }], text } ; pages empty = a file we can't draw (the guide is made from its text only)
async function slidesOf(buf, name, mime, dir) {
  const head = buf.slice(0, 4).toString('binary'); let pdf = null;
  if (head === '%PDF') pdf = buf;
  else if (head.startsWith('PK') || /\.(pptx?|docx?)$/i.test(name || '')) { pdf = await toPdf(buf, name); if (!pdf) { const t = require('./autocoord').docText ? require('./autocoord').docText(buf) : null; return { pages: [], text: t || '' }; } }
  else if ((buf[0] === 0xff && buf[1] === 0xd8) || (buf[0] === 0x89 && head.slice(1) === 'PNG')) { const f = path.join(dir, 's-1.' + (buf[0] === 0xff ? 'jpg' : 'png')); fs.writeFileSync(f, buf); return { pages: [{ n: 1, file: f, text: '' }], text: '' }; }
  else return { pages: [], text: buf.toString('utf8').slice(0, 120000) };
  const src = path.join(dir, 'in.pdf'); fs.writeFileSync(src, pdf);
  const info = await sh('pdfinfo', [src]).catch(() => ''), n = Number((/Pages:\s+(\d+)/.exec(info) || [])[1] || 0); if (!n) throw err('مقدرتش أقرا ملف المحاضرة');
  if (n > 250) throw err(`الملف ${n} صفحة، أكبر من الحد (250)`);
  await sh('pdftoppm', ['-jpeg', '-jpegopt', 'quality=78', '-scale-to', '1100', src, path.join(dir, 's')], { timeout: 600e3 });
  const txt = await sh('pdftotext', ['-layout', '-enc', 'UTF-8', src, '-']).catch(() => ''), per = txt.split('\f');
  const files = fs.readdirSync(dir).filter(f => /^s-\d+\.jpg$/.test(f)).sort((a, b) => parseInt(a.slice(2)) - parseInt(b.slice(2)));
  fs.unlinkSync(src);
  return { pages: files.map((f, i) => ({ n: i + 1, file: path.join(dir, f), text: String(per[i] || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 2500) })), text: txt.slice(0, 150000) };
}

/* ---------- 2. the AI writes it ---------- */
const parse = t => { try { return JSON.parse(/\{[\s\S]*\}/.exec(t || '')[0]); } catch { return null; } };
const RULES = `Use ONLY what is in the lecture. Never add facts from outside. Never write any university, college, country, city or person name (no doctor names). Keep every number, dose and value exactly as written.
Medical content in clear English (medical terms always in English). Coaching notes in Egyptian Arabic like a good tutor («ركزوا كويس على ...»، «دي بتيجي في الامتحان كتير»، «متلخبطوش بين ... و ...»), medical terms in English inside the Arabic sentence.`;
async function ask(sys, content, maxTokens, meter) {
  const CL = require('./claude');
  for (let i = 0; i < 2; i++) {
    const t = await CL.ask(sys, [{ role: 'user', content }], maxTokens, { timeout: 600e3, meter });
    const j = parse(t); if (j) return j;
    if (CL.blocked()) throw err('مفتاح الـ AI واقف', 503, { held: true });
  }
  throw err('مسؤول التلخيص مقدرش يكمّل الملف دلوقتي، هيتجرب تاني', 502);
}
async function notesFor(pages, title, meter) { // explanation of each slide, CHUNK slides per call
  const out = [];
  for (let i = 0; i < pages.length; i += CHUNK) {
    const part = pages.slice(i, i + CHUNK), content = [];
    for (const p of part) {
      content.push({ type: 'text', text: `Slide ${p.n}${p.text ? ` (text found on it):\n${p.text.slice(0, 1500)}` : ''}` });
      content.push({ type: 'image', source: { type: 'base64', media_type: /\.png$/.test(p.file) ? 'image/png' : 'image/jpeg', data: fs.readFileSync(p.file).toString('base64') } });
    }
    content.push({ type: 'text', text: `Lecture: «${title}». These are slides ${part[0].n} to ${part[part.length - 1].n}. A doctor will explain the lecture from a file where each slide is on the left and YOUR explanation of it is on the right; students study from the same file.
${RULES}
For EVERY slide above write its explanation: a clear heading, an optional short paragraph, the key points (bullets), a small table only when the slide compares/classifies things, and a one-line Egyptian Arabic note (focus_ar) only when it really matters. Explain diagrams and images in words. Title / outline / "thank you" slides: one short line only.
Return JSON only: {"slides":[{"n":${part[0].n},"heading":"...","text":"optional","points":["..."],"table":{"head":[".."],"rows":[[".."]]},"focus_ar":"optional"}]}` });
    const j = await ask('You are a careful medical educator who explains lecture slides accurately. Output JSON only.', content, 260 * part.length + 1200, meter);
    const by = new Map((j.slides || []).map(x => [Number(x.n), x]));
    for (const p of part) out.push({ heading: '', points: [], ...(by.get(p.n) || {}), n: p.n });
  }
  return out;
}
const counts = n => (n <= 12 ? [8, 1] : n <= 30 ? [12, 1] : n <= 50 ? [15, 2] : [20, 2]);
async function wrapUp(title, slides, text, nPages, meter) { // intro, high-yield, MCQs, cases (text only: cheap)
  const [q, c] = counts(nPages || Math.ceil((text || '').length / 1200));
  const notes = slides.map(s => `#${s.n} ${s.heading || ''}: ${[s.text, ...(s.points || [])].filter(Boolean).join(' | ')}`).join('\n').slice(0, 60000);
  const ask1 = `Lecture: «${title}».\n\nExplanation of the slides:\n${notes}\n\nText of the lecture file:\n${String(text || '').slice(0, 60000)}\n\n${RULES}
${slides.length ? '' : 'There are no slide pictures: also write the explanation itself as 4 to 10 sections.\n'}Write about ${q} MCQs (more or fewer only if the lecture clearly needs it; one best answer, 4 or 5 options, answer clearly stated in the lecture, a short "why") and ${c} clinical case${c > 1 ? 's' : ''} with 2-4 questions each and their answers. Mix recall and understanding; no trick questions.
Return JSON only: {"title":"lecture title","intro_ar":"one Egyptian Arabic sentence about the lecture","high_yield":["most important points, English"],"focus_ar":["3-5 Egyptian Arabic lines: what to focus on, common confusions"],${slides.length ? '' : '"sections":[{"heading":"..","text":"..","points":[".."],"table":{"head":[".."],"rows":[[".."]]},"focus_ar":".."}],'}"mcqs":[{"q":"..","options":["..",".."],"answer":"A","why":".."}],"cases":[{"scenario":"..","questions":[".."],"answers":[".."]}]}`;
  const j = await ask('You are a careful medical educator who writes accurate exam questions. Output JSON only.', [{ type: 'text', text: ask1 }], 9000, meter);
  j.mcqs = (j.mcqs || []).filter(x => x && x.q && (x.options || []).length >= 2 && /^[A-H]$/i.test(String(x.answer || '').trim()) && 'ABCDEFGH'.indexOf(String(x.answer).trim().toUpperCase()) < x.options.length).map(x => ({ ...x, answer: String(x.answer).trim().toUpperCase() }));
  j.cases = (j.cases || []).filter(x => x && x.scenario && (x.questions || []).length);
  return j;
}

/* ---------- 3. the two PDFs ---------- */
const imgData = f => `data:${/\.png$/.test(f) ? 'image/png' : 'image/jpeg'};base64,${fs.readFileSync(f).toString('base64')}`;
async function render(g, j, meta) {
  const H = require('./htmlpdf'), AC = require('./autocoord'), files = g.dir && fs.existsSync(g.dir) ? fs.readdirSync(g.dir).filter(f => /^s-\d+\.(jpg|png)$/.test(f)) : [];
  const byN = new Map(files.map(f => [parseInt(f.slice(2)), path.join(g.dir, f)]));
  const doc = { ...j, slides: (j.slides || []).map(s => ({ ...s, img: byN.has(s.n) ? imgData(byN.get(s.n)) : null })).filter(s => s.img) };
  const base = { ...AC.brandOf(), title: require('./clean').cleanTitle(j.title || g.title || ''), chips: meta.chips || [], seed: String(g.id) };
  const docPdf = await H.render(H.bookHtml(doc, { ...base, clean: true })), pubPdf = await H.render(H.bookHtml(doc, base));
  const stem = path.join(dataDir(), `a${D.aid()}-g${g.id}`); fs.writeFileSync(stem + '-doctor.pdf', docPdf); fs.writeFileSync(stem + '-platform.pdf', pubPdf);
  return { doc_path: stem + '-doctor.pdf', pub_path: stem + '-platform.pdf' };
}

/* ---------- 4. the whole job ---------- */
function estimate(nSlides) { // USD, before doing anything
  const CL = require('./claude'), c = CL.aiCfg(), [pi, po] = CL.priceOf(c ? c.model : '');
  const tin = nSlides * 1400 + 3500 + Math.min(nSlides, 60) * 200, tout = nSlides * 190 + 4500 + nSlides * 150; // + the model's own thinking
  const usd = (tin * pi + tout * po) / 1e6, rate = Number(setting('usd_egp') || 55);
  return { usd: Math.round(usd * 100) / 100, egp: Math.round(usd * rate), slides: nSlides };
}
const get = id => { ensure(); return one('SELECT * FROM guides WHERE id=?', id); };
// opts: { buf, name, mime, title, chips, lfile_id, lecture_id, bigOk }
async function build(opts) {
  ensure(); const CL = require('./claude'); if (!CL.enabled()) throw err('مفتاح الـ AI مش متظبط');
  if (CL.blocked()) throw err('مفتاح الـ AI واقف', 503, { held: true });
  const buf = opts.buf; if (!buf || !buf.length) throw err('مفيش ملف للمحاضرة');
  const h = sha(buf), T = Date.now(), old = one("SELECT * FROM guides WHERE sha=? AND status='done' AND doc_path IS NOT NULL ORDER BY id DESC", h);
  if (old && fs.existsSync(old.doc_path) && fs.existsSync(old.pub_path)) { // same lecture file as before: reuse it (no cost)
    const id = Number(run("INSERT INTO guides(sha,lfile_id,lecture_id,title,status,slides,json,dir,doc_path,pub_path,cost,reused_from,created_at,updated_at) VALUES(?,?,?,?,'done',?,?,?,?,?,0,?,?,?)", h, opts.lfile_id || null, opts.lecture_id || null, opts.title || old.title, old.slides, old.json, old.dir, old.doc_path, old.pub_path, old.id, T, T).lastInsertRowid);
    return { ...get(id), reused: true };
  }
  const id = Number(run("INSERT INTO guides(sha,lfile_id,lecture_id,title,status,created_at,updated_at) VALUES(?,?,?,?,'working',?,?)", h, opts.lfile_id || null, opts.lecture_id || null, opts.title || '', T, T).lastInsertRowid);
  const dir = path.join(dataDir(), `a${D.aid()}-g${id}`); fs.mkdirSync(dir, { recursive: true }); run('UPDATE guides SET dir=? WHERE id=?', dir, id);
  const meter = {};
  try {
    const sl = await slidesOf(buf, opts.name, opts.mime, dir); run('UPDATE guides SET slides=? WHERE id=?', sl.pages.length, id);
    if (sl.pages.length > BIG() && !opts.bigOk) { run("UPDATE guides SET status='big' WHERE id=?", id); return { ...get(id), big: true, estimate: estimate(sl.pages.length) }; }
    if (!sl.pages.length && !String(sl.text || '').trim()) throw err('الملف مفيهوش سلايدات ولا كلام أقدر أقراه');
    const title = opts.title || 'Lecture';
    const slides = sl.pages.length ? await notesFor(sl.pages, title, meter) : [];
    const j = await wrapUp(title, slides, sl.text, sl.pages.length, meter); j.slides = slides; j.title = j.title || title;
    require('./autocoord').scrub(j);
    const paths = await render({ id, dir, title }, j, opts);
    run("UPDATE guides SET status='done', json=?, doc_path=?, pub_path=?, cost=?, tin=?, tout=?, title=?, error=NULL, updated_at=? WHERE id=?", JSON.stringify(j), paths.doc_path, paths.pub_path, meter.cost || 0, meter.tin || 0, meter.tout || 0, j.title, Date.now(), id);
    return get(id);
  } catch (e) {
    run("UPDATE guides SET status=?, error=?, cost=?, updated_at=? WHERE id=?", e.held ? 'held' : 'error', String(e.message).slice(0, 300), meter.cost || 0, Date.now(), id);
    try { require('./health').log('guide', `دليل #${id} «${opts.title || ''}»: ${e.message}`); } catch { /* optional */ }
    throw e;
  }
}
// the platform copy again (new logo / style / name) from the saved slides + text, no AI
async function rerender(id) { const g = get(id); if (!g || g.status !== 'done') throw err('الدليل مش جاهز'); const j = JSON.parse(g.json); const p = await render(g, j, {}); run('UPDATE guides SET doc_path=?, pub_path=? WHERE id=?', p.doc_path, p.pub_path, id); return get(id); }

/* ---------- 5. link to a lecture + question bank ---------- */
function attach(gid, lid) {
  ensure(); const g = get(gid), l = one('SELECT * FROM lectures WHERE id=?', lid); if (!g || !l || g.status !== 'done') return null;
  run('UPDATE guides SET lecture_id=COALESCE(lecture_id,?) WHERE id=?', lid, gid);
  run('UPDATE lectures SET guide_id=?, ai_sum=?, sum_path=? WHERE id=?', gid, g.json, g.pub_path, lid);
  bankAdd(g, l); return g;
}
function bankAdd(g, l) {
  ensure(); run('DELETE FROM qbank WHERE lecture_id=?', l.id); let j; try { j = JSON.parse(g.json || '{}'); } catch { return 0; } const T = Date.now(); let n = 0;
  for (const q of j.mcqs || []) { run("INSERT INTO qbank(guide_id,lecture_id,batch_id,module_id,subject_id,kind,data,at) VALUES(?,?,?,?,?,'mcq',?,?)", g.id, l.id, l.batch_id, l.module_id || null, l.subject_id || null, JSON.stringify(q), T); n++; }
  for (const c of j.cases || []) { run("INSERT INTO qbank(guide_id,lecture_id,batch_id,module_id,subject_id,kind,data,at) VALUES(?,?,?,?,?,'case',?,?)", g.id, l.id, l.batch_id, l.module_id || null, l.subject_id || null, JSON.stringify(c), T); n++; }
  return n;
}
// lectures of a batch/module with how many bank questions each has
function bankList(bid, mid) {
  ensure(); return all(`SELECT l.id, l.name, l.sent_at, s.name subject, (SELECT COUNT(*) FROM qbank q WHERE q.lecture_id=l.id AND q.kind='mcq') mcq, (SELECT COUNT(*) FROM qbank q WHERE q.lecture_id=l.id AND q.kind='case') cases
    FROM lectures l LEFT JOIN subjects s ON s.id=l.subject_id WHERE l.batch_id=?${mid ? ' AND l.module_id=?' : ''} ORDER BY s.name, l.sent_at`, ...(mid ? [bid, mid] : [bid]));
}
// one question-bank file from chosen lectures (or a whole module): grouped by subject → lecture, answers at the end of each subject
async function bankPdf({ batch_id, module_id, lectures = [], cases = true }) {
  ensure(); const H = require('./htmlpdf'), AC = require('./autocoord'), C = require('./clean');
  const ids = lectures.map(Number).filter(Boolean); const where = ids.length ? `q.lecture_id IN (${ids.join(',')})` : module_id ? 'q.module_id=?' : 'q.batch_id=?';
  const rows = all(`SELECT q.*, l.name lname, s.name sname FROM qbank q JOIN lectures l ON l.id=q.lecture_id LEFT JOIN subjects s ON s.id=q.subject_id WHERE ${where}${ids.length ? ' AND q.batch_id=?' : ''} ORDER BY s.name, l.sent_at, q.id`, ...(ids.length ? [batch_id] : [module_id || batch_id]));
  const list = rows.filter(r => cases || r.kind === 'mcq'); if (!list.length) throw err('مفيش أسئلة للمحاضرات دي لسه (الأسئلة بتتجمع من أدلة المحاضرات)');
  const groups = new Map(); for (const r of list) { const k = r.sname || 'General'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  const m = module_id ? one('SELECT name FROM modules WHERE id=?', module_id) : null;
  const title = `Question Bank${m ? ' - ' + C.cleanTitle(m.name) : ''}`;
  const html = H.bankHtml([...groups].map(([subject, rs]) => ({ subject, items: rs.map(r => ({ kind: r.kind, lecture: C.cleanTitle(r.lname), ...JSON.parse(r.data) })) })), { ...AC.brandOf(), title, chips: [`${list.filter(r => r.kind === 'mcq').length} MCQ`, ...(cases ? [`${list.filter(r => r.kind === 'case').length} Cases`] : [])], seed: title });
  return { buf: await H.render(html), name: `${title}.pdf`, count: list.length };
}

/* ---------- 6. «فيه غلطة» from the doctor (or staff) ---------- */
async function reportFix(u, lid, note) {
  ensure(); const l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l) throw err('المحاضرة مش موجودة', 404);
  if (u.role === 'doctor' && l.doctor_id !== u.id) throw err('مش مسموح', 403);
  const id = Number(run('INSERT INTO guide_fixes(guide_id,lecture_id,by_id,note,at) VALUES(?,?,?,?,?)', l.guide_id || null, l.id, u.id, String(note).slice(0, 1500), Date.now()).lastInsertRowid);
  const AC = require('./autocoord'), b = one('SELECT code FROM batches WHERE id=?', l.batch_id) || {};
  await AC.tell(l.batch_id, `🧾 غلطة في دليل المحاضرة #${l.id} «${l.name}» (${b.code || ''})\nمن: ${u.name}\n\n${String(note).slice(0, 1200)}\n\nصلّحها من الداشبورد ← فريق المتابعة ← دليل المحاضرة (النسخة اللي على المنصة مش هتترفع بالغلطة دي لحد ما تتقفل).`).catch(() => null);
  D.audit && D.audit(u.id, 'guide_fix', { lecture: l.id, fix: id }); return { id };
}
const openFixes = lid => { ensure(); return all("SELECT f.*, u.name by_name FROM guide_fixes f LEFT JOIN users u ON u.id=f.by_id WHERE f.lecture_id=? AND f.status='open' ORDER BY f.id", lid); };
// staff edits a slide's text / a question (by the JSON path) and the two PDFs are made again
async function editGuide(gid, j) { ensure(); const g = get(gid); if (!g) throw err('الدليل مش موجود', 404); if (!j || !Array.isArray(j.slides)) throw err('الشكل غلط'); require('./autocoord').scrub(j); run('UPDATE guides SET json=? WHERE id=?', JSON.stringify(j), gid); const r = await rerender(gid);
  for (const l of all('SELECT * FROM lectures WHERE guide_id=?', gid)) { run('UPDATE lectures SET ai_sum=?, sum_path=? WHERE id=?', r.json, r.pub_path, l.id); bankAdd(r, l); } return r; }
function closeFix(u, id) { ensure(); run("UPDATE guide_fixes SET status='done', done_by=?, done_at=? WHERE id=?", u.id, Date.now(), id); }

// storage: keep the slide pictures of the last 120 days only (PDFs stay)
function cleanup() { ensure(); let n = 0; for (const g of all("SELECT id, dir FROM guides WHERE dir IS NOT NULL AND updated_at<? AND reused_from IS NULL", Date.now() - 120 * 86400e3)) { try { if (fs.existsSync(g.dir)) { fs.rmSync(g.dir, { recursive: true, force: true }); n++; } } catch { /* busy */ } } return n; }

module.exports = { ensure, build, rerender, attach, bankAdd, bankList, bankPdf, estimate, get, reportFix, openFixes, editGuide, closeFix, cleanup, slidesOf, counts, BIG };
