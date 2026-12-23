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
const PARTS = { dash: '🏠 لوحة التحكم والمشرف العام', unis: '🎓 الجامعات وبنك الجامعات والفلوس', ops: '📊 ملخص التشغيل والدفعات والموديولات', lectures: '🎬 كل المحاضرات بالتفصيل', tickets: '❓ الأسئلة والمشاكل بالتفصيل', leaders: '📥 الليدرز وملفاتهم', exams: '📅 الامتحانات', feedback: '💬 الفيدباك', doctors: '🩺 الدكاترة', subjects: '📚 المواد والإجازات', staff: '👥 نقط الموظفين', team: '📝 الفريق: مهام اليوم والتقارير', ranking: '🏆 الترتيب', finance: '💰 الحسابات والعقوبات', subs: '📈 الاشتراكات', nerdio: '🔗 شيت نيرديو (الكورسات والمشتركين والمحتوى)', meetings: '🎥 الميتنجات', bank: '🏦 بنك الدكاترة', settings: '⚙️ الإعدادات', audit: '🕓 سجل النشاط' };
const FR = require('./fullreport');
const hooks = {}; // server.js gives rankings()
const pct = (a, b) => (b ? Math.round(a / b * 100) + '%' : '—');
const winOf = (from, to) => { const f = from ? Date.parse(from + 'T00:00:00' + L.tzOffset(Date.parse(from + 'T12:00:00Z'))) : 0, t = (to ? Date.parse(to + 'T00:00:00' + L.tzOffset(Date.parse(to + 'T12:00:00Z'))) : L.dayStart()) + L.DAY; return { from: f, to: t }; };

function academyPart(a, w, parts) {
  const out = [];
  D.withAcademy(a.id, () => {
    const q = (s, ...x) => D.one(s, ...x), A = (s, ...x) => D.all(s, ...x), Dl = L.deadline();
    if (parts.ops) {
      const ls = A(`SELECT * FROM lectures WHERE ${L.realB()} AND sent_at>=? AND sent_at<?`, w.from, w.to), done = ls.filter(l => l.video_at && (l.no_q || l.q_at));
      const late = ls.filter(l => !l.excused && !l.deferred && ((l.video_at || Date.now()) - l.sent_at > Dl || (!l.no_q && (l.q_at || Date.now()) - l.sent_at > Dl)));
      const tk = A(`SELECT * FROM tickets WHERE ${L.realB()} AND created_at>=? AND created_at<?`, w.from, w.to), pr = tk.filter(t => t.kind === 'problem');
      out.push(`[التشغيل] محاضرات اتبعتت ${ls.length} · اتسلمت كاملة ${done.length} · اتأخرت ${late.length} (${pct(late.length, ls.length)}) · أسئلة طلبة ${tk.length - pr.length} · مشاكل ${pr.length} (لسه مفتوحة ${pr.filter(p => !p.closed_at).length})`);
      out.push('الدفعات: الكود | الجامعة | ماسك الدفعة | محاضرات | متأخر | مشاكل | اشتراكات (آخر قراءة/المتوقع) | امتحان');
      for (const b of A('SELECT b.*, u.name uni, c.name coord FROM batches b JOIN universities u ON u.id=b.university_id LEFT JOIN users c ON c.id=b.coordinator_id WHERE COALESCE(u.test,0)=0 AND b.active=1 ORDER BY u.name, b.year')) {
        const bl = ls.filter(l => l.batch_id === b.id), s = q('SELECT count FROM subs WHERE batch_id=? ORDER BY id DESC', b.id);
        out.push(`${b.code} | ${b.uni} ${b.year} | ${b.coord || '—'} | ${bl.length} | ${late.filter(l => l.batch_id === b.id).length} | ${pr.filter(p => p.batch_id === b.id).length} | ${s ? s.count : '—'}/${b.expected_subs || '—'} | ${b.exam_date || '—'}`);
      }
    }
    if (parts.ops) { try { const HL = require('./health'), e = HL.summary(w.from, w.to), lh = HL.last(); out.push(`[الأخطاء وفحص النظام] ${e.length ? e.join(' ؛ ') : 'مفيش أخطاء متسجلة في الفترة دي'}${lh ? ` · آخر فحص ${L.dayStr(lh.at)}: اتصلّح ${lh.fixed.length}، محتاج تدخل ${lh.problems.length}${lh.problems.length ? ' (' + lh.problems.slice(0, 5).join(' | ') + ')' : ''}` : ''}`); } catch (er) { out.push('[الأخطاء] ' + er.message); } }
    if (parts.nerdio || parts.subs) { try { const NR = require('./nerdio'); NR.ensure && NR.ensure(); const c = NR.cachedSheet(); out.push(...(c ? NR.sheetText(c) : ['[شيت نيرديو] لسه متسحبش (نيرديو مش مربوط للأكاديمية دي أو لسه أول مرة)'])); } catch (er) { out.push('[شيت نيرديو] ' + er.message); } }
    if (parts.ops || parts.unis || parts.exams) {
      try { const MOD = require('./modules'), U = require('./unis'); MOD.ensure(); const T = L.dayStr();
        out.push('[الموديولات والامتحانات] الدفعة | الموديول (الكود) | الترتيب | الترم | البداية → النهاية | فين دلوقتي | محاضرات اتبعتت فيه | الامتحانات (والمراجعات)');
        for (const b of A('SELECT b.id, b.code, u.name uni FROM batches b JOIN universities u ON u.id=b.university_id WHERE COALESCE(u.test,0)=0 AND b.active=1 ORDER BY u.name, b.code')) {
          const ms = A('SELECT * FROM modules WHERE batch_id=? ORDER BY term, ord', b.id);
          if (!ms.length) { out.push(`${b.code} (${b.uni}) | ⚠️ مفيش موديولات متسجلة`); continue; }
          for (const m of ms) { const ph = U.modPhase(m, T), ex = A('SELECT * FROM module_exams WHERE module_id=? ORDER BY date', m.id), nl = (q('SELECT COUNT(*) n FROM lectures WHERE module_id=?', m.id) || {}).n;
            out.push(`${b.code} | ${m.name}${m.code ? ` (${m.code})` : ''} | ${m.ord}${m.parallel ? ' بالتوازي' : ''} | ${({ first: 'ترم أول', second: 'ترم تاني', year: 'طول السنة' })[m.term] || ''} ${({ human: 'بشري', nursing: 'تمريض' })[m.track] || ''} | ${m.start_date || '?'} → ${m.end_date || '?'} | ${ph.phase}${ph.pct != null ? ` ${ph.pct}%` : ''} | ${nl} | ${ex.length ? ex.map(e => `${e.date}${e.title ? ' ' + e.title : ''} ${e.coord_done_at && e.sup_ok_at ? '(المراجعات اتأكدت)' : e.date < T ? '(عدّى من غير تأكيد مراجعات)' : '(المراجعات لسه)'}`).join('، ') : '⚠️ مفيش مواعيد امتحانات'}`); }
        }
      } catch (e) { out.push('[الموديولات] مقدرناش نجيبها: ' + e.message); }
    }
    if (parts.ops && !parts.leaders) { try { const t = require('./leaders').reportText(w.from, w.to); if (t) out.push(t); } catch {} }
    if (parts.ops || parts.subs) for (const mod of ['./outreach', './csbot', './oldyear', './customers']) { try { const t = require(mod).reportText(w.from, w.to); if (t) out.push(t); } catch { /* optional */ } } // v2.40 students on Telegram, CS bot, last year's modules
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
        out.push(`مشرف ${u.name}: ${sc.total} نقطة — ${Object.entries(sc.v1 ? L.SUP_ITEMS_V1 : L.SUP_ITEMS).filter(([k]) => !(sc.team_off && k === 'team')).map(([k, l]) => `${l} ${Math.round(sc[k] || 0)}/${(sc.max || {})[k]}`).join('، ')} | ${s.batches} دفعة، متوسط نقط تيمه ${s.team_avg}، ملفات اتأخر في مراجعتها ${s.filesLate}، أيام راجع فيها الداشبورد ${s.dashDays}، مشاكل الطلبة المفتوحة ${s.openProblems}${adjTxt(u.id)}`); }
      for (const u of A("SELECT id, name FROM users WHERE role='coordinator' AND active=1").filter(() => L.coordScoresOn())) { const s = L.coordinatorStats(u.id, w), sc = s.score;
        out.push(`ماسك دفعات ${u.name}: ${sc.total} نقطة — ${Object.entries(sc.v1 ? L.COORD_ITEMS_V1 : L.COORD_ITEMS).map(([k, l]) => `${l} ${Math.round(sc[k] || 0)}/${(sc.max || {})[k]}`).join('، ')} | ${s.batches} دفعة، ردود اتأخرت ${s.replyLate}، رفع ناقص/متأخر ${s.uploadLate}، محاضرات ما قيّمهاش ${s.unrated}، ملفات فيها غلط ${s.wrongFiles}، مشاكل الطلبة المفتوحة ${s.openProblems}${adjTxt(u.id)}`); }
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
/* ---------------- AI provider, per academy ---------------- */
// v2.38 each academy can have its own key (ChatGPT or Claude), its own model and a monthly limit; the server key in .env is the fallback.
// Every call is counted (tokens → estimated cost per academy). When the key runs out of credit, is refused, or the monthly
// limit is reached, AI work STOPS for that academy (nothing is passed on half-done) and the owner is told once; it resumes
// by itself when the key/limit changes, or from the «استأنف» button.
const PRICES = { 'gpt-4.1': [2, 8], 'gpt-4.1-mini': [0.4, 1.6], 'gpt-4o': [2.5, 10], 'gpt-4o-mini': [0.15, 0.6], 'gpt-5': [1.25, 10], 'gpt-5-mini': [0.25, 2], 'claude-sonnet': [3, 15], 'claude-haiku': [1, 5], 'claude-opus': [5, 25], 'gpt-6.3-astra': [10, 50], 'gpt-6-astra': [10, 50], 'astra': [10, 50] }; // USD per 1M tokens (in, out), editable
const getS = k => { try { const r = D.one('SELECT value FROM settings WHERE key=?', k); return r ? r.value : null; } catch { return null; } }; // read fresh: other processes/academies may change it
const setS = (k, v) => (v == null || v === '' ? D.run('DELETE FROM settings WHERE key=?', k) : D.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v)));
function aiCfg() {
  const own = (getS('ai_key') || '').trim(), ownP = getS('ai_provider') || '';
  if (own) { const p = ownP === 'anthropic' || /^sk-ant-/.test(own) ? 'anthropic' : 'openai'; return { source: 'academy', provider: p, key: own, model: (getS('ai_model') || '').trim() || (p === 'openai' ? process.env.OPENAI_MODEL || 'gpt-4.1' : process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5') }; }
  const a = process.env.ANTHROPIC_API_KEY, o = process.env.OPENAI_API_KEY; let p = null;
  if (a && o) p = /openai|chatgpt|gpt/i.test(process.env.AI_PROVIDER || '') ? 'openai' : 'anthropic'; else p = a ? 'anthropic' : o ? 'openai' : null;
  if (!p) return null;
  return { source: 'server', provider: p, key: p === 'openai' ? o : a, model: p === 'openai' ? (getS('ai_model') || '').trim() || process.env.OPENAI_MODEL || 'gpt-4.1' : (getS('ai_model') || '').trim() || process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5' };
}
// v2.44 a second key of the other company (ChatGPT + Claude together): a model per university from either, and a fallback when one stops
const provOf = k => /^sk-ant-/.test(k) ? 'anthropic' : 'openai';
const modelProv = m => /^claude/i.test(String(m || '')) ? 'anthropic' : /^(gpt|o\d|chatgpt)/i.test(String(m || '')) ? 'openai' : null;
function aiCfg2() {
  const k = (getS('ai_key2') || '').trim(), c1 = aiCfg();
  if (k) { const p = provOf(k); return { source: 'academy2', provider: p, key: k, model: (getS('ai_model2') || '').trim() || (p === 'openai' ? process.env.OPENAI_MODEL || 'gpt-4.1' : process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5') }; }
  if (!c1) return null; const other = c1.provider === 'openai' ? 'anthropic' : 'openai', ek = other === 'openai' ? process.env.OPENAI_API_KEY : process.env.ANTHROPIC_API_KEY;
  if (!ek || ek === c1.key) return null; return { source: 'server2', provider: other, key: ek, model: (getS('ai_model2') || '').trim() || (other === 'openai' ? process.env.OPENAI_MODEL || 'gpt-4.1' : process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5') };
}
// the right key for a model name (a university can pick a Claude model while the main key is ChatGPT, and the reverse)
function cfgFor(model) { const c1 = aiCfg(), c2 = aiCfg2(); if (!model) return c1; const p = modelProv(model);
  if (c1 && (!p || p === c1.provider)) return { ...c1, model: String(model) }; if (c2 && p === c2.provider) return { ...c2, model: String(model) }; return c1; }
const provider = () => { const c = aiCfg(); return c ? c.provider : null; };
// v2.40 a price per model (the owner writes it once for a model we don't know); the old single price stays for the main model
const customPrices = () => { try { return JSON.parse(getS('ai_prices') || '{}') || {}; } catch { return {}; } };
function knownPrice(model) { const m = String(model || '').toLowerCase(), cp = customPrices(); if (cp[m] && cp[m][0] > 0) return cp[m]; const k = Object.keys(PRICES).sort((a, b) => b.length - a.length).find(x => m.startsWith(x) || m.includes(x)); return k ? PRICES[k] : null; }
function priceOf(model) {
  const cp = customPrices()[String(model || '').toLowerCase()]; if (cp && cp[0] > 0) return cp;
  const main = (aiCfg() || {}).model, pin = Number(getS('ai_price_in')), pout = Number(getS('ai_price_out')); if (pin > 0 && pout > 0 && (!model || model === main)) return [pin, pout];
  const m = String(model || '').toLowerCase(), k = Object.keys(PRICES).sort((a, b) => b.length - a.length).find(x => m.startsWith(x) || m.includes(x)); return PRICES[k] || [3, 15];
}
let usageReady = 0;
// v2.39 one line per AI request: when, who (a person or «تلقائي»), what for, on what, tokens, cost
const { AsyncLocalStorage } = require('node:async_hooks'); const actor = new AsyncLocalStorage(); // the dashboard user behind the request (set by the server per request)
const KIND = [[/careful medical educator/, 'guide', 'دليل محاضرة'], [/إخفاء هوية جامعة|لوجوهات الجامعات/, 'clean', 'تنضيف ملف (اسم الجامعة/اللوجو)'], [/past-year|medical examiner/, 'collection', 'تجميعة أسئلة'], [/study schedules|friendly Egyptian medical tutor/, 'plan', 'جدول مذاكرة'],
  [/المشرف العام/, 'overseer', 'تقرير المشرف العام'], [/single word: OK/, 'test', 'تجربة المفتاح'], [/قناة تليجرام لطلبة/, 'pubchan', 'بوست القناة العامة'], [/جداول محاضرات/, 'timetable', 'قراية جدول المحاضرات'], [/نمو واحتفاظ/, 'growth', 'تحليل الاشتراكات'], [/ملخص|summar/i, 'summary', 'ملخص'], [/أسئلة|questions/i, 'qreview', 'مراجعة أسئلة'], [/بتصنّف رسايل طلبة/, 'customers', 'تحليل رسايل الطلبة']];
const kindOf = (sys, chat) => { for (const [re, k, n] of KIND) if (re.test(sys || '')) return [k, n]; return chat ? ['claude', 'سؤال لـ Claude في الداشبورد'] : ['other', 'تاني']; };
function logCall(model, tin, tout, cost, system, opts) {
  try { D.cur().exec('CREATE TABLE IF NOT EXISTS ai_calls(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, kind TEXT, what TEXT, ref TEXT, by_id INTEGER, by_name TEXT, model TEXT, tin INTEGER, tout INTEGER, cost REAL); CREATE INDEX IF NOT EXISTS ai_calls_at ON ai_calls(at);');
    const a = actor.getStore() || null, [k, n] = opts.kind ? [opts.kind, opts.what || opts.kind] : opts.chat ? ['claude', 'سؤال لـ Claude في الداشبورد'] : kindOf(system);
    D.run('INSERT INTO ai_calls(at,kind,what,ref,by_id,by_name,model,tin,tout,cost) VALUES(?,?,?,?,?,?,?,?,?,?)', Date.now(), k, n, opts.ref ? String(opts.ref).slice(0, 160) : null, a ? a.id : null, a ? a.name : null, model, tin || 0, tout || 0, cost || 0);
    D.run('DELETE FROM ai_calls WHERE at<?', Date.now() - 180 * 86400e3); } catch (e) { console.error('ai log', e.message); }
  try { limitCheck(opts.kind || (opts.chat ? 'claude' : kindOf(system)[0])); } catch (e) { console.error('ai limit', e.message); }
}
/* v2.42 optional monthly limit per kind of work (guides, timetables, channel posts…): a notice at 80% and at 100%;
   at 100% that kind starts nothing new this month (work already started finishes, never half a file) */
function limits() { try { const j = JSON.parse(getS('ai_limits') || '{}') || {}; const out = {}; for (const k in j) if (Number(j[k]) > 0) out[k] = Number(j[k]); return out; } catch { return {}; } }
const monthStart = () => Date.parse(L.dayStr().slice(0, 7) + '-01T00:00:00Z') - 2 * 3600e3;
const spentKind = k => { try { return Number((D.one('SELECT SUM(cost) c FROM ai_calls WHERE kind=? AND at>=?', k, monthStart()) || {}).c || 0); } catch { return 0; } };
function limitCheck(k) {
  const lim = limits()[k]; if (!lim) return; const used = spentKind(k), pct = used / lim, mon = L.dayStr().slice(0, 7);
  for (const [lvl, at] of [['100', 1], ['80', 0.8]]) if (pct >= at) { const key = `ailim:${k}:${lvl}:${mon}`; try { if (D.one('SELECT 1 FROM alert_log WHERE key=?', key)) return; D.run('INSERT INTO alert_log(key,at) VALUES(?,?)', key, Date.now()); } catch { return; }
    const name = (KIND.find(x => x[1] === k) || [])[2] || k; require('./bot').sendAdmin(lvl === '100' ? `⛔ حد «${name}» للشهر ده خلص (${used.toFixed(2)}$ من ${lim}$). مفيش شغل جديد من النوع ده لحد أول الشهر أو لحد ما تزوّد الحد.` : `⚠️ حد «${name}» قرب يخلص: اتصرف ${used.toFixed(2)}$ من ${lim}$ (${Math.round(pct * 100)}%).`).catch(() => null); return; }
}
const kindBlocked = k => { const lim = limits()[k]; return !!(lim && spentKind(k) >= lim); };
function spendDaily(days = 30) { try { const from = Date.now() - days * 864e5; return { days: D.all("SELECT date(at/1000 + 7200, 'unixepoch') day, kind, COUNT(*) calls, SUM(cost) cost FROM ai_calls WHERE at>=? GROUP BY day, kind ORDER BY day DESC", from),
  perFile: D.all("SELECT date(at/1000 + 7200, 'unixepoch') day, COUNT(DISTINCT ref) files, SUM(cost) cost FROM ai_calls WHERE at>=? AND kind='guide' AND ref IS NOT NULL GROUP BY day ORDER BY day DESC", from).map(r => ({ ...r, per_file: r.files ? r.cost / r.files : null })),
  limits: Object.entries(limits()).map(([k, lim]) => ({ kind: k, name: (KIND.find(x => x[1] === k) || [])[2] || k, limit: lim, used: spentKind(k) })), kinds: KIND.map(x => ({ kind: x[1], name: x[2] })) }; } catch (e) { return { days: [], perFile: [], limits: [], kinds: [] }; } }
function callLog({ from, to, kind, limit = 300 } = {}) {
  try { D.cur().exec('CREATE TABLE IF NOT EXISTS ai_calls(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, kind TEXT, what TEXT, ref TEXT, by_id INTEGER, by_name TEXT, model TEXT, tin INTEGER, tout INTEGER, cost REAL); CREATE INDEX IF NOT EXISTS ai_calls_at ON ai_calls(at);'); } catch { /* */ }
  const f = from || Date.now() - 30 * 86400e3, t = to || Date.now() + 1, w = kind ? ' AND kind=?' : '', args = kind ? [f, t, kind] : [f, t];
  return { rows: D.all(`SELECT * FROM ai_calls WHERE at>=? AND at<?${w} ORDER BY id DESC LIMIT ${Number(limit) || 300}`, ...args),
    byKind: D.all(`SELECT kind, what, COUNT(*) calls, SUM(cost) cost, SUM(CASE WHEN by_id IS NULL THEN 1 ELSE 0 END) auto FROM ai_calls WHERE at>=? AND at<?${w} GROUP BY kind ORDER BY cost DESC`, ...args) };
}
function usageTable() { if (usageReady === D.aid()) return; usageReady = D.aid(); D.cur().exec('CREATE TABLE IF NOT EXISTS ai_usage(day TEXT NOT NULL, model TEXT NOT NULL, calls INTEGER NOT NULL DEFAULT 0, tin INTEGER NOT NULL DEFAULT 0, tout INTEGER NOT NULL DEFAULT 0, cost REAL NOT NULL DEFAULT 0, PRIMARY KEY(day, model))'); }
function logUsage(model, tin, tout, factor = 1) {
  try { usageTable(); const [pi, po] = priceOf(model), cost = (tin * pi + tout * po) / 1e6 * factor;
    D.run('INSERT INTO ai_usage(day,model,calls,tin,tout,cost) VALUES(?,?,1,?,?,?) ON CONFLICT(day,model) DO UPDATE SET calls=calls+1, tin=tin+excluded.tin, tout=tout+excluded.tout, cost=cost+excluded.cost', L.dayStr(), model, tin || 0, tout || 0, cost);
    capCheck(); return cost; } catch (e) { console.error('ai usage', e.message); return 0; }
}
const monthSpend = () => { usageTable(); return Number((D.one('SELECT SUM(cost) c FROM ai_usage WHERE day>=?', L.dayStr().slice(0, 8) + '01') || {}).c || 0); };
// v2.47.3 each key has its own monthly limit and its own spend: «ai_budget» the first key's, «ai_budget2» the second's. The second key
// is always the other company, so a model's company says which key spent it (a model of neither company counts on the first key).
// One key at its limit stops and the other carries on (the owner is told once a month); both at their limits → everything waits, as before.
const slotOf = c => (c && c.source && String(c.source).endsWith('2') ? 2 : 1);
const capOf = slot => Number(getS(slot === 2 ? 'ai_budget2' : 'ai_budget') || 0);
function keySpend(slot) { usageTable(); const c1 = aiCfg(), c2 = aiCfg2(); let s1 = 0, s2 = 0;
  for (const r of D.all('SELECT model, SUM(cost) c FROM ai_usage WHERE day>=? GROUP BY model', L.dayStr().slice(0, 8) + '01')) { const p = modelProv(r.model); if (c2 && p && p === c2.provider && (!c1 || p !== c1.provider)) s2 += r.c || 0; else s1 += r.c || 0; }
  return slot === 2 ? s2 : s1; }
const overCap = c => { if (!c) return false; const s = slotOf(c), cap = capOf(s); return cap > 0 && keySpend(s) >= cap; };
// every key there is at its limit
function capBlocked() { const c1 = aiCfg(); if (!c1) return false; const c2 = aiCfg2(), o1 = overCap(c1); return c2 && c2.key !== c1.key ? o1 && overCap(c2) : o1; }
const keyName = c => (c && c.provider === 'openai' ? 'ChatGPT' : 'Claude');
function capCheck() { const c1 = aiCfg(), c2 = aiCfg2();
  if (capBlocked()) { const both = c2 && c2.key !== (c1 || {}).key; return block('budget', both ? `المفتاحين وصلوا حدهم الشهري (${keyName(c1)} ${capOf(1)}$ · ${keyName(c2)} ${capOf(2)}$)` : `وصلنا الحد الشهري (${capOf(1)}$)`); }
  for (const c of [c1, c2]) if (c && overCap(c)) { const s = slotOf(c), k = `aicap:${D.aid()}:${s}:${L.dayStr().slice(0, 7)}`; try { if (D.one('SELECT 1 FROM alert_log WHERE key=?', k)) continue; D.run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', k, Date.now()); } catch { continue; }
    let name = ''; try { name = (D.academy(D.aid()) || {}).name || ''; } catch { /* single academy */ }
    try { require('./bot').sendAdmin(`⚠️ مفتاح الـ AI ${s === 2 ? 'التاني' : 'الأساسي'} (${keyName(c)})${name ? ` · ${name}` : ''} وصل حده الشهري (${keySpend(s).toFixed(2)}$ من ${capOf(s)}$)، فوقف لحد أول الشهر. الشغل كمّل على المفتاح ${s === 2 ? 'الأساسي' : 'التاني'}. تقدر تزوّد الحد من الإعدادات.`).catch(() => null); } catch { /* bot off */ } } }
function usage() {
  usageTable(); const m0 = L.dayStr().slice(0, 8) + '01';
  const month = D.one('SELECT SUM(calls) calls, SUM(tin) tin, SUM(tout) tout, SUM(cost) cost FROM ai_usage WHERE day>=?', m0) || {};
  return { month: { calls: month.calls || 0, tin: month.tin || 0, tout: month.tout || 0, cost: Math.round((month.cost || 0) * 100) / 100 }, days: D.all('SELECT day, SUM(calls) calls, SUM(cost) cost FROM ai_usage GROUP BY day ORDER BY day DESC LIMIT 31').map(d => ({ ...d, cost: Math.round(d.cost * 1000) / 1000 })) };
}
const blockedInfo = () => { try { return JSON.parse(getS('ai_blocked') || 'null'); } catch { return null; } };
const blocked = () => !!blockedInfo();
function block(kind, msg) {
  if (blocked()) return; const c = aiCfg() || {};
  setS('ai_blocked', JSON.stringify({ kind, msg: String(msg || '').slice(0, 300), at: Date.now(), key4: String(c.key || '').slice(-4), budget: getS('ai_budget') || '' }));
  let name = ''; try { name = (D.academy(D.aid()) || {}).name || ''; } catch { /* single academy */ }
  const why = kind === 'budget' ? 'وصلنا الحد الشهري اللي انت محدده' : kind === 'key' ? 'المفتاح اترفض (غلط أو اتلغى)' : 'رصيد المفتاح خلص';
  const text = `⛔ مفتاح الـ AI · ${name}\n${why}.\n${msg ? `(${String(msg).slice(0, 160)})\n` : ''}\nكل الشغل اللي محتاجه (التنضيف، ومراجعة الأسئلة، والملخصات، والتجميعات، والجداول) واقف ومستني، ومفيش ملف هيعدّي من غير ما يتعمل.\nزوّد الرصيد أو الحد، أو غيّر المفتاح من الداشبورد، والشغل يكمّل لوحده.`;
  if (getS('ai_probe') === '1') return; // v2.46.16 a quiet try of the key that failed again: no second message
  try { require('./bot').sendAdmin(text).catch(() => null); } catch { /* bot off */ }
}
function unblock() { setS('ai_blocked', null); }
// unblock by itself once the key or the limit changed
function autoUnblock() { const b = blockedInfo(); if (!b) return; const c = aiCfg(); if (!c) return; if (c.key && String(c.key).slice(-4) !== b.key4) return unblock(); if (b.kind === 'budget' && !capBlocked()) unblock(); }
const outOfCredit = (status, msg) => status === 402 || /insufficient_quota|exceeded your current quota|credit balance|billing|payment required|quota|spend[_ ]limit|limit_exceeded|usage limit|hard limit/i.test(msg || ''); // v2.46.16 + «api_key_spend_limit_exceeded» (the limit set on the key)
const badKey = (status, msg) => status === 401 || /invalid[_ ]api[_ ]key|incorrect api key|authentication/i.test(msg || '');
async function askAnthropic(c, system, messages, maxTokens, tmo = 180e3) {
  const r = await fetch((process.env.ANTHROPIC_API_URL || 'https://api.anthropic.com') + '/v1/messages', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': c.key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: c.model, max_tokens: maxTokens, system, messages }), signal: AbortSignal.timeout(tmo) });
  const j = await r.json().catch(() => ({})); if (!r.ok) return { err: r.status, msg: j.error && j.error.message };
  return { text: (j.content || []).filter(x => x.type === 'text').map(x => x.text).join('').trim() || null, tin: (j.usage || {}).input_tokens || 0, tout: (j.usage || {}).output_tokens || 0 };
}
// Anthropic-style blocks → OpenAI Responses API parts (PDFs and images included)
function toOpenAI(m) {
  const asst = m.role === 'assistant', T = asst ? 'output_text' : 'input_text';
  if (typeof m.content === 'string') return { role: m.role, content: [{ type: T, text: m.content }] };
  const parts = (m.content || []).map(b => {
    if (b.type === 'text') return { type: T, text: b.text };
    if (b.type === 'image' && b.source) return { type: 'input_image', image_url: `data:${b.source.media_type};base64,${b.source.data}` };
    if (b.type === 'document' && b.source) return b.source.type === 'text' ? { type: 'input_text', text: b.source.data } : { type: 'input_file', filename: b.title || 'file.pdf', file_data: `data:${b.source.media_type || 'application/pdf'};base64,${b.source.data}` };
    return null;
  }).filter(Boolean);
  return { role: m.role, content: parts };
}
async function askOpenAI(c, system, messages, maxTokens, tmo = 240e3) {
  const r = await fetch((process.env.OPENAI_API_URL || 'https://api.openai.com') + '/v1/responses', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + c.key },
    body: JSON.stringify({ model: c.model, instructions: system, input: messages.map(toOpenAI), max_output_tokens: Math.max(maxTokens, 1024) }), signal: AbortSignal.timeout(tmo) });
  const j = await r.json().catch(() => ({})); if (!r.ok) return { err: r.status, msg: j.error && (j.error.code + ' ' + j.error.message) };
  const t = typeof j.output_text === 'string' ? j.output_text : (j.output || []).flatMap(o => o.content || []).filter(x => x.type === 'output_text').map(x => x.text).join('');
  return { text: String(t || '').trim() || null, tin: (j.usage || {}).input_tokens || 0, tout: (j.usage || {}).output_tokens || 0 };
}
// opts.timeout (ms) for long jobs; opts.meter {cost, tin, tout, calls} adds this call's usage (per-file cost)
async function ask(system, messages, maxTokens = 3000, opts = {}) {
  autoUnblock(); if (blocked()) return null; const c0 = aiCfg(); if (!c0) return null; let c = cfgFor(opts.model) || c0;
  if (overCap(c)) { const alt = slotOf(c) === 2 ? c0 : aiCfg2(); if (alt && alt.key !== c.key && !overCap(alt)) c = alt; else { capCheck(); return null; } } // v2.47.3 at its monthly limit
  const call = cc => cc.provider === 'openai' ? askOpenAI(cc, system, messages, maxTokens, opts.timeout) : askAnthropic(cc, system, messages, maxTokens, opts.timeout);
  try {
    let r = await call(c).catch(e => ({ err: 'net', msg: e.message }));
    // v2.44 the other key takes over (credit over, key refused, the service down) so no file waits
    if (r.err && setting2('ai_fallback') !== '0') { const c2 = c.source && c.source.endsWith('2') ? aiCfg() : aiCfg2();
      if (c2 && c2.key !== c.key && !overCap(c2) && (outOfCredit(r.err, r.msg) || badKey(r.err, r.msg) || r.err === 'net' || r.err === 429 || r.err >= 500)) { const first = r; r = await call(c2).catch(e => ({ err: 'net', msg: e.message }));
        if (!r.err) { try { require('./health').log('ai', `${c.provider} ${first.err} → ${c2.provider} ${c2.model}`); } catch {} fallbackNote(c, c2, first); c = c2; } else r = first; } }
    if (r.err) { console.error('ai', c.provider, r.err, r.msg); if (outOfCredit(r.err, r.msg)) block('credit', r.msg); else if (badKey(r.err, r.msg)) block('key', r.msg); try { require('./health').log('ai', `${c.provider} ${r.err}: ${String(r.msg || '').slice(0, 160)}`); } catch {} return null; }
    const cost = logUsage(c.model, r.tin, r.tout); logCall(c.model, r.tin, r.tout, cost, system, opts); if (opts.meter) { const m = opts.meter; m.cost = (m.cost || 0) + (cost || 0); m.tin = (m.tin || 0) + (r.tin || 0); m.tout = (m.tout || 0) + (r.tout || 0); m.calls = (m.calls || 0) + 1; } return r.text;
  } catch (e) { console.error('ai', e.message); try { require('./health').log('ai', e.message); } catch {} return null; }
}
/* ---------- v2.40 the models on the account (for «موديل الشرح» per university) ---------- */
async function listModels() {
  const c1 = aiCfg(); if (!c1) throw Object.assign(new Error('مفتاح الـ AI مش متظبط'), { status: 400 });
  const a = await listModelsOf(c1), c2 = aiCfg2(); if (!c2) return a; // v2.44 models of both keys
  const b = await listModelsOf(c2).catch(() => ({ models: [c2.model] })); return { ...a, provider2: c2.provider, main2: c2.model, models: [...new Set([...a.models, ...b.models])].sort() };
}
async function listModelsOf(c) {
  try {
    const r = c.provider === 'openai' ? await fetch((process.env.OPENAI_API_URL || 'https://api.openai.com') + '/v1/models', { headers: { authorization: 'Bearer ' + c.key }, signal: AbortSignal.timeout(20000) })
      : await fetch((process.env.ANTHROPIC_API_URL || 'https://api.anthropic.com') + '/v1/models?limit=100', { headers: { 'x-api-key': c.key, 'anthropic-version': '2023-06-01' }, signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error('الحساب رفض يدّي قايمة الموديلات'), { status: 502 });
    const ids = (j.data || []).map(x => x.id).filter(id => c.provider !== 'openai' || (/^(gpt|o\d|chatgpt)/i.test(id) && !/(audio|realtime|tts|transcribe|search|image|embedding|whisper|dall|moderation|instruct)/i.test(id)));
    return { provider: c.provider, main: c.model, models: [...new Set([c.model, ...ids])].sort() };
  } catch (e) { if (e.status) throw e; throw Object.assign(new Error('مقدرتش أوصل للحساب: ' + e.message), { status: 502 }); }
}
/* ---------- v2.40 Batch API (OpenAI): half price, ready within 24h — for archive guides that aren't urgent ---------- */
const canBatch = () => { const c = aiCfg(); return !!(c && c.provider === 'openai' && !overCap(c)); };
async function batchSubmit(reqs) { // [{ id, system, content, maxTokens, model }]
  autoUnblock(); if (blocked()) throw Object.assign(new Error('مفتاح الـ AI واقف'), { status: 503, held: true });
  const c = aiCfg(); if (!c || c.provider !== 'openai') throw Object.assign(new Error('الـ Batch شغال مع مفتاح ChatGPT بس'), { status: 400 });
  const base = process.env.OPENAI_API_URL || 'https://api.openai.com', H = { authorization: 'Bearer ' + c.key };
  const lines = reqs.map(r => JSON.stringify({ custom_id: String(r.id), method: 'POST', url: '/v1/responses', body: { model: r.model || c.model, instructions: r.system, input: [toOpenAI({ role: 'user', content: r.content })], max_output_tokens: Math.max(r.maxTokens || 3000, 1024) } })).join('\n');
  const fd = new FormData(); fd.append('purpose', 'batch'); fd.append('file', new Blob([lines], { type: 'application/jsonl' }), 'guide.jsonl');
  const up = await fetch(base + '/v1/files', { method: 'POST', headers: H, body: fd, signal: AbortSignal.timeout(300e3) }); const uj = await up.json().catch(() => ({}));
  if (!up.ok) { const msg = uj.error && uj.error.message; if (outOfCredit(up.status, msg)) block('credit', msg); else if (badKey(up.status, msg)) block('key', msg); throw Object.assign(new Error('رفع طلبات الـ Batch فشل: ' + (msg || up.status)), { status: 502 }); }
  const b = await fetch(base + '/v1/batches', { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ input_file_id: uj.id, endpoint: '/v1/responses', completion_window: '24h' }), signal: AbortSignal.timeout(60e3) });
  const bj = await b.json().catch(() => ({})); if (!b.ok) throw Object.assign(new Error('الـ Batch اترفض: ' + ((bj.error && bj.error.message) || b.status)), { status: 502 });
  return bj.id;
}
// → null while running; { done: true, results: { id: { text, tin, tout, model } }, failed: [ids] } when finished
async function batchPoll(id, meta = {}) {
  const c = aiCfg(); if (!c) return null; const base = process.env.OPENAI_API_URL || 'https://api.openai.com', H = { authorization: 'Bearer ' + c.key };
  const r = await fetch(`${base}/v1/batches/${id}`, { headers: H, signal: AbortSignal.timeout(30e3) }); const j = await r.json().catch(() => ({})); if (!r.ok) return null;
  if (['failed', 'expired', 'cancelled'].includes(j.status) && !j.output_file_id) return { done: true, results: {}, failed: ['*'], status: j.status };
  if (j.status !== 'completed' && !(['expired', 'cancelled'].includes(j.status) && j.output_file_id)) return null;
  const results = {}, failed = [];
  if (j.output_file_id) { const t = await (await fetch(`${base}/v1/files/${j.output_file_id}/content`, { headers: H, signal: AbortSignal.timeout(300e3) })).text();
    for (const ln of t.split('\n')) { if (!ln.trim()) continue; let o; try { o = JSON.parse(ln); } catch { continue; } const b = o.response && o.response.body;
      if (!b || o.response.status_code >= 300) { failed.push(o.custom_id); continue; }
      const text = typeof b.output_text === 'string' ? b.output_text : (b.output || []).flatMap(x => x.content || []).filter(x => x.type === 'output_text').map(x => x.text).join('');
      const tin = (b.usage || {}).input_tokens || 0, tout = (b.usage || {}).output_tokens || 0, model = b.model || c.model;
      const cost = logUsage(model, tin, tout, 0.5); logCall(model, tin, tout, cost, '', { kind: meta.kind || 'guide', what: (meta.what || 'دليل محاضرة') + ' (Batch)', ref: meta.ref });
      if (meta.meter) { const m = meta.meter; m.cost = (m.cost || 0) + cost; m.tin = (m.tin || 0) + tin; m.tout = (m.tout || 0) + tout; }
      results[o.custom_id] = { text: String(text || '').trim(), tin, tout, model }; } }
  if (j.error_file_id) { try { const t = await (await fetch(`${base}/v1/files/${j.error_file_id}/content`, { headers: H })).text(); for (const ln of t.split('\n')) { try { failed.push(JSON.parse(ln).custom_id); } catch { /* */ } } } catch { /* */ } }
  return { done: true, results, failed };
}
// owner settings (the key itself is never sent back, only its last 4 characters)
function getConfig() { const c = aiCfg(), c2 = aiCfg2(); return { provider2: c2 ? c2.provider : null, model2: c2 ? c2.model : null, key2_set: !!(getS('ai_key2') || '').trim(), key2_4: (getS('ai_key2') || '').trim().slice(-4) || null, fallback: getS('ai_fallback') !== '0', provider: c ? c.provider : null, source: c ? c.source : null, model: c ? c.model : null, key_set: !!(getS('ai_key') || '').trim(), key4: (getS('ai_key') || '').trim().slice(-4) || null, server_key: !!(process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY), budget: Number(getS('ai_budget') || 0), budget2: Number(getS('ai_budget2') || 0), spend1: Math.round(keySpend(1) * 100) / 100, spend2: c2 ? Math.round(keySpend(2) * 100) / 100 : null, over1: overCap(c), over2: c2 ? overCap(c2) : false, price_in: Number(getS('ai_price_in') || 0) || priceOf(c && c.model)[0], price_out: Number(getS('ai_price_out') || 0) || priceOf(c && c.model)[1], blocked: blockedInfo(), usage: usage() }; }
function setConfig2(b) {
  if (b.key2 !== undefined) { const k = String(b.key2 || '').trim(); if (k && !/^sk-[A-Za-z0-9_\-]{20,}$/.test(k)) throw Object.assign(new Error('المفتاح التاني شكله غلط. لازم يبدأ بـ sk-'), { status: 400 }); const c1 = aiCfg(); if (k && c1 && provOf(k) === c1.provider) throw Object.assign(new Error('المفتاح التاني لازم يكون من الشركة التانية (لو الأساسي ChatGPT يبقى ده Claude والعكس)'), { status: 400 }); setS('ai_key2', k || null); }
  if (b.model2 !== undefined) setS('ai_model2', String(b.model2 || '').trim().slice(0, 60) || null);
  if (b.fallback !== undefined) setS('ai_fallback', b.fallback ? null : '0');
  if (b.budget2 !== undefined) { const v = Number(b.budget2); if (!(v >= 0)) throw Object.assign(new Error('الحد لازم رقم'), { status: 400 }); setS('ai_budget2', v || null); autoUnblock(); } // v2.47.3 the second key's own monthly limit
}
function setConfig(b) { setConfig2(b);
  if (b.key !== undefined) { const k = String(b.key || '').trim(); if (k && !/^sk-[A-Za-z0-9_\-]{20,}$/.test(k)) throw Object.assign(new Error('المفتاح شكله غلط. لازم يبدأ بـ sk-'), { status: 400 }); setS('ai_key', k || null); if (k) setS('ai_provider', /^sk-ant-/.test(k) ? 'anthropic' : 'openai'); unblock(); }
  if (b.model !== undefined) setS('ai_model', String(b.model || '').trim().slice(0, 60) || null);
  if (b.budget !== undefined) { const v = Number(b.budget); if (!(v >= 0)) throw Object.assign(new Error('الحد لازم رقم'), { status: 400 }); setS('ai_budget', v || null); autoUnblock(); }
  if (b.price_in !== undefined) setS('ai_price_in', Number(b.price_in) > 0 ? Number(b.price_in) : null);
  if (b.price_out !== undefined) setS('ai_price_out', Number(b.price_out) > 0 ? Number(b.price_out) : null);
  return getConfig();
}
async function test() { unblock(); const t = await ask('Reply with the single word: OK', [{ role: 'user', content: 'ping' }], 20); const b = blockedInfo(); return { ok: !!t, answer: t, blocked: b }; }
const SYS = 'إنت مستشار صاحب أكاديميات بتشرح محاضرات طب لطلبة جامعات (سعودية ومصرية). قدامك تقرير شامل من السيستم بتاعه. بتكلمه بالعامية المصرية، مباشر وصريح ومحترم، وكل رأي بتقوله لازم يكون وراه رقم من التقرير. لو حاجة مش في التقرير قول إنها مش موجودة ومتألفش أرقام. ممنوع تكتب أرقام تليفونات.';
const enabled = () => !!aiCfg();
const setting2 = k => getS(k);
// told to the owner once a day when the backup key worked instead of the main one
function fallbackNote(c1, c2, r) { const k = `aifb:${D.aid()}:${new Date().toISOString().slice(0, 10)}:${c1.provider}`; try { if (D.one('SELECT 1 FROM alert_log WHERE key=?', k)) return; D.run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', k, Date.now()); } catch { return; }
  const why = outOfCredit(r.err, r.msg) ? 'رصيده خلص' : badKey(r.err, r.msg) ? 'المفتاح اترفض' : 'الخدمة مش بترد';
  try { require('./bot').sendAdmin(`🔁 مفتاح الذكاء الاصطناعي الأساسي (${c1.provider === 'openai' ? 'ChatGPT' : 'Claude'}) ${why}، والشغل كمّل على المفتاح التاني (${c2.model}). اشحن الأساسي أو غيّره من الإعدادات.`).catch(() => null); } catch { /* */ } }
async function chat(ownerId, { thread_id, message, from, to, parts }) {
  let th = thread_id ? one('SELECT * FROM claude_threads WHERE id=? AND owner_id=?', thread_id, ownerId) : null, T = Date.now();
  if (!th) { const rep = buildReport({ from, to, parts }); const id = Number(run('INSERT INTO claude_threads(owner_id,title,from_day,to_day,parts,report,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)', ownerId, String(message).slice(0, 60), from || null, to || null, JSON.stringify(parts || []), rep, T, T).lastInsertRowid); th = one('SELECT * FROM claude_threads WHERE id=?', id); }
  run('INSERT INTO claude_msgs(thread_id,role,content,at) VALUES(?,?,?,?)', th.id, 'user', String(message), T);
  const hist = all('SELECT role, content FROM claude_msgs WHERE thread_id=? ORDER BY id', th.id).map(m => ({ role: m.role, content: m.content }));
  hist[0] = { role: 'user', content: `ده التقرير الشامل:\n\n${th.report.slice(0, 400000)}\n\n----\n${hist[0].content}` };
  const ans = await ask(SYS, hist, 4000, { chat: true, ref: th.title });
  const text = ans || (enabled() ? 'مقدرتش أوصل لـ Claude دلوقتي، جرّب تاني كمان شوية.' : 'مفتاح الـ AI مش متظبط على السيرفر (ANTHROPIC_API_KEY أو OPENAI_API_KEY). تقدر تنسخ التقرير وتبعته في شات Claude عادي.');
  run('INSERT INTO claude_msgs(thread_id,role,content,at) VALUES(?,?,?,?)', th.id, 'assistant', text, Date.now()); run('UPDATE claude_threads SET updated_at=? WHERE id=?', Date.now(), th.id);
  return { thread_id: th.id, answer: text, ai: !!ans };
}
// every evening: «الأكاديمية النهارده»
// v2.39 the evening brief is free (numbers from the report, no AI); the owner can ask for the AI version by hand
async function dailyBrief(force, useAI = false) {
  const day = L.dayStr(); if (!force && one('SELECT 1 FROM claude_briefs WHERE day=?', day)) return null;
  const rep = buildReport({ from: day, to: day, parts: ['ops', 'doctors', 'staff', 'unis', 'nerdio'] });
  const ai = !useAI ? null : await ask(SYS, [{ role: 'user', content: `${rep}\n\n----\nاكتب لي «الأكاديمية النهارده» في رسالة تليجرام قصيرة (أقل من 15 سطر): إيه اللي حصل، إيه اللي محتاج قرار مني بكرة، ومين محتاج أكلمه. كل سطر فيه رقم.` }], 1500, { kind: 'brief', what: 'ملخص اليوم لصاحب الأكاديمية' });
  const text = ai || rep.split('\n').filter(l => /^\[التشغيل\]|^##########/.test(l)).join('\n');
  run('INSERT INTO claude_briefs(day,text,ai,at) VALUES(?,?,?,?) ON CONFLICT(day) DO UPDATE SET text=excluded.text, ai=excluded.ai, at=excluded.at', day, text, ai ? 1 : 0, Date.now());
  // to every platform owner on Telegram (through the first academy's bot)
  try { const bot = require('./bot'), a = D.academies()[0]; for (const o of D.core.prepare('SELECT * FROM owners WHERE active=1 AND tg_id IS NOT NULL').all()) await D.withAcademy(a.id, () => bot.send(o.tg_id, `🤖 الأكاديمية النهارده (${day})\n\n${text}`.slice(0, 4000))); } catch (e) { console.error('brief', e.message); }
  return text;
}
async function tick() { const hm = L.localHM ? L.localHM() : ''; const at = (D.core.prepare("SELECT value FROM platform_settings WHERE key='brief_time'").get() || {}).value; const t = at ? JSON.parse(at) : '23:00'; if (t && hm >= t) await dailyBrief(false); }
// v2.46.1 a call on a key that is not an academy's (دكاترة Nerdio has its own): no academy limits, no academy log
async function askWith(cfg, system, messages, maxTokens = 3000, opts = {}) {
  if (!cfg || !cfg.key) return null; const c = { ...cfg, provider: cfg.provider || provOf(cfg.key) }; if (!c.model) c.model = c.provider === 'openai' ? process.env.OPENAI_MODEL || 'gpt-4.1' : process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
  const r = await (c.provider === 'openai' ? askOpenAI(c, system, messages, maxTokens, opts.timeout) : askAnthropic(c, system, messages, maxTokens, opts.timeout)).catch(e => ({ err: 'net', msg: e.message }));
  if (r.err) { console.error('ai(own)', c.provider, r.err, r.msg); return null; }
  const pr = priceOf(c.model); r.cost = pr ? (r.tin * pr[0] + r.tout * pr[1]) / 1e6 : 0; if (opts.meter) { opts.meter.cost = (opts.meter.cost || 0) + r.cost; } return r.text;
}
module.exports = { keySpend, overCap, capBlocked, askWith, provOf, aiCfg2, cfgFor, modelProv, limits, kindBlocked, spendDaily, listModels, canBatch, batchSubmit, batchPoll, knownPrice, customPrices, logUsage, logCall, actor, callLog, priceOf, provider, toOpenAI, aiCfg, blocked, blockedInfo, block, unblock, usage, getConfig, setConfig, test, monthSpend, hooks, ask, PARTS, buildReport, chat, dailyBrief, tick, enabled, one, all, run };
