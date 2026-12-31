'use strict';
// v2.51 «➕ مبلغ يدوي»: a doctor explained something by hand, outside the platform → someone of the team asks for an amount for him:
// how much (a must) and what he explained (a must), in one of his own batches. Approved → it goes to the doctor's account as
// «مستحقات إضافية» (in his next settlement). The doctor sees «شغل يدوي» and the subject only — never the asker's words.
// v2.52 the owner's words: «المبالغ اليدوية تروح للمشرف، مش لصاحب الأكاديمية، للمشرف والأدمن… وأي حد فيهم يقبلها عادي».
//   Who asks: a coordinator, a supervisor, the academy's admin (the owner too).
//   Who decides: the batch's supervisor or the academy's admin — whoever answers first (the owner can still decide, he isn't told).
//   A supervisor of that batch / the academy's admin who adds it himself: it is in at once (he is the one who approves).
//   Nobody to tell (no supervisor / admin on the bot) → the owner is told, so a request is never lost.
const D = require('./db'), { one, all, run } = D, L = require('./logic');
const err = (m, s = 400) => Object.assign(new Error(m), { status: s });
const ensure = () => D.cur().exec(`CREATE TABLE IF NOT EXISTS man_pay(id INTEGER PRIMARY KEY, doctor_id INTEGER NOT NULL, batch_id INTEGER, subject_id INTEGER, amount REAL NOT NULL,
  what TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'wait', by INTEGER NOT NULL, at INTEGER NOT NULL, final REAL, reason TEXT, decided_by INTEGER, decided_at INTEGER, extra_id INTEGER);
  CREATE INDEX IF NOT EXISTS man_pay_s ON man_pay(status);`);
const isOwner = u => !!(u && u.owner_id);
const canAsk = u => !!u && ['supervisor', 'admin', 'coordinator'].includes(u.role);
const mny = n => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US');
const subjName = id => (id ? (one('SELECT name FROM subjects WHERE id=?', id) || {}).name || '' : '');
const supOf = bid => (bid ? (one('SELECT supervisor_id FROM batches WHERE id=?', bid) || {}).supervisor_id || null : null);
// may this person approve a request of this batch?
const canDecide = (u, bid) => !!u && (isOwner(u) || u.role === 'admin' || (u.role === 'supervisor' && Number(supOf(bid)) === Number(u.id)));
// who is told: the batch's supervisor + the academy's admins (never the owner), else the owner
function deciders(bid, skip) {
  const ids = new Set(), out = [], add = x => { if (x && x.tg_id && !ids.has(x.id) && Number(x.id) !== Number(skip)) { ids.add(x.id); out.push(x); } };
  const s = supOf(bid); if (s) add(one('SELECT id, name, tg_id FROM users WHERE id=? AND active=1', s));
  for (const a of all("SELECT id, name, tg_id FROM users WHERE role='admin' AND owner_id IS NULL AND active=1")) add(a);
  if (!out.length) for (const o of all('SELECT id, name, tg_id FROM users WHERE owner_id IS NOT NULL AND active=1')) add(o);
  return out;
}
function row(x, u) {
  const d = one('SELECT name FROM users WHERE id=?', x.doctor_id), b = x.batch_id ? one('SELECT code FROM batches WHERE id=?', x.batch_id) : null, by = one('SELECT name FROM users WHERE id=?', x.by), dd = x.decided_by ? one('SELECT name FROM users WHERE id=?', x.decided_by) : null;
  return { ...x, doctor: d ? d.name : '—', batch: b ? b.code : null, subject: subjName(x.subject_id) || null, by_name: by ? by.name : '—', decided_name: dd ? dd.name : null, can_decide: u ? x.status === 'wait' && canDecide(u, x.batch_id) : undefined };
}
// approved: the amount goes to the doctor's account (the doctor sees «شغل يدوي» + the subject)
function approve(u, x, fin, T) {
  const sub = subjName(x.subject_id), note = `شغل يدوي${sub ? `: ${sub}` : ''}`;
  const eid = Number(run('INSERT INTO extra_pay(user_id,amount,note,by,created_at) VALUES(?,?,?,?,?)', x.doctor_id, fin, note, u.id, T).lastInsertRowid);
  run("UPDATE man_pay SET status='ok', final=?, decided_by=?, decided_at=?, extra_id=? WHERE id=?", fin, u.id, T, eid, x.id);
  D.audit && D.audit(u.id, 'manpay_ok', { id: x.id, amount: fin, was: x.amount });
  return note;
}
async function create(u, body = {}) {
  ensure(); if (!canAsk(u)) throw err('للمنسق والمشرف وأدمن الأكاديمية', 403);
  const doctor = one("SELECT u.id, u.name, u.tg_id FROM users u WHERE u.id=? AND u.role='doctor' AND u.active=1", Number(body.doctor_id)); if (!doctor) throw err('اختار الدكتور');
  const amount = Math.round(Number(body.amount) * 100) / 100; if (!(amount > 0 && amount <= 100000)) throw err('اكتب المبلغ (رقم أكبر من صفر)');
  const what = String(body.what || '').trim().slice(0, 500); if (what.length < 3) throw err('اكتب الدكتور شرح إيه');
  const bid = Number(body.batch_id) || null, ids = L.batchIds(u); if (!bid) throw err('اختار الدفعة'); if (ids && !ids.includes(bid)) throw err('الدفعة دي مش من دفعاتك', 403);
  if (!one('SELECT 1 x FROM batches WHERE id=?', bid)) throw err('الدفعة مش موجودة');
  const sid = Number(body.subject_id) || null; if (sid && !one('SELECT 1 x FROM subjects WHERE id=?', sid)) throw err('المادة مش موجودة');
  const T = Date.now(), id = Number(run('INSERT INTO man_pay(doctor_id,batch_id,subject_id,amount,what,by,at) VALUES(?,?,?,?,?,?,?)', doctor.id, bid, sid, amount, what, u.id, T).lastInsertRowid);
  D.audit && D.audit(u.id, 'manpay_ask', { id, doctor: doctor.id, amount });
  const bot = require('./bot');
  if (canDecide(u, bid)) { // the batch's supervisor / the admin adds it himself → in at once
    const note = approve(u, one('SELECT * FROM man_pay WHERE id=?', id), amount, T);
    if (doctor.tg_id) bot.send(doctor.tg_id, `💵 اتضاف لحسابك ${mny(amount)} جنيه (${note}).`).catch(() => null);
    return { ok: true, id, done: true, msg: `✓ اتضاف ${mny(amount)} جنيه لحساب ${doctor.name}` };
  }
  const b = one('SELECT code FROM batches WHERE id=?', bid), sub = subjName(sid);
  const txt = `💵 طلب مبلغ يدوي #${id}\nمن: ${u.name}\nالدكتور: ${doctor.name}\nالدفعة: ${b ? b.code : '—'}${sub ? `\nالمادة: ${sub}` : ''}\nالمبلغ: ${mny(amount)} جنيه\nشرح إيه: ${what}\n\nأي حد يوافق الأول بيتسجل.`;
  for (const x of deciders(bid, u.id)) await bot.send(x.tg_id, txt, { reply_markup: { inline_keyboard: [[{ text: `✅ وافق (${mny(amount)})`, callback_data: `mp:ok:${id}` }, { text: '❌ لأ', callback_data: `mp:no:${id}` }], [{ text: '✏️ غيّر المبلغ من الداشبورد', callback_data: `mp:ed:${id}` }]] } }).catch(() => null);
  return { ok: true, id, msg: '✓ الطلب اتبعت لمشرف الدفعة وأدمن الأكاديمية' };
}
// the owner and the academy's admin see every request; a supervisor his batches' requests + his own; a coordinator his own
function list(u, status) {
  ensure(); if (!canAsk(u)) throw err('مش مسموح', 403); const w = [], a = [];
  if (status && ['wait', 'ok', 'no', 'cancelled'].includes(status)) { w.push('status=?'); a.push(status); }
  if (!isOwner(u) && u.role !== 'admin') {
    const mine = u.role === 'supervisor' ? all('SELECT id FROM batches WHERE supervisor_id=?', u.id).map(r => r.id) : [];
    w.push(`(by=?${mine.length ? ` OR batch_id IN (${mine.map(Number).join(',')})` : ''})`); a.push(u.id);
  }
  return all(`SELECT * FROM man_pay ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY (status='wait') DESC, id DESC LIMIT 300`, ...a).map(x => row(x, u));
}
const waiting = u => { ensure(); if (!u) return one("SELECT COUNT(*) n FROM man_pay WHERE status='wait'").n; return all("SELECT batch_id FROM man_pay WHERE status='wait'").filter(x => canDecide(u, x.batch_id)).length; };
async function decide(u, id, action, body = {}) {
  ensure();
  const x = one('SELECT * FROM man_pay WHERE id=?', Number(id)); if (!x) throw err('مش موجود', 404);
  if (!canDecide(u, x.batch_id)) throw err('لمشرف الدفعة وأدمن الأكاديمية', 403);
  if (x.status !== 'wait') { const dd = x.decided_by ? one('SELECT name FROM users WHERE id=?', x.decided_by) : null; return { msg: `اتاخد فيه قرار قبل كده${dd ? ` (${dd.name})` : ''}`, row: row(x, u) }; }
  const T = Date.now(), bot = require('./bot'), asker = one('SELECT tg_id FROM users WHERE id=?', x.by), d = one('SELECT name, tg_id FROM users WHERE id=?', x.doctor_id);
  if (action === 'ok') {
    const fin = body.amount != null && body.amount !== '' ? Math.round(Number(body.amount) * 100) / 100 : x.amount; if (!(fin > 0 && fin <= 100000)) throw err('اكتب المبلغ رقم أكبر من صفر');
    // the first one wins: another decider may have answered a second ago
    if (!Number(run("UPDATE man_pay SET status='busy' WHERE id=? AND status='wait'", x.id).changes)) return { msg: 'اتاخد فيه قرار قبل كده', row: row(one('SELECT * FROM man_pay WHERE id=?', x.id), u) };
    let note; try { note = approve(u, x, fin, T); } catch (e) { run("UPDATE man_pay SET status='wait' WHERE id=? AND status='busy'", x.id); throw e; }
    if (asker && asker.tg_id && Number(x.by) !== Number(u.id)) bot.send(asker.tg_id, `✅ طلب المبلغ اليدوي #${x.id} لـ ${d ? d.name : 'الدكتور'} اتوافق عليه (${u.name}): ${mny(fin)} جنيه${fin !== x.amount ? ` (كان ${mny(x.amount)})` : ''}.`).catch(() => null);
    if (d && d.tg_id) bot.send(d.tg_id, `💵 اتضاف لحسابك ${mny(fin)} جنيه (${note}).`).catch(() => null);
    return { msg: `✓ اتضاف ${mny(fin)} جنيه لحساب ${d ? d.name : 'الدكتور'}`, row: row(one('SELECT * FROM man_pay WHERE id=?', x.id), u) };
  }
  if (action === 'no') {
    const why = String(body.reason || '').trim().slice(0, 300); if (why.length < 2) throw err('اكتب السبب');
    if (!Number(run("UPDATE man_pay SET status='no', reason=?, decided_by=?, decided_at=? WHERE id=? AND status='wait'", why, u.id, T, x.id).changes)) return { msg: 'اتاخد فيه قرار قبل كده', row: row(one('SELECT * FROM man_pay WHERE id=?', x.id), u) };
    D.audit && D.audit(u.id, 'manpay_no', { id: x.id });
    if (asker && asker.tg_id && Number(x.by) !== Number(u.id)) bot.send(asker.tg_id, `❌ طلب المبلغ اليدوي #${x.id} لـ ${d ? d.name : 'الدكتور'} (${mny(x.amount)} جنيه) ما اتوافقش عليه (${u.name}).\nالسبب: ${why}`).catch(() => null);
    return { msg: '✓ اترفض', row: row(one('SELECT * FROM man_pay WHERE id=?', x.id), u) };
  }
  throw err('قرار غلط');
}
// the one who asked takes it back while it waits
function cancel(u, id) { ensure(); const x = one('SELECT * FROM man_pay WHERE id=?', Number(id)); if (!x) throw err('مش موجود', 404); if (x.by !== u.id && !isOwner(u)) throw err('مش مسموح', 403);
  if (x.status !== 'wait') throw err('اتاخد فيه قرار خلاص'); run("UPDATE man_pay SET status='cancelled', decided_at=? WHERE id=?", Date.now(), x.id); return { ok: true }; }
module.exports = { ensure, create, list, waiting, decide, cancel, canDecide, deciders };
