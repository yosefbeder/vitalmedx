'use strict';
// v2.42 lecture extras:
//  • the doctor's own status (لسه ما بدأش / بيحضّر / بيسجّل / اتسلمت) so nobody has to ask «وصلت لفين؟»
//  • a file explained on 1–5 videos (same price): the lecture stays open until the last part
//  • the reason of a price: any price different from the doctor's price needs one, both sides see it
//  • a doctor asks to change a price (with his reason) → the supervisor approves his reason or writes another
//  • a video delivered too fast after the lecture was sent, or the same video as another lecture → the supervisor is told
const D = require('./db');
const L = require('./logic');
const { one, all, run, setting, audit } = D;
const bot = () => require('./bot');
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const PREP = { none: '⏳ لسه ما بدأش', prep: '📖 بيحضّر', rec: '🎥 بيسجّل', done: '✅ اتسلمت' };
const prepOf = l => (l.video_at ? 'done' : PREP[l.prep_state] ? l.prep_state : 'none');
const prepLabel = l => { const k = prepOf(l), n = partsDone(l); return PREP[k] + (l.parts > 1 ? ` · جزء ${n}/${l.parts}` : ''); };
const partsDone = l => (l.parts > 1 ? (one('SELECT COUNT(*) n FROM lecture_parts WHERE lecture_id=?', l.id) || {}).n || 0 : l.video_at ? 1 : 0);
const staffOf = bid => { const b = one('SELECT coordinator_id, supervisor_id, code FROM batches WHERE id=?', bid) || {}; return { b, ids: [b.coordinator_id, b.supervisor_id].filter(Boolean) }; };
async function tellStaff(bid, text, markup, onlySup) {
  const { b, ids } = staffOf(bid), want = onlySup ? [b.supervisor_id].filter(Boolean) : ids; let sent = 0;
  for (const id of [...new Set(want)]) { const u = one('SELECT tg_id FROM users WHERE id=? AND active=1', id); if (u && u.tg_id) { await bot().send(u.tg_id, text, markup ? { reply_markup: markup } : {}).catch(() => null); sent++; } }
  if (!sent && onlySup) for (const a of all("SELECT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL")) await bot().send(a.tg_id, text, markup ? { reply_markup: markup } : {}).catch(() => null);
}

/* ---------- the doctor's status ---------- */
async function setPrep(user, lid, state) {
  const l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l || (user.role === 'doctor' && l.doctor_id !== user.id)) throw err('مش موجودة', 404);
  if (!['prep', 'rec', 'none'].includes(state)) throw err('حالة غلط'); if (l.video_at) throw err('المحاضرة دي اتسلمت خلاص');
  run('UPDATE lectures SET prep_state=?, prep_at=? WHERE id=?', state, Date.now(), l.id); audit(user.id, 'lecture_prep', { id: l.id, state });
  const dn = (one('SELECT name FROM users WHERE id=?', l.doctor_id) || {}).name || '';
  if (state !== 'none') { const { ids } = staffOf(l.batch_id); for (const id of ids) { const u = one('SELECT tg_id FROM users WHERE id=? AND active=1', id); if (u && u.tg_id) await bot().send(u.tg_id, `${PREP[state]}: ${dn} في المحاضرة #${l.id} «${l.name}»`).catch(() => null); } }
  return { ok: true, label: prepLabel(one('SELECT * FROM lectures WHERE id=?', l.id)) };
}
const prepKb = l => (l.video_at ? [] : [[{ text: l.prep_state === 'prep' ? '📖 بحضّر ✓' : '📖 بدأت التحضير', callback_data: `ps:${l.id}:prep` }, { text: l.prep_state === 'rec' ? '🎥 بسجّل ✓' : '🎥 بدأت التسجيل', callback_data: `ps:${l.id}:rec` }]]);

/* ---------- parts ---------- */
function setParts(u, lid, n) {
  const l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l) throw err('مش موجودة', 404); n = Math.max(1, Math.min(5, Number(n) || 1));
  if (l.video_at && n > 1) throw err('الفيديو اتسلم خلاص'); const have = (one('SELECT COUNT(*) n FROM lecture_parts WHERE lecture_id=?', l.id) || {}).n || 0; if (n < have) throw err(`اتسلم ${have} جزء بالفعل`);
  // v2.46.24 the doctor explained it in fewer parts than he said: the parts already sent ARE the lecture → it's delivered now (on the time the last part came)
  if (!l.video_at && have > 0 && n === have) { const last = one('SELECT * FROM lecture_parts WHERE lecture_id=? ORDER BY n DESC LIMIT 1', l.id);
    run('UPDATE lectures SET parts=?, video_file=?, video_uid=COALESCE(?, video_uid), video_at=? WHERE id=? AND video_at IS NULL', n, last.file_id, last.uid || null, last.at || Date.now(), l.id);
    audit(u.id, 'lecture_parts', { id: l.id, parts: n, finished: true }); const aid = D.aid();
    setImmediate(() => D.withAcademy(aid, async () => { await require('./autocoord').onDelivered(l.id, 'video').catch(e => console.error('parts deliver', e.message)); await require('./autocoord').videoArrived(l.id).catch(() => null); }).catch(e => console.error('parts done', e.message)));
    return { ok: true, parts: n, finished: true }; }
  run('UPDATE lectures SET parts=? WHERE id=?', n, l.id); audit(u.id, 'lecture_parts', { id: l.id, parts: n }); return { ok: true, parts: n };
}
// a video arrives for a lecture with parts: kept as a part; the lecture is delivered only with the last one. → { last, n, of }
function addPart(l, fileId, uid, at) {
  const n = ((one('SELECT MAX(n) m FROM lecture_parts WHERE lecture_id=?', l.id) || {}).m || 0) + 1;
  run('INSERT INTO lecture_parts(lecture_id,n,file_id,uid,at) VALUES(?,?,?,?,?)', l.id, n, fileId, uid || null, at);
  return { n, of: l.parts, last: n >= l.parts };
}
const parts = lid => all('SELECT n, file_id, uid, at FROM lecture_parts WHERE lecture_id=? ORDER BY n', lid);

/* ---------- too fast / the same video again ---------- */
const quickMin = () => { const v = Number(setting('quick_min')); return v >= 5 && v <= 1440 ? v : 60; };
async function afterVideo(l, uid, at, part) {
  const alerts = [];
  try { const LD = require('./leaders'); const fl = all("SELECT id FROM lfiles WHERE dup_lecture=? OR (dup_of IN (SELECT id FROM lfiles WHERE lecture_id=?))", l.id, l.id); const day = new Date((at || Date.now()) + 3 * 3600e3).toISOString().slice(0, 10);
    for (const x of fl) await LD.tellSender(x.id, { key: 'done', st: `✅ اتشرحت واترفعت (${day})`, code: `محاضرة #${l.id}`, title: l.name }, '✅'); } catch (e) { console.error('dup follow', e.message); }
  if (uid) { const o = one('SELECT id, name FROM lectures WHERE video_uid=? AND id<>?', uid, l.id) || (() => { const p = one('SELECT lecture_id id FROM lecture_parts WHERE uid=? AND lecture_id<>?', uid, l.id); return p ? one('SELECT id, name FROM lectures WHERE id=?', p.id) : null; })();
    if (o) alerts.push(`🔁 نفس فيديو المحاضرة #${o.id} «${o.name}» بالظبط`); }
  // the first video of a lecture only (the next parts of the same file are expected to come quickly)
  const mins = Math.round((at - l.sent_at) / 60e3); if ((!part || part.n === 1) && mins < quickMin()) alerts.push(`⚡ اتسلم بعد ${mins < 1 ? 'أقل من دقيقة' : mins + ' دقيقة'} بس من ما اتبعت`);
  if (!alerts.length) return;
  run('UPDATE lectures SET quick_alert=1 WHERE id=?', l.id);
  const dn = (one('SELECT name FROM users WHERE id=?', l.doctor_id) || {}).name || '', b = (one('SELECT code FROM batches WHERE id=?', l.batch_id) || {}).code || '';
  await tellStaff(l.batch_id, `⚠️ راجع الفيديو قبل ما المحاضرة تتحسب\n#${l.id} «${l.name}» · ${b} · ${dn}\n${alerts.join('\n')}\nاتأكد إنه فيديو جديد للمحاضرة دي، مش متسجل قبل كده.`, null);
}

/* ---------- the reason of a price ---------- */
function basePrice(l) { if (l.kind === 'repeat') return null; const d = one('SELECT * FROM doctors WHERE user_id=?', l.doctor_id) || {}; const v = d[`price_${l.type}`]; return v == null ? null : Number(v); }
const needsReason = (l, price) => { const b = basePrice(l); return b != null && Number(price) !== b; };
async function setPrice(u, l, price, reason, opts = {}) {
  if (l.settlement_id) throw err('المحاضرة دي اتحاسبت خلاص'); const np = Number(price); if (!(np >= 0)) throw err('السعر غلط');
  const why = String(reason || '').trim().slice(0, 300); if (needsReason(l, np) && !why) throw err(`اكتب سبب السعر (سعر الدكتور ${basePrice(l)})`);
  if (l.price != null && Number(l.price) === np) { if (why && needsReason(l, np)) run('UPDATE lectures SET price_reason=? WHERE id=?', why, l.id); return { ok: true, price: np, same: true }; } // v2.46.11 the same price → nothing changes, no log, no message
  run('INSERT INTO price_log(lecture_id,old,new,by,at,reason) VALUES(?,?,?,?,?,?)', l.id, l.price, np, u.id, Date.now(), why || null);
  run('UPDATE lectures SET price=?, price_reason=? WHERE id=?', np, needsReason(l, np) ? why : null, l.id);
  if (!opts.silent) await bot().notifyPriceChange({ ...l, price: np, price_reason: why }, l.price).catch(() => null);
  return { ok: true, price: np };
}
// lectures whose price differs from the doctor's price with no reason written (shown as a warning; they never block anything already sent)
function priceIssues(bids) {
  const w = bids ? `AND l.batch_id IN (${bids.map(Number).join(',') || 0})` : '';
  return all(`SELECT l.id, l.name, l.price, l.type, l.kind, l.batch_id, l.doctor_id, u.name doctor, b.code FROM lectures l JOIN users u ON u.id=l.doctor_id JOIN batches b ON b.id=l.batch_id WHERE l.settlement_id IS NULL AND (l.price_reason IS NULL OR l.price_reason='') ${w} ORDER BY l.id DESC LIMIT 400`)
    .filter(l => needsReason(l, l.price)).map(l => ({ ...l, base: basePrice(l) }));
}

/* ---------- a doctor asks to change a price ---------- */
async function requestPrice(doc, lid, price, reason) {
  const l = one('SELECT * FROM lectures WHERE id=? AND doctor_id=?', lid, doc.id); if (!l) throw err('المحاضرة دي مش بتاعتك', 404); if (l.settlement_id) throw err('المحاضرة دي اتحاسبت خلاص');
  const np = Number(price), why = String(reason || '').trim().slice(0, 300); if (!(np >= 0)) throw err('اكتب السعر رقم'); if (why.length < 3) throw err('اكتب السبب');
  run("UPDATE price_req SET status='replaced' WHERE lecture_id=? AND status='pending'", l.id);
  const id = Number(run('INSERT INTO price_req(lecture_id,doctor_id,price,reason,at) VALUES(?,?,?,?,?)', l.id, doc.id, np, why, Date.now()).lastInsertRowid);
  const b = (one('SELECT code FROM batches WHERE id=?', l.batch_id) || {}).code || '';
  await tellStaff(l.batch_id, `💰 طلب تعديل سعر من ${doc.name}\n#${l.id} «${l.name}» · ${b}\nالسعر الحالي: ${l.price} ← المطلوب: ${np}\nالسبب: ${why}`, { inline_keyboard: [[{ text: '✅ اعتماد سبب الدكتور', callback_data: `prq:${id}:ok` }], [{ text: '✖️ رفض', callback_data: `prq:${id}:no` }], [{ text: '✏️ تعديل من الداشبورد', url: (process.env.PUBLIC_URL || 'https://example.com').replace(/\/$/, '') + `/#lec/${l.id}` }]] }, true);
  return { ok: true, id };
}
async function decidePrice(u, id, action, price, reason) {
  const r = one('SELECT * FROM price_req WHERE id=?', id); if (!r || r.status !== 'pending') throw err('الطلب ده اتقفل');
  const l = one('SELECT * FROM lectures WHERE id=?', r.lecture_id); if (!l) throw err('المحاضرة اتمسحت');
  const ok = u.role === 'admin' || (u.role === 'supervisor' && (L.batchIds(u) || []).includes(l.batch_id)); if (!ok) throw err('للمشرف بس', 403);
  const du = one('SELECT tg_id FROM users WHERE id=?', r.doctor_id);
  if (action === 'no') { run("UPDATE price_req SET status='rejected', decided_by=?, decided_at=? WHERE id=?", u.id, Date.now(), id); if (du && du.tg_id) await bot().send(du.tg_id, `💰 طلب تعديل سعر المحاضرة #${l.id} «${l.name}» اترفض، والسعر فضل ${l.price}.${reason ? `\nالسبب: ${reason}` : ''}`).catch(() => null); return { ok: true, msg: 'اترفض' }; }
  const fp = action === 'edit' ? Number(price) : r.price, fr = action === 'edit' ? String(reason || '').trim() : `طلب الدكتور: ${r.reason}`;
  await setPrice(u, l, fp, fr, { silent: true });
  run("UPDATE price_req SET status='approved', decided_by=?, decided_at=?, final_price=?, final_reason=? WHERE id=?", u.id, Date.now(), fp, fr, id);
  if (du && du.tg_id) await bot().send(du.tg_id, `💰 سعر المحاضرة #${l.id} «${l.name}» اتعدل: ${l.price} ← ${fp}\nالسبب: ${fr}`).catch(() => null);
  return { ok: true, msg: `اتعدل لـ ${fp}` };
}
const requests = lid => all('SELECT pr.*, u.name doctor FROM price_req pr JOIN users u ON u.id=pr.doctor_id WHERE pr.lecture_id=? ORDER BY pr.id DESC LIMIT 10', lid);
const pendingRequests = bids => all(`SELECT pr.*, l.name, l.price cur, l.batch_id, u.name doctor FROM price_req pr JOIN lectures l ON l.id=pr.lecture_id JOIN users u ON u.id=pr.doctor_id WHERE pr.status='pending' ${bids ? `AND l.batch_id IN (${bids.map(Number).join(',') || 0})` : ''} ORDER BY pr.id DESC`);

module.exports = { PREP, prepOf, prepLabel, prepKb, setPrep, setParts, addPart, parts, partsDone, afterVideo, quickMin, basePrice, needsReason, setPrice, priceIssues, requestPrice, decidePrice, requests, pendingRequests };
