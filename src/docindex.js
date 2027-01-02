'use strict';
// v2.42 «فهرس الملفات»: every lecture file the academy has (files from the leaders bot, lectures, last year's files) → one PDF →
//  the text of every page (pages that are pictures are read with OCR on the server, free) → stored once.
//  Then any new file is compared with all of them BY CONTENT, page by page, in both directions:
//    in  = how much of the new file is already in the old one   (high → it was explained before)
//    out = how much of the old one is in the new one             (new bigger → it has extra slides)
//  Names only help to find candidates and rank them; no decision is made from a name.
//  Everything runs on the server one file after the other (a queue), nothing here costs AI credit.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto'), { execFile } = require('node:child_process');
const D = require('./db');
const { one, all, run, setting } = D;
const sh = (cmd, args, opts = {}) => new Promise((ok, no) => require('./heavy').exec(cmd, args, { maxBuffer: 400 * 1024 * 1024, timeout: opts.timeout || 300e3, encoding: opts.enc || 'utf8' }, (e, out) => (e ? no(e) : ok(out))));
const MAX_PAGES = 300;

let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid();
  try { if (!setting('v24620_cmp')) { D.cur().prepare("INSERT INTO settings(key,value) VALUES('v24620_cmp','1') ON CONFLICT(key) DO UPDATE SET value='1'").run(); D.cur().prepare("INSERT INTO settings(key,value) VALUES('cmp_same','88') ON CONFLICT(key) DO UPDATE SET value='88'").run(); } } catch (e) { console.error('v24620 cmp', e.message); } // v2.46.20 the owner: 88%
  D.cur().exec(`CREATE TABLE IF NOT EXISTS doc_index(ref TEXT PRIMARY KEY, sha1 TEXT, kind TEXT, batch_id INTEGER, module_id INTEGER, subject_id INTEGER, title TEXT, lecture_id INTEGER, lfile_id INTEGER, old_id INTEGER,
      pdf TEXT, pages INTEGER, weak INTEGER, ocr INTEGER, words INTEGER, vec TEXT, status TEXT NOT NULL DEFAULT 'pending', err TEXT, tries INTEGER NOT NULL DEFAULT 0, prio INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, done_at INTEGER);
    CREATE INDEX IF NOT EXISTS doc_index_st ON doc_index(status, prio);
    CREATE INDEX IF NOT EXISTS doc_index_sha ON doc_index(sha1);
    CREATE TABLE IF NOT EXISTS doc_pages(ref TEXT NOT NULL, n INTEGER NOT NULL, text TEXT, words INTEGER, dh TEXT, weak INTEGER NOT NULL DEFAULT 0, ocr INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(ref, n));
    CREATE TABLE IF NOT EXISTS doc_temp(ref TEXT PRIMARY KEY, path TEXT, name TEXT, batch_id INTEGER, subject_id INTEGER, title TEXT, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS cmp_results(ref TEXT PRIMARY KEY, data TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS cmp_links(a TEXT NOT NULL, b TEXT NOT NULL, verdict TEXT NOT NULL, by_id INTEGER, at INTEGER NOT NULL, PRIMARY KEY(a, b));
    CREATE TABLE IF NOT EXISTS cmp_decisions(id INTEGER PRIMARY KEY, ref TEXT NOT NULL, other TEXT, pct INTEGER, suggested TEXT, decision TEXT NOT NULL, step TEXT, by_id INTEGER, at INTEGER NOT NULL);`);
}
const dir = () => { const d = path.join(D.DATA_DIR, 'docs'); fs.mkdirSync(d, { recursive: true }); return d; };
const sha1 = buf => crypto.createHash('sha1').update(buf).digest('hex');
const tmpdir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vmx-doc-'));

/* ---------------- 1. any file → PDF ---------------- */
let OFFICE; async function office() { if (OFFICE !== undefined) return OFFICE; for (const c of ['soffice', 'libreoffice']) { try { await sh(c, ['--version'], { timeout: 30e3 }); return (OFFICE = c); } catch (e) { if (e.code !== 'ENOENT') return (OFFICE = c); } } return (OFFICE = null); }
const kindOf = (buf, name) => { const h = buf.slice(0, 8).toString('binary');
  if (h.startsWith('%PDF')) return 'pdf'; if (buf[0] === 0xff && buf[1] === 0xd8) return 'jpg'; if (buf[0] === 0x89 && h.slice(1, 4) === 'PNG') return 'png';
  if (h.startsWith('PK') || h.startsWith('\xD0\xCF\x11\xE0')) { const m = /\.(pptx?|docx?|odp|odt|ppsx?|xlsx?|rtf)$/i.exec(name || ''); return m ? m[1].toLowerCase() : 'pptx'; }
  if (/\.(rtf|txt)$/i.test(name || '')) return 'txt'; return null; };
// → Buffer of a PDF, or null (a file we can't turn into pages)
async function toPdf(buf, name) {
  const k = kindOf(buf, name); if (!k) return null; if (k === 'pdf') return buf;
  const d = tmpdir();
  try {
    if (k === 'jpg' || k === 'png') { // a picture → one PDF page (LibreOffice Draw), else ImageMagick when the server has it
      const src = path.join(d, 'in.' + k); fs.writeFileSync(src, buf); const of = await office();
      if (of) { try { await sh(of, ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', d, src], { timeout: 180e3 }); } catch { /* try the next */ } }
      if (!fs.existsSync(path.join(d, 'in.pdf'))) { try { await sh('convert', [src, path.join(d, 'in.pdf')], { timeout: 120e3 }); } catch { /* none */ } }
    } else { const of = await office(); if (!of) return null; const src = path.join(d, 'in.' + k); fs.writeFileSync(src, buf); await sh(of, ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', d, src], { timeout: 400e3 }); }
    const out = path.join(d, 'in.pdf'); return fs.existsSync(out) ? fs.readFileSync(out) : null;
  } catch (e) { console.error('doc→pdf', e.message); return null; } finally { fs.rmSync(d, { recursive: true, force: true }); }
}

/* ---------------- 2. PDF → text of every page (+ OCR) + a tiny picture fingerprint ---------------- */
let LANGS; async function ocrLangs() { if (LANGS !== undefined) return LANGS; try { const o = await sh('tesseract', ['--list-langs'], { timeout: 30e3 }); const has = l => new RegExp('^' + l + '$', 'm').test(o); LANGS = [has('eng') && 'eng', has('ara') && 'ara'].filter(Boolean).join('+') || null; } catch { LANGS = null; } return LANGS; }
const ocrOn = () => setting('ocr_on') !== '0';
function readPgm(buf) { // P5 binary greymap → {w,h,px}
  let i = 0, f = []; const s = buf.toString('latin1');
  while (f.length < 4) { while (/\s/.test(s[i])) i++; if (s[i] === '#') { while (s[i] !== '\n') i++; continue; } let t = ''; while (!/\s/.test(s[i])) t += s[i++]; f.push(t); }
  i++; return { w: Number(f[1]), h: Number(f[2]), px: buf.subarray(i) };
}
function dhash(pgm) { if (!pgm || pgm.w < 9 || pgm.h < 8) return null; let bits = ''; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += pgm.px[y * pgm.w + x] < pgm.px[y * pgm.w + x + 1] ? '1' : '0'; return BigInt('0b' + bits).toString(16).padStart(16, '0'); }
const hamming = (a, b) => { if (!a || !b) return 64; let x = BigInt('0x' + a) ^ BigInt('0x' + b), n = 0; while (x) { n += Number(x & 1n); x >>= 1n; } return n; };
async function pagesOf(pdfPath) {
  const info = await sh('pdfinfo', [pdfPath], { timeout: 60e3 }).catch(() => ''), n = Math.min(MAX_PAGES, Number((/Pages:\s+(\d+)/.exec(info) || [])[1] || 0)); if (!n) return null;
  const txt = await sh('pdftotext', ['-layout', '-enc', 'UTF-8', '-l', String(n), pdfPath, '-'], { timeout: 180e3 }).catch(() => ''), per = txt.split('\f');
  const d = tmpdir(), out = [];
  try {
    // fingerprints: every page drawn as a 9×8 grey picture (fast, one call)
    try { await sh('pdftoppm', ['-gray', '-scale-to-x', '9', '-scale-to-y', '8', '-l', String(n), pdfPath, path.join(d, 'h')], { timeout: 300e3 }); } catch { /* no fingerprints */ }
    const hf = fs.readdirSync(d).filter(f => /^h-\d+\.pgm$/.test(f)), hOf = k => { const f = hf.find(x => Number(/-(\d+)\./.exec(x)[1]) === k); try { return f ? dhash(readPgm(fs.readFileSync(path.join(d, f)))) : null; } catch { return null; } };
    const langs = ocrOn() ? await ocrLangs() : null;
    for (let i = 1; i <= n; i++) {
      let text = clip(per[i - 1]), ocr = 0, weak = 0;
      if (words(text).length < 6) { // a picture page (or almost no text) → OCR
        if (langs) { try { const base = path.join(d, 'o' + i); await sh('pdftoppm', ['-r', '170', '-gray', '-png', '-f', String(i), '-l', String(i), '-singlefile', pdfPath, base], { timeout: 120e3 });
          const t = await sh('tesseract', [base + '.png', 'stdout', '-l', langs, '--psm', '3'], { timeout: 180e3 }); fs.rmSync(base + '.png', { force: true }); ocr = 1; if (words(t).length > words(text).length) text = clip(t); } catch (e) { console.error('ocr', i, e.message); } }
        if ((String(text).match(/[A-Za-z\u0600-\u06FF]{3,}/g) || []).length < 5) weak = 1; // still nothing readable: a diagram, a photo or a bad scan · v2.46.14 OCR noise («|| ~ =») doesn't count as read
      }
      out.push({ n: i, text, words: words(text).length, dh: hOf(i), weak, ocr });
    }
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
  return out;
}
const clip = t => String(t || '').replace(/[ \t ]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 6000);

/* ---------------- 3. clean words (no logos / headers / page numbers), medical words weigh more ---------------- */
const AR = s => s.replace(/[ً-ْـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
const STOP = new Set(('the of and to in a is are for on with as by be or an at from that this it its was were which into can not no may than then also these those their there such other more most all any each both only same so very will been has have had do does did but if about over under between within without per via vs e g i ie etc ' +
  'في من على الى عن مع او و ثم هو هي هذا هذه ذلك التي الذي ان لا ما كل بين عند كما قد لو اي').split(' '));
const MED = /(ase|ases|itis|emia|aemia|osis|oma|pathy|ectomy|otomy|plasty|algia|uria|cyte|cytes|blast|genic|gen|ine|ide|ol|olol|pril|sartan|statin|mab|nib|cillin|mycin|azole|vir|dipine|tidine|prazole|caine|zepam|azine|ate|ose|lipid|globin|ase)$/;
function blockTerms() { return [setting('clean_terms') || '', setting('brand_name') || '', setting('academy_name') || ''].join('\n').split(/[\n,،]+/).map(s => AR(s.trim().toLowerCase())).filter(s => s.length >= 3); }
function words(t) { return AR(String(t || '').toLowerCase()).replace(/https?:\/\/\S+|www\.\S+|@\w+|t\.me\/\S+/g, ' ').replace(/[^a-z0-9ء-ي]+/g, ' ').split(' ').filter(w => w.length >= 2 && !STOP.has(w) && !/^\d{1,3}$/.test(w)); }
// lines that repeat on many pages of the same file (header, footer, the university / academy name, «slide 3 of 40») are removed before comparing
function cleanPages(pages) {
  const bt = blockTerms(), cnt = new Map(), norm = l => AR(l.toLowerCase()).replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
  for (const p of pages) for (const l of new Set(String(p.text || '').split('\n').map(norm).filter(Boolean))) cnt.set(l, (cnt.get(l) || 0) + 1);
  const many = Math.max(3, Math.ceil(pages.length * 0.4));
  return pages.map(p => { const lines = String(p.text || '').split('\n').filter(l => { const k = norm(l); if (!k) return false; if (pages.length >= 4 && cnt.get(k) >= many) return false; if (/^(slide|page|صفحه|شريحه)?\s*#(\s*(of|\/|من)\s*#)?$/.test(k)) return false; return !bt.some(t => k.includes(t) && k.length < t.length + 25); });
    return { ...p, w: words(lines.join('\n')) }; });
}
const shingles = (w, k = 3) => { const s = new Set(); if (w.length < k) { for (const x of w) s.add(x); return s; } for (let i = 0; i + k <= w.length; i++) s.add(w.slice(i, i + k).join(' ')); return s; };
function vecOf(pages) { const tf = new Map(); for (const p of pages) for (const w of p.w) tf.set(w, (tf.get(w) || 0) + (MED.test(w) && w.length > 4 ? 2 : 1)); return Object.fromEntries([...tf].sort((a, b) => b[1] - a[1]).slice(0, 300)); }

/* ---------------- 4. the queue: index one file at a time ---------------- */
// what a ref points at: f<lfile> (file from the leaders bot / CS), l<lecture>, o<last year's item>
function meta(ref) {
  const id = Number(ref.slice(1));
  if (ref[0] === 'f') { const f = one('SELECT * FROM lfiles WHERE id=?', id); return f && { kind: 'current', batch_id: f.batch_id, module_id: f.module_id, subject_id: f.subject_id, title: f.title || f.file_name, lfile_id: f.id, lecture_id: f.lecture_id || null, name: f.file_name }; }
  if (ref[0] === 'l') { const l = one('SELECT * FROM lectures WHERE id=?', id); return l && { kind: 'current', batch_id: l.batch_id, module_id: l.module_id || null, subject_id: l.subject_id || null, title: l.name, lecture_id: l.id, name: l.lec_name }; }
  if (ref[0] === 'x') { const t = one('SELECT * FROM doc_temp WHERE ref=?', ref); return t && { kind: 'temp', batch_id: t.batch_id, subject_id: t.subject_id, title: t.title, name: t.name }; }
  if (ref[0] === 'o') { try { const o = one('SELECT o.*, m.batch_id FROM old_items o LEFT JOIN modules m ON m.id=o.module_id WHERE o.id=?', id); return o && { kind: 'old', batch_id: o.batch_id, module_id: o.module_id, title: o.title, old_id: o.id, name: o.name }; } catch { return null; } }
  return null;
}
async function bufOf(ref) {
  const id = Number(ref.slice(1));
  if (ref[0] === 'f') { const f = one('SELECT * FROM lfiles WHERE id=?', id); return f ? require('./leaders').fileBuf(f) : null; } // the ORIGINAL file, not the clean copy
  if (ref[0] === 'x') { const t = one('SELECT path FROM doc_temp WHERE ref=?', ref); return t && t.path && fs.existsSync(t.path) ? fs.readFileSync(t.path) : null; }
  if (ref[0] === 'o') { try { const o = one('SELECT path FROM old_items WHERE id=?', id); return o && o.path && fs.existsSync(o.path) ? fs.readFileSync(o.path) : null; } catch { return null; } }
  if (ref[0] === 'l') { const l = one('SELECT * FROM lectures WHERE id=?', id); if (!l) return null; if (l.lec_path && fs.existsSync(l.lec_path)) return fs.readFileSync(l.lec_path); if (!l.lec_file) return null;
    try { const url = await require('./bot').getFileUrl(l.lec_file), r = url && await fetch(url, { signal: AbortSignal.timeout(300e3) }); if (r && r.ok) { const b = Buffer.from(await r.arrayBuffer()); try { const fp = require('./fileview').keep(b, '.' + ((l.lec_name || '').split('.').pop() || 'pdf').slice(0, 5)); run('UPDATE lectures SET lec_path=? WHERE id=?', fp, l.id); } catch { /* keep in memory only */ } return b; } } catch { /* telegram didn't give it */ }
    return null; }
  return null;
}
function enqueue(ref, prio = 0) { try { ensure(); const m = meta(ref); if (!m) return; run(`INSERT INTO doc_index(ref,kind,batch_id,module_id,subject_id,title,lecture_id,lfile_id,old_id,status,prio,created_at) VALUES(?,?,?,?,?,?,?,?,?,'pending',?,?)
    ON CONFLICT(ref) DO UPDATE SET batch_id=excluded.batch_id, module_id=excluded.module_id, subject_id=excluded.subject_id, title=excluded.title, lecture_id=COALESCE(excluded.lecture_id, doc_index.lecture_id), prio=MAX(doc_index.prio, excluded.prio)`, ref, m.kind, m.batch_id || null, m.module_id || null, m.subject_id || null, m.title || '', m.lecture_id || null, m.lfile_id || null, m.old_id || null, prio, Date.now()); } catch (e) { console.error('doc enqueue', e.message); } }
// every file the academy already has goes in the queue once (old ones slowly in the background)
// v2.48 the failures list shows only real ones: a deleted lecture / leader file / last year's file goes (with its pages), a video is «مش بيتقارن» (not a failure)
const VIDEO = /\.(mp4|mov|m4v|avi|mkv|webm|3gp|wmv|flv)$/i, VIDEO_ERR = 'فيديو: الفيديوهات مش بتتقارن (مش فشل)';
function tidy() { let gone = 0, vid = 0; try {
  for (const x of all("SELECT ref, title FROM doc_index WHERE status IN ('error','nofile','pending')")) { if (!/^[flo]/.test(x.ref)) continue; const m = meta(x.ref);
    if (!m) { run('DELETE FROM doc_pages WHERE ref=?', x.ref); run('DELETE FROM doc_index WHERE ref=?', x.ref); gone++; continue; }
    if (VIDEO.test(m.name || '') || VIDEO.test(x.title || '')) { run("UPDATE doc_index SET status='video', err=? WHERE ref=?", VIDEO_ERR, x.ref); vid++; } }
} catch (e) { console.error('doc tidy', e.message); } return { gone, vid }; }
function seedAll() {
  ensure(); let n = 0;
  try { for (const f of all("SELECT id, received_at FROM lfiles WHERE (file_id IS NOT NULL OR path IS NOT NULL) AND id NOT IN (SELECT lfile_id FROM doc_index WHERE lfile_id IS NOT NULL)")) { enqueue('f' + f.id, (f.received_at || 0) > Date.now() - 3 * 864e5 ? 6 : 0); n++; } } catch { /* no lfiles */ }
  for (const l of all("SELECT id, sent_at FROM lectures WHERE (lec_file IS NOT NULL OR lec_path IS NOT NULL) AND ('l'||id) NOT IN (SELECT ref FROM doc_index)")) { enqueue('l' + l.id, (l.sent_at || 0) > Date.now() - 3 * 864e5 ? 6 : 0); n++; }
  try { for (const o of all("SELECT id FROM old_items WHERE path IS NOT NULL AND ('o'||id) NOT IN (SELECT ref FROM doc_index)") /* v2.46.5 every file of last year gets its PDF copy */) { enqueue('o' + o.id); n++; } } catch { /* no old items */ }
  return n;
}
let busy = false;
// index ONE ref now (used for a new file before anything else happens to it), waits its turn in the queue
async function indexNow(ref) { ensure(); enqueue(ref, 9); for (let i = 0; i < 600 && busy; i++) await new Promise(r => setTimeout(r, 500)); busy = true; try { return await indexOne(ref); } finally { busy = false; } }
async function indexOne(ref) { const r = await indexOne0(ref); try { if (ref[0] === 'o') { const x = one('SELECT status FROM doc_index WHERE ref=?', ref); if (x && ['error', 'nofile'].includes(x.status)) await pdfFailed(ref); } } catch (e) { console.error('pdf failed note', e.message); } return r; }
// v2.46.7 last year's file that can't be turned into a PDF: the batch's supervisor is told, with «🔄 حوّل تاني»; failing again → «ارفعه PDF بإيدك»
async function pdfFailed(ref) {
  const id = Number(ref.slice(1)); require('./oldyear').ensure(); try { D.cur().exec('ALTER TABLE old_items ADD COLUMN pdf_fail INTEGER'); } catch { /* */ }
  const o = one('SELECT o.*, m.name mname, m.batch_id FROM old_items o LEFT JOIN modules m ON m.id=o.module_id WHERE o.id=?', id); if (!o || !o.path) return; const n = (o.pdf_fail || 0) + 1; run('UPDATE old_items SET pdf_fail=? WHERE id=?', n, id);
  if (n > 2) return; const b = o.batch_id ? one('SELECT code, supervisor_id FROM batches WHERE id=?', o.batch_id) : null, sup = b && b.supervisor_id ? one('SELECT tg_id FROM users WHERE id=? AND active=1', b.supervisor_id) : null;
  const to = sup && sup.tg_id ? [sup.tg_id] : all("SELECT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL").map(x => x.tg_id); const pub = process.env.PUBLIC_URL || '';
  const where = `«${o.title}»${b ? ` · دفعة ${b.code}` : ''}${o.mname ? ` · مديول ${o.mname}` : ''}`;
  for (const t of to) await require('./bot').send(t, n === 1 ? `❌ ملف السنة اللي فاتت ${where} مش راضي يتحول PDF، فمش بيتقارن بيه.` : `❌ ${where} فشل يتحول PDF تاني. ارفعه PDF بإيدك من «🧰 خدمات الطلبة ← 🗃 السنة اللي فاتت».`, { reply_markup: { inline_keyboard: n === 1 ? [[{ text: '🔄 حوّل تاني', callback_data: `oy:pdf:${id}` }]] : (pub ? [[{ text: '🗃 افتح مكانه', url: `${pub}/#auto` }]] : []) } }).catch(() => null);
}
async function indexOne0(ref) {
  const row = one('SELECT * FROM doc_index WHERE ref=?', ref); if (!row) return null; if (row.status === 'done') return row;
  run('UPDATE doc_index SET tries=tries+1 WHERE ref=?', ref);
  try {
    { const m0 = meta(ref) || {}; if (VIDEO.test(m0.name || '') || VIDEO.test(row.title || '')) { run("UPDATE doc_index SET status='video', err=? WHERE ref=?", VIDEO_ERR, ref); return one('SELECT * FROM doc_index WHERE ref=?', ref); } } // v2.48 a video is never downloaded to be compared
    const buf = await bufOf(ref); if (!buf) { run("UPDATE doc_index SET status='nofile', err='الملف مش موجود' WHERE ref=?", ref); return one('SELECT * FROM doc_index WHERE ref=?', ref); }
    const s = sha1(buf), twin = one("SELECT * FROM doc_index WHERE sha1=? AND status='done' AND ref<>? LIMIT 1", s, ref);
    if (twin) { // the same bytes were read before: copy its pages (no work)
      run('DELETE FROM doc_pages WHERE ref=?', ref); run('INSERT INTO doc_pages(ref,n,text,words,dh,weak,ocr) SELECT ?,n,text,words,dh,weak,ocr FROM doc_pages WHERE ref=?', ref, twin.ref);
      run("UPDATE doc_index SET sha1=?, pdf=?, pages=?, weak=?, ocr=?, words=?, vec=?, status='done', err=NULL, done_at=? WHERE ref=?", s, twin.pdf, twin.pages, twin.weak, twin.ocr, twin.words, twin.vec, Date.now(), ref); return one('SELECT * FROM doc_index WHERE ref=?', ref); }
    if (buf.length > 12 && buf.slice(4, 8).toString('binary') === 'ftyp') { run("UPDATE doc_index SET sha1=?, status='video', err=? WHERE ref=?", sha1(buf), VIDEO_ERR, ref); return one('SELECT * FROM doc_index WHERE ref=?', ref); }
    const m = meta(ref) || {}, pdf = await toPdf(buf, m.name || '');
    if (!pdf) { run("UPDATE doc_index SET sha1=?, status='error', err='نوع الملف مش مدعوم أو التحويل لـ PDF فشل' WHERE ref=?", s, ref); return one('SELECT * FROM doc_index WHERE ref=?', ref); }
    const pp = path.join(dir(), `a${D.aid()}-${s}.pdf`); if (!fs.existsSync(pp)) fs.writeFileSync(pp, pdf);
    const pages = await pagesOf(pp); if (!pages) { run("UPDATE doc_index SET sha1=?, pdf=?, status='error', err='مقدرتش أقرا صفحات الملف' WHERE ref=?", s, pp, ref); return one('SELECT * FROM doc_index WHERE ref=?', ref); }
    run('DELETE FROM doc_pages WHERE ref=?', ref);
    for (const p of pages) run('INSERT INTO doc_pages(ref,n,text,words,dh,weak,ocr) VALUES(?,?,?,?,?,?,?)', ref, p.n, p.text, p.words, p.dh, p.weak, p.ocr);
    const cp = cleanPages(pages);
    run("UPDATE doc_index SET sha1=?, pdf=?, pages=?, weak=?, ocr=?, words=?, vec=?, status='done', err=NULL, done_at=? WHERE ref=?", s, pp, pages.length, pages.filter(p => p.weak).length, pages.filter(p => p.ocr).length, cp.reduce((a, p) => a + p.w.length, 0), JSON.stringify(vecOf(cp)), Date.now(), ref);
    return one('SELECT * FROM doc_index WHERE ref=?', ref);
  } catch (e) { console.error('doc index', ref, e.message); run("UPDATE doc_index SET status=CASE WHEN tries>=3 THEN 'error' ELSE 'pending' END, err=? WHERE ref=?", String(e.message).slice(0, 200), ref); return null; }
}
// the background worker: a few files per minute, one at a time, never two together
let lastSeed = 0;
async function tick(budgetMs = 40e3) {
  ensure(); if (busy) return; if (Date.now() - lastSeed > 10 * 60e3) { lastSeed = Date.now(); tidy(); seedAll(); cleanTemp(); }
  try { require('./oldyear').ensure(); try { D.cur().exec('ALTER TABLE old_items ADD COLUMN pdf_fail INTEGER'); } catch { /* */ } for (const x of all("SELECT d.ref FROM doc_index d JOIN old_items o ON 'o'||o.id=d.ref WHERE d.status IN ('error','nofile') AND o.pdf_fail IS NULL AND o.path IS NOT NULL LIMIT 3")) await pdfFailed(x.ref); } catch (e) { console.error('pdf failed', e.message); } // v2.46.7 the ones that failed before too
  busy = true; const t0 = Date.now(); try { await transcriptTick(4); } catch { /* */ } // v2.43 Nerdio transcripts keep coming even while files are being read
  try { while (Date.now() - t0 < budgetMs) { const r = one("SELECT ref FROM doc_index WHERE status='pending' AND tries<3 ORDER BY prio DESC, created_at LIMIT 1"); if (!r) { await transcriptTick(3); break; } await indexOne(r.ref); } } finally { busy = false; }
}
function queue() { ensure(); const nx = nxCount(); const c = s => (one('SELECT COUNT(*) n FROM doc_index WHERE status=?', s) || {}).n || 0; return { pending: c('pending'), done: c('done'), error: c('error'), nofile: c('nofile'), video: c('video'), ocr_pages: (one('SELECT COUNT(*) n FROM doc_pages WHERE ocr=1') || {}).n || 0, nx_videos: nx.videos, nx_transcripts: nx.transcripts, busy, heavy: (() => { try { return require('./heavy').stats(); } catch { return null; } })(),
  errors: all("SELECT ref, kind, title, err, tries FROM doc_index WHERE status IN ('error','nofile') ORDER BY rowid DESC LIMIT 40").map(x => ({ ref: x.ref, what: x.ref[0] === 'o' ? 'ملف السنة اللي فاتت' : x.ref[0] === 'f' ? 'ملف من الليدرز' : x.ref[0] === 'l' ? 'ملف محاضرة' : x.kind || '', title: x.title || '', why: x.err || '' })) }; } // v2.46.24 which files failed and why

/* ---------------- 5. compare ---------------- */
const pagesFor = ref => cleanPages(all('SELECT n, text, words, dh, weak FROM doc_pages WHERE ref=? ORDER BY n', ref).map(p => ({ ...p })));
function th() { const n = (k, d, lo, hi) => { const v = Number(setting(k)); return v >= lo && v <= hi ? v : d; }; const same = n('cmp_same', 88, 50, 100); return { same, review: same /* v2.46.19+ two colors only: ≥ «same» red (don't explain), below green (explain); no band in between */, extra: n('cmp_extra', 80, 50, 100), nx: n('cmp_nx_same', 80, 50, 100) /* v2.53 a Nerdio video (by what the doctor said) is «the same» from 80% */, page: n('cmp_page', 60, 30, 95) / 100, quick_min: n('quick_min', 60, 5, 1440) }; }
// page by page: for every page of A, its best page in B (text 3-word pieces; picture fingerprint for pages without text)
function pageMatch(A, B, T) {
  const bs = B.map(p => ({ n: p.n, s: shingles(p.w), w: p.w.length, ws: new Set(p.w), dh: p.dh }));
  let tot = 0, cov = 0; const map = [], extra = [];
  for (const p of A) {
    const weight = Math.max(1, p.w.length); let best = 0, bn = null;
    if (p.w.length >= 4) { const s = shingles(p.w); for (const q of bs) { if (!q.w) continue; let hit = 0; for (const x of s) if (q.s.has(x)) hit++; let sc = hit / s.size;
        if (sc < T.page && p.w.length < 14) { let h2 = 0; const ws = new Set(p.w); for (const x of ws) if (q.ws.has(x)) h2++; sc = Math.max(sc, (h2 / ws.size) * 0.9); } // short pages: by their words
        if (sc > best) { best = sc; bn = q.n; } } }
    else if (p.dh) { for (const q of bs) { if (q.w > 6 || !q.dh) continue; const h = hamming(p.dh, q.dh); const sc = h <= 4 ? 0.95 : h <= 7 ? 0.7 : 0; if (sc > best) { best = sc; bn = q.n; } } } // a picture page: same picture?
    if (p.w.length < 4 && !p.dh) continue;
    tot += weight; if (best >= T.page) { cov += weight * Math.min(1, best + 0.15); map.push({ n: p.n, to: bn, s: Math.round(best * 100) }); } else extra.push(p.n);
  }
  return { pct: tot ? cov / tot : 0, map, extra };
}
function cosine(a, b, idf) { let d = 0, na = 0, nb = 0; for (const k in a) { const x = a[k] * (idf[k] || 1); na += x * x; if (b[k]) d += x * b[k] * (idf[k] || 1); } for (const k in b) { const y = b[k] * (idf[k] || 1); nb += y * y; } return na && nb ? d / Math.sqrt(na * nb) : 0; }
const PUB = () => (process.env.PUBLIC_URL || '').replace(/\/$/, '');
// where an item is: code · university · batch · module · subject · doctor · date + links (so the reviewer can fetch the old video)
function place(ref) {
  const id = Number(ref.slice(1)), b = bid => bid ? one('SELECT b.id, b.code, b.year, u.name uni FROM batches b LEFT JOIN universities u ON u.id=b.university_id WHERE b.id=?', bid) : null;
  const mod = mid => { try { return mid ? one('SELECT id, name, share_link FROM modules WHERE id=?', mid) : null; } catch { return mid ? one('SELECT id, name FROM modules WHERE id=?', mid) : null; } };
  const subj = sid => sid ? (one('SELECT name FROM subjects WHERE id=?', sid) || {}).name : null;
  if (ref[0] === 'l') { const l = one('SELECT l.*, u.name doctor FROM lectures l LEFT JOIN users u ON u.id=l.doctor_id WHERE l.id=?', id); if (!l) return null; const m = mod(l.module_id);
    return { ref, kind: 'lecture', title: l.name, batch: b(l.batch_id), module_id: l.module_id || null, module: m && m.name, subject: subj(l.subject_id), doctor: l.doctor, doctor_id: l.doctor_id, at: l.sent_at, video: !!l.video_at, video_at: l.video_at, cancelled: l.status === 'cancelled', inflight: !l.video_at && l.status !== 'cancelled',
      lecture_id: l.id, link: PUB() ? `${PUB()}/#lec/${l.id}` : null, nerdio: m && m.share_link || null, parts: l.parts || null }; }
  if (ref[0] === 'f') { const f = one('SELECT * FROM lfiles WHERE id=?', id); if (!f) return null; if (f.lecture_id) { const p = place('l' + f.lecture_id); if (p) return { ...p, ref, file_id: f.id }; } const m = mod(f.module_id);
    return { ref, kind: 'file', cancelled: ['cancel', 'draft'].includes(f.status) /* v2.46.20 a file closed as «اتبعتت قبل كده» is still compared (the same file sent again → 🔴) */, title: f.title || f.file_name, batch: b(f.batch_id), module_id: f.module_id || null, module: m && m.name, subject: f.subject_name || subj(f.subject_id), at: f.received_at || f.arrived_at, status: f.status, inflight: ['new', 'sup', 'doctor', 'draft'].includes(f.status), file_id: f.id, nerdio: m && m.share_link || null }; }
  if (ref[0] === 'o') { try { const o = one('SELECT o.*, m.name mname, m.batch_id FROM old_items o LEFT JOIN modules m ON m.id=o.module_id WHERE o.id=?', id); if (!o) return null; return { ref, kind: 'old', title: o.title, batch: b(o.batch_id), module_id: o.module_id || null, module: o.mname, at: o.created_at, old_id: o.id }; } catch { return null; } }
  return null;
}
// the main thing: compare one indexed file with everything else
async function compare(ref, opts = {}) {
  ensure(); let me = one('SELECT * FROM doc_index WHERE ref=?', ref);
  if (!me || me.status !== 'done') me = await indexNow(ref); if (!me || me.status !== 'done') return { ok: false, reason: me ? (me.err || me.status) : 'مش موجود', level: 'review', unread: true, current: [], old: [], nerdio: [] };
  // nothing passes uncompared: files of the same batch / module still in the queue are read first (a few, quickly)
  try { if (!opts.noCatchUp) { if (me.module_id) for (const o of all("SELECT id FROM old_items WHERE module_id=? AND kind='lecture' AND path IS NOT NULL", me.module_id)) enqueue('o' + o.id);
    // v2.43 lectures / files of the same batch that never got into the queue (e.g. a lecture sent an hour ago) are added first, the newest first
    if (me.batch_id) { const since = Date.now() - 45 * 864e5;
      for (const l of all("SELECT id FROM lectures WHERE batch_id=? AND (lec_file IS NOT NULL OR lec_path IS NOT NULL) AND COALESCE(sent_at,0)>? AND ('l'||id) NOT IN (SELECT ref FROM doc_index)", me.batch_id, since)) enqueue('l' + l.id, 7);
      // v2.44 every lecture of the same module (any date, explained ones first) and every file of it: an explained lecture with another name is never missed
      if (me.module_id) { for (const l of all("SELECT id FROM lectures WHERE module_id=? AND (lec_file IS NOT NULL OR lec_path IS NOT NULL) AND ('l'||id) NOT IN (SELECT ref FROM doc_index) ORDER BY (video_at IS NOT NULL) DESC LIMIT 60", me.module_id)) enqueue('l' + l.id, 8);
        try { for (const f of all("SELECT id FROM lfiles WHERE module_id=? AND (file_id IS NOT NULL OR path IS NOT NULL) AND ('f'||id) NOT IN (SELECT ref FROM doc_index) LIMIT 60", me.module_id)) enqueue('f' + f.id, 8); } catch { /* */ } }
      try { for (const f of all("SELECT id FROM lfiles WHERE batch_id=? AND (file_id IS NOT NULL OR path IS NOT NULL) AND COALESCE(received_at,arrived_at,0)>? AND ('f'||id) NOT IN (SELECT ref FROM doc_index)", me.batch_id, since)) enqueue('f' + f.id, 7); } catch { /* */ } }
    // and read now: it waits for the background (one file at a time) instead of skipping, so nothing of this batch is missed
    for (const p of all("SELECT ref FROM doc_index WHERE status='pending' AND tries<3 AND ref<>? AND (batch_id=? OR module_id=?) ORDER BY prio DESC, created_at DESC LIMIT 40", ref, me.batch_id || -1, me.module_id || -1)) { for (let i = 0; i < 240 && busy; i++) await new Promise(r => setTimeout(r, 500)); if (busy) break; busy = true; try { await indexOne(p.ref); } finally { busy = false; } } } } catch (e) { console.error('catch up', e.message); }
  const T = th(), mine = pagesFor(ref), myVec = JSON.parse(me.vec || '{}'), LD = require('./leaders');
  // the same file's own chain is not «another file» (the lfile and the lecture made from it, parts of the same lecture)
  const own = new Set([ref]); const mm = meta(ref) || {};
  if (ref[0] === 'f' && mm.lecture_id) own.add('l' + mm.lecture_id);
  if (ref[0] === 'l') { try { for (const f of all('SELECT id FROM lfiles WHERE lecture_id=?', Number(ref.slice(1)))) own.add('f' + f.id); } catch { /* */ } }
  for (const x of opts.exclude || []) own.add(x);
  const others = all("SELECT ref, sha1, kind, batch_id, module_id, subject_id, title, vec, pages, weak, lecture_id, lfile_id FROM doc_index WHERE status='done' AND kind<>'temp'").filter(x => !own.has(x.ref));
  // an lfile that became a lecture: keep only the lecture (one item, not two)
  const lecs = new Set(others.filter(x => x.ref[0] === 'l').map(x => x.lecture_id)); const pool = others.filter(x => !(x.ref[0] === 'f' && x.lecture_id && lecs.has(x.lecture_id)));
  const df = {}; for (const x of pool) { const v = JSON.parse(x.vec || '{}'); x.v = v; for (const k in v) df[k] = (df[k] || 0) + 1; }
  const N = pool.length + 1, idf = {}; for (const k in myVec) idf[k] = Math.log(N / (1 + (df[k] || 0))) + 1;
  for (const x of pool) { x.topic = cosine(myVec, x.v, idf); x.name = LD.similarity(me.title || '', x.title || ''); }
  const cands = pool.filter(x => x.sha1 === me.sha1 || x.topic >= 0.2 || x.name >= 0.55).sort((a, b) => (b.sha1 === me.sha1) - (a.sha1 === me.sha1) || b.topic - a.topic).slice(0, 30);
  const out = [];
  for (const x of cands) {
    let r; if (x.sha1 === me.sha1) r = { pct: 1, map: mine.map(p => ({ n: p.n, to: p.n, s: 100 })), extra: [], back: 1 };
    else { const theirs = pagesFor(x.ref), a = pageMatch(mine, theirs, T), b = pageMatch(theirs, mine, T); r = { ...a, back: b.pct }; }
    const pct = Math.round(r.pct * 100), back = Math.round(r.back * 100); if (pct < 30 && back < 30 && x.name < 0.7) continue;
    const pl = place(x.ref); if (!pl || pl.cancelled) continue;
    const learned = one('SELECT verdict FROM cmp_links WHERE (a=? AND b=?) OR (a=? AND b=?)', me.sha1 || ref, x.sha1 || x.ref, x.sha1 || x.ref, me.sha1 || ref);
    out.push({ ...pl, same_file: x.sha1 === me.sha1, content: pct, back, topic: Math.round(x.topic * 100), name: Math.round(x.name * 100), extra: pct >= T.extra && pct < 100 ? r.extra : [], map: r.map.slice(0, 300), section: x.kind === 'old' ? 'old' : 'current', scope: x.batch_id && me.batch_id && x.batch_id === me.batch_id ? 'same' : 'other', learned: learned ? learned.verdict : null });
  }
  const here = x => (x.section === 'current') + (x.scope === 'same') + (mm.module_id && x.module_id === mm.module_id ? 1 : 0); // equal content: this module / this batch / this year first
  out.sort((a, b) => b.content - a.content || here(b) - here(a) || b.back - a.back || b.name - a.name);
  // 🎬 Nerdio: the videos — by the transcript of what the doctor SAID when Nerdio has it (the medical terms of the file found in the talk), else by name + date
  let nerdio = []; if (setting('cmp_nerdio') !== '0' && mm.module_id && require('./nxcmp').hasAny(mm.module_id)) { try { nerdio = await nerdioMatch({ ...me, module_id: mm.module_id }, mine, opts); } catch (e) { console.error('nerdio match', e.message); } } /* v2.53 with the videos of the module's «مقارنة فيديوهات نيرديو» links only (the module's own course first) */ // v2.46.20 the owner: no comparing with Nerdio videos (files of last year + this year + lectures only)
  const best = out.find(x => x.learned !== 'different') || null, learnedSame = out.find(x => x.learned === 'same');
  const weakShare = me.pages ? me.weak / me.pages : 0, unread = !me.words || weakShare > 0.3; // pictures that couldn't be read (diagrams, bad scans) on many pages → a person looks
  let level = !best ? 'new' : best.content >= T.same || best.same_file ? 'same' : best.content >= T.review ? 'review' : 'new';
  // v2.43 ≥ «same» closes only when it's already IN THIS MODULE (this year, this batch); anywhere else (another batch / module / last year / an old Nerdio video) → not explained again, moved here by the supervisor
  const inHere = x => x && x.section === 'current' && mm.module_id && x.module_id === mm.module_id && x.scope === 'same';
  let where = null;
  if (level === 'same' && !inHere(best)) { level = 'move'; where = { ref: best.ref, kind: best.kind }; }
  if (learnedSame && !['same', 'move'].includes(level) && learnedSame.content >= T.review) { if (inHere(learnedSame)) level = 'same'; else { level = 'move'; where = { ref: learnedSame.ref, kind: learnedSame.kind }; } } // the supervisor said before: these two are the same
  if (level === 'new' && unread) level = 'review';
  const nxTop = nerdio.find(v => v.content != null && v.content >= Math.min(T.review, T.nx)); if (level === 'new' && nxTop) level = 'review';
  // a Nerdio video of THIS module that says the same (≥ «same» by its transcript): already there → closed (shown again if it was hidden); in another module → moved
  const nxSame = nerdio.find(v => v.content != null && v.content >= T.nx);
  if (nxSame && ['new', 'review', 'move'].includes(level)) { const here = mm.module_id && nxSame.module_id === mm.module_id; if (here) { level = 'same'; where = { nerdio: nxSame.content_id, hidden: nxSame.hidden }; } else if (level !== 'move') { level = 'move'; where = { nerdio: nxSame.content_id, module_id: nxSame.module_id }; } } // a Nerdio video talks about the same things: a person looks (never automatic from a transcript)
  // the subject picked vs what the content looks like
  let subjWarn = null; try { if (mm.subject_id) { const near = out.filter(x => x.content >= 50 || x.topic >= 55).slice(0, 5).map(x => x.subject).filter(Boolean); const want = (one('SELECT name FROM subjects WHERE id=?', mm.subject_id) || {}).name;
    if (near.length >= 2 && want && !near.some(s => s.toLowerCase() === want.toLowerCase())) { const top = near.sort((a, b) => near.filter(x => x === b).length - near.filter(x => x === a).length)[0]; subjWarn = { picked: want, looks: top, pct: Math.round((out.find(x => x.subject === top) || {}).topic || 0) }; } } } catch { /* */ }
  const res = { ok: true, ref, title: me.title, pages: me.pages, weak: me.weak, ocr: me.ocr, unread, level, best: best ? { ref: best.ref, content: best.content, back: best.back, title: best.title } : null, where, nx_same: nxSame ? { title: nxSame.title, content: nxSame.content, content_id: nxSame.content_id, module: nxSame.module, module_id: nxSame.module_id, hidden: nxSame.hidden } : null, nx_top: nxTop ? { title: nxTop.title, content: nxTop.content } : null, th: T,
    current: out.filter(x => x.section === 'current').slice(0, 12), old: out.filter(x => x.section === 'old').slice(0, 8), nerdio, subjWarn, at: Date.now() };
  run('INSERT INTO cmp_results(ref,data,at) VALUES(?,?,?) ON CONFLICT(ref) DO UPDATE SET data=excluded.data, at=excluded.at', ref, JSON.stringify(res), Date.now());
  return res;
}
const result = ref => { ensure(); const r = one('SELECT data FROM cmp_results WHERE ref=?', ref); try { return r ? JSON.parse(r.data) : null; } catch { return null; } };
// one line per match, for the bot and the dashboard
function line(x) { const b = x.batch || {}; return `«${x.title}» · ${[b.code, b.uni, b.year ? `دفعة ${b.year}` : null, x.module].filter(Boolean).join(' · ')}${x.doctor ? ` · ${x.doctor}` : ''}${x.at ? ` · ${new Date(x.at + 3 * 3600e3).toISOString().slice(0, 10)}` : ''}\n   محتوى ${x.content}%${x.back !== x.content ? ` (والعكس ${x.back}%)` : ''} · اسم ${x.name}%${x.same_file ? ' · نفس الملف بالظبط' : ''}${x.inflight ? (x.kind === 'file' ? ' · 📥 ملف لسه في الدورة' : ' · ⏳ لسه عند الدكتور') : x.video ? ' · ✅ اتشرحت' : ''}${x.link ? `\n   ${x.link}` : ''}${x.nerdio ? `\n   🎬 ${x.nerdio}` : ''}`; }
function summaryText(r) {
  if (!r || !r.ok) return '⚠️ الملف ماتقريش، محتاج مراجعة بالعين.';
  const sec = (t, xs) => xs.length ? `${t}\n${xs.slice(0, 4).map(x => '• ' + line(x)).join('\n')}` : '';
  const cur = r.current.filter(x => x.content >= r.th.review - 20 || x.name >= 80), same = cur.filter(x => x.scope === 'same'), oth = cur.filter(x => x.scope === 'other');
  return [sec('📂 الملفات الحالية · 🟢 نفس الدفعة:', same), sec('📂 الملفات الحالية · 🔵 باقي الدفعات:', oth), sec('🗃 ملفات السنة اللي فاتت:', r.old.filter(x => x.content >= 40)),
    r.nerdio.length ? `🎬 فيديوهات نيرديو:\n${r.nerdio.slice(0, 4).map(v => `• «${v.title}»${v.module ? ' · ' + v.module : ''}${v.at ? ' · اترفع ' + new Date(v.at).toISOString().slice(0, 10) : ''} · ${v.content != null ? `محتوى الكلام ${v.content}% · ` : ''}اسم ${v.name}%${v.content == null ? ' (بالاسم بس)' : ''}${v.link ? '\n   ' + v.link : ''}`).join('\n')}` : '',
    r.unread ? `⚠️ ${r.weak} من ${r.pages} صفحة ماتقريتش كويس (صور/رسومات)، راجعها بالعين.` : '', r.subjWarn ? `⚠️ اخترت مادة «${r.subjWarn.picked}» بس المحتوى شبه «${r.subjWarn.looks}».` : ''].filter(Boolean).join('\n\n') || 'مفيش أي ملف شبهه.';
}

// the medical terms of a file (English words, rarer first) — what a doctor would say out loud while explaining it
function terms(pages, n = 80) { const tf = new Map(); for (const p of pages) for (const w of p.w) if (/^[a-z][a-z0-9-]{3,}$/.test(w)) tf.set(w, (tf.get(w) || 0) + 1); return [...tf].sort((a, b) => (MED.test(b[0]) - MED.test(a[0])) || b[1] - a[1]).slice(0, n).map(x => x[0]); }
// Nerdio makes a transcript for every video: what the doctor SAID. Kept once per video as its words (unique) for content matching
function nxTable() { D.cur().exec('CREATE TABLE IF NOT EXISTS nx_transcripts(content_id TEXT PRIMARY KEY, text TEXT, at INTEGER)'); try { D.cur().exec('ALTER TABLE nx_transcripts ADD COLUMN words TEXT'); } catch { /* there */ } }
async function transcriptOf(cid, fetchIt = true) {
  nxTable(); const c = one('SELECT words, at FROM nx_transcripts WHERE content_id=?', cid);
  if (c && (c.words || Date.now() - c.at < 3 * 864e5)) return c.words || ''; if (!fetchIt) return null;
  let w = ''; try { const NX = require('./nerdiomcp'); if (NX.connected()) { const b = await NX.read('get:contents/[id]/transcript', { id: cid }); const t = ((b && b.words) || []).map(x => x.text).join(' '); w = [...new Set(words(t))].join(' ').slice(0, 300000); } } catch { w = ''; }
  run('INSERT INTO nx_transcripts(content_id,text,words,at) VALUES(?,NULL,?,?) ON CONFLICT(content_id) DO UPDATE SET words=excluded.words, at=excluded.at', cid, w, Date.now()); return w;
}
// background: a few transcripts per minute until every Nerdio video has its words here
async function transcriptTick(n = 3) { try { nxTable(); const NX = require('./nerdiomcp'); if (!NX.connected()) return 0; let xs = all("SELECT c.content_id FROM nx_contents c LEFT JOIN nx_transcripts t ON t.content_id=c.content_id WHERE c.kind='VIDEO' AND (t.content_id IS NULL OR (t.words='' AND t.at<?)) LIMIT ?", Date.now() - 3 * 864e5, n);
  if (xs.length < n) { try { require('./nxcmp').ensure(); xs = xs.concat(all("SELECT c.content_id FROM nx_cmp_contents c LEFT JOIN nx_transcripts t ON t.content_id=c.content_id WHERE c.kind='VIDEO' AND (t.content_id IS NULL OR (t.words='' AND t.at<?)) LIMIT ?", Date.now() - 3 * 864e5, n - xs.length)); } catch { /* */ } } // v2.53 the added Nerdio modules' videos too
  for (const x of xs) await transcriptOf(x.content_id); return xs.length; } catch { return 0; } }
const nxCount = () => { try { nxTable(); return { videos: (one("SELECT COUNT(*) n FROM nx_contents WHERE kind='VIDEO'") || {}).n || 0, transcripts: (one("SELECT COUNT(*) n FROM nx_transcripts WHERE words<>''") || {}).n || 0 }; } catch { return { videos: 0, transcripts: 0 }; } };
async function nerdioMatch(me, mine, opts = {}) {
  const LD = require('./leaders'), items = [], mrow = me.module_id ? one('SELECT share_link FROM modules WHERE id=?', me.module_id) : null; // v2.53 the videos of the module's links only (its own course + the added Nerdio modules)
  for (const v of require('./nxcmp').videosFor(me.module_id)) items.push({ ...v, mname: v.course_title || '', share: v.own ? (mrow && mrow.share_link) || null : null, scope: v.own ? 'same' : 'other' });
  if (!items.length) return [];
  const T = terms(mine), ranked = LD.rank(me.title || '', items, v => v.title, 0).sort((a, b) => (b.scope === 'same') - (a.scope === 'same') || b.score - a.score), out = [];
  // by content: every video whose transcript is here (all of them once the background caught up) + the closest names fetched now
  const named = new Set(ranked.filter(v => v.score >= 0.35).slice(0, opts.maxTranscripts || 8).map(v => v.content_id));
  for (const v of ranked) {
    let content = null; if (T.length >= 8) { const w = await transcriptOf(v.content_id, named.has(v.content_id)); if (w) { const set = new Set(w.split(' ')); content = Math.round((T.filter(t => set.has(t)).length / T.length) * 100); } }
    if (content == null && !named.has(v.content_id)) continue;
    out.push({ title: v.title, at: v.created ? Date.parse(v.created) : null, module: v.mname, module_id: v.module_id, course_id: v.course_id || null, own: !!v.own, section: v.section || null, section_id: v.section_id || null, hidden: !!v.hidden, link: v.share, name: Math.round(v.score * 100), content, by_name: content == null, scope: v.scope, content_id: v.content_id });
  }
  return out.filter(v => v.name >= 50 || (v.content || 0) >= 60).sort((a, b) => (b.content || 0) - (a.content || 0) || b.name - a.name).slice(0, 8);
}

/* ---------------- 6. the pages of a file that are NOT in the old one → a new PDF (the doctor explains only those) ---------------- */
async function extractPages(ref, pages) {
  ensure(); const me = one('SELECT pdf FROM doc_index WHERE ref=?', ref); if (!me || !me.pdf || !fs.existsSync(me.pdf)) return null; const ps = [...new Set(pages.map(Number).filter(Boolean))].sort((a, b) => a - b); if (!ps.length) return null;
  const d = tmpdir();
  try { await sh('pdfseparate', ['-f', String(ps[0]), '-l', String(ps[ps.length - 1]), me.pdf, path.join(d, 'p-%d.pdf')], { timeout: 300e3 });
    const files = ps.map(n => path.join(d, `p-${n}.pdf`)).filter(f => fs.existsSync(f)); if (!files.length) return null; if (files.length === 1) return fs.readFileSync(files[0]);
    await sh('pdfunite', [...files, path.join(d, 'out.pdf')], { timeout: 300e3 }); return fs.readFileSync(path.join(d, 'out.pdf')); }
  catch (e) { console.error('extract pages', e.message); return null; } finally { fs.rmSync(d, { recursive: true, force: true }); }
}
const pdfOf = ref => { ensure(); const r = one('SELECT pdf FROM doc_index WHERE ref=?', ref); return r && r.pdf && fs.existsSync(r.pdf) ? r.pdf : null; };

// a file chosen in the dashboard before the lecture is sent (the manual way): compared the same way, nothing is saved as a lecture
async function checkUpload(file, m = {}) {
  ensure(); if (!file || !file.buf || !file.buf.length) return null; const ref = 'x' + sha1(file.buf).slice(0, 20), fp = path.join(dir(), `tmp-${D.aid()}-${ref}`);
  if (!fs.existsSync(fp)) fs.writeFileSync(fp, file.buf);
  run('INSERT INTO doc_temp(ref,path,name,batch_id,subject_id,title,at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(ref) DO UPDATE SET batch_id=excluded.batch_id, subject_id=excluded.subject_id, title=excluded.title, at=excluded.at', ref, fp, file.name || 'file', m.batch_id || null, m.subject_id || null, m.title || file.name || '', Date.now());
  run("INSERT INTO doc_index(ref,kind,batch_id,subject_id,title,status,prio,created_at) VALUES(?,'temp',?,?,?,'pending',9,?) ON CONFLICT(ref) DO UPDATE SET batch_id=excluded.batch_id, subject_id=excluded.subject_id, title=excluded.title", ref, m.batch_id || null, m.subject_id || null, m.title || '', Date.now());
  const r = await compare(ref); return { ...r, text: summaryText(r) };
}
function cleanTemp() { try { ensure(); for (const t of all('SELECT ref, path FROM doc_temp WHERE at<?', Date.now() - 2 * 864e5)) { try { fs.unlinkSync(t.path); } catch { /* */ } run('DELETE FROM doc_temp WHERE ref=?', t.ref); run('DELETE FROM doc_pages WHERE ref=?', t.ref); run('DELETE FROM doc_index WHERE ref=?', t.ref); run('DELETE FROM cmp_results WHERE ref=?', t.ref); } } catch (e) { console.error('doc temp', e.message); } }

/* ---------------- 7. learning + accuracy ---------------- */
// the reviewer's decision: kept, and the pair is remembered (the next file like these is known by itself)
function decide(ref, other, decision, by, extra = {}) {
  ensure(); const r = result(ref), x = r && [...r.current, ...r.old].find(m => m.ref === other), sugg = r ? r.level : null;
  run('INSERT INTO cmp_decisions(ref,other,pct,suggested,decision,step,by_id,at) VALUES(?,?,?,?,?,?,?,?)', ref, other || null, x ? x.content : null, sugg, decision, extra.step || 'compare', by || null, Date.now());
  if (other) { const a = (one('SELECT sha1 FROM doc_index WHERE ref=?', ref) || {}).sha1 || ref, b = (one('SELECT sha1 FROM doc_index WHERE ref=?', other) || {}).sha1 || other;
    run('INSERT INTO cmp_links(a,b,verdict,by_id,at) VALUES(?,?,?,?,?) ON CONFLICT(a,b) DO UPDATE SET verdict=excluded.verdict, by_id=excluded.by_id, at=excluded.at', a, b, decision === 'same' ? 'same' : decision === 'full' || decision === 'new' ? 'different' : 'partial', by || null, Date.now()); }
}
// how often the suggestion matched what people decided (per step, last N days) → when it's high the step can go automatic
function accuracy(days = 30) {
  ensure(); const since = Date.now() - days * 864e5, rows = all('SELECT step, suggested, decision FROM cmp_decisions WHERE at>=?', since), by = {};
  const agree = (s, d) => (s === 'same' && d === 'same') || (s === 'new' && (d === 'full' || d === 'new')) || (s === 'review' && d !== null) || s === d;
  for (const r of rows) { const k = r.step || 'compare'; if (k === 'compare-auto' || (k === 'compare' && r.suggested === 'review')) continue; by[k] = by[k] || { n: 0, ok: 0 }; by[k].n++; if (agree(r.suggested, r.decision)) by[k].ok++; } // automatic closes and «a person decides» cases don't measure anything
  for (const k in by) by[k].pct = by[k].n ? Math.round((by[k].ok / by[k].n) * 100) : null; return by;
}
// content search (the lectures page search box): words found in the stored page texts
function searchContent(q, limit = 40) {
  ensure(); const ws = words(q).filter(w => w.length >= 3).slice(0, 6); if (!ws.length) return [];
  const rows = all(`SELECT ref, n, text FROM doc_pages WHERE ${ws.map(() => 'lower(text) LIKE ?').join(' AND ')} LIMIT 400`, ...ws.map(w => `%${w}%`)), by = new Map();
  for (const r of rows) { if (!by.has(r.ref)) by.set(r.ref, { ref: r.ref, pages: [] }); by.get(r.ref).pages.push(r.n); }
  return [...by.values()].slice(0, limit).map(x => ({ ...x, lecture_id: x.ref[0] === 'l' ? Number(x.ref.slice(1)) : (one('SELECT lecture_id FROM doc_index WHERE ref=?', x.ref) || {}).lecture_id || null }));
}

module.exports = { tidy, ocrLangs, transcriptTick, transcriptOf, checkUpload, cleanTemp, ensure, toPdf, pagesOf, enqueue, seedAll, indexNow, indexOne, tick, queue, compare, result, summaryText, line, place, extractPages, pdfOf, decide, accuracy, searchContent, th, words, cleanPages, shingles, pageMatch, dhash, hamming, kindOf };
