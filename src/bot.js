'use strict';
const D = require('./db');
const { one, all, run, setting, audit } = D;
const L = require('./logic');

const TG = process.env.TG_API || 'https://api.telegram.org';
// each academy can have its own bot; academies without one share the main bot (BOT_TOKEN)
const tokenFor = aid => { const a = aid ? D.academy(aid) : null; return (a && a.bot_token) || process.env.BOT_TOKEN || null; };
const curToken = () => { const s = D.ctx(); return tokenFor(s && s.aid); };
const enabled = () => !!curToken();
const shared = () => D.academies().filter(a => !a.bot_token);
const fmt = t => new Intl.DateTimeFormat('en-GB', { timeZone: L.TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(t);
const money = n => (Math.round(n * 100) / 100).toLocaleString('en-US');

// Telegram refuses texts over 4096 and captions over 1024 characters → split / move the long caption to its own message (v2.15.1)
const splitText = (t, max = 3900) => { const out = []; let rest = t; while (rest.length > max) { let cut = rest.lastIndexOf('\n', max); if (cut < max * 0.5) cut = rest.lastIndexOf(' ', max); if (cut < max * 0.5) cut = max; out.push(rest.slice(0, cut)); rest = rest.slice(cut).replace(/^\s+/, ''); } out.push(rest); return out; };
async function call(method, params) {
  if (!enabled()) return null;
  if (params && typeof params.text === 'string') params = { ...params, text: L.toEn(params.text) }; if (params && typeof params.caption === 'string') params = { ...params, caption: L.toEn(params.caption) };
  try { params = require('./codefmt').body(params); } catch { /* */ } // v2.42 batch codes with an arrow
  if (method === 'sendMessage' && params.text && params.text.length > 4000) {
    const parts = splitText(params.text), { reply_markup, ...base } = params; let r = null;
    for (let i = 0; i < parts.length; i++) r = await call1(method, { ...base, text: parts[i], ...(i === parts.length - 1 && reply_markup ? { reply_markup } : {}) });
    return r;
  }
  if (method === 'editMessageText' && params.text && params.text.length > 4000) params = { ...params, text: params.text.slice(0, 3990) + '…' };
  if (params && typeof params.caption === 'string' && params.caption.length > 1000 && /^send/.test(method)) {
    await call('sendMessage', { chat_id: params.chat_id, text: params.caption });
    params = { ...params, caption: params.caption.slice(0, 900) + '…' };
  }
  return call1(method, params);
}
async function call1(method, params) {
  try {
    const r = await fetch(`${TG}/bot${curToken()}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params) });
    const j = await r.json();
    if (!j.ok) { console.error('tg', method, j.description); lastTgError = `${method}: ${j.description}`; }
    return j.ok ? j.result : null;
  } catch (e) { console.error('tg', method, e.message); lastTgError = `${method}: ${e.message}`; return null; }
}
let lastTgError = null;
async function sendFile(method, field, chat_id, buf, filename, caption, mime, replyTo, markup) {
  if (!enabled()) { lastTgError = `${method}: مفيش توكن بوت للأكاديمية دي`; return null; }
  try {
    const fd = new FormData();
    fd.append('chat_id', String(chat_id));
    if (caption) { let cp = L.toEn(caption); try { cp = require('./codefmt').apply(cp); } catch { /* */ } fd.append('caption', cp.slice(0, 1024)); }
    if (replyTo) fd.append('reply_to_message_id', String(replyTo));
    if (markup) { let mk = markup; try { mk = require('./codefmt').body({ reply_markup: markup }).reply_markup; } catch { /* */ } fd.append('reply_markup', JSON.stringify(mk)); }
    fd.append(field, new Blob([buf], { type: mime || 'application/octet-stream' }), filename);
    const r = await fetch(`${TG}/bot${curToken()}/${method}`, { method: 'POST', body: fd });
    const j = await r.json();
    if (!j.ok) { console.error('tg', method, j.description); lastTgError = `${method}: ${j.description}`; } // v2.46.14 the reason is kept (backups said «failed» with no reason)
    return j.ok ? j.result : null;
  } catch (e) { console.error('tg', method, e.message); lastTgError = `${method}: ${e.message}`; return null; }
}
// owners get messages from every academy: label the ones that aren't from the academy they're on in the bot
function tagAcademy(chat, text) {
  const s = D.ctx(); if (!s || typeof text !== 'string' || (D.academy(s.aid) || {}).bot_token || shared().length < 2) return text;
  const o = D.core.prepare('SELECT bot_aid FROM owners WHERE tg_id=? AND active=1').get(String(chat));
  const env = String(chat) === String(process.env.ADMIN_CHAT_ID || '');
  if (o ? o.bot_aid === s.aid : !env) return text;
  return `🏫 ${(D.academy(s.aid) || {}).name}\n${text}`;
}
// every ordinary private message carries the open-threads keyboard (so it never disappears)
// v2.46.11 every step of a command can go back one step or be cancelled: the step's question is kept, «⬅️ رجوع» shows the one before
const NAV_KINDS = new Set(['mpno', 'rwrong', 'npn', 'tsr', 'new', 'nfp', 'nvn', 'gapn', 'prq', 'rtq', 'leave', 'lvedit', 'rev', 'lst', 'addto', 'oldy', 'qe', 'swhy', 'cwhy', 'lmiss', 'gfx', 'frn', 'dfp', 'tkq']);
const NAV_ROW = [{ text: '⬅️ رجوع', callback_data: 'fl:b' }, { text: '✖️ إلغاء', callback_data: 'fl:x' }];
function flowNow(tg) { try { return one('SELECT * FROM bot_flows WHERE tg_id=? AND at>?', String(tg), Date.now() - 20 * 60e3); } catch { return null; } }
const send = (chat_id, text, extra = {}) => {
  if (!chat_id) return null;
  const { _kb, _nonav, ...ex } = extra;
  if (Number(chat_id) > 0 && !_nonav) { const fl = flowNow(chat_id); if (fl && NAV_KINDS.has(fl.kind) && (!ex.reply_markup || ex.reply_markup.inline_keyboard)) {
    try { run('UPDATE bot_flows SET ptext=?, pmarkup=? WHERE tg_id=?', String(text || '').slice(0, 3500), ex.reply_markup ? JSON.stringify(ex.reply_markup) : null, String(chat_id)); } catch { /* */ }
    ex.reply_markup = { inline_keyboard: [...((ex.reply_markup && ex.reply_markup.inline_keyboard) || []), NAV_ROW] }; } }
  if (!ex.reply_markup && !_kb && Number(chat_id) > 0) { try { const mk = require('./threads').markupFor(chat_id); if (mk) ex.reply_markup = mk; } catch {} }
  try { require('./webpush').mirror(chat_id, text); } catch {} // v2.31 same message as a phone notification
  return call('sendMessage', { chat_id, text: tagAcademy(chat_id, text), ...ex });
};

const coversNames = l => { try { const ids = JSON.parse(l.covers || '[]'); return ids.length ? all(`SELECT name FROM lectures WHERE id IN (${ids.map(Number).join(',')}) ORDER BY sent_at`).map(x => x.name) : []; } catch { return []; } };
function lectureText(l, title) {
  const cv = coversNames(l); title = title || (l.type === 'revision' ? '📚 مراجعة جديدة' : 'محاضرة جديدة');
  const md = l.module_id && l.show_module ? (one('SELECT name FROM modules WHERE id=?', l.module_id) || {}).name : null;
  const fl = L.followerName(l);
  const nf = (() => { try { return (one('SELECT COUNT(*) n FROM lecture_files WHERE lecture_id=?', l.id) || {}).n || 0; } catch { return 0; } })();
  return `${title} #${l.id}\n${l.name}${md ? `\nالموديول: ${md}` : ''}${fl ? `\n👤 متابع الدفعة: ${fl}` : ''}${cv.length ? `\nعلى المحاضرات: ${cv.join('، ')}` : ''}${l.doc_note ? `\n📝 ملاحظة: ${l.doc_note}` : ''}${nf ? `\n📎 معاها ${nf + 1} ملفات (كلها محاضرة واحدة)` : ''}\nالنوع: ${L.typeLabel(l)}\nالسعر: ${money(l.price)}\n${l.no_q ? `المطلوب: فيديو الشرح بس (${L.notesOn() ? 'من غير نوتس' : l.guide_id ? 'الأسئلة في آخر الملف، مفيش ملف أسئلة' : 'مفيش ملف أسئلة'})` : `المطلوب: فيديو الشرح + ${L.notesOn() ? 'النوتس (ملف واحد PDF أو صور)' : 'ملف الأسئلة'}`}${L.notesOn() ? '' : '\n📒 النوتس اختيارية: لو عايز تبعتها مع الفيديو دوس «إضافة نوتس»'}\nآخر موعد: ${fmt(l.sent_at + L.deadline())}`;
}
// v2.52 the doctor's notes are his choice: one button under the lecture («📒 إضافة نوتس مع فيديو المحاضرة»); he sends them as PDF and they go up with the video
const notesRow = l => (L.notesOn() || !l || l.notes_at ? [] : [[{ text: l.notes_want ? '📒 هبعت نوتس (دوس لو عايز تكمّل إرسالها)' : '📒 إضافة نوتس مع فيديو المحاضرة', callback_data: `nw:${l.id}` }]]);
const lecKb = l => [...require('./lecx').prepKb(l), [{ text: '✂️ هشرحها على كذا جزء', callback_data: `pq:${l.id}` }, { text: '💰 طلب تعديل السعر', callback_data: `prr:${l.id}` }], ...notesRow(l)];
const notesList = l => { try { return JSON.parse(l.notes_files || '[]') || []; } catch { return []; } };
const NOTES_KB = id => kb([[{ text: '✅ خلصت النوتس', callback_data: `nwd:${id}` }], [{ text: '↩️ مش هبعت نوتس', callback_data: `nwx:${id}` }]]);
// a PDF for the notes of lecture lid (from the notes button / the file picker)
async function notesAdd(chat, tg, user, lid, it, quiet) {
  const l = one('SELECT * FROM lectures WHERE id=? AND doctor_id=?', lid, user.id); if (!l) { endFlow(tg); return send(chat, 'المحاضرة دي مش موجودة.'); }
  if (l.notes_at) { endFlow(tg); return send(chat, `النوتس بتاعة المحاضرة #${l.id} اتسجلت قبل كده ✓`); }
  if (it.k !== 'pdf') { setFlow(tg, 'dnotes', 'files', { id: l.id }); return send(chat, '📒 ابعت النوتس كملف PDF (لو صور، حطها في PDF واحد أو ابعتها كـ File من اختيار «ملف»).', NOTES_KB(l.id)); }
  const fs0 = notesList(l); if (fs0.some(x => x.f === it.f || (it.u && x.u === it.u))) return true;
  fs0.push(it); run('UPDATE lectures SET notes_want=1, notes_files=? WHERE id=?', JSON.stringify(fs0.slice(0, 10)), l.id); setFlow(tg, 'dnotes', 'files', { id: l.id }); audit(user.id, 'notes_file', { lecture: l.id, n: fs0.length });
  if (quiet && fs0.length > 1 && fs0.length % 3) return true;
  const needQ = !l.no_q && !l.q_at; // the questions file is still asked: a mistaken file goes back with one tap
  return send(chat, `📒 اتضافت للنوتس بتاعة المحاضرة #${l.id} (${fs0.length} ملف) ✓\nلو فيه ملف تاني ابعته، ولما تخلص دوس «✅ خلصت النوتس».${needQ ? '\n(لو الملف ده هو ملف الأسئلة مش النوتس، دوس «📝 ده ملف الأسئلة»)' : ''}`, kb([[{ text: '✅ خلصت النوتس', callback_data: `nwd:${l.id}` }], ...(needQ ? [[{ text: '📝 ده ملف الأسئلة', callback_data: `nwq:${l.id}` }]] : []), [{ text: '↩️ مش هبعت نوتس', callback_data: `nwx:${l.id}` }]]));
}
async function notesPick(q, from, chat) {
  const user = one("SELECT * FROM users WHERE tg_id=? AND role='doctor' AND active=1", from); if (!user) return ans(q); const a = q.data.split(':');
  const p = one('SELECT * FROM bot_pending WHERE id=? AND tg_id=?', Number(a[1]), from); if (!p) return ans(q, 'الطلب ده انتهى، ابعت الملف تاني');
  if (a[0] === 'pnl') { await ans(q); const ls = all("SELECT id, name FROM lectures WHERE doctor_id=? AND notes_at IS NULL AND sent_at>? ORDER BY sent_at DESC LIMIT 10", user.id, Date.now() - 21 * L.DAY);
    if (!ls.length) return send(chat, 'مفيش محاضرات تتبعتلها نوتس دلوقتي.'); return send(chat, '📒 النوتس دي تبع أنهي محاضرة؟', kb(ls.map(l => [{ text: `#${l.id} ${l.name}`.slice(0, 60), callback_data: `pn:${p.id}:${l.id}` }]))); }
  await ans(q, '✓'); await module.exports.editKeyboard(q, []).catch(() => null);
  const pdf = /pdf$/i.test(p.mime || ''); run('DELETE FROM bot_pending WHERE id=?', p.id);
  return notesAdd(chat, from, user, Number(a[2]), { k: pdf ? 'pdf' : 'other', f: p.file_id, u: p.uid || null });
}
async function notesCb(q, from, chat) {
  const user = one("SELECT * FROM users WHERE tg_id=? AND role='doctor' AND active=1", from), [k, id] = q.data.split(':'), l = user && one('SELECT * FROM lectures WHERE id=? AND doctor_id=?', Number(id), user.id);
  if (!l) return ans(q, 'المحاضرة مش موجودة'); await ans(q);
  if (k === 'nw') { if (l.notes_at) return send(chat, `النوتس بتاعة المحاضرة #${l.id} اتسجلت خلاص ✓`); run('UPDATE lectures SET notes_want=1 WHERE id=?', l.id); setFlow(from, 'dnotes', 'files', { id: l.id }); audit(user.id, 'notes_want', { lecture: l.id });
    const n = notesList(l).length; return send(chat, `📒 ابعت النوتس بتاعة المحاضرة #${l.id} «${l.name}» هنا كملف PDF (ملف واحد أو أكتر)، ولما تخلص دوس «✅ خلصت النوتس».${n ? `\n(وصل منها ${n} ملف)` : ''}\nالنوتس اختيارية ومفيش عليها تأخير، وهتترفع للطلبة مع الفيديو.`, NOTES_KB(l.id)); }
  if (k === 'nwx') { endFlow(from); if (l.notes_at) return send(chat, 'النوتس اتسجلت خلاص.'); run('UPDATE lectures SET notes_want=0, notes_files=NULL WHERE id=?', l.id); audit(user.id, 'notes_cancel', { lecture: l.id }); await module.exports.editKeyboard(q, []).catch(() => null);
    const aid0 = require('./db').aid(); setImmediate(() => require('./db').withAcademy(aid0, () => require('./autocoord').tryUpload(one('SELECT * FROM lectures WHERE id=?', l.id))).catch(() => null));
    return send(chat, `تمام، المحاضرة #${l.id} من غير نوتس ✓`); }
  if (k === 'nwq') { // the last file was the questions file: off the notes, linked as the questions file
    const fs1 = notesList(l), last = fs1.pop(); if (!last) return send(chat, 'مفيش ملف أرجّعه.'); if (l.q_at || l.no_q) return send(chat, 'ملف الأسئلة للمحاضرة دي اتسجل خلاص.');
    const at = Date.now(); run('UPDATE lectures SET notes_files=?, q_file=?, q_at=? WHERE id=?', fs1.length ? JSON.stringify(fs1) : null, last.f, at, l.id); endFlow(from); audit(user.id, 'deliver', { lecture: l.id, kind: 'q', from_notes: true });
    await module.exports.editKeyboard(q, []).catch(() => null);
    { const aid = require('./db').aid(); setImmediate(() => require('./db').withAcademy(aid, () => require('./autocoord').onDelivered(l.id, 'q')).catch(e => console.error('ac deliver', e.message))); }
    return send(chat, `تم ربط ملف الأسئلة بالمحاضرة #${l.id} ✓${fs1.length ? `\n(النوتس فيها ${fs1.length} ملف)` : ''}`); }
  // nwd: done
  const fs0 = notesList(l); if (!fs0.length) return send(chat, 'لسه ماوصلنيش أي ملف نوتس. ابعت الـ PDF الأول.', NOTES_KB(l.id));
  if (l.notes_at) return send(chat, 'النوتس اتسجلت خلاص ✓');
  run('UPDATE lectures SET notes_at=? WHERE id=?', Date.now(), l.id); endFlow(from); audit(user.id, 'notes_done', { lecture: l.id, n: fs0.length }); await module.exports.editKeyboard(q, []).catch(() => null);
  const aid0 = require('./db').aid(); setImmediate(() => require('./db').withAcademy(aid0, async () => { const x = one('SELECT * FROM lectures WHERE id=?', l.id); if (x.uploaded_at) require('./nerdio').notesLate(x.id); else await require('./autocoord').tryUpload(x); }).catch(e => console.error('notes up', e.message)));
  const c = one('SELECT u.tg_id FROM batches b JOIN users u ON u.id=b.coordinator_id WHERE b.id=? AND u.active=1', l.batch_id); if (c && c.tg_id) await send(c.tg_id, `📒 ${user.name} بعت نوتس مع المحاضرة #${l.id} «${l.name}» (${fs0.length} ملف) · هتترفع مع الفيديو`).catch(() => null);
  return send(chat, `✓ النوتس اتسجلت مع المحاضرة #${l.id} (${fs0.length} ملف)، وهتترفع للطلبة مع الفيديو.`);
}
async function sendLecture(l, files = []) {
  const d = one('SELECT tg_id FROM users WHERE id=?', l.doctor_id);
  if (!d || !d.tg_id) return false;
  const keep = r => { if (r && r.message_id) run('INSERT INTO lecture_msgs(lecture_id,chat,msg_id) VALUES(?,?,?)', l.id, String(d.tg_id), r.message_id); };
  keep(await send(d.tg_id, lectureText(l), { reply_markup: { inline_keyboard: lecKb(l) } }));
  for (const f of files) {
    const r = await sendFile('sendDocument', 'document', d.tg_id, f.buf, f.name, f.label, f.mime); keep(r);
    if (r && r.document) { if (f.field) run(`UPDATE lectures SET ${f.field}=? WHERE id=?`, r.document.file_id, l.id); else if (f.lf_id) run('UPDATE lecture_files SET file_id=? WHERE id=?', r.document.file_id, f.lf_id); } // v2.46.24 the other files of a review
  }
  return true;
}
// v2.16 every lecture file sent to a doctor also goes to the batch supervisor, who confirms he checked it (name + content)
async function fileToSupervisor(l, by) {
  const b = one('SELECT b.code, b.year, b.supervisor_id, b.coordinator_id, un.name uni FROM batches b JOIN universities un ON un.id=b.university_id WHERE b.id=?', l.batch_id) || {};
  run('UPDATE lectures SET fr_sent_at=? WHERE id=?', Date.now(), l.id);
  const sup0 = b.supervisor_id && one('SELECT tg_id FROM users WHERE id=? AND active=1', b.supervisor_id), fol = b.coordinator_id && one("SELECT tg_id FROM users WHERE id=? AND active=1 AND role='coordinator'", b.coordinator_id);
  const sendTo = [sup0, fol].filter(x => x && x.tg_id).filter((x, i, a) => a.findIndex(y => String(y.tg_id) === String(x.tg_id)) === i); if (!sendTo.length) return false; // v2.45 the batch follower gets it too (first one to check counts)
  let okAny = false; for (const sup of sendTo) if (await fileToOne(l, by, b, sup)) okAny = true; return okAny;
}
async function fileToOne(l, by, b, sup) {
  const doc = one('SELECT name FROM users WHERE id=?', l.doctor_id) || {}, lim = L.timing('supervisor', b.supervisor_id).review;
  const cap = `📁 ملف اتبعت للدكتور — راجعه\n#${l.id} ${l.name}\nالدفعة: ${b.code} · ${b.uni || ''} ${b.year || ''}\nالدكتور: ${doc.name || '—'} · بعته: ${by && by.name || '—'}\nاتأكد إن العنوان والملف صح، ودوس «اتأكدت» خلال ${L.fmtDur(lim * 6e4)}.`;
  const kbf = { inline_keyboard: [[{ text: '✅ اتأكدت، الملف سليم', callback_data: `fr:${l.id}:ok` }], [{ text: '⚠️ فيه غلط', callback_data: `fr:${l.id}:bad` }]] };
  if (l.lec_file) { const r = await sendByKind(sup.tg_id, 'document', l.lec_file, cap, { reply_markup: kbf }); if (r) return true; }
  const fs = require('node:fs'); if (l.lec_path && fs.existsSync(l.lec_path)) { const r = await sendFile('sendDocument', 'document', sup.tg_id, fs.readFileSync(l.lec_path), l.lec_name || 'file', cap, l.lec_mime, null, kbf); if (r) return true; }
  return !!(await send(sup.tg_id, cap, { reply_markup: kbf }));
}
async function fileReviewed(u, lid, okv, note) {
  const l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l) return null;
  const b = one('SELECT coordinator_id, supervisor_id, code FROM batches WHERE id=?', l.batch_id) || {};
  const fol = u.role === 'coordinator' && (b.coordinator_id === u.id || (L.batchIds(u) || []).includes(l.batch_id)); // v2.45 the batch follower reviews too
  if (!(u.role === 'admin' || (u.role === 'supervisor' && b.supervisor_id === u.id) || fol)) return null;
  if (l.fr_at && l.fr_by && l.fr_by !== u.id) { const who = one('SELECT name FROM users WHERE id=?', l.fr_by) || {}; return Object.assign(l, { already: who.name || 'حد تاني' }); }
  run('UPDATE lectures SET fr_at=?, fr_by=?, fr_ok=?, fr_note=? WHERE id=?', Date.now(), u.id, okv ? 1 : 0, note || null, l.id);
  audit(u.id, 'file_review', { id: l.id, ok: okv });
  if (!okv) { const c = b.coordinator_id && one('SELECT tg_id, name FROM users WHERE id=?', b.coordinator_id); if (c && c.tg_id) await send(c.tg_id, `⚠️ المشرف لقى غلط في ملف المحاضرة #${l.id} «${l.name}» (دفعة ${b.code}):\n${note || 'راجع الملف والعنوان'}\nصلّحه وابعته للدكتور تاني.`); }
  return l;
}
// the doctor (or staff) asks for the lecture file again
async function sendLecFile(chat, l) {
  if (l.lec_file) { const r = await sendByKind(chat, 'document', l.lec_file, `📎 ملف المحاضرة #${l.id}\n${l.name}`); if (r) { await sendMoreFiles(chat, l); return true; } }
  const fs = require('node:fs');
  if (l.lec_path && fs.existsSync(l.lec_path)) { const r = await sendFile('sendDocument', 'document', chat, fs.readFileSync(l.lec_path), l.lec_name || 'file', `📎 ملف المحاضرة #${l.id}\n${l.name}`, l.lec_mime); if (r && r.document) { run('UPDATE lectures SET lec_file=? WHERE id=?', r.document.file_id, l.id); await sendMoreFiles(chat, l); return true; } }
  return false;
}
// v2.46.24 the other files of a review request («📚 طلب مراجعة»: several files, one lecture)
async function sendMoreFiles(chat, l) { const fs = require('node:fs'), xs = all('SELECT * FROM lecture_files WHERE lecture_id=? ORDER BY n', l.id), n = xs.length + 1;
  for (const x of xs) { const cap = `📎 ملف ${x.n} من ${n} · #${l.id}`; if (x.file_id && await sendByKind(chat, 'document', x.file_id, cap)) continue; if (x.path && fs.existsSync(x.path)) { const r = await sendFile('sendDocument', 'document', chat, fs.readFileSync(x.path), x.name || 'file', cap, x.mime); if (r && r.document) run('UPDATE lecture_files SET file_id=? WHERE id=?', r.document.file_id, x.id); } } }
// a lecture was deleted: remove its old messages from the doctor's chat and tell him
async function lectureCancelled(l, msgs = []) {
  for (const m of msgs) await call('deleteMessage', { chat_id: m.chat, message_id: m.msg_id }).catch(() => null);
  const d = one('SELECT tg_id FROM users WHERE id=?', l.doctor_id);
  if (d && d.tg_id && l.self_rev) return send(d.tg_id, `❌ المراجعة #${l.id} «${l.name}» اتلغت من مسؤول الدفعة (مش مطلوبة دلوقتي).`);
  if (d && d.tg_id) await send(d.tg_id, `❌ المحاضرة #${l.id} اتلغت\n${l.name}\nمتشتغلش عليها، ومش هتتحسب عليك. لو كنت بدأت فيها كلّم مسؤول الدفعة.`);
}
async function notifyPriceChange(l, old) {
  const d = one('SELECT tg_id FROM users WHERE id=?', l.doctor_id);
  if (d && d.tg_id) await send(d.tg_id, `تعديل سعر المحاضرة #${l.id}\n${l.name}\nالسعر القديم: ${money(old)}\nالسعر الجديد: ${money(l.price)}${l.price_reason ? `\nالسبب: ${l.price_reason}` : ''}`);
}
async function sendTicket(t) {
  const d = one('SELECT tg_id FROM users WHERE id=?', t.doctor_id);
  if (!d || !d.tg_id) return false;
  const lec = t.lecture_id ? one('SELECT name FROM lectures WHERE id=?', t.lecture_id) : null;
  const m = await send(d.tg_id, `${t.priority >= 2 ? '🔴 مستعجل – لازم يترد عليه على طول\n' : ''}${t.kind === 'problem' ? 'مشكلة' : 'سؤال'} من طالب #${t.id}${lec ? `\nعلى محاضرة: ${lec.name}` : ''}${t.due_at ? `\nمطلوب الرد قبل: ${fmt(t.due_at)}` : ''}\n\n${t.body}${t.att_path ? '\n\n(السؤال مبعوت كمان كملف تحت الرسالة دي)' : ''}\n\nاعمل Reply على الرسالة دي واكتب ردك أو ابعته ريكورد.`, { reply_markup: { force_reply: true } });
  if (!m) return false;
  run('UPDATE tickets SET tg_msg_id=? WHERE id=?', m.message_id, t.id);
  if (t.att_file_id && !t.att_path) { const r = await sendByKind(d.tg_id, t.att_kind || 'document', t.att_file_id, `سؤال #${t.id}`, { reply_to_message_id: m.message_id }); if (r) run('UPDATE tickets SET att_msg_id=? WHERE id=?', r.message_id, t.id); }
  else if (t.att_path && require('node:fs').existsSync(t.att_path)) {
    const mime = t.att_mime || '', [method, field] = /ogg|opus/.test(mime) ? ['sendVoice', 'voice'] : mime.startsWith('audio/') ? ['sendAudio', 'audio'] : mime.startsWith('image/') ? ['sendPhoto', 'photo'] : mime.startsWith('video/') ? ['sendVideo', 'video'] : ['sendDocument', 'document'];
    const r = await sendFile(method, field, d.tg_id, require('node:fs').readFileSync(t.att_path), t.att_name || 'file', `سؤال #${t.id}`, mime, m.message_id);
    if (r) { const f = r.voice || r.audio || r.video || r.document || (r.photo && r.photo.at(-1)); run('UPDATE tickets SET att_msg_id=?, att_file_id=? WHERE id=?', r.message_id, f ? f.file_id : null, t.id); }
  }
  await sendParts(d.tg_id, t, m.message_id, true);
  await require('./threads').touchTicket(t.id).catch(e => console.error('kb', e));
  return true;
}
// the rest of a question sent in several messages
async function sendPart(chat, t, p, replyTo, label = 'تكملة') {
  const cap = `${label} السؤال #${t.id}${p.body ? `:\n${p.body}` : ''}`, ex = replyTo ? { reply_to_message_id: replyTo } : {};
  if (p.file_id && p.file_kind !== 'video_note') return sendByKind(chat, p.file_kind, p.file_id, cap.slice(0, 1000), ex);
  if (p.path && require('node:fs').existsSync(p.path)) { const mime = p.mime || '', [mt, f] = /ogg|opus/.test(mime) && !/webm/.test(mime) ? ['sendVoice', 'voice'] : mime.startsWith('audio/') ? ['sendAudio', 'audio'] : mime.startsWith('image/') ? ['sendPhoto', 'photo'] : mime.startsWith('video/') ? ['sendVideo', 'video'] : ['sendDocument', 'document']; return sendFile(mt, f, chat, require('node:fs').readFileSync(p.path), p.name || 'file', cap.slice(0, 1000), mime, replyTo); }
  if (p.file_id) { const r = await sendByKind(chat, p.file_kind, p.file_id, '', ex); if (!p.body) return r; }
  return send(chat, cap, ex);
}
async function sendParts(chat, t, replyTo, toDoctor) {
  for (const p of all('SELECT * FROM ticket_parts WHERE ticket_id=? AND COALESCE(sub,0)=0 ORDER BY id', t.id)) { const r = await sendPart(chat, t, p, replyTo); /* v2.46.24 a sub reply isn't part of the question */ if (toDoctor && r && r.message_id) run('UPDATE ticket_parts SET tg_msg_id=? WHERE id=?', r.message_id, p.id); }
}
// something added after the question was sent (CS replied on the confirmation, or from the dashboard)
// v2.46.8 customer service changes a question they sent: edit · add · close · delete (the doctor / the follower are told what changed)
async function questionEdit(q, chat, from, u, k, id) {
  const t = one('SELECT * FROM tickets WHERE id=?', id), fl = one("SELECT * FROM bot_flows WHERE tg_id=? AND kind='qe'", from), d = fl ? JSON.parse(fl.data || '{}') : {};
  const done = txt => { endFlow(from); return module.exports.editKeyboard(q, []).catch(() => null).then(() => send(chat, txt)); };
  if (!t) return done('السؤال ده مش موجود.'); if (k === 'x') return done('تمام، ماتغيرش حاجة.');
  const what = t.kind === 'problem' ? 'المشكلة' : 'السؤال', doc = t.doctor_id && t.sent_doctor_at ? one('SELECT tg_id FROM users WHERE id=?', t.doctor_id) : null, co = one('SELECT u.tg_id FROM batches b JOIN users u ON u.id=b.coordinator_id WHERE b.id=?', t.batch_id);
  const sup = t.to_sup ? one('SELECT u.tg_id FROM batches b JOIN users u ON u.id=b.supervisor_id WHERE b.id=?', t.batch_id) : null; // v2.50 it went to the supervisor: he's told too
  const tellAll = async txt => { for (const x of [doc, co, sup].filter((y, i, a) => y && y.tg_id && a.findIndex(z => z && z.tg_id === y.tg_id) === i)) await send(x.tg_id, txt).catch(() => null); };
  if (k === 'a') { if (d.t !== id) return done('ابعت الرسالة تاني واعمل Reply.'); const r = await addPart(t, u, { body: d.body, file_id: d.file_id, file_kind: d.file_kind }); return done(r.msg || '✓'); }
  if (k === 'e') { if (d.t !== id || !d.body) return done('التعديل لازم يبقى رسالة مكتوبة. اكتب السؤال الصح واعمله Reply.'); if (t.reply_at || t.closed_at) return done(`${what} #${id} اترد عليه أو اتقفل، فمش بيتعدل.`);
    run('UPDATE tickets SET body=? WHERE id=?', String(d.body).slice(0, 3000), id); audit(u.id, 'ticket_edit', { id }); await tellAll(`✏️ ${what} #${id} اتعدل من خدمة العملاء:\n${String(d.body).slice(0, 1500)}`); return done(`✏️ ${what} #${id} اتعدل ✓${doc ? ' والدكتور وصله التعديل.' : ''}`); }
  if (k === 'c') { if (t.closed_at) return done('مقفول خلاص.'); run("UPDATE tickets SET closed_at=?, closed_by=?, resolution=COALESCE(resolution,'اتقفل من خدمة العملاء') WHERE id=?", Date.now(), u.id, id); audit(u.id, 'ticket_close', { id });
    if (!t.reply_at) await tellAll(`✅ ${what} #${id} اتقفل من خدمة العملاء (مش محتاج رد).`); try { await require('./threads').touchTicket(id); } catch { /* */ } return done(`✅ ${what} #${id} اتقفل.`); }
  if (k === 'd') { if (t.reply_at) return done('اترد عليه، فمش بيتمسح. تقدر تقفله.'); return send(chat, `🗑 تمسح ${what} #${id} خالص؟ مش هيرجع تاني.`, kb([[{ text: '🗑 أيوه امسحه', callback_data: `qe:dy:${id}` }, { text: '↩️ لأ', callback_data: `qe:x:${id}` }]])); }
  if (k === 'dy') { if (t.reply_at) return done('اترد عليه، فمش بيتمسح.'); await tellAll(`🗑 ${what} #${id} اتلغى من خدمة العملاء، مش محتاج رد.`); run('DELETE FROM ticket_parts WHERE ticket_id=?', id); for (const f of [t.att_path, t.reply_path]) if (f) { try { require('node:fs').rmSync(f, { force: true }); } catch { /* */ } } run('DELETE FROM tickets WHERE id=?', id); audit(u.id, 'ticket_delete', { id, body: String(t.body || '').slice(0, 300) });
    try { await require('./threads').touchTicket({ ...t, closed_at: Date.now() }); } catch { /* */ } return done(`🗑 ${what} #${id} اتمسح.`); }
  return done('✓');
}
// v2.50 a question deleted from the dashboard by customer service / the supervisor / the admin: whoever has it (the doctor it went to, the batch follower, the supervisor it went up to) is told there's nothing to answer
async function ticketCancelled(t) {
  const what = t.kind === 'problem' ? 'المشكلة' : 'السؤال', ids = [t.doctor_id && t.sent_doctor_at ? t.doctor_id : null, ...(one('SELECT coordinator_id, supervisor_id FROM batches WHERE id=?', t.batch_id) ? (b => [b.coordinator_id, t.to_sup ? b.supervisor_id : null])(one('SELECT coordinator_id, supervisor_id FROM batches WHERE id=?', t.batch_id)) : [])].filter(Boolean);
  const sent = new Set(); for (const id of ids) { const x = one('SELECT tg_id FROM users WHERE id=? AND active=1', id); if (!x || !x.tg_id || sent.has(String(x.tg_id))) continue; sent.add(String(x.tg_id));
    await send(x.tg_id, `🗑 ${what} #${t.id} اتلغى من خدمة العملاء: الطالب قال إنه خلاص، مش محتاج رد.`).catch(() => null); }
  return sent.size;
}
async function addPart(t, user, part) {
  if (t.reply_at || t.closed_at) return { ok: false, msg: `السؤال #${t.id} اترد عليه خلاص. لو ده سؤال جديد ابعته من غير Reply.` };
  const r = run('INSERT INTO ticket_parts(ticket_id,body,file_id,file_kind,path,mime,name,by,created_at) VALUES(?,?,?,?,?,?,?,?,?)', t.id, part.body || null, part.file_id || null, part.file_kind || null, part.path || null, part.mime || null, part.name || null, user.id, Date.now());
  const p = one('SELECT * FROM ticket_parts WHERE id=?', Number(r.lastInsertRowid));
  const c = one('SELECT u.tg_id FROM batches b JOIN users u ON u.id=b.coordinator_id WHERE b.id=?', t.batch_id) || {};
  if (t.sent_doctor_at && t.doctor_id) {
    const d = one('SELECT tg_id FROM users WHERE id=?', t.doctor_id) || {};
    if (d.tg_id) { const m = await sendPart(d.tg_id, t, p, t.tg_msg_id, '➕ إضافة على'); if (m && m.message_id) run('UPDATE ticket_parts SET tg_msg_id=? WHERE id=?', m.message_id, p.id); }
    if (c.tg_id) await send(c.tg_id, `➕ اتضاف جزء جديد على السؤال #${t.id}${p.body ? `: ${p.body.slice(0, 200)}` : ''}`);
  } else if (c.tg_id) await sendPart(c.tg_id, t, p, null, '➕ إضافة على');
  audit(user.id, 'ticket_add_part', { id: t.id });
  return { ok: true, msg: `اتضافت على السؤال #${t.id} ✓` };
}
const KIND_SEND = { voice: ['sendVoice', 'voice'], audio: ['sendAudio', 'audio'], photo: ['sendPhoto', 'photo'], video: ['sendVideo', 'video'], video_note: ['sendVideoNote', 'video_note'], document: ['sendDocument', 'document'] };
const sendByKind = (chat_id, kind, file_id, caption, extra = {}) => { const [m, f] = KIND_SEND[kind] || KIND_SEND.document; return call(m, { chat_id, [f]: file_id, ...(kind === 'video_note' ? {} : { caption }), ...extra }); };
const KIND_MIME = { voice: 'audio/ogg', audio: 'audio/mpeg', photo: 'image/jpeg', video: 'video/mp4', video_note: 'video/mp4', document: 'application/octet-stream' };
function msgContent(m) {
  if (m.voice) return ['voice', m.voice.file_id]; if (m.audio) return ['audio', m.audio.file_id]; if (m.photo) return ['photo', m.photo.at(-1).file_id];
  if (m.video) return ['video', m.video.file_id]; if (m.video_note) return ['video_note', m.video_note.file_id]; if (m.document) return ['document', m.document.file_id]; return null;
}
const prioLine = t => `${t.priority >= 2 ? `🔴 ${L.PRIORITY[t.priority]}` : `الأولوية: ${L.PRIORITY[t.priority ?? 1]}`}${t.due_at ? ` · مطلوب الرد قبل ${fmt(t.due_at)}` : ''}`;
const tkHead = t => { const b = one('SELECT code FROM batches WHERE id=?', t.batch_id) || {}; const l = t.lecture_id ? one('SELECT name FROM lectures WHERE id=?', t.lecture_id) : null; return `دفعة ${b.code || ''}${l ? ` · ${l.name}` : ''}${t.student ? `\nالطالب: ${t.student}` : ''}\n${prioLine(t)}`; };
async function sendAtt(chat, t, caption, extra) {
  if (t.att_file_id) return sendByKind(chat, t.att_kind || 'document', t.att_file_id, caption, extra);
  if (t.att_path && require('node:fs').existsSync(t.att_path)) return sendFile('sendDocument', 'document', chat, require('node:fs').readFileSync(t.att_path), t.att_name || 'file', caption, t.att_mime);
}
async function notifyCoordNew(t, o = {}) { // v2.50 o.to: another chat (the supervisor when the follower's time ran out), o.head: a line above it
  const c = o.to ? { tg_id: o.to } : one(`SELECT u.tg_id FROM batches b JOIN users u ON u.id=b.${t.to_sup ? 'supervisor_id' : 'coordinator_id'} WHERE b.id=?`, t.batch_id);
  if (!c || !c.tg_id) return; if (o.head) await send(c.tg_id, o.head);
  if (one('SELECT 1 FROM ticket_parts WHERE ticket_id=?', t.id)) await sendParts(c.tg_id, t, null, false);
  if (t.kind === 'problem') { await send(c.tg_id, `${t.to_sup ? '📣 شكوى للمشرف' : 'مشكلة جديدة'} #${t.id}\n${tkHead(t)}\n\n${t.body}`, { reply_markup: { inline_keyboard: [[{ text: 'اتحلت ✓', callback_data: `tp:${t.id}` }]] } }); if (t.att_file_id || t.att_path) await sendAtt(c.tg_id, t, `مرفق المشكلة #${t.id}`); return; }
  const docs = [];
  if (t.lecture_id) { const d = one('SELECT u.id, u.name FROM lectures l JOIN users u ON u.id=l.doctor_id WHERE l.id=?', t.lecture_id); if (d) docs.push(d); }
  for (const d of all("SELECT DISTINCT u.id, u.name FROM lectures l JOIN users u ON u.id=l.doctor_id WHERE l.batch_id=? AND u.active=1 ORDER BY l.sent_at DESC LIMIT 12", t.batch_id)) if (!docs.some(x => x.id === d.id)) docs.push(d);
  if (!docs.length) for (const d of all("SELECT id, name FROM users WHERE role='doctor' AND active=1 ORDER BY name LIMIT 30")) docs.push(d);
  const cm0 = await send(c.tg_id, `سؤال جديد من خدمة العملاء #${t.id}\n${tkHead(t)}\n\n${t.body}\n\nتقدر ترد بنفسك (دوس «هرد أنا» أو اعمل Reply على الرسالة دي)، أو تبعته لدكتور:`, { reply_markup: { inline_keyboard: [[{ text: '✍️ هرد أنا', callback_data: `tsr:${t.id}` }, { text: '💬 اسأل خدمة العملاء', callback_data: `tkq:${t.id}:${t.created_by}` }], ...docs.map((d, i) => [{ text: `${i === 0 && t.lecture_id ? '⭐ ' : ''}${d.name}`, callback_data: `td:${t.id}:${d.id}` }])] } });
  if (cm0 && cm0.message_id && !o.to) run('UPDATE tickets SET coord_msg_id=? WHERE id=?', cm0.message_id, t.id);
  if (t.att_file_id || t.att_path) await sendAtt(c.tg_id, t, `السؤال #${t.id}`);
  await require('./threads').touchTicket(t.id).catch(e => console.error('kb', e));
}
async function notifyCoordDirect(t) {
  const c = one('SELECT u.tg_id FROM batches b JOIN users u ON u.id=b.coordinator_id WHERE b.id=?', t.batch_id), d = one('SELECT name FROM users WHERE id=?', t.doctor_id) || {};
  if (c && c.tg_id) await sendParts(c.tg_id, t, null, false);
  if (c && c.tg_id) await send(c.tg_id, `سؤال اتبعت مباشرة لـ ${d.name} #${t.id}\n${tkHead(t)}\n\n${t.body}\n\nانت بتتابع بس: الرد هيروح لخدمة العملاء على طول، ولو الدكتور اتأخر هيجيلك تنبيه. تقدر تكلمه من /msg.`);
}
async function notifyCoordReply(t) {
  const c = one('SELECT u.tg_id FROM batches b JOIN users u ON u.id=b.coordinator_id WHERE b.id=?', t.batch_id);
  if (!c || !c.tg_id) return;
  const d = one('SELECT name FROM users WHERE id=?', t.doctor_id) || {};
  const kb = { reply_markup: { inline_keyboard: [[{ text: 'رجّعه لخدمة العملاء', callback_data: `tr:${t.id}` }]] } };
  if (t.reply_path && !t.reply_file_id && require('node:fs').existsSync(t.reply_path)) { // doctor replied from the dashboard with a file
    const mime = t.reply_mime || '', [method, field] = /ogg|opus/.test(mime) && !/webm/.test(mime) ? ['sendVoice', 'voice'] : /mpeg|mp4a|m4a|aac/.test(mime) ? ['sendAudio', 'audio'] : mime.startsWith('image/') ? ['sendPhoto', 'photo'] : ['sendDocument', 'document'];
    const r = await sendFile(method, field, c.tg_id, require('node:fs').readFileSync(t.reply_path), t.reply_name || 'reply', `رد الدكتور على #${t.id}`, mime);
    const f = r && (r.voice || r.audio || r.document || (r.photo && r.photo.at(-1)));
    if (f) { run('UPDATE tickets SET reply_file_id=?, reply_kind=? WHERE id=?', f.file_id, field, t.id); t = { ...t, reply_file_id: f.file_id, reply_kind: field, _sentFile: true }; }
  }
  await send(c.tg_id, `${d.name || 'الدكتور'} رد على السؤال #${t.id}\n${tkHead(t)}\n\nالسؤال: ${t.body}\n\nالرد: ${t.reply}${t.reply_file_id ? '\n(الرد الصوتي/الملف تحت الرسالة دي)' : ''}\n\nمعاك ${setting('coord_reply_minutes')} دقيقة ترجّعه.`, t.reply_file_id ? {} : kb);
  if (t.reply_file_id && !t._sentFile) await sendByKind(c.tg_id, t.reply_kind, t.reply_file_id, `رد الدكتور على #${t.id}`, kb);
}
async function ensureReplyFile(t, chat) { // a dashboard reply file → upload once to get a telegram file id
  if (t.reply_file_id || !t.reply_path || !require('node:fs').existsSync(t.reply_path)) return t;
  const mime = t.reply_mime || '', [method, field] = /ogg|opus/.test(mime) && !/webm/.test(mime) ? ['sendVoice', 'voice'] : /mpeg|mp4a|m4a|aac/.test(mime) ? ['sendAudio', 'audio'] : mime.startsWith('image/') ? ['sendPhoto', 'photo'] : ['sendDocument', 'document'];
  const r = await sendFile(method, field, chat, require('node:fs').readFileSync(t.reply_path), t.reply_name || 'reply', `رد على السؤال #${t.id}`, mime);
  const f = r && (r.voice || r.audio || r.document || (r.photo && r.photo.at(-1)));
  if (f) { run('UPDATE tickets SET reply_file_id=?, reply_kind=? WHERE id=?', f.file_id, field, t.id); return { ...t, reply_file_id: f.file_id, reply_kind: field, _sentTo: String(chat) }; }
  return t;
}
// doctor (or coordinator on his behalf) replied → straight to customer service; the coordinator just follows
// v2.46.24 every reply on a question is «✅ نهائي» (the question is answered) or «➕ فرعي» (the question stays open: what's ready goes to customer service now, more is coming).
//  A sub reply that turns out to be the last one: «✅ خلّيه النهائي». For the doctor (bot + dashboard) and for the follower / the supervisor answering himself
let rpReady = 0;
function rpEnsure() { const a = require('./db').aid(); if (rpReady === a) return; rpReady = a; run('CREATE TABLE IF NOT EXISTS reply_pending(id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL, by INTEGER NOT NULL, mode TEXT, body TEXT, file_id TEXT, file_kind TEXT, at INTEGER NOT NULL)'); }
const RP_LABEL = { voice: '[رد صوتي]', audio: '[رد صوتي]', video_note: '[رد فيديو]', photo: '[رد صورة]', video: '[رد فيديو]', document: '[رد ملف]' };
async function askReplyKind(chat, user, t, part, mode) {
  rpEnsure(); const id = Number(run('INSERT INTO reply_pending(ticket_id,by,mode,body,file_id,file_kind,at) VALUES(?,?,?,?,?,?,?)', t.id, user.id, mode, part.body || null, part.file_id || null, part.file_kind || null, Date.now()).lastInsertRowid);
  return send(chat, `📩 ردك على ${t.kind === 'problem' ? 'المشكلة' : 'السؤال'} #${t.id} جاهز.\nده الرد النهائي، ولا لسه هتكمل؟`, kb([[{ text: '✅ رد نهائي (خلصت)', callback_data: `drf:f:${id}` }], [{ text: '➕ رد فرعي (لسه هكمل)', callback_data: `drf:s:${id}` }]]));
}
async function finalReply(t, user, part, mode) {
  const n = Date.now(), body = part.body || RP_LABEL[part.file_kind] || '[رد]';
  if (mode === 'staff') { run('UPDATE tickets SET reply=?, reply_at=?, reply_file_id=?, reply_kind=?, replied_by=?, returned_at=?, returned_by=? WHERE id=? AND reply_at IS NULL', body, n, part.file_id || null, part.file_kind || null, user.id, n, user.id, t.id); audit(user.id, 'ticket_self_reply', { id: t.id }); await notifyCsReturn(one('SELECT * FROM tickets WHERE id=?', t.id)); return; }
  run('UPDATE tickets SET reply=?, reply_at=?, reply_file_id=?, reply_kind=? WHERE id=? AND reply_at IS NULL', body, n, part.file_id || null, part.file_kind || null, t.id);
  await afterDoctorReply(one('SELECT * FROM tickets WHERE id=?', t.id));
}
async function subReply(t, user, part) {
  rpEnsure(); const pid = Number(run('INSERT INTO ticket_parts(ticket_id,body,file_id,file_kind,path,mime,name,by,created_at,sub) VALUES(?,?,?,?,?,?,?,?,?,1)', t.id, part.body || null, part.file_id || null, part.file_kind || null, part.path || null, part.mime || null, part.name || null, user.id, Date.now()).lastInsertRowid);
  audit(user.id, 'ticket_sub_reply', { id: t.id, part: pid });
  const what = t.kind === 'problem' ? 'المشكلة' : 'السؤال', head = `💬 رد فرعي على ${what} #${t.id} من ${user.role === 'doctor' ? dr0(user.name) : user.name} (لسه هيكمل، استنى الرد النهائي)\n${(() => { try { return tkHead(t); } catch { return ''; } })()}${part.body ? `\n\n${String(part.body).slice(0, 3000)}` : ''}`;
  const to = [...all("SELECT tg_id FROM users WHERE role='cs' AND active=1 AND tg_id IS NOT NULL"), one('SELECT u.tg_id FROM batches b JOIN users u ON u.id=b.coordinator_id WHERE b.id=? AND u.active=1', t.batch_id)].filter(x => x && x.tg_id && String(x.tg_id) !== String(user.tg_id)).filter((x, i, a) => a.findIndex(y => String(y.tg_id) === String(x.tg_id)) === i);
  for (const x of to) { await send(x.tg_id, head).catch(() => null); if (part.file_id) await sendByKind(x.tg_id, part.file_kind || 'document', part.file_id, `رد فرعي على #${t.id}`).catch(() => null); else if (part.path && require('node:fs').existsSync(part.path)) await sendFile('sendDocument', 'document', x.tg_id, require('node:fs').readFileSync(part.path), part.name || 'file', `رد فرعي على #${t.id}`, part.mime).catch(() => null); }
  return pid;
}
const dr0 = nm => (/^\s*(د\.|د |dr\.?\s)/i.test(String(nm || '')) ? String(nm) : `د. ${nm}`);
// v2.46.24 a public channel post: the follower decides on his own batches only
function pubMine(u, data) { if (u.role !== 'coordinator') return true; try { require('./pubchan').ensure(); const p = one('SELECT batch_id FROM pub_posts WHERE id=?', Number(String(data).split(':')[2])); return !!p && (L.batchIds(u) || []).includes(p.batch_id); } catch { return false; } }
async function onReplyKind(q, from, chat) {
  rpEnsure(); const user = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!user) return ans(q); const [, k, id] = q.data.split(':');
  if (k === 'm') { const pt = one('SELECT * FROM ticket_parts WHERE id=? AND sub=1 AND by=?', Number(id), user.id), t = pt && one('SELECT * FROM tickets WHERE id=?', pt.ticket_id); if (!t) return ans(q, 'مش موجود'); if (t.reply_at) { await ans(q, 'اترد عليه خلاص'); return module.exports.editKeyboard(q, []).catch(() => null); }
    await finalReply(t, user, pt, user.role === 'doctor' ? 'doctor' : 'staff'); await ans(q, '✓'); await module.exports.editKeyboard(q, []).catch(() => null); const txt = `✅ اتسجل إنه الرد النهائي على #${t.id} وراح لخدمة العملاء.`; try { const r = await TH().refresh(user, { text: txt }); if (r) return r; } catch { /* the plain message */ } return send(chat, txt); }
  const p = one('SELECT * FROM reply_pending WHERE id=? AND by=?', Number(id), user.id), t = p && one('SELECT * FROM tickets WHERE id=?', p.ticket_id); if (!p || !t) return ans(q, 'الرد ده انتهى، ابعته تاني');
  run('DELETE FROM reply_pending WHERE id=?', p.id); await module.exports.editKeyboard(q, []).catch(() => null);
  if (t.reply_at || t.closed_at) { await ans(q); return send(chat, `${t.kind === 'problem' ? 'المشكلة' : 'السؤال'} #${t.id} اترد عليه خلاص.`); }
  const part = { body: p.body, file_id: p.file_id, file_kind: p.file_kind };
  if (k === 'f') { await finalReply(t, user, part, p.mode); await ans(q, '✓'); const txt = p.mode === 'staff' ? `✅ ردك على #${t.id} راح لخدمة العملاء.` : `✅ ردك النهائي على #${t.id} اتسجل وراح لخدمة العملاء.`; try { const r = await TH().refresh(user, { text: txt }); if (r) return r; } catch { /* the plain message */ } return send(chat, txt); }
  const pid = await subReply(t, user, part); await ans(q, '✓');
  return send(chat, `➕ اتبعت كرد فرعي على #${t.id} ✓ والسؤال لسه مفتوح.\nلما تخلص ابعت الرد النهائي (Reply على رسالة السؤال)، ولو ده كان آخر رد دوس:`, kb([[{ text: '✅ خلّيه هو الرد النهائي', callback_data: `drf:m:${pid}` }]]));
}
async function afterDoctorReply(t) {
  if (!t.returned_at) { run('UPDATE tickets SET returned_at=? WHERE id=? AND returned_at IS NULL', t.reply_at || Date.now(), t.id); t = one('SELECT * FROM tickets WHERE id=?', t.id); }
  await notifyCsReturn(t);
  const c = one('SELECT u.tg_id FROM batches b JOIN users u ON u.id=b.coordinator_id WHERE b.id=?', t.batch_id), d = one('SELECT name FROM users WHERE id=?', t.doctor_id) || {};
  if (c && c.tg_id) await send(c.tg_id, `✓ ${d.name || 'الدكتور'} رد على ${t.kind === 'problem' ? 'المشكلة' : 'السؤال'} #${t.id}، والرد راح لخدمة العملاء.\n${tkHead(t)}\n\nالرد: ${t.reply || ''}`);
}
async function notifyCsReturn(t) {
  const full = { reply_markup: { inline_keyboard: [[{ text: '✅ اتبعت للطالب', callback_data: `tc:${t.id}` }], [{ text: t.kind === 'problem' ? '↩️ لسه موجودة' : '↩️ الطالب لسه مش فاهم', callback_data: `tn:${t.id}` }], ...(t.reply && String(t.reply).length <= 256 ? [[{ text: '📋 انسخ الإجابة', copy_text: { text: String(t.reply) } }]] : []) /* v2.46.8 the answer only */] } };
  const basic = { reply_markup: { inline_keyboard: full.reply_markup.inline_keyboard.slice(0, 2) } };
  let okAny = false, err = null;
  for (const c of all("SELECT tg_id FROM users WHERE role='cs' AND active=1 AND tg_id IS NOT NULL")) {
    try { t = await ensureReplyFile(t, c.tg_id); } catch (e) { console.error('reply file', e.message); }
    const txt = `✅ الرد على ${t.kind === 'problem' ? 'المشكلة' : 'السؤال'} #${t.id} — جاهز للطالب\n${(() => { try { return tkHead(t); } catch (e) { console.error('tkHead', e.message); return ''; } })()}\n\n📋 ابعت ده للطالب:\n❓ ${t.kind === 'problem' ? 'المشكلة' : 'السؤال'}: ${t.body || ''}\n✅ ${t.kind === 'problem' ? 'الحل' : 'الإجابة'}: ${t.reply || ''}${t.reply_file_id ? '\n(الرد الصوتي/الملف تحت الرسالة دي، اعمله Forward للطالب)' : ''}`;
    // if Telegram refuses the message for any reason, try again simpler so the answer is never lost (v2.15.1)
    lastTgError = null; let m = await send(c.tg_id, txt, full);
    if (!m) { err = lastTgError; m = await send(c.tg_id, txt, basic); }
    if (!m) m = await send(c.tg_id, `✅ الرد على #${t.id} جاهز للطالب.\nالرد: ${String(t.reply || '').slice(0, 3000)}`, basic);
    if (m) okAny = true; else err = lastTgError || err;
    if (m && t.reply && String(t.reply).length > 256) await send(c.tg_id, String(t.reply), basic); // with the same buttons (it's the last message) // v2.46.8 a long answer: alone in its own message, to copy it whole (the copy button holds 256 letters)
    if (t.reply_file_id && t._sentTo !== String(c.tg_id)) await sendByKind(c.tg_id, t.reply_kind, t.reply_file_id, `رد على السؤال #${t.id}`, basic);
  }
  run('UPDATE tickets SET cs_notified_at=?, cs_notify_err=? WHERE id=?', okAny ? Date.now() : null, okAny ? null : (err || 'مفيش خدمة عملاء رابطة التليجرام'), t.id);
  if (!okAny) console.error('cs notify failed', t.id, err);
  await require('./threads').touchTicket(t.id).catch(e => console.error('kb', e));
  return okAny;
}
async function notifyPenalty(p, how) {
  const u = one('SELECT tg_id FROM users WHERE id=?', p.user_id);
  if (u && u.tg_id && p.auto_key) return send(u.tg_id, `${how === 'raise' ? '⬆️ الخصم زاد' : '⚠️ خصم تلقائي'}\n${p.reason}\nالخصم: ${money(p.amount)}${p.pct ? ` (${p.pct}%)` : ''}\n\nلو عندك عذر تقدر تعترض من صفحتك في اللوحة.`);
  if (u && u.tg_id) await send(u.tg_id, `قرار إداري\nالنوع: ${p.kind}${p.amount ? `\nالخصم: ${money(p.amount)}` : ''}\nالسبب: ${p.reason}\n\nتقدر تعترض من صفحتك في اللوحة.`);
}
async function remind(l, overdue) {
  const d = one('SELECT tg_id FROM users WHERE id=?', l.doctor_id);
  if (!d || !d.tg_id) return;
  const miss = [!l.video_at && 'الفيديو', !l.q_at && L.fileLbl()].filter(Boolean).join(' و');
  await send(d.tg_id, overdue ? `تنبيه: مهلة المحاضرة #${l.id} خلصت، والتأخير بيتسجل.\n${l.name}\nناقص: ${miss}` : `تذكير: باقي ${L.fmtDur(l.sent_at + L.deadline() - Date.now())} على تسليم المحاضرة #${l.id}\n${l.name}\nناقص: ${miss}`);
}
async function lateAlert(l, day = 1) {
  const b = one('SELECT b.code, c.name cn, c.tg_id ct, s.name sn, s.tg_id st FROM batches b LEFT JOIN users c ON c.id=b.coordinator_id LEFT JOIN users s ON s.id=b.supervisor_id WHERE b.id=?', l.batch_id) || {};
  const d = one('SELECT name FROM users WHERE id=?', l.doctor_id) || {};
  const miss = [!l.video_at && 'الفيديو', !l.q_at && L.fileLbl()].filter(Boolean).join(' و');
  const txt = `${day > 1 ? `⚠️ لسه متأخرة (اليوم ${day} من التأخير): ` : '⚠️ تأخير: '}${d.name || 'الدكتور'} اتأخر عن محاضرة ${l.name} – دفعة ${b.code || ''}\nمتأخرة من ${L.fmtDur(Date.now() - l.sent_at - L.deadline())} · ناقص: ${miss}\nاتبعتت: ${fmt(l.sent_at)} · الديدلاين: ${fmt(l.sent_at + L.deadline())}\nالمسؤول: ${b.cn || '—'} · المشرف: ${b.sn || '—'}`;
  const sent = new Set();
  const to = async chat => { if (!chat || sent.has(String(chat))) return; sent.add(String(chat)); await send(chat, txt); };
  await remind(l, true); // the doctor gets his own message (no batch/university info)
  await to(b.ct); await to(b.st);
  if (adminChat()) await to(adminChat());
  for (const a of all("SELECT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL")) await to(a.tg_id);
  return txt;
}
const adminChat = () => process.env.ADMIN_CHAT_ID;
async function sendAdmin(text) { const sent = new Set(); if (adminChat()) { sent.add(String(adminChat())); await send(adminChat(), text); } for (const a of all("SELECT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL")) if (!sent.has(String(a.tg_id))) { sent.add(String(a.tg_id)); await send(a.tg_id, text); } }

function openLectures(docId, field) {
  return L.queueSort(all(`SELECT * FROM lectures WHERE doctor_id=? AND ${field} IS NULL`, docId)).slice(0, 20);
}
function pickKeyboard(docId, kind, pendingId) {
  const field = kind === 'video' ? 'video_at' : 'q_at';
  const ls = openLectures(docId, field);
  return { ls, kb: { inline_keyboard: ls.map(l => [{ text: `#${l.id} ${l.name} · ${L.typeLabel(l)}${L.isLate(null, l.sent_at, l.excused || l.deferred) ? ' · متأخر' : ''}`.slice(0, 60), callback_data: `p:${pendingId}:${l.id}` }]) } };
}

const queues = new Map(); // one update at a time per chat (forwarded batches arrive together)
const tgCache = new Map();
const hasTg = (aid, tg) => !!D.open(aid).prepare('SELECT 1 FROM users WHERE tg_id=? AND active=1 AND owner_id IS NULL').get(tg);
// which academy does this telegram account belong to? (owners: the one they picked in the bot)
function academyForTg(tg, text) {
  const list = shared(), first = (list[0] || D.academies()[0] || { id: 1 }).id, live = id => list.some(a => a.id === id);
  const o = D.core.prepare('SELECT * FROM owners WHERE tg_id=? AND active=1').get(tg);
  if (o) return { aid: live(o.bot_aid) ? o.bot_aid : first, owner: o.id };
  if (/^VM-[A-Z0-9]{5}$/i.test(text || '')) for (const a of D.academies()) { const t = D.open(a.id).prepare('SELECT owner_id FROM users WHERE link_code=?').get(text.toUpperCase()); if (t) return a.bot_token ? { aid: a.id, redirect: a.bot_username } : { aid: a.id }; }
  const c = tgCache.get(tg); if (c && live(c) && hasTg(c, tg)) return { aid: c };
  for (const a of list) if (hasTg(a.id, tg)) { tgCache.set(tg, a.id); return { aid: a.id }; }
  return { aid: first };
}
async function switchAcademy(q, ownerId, aid) {
  const a = D.academy(aid); await call('answerCallbackQuery', { callback_query_id: q.id });
  if (!a || !a.active) return send(q.message.chat.id, 'الأكاديمية دي مش شغالة.');
  D.core.prepare('UPDATE owners SET bot_aid=? WHERE id=?').run(a.id, ownerId);
  return D.withAcademy(a.id, () => { const u = D.ensureOwner(ownerId); return showMenu(q.message.chat.id, u, `🏫 دلوقتي على: ${a.name}\nاختار:`); });
}
function inAcademy(u) {
  const from = u.message ? u.message.from : u.callback_query ? u.callback_query.from : null; if (!from) return null;
  const r = academyForTg(String(from.id), u.message && u.message.text ? u.message.text.trim() : '');
  if (r.redirect) return call('sendMessage', { chat_id: from.id, text: `الكود ده لبوت الأكاديمية بتاعتك: @${r.redirect}\nافتحه ودوس Start وابعت الكود هناك.` });
  const q = u.callback_query; if (r.owner && q && /^acad:\d+$/.test(q.data || '')) return switchAcademy(q, r.owner, Number(q.data.slice(5)));
  return D.withAcademy(r.aid, () => { if (r.owner) D.ensureOwner(r.owner); return handleUpdate(u); });
}
// updates that came through an academy's own bot: the academy is known from the bot
function handleAcademyUpdate(aid, u) {
  const m = u.message || (u.callback_query && u.callback_query.message), key = `a${aid}:` + String(m && m.chat ? m.chat.id : u.callback_query ? u.callback_query.from.id : 0);
  const p = (queues.get(key) || Promise.resolve()).then(() => D.withAcademy(aid, () => handleUpdate(u))).catch(e => console.error('update', e));
  queues.set(key, p); p.finally(() => { if (queues.get(key) === p) queues.delete(key); });
  return p;
}
function handleUpdateQueued(u) {
  const m = u.message || (u.callback_query && u.callback_query.message), key = String(m && m.chat ? m.chat.id : u.callback_query ? u.callback_query.from.id : 0);
  const p = (queues.get(key) || Promise.resolve()).then(() => inAcademy(u)).catch(e => console.error('update', e));
  queues.set(key, p); p.finally(() => { if (queues.get(key) === p) queues.delete(key); }); return p;
}
async function handleUpdate(u) {
  if (u.callback_query) return onCallback(u.callback_query);
  const m = u.message; if (!m || !m.chat) return;
  if (typeof m.text === 'string') m.text = L.toEn(m.text); if (typeof m.caption === 'string') m.caption = L.toEn(m.caption);
  const chat = m.chat.id, from = String(m.from && m.from.id);
  const user = one('SELECT * FROM users WHERE tg_id=? AND active=1', from);
  const text = (m.text || '').trim();
  const code = /^VM-[A-Z0-9]{5}$/i.exec(text);
  if (code) {
    const target = one('SELECT * FROM users WHERE link_code=?', text.toUpperCase());
    if (!target) return send(chat, 'الكود ده مش صحيح. اتأكد منه وابعته تاني.');
    if (!(D.academy(D.aid()) || {}).bot_token) for (const a of D.academies(true).filter(x => !x.bot_token)) D.open(a.id).prepare('UPDATE users SET tg_id=NULL WHERE tg_id=? AND owner_id IS NULL').run(from); // same bot → one account per telegram
    run('UPDATE users SET tg_id=NULL WHERE tg_id=?', from);
    run('UPDATE users SET tg_id=? WHERE id=?', from, target.id); tgCache.set(from, D.aid());
    if (target.owner_id) D.syncOwner(target.owner_id, { tg_id: from });
    audit(target.id, 'tg_link', { tg: from });
    return send(chat, `أهلاً ${target.name}، حسابك اتربط بالبوت بنجاح ✓${target.role === 'doctor' ? `\nهتوصلك المحاضرات هنا، وتقدر تبعت الفيديو و${L.fileLbl()} في أي وقت.\n/tasks لعرض مهامك` : ''}`);
  }
  if (!user) return send(chat, `أهلاً بيك في بوت ${setting('brand')}.\nابعت كود الربط اللي وصلك من الإدارة (بيبدأ بـ VM-).`);
  if (text === '/start') return TH().refresh(user, { text: `أهلاً ${user.name} 👋\nالحاجات المفتوحة عندك هتلاقيها زراير تحت. دوس على أي واحدة عشان تكمّل فيها، أو «➕ جديد».\nاكتب /menu عشان تشوف كل اللي تقدر تعمله.` });
  // v2.50 «هعدل الملف بنفسي»: his edited copy sent as a reply to the bot's «مستني نسختك المعدّلة» → kept on the file, then «ابعت الملف ده للدكتور»
  if (m.reply_to_message && m.document && ['admin', 'supervisor', 'coordinator'].includes(user.role)) { let ea = null; try { ea = one('SELECT fid FROM ed_ask WHERE chat=? AND msg_id=?', String(chat), m.reply_to_message.message_id); } catch { /* none yet */ }
    if (ea) return require('./autocoord').editFromBot(user, ea.fid, m, chat); }
  // buttons under the chat: open threads, new, menu (the bot never guesses where a message belongs)
  if (text && !m.reply_to_message) {
    const tkey = TH().keyFromText(from, text);
    if (tkey) return openThread(chat, user, from, tkey);
    if (text === TH().NEW) return newThing(chat, user, from);
    if (text === TH().MENU) return showMenu(chat, user);
    if (text === TH().MORE) return allOpen(chat, user);
    if (text === TH().SEARCH) { setFlow(from, 'tsr', 'code', {}); return send(chat, '🔎 اكتب كود السؤال أو المشكلة (الرقم بس، مثلاً 245):'); } // v2.46.16
    { const f = flowNow(from); if (f && f.kind === 'tsr' && !/^\/|^(إلغاء|الغاء|رجوع)$/.test(text.trim())) { const c = codeOf(text); if (!c) return send(chat, 'اكتب رقم الكود بس (مثلاً 245)، أو دوس «✖️ إلغاء».');
      endFlow(from); const r = ticketCard(user, c); return r ? send(chat, r.text, r.kb) : send(chat, `مفيش سؤال أو مشكلة بالكود #${c} في شغلك.`); } }
    { const tc = codeOf(text), fl0 = tc && one('SELECT kind FROM bot_flows WHERE tg_id=? AND at>?', from, Date.now() - 20 * 60e3); if (tc && (!fl0 || fl0.kind === 'th')) { const r = ticketCard(user, tc); if (r) return send(chat, r.text, r.kb); } } // v2.46.2 «#200» / «200» / «سؤال 200» → that question or problem from the start
    if (/^(🔴 |✅ )?(#\d+|💬 )/.test(text) && !one("SELECT 1 FROM bot_flows WHERE tg_id=? AND kind IN ('chat','th','tkq','addto')", from)) return TH().refresh(user, { text: 'الحاجة دي اتقفلت أو اتغيرت. دي الحاجات المفتوحة عندك دلوقتي 👇' });
  }
  // problem with a transfer (after pressing "فيه مشكلة")
  const rTo = m.reply_to_message && m.reply_to_message.message_id;
  const trp = (rTo && one('SELECT * FROM transfer_msgs WHERE user_id=? AND problem_msg_id=?', user.id, rTo)) || (!rTo && text && !text.startsWith('/') && one('SELECT * FROM transfer_msgs WHERE user_id=? AND problem_wait>? AND problem IS NULL ORDER BY id DESC', user.id, Date.now() - 30 * 60e3));
  if (trp && text) return recordTransferProblem(trp, user, text, chat);
  const mc = msgContent(m);
  // coordinator answering a question himself
  if (rTo) { let tq = one('SELECT * FROM tickets WHERE (cr_msg_id=? OR (coord_msg_id=? AND kind=\'question\')) AND reply_at IS NULL', rTo, rTo);
    if (tq && !(user.role === 'admin' || one('SELECT 1 FROM batches WHERE id=? AND (coordinator_id=? OR supervisor_id=?)', tq.batch_id, user.id, user.id))) tq = null;
    if (tq && (text || mc)) return askReplyKind(chat, user, tq, { body: text || m.caption || null, file_id: mc ? mc[1] : null, file_kind: mc ? mc[0] : null }, 'staff'); } // v2.46.24 final or sub
  // reply to a chat message → back to the sender
  if (rTo) { const cmsg = one('SELECT * FROM messages WHERE tg_msg_id=? AND to_id=?', rTo, user.id);
    if (cmsg && (text || mc)) { const to = one('SELECT * FROM users WHERE id=? AND active=1', cmsg.from_id); if (to) { await require('./actions').sendChat(user, to, { body: text || m.caption || '', file: mc ? { file_id: mc[1], kind: mc[0] } : null }); return send(chat, `اتبعتت لـ ${to.name} ✓`); } } }
  if (text === '/menu' || text === 'menu' || text === 'القائمة') return showMenu(chat, user);
  if (user.owner_id && /^\/(ask|اسأل)\b/.test(text)) {
    const qn = text.replace(/^\/\S+\s*/, ''); if (!qn) return send(chat, 'اكتب سؤالك بعد /ask\nمثال: /ask مين أكتر دكتور اتأخر الشهر ده؟');
    if (!require('./claude').enabled()) return send(chat, 'الأسئلة دي محتاجة مفتاح الـ AI على السيرفر.');
    await send(chat, '🤔 ثانية بشوف البيانات…'); const a = await require('./overseer').ask(qn); return send(chat, a || 'معرفتش أجاوب دلوقتي، جرّب تاني كمان شوية.');
  }
  { const mo = /^(?:\/reopen|افتح(?:ه)?(?: تاني)?)\s*#?(\d+)$/.exec(text || ''); if (mo) {
    const t = one('SELECT * FROM tickets WHERE id=?', Number(mo[1])); if (!t) return send(chat, 'مفيش سؤال أو مشكلة بالكود ده');
    const ok = ['admin', 'cs'].includes(user.role) || (user.role === 'coordinator' && !t.to_sup && one('SELECT 1 FROM batches WHERE id=? AND coordinator_id=?', t.batch_id, user.id)) || (user.role === 'supervisor' && one('SELECT 1 FROM batches WHERE id=? AND supervisor_id=?', t.batch_id, user.id));
    if (!ok) return send(chat, 'مش مسموح'); return send(chat, (await reopenOpen(t, user)).msg); } }
  if (text === '/now' || text === 'شغلي') {
    const rd = ['cs', 'admin'].includes(user.role) ? all('SELECT id FROM tickets WHERE returned_at IS NOT NULL AND delivered_at IS NULL AND closed_at IS NULL ORDER BY returned_at LIMIT 8') : [];
    return send(chat, require('./digest').textFor(user) || '✨ مفيش حاجة مستنياك دلوقتي. كله تمام!', rd.length ? kb(pairs(rd.map(t => ({ text: `📨 افتح رد #${t.id}`, callback_data: `tho:t${t.id}` })))) : {});
  }
  if (user.owner_id && text === '/report') { await send(chat, '🧭 بجهّز التقرير…'); const r = await require('./overseer').report('now', { deliver: false }); const o = require('./overseer'); return o.deliverNow(r); }
  if (text === '/msg') return chatPicker(chat, user);
  if (text === '/new' && ['admin', 'coordinator', 'supervisor'].includes(user.role)) return newFlowStart(chat, user, from);
  if (/^(\/cancel|\/stop|✖️ ?إلغاء|إلغاء|الغاء|الغي|إلغي|cancel)$/i.test(text || '')) return flowCancel(chat, from); // v2.46.11
  if (/^(\/back|⬅️ ?رجوع|رجوع|ارجع)$/i.test(text || '') && flowNow(from)) return flowBack(chat, from);
  const fl = one('SELECT * FROM bot_flows WHERE tg_id=? AND at>?', from, Date.now() - 20 * 60e3);
  if (fl && !text.startsWith('/')) { const r = await onFlowInput(fl, m, user, chat, from, text, mc); if (r !== false) return r; }
  if (user.role === 'cs' || (user.role === 'admin' && !text.startsWith('/'))) {
    const c0 = msgContent(m), body0 = (text || m.caption || '').trim();
    // Reply on "السؤال اتسجل #.." → add to that question
    // v2.46.8 Reply on a question's message → what to do with it: ✏️ edit it with this message · ➕ add this to it · ✅ close it · 🗑 delete it
    if (rTo && (c0 || body0)) { let tk = one('SELECT * FROM tickets WHERE cs_msg_id=? ORDER BY id DESC', rTo); if (!tk) { const mm = /#(\d+)/.exec((m.reply_to_message && (m.reply_to_message.text || m.reply_to_message.caption)) || ''); if (mm) tk = one("SELECT * FROM tickets WHERE id=? AND created_by IN (SELECT id FROM users WHERE role IN ('cs','admin'))", Number(mm[1])); }
      if (tk) { setFlow(from, 'qe', 'pick', { t: tk.id, body: body0 || null, file_id: c0 ? c0[1] : null, file_kind: c0 ? c0[0] : null });
        const open_ = !tk.closed_at, noReply = !tk.reply_at;
        return send(chat, `عايز تعمل إيه في ${tk.kind === 'problem' ? 'المشكلة' : 'السؤال'} #${tk.id}؟${tk.reply_at ? '\n(اترد عليه خلاص، فمش بيتعدل ولا بيتضاف عليه. لو ده سؤال جديد ابعته من غير Reply.)' : ''}`, kb([...(open_ && noReply ? [[{ text: '✏️ عدّل السؤال بالرسالة دي', callback_data: `qe:e:${tk.id}` }], [{ text: '➕ ضيفها للسؤال (استكمال)', callback_data: `qe:a:${tk.id}` }]] : []), ...(open_ ? [[{ text: '✅ اقفله', callback_data: `qe:c:${tk.id}` }]] : []), ...(noReply ? [[{ text: '🗑 امسحه خالص', callback_data: `qe:d:${tk.id}` }]] : []), [{ text: '↩️ ولا حاجة', callback_data: `qe:x:${tk.id}` }]])); } }
    // everything is explicit: the bot never guesses where a message belongs
    if (!c0 && !body0) return send(chat, 'ابعت رسالة الطالب هنا (نص أو ريكورد أو صورة أو ملف).');
    const part = { body: body0 || null, file_id: c0 ? c0[1] : null, file_kind: c0 ? c0[0] : null };
    for (const old of all('SELECT * FROM bot_drafts WHERE tg_id=? AND created_at<?', from, Date.now() - 12 * L.H)) run('DELETE FROM bot_drafts WHERE id=?', old.id);
    const cur = one('SELECT * FROM bot_drafts WHERE tg_id=? ORDER BY id DESC', from);
    if (cur && (cur.stage === 'collect' || cur.stage === 'inbox' || cur.stage === 'msgpick')) {
      const n = draftAdd(cur, part);
      if (cur.stage === 'collect') return send(chat, `📝 اتضافت للسؤال الجديد (${n} ${n === 1 ? 'رسالة' : 'رسايل'}).\nلو فيه رسايل تانية للطالب ابعتها، ولما تخلص دوس «✅ خلصت».`, collectKb(cur.id));
      run("UPDATE bot_drafts SET stage='inbox' WHERE id=?", cur.id); return askWhat(chat, cur.id, n);
    }
    if (cur) {
      if (cur.await_student && text && !c0 && text.length <= 120) { run('UPDATE bot_drafts SET student=?, await_student=0 WHERE id=?', text, cur.id); return askPriority(null, chat, cur.id); }
      run('UPDATE bot_drafts SET hold=? WHERE id=?', JSON.stringify(part), cur.id);
      return send(chat, `⏳ إنت في نص تسجيل سؤال (${draftCount(cur)} ${draftCount(cur) === 1 ? 'رسالة' : 'رسايل'}) ولسه مخلصتهوش.\nالرسالة اللي لسه باعتها أعمل فيها إيه؟`, kb([[{ text: '➕ ضيفها على السؤال ده', callback_data: `cq:hold:${cur.id}` }], [{ text: '↩️ سيبها، هبعتها بعدين', callback_data: `cq:drop:${cur.id}` }], [{ text: '❌ إلغاء السؤال ده خالص', callback_data: `cq:x:${cur.id}` }]]));
    }
    const r = run("INSERT INTO bot_drafts(tg_id,body,file_id,file_kind,stage,created_at) VALUES(?,?,?,?,'inbox',?)", from, part.body, part.file_id, part.file_kind, Date.now());
    return askWhat(chat, Number(r.lastInsertRowid), 1);
  }
  if (user.role !== 'doctor') return showMenu(chat, user, `أهلاً ${user.name} 👋 ده اللي تقدر تعمله من البوت:`);
  if (text === '/tasks') return send(chat, tasksText(user));
  if (text === '/file' || /^ابعت(لي)? ?ملف المحاضر/.test(text || '')) {
    const ls = all('SELECT id, name FROM lectures WHERE doctor_id=? AND (lec_file IS NOT NULL OR lec_path IS NOT NULL) ORDER BY sent_at DESC LIMIT 10', user.id);
    if (!ls.length) return send(chat, 'مفيش محاضرات معاها ملف دلوقتي.');
    return send(chat, 'عايز ملف أنهي محاضرة؟', kb(ls.map(l => [{ text: `📎 #${l.id} ${l.name}`.slice(0, 60), callback_data: `lf:${l.id}` }])));
  }
  // reply to a student question
  const replyTo = m.reply_to_message && m.reply_to_message.message_id;
  let ticket = replyTo ? one('SELECT * FROM tickets WHERE (tg_msg_id=? OR att_msg_id=? OR id IN (SELECT ticket_id FROM ticket_parts WHERE tg_msg_id=?)) AND doctor_id=? AND reply_at IS NULL', replyTo, replyTo, replyTo, user.id) : null;
  const rf = m.voice ? ['voice', m.voice.file_id] : m.audio ? ['audio', m.audio.file_id] : m.video_note ? ['video_note', m.video_note.file_id] : m.photo ? ['photo', m.photo.at(-1).file_id] : (ticket && m.video) ? ['video', m.video.file_id] : (ticket && m.document) ? ['document', m.document.file_id] : null;
  if (!ticket && (text || (rf && !m.video && !m.document)) && !m.video && !m.document) {
    const waiting = all('SELECT * FROM tickets WHERE doctor_id=? AND sent_doctor_at IS NOT NULL AND reply_at IS NULL', user.id);
    if (waiting.length === 1) ticket = waiting[0];
    else if (waiting.length > 1) return send(chat, 'عندك أكتر من سؤال مستني رد. اعمل Reply على رسالة السؤال نفسها واكتب ردك.');
  }
  if (ticket && (text || rf)) return askReplyKind(chat, user, ticket, { body: text || m.caption || (rf ? RP_LABEL[rf[0]] : null), file_id: rf ? rf[1] : null, file_kind: rf ? rf[0] : null }, 'doctor'); // v2.46.24 final or sub
  // files
  let kind = null, fileId = null;
  let fuid = null;
  if (m.video) { kind = 'video'; fileId = m.video.file_id; fuid = m.video.file_unique_id || null; }
  else if (m.document) { const mime = m.document.mime_type || ''; kind = mime.startsWith('video/') ? 'video' : 'q'; fileId = m.document.file_id; fuid = m.document.file_unique_id || null; }
  if (kind) {
    const p = run('INSERT INTO bot_pending(tg_id,kind,file_id,uid,created_at,mime) VALUES(?,?,?,?,?,?)', from, kind, fileId, fuid, Date.now(), m.document ? (/\.pdf$/i.test(m.document.file_name || '') ? 'application/pdf' : m.document.mime_type || null) : null);
    const pid = Number(p.lastInsertRowid), { ls, kb: pk } = pickKeyboard(user.id, kind, pid);
    const what = kind === 'video' ? 'الفيديو' : L.fileLbl();
    // v2.52 a PDF can also be the notes of a lecture (the doctor's choice)
    const nts = kind === 'q' && !L.notesOn() ? all("SELECT id, name FROM lectures WHERE doctor_id=? AND notes_want=1 AND notes_at IS NULL ORDER BY sent_at DESC LIMIT 8", user.id) : [];
    const nRows = kind === 'q' && !L.notesOn() ? [...nts.map(l => [{ text: `📒 نوتس #${l.id} ${l.name}`.slice(0, 60), callback_data: `pn:${pid}:${l.id}` }]), ...(nts.length ? [] : [[{ text: '📒 دي نوتس لمحاضرة', callback_data: `pnl:${pid}` }]])] : [];
    if (!ls.length && !nts.length) return send(chat, `استلمت ${what}، بس مفيش محاضرات مستنية ${what} منك دلوقتي.\nلو دي مراجعة إنت عاملها من عندك، أو نوتس لمحاضرة، دوس الزرار:`, kb([[{ text: '🔁 دي مراجعة من عندي', callback_data: `rvs:${pid}` }], ...nRows]));
    return send(chat, `استلمت ${what}. يخص أنهي محاضرة؟`, { reply_markup: { inline_keyboard: [...pk.inline_keyboard, ...nRows] } });
  }
  if (rf) return send(chat, 'لو ده رد على سؤال طالب، اعمل Reply على رسالة السؤال نفسها وابعته تاني.');
  return send(chat, `ابعت الفيديو أو ${L.fileLbl()}، أو اعمل Reply على سؤال الطالب. /tasks لعرض مهامك.`);
}
async function onCallback(q) {
  const from = String(q.from.id), chat = q.message && q.message.chat.id;
  if (q.data === 'fl:b' || q.data === 'fl:x') { await ans(q); await module.exports.editKeyboard(q, []).catch(() => null); return q.data === 'fl:b' ? flowBack(chat, from) : flowCancel(chat, from); } // v2.46.11 ⬅️ رجوع / ✖️ إلغاء
  if (/^nxw:/.test(q.data || '')) { const user = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!user || !['admin', 'supervisor', 'coordinator'].includes(user.role)) return ans(q, 'مش مسموح'); await ans(q); const r = await require('./nerdio').onWaitCb(q.data, user).catch(e => ({ msg: '⚠️ ' + e.message })); return editMsg(q, r.msg); }
  if (/^(k|tb|tl|tto|tps|ts|tg|tga|tq|tqs|tpr|tdl|td|tr|tc|tp|tsr|tro):/.test(q.data || '')) return onTicketCallback(q, from, chat);
  if (/^(mn|nf|cm|ap|upl|ck|ex|sb|pa|lx|lxy):/.test(q.data || '')) return onFlowCallback(q, from, chat);
  if (/^(rc|rx):/.test(q.data || '')) return onTransferCallback(q, from, chat);
  if (/^lvk?:/.test(q.data || '')) return onLeaveCallback(q, from, chat);
  if (q.data === 'noop') return ans(q);
  if (/^pp:at:\d+$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u || !['admin', 'supervisor', 'coordinator'].includes(u.role) || !pubMine(u, q.data)) return ans(q, 'مش مسموح'); const pp0 = one('SELECT batch_id FROM pub_posts WHERE id=?', Number(q.data.split(':')[2])); if (!pp0 || (u.role === 'supervisor' && !(L.batchIds(u) || []).includes(pp0.batch_id))) return ans(q, 'مش مسموح'); try { const r = require('./channels').schedule(u, Number(q.data.split(':')[2])); await ans(q, '⏰'); await module.exports.editKeyboard(q, []); return send(from, `⏰ هيتنشر ${r.label}`); } catch (e) { return ans(q, e.message); } }
  if (/^pp:pz:\d+$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u || !['admin', 'supervisor', 'coordinator'].includes(u.role) || !pubMine(u, q.data)) return ans(q, 'مش مسموح'); require('./channels').postpone(Number(q.data.split(':')[2])); await ans(q, '⏳'); await module.exports.editKeyboard(q, []); return send(from, '⏳ هفكّرك بيه بعد 3 ساعات'); }
  if (/^pp:(ok|no):\d+$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u || !['admin', 'supervisor', 'coordinator'].includes(u.role) || !pubMine(u, q.data)) return ans(q, 'مش مسموح'); const [, a, id] = q.data.split(':'), PC = require('./pubchan'); PC.ensure();
    const p = one('SELECT * FROM pub_posts WHERE id=?', Number(id)); if (!p || (u.role === 'supervisor' && !(L.batchIds(u) || []).includes(p.batch_id))) return ans(q, 'مش مسموح');
    try { if (a === 'ok') await PC.publish(u, p.id); else PC.reject(u, p.id); await ans(q, a === 'ok' ? 'اتنشر ✓' : 'اترفض'); return module.exports.editKeyboard(q, []).then(() => send(from, a === 'ok' ? '✓ البوست اتنشر في القناة العامة' : '✓ البوست اترفض')); } catch (e) { return ans(q, e.message); } }
  if (/^aw:/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u) return ans(q); return require('./autocoord').onAiCb(q, u); }
  if (/^ac:/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u) return ans(q); return require('./autocoord').onTeamCb(q, u); }
  if (/^lsc:/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u) return ans(q); return require('./logoscan').onCb(q, u); } // v2.48 the old lectures checked for logos
  if (/^np:/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u) return ans(q); return require('./nxplace').onCb(q, u); } // v2.46.20 where it goes up on Nerdio
  if (/^ldf:/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u) return ans(q); return require('./leaders').onTeamCb(q, u); }
  if (/^mx:/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u) return ans(q); return require('./modules').onCallback(q, u); }
  if (/^lgq:[yn]:\d+:[0-9a-f]+$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u || !['admin', 'supervisor'].includes(u.role)) return ans(q, 'للمشرف والأدمن'); const [, a, uni, sha] = q.data.split(':'); const r = require('./clean').seenDecide(Number(uni), sha, a === 'y'); await ans(q, '✓'); await module.exports.editKeyboard(q, []).catch(() => null); return send(from, r); } // v2.46 a picture repeated in many files: logo or not
  if (/^cr:w:\d+$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u) return ans(q, 'مش مسموح'); await ans(q); setFlow(from, 'rwrong', 'why', { id: Number(q.data.split(':')[2]) }); return send(from, '❌ اكتب ليه الترشيح ده غلط، علشان النظام يتعلّم (مثلًا: المشكلة اتحلت قبل كده):'); } // v2.47.2
  if (/^cr:o:\d+$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u) return ans(q, 'مش مسموح'); await ans(q); // v2.47.2 a student from the list of recommendations
    try { const o = require('./customers').recOpen(u, Number(q.data.split(':')[2])), r = o.r, act = r.status === 'new' ? [[{ text: '✅ اتعمل', callback_data: `cr:d:${r.id}` }, { text: '⏭ تخطي', callback_data: `cr:s:${r.id}` }], [{ text: '❌ ترشيح غلط', callback_data: `cr:w:${r.id}` }]] : [];
      const rows = [...(o.copy.length ? [o.copy] : []), ...act];
      return (o.url && await send(from, o.text, { reply_markup: { inline_keyboard: [[{ text: '💬 افتح المحادثة', url: o.url }], ...rows] }, _nonav: true })) || await send(from, o.text, { reply_markup: { inline_keyboard: rows }, _nonav: true }) || send(from, o.text, { reply_markup: { inline_keyboard: act }, _nonav: true }); } catch (e) { return send(from, '⚠️ ' + e.message); } }
  if (/^cr:(d|s):\d+$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u) return ans(q, 'مش مسموح'); const [, a, id] = q.data.split(':'); try { const r = require('./customers').recDecide(u, Number(id), a === 'd' ? 'done' : 'skip'); await ans(q, '✓'); await module.exports.editKeyboard(q, []).catch(() => null); return send(from, r.msg); } catch (e) { return ans(q, e.message); } } // v2.47 a recommendation about a student
  if (/^cst:(ok|no):\d+$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u) return ans(q, 'مش مسموح'); const [, a, id] = q.data.split(':'); const r = await require('./csbot').taskDecide(u, Number(id), a === 'ok').catch(e => e.message); await ans(q, '✓'); await module.exports.editKeyboard(q, []).catch(() => null); return send(from, r); } // v2.45 a payment the CS team recorded
  if (/^gx:\d+$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u) return ans(q); const id = Number(q.data.split(':')[1]);
    setFlow(from, 'gfx', 'note', { id }); await ans(q); return send(chat, `🧾 اكتب الغلطة اللي لقيتها في دليل المحاضرة #${id} (رقم السلايد أو السؤال وإيه الصح) في رسالة واحدة:`); }
  if (/^fr:/.test(q.data || '')) {
    const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from), [, id, v] = q.data.split(':');
    if (!u) return ans(q);
    if (v === 'ok') { const l = await fileReviewed(u, Number(id), true); if (!l) return ans(q, 'مش مسموح'); await ans(q, 'اتسجل ✓'); return call('editMessageReplyMarkup', { chat_id: chat, message_id: q.message.message_id, reply_markup: { inline_keyboard: [[{ text: '✅ اتأكدت منه', callback_data: 'noop' }]] } }).catch(() => null); }
    setFlow(from, 'frn', 'note', { id: Number(id) }); await ans(q); return send(chat, `⚠️ اكتب الغلط في ملف المحاضرة #${id} (العنوان، المحتوى…) وهيوصل لماسك الدفعة:`);
  }
  if (/^ov[ms]:/.test(q.data || '')) return require('./overseer').onCallback(q, one('SELECT * FROM users WHERE tg_id=? AND active=1', from));
  if (/^rv[a-z]*:/.test(q.data || '')) return onRevCallback(q, from, chat);
  if (/^(tho|thx|thf|tn|tpa|tpb):/.test(q.data || '')) return onThreadCallback(q, from, chat);
  if (/^cq:/.test(q.data || '')) return onCsCallback(q, from, chat);
  if (/^tkq:\d+:\d+$/.test(q.data || '')) return onTkqCallback(q, from, chat);
  if (/^lf:\d+$/.test(q.data || '')) {
    const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from), l = u && one('SELECT * FROM lectures WHERE id=?', Number(q.data.slice(3)));
    const okU = l && (u.role === 'doctor' ? l.doctor_id === u.id : ['admin', 'coordinator', 'supervisor'].includes(u.role) && (!L.batchIds(u) || L.batchIds(u).includes(l.batch_id)));
    if (!okU) return call('answerCallbackQuery', { callback_query_id: q.id, text: 'مش موجودة' });
    await call('answerCallbackQuery', { callback_query_id: q.id }); if (!(await sendLecFile(chat, l))) return send(chat, `المحاضرة #${l.id} مفيهاش ملف. كلّم مسؤول الدفعة.`); return;
  }
  if (/^mj:/.test(q.data || '')) return require('./meetings').onCallback(q, one('SELECT * FROM users WHERE tg_id=? AND active=1', from));
  // v2.42 the doctor's status · parts · price requests
  if (/^ps:\d+:(prep|rec)$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u) return ans(q); const [, id, st] = q.data.split(':');
    try { const r = await require('./lecx').setPrep(u, Number(id), st); await ans(q, r.label); const l = one('SELECT * FROM lectures WHERE id=?', Number(id)); return module.exports.editKeyboard(q, lecKb(l)); } catch (e) { return ans(q, e.message); } }
  if (/^pq:\d+$/.test(q.data || '')) { const u = one("SELECT * FROM users WHERE tg_id=? AND role='doctor' AND active=1", from), l = u && one('SELECT * FROM lectures WHERE id=? AND doctor_id=?', Number(q.data.slice(3)), u.id); if (!l) return ans(q, 'مش موجودة'); await ans(q);
    if (l.video_at) return send(chat, `المحاضرة #${l.id} اتسلمت خلاص.`); const have = (one('SELECT COUNT(*) n FROM lecture_parts WHERE lecture_id=?', l.id) || {}).n || 0; // v2.46.24 he can make it more or fewer any time before the last part
    return send(chat, `✂️ المحاضرة #${l.id} «${l.name}» هتشرحها على كام فيديو؟ (بنفس السعر)${have ? `\nبعت ${have} ${have === 1 ? 'جزء' : 'أجزاء'} لحد دلوقتي${l.parts > 1 ? ` من ${l.parts}` : ''}. لو خلّصتها خلاص دوس «✅ خلصت».` : '\nالمحاضرة هتفضل مفتوحة لحد ما تبعت آخر جزء.'}`, kb([[1, 2, 3, 4, 5].filter(n => n >= Math.max(1, have)).map(n => ({ text: have && n === have ? `✅ خلصت (${n === 1 ? 'جزء واحد' : n + ' أجزاء'})` : n === 1 ? 'فيديو واحد' : `${n} أجزاء`, callback_data: `pz:${l.id}:${n}` }))])); }
  if (/^pz:\d+:[1-5]$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); const [, id, n] = q.data.split(':'), l = u && one('SELECT * FROM lectures WHERE id=?', Number(id)); if (!l || (u.role === 'doctor' && l.doctor_id !== u.id)) return ans(q, 'مش موجودة');
    try { const r0 = require('./lecx').setParts(u, l.id, Number(n)); await ans(q, '✓'); await module.exports.editKeyboard(q, []);
      if (r0.finished) return send(chat, `تمام ✓ المحاضرة #${l.id} «${l.name}» اتسلمت على ${n === '1' ? 'جزء واحد' : n + ' أجزاء'}.`); // v2.46.24 fewer parts than he said: delivered (the follower and the supervisor are told)
      const { ids } = { ids: [one('SELECT coordinator_id c FROM batches WHERE id=?', l.batch_id)].map(x => x && x.c).filter(Boolean) };
      for (const cid of ids) { const c = one('SELECT tg_id FROM users WHERE id=? AND active=1', cid); if (c && c.tg_id && String(c.tg_id) !== from) await send(c.tg_id, `✂️ ${u.name}: المحاضرة #${l.id} «${l.name}» هتتشرح على ${n === '1' ? 'فيديو واحد' : n + ' أجزاء'} (بنفس السعر).`).catch(() => null); }
      return send(chat, Number(n) === 1 ? `تمام، المحاضرة #${l.id} فيديو واحد.` : `تمام ✓ المحاضرة #${l.id} على ${n} أجزاء. ابعت كل جزء لما يخلص واختار المحاضرة، وهقولك فاضل كام.`); } catch (e) { return ans(q, e.message); } }
  if (/^pt:\d+:\d+:[1-5]$/.test(q.data || '')) { const u = one("SELECT * FROM users WHERE tg_id=? AND role='doctor' AND active=1", from); const [, pend, lid, n] = q.data.split(':'); if (!u) return ans(q);
    try { require('./lecx').setParts(u, Number(lid), Number(n)); } catch (e) { return ans(q, e.message); } q.data = `p:${pend}:${lid}`; return onCallback(q); }
  if (/^rr:(ok|no):\d+$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u) return ans(q); const [, k, v] = q.data.split(':'); try { const r = await require('./ratereq').decide(u, Number(v), k === 'ok'); await ans(q, '✓'); await module.exports.editKeyboard(q, []).catch(() => null); return send(chat, r.msg); } catch (e) { return ans(q, e.message); } } // v2.46.8
  if (/^sr:(ok|no):\d+$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u) return ans(q); const [, k, v] = q.data.split(':'); try { const r = await require('./subjreq').decide(u, Number(v), k === 'ok'); await ans(q, '✓'); await module.exports.editKeyboard(q, []).catch(() => null); return send(chat, r.msg); } catch (e) { return ans(q, e.message); } } // v2.46.8
  if (/^qe:(e|a|c|d|dy|x):\d+$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u || !['cs', 'admin'].includes(u.role)) return ans(q, 'مش مسموح'); const [, k, v] = q.data.split(':'); await ans(q); return questionEdit(q, chat, from, u, k, Number(v)); } // v2.46.8
  if (/^ls:(b|m|u):\d+$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u || !['cs', 'admin', 'supervisor', 'coordinator'].includes(u.role)) return ans(q, 'مش مسموح'); const [, k, v] = q.data.split(':'); await ans(q); // v2.46.8
    if (k === 'u') { try { const r = await require('./lecinfo').urge(u, Number(v)); return send(chat, r.msg); } catch (e) { return send(chat, '⚠️ ' + e.message); } }
    if (k === 'b') { const ms = all("SELECT id, name FROM modules WHERE batch_id=? AND status='open' ORDER BY term DESC, ord DESC, id DESC LIMIT 10", Number(v)); setFlow(from, 'lst', 'q', { bid: Number(v), mid: null });
      if (!ms.length) return send(chat, 'اكتب اسم المحاضرة (أو ابعت ملفها):'); return send(chat, 'أنهي مديول؟ (الشغالة دلوقتي بس)', kb([...ms.map(m => [{ text: require('./clean').cleanTitle(m.name).slice(0, 40), callback_data: `ls:m:${m.id}` }]), [{ text: 'مش عارف / كل الشغال', callback_data: 'ls:m:0' }]])); }
    const fl = one("SELECT * FROM bot_flows WHERE tg_id=? AND kind='lst'", from), d = fl ? JSON.parse(fl.data || '{}') : {}; setFlow(from, 'lst', 'q', { ...d, mid: Number(v) || null }); return send(chat, 'اكتب اسم المحاضرة (أو ابعت ملفها):'); }
  if (/^mp:(ok|no|ed):\d+$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from), [, k, id] = q.data.split(':'); // v2.51 «💵 مبلغ يدوي» · v2.52 the batch's supervisor / the academy's admin decide
    { const MP = require('./manpay'); MP.ensure(); const x = one('SELECT batch_id, status FROM man_pay WHERE id=?', Number(id)); if (!u || !x || !MP.canDecide(u, x.batch_id)) return ans(q, 'لمشرف الدفعة وأدمن الأكاديمية');
      if (x.status !== 'wait') { await ans(q, 'اتاخد فيه قرار قبل كده'); return module.exports.editKeyboard(q, []).catch(() => null); } }
    if (k === 'ok') { try { const r = await require('./manpay').decide(u, Number(id), 'ok'); await ans(q, '✓'); await module.exports.editKeyboard(q, []).catch(() => null); return send(chat, r.msg); } catch (e) { return ans(q, e.message); } }
    if (k === 'ed') { await ans(q); return send(chat, '✏️ تغيير المبلغ من الداشبورد: الدكاترة ← 💵 المبالغ اليدوية.'); }
    await ans(q); setFlow(from, 'mpno', 'why', { id: Number(id) }); await module.exports.editKeyboard(q, []).catch(() => null); return send(chat, '✍️ اكتب سبب الرفض (هيوصل للي طلب):'); }
  if (/^nv:(ok|pb|mi|el):\d+$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u) return ans(q); const [, k, id] = q.data.split(':'); // v2.46.7 «اتأكدت منها على نيرديو»
    if (k === 'ok') { try { const r = require('./nxverify').check(u, Number(id), 'ok'); await ans(q, '✓'); await module.exports.editKeyboard(q, []).catch(() => null); return send(chat, r.msg); } catch (e) { return ans(q, e.message); } }
    await ans(q); if (k === 'pb') return send(chat, 'المشكلة إيه؟', kb([[{ text: '❌ ما لقيتهاش خالص', callback_data: `nv:mi:${id}` }], [{ text: '📍 لقيتها في مكان تاني', callback_data: `nv:el:${id}` }]]));
    setFlow(from, 'nvn', 'note', { id: Number(id), kind: k === 'mi' ? 'missing' : 'elsewhere' }); await module.exports.editKeyboard(q, []).catch(() => null);
    return send(chat, k === 'mi' ? '✍️ اكتب دورت فين. لو ما لقيتهاش، دوّر عليها بالبحث بتاع نيرديو واكتبلنا لقيتها فين.' : '✍️ اكتب لقيتها فين بالظبط (الكورس والقسم).'); }
  if (/^oy:pdf:\d+$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u || !['admin', 'supervisor'].includes(u.role)) return ans(q, 'مش مسموح'); try { require('./oldyear').toPdfAgain(Number(q.data.split(':')[2])); await ans(q, '✓'); await module.exports.editKeyboard(q, []).catch(() => null); return send(chat, '⏳ بيتحول PDF تاني، لو فشل هقولك.'); } catch (e) { return ans(q, e.message); } } // v2.46.7
  if (/^oy:/.test(q.data || '')) return oldyCb(q, from, chat); // v2.43 last year's files in bulk
  if (/^df:\d+:(now|today|tom|prob)$/.test(q.data || '')) { const u = one("SELECT * FROM users WHERE tg_id=? AND role='doctor' AND active=1", from); if (!u) return ans(q); const [, id, a] = q.data.split(':'); // v2.43 the doctor answers the follow-up
    if (a === 'prob') { await ans(q); setFlow(from, 'dfp', 'text', { id: Number(id) }); return send(chat, `⚠️ اكتب المشكلة في المحاضرة #${id} في رسالة واحدة، وهتوصل للمشرف على طول:`); }
    try { const r = await require('./docfollow').answer(u, Number(id), a); await ans(q, '✓'); await module.exports.editKeyboard(q, []); return send(chat, r.msg); } catch (e) { return ans(q, e.message); } }
  if (/^drf:(f|s|m):\d+$/.test(q.data || '')) return onReplyKind(q, from, chat); // v2.46.24 final / sub reply
  if (/^du:\d+$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u) return ans(q); try { const r = await require('./docfollow').urgeBy(u, Number(q.data.slice(3))); await ans(q, r.again ? '⏳' : '✓'); return send(chat, r.msg); } catch (e) { return ans(q, e.message); } } // v2.46.24 «⏰ استعجل الدكتور»
  if (/^nw[dxq]?:\d+$/.test(q.data || '')) return notesCb(q, from, chat); // v2.52 optional notes
  if (/^pn:\d+:\d+$/.test(q.data || '') || /^pnl:\d+$/.test(q.data || '')) return notesPick(q, from, chat);
  if (/^nn:\d+$/.test(q.data || '')) return noNotesCb(q, from, chat); // v2.46.10 the doctor: «مفيش نوتس في المحاضرة دي» (if allowed)
  if (/^nr:\d+$/.test(q.data || '')) return noNotesUndo(q, from, chat); // the supervisor / follower refuses it
  if (/^pu:\d+:[2-5]$/.test(q.data || '')) { const u = one("SELECT * FROM users WHERE tg_id=? AND role='doctor' AND active=1", from); const [, id, n] = q.data.split(':'), l = u && one('SELECT * FROM lectures WHERE id=? AND doctor_id=?', Number(id), u.id); if (!l) return ans(q, 'مش موجودة');
    if (!l.video_at || l.video_ok_at || l.parts > 1) return ans(q, 'مينفعش دلوقتي'); run('INSERT OR IGNORE INTO lecture_parts(lecture_id,n,file_id,uid,at) VALUES(?,1,?,?,?)', l.id, l.video_file, l.video_uid || null, l.video_at);
    run('UPDATE lectures SET parts=?, video_at=NULL, video_file=NULL, video_uid=NULL WHERE id=?', Number(n), l.id); audit(u.id, 'lecture_parts', { id: l.id, parts: Number(n), from_whole: true }); await ans(q, '✓'); await module.exports.editKeyboard(q, []);
    const c = one('SELECT u.tg_id FROM batches b JOIN users u ON u.id=b.coordinator_id WHERE b.id=? AND u.active=1', l.batch_id); if (c && c.tg_id) await send(c.tg_id, `🎬 ${u.name}: الفيديو اللي اتبعت في #${l.id} «${l.name}» جزء 1 من ${n} · فاضل ${Number(n) - 1}`).catch(() => null);
    return send(chat, `تمام ✓ ده جزء 1 من ${n} للمحاضرة #${l.id}. ابعت الباقي لما يخلص، والمحاضرة لسه مفتوحة عندك.`); }
  if (/^prr:\d+$/.test(q.data || '')) { const u = one("SELECT * FROM users WHERE tg_id=? AND role='doctor' AND active=1", from), l = u && one('SELECT * FROM lectures WHERE id=? AND doctor_id=?', Number(q.data.slice(4)), u.id); if (!l) return ans(q, 'مش موجودة'); await ans(q);
    setFlow(from, 'prq', 'text', { id: l.id }); return send(chat, `💰 المحاضرة #${l.id} «${l.name}» · سعرها دلوقتي ${l.price}\nاكتب السعر اللي شايفه والسبب في رسالة واحدة، مثلًا:\n400 - المحاضرة قصيرة\n(/cancel للإلغاء)`); }
  if (/^prq:\d+:(ok|no)$/.test(q.data || '')) { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u) return ans(q); const [, id, a] = q.data.split(':');
    try { const r = await require('./lecx').decidePrice(u, Number(id), a); await ans(q, '✓'); await module.exports.editKeyboard(q, []); return send(chat, `✓ ${r.msg}`); } catch (e) { return ans(q, e.message); } }
  if (q.data === 'gpn:0') { const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from), fl = one("SELECT * FROM bot_flows WHERE tg_id=? AND kind='gapn'", from); await ans(q); if (!u || !fl) return null; await module.exports.editKeyboard(q, []).catch(() => null); return gapNoteDone(chat, from, u, JSON.parse(fl.data || '{}'), ''); } // v2.46.7
  if (q.data === 'noop') return call('answerCallbackQuery', { callback_query_id: q.id });
  const m = /^p:(\d+):(\d+)$/.exec(q.data || '');
  const user = one("SELECT * FROM users WHERE tg_id=? AND role='doctor' AND active=1", from);
  if (!m || !user) return call('answerCallbackQuery', { callback_query_id: q.id });
  const p = one('SELECT * FROM bot_pending WHERE id=? AND tg_id=?', Number(m[1]), from);
  const l = one('SELECT * FROM lectures WHERE id=? AND doctor_id=?', Number(m[2]), user.id);
  if (!p || !l) { await call('answerCallbackQuery', { callback_query_id: q.id, text: 'الطلب ده انتهى' }); return; }
  const [fileCol, atCol, what] = p.kind === 'video' ? ['video_file', 'video_at', 'الفيديو'] : ['q_file', 'q_at', L.fileLbl()];
  if (l[atCol]) { await call('answerCallbackQuery', { callback_query_id: q.id, text: 'اتسلم قبل كده' }); return; }
  const at = Date.now(), LX = require('./lecx');
  if (p.kind === 'video' && l.parts > 1) { const pr = LX.addPart(l, p.file_id, p.uid, at); LX.afterVideo(l, p.uid, at, pr).catch(e => console.error('quick check', e.message));
    if (!pr.last) { run('DELETE FROM bot_pending WHERE id=?', p.id); audit(user.id, 'deliver_part', { lecture: l.id, n: pr.n }); await call('answerCallbackQuery', { callback_query_id: q.id, text: 'تم ✓' });
      const c = one('SELECT u.tg_id FROM batches b JOIN users u ON u.id=b.coordinator_id WHERE b.id=? AND u.active=1', l.batch_id); if (c && c.tg_id) await send(c.tg_id, `🎬 ${user.name} بعت جزء ${pr.n} من ${pr.of} في المحاضرة #${l.id} «${l.name}» · فاضل ${pr.of - pr.n}`).catch(() => null);
      const t2 = `استلمت جزء ${pr.n} من ${pr.of} للمحاضرة #${l.id} ✓\n${l.name}\nفاضل ${pr.of - pr.n} ${pr.of - pr.n === 1 ? 'جزء' : 'أجزاء'}، والمحاضرة لسه مفتوحة عندك.\nلو خلّصتها في الأجزاء دي، أو هتزوّد، دوس «✂️ غيّر عدد الأجزاء».`, pk = { inline_keyboard: [[{ text: '✂️ غيّر عدد الأجزاء', callback_data: `pq:${l.id}` }]] }; // v2.46.24
      if (chat && q.message) return call('editMessageText', { chat_id: chat, message_id: q.message.message_id, text: t2, reply_markup: pk }); return send(chat, t2, { reply_markup: pk }); } }
  else if (p.kind === 'video') LX.afterVideo(l, p.uid, at, null).catch(e => console.error('quick check', e.message));
  run(`UPDATE lectures SET ${fileCol}=?, ${atCol}=? WHERE id=?`, p.file_id, at, l.id);
  if (p.kind !== 'video' && L.notesOn()) { run('UPDATE lectures SET q_ok_at=COALESCE(q_ok_at,?) WHERE id=?', at, l.id); const aid0 = require('./db').aid(); setImmediate(() => require('./db').withAcademy(aid0, () => require('./autocoord').tryUpload(one('SELECT * FROM lectures WHERE id=?', l.id))).catch(e => console.error('notes upload', e.message))); } // v2.46.10 the notes: no review, they go up with the video
  if (p.kind === 'video' && p.uid) run('UPDATE lectures SET video_uid=? WHERE id=?', p.uid, l.id);
  run('DELETE FROM bot_pending WHERE id=?', p.id);
  audit(user.id, 'deliver', { lecture: l.id, kind: p.kind });
  { const aid = require('./db').aid(), kd = p.kind === 'video' ? 'video' : 'q'; setImmediate(() => require('./db').withAcademy(aid, async () => { await require('./autocoord').onDelivered(l.id, kd).catch(e => console.error('ac deliver', e.message)); if (kd === 'video') await require('./autocoord').videoArrived(l.id); }).catch(e => console.error('ac deliver', e.message))); } // v2.46.24 the follower + the supervisor are told the video came // v2.32 AI review · v2.46.6 the video too («الاعتماد التلقائي بعد التسليم»)
  await call('answerCallbackQuery', { callback_query_id: q.id, text: 'تم ✓' });
  const late = at - l.sent_at > L.deadline();
  const txt = `تم ربط ${what} بالمحاضرة #${l.id} ✓\n${l.name}\nوقت الاستلام: ${fmt(at)} · ${late ? 'متأخر، والتأخير اتسجل' : 'في الموعد'}`;
  if (chat && q.message) await call('editMessageText', { chat_id: chat, message_id: q.message.message_id, text: txt });
  else await send(chat, txt);
  // v2.42 a video for a lecture with no parts set = the whole lecture; one tap turns it into «part 1 of N» (the lecture stays open)
  if (p.kind === 'video' && L.notesOn() && !l.no_q && !l.q_at && L.notesSelf(user.id)) await send(chat, `📒 ابعت النوتس بتاعة المحاضرة #${l.id} (PDF أو صور). لو المحاضرة دي مالهاش نوتس دوس الزرار:`, kb([[{ text: '📝 مفيش نوتس في المحاضرة دي', callback_data: `nn:${l.id}` }]])).catch(() => null);
  if (p.kind === 'video' && !l.parts) await send(chat, 'لو الفيديو ده جزء من المحاضرة بس، دوس عدد الأجزاء والمحاضرة هتفضل مفتوحة لحد آخر جزء:', kb([[2, 3, 4, 5].map(n => ({ text: `جزء 1 من ${n}`, callback_data: `pu:${l.id}:${n}` }))])).catch(() => null);
}
const ans = (q, text) => call('answerCallbackQuery', { callback_query_id: q.id, ...(text ? { text } : {}) });
// v2.46.10 «📝 مفيش نوتس»: the doctor (only if the admin opened it for him) → the lecture needs no notes; the follower and the supervisor are told and can refuse
async function noNotesCb(q, from, chat) {
  const u = one("SELECT * FROM users WHERE tg_id=? AND role='doctor' AND active=1", from), l = u && one('SELECT * FROM lectures WHERE id=? AND doctor_id=?', Number(q.data.split(':')[1]), u.id);
  if (!l) return ans(q, 'المحاضرة مش موجودة'); if (!L.notesSelf(u.id)) return ans(q, 'الزرار ده مقفول عليك. كلّم متابع الدفعة');
  if (l.no_q || l.q_at) return ans(q, 'اتسجلت خلاص'); const T = Date.now();
  run("UPDATE lectures SET no_q=1, q_at=sent_at, q_ok_at=?, no_notes_by=?, no_notes_at=?, no_notes_why='الدكتور قال مفيش نوتس' WHERE id=?", T, u.id, T, l.id); audit(u.id, 'no_notes', { lecture: l.id });
  await ans(q, 'اتسجلت ✓'); if (q.message) await call('editMessageReplyMarkup', { chat_id: chat, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => null);
  await send(chat, `تمام، المحاضرة #${l.id} اتسجلت من غير نوتس ✓`);
  const n = (one('SELECT COUNT(*) n FROM lectures WHERE no_notes_by=? AND no_notes_at>?', u.id, T - 30 * L.DAY) || {}).n || 0;
  await require('./autocoord').tellAll(l.batch_id, `📝 ${u.name} قال إن المحاضرة #${l.id} «${l.name}» مالهاش نوتس.${n > 1 ? `\n(دي المرة رقم ${n} آخر 30 يوم)` : ''}\nلو غلط، دوس الزرار والنوتس هتتطلب منه تاني.`, { inline_keyboard: [[{ text: '↩️ لأ، لازم نوتس', callback_data: `nr:${l.id}` }]] }).catch(() => null);
  const aid0 = require('./db').aid(); setImmediate(() => require('./db').withAcademy(aid0, () => require('./autocoord').tryUpload(one('SELECT * FROM lectures WHERE id=?', l.id))).catch(() => null)); }
async function noNotesUndo(q, from, chat) {
  const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from), l = u && one('SELECT * FROM lectures WHERE id=?', Number(q.data.split(':')[1]));
  if (!l || !u || !(u.role === 'admin' || (['supervisor', 'coordinator'].includes(u.role) && (L.batchIds(u) || []).includes(l.batch_id)))) return ans(q, 'مش مسموح');
  if (!l.no_q || l.q_file || l.settlement_id || l.uploaded_at) return ans(q, 'مينفعش دلوقتي (اترفعت أو اتحاسبت)');
  run('UPDATE lectures SET no_q=0, q_at=NULL, q_ok_at=NULL, no_notes_by=NULL, no_notes_at=NULL, no_notes_why=NULL WHERE id=?', l.id); audit(u.id, 'no_notes_undo', { lecture: l.id });
  await ans(q, 'رجعت ✓'); if (q.message) await call('editMessageReplyMarkup', { chat_id: chat, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => null);
  const d = one('SELECT tg_id FROM users WHERE id=?', l.doctor_id); if (d && d.tg_id) await send(d.tg_id, `📒 المحاضرة #${l.id} «${l.name}» محتاجة نوتس. ابعتها هنا.`).catch(() => null); }
async function dlFile(fileId) { const f = await call('getFile', { file_id: fileId }); if (!f || !f.file_path) return null; const fs = require('node:fs'), path = require('node:path');
  if (path.isAbsolute(f.file_path) && fs.existsSync(f.file_path)) return fs.readFileSync(f.file_path);
  for (let i = 0; i < 2; i++) { try { const r = await fetch(`${TG}/file/bot${curToken()}/${f.file_path}`, { signal: AbortSignal.timeout(300e3) }); if (r.ok) return Buffer.from(await r.arrayBuffer()); } catch { /* retry */ } } return null; }
async function oldyCb(q, from, chat) {
  const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!u || !['admin', 'supervisor', 'coordinator'].includes(u.role)) return ans(q, 'مش مسموح');
  const fl = one("SELECT * FROM bot_flows WHERE tg_id=? AND kind='oldy'", from), d = fl ? JSON.parse(fl.data || '{}') : null, [, k, v] = q.data.split(':'); await ans(q);
  if (k === 'x') { endFlow(from); return send(chat, 'اتلغى ✓'); } if (!d) return send(chat, 'ابدأ من القايمة ← «🗃 ملفات السنة اللي فاتت».');
  if (k === 'done') { if (!(d.files || []).length) return send(chat, 'لسه مفيش ملفات. حوّلهم هنا الأول.');
    const ids = scopeIds(u), bs = all(`SELECT b.id, b.code, un.name uni FROM batches b JOIN universities un ON un.id=b.university_id WHERE b.active=1 ${ids ? `AND b.id IN (${ids.join(',') || 0})` : ''} ORDER BY b.code`);
    const rows = []; for (let i = 0; i < Math.min(bs.length, 40); i += 2) rows.push(bs.slice(i, i + 2).map(b => ({ text: `${b.code} · ${b.uni}`.slice(0, 40), callback_data: `oy:b:${b.id}` })));
    return send(chat, `استلمت ${d.files.length} ملف ✓\nتبع أنهي دفعة؟`, kb(rows)); }
  if (k === 'b') { const bid = Number(v), ids = scopeIds(u); if (ids && !ids.includes(bid)) return send(chat, 'الدفعة دي مش بتاعتك'); require('./modules').ensure();
    const ms = all('SELECT id, name, code, status FROM modules WHERE batch_id=? ORDER BY term, ord', bid); if (!ms.length) return send(chat, 'الدفعة دي مفيهاش مديولات. ضيف المديول من الداشبورد الأول.');
    setFlow(from, 'oldy', 'module', { ...d, bid }); return send(chat, 'تبع أنهي مديول؟', kb(ms.slice(0, 40).map(m => [{ text: `${m.name}${m.code ? ' · ' + m.code : ''}${m.status === 'done' ? ' (خلص)' : ''}`.slice(0, 60), callback_data: `oy:m:${m.id}` }]))); }
  if (k === 'm') { const m = one('SELECT * FROM modules WHERE id=?', Number(v)); if (!m || m.batch_id !== d.bid) return send(chat, 'اختار المديول من القايمة'); endFlow(from);
    await send(chat, `⏳ بضيف ${d.files.length} ملف لمديول «${m.name}»…`); const OY = require('./oldyear'), X = require('./docindex'); let added = 0, dup = 0, bad = 0, qs = 0;
    for (const f of d.files) { try { const buf = await dlFile(f.file_id); if (!buf) { bad++; continue; } const r = await OY.addFile(u, m.id, { buf, name: f.name, mime: f.mime }); if (r && r.dup) dup++; else { added++; if (r && r.kind === 'questions') qs++; if (r && r.id) X.enqueue('o' + r.id, 5); } } catch (e) { console.error('oldy', e.message); bad++; } }
    audit(u.id, 'oldyear_bulk', { module: m.id, added, dup, bad });
    return send(chat, `✅ اتضاف ${added} ملف لمديول «${m.name}»${qs ? ` (منهم ${qs} ملف أسئلة)` : ''}${dup ? `\n♻️ ${dup} كانوا موجودين قبل كده` : ''}${bad ? `\n⚠️ ${bad} ملف معرفتش أنزّله، ابعتهم تاني` : ''}\nهيدخلوا المقارنة في الخلفية، وأي ملف جديد هيتقارن بيهم.`); }
}
const editMsg = (q, text, extra) => (q.message ? call('editMessageReplyMarkup', { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).then(() => send(q.message.chat.id, text, extra || {})) : null);
// ---- customer service: explicit choices ----
const draftCount = d => (d.body || d.file_id ? 1 : 0) + JSON.parse(d.extra || '[]').length;
function draftAdd(d, p) {
  if (!d.body && !d.file_id) run('UPDATE bot_drafts SET body=?, file_id=?, file_kind=?, created_at=? WHERE id=?', p.body, p.file_id, p.file_kind, Date.now(), d.id);
  else { const ex = JSON.parse(d.extra || '[]'); ex.push(p); run('UPDATE bot_drafts SET extra=?, created_at=? WHERE id=?', JSON.stringify(ex), Date.now(), d.id); }
  return draftCount(one('SELECT * FROM bot_drafts WHERE id=?', d.id));
}
const collectKb = id => kb([[{ text: '✅ خلصت، كمّل', callback_data: `cq:done:${id}` }], [{ text: '❌ إلغاء', callback_data: `cq:x:${id}` }]]);
const askWhat = (chat, id, n) => send(chat, `وصلتني ${n === 1 ? 'رسالتك' : `${n} رسايل`}. دي إيه؟`, kb([[{ text: '➕ سؤال جديد', callback_data: `cq:new:${id}` }], [{ text: '📎 تكملة لسؤال اتبعت قبل كده', callback_data: `cq:old:${id}` }], [{ text: '💬 رسالة عادية لحد', callback_data: `cq:msg:${id}` }], [{ text: '❌ إلغاء', callback_data: `cq:x:${id}` }]]));
const endKb = (label = '⏹ خلصت') => kb([[{ text: label, callback_data: 'cq:end:0' }]]);
const tkLine = t => { const l = t.lecture_id ? one('SELECT name FROM lectures WHERE id=?', t.lecture_id) : null, b = one('SELECT code FROM batches WHERE id=?', t.batch_id) || {}; return `#${t.id}${t.student ? ` · ${t.student}` : ''} · ${b.code || ''}${l ? ` · ${l.name}` : ''}`; };
// ---- doctor sends a revision by himself (picks the coordinator by name) ----
async function revStart(chat, user, tg, pend) {
  if (user.role !== 'doctor') return send(chat, 'ده للدكاترة بس.');
  const cs = require('./actions').revCoordinators(user); if (!cs.length) return send(chat, 'مفيش مسؤولين دفعات دلوقتي.');
  return send(chat, '🔁 مراجعة من عندك.\nتبعتها لمسؤول الدفعة مين؟', kb([...cs.map(c => [{ text: c.name.slice(0, 40), callback_data: `rvc:${c.id}:${pend || 0}` }]), [{ text: '❌ إلغاء', callback_data: 'rvq:0' }]]));
}
async function revCreate(chat, user, tg, d, name) {
  endFlow(tg);
  try {
    const r = await require('./actions').doctorRevision(user, { coordinator_id: d.c, name });
    await send(chat, `✅ المراجعة اتسجلت #${r.id} «${name || 'مراجعة'}» ووصلت لـ ${r.coordinator}.\nابعت فيديو المراجعة و${L.fileLbl()} هنا، واختار «#${r.id}».`);
    const p = d.pend && one('SELECT * FROM bot_pending WHERE id=? AND tg_id=?', d.pend, String(tg));
    if (p) { const { ls, kb: k } = pickKeyboard(user.id, p.kind, p.id); if (ls.length) return send(chat, `والـ${p.kind === 'video' ? 'فيديو' : ' ملف'} اللي بعته قبل كده يخص أنهي محاضرة؟`, { reply_markup: k }); }
  } catch (e) { return send(chat, e.message); }
}
async function onRevCallback(q, from, chat) {
  const user = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!user) return ans(q);
  const [k, a, b] = q.data.split(':');
  if (k === 'rvq') { endFlow(from); await ans(q); return editMsg(q, 'اتلغى.'); }
  if (k === 'rvs') { await ans(q); return revStart(chat, user, from, Number(a)); }
  if (k === 'rvc') { if (user.role !== 'doctor') return ans(q, 'مش مسموح'); const c = one("SELECT name FROM users WHERE id=? AND role='coordinator'", Number(a)); if (!c) return ans(q, 'مش موجود'); await ans(q);
    setFlow(from, 'rev', 'name', { c: Number(a), pend: Number(b) || null });
    return editMsg(q, `لـ ${c.name} ✓`).then(() => send(chat, 'اكتب اسم المراجعة (مثلاً: مراجعة القلب)، أو دوس تخطّي:', kb([[{ text: 'تخطّي', callback_data: 'rvn:0' }]]))); }
  if (k === 'rvn') { const fl = one("SELECT * FROM bot_flows WHERE tg_id=? AND kind='rev'", from); if (!fl) return ans(q, 'انتهت، ابدأ تاني'); await ans(q); await editMsg(q, 'تمام.'); return revCreate(chat, user, from, JSON.parse(fl.data || '{}'), null); }
  const l = one('SELECT * FROM lectures WHERE id=?', Number(a)); if (!l || !l.self_rev) return ans(q, 'مش موجودة');
  if (!(user.role === 'admin' || (['coordinator', 'supervisor'].includes(user.role) && inScope(user, l.batch_id)))) return ans(q, 'مش مسموح');
  if (k === 'rvb') { const bs = all('SELECT b.id, b.code FROM batches b WHERE b.coordinator_id=? AND b.active=1 ORDER BY b.code', l.coordinator_id); await ans(q);
    return send(chat, `المراجعة #${l.id} تبع أنهي دفعة؟`, kb(pairs(bs.map(x => ({ text: `${x.id === l.batch_id ? '✅ ' : ''}${x.code}`, callback_data: `rvbs:${l.id}:${x.id}` }))))); }
  if (k === 'rvbs') { if (l.settlement_id) return ans(q, 'اتحاسبت خلاص'); const bb = one('SELECT id, code FROM batches WHERE id=? AND coordinator_id=?', Number(b), l.coordinator_id); if (!bb) return ans(q, 'مش مسموح');
    run('UPDATE lectures SET batch_id=? WHERE id=?', bb.id, l.id); await ans(q, 'اتغيرت ✓'); return editMsg(q, `المراجعة #${l.id} بقت على دفعة ${bb.code} ✓`); }
  if (k === 'rvx') { try { await require('./actions').cancelLecture(user, l); await ans(q, 'اتمسحت'); return editMsg(q, `❌ المراجعة #${l.id} اتمسحت، والدكتور وصله إنها مش مطلوبة.`); } catch (e) { return ans(q, e.message); } }
  return ans(q);
}
async function notifySelfRev(l) {
  const c = one('SELECT tg_id FROM users WHERE id=?', l.coordinator_id) || {}, d = one('SELECT name FROM users WHERE id=?', l.doctor_id) || {}, b = one('SELECT code FROM batches WHERE id=?', l.batch_id) || {};
  if (!c.tg_id) return;
  const many = one('SELECT COUNT(*) n FROM batches WHERE coordinator_id=? AND active=1', l.coordinator_id).n > 1;
  await send(c.tg_id, `🔁 ${d.name} بعت مراجعة من عنده #${l.id}\n«${l.name}» · دفعة ${b.code || ''} · سعرها ${money(l.price)}\n\nهيوصلك الفيديو و${L.fileLbl()} أول ما يسلّمهم، واعتمدها ورفعها زي العادي.`, kb([...(many ? [[{ text: '🔁 غيّر الدفعة', callback_data: `rvb:${l.id}` }]] : []), [{ text: '❌ مش مطلوبة، امسحها', callback_data: `rvx:${l.id}` }]]));
}
// ---- open threads (v2.12) ----
const TH = () => require('./threads');
const tkFull = t => { const parts = one('SELECT COUNT(*) n FROM ticket_parts WHERE ticket_id=?', t.id).n; return `${t.kind === 'problem' ? (t.to_sup ? '📣 شكوى' : '⚠️ مشكلة') : '❓ سؤال'} #${t.id}\n${tkHead(t)}\n\n${String(t.body).slice(0, 900)}${parts ? `\n(+${parts} ${parts === 1 ? 'رسالة' : 'رسايل'} زيادة)` : ''}${t.att_file_id || t.att_path ? '\n📎 فيه مرفق' : ''}`; };
function pauseTicket(t, user) {
  if (t.paused_at) return { ok: false, msg: 'واقف أصلًا' };
  run('UPDATE tickets SET paused_at=?, paused_by=?, pause_reminded_at=NULL WHERE id=?', Date.now(), user.id, t.id); audit(user.id, 'ticket_pause', { id: t.id });
  return { ok: true, msg: `⏸ ${t.kind === 'problem' ? 'المشكلة' : 'السؤال'} #${t.id} واقف مؤقتًا لحد ما الطالب يرد. التأخير مش بيتحسب على حد.` };
}
// the paused time is taken out of every clock (doctor, batch follower, customer service) by moving the start times forward
function resumeTicket(t, user) {
  if (!t.paused_at) return { ok: false, msg: 'مش واقف' };
  const dur = Math.max(0, Date.now() - t.paused_at);
  run(`UPDATE tickets SET paused_at=NULL, paused_by=NULL, pause_total=COALESCE(pause_total,0)+?,
    created_at=CASE WHEN sent_doctor_at IS NULL AND reply_at IS NULL THEN created_at+? ELSE created_at END,
    sent_doctor_at=CASE WHEN sent_doctor_at IS NOT NULL AND reply_at IS NULL THEN sent_doctor_at+? ELSE sent_doctor_at END,
    returned_at=CASE WHEN returned_at IS NOT NULL AND delivered_at IS NULL THEN returned_at+? ELSE returned_at END, cs_reminded_at=NULL WHERE id=?`, dur, dur, dur, dur, t.id);
  audit(user.id, 'ticket_resume', { id: t.id, minutes: Math.round(dur / 60e3) });
  return { ok: true, msg: `▶️ #${t.id} اتكمّل (كان واقف ${L.fmtDur(dur)}).` };
}
// v2.46.2 search by code: the whole question / problem (what was sent first, who, where it is now, the reply), with a button to open it
const codeOf = t => { const m = /^\s*(?:(?:سؤال|السؤال|مشكلة|المشكلة|مشكله|كود|رقم|تذكرة)\s*)?#?\s*([0-9٠-٩]{1,6})\s*$/.exec(String(t || '')); return m ? Number(L.toEn(m[1])) : null; };
function ticketCard(user, id) {
  const t = one('SELECT * FROM tickets WHERE id=?', id); if (!t) return null;
  const ids = L.batchIds(user), ok = (user.role !== 'doctor' && (!ids || ids.includes(t.batch_id)) && !(t.to_sup && user.role === 'coordinator')) || (user.role === 'doctor' && t.doctor_id === user.id && !!t.sent_doctor_at);
  if (!ok) return user.role === 'doctor' ? null : { text: `#${id} مش من شغلك.` };
  const by = one('SELECT name FROM users WHERE id=?', t.created_by) || {}, dc = t.doctor_id ? one('SELECT name FROM users WHERE id=?', t.doctor_id) || {} : {}, f = x => x ? new Date(x).toLocaleString('en-GB', { timeZone: 'Africa/Cairo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  const st = t.closed_at ? '✅ اتقفلت' : t.delivered_at ? '✅ الرد وصل للطالب' : t.returned_at || t.reply_at ? '📨 الرد جاهز، مستني يتبعت للطالب' : t.sent_doctor_at ? `⏳ عند ${user.role === 'doctor' ? 'حضرتك' : dc.name || 'الدكتور'} مستني الرد` : '⏳ لسه ماتبعتش';
  let parts = []; try { parts = all('SELECT body FROM ticket_parts WHERE ticket_id=? AND body IS NOT NULL ORDER BY id', t.id).map(x => x.body).filter(Boolean); } catch { /* no parts table */ }
  const body = [t.body, ...parts].join('\n➕ ').slice(0, 2500);
  const head = user.role === 'doctor' ? `${t.kind === 'problem' ? 'مشكلة' : 'سؤال'} #${t.id}` : `${t.kind === 'problem' ? '🛠 مشكلة' : '❓ سؤال'} #${t.id}\n${tkHead(t)}\nبعته: ${by.name || '—'} · ${f(t.created_at)}`;
  return { text: `${head}\n\n${body}\n\n${st}${t.reply ? `\n\nالرد: ${String(t.reply).slice(0, 1500)}` : ''}`, kb: user.role === 'doctor' ? {} : kb([[{ text: `📂 افتح #${t.id}`, callback_data: `tho:t${t.id}` }]]) };
}
async function openThread(chat, user, tg, key) {
  TH().markSeen(user.id, key);
  if (key[0] === 'c') {
    const o = one('SELECT * FROM users WHERE id=? AND active=1', Number(key.slice(1))); if (!o) return TH().refresh(user, { text: 'الشخص ده مش متاح.' });
    setFlow(tg, 'th', 'chat', { key });
    run('UPDATE messages SET read_at=? WHERE from_id=? AND to_id=? AND read_at IS NULL', Date.now(), o.id, user.id);
    const last = all("SELECT * FROM messages WHERE ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?)) AND body NOT LIKE ? ORDER BY id DESC LIMIT 4", user.id, o.id, o.id, user.id, '[بخصوص السؤال #%').reverse();
    await send(chat, `💬 محادثة مع ${o.name} (${RN[o.role] || ''})\n\n${last.map(x => `${x.from_id === user.id ? 'إنت' : o.name.split(' ')[0]}: ${x.body || (x.file_kind ? '[ملف/ريكورد]' : '')}`).join('\n') || 'لسه مفيش رسايل.'}`, kb([[{ text: '⏹ اقفل المحادثة', callback_data: `thx:${o.id}` }]]));
    return TH().refresh(user, { text: `✍️ إنت دلوقتي في محادثة مع ${o.name}. أي حاجة تكتبها هتروحله.` });
  }
  const t = one('SELECT * FROM tickets WHERE id=?', Number(key.slice(1)));
  if (!t || t.closed_at) return TH().refresh(user, { text: 'الحاجة دي اتقفلت خلاص.' });
  setFlow(tg, 'th', 'ticket', { key });
  const cs = ['cs', 'admin'].includes(user.role) && !canCoordT(user, t), rows = [], who = TH().holderName(t);
  let txt = tkFull(t), hint = '';
  if (cs) {
    if (t.returned_at) {
      txt += `\n\n✅ ${t.kind === 'problem' ? 'اتحلت' : 'الرد'}: ${t.reply || ''}${t.reply_file_id ? '\n(الرد الصوتي/الملف تحت)' : ''}`;
      rows.push([{ text: '✅ اتبعت للطالب', callback_data: `tc:${t.id}` }], [{ text: t.kind === 'problem' ? '↩️ لسه موجودة' : '↩️ الطالب لسه مش فاهم', callback_data: `tn:${t.id}` }]);
      if (t.reply && String(t.reply).length <= 256) rows.push([{ text: '📋 انسخ الرد', copy_text: { text: String(t.reply) } }]);
      hint = 'الرد جاهز. ابعته للطالب ودوس «✅ اتبعت للطالب».';
    } else {
      txt += `\n\n⏳ عند ${who}`;
      const hid = t.sent_doctor_at && t.doctor_id && !t.reply_at ? t.doctor_id : (one(`SELECT ${t.to_sup ? 'supervisor_id' : 'coordinator_id'} id FROM batches WHERE id=?`, t.batch_id) || {}).id;
      if (hid) rows.push([{ text: `💬 استفسار من ${who}`.slice(0, 40), callback_data: `tkq:${t.id}:${hid}` }]);
      hint = `أي رسالة تبعتها دلوقتي هتتضاف على #${t.id}.`;
    }
  } else if (user.role === 'doctor') {
    hint = `اكتب ردك على #${t.id} هنا، أو سجّله ريكورد.`;
  } else {
    if (t.kind === 'problem') { rows.push([{ text: '✅ اتحلت', callback_data: `tp:${t.id}` }]); hint = `اللي تكتبه هنا هيروح لخدمة العملاء بخصوص #${t.id}. ولما تتحل دوس «✅ اتحلت».`; }
    else if (t.sent_doctor_at && t.doctor_id) { txt += `\n\n📤 مع ${who}`; rows.push([{ text: `💬 كلّم ${who}`.slice(0, 40), callback_data: `tkq:${t.id}:${t.doctor_id}` }]); hint = `السؤال مع ${who}. أي حاجة تكتبها هنا هتروحله بخصوص #${t.id}.`; }
    else {
      const docs = [];
      if (t.lecture_id) { const d = one('SELECT u.id, u.name FROM lectures l JOIN users u ON u.id=l.doctor_id WHERE l.id=?', t.lecture_id); if (d) docs.push(d); }
      for (const d of all("SELECT DISTINCT u.id, u.name FROM lectures l JOIN users u ON u.id=l.doctor_id WHERE l.batch_id=? AND u.active=1 ORDER BY l.sent_at DESC LIMIT 6", t.batch_id)) if (!docs.some(x => x.id === d.id)) docs.push(d);
      for (let i = 0; i < docs.length; i += 2) rows.push(docs.slice(i, i + 2).map(d => ({ text: `👨‍⚕️ ابعته لـ ${d.name}`.slice(0, 40), callback_data: `td:${t.id}:${d.id}` })));
      hint = `اكتب ردك على #${t.id} هنا (أو ريكورد)، أو ابعته لدكتور من الزراير.`;
    }
    rows.push([{ text: '💬 اسأل خدمة العملاء', callback_data: `tkq:${t.id}:${t.created_by}` }]);
  }
  if (t.att_file_id || t.att_path || one('SELECT 1 FROM ticket_parts WHERE ticket_id=? AND (file_id IS NOT NULL OR path IS NOT NULL)', t.id)) rows.push([{ text: '📎 ابعتلي المرفقات', callback_data: `thf:${t.id}` }]);
  if (cs) { // v2.41 pause while waiting for the student + «خلصت» to move on to the next one
    if (t.paused_at) { txt += `\n\n⏸ واقف مؤقتًا من ${L.fmtDur(Date.now() - t.paused_at)} (مستني الطالب)`; rows.push([{ text: '▶️ الطالب رد، كمّل', callback_data: `tpb:${t.id}` }]); }
    else rows.push([{ text: '⏸ إيقاف مؤقت (مستني الطالب)', callback_data: `tpa:${t.id}` }]);
    rows.push([{ text: '✅ خلصت، اللي بعده', callback_data: 'cq:end:0' }]);
  }
  await send(chat, txt, rows.length ? kb(rows) : {});
  if (cs && t.returned_at && t.reply_file_id) await sendByKind(chat, t.reply_kind, t.reply_file_id, `رد على #${t.id}`);
  return TH().refresh(user, { text: `✍️ إنت دلوقتي في #${t.id}. ${hint}` });
}
const canCoordT = (u, t) => u.role === 'admin' && one('SELECT 1 FROM batches WHERE id=? AND (coordinator_id=? OR supervisor_id=?)', t.batch_id, u.id, u.id);
async function newThing(chat, user, tg) {
  endFlow(tg);
  const rows = [];
  if (['cs', 'admin'].includes(user.role)) rows.push([{ text: '❓ سؤال طالب / ⚠️ مشكلة', callback_data: 'mn:newq' }]);
  if (['admin', 'coordinator', 'supervisor'].includes(user.role)) rows.push([{ text: '🎬 محاضرة جديدة', callback_data: 'mn:new' }], [{ text: '🗃 ملفات السنة اللي فاتت', callback_data: 'mn:oldy' }]);
  if (user.role === 'doctor') rows.push([{ text: '🔁 مراجعة من عندي', callback_data: 'mn:rev' }]);
  rows.push([{ text: '💬 رسالة لحد', callback_data: 'mn:msg' }]);
  return send(chat, 'هتفتح إيه جديد؟', kb(rows));
}
async function allOpen(chat, user) {
  const its = TH().openFor(user); if (!its.length) return TH().refresh(user, { text: 'مفيش حاجة مفتوحة عندك ✓' });
  return send(chat, `📂 كل المفتوح عندك (${its.length}):`, kb(its.slice(0, 30).map(x => [{ text: x.label.slice(0, 60), callback_data: `tho:${x.key}` }])));
}
// v2.22 a closed question/problem opened again as it was (closed by mistake, or auto-closed): question → back to «ابعت للطالب», problem → open again
const reopenKb = id => kb([[{ text: '🔓 افتحه تاني', callback_data: `tro:${id}` }]]);
async function reopenOpen(t, user) {
  if (!t.closed_at) return { ok: false, msg: `#${t.id} مفتوح أصلًا` };
  run('UPDATE tickets SET closed_at=NULL, closed_by=NULL, delivered_at=NULL, delivered_by=NULL, auto_closed=0, cs_reminded_at=NULL, resolution=NULL, reopen_count=reopen_count+1 WHERE id=?', t.id);
  if (t.kind === 'problem' && t.reply && /^اتحلت \(/.test(t.reply)) run('UPDATE tickets SET reply=NULL, replied_by=NULL WHERE id=?', t.id);
  audit(user.id, 'ticket_reopen_open', { id: t.id });
  const nt = one('SELECT * FROM tickets WHERE id=?', t.id), what = t.kind === 'problem' ? 'المشكلة' : 'السؤال';
  const who = new Set(all("SELECT tg_id FROM users WHERE role='cs' AND active=1 AND tg_id IS NOT NULL").map(x => String(x.tg_id)));
  if (t.kind === 'problem') { const c = one(`SELECT u.tg_id FROM batches b JOIN users u ON u.id=b.${t.to_sup ? 'supervisor_id' : 'coordinator_id'} WHERE b.id=?`, t.batch_id); if (c && c.tg_id) who.add(String(c.tg_id)); }
  who.delete(String(user.tg_id || ''));
  for (const id of who) await send(id, `🔓 ${what} #${t.id}${t.student ? ` (${t.student})` : ''} اتفتح تاني (${user.name}).${t.kind === 'question' && nt.returned_at ? ' الرد جاهز، ابعته للطالب.' : ''}`);
  try { await TH().touchTicket(t.id); } catch {}
  return { ok: true, msg: `🔓 ${what} #${t.id} اتفتح تاني ✓${t.kind === 'question' && nt.returned_at ? ' ورجع عند «ابعت للطالب».' : ''}` };
}
// the student still doesn't get it (or the problem is still there): back to whoever answered, same code
async function reopenTicket(t, user, part) {
  if (t.reply_at || t.closed_at) {
    if (t.reply) run('INSERT INTO ticket_parts(ticket_id,body,file_id,file_kind,by,created_at) VALUES(?,?,?,?,?,?)', t.id, `↩️ الرد اللي اتبعت قبل كده: ${t.reply}`, t.reply_file_id || null, t.reply_file_id ? t.reply_kind : null, t.replied_by || t.doctor_id || user.id, Date.now() - 1);
    run('UPDATE tickets SET reply=NULL, reply_at=NULL, reply_file_id=NULL, reply_kind=NULL, returned_at=NULL, returned_by=NULL, cr_msg_id=NULL, delivered_at=NULL, delivered_by=NULL, closed_at=NULL, closed_by=NULL, cs_reminded_at=NULL, reopen_count=reopen_count+1 WHERE id=?', t.id);
    t = one('SELECT * FROM tickets WHERE id=?', t.id);
    const h = t.sent_doctor_at && t.doctor_id ? one('SELECT tg_id FROM users WHERE id=?', t.doctor_id) : one(`SELECT u.tg_id FROM batches b JOIN users u ON u.id=b.${t.to_sup ? 'supervisor_id' : 'coordinator_id'} WHERE b.id=?`, t.batch_id);
    if (h && h.tg_id) await send(h.tg_id, `↩️ ${t.kind === 'problem' ? 'المشكلة' : 'السؤال'} #${t.id} رجعلك: ${t.kind === 'problem' ? 'لسه موجودة' : 'الطالب لسه مش فاهم'}${t.student ? ` (${t.student})` : ''}. افتحه من تحت.`);
    audit(user.id, 'ticket_reopen', { id: t.id });
  }
  const r = await addPart(t, user, part);
  await TH().touchTicket(t.id);
  return r;
}
async function onThreadCallback(q, from, chat) {
  const user = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!user) return ans(q);
  const [k, a] = q.data.split(':');
  if (k === 'tho') { await ans(q); return openThread(chat, user, from, a); }
  if (k === 'thx') { TH().closeChat(user, Number(a)); endFlow(from); await ans(q, 'اتقفلت ✓'); await editMsg(q, '⏹ المحادثة اتقفلت.'); const o = one('SELECT * FROM users WHERE id=?', Number(a)); await TH().refreshIds([user.id, o && o.id]); return; }
  const t = one('SELECT * FROM tickets WHERE id=?', Number(a)); if (!t) return ans(q, 'مش موجود');
  if (k === 'thf') { await ans(q); await sendAtt(chat, t, `مرفق #${t.id}`); return sendParts(chat, t, null, false); }
  // v2.41 customer service pauses a question while waiting for the student (the wait isn't counted on anyone), then resumes it
  if (k === 'tpa' || k === 'tpb') {
    if (!['cs', 'admin'].includes(user.role)) return ans(q, 'الإيقاف المؤقت لخدمة العملاء بس');
    if (t.closed_at) return ans(q, 'اتقفل خلاص');
    const r = k === 'tpa' ? pauseTicket(t, user) : resumeTicket(t, user); await ans(q, r.msg); if (!r.ok) return null;
    await editMsg(q, r.msg); await TH().touchTicket(t.id);
    if (k === 'tpb') { setFlow(from, 'th', 'followup', { key: 't' + t.id, followup: 1 }); return send(chat, `▶️ السؤال #${t.id} اتكمّل. ابعت رد الطالب دلوقتي (نص أو ريكورد) وهيرجع بنفس الكود، ولما تخلص دوس «✅ خلصت».`, endKb('✅ خلصت')); }
    endFlow(from); return TH().refresh(user, { text: `⏸ #${t.id} واقف لحد ما الطالب يرد. هفكّرك بعد ${Number(setting('pause_remind_hours') || 24)} ساعة لو لسه.` });
  }
  if (k === 'tn') {
    if (!['cs', 'admin'].includes(user.role)) return ans(q, 'مش مسموح');
    if (!t.reply_at && !t.closed_at) return ans(q, 'لسه مترد عليهوش');
    if (t.closed_at && t.closed_at < Date.now() - 3 * L.DAY) return ans(q, 'اتقفل من أكتر من 3 أيام، افتح سؤال جديد');
    await ans(q); setFlow(from, 'th', 'followup', { key: 't' + t.id, followup: 1 });
    return send(chat, `↩️ اكتب ${t.kind === 'problem' ? 'اللي الطالب قاله إن المشكلة لسه موجودة' : 'استفسار الطالب الجديد'} (نص أو ريكورد)، وهيرجع بنفس الكود #${t.id}:`);
  }
  return ans(q);
}
async function onThreadInput(d, m, user, chat, tg, text, mc) {
  const part = { body: text || m.caption || null, file_id: mc ? mc[1] : null, file_kind: mc ? mc[0] : null };
  if (!part.body && !part.file_id) return false;
  setFlow(tg, 'th', d.followup ? 'ticket' : (d.key[0] === 'c' ? 'chat' : 'ticket'), { key: d.key });
  if (d.key[0] === 'c') {
    const o = one('SELECT * FROM users WHERE id=? AND active=1', Number(d.key.slice(1))); if (!o) { endFlow(tg); return send(chat, 'الشخص ده مش متاح.'); }
    const r = await require('./actions').sendChat(user, o, { body: part.body || '', file: part.file_id ? { file_id: part.file_id, kind: part.file_kind } : null });
    run('DELETE FROM chat_state WHERE a=? AND b=?', Math.min(user.id, o.id), Math.max(user.id, o.id));
    return send(chat, r.delivered ? `↗️ لـ ${o.name} ✓` : `↗️ اتسجلت لـ ${o.name} (مش رابط البوت، هيشوفها في اللوحة)`);
  }
  let t = one('SELECT * FROM tickets WHERE id=?', Number(d.key.slice(1)));
  if (!t || (t.closed_at && !d.followup)) { endFlow(tg); return TH().refresh(user, { text: 'الحاجة دي اتقفلت خلاص. اختار من تحت.' }); }
  const csSide = ['cs', 'admin'].includes(user.role) && !canCoordT(user, t);
  if (csSide) {
    if (d.followup || !t.reply_at) { const r = await reopenTicket(t, user, part); if (r && r.ok === false) { endFlow(tg); return send(chat, r.msg); }
      // v2.41 everything after this stays on the same question until «✅ خلصت» (then the next one shows)
      return send(chat, `${d.followup ? `↩️ رجع بنفس الكود #${t.id} ✓` : `📎 اتضافت على #${t.id} ✓`}\nأي رسالة تبعتها دلوقتي هتتضاف على نفس السؤال. لما تخلص دوس «✅ خلصت».`, endKb('✅ خلصت')); }
    return send(chat, `الرد على #${t.id} وصل خلاص. لو الطالب لسه مش فاهم، دوس «↩️ الطالب لسه مش فاهم» من الكارت فوق.`, kb([[{ text: '↩️ الطالب لسه مش فاهم', callback_data: `tn:${t.id}` }], [{ text: '✅ اتبعت للطالب', callback_data: `tc:${t.id}` }]]));
  }
  if (user.role === 'doctor') {
    if (t.doctor_id !== user.id || t.reply_at) { endFlow(tg); return send(chat, 'السؤال ده مش مستني رد منك.'); }
    endFlow(tg); return askReplyKind(chat, user, t, part, 'doctor'); // v2.46.24 final or sub
  }
  if (!(user.role === 'admin' || one('SELECT 1 FROM batches WHERE id=? AND (coordinator_id=? OR supervisor_id=?)', t.batch_id, user.id, user.id))) { endFlow(tg); return send(chat, 'مش مسموح.'); }
  if (t.kind === 'question' && !t.reply_at && !(t.sent_doctor_at && t.doctor_id)) { endFlow(tg); return askReplyKind(chat, user, t, part, 'staff'); } // v2.46.24 final or sub
  const to = one('SELECT * FROM users WHERE id=? AND active=1', t.sent_doctor_at && t.doctor_id && t.kind === 'question' ? t.doctor_id : t.created_by);
  if (!to) return send(chat, 'مش لاقي اللي أبعتله.');
  await tkMessage(user, to, t, part); return send(chat, `↗️ اتبعتت لـ ${to.name} بخصوص #${t.id} ✓`);
}
async function onTkqCallback(q, from, chat) {
  const user = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!user) return ans(q);
  const [, a, b] = q.data.split(':'), t = one('SELECT * FROM tickets WHERE id=?', Number(a)), to = one('SELECT * FROM users WHERE id=? AND active=1', Number(b));
  if (!t || !to) return ans(q, 'مش موجود');
  const mineCs = ['cs', 'admin'].includes(user.role), mineCo = user.role === 'admin' || one('SELECT 1 FROM batches WHERE id=? AND (coordinator_id=? OR supervisor_id=?)', t.batch_id, user.id, user.id);
  if (!(mineCs || mineCo) || !require('./actions').canChat(user, to)) return ans(q, 'مش مسموح');
  await ans(q); setFlow(from, 'tkq', 'text', { t: t.id, to: to.id });
  return send(chat, `💬 بتكلم ${to.name} بخصوص السؤال ${tkLine(t)}\nاكتب رسالتك (نص أو ريكورد أو صورة أو ملف). كل رسايلك هتوصله بنفس الكود لحد ما تدوس «⏹ خلصت».`, endKb('⏹ خلصت'));
}
async function onCsCallback(q, from, chat) {
  const user = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!user) return ans(q);
  const [, a, b, c] = q.data.split(':');
  if (a === 'end') { endFlow(from); await ans(q, 'تمام ✓'); await editMsg(q, '✅ خلصت. الرسايل الجاية هتبقى سؤال جديد.'); if (['cs', 'admin'].includes(user.role)) { try { return await TH().refresh(user, { text: '⬇️ اللي بعده:' }); } catch { /* */ } } return null; }
  const dr = one('SELECT * FROM bot_drafts WHERE id=? AND tg_id=?', Number(b), from); if (!dr) return ans(q, 'الطلب ده انتهى');
  await ans(q);
  if (a === 'x') { run('DELETE FROM bot_drafts WHERE id=?', dr.id); return editMsg(q, '❌ اتلغى. محدش وصله حاجة.'); }
  if (a === 'new') { run("UPDATE bot_drafts SET stage='collect' WHERE id=?", dr.id); const n = draftCount(dr); return editMsg(q, '➕ سؤال جديد.').then(() => send(chat, `📝 بجمّع رسايل السؤال الجديد (${n} ${n === 1 ? 'رسالة' : 'رسايل'}).\nلو الطالب بعت رسايل تانية لنفس السؤال ابعتها هنا، ولما تخلص دوس «✅ خلصت».`, collectKb(dr.id))); }
  if (a === 'done') {
    if (!draftCount(dr)) return send(chat, 'لسه مبعتش أي رسالة للسؤال. ابعتها الأول.', collectKb(dr.id));
    run("UPDATE bot_drafts SET stage='kind' WHERE id=?", dr.id);
    return editMsg(q, `✅ السؤال فيه ${draftCount(dr)} ${draftCount(dr) === 1 ? 'رسالة' : 'رسايل'}.`).then(() => send(chat, 'ده سؤال لدكتور ولا مشكلة؟', kb([[{ text: 'سؤال لدكتور', callback_data: `k:${dr.id}:question` }, { text: 'مشكلة', callback_data: `k:${dr.id}:problem` }], [{ text: '❌ إلغاء', callback_data: `cq:x:${dr.id}` }]])));
  }
  if (a === 'hold' || a === 'drop') {
    const h = dr.hold ? JSON.parse(dr.hold) : null; run('UPDATE bot_drafts SET hold=NULL WHERE id=?', dr.id);
    if (a === 'drop' || !h) return editMsg(q, '↩️ سبتها. كمّل تسجيل السؤال من الأزرار اللي فوق، وبعدين ابعتها تاني.');
    const n = draftAdd(dr, h); return editMsg(q, `➕ اتضافت على السؤال اللي بتسجله (${n} رسايل). كمّل من الأزرار اللي فوق.`);
  }
  if (a === 'old') {
    const mine = all('SELECT * FROM tickets WHERE created_by=? AND reply_at IS NULL AND closed_at IS NULL ORDER BY id DESC LIMIT 12', user.id);
    const ts = mine.length ? mine : all("SELECT * FROM tickets WHERE reply_at IS NULL AND closed_at IS NULL AND created_by IN (SELECT id FROM users WHERE role IN ('cs','admin')) ORDER BY id DESC LIMIT 12");
    if (!ts.length) return send(chat, 'مفيش أسئلة مفتوحة مستنية رد. لو دي حاجة جديدة اختار «سؤال جديد».', kb([[{ text: '➕ سؤال جديد', callback_data: `cq:new:${dr.id}` }], [{ text: '❌ إلغاء', callback_data: `cq:x:${dr.id}` }]]));
    return editMsg(q, '📎 تكملة لسؤال قديم.').then(() => send(chat, 'تكملة لأنهي سؤال؟', kb([...ts.map(t => [{ text: tkLine(t).slice(0, 60), callback_data: `cq:to:${dr.id}:${t.id}` }]), [{ text: '⬅️ رجوع', callback_data: `cq:back:${dr.id}` }]])));
  }
  if (a === 'back') { run("UPDATE bot_drafts SET stage='inbox' WHERE id=?", dr.id); return editMsg(q, '⬅️').then(() => askWhat(chat, dr.id, draftCount(dr))); }
  if (a === 'to') {
    const t = one('SELECT * FROM tickets WHERE id=?', Number(c)); if (!t) return send(chat, 'السؤال مش موجود.');
    const parts = [{ body: dr.body, file_id: dr.file_id, file_kind: dr.file_kind }, ...JSON.parse(dr.extra || '[]')].filter(p => p.body || p.file_id);
    let r = { ok: true }; for (const p of parts) { r = await addPart(t, user, p); if (r.ok === false) break; }
    run('DELETE FROM bot_drafts WHERE id=?', dr.id); if (r.ok === false) return editMsg(q, r.msg);
    setFlow(from, 'addto', 'add', { t: t.id });
    return editMsg(q, `📎 اتضافت على السؤال ${tkLine(t)} ✓ (${parts.length} ${parts.length === 1 ? 'رسالة' : 'رسايل'})`).then(() => send(chat, `أي رسالة تبعتها دلوقتي هتتضاف على السؤال #${t.id}، لحد ما تدوس «✅ خلصت».`, endKb('✅ خلصت')));
  }
  if (a === 'msg') { run("UPDATE bot_drafts SET stage='msgpick' WHERE id=?", dr.id); await editMsg(q, '💬 رسالة عادية.'); return chatPicker(chat, user); }
}
// message about a specific question, between the coordinator/supervisor and customer service
async function tkMessage(from, to, t, content) {
  const head = `💬 ${from.name} (${RN[from.role] || ''}) بخصوص السؤال ${tkLine(t)}`;
  run('INSERT INTO messages(from_id,to_id,body,file_id,file_kind,created_at) VALUES(?,?,?,?,?,?)', from.id, to.id, `[بخصوص السؤال #${t.id}] ${content.body || ''}`.trim(), content.file_id || null, content.file_kind || null, Date.now());
  if (!to.tg_id) return false;
  const k = kb([[{ text: `↩️ رد بخصوص #${t.id}`, callback_data: `tkq:${t.id}:${from.id}` }]]);
  if (content.file_id) { await send(to.tg_id, head); await sendByKind(to.tg_id, content.file_kind, content.file_id, (content.body || '').slice(0, 1000), k); }
  else await send(to.tg_id, `${head}\n\n${content.body}`, k);
  await require('./threads').refreshIds([to.id]);
  return true;
}
async function onTicketCallback(q, from, chat) {
  const user = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!user) return ans(q);
  const [k, a, b] = q.data.split(':'); const n = Date.now();
  if (['k', 'tb', 'tl', 'tto', 'tps', 'ts', 'tg', 'tga', 'tq', 'tqs', 'tpr', 'tdl'].includes(k)) {
    if (!['cs', 'admin'].includes(user.role)) return ans(q, 'مش مسموح');
    const dr = one('SELECT * FROM bot_drafts WHERE id=? AND tg_id=?', Number(a), from); if (!dr) return ans(q, 'الطلب ده انتهى، ابعت السؤال تاني');
    if (k === 'k') {
      run('UPDATE bot_drafts SET kind=? WHERE id=?', b === 'problem' ? 'problem' : 'question', dr.id);
      const bs = all('SELECT b.id, b.code, u.name uni, b.year FROM batches b JOIN universities u ON u.id=b.university_id WHERE b.active=1 ORDER BY u.code, b.code');
      const rows = []; for (let i = 0; i < bs.length; i += 2) rows.push(bs.slice(i, i + 2).map(x => ({ text: `${x.code} · ${x.uni.replace('جامعة ', '')} ${x.year.replace('سنة ', '')}`.slice(0, 40), callback_data: `tb:${dr.id}:${x.id}` })));
      await ans(q); return editMsg(q, 'أنهي دفعة؟').then(() => send(chat, 'اختار الدفعة:', { reply_markup: { inline_keyboard: rows } }));
    }
    if (k === 'tb') {
      run('UPDATE bot_drafts SET batch_id=? WHERE id=?', Number(b), dr.id); await ans(q);
      if (dr.kind === 'problem') return editMsg(q, 'تمام.').then(() => send(chat, 'المشكلة تروح لمين؟', { reply_markup: { inline_keyboard: [[{ text: 'مسؤول الدفعة', callback_data: `tps:${dr.id}:c` }], [{ text: '📣 مشرف الدفعة (شكوى)', callback_data: `tps:${dr.id}:s` }]] } }));
      const ls = all('SELECT id, name FROM lectures WHERE batch_id=? ORDER BY sent_at DESC LIMIT 10', Number(b));
      let sd = []; try { sd = require('./autocoord').subjectDoctors(Number(b)).slice(0, 8); } catch (e) { console.error('subject doctors', e.message); } // v2.46.24 the main doctor of each running subject (and the backup)
      const sdRows = sd.map(x => [x.main && { text: `⭐ ${x.subject}: ${x.main.name}`.slice(0, 60), callback_data: `tqs:${dr.id}:${x.main.id}:m` }, x.backup && { text: `↪️ احتياطي: ${x.backup.name}`.slice(0, 40), callback_data: `tqs:${dr.id}:${x.backup.id}:b` }].filter(Boolean));
      return editMsg(q, 'على أنهي محاضرة؟').then(() => send(chat, `${sd.length ? '📚 سؤال في مادة؟ دوس على المادة ويروح لدكتورها الأساسي على طول (⭐)، أو الاحتياطي (↪️).\nأو اختار المحاضرة:' : 'اختار المحاضرة:'}`, { reply_markup: { inline_keyboard: [...sdRows, ...ls.map(l => [{ text: `#${l.id} ${l.name}`.slice(0, 60), callback_data: `tl:${dr.id}:${l.id}` }]), [{ text: '👨‍⚕️ سؤال لدكتور (من غير محاضرة)', callback_data: `tg:${dr.id}` }], [{ text: 'مش متأكد / من غير محاضرة', callback_data: `tl:${dr.id}:0` }]] } }));
    }
    await ans(q);
    if (k === 'tg' || k === 'tga') {
      let ds = k === 'tg' ? all("SELECT DISTINCT u.id, u.name FROM lectures l JOIN users u ON u.id=l.doctor_id WHERE l.batch_id=? AND u.active=1 ORDER BY l.sent_at DESC LIMIT 15", dr.batch_id) : [];
      if (!ds.length) ds = all("SELECT id, name FROM users WHERE role='doctor' AND active=1 ORDER BY name LIMIT 60");
      const rows = []; for (let i = 0; i < ds.length; i += 2) rows.push(ds.slice(i, i + 2).map(d => ({ text: d.name.slice(0, 30), callback_data: `tq:${dr.id}:${d.id}` })));
      if (k === 'tg') rows.push([{ text: 'كل الدكاترة', callback_data: `tga:${dr.id}` }]);
      return editMsg(q, 'سؤال لأنهي دكتور؟').then(() => send(chat, k === 'tg' ? 'اختار الدكتور (اللي شرحوا للدفعة دي فوق):' : 'كل الدكاترة:', { reply_markup: { inline_keyboard: rows } }));
    }
    if (k === 'tq' || k === 'tqs') { run('UPDATE bot_drafts SET doctor_id=? WHERE id=?', Number(b), dr.id); return askStudent(q, chat, dr.id, null); } // v2.46.24 tqs = a subject's main / backup doctor
    if (k === 'tl') { const l = one('SELECT l.id, u.name FROM lectures l JOIN users u ON u.id=l.doctor_id WHERE l.id=?', Number(b));
      if (dr.kind === 'problem' || !l) return askStudent(q, chat, dr.id, Number(b) || null);
      run('UPDATE bot_drafts SET lecture_id=? WHERE id=?', l.id, dr.id);
      return editMsg(q, 'تمام.').then(() => send(chat, 'السؤال يروح لمين؟', { reply_markup: { inline_keyboard: [[{ text: `👨‍⚕️ ${l.name} على طول`, callback_data: `tto:${dr.id}:d` }], [{ text: 'مسؤول الدفعة (يرد أو يبعته)', callback_data: `tto:${dr.id}:c` }]] } })); }
    if (k === 'tps') { run('UPDATE bot_drafts SET to_sup=? WHERE id=?', b === 's' ? 1 : 0, dr.id); return askStudent(q, chat, dr.id, null); }
    if (k === 'tto') { run('UPDATE bot_drafts SET route=? WHERE id=?', b === 'c' ? 'coord' : 'doctor', dr.id); return askStudent(q, chat, dr.id, dr.lecture_id); }
    if (k === 'ts') { run('UPDATE bot_drafts SET await_student=0 WHERE id=?', dr.id); return askPriority(q, chat, dr.id); }
    if (k === 'tpr') { run('UPDATE bot_drafts SET priority=? WHERE id=?', Math.max(0, Math.min(3, Number(b) || 0)), dr.id); return askDue(q, chat, dr.id); }
    if (k === 'tdl') return createFromDraft(q, chat, user, { ...one('SELECT * FROM bot_drafts WHERE id=?', dr.id), due_hours: Number(b) || 0 });
  }
  const t = one('SELECT * FROM tickets WHERE id=?', Number(a)); if (!t) return ans(q, 'التذكرة مش موجودة');
  if (k === 'tsr') {
    const t0 = one('SELECT * FROM tickets WHERE id=?', Number(a)); if (!t0) return ans(q, 'مش موجود');
    const ok0 = user.role === 'admin' || one('SELECT 1 FROM batches WHERE id=? AND (coordinator_id=? OR supervisor_id=?)', t0.batch_id, user.id, user.id);
    if (!ok0) return ans(q, 'مش مسموح'); if (t0.reply_at) return ans(q, 'السؤال ده اترد عليه');
    await ans(q); const m0 = await send(chat, `اكتب ردك على السؤال #${t0.id} أو سجّله ريكورد (اعمل Reply على الرسالة دي):`, { reply_markup: { force_reply: true } });
    if (m0) run('UPDATE tickets SET cr_msg_id=? WHERE id=?', m0.message_id, t0.id); return;
  }
  const coordOk = user.role === 'admin' || (user.role === 'coordinator' && !t.to_sup && one('SELECT 1 FROM batches WHERE id=? AND coordinator_id=?', t.batch_id, user.id)) || (user.role === 'supervisor' && one('SELECT 1 FROM batches WHERE id=? AND supervisor_id=?', t.batch_id, user.id));
  if (k === 'td') {
    if (!coordOk) return ans(q, 'مش مسموح'); if (t.sent_doctor_at) return ans(q, 'اتبعت قبل كده');
    const d = one("SELECT id, name, tg_id FROM users WHERE id=? AND role='doctor'", Number(b)); if (!d) return ans(q, 'الدكتور مش موجود');
    if (!d.tg_id) return ans(q, `${d.name} مش رابط حسابه بالبوت`);
    run('UPDATE tickets SET doctor_id=?, sent_doctor_at=?, sent_by=? WHERE id=?', d.id, n, user.id, t.id);
    await sendTicket(one('SELECT * FROM tickets WHERE id=?', t.id)); audit(user.id, 'ticket_send_doctor', { id: t.id });
    await ans(q, 'اتبعت ✓'); return editMsg(q, `السؤال #${t.id} اتبعت لـ ${d.name} ✓\nهوصلك رده هنا أول ما يرد.`);
  }
  if (k === 'tr') {
    if (!coordOk) return ans(q, 'مش مسموح'); if (!t.reply_at) return ans(q, 'الدكتور لسه مارد'); if (t.returned_at) return ans(q, 'اترجع قبل كده');
    run('UPDATE tickets SET returned_at=?, returned_by=? WHERE id=?', n, user.id, t.id); audit(user.id, 'ticket_return', { id: t.id });
    await notifyCsReturn(one('SELECT * FROM tickets WHERE id=?', t.id));
    await ans(q, 'اترجع ✓'); return editMsg(q, `الرد على #${t.id} اترجع لخدمة العملاء ✓`);
  }
  if (k === 'tro') {
    const csOk = ['cs', 'admin'].includes(user.role); if (!(coordOk || csOk)) return ans(q, 'مش مسموح');
    const r = await reopenOpen(t, user); await ans(q, r.ok ? 'اتفتح ✓' : r.msg); if (!r.ok) return null; await editMsg(q, r.msg);
    // v2.41 customer service reopened it: what they send next goes into this same question until «✅ خلصت»
    if (csOk) { setFlow(from, 'th', 'followup', { key: 't' + t.id, followup: 1 }); return send(chat, `أي حاجة تبعتها دلوقتي هتتضاف على السؤال #${t.id} وترجع للي رد عليه بنفس الكود، لحد ما تدوس «✅ خلصت».`, endKb('✅ خلصت')); }
    return null;
  }
  if (k === 'tc') {
    if (!['cs', 'admin'].includes(user.role)) return ans(q, 'مش مسموح'); if (t.closed_at) return ans(q, 'اتقفلت قبل كده');
    run('UPDATE tickets SET delivered_at=?, delivered_by=?, closed_at=? WHERE id=?', n, user.id, n, t.id); audit(user.id, 'ticket_deliver', { id: t.id }); endFlow(from);
    await ans(q, 'اتقفلت ✓'); await editMsg(q, `✅ ${t.kind === 'problem' ? 'المشكلة' : 'السؤال'} #${t.id} اتقفل واتشال من تحت عند الكل.\nلو قفلته بالغلط أو الطالب رجع، افتحه تاني:`, reopenKb(t.id)); return require('./threads').touchTicket(t.id);
  }
  if (k === 'tp') {
    if (!(coordOk || user.role === 'cs')) return ans(q, 'مش مسموح'); if (t.closed_at) return ans(q, 'اتقفلت قبل كده');
    run('UPDATE tickets SET resolution=?, closed_at=?, closed_by=?, reply=COALESCE(reply,?), replied_by=? WHERE id=?', `اتحلت (${user.name} من البوت)`, n, user.id, `اتحلت (${user.name})`, user.id, t.id); audit(user.id, 'ticket_bot_close', { id: t.id }); endFlow(from);
    for (const c of all("SELECT tg_id FROM users WHERE role='cs' AND active=1 AND tg_id IS NOT NULL")) await send(c.tg_id, `✅ المشكلة #${t.id}${t.student ? ` (${t.student})` : ''} اتحلت (${user.name}). بلّغ الطالب.\nلو لسه موجودة دوس الزرار:`, kb([[{ text: '↩️ لسه موجودة', callback_data: `tn:${t.id}` }]]));
    await ans(q, 'اتقفلت ✓'); await editMsg(q, `✅ المشكلة #${t.id} اتحلت، وخدمة العملاء وصلها.`, reopenKb(t.id)); return require('./threads').touchTicket(t.id);
  }
  return ans(q);
}
async function askPriority(q, chat, draftId) {
  run("UPDATE bot_drafts SET stage='priority', created_at=? WHERE id=?", Date.now(), draftId);
  const kb = { inline_keyboard: [[{ text: '🔴 مهم جداً', callback_data: `tpr:${draftId}:3` }, { text: 'مهم', callback_data: `tpr:${draftId}:2` }], [{ text: 'عادي', callback_data: `tpr:${draftId}:1` }, { text: 'غير مهم', callback_data: `tpr:${draftId}:0` }]] };
  if (q) await editMsg(q, 'تمام.'); return send(chat, 'الأولوية؟ (مثلاً لو الطالب عنده امتحان قريب اختار مهم جداً)', { reply_markup: kb });
}
async function askDue(q, chat, draftId) {
  run("UPDATE bot_drafts SET stage='due', created_at=? WHERE id=?", Date.now(), draftId);
  const o = [1, 3, 6, 12, 24, 48].map(h => ({ text: `${h} ساعة`, callback_data: `tdl:${draftId}:${h}` }));
  return editMsg(q, 'تمام.').then(() => send(chat, 'عايزة الرد يرجعلك خلال قد إيه؟', { reply_markup: { inline_keyboard: [o.slice(0, 3), o.slice(3), [{ text: 'من غير مهلة', callback_data: `tdl:${draftId}:0` }]] } }));
}
// v2.16: no student name, priority or deadline any more — the ticket is created right after its route is chosen
async function askStudent(q, chat, draftId, lectureId) {
  run('UPDATE bot_drafts SET lecture_id=?, await_student=0, priority=1 WHERE id=?', lectureId, draftId);
  const dr = one('SELECT * FROM bot_drafts WHERE id=?', draftId), user = one('SELECT * FROM users WHERE tg_id=? AND active=1', String(chat));
  if (!dr || !user) return q ? ans(q) : null;
  if (q) await editMsg(q, 'تمام.').catch(() => null);
  return createFromDraft(null, chat, user, dr);
}
async function createFromDraft(q, chat, user, dr) {
  const lectureId = dr.lecture_id, n = Date.now();
  const lec = lectureId ? one('SELECT id, doctor_id FROM lectures WHERE id=? AND batch_id=?', lectureId, dr.batch_id) : null;
  const gdoc = (dr.kind || 'question') !== 'question' ? null : !lec && dr.doctor_id ? one("SELECT id, name, tg_id FROM users WHERE id=? AND role='doctor'", dr.doctor_id)
    : lec && dr.route !== 'coord' ? one('SELECT id, name, tg_id FROM users WHERE id=?', lec.doctor_id) : null;
  const body = dr.body || (dr.file_kind === 'voice' || dr.file_kind === 'audio' ? '[سؤال صوتي]' : '[سؤال مرفق]');
  const r = run('INSERT INTO tickets(id,kind,batch_id,lecture_id,doctor_id,body,student,created_by,created_at,att_file_id,att_kind,att_mime,att_name,priority,due_at,direct,sent_doctor_at,sent_by,to_sup) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', D.nextId('tickets'),
    dr.kind || 'question', dr.batch_id, lec ? lec.id : null, lec ? lec.doctor_id : gdoc ? gdoc.id : null, body, dr.student ? String(dr.student).slice(0, 120) : null, user.id, n, dr.file_id, dr.file_kind, dr.file_kind ? KIND_MIME[dr.file_kind] : null, dr.file_kind ? `${dr.file_kind}` : null,
    dr.priority ?? 1, dr.due_hours ? n + dr.due_hours * L.H : null, gdoc ? 1 : 0, gdoc ? n : null, gdoc ? user.id : null, dr.kind === 'problem' && dr.to_sup ? 1 : 0);
  run('DELETE FROM bot_drafts WHERE id=?', dr.id);
  for (const p of JSON.parse(dr.extra || '[]')) run('INSERT INTO ticket_parts(ticket_id,body,file_id,file_kind,by,created_at) VALUES(?,?,?,?,?,?)', Number(r.lastInsertRowid), p.body, p.file_id, p.file_kind, user.id, n);
  const t = one('SELECT * FROM tickets WHERE id=?', Number(r.lastInsertRowid));
  audit(user.id, 'ticket_bot_new', { id: t.id });
  const done = async msg => { msg += `\n\n📎 لو الطالب بعت حاجة زيادة على نفس السؤال: ابعتها هنا واختار «تكملة لسؤال اتبعت قبل كده» ← #${t.id}، أو اعمل Reply على الرسالة دي.`; const x = q ? await editMsg(q, msg) : await send(chat, msg); const mid = q && q.message ? q.message.message_id : x && x.message_id; if (mid) run('UPDATE tickets SET cs_msg_id=? WHERE id=?', mid, t.id); return x; };
  if (gdoc) {
    const ok = await sendTicket(t); await notifyCoordDirect(t);
    const msg = `السؤال اتسجل #${t.id} ✓\nواتبعت مباشرة لـ ${gdoc.name}${ok ? '' : ' (مش رابط البوت، هيشوفه في لوحته)'}، ومسؤول الدفعة بيتابعه.\nالرد هيوصلك هنا على طول.`;
    return done(msg);
  }
  await notifyCoordNew(t);
  const c = one(`SELECT u.name, u.tg_id FROM batches b LEFT JOIN users u ON u.id=b.${t.to_sup ? 'supervisor_id' : 'coordinator_id'} WHERE b.id=?`, t.batch_id) || {};
  const msg = `${t.kind === 'problem' ? 'المشكلة' : 'السؤال'} اتسجل #${t.id} ✓\nووصل لـ ${c.name || 'مسؤول الدفعة'}${c.tg_id ? '' : ' (مش رابط البوت، هيشوفه من اللوحة)'}.${t.kind === 'question' ? '\nهبعتلك الرد هنا أول ما يرجع.' : ''}`;
  return done(msg);
}
const transferKb = id => ({ inline_keyboard: [[{ text: 'استلمت ✓', callback_data: `rc:${id}` }, { text: 'فيه مشكلة', callback_data: `rx:${id}` }]] });
async function recordTransferProblem(tr, user, text, chat) {
  run('UPDATE transfer_msgs SET problem=?, problem_at=?, problem_wait=NULL WHERE id=?', String(text).slice(0, 1000), Date.now(), tr.id);
  audit(user.id, 'transfer_problem', { id: tr.id });
  await sendAdmin(`⚠️ ${user.name} عنده مشكلة في التحويل:\n${text}\n\nراجعها من الحسابات.`);
  return chat ? send(chat, 'المشكلة وصلت للإدارة ✓ وهيتواصلوا معاك.') : null;
}
async function confirmTransfer(tr, user) {
  run('UPDATE transfer_msgs SET confirmed_at=?, problem_wait=NULL WHERE id=?', Date.now(), tr.id);
  audit(user.id, 'transfer_confirm', { id: tr.id });
  await sendAdmin(`✓ ${user.name} أكد استلام التحويل.`);
}
async function onTransferCallback(q, from, chat) {
  const user = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!user) return ans(q);
  const [k, a] = q.data.split(':'); const tr = one('SELECT * FROM transfer_msgs WHERE id=? AND user_id=?', Number(a), user.id);
  if (!tr) return ans(q, 'مش موجود');
  if (tr.confirmed_at) return ans(q, 'اتأكد قبل كده');
  if (k === 'rc') { await confirmTransfer(tr, user); await ans(q, 'تمام ✓'); return editMsg(q, 'اتسجل إنك استلمت التحويل ✓ شكراً.'); }
  await ans(q);
  const m = await send(chat, 'اكتب المشكلة في التحويل (اعمل Reply على الرسالة دي):', { reply_markup: { force_reply: true } });
  run('UPDATE transfer_msgs SET problem_msg_id=?, problem_wait=? WHERE id=?', m ? m.message_id : null, Date.now(), tr.id);
}
async function getFileUrl(fileId) { const f = await call('getFile', { file_id: fileId }); return f ? `${TG}/file/bot${curToken()}/${f.file_path}` : null; }
async function forwardFile(chat_id, fileId, kind, caption) { return call(kind === 'video' ? 'sendVideo' : 'sendDocument', { chat_id, [kind === 'video' ? 'video' : 'document']: fileId, caption }); }

/* ================= v1.8: chats, /new, /menu ================= */
const RN = { admin: 'الإدارة', supervisor: 'مشرف', coordinator: 'مسؤول دفعة', cs: 'خدمة العملاء', doctor: 'دكتور' };
const kb = rows => ({ reply_markup: { inline_keyboard: rows } });
const pairs = btns => { const r = []; for (let i = 0; i < btns.length; i += 2) r.push(btns.slice(i, i + 2)); return r; };
const setFlow = (tg, kind, step, data, prompt) => (flowHist(tg, kind, step), run('INSERT INTO bot_flows(tg_id,kind,step,data,prompt_id,at) VALUES(?,?,?,?,?,?) ON CONFLICT(tg_id) DO UPDATE SET ptext=CASE WHEN bot_flows.step IS excluded.step AND bot_flows.kind IS excluded.kind THEN bot_flows.ptext ELSE NULL END, pmarkup=CASE WHEN bot_flows.step IS excluded.step AND bot_flows.kind IS excluded.kind THEN bot_flows.pmarkup ELSE NULL END, kind=excluded.kind, step=excluded.step, data=excluded.data, prompt_id=excluded.prompt_id, at=excluded.at', String(tg), kind, step, JSON.stringify(data || {}), prompt || null, Date.now()));
const endFlow = tg => { try { run('DELETE FROM bot_flow_hist WHERE tg_id=?', String(tg)); } catch { /* */ } return run('DELETE FROM bot_flows WHERE tg_id=?', String(tg)); };
// the step he leaves is kept (same command, another step); another command starts a new history
function flowHist(tg, kind, step) { try { const c = one('SELECT * FROM bot_flows WHERE tg_id=?', String(tg)); if (!c || c.kind !== kind) { run('DELETE FROM bot_flow_hist WHERE tg_id=?', String(tg)); return; } if (c.step === step) return;
  run('INSERT INTO bot_flow_hist(tg_id,kind,step,data,ptext,pmarkup,at) VALUES(?,?,?,?,?,?,?)', String(tg), c.kind, c.step, c.data, c.ptext, c.pmarkup, Date.now()); run('DELETE FROM bot_flow_hist WHERE tg_id=? AND id NOT IN (SELECT id FROM bot_flow_hist WHERE tg_id=? ORDER BY id DESC LIMIT 15)', String(tg), String(tg)); } catch { /* */ } }
async function flowBack(chat, tg) { run("DELETE FROM bot_flow_hist WHERE tg_id=? AND COALESCE(ptext,'')=''", String(tg)); const h = one('SELECT * FROM bot_flow_hist WHERE tg_id=? ORDER BY id DESC LIMIT 1', String(tg)); const c = flowNow(tg);
  if (!c) return send(chat, 'مفيش حاجة مفتوحة ترجعلها.'); if (!h || !h.ptext) return send(chat, 'دي أول خطوة. لو عايز تلغي الأمر كله دوس «✖️ إلغاء».', { reply_markup: { inline_keyboard: [NAV_ROW] }, _nonav: true });
  run('DELETE FROM bot_flow_hist WHERE id=?', h.id); run('UPDATE bot_flows SET kind=?, step=?, data=?, ptext=?, pmarkup=?, at=? WHERE tg_id=?', h.kind, h.step, h.data, h.ptext, h.pmarkup, Date.now(), String(tg));
  const mk = h.pmarkup ? JSON.parse(h.pmarkup) : null; return send(chat, '⬅️ رجعنا خطوة:\n' + h.ptext, mk ? { reply_markup: mk } : {}); }
async function flowCancel(chat, tg) { const c = flowNow(tg); endFlow(tg); try { run('DELETE FROM bot_pending WHERE tg_id=?', String(tg)); } catch { /* */ } return send(chat, c ? '✖️ اتلغى. مفيش حاجة اتبعتت ولا اتسجلت.' : 'مفيش حاجة مفتوحة تتلغي.'); }
const scopeIds = u => L.batchIds(u); // null = all
const inScope = (u, bid) => { const ids = scopeIds(u); return !ids || ids.includes(Number(bid)); };

async function deliverChat(m) {
  const to = one('SELECT tg_id FROM users WHERE id=? AND active=1', m.to_id), fr = one('SELECT name, role FROM users WHERE id=?', m.from_id) || {};
  if (!to || !to.tg_id) return false;
  const cap = `💬 رسالة من ${fr.name} (${RN[fr.role] || ''}):${m.body ? '\n' + m.body : ''}`, rk = kb([[{ text: `↩️ رد على ${fr.name}`.slice(0, 40), callback_data: `cm:${m.from_id}` }]]);
  let r = null;
  if (m.file_id && m.file_kind !== 'video_note') r = await sendByKind(to.tg_id, m.file_kind, m.file_id, cap.slice(0, 1000), rk);
  else if (m.path && require('node:fs').existsSync(m.path)) { const mime = m.mime || '', [mt, f] = mime.startsWith('image/') ? ['sendPhoto', 'photo'] : /ogg|opus/.test(mime) && !/webm/.test(mime) ? ['sendVoice', 'voice'] : ['sendDocument', 'document']; r = await sendFile(mt, f, to.tg_id, require('node:fs').readFileSync(m.path), m.name || 'file', cap.slice(0, 1000), mime, null, rk.reply_markup); }
  else { if (m.file_id) await sendByKind(to.tg_id, m.file_kind, m.file_id, ''); r = await send(to.tg_id, cap, rk); }
  if (r && r.message_id) run('UPDATE messages SET tg_msg_id=? WHERE id=?', r.message_id, m.id);
  await require('./threads').refreshIds([m.to_id]).catch(() => null);
  return !!r;
}
async function chatPicker(chat, user) {
  const cs = require('./actions').chatContacts(user).slice(0, 40);
  if (!cs.length) return send(chat, 'مفيش حد تقدر تبعتله رسالة دلوقتي.');
  return send(chat, 'تبعت رسالة لمين؟', kb(pairs(cs.map(c => ({ text: `${c.name} · ${RN[c.role]}`.slice(0, 40), callback_data: `cm:${c.id}` })))));
}
function menuRows(u) { const r = menuRows0(u); return u.owner_id ? r : [[{ text: '📋 شغلك دلوقتي', callback_data: 'mn:now' }], ...r]; }
function menuRows0(u) {
  const b = (text, a) => ({ text, callback_data: `mn:${a}` });
  if (u.role === 'doctor') return [[b('📋 مهامي', 'tasks'), b('❓ أسئلتي', 'myq')], [b('💰 حسابي', 'money'), b('⭐ تقييمي', 'rate')], [b('🔁 ابعت مراجعة من عندي', 'rev')], [b('🗓️ إجازة / تقليل محاضرات', 'lv')], [b('📈 طلب تعديل الريت', 'rtq'), b('💬 ابعت رسالة', 'msg')]];
  if (u.role === 'cs') return [[b('➕ سؤال جديد', 'newq'), b('📨 ردود مستنية تتبعت', 'dlv')], [b('📚 حالة محاضرة', 'lst'), b('❓ الأسئلة المفتوحة', 'tk')], [b('👥 الاشتراكات', 'subs'), b('💬 ابعت رسالة', 'msg')]];
  const staff = [[b('➕ محاضرة جديدة', 'new'), b('⏰ المتأخر', 'late')], [b('✅ مستني اعتماد', 'appr'), b('⬆️ مستني رفع', 'upl')], [b('❓ الأسئلة والمشاكل', 'tk'), b('📅 امتحان', 'exam')], [b('🗃 ملفات السنة اللي فاتت', 'oldy')]];
  if (u.role === 'coordinator') return [...staff, [b('📝 مهام اليوم', 'ck'), b('💬 ابعت رسالة', 'msg')]];
  if (u.role === 'supervisor') return [...staff, [b('📊 التقرير اليومي', 'rep'), b('💬 ابعت رسالة', 'msg')]];
  if (!u.owner_id) return [[b('📊 التقرير اليومي', 'rep'), b('⚖️ قرارات مستنية', 'pen')], [b('💰 ملخص الحسابات', 'fin'), b('💬 ابعت رسالة', 'msg')], ...staff]; // v2.51 · v2.52 an academy's admin: his doctors' and his team's money summary too (he pays them)
  return [[b('📊 التقرير اليومي', 'rep'), b('⚖️ قرارات مستنية', 'pen')], [b('💰 ملخص الحسابات', 'fin'), b('💬 ابعت رسالة', 'msg')], ...staff, ...(u.owner_id ? [[b('🧭 تقرير المشرف العام', 'ovr')]] : []), ...(u.owner_id && !(D.academy(D.aid()) || {}).bot_token && shared().length > 1 ? [[b(`🏫 الأكاديمية: ${setting('brand')}`.slice(0, 40), 'acad')]] : [])];
}
const showMenu = (chat, u, title) => send(chat, title || 'اختار:', kb(menuRows(u)));
const ORDER_NOTE = u => { const c = (one('SELECT capacity FROM doctors WHERE user_id=?', u.id) || {}).capacity || 3; return `ℹ️ الترتيب ده المشرف محدده حسب أهمية المحاضرات. اشرح بالترتيب، وأي محاضرة اتأخرت عشان قبلها محاضرات أهم مش هيتحسب عليك فيها تأخير، طول ما إنت ماشي على الريت اليومي بتاعك (${c} في اليوم).`; };
function tasksText(u) {
  const ls = L.queueSort(all('SELECT * FROM lectures WHERE doctor_id=? AND (video_at IS NULL OR q_at IS NULL)', u.id));
  if (!ls.length) return 'مفيش محاضرات مفتوحة دلوقتي ✓';
  return 'المحاضرات بالترتيب اللي المشرف محدده حسب الأهمية، ابدأ بالأولى:\n\n' + ls.map((l, i) => `${i + 1}) #${l.id} ${l.name} (${L.typeLabel(l)})${l.deferred ? '\n   ⏸ مستنية محاضرات أهم، مش متحسبة عليك تأخير' : ''}${L.followerName(l) ? ` · 👤 ${L.followerName(l)}` : ''}${coversNames(l).length ? `\n   على: ${coversNames(l).join('، ')}` : ''}\nناقص: ${[!l.video_at && 'فيديو', !l.q_at && 'أسئلة'].filter(Boolean).join(' و')} · آخر موعد ${fmt(l.sent_at + L.deadline())}${L.isLate(null, l.sent_at, l.excused || l.deferred) ? ' ⚠️ متأخرة' : ''}`).join('\n\n') + `\n\n${ORDER_NOTE(u)}`;
}
async function newFlowStart(chat, user, tg) {
  const bs = L.batchRows(user); if (!bs.length) return send(chat, 'مفيش دفعات عندك.');
  setFlow(tg, 'new', 'file0', {}); // v2.46.7 the lecture file comes FIRST (compared right away); no file → «📝 طلب من غير ملف» that the supervisor approves
  return send(chat, 'محاضرة جديدة ➕\n📎 ابعت ملف المحاضرة الأول (PDF أو بوربوينت)، وهقارنه على طول بكل اللي اتشرح قبل كده.\n\nلو مراجعة أو حل أسئلة أو إعادة تسجيل من غير ملف، دوس «📝 طلب من غير ملف». (/cancel للإلغاء)', kb([[{ text: '📝 طلب من غير ملف', callback_data: 'nf:nofile:0' }], [{ text: '❌ إلغاء', callback_data: 'nf:x:0' }]]));
}
async function askBatch(chat, tg, d) { const user = one('SELECT * FROM users WHERE tg_id=? AND active=1', tg); const bs = user ? L.batchRows(user) : []; setFlow(tg, 'new', 'batch', d);
  return send(chat, 'أنهي دفعة؟', kb(pairs(bs.map(b => ({ text: `${b.code} · ${b.uni}`.slice(0, 40), callback_data: `nf:b:${b.id}` }))))); }
const nameFromFile = n => String(n || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
// the file is compared before anything else: 🔴 ≥ 90% · 🟠 ≥ 75% · 🟢 nothing like it
async function lecFileIn(chat, tg, d, doc) {
  d.lec_file_id = doc.file_id; d.lec_name = doc.file_name || null; d.lec_mime = doc.mime_type || null; d.name = d.name || nameFromFile(doc.file_name); setFlow(tg, 'new', 'cmp', d);
  await send(chat, '⏳ بقارن الملف بكل المحاضرات والملفات وفيديوهات نيرديو…');
  let r = null; try { const buf = await dlFile(doc.file_id); if (buf) r = await Promise.race([require('./docindex').checkUpload({ buf, name: doc.file_name || 'file', mime: doc.mime_type }, { title: d.name }), new Promise(res => setTimeout(() => res(null), 150e3))]); } catch (e) { console.error('nf compare', e.message); }
  const c = r && r.ok ? require('./leaders').cmpColor(r) : null; d.cmp = c ? { level: c.level, pct: c.top ? c.top.pct : null } : null; setFlow(tg, 'new', 'cmp', d);
  if (!c) { await send(chat, '⚠️ مقدرتش أقارن الملف دلوقتي (هيتقارن تاني لوحده بعد ما يتبعت). كمّل.'); return askName(chat, tg, d); }
  const top = c.top, line = top ? `«${top.title}» ${top.pct}%\n📍 ${top.where}` : '';
  if (c.level === 'green') { await send(chat, `🟢 ما لقيتش ملف شبهه 90% أو أكتر: محاضرة جديدة.${top ? `\n(أقرب حاجة: ${line})` : ''}`); return askName(chat, tg, d); }
  return send(chat, `${c.level === 'red' ? '🔴 فيه ملف شبهه جدًا (90% أو أكتر):' : '⚪ صفحات كتير ما اتقرتش كويس، بص على الملف بنفسك:'}\n${line}${(c.more || []).length ? `\n\nوكمان:\n${c.more.map(x => `• «${x.title}» ${x.pct}% · ${x.where}`).join('\n')}` : ''}\n\nتكمّل وتبعتها برضه؟`, kb([[{ text: '➡️ كمّل برضه', callback_data: 'nf:cont:0' }, { text: '❌ إلغاء', callback_data: 'nf:x:0' }]]));
}
async function askName(chat, tg, d) { setFlow(tg, 'new', 'name', d); return d.name ? send(chat, `اسم المحاضرة: «${d.name}»\nتمام؟ ولا اكتب الاسم الصح.`, kb([[{ text: '✅ الاسم تمام', callback_data: 'nf:nm:0' }]])) : send(chat, 'اكتب اسم المحاضرة:'); }
function coverRows(d) {
  const ls = all('SELECT id, name FROM lectures WHERE batch_id=? AND type!=? ORDER BY sent_at DESC LIMIT 24', d.batch_id, 'revision'), on = new Set(d.covers || []);
  return [...ls.map(l => [{ text: `${on.has(l.id) ? '✅' : '◻️'} ${l.name}`.slice(0, 60), callback_data: `nf:c:${l.id}` }]), [{ text: `خلاص (${on.size})`, callback_data: 'nf:cd:0' }]];
}
async function askLecName(chat, tg, d) { setFlow(tg, 'new', 'name', d); return send(chat, d.type === 'revision' ? 'اكتب اسم المراجعة (زي: Cardio Revision):' : 'اكتب اسم المحاضرة:'); }
function reqName(d) { const cv = (d.covers || []).length ? all(`SELECT name FROM lectures WHERE id IN (${d.covers.map(Number).join(',')})`).map(x => x.name) : []; if (!cv.length) return null; return `${{ revision: 'مراجعة على محاضرات', solve: 'حل أسئلة', redo: 'إعادة تسجيل' }[d.req]}: ${cv.join(' · ')}`.slice(0, 200); }
async function askReqName(chat, tg, d) { const n = reqName(d); if (n) { d.name = n; return askReqPrice(chat, tg, d); } setFlow(tg, 'new', 'rqname', d); return send(chat, 'اكتب اسم الطلب (زي: مراجعة على الكارديو):'); }
async function askReqPrice(chat, tg, d) { setFlow(tg, 'new', 'price', d); return send(chat, `الاسم: «${d.name}»\n💰 اكتب السعر بالرقم:`); }
async function confirmReq(chat, tg, d) { setFlow(tg, 'new', 'rqok', d); return send(chat, require('./autocoord').NOFILE ? `راجع قبل الإرسال:\n${(() => { try { const t = require('./autocoord'); const b = one('SELECT code FROM batches WHERE id=?', d.batch_id) || {}, doc = one('SELECT name FROM users WHERE id=?', d.doctor_id) || {}; return `${t.NOFILE[d.req]}\nالدفعة: ${b.code || ''}\nالدكتور: ${doc.name || ''}\nالاسم: ${d.name}\nالسعر: ${money(d.price)}`; } catch { return ''; } })()}\n\nهيروح للمشرف يوافق الأول.` : '', kb([[{ text: '📨 ابعت للمشرف', callback_data: 'nf:rqgo:0' }, { text: 'إلغاء', callback_data: 'nf:x:0' }]])); }
async function confirmLec(chat, tg, d) {
  setFlow(tg, 'new', 'confirm', d);
  const b = one('SELECT code FROM batches WHERE id=?', d.batch_id) || {}, doc = one('SELECT u.name, x.* FROM users u JOIN doctors x ON x.user_id=u.id WHERE u.id=?', d.doctor_id) || {};
  const price = d.price ?? doc[`price_${d.type}`], cv = (d.covers || []).length ? all(`SELECT name FROM lectures WHERE id IN (${d.covers.map(Number).join(',')})`).map(x => x.name) : [];
  return send(chat, `راجع قبل الإرسال:\nالدفعة: ${b.code}\nالدكتور: ${doc.name}\nالنوع: ${L.typeLabel(d)}\nالاسم: ${d.name}${cv.length ? `\nعلى المحاضرات: ${cv.join('، ')}` : ''}\nالسعر: ${money(price)}${d.lec_file_id ? `\n📎 الملف: ${d.lec_name || '✓'}` : ''}${d.cmp ? `\nالمقارنة: ${{ red: '🔴', unread: '⚪', green: '🟢' }[d.cmp.level] || ''}${d.cmp.pct != null ? ` ${d.cmp.pct}%` : ' مفيش شبيه'}` : ''}`, kb([[{ text: 'ابعت ✓', callback_data: 'nf:go:0' }, { text: 'إلغاء', callback_data: 'nf:x:0' }]]));
}
// dates typed in the bot: "10/12", "10/12 لـ 12/12", "2026-12-10", "بكرة"
function parseDays(text) {
  const out = [], now = Date.now(), today = L.dayStr(now), y0 = Number(today.slice(0, 4)), pad = n => String(n).padStart(2, '0');
  const t = String(text || '').replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c));
  if (/بكر[ةه]/.test(t)) out.push(L.dayStr(now + L.DAY)); if (/النهارد[هة]/.test(t)) out.push(today);
  for (const m of t.matchAll(/(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?/g)) {
    let s; if (m[1]) s = `${m[1]}-${pad(m[2])}-${pad(m[3])}`; else { let y = m[6] ? Number(m[6].length === 2 ? '20' + m[6] : m[6]) : y0; s = `${y}-${pad(m[5])}-${pad(m[4])}`; if (!m[6] && s < today) s = `${y0 + 1}-${pad(m[5])}-${pad(m[4])}`; }
    if (!isNaN(Date.parse(s + 'T12:00:00Z'))) out.push(s);
  }
  if (!out.length) return null; const from = out[0], to = out[1] && out[1] >= from ? out[1] : from; return { from, to };
}
async function onLeaveCallback(q, from, chat) {
  const user = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!user) return ans(q);
  const [k, a, b] = q.data.split(':');
  if (k === 'lvk') {
    if (user.role !== 'doctor') return ans(q, 'مش مسموح'); await ans(q);
    if (a === 'skip') { const fl = one("SELECT * FROM bot_flows WHERE tg_id=? AND kind='leave'", from); if (!fl) return; return submitLeave(chat, from, user, JSON.parse(fl.data || '{}')); }
    setFlow(from, 'leave', 'dates', { kind: a === 'reduce' ? 'reduce' : 'leave' });
    return send(chat, `${a === 'reduce' ? 'تقليل في أنهي أيام؟' : 'الإجازة إمتى؟'}\nاكتب التاريخ زي: 10/12\nأو فترة: 10/12 لـ 12/12\nأو: بكرة`);
  }
  const r = one('SELECT * FROM leave_requests WHERE id=?', Number(a)); if (!r) return ans(q, 'الطلب مش موجود');
  const ACT = require('./actions').leave;
  try {
    if (b === 'e') { await ans(q); setFlow(from, 'lvedit', 'text', { id: r.id }); return send(chat, r.kind === 'reduce' ? `اكتب العدد اللي تقدر توافق عليه في اليوم (هو طالب ${r.cap})، ولو عايز تغيّر الأيام اكتبها كمان.\nمثال: 7\nأو: 7 من 10/12 لـ 11/12` : `اكتب الأيام اللي توافق عليها (هو طالب ${r.from_day} لـ ${r.to_day}).\nمثال: 10/12 لـ 11/12`); }
    const x = await ACT.decideLeave(user, r.id, { act: b === 'a' ? 'approve' : 'reject' }); return ans(q, x.status === 'approved' ? 'اتوافق ✓' : 'اترفض');
  } catch (e) { return ans(q, e.message); }
}
async function submitLeave(chat, tg, user, d) {
  endFlow(tg);
  try { await require('./actions').leave.newLeave(user, { kind: d.kind, from_day: d.from, to_day: d.to, cap: d.cap, reason: d.reason }); return send(chat, `اتبعت للمشرفين ✓ (${require('./actions').leave.leaveText({ kind: d.kind, from_day: d.from, to_day: d.to, cap: d.cap })})\nهيوصلك ردهم هنا.`); }
  catch (e) { return send(chat, `ماتبعتش: ${e.message}`); }
}
async function onFlowInput(fl, m, user, chat, tg, text, mc) {
  const d = JSON.parse(fl.data || '{}');
  if (fl.kind === 'dnotes') { // v2.52 the notes the doctor chose to send: PDFs (a video / a text / a reply goes the normal way)
    if (m.reply_to_message || !(m.document || m.photo) || (m.document && /^video\//.test(m.document.mime_type || ''))) return false;
    const it = m.document ? { k: /pdf$/i.test(m.document.mime_type || '') || /\.pdf$/i.test(m.document.file_name || '') ? 'pdf' : 'other', f: m.document.file_id, u: m.document.file_unique_id || null, n: m.document.file_name || null } : { k: 'photo', f: m.photo[m.photo.length - 1].file_id };
    return notesAdd(chat, tg, user, d.id, it, !!m.media_group_id); }
  if (fl.kind === 'leave' && text) {
    if (fl.step === 'dates') { const r = parseDays(text); if (!r) return send(chat, 'مافهمتش التاريخ. اكتبه زي: 10/12 أو 10/12 لـ 12/12'); d.from = r.from; d.to = r.to;
      if (d.kind === 'reduce') { setFlow(tg, 'leave', 'cap', d); return send(chat, `من ${d.from} لـ ${d.to}. تقدر تشرح كام محاضرة في اليوم الفترة دي؟ (رقم)`); }
      setFlow(tg, 'leave', 'reason', d); return send(chat, 'السبب؟ (اختياري)', kb([[{ text: 'من غير سبب', callback_data: 'lvk:skip' }]])); }
    if (fl.step === 'cap') { const n = Number(text.replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[^\d]/g, '')); if (!/\d/.test(text)) return send(chat, 'اكتب رقم.'); d.cap = n; setFlow(tg, 'leave', 'reason', d); return send(chat, 'السبب؟ (اختياري)', kb([[{ text: 'من غير سبب', callback_data: 'lvk:skip' }]])); }
    if (fl.step === 'reason') { d.reason = text.slice(0, 300); return submitLeave(chat, tg, user, d); }
  }
  if (fl.kind === 'lvedit' && text) {
    endFlow(tg); const r = one('SELECT * FROM leave_requests WHERE id=?', d.id); if (!r) return send(chat, 'الطلب مش موجود.');
    const t = text.replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)), days = parseDays(t), body = { act: 'approve' };
    if (days) { body.from_day = days.from; body.to_day = days.to; }
    if (r.kind === 'reduce') { const n = /(?:^|\s)(\d{1,2})(?:\s|$)/.exec(t.replace(/\d{1,2}[\/.]\d{1,2}([\/.]\d{2,4})?|\d{4}-\d{1,2}-\d{1,2}/g, ' ')); if (n) body.cap = Number(n[1]); }
    if (!days && body.cap == null) return send(chat, 'مافهمتش التعديل، جرّب تاني من الزرار.');
    try { await require('./actions').leave.decideLeave(user, r.id, body); const x = one('SELECT * FROM leave_requests WHERE id=?', r.id); return send(chat, `اتوافق بعد التعديل ✓ ${require('./actions').leave.leaveText(x)}`); } catch (e) { return send(chat, e.message); }
  }
  if (fl.kind === 'chat') {
    if (!text && !mc) return false; const to = one('SELECT * FROM users WHERE id=? AND active=1', d.to); if (!to) { endFlow(tg); return send(chat, 'الشخص ده مش موجود.'); }
    setFlow(tg, 'chat', 'text', d);
    const r = await require('./actions').sendChat(user, to, { body: text || m.caption || '', file: mc ? { file_id: mc[1], kind: mc[0] } : null });
    return send(chat, r.delivered ? `↗️ اتبعتت لـ ${to.name} ✓` : `↗️ اتسجلت لـ ${to.name}، بس هو مش رابط البوت (هيشوفها في اللوحة).`, endKb('⏹ إنهاء المحادثة'));
  }
  if (fl.kind === 'oldy') { const doc = m.document ? { file_id: m.document.file_id, name: m.document.file_name || 'file', mime: m.document.mime_type || '' } : m.photo ? { file_id: m.photo[m.photo.length - 1].file_id, name: `photo-${m.message_id}.jpg`, mime: 'image/jpeg' } : null;
    if (!doc) return send(chat, 'ابعت الملفات نفسها، ولما تخلص دوس «✅ خلصت».', kb([[{ text: '✅ خلصت', callback_data: 'oy:done' }], [{ text: '❌ إلغاء', callback_data: 'oy:x' }]]));
    const cur = JSON.parse((one('SELECT data FROM bot_flows WHERE tg_id=?', String(tg)) || {}).data || '{"files":[]}'); cur.files = (cur.files || []).concat([doc]).slice(0, 500); setFlow(tg, 'oldy', 'collect', cur);
    const n = cur.files.length; if (n === 1 || n % 5 === 0) return send(chat, `📥 استلمت ${n} ملف… كمّل، ولما تخلص دوس «✅ خلصت»`, kb([[{ text: `✅ خلصت (${n})`, callback_data: 'oy:done' }]])); return true; }
  if (fl.kind === 'dfp' && text) { endFlow(tg); try { const r = await require('./docfollow').problem(user, d.id, text); return send(chat, r.msg); } catch (e) { return send(chat, '⚠️ ' + e.message); } }
  if (fl.kind === 'prq' && text) { const mm = /([\d.]+)\s*[-–—:،,]?\s*([\s\S]*)/.exec(text.replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c))); if (!mm || !mm[2].trim()) return send(chat, 'اكتب السعر والسبب، مثلًا: 400 - المحاضرة قصيرة');
    endFlow(tg); try { await require('./lecx').requestPrice(user, d.id, Number(mm[1]), mm[2].trim()); return send(chat, '✓ طلبك وصل للمشرف، وهيوصلك الرد هنا.'); } catch (e) { return send(chat, '⚠️ ' + e.message); } }
  if (fl.kind === 'gfx' && text) { endFlow(tg); try { await require('./guide').reportFix(user, d.id, text.slice(0, 1500)); return send(chat, '✓ شكرًا، الغلطة وصلت للمشرف وهتتصلح قبل ما الملف يتنشر للطلبة.'); } catch (e) { return send(chat, '⚠️ ' + e.message); } }
  if (fl.kind === 'lmiss' && text) { const m = /(\d{1,3})/.exec(text); if (!m) return send(chat, 'اكتب رقم السلايد الأول (مثلًا: 3 لوجو فوق شمال).'); endFlow(tg); await send(chat, `⏳ بنضّف سلايد ${m[1]} تاني…`); try { const r = await require('./autocoord').fixMissed(user, d.id, Number(m[1]), text.replace(m[1], '').trim() || text); if (!r.ok) return send(chat, (r.report || []).join('\n') || 'مقدرتش ألاقيه'); } catch (e) { return send(chat, '⚠️ ' + e.message); } return null; } // v2.46
  if (fl.kind === 'rtq' && text) { const mm = /(\d{1,2})\s*[-–:،,]?\s*(.*)/s.exec(L.toEn(text)); if (!mm) return send(chat, 'اكتب الرقم الأول وبعده السبب، مثلًا: 4 - بقى عندي وقت أكتر'); try { await require('./ratereq').create(user, Number(mm[1]), mm[2]); endFlow(tg); return send(chat, `📨 طلب الريت (${mm[1]}) راح للمشرف، أول ما يوافق هيوصلك.`); } catch (e) { return send(chat, '⚠️ ' + e.message); } } // v2.46.8
  if (fl.kind === 'lst' && fl.step === 'q' && (text || m.document)) { endFlow(tg); const LI = require('./lecinfo'); let res = [];
    if (m.document) { await send(chat, '🔎 ثواني بدوّر على الملف ده…'); try { const buf = await dlFile(m.document.file_id); const r = buf ? await require('./docindex').checkUpload({ buf, name: m.document.file_name || 'file.pdf', mime: m.document.mime_type }, { batch_id: d.bid }) : null; const T = (r && r.th) || { review: 75 };
        const x = r && r.ok ? [...(r.current || []), ...(r.old || [])].find(y => y.same_file || y.content >= T.review) : null;
        if (x && x.kind === 'old') res = [{ text: `«${x.title}»: اتشرحت السنة اللي فاتت ✅ (نفس ملف السنة اللي فاتت ${x.content}%)`, student: `المحاضرة دي مشروحة ومتاحة على المنصة من السنة اللي فاتت ✅` }]; else if (x) { const one_ = LI.describe(x.kind === 'lecture' ? { kind: 'lecture', id: x.lecture_id } : { kind: 'file', id: x.file_id }); if (one_) res = [one_]; } } catch (e) { console.error('lst file', e.message); } }
    else res = LI.answer(d.bid, d.mid, text);
    if (!res.length) return send(chat, m.document ? '📚 الملف ده مش شبه أي محاضرة شغالة عندنا، يعني لسه ما وصلتناش.' : `مش لاقي محاضرة شغالة قريبة من «${text}». جرّب اسم تاني (أو ابعت ملفها).`);
    for (const x of res) { const rows = []; if (x.student) rows.push([{ text: '📋 انسخ الرد للطالب', copy_text: { text: String(x.student).slice(0, 256) } }]); if (x.urge) rows.push([{ text: '⏰ استعجل الإظهار', callback_data: `ls:u:${x.urge}` }]); await send(chat, `📚 ${x.text}${x.student ? `\n\n💬 للطالب: ${x.student}` : ''}`, rows.length ? kb(rows) : {}); } return null; } // v2.46.22 the ready message for the student
  if (fl.kind === 'mpno' && text) { try { const r = await require('./manpay').decide(user, d.id, 'no', { reason: text }); endFlow(tg); return send(chat, r.msg); } catch (e) { endFlow(tg); return send(chat, '⚠️ ' + e.message); } } // v2.51
  if (fl.kind === 'nvn' && text) { try { const r = require('./nxverify').check(user, d.id, d.kind, text); endFlow(tg); return send(chat, '✓ ' + r.msg); } catch (e) { if (!e.need_reason) endFlow(tg); return send(chat, '⚠️ ' + e.message); } }
  if (fl.kind === 'gapn' && text) return gapNoteDone(chat, tg, user, d, text.slice(0, 300)); // v2.46.7
  if (fl.kind === 'rwrong' && text) { if (text.trim().length < 3) return send(chat, 'اكتب السبب في جملة.'); endFlow(tg); try { const r = await require('./customers').recWrong(user, d.id, text); return send(chat, r.msg); } catch (e) { return send(chat, '⚠️ ' + e.message); } } // v2.47.2 «❌ ترشيح غلط»
  if (fl.kind === 'npn' && text && ['name', 'sim'].includes(fl.step)) return require('./nxplace').onName(user, chat, d, text.slice(0, 80)); // v2.46.20 the name of a new part / folder on Nerdio
  if (fl.kind === 'nfp' && text) { const p = Number(L.toEn(text).replace(/[^\d.]/g, '')); if (!L.toEn(text).match(/\d/) || !(p >= 0)) return send(chat, 'اكتب السعر رقم.'); endFlow(tg); const j = one('SELECT * FROM ac_jobs WHERE id=?', d.id); try { const r = await require('./autocoord').decide(user, j, 'price', { price: p }); return send(chat, '✓ ' + r.msg); } catch (e) { return send(chat, '⚠️ ' + e.message); } } // v2.46.7
  if (fl.kind === 'swhy' && text) { if (text.trim().length < 3) return send(chat, 'اكتب السبب في جملة.'); endFlow(tg); return require('./autocoord').sendWhy(chat, d.id, d.k, text.trim()); } // v2.46.5 why it goes without the guide
  if (fl.kind === 'cwhy' && text) { try { run('UPDATE ld_changes SET reason=? WHERE id=?', text.slice(0, 500), d.id); } catch { /* */ } endFlow(tg); return send(chat, '✓ اتسجل السبب، والاقتراحات هتتعلم منه.'); } // v2.46 why another doctor / batch
  if (fl.kind === 'frn' && text) { const l = await fileReviewed(user, d.id, false, text.slice(0, 1000)); endFlow(tg); return send(chat, l ? '✓ اتسجل، والغلط وصل لماسك الدفعة.' : 'مش مسموح'); }
  if (fl.kind === 'th') return onThreadInput(d, m, user, chat, tg, text, mc);
  if (fl.kind === 'new' && fl.step === 'subject' && text) {
    const subs = all('SELECT id, name FROM subjects WHERE active=1'), hits = require('../public/subjsearch.js').subjMatch(text, subs, 6);
    if (!hits.length) return send(chat, `مفيش مادة قريبة من «${text}». جرّب حروف تانية، أو اختار من القايمة اللي فوق.`);
    return send(chat, hits.length === 1 ? 'قصدك دي؟' : 'قصدك أنهي واحدة؟', kb(hits.map(x => [{ text: `📚 ${x.name}`.slice(0, 40), callback_data: `nf:s:${x.id}` }])));
  }
  if (fl.kind === 'rev' && text) return revCreate(chat, user, tg, d, text.slice(0, 200));
  if (fl.kind === 'addto') {
    if (!text && !mc) return false; const t = one('SELECT * FROM tickets WHERE id=?', d.t); if (!t) { endFlow(tg); return false; }
    setFlow(tg, 'addto', 'add', d); const r = await addPart(t, user, { body: text || m.caption || null, file_id: mc ? mc[1] : null, file_kind: mc ? mc[0] : null });
    if (r.ok === false) endFlow(tg); return send(chat, r.ok === false ? r.msg : `📎 اتضافت على السؤال #${t.id} ✓`, r.ok === false ? {} : endKb('✅ خلصت'));
  }
  if (fl.kind === 'tkq') {
    if (!text && !mc) return false; const t = one('SELECT * FROM tickets WHERE id=?', d.t), to = one('SELECT * FROM users WHERE id=? AND active=1', d.to); if (!t || !to) { endFlow(tg); return false; }
    setFlow(tg, 'tkq', 'text', d); const ok = await tkMessage(user, to, t, { body: text || m.caption || '', file_id: mc ? mc[1] : null, file_kind: mc ? mc[0] : null });
    return send(chat, `↗️ اتبعتت لـ ${to.name} بخصوص السؤال #${t.id} ✓${ok ? '' : ' (مش رابط البوت، هيشوفها في اللوحة)'}`, endKb('⏹ خلصت'));
  }
  if (fl.kind === 'exam' && text) {
    const mm = /^(\d{4}-\d{2}-\d{2})\s*(.*)$/.exec(text.replace(/\//g, '-')); if (!mm) return send(chat, 'اكتبها بالشكل ده: 2026-12-11 باطنة');
    try { require('./modules').addExam(d.batch_id, mm[1], mm[2] || null, user.id); } catch (e) { return send(chat, `${e.message}\nسجّله من الداشبورد ← 📚 الموديولات.`); } endFlow(tg); // v2.46.11 the module is the one source
    return send(chat, `اتسجل امتحان ${mm[1]}${mm[2] ? ' · ' + mm[2] : ''} ✓`);
  }
  if (fl.kind === 'subs' && text) {
    const n = Number(text.replace(/[^\d]/g, '')); if (!text.match(/\d/)) return send(chat, 'اكتب عدد المشتركين رقم.');
    run('INSERT INTO subs(batch_id,day,count,by,created_at) VALUES(?,?,?,?,?)', d.batch_id, L.dayStr(), n, user.id, Date.now()); endFlow(tg);
    return send(chat, `اتسجل ${n} مشترك ✓`);
  }
  if (fl.kind === 'new') {
    if (fl.step === 'file0' && m.document) return lecFileIn(chat, tg, d, m.document);
    if (fl.step === 'file0' && (text || m.photo)) return send(chat, '📎 ابعت ملف المحاضرة نفسه (PDF أو بوربوينت) كملف، أو دوس «📝 طلب من غير ملف».');
    if (fl.step === 'name' && text) { d.name = text.slice(0, 200); return askBatch(chat, tg, d); }
    if (fl.step === 'rqname' && text) { d.name = text.slice(0, 200); return askReqPrice(chat, tg, d); }
    if (fl.step === 'price' && text) { const p = Number(L.toEn(text).replace(/[^\d.]/g, '')); if (!(p >= 0) || !L.toEn(text).match(/\d/)) return send(chat, 'اكتب السعر رقم.'); d.price = p; return d.req ? confirmReq(chat, tg, d) : confirmLec(chat, tg, d); }
  }
  return false;
}
// doctors for a new lecture: ranked for the subject, with today's availability
async function docPicker(q, chat, from, d) {
  setFlow(from, 'new', 'doctor', d);
  const mark = id => { const av = L.docAvail(id); return av.suspended ? '⛔' : av.leave ? '🌴' : av.full ? '🟠' : av.late ? `⏰${av.late}` : '✅'; };
  let ds;
  if (d.subject_id) { try { const AC = require('./autocoord'); AC.ensure(); const c = AC.candidates(d.batch_id, d.subject_id); if (c.main) ds = [c.main, ...c.rest].map(x => ({ id: x.id, name: x.name })); } catch { /* */ } } // v2.47 the batch's own order first (as set in «👨‍⚕️ الدكاترة لكل مادة»), then the subject's
  if (d.subject_id && (!ds || !ds.length)) ds = all("SELECT u.id, u.name FROM doctor_subjects ds JOIN users u ON u.id=ds.doctor_id WHERE ds.subject_id=? AND ds.status='approved' AND u.active=1 ORDER BY COALESCE(ds.rank, 999), u.name", d.subject_id);
  if (!ds || !ds.length) { ds = all('SELECT DISTINCT u.id, u.name FROM lectures l JOIN users u ON u.id=l.doctor_id WHERE l.batch_id=? AND u.active=1 ORDER BY l.sent_at DESC LIMIT 12', d.batch_id);
    for (const x of all("SELECT id, name FROM users WHERE role='doctor' AND active=1 ORDER BY name LIMIT 40")) if (!ds.some(y => y.id === x.id)) ds.push(x); }
  const head = d.subject_id && ds.length ? 'الدكاترة بترتيب الأولوية في المادة دي:' : 'أنهي دكتور؟ (اللي شرحوا للدفعة دي فوق)';
  return editMsg(q, head).then(() => send(chat, 'الدكتور:\n✅ فاضي · 🟠 وصل للعدد المتفق عليه · 🌴 إجازة · ⏰ متأخر · ⛔ مش متاح حاليًا', kb(pairs(ds.slice(0, 40).map((x, i) => ({ text: `${d.subject_id ? `${i + 1}) ` : ''}${mark(x.id)} ${x.name}`.slice(0, 34), callback_data: `nf:d:${x.id}` }))))));
}
async function onFlowCallback(q, from, chat) {
  const user = one('SELECT * FROM users WHERE tg_id=? AND active=1', from); if (!user) return ans(q);
  const [k, a, b] = q.data.split(':'); const staff = ['admin', 'coordinator', 'supervisor'].includes(user.role);
  if (k === 'cm') { const to = one('SELECT * FROM users WHERE id=? AND active=1', Number(a)); if (!to || !require('./actions').canChat(user, to)) return ans(q, 'مش مسموح'); await ans(q); setFlow(from, 'chat', 'text', { to: to.id });
    const pd = one("SELECT * FROM bot_drafts WHERE tg_id=? AND stage='msgpick' ORDER BY id DESC", from);
    if (pd) { const ps = [{ body: pd.body, file_id: pd.file_id, file_kind: pd.file_kind }, ...JSON.parse(pd.extra || '[]')].filter(p => p.body || p.file_id); run('DELETE FROM bot_drafts WHERE id=?', pd.id);
      for (const p of ps) await require('./actions').sendChat(user, to, { body: p.body || '', file: p.file_id ? { file_id: p.file_id, kind: p.file_kind } : null });
      await editMsg(q, `↗️ اتبعتت لـ ${to.name} ✓`); return send(chat, `💬 إنت دلوقتي في محادثة مع ${to.name}. أي رسالة تبعتها هتروحله، لحد ما تدوس «⏹ إنهاء المحادثة».`, endKb('⏹ إنهاء المحادثة')); }
    return editMsg(q, `💬 محادثة مع ${to.name}. اكتب رسالتك (نص أو ريكورد أو صورة أو ملف). كل رسايلك هتروحله لحد ما تدوس «⏹ إنهاء المحادثة».`); }
  if (k === 'nf') {
    if (!staff) return ans(q, 'مش مسموح'); const fl = one("SELECT * FROM bot_flows WHERE tg_id=? AND kind='new'", from); if (!fl) return ans(q, 'انتهت، ابدأ تاني بـ /new');
    const d = JSON.parse(fl.data || '{}'); await ans(q);
    if (a === 'b') { if (!inScope(user, b)) return; d.batch_id = Number(b);
      const subs = all('SELECT id, name FROM subjects WHERE active=1 ORDER BY name');
      if (subs.length) { setFlow(from, 'new', 'subject', d); return editMsg(q, 'المادة؟').then(() => send(chat, `📚 المحاضرة في أنهي مادة؟\n${subs.length > 16 ? 'اكتب أي حروف من اسمها (زي: اناتومي، تشريح، فارما)، أو اختار:' : 'اختار، أو اكتب أي حروف من اسمها:'}`, kb(pairs(subs.slice(0, 16).map(x => ({ text: x.name.slice(0, 30), callback_data: `nf:s:${x.id}` })))))); }
      return docPicker(q, chat, from, d); }
    if (a === 's') { d.subject_id = Number(b) || null; return docPicker(q, chat, from, d); }
    if (a === 'd' && d.req === 'revision') { d.doctor_id = Number(b); d.type = 'revision'; d.kind = 'new'; d.covers = []; setFlow(from, 'new', 'covers', d); return editMsg(q, 'مراجعة 📚').then(() => send(chat, 'المراجعة على أنهي محاضرات؟ علّم عليها وبعدين دوس خلاص:', kb(coverRows(d)))); }
    if (a === 'd') { d.doctor_id = Number(b); setFlow(from, 'new', 'type', d); return editMsg(q, 'النوع؟').then(() => send(chat, 'النوع:', kb([[{ text: 'نظري', callback_data: 'nf:t:theory' }, { text: 'عملي', callback_data: 'nf:t:practical' }, { text: '📚 مراجعة', callback_data: 'nf:t:revision' }]]))); }
    if (a === 't') { if (!(b in L.TYPES)) return; d.type = b;
      if (b === 'revision') { d.kind = 'new'; d.covers = []; setFlow(from, 'new', 'covers', d); return editMsg(q, 'مراجعة 📚').then(() => send(chat, 'المراجعة على أنهي محاضرات؟ علّم عليها وبعدين دوس خلاص:', kb(coverRows(d)))); }
      if (d.req) { d.kind = 'new'; d.covers = []; setFlow(from, 'new', 'covers', d); return editMsg(q, L.TYPES[b]).then(() => send(chat, d.req === 'redo' ? 'إعادة تسجيل أنهي محاضرة؟ علّم عليها وبعدين دوس خلاص:' : 'حل أسئلة أنهي محاضرات؟ علّم عليها وبعدين دوس خلاص:', kb(coverRows(d)))); }
      setFlow(from, 'new', 'kind', d); return editMsg(q, L.TYPES[b]).then(() => send(chat, 'نوع الشرح:', kb([[{ text: 'محاضرة جديدة', callback_data: 'nf:k:new' }, { text: 'استكمال شرح', callback_data: 'nf:k:continue' }, { text: 'معادة', callback_data: 'nf:k:repeat' }]]))); }
    if (a === 'k') { if (!(b in L.KINDS)) return; d.kind = b; await editMsg(q, L.KINDS[b]); if (d.req) return askReqName(chat, from, d); if (b === 'repeat') { setFlow(from, 'new', 'price', d); return send(chat, 'دي معادة: اكتب سعرها بالرقم:'); } return confirmLec(chat, from, d); }
    if (a === 'c') { const id = Number(b), set = new Set(d.covers || []); set.has(id) ? set.delete(id) : set.add(id); d.covers = [...set]; setFlow(from, 'new', 'covers', d);
      return q.message ? call('editMessageReplyMarkup', { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: coverRows(d) } }) : null; }
    if (a === 'cd') { await editMsg(q, `اخترت ${(d.covers || []).length} محاضرة ✓`); if (d.req) return askReqName(chat, from, d); return d.name ? confirmLec(chat, from, d) : askLecName(chat, from, d); }
    if (a === 'cont') { await editMsg(q, '➡️ كمّل'); return askName(chat, from, d); }
    if (a === 'nm') { await editMsg(q, `الاسم: «${d.name}» ✓`); return askBatch(chat, from, d); }
    if (a === 'nofile') { const fl0 = one("SELECT step FROM bot_flows WHERE tg_id=? AND kind='new'", from); if (!fl0 || fl0.step !== 'file0') return; await editMsg(q, '📝 طلب من غير ملف');
      setFlow(from, 'new', 'req', {}); return send(chat, 'نوع الطلب؟ (هيروح للمشرف يوافق عليه قبل ما يتبعت للدكتور)', kb([[{ text: '📚 مراجعة', callback_data: 'nf:rq:revision' }], [{ text: '❓ حل أسئلة', callback_data: 'nf:rq:solve' }], [{ text: '🔁 إعادة تسجيل', callback_data: 'nf:rq:redo' }]])); }
    if (a === 'rq') { if (!['revision', 'solve', 'redo'].includes(b)) return; d.req = b; d.nofile = 1; await editMsg(q, require('./autocoord').NOFILE[b]); return askBatch(chat, from, d); }
    if (a === 'rqgo') { try { const r = await require('./autocoord').nofileRequest(user, d); endFlow(from); await editMsg(q, '✓');
        return send(chat, r.direct ? `اتبعتت لـ ${r.doctor} ✓ #${r.id}` : '📨 الطلب وصل للمشرف، أول ما يوافق هيتبعت للدكتور ويوصلك.'); } catch (e) { if (e.warn) { d.force = 1; setFlow(from, 'new', 'rqok', d); return send(chat, `⚠️ ${e.message}`, kb([[{ text: 'أيوه', callback_data: 'nf:rqgo:0' }, { text: 'لأ', callback_data: 'nf:x:0' }]])); } return send(chat, `ماتبعتش: ${e.message}`); } }
    if (a === 'x') { endFlow(from); return editMsg(q, 'اتلغت.'); }
    if (a === 'md') { const m = one('SELECT id, name FROM modules WHERE id=? AND batch_id=?', Number(b), d.batch_id); if (!m) return ans(q, 'الموديول ده مش تبع الدفعة'); d.module_id = m.id; await editMsg(q, `📚 ${m.name}`); return confirmLec(chat, from, d); } // v2.46.11 the lecture's module
    if (a === 'go' || a === 'gof') {
      if (!d.lec_file_id) { setFlow(from, 'new', 'file0', d); return send(chat, '📎 ملف المحاضرة مطلوب: ابعته الأول، أو دوس «📝 طلب من غير ملف».', kb([[{ text: '📝 طلب من غير ملف', callback_data: 'nf:nofile:0' }]])); } // v2.46.7
      if (a === 'gof') d.force = 1;
      try {
        // v2.50 «⏳ محاضرات منتظرة الموافقة»: from the bot too, the file goes to the batch supervisor first (his own sends / the admin's go straight on)
        if (d.lec_file_id && require('./svhold').needs(user, d.batch_id, true, d)) {
          const buf = await dlFile(d.lec_file_id).catch(() => null);
          if (!buf) return send(chat, '⚠️ الملف أكبر من 20 ميجا والبوت مش بيقدر ينزّله علشان يوصل للمشرف. ابعت المحاضرة من الداشبورد ← ابعت محاضرة.');
          const r0 = await require('./actions').createLecture(user, { ...d, prep: 'self', _via: 'bot' }, { lec: { buf, name: d.lec_name || 'lecture.pdf', mime: d.lec_mime || 'application/pdf' } });
          endFlow(from); if (q.message) await call('editMessageReplyMarkup', { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => null);
          return send(chat, r0 && r0.pending ? r0.msg || '⏳ المحاضرة راحت للمشرف، وأول ما يوافق هتتبعت للدكتور.' : `اتبعتت لـ ${(r0 || {}).doctor || 'الدكتور'} ✓${r0 && r0.id ? ` #${r0.id}` : ''}`);
        }
        const r = await require('./actions').createLecture(user, d, {}); endFlow(from); { const aid0 = D.aid(); setTimeout(() => D.withAcademy(aid0, () => require('./nxplace').tgStart(user, 'L' + r.id)).catch(() => null), 1500); } /* v2.46.21 where it goes on Nerdio, right after sending */
        if (d.lec_file_id) { const doc = one('SELECT tg_id FROM users WHERE id=?', d.doctor_id); if (doc && doc.tg_id) { const fm = await sendByKind(doc.tg_id, 'document', d.lec_file_id, `ملف المحاضرة #${r.id}`); if (fm && fm.message_id) run('INSERT INTO lecture_msgs(lecture_id,chat,msg_id) VALUES(?,?,?)', r.id, String(doc.tg_id), fm.message_id); } run('UPDATE lectures SET lec_file=? WHERE id=?', d.lec_file_id, r.id); }
        if (q.message) await call('editMessageReplyMarkup', { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => null);
        return send(chat, `اتبعتت لـ ${r.doctor} ✓ #${r.id}${r.delivered_to_bot ? '' : ' (الدكتور مش رابط البوت، هيشوفها في اللوحة)'}${r.over_capacity ? '\n⚠️ الدكتور ده مكانش باقي له محاضرات النهارده' : ''}`, kb([[{ text: '🗑️ بعتها غلط؟ امسحها', callback_data: `lx:${r.id}` }]]));
      } catch (e) { if (e.need_module) { setFlow(from, 'new', 'module', d); return send(chat, '📚 فيه أكتر من موديول شغال للدفعة دي. المحاضرة تبع أنهي موديول؟', kb(e.choices.slice(0, 10).map(m => [{ text: `${m.name}${m.code ? ' · ' + m.code : ''}`.slice(0, 60), callback_data: `nf:md:${m.id}` }]))); } // v2.46.11
        if (e.warn) { setFlow(from, 'new', 'confirm', d); return send(chat, `⚠️ ${e.message}`, kb([[{ text: 'أيوه ابعتها', callback_data: 'nf:gof' }, { text: 'لأ', callback_data: 'nf:x' }]])); } endFlow(from); return send(chat, `ماتبعتتش: ${e.message}`); }
    }
    return;
  }
  if (k === 'lx' || k === 'lxy') {
    const A = require('./actions'), l = one('SELECT * FROM lectures WHERE id=?', Number(a));
    if (!l) { await ans(q, 'اتمسحت خلاص'); return call('editMessageReplyMarkup', { chat_id: chat, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => null); }
    if (!staff || !inScope(user, l.batch_id) || !A.canCancel(user, l)) return ans(q, l.video_at || l.q_at ? 'الدكتور سلّم حاجة فيها، المسح من المدير بس' : 'مش مسموح');
    if (k === 'lx') { await ans(q); return send(chat, `تمسح المحاضرة #${l.id}؟\n${l.name}\n${l.video_at ? '⚠️ الدكتور سلّم الفيديو بالفعل.\n' : ''}هتختفي من عند الدكتور ويوصله إنها اتلغت.`, kb([[{ text: '🗑️ أيوه امسحها', callback_data: `lxy:${l.id}` }, { text: 'لأ', callback_data: 'noop' }]])); }
    try { await A.cancelLecture(user, l, { force: true }); await ans(q, 'اتمسحت ✓'); return editMsg(q, `🗑️ المحاضرة #${l.id} اتمسحت، والدكتور وصله إنها اتلغت.`); } catch (e) { return ans(q, e.message); }
  }
  if (k === 'ap' || k === 'upl') {
    if (!staff) return ans(q, 'مش مسموح'); const l = one('SELECT * FROM lectures WHERE id=?', Number(k === 'ap' && a === 'f' ? b : a)); if (!l || !inScope(user, l.batch_id)) return ans(q, 'مش موجودة');
    const n = Date.now();
    if (k === 'ap' && a === 'f') { await ans(q); if (l.video_file) await forwardFile(chat, l.video_file, 'video', `#${l.id} ${l.name} · فيديو`); if (l.q_file) await forwardFile(chat, l.q_file, 'doc', `#${l.id} ${l.name} · ${L.fileLbl()}`); return; }
    if (k === 'ap') { if (l.video_at && !l.video_ok_at) run('UPDATE lectures SET video_ok_at=?, ok_by=? WHERE id=?', n, user.id, l.id); if (l.q_at && !l.q_ok_at) run('UPDATE lectures SET q_ok_at=?, ok_by=? WHERE id=?', n, user.id, l.id); audit(user.id, 'bot_approve', { lecture: l.id }); await ans(q, 'اتعتمد ✓'); let upd = false; try { upd = await require('./autocoord').tryUpload(one('SELECT * FROM lectures WHERE id=?', l.id)); } catch (e) { console.error('ac upload', e.message); } if (upd) return editMsg(q, `اتعتمد ✓ #${l.id} ${l.name}\n📤 مسؤول رفع الملفات رفعها على قناة الدفعة الخاصة. فاضل Nerdio بس.`); return editMsg(q, `اتعتمد ✓ #${l.id} ${l.name}\nارفعه على Nerdio والقناة، وبعدين من /menu ← مستني رفع.`); }
    if (!l.video_ok_at || !l.q_ok_at) return ans(q, 'لسه مااتعتمدش');
    run('UPDATE lectures SET uploaded_at=COALESCE(uploaded_at,?), uploaded_by=COALESCE(uploaded_by,?), up_dash=1, up_chan=1 WHERE id=?', n, user.id, l.id); audit(user.id, 'bot_uploaded', { lecture: l.id }); await ans(q, 'تم ✓'); return editMsg(q, `اترفعت ✓ #${l.id} ${l.name}`);
  }
  if (k === 'ck') {
    if (user.role !== 'coordinator') return ans(q, 'مش مسموح'); const weekly = a in L.WEEKLY; if (!(a in L.DAILY) && !weekly) return ans(q);
    const per = weekly ? L.weekStr() : L.dayStr(), cur = one('SELECT done FROM checklist WHERE user_id=? AND period=? AND item=?', user.id, per, a), dn = !(cur && cur.done);
    run('INSERT INTO checklist(user_id,period,item,done,note,done_at) VALUES(?,?,?,?,NULL,?) ON CONFLICT(user_id,period,item) DO UPDATE SET done=excluded.done, done_at=excluded.done_at', user.id, per, a, dn ? 1 : 0, dn ? Date.now() : null);
    await ans(q, dn ? '✓' : 'اتشال'); return q.message ? call('editMessageReplyMarkup', { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: checklistRows(user) } }) : null;
  }
  if (k === 'ex' || k === 'sb') {
    if (k === 'ex' && !staff) return ans(q, 'مش مسموح'); if (k === 'sb' && !['cs', 'admin'].includes(user.role)) return ans(q, 'مش مسموح');
    if (!inScope(user, a)) return ans(q); await ans(q); const bt = one('SELECT code FROM batches WHERE id=?', Number(a)) || {};
    if (k === 'sb') { // v2.47.3 the numbers come from Nerdio every day, by module: shown, nothing to type
      let ms = []; try { ms = require('./nerdio').modSubs(Number(a)); } catch { /* */ } const sg = v => (v == null ? '' : ` (${v > 0 ? '+' : ''}${v})`);
      return editMsg(q, ms.length ? `👥 اشتراكات دفعة ${bt.code} (من نيرديو، بتتحدث لوحدها كل يوم):\n\n${ms.map(m => `${m.state === 'running' ? '▶️' : m.state === 'soon' ? '⏳' : '✓'} ${m.name}: ${m.now ?? '—'}${m.now != null ? ` (مدفوع ${m.paid ?? 0} · مجاني ${m.free ?? 0})` : ''}${m.week != null ? ` · الأسبوع${sg(m.week)}` : ''}${m.prev && m.now != null ? ` · عن ${m.prev.name}${sg(m.vs_prev)}` : ''}`).join('\n')}` : `دفعة ${bt.code}: مفيش مديولات متربطة بنيرديو لسه.`); }
    setFlow(from, k === 'ex' ? 'exam' : 'subs', 'text', { batch_id: Number(a) });
    return editMsg(q, k === 'ex' ? `امتحان دفعة ${bt.code}\nاكتب التاريخ واسم الامتحان، زي: 2026-12-11 باطنة` : `اشتراكات دفعة ${bt.code}\nاكتب عدد المشتركين:`);
  }
  if (k === 'pa') {
    if (user.role !== 'admin') return ans(q, 'مش مسموح'); const pen = one("SELECT * FROM penalties WHERE id=? AND status='proposed'", Number(a)); if (!pen) return ans(q, 'اتقرر قبل كده');
    if (b === 'ok') { run("UPDATE penalties SET status='approved', decided_by=?, decided_at=? WHERE id=?", user.id, Date.now(), pen.id); await notifyPenalty(one('SELECT * FROM penalties WHERE id=?', pen.id)); }
    else run("UPDATE penalties SET status='rejected', decided_by=?, decided_at=? WHERE id=?", user.id, Date.now(), pen.id);
    audit(user.id, b === 'ok' ? 'bot_penalty_ok' : 'bot_penalty_no', { id: pen.id }); await ans(q, 'تم'); return editMsg(q, b === 'ok' ? 'اتعتمد ✓' : 'اترفض ✓');
  }
  if (k === 'mn') { await ans(q); return menuAction(a, user, chat, from); }
  return ans(q);
}
function checklistRows(u) {
  const done = new Set(all('SELECT item FROM checklist WHERE user_id=? AND done=1 AND period IN (?,?)', u.id, L.dayStr(), L.weekStr()).map(r => r.item));
  return [...Object.entries(L.DAILY).map(([k, v]) => [{ text: `${done.has(k) ? '✅' : '◻️'} ${v}`.slice(0, 60), callback_data: `ck:${k}` }]), ...Object.entries(L.WEEKLY).map(([k, v]) => [{ text: `${done.has(k) ? '✅' : '◻️'} ${v} (أسبوعي)`.slice(0, 60), callback_data: `ck:${k}` }])];
}
async function menuAction(a, user, chat, tg) {
  const ids = scopeIds(user), bw = ids ? `batch_id IN (${ids.length ? ids.join(',') : 0})` : '1=1', staff = ['admin', 'coordinator', 'supervisor'].includes(user.role);
  const bcode = id => (one('SELECT code FROM batches WHERE id=?', id) || {}).code || '';
  switch (a) {
    case 'lv': if (user.role !== 'doctor') return null; return send(chat, 'عايز تطلب إيه؟', kb([[{ text: '🌴 إجازة', callback_data: 'lvk:leave' }], [{ text: '📉 تقليل عدد المحاضرات في اليوم', callback_data: 'lvk:reduce' }]]));
    case 'now': return send(chat, require('./digest').textFor(user) || '✨ مفيش حاجة مستنياك دلوقتي. كله تمام!');
    case 'ovr': if (!user.owner_id) return null; await send(chat, '🧭 بجهّز التقرير…'); return require('./overseer').deliverNow(await require('./overseer').report('now', { deliver: false }));
    case 'acad': return user.owner_id ? send(chat, 'تشتغل على أنهي أكاديمية في البوت؟', kb(shared().map(x => [{ text: `${x.id === D.aid() ? '✅ ' : ''}${x.name}`, callback_data: `acad:${x.id}` }]))) : null;
    case 'oldy': if (!staff) return null; setFlow(tg, 'oldy', 'collect', { files: [] }); // v2.43 last year's files in bulk
      return send(chat, '🗃 ملفات السنة اللي فاتت\nحوّل كل ملفات الشرح هنا مرة واحدة (PDF أو PowerPoint أو Word أو صور)، مهما كان عددهم.\nلما تخلص دوس «✅ خلصت»، وبعدها هتختار الدفعة والمديول.', kb([[{ text: '✅ خلصت', callback_data: 'oy:done' }], [{ text: '❌ إلغاء', callback_data: 'oy:x' }]]));
    case 'msg': return chatPicker(chat, user);
    case 'rev': return revStart(chat, user, tg, null);
    case 'tasks': { const ls = L.queueSort(all('SELECT * FROM lectures WHERE doctor_id=? AND (video_at IS NULL OR q_at IS NULL) AND (lec_file IS NOT NULL OR lec_path IS NOT NULL)', user.id)).slice(0, 10);
      return send(chat, tasksText(user), ls.length ? kb(ls.map(l => [{ text: `📎 ابعتلي ملف #${l.id} ${l.name}`.slice(0, 60), callback_data: `lf:${l.id}` }])) : {}); }
    case 'myq': { const ts = all('SELECT * FROM tickets WHERE doctor_id=? AND sent_doctor_at IS NOT NULL AND reply_at IS NULL ORDER BY priority DESC, sent_doctor_at', user.id);
      if (!ts.length) return send(chat, 'مفيش أسئلة مستنية ردك ✓');
      return send(chat, `أسئلة مستنية ردك (${ts.length}):\n\n${ts.map(t => `#${t.id}${t.priority >= 2 ? ' 🔴 مستعجل' : ''}${t.due_at ? ` · قبل ${fmt(t.due_at)}` : ''}\n${t.body.slice(0, 200)}`).join('\n\n')}\n\nاعمل Reply على رسالة السؤال الأصلية، أو رد من صفحة "الأسئلة" في اللوحة.`); }
    case 'money': { const p = L.payable(user.id); return send(chat, `حسابك لحد دلوقتي (مااتقفلش):\nمحاضرات اتسلمت: ${p.lecs ? p.lecs.length : 0}\nالإجمالي: ${money(p.gross)}${p.bonus ? `\nبونص: ${money(p.bonus)}` : ''}${p.deductions ? `\nخصومات: ${money(p.deductions)}` : ''}\nالصافي: ${money(p.net)}\n\nكشوف الحساب PDF في اللوحة ← حسابي.`); }
    case 'rate': { const s = L.doctorStats(user.id), sc = s.score || {}, r1 = x => (x == null ? '—' : Math.round(x)); return send(chat, `تقييمك آخر 30 يوم: ${sc.total ?? '—'} / 100\nالالتزام بالمهلة: ${r1(sc.dl)}/35\nالفيديو: ${r1(sc.video)}/40 · الأسئلة: ${r1(sc.q)}/10\nالتعليمات: ${r1(sc.instr)}/10 · التواصل: ${r1(sc.comm)}/5\nمتأخر دلوقتي: ${s.lateNow}`); }
    case 'new': return staff ? newFlowStart(chat, user, tg) : null;
    case 'late': { const ls = all(`SELECT l.*, u.name dn FROM lectures l JOIN users u ON u.id=l.doctor_id WHERE ${bw.replace('batch_id', 'l.batch_id')} AND (l.video_at IS NULL OR l.q_at IS NULL) AND l.excused=0 AND l.sent_at<? ORDER BY l.sent_at LIMIT 20`, Date.now() - L.deadline());
      return send(chat, ls.length ? `⏰ متأخر (${ls.length}):\n\n${ls.map(l => `#${l.id} ${l.name} · دفعة ${bcode(l.batch_id)}\n${l.dn} · متأخرة من ${L.fmtDur(Date.now() - l.sent_at - L.deadline())}`).join('\n\n')}` : 'مفيش متأخر ✓'); }
    case 'appr': { const ls = all(`SELECT * FROM lectures WHERE ${bw} AND ((video_at IS NOT NULL AND video_ok_at IS NULL) OR (q_at IS NOT NULL AND q_ok_at IS NULL)) ORDER BY priority DESC, sent_at LIMIT 10`);
      if (!ls.length) return send(chat, 'مفيش حاجة مستنية اعتماد ✓');
      for (const l of ls) await send(chat, `#${l.id} ${l.name} · دفعة ${bcode(l.batch_id)}\nالفيديو: ${l.video_at ? (l.video_ok_at ? 'اتعتمد ✓' : 'وصل') : 'لسه'} · ${L.notesOn() ? 'النوتس' : 'الأسئلة'}: ${l.no_q ? 'معفي' : l.q_at ? (l.q_ok_at ? 'اتعتمد ✓' : 'وصل') : 'لسه'}`, kb([[{ text: '📥 ابعتلي الملفات', callback_data: `ap:f:${l.id}` }, { text: 'اعتمد اللي وصل ✓', callback_data: `ap:${l.id}` }]]));
      return; }
    case 'upl': { const ls = all(`SELECT * FROM lectures WHERE ${bw} AND video_ok_at IS NOT NULL AND q_ok_at IS NOT NULL AND uploaded_at IS NULL ORDER BY priority DESC, sent_at LIMIT 10`);
      if (!ls.length) return send(chat, 'مفيش حاجة مستنية رفع ✓');
      for (const l of ls) await send(chat, `#${l.id} ${l.name} · دفعة ${bcode(l.batch_id)}\nاتعتمدت من ${L.fmtDur(Date.now() - Math.max(l.video_ok_at, l.q_ok_at))}`, kb([[{ text: '📥 الملفات', callback_data: `ap:f:${l.id}` }, { text: '✅ اترفعت على الداشبورد والقناة', callback_data: `upl:${l.id}` }]]));
      return; }
    case 'tk': { const ts = all(`SELECT t.*, u.name dn FROM tickets t LEFT JOIN users u ON u.id=t.doctor_id WHERE ${bw.replace('batch_id', 't.batch_id')} AND t.closed_at IS NULL ${user.role === 'coordinator' ? 'AND t.to_sup=0' : ''} ORDER BY t.priority DESC, t.created_at LIMIT 15`);
      if (!ts.length) return send(chat, 'مفيش أسئلة أو مشاكل طلبة مفتوحة ✓');
      const st = t => (t.kind === 'problem' ? (t.to_sup ? '📣 شكوى للمشرف' : 'مشكلة طالب مفتوحة') : !t.sent_doctor_at ? 'عند مسؤول الدفعة' : !t.reply_at ? `مستني رد ${t.dn || 'الدكتور'} من ${L.fmtDur(Date.now() - t.sent_doctor_at)}` : !t.returned_at ? 'الرد مستني يرجع' : 'مستني يتبعت للطالب');
      return send(chat, `المفتوح (${ts.length}):\n\n${ts.map(t => `#${t.id}${t.priority >= 2 ? ' 🔴' : ''} · دفعة ${bcode(t.batch_id)} · ${st(t)}${t.due_at && Date.now() > t.due_at ? ' ⚠️ عدّى المهلة' : ''}\n${t.body.slice(0, 120)}`).join('\n\n')}`); }
    case 'exam': { if (!staff) return; const bs = L.batchRows(user); return send(chat, 'امتحان لأنهي دفعة؟', kb(pairs(bs.map(b => ({ text: `${b.code}${b.exam_date ? ` (أقرب: ${b.exam_date})` : ''}`.slice(0, 40), callback_data: `ex:${b.id}` }))))); }
    case 'ck': if (user.role === 'coordinator') { const t = require('./coordtasks').today(user.id); return send(chat, `📋 مهام النهارده (بتتحسب لوحدها، مش محتاج تعلّم):\n\n${t.tasks.map(x => `${x.late ? '🔴' : x.open ? '🟡' : '✅'} ${x.label}${x.open ? ` · مستني ${x.open}${x.late ? ` (${x.late} عدّى وقتها)` : x.left_min != null ? ` · فاضل ${x.left_min} دقيقة` : ''}` : ''}`).join('\n')}\n\n📅 ${t.note_reviews}`, kb([...Object.entries(L.WEEKLY).map(([k, v]) => [{ text: `◻️ ${v} (أسبوعي)`.slice(0, 60), callback_data: `ck:${k}` }])])); } return send(chat, `مهام النهارده — دوس على المهمة عشان تعلّم عليها:`, kb(checklistRows(user)));
    case 'rep': return send(chat, L.dailyReportText(L.dailyReport(user)));
    case 'rtq': { const cap = (one('SELECT capacity FROM doctors WHERE user_id=?', user.id) || {}).capacity || 3; setFlow(tg, 'rtq', 'text', {}); return send(chat, `📈 الريت اليومي بتاعك دلوقتي ${cap} محاضرة في اليوم.\nاكتب الريت الجديد والسبب في رسالة واحدة، مثلًا:\n4 - بقى عندي وقت أكتر\nوالطلب هيروح للمشرف يوافق.`); }
    case 'lst': { const bs = L.batchRows(user); if (!bs.length) return send(chat, 'مفيش دفعات.'); setFlow(tg, 'lst', 'pick', {}); // v2.46.8 «📚 حالة محاضرة» moved here from the support bot
      return send(chat, '📚 حالة محاضرة: أنهي دفعة؟', kb(pairs(bs.map(b => ({ text: `${b.code} · ${b.uni}`.slice(0, 40), callback_data: `ls:b:${b.id}` }))))); }
    case 'newq': { const old = one('SELECT * FROM bot_drafts WHERE tg_id=? ORDER BY id DESC', tg); if (old && !['inbox', 'msgpick'].includes(old.stage || '')) return send(chat, `عندك سؤال لسه بتسجله (${draftCount(old)} رسايل). تكمّله ولا تلغيه؟`, kb([[{ text: '▶️ أكمّله', callback_data: old.stage === 'collect' ? `cq:done:${old.id}` : 'noop' }], [{ text: '❌ ألغيه وابدأ جديد', callback_data: `cq:x:${old.id}` }]]));
      if (old) run('DELETE FROM bot_drafts WHERE id=?', old.id);
      const r = run("INSERT INTO bot_drafts(tg_id,stage,created_at) VALUES(?,'collect',?)", String(tg), Date.now());
      return send(chat, '➕ سؤال جديد.\n📝 ابعت رسايل الطالب هنا (نص أو ريكورد أو صورة أو ملف)، ولما تخلص دوس «✅ خلصت».', collectKb(Number(r.lastInsertRowid))); }
    case 'dlv': { const ts = all('SELECT * FROM tickets WHERE returned_at IS NOT NULL AND delivered_at IS NULL AND closed_at IS NULL ORDER BY priority DESC, returned_at LIMIT 10');
      if (!ts.length) return send(chat, 'مفيش ردود مستنية تتبعت ✓');
      for (const t of ts) await notifyCsReturn(t); return; }
    case 'subs': { if (!['cs', 'admin'].includes(user.role)) return; const bs = L.batchRows(user); return send(chat, 'اشتراكات أنهي دفعة؟ (الأرقام من نيرديو لوحدها)', kb(pairs(bs.map(b => ({ text: `${b.code}${b.subs != null ? ` (آخر: ${b.subs})` : ''}`.slice(0, 40), callback_data: `sb:${b.id}` }))))); }
    case 'pen': { const ps = all("SELECT p.*, u.name FROM penalties p JOIN users u ON u.id=p.user_id WHERE p.status='proposed' ORDER BY p.created_at LIMIT 10");
      if (!ps.length) return send(chat, 'مفيش قرارات مستنية ✓');
      for (const p of ps) await send(chat, `${p.name}\n${p.kind}${p.amount ? ` · ${money(p.amount)}` : ''}\nالسبب: ${p.reason}`, kb([[{ text: 'اعتماد ✓', callback_data: `pa:${p.id}:ok` }, { text: 'رفض', callback_data: `pa:${p.id}:no` }]]));
      return; }
    case 'fin': { if (user.role !== 'admin') return send(chat, 'ملخص الحسابات للأدمن بس.'); const rows = all("SELECT id, role FROM users WHERE active=1 AND role!='admin'"), tot = {}; for (const r of rows) { const p = L.payable(r.id); tot[r.role] = (tot[r.role] || 0) + p.net; }
      const sum = Object.values(tot).reduce((s, x) => s + x, 0);
      return send(chat, `المستحق دلوقتي (مااتقفلش):\n${Object.entries(tot).map(([r, v]) => `${RN[r]}: ${money(v)}`).join('\n')}\nالإجمالي: ${money(sum)}\n\nالتفاصيل والتقفيل من اللوحة ← الحسابات.`); }
  }
  return null;
}

async function askMissed(tg, jid) { setFlow(tg, 'lmiss', 'note', { id: jid }); return send(tg, '🧽 اكتب رقم السلايد ووصف اللي فات في رسالة واحدة.\nمثلًا:\n3 لوجو أخضر فوق شمال\n5 مكتوب KFU تحت\n(ولو اسم أو اختصار حطه بين « » أو اكتبه كابيتال)'); }
async function gapNoteDone(chat, tg, user, d, note) { endFlow(tg); const j = one('SELECT * FROM ac_jobs WHERE id=?', d.id); try { const r = await require('./autocoord').decide(user, j, d.mark, { note }); return send(chat, '✓ ' + r.msg); } catch (e) { return send(chat, '⚠️ ' + e.message); } }
async function askGapNote(tg, jid, mark) { setFlow(tg, 'gapn', 'note', { id: jid, mark }); return send(tg, mark === 'before' ? '♻️ اتشرحت فين؟ اكتبها في رسالة (مثلًا: مديول قديم، نيرديو)، أو دوس «من غير».' : '🚫 اتلغت ليه؟ اكتب السبب في رسالة، أو دوس «من غير».', kb([[{ text: '⏭ من غير', callback_data: 'gpn:0' }]])); }
async function askPrice(tg, jid) { setFlow(tg, 'nfp', 'price', { id: jid }); return send(tg, '💰 اكتب السعر الجديد بالرقم:'); }
async function askSendWhy(tg, jid, k, text) { setFlow(tg, 'swhy', 'note', { id: jid, k }); return send(tg, text); }
async function askWhy(tg, changeId, text) { setFlow(tg, 'cwhy', 'note', { id: changeId }); return send(tg, text); }
module.exports = { dlFile, ticketCancelled, tagAcademy, subReply, rpEnsure, setFlow: (...a) => setFlow(...a), flowNow: tg => flowNow(tg), endFlow: tg => endFlow(tg), lastError: () => lastTgError, askGapNote, askPrice, codeOf, ticketCard, askMissed, askWhy, askSendWhy, pauseTicket, resumeTicket, tasksText, reopenOpen, reopenTicket, answer: (q, t) => ans(q, t), editKeyboard: (q, rows) => q.message ? call('editMessageReplyMarkup', { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: rows } }) : null, fileToSupervisor, fileReviewed, notifySelfRev, sendLecFile, lectureCancelled, handleAcademyUpdate, tokenFor, TG, addPart, deliverChat, afterDoctorReply, showMenu, menuAction, notifyCoordDirect, prioLine, lateAlert, transferKb, confirmTransfer, recordTransferProblem, notifyCoordNew, notifyCsReturn, notifyCoordReply, KIND_MIME, call, send, sendFile, sendLecture, sendTicket, notifyPenalty, notifyPriceChange, remind, sendAdmin, handleUpdate: handleUpdateQueued, enabled, fmt, money, forwardFile, getFileUrl };
