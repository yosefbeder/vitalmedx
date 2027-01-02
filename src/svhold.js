'use strict';
// v2.50 «⏳ محاضرات منتظرة الموافقة»: no file reaches a doctor before a supervisor approves it.
//  • every way a lecture with a file is sent (the dashboard «ابعت محاضرة», the bot, the copy edited by hand) waits for the batch supervisor;
//    the batch supervisor's own sends and the admin's are the approval. The team's files wait in «🗳 القرارات» as before (their approval),
//    and «📚 طلب مراجعة» waits for its approval as before; both now come with the files themselves and what the check found.
//  • the supervisor gets the very file(s) the doctor will get (prepared first when the team prepares it) + what the check found written in it
//    (a university name / abbreviation, a name with © at the foot of the page), then «✅ وافق وابعت للدكتور» or «✏️ فيه مشكلة»
//    (the pages and what's wrong, back to whoever sent it).
//  • half an hour with no answer → the other supervisors too, told who was late (no other supervisor → the admins); the first one decides.
//    Written down for the owner (⏰ the escalations page).
//  • the doctor's time starts when it's approved: the lecture is made then.
const D = require('./db');
const L = require('./logic');
const fs = require('node:fs');
const path = require('node:path');
const { one, all, run, setting } = D;
const err = (m, status = 400, x = {}) => Object.assign(new Error(m), { status, ...x });
const AC = () => require('./autocoord');
const bot = () => require('./bot');
const on = () => setting('sv_on') !== '0';
const waitMin = () => { const n = Number(setting('sv_wait_min')); return n >= 5 && n <= 240 ? n : 30; };
const batch = id => one('SELECT * FROM batches WHERE id=?', id);
const uname = id => (id ? (one('SELECT name FROM users WHERE id=?', id) || {}).name || '' : '');
const isBoss = (u, bid) => !!u && (u.role === 'admin' || (u.role === 'supervisor' && (batch(bid) || {}).supervisor_id === u.id));
// a lecture with a file, sent by someone who isn't the batch supervisor / the admin, and not approved yet → it waits
function needs(u, bid, hasFile, body = {}) { return on() && !!hasFile && !!u && !u.ac && !body.sv_ok && !isBoss(u, bid); }
const parse = j => { try { return JSON.parse(j.data || '{}') || {}; } catch { return {}; } };
const dr = n => AC().dr(n);

/* ---------------- the check: what's written in the file (no AI, no cost) ---------------- */
const { execFile } = require('node:child_process');
const exec1 = (cmd, args) => new Promise(res => execFile(cmd, args, { maxBuffer: 64 * 1024 * 1024, timeout: 90e3 }, (e, out) => res(e ? null : out)));
async function pdfPages(buf) {
  const tmp = path.join(require('node:os').tmpdir(), `svscan-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.pdf`); fs.writeFileSync(tmp, buf);
  try { const out = await exec1('pdftotext', ['-layout', '-enc', 'UTF-8', tmp, '-']); if (out == null) return null; const p = String(out).split('\f'); if (p.length > 1 && !p[p.length - 1].trim()) p.pop(); return p.map((text, i) => ({ n: i + 1, text })); }
  finally { try { fs.rmSync(tmp, { force: true }); } catch { /* */ } }
}
const xmlText = b => String(b).replace(/<\/(w:p|a:p)>/g, '\n').replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, c) => String.fromCharCode(Number(c))).replace(/&amp;/g, '&');
function officePages(buf) {
  try { const z = require('./xlsx').unzip(buf), names = Object.keys(z), num = n => parseInt(n.replace(/\D+/g, ''), 10) || 0, txt = n => xmlText(z[n]().toString('utf8'));
    const sl = names.filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => num(a) - num(b));
    if (sl.length) return [...sl.map((n, i) => ({ n: i + 1, text: txt(n) })), { n: 0, text: names.filter(n => /^ppt\/(slideMasters|slideLayouts)\/[^/]+\.xml$/.test(n)).map(txt).join('\n') }]; // 0 = the template every page is drawn on
    const wd = names.filter(n => /^word\/(document|header\d*|footer\d*)\.xml$/.test(n)); if (wd.length) return [{ n: -1, text: wd.map(txt).join('\n') }]; // -1 = a Word file has no pages
  } catch { /* not a file we can read */ }
  return null;
}
const COPY = /©|\(c\)\s*\d{4}|copyright|all rights reserved|جميع الحقوق|حقوق الطبع/i;
const INST = /(?<![\p{L}])(?:Univ(?:ersity|\.)|Coll[ae]ge\s+of\s+Medicine|Faculty\s+of\s+Medicine|School\s+of\s+Medicine|Medical\s+College|جامع[ةه]|كلي[ةه]\s+الطب)(?![\p{L}])/giu;
function hitsOf(pages) {
  let re = null; try { re = require('./clean').termRe(); } catch { /* no list */ }
  const map = new Map(), add = (kind, text, n) => { const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 90); if (t.length < 2) return; const k = kind + '|' + t.toLowerCase(); if (!map.has(k)) map.set(k, { kind, text: t, pages: [] }); const h = map.get(k); if (!h.pages.includes(n)) h.pages.push(n); };
  for (const p of pages || []) { const tx = String(p.text || ''); if (!tx.trim()) continue; const lines = tx.split('\n');
    const uniHere = []; if (re) { re.lastIndex = 0; for (const m of tx.matchAll(re)) { const t = m[0]; if (/https?:|www\.|@|\//i.test(t) || (t.match(/\d/g) || []).length >= 7) continue; add('uni', t, p.n); uniHere.push(t.replace(/\s+/g, ' ').trim().toLowerCase()); } } // links / phones are the cleaning's job, not a university
    const copyL = new Set(); for (const ln of lines) if (COPY.test(ln)) { add('copy', ln, p.n); copyL.add(ln.replace(/\s+/g, ' ').trim().slice(0, 90).toLowerCase()); }
    for (const ln of lines) { INST.lastIndex = 0; const lo = ln.replace(/\s+/g, ' ').trim().toLowerCase(); if (INST.test(ln) && !copyL.has(lo.slice(0, 90)) && !uniHere.some(t => lo.includes(t)) && !/university\s+press/i.test(ln)) add('inst', ln, p.n); } // a line already shown (its university / ©) once; «University Press» is a book
  }
  const ord = { uni: 0, copy: 1, inst: 2 }; return [...map.values()].sort((a, b) => ord[a.kind] - ord[b.kind] || a.pages[0] - b.pages[0]).slice(0, 10);
}
function kindOf(buf, name, mime) {
  const ext = (String(name || '').match(/\.([a-z0-9]{2,5})$/i) || [])[1]; const e = ext ? ext.toLowerCase() : '';
  if (buf.slice(0, 5).toString('latin1') === '%PDF-' || e === 'pdf' || /pdf/.test(mime || '')) return 'pdf';
  if (buf[0] === 0x50 && buf[1] === 0x4b) return 'office';
  return null;
}
async function scanBuf(buf, name, mime) {
  if (!buf || !buf.length) return null; const k = kindOf(buf, name, mime);
  const pages = k === 'pdf' ? await pdfPages(buf) : k === 'office' ? officePages(buf) : null;
  if (!pages) return { ok: false, hits: [] };
  return { ok: true, pages: pages.filter(p => p.n > 0).length, hits: hitsOf(pages) };
}
// several files: «ملف 2 · صفحة 3»
async function scanList(files) {
  const out = { ok: false, hits: [] }, many = files.length > 1;
  for (const [i, f] of files.entries()) { const buf = f.buf || (f.path && fs.existsSync(f.path) ? fs.readFileSync(f.path) : null); if (!buf) continue;
    const r = await scanBuf(buf, f.name, f.mime).catch(() => null); if (!r || !r.ok) continue; out.ok = true;
    for (const h of r.hits) out.hits.push(many ? { ...h, file: i + 1 } : h); }
  out.hits = out.hits.slice(0, 10); return out;
}
const KIND = { uni: 'اسم/اختصار جامعة', copy: 'اسم صاحب الملف ©', inst: 'اسم جامعة/كلية' };
const pagesTxt = h => { const nums = h.pages.filter(n => n > 0); return `${h.file ? `ملف ${h.file} · ` : ''}${[nums.length ? `صفحة ${nums.slice(0, 6).join('، ')}${nums.length > 6 ? '…' : ''}` : '', h.pages.includes(0) ? 'في قالب كل الصفحات' : '', h.pages.includes(-1) ? 'في الملف' : ''].filter(Boolean).join(' + ')}`; };
function scanLine(sc) {
  if (!sc) return ''; if (!sc.ok) return '🔎 الفحص: مقدرتش أقرا الكلام اللي في الملف، بصّ عليه بعينك';
  if (!(sc.hits || []).length) return '🔎 الفحص: مفيش اسم جامعة ولا اسم في فوتر الصفحات مكتوب (اللوجو صورة: بصّ عليه بعينك)';
  return `⛔ الفحص لقى كلام لازم يتشال قبل الدكتور:\n${sc.hits.map(h => `• ${KIND[h.kind] || ''} «${h.text}» · ${pagesTxt(h)}`).join('\n')}`;
}
const scanWarn = sc => (sc && (sc.hits || []).length ? `⛔ الفحص لقى: ${sc.hits.slice(0, 4).map(h => `«${h.text.slice(0, 40)}» (${pagesTxt(h)})`).join('، ')}` : '');
function needSure(sc, x = {}) { if (sc && (sc.hits || []).length && !x.sure) throw err(`${scanWarn(sc)}\nمتأكد إنك عايز تبعته للدكتور كده؟`, 409, { need_sure: true }); }

/* ---------------- the waiting lecture ---------------- */
function keep(f, tag) {
  if (!f || !f.buf || !f.buf.length) return null; const aid = D.aid(), dir = path.join(D.DATA_DIR, 'attachments', ...(aid === 1 ? [] : [`a${aid}`]), 'sv'); fs.mkdirSync(dir, { recursive: true });
  const fp = path.join(dir, `sv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${tag}-${String(f.name || 'file').replace(/[^\w.\-]+/g, '_').slice(-60)}`); fs.writeFileSync(fp, f.buf);
  return { path: fp, name: f.name || 'file', mime: f.mime || 'application/octet-stream' };
}
const load = x => (x && x.path && fs.existsSync(x.path) ? { buf: fs.readFileSync(x.path), name: x.name || 'file', mime: x.mime || 'application/octet-stream' } : null);
const rm = x => { if (x && x.path) try { fs.rmSync(x.path, { force: true }); } catch { /* */ } };
// what the supervisor sees = what the doctor gets
function shown(d) {
  const out = [], main = d.ready || d.lec; if (main) out.push({ ...main, label: d.ready ? d.ready.label || 'نسخة الدكتور بعد التجهيز' : 'ملف المحاضرة' });
  const rq = (d.b && d.b.rq_files) || []; rq.forEach((x, i) => out.push({ ...x, label: rq.length > 1 ? `📎 ملف ${i + 1} من ${rq.length}` : '📎 الملف' }));
  if (d.qsrc) out.push({ ...d.qsrc, label: 'مرجع ملف الأسئلة' }); return out;
}
// from createLecture, once everything about the lecture checked out (the dup / the doctor / the module): kept, and the supervisor is asked
async function hold(u, x) {
  AC().ensure();
  const lec = x.lecFromRq ? null : keep(x.files.lec, 'lec'), qsrc = keep(x.files.qsrc, 'qsrc');
  const b = { ...x.body }; delete b._other; delete b.sv_ok; delete b.sv_at;
  Object.assign(b, { force: 1, force_dup: 1, no_module: true, module_id: x.mid || null, name: x.name, type: x.type, kind: x.kind });
  const via = b._via || null; delete b._via;
  const data = { title: x.name, b, by: u.id, doctor_id: x.did, lec, qsrc, team: !!x.teamOn, step: x.teamOn ? 'prep' : 'wait', via };
  const j = AC()._job('svsend', x.bid, data); if (!j) throw err('مقدرتش أسجّل المحاضرة، جرّب تاني');
  D.audit && D.audit(u.id, 'sv_hold', { job: j.id, batch: x.bid, doctor: x.did, name: x.name });
  const aid = D.aid();
  if (x.teamOn) setImmediate(() => D.withAcademy(aid, () => prep(j.id)).catch(e => console.error('sv prep', e.message)));
  else await ask(j.id).catch(e => console.error('sv ask', e.message));
  return { pending: true, sv: true, job_id: j.id, doctor: x.doc && x.doc.name, msg: `⏳ «${x.name}» راحت للمشرف${x.teamOn ? ' بعد ما الفريق يجهّزها' : ''}، وأول ما يوافق هتتبعت لـ ${dr((x.doc || {}).name || '')}. تابعها من «⏳ محاضرات منتظرة الموافقة».` };
}
// «فريق المتابعة يجهّزه»: prepared first, so the supervisor approves the very copy the doctor gets
async function prep(jid) {
  const j = one('SELECT * FROM ac_jobs WHERE id=?', jid); if (!j || j.status !== 'pending') return; const d = parse(j), f = load(d.lec); let ready = null, perr = null;
  if (f) { try { const r = await AC().prepOut({ lec: f }, { batch_id: j.batch_id, name: d.title, subject_id: d.b.subject_id || null, type: d.b.type, ref: 'sv' + j.id });
      const k = keep(r.out, 'doc'); if (k) ready = { ...k, guide_id: r.doc && r.g ? r.g.id : null, label: r.out.label || 'نسخة الدكتور بعد التجهيز', notes: (r.notes || []).slice(0, 3) }; } catch (e) { perr = e.message; } }
  const j2 = one('SELECT * FROM ac_jobs WHERE id=?', jid); if (!j2 || j2.status !== 'pending') { rm(ready); return; }
  const d2 = parse(j2); d2.ready = ready; if (perr) d2.prep_err = perr; d2.step = 'wait'; run('UPDATE ac_jobs SET data=? WHERE id=?', JSON.stringify(d2), jid);
  return ask(jid);
}
function cardText(j, d, head = '') {
  const b = batch(j.batch_id) || {}, bb = d.b || {}, T = (L.TYPES || {})[bb.type] || '';
  const ln = [`${head ? head + '\n\n' : ''}⏳ محاضرة رايحة للدكتور ومستنية موافقتك`, `🏫 دفعة ${b.code || ''} · ${dr(uname(d.doctor_id))}`, `📄 «${d.title}»${T ? ` · ${T}` : ''}${bb.price != null && bb.price !== '' ? ` · ${bb.price} جنيه` : ''}`, `📤 من ${uname(d.by)} · ${L.localHM(j.created_at)}`];
  if (bb.doc_note) ln.push(`📝 للدكتور: ${String(bb.doc_note).slice(0, 500)}`);
  if (d.team) { if (d.ready) { ln.push('🧽 ده الملف بعد ما الفريق جهّزه، زي ما هيوصل للدكتور بالظبط'); for (const n of d.ready.notes || []) ln.push('• ' + n); } else ln.push(`⚠️ التجهيز ماكملش${d.prep_err ? ` (${d.prep_err})` : ''}، فالملف هيروح زي ما هو`); }
  const sl = scanLine(d.scan); if (sl) ln.push(sl);
  ln.push('', 'الملف فوق 👆 افتحه وبصّ عليه. لو تمام دوس «وافق»، ولو فيه مشكلة دوس «فيه مشكلة» واكتب الصفحات والمشكلة.', '(أو من الداشبورد ← ⏳ محاضرات منتظرة الموافقة)');
  return ln.join('\n');
}
const kbOf = j => ({ inline_keyboard: [[{ text: '✅ وافق وابعت للدكتور', callback_data: `ac:so:${j.id}` }], [{ text: '✏️ فيه مشكلة (رجّعه)', callback_data: `ac:sx:${j.id}` }]] });
async function card(j, d, to, head = '') {
  const B = bot(), files = shown(d), text = cardText(j, d, head);
  for (const u of to) { if (!u || !u.tg_id) continue;
    for (const f of files) { const x = load(f); if (x) await B.sendFile('sendDocument', 'document', u.tg_id, x.buf, x.name, `${f.label}: «${d.title}»`, x.mime).catch(() => null); }
    await B.send(u.tg_id, text, { reply_markup: kbOf(j) }).catch(() => null); }
}
async function ask(jid, o = {}) {
  const j = one('SELECT * FROM ac_jobs WHERE id=?', jid); if (!j || j.status !== 'pending') return; const d = parse(j);
  if (!d.scan) d.scan = await scanList(shown(d)).catch(() => null);
  const to = o.to || AC().deciders(j.batch_id); if (!d.asked_at) d.asked_at = Date.now();
  d.told = [...new Set([...(d.told || []), ...to.map(x => x.id).filter(Boolean)])]; run('UPDATE ac_jobs SET data=? WHERE id=?', JSON.stringify(d), j.id);
  await card(j, d, to, o.head || '');
}
function drop(d, sent) { rm(d.lec); rm(d.qsrc); rm(d.ready); if (!sent) for (const x of (d.b && d.b.rq_files) || []) rm(x); }
async function decide(u, j, a, x = {}, d = parse(j)) {
  const by = d.by ? one('SELECT * FROM users WHERE id=? AND active=1', d.by) : null, code = (batch(j.batch_id) || {}).code || '', tellBy = t => (by && by.tg_id ? bot().send(by.tg_id, t).catch(() => null) : null);
  if (a === 'back') { const why = String(x.reason || '').trim(); if (why.length < 3) throw err('اكتب الصفحات اللي فيها مشكلة والمشكلة إيه', 400, { need_reason: true });
    if (!Number(run("UPDATE ac_jobs SET status='done', decided_at=?, decided_by=?, result=? WHERE id=? AND status='pending'", Date.now(), u.id, 'رجعت: ' + why.slice(0, 300), j.id).changes)) throw err('القرار ده اتاخد قبل كده');
    drop(d, false); D.audit && D.audit(u.id, 'sv_back', { job: j.id, why: why.slice(0, 300) });
    await tellBy(`✏️ ${u.name} رجّع «${d.title}» (دفعة ${code}) ومابعتهاش للدكتور:\n${why}\n\nعدّل الملف وابعتها تاني من «ابعت محاضرة».`);
    return { ok: true, msg: 'رجعت للي بعتها بالصفحات والمشكلة' }; }
  if (a !== 'ok') throw err('مش معروف');
  if (d.step === 'prep') throw err('الملف لسه بيتجهز، استنى دقيقة ويوصلك');
  needSure(d.scan, x);
  if (!Number(run("UPDATE ac_jobs SET status='working' WHERE id=? AND status='pending'", j.id).changes)) throw err('القرار ده اتاخد قبل كده');
  let r; try {
    const maker = by && ['admin', 'supervisor', 'coordinator'].includes(by.role) ? by : u, files = {}, main = load(d.ready || d.lec), q = load(d.qsrc);
    if (main) files.lec = main; if (q) files.qsrc = q;
    r = await require('./actions').createLecture(maker, { ...d.b, prep: 'self', sv_ok: u.id, sv_at: d.asked_at || j.created_at }, files);
    if (d.ready && d.ready.guide_id) { try { require('./guide').attach(d.ready.guide_id, r.id); } catch (e) { console.error('sv guide', e.message); } }
    run("UPDATE ac_jobs SET status='done', decided_at=?, decided_by=?, result=?, lecture_id=? WHERE id=?", Date.now(), u.id, `اتوافق واتبعتت #${r.id}`, r.id, j.id);
    D.audit && D.audit(u.id, 'sv_ok', { job: j.id, lecture: r.id });
    drop(d, true);
    const NP = require('./nxplace'); if (d.b.nx_section) { try { await NP.choose(maker, 'L' + r.id, String(d.b.nx_section)); } catch { /* the usual place */ } } else if ((d.via === 'bot' || d.b.nx_new) && maker.tg_id) NP.tgStart(maker, 'L' + r.id).catch(() => null); // where it goes up on Nerdio: as the sender chose / asked of him now
    await tellBy(`✅ ${u.name} وافق على «${d.title}» واتبعتت لـ ${dr(r.doctor)} ✓ #${r.id}`);
  } catch (e) { run("UPDATE ac_jobs SET status='pending' WHERE id=? AND status='working'", j.id); throw e; }
  return { ok: true, msg: `اتبعتت لـ ${dr(r.doctor)} ✓ #${r.id}`, lecture_id: r.id };
}
// whoever sent it changed his mind (or the batch supervisor / the admin)
function cancel(u, jid) {
  const j = one("SELECT * FROM ac_jobs WHERE id=? AND kind='svsend'", jid); if (!j) throw err('مش موجودة', 404); const d = parse(j);
  if (!(u.id === d.by || isBoss(u, j.batch_id))) throw err('اللي بعتها بس (أو المشرف) يقدر يلغيها', 403);
  if (!Number(run("UPDATE ac_jobs SET status='done', decided_at=?, decided_by=?, result=? WHERE id=? AND status='pending'", Date.now(), u.id, `اتلغت (${u.name})`, j.id).changes)) throw err('القرار ده اتاخد قبل كده');
  drop(d, false); D.audit && D.audit(u.id, 'sv_cancel', { job: j.id }); return { ok: true, msg: 'اتلغت ومش هتروح للدكتور' };
}

/* ---------------- v2.52 the approval chain (before the doctor gets the file) ----------------
   the batch's follower first (the one who sent it, or the team's file goes to him) → the batch's supervisor has half an hour →
   another follower (never the one before) has half an hour of followers' hours (9 AM – midnight; the clock stops outside) → a third… in turn
   until someone approves. The supervisor (and the admin) can approve at any moment. A follower counts as late only after an hour of his hours.
   Nobody is taken off: everyone asked before can still decide; the first decision wins. */
const KINDS = ['svsend', 'nofile', 'clean'];
const FOL_NEXT = 30 * 60e3, FOL_LATE = 60 * 60e3;
const folMs = (a, b) => L.bizMs('coordinator', a, b);
const titleOf = (j, d) => (j.kind === 'nofile' ? (d.d || {}).name : d.title) || (j.lfile_id ? (one('SELECT title FROM lfiles WHERE id=?', j.lfile_id) || {}).title : '') || '';
// the next follower in turn (one queue per academy, so it goes round): not asked before, not the one who sent it
function nextFollower(skip) {
  const fs0 = all("SELECT id, tg_id, name FROM users WHERE role='coordinator' AND active=1 AND tg_id IS NOT NULL ORDER BY id").filter(x => !skip.has(Number(x.id)));
  if (!fs0.length) return null; const last = Number(setting('sv_rot_last') || 0), x = fs0.find(f => f.id > last) || fs0[0];
  run("INSERT INTO settings(key,value) VALUES('sv_rot_last',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(x.id)); return x;
}
async function sendTo(j, d2, to, head) { if (j.kind === 'svsend') return card(j, d2, to, head); if (j.kind === 'nofile') return AC()._nofileAsk(j, d2, to, head); return AC()._cleanAsk(j, to, head); }
const logEsc = (kind, ref, j, coord, sup, what, T) => { try { require('./v250').ensure(); run('INSERT OR IGNORE INTO esc_log(kind,ref,batch_id,coord_id,sup_id,what,at,win_end,admin_at) VALUES(?,?,?,?,?,?,?,?,?)', kind, ref, j.batch_id, coord || null, sup || null, what, T, T, T); } catch (e) { console.error('sv esc log', e.message); } };
let busy = false;
async function escTick(T = Date.now()) {
  if (!on() || busy) return 0; busy = true; let n = 0;
  try { AC().ensure();
    const jobs = all(`SELECT * FROM ac_jobs WHERE status='pending' AND kind IN (${KINDS.map(() => '?').join(',')}) AND created_at>?`, ...KINDS, T - 14 * L.DAY);
    // the first round after the update: what's already waiting starts the chain from now (nobody hears about old things at once)
    const quiet = !setting('sv_chain_since'); if (quiet) run("INSERT INTO settings(key,value) VALUES('sv_chain_since',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(T));
    for (const j of jobs) {
      const d = parse(j); if (j.kind === 'svsend' && (d.step === 'prep' || !d.asked_at)) continue;
      const d2 = { ...d, told: [...(d.told || [])], esc_to: [...(d.esc_to || [])], fol_at: { ...(d.fol_at || {}) }, late: [...(d.late || [])] }, b = batch(j.batch_id) || {}, title = titleOf(j, d);
      if (!d2.st) { // where the chain stands: the team's file asked of the follower first, otherwise the supervisor first; already sent to the other supervisors (before v2.52) = on to the followers
        d2.st = d.esc_at ? 'fol' : j.kind === 'clean' && d.to === 'follower' ? 'fol1' : 'sup'; d2.st_at = quiet || d.esc_at ? T : (d.asked_at || j.created_at);
        if (d2.st === 'fol1') for (const f of AC().followers(j.batch_id)) d2.fol_at[f.id] = d2.fol_at[f.id] || d2.st_at;
        if (j.kind === 'svsend' && d.by && !d2.fol_at[d.by]) d2.fol_at[d.by] = -1; } // the one who sent it approved it by sending (never late, never asked again)
      if (quiet) { d2.st_at = T; for (const k of Object.keys(d2.fol_at)) if (d2.fol_at[k] > 0) d2.fol_at[k] = T; }
      const skip = new Set([...d2.told, ...d2.esc_to, d.by, ...Object.keys(d2.fol_at), ...(j.kind === 'clean' ? AC().followers(j.batch_id).map(x => x.id) : [])].filter(Boolean).map(Number)); // «another follower»: never the first one again
      let to = [], head = '', step = null;
      if (!quiet && d2.st === 'fol1' && folMs(d2.st_at, T) >= FOL_NEXT) { // the batch's follower didn't answer in half an hour → the supervisor
        const late = Object.keys(d2.fol_at).filter(k => d2.fol_at[k] > 0).map(k => uname(Number(k))).filter(Boolean).join(' و') || 'متابع الدفعة';
        to = AC().deciders(j.batch_id).filter(x => x.id && !d2.told.map(Number).includes(Number(x.id))); step = 'sup';
        head = `⏰ ${late} عدّى عليه نص ساعة ومراجعش «${title}» (دفعة ${b.code || ''})، فوصلتلك. أول قرار هو اللي هيمشي.`;
        if (!to.length) step = 'fol'; } // the supervisor had it already («both»): on to the next follower now
      else if (!quiet && d2.st === 'sup' && T - d2.st_at >= waitMin() * 60e3) { // the supervisor's half an hour → another follower
        const sups = AC().deciders(j.batch_id); logEsc('sv', j.id, j, d.by || b.coordinator_id, (sups[0] || {}).id || b.supervisor_id, `موافقة «${title}» قبل الدكتور`, T);
        step = 'fol'; head = `⏰ ${sups.map(x => uname(x.id)).filter(Boolean).join(' و') || 'المشرف'} عدّى عليه ${waitMin()} دقيقة ومراجعش «${title}» (دفعة ${b.code || ''})، فوصلتلك. بصّ على الملف ووافق أو رجّعه، أول قرار هو اللي هيمشي.`; }
      else if (!quiet && d2.st === 'fol' && folMs(d2.st_at, T) >= FOL_NEXT) { step = 'fol'; head = `⏰ «${title}» (دفعة ${b.code || ''}) لسه محدش راجعها قبل ما تروح للدكتور، فوصلتلك. بصّ على الملف ووافق أو رجّعه، أول قرار هو اللي هيمشي.`; }
      if (step === 'fol' && !to.length) { const f = nextFollower(skip); if (f) { to = [f]; d2.fol_at[f.id] = T; d2.fol_n = (d2.fol_n || 0) + 1; }
        else { to = all("SELECT id, tg_id, name FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL ORDER BY id").filter(x => !skip.has(Number(x.id))); step = 'end'; if (to.length) head = `⏰ «${title}» (دفعة ${b.code || ''}) لسه مستنية موافقة قبل الدكتور، ومفيش متابع تاني يتبعتله. وافق أو رجّعها.`; } }
      // a follower counts as late after an hour of his hours (once each)
      const lateNow = Object.keys(d2.fol_at).filter(k => d2.fol_at[k] > 0 && !d2.late.includes(Number(k)) && folMs(d2.fol_at[k], T) >= FOL_LATE);
      if (!step && !lateNow.length && !quiet && d2.st) { if (d.st) continue; } // nothing new (the stage is written the first time)
      if (step) { d2.st = step; d2.st_at = T; if (!d2.esc_at) d2.esc_at = T; d2.esc_to = [...new Set([...d2.esc_to, ...to.map(x => x.id).filter(Boolean)])]; d2.told = [...new Set([...d2.told, ...to.map(x => x.id).filter(Boolean)])]; delete d2.esc_quiet; }
      for (const k of lateNow) d2.late.push(Number(k));
      if (!Number(run("UPDATE ac_jobs SET data=? WHERE id=? AND data=? AND status='pending'", JSON.stringify(d2), j.id, j.data).changes)) continue; // once
      lateNow.forEach(k => logEsc('svf', j.id * 100 + Math.min(99, Object.keys(d2.fol_at).indexOf(k)), j, Number(k), b.supervisor_id, `متابع اتأخر ساعة في موافقة «${title}» قبل الدكتور`, T));
      if (step) D.audit && D.audit(null, 'sv_esc', { job: j.id, step, to: to.map(x => x.id) });
      if (!to.length) continue;
      try { await sendTo(j, d2, to, head); n++; } catch (e) { console.error('sv esc', e.message); }
    }
  } finally { busy = false; }
  return n;
}

/* ---------------- «⏳ محاضرات منتظرة الموافقة» (dashboard) ---------------- */
function list(u) {
  AC().ensure(); const ids = L.batchIds(u), T = Date.now();
  const rows = all(`SELECT j.*, b.code FROM ac_jobs j LEFT JOIN batches b ON b.id=j.batch_id WHERE j.status IN ('pending','working') AND j.kind IN ('svsend','nofile','clean')${ids ? ` AND (j.batch_id IN (${(ids.length ? ids : [0]).join(',')}) OR j.data LIKE '%"esc_to"%')` : ''} ORDER BY j.id`);
  const out = [];
  for (const j of rows) { const d = parse(j); if (ids && !ids.includes(j.batch_id) && !(d.esc_to || []).map(Number).includes(Number(u.id))) continue;
    const f = j.lfile_id ? one('SELECT id, title, doc_ok FROM lfiles WHERE id=?', j.lfile_id) : null, nb = d.d || {};
    const files = j.kind === 'svsend' ? shown(d).map((x, i) => ({ i, label: x.label, name: x.name })) : j.kind === 'nofile' ? (nb.rq_files || []).map((x, i) => ({ i, label: `📎 ملف ${i + 1}`, name: x.name })) : [];
    const sup = (j.kind === 'clean' && ['follower', 'both'].includes(d.to) ? [...AC().followers(j.batch_id), ...(d.to === 'both' ? AC().deciders(j.batch_id) : [])] : AC().deciders(j.batch_id)).map(x => uname(x.id)).filter(Boolean);
    out.push({ id: j.id, kind: j.kind, batch: j.code, title: titleOf(j, d), doctor: uname(j.kind === 'svsend' ? d.doctor_id : j.kind === 'nofile' ? nb.doctor_id : f && f.doc_ok) || null,
      by: j.kind === 'clean' ? 'فريق المتابعة' : uname(d.by), at: j.created_at, since: d.asked_at || j.created_at, mins: Math.round((T - (d.asked_at || j.created_at)) / 60e3),
      step: j.kind === 'svsend' && d.step === 'prep' ? 'prep' : 'wait', sup, esc_at: d.esc_quiet ? null : d.esc_at || null, esc: (d.esc_to || []).map(uname).filter(Boolean),
      hits: ((d.scan || {}).hits || []).length, scan: d.scan && d.scan.ok ? scanLine(d.scan) : '', files, lfile_id: j.lfile_id || null, guide: !!d.guide_id,
      stage: j.kind === 'clean' && d.two ? (d.two === 2 ? `مستني التأكيد التاني${d.second && d.second.name ? ` (الأول: ${d.second.name})` : ''}` : 'مستني التأكيد الأول') : null /* v2.53 */, can: AC().canDecide(u, j) && !(d.two === 2 && d.second && Number(d.second.by) === Number(u.id)), mine: Number(d.by) === Number(u.id), note: j.kind === 'svsend' ? (d.b || {}).doc_note || null : nb.doc_note || null });
  }
  return out;
}
function fileOf(u, jid, i) {
  const j = one("SELECT * FROM ac_jobs WHERE id=? AND kind IN ('svsend','nofile')", jid); if (!j) throw err('مش موجودة', 404); const d = parse(j), ids = L.batchIds(u);
  if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) throw err('مش مسموح', 403);
  if (ids && !ids.includes(j.batch_id) && !(d.esc_to || []).map(Number).includes(Number(u.id)) && Number(d.by) !== Number(u.id)) throw err('الدفعة دي مش بتاعتك', 403);
  const fl = j.kind === 'svsend' ? shown(d) : ((d.d || {}).rq_files || []), x = load(fl[Number(i) || 0]); if (!x) throw err('الملف مش موجود', 404); return x;
}

module.exports = { nextFollowerFor: skip => nextFollower(skip), on, needs, isBoss, hold, prep, ask, decide, cancel, escTick, list, fileOf, scanBuf, scanList, scanLine, scanWarn, needSure, waitMin, _shown: shown };
