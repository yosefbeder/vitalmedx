'use strict';
// v2.50 smaller things of this update:
//  • 🎁 a module opened free for one student (customer service or the admin), on Nerdio, kept with who / for whom / when / why
//  • ⏰ the batch follower's time ran out on something (a question to send, a doctor's reply to return, a lecture to upload): its supervisor
//    hears at once «اتفتح عليك نص ساعة تعمله بداله»; still nothing when that's over → the admins. Kept, for the owner to see.
const D = require('./db');
const L = require('./logic');
const { one, all, run, setting } = D;
const err = (m, status = 400) => Object.assign(new Error(m), { status });

let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid();
  D.cur().exec(`CREATE TABLE IF NOT EXISTS free_log(id INTEGER PRIMARY KEY, nerdio_id TEXT NOT NULL, name TEXT, course_id TEXT NOT NULL, course TEXT, reason TEXT, by INTEGER, at INTEGER NOT NULL, ok INTEGER NOT NULL DEFAULT 0, error TEXT, enr_id TEXT);
    CREATE INDEX IF NOT EXISTS free_log_n ON free_log(nerdio_id);
    CREATE TABLE IF NOT EXISTS esc_log(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, ref INTEGER NOT NULL, batch_id INTEGER, coord_id INTEGER, sup_id INTEGER, what TEXT, at INTEGER NOT NULL, win_end INTEGER, done_at INTEGER, done_by INTEGER, admin_at INTEGER, UNIQUE(kind, ref));`);
}

/* ---------------- 🎁 a module free for one student ---------------- */
async function freeModule(u, nid, courseId, courseTitle, reason) {
  ensure(); if (!u || !['admin', 'cs'].includes(u.role)) throw err('لخدمة العملاء والأدمن بس', 403);
  const NX = require('./nerdiomcp'); if (!NX.connected()) throw err('نيرديو مش مربوط للأكاديمية دي');
  if (!nid) throw err('الطالب مش محدد'); if (!courseId) throw err('اختار المديول');
  const CSB = require('./csbot'), nu = await CSB.userById(nid); if (!nu) throw err('الطالب مش لاقيه على نيرديو', 404);
  const phone = nu.mobileNumber || nu.phoneNumber || nu.phone; if (!phone) throw err('مفيش رقم للطالب على نيرديو');
  const has = (nu.enrollments || []).find(e => e.courseId === courseId && !e.isExpired); if (has) throw err(has.isFree ? 'المديول ده مفتوحله مجاني خلاص' : 'الطالب مشترك في المديول ده خلاص');
  const title = String(courseTitle || '').slice(0, 200) || ((nu.enrollments || []).find(e => e.courseId === courseId) || { course: {} }).course.title || courseId;
  let ok = 0, error = null, enr = null;
  try {
    await NX.change('post:courses/[courseId]/enrollments', { courseId }, { phoneNumber: phone, mode: 'FREE' });
    const nu2 = await CSB.userById(nid), e = nu2 && (nu2.enrollments || []).find(x => x.courseId === courseId && !x.isExpired);
    if (!e) throw err('نيرديو قبل الطلب بس المديول مش ظاهر عند الطالب، اتأكد من نيرديو');
    enr = e.id; ok = 1; try { require('./customers').ofNerdioUser(nu2); } catch { /* «👥 العملاء» not set up */ }
  } catch (e) { error = String(e.message || e).slice(0, 300); }
  run('INSERT INTO free_log(nerdio_id,name,course_id,course,reason,by,at,ok,error,enr_id) VALUES(?,?,?,?,?,?,?,?,?,?)', String(nid), nu.fullName || null, courseId, title, String(reason || '').slice(0, 300) || null, u.id, Date.now(), ok, error, enr);
  D.audit && D.audit(u.id, 'free_module', { nid, course: title, ok, error });
  if (!ok) throw err(`ما اتفتحش: ${error}`);
  return { ok: true, course: title, name: nu.fullName || '' };
}
function freeLog(q = {}) { ensure(); const w = q.nid ? ' WHERE f.nerdio_id=?' : '', a = q.nid ? [String(q.nid)] : []; return all(`SELECT f.*, u.name by_name FROM free_log f LEFT JOIN users u ON u.id=f.by${w} ORDER BY f.id DESC LIMIT ${q.nid ? 50 : 300}`, ...a); }

/* ---------------- ⏰ the follower is late → the supervisor, then the admins ---------------- */
const escOn = () => setting('esc_on') !== '0';
const winMin = () => Math.max(5, Math.min(240, Number(setting('sup_grace_minutes') || 30))); // the supervisor's grace after the follower is late (settings: «مهلة المشرف بعد تأخير المسؤول»)
const tgOf = id => (id ? (one('SELECT tg_id FROM users WHERE id=? AND active=1', id) || {}).tg_id || null : null);
const nameOf = id => (id ? (one('SELECT name FROM users WHERE id=?', id) || {}).name || '' : '');
const adminTgs = () => [...new Set(all("SELECT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL").map(x => String(x.tg_id)))];
// what is late on the follower right now: [{ kind, ref, batch_id, what, act, open: () => still waiting?, by: () => who did it }]
function lateNow(T = Date.now()) {
  const out = [], since = T - 7 * L.DAY;
  for (const t of all("SELECT * FROM tickets WHERE kind='question' AND sent_doctor_at IS NULL AND reply_at IS NULL AND closed_at IS NULL AND to_sup=0 AND direct=0 AND created_at>?", since)) if (L.qLate(t))
    out.push({ kind: 'q', ref: t.id, batch_id: t.batch_id, t, what: `السؤال #${t.id}`, act: 'تبعته للدكتور أو ترد عليه' });
  for (const t of all("SELECT * FROM tickets WHERE kind='question' AND reply_at IS NOT NULL AND returned_at IS NULL AND closed_at IS NULL AND created_at>?", since)) if (L.returnLate(t))
    out.push({ kind: 'r', ref: t.id, batch_id: t.batch_id, t, what: `رد الدكتور على السؤال #${t.id}`, act: 'ترجّعه لخدمة العملاء' });
  for (const l of all('SELECT * FROM lectures WHERE video_ok_at IS NOT NULL AND q_ok_at IS NOT NULL AND uploaded_at IS NULL AND sent_at>?', T - 21 * L.DAY)) {
    let nj = null; try { nj = one('SELECT status, error, created_at FROM nerdio_jobs WHERE lecture_id=?', l.id); } catch { /* no auto upload */ }
    if (nj && ['pending', 'working'].includes(nj.status) && !nj.error && T - nj.created_at < 90 * 60e3) continue; // the automatic upload is on it
    if (L.uploadLate(l)) out.push({ kind: 'u', ref: l.id, batch_id: l.batch_id, l, what: `رفع محاضرة #${l.id} «${l.name}» على نيرديو`, act: 'ترفعها' }); }
  return out;
}
function stillOpen(r) {
  if (r.kind === 'q') { const t = one('SELECT sent_doctor_at, reply_at, closed_at, sent_by, replied_by, closed_by FROM tickets WHERE id=?', r.ref); return t && !t.sent_doctor_at && !t.reply_at && !t.closed_at ? { open: true } : { open: false, by: t ? t.sent_by || t.replied_by || t.closed_by || null : null }; }
  if (r.kind === 'r') { const t = one('SELECT returned_at, closed_at, returned_by, closed_by FROM tickets WHERE id=?', r.ref); return t && !t.returned_at && !t.closed_at ? { open: true } : { open: false, by: t ? t.returned_by || t.closed_by || null : null }; }
  if (r.kind === 'sv') { const j = one('SELECT status, decided_by FROM ac_jobs WHERE id=?', r.ref); return j && ['pending', 'working'].includes(j.status) ? { open: true } : { open: false, by: j ? j.decided_by || null : null }; } // v2.50 a lecture waiting for the supervisor's approval
  if (r.kind === 'u') { const l = one('SELECT uploaded_at, uploaded_by FROM lectures WHERE id=?', r.ref); return l && !l.uploaded_at ? { open: true } : { open: false, by: l ? l.uploaded_by || null : null }; }
  return { open: false };
}
let escBusy = false;
async function escTick(T = Date.now()) {
  if (!escOn() || escBusy) return 0; escBusy = true; ensure(); let n = 0;
  try {
    // the first round after the update: what's already late is written down quietly (nobody hears about old things at once), only what gets late from now on is told
    if (!setting('esc_since')) { for (const x of lateNow(T)) { const b = one('SELECT coordinator_id, supervisor_id FROM batches WHERE id=?', x.batch_id) || {}; run('INSERT OR IGNORE INTO esc_log(kind,ref,batch_id,coord_id,sup_id,what,at,win_end,admin_at) VALUES(?,?,?,?,?,?,?,?,?)', x.kind, x.ref, x.batch_id, b.coordinator_id || null, b.supervisor_id || null, x.what, T, T, T); }
      run("INSERT INTO settings(key,value) VALUES('esc_since',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(T)); return 0; }
    const bot = require('./bot'), win = winMin();
    for (const x of lateNow(T)) {
      if (one('SELECT 1 x FROM esc_log WHERE kind=? AND ref=?', x.kind, x.ref)) continue;
      const b = one('SELECT code, coordinator_id, supervisor_id FROM batches WHERE id=?', x.batch_id) || {};
      if (!Number(run('INSERT OR IGNORE INTO esc_log(kind,ref,batch_id,coord_id,sup_id,what,at,win_end) VALUES(?,?,?,?,?,?,?,?)', x.kind, x.ref, x.batch_id, b.coordinator_id || null, b.supervisor_id || null, x.what, T, T + win * 60e3).changes)) continue; // told once
      const sp = tgOf(b.supervisor_id); if (!sp || !b.supervisor_id || b.supervisor_id === b.coordinator_id) continue;
      const head = `⏰ المتابع ${nameOf(b.coordinator_id) || '—'} (دفعة ${b.code || ''}) اتأخر في ${x.what}.
وده اتفتح عليك ${win} دقيقة ${x.act} بداله 👇`;
      try {
        if (x.kind === 'q') await bot.notifyCoordNew(x.t, { to: sp, head });
        else if (x.kind === 'r') await bot.send(sp, `${head}

السؤال: ${String(x.t.body || '').slice(0, 600)}
الرد: ${String(x.t.reply || '(ملف / ريكورد)').slice(0, 800)}`, { reply_markup: { inline_keyboard: [[{ text: '↩️ رجّعه لخدمة العملاء', callback_data: `tr:${x.t.id}` }]] } });
        else await bot.send(sp, `${head}
من «📤 الرفع» في الداشبورد أو ارفعها على نيرديو وعلّم إنها اترفعت.`);
        n++;
      } catch (e) { console.error('esc notice', e.message); }
    }
    // the supervisor's half hour is over and it's still waiting → the admins (once)
    for (const r of all('SELECT * FROM esc_log WHERE done_at IS NULL AND at>?', T - 14 * L.DAY)) {
      const s = stillOpen(r); if (!s.open) { run('UPDATE esc_log SET done_at=?, done_by=? WHERE id=?', T, s.by || null, r.id); continue; }
      if (r.admin_at || T < r.win_end) continue; if (!Number(run('UPDATE esc_log SET admin_at=? WHERE id=? AND admin_at IS NULL', T, r.id).changes)) continue;
      const b = one('SELECT code FROM batches WHERE id=?', r.batch_id) || {}, txt = `🚨 ${r.what} (دفعة ${b.code || ''}) لسه مستني: المتابع ${nameOf(r.coord_id) || '—'} اتأخر، والمشرف ${nameOf(r.sup_id) || '—'} ما لحقش في الـ ${winMin()} دقيقة.`;
      for (const a of adminTgs()) await require('./bot').send(a, txt).catch(() => null);
    }
  } finally { escBusy = false; }
  return n;
}
// for the owner: who was late, the supervisor stepped in in time or not (nothing is deducted by itself: the decision is the owner's)
function escLog(q = {}) { ensure(); const from = Number(q.from) || Date.now() - 30 * L.DAY;
  return all('SELECT e.*, b.code batch, c.name coord, s.name sup, d.name done_name FROM esc_log e LEFT JOIN batches b ON b.id=e.batch_id LEFT JOIN users c ON c.id=e.coord_id LEFT JOIN users s ON s.id=e.sup_id LEFT JOIN users d ON d.id=e.done_by WHERE e.at>=? ORDER BY e.id DESC LIMIT 500', from)
    .map(e => ({ ...e, sup_late: !!e.admin_at || (e.done_at && e.done_at > e.win_end), by_sup: !!(e.done_by && e.done_by === e.sup_id && e.done_at && e.done_at <= e.win_end) })); }

/* ---------------- 💰 the month's money (Med-X's own Nerdio): collected so far, what's still due this month, old arrears, per batch, the students that matter most ---------------- */
async function moneyMonth(fresh) {
  const C2 = require('./camp250'); C2.ensure(); const st = await C2.studentsCached(!!fresh), cm = C2.courseMap(), T = Date.now(), d = new Date(T), m0 = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), m1 = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  const add = (o, k, v) => { o[k] = (o[k] || 0) + v; }, col = {}, exp = {}, arr = {}, byB = new Map(), top = [];
  const B = (code) => { const k = code || '—'; if (!byB.has(k)) byB.set(k, { batch: k, col: {}, exp: {}, arr: {}, n: 0 }); return byB.get(k); };
  let lm = new Map(); try { require('./customers').ensure(); lm = new Map(all('SELECT nerdio_id, batch_id FROM cust WHERE nerdio_id IS NOT NULL').map(c => [c.nerdio_id, c.batch_id])); } catch { /* «👥 العملاء» not set up */ }
  const bcode = id => (id ? (one('SELECT code FROM batches WHERE id=?', id) || {}).code || null : null);
  for (const s of st) {
    const seen = new Set(), sb = bcode(lm.get(s.id)); let sExp = 0, sArr = 0; const cur0 = s.currency || 'SAR';
    for (const e of s.enr || []) { if (e.free) continue; const k = e.bundle || e.id; if (seen.has(k)) continue; seen.add(k); const cur = e.cur || cur0, bc = (cm.get(e.course) || {}).code || sb;
      for (const p of e.pays || []) if (p.at >= m0 && p.at < m1) { add(col, cur, p.a || 0); add(B(bc).col, cur, p.a || 0); }
      for (const i of e.ins || []) { if (i.d >= m0 && i.d < m1) { add(exp, cur, i.a || 0); add(B(bc).exp, cur, i.a || 0); if (cur === cur0) sExp += i.a || 0; } else if (i.late && i.d < m0) { add(arr, cur, i.a || 0); add(B(bc).arr, cur, i.a || 0); if (cur === cur0) sArr += i.a || 0; } } }
    if (sExp + sArr > 0) { const info = C2.instInfo(s); top.push({ id: s.id, name: s.name || '', batch: sb || [...new Set((s.enr || []).map(e => (cm.get(e.course) || {}).code).filter(Boolean))].join('، '), month: sExp, arrears: sArr, total: sExp + sArr, owed: info.owed, cur: cur0, risk: C2.riskOf(s, info) }); }
  }
  const mt = o => Object.entries(o).filter(([, v]) => v > 0).map(([c, v]) => C2.money(v, c)).join(' + ') || '0', main = o => o.SAR || 0;
  const colM = main(col), expM = main(exp);
  return { month: new Date(m0).toISOString().slice(0, 7), label: C2.monthLabel(new Date(m0).toISOString().slice(0, 7)), at: T, days_left: Math.ceil((m1 - T) / L.DAY),
    collected: col, expected: exp, arrears: arr, collected_t: mt(col), expected_t: mt(exp), arrears_t: mt(arr), ratio: colM + expM > 0 ? Math.round(colM * 100 / (colM + expM)) : null,
    by_batch: [...byB.values()].filter(b => Object.keys(b.col).length || Object.keys(b.exp).length || Object.keys(b.arr).length).map(b => ({ batch: b.batch, collected_t: mt(b.col), expected_t: mt(b.exp), arrears_t: mt(b.arr), col: main(b.col), exp: main(b.exp), arr: main(b.arr) })).sort((a, b) => (b.exp + b.arr) - (a.exp + a.arr) || b.col - a.col),
    top: top.sort((a, b) => b.total - a.total).slice(0, 20).map(x => ({ ...x, month_t: C2.money(x.month, x.cur), arrears_t: C2.money(x.arrears, x.cur), total_t: C2.money(x.total, x.cur), owed_t: C2.money(x.owed, x.cur) })), students_n: top.length };
}

module.exports = { ensure, freeModule, freeLog, escOn, escTick, escLog, lateNow, winMin, moneyMonth };
