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
  D.cur().exec(`CREATE TABLE IF NOT EXISTS stu_late(nerdio_id TEXT PRIMARY KEY, name TEXT, phone TEXT, username TEXT, first_at INTEGER, since INTEGER, amount INTEGER, currency TEXT, paid INTEGER, courses TEXT, last_seen INTEGER, cleared_at INTEGER, times INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS stu_block(nerdio_id TEXT PRIMARY KEY, name TEXT, blocked INTEGER NOT NULL DEFAULT 1, by INTEGER, at INTEGER, ok INTEGER, error TEXT);
    CREATE TABLE IF NOT EXISTS stu_notes(id INTEGER PRIMARY KEY, nerdio_id TEXT NOT NULL, text TEXT NOT NULL, by INTEGER, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS stu_notes_n ON stu_notes(nerdio_id);`);
  D.cur().exec('DELETE FROM tg_inbox WHERE tg_user IN (777000, 42777)'); // v2.41 drop any Telegram service message kept before (login codes)
  for (const [c, t] of [['to_user', 'INTEGER'], ['to_name', 'TEXT']]) try { D.cur().exec(`ALTER TABLE out_msgs ADD COLUMN ${c} ${t}`); } catch { /* there */ } // v2.47 sent by the student's Telegram id (linked in «👥 العملاء»)
  try { D.cur().exec('ALTER TABLE stu_block ADD COLUMN auto INTEGER NOT NULL DEFAULT 0'); } catch { /* there */ } // v2.47.3 1 = the system blocked him (🚩); 0 = a person did
}
const cfg = () => ({ daily: Number(setting('out_daily') || 40), from: setting('out_from') || '10:00', to: setting('out_to') || '21:00', gap: [Number(setting('out_gap_min') || 60), Number(setting('out_gap_max') || 180)], offer: setting('out_offer') || '', on: setting('out_on') !== '0', wb_days: Math.max(14, Number(setting('out_wb_days') || 14)), od_days: Number(setting('out_od_days') || 3), noreply_days: Number(setting('out_noreply_days') || 3), order: setting('out_order') === 'rr' ? 'rr' : 'seq' }); // v2.50.2 the campaigns one after another (default) or taking turns
const mask = p => (p ? '…' + String(p).slice(-3) : null);
const first = n => { const g = require('./v244').goodName(n); return g === 'دكتور' ? '' : g; }; // v2.44 a real first name, else «دكتور»
const money = (c, cur) => (c ? `${Math.round(c / 100)} ${cur === 'SAR' ? 'ريال' : cur === 'EGP' ? 'جنيه' : cur || ''}`.trim() : '');

/* ---------------- who: students from Nerdio ---------------- */
async function students() { // every student of this academy's Nerdio account, with what Nerdio knows about their money
  const NX = require('./nerdiomcp'); if (!NX.connected()) throw err('نيرديو مش مربوط للأكاديمية دي');
  const raw = []; let au = null; for (let page = 1; page <= 60; page++) {
    const b = await NX.read('get:users', null, { page: String(page), limit: '100', role: 'student' }); const us = (b && b.users) || [];
    if (!au) au = require('./v244').authorOf(us); // v2.44 only this academy's own courses count
    for (const u of us) if (!u.deletedAt) raw.push(u);
    const pg = b && b.pagination; if (!pg || page >= pg.totalPages || !us.length) break;
  }
  await bundleAmounts(raw).catch(e => console.error('bundle amounts', e.message)); // v2.52 each bundle installment's own amount
  return raw.map(u => studentOf(u, au));
}
/* v2.52 a bundle's installments in the student's own record carry no amount (it used to be what's left ÷ how many are left, which is wrong when
   they differ): the bundle's purchases list has each installment's amount. Read once in a while; anything missing → the old split. */
const BAM = new Map(); let bamAt = 0;
async function bundleAmounts(users) {
  if (Date.now() - bamAt < 30 * 60e3 && BAM.size) return; const NX = require('./nerdiomcp'), ids = new Set();
  for (const u of users) for (const e of u.enrollments || []) { const bp = e.bundlePurchase || {}, bid = bp.bundleId || (bp.bundle && bp.bundle.id) || e.bundleId || null; if (e.bundlePurchaseId && bid) ids.add(bid); }
  if (!ids.size) return; const next = new Map();
  for (const bid of [...ids].slice(0, 40)) {
    for (let page = 1; page <= 10; page++) { let b = null; try { b = await NX.read('get:bundles/[id]/purchases', { id: bid }, { page: String(page), limit: '100' }); } catch { break; }
      const ps = (b && (b.purchases || b.items || b.data || (Array.isArray(b) ? b : []))) || []; if (!ps.length) break;
      for (const p of ps) { const xs = (p.installments || []).map(i => ({ id: i.id || null, d: dueOf(i), a: Number(i.amountCent) || 0 })).filter(x => x.a > 0); if (p.id && xs.length) next.set(String(p.id), xs); }
      const pg = b && b.pagination; if (!pg || page >= (pg.totalPages || 1) || ps.length < 100) break; } }
  if (next.size) { BAM.clear(); for (const [k, v] of next) BAM.set(k, v); } bamAt = Date.now();
}
const bundleAmt = (e, i) => { const xs = BAM.get(String(e.bundlePurchaseId || (e.bundlePurchase || {}).id || '')); if (!xs) return 0; const d = dueOf(i), x = xs.find(y => (i.id && y.id === i.id) || (d && y.d && Math.abs(y.d - d) < 36e5 * 12)); return x ? x.a : 0; };
// one Nerdio user → what we need about his money (also used by the CS staff bot)
const dueOf = i => Date.parse(i.dueDate || i.dueAt || i.date || '') || null;
// v2.47.2 Nerdio leaves an installment's status empty: late = its day is over and it isn't paid (its payment confirmed); «OVERDUE» if it says so.
// A course of a bundle: only the bundle's installments count (Nerdio's own per-course ones there are not the real ones).
const instPaid = i => !!i && ((i.payment && /^(CONFIRM|SUCCE|ACCEPT|APPROV|PAID|COMPLETE)/i.test(String(i.payment.status || ''))) || /^(PAID|CONFIRMED|COMPLETED)$/i.test(String(i.status || '')));
const instLate = (i, T = Date.now()) => !!i && (i.status === 'OVERDUE' || (!instPaid(i) && !/^(CANCEL|VOID|WAIVE|FORGIV)/i.test(String(i.status || '')) && (dueOf(i) || Infinity) + 864e5 <= T));
const instOf = e => (e.bundlePurchase || e.bundlePurchaseId ? (e.bundlePurchase && e.bundlePurchase.installments) || [] : e.installments || []);
const freeOf = e => !!e.isFree || !!e.forgivenAt || !!(e.bundlePurchase && (e.bundlePurchase.isFree || e.bundlePurchase.forgivenAt));
const lastPaid = e => { const v = (e.payments || []).filter(p => p && p.status === 'CONFIRMED' && p.createdAt).map(p => Date.parse(p.createdAt)).filter(Boolean); return v.length ? Math.max(...v) : null; };
// v2.47.1 Nerdio's enrollment has no date of its own: its first confirmed payment, else any payment, else its first installment
function firstAt(e) { const ps = (e.payments || []).filter(p => p && p.createdAt), t = xs => { const v = xs.map(p => Date.parse(p.createdAt)).filter(Boolean); return v.length ? Math.min(...v) : null; };
  return t(ps.filter(p => p.status === 'CONFIRMED')) || t(ps) || (() => { const v = (e.installments || []).map(dueOf).filter(Boolean); return v.length ? Math.min(...v) : null; })(); }
// v2.50 the unpaid installments of one enrollment: {d: its day, a: amount, late}. A bundle's installments carry no amount: what's left ÷ how many are left
function unpaidOf(e, T = Date.now()) {
  const xs = instOf(e).filter(i => i && !instPaid(i) && !/^(CANCEL|VOID|WAIVE|FORGIV)/i.test(String(i.status || '')) && dueOf(i)), bundle = !!(e.bundlePurchase || e.bundlePurchaseId);
  const per = bundle && xs.length ? Math.round((e.remainingAmountCent || 0) / xs.length) : 0;
  return xs.map(i => ({ d: dueOf(i), a: bundle ? (Number(i.amountCent) > 0 ? Number(i.amountCent) : bundleAmt(e, i) || per) : (i.amountCent || 0), late: instLate(i, T) })); // v2.52 a bundle installment's own amount when Nerdio has it
}
// v2.50 his paid installments: the day each was due and the day it was paid (the installment's payment, found among the enrollment's payments)
function paidHist(e) {
  const pays = new Map([...(e.payments || []), ...((e.bundlePurchase && e.bundlePurchase.payments) || [])].filter(p => p && p.id).map(p => [p.id, p]));
  return instOf(e).filter(i => i && instPaid(i) && dueOf(i)).map(i => { const p = i.payment && pays.get(i.payment.id), at = p ? Date.parse(p.createdAt || p.updatedAt || '') || null : Date.parse(i.paidAt || '') || null; return at ? { d: dueOf(i), p: at } : null; }).filter(Boolean);
}
function studentOf(u, author) {
  if (author) u = { ...u, enrollments: (u.enrollments || []).filter(e => !e.course || !e.course.author || !e.course.author.id || e.course.author.id === author) }; // v2.44 another author's course never counts
  const T = Date.now(), lateOf = e => (freeOf(e) ? [] : instOf(e).filter(i => instLate(i, T)));
  const enr = (u.enrollments || []).map(e => ({ id: e.id, course: e.courseId, title: (e.course || {}).title || '', paid: e.amountPaidCent || 0, total: e.totalAmountCent || 0, free: !!e.isFree || !!e.forgivenAt || !!(e.bundlePurchase && (e.bundlePurchase.isFree || e.bundlePurchase.forgivenAt)), prog: e.progress && e.progress.completed != null ? Number(e.progress.completed) || 0 : null, ptot: e.progress && e.progress.total != null ? Number(e.progress.total) || 0 : null, /* v2.52 a forgiven bundle is free too · how much of the module he opened */ remaining: e.remainingAmountCent || 0, expired: !!(e.isExpired || (e.bundlePurchase && e.bundlePurchase.isExpired)), exp_at: Date.parse(e.expiredAt || (e.bundlePurchase && e.bundlePurchase.expiredAt) || '') || null, /* v2.50.2 ⏸ when his subscription was stopped */
    overdue: lateOf(e).length > 0, odn: lateOf(e).length, since: Math.min(...lateOf(e).map(dueOf).filter(Boolean), Infinity),
    bundle: e.bundlePurchaseId || null, at: Date.parse(e.createdAt || e.enrolledAt || '') || firstAt(e), lp: lastPaid(e), cur: e.currency || null, ins: freeOf(e) ? [] : unpaidOf(e, T), hist: freeOf(e) ? [] : paidHist(e), // v2.50 how he paid before (🟢 / 🟡 / 🔴) // v2.50 each unpaid installment (its day + amount) for «حملات التحصيل»
    // v2.47.3 each confirmed payment (its own currency, and Nerdio's EGP) — «🏛 بنك الجامعات» without a sheet
    pays: (e.payments || []).filter(p => p && p.status === 'CONFIRMED' && p.createdAt).map(p => ({ a: p.originalAmountCent ?? p.amountCent ?? 0, egp: p.originalCurrency ? p.amountCent || 0 : (e.currency === 'EGP' ? p.amountCent || 0 : null), at: Date.parse(p.createdAt) || null })) })); // v2.47 a bundle's money is on every course of it: counted once (see once())
  const once = (f) => { const seen = new Set(); return enr.reduce((a, e) => { if (e.bundle) { if (seen.has(e.bundle)) return a; seen.add(e.bundle); } return a + f(e); }, 0); };
  const since = Math.min(...enr.map(e => e.since), Infinity);
  const own = author && (u.enrollments || []).length !== undefined, debtOwn = once(e => (e.free ? 0 : e.remaining || 0));
  return { id: u.id, name: u.fullName || '', username: u.telegramUsername || null, phone: u.mobileNumber || null, overdue: own ? once(e => (e.overdue ? 1 : 0)) : u.overdueInstallmentsCount || 0, debt: own ? debtOwn : (u.financialSummary || {}).debtCent || 0, currency: (u.financialSummary || {}).currency || (enr[0] && (u.enrollments[0] || {}).currency) || null,
    allowed: u.installmentsAllowed !== false, odn: once(e => e.odn || 0), since: Number.isFinite(since) ? since : null, paid: once(e => e.paid || 0), enr, tg: u.telegramChatId ? Number(u.telegramChatId) || null : null, joined: Date.parse(u.createdAt || '') || null };
}
// the module running now and every module before it, per batch (only modules linked to a Nerdio course)
function modulePairs() {
  require('./modules').ensure(); const T = L.dayStr(), out = [];
  for (const b of all('SELECT id, code FROM batches WHERE active=1')) {
    const ms = all('SELECT * FROM modules WHERE batch_id=? AND nerdio_course_id IS NOT NULL AND COALESCE(nerdio_ok,1)=1 ORDER BY term, ord, id', b.id); if (ms.length < 2) continue;
    let ci = ms.findIndex(m => m.status === 'open' && (!m.start_date || m.start_date <= T) && (!m.end_date || m.end_date >= T)); if (ci < 0) ci = ms.findIndex(m => m.status === 'open'); if (ci <= 0) continue;
    out.push({ batch: b.code, cur: ms[ci], prev: ms[ci - 1], prevs: ms.slice(0, ci) });
  }
  return out;
}
// v2.47 students linked to their chat on the academy account («👥 العملاء»): reached by their Telegram id (no username / phone needed),
// and the account keeps showing them by their code («KF226-014 محمد») when a phone has to be used
function linkMap() { try { const C = require('./customers'); C.ensure(); return new Map(all('SELECT *, (tg_user IN (SELECT user_id FROM tgc_chats) OR tg_by IN (\'phone\',\'bot\')) chat FROM cust WHERE nerdio_id IS NOT NULL').map(c => [c.nerdio_id, { tg: c.tg_user, chat: !!c.chat, label: c.code ? C.label(c) : null, ban: !!c.ban, batch: c.batch_id || null }])); } catch { return new Map(); } } // v2.47.1 the whole row: his name carries his state; ⛔ students get no group messages
// v2.50.3 🧪 test accounts never in a campaign
async function audience(kind, f = {}) { const ts = require('./camp250').testSet(), r = await audience0(kind, f); return r.filter(s => !ts.has(String(s.id))); }
async function audience0(kind, f = {}) {
  if (kind === 'collect' || kind === 'subs') return require('./camp250').audience(kind, f); // v2.50 «حملات الطلبة»
  // v2.47.1 «📊 حالة العملاء»: a message to the students of one mark (or several), whoever we know (Nerdio's or the registration bot's)
  // v2.47.3 🤔 the hesitant (🔗 got the link / 💰 asked the price, didn't subscribe): by their chat on the academy account, known students or not
  if ((kind === 'custom' || kind === 'feedback') && f.hes) { const C = require('./customers');
    return C.hesitant(null, f.hes, { batches: f.batches }).map(h => ({ id: h.cust ? (one('SELECT nerdio_id FROM cust WHERE id=?', h.cust.id) || {}).nerdio_id || 'c' + h.cust.id : 'u' + h.user_id, name: h.name || '', username: h.username || null, phone: null, enr: [], tg_link: h.user_id, tg_chat: true,
      tg_label: h.cust ? C.label(one('SELECT * FROM cust WHERE id=?', h.cust.id)) || null : null, info: {} })); }
  // v2.47.3 📅 a module starting soon: who paid an earlier module of the batch and isn't in it yet
  if ((kind === 'custom' || kind === 'feedback') && f.next) { const C = require('./customers'), m = C.nextList(null).find(x => x.id === f.next); if (!m) return [];
    return m.students.map(x => one('SELECT * FROM cust WHERE id=?', x.id)).filter(Boolean).map(c => ({ id: c.nerdio_id || 'c' + c.id, name: c.name || c.reg_name || '', username: null, phone: c.phone || null, enr: [], tg_link: c.tg_user || null,
      tg_chat: !!(c.tg_user && (c.tg_by === 'phone' || c.tg_by === 'bot' || one('SELECT 1 x FROM tgc_chats WHERE user_id=?', c.tg_user))), tg_label: C.label(c) || null, info: {} })); }
  if ((kind === 'custom' || kind === 'feedback') && f.states && f.states.length) { const C = require('./customers'), seen = new Set(), out = [];
    for (const k of f.states) for (const c of C.stateRows(null, k, f.batches)) { if (seen.has(c.id) || c.ban) continue; seen.add(c.id);
      out.push({ id: c.nerdio_id || 'c' + c.id, name: c.name || c.reg_name || '', username: null, phone: c.phone || null, enr: [], tg_link: c.tg_user || null, tg_chat: !!(c.tg_user && (c.tg_by === 'phone' || c.tg_by === 'bot' || one('SELECT 1 x FROM tgc_chats WHERE user_id=?', c.tg_user))), tg_label: C.label(c) || null, info: {} }); }
    return out; }
  const lm = linkMap(), st = (await module.exports.students()).filter(s => !(lm.get(s.id) || {}).ban).map(s => { const l = lm.get(s.id); return l ? { ...s, tg_link: l.tg || null, tg_chat: l.chat, tg_label: l.label || null } : s; }); // (through exports so a test can stand in for Nerdio)
  if (kind === 'overdue') return st.filter(s => s.overdue > 0 || s.enr.some(e => e.overdue)).filter(s => !f.courses || s.enr.some(e => f.courses.includes(e.course))).map(s => ({ ...s, info: { amount: money(s.debt, s.currency), courses: s.enr.filter(e => e.remaining > 0).map(e => e.title).slice(0, 3) } }));
  if (kind === 'winback') { const out = [];
    // v2.41 paid in ANY earlier module of the batch (not only the one right before) and not in the current one
    for (const p of modulePairs()) for (const s of st) { if (out.some(x => x.id === s.id) || s.enr.some(e => e.course === p.cur.nerdio_course_id)) continue;
      const pm = [...p.prevs].reverse().find(m => s.enr.some(e => e.course === m.nerdio_course_id && !e.free && e.paid > 0)); if (!pm) continue;
      out.push({ ...s, info: { prev: require('./clean').cleanTitle(pm.name), cur: require('./clean').cleanTitle(p.cur.name), batch: p.batch } }); }
    return out; }
  if (kind === 'custom' || kind === 'feedback') { let xs = st.filter(s => (!f.batches || f.batches.includes((lm.get(s.id) || {}).batch)) && (!f.courses || s.enr.some(e => f.courses.includes(e.course))) && (!f.not_courses || !s.enr.some(e => f.not_courses.includes(e.course))) && (f.pay !== 'debt' || s.debt > 0) && (f.pay !== 'overdue' || s.overdue > 0) && (f.pay !== 'paid' || s.debt === 0));
    // v2.44 a random sample of N students per module (feedback from a few, not everyone)
    const N = Math.max(0, Math.min(500, Number(f.sample) || 0)); if (N && f.courses && f.courses.length) { const r = rng(String(f.seed || Date.now())), pickN = (a, n) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b.slice(0, n); }, seen = new Set(), out = [];
      for (const c of f.courses) for (const s of pickN(xs.filter(s => s.enr.some(e => e.course === c) && !seen.has(s.id)), N)) { seen.add(s.id); out.push(s); } xs = out; }
    return xs.map(s => ({ ...s, info: {} })); };
  throw err('نوع الرسايل غلط');
}

/* ---------------- what: a different message each time ---------------- */
const pick = (a, r) => a[Math.floor(r() * a.length) % a.length];
function rng(seed) { let h = 2166136261; for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) / 4294967296); }
// v2.41 formal and respectful: no «هاي», no casual emoji. Still varied so no two messages in a row are the same.
const HI = ['السلام عليكم يا {n}', 'السلام عليكم ورحمة الله يا {n}', 'أهلًا بحضرتك يا {n}', 'مساء الخير يا {n}', 'صباح الخير يا {n}', 'تحية طيبة يا {n}', 'أهلًا وسهلًا يا {n}، نتمنى تكون بخير', 'السلام عليكم، نتمنى تكون بخير يا {n}'];
const BODY = {
  overdue: ['معاك فريق {a}. نحب نفكّر حضرتك إن فيه قسط متأخر على اشتراكك{x}.', 'من فريق {a}: نود تذكير حضرتك بقسط فات موعد سداده{x}.', 'فريق {a} بيبلغ حضرتك إن فيه قسط مستحق ومتأخر{x}.', 'نحب نذكّر حضرتك من فريق {a} بالقسط المتأخر على اشتراكك{x}.', 'معاك فريق {a}، وده تذكير بقسط عدّى موعده{x}.'],
  winback: ['معاك فريق {a}. حضرتك كنت معانا في المديولات اللي فاتت، ولاحظنا إنك لسه ما اشتركتش في المديول الحالي.', 'من فريق {a}: كان يسعدنا وجود حضرتك معانا قبل كده، ونحب نطمّن هل فيه سبب منعك من الاشتراك في المديول الجديد؟', 'فريق {a} بيتواصل مع حضرتك لأنك كنت من طلبتنا، ولسه ما انضميتش للمديول الحالي.', 'معاك فريق {a}. لاحظنا إن حضرتك ما كملتش معانا في المديول الحالي.'], // v2.44 no module names
};
const ASK = {
  overdue: ['لو حضرتك سددته بالفعل يا ريت تبلغنا هنا علشان نراجعه.', 'لو فيه أي استفسار بخصوص الدفع إحنا موجودين للرد على حضرتك.', 'لو تم السداد برجاء تجاهل الرسالة، ولو محتاج مساعدة إحنا في الخدمة.', 'يا ريت تتواصل معانا هنا لو محتاج أي مساعدة في السداد.'],
  winback: ['ممكن نعرف السبب؟ رأي حضرتك يهمنا جدًا.', 'لو فيه أي ملاحظة على الشرح أو الخدمة يسعدنا نسمعها من حضرتك.', 'يا ريت تشاركنا السبب علشان نقدر نطوّر من خدمتنا.', 'هل فيه حاجة نقدر نساعد حضرتك فيها؟ رأيك يفرق معانا.'],
};
const BYE = ['', 'شكرًا لحضرتك.', 'مع خالص التحية.', 'في انتظار رد حضرتك.', 'بالتوفيق دائمًا.', 'تحياتنا.'];
function compose(kind, m, camp, r, last) {
  const a = setting('file_brand') || setting('brand') || '', n = first(m.name) || 'دكتور', inf = J(m.info);
  if (kind === 'custom' || kind === 'feedback' || kind === 'collect' || kind === 'subs') return require('./camp250').fill(camp.message, m); // v2.50 {name} {amount} {total} {module} {due}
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
const KIND_L = { overdue: 'الأقساط المتأخرة', winback: 'ما جددوش في الموديول الحالي', custom: 'رسالة مخصوصة', feedback: 'رأي الطلبة (فيدباك)', collect: 'حملة تحصيل', subs: 'حملة اشتراكات' };
// v2.41 how long before the same student can get the same kind again: «didn't renew» at least 2 weeks (settable, never less)
const gapDays = kind => kind === 'winback' ? Math.max(14, Number(setting('out_wb_days') || 14)) : kind === 'overdue' ? Math.max(1, Number(setting('out_od_days') || 3)) : 1; // v2.50 «تحصيل» / «اشتراكات»: not twice the same day
const recent = kind => new Set(all("SELECT student FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE c.kind=? AND (m.sent_at>? OR (m.status='queued' AND c.status IN ('running','paused')))", kind, Date.now() - gapDays(kind) * 86400e3).map(x => x.student));
async function preview(kind, f = {}) {
  ensure(); const C2 = require('./camp250'); C2.ensure(); const exR = {}, stopped = []; f = { ...f, _ex: exR, _stopped: stopped }; // v2.52 who is out and why, before anything goes
  const ch = C2.chOf(f), stops = C2.stopSet(), gone = ['collect', 'overdue'].includes(kind) ? C2.goneSet() : new Set(), aud = (await audience(kind, f)).filter(s => !stops.has(String(s.id)) && !gone.has(String(s.id))), reach = aud.filter(s => C2.reachable(s, ch)), r = rng(Date.now());
  const dup = recent(kind);
  const fresh = reach.filter(s => !dup.has(s.id));
  const ov = C2.overview(kind, aud, f, dup); // v2.50 the whole picture first: how many, the money we aim at, what they owe in all, per batch, every student
  return { kind, label: KIND_L[kind], gap_days: gapDays(kind), total: aud.length, reachable: reach.length, no_contact: aud.length - reach.length, recent: reach.length - fresh.length, will_send: fresh.length, channels: ch,
    sample: fresh.slice(0, 3).map(s => compose(kind, { name: s.name, info: JSON.stringify(s.info) }, { message: f.message, offer: cfg().offer }, r)), names: fresh.slice(0, 30).map(s => s.name), ...ov,
    excluded: Object.values(exR).sort((a, b) => b.n - a.n), stopped: stopped.sort((a, b) => b.days - a.days).slice(0, 300), stopped_msg: kind === 'collect' ? 'أهلًا يا دكتور، معاك خدمة عملاء الأكاديمية 🌷 كنا عايزين نطمن عليك: لسه مكمّل معانا في المديول؟ لو فيه أي حاجة مضايقاك أو محتاج نرتب القسط بطريقة تناسبك قولنا.' : null };
}
async function create(u, kind, f = {}) {
  ensure(); const C2 = require('./camp250'); C2.ensure(); const ch = C2.chOf(f);
  if ((kind === 'custom' || kind === 'feedback' || kind === 'collect' || kind === 'subs') && !String(f.message || '').trim()) throw err('اكتب الرسالة');
  if (ch.includes('tg') && !ch.includes('nx') && !await TU.ready()) throw err('حساب تليجرام الأكاديمية مش متسجل دخول. ادخل عليه من الإعدادات الأول');
  if (ch.includes('nx') && !require('./nerdiomcp').connected()) throw err('نيرديو مش مربوط للأكاديمية دي');
  const stops = C2.stopSet(), gone = ['collect', 'overdue'].includes(kind) ? C2.goneSet() : new Set(), aud = (await audience(kind, f)).filter(s => !stops.has(String(s.id)) && !gone.has(String(s.id))), dup = recent(kind), att = f.att ? C2.attOf(f.att) : null; /* v2.50 «ماتبعتليش تاني»: never again, any kind */ if (f.att && !att) throw err('الملف اللي اترفع مش موجود، ارفعه تاني');
  const T = Date.now(), start = Number(f.start_at) > T ? Number(f.start_at) : null, fu = f.fu_on !== false && String(f.followup || '').trim() ? 1 : 0;
  const id = Number(run('INSERT INTO out_camps(kind,title,message,offer,filter,status,created_by,created_at,start_at,channels,followup,fu_days,fu_on,att_path,att_name,att_mime) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', kind, f.title || KIND_L[kind], ['custom', 'feedback', 'collect', 'subs'].includes(kind) ? String(f.message).slice(0, 3000) : null, kind === 'winback' ? (f.offer ?? cfg().offer) || null : null,
    JSON.stringify({ ...f, att: undefined, message: undefined, followup: undefined }), 'running', u ? u.id : null, T, start, ch.join(','), fu ? String(f.followup).slice(0, 3000) : null, Math.max(1, Math.min(14, Number(f.fu_days) || 2)), fu, att, att ? f.att_name || null : null, att ? f.att_mime || null : null).lastInsertRowid);
  let n = 0, nc = 0, tgt = 0, owed = 0, cur = null; for (const s of aud) { if (dup.has(s.id)) continue; const reach = C2.reachable(s, ch); if (!reach) nc++; const i = s.info || {}; cur = cur || i.cur || null; if (reach) { tgt += i.target || 0; owed += i.owed || 0; }
    run('INSERT INTO out_msgs(camp_id,student,name,username,phone,info,status,to_user,to_name,target,owed,batch) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', id, s.id, s.name || null, s.username || null, s.phone || null, JSON.stringify(i), reach ? 'queued' : 'no_tg', s.tg_link || null, s.tg_label || null, i.target || 0, i.owed || 0, i.batch || null); n++; }
  run('UPDATE out_camps SET target=?, owed=?, cur=? WHERE id=?', tgt, owed, cur, id);
  if (kind === 'subs') { const pr = { g: 0, y: 0, r: 0 }; for (const s of aud) if (!dup.has(s.id) && C2.reachable(s, ch) && s.info && s.info.pred) pr[s.info.pred.k]++; run('UPDATE out_camps SET aim=? WHERE id=?', f.aim != null ? f.aim : C2.aimOf(pr), id); } // v2.52 the number of subscriptions aimed at
  D.audit && u && D.audit(u.id, 'outreach_create', { id, kind, n, channels: ch.join(','), start_at: start });
  return { id, queued: n - nc, no_contact: nc, start_at: start };
}
// v2.52 «✏️ تعديل»: a campaign's name always; while it isn't cancelled, its channels, its message and its follow-up (they apply to whoever
//   didn't get them yet: what went already stays as it went), and for «اشتراكات» the number aimed at.
async function edit(u, id, b = {}) {
  ensure(); const C2 = require('./camp250'); C2.ensure(); const c = one('SELECT * FROM out_camps WHERE id=?', id); if (!c) throw err('الحملة مش موجودة', 404);
  const sets = [], args = [], did = [];
  if (b.title !== undefined) { const t = String(b.title || '').trim().slice(0, 100); if (t.length < 2) throw err('اكتب اسم الحملة'); if (t !== c.title) { sets.push('title=?'); args.push(t); did.push('الاسم'); } }
  const more = ['channels', 'message', 'followup', 'fu_on', 'aim'].some(k => b[k] !== undefined);
  if (more && c.status === 'cancelled') throw err('الحملة اتلغت: تقدر تغيّر اسمها بس');
  let ch = null;
  if (b.channels !== undefined) {
    ch = (Array.isArray(b.channels) ? b.channels : String(b.channels || '').split(',')).map(String).filter(x => ['tg', 'nx'].includes(x)); ch = [...new Set(ch)];
    if (!ch.length) throw err('اختار قناة واحدة على الأقل (تليجرام أو شات نيرديو)');
    const was = String(c.channels || 'tg').split(',').filter(Boolean).sort().join(','); if (ch.slice().sort().join(',') === was) ch = null; // the same channels: nothing to check or change
  }
  if (ch) {
    if (ch.includes('nx') && !require('./nerdiomcp').connected()) throw err('نيرديو مش مربوط للأكاديمية دي');
    if (ch.includes('tg') && !ch.includes('nx') && !await TU.ready()) throw err('حساب تليجرام الأكاديمية مش متسجل دخول. ادخل عليه من الإعدادات الأول');
    sets.push('channels=?'); args.push(ch.join(',')); did.push('القنوات');
  }
  if (b.message !== undefined) { if (!['custom', 'feedback', 'collect', 'subs'].includes(c.kind)) throw err('الحملة دي رسالتها بتتكتب لوحدها'); const t = String(b.message || '').trim(); if (!t) throw err('اكتب الرسالة'); if (t.slice(0, 3000) !== String(c.message || '').trim()) { sets.push('message=?'); args.push(t.slice(0, 3000)); did.push('الرسالة'); } }
  if (b.followup !== undefined || b.fu_on !== undefined) { const t = String(b.followup !== undefined ? b.followup || '' : c.followup || '').trim().slice(0, 3000), on = b.fu_on === undefined ? !!t : !!b.fu_on && !!t;
    if ((t || null) !== (c.followup ? String(c.followup).trim() || null : null) || (on ? 1 : 0) !== (c.fu_on ? 1 : 0)) { sets.push('followup=?', 'fu_on=?'); args.push(t || null, on ? 1 : 0); did.push('المتابعة');
      if (!on) run("UPDATE out_msgs SET fu_status=NULL WHERE camp_id=? AND fu_status='queued'", id); } } // follow-up off: the ones waiting don't go
  if (b.aim !== undefined) { if (c.kind !== 'subs') throw err('المستهدف لحملات الاشتراكات بس'); const n = b.aim === null || b.aim === '' ? null : Number(b.aim); if (n !== null && !(Number.isInteger(n) && n >= 0 && n <= 100000)) throw err('المستهدف رقم صحيح'); if (n !== (c.aim == null ? null : Number(c.aim))) { sets.push('aim=?'); args.push(n); did.push('المستهدف'); } }
  if (!sets.length) throw err('مفيش حاجة اتغيّرت');
  sets.push('edited_at=?', 'edited_by=?'); args.push(Date.now(), u ? u.id : null);
  run(`UPDATE out_camps SET ${sets.join(', ')} WHERE id=?`, ...args, id);
  // new channels: whoever couldn't be reached before may be now (and the other way round), only for the ones not sent yet
  let req = 0, noc = 0;
  if (ch) for (const m of all("SELECT id, student, username, phone, to_user, info, status FROM out_msgs WHERE camp_id=? AND status IN ('queued','no_tg')", id)) {
    const inf = J(m.info), ok = (ch.includes('tg') && !!(m.username || m.phone || m.to_user)) || (ch.includes('nx') && C2.reachNx({ id: m.student, enr: inf.enr_ids && inf.enr_ids.length ? inf.enr_ids : String(m.student).match(/^[cu]/) ? [] : [1] }));
    if (ok && m.status === 'no_tg') { run("UPDATE out_msgs SET status='queued' WHERE id=?", m.id); req++; } else if (!ok && m.status === 'queued') { run("UPDATE out_msgs SET status='no_tg' WHERE id=?", m.id); noc++; } }
  if (ch && req && c.status === 'done') run("UPDATE out_camps SET status='running', done_at=NULL WHERE id=?", id);
  D.audit && u && D.audit(u.id, 'outreach_edit', { id, what: did, channels: ch ? ch.join(',') : undefined, requeued: req || undefined });
  return { ...camp(id), msg: `✓ اتعدّل: ${did.join('، ')}${req ? ` · ${req} طالب بقى ينفع يوصلهم وهيتبعتلهم` : ''}${noc ? ` · ${noc} مابقاش ينفع يوصلهم بالقنوات دي` : ''}` };
}
function setStatus(id, status) { ensure(); if (!['running', 'paused', 'cancelled'].includes(status)) throw err('حالة غلط'); run('UPDATE out_camps SET status=? WHERE id=?', status, id); if (status === 'cancelled') run("UPDATE out_msgs SET status='skipped' WHERE camp_id=? AND status='queued'", id); return camp(id); }
function camp(id) { ensure(); const c = one('SELECT * FROM out_camps WHERE id=?', id); if (!c) return null; const s = Object.fromEntries(all('SELECT status, COUNT(*) n FROM out_msgs WHERE camp_id=? GROUP BY status', id).map(x => [x.status, x.n]));
  let res = null; try { res = require('./camp250').campResults(id); } catch { /* */ } // v2.50 seen / answered / paid / subscribed / follow-up / calls
  return { ...c, filter: undefined, att_path: undefined, att: c.att_path ? { name: c.att_name || 'ملف' } : null, label: KIND_L[c.kind], counts: s, replied: res ? res.replied : one('SELECT COUNT(*) n FROM out_msgs WHERE camp_id=? AND reply_at IS NOT NULL', id).n, handoff: one('SELECT COUNT(*) n FROM out_msgs WHERE camp_id=? AND handoff=1 AND handled_at IS NULL', id).n, res }; }
function list() { ensure(); return all('SELECT id FROM out_camps ORDER BY id DESC LIMIT 50').map(x => camp(x.id)); }
function msgs(id, q = {}) { ensure(); return all(`SELECT * FROM out_msgs WHERE camp_id=?${q.only === 'replies' ? ' AND reply_at IS NOT NULL' : q.only === 'no_tg' ? " AND status='no_tg'" : ''} ORDER BY id LIMIT 500`, id).map(m => ({ id: m.id, name: m.name, username: m.username, phone: mask(m.phone), status: m.status, error: m.error, sent_at: m.sent_at, text: m.text, reply: m.reply, reply_at: m.reply_at, reply_kind: m.reply_kind, handoff: !!m.handoff, handled: !!m.handled_at, info: J(m.info) })); }
// students the account couldn't reach: customer service calls them (the phone shows only here, for CS)
function noContact(id) { ensure(); try { require('./camp250').ensure(); } catch { /* */ } return all("SELECT id, name, phone, info, call, status, promise_at, promise_note FROM out_msgs WHERE camp_id=? AND (status IN ('no_tg','failed') OR call=1) ORDER BY call, id", id).map(m => ({ id: m.id, name: m.name, phone: m.phone, info: J(m.info), why: m.call && m.promise_at ? `وعد يدفع ${require('./camp250').dayLabel(m.promise_at)} ولسه ما دفعش${m.promise_note ? ` (${m.promise_note})` : ''}` : m.call ? 'ما ردش ولا دفع بعد المتابعة' : m.status === 'failed' ? 'الرسالة ما وصلتش' : 'مالوش تليجرام' })); } // v2.50 + whoever didn't answer after the follow-up

/* ---------------- sending: one at a time, human pace ---------------- */
function inHours(T = Date.now()) { const c = cfg(), hm = L.localHM(T); return hm >= c.from && hm < c.to; }
const sentToday = () => one("SELECT COUNT(*) n FROM out_msgs WHERE sent_at>=? AND status='sent'", L.dayStart()).n;
async function sendNext() { return require('./camp250').sendNext(); } // v2.50 one queue for every kind: channels, start time, follow-ups, the check before each message
async function sendNextOld() {
  const c = cfg(); if (!c.on || !inHours()) return false; if (sentToday() >= c.daily) return false;
  const nextAt = Number(setting('out_next') || 0); if (Date.now() < nextAt) return false;
  const m = one("SELECT m.*, c.kind, c.message, c.offer FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE m.status='queued' AND c.status='running' ORDER BY c.id, m.id LIMIT 1"); if (!m) return false;
  const last = (one("SELECT text FROM out_msgs WHERE status='sent' ORDER BY sent_at DESC LIMIT 1") || {}).text;
  const text = compose(m.kind, m, m, rng(m.id + ':' + Date.now()), last); if (!text) { run("UPDATE out_msgs SET status='failed', error='empty' WHERE id=?", m.id); return true; }
  try { const r = await TU.send(m.username ? '@' + m.username : m.phone, text, m.to_name || m.name, m.to_user); // v2.47 his Telegram id first (linked), then @username / phone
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
  ['paid', /(دفعت|حولت|حوّلت|سددت|سدّدت|اتدفع|دافع|paid|transfer|حولته|دفعته)/i, ['شكرًا لحضرتك، هنراجع السداد ونأكد لحضرتك.', 'شكرًا جزيلًا، الفريق هيتأكد منه ويرد على حضرتك.', 'شكرًا لحضرتك، هيتم المراجعة وإبلاغك.']],
  ['later', /(بكر[هة]|حاضر|ان شاء الله|إن شاء الله|هدفع|هسدد|اول الشهر|أول الشهر|قريب|الاسبوع الجاي|الأسبوع الجاي|later|soon|tomorrow)/i, ['شكرًا لحضرتك، في انتظارك.', 'تمام، ربنا ييسر لحضرتك.', 'شكرًا لحضرتك على الرد.']],
  ['thanks', /^(شكرا|شكرًا|تمام|اوك|أوك|ok|okay|thanks|thank you|ماشي|👍|🙏|❤️|حاضر)[.!\s]*$/i, ['العفو.', 'العفو، في الخدمة دائمًا.', '']],
];
// the reason a student gives for not renewing (for the report)
const WHY = [['price', /(غالي|سعر|فلوس|مش معايا|ظروف|مادي)/i, 'السعر / الظروف المادية'], ['time', /(وقت|مشغول|امتحان|ضغط)/i, 'مش فاضي'], ['quality', /(شرح|دكتور|مستوى|مش عاجب|وحش|ضعيف)/i, 'مستوى الشرح'], ['other', /(مكان تاني|اكاديمية تانية|منصة تانية|سنتر|مذاكر لوحدي|لوحدي)/i, 'رايح مكان تاني / بيذاكر لوحده'], ['will', /(هشترك|هجدد|هكمل|ناوي|قريب)/i, 'ناوي يشترك']];
// v2.46.18 the owner stopped the students' messages of the academy's Telegram account from reaching the dashboard (760 waiting): «⏸» = they are not kept at all
const inboxOff = () => { if (!setting('v24618_inbox')) { set('v24618_inbox', '1'); if (one('SELECT 1 x FROM tg_inbox LIMIT 1')) { set('tg_inbox_off', '1'); try { run("UPDATE tg_inbox SET status='closed' WHERE status='new'"); } catch { /* */ } } } return setting('tg_inbox_off') === '1'; }; // v2.46.18 the owner: «وقفه كله» (once, every academy that already gets them; a new one starts on)
function inboxOnOff(u, on) { ensure(); const t = Date.now(); set('tg_inbox_off', on ? '0' : '1');
  if (!on) { const n = run("UPDATE tg_inbox SET status='closed' WHERE status='new'").changes; D.audit && D.audit(u ? u.id : null, 'tg_inbox_off', { closed: n }); return { on: false, closed: n }; }
  set('tg_inbox_on_at', t); D.audit && D.audit(u ? u.id : null, 'tg_inbox_on', {}); return { on: true }; }
async function readInbox() {
  ensure(); let rows; try { rows = await TU.inbox(Number(setting('tgu_inbox_after') || 0)); } catch { return 0; }
  if (inboxOff()) { if (rows.length) set('tgu_inbox_after', rows[rows.length - 1].id); return 0; } // stopped: moved past, nothing kept (turned on again → only what comes after)
  let n = 0;
  for (const x of rows) {
    set('tgu_inbox_after', x.id); if (one('SELECT 1 FROM tg_inbox WHERE src_id=?', x.id)) continue;
    if ([777000, 42777].includes(Number(x.user_id)) || /^(telegram|تيليجرام|تليجرام)$/i.test(String(x.name || '').trim())) continue; // v2.41 Telegram's own service messages (login codes) never enter
    n++;
    const om = one("SELECT m.*, c.kind FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE m.tg_user=? ORDER BY m.sent_at DESC LIMIT 1", x.user_id);
    const text = String(x.text || '').trim(); let kind = 'other', auto = null;
    if (om && text && om.kind !== 'feedback') for (const [k, re, ans] of KINDS) if (re.test(text) && !(om.kind === 'winback' && k !== 'thanks')) { kind = k; auto = ans[Math.floor(Math.random() * ans.length)]; break; }
    if (om && om.kind === 'feedback' && text) { kind = 'feedback'; auto = ['شكرًا لحضرتك، رأيك وصلنا وهيفرق معانا.', 'شكرًا جدًا على وقتك ورأيك.', 'وصلنا رد حضرتك، شكرًا لمساعدتنا نتحسن.'][Math.floor(Math.random() * 3)]; } // v2.44 feedback
    if (om && om.kind === 'winback') { const w = WHY.find(([, re]) => re.test(text)); kind = w ? 'why_' + w[0] : 'why'; auto = auto || ['شكرًا لحضرتك على التوضيح، رأيك هيوصل للإدارة.', 'شكرًا لحضرتك، ردك يهمنا جدًا.', 'شكرًا لحضرتك، هناخد الملاحظة دي في الاعتبار.'][Math.floor(Math.random() * 3)]; }
    // v2.46.10 a group message: the platform answers the FIRST reply only (one short thanks), never more; anything after that is for customer service
    const first = !!om && !om.reply_at && !one('SELECT 1 x FROM tg_inbox WHERE out_id=?', om.id); if (om && !first) auto = null;
    const id = Number(run('INSERT INTO tg_inbox(src_id,tg_user,username,name,text,at,msg_id,out_id,kind,auto,status) VALUES(?,?,?,?,?,?,?,?,?,?,?)', x.id, x.user_id ?? null, x.username ?? null, x.name ?? null, text || (x.media ? `[${x.media}]` : ''), x.at ?? Date.now(), x.msg_id ?? null, om ? om.id : null, kind, auto, kind === 'thanks' ? 'auto' : 'new').lastInsertRowid); // v2.46.10 only a plain «شكرًا / تمام» is closed by itself; the rest waits for customer service
    if (om) run('UPDATE out_msgs SET reply=?, reply_at=?, reply_kind=?, handoff=? WHERE id=?', text.slice(0, 1000), x.at, kind, kind === 'other' || kind === 'paid' ? 1 : 0, om.id);
    if (kind === 'paid' && setting('paid_check') !== '0') { const aid = D.aid(); setImmediate(() => D.withAcademy(aid, () => require('./v244').paidCheck(id, om)).catch(e => console.error('paid check', e.message))); continue; } // v2.44 checked on Nerdio
    if (auto) { await new Promise(r => setTimeout(r, 4000 + Math.random() * 8000)); await TU.reply(x.user_id, auto).catch(() => null); }
    // v2.41 no team-bot notices: customer service reviews these messages in the dashboard («رسايل الطلبة» ← «رسايل حساب التليجرام»)
  }
  return n;
}
function inbox(q = {}) { ensure(); return all(`SELECT * FROM tg_inbox${q.all ? '' : " WHERE status='new'"} ORDER BY id DESC LIMIT 300`).map(x => ({ ...x, about: x.out_id ? (one('SELECT c.kind FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE m.id=?', x.out_id) || {}).kind : null })); }
async function answer(u, id, text) {
  ensure(); const x = one('SELECT * FROM tg_inbox WHERE id=?', id); if (!x) throw err('الرسالة مش موجودة', 404); const t = String(text || '').trim(); if (!t) throw err('اكتب الرد');
  await TU.reply(x.tg_user, t.slice(0, 4000)); run("UPDATE tg_inbox SET status='done', reply=?, reply_by=?, reply_at=? WHERE id=?", t, u.id, Date.now(), id);
  if (x.out_id) run('UPDATE out_msgs SET handled_by=?, handled_at=? WHERE id=?', u.id, Date.now(), x.out_id); return { ok: true };
}
function close(u, id) { ensure(); const x = one('SELECT * FROM tg_inbox WHERE id=?', id); if (!x) throw err('مش موجودة', 404); run("UPDATE tg_inbox SET status='done', reply_by=?, reply_at=? WHERE id=?", u.id, Date.now(), id); if (x.out_id) run('UPDATE out_msgs SET handled_by=?, handled_at=? WHERE id=?', u.id, Date.now(), x.out_id); return { ok: true }; }

/* ---------------- v2.41 students with late installments: history, who doesn't answer, block installments ---------------- */
// once a day: remember who is late (and since when) so the CS bot can warn even after they pay, and the sheet knows «since when»
async function syncLate(force) {
  ensure(); if (!force && setting('stu_late_day') === L.dayStr()) return 0;
  const NX = require('./nerdiomcp'); if (!NX.connected()) return 0;
  const ts0 = require('./camp250').testSet(), st = (await module.exports.students()).filter(x => !ts0.has(String(x.id))), T = Date.now(), seen = new Set(); set('stu_late_day', L.dayStr()); // v2.50.3 🧪 not in the late lists
  for (const x of st) { if (!(x.overdue > 0 || x.enr.some(e => e.overdue))) continue; seen.add(x.id);
    const o = one('SELECT * FROM stu_late WHERE nerdio_id=?', x.id), courses = JSON.stringify(x.enr.filter(e => e.overdue || e.remaining > 0).map(e => e.title).slice(0, 5));
    if (!o) run('INSERT INTO stu_late(nerdio_id,name,phone,username,first_at,since,amount,currency,paid,courses,last_seen) VALUES(?,?,?,?,?,?,?,?,?,?,?)', x.id, x.name, x.phone, x.username, T, x.since, x.debt, x.currency, x.paid, courses, T);
    else run('UPDATE stu_late SET name=?, phone=?, username=?, since=COALESCE(?,since), amount=?, currency=?, paid=?, courses=?, last_seen=?, cleared_at=NULL, times=times+CASE WHEN cleared_at IS NOT NULL THEN 1 ELSE 0 END WHERE nerdio_id=?', x.name, x.phone, x.username, x.since, x.debt, x.currency, x.paid, courses, T, x.id); }
  for (const o of all('SELECT nerdio_id FROM stu_late WHERE cleared_at IS NULL')) if (!seen.has(o.nerdio_id)) run('UPDATE stu_late SET cleared_at=? WHERE nerdio_id=?', T, o.nerdio_id);
  for (const x of st) { const b = one('SELECT * FROM stu_block WHERE nerdio_id=?', x.id); if (b && !!b.blocked === x.allowed && b.ok) run('UPDATE stu_block SET blocked=? WHERE nerdio_id=?', x.allowed ? 0 : 1, x.id); }
  return seen.size;
}
// late students who got our installment messages and didn't answer for «out_noreply_days» (default 3)
function noReply() {
  ensure(); const days = Math.max(1, Number(setting('out_noreply_days') || 3)), lim = Date.now() - days * 86400e3, out = [];
  for (const o of all('SELECT * FROM stu_late WHERE cleared_at IS NULL ORDER BY COALESCE(since, first_at)')) {
    const ms = all("SELECT m.sent_at, m.reply_at FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE c.kind='overdue' AND m.student=? AND m.status='sent' ORDER BY m.sent_at", o.nerdio_id); if (!ms.length) continue;
    const lastSent = ms.at(-1).sent_at; if (lastSent > lim || ms.some(m => m.reply_at && m.reply_at >= lastSent)) continue;
    const b = one('SELECT * FROM stu_block WHERE nerdio_id=?', o.nerdio_id);
    out.push({ id: o.nerdio_id, name: o.name, phone: o.phone, username: o.username, late: money(o.amount, o.currency), late_cent: o.amount, currency: o.currency, since: o.since || o.first_at, paid: money(o.paid, o.currency), courses: J(o.courses), sent: ms.length, last_sent: lastSent, blocked: !!(b && b.blocked && b.ok) });
  }
  return { days, rows: out };
}
// v2.47.3 Nerdio now takes {allowed} (it refused {installmentsAllowed}) · auto: the system did it (🚩), not a person
async function setInstallments(u, ids, allowed, auto = false) {
  ensure(); const NX = require('./nerdiomcp'); if (!NX.connected()) throw err('نيرديو مش مربوط للأكاديمية دي'); const res = [];
  for (const id of ids.slice(0, 500)) { const nm = (one('SELECT name FROM stu_late WHERE nerdio_id=?', id) || {}).name || null;
    try { await NX.change('patch:users/[id]/installments', { id }, { allowed: !!allowed });
      run('INSERT INTO stu_block(nerdio_id,name,blocked,by,at,ok,error,auto) VALUES(?,?,?,?,?,1,NULL,?) ON CONFLICT(nerdio_id) DO UPDATE SET blocked=excluded.blocked, by=excluded.by, at=excluded.at, ok=1, error=NULL, auto=excluded.auto, name=COALESCE(excluded.name,name)', id, nm, allowed ? 0 : 1, u ? u.id : null, Date.now(), auto ? 1 : 0); res.push({ id, ok: true });
      try { run('UPDATE cust SET inst_off=?, updated_at=? WHERE nerdio_id=?', allowed ? 0 : 1, Date.now(), id); } catch { /* «👥 العملاء» not set up */ } // v2.47.3 🔒 right away
    // v2.47.3 a refused change leaves what Nerdio has as it was (only the error is kept)
    } catch (e) { run('INSERT INTO stu_block(nerdio_id,name,blocked,by,at,ok,error) VALUES(?,?,?,?,?,0,?) ON CONFLICT(nerdio_id) DO UPDATE SET at=excluded.at, ok=0, error=excluded.error', id, nm, allowed ? 1 : 0, u ? u.id : null, Date.now(), String(e.message).slice(0, 200)); res.push({ id, ok: false, error: e.message }); } }
  if (u && D.audit) D.audit(u.id, allowed ? 'installments_allow' : 'installments_block', { n: ids.length, ok: res.filter(x => x.ok).length });
  return { done: res.filter(x => x.ok).length, failed: res.filter(x => !x.ok) };
}
// everything that should make customer service stop and look before adding this student (CS staff bot + dashboard)
function risk(nu) {
  ensure(); const id = nu.id, x = nu.enr ? nu : studentOf(nu), out = [];
  if (x.overdue > 0 || x.enr.some(e => e.overdue)) out.push({ k: 'late_now', text: `عليه أقساط متأخرة دلوقتي: ${money(x.debt, x.currency) || ''}${x.since ? ` (متأخر من ${new Date(x.since).toISOString().slice(0, 10)})` : ''}` });
  const h = one('SELECT * FROM stu_late WHERE nerdio_id=?', id);
  if (h && h.cleared_at && !out.length) out.push({ k: 'late_before', text: `اتأخر في الأقساط قبل كده${h.times > 1 ? ` (${h.times} مرات)` : ''}، آخرها لحد ${new Date(h.cleared_at).toISOString().slice(0, 10)}` });
  const b = one('SELECT * FROM stu_block WHERE nerdio_id=? AND blocked=1 AND COALESCE(ok,1)=1', id); if (!x.allowed || b) out.push({ k: 'blocked', text: 'ممنوع من التقسيط (كاش بس)' });
  const nr = noReply().rows.find(r => r.id === id); if (nr) out.push({ k: 'noreply', text: `مبيردش علينا: اتبعتله ${nr.sent} ${nr.sent === 1 ? 'رسالة' : 'رسايل'} عن الأقساط ومردش` });
  else { const m = one("SELECT COUNT(*) n FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE c.kind='overdue' AND m.student=? AND m.status='sent' AND m.reply_at IS NULL", id); if (m && m.n >= 2) out.push({ k: 'noreply', text: `اتبعتله ${m.n} رسايل عن الأقساط من غير رد` }); }
  const ns = all('SELECT n.text, n.at, u.name FROM stu_notes n LEFT JOIN users u ON u.id=n.by WHERE n.nerdio_id=? ORDER BY n.id DESC LIMIT 3', id); for (const n of ns) out.push({ k: 'note', text: `ملاحظة${n.name ? ` من ${n.name}` : ''}: ${n.text}` });
  return out;
}
function addNote(u, id, text) { ensure(); const t = String(text || '').trim().slice(0, 1000); if (!t) throw err('اكتب الملاحظة'); run('INSERT INTO stu_notes(nerdio_id,text,by,at) VALUES(?,?,?,?)', String(id), t, u ? u.id : null, Date.now()); return { ok: true }; }
function notes(id) { ensure(); return all('SELECT n.id, n.text, n.at, u.name FROM stu_notes n LEFT JOIN users u ON u.id=n.by WHERE n.nerdio_id=? ORDER BY n.id DESC LIMIT 50', String(id)); }
function history(id) { ensure(); return { late: one('SELECT * FROM stu_late WHERE nerdio_id=?', String(id)) || null, block: one('SELECT * FROM stu_block WHERE nerdio_id=?', String(id)) || null,
  msgs: all('SELECT c.kind, m.status, m.sent_at, m.text, m.reply, m.reply_at FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE m.student=? ORDER BY m.id DESC LIMIT 30', String(id)).map(m => ({ ...m, label: KIND_L[m.kind] })) }; }

/* ---------------- tick + report ---------------- */
let busy = false;
async function tick() {
  if (busy) return; busy = true;
  try { ensure(); try { if (L.localHM() >= '05:00') await syncLate(); } catch (e) { console.error('late sync', e.message); }
    if (!one("SELECT 1 FROM out_camps LIMIT 1") && setting('tgf_on') !== '1' && setting('csb_tg') !== '1') return;
    const tgOk = await TU.ready(); // v2.50 a campaign only on Nerdio still goes when the account is logged out
    if (tgOk) await readInbox(); await require('./camp250').sendNext(tgOk); // one message a minute at most (the gap decides the real pace)
    await require('./camp250').tick(); // v2.50 every couple of hours: seen / answered / paid / subscribed, the follow-ups, the call list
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
module.exports = { _unpaidOf: (...a) => unpaidOf(...a), edit, instLate, instPaid, instOf, inboxOff, inboxOnOff, studentOf, syncLate, noReply, setInstallments, risk, addNote, notes, history, gapDays, ensure, cfg, preview, create, setStatus, camp, list, msgs, noContact, inbox, answer, close, tick, readInbox, sendNext, reportText, compose, rng, KIND_L, audience, students, modulePairs };
