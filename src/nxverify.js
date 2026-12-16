'use strict';
// v2.46.7 «✅ اتأكدت منها على نيرديو»: every lecture the platform uploads to Nerdio is checked by a person (the batch's follower within an hour of work time,
// then the supervisor within the next half hour). A problem («ما لقيتهاش خالص» / «لقيتها في مكان تاني») is written down, so the uploads get better.
const D = require('./db'), L = require('./logic');
const { one, all, run } = D;
const bot = () => require('./bot');
const ensured = new Set();
function ensure() {
  const aid = D.aid(); if (ensured.has(aid)) return; ensured.add(aid);
  try { require('./nerdio').ensure(); } catch { /* */ }
  for (const c of ['chk_at INTEGER', 'chk_by INTEGER', 'chk_kind TEXT', 'chk_note TEXT', 'chk_told INTEGER', 'chk_esc INTEGER']) { try { D.cur().exec('ALTER TABLE nerdio_jobs ADD COLUMN ' + c); } catch { /* there */ } }
}
// only uploads from the day this started (no burst of old ones)
const since = () => { let v = D.setting('nxv_from'); if (!v) { v = String(Date.now()); try { run("INSERT INTO settings(key,value) VALUES('nxv_from',?) ON CONFLICT(key) DO NOTHING", v); } catch { /* */ } v = D.setting('nxv_from') || v; } return Number(v) || 0; };
const FOL_MIN = 60, SUP_MIN = 30; // work minutes (the follower's hours: 10 am → midnight by default)
const PART = { theory: 'نظري', practical: 'عملي' }, KIND = { main: 'أساسي', review: 'مراجعة' };
function whereOf(j) { let p = {}; try { p = JSON.parse(j.payload || '{}'); } catch { /* */ } if (!p.module) { try { const l = one('SELECT * FROM lectures WHERE id=?', j.lecture_id); if (l) p = require('./nerdio').payload ? require('./nerdio').payload(l) : {}; } catch { /* */ } }
  if (j.place) return { title: p.title || '', where: `${j.place} (تحت آخر محاضرة)` }; // v2.46.17 where it really went (#239: the course has no review part, it went to the theory part)
  return { title: p.title || '', where: [p.module && `كورس ${p.module}`, p.kind === 'review' ? 'قسم المراجعة' : p.part === 'practical' ? 'القسم العملي' : 'القسم النظري'].filter(Boolean).join(' ← ') + ' (تحت آخر محاضرة)' }; }
const batchOf = lid => (one('SELECT b.* FROM lectures l JOIN batches b ON b.id=l.batch_id WHERE l.id=?', lid) || {});
function row(j) { const l = one('SELECT id, name, batch_id FROM lectures WHERE id=?', j.lecture_id) || {}, b = batchOf(j.lecture_id), w = whereOf(j), by = j.chk_by ? (one('SELECT name FROM users WHERE id=?', j.chk_by) || {}).name : null;
  const due = j.sent_at ? dueAt(j.sent_at, 'coordinator', FOL_MIN) : null;
  return { id: j.id, lecture_id: j.lecture_id, name: l.name, batch_id: l.batch_id, batch: b.code, title: w.title, where: w.where, sent_at: j.sent_at, chk_at: j.chk_at, chk_kind: j.chk_kind, chk_note: j.chk_note, chk_by: by, late: !j.chk_at && due != null && Date.now() > due, due_at: due, esc: !!j.chk_esc }; }
// the moment a number of WORK minutes has passed since t (the role's hours)
function dueAt(t, role, mins) { let lo = t, hi = t + 3 * 864e5; for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (L.bizMs(role, t, mid) >= mins * 6e4) hi = mid; else lo = mid; } return Math.round(hi); }
const kb = id => ({ inline_keyboard: [[{ text: '✅ اتأكدت منها على نيرديو', callback_data: `nv:ok:${id}` }], [{ text: '⚠️ فيه مشكلة', callback_data: `nv:pb:${id}` }]] });
const text = (j, head) => { const r = row(j); return `${head}\n«${r.title || r.name}» · دفعة ${r.batch || ''}\n📍 المفروض تكون في: ${r.where || '—'}\n\nبص عليها على نيرديو وأكّد.`; };
// a new upload: the follower is told (once)
async function tellNew() {
  ensure(); for (const j of all("SELECT * FROM nerdio_jobs WHERE status='sent' AND chk_at IS NULL AND chk_told IS NULL AND sent_at>=? ORDER BY sent_at LIMIT 10", since())) {
    run('UPDATE nerdio_jobs SET chk_told=? WHERE id=?', Date.now(), j.id); const b = batchOf(j.lecture_id), co = b.coordinator_id ? one('SELECT tg_id FROM users WHERE id=? AND active=1', b.coordinator_id) : null;
    if (co && co.tg_id) await bot().send(co.tg_id, text(j, '🔎 محاضرة اترفعت على نيرديو، اتأكد منها (خلال ساعة):'), { reply_markup: kb(j.id) }).catch(() => null); }
  // the follower didn't check within his hour → the supervisor (another half hour)
  for (const j of all("SELECT * FROM nerdio_jobs WHERE status='sent' AND chk_at IS NULL AND chk_esc IS NULL AND sent_at>=?", since())) {
    if (Date.now() < dueAt(j.sent_at, 'coordinator', FOL_MIN)) continue; run('UPDATE nerdio_jobs SET chk_esc=? WHERE id=?', Date.now(), j.id);
    const b = batchOf(j.lecture_id), sp = b.supervisor_id ? one('SELECT tg_id FROM users WHERE id=? AND active=1', b.supervisor_id) : null;
    if (sp && sp.tg_id) await bot().send(sp.tg_id, text(j, '⏰ متابع الدفعة ما اتأكدش من المحاضرة دي على نيرديو في الساعة بتاعته. اتأكد منها إنت (خلال نص ساعة):'), { reply_markup: kb(j.id) }).catch(() => null); }
}
function canCheck(u, j) { const b = batchOf(j.lecture_id); return u.role === 'admin' || (u.role === 'supervisor' && b.supervisor_id === u.id) || (u.role === 'coordinator' && b.coordinator_id === u.id); }
function check(u, id, kind, note) {
  ensure(); const j = one('SELECT * FROM nerdio_jobs WHERE id=?', Number(id)); if (!j || j.status !== 'sent') throw Object.assign(new Error('مش موجودة'), { status: 404 });
  if (!canCheck(u, j)) throw Object.assign(new Error('مش مسموح'), { status: 403 });
  if (j.chk_at) { const by = (one('SELECT name FROM users WHERE id=?', j.chk_by) || {}).name; throw Object.assign(new Error(`اتأكد منها قبل كده${by ? ` (${by})` : ''}`), { status: 400 }); }
  if (!['ok', 'missing', 'elsewhere'].includes(kind)) throw Object.assign(new Error('اختار'), { status: 400 });
  const nt = String(note || '').trim().slice(0, 600); if (kind !== 'ok' && nt.length < 3) throw Object.assign(new Error(kind === 'missing' ? 'اكتب دورت فين (ولو لقيتها بالبحث بتاع نيرديو اكتب لقيتها فين)' : 'اكتب لقيتها فين بالظبط'), { status: 400, need_reason: true });
  run('UPDATE nerdio_jobs SET chk_at=?, chk_by=?, chk_kind=?, chk_note=? WHERE id=?', Date.now(), u.id, kind, nt || null, j.id); D.audit && D.audit(u.id, 'nerdio_check', { job: j.id, kind });
  if (kind !== 'ok') { const b = batchOf(j.lecture_id), r = row({ ...j }), to = [b.supervisor_id, ...all("SELECT id FROM users WHERE role='admin' AND active=1").map(x => x.id)].filter((x, i, a) => x && x !== u.id && a.indexOf(x) === i);
    for (const id2 of to) { const x = one('SELECT tg_id FROM users WHERE id=? AND active=1', id2); if (x && x.tg_id) bot().send(x.tg_id, `⚠️ ${u.name}: محاضرة على نيرديو ${kind === 'missing' ? 'ما لقاهاش' : 'لقاها في مكان تاني'}\n«${r.title || r.name}» · دفعة ${r.batch || ''}\n📍 المفروض: ${r.where}\n📝 ${nt}`).catch(() => null); } }
  return { ok: true, msg: kind === 'ok' ? '✅ اتأكدت' : 'اتسجلت المشكلة ووصلت للمشرف' };
}
function list(u, { all: showAll } = {}) {
  ensure(); const ids = L.batchIds(u), inB = ids ? ` AND l.batch_id IN (${(ids.length ? ids : [0]).join(',')})` : '';
  const pend = all(`SELECT j.* FROM nerdio_jobs j JOIN lectures l ON l.id=j.lecture_id WHERE j.status='sent' AND j.chk_at IS NULL AND j.sent_at>=?${inB} ORDER BY j.sent_at`, since()).map(row);
  const done = all(`SELECT j.* FROM nerdio_jobs j JOIN lectures l ON l.id=j.lecture_id WHERE j.status='sent' AND j.chk_at IS NOT NULL AND j.chk_at>?${inB} ORDER BY j.chk_at DESC LIMIT 100`, showAll ? Date.now() - 30 * 864e5 : L.dayStart()).map(row);
  return { pending: pend, done, min: { follower: FOL_MIN, supervisor: SUP_MIN } };
}
module.exports = { since, ensure, tellNew, check, list, dueAt, FOL_MIN, SUP_MIN, row };
