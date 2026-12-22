'use strict';
// v2.39 «فحص النظام»: one place that collects every error (AI, Nerdio, Telegram, guides…) and a daily check that fixes what it can by itself.
//  log(kind, msg)  → health_log (kept 60 days), goes into the daily brief and the weekly report
//  check({fix})    → looks at everything that can get stuck, fixes the safe ones, returns { fixed, problems, ok }
//  tick()          → once a day at «health_time» (default 09:00) + an admin message only when something needs a person
const D = require('./db');
const L = require('./logic');
const { one, all, run, setting } = D;
const H = 3600e3;

let ready = 0;
function ensure() { if (ready === D.aid()) return; ready = D.aid(); D.cur().exec('CREATE TABLE IF NOT EXISTS health_log(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL, msg TEXT NOT NULL); CREATE INDEX IF NOT EXISTS health_log_at ON health_log(at);'); }
const KINDS = { ai: 'الذكاء الاصطناعي', guide: 'دليل المحاضرة', nerdio: 'نيرديو', tg: 'تليجرام', upload: 'الرفع', check: 'الفحص اليومي', other: 'تاني' };
function log(kind, msg) {
  try { ensure(); const m = String(msg || '').slice(0, 400), last = one('SELECT msg, at FROM health_log WHERE kind=? ORDER BY id DESC LIMIT 1', kind);
    if (last && last.msg === m && Date.now() - last.at < 10 * 60e3) return; // the same error again and again: once per 10 minutes
    run('INSERT INTO health_log(at,kind,msg) VALUES(?,?,?)', Date.now(), kind in KINDS ? kind : 'other', m); } catch { /* no academy context: console only */ console.error('health', kind, msg); }
}
function recent(from, to) { ensure(); return all('SELECT * FROM health_log WHERE at>=? AND at<? ORDER BY id DESC LIMIT 300', from, to || Date.now() + 1); }
// grouped for reports: «نيرديو: 3 مرات — آخرها: …»
function summary(from, to) {
  const rows = recent(from, to), by = {}; for (const r of rows) (by[r.kind] ||= []).push(r);
  return Object.entries(by).map(([k, xs]) => `${KINDS[k] || k}: ${xs.length} مرة — آخرها ${L.dayStr(xs[0].at)}: ${xs[0].msg.slice(0, 160)}`);
}

async function check({ fix = true } = {}) {
  ensure(); const T = Date.now(), fixed = [], problems = [], ok = [];
  const safe = async (name, fn) => { try { await fn(); } catch (e) { problems.push(`⚠️ فحص «${name}» نفسه وقع: ${e.message}`); } };
  // 1. AI key
  await safe('المفتاح', async () => { const CL = require('./claude'); if (!CL.enabled()) return ok.push('مفيش مفتاح متظبط (الشغل الآلي مقفول)');
    if (CL.blocked()) { const b = CL.blockedInfo() || {}; problems.push(`⛔ الشغل الآلي واقف: ${b.kind === 'budget' ? 'وصلنا الحد الشهري' : b.kind === 'key' ? 'المفتاح اترفض' : 'الرصيد خلص'} — اشحن أو غيّر الحد من الإعدادات`); }
    else ok.push('المفتاح شغال'); });
  // 2. things waiting for the key
  await safe('المستني', async () => { const w = require('./autocoord').waiting(), n = w.reduce((a, x) => a + x.n, 0); if (n) problems.push(`⏸ ${n} حاجة مستنية (${w.map(x => `${x.n} ${x.kind}`).join('، ')})`); });
  // 3. guides stuck «working» (the server restarted in the middle) → mark error, the lecture file goes back in the queue
  await safe('الأدلة', async () => { const G = require('./guide'); G.ensure();
    for (const g of all("SELECT * FROM guides WHERE status='working' AND created_at<?", T - 2 * H)) {
      if (fix) { run("UPDATE guides SET status='error', error='اتقطع في النص (اتعاد)' WHERE id=?", g.id); if (g.lfile_id) { const f = one('SELECT * FROM lfiles WHERE id=?', g.lfile_id); if (f && !f.guide_id) { require('./autocoord').aiHold('guide', f.id); } } fixed.push(`📘 دليل «${g.title}» كان واقف في النص، اتحط في الطابور يتعمل تاني`); }
      else problems.push(`📘 دليل «${g.title}» واقف في النص`); }
    const fx = all("SELECT f.*, l.name FROM guide_fixes f JOIN lectures l ON l.id=f.lecture_id WHERE f.status='open' AND f.at<?", T - 24 * H);
    if (fx.length) problems.push(`🧾 ${fx.length} غلطة في أدلة المحاضرات مستنية تصليح من أكتر من يوم (${fx.slice(0, 3).map(x => `«${x.name}»`).join('، ')}) — المحاضرات دي مش هتتنشر لحد ما تتقفل`); });
  // 4. Nerdio: failed uploads → try again (up to 5 times), modules not linked
  await safe('نيرديو', async () => { const N = require('./nerdio'); N.ensure && N.ensure();
    const bad = all("SELECT j.*, l.name FROM nerdio_jobs j JOIN lectures l ON l.id=j.lecture_id WHERE j.status='error'");
    for (const j of bad) { if (fix && j.tries < 5 && !/مش مربوط|مالهاش مادة|مش متسجلة على موديول/.test(j.error || '')) { run("UPDATE nerdio_jobs SET status='pending', error=NULL WHERE id=?", j.id); fixed.push(`⬆️ «${j.name}» اترجّعت لطابور الرفع على نيرديو`); } else problems.push(`⬆️ «${j.name}» مارفعتش على نيرديو: ${j.error || '—'}`); }
    if (!bad.length) ok.push('الرفع على نيرديو مفيهوش أخطاء'); });
  // 5. approved lectures of auto batches never posted to their private channel
  if (D.setting('priv_chan_on') === '1') await safe('القنوات', async () => { const AC = require('./autocoord'); // v2.46.15 the Telegram channels are off (Nerdio only)
    const ls = all(`SELECT l.* FROM lectures l JOIN batches b ON b.id=l.batch_id WHERE b.auto=1 AND COALESCE(l.up_chan,0)=0 AND l.video_file IS NOT NULL AND l.video_ok_at IS NOT NULL AND l.video_ok_at<? AND (l.no_q=1 OR l.q_ok_at IS NOT NULL) AND l.video_ok_at>?`, T - 3 * H, T - 30 * 24 * H);
    for (const l of ls.slice(0, 15)) { if (!AC.privChan(l)) { problems.push(`📢 «${l.name}» معتمدة ومفيش قناة خاصة للموديول/الدفعة تتنشر فيها`); continue; } if (fix) { const r = await AC.tryUpload(l).catch(() => false); (r ? fixed : problems).push(r ? `📢 «${l.name}» اتنشرت في القناة (كانت واقفة)` : `📢 «${l.name}» مش راضية تتنشر في القناة`); } } });
  // 6. storage
  await safe('المساحة', async () => { const fs = require('node:fs'); if (!fs.statfsSync) return; const s = fs.statfsSync(D.DATA_DIR), used = 1 - s.bavail / s.blocks;
    if (fix) { const n = require('./guide').cleanup(); if (n) fixed.push(`🧹 اتمسح صور سلايدات ${n} دليل قديم (الملفات نفسها فاضلة)`); }
    if (used > 0.85) problems.push(`💾 مساحة السيرفر ${Math.round(used * 100)}% مليانة`); else ok.push(`المساحة ${Math.round(used * 100)}%`); });
  // v2.44 the full checkup: every part of the platform, organized by section
  await full(T, fix, safe, ok, problems, fixed);
  // 7. errors of the last day
  const errs = summary(T - 24 * H, T); if (errs.length) problems.push(...errs.map(x => '🐞 ' + x));
  const res = { at: T, fixed, problems, ok, groups: group({ fixed, problems, ok }) }; run("INSERT INTO settings(key,value) VALUES('health_last',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(res));
  if (fixed.length) log('check', `اتصلّح لوحده: ${fixed.length}`);
  return res;
}
// v2.44 more checks: the bots, Nerdio, the comparison, files and jobs that stopped, doctors, backups, channels, modules, prices, students, logins, the database
async function full(T, fix, safe, ok, problems, fixed) {
  const n = (sql, ...a) => { try { return (one(sql, ...a) || {}).n || 0; } catch { return 0; } };
  const tgOk = async token => { if (!token) return null; try { const r = await fetch(`${process.env.TG_API || 'https://api.telegram.org'}/bot${token}/getMe`, { signal: AbortSignal.timeout(15e3) }); const j = await r.json(); return !!j.ok; } catch { return false; } };
  await safe('البوتات', async () => {
    let team = null; try { team = require('./bot').tokenFor ? require('./bot').tokenFor(D.aid()) : null; } catch { /* */ } const a = await tgOk(team); if (a === false) problems.push('🤖 [البوتات] بوت الفريق مش بيرد على تليجرام'); else if (a) ok.push('[البوتات] بوت الفريق شغال');
    try { const lb = require('./leaders').botOf(D.aid()).token; const b = await tgOk(lb); if (b === false) problems.push('🤖 [البوتات] بوت الليدرز مش بيرد'); else if (b) ok.push('[البوتات] بوت الليدرز شغال'); } catch { /* */ }
    try { const cb = require('./csbot').botOf ? require('./csbot').botOf(D.aid()).token : null; const c = await tgOk(cb); if (c === false) problems.push('🤖 [البوتات] بوت خدمة العملاء مش بيرد'); else if (c) ok.push('[البوتات] بوت خدمة العملاء شغال'); } catch { /* */ }
    try { const TU = require('./tguser'); const st = await TU.status(); if (st && st.up && !st.authorized) problems.push('✈️ [البوتات] حساب تليجرام الأكاديمية مش متسجل دخول (رسايل الطلبة والقنوات واقفة)'); else if (st && st.up) ok.push('[البوتات] حساب تليجرام الأكاديمية شغال'); } catch { /* */ } });
  await safe('نيرديو', async () => { const NX = require('./nerdiomcp'); const ex0 = Number(setting('nerdio_expired')) || 0; if (ex0) return problems.push(`🔴 [نيرديو] الربط واقع من ${L.localHM(ex0)} (${L.dayStr(ex0)}): مفيش رفع ولا كويزات ولا مشتركين. من حساب الأدمن: 🎓 الجامعات والدفعات ← 🔗 المديولات ونيرديو ← «🔄 اربط تاني»`); /* v2.46.14 */ if (!NX.connected()) return problems.push('🟣 [نيرديو] مش مربوط (الرفع والطلبة والأقساط واقفين)');
    try { const sb = one('SELECT MAX(at) at FROM module_subs WHERE error IS NULL'); if (sb && sb.at && Date.now() - sb.at > 30 * 3600e3) problems.push(`👥 [نيرديو] أرقام المشتركين ماتحدّثتش من ${L.dayStr(sb.at)} ${L.localHM(sb.at)}`); } catch { /* no table yet */ } // v2.46.14
    const r = await NX.read('get:users', null, { limit: '1', role: 'student' }).catch(e => ({ err: e.message })); if (!r || r.err) problems.push(`🟣 [نيرديو] مربوط بس مش بيرد${r && r.err ? ': ' + String(r.err).slice(0, 80) : ''} — اربطه تاني من الإعدادات`); else ok.push('[نيرديو] مربوط وبيرد');
    const nl = n("SELECT COUNT(*) n FROM modules m JOIN batches b ON b.id=m.batch_id WHERE b.active=1 AND m.status='open' AND m.nerdio_course_id IS NULL"); if (nl) problems.push(`🔗 [نيرديو] ${nl} مديول مفتوح مش مربوط بكورس على نيرديو (مش هيترفعله حاجة)`); });
  await safe('المقارنة', async () => { const X = require('./docindex'); X.ensure(); const q = X.queue();
    const bad = n("SELECT COUNT(*) n FROM doc_index WHERE status='pending' AND tries>=3"); if (bad) { if (fix) run("UPDATE doc_index SET tries=0 WHERE status='pending' AND tries>=3 AND created_at<?", T - 24 * H); problems.push(`🔍 [المقارنة] ${bad} ملف مقدرش يتقري 3 مرات${fix ? ' (هيتجرب تاني بكرة)' : ''}`); }
    if (q && q.pending > 300) problems.push(`🔍 [المقارنة] الطابور كبير: ${q.pending} ملف مستني يتقري`); else ok.push(`[المقارنة] الطابور ${q ? q.pending : 0} ملف`);
    { const ers = (q && q.errors || []).filter(x => x.ref[0] !== 'o'); if (ers.length) problems.push(`🔍 [المقارنة] ${ers.length} ملف مقدرش يتحول PDF فمابيتقارنش: ${ers.slice(0, 3).map(x => `«${String(x.title).slice(0, 40)}» (${String(x.why).slice(0, 40)})`).join('، ')}${ers.length > 3 ? '…' : ''}`); const old = (q && q.errors || []).length - ers.length; if (old) ok.push(`[المقارنة] ${old} ملف من السنة اللي فاتت مقدرش يتحول PDF`); } // v2.46.24 which ones
    const vids = n("SELECT COUNT(*) n FROM nx_contents WHERE kind='VIDEO'"), tr = n("SELECT COUNT(*) n FROM nx_transcripts WHERE words<>''"); if (vids) ok.push(`[المقارنة] تفريغ نيرديو ${tr} من ${vids} فيديو`);
    const pend = n("SELECT COUNT(*) n FROM ac_jobs WHERE status='pending' AND kind='cmp' AND created_at<?", T - 24 * H); if (pend) problems.push(`🔍 [المقارنة] ${pend} ملف مستني قرار المشرف من أكتر من يوم`); });
  await safe('الملفات', async () => {
    const st = n("SELECT COUNT(*) n FROM lfiles WHERE status IN ('new','sup') AND COALESCE(received_at,arrived_at,0)<?", T - 12 * H); if (st) problems.push(`📥 [الملفات] ${st} ملف من الليدرز واقف أكتر من 12 ساعة من غير ما يتبعت للدكتور`); else ok.push('[الملفات] مفيش ملفات واقفة');
    const dr = n("SELECT COUNT(*) n FROM lfiles WHERE status='draft' AND COALESCE(arrived_at,0)<?", T - 24 * H); if (dr) { if (fix) run("UPDATE lfiles SET status='cancel', closed_at=? WHERE status='draft' AND COALESCE(arrived_at,0)<?", T, T - 3 * 24 * H); problems.push(`📝 [الملفات] ${dr} ملف الليدر ما كمّلش بياناته${fix ? ' (اللي أقدم من 3 أيام اتقفل)' : ''}`); }
    const jb = n("SELECT COUNT(*) n FROM ac_jobs WHERE status='pending' AND created_at<?", T - 24 * H); if (jb) problems.push(`⏸ [الملفات] ${jb} خطوة في فريق المتابعة مستنية قرار من أكتر من يوم`); });
  await safe('الدكاترة', async () => {
    const late = n('SELECT COUNT(*) n FROM lectures WHERE video_at IS NULL AND excused=0 AND deferred=0 AND sent_at<?', T - 48 * H); if (late) problems.push(`🎬 [الدكاترة] ${late} محاضرة عند الدكاترة أكتر من يومين ولسه ما اتسلمتش`); else ok.push('[الدكاترة] مفيش محاضرات متأخرة يومين');
    const np = all("SELECT u.name FROM users u JOIN doctors d ON d.user_id=u.id WHERE u.role='doctor' AND u.active=1 AND COALESCE(d.price_theory,0)=0"); if (np.length) problems.push(`💰 [الدكاترة] ${np.length} دكتور مالوش سعر نظري (${np.slice(0, 4).map(x => x.name).join('، ')})`);
    const pr = n("SELECT COUNT(*) n FROM price_req WHERE status='pending' AND at<?", T - 24 * H); if (pr) problems.push(`💰 [الدكاترة] ${pr} طلب تعديل سعر مستني من أكتر من يوم`);
    const esc = n("SELECT COUNT(DISTINCT lecture_id) n FROM doc_follow_log WHERE kind='escalate' AND at>?", T - 24 * H); if (esc) problems.push(`📣 [الدكاترة] ${esc} محاضرة اتصعّدت للمشرف النهارده (الدكتور مردش أو عنده مشكلة)`);
    const nolink = n("SELECT COUNT(*) n FROM users WHERE role='doctor' AND active=1 AND tg_id IS NULL"); if (nolink) problems.push(`🔗 [الدكاترة] ${nolink} دكتور مش رابط تليجرام (مش هتوصله المحاضرات)`); });
  await safe('النسخ الاحتياطية', async () => { const fs = require('node:fs'), path = require('node:path');
    const bs = fs.readdirSync(D.DATA_DIR).filter(f => /^backup-.*\.db$/.test(f)).map(f => fs.statSync(path.join(D.DATA_DIR, f)).mtimeMs).sort((a, b) => b - a);
    if (!bs.length || T - bs[0] > 30 * H) problems.push('🛟 [النسخ الاحتياطية] آخر نسخة على السيرفر أقدم من يوم'); else ok.push('[النسخ الاحتياطية] نسخة النهارده موجودة');
    let o = null; try { o = JSON.parse(setting('offsite_backup') || 'null'); } catch { /* */ } if (!o || !o.ok || T - o.at > 30 * H) problems.push('📤 [النسخ الاحتياطية] النسخة اللي برّه السيرفر (على تليجرام) ماوصلتش آخر يوم' + (o && o.err ? ` (السبب: ${String(o.err).slice(0, 150)})${o.hint ? ` 👈 ${o.hint} (⚙️ الإعدادات ← 💾 النسخة الاحتياطية ← «🧪 جرّب الإرسال»)` : ''}` : '')); else if (!o.enc) problems.push('🔐 [النسخ الاحتياطية] النسخة اللي برّه السيرفر مش متشفرة — حط باسورد من «⚙️ إعدادات الشغل» ← السيرفر'); else ok.push('[النسخ الاحتياطية] النسخة اللي برّه السيرفر وصلت متشفرة'); });
  await safe('القنوات والمديولات', async () => { const t = new Date(T + 3 * H).toISOString().slice(0, 10);
    const nc = n('SELECT COUNT(*) n FROM batches WHERE active=1 AND (pub_chan_id IS NULL OR pub_chan_id=\'\')'); if (nc) problems.push(`📣 [القنوات] ${nc} دفعة مالهاش قناة عامة مربوطة (الاقتراحات مش هتتنشر)`);
    const ne = n("SELECT COUNT(*) n FROM modules m JOIN batches b ON b.id=m.batch_id WHERE b.active=1 AND m.status='open' AND m.start_date<=? AND NOT EXISTS (SELECT 1 FROM module_exams e WHERE e.module_id=m.id)", t); if (ne) problems.push(`📅 [المديولات] ${ne} مديول شغال مالوش ميعاد امتحان`);
    const ov = n("SELECT COUNT(*) n FROM modules m JOIN batches b ON b.id=m.batch_id WHERE b.active=1 AND m.status='open' AND m.end_date IS NOT NULL AND m.end_date<?", t); if (ov) problems.push(`📅 [المديولات] ${ov} مديول تاريخه خلص ولسه مفتوح (اقفله أو مدّ تاريخه)`);
    if (!nc && !ne && !ov) ok.push('[القنوات والمديولات] كله مظبوط'); });
  await safe('الطلبة', async () => { const of = n("SELECT COUNT(*) n FROM stu_follow WHERE status='open' AND at<?", T - 48 * H); if (of) problems.push(`📋 [الطلبة] ${of} طالب في «طلبات تحتاج متابعة» من أكتر من يومين`);
    const ib = setting('tg_inbox_off') === '1' ? 0 : n("SELECT COUNT(*) n FROM tg_inbox WHERE status='new' AND at<?", T - 24 * H); /* v2.46.18 stopped by the owner */ if (ib) problems.push(`📥 [الطلبة] ${ib} رسالة طالب مستنية رد من أكتر من يوم`); if (!of && !ib) ok.push('[الطلبة] مفيش طلبة مستنيين'); });
  await safe('العملاء', async () => { const CU = require('./customers'); CU.ensure(); // v2.47
    const rb = CU.regBotOf(D.aid()).token, r = await tgOk(rb); if (r === false) problems.push('🤖 [العملاء] بوت تسجيل الطلبة مش بيرد'); else if (r) ok.push('[العملاء] بوت تسجيل الطلبة شغال');
    // v2.47.1 the bot's webhook: taken off / replaced (another program on the same bot) → put back; Telegram can't reach us → why
    if (r) { try { const w = await CU.regHook(D.aid(), fix); if (w && w.fixed) fixed.push(`🤖 [العملاء] بوت تسجيل الطلبة كان مفصول عن المنصة${w.was ? ' (فيه برنامج تاني على نفس البوت؟)' : ''} واترجع`); else if (w && w.error) problems.push(`🤖 [العملاء] تليجرام مش قادر يوصل لبوت تسجيل الطلبة: ${String(w.error).slice(0, 120)}`); else if (w && w.off) problems.push('🤖 [العملاء] بوت تسجيل الطلبة مفصول عن المنصة (فيه برنامج تاني على نفس البوت؟)'); } catch { /* */ } }
    if (setting('cust_on') !== '0' && setting('cust_sync_day')) { const st = CU.state(); if (st.at && T - st.at > 36 * H && !st.running) problems.push(`👥 [العملاء] قراية حساب تليجرام والطلبة ماتحدّثتش من ${L.dayStr(st.at)}`); else if (st.at) ok.push(`[العملاء] آخر تحديث ${L.dayStr(st.at)} ${L.localHM(st.at)}`);
      if (st.tg_error) problems.push(`👥 [العملاء] قراية حساب تليجرام وقفت: ${String(st.tg_error).slice(0, 80)}`); }
    const nb = all("SELECT code FROM batches WHERE active=1 AND (batch_no IS NULL OR batch_no='')"); if (nb.length) problems.push(`🆔 [العملاء] ${nb.length} دفعة مالهاش رقم (طلبتها مش هياخدوا كود): ${nb.map(b => b.code).join('، ')}`); });
  await safe('الأمان', async () => { const nt = all("SELECT name FROM users WHERE role IN ('admin','supervisor') AND active=1 AND tg_id IS NULL AND owner_id IS NULL"); if (nt.length && setting('tfa_on') !== '0') problems.push(`🔐 [الأمان] ${nt.length} أدمن/مشرف مش رابط تليجرام، فمش هيوصله كود الدخول (${nt.slice(0, 3).map(x => x.name).join('، ')})`); else ok.push('[الأمان] كل الأدمن والمشرفين بيوصلهم كود الدخول');
    if (!process.env.PUBLIC_URL) problems.push('🌐 [الأمان] PUBLIC_URL مش متحط على السيرفر (الأزرار اللي بتفتح الداشبورد من تليجرام مش هتشتغل)');
    if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET === 'dev-secret-change-me') problems.push('🔑 [الأمان] SESSION_SECRET على السيرفر هو الافتراضي — لازم يتغير'); });
  await safe('قاعدة البيانات', async () => { const r = one('PRAGMA quick_check'); const v = r ? Object.values(r)[0] : 'ok'; if (v !== 'ok') problems.push(`🗄 [قاعدة البيانات] فيها مشكلة: ${v}`); else ok.push('[قاعدة البيانات] سليمة'); });
}
// the results grouped by «[section]» for a tidy report
function group(r) { const g = new Map(), sec = x => { const m = /\[([^\]]+)\]/.exec(x); return m ? m[1] : 'عام'; };
  for (const [k, xs] of Object.entries(r)) for (const x of xs) { const s0 = sec(x); if (!g.has(s0)) g.set(s0, { name: s0, ok: [], problems: [], fixed: [] }); g.get(s0)[k].push(String(x).replace(/\s*\[[^\]]+\]\s*/, ' ').trim()); }
  return [...g.values()].sort((a, b) => b.problems.length - a.problems.length); }
const last = () => { try { return JSON.parse(setting('health_last') || 'null'); } catch { return null; } };
const text = r => { let ac = ''; try { ac = (D.academy(D.aid()) || {}).name || ''; } catch { /* */ }
  const gs = r.groups || group(r), bad = gs.filter(g => g.problems.length || g.fixed.length), good = gs.filter(g => !g.problems.length && !g.fixed.length).map(g => g.name); // v2.44 organized by section
  return `🩺 فحص المنصة · ${ac}\n${bad.length ? bad.map(g => `\n▪️ ${g.name}\n${[...g.fixed.map(x => '✅ ' + x), ...g.problems.map(x => '⚠️ ' + x.replace(/^\S+\s/, ''))].join('\n')}`).join('\n') : '\n✅ كله سليم'}${good.length ? `\n\n✔️ سليم: ${good.join(' · ')}` : ''}`; };
async function tick() {
  const hm = L.localHM(), at = setting('health_time') || '09:00', today = L.dayStr(); if (hm < at || setting('health_day') === today) return;
  run("INSERT INTO settings(key,value) VALUES('health_day',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", today);
  const r = await check({ fix: true }); if (r.problems.length || r.fixed.length) await require('./bot').sendAdmin(text(r)).catch(() => null);
  try { run('DELETE FROM health_log WHERE at<?', Date.now() - 60 * 24 * H); } catch { /* */ }
}
module.exports = { ensure, log, recent, summary, check, last, text, tick, KINDS };
