'use strict';
// بونص التقييم لمسؤولين الدفعات + تقرير شهري PDF لكل شخص + التقرير الأسبوعي الشامل
const D = require('./db');
const { one, all, run, setting } = D;
const L = require('./logic');
const { Doc } = require('./pdf');

const H = L.H, DAY = L.DAY;
const money = n => (Math.round((n || 0) * 100) / 100).toLocaleString('en-US');
const pct = x => `${Math.round((x || 0) * 100)}%`;
const ROLE = { doctor: 'دكتور', coordinator: 'مسؤول دفعة', supervisor: 'مشرف', cs: 'خدمة عملاء' };
const prevMonth = (m = L.dayStr().slice(0, 7)) => { const [y, mo] = m.split('-').map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`; };

/* ---------- coordinator performance bonus ---------- */
const bonusCfg = () => ({ on: setting('pb_on') !== '0', base: Number(setting('pb_base') ?? 60), step: Number(setting('pb_step') ?? 10), amount: Number(setting('pb_amount') ?? 1000) });
function perfBonus(score, c = bonusCfg()) {
  if (score == null || !c.on) return 0;
  const steps = score >= c.base ? Math.floor((score - c.base) / c.step) : -Math.ceil((c.base - score) / c.step);
  return steps * c.amount;
}
function scoreOf(u, month) {
  const w = L.monthWin(month);
  if (u.role === 'doctor') { const s = L.doctorStats(u.id, w); return { score: s.assigned ? s.score.total : null, s }; }
  if (u.role === 'coordinator') { if (!L.coordScoresOn()) return { score: null, s: {} }; const s = L.coordinatorStats(u.id, w); return { score: s.score.total, s }; }
  if (u.role === 'supervisor') { const s = L.supervisorStats(u.id, w); return { score: s.score.total, s }; }
  if (u.role === 'cs') { const s = L.csStats(u.id, w); return { score: s.handled ? s.score : null, s }; }
  return { score: null, s: {} };
}
function bonusPreview(uid, month = L.dayStr().slice(0, 7)) {
  const u = one('SELECT * FROM users WHERE id=?', uid); if (!u || !(u.role === 'coordinator' || (u.role === 'supervisor' && setting('pb_sup') === '1'))) return null;
  const c = bonusCfg(); if (!c.on) return null; const { score } = scoreOf(u, month);
  return { month, score, amount: perfBonus(score, c), salary: u.salary, cfg: c };
}
async function applyMonthBonuses(month) {
  const c = bonusCfg(); if (!c.on) return [];
  const bot = require('./bot'), out = [], n = Date.now();
  for (const u of all(`SELECT * FROM users WHERE active=1 AND (role='coordinator'${setting('pb_sup') === '1' ? " OR role='supervisor'" : ''})`)) {
    const { score } = scoreOf(u, month), amt = perfBonus(score, c), note = `بونص التقييم لشهر ${month} (${score}%)`;
    if (!amt || one('SELECT 1 FROM bonuses WHERE user_id=? AND note=?', u.id, note) || one('SELECT 1 FROM penalties WHERE user_id=? AND reason=?', u.id, `خصم التقييم لشهر ${month} (${score}%)`)) continue;
    if (amt > 0) run('INSERT INTO bonuses(user_id,amount,note,created_at) VALUES(?,?,?,?)', u.id, amt, note, n);
    else run("INSERT INTO penalties(user_id,reason,kind,amount,status,created_at,decided_at) VALUES(?,?,'خصم التقييم',?,'approved',?,?)", u.id, `خصم التقييم لشهر ${month} (${score}%)`, -amt, n, n);
    out.push({ id: u.id, name: u.name, score, amount: amt });
    if (u.tg_id) await bot.send(u.tg_id, amt > 0 ? `🎉 تقييمك شهر ${month} طلع ${score}%، وده معناه بونص +${money(amt)} اتضاف لحسابك. برافو!` : `تقييمك شهر ${month} طلع ${score}%، وده أقل من ${c.base}%، فاتخصم ${money(-amt)}. الشهر ده فرصة تعوّض 💪`);
  }
  return out;
}

/* ---------- monthly report PDF ---------- */
function reportData(uid, month) {
  const u = one('SELECT * FROM users WHERE id=?', uid); if (!u) return null;
  const cur = scoreOf(u, month), prev = scoreOf(u, prevMonth(month)), s = cur.s, rows = [];
  if (u.role === 'doctor') {
    rows.push(['المحاضرات اللي اتبعتتله', s.assigned], ['سلّمها', s.delivered], ['الالتزام بالمواعيد', pct(s.compliance)], ['متوسط تسليم الفيديو', L.fmtDur(s.avgVideo)], ['متوسط تسليم الأسئلة', L.fmtDur(s.avgQ)]);
    const w = L.monthWin(month), qa = all('SELECT qa FROM lectures WHERE doctor_id=? AND sent_at>=? AND sent_at<? AND qa IS NOT NULL', uid, w.from, w.to).map(r => { try { return JSON.parse(r.qa); } catch { return {}; } });
    for (const [k, lab] of L.QA) { const v = qa.map(x => x[k]).filter(x => x != null); if (v.length) rows.push([`متوسط ${lab}`, `${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1)} / 10`]); }
  } else if (u.role === 'coordinator') rows.push(['الدفعات', s.batches], ['ردود اتأخرت', s.replyLate], ['رفع اتأخر', s.uploadLate], ['مشاكل لسه مفتوحة', s.openProblems]);
  else if (u.role === 'supervisor') rows.push(['الدفعات', s.batches], ['حاجات اتأخرت عليك وعلى المسؤول', s.bothLate], ['مشاكل الطلبة المفتوحة', s.openProblems], ['محاضرات متأخرة دلوقتي', s.lateNow]);
  else if (u.role === 'cs') rows.push(['ردود اتعاملت معاها', s.handled], ['اتأخرت توصل', s.late], ['أسئلة سجلتها', s.created]);
  const parts = s.score && typeof s.score === 'object' ? Object.entries(s.score.max || {}).filter(([k, m]) => m > 0 && s.score[k] != null).map(([k, m]) => [L.W_LABELS[k] || k, Math.round(s.score[k]), m]) : [];
  const b = u.role === 'coordinator' ? bonusPreview(uid, month) : null;
  return { u, month, score: cur.score, prev: prev.score, rows, parts, bonus: b, brand: setting('brand') };
}
function reportPdf(d) {
  const doc = new Doc(), M = 40, R = doc.W - M, L0 = M, ACC = [0.06, 0.12, 0.24], GOLD = [0.83, 0.65, 0.22], MUT = [0.42, 0.45, 0.5], INK = [0.1, 0.12, 0.16];
  let y = doc.Hh - M;
  doc.rect(0, doc.Hh - 6, doc.W, 6, GOLD);
  doc.text(d.brand || 'VitalMedX', R, y - 14, { size: 20, bold: true, color: ACC, rtl: false });
  doc.text('التقرير الشهري', L0, y - 14, { size: 16, bold: true, align: 'l' }); y -= 34;
  doc.rect(L0, y - 50, R - L0, 58, [0.96, 0.95, 0.91]);
  doc.text(d.u.name, R - 12, y - 8, { size: 14, bold: true }); doc.text(`${ROLE[d.u.role] || ''} · شهر ${d.month}`, R - 12, y - 30, { size: 10.5, color: MUT });
  doc.text(d.score == null ? '—' : `${d.score}%`, L0 + 14, y - 22, { size: 26, bold: true, color: d.score != null && d.score < 70 ? [0.75, 0.16, 0.16] : ACC, align: 'l', rtl: false });
  y -= 70;
  if (d.prev != null && d.score != null) { const diff = d.score - d.prev; doc.text(`الشهر اللي فات: ${d.prev}%  ·  ${diff >= 0 ? `اتحسنت ${diff}%` : `قلّت ${-diff}%`}`, R, y, { size: 11, color: diff >= 0 ? [0.11, 0.5, 0.33] : [0.75, 0.16, 0.16] }); y -= 24; }
  if (d.parts.length) {
    doc.text('تفاصيل التقييم', R, y, { size: 12, bold: true }); y -= 20;
    for (const [lab, v, m] of d.parts) { doc.text(lab, R, y, { size: 10.5 }); const bw = 200, bx = L0 + 60; doc.rect(bx, y - 3, bw, 8, [0.9, 0.9, 0.9]); doc.rect(bx + bw - bw * Math.min(1, v / m), y - 3, bw * Math.min(1, v / m), 8, GOLD); doc.text(`${v}/${m}`, L0 + 4, y, { size: 10, color: MUT, align: 'l', rtl: false }); y -= 18; }
    y -= 8;
  }
  if (d.rows.length) { doc.text('أرقام الشهر', R, y, { size: 12, bold: true }); y -= 20; d.rows.forEach(([k, v], i) => { if (i % 2) doc.rect(L0, y - 6, R - L0, 18, [0.975, 0.975, 0.97]); doc.text(k, R - 6, y, { size: 10.5 }); doc.text(String(v ?? '—'), L0 + 6, y, { size: 10.5, align: 'l', rtl: /[؀-ۿ]/.test(String(v)) ? true : false, color: INK }); y -= 18; }); y -= 10; }
  if (d.bonus) {
    const b = d.bonus; doc.rect(L0, y - 40, R - L0, 48, b.amount >= 0 ? [0.92, 0.97, 0.94] : [0.99, 0.93, 0.92]);
    doc.text(b.amount > 0 ? `بونص التقييم: +${money(b.amount)}` : b.amount < 0 ? `خصم التقييم: -${money(-b.amount)}` : 'مفيش بونص الشهر ده', R - 12, y - 10, { size: 13, bold: true });
    doc.text(`الأساسي عند ${b.cfg.base}%، وكل ${b.cfg.step}% زيادة = +${money(b.cfg.amount)}`, R - 12, y - 30, { size: 9.5, color: MUT }); y -= 56;
  }
  doc.line(L0, M + 8, R, M + 8); doc.text(`مستند صادر من نظام ${d.brand || 'VitalMedX'}`, R, M - 6, { size: 8, color: MUT });
  return doc.build();
}
async function sendMonthlyReports(month) {
  const bot = require('./bot'); let n = 0;
  for (const u of all("SELECT * FROM users WHERE active=1 AND role IN ('doctor','coordinator','supervisor','cs') AND tg_id IS NOT NULL AND owner_id IS NULL")) {
    const d = reportData(u.id, month); if (!d || (d.score == null && !d.rows.some(r => r[1]))) continue;
    await bot.sendFile('sendDocument', 'document', u.tg_id, reportPdf(d), `تقرير-${month}.pdf`, `📊 تقريرك الشهري لشهر ${month}${d.score != null ? ` · تقييمك ${d.score}%` : ''}`, 'application/pdf'); n++;
  }
  return n;
}

/* ---------- weekly comprehensive report (for the owner to read or send to Claude) ---------- */
function weekly(T = Date.now()) {
  const from = T - 7 * DAY, pFrom = from - 7 * DAY, Dl = L.deadline(), brand = setting('brand');
  const names = Object.fromEntries(all('SELECT id, name, role FROM users').map(u => [u.id, u]));
  const nm = id => (names[id] || {}).name || '—';
  const lec = (a, b) => all('SELECT l.*, b.code, s.name subject FROM lectures l JOIN batches b ON b.id=l.batch_id LEFT JOIN subjects s ON s.id=l.subject_id WHERE l.sent_at>=? AND l.sent_at<? AND ' + L.realB('l.batch_id'), a, b); // v2.46.23 no training batch
  const W = lec(from, T), P = lec(pFrom, from);
  const lateOf = l => !l.excused && !l.deferred && ((l.video_at || T) - l.sent_at > Dl || (!l.no_q && (l.q_at || T) - l.sent_at > Dl));
  const done = ls => ls.filter(l => l.video_at && (l.no_q || l.q_at)).length, lateN = ls => ls.filter(lateOf).length;
  const cmp = (a, b) => (b ? ` (الأسبوع اللي فات ${b}${a > b ? ' ⬆️' : a < b ? ' ⬇️' : ''})` : '');
  const md = [`# التقرير الأسبوعي الشامل · ${brand}`, `الفترة: ${L.dayStr(from)} ← ${L.dayStr(T - 1)}`, ''];
  md.push('## المحاضرات', `- اتبعتت: ${W.length}${cmp(W.length, P.length)}`, `- اتسلمت كاملة: ${done(W)}`, `- فيها تأخير: ${lateN(W)}${cmp(lateN(W), lateN(P))}`, `- نسبة الالتزام: ${W.length ? Math.round((1 - lateN(W) / W.length) * 100) : 100}%`, `- اتبعتت رغم إجازة/ضغط الدكتور: ${W.filter(l => l.forced).length}`, `- تكلفة المحاضرات المرسلة: ${money(W.reduce((a, l) => a + (l.price || 0), 0))}`, '');
  const byDoc = {}; for (const l of W) (byDoc[l.doctor_id] ||= []).push(l);
  if (Object.keys(byDoc).length) {
    md.push('### الدكاترة', '| الدكتور | اتبعتله | سلّم | اتأخر | متوسط تأخير الفيديو | متوسط الجودة /10 |', '|---|---|---|---|---|---|');
    for (const [id, ls] of Object.entries(byDoc).sort((a, b) => lateN(b[1]) - lateN(a[1]))) {
      const lv = ls.filter(l => l.video_at && l.video_at - l.sent_at > Dl).map(l => l.video_at - l.sent_at - Dl), qa = ls.map(l => { try { return Object.values(JSON.parse(l.qa || '{}')); } catch { return []; } }).flat();
      md.push(`| ${nm(Number(id))} | ${ls.length} | ${done(ls)} | ${lateN(ls)} | ${lv.length ? L.fmtDur(lv.reduce((a, b) => a + b, 0) / lv.length) : '—'} | ${qa.length ? (qa.reduce((a, b) => a + b, 0) / qa.length).toFixed(1) : '—'} |`);
    }
    md.push('');
  }
  const bySub = {}; for (const l of W) bySub[l.subject || 'من غير مادة'] = (bySub[l.subject || 'من غير مادة'] || 0) + 1;
  if (Object.keys(bySub).length) md.push('### حسب المادة', ...Object.entries(bySub).sort((a, b) => b[1] - a[1]).map(([k, v]) => `- ${k}: ${v}`), '');
  const bs = all('SELECT b.*, c.name cname, s.name sname FROM batches b LEFT JOIN users c ON c.id=b.coordinator_id LEFT JOIN users s ON s.id=b.supervisor_id WHERE ' + L.realB('b.id') + ' ORDER BY b.code');
  const byB = {}; for (const l of W) (byB[l.batch_id] ||= []).push(l);
  md.push('### الدفعات', '| الدفعة | المسؤول | المشرف | محاضرات | متأخرة | مستنية اعتماد/رفع |', '|---|---|---|---|---|---|');
  for (const b of bs) { const ls = byB[b.id] || [], pend = one('SELECT COUNT(*) n FROM lectures WHERE batch_id=? AND uploaded_at IS NULL AND video_at IS NOT NULL', b.id).n; if (!ls.length && !pend) continue; md.push(`| ${b.code} | ${b.cname || '—'} | ${b.sname || '—'} | ${ls.length} | ${lateN(ls)} | ${pend} |`); }
  md.push('');
  const tk = all('SELECT * FROM tickets WHERE created_at>=? AND created_at<?', from, T), q = tk.filter(t => t.kind === 'question'), pr = tk.filter(t => t.kind === 'problem');
  const rep = q.filter(t => t.reply_at && t.sent_doctor_at).map(t => t.reply_at - t.sent_doctor_at), dl = q.filter(t => t.delivered_at && t.returned_at).map(t => t.delivered_at - t.returned_at);
  md.push('## الأسئلة والمشاكل', `- أسئلة جديدة: ${q.length} · اتردّ عليها: ${q.filter(t => t.reply_at).length} · لسه مفتوحة: ${q.filter(t => !t.closed_at).length}`, `- متوسط رد الدكتور: ${rep.length ? L.fmtDur(rep.reduce((a, b) => a + b, 0) / rep.length) : '—'}`, `- متوسط توصيل الرد للطالب (خدمة العملاء): ${dl.length ? L.fmtDur(dl.reduce((a, b) => a + b, 0) / dl.length) : '—'}`, `- مشاكل: ${pr.length} (منها شكاوى للمشرف ${pr.filter(t => t.to_sup).length}) · اتقفلت: ${pr.filter(t => t.closed_at).length}`, '');
  md.push('## الفريق');
  const ck = all("SELECT u.id, u.name FROM users u WHERE u.role='coordinator' AND u.active=1").map(c => { let full = 0; for (let i = 1; i <= 7; i++) { const day = L.dayStr(T - i * DAY); if (one('SELECT COUNT(*) n FROM checklist WHERE user_id=? AND period=? AND done=1', c.id, day).n >= Object.keys(L.DAILY).length) full++; } return `- ${c.name}: خلّص مهام اليوم كاملة ${full} من 7 أيام`; });
  if (ck.length) md.push('### مسؤولين الدفعات', ...ck, '');
  const month = L.dayStr(T).slice(0, 7), sc = all("SELECT id, name, role FROM users WHERE active=1 AND owner_id IS NULL AND role IN ('doctor','coordinator','supervisor','cs')").map(u => ({ ...u, score: scoreOf(u, month).score })).filter(x => x.score != null);
  if (sc.length) { md.push(`### التقييم لحد دلوقتي (شهر ${month})`, '| الاسم | الوظيفة | التقييم |', '|---|---|---|', ...sc.sort((a, b) => b.score - a.score).map(x => `| ${x.name} | ${ROLE[x.role]} | ${x.score}% |`), ''); }
  const lv = all("SELECT r.*, u.name FROM leave_requests r JOIN users u ON u.id=r.doctor_id WHERE r.created_at>=? OR (r.status='approved' AND r.to_day>=?)", from, L.dayStr(T));
  if (lv.length) md.push('## الإجازات وتقليل المحاضرات', ...lv.map(r => `- ${r.name}: ${r.kind === 'leave' ? 'إجازة' : `${r.cap} محاضرات/يوم`} ${r.from_day} ← ${r.to_day} · ${{ pending: 'مستني رد', approved: 'متوافق', rejected: 'مرفوض', cancelled: 'اتلغى' }[r.status]}`), '');
  const pens = all('SELECT p.*, u.name FROM penalties p JOIN users u ON u.id=p.user_id WHERE p.created_at>=? AND p.status=\'approved\'', from), bon = all('SELECT b.*, u.name FROM bonuses b JOIN users u ON u.id=b.user_id WHERE b.created_at>=?', from);
  md.push('## الفلوس', `- خصومات الأسبوع: ${pens.length} بإجمالي ${money(pens.reduce((a, p) => a + p.amount, 0))}`, ...pens.slice(0, 15).map(p => `  - ${p.name}: ${money(p.amount)} · ${p.reason}`), `- بونص الأسبوع: ${bon.length} بإجمالي ${money(bon.reduce((a, b) => a + b.amount, 0))}`, '');
  try { const O = require('./overseer'); O.ensureTables(); const open = all('SELECT * FROM ov_issues WHERE resolved_at IS NULL ORDER BY sev DESC'), sug = all('SELECT s.*, u.name FROM ov_suggestions s JOIN users u ON u.id=s.user_id WHERE s.created_at>=?', from);
    md.push('## المشرف العام', `- تنبيهات المتابعة المفتوحة دلوقتي: ${open.length}`, ...open.slice(0, 20).map(x => `  - ${x.text} (من ${L.fmtDur(T - x.first_seen)})`), `- اقتراحات الأسبوع: ${sug.length} (اتخصم ${sug.filter(x => x.status === 'approved').length} · اتحذر ${sug.filter(x => x.status === 'warned').length} · اتجاهل ${sug.filter(x => x.status === 'ignored').length} · مستني ${sug.filter(x => x.status === 'pending').length})`, ''); } catch {}
  md.push('---', 'ابعت الملف ده لـ Claude واسأله: "الدنيا فيها إيه الأسبوع ده؟ وإيه اللي محتاج يتحسن؟"');
  return md.join('\n');
}

/* ---------- schedule ---------- */
async function tick() {
  const hm = L.localHM(), today = L.dayStr(), ins = k => run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', k, Date.now()).changes > 0;
  if (today.endsWith('-01') && hm >= '00:30') { const m = prevMonth(today.slice(0, 7)); if (ins(`pb:${m}`)) await applyMonthBonuses(m); if (ins(`mr:${m}`)) await sendMonthlyReports(m); }
  const dow = new Date(today + 'T12:00:00Z').getUTCDay(); // 5 = Friday
  if (dow === 5 && hm >= (setting('weekly_time') || '22:30') && ins(`wk:${today}`)) {
    const txt = weekly(), bot = require('./bot');
    for (const o of D.core.prepare('SELECT tg_id FROM owners WHERE active=1 AND tg_id IS NOT NULL').all()) await bot.sendFile('sendDocument', 'document', o.tg_id, Buffer.from(txt, 'utf8'), `التقرير-الأسبوعي-${today}.md`, `📈 التقرير الأسبوعي الشامل · ${setting('brand')}\nابعته لـ Claude وقوله "الدنيا فيها إيه؟"`, 'text/markdown');
  }
}
module.exports = { perfBonus, bonusPreview, applyMonthBonuses, reportData, reportPdf, sendMonthlyReports, weekly, tick, prevMonth };
