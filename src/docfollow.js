'use strict';
// v2.43 «مسؤول متابعة الدكاترة»: instead of the supervisor chasing a doctor, the server does it:
//  a late lecture (and an important one before it gets late, and one nobody started) → a polite nudge to the doctor with answers to tap:
//  «بسجّلها دلوقتي» / «هبعتها النهارده» / «هبعتها بكرة» / «عندي مشكلة» (he writes it). The answer is kept, the next nudge waits for the promised time,
//  no answer after N nudges → the supervisor is told; a problem → the supervisor right away. The supervisor sees all of it on the lecture page.
const D = require('./db');
const L = require('./logic');
const { one, all, run, setting, audit } = D;
const bot = () => require('./bot');
let ready = 0;
function ensure() { if (ready === D.aid()) return; ready = D.aid();
  D.cur().exec(`CREATE TABLE IF NOT EXISTS doc_follow(lecture_id INTEGER PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, last_at INTEGER, answer TEXT, answer_at INTEGER, promise_at INTEGER, problem TEXT, escalated_at INTEGER, ignored INTEGER NOT NULL DEFAULT 0, today TEXT, today_n INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS doc_follow_log(id INTEGER PRIMARY KEY, lecture_id INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT, at INTEGER NOT NULL);`); }
const num = (k, d, lo, hi) => { const v = Number(setting(k)); return v >= lo && v <= hi ? v : d; };
const cfg = () => ({ on: setting('df_on') !== '0', every: num('df_every_h', 4, 1, 48), perDay: num('df_per_day', 3, 1, 10), escalate: num('df_escalate', 2, 1, 10), startH: num('df_idle_h', 12, 1, 120), from: setting('q_rem_from') || '09:00', to: setting('q_rem_to') || '23:00' });
const log = (lid, kind, text) => run('INSERT INTO doc_follow_log(lecture_id,kind,text,at) VALUES(?,?,?,?)', lid, kind, text || null, Date.now());
const kb = id => ({ inline_keyboard: [[{ text: '🎥 بسجّلها دلوقتي', callback_data: `df:${id}:now` }, { text: '📅 هبعتها النهارده', callback_data: `df:${id}:today` }], [{ text: '⏰ هبعتها بكرة', callback_data: `df:${id}:tom` }, { text: '⚠️ عندي مشكلة', callback_data: `df:${id}:prob` }]] });
// which lectures need a nudge now
function due(T = Date.now()) {
  const c = cfg(), Dl = L.deadline(), out = [];
  for (const l of all('SELECT * FROM lectures WHERE video_at IS NULL AND COALESCE(excused,0)=0 AND COALESCE(deferred,0)=0 AND COALESCE(self_rev,0)=0 AND sent_at>? ORDER BY sent_at', T - 21 * 864e5)) { // older than 3 weeks: the supervisor deals with it, not a bot
    const left = l.sent_at + Dl - T, f = one('SELECT * FROM doc_follow WHERE lecture_id=?', l.id) || { n: 0 };
    const late = left <= 0, urgent = (l.priority || 0) >= 2 && left < Dl * 0.5, idle = !l.prep_state && T - l.sent_at > c.startH * 3600e3;
    if (!late && !urgent && !idle) continue;
    if (f.promise_at && T < f.promise_at) continue; // he promised a time: wait for it
    if (f.last_at && T - f.last_at < c.every * 3600e3) continue;
    if (f.today === L.dayStr(T) && f.today_n >= c.perDay) continue;
    out.push({ l, f, why: late ? 'late' : urgent ? 'urgent' : 'idle', left });
  }
  return out;
}
const textFor = (l, why, left, f) => {
  const head = why === 'late' ? `⏰ المحاضرة #${l.id} «${l.name}» عدّت ميعادها${left < 0 ? ` بـ ${L.fmtDur(-left)}` : ''}.` : why === 'urgent' ? `🔴 المحاضرة #${l.id} «${l.name}» مهمة ومستعجلة، فاضل ${L.fmtDur(left)} على ميعادها.` : `👋 المحاضرة #${l.id} «${l.name}» لسه ماتبدأتش.`;
  const was = f && f.answer === 'today' ? '\nكنت قلت هتبعتها النهارده 🙏' : f && f.answer === 'tom' ? '\nكنت قلت هتبعتها النهارده الصبح 🙏' : f && f.answer === 'now' ? '\nكنت بتسجّلها، وصلت لفين؟' : '';
  return `${head}${was}\nممكن تقولّنا هتبعتها إمتى؟ دوس اللي يناسبك 👇`;
};
async function nudge(x) {
  const d = one('SELECT tg_id, name FROM users WHERE id=? AND active=1', x.l.doctor_id); if (!d || !d.tg_id) return false;
  const r = await bot().send(d.tg_id, textFor(x.l, x.why, x.left, x.f), { reply_markup: kb(x.l.id) }); if (!r) return false;
  const T = Date.now(), today = L.dayStr(T), ignored = x.f.n && (!x.f.answer_at || x.f.answer_at < (x.f.last_at || 0)) ? (x.f.ignored || 0) + 1 : 0;
  run(`INSERT INTO doc_follow(lecture_id,n,last_at,today,today_n,ignored) VALUES(?,1,?,?,1,?) ON CONFLICT(lecture_id) DO UPDATE SET n=n+1, last_at=excluded.last_at, promise_at=NULL, ignored=excluded.ignored,
    today_n=CASE WHEN doc_follow.today=excluded.today THEN doc_follow.today_n+1 ELSE 1 END, today=excluded.today`, x.l.id, T, today, ignored);
  log(x.l.id, 'nudge', x.why); if (ignored >= cfg().escalate) await escalate(x.l, `مبيردش على المتابعة (${ignored} مرات ورا بعض)`);
  return true;
}
async function escalate(l, why) {
  const f = one('SELECT * FROM doc_follow WHERE lecture_id=?', l.id); if (f && f.escalated_at && Date.now() - f.escalated_at < 12 * 3600e3) return;
  run('UPDATE doc_follow SET escalated_at=? WHERE lecture_id=?', Date.now(), l.id); log(l.id, 'escalate', why);
  const b = one('SELECT code, supervisor_id, coordinator_id FROM batches WHERE id=?', l.batch_id) || {}, dn = (one('SELECT name FROM users WHERE id=?', l.doctor_id) || {}).name || '';
  for (const id of [...new Set([b.supervisor_id, b.coordinator_id].filter(Boolean))]) { const u = one('SELECT tg_id FROM users WHERE id=? AND active=1', id); if (u && u.tg_id) await bot().send(u.tg_id, `🧑‍💼 مسؤول متابعة الدكاترة · دفعة ${b.code || ''}\n${dn} · المحاضرة #${l.id} «${l.name}»\n${why}\nمحتاجة تدخّل منك.`, { reply_markup: { inline_keyboard: [[{ text: '⏰ استعجل الدكتور', callback_data: `du:${l.id}` }], [{ text: '📂 افتح المحاضرة', url: (process.env.PUBLIC_URL || 'https://example.com').replace(/\/$/, '') + `/#lec/${l.id}` }]] } }).catch(() => null); }
}
// the doctor's answer
async function answer(user, lid, a) {
  ensure(); const l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l || l.doctor_id !== user.id) throw Object.assign(new Error('مش موجودة'), { status: 404 });
  if (l.video_at) return { msg: 'المحاضرة دي اتسلمت خلاص ✓ شكرًا' };
  const T = Date.now(), endOfDay = L.dayStart(T) + 864e5 - 3600e3, tomorrow = L.dayStart(T) + 864e5 + 12 * 3600e3;
  const promise = a === 'now' ? T + 4 * 3600e3 : a === 'today' ? Math.max(endOfDay, T + 2 * 3600e3) : a === 'tom' ? tomorrow : null;
  run(`INSERT INTO doc_follow(lecture_id,answer,answer_at,promise_at,ignored) VALUES(?,?,?,?,0) ON CONFLICT(lecture_id) DO UPDATE SET answer=excluded.answer, answer_at=excluded.answer_at, promise_at=excluded.promise_at, ignored=0`, l.id, a, T, promise);
  if (a === 'now') run("UPDATE lectures SET prep_state='rec', prep_at=? WHERE id=? AND video_at IS NULL", T, l.id);
  log(l.id, 'answer', a); audit(user.id, 'doc_follow', { lecture: l.id, answer: a });
  const lab = { now: 'بيسجّلها دلوقتي', today: 'هيبعتها النهارده', tom: 'هيبعتها بكرة' }[a];
  if (lab) { const b = one('SELECT coordinator_id FROM batches WHERE id=?', l.batch_id) || {}, c = b.coordinator_id && one('SELECT tg_id FROM users WHERE id=? AND active=1', b.coordinator_id); if (c && c.tg_id) await bot().send(c.tg_id, `📌 ${user.name}: المحاضرة #${l.id} «${l.name}» · ${lab}`).catch(() => null); }
  return { msg: a === 'now' ? 'تمام 🙏 بالتوفيق، مستنيينها' : a === 'today' ? 'تمام 🙏 هنستناها النهارده' : a === 'tom' ? 'تمام 🙏 هنستناها بكرة' : '' };
}
async function problem(user, lid, text) {
  ensure(); const l = one('SELECT * FROM lectures WHERE id=? AND doctor_id=?', lid, user.id); if (!l) throw Object.assign(new Error('مش موجودة'), { status: 404 });
  run(`INSERT INTO doc_follow(lecture_id,answer,answer_at,problem,ignored,promise_at) VALUES(?,'prob',?,?,0,?) ON CONFLICT(lecture_id) DO UPDATE SET answer='prob', answer_at=excluded.answer_at, problem=excluded.problem, ignored=0, promise_at=excluded.promise_at`, l.id, Date.now(), String(text).slice(0, 800), Date.now() + 12 * 3600e3);
  log(l.id, 'problem', text); await escalate(l, `قال إن عنده مشكلة: «${String(text).slice(0, 400)}»`); return { msg: '✓ وصلت للمشرف وهيتواصل معاك' };
}
function view(lid) { ensure(); const f = one('SELECT * FROM doc_follow WHERE lecture_id=?', lid); return f ? { ...f, log: all('SELECT kind, text, at FROM doc_follow_log WHERE lecture_id=? ORDER BY id DESC LIMIT 15', lid) } : null; }
async function tick() {
  ensure(); const c = cfg(); if (!c.on) return; const hm = L.localHM(); if (hm < c.from || hm > c.to) return;
  for (const x of due().slice(0, 30)) { try { await nudge(x); } catch (e) { console.error('doc follow', e.message); } }
}
// v2.46.24 «⏰ استعجل الدكتور»: the follower / the supervisor urges the doctor on a late lecture (a fixed reminder with the lecture's title + the answer buttons).
//  Every day of delay that he urged on is NOT counted on him (nor on the supervisor); the delay stays on the doctor.
async function urgeBy(u, lid) {
  ensure(); const l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l) throw Object.assign(new Error('المحاضرة مش موجودة'), { status: 404 });
  const ids = L.batchIds(u); if (!['admin', 'supervisor', 'coordinator'].includes(u.role) || (ids && !ids.includes(l.batch_id))) throw Object.assign(new Error('مش مسموح'), { status: 403 });
  if (l.video_at) throw Object.assign(new Error('الدكتور سلّمها خلاص'), { status: 400 });
  const last = one("SELECT at FROM doc_follow_log WHERE lecture_id=? AND kind='urge' ORDER BY id DESC LIMIT 1", l.id); if (last && Date.now() - last.at < 60 * 60e3) return { ok: true, again: true, msg: `اتبعتله استعجال من ${L.fmtDur(Date.now() - last.at)}، استنى شوية قبل التاني` };
  const d = one('SELECT tg_id, name FROM users WHERE id=? AND active=1', l.doctor_id); if (!d || !d.tg_id) throw Object.assign(new Error('الدكتور مش رابط البوت: كلّمه بنفسك'), { status: 400 });
  const left = l.sent_at + L.deadline() - Date.now(), r = await bot().send(d.tg_id, `⏰ ${u.name} (${u.role === 'coordinator' ? 'متابع الدفعة' : 'المشرف'}) بيستعجلك في المحاضرة #${l.id} «${l.name}»${left < 0 ? `\nعدّت ميعادها بـ ${L.fmtDur(-left)}` : `\nفاضل على ميعادها ${L.fmtDur(left)}`}.\nممكن تقولّنا هتبعتها إمتى؟ 👇`, { reply_markup: kb(l.id) });
  if (!r) throw Object.assign(new Error('الرسالة ماوصلتش للدكتور (ممكن يكون قافل البوت): كلّمه بنفسك'), { status: 502 });
  log(l.id, 'urge', String(u.id)); audit(u.id, 'doc_urge', { lecture: l.id }); return { ok: true, msg: `⏰ اتبعت استعجال لـ ${d.name} ✓` };
}
module.exports = { ensure, cfg, due, nudge, answer, problem, view, tick, escalate, urgeBy };
