'use strict';
// v2.40 the academy's own Telegram account (a real account, e.g. Med-x Academy's), through the «tguser» container.
// The owner logs in once from the dashboard (phone → code from Telegram → 2-step password if any). The session stays on the server.
// Used by: tgfolder.js (private channel per module in a «Nerdio» folder), outreach.js (installments / renewal), csbot.js (customer service).
const crypto = require('node:crypto');
const D = require('./db');
const err = (m, status = 400, x = {}) => Object.assign(new Error(m), { status, ...x });
const URL_ = () => (process.env.TGUSER_URL || 'http://tguser:8790').replace(/\/$/, '');
const KEY = () => crypto.createHash('sha256').update('tguser:' + (process.env.TELEGRAM_API_HASH || '')).digest('hex');
const acc = () => 'a' + D.aid();
const MSG = { flood: 'تليجرام طلب نستنى شوية قبل رسايل تانية', peer_flood: 'تليجرام قفل على الحساب الرسايل لناس جديدة مؤقتًا. هنكمل بكرة', not_found: 'مفيش حساب تليجرام باليوزر/الرقم ده', privacy: 'الشخص قافل الرسايل من الغرباء أو عامل بلوك', login: 'حساب تليجرام الأكاديمية مش متسجل دخول', api: 'TELEGRAM_API_ID و TELEGRAM_API_HASH مش موجودين في .env', code: 'الكود غلط أو انتهى', password: 'كلمة السر غلط', expired: 'ابدأ الدخول من الأول', phone: 'اكتب الرقم بكود الدولة، زي +2010…' };

async function call(method, p, body, opts = {}) {
  let r; try {
    r = await fetch(URL_() + p + (method === 'GET' ? (p.includes('?') ? '&' : '?') + 'acc=' + acc() : ''), { method, headers: { 'content-type': 'application/json', 'x-key': KEY() }, body: method === 'GET' ? undefined : JSON.stringify({ acc: acc(), ...(body || {}) }), signal: AbortSignal.timeout(opts.timeout || 60e3) });
  } catch (e) { throw err('خدمة حساب تليجرام مش شغالة على السيرفر (vitalmedx-tguser)', 503, { code: 'down' }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw err(MSG[j.code] || j.error || `tguser ${r.status}`, r.status === 429 ? 429 : r.status >= 500 ? 502 : 400, { code: j.code || 'error', wait: j.wait || 0 });
  return j;
}
async function status() { try { const s = await call('GET', '/status'); return { up: true, authorized: !!s.authorized, me: s.me || null, waiting: !!s.waiting }; } catch (e) { return { up: e.code !== 'down', authorized: false, me: null, error: e.message }; } }
const ready = async () => (await status()).authorized;
const loginStart = phone => call('POST', '/login/start', { phone });
const loginCode = code => call('POST', '/login/code', { code });
const loginPassword = password => call('POST', '/login/password', { password });
const logout = () => call('POST', '/logout', {});
const send = (to, text, name, userId) => call('POST', '/send', { to: to || undefined, text, name, user_id: userId || undefined }); // v2.47 by the student's Telegram id when he's linked
const reply = (userId, text) => call('POST', '/reply', { user_id: userId, text });
const channelCreate = (title, about) => call('POST', '/channel/create', { title, about });
// file: a path inside DATA_DIR (shared with the container, read-only there)
function rel(fp) { const path = require('node:path'), r = path.relative(D.DATA_DIR, fp); if (r.startsWith('..') || path.isAbsolute(r)) throw err('الملف لازم يكون جوه مجلد الداتا'); return r; }
const post = (channelId, x) => call('POST', '/channel/post', { channel_id: channelId, ...(x.file ? { file: rel(x.file), caption: x.caption, document: !!x.document } : { text: x.text }) }, { timeout: 45 * 60e3 });
const folder = (title, ids, folderId) => call('POST', '/folder', { title, channel_ids: ids, folder_id: folderId });
const inbox = after => call('GET', '/inbox?after=' + (Number(after) || 0)).then(j => j.rows || []);
// a temp file the container can read
function outFile(name) { const path = require('node:path'), fs = require('node:fs'), dir = path.join(D.DATA_DIR, 'tgu-out'); fs.mkdirSync(dir, { recursive: true }); return path.join(dir, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${String(name || 'file').replace(/[^\w.\-]+/g, '_').slice(-60)}`); }
// v2.43 views / reactions / forwards / poll voters of channel posts + members
async function stats(chat, ids) { return call('POST', '/stats', { acc: acc(), chat: String(chat), ids }); }
// v2.47 reading the account for the customers' file (only reads, nothing marked as read) + the name the account shows for a student
const dialogs = (limit = 6000) => call('GET', `/dialogs?limit=${Math.max(1, Math.min(6000, Number(limit) || 6000))}`, null, { timeout: 15 * 60e3 }); // v2.50.3 the hourly reading: the newest chats only
const history = (userId, after, limit) => call('GET', `/history?user_id=${Number(userId)}&after=${Number(after) || 0}&limit=${Number(limit) || 400}`, null, { timeout: 5 * 60e3 }).then(j => j.msgs || []);
const recent = (limit, unread) => call('GET', `/recent?limit=${Math.min(200, Number(limit) || 40)}${unread ? '&unread=1' : ''}`, null, { timeout: 120e3 }).then(j => j.chats || []); // v2.50 read the account without opening Telegram (marks nothing read)
const lastMsgs = (userId, n) => call('GET', `/history?user_id=${Number(userId)}&last=${Math.min(200, Number(n) || 30)}`, null, { timeout: 60e3 }).then(j => j.msgs || []);
// a chat read for the first time: its newest messages + when it started (a long chat's old years aren't read one by one)
const firstRead = (userId, n) => call('GET', `/history?user_id=${Number(userId)}&last=${Math.min(500, Number(n) || 300)}&first=1`, null, { timeout: 5 * 60e3 }).then(j => ({ msgs: j.msgs || [], first_at: j.first_at || null }));
const chatStats = (chatId, days) => call('GET', `/chat/stats?chat_id=${encodeURIComponent(chatId)}&days=${Number(days) || 30}`, null, { timeout: 5 * 60e3 });
const contactName = x => call('POST', '/contact/name', { user_id: x.user_id || undefined, phone: x.phone || undefined, first_name: x.first_name, last_name: x.last_name || '', ...(x.keep === false ? { keep: false } : {}) });
// v2.47.3 the account's contacts (read) · out of the contacts and kept from seeing the account's stories (their chats stay)
const contactsList = () => call('GET', '/contacts', null, { timeout: 120e3 }).then(j => j.contacts || []);
const contactsDrop = (ids, o = {}) => call('POST', '/contacts/drop', { user_ids: ids, delete: o.delete !== false, stories: o.stories !== false }, { timeout: 300e3 });
// v2.48 the people in a group / channel (only reads; a channel needs the account to be its admin)
const members = chatId => call('GET', `/members?chat_id=${encodeURIComponent(chatId)}&limit=5000`, null, { timeout: 10 * 60e3 }).then(j => j.members || []);
module.exports = { recent, members, contactsList, contactsDrop, firstRead, lastMsgs, dialogs, history, chatStats, contactName, stats, call, status, ready, loginStart, loginCode, loginPassword, logout, send, reply, channelCreate, post, folder, inbox, outFile, acc, MSG };
