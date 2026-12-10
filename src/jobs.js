'use strict';
const fs = require('node:fs');
const path = require('node:path');
const D = require('./db');
const { all, run, one, setting, num, DATA_DIR } = D;
const L = require('./logic');
const bot = require('./bot');

const mark = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v);
const last = k => (one('SELECT value FROM settings WHERE key=?', k) || {}).value;

// v2.30 an hour before the task-list deadline: remind each supervisor of the items still without a note (once a day)
async function supChecklistReminder(T = Date.now()) {
  const dl = L.ckDeadline(L.dayStr(T)); if (T < dl - 3600e3 || T > dl) return;
  for (const u of all("SELECT * FROM users WHERE role='supervisor' AND active=1 AND tg_id IS NOT NULL AND owner_id IS NULL")) {
    const r = L.supervisorChecklist(u.id, L.dayStr(T)), miss = r.items.filter(i => !(i.done && i.note.trim().length >= r.note_min));
    if (!miss.length || !once(`supck:${u.id}:${L.dayStr(T)}`)) continue;
    await bot.send(u.tg_id, `📋 فاضل ساعة على تقرير اليوم.\nلسه ${miss.length} مهمة من ${r.items.length} ما اتكتبش تحتها بيان:\n${miss.map(i => '• ' + i.label).join('\n')}\n\nاكتب عملت إيه في كل واحدة من «مهام اليوم» في الداشبورد. المهمة من غير بيان ما بتتحسبش.`).catch(() => null);
  }
}
const once = key => run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', key, Date.now()).changes > 0;
// fire the latest threshold reached that wasn't sent yet (thresholds already passed are marked together → one message)
function stepHit(prefix, elapsed, list, unit) {
  const hit = list.filter(x => elapsed >= x * unit); let fresh = false;
  for (const x of hit) if (once(`${prefix}:${x}`)) fresh = true;
  return fresh ? hit.at(-1) : null;
}
const tgOf = id => (id ? (one('SELECT tg_id FROM users WHERE id=? AND active=1', id) || {}).tg_id : null);
let SILENT = false;
async function sendMany(chats, text) { if (SILENT) return; const seen = new Set(); for (const c of chats) if (c && !seen.has(String(c))) { seen.add(String(c)); await bot.send(c, text); } }
const csChats = () => all("SELECT tg_id FROM users WHERE role='cs' AND active=1 AND tg_id IS NOT NULL").map(x => x.tg_id);
const adminChats = () => [process.env.ADMIN_CHAT_ID, ...all("SELECT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL").map(x => x.tg_id)];
const fmtT = t => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: L.TZ, hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'numeric' }).format(t);
async function reminders(silent = false) {
  SILENT = silent; try { await remindersInner(); } finally { SILENT = false; }
}
async function remindersInner() {
  const now = Date.now(), D = L.deadline(), M = 60e3;
  // doctor: reminders before the deadline (several, admin-defined), then one late alert per day of delay
  const before = L.numList('remind_before_hours');
  for (const l of all('SELECT * FROM lectures WHERE (video_at IS NULL OR q_at IS NULL)')) {
    const left = l.sent_at + D - now;
    if (left > 0) { const hit = before.filter(h => left <= h * L.H); let fresh = false; for (const h of hit) if (once(`rb:${l.id}:${h}`)) fresh = true; if (fresh && !SILENT) await bot.remind(l, false); }
    else if (!l.excused && !l.deferred) { const day = Math.floor(-left / L.DAY) + 1; if (once(`late:${l.id}:${day}`)) { run('UPDATE lectures SET overdue_notified=1, late_alerted=1 WHERE id=?', l.id); if (!SILENT) await bot.lateAlert(l, day); } }
  }
  const bInfo = bid => one('SELECT b.code, b.coordinator_id, b.supervisor_id, c.name cn FROM batches b LEFT JOIN users c ON c.id=b.coordinator_id WHERE b.id=?', bid) || {};
  // coordinator: files approved but not uploaded
  const upLim = num('upload_minutes') * M, upList = L.numList('upload_alert_minutes');
  for (const l of all('SELECT * FROM lectures WHERE video_ok_at IS NOT NULL AND q_ok_at IS NOT NULL AND uploaded_at IS NULL')) {
    const el = now - Math.max(l.video_ok_at, l.q_ok_at), m = stepHit(`up:${l.id}`, el, upList, M); if (m == null) continue;
    const b = bInfo(l.batch_id), late = L.uploadLate(l);
    await sendMany([tgOf(b.coordinator_id), late && tgOf(b.supervisor_id)], `${late ? '⏰ متأخر: ' : '⏳ تذكير: '}محاضرة #${l.id} ${l.name} (دفعة ${b.code}) اتعتمدت من ${L.fmtDur(el)} ولسه مااترفعتش على Nerdio وقناة تليجرام.${late ? `\nالمسؤول: ${b.cn || '—'}. المشرف يقدر يسجّل الرفع بنفسه من اللوحة.` : ''}`);
  }
  // v2.16 supervisor didn't confirm a lecture file in time → remind him once, tell the admin once
  for (const l of all('SELECT l.*, b.supervisor_id, b.code FROM lectures l JOIN batches b ON b.id=l.batch_id WHERE l.fr_sent_at IS NOT NULL AND l.fr_at IS NULL AND l.fr_sent_at>?', now - 7 * L.DAY)) {
    if (L.bizMs('supervisor', l.fr_sent_at, now, l.supervisor_id) <= L.timing('supervisor', l.supervisor_id).review * M) continue;
    if (once(`frl:${l.id}`)) await sendMany([tgOf(l.supervisor_id)], `⏰ ملف المحاضرة #${l.id} «${l.name}» (دفعة ${l.code}) لسه ما اتأكدتش منه، والمهلة عدّت. راجعه ودوس «اتأكدت» من البوت أو من صفحة «الملفات المرسلة».`);
  }
  // tickets
  const csLim = L.timing('cs').q * M;
  const sendList = L.numList('send_alert_minutes'), retList = L.numList('return_alert_minutes'), delList = L.numList('deliver_alert_minutes'), dueList = L.numList('due_alert_minutes');
  for (const t of all('SELECT * FROM tickets WHERE closed_at IS NULL')) {
    const b = bInfo(t.batch_id), head = `${t.kind === 'problem' ? 'المشكلة' : 'السؤال'} #${t.id} (دفعة ${b.code})${t.priority >= 2 ? ' 🔴' : ''}`;
    if (t.kind === 'question' && !t.sent_doctor_at) {
      const el = now - t.created_at, m = stepHit(`snd:${t.id}`, el, sendList, M);
      if (m != null) { const late = L.qLate(t); await sendMany([tgOf(b.coordinator_id), late && tgOf(b.supervisor_id)], `${late ? '⏰' : '⏳'} ${head} لسه مااتبعتش للدكتور من ${L.fmtDur(el)}.${late ? `\nالمسؤول: ${b.cn || '—'}. المشرف يقدر يبعته بنفسه.` : ''}`); }
    } else if (t.sent_doctor_at && !t.reply_at && !t.returned_at && !t.due_at) {
      const el = now - t.sent_doctor_at, m = stepHit(`drp:${t.id}`, el, L.numList('doctor_reply_alert_hours'), L.H);
      if (m != null) { const dn = (one('SELECT name FROM users WHERE id=?', t.doctor_id) || {}).name || 'الدكتور';
        await sendMany([tgOf(t.doctor_id)], `⏳ تذكير: ${t.kind === 'problem' ? 'المشكلة' : 'السؤال'} #${t.id}${t.priority >= 2 ? ' 🔴' : ''} مستني ردك من ${L.fmtDur(el)}.`);
        await sendMany([tgOf(b.coordinator_id)], `⏰ ${dn} مارد على ${head} من ${L.fmtDur(el)}.\nكلّمه من /msg.`); }
    } else if (t.reply_at && !t.returned_at && t.kind === 'question') {
      const el = now - t.reply_at, m = stepHit(`ret:${t.id}`, el, retList, M);
      if (m != null) { const late = L.qLate(t); await sendMany([tgOf(b.coordinator_id), late && tgOf(b.supervisor_id)], `${late ? '⏰' : '⏳'} الدكتور رد على ${head} من ${L.fmtDur(el)} والرد لسه مارجعش لخدمة العملاء.${late ? `\nالمسؤول: ${b.cn || '—'}. المشرف يقدر يرجّعه بنفسه.` : ''}`); }
    } else if (t.returned_at && !t.delivered_at) {
      const el = now - t.returned_at, m = stepHit(`dlv:${t.id}`, el, delList, M);
      if (m != null) { const late = el > csLim; if (!SILENT) for (const c of new Set(csChats().map(String))) await bot.send(c, `${late ? '⏰' : '⏳'} الرد على ${head} رجع لخدمة العملاء من ${L.fmtDur(el)} ولسه ماوصلش للطالب.`, { reply_markup: { inline_keyboard: [[{ text: '📨 افتح الرد', callback_data: `tho:t${t.id}` }, { text: '✅ اتبعت للطالب', callback_data: `tc:${t.id}` }]] } }); if (late) await sendMany(adminChats(), `⏰ الرد على ${head} رجع لخدمة العملاء من ${L.fmtDur(el)} ولسه ماوصلش للطالب.`); }
    }
    // v2.15.1: the answer never reached customer service on Telegram → try again every 10 minutes, tell the admins once
    if (t.returned_at && !t.delivered_at && !t.cs_notified_at && now - t.returned_at > 60e3 && once(`csn:${t.id}:${Math.floor(now / 6e5)}`)) {
      const ok = SILENT ? true : await bot.notifyCsReturn(one('SELECT * FROM tickets WHERE id=?', t.id));
      if (!ok && once(`csnfail:${t.id}`)) await sendMany(adminChats(), `⚠️ الرد على ${head} مش راضي يوصل لخدمة العملاء على التليجرام.\nالسبب: ${(one('SELECT cs_notify_err FROM tickets WHERE id=?', t.id) || {}).cs_notify_err || '—'}\nالرد موجود في اللوحة في «الأسئلة والمشاكل».`);
    }
    // the deadline CS chose for this ticket
    if (t.due_at) {
      const h = L.ticketHolder(t), holder = h === 'doctor' ? [tgOf(t.doctor_id)] : h === 'cs' ? csChats() : h === 'supervisor' ? [tgOf(b.supervisor_id)] : [tgOf(b.coordinator_id)];
      if (now < t.due_at) { const left = t.due_at - now, hit = dueList.filter(x => left <= x * M); let fresh = false; for (const x of hit) if (once(`due:${t.id}:${x}`)) fresh = true;
        if (fresh) {
          if (h === 'cs' && t.returned_at) { if (!SILENT) for (const c of new Set(holder.filter(Boolean).map(String))) await bot.send(c, `📨 الرد على ${head} جاهز عندك ولسه ماوصلش للطالب.\nباقي ${L.fmtDur(left)} على المهلة. ابعته للطالب ودوس «اتبعت للطالب».`, { reply_markup: { inline_keyboard: [[{ text: '📨 افتح الرد', callback_data: `tho:t${t.id}` }, { text: '✅ اتبعت للطالب', callback_data: `tc:${t.id}` }]] } }); }
          else await sendMany(holder, `⏳ ${h === 'doctor' ? `${t.kind === 'problem' ? 'المشكلة' : 'السؤال'} #${t.id}${t.priority >= 2 ? ' 🔴' : ''}` : head}: باقي ${L.fmtDur(left)} على المهلة المطلوبة للرد.${h === 'doctor' ? '' : `\nواقف عند: ${h === 'supervisor' ? 'المشرف' : h === 'cs' ? 'خدمة العملاء' : 'المسؤول'}`}`);
        } }
      else if (once(`due:${t.id}:over`)) {
        const who = h === 'supervisor' ? 'المشرف' : h === 'doctor' ? `الدكتور ${(one('SELECT name FROM users WHERE id=?', t.doctor_id) || {}).name || ''}` : h === 'cs' ? 'خدمة العملاء' : `المسؤول ${b.cn || ''}`;
        if (h === 'doctor') await sendMany(holder, `⚠️ ${t.kind === 'problem' ? 'المشكلة' : 'السؤال'} #${t.id} عدّى المهلة المطلوبة للرد. رد عليه دلوقتي.`);
        await sendMany([...(h === 'doctor' ? [] : holder), t.to_sup ? null : tgOf(b.coordinator_id), tgOf(b.supervisor_id), ...adminChats()], `⚠️ ${head} عدّى المهلة اللي اتحددت (${fmtT(t.due_at)}).\nواقف عند: ${who}`);
      }
    }
  }
  // transfers nobody confirmed within 24h
  for (const t of all("SELECT t.id, u.name FROM transfer_msgs t JOIN users u ON u.id=t.user_id WHERE t.needs_confirm=1 AND t.confirmed_at IS NULL AND t.problem IS NULL AND t.reminded=0 AND t.created_at<?", now - L.DAY)) {
    run('UPDATE transfer_msgs SET reminded=1 WHERE id=?', t.id);
    await bot.sendAdmin(`⏳ ${t.name} لسه ماأكدش استلام التحويل من 24 ساعة.\nكلّمه من الحسابات (زرار الواتساب أو التليجرام).`);
  }
}
function dailySummaryText() {
  return L.dailyReportText(L.dailyReport({ role: 'admin', id: 0 })) + '\n\nالتفاصيل وبرومبت التحليل في اللوحة: التقارير.';
}
async function backup() {
  const tag = D.aid() === 1 ? '' : `a${D.aid()}-`, file = path.join(DATA_DIR, `backup-${tag}${L.dayStr()}.db`);
  try { fs.rmSync(file, { force: true }); D.cur().exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`); } catch (e) { console.error('backup', e.message); return null; }
  const chat = process.env.BACKUP_CHAT_ID;
  if (chat) await bot.sendFile('sendDocument', 'document', chat, fs.readFileSync(file), path.basename(file), `نسخة احتياطية ${setting('brand')} ${L.dayStr()}`);
  if (D.aid() === 1) try { fs.copyFileSync(path.join(DATA_DIR, 'core.db'), path.join(DATA_DIR, `backup-core-${L.dayStr()}.db`)); } catch {}
  const re = D.aid() === 1 ? /^backup-(core-)?\d{4}-.*\.db$/ : new RegExp(`^backup-${tag}\\d{4}-.*\\.db$`);
  for (const f of fs.readdirSync(DATA_DIR).filter(f => re.test(f)).sort().slice(0, D.aid() === 1 ? -14 : -7)) fs.rmSync(path.join(DATA_DIR, f), { force: true });
  return file;
}
async function autoPenalties() {
  const AP = require('./autopen');
  for (const x of AP.apply()) { const p = one('SELECT * FROM penalties WHERE id=?', x.id); if (p) await bot.notifyPenalty(p, x.fresh ? 'new' : 'raise'); }
}
async function tick() { for (const a of D.academies()) await D.withAcademy(a.id, tickOne); try { const BK = require('./bank'); BK.importAll(); await BK.tick(); } catch (e) { console.error('bank', e); } try { await require('./claude').tick(); } catch (e) { console.error('claude brief', e); } }
async function tickOne() {
  try {
    if (!last('alerts_primed_v17')) { await reminders(true); mark('alerts_primed_v17', String(Date.now())); } // after upgrade: no burst for things already pending
    await reminders();
    try { await require('./feedback').tick(); } catch (e) { console.error('fb tick', e); }
    try { await require('./modules').tick(); } catch (e) { console.error('modules tick', e); }
    try { await require('./leaders').tick(); } catch (e) { console.error('leaders tick', e); }
    try { L.updateDeferrals(); } catch (e) { console.error('deferrals', e); }
    try { await supChecklistReminder(); } catch (e) { console.error('sup checklist reminder', e); }
    await autoPenalties();
    try { await require('./overseer').tick(); } catch (e) { console.error('overseer', e); }
    try { await require('./digest').tick(); } catch (e) { console.error('digest', e); }
    try { await require('./monthly').tick(); } catch (e) { console.error('monthly', e); }
    try { await require('./meetings').tick(); } catch (e) { console.error('meetings', e); }
    try { await require('./threads').tick(); } catch (e) { console.error('threads', e); }
    const hm = L.localHM(), today = L.dayStr();
    if (hm >= setting('report_time') && last('last_report') !== today) { mark('last_report', today); await bot.sendAdmin(dailySummaryText()); }
    if (hm >= setting('backup_time') && last('last_backup') !== today) { mark('last_backup', today); await backup(); }
    run('DELETE FROM bot_pending WHERE created_at<?', Date.now() - 3 * L.DAY);
  } catch (e) { console.error('tick', e); }
}
function start() { setTimeout(tick, 5000); return setInterval(tick, 60e3); }
module.exports = { start, tick, backup, reminders, dailySummaryText, autoPenalties, supChecklistReminder };
