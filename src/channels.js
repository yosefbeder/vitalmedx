'use strict';
// v2.43 «القنوات العامة»: a social-media manager for every batch's public channel.
//  • a calendar: Saudi days (founding / national day, the weekend, Riyadh time), Islamic days by the Umm al-Qura calendar, + every batch's
//    module start / exam days → what fits today (exam week: encouragement, no selling · exam day: dua only · after it: congrats, then the next module …)
//  • varied content: a fact from the module's own lectures, a quiz (Telegram poll), an original meme card, a tip, an exam countdown, a short verse/dua
//  • designed cards with the academy's logo (drawn on the server, no picture AI) only when the post needs one, never three pictures in a row
//  • every suggestion comes to the supervisor with its reason and the best time: publish now / at the best time / edit / ignore
//  • the numbers of every post (views, reactions, forwards, quiz voters vs the channel's size) → what works more, at what hour → used next time
//  • «📊 البوستات»: best and weakest posts, reuse a strong one in another channel in new words; a weekly report
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), { execFile } = require('node:child_process');
const D = require('./db');
const L = require('./logic');
const { one, all, run, setting } = D;
const bot = () => require('./bot');
const KSA = 'Asia/Riyadh';
const KINDS2 = { fact: '💡 معلومة من المديول', quiz: '❓ سؤال سريع (Quiz)', meme: '😄 ميم طبي', tip: '📚 نصيحة مذاكرة', countdown: '⏳ عد تنازلي للامتحان', line: '🤲 آية أو دعاء', greeting: '🎉 تهنئة بمناسبة', congrats: '🎓 مبروك خلصتوا الامتحان', subs: '📈 اشتراك المديول', dua: '🤲 دعاء يوم الامتحان' };
const IMG_KINDS = new Set(['meme', 'countdown', 'greeting']);

let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid(); require('./pubchan').ensure();
  const cols = all("SELECT name FROM pragma_table_info('pub_posts')").map(r => r.name);
  for (const c of ['reason TEXT', 'best_at INTEGER', 'scheduled_at INTEGER', 'poll TEXT', 'orig_text TEXT', 'views INTEGER', 'reactions INTEGER', 'forwards INTEGER', 'voters INTEGER', 'members INTEGER', 'stats_at INTEGER', 'score REAL', 'from_post INTEGER', 'hour INTEGER', 'plan_day TEXT', 'remind_at INTEGER'])
    if (!cols.includes(c.split(' ')[0])) D.cur().exec('ALTER TABLE pub_posts ADD COLUMN ' + c);
  D.cur().exec('CREATE TABLE IF NOT EXISTS pub_members(batch_id INTEGER NOT NULL, day TEXT NOT NULL, n INTEGER, PRIMARY KEY(batch_id, day))');
}
const on = () => setting('pub_v2') !== '0';

/* ---------------- 1. the calendar ---------------- */
const ksaParts = (T, o) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: KSA, ...o }).formatToParts(T).map(p => [p.type, p.value]));
const ksaDay = T => new Intl.DateTimeFormat('en-CA', { timeZone: KSA }).format(T);
const ksaHM = T => { const p = ksaParts(T, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); return `${p.hour}:${p.minute}`; };
function hijri(T) { try { const p = Object.fromEntries(new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { timeZone: KSA, day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(T).map(x => [x.type, x.value])); return { d: Number(p.day), m: Number(p.month), y: parseInt(p.year, 10) }; } catch { return { d: 0, m: 0, y: 0 }; } }
// what today is (the strongest occasion wins)
// v2.44 Egyptian occasions for Egyptian universities (Orthodox Easter by the Julian computus → Sham El-Nessim on the Monday after)
function orthodoxEaster(y) { const a = y % 4, b = y % 7, c = y % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7, mo = Math.floor((d + e + 114) / 31), da = ((d + e + 114) % 31) + 1; const g = new Date(Date.UTC(y, mo - 1, da)); g.setUTCDate(g.getUTCDate() + 13); return g; }
const EG_RE = /(مصر|القاهرة|عين شمس|المنصورة|الإسكندرية|الاسكندرية|طنطا|أسيوط|اسيوط|الزقازيق|بنها|المنيا|سوهاج|قنا|أسوان|اسوان|الأزهر|الازهر|المنوفية|كفر الشيخ|بني سويف|الفيوم|دمياط|بورسعيد|السويس|الإسماعيلية|الاسماعيلية|cairo|egypt|alexandria|mansoura|tanta|assiut|zagazig|ain shams|azhar)/i;
function countryOf(bid) { try { const u = one('SELECT u.* FROM batches b JOIN universities u ON u.id=b.university_id WHERE b.id=?', bid); if (!u) return 'SA'; if (u.country) return u.country; return EG_RE.test(u.name || '') ? 'EG' : 'SA'; } catch { return 'SA'; } }
function egOccasion(T) { const day = ksaDay(T), md = day.slice(5), y = Number(day.slice(0, 4)), sh = orthodoxEaster(y); sh.setUTCDate(sh.getUTCDate() + 1);
  if (md === '01-07') return { key: 'eg_christmas', name: 'عيد الميلاد المجيد', greeting: true };
  if (day === sh.toISOString().slice(0, 10)) return { key: 'eg_sham', name: 'شم النسيم', greeting: true };
  if (md === '04-25') return { key: 'eg_sinai', name: 'عيد تحرير سيناء', greeting: true };
  if (md === '10-06') return { key: 'eg_oct6', name: 'ذكرى نصر أكتوبر', greeting: true };
  return null; }
function occasion(T = Date.now(), country = 'SA') {
  const md = ksaDay(T).slice(5), h = hijri(T), wd = ksaParts(T, { weekday: 'short' }).weekday;
  if (country === 'EG') { const e = egOccasion(T); if (e) return e; }
  if (country === 'EG' && (md === '02-22' || md === '09-23')) { /* Saudi days are not for Egyptian students */ } else {
  if (md === '02-22') return { key: 'founding', name: 'يوم التأسيس السعودي', greeting: true };
  if (md === '09-23') return { key: 'national', name: 'اليوم الوطني السعودي', greeting: true };
  }
  if (h.m === 10 && h.d <= 3) return { key: 'fitr', name: 'عيد الفطر', greeting: true };
  if (h.m === 12 && h.d === 9) return { key: 'arafah', name: 'يوم عرفة', greeting: true, dua: true };
  if (h.m === 12 && h.d >= 10 && h.d <= 13) return { key: 'adha', name: 'عيد الأضحى', greeting: true };
  if (h.m === 1 && h.d === 1) return { key: 'hijri', name: 'رأس السنة الهجرية', greeting: true };
  if (h.m === 9) return { key: 'ramadan', name: h.d === 1 ? 'أول يوم رمضان' : h.d >= 21 ? 'العشر الأواخر من رمضان' : 'رمضان', greeting: h.d === 1, ramadan: true };
  if (wd === 'Fri') return { key: 'friday', name: 'الجمعة', soft: true };
  return null;
}
// where the batch is: module start / exam week / exam day / just after the exam
function phase(bid, T = Date.now()) {
  const today = ksaDay(T), dd = (a, b) => Math.round((Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / 864e5);
  let ex = null; try { ex = one("SELECT e.date, e.title, m.name module FROM module_exams e JOIN modules m ON m.id=e.module_id WHERE m.batch_id=? AND e.date>=? ORDER BY e.date LIMIT 1", bid, ksaDay(T - 3 * 864e5)); } catch { /* */ }
  let mod = null; try { mod = one("SELECT id, name, start_date, end_date FROM modules WHERE batch_id=? AND status='open' ORDER BY COALESCE(start_date,'9999') DESC LIMIT 1", bid); } catch { /* */ }
  if (ex) { const d = dd(ex.date, today); if (d === 0) return { phase: 'exam_day', exam: ex, days: 0, module: mod }; if (d > 0 && d <= 7) return { phase: 'exam_week', exam: ex, days: d, module: mod }; if (d < 0 && d >= -1) return { phase: 'after_exam', exam: ex, days: d, module: mod }; if (d < -1 && d >= -3) return { phase: 'next_module', exam: ex, days: d, module: mod }; }
  if (mod && mod.start_date) { const d = dd(today, mod.start_date); if (d >= 0 && d <= 7) return { phase: 'start', module: mod, days: d, exam: ex }; }
  return { phase: 'mid', module: mod, exam: ex, days: null };
}
const noExamDate = bid => { try { return !!one("SELECT 1 FROM modules m WHERE m.batch_id=? AND m.status='open' AND NOT EXISTS (SELECT 1 FROM module_exams e WHERE e.module_id=m.id)", bid); } catch { return false; } };

/* ---------------- 2. what to post today, and why ---------------- */
function learned(bid) { // average score per kind and per Riyadh hour (posts with numbers, last 60 days, this channel first)
  const rows = all('SELECT kind, hour, score FROM pub_posts WHERE batch_id=? AND score IS NOT NULL AND posted_at>?', bid, Date.now() - 60 * 864e5);
  const byK = {}, byH = {}, avg = rows.length ? rows.reduce((a, r) => a + r.score, 0) / rows.length : 0;
  for (const r of rows) { (byK[r.kind] ||= []).push(r.score); if (r.hour != null) (byH[r.hour] ||= []).push(r.score); }
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
  const kind = Object.fromEntries(Object.entries(byK).filter(([, a]) => a.length >= 2).map(([k, a]) => [k, avg ? Math.max(0.5, Math.min(2, mean(a) / avg)) : 1]));
  const hours = Object.entries(byH).filter(([, a]) => a.length >= 2).sort((a, b) => mean(b[1]) - mean(a[1]));
  return { kind, bestHour: hours.length && rows.length >= 6 ? Number(hours[0][0]) : null, n: rows.length };
}
function plan(bid, T = Date.now()) {
  const oc = occasion(T, countryOf(bid)), ph = phase(bid, T), wd = ksaParts(T, { weekday: 'short' }).weekday, lr = learned(bid);
  const last = all("SELECT kind, image_path FROM pub_posts WHERE batch_id=? AND status IN ('posted','pending','scheduled') ORDER BY id DESC LIMIT 3", bid);
  let cands, reason;
  if (oc && oc.greeting) { cands = { greeting: 1 }; reason = `النهارده ${oc.name}: تهنئة بس، من غير بيع`; }
  else if (ph.phase === 'exam_day') { cands = { dua: 1 }; reason = `النهارده امتحان «${ph.exam.module}»: دعاء وبالتوفيق بس`; }
  else if (ph.phase === 'exam_week') { cands = { tip: 1.2, quiz: 1.3, fact: 1, countdown: ph.days <= 3 ? 1.4 : 0.8, meme: 0.7, line: 0.6 }; reason = `امتحان «${ph.exam.module}» بعد ${ph.days} ${ph.days === 1 ? 'يوم' : 'أيام'}: تحفيز ومراجعة، من غير بيع`; }
  else if (ph.phase === 'after_exam') { cands = { congrats: 1 }; reason = `امتحان «${ph.exam.module}» خلص: مبروك للطلبة`; }
  else if (ph.phase === 'next_module') { cands = { subs: 1 }; reason = 'بعد الامتحان بيومين: وقت اشتراك المديول الجديد'; }
  else if (ph.phase === 'start') { cands = { subs: ph.days <= 2 ? 2 : 0.8, fact: 1, quiz: 1, meme: 0.8, tip: 0.6 }; reason = `بداية المديول${ph.module ? ` «${ph.module.name}»` : ''}: وقت الاشتراك والتعريف بالمحتوى`; }
  else { cands = { fact: 1.2, quiz: 1.2, meme: 0.9, tip: 0.8, line: oc && (oc.soft || oc.ramadan) ? 1.4 : 0.5, ...(wd === 'Sun' || wd === 'Wed' ? { subs: 1 } : {}) }; reason = oc && oc.ramadan ? `${oc.name}: محتوى هادي وآية أو دعاء أكتر` : oc && oc.soft ? 'يوم الجمعة: آية أو دعاء مناسب' : wd === 'Sun' || wd === 'Wed' ? 'يوم من أيام الاشتراك في الأسبوع، ومفيش امتحان قريب' : 'يوم عادي: محتوى مفيد ومتنوع يشد الطلبة'; }
  // variety: not the same kind as the last one, never three pictures in a row; what worked better here weighs more
  const lastKind = last[0] && last[0].kind, imgs = last.slice(0, 2).filter(p => p.image_path).length;
  const w = Object.entries(cands).map(([k, v]) => [k, v * (lr.kind[k] || 1) * (k === lastKind && Object.keys(cands).length > 1 ? 0.15 : 1) * (IMG_KINDS.has(k) && imgs >= 2 ? 0.05 : 1)]).filter(([, v]) => v > 0);
  let r = Math.random() * w.reduce((a, [, v]) => a + v, 0), kind = w[0][0]; for (const [k, v] of w) { r -= v; if (r <= 0) { kind = k; break; } }
  const image = IMG_KINDS.has(kind) || (kind === 'fact' && imgs === 0 && Math.random() < 0.5);
  // the best time (Riyadh): what worked here, else the usual evening; Ramadan after iftar; exam day early
  const hh = ph.phase === 'exam_day' ? 7 : oc && oc.ramadan ? 21 : lr.bestHour != null ? lr.bestHour : 20, mm = ph.phase === 'exam_day' ? 30 : oc && oc.ramadan ? 30 : 0;
  let best = Date.parse(`${ksaDay(T)}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+03:00`); if (best < T + 20 * 60e3) best = T + 30 * 60e3;
  return { kind, image, reason: lr.bestHour != null && hh === lr.bestHour ? `${reason} · الساعة ${hh} هي أكتر وقت بيتفاعل فيه الطلبة هنا` : reason, best_at: best, phase: ph, occasion: oc };
}

/* ---------------- 3. writing it (a person's style, never a robot's) ---------------- */
const STYLE = `اكتب بأسلوب إنسان محترف بيدير قناة طلبة طب سعوديين: عربي مبسط محترم قريب من الطلبة (لهجة بيضاء)، مش فصحى جامدة ولا عامية مصرية.
قصير ومباشر: من سطرين لـ 4 أسطر. إيموجي واحد أو اتنين بالكتير. ممنوع: «في عالم…»، «لا تفوّت الفرصة!»، الشرط الطويلة (—)، النقط الكتير، المبالغة والوعود، الهاشتاجات، أي اسم جامعة أو دكتور أو أرقام تليفون. نوّع في الصياغة ومتكررش نفس البداية.`;
function examples(bid) { // the supervisor's edits (his voice) + the best posts here
  const ed = all("SELECT orig_text, text FROM pub_posts WHERE batch_id IN (SELECT id FROM batches) AND orig_text IS NOT NULL AND orig_text<>text AND status='posted' ORDER BY id DESC LIMIT 4");
  const top = all("SELECT text FROM pub_posts WHERE batch_id=? AND score IS NOT NULL ORDER BY score DESC LIMIT 2", bid);
  return [ed.length ? `أمثلة لتعديلات المشرف (اكتب زي النسخة بعد التعديل):\n${ed.map(x => `قبل: ${x.orig_text.slice(0, 220)}\nبعد: ${x.text.slice(0, 220)}`).join('\n---\n')}` : '', top.length ? `بوستات نجحت هنا:\n${top.map(x => '• ' + x.text.slice(0, 220)).join('\n')}` : ''].filter(Boolean).join('\n\n');
}
function moduleExcerpt(bid, mod) { // a page from this module's own lectures (so the fact is from what they study, and correct)
  try { const X = require('./docindex'); X.ensure();
    const refs = all(`SELECT ref FROM doc_index WHERE status='done' AND kind='current' AND batch_id=? ${mod ? 'AND module_id=?' : ''} ORDER BY RANDOM() LIMIT 8`, ...(mod ? [bid, mod.id] : [bid]));
    for (const r of refs) { const p = one('SELECT text FROM doc_pages WHERE ref=? AND words>=40 ORDER BY RANDOM() LIMIT 1', r.ref); if (p) return p.text.slice(0, 1500); } } catch { /* index not ready */ }
  return null;
}
const parseJ = t => { try { return JSON.parse(/\{[\s\S]*\}/.exec(t || '')[0]); } catch { return null; } };
async function write(bid, kind, pl, extra = {}) {
  const CL = require('./claude'); if (!CL.enabled()) throw Object.assign(new Error('مفتاح الذكاء الاصطناعي مش متظبط'), { status: 400 }); if (CL.kindBlocked && CL.kindBlocked('pubchan')) throw Object.assign(new Error('حد بوستات القنوات للشهر ده خلص'), { status: 400 });
  const b = one('SELECT b.*, u.name uni FROM batches b JOIN universities u ON u.id=b.university_id WHERE b.id=?', bid), brand = setting('brand') || 'الأكاديمية', ph = pl.phase || phase(bid), oc = pl.occasion;
  const src = kind === 'fact' || kind === 'quiz' ? moduleExcerpt(bid, ph.module) : null;
  const what = { fact: 'معلومة طبية واحدة شيقة بصيغة «تعرف إن…؟» من الكلام اللي تحت (من محاضرات المديول)، صح علميًا، من غير شرح طويل. JSON: {"text":"...","card":"المعلومة في سطر قصير للكارت"}',
    quiz: 'سؤال MCQ واحد سهل-متوسط من الكلام اللي تحت، بـ 4 اختيارات وإجابة واحدة صح وشرح قصير. JSON: {"text":"سطر تمهيد قصير","q":"السؤال (أقل من 250 حرف)","options":["..","..","..",".."],"correct":0,"explain":"شرح أقل من 180 حرف"}',
    meme: 'ميم طبي أصلي (مش ميم مشهور من النت) عن حاجة يعيشها طالب الطب أو عن المديول، خفيف ومحترم. JSON: {"text":"كابشن قصير","top":"سطر فوق","bottom":"سطر تحت","emoji":"إيموجي واحد"}',
    tip: 'نصيحة مذاكرة عملية واحدة مناسبة للمرحلة. JSON: {"text":"..."}',
    countdown: `عد تنازلي لامتحان «${ph.exam ? ph.exam.module : ''}» بعد ${ph.days} أيام، تحفيز هادي. JSON: {"text":"...","card":"جملة قصيرة للكارت"}`,
    line: 'آية قرآنية قصيرة مشهورة بنصها الصحيح مع اسم السورة ورقم الآية، أو دعاء مأثور قصير للمذاكرة. سطر واحد أو اتنين. ممنوع أحاديث إلا الصحيحة المشهورة جدًا. JSON: {"text":"..."}',
    greeting: `تهنئة بمناسبة ${oc ? oc.name : ''}، سطرين، من غير أي بيع. JSON: {"text":"...","card":"التهنئة في سطر للكارت"}`,
    congrats: 'مبروك للطلبة إنهم خلصوا الامتحان، سطرين، من غير بيع. JSON: {"text":"..."}',
    subs: `بوست اشتراك في المديول${ph.module ? ` «${ph.module.name}»` : ' الجديد'}: قيمة اللي بياخدوه (شرح، ملفات، أسئلة، متابعة) من غير أسعار ولا مبالغة. JSON: {"text":"..."}`,
    dua: 'دعاء قصير للطلبة يوم الامتحان وبالتوفيق، سطرين. JSON: {"text":"..."}' }[kind] || 'بوست مناسب. JSON: {"text":"..."}';
  const msg = `${STYLE}\n\nالقناة: قناة دفعة طلبة طب (سنة ${b.year || '—'})${ph.module ? `، المديول الحالي «${ph.module.name}»` : ''}. التوقيع لو احتجت: ${brand}.\nالمطلوب: ${what}\n${extra.from ? `أعد صياغة البوست ده بنفس الفكرة بكلام جديد تمامًا ومناسب للقناة دي:\n«${extra.from}»\n` : ''}${src ? `\nمن محاضرات المديول:\n${src}\n` : ''}\n${examples(bid)}\n\nرجّع JSON بس.`;
  const t = await CL.ask('إنت مسؤول محتوى قنوات تليجرام لطلبة طب. رجّع JSON صالح بس.', [{ role: 'user', content: msg }], 1200, { kind: 'pubchan', what: 'بوست القناة العامة' });
  const j = parseJ(t); if (!j || !j.text) throw Object.assign(new Error('مقدرتش أكتب البوست دلوقتي، جرّب تاني'), { status: 502 });
  j.text = require('./fullreport').noPhones(String(j.text)).replace(/—/g, '،').trim().slice(0, 3000);
  if (kind === 'quiz' && !(Array.isArray(j.options) && j.options.length >= 2 && j.q)) throw Object.assign(new Error('السؤال طلع ناقص، جرّب تاني'), { status: 502 });
  return j;
}

/* ---------------- 4. the card (a designed picture with the logo) ---------------- */
const THEME = { navy: ['#1a3363', '#2c5aa0'], green: ['#134a3a', '#1f7a5c'], sky: ['#1f6fbf', '#3d8fe0'], grape: ['#3d2c86', '#5b45c4'], rose: ['#7a1f3d', '#b03a62'] };
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function cardHtml(kind, j, ctx) {
  const [c1, c2] = THEME[setting('theme')] || THEME.navy, logo = (() => { try { return require('./autocoord').brandOf().logo; } catch { return null; } })(), brand = esc(setting('file_brand') || setting('brand') || '');
  const big = kind === 'countdown' ? `<div class="num">${esc(ctx.days)}</div><div class="unit">${ctx.days === 1 ? 'يوم' : 'أيام'} على امتحان ${esc(ctx.module || '')}</div><div class="line">${esc(j.card || '')}</div>`
    : kind === 'meme' ? `<div class="top">${esc(j.top || '')}</div><div class="emo">${esc(j.emoji || '😅')}</div><div class="bottom">${esc(j.bottom || '')}</div>`
      : kind === 'greeting' ? `<div class="emo">✨</div><div class="title">${esc(ctx.occasion || '')}</div><div class="line">${esc(j.card || j.text)}</div>`
        : `<div class="kicker">تعرف إن…؟</div><div class="line">${esc(j.card || j.text)}</div>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box}html{width:1080px;height:1080px;overflow:hidden}body{margin:0;width:1080px;height:1080px;direction:rtl;font-family:'Noto Kufi Arabic','Noto Sans Arabic','Cairo',sans-serif;color:#fff;background:linear-gradient(140deg,${c1},${c2});display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:90px;position:relative;overflow:hidden}
body:before{content:'';position:absolute;width:760px;height:760px;border-radius:50%;background:rgba(255,255,255,.06);top:-260px;left:-220px}body:after{content:'';position:absolute;width:520px;height:520px;border-radius:50%;background:rgba(255,255,255,.05);bottom:-200px;right:-160px}
.logo{position:absolute;top:56px;right:56px;background:#fff;border-radius:28px;padding:16px 22px;display:flex;align-items:center;gap:14px;color:${c1};font-weight:700;font-size:30px;box-shadow:0 10px 30px rgba(0,0,0,.18)}.logo img{height:64px;max-width:200px;object-fit:contain}
.kicker{font-size:44px;opacity:.85;margin-bottom:28px}.line{font-size:58px;line-height:1.6;font-weight:700;max-width:900px}.num{font-size:260px;font-weight:800;line-height:1}.unit{font-size:52px;margin:10px 0 30px;opacity:.95}
.top,.bottom{font-size:62px;font-weight:800;line-height:1.5;max-width:920px}.emo{font-size:170px;margin:30px 0}.title{font-size:72px;font-weight:800;margin-bottom:24px}
.foot{position:absolute;bottom:50px;font-size:28px;opacity:.75}
</style></head><body><div class="logo">${logo ? `<img src="${logo}">` : ''}${brand && !logo ? brand : ''}</div>${big}<div class="foot">${brand}</div></body></html>`;
}
function shot(html) {
  return new Promise((ok, no) => { const bin = [process.env.CHROME_BIN, '/usr/bin/chromium-browser', '/usr/bin/chromium', '/usr/bin/google-chrome'].filter(Boolean).find(p => { try { fs.accessSync(p, fs.constants.X_OK); return true; } catch { return false; } });
    if (!bin) return no(new Error('no chromium')); const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vmcard-')), src = path.join(d, 'c.html'), out = path.join(d, 'c.png'); fs.writeFileSync(src, html);
    execFile(bin, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${path.join(d, 'p')}`, '--virtual-time-budget=3000', `--screenshot=${out}`, '--window-size=1080,1080', 'file://' + src], { timeout: 90e3 }, e => {
      let buf = null; try { buf = fs.readFileSync(out); } catch { /* */ } fs.rmSync(d, { recursive: true, force: true }); buf && buf.length > 5000 ? ok(buf) : no(e || new Error('card failed')); }); });
}
async function card(kind, j, ctx, postId) { const buf = await shot(cardHtml(kind, j, ctx)), dir = path.join(D.DATA_DIR, 'posts'); fs.mkdirSync(dir, { recursive: true }); const fp = path.join(dir, `a${D.aid()}-p${postId}-${Date.now()}.png`); fs.writeFileSync(fp, buf); return fp; }

/* ---------------- 5. a suggestion → the supervisor ---------------- */
const fmtKsa = T => `${ksaDay(T) === ksaDay(Date.now()) ? 'النهارده' : ksaDay(T)} ${ksaHM(T)} بتوقيت السعودية`;
async function suggest(bid, opts = {}) {
  ensure(); const pl = opts.plan || plan(bid), kind = opts.kind || pl.kind, j = await write(bid, kind, pl, opts);
  const r = run('INSERT INTO pub_posts(batch_id,kind,text,by_ai,created_at,created_by,reason,best_at,poll,orig_text,from_post,plan_day) VALUES(?,?,?,1,?,?,?,?,?,?,?,?)', bid, kind, j.text, Date.now(), opts.uid || null, opts.reason || pl.reason, pl.best_at, kind === 'quiz' ? JSON.stringify({ q: String(j.q).slice(0, 290), options: j.options.slice(0, 4).map(x => String(x).slice(0, 95)), correct: Math.max(0, Math.min(3, Number(j.correct) || 0)), explain: String(j.explain || '').slice(0, 190) }) : null, j.text, opts.from_post || null, ksaDay(Date.now()));
  const id = Number(r.lastInsertRowid);
  if ((opts.image ?? pl.image) && IMG_KINDS.has(kind) || (kind === 'fact' && (opts.image ?? pl.image))) { try { const fp = await card(kind, j, { days: pl.phase && pl.phase.days, module: pl.phase && pl.phase.exam && pl.phase.exam.module, occasion: pl.occasion && pl.occasion.name }, id); run("UPDATE pub_posts SET image_path=?, image_mime='image/png' WHERE id=?", fp, id); } catch (e) { console.error('card', e.message); } }
  const p = one('SELECT * FROM pub_posts WHERE id=?', id); await notify(p); return p;
}
async function notify(p) {
  const b = one('SELECT * FROM batches WHERE id=?', p.batch_id), AC = require('./autocoord'), poll = p.poll ? JSON.parse(p.poll) : null;
  const body = `📣 اقتراح للقناة العامة · دفعة ${b.code} · ${KINDS2[p.kind] || p.kind}\n\n${p.text}${poll ? `\n\n❓ ${poll.q}\n${poll.options.map((o, i) => `${i === poll.correct ? '✅' : '▫️'} ${o}`).join('\n')}` : ''}\n\n💡 السبب: ${p.reason || '—'}\n🕒 أفضل وقت: ${p.best_at ? fmtKsa(p.best_at) : '—'}`;
  const kb = { inline_keyboard: [[{ text: '✅ انشر دلوقتي', callback_data: `pp:ok:${p.id}` }, { text: '⏰ في الوقت المقترح', callback_data: `pp:at:${p.id}` }], [{ text: '✏️ عدّل من الداشبورد', url: (process.env.PUBLIC_URL || 'https://example.com').replace(/\/$/, '') + '/#channels' }], [{ text: '⏳ فكّرني بعد 3 ساعات', callback_data: `pp:pz:${p.id}` }, { text: '✖️ تجاهل', callback_data: `pp:no:${p.id}` }]] };
  for (const u of [...AC._deciders(b.id), ...AC.followers(b.id)].filter((x, i, a) => x && x.tg_id && a.findIndex(y => String(y.tg_id) === String(x.tg_id)) === i)) { /* v2.46.24 the batch follower too */ if (p.image_path && fs.existsSync(p.image_path)) await bot().sendFile('sendPhoto', 'photo', u.tg_id, fs.readFileSync(p.image_path), 'post.png', '🖼 صورة البوست المقترح', 'image/png').catch(() => null); await bot().send(u.tg_id, body.slice(0, 3900), { reply_markup: kb }).catch(() => null); }
}
// publish (now or at its time): text, picture, or a quiz poll
async function publish(u, id) {
  ensure(); const p = one('SELECT * FROM pub_posts WHERE id=?', id); if (!p) throw Object.assign(new Error('البوست مش موجود'), { status: 404 });
  if (!['pending', 'scheduled'].includes(p.status)) throw Object.assign(new Error('البوست ده اتاخد فيه قرار قبل كده'), { status: 400 });
  const b = one('SELECT * FROM batches WHERE id=?', p.batch_id); if (!b.pub_chan_id) throw Object.assign(new Error('اكتب رقم القناة العامة للدفعة الأول'), { status: 400 });
  let r = null; const poll = p.poll ? JSON.parse(p.poll) : null;
  if (poll) { if (p.text) await bot().send(b.pub_chan_id, p.text); r = await bot().call('sendPoll', { chat_id: b.pub_chan_id, question: poll.q, options: poll.options.map(t => ({ text: t })), type: 'quiz', correct_option_id: poll.correct, explanation: poll.explain || undefined, is_anonymous: true }); }
  else if (p.image_path && fs.existsSync(p.image_path)) { r = await bot().sendFile('sendPhoto', 'photo', b.pub_chan_id, fs.readFileSync(p.image_path), 'post.png', p.text.slice(0, 1024), p.image_mime || 'image/png'); if (p.text.length > 1024) await bot().send(b.pub_chan_id, p.text.slice(1024)); }
  else r = await bot().send(b.pub_chan_id, p.text);
  if (!r) throw Object.assign(new Error(`مقدرتش أنشر. اتأكد إن بوت الفريق${(() => { try { const b = require('./db').academy(require('./db').aid()).bot_username || process.env.BOT_USERNAME; return b ? ` (@${b})` : ''; } catch { return ''; } })()} أدمن في القناة العامة`), { status: 400 });
  const T = Date.now(); run("UPDATE pub_posts SET status='posted', decided_by=COALESCE(decided_by,?), decided_at=COALESCE(decided_at,?), posted_at=?, msg_id=?, hour=? WHERE id=?", u ? u.id : null, T, T, r.message_id || null, Number(ksaHM(T).slice(0, 2)), p.id);
  D.audit(u ? u.id : null, 'pub_post', { post: p.id, batch: p.batch_id }); return { ok: true };
}
function schedule(u, id, at) { ensure(); const p = one("SELECT * FROM pub_posts WHERE id=? AND status='pending'", id); if (!p) throw Object.assign(new Error('البوست مش مستني قرار'), { status: 400 }); const when = Number(at) || p.best_at || Date.now() + 3600e3;
  run("UPDATE pub_posts SET status='scheduled', scheduled_at=?, decided_by=?, decided_at=? WHERE id=?", Math.max(when, Date.now() + 60e3), u.id, Date.now(), id); return { ok: true, at: when, label: fmtKsa(when) }; }

/* ---------------- 6. the numbers + learning ---------------- */
async function statsTick() {
  const TU = require('./tguser'); let up = false; try { up = await TU.ready(); } catch { up = false; } if (!up) return 0; let n = 0;
  for (const b of all("SELECT id, pub_chan_id FROM batches WHERE active=1 AND pub_chan_id IS NOT NULL AND pub_chan_id<>''")) {
    const ps = all("SELECT id, msg_id FROM pub_posts WHERE batch_id=? AND status='posted' AND msg_id IS NOT NULL AND posted_at>? AND (stats_at IS NULL OR stats_at<?)", b.id, Date.now() - 10 * 864e5, Date.now() - 3 * 3600e3);
    if (!ps.length) continue; let r; try { r = await TU.stats(b.pub_chan_id, ps.map(p => p.msg_id)); } catch { continue; }
    if (r.members) run('INSERT INTO pub_members(batch_id,day,n) VALUES(?,?,?) ON CONFLICT(batch_id,day) DO UPDATE SET n=excluded.n', b.id, ksaDay(Date.now()), r.members);
    for (const s of r.posts || []) { const p = ps.find(x => x.msg_id === s.id); if (!p) continue; const m = Math.max(1, r.members || 1), score = (s.views + 3 * s.reactions + 5 * s.forwards + 2 * (s.voters || 0)) / m;
      run('UPDATE pub_posts SET views=?, reactions=?, forwards=?, voters=?, members=?, stats_at=?, score=? WHERE id=?', s.views, s.reactions, s.forwards, s.voters, r.members || null, Date.now(), Math.round(score * 1000) / 1000, p.id); n++; }
  }
  return n;
}
// best and weakest (posts older than 48 hours, by engagement for the size of the channel)
function ranking(bids, o = {}) {
  ensure(); const w = [`p.batch_id IN (${(bids.length ? bids : [0]).map(Number).join(',')})`, "p.status='posted'", 'p.score IS NOT NULL', 'p.posted_at<?'], args = [Date.now() - 48 * 3600e3];
  if (o.kind) { w.push('p.kind=?'); args.push(o.kind); } if (o.batch) { w.push('p.batch_id=?'); args.push(Number(o.batch)); } if (o.days) { w.push('p.posted_at>?'); args.push(Date.now() - Number(o.days) * 864e5); }
  const rows = all(`SELECT p.id, p.batch_id, p.kind, p.text, p.views, p.reactions, p.forwards, p.voters, p.members, p.score, p.posted_at, p.hour, p.image_path IS NOT NULL img, b.code FROM pub_posts p JOIN batches b ON b.id=p.batch_id WHERE ${w.join(' AND ')} ORDER BY p.score DESC`, ...args);
  const n = Math.min(10, Math.ceil(rows.length / 2)); return { top: rows.slice(0, n), weak: rows.length > 3 ? rows.slice(-n).reverse() : [], total: rows.length };
}
async function reuse(u, id, toBid) { ensure(); const p = one('SELECT * FROM pub_posts WHERE id=?', id); if (!p) throw Object.assign(new Error('البوست مش موجود'), { status: 404 });
  const pl = plan(toBid); return suggest(toBid, { kind: p.kind === 'quiz' ? 'quiz' : p.kind, from: p.text, from_post: p.id, uid: u ? u.id : null, reason: `بوست نجح في قناة تانية (تفاعل ${Math.round((p.score || 0) * 100)}%) بصياغة جديدة`, plan: { ...pl, kind: p.kind } }); }
function weeklyText(bids) {
  const r = ranking(bids, { days: 7 }), L2 = learned(bids[0] || 0); if (!r.total) return null; const line = p => `• ${KINDS2[p.kind] || p.kind} · ${p.code} · 👁 ${p.views || 0} · ❤️ ${p.reactions || 0} · ↗️ ${p.forwards || 0}${p.voters != null ? ` · 🗳 ${p.voters}` : ''}\n  «${String(p.text).slice(0, 70)}…»`;
  const mem = bids.map(bid => { const a = one('SELECT n FROM pub_members WHERE batch_id=? ORDER BY day DESC LIMIT 1', bid), z = one('SELECT n FROM pub_members WHERE batch_id=? AND day<=? ORDER BY day DESC LIMIT 1', bid, ksaDay(Date.now() - 7 * 864e5)); const c = one('SELECT code FROM batches WHERE id=?', bid); return a && z ? `${c.code}: ${a.n} (${a.n - z.n >= 0 ? '+' : ''}${a.n - z.n})` : null; }).filter(Boolean);
  return `📊 القنوات العامة · الأسبوع ده\n\n🏆 الأحسن:\n${r.top.slice(0, 3).map(line).join('\n')}\n\n📉 الأضعف:\n${r.weak.slice(0, 3).map(line).join('\n') || '—'}${L2.bestHour != null ? `\n\n🕒 أحسن وقت للنشر: الساعة ${L2.bestHour} بتوقيت السعودية` : ''}${mem.length ? `\n👥 المشتركين: ${mem.join(' · ')}` : ''}`;
}

/* ---------------- 7. every minute ---------------- */
let lastStats = 0;
async function tick() {
  ensure(); if (!on()) return;
  for (const p of all("SELECT id FROM pub_posts WHERE status='scheduled' AND scheduled_at<=?", Date.now())) { try { await publish(null, p.id); } catch (e) { console.error('pub scheduled', e.message); run("UPDATE pub_posts SET status='pending', note=? WHERE id=?", String(e.message).slice(0, 200), p.id); } }
  for (const p of all("SELECT * FROM pub_posts WHERE status='pending' AND remind_at IS NOT NULL AND remind_at<=?", Date.now())) { run('UPDATE pub_posts SET remind_at=NULL WHERE id=?', p.id); await notify(p).catch(() => null); } // v2.44 «فكّرني بعد 3 ساعات»
  if (Date.now() - lastStats > 3600e3) { lastStats = Date.now(); statsTick().catch(e => console.error('pub stats', e.message)); }
  const CL = require('./claude'); if (!CL.enabled() || setting('pub_auto') === '0') return;
  if (ksaHM(Date.now()) < (setting('pub_plan_time') || '09:00')) return; const day = ksaDay(Date.now());
  for (const b of all("SELECT * FROM batches WHERE active=1 AND pub_chan_id IS NOT NULL AND pub_chan_id<>''")) {
    const key = `pub2:${b.id}:${day}`; if (one('SELECT 1 FROM alert_log WHERE key=?', key)) continue; run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', key, Date.now());
    try { await suggest(b.id); } catch (e) { console.error('pub suggest', e.message); }
    if (noExamDate(b.id) && !one('SELECT 1 FROM alert_log WHERE key=?', `pubex:${b.id}:${L.weekStr ? L.weekStr() : day}`)) { run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', `pubex:${b.id}:${L.weekStr ? L.weekStr() : day}`, Date.now());
      const c = b.coordinator_id && one('SELECT tg_id FROM users WHERE id=? AND active=1', b.coordinator_id); if (c && c.tg_id) await bot().send(c.tg_id, `📅 دفعة ${b.code}: فيه مديول مفتوح من غير ميعاد امتحان. اكتبه من الداشبورد ← الجامعات ← الدفعة ← المديولات، عشان منشورات القناة تمشي على المواعيد (من غير بيع في أسبوع الامتحان).`).catch(() => null); }
  }
  const wd = ksaParts(Date.now(), { weekday: 'short' }).weekday; if (wd === 'Fri' && ksaHM(Date.now()) >= '14:00' && !one('SELECT 1 FROM alert_log WHERE key=?', `pubwk:${day}`)) { run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', `pubwk:${day}`, Date.now());
    const allB = all("SELECT id FROM batches WHERE active=1 AND pub_chan_id IS NOT NULL AND pub_chan_id<>''").map(x => x.id), t = weeklyText(allB); if (t) await bot().sendAdmin(t).catch(() => null);
    for (const s of all("SELECT DISTINCT supervisor_id id FROM batches WHERE active=1 AND supervisor_id IS NOT NULL")) { const mine = all("SELECT id FROM batches WHERE supervisor_id=? AND active=1 AND pub_chan_id IS NOT NULL AND pub_chan_id<>''", s.id).map(x => x.id), u = one('SELECT tg_id FROM users WHERE id=? AND active=1', s.id), t2 = mine.length && weeklyText(mine); if (u && u.tg_id && t2) await bot().send(u.tg_id, t2).catch(() => null); } }
}
function postpone(id, h = 3) { ensure(); run("UPDATE pub_posts SET remind_at=? WHERE id=? AND status='pending'", Date.now() + h * 3600e3, id); }
module.exports = { postpone, countryOf, egOccasion, orthodoxEaster, KINDS2, ensure, occasion, phase, plan, suggest, publish, schedule, statsTick, ranking, reuse, weeklyText, tick, cardHtml, shot, hijri, ksaDay };
