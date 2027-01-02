'use strict';
// v2.40 «📚 موديولات السنة اللي فاتت» + lectures that exist only on Nerdio.
//  • last year's module: upload its files, or pull them from last year's Nerdio course (link). Each lecture of this year is compared
//    with last year's: the same file → no new explanation (reuse), changed → exactly what changed, new → normal work.
//  • last year's question files → formatted like «التجميعات» → into the question bank of the module.
//  • every linked module's Nerdio course is read (every 6 hours): lectures that are on Nerdio but not on the platform are known
//    to «حالة المحاضرة», the comparison and the CS bot.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), { execFile } = require('node:child_process');
const D = require('./db');
const { one, all, run, setting } = D;
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const sh = (cmd, args) => new Promise((ok, no) => require('./heavy').exec(cmd, args, { maxBuffer: 200 * 1024 * 1024, timeout: 180e3 }, (e, out) => (e ? no(e) : ok(out))));
const cleanT = s => require('./clean').cleanTitle(String(s || ''));

let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid();
  D.cur().exec(`CREATE TABLE IF NOT EXISTS old_items(id INTEGER PRIMARY KEY, module_id INTEGER NOT NULL, src TEXT NOT NULL, title TEXT NOT NULL, subject TEXT, kind TEXT, path TEXT, name TEXT, mime TEXT, sha1 TEXT, text TEXT, url TEXT, content_id TEXT, set_id INTEGER, banked INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, created_by INTEGER);
    CREATE INDEX IF NOT EXISTS old_items_m ON old_items(module_id);
    CREATE TABLE IF NOT EXISTS old_cmp(id INTEGER PRIMARY KEY, module_id INTEGER, ref TEXT NOT NULL UNIQUE, old_id INTEGER, verdict TEXT, score REAL, diff TEXT, at INTEGER);
    CREATE TABLE IF NOT EXISTS nx_contents(content_id TEXT PRIMARY KEY, module_id INTEGER NOT NULL, title TEXT, kind TEXT, section TEXT, url TEXT, created TEXT, seen_at INTEGER);
    CREATE INDEX IF NOT EXISTS nx_contents_m ON nx_contents(module_id);`);
  for (const c of ['hidden INTEGER NOT NULL DEFAULT 0', 'section_id TEXT']) { try { D.cur().exec('ALTER TABLE nx_contents ADD COLUMN ' + c); } catch { /* there */ } }
}
const dir = () => { const d = path.join(D.DATA_DIR, 'oldyear'); fs.mkdirSync(d, { recursive: true }); return d; };
const isQ = s => /(\bmcqs?\b|\bquestions?\b|\bquiz(zes)?\b|\bexams?\b|\bpast\s*papers?\b|\bcollections?\b|تجميع|اسئل|أسئل|امتحان|بنك)/i.test(String(s || '').replace(/[_\-.]+/g, ' ')); // v2.46.5 whole words: «examine / examination» is a lecture, not an exam
const isQOld = s => /(mcq|question|quiz|exam|past|collection|تجميع|اسئل|أسئل|امتحان|بنك)/i.test(String(s || ''));
// v2.46.5 files that the old rule called «questions» only because of «examine / past…» are lectures again (compared with this year's files, opened as pages)
async function fixKinds() { ensure(); if (setting('v2465_oykind')) return 0; D.set ? D.set('v2465_oykind', '1') : run("INSERT INTO settings(key,value) VALUES('v2465_oykind','1') ON CONFLICT(key) DO UPDATE SET value='1'"); let n = 0;
  for (const o of all("SELECT * FROM old_items WHERE kind='questions' AND src='upload' AND path IS NOT NULL")) { const nm = o.name || o.title; if (!isQOld(nm) || isQ(nm)) continue;
    let text = null; try { text = (await textOf(fs.readFileSync(o.path), o.name || o.title)).slice(0, 200000); } catch { /* */ }
    run("UPDATE old_items SET kind='lecture', text=COALESCE(?, text) WHERE id=?", text, o.id); try { require('./docindex').enqueue('o' + o.id); } catch { /* */ } n++; }
  return n; }
function setKind(id, kind) { ensure(); const o = one('SELECT * FROM old_items WHERE id=?', id); if (!o) throw err('مش موجود', 404); if (!['lecture', 'questions'].includes(kind)) throw err('اختار النوع');
  run('UPDATE old_items SET kind=? WHERE id=?', kind, id); if (kind === 'lecture' && !o.text && o.path) textOf(fs.readFileSync(o.path), o.name || o.title).then(t => run('UPDATE old_items SET text=? WHERE id=?', String(t || '').slice(0, 200000), id)).catch(() => null);
  if (o.path) try { require('./docindex').enqueue('o' + id); } catch { /* */ } return { ok: true }; }
// v2.46.5 every file of last year has a PDF copy (pages open, compared like a PDF); a failed one is converted again
function toPdfAgain(id) { ensure(); const o = one('SELECT * FROM old_items WHERE id=?', id); if (!o || !o.path) throw err('الملف مش موجود', 404); const X = require('./docindex'); X.enqueue('o' + id, 5); run("UPDATE doc_index SET status='pending', tries=0 WHERE ref=?", 'o' + id); return { ok: true }; }
async function textOf(buf, name) {
  const head = buf.slice(0, 4).toString('binary');
  if (head === '%PDF') { const f = path.join(require('node:os').tmpdir(), `oy-${crypto.randomBytes(5).toString('hex')}.pdf`); fs.writeFileSync(f, buf); try { return await sh('pdftotext', ['-layout', '-enc', 'UTF-8', f, '-']); } catch { return ''; } finally { try { fs.unlinkSync(f); } catch { /* */ } } }
  if (head.startsWith('PK')) return require('./autocoord').docText(buf) || '';
  return '';
}
const normLines = t => String(t || '').split(/\n+/).map(l => l.replace(/\s+/g, ' ').trim().toLowerCase()).filter(l => l.length > 2 && !/^\d+$/.test(l));
function textSim(a, b) { const A = new Set(normLines(a)), B = new Set(normLines(b)); if (!A.size || !B.size) return 0; let n = 0; for (const x of A) if (B.has(x)) n++; return (2 * n) / (A.size + B.size); }
function diffLines(oldT, newT) { const A = new Set(normLines(oldT)), B = new Set(normLines(newT)), raw = s => String(s).replace(/\s+/g, ' ').trim();
  const added = String(newT || '').split(/\n+/).map(raw).filter(l => l.length > 2 && !A.has(l.toLowerCase())), removed = String(oldT || '').split(/\n+/).map(raw).filter(l => l.length > 2 && !B.has(l.toLowerCase()));
  return { added: [...new Set(added)].slice(0, 40), removed: [...new Set(removed)].slice(0, 40) }; }

/* ---------- last year's files ---------- */
async function addFile(u, mid, file, kind) {
  ensure(); const m = one('SELECT * FROM modules WHERE id=?', mid); if (!m) throw err('المديول مش موجود', 404);
  const sha1 = crypto.createHash('sha1').update(file.buf).digest('hex'); if (one('SELECT 1 FROM old_items WHERE module_id=? AND sha1=?', mid, sha1)) return { dup: true };
  const fp = path.join(dir(), `a${D.aid()}-m${mid}-${Date.now()}-${String(file.name || 'f').replace(/[^\w.\-]+/g, '_').slice(-50)}`); fs.writeFileSync(fp, file.buf);
  const k = kind || (isQ(file.name) ? 'questions' : 'lecture'), text = k === 'lecture' ? (await textOf(file.buf, file.name)).slice(0, 200000) : null;
  const id = Number(run('INSERT INTO old_items(module_id,src,title,kind,path,name,mime,sha1,text,created_at,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)', mid, 'upload', cleanT(String(file.name || '').replace(/\.[a-z0-9]{2,5}$/i, '')), k, fp, file.name, file.mime || null, sha1, text, Date.now(), u ? u.id : null).lastInsertRowid);
  if (k === 'questions') toBank(id).catch(e => console.error('old q', e.message));
  return { id, kind: k };
}
// last year's Nerdio course → its lectures (titles, subject = the section) and their PDFs (videos are only listed)
async function pullNerdio(u, mid, link) {
  ensure(); const NX = require('./nerdiomcp'); if (!NX.connected()) throw err('نيرديو مش مربوط للأكاديمية دي');
  const list = await NX.courses(), c0 = NX.courseFromLink(link, list); if (!c0) throw err('مش لاقي الكورس ده على حساب نيرديو بتاع الأكاديمية. ابعت لينك مشاركة الكورس');
  const c = await NX.course(c0.id), secs = c.sections || []; let added = 0, pdfs = 0;
  for (const s of secs) for (const x of s.content || []) {
    if (one('SELECT 1 FROM old_items WHERE module_id=? AND content_id=?', mid, x.id)) continue;
    const subject = s.parentSectionId ? NX.cleanName(s.title) : null, kind = x.type === 'PDF' ? (isQ(x.title) ? 'questions' : 'lecture') : x.type === 'VIDEO' ? 'video' : 'other';
    const id = Number(run('INSERT INTO old_items(module_id,src,title,subject,kind,url,content_id,created_at,created_by) VALUES(?,?,?,?,?,?,?,?,?)', mid, 'nerdio', cleanT(x.title), subject, kind, x.url || null, x.id, Date.now(), u ? u.id : null).lastInsertRowid); added++;
    if (x.type === 'PDF' && x.url) { try { const r = await fetch(x.url, { signal: AbortSignal.timeout(120e3) }); if (r.ok) { const buf = Buffer.from(await r.arrayBuffer()), fp = path.join(dir(), `a${D.aid()}-m${mid}-nx-${id}.pdf`); fs.writeFileSync(fp, buf);
      run('UPDATE old_items SET path=?, name=?, mime=?, sha1=?, text=? WHERE id=?', fp, x.title + '.pdf', 'application/pdf', crypto.createHash('sha1').update(buf).digest('hex'), kind === 'lecture' ? (await textOf(buf)).slice(0, 200000) : null, id); pdfs++;
      if (kind === 'questions') toBank(id).catch(e => console.error('old q', e.message)); } } catch { /* the file stays listed */ } }
  }
  run("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", `oy_course_${mid}`, c0.id);
  return { added, pdfs, course: c0.title };
}
// a questions file → formatted like «التجميعات» (two independent answer checks, stars on doubtful ones) → question bank when ready
async function toBank(id) {
  const it = one('SELECT * FROM old_items WHERE id=?', id); if (!it || !it.path || it.set_id) return; const m = one('SELECT * FROM modules WHERE id=?', it.module_id); if (!m) return;
  if (!require('./claude').enabled()) return;
  const s = require('./collections').create(null, m.batch_id, m.id, `أسئلة السنة اللي فاتت: ${it.title}`, { buf: fs.readFileSync(it.path), name: it.name || 'q.pdf', mime: it.mime || 'application/pdf' });
  run('UPDATE old_items SET set_id=? WHERE id=?', s.id, id);
}
function bankReady() { // formatted sets → qbank (only answered, non-starred questions)
  ensure(); const G = require('./guide'); G.ensure(); let n = 0;
  for (const it of all('SELECT o.*, s.status sst FROM old_items o JOIN coll_sets s ON s.id=o.set_id WHERE o.banked=0 AND s.status IN (\'ready\',\'review\',\'published\')')) {
    const m = one('SELECT * FROM modules WHERE id=?', it.module_id); if (!m) continue; run('DELETE FROM qbank WHERE guide_id IS NULL AND lecture_id IS NULL AND module_id=? AND data LIKE ?', m.id, `%"old_item":${it.id}%`);
    for (const q of all('SELECT * FROM coll_items WHERE set_id=? AND star=0 AND answer IS NOT NULL', it.set_id)) { const opts = JSON.parse(q.options || '[]'); if (opts.length < 2 || !/^[A-H]$/.test(q.answer)) continue;
      const sid = require('./subjmerge').canon((one('SELECT id FROM subjects WHERE lower(name)=lower(?)', q.subject || '') || {}).id) || null;
      run("INSERT INTO qbank(guide_id,lecture_id,batch_id,module_id,subject_id,kind,data,at) VALUES(NULL,?,?,?,?,'mcq',?,?)", q.lecture_id || null, m.batch_id, m.id, sid, JSON.stringify({ q: q.q, options: opts, answer: q.answer, why: '', old: true, old_item: it.id, subject_name: q.subject }), Date.now()); n++; }
    run('UPDATE old_items SET banked=1 WHERE id=?', it.id);
  }
  return n;
}

/* ---------- comparison: this year's lectures vs last year's ---------- */
async function bufOfRef(ref) {
  if (ref.startsWith('f')) { const f = one('SELECT * FROM lfiles WHERE id=?', Number(ref.slice(1))); if (!f) return null; return f.clean_path && fs.existsSync(f.clean_path) ? fs.readFileSync(f.clean_path) : await require('./leaders').fileBuf(f); }
  const l = one('SELECT * FROM lectures WHERE id=?', Number(ref.slice(1))); if (!l) return null; return l.lec_path && fs.existsSync(l.lec_path) ? fs.readFileSync(l.lec_path) : null;
}
async function compareOne(mid, ref, title) {
  ensure(); const olds = all("SELECT * FROM old_items WHERE module_id=? AND kind='lecture'", mid); if (!olds.length) return null;
  const LD = require('./leaders'), buf = await bufOfRef(ref), sha1 = buf ? crypto.createHash('sha1').update(buf).digest('hex') : null, text = buf ? await textOf(buf) : '';
  let best = null, bs = 0;
  for (const o of olds) { const t = LD.similarity(title, o.title), x = text && o.text ? textSim(text, o.text) : 0, sc = o.sha1 && o.sha1 === sha1 ? 1 : Math.max(x, t * 0.9); if (sc > bs) { bs = sc; best = { o, t, x }; } }
  if (!best || bs < 0.45) { run('INSERT INTO old_cmp(module_id,ref,old_id,verdict,score,diff,at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(ref) DO UPDATE SET old_id=excluded.old_id, verdict=excluded.verdict, score=excluded.score, diff=excluded.diff, at=excluded.at', mid, ref, null, 'new', bs, null, Date.now()); return { verdict: 'new' }; }
  const TH = require('./autocoord').matchTh(), same = (best.o.sha1 && best.o.sha1 === sha1) || best.x >= TH.old_same / 100, d = !same && text && best.o.text ? diffLines(best.o.text, text) : null;
  const verdict = same ? 'same' : best.x >= TH.old_changed / 100 || (!text && best.t >= 0.8) ? 'changed' : best.t >= 0.75 ? 'changed' : 'new';
  run('INSERT INTO old_cmp(module_id,ref,old_id,verdict,score,diff,at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(ref) DO UPDATE SET old_id=excluded.old_id, verdict=excluded.verdict, score=excluded.score, diff=excluded.diff, at=excluded.at', mid, ref, best.o.id, verdict, Math.round(bs * 100) / 100, d ? JSON.stringify(d) : null, Date.now());
  return { verdict, old: { id: best.o.id, title: best.o.title }, score: Math.round(bs * 100), diff: d };
}
// for the auto coordinator: a new file in a module that has last year's files
async function forFile(f) { try { ensure(); if (!f.module_id || !one('SELECT 1 FROM old_items WHERE module_id=? LIMIT 1', f.module_id)) return null; return await compareOne(f.module_id, 'f' + f.id, f.title || f.file_name || ''); } catch (e) { console.error('old compare', e.message); return null; } }
async function compareModule(mid) {
  ensure(); const fsx = all("SELECT id, title FROM lfiles WHERE module_id=? AND status<>'draft' AND COALESCE(type,'')<>'collection'", mid), ls = all('SELECT id, name FROM lectures WHERE module_id=?', mid);
  const linked = new Set(all('SELECT lecture_id FROM lfiles WHERE module_id=? AND lecture_id IS NOT NULL', mid).map(x => x.lecture_id));
  for (const f of fsx) await compareOne(mid, 'f' + f.id, f.title); for (const l of ls.filter(l => !linked.has(l.id))) await compareOne(mid, 'l' + l.id, l.name);
  return report(mid);
}
function report(mid) {
  ensure(); const m = one('SELECT * FROM modules WHERE id=?', mid); if (!m) throw err('المديول مش موجود', 404);
  const olds = all('SELECT id, title, subject, kind, src, set_id, banked, path IS NOT NULL has_file FROM old_items WHERE module_id=? ORDER BY id', mid), cmp = all('SELECT * FROM old_cmp WHERE module_id=? ORDER BY id', mid);
  const titleOf = ref => ref.startsWith('f') ? (one('SELECT title FROM lfiles WHERE id=?', Number(ref.slice(1))) || {}).title : (one('SELECT name FROM lectures WHERE id=?', Number(ref.slice(1))) || {}).name;
  const used = new Set(cmp.map(c => c.old_id).filter(Boolean));
  const pdfSt = id => { try { const r = one('SELECT status, pages FROM doc_index WHERE ref=?', 'o' + id); return r ? { st: r.status, pages: r.pages || null } : { st: 'none' }; } catch { return { st: 'none' }; } };
  return { module: { id: m.id, name: m.name, course: setting(`oy_course_${mid}`) || null }, old: olds.map(o => ({ ...o, matched: used.has(o.id), pdf: o.has_file ? pdfSt(o.id) : null })),
    rows: cmp.map(c => ({ ref: c.ref, title: titleOf(c.ref), verdict: c.verdict, score: c.score, old: c.old_id ? (olds.find(o => o.id === c.old_id) || {}).title : null, diff: c.diff ? JSON.parse(c.diff) : null })),
    counts: { same: cmp.filter(c => c.verdict === 'same').length, changed: cmp.filter(c => c.verdict === 'changed').length, new: cmp.filter(c => c.verdict === 'new').length, old_not_yet: olds.filter(o => o.kind === 'lecture' && !used.has(o.id)).length, questions: olds.filter(o => o.kind === 'questions').length, banked: one("SELECT COUNT(*) n FROM qbank WHERE module_id=? AND guide_id IS NULL AND data LIKE '%\"old\":true%'", mid).n } };
}
function removeItem(id) { ensure(); const o = one('SELECT * FROM old_items WHERE id=?', id); if (!o) throw err('مش موجود', 404); if (o.path) try { fs.unlinkSync(o.path); } catch { /* */ } run('DELETE FROM old_items WHERE id=?', id); run('UPDATE old_cmp SET old_id=NULL, verdict=\'new\' WHERE old_id=?', id); return { ok: true }; }
function modulesView() { ensure(); try { require('./modules').ensure(); } catch { /* */ } return all('SELECT m.id, m.name, m.status, b.code, b.id batch_id FROM modules m JOIN batches b ON b.id=m.batch_id WHERE b.active=1 ORDER BY b.code, m.term, m.ord').map(m => ({ ...m, old: one('SELECT COUNT(*) n FROM old_items WHERE module_id=?', m.id).n, nerdio_only: one('SELECT COUNT(*) n FROM nx_contents WHERE module_id=?', m.id).n })); }

/* ---------- lectures that are only on Nerdio (this year's linked course) ---------- */
async function syncNerdio(onlyMid) { /* v2.46.5 onlyMid: just this module (before showing a lecture on Nerdio) */
  ensure(); const NX = require('./nerdiomcp'); if (!NX.connected()) return 0; let n = 0;
  for (const m of all('SELECT * FROM modules WHERE nerdio_course_id IS NOT NULL AND COALESCE(nerdio_ok,1)=1').filter(m => !onlyMid || m.id === onlyMid)) {
    let c; try { c = await NX.course(m.nerdio_course_id); } catch { continue; } if (!c) continue;
    for (const s of c.sections || []) for (const x of s.content || []) { // v2.43 hidden ones too (marked): a lecture hidden in its own module is shown again instead of explained again
      run('INSERT INTO nx_contents(content_id,module_id,title,kind,section,url,created,seen_at,hidden,section_id) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(content_id) DO UPDATE SET module_id=excluded.module_id, title=excluded.title, section=excluded.section, url=excluded.url, seen_at=excluded.seen_at, hidden=excluded.hidden, section_id=excluded.section_id', x.id, m.id, cleanT(x.title), x.type, s.parentSectionId ? NX.cleanName(s.title) : null, x.url || null, x.createdAt || null, Date.now(), x.isHidden ? 1 : 0, s.id || null); n++; }
    run('DELETE FROM nx_contents WHERE module_id=? AND seen_at<?', m.id, Date.now() - 3 * 86400e3);
  }
  if (!onlyMid) { try { n += await require('./nxcmp').syncAll(); } catch (e) { console.error('nx cmp', e.message); } } // v2.53 the added Nerdio modules of «مقارنة فيديوهات نيرديو»
  return n;
}
// Nerdio items of a module that no platform lecture matches (the platform didn't make them: older, or uploaded by hand)
function nerdioOnlyAll(mid) {
  ensure(); const LD = require('./leaders'), ls = all('SELECT name FROM lectures WHERE module_id=?', mid).map(l => l.name);
  return all("SELECT * FROM nx_contents WHERE module_id=? AND kind IN ('VIDEO','PDF')", mid).filter(x => !/lecture guide|دليل المحاضرة|question bank/i.test(x.title || '') && !ls.some(n => LD.similarity(n, x.title) >= 0.8));
}
function nerdioOnly(mid, q) { const LD = require('./leaders'), xs = nerdioOnlyAll(mid).filter(x => !x.hidden); return q ? LD.rank(q, xs, x => x.title, 0.35) : xs; }
// leaders.pool(): known everywhere a lecture's status is looked up
function poolItems(bid) { try { ensure(); const out = []; for (const m of all('SELECT id FROM modules WHERE batch_id=?', bid)) for (const x of nerdioOnlyAll(m.id).filter(x => x.kind === 'VIDEO' && !x.hidden)) out.push({ key: 'n' + x.content_id, kind: 'nerdio', id: x.content_id, title: x.title, subject: x.section, type: 'theory', status: 'done', status_label: 'على نيرديو ✅', at: x.created ? Date.parse(x.created) : null, module_id: m.id }); return out; } catch { return []; } }
let lastSync = 0;
async function tick() { ensure(); bankReady(); await fixKinds().catch(e => console.error('oy kinds', e.message)); if (Date.now() - lastSync > 6 * 3600e3) { lastSync = Date.now(); await syncNerdio().catch(e => console.error('nx contents', e.message)); } }
function reportText() { try { ensure(); const ms = all('SELECT DISTINCT module_id FROM old_items'); if (!ms.length) return ''; return '[موديولات السنة اللي فاتت] ' + ms.map(x => { const r = report(x.module_id); return `${r.module.name}: نفس القديمة ${r.counts.same} · اتغيرت ${r.counts.changed} · جديدة ${r.counts.new} · أسئلة قديمة في البنك ${r.counts.banked}`; }).join(' | '); } catch { return ''; } }
const nerdioVisible = mid => nerdioOnlyAll(mid).filter(x => !x.hidden);
module.exports = { fixKinds, setKind, toPdfAgain, isQ, nerdioVisible, textOf, textSim, bufOfRef, ensure, addFile, pullNerdio, compareOne, compareModule, forFile, report, removeItem, modulesView, syncNerdio, nerdioOnly, nerdioOnlyAll, poolItems, tick, bankReady, reportText, textSim, diffLines };
