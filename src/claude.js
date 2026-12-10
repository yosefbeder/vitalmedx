'use strict';
// v2.15 خانة Claude: one full report about everything (any period, all academies) → copy / PDF / chat with Claude inside the dashboard / a daily brief
const D = require('./db');
const L = require('./logic');
const C = D.core;
C.exec(`CREATE TABLE IF NOT EXISTS claude_threads(id INTEGER PRIMARY KEY, owner_id INTEGER, title TEXT, from_day TEXT, to_day TEXT, parts TEXT, report TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS claude_msgs(id INTEGER PRIMARY KEY, thread_id INTEGER NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS platform_settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS claude_briefs(day TEXT PRIMARY KEY, text TEXT NOT NULL, ai INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);`);
const one = (s, ...a) => C.prepare(s).get(...a), all = (s, ...a) => C.prepare(s).all(...a), run = (s, ...a) => C.prepare(s).run(...a);
const PARTS = { dash: '🏠 لوحة التحكم والمشرف العام', unis: '🎓 الجامعات وبنك الجامعات والفلوس', ops: '📊 ملخص التشغيل والدفعات والموديولات', lectures: '🎬 كل المحاضرات بالتفصيل', tickets: '❓ الأسئلة والمشاكل بالتفصيل', leaders: '📥 الليدرز وملفاتهم', exams: '📅 الامتحانات', feedback: '💬 الفيدباك', doctors: '🩺 الدكاترة', subjects: '📚 المواد والإجازات', staff: '👥 نقط الموظفين', team: '📝 الفريق: مهام اليوم والتقارير', ranking: '🏆 الترتيب', finance: '💰 الحسابات والعقوبات', subs: '📈 الاشتراكات', meetings: '🎥 الميتنجات', bank: '🏦 بنك الدكاترة', settings: '⚙️ الإعدادات', audit: '🕓 سجل النشاط' };
const FR = require('./fullreport');
const hooks = {}; // server.js gives rankings()
const pct = (a, b) => (b ? Math.round(a / b * 100) + '%' : '—');
const winOf = (from, to) => { const f = from ? Date.parse(from + 'T00:00:00' + L.tzOffset(Date.parse(from + 'T12:00:00Z'))) : 0, t = (to ? Date.parse(to + 'T00:00:00' + L.tzOffset(Date.parse(to + 'T12:00:00Z'))) : L.dayStart()) + L.DAY; return { from: f, to: t }; };

function academyPart(a, w, parts) {
  const out = [];
  D.withAcademy(a.id, () => {
    const q = (s, ...x) => D.one(s, ...x), A = (s, ...x) => D.all(s, ...x), Dl = L.deadline();
    if (parts.ops) {
      const ls = A('SELECT * FROM lectures WHERE sent_at>=? AND sent_at<?', w.from, w.to), done = ls.filter(l => l.video_at && (l.no_q || l.q_at));
      const late = ls.filter(l => !l.excused && !l.deferred && ((l.video_at || Date.now()) - l.sent_at > Dl || (!l.no_q && (l.q_at || Date.now()) - l.sent_at > Dl)));
      const tk = A('SELECT * FROM tickets WHERE created_at>=? AND created_at<?', w.from, w.to), pr = tk.filter(t => t.kind === 'problem');
      out.push(`[التشغيل] محاضرات اتبعتت ${ls.length} · اتسلمت كاملة ${done.length} · اتأخرت ${late.length} (${pct(late.length, ls.length)}) · أسئلة طلبة ${tk.length - pr.length} · مشاكل ${pr.length} (لسه مفتوحة ${pr.filter(p => !p.closed_at).length})`);
      out.push('الدفعات: الكود | الجامعة | ماسك الدفعة | محاضرات | متأخر | مشاكل | اشتراكات (آخر قراءة/المتوقع) | امتحان');
      for (const b of A('SELECT b.*, u.name uni, c.name coord FROM batches b JOIN universities u ON u.id=b.university_id LEFT JOIN users c ON c.id=b.coordinator_id WHERE b.active=1 ORDER BY u.name, b.year')) {
        const bl = ls.filter(l => l.batch_id === b.id), s = q('SELECT count FROM subs WHERE batch_id=? ORDER BY id DESC', b.id);
        out.push(`${b.code} | ${b.uni} ${b.year} | ${b.coord || '—'} | ${bl.length} | ${late.filter(l => l.batch_id === b.id).length} | ${pr.filter(p => p.batch_id === b.id).length} | ${s ? s.count : '—'}/${b.expected_subs || '—'} | ${b.exam_date || '—'}`);
      }
    }
    if (parts.ops || parts.unis || parts.exams) {
      try { const MOD = require('./modules'), U = require('./unis'); MOD.ensure(); const T = L.dayStr();
        out.push('[الموديولات والامتحانات] الدفعة | الموديول (الكود) | الترتيب | الترم | البداية → النهاية | فين دلوقتي | محاضرات اتبعتت فيه | الامتحانات (والمراجعات)');
        for (const b of A('SELECT b.id, b.code, u.name uni FROM batches b JOIN universities u ON u.id=b.university_id WHERE b.active=1 ORDER BY u.name, b.code')) {
          const ms = A('SELECT * FROM modules WHERE batch_id=? ORDER BY term, ord', b.id);
          if (!ms.length) { out.push(`${b.code} (${b.uni}) | ⚠️ مفيش موديولات متسجلة`); continue; }
          for (const m of ms) { const ph = U.modPhase(m, T), ex = A('SELECT * FROM module_exams WHERE module_id=? ORDER BY date', m.id), nl = (q('SELECT COUNT(*) n FROM lectures WHERE module_id=?', m.id) || {}).n;
            out.push(`${b.code} | ${m.name}${m.code ? ` (${m.code})` : ''} | ${m.ord}${m.parallel ? ' بالتوازي' : ''} | ${({ first: 'ترم أول', second: 'ترم تاني', year: 'طول السنة' })[m.term] || ''} ${({ human: 'بشري', nursing: 'تمريض' })[m.track] || ''} | ${m.start_date || '?'} → ${m.end_date || '?'} | ${ph.phase}${ph.pct != null ? ` ${ph.pct}%` : ''} | ${nl} | ${ex.length ? ex.map(e => `${e.date}${e.title ? ' ' + e.title : ''} ${e.coord_done_at && e.sup_ok_at ? '(المراجعات اتأكدت)' : e.date < T ? '(عدّى من غير تأكيد مراجعات)' : '(المراجعات لسه)'}`).join('، ') : '⚠️ مفيش مواعيد امتحانات'}`); }
        }
      } catch (e) { out.push('[الموديولات] مقدرناش نجيبها: ' + e.message); }
    }
    if (parts.ops && !parts.leaders) { try { const t = require('./leaders').reportText(w.from, w.to); if (t) out.push(t); } catch {} }
    if (parts.doctors) {
      out.push('[الدكاترة] الاسم | المواد (والمستوى) | محاضرات | اتسلمت | الالتزام بالمواعيد | نقطه من 100 (تفاصيل) | تقييم الفيديوهات من ماسكين الدفعات | الريت اليومي | متأخر دلوقتي | أسئلة طلبة رد عليها');
      const QA = L.QA || [];
      for (const d of A("SELECT u.id, u.name FROM users u WHERE u.role='doctor' AND u.active=1")) {
        const s = L.doctorStats(d.id, w); if (!s.assigned) { out.push(`${d.name} | — | ما اتبعتلوش حاجة في الفترة`); continue; }
        const subs = A("SELECT s.name, COALESCE(ds.staff_level, ds.level) level FROM doctor_subjects ds JOIN subjects s ON s.id=ds.subject_id WHERE ds.doctor_id=? AND ds.status='approved'", d.id).map(r => `${r.name}${r.level ? ` (${r.level})` : ''}`).join('، ');
        const ls = A('SELECT qa, r_video, r_q, r_instr, r_comm FROM lectures WHERE doctor_id=? AND sent_at>=? AND sent_at<? AND qa_at IS NOT NULL', d.id, w.from, w.to), agg = {};
        for (const l of ls) { let qa = {}; try { qa = JSON.parse(l.qa || '{}'); } catch {} for (const [k] of QA) if (qa[k] != null && qa[k] !== '') (agg[k] ||= []).push(Number(qa[k])); }
        const qaTxt = ls.length ? `${ls.length} محاضرة اتقيّمت: ` + QA.filter(([k]) => agg[k]).map(([k, l]) => `${l} ${(agg[k].reduce((a, b) => a + b, 0) / agg[k].length).toFixed(1)}/10`).join(' · ') : 'محدش قيّم فيديوهاته';
        const sc = s.score || {}, parts_ = ['dl', 'video', 'q', 'instr', 'comm', 'vol'].filter(k => sc[k] != null).map(k => `${(L.W_LABELS || {})[k] || k} ${Math.round(sc[k])}/${(sc.max || {})[k] ?? ''}`).join('، ');
        const ans = (q("SELECT COUNT(*) n FROM tickets WHERE sent_doctor_at IS NOT NULL AND reply_at IS NOT NULL AND created_at>=? AND created_at<? AND lecture_id IN (SELECT id FROM lectures WHERE doctor_id=?)", w.from, w.to, d.id) || {}).n;
        out.push(`${d.name} | ${subs || '—'} | ${s.assigned} | ${s.delivered} | ${Math.round(s.compliance * 100)}% | ${sc.total ?? '—'} (${parts_}) | ${qaTxt} | ${s.capacity} | ${s.lateNow} | ${ans}`);
      }
    }
    if (parts.staff) {
      out.push('[الموظفين] (النقط من 100، والأساسي 60 = المرتب)');
      const mon = L.dayStr(w.to - 1).slice(0, 7), adjTxt = id => { const r = A('SELECT item, delta, reason FROM score_items WHERE user_id=? AND month=?', id, mon); return r.length ? ' | تعديلات المشرف/الأدمن: ' + r.map(x => `${x.item} ${x.delta > 0 ? '+' : ''}${x.delta} (${x.reason || ''})`).join('، ') : ''; };
      for (const u of A("SELECT id, name FROM users WHERE role='supervisor' AND active=1")) { const s = L.supervisorStats(u.id, w), sc = s.score;
        out.push(`مشرف ${u.name}: ${sc.total} نقطة — ${Object.entries(L.SUP_ITEMS).map(([k, l]) => `${l} ${Math.round(sc[k] || 0)}/${(sc.max || {})[k]}`).join('، ')} | ${s.batches} دفعة، متوسط نقط تيمه ${s.team_avg}، ملفات اتأخر في مراجعتها ${s.filesLate}، أيام راجع فيها الداشبورد ${s.dashDays}، مشاكل مفتوحة ${s.openProblems}${adjTxt(u.id)}`); }
      for (const u of A("SELECT id, name FROM users WHERE role='coordinator' AND active=1")) { const s = L.coordinatorStats(u.id, w), sc = s.score;
        out.push(`ماسك دفعات ${u.name}: ${sc.total} نقطة — ${Object.entries(L.COORD_ITEMS).map(([k, l]) => `${l} ${Math.round(sc[k] || 0)}/${(sc.max || {})[k]}`).join('، ')} | ${s.batches} دفعة، ردود اتأخرت ${s.replyLate}، رفع ناقص/متأخر ${s.uploadLate}، محاضرات ما قيّمهاش ${s.unrated}، ملفات فيها غلط ${s.wrongFiles}، مشاكل مفتوحة ${s.openProblems}${adjTxt(u.id)}`); }
      for (const u of A("SELECT id, name FROM users WHERE role='cs' AND active=1")) { const s = L.csStats(u.id, w), fb = (() => { try { require('./feedback').ensure(); return (q('SELECT COUNT(*) n FROM feedback WHERE by=? AND created_at>=? AND created_at<?', u.id, w.from, w.to) || {}).n; } catch { return 0; } })();
        out.push(`خدمة عملاء ${u.name}: التزام ${typeof s.score === 'object' ? s.score.total : s.score}% | ${s.handled} رد وصّلته · اتأخر ${s.late} · سجّلت ${s.created} سؤال/مشكلة · بعتت ${fb} فيدباك`); }
      if (!parts.feedback) try { const fbs = A('SELECT f.category, f.status, f.items, f.resolution, b.code FROM feedback f LEFT JOIN batches b ON b.id=f.batch_id WHERE f.created_at>=? AND f.created_at<?', w.from, w.to), FB = require('./feedback');
        if (fbs.length) { const c = {}; for (const f of fbs) c[f.category] = (c[f.category] || 0) + 1;
          out.push('[الفيدباك من الطلبة] ' + Object.entries(FB.CAT).map(([k, l]) => `${l} ${c[k] || 0}`).join(' · '));
          for (const f of fbs.filter(f => FB.OPEN.includes(f.category)).slice(0, 30)) out.push(`${FB.CAT[f.category]}${f.code ? ` دفعة ${f.code}` : ''} ${f.status === 'closed' ? `(اتحل: ${f.resolution || ''})` : '(لسه مفتوح)'}: ${FB.preview(f).slice(0, 200).replace(/\n/g, ' / ')}`);
          for (const f of fbs.filter(f => f.category === 'star').slice(0, 10)) out.push(`⭐ يستحق النشر${f.code ? ` دفعة ${f.code}` : ''}: ${FB.preview(f).slice(0, 160).replace(/\n/g, ' / ')}`); } } catch {}
      const pen = A('SELECT u.name, p.amount, p.reason FROM penalties p JOIN users u ON u.id=p.user_id WHERE p.created_at>=? AND p.created_at<?', w.from, w.to).slice(0, 40);
      if (pen.length) out.push('العقوبات والخصومات: ' + pen.map(p => `${p.name} ${p.amount || ''} (${(p.reason || '').slice(0, 60)})`).join(' · '));
    }
  });
  try { out.push(...FR.sections(a, w, parts, hooks)); } catch (e) { out.push('[تفاصيل] حصل خطأ: ' + e.message); }
  return out;
}
function bankPart() {
  try {
    const B = require('./bank'), c = B.cfg(), cnt = B.all('SELECT status, COUNT(*) n FROM bank_doctors GROUP BY status'), m = Object.fromEntries(cnt.map(r => [r.status, r.n]));
    const out = [`[بنك الدكاترة] ${Object.entries(B.ST).map(([k, v]) => `${v} ${m[k] || 0}`).join(' · ')}`];
    for (const r of B.risk().slice(0, 25)) out.push(`مادة فيها خطر: ${r.subject} — ${r.reasons.join(' · ')}`);
    const top = B.all("SELECT * FROM bank_doctors WHERE status IN ('res','adm')").map(d => ({ d, s: B.final(B.reviews(d.id)) })).sort((a, b) => (b.s || 0) - (a.s || 0)).slice(0, 15);
    const ready = B.all("SELECT * FROM bank_doctors WHERE status IN ('res','adm','q2') AND ban=0").map(d => ({ d, s: B.final(B.reviews(d.id)) })).filter(x => x.s != null);
    const bySub = {}; for (const x of ready) for (const sb of B.J(x.d.subjects)) (bySub[sb] ||= []).push(x);
    out.push('مرشحين ممكن تضيفهم (حسب المادة، الأعلى درجة الأول): الاسم درجة% · الحالة · ريته في اليوم · موافق على الشروط؟ · عينات');
    for (const [sb, L_] of Object.entries(bySub).sort()) out.push(`${sb}: ` + L_.sort((a, b) => b.s - a.s).slice(0, 6).map(x => `${x.d.name} ${x.s}% · ${B.ST[x.d.status]} · ${x.d.daily || '?'}/يوم · ${({ yes: 'موافق', note: 'عنده ملاحظة' + (x.d.oc ? ' على ' + x.d.oc : ''), no: 'مش موافق' + (x.d.oc ? ' على ' + x.d.oc : '') })[x.d.agree] || '—'} · ${(B.one('SELECT COUNT(*) n FROM bank_samples WHERE doctor_id=?', x.d.id) || {}).n} عينة`).join(' | '));
    if (top.length) out.push('أحسن الجاهزين (احتياطي/مستني الأدمنز): ' + top.map(x => `${x.d.name} ${x.s ?? '—'}% (${B.J(x.d.subjects).join('، ')})`).join(' · '));
    out.push(`حد التقييم ${c.t1}% / ${c.t2}% · المطلوب ${c.min_exc} دكاترة ممتاز في كل مادة`);
    return out;
  } catch (e) { return [`[بنك الدكاترة] مقدرناش نجيب بياناته: ${e.message}`]; }
}
function buildReport({ from, to, parts } = {}) {
  const P = Object.fromEntries(Object.keys(PARTS).map(k => [k, !parts || !parts.length || parts.includes(k)])), w = winOf(from, to);
  const head = `تقرير شامل عن الأكاديميات · الفترة: ${from || 'من الأول'} → ${to || L.dayStr()} · اتعمل ${L.dayStr()} ${L.localHM ? L.localHM() : ''}`;
  const L_ = [head, 'الأقسام: ' + Object.keys(P).filter(k => P[k]).map(k => PARTS[k]).join('، ')];
  if (P.unis) L_.push('', require('./unis').reportText(from || null, to || null));
  for (const a of D.academies()) { const part = academyPart(a, w, P); if (part.length) L_.push('', `########## ${a.name} ##########`, ...part); }
  if (P.bank) L_.push('', ...bankPart());
  L_.push('', 'المطلوب منك يا Claude:', '1. الدنيا رايحة بيا على فين؟ أهم 5 حاجات بالأرقام.', '2. أنهي جامعات أكمّل فيها، وأنهي أوقف فيها أو أغيّر فيها حاجة (السعر، الدكاترة، الموظفين)، وليه؟', '3. أنهي دكاترة أوقف معاهم أو أقلّل شغلهم، وأنهي أزوّدهم؟', '4. أنهي موظفين شغالين كويس وأنهي محتاجين أوقف معاهم أو أكافئهم؟ (من نقطهم وتفاصيلها وتعديلات المشرفين)', '4ج. الليدرز: مين يكمل ومين يتبدل، وأنهي دفعات محتاجة ليدرز جداد (من تقييم الليدرز وتغطيتهم والمحاضرات اللي جت من خدمة العملاء)؟', '4ب. مين الدكاترة الأحسن والأضعف (من الالتزام وتقييم الفيديوهات والأسئلة)، ومين من بنك الدكاترة أضيفه الفترة الجاية ولأنهي مادة؟', '5. المخاطر الجاية (امتحانات الموديولات وفين كل دفعة في موديولاتها، مواد مفيهاش دكاترة كفاية، أقساط متأخرة).', 'اربط أرقام الاشتراكات والفلوس بكل موديول (من «موديول الأكاديمية» في بنك الجامعات) وبمكانه دلوقتي (في أوله/نصه/آخره) وبميعاد امتحانه.', '6. خطة عملية للأسبوعين الجايين.', 'اكتب بالعامية المصرية، ومباشر، وكل رأي وراه رقم من التقرير.');
  return FR.noPhones(L_.join('\n'));
}
/* ---------------- Claude API ---------------- */
async function ask(system, messages, maxTokens = 3000) {
  const key = process.env.ANTHROPIC_API_KEY; if (!key) return null;
  try {
    const r = await fetch((process.env.ANTHROPIC_API_URL || 'https://api.anthropic.com') + '/v1/messages', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: maxTokens, system, messages }), signal: AbortSignal.timeout(120e3) });
    const j = await r.json(); if (!r.ok) { console.error('claude', j.error && j.error.message); return null; }
    return (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('').trim() || null;
  } catch (e) { console.error('claude', e.message); return null; }
}
const SYS = 'إنت مستشار صاحب أكاديميات بتشرح محاضرات طب لطلبة جامعات (سعودية ومصرية). قدامك تقرير شامل من السيستم بتاعه. بتكلمه بالعامية المصرية، مباشر وصريح ومحترم، وكل رأي بتقوله لازم يكون وراه رقم من التقرير. لو حاجة مش في التقرير قول إنها مش موجودة ومتألفش أرقام. ممنوع تكتب أرقام تليفونات.';
const enabled = () => !!process.env.ANTHROPIC_API_KEY;
async function chat(ownerId, { thread_id, message, from, to, parts }) {
  let th = thread_id ? one('SELECT * FROM claude_threads WHERE id=? AND owner_id=?', thread_id, ownerId) : null, T = Date.now();
  if (!th) { const rep = buildReport({ from, to, parts }); const id = Number(run('INSERT INTO claude_threads(owner_id,title,from_day,to_day,parts,report,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)', ownerId, String(message).slice(0, 60), from || null, to || null, JSON.stringify(parts || []), rep, T, T).lastInsertRowid); th = one('SELECT * FROM claude_threads WHERE id=?', id); }
  run('INSERT INTO claude_msgs(thread_id,role,content,at) VALUES(?,?,?,?)', th.id, 'user', String(message), T);
  const hist = all('SELECT role, content FROM claude_msgs WHERE thread_id=? ORDER BY id', th.id).map(m => ({ role: m.role, content: m.content }));
  hist[0] = { role: 'user', content: `ده التقرير الشامل:\n\n${th.report.slice(0, 400000)}\n\n----\n${hist[0].content}` };
  const ans = await ask(SYS, hist, 4000);
  const text = ans || (enabled() ? 'مقدرتش أوصل لـ Claude دلوقتي، جرّب تاني كمان شوية.' : 'مفتاح Claude مش متظبط على السيرفر (ANTHROPIC_API_KEY). تقدر تنسخ التقرير وتبعته في شات Claude عادي.');
  run('INSERT INTO claude_msgs(thread_id,role,content,at) VALUES(?,?,?,?)', th.id, 'assistant', text, Date.now()); run('UPDATE claude_threads SET updated_at=? WHERE id=?', Date.now(), th.id);
  return { thread_id: th.id, answer: text, ai: !!ans };
}
// every evening: «الأكاديمية النهارده»
async function dailyBrief(force) {
  const day = L.dayStr(); if (!force && one('SELECT 1 FROM claude_briefs WHERE day=?', day)) return null;
  const rep = buildReport({ from: day, to: day, parts: ['ops', 'doctors', 'staff', 'unis'] });
  const ai = await ask(SYS, [{ role: 'user', content: `${rep}\n\n----\nاكتب لي «الأكاديمية النهارده» في رسالة تليجرام قصيرة (أقل من 15 سطر): إيه اللي حصل، إيه اللي محتاج قرار مني بكرة، ومين محتاج أكلمه. كل سطر فيه رقم.` }], 1500);
  const text = ai || rep.split('\n').filter(l => /^\[التشغيل\]|^##########/.test(l)).join('\n');
  run('INSERT INTO claude_briefs(day,text,ai,at) VALUES(?,?,?,?) ON CONFLICT(day) DO UPDATE SET text=excluded.text, ai=excluded.ai, at=excluded.at', day, text, ai ? 1 : 0, Date.now());
  // to every platform owner on Telegram (through the first academy's bot)
  try { const bot = require('./bot'), a = D.academies()[0]; for (const o of D.core.prepare('SELECT * FROM owners WHERE active=1 AND tg_id IS NOT NULL').all()) await D.withAcademy(a.id, () => bot.send(o.tg_id, `🤖 الأكاديمية النهارده (${day})\n\n${text}`.slice(0, 4000))); } catch (e) { console.error('brief', e.message); }
  return text;
}
async function tick() { const hm = L.localHM ? L.localHM() : ''; const at = (D.core.prepare("SELECT value FROM platform_settings WHERE key='brief_time'").get() || {}).value; const t = at ? JSON.parse(at) : '23:00'; if (t && hm >= t) await dailyBrief(false); }
module.exports = { hooks, ask, PARTS, buildReport, chat, dailyBrief, tick, enabled, one, all, run };
