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
const PARTS = { unis: '🎓 الجامعات والفلوس', ops: '🎬 المحاضرات والأسئلة والمشاكل', doctors: '🩺 الدكاترة', staff: '👥 الموظفين', bank: '🏦 بنك الدكاترة' };
const pct = (a, b) => (b ? Math.round(a / b * 100) + '%' : '—');
const winOf = (from, to) => { const f = from ? Date.parse(from + 'T00:00:00' + L.tzOffset(Date.parse(from + 'T12:00:00Z'))) : 0, t = (to ? Date.parse(to + 'T00:00:00' + L.tzOffset(Date.parse(to + 'T12:00:00Z'))) : L.dayStart()) + L.DAY; return { from: f, to: t }; };

function academyPart(a, w, parts) {
  const out = [];
  D.withAcademy(a.id, () => {
    const q = (s, ...x) => D.one(s, ...x), A = (s, ...x) => D.all(s, ...x), Dl = L.deadline();
    if (parts.ops) {
      const ls = A('SELECT * FROM lectures WHERE sent_at>=? AND sent_at<?', w.from, w.to), done = ls.filter(l => l.video_at && (l.no_q || l.q_at));
      const late = ls.filter(l => !l.excused && ((l.video_at || Date.now()) - l.sent_at > Dl || (!l.no_q && (l.q_at || Date.now()) - l.sent_at > Dl)));
      const tk = A('SELECT * FROM tickets WHERE created_at>=? AND created_at<?', w.from, w.to), pr = tk.filter(t => t.kind === 'problem');
      out.push(`[التشغيل] محاضرات اتبعتت ${ls.length} · اتسلمت كاملة ${done.length} · اتأخرت ${late.length} (${pct(late.length, ls.length)}) · أسئلة طلبة ${tk.length - pr.length} · مشاكل ${pr.length} (لسه مفتوحة ${pr.filter(p => !p.closed_at).length})`);
      out.push('الدفعات: الكود | الجامعة | ماسك الدفعة | محاضرات | متأخر | مشاكل | اشتراكات (آخر قراءة/المتوقع) | امتحان');
      for (const b of A('SELECT b.*, u.name uni, c.name coord FROM batches b JOIN universities u ON u.id=b.university_id LEFT JOIN users c ON c.id=b.coordinator_id WHERE b.active=1 ORDER BY u.name, b.year')) {
        const bl = ls.filter(l => l.batch_id === b.id), s = q('SELECT count FROM subs WHERE batch_id=? ORDER BY id DESC', b.id);
        out.push(`${b.code} | ${b.uni} ${b.year} | ${b.coord || '—'} | ${bl.length} | ${late.filter(l => l.batch_id === b.id).length} | ${pr.filter(p => p.batch_id === b.id).length} | ${s ? s.count : '—'}/${b.expected_subs || '—'} | ${b.exam_date || '—'}`);
      }
    }
    if (parts.doctors) {
      out.push('[الدكاترة] الاسم | المواد | محاضرات | اتسلمت | الالتزام بالمواعيد | التقييم | طاقته في اليوم | متأخر دلوقتي');
      for (const d of A("SELECT u.id, u.name FROM users u WHERE u.role='doctor' AND u.active=1")) {
        const s = L.doctorStats(d.id, w); if (!s.assigned) { out.push(`${d.name} | — | ما اتبعتلوش حاجة في الفترة`); continue; }
        const subs = A("SELECT s.name FROM doctor_subjects ds JOIN subjects s ON s.id=ds.subject_id WHERE ds.doctor_id=? AND ds.status='approved'", d.id).map(r => r.name).join('، ');
        out.push(`${d.name} | ${subs || '—'} | ${s.assigned} | ${s.delivered} | ${Math.round(s.compliance * 100)}% | ${s.score ? s.score.total : '—'} | ${s.capacity} | ${s.lateNow}`);
      }
    }
    if (parts.staff) {
      out.push('[الموظفين]');
      for (const u of A("SELECT id, name FROM users WHERE role='supervisor' AND active=1")) { const s = L.supervisorStats(u.id, w); out.push(`مشرف ${u.name}: ${s.batches} دفعة · متأخر عنده دلوقتي ${s.lateNow} · مشاكل مفتوحة ${s.openProblems} · تأخير مشترك ${s.bothLate} · التقييم ${s.score.total}`); }
      for (const u of A("SELECT id, name FROM users WHERE role='coordinator' AND active=1")) { const s = L.coordinatorStats(u.id, w); out.push(`ماسك دفعات ${u.name}: ${s.batches} دفعة · ردود اتأخرت ${s.replyLate} · رفع اتأخر ${s.uploadLate} · مشاكل مفتوحة ${s.openProblems} · التقييم ${s.score.total}`); }
      for (const u of A("SELECT id, name FROM users WHERE role='cs' AND active=1")) { const s = L.csStats(u.id, w); out.push(`خدمة عملاء ${u.name}: ${s.handled} تذكرة · اتأخر ${s.late} · سجّل ${s.created} · التقييم ${typeof s.score === 'object' ? s.score.total : s.score}`); }
      const pen = A('SELECT u.name, p.amount, p.reason FROM penalties p JOIN users u ON u.id=p.user_id WHERE p.created_at>=? AND p.created_at<?', w.from, w.to).slice(0, 40);
      if (pen.length) out.push('العقوبات والخصومات: ' + pen.map(p => `${p.name} ${p.amount || ''} (${(p.reason || '').slice(0, 60)})`).join(' · '));
    }
  });
  return out;
}
function bankPart() {
  try {
    const B = require('./bank'), c = B.cfg(), cnt = B.all('SELECT status, COUNT(*) n FROM bank_doctors GROUP BY status'), m = Object.fromEntries(cnt.map(r => [r.status, r.n]));
    const out = [`[بنك الدكاترة] ${Object.entries(B.ST).map(([k, v]) => `${v} ${m[k] || 0}`).join(' · ')}`];
    for (const r of B.risk().slice(0, 25)) out.push(`مادة فيها خطر: ${r.subject} — ${r.reasons.join(' · ')}`);
    const top = B.all("SELECT * FROM bank_doctors WHERE status IN ('res','adm')").map(d => ({ d, s: B.final(B.reviews(d.id)) })).sort((a, b) => (b.s || 0) - (a.s || 0)).slice(0, 15);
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
  L_.push('', 'المطلوب منك يا Claude:', '1. الدنيا رايحة بيا على فين؟ أهم 5 حاجات بالأرقام.', '2. أنهي جامعات أكمّل فيها، وأنهي أوقف فيها أو أغيّر فيها حاجة (السعر، الدكاترة، الموظفين)، وليه؟', '3. أنهي دكاترة أوقف معاهم أو أقلّل شغلهم، وأنهي أزوّدهم؟', '4. أنهي موظفين أوقف معاهم أو أكافئهم؟', '5. المخاطر الجاية (امتحانات، مواد مفيهاش دكاترة كفاية، أقساط متأخرة).', '6. خطة عملية للأسبوعين الجايين.', 'اكتب بالعامية المصرية، ومباشر، وكل رأي وراه رقم من التقرير.');
  return L_.join('\n');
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
module.exports = { PARTS, buildReport, chat, dailyBrief, tick, enabled, one, all, run };
