'use strict';
// v2.44 «دكاترة Nerdio»: following up the teachers who use Nerdio (the platform owner only).
// - a file per teacher (courses, prices, paid / free students, commission, cost, balance, payments) from Nerdio (admin link, ncmcp.js)
// - Nerdio's support Telegram account (tguser, acc "nerdio"): the system only READS it (who wrote, what's waiting for a reply);
//   customer service replies themselves. The one thing it sends there is the feedback, when the owner presses the button.
// - a tools bot for customer service: device reset, new password, a student's data, a new teacher (name + phone), late-reply alerts
// - from v2.44.4 the commission rate and the settlement (with the receipt) are done on Nerdio itself from the teacher's file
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
for (const [c, d] of [['excluded', 'INTEGER DEFAULT 0'], ['excluded_at', 'INTEGER'], ['rate', 'REAL'], ['first_course_at', 'TEXT'], ['last_paid_at', 'TEXT']]) { try { db.exec(`ALTER TABLE teachers ADD COLUMN ${c} ${d}`); } catch { /* there */ } }
for (const [c, d] of [['await_since', 'INTEGER'], ['await_alerted', 'INTEGER DEFAULT 0'], ['id_tried', 'INTEGER DEFAULT 0'], ['added_by', 'TEXT']]) { try { db.exec(`ALTER TABLE contacts ADD COLUMN ${c} ${d}`); } catch { /* there */ } }
db.exec('CREATE TABLE IF NOT EXISTS rec_done(id INTEGER PRIMARY KEY, teacher_id TEXT, kind TEXT, at INTEGER)');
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
const HIDE_SEED = ['707e1f5f-4d03-4666-9f4a-8f77c0f55fcd', 'd1a3692e-4398-4eb3-9ac8-cf60ac73727f'];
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
  late_minutes: '60', lead_stuck_days: '3', dormant_days: '30', usd_rate: '50', rating_hours: '48', feedback_days: '7',
  settle_mode: 'notify', settle_amount: '3000', settle_days: '30',
  fb_day: '10', fb_on: '1', fb_store: '1', report_day: '1',
  dev_limit: '2', dev_days: '30', approve_hours: '24',
  ai_on: '0', live: '1', test_phones: '',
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
const isLive = () => true;
const testList = () => String(getS('test_phones') || '').split(/[\s,،]+/).map(s => s.trim()).filter(Boolean);
function allowed() {
  return true;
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

/* ---------------- the tools bot for customer service ---------------- */
async function tgb(method, params) {
  const token = getS('bot_token'); if (!token) return null;
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params || {}), signal: AbortSignal.timeout(method === 'getUpdates' ? 40e3 : 20e3) }).catch(() => null);
  const j = r ? await r.json().catch(() => null) : null; if (!j || !j.ok) { if (j && method !== 'getUpdates') console.error('ncare bot', method, j.description); return null; } return j.result;
}
const staffChats = () => J(getS('staff_chats'), []);
const kb = rows => ({ reply_markup: { inline_keyboard: rows } });
const escH = s => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
const MENU = { reply_markup: { keyboard: [[{ text: '📱 ريست جهاز' }, { text: '🔐 باسورد جديد' }], [{ text: '🔎 بيانات طالب' }, { text: '🆕 دكتور جديد' }]], resize_keyboard: true, is_persistent: true } };
const botSay = (chat, text, extra) => tgb('sendMessage', { chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true, ...(extra || {}) });
async function toStaff(text, rows) { for (const ch of staffChats()) await botSay(ch, text, rows ? kb(rows) : null); }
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
const botState = chat => J(getS('bs_' + chat), {});
const setBotState = (chat, o) => setS('bs_' + chat, JSON.stringify(o || {}));
const doneCb = new Set(); // a button is done once, even if pressed twice
async function onBotUpdate(u) {
  if (u.message) {
    const chat = String(u.message.chat.id), t = String(u.message.text || '').trim(), who = (u.message.from && u.message.from.first_name) || 'خدمة العملاء';
    const m = /^\/start\s+staff_(\w+)/.exec(t);
    if (m && m[1] === getS('bot_code')) { const l = staffChats(); if (!l.includes(chat)) setS('staff_chats', JSON.stringify([...l, chat])); return botSay(chat, 'تمام ✅ الحساب ده اتربط.\nمن الزراير تحت تقدر تعمل ريست جهاز، باسورد جديد، تشوف بيانات طالب، أو تسجل دكتور جديد. ولو رسالة على حساب Nerdio عدّى عليها ساعة من غير رد هيوصلك تنبيه هنا.', MENU); }
    if (!staffChats().includes(chat)) { if (/^\/start/.test(t)) return botSay(chat, 'البوت ده خاص بفريق Nerdio.'); return; }
    if (/^\/(start|menu)|^(القايمة|القائمة|إلغاء|الغاء)$/.test(t)) { setBotState(chat, {}); return botSay(chat, 'اختار من الزراير تحت 👇', MENU); }
    const modes = { '📱 ريست جهاز': 'device', '🔐 باسورد جديد': 'password', '🔎 بيانات طالب': 'info' };
    if (modes[t]) { setBotState(chat, { mode: modes[t] }); return botSay(chat, 'ابعت رقم موبايل الطالب اللي متسجل بيه على Nerdio'); }
    if (t === '🆕 دكتور جديد') { setBotState(chat, { mode: 'lead', step: 'name' }); return botSay(chat, 'اكتب اسم الدكتور'); }
    const s = botState(chat);
    if (s.mode === 'lead') {
      if (s.step === 'name') { if (t.length < 2) return botSay(chat, 'اكتب اسم الدكتور'); setBotState(chat, { mode: 'lead', step: 'phone', name: t.slice(0, 80) }); return botSay(chat, 'تمام، ابعت رقم موبايله'); }
      const p = findPhone(t); if (!p) return botSay(chat, 'الرقم مش واضح، ابعته تاني (زي 01012345678)');
      setBotState(chat, {}); const r = addLead(s.name, p, who); return botSay(chat, r.msg, MENU);
    }
    const p = findPhone(t);
    if (p) return studentCard(chat, p, s.mode || 'info');
    return botSay(chat, 'اختار من الزراير تحت 👇 أو ابعت رقم الطالب على طول', MENU);
  }
  const q = u.callback_query; if (!q) return;
  const chat = String(q.message && q.message.chat.id), mid = q.message && q.message.message_id, who = (q.from && q.from.first_name) || 'خدمة العملاء';
  const ans = (text, alert) => tgb('answerCallbackQuery', { callback_query_id: q.id, text, show_alert: !!alert });
  const mark = text => tgb('editMessageReplyMarkup', { chat_id: chat, message_id: mid, reply_markup: { inline_keyboard: [[{ text, callback_data: 'x' }]] } });
  if (!staffChats().includes(chat)) return ans('مش مسموح');
  const [act, a] = String(q.data || '').split(':');
  if (act === 'x') return ans();
  if (act === 'no') { await mark('اتلغى'); return ans('اتلغى'); }
  const key = `${chat}:${mid}:${act}`; if (doneCb.has(key)) return ans('اتعملت قبل كده'); doneCb.add(key);
  try {
    if (act === 'dr') {
      const r = one('SELECT * FROM requests WHERE id=?', Number(a)); if (!r || r.status === 'done') return ans('اتعملت قبل كده');
      await NX.change('delete:users/[id]/content-device', { id: r.student_id }, { reason: `دعم Nerdio (${who})` });
      run("UPDATE requests SET status='done', decided_at=?, note=? WHERE id=?", now(), who, r.id);
      await mark('✅ اتعمل ريست للجهاز'); await ans('اتعمل ✅');
      return botSay(chat, `✅ اتعمل ريست لجهاز <b>${escH(r.student_name || '')}</b>.\nقوله يقفل التطبيق ويفتحه من الموبايل الجديد.`);
    }
    if (act === 'pw') {
      const r = one('SELECT * FROM requests WHERE id=?', Number(a)); if (!r || r.status === 'done') return ans('اتعملت قبل كده');
      const pw = 'N' + crypto.randomInt(10000000, 99999999);
      await NX.change('patch:users/[id]/password', { id: r.student_id }, { newPassword: pw, confirmNewPassword: pw });
      run("UPDATE requests SET status='done', decided_at=?, note=? WHERE id=?", now(), who, r.id);
      await mark('✅ اتعمل باسورد جديد'); await ans('اتعمل ✅');
      return botSay(chat, `🔐 الباسورد الجديد لـ <b>${escH(r.student_name || '')}</b>:\n<code>${pw}</code>\nابعتهوله، ويقدر يغيّره من الإعدادات.`);
    }
    if (act === 'wd') { run('UPDATE contacts SET await_since=NULL, await_alerted=0 WHERE id=?', Number(a)); await mark('✓ اترد عليه'); return ans('تمام'); }
    return ans();
  } catch (e) { doneCb.delete(key); return ans(String(e.message).slice(0, 180), true); }
}
// a student's card: who he is, his courses, how often he changed his device, and the buttons
async function studentCard(chat, phone, mode) {
  let u = null; try { u = await findUser(phone); } catch (e) { return botSay(chat, '⚠️ ' + escH(e.message)); }
  if (!u) return botSay(chat, `مش لاقي حساب على Nerdio بالرقم <code>${escH(phone)}</code>. اتأكد من الرقم وابعته تاني.`);
  const enr = u.enrollments || [], courses = enr.slice(0, 8).map(e => { const tid = e.course && e.course.author && e.course.author.id, tn = tid && (one('SELECT name FROM teachers WHERE id=?', tid) || {}).name; return `• ${escH((e.course && e.course.title) || 'كورس')}${tn ? ` (د. ${escH(tn)})` : ''}${e.isExpired ? ' · منتهي' : ''}`; });
  const lines = [`👤 <b>${escH((u.fullName || '').trim())}</b>`, `📞 <code>${escH(u.mobileNumber || '')}</code>${isSaudi(u.mobileNumber) ? ' 🇸🇦' : ''}`];
  if (u.role && u.role !== 'STUDENT') lines.push(`⚠️ الحساب ده ${u.role === 'TEACHER' ? 'معلم' : u.role} مش طالب`);
  lines.push(courses.length ? `📚 كورساته:\n${courses.join('\n')}${enr.length > 8 ? `\n… و${enr.length - 8} كمان` : ''}` : '📚 مش مشترك في كورسات');
  const ts = await resetsOf(u.id), days = num('dev_days') || 30, recent = ts.filter(x => now() - x < days * 864e5).length;
  lines.push(`📱 غيّر جهازه ${recent} مرة آخر ${days} يوم. ${fmtAgo(ts[0])}`);
  if (recent >= (num('dev_limit') || 2)) lines.push(`⚠️ <b>بيغيّر جهازه كتير</b> (${recent} مرات آخر ${days} يوم). اتأكدوا قبل الريست.`);
  const mk = kind => Number(run('INSERT INTO requests(kind,student_id,student_name,resets,status,created_at,note) VALUES(?,?,?,?,?,?,?)', kind, u.id, (u.fullName || '').trim(), recent, 'to_staff', now(), ts[0] ? new Date(ts[0]).toISOString() : null).lastInsertRowid);
  const rows = [];
  if (mode === 'device') rows.push([{ text: '✅ اعمل ريست للجهاز', callback_data: `dr:${mk('device')}` }, { text: '❌ إلغاء', callback_data: 'no' }]);
  else if (mode === 'password') rows.push([{ text: '🔐 اعمل باسورد جديد', callback_data: `pw:${mk('password')}` }, { text: '❌ إلغاء', callback_data: 'no' }]);
  else rows.push([{ text: '📱 ريست جهاز', callback_data: `dr:${mk('device')}` }, { text: '🔐 باسورد جديد', callback_data: `pw:${mk('password')}` }]);
  return botSay(chat, lines.join('\n'), kb(rows));
}
// a new teacher customer service is talking to: followed in «الجداد» until his first paid student
function addLead(name, phone, by) {
  phone = normPhone(phone) || findPhone(phone); if (!phone) throw err('الرقم مش واضح');
  const ex = all("SELECT * FROM contacts WHERE kind='lead' OR lead_stage='done'").find(x => samePhone(x.phone, phone));
  if (ex) return { ok: false, msg: `الدكتور ده متسجل قبل كده في «الجداد» باسم ${escH(ex.name || '')}.` };
  const tc = all('SELECT * FROM teachers WHERE deleted=0').find(x => samePhone(x.phone, phone));
  if (tc && tc.paid > 0) return { ok: false, msg: `ده مش دكتور جديد: <b>${escH(tc.name)}</b> عنده حساب على Nerdio وعنده ${tc.paid} طالب دافع. ملفه في «دكاترة Nerdio».` };
  name = String(name).replace(/^(د|دكتور|dr)\.?\s*/i, '').trim() || name;
  const id = Number(run("INSERT INTO contacts(tg_id,phone,kind,name,lead_stage,lead_since,stage_at,created_at,added_by) VALUES(?,?,'lead',?,'talking',?,?,?,?)", 'lead:' + tail9(phone) + ':' + now(), phone, name, now(), now(), now(), by || null).lastInsertRowid);
  updateLeads();
  const c = one('SELECT * FROM contacts WHERE id=?', id) || {};
  const st = { talking: 'لسه مفتحش حساب على Nerdio', account: 'عنده حساب على Nerdio ولسه مرفعش كورس', first_course: 'رفع كورس ولسه مفيش طالب دفع', done: 'عنده طلاب دافعين بالفعل' }[c.lead_stage] || '';
  return { ok: true, msg: `✅ اتسجل د. ${escH(name)} (<code>${escH(phone)}</code>) في «الجداد».${st ? '\nحالته: ' + st : ''}\nهنتابعه لحد أول طالب يدفع.` };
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
  for (const x of setl.values()) { const k = x.teacher.id, o = past.get(k) || { gross: 0, commission: 0, fees: 0, n: 0, list: [] };
    o.gross += (x.automaticGrossAmountMinor || 0) + (x.manualGrossAmountMinor || 0); o.commission += (x.automaticCommissionAmountMinor || 0) + (x.manualCommissionAmountMinor || 0); o.fees += x.customFeeAmountMinor || 0; o.n++;
    o.list.push({ at: x.settledAt || x.createdAt || null, dir: x.direction || null, amount: (x.transferredAmountMinor || 0) / 100, waived: (x.waivedAmountMinor || 0) / 100, before: (x.balanceBeforeAmountMinor || 0) / 100, num: x.settlementNumber || '', by: (x.createdBy && x.createdBy.fullName) || '' });
    past.set(k, o); }
  for (const o of past.values()) o.list.sort((a, b) => String(b.at).localeCompare(String(a.at)));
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
      const list = []; let paid = 0, free = 0, low = 0, pend = 0, lifeGross = 0, lifeCom = 0, firstCourse = null, lastPaid = null, lastRate = null, lastRateAt = '', p30 = 0, p60 = 0;
      for (const c of by.get(t.id) || []) {
        if (c.createdAt && (!firstCourse || c.createdAt < firstCourse)) firstCourse = c.createdAt;
        const base = c.priceCent || 0, tiers = new Map(); let cp = 0, cf = 0, cl = 0, cu = 0, egp = 0, com = 0;
        if ((c._count && c._count.enrollments) > 0) {
          for (const e of await listEnroll(c.id)) {
            // the money actually received, from the start (every confirmed payment, in EGP as Nerdio records it) and your commission on it
            let got = 0; for (const pm of e.payments || []) if (pm.status === 'CONFIRMED' && !pm.refundedPaymentId) { egp += pm.amountCent || 0; com += pm.commissionAmountCent || 0; got += pm.amountCent || 0;
              if (pm.createdAt && pm.createdAt > lastRateAt) { lastRateAt = pm.createdAt; if (pm.commissionRate != null) lastRate = Number(pm.commissionRate); } if (e.studentId !== c.authorId && pm.createdAt && (!lastPaid || pm.createdAt > lastPaid)) lastPaid = pm.createdAt; }
            if (e.studentId && e.studentId === c.authorId) continue; // the teacher subscribed to his own course: his money counts (Nerdio takes commission on it), but he's not a student
            { const fp = (e.payments || []).filter(pm => pm.status === 'CONFIRMED' && !pm.refundedPaymentId && pm.createdAt).map(pm => Date.parse(pm.createdAt)).sort((a, b) => a - b)[0]; // when this student first paid: last 30 days / the 30 before
              if (fp) { const age = now() - fp; if (age < 30 * 864e5) p30++; else if (age < 60 * 864e5) p60++; } }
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
        fin_fees: ((FIN.past.get(t.id) || {}).fees || 0) / 100 + (f.customFeeAmountMinor || 0) / 100, settlements: (FIN.past.get(t.id) || {}).n || 0, setl_list: ((FIN.past.get(t.id) || {}).list || []).slice(0, 30), p30, p60 };
      const owedSince = owedNow > 0 ? (prev && prev.owed_since) || now() : null;
      const rateNow = t.commissionRate != null ? Number(t.commissionRate) : lastRate;
      run(`INSERT INTO teachers(id,name,phone,tg_username,commission,custom_fees,students_count,revenue_cent,cloud_usd,finance,courses,paid,free,low,created_at,deleted,synced_at,owed_since,own,pending,rate,first_course_at,last_paid_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name, phone=excluded.phone, tg_username=excluded.tg_username, commission=excluded.commission, custom_fees=excluded.custom_fees, students_count=excluded.students_count,
        revenue_cent=excluded.revenue_cent, cloud_usd=excluded.cloud_usd, finance=excluded.finance, courses=excluded.courses, paid=excluded.paid, free=excluded.free, low=excluded.low, created_at=excluded.created_at, deleted=0, synced_at=excluded.synced_at, owed_since=excluded.owed_since, own=excluded.own, pending=excluded.pending, rate=excluded.rate, first_course_at=excluded.first_course_at, last_paid_at=excluded.last_paid_at`,
        t.id, (t.fullName || '').trim(), t.mobileNumber || null, t.telegramUsername || null, t.commissionRate != null ? Number(t.commissionRate) : null, JSON.stringify(t.customFees || []), t.studentsCount || 0, t.revenueCent || 0, Number(t.cloudflareEstimationUsd || t.r2TotalCostUsd || 0),
        JSON.stringify(finance), JSON.stringify(list), paid, free, low, t.createdAt || null, now(), owedSince, isOwn(t) ? 1 : 0, pend, rateNow, firstCourse, lastPaid);
      n++;
    }
    await updateLeads();
    if (getS('hide_seed') !== '1') { run(`UPDATE teachers SET excluded=1, excluded_at=? WHERE id IN (${HIDE_SEED.map(() => '?').join(',')})`, now(), ...HIDE_SEED); setS('hide_seed', '1'); } // «مي» and «حاتم محمد عزب», removed by the owner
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
// Nerdio's balance: negative = the teacher owes you (cash commission), positive = you owe him (money collected online for him)
const owedOf = t => Math.max(0, -(J(t.finance, {}).bal || 0));
const dueOf = t => Math.max(0, J(t.finance, {}).bal || 0);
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
    rate: t.rate != null ? t.rate : t.commission, rate_set: t.commission != null, joined: t.created_at, first_course_at: t.first_course_at, last_paid_at: t.last_paid_at,
    courses_count: J(t.courses, []).length, students: t.paid + t.free + (t.pending || 0), paid: t.paid, free: t.free, pending: t.pending || 0, low: t.low,
    // since the last settlement (Nerdio's finance page)
    gross: f.gross || 0, my_commission: f.commission || 0, fee_lines: f.lines || [],
    // from the start
    life_gross: lifeGross, life_commission: lifeCom, life_fees: fees, cloud_cost: cloud, net, check_diff: Math.round(diff * 100), settlements: f.settlements || 0,
    owed, due: dueOf(t), owed_since: owed > 0 ? t.owed_since : null, students_count: t.students_count, synced_at: t.synced_at, excluded: !!t.excluded, own: !!t.own };
}
const LIVE = 'deleted=0 AND own=0 AND excluded=0 AND suspended_at IS NULL';
const teachers = () => all(`SELECT * FROM teachers WHERE ${LIVE}`).map(view).sort((a, b) => b.net - a.net).map((v, i) => ({ ...v, rank: i + 1 }));
const suspendedList = () => all('SELECT * FROM teachers WHERE suspended_at IS NOT NULL ORDER BY suspended_at DESC').map(t => ({ ...view(t), suspended_at: t.suspended_at, suspended_by: t.suspended_by }));
const excludedList = () => all('SELECT * FROM teachers WHERE excluded=1 AND deleted=0 AND own=0 ORDER BY excluded_at DESC').map(t => ({ ...view(t), excluded_at: t.excluded_at }));
function teacher(id) {
  const t = one('SELECT * FROM teachers WHERE id=?', id) || (() => { throw err('مش موجود', 404); })();
  const v = view(t), f = J(t.finance, {}); v.courses = J(t.courses, []); v.setl = f.setl_list || [];
  v.rank = (teachers().find(x => x.id === id) || {}).rank || null; v.of = one(`SELECT COUNT(*) n FROM teachers WHERE ${LIVE}`).n;
  v.feedback = all('SELECT f.*, c.name cname, c.tg_name FROM feedback f LEFT JOIN contacts c ON c.id=f.contact_id WHERE f.teacher_id=? ORDER BY f.at DESC LIMIT 50', id);
  v.suspended_at = t.suspended_at;
  return v;
}
function summary() {
  const ts = teachers();
  return { teachers: ts.length, paid: ts.reduce((a, x) => a + x.paid, 0), free: ts.reduce((a, x) => a + x.free, 0), gross: ts.reduce((a, x) => a + x.life_gross, 0), net: ts.reduce((a, x) => a + x.net, 0),
    owed: ts.reduce((a, x) => a + x.owed, 0), due: ts.reduce((a, x) => a + x.due, 0),
    waiting: one('SELECT COUNT(*) n FROM contacts WHERE await_since IS NOT NULL').n, leads: one("SELECT COUNT(*) n FROM contacts WHERE kind='lead' AND COALESCE(lead_stage,'')<>'done'").n, recs: recs().length };
}
function setExcluded(id, on) {
  const t = one('SELECT * FROM teachers WHERE id=?', id) || (() => { throw err('مش موجود', 404); })();
  run('UPDATE teachers SET excluded=?, excluded_at=? WHERE id=?', on ? 1 : 0, on ? now() : null, t.id); return { ok: true };
}
async function setCommission(id, rate) {
  const t = one('SELECT * FROM teachers WHERE id=?', id) || (() => { throw err('مش موجود', 404); })();
  const r = Number(toEn(rate)); if (!(r >= 0 && r <= 100) || String(rate).trim() === '') throw err('النسبة لازم تبقى رقم من 0 لـ 100');
  await NX.change('patch:users/[id]/commission-rate', { id: t.id }, { commissionRate: r });
  run('UPDATE teachers SET commission=?, rate=? WHERE id=?', r, r, t.id); return teacher(t.id);
}
// close the account on Nerdio itself: the transfer with its receipt, like Nerdio's own finance page
const findKey = o => { if (typeof o === 'string') return o.startsWith('finance-settlements/receipts/') ? o : null; if (o && typeof o === 'object') for (const v of Object.values(o)) { const k = findKey(v); if (k) return k; } return null; };
async function closeAccount(id, { amount, waive, file }) {
  const t = one('SELECT * FROM teachers WHERE id=?', id) || (() => { throw err('مش موجود', 404); })();
  if (!file || !file.buf || !file.buf.length) throw err('ارفع صورة إيصال التحويل');
  if (file.buf.length > 2.8e6) throw err('الصورة كبيرة، لازم تبقى أقل من 3 ميجا');
  const amt = Math.round(Number(toEn(amount)) * 100); if (!(amt > 0)) throw err('اكتب المبلغ اللي اتحوّل');
  const f = await NX.read('get:finances/teachers/[id]', { id: t.id }), bal = (f && f.currentBalanceAmountMinor) || 0;
  if (!bal) throw err('مفيش رصيد محتاج تقفيل على نيرديو دلوقتي');
  if (amt > Math.abs(bal)) throw err(`المبلغ أكبر من الرصيد (${money(Math.abs(bal) / 100)} ج)`);
  const up = await NX.changeForm('post:admin/finances/receipts', { files: [{ field: 'file', name: file.name || 'receipt.jpg', mimeType: file.mime || 'image/jpeg', base64: file.buf.toString('base64') }] });
  const key = findKey(up); if (!key) throw err('نيرديو مرجّعش الإيصال، جرّب تاني');
  await NX.change('post:admin/finances/settlements', null, { teacherId: t.id, expectedBalanceAmountMinor: bal, transferredAmountMinor: amt, waiveRemainingBalance: !!waive, receiptKey: key });
  // the new balance now; the totals catch up in the next update of the numbers
  const g = await NX.read('get:finances/teachers/[id]', { id: t.id }).catch(() => null), fin = J(t.finance, {});
  fin.bal = ((g && g.currentBalanceAmountMinor) || 0) / 100; fin.gross = g ? ((g.automaticGrossAmountMinor || 0) + (g.manualGrossAmountMinor || 0)) / 100 : 0; fin.commission = g ? ((g.automaticCommissionAmountMinor || 0) + (g.manualCommissionAmountMinor || 0)) / 100 : 0;
  fin.setl_list = [{ at: new Date().toISOString(), dir: bal < 0 ? 'TEACHER_TO_PLATFORM' : 'PLATFORM_TO_TEACHER', amount: amt / 100, waived: waive ? Math.max(0, Math.abs(bal) - amt) / 100 : 0, before: bal / 100, num: '', by: 'من هنا' }, ...(fin.setl_list || [])];
  run('UPDATE teachers SET finance=?, owed_since=? WHERE id=?', JSON.stringify(fin), fin.bal < 0 ? t.owed_since : null, t.id);
  setTimeout(() => sync().catch(e => console.error('ncare sync after settle', e.message)), 5000);
  return teacher(t.id);
}

/* ---------------- recommendations: who needs you, from Nerdio's numbers only ---------------- */
const REC = { dormant: ['😴', 'نايم'], owed: ['💰', 'عليه فلوس من زمان'], no_student: ['🎓', 'مفيش ولا طالب'], losing: ['📉', 'بيخسّرك'], no_course: ['📭', 'مرفعش حاجة'], free: ['🎁', 'مجاني كتير'], low: ['🏷️', 'أسعار أقل'], star: ['⭐', 'نجم صاعد'] };
function recs() {
  const days = num('dormant_days') || 30, out = [], done = new Set(all('SELECT teacher_id, kind FROM rec_done WHERE at>?', now() - 30 * 864e5).map(x => x.teacher_id + ':' + x.kind));
  const ago = s => s ? (now() - Date.parse(s)) / 864e5 : null;
  for (const t of all(`SELECT * FROM teachers WHERE ${LIVE}`)) {
    const v = view(t), f = J(t.finance, {}), add = (kind, pr, why, todo) => { if (!done.has(t.id + ':' + kind)) out.push({ id: t.id, name: t.name, tg_link: v.tg_link, kind, icon: REC[kind][0], label: REC[kind][1], pr, why, todo }); };
    const lp = ago(t.last_paid_at), fc = ago(t.first_course_at), jn = ago(t.created_at);
    if (v.paid > 0 && lp != null && lp >= days) { const months = Math.max(1, (Date.parse(t.last_paid_at) - Date.parse(t.first_course_at || t.created_at || t.last_paid_at)) / (30 * 864e5)); add('dormant', 1, `مفيش طالب دفعله من ${Math.floor(lp)} يوم، وكان عنده ${v.paid} طالب دافع (حوالي ${Math.max(1, Math.round(v.paid / months))} في الشهر)`, 'كلّمه واسأله وقف ليه، وفيه حاجة نساعده فيها؟'); }
    if (v.owed > 0 && v.owed_since && now() - v.owed_since >= 30 * 864e5) add('owed', 1, `عليه ${money(v.owed)} ج من ${Math.floor((now() - v.owed_since) / 864e5)} يوم`, 'اطلب منه يقفّل الحساب، ولما يدفع قفّله من ملفه');
    if (v.courses_count && !v.paid && fc != null && fc >= 21) add('no_student', 2, `رفع أول كورس من ${Math.floor(fc)} يوم ومفيش ولا طالب دفع`, 'ساعده في السعر والتسويق للكورس');
    if (v.net <= -100 && jn != null && jn >= 30) add('losing', 2, `تكلفة تخزينه ${money(v.cloud_cost)} ج وعمولتك منه ${money(v.life_commission + v.life_fees)} ج، يعني خسارة ${money(-v.net)} ج`, 'اتفق معاه على رسوم تخزين أو نسبة أعلى');
    if (!v.courses_count && jn != null && jn >= 14) add('no_course', 3, `فتح حساب من ${Math.floor(jn)} يوم ومرفعش ولا كورس`, 'ابعتله خطوات رفع أول كورس واعرض عليه مساعدة');
    if (v.students >= 10 && v.free / v.students >= 0.5) add('free', 3, `${Math.round(v.free / v.students * 100)}٪ من طلابه مجاني (${v.free} من ${v.students})`, 'اسأله ليه، واتفقوا على حد للمجاني');
    if (v.low >= 10) add('low', 4, `${v.low} طالب اشتركوا بأقل من سعر الكورس الأساسي`, 'اتأكد إنها خصومات متفق عليها');
    if ((f.p30 || 0) >= 10 && (f.p30 || 0) >= 2 * (f.p60 || 0)) add('star', 5, `جاب ${f.p30} طالب دافع آخر ٣٠ يوم${f.p60 ? `، أكتر من ضعف الـ ${f.p60} اللي قبلهم` : ''}`, 'اشكره، وشوف إزاي يكبر أكتر (كورس جديد، إعلان)');
  }
  return out.sort((a, b) => a.pr - b.pr || a.name.localeCompare(b.name));
}
function recDone(id, kind) { if (!REC[kind]) throw err('نوع مش معروف'); run('INSERT INTO rec_done(teacher_id,kind,at) VALUES(?,?,?)', id, kind, now()); return { ok: true }; }

/* ---------------- the Nerdio Telegram account: read only ---------------- */
const logMsg = (cid, dir, text, tid) => run('INSERT INTO msgs(contact_id,ticket_id,dir,text,at) VALUES(?,?,?,?,?)', cid, tid || null, dir, text, now());
const setState = (c, state, ref = null) => { run('UPDATE contacts SET state=?, state_at=?, state_ref=? WHERE id=?', state, state ? now() : null, ref, c.id); Object.assign(c, { state, state_at: now(), state_ref: ref }); };
function describe(c) {
  if (c.kind === 'teacher') return `${c.name || c.tg_name} (دكتور)`;
  if (c.kind === 'lead') return `${c.name || c.tg_name || 'دكتور جديد'} (دكتور جديد)`;
  if (c.kind === 'student') { const ids = J(c.teacher_ids, []), ns = ids.map(id => (one('SELECT name FROM teachers WHERE id=?', id) || {}).name).filter(Boolean); return `${c.name || c.tg_name} (طالب${ns.length ? ' عند ' + ns.join('، ') : ''})`; }
  return `${c.tg_name || 'حد'}${c.phone ? ' ' + c.phone : ''}`;
}
async function identify(c, phone) {
  let u = null; try { u = await findUser(phone); } catch (e) { console.error('ncare identify', e.message); }
  if (!u) return null;
  const isT = u.role === 'TEACHER' || u.role === 'ADMIN', tids = [...new Set((u.enrollments || []).map(e => e.course && e.course.author && e.course.author.id).filter(Boolean))];
  run('UPDATE contacts SET phone=?, nerdio_id=?, name=?, kind=?, teacher_ids=? WHERE id=?', u.mobileNumber || phone, u.id, (u.fullName || '').trim(), isT ? 'teacher' : 'student', JSON.stringify(isT ? [] : tids), c.id);
  return u;
}
// «شكراً / تمام / ربنا يوفقكم» doesn't wait for an answer
const RE_NICE = /(شكر|متشكر|تسلم|حبيبي|يغال|ربنا|الحمد|الله يسلم|تمام|ماشي|اوك|أوك|\bok\b|جميل|حلو|ما ?شاء|منور|نورت|يسلم|جزاك|بارك|حاضر|ايوه|أيوه|خلاص|كله تمام|❤|♥|🌹|🌷|👍|🙏|😍|💙|💯|🤍)/i;
const RE_ASK = /[?؟]|مش (شغال|راضي|عارف|بيفتح|ظاهر|بيشتغل)|عايز|عاوز|محتاج|ازاي|إزاي|ليه|فين|امتى|إمتى|ممكن|مشكل|مقفول|اتقفل|مبيفتحش|بس |غيرت|نسيت|باسورد/;
function isChat(s) {
  const t = String(s || '').trim(); if (!t || t.length > 80) return false;
  if (RE_ASK.test(t.replace(/(مفيش|مافيش|مش) مشكل[هة]?/g, ''))) return false;
  return RE_NICE.test(t) || /^[\p{Extended_Pictographic}\s\p{P}‍️]+$/u.test(t);
}
async function onIncoming(x) {
  const uid = String(x.user_id); let c = one('SELECT * FROM contacts WHERE tg_id=?', uid);
  const tgPhone = x.phone ? '+' + String(x.phone).replace(/^\+/, '') : null;
  if (!c) { run('INSERT INTO contacts(tg_id,tg_name,tg_username,phone,phone_tg,created_at,last_msg_at) VALUES(?,?,?,?,?,?,?)', uid, x.name || null, x.username || null, tgPhone, tgPhone, now(), now()); c = one('SELECT * FROM contacts WHERE tg_id=?', uid); }
  else { run('UPDATE contacts SET tg_name=COALESCE(?,tg_name), tg_username=COALESCE(?,tg_username), phone_tg=COALESCE(?,phone_tg), phone=COALESCE(phone,?), last_msg_at=? WHERE id=?', x.name, x.username, tgPhone, tgPhone, now(), c.id); c = one('SELECT * FROM contacts WHERE id=?', c.id); }
  const body = String(x.text || '').trim() || (x.media ? `[${x.media}]` : '');
  logMsg(c.id, 'in', body, null);
  if (c.kind === 'unknown' && c.phone && !c.nerdio_id && !c.id_tried) { run('UPDATE contacts SET id_tried=1 WHERE id=?', c.id); await identify(c, c.phone); }
  // an answer to the feedback: kept quietly, nothing is sent back
  const r = parseRating(body);
  if (c.state === 'awaiting_feedback') {
    if (r && now() - c.state_at < num('feedback_days') * 864e5) { saveFeedback(c, r, c.state_ref); setState(c, null); return; }
    if (now() - c.state_at >= num('feedback_days') * 864e5) setState(c, null);
  }
  if (!c.state && r && body.length < 400) { const camp = one('SELECT id FROM campaigns WHERE to_students=1 AND sent_at>? ORDER BY sent_at DESC LIMIT 1', now() - num('feedback_days') * 864e5); if (camp) { saveFeedback(c, r, camp.id, 'student'); return; } }
  if (!c.await_since && !isChat(body)) run('UPDATE contacts SET await_since=?, await_alerted=0 WHERE id=?', now(), c.id);
}
function onOutgoing(x) {
  if (one('SELECT 1 FROM sent_ids WHERE msg_id=? AND user_id=?', x.msg_id, String(x.user_id))) return; // the feedback the system sent
  const c = one('SELECT * FROM contacts WHERE tg_id=?', String(x.user_id)); if (!c) return;
  logMsg(c.id, 'staff', x.text || '[ملف]', null);
  run('UPDATE contacts SET await_since=NULL, await_alerted=0 WHERE id=?', c.id); // customer service answered
}
function saveFeedback(c, r, campaignId, who) {
  const w = who || (c.kind === 'teacher' ? 'teacher' : 'student'), tid = w === 'teacher' ? c.nerdio_id : (J(c.teacher_ids, [])[0] || null);
  run('INSERT INTO feedback(contact_id,teacher_id,who,rating,text,campaign_id,at) VALUES(?,?,?,?,?,?,?)', c.id, tid, w, r.rating, r.note || null, campaignId || null, now());
}
const lastIn = id => ((one("SELECT text FROM msgs WHERE contact_id=? AND dir='in' ORDER BY id DESC LIMIT 1", id) || {}).text || '');
const waiting = () => all('SELECT * FROM contacts WHERE await_since IS NOT NULL ORDER BY await_since').map(c => ({ id: c.id, who: describe(c), kind: c.kind, tg_username: c.tg_username, since: c.await_since, last: lastIn(c.id).slice(0, 300) }));
function doneWaiting(id) { run('UPDATE contacts SET await_since=NULL, await_alerted=0 WHERE id=?', id); return { ok: true }; }
async function resetsOf(uid) {
  try { const b = await NX.read('get:users/[id]/content-device-resets', { id: uid }); const list = Array.isArray(b) ? b : (b && (b.resets || b.data || b.items)) || [];
    return list.map(x => Date.parse(x.createdAt || x.created_at || x.at || 0)).filter(Boolean).sort((a, b) => b - a); } catch { return []; }
}
const fmtAgo = t => { if (!t) return 'أول مرة يطلب.'; const d = Math.floor((now() - t) / 864e5); return `آخر مرة كانت ${d < 1 ? 'النهارده' : `من ${d} يوم`}.`; };
const leads = () => all("SELECT * FROM contacts WHERE kind='lead' OR lead_stage='done' ORDER BY (lead_stage='done'), COALESCE(stage_at, created_at) DESC LIMIT 300");
function delLead(id) { run("DELETE FROM contacts WHERE id=? AND tg_id LIKE 'lead:%'", id); run("UPDATE contacts SET kind='unknown', lead_stage=NULL WHERE id=? AND kind='lead'", id); return { ok: true }; }

/* ---------------- teachers: suspend / restore ---------------- */
function toTeacher(t, text) {
  const c = one('SELECT * FROM contacts WHERE nerdio_id=? ORDER BY last_msg_at DESC LIMIT 1', t.id) || all("SELECT * FROM contacts WHERE phone IS NOT NULL AND tg_id NOT LIKE 'lead:%'").find(x => samePhone(x.phone, t.phone));
  if (c) { enqueue({ userId: c.tg_id, text, contactId: c.id, delay: 2000 }); return c; }
  const to = t.tg_username ? '@' + t.tg_username : t.phone; if (!to) throw err('الدكتور ملوش رقم ولا يوزر');
  enqueue({ to, name: t.name, text, after: `tch:${t.id}`, delay: 2000 }); return null;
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

/* ---------------- feedback: only when the owner presses the button ---------------- */
function storeLine() { return fill(pick('msg_store_line'), { appstore: getS('store_appstore'), googleplay: getS('store_googleplay'), appgallery: getS('store_appgallery') }); }
const feedbackPeople = () => all("SELECT * FROM contacts WHERE tg_id GLOB '[0-9]*' ORDER BY last_msg_at DESC");
const feedbackCourses = () => { let n = 0; for (const t of all(`SELECT courses FROM teachers WHERE ${LIVE}`)) for (const co of J(t.courses, [])) if (co.paid + co.free) n++; return n; };
function campaignPreview() { const people = feedbackPeople().length; return { people, courses: feedbackCourses(), minutes: Math.ceil(people * 32 / 60) }; }
async function campaign({ text, to_students, to_telegram, with_store }) {
  if (!to_students && !to_telegram) throw err('اختار تليجرام أو الطلاب جوه التطبيق');
  if (one('SELECT 1 FROM outq WHERE after LIKE ?', 'camp:%')) throw err('فيه فيدباك لسه بيتبعت، استنى لما يخلص');
  const msg = (text && String(text).trim()) || pick('msg_feedback'), full = msg + (with_store ? '\n\n' + storeLine() : '');
  const id = Number(run('INSERT INTO campaigns(text,to_students,to_teachers,with_store,auto,sent_at) VALUES(?,?,?,?,?,?)', msg, to_students ? 1 : 0, to_telegram ? 1 : 0, with_store ? 1 : 0, 0, now()).lastInsertRowid);
  let n = 0;
  if (to_telegram) { let delay = 3000; for (const c of feedbackPeople()) { enqueue({ userId: c.tg_id, text: full, contactId: c.id, delay, after: `camp:${id}` }); setState(c, 'awaiting_feedback', id); n++; delay += 25e3 + Math.random() * 15e3; } }
  let courses = 0;
  if (to_students) {
    const st = await TU.status(), me = st.me && st.me.username, line = me ? `\n\nابعتلنا تقييمك من ١ لـ ٥ هنا: https://t.me/${me}` : '';
    const list = []; for (const t of all(`SELECT courses FROM teachers WHERE ${LIVE}`)) for (const co of J(t.courses, [])) if (co.paid + co.free) list.push(co.id);
    courses = list.length;
    (async () => { for (const cid of list) {
      try { await NX.change('post:courses/[courseId]/announcements', { courseId: cid }, { title: 'رأيك يهمنا ⭐', content: full + line, body: full + line, message: full + line }); run('UPDATE campaigns SET sent_count=sent_count+1 WHERE id=?', id); } catch (e) { run('UPDATE campaigns SET errors=errors+1 WHERE id=?', id); console.error('ncare announce', e.message); }
      await sleep(500); } })().catch(e => console.error('ncare students', e));
  }
  run('UPDATE campaigns SET sent_count=sent_count+? WHERE id=?', n, id);
  return { id, people: n, courses, minutes: Math.ceil(n * 32 / 60) };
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
  const ts = all(`SELECT * FROM teachers WHERE ${LIVE}`), rows = ts.map(t => { const s = a.get(t.id), e = b.get(t.id) || { revenue_cent: t.revenue_cent, students: t.students_count, paid: t.paid, free: t.free };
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
  L1.push(`🆕 دكاترة جداد اتسجلوا: ${d.new_leads}، وصل منهم لأول طالب دافع: ${d.converted}`);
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
  // messages on the Nerdio account nobody answered for an hour → customer service, on their bot
  const late = num('late_minutes') || 60, LATE = all('SELECT * FROM contacts WHERE await_since IS NOT NULL AND await_alerted=0 AND await_since<? ORDER BY await_since', now() - late * 6e4);
  if (LATE.length) {
    for (const c of LATE) run('UPDATE contacts SET await_alerted=1 WHERE id=?', c.id);
    await toStaff(`⏰ <b>${LATE.length === 1 ? 'رسالة' : LATE.length + ' رسايل'} على حساب Nerdio عدّى عليها أكتر من ${late} دقيقة من غير رد</b>\n\n` + LATE.slice(0, 20).map(c => `• ${escH(describe(c))}${c.tg_username ? ` @${escH(c.tg_username)}` : ''} · من ${Math.round((now() - c.await_since) / 6e4)} د\n  «${escH(lastIn(c.id).slice(0, 140))}»`).join('\n') + (LATE.length > 20 ? `\n… و${LATE.length - 20} كمان` : ''),
      LATE.length <= 5 ? LATE.map(c => [{ text: `✓ اترد على ${String(c.name || c.tg_name || '').slice(0, 20)}`, callback_data: `wd:${c.id}` }]) : null);
  }
  if (!once('hourly', 55 * 6e4)) return;
  // stuck new teachers
  const days = num('lead_stuck_days') || 3, LBL = { talking: 'لسه مفتحش حساب على Nerdio', steps_sent: 'لسه مفتحش حساب على Nerdio', account: 'فتح حساب ولسه مرفعش كورس', first_course: 'رفع كورس ولسه مفيش طالب دفع' };
  for (const c of all("SELECT * FROM contacts WHERE kind='lead' AND lead_stage IN ('talking','steps_sent','account','first_course') AND stage_at<? AND (lead_alerted_at IS NULL OR lead_alerted_at<?)", now() - days * 864e5, now() - 3 * 864e5)) {
    run('UPDATE contacts SET lead_alerted_at=? WHERE id=?', now(), c.id); await toOwner(`🧭 دكتور جديد واقف: ${c.name || c.tg_name || ''}${c.phone ? ' ' + c.phone : ''}\n${LBL[c.lead_stage]} من أكتر من ${days} أيام.`);
  }
  const day = L().dayStr(), hm = L().localHM(), m = day.slice(0, 7);
  // every Sunday: how many recommendations are waiting
  if (new Date(day + 'T12:00:00Z').getUTCDay() === 0 && hm >= '11:00' && getS('rec_week') !== day) {
    setS('rec_week', day); const R = recs();
    if (R.length) { const by = {}; for (const r of R) by[r.kind] = (by[r.kind] || 0) + 1;
      await toOwner(`💡 عندك ${R.length} ترشيح في «دكاترة Nerdio»:\n` + Object.keys(REC).filter(k => by[k]).map(k => `${REC[k][0]} ${REC[k][1]}: ${by[k]}`).join('\n') + '\n\nافتح «دكاترة Nerdio» ← «💡 ترشيحات».'); }
  }
  // monthly feedback: a reminder only, nothing is sent alone
  if (getS('fb_on') === '1' && Number(day.slice(8)) >= num('fb_day') && hm >= '12:00' && getS('fb_month') !== m) {
    setS('fb_month', m); await toOwner('📣 ميعاد فيدباك الشهر جه. مفيش حاجة بتتبعت غير لما تدوس: «دكاترة Nerdio» ← الفيدباك ← «ابعت».');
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
  if (getS('v2444') !== '1') { run("DELETE FROM outq WHERE after IS NULL OR after NOT LIKE 'camp:%'"); run('UPDATE contacts SET state=NULL WHERE state IS NOT NULL AND state<>\'awaiting_feedback\''); setS('late_minutes', '60'); setS('v2444', '1'); }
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
const requests = () => all("SELECT * FROM requests WHERE status='done' ORDER BY decided_at DESC LIMIT 300");
function setKind(id, kind) { if (!['student', 'teacher', 'lead', 'unknown'].includes(kind)) throw err('نوع غلط'); run("UPDATE contacts SET kind=?, lead_stage=CASE WHEN ?='lead' THEN COALESCE(lead_stage,'talking') ELSE lead_stage END, lead_since=CASE WHEN ?='lead' THEN COALESCE(lead_since,?) ELSE lead_since END WHERE id=?", kind, kind, kind, now(), id); return { ok: true }; }

module.exports = { recs, recDone, suspend, restore, suspendedList, excludedList, setExcluded, setCommission, closeAccount, start, sync, status, summary, teachers, teacher, leads, addLead, delLead,
  waiting, doneWaiting, feedbackList, campaign, campaignPreview, requests, reports, buildMonth, analyze, prevMonth, settingsGet, settingsSet, sentLog,
  _fail: m => { throw err(m); }, TU, NX, _run: { readInbox, flushQueue, slowTick, onBotUpdate, db }, _t: { isChat, normPhone, findPhone, parseRating, pick, variants, samePhone } };
