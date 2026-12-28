'use strict';
// v2.41 «بوت خدمة العملاء» — for the customer-service STAFF (not students). A separate Telegram bot per academy (made with
// @BotFather, linked from the dashboard). Only team members whose Telegram is linked to their dashboard account (customer
// service, supervisors, the admin) can use it. What it does:
//  📚 where a lecture stands · ✏️ edit a student's account (phone → account → reset device / new password / add to a module /
//  postpone installments / block-allow installments / a note) · 🔗 a module's share link by its code · 📋 the fixed messages
//  (subscription rules, payment rules…) ready to forward · ❓ a question for the doctor.
// Before adding a student to a module it warns about anything wrong in his history (late installments now or before, blocked
// installments, not answering our messages, team notes) with a link to his page in the dashboard; «كمّل برضه» is logged.
// Every action is logged (who, what, which student, result). Phone numbers never leave this bot and the dashboard.
const crypto = require('node:crypto');
const D = require('./db');
const L = require('./logic');
const { one, all, run, setting } = D;
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const J = s => { try { return JSON.parse(s || '{}'); } catch { return {}; } };
const JA = s => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

D.core.exec('CREATE TABLE IF NOT EXISTS cs_bots(aid INTEGER PRIMARY KEY, token TEXT, username TEXT, secret TEXT)');
let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid();
  D.cur().exec(`CREATE TABLE IF NOT EXISTS cs_staff(tg_id TEXT PRIMARY KEY, user_id INTEGER, step TEXT, data TEXT, at INTEGER);
    CREATE TABLE IF NOT EXISTS cs_actions(id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT NOT NULL, nerdio_id TEXT, student TEXT, detail TEXT, ok INTEGER, risk TEXT, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS cs_tasks(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, nerdio_id TEXT, student TEXT, data TEXT, status TEXT NOT NULL DEFAULT 'open', by INTEGER, at INTEGER NOT NULL, done_by INTEGER, done_at INTEGER, note TEXT);
    CREATE INDEX IF NOT EXISTS cs_actions_n ON cs_actions(nerdio_id);`);
  try { D.cur().exec('ALTER TABLE tickets ADD COLUMN cs_chat TEXT'); } catch { /* there */ }
  try { require('./modules').ensure(); require('./nerdio').ensure(); } catch { /* */ }
  try { D.cur().exec('ALTER TABLE modules ADD COLUMN share_link TEXT'); } catch { /* there */ }
  try { if (!setting('v2462_nx')) { run("INSERT INTO settings(key,value) VALUES('csb_nx_write','1') ON CONFLICT(key) DO UPDATE SET value='1'"); run("INSERT INTO settings(key,value) VALUES('v2462_nx','1') ON CONFLICT(key) DO NOTHING"); } } catch { /* */ } // v2.46.2 the owner chose: the bot does Nerdio directly (once; he can still turn it off)
}
const botOf = aid => D.core.prepare('SELECT * FROM cs_bots WHERE aid=?').get(aid) || {};
const TGAPI = () => process.env.TG_API || 'https://api.telegram.org';
async function tg(method, body) {
  const b = botOf(D.aid()); if (!b.token) return null; try { body = require('./codefmt').body(body); } catch { /* */ }
  try { const r = await fetch(`${TGAPI()}/bot${b.token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(30e3) }); const j = await r.json(); if (!j.ok) console.error('cs tg', method, j.description); return j.ok ? j.result : null; } catch (e) { console.error('cs tg', e.message); return null; }
}
const say = (chat, text, extra = {}) => tg('sendMessage', { chat_id: chat, text: L.toEn(String(text)).slice(0, 4000), ...extra });
const ik = rows => ({ reply_markup: { inline_keyboard: rows } });
const M = { lec: '📚 حالة محاضرة', stu: '✏️ تعديل مستخدم', link: '🔗 لينك مديول', fixed: '📋 الرسائل الثابتة', q: '❓ سؤال للدكتور', code: '🔎 كود طالب', st: '📊 حالة العملاء', x: '✖️ إلغاء' };
const menu = () => ({ reply_markup: { keyboard: [[{ text: M.stu }, { text: M.code }], [{ text: M.link }, { text: M.fixed }], [{ text: M.st }, { text: M.x }]], resize_keyboard: true, is_persistent: true } }); // v2.47 «🔎 كود طالب» // v2.46.8 Nerdio things only; «حالة محاضرة» and «سؤال للدكتور» are on the team bot
const ROLES = ['cs', 'admin', 'supervisor'];
const staffOf = chat => one(`SELECT * FROM users WHERE tg_id=? AND active=1 AND role IN (${ROLES.map(() => '?').join(',')})`, String(chat), ...ROLES);
const st = chat => one('SELECT * FROM cs_staff WHERE tg_id=?', String(chat));
const setStep = (chat, step, data = {}) => run('INSERT INTO cs_staff(tg_id,step,data,at) VALUES(?,?,?,?) ON CONFLICT(tg_id) DO UPDATE SET step=excluded.step, data=excluded.data, at=excluded.at', String(chat), step, JSON.stringify(data), Date.now());
const getStep = chat => { const r = st(chat) || {}; let d = {}; try { d = JSON.parse(r.data || '{}') || {}; } catch { /* */ } return { step: r.step || null, data: d }; }; // v2.46.11
const brand = () => setting('file_brand') || setting('brand') || 'الأكاديمية';
const base = () => (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const money = (c, cur) => `${Math.round((c || 0) / 100)} ${cur === 'SAR' ? 'ريال' : cur === 'EGP' ? 'جنيه' : cur || ''}`.trim();
const myBatches = u => { const ids = L.batchIds(u); return all(`SELECT id, code FROM batches WHERE active=1${ids ? ` AND id IN (${(ids.length ? ids : [0]).join(',')})` : ''} ORDER BY code`); };
function logAct(u, action, nu, detail, ok, risk) {
  ensure(); run('INSERT INTO cs_actions(user_id,action,nerdio_id,student,detail,ok,risk,at) VALUES(?,?,?,?,?,?,?,?)', u ? u.id : null, action, nu ? nu.id : null, nu ? nu.fullName || nu.name || null : null, detail ? String(detail).slice(0, 1000) : null, ok ? 1 : 0, risk ? String(risk).slice(0, 1000) : null, Date.now());
  if (u && D.audit) D.audit(u.id, 'csbot_' + action, { student: nu ? nu.id : null, ok: !!ok });
}

/* ---------------- Nerdio ---------------- */
const NX = () => require('./nerdiomcp');
const OR = () => require('./outreach');
const digits = p => String(p || '').replace(/\D+/g, '');
// every student account whose phone ends with the same last 9 digits (the same person can type 05…, +9665…, 9665…)
async function findAll(phone) {
  const d = digits(L.toEn(phone)); if (d.length < 8) return []; const tail = d.slice(-9);
  const b = await NX().read('get:users', null, { search: tail, limit: '20', role: 'student' }); const us = (b && b.users) || [];
  return us.filter(u => !u.deletedAt && digits(u.mobileNumber).slice(-9) === tail);
}
// v2.47.1 Nerdio's search doesn't look at account ids: then by his phone, then his name, as we know them (the match is always by id)
async function userById(id, o = {}) { // v2.50.2 o.strict: Nerdio not answering is said (thrown), not taken as «not found»
  let down = false; const find = async s => { if (!s) return null; const b = await NX().read('get:users', null, { search: String(s), limit: '10' }).catch(() => { down = true; return null; }); return ((b && b.users) || []).find(u => u.id === id) || null; };
  let u = await find(id); if (u) return u; let row = null;
  try { require('./customers').ensure(); row = D.one('SELECT phone, name FROM cust WHERE nerdio_id=?', id); } catch { /* */ }
  if (!row || !row.phone) try { row = D.one('SELECT phone, name FROM stu_late WHERE nerdio_id=?', id) || row; } catch { /* */ }
  const nd = () => { if (o.strict && down) throw Object.assign(new Error('نيرديو مابيردّش دلوقتي'), { nx_down: true }); return null; };
  if (!row) return nd();
  return (await find(row.phone)) || (row.phone && !String(row.phone).startsWith('+') ? await find('+' + String(row.phone).replace(/\D/g, '')) : null) || (await find(row.name)) || nd();
}
const mask = p => (p ? '…' + digits(p).slice(-4) : '—');

/* ---------------- module code → module (smart: «2-2-3», «223», «2.2.3», «circulatory», «دورة الكيرك») ---------------- */
const normT = s => L.toEn(String(s || '')).toLowerCase().replace(/[أإآ]/g, 'ا').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const numKey = s => (L.toEn(String(s || '')).match(/\d+(?:[.\-_/ ]\d+)+|\d{2,}/g) || []).map(x => x.replace(/\D/g, ''));
function matchModules(text, u, onlyLinked) {
  ensure(); const q = normT(text), qn = numKey(text), qt = q.split(' ').filter(w => w.length > 1 && !/^\d+$/.test(w));
  const ids = u ? L.batchIds(u) : null;
  const ms = all(`SELECT m.*, b.code batch_code FROM modules m JOIN batches b ON b.id=m.batch_id WHERE b.active=1${ids ? ` AND m.batch_id IN (${(ids.length ? ids : [0]).join(',')})` : ''}${onlyLinked ? ' AND m.nerdio_course_id IS NOT NULL AND COALESCE(m.nerdio_ok,1)=1' : ''}`);
  const scored = ms.map(m => { const hay = `${m.code || ''} ${m.name} ${m.nerdio_module || ''}`, hn = numKey(hay), ht = normT(hay); let s = 0;
    if (qn.length && qn.some(x => hn.includes(x))) s += 3; else if (qn.length && qn.some(x => hn.some(h => h.endsWith(x) || x.endsWith(h)) && x.length >= 2)) s += 1.5;
    if (m.code && normT(m.code) === q) s += 4;
    if (qt.length) { const hit = qt.filter(w => ht.includes(w)).length; s += 2 * hit / qt.length; }
    if (m.status === 'open') s += 0.2; return { m, s }; }).filter(x => x.s >= 1).sort((a, b) => b.s - a.s);
  return scored.slice(0, 6).map(x => x.m);
}
const modLabel = m => `${require('./clean').cleanTitle(m.name)}${m.code ? ` (${m.code})` : ''} · ${m.batch_code || ''}`.slice(0, 60);

/* ---------------- fixed messages (settings) ---------------- */
function fixedList() { return JA(setting('csb_msgs')).filter(x => x && x.title && x.text); }
function saveFixed(list) {
  if (!Array.isArray(list)) throw err('الرسايل لازم قايمة'); const out = [];
  for (const x of list.slice(0, 60)) { const title = String(x.title || '').trim().slice(0, 60), text = String(x.text || '').trim().slice(0, 3500); if (!title || !text) continue;
    out.push({ id: x.id || crypto.randomBytes(4).toString('hex'), title, text, module_id: Number(x.module_id) || null }); }
  run("INSERT INTO settings(key,value) VALUES('csb_msgs',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(out)); return out;
}
const fillMsg = (t, m) => String(t).replace(/\{link\}/g, (m && m.share_link) || '').replace(/\{module\}/g, m ? require('./clean').cleanTitle(m.name) : '').replace(/\{brand\}/g, brand());

/* ---------------- the bot ---------------- */
async function onUpdate(aid, upd) {
  return D.withAcademy(aid, async () => {
    ensure(); if (upd.callback_query) return onCb(upd.callback_query);
    const m = upd.message; if (!m || !m.chat || m.chat.type !== 'private') return null;
    const chat = String(m.chat.id), text = L.toEn(String(m.text || '').trim()), u = staffOf(chat);
    if (!u) return say(chat, `البوت ده لفريق خدمة العملاء في ${brand()} بس.\nلو إنت من الفريق: اربط تليجرامك بحسابك في الداشبورد الأول من بوت الفريق، وبعدين ارجع هنا ودوس /start.`, { reply_markup: { remove_keyboard: true } });
    run('UPDATE cs_staff SET user_id=? WHERE tg_id=?', u.id, chat);
    if (/^\/start/.test(text) || text === M.x || /^(\/cancel|إلغاء|الغاء|✖️ ?إلغاء)$/i.test(text)) { const was = getStep(chat).step; setStep(chat, null); return say(chat, was && !/^\/start/.test(text) ? '✖️ اتلغى. مفيش حاجة اتعملت.' : `أهلًا ${u.name.split(' ')[0]} 👋 اختار اللي محتاجه:`, menu()); }
    if (/^(رجوع|⬅️ ?رجوع|\/back)$/i.test(text)) { const g0 = getStep(chat); if (g0.data && g0.data.nid && g0.step !== 'stu') return showStudent(chat, u, g0.data.nid); setStep(chat, null); return say(chat, '⬅️ رجعنا للقايمة:', menu()); } // v2.46.11 back one step
    const s = st(chat) || {}, d = J(s.data), step = s.step;
    if (text === M.lec || text === M.q) { setStep(chat, null); return say(chat, `${text === M.lec ? '📚 «حالة محاضرة»' : '❓ «سؤال للدكتور»'} بقت على بوت الفريق (VitalMedX): افتحه ودوس /menu ← ${text === M.lec ? '«📚 حالة محاضرة»' : '«➕ سؤال جديد»'}.\nالبوت ده بقى لحاجات نيرديو بس.`, menu()); }
    if (text === M.stu) { setStep(chat, 'phone'); return say(chat, 'اكتب رقم الطالب (أي شكل: 05… أو +966… أو 01…):'); }
    if (text === M.link) { setStep(chat, 'link'); return say(chat, 'اكتب كود المديول أو اسمه (مثلًا 2.2.3 أو 223 أو circulatory):'); }
    if (text === M.fixed) return fixedMenu(chat);
    if (text === M.st) { setStep(chat, null); return stateMenu(chat, u); } // v2.47.1 the students by mark
    if (text === M.code) { setStep(chat, 'code_q'); return say(chat, '🔎 اكتب رقم الطالب، أو كوده (زي KF226-014)، أو اسمه:'); } // v2.47
    const body = text || m.caption || '';
    if (!step || step === 'confirm') { const B = require('./bot'), tc = B.codeOf(text); if (tc) { const r = B.ticketCard(u, tc); if (r) return say(chat, r.text); } } // v2.46.2 «#200» → that question / problem from the start
    if (step === 'phone' && text) return phoneIn(chat, u, text);
    if (step === 'code_q' && text) return codeSearch(chat, u, text); // v2.47 the student's code, both ways
    if (step === 'cust_name' && text) return custEdit(chat, u, d.cid, C => C.setName(u, d.cid, text, 'bot'));
    if (step === 'cust_code' && text) return custEdit(chat, u, d.cid, C => C.setCode(u, d.cid, text, 'bot'));
    if (step === 'cust_ban' && text) return custEdit(chat, u, d.cid, C => C.setBan(u, d.cid, true, text, 'bot')); // v2.47.1 ⛔ with the reason
    if (step === 'rec_wrong' && text) { if (text.trim().length < 3) return say(chat, 'اكتب السبب في جملة:'); setStep(chat, null); try { const r = await require('./customers').recWrong(u, d.id, text); return say(chat, r.msg, menu()); } catch (e) { return say(chat, '⚠️ ' + e.message, menu()); } } // v2.47.2 «❌ ترشيح غلط»
    // v2.47.2 a message forwarded from a student's chat (on the academy account): his card; not linked yet → his code / number links him
    const fo = m.forward_origin || null, fwdUid = (fo && fo.type === 'user' && fo.sender_user && fo.sender_user.id) || (m.forward_from && m.forward_from.id) || null, fwdName = (fo && fo.type === 'hidden_user' && fo.sender_user_name) || m.forward_sender_name || null;
    if ((fwdUid || fwdName) && !['lec', 'q', 'note'].includes(step)) return fwdIn(chat, u, step, d, fwdUid ? Number(fwdUid) : null, fwdName);
    if (step === 'fwd_link' && text) return fwdLink(chat, u, d.uid, text);
    if (step === 'cust_chatq' && text) { const xs = require('./customers').chatsUnlinked(text).slice(0, 12); // v2.47.1 link a chat by its name on the academy account
      if (!xs.length) return say(chat, 'مفيش محادثة مش مربوطة بالاسم ده. اكتب جزء تاني من الاسم زي ما هو ظاهر على حساب الأكاديمية:');
      setStep(chat, null); return say(chat, '🔗 اختار المحادثة (أو حوّل رسالة منه هنا أسهل):', ik(xs.map(x => [{ text: require('./customers').cutU(`${x.name || x.user_id}${x.username ? ' @' + x.username : ''}${x.last_at ? ' · ' + require('./logic').dayStr(x.last_at).slice(5) : ''}`, 60), callback_data: `cs:cl:${d.cid}-${x.user_id}` }]))); }
    if (step === 'lec' && (m.document || m.photo)) return lectureByFile(chat, u, d, m); // v2.44 the file itself
    if (step === 'lec' && text) return lectureAnswer(chat, u, d, text);
    if (step === 'q' && body) return questionSave(chat, u, d, body);
    if (step === 'link' && text) return linkAnswer(chat, u, text);
    if (step === 'fxm' && text) return fixedForModule(chat, u, text);
    if (step === 'add_code' && text) return addCode(chat, u, d, text);
    if (step === 'add_price' && text) { const n = Number(digits(text)); if (!(n > 0)) return say(chat, 'اكتب السعر رقم بس (مثلًا 350):'); return addPrice(chat, u, d, n * 100); }
    if (step === 'add_n' && text) { const n = Number(digits(text)); if (!(n >= 2 && n <= 12)) return say(chat, 'اكتب عدد الأقساط من 2 لـ 12:'); return askStart(chat, { ...d, pay: 'inst', n }); }
    if (step === 'pp_days' && text) { const n = Number(digits(text)); if (!(n >= 1 && n <= 60)) return say(chat, 'اكتب عدد الأيام رقم من 1 لـ 60:'); return confirmAsk(chat, u, { ...d, how: 'd' + n }, 'postpone', `${howText('d' + n)} في «${d.enr_title || ''}»؟`); }
    if (step === 'add_start' && text) { const dt = parseDay(text); if (dt && dt >= today()) return addSummary(chat, u, { ...d, start: dt }); }
    if (step === 'add_date' && text) { const dt = parseDay(text); if (!dt) return say(chat, 'اكتب التاريخ كده: 20-12 أو 2026-12-20'); if (dt < today()) return say(chat, 'التاريخ ده عدّى، اكتب تاريخ من النهارده أو بعده:'); return addSummary(chat, u, { ...d, start: dt }); }
    if (step === 'note' && text) { OR().addNote(u, d.nid, text); logAct(u, 'note', { id: d.nid, fullName: d.name }, text, true); setStep(chat, null); return say(chat, '📝 الملاحظة اتسجلت على الطالب ✓ وهتظهر لأي حد من الفريق يفتحه.', menu()); }
    return say(chat, 'اختار من تحت 👇', menu());
  });
}
async function onCb(q) {
  const chat = String(q.message ? q.message.chat.id : q.from.id), parts = String(q.data || '').split(':'), k = parts[1], v = parts.slice(2).join(':');
  await tg('answerCallbackQuery', { callback_query_id: q.id });
  const u = staffOf(chat); if (!u) return say(chat, 'البوت ده لفريق خدمة العملاء بس.');
  const s = st(chat) || {}, d = J(s.data);
  switch (k) {
    case 'b': return pickModule(chat, u, d.for, Number(v));
    case 'm': { const mid = Number(v) || null; setStep(chat, d.for, { ...d, module_id: mid }); return say(chat, d.for === 'q' ? 'اكتب سؤال الطالب (واسم المحاضرة لو السؤال عليها):' : 'اكتب اسم المحاضرة (بأي شكل، مش لازم مظبوط):'); }
    case 'u': return showStudent(chat, u, v);
    case 'cu': return custCard(chat, u, Number(v)); // v2.47 the student's code card
    case 'cg': return custEdit(chat, u, Number(v), C => C.makeCode(u, Number(v), 'bot'));
    case 'ce': return say(chat, '✏️ تعديل الكود · اختار:', ik([[{ text: '🔁 غيّر الدفعة (كود جديد)', callback_data: `cs:cb:${v}` }], [{ text: '✍️ غيّر الاسم', callback_data: `cs:cn:${v}` }], [{ text: '⌨️ اكتب الكود بإيدك', callback_data: `cs:ck:${v}` }], [{ text: '⬅️ رجوع', callback_data: `cs:cu:${v}` }]]));
    case 'cb': { const bs = myBatches(u).map(b => one('SELECT id, code, batch_no FROM batches WHERE id=?', b.id)).filter(b => b && b.batch_no); if (!bs.length) return say(chat, 'مفيش دفعات ليها رقم لسه. الأدمن يحط أرقام الدفعات من «👥 العملاء» ← الإعدادات.', menu());
      const rows = []; for (let i = 0; i < bs.length; i += 2) rows.push(bs.slice(i, i + 2).map(b => ({ text: `${b.code} · ${b.batch_no}`, callback_data: `cs:cbb:${v}-${b.id}` }))); return say(chat, '🎓 الدفعة الجديدة؟ (الكود هيتغير لكود جديد بالدفعة دي، والقديم بيفضل متسجل)', ik(rows)); }
    case 'cbb': { const [cid, bid] = v.split('-').map(Number); return custEdit(chat, u, cid, C => C.setBatch(u, cid, bid, 'bot')); }
    case 'cn': setStep(chat, 'cust_name', { cid: Number(v) }); return say(chat, '✍️ اكتب الاسم الصح:');
    case 'sl': return stateList(chat, u, v); // v2.47.1
    case 'cq': setStep(chat, 'cust_chatq', { cid: Number(v) }); return say(chat, '🔗 حوّل (Forward) هنا أي رسالة من محادثة الطالب على حساب الأكاديمية، وهتتربط على طول.\nأو اكتب اسم المحادثة / اليوزر / جزء منه:'); // v2.47.1 · v2.47.2 by a forwarded message
    case 'fl': { const [cid, uid] = v.split('-').map(Number); return custEdit(chat, u, cid, C => C.setLink(u, cid, uid, 'bot')); } // v2.47.2
    case 'cl': { const [cid, uid] = v.split('-').map(Number); return custEdit(chat, u, cid, C => C.setLink(u, cid, uid, 'bot')); }
    // v2.47.3 🔗 الربط بالاسم: ✅ it's him / ❌ it isn't
    case 'nm': { const [a, id] = v.split(':'); const C = require('./customers');
      if (a === 's' || a === 'a') { try { const r = C.nmAsk(u, a === 's' ? [Number(id)] : null); if (q.message) await tg('editMessageReplyMarkup', { chat_id: chat, message_id: q.message.message_id, reply_markup: { inline_keyboard: C.nmKb(u) } }).catch(() => {});
        return say(chat, r.queued ? `📨 اتحط في الطابور: ${r.queued}. الرسايل بتطلع من حساب الأكاديمية واحدة كل دقيقة لدقيقتين (من 9 الصبح لـ 11 بالليل)${r.waiting > 1 ? `، يعني حوالي ${r.minutes} دقيقة للكل` : ''}.\nاللي يرد برقمه أو كوده بيتربط لوحده، واللي يقول «غلط» مش هيتقترح تاني.` : 'كلهم اتبعتلهم أو في الطابور خلاص ✓'); } catch (e) { return say(chat, '⚠️ ' + e.message); } } // v2.48
      if (a === 'i') { const x = require('./db').one('SELECT sent_at, q_at, reply FROM cust_nm WHERE id=?', Number(id)) || {}; return say(chat, x.sent_at ? `📨 اتبعتله ${require('./logic').localHM(x.sent_at)}${x.reply ? `\nرده: «${String(x.reply).slice(0, 200)}»` : '\nلسه مارّدش'}` : '⏳ في الطابور، هيتبعتله قريب'); }
      try { const r = C.nmDecide(u, Number(id), a === 'y'); if (q.message) await tg('editMessageReplyMarkup', { chat_id: chat, message_id: q.message.message_id, reply_markup: { inline_keyboard: C.nmKb(u) } }).catch(() => {});
        if (r.done) return say(chat, 'الاقتراح ده اتقرر قبل كده ✓'); return a === 'y' && r.card ? custCard(chat, u, r.card.id) : say(chat, '❌ تمام، مش هيتربطوا ومش هيتقترحوا تاني.'); }
      catch (e) { return say(chat, '⚠️ ' + e.message); } }
    case 'cx': setStep(chat, 'cust_ban', { cid: Number(v) }); return say(chat, '⛔ ممنوع التعامل · اكتب السبب (مثلًا: تسريب محاضرات، إيصال مزوّر، قلة أدب):');
    case 'cx0': return custEdit(chat, u, Number(v), C => C.setBan(u, Number(v), false, '', 'bot'));
    case 'ck': setStep(chat, 'cust_code', { cid: Number(v) }); return say(chat, '⌨️ اكتب الكود (حروف إنجليزي وأرقام، زي KF226-014):');
    case 'r': { const [a, id] = v.split(':');
      // v2.47.2 a student from the list of recommendations: why, his state, the suggested message, his chat, his card, ✅ / ⏭
      if (a === 'w') { setStep(chat, 'rec_wrong', { id: Number(id) }); return say(chat, '❌ اكتب ليه الترشيح ده غلط، علشان النظام يتعلّم (مثلًا: الطالب كان بيشكرنا بس والمحادثة خلصت):'); } // v2.47.2
      if (a === 'o') { try { const o = require('./customers').recOpen(u, Number(id)), r = o.r, act = r.status === 'new' ? [[{ text: '✅ اتعمل', callback_data: `cs:r:d:${r.id}` }, { text: '⏭ تخطي', callback_data: `cs:r:s:${r.id}` }], [{ text: '❌ ترشيح غلط', callback_data: `cs:r:w:${r.id}` }]] : [];
        const rows = [...(o.copy.length ? [o.copy] : []), ...(o.cid ? [[{ text: '👤 كارت الطالب', callback_data: `cs:cu:${o.cid}` }]] : []), ...act];
        // a chat link or a copy button Telegram doesn't take: the same without it
        return (o.url && await say(chat, o.text, ik([[{ text: '💬 افتح المحادثة', url: o.url }], ...rows]))) || await say(chat, o.text, ik(rows)) || say(chat, o.text, ik(rows.filter(x => !x[0].copy_text))); } catch (e) { return say(chat, '⚠️ ' + e.message); } }
      try { const r = require('./customers').recDecide(u, Number(id), a === 'd' ? 'done' : 'skip'); if (q.message) await tg('editMessageReplyMarkup', { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }); return say(chat, r.msg); } catch (e) { return say(chat, '⚠️ ' + e.message); } } // v2.47 a recommendation
    case 'dv': return confirmAsk(chat, u, d, 'dev', '📱 أعمل ريست للجهاز للطالب ده؟ هيقدر يفتح من جهاز جديد.');
    case 'pw': return confirmAsk(chat, u, d, 'pw', '🔑 أعمل باسورد جديد للطالب ده؟ الباسورد القديم هيقف، وهبعتلك الجديد هنا تبعته له.');
    case 'ib': return confirmAsk(chat, u, d, d.allowed ? 'block' : 'allow', d.allowed ? '🚫 أمنع التقسيط عن الطالب ده؟ (هيقدر يشترك كاش بس)' : '✅ أرجّع التقسيط للطالب ده؟');
    case 'nt': setStep(chat, 'note', d); return say(chat, '📝 اكتب الملاحظة على الطالب (هتظهر لأي حد من الفريق قبل ما يضيفه):');
    case 'add': setStep(chat, 'add_code', d); return say(chat, '➕ اكتب كود المديول اللي هيتضاف فيه (أو اسمه):');
    case 'am': return addModule(chat, u, d, Number(v));
    case 'ap': return v === 'def' ? addPrice(chat, u, d, d.def_price) : (setStep(chat, 'add_price', d), say(chat, 'اكتب السعر (رقم بس):'));
    case 'ay': if (v === 'cash') return askStart(chat, { ...d, pay: 'cash', n: 1 }); setStep(chat, 'add_n', d); return say(chat, 'كام قسط؟', ik([[2, 3, 4].map(n => ({ text: String(n), callback_data: `cs:an:${n}` })), [{ text: 'عدد تاني', callback_data: 'cs:an:x' }]]));
    case 'an': if (v === 'x') { setStep(chat, 'add_n', d); return say(chat, 'اكتب عدد الأقساط:'); } return askStart(chat, { ...d, pay: 'inst', n: Number(v) });
    case 'as': if (v === 'x') { setStep(chat, 'add_date', d); return say(chat, 'اكتب تاريخ أول دفعة (مثلًا 20-12):'); } return addSummary(chat, u, { ...d, start: v === 'm' ? firstNextMonth() : today() });
    case 'pp': return postponeStart(chat, u, d);
    case 'pe': return postponeHow(chat, u, d, v);
    case 'ph': if (v === 'dx') { setStep(chat, 'pp_days', d); return say(chat, 'اكتب عدد أيام المهلة (من 1 لـ 60):'); } return confirmAsk(chat, u, { ...d, how: v }, 'postpone', `${howText(v)} في «${d.enr_title || ''}»؟`);
    case 'ok': return doAction(chat, u, d, v);
    case 'no': setStep(chat, null); return say(chat, 'اتلغى ✓', menu());
    case 'fx': return fixedSend(chat, u, v, d.fx_module);
    case 'fm': setStep(chat, 'fxm'); return say(chat, 'اكتب كود المديول:');
    case 'fxmm': { const m = one('SELECT * FROM modules WHERE id=?', Number(v)); return fixedModuleList(chat, m); }
    case 'lk': { const m = one('SELECT m.*, b.code batch_code FROM modules m JOIN batches b ON b.id=m.batch_id WHERE m.id=?', Number(v)); return linkSend(chat, u, m); }
    case 'td': { ensure(); const t = one('SELECT * FROM cs_tasks WHERE id=?', Number(v)); if (!t || t.status !== 'open') return say(chat, 'الطلب ده اتقفل خلاص.'); run("UPDATE cs_tasks SET status='done', done_by=?, done_at=? WHERE id=?", u.id, Date.now(), t.id); logAct(u, 'task_done', { id: t.nerdio_id, fullName: t.student }, t.kind, true); return say(chat, `✅ الطلب #${t.id} اتسجل إنه اتعمل على نيرديو.`, menu()); }
  }
  return null;
}

/* ---------- lecture status / question to the doctor: batch → module → text ---------- */
async function pickBatch(chat, u, kind) {
  const bs = myBatches(u); if (!bs.length) return say(chat, 'مفيش دفعات.', menu());
  setStep(chat, 'pick', { for: kind }); if (bs.length === 1) return pickModule(chat, u, kind, bs[0].id);
  const rows = []; for (let i = 0; i < bs.length; i += 3) rows.push(bs.slice(i, i + 3).map(b => ({ text: b.code, callback_data: `cs:b:${b.id}` })));
  return say(chat, 'تبع أنهي دفعة؟', ik(rows));
}
async function pickModule(chat, u, kind, bid) {
  const ms = all("SELECT * FROM modules WHERE batch_id=? ORDER BY status='open' DESC, term DESC, ord DESC, id DESC LIMIT 10", bid);
  setStep(chat, 'pick', { for: kind, batch_id: bid });
  if (!ms.length) { setStep(chat, kind, { for: kind, batch_id: bid }); return say(chat, kind === 'q' ? 'اكتب سؤال الطالب:' : 'اكتب اسم المحاضرة:'); }
  return say(chat, 'أنهي مديول؟', ik([...ms.map(m => [{ text: require('./clean').cleanTitle(m.name).slice(0, 40) + (m.status === 'open' ? '' : ' (خلص)'), callback_data: `cs:m:${m.id}` }]), [{ text: 'مش عارف / كل الدفعة', callback_data: 'cs:m:0' }]]));
}
// v2.44 «حالة محاضرة» by the file the student sent: compared by content, the status of the one it matches
async function lectureByFile(chat, u, d, m) {
  setStep(chat, null); const doc = m.document ? { id: m.document.file_id, name: m.document.file_name || 'file.pdf', mime: m.document.mime_type || '' } : { id: m.photo[m.photo.length - 1].file_id, name: 'photo.jpg', mime: 'image/jpeg' };
  await say(chat, '🔎 ثواني بدوّر على الملف ده…');
  let buf = null; try { const f = await tg('getFile', { file_id: doc.id }); const tok = botOf(D.aid()).token || ''; if (f && f.file_path) { const fs = require('node:fs'); if (require('node:path').isAbsolute(f.file_path) && fs.existsSync(f.file_path)) buf = fs.readFileSync(f.file_path); else { const r = await fetch(`${TGAPI()}/file/bot${tok}/${f.file_path}`, { signal: AbortSignal.timeout(120e3) }); if (r.ok) buf = Buffer.from(await r.arrayBuffer()); } } } catch (e) { console.error('cs file', e.message); }
  if (!buf) return say(chat, 'مقدرتش أنزّل الملف. اكتب اسم المحاضرة بدل الملف.', menu());
  let r = null; try { r = await require('./docindex').checkUpload({ buf, name: doc.name, mime: doc.mime }, { batch_id: d.batch_id, title: doc.name }); } catch (e) { console.error('cs compare', e.message); }
  if (!r || !r.ok) return say(chat, 'الملف ده ماتقراش كويس. اكتب اسم المحاضرة بدل الملف.', menu());
  const T = r.th || require('./docindex').th(), x = [...(r.current || []), ...(r.old || [])].find(y => y.same_file || y.content >= T.review), v = !x && (r.nerdio || []).find(y => y.content != null && y.content >= T.review);
  if (!x && !v) return say(chat, `📚 الملف ده مش شبه أي محاضرة عندنا في الدفعة دي، يعني لسه ما وصلتناش.`, menu());
  const LD = require('./leaders'), lf = x ? LD.lifeOf(x.ref || (x.lecture_id ? 'l' + x.lecture_id : null)) : null; // v2.46.12 the lecture's life
  const st = lf ? lf.st : '✅ موجودة على المنصة';
  return say(chat, `📚 «${x ? x.title : v.title}» (تطابق ${x ? (x.same_file ? 100 : x.content) : v.content}%)\nالحالة: ${st}`, menu());
}
async function lectureAnswer(chat, u, d, text) { // v2.46.12 the lecture's life (explained? when?), found from the leaders' files too
  setStep(chat, null); const LD = require('./leaders'), hits = LD.csFind(d.batch_id, d.module_id || null, text);
  const nx = d.module_id ? (() => { try { return require('./oldyear').nerdioOnly(d.module_id, text).slice(0, 2); } catch { return []; } })() : [];
  if (!hits.length && !nx.length) return say(chat, `مش لاقي محاضرة قريبة من «${text}» في الدفعة دي. جرّب اسم تاني، أو ابعت الملف نفسه.`, menu());
  return say(chat, `📚 ${[...hits.map(x => `«${x.title}»\n   ${x.st}`), ...nx.map(x => `«${x.title}»\n   ✅ موجودة على المنصة`)].join('\n\n')}`, menu());
}
// the question goes into the normal flow (batch follower → doctor); the answer comes back on the team bot like any question
async function questionSave(chat, u, d, body) {
  setStep(chat, null); if (!d.batch_id) return say(chat, 'اختار الدفعة الأول.', menu());
  const LD = require('./leaders'), lec = LD.search({ role: 'admin' }, { batch_id: d.batch_id, module_id: d.module_id || undefined, q: body }).find(x => x.kind === 'lecture' && x.score >= 0.55);
  const r = run('INSERT INTO tickets(id,kind,batch_id,lecture_id,doctor_id,body,student,created_by,created_at,priority) VALUES(?,?,?,?,?,?,?,?,?,?)', D.nextId('tickets'), 'question', d.batch_id, lec ? lec.id : null, null, String(body).slice(0, 3000), null, u.id, Date.now(), 1);
  const t = one('SELECT * FROM tickets WHERE id=?', Number(r.lastInsertRowid)); logAct(u, 'question', null, `#${t.id}`, true);
  try { await require('./bot').notifyCoordNew(t); } catch (e) { console.error('cs ticket', e.message); }
  return say(chat, `السؤال اتسجل ✅ (#${t.id}) وراح لمتابع الدفعة. الرد هيوصلك على بوت الفريق زي أي سؤال.`, menu());
}

/* ---------- ✏️ edit a student ---------- */
async function phoneIn(chat, u, text) {
  let us; try { us = await findAll(text); } catch (e) { return say(chat, '⚠️ نيرديو مش متاح دلوقتي: ' + e.message, menu()); }
  if (!us.length) { setStep(chat, 'phone'); return say(chat, 'مفيش حساب طالب بالرقم ده (آخر 9 أرقام). اكتب رقم تاني أو دوس «✖️ إلغاء».'); }
  if (us.length === 1) return showStudent(chat, u, us[0].id, us[0]);
  setStep(chat, 'pickstu'); return say(chat, `لقيت ${us.length} حسابات بنفس الرقم. أنهي واحد؟`, ik(us.slice(0, 8).map(x => [{ text: `${x.fullName || 'بدون اسم'} · ${mask(x.mobileNumber)}`.slice(0, 50), callback_data: `cs:u:${x.id}` }])));
}
function riskText(rs, id) { if (!rs.length) return ''; return `\n\n⚠️ خلي بالك:\n${rs.map(r => '• ' + r.text).join('\n')}${base() ? `\n🔎 تاريخه كله: ${base()}/#student/${id}` : ''}`; }
async function showStudent(chat, u, id, nu0) {
  let nu = nu0; if (!nu || !nu.enrollments) { try { nu = await userById(id); } catch (e) { return say(chat, '⚠️ ' + e.message, menu()); } }
  if (!nu) return say(chat, 'الحساب ده مش موجود.', menu());
  const x = OR().studentOf(nu), rs = OR().risk(nu);
  setStep(chat, 'stu', { nid: nu.id, name: nu.fullName, allowed: x.allowed });
  const enr = x.enr.filter(e => !e.expired).slice(0, 8).map(e => `• ${e.title}${e.free ? ' (مجاني)' : ` · دفع ${money(e.paid, x.currency)} من ${money(e.total, x.currency)}`}${e.remaining > 0 ? ` · باقي ${money(e.remaining, x.currency)}` : ''}${e.overdue ? ' ⚠️ متأخر' : ''}`);
  const txt = `👤 ${nu.fullName || ''}\n📞 ${nu.mobileNumber || '—'}\n💳 ${x.debt > 0 ? `عليه ${money(x.debt, x.currency)}${x.overdue ? ` (${x.overdue} قسط متأخر)` : ''}` : 'مفيش عليه فلوس'} · التقسيط: ${x.allowed ? 'مسموح' : 'ممنوع'}\n📱 أجهزة: ${(nu.sessions || []).length}\n\n📚 المديولات:\n${enr.join('\n') || '—'}${riskText(rs, nu.id)}`;
  const boss = ['admin', 'cs'].includes(u.role), inst = instText(nu); // v2.46.8 Nerdio things (block installments…) are customer service's
  let cu = null; try { cu = require('./customers').ofNerdioUser(nu); } catch (e) { console.error('cs cust', e.message); } // v2.47 his code + chat on the academy account
  const ck = cu ? require('./customers').card(cu.id, u) : null, cline = ck ? `\n🆔 ${ck.code || 'مالوش كود لسه'}${ck.loyal ? ` · ⭐ عميل دائم (${(ck.mods || 0) + (ck.ly_mods || 0)} مديولات)` : ''}${ck.state && ck.state.text ? '\n' + ck.state.text : ''}${ck.tg ? `\n💬 تليجرام: ${ck.tg.chat ? `«${ck.tg.name || ''}»${ck.tg.last_at ? ` · آخر رسالة ${L.dayStr(ck.tg.last_at)}` : ''}` : 'مربوط بس مفيش محادثة لسه'}` : '\n💬 مش مربوط بمحادثة على حساب الأكاديمية'}${ck.open_issues ? `\n⚠️ مشاكل لسه ماتحلتش: ${ck.open_issues}` : ''}` : '';
  const rows = [[{ text: '📱 ريست الجهاز', callback_data: 'cs:dv' }, { text: '🔑 باسورد جديد', callback_data: 'cs:pw' }], [{ text: '➕ إضافة لمديول', callback_data: 'cs:add' }, { text: '⏳ مهلة / ترحيل أقساط', callback_data: 'cs:pp' }],
    [...(boss ? [{ text: x.allowed ? '🚫 منع التقسيط' : '✅ رجّع التقسيط', callback_data: 'cs:ib' }] : []), { text: '📝 ملاحظة', callback_data: 'cs:nt' }], ...(ck ? [[ck.code ? { text: '✏️ تعديل الكود', callback_data: `cs:ce:${ck.id}` } : { text: '🆔 اعمله كود', callback_data: `cs:cg:${ck.id}` }]] : [])];
  return sayUrl(chat, txt + cline + inst, rows, ck && ck.tg && ck.tg.url);
}
/* ---------- v2.47 🔎 the student's code (phone / code / name → everything about him) ---------- */
// a «💬 افتح المحادثة» button: Telegram refuses some (privacy) → the same message without it, the link written instead
async function sayUrl(chat, text, rows, url) {
  if (!url) return say(chat, text, ik(rows)); const r = await say(chat, text, ik([[{ text: '💬 افتح المحادثة', url }], ...rows])); if (r) return r;
  return say(chat, `${text}\n💬 المحادثة: ${url}`, ik(rows));
}
async function codeSearch(chat, u, text) {
  const C = require('./customers'); let xs = C.search(text, u, 8);
  if (!xs.length && digits(L.toEn(text)).length >= 8) { try { for (const nu of (await findAll(text)).slice(0, 3)) C.ofNerdioUser(nu); xs = C.search(text, u, 8); } catch (e) { return say(chat, '⚠️ نيرديو مش متاح دلوقتي: ' + e.message, menu()); } }
  if (!xs.length) { setStep(chat, 'code_q'); return say(chat, 'مش لاقي طالب بالرقم / الكود / الاسم ده. اكتب تاني أو دوس «✖️ إلغاء».'); }
  if (xs.length === 1) return custCard(chat, u, xs[0].id, xs[0]);
  setStep(chat, null); return say(chat, `لقيت ${xs.length}. أنهي واحد؟`, ik(xs.map(x => [{ text: `${x.code || '—'} · ${x.name || ''}${x.batch ? ' · ' + x.batch.code : ''}`.slice(0, 60), callback_data: `cs:cu:${x.id}` }])));
}
async function custCard(chat, u, cid, hit) {
  const C = require('./customers'); let k = C.card(cid, u); if (!k) return say(chat, 'الطالب ده مش موجود.', menu());
  let nu = null; if (k.nerdio_id) { try { nu = await userById(k.nerdio_id); if (nu) { C.ofNerdioUser(nu); k = C.card(cid, u); } } catch { /* the nightly numbers */ } }
  setStep(chat, 'cust', { cid, nid: k.nerdio_id, name: k.name });
  const x = nu ? OR().studentOf(nu, require('./v244').authorOf([nu])) : null, mods = x ? new Set(x.enr.filter(e => !e.free && e.paid > 0).map(e => e.course)).size : k.mods, cur = x ? x.currency : k.currency;
  const debt = x ? x.debt : k.debt, od = x ? x.overdue : k.overdue, old = hit && hit.via === 'old_code' && hit.old_code ? `🔁 الكود ${hit.old_code} قديم، اتغيّر لـ ${k.code}\n` : '';
  const txt = `${old}🆔 ${k.code || '⚠️ مالوش كود لسه'}${k.manual.code ? ' ✋' : ''}\n👤 ${k.name || '—'}${k.manual.name ? ' ✋' : ''}\n🎓 الدفعة: ${k.batch ? `${k.batch.code}${k.batch.no ? ' · ' + k.batch.no : ''}` : '—'}${k.manual.batch ? ' ✋' : ''}
📞 نيرديو: ${k.phone || '—'}${nu && nu.fullName && nu.fullName !== k.name ? ` · الاسم على نيرديو: ${nu.fullName}` : ''}${k.nerdio_id ? '' : ' (مالوش حساب على نيرديو لسه)'}
💳 ${k.nerdio_id ? `اشترك في ${mods} مديول · ${debt > 0 ? `عليه ${money(debt, cur)}${od ? ` (${od} قسط متأخر)` : ''}` : 'مفيش عليه فلوس'}` : '—'}${k.loyal ? `\n⭐ عميل دائم (${(k.mods || 0) + (k.ly_mods || 0)} مديولات${k.ly_mods ? `، منهم ${k.ly_mods} السنة اللي فاتت` : ''})` : ''}${k.discount ? `\n🎁 مرشّح لخصم (معلومة بس، القرار ليك): ${k.discount}` : ''}
${k.state && k.state.text ? k.state.text + '\n' : ''}💬 تليجرام: ${k.tg ? (k.tg.chat ? `«${k.tg.name || ''}»${k.tg.last_at ? ` · آخر رسالة ${L.dayStr(k.tg.last_at)}` : ''}${k.tg.waiting_since ? ' · ⏳ مستني رد' : ''}` : 'مربوط بس مفيش محادثة لسه') : 'مش مربوط بمحادثة على حساب الأكاديمية'}${k.open_issues ? `\n⚠️ مشاكل لسه ماتحلتش: ${k.open_issues}` : ''}${k.old_codes.length ? `\n🔁 أكواد قديمة: ${k.old_codes.map(o => `${o.code} (اتغيّر لـ ${o.new_code || '—'})`).join('، ')}` : ''}${k.reg_batch ? `\n🎓 كتب في بوت التسجيل: «${k.reg_batch}»` : ''}`;
  const rows = [[...(k.nerdio_id ? [{ text: '✏️ تعديل مستخدم', callback_data: `cs:u:${k.nerdio_id}` }] : []), k.code ? { text: '✏️ تعديل الكود', callback_data: `cs:ce:${k.id}` } : { text: '🆔 اعمله كود', callback_data: `cs:cg:${k.id}` }]];
  // v2.47.1 link a chat (a second account if he has one) · ⛔ (customer service / admin only)
  if (['admin', 'cs'].includes(u.role)) rows.push([{ text: '🔗 اربط محادثة', callback_data: `cs:cq:${k.id}` }, k.ban ? { text: '✅ شيل المنع', callback_data: `cs:cx0:${k.id}` } : { text: '⛔ ممنوع التعامل', callback_data: `cs:cx:${k.id}` }]);
  return sayUrl(chat, txt, rows, k.tg && k.tg.url);
}
// v2.47.1 «📊 حالة العملاء»: how many of each mark (his batches only for a supervisor), then who — each opens his card (chat, code, ⛔…)
async function stateMenu(chat, u) { const C = require('./customers'), n = C.stateCounts(u), ks = Object.keys(C.ST).filter(k => n[k]);
  if (!ks.length) return say(chat, 'لسه مفيش طلبة متعلّمين.', menu());
  const rows = ks.map(k => [{ text: `${C.ST[k][0]} ${C.ST[k][1]} (${n[k]})`, callback_data: `cs:sl:${k}` }]);
  return say(chat, '📊 حالة العملاء · اختار العلامة:', ik(rows)); }
async function stateList(chat, u, key) { const C = require('./customers'); if (!C.ST[key]) return null; const xs = C.stateRows(u, key);
  if (!xs.length) return say(chat, 'مفيش حد هنا دلوقتي.', menu()); const top = xs.slice(0, 40);
  const rows = top.map(c => [{ text: C.cutU(`${(C.stateOf(c) || {}).emo || ''} ${c.name || ''} · ${c.code || '—'}`.trim(), 60), callback_data: `cs:cu:${c.id}` }]);
  return say(chat, `${C.ST[key][0]} ${C.ST[key][1]}: ${xs.length} طالب${xs.length > top.length ? ` (أول ${top.length}، والباقي في الداشبورد)` : ''}\nدوس على أي حد يطلعلك كارته ومحادثته:`, ik(rows)); }
// v2.47.2 a forwarded message: whose chat (Telegram tells his id, unless he hid it: then by the name he shows, if only one chat has it)
async function fwdIn(chat, u, step, d, uid, name) {
  const C = require('./customers'); C.ensure(); if (step && step !== 'cust_chatq') setStep(chat, null); // whatever he was typing is left
  if (!uid) { const n = String(name || '').trim(), ex = n ? all('SELECT user_id, name, username FROM tgc_chats WHERE staff=0 AND name=? LIMIT 2', n) : [];
    const xs = ex.length === 1 ? ex : n ? all("SELECT user_id, name, username FROM tgc_chats WHERE staff=0 AND name LIKE ? ESCAPE '\\' LIMIT 10", `%${n.replace(/[\\%_]/g, x => '\\' + x)}%`) : [];
    if (xs.length !== 1) return say(chat, `الطالب ده قافل في تليجرام إن حسابه يبان في الرسايل المحوّلة${xs.length > 1 ? `، وفيه ${xs.length} محادثات بالاسم «${n}»` : ''}.\n${step === 'cust_chatq' ? 'اكتب يوزره أو جزء مختلف من اسم المحادثة:' : 'دوّر عليه بـ «🔎 كود طالب» (كوده أو رقمه).'}`);
    uid = xs[0].user_id; }
  if (step === 'cust_chatq' && d.cid) return custEdit(chat, u, d.cid, X => X.setLink(u, d.cid, uid, 'bot')); // «🔗 اربط محادثة» of this student
  const c = one('SELECT * FROM cust WHERE tg_user=? OR id=(SELECT cust_id FROM cust_tg2 WHERE user_id=?)', uid, uid);
  if (c) return custCard(chat, u, c.id);
  setStep(chat, 'fwd_link', { uid }); return say(chat, '🔗 المحادثة دي مش مربوطة بطالب لسه.\nاكتب كوده أو رقمه أو اسمه، وهربطها بيه (ولو ليه حساب تليجرام تاني، دي هتبقى حسابه التاني):');
}
async function fwdLink(chat, u, uid, text) {
  const C = require('./customers'); let xs = C.search(text, u, 8);
  if (!xs.length && digits(L.toEn(text)).length >= 8) { try { for (const nu of (await findAll(text)).slice(0, 3)) C.ofNerdioUser(nu); xs = C.search(text, u, 8); } catch { /* the list as it is */ } }
  if (!xs.length) return say(chat, 'مش لاقي طالب بالكود / الرقم / الاسم ده. اكتب تاني أو دوس «✖️ إلغاء».');
  if (xs.length === 1) return custEdit(chat, u, xs[0].id, X => X.setLink(u, xs[0].id, uid, 'bot'));
  setStep(chat, null); return say(chat, `لقيت ${xs.length}. أنهي واحد؟`, ik(xs.map(x => [{ text: C.cutU(`${x.code || '—'} · ${x.name || ''}${x.batch ? ' · ' + x.batch.code : ''}`, 60), callback_data: `cs:fl:${x.id}-${uid}` }])));
}
async function custEdit(chat, u, cid, fn) {
  try { fn(require('./customers')); setStep(chat, null); await say(chat, '✓ اتسجل. لو الطالب ليه محادثة على حساب الأكاديمية، اسمها هيتغير لوحده.'); return custCard(chat, u, cid); }
  catch (e) { if (e.code === 'need_batch') { setStep(chat, null); await say(chat, '🎓 الطالب ده مالوش دفعة لسه. اختار دفعته:'); return onCb({ id: '0', data: `cs:cb:${cid}`, from: { id: chat }, message: null }); } setStep(chat, null); return say(chat, '⚠️ ' + e.message, menu()); }
}
// v2.45 the installments of each course as Nerdio has them: number · amount · due date · paid or late
function instText(nu) {
  const T = Date.now(), lines = [];
  for (const e of (nu.enrollments || []).filter(x => !x.isExpired && (x.installments || []).length)) {
    const cur = e.currency, rows = [...e.installments].sort((a, b) => (a.number || 0) - (b.number || 0)).map(i => { const due = Date.parse(i.dueDate || ''), paid = !!(i.payment && /^(SUCCE|ACCEPT|APPROV|PAID|COMPLETE|CONFIRM)/i.test(String(i.payment.status || 'PAID'))), late = !paid && due && due < T;
      return `   ${paid ? '✅' : late ? '⚠️' : '⏳'} قسط ${i.number || '?'}: ${money(i.amountCent, cur)} · ${due ? new Date(due).toISOString().slice(0, 10) : '—'}${paid ? ' (اتدفع)' : late ? ' (متأخر)' : ''}`; });
    lines.push(`• ${(e.course || {}).title || ''}:\n${rows.join('\n')}`); }
  return lines.length ? `\n\n🧾 الأقساط:\n${lines.slice(0, 5).join('\n')}` : '';
}
// v2.46.1 no «تسجيل دفعة» in the bot: the rare manual payment is made on Nerdio itself
// the supervisor decided on the team bot
async function taskDecide(u, tid, ok) {
  ensure(); const t = one('SELECT * FROM cs_tasks WHERE id=?', tid); if (!t || t.status !== 'open') return 'الطلب ده اتقفل خلاص.'; if (!['admin', 'supervisor'].includes(u.role)) return 'للمشرف والأدمن بس';
  run("UPDATE cs_tasks SET status=?, done_by=?, done_at=? WHERE id=?", ok ? 'done' : 'rejected', u.id, Date.now(), tid);
  const by = one('SELECT tg_id FROM users WHERE id=?', t.by); let det = ''; try { det = JSON.parse(t.data || '{}').detail || ''; } catch { /* */ }
  if (by && by.tg_id) await say(by.tg_id, ok ? `✅ الطلب #${tid} اتسجل على نيرديو\n👤 ${t.student}\n${det}` : `❌ الطلب #${tid} اترفض من ${u.name}\n👤 ${t.student}\n${det}`).catch(() => null);
  return ok ? `✓ اتسجل (#${tid})` : `✓ اترفض (#${tid})`;
}
function confirmAsk(chat, u, d, act, text) {
  if (!d.nid) return say(chat, 'ابدأ من «✏️ تعديل مستخدم» تاني.', menu());
  setStep(chat, 'confirm', { ...d, act }); return say(chat, `${text}\n👤 ${d.name || ''}`, ik([[{ text: '✅ تأكيد', callback_data: `cs:ok:${act}` }, { text: '❌ إلغاء', callback_data: 'cs:no' }]]));
}
// add to a module: code → module → price → cash/installments (cash only if blocked) → summary (+ warnings) → confirm
async function addCode(chat, u, d, text) {
  const ms = matchModules(text, null, true); if (!ms.length) return say(chat, 'مش لاقي مديول مربوط بنيرديو بالكود ده. اكتبه تاني بشكل مختلف أو دوس «✖️ إلغاء».');
  if (ms.length === 1) return addModule(chat, u, d, ms[0].id);
  setStep(chat, 'add_pick', d); return say(chat, 'قصدك أنهي مديول؟', ik(ms.map(m => [{ text: modLabel(m), callback_data: `cs:am:${m.id}` }])));
}
async function addModule(chat, u, d, mid) {
  const m = one('SELECT m.*, b.code batch_code FROM modules m JOIN batches b ON b.id=m.batch_id WHERE m.id=?', mid); if (!m || !m.nerdio_course_id) return say(chat, 'المديول ده مش مربوط بنيرديو.', menu());
  let price = 0, cur = null; try { const c = await NX().course(m.nerdio_course_id); price = (c && (c.priceCent || c.price_cent)) || 0; cur = c && c.currency; } catch { /* */ }
  const nd = { ...d, module_id: m.id, module: modLabel(m), course_id: m.nerdio_course_id, def_price: price, currency: cur }; setStep(chat, 'add_price', nd);
  return say(chat, `المديول: ${nd.module}\nالسعر؟`, ik([...(price ? [[{ text: `السعر العادي ${money(price, cur)}`, callback_data: 'cs:ap:def' }]] : []), [{ text: 'سعر تاني', callback_data: 'cs:ap:x' }]]));
}
async function addPrice(chat, u, d, cents) {
  const nd = { ...d, price: cents }; setStep(chat, 'add_pay', nd);
  if (d.allowed === false || one('SELECT 1 FROM stu_block WHERE nerdio_id=? AND blocked=1 AND COALESCE(ok,1)=1', d.nid)) return askStart(chat, { ...nd, pay: 'cash', n: 1, cash_only: 1 });
  return say(chat, 'الدفع إزاي؟', ik([[{ text: '💵 كاش', callback_data: 'cs:ay:cash' }, { text: '💳 تقسيط', callback_data: 'cs:ay:inst' }]]));
}
async function addSummary(chat, u, d) {
  let rs = []; try { const nu = await userById(d.nid); if (nu) rs = OR().risk(nu); } catch { /* */ }
  setStep(chat, 'confirm', { ...d, act: 'add', risk: rs.map(r => r.text).join(' | ') || null });
  const sum = `➕ إضافة لمديول\n👤 ${d.name || ''}\n📚 ${d.module}\n💰 ${money(d.price, d.currency)} · ${payText(d)}${d.cash_only ? ' (الطالب ممنوع من التقسيط)' : ''}\n🔒 المديول مش بيتفتح غير لما يدفع${d.pay === 'cash' ? '' : ' القسط الأول'} من التطبيق.`;
  if (rs.length) return say(chat, `${sum}${riskText(rs, d.nid)}\n\nتكمّل؟`, ik([[{ text: '✅ كمّل برضه', callback_data: 'cs:ok:add' }, { text: '❌ إلغاء', callback_data: 'cs:no' }]]));
  return say(chat, `${sum}\n\nتأكيد؟`, ik([[{ text: '✅ تأكيد', callback_data: 'cs:ok:add' }, { text: '❌ إلغاء', callback_data: 'cs:no' }]]));
}
// postpone installments: which enrollment → all by a month, or just the next one to next month
async function postponeStart(chat, u, d) {
  let nu; try { nu = await userById(d.nid); } catch (e) { return say(chat, '⚠️ ' + e.message, menu()); }
  const es = (nu && nu.enrollments || []).filter(e => (e.remainingAmountCent || 0) > 0 && !e.isExpired); if (!es.length) return say(chat, 'مفيش أقساط باقية على الطالب ده.', menu());
  setStep(chat, 'pp', d); if (es.length === 1) return postponeHow(chat, u, d, es[0].id, es[0]);
  return say(chat, 'أنهي مديول؟', ik(es.slice(0, 8).map(e => [{ text: `${(e.course || {}).title || ''} · باقي ${money(e.remainingAmountCent, e.currency)}`.slice(0, 55), callback_data: `cs:pe:${e.id}` }])));
}
async function postponeHow(chat, u, d, eid, e0) {
  let e = e0; if (!e) { try { const nu = await userById(d.nid); e = (nu.enrollments || []).find(x => x.id === eid); } catch { /* */ } } if (!e) return say(chat, 'مش لاقيه.', menu());
  setStep(chat, 'pp', { ...d, enr_id: e.id, enr_title: (e.course || {}).title || '', course_id: e.courseId });
  const nx = nextUnpaid(e); // v2.46.1 a grace period (days) on the next installment, or every installment a month later
  return say(chat, `«${(e.course || {}).title || ''}» · باقي ${money(e.remainingAmountCent, e.currency)}${nx ? `\nالقسط الجاي: ${money(nx.amountCent, e.currency)} · ${ymd(nx.dueDate)}` : ''}\nمهلة قد إيه؟`, ik([[{ text: '⏳ 3 أيام', callback_data: 'cs:ph:d3' }, { text: '⏳ أسبوع', callback_data: 'cs:ph:d7' }, { text: '⏳ 10 أيام', callback_data: 'cs:ph:d10' }], [{ text: '✍️ عدد أيام تاني', callback_data: 'cs:ph:dx' }], [{ text: '⏩ ترحيل كل الأقساط شهر', callback_data: 'cs:ph:all' }]]));
}
// Nerdio's API does reset device, new password and block/allow installments. Adding to a module and postponing installments
// become a request for the team to do on Nerdio (one tap «✅ اتعمل» after), unless the Nerdio write is switched on in settings.
// v2.46.1 the real Nerdio requests (as its own dashboard sends them): add = POST courses/{id}/enrollments {phoneNumber, mode, amountPaid, totalAmount, installmentsCount}
//  (always INSTALLMENTS with nothing paid: the module opens only when the student pays in the app; cash = one payment), then the due dates from the chosen start;
//  grace / move = PATCH enrollments/{id} {mode, installmentDueDates:[{number, dueDate:'YYYY-MM-DD'}]} for the unpaid ones, kept in order
const DAY = 864e5, ymd = t => new Date(t).toISOString().slice(0, 10);
const today = () => ymd(Date.now()), firstNextMonth = () => { const n = new Date(); return ymd(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 1)); };
const addMonths = (s, k) => { const x = new Date(s + 'T00:00:00Z'), y = x.getUTCFullYear(), m = x.getUTCMonth() + k, dd = x.getUTCDate(), last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return ymd(Date.UTC(y, m, Math.min(dd, last))); };
function parseDay(t) { const x = L.toEn(String(t)).trim(); let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(x); if (m) return valid(+m[1], +m[2], +m[3]); m = /^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2,4}))?$/.exec(x); if (!m) return null; const n = new Date(); let y = m[3] ? +m[3] : n.getUTCFullYear(); if (y < 100) y += 2000; let r = valid(y, +m[2], +m[1]); if (r && !m[3] && r < today()) r = valid(y + 1, +m[2], +m[1]); return r;
  function valid(y, mo, d) { const z = new Date(Date.UTC(y, mo - 1, d)); return z.getUTCMonth() === mo - 1 && z.getUTCDate() === d ? ymd(z) : null; } }
const paid = i => !!(i.payment && /^(CONFIRMED|SUCCE|PAID|APPROV|COMPLETE)/i.test(String(i.payment.status || 'CONFIRMED')));
const unpaidOf = e => [...(e.installments || [])].filter(i => !paid(i)).sort((a, b) => (a.number || 0) - (b.number || 0));
const nextUnpaid = e => unpaidOf(e)[0] || null;
const payText = d => d.pay === 'cash' ? `كاش (دفعة واحدة)${d.start ? ` يوم ${d.start}` : ''}` : `تقسيط ${d.n} أقساط${d.start ? ` من ${d.start} كل شهر` : ''}`;
const howText = h => h === 'all' ? '⏩ ترحيل كل الأقساط شهر' : /^d\d+$/.test(h || '') ? `⏳ مهلة ${h.slice(1)} يوم على القسط الجاي` : '⏳ مهلة';
function askStart(chat, d) { setStep(chat, 'add_start', d); return say(chat, (d.cash_only ? '🚫 الطالب ممنوع من التقسيط، فهيتضاف كاش (دفعة واحدة).\n' : '') + (d.pay === 'cash' ? 'يدفع إمتى؟' : 'أول قسط إمتى؟ (والباقي كل شهر)'), ik([[{ text: 'النهارده', callback_data: 'cs:as:t' }, { text: 'أول الشهر الجاي', callback_data: 'cs:as:m' }], [{ text: '✍️ تاريخ تاني', callback_data: 'cs:as:x' }]])); }
// the new due dates for a grace period / a month later (unpaid installments only, always in order)
function moved(e, how) {
  const un = unpaidOf(e); if (!un.length) throw err('مفيش أقساط باقية على المديول ده');
  const dd = un.map(i => ymd(Date.parse(i.dueDate)));
  if (how === 'all') return un.map((i, k) => ({ number: i.number, dueDate: addMonths(dd[k], 1) }));
  const n = Number(String(how).slice(1)); if (!(n >= 1 && n <= 60)) throw err('عدد أيام غلط');
  const out = []; let prev = null; un.forEach((i, k) => { let v = k === 0 ? ymd(Math.max(Date.parse(dd[0] + 'T00:00:00Z'), Date.parse(today() + 'T00:00:00Z')) + n * DAY) : dd[k]; /* a late installment: the days count from today */ if (prev && v <= prev) v = ymd(Date.parse(prev + 'T00:00:00Z') + DAY); out.push({ number: i.number, dueDate: v }); prev = v; });
  return out;
}
async function nerdioWrite(kind, d) {
  if (setting('csb_nx_write') === '0') return { manual: true };
  if (kind === 'add') {
    const nu0 = await userById(d.nid); if (!nu0) throw err('الطالب مش لاقيه على نيرديو'); const phone = nu0.mobileNumber || nu0.phoneNumber || nu0.phone; if (!phone) throw err('مفيش رقم للطالب على نيرديو');
    if ((nu0.enrollments || []).some(x => x.courseId === d.course_id && !x.isExpired)) throw err('الطالب مشترك في المديول ده خلاص');
    if (!(Number(d.price) > 0) || !d.course_id) throw err('السعر أو المديول مش واضح، ابدأ الإضافة تاني');
    const n = d.pay === 'cash' ? 1 : Math.max(1, Math.min(12, Number(d.n) || 1)), total = Math.round(d.price) / 100;
    await NX().change('post:courses/[courseId]/enrollments', { courseId: d.course_id }, { phoneNumber: phone, mode: 'INSTALLMENTS', amountPaid: 0, totalAmount: total, installmentsCount: n });
    const nu = await userById(d.nid), e = nu && (nu.enrollments || []).find(x => x.courseId === d.course_id && !x.isExpired); if (!e) throw err('نيرديو قبل الطلب بس الطالب مش ظاهر في المديول');
    let check = e.totalAmountCent === d.price ? null : `السعر على نيرديو ${money(e.totalAmountCent, e.currency)} مش ${money(d.price, d.currency)}`;
    if (d.start) { const un = unpaidOf(e); try { await NX().change('patch:enrollments/[id]', { id: e.id }, { mode: 'INSTALLMENTS', installmentDueDates: un.map((i, k) => ({ number: i.number, dueDate: addMonths(d.start, k) })) }); } catch (x) { check = [check, `اتضاف بس مواعيد الأقساط فضلت زي نيرديو (${x.message})`].filter(Boolean).join(' · '); } }
    return { ok: true, check, enr_id: e.id };
  }
  if (kind === 'postpone') {
    const nu = await userById(d.nid), e = nu && (nu.enrollments || []).find(x => x.id === d.enr_id); if (!e) throw err('الاشتراك مش لاقيه على نيرديو');
    const dates = moved(e, d.how); await NX().change('patch:enrollments/[id]', { id: e.id }, { mode: 'INSTALLMENTS', installmentDueDates: dates });
    return { ok: true, dates };
  }
  return { manual: true };
}
async function doAction(chat, u, d, act) {
  if (!d.nid || d.act !== act) return say(chat, 'ابدأ من «✏️ تعديل مستخدم» تاني.', menu());
  const who = { id: d.nid, fullName: d.name }; setStep(chat, null);
  try {
    if (act === 'dev') { await NX().change('delete:users/[id]/content-device', { id: d.nid }, { reason: `خدمة العملاء (${u.name}) من البوت` }); logAct(u, 'reset_device', who, null, true); return say(chat, `📱 اتعمل ريست للجهاز ✓\n👤 ${d.name}\nبلّغ الطالب يفتح من الجهاز الجديد.`, menu()); }
    if (act === 'pw') { const pw = crypto.randomBytes(9).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 8) + String(crypto.randomInt(10, 99));
      await NX().change('patch:users/[id]/password', { id: d.nid }, { newPassword: pw, confirmNewPassword: pw }); logAct(u, 'password', who, null, true);
      return say(chat, `🔑 الباسورد الجديد لـ ${d.name}:`, { ...ik([[{ text: '📋 انسخ الباسورد', copy_text: { text: pw } }]]) }).then(() => say(chat, pw, menu())); }
    if (act === 'block' || act === 'allow') { if (!['admin', 'cs'].includes(u.role)) return say(chat, 'منع التقسيط لخدمة العملاء والأدمن.', menu());
      const r = await OR().setInstallments(u, [d.nid], act === 'allow'); const ok = r.done === 1; logAct(u, act === 'allow' ? 'installments_allow' : 'installments_block', who, null, ok, null);
      return say(chat, ok ? (act === 'allow' ? '✅ التقسيط رجع للطالب.' : '🚫 الطالب ممنوع من التقسيط (كاش بس).') : `⚠️ نيرديو رفض: ${(r.failed[0] || {}).error || ''}`, menu()); }
    if (act === 'add' || act === 'postpone') {
      const detail = act === 'add' ? `${d.module} · ${money(d.price, d.currency)} · ${payText(d)}` : `${d.enr_title} · ${howText(d.how)}`;
      let r; try { r = await nerdioWrite(act, d); } catch (e) { r = { manual: true, error: e.message }; }
      if (r.ok) { const dl = r.dates ? r.dates.map(x => `القسط ${x.number}: ${x.dueDate}`).join(' · ') : ''; logAct(u, act, who, detail + (dl ? ` · ${dl}` : '') + (r.check ? ` · ⚠️ ${r.check}` : ''), true, d.risk); return say(chat, `✅ اتعمل على نيرديو\n👤 ${d.name}\n${detail}${dl ? `\n📅 ${dl.replace(/ · /g, '\n📅 ')}` : ''}${r.check ? `\n⚠️ راجع: ${r.check}` : ''}`, menu()); }
      ensure(); const tid = Number(run('INSERT INTO cs_tasks(kind,nerdio_id,student,data,by,at) VALUES(?,?,?,?,?,?)', act, d.nid, d.name, JSON.stringify({ detail, module_id: d.module_id || null, course_id: d.course_id || null, price: d.price || null, pay: d.pay || null, n: d.n || null, enr_id: d.enr_id || null, how: d.how || null, risk: d.risk || null }), u.id, Date.now()).lastInsertRowid);
      logAct(u, act + '_request', who, detail + (r.error ? ` · نيرديو رفض: ${r.error}` : ''), !r.error, d.risk);
      try { const B = require('./bot'); for (const a of all("SELECT tg_id FROM users WHERE role IN ('admin','supervisor') AND active=1 AND tg_id IS NOT NULL")) await B.send(a.tg_id, `${act === 'add' ? '➕ طلب إضافة لمديول' : '⏩ طلب ترحيل أقساط'} #${tid} من ${u.name}\n👤 ${d.name}\n${detail}${d.risk ? `\n⚠️ ${d.risk}` : ''}`, { reply_markup: { inline_keyboard: [[{ text: '✅ موافق واتعمل على نيرديو', callback_data: `cst:ok:${tid}` }], [{ text: '❌ مرفوض', callback_data: `cst:no:${tid}` }]] } }).catch(() => null); } catch { /* */ } // v2.45 the supervisor approves too
      return say(chat, `📝 اتسجل طلب #${tid}${r.error ? ` (نيرديو رفض: ${r.error})` : ''}\n👤 ${d.name}\n${detail}\n\nاعمله على داشبورد نيرديو، ولما تخلص دوس الزرار:`, ik([[{ text: '✅ اتعمل على نيرديو', callback_data: `cs:td:${tid}` }]]));
    }
  } catch (e) { logAct(u, act, who, 'فشل: ' + e.message, false); return say(chat, `⚠️ نيرديو رفض: ${e.message}`, menu()); }
  return say(chat, 'اتلغى.', menu());
}

/* ---------- 🔗 module link / 📋 fixed messages ---------- */
async function linkAnswer(chat, u, text) {
  const ms = matchModules(text, null, false); setStep(chat, null);
  if (!ms.length) return say(chat, `مش لاقي مديول قريب من «${text}».`, menu());
  if (ms.length === 1) return linkSend(chat, u, ms[0]);
  return say(chat, 'قصدك أنهي مديول؟', ik(ms.map(m => [{ text: modLabel(m), callback_data: `cs:lk:${m.id}` }])));
}
async function linkSend(chat, u, m) {
  if (!m) return say(chat, 'مش موجود.', menu());
  if (!m.share_link) return say(chat, `«${modLabel(m)}» لسه مالوش لينك مشاركة متسجل.\nالمشرف يحطه من الداشبورد ← رسايل الطلبة ← ⚙️ ← لينكات المديولات (أو لما يربط المديول بنيرديو باللينك).`, menu());
  logAct(u, 'link', null, modLabel(m), true);
  return say(chat, `🔗 ${modLabel(m)}\n${m.share_link}`, ik([[{ text: '📋 انسخ اللينك', copy_text: { text: m.share_link.slice(0, 256) } }]]));
}
function fixedMenu(chat) {
  const xs = fixedList().filter(x => !x.module_id); setStep(chat, 'fx', {});
  const rows = xs.slice(0, 20).map(x => [{ text: x.title.slice(0, 50), callback_data: `cs:fx:${x.id}` }]);
  if (fixedList().some(x => x.module_id)) rows.push([{ text: '🔎 رسايل مديول معيّن', callback_data: 'cs:fm' }]);
  if (!rows.length) return say(chat, 'لسه مفيش رسايل ثابتة. المشرف أو الأدمن يضيفها من الداشبورد ← رسايل الطلبة ← ⚙️.', menu());
  return say(chat, '📋 اختار الرسالة (هبعتهالك جاهزة تعملها Forward للطالب):', ik(rows));
}
async function fixedForModule(chat, u, text) {
  const ms = matchModules(text, null, false).filter(m => fixedList().some(x => x.module_id === m.id)); setStep(chat, 'fx', {});
  if (!ms.length) return say(chat, 'مفيش رسايل مخصوصة للمديول ده. دي الرسايل العامة:', menu()).then(() => fixedMenu(chat));
  if (ms.length === 1) return fixedModuleList(chat, ms[0]);
  return say(chat, 'قصدك أنهي مديول؟', ik(ms.map(m => [{ text: modLabel(m), callback_data: `cs:fxmm:${m.id}` }])));
}
function fixedModuleList(chat, m) {
  if (!m) return say(chat, 'مش موجود.', menu()); setStep(chat, 'fx', { fx_module: m.id });
  const xs = fixedList().filter(x => x.module_id === m.id || !x.module_id);
  return say(chat, `📋 رسايل «${require('./clean').cleanTitle(m.name)}»:`, ik(xs.slice(0, 20).map(x => [{ text: `${x.module_id ? '📌 ' : ''}${x.title}`.slice(0, 50), callback_data: `cs:fx:${x.id}` }])));
}
async function fixedSend(chat, u, id, mid) {
  const x = fixedList().find(y => y.id === id); if (!x) return say(chat, 'الرسالة دي اتشالت.', menu());
  const m = (x.module_id || mid) ? one('SELECT * FROM modules WHERE id=?', x.module_id || mid) : null, t = fillMsg(x.text, m);
  logAct(u, 'fixed', null, x.title, true); return say(chat, t, menu());
}

/* ---------- dashboard side ---------- */
function log(q = {}) { ensure(); return all(`SELECT a.*, u.name by_name FROM cs_actions a LEFT JOIN users u ON u.id=a.user_id ${q.user ? 'WHERE a.user_id=?' : ''} ORDER BY a.id DESC LIMIT 300`, ...(q.user ? [q.user] : [])); }
function logOf(nid) { ensure(); return all('SELECT a.action, a.detail, a.ok, a.risk, a.at, u.name by_name FROM cs_actions a LEFT JOIN users u ON u.id=a.user_id WHERE a.nerdio_id=? ORDER BY a.id DESC LIMIT 50', String(nid)); }
function tasks(q = {}) { ensure(); return all(`SELECT t.*, u.name by_name, d.name done_name FROM cs_tasks t LEFT JOIN users u ON u.id=t.by LEFT JOIN users d ON d.id=t.done_by ${q.all ? '' : "WHERE t.status='open'"} ORDER BY t.id DESC LIMIT 200`).map(t => ({ ...t, data: J(t.data) })); }
function taskDone(u, id, note) { ensure(); const t = one('SELECT * FROM cs_tasks WHERE id=?', id); if (!t) throw err('مش موجود', 404); run("UPDATE cs_tasks SET status='done', done_by=?, done_at=?, note=? WHERE id=?", u.id, Date.now(), note ? String(note).slice(0, 500) : null, id); logAct(u, 'task_done', { id: t.nerdio_id, fullName: t.student }, t.kind, true); return { ok: true }; }
function links() { ensure(); return all('SELECT m.id, m.name, m.code, m.share_link, m.nerdio_module, b.code batch_code FROM modules m JOIN batches b ON b.id=m.batch_id WHERE b.active=1 ORDER BY b.code, m.term, m.ord, m.id'); }
function setLink(mid, link) { ensure(); const l = String(link || '').trim(); if (l && !/^https?:\/\/\S+$/i.test(l)) throw err('اللينك لازم يبدأ بـ https://'); run('UPDATE modules SET share_link=? WHERE id=?', l || null, mid); return { ok: true }; }
async function setBot(aid, token) {
  const call = (tok, m, b) => fetch(`${TGAPI()}/bot${tok}/${m}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json()).catch(() => ({ ok: false }));
  const cur = botOf(aid);
  if (!token) { if (cur.token) await call(cur.token, 'deleteWebhook'); D.core.prepare('DELETE FROM cs_bots WHERE aid=?').run(aid); return { ok: true }; }
  if (!/^\d+:[A-Za-z0-9_-]{30,}$/.test(token)) throw err('التوكن شكله غلط. انسخه زي ما هو من @BotFather');
  if (D.academies(true).some(a => a.bot_token === token) || D.core.prepare('SELECT 1 FROM ld_bots WHERE token=?').get(token) || D.core.prepare('SELECT 1 FROM fb_bots WHERE token=?').get(token) || D.core.prepare('SELECT 1 FROM cs_bots WHERE token=? AND aid<>?').get(token, aid)) throw err('البوت ده مستخدم في حاجة تانية. اعمل بوت جديد لخدمة العملاء');
  const me = await call(token, 'getMe'); if (!me.ok) throw err('التوكن مش شغال');
  const b0 = base(); if (!b0) throw err('PUBLIC_URL مش متظبط في .env على السيرفر');
  const secret = crypto.randomBytes(24).toString('hex');
  const wh = await call(token, 'setWebhook', { url: `${b0}/tg/cs/${aid}/${secret}`, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
  if (!wh.ok) throw err('تليجرام رفض ربط البوت');
  D.core.prepare('INSERT INTO cs_bots(aid,token,username,secret) VALUES(?,?,?,?) ON CONFLICT(aid) DO UPDATE SET token=excluded.token, username=excluded.username, secret=excluded.secret').run(aid, token, me.result.username, secret);
  return { ok: true, username: me.result.username };
}
function view() { ensure(); const b = botOf(D.aid()); return { bot: b.username || null, staff: all(`SELECT COUNT(*) n FROM users WHERE active=1 AND tg_id IS NOT NULL AND role IN ('cs','admin','supervisor')`)[0].n, open_tasks: one("SELECT COUNT(*) n FROM cs_tasks WHERE status='open'").n, nx_write: setting('csb_nx_write') !== '0', fixed: fixedList() }; }
async function tick() { /* v2.41 nothing periodic: answers come back on the team bot */ }
function reportText(r0, r1) { try { ensure(); const n = all('SELECT action, COUNT(*) n FROM cs_actions WHERE at>=? AND at<? GROUP BY action', r0, r1); if (!n.length) return '';
  const AL = { reset_device: 'ريست جهاز', password: 'باسورد', add_request: 'طلب إضافة لمديول', add: 'إضافة لمديول', postpone_request: 'طلب تأجيل أقساط', postpone: 'تأجيل أقساط', installments_block: 'منع تقسيط', installments_allow: 'رجوع تقسيط', note: 'ملاحظة', link: 'لينك مديول', fixed: 'رسالة ثابتة', question: 'سؤال للدكتور', task_done: 'طلب اتنفّذ' };
  return `[بوت خدمة العملاء] ${n.map(x => `${AL[x.action] || x.action} ${x.n}`).join(' · ')} · طلبات نيرديو مستنية ${one("SELECT COUNT(*) n FROM cs_tasks WHERE status='open'").n}`; } catch { return ''; } }
// kept for older callers
const convs = () => []; const answer = async () => { throw err('البوت بقى لفريق خدمة العملاء بس'); }; const close = () => ({ ok: true }); const onAccountDM = async () => false;
module.exports = { say, tg, custCard, codeSearch, taskDecide, instText, ensure, botOf, onUpdate, setBot, view, tick, reportText, M, findAll, userById, matchModules, fixedList, saveFixed, log, logOf, tasks, taskDone, links, setLink, convs, answer, close, onAccountDM, staffOf };
