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

// v2.53 ONE numbered list «اعمل ده بالترتيب» for every role: overdue first (most late first), then due soon, then the rest as they came;
//  each line starts with what to do; «للعلم» (no numbers) at the end for what needs nothing from him. Each item may carry where it opens.
const act = (text, o = {}) => ({ k: 'act', text, at: o.at || 0, due: o.due != null ? o.due : null, go: o.go || null, g: o.g != null ? o.g : null, suffix: o.suffix || null });
const info = (text, go) => ({ k: 'info', text, go: go || null });
const SOON = 2 * H;

function doctor(u, T) {
  const Dl = L.deadline(), out = [];
  const ls = all('SELECT l.*, b.code FROM lectures l JOIN batches b ON b.id=l.batch_id WHERE l.doctor_id=? AND l.excused=0 AND (l.video_at IS NULL OR (l.no_q=0 AND l.q_at IS NULL))', u.id); L.queueSort(ls).forEach((x, i) => (ls[i] = x));
  ls.forEach((l, i) => out.push(act(`سلّم «${l.name}»${L.followerName(l) ? ` (👤 ${L.followerName(l)})` : ''} · ناقص ${[!l.video_at && 'الفيديو', !l.no_q && !l.q_at && L.fileLbl()].filter(Boolean).join(' و')}`, { at: i, due: l.deferred ? null : l.sent_at + Dl, go: { lec: l.id } })));
  const qs = all("SELECT t.*, b.code FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.doctor_id=? AND t.sent_doctor_at IS NOT NULL AND t.reply_at IS NULL AND t.closed_at IS NULL ORDER BY t.priority DESC, t.sent_doctor_at", u.id), rh = num('doctor_reply_alert_hours') * H;
  for (const t of qs) out.push(act(`رد على سؤال #${t.id}${t.priority >= 3 ? ' (مستعجل 🔴)' : ''}: ${String(t.body).slice(0, 60)}`, { at: t.sent_doctor_at, due: rh ? t.sent_doctor_at + rh : null, g: t.priority >= 3 ? 0 : null, go: { tk: t.id } }));
  if (qs.length) out.push(info('رد على السؤال بـ Reply على رسالته في البوت.'));
  return out;
}
function coordinator(u, T) {
  const out = [], bs = all('SELECT id, code FROM batches WHERE coordinator_id=?', u.id); if (!bs.length) return out;
  const code = id => (bs.find(b => b.id === id) || {}).code || '';
  try { const LD = require('./leaders'); LD.ensure(); const c = LD.cfg(), fs_ = all(`SELECT * FROM lfiles WHERE status IN ('new','sup') AND batch_id IN (${bs.map(b => b.id).join(',')}) ORDER BY received_at`);
    for (const f of fs_) { const lt = LD.lateOf(f, c, T), left = c.sla_doc - (lt.doc_min || 0); out.push(act(`جهّز ملف الليدر «${f.title}» · دفعة ${code(f.batch_id)}`, { at: f.received_at, due: T + left * 60e3, go: { lf: f.id } })); } } catch { /* */ }
  { try { const MOD = require('./modules'); for (const b of bs) for (const x of MOD.batchIssues(b.id, T)) if (/^exam:/.test(x.key)) out.push(info(`دفعة ${b.code}: ${x.text}`)); } catch { /* */ } }
  const ids = bs.map(b => b.id).join(','), Dl = L.deadline(), upLim = num('upload_minutes') * 60e3, lim = num('coord_reply_minutes') * 60e3;
  const ls = all(`SELECT l.*, b.code, d.name dname FROM lectures l JOIN batches b ON b.id=l.batch_id JOIN users d ON d.id=l.doctor_id WHERE l.batch_id IN (${ids}) AND (l.uploaded_at IS NULL)`);
  for (const l of ls.filter(l => (l.video_at && !l.video_ok_at) || (!l.no_q && l.q_at && !l.q_ok_at))) out.push(act(`اعتمد «${l.name}» · دفعة ${l.code} · ${l.dname}`, { at: Math.max(l.video_at || 0, l.q_at || 0), go: { lec: l.id } }));
  { let ak = []; try { ak = all(`SELECT l.id, l.name, l.auto_ok_at, b.code FROM lectures l JOIN batches b ON b.id=l.batch_id WHERE b.coordinator_id=? AND l.auto_ok_at IS NOT NULL AND l.auto_chk_at IS NULL ORDER BY l.auto_ok_at`, u.id); } catch { /* the columns come with v2.46.6 */ }
    for (const l of ak) out.push(act(`بص على «${l.name}» وأكّدها (اتعتمدت لوحدها) · دفعة ${l.code}`, { at: l.auto_ok_at, go: { lec: l.id } })); }
  for (const l of ls.filter(l => l.video_ok_at && (l.no_q || l.q_ok_at))) { const ok = Math.max(l.video_ok_at, l.q_ok_at || 0); out.push(act(`ارفع «${l.name}» · دفعة ${l.code}`, { at: ok, due: ok + upLim, go: { lec: l.id } })); }
  for (const t of all(`SELECT t.*, b.code FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.batch_id IN (${ids}) AND t.kind='question' AND t.direct=0 AND t.lecture_id IS NULL AND t.sent_doctor_at IS NULL AND t.reply_at IS NULL AND t.closed_at IS NULL`))
    out.push(act(`ابعت سؤال #${t.id} للدكتور أو رد عليه · دفعة ${t.code}`, { at: t.created_at, due: t.created_at + lim, go: { tk: t.id } }));
  for (const t of all(`SELECT t.*, b.code FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.batch_id IN (${ids}) AND t.kind='problem' AND t.to_sup=0 AND t.closed_at IS NULL ORDER BY t.created_at`))
    out.push(act(`حل مشكلة #${t.id} · دفعة ${t.code}: ${String(t.body).slice(0, 50)}`, { at: t.created_at, go: { tk: t.id } }));
  for (const l of ls.filter(l => !l.excused && !l.deferred && (!l.video_at || (!l.no_q && !l.q_at)) && T > l.sent_at + Dl)) out.push(act(`استعجل ${l.dname} في «${l.name}»`, { at: l.sent_at, due: l.sent_at + Dl, go: { lec: l.id } }));
  const h = Number(L.localHM(T).slice(0, 2));
  if (h >= 12) { const day = L.dayStr(T), done = new Set(all('SELECT item FROM checklist WHERE user_id=? AND period=? AND done=1', u.id, day).map(r => r.item)); const miss = Object.entries(L.DAILY).filter(([k]) => !done.has(k)).map(([, v]) => v);
    if (miss.length) out.push(act(`خلّص مهام النهارده اللي لسه (${miss.length}): ${miss.slice(0, 3).join('، ')}${miss.length > 3 ? '…' : ''}`, { at: T, due: L.ckDeadline(day), go: { view: 'checklist' } })); }
  return out;
}
function supervisor(u, T) {
  const out = [], bs = all('SELECT b.id, b.code, c.name cname FROM batches b LEFT JOIN users c ON c.id=b.coordinator_id WHERE b.supervisor_id=?', u.id); if (!bs.length) return out;
  { try { const MOD = require('./modules'); for (const b of bs) for (const x of MOD.batchIssues(b.id, T)) out.push(info(`دفعة ${b.code}: ${x.text}`)); } catch { /* */ } }
  const ids = bs.map(b => b.id).join(','), Dl = L.deadline(), g = L.supGrace(), upLim = num('upload_minutes') * 60e3, lim = num('coord_reply_minutes') * 60e3;
  for (const t of all(`SELECT t.*, b.code FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.batch_id IN (${ids}) AND t.to_sup=1 AND t.closed_at IS NULL`))
    out.push(act(`رد على شكوى #${t.id} · دفعة ${t.code}: ${String(t.body).slice(0, 60)}`, { at: t.created_at, due: t.created_at + lim, go: { tk: t.id } }));
  // things the follower is late on beyond your grace → yours to step in
  for (const l of all(`SELECT l.*, b.code FROM lectures l JOIN batches b ON b.id=l.batch_id WHERE l.batch_id IN (${ids}) AND l.uploaded_at IS NULL AND l.video_ok_at IS NOT NULL`)) { const ok = Math.max(l.video_ok_at, l.q_ok_at || 0); if ((l.no_q || l.q_ok_at) && T - ok > upLim + g) out.push(act(`ارفع «${l.name}» بنفسك (المتابع اتأخر) · دفعة ${l.code}`, { at: ok, due: ok + upLim, go: { lec: l.id } })); }
  for (const t of all(`SELECT t.*, b.code FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.batch_id IN (${ids}) AND t.kind='question' AND t.direct=0 AND t.lecture_id IS NULL AND t.sent_doctor_at IS NULL AND t.reply_at IS NULL AND t.closed_at IS NULL`)) if (T - t.created_at > lim + g) out.push(act(`ابعت سؤال #${t.id} للدكتور بنفسك (المتابع اتأخر) · دفعة ${t.code}`, { at: t.created_at, due: t.created_at + lim, go: { tk: t.id } }));
  for (const l of all(`SELECT l.*, b.code, d.name dname FROM lectures l JOIN batches b ON b.id=l.batch_id JOIN users d ON d.id=l.doctor_id WHERE l.batch_id IN (${ids}) AND l.excused=0 AND l.deferred=0 AND (l.video_at IS NULL OR (l.no_q=0 AND l.q_at IS NULL)) AND l.sent_at<?`, T - Dl))
    out.push(act(`تابع ${l.dname} في «${l.name}» · دفعة ${l.code}`, { at: l.sent_at, due: l.sent_at + Dl, go: { lec: l.id } }));
  for (const t of all(`SELECT t.*, b.code FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.batch_id IN (${ids}) AND t.kind='problem' AND t.to_sup=0 AND t.closed_at IS NULL AND t.created_at<?`, T - DAY))
    out.push(act(`اتابع مشكلة #${t.id} (مفتوحة من أكتر من يوم) · دفعة ${t.code}`, { at: t.created_at, due: t.created_at + DAY, go: { tk: t.id } }));
  return out;
}
function cs(u, T) {
  const out = [], csLim = num('cs_reply_minutes') * 60e3;
  const rd = all("SELECT t.*, b.code FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.returned_at IS NOT NULL AND t.delivered_at IS NULL AND t.closed_at IS NULL ORDER BY t.returned_at");
  for (const t of rd) out.push(act(`ابعت الرد للطالب: #${t.id} · دفعة ${t.code}${t.student ? ` · ${t.student}` : ''}`, { at: t.returned_at, due: t.returned_at + csLim, go: { tk: t.id } }));
  if (rd.length) out.push(info('بعد ما تبعت الرد للطالب دوس «اتبعت للطالب».'));
  for (const t of all("SELECT t.*, b.code FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.due_at IS NOT NULL AND t.delivered_at IS NULL AND t.closed_at IS NULL AND t.due_at<? ORDER BY t.due_at", T + 2 * H))
    if (!rd.some(x => x.id === t.id)) out.push(act(`خلّص #${t.id} قبل المهلة اللي حددتها · دفعة ${t.code}`, { at: t.created_at, due: t.due_at, go: { tk: t.id } }));
  return out;
}
function manager(u, T) {
  const O = require('./overseer'); O.ensureTables();
  const sc = O.scan(T), ORD = ['late', 'lfile', 'question', 'problem', 'upload', 'approve', 'leaders', 'odd'];
  const goOf = k => { let m = /^(late|apr|upl|price|inact):(\d+)$/.exec(k || ''); if (m) return { lec: Number(m[2]) }; m = /^lf(doc|sup):(\d+)$/.exec(k || ''); if (m) return { lf: Number(m[2]) }; m = /^(q|tk|prob|ticket)\w*:(\d+)$/.exec(k || ''); return m ? { tk: Number(m[2]) } : null; };
  return sc.issues.slice().sort((a, b) => (ORD.indexOf(a.kind) + 1 || 99) - (ORD.indexOf(b.kind) + 1 || 99) || (b.sev || 0) - (a.sev || 0))
    .map((x, i) => act(x.text, { at: i, g: x.kind === 'late' ? 0 : 2, go: goOf(x.key) }));
}
const BUILD = { doctor, coordinator, supervisor, cs, admin: manager };
const TITLE = { doctor: '📋 شغلك دلوقتي', coordinator: '📋 شغل دفعاتك دلوقتي', supervisor: '📋 دفعاتك دلوقتي', cs: '📋 شغلك دلوقتي', admin: `📋 الأكاديمية دلوقتي` };
const MAX = 12;
function itemsFor(u, T = Date.now()) {
  const b = BUILD[u.role]; if (!b) return null;
  const xs = b(u, T), acts = xs.filter(x => x.k === 'act'), inf = xs.filter(x => x.k === 'info'); if (!acts.length && !inf.length) return null;
  const grp = x => (x.g != null ? x.g : x.due != null && x.due <= T ? 0 : x.due != null && x.due - T <= SOON ? 1 : 2);
  acts.sort((a, c) => grp(a) - grp(c) || (grp(a) === 0 ? (a.due ?? T) - (c.due ?? T) : grp(a) === 1 ? a.due - c.due : (a.at || 0) - (c.at || 0)));
  const when = x => { const gg = grp(x); if (x.due == null) return ''; if (gg === 0 || x.due <= T) return ` · متأخر ${fmtDur(Math.max(60e3, T - x.due))}`; return ` · فاضل ${fmtDur(x.due - T)}`; };
  const list = acts.slice(0, MAX).map((x, i) => ({ n: i + 1, red: grp(x) === 0, text: `${grp(x) === 0 ? '🔴 ' : ''}${x.text}${x.suffix || when(x)}`, go: x.go }));
  return { title: `${TITLE[u.role]} · ${greet(u, T)}`, acts: list, more: Math.max(0, acts.length - MAX), info: inf.map(x => ({ text: x.text, go: x.go })) };
}
function textFor(u, T = Date.now()) {
  const r = itemsFor(u, T); if (!r) return null;
  const lines = [r.title, ''];
  if (r.acts.length) { lines.push('اعمل ده بالترتيب:'); for (const x of r.acts) lines.push(`${x.n}) ${x.text}`); if (r.more) lines.push(`… و${r.more} كمان`); }
  if (r.info.length) { lines.push('', 'للعلم:'); for (const x of r.info.slice(0, 8)) lines.push(`• ${x.text}`); if (r.info.length > 8) lines.push(`… و${r.info.length - 8} كمان`); }
  lines.push('', 'كل التفاصيل في /menu أو اللوحة.');
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').slice(0, 4000);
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
module.exports = { textFor, itemsFor, run: run_, tick };
