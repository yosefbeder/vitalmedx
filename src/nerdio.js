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
  db.exec(`CREATE TABLE IF NOT EXISTS nerdio_subj(module_id INTEGER NOT NULL, subject_id INTEGER NOT NULL, nerdio_subject TEXT NOT NULL, PRIMARY KEY(module_id, subject_id));
    CREATE TABLE IF NOT EXISTS nerdio_jobs(id INTEGER PRIMARY KEY, lecture_id INTEGER NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'pending', tries INTEGER NOT NULL DEFAULT 0, error TEXT, payload TEXT, msg_ids TEXT, created_at INTEGER NOT NULL, sent_at INTEGER);`);
}
const NX = () => require('./nerdiomcp');
const cfg = () => ({ on: setting('nerdio_on') === '1', chan: setting('nerdio_chan') || '', url: process.env.NERDIO_URL || setting('nerdio_url') || '', since: Number(setting('nerdio_since') || 0), mcp: NX().connected() });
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
    has: { video: true, questions: !!(l.q_file && !l.no_q), summary: !!l.sum_path }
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
async function courseFor(m) {
  if (m.nerdio_course_id) return m.nerdio_course_id;
  const LD = require('./leaders'), want = m.nerdio_module || require('./clean').cleanTitle(m.name), cs = await NX().courses();
  const exact = cs.filter(c => NX().norm(c.title) === NX().norm(want)); let pick = exact.length === 1 ? exact[0] : null;
  if (!pick) { const r = cs.map(c => ({ ...c, s: LD.similarity(want, c.title) })).sort((a, b) => b.s - a.s); if (r[0] && r[0].s >= 0.8 && (!r[1] || r[1].s < r[0].s - 0.1)) pick = r[0]; }
  if (!pick) throw Object.assign(new Error(`اختار كورس نيرديو لموديول «${m.name}» مرة واحدة من «🔗 نيرديو»`), { mapping: true });
  run('UPDATE modules SET nerdio_course_id=?, nerdio_module=COALESCE(nerdio_module,?) WHERE id=?', pick.id, pick.title, m.id); return pick.id;
}
async function pushMcp(j, l, p, fail, forceCourse) {
  const m = one('SELECT * FROM modules WHERE id=?', l.module_id), done = (() => { try { return JSON.parse(j.msg_ids || '{}') || {}; } catch { return {}; } })(), tmp = [];
  const save = () => run('UPDATE nerdio_jobs SET msg_ids=? WHERE id=?', JSON.stringify(done), j.id);
  try {
    const courseId = forceCourse || await courseFor(m), kind = p.kind === 'review' ? 'review' : p.part;
    const { section } = await ensureSec(courseId, kind, p.subject), have = new Set(((section.content || []).map(x => `${x.type}:${x.title}`)));
    done.course = courseId; done.section = section.id; save();
    const items = [['video', 'VIDEO', p.title, () => NX().tgToFile(l.video_file, '.mp4'), 'video/mp4', 'lecture.mp4']];
    if (p.has.questions) items.push(['questions', 'PDF', `MCQ ${p.title}`, () => NX().tgToFile(l.q_file, '.pdf'), 'application/pdf', 'mcq.pdf']);
    if (p.has.summary && require('node:fs').existsSync(l.sum_path)) items.push(['summary', 'PDF', `Notes ${p.title}`, async () => l.sum_path, 'application/pdf', 'notes.pdf']);
    for (const [k, type, title, get, mime, fname] of items) {
      if (done[k] || have.has(`${type}:${title}`)) { done[k] = done[k] || 'exists'; continue; }
      let f; try { f = await get(); } catch (e) { if (k === 'video' && (e.status === 413 || /20 ميجا|too big/i.test(e.message))) { done.video_skipped = 'الفيديو أكبر من 20 ميجا: يترفع بإيدك لحد ما سيرفر تليجرام المحلي يشتغل'; save(); continue; } throw e; }
      if (f !== l.sum_path) tmp.push(f);
      done[k] = await NX().uploadContent({ courseId, sectionId: section.id, title, type, file: f, mime, filename: `${p.title.replace(/[^\w\- ]+/g, '').slice(0, 60) || 'lecture'} - ${fname}` }); save();
    }
    if (done.video_skipped) run('UPDATE nerdio_jobs SET error=? WHERE id=?', '⚠️ ' + done.video_skipped, j.id);
    j._done = done; return true;
  } catch (e) { return fail(e.message); } finally { for (const f of tmp) try { require('node:fs').unlinkSync(f); } catch { /* gone */ } }
}
const ensureSec = (...a) => NX().ensureSection(...a);
// 🧪 test: push one approved lecture to a chosen course (e.g. «اختبار الداشبورد») without touching the module mapping
async function testUpload(lid, courseId, subject) {
  ensure(); if (!NX().connected()) throw Object.assign(new Error('اربط نيرديو الأول'), { status: 400 });
  const l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l || !l.video_file) throw Object.assign(new Error('المحاضرة مالهاش فيديو'), { status: 400 });
  const p = payload(l); if (subject) p.subject = String(subject).trim().slice(0, 120); if (!p.subject) throw Object.assign(new Error('المحاضرة مالهاش مادة'), { status: 400 });
  let msg = null; const jj = { id: null, msg_ids: '{}' }; const ok = await pushMcp(jj, l, p, async m => { msg = m; return false; }, courseId);
  if (!ok) throw Object.assign(new Error(msg || 'الرفع فشل'), { status: 502 }); return { ok: true, payload: p, done: jj._done || {} };
}
async function push(j) {
  ensure(); const c = cfg(), l = one('SELECT * FROM lectures WHERE id=?', j.lecture_id); if (!l) return run("UPDATE nerdio_jobs SET status='error', error=? WHERE id=?", 'المحاضرة اتمسحت', j.id);
  const fail = async msg => { run("UPDATE nerdio_jobs SET status='error', tries=tries+1, error=? WHERE id=?", msg, j.id); if (j.tries + 1 === 3) await require('./autocoord').tell(l.batch_id, `⚠️ نيرديو: «${l.name}» مارفعتش (${msg}). صلّحها من «🔗 نيرديو» في المنسق الذكي وهتترفع لوحدها.`).catch(() => null); return false; };
  const p = payload(l);
  if (!p.module) return fail('المحاضرة مش متسجلة على موديول');
  if (!p.subject) return fail('المحاضرة مالهاش مادة');
  if (!c.mcp && !c.chan && !c.url) return fail('اربط نيرديو الأول من «🔗 نيرديو»');
  run("UPDATE nerdio_jobs SET status='working', payload=? WHERE id=?", JSON.stringify(p), j.id);
  if (c.mcp) { if (!(await pushMcp(j, l, p, fail))) return false; run("UPDATE nerdio_jobs SET status='sent', sent_at=?, error=? WHERE id=?", Date.now(), j._done && j._done.video_skipped ? '⚠️ ' + j._done.video_skipped : null, j.id); D.audit && D.audit(null, 'nerdio_push', { lecture: l.id, via: 'mcp' }); return true; }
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
async function onApproved(l) { const j = queue(l); if (j && j.status !== 'sent') return push(j); return false; }
const busy = new Set();
async function tick() {
  ensure(); const c = cfg(); if (!c.on) return; const a = D.aid(); if (busy.has(a)) return; busy.add(a);
  try {
  for (const l of all(`SELECT l.* FROM lectures l LEFT JOIN nerdio_jobs j ON j.lecture_id=l.id WHERE j.id IS NULL AND l.video_ok_at IS NOT NULL AND l.video_ok_at>=? AND l.video_file IS NOT NULL AND (COALESCE(l.no_q,0)=1 OR l.q_ok_at IS NOT NULL) LIMIT 20`, c.since || 0)) queue(l);
  run("UPDATE nerdio_jobs SET status='error', error='اتقطع في النص، هيتعاد' WHERE status='working' AND created_at<?", Date.now() - 6 * 3600e3);
  for (const j of all("SELECT * FROM nerdio_jobs WHERE status IN ('pending','error') AND tries<6 ORDER BY id LIMIT 10")) await push(j).catch(e => run("UPDATE nerdio_jobs SET status='error', tries=tries+1, error=? WHERE id=?", e.message, j.id));
  } finally { busy.delete(a); }
}
function overview(bids) {
  ensure(); const c = cfg(), inB = (bids.length ? bids : [0]).join(',');
  const modules = all(`SELECT m.id, m.batch_id, m.name, m.nerdio_module, m.nerdio_course_id, m.status FROM modules m WHERE m.batch_id IN (${inB}) ORDER BY m.batch_id, m.id`);
  const subjects = all(`SELECT DISTINCT l.module_id, s.id subject_id, s.name, ns.nerdio_subject FROM lectures l JOIN subjects s ON s.id=l.subject_id LEFT JOIN nerdio_subj ns ON ns.module_id=l.module_id AND ns.subject_id=s.id WHERE l.batch_id IN (${inB}) AND l.module_id IS NOT NULL ORDER BY s.name`);
  const jobs = all(`SELECT j.*, l.name lecture, l.batch_id FROM nerdio_jobs j JOIN lectures l ON l.id=j.lecture_id WHERE l.batch_id IN (${inB}) ORDER BY j.id DESC LIMIT 60`).map(j => ({ ...j, payload: j.payload ? JSON.parse(j.payload) : null }));
  let account = null; try { account = JSON.parse(setting('nerdio_account') || 'null'); } catch { /* none */ }
  const recent = all(`SELECT l.id, l.name, l.batch_id, l.type, d.name doctor, s.name subject, l.video_ok_at FROM lectures l LEFT JOIN users d ON d.id=l.doctor_id LEFT JOIN subjects s ON s.id=l.subject_id WHERE l.batch_id IN (${inB}) AND l.video_file IS NOT NULL ORDER BY COALESCE(l.video_at, l.sent_at) DESC LIMIT 60`);
  let test = null; try { test = JSON.parse(setting('nerdio_test') || 'null'); } catch { /* none */ }
  return { test, recent, on: c.on, chan: c.chan, url: !!c.url, mcp: c.mcp, mcp_url: NX().mcpUrl(), account, redirect: NX().redirectUri(), modules, subjects, jobs };
}
function configure(b) {
  ensure();
  if (b.chan !== undefined) { const v = String(b.chan || '').trim(); if (v && !/^(-100\d{6,}|@[A-Za-z0-9_]{5,})$/.test(v)) throw Object.assign(new Error('رقم القناة لازم يبدأ بـ -100 أو @'), { status: 400 }); set('nerdio_chan', v); }
  if (b.mcp_url !== undefined) { const v = String(b.mcp_url || '').trim(); if (v && !/^https:\/\/[^\s]+$/.test(v)) throw Object.assign(new Error('لينك الـ MCP لازم يبدأ بـ https://'), { status: 400 }); if (v !== NX().mcpUrl()) { set('nerdio_mcp_url', v); NX().disconnect(); } }
  if (b.on !== undefined) { const on = !!b.on; if (on && setting('nerdio_on') !== '1') set('nerdio_since', Date.now()); set('nerdio_on', on ? '1' : '0'); }
  return cfg();
}
function mapModule(id, name, courseId) { ensure(); if (courseId !== undefined) run('UPDATE modules SET nerdio_course_id=? WHERE id=?', courseId || null, id); if (name !== undefined) run('UPDATE modules SET nerdio_module=? WHERE id=?', String(name || '').trim().slice(0, 120) || null, id); }
function mapSubject(mid, sid, name) { ensure(); const n = String(name || '').trim().slice(0, 120); if (n) run('INSERT INTO nerdio_subj(module_id,subject_id,nerdio_subject) VALUES(?,?,?) ON CONFLICT(module_id,subject_id) DO UPDATE SET nerdio_subject=excluded.nerdio_subject', mid, sid, n); else run('DELETE FROM nerdio_subj WHERE module_id=? AND subject_id=?', mid, sid); }
async function retry(id) { ensure(); run("UPDATE nerdio_jobs SET status='pending', tries=0, error=NULL WHERE id=?", id); const j = one('SELECT * FROM nerdio_jobs WHERE id=?', id); if (!j) throw Object.assign(new Error('مش موجود'), { status: 404 }); return push(j); }
async function sendNow(lectureId) { ensure(); const l = one('SELECT * FROM lectures WHERE id=?', lectureId); if (!ready4(l)) throw Object.assign(new Error('المحاضرة لسه متعتمدتش (الفيديو والأسئلة)'), { status: 400 }); run('INSERT OR IGNORE INTO nerdio_jobs(lecture_id,created_at) VALUES(?,?)', l.id, Date.now()); return retry(one('SELECT id FROM nerdio_jobs WHERE lecture_id=?', l.id).id); }
// runs in the background (a video can take minutes, longer than the browser waits)
function startTest(lid, courseId, by, subject) {
  const a = D.aid(), l = one('SELECT name FROM lectures WHERE id=?', lid) || {};
  set('nerdio_test', JSON.stringify({ status: 'working', lecture: l.name, at: Date.now() }));
  D.withAcademy(a, () => testUpload(lid, courseId, subject)).then(r => D.withAcademy(a, () => set('nerdio_test', JSON.stringify({ status: 'done', lecture: l.name, payload: r.payload, done: r.done, at: Date.now() }))), e => D.withAcademy(a, () => set('nerdio_test', JSON.stringify({ status: 'error', lecture: l.name, error: e.message, at: Date.now() }))));
  return { started: true };
}
module.exports = { startTest, testUpload, ensure, cfg, payload, queue, push, onApproved, tick, overview, configure, mapModule, mapSubject, retry, sendNow, caption };
