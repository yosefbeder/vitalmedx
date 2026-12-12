'use strict';
// v2.40 talking to students from the academy's own Telegram account (tguser.js), the way a person would:
//  • late installments (Nerdio says the student has overdue installments)
//  • students who paid in the previous module and didn't subscribe to the current one (asks why; non-payers are skipped)
//  • any custom message to a chosen group of students (from the dashboard or from Claude through the MCP)
// Every message is written differently (no two in a row the same), sent one by one with random gaps, only in the allowed hours,
// with a daily cap. It never promises anything (no extensions, no discounts): it reminds, and anything else goes to customer service.
// Replies are read: simple ones («دفعت», «حاضر», «شكرًا») get a short human answer, everything else goes to customer service.
// Phone numbers never show in the dashboard, reports or the MCP (masked).
const D = require('./db');
const L = require('./logic');
const TU = require('./tguser');
const { one, all, run, setting } = D;
const set = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const J = s => { try { return JSON.parse(s || '{}'); } catch { return {}; } };

let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid();
  D.cur().exec(`CREATE TABLE IF NOT EXISTS out_camps(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, title TEXT, message TEXT, offer TEXT, filter TEXT, status TEXT NOT NULL DEFAULT 'running', created_by INTEGER, created_at INTEGER NOT NULL, done_at INTEGER);
    CREATE TABLE IF NOT EXISTS out_msgs(id INTEGER PRIMARY KEY, camp_id INTEGER NOT NULL, student TEXT, name TEXT, username TEXT, phone TEXT, info TEXT, status TEXT NOT NULL DEFAULT 'queued', error TEXT, text TEXT, tg_user INTEGER, sent_at INTEGER, reply TEXT, reply_at INTEGER, reply_kind TEXT, handoff INTEGER NOT NULL DEFAULT 0, handled_by INTEGER, handled_at INTEGER);
    CREATE INDEX IF NOT EXISTS out_msgs_camp ON out_msgs(camp_id, status); CREATE INDEX IF NOT EXISTS out_msgs_tg ON out_msgs(tg_user);
    CREATE TABLE IF NOT EXISTS tg_inbox(id INTEGER PRIMARY KEY, src_id INTEGER UNIQUE, tg_user INTEGER, username TEXT, name TEXT, text TEXT, at INTEGER, msg_id INTEGER, out_id INTEGER, kind TEXT, auto TEXT, status TEXT NOT NULL DEFAULT 'new', reply TEXT, reply_by INTEGER, reply_at INTEGER);`);
}
const cfg = () => ({ daily: Number(setting('out_daily') || 40), from: setting('out_from') || '10:00', to: setting('out_to') || '21:00', gap: [Number(setting('out_gap_min') || 60), Number(setting('out_gap_max') || 180)], offer: setting('out_offer') || '', on: setting('out_on') !== '0' });
const mask = p => (p ? '…' + String(p).slice(-3) : null);
const first = n => String(n || '').trim().split(/\s+/)[0] || '';
const money = (c, cur) => (c ? `${Math.round(c / 100)} ${cur === 'SAR' ? 'ريال' : cur === 'EGP' ? 'جنيه' : cur || ''}`.trim() : '');

/* ---------------- who: students from Nerdio ---------------- */
async function students() { // every student of this academy's Nerdio account, with what Nerdio knows about their money
  const NX = require('./nerdiomcp'); if (!NX.connected()) throw err('نيرديو مش مربوط للأكاديمية دي');
  const out = []; for (let page = 1; page <= 60; page++) {
    const b = await NX.read('get:users', null, { page: String(page), limit: '100', role: 'student' }); const us = (b && b.users) || [];
    for (const u of us) { if (u.deletedAt) continue;
      out.push({ id: u.id, name: u.fullName || '', username: u.telegramUsername || null, phone: u.mobileNumber || null, overdue: u.overdueInstallmentsCount || 0, debt: (u.financialSummary || {}).debtCent || 0, currency: (u.financialSummary || {}).currency || null,
        enr: (u.enrollments || []).map(e => ({ course: e.courseId, title: (e.course || {}).title || '', paid: e.amountPaidCent || 0, free: !!e.isFree || !!e.forgivenAt, remaining: e.remainingAmountCent || 0, expired: !!e.isExpired, overdue: (e.installments || []).some(i => i && i.status === 'OVERDUE') })) }); }
    const pg = b && b.pagination; if (!pg || page >= pg.totalPages || !us.length) break;
  }
  return out;
}
// the module running now and the one before it, per batch (only modules linked to a Nerdio course)
function modulePairs() {
  require('./modules').ensure(); const T = L.dayStr(), out = [];
  for (const b of all('SELECT id, code FROM batches WHERE active=1')) {
    const ms = all('SELECT * FROM modules WHERE batch_id=? AND nerdio_course_id IS NOT NULL AND COALESCE(nerdio_ok,1)=1 ORDER BY term, ord, id', b.id); if (ms.length < 2) continue;
    let ci = ms.findIndex(m => m.status === 'open' && (!m.start_date || m.start_date <= T) && (!m.end_date || m.end_date >= T)); if (ci < 0) ci = ms.findIndex(m => m.status === 'open'); if (ci <= 0) continue;
    out.push({ batch: b.code, cur: ms[ci], prev: ms[ci - 1] });
  }
  return out;
}
async function audience(kind, f = {}) {
  const st = await module.exports.students(); // (through exports so a test can stand in for Nerdio)
  if (kind === 'overdue') return st.filter(s => s.overdue > 0 || s.enr.some(e => e.overdue)).filter(s => !f.courses || s.enr.some(e => f.courses.includes(e.course))).map(s => ({ ...s, info: { amount: money(s.debt, s.currency), courses: s.enr.filter(e => e.remaining > 0).map(e => e.title).slice(0, 3) } }));
  if (kind === 'winback') { const out = [];
    for (const p of modulePairs()) for (const s of st) { const pe = s.enr.find(e => e.course === p.prev.nerdio_course_id), ce = s.enr.find(e => e.course === p.cur.nerdio_course_id);
      if (pe && !pe.free && pe.paid > 0 && !ce && !out.some(x => x.id === s.id)) out.push({ ...s, info: { prev: require('./clean').cleanTitle(p.prev.name), cur: require('./clean').cleanTitle(p.cur.name), batch: p.batch } }); }
    return out; }
  if (kind === 'custom') return st.filter(s => (!f.courses || s.enr.some(e => f.courses.includes(e.course))) && (!f.not_courses || !s.enr.some(e => f.not_courses.includes(e.course))) && (f.pay !== 'debt' || s.debt > 0) && (f.pay !== 'overdue' || s.overdue > 0) && (f.pay !== 'paid' || s.debt === 0)).map(s => ({ ...s, info: {} }));
  throw err('نوع الرسايل غلط');
}

/* ---------------- what: a different message each time ---------------- */
const pick = (a, r) => a[Math.floor(r() * a.length) % a.length];
function rng(seed) { let h = 2166136261; for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) / 4294967296); }
const HI = ['أهلًا يا {n}', 'إزيك يا {n}', 'ازيك يا {n}، عامل إيه؟', 'أهلا {n} 👋', 'السلام عليكم يا {n}', 'صباح الخير يا {n}', 'مساء الخير يا {n}', 'هاي يا {n}', 'يا هلا يا {n}', 'أهلًا {n}، يارب تكون بخير'];
const BODY = {
  overdue: ['معاك فريق {a}. بنفكّرك بس إن فيه قسط متأخر على اشتراكك{x}.', 'من {a}: حبينا نفكّرك إن فيه قسط فات ميعاده{x}.', 'بنطمن عليك ونفكّرك بالقسط المتأخر{x} في {a}.', 'رسالة صغيرة من {a}: القسط بتاعك{x} عدّى ميعاده.', 'فريق {a} هنا، فيه قسط متأخر عندك{x} حبينا نفكّرك بيه.'],
  winback: ['معاك فريق {a}. كنت معانا في {p} ولاحظنا إنك لسه ما اشتركتش في {c}.', 'من {a}: وحشتنا في {c} بعد ما كنت معانا في {p}.', 'كنت من طلبتنا في {p}، وحبينا نسألك عن {c}.', 'فريق {a} هنا، شفناك في {p} ومش لاقيينك في {c}.'],
};
const ASK = {
  overdue: ['لو دفعت خلاص ابعتلنا هنا ونراجعها.', 'لو فيه أي حاجة محتاج تكلمنا فيها رد علينا هنا.', 'لو سددته تجاهل الرسالة دي، ولو عندك سؤال احنا موجودين.', 'لو محتاج مساعدة في الدفع رد علينا هنا.'],
  winback: ['ممكن نعرف السبب؟ رأيك يفرق معانا جدًا.', 'هو فيه حاجة ماعجبتكش؟ قولنا بصراحة.', 'لو فيه سبب معين قولنا، عايزين نحسّن.', 'إيه اللي خلاك ما تكملش؟ أي ملاحظة تفرق معانا.'],
};
const BYE = ['', '🙏', 'شكرًا ليك', 'في انتظار ردك', 'بالتوفيق 🤍', 'تحياتنا'];
function compose(kind, m, camp, r, last) {
  const a = setting('file_brand') || setting('brand') || '', n = first(m.name) || 'دكتور', inf = J(m.info);
  if (kind === 'custom') { const t = String(camp.message || '').replace(/\{name\}|\{n\}/g, n); return t; }
  for (let i = 0; i < 6; i++) {
    const x = inf.amount ? ` (${inf.amount})` : '';
    const parts = [pick(HI, r).replace('{n}', n), pick(BODY[kind], r).replace('{a}', a || 'الأكاديمية').replace('{x}', x).replace('{p}', inf.prev || 'الموديول اللي فات').replace('{c}', inf.cur || 'الموديول الحالي'), pick(ASK[kind], r)];
    if (kind === 'winback' && camp.offer) parts.push(camp.offer);
    const b = pick(BYE, r); if (b) parts.push(b);
    const t = parts.join(r() < 0.5 ? '\n' : ' ').replace(/\s+\n/g, '\n');
    if (t !== last) return t;
  }
  return null;
}

/* ---------------- campaigns ---------------- */
const KIND_L = { overdue: 'الأقساط المتأخرة', winback: 'ما جددوش في الموديول الحالي', custom: 'رسالة مخصوصة' };
async function preview(kind, f = {}) {
  ensure(); const aud = await audience(kind, f), reach = aud.filter(s => s.username || s.phone), r = rng(Date.now());
  const dup = new Set(all("SELECT student FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE c.kind=? AND m.sent_at>?", kind, Date.now() - 3 * 86400e3).map(x => x.student));
  const fresh = reach.filter(s => !dup.has(s.id));
  return { kind, label: KIND_L[kind], total: aud.length, reachable: reach.length, no_contact: aud.length - reach.length, recent: reach.length - fresh.length, will_send: fresh.length,
    sample: fresh.slice(0, 3).map(s => compose(kind, { name: s.name, info: JSON.stringify(s.info) }, { message: f.message, offer: cfg().offer }, r)), names: fresh.slice(0, 30).map(s => s.name) };
}
async function create(u, kind, f = {}) {
  ensure(); if (kind === 'custom' && !String(f.message || '').trim()) throw err('اكتب الرسالة');
  if (!await TU.ready()) throw err('حساب تليجرام الأكاديمية مش متسجل دخول. ادخل عليه من الإعدادات الأول');
  const aud = await audience(kind, f), dup = new Set(all("SELECT student FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE c.kind=? AND m.sent_at>?", kind, Date.now() - 3 * 86400e3).map(x => x.student));
  const T = Date.now(), id = Number(run('INSERT INTO out_camps(kind,title,message,offer,filter,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)', kind, f.title || KIND_L[kind], kind === 'custom' ? String(f.message).slice(0, 3000) : null, kind === 'winback' ? (f.offer ?? cfg().offer) || null : null, JSON.stringify(f), 'running', u ? u.id : null, T).lastInsertRowid);
  let n = 0, nc = 0; for (const s of aud) { if (dup.has(s.id)) continue; const reach = s.username || s.phone; if (!reach) nc++;
    run('INSERT INTO out_msgs(camp_id,student,name,username,phone,info,status) VALUES(?,?,?,?,?,?,?)', id, s.id, s.name, s.username, s.phone, JSON.stringify(s.info || {}), reach ? 'queued' : 'no_tg'); n++; }
  D.audit && u && D.audit(u.id, 'outreach_create', { id, kind, n });
  return { id, queued: n - nc, no_contact: nc };
}
function setStatus(id, status) { ensure(); if (!['running', 'paused', 'cancelled'].includes(status)) throw err('حالة غلط'); run('UPDATE out_camps SET status=? WHERE id=?', status, id); if (status === 'cancelled') run("UPDATE out_msgs SET status='skipped' WHERE camp_id=? AND status='queued'", id); return camp(id); }
function camp(id) { ensure(); const c = one('SELECT * FROM out_camps WHERE id=?', id); if (!c) return null; const s = Object.fromEntries(all('SELECT status, COUNT(*) n FROM out_msgs WHERE camp_id=? GROUP BY status', id).map(x => [x.status, x.n]));
  return { ...c, label: KIND_L[c.kind], counts: s, replied: one('SELECT COUNT(*) n FROM out_msgs WHERE camp_id=? AND reply_at IS NOT NULL', id).n, handoff: one('SELECT COUNT(*) n FROM out_msgs WHERE camp_id=? AND handoff=1 AND handled_at IS NULL', id).n }; }
function list() { ensure(); return all('SELECT id FROM out_camps ORDER BY id DESC LIMIT 50').map(x => camp(x.id)); }
function msgs(id, q = {}) { ensure(); return all(`SELECT * FROM out_msgs WHERE camp_id=?${q.only === 'replies' ? ' AND reply_at IS NOT NULL' : q.only === 'no_tg' ? " AND status='no_tg'" : ''} ORDER BY id LIMIT 500`, id).map(m => ({ id: m.id, name: m.name, username: m.username, phone: mask(m.phone), status: m.status, error: m.error, sent_at: m.sent_at, text: m.text, reply: m.reply, reply_at: m.reply_at, reply_kind: m.reply_kind, handoff: !!m.handoff, handled: !!m.handled_at, info: J(m.info) })); }
// students the account couldn't reach: customer service calls them (the phone shows only here, for CS)
function noContact(id) { ensure(); return all("SELECT id, name, phone, info FROM out_msgs WHERE camp_id=? AND status IN ('no_tg','failed') ORDER BY id", id).map(m => ({ id: m.id, name: m.name, phone: m.phone, info: J(m.info) })); }

/* ---------------- sending: one at a time, human pace ---------------- */
function inHours(T = Date.now()) { const c = cfg(), hm = L.localHM(T); return hm >= c.from && hm < c.to; }
const sentToday = () => one("SELECT COUNT(*) n FROM out_msgs WHERE sent_at>=? AND status='sent'", L.dayStart()).n;
async function sendNext() {
  const c = cfg(); if (!c.on || !inHours()) return false; if (sentToday() >= c.daily) return false;
  const nextAt = Number(setting('out_next') || 0); if (Date.now() < nextAt) return false;
  const m = one("SELECT m.*, c.kind, c.message, c.offer FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE m.status='queued' AND c.status='running' ORDER BY c.id, m.id LIMIT 1"); if (!m) return false;
  const last = (one("SELECT text FROM out_msgs WHERE status='sent' ORDER BY sent_at DESC LIMIT 1") || {}).text;
  const text = compose(m.kind, m, m, rng(m.id + ':' + Date.now()), last); if (!text) { run("UPDATE out_msgs SET status='failed', error='empty' WHERE id=?", m.id); return true; }
  try { const r = await TU.send(m.username ? '@' + m.username : m.phone, text, m.name);
    run("UPDATE out_msgs SET status='sent', text=?, tg_user=?, sent_at=? WHERE id=?", text, r.user_id || null, Date.now(), m.id);
  } catch (e) {
    if (e.status === 429) { set('out_next', Date.now() + Math.max(600, e.wait || 3600) * 1000); try { require('./health').log('outreach', e.message); } catch { /* */ } return false; }
    if (e.code === 'login' || e.code === 'down') return false;
    run("UPDATE out_msgs SET status='failed', error=? WHERE id=?", String(e.message).slice(0, 200), m.id);
  }
  set('out_next', Date.now() + (c.gap[0] + Math.random() * Math.max(0, c.gap[1] - c.gap[0])) * 1000);
  for (const x of all("SELECT id FROM out_camps WHERE status='running'")) if (!one("SELECT 1 FROM out_msgs WHERE camp_id=? AND status='queued'", x.id)) run("UPDATE out_camps SET status='done', done_at=? WHERE id=?", Date.now(), x.id);
  return true;
}

/* ---------------- replies ---------------- */
const KINDS = [
  ['paid', /(دفعت|حولت|حوّلت|سددت|سدّدت|اتدفع|دافع|paid|transfer|حولته|دفعته)/i, ['تمام، شكرًا ليك 🙏 هنراجعها ونأكدلك.', 'شكرًا جدًا، هنتأكد منها ونرد عليك.', 'تسلم 🙏 الفريق هيراجعها ويبلغك.']],
  ['later', /(بكر[هة]|حاضر|ان شاء الله|إن شاء الله|هدفع|هسدد|اول الشهر|أول الشهر|قريب|الاسبوع الجاي|الأسبوع الجاي|later|soon|tomorrow)/i, ['تمام، شكرًا ليك 🙏', 'ماشي، ربنا ييسر 🤍', 'تمام، في انتظارك 🙏']],
  ['thanks', /^(شكرا|شكرًا|تمام|اوك|أوك|ok|okay|thanks|thank you|ماشي|👍|🙏|❤️|حاضر)[.!\s]*$/i, ['🙏', 'العفو 🤍', '']],
];
// the reason a student gives for not renewing (for the report)
const WHY = [['price', /(غالي|سعر|فلوس|مش معايا|ظروف|مادي)/i, 'السعر / الظروف المادية'], ['time', /(وقت|مشغول|امتحان|ضغط)/i, 'مش فاضي'], ['quality', /(شرح|دكتور|مستوى|مش عاجب|وحش|ضعيف)/i, 'مستوى الشرح'], ['other', /(مكان تاني|اكاديمية تانية|منصة تانية|سنتر|مذاكر لوحدي|لوحدي)/i, 'رايح مكان تاني / بيذاكر لوحده'], ['will', /(هشترك|هجدد|هكمل|ناوي|قريب)/i, 'ناوي يشترك']];
async function readInbox() {
  ensure(); let rows; try { rows = await TU.inbox(Number(setting('tgu_inbox_after') || 0)); } catch { return 0; }
  let n = 0;
  for (const x of rows) {
    set('tgu_inbox_after', x.id); if (one('SELECT 1 FROM tg_inbox WHERE src_id=?', x.id)) continue; n++;
    const om = one("SELECT m.*, c.kind FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE m.tg_user=? ORDER BY m.sent_at DESC LIMIT 1", x.user_id);
    const text = String(x.text || '').trim(); let kind = 'other', auto = null;
    if (om && text) for (const [k, re, ans] of KINDS) if (re.test(text) && !(om.kind === 'winback' && k !== 'thanks')) { kind = k; auto = ans[Math.floor(Math.random() * ans.length)]; break; }
    if (om && om.kind === 'winback') { const w = WHY.find(([, re]) => re.test(text)); kind = w ? 'why_' + w[0] : 'why'; auto = auto || ['شكرًا إنك قولتلنا 🙏 كلامك هيوصل للإدارة.', 'تسلم على ردك، ده بيفرق معانا جدًا 🤍', 'شكرًا ليك، هناخد بالنا من ده 🙏'][Math.floor(Math.random() * 3)]; }
    const id = Number(run('INSERT INTO tg_inbox(src_id,tg_user,username,name,text,at,msg_id,out_id,kind,auto,status) VALUES(?,?,?,?,?,?,?,?,?,?,?)', x.id, x.user_id ?? null, x.username ?? null, x.name ?? null, text || (x.media ? `[${x.media}]` : ''), x.at ?? Date.now(), x.msg_id ?? null, om ? om.id : null, kind, auto, auto && kind !== 'paid' && !kind.startsWith('why') ? 'auto' : 'new').lastInsertRowid);
    if (om) run('UPDATE out_msgs SET reply=?, reply_at=?, reply_kind=?, handoff=? WHERE id=?', text.slice(0, 1000), x.at, kind, kind === 'other' || kind === 'paid' ? 1 : 0, om.id);
    if (auto) { await new Promise(r => setTimeout(r, 4000 + Math.random() * 8000)); await TU.reply(x.user_id, auto).catch(() => null); }
    // to customer service: anything that isn't a simple reply (and «دفعت» so they check it). The CS bot module handles DMs from students it knows.
    if (!auto || kind === 'paid') await notifyCS(id).catch(() => null);
    else if (!om) await notifyCS(id).catch(() => null);
  }
  return n;
}
async function notifyCS(inboxId) {
  const x = one('SELECT * FROM tg_inbox WHERE id=?', inboxId); if (!x) return;
  try { if (await require('./csbot').onAccountDM(x)) return; } catch { /* no CS bot flow */ }
  const bot = require('./bot'), om = x.out_id ? one('SELECT m.*, c.kind FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE m.id=?', x.out_id) : null;
  const txt = `📥 رسالة على حساب تليجرام الأكاديمية\nمن: ${x.name || ''}${x.username ? ` (@${x.username})` : ''}${om ? `\nبخصوص: ${KIND_L[om.kind]}` : ''}\n\n${String(x.text || '').slice(0, 1200)}\n\nترد عليه من الداشبورد ← خدمة العملاء ← رسايل حساب التليجرام.`;
  let sent = false; for (const u of all("SELECT tg_id FROM users WHERE role='cs' AND active=1 AND tg_id IS NOT NULL")) { await bot.send(u.tg_id, txt).catch(() => null); sent = true; }
  if (!sent && bot.sendAdmin) await bot.sendAdmin(txt).catch(() => null);
}
function inbox(q = {}) { ensure(); return all(`SELECT * FROM tg_inbox${q.all ? '' : " WHERE status='new'"} ORDER BY id DESC LIMIT 300`).map(x => ({ ...x, about: x.out_id ? (one('SELECT c.kind FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE m.id=?', x.out_id) || {}).kind : null })); }
async function answer(u, id, text) {
  ensure(); const x = one('SELECT * FROM tg_inbox WHERE id=?', id); if (!x) throw err('الرسالة مش موجودة', 404); const t = String(text || '').trim(); if (!t) throw err('اكتب الرد');
  await TU.reply(x.tg_user, t.slice(0, 4000)); run("UPDATE tg_inbox SET status='done', reply=?, reply_by=?, reply_at=? WHERE id=?", t, u.id, Date.now(), id);
  if (x.out_id) run('UPDATE out_msgs SET handled_by=?, handled_at=? WHERE id=?', u.id, Date.now(), x.out_id); return { ok: true };
}
function close(u, id) { ensure(); const x = one('SELECT * FROM tg_inbox WHERE id=?', id); if (!x) throw err('مش موجودة', 404); run("UPDATE tg_inbox SET status='done', reply_by=?, reply_at=? WHERE id=?", u.id, Date.now(), id); if (x.out_id) run('UPDATE out_msgs SET handled_by=?, handled_at=? WHERE id=?', u.id, Date.now(), x.out_id); return { ok: true }; }

/* ---------------- tick + report ---------------- */
let busy = false;
async function tick() {
  if (busy) return; busy = true;
  try { ensure(); if (!one("SELECT 1 FROM out_camps LIMIT 1") && setting('tgf_on') !== '1' && setting('csb_tg') !== '1') return;
    if (!await TU.ready()) return;
    await readInbox(); await sendNext(); // one message a minute at most (the gap decides the real pace)
  } catch (e) { console.error('outreach', e.message); } finally { busy = false; }
}
function reportText(r0, r1) {
  try { ensure(); const cs = all('SELECT * FROM out_camps WHERE created_at<? AND COALESCE(done_at, ?)>=?', r1, Date.now(), r0); if (!cs.length) return '';
    const out = ['[المتابعة مع الطلبة من حساب تليجرام الأكاديمية] الحملة | اتبعت | ردوا | محتاج خدمة العملاء | مالهمش تليجرام'];
    for (const c of cs) { const x = camp(c.id); out.push(`${x.label}${c.title && c.title !== x.label ? ` (${c.title})` : ''} | ${x.counts.sent || 0} | ${x.replied} | ${x.handoff} | ${(x.counts.no_tg || 0) + (x.counts.failed || 0)}`); }
    const why = all("SELECT reply_kind k, COUNT(*) n FROM out_msgs WHERE reply_kind LIKE 'why%' AND reply_at>=? AND reply_at<? GROUP BY reply_kind", r0, r1);
    if (why.length) out.push('أسباب عدم التجديد: ' + why.map(w => `${(WHY.find(x => 'why_' + x[0] === w.k) || [, , 'سبب تاني'])[2]} ${w.n}`).join(' · '));
    const paid = one("SELECT COUNT(*) n FROM out_msgs WHERE reply_kind='paid' AND reply_at>=? AND reply_at<?", r0, r1).n, later = one("SELECT COUNT(*) n FROM out_msgs WHERE reply_kind='later' AND reply_at>=? AND reply_at<?", r0, r1).n;
    if (paid || later) out.push(`الأقساط: ${paid} قالوا دفعوا (محتاجين مراجعة) · ${later} وعدوا يدفعوا`);
    return out.join('\n');
  } catch { return ''; }
}
module.exports = { ensure, cfg, preview, create, setStatus, camp, list, msgs, noContact, inbox, answer, close, tick, readInbox, sendNext, reportText, compose, rng, KIND_L, audience, students, modulePairs };
