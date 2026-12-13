'use strict';
// v2.44 «دكاترة Nerdio»: following up the teachers who use Nerdio (the platform owner only).
// - a file per teacher (courses, prices, paid / free students, commission, cost, balance, payments) from Nerdio (admin link, ncmcp.js)
// - Nerdio's support Telegram account (tguser, acc "nerdio"): welcome, who is writing (phone), problems, rating, feedback,
//   new teachers (steps video + links), device reset / password, replies by the «مساعد خدمة العملاء» (AI, human style)
// - a small staff bot for the support account (new problem, «اتحلت», ready replies, steps, approvals)
// - automatic: late replies, stuck new teachers, settle requests, monthly feedback, monthly report
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const D = require('./db');
const NX = require('./ncmcp');

const db = new DatabaseSync(path.join(D.DATA_DIR, 'nerdiocare.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
db.exec(`
CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS teachers(id TEXT PRIMARY KEY, name TEXT, phone TEXT, tg_username TEXT, commission REAL, custom_fees TEXT, students_count INTEGER DEFAULT 0,
  revenue_cent INTEGER DEFAULT 0, cloud_usd REAL DEFAULT 0, finance TEXT, courses TEXT, paid INTEGER DEFAULT 0, free INTEGER DEFAULT 0, low INTEGER DEFAULT 0,
  created_at TEXT, deleted INTEGER DEFAULT 0, synced_at INTEGER, owed_since INTEGER, settle_asked_at INTEGER);
CREATE TABLE IF NOT EXISTS contacts(id INTEGER PRIMARY KEY, tg_id TEXT UNIQUE NOT NULL, tg_name TEXT, tg_username TEXT, phone TEXT, phone_tg TEXT, kind TEXT NOT NULL DEFAULT 'unknown',
  nerdio_id TEXT, name TEXT, teacher_ids TEXT DEFAULT '[]', state TEXT, state_at INTEGER, state_ref INTEGER, lead_stage TEXT, lead_since INTEGER, steps_sent_at INTEGER,
  stage_at INTEGER, lead_alerted_at INTEGER, created_at INTEGER, last_msg_at INTEGER);
CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY, contact_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'open', first_text TEXT, opened_at INTEGER, first_reply_at INTEGER,
  closed_at INTEGER, rating INTEGER, rating_note TEXT, late_alerted INTEGER DEFAULT 0, handoff INTEGER DEFAULT 0, staff_at INTEGER, ai_count INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS msgs(id INTEGER PRIMARY KEY, contact_id INTEGER NOT NULL, ticket_id INTEGER, dir TEXT NOT NULL, text TEXT, at INTEGER);
CREATE INDEX IF NOT EXISTS msgs_c ON msgs(contact_id, at);
CREATE TABLE IF NOT EXISTS feedback(id INTEGER PRIMARY KEY, contact_id INTEGER, teacher_id TEXT, who TEXT, rating INTEGER, text TEXT, campaign_id INTEGER, at INTEGER);
CREATE TABLE IF NOT EXISTS campaigns(id INTEGER PRIMARY KEY, text TEXT, to_students INTEGER, to_teachers INTEGER, with_store INTEGER, auto INTEGER DEFAULT 0, sent_at INTEGER, sent_count INTEGER DEFAULT 0, errors INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY, teacher_id TEXT NOT NULL, amount REAL NOT NULL, paid_on TEXT NOT NULL, method TEXT, note TEXT, counted INTEGER DEFAULT 1, created_at INTEGER);
CREATE TABLE IF NOT EXISTS replies(id INTEGER PRIMARY KEY, title TEXT NOT NULL, text TEXT NOT NULL, ord INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS requests(id INTEGER PRIMARY KEY, contact_id INTEGER, kind TEXT, student_id TEXT, student_name TEXT, teacher_id TEXT, course TEXT, resets INTEGER, status TEXT DEFAULT 'pending',
  note TEXT, created_at INTEGER, asked_at INTEGER, decided_at INTEGER);
CREATE TABLE IF NOT EXISTS outq(id INTEGER PRIMARY KEY, user_id TEXT, to_ref TEXT, name TEXT, text TEXT, file TEXT, due_at INTEGER, typing_at INTEGER, contact_id INTEGER, ticket_id INTEGER, dir TEXT, tries INTEGER DEFAULT 0, after TEXT);
CREATE TABLE IF NOT EXISTS sent_ids(msg_id INTEGER, user_id TEXT, at INTEGER, PRIMARY KEY(msg_id, user_id));
CREATE TABLE IF NOT EXISTS snapshots(month TEXT NOT NULL, teacher_id TEXT NOT NULL, revenue_cent INTEGER, students INTEGER, paid INTEGER, free INTEGER, PRIMARY KEY(month, teacher_id));
CREATE TABLE IF NOT EXISTS monthly(month TEXT PRIMARY KEY, data TEXT, ai TEXT, at INTEGER);
`);
const nz = a => a.map(x => (x === undefined ? null : typeof x === 'boolean' ? (x ? 1 : 0) : x));
db.exec('CREATE TABLE IF NOT EXISTS sent_log(id INTEGER PRIMARY KEY, at INTEGER, to_name TEXT, to_ref TEXT, text TEXT, status TEXT, dir TEXT)');
try { db.exec('ALTER TABLE contacts ADD COLUMN greeted_at INTEGER'); } catch { /* there */ }
for (const [c, d] of [['own', 'INTEGER DEFAULT 0'], ['pending', 'INTEGER DEFAULT 0'], ['suspended_at', 'INTEGER'], ['suspended_by', 'TEXT']]) { try { db.exec(`ALTER TABLE teachers ADD COLUMN ${c} ${d}`); } catch { /* there */ } }
const one = (s, ...a) => db.prepare(s).get(...nz(a)), all = (s, ...a) => db.prepare(s).all(...nz(a)), run = (s, ...a) => db.prepare(s).run(...nz(a));
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const now = () => Date.now();
const L = () => require('./logic');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const J = (s, d) => { try { return s == null ? d : JSON.parse(s); } catch { return d; } };
// our own academies on Nerdio (MEDX ACADEMY, A+ Academy, Medly Academy): their students are served as usual,
// but they are never counted with the teachers (lists, totals, reports, settle requests, teachers' feedback)
const OWN_IDS = new Set(['5de609b5-7299-43a9-b7c8-68b3b73fd2d5', '558462b6-76cb-492d-b2e8-5b2586979a6c', '1f961a53-3548-4dac-8f4c-5630ec1c2556']);
const isOwn = t => OWN_IDS.has(t.id) || /^(medx academy|a\+ academy|medly academy)$/i.test(String(t.fullName || t.name || '').trim());
const money = n => Math.round(Number(n) || 0).toLocaleString('en-US');

/* ---------------- settings (several wordings per message, split by a line of ---) ---------------- */
const DEF = {
  msg_menu: 'أهلاً بيك في Nerdio 👋\nاكتب رقم الاختيار:\n١- طالب\n٢- دكتور مشترك معانا\n٣- دكتور وعايز أسجل على المنصة\n---\nأهلاً وسهلاً 👋\nعلشان نساعدك بسرعة، اكتب رقم واحد من دول:\n١- طالب\n٢- دكتور مشترك على Nerdio\n٣- دكتور وعايز أسجل\n---\nمساء الفل 🌷 نورتنا\nإنت مين فيهم؟ اكتب الرقم:\n١- طالب\n٢- دكتور مشترك معانا\n٣- دكتور وعايز تسجل على المنصة',
  msg_ask_phone: 'علشان أقدر أساعدك، ابعتلي الرقم اللي متسجل بيه على المنصة.\n---\nتمام، ابعتلي رقم الموبايل اللي عامل بيه الحساب على Nerdio.\n---\nحاضر، بس ابعتلي الأول الرقم المتسجل بيه على المنصة علشان أشوف حسابك.',
  msg_phone_not_found: 'الرقم ده مش لاقيينه على المنصة. اتأكد منه وابعته تاني، أو اكتب مشكلتك وهنساعدك.\n---\nمش لاقي حساب بالرقم ده 🤔 ممكن تتأكد منه؟ ولو مش فاكره اكتبلي المشكلة وهنتصرف.',
  msg_known_greeting: 'أهلاً بيك يا {الاسم} 👋\nاستلمنا رسالتك، وهنحل مشكلتك حالاً.\n---\nأهلاً يا {الاسم} 🌷 ثواني وهكون معاك.\n---\nأهلاً يا {الاسم}، وصلتني رسالتك وهشوفها حالاً 👌',
  msg_lead_greeting: 'أهلاً بيك يا دكتور 👋 أقدر أساعدك إزاي؟\n---\nأهلاً وسهلاً يا دكتور 🌷 تحت أمرك، قولي محتاج تعرف إيه؟\n---\nأهلاً يا دكتور، نورتنا 👋 إزاي أقدر أساعدك؟',
  msg_rating: 'أهلاً يا {الاسم}، مشكلتك اتحلت؟ ✅\nقيّم الحل من ١ لـ ٥، ولو عندك أي ملاحظة اكتبهالنا.\n---\nيا {الاسم}، اتمنى المشكلة تكون اتحلت 🙏 تدّينا كام من ٥؟ ولو في ملاحظة قولها.\n---\nتمام كده يا {الاسم}؟ ✅ قيّمنا من ١ لـ ٥ وقولنا لو في حاجة نحسنها.',
  msg_rating_thanks: 'شكراً ليك 🙏 رأيك اتسجل.\n---\nتسلم 🌷\n---\nشكراً جداً، ده بيفرق معانا 🙏',
  msg_steps: 'أهلاً يا دكتور {الاسم} 👋\nالفيديو اللي فوق بيشرح التسجيل خطوة بخطوة لحد ما ترفع أول كورس.\n\n🖥 الداشبورد: {لينك الداشبورد}\n🤖 بوت تليجرام: {لينك البوت}\n📢 قناة الجديد: {لينك القناة}\n\nسجّل بنفس الرقم اللي بتكلمنا منه، ولو وقفت في أي خطوة ابعتلنا هنا.',
  msg_steps_ask_phone: 'ولما تخلص التسجيل ابعتلنا الرقم اللي سجلت بيه علشان نتابع معاك.',
  msg_lead_reminder: 'أهلاً يا دكتور {الاسم} 👋 كنا عايزين نطمن، وصلت لحد فين في التسجيل؟ لو محتاج أي مساعدة احنا موجودين.\n---\nإزيك يا دكتور {الاسم}؟ لو وقفت في أي خطوة في التسجيل قولي وأنا أساعدك 🌷',
  msg_settle: 'أهلاً يا {الاسم} 👋\nحسابك عندنا فيه {المبلغ} جنيه عمولة اشتراكات الكاش لحد النهارده.\nياريت نقفل الحساب في أقرب وقت يناسبك، ولو محتاج كشف بالتفاصيل ابعتلنا وهنبعتهولك.\nشكراً ليك 🙏\n---\nإزيك يا {الاسم}؟ 🌷\nحسابك عندنا وصل {المبلغ} جنيه عمولة على الاشتراكات الكاش.\nلو ينفع نقفله الأيام دي يبقى كويس، ولو عايز كشف بالتفاصيل قولي وأبعتهولك.',
  msg_feedback: 'إزيك؟ 👋 إيه رأيك في Nerdio الشهر ده؟\nقيّمنا من ١ لـ ٥، وقولنا لو في أي حاجة عايزنا نحسنها.\n---\nأهلاً 🌷 عايزين نعرف رأيك بصراحة: Nerdio عامل معاك إيه؟\nابعتلنا رقم من ١ لـ ٥ ومعاه أي ملاحظة.\n---\nسؤال سريع 🙏 لو هتقيّم تجربتك مع Nerdio من ١ لـ ٥ هتدينا كام؟ وإيه أكتر حاجة نفسك نحسنها؟\n---\nإزيك؟ بنحاول نطور Nerdio كل شهر، ورأيك أهم حاجة 💙\nقيّمنا من ١ لـ ٥، ولو في حاجة مضايقاك قولها.\n---\nصباح الفل ☀️ عامل إيه مع Nerdio؟\nلو تقدر تقيّمنا من ١ لـ ٥ وتقولنا إيه اللي عاجبك وإيه اللي ناقص، هتفرق معانا جداً.\n---\nأهلاً 👋 بقالك فترة معانا وعايزين نسمع منك:\nإيه رأيك في Nerdio؟ رقم من ١ لـ ٥ + أي اقتراح.',
  msg_store_line: '⭐ ولو التطبيق عاجبك قيّمنا على المتجر:\nآيفون: {appstore}\nأندرويد: {googleplay}\nهواوي: {appgallery}\n---\n⭐ تقييمك على المتجر بيساعدنا جداً:\nApp Store: {appstore}\nGoogle Play: {googleplay}\nAppGallery: {appgallery}\n---\nولو عندك دقيقة، قيّم التطبيق على المتجر ⭐\n{appstore}\n{googleplay}\n{appgallery}',
  msg_req_wait: 'تمام، هنراجع طلبك ونرد عليك في أقرب وقت 🙏\n---\nحاضر، طلبك وصل وهنبلغك أول ما يتعمل.',
  msg_dev_done: 'تمام ✅ اتعمل ريست للجهاز، افتح من الجهاز الجديد دلوقتي.\n---\nخلاص ✅ تقدر تدخل من الموبايل الجديد.',
  msg_dev_no: 'للأسف طلب تغيير الجهاز مقبلش. ممكن تتواصل مع الدكتور بتاعك بخصوصه 🙏',
  msg_pw_done: 'تمام ✅ الباسورد الجديد: {الباسورد}\nادخل بيه وغيّره من الإعدادات لو حبيت.',
  msg_doctor_approve: 'أهلاً يا دكتور 👋\nالطالب {الطالب}{الكورس} عايز يغير الجهاز اللي بيتفرج منه.\n{آخر مرة}\nاكتب ١ للموافقة أو ٢ للرفض.',
  msg_suspend: 'أهلاً يا دكتور 👋\nتم تعليق حسابك كمعلم على Nerdio بقرار من الإدارة.\nلمزيد من المعلومات تواصل مع الدعم.',
  msg_restore: 'أهلاً يا دكتور 👋\nتم إعادة تفعيل حسابك كمعلم على Nerdio ✅',
  msg_handoff: 'ثواني هحوّلك لزميلي يكمل معاك 🙏\n---\nلحظة واحدة، هخلّي حد من الفريق يرد عليك حالاً.',
  kb: 'Nerdio منصة كورسات أونلاين للدكاترة والمعلمين (موقع وتطبيقات آيفون وأندرويد وهواوي وماك وويندوز).\n- الطالب بيتفرج من جهاز واحد بس، ولو غيّر الموبايل محتاج ريست للجهاز.\n- العمولة على الطلاب الدافعين بس، والمجاني ملوش عمولة.\n- التحميل: https://nerdio.app/download',
  link_dashboard: '', link_bot: '', link_channel: '',
  store_appstore: 'https://apps.apple.com/us/app/nerdio/id6759264687',
  store_googleplay: 'https://play.google.com/store/apps/details?id=app.nerdio',
  store_appgallery: 'https://appgallery.huawei.com/app/C118858649',
  steps_video: '', steps_video_name: '',
  late_minutes: '30', lead_stuck_days: '3', usd_rate: '50', rating_hours: '48', feedback_days: '7',
  settle_mode: 'notify', settle_amount: '3000', settle_days: '30',
  fb_day: '10', fb_on: '1', fb_store: '1', report_day: '1',
  dev_limit: '2', dev_days: '30', approve_hours: '24',
  ai_on: '0', live: '0', test_phones: '',
  bot_token: '', bot_username: '', bot_code: '', staff_chats: '[]', bot_offset: '0', inbox_after: '0',
};
const SECRET = ['bot_token'];
const getS = k => { const r = one('SELECT value FROM kv WHERE key=?', k); return r ? r.value : (DEF[k] ?? ''); };
const setS = (k, v) => run('INSERT INTO kv(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v ?? ''));
const num = k => Number(getS(k)) || 0;
const variants = k => String(getS(k) || '').split(/\n\s*-{3,}\s*\n/).map(x => x.trim()).filter(Boolean);
function pick(k) {
  const v = variants(k); if (v.length <= 1) return v[0] || '';
  const last = Number(getS('last_v_' + k) || -1); let i = Math.floor(Math.random() * v.length); if (i === last) i = (i + 1) % v.length;
  setS('last_v_' + k, i); return v[i];
}
const fill = (t, vars) => String(t || '').replace(/\{([^}]+)\}/g, (m, k) => (vars[k] != null && vars[k] !== '' ? vars[k] : m));
if (!one('SELECT 1 FROM replies')) for (const [t, x] of [['غيرت موبايلي والحساب اتقفل', 'ابعتلي رقمك المتسجل بيه وهعملك ريست للجهاز 👌'], ['نسيت الباسورد', 'ابعتلي رقمك المتسجل بيه وهبعتلك باسورد جديد.'], ['دفعت ومتفعلش', 'ابعتلنا صورة التحويل واسم الكورس، وهنراجع مع الدكتور ونرد عليك.'], ['الفيديو بيقف', 'جرّب تقلل الجودة من إعدادات الفيديو، ولو المشكلة مستمرة ابعتلنا اسم المحاضرة.']]) run('INSERT INTO replies(title,text) VALUES(?,?)', t, x);

/* ---------------- digits, phones, ratings ---------------- */
const toEn = s => String(s ?? '').replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x6F0);
function normPhone(s) {
  let d = toEn(s).replace(/[^\d+]/g, ''); if (!d) return null;
  if (d.startsWith('00')) d = '+' + d.slice(2);
  if (d.startsWith('+')) return d.length >= 11 ? d : null;
  if (/^01\d{9}$/.test(d)) return '+2' + d;
  if (/^1\d{9}$/.test(d)) return '+20' + d;
  if (/^05\d{8}$/.test(d)) return '+966' + d.slice(1);
  if (/^5\d{8}$/.test(d)) return '+966' + d;
  if (/^(20|966|971|965|962)\d{8,10}$/.test(d)) return '+' + d;
  return null;
}
const findPhone = t => { const m = toEn(t).match(/(\+|00)?\d[\d\s-]{8,16}\d/); return m ? normPhone(m[0]) : null; };
const tail9 = p => String(p || '').replace(/\D/g, '').slice(-9);
const samePhone = (a, b) => !!a && !!b && tail9(a).length === 9 && tail9(a) === tail9(b);
function parseRating(text) {
  const t = toEn(text).trim(); const m = t.match(/^(?:⭐\s*)?([1-5])(?:\s*\/\s*(?:5|10))?(?![\d])/);
  if (!m && t.length <= 80 && /قي?ّ?م|تقييم|نجم|نجوم|اديت|إديت|ادتكم|اديتكم|درج|من\s*5|\/\s*5/.test(t)) { const m2 = t.match(/(?<!\d)([1-5])(?!\d)/); if (m2) return { rating: +m2[1], note: t.length > 25 ? t : '' }; } // «قيمت 5»، «اديتكم 5 نجوم»
  if (!m) { const st = (t.match(/⭐|★/g) || []).length; return st >= 1 && st <= 5 && t.replace(/⭐|★|\s/g, '').length < 3 ? { rating: st, note: '' } : null; }
  return { rating: +m[1], note: t.slice(m[0].length).replace(/^[\s,.\-،:]+/, '').trim() };
}
const menuChoice = t => { const x = toEn(t).trim(); return /^[123]$/.test(x) ? +x : /^(طالب|طالبة)$/.test(x) ? 1 : null; };
const isSaudi = p => /^\+966/.test(p || '');
const callName = c => { const f = firstName(c); return f && (c.kind === 'teacher' || c.kind === 'lead') ? 'دكتور ' + f : f; };
const firstName = c => String((c && (c.name || c.tg_name)) || '').replace(/^د\.?\s*/, '').split(/\s+/)[0] || '';

/* ---------------- the Nerdio support Telegram account (tguser, acc=nerdio) ---------------- */
const TU = (() => {
  const URL_ = () => (process.env.TGUSER_URL || 'http://tguser:8790').replace(/\/$/, '');
  const KEY = () => crypto.createHash('sha256').update('tguser:' + (process.env.TELEGRAM_API_HASH || '')).digest('hex');
  async function call(method, p, body, timeout = 60e3) {
    let r; try { r = await fetch(URL_() + p + (method === 'GET' ? (p.includes('?') ? '&' : '?') + 'acc=nerdio' : ''), { method, headers: { 'content-type': 'application/json', 'x-key': KEY() }, body: method === 'GET' ? undefined : JSON.stringify({ acc: 'nerdio', ...(body || {}) }), signal: AbortSignal.timeout(timeout) }); }
    catch { throw err('خدمة حساب تليجرام مش شغالة على السيرفر (vitalmedx-tguser)', 503); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.ok === false) { const T = require('./tguser'); throw Object.assign(err((T.MSG && T.MSG[j.code]) || j.error || `tguser ${r.status}`, r.status === 429 ? 429 : 400), { code: j.code, wait: j.wait }); }
    return j;
  }
  return {
    call,
    status: async () => { try { const s = await call('GET', '/status'); return { up: true, authorized: !!s.authorized, me: s.me, waiting: !!s.waiting }; } catch (e) { return { up: false, authorized: false, error: e.message }; } },
    loginStart: phone => call('POST', '/login/start', { phone }), loginCode: code => call('POST', '/login/code', { code }), loginPassword: password => call('POST', '/login/password', { password }), logout: () => call('POST', '/logout', {}),
    send: (to, text, name) => call('POST', '/send', { to, text, name }), reply: (uid, text) => call('POST', '/reply', { user_id: Number(uid), text }),
    sendFile: (x) => call('POST', '/sendfile', x, 30 * 60e3), typing: (uid, seconds) => call('POST', '/typing', { user_id: Number(uid), seconds }).catch(() => null),
    inbox: after => call('GET', '/inbox?after=' + (Number(after) || 0)).then(j => j.rows || []),
  };
})();
const relData = fp => { const r = path.relative(D.DATA_DIR, fp); if (r.startsWith('..') || path.isAbsolute(r)) throw err('الملف لازم يكون جوه مجلد الداتا'); return r; };

// queue: every message to a person waits a little and shows «typing…» first, like a real person (and keeps spacing for broadcasts)
function humanDelay(text) { const n = String(text || '').length; return Math.min(45e3, 3500 + Math.random() * 6000 + n * 35); }
// test mode: nothing reaches anyone except the test numbers, until the owner turns it on for everyone
const isLive = () => getS('live') === '1';
const testList = () => String(getS('test_phones') || '').split(/[\s,،]+/).map(s => s.trim()).filter(Boolean);
function allowed({ userId, to, contactId }) {
  if (isLive()) return true;
  const L = testList(); if (!L.length) return false;
  const c = contactId ? one('SELECT * FROM contacts WHERE id=?', contactId) : userId ? one('SELECT * FROM contacts WHERE tg_id=?', String(userId)) : null;
  const refs = [to, c && c.phone, c && c.phone_tg, c && c.tg_username && '@' + c.tg_username].filter(Boolean).map(String);
  return L.some(x => refs.some(r => r.replace(/^@/, '').toLowerCase() === x.replace(/^@/, '').toLowerCase() || samePhone(r, x)));
}
function nameOf({ userId, to, name, contactId }) { const c = contactId ? one('SELECT name, tg_name FROM contacts WHERE id=?', contactId) : userId ? one('SELECT name, tg_name FROM contacts WHERE tg_id=?', String(userId)) : null; return (c && (c.name || c.tg_name)) || name || to || ''; }
const logSent = (q, status) => run('INSERT INTO sent_log(at,to_name,to_ref,text,status,dir) VALUES(?,?,?,?,?,?)', now(), nameOf({ userId: q.userId || q.user_id, to: q.to || q.to_ref, name: q.name, contactId: q.contactId || q.contact_id }), q.to || q.to_ref || null, q.file ? `[فيديو] ${q.text || ''}` : q.text, status, q.dir || 'auto');
function enqueue({ userId, to, name, text, file, delay, contactId, ticketId, dir = 'auto', after }) {
  if (!allowed({ userId, to, contactId })) { logSent({ userId, to, name, text, file, contactId, dir }, 'blocked'); return; }
  const due = now() + (delay == null ? humanDelay(text) : delay);
  run('INSERT INTO outq(user_id,to_ref,name,text,file,due_at,contact_id,ticket_id,dir,after) VALUES(?,?,?,?,?,?,?,?,?,?)', userId ? String(userId) : null, to || null, name || null, text || null, file || null, due, contactId || null, ticketId || null, dir, after || null);
}
let flushing = false;
async function flushQueue() {
  if (flushing) return; flushing = true;
  try {
    const t = now();
    for (const q of all('SELECT * FROM outq WHERE typing_at IS NULL AND user_id IS NOT NULL AND due_at - ? < 9000 ORDER BY due_at LIMIT 10', t)) { if (!allowed({ userId: q.user_id, contactId: q.contact_id })) continue; run('UPDATE outq SET typing_at=? WHERE id=?', t, q.id); TU.typing(q.user_id, Math.max(2, Math.round((q.due_at - t) / 1000))); }
    for (const q of all('SELECT * FROM outq WHERE due_at<=? ORDER BY due_at LIMIT 5', t)) {
      if (!allowed({ userId: q.user_id, to: q.to_ref, contactId: q.contact_id })) { logSent(q, 'blocked'); run('DELETE FROM outq WHERE id=?', q.id); continue; }
      try {
        let r;
        if (q.file) r = await TU.sendFile({ ...(q.user_id ? { user_id: Number(q.user_id) } : { to: q.to_ref, name: q.name }), file: relData(q.file), caption: q.text || '' });
        else r = q.user_id ? await TU.reply(q.user_id, q.text) : await TU.send(q.to_ref, q.text, q.name);
        const uid = q.user_id || (r && r.user_id ? String(r.user_id) : null);
        if (r && r.msg_id && uid) run('INSERT OR IGNORE INTO sent_ids(msg_id,user_id,at) VALUES(?,?,?)', r.msg_id, uid, now());
        if (!q.user_id && uid && q.after) afterSend(q.after, uid);
        if (q.contact_id && (q.text || q.file)) run('INSERT INTO msgs(contact_id,ticket_id,dir,text,at) VALUES(?,?,?,?,?)', q.contact_id, q.ticket_id, q.dir, q.file ? `[فيديو] ${q.text || ''}` : q.text, now());
        if (q.ticket_id && (q.dir === 'ai' || q.dir === 'staff')) run('UPDATE tickets SET first_reply_at=COALESCE(first_reply_at,?) WHERE id=?', now(), q.ticket_id);
        logSent(q, 'sent'); run('DELETE FROM outq WHERE id=?', q.id);
      } catch (e) {
        const tries = q.tries + 1;
        if (e.status === 429 && e.wait) run('UPDATE outq SET due_at=?, tries=?, typing_at=NULL WHERE id=?', now() + Math.min(e.wait, 3600) * 1000, tries, q.id);
        else if (tries >= 3 || /مفيش حساب|قافل|not_found|privacy/.test(e.message)) { logSent(q, 'failed'); run('DELETE FROM outq WHERE id=?', q.id); if (q.after && q.after.startsWith('camp:')) run('UPDATE campaigns SET errors=errors+1 WHERE id=?', Number(q.after.split(':')[1])); console.error('ncare send', e.message); }
        else run('UPDATE outq SET due_at=?, tries=? WHERE id=?', now() + 60e3 * tries, tries, q.id);
      }
    }
  } finally { flushing = false; }
}
// a teacher we wrote to by phone/username: remember his Telegram id so his answers reach his file
function afterSend(tag, uid) {
  const [kind, ref] = String(tag).split(':');
  if (kind === 'tch') {
    const tc = one('SELECT * FROM teachers WHERE id=?', ref); if (!tc) return;
    const c = one('SELECT * FROM contacts WHERE tg_id=?', uid);
    if (!c) run("INSERT INTO contacts(tg_id,tg_name,phone,kind,nerdio_id,name,created_at) VALUES(?,?,?,'teacher',?,?,?)", uid, tc.name, tc.phone, tc.id, tc.name, now());
    else if (!c.nerdio_id) run("UPDATE contacts SET nerdio_id=?, kind='teacher', name=COALESCE(name,?) WHERE id=?", tc.id, tc.name, c.id);
  }
}

/* ---------------- staff bot (the support account presses the buttons) ---------------- */
async function tgb(method, params) {
  const token = getS('bot_token'); if (!token) return null;
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params || {}), signal: AbortSignal.timeout(method === 'getUpdates' ? 40e3 : 20e3) }).catch(() => null);
  const j = r ? await r.json().catch(() => null) : null; if (!j || !j.ok) { if (j && method !== 'getUpdates') console.error('ncare bot', method, j.description); return null; } return j.result;
}
const staffChats = () => J(getS('staff_chats'), []);
const kb = rows => ({ reply_markup: { inline_keyboard: rows } });
const escH = s => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
async function toStaff(text, rows) { for (const ch of staffChats()) await tgb('sendMessage', { chat_id: ch, text, parse_mode: 'HTML', disable_web_page_preview: true, ...(rows ? kb(rows) : {}) }); }
function ticketRows(t, c) {
  const rows = [[{ text: '✅ اتحلت', callback_data: `solve:${t.id}` }, { text: '📋 رد جاهز', callback_data: `rr:${t.id}` }]];
  if (c.kind === 'lead' || c.kind === 'unknown') rows.push([{ text: '📨 ابعت خطوات التسجيل', callback_data: `steps:${c.id}` }]);
  rows.push([{ text: '🙋 هكمل أنا', callback_data: `take:${t.id}` }]);
  if (c.tg_username) rows.push([{ text: '💬 افتح الشات', url: `https://t.me/${c.tg_username}` }]);
  return rows;
}
// the owner's own alerts come on the team bot (he is already linked there)
async function toOwner(text) {
  const owners = D.core.prepare('SELECT tg_id FROM owners WHERE active=1 AND tg_id IS NOT NULL').all();
  for (const o of owners) { try { await D.withAcademy(1, () => require('./bot').send(o.tg_id, text)); } catch (e) { console.error('ncare owner alert', e.message); } }
}
let polling = false;
async function pollBot() {
  if (polling || !getS('bot_token')) return; polling = true;
  try {
    const ups = await tgb('getUpdates', { offset: Number(getS('bot_offset')) || 0, timeout: 25, allowed_updates: ['message', 'callback_query'] }) || [];
    for (const u of ups) { setS('bot_offset', u.update_id + 1); try { await onBotUpdate(u); } catch (e) { console.error('ncare bot update', e); } }
  } finally { polling = false; }
}
async function onBotUpdate(u) {
  if (u.message) {
    const chat = String(u.message.chat.id), t = String(u.message.text || '');
    const m = /^\/start\s+staff_(\w+)/.exec(t);
    if (m && m[1] === getS('bot_code')) { const l = staffChats(); if (!l.includes(chat)) setS('staff_chats', JSON.stringify([...l, chat])); return tgb('sendMessage', { chat_id: chat, text: 'تمام ✅ الحساب ده هيوصله كل مشكلة جديدة بالأزرار.' }); }
    if (/^\/start/.test(t)) return tgb('sendMessage', { chat_id: chat, text: staffChats().includes(chat) ? 'البوت شغال ✅' : 'البوت ده خاص بفريق Nerdio.' });
    return;
  }
  const q = u.callback_query; if (!q) return;
  const chat = String(q.message && q.message.chat.id), ans = (text, alert) => tgb('answerCallbackQuery', { callback_query_id: q.id, text, show_alert: !!alert });
  if (!staffChats().includes(chat)) return ans('مش مسموح');
  const [act, a, b] = String(q.data || '').split(':');
  try {
    if (act === 'solve') { const r = closeTicket(Number(a)); await ans(r.already ? 'اتقفلت قبل كده' : 'اتقفلت واتبعت طلب التقييم ✅'); return tgb('editMessageReplyMarkup', { chat_id: chat, message_id: q.message.message_id, reply_markup: { inline_keyboard: [[{ text: '✅ اتحلت', callback_data: 'x' }]] } }); }
    if (act === 'take') { run('UPDATE tickets SET handoff=1, staff_at=? WHERE id=?', now(), Number(a)); return ans('تمام 👍'); }
    if (act === 'steps') { sendSteps(Number(a)); return ans('خطوات التسجيل هتتبعت ✅'); }
    if (act === 'rr') { const list = all('SELECT id,title FROM replies ORDER BY ord,id'); if (!list.length) return ans('مفيش ردود جاهزة', true); await ans(); return tgb('sendMessage', { chat_id: chat, text: `اختار الرد لمشكلة #${a}:`, ...kb(list.map(r => [{ text: r.title.slice(0, 60), callback_data: `rrs:${a}:${r.id}` }])) }); }
    if (act === 'rrs') { const t = one('SELECT * FROM tickets WHERE id=?', Number(a)), r = one('SELECT * FROM replies WHERE id=?', Number(b)), c = t && one('SELECT * FROM contacts WHERE id=?', t.contact_id);
      if (!t || !r || !c) return ans('مش موجود', true); enqueue({ userId: c.tg_id, text: r.text, contactId: c.id, ticketId: t.id, dir: 'staff', delay: 1500 }); run('UPDATE tickets SET handoff=1, staff_at=? WHERE id=?', now(), t.id); await ans('هيتبعت ✅');
      return tgb('editMessageText', { chat_id: chat, message_id: q.message.message_id, text: `اتبعت لمشكلة #${t.id}: «${r.title}»` }); }
    if (act === 'devask') { const r = one('SELECT * FROM requests WHERE id=?', Number(a)); if (!r || r.status !== 'to_staff') return ans('الطلب ده اتقفل', true); run("UPDATE requests SET status='pending', asked_at=NULL WHERE id=?", r.id); await askTeacher(r.id); await ans('اتبعت للدكتور ✅'); return tgb('editMessageReplyMarkup', { chat_id: chat, message_id: q.message.message_id, reply_markup: { inline_keyboard: [[{ text: '👨‍⚕️ مستنيين رد الدكتور', callback_data: 'x' }]] } }); }
    if (act === 'devok' || act === 'devno') { await decideRequest(Number(a), act === 'devok', 'خدمة العملاء'); await ans(act === 'devok' ? 'اتعمل ✅' : 'اترفض'); return tgb('editMessageReplyMarkup', { chat_id: chat, message_id: q.message.message_id, reply_markup: { inline_keyboard: [[{ text: act === 'devok' ? '✅ اتعمل' : '❌ اترفض', callback_data: 'x' }]] } }); }
    return ans();
  } catch (e) { return ans(String(e.message).slice(0, 180), true); }
}

/* ---------------- Nerdio data ---------------- */
async function pages(action, params, query, pick) {
  const out = []; for (let page = 1; page <= 200; page++) {
    const b = await NX.read(action, params, { ...query, page: String(page) }); const { items, total } = pick(b || {}); out.push(...items);
    if (!items.length || page >= (total || 1)) break;
  }
  return out;
}
const listTeachers = () => pages('get:users', null, { role: 'TEACHER', limit: '100' }, b => ({ items: b.users || [], total: b.pagination && b.pagination.totalPages }));
const listCourses = () => pages('get:courses/dashboard', null, { limit: '100' }, b => ({ items: b.courses || [], total: b.pagination && b.pagination.totalPages }));
const listEnroll = id => pages('get:courses/[courseId]/enrollments', { courseId: id }, { limit: '100' }, b => ({ items: b.data || [], total: b.metadata && b.metadata.totalPages }));
// Nerdio's finance page: the teachers' balance since their last settlement (paged with «teacherPage»)
// + every settlement ever made (paged with «settlementPage»), so commission can be counted from the start
async function listFinance() {
  const seen = new Map(), setl = new Map();
  for (let page = 1; page <= 50; page++) {
    const b = await NX.read('get:finances', null, { teacherPage: String(page), settlementPage: String(page) });
    const ts = (b && b.teachers) || [], ss = (b && b.settlements) || [];
    let fresh = 0; for (const f of ts) if (f.teacher && !seen.has(f.teacher.id)) { seen.set(f.teacher.id, f); fresh++; }
    for (const x of ss) if (x.teacher && !x.reversedAt && !setl.has(x.id)) setl.set(x.id, x);
    const tp = (b && b.teachersPagination && b.teachersPagination.totalPages) || 1, sp = (b && b.settlementsPagination && b.settlementsPagination.totalPages) || 1;
    if (page >= Math.max(tp, sp) || (!fresh && !ss.length)) break;
  }
  const past = new Map(); // teacher → totals of all his settlements
  for (const x of setl.values()) { const k = x.teacher.id, o = past.get(k) || { gross: 0, commission: 0, fees: 0, n: 0 };
    o.gross += (x.automaticGrossAmountMinor || 0) + (x.manualGrossAmountMinor || 0); o.commission += (x.automaticCommissionAmountMinor || 0) + (x.manualCommissionAmountMinor || 0); o.fees += x.customFeeAmountMinor || 0; o.n++; past.set(k, o); }
  return { cur: seen, past };
}
async function findUser(phone) {
  const t = tail9(phone); if (t.length < 9) return null;
  const b = await NX.read('get:users', null, { search: t, limit: '10' });
  return ((b && b.users) || []).find(u => !u.deletedAt && tail9(u.mobileNumber) === t) || null;
}
let syncing = false;
async function sync() {
  if (syncing) return { busy: true }; if (!NX.connected()) throw err('نيرديو مش مربوط'); syncing = true; const t0 = now();
  try {
    const [teachers, courses, FIN] = await Promise.all([listTeachers(), listCourses(), listFinance().catch(e => { console.error('ncare finance', e.message); setS('sync_error', 'فلوس الدكاترة: ' + e.message); return { cur: new Map(), past: new Map() }; })]);
    const fin = FIN.cur;
    const by = new Map(); for (const c of courses) { if (c.isDeleted) continue; if (!by.has(c.authorId)) by.set(c.authorId, []); by.get(c.authorId).push(c); }
    let n = 0;
    for (const t of teachers) {
      if (t.deletedAt || /^deleted-/.test(t.mobileNumber || '')) { run('UPDATE teachers SET deleted=1 WHERE id=?', t.id); continue; }
      const list = []; let paid = 0, free = 0, low = 0, pend = 0, lifeGross = 0, lifeCom = 0;
      for (const c of by.get(t.id) || []) {
        const base = c.priceCent || 0, tiers = new Map(); let cp = 0, cf = 0, cl = 0, cu = 0, egp = 0, com = 0;
        if ((c._count && c._count.enrollments) > 0) {
          for (const e of await listEnroll(c.id)) {
            // the money actually received, from the start (every confirmed payment, in EGP as Nerdio records it) and your commission on it
            let got = 0; for (const pm of e.payments || []) if (pm.status === 'CONFIRMED' && !pm.refundedPaymentId) { egp += pm.amountCent || 0; com += pm.commissionAmountCent || 0; got += pm.amountCent || 0; }
            if (e.studentId && e.studentId === c.authorId) continue; // the teacher subscribed to his own course: his money counts (Nerdio takes commission on it), but he's not a student
            if (e.isFree || !e.totalAmountCent) { cf++; continue; }                 // free
            if (!got && !(e.amountPaidCent > 0)) { cu++; continue; }               // a price was set but nothing paid yet
            cp++; tiers.set(e.totalAmountCent, (tiers.get(e.totalAmountCent) || 0) + 1); if (base && e.totalAmountCent < base) cl++;
          }
          await sleep(100);
        }
        paid += cp; free += cf; low += cl; pend += cu; lifeGross += egp; lifeCom += com;
        list.push({ id: c.id, title: c.title, currency: c.currency || 'EGP', base: base / 100, paid: cp, free: cf, pending: cu, low: cl, revenue: egp / 100, commission: com / 100, tiers: [...tiers].sort((a, b) => b[0] - a[0]).map(([p, s]) => ({ price: p / 100, students: s })) });
      }
      const f = fin.get(t.id) || {}, prev = one('SELECT finance, owed_since FROM teachers WHERE id=?', t.id);
      const prevOwed = prev ? Math.max(0, -(J(prev.finance, {}).bal || 0)) : 0, owedNow = Math.max(0, -(f.currentBalanceAmountMinor || 0) / 100);
      if (prev && owedNow < prevOwed - 0.5) run('UPDATE payments SET counted=0 WHERE teacher_id=? AND counted=1', t.id); // a settlement happened on Nerdio
      const finance = { gross: ((f.automaticGrossAmountMinor || 0) + (f.manualGrossAmountMinor || 0)) / 100, manual: (f.manualGrossAmountMinor || 0) / 100, commission: ((f.automaticCommissionAmountMinor || 0) + (f.manualCommissionAmountMinor || 0)) / 100,
        fees: (f.customFeeAmountMinor || 0) / 100, lines: (f.customFeeSummaries || []).map(x => ({ label: x.label, amount: x.amountMinor / 100 })), bal: (f.currentBalanceAmountMinor || 0) / 100, manual_count: f.totalConfirmedPaymentsCount || 0,
        // from the start: two independent counts of the same thing, so a mistake shows
        life_gross: lifeGross / 100, life_commission: lifeCom / 100,
        fin_gross: ((FIN.past.get(t.id) || {}).gross || 0) / 100 + ((f.automaticGrossAmountMinor || 0) + (f.manualGrossAmountMinor || 0)) / 100,
        fin_commission: ((FIN.past.get(t.id) || {}).commission || 0) / 100 + ((f.automaticCommissionAmountMinor || 0) + (f.manualCommissionAmountMinor || 0)) / 100,
        fin_fees: ((FIN.past.get(t.id) || {}).fees || 0) / 100 + (f.customFeeAmountMinor || 0) / 100, settlements: (FIN.past.get(t.id) || {}).n || 0 };
      const owedSince = owedNow > 0 ? (prev && prev.owed_since) || now() : null;
      run(`INSERT INTO teachers(id,name,phone,tg_username,commission,custom_fees,students_count,revenue_cent,cloud_usd,finance,courses,paid,free,low,created_at,deleted,synced_at,owed_since,own,pending) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name, phone=excluded.phone, tg_username=excluded.tg_username, commission=excluded.commission, custom_fees=excluded.custom_fees, students_count=excluded.students_count,
        revenue_cent=excluded.revenue_cent, cloud_usd=excluded.cloud_usd, finance=excluded.finance, courses=excluded.courses, paid=excluded.paid, free=excluded.free, low=excluded.low, created_at=excluded.created_at, deleted=0, synced_at=excluded.synced_at, owed_since=excluded.owed_since, own=excluded.own, pending=excluded.pending, suspended_at=NULL`,
        t.id, (t.fullName || '').trim(), t.mobileNumber || null, t.telegramUsername || null, Number(t.commissionRate || 0), JSON.stringify(t.customFees || []), t.studentsCount || 0, t.revenueCent || 0, Number(t.cloudflareEstimationUsd || t.r2TotalCostUsd || 0),
        JSON.stringify(finance), JSON.stringify(list), paid, free, low, t.createdAt || null, now(), owedSince, isOwn(t) ? 1 : 0, pend);
      n++;
    }
    await updateLeads();
    const m = L().dayStr().slice(0, 7); for (const t of all('SELECT * FROM teachers WHERE deleted=0')) run('INSERT OR IGNORE INTO snapshots(month,teacher_id,revenue_cent,students,paid,free) VALUES(?,?,?,?,?,?)', m, t.id, t.revenue_cent, t.students_count, t.paid, t.free);
    setS('last_sync', now()); setS('sync_error', '');
    return { teachers: n, courses: courses.length, secs: Math.round((now() - t0) / 1000) };
  } catch (e) { setS('sync_error', e.message); throw e; } finally { syncing = false; }
}
async function updateLeads() {
  for (const c of all("SELECT * FROM contacts WHERE kind='lead' AND phone IS NOT NULL")) {
    const t = all('SELECT * FROM teachers WHERE deleted=0').find(x => samePhone(x.phone, c.phone)); if (!t) continue;
    const stage = t.paid > 0 ? 'first_paid' : J(t.courses, []).length ? 'first_course' : 'account';
    if (stage === 'first_paid') run("UPDATE contacts SET kind='teacher', nerdio_id=?, name=?, lead_stage='done', stage_at=?, state=NULL WHERE id=?", t.id, t.name, now(), c.id);
    else if (stage !== c.lead_stage) run('UPDATE contacts SET lead_stage=?, nerdio_id=?, name=COALESCE(name,?), stage_at=?, lead_alerted_at=NULL WHERE id=?', stage, t.id, t.name, now(), c.id);
  }
}

/* ---------------- teacher view ---------------- */
function owedOf(t) {
  const f = J(t.finance, {}), nerdioOwed = Math.max(0, -(f.bal || 0)), p = one('SELECT COALESCE(SUM(amount),0) s FROM payments WHERE teacher_id=? AND counted=1', t.id).s;
  return Math.max(0, nerdioOwed - p);
}
// the extra fees a teacher pays (e.g. «سيرفر»، «Markting») are yours; bank taxes are not (they go to the bank)
const TAX_RE = /ضري|ضرائب|tax|vat|بنك|bank/i;
function feeShare(t) { const fs = J(t.custom_fees, []), all_ = fs.reduce((s, x) => s + (Number(x.percentage) || 0), 0), mine = fs.filter(x => !TAX_RE.test(x.name || '')).reduce((s, x) => s + (Number(x.percentage) || 0), 0); return all_ ? mine / all_ : 0; }
function view(t) {
  const f = J(t.finance, {}), rate = num('usd_rate') || 50, cloud = Number(t.cloud_usd || 0) * rate, owed = owedOf(t);
  // from the start: the money from the payments themselves; if Nerdio's settlements count more (older payments), take the bigger one
  const lifeGross = Math.max(f.life_gross || 0, f.fin_gross || 0, (t.revenue_cent || 0) / 100), lifeCom = Math.max(f.life_commission || 0, f.fin_commission || 0);
  const fees = (f.fin_fees || 0) * feeShare(t), net = lifeCom + fees - cloud;
  const diff = (f.life_commission || 0) && (f.fin_commission || 0) ? Math.abs(f.life_commission - f.fin_commission) / Math.max(f.life_commission, f.fin_commission) : 0;
  return { id: t.id, name: t.name, phone: t.phone, tg_username: t.tg_username, tg_link: t.tg_username ? `https://t.me/${t.tg_username}` : t.phone ? `https://t.me/${String(t.phone).replace(/[^\d+]/g, '')}` : null,
    commission: t.commission, courses_count: J(t.courses, []).length, students: t.paid + t.free + (t.pending || 0), paid: t.paid, free: t.free, pending: t.pending || 0, low: t.low,
    // since the last settlement (Nerdio's finance page)
    gross: f.gross || 0, my_commission: f.commission || 0, fee_lines: f.lines || [],
    // from the start
    life_gross: lifeGross, life_commission: lifeCom, life_fees: fees, cloud_cost: cloud, net, check_diff: Math.round(diff * 100), settlements: f.settlements || 0,
    owed, owed_since: owed > 0 ? t.owed_since : null, students_count: t.students_count, synced_at: t.synced_at, settle_asked_at: t.settle_asked_at };
}
const teachers = () => all('SELECT * FROM teachers WHERE deleted=0 AND own=0 AND suspended_at IS NULL ORDER BY name').map(view);
const suspendedList = () => all('SELECT * FROM teachers WHERE suspended_at IS NOT NULL ORDER BY suspended_at DESC').map(t => ({ ...view(t), suspended_at: t.suspended_at, suspended_by: t.suspended_by }));
function teacher(id) {
  const t = one('SELECT * FROM teachers WHERE id=?', id) || (() => { throw err('مش موجود', 404); })();
  const v = view(t); v.courses = J(t.courses, []);
  v.payments = all('SELECT * FROM payments WHERE teacher_id=? ORDER BY paid_on DESC, id DESC', id);
  v.feedback = all('SELECT f.*, c.name cname, c.tg_name FROM feedback f LEFT JOIN contacts c ON c.id=f.contact_id WHERE f.teacher_id=? ORDER BY f.at DESC LIMIT 50', id);
  v.tickets = all(`SELECT t.*, c.name cname, c.tg_name, c.kind FROM tickets t JOIN contacts c ON c.id=t.contact_id WHERE c.nerdio_id=? OR c.teacher_ids LIKE ? ORDER BY t.opened_at DESC LIMIT 50`, id, `%${id}%`);
  v.requests = all('SELECT * FROM requests WHERE teacher_id=? ORDER BY id DESC LIMIT 30', id);
  return v;
}
function summary() {
  const ts = teachers();
  return { teachers: ts.length, paid: ts.reduce((a, x) => a + x.paid, 0), free: ts.reduce((a, x) => a + x.free, 0), gross: ts.reduce((a, x) => a + x.life_gross, 0), commission: ts.reduce((a, x) => a + x.life_commission + x.life_fees, 0), net: ts.reduce((a, x) => a + x.net, 0), owed: ts.reduce((a, x) => a + x.owed, 0),
    open: one("SELECT COUNT(*) n FROM tickets WHERE status='open'").n, leads: one("SELECT COUNT(*) n FROM contacts WHERE kind='lead' AND COALESCE(lead_stage,'')<>'done'").n,
    requests: one("SELECT COUNT(*) n FROM requests WHERE status IN ('pending','to_staff')").n };
}

/* ---------------- conversations ---------------- */
const logMsg = (cid, dir, text, tid) => run('INSERT INTO msgs(contact_id,ticket_id,dir,text,at) VALUES(?,?,?,?,?)', cid, tid || null, dir, text, now());
const say = (c, key, vars, tid, extra = {}) => enqueue({ userId: c.tg_id, text: fill(pick(key), vars || {}), contactId: c.id, ticketId: tid, ...extra });
const setState = (c, state, ref = null) => { run('UPDATE contacts SET state=?, state_at=?, state_ref=? WHERE id=?', state, state ? now() : null, ref, c.id); Object.assign(c, { state, state_at: now(), state_ref: ref }); };
const openTicketOf = c => one("SELECT * FROM tickets WHERE contact_id=? AND status='open' ORDER BY id DESC LIMIT 1", c.id);
function describe(c) {
  if (c.kind === 'teacher') return `${c.name || c.tg_name} (دكتور)`;
  if (c.kind === 'lead') return `${c.name || c.tg_name || 'دكتور جديد'} (دكتور جديد)`;
  if (c.kind === 'student') { const ids = J(c.teacher_ids, []), ns = ids.map(id => (one('SELECT name FROM teachers WHERE id=?', id) || {}).name).filter(Boolean); return `${c.name || c.tg_name} (طالب${ns.length ? ' عند ' + ns.join('، ') : ''})`; }
  return `${c.tg_name || 'حد'} (لسه مش معروف)`;
}
async function identify(c, phone) {
  let u = null; try { u = await findUser(phone); } catch (e) { console.error('ncare identify', e.message); }
  if (!u) { run('UPDATE contacts SET phone=COALESCE(phone,?) WHERE id=?', phone, c.id); return null; }
  const isT = u.role === 'TEACHER' || u.role === 'ADMIN', tids = [...new Set((u.enrollments || []).filter(e => !e.isExpired).concat(u.enrollments || []).map(e => e.course && e.course.author && e.course.author.id).filter(Boolean))];
  const kind = c.kind === 'lead' && isT ? 'lead' : isT ? 'teacher' : 'student';
  run('UPDATE contacts SET phone=?, nerdio_id=?, name=?, kind=?, teacher_ids=? WHERE id=?', u.mobileNumber || phone, u.id, (u.fullName || '').trim(), kind, JSON.stringify(isT ? [] : tids), c.id);
  Object.assign(c, { phone: u.mobileNumber || phone, nerdio_id: u.id, name: (u.fullName || '').trim(), kind, teacher_ids: JSON.stringify(isT ? [] : tids) });
  c._user = u; return u;
}
const verified = c => samePhone(c.phone_tg, c.phone);

// a short «thank you / great / God bless» with no question: nothing to solve, so the system stays quiet
const RE_NICE = /(شكر|متشكر|تسلم|حبيبي|يغال|ربنا|الحمد|الله يسلم|تمام|ماشي|اوك|أوك|\bok\b|جميل|حلو|ما ?شاء|منور|نورت|يسلم|جزاك|بارك|حاضر|ايوه|أيوه|خلاص|كله تمام|❤|♥|🌹|🌷|👍|🙏|😍|💙|💯|🤍)/i;
const RE_ASK = /[?؟]|مش (شغال|راضي|عارف|بيفتح|ظاهر|بيشتغل)|عايز|عاوز|محتاج|ازاي|إزاي|ليه|فين|امتى|إمتى|ممكن|مشكل|مقفول|اتقفل|مبيفتحش|بس /;
function isChat(s) {
  const t = String(s || '').trim(); if (!t || t.length > 80) return false;
  const t2 = t.replace(/(مفيش|مافيش|مش) مشكل[هة]?/g, '');
  if (RE_ASK.test(t2) || RE_DEV.test(t) || RE_PW.test(t)) return false;
  return RE_NICE.test(t) || /^[\p{Extended_Pictographic}\s\p{P}‍️]+$/u.test(t);
}
// greeting once a day at most: the rest is for customer service
function greet(c, tid) {
  if (c.greeted_at && now() - c.greeted_at < 864e5) return;
  run('UPDATE contacts SET greeted_at=? WHERE id=?', now(), c.id); c.greeted_at = now();
  say(c, 'msg_known_greeting', { 'الاسم': callName(c) }, tid);
}
async function onIncoming(x) {
  const uid = String(x.user_id); let c = one('SELECT * FROM contacts WHERE tg_id=?', uid);
  const tgPhone = x.phone ? '+' + String(x.phone).replace(/^\+/, '') : null;
  if (!c) { run('INSERT INTO contacts(tg_id,tg_name,tg_username,phone,phone_tg,created_at,last_msg_at) VALUES(?,?,?,?,?,?,?)', uid, x.name || null, x.username || null, tgPhone, tgPhone, now(), now()); c = one('SELECT * FROM contacts WHERE tg_id=?', uid); }
  else { run('UPDATE contacts SET tg_name=COALESCE(?,tg_name), tg_username=COALESCE(?,tg_username), phone_tg=COALESCE(?,phone_tg), phone=COALESCE(phone,?), last_msg_at=? WHERE id=?', x.name, x.username, tgPhone, tgPhone, now(), c.id); c = one('SELECT * FROM contacts WHERE id=?', c.id); }
  const body = String(x.text || '').trim() || (x.media ? `[${x.media}]` : '');
  const t0 = openTicketOf(c); logMsg(c.id, 'in', body, t0 && t0.id);
  if (!allowed({ contactId: c.id })) return; // test mode: real people's messages are only recorded, the system does nothing with them
  if (c.kind === 'unknown' && c.phone && !c.nerdio_id) await identify(c, c.phone);

  // a teacher answering a device request that customer service sent him (١ موافق / ٢ رافض)
  if (c.state === 'awaiting_approval') { const ch = menuChoice(body); if (ch === 1 || ch === 2) { await decideRequest(c.state_ref, ch === 1, 'الدكتور'); setState(c, null); await nextApproval(c); return; } }
  if (c.state === 'awaiting_rating') {
    const r = parseRating(body);
    if (r && now() - c.state_at < num('rating_hours') * 3600e3) { run('UPDATE tickets SET rating=?, rating_note=? WHERE id=?', r.rating, r.note || null, c.state_ref); setState(c, null); say(c, 'msg_rating_thanks'); if (r.rating <= 2) toOwner(`⚠️ تقييم ضعيف ${r.rating}/5 في دعم Nerdio من ${describe(c)}${r.note ? `\n«${r.note}»` : ''}`); return; }
    setState(c, null);
  }
  if (c.state === 'awaiting_feedback') {
    const r = parseRating(body), fresh = now() - c.state_at < num('feedback_days') * 864e5;
    if (r && fresh) { saveFeedback(c, r, c.state_ref); setState(c, null); say(c, 'msg_rating_thanks'); return; }
    if (!fresh) setState(c, null);
  }
  if (!t0 && !c.state && c.kind !== 'teacher' && c.kind !== 'lead') { // a student answering the feedback that was sent in the app
    const r = parseRating(body), camp = one('SELECT id FROM campaigns WHERE to_students=1 AND sent_at>? ORDER BY sent_at DESC LIMIT 1', now() - num('feedback_days') * 864e5);
    if (r && camp && body.length < 400) { saveFeedback(c, r, camp.id, 'student'); say(c, 'msg_rating_thanks'); return; }
  }
  if (c.state === 'awaiting_menu') {
    const ch = menuChoice(body);
    if (ch === 1 || ch === 2) { run('UPDATE contacts SET kind=? WHERE id=?', ch === 1 ? 'student' : 'teacher', c.id); c.kind = ch === 1 ? 'student' : 'teacher'; setState(c, 'awaiting_phone'); say(c, 'msg_ask_phone', {}, t0 && t0.id); return; }
    if (ch === 3) { run("UPDATE contacts SET kind='lead', lead_stage='talking', lead_since=?, stage_at=?, greeted_at=? WHERE id=?", now(), now(), now(), c.id); c.kind = 'lead'; setState(c, null); say(c, 'msg_lead_greeting', {}, t0 && t0.id);
      if (t0) toStaff(`🆕 #${t0.id}: دكتور عايز يسجل على المنصة`, ticketRows(t0, c)); toOwner(`🆕 دكتور جديد كلّم Nerdio وعايز يسجل: ${c.tg_name || ''}`); return; }
    if (!findPhone(body)) { setState(c, null); if (t0) toStaff(`💬 #${t0.id}: ${escH(describe(c))} كتب «${escH(body.slice(0, 300))}» ومختارش من القايمة. كمّلوا معاه.`, ticketRows(t0, c)); return; }
    c.state = 'awaiting_phone';
  }
  if (c.state === 'awaiting_lead_phone') { const p = findPhone(body); if (p) { run('UPDATE contacts SET phone=? WHERE id=?', p, c.id); setState(c, null); if (t0) toStaff(`📱 #${t0.id}: الدكتور الجديد بعت رقمه ${escH(p)}`); return; } setState(c, null); }
  if (c.state === 'awaiting_phone') {
    const p = findPhone(body); setState(c, null);
    if (p) {
      const u = await identify(c, p);
      if (u) { greet(c, t0 && t0.id); if (t0) { toStaff(`✅ #${t0.id} اتعرف: ${escH(describe(c))}`, ticketRows(t0, c)); if (t0.first_text) await detectRequest(c, t0, t0.first_text); } }
      else { say(c, 'msg_phone_not_found', {}, t0 && t0.id); if (t0) toStaff(`❔ #${t0.id}: بعت رقم ${escH(p)} ومش موجود على Nerdio`, ticketRows(t0, c)); }
      return;
    }
  }
  if (isChat(body)) return; // «شكراً / جميل / ربنا يوفقكم»: recorded, nothing sent, no new problem
  if (t0) { await detectRequest(c, t0, body); return; } // an open problem: customer service is on it, the system stays quiet
  const r = run('INSERT INTO tickets(contact_id,first_text,opened_at) VALUES(?,?,?)', c.id, body, now()), t = one('SELECT * FROM tickets WHERE id=?', Number(r.lastInsertRowid));
  run('UPDATE msgs SET ticket_id=? WHERE contact_id=? AND ticket_id IS NULL AND at>=?', t.id, c.id, now() - 5000);
  if (c.kind === 'student' || c.kind === 'teacher' || (c.kind === 'lead' && c.name)) greet(c, t.id);
  else if (c.kind === 'lead') { if (!c.greeted_at || now() - c.greeted_at > 864e5) { run('UPDATE contacts SET greeted_at=? WHERE id=?', now(), c.id); say(c, 'msg_lead_greeting', {}, t.id); } }
  else { say(c, 'msg_menu', {}, t.id); setState(c, 'awaiting_menu'); }
  await toStaff(`📩 <b>مشكلة جديدة #${t.id}</b>\nمن: ${escH(describe(c))}\n\n«${escH(body.slice(0, 600))}»`, ticketRows(t, c));
  if (c.kind === 'student') await detectRequest(c, t, body);
}
function onOutgoing(x) {
  if (one('SELECT 1 FROM sent_ids WHERE msg_id=? AND user_id=?', x.msg_id, String(x.user_id))) return;
  const c = one('SELECT * FROM contacts WHERE tg_id=?', String(x.user_id)); if (!c) return;
  const t = openTicketOf(c); logMsg(c.id, 'staff', x.text || '[ملف]', t && t.id);
  if (t) run('UPDATE tickets SET first_reply_at=COALESCE(first_reply_at,?), handoff=1, staff_at=? WHERE id=?', now(), now(), t.id); // a person took it: the assistant steps back
  if (c.state === 'awaiting_menu' || c.state === 'awaiting_phone') setState(c, null);
}
function closeTicket(id) {
  const t = one('SELECT * FROM tickets WHERE id=?', id) || (() => { throw err('مش موجودة', 404); })(); if (t.status === 'closed') return { already: true };
  run("UPDATE tickets SET status='closed', closed_at=?, first_reply_at=COALESCE(first_reply_at,?) WHERE id=?", now(), now(), id);
  const c = one('SELECT * FROM contacts WHERE id=?', t.contact_id); say(c, 'msg_rating', { 'الاسم': callName(c) || 'بيك' }, id); setState(c, 'awaiting_rating', id);
  return { ok: true };
}
function saveFeedback(c, r, campaignId, who) {
  const w = who || (c.kind === 'teacher' ? 'teacher' : 'student'), tid = w === 'teacher' ? c.nerdio_id : (J(c.teacher_ids, [])[0] || null);
  run('INSERT INTO feedback(contact_id,teacher_id,who,rating,text,campaign_id,at) VALUES(?,?,?,?,?,?,?)', c.id, tid, w, r.rating, r.note || null, campaignId || null, now());
}

/* ---------------- «مساعد خدمة العملاء» (AI, human style) ---------------- */
const AI_SYS = `انت موظف خدمة عملاء في Nerdio (منصة كورسات أونلاين للدكاترة وطلابهم). بتكتب على تليجرام بالعامية المصرية زي أي موظف حقيقي:
جمل قصيرة، طبيعية، ودودة، إيموجي قليل جداً، من غير تنسيق ولا نقط ولا عناوين، ومن غير تكرار نفس الصيغة كل مرة. متقولش أبداً إنك بوت أو برنامج أو ذكاء اصطناعي، ومتلمحش لكده.
لو حد سألك بشكل مباشر وجاد إذا كنت بوت ولا إنسان: متقولش إنك إنسان، رجّع action=handoff.
القواعد:
- رد بس على الحاجات اللي متأكد منها من المعلومات اللي معاك. أي حاجة فيها فلوس أو دفع أو تفعيل اشتراك أو استرجاع أو شكوى من دكتور أو حاجة مش متأكد منها: action=handoff.
- لو عايز يغير الجهاز اللي بيتفرج منه: action=device. لو نسي الباسورد أو عايز باسورد جديد: action=password.
- لو المشكلة اتحلت والشخص شكر أو قال تمام: action=solved.
- متخترعش لينكات أو أسعار أو مواعيد.
رجّع JSON بس بالشكل ده: {"action":"reply|handoff|device|password|solved","text":"الرد اللي هيتبعت"}`;
const RE_DEV = /(غيرت|غيّرت|جبت|اشتريت|بدلت)\s*(ال)?(موبايل|تليفون|جهاز|فون|لابتوب|ايباد|آيباد)|موبايل(ي)?\s*(جديد|اتسرق|ضاع|باظ)|(ريست|reset|تغيير|اغير|أغير|نغير)\s*(ال)?(جهاز|ديفايس|device)|الحساب\s*(اتقفل|مقفول)\s*(على|ع)\s*جهاز/i;
const RE_PW = /(نسيت|ناسي|مش فاكر|تغيير|اغير|أغير|عايز)\s*(ال)?(باسورد|باس|كلمة\s*(السر|المرور)|password)|(باسورد|كلمة السر)\s*(غلط|مش\s*(شغال|راضي))/i;
/* ---------------- device reset / password ---------------- */
async function studentUser(c) { if (c._user) return c._user; if (!c.phone) return null; const u = await findUser(c.phone); if (u) c._user = u; return u; }
// the student asked for a new password / a device reset: customer service gets a card with the facts and decides
async function detectRequest(c, t, text) {
  if (c.kind !== 'student') return;
  const kind = RE_DEV.test(text) ? 'device' : RE_PW.test(text) ? 'password' : null; if (!kind) return;
  if (one("SELECT 1 FROM requests WHERE contact_id=? AND kind=? AND status IN ('pending','to_staff') AND created_at>?", c.id, kind, now() - 864e5)) return;
  let u = null; try { u = await studentUser(c); } catch { /* */ }
  const lines = [`${kind === 'device' ? '📱 <b>طلب تغيير جهاز</b>' : '🔐 <b>طلب باسورد جديد</b>'} #${t.id}`, `من: ${escH(describe(c))}`];
  if (!u) lines.push('⚠️ مش لاقي حسابه على Nerdio');
  else lines.push(`الرقم: ${isSaudi(u.mobileNumber) ? 'سعودي 🇸🇦' : 'مش سعودي'}`, verified(c) ? '✅ رقم تليجرام هو نفس رقم الحساب' : '⚠️ رقم تليجرام مش هو رقم الحساب، اتأكدوا منه الأول');
  let teacherId = null, course = null, recent = 0, last = null;
  if (u && kind === 'device') {
    const ts = await resetsOf(u.id); recent = ts.filter(x => now() - x < num('dev_days') * 864e5).length; last = ts[0] || null;
    const enr = (u.enrollments || []).find(e => !e.isExpired) || (u.enrollments || [])[0]; teacherId = (enr && enr.course && enr.course.author && enr.course.author.id) || null; course = (enr && enr.course && enr.course.title) || null;
    const tn = teacherId && (one('SELECT name FROM teachers WHERE id=?', teacherId) || {}).name;
    lines.push(`غيّر الجهاز ${recent} مرة آخر ${num('dev_days')} يوم. ${fmtAgo(last)}`); if (tn || course) lines.push(`الدكتور: ${escH(tn || '؟')}${course ? ` · كورس ${escH(course)}` : ''}`);
  }
  if (!u) return toStaff(lines.join('\n'), ticketRows(t, c));
  const rq = Number(run('INSERT INTO requests(contact_id,kind,student_id,student_name,teacher_id,course,resets,status,created_at,note) VALUES(?,?,?,?,?,?,?,?,?,?)', c.id, kind, u.id, (u.fullName || '').trim(), teacherId, course, recent, 'to_staff', now(), last ? new Date(last).toISOString() : null).lastInsertRowid);
  const rows = kind === 'device'
    ? [[{ text: '✅ اعمل ريست', callback_data: `devok:${rq}` }, { text: '❌ ارفض', callback_data: `devno:${rq}` }], ...(teacherId && !OWN_IDS.has(teacherId) ? [[{ text: '👨‍⚕️ اسأل دكتوره الأول', callback_data: `devask:${rq}` }]] : [])]
    : [[{ text: '🔐 اعمل باسورد جديد وابعته', callback_data: `devok:${rq}` }, { text: '❌ لأ', callback_data: `devno:${rq}` }]];
  return toStaff(lines.join('\n'), rows);
}
async function resetsOf(uid) {
  try { const b = await NX.read('get:users/[id]/content-device-resets', { id: uid }); const list = Array.isArray(b) ? b : (b && (b.resets || b.data || b.items)) || [];
    return list.map(x => Date.parse(x.createdAt || x.created_at || x.at || 0)).filter(Boolean).sort((a, b) => b - a); } catch { return []; }
}
const fmtAgo = t => { if (!t) return 'أول مرة يطلب تغيير الجهاز.'; const d = Math.floor((now() - t) / 864e5); return `آخر مرة غيّره كانت ${d < 1 ? 'النهارده' : `من ${d} يوم`}.`; };
async function askTeacher(rq) {
  const r = one('SELECT * FROM requests WHERE id=?', rq), t = one('SELECT * FROM teachers WHERE id=?', r.teacher_id);
  if (!t) { run("UPDATE requests SET status='to_staff' WHERE id=?", rq); return; }
  const tc = one('SELECT * FROM contacts WHERE nerdio_id=? ORDER BY last_msg_at DESC LIMIT 1', t.id) || all('SELECT * FROM contacts WHERE phone IS NOT NULL').find(x => samePhone(x.phone, t.phone));
  if (tc && tc.state === 'awaiting_approval' && tc.state_ref !== rq && one("SELECT 1 FROM requests WHERE id=? AND status='pending' AND asked_at IS NOT NULL", tc.state_ref)) return; // one question at a time; the next one after he answers
  const text = fill(pick('msg_doctor_approve'), { 'الطالب': r.student_name || 'طالب', 'الكورس': r.course ? ` (كورس ${r.course})` : '', 'آخر مرة': (r.resets >= num('dev_limit') ? `غيّره ${r.resets} مرات آخر ${num('dev_days')} يوم. ` : '') + fmtAgo(r.note ? Date.parse(r.note) : null) });
  run('UPDATE requests SET asked_at=? WHERE id=?', now(), rq);
  if (tc) { setState(tc, 'awaiting_approval', rq); enqueue({ userId: tc.tg_id, text, contactId: tc.id }); }
  else { const to = t.tg_username ? '@' + t.tg_username : t.phone; if (!to) { run("UPDATE requests SET status='to_staff' WHERE id=?", rq); return; }
    enqueue({ to, name: t.name, text, after: `tch:${t.id}` }); setTimeout(() => { const c2 = one('SELECT * FROM contacts WHERE nerdio_id=?', t.id); if (c2) setState(c2, 'awaiting_approval', rq); }, 90e3); }
}
async function nextApproval(tc) { const r = one("SELECT r.id FROM requests r WHERE r.teacher_id=? AND r.status='pending' AND r.asked_at IS NULL ORDER BY r.id LIMIT 1", tc.nerdio_id); if (r) await askTeacher(r.id); }
async function decideRequest(rq, ok, by) {
  const r = one('SELECT * FROM requests WHERE id=?', rq); if (!r || !['pending', 'to_staff'].includes(r.status)) return;
  const c = one('SELECT * FROM contacts WHERE id=?', r.contact_id), t = c && openTicketOf(c);
  if (r.kind === 'password') {
    if (!ok) { run("UPDATE requests SET status='rejected', decided_at=?, note=? WHERE id=?", now(), by, rq); return toStaff(`🔐 طلب باسورد ${escH(r.student_name || '')}: اترفض (${escH(by)})`); }
    const pw = 'N' + crypto.randomInt(10000000, 99999999);
    await NX.change('patch:users/[id]/password', { id: r.student_id }, { newPassword: pw, confirmNewPassword: pw });
    run("UPDATE requests SET status='done', decided_at=?, note=? WHERE id=?", now(), by, rq);
    if (c) enqueue({ userId: c.tg_id, text: fill(pick('msg_pw_done'), { 'الباسورد': pw }), contactId: c.id, ticketId: t && t.id, dir: 'staff', delay: 1500 });
    return toStaff(`🔐 اتعمل باسورد جديد لـ ${escH(r.student_name || '')} واتبعتله (${escH(by)})`);
  }
  if (ok) { await NX.change('delete:users/[id]/content-device', { id: r.student_id }, { reason: `دعم Nerdio (${by})` }); run("UPDATE requests SET status='done', decided_at=?, note=? WHERE id=?", now(), by, rq); if (c) say(c, 'msg_dev_done', {}, t && t.id, { dir: 'staff', delay: 1500 }); }
  else { run("UPDATE requests SET status='rejected', decided_at=?, note=? WHERE id=?", now(), by, rq); if (c) say(c, 'msg_dev_no', {}, t && t.id, { dir: 'staff', delay: 1500 }); }
  toStaff(`📱 طلب تغيير جهاز ${escH(r.student_name || '')}: ${ok ? 'اتعمل ✅' : 'اترفض ❌'} (${escH(by)})`);
}

/* ---------------- new teachers ---------------- */
function sendSteps(contactId) {
  const c = one('SELECT * FROM contacts WHERE id=?', contactId) || (() => { throw err('مش موجود', 404); })();
  const vid = getS('steps_video'); if (vid && fs.existsSync(vid)) enqueue({ userId: c.tg_id, file: vid, text: '', contactId: c.id, delay: 2500 });
  let text = fill(getS('msg_steps'), { 'الاسم': firstName(c), 'لينك الداشبورد': getS('link_dashboard'), 'لينك البوت': getS('link_bot'), 'لينك القناة': getS('link_channel') }).replace(/دكتور \{الاسم\}/g, 'دكتور').replace(/\{[^}]+\}/g, '');
  if (!c.phone) text += '\n\n' + getS('msg_steps_ask_phone');
  enqueue({ userId: c.tg_id, text, contactId: c.id, delay: 9000 });
  run("UPDATE contacts SET kind=CASE WHEN kind IN ('unknown','lead') THEN 'lead' ELSE kind END, lead_stage='steps_sent', steps_sent_at=?, stage_at=?, lead_since=COALESCE(lead_since,?), lead_alerted_at=NULL WHERE id=?", now(), now(), now(), c.id);
  if (!c.phone) setState(c, 'awaiting_lead_phone');
  return { ok: true };
}
function leadReminder(id) { const c = one('SELECT * FROM contacts WHERE id=?', id) || (() => { throw err('مش موجود', 404); })(); enqueue({ userId: c.tg_id, text: fill(pick('msg_lead_reminder'), { 'الاسم': firstName(c) }).replace(/\{[^}]+\}/g, ''), contactId: c.id }); run('UPDATE contacts SET lead_alerted_at=? WHERE id=?', now(), id); return { ok: true }; }
const leads = () => all("SELECT * FROM contacts WHERE kind='lead' OR lead_stage='done' ORDER BY (lead_stage='done'), COALESCE(stage_at, created_at) DESC LIMIT 300");

/* ---------------- teachers: messages, settle ---------------- */
function toTeacher(t, text, after) {
  const c = one('SELECT * FROM contacts WHERE nerdio_id=? ORDER BY last_msg_at DESC LIMIT 1', t.id) || all('SELECT * FROM contacts WHERE phone IS NOT NULL').find(x => samePhone(x.phone, t.phone));
  if (c) { enqueue({ userId: c.tg_id, text, contactId: c.id, delay: after && after.delay }); return c; }
  const to = t.tg_username ? '@' + t.tg_username : t.phone; if (!to) throw err('الدكتور ملوش رقم ولا يوزر');
  enqueue({ to, name: t.name, text, after: `tch:${t.id}`, delay: after && after.delay }); return null;
}
function settle(id, auto) {
  const t = one('SELECT * FROM teachers WHERE id=?', id) || (() => { throw err('مش موجود', 404); })(); const owed = owedOf(t); if (owed <= 0) throw err('مفيش عليه فلوس');
  toTeacher(t, fill(pick('msg_settle'), { 'الاسم': t.name, 'المبلغ': money(owed) })); run('UPDATE teachers SET settle_asked_at=? WHERE id=?', now(), id);
  if (auto) toOwner(`💰 اتبعت طلب تقفيل حساب لـ ${t.name}: ${money(owed)} جنيه`);
  return { ok: true };
}
// stop a teacher: his role on Nerdio goes from teacher to student, he gets a message, and he waits in «موقوفين» (can be brought back)
async function suspend(id, by) {
  const t = one('SELECT * FROM teachers WHERE id=?', id) || (() => { throw err('مش موجود', 404); })();
  if (t.own) throw err('دي أكاديمية من أكاديمياتنا، مينفعش توقفها من هنا');
  await NX.change('patch:users/[id]/role', { id }, { role: 'STUDENT' });
  run('UPDATE teachers SET suspended_at=?, suspended_by=? WHERE id=?', now(), by || null, id);
  try { toTeacher(t, getS('msg_suspend')); } catch (e) { console.error('ncare suspend msg', e.message); }
  return { ok: true };
}
async function restore(id) {
  const t = one('SELECT * FROM teachers WHERE id=?', id) || (() => { throw err('مش موجود', 404); })();
  await NX.change('patch:users/[id]/role', { id }, { role: 'TEACHER' });
  run('UPDATE teachers SET suspended_at=NULL, suspended_by=NULL WHERE id=?', id);
  try { toTeacher(t, getS('msg_restore')); } catch (e) { console.error('ncare restore msg', e.message); }
  return { ok: true };
}
function addPayment(id, b) {
  const amount = Number(toEn(b.amount)); if (!(amount > 0)) throw err('اكتب المبلغ'); if (!b.paid_on) throw err('اكتب التاريخ');
  run('INSERT INTO payments(teacher_id,amount,paid_on,method,note,created_at) VALUES(?,?,?,?,?,?)', id, amount, String(b.paid_on).slice(0, 10), b.method || null, b.note || null, now()); return { ok: true };
}
function askOne(id) { const t = one('SELECT * FROM teachers WHERE id=?', id) || (() => { throw err('مش موجود', 404); })(); const c = toTeacher(t, pick('msg_feedback')); if (c) setState(c, 'awaiting_feedback', null); return { ok: true }; }

/* ---------------- feedback campaigns (teachers on Telegram, students inside the app) ---------------- */
function storeLine() { return fill(pick('msg_store_line'), { appstore: getS('store_appstore'), googleplay: getS('store_googleplay'), appgallery: getS('store_appgallery') }); }
async function campaign({ text, to_students, to_teachers, with_store, auto }) {
  if (!to_students && !to_teachers) throw err('اختار الطلاب أو المعلمين');
  const msg = (text && String(text).trim()) || pick('msg_feedback'), full = msg + (with_store ? '\n\n' + storeLine() : '');
  const id = Number(run('INSERT INTO campaigns(text,to_students,to_teachers,with_store,auto,sent_at) VALUES(?,?,?,?,?,?)', msg, to_students ? 1 : 0, to_teachers ? 1 : 0, with_store ? 1 : 0, auto ? 1 : 0, now()).lastInsertRowid);
  let n = 0;
  if (to_teachers) { let delay = 5000; for (const t of all('SELECT * FROM teachers WHERE deleted=0 AND own=0 AND suspended_at IS NULL')) { try { const c = toTeacher(t, full, { delay }); if (c) setState(c, 'awaiting_feedback', id); n++; } catch { run('UPDATE campaigns SET errors=errors+1 WHERE id=?', id); } delay += 20e3 + Math.random() * 20e3; } }
  if (to_students && !isLive()) run('UPDATE campaigns SET errors=errors WHERE id=?', id);
  if (to_students && isLive()) {
    const st = await TU.status(), me = st.me && st.me.username, line = me ? `\n\nابعتلنا تقييمك من ١ لـ ٥ هنا: https://t.me/${me}` : '';
    (async () => { for (const t of all('SELECT courses FROM teachers WHERE deleted=0 AND own=0 AND suspended_at IS NULL')) for (const co of J(t.courses, [])) { if (!(co.paid + co.free)) continue;
      try { await NX.change('post:courses/[courseId]/announcements', { courseId: co.id }, { title: 'رأيك يهمنا ⭐', content: full + line, body: full + line, message: full + line }); run('UPDATE campaigns SET sent_count=sent_count+1 WHERE id=?', id); } catch (e) { run('UPDATE campaigns SET errors=errors+1 WHERE id=?', id); console.error('ncare announce', e.message); }
      await sleep(500); } })().catch(e => console.error('ncare students', e));
  }
  run('UPDATE campaigns SET sent_count=sent_count+? WHERE id=?', n, id);
  return { id, teachers: n };
}
function feedbackList() {
  return { feedback: all('SELECT f.*, c.name cname, c.tg_name, t.name tname FROM feedback f LEFT JOIN contacts c ON c.id=f.contact_id LEFT JOIN teachers t ON t.id=f.teacher_id ORDER BY f.at DESC LIMIT 300'),
    ratings: all('SELECT tk.id, tk.rating, tk.rating_note, tk.closed_at at, tk.first_text, c.name cname, c.tg_name, c.kind FROM tickets tk JOIN contacts c ON c.id=tk.contact_id WHERE tk.rating IS NOT NULL ORDER BY tk.closed_at DESC LIMIT 300'),
    campaigns: all('SELECT * FROM campaigns ORDER BY id DESC LIMIT 20') };
}

/* ---------------- monthly report ---------------- */
const prevMonth = m => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 2, 1)); return d.toISOString().slice(0, 7); };
function monthData(m) {
  const start = Date.parse(m + '-01T00:00:00Z') - 2 * 3600e3, nm = (() => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7); })(), end = Date.parse(nm + '-01T00:00:00Z') - 2 * 3600e3;
  const a = new Map(all('SELECT * FROM snapshots WHERE month=?', m).map(x => [x.teacher_id, x])), b = new Map(all('SELECT * FROM snapshots WHERE month=?', nm).map(x => [x.teacher_id, x]));
  const ts = all('SELECT * FROM teachers WHERE deleted=0 AND own=0 AND suspended_at IS NULL'), rows = ts.map(t => { const s = a.get(t.id), e = b.get(t.id) || { revenue_cent: t.revenue_cent, students: t.students_count, paid: t.paid, free: t.free };
    return { name: t.name, revenue: s ? (e.revenue_cent - s.revenue_cent) / 100 : null, new_students: s ? e.students - s.students : null, paid: e.paid, free: e.free, low: t.low, owed: owedOf(t) }; });
  const known = rows.filter(r => r.revenue != null), sorted = [...known].sort((x, y) => y.revenue - x.revenue);
  const tk = all('SELECT * FROM tickets WHERE opened_at>=? AND opened_at<?', start, end), rep = tk.filter(x => x.first_reply_at), rat = tk.filter(x => x.rating);
  const fb = all('SELECT * FROM feedback WHERE at>=? AND at<?', start, end);
  const newLeads = all('SELECT * FROM contacts WHERE lead_since>=? AND lead_since<?', start, end);
  return { month: m, baseline: known.length > 0, revenue: known.reduce((s, r) => s + r.revenue, 0), commission_rate_note: 'عمولتك على حسب نسبة كل دكتور',
    top: sorted.slice(0, 5), bottom: sorted.slice(-5).reverse(), teachers: rows.length, no_courses: ts.filter(t => !J(t.courses, []).length).length,
    paid: ts.reduce((s, t) => s + t.paid, 0), free: ts.reduce((s, t) => s + t.free, 0), low: ts.reduce((s, t) => s + t.low, 0), owed: rows.reduce((s, r) => s + r.owed, 0),
    tickets: tk.length, avg_reply_min: rep.length ? Math.round(rep.reduce((s, x) => s + (x.first_reply_at - x.opened_at), 0) / rep.length / 6e4) : null,
    rating: rat.length ? +(rat.reduce((s, x) => s + x.rating, 0) / rat.length).toFixed(1) : null, feedback: fb.length, feedback_avg: fb.length ? +(fb.reduce((s, x) => s + (x.rating || 0), 0) / fb.length).toFixed(1) : null,
    new_leads: newLeads.length, converted: newLeads.filter(x => x.lead_stage === 'done').length, requests: one('SELECT COUNT(*) n FROM requests WHERE created_at>=? AND created_at<?', start, end).n };
}
function monthText(d) {
  const L1 = [`📈 <b>تقرير Nerdio: ${d.month}</b>`];
  L1.push(d.baseline ? `إيراد الدكاترة الشهر ده: ${money(d.revenue)} ج` : 'ده أول تقرير، فمقارنة الإيراد هتبدأ من الشهر الجاي.');
  if (d.top.length) L1.push(`🟢 الأحسن: ${d.top.map(x => `${x.name} (${money(x.revenue)})`).join('، ')}`);
  if (d.bottom.length) L1.push(`🔴 الأضعف: ${d.bottom.map(x => `${x.name} (${money(x.revenue)})`).join('، ')}`);
  L1.push(`👥 طلاب دافعين ${money(d.paid)} · مجاني ${money(d.free)}${d.low ? ` · ${d.low} بأقل من السعر الأساسي` : ''}`);
  if (d.no_courses) L1.push(`⚠️ ${d.no_courses} دكتور من غير كورسات`);
  L1.push(`💰 كاش متأخر على الدكاترة: ${money(d.owed)} ج`);
  L1.push(`🆕 دكاترة جداد كلمونا: ${d.new_leads}، وصل منهم لأول طالب دافع: ${d.converted}`);
  L1.push(`🛟 المشاكل: ${d.tickets}${d.avg_reply_min != null ? ` · متوسط الرد ${d.avg_reply_min} د` : ''}${d.rating ? ` · تقييم الحل ${d.rating}/5` : ''}`);
  if (d.feedback) L1.push(`⭐ رأيهم في Nerdio: ${d.feedback_avg}/5 من ${d.feedback} رأي`);
  return L1.join('\n');
}
function reports() { return all('SELECT month, data, ai, at FROM monthly ORDER BY month DESC LIMIT 24').map(r => ({ ...r, data: J(r.data, {}) })); }
function buildMonth(m) { const d = monthData(m); run('INSERT INTO monthly(month,data,at) VALUES(?,?,?) ON CONFLICT(month) DO UPDATE SET data=excluded.data, at=excluded.at', m, JSON.stringify(d), now()); return d; }
async function analyze(m) {
  const C = require('./claude'); if (!D.withAcademy(1, () => C.aiCfg())) throw err('مفيش مفتاح ذكاء اصطناعي متسجل في الإعدادات');
  const d = (one('SELECT data FROM monthly WHERE month=?', m) && J(one('SELECT data FROM monthly WHERE month=?', m).data)) || buildMonth(m);
  const ts = teachers().map(t => ({ name: t.name, courses: t.courses_count, paid: t.paid, free: t.free, low: t.low, net: Math.round(t.net), owed: Math.round(t.owed), commission: t.commission }));
  const fb = all('SELECT who, rating, text FROM feedback ORDER BY at DESC LIMIT 60'), tk = all('SELECT first_text FROM tickets ORDER BY id DESC LIMIT 80').map(x => x.first_text);
  const sys = 'انت مستشار بيزنس لمنصة Nerdio (منصة كورسات أونلاين للدكاترة، دخلها من عمولة على اشتراكات الطلاب). اكتب بالعامية المصرية، مباشر وعملي، بعناوين قصيرة ونقط. اعتمد على الأرقام اللي قدامك بس ومتخترعش أرقام.';
  const prompt = `حلل الشهر ده وقولي: ١) الصورة العامة في ٣ سطور ٢) مين من الدكاترة يستاهل اهتمام أكتر ومين معرض يمشي ولماذا ٣) المشاكل المتكررة اللي محتاجة تتحل في المنصة نفسها ٤) فلوس متأخرة وإزاي أحصلها ٥) ٥ اقتراحات عملية أزود بيها الدكاترة والطلاب الدافعين الشهر الجاي.\n\nأرقام الشهر:\n${JSON.stringify(d)}\n\nالدكاترة:\n${JSON.stringify(ts)}\n\nآراء:\n${JSON.stringify(fb)}\n\nأول رسالة في آخر المشاكل:\n${JSON.stringify(tk)}`;
  const text = await D.withAcademy(1, () => C.ask(sys, [{ role: 'user', content: prompt }], 3000, { kind: 'ncare_report' }));
  if (!text) throw err('الذكاء الاصطناعي مردش، جرّب تاني');
  run('UPDATE monthly SET ai=? WHERE month=?', text, m); return { ai: text };
}

/* ---------------- ticks ---------------- */
let inboxBusy = false;
async function readInbox() {
  if (inboxBusy) return; inboxBusy = true;
  try {
    let rows; try { rows = await TU.inbox(getS('inbox_after')); } catch { return; }
    for (const x of rows) { setS('inbox_after', x.id); try { if (x.out) onOutgoing(x); else await onIncoming(x); } catch (e) { console.error('ncare inbox', e); } }
  } finally { inboxBusy = false; }
}
const once = (k, every) => { const last = Number(getS('t_' + k) || 0); if (now() - last < every) return false; setS('t_' + k, now()); return true; };
async function slowTick() {
  // late answers
  const mins = num('late_minutes') || 30;
  for (const t of all("SELECT * FROM tickets WHERE status='open' AND first_reply_at IS NULL AND late_alerted=0 AND opened_at<?", now() - mins * 6e4)) {
    const c = one('SELECT * FROM contacts WHERE id=?', t.contact_id); run('UPDATE tickets SET late_alerted=1 WHERE id=?', t.id);
    await toOwner(`⏰ مشكلة #${t.id} في دعم Nerdio عدى عليها ${mins} دقيقة من غير رد\nمن: ${describe(c)}\n«${String(t.first_text || '').slice(0, 300)}»`);
  }
  // doctor didn't answer a device request → staff
  for (const r of all("SELECT * FROM requests WHERE status='pending' AND asked_at IS NOT NULL AND asked_at<?", now() - num('approve_hours') * 3600e3)) {
    run("UPDATE requests SET status='to_staff' WHERE id=?", r.id); const t = one('SELECT name FROM teachers WHERE id=?', r.teacher_id) || {};
    await toStaff(`📱 الدكتور ${escH(t.name || '')} مردش على طلب تغيير جهاز الطالب ${escH(r.student_name || '')} من ${num('approve_hours')} ساعة.`, [[{ text: '✅ اعمل ريست', callback_data: `devok:${r.id}` }, { text: '❌ ارفض', callback_data: `devno:${r.id}` }]]);
  }
  if (!once('hourly', 55 * 6e4)) return;
  // stuck new teachers
  const days = num('lead_stuck_days') || 3, LBL = { steps_sent: 'اتبعتله الخطوات ولسه مفتحش حساب', account: 'فتح حساب ولسه مرفعش كورس', first_course: 'رفع كورس ولسه مفيش طالب دفع' };
  for (const c of all("SELECT * FROM contacts WHERE kind='lead' AND lead_stage IN ('steps_sent','account','first_course') AND stage_at<? AND (lead_alerted_at IS NULL OR lead_alerted_at<?)", now() - days * 864e5, now() - 3 * 864e5)) {
    run('UPDATE contacts SET lead_alerted_at=? WHERE id=?', now(), c.id); await toOwner(`🧭 دكتور جديد واقف: ${c.name || c.tg_name || ''}\n${LBL[c.lead_stage]} من أكتر من ${days} أيام. تقدر تبعتله تذكير من «دكاترة Nerdio» ← الجداد.`);
  }
  // settle requests
  if (NX.connected() && getS('settle_mode') !== 'off') for (const t of all('SELECT * FROM teachers WHERE deleted=0 AND own=0 AND suspended_at IS NULL AND owed_since IS NOT NULL')) {
    const owed = owedOf(t); if (owed <= 0) continue; if (t.settle_asked_at && now() - t.settle_asked_at < 7 * 864e5) continue;
    const due = owed >= num('settle_amount') || now() - t.owed_since > num('settle_days') * 864e5; if (!due) continue;
    run('UPDATE teachers SET settle_asked_at=? WHERE id=?', now(), t.id); await toOwner(`💰 ${t.name} عليه ${money(owed)} جنيه. لو عايز تطلب منه تقفيل الحساب: «دكاترة Nerdio» ← ملفه ← «اطلب من الدكتور تقفيل الحساب».`);
  }
  const day = L().dayStr(), hm = L().localHM(), m = day.slice(0, 7);
  // monthly feedback (a different wording every month)
  if (getS('fb_on') === '1' && Number(day.slice(8)) >= num('fb_day') && hm >= '12:00' && getS('fb_month') !== m && NX.connected()) {
    setS('fb_month', m); await toOwner('📣 ميعاد فيدباك الشهر جه. مفيش حاجة هتتبعت غير لما تدوس إنت: «دكاترة Nerdio» ← الفيدباك ← «ابعت».');
  }
  // monthly report (free numbers) for last month
  if (Number(day.slice(8)) >= num('report_day') && hm >= '10:00' && getS('report_month') !== m) {
    setS('report_month', m); const d = buildMonth(prevMonth(m)); await toOwner(monthText(d).replace(/<\/?b>/g, '') + '\n\nللتحليل والاقتراحات: «دكاترة Nerdio» ← التقرير الشهري ← «حلّلي الشهر».');
  }
  // numbers from Nerdio every 30 minutes
  if (NX.connected() && once('sync', 30 * 6e4)) sync().catch(e => console.error('ncare sync', e.message));
}
let started = false;
function start() {
  if (started) return; started = true;
  if (getS('v2443') !== '1') { run('DELETE FROM outq'); if (getS('settle_mode') === 'send') setS('settle_mode', 'notify'); setS('live', '0'); setS('ai_on', '0'); setS('v2443', '1'); } // the update starts in test mode, with nothing left waiting to go out
  setInterval(() => { readInbox().catch(() => {}); flushQueue().catch(() => {}); }, 4000);
  setInterval(() => { pollBot().catch(() => {}); }, 2000);
  setInterval(() => { slowTick().catch(e => console.error('ncare tick', e)); }, 60e3);
}

/* ---------------- settings for the page ---------------- */
function settingsGet() { const o = {}; for (const k of Object.keys(DEF)) if (!SECRET.includes(k) && !['bot_offset', 'inbox_after', 'staff_chats', 'bot_code'].includes(k)) o[k] = getS(k); o.bot_token_set = !!getS('bot_token'); return o; }
const sentLog = () => all('SELECT * FROM sent_log ORDER BY id DESC LIMIT 300');
function settingsSet(b) {
  for (const [k, v] of Object.entries(b || {})) { if (!(k in DEF) || ['bot_offset', 'inbox_after', 'staff_chats', 'bot_code', 'steps_video', 'steps_video_name', 'bot_username'].includes(k)) continue; if (k === 'bot_token' && !v) continue; setS(k, typeof v === 'string' ? v.trim() : v); }
  if (b && b.bot_token) { setS('bot_offset', 0); tgb('deleteWebhook', {}).then(() => tgb('getMe')).then(m => m && setS('bot_username', m.username)); }
  return { ok: true };
}
function saveVideo(file) {
  if (!file || !file.buf) throw err('مفيش فيديو'); const dir = path.join(D.DATA_DIR, 'ncare'); fs.mkdirSync(dir, { recursive: true });
  const fp = path.join(dir, 'steps-video' + (path.extname(file.name || '') || '.mp4')); fs.writeFileSync(fp, file.buf); setS('steps_video', fp); setS('steps_video_name', file.name || 'video'); return { ok: true };
}
async function status() {
  let code = getS('bot_code'); if (!code) { code = crypto.randomBytes(6).toString('hex'); setS('bot_code', code); }
  const u = getS('bot_username');
  return { nerdio: { connected: NX.connected(), expired: NX.expired(), account: NX.account(), mcp_url: NX.mcpUrl() }, telegram: await TU.status(), bot: u || null, bot_set: !!getS('bot_token'), staff_link: u ? `https://t.me/${u}?start=staff_${code}` : null,
    staff_count: staffChats().length, last_sync: Number(getS('last_sync')) || null, sync_error: getS('sync_error') || null, live: isLive(), test_phones: testList(), ai: (() => { try { return !!D.withAcademy(1, () => require('./claude').aiCfg()); } catch { return false; } })() };
}
const tickets = st => all(`SELECT t.*, c.name cname, c.tg_name, c.tg_username, c.kind, c.teacher_ids, c.id cid FROM tickets t JOIN contacts c ON c.id=t.contact_id WHERE t.status=? ORDER BY ${st === 'open' ? 't.opened_at' : 't.closed_at DESC'} LIMIT 200`, st === 'closed' ? 'closed' : 'open')
  .map(x => ({ ...x, teacher_names: J(x.teacher_ids, []).map(id => (one('SELECT name FROM teachers WHERE id=?', id) || {}).name).filter(Boolean) }));
const ticketMsgs = id => all('SELECT dir, text, at FROM msgs WHERE ticket_id=? ORDER BY id', id);
const requests = () => all("SELECT r.*, t.name tname FROM requests r LEFT JOIN teachers t ON t.id=r.teacher_id ORDER BY (r.status IN ('pending','to_staff')) DESC, r.id DESC LIMIT 200");
function setKind(id, kind) { if (!['student', 'teacher', 'lead', 'unknown'].includes(kind)) throw err('نوع غلط'); run("UPDATE contacts SET kind=?, lead_stage=CASE WHEN ?='lead' THEN COALESCE(lead_stage,'talking') ELSE lead_stage END, lead_since=CASE WHEN ?='lead' THEN COALESCE(lead_since,?) ELSE lead_since END WHERE id=?", kind, kind, kind, now(), id); return { ok: true }; }

module.exports = { suspend, restore, suspendedList, start, sync, status, summary, teachers, teacher, addPayment, delPayment: id => run('DELETE FROM payments WHERE id=?', id), settle, askOne, leads, sendSteps, leadReminder, setKind,
  tickets, ticketMsgs, closeTicket, feedbackList, campaign, requests, decideRequest, reports, buildMonth, analyze, prevMonth, settingsGet, settingsSet, saveVideo,
  replies: () => all('SELECT * FROM replies ORDER BY ord,id'), saveReply: b => { if (!b.title || !b.text) throw err('اكتب العنوان والرد'); if (b.id) run('UPDATE replies SET title=?, text=? WHERE id=?', b.title, b.text, b.id); else run('INSERT INTO replies(title,text) VALUES(?,?)', b.title, b.text); return { ok: true }; },
  sentLog, isLive, delReply: id => run('DELETE FROM replies WHERE id=?', id), TU, NX, _run: { readInbox, flushQueue, slowTick, db }, _t: { isChat, normPhone, findPhone, parseRating, menuChoice, pick, variants, samePhone } };
