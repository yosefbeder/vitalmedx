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
const escOn = () => { try { return require('./v250').escOn(); } catch { return false; } }; // v2.50
const once = key => run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', key, Date.now()).changes > 0;
// fire the latest threshold reached that wasn't sent yet (thresholds already passed are marked together → one message)
function stepHit(prefix, elapsed, list, unit) {
  const hit = list.filter(x => elapsed >= x * unit); let fresh = false;
  for (const x of hit) if (once(`${prefix}:${x}`)) fresh = true;
  return fresh ? hit.at(-1) : null;
}
const tgOf = id => (id ? (one('SELECT tg_id FROM users WHERE id=? AND active=1', id) || {}).tg_id : null);
let SILENT = false;
async function sendMany(chats, text, kb) { if (SILENT) return; const seen = new Set(); for (const c of chats) if (c && !seen.has(String(c))) { seen.add(String(c)); await bot.send(c, text, kb ? { reply_markup: kb } : undefined); } }
const csChats = () => all("SELECT tg_id FROM users WHERE role='cs' AND active=1 AND tg_id IS NOT NULL").map(x => x.tg_id);
const adminChats = () => [process.env.ADMIN_CHAT_ID, ...all("SELECT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL").map(x => x.tg_id)];
const fmtT = t => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: L.TZ, hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'numeric' }).format(t);
// v2.35 questions waiting on doctors: every doctor gets ONE message with all his unanswered questions, repeated every
// «doctor_q_every_minutes» (default 60) until he answers; a question older than «doctor_q_escalate_hours» (default 3) goes to the supervisor once.
async function doctorQDigest(opts = {}) {
  // v2.41 every «q_rem_minutes» (default 120) during working hours: the open questions no doctor answered yet →
  // the doctor (his own), the batch follower and the supervisor (grouped by doctor). Paused questions are skipped.
  const T = Date.now(), raw = setting('q_rem_minutes') ?? setting('doctor_q_every_minutes'), every = (raw == null || raw === '' ? 120 : Number(raw)) * 60e3;
  if (!opts.force && !(every > 0)) return 0;
  if (!opts.force) { const hm = L.localHM(T), from = setting('q_rem_from') || '09:00', to = setting('q_rem_to') || '23:00'; if (!(from <= to ? hm >= from && hm < to : hm >= from || hm < to)) return 0; }
  const minAge = Number(setting('doctor_q_min_minutes') || 20) * 60e3;
  const rows = all(`SELECT t.*, b.code, b.supervisor_id, b.coordinator_id FROM tickets t JOIN batches b ON b.id=t.batch_id WHERE t.closed_at IS NULL AND t.paused_at IS NULL AND t.sent_doctor_at IS NOT NULL AND t.reply_at IS NULL AND t.returned_at IS NULL AND t.doctor_id IS NOT NULL${opts.batches ? ` AND t.batch_id IN (${(opts.batches.length ? opts.batches : [0]).join(',')})` : ''}`).filter(t => opts.force || T - t.sent_doctor_at >= minAge);
  if (!rows.length) return 0;
  const line = t => `• #${t.id}${t.priority >= 2 ? ' 🔴' : ''} ${t.kind === 'problem' ? 'مشكلة' : 'سؤال'} من ${L.fmtDur(T - t.sent_doctor_at)}${t.body ? `: ${String(t.body).replace(/\s+/g, ' ').slice(0, 60)}` : ''}`;
  const dn = id => (one('SELECT name FROM users WHERE id=?', id) || {}).name || '';
  let sent = 0;
  const due = key => { if (opts.force) { mark(key, String(T)); return true; } const prev = Number(last(key) || 0); if (T - prev < every) return false; mark(key, String(T)); return true; };
  // the doctor
  const byDoc = {}; for (const t of rows) (byDoc[t.doctor_id] ||= []).push(t);
  for (const [did, ts] of Object.entries(byDoc)) {
    const chat = tgOf(Number(did)); if (!chat || !due(`dqd:${did}`)) continue; ts.sort((a, b) => a.sent_doctor_at - b.sent_doctor_at);
    if (!SILENT) { await bot.send(chat, `🔔 ${opts.by ? `${opts.by} بيفكّرك` : 'تذكير'}: عندك ${ts.length} ${ts.length === 1 ? 'سؤال مستني' : 'أسئلة مستنية'} ردك\n${ts.slice(0, 15).map(line).join('\n')}${ts.length > 15 ? `\n… و ${ts.length - 15} كمان` : ''}\n\nرد على أي سؤال بالضغط على «رد» في رسالته، أو من /menu ← الأسئلة. الطالب مستنيك 🙏`, ts.length <= 8 ? { reply_markup: { inline_keyboard: ts.slice(0, 8).map(t => [{ text: `✍️ رد على #${t.id}`, callback_data: `tho:t${t.id}` }]) } } : {}); sent++; }
  }
  // the batch follower and the supervisor: everything open in their batches, grouped by doctor
  const byBoss = {}; for (const t of rows) for (const uid of [t.coordinator_id, t.supervisor_id]) if (uid) (byBoss[uid] ||= []).push(t);
  for (const [uid, ts] of Object.entries(byBoss)) {
    const chat = tgOf(Number(uid)); if (!chat || !due(`dqb:${uid}`)) continue; const g = {}; for (const t of ts) (g[t.doctor_id] ||= []).push(t);
    const parts = Object.entries(g).map(([did, xs]) => `👨‍⚕️ د. ${dn(Number(did)).replace(/^د\.?\s*/, '')} (${xs.length}):\n${xs.sort((a, b) => a.sent_doctor_at - b.sent_doctor_at).slice(0, 8).map(t => `${line(t)} · ${t.code}`).join('\n')}`);
    if (!SILENT) { await bot.send(chat, `🔔 تذكير: ${ts.length} ${ts.length === 1 ? 'سؤال مفتوح' : 'أسئلة مفتوحة'} الدكاترة لسه ماردوش عليها\n\n${parts.join('\n\n')}\n\nتقدر تكلم الدكتور من الزرار في كارت السؤال.`); sent++; }
  }
  return sent;
}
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
    const nj = (() => { try { return one('SELECT status, error, created_at FROM nerdio_jobs WHERE lecture_id=?', l.id); } catch { return null; } })(); // v2.46.15 the automatic upload is on it: no alarm while it works
    if (nj && ['pending', 'working'].includes(nj.status) && !nj.error && now - nj.created_at < 90 * M) continue;
    const el = now - Math.max(l.video_ok_at, l.q_ok_at), m = stepHit(`up:${l.id}`, el, upList, M); if (m == null) continue;
    const b = bInfo(l.batch_id), late = L.uploadLate(l);
    const why = nj && nj.error ? `\n⚠️ الرفع التلقائي وقف: ${String(nj.error).slice(0, 160)}` : '';
    const njId = nj && nj.status === 'hold' && /ملف المحاضرة ماتعملش/.test(nj.error || '') ? (one('SELECT id FROM nerdio_jobs WHERE lecture_id=?', l.id) || {}).id : null; // v2.46.21 the video waits for a file that wasn't made: the buttons are here too
    const kb = njId ? { inline_keyboard: [[{ text: '⬆️ ارفع من غير دليل', callback_data: `nxw:v:${njId}` }], [{ text: '🔁 جرّب تاني', callback_data: `nxw:r:${njId}` }]] } : null;
    await sendMany([tgOf(b.coordinator_id), late && !escOn() && tgOf(b.supervisor_id)], `${late ? '⏰ متأخر: ' : '⏳ تذكير: '}محاضرة #${l.id} ${l.name} (دفعة ${b.code}) اتعتمدت من ${L.fmtDur(el)} ولسه مااترفعتش على Nerdio.${why}${njId ? '\n👇 تقدر ترفع الفيديو من غير دليل من الزرار اللي تحت.' : ''}${late ? `\nالمسؤول: ${b.cn || '—'}. المشرف يقدر يسجّل الرفع بنفسه من اللوحة.` : ''}`, kb);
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
      if (m != null) { const late = L.qLate(t); await sendMany([tgOf(b.coordinator_id), late && !escOn() && tgOf(b.supervisor_id)], `${late ? '⏰' : '⏳'} ${head} لسه مااتبعتش للدكتور من ${L.fmtDur(el)}.${late ? `\nالمسؤول: ${b.cn || '—'}. المشرف يقدر يبعته بنفسه.` : ''}`); }
    } else if (t.sent_doctor_at && !t.reply_at && !t.returned_at && !t.due_at) {
      const el = now - t.sent_doctor_at, m = stepHit(`drp:${t.id}`, el, L.numList('doctor_reply_alert_hours'), L.H);
      if (m != null) { const dn = (one('SELECT name FROM users WHERE id=?', t.doctor_id) || {}).name || 'الدكتور';
        await sendMany([tgOf(t.doctor_id)], `⏳ تذكير: ${t.kind === 'problem' ? 'المشكلة' : 'السؤال'} #${t.id}${t.priority >= 2 ? ' 🔴' : ''} مستني ردك من ${L.fmtDur(el)}.`);
        await sendMany([tgOf(b.coordinator_id)], `⏰ ${dn} مارد على ${head} من ${L.fmtDur(el)}.\nكلّمه من /msg.`); }
    } else if (t.reply_at && !t.returned_at && t.kind === 'question') {
      const el = now - t.reply_at, m = stepHit(`ret:${t.id}`, el, retList, M);
      if (m != null) { const late = L.qLate(t); await sendMany([tgOf(b.coordinator_id), late && !escOn() && tgOf(b.supervisor_id)], `${late ? '⏰' : '⏳'} الدكتور رد على ${head} من ${L.fmtDur(el)} والرد لسه مارجعش لخدمة العملاء.${late ? `\nالمسؤول: ${b.cn || '—'}. المشرف يقدر يرجّعه بنفسه.` : ''}`); }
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
  let fr = ''; try { fr = require('./flowreport').text(); } catch (e) { console.error('flow report', e.message); }
  let cu = ''; try { cu = require('./customers').reportText(L.dayStart(), Date.now()); } catch { /* */ } // v2.47 a line about the students
  return L.dailyReportText(L.dailyReport({ role: 'admin', id: 0 })) + (fr ? '\n\n' + fr : '') + (cu ? '\n\n' + cu : '') + '\n\nالتفاصيل وبرومبت التحليل في اللوحة: التقارير.';
}
async function backup() {
  const tag = D.aid() === 1 ? '' : `a${D.aid()}-`, file = path.join(DATA_DIR, `backup-${tag}${L.dayStr()}.db`);
  try { fs.rmSync(file, { force: true }); D.cur().exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`); } catch (e) { console.error('backup', e.message); return null; }
  let coreFile = null;
  if (D.aid() === 1) try { coreFile = path.join(DATA_DIR, `backup-core-${L.dayStr()}.db`); fs.rmSync(coreFile, { force: true }); D.core.exec(`VACUUM INTO '${coreFile.replace(/'/g, "''")}'`); } catch { try { fs.copyFileSync(path.join(DATA_DIR, 'core.db'), coreFile); } catch { coreFile = null; } }
  try { await offsite(file, coreFile); } catch (e) { console.error('offsite backup', e.message); }
  const re = D.aid() === 1 ? /^backup-(core-)?\d{4}-.*\.db$/ : new RegExp(`^backup-${tag}\\d{4}-.*\\.db$`);
  for (const f of fs.readdirSync(DATA_DIR).filter(f => re.test(f)).sort().slice(0, D.aid() === 1 ? -14 : -7)) fs.rmSync(path.join(DATA_DIR, f), { force: true });
  return file;
}
// v2.31 a copy outside the server: compressed and sent on Telegram every day — to BACKUP_CHAT_ID if set, otherwise privately to the platform owner(s).
// If the server dies, the latest copy is safe in Telegram. core (accounts of the owners) goes only to the owners.
// v2.46.18 where the copy outside the server goes: the chat set in the dashboard, else BACKUP_CHAT_ID on the server, else the owners privately
function backupTarget() {
  const set = String(setting('backup_chat') || '').trim(), env = String(process.env.BACKUP_CHAT_ID || '').trim();
  let owners = all("SELECT DISTINCT tg_id FROM users WHERE role='admin' AND owner_id IS NOT NULL AND active=1 AND tg_id IS NOT NULL").map(x => String(x.tg_id));
  if (!owners.length) owners = [...new Set([...all("SELECT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL").map(x => String(x.tg_id)), ...(process.env.ADMIN_CHAT_ID ? [String(process.env.ADMIN_CHAT_ID)] : [])])]; // no owner linked → the admins
  if (set === 'me') return { chat: null, from: 'owners', owners }; // chosen from the dashboard: privately to the owners
  return set ? { chat: set, from: 'setting', owners } : env ? { chat: env, from: 'env', owners } : { chat: null, from: 'owners', owners };
}
function backupHint(err) {
  const me = (() => { try { return D.academy(D.aid()).bot_username || process.env.BOT_USERNAME || null; } catch { return null; } })();
  if (/chat not found|bot was kicked|not a member|have no rights|forbidden|CHANNEL_PRIVATE|need administrator/i.test(err || '')) return `البوت${me ? ` @${me}` : ''} مش موجود في قناة النسخ الاحتياطي، أو رقمها غلط. ضيفه أدمن في القناة، أو حط رقم قناة تانية، أو امسح الرقم عشان النسخة توصلك على الخاص.`;
  if (/blocked by the user|bot can't initiate/i.test(err || '')) return 'صاحب الحساب لازم يفتح البوت ويدوس Start الأول.';
  return 'جرّب تاني بعد شوية، ولو فضلت تفشل ابعت الرسالة دي للدعم.';
}
async function backupTest() {
  const tg = backupTarget(), to = tg.chat ? [tg.chat] : tg.owners; if (!to.length) return { ok: false, err: 'مفيش مكان تتبعت عليه: اربط حسابك بالبوت من «حسابي» أو حط رقم قناة', hint: null, target: tg };
  let ok = 0, err = null; for (const c of to) { if (await bot.send(c, `🧪 تجربة: النسخ الاحتياطية للمنصة بتوصل هنا (${L.dayStr()}).`)) ok++; else err = String((bot.lastError && bot.lastError()) || 'تليجرام مارجّعش سبب').slice(0, 300); }
  return { ok: ok === to.length, sent: ok, err, hint: err ? backupHint(err) : null, target: { from: tg.from, chat: tg.chat, owners: tg.owners.length } };
}
async function offsite(file, coreFile) {
  const zlib = require('node:zlib'), LIMIT = 48 * 1024 * 1024, day = L.dayStr(), brand = setting('brand') || '';
  const tg = backupTarget(), owners = tg.owners, to = tg.chat ? [tg.chat] : owners;
  const status = { at: Date.now(), to: to.length, ok: 0, size: 0, err: null, dest: tg.from };
  if (!to.length) { status.err = 'مفيش مالك رابط البوت'; run("INSERT INTO settings(key,value) VALUES('offsite_backup',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(status)); return status; }
  const parts = [[file, `backup-${D.aid() === 1 ? '' : `a${D.aid()}-`}${day}.db.gz`, `💾 نسخة احتياطية ${brand} ${day}\nلو احتجت ترجعها: فك الضغط وحط الملف مكان قاعدة البيانات.`]];
  if (coreFile) parts.push([coreFile, `backup-core-${day}.db.gz`, `💾 الحسابات الأساسية للمنصة ${day}`]);
  const pass = setting('backup_pass'); status.enc = !!pass; // v2.44 encrypted with the owner's backup password (AES-256-GCM)
  const enc = b => { const c = require('node:crypto'), salt = c.randomBytes(16), iv = c.randomBytes(12), k = c.scryptSync(pass, salt, 32), ci = c.createCipheriv('aes-256-gcm', k, iv), ct = Buffer.concat([ci.update(b), ci.final()]); return Buffer.concat([Buffer.from('VMX1'), salt, iv, ci.getAuthTag(), ct]); };
  for (const [f, name0, cap0] of parts) {
    const name = pass ? name0 + '.enc' : name0, cap = pass ? cap0.split('\n')[0] + '\n🔐 متشفرة بباسورد النسخ الاحتياطي. لفكها: node scripts/decrypt-backup.js الملف' : cap0;
    const gz0 = await require('node:util').promisify(zlib.gzip)(await fs.promises.readFile(f), { level: 6 }), gz = pass ? enc(gz0) : gz0; status.size += gz.length; // v2.46.14 off the main thread (level 9 froze the server for seconds)
    for (const chat of to) {
      if (gz.length > LIMIT) { await bot.send(chat, `⚠️ النسخة الاحتياطية ${name} حجمها ${(gz.length / 1048576).toFixed(0)} ميجا، أكبر من حد تليجرام (50). محفوظة على السيرفر بس.`); continue; }
      if (await bot.sendFile('sendDocument', 'document', chat, gz, name, cap, pass ? 'application/octet-stream' : 'application/gzip')) status.ok++;
      else { status.err = String((bot.lastError && bot.lastError()) || 'تليجرام مارجّعش سبب').slice(0, 300); status.hint = backupHint(status.err); // v2.46.14 why it failed
        // v2.46.18 the backup chat is gone (chat not found / the bot removed): the copy still goes out, privately to the owners
        if (tg.chat && chat === tg.chat) for (const o of owners.filter(x => x !== tg.chat)) if (await bot.sendFile('sendDocument', 'document', o, gz, name, cap + '\n⚠️ وصلتك على الخاص عشان قناة النسخ الاحتياطي مش شغالة.', pass ? 'application/octet-stream' : 'application/gzip')) { status.ok++; status.fallback = true; } }
    }
  }
  run("INSERT INTO settings(key,value) VALUES('offsite_backup',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(status));
  return status;
}
// v2.31 every Friday: a short weekly summary for the admins on the bot (best/worst doctor, late batches, idle leaders, supervisors who skipped their daily tasks…)
function weeklySummaryText(T = Date.now()) {
  const w = { from: L.dayStart(T) - 7 * L.DAY, to: L.dayStart(T) }, pc = (a, b) => (b ? Math.round(a / b * 100) + '%' : '—'), Dl = L.deadline();
  const ls = all('SELECT * FROM lectures WHERE sent_at>=? AND sent_at<?', w.from, w.to);
  const late = ls.filter(l => !l.excused && !l.deferred && ((l.video_at || T) - l.sent_at > Dl || (!l.no_q && (l.q_at || T) - l.sent_at > Dl)));
  const out = [`📆 ملخص الأسبوع · ${setting('brand') || ''}`, `من ${L.dayStr(w.from)} لـ ${L.dayStr(w.to - 1)}`, '', `🎬 محاضرات اتبعتت ${ls.length} · اتسلمت ${ls.filter(l => l.video_at && (l.no_q || l.q_at)).length} · اتأخرت ${late.length} (${pc(late.length, ls.length)})`];
  const docs = all("SELECT id, name FROM users WHERE role='doctor' AND active=1").map(d => { const s = L.doctorStats(d.id, w); return { name: d.name, n: s.assigned, comp: s.compliance, late: s.lateNow, score: s.score && s.score.total }; }).filter(d => d.n);
  if (docs.length) { const by = [...docs].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    out.push(`🥇 أحسن دكتور: ${by[0].name} (${by[0].score ?? '—'}، التزام ${Math.round(by[0].comp * 100)}%)`);
    if (by.length > 1) out.push(`⚠️ أضعف دكتور: ${by[by.length - 1].name} (${by[by.length - 1].score ?? '—'}، التزام ${Math.round(by[by.length - 1].comp * 100)}%، متأخر دلوقتي ${by[by.length - 1].late})`); }
  const lb = {}; for (const l of late) lb[l.batch_id] = (lb[l.batch_id] || 0) + 1;
  const lbs = Object.entries(lb).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([b, n]) => `${(one('SELECT code FROM batches WHERE id=?', Number(b)) || {}).code} (${n})`);
  if (lbs.length) out.push(`🐢 أكتر دفعات فيها تأخير: ${lbs.join('، ')}`);
  const tk = all('SELECT * FROM tickets WHERE created_at>=? AND created_at<?', w.from, w.to), openP = one("SELECT COUNT(*) n FROM tickets WHERE kind='problem' AND closed_at IS NULL").n, openQ = one("SELECT COUNT(*) n FROM tickets WHERE kind='question' AND closed_at IS NULL").n;
  out.push(`❓ أسئلة ${tk.filter(t => t.kind === 'question').length} · مشاكل ${tk.filter(t => t.kind === 'problem').length} · لسه مفتوح دلوقتي: ${openQ} سؤال و ${openP} مشكلة`);
  try { const e = require('./health').summary(w.from, w.to); if (e.length) out.push(`🐞 أخطاء الأسبوع:\n${e.map(x => '• ' + x).join('\n')}`); } catch {}
  try { require('./guide').ensure(); const g = one("SELECT COUNT(*) n, SUM(cost) c FROM guides WHERE created_at>=? AND created_at<? AND status='done' AND reused_from IS NULL", w.from, w.to); if (g && g.n) out.push(`📘 أدلة محاضرات اتعملت: ${g.n}`); } catch {}
  try { const LD = require('./leaders'), A = LD.assess(), idle = [], need = [];
    for (const a of Object.values(A)) { for (const x of a.leaders) if (['none', 'low'].includes(x.k)) idle.push(`${x.name} (${a.code})`); if (a.needs) need.push(a.code); }
    if (idle.length) out.push(`📥 ليدرز وقفوا أو بيبعتوا قليل: ${idle.slice(0, 8).join('، ')}${idle.length > 8 ? ` و ${idle.length - 8} كمان` : ''}`);
    if (need.length) out.push(`📥 دفعات محتاجة ليدرز جداد: ${need.join('، ')}`); } catch {}
  try { const sups = all("SELECT id, name FROM users WHERE role='supervisor' AND active=1"), miss = [];
    for (const u of sups) { let skip = 0; for (let d = w.from; d < w.to; d += L.DAY) { const day = L.dayStr(d + 12 * L.H), done = one('SELECT COUNT(*) n FROM checklist WHERE user_id=? AND period=? AND done=1', u.id, day).n; if (done < Object.keys(L.SUP_DAILY).length) skip++; } if (skip) miss.push(`${u.name} (${skip} يوم)`); }
    if (miss.length) out.push(`📝 مشرفين ماكملوش مهام اليوم: ${miss.join('، ')}`); } catch {}
  try { require('./overseer').ensureTables(); const n = one('SELECT COUNT(*) n FROM ov_issues WHERE resolved_at IS NULL').n, hi = one('SELECT COUNT(*) n FROM ov_issues WHERE resolved_at IS NULL AND sev>=3').n; if (n) out.push(`🔎 المشرف العام: ${n} تنبيه متابعة مفتوح${hi ? ` (منهم ${hi} خطير)` : ''}`); } catch {}
  const unpaid = all('SELECT net FROM settlements WHERE paid_at IS NULL'); if (unpaid.length) out.push(`💰 حسابات متقفلة ومادفعتش: ${unpaid.length} (${unpaid.reduce((s, x) => s + (x.net || 0), 0).toLocaleString('en-US')})`);
  const pen = all("SELECT COUNT(*) n FROM penalties WHERE status='proposed'")[0].n; if (pen) out.push(`⚖️ قرارات مستنية اعتمادك: ${pen}`);
  out.push('', 'التفاصيل كلها: Claude ← «انسخ التقرير الكامل».');
  return out.join('\n');
}
async function weeklySummary(force) {
  const T = Date.now(), wk = L.weekStr ? L.weekStr(T) : L.dayStr(T);
  const fri = new Intl.DateTimeFormat('en-US', { timeZone: L.TZ, weekday: 'short' }).format(T) === 'Fri';
  if (!force && (!fri || L.localHM() < (setting('weekly_time') || '13:00') || last('weekly_sum') === wk)) return null;
  mark('weekly_sum', wk); const t = weeklySummaryText(T); await bot.sendAdmin(t); return t;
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
    try { await doctorQDigest(); } catch (e) { console.error('doctor question digest', e); }
    try { await require('./feedback').tick(); } catch (e) { console.error('fb tick', e); }
    try { await require('./modules').tick(); } catch (e) { console.error('modules tick', e); }
    try { const k = 'last_mpask'; if (Date.now() - Number(last(k) || 0) > 30 * 60e3) { mark(k, String(Date.now())); await require('./modules').askPlace(); } } catch (e) { console.error('module ask', e.message); } // v2.46.14
    try { const c = require('./cleanup').tick(); if (c) console.log('cleanup', JSON.stringify(c)); } catch (e) { console.error('cleanup', e.message); } // v2.46.12 nightly
    try { await require('./leaders').tick(); } catch (e) { console.error('leaders tick', e); }
    try { await require('./nxverify').tellNew(); } catch (e) { console.error('nerdio check', e.message); } // v2.46.7
    try { await require('./coordtasks').warnTick(); } catch (e) { console.error('coord warn', e.message); }
    try { await require('./v250').escTick(); } catch (e) { console.error('esc tick', e.message); } // v2.50 the follower is late → his supervisor at once, then the admins
    try { await require('./monthsheet').tick(); } catch (e) { console.error('month sheet', e.message); } // v2.52 midnight of the 1st: last month's draft
    try { await require('./svhold').escTick(); } catch (e) { console.error('sv esc', e.message); } // v2.50 a lecture waiting for the supervisor half an hour → the other supervisors too
    try { await require('./rev3').tick(); } catch (e) { console.error('rev3 tick', e.message); } // v2.45 a revision every 3 lectures per doctor
    try { require('./react250').tick().catch(e => console.error('rx tick', e.message)); } catch (e) { console.error('rx tick', e.message); } // v2.50 «📢 قنوات التفاعل» (in the background: it goes slowly)
    try { require('./rankpen').tick(); } catch (e) { console.error('rank pen', e.message); } // v2.50 the doctors' shown place follows their lateness / commitment (once a day)
    try { await require('./leaders').meanTick(); } catch (e) { console.error('mean tick', e.message); } // v2.45 compare by meaning by itself
    try { await require('./autocoord').tick(); } catch (e) { console.error('auto coordinator tick', e); }
    try { require('./logoscan').kick(); } catch (e) { console.error('logo scan kick', e.message); } // v2.48 the old lectures checked for logos (in the background)
    try { await require('./pubchan').tick(); } catch (e) { console.error('public channel tick', e); }
    try { await require('./nerdio').tick(); } catch (e) { console.error('nerdio tick', e); }
    try { await require('./autocoord').aiWaitTick(); } catch (e) { console.error('ai wait tick', e); }
    try { L.updateDeferrals(); } catch (e) { console.error('deferrals', e); }
    try { if (!require('./tasks').has('supervisor')) await supChecklistReminder(); await require('./tasks').tick(); } catch (e) { console.error('checklist reminder', e); }
    try { await weeklySummary(); } catch (e) { console.error('weekly summary', e); }
    await autoPenalties();
    try { await require('./overseer').tick(); } catch (e) { console.error('overseer', e); }
    try { await require('./digest').tick(); } catch (e) { console.error('digest', e); }
    try { await require('./monthly').tick(); } catch (e) { console.error('monthly', e); }
    try { await require('./meetings').tick(); } catch (e) { console.error('meetings', e); }
    try { await require('./threads').tick(); } catch (e) { console.error('threads', e); }
    try { await require('./health').tick(); } catch (e) { console.error('health', e); }
    // v2.40 archive guides (Batch, every 5 min) · outreach to students · Telegram folder sync · CS bot follow-ups · last-year modules
    try { const k = 'last_gbatch', t0 = Number(last(k) || 0); if (Date.now() - t0 > 5 * 60e3) { mark(k, String(Date.now())); await require('./guide').batchTick(); } } catch (e) { console.error('guide batch', e); }
    try { await require('./outreach').tick(); } catch (e) { console.error('outreach', e); }
    try { await require('./tgfolder').tick(); } catch (e) { console.error('tg folder', e); }
    try { await require('./csbot').tick(); } catch (e) { console.error('cs bot', e); }
    try { await require('./customers').tick(); } catch (e) { console.error('customers', e.message); } // v2.47 «👥 العملاء»: the nightly read (in the background) + the morning recommendations
    try { await require('./flowreport').tick(); } catch (e) { console.error('flow report', e); }
    try { await require('./docfollow').tick(); } catch (e) { console.error('doc follow', e); }
    try { await require('./v244').tick(); } catch (e) { console.error('v244', e); } // morning message, video watching
    // v2.42 the file index (PDF + OCR) works in the background, one file at a time, never blocking the other jobs
    try { const X = require('./docindex'), aid = D.aid(); if (setting('cmp_v2') !== '0') setImmediate(() => D.withAcademy(aid, () => X.tick(25e3)).catch(e => console.error('doc index', e.message))); } catch (e) { console.error('doc index', e); }
    const hm = L.localHM(), today = L.dayStr();
    if (hm >= setting('report_time') && last('last_report') !== today) { mark('last_report', today); await bot.sendAdmin(dailySummaryText()); }
    if (hm >= setting('backup_time') && last('last_backup') !== today) { mark('last_backup', today); await backup(); }
    run('DELETE FROM bot_pending WHERE created_at<?', Date.now() - 3 * L.DAY);
  } catch (e) { console.error('tick', e); }
}
function start() { setTimeout(tick, 5000); return setInterval(tick, 60e3); }
module.exports = { backupTarget, backupHint, backupTest, doctorQDigest, weeklySummary, weeklySummaryText, start, tick, backup, offsite, reminders, dailySummaryText, autoPenalties, supChecklistReminder };
