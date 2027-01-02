'use strict';
const { one, all, run, num, setting } = require('./db');

const H = 3600e3, DAY = 864e5;
const now = () => Date.now();
const deadline = () => num('deadline_hours') * H;
const PRIORITY = { 0: 'غير مهم', 1: 'عادي', 2: 'مهم', 3: 'مهم جداً' };
const TYPES = { theory: 'نظري', practical: 'عملي', revision: 'مراجعة' };
const KINDS = { new: 'محاضرة جديدة', continue: 'استكمال شرح', repeat: 'معادة' };
const typeLabel = l => `${TYPES[l.type] || l.type}${l.self_rev ? ' (من الدكتور)' : ''}${l.kind && l.kind !== 'new' ? ' · ' + KINDS[l.kind] : ''}`;
const numList = k => String(setting(k) || '').split(/[,،\s]+/).map(Number).filter(x => x > 0).sort((a, b) => a - b);
const supGrace = () => num('sup_grace_minutes') * 60e3;
const DAILY = { new_data: 'الداتا الجديدة اتبعتت للدكاترة', changed: 'المحاضرات المتغيرة اتراجعت واتبعتت', uploaded: 'اللي اتسلم اترفع على Nerdio',
  questions: 'أسئلة الطلبة اتوصّلت وردودها رجعت', post: 'بوست في القناة العامة', remind: 'تذكير الدكاترة بالمحاضرات المتأخرة' };
// v2.29 the supervisor's daily list: an item counts only with a written note of what was done
const SUP_DAILY = { priv: 'مراجعة القنوات الخاصة', nerdio: 'مراجعة ترتيب محاضرات Nerdio', pub: 'مراجعة القنوات العامة لكل الدفعات (البوستات والتنشيط)', new_docs: 'تقييم الدكاترة الجداد', old_doc: 'تقييم دكتور من الدكاترة القدام',
  problems: 'حل مشاكل اليوم: المفتوحة واللي اتحلت', team: 'متابعة ماسكين الدفعات وملفات الليدرز المتأخرة', exams: 'الامتحانات الجاية: مواعيدها وتأكيد المراجعات', feedback: 'الفيدباك المفتوح من الطلبة' };
const NOTE_MIN = 8;
const WEEKLY = { ideas: 'أفكار لتنشيط الاشتراكات (المشرف بيقيّمها)' }; // v2.46.7 «فيدباك من أدمن الدفعة» is gone; the ideas are rated by the supervisor (جودة الأفكار)

// Cairo-local day string
const TZ = process.env.TZ_NAME || 'Africa/Cairo';
// every number is written in English digits: ٠١٢٣ / ۰۱۲۳ → 0123
const toEn = s => (typeof s === 'string' ? s.replace(/[\u0660-\u0669]/g, d => d.charCodeAt(0) - 0x660).replace(/[\u06F0-\u06F9]/g, d => d.charCodeAt(0) - 0x6F0).replace(/\u066B/g, '.').replace(/\u066C/g, ',') : s);
// v2.47.3 one formatter each, made once (making one every call cost ~70µs: a page of a thousand students spent a quarter second on dates)
let DF_DAY = null, DF_OFF = null, DF_HM = null;
const dayStr = (t = now()) => (DF_DAY || (DF_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }))).format(t);
function weekStr(t = now()) { const d = new Date(dayStr(t) + 'T00:00:00Z'); const dow = (d.getUTCDay() + 1) % 7; d.setUTCDate(d.getUTCDate() - dow); return 'W' + d.toISOString().slice(0, 10); } // week starts Saturday
function tzOffset(t) { const p = (DF_OFF || (DF_OFF = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' }))).formatToParts(t).find(x => x.type === 'timeZoneName').value; return p === 'GMT' ? '+00:00' : p.slice(3); }
const dayStart = (t = now()) => Date.parse(dayStr(t) + 'T00:00:00' + tzOffset(t)); // ms of local midnight
const localHM = (t = now()) => (DF_HM || (DF_HM = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }))).format(t);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ratio = (a, b, dflt = 1) => (b ? a / b : dflt);

/* ---------- scope ---------- */
// v2.46.23 «🧪 تجريبية»: a university for training: everything works in it, but it's never counted (scores, rankings, reports, money)
const REAL_B = "id NOT IN (SELECT b0.id FROM batches b0 JOIN universities u0 ON u0.id=b0.university_id WHERE COALESCE(u0.test,0)=1)";
const realB = (col = 'batch_id') => `${col} NOT IN (SELECT b0.id FROM batches b0 JOIN universities u0 ON u0.id=b0.university_id WHERE COALESCE(u0.test,0)=1)`;
function testBatchIds() { try { return all('SELECT b.id FROM batches b JOIN universities u ON u.id=b.university_id WHERE COALESCE(u.test,0)=1').map(r => r.id); } catch { return []; } }
function batchIds(u) {
  if (u.role === 'supervisor') return all('SELECT id FROM batches WHERE supervisor_id=?', u.id).map(r => r.id);
  if (u.role === 'coordinator') return all('SELECT id FROM batches WHERE coordinator_id=?', u.id).map(r => r.id);
  return null; // all
}
const inList = ids => (ids.length ? ids.join(',') : '-1');
function scopedLectures(u, extra = '', ...args) {
  if (u.role === 'doctor') return all(`SELECT * FROM lectures WHERE doctor_id=? ${extra}`, u.id, ...args);
  const ids = batchIds(u);
  return all(`SELECT * FROM lectures WHERE ${ids ? `batch_id IN (${inList(ids)})` : '1=1'} ${extra}`, ...args);
}
function scopedDoctorIds(u) {
  const ids = batchIds(u);
  if (!ids) return all("SELECT id FROM users WHERE role='doctor'").map(r => r.id);
  return all(`SELECT DISTINCT doctor_id id FROM lectures WHERE batch_id IN (${inList(ids)})`).map(r => r.id);
}

/* ---------- lecture state ---------- */
function fileState(at, ok, sent, ex) {
  if (!at) return !ex && now() - sent > deadline() ? 'overdue' : 'pending';
  return ok ? 'approved' : 'review';
}
const isLate = (at, sent, ex) => (ex ? false : at ? at - sent > deadline() : now() - sent > deadline());
const delivered = l => !!(l.video_at && l.q_at);
const deliveredAt = l => (delivered(l) ? Math.max(l.video_at, l.q_at) : null);
function lectureState(l) {
  const a = fileState(l.video_at, l.video_ok_at, l.sent_at, l.excused || l.deferred), b = fileState(l.q_at, l.q_ok_at, l.sent_at, l.excused || l.deferred);
  if (a === 'overdue' || b === 'overdue') return 'late';
  if (a === 'pending' || b === 'pending') return 'progress';
  if (!(l.video_ok_at && l.q_ok_at)) return 'review';
  return l.uploaded_at ? 'done' : 'upload';
}
/* ---- v2.16 مواعيد العمل والمهلات: one simple table per job (+ per person). Lateness only counts inside working hours. ---- */
const TDEF = { coordinator: { start: '09:00', end: '24:00', q: 120, file: 30 }, supervisor: { start: '10:00', end: '24:00', q: 150, file: 60, review: 120 }, cs: { start: '00:00', end: '24:00', q: 30 } };
const jset = (k, d) => { try { return JSON.parse(setting(k) || '') || d; } catch { return d; } };
function timing(role, uid) {
  const base = { ...TDEF[role], ...((jset('timing', {}) || {})[role] || {}) };
  if (role === 'cs' && !(jset('timing', {}).cs || {}).q && setting('cs_reply_minutes')) base.q = num('cs_reply_minutes');
  const r = uid ? { ...base, ...((jset('timing_users', {}) || {})[uid] || {}) } : base;
  if (role === 'coordinator' && setting('fol_fixed') !== '0') { r.start = FOL_H[0]; r.end = FOL_H[1]; } // v2.52 the followers' hours are the same in every academy: 9 AM to midnight (their clocks stop outside)
  return r;
}
const FOL_H = ['09:00', '24:00'];
const hmMin = v => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || '')); return m ? Math.min(1440, Number(m[1]) * 60 + Number(m[2])) : 0; };
// working milliseconds between a and b for this job/person
function bizMs(role, a, b, uid) {
  if (!a || !b || b <= a) return 0;
  const T = timing(role, uid), s = hmMin(T.start), e = hmMin(T.end) || 1440; if (s === 0 && e >= 1440) return b - a;
  const wins = e > s ? [[s, e]] : [[s, 1440], [0, e]]; let tot = 0;
  for (let d = dayStart(a - DAY); d < b; d = dayStart(d + 36 * H)) for (const [x, y] of wins) tot += Math.max(0, Math.min(b, d + y * 6e4) - Math.max(a, d + x * 6e4));
  return tot;
}
const batchPeople = bid => one('SELECT coordinator_id, supervisor_id FROM batches WHERE id=?', bid) || {};
// the coordinator's own time on a question/problem: until it reaches the doctor + from the doctor's reply until it is back with CS (doctor time not counted)
function holdMs(t, role, uid) {
  const N = t.closed_at ? Math.min(t.closed_at, now()) : now(); // v2.31 closed = the clock stops (closed from the bot / auto-closed without "returned" used to stay late forever)
  if (t.kind === 'problem') return role === 'coordinator' && t.to_sup ? 0 : bizMs(role, t.created_at, t.reply_at || t.closed_at || N, uid);
  let u = 0; if (!t.direct) u += bizMs(role, t.created_at, Math.min(t.sent_doctor_at || t.reply_at || N, N), uid);
  if (t.reply_at && t.reply_at < N) u += bizMs(role, t.reply_at, Math.min(t.returned_at || N, N), uid);
  return u;
}
const qLate = (t, sup = false) => { const bp = batchPeople(t.batch_id), role = sup ? 'supervisor' : 'coordinator', uid = sup ? bp.supervisor_id : bp.coordinator_id; return holdMs(t, role, uid) > timing(role, uid).q * 6e4; };
const uploadLate = (l, sup = false) => { const d = l.video_ok_at && l.q_ok_at ? Math.max(l.video_ok_at, l.q_ok_at) : null; if (!d) return false; const bp = batchPeople(l.batch_id), role = sup ? 'supervisor' : 'coordinator', uid = sup ? bp.supervisor_id : bp.coordinator_id; return bizMs(role, d, l.uploaded_at || now(), uid) > timing(role, uid).file * 6e4; };
// coordinator's ticket deadlines: send to doctor (send_alert_minutes[0] or coord limit), return reply (coord_reply_minutes)
const sendLim = () => timing('coordinator').q * 6e4;
const returnLate = (t, sup = false) => !!((t.reply_at || t.kind === 'problem') && qLate(t, !!sup));
// who holds a ticket right now
function ticketHolder(t) {
  if (t.closed_at) return null;
  if (t.kind === 'problem') return t.sent_doctor_at && !t.reply_at ? 'doctor' : t.to_sup ? 'supervisor' : 'coordinator';
  if (t.returned_at) return 'cs'; if (!t.sent_doctor_at) return 'coordinator'; if (!t.reply_at) return 'doctor'; if (!t.returned_at) return 'coordinator'; return 'cs';
}
/* ---------- score weights (admin-editable), meetings, manual adjustment ---------- */
const DEF_W = { doctor: { dl: 30, video: 35, q: 10, instr: 10, comm: 5, vol: 10, meet: 0 }, coordinator: { tasks: 40, reviews: 10, accuracy: 20, meet: 10, ideas: 5, subs: 10, complaints: 5 }, supervisor: { tasks: 40, team: 25, problems: 15, reports: 10, meet: 10 }, cs: { ontime: 100, meet: 0 } };
const W_LABELS = { tasks: 'المهام اليومية', accuracy: 'دقة القرارات', ideas: 'جودة الأفكار', complaints: 'شكاوى الطلبة', dl: 'الالتزام بالمهلة', video: 'جودة الفيديو', q: 'النوتس', instr: 'الالتزام بالتعليمات', comm: 'التواصل', subs: 'الاشتراكات مقابل المتوقع', deadlines: 'المهل', problems: 'المشاكل', checklist: 'مهام اليوم', delays: 'التأخيرات', reports: 'التقرير اليومي', ontime: 'الردود في معادها', vol: 'حجم الشغل (عدد المحاضرات)', meet: 'الالتزام بالميتينج' };
// v2.39 the batch followers' score is off (their work is light now); the owner can turn it back on
const coordScoresOn = () => { try { return setting('coord_scores') === '1'; } catch { return false; } };
const qReq2 = () => { try { return setting('q_required') === '1'; } catch { return false; } };
function weights(role) {
  let w = {}; try { w = JSON.parse(setting('score_weights') || '{}')[role] || {}; } catch {}
  // weights saved before v2.8 have no "vol": make room for it (others scaled to 90)
  if (role === 'coordinator' && ('deadlines' in w || 'problems' in w)) w = {};
  if (role === 'coordinator' && !('tasks' in w)) w = {}; // v2.46.7 the new items (the old saved weights don't apply)
  if (role === 'supervisor' && ('subs' in w || 'delays' in w)) w = {}; if (role === 'supervisor' && !('tasks' in w)) w = {}; // v2.46.8 the new items // v2.19 supervisors on points too // v2.17 new points system replaces the old split
  if (role === 'doctor' && Object.keys(w).length && w.vol == null) { const k = 0.9; for (const x of Object.keys(w)) w[x] = Math.round(w[x] * k * 10) / 10; w.vol = 10; }
  const out = { ...DEF_W[role], ...w };
  // v2.39 doctors don't send a questions file any more: its points go to the video quality
  if (role === 'doctor' && !qReq2()) { if (out.q) out.video = (out.video || 0) + out.q; delete out.q; } // v2.46.11 not shown at all (was «0/0»); its weight stays with the video unless the admin moves it in the settings
  return out;
}
const scoreMonth = w => dayStr(w ? Math.min(w.to - 1, now()) : now()).slice(0, 7);
function scoreExtra(id, month) { return one('SELECT meet_pct, adj FROM score_extra WHERE user_id=? AND month=?', id, month) || {}; }
// parts already in points (except null = not measured → full marks); adds meeting + manual adjustment, clamps 0..100
function finishScore(sc, role, id, w, extraAdj = 0) {
  const W = weights(role), x = scoreExtra(id, scoreMonth(w));
  const mp = require('./meetings').meetPct(id, w || monthWin(scoreMonth(w))); sc.meet_pct = mp;
  sc.meet = W.meet * (mp == null ? 1 : clamp(mp, 0, 1));
  const parts = Object.keys(W).reduce((s, k) => s + (sc[k] ?? W[k]), 0);
  sc.adj = (x.adj || 0) + extraAdj; sc.max = W; sc.total = Math.round(clamp(parts + sc.adj, 0, 100));
  return sc;
}
// v2.24 the name of whoever follows the lecture's batch now (shown to the doctor; name only)
function followerName(l) { const r = one('SELECT u.name FROM batches b JOIN users u ON u.id=b.coordinator_id WHERE b.id=?', l.batch_id) || one('SELECT name FROM users WHERE id=?', l.coordinator_id); return r ? r.name : null; }
function decorate(l) {
  const b = one('SELECT b.code, b.year, u.name uni FROM batches b JOIN universities u ON u.id=b.university_id WHERE b.id=?', l.batch_id) || {};
  const d = one('SELECT name FROM users WHERE id=?', l.doctor_id) || {}, c = one('SELECT name FROM users WHERE id=?', l.coordinator_id) || {};
  const qs = l.no_q ? 'na' : fileState(l.q_at, l.q_ok_at, l.sent_at, l.excused || l.deferred);
  return { ...l, batch_code: b.code, batch_year: b.year, university: b.uni, doctor: d.name, coordinator: c.name, state: lectureState(l),
    v_state: fileState(l.video_at, l.video_ok_at, l.sent_at, l.excused || l.deferred), q_state: qs,
    v_late: isLate(l.video_at, l.sent_at, l.excused || l.deferred), q_late: isLate(l.q_at, l.sent_at, l.excused || l.deferred), upload_late: uploadLate(l), upload_both_late: uploadLate(l, true), deadline_at: l.sent_at + deadline(), type_label: typeLabel(l), covers_names: coversOf(l),
    ok_by_name: l.ok_by && l.ok_by !== l.coordinator_id ? nameRole(l.ok_by) : null, uploaded_by_name: l.uploaded_by && l.uploaded_by !== l.coordinator_id ? nameRole(l.uploaded_by) : null };
}
const coversOf = l => { try { const ids = JSON.parse(l.covers || '[]').map(Number).filter(Boolean); return ids.length ? all(`SELECT name FROM lectures WHERE id IN (${ids.join(',')}) ORDER BY sent_at`).map(x => x.name) : []; } catch { return []; } };
const nameRole = id => { const x = one('SELECT name, role FROM users WHERE id=?', id); return x ? `${x.name}${x.role === 'supervisor' ? ' (المشرف)' : x.role === 'admin' ? ' (الأدمن)' : ''}` : null; };

/* ---------- doctors ---------- */
// most lectures delivered by any doctor in the same window (volume is measured against him)
function volRef(w) {
  const rows = w ? all('SELECT doctor_id, COUNT(*) n FROM lectures WHERE sent_at>=? AND sent_at<? AND video_at IS NOT NULL AND (q_at IS NOT NULL OR no_q=1) GROUP BY doctor_id', w.from, w.to)
    : all('SELECT doctor_id, COUNT(*) n FROM lectures WHERE video_at IS NOT NULL AND (q_at IS NOT NULL OR no_q=1) GROUP BY doctor_id');
  return rows.reduce((m, r) => Math.max(m, r.n), 0);
}
function doctorStats(id, w) {
  const ls = w ? all('SELECT * FROM lectures WHERE doctor_id=? AND sent_at>=? AND sent_at<?', id, w.from, w.to) : all('SELECT * FROM lectures WHERE doctor_id=?', id);
  const doc = one('SELECT * FROM doctors WHERE user_id=?', id) || { capacity: 3, adj: 0 };
  let due = 0, onTime = 0, lateEver = 0, lateNow = 0, deliveredN = 0; const vT = [], qT = [];
  const t0 = dayStart(), m0 = now() - 30 * DAY; let today = 0, month = 0;
  for (const l of ls) {
    for (const [at, arr] of [[l.video_at, vT], [l.q_at, qT]]) {
      if (fileState(at, 1, l.sent_at, l.excused || l.deferred) !== 'pending') { due++; if (!isLate(at, l.sent_at, l.excused || l.deferred)) onTime++; }
      if (at && !(l.no_q && arr === qT)) arr.push(at - l.sent_at);
    }
    if (isLate(l.video_at, l.sent_at, l.excused || l.deferred) || isLate(l.q_at, l.sent_at, l.excused || l.deferred)) lateEver++;
    if (lectureState(l) === 'late') lateNow++;
    if (delivered(l)) { deliveredN++; const d = deliveredAt(l); if (d >= t0) today++; if (d >= m0) month++; }
  }
  // capacity shortfall: days in last 30 where lectures sent within capacity weren't delivered on time
  const byDay = {};
  for (const l of ls) if (l.sent_at >= m0 && now() - l.sent_at > deadline()) (byDay[dayStr(l.sent_at)] ||= []).push(l);
  let shortDays = 0;
  for (const arr of Object.values(byDay)) { const capped = arr.sort((a, b) => a.sent_at - b.sent_at).slice(0, doc.capacity); if (capped.some(l => isLate(l.video_at, l.sent_at, l.excused || l.deferred) || isLate(l.q_at, l.sent_at, l.excused || l.deferred))) shortDays++; }
  const rated = ls.filter(l => l.r_video != null);
  const comp = ratio(onTime, due);
  // few lectures = not proven yet: results are pulled toward an average until there's enough work
  // (compliance: like 6 extra files at 75%; quality: like 3 extra lectures at 75%)
  const shrink = (sum, n, k) => (sum + k * 0.75) / (n + k);
  const W = weights('doctor'), pt = (f, k) => (f == null ? null : W[k] * f);
  const fr = (k, max) => (rated.length ? clamp(shrink(rated.reduce((s, l) => s + clamp((l[k] || 0) / max, 0, 1), 0), rated.length, 3), 0, 1) : null);
  const vol = W.vol ? clamp(deliveredN / Math.max(1, volRef(w)), 0, 1) : 0;
  const sc = finishScore({ dl: W.dl * (due ? shrink(onTime, due, 6) : 1), video: pt(fr('r_video', 40), 'video'), q: pt(fr('r_q', 10), 'q'), instr: pt(fr('r_instr', 10), 'instr'), comm: pt(fr('r_comm', 5), 'comm'), vol: W.vol * vol }, 'doctor', id, w, doc.adj || 0);
  const sentToday = ls.filter(l => l.sent_at >= t0).length;
  return { assigned: ls.length, delivered: deliveredN, open: ls.filter(l => !delivered(l)).length, lateNow, lateEver, compliance: comp,
    avgVideo: vT.length ? vT.reduce((a, b) => a + b, 0) / vT.length : null, avgQ: qT.length ? qT.reduce((a, b) => a + b, 0) / qT.length : null,
    today, month, shortDays, capacity: doc.capacity, sentToday, rated: rated.length, score: sc, adj: doc.adj || 0 };
}

/* ---------- subscriptions ---------- */
const latestSubs = bid => all('SELECT count, day FROM subs WHERE batch_id=? ORDER BY day DESC, id DESC LIMIT 2', bid);
function subsRatio(bids, upto) {
  const rs = [];
  for (const id of bids) { const b = one('SELECT expected_subs FROM batches WHERE id=?', id); const s = upto ? one('SELECT count FROM subs WHERE batch_id=? AND day<=? ORDER BY day DESC, id DESC LIMIT 1', id, upto) : latestSubs(id)[0]; if (b && b.expected_subs > 0 && s) rs.push(clamp(s.count / b.expected_subs, 0, 1)); }
  return rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : 1;
}

/* ---------- team ratings ---------- */
const defWin = () => { const w = monthWin(dayStr().slice(0, 7)); return { from: w.from, to: Math.min(w.to, now() + 1) }; }; // v2.29 points are always «this month so far», same number everywhere
// daily tasks count as missing only after their deadline (default 10 pm) — before that they're "still has time"
const ckDeadline = (day = dayStr()) => { const hm = /^\d{2}:\d{2}$/.test(setting('checklist_deadline') || '') ? setting('checklist_deadline') : '22:00'; return Date.parse(`${day}T${hm}:00${tzOffset(Date.parse(day + 'T12:00:00Z'))}`); };
const ckDue = (day, t = now()) => day < dayStr(t) || t >= ckDeadline(day);
const winDays = w => Math.max(1, Math.ceil((Math.min(w.to, now()) - w.from) / DAY));
/* v2.17 تقييم ماسك الدفعة بالنقط (من 100، الأساسي 60). Automatic parts are strict: full at 98%+, half at 90%, zero at 80% or less. */
const COORD_ITEMS = { tasks: 'المهام اليومية (سرعة الاستجابة في أوقات الشغل)', reviews: 'تنظيم المراجعات قبل الامتحانات', accuracy: 'دقة القرارات', meet: 'الالتزام بالميتنج', ideas: 'جودة الأفكار', subs: 'الاشتراكات مقابل المتوقع', complaints: 'شكاوى الطلبة' };
const COORD_ITEMS_V1 = { org: 'تنظيم المحاضرات وسرعة ملفات الليدرز', upload: 'رفع وترتيب الفيديو', rate: 'تقييم المحاضرات', reviews: 'تنظيم المراجعات قبل الامتحانات', urge: 'استعجال الدكاترة والأسئلة والمشاكل', meet: 'الميتنج الأسبوعي', channels: 'القنوات العامة', checklist: 'مهام اليوم', subs: 'الاشتراكات' };
const GIVEN = [];
// v2.29 five difficulty levels: [full marks from %, half marks at %, zero at or below %]
const SCORE_LV = { very_easy: [85, 65, 45], easy: [90, 75, 60], medium: [95, 85, 70], hard: [98, 90, 80], very_hard: [99, 95, 88] };
const PRIOR_N = 3; // an item with few events leans toward 60% instead of jumping to 0 or 100
function strictN(ok, total) { if (!total) return 0.6; const s = strict(ok / total); return (total * s + PRIOR_N * 0.6) / (total + PRIOR_N); }
function strict(r) {
  if (r == null) return 0.6; // nothing to measure this month → stays at his salary level (60%)
  const LV = SCORE_LV, [f, h, z] = LV[setting('score_level')] || LV.medium, p = r * 100; // صعوبة التقييم لكل أكاديمية
  return p >= f ? 1 : p >= h ? 0.5 + 0.5 * (p - h) / (f - h) : p > z ? 0.5 * (p - z) / (h - z) : 0;
}
// المراجعات قبل الامتحانات: filled from module exams (v2.18); no exam in the period → neutral 60%
function reviewsFrac(bids, w) { try { return require('./modules').reviewsFrac(bids, w); } catch { return 0.6; } }
const itemAdj = (id, month) => Object.fromEntries(all('SELECT item, delta FROM score_items WHERE user_id=? AND month=?', id, month).map(r => [r.item, r.delta]));
// v2.46.7 the new score (from the day this version started); months before it keep the old one
const v2From = () => { let v = setting('coord_v2_from'); if (!v) { v = String(Date.now()); try { run("INSERT INTO settings(key,value) VALUES('coord_v2_from',?) ON CONFLICT(key) DO NOTHING", v); } catch { /* */ } } return Number(v) || 0; };
const coordV1 = w => (w ? w.to : now()) <= v2From();
const coordItems = month => (month && coordV1(monthWin(month)) ? COORD_ITEMS_V1 : COORD_ITEMS);
const V1_W = { org: 15, upload: 15, rate: 10, reviews: 15, urge: 15, meet: 10, channels: 10, checklist: 5, subs: 5 };
function coordinatorStats(id, w = defWin()) {
  if (coordV1(w)) return coordinatorStatsV1(id, w);
  const bids = all(`SELECT id FROM batches WHERE coordinator_id=? AND ${REAL_B}`, id).map(r => r.id), W = weights('coordinator'), month = scoreMonth(w), adj = itemAdj(id, month), CT = require('./coordtasks');
  const w2 = { from: Math.max(w.from, v2From()), to: w.to }, tf = CT.tasksFrac(bids, w2);
  const auto = { tasks: W.tasks * tf, reviews: W.reviews * reviewsFrac(bids, w2), accuracy: W.accuracy * CT.accuracyFrac(id, bids, w2), ideas: W.ideas * 0.6, subs: W.subs * subsRatio(bids, dayStr(Math.min(w.to - 1, now()))), complaints: W.complaints * CT.complaintsFrac(bids, w2) };
  const sc = {}; for (const k of Object.keys(auto)) sc[k] = k === 'tasks' ? Math.max(-W.tasks / 2, Math.min(W[k], auto[k] + (adj[k] || 0))) : clamp(auto[k] + (adj[k] || 0), 0, W[k]); // the tasks can go below 0: taken off the total
  sc.auto = auto; sc.adj_items = adj;
  const s = finishScore(sc, 'coordinator', id, w);
  if (s.meet_pct == null) s.meet = W.meet * 0.6;
  s.meet_auto = s.meet; s.meet = clamp(s.meet + (adj.meet || 0), 0, W.meet);
  s.total = Math.round(clamp(Object.keys(W).reduce((a, k) => a + (s[k] ?? 0), 0) + (s.adj || 0), 0, 100));
  const tk = all(`SELECT * FROM tickets WHERE batch_id IN (${inList(bids)}) AND created_at>=? AND created_at<?`, w.from, w.to);
  let lfDue = 0, lfOk = 0; try { const LD = require('./leaders'); LD.ensure(); const c = LD.cfg(); for (const f of all(`SELECT * FROM lfiles WHERE batch_id IN (${inList(bids)}) AND status NOT IN ('draft','cancel') AND received_at>=? AND received_at<?`, w.from, w.to)) { const lt = LD.lateOf(f, c); if (lt.doc_open && !lt.doc_late) continue; lfDue++; if (!lt.sup_late && !lt.doc_late && !lt.by_sup) lfOk++; } } catch { /* */ }
  return { batches: bids.length, replyLate: tk.filter(t => qLate(t)).length, uploadLate: 0, openProblems: tk.filter(t => t.kind === 'problem' && !t.closed_at).length, unrated: 0, wrongFiles: 0, leaderFiles: lfDue, leaderFilesLate: lfDue - lfOk, score: s, v2: true };
}
function coordinatorStatsV1(id, w = defWin()) { // the months before v2.46.7: the old items and weights
  const weightsV1 = () => V1_W;
  const bids = all(`SELECT id FROM batches WHERE coordinator_id=? AND ${REAL_B}`, id).map(r => r.id), W = weightsV1(), month = scoreMonth(w), adj = itemAdj(id, month);
  const tk = all(`SELECT * FROM tickets WHERE batch_id IN (${inList(bids)}) AND created_at>=? AND created_at<?`, w.from, w.to);
  const ls = all(`SELECT * FROM lectures WHERE batch_id IN (${inList(bids)}) AND sent_at>=? AND sent_at<?`, w.from, w.to);
  // تنظيم المحاضرات: files the supervisor reviewed without finding a mistake
  const fr = ls.filter(l => l.fr_at), frOk = fr.filter(l => l.fr_ok);
  // v2.27 + speed on leader files: sent to the supervisor and to the doctor in time, by him (if the supervisor had to do it, it's not his)
  let lfDue = 0, lfOk = 0; try { const LD = require('./leaders'); LD.ensure(); const c = LD.cfg();
    for (const f of all(`SELECT * FROM lfiles WHERE batch_id IN (${inList(bids)}) AND status NOT IN ('draft','cancel') AND received_at>=? AND received_at<?`, w.from, w.to)) { const lt = LD.lateOf(f, c); if (lt.doc_open && !lt.doc_late) continue; lfDue++; if (!lt.sup_late && !lt.doc_late && !lt.by_sup) lfOk++; } } catch {}
  // رفع وترتيب: approved lectures uploaded in time on BOTH the dashboard and the private channel
  const appr = ls.filter(l => l.video_ok_at && l.q_ok_at), upOk = appr.filter(l => l.uploaded_at && l.up_dash && l.up_chan && !uploadLate(l));
  const upDue = appr.filter(l => l.uploaded_at || uploadLate(l));
  // تقييم المحاضرات: delivered + approved lectures he rated
  const vOk = ls.filter(l => l.video_ok_at), rated = vOk.filter(l => l.qa_at);
  // استعجال: doctors on time in his batches + questions/problems handled in time
  let dDue = 0, dOk = 0; for (const l of ls) for (const at of [l.video_at, l.no_q ? -1 : l.q_at]) { if (at === -1) continue; if (fileState(at, 1, l.sent_at, l.excused || l.deferred) !== 'pending') { dDue++; if (!isLate(at, l.sent_at, l.excused || l.deferred)) dOk++; } }
  const rep = tk.filter(t => t.reply_at || t.closed_at || qLate(t)), repOk = rep.filter(t => !qLate(t));
  let days = Math.min(winDays(w), 31); if (w.from <= now() && now() < w.to && !ckDue(dayStr())) days = Math.max(1, days - 1);
  const ck = (key) => (one(`SELECT COUNT(*) n FROM checklist WHERE user_id=? AND done=1 AND item${key ? '=' : '<>'}? AND period>=? AND period<=? AND period NOT LIKE 'W%'`, id, 'post', dayStr(w.from), dayStr(Math.min(w.to - 1, now()))) || {}).n;
  const others = Object.keys(DAILY).length - 1;
  const auto = {
    org: W.org * strictN(frOk.length + lfOk, fr.length + lfDue),
    upload: W.upload * strictN(upOk.length, upDue.length),
    rate: W.rate * strictN(rated.length, vOk.length),
    reviews: W.reviews * reviewsFrac(bids, w),
    urge: W.urge * strictN(dOk + repOk.length, dDue + rep.length),
    channels: (W.channels / 2) * clamp(ck(true) / days, 0, 1),
    checklist: W.checklist * clamp(ck(false) / (others * days), 0, 1),
    subs: W.subs * subsRatio(bids, dayStr(Math.min(w.to - 1, now())))
  };
  const sc = {}; for (const k of Object.keys(auto)) sc[k] = clamp(auto[k] + (adj[k] || 0), 0, W[k]);
  sc.auto = auto; sc.adj_items = adj;
  const s = finishScore(sc, 'coordinator', id, w); s.max = W; s.v1 = true;
  if (s.meet_pct == null) s.meet = W.meet * 0.6; // no meeting this month → neutral
  s.meet_auto = s.meet; s.meet = clamp(s.meet + (adj.meet || 0), 0, W.meet);
  s.total = Math.round(clamp(Object.keys(W).reduce((a, k) => a + (s[k] ?? 0), 0) + (s.adj || 0), 0, 100));
  return { batches: bids.length, replyLate: rep.length - repOk.length, uploadLate: appr.length - upOk.length, openProblems: tk.filter(t => t.kind === 'problem' && !t.closed_at).length, unrated: vOk.length - rated.length, wrongFiles: fr.length - frOk.length, leaderFiles: lfDue, leaderFilesLate: lfDue - lfOk, score: s };
}
function coordinatorStatsOld(id, w = defWin()) {
  const bids = all(`SELECT id FROM batches WHERE coordinator_id=? AND ${REAL_B}`, id).map(r => r.id);
  const tk = all(`SELECT * FROM tickets WHERE batch_id IN (${inList(bids)}) AND created_at>=? AND created_at<?`, w.from, w.to);
  const lim = num('coord_reply_minutes') * 60e3;
  const rep = tk.filter(t => t.reply_at || (t.kind === 'question' && !t.direct && (t.sent_doctor_at || qLate(t)))), repOk = rep.filter(t => !qLate(t));
  const ls = all(`SELECT * FROM lectures WHERE batch_id IN (${inList(bids)}) AND sent_at>=? AND sent_at<?`, w.from, w.to).filter(l => l.video_ok_at && l.q_ok_at);
  const upOk = ls.filter(l => !uploadLate(l));
  const probs = tk.filter(t => t.kind === 'problem'), probsClosed = probs.filter(t => t.closed_at);
  let days = Math.min(winDays(w), 31); if (w.from <= now() && now() < w.to && !ckDue(dayStr())) days = Math.max(1, days - 1); // today counts only after the deadline
  const items = Object.keys(DAILY).length * days;
  const done = (one(`SELECT COUNT(*) n FROM checklist WHERE user_id=? AND done=1 AND period>=? AND period<=? AND period NOT LIKE 'W%'`, id, dayStr(w.from), dayStr(Math.min(w.to - 1, now()))) || {}).n;
  const W = weights('coordinator'), s = finishScore({ subs: W.subs * subsRatio(bids, dayStr(Math.min(w.to - 1, now()))), deadlines: W.deadlines * ratio(repOk.length + upOk.length, rep.length + ls.length), problems: W.problems * ratio(probsClosed.length, probs.length), checklist: W.checklist * clamp(done / items, 0, 1) }, 'coordinator', id, w);
  return { batches: bids.length, replyLate: rep.length - repOk.length, uploadLate: ls.length - upOk.length, openProblems: probs.length - probsClosed.length, score: s };
}
/* v2.19 تقييم المشرف بالنقط: أداء التيم 35 · مراجعة الملفات 15 · مراجعة الداشبورد 15 · مشاكل الطلبة المفتوحة 15 · التقرير اليومي 10 · الميتنج 10 */
const SUP_ITEMS = { tasks: 'المهام (سرعة الاستجابة في أوقات الشغل)', team: 'أداء التيم (متوسط تقييم المتابعين)', problems: 'مشاكل الطلبة المفتوحة', reports: 'التقرير اليومي', meet: 'الالتزام بالميتنج' };
const SUP_V1_W = { team: 35, files: 15, dash: 15, problems: 15, reports: 10, meet: 10 };
const SUP_ITEMS_V1 = { team: 'أداء التيم (متوسط نقط ماسكين الدفعات)', files: 'مراجعة الملفات المرسلة وملفات الليدرز المتأخرة', dash: 'مراجعة الداشبورد ومهام اليوم', problems: 'مشاكل الطلبة المفتوحة', reports: 'التقرير اليومي', meet: 'الميتنج الأسبوعي' };
// v2.46.19 the followers' score turned off in settings → «أداء التيم» isn't counted at all (it used to count as 0 of 25): the rest is out of 100
function supTotal(s, W, team) { const off = team == null && W.team > 0, sum = Object.keys(W).filter(k => !(off && k === 'team')).reduce((a, k) => a + (s[k] ?? 0), 0);
  if (off) s.team_off = true; return Math.round(clamp((off ? sum * 100 / (100 - W.team) : sum) + (s.adj || 0), 0, 100)); }
function supervisorStats(id, w = defWin()) { // v2.46.8 the same system as the follower (from the day it started); older months keep the old one
  if (coordV1(w)) return supervisorStatsV1(id, w);
  const bids = all(`SELECT id FROM batches WHERE supervisor_id=? AND ${REAL_B}`, id).map(r => r.id), W = weights('supervisor'), month = scoreMonth(w), adj = itemAdj(id, month), CT = require('./coordtasks'), w2 = { from: Math.max(w.from, v2From()), to: w.to };
  const coords = all(`SELECT DISTINCT coordinator_id id FROM batches WHERE supervisor_id=? AND coordinator_id IS NOT NULL AND ${REAL_B}`, id).map(r => r.id).filter(c => one("SELECT 1 FROM users WHERE id=? AND active=1 AND role='coordinator'", c));
  const team = !coordScoresOn() ? null : coords.length ? coords.reduce((s, c) => s + coordinatorStats(c, w).score.total, 0) / coords.length / 100 : 0.6;
  const probs = all(`SELECT * FROM tickets WHERE kind='problem' AND batch_id IN (${inList(bids)}) AND created_at>=? AND created_at<?`, w.from, w.to), sla = (num('issue_sla_hours') || 24) * H, pOk = probs.filter(p => (p.closed_at || now()) - p.created_at <= sla);
  let days = Math.min(winDays(w), 31); if (w.from <= now() && now() < w.to && !ckDue(dayStr())) days = Math.max(1, days - 1);
  const reps = (one('SELECT COUNT(*) n FROM reports WHERE user_id=? AND day>=? AND day<=?', id, dayStr(w.from), dayStr(Math.min(w.to - 1, now()))) || {}).n;
  const tf = CT.supTasksFrac(bids, w2);
  const auto = { tasks: W.tasks * tf, team: team == null ? null : W.team * clamp(team, 0, 1), problems: W.problems * strictN(pOk.length, probs.length), reports: W.reports * clamp(reps / days, 0, 1) };
  const sc = {}; for (const k of Object.keys(auto)) sc[k] = auto[k] == null ? null : k === 'tasks' ? Math.max(-W.tasks / 2, Math.min(W[k], auto[k] + (adj[k] || 0))) : clamp(auto[k] + (adj[k] || 0), 0, W[k]);
  sc.auto = auto; const s = finishScore(sc, 'supervisor', id, w);
  if (s.meet_pct == null) s.meet = W.meet * 0.6; s.meet_auto = s.meet; s.meet = clamp(s.meet + (adj.meet || 0), 0, W.meet);
  s.total = supTotal(s, W, team);
  const ls = all(`SELECT * FROM lectures WHERE batch_id IN (${inList(bids)}) AND sent_at>=? AND sent_at<?`, w.from, w.to), fr = ls.filter(l => l.fr_sent_at), frOk = fr.filter(l => bizMs('supervisor', l.fr_sent_at, l.fr_at || now(), id) <= timing('supervisor', id).review * 6e4);
  const appr = ls.filter(l => l.video_ok_at && l.q_ok_at), up = appr.filter(l => !uploadLate(l, true));
  return { batches: bids.length, coordinators: coords.length, team_avg: team == null ? null : Math.round(team * 100), filesLate: fr.length - frOk.length, dashDays: 0, bothLate: appr.length - up.length, openProblems: probs.filter(p => !p.closed_at).length, lateNow: ls.filter(l => lectureState(l) === 'late').length, score: s, v2: true };
}
function supervisorStatsV1(id, w = defWin()) {
  const bids = all(`SELECT id FROM batches WHERE supervisor_id=? AND ${REAL_B}`, id).map(r => r.id), W = SUP_V1_W, month = scoreMonth(w), adj = itemAdj(id, month);
  const ls = all(`SELECT * FROM lectures WHERE batch_id IN (${inList(bids)}) AND sent_at>=? AND sent_at<?`, w.from, w.to);
  const coords = all(`SELECT DISTINCT coordinator_id id FROM batches WHERE supervisor_id=? AND coordinator_id IS NOT NULL AND ${REAL_B}`, id).map(r => r.id).filter(c => one("SELECT 1 FROM users WHERE id=? AND active=1 AND role='coordinator'", c));
  const team = !coordScoresOn() ? null : coords.length ? coords.reduce((s, c) => s + coordinatorStats(c, w).score.total, 0) / coords.length / 100 : 0.6;
  const fr = ls.filter(l => l.fr_sent_at), frOk = fr.filter(l => bizMs('supervisor', l.fr_sent_at, l.fr_at || now(), id) <= timing('supervisor', id).review * 6e4);
  // v2.27 leader files the coordinator missed: the supervisor had sla_esc more minutes to send them to the doctor
  let escDue = 0, escOk = 0; try { const LD = require('./leaders'); LD.ensure(); const c = LD.cfg();
    for (const f of all(`SELECT * FROM lfiles WHERE batch_id IN (${inList(bids)}) AND status NOT IN ('draft','cancel') AND received_at>=? AND received_at<?`, w.from, w.to)) { const lt = LD.lateOf(f, c); if (!lt.doc_late || (lt.doc_open && !lt.esc_late)) continue; escDue++; if (!lt.esc_late) escOk++; } } catch {}
  const probs = all(`SELECT * FROM tickets WHERE kind='problem' AND batch_id IN (${inList(bids)}) AND created_at>=? AND created_at<?`, w.from, w.to), sla = (num('issue_sla_hours') || 24) * H;
  const pOk = probs.filter(p => (p.closed_at || now()) - p.created_at <= sla);
  let days = Math.min(winDays(w), 31); if (w.from <= now() && now() < w.to && !ckDue(dayStr())) days = Math.max(1, days - 1);
  const d0 = dayStr(w.from), d1 = dayStr(Math.min(w.to - 1, now()));
  const reps = (one('SELECT COUNT(*) n FROM reports WHERE user_id=? AND day>=? AND day<=?', id, d0, d1) || {}).n, dash = (one("SELECT COUNT(*) n FROM sup_checks WHERE user_id=? AND kind='dash' AND day>=? AND day<=?", id, d0, d1) || {}).n;
  const auto = { team: team == null ? null : W.team * clamp(team, 0, 1), files: W.files * strictN(frOk.length + escOk, fr.length + escDue), dash: W.dash * clamp((dash / days + (one(`SELECT COUNT(*) n FROM checklist WHERE user_id=? AND done=1 AND period>=? AND period<=? AND period NOT LIKE 'W%' AND item IN (${Object.keys(SUP_DAILY).map(k => `'${k}'`).join(',')})`, id, d0, d1) || {}).n / (Object.keys(SUP_DAILY).length * days)) / 2, 0, 1), problems: W.problems * strictN(pOk.length, probs.length), reports: W.reports * clamp(reps / days, 0, 1) };
  const sc = {}; for (const k of Object.keys(auto)) sc[k] = clamp(auto[k] + (adj[k] || 0), 0, W[k]);
  sc.auto = auto;
  const s = finishScore(sc, 'supervisor', id, w); s.max = W; s.v1 = true;
  if (s.meet_pct == null) s.meet = W.meet * 0.6;
  s.meet_auto = s.meet; s.meet = clamp(s.meet + (adj.meet || 0), 0, W.meet);
  s.total = supTotal(s, W, team);
  const appr = ls.filter(l => l.video_ok_at && l.q_ok_at), up = appr.filter(l => !uploadLate(l, true));
  return { batches: bids.length, coordinators: coords.length, team_avg: Math.round(team * 100), filesLate: fr.length - frOk.length, dashDays: dash, bothLate: appr.length - up.length, openProblems: probs.filter(p => !p.closed_at).length, lateNow: ls.filter(l => lectureState(l) === 'late').length, score: s };
}
function supervisorStatsOld(id, w = defWin()) {
  const bids = all(`SELECT id FROM batches WHERE supervisor_id=? AND ${REAL_B}`, id).map(r => r.id);
  const ls = all(`SELECT * FROM lectures WHERE batch_id IN (${inList(bids)}) AND sent_at>=? AND sent_at<?`, w.from, w.to);
  let due = 0, ok = 0; for (const l of ls) for (const at of [l.video_at, l.q_at]) if (fileState(at, 1, l.sent_at, l.excused || l.deferred) !== 'pending') { due++; if (!isLate(at, l.sent_at, l.excused || l.deferred)) ok++; }
  const appr = ls.filter(l => l.video_ok_at && l.q_ok_at); const up = appr.filter(l => !uploadLate(l, true));
  const reps_ = all(`SELECT * FROM tickets WHERE reply_at IS NOT NULL AND batch_id IN (${inList(bids)}) AND created_at>=? AND created_at<?`, w.from, w.to), repOk = reps_.filter(t => !returnLate(t, true));
  due += reps_.length; ok += repOk.length;
  // v2.16 lecture files he had to confirm
  for (const l of ls.filter(x => x.fr_sent_at)) { due++; if (bizMs('supervisor', l.fr_sent_at, l.fr_at || now(), id) <= timing('supervisor', id).review * 6e4) ok++; }
  const probs = all(`SELECT * FROM tickets WHERE kind='problem' AND batch_id IN (${inList(bids)}) AND created_at>=? AND created_at<?`, w.from, w.to);
  const open = probs.filter(p => !p.closed_at).length;
  const days = Math.min(winDays(w), 31);
  const reps = (one('SELECT COUNT(*) n FROM reports WHERE user_id=? AND day>=? AND day<=?', id, dayStr(w.from), dayStr(Math.min(w.to - 1, now()))) || {}).n;
  const W = weights('supervisor'), s = finishScore({ subs: W.subs * subsRatio(bids, dayStr(Math.min(w.to - 1, now()))), delays: W.delays * ratio(ok + up.length, due + appr.length), problems: W.problems * (1 - ratio(open, probs.length, 0)), reports: W.reports * clamp(reps / days, 0, 1) }, 'supervisor', id, w);
  return { batches: bids.length, bothLate: (appr.length - up.length) + (reps_.length - repOk.length), openProblems: open, lateNow: ls.filter(l => lectureState(l) === 'late').length, score: s };
}
function csStats(id, w = defWin()) {
  const lim = num('cs_reply_minutes') * 60e3;
  const tk = all('SELECT * FROM tickets WHERE returned_at IS NOT NULL AND returned_at>=? AND returned_at<?', w.from, w.to);
  const mine = tk.filter(t => t.delivered_by === id || (!t.delivered_by && t.created_by === id));
  const ok = mine.filter(t => t.delivered_at && t.delivered_at - t.returned_at <= lim);
  return { handled: mine.length, late: mine.length - ok.length, created: (one('SELECT COUNT(*) n FROM tickets WHERE created_by=? AND created_at>=? AND created_at<?', id, w.from, w.to) || {}).n, score: finishScore({ ontime: weights('cs').ontime * ratio(ok.length, mine.length) }, 'cs', id, w).total };
}
function monthWin(m) { // 'YYYY-MM'
  const [y, mo] = m.split('-').map(Number); const nx = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
  const from = Date.parse(`${m}-01T00:00:00${tzOffset(Date.parse(m + '-15T12:00:00Z'))}`), to = Date.parse(`${nx}-01T00:00:00${tzOffset(Date.parse(nx + '-15T12:00:00Z'))}`);
  return { from, to };
}

/* ---------- finance ---------- */
function payable(userId, until = now(), sentBefore = 9e15) { // sentBefore: month-close = only lectures sent before the month ends
  const u = one('SELECT id, role, salary FROM users WHERE id=?', userId);
  const lecs = u.role === 'doctor' ? all('SELECT id, name, type, price, batch_id, sent_at, video_at, q_at FROM lectures WHERE doctor_id=? AND settlement_id IS NULL AND video_at IS NOT NULL AND q_at IS NOT NULL AND MAX(video_at,q_at)<=? AND sent_at<?', userId, until, sentBefore) : [];
  const pens = all("SELECT id, reason, amount FROM penalties WHERE user_id=? AND status='approved' AND settlement_id IS NULL AND amount>0", userId);
  const bons = all('SELECT id, note, amount FROM bonuses WHERE user_id=? AND settlement_id IS NULL', userId);
  const extra = all('SELECT id, note, amount FROM extra_pay WHERE user_id=? AND settlement_id IS NULL', userId);
  const byType = {}; for (const l of lecs) { const t = (byType[l.type] ||= { n: 0, sum: 0 }); t.n++; t.sum += l.price; }
  const gross = lecs.reduce((s, l) => s + l.price, 0) + (u.role !== 'doctor' ? u.salary : 0) + extra.reduce((s, e) => s + e.amount, 0);
  const bonus = bons.reduce((s, b) => s + b.amount, 0), deductions = pens.reduce((s, p) => s + p.amount, 0);
  const pendingLecs = u.role === 'doctor' ? (one('SELECT COUNT(*) n FROM lectures WHERE doctor_id=? AND settlement_id IS NULL AND (video_at IS NULL OR q_at IS NULL)', userId) || {}).n : 0;
  return { lecs, pens, bons, extra, byType, salary: u.role !== 'doctor' ? u.salary : 0, gross, bonus, deductions, net: gross + bonus - deductions, pendingLecs };
}

/* ---------- daily summary + AI prompt ---------- */
// what's behind each number on the dashboard (opened by tapping the card)
function summaryList(u, key, t = now()) {
  const t0 = dayStart(t), t1 = t0 + DAY, inDay = x => x && x >= t0 && x < t1, T = now();
  const names = Object.fromEntries(all('SELECT id, name FROM users').map(x => [x.id, x.name])), bm = Object.fromEntries(all('SELECT id, code, coordinator_id FROM batches').map(b => [b.id, b]));
  const lec = l => ({ type: 'lecture', id: l.id, title: `#${l.id} ${l.name}`, who: names[l.doctor_id] || '—', batch: (bm[l.batch_id] || {}).code || '', coord: names[(bm[l.batch_id] || {}).coordinator_id] || '—',
    at: l.sent_at, state: lectureState(l), late_ms: lectureState(l) === 'late' ? T - l.sent_at - deadline() : 0 });
  const tkt = x => ({ type: 'ticket', id: x.id, title: `${x.kind === 'problem' ? 'مشكلة' : 'سؤال'} #${x.id}${x.student ? ` · ${x.student}` : ''}`, body: String(x.body).slice(0, 100), who: ticketHolder(x) === 'doctor' ? names[x.doctor_id] : ticketHolder(x) === 'cs' ? 'خدمة العملاء' : names[(bm[x.batch_id] || {}).coordinator_id] || '—', batch: (bm[x.batch_id] || {}).code || '', at: x.created_at, age_ms: T - x.created_at });
  const ls = scopedLectures(u), ids = batchIds(u), tk = all(`SELECT * FROM tickets WHERE ${ids ? `batch_id IN (${inList(ids)})` : '1=1'}`);
  const lim = num('coord_reply_minutes') * 60e3, csLim = num('cs_reply_minutes') * 60e3;
  const M = {
    sent: () => ls.filter(l => inDay(l.sent_at)).map(lec), videos: () => ls.filter(l => inDay(l.video_at)).map(lec), qfiles: () => ls.filter(l => inDay(l.q_at) && !l.no_q).map(lec),
    uploaded: () => ls.filter(l => inDay(l.uploaded_at)).map(lec), lateNow: () => ls.filter(l => lectureState(l) === 'late').map(lec).sort((a, b) => b.late_ms - a.late_ms),
    toUpload: () => ls.filter(l => lectureState(l) === 'upload').map(lec), questions: () => tk.filter(x => x.kind === 'question' && inDay(x.created_at)).map(tkt),
    ticketsLate: () => tk.filter(x => (x.reply_at && (x.returned_at || x.closed_at || T) - x.reply_at > lim) || (x.returned_at && (x.delivered_at || x.closed_at || T) - x.returned_at > csLim)).filter(x => inDay(x.created_at) || !x.closed_at).map(tkt),
    problemsOpen: () => tk.filter(x => x.kind === 'problem' && !x.closed_at).map(tkt).sort((a, b) => b.age_ms - a.age_ms),
  };
  return (M[key] || (() => []))();
}
function daySummary(u, t = now()) {
  const t0 = dayStart(t), t1 = t0 + DAY, ls = scopedLectures(u);
  const inDay = x => x && x >= t0 && x < t1;
  const ids = batchIds(u), tk = all(`SELECT * FROM tickets WHERE ${ids ? `batch_id IN (${inList(ids)})` : '1=1'}`);
  const lim = num('coord_reply_minutes') * 60e3, csLim = num('cs_reply_minutes') * 60e3;
  return {
    sent: ls.filter(l => inDay(l.sent_at)).length, videos: ls.filter(l => inDay(l.video_at)).length, qfiles: ls.filter(l => inDay(l.q_at) && !l.no_q).length,
    uploaded: ls.filter(l => inDay(l.uploaded_at)).length, lateNow: ls.filter(l => lectureState(l) === 'late').length,
    progress: ls.filter(l => lectureState(l) === 'progress').length, toUpload: ls.filter(l => lectureState(l) === 'upload').length,
    questions: tk.filter(x => x.kind === 'question' && inDay(x.created_at)).length,
    ticketsLate: tk.filter(x => (x.reply_at && (x.returned_at || x.closed_at || now()) - x.reply_at > lim) || (x.returned_at && (x.delivered_at || x.closed_at || now()) - x.returned_at > csLim)).filter(x => inDay(x.created_at) || !x.closed_at).length,
    problemsNew: tk.filter(x => x.kind === 'problem' && inDay(x.created_at)).length, problemsClosed: tk.filter(x => x.kind === 'problem' && inDay(x.closed_at)).length,
    problemsOpen: tk.filter(x => x.kind === 'problem' && !x.closed_at).length,
  };
}
const REV_NAME = /(re?v[ie]?s[iy]?on|revison|\brevs?\b|review|مراجع)/i; // v2.47 «Revision», «Revesion», «Rev», «مراجعة»
function batchRows(u) {
  const ids = batchIds(u);
  return all(`SELECT b.*, un.name uni, un.code ucode, s.name supervisor, c.name coordinator FROM batches b JOIN universities un ON un.id=b.university_id
    LEFT JOIN users s ON s.id=b.supervisor_id LEFT JOIN users c ON c.id=b.coordinator_id WHERE b.active=1 ${ids ? `AND b.id IN (${inList(ids)})` : ''} ORDER BY un.code, b.code`)
    .map(b => {
      // v2.19 module exams are the source now (old batch exams still counted if any)
      let mex = []; try { require('./modules').ensure(); mex = all("SELECT e.id, e.date, m.name || COALESCE(' · ' || e.title, '') name, COALESCE(m.no_rev,0) no_rev, m.id module_id, e.coord_done_at, e.sup_ok_at FROM module_exams e JOIN modules m ON m.id=e.module_id WHERE m.batch_id=? AND e.date>=? ORDER BY e.date", b.id, dayStr()); } catch {}
      const exams = [...mex, ...all("SELECT id, date, name, 'b' src FROM exams WHERE batch_id=? AND date>=? ORDER BY date", b.id, dayStr())].sort((x, y) => x.date.localeCompare(y.date)); // v2.46.11 the module exams (a batch with no modules yet keeps its own until it has one)
      b.exam_date = exams[0] ? exams[0].date : null; b.exam_note = exams[0] ? exams[0].name : null; b.exams = exams;
      const ls = all('SELECT * FROM lectures WHERE batch_id=?', b.id), sb = latestSubs(b.id);
      const days = b.exam_date ? Math.ceil((Date.parse(b.exam_date + 'T00:00:00Z') - Date.parse(dayStr() + 'T00:00:00Z')) / DAY) : null;
      // v2.47 a revision counts once the doctor explained it (the video): with the notes there's often no second file, so «delivered» never came and the batch was warned «مفيش مراجعات» with its revisions done
      const revisions = ls.filter(l => l.type === 'revision' && l.video_at).length, ex0 = exams[0] || null;
      // the exam's module (or the batch): a revision explained, or sent to the doctor lately; also one sent as an ordinary lecture named «Revision / مراجعة»
      const revNear = ls.filter(l => (l.type === 'revision' || REV_NAME.test(l.name || '')) && (l.video_at || l.sent_at > now() - 60 * DAY) && (!ex0 || !ex0.module_id || !l.module_id || l.module_id === ex0.module_id)).length;
      const nxs = (() => { try { return one("SELECT SUM(s.subs) n, MAX(s.at) at FROM module_subs s JOIN modules m ON m.id=s.module_id WHERE m.batch_id=? AND m.status='open' AND m.nerdio_ok=1 AND s.course_id=m.nerdio_course_id AND s.subs IS NOT NULL", b.id) /* v2.46.13 the last numbers we have, even if the last try failed */; } catch { return null; } })(); // v2.46.12 from Nerdio every day (the running modules)
      return { ...b, subs: nxs && nxs.n != null ? nxs.n : sb[0]?.count ?? null, subs_src: nxs && nxs.n != null ? 'nerdio' : 'hand', subs_prev: nxs && nxs.n != null ? null : sb[1]?.count ?? null, subs_day: nxs && nxs.n != null ? dayStr(nxs.at) : sb[0]?.day ?? null, lectures: ls.filter(l => delivered(l) && l.type !== 'revision').length,
        revisions, qfiles: ls.filter(l => l.q_at && !l.no_q).length, lateNow: ls.filter(l => lectureState(l) === 'late').length,
        problems: (one("SELECT COUNT(*) n FROM tickets WHERE kind='problem' AND batch_id=? AND closed_at IS NULL", b.id) || {}).n,
        exam_days: days, exam_alert: days != null && days >= 0 && days <= num('exam_alert_days') && revNear === 0 && b.rev_mode !== 'none' && !(ex0 && (ex0.no_rev || ex0.coord_done_at || ex0.sup_ok_at)) }; // v2.47 exempted / revisions confirmed for this exam → no warning // v2.47 a batch / module exempted from revisions never warns «مفيش مراجعات»
    }).map(b => (seeSubs(u) ? b : { ...b, subs: null, subs_prev: null, subs_src: null, subs_day: null, expected_subs: null })); // v2.53
}
// v2.53 subscriber numbers: never a follower; a supervisor only if the academy's setting «أعداد المشتركين تظهر للمشرفين» is on
function seeSubs(u) { return !!u && (!!u.owner_id || ['admin', 'cs'].includes(u.role) || (u.role === 'supervisor' && setting('sup_subs') !== '0')); }
function alerts(u) {
  const out = [];
  for (const l of scopedLectures(u)) {
    const st = lectureState(l);
    if (st === 'late') out.push({ type: 'late', lecture_id: l.id, text: `محاضرة متأخرة: ${l.name}`, at: l.sent_at });
    else if (uploadLate(l) && !l.uploaded_at) out.push({ type: 'upload', lecture_id: l.id, text: `محاضرة معتمدة ومارفعتش: ${l.name}`, at: l.sent_at });
  }
  const ids = batchIds(u), lim = num('coord_reply_minutes') * 60e3, csLim = num('cs_reply_minutes') * 60e3;
  if (u.role !== 'doctor') for (const t of all(`SELECT * FROM tickets WHERE closed_at IS NULL ${ids ? `AND batch_id IN (${inList(ids)})` : ''}`)) {
    if (t.reply_at && !t.returned_at && now() - t.reply_at > lim) out.push({ type: 'ticket', ticket_id: t.id, text: `تذكرة #${t.id}: رد الدكتور مارجعش لخدمة العملاء`, at: t.reply_at });
    if (t.returned_at && !t.delivered_at && now() - t.returned_at > csLim) out.push({ type: 'ticket', ticket_id: t.id, text: `تذكرة #${t.id}: الرد ماوصلش للطالب`, at: t.returned_at });
  }
  if (u.role !== 'doctor' && u.role !== 'cs') for (const b of batchRows(u)) if (b.exam_alert) out.push({ type: 'exam', batch_id: b.id, text: `امتحان ${b.code} بعد ${b.exam_days} يوم ومفيش مراجعات`, at: 0 });
  if (u.role === 'admin') {
    // v2.47.1 a class already subscribing in the next year on Nerdio → time for «🎓 سنة دراسية جديدة»
    try { const y = require('./customers').yearHint(); if (y) out.push({ type: 'year', text: `🎓 شكلها سنة دراسية جديدة: ${y.n} طالب من دفعة ${y.no} بقوا في ${y.batch} من اشتراكاتهم على نيرديو. لما السنة تبدأ دوس «🎓 سنة دراسية جديدة»`, at: 0 }); } catch { /* */ }
    for (const p of all("SELECT p.id, u.name FROM penalties p JOIN users u ON u.id=p.user_id WHERE p.status='proposed'")) out.push({ type: 'penalty', penalty_id: p.id, text: `قرار على ${p.name} مستني اعتمادك`, at: 0 });
    for (const p of all("SELECT p.id, u.name FROM penalties p JOIN users u ON u.id=p.user_id WHERE p.objection IS NOT NULL AND p.reply IS NULL")) out.push({ type: 'penalty', penalty_id: p.id, text: `${p.name} قدّم اعتراض`, at: 0 });
    for (const t of all("SELECT t.user_id, t.problem, t.problem_at, u.name FROM transfer_msgs t JOIN users u ON u.id=t.user_id WHERE t.problem IS NOT NULL AND t.confirmed_at IS NULL AND t.problem_at>?", now() - 7 * DAY)) out.push({ type: 'transfer', user_id: t.user_id, text: `${t.name}: مشكلة في التحويل · ${t.problem.slice(0, 60)}`, at: t.problem_at });
    for (const t of all("SELECT t.user_id, t.created_at, u.name FROM transfer_msgs t JOIN users u ON u.id=t.user_id WHERE t.needs_confirm=1 AND t.confirmed_at IS NULL AND t.problem IS NULL AND t.created_at<? AND t.created_at>?", now() - DAY, now() - 14 * DAY)) out.push({ type: 'transfer', user_id: t.user_id, text: `${t.name} لسه ماأكدش استلام التحويل`, at: t.created_at });
    for (const a of all("SELECT a.user_id, a.detail, a.at, u.name FROM audit a JOIN users u ON u.id=a.user_id WHERE a.action='profile_change' AND a.at>? ORDER BY a.at DESC LIMIT 20", now() - 3 * DAY)) out.push({ type: 'profile', user_id: a.user_id, text: `${a.name} ${JSON.parse(a.detail || '{}').what || 'غيّر بياناته'}`, at: a.at });
  }
  return out.sort((a, b) => a.at - b.at);
}
const fmtDur = ms => { if (ms == null) return '—'; const h = Math.floor(ms / H), m = Math.round((ms % H) / 60e3); return h ? `${h}س ${m}د` : `${m}د`; };
function aiPrompt(t = now()) {
  const admin = { role: 'admin', id: 0 }, s = daySummary(admin, t), y = daySummary(admin, t - DAY);
  const L = []; const brand = setting('brand');
  L.push(`أنت محلل عمليات لأكاديمية ${brand} لشرح المحاضرات الطبية لطلبة جامعات سعودية.`, `حلّل بيانات يوم ${dayStr(t)} وقارنها بأمس.`, '');
  L.push('[الملخص العام] (النهارده / أمس)');
  L.push(`محاضرات اتبعتت: ${s.sent} / ${y.sent} | فيديوهات اتسلمت: ${s.videos} / ${y.videos} | ملفات أسئلة: ${s.qfiles} / ${y.qfiles} | اترفعت: ${s.uploaded} / ${y.uploaded}`);
  L.push(`متأخرة الآن: ${s.lateNow} | قيد التنفيذ: ${s.progress} | مستنية رفع: ${s.toUpload}`);
  L.push(`أسئلة جديدة: ${s.questions} / ${y.questions} | تذاكر عدّت المهلة: ${s.ticketsLate} | مشاكل جديدة: ${s.problemsNew} | اتحلت: ${s.problemsClosed} | مفتوحة: ${s.problemsOpen}`, '');
  L.push('[الدفعات] الكود | الجامعة | المسؤول | الاشتراكات (آخر قراءة / اللي قبلها / المتوقع) | متأخر | مشاكل الطلبة | محاضرات | مراجعات | أقرب امتحان');
  for (const b of batchRows(admin)) L.push(`${b.code} | ${b.uni} ${b.year} | ${b.coordinator || '—'} | ${b.subs ?? '—'} / ${b.subs_prev ?? '—'} / ${b.expected_subs || '—'} | ${b.lateNow} | ${b.problems} | ${b.lectures} | ${b.revisions} | ${b.exam_date ? `${b.exam_date} (بعد ${b.exam_days} يوم)` : '—'}`);
  L.push('', '[الدكاترة] الاسم | اتبعتله النهارده | المحاضرات المتفق عليها في اليوم | متأخر الآن | أيام تقصير (30 يوم) | الالتزام | التقييم | متوسط تسليم الفيديو');
  for (const d of all("SELECT id, name FROM users WHERE role='doctor' AND active=1")) { const x = doctorStats(d.id); if (!x.assigned) continue; L.push(`${d.name} | ${x.sentToday} | ${x.capacity} | ${x.lateNow} | ${x.shortDays} | ${Math.round(x.compliance * 100)}% | ${x.score.total} | ${fmtDur(x.avgVideo)}`); }
  L.push('', '[مسؤولين الدفعات] الاسم | ردود اتأخرت | رفع اتأخر | مشاكل الطلبة | إنجاز الليستة النهارده | التقييم');
  for (const c of all("SELECT id, name FROM users WHERE role='coordinator' AND active=1")) { const x = coordinatorStats(c.id); const done = (one('SELECT COUNT(*) n FROM checklist WHERE user_id=? AND period=? AND done=1', c.id, dayStr(t)) || {}).n; L.push(`${c.name} | ${x.replyLate} | ${x.uploadLate} | ${x.openProblems} | ${done}/${Object.keys(DAILY).length} | ${x.score.total}`); }
  L.push('', '[خدمة العملاء] الاسم | تذاكر اتعاملت معاها | اتأخرت | الالتزام');
  for (const c of all("SELECT id, name FROM users WHERE role='cs' AND active=1")) { const x = csStats(c.id); L.push(`${c.name} | ${x.handled} | ${x.late} | ${x.score}%`); }
  L.push('', '[تقارير المشرفين]');
  for (const r of all("SELECT u.name, r.body FROM reports r JOIN users u ON u.id=r.user_id WHERE u.role='supervisor' AND r.day=?", dayStr(t))) L.push(`- ${r.name}: ${r.body}`);
  L.push('', 'المطلوب:', '1. أهم 3 حاجات حصلت النهارده.', '2. الاتجاهات: إيه اللي بيتحسن وإيه اللي بيسوء.', '3. المخاطر الجاية: امتحانات قربت ومفيش مراجعات، دفعات اشتراكاتها تحت المتوقع، دكاترة تأخيرهم بيتكرر.', '4. مين محتاج تدخل مني، بالاسم والسبب.', '5. من 3 لـ 5 إجراءات محددة أعملها بكرة.', '', 'القواعد: اعتمد على الأرقام اللي فوق بس، ولو فيه بيانات ناقصة قول. اكتب باختصار وبالعامية المصرية.');
  return L.join('\n');
}
/* ---------- auto daily report ---------- */
function dailyReport(u, t = now()) {
  const t0 = dayStart(t), t1 = t0 + DAY, T = Math.min(t1, now()), D = deadline(), day = dayStr(t);
  const ids = batchIds(u), bw = `${ids ? `batch_id IN (${inList(ids)})` : '1=1'} AND ${realB()}`; // v2.46.23 no training batch in the report
  const names = Object.fromEntries(all('SELECT id, name FROM users').map(x => [x.id, x.name]));
  const bmap = Object.fromEntries(all('SELECT id, code, coordinator_id, supervisor_id FROM batches').map(b => [b.id, b]));
  const who = bid => { const b = bmap[bid] || {}; return { batch_code: b.code || '', coordinator: names[b.coordinator_id] || '—', supervisor: names[b.supervisor_id] || '—' }; };
  const late = [];
  for (const l of all(`SELECT * FROM lectures WHERE ${bw} AND sent_at<? AND excused=0`, T - D)) {
    const vMiss = !l.video_at || l.video_at > T, qMiss = !l.no_q && (!l.q_at || l.q_at > T);
    if (!vMiss && !qMiss) continue;
    late.push({ id: l.id, name: l.name, type: l.type, priority: l.priority, since: l.sent_at + D, late_ms: T - l.sent_at - D, missing: [vMiss && 'الفيديو', qMiss && fileLbl()].filter(Boolean), doctor: names[l.doctor_id] || '—', ...who(l.batch_id) });
  }
  late.sort((a, b) => a.since - b.since);
  const lim = num('coord_reply_minutes') * 60e3, csLim = num('cs_reply_minutes') * 60e3, before = x => x && x < T;
  const tk = all(`SELECT * FROM tickets WHERE ${bw} AND created_at<? AND (closed_at IS NULL OR closed_at>=?)`, T, T);
  const problems = tk.filter(x => x.kind === 'problem').map(x => ({ id: x.id, body: x.body.slice(0, 160), student: x.student, age_ms: T - x.created_at, created_at: x.created_at, ...who(x.batch_id) })).sort((a, b) => b.age_ms - a.age_ms);
  const lateQ = [], waitingDoctor = [];
  const g = supGrace(), both = (base, lateMs) => (lateMs > g ? `${base.coordinator} + المشرف ${base.supervisor}` : base.coordinator);
  for (const x of tk) {
    const base = { id: x.id, body: x.body.slice(0, 160), student: x.student, priority: x.priority, due_at: x.due_at, ...who(x.batch_id), doctor: names[x.doctor_id] || null };
    if (x.due_at && x.due_at < T) { const h = ticketHolder({ ...x, closed_at: null }); lateQ.push({ ...base, stage: `عدّى المهلة اللي اتحددت (${x.kind === 'problem' ? 'مشكلة' : 'سؤال'})`, owner: h === 'doctor' ? `د. ${base.doctor || '—'}` : h === 'cs' ? 'خدمة العملاء' : both(base, T - x.due_at), late_ms: T - x.due_at }); continue; }
    if (x.kind !== 'question') continue;
    if (before(x.returned_at)) { if (T - x.returned_at > csLim) lateQ.push({ ...base, stage: 'الرد ماوصلش للطالب', owner: 'خدمة العملاء', late_ms: T - x.returned_at - csLim }); }
    else if (!before(x.sent_doctor_at)) { if (T - x.created_at > lim) lateQ.push({ ...base, stage: 'لسه مااتبعتش للدكتور', owner: both(base, T - x.created_at - lim), late_ms: T - x.created_at - lim }); }
    else if (!before(x.reply_at)) waitingDoctor.push({ ...base, age_ms: T - x.sent_doctor_at });
    else if (!before(x.returned_at)) { if (T - x.reply_at > lim) lateQ.push({ ...base, stage: 'الدكتور رد ومارجعش لخدمة العملاء', owner: both(base, T - x.reply_at - lim), late_ms: T - x.reply_at - lim }); }
    else if (T - x.returned_at > csLim) lateQ.push({ ...base, stage: 'الرد ماوصلش للطالب', owner: 'خدمة العملاء', late_ms: T - x.returned_at - csLim });
  }
  lateQ.sort((a, b) => (b.priority || 1) - (a.priority || 1) || b.late_ms - a.late_ms); waitingDoctor.sort((a, b) => b.age_ms - a.age_ms);
  // team: what's missing today
  const team = [], lastDayOfWeek = new Date(day + 'T12:00:00Z').getUTCDay() === 5; // Friday ends the Sat-Fri week
  const coords = u.role === 'supervisor' ? all("SELECT DISTINCT u.id, u.name FROM batches b JOIN users u ON u.id=b.coordinator_id WHERE b.supervisor_id=? AND u.active=1", u.id) : all("SELECT id, name FROM users WHERE role='coordinator' AND active=1 ORDER BY name");
  for (const c of coords) {
    const done = new Set(all('SELECT item FROM checklist WHERE user_id=? AND done=1 AND period IN (?,?)', c.id, day, weekStr(t)).map(r => r.item));
    // v2.46.7 his tasks are measured by themselves: what's still waiting past its time
    let tt = null; try { tt = require('./coordtasks').today(c.id, day); } catch { /* */ }
    const miss = tt ? tt.tasks.filter(x => x.late).map(x => `${x.label} (${x.late} عدّى وقتها)`) : [];
    if (lastDayOfWeek && !done.has('ideas')) miss.push(WEEKLY.ideas + ' (أسبوعي)');
    const due = ckDue(day), tot = tt ? tt.tasks.length : 0;
    team.push({ id: c.id, name: c.name, role: 'coordinator', missing: due ? miss : [], pending: due ? [] : (tt ? tt.tasks.filter(x => x.open && !x.late).map(x => x.label) : []), deadline: ckDeadline(day), total: tot, done: tt ? tt.tasks.filter(x => !x.late).length : 0 });
  }
  if (u.role === 'admin') {
    for (const s of all("SELECT id, name FROM users WHERE role='supervisor' AND active=1 ORDER BY name")) {
      const has = one('SELECT 1 FROM reports WHERE user_id=? AND day=?', s.id, day);
      team.push({ id: s.id, name: s.name, role: 'supervisor', missing: has ? [] : ['التقرير اليومي'], total: 1, done: has ? 1 : 0 });
    }
    const stale = all(`SELECT b.code, (SELECT MAX(day) FROM subs s WHERE s.batch_id=b.id) last FROM batches b WHERE b.active=1 AND ${realB('b.id')}`).filter(b => !b.last || (Date.parse(day + 'T00:00:00Z') - Date.parse(b.last + 'T00:00:00Z')) / DAY > 7);
    if (setting('subs_by_hand') === '1') team.push({ id: 0, name: 'خدمة العملاء', role: 'cs', missing: stale.length ? [`تسجيل اشتراكات ${stale.length} دفعة عدّى عليها أكتر من 7 أيام${stale.length <= 6 ? ` (${stale.map(b => b.code).join('، ')})` : ''}`] : [], total: 1, done: stale.length ? 0 : 1 });
  }
  // delivered today
  const dl = all(`SELECT * FROM lectures WHERE ${bw} AND video_at IS NOT NULL AND q_at IS NOT NULL AND MAX(video_at,q_at)>=? AND MAX(video_at,q_at)<?`, t0, t1)
    .map(l => ({ id: l.id, name: l.name, type: l.type, price: l.price, doctor: names[l.doctor_id] || '—', batch_code: (bmap[l.batch_id] || {}).code, late: isLate(l.video_at, l.sent_at, l.excused || l.deferred) || isLate(l.q_at, l.sent_at, l.excused || l.deferred) }));
  const byType = {}; for (const l of dl) { const x = (byType[l.type] ||= { n: 0, sum: 0 }); x.n++; x.sum += l.price; }
  // what was going on that day, and how it ended up: solved on time / solved late / still open now
  const NOW = now(), SLA = (Number(setting('issue_sla_hours') ?? 24) || 24) * 3600e3, outcome = [];
  for (const x of all(`SELECT * FROM tickets WHERE ${bw} AND created_at<? AND (closed_at IS NULL OR closed_at>=?) AND (returned_at IS NULL OR returned_at>=? OR closed_at IS NULL)`, t1, t0, t0)) {
    const done = x.kind === 'question' ? (x.returned_at || x.closed_at) : x.closed_at, lim = x.due_at || x.created_at + SLA;
    outcome.push({ type: x.kind, id: x.id, title: `${x.kind === 'problem' ? (x.to_sup ? 'شكوى' : 'مشكلة') : 'سؤال'} #${x.id}${x.student ? ` · ${x.student}` : ''}`, body: String(x.body).slice(0, 120), ...who(x.batch_id),
      status: !done ? 'open' : done > lim ? 'late' : 'ok', done_at: done || null, took_ms: (done || NOW) - x.created_at, late_ms: Math.max(0, (done || NOW) - lim) });
  }
  for (const l of late) { const L2 = one('SELECT video_at, q_at, no_q FROM lectures WHERE id=?', l.id) || {}, fin = L2.video_at && (L2.no_q || L2.q_at) ? Math.max(L2.video_at, L2.q_at || 0) : null;
    outcome.push({ type: 'lecture', id: l.id, title: `محاضرة #${l.id} · ${l.name}`, body: `${l.doctor} · ناقص: ${l.missing.join(' و')}`, batch_code: l.batch_code, coordinator: l.coordinator, supervisor: l.supervisor, status: fin ? 'late' : 'open', done_at: fin, took_ms: (fin || NOW) - l.since, late_ms: (fin || NOW) - l.since }); }
  const outc = { ok: outcome.filter(x => x.status === 'ok'), late: outcome.filter(x => x.status === 'late'), open: outcome.filter(x => x.status === 'open') };
  return { day, at: T, late, problems, lateQ, waitingDoctor, team, outcome: outc, ck_deadline: ckDeadline(day), ck_due: ckDue(day), delivered: { n: dl.length, total: dl.reduce((s, l) => s + l.price, 0), byType, list: dl } };
}
function dailyReportText(r, brand = setting('brand')) {
  const m = n => (Math.round(n * 100) / 100).toLocaleString('en-US'), cap = (arr, n, f) => [...arr.slice(0, n).map(f), ...(arr.length > n ? [`… و${arr.length - n} كمان في اللوحة`] : [])];
  const L = [`📋 تقرير ${brand} اليومي · ${r.day}`, ''];
  L.push(`✅ اتشرح النهارده: ${r.delivered.n} محاضرة · الإجمالي ${m(r.delivered.total)}`);
  for (const [t, x] of Object.entries(r.delivered.byType)) L.push(`   ${TYPES[t]}: ${x.n} = ${m(x.sum)}`);
  L.push('', `⏰ محاضرات متأخرة: ${r.late.length}`);
  L.push(...cap(r.late, 15, l => `• #${l.id} ${l.name} · دفعة ${l.batch_code}\n   متأخرة من ${fmtDur(l.late_ms)} · ناقص ${l.missing.join(' و')}\n   د. ${l.doctor} · المسؤول: ${l.coordinator} · المشرف: ${l.supervisor}`));
  L.push('', `❗ مشاكل الطلبة المفتوحة: ${r.problems.length}`);
  L.push(...cap(r.problems, 10, p => `• #${p.id} دفعة ${p.batch_code} · مفتوحة من ${fmtDur(p.age_ms)} · ${p.coordinator}\n   ${p.body.slice(0, 80)}`));
  L.push('', `💬 أسئلة متأخرة: ${r.lateQ.length}${r.waitingDoctor.length ? ` · مستنية رد الدكتور: ${r.waitingDoctor.length}` : ''}`);
  L.push(...cap(r.lateQ, 10, q => `• #${q.id} دفعة ${q.batch_code} · ${q.stage} · متأخر ${fmtDur(q.late_ms)} · على: ${q.owner}`));
  const miss = r.team.filter(x => x.missing.length);
  L.push('', `📝 التاسكات الناقصة: ${miss.length ? `${miss.length} من التيم` : 'التيم كله خلّص ✓'}`);
  for (const x of miss) L.push(`• ${x.name}: ${x.missing.join('، ')}`);
  return L.join('\n').slice(0, 4000);
}
/* v2.29 the doctor's order: the supervisor's manual order first, then importance (مهم جداً → غير مهم), then the more important university, then oldest first */
function uniRank() { try { return JSON.parse(setting('uni_rank') || '{}') || {}; } catch { return {}; } }
function queueSort(ls) {
  const ur = uniRank(), bu = {}; const uniOf = l => (l.batch_id in bu ? bu[l.batch_id] : (bu[l.batch_id] = (one('SELECT university_id u FROM batches WHERE id=?', l.batch_id) || {}).u));
  const rk = l => { const r = ur[uniOf(l)]; return r == null ? 1e6 : Number(r); };
  return [...ls].sort((a, b) => ((a.queue_pos == null) - (b.queue_pos == null)) || ((a.queue_pos ?? 0) - (b.queue_pos ?? 0)) || ((b.priority ?? 1) - (a.priority ?? 1)) || (rk(a) - rk(b)) || (a.sent_at - b.sent_at));
}
const openOf = docId => all('SELECT * FROM lectures WHERE doctor_id=? AND (video_at IS NULL OR (no_q=0 AND q_at IS NULL))', docId);
// a lecture that waited behind more important ones (that came after it) isn't late, as long as the doctor keeps his daily rate since it arrived
function updateDeferrals(T = now()) {
  const D_ = deadline(); let changed = 0;
  for (const d of all('SELECT DISTINCT doctor_id id FROM lectures WHERE video_at IS NULL OR (no_q=0 AND q_at IS NULL)')) {
    const q = queueSort(openOf(d.id)), cap = Math.max(1, (one('SELECT capacity FROM doctors WHERE user_id=?', d.id) || {}).capacity || 3);
    q.forEach((x, i) => {
      let v = 0;
      if (T - x.sent_at > D_ * 0.5 && q.slice(0, i).some(y => y.sent_at > x.sent_at)) {
        const done = one('SELECT COUNT(*) n FROM lectures WHERE doctor_id=? AND video_at IS NOT NULL AND video_at>=?', d.id, x.sent_at).n, need = Math.floor(((T - x.sent_at) / DAY) * cap);
        v = done >= Math.max(1, need) || T - x.sent_at <= D_ ? 1 : 0;
      }
      if ((x.deferred || 0) !== v) { run('UPDATE lectures SET deferred=? WHERE id=?', v, x.id); changed++; }
    });
  }
  return changed;
}
function checklistItems(role) { return role === 'supervisor' ? { daily: SUP_DAILY, weekly: {} } : { daily: DAILY, weekly: WEEKLY }; }
function supervisorChecklist(id, day = dayStr()) {
  const items = all('SELECT item, done, note, done_at FROM checklist WHERE user_id=? AND period=?', id, day), map = Object.fromEntries(items.map(i => [i.item, i]));
  const bids = all('SELECT id FROM batches WHERE supervisor_id=?', id).map(b => b.id), inB = bids.length ? bids.join(',') : '0';
  const hint = {}; try {
    hint.problems = (one(`SELECT COUNT(*) n FROM tickets WHERE kind='problem' AND closed_at IS NULL AND batch_id IN (${inB})`) || {}).n;
    hint.solved = (one(`SELECT COUNT(*) n FROM tickets WHERE kind='problem' AND closed_at>=? AND batch_id IN (${inB})`, dayStart()) || {}).n;
    hint.unrated = (one(`SELECT COUNT(*) n FROM lectures WHERE batch_id IN (${inB}) AND video_ok_at IS NOT NULL AND qa_at IS NULL AND sent_at>?`, now() - 14 * DAY) || {}).n;
    hint.newDocs = (one("SELECT COUNT(*) n FROM users WHERE role='doctor' AND active=1 AND created_at>?", now() - 30 * DAY) || {}).n;
    try { require('./leaders').ensure(); hint.lfLate = all(`SELECT * FROM lfiles WHERE status IN ('new','sup') AND batch_id IN (${inB})`).filter(f => require('./leaders').lateOf(f).doc_late || require('./leaders').lateOf(f).sup_late).length; } catch {}
    try { hint.fbOpen = (one(`SELECT COUNT(*) n FROM feedback WHERE status<>'closed' AND category IN ('bad','problem') AND batch_id IN (${inB})`) || {}).n; } catch {}
  } catch {}
  return { day, role: 'supervisor', note_min: NOTE_MIN, items: Object.entries(SUP_DAILY).map(([k, label]) => ({ key: k, label, weekly: false, done: !!map[k]?.done, note: map[k]?.note || '', done_at: map[k]?.done_at || null })), hint };
}
function coordinatorReport(id, day = dayStr()) {
  const items = all('SELECT item, done, note FROM checklist WHERE user_id=? AND period IN (?,?)', id, day, weekStr(Date.parse(day + 'T12:00:00Z')));
  const map = Object.fromEntries(items.map(i => [i.item, i]));
  return { day, items: [...Object.entries(DAILY), ...Object.entries(WEEKLY)].map(([k, label]) => ({ key: k, label, weekly: !!WEEKLY[k], done: !!map[k]?.done, note: map[k]?.note || '' })), summary: daySummary({ role: 'coordinator', id }, Date.parse(day + 'T12:00:00Z')) };
}

// quality criteria rated 0..10 with sliders; an untouched slider is "not rated", never zero
const QA_ALL = [['sound', 'جودة الصوت', 'v'], ['image', 'جودة الصورة', 'v'], ['clarity', 'وضوح الشرح', 'v'], ['complete', 'اكتمال المحتوى', 'v'], ['instr', 'الالتزام بالتعليمات', 'i'], ['qq', 'جودة الأسئلة', 'q'], ['qmatch', 'تطابق الأسئلة مع المحاضرة', 'q'], ['qans', 'صحة الإجابات', 'q'], ['comm', 'التواصل والتعاون', 'c']];
const qReq = () => { try { return setting('q_required') === '1'; } catch { return false; } };
const QA = new Proxy([], { get: (_, k) => { const a = qReq() ? QA_ALL : QA_ALL.filter(x => x[2] !== 'q'); const v = a[k]; return typeof v === 'function' ? v.bind(a) : v; } }); // v2.39 no questions-file criteria
function qaScores(qa) {
  const g = { v: [], q: [], i: [], c: [] };
  for (const [k, , grp] of QA) { const x = qa[k]; if (x != null && x !== '' && isFinite(Number(x))) g[grp].push(Math.max(0, Math.min(10, Number(x)))); }
  const avg = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null), r = (a, m) => (a == null ? null : Math.round(a * m * 10) / 10);
  return { r_video: r(avg(g.v), 4), r_q: r(avg(g.q), 1), r_instr: r(avg(g.i), 1), r_comm: r(avg(g.c), 0.5) };
}
// doctor availability on a day: approved leave, reduced daily count, load
const LEVELS = { excellent: 'ممتاز', very_good: 'جيد جدًا', good: 'جيد' };
function docAvail(did, t = now()) {
  const day = dayStr(t), d = one('SELECT capacity, suspended, suspend_reason FROM doctors WHERE user_id=?', did) || { capacity: 0 };
  const req = k => one("SELECT * FROM leave_requests WHERE doctor_id=? AND kind=? AND status='approved' AND from_day<=? AND to_day>=? ORDER BY id DESC", did, k, day, day);
  const leave = req('leave'), red = req('reduce'), cap = red && red.cap != null ? Math.min(d.capacity, red.cap) : d.capacity;
  const today = one('SELECT COUNT(*) n FROM lectures WHERE doctor_id=? AND sent_at>=? AND sent_at<?', did, dayStart(t), dayStart(t) + DAY).n;
  const open = all('SELECT sent_at FROM lectures WHERE doctor_id=? AND excused=0 AND (video_at IS NULL OR (no_q=0 AND q_at IS NULL))', did), D = deadline();
  return { day, suspended: d.suspended ? { reason: d.suspend_reason } : null, leave, reduced: red, cap, baseCap: d.capacity, today, open: open.length, late: open.filter(x => t - x.sent_at > D).length, full: today >= cap };
}
const availNote = (a, name) => (a.leave ? `${name} في إجازة النهارده (لحد ${a.leave.to_day}${a.leave.reason ? ` · ${a.leave.reason}` : ''})` : a.full ? `${name} مش باقي له محاضرات النهارده${a.late ? ` (ومتأخر عنده ${a.late})` : ''}` : null); // v2.19: the daily rate itself is shown only to the main owner
// v2.46.10 notes instead of the doctor's questions file: may this doctor say «مفيش نوتس» himself? (academy setting, a doctor can be opened / closed)
const notesOn = () => setting('notes_on') !== '0';
function notesSelf(docId) { const d = one('SELECT notes_self FROM users WHERE id=?', docId) || {}; return d.notes_self === 1 || (d.notes_self == null && setting('notes_self') === '1'); }
const fileLbl = () => (notesOn() ? 'النوتس' : 'ملف الأسئلة');
module.exports = { seeSubs, realB, testBatchIds, REAL_B, notesOn, notesSelf, fileLbl, SUP_ITEMS_V1, SUP_V1_W, coordItems, COORD_ITEMS_V1, V1_W, coordV1, v2From, coordScoresOn, SCORE_LV, strictN, SUP_DAILY, NOTE_MIN, checklistItems, supervisorChecklist, uniRank, queueSort, updateDeferrals, followerName, QA, SUP_ITEMS, COORD_ITEMS, GIVEN, strict, itemAdj, TDEF, timing, bizMs, holdMs, qLate, summaryList, ckDeadline, ckDue, toEn, tzOffset, LEVELS, docAvail, availNote, QA, qaScores, DEF_W, W_LABELS, weights, KINDS, typeLabel, numList, supGrace, ticketHolder, returnLate, uploadLate, sendLim, PRIORITY, monthWin, H, DAY, now, TYPES, DAILY, WEEKLY, dayStr, weekStr, dayStart, localHM, TZ, deadline, batchIds, inList, scopedLectures, scopedDoctorIds, fileState, isLate, delivered, lectureState, uploadLate, decorate,
  doctorStats, coordinatorStats, supervisorStats, csStats, payable, daySummary, batchRows, alerts, aiPrompt, coordinatorReport, fmtDur, latestSubs, dailyReport, dailyReportText };
