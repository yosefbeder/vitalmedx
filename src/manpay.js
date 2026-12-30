'use strict';
// v2.51 «➕ مبلغ يدوي»: a doctor explained something by hand, outside the platform → the supervisor (or the academy's admin) asks for an
// amount for him: how much (a must) and what he explained (a must), in one of his own batches. Only the owner decides: as it is, with
// another amount, or no (with why). Approved → it goes to the doctor's account as «مستحقات إضافية» (in his next settlement).
// The doctor sees «شغل يدوي» and the subject only — never the supervisor's words (they may name a batch or a university).
const D = require('./db'), { one, all, run } = D, L = require('./logic');
const err = (m, s = 400) => Object.assign(new Error(m), { status: s });
const ensure = () => D.cur().exec(`CREATE TABLE IF NOT EXISTS man_pay(id INTEGER PRIMARY KEY, doctor_id INTEGER NOT NULL, batch_id INTEGER, subject_id INTEGER, amount REAL NOT NULL,
  what TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'wait', by INTEGER NOT NULL, at INTEGER NOT NULL, final REAL, reason TEXT, decided_by INTEGER, decided_at INTEGER, extra_id INTEGER);
  CREATE INDEX IF NOT EXISTS man_pay_s ON man_pay(status);`);
const isOwner = u => !!(u && u.owner_id);
const canAsk = u => !!u && (u.role === 'supervisor' || u.role === 'admin');
const mny = n => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US');
const subjName = id => (id ? (one('SELECT name FROM subjects WHERE id=?', id) || {}).name || '' : '');
const ownersTg = () => all('SELECT DISTINCT tg_id FROM users WHERE owner_id IS NOT NULL AND active=1 AND tg_id IS NOT NULL').map(r => r.tg_id);
function row(x) {
  const d = one('SELECT name FROM users WHERE id=?', x.doctor_id), b = x.batch_id ? one('SELECT code FROM batches WHERE id=?', x.batch_id) : null, by = one('SELECT name FROM users WHERE id=?', x.by), dd = x.decided_by ? one('SELECT name FROM users WHERE id=?', x.decided_by) : null;
  return { ...x, doctor: d ? d.name : '—', batch: b ? b.code : null, subject: subjName(x.subject_id) || null, by_name: by ? by.name : '—', decided_name: dd ? dd.name : null };
}
async function create(u, body = {}) {
  ensure(); if (!canAsk(u)) throw err('للمشرف وأدمن الأكاديمية', 403);
  const doctor = one("SELECT u.id, u.name FROM users u WHERE u.id=? AND u.role='doctor' AND u.active=1", Number(body.doctor_id)); if (!doctor) throw err('اختار الدكتور');
  const amount = Math.round(Number(body.amount) * 100) / 100; if (!(amount > 0 && amount <= 100000)) throw err('اكتب المبلغ (رقم أكبر من صفر)');
  const what = String(body.what || '').trim().slice(0, 500); if (what.length < 3) throw err('اكتب الدكتور شرح إيه');
  const bid = Number(body.batch_id) || null, ids = L.batchIds(u); if (!bid) throw err('اختار الدفعة'); if (ids && !ids.includes(bid)) throw err('الدفعة دي مش من دفعاتك', 403);
  if (!one('SELECT 1 x FROM batches WHERE id=?', bid)) throw err('الدفعة مش موجودة');
  const sid = Number(body.subject_id) || null; if (sid && !one('SELECT 1 x FROM subjects WHERE id=?', sid)) throw err('المادة مش موجودة');
  const T = Date.now(), id = Number(run('INSERT INTO man_pay(doctor_id,batch_id,subject_id,amount,what,by,at) VALUES(?,?,?,?,?,?,?)', doctor.id, bid, sid, amount, what, u.id, T).lastInsertRowid);
  D.audit && D.audit(u.id, 'manpay_ask', { id, doctor: doctor.id, amount });
  const b = one('SELECT code FROM batches WHERE id=?', bid), sub = subjName(sid), bot = require('./bot');
  const txt = `💵 طلب مبلغ يدوي #${id}\nمن: ${u.name}\nالدكتور: ${doctor.name}\nالدفعة: ${b ? b.code : '—'}${sub ? `\nالمادة: ${sub}` : ''}\nالمبلغ: ${mny(amount)} جنيه\nشرح إيه: ${what}`;
  for (const tg of ownersTg()) await bot.send(tg, txt, { reply_markup: { inline_keyboard: [[{ text: `✅ وافق (${mny(amount)})`, callback_data: `mp:ok:${id}` }, { text: '❌ لأ', callback_data: `mp:no:${id}` }], [{ text: '✏️ غيّر المبلغ من الداشبورد', callback_data: `mp:ed:${id}` }]] } }).catch(() => null);
  return { ok: true, id };
}
// the owner sees every request; the one who asks sees his own (and the academy's admin, the requests of his academy)
function list(u, status) {
  ensure(); if (!canAsk(u)) throw err('مش مسموح', 403); const w = [], a = [];
  if (status && ['wait', 'ok', 'no', 'cancelled'].includes(status)) { w.push('status=?'); a.push(status); }
  if (!isOwner(u) && u.role !== 'admin') { w.push('by=?'); a.push(u.id); }
  return all(`SELECT * FROM man_pay ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY (status='wait') DESC, id DESC LIMIT 300`, ...a).map(row);
}
const waiting = () => { ensure(); return one("SELECT COUNT(*) n FROM man_pay WHERE status='wait'").n; };
async function decide(u, id, action, body = {}) {
  ensure(); if (!isOwner(u)) throw err('لمالك المنصة بس', 403);
  const x = one('SELECT * FROM man_pay WHERE id=?', Number(id)); if (!x) throw err('مش موجود', 404); if (x.status !== 'wait') return { msg: 'اتاخد فيه قرار قبل كده', row: row(x) };
  const T = Date.now(), bot = require('./bot'), asker = one('SELECT tg_id FROM users WHERE id=?', x.by), d = one('SELECT name, tg_id FROM users WHERE id=?', x.doctor_id);
  if (action === 'ok') {
    const fin = body.amount != null && body.amount !== '' ? Math.round(Number(body.amount) * 100) / 100 : x.amount; if (!(fin > 0 && fin <= 100000)) throw err('اكتب المبلغ رقم أكبر من صفر');
    const sub = subjName(x.subject_id), note = `شغل يدوي${sub ? `: ${sub}` : ''}`;
    const eid = Number(run('INSERT INTO extra_pay(user_id,amount,note,by,created_at) VALUES(?,?,?,?,?)', x.doctor_id, fin, note, u.id, T).lastInsertRowid);
    run("UPDATE man_pay SET status='ok', final=?, decided_by=?, decided_at=?, extra_id=? WHERE id=?", fin, u.id, T, eid, x.id);
    D.audit && D.audit(u.id, 'manpay_ok', { id: x.id, amount: fin, was: x.amount });
    if (asker && asker.tg_id) bot.send(asker.tg_id, `✅ طلب المبلغ اليدوي #${x.id} لـ ${d ? d.name : 'الدكتور'} اتوافق عليه: ${mny(fin)} جنيه${fin !== x.amount ? ` (كان ${mny(x.amount)})` : ''}.`).catch(() => null);
    if (d && d.tg_id) bot.send(d.tg_id, `💵 اتضاف لحسابك ${mny(fin)} جنيه (${note}).`).catch(() => null);
    return { msg: `✓ اتضاف ${mny(fin)} جنيه لحساب ${d ? d.name : 'الدكتور'}`, row: row(one('SELECT * FROM man_pay WHERE id=?', x.id)) };
  }
  if (action === 'no') {
    const why = String(body.reason || '').trim().slice(0, 300); if (why.length < 2) throw err('اكتب السبب');
    run("UPDATE man_pay SET status='no', reason=?, decided_by=?, decided_at=? WHERE id=?", why, u.id, T, x.id); D.audit && D.audit(u.id, 'manpay_no', { id: x.id });
    if (asker && asker.tg_id) bot.send(asker.tg_id, `❌ طلب المبلغ اليدوي #${x.id} لـ ${d ? d.name : 'الدكتور'} (${mny(x.amount)} جنيه) ما اتوافقش عليه.\nالسبب: ${why}`).catch(() => null);
    return { msg: '✓ اترفض', row: row(one('SELECT * FROM man_pay WHERE id=?', x.id)) };
  }
  throw err('قرار غلط');
}
// the one who asked takes it back while it waits
function cancel(u, id) { ensure(); const x = one('SELECT * FROM man_pay WHERE id=?', Number(id)); if (!x) throw err('مش موجود', 404); if (x.by !== u.id && !isOwner(u)) throw err('مش مسموح', 403);
  if (x.status !== 'wait') throw err('اتاخد فيه قرار خلاص'); run("UPDATE man_pay SET status='cancelled', decided_at=? WHERE id=?", Date.now(), x.id); return { ok: true }; }
module.exports = { ensure, create, list, waiting, decide, cancel };
