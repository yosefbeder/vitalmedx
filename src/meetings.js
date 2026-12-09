'use strict';
// v2.8 meetings: once / weekly / monthly, per academy, invite roles or people,
// link sent per meeting by the organiser, reminders (day before, the morning, 1 hour, start),
// "I joined" only after the meeting starts AND after opening the link from the platform.
// Attendance feeds the "الالتزام بالميتنج" part of the score (no money).
const crypto = require('node:crypto');
const D = require('./db');
const { one, all, run, setting } = D;
const L = require('./logic');

const LIVE = 2 * L.H;          // link + "I joined" stay valid for 2 hours from the start
const HORIZON = 8 * L.DAY;     // recurring meetings get their next dates created this far ahead
const ROLES = { supervisor: 'المشرفين', coordinator: 'مسؤولين الدفعات', cs: 'خدمة العملاء', doctor: 'الدكاترة' };
const DOW = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
const grace = () => Math.max(0, Number(setting('meet_grace_minutes') ?? 5) || 0) * 60e3;
const SECRET = process.env.SESSION_SECRET || 'dev-secret-change-me';
const J = s => { try { return JSON.parse(s || '[]'); } catch { return []; } };
const fail = (code, msg) => { const { HttpError } = require('./actions'); throw new HttpError(code, msg); };

const localAt = (day, hm) => Date.parse(`${day}T${hm}:00${L.tzOffset(Date.parse(day + 'T12:00:00Z'))}`);
const fmtWhen = t => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: L.TZ, weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }).format(t);
const fmtHM = t => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: L.TZ, hour: 'numeric', minute: '2-digit' }).format(t);
function scheduleText(m) {
  if (m.kind === 'weekly') return `كل ${DOW[m.dow]} الساعة ${fmtHM(localAt(L.dayStr(), m.hm))}`;
  if (m.kind === 'monthly') return `يوم ${m.dom} من كل شهر الساعة ${fmtHM(localAt(L.dayStr(), m.hm))}`;
  return `مرة واحدة · ${fmtWhen(m.at)}`;
}

/* ---------- who is invited ---------- */
// a supervisor can only invite the coordinators and doctors of his own batches
function scopeOf(u) {
  if (u.role === 'admin') return null;
  const b = L.batchIds(u), list = b.length ? b.join(',') : '-1';
  return new Set([...all(`SELECT DISTINCT coordinator_id id FROM batches WHERE id IN (${list}) AND coordinator_id IS NOT NULL`), ...all(`SELECT DISTINCT doctor_id id FROM lectures WHERE batch_id IN (${list})`)].map(r => r.id));
}
function people(u) {
  const sc = scopeOf(u);
  return all("SELECT id, name, role FROM users WHERE active=1 AND owner_id IS NULL AND role IN ('supervisor','coordinator','cs','doctor') ORDER BY role, name").filter(x => x.id !== u.id && (!sc || sc.has(x.id)));
}
function invitees(m) {
  const creator = one('SELECT * FROM users WHERE id=?', m.created_by) || { role: 'admin', id: 0 };
  const roles = J(m.roles).filter(r => r in ROLES), ids = new Set(J(m.users).map(Number));
  const allowed = new Set(people(creator).map(x => x.id));
  return all("SELECT id, role FROM users WHERE active=1 AND owner_id IS NULL").filter(x => allowed.has(x.id) && (roles.includes(x.role) || ids.has(x.id))).map(x => x.id);
}

/* ---------- dates ---------- */
function startsBetween(m, from, to) {
  if (m.kind === 'once') return m.at >= from && m.at < to ? [m.at] : [];
  const out = [];
  for (let t = L.dayStart(from) + 12 * L.H; t < to + L.DAY; t += L.DAY) {
    const day = L.dayStr(t), d = new Date(Date.parse(day + 'T12:00:00Z'));
    if (m.kind === 'weekly' ? d.getUTCDay() !== m.dow : d.getUTCDate() !== m.dom) continue;
    const s = localAt(day, m.hm); if (s >= from && s < to) out.push(s);
  }
  return out;
}
function ensure(t = Date.now()) {
  for (const m of all('SELECT * FROM meetings WHERE active=1')) {
    for (const s of startsBetween(m, t - LIVE, t + HORIZON)) {
      if (one('SELECT 1 FROM meeting_occ WHERE meeting_id=? AND start_at=?', m.id, s)) continue;
      const r = run('INSERT INTO meeting_occ(meeting_id,start_at,created_at) VALUES(?,?,?)', m.id, s, t);
      for (const uid of invitees(m)) run('INSERT OR IGNORE INTO meeting_att(occ_id,user_id) VALUES(?,?)', Number(r.lastInsertRowid), uid);
    }
    if (m.kind === 'once' && m.at + LIVE < t) run('UPDATE meetings SET active=0 WHERE id=?', m.id);
  }
}

/* ---------- link that records "opened" ---------- */
const sig = (aid, occ, uid) => crypto.createHmac('sha256', SECRET).update(`meet:${aid}:${occ}:${uid}`).digest('base64url').slice(0, 20);
const base = () => (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const openUrl = (occ, uid) => `${base()}/m/${D.aid()}/${occ}/${uid}/${sig(D.aid(), occ, uid)}`;
const linkLive = (o, t = Date.now()) => !!(o.link && !o.cancelled && t < o.start_at + LIVE);
// GET /m/:aid/:occ/:uid/:sig → note that he opened it, then go to the real meeting link
function openRedirect(aid, occ, uid, s) {
  if (s !== sig(aid, occ, uid)) return { status: 404, text: 'الرابط مش صحيح' };
  return D.withAcademy(aid, () => {
    const o = one('SELECT * FROM meeting_occ WHERE id=?', occ), a = o && one('SELECT * FROM meeting_att WHERE occ_id=? AND user_id=?', occ, uid);
    if (!o || !a) return { status: 404, text: 'الميتنج ده مش ليك' };
    if (!linkLive(o)) return { status: 410, text: o.cancelled ? 'الميتنج ده اتلغى' : 'رابط الميتنج ده انتهى' };
    run('UPDATE meeting_att SET opened_at=? WHERE occ_id=? AND user_id=?', Date.now(), occ, uid);
    return { status: 302, location: o.link };
  });
}

/* ---------- status ---------- */
function attStatus(o, a, t = Date.now()) {
  if (o.cancelled) return 'cancelled';
  if (a.joined_at) return a.joined_at > o.start_at + grace() ? 'late' : 'ok';
  if (t < o.start_at) return 'soon';
  return t < o.start_at + LIVE ? 'live' : 'absent';
}
// share of meetings attended in the window: on time = 1, late = ½, absent = 0; null = no meetings
function meetPct(uid, w) {
  const t = Date.now();
  const rows = all('SELECT o.*, a.joined_at, a.opened_at FROM meeting_att a JOIN meeting_occ o ON o.id=a.occ_id WHERE a.user_id=? AND o.cancelled=0 AND o.start_at>=? AND o.start_at<? AND o.start_at<=?', uid, w.from, w.to, t);
  const done = rows.filter(r => r.joined_at || t >= r.start_at + LIVE);
  if (!done.length) return null;
  // v2.17: on time or early = full; after the grace minutes, one point (of 10) per late minute → 10 late minutes after the grace = 0
  return done.reduce((s, r) => s + (r.joined_at ? Math.max(0, 1 - Math.max(0, Math.ceil((r.joined_at - r.start_at - grace()) / 6e4)) / 10) : 0), 0) / done.length;
}

/* ---------- actions ---------- */
const canOrganise = u => ['admin', 'supervisor'].includes(u.role);
const ownOcc = (u, id) => { const o = one('SELECT o.*, m.title, m.created_by FROM meeting_occ o JOIN meetings m ON m.id=o.meeting_id WHERE o.id=?', id) || fail(404, 'الميتنج مش موجود'); if (u.role !== 'admin' && o.created_by !== u.id) fail(403, 'الميتنج ده مش بتاعك'); return o; };
function create(u, b) {
  if (!canOrganise(u)) fail(403, 'المدير والمشرفين بس');
  const title = String(b.title || '').trim().slice(0, 120) || fail(400, 'اكتب اسم الميتنج');
  const kind = ['once', 'weekly', 'monthly'].includes(b.kind) ? b.kind : fail(400, 'اختار نوع الميتنج');
  const hm = /^([01]\d|2[0-3]):[0-5]\d$/.test(b.hm || '') ? b.hm : fail(400, 'اكتب الساعة');
  let at = null, dow = null, dom = null;
  if (kind === 'once') { at = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? localAt(b.date, hm) : fail(400, 'اختار اليوم'); if (at < Date.now()) fail(400, 'المعاد ده عدّى'); }
  if (kind === 'weekly') { dow = Number(b.dow); if (!(dow >= 0 && dow <= 6)) fail(400, 'اختار يوم الأسبوع'); }
  if (kind === 'monthly') { dom = Number(b.dom); if (!(dom >= 1 && dom <= 28)) fail(400, 'اختار يوم من 1 لـ 28'); }
  const roles = [].concat(b.roles || []).filter(r => r in ROLES), allowed = new Set(people(u).map(x => x.id));
  const users = [].concat(b.users || []).map(Number).filter(id => allowed.has(id));
  if (!roles.length && !users.length) fail(400, 'اختار الميتنج لمين');
  const r = run('INSERT INTO meetings(title,kind,at,dow,dom,hm,roles,users,created_by,active,created_at) VALUES(?,?,?,?,?,?,?,?,?,1,?)', title, kind, at, dow, dom, hm, JSON.stringify(roles), JSON.stringify(users), u.id, Date.now());
  const m = one('SELECT * FROM meetings WHERE id=?', Number(r.lastInsertRowid));
  if (!invitees(m).length) { run('DELETE FROM meetings WHERE id=?', m.id); fail(400, 'مفيش حد في الاختيار ده'); }
  ensure();
  return { id: m.id, invited: invitees(m).length };
}
function stop(u, id) {
  const m = one('SELECT * FROM meetings WHERE id=?', id) || fail(404, 'مش موجود');
  if (u.role !== 'admin' && m.created_by !== u.id) fail(403, 'الميتنج ده مش بتاعك');
  run('UPDATE meetings SET active=0 WHERE id=?', id);
  run('UPDATE meeting_occ SET cancelled=1 WHERE meeting_id=? AND start_at>?', id, Date.now());
}
async function cancelOcc(u, id) {
  const o = ownOcc(u, id); if (o.start_at + LIVE < Date.now()) fail(400, 'الميتنج ده خلص');
  run('UPDATE meeting_occ SET cancelled=1 WHERE id=?', id);
  await toAll(o, `❌ ميتنج «${o.title}» بتاع ${fmtWhen(o.start_at)} اتلغى.`);
}
async function sendLink(u, id, link) {
  const o = ownOcc(u, id); link = String(link || '').trim();
  if (!/^https?:\/\/\S+$/i.test(link) || link.length > 500) fail(400, 'حط رابط صحيح يبدأ بـ https://');
  if (o.cancelled) fail(400, 'الميتنج ده اتلغى'); if (o.start_at + LIVE < Date.now()) fail(400, 'الميتنج ده خلص');
  run('UPDATE meeting_occ SET link=?, link_at=? WHERE id=?', link, Date.now(), id);
  const n = await toAll({ ...o, link }, `🔗 رابط ميتنج «${o.title}»\n🕒 ${fmtWhen(o.start_at)}\n\nافتح الميتنج من الزرار ده. وبعد ما تدخل الميتنج فعلاً دوس «✅ أنا دخلت» (مش قبلها).`, true);
  return { sent: n };
}
function join(u, id) {
  const o = one('SELECT * FROM meeting_occ WHERE id=?', id), a = o && one('SELECT * FROM meeting_att WHERE occ_id=? AND user_id=?', id, u.id);
  if (!o || !a) fail(404, 'الميتنج ده مش ليك');
  const t = Date.now();
  if (o.cancelled) fail(400, 'الميتنج ده اتلغى');
  if (a.joined_at) return { already: true, status: attStatus(o, a) };
  if (t < o.start_at - 2 * L.H) fail(400, `الميتنج لسه بعيد. يبدأ الساعة ${fmtHM(o.start_at)}، واللينك بيوصلك قبلها بساعة.`); // v2.17 joining early counts as on time
  if (t > o.start_at + LIVE) fail(400, 'الميتنج خلص');
  if (!a.opened_at) fail(400, 'افتح الميتنج الأول من زرار «🔗 افتح الميتنج»، وبعد ما تدخل أكّد.');
  run('UPDATE meeting_att SET joined_at=? WHERE occ_id=? AND user_id=?', t, id, u.id);
  // tell his supervisor(s) and the admins when he pressed
  try { const bot = require('./bot'), late = Math.ceil((t - o.start_at) / 6e4), m = one('SELECT title FROM meetings WHERE id=?', o.meeting_id) || {};
    const txt = `📅 ${u.name} دخل «${m.title || 'الميتنج'}» الساعة ${fmtHM(t)} — ${late <= 0 ? 'في الميعاد ✅' : late * 6e4 <= grace() ? `بعد ${late} دقيقة (في السماح)` : `متأخر ${late} دقيقة ⏰`}`;
    const ids = new Set([...all("SELECT id FROM users WHERE role='admin' AND active=1").map(x => x.id), ...all('SELECT DISTINCT supervisor_id id FROM batches WHERE (coordinator_id=? OR supervisor_id=?) AND supervisor_id IS NOT NULL', u.id, u.id).map(x => x.id)]); ids.delete(u.id);
    let sent = false; for (const x of ids) { const p = one('SELECT tg_id FROM users WHERE id=? AND active=1', x); if (p && p.tg_id) { bot.send(p.tg_id, txt).catch(() => null); sent = true; } }
    if (!sent && bot.sendAdmin) bot.sendAdmin(txt).catch(() => null);
  } catch (e) { console.error('meet notify', e.message); }
  return { status: attStatus(o, { joined_at: t }) };
}

/* ---------- messages ---------- */
const joinKb = (o, uid) => ({ reply_markup: { inline_keyboard: [...(linkLive(o) && base() ? [[{ text: '🔗 افتح الميتنج', url: openUrl(o.id, uid) }]] : []), [{ text: '✅ أنا دخلت', callback_data: `mj:${o.id}` }]] } });
async function toAll(o, text, withKb = false) {
  const bot = require('./bot'); let n = 0;
  for (const r of all('SELECT u.id, u.tg_id FROM meeting_att a JOIN users u ON u.id=a.user_id WHERE a.occ_id=? AND u.tg_id IS NOT NULL', o.id)) { if (await bot.send(r.tg_id, text, withKb ? joinKb(o, r.id) : {})) n++; }
  return n;
}
async function tick(t = Date.now()) {
  ensure(t); const bot = require('./bot');
  for (const o of all('SELECT o.*, m.title, m.created_by FROM meeting_occ o JOIN meetings m ON m.id=o.meeting_id WHERE o.cancelled=0 AND o.start_at>? AND o.start_at<?', t - 20 * 60e3, t + 25 * L.H)) {
    const sent = new Set(o.sent || ''), mark = c => { sent.add(c); run('UPDATE meeting_occ SET sent=? WHERE id=?', [...sent].join(''), o.id); };
    const left = o.start_at - t, hm = fmtHM(o.start_at), live = linkLive(o), tail = live ? '\nالرابط في الزرار تحت.' : '';
    const morning = localAt(L.dayStr(o.start_at), setting('meet_morning_time') || '09:00');
    if (!sent.has('d') && left <= L.DAY && left > 3 * L.H && o.created_at <= o.start_at - L.DAY) { mark('d'); await toAll(o, `📅 تذكير: بكره ميتنج «${o.title}» الساعة ${hm}.`); continue; }
    if (!sent.has('m') && t >= morning && left > 70 * 60e3 && L.dayStr(t) === L.dayStr(o.start_at)) { mark('m'); await toAll(o, `📅 النهارده ميتنج «${o.title}» الساعة ${hm}. متتأخرش.${tail}`, live); continue; }
    if (!sent.has('h') && left <= L.H && left > 0) {
      mark('h'); await toAll(o, `⏰ ميتنج «${o.title}» كمان ساعة (الساعة ${hm}).${tail}`, live);
      if (!o.link) { const c = one('SELECT tg_id, role FROM users WHERE id=?', o.created_by) || {}, w = `⚠️ ميتنج «${o.title}» كمان ساعة ولسه مبعتش الرابط. ابعته من صفحة الميتنجات.`; if (c.tg_id) await bot.send(c.tg_id, w); else if (c.role === 'admin') await bot.sendAdmin(w); }
      continue;
    }
    if (!sent.has('s') && left <= 0 && left > -15 * 60e3) { mark('s'); if (live) await toAll(o, `🟢 ميتنج «${o.title}» بدأ.\nافتحه من الزرار، وبعد ما تدخل فعلاً دوس «✅ أنا دخلت». بعد ${Math.round(grace() / 60e3)} دقايق من البداية بيتحسب تأخير.`, true); }
  }
}
async function onCallback(q, user) {
  const ans = text => require('./bot').call('answerCallbackQuery', { callback_query_id: q.id, ...(text ? { text, show_alert: true } : {}) });
  if (!user) return ans();
  try { const r = join(user, Number(q.data.split(':')[1])); return ans(r.already ? 'إنت أكدت قبل كده ✓' : r.status === 'late' ? 'اتسجل إنك دخلت، بس متأخر ⏰' : 'اتسجل إنك دخلت ✓ في معادك'); }
  catch (e) { return ans(e.message); }
}

/* ---------- views ---------- */
function mine(u, t = Date.now()) {
  return all('SELECT o.*, m.title, m.kind, a.opened_at, a.joined_at FROM meeting_att a JOIN meeting_occ o ON o.id=a.occ_id JOIN meetings m ON m.id=o.meeting_id WHERE a.user_id=? AND o.start_at>? ORDER BY o.start_at', u.id, t - 31 * L.DAY)
    .map(o => ({ id: o.id, title: o.title, start_at: o.start_at, when: fmtWhen(o.start_at), status: attStatus(o, o), opened: !!o.opened_at, joined_at: o.joined_at, open_url: linkLive(o, t) ? `/m/${D.aid()}/${o.id}/${u.id}/${sig(D.aid(), o.id, u.id)}` : null, can_join: !o.cancelled && !o.joined_at && t >= o.start_at - 2 * L.H && t <= o.start_at + LIVE }));
}
function organiser(u, t = Date.now()) {
  if (!canOrganise(u)) return null;
  const own = u.role === 'admin' ? '' : ' AND m.created_by=' + Number(u.id), names = Object.fromEntries(all('SELECT id, name FROM users').map(x => [x.id, x.name]));
  const meetings = all(`SELECT m.* FROM meetings m WHERE m.active=1 ${own} ORDER BY m.id DESC`).map(m => ({ id: m.id, title: m.title, schedule: scheduleText(m), who: [...J(m.roles).map(r => ROLES[r]), ...J(m.users).map(id => names[id]).filter(Boolean)].join('، '), by: names[m.created_by], invited: invitees(m).length }));
  const occs = all(`SELECT o.*, m.title FROM meeting_occ o JOIN meetings m ON m.id=o.meeting_id WHERE o.start_at>? AND o.start_at<? ${own} ORDER BY o.start_at`, t - 31 * L.DAY, t + HORIZON).map(o => {
    const att = all('SELECT a.*, u.name, u.role FROM meeting_att a JOIN users u ON u.id=a.user_id WHERE a.occ_id=? ORDER BY u.role, u.name', o.id).map(a => ({ name: a.name, role: a.role, status: attStatus(o, a), joined_at: a.joined_at, opened: !!a.opened_at }));
    const c = s => att.filter(a => a.status === s).length;
    return { id: o.id, title: o.title, start_at: o.start_at, when: fmtWhen(o.start_at), cancelled: !!o.cancelled, link: o.link, link_live: linkLive(o, t), past: t > o.start_at + LIVE, started: t >= o.start_at, att, n: att.length, ok: c('ok'), late: c('late'), absent: c('absent') };
  });
  return { meetings, occs, people: people(u), roles: ROLES, grace: Math.round(grace() / 60e3) };
}

module.exports = { ROLES, LIVE, ensure, tick, create, stop, cancelOcc, sendLink, join, mine, organiser, meetPct, openRedirect, onCallback, attStatus, invitees, people, localAt };
