'use strict';
// رسايل "شغلك دلوقتي" لكل دور، كل 6 ساعات. مفيش رسالة فاضية، و4 الفجر بتوصل صامتة.
const D = require('./db');
const { one, all, run, setting, num } = D;
const L = require('./logic');

const H = L.H, DAY = L.DAY, fmtDur = L.fmtDur;
const first = s => String(s || '').trim().split(/\s+/)[0];
const greet = (u, T) => { const h = Number(L.localHM(T).slice(0, 2)); return `${h < 12 ? 'صباح الخير' : h < 18 ? 'يومك سعيد' : 'مساء الخير'} يا ${/^د\.?\s/.test(u.name) ? u.name : first(u.name)}`; };
const cap = (arr, n, f) => [...arr.slice(0, n).map(f), ...(arr.length > n ? [`… و${arr.length - n} كمان`] : [])];
const left = (due, T) => (due > T ? `فاضل ${fmtDur(due - T)}` : `متأخرة ${fmtDur(T - due)} ⚠️`);

function doctor(u, T) {
  const Dl = L.deadline(), out = [];
  const ls = all('SELECT l.*, b.code FROM lectures l JOIN batches b ON b.id=l.batch_id WHERE l.doctor_id=? AND l.excused=0 AND (l.video_at IS NULL OR (l.no_q=0 AND l.q_at IS NULL))', u.id); L.queueSort(ls).forEach((x, i) => (ls[i] = x));
  if (ls.length) { out.push(`🎬 محاضراتك المفتوحة (${ls.length}) بالترتيب:`); out.push(...cap(ls, 10, (l, i) => `${i + 1}) ${l.name}${L.followerName(l) ? ` · 👤 ${L.followerName(l)}` : ''}\n   ${left(l.sent_at + Dl, T)} · ناقص ${[!l.video_at && 'الفيديو', !l.no_q && !l.q_at && 'ملف الأسئلة'].filter(Boolean).join(' و')}`)); }
  const qs = all("SELECT t.*, b.code FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.doctor_id=? AND t.sent_doctor_at IS NOT NULL AND t.reply_at IS NULL AND t.closed_at IS NULL ORDER BY t.priority DESC, t.sent_doctor_at", u.id);
  if (qs.length) { out.push('', `💬 أسئلة طلاب مستنية ردك (${qs.length}):`); out.push(...cap(qs, 8, t => `• #${t.id}${t.priority >= 3 ? ' مستعجل 🔴' : ''} · من ${fmtDur(T - t.sent_doctor_at)}: ${String(t.body).slice(0, 60)}`)); out.push('رد بـ Reply على رسالة السؤال.'); }
  return out;
}
function coordinator(u, T) {
  const out = [], bs = all('SELECT id, code FROM batches WHERE coordinator_id=?', u.id); if (!bs.length) return out;
  try { const LD = require('./leaders'); LD.ensure(); const c = LD.cfg(), fs_ = all(`SELECT * FROM lfiles WHERE status IN ('new','sup') AND batch_id IN (${bs.map(b => b.id).join(',')}) ORDER BY received_at`);
    if (fs_.length) { out.push(`📥 ملفات الليدرز مستنياك (${fs_.length}):`); out.push(...cap(fs_, 8, f => { const lt = LD.lateOf(f, c, T); return `• «${f.title}» دفعة ${(bs.find(b => b.id === f.batch_id) || {}).code}: ${f.status === 'new' ? `ابعتها للمشرف${lt.sup_late ? ` ⏰ متأخرة ${lt.sup_min} دقيقة` : ''}` : `ابعتها للدكتور${lt.doc_late ? ` ⏰ متأخرة ${lt.doc_min} دقيقة` : ''}`}`; })); out.push(''); } } catch {}
  { const mx = []; try { const MOD = require('./modules'); for (const b of bs) for (const x of MOD.batchIssues(b.id, T)) if (/^exam:/.test(x.key)) mx.push(`دفعة ${b.code}: ${x.text}`); } catch {} if (mx.length) { out.push(`📅 امتحانات جاية (${mx.length}):`); out.push(...cap(mx, 6, x => `• ${x}`)); out.push(''); } }
  const ids = bs.map(b => b.id).join(','), Dl = L.deadline(), upLim = num('upload_minutes') * 60e3;
  const ls = all(`SELECT l.*, b.code, d.name dname FROM lectures l JOIN batches b ON b.id=l.batch_id JOIN users d ON d.id=l.doctor_id WHERE l.batch_id IN (${ids}) AND (l.uploaded_at IS NULL)`);
  const apr = ls.filter(l => (l.video_at && !l.video_ok_at) || (!l.no_q && l.q_at && !l.q_ok_at));
  const upl = ls.filter(l => l.video_ok_at && (l.no_q || l.q_ok_at));
  const late = ls.filter(l => !l.excused && !l.deferred && (!l.video_at || (!l.no_q && !l.q_at)) && T > l.sent_at + Dl);
  if (apr.length) { out.push(`✅ مستنية تعتمدها (${apr.length}):`); out.push(...cap(apr, 6, l => `• ${l.name} · دفعة ${l.code} · ${l.dname}`)); }
  { let ak = []; try { ak = all(`SELECT l.name, b.code FROM lectures l JOIN batches b ON b.id=l.batch_id WHERE b.coordinator_id=? AND l.auto_ok_at IS NOT NULL AND l.auto_chk_at IS NULL ORDER BY l.auto_ok_at`, u.id); } catch { /* the columns come with v2.46.6 */ } if (ak.length) { out.push('', `👀 اتعتمدت لوحدها ومستنية تبص عليها وتأكدها (${ak.length}): المحاضرات ← ✅ اتعتمدت تلقائي`); out.push(...cap(ak, 6, l => `• ${l.name} · دفعة ${l.code}`)); } } // v2.46.6
  if (upl.length) { out.push('', `⬆️ معتمدة ومستنية ترفعها (${upl.length}):`); out.push(...cap(upl, 6, l => { const ok = Math.max(l.video_ok_at, l.q_ok_at || 0); return `• ${l.name} · دفعة ${l.code}${T - ok > upLim ? ` · متأخرة ${fmtDur(T - ok - upLim)} ⚠️` : ''}`; })); }
  const fwd = all(`SELECT t.*, b.code FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.batch_id IN (${ids}) AND t.kind='question' AND t.direct=0 AND t.lecture_id IS NULL AND t.sent_doctor_at IS NULL AND t.reply_at IS NULL AND t.closed_at IS NULL`);
  if (fwd.length) { out.push('', `💬 أسئلة مستنياك تبعتها للدكتور أو ترد عليها (${fwd.length}):`); out.push(...cap(fwd, 6, t => `• #${t.id} · دفعة ${t.code} · من ${fmtDur(T - t.created_at)}`)); }
  const pr = all(`SELECT t.*, b.code FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.batch_id IN (${ids}) AND t.kind='problem' AND t.to_sup=0 AND t.closed_at IS NULL ORDER BY t.created_at`);
  if (pr.length) { out.push('', `❗ مشاكل مفتوحة (${pr.length}):`); out.push(...cap(pr, 6, t => `• #${t.id} · دفعة ${t.code} · من ${fmtDur(T - t.created_at)}: ${String(t.body).slice(0, 50)}`)); }
  if (late.length) { out.push('', `⏰ دكاترة متأخرين في دفعاتك (${late.length}):`); out.push(...cap(late, 6, l => `• ${l.dname} · ${l.name} · متأخر ${fmtDur(T - l.sent_at - Dl)}`)); }
  const h = Number(L.localHM(T).slice(0, 2));
  if (h >= 12) { const day = L.dayStr(T), done = new Set(all('SELECT item FROM checklist WHERE user_id=? AND period=? AND done=1', u.id, day).map(r => r.item)); const miss = Object.entries(L.DAILY).filter(([k]) => !done.has(k)).map(([, v]) => v); if (miss.length) { out.push('', `📝 مهام النهارده اللي لسه (${miss.length})${L.ckDue(day) ? ' — عدّى المعاد 🔴' : ` — قدامك لحد ${L.localHM(L.ckDeadline(day))}`}:`); out.push(...miss.slice(0, 8).map(m => `• ${m}`)); } }
  return out;
}
function supervisor(u, T) {
  const out = [], bs = all('SELECT b.id, b.code, c.name cname FROM batches b LEFT JOIN users c ON c.id=b.coordinator_id WHERE b.supervisor_id=?', u.id); if (!bs.length) return out;
  { const mx = []; try { const MOD = require('./modules'); for (const b of bs) for (const x of MOD.batchIssues(b.id, T)) mx.push(`دفعة ${b.code}: ${x.text}`); } catch {} if (mx.length) { out.push(`📅 الموديولات والامتحانات (${mx.length}):`); out.push(...cap(mx, 8, x => `• ${x}`)); out.push(''); } }
  const ids = bs.map(b => b.id).join(','), Dl = L.deadline(), g = L.supGrace(), upLim = num('upload_minutes') * 60e3, lim = num('coord_reply_minutes') * 60e3;
  const cp = all(`SELECT t.*, b.code FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.batch_id IN (${ids}) AND t.to_sup=1 AND t.closed_at IS NULL`);
  if (cp.length) { out.push(`📣 شكاوى جاتلك ومفتوحة (${cp.length}):`); out.push(...cap(cp, 5, t => `• #${t.id} · دفعة ${t.code} · من ${fmtDur(T - t.created_at)}: ${String(t.body).slice(0, 60)}`)); }
  // things the coordinator is late on beyond your grace → yours to step in
  const step = [];
  for (const l of all(`SELECT l.*, b.code FROM lectures l JOIN batches b ON b.id=l.batch_id WHERE l.batch_id IN (${ids}) AND l.uploaded_at IS NULL AND l.video_ok_at IS NOT NULL`)) { const ok = Math.max(l.video_ok_at, l.q_ok_at || 0); if ((l.no_q || l.q_ok_at) && T - ok > upLim + g) step.push(`رفع ${l.name} · دفعة ${l.code} · متأخر ${fmtDur(T - ok - upLim)}`); }
  for (const t of all(`SELECT t.*, b.code FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.batch_id IN (${ids}) AND t.kind='question' AND t.direct=0 AND t.lecture_id IS NULL AND t.sent_doctor_at IS NULL AND t.reply_at IS NULL AND t.closed_at IS NULL`)) if (T - t.created_at > lim + g) step.push(`سؤال #${t.id} · دفعة ${t.code} ماتبعتش للدكتور من ${fmtDur(T - t.created_at)}`);
  if (step.length) { out.push('', `🙋 المسؤول اتأخر وعدّت مهلتك، محتاج تتدخل (${step.length}):`); out.push(...cap(step, 6, x => `• ${x}`)); }
  const late = all(`SELECT l.*, b.code, d.name dname FROM lectures l JOIN batches b ON b.id=l.batch_id JOIN users d ON d.id=l.doctor_id WHERE l.batch_id IN (${ids}) AND l.excused=0 AND l.deferred=0 AND (l.video_at IS NULL OR (l.no_q=0 AND l.q_at IS NULL)) AND l.sent_at<?`, T - Dl);
  if (late.length) { out.push('', `⏰ محاضرات متأخرة في دفعاتك (${late.length}):`); out.push(...cap(late, 8, l => `• ${l.dname} · ${l.name} · دفعة ${l.code} · ${fmtDur(T - l.sent_at - Dl)}`)); }
  const pr = all(`SELECT t.*, b.code FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.batch_id IN (${ids}) AND t.kind='problem' AND t.to_sup=0 AND t.closed_at IS NULL AND t.created_at<?`, T - DAY);
  if (pr.length) { out.push('', `❗ مشاكل مفتوحة من أكتر من يوم (${pr.length}):`); out.push(...cap(pr, 5, t => `• #${t.id} · دفعة ${t.code} · من ${fmtDur(T - t.created_at)}`)); }
  return out;
}
function cs(u, T) {
  const out = [], csLim = num('cs_reply_minutes') * 60e3;
  const rd = all("SELECT t.*, b.code FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.returned_at IS NOT NULL AND t.delivered_at IS NULL AND t.closed_at IS NULL ORDER BY t.returned_at");
  if (rd.length) { out.push(`📨 ردود جاهزة لسه ماوصلتش للطلاب (${rd.length}):`); out.push(...cap(rd, 8, t => `• #${t.id} · دفعة ${t.code}${t.student ? ` · ${t.student}` : ''} · جاهز من ${fmtDur(T - t.returned_at)}${T - t.returned_at > csLim ? ' ⚠️' : ''}`)); out.push('ابعتها للطالب ودوس "اتبعت للطالب".'); }
  const due = all("SELECT t.*, b.code FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.due_at IS NOT NULL AND t.delivered_at IS NULL AND t.closed_at IS NULL AND t.due_at<? ORDER BY t.due_at", T + 2 * H);
  if (due.length) { out.push('', `⏳ أسئلة/مشاكل قربت أو عدّت المهلة اللي حددتها (${due.length}):`); out.push(...cap(due, 6, t => `• #${t.id} · دفعة ${t.code} · ${t.due_at > T ? `فاضل ${fmtDur(t.due_at - T)}` : `عدّت بـ ${fmtDur(T - t.due_at)}`}`)); }
  return out;
}
function manager(u, T) {
  const O = require('./overseer'); O.ensureTables();
  const sc = O.scan(T), byK = k => sc.issues.filter(x => x.kind === k), out = [];
  const sec = (t, arr, n = 5) => { if (!arr.length) return; out.push(out.length ? '' : '', `${t} (${arr.length})`); out.push(...cap(arr, n, x => `• ${x.text}`)); };
  sec('⏰ محاضرات متأخرة', byK('late')); sec('✅ مستنية اعتماد', byK('approve'), 3); sec('⬆️ مستنية رفع', byK('upload'), 3); sec('💬 أسئلة متأخرة', byK('question'), 4); sec('❗ مشاكل وشكاوى', byK('problem'), 4); sec('🔍 حاجات غريبة', byK('odd'), 4);
  return out.filter((x, i) => !(i === 0 && x === ''));
}
const BUILD = { doctor, coordinator, supervisor, cs, admin: manager };
const TITLE = { doctor: '📋 شغلك دلوقتي', coordinator: '📋 شغل دفعاتك دلوقتي', supervisor: '📋 دفعاتك دلوقتي', cs: '📋 شغلك دلوقتي', admin: `📋 الأكاديمية دلوقتي` };

function textFor(u, T = Date.now()) {
  const b = BUILD[u.role]; if (!b) return null;
  const lines = b(u, T); if (!lines.filter(Boolean).length) return null;
  return [`${TITLE[u.role]} · ${greet(u, T)}`, '', ...lines, '', 'كل التفاصيل في /menu أو اللوحة.'].join('\n').replace(/\n{3,}/g, '\n\n').slice(0, 4000);
}
async function run_(slot, silent) {
  const bot = require('./bot'), roles = new Set(String(setting('dg_roles') ?? 'doctor,coordinator,supervisor,cs,admin').split(',')), T = Date.now();
  let sent = 0;
  for (const u of all("SELECT * FROM users WHERE active=1 AND tg_id IS NOT NULL AND tg_id!='' AND owner_id IS NULL")) {
    if (!roles.has(u.role)) continue;
    const t = textFor(u, T); if (!t) continue;
    await bot.send(u.tg_id, t, silent ? { disable_notification: true } : {}); sent++;
  }
  return sent;
}
async function tick() {
  const times = String(setting('dg_times') ?? '10:00,16:00,22:00,04:00').split(',').map(s => s.trim()).filter(s => /^\d\d:\d\d$/.test(s));
  const silent = new Set(String(setting('dg_silent') ?? '04:00').split(',').map(s => s.trim()));
  const hm = L.localHM(), now = Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5)), day = L.dayStr();
  for (const t of times) {
    const at = Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    if (now >= at && now < at + 90 && run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', `dg:${t}:${day}`, Date.now()).changes) await run_(t, silent.has(t));
  }
}
module.exports = { textFor, run: run_, tick };
