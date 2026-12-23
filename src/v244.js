'use strict';
// v2.44 students & customer service, the owner's money and safety:
//  1. «دفعت» → checked on Nerdio (last payment status), confirmed / rejected / under review, or into «📋 طلبات تحتاج متابعة»
//  2. «📋 طلبات تحتاج متابعة» + «📞 محتاجين مكالمة» (WhatsApp / Telegram / Nerdio buttons, Excel)
//  3. 💰 profit per module · 🎬 how much of each video students finish · ⚙️ which manual batches are ready for the automatic team
//  4. 📲 one morning message to the owner with only what waits for him · 🔐 a Telegram code at login for admins / supervisors
//  5. a right name in every student message, or «يا دكتور»
const crypto = require('node:crypto');
const D = require('./db');
const { one, all, run, setting } = D;

const err = (m, s = 400) => Object.assign(new Error(m), { status: s });
const setS = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
let ready = null;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid();
  D.cur().exec(`CREATE TABLE IF NOT EXISTS stu_follow(id INTEGER PRIMARY KEY, src TEXT, inbox_id INTEGER, nerdio_id TEXT, name TEXT, tg_name TEXT, username TEXT, tg_user TEXT, phone TEXT, module TEXT,
      message TEXT, reason TEXT, suggest TEXT, status TEXT NOT NULL DEFAULT 'open', at INTEGER NOT NULL, done_at INTEGER, done_by INTEGER, note TEXT);
    CREATE INDEX IF NOT EXISTS stu_follow_st ON stu_follow(status, at);
    CREATE TABLE IF NOT EXISTS nx_watch(content_id TEXT PRIMARY KEY, course_id TEXT, course TEXT, title TEXT, seen INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, at INTEGER);
    CREATE TABLE IF NOT EXISTS nx_watch_seen(enrollment TEXT PRIMARY KEY, at INTEGER);`);
}

/* ---------------- 5. names ---------------- */
// a first name that reads like a name; otherwise «دكتور» (no «ازيك يا ال», no numbers, no emoji names)
function goodName(n) {
  const w = String(n || '').replace(/[^\p{L}\s'-]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  let f = w[0] || ''; if (/^(ال|د|دكتور|دكتوره|دكتورة|dr|doctor|mr|mrs|ms|miss|abu|ابو|أبو|ام|أم|عبد)$/i.test(f) && w[1]) f = /^(عبد|abu|ابو|أبو)$/i.test(f) ? `${f} ${w[1]}` : w[1];
  if (!f || f.length < 2 || /^ال$/.test(f) || /^(user|student|test|null|undefined)$/i.test(f)) return 'دكتور';
  return f.length > 20 ? 'دكتور' : f;
}

/* ---------------- 1. «دفعت» ---------------- */
const NXM = () => require('./nerdiomcp');
async function nxStudent(id) {
  const b = await NXM().read('get:users', null, { search: id, limit: '5' }).catch(() => null);
  return ((b && b.users) || []).find(x => x.id === id) || null;
}
// the academy's own Nerdio author (its courses only, never another author's)
function authorOf(users) {
  const s = setting('nx_author'); if (s) return s;
  const n = new Map(); for (const u of users || []) for (const e of u.enrollments || []) { const a = e.course && e.course.author && e.course.author.id; if (a) n.set(a, (n.get(a) || 0) + 1); }
  let best = null, m = 0; for (const [a, c] of n) if (c > m) { best = a; m = c; }
  if (best && m >= 20) try { setS('nx_author', best); } catch { /* read-only moment */ } // learned once, then fixed
  return best;
}
const okPay = s => /^(SUCCE|ACCEPT|APPROV|PAID|COMPLETE|CONFIRM)/i.test(String(s || ''));
const pendPay = s => /^(PEND|REVIEW|PROCESS|WAIT|MANUAL)/i.test(String(s || ''));
// what Nerdio says about this student's money right now
function payState(u, author) {
  const enr = (u.enrollments || []).filter(e => !author || !e.course || !e.course.author || e.course.author.id === author);
  const pays = enr.flatMap(e => (e.payments || []).map(p => ({ ...p, course: (e.course || {}).title || '' }))).sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
  const last = pays[0] || null, recent = last && Date.now() - Date.parse(last.createdAt || 0) < 5 * 864e5 ? last : null;
  const debt = enr.reduce((s, e) => s + (e.isFree || e.forgivenAt ? 0 : (e.remainingAmountCent || 0)), 0), overdue = enr.some(e => !(e.isFree || e.forgivenAt) && require('./outreach').instOf(e).some(i => require('./outreach').instLate(i))); // v2.47.2 Nerdio leaves the status empty: by the date
  const state = recent && okPay(recent.status) ? 'ok' : recent && pendPay(recent.status) ? 'pending' : recent && /REJECT|FAIL|DECLIN|CANCEL/i.test(recent.status) ? 'rejected' : !debt && !overdue ? 'clear' : 'unknown';
  return { state, last: recent && { status: recent.status, course: recent.course, at: recent.createdAt, amount: (recent.originalAmountCent || recent.amountCent || 0) / 100, currency: recent.originalCurrency || recent.currency }, debt: debt / 100, overdue };
}
const PAID_TXT = {
  ok: n => `تمام يا ${n}، الدفع وصلنا ✓ شكرًا لحضرتك.`,
  clear: n => `تمام يا ${n}، حسابك سليم ومفيش مبالغ متأخرة ✓ شكرًا لحضرتك.`,
  pending: n => `شكرًا يا ${n}، الدفع وصل وبيتراجع دلوقتي، وهيتأكد خلال وقت قصير إن شاء الله.`,
  rejected: n => `يا ${n}، آخر محاولة دفع ماتمتش للأسف. ممكن حضرتك تجرب تاني أو تبعتلنا صورة الإيصال لو اتخصم منك.`,
  unknown: n => `شكرًا يا ${n}، هنراجع الدفع ونرد على حضرتك في أقرب وقت.`,
};
// called for every «دفعت» on the academy's Telegram account
async function paidCheck(inboxId, om) {
  ensure(); const x = one('SELECT * FROM tg_inbox WHERE id=?', inboxId); if (!x) return null;
  const TU = require('./tguser'), n = goodName((om && om.name) || x.name), auto = setting('paid_auto') === '1';
  if (auto) await TU.reply(x.tg_user, `ثواني أتأكد لحضرتك 🙏`).catch(() => null);
  let ps = { state: 'unknown' }, u = null;
  try { if (om && om.student && NXM().connected()) { u = await nxStudent(om.student); if (u) ps = payState(u, authorOf([u])); } } catch (e) { console.error('paid check', e.message); }
  const reply = PAID_TXT[ps.state](n);
  if (auto && ['ok', 'clear', 'pending'].includes(ps.state)) { await new Promise(r => setTimeout(r, 3000 + Math.random() * 4000)); await TU.reply(x.tg_user, reply).catch(() => null); run("UPDATE tg_inbox SET auto=?, status='closed' WHERE id=?", reply, x.id); return { state: ps.state, replied: true }; }
  if (auto) { await TU.reply(x.tg_user, PAID_TXT.unknown(n)).catch(() => null); run('UPDATE tg_inbox SET auto=? WHERE id=?', PAID_TXT.unknown(n), x.id); }
  const why = { ok: 'الدفع وصل (محتاج تأكيد الرد)', clear: 'مفيش عليه فلوس (محتاج تأكيد الرد)', pending: 'الدفع بيتراجع على نيرديو', rejected: 'آخر دفع اترفض على نيرديو', unknown: 'مش لاقي دفع جديد على نيرديو' }[ps.state];
  const id = addFollow({ src: 'paid', inbox_id: x.id, nerdio_id: om && om.student, name: (u && u.fullName) || (om && om.name) || x.name, tg_name: x.name, username: x.username || (u && u.telegramUsername), tg_user: x.tg_user, phone: u && u.mobileNumber,
    module: ps.last && ps.last.course, message: x.text, reason: why + (ps.last ? ` · ${ps.last.amount} ${ps.last.currency || ''} · ${ps.last.status}` : ps.debt ? ` · عليه ${ps.debt}` : ''), suggest: auto ? null : reply });
  return { state: ps.state, follow: id };
}

/* ---------------- 2. «📋 طلبات تحتاج متابعة» ---------------- */
function addFollow(r) {
  ensure(); if (r.inbox_id && one("SELECT 1 FROM stu_follow WHERE inbox_id=? AND status='open' AND COALESCE(message,'')=?", r.inbox_id, String(r.message || '').slice(0, 1500))) return null;
  return Number(run('INSERT INTO stu_follow(src,inbox_id,nerdio_id,name,tg_name,username,tg_user,phone,module,message,reason,suggest,at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
    r.src || 'other', r.inbox_id || null, r.nerdio_id || null, r.name || null, r.tg_name || null, r.username || null, r.tg_user != null ? String(r.tg_user) : null, r.phone || null, r.module || null, String(r.message || '').slice(0, 1500), r.reason || null, r.suggest || null, Date.now()).lastInsertRowid);
}
const waOf = p => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 9 ? `https://wa.me/${d.replace(/^00/, '')}` : null; };
const tgOf = (username, id) => username ? `https://t.me/${String(username).replace(/^@/, '')}` : id ? `tg://user?id=${id}` : null;
const nxOf = id => id ? `${(setting('nx_dash_url') || 'https://dashboard.nerdio.app').replace(/\/$/, '')}/users/${id}` : null;
function follows(q = {}) {
  ensure(); const st = q.status === 'done' ? "status='done'" : q.status === 'all' ? '1=1' : "status='open'";
  return all(`SELECT f.*, u.name done_name FROM stu_follow f LEFT JOIN users u ON u.id=f.done_by WHERE ${st} ORDER BY f.at DESC LIMIT 500`).map(f => ({ ...f, wa: waOf(f.phone), tg: tgOf(f.username, f.tg_user), nx: nxOf(f.nerdio_id),
    src_label: { paid: '💳 قال إنه دفع', reply: '💬 رد على رسالة', manual: '📝 اتضاف بإيد', other: '💬 رسالة' }[f.src] || f.src }));
}
async function followAct(u, id, act, x = {}) {
  ensure(); const f = one('SELECT * FROM stu_follow WHERE id=?', id); if (!f) throw err('مش موجود', 404);
  if (act === 'send') { const t = String(x.text || f.suggest || '').trim(); if (!t) throw err('اكتب الرد'); if (!f.tg_user) throw err('مفيش تليجرام للطالب ده');
    await require('./tguser').reply(Number(f.tg_user) || f.tg_user, t); if (f.inbox_id) run("UPDATE tg_inbox SET auto=?, status='closed' WHERE id=?", t, f.inbox_id); }
  if (act === 'send' || act === 'done') run("UPDATE stu_follow SET status='done', done_at=?, done_by=?, note=? WHERE id=?", Date.now(), u.id, x.note ? String(x.note).slice(0, 500) : f.note, id);
  else if (act === 'reopen') run("UPDATE stu_follow SET status='open', done_at=NULL, done_by=NULL WHERE id=?", id);
  else if (act !== 'send') throw err('مش مفهوم');
  D.audit(u.id, 'stu_follow_' + act, { id }); return { ok: true };
}
// students who don't answer the reminders → a call (WhatsApp first)
function calls() {
  const OR = require('./outreach'); let rows = []; try { rows = OR.noReply().rows || []; } catch { rows = []; }
  return rows.map(r => ({ ...r, wa: waOf(r.phone), tg: tgOf(r.username, r.tg_user), nx: nxOf(r.id) }));
}

/* ---------------- 3a. 💰 profit per module ---------------- */
let stuCache = { aid: null, at: 0, list: null };
async function enrolments() {
  if (stuCache.aid === D.aid() && stuCache.list && Date.now() - stuCache.at < 30 * 60e3) return stuCache.list;
  const out = []; if (!NXM().connected()) return out;
  for (let page = 1; page <= 60; page++) { const b = await NXM().read('get:users', null, { page: String(page), limit: '100', role: 'student' }).catch(() => null); const us = (b && b.users) || [];
    for (const u of us) if (!u.deletedAt) out.push(u); const pg = b && b.pagination; if (!pg || page >= pg.totalPages || !us.length) break; }
  stuCache = { aid: D.aid(), at: Date.now(), list: out }; return out;
}
async function profit() {
  require('./modules').ensure(); const rate = Number(setting('sar_egp') || 13.2), usd = Number(setting('usd_egp') || 55);
  const mods = all('SELECT m.id, m.name, m.code, m.status, m.nerdio_course_id, b.code batch FROM modules m JOIN batches b ON b.id=m.batch_id WHERE b.active=1 ORDER BY b.code, m.term, m.ord, m.id');
  let users = []; try { users = await enrolments(); } catch (e) { console.error('profit nerdio', e.message); }
  const by = new Map(); for (const u of users) for (const e of u.enrollments || []) { if (!e.courseId) continue; const x = by.get(e.courseId) || { students: 0, paid: 0, due: 0, cur: e.currency || 'SAR', free: 0 }; x.students++; if (e.isFree || e.forgivenAt) x.free++; x.paid += e.amountPaidCent || 0; x.due += e.isFree || e.forgivenAt ? 0 : (e.remainingAmountCent || 0); by.set(e.courseId, x); }
  const rows = mods.map(m => {
    const lec = one('SELECT COUNT(*) n, COALESCE(SUM(price),0) p FROM lectures WHERE module_id=?', m.id) || { n: 0, p: 0 };
    let ai = 0; try { ai = (one('SELECT COALESCE(SUM(g.cost),0) c FROM guides g JOIN lectures l ON l.id=g.lecture_id WHERE l.module_id=?', m.id) || {}).c || 0; } catch { /* no guides */ }
    const n = m.nerdio_course_id ? by.get(m.nerdio_course_id) : null, cur = n ? n.cur : 'SAR', toEgp = cur === 'EGP' ? 1 : cur === 'USD' ? usd : rate;
    const income = n ? Math.round(n.paid / 100 * toEgp) : null, waiting = n ? Math.round(n.due / 100 * toEgp) : null, cost = Math.round((lec.p || 0) + ai * usd);
    return { id: m.id, name: m.name, code: m.code, batch: m.batch, status: m.status, linked: !!m.nerdio_course_id, students: n ? n.students : null, free: n ? n.free : null, income, waiting, doctors: Math.round(lec.p || 0), lectures: lec.n, ai: Math.round(ai * usd), cost, profit: income == null ? null : income - cost, margin: income ? Math.round(((income - cost) / income) * 100) : null };
  });
  const sum = k => rows.reduce((s, r) => s + (r[k] || 0), 0);
  return { rate, usd, rows, total: { income: sum('income'), waiting: sum('waiting'), cost: sum('cost'), profit: sum('income') - sum('cost') }, note: users.length ? null : 'نيرديو مش مربوط أو مارجعش طلبة، فالإيراد مش ظاهر' };
}

/* ---------------- 3b. 🎬 how much of each video the students finish ---------------- */
async function watchTick(max = 120) {
  ensure(); if (!NXM().connected()) return 0; let users; try { users = await enrolments(); } catch { return 0; } const author = authorOf(users);
  const paid = []; for (const u of users) for (const e of u.enrollments || []) if (e.amountPaidCent > 0 && !e.isExpired && (!author || !e.course || !e.course.author || e.course.author.id === author)) paid.push(e);
  const old = Date.now() - 6 * 864e5, todo = paid.filter(e => { const s = one('SELECT at FROM nx_watch_seen WHERE enrollment=?', e.id); return !s || s.at < old; }).slice(0, max);
  for (const e of todo) {
    const p = await NXM().read('get:enrollments/[id]/progress', { id: e.id }).catch(() => null); if (!p) continue;
    const prev = one('SELECT at FROM nx_watch_seen WHERE enrollment=?', e.id);
    for (const s of p.sections || []) for (const it of s.items || []) { if (it.type !== 'VIDEO') continue;
      run('INSERT INTO nx_watch(content_id,course_id,course,title,seen,done,at) VALUES(?,?,?,?,1,?,?) ON CONFLICT(content_id) DO UPDATE SET title=excluded.title, course=excluded.course, seen=nx_watch.seen+?, done=nx_watch.done+?, at=excluded.at',
        it.id, e.courseId, (e.course || {}).title || '', it.title, it.isCompleted ? 1 : 0, Date.now(), prev ? 0 : 1, prev ? 0 : it.isCompleted ? 1 : 0); }
    run('INSERT INTO nx_watch_seen(enrollment,at) VALUES(?,?) ON CONFLICT(enrollment) DO UPDATE SET at=excluded.at', e.id, Date.now());
  }
  return todo.length;
}
function watch(q = {}) {
  ensure(); const min = Math.max(3, Number(q.min) || 10);
  const rows = all('SELECT * FROM nx_watch WHERE seen>=? ORDER BY CAST(done AS REAL)/seen, seen DESC LIMIT 400', min).map(r => ({ ...r, pct: Math.round((r.done / r.seen) * 100) }));
  return { low: rows.slice(0, 40), high: [...rows].sort((a, b) => b.pct - a.pct).slice(0, 20), total: (one('SELECT COUNT(*) n FROM nx_watch') || {}).n || 0, students: (one('SELECT COUNT(*) n FROM nx_watch_seen') || {}).n || 0 };
}

/* ---------------- 3c. ⚙️ manual batches ready for the automatic team ---------------- */
function readiness() {
  const since = Date.now() - 30 * 864e5, X = require('./docindex'), out = [];
  for (const b of all('SELECT b.id, b.code, b.auto, u.name uni FROM batches b JOIN universities u ON u.id=b.university_id WHERE b.active=1 ORDER BY b.code')) {
    let fl = []; try { fl = all("SELECT id, status FROM lfiles WHERE batch_id=? AND COALESCE(received_at,arrived_at,0)>? AND status NOT IN ('draft','new','sup')", b.id, since); } catch { /* no lfiles */ }
    let n = 0, agree = 0, dupsCaught = 0, dupsMissed = 0;
    for (const f of fl) { const r = X.result('f' + f.id); if (!r || !r.ok) continue; n++; const botSame = r.level === 'same' || r.level === 'move', manSame = ['dup', 'reused'].includes(f.status);
      if (botSame === manSame) agree++; if (botSame && !manSame && ['doctor', 'done'].includes(f.status)) dupsMissed++; if (botSame && manSame) dupsCaught++; }
    const pct = n ? Math.round((agree / n) * 100) : null;
    out.push({ id: b.id, code: b.code, uni: b.uni, auto: !!b.auto, files: fl.length, compared: n, agree: pct, dups_missed: dupsMissed, dups_caught: dupsCaught,
      advice: b.auto ? 'شغّال أوتوماتيك' : n < 8 ? 'ملفات قليلة لسه للحكم' : dupsMissed ? `⚠️ ${dupsMissed} ملف اتبعت للدكتور وهو اتشرح قبل كده: الأوتوماتيك كان هيوقفهم` : pct >= 85 ? '✅ جاهزة: المتابع بياخد نفس قرارات البوت تقريبًا' : 'لسه: فيه اختلاف بين المتابع والبوت' });
  }
  return out;
}

/* ---------------- 4a. 📲 the owner's morning message ---------------- */
function morningItems() {
  const it = [], base = (process.env.PUBLIC_URL || '').replace(/\/$/, ''), n = (sql, ...a) => { try { return (one(sql, ...a) || {}).n || 0; } catch { return 0; } };
  const add = (count, text, hash) => { if (count) it.push({ text: text.replace('{n}', count), url: base ? `${base}/${hash}` : null }); };
  add(n("SELECT COUNT(*) n FROM price_req WHERE status='pending'"), '💰 {n} طلب تعديل سعر من الدكاترة', '#workhub');
  add(n("SELECT COUNT(*) n FROM ac_jobs WHERE status='pending' AND kind IN ('cmp')"), '🔍 {n} ملف محتاج قرار في المقارنة', '#workhub');
  add(n("SELECT COUNT(*) n FROM ac_jobs WHERE status='pending' AND kind IN ('docpick','pre','clean','guide')"), '📥 {n} ملف واقف مستني موافقة', '#auto');
  add(n("SELECT COUNT(*) n FROM lfiles WHERE status IN ('new','sup') AND COALESCE(received_at,0)<?", Date.now() - 6 * 3600e3), '⏳ {n} ملف من الليدرز واقف أكتر من 6 ساعات', '#leaders');
  add(n("SELECT COUNT(DISTINCT lecture_id) n FROM doc_follow_log WHERE kind='escalate' AND at>?", Date.now() - 864e5), '👨‍⚕️ {n} دكتور اتصعّد للمشرف (مردش أو عنده مشكلة)', '#lectures');
  add(n("SELECT COUNT(*) n FROM stu_follow WHERE status='open'"), '📋 {n} طالب محتاج متابعة', '#studmsg');
  add(n("SELECT COUNT(*) n FROM pub_posts WHERE status='pending'"), '📣 {n} بوست مستني موافقتك في القنوات العامة', '#channels');
  try { if (require('./claude').blocked && require('./claude').blocked()) it.push({ text: '⛔ مفتاح الذكاء الاصطناعي واقف (رصيد أو حد)', url: base ? `${base}/#workhub` : null }); } catch { /* */ }
  try { const o = JSON.parse(setting('offsite_backup') || '{}'); if (!o.at || Date.now() - o.at > 2 * 864e5 || (o.to && !o.ok)) it.push({ text: '🛟 النسخة الاحتياطية اللي برّه السيرفر ماوصلتش آخر يومين', url: null }); } catch { /* */ }
  return it;
}
async function morning(force) {
  if (setting('morning_on') === '0' && !force) return null; const it = morningItems(), brand = setting('brand') || '';
  const text = it.length ? `☀️ صباح الخير · ${brand}\nالحاجات اللي مستنياك النهارده:\n\n${it.map(x => '• ' + x.text).join('\n')}` : `☀️ صباح الخير · ${brand}\nمفيش حاجة مستنياك النهارده ✓`;
  const kb = it.filter(x => x.url && /^https:/.test(x.url)).slice(0, 8).map(x => [{ text: x.text.slice(0, 60), url: x.url }]);
  const owners = all("SELECT DISTINCT tg_id FROM users WHERE role='admin' AND owner_id IS NOT NULL AND active=1 AND tg_id IS NOT NULL").map(x => x.tg_id), bot = require('./bot');
  if (owners.length) { for (const t of owners) await bot.send(t, text, kb.length ? { reply_markup: { inline_keyboard: kb } } : {}).catch(() => null); } else await bot.sendAdmin(text).catch(() => null);
  return { text, items: it.length };
}

/* ---------------- 4b. 🔐 a Telegram code at login ---------------- */
const pend = new Map(); // token → { aid, uid, list, code, exp, tries }
const TFA_ROLES = ['admin', 'supervisor'];
function tfaNeeded(aid, uid, trusted) {
  return D.withAcademy(aid, () => { if (setting('tfa_off15') !== '1') { D.run("INSERT INTO settings(key,value) VALUES('tfa_on','0') ON CONFLICT(key) DO UPDATE SET value='0'"); D.run("INSERT INTO settings(key,value) VALUES('tfa_off15','1') ON CONFLICT(key) DO UPDATE SET value='1'"); } /* v2.46.15 the owner closed the daily Telegram code for every academy (it can be turned on again from the settings) */ if (setting('tfa_on') === '0') return null; const u = one('SELECT id, role, tg_id, owner_id FROM users WHERE id=? AND active=1', uid); if (!u || !TFA_ROLES.includes(u.role) || !u.tg_id) return null;
    if (u.owner_id && setting('tfa_owner') !== '1') return null; if (trusted && String(trusted).split('_').includes(`${aid}u${uid}`)) return null;
    // v2.45 at most once a day: a code entered in the last 24 hours (on any device) is enough
    if (Date.now() - Number(setting('tfa_last_' + uid) || 0) < 24 * 3600e3) return null; return u; });
}
async function tfaStart(aid, uid, list, trusted) {
  const u = tfaNeeded(aid, uid, trusted); if (!u) return null; const code = String(crypto.randomInt(100000, 1000000)), token = crypto.randomBytes(18).toString('base64url');
  const sent = await D.withAcademy(aid, () => require('./bot').send(u.tg_id, `🔐 كود الدخول للداشبورد: ${code}\nصالح 5 دقايق. لو مش انت اللي بتدخل، غيّر كلمة المرور فورًا.`)).catch(() => null);
  if (!sent) return null; // the bot is down: never lock the team out
  for (const [k, v] of pend) if (v.exp < Date.now()) pend.delete(k);
  pend.set(token, { aid, uid, list, code, exp: Date.now() + 5 * 60e3, tries: 0 }); return token;
}
function tfaCheck(token, code) {
  const p = pend.get(String(token || '')); if (!p || p.exp < Date.now()) { pend.delete(String(token || '')); throw err('الكود انتهى، سجل دخول تاني', 401); }
  if (++p.tries > 5) { pend.delete(token); throw err('محاولات كتير، سجل دخول تاني', 429); }
  const a = Buffer.from(String(code || '').replace(/\D/g, '')), b = Buffer.from(p.code);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw err('الكود غلط', 401);
  pend.delete(token); try { D.withAcademy(p.aid, () => D.run("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", 'tfa_last_' + p.uid, String(Date.now()))); } catch { /* */ } return p;
}

/* ---------------- daily / hourly ---------------- */
async function tick() {
  ensure(); const L = require('./logic'), hm = L.localHM ? L.localHM() : '', day = L.dayStr ? L.dayStr() : new Date().toISOString().slice(0, 10);
  const once = k => run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', k, Date.now()).changes > 0;
  if (hm >= (setting('morning_time') || '09:00') && once(`morning:${D.aid()}:${day}`)) await morning().catch(e => console.error('morning', e.message));
  if (hm >= '03:30' && hm < '06:00' && once(`watch:${D.aid()}:${day}`)) await watchTick().catch(e => console.error('watch', e.message));
}

module.exports = { ensure, goodName, payState, authorOf, paidCheck, addFollow, follows, followAct, calls, profit, enrolments, watchTick, watch, readiness, morningItems, morning, tfaNeeded, tfaStart, tfaCheck, tick, waOf, tgOf, setS };
