'use strict';
// v2.40 «بوت خدمة العملاء» for students: a separate Telegram bot per academy (made with @BotFather, linked from the dashboard).
// The student shares his phone number once (Telegram proves it's his own) and the bot finds him on Nerdio. Then, by himself:
//  📚 where a lecture stands · 🔑 a new password · 📱 reset the device · 💳 his installments · ❓ a question for the doctor
//  ➕ register a new student (goes to customer service) · ✉️ a message to customer service.
// Anything the bot can't do goes to customer service (dashboard + team bot), and their reply comes back to the student here.
// The doctor's answer to a question comes back to the student by itself.
const crypto = require('node:crypto');
const D = require('./db');
const L = require('./logic');
const { one, all, run, setting } = D;
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const J = s => { try { return JSON.parse(s || '{}'); } catch { return {}; } };

D.core.exec('CREATE TABLE IF NOT EXISTS cs_bots(aid INTEGER PRIMARY KEY, token TEXT, username TEXT, secret TEXT)');
let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid();
  D.cur().exec(`CREATE TABLE IF NOT EXISTS cs_students(tg_id TEXT PRIMARY KEY, nerdio_id TEXT, name TEXT, phone TEXT, linked_at INTEGER, last_at INTEGER, step TEXT, data TEXT);
    CREATE TABLE IF NOT EXISTS cs_conv(id INTEGER PRIMARY KEY, tg_id TEXT, kind TEXT NOT NULL, text TEXT, data TEXT, status TEXT NOT NULL DEFAULT 'open', at INTEGER NOT NULL, reply TEXT, reply_by INTEGER, reply_at INTEGER, ticket_id INTEGER);
    CREATE TABLE IF NOT EXISTS cs_log(tg_id TEXT, kind TEXT, at INTEGER);`);
  try { D.cur().exec('ALTER TABLE tickets ADD COLUMN cs_chat TEXT'); } catch { /* there */ }
}
const botOf = aid => D.core.prepare('SELECT * FROM cs_bots WHERE aid=?').get(aid) || {};
const TGAPI = () => process.env.TG_API || 'https://api.telegram.org'; // same Bot API server as the other bots (the local one works for any bot)
async function tg(method, body) {
  const b = botOf(D.aid()); if (!b.token) return null;
  try { const r = await fetch(`${TGAPI()}/bot${b.token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(30e3) }); const j = await r.json(); if (!j.ok) console.error('cs tg', method, j.description); return j.ok ? j.result : null; } catch (e) { console.error('cs tg', e.message); return null; }
}
const say = (chat, text, extra = {}) => tg('sendMessage', { chat_id: chat, text: L.toEn(String(text)).slice(0, 4000), ...extra });
const ik = rows => ({ reply_markup: { inline_keyboard: rows } });
const M = { lec: '📚 حالة محاضرة', pw: '🔑 باسورد جديد', dev: '📱 ريست الجهاز', inst: '💳 الأقساط', q: '❓ سؤال للدكتور', add: '➕ تسجيل طالب جديد', msg: '✉️ كلّم خدمة العملاء' };
const menu = () => ({ reply_markup: { keyboard: [[{ text: M.lec }, { text: M.q }], [{ text: M.pw }, { text: M.dev }], [{ text: M.inst }, { text: M.add }], [{ text: M.msg }]], resize_keyboard: true, is_persistent: true } });
const shareKb = () => ({ reply_markup: { keyboard: [[{ text: '📲 ابعت رقمي', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true } });
const stu = chat => one('SELECT * FROM cs_students WHERE tg_id=?', chat);
const setStep = (chat, step, data = {}) => run('UPDATE cs_students SET step=?, data=? WHERE tg_id=?', step, JSON.stringify(data), chat);
const used = (chat, kind, days) => one('SELECT COUNT(*) n FROM cs_log WHERE tg_id=? AND kind=? AND at>?', chat, kind, Date.now() - days * 86400e3).n;
const brand = () => setting('file_brand') || setting('brand') || 'الأكاديمية';

/* ---------------- Nerdio ---------------- */
const NX = () => require('./nerdiomcp');
const digits = p => String(p || '').replace(/\D+/g, '');
async function findByPhone(phone) {
  const d = digits(phone); if (d.length < 8) return null; const tail = d.slice(-9);
  const b = await NX().read('get:users', null, { search: tail, limit: '10', role: 'student' }); const us = (b && b.users) || [];
  return us.find(u => digits(u.mobileNumber).endsWith(tail)) || null;
}
async function userById(id) { const b = await NX().read('get:users', null, { search: id, limit: '5' }).catch(() => null); return ((b && b.users) || []).find(u => u.id === id) || null; }
// the student's batches/modules (from his Nerdio courses ↔ our modules linked to them)
function placesOf(u) {
  const cids = (u && u.enrollments || []).filter(e => !e.isExpired).map(e => e.courseId); if (!cids.length) return [];
  try { require('./modules').ensure(); return all(`SELECT m.id module_id, m.name, m.batch_id FROM modules m WHERE m.nerdio_course_id IN (${cids.map(() => '?').join(',')})`, ...cids); } catch { return []; }
}

/* ---------------- the bot ---------------- */
async function onUpdate(aid, u) {
  return D.withAcademy(aid, async () => {
    ensure(); if (u.callback_query) return onCb(u.callback_query);
    const m = u.message; if (!m || !m.chat || m.chat.type !== 'private') return null;
    const chat = String(m.chat.id), text = L.toEn(String(m.text || '').trim()); let s = stu(chat);
    if (!s) { run('INSERT INTO cs_students(tg_id,step,last_at) VALUES(?,?,?)', chat, 'phone', Date.now()); s = stu(chat); }
    run('UPDATE cs_students SET last_at=? WHERE tg_id=?', Date.now(), chat);
    if (m.contact) {
      if (String(m.contact.user_id || '') !== chat) return say(chat, 'ابعت رقمك إنت من الزرار تحت 👇', shareKb());
      let nu = null; try { nu = await findByPhone(m.contact.phone_number); } catch (e) { return say(chat, 'السيستم مش متاح دلوقتي، جرّب كمان شوية 🙏'); }
      if (!nu) { run('UPDATE cs_students SET phone=?, step=NULL WHERE tg_id=?', m.contact.phone_number, chat); return say(chat, `مش لاقي حساب على المنصة بالرقم ده.\nلو عايز تشترك أو رقمك متسجل برقم تاني دوس «${M.msg}» وخدمة العملاء هتساعدك.`, menu()); }
      run('UPDATE cs_students SET nerdio_id=?, name=?, phone=?, linked_at=?, step=NULL WHERE tg_id=?', nu.id, nu.fullName || '', m.contact.phone_number, Date.now(), chat);
      return say(chat, `أهلًا يا ${String(nu.fullName || '').split(' ')[0]} 👋 لقيت حسابك ✅\nاختار اللي محتاجه من تحت، أو اكتب سؤالك على طول.`, menu());
    }
    if (/^\/start/.test(text) || !s.phone) { if (!s.phone) { setStep(chat, 'phone'); return say(chat, `أهلًا بيك في خدمة عملاء ${brand()} 👋\nعشان أقدر أساعدك، دوس الزرار وابعت رقمك (نفس الرقم اللي على المنصة).`, shareKb()); } setStep(chat, null); return say(chat, 'أهلًا بيك تاني 👋 اختار اللي محتاجه:', menu()); }
    const st = s.step, d = J(s.data);
    if (text === M.lec) return askLecture(chat, s);
    if (text === M.q) return askQuestion(chat, s);
    if (text === M.pw) return newPassword(chat, s);
    if (text === M.dev) return resetDevice(chat, s);
    if (text === M.inst) return installments(chat, s);
    if (text === M.add) { setStep(chat, 'add'); return say(chat, 'اكتب اسم الطالب الجديد ورقمه والمديول اللي عايز يشترك فيه، في رسالة واحدة:'); }
    if (text === M.msg) { setStep(chat, 'msg'); return say(chat, 'اكتب رسالتك لخدمة العملاء (أو ابعت صورة):'); }
    const body = text || m.caption || (m.photo ? '[صورة]' : m.voice ? '[فويس]' : m.document ? '[ملف]' : '');
    if (st === 'lec' && text) return lectureAnswer(chat, s, d, text);
    if (st === 'q' && body) return questionSave(chat, s, d, body, m);
    if (st === 'add' && body) { const id = conv(chat, 'add', body, {}); setStep(chat, null); await toCS(id); return say(chat, 'وصل ✅ خدمة العملاء هتكلمك قريب عشان تكمّل التسجيل.', menu()); }
    if (body) { const id = conv(chat, 'msg', body, { photo: m.photo ? m.photo[m.photo.length - 1].file_id : null, voice: m.voice ? m.voice.file_id : null }); setStep(chat, null); await toCS(id); return say(chat, 'رسالتك وصلت لخدمة العملاء ✅ هيردوا عليك هنا.', menu()); }
    return say(chat, 'اختار من تحت 👇', menu());
  });
}
async function onCb(q) {
  const chat = String(q.message ? q.message.chat.id : q.from.id), [, k, v] = String(q.data || '').split(':'); await tg('answerCallbackQuery', { callback_query_id: q.id });
  const s = stu(chat); if (!s || !s.nerdio_id) return say(chat, 'ابعت رقمك الأول 👇', shareKb());
  if (k === 'b') { const d = J(s.data); setStep(chat, s.step, { ...d, module_id: Number(v) }); return say(chat, s.step === 'q' ? 'اكتب سؤالك (واسم المحاضرة لو السؤال عليها):' : 'اكتب اسم المحاضرة (بأي شكل):'); }
  if (k === 'pw' && v === 'ok') return doPassword(chat, s);
  if (k === 'dv' && v === 'ok') return doReset(chat, s);
  return null;
}
const conv = (chat, kind, text, data) => { ensure(); return Number(run('INSERT INTO cs_conv(tg_id,kind,text,data,at) VALUES(?,?,?,?,?)', chat, kind, String(text).slice(0, 3000), JSON.stringify(data || {}), Date.now()).lastInsertRowid); };
async function placesAsk(chat, s, step, prompt) {
  let nu = null; try { nu = await userById(s.nerdio_id); } catch { /* offline */ }
  const ps = placesOf(nu); if (!ps.length) { setStep(chat, step, {}); return say(chat, prompt); }
  if (ps.length === 1) { setStep(chat, step, { module_id: ps[0].module_id }); return say(chat, prompt); }
  setStep(chat, step, {}); return say(chat, 'تبع أنهي مديول؟', ik(ps.slice(0, 12).map(p => [{ text: require('./clean').cleanTitle(p.name).slice(0, 40), callback_data: `cs:b:${p.module_id}` }])));
}
const askLecture = (chat, s) => (s.nerdio_id ? placesAsk(chat, s, 'lec', 'اكتب اسم المحاضرة (بأي شكل، مش لازم مظبوط):') : say(chat, 'حسابك مش لاقيينه على المنصة. كلّم خدمة العملاء 👇', menu()));
async function lectureAnswer(chat, s, d, text) {
  const mod = d.module_id ? one('SELECT * FROM modules WHERE id=?', d.module_id) : null; setStep(chat, null);
  if (!mod) { const id = conv(chat, 'lec', text, {}); await toCS(id); return say(chat, 'مش عارف إنت تبع أنهي مديول، بعت سؤالك لخدمة العملاء وهيردوا عليك ✅', menu()); }
  const LD = require('./leaders'), hits = LD.search({ role: 'admin' }, { batch_id: mod.batch_id, module_id: mod.id, q: text }).slice(0, 3);
  const nx = (() => { try { return require('./oldyear').nerdioOnly(mod.id, text).slice(0, 2); } catch { return []; } })();
  if (!hits.length && !nx.length) { const id = conv(chat, 'lec', text, { module_id: mod.id }); await toCS(id); return say(chat, 'مش لاقي محاضرة بالاسم ده لسه. بعت سؤالك لخدمة العملاء يتأكدوا ويردوا عليك ✅', menu()); }
  const lab = x => x.status === 'done' ? 'اتشرحت ونزلت ✅' : x.status === 'doctor' ? 'عند الدكتور، بتتشرح دلوقتي ⏳' : ['new', 'sup'].includes(x.status) ? 'وصلتنا وبتتجهز ⏳' : x.status === 'dup' ? 'اتشرحت قبل كده ✅' : x.status === 'cancel' ? 'اتلغت' : x.status === 'reused' ? 'نزلت ✅' : x.status_label || '';
  return say(chat, `📚 ${[...hits.map(x => `«${x.title}»: ${lab(x)}`), ...nx.map(x => `«${x.title}»: على المنصة ✅`)].join('\n')}\n\nلو مش دي المحاضرة اللي تقصدها دوس «${M.msg}».`, menu());
}
const askQuestion = (chat, s) => (s.nerdio_id ? placesAsk(chat, s, 'q', 'اكتب سؤالك للدكتور (واسم المحاضرة لو السؤال عليها):') : say(chat, 'حسابك مش لاقيينه على المنصة. كلّم خدمة العملاء 👇', menu()));
// the question goes into the normal flow (batch follower → doctor); the doctor's answer comes back here by itself
async function questionSave(chat, s, d, body, m) {
  setStep(chat, null); const mod = d.module_id ? one('SELECT * FROM modules WHERE id=?', d.module_id) : null;
  const by = (one("SELECT id FROM users WHERE role='cs' AND active=1 ORDER BY id") || one("SELECT id FROM users WHERE role='admin' AND active=1 ORDER BY id") || {}).id;
  if (!mod || !by) { const id = conv(chat, 'q', body, {}); await toCS(id); return say(chat, 'سؤالك وصل لخدمة العملاء ✅ هيوصلوه للدكتور وترجعلك الإجابة هنا.', menu()); }
  const LD = require('./leaders'), lec = LD.search({ role: 'admin' }, { batch_id: mod.batch_id, module_id: mod.id, q: body }).find(x => x.kind === 'lecture' && x.score >= 0.55);
  const r = run('INSERT INTO tickets(kind,batch_id,lecture_id,doctor_id,body,student,created_by,created_at,priority,cs_chat) VALUES(?,?,?,?,?,?,?,?,?,?)', 'question', mod.batch_id, lec ? lec.id : null, null, String(body).slice(0, 3000), `${s.name || ''} (بوت خدمة العملاء)`, by, Date.now(), 1, chat);
  const t = one('SELECT * FROM tickets WHERE id=?', Number(r.lastInsertRowid)); conv(chat, 'q', body, { ticket: t.id });
  try { await require('./bot').notifyCoordNew(t); } catch (e) { console.error('cs ticket', e.message); }
  return say(chat, `سؤالك وصل ✅ (رقم ${t.id})\nأول ما الدكتور يرد هتوصلك الإجابة هنا على طول.`, menu());
}
async function newPassword(chat, s) {
  if (!s.nerdio_id) return say(chat, 'حسابك مش لاقيينه على المنصة. كلّم خدمة العملاء 👇', menu());
  if (used(chat, 'pw', 1) >= 2) { const id = conv(chat, 'pw', 'طالب باسورد جديد أكتر من مرتين النهارده', {}); await toCS(id); return say(chat, 'غيّرت الباسورد كذا مرة النهارده. بعت لخدمة العملاء يساعدوك ✅', menu()); }
  return say(chat, 'هعملك باسورد جديد للمنصة وأبعتهولك هنا. الباسورد القديم هيقف. أكمّل؟', ik([[{ text: '✅ أيوه، باسورد جديد', callback_data: 'cs:pw:ok' }]]));
}
async function doPassword(chat, s) {
  const pw = crypto.randomBytes(9).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 8) + String(crypto.randomInt(10, 99));
  try { await NX().change('patch:users/[id]/password', { id: s.nerdio_id }, { newPassword: pw, confirmNewPassword: pw }); }
  catch (e) { const id = conv(chat, 'pw', 'تغيير الباسورد من البوت فشل: ' + e.message, {}); await toCS(id); return say(chat, 'مقدرتش أغيّره دلوقتي، بعت لخدمة العملاء يساعدوك ✅', menu()); }
  run('INSERT INTO cs_log(tg_id,kind,at) VALUES(?,?,?)', chat, 'pw', Date.now());
  return say(chat, `🔑 الباسورد الجديد: ${pw}\nادخل بيه على المنصة، ومتبعتوش لحد. تقدر تغيّره من حسابك بعد كده.`, menu());
}
async function resetDevice(chat, s) {
  if (!s.nerdio_id) return say(chat, 'حسابك مش لاقيينه على المنصة. كلّم خدمة العملاء 👇', menu());
  const days = Number(setting('csb_reset_days') || 30);
  if (used(chat, 'dev', days)) { const id = conv(chat, 'dev', `طالب ريست جهاز تاني خلال ${days} يوم`, {}); await toCS(id); return say(chat, `عملت ريست للجهاز قبل كده في آخر ${days} يوم. بعت طلبك لخدمة العملاء يراجعوه ✅`, menu()); }
  return say(chat, 'هعملك ريست للجهاز عشان تقدر تفتح من جهاز تاني. ده مسموح مرة واحدة كل فترة. أكمّل؟', ik([[{ text: '✅ أيوه، اعمل ريست', callback_data: 'cs:dv:ok' }]]));
}
async function doReset(chat, s) {
  try { await NX().change('delete:users/[id]/content-device', { id: s.nerdio_id }, { reason: 'طلب الطالب من بوت خدمة العملاء' }); }
  catch (e) { const id = conv(chat, 'dev', 'ريست الجهاز من البوت فشل: ' + e.message, {}); await toCS(id); return say(chat, 'مقدرتش أعمله دلوقتي، بعت لخدمة العملاء ✅', menu()); }
  run('INSERT INTO cs_log(tg_id,kind,at) VALUES(?,?,?)', chat, 'dev', Date.now());
  return say(chat, '📱 اتعمل ريست للجهاز ✅ افتح المنصة من الجهاز الجديد.', menu());
}
async function installments(chat, s) {
  if (!s.nerdio_id) return say(chat, 'حسابك مش لاقيينه على المنصة. كلّم خدمة العملاء 👇', menu());
  let u = null; try { u = await userById(s.nerdio_id); } catch { /* */ } if (!u) return say(chat, 'مقدرتش أجيب بياناتك دلوقتي، جرّب كمان شوية 🙏', menu());
  const fs_ = u.financialSummary || {}, cur = fs_.currency === 'SAR' ? 'ريال' : fs_.currency === 'EGP' ? 'جنيه' : (fs_.currency || '');
  const due = []; for (const e of u.enrollments || []) for (const i of e.installments || []) if (i && i.status !== 'PAID' && (i.dueDate || i.dueAt)) due.push({ at: Date.parse(i.dueDate || i.dueAt), amt: i.amountCent || i.amount || 0, late: i.status === 'OVERDUE', course: (e.course || {}).title || '' });
  due.sort((a, b) => a.at - b.at);
  const lines = due.slice(0, 5).map(x => `• ${new Date(x.at).toISOString().slice(0, 10)} · ${Math.round(x.amt / 100)} ${cur}${x.late ? ' (متأخر)' : ''}${x.course ? ` · ${x.course}` : ''}`);
  return say(chat, fs_.debtCent > 0 ? `💳 المتبقي عليك: ${Math.round(fs_.debtCent / 100)} ${cur}${u.overdueInstallmentsCount ? ` · منهم ${u.overdueInstallmentsCount} قسط متأخر` : ''}\n${lines.join('\n')}\n\nلو دفعت أو عندك سؤال دوس «${M.msg}».` : '💳 مفيش عليك أقساط ✅', menu());
}

/* ---------------- customer service side ---------------- */
async function toCS(id) {
  const c = one('SELECT * FROM cs_conv WHERE id=?', id), s = c && stu(c.tg_id); if (!c) return;
  const KL = { msg: 'رسالة', add: 'تسجيل طالب جديد', lec: 'سؤال عن محاضرة', q: 'سؤال للدكتور', pw: 'باسورد', dev: 'ريست جهاز' };
  const txt = `🎧 بوت خدمة العملاء · ${KL[c.kind] || c.kind}\nمن: ${(s && s.name) || 'طالب مش متسجل'}\n\n${String(c.text || '').slice(0, 1200)}\n\nترد عليه من الداشبورد ← خدمة العملاء ← بوت الطلبة.`;
  const bot = require('./bot'); let sent = false; for (const u of all("SELECT tg_id FROM users WHERE role='cs' AND active=1 AND tg_id IS NOT NULL")) { await bot.send(u.tg_id, txt).catch(() => null); sent = true; }
  if (!sent && bot.sendAdmin) await bot.sendAdmin(txt).catch(() => null);
}
function convs(q = {}) { ensure(); return all(`SELECT c.*, s.name, s.nerdio_id FROM cs_conv c LEFT JOIN cs_students s ON s.tg_id=c.tg_id${q.all ? '' : " WHERE c.status='open'"} ORDER BY c.id DESC LIMIT 300`).map(c => ({ id: c.id, kind: c.kind, text: c.text, at: c.at, status: c.status, name: c.name, linked: !!c.nerdio_id, reply: c.reply, reply_at: c.reply_at, ticket: J(c.data).ticket || null })); }
async function answer(u, id, text) { ensure(); const c = one('SELECT * FROM cs_conv WHERE id=?', id); if (!c) throw err('مش موجودة', 404); const t = String(text || '').trim(); if (!t) throw err('اكتب الرد');
  const r = await say(c.tg_id, `🎧 رد خدمة العملاء:\n${t}`); if (!r) throw err('مقدرتش أبعت للطالب (ممكن يكون قافل البوت)', 502);
  run("UPDATE cs_conv SET status='done', reply=?, reply_by=?, reply_at=? WHERE id=?", t, u.id, Date.now(), id); return { ok: true }; }
function close(u, id) { ensure(); run("UPDATE cs_conv SET status='done', reply_by=?, reply_at=? WHERE id=?", u.id, Date.now(), id); return { ok: true }; }
// a DM on the academy's own Telegram account from a student the bot knows → into the same customer-service list
async function onAccountDM(x) { return false; }
// the doctor answered a question that came from the bot → straight back to the student
async function tick() {
  ensure(); if (!botOf(D.aid()).token) return;
  for (const t of all('SELECT * FROM tickets WHERE cs_chat IS NOT NULL AND reply IS NOT NULL AND delivered_at IS NULL AND created_at>?', Date.now() - 30 * 86400e3)) {
    const r = await say(t.cs_chat, `👨‍⚕️ إجابة سؤالك (رقم ${t.id}):\n\n${String(t.reply).slice(0, 3500)}`); if (!r) continue;
    if (t.reply_file_id) { /* voice / file answers stay on the team bot: customer service forwards them */ }
    run('UPDATE tickets SET delivered_at=?, returned_at=COALESCE(returned_at,?) WHERE id=?', Date.now(), Date.now(), t.id);
    run("UPDATE cs_conv SET status='done', reply=?, reply_at=? WHERE status='open' AND data LIKE ?", String(t.reply).slice(0, 1000), Date.now(), `%"ticket":${t.id}%`);
  }
}
async function setBot(aid, token) {
  const call = (tok, m, b) => fetch(`${TGAPI()}/bot${tok}/${m}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json()).catch(() => ({ ok: false }));
  const cur = botOf(aid);
  if (!token) { if (cur.token) await call(cur.token, 'deleteWebhook'); D.core.prepare('DELETE FROM cs_bots WHERE aid=?').run(aid); return { ok: true }; }
  if (!/^\d+:[A-Za-z0-9_-]{30,}$/.test(token)) throw err('التوكن شكله غلط. انسخه زي ما هو من @BotFather');
  if (D.academies(true).some(a => a.bot_token === token) || D.core.prepare('SELECT 1 FROM ld_bots WHERE token=?').get(token) || D.core.prepare('SELECT 1 FROM fb_bots WHERE token=?').get(token) || D.core.prepare('SELECT 1 FROM cs_bots WHERE token=? AND aid<>?').get(token, aid)) throw err('البوت ده مستخدم في حاجة تانية. اعمل بوت جديد لخدمة العملاء');
  const me = await call(token, 'getMe'); if (!me.ok) throw err('التوكن مش شغال');
  const base = (process.env.PUBLIC_URL || '').replace(/\/$/, ''); if (!base) throw err('PUBLIC_URL مش متظبط في .env على السيرفر');
  const secret = crypto.randomBytes(24).toString('hex');
  const wh = await call(token, 'setWebhook', { url: `${base}/tg/cs/${aid}/${secret}`, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
  if (!wh.ok) throw err('تليجرام رفض ربط البوت');
  D.core.prepare('INSERT INTO cs_bots(aid,token,username,secret) VALUES(?,?,?,?) ON CONFLICT(aid) DO UPDATE SET token=excluded.token, username=excluded.username, secret=excluded.secret').run(aid, token, me.result.username, secret);
  return { ok: true, username: me.result.username };
}
function view() { ensure(); const b = botOf(D.aid()); return { bot: b.username || null, students: one('SELECT COUNT(*) n FROM cs_students WHERE nerdio_id IS NOT NULL').n, open: one("SELECT COUNT(*) n FROM cs_conv WHERE status='open'").n, reset_days: Number(setting('csb_reset_days') || 30) }; }
function reportText(r0, r1) { try { ensure(); const n = all('SELECT kind, COUNT(*) n FROM cs_conv WHERE at>=? AND at<? GROUP BY kind', r0, r1), self = all('SELECT kind, COUNT(*) n FROM cs_log WHERE at>=? AND at<? GROUP BY kind', r0, r1); if (!n.length && !self.length) return '';
  return `[بوت خدمة العملاء للطلبة] اتعمل لوحده: ${self.map(x => `${x.kind === 'pw' ? 'باسورد' : 'ريست جهاز'} ${x.n}`).join(' · ') || '—'} · راح لخدمة العملاء: ${n.map(x => `${x.kind} ${x.n}`).join(' · ') || '—'} · لسه مفتوح ${one("SELECT COUNT(*) n FROM cs_conv WHERE status='open'").n}`; } catch { return ''; } }
module.exports = { ensure, botOf, onUpdate, setBot, view, convs, answer, close, tick, onAccountDM, reportText, M };
