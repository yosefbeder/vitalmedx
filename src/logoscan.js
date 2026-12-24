'use strict';
// v2.48 «🧽 فحص اللوجو في المحاضرات القديمة»: before this version the logo check of a PDF looked at ~12 small pages only, so a logo on another page
// could reach the doctor (lecture #327). Once, after the update, every lecture already sent is checked again, EVERY page, in the background:
//  · the owner gets the number of lectures + pages + the expected cost first, and starts it (all, or the last 60 days only)
//  · something found → a clean copy is made by itself (the old files are kept next to it), the doctor who hasn't delivered yet gets the new file
//  · then one list per batch to its supervisor + batch follower: the slides it was on (look at the video there), and «⬆️ بدّل على نيرديو»
//    (the clean file goes up in the same place with the same name, the old one is hidden, never deleted)
const fs = require('node:fs'), path = require('node:path');
const D = require('./db');
const { one, all, run } = D;
const bot = () => require('./bot');
const G = () => require('./guide');
const CL = () => require('./claude');
const KEY = 'logoscan', RECENT_DAYS = 60, GAP_MS = Number(process.env.VMX_LOGOSCAN_GAP ?? 4000);

function ensure() {
  D.cur().exec(`CREATE TABLE IF NOT EXISTS logo_scan(lecture_id INTEGER PRIMARY KEY, status TEXT NOT NULL DEFAULT 'wait', batch_id INTEGER, target TEXT, kind TEXT,
    pages INTEGER, hits TEXT, look TEXT, report TEXT, backup TEXT, doc_sent INTEGER, nx TEXT, nx_at INTEGER, nx_by INTEGER, cost REAL, tries INTEGER NOT NULL DEFAULT 0, at INTEGER)`);
}
const state = () => { try { return JSON.parse(D.setting(KEY) || '{}') || {}; } catch { return {}; } };
const save = s => run("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", KEY, JSON.stringify(s));
const admins = () => all("SELECT id, tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL");
const J = (v, d) => { try { return JSON.parse(v || '') ?? d; } catch { return d; } };
const pl = a => (a.length > 12 ? `${a.slice(0, 12).join('، ')} …` : a.join('، '));

// the file of a lecture as the doctor got it: «Lecture + Questions» → its slides (orig.pdf, the questions are ours), an older guide → the doctor's copy, else the lecture file
function targetOf(l) {
  try { const g = l.guide_id ? G().get(l.guide_id) : null;
    if (g && g.status === 'done') { const orig = g.dir && path.join(g.dir, 'orig.pdf'); if (G().isQ(g) && orig && fs.existsSync(orig)) return { kind: 'orig', file: orig, g, name: 'lecture.pdf', mime: 'application/pdf' };
      if (g.doc_path && fs.existsSync(g.doc_path)) return { kind: 'doc', file: g.doc_path, g, name: 'lecture.pdf', mime: 'application/pdf' }; } } catch { /* no guides table */ }
  if (l.lec_path && fs.existsSync(l.lec_path)) return { kind: 'lec', file: l.lec_path, name: l.lec_name || path.basename(l.lec_path), mime: l.lec_mime || '' };
  return null;
}
const lectures = days => { try { return all(`SELECT * FROM lectures WHERE (lec_path IS NOT NULL OR guide_id IS NOT NULL)${days ? ' AND sent_at>=?' : ''} ORDER BY id DESC`, ...(days ? [Date.now() - days * 864e5] : [])); } catch { return []; } };
const acName = () => { try { const a = D.academy(D.aid()); return a && D.academies().length > 1 ? ` · ${a.name}` : ''; } catch { return ''; } };
async function pagesOf(t) {
  const head = (() => { try { const fd = fs.openSync(t.file, 'r'), b = Buffer.alloc(4); fs.readSync(fd, b, 0, 4, 0); fs.closeSync(fd); return b.toString('binary'); } catch { return ''; } })();
  if (head === '%PDF') { const info = await new Promise(ok => require('./heavy').exec('pdfinfo', [t.file], { timeout: 30e3, encoding: 'utf8' }, (e, out) => ok(e ? '' : out))); return Number((/Pages:\s+(\d+)/.exec(info) || [])[1] || 0) || 20; }
  if (head.startsWith('PK')) { try { const z = require('./xlsx').unzip(fs.readFileSync(t.file)), n = Object.keys(z).filter(k => /^ppt\/slides\/slide\d+\.xml$/.test(k)).length; return n || 15; } catch { return 15; } }
  return 1;
}
// what it will cost: ~1000 tokens in + 50 out a page (the page picture + its share of the question), + ~5000 / 300 a file (its small pictures + the second look)
function price(pages, files) { const [pi, po] = CL().priceOf((CL().aiCfg() || {}).model); const usd = (pages * 1000 + files * 5000) * pi / 1e6 + (pages * 50 + files * 300) * po / 1e6, rate = Number(D.setting('usd_egp') || 55);
  return { usd: Math.round(usd * 10) / 10, egp: Math.round(usd * rate), hours: Math.max(1, Math.round(files * 50 / 3600)) }; }
async function estimate(days = 0) {
  let files = 0, pages = 0; const seen = new Set();
  for (const l of lectures(days)) { const t = targetOf(l); if (!t || seen.has(t.file)) continue; seen.add(t.file); files++; pages += await pagesOf(t); }
  return { lectures: files, pages, ...price(pages, files) };
}

// after the update: the owner is asked once (per academy), with the numbers
async function offer() {
  ensure(); const st = state(); if (st.state) return st; if (!CL().enabled()) return st;
  const all0 = await estimate(0); if (!all0.lectures) { save({ state: 'none', at: Date.now() }); return state(); }
  const recent = await estimate(RECENT_DAYS), s = { state: 'offered', at: Date.now(), est: { all: all0, recent } }; save(s);
  const kb = { inline_keyboard: [[{ text: `✅ افحص كله (${all0.lectures} محاضرة)`, callback_data: 'lsc:go:0' }], ...(recent.lectures && recent.lectures < all0.lectures ? [[{ text: `🗓 آخر ${RECENT_DAYS} يوم بس (${recent.lectures} محاضرة)`, callback_data: `lsc:go:${RECENT_DAYS}` }]] : []), [{ text: '⏸ مش دلوقتي', callback_data: 'lsc:no' }]] };
  const text = `🧽 فحص اللوجو في المحاضرات القديمة${acName()}\nمن التحديث ده المنصة بتفحص كل صفحة في الملف قبل الدكتور (قبل كده كانت بتبص على عينة صفحات بس، وعلشان كده لوجو محاضرة 327 عدّى).\n\nأفحص المحاضرات اللي اتبعتت قبل كده؟\n• كله: ${all0.lectures} محاضرة · ${all0.pages} صفحة · حوالي ${all0.usd}$ (≈ ${all0.egp} جنيه) · حوالي ${all0.hours} ساعة\n${recent.lectures && recent.lectures < all0.lectures ? `• آخر ${RECENT_DAYS} يوم بس: ${recent.lectures} محاضرة · ${recent.pages} صفحة · حوالي ${recent.usd}$ (≈ ${recent.egp} جنيه)\n` : ''}\nبيشتغل في الخلفية، والملفات الجديدة ليها الأولوية.\nأي ملف يطلع فيه حاجة: بتتعمله نسخة نضيفة لوحده (والقديمة بتتحفظ)، والدكتور اللي لسه ماسلّمش يوصله الجديد، وفي الآخر كل مشرف يوصله قايمة دفعته بزرار «⬆️ بدّل على نيرديو».`;
  for (const a of admins()) await bot().send(a.tg_id, text, { reply_markup: kb }).catch(() => null);
  return state();
}
function start(u, days = 0) {
  ensure(); const st = state(); if (st.state === 'running') return st;
  if (!CL().enabled()) throw Object.assign(new Error('الفحص محتاج مسؤول المراجعة يكون شغال (الإعدادات)'), { status: 400 });
  let n = 0; const ids = new Set(all('SELECT lecture_id FROM logo_scan').map(r => r.lecture_id));
  for (const l of lectures(Number(days) || 0)) { if (ids.has(l.id)) continue; run("INSERT INTO logo_scan(lecture_id, status, batch_id, at) VALUES(?, 'wait', ?, ?)", l.id, l.batch_id, Date.now()); n++; }
  save({ ...st, state: 'running', days: Number(days) || 0, started_at: Date.now(), by: u ? u.id : null, added: n, pause_until: null, done_at: null, told: null });
  D.audit && D.audit(u ? u.id : null, 'logoscan_start', { days: Number(days) || 0, lectures: n }); kick(); return state();
}
function stop(u) { ensure(); const st = state(); if (st.state !== 'running') return st; save({ ...st, state: 'stopped', stopped_at: Date.now(), stopped_by: u ? u.id : null }); return state(); }

const RUN = new Set();
// called every minute (jobs tick, per academy): asks once, then keeps the scan going (one loop per academy, never two)
function kick() {
  ensure(); const st = state(), aid = D.aid();
  if (!st.state) { if (!RUN.has('o' + aid) && !process.env.VMX_NO_LOGOSCAN_OFFER) { RUN.add('o' + aid); setTimeout(() => D.withAcademy(aid, () => offer()).catch(e => console.error('logoscan offer', e.message)).finally(() => RUN.delete('o' + aid)), 3000); } return; }
  if (st.state !== 'running' || RUN.has(aid) || (st.pause_until && st.pause_until > Date.now())) return;
  RUN.add(aid); setImmediate(() => D.withAcademy(aid, () => loop()).catch(e => console.error('logoscan', e.message)).finally(() => RUN.delete(aid)));
}
const busy = () => { try { return !!one("SELECT 1 x FROM ac_jobs WHERE kind='clean' AND status='pending' AND created_at>?", Date.now() - 5 * 60e3) || !!one("SELECT 1 x FROM ai_wait LIMIT 1"); } catch { return false; } };
async function loop() {
  for (;;) {
    const st = state(); if (st.state !== 'running') return;
    if (require('./autocoord').aiHeld && require('./autocoord').aiHeld()) { save({ ...st, pause_until: Date.now() + 30 * 60e3, paused: 'ai' }); return; }
    const r = one("SELECT * FROM logo_scan WHERE status='wait' ORDER BY COALESCE(tries,0), lecture_id DESC LIMIT 1"); // the newest first; one tried again goes after the rest
    if (!r) { await finish(); return; }
    let res; try { res = await scanOne(r.lecture_id); } catch (e) { console.error('logoscan one', r.lecture_id, e.message); mark(r.lecture_id, 'error', { report: ['⚠️ ' + String(e.message).slice(0, 200)] }); }
    if (res && res.aiDown) { save({ ...state(), pause_until: Date.now() + 30 * 60e3, paused: 'ai' }); return; }
    await new Promise(ok => setTimeout(ok, busy() ? GAP_MS * 5 : GAP_MS)); // new files first
  }
}
function mark(lid, status, x = {}) {
  const cur = one('SELECT * FROM logo_scan WHERE lecture_id=?', lid);
  if (!cur) run("INSERT INTO logo_scan(lecture_id, status, at) VALUES(?, 'wait', ?)", lid, Date.now());
  const f = { status, at: Date.now(), ...x }; for (const k of ['hits', 'look', 'report', 'backup', 'nx']) if (f[k] !== undefined && typeof f[k] !== 'string') f[k] = JSON.stringify(f[k]);
  const ks = Object.keys(f); run(`UPDATE logo_scan SET ${ks.map(k => `${k}=?`).join(', ')} WHERE lecture_id=?`, ...ks.map(k => f[k]), lid);
}
// one lecture: its file looked at, every page; something found → the clean copy everywhere it's used
async function scanOne(lid) {
  const l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l) { mark(lid, 'skip', { report: ['المحاضرة اتمسحت'] }); return {}; }
  const t = targetOf(l); if (!t) { mark(lid, 'skip', { batch_id: l.batch_id, report: ['مفيش ملف للمحاضرة دي'] }); return {}; }
  // the same file in two lectures (one guide): looked at once
  const twin = one("SELECT * FROM logo_scan WHERE target=? AND lecture_id<>? AND status IN ('clean','fixed','look')", t.file, lid);
  if (twin) { mark(lid, twin.status === 'fixed' ? 'fixed' : twin.status, { batch_id: l.batch_id, target: t.file, kind: t.kind, pages: twin.pages, hits: twin.hits, look: twin.look, report: twin.report, backup: twin.backup, nx: JSON.stringify(nxOf(l)) }); return {}; }
  const b = one('SELECT * FROM batches WHERE id=?', l.batch_id) || {}, meter = {};
  const ctx = { uni: b.university_id || null, batch_id: l.batch_id, ref: 'l' + lid, noSeen: true, keepPages: true, maxAsk: 12, meta: { kind: 'logoscan', what: 'فحص اللوجو في المحاضرات القديمة', meter } };
  const r = await require('./clean').cleanFile(fs.readFileSync(t.file), t.name, t.mime, ctx);
  const p = (r && r.pages) || {};
  if (!r) { mark(lid, 'error', { batch_id: l.batch_id, report: ['⚠️ مقدرتش أقرا الملف'] }); return {}; }
  if (p.total > 0 && !p.seen && (p.failed || []).length) return { aiDown: true }; // nothing could be looked at (the key stopped): tried again later, nothing changed
  { const cur = one('SELECT tries FROM logo_scan WHERE lecture_id=?', lid) || {}; if ((p.failed || []).length && !r.changed && (cur.tries || 0) < 2) { run('UPDATE logo_scan SET tries=COALESCE(tries,0)+1, at=? WHERE lecture_id=?', Date.now(), lid); return { retry: true }; } } // a few pages not looked at (busy): once more later
  const base = { batch_id: l.batch_id, target: t.file, kind: t.kind, pages: p.total || null, hits: p.every ? ['every'] : (p.hits || []), look: [...new Set([...(p.look || []), ...(p.failed || [])])].sort((a, c) => a - c), report: (r && r.report) || [], cost: meter.cost || 0 };
  if (!r.changed || r.found === false) { mark(lid, base.look.length || r.unsure ? 'look' : 'clean', base); return {}; } // the author's name alone: nothing to fix
  const fx = await fix(l, t, r);
  mark(lid, 'fixed', { ...base, backup: fx.backup, doc_sent: fx.docSent.includes(lid) ? 1 : 0, nx: JSON.stringify(nxOf(one('SELECT * FROM lectures WHERE id=?', lid))) });
  for (const o of fx.lecs.filter(x => x.id !== lid)) { if (!one('SELECT 1 x FROM logo_scan WHERE lecture_id=?', o.id)) run("INSERT INTO logo_scan(lecture_id, status, at) VALUES(?, 'wait', ?)", o.id, Date.now()); mark(o.id, 'fixed', { ...base, cost: 0, backup: fx.backup, doc_sent: fx.docSent.includes(o.id) ? 1 : 0, nx: JSON.stringify(nxOf(one('SELECT * FROM lectures WHERE id=?', o.id))) }); }
  if (D.audit) for (const o of fx.lecs.length ? fx.lecs : [l]) D.audit(null, 'logoscan_fixed', { lecture: o.id, kind: t.kind, hits: base.hits, look: base.look });
  return { fixed: true };
}
// the clean copy: the lecture's slides → the doctor's + the platform's files made again (no AI); the doctor's file of each lecture using it; the old ones kept
async function fix(l, t, r) {
  const stamp = Date.now(), bk = {}, keep = f => { if (!f || !fs.existsSync(f)) return null; const b = f.replace(/(\.[a-z0-9]+)?$/i, m => `.before-logo${m || ''}`); if (!fs.existsSync(b)) fs.copyFileSync(f, b); return b; };
  if (t.kind === 'orig' || t.kind === 'doc') { const g = t.g; bk.doc = keep(g.doc_path); bk.pub = keep(g.pub_path);
    if (t.kind === 'orig') { bk.orig = keep(t.file); fs.writeFileSync(t.file, r.buf); await G().remake(g.id); }
    else { fs.writeFileSync(g.doc_path, r.buf); await G().rebrand(G().get(g.id)); } }
  const lecs = t.g ? all('SELECT * FROM lectures WHERE guide_id=?', t.g.id) : [l], docSent = [], title = n => require('./clean').cleanTitle(n || '');
  for (const x of lecs) {
    let out = null;
    if (t.g) { const dO = G().docOut(G().get(t.g.id), title(x.name)); if (dO) out = { buf: dO.buf, name: dO.name, mime: dO.mime }; }
    else { const ext = r.ext || (String(x.lec_name || '').split('.').pop() || 'pdf'); out = { buf: r.buf, name: String(x.lec_name || 'lecture').replace(/\.[^.]+$/, '') + '.' + ext, mime: r.mime || x.lec_mime }; }
    if (!out) continue;
    const dir = x.lec_path ? path.dirname(x.lec_path) : path.join(D.DATA_DIR, 'attachments'); fs.mkdirSync(dir, { recursive: true });
    const np = path.join(dir, `lec-${x.id}-clean-${stamp}.${String(out.name).split('.').pop() || 'pdf'}`); fs.writeFileSync(np, out.buf);
    bk['lec' + x.id] = { path: x.lec_path || null, name: x.lec_name || null, mime: x.lec_mime || null, file: x.lec_file || null };
    run('UPDATE lectures SET lec_path=?, lec_name=?, lec_mime=?, lec_file=NULL WHERE id=?', np, out.name, out.mime, x.id); // the old Telegram copy is never sent again
    // the doctor who hasn't delivered yet: the new file (nothing about why: doctors never read about the university)
    if (!x.video_at && !x.settlement_id && (x.sent_at || 0) > Date.now() - 45 * 864e5) { const du = one("SELECT tg_id FROM users WHERE id=? AND active=1 AND role='doctor'", x.doctor_id); // still working on it (not an old one left behind)
      if (du && du.tg_id) { const s = await bot().sendFile('sendDocument', 'document', du.tg_id, out.buf, out.name, `📎 نسخة محدّثة من ملف المحاضرة #${x.id}\n${title(x.name)}\nاشرح من النسخة دي بدل اللي قبلها 🙏`, out.mime).catch(() => null);
        if (s && s.document) { run('UPDATE lectures SET lec_file=? WHERE id=?', s.document.file_id, x.id); docSent.push(x.id); } } }
  }
  return { backup: bk, docSent, lecs };
}
// on Nerdio: the platform's own upload can be replaced by the button; a lecture marked «اترفعت» by hand → by hand
function nxOf(l) {
  if (!l) return { state: 'none' }; let x = null; try { x = require('./nerdio').nxFileOf(l.id); } catch { /* */ }
  if (x) return { state: 'need', id: x.id };
  if (l.uploaded_at) return { state: 'manual' };
  return { state: 'none' };
}
async function nxReplace(u, lid) {
  ensure(); const r = one('SELECT * FROM logo_scan WHERE lecture_id=?', lid); if (!r || r.status !== 'fixed') throw Object.assign(new Error('المحاضرة دي مش في قايمة اللي اتنضفوا'), { status: 404 });
  canBatch(u, r.batch_id); const nx = J(r.nx, {}); if (nx.state === 'done') return { ok: true, already: true };
  const x = await require('./nerdio').replaceFile(lid, u ? u.id : null);
  mark(lid, 'fixed', { nx: JSON.stringify({ state: 'done', title: x.title, hidden: x.hidden }), nx_at: Date.now(), nx_by: u ? u.id : null }); return { ok: true, ...x };
}
function canBatch(u, bid) { if (!u) return; if (u.role === 'admin') return; const ids = require('./logic').batchIds(u); if (!['supervisor', 'coordinator'].includes(u.role) || (ids && !ids.includes(bid))) throw Object.assign(new Error('مش مسموح'), { status: 403 }); }

// the end: one list per batch (supervisor + batch follower), and the owner's summary
const ROW = r => { const l = one('SELECT id, name, video_at, uploaded_at FROM lectures WHERE id=?', r.lecture_id) || { id: r.lecture_id, name: '' }, hits = J(r.hits, []), look = J(r.look, []), nx = J(r.nx, {}), unit = r.kind === 'orig' || /\.pptx?$/i.test(String(r.target || '')) ? 'سلايد' : 'صفحة';
  const parts = [`• #${l.id} «${require('./clean').cleanTitle(l.name || '')}»`];
  if (r.status === 'fixed') parts.push(hits[0] === 'every' ? 'كان فيه لوجو في كل الصفحات ✓ اتنضفت' : hits.length ? `كان فيه لوجو في ${unit} ${pl(hits)} ✓ اتنضفت` : 'كان فيه اسم الجامعة ✓ اتنضفت');
  if (look.length) parts.push(`⚠️ بص بنفسك على ${unit} ${pl(look)}`); else if (r.status === 'look') parts.push('⚠️ مقدرتش أفحصه كله: قلّبه بنفسك');
  if (r.status === 'fixed') { if (l.video_at && hits.length) parts.push(`🎥 بص على الفيديو عند ${hits[0] === 'every' ? 'أي سلايد' : `${unit} ${pl(hits)}`}`); if (r.doc_sent) parts.push('📤 الدكتور وصله الجديد');
    parts.push(nx.state === 'need' ? '⬆️ نيرديو: لسه القديم' : nx.state === 'done' ? '⬆️ نيرديو: اتبدّل ✓' : nx.state === 'manual' ? '⬆️ اترفعت بإيد: بدّلها بإيدك' : ''); }
  return parts.filter(Boolean).join(' · '); };
async function finish() {
  const st = state(); if (st.state !== 'running') return; const rows = all("SELECT * FROM logo_scan WHERE status IN ('fixed','look') ORDER BY batch_id, lecture_id DESC");
  const cnt = k => (one('SELECT COUNT(*) n FROM logo_scan WHERE status=?', k) || {}).n || 0, cost = (one('SELECT SUM(cost) c FROM logo_scan') || {}).c || 0;
  save({ ...st, state: 'done', done_at: Date.now(), counts: { clean: cnt('clean'), fixed: cnt('fixed'), look: cnt('look'), skip: cnt('skip'), error: cnt('error') }, cost });
  const byB = new Map(); for (const r of rows) { if (!byB.has(r.batch_id)) byB.set(r.batch_id, []); byB.get(r.batch_id).push(r); }
  for (const [bid, rs] of byB) await tellBatch(bid, rs).catch(e => console.error('logoscan tell', e.message));
  const c = state().counts, rate = Number(D.setting('usd_egp') || 55);
  const text = `🧽 فحص اللوجو في المحاضرات القديمة خلص${acName()}\n✅ نضيفة: ${c.clean}\n🧽 لقيت فيها حاجة واتنضفت: ${c.fixed}\n⚠️ محتاجة حد يبص عليها: ${c.look}${c.error ? `\n❗ ماتفحصتش (خطأ): ${c.error}` : ''}${c.skip ? `\n— من غير ملف: ${c.skip}` : ''}\n💵 التكلفة: حوالي ${Math.round(cost * 100) / 100}$ (≈ ${Math.round(cost * rate)} جنيه)\n\n${byB.size ? `قايمة كل دفعة وصلت لمشرفها ومتابعها (فيها زرار «⬆️ بدّل على نيرديو»). وكمان في الداشبورد ← الإعدادات ← الجامعات والدفعات.` : 'مفيش ولا محاضرة فيها حاجة 👌'}`;
  for (const a of admins()) await bot().send(a.tg_id, text).catch(() => null);
}
async function tellBatch(bid, rs) {
  const b = one('SELECT code FROM batches WHERE id=?', bid) || {};
  for (let i = 0; i < rs.length; i += 20) { const part = rs.slice(i, i + 20), need = part.filter(r => J(r.nx, {}).state === 'need');
    const text = `🧽 فحص اللوجو في المحاضرات القديمة · دفعة ${b.code || bid}${rs.length > 20 ? ` (${i / 20 + 1})` : ''}\nالمنصة فحصت كل صفحة في المحاضرات اللي اتبعتت قبل كده:\n\n${part.map(ROW).join('\n')}\n\n${need.length ? 'دوس «⬆️ بدّل» علشان النسخة النضيفة تترفع على نيرديو مكان القديمة (القديمة بتتخفى، مش بتتمسح).' : ''}`;
    const kb = [...need.map(r => [{ text: `⬆️ بدّل #${r.lecture_id} على نيرديو`, callback_data: `lsc:nx:${r.lecture_id}` }]), ...(need.length > 1 ? [[{ text: `⬆️ بدّل الكل (${need.length})`, callback_data: `lsc:nxb:${bid}` }]] : []), ...part.filter(r => J(r.look, []).length).slice(0, 6).map(r => [{ text: `📎 ابعتلي ملف #${r.lecture_id}`, callback_data: `lsc:f:${r.lecture_id}` }])];
    await require('./autocoord').tellAll(bid, text.slice(0, 4000), kb.length ? { inline_keyboard: kb } : null); }
}
async function nxBatch(u, bid) { const rs = all("SELECT lecture_id, nx FROM logo_scan WHERE status='fixed' AND batch_id=?", bid).filter(r => J(r.nx, {}).state === 'need'); let ok = 0; const bad = [];
  for (const r of rs) { try { await nxReplace(u, r.lecture_id); ok++; } catch (e) { bad.push(`#${r.lecture_id}: ${e.message}`); } } return { ok, bad }; }

// the buttons (Telegram)
async function onCb(q, u) {
  const [, k, id] = String(q.data).split(':'), B = bot();
  try {
    if (k === 'go' || k === 'no') { if (u.role !== 'admin') return B.answer(q, 'للأدمن بس');
      if (k === 'no') { const st = state(); if (st.state === 'offered') save({ ...st, state: 'declined', declined_at: Date.now() }); await B.answer(q, 'تمام'); await B.editKeyboard(q, []).catch(() => null); return B.send(q.message.chat.id, '⏸ تمام. تقدر تبدأه في أي وقت من الداشبورد ← الإعدادات ← الجامعات والدفعات ← «🧽 فحص اللوجو في المحاضرات القديمة».'); }
      const st = start(u, Number(id) || 0); await B.answer(q, 'بدأ ✓'); await B.editKeyboard(q, []).catch(() => null);
      return B.send(q.message.chat.id, `🧽 بدأ الفحص: ${st.added} محاضرة${Number(id) ? ` (آخر ${Number(id)} يوم)` : ''}. هيشتغل في الخلفية، وأول ما يخلص هيوصلك الملخص 🙏`); }
    if (k === 'nx') { await B.answer(q, '⏳ بيترفع…'); const r = await nxReplace(u, Number(id)); await B.editKeyboard(q, (q.message.reply_markup && q.message.reply_markup.inline_keyboard || []).filter(row => !row.some(b => b.callback_data === q.data))).catch(() => null);
      return B.send(q.message.chat.id, r.already ? `✓ محاضرة #${id} اتبدّلت قبل كده` : `✓ النسخة النضيفة من #${id} اترفعت على نيرديو مكان القديمة${r.hidden ? ' والقديمة اتخفت' : '\n⚠️ بس القديمة ماتخفتش: اخفيها بإيدك من نيرديو'}`); }
    if (k === 'nxb') { canBatch(u, Number(id)); await B.answer(q, '⏳ بيترفعوا…'); const r = await nxBatch(u, Number(id)); await B.editKeyboard(q, []).catch(() => null);
      return B.send(q.message.chat.id, `✓ اترفع ${r.ok} ملف نضيف على نيرديو مكان القديم${r.bad.length ? `\n⚠️ ماتبدّلش:\n${r.bad.join('\n')}` : ''}`); }
    if (k === 'f') { const r = one('SELECT batch_id FROM logo_scan WHERE lecture_id=?', Number(id)); if (!r) return B.answer(q, 'مش موجودة'); canBatch(u, r.batch_id); const l = one('SELECT * FROM lectures WHERE id=?', Number(id)); await B.answer(q);
      if (!l || !l.lec_path || !fs.existsSync(l.lec_path)) return B.send(q.message.chat.id, 'الملف مش موجود'); return B.sendFile('sendDocument', 'document', q.message.chat.id, fs.readFileSync(l.lec_path), l.lec_name || 'lecture.pdf', `📎 ملف المحاضرة #${l.id} (اللي مع الدكتور دلوقتي)`, l.lec_mime); }
    return B.answer(q);
  } catch (e) { return B.answer(q, String(e.message).slice(0, 180)); }
}
// the dashboard
function view(u) {
  ensure(); const st = state(), ids = u.role === 'admin' ? null : require('./logic').batchIds(u);
  const rows = all("SELECT s.*, l.name, l.video_at, b.code FROM logo_scan s LEFT JOIN lectures l ON l.id=s.lecture_id LEFT JOIN batches b ON b.id=s.batch_id WHERE s.status IN ('fixed','look','error') ORDER BY s.batch_id, s.lecture_id DESC")
    .filter(r => !ids || ids.includes(r.batch_id)).map(r => ({ lecture_id: r.lecture_id, name: require('./clean').cleanTitle(r.name || ''), batch: r.code, batch_id: r.batch_id, status: r.status, kind: r.kind, pages: r.pages, hits: J(r.hits, []), look: J(r.look, []), report: J(r.report, []), doc_sent: !!r.doc_sent, video: !!r.video_at, nx: J(r.nx, {}), at: r.at }));
  const cnt = {}; for (const r of all('SELECT status, COUNT(*) n FROM logo_scan GROUP BY status')) cnt[r.status] = r.n;
  const out = { state: st.state || null, counts: cnt, rows, started_at: st.started_at || null, done_at: st.done_at || null, days: st.days || 0, paused: st.pause_until && st.pause_until > Date.now() ? st.paused || 'wait' : null };
  if (u.role === 'admin') { out.est = st.est || null; out.cost = (one('SELECT SUM(cost) c FROM logo_scan') || {}).c || 0; }
  return out;
}
module.exports = { ensure, state, offer, estimate, start, stop, kick, loop, scanOne, fix, targetOf, nxReplace, nxBatch, onCb, view, finish, mark };
