'use strict';
// v2.46.7 the batch follower's daily work, measured by itself (nothing to tick): every task is a list of things that came in, each with the moment it came in,
// when it was done and by whom. The points of a thing: done at once 100% · in half its time 80% · on its time 60% · late as long again 0% · later → taken off the total
// (at most half a day's worth a day) · the supervisor did it after the follower's time ran out → taken off more. Time = the follower's work hours only.
const D = require('./db'), L = require('./logic');
const { one, all } = D;
const T = (k, label, min) => ({ k, label, min });
const TASKS = [
  T('files', 'خلّص بيانات ملفات الليدرز الجديدة', 120),
  T('decide', 'خلّص القرارات اللي عليك', 240),
  T('pre', 'أكّد الملفات المرسلة في المراجعة الأولية', 240),
  T('late', 'تابع المحاضرات المتأخرة وكلّم الدكاترة', 480),
  T('upload', 'اعتمد اللي وصل وارفع اللي اتعتمد', 360),
  T('autook', 'أكّد اللي اتعتمد تلقائي', 1440),
  T('nxchk', 'اتأكد من المحاضرات اللي اترفعت على نيرديو', 60),
  T('tickets', 'وزّع أسئلة الطلبة على الدكاترة وحل المشاكل', 120),
  T('nxshow', 'ظهّر على نيرديو المحاضرات اللي مش متغيرة', 1440),
  T('gaps', 'راجع المحاضرات الناقصة', 2880),
  T('exams', 'سجّل ميعاد الامتحان لكل مديول شغال', 2520),
  T('post', 'بوست في القناة العامة', 720)
];
const REVIEWS_NOTE = 'المراجعات بيحددها المشرف اللي عليك قبل كل امتحان. كلّمه، ولما تخلص دوس «✅ المراجعات خلصت» من 📅 الامتحانات.';
const inL = a => (a.length ? a.map(Number).join(',') : '0');
const role = id => (id ? (one('SELECT role FROM users WHERE id=?', id) || {}).role : null);
const safe = fn => { try { return fn(); } catch { return []; } };
// every thing of every task for these batches that came in between from and to (t0 = came in, t1 = done or null, sup = the supervisor / admin did it)
function events(bids, from, to) {
  const B = inL(bids), out = {}, push = (k, t0, t1, by, title) => (out[k] ||= []).push({ t0, t1: t1 || null, sup: !!by && ['supervisor', 'admin'].includes(role(by)), title });
  safe(() => { require('./leaders').ensure(); for (const f of all(`SELECT * FROM lfiles WHERE batch_id IN (${B}) AND status<>'draft' AND COALESCE(received_at,0)>=? AND COALESCE(received_at,0)<?`, from, to)) {
    const t1 = [f.team_go_at, f.sup_at, f.doc_at, f.closed_at, f.done_at].filter(Boolean).sort((a, b) => a - b)[0] || null; push('files', f.received_at, t1, t1 && t1 === f.team_go_at ? f.team_go_by : f.closed_by || f.doc_by || f.sup_by, f.title); } });
  safe(() => { require('./autocoord').ensure(); const AC = require('./autocoord');
    for (const j of all(`SELECT * FROM ac_jobs WHERE batch_id IN (${B}) AND kind IN ('pre','docpick','nxshow','gap','cmp','clean') AND created_at>=? AND created_at<?`, from, to)) {
      let d = {}; try { d = JSON.parse(j.data || '{}'); } catch { /* */ }
      if (j.kind === 'clean' && !['follower', 'both'].includes(d.to)) continue; // the follower's only when the review goes to him
      if (j.kind === 'cmp' && !['follower', 'both'].includes(AC.setting('cmp_review_by'))) continue;
      if (j.kind === 'gap' && d.kind !== 'missing') continue;
      const k = j.kind === 'pre' ? 'pre' : j.kind === 'nxshow' ? 'nxshow' : j.kind === 'gap' ? 'gaps' : 'decide';
      push(k, j.created_at, j.status === 'pending' ? null : j.decided_at, j.decided_by, j.kind); } });
  // v2.46.24 a late lecture: one thing to do for EVERY day it stays late (from its deadline, every 24h): urge the doctor («⏰ استعجل الدكتور») or message him.
  //  The day he urged on isn't counted on him (nor on the supervisor), however long the doctor takes after it: the delay is the doctor's
  safe(() => { const DL = L.deadline(); try { require('./docfollow').ensure(); } catch { /* */ } const DAY0 = 864e5;
    for (const l of all(`SELECT * FROM lectures WHERE batch_id IN (${B}) AND sent_at+?<? AND sent_at+?>=? AND COALESCE(excused,0)=0 AND COALESCE(deferred,0)=0 AND (video_at IS NULL OR video_at>sent_at+?)`, DL, to, DL, from - 30 * DAY0, DL)) {
      const lateAt = l.sent_at + DL, end = Math.min(l.video_at || Infinity, to, Date.now());
      const acts = [...all(`SELECT m.created_at t, m.from_id by_ FROM messages m JOIN batches b ON b.id=? WHERE m.to_id=? AND m.created_at>=? AND m.from_id IN (b.coordinator_id, b.supervisor_id)`, l.batch_id, l.doctor_id, lateAt),
        ...safe(() => all("SELECT at t, CAST(text AS INTEGER) by_ FROM doc_follow_log WHERE lecture_id=? AND kind='urge' AND at>=?", l.id, lateAt))].sort((a, b) => a.t - b.t);
      for (let t0 = lateAt; t0 < end; t0 += DAY0) { if (t0 < from) continue; const a = acts.find(x => x.t >= t0), v = l.video_at && l.video_at >= t0 ? l.video_at : null;
        const t1 = [a && a.t, v].filter(Boolean).sort((x, y) => x - y)[0] || null; push('late', t0, t1, a && a.t === t1 ? a.by_ : null, l.name); } }
    for (const l of all(`SELECT * FROM lectures WHERE batch_id IN (${B}) AND video_at IS NOT NULL AND COALESCE(auto_ok_at,0)=0 AND MAX(video_at, COALESCE(q_at,0))>=? AND MAX(video_at, COALESCE(q_at,0))<?`, from, to)) {
      const t0 = l.no_q ? l.video_at : Math.max(l.video_at, l.q_at || 0); if (!l.no_q && !l.q_at) continue; const ap = l.video_ok_at && (l.no_q || l.q_ok_at) ? Math.max(l.video_ok_at, l.q_ok_at || 0) : null; push('upload', t0, [l.uploaded_at, ap].filter(Boolean).sort((a, b) => a - b)[0] || null, l.ok_by || l.uploaded_by, l.name); } // approved = his part (the upload to Nerdio follows by itself)
    for (const l of all(`SELECT * FROM lectures WHERE batch_id IN (${B}) AND auto_ok_at>=? AND auto_ok_at<?`, from, to)) push('autook', l.auto_ok_at, l.auto_chk_at, l.auto_chk_by, l.name); });
  safe(() => { require('./nxverify').ensure(); for (const j of all(`SELECT j.*, l.name FROM nerdio_jobs j JOIN lectures l ON l.id=j.lecture_id WHERE l.batch_id IN (${B}) AND j.status='sent' AND j.sent_at>=? AND j.sent_at<?`, Math.max(from, require('./nxverify').since()), to)) push('nxchk', j.sent_at, j.chk_at, j.chk_by, j.name); });
  safe(() => { for (const t of all(`SELECT * FROM tickets WHERE batch_id IN (${B}) AND created_at>=? AND created_at<?`, from, to)) push('tickets', t.created_at, [t.reply_at, t.sent_doctor_at, t.closed_at].filter(Boolean).sort((a, b) => a - b)[0] || null, t.closed_by || null, t.body); });
  safe(() => { require('./modules').ensure(); for (const m of all(`SELECT * FROM modules WHERE batch_id IN (${B}) AND status='open'`)) { const t0 = m.start_date ? Date.parse(m.start_date + 'T08:00:00Z') : m.created_at; if (!t0 || t0 < from || t0 >= to) continue;
    const e = one('SELECT MIN(created_at) t FROM module_exams WHERE module_id=?', m.id); push('exams', t0, e && e.t, null, m.name); } });
  safe(() => { try { require('./pubchan').ensure(); } catch { /* */ } const tz = L.tzOffset(Date.now());
    for (let d = L.dayStart(Math.max(from, L.v2From())); d < Math.min(to, Date.now()); d += 864e5) { /* v2.46.9 the daily post is asked for from the day the new system started (no old backlog) */ const day = L.dayStr(d + 12 * 36e5), t0 = Date.parse(`${day}T10:00:00${tz}`); if (t0 >= to) continue;
      const ck = new Map(); // v2.46.9 a post put in the channel by hand counts when he ticks «بوست في القناة العامة» that day
      for (const bid of bids) { const bb = one('SELECT pub_chan_id, coordinator_id FROM batches WHERE id=?', bid) || {}; if (!bb.pub_chan_id) continue; const p = one("SELECT MIN(posted_at) t FROM pub_posts WHERE batch_id=? AND posted_at>=? AND posted_at<?", bid, L.dayStart(d + 12 * 36e5), L.dayStart(d + 12 * 36e5) + 864e5);
        if (bb.coordinator_id && !ck.has(bb.coordinator_id)) ck.set(bb.coordinator_id, (() => { try { const c = one("SELECT done_at FROM checklist WHERE user_id=? AND period=? AND item='post' AND done=1", bb.coordinator_id, day); return c && c.done_at ? c.done_at : null; } catch { return null; } })());
        const t1 = [p && p.t, bb.coordinator_id ? ck.get(bb.coordinator_id) : null].filter(Boolean).sort((a, b) => a - b)[0] || null; push('post', t0, t1, null, day); } } });
  return out;
}
// one thing → its points: 1 … 0.8 … 0.6 (on time) … 0 (late as long again) … −1 (much later); the supervisor did it after the time ran out → −0.5 more
function pts(e, min, now = Date.now()) {
  const used = L.bizMs('coordinator', e.t0, e.t1 || now) / 6e4, r = used / min;
  let p = r <= 0.1 ? 1 : r <= 0.5 ? 1 - 0.2 * (r - 0.1) / 0.4 : r <= 1 ? 0.8 - 0.2 * (r - 0.5) / 0.5 : r <= 2 ? 0.6 * (2 - r) : -Math.min(1, (r - 2) * 0.5);
  if (e.sup && r > 1) p -= 0.5; return Math.max(-1.5, p);
}
const DAY_FLOOR = -0.5; // a bad day never takes more than this
// the tasks part of the score (0..1, can go below 0 → taken off the total)
function tasksFrac(bids, w) {
  const now = Date.now(), ev = events(bids, w.from, Math.min(w.to, now)), days = {};
  for (const t of TASKS) for (const e of ev[t.k] || []) { if (!e.t1 && L.bizMs('coordinator', e.t0, now) / 6e4 < t.min) continue; // still has time: not counted yet
    const d = L.dayStr(e.t0); (days[d] ||= []).push(pts(e, t.min, now)); }
  const ds = Object.values(days).map(a => Math.max(DAY_FLOOR, a.reduce((x, y) => x + y, 0) / a.length));
  return ds.length ? ds.reduce((a, b) => a + b, 0) / ds.length : 0.6;
}
// دقة القرارات: what he decided and was turned back by the supervisor, or a lecture he sent that turned out the same as one already explained
// v2.53 every decision of his that was found wrong (the report lists them; «دقة القرارات» counts them)
const ACC_KIND = { undo: 'المشرف رجّع قرار على ملف من دفعاته', ld_change: 'المشرف غيّر الدكتور أو الدفعة لملف هو وزّعه', nxshow: 'قفلها «مش متغيرة» والمشرف قال محتاجة شرح جديد',
  same_sent: 'بعت محاضرة طلعت نفس محاضرة اتشرحت قبل كده', reopened: 'قفلها «هي نفسها» والمشرف فتحها تتشرح', closed_after_explain: 'قال «مش هي» والمشرف قفلها «هي نفسها»',
  clean_missed: 'أكد نسخة نضيفة واتعدّلت بعده (كان فاته حاجة)', clean_false: 'قال «مش نضيفة» واتبعتت زي ما هي', clean_judge: 'المشرف حكم إنه كان غلطان في خلاف على نسخة نضيفة' };
function accuracyItems(cid, bids, w) {
  let n = 0; const bad = [], push = (at, kind, fid, title, by, lid) => bad.push({ at, kind, label: ACC_KIND[kind], lfile_id: fid || null, lecture_id: lid || null, title: title || '', by: by || null });
  const fT = id => (one('SELECT title FROM lfiles WHERE id=?', id) || {}).title || '', inB = id => !!(id && one(`SELECT 1 FROM lfiles WHERE id=? AND batch_id IN (${inL(bids)})`, id)), J = s => { try { return JSON.parse(s || '{}') || {}; } catch { return {}; } };
  safe(() => { n += (one(`SELECT COUNT(*) n FROM audit WHERE user_id=? AND action IN ('lfile_reused','lfile_dup','lfile_done','lfile_cancel','lfile_sup','lfile_doctor','lfile_explain','cmp_nx_show','cmp_nx_copy','cmp_extract','clean_prob') AND at>=? AND at<?`, cid, w.from, w.to) || {}).n || 0;
    for (const a of all(`SELECT a.detail, a.at, a.user_id FROM audit a JOIN users u ON u.id=a.user_id WHERE a.action='lfile_undo' AND u.role IN ('supervisor','admin') AND a.at>=? AND a.at<?`, w.from, w.to)) { const d = J(a.detail); if (inB(d.id)) push(a.at, 'undo', d.id, fT(d.id), a.user_id); } });
  safe(() => { for (const c of all(`SELECT c.* FROM ld_changes c JOIN users u ON u.id=c.by_id WHERE u.role IN ('supervisor','admin') AND c.kind IN ('doctor','batch') AND c.at>=? AND c.at<? AND c.batch_id IN (${inL(bids)})`, w.from, w.to)) { const f = c.lfile_id && one('SELECT doc_by, sup_by, title FROM lfiles WHERE id=?', c.lfile_id); if (f && [f.doc_by, f.sup_by].includes(cid)) push(c.at, 'ld_change', c.lfile_id, f.title, c.by_id); } });
  safe(() => { for (const j of all(`SELECT * FROM ac_jobs WHERE batch_id IN (${inL(bids)}) AND kind='nxshow' AND decided_by IS NOT NULL AND decided_at>=? AND decided_at<? AND result LIKE '%محتاجة شرح جديد%'`, w.from, w.to)) { if (['supervisor', 'admin'].includes(role(j.decided_by))) { const f = j.lfile_id && one('SELECT closed_by, title FROM lfiles WHERE id=?', j.lfile_id); if (f && f.closed_by === cid) push(j.decided_at, 'nxshow', j.lfile_id, f.title, j.decided_by); } } });
  safe(() => { const X = require('./docindex'); const ls = all(`SELECT id, name, sent_at FROM lectures WHERE created_by=? AND sent_at>=? AND sent_at<?`, cid, w.from, w.to); n += ls.length;
    for (const l of ls) { const r = X.result('l' + l.id); if (r && r.ok && r.level === 'same') push(l.sent_at, 'same_sent', null, l.name, null, l.id); } });
  // v2.53 the new comparison screen: his «هي نفسها» reopened by the supervisor, or his «مش هي» closed by the supervisor
  safe(() => { for (const a of all(`SELECT a.detail, a.at, a.user_id FROM audit a JOIN users u ON u.id=a.user_id WHERE a.action='lfile_explain' AND u.role IN ('supervisor','admin') AND a.user_id<>? AND a.at>=? AND a.at<?`, cid, w.from, w.to)) { const d = J(a.detail); if (Number(d.was_closed_by) === Number(cid) && inB(d.id)) push(a.at, 'reopened', d.id, fT(d.id), a.user_id); } });
  safe(() => { for (const a of all(`SELECT a.detail, a.at, a.user_id FROM audit a JOIN users u ON u.id=a.user_id WHERE a.action IN ('lfile_dup','lfile_reused') AND u.role IN ('supervisor','admin') AND a.user_id<>? AND a.at>=? AND a.at<?`, cid, w.from, w.to)) { const d = J(a.detail);
    if (inB(d.id) && one("SELECT 1 FROM audit WHERE user_id=? AND action='lfile_explain' AND at<? AND (detail LIKE ? OR detail LIKE ?)", cid, a.at, `{"id":${Number(d.id)},%`, `{"id":${Number(d.id)}}`)) push(a.at, 'closed_after_explain', d.id, fT(d.id), a.user_id); } });
  // v2.53 the two confirmations of a clean copy didn't agree, and he was the one who was wrong
  safe(() => { const CD = require('./cdisp'); n += CD.partOf(cid, w.from, w.to); for (const x of CD.wrongOf(cid, w.from, w.to)) push(x.resolved_at, x.how === 'changed' ? 'clean_missed' : x.how === 'same' ? 'clean_false' : 'clean_judge', x.lfile_id, x.title, x.decided_by); });
  bad.sort((a, b) => a.at - b.at); return { n, bad };
}
function accuracyFrac(cid, bids, w) {
  const { n, bad } = accuracyItems(cid, bids, w);
  return Math.max(0, Math.min(1, (n ? 1 : 0.6) - 0.1 * bad.length)); // v2.46.7 every decision the supervisor turned back takes 10% of the item (2 points of 20)
}
// شكاوى الطلبة: problems / bad feedback from his batches, and whether they were closed fast
function complaintsFrac(bids, w) {
  const B = inL(bids); let tot = 0, fast = 0;
  safe(() => { for (const t of all(`SELECT * FROM tickets WHERE batch_id IN (${B}) AND kind='problem' AND created_at>=? AND created_at<?`, w.from, w.to)) { tot++; if (t.closed_at && L.bizMs('coordinator', t.created_at, t.closed_at) <= 24 * 36e5) fast++; } });
  safe(() => { tot += (one(`SELECT COUNT(*) n FROM feedback WHERE batch_id IN (${B}) AND category IN ('bad','problem') AND created_at>=? AND created_at<?`, w.from, w.to) || {}).n || 0; });
  if (!tot) return 0.9; return Math.max(0, Math.min(1, (fast / tot) - 0.05 * Math.max(0, tot - 2)));
}
// today, for «مهام النهارده»: per task what's waiting now, the oldest, and what's done today
function today(cid, day = L.dayStr()) {
  const bids = all('SELECT id FROM batches WHERE coordinator_id=?', cid).map(r => r.id), from = Date.parse(day + 'T00:00:00Z') - 3 * 864e5, now = Date.now(), ev = events(bids, from - 27 * 864e5, now), ds = L.dayStart(Date.parse(day + 'T12:00:00Z'));
  const okOn = (() => { try { return require('./autocoord').setting('ac_auto_ok') === '1'; } catch { return false; } })();
  return { day, note_reviews: REVIEWS_NOTE, tasks: TASKS.filter(t => t.k !== 'autook' || okOn).map(t => { const es = ev[t.k] || [], open = es.filter(e => !e.t1), doneT = es.filter(e => e.t1 && e.t1 >= ds);
    const late = open.filter(e => L.bizMs('coordinator', e.t0, now) / 6e4 > t.min); const oldest = open.length ? Math.min(...open.map(e => e.t0)) : null;
    return { key: t.k, label: t.label, min: t.min, open: open.length, late: late.length, done_today: doneT.length, oldest, left_min: oldest ? Math.round(t.min - L.bizMs('coordinator', oldest, now) / 6e4) : null, done: !open.length, items: open.slice(0, 8).map(e => ({ title: String(e.title || '').slice(0, 80), t0: e.t0 })) }; }) };
}
// an hour before a thing runs out of time → the follower is told once (bot)
const warned = new Map();
let lastWarn = new Map();
async function warnTick() {
  const now = Date.now(), ak = D.aid(); if (now - (lastWarn.get(ak) || 0) < 5 * 60e3) return; lastWarn.set(ak, now); for (const c of all("SELECT id, tg_id FROM users WHERE role='coordinator' AND active=1 AND tg_id IS NOT NULL")) {
    const t = today(c.id), soon = t.tasks.filter(x => x.open && x.left_min != null && x.left_min > 0 && x.left_min <= 60); for (const x of soon) { const key = `${D.aid()}:${c.id}:${x.key}:${x.oldest}`; if (warned.has(key)) continue; warned.set(key, now);
      await require('./bot').send(c.tg_id, `⏳ فاضل ${x.left_min} دقيقة على «${x.label}»${x.items[0] ? `: ${x.items[0].title}` : ''}${x.open > 1 ? ` (و${x.open - 1} كمان)` : ''}.`).catch(() => null); } }
  for (const c of all("SELECT id, tg_id FROM users WHERE role='supervisor' AND active=1 AND tg_id IS NOT NULL")) { // v2.46.8 the supervisor too
    const t = supToday(c.id), soon = t.tasks.filter(x => x.open && x.left_min != null && x.left_min > 0 && x.left_min <= 30); for (const x of soon) { const key = `${D.aid()}:s${c.id}:${x.key}:${x.oldest}`; if (warned.has(key)) continue; warned.set(key, now);
      await require('./bot').send(c.tg_id, `⏳ فاضل ${x.left_min} دقيقة على «${x.label}»${x.items[0] ? `: ${x.items[0].title}` : ''}${x.open > 1 ? ` (و${x.open - 1} كمان)` : ''}.`).catch(() => null); } }
  for (const [k, t] of warned) if (now - t > 3 * 864e5) warned.delete(k);
}
/* ---------- v2.46.8 the supervisor: the same system (things that reach him, done fast in his work hours) ---------- */
const ST_ = (k, label, min) => ({ k, label, min });
const SUP_TASKS = [
  ST_('esc', 'ملفات الليدرز اللي اتصعّدتلك (المتابع اتأخر فيها)', 30),
  ST_('decide', 'القرارات اللي عليك (المراجعة، الدليل، الأسئلة، الطلبات من غير ملف…)', 120),
  ST_('fr', 'تأكيد الملفات المرسلة', 120),
  ST_('nxchk', 'المحاضرات على نيرديو اللي اتصعّدتلك', 30),
  ST_('exam', 'الموافقة على المراجعات قبل الامتحانات', 1440),
  ST_('pub', 'بوستات القناة العامة المستنية موافقتك', 240)
];
function supEvents(bids, from, to) {
  const B = inL(bids), out = {}, push = (k, t0, t1, by, title) => (out[k] ||= []).push({ t0, t1: t1 || null, sup: !!by && role(by) === 'admin', title });
  safe(() => { const LD = require('./leaders'); LD.ensure(); const c = LD.cfg();
    for (const f of all(`SELECT * FROM lfiles WHERE batch_id IN (${B}) AND status NOT IN ('draft','cancel') AND COALESCE(received_at,0)>=? AND COALESCE(received_at,0)<?`, from - 864e5, to)) {
      const lt = LD.lateOf(f, c); if (!lt.doc_late) continue; const t1 = [f.team_go_at, f.doc_at, f.closed_at].filter(Boolean).sort((a, b) => a - b)[0] || null, t0 = f.received_at + c.sla_doc * 60e3;
      if (t1 && t1 <= t0) continue; if (t0 >= from && t0 < to) push('esc', t0, t1, f.team_go_by || f.doc_by || f.closed_by, f.title); } });
  safe(() => { require('./autocoord').ensure(); for (const j of all(`SELECT * FROM ac_jobs WHERE batch_id IN (${B}) AND kind IN ('clean','gbig','qreview','assign','match','oldsame','nofile') AND created_at>=? AND created_at<?`, from, to)) {
    let d = {}; try { d = JSON.parse(j.data || '{}'); } catch { /* */ } if (j.kind === 'clean' && d.to === 'follower' && !d.esc) continue; push('decide', j.kind === 'clean' && d.esc ? d.esc : j.created_at, j.status === 'pending' ? null : j.decided_at, j.decided_by, j.kind); } });
  safe(() => { for (const l of all(`SELECT * FROM lectures WHERE batch_id IN (${B}) AND fr_sent_at>=? AND fr_sent_at<?`, from, to)) push('fr', l.fr_sent_at, l.fr_at, null, l.name); });
  safe(() => { require('./nxverify').ensure(); for (const j of all(`SELECT j.*, l.name FROM nerdio_jobs j JOIN lectures l ON l.id=j.lecture_id WHERE l.batch_id IN (${B}) AND j.chk_esc>=? AND j.chk_esc<?`, Math.max(from, require('./nxverify').since()), to)) push('nxchk', j.chk_esc, j.chk_at, j.chk_by, j.name); });
  safe(() => { require('./modules').ensure(); for (const e of all(`SELECT e.*, m.name FROM module_exams e JOIN modules m ON m.id=e.module_id WHERE m.batch_id IN (${B}) AND e.coord_done_at>=? AND e.coord_done_at<?`, from, to)) push('exam', e.coord_done_at, e.sup_ok_at, e.sup_by, e.name); });
  safe(() => { try { require('./pubchan').ensure(); } catch { /* */ } for (const p of all(`SELECT * FROM pub_posts WHERE batch_id IN (${B}) AND created_at>=? AND created_at<?`, from, to)) push('pub', p.created_at, p.decided_at || (p.status !== 'pending' ? p.posted_at || p.created_at : null), p.decided_by, p.kind); });
  return out;
}
function supTasksFrac(bids, w) {
  const now = Date.now(), ev = supEvents(bids, w.from, Math.min(w.to, now)), days = {};
  for (const t of SUP_TASKS) for (const e of ev[t.k] || []) { if (!e.t1 && L.bizMs('supervisor', e.t0, now) / 6e4 < t.min) continue; (days[L.dayStr(e.t0)] ||= []).push(ptsAs('supervisor', e, t.min, now)); }
  const ds = Object.values(days).map(a => Math.max(DAY_FLOOR, a.reduce((x, y) => x + y, 0) / a.length));
  return ds.length ? ds.reduce((a, b) => a + b, 0) / ds.length : 0.6;
}
function ptsAs(role_, e, min, now = Date.now()) { const used = L.bizMs(role_, e.t0, e.t1 || now) / 6e4, r = used / min;
  let p = r <= 0.1 ? 1 : r <= 0.5 ? 1 - 0.2 * (r - 0.1) / 0.4 : r <= 1 ? 0.8 - 0.2 * (r - 0.5) / 0.5 : r <= 2 ? 0.6 * (2 - r) : -Math.min(1, (r - 2) * 0.5); if (e.sup && r > 1) p -= 0.5; return Math.max(-1.5, p); }
function supToday(sid, day = L.dayStr()) {
  const bids = all('SELECT id FROM batches WHERE supervisor_id=?', sid).map(r => r.id), now = Date.now(), ev = supEvents(bids, now - 30 * 864e5, now), ds = L.dayStart(Date.parse(day + 'T12:00:00Z'));
  return { day, tasks: SUP_TASKS.map(t => { const es = ev[t.k] || [], open = es.filter(e => !e.t1), late = open.filter(e => L.bizMs('supervisor', e.t0, now) / 6e4 > t.min), oldest = open.length ? Math.min(...open.map(e => e.t0)) : null;
    return { key: t.k, label: t.label, min: t.min, open: open.length, late: late.length, done_today: es.filter(e => e.t1 && e.t1 >= ds).length, oldest, left_min: oldest ? Math.round(t.min - L.bizMs('supervisor', oldest, now) / 6e4) : null, done: !open.length, items: open.slice(0, 8).map(e => ({ title: String(e.title || '').slice(0, 80), t0: e.t0 })) }; }) };
}
module.exports = { SUP_TASKS, supEvents, supTasksFrac, supToday, TASKS, REVIEWS_NOTE, events, pts, tasksFrac, accuracyFrac, accuracyItems, ACC_KIND, complaintsFrac, today, warnTick };
