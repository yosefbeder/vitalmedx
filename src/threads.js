'use strict';
// v2.12 "open threads": everyone sees what is open for them as buttons under the chat (Telegram reply keyboard)
// and in the dashboard sidebar. They pick a thread themselves; the bot never guesses where a message belongs.
// A thread is a question/problem (ticket) or a direct conversation with one person.
const D = require('./db');
const { one, all, run } = D;
const L = require('./logic');

const CHAT_IDLE = 3 * L.DAY;     // a conversation nobody wrote in for 3 days leaves the list (comes back on a new message)
const MAX_BTNS = 8;
const short = (s, n) => { s = String(s || '').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const first = s => short(String(s || '').replace(/^د\.?\s*/, 'د. ').split(/\s+/).slice(0, 2).join(' '), 14);

const isCsSide = u => u.role === 'cs' || u.role === 'admin';
const canCoord = (u, t) => u.role === 'admin' || one('SELECT 1 FROM batches WHERE id=? AND (coordinator_id=? OR supervisor_id=?)', t.batch_id, u.id, u.id);
// last time something reached this person about the thread
const tkMsgsTo = (uid, tid) => (one("SELECT MAX(created_at) m FROM messages WHERE to_id=? AND body LIKE ?", uid, `[بخصوص السؤال #${tid}]%`) || {}).m || 0;
const seenAt = (uid, key) => (one('SELECT at FROM thread_seen WHERE user_id=? AND key=?', uid, key) || {}).at || 0;
function markSeen(uid, key) { run('INSERT INTO thread_seen(user_id,key,at) VALUES(?,?,?) ON CONFLICT(user_id,key) DO UPDATE SET at=excluded.at', uid, key, Date.now()); }

// who is holding the ticket right now (to show on the button)
function holderName(t) {
  if (t.reply_at && t.kind === 'question') return 'خدمة العملاء';
  if (t.sent_doctor_at && t.doctor_id && !t.reply_at) return first((one('SELECT name FROM users WHERE id=?', t.doctor_id) || {}).name);
  const c = one(`SELECT u.name FROM batches b JOIN users u ON u.id=b.${t.to_sup ? 'supervisor_id' : 'coordinator_id'} WHERE b.id=?`, t.batch_id);
  return first(c ? c.name : 'مسؤول الدفعة');
}

function ticketsFor(u) {
  const T = Date.now();
  let ts = [];
  if (isCsSide(u)) {
    ts = all("SELECT * FROM tickets WHERE closed_at IS NULL AND (created_by=? OR (returned_at IS NOT NULL AND created_by IN (SELECT id FROM users WHERE role IN ('cs','admin'))))", u.id);
  } else if (u.role === 'coordinator') {
    ts = all('SELECT t.* FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.closed_at IS NULL AND t.to_sup=0 AND b.coordinator_id=? AND t.reply_at IS NULL', u.id);
  } else if (u.role === 'supervisor') {
    ts = all('SELECT t.* FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.closed_at IS NULL AND b.supervisor_id=? AND t.reply_at IS NULL AND (t.to_sup=1 OR b.coordinator_id IS NULL)', u.id);
  } else if (u.role === 'doctor') {
    ts = all('SELECT * FROM tickets WHERE closed_at IS NULL AND doctor_id=? AND sent_doctor_at IS NOT NULL AND reply_at IS NULL', u.id);
  }
  return ts.map(t => {
    const key = 't' + t.id;
    let last = Math.max(tkMsgsTo(u.id, t.id), (one('SELECT MAX(created_at) m FROM ticket_parts WHERE ticket_id=? AND by<>?', t.id, u.id) || {}).m || 0);
    if (isCsSide(u)) last = Math.max(last, t.returned_at || 0);
    else if (u.role === 'doctor') last = Math.max(last, t.sent_doctor_at || 0);
    else last = Math.max(last, t.created_at);
    const ready = isCsSide(u) && !!t.returned_at, unread = last > seenAt(u.id, key);
    const who = isCsSide(u) ? holderName(t) : short(t.student || (t.kind === 'problem' ? 'مشكلة' : 'سؤال'), 12);
    const tag = isCsSide(u) ? short(t.student || (t.kind === 'problem' ? 'مشكلة' : 'سؤال'), 12) : '';
    const label = `${t.paused_at ? '⏸ ' : unread ? '🔴 ' : ready ? '✅ ' : ''}#${t.id}${tag ? ' ' + tag : ''} · ${who}`;
    return { key, kind: 'ticket', id: t.id, label, unread, ready, last: last || t.created_at, urgent: (t.priority || 1) >= 2 || (t.due_at && t.due_at < T) };
  });
}
function chatsFor(u) {
  const T = Date.now(), out = [];
  const rows = all('SELECT CASE WHEN from_id=? THEN to_id ELSE from_id END other, MAX(created_at) last FROM messages WHERE (from_id=? OR to_id=?) AND created_at>? AND body NOT LIKE ? GROUP BY other', u.id, u.id, u.id, T - CHAT_IDLE, '[بخصوص السؤال #%');
  for (const r of rows) {
    const o = one('SELECT id, name, role, active FROM users WHERE id=?', r.other); if (!o || !o.active) continue;
    const [a, b] = [Math.min(u.id, o.id), Math.max(u.id, o.id)], cl = one('SELECT closed_at FROM chat_state WHERE a=? AND b=?', a, b);
    if (cl && cl.closed_at >= r.last) continue;
    const key = 'c' + o.id, lastIn = (one('SELECT MAX(created_at) m FROM messages WHERE from_id=? AND to_id=? AND body NOT LIKE ?', o.id, u.id, '[بخصوص السؤال #%') || {}).m || 0;
    const unread = lastIn > seenAt(u.id, key);
    out.push({ key, kind: 'chat', id: o.id, label: `${unread ? '🔴 ' : ''}💬 ${first(o.name)}`, unread, last: r.last });
  }
  return out;
}
// what is open for this person, most important first
function openFor(u) {
  const items = [...ticketsFor(u), ...chatsFor(u)];
  items.sort((x, y) => (y.unread - x.unread) || ((y.ready || 0) - (x.ready || 0)) || ((y.urgent || 0) - (x.urgent || 0)) || (y.last - x.last));
  // labels must be unique (they are what the person taps)
  const seen = new Set(); for (const it of items) { let l = it.label, i = 2; while (seen.has(l)) l = `${it.label} (${i++})`; it.label = l; seen.add(l); }
  return items;
}

/* ---------- Telegram reply keyboard ---------- */
const NEW = '➕ جديد', MENU = '📋 القايمة', MORE = '📂 كل المفتوح', SEARCH = '🔎 بحث بالكود'; // v2.46.16 the search by code has its own button
function keyboardFor(u) {
  const items = openFor(u), shown = items.slice(0, MAX_BTNS), rows = [];
  for (let i = 0; i < shown.length; i += 2) rows.push(shown.slice(i, i + 2).map(x => ({ text: x.label })));
  rows.push([{ text: NEW }, { text: SEARCH }, { text: items.length > MAX_BTNS ? MORE : MENU }]);
  const map = Object.fromEntries(items.map(x => [x.label, x.key]));
  return { markup: { keyboard: rows, resize_keyboard: true, is_persistent: true, input_field_placeholder: items.length ? 'اختار من تحت، أو اكتب في اللي فاتحه' : 'اكتب أو اختار ➕ جديد' }, map, sig: JSON.stringify(rows), items };
}
// remember what the buttons mean for this person.
// v2.15.3: Telegram hides a reply keyboard when the message that carried it is deleted, so the keyboard now rides on
// real messages: plain bot messages pick it up (bot.send), and a new open item sends one short silent line that stays.
async function refresh(u, { text = null, force = false, extra = {} } = {}) {
  if (!u || !u.tg_id) return null;
  const bot = require('./bot'), k = keyboardFor(u), old = one('SELECT map, sig FROM thread_kb WHERE tg_id=?', String(u.tg_id));
  run('INSERT INTO thread_kb(tg_id,map,sig,at) VALUES(?,?,?,?) ON CONFLICT(tg_id) DO UPDATE SET map=excluded.map, at=excluded.at', String(u.tg_id), JSON.stringify(k.map), old ? old.sig : '', Date.now());
  if (text) { run('UPDATE thread_kb SET sig=? WHERE tg_id=?', k.sig, String(u.tg_id)); return bot.send(u.tg_id, text, { ...extra, reply_markup: k.markup }); }
  if (!force && old && old.sig === k.sig) return null;
  const before = new Set(Object.keys(old && old.map ? JSON.parse(old.map) : {})), added = Object.keys(k.map).filter(l => !before.has(l));
  if (!added.length && !force) return null; // only removals/answers: the next ordinary message brings the fresh keyboard
  run('UPDATE thread_kb SET sig=? WHERE tg_id=?', k.sig, String(u.tg_id));
  const n = Object.keys(k.map).length;
  return bot.send(u.tg_id, n ? `📂 المفتوح عندك: ${n} — الزراير تحت` : '📂 مفيش حاجة مفتوحة عندك', { reply_markup: k.markup, disable_notification: true, _kb: 1 });
}
// the current keyboard for a chat (to attach to an ordinary message), or null
function markupFor(tg) {
  const u = one('SELECT * FROM users WHERE tg_id=? AND active=1', String(tg)); if (!u) return null;
  const k = keyboardFor(u); run('INSERT INTO thread_kb(tg_id,map,sig,at) VALUES(?,?,?,?) ON CONFLICT(tg_id) DO UPDATE SET map=excluded.map, sig=excluded.sig, at=excluded.at', String(tg), JSON.stringify(k.map), k.sig, Date.now());
  return k.markup;
}
async function refreshIds(ids) { for (const id of new Set(ids.filter(Boolean))) { const u = one('SELECT * FROM users WHERE id=? AND active=1', id); if (u) await refresh(u).catch(e => console.error('kb', e)); } }
// everyone a ticket concerns
function peopleOf(t) { if (!t) return []; // (a ticket deleted meanwhile)
  const b = one('SELECT coordinator_id, supervisor_id FROM batches WHERE id=?', t.batch_id) || {};
  return [t.created_by, t.doctor_id, b.coordinator_id, b.supervisor_id, ...all("SELECT id FROM users WHERE role='cs' AND active=1").map(x => x.id)];
}
const touchTicket = t => refreshIds(peopleOf(typeof t === 'number' ? one('SELECT * FROM tickets WHERE id=?', t) : t));
// periodic: keep every linked person's buttons right (catches dashboard actions too)
async function sync() {
  // once after v2.15.3: everyone with open items gets the keyboard back (the old silent messages were deleted, which hid it)
  const first = run("INSERT OR IGNORE INTO alert_log(key,at) VALUES('kb_v2',?)", Date.now()).changes > 0;
  const srch = run("INSERT OR IGNORE INTO alert_log(key,at) VALUES('kb_v24616',?)", Date.now()).changes > 0; // v2.46.16 once: everyone gets the keyboard with «🔎 بحث بالكود»
  for (const u of all('SELECT * FROM users WHERE active=1 AND tg_id IS NOT NULL')) await refresh(u, { force: srch || (first && openFor(u).length > 0) }).catch(() => null);
}
function keyFromText(tg, text) {
  const r = one('SELECT map FROM thread_kb WHERE tg_id=?', String(tg)); if (!r) return null;
  try { return JSON.parse(r.map)[text] || null; } catch { return null; }
}
function closeChat(u, otherId) { const [a, b] = [Math.min(u.id, otherId), Math.max(u.id, otherId)]; run('INSERT INTO chat_state(a,b,closed_at,closed_by) VALUES(?,?,?,?) ON CONFLICT(a,b) DO UPDATE SET closed_at=excluded.closed_at, closed_by=excluded.closed_by', a, b, Date.now(), u.id); }

/* ---------- a question coming back: reminder after 3h, closed by itself after 24h ---------- */
async function tick(t = Date.now()) {
  const bot = require('./bot'), remindH = Number(D.setting('cs_remind_hours') ?? 3) || 3, autoH = Number(D.setting('cs_autoclose_hours') ?? 24) || 24;
  // v2.41 a paused question: one reminder to customer service after N hours (default 24) if the student still hasn't answered
  const pH = Number(D.setting('pause_remind_hours') || 24) || 24;
  for (const tk of all('SELECT * FROM tickets WHERE closed_at IS NULL AND paused_at IS NOT NULL AND paused_at<? AND (pause_reminded_at IS NULL OR pause_reminded_at<?)', t - pH * L.H, t - pH * L.H)) {
    run('UPDATE tickets SET pause_reminded_at=? WHERE id=?', t, tk.id);
    const to = all("SELECT tg_id FROM users WHERE role='cs' AND active=1 AND tg_id IS NOT NULL"); const list = to.length ? to : all('SELECT tg_id FROM users WHERE id=? AND tg_id IS NOT NULL', tk.paused_by || 0);
    for (const c of list) await bot.send(c.tg_id, `⏸ ${tk.kind === 'problem' ? 'المشكلة' : 'السؤال'} #${tk.id}${tk.student ? ` (${tk.student})` : ''} واقف من ${L.fmtDur(t - tk.paused_at)} مستني الطالب. الطالب رد؟`, { reply_markup: { inline_keyboard: [[{ text: '▶️ الطالب رد، كمّل', callback_data: `tpb:${tk.id}` }], [{ text: '✅ اقفله', callback_data: `tc:${tk.id}` }]] } });
  }
  // v2.46.8 a reply that reached customer service and wasn't sent to the student yet: one reminder every 10 minutes listing all of them (so the half hour never runs out)
  const every = (Number(D.setting('cs_remind_min') || 10) || 10) * 60e3, wait = [];
  for (const tk of all('SELECT * FROM tickets WHERE closed_at IS NULL AND paused_at IS NULL AND returned_at IS NOT NULL AND delivered_at IS NULL AND returned_at<? ORDER BY returned_at', t - every)) {
    if (tk.returned_at < t - autoH * L.H) { run("UPDATE tickets SET closed_at=?, auto_closed=1, resolution=COALESCE(resolution,'اتقفل تلقائي (محدش دوس «اتبعت للطالب»)') WHERE id=?", t, tk.id); await touchTicket(tk); continue; }
    if (tk.cs_reminded_at && tk.cs_reminded_at > t - every + 30e3) continue; wait.push(tk); }
  if (wait.length) { for (const tk of wait) run('UPDATE tickets SET cs_reminded_at=? WHERE id=?', t, tk.id);
    const txt = `⏰ ردود جاهزة لسه ما اتبعتتش للطالب (${wait.length}):\n${wait.slice(0, 15).map(tk => `• #${tk.id}${tk.student ? ` (${tk.student})` : ''} · جاهز من ${L.fmtDur(t - tk.returned_at)}`).join('\n')}\n\nابعت الرد للطالب ودوس «✅ اتبعت» (أو اقفله لو خلص).`;
    const kb = { inline_keyboard: wait.slice(0, 10).map(tk => [{ text: `✅ #${tk.id} اتبعت للطالب`, callback_data: `tc:${tk.id}` }]) };
    for (const c of all("SELECT tg_id FROM users WHERE role='cs' AND active=1 AND tg_id IS NOT NULL")) await bot.send(c.tg_id, txt, { reply_markup: kb }).catch(() => null); }
  void remindH;
  await sync();
}

module.exports = { markupFor, openFor, keyboardFor, refresh, refreshIds, touchTicket, peopleOf, sync, keyFromText, markSeen, closeChat, tick, holderName, NEW, MENU, MORE, SEARCH, CHAT_IDLE };
