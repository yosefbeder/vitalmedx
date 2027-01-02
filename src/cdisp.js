'use strict';
// v2.53 the clean copy is confirmed by two different people («two»). When they don't agree (the first said «تمام» and the second
//  finds it isn't clean), who was right is worked out from what happened to the file afterwards:
//   • the doctor's copy changed after the first OK (a missed logo fixed, a copy edited by hand uploaded) → the FIRST was wrong
//   • «⚠️ مش نضيفة» was said, then it went to the doctor unchanged → the SECOND was wrong (nothing needed fixing)
//   • anything else (put aside, deleted …) → the batch supervisor is asked «مين صح؟» (the admin when the supervisor is one of the two)
//  The one who was wrong loses from «دقة القرارات» (like a decision the supervisor turned back).
const fs = require('node:fs');
const D = require('./db'), { one, all, run } = D;
const err = (m, s = 400) => Object.assign(new Error(m), { status: s });
const bot = () => require('./bot');
const J = s => { try { return JSON.parse(s || '{}') || {}; } catch { return {}; } };
const uname = id => (id ? (one('SELECT name FROM users WHERE id=?', id) || {}).name || '' : '');
const ensure = () => D.cur().exec(`CREATE TABLE IF NOT EXISTS clean_disp(id INTEGER PRIMARY KEY, lfile_id INTEGER, job_id INTEGER, batch_id INTEGER, title TEXT,
  first_by INTEGER, second_by INTEGER, note TEXT, sig TEXT, at INTEGER NOT NULL, asked_at INTEGER, resolved_at INTEGER, wrong_by INTEGER, how TEXT, decided_by INTEGER)`);
const HOW = { changed: 'الملف اتعدّل بعد التأكيد الأول، يبقى الأول فاته حاجة', same: 'اتبعتت للدكتور زي ما هي من غير تعديل، يبقى مكانش فيها مشكلة', judge: 'المشرف حكم', none: 'اتقرر إن محدش غلطان' };

// what the doctor's copy is now (a fixed logo or an uploaded copy makes a new file)
function sig(f) { if (!f) return ''; let sz = ''; try { if (f.clean_path) sz = fs.statSync(f.clean_path).size; } catch { /* gone */ } return `${f.clean_path || ''}|${sz}`; }

// «⚠️ مش نضيفة» on the second confirmation (a note is required: the pages and what's wrong)
async function open(u, j, note) {
  ensure(); const d = J(j.data); if (j.kind !== 'clean' || j.status !== 'pending' || d.two !== 2 || !d.second) throw err('ده مش التأكيد التاني للنسخة النضيفة');
  if (Number(d.second.by) === Number(u.id)) throw err('إنت اللي أكدتها الأول');
  const n = String(note || '').trim(); if (n.length < 5) throw Object.assign(err('اكتب الصفحات اللي فيها مشكلة والمشكلة إيه'), { need_reason: true });
  const f = one('SELECT * FROM lfiles WHERE id=?', j.lfile_id) || {}, T = Date.now(), old = one('SELECT id FROM clean_disp WHERE job_id=? AND second_by=? AND resolved_at IS NULL', j.id, u.id);
  let id; if (old) { run('UPDATE clean_disp SET note=?, at=? WHERE id=?', n.slice(0, 800), T, old.id); id = old.id; }
  else id = Number(run('INSERT INTO clean_disp(lfile_id, job_id, batch_id, title, first_by, second_by, note, sig, at) VALUES(?,?,?,?,?,?,?,?,?)', j.lfile_id, j.id, j.batch_id, d.title || f.title || null, Number(d.second.by), u.id, n.slice(0, 800), d.sig0 != null ? d.sig0 : sig(f), T).lastInsertRowid);
  d.dispute = { id, by: u.id, name: u.name, note: n.slice(0, 300), at: T }; (d.report ||= []).push(`⚠️ ${u.name} قال إنها مش نضيفة: ${n.slice(0, 200)}`); run('UPDATE ac_jobs SET data=? WHERE id=?', JSON.stringify(d), j.id);
  D.audit && D.audit(u.id, 'clean_prob', { id: j.lfile_id, job: j.id, note: n.slice(0, 300) });
  const first = one('SELECT tg_id FROM users WHERE id=? AND active=1', Number(d.second.by)), code = (one('SELECT code FROM batches WHERE id=?', j.batch_id) || {}).code || '';
  if (first && first.tg_id) await bot().send(first.tg_id, `⚠️ «${d.title || ''}» (دفعة ${code}): إنت أكدت إن النسخة النضيفة تمام، و${u.name} شايف إنها مش نضيفة:\n«${n.slice(0, 500)}»\nلو الملف اتعدّل بعد كده يبقى كان فاتك حاجة، ولو اتبعت زي ما هو يبقى إنت اللي كان معاك حق.`).catch(() => null);
  return { ok: true, msg: '⚠️ اتسجلت. صلّحها من «🧽 فيه لوجو أو اختصار فاتك» أو ارفع نسخة متعدلة، وبعدين ابعتها. ولو اتضح إنها تمام ابعتها زي ما هي' };
}

// the second confirmation is closed: ok = sent to the doctor, skip = put aside («هتعامل معاها بنفسي»)
async function onClose(j, how, u) {
  ensure(); const d = J(j.data); if (d.two !== 2 || !d.second) return null;
  const f = one('SELECT * FROM lfiles WHERE id=?', j.lfile_id), changed = d.sig0 != null && !!f && sig(f) !== d.sig0, T = Date.now();
  const dp = one('SELECT * FROM clean_disp WHERE job_id=? AND resolved_at IS NULL ORDER BY id DESC', j.id), first = Number(d.second.by);
  if (changed) { if (dp) run("UPDATE clean_disp SET resolved_at=?, wrong_by=?, how='changed' WHERE id=?", T, first, dp.id);
    else run("INSERT INTO clean_disp(lfile_id, job_id, batch_id, title, first_by, second_by, note, sig, at, resolved_at, wrong_by, how) VALUES(?,?,?,?,?,?,?,?,?,?,?,'changed')", j.lfile_id, j.id, j.batch_id, d.title || (f || {}).title || null, first, u ? u.id : null, null, d.sig0, T, T, first);
    return 'changed'; }
  if (!dp) return null;
  if (how === 'ok') { run("UPDATE clean_disp SET resolved_at=?, wrong_by=?, how='same' WHERE id=?", T, dp.second_by, dp.id); return 'same'; }
  await askWho(dp); return 'ask';
}

// not clear from the file: the batch supervisor judges (the admin when the supervisor is one of the two)
function judges(dp) {
  const b = one('SELECT supervisor_id FROM batches WHERE id=?', dp.batch_id) || {}, party = new Set([Number(dp.first_by), Number(dp.second_by)]);
  const sup = b.supervisor_id && !party.has(Number(b.supervisor_id)) ? one('SELECT id, tg_id FROM users WHERE id=? AND active=1', b.supervisor_id) : null;
  if (sup) return [sup]; const ads = all("SELECT id, tg_id FROM users WHERE role='admin' AND active=1"); return ads.filter(x => !party.has(Number(x.id))).length ? ads.filter(x => !party.has(Number(x.id))) : ads;
}
async function askWho(dp) {
  if (dp.asked_at || dp.resolved_at) return; run('UPDATE clean_disp SET asked_at=? WHERE id=?', Date.now(), dp.id);
  const code = (one('SELECT code FROM batches WHERE id=?', dp.batch_id) || {}).code || '', a = uname(dp.first_by), b = uname(dp.second_by);
  const t = `⚖️ مين صح؟ «${dp.title || ''}» (دفعة ${code})\n✅ ${a} أكد إن النسخة النضيفة تمام\n⚠️ ${b} قال إنها مش نضيفة: «${String(dp.note || '').slice(0, 400)}»\nوالملف ماتبعتش للدكتور ولا اتعدّل، فمش واضح مين اللي معاه حق.`;
  const kb = { inline_keyboard: [[{ text: `${a} كان صح`, callback_data: `ac:dw:${dp.id}:1` }], [{ text: `${b} كان صح`, callback_data: `ac:dw:${dp.id}:2` }], [{ text: 'محدش غلطان', callback_data: `ac:dw:${dp.id}:0` }]] };
  for (const x of judges(dp)) if (x.tg_id) await bot().send(x.tg_id, t, { reply_markup: kb }).catch(() => null);
}
function canJudge(u, dp) { if (!u) return false; if (u.role === 'admin') return true; if ([Number(dp.first_by), Number(dp.second_by)].includes(Number(u.id))) return false;
  return u.role === 'supervisor' && (one('SELECT supervisor_id FROM batches WHERE id=?', dp.batch_id) || {}).supervisor_id === u.id; }
function judge(u, id, who) {
  ensure(); const dp = one('SELECT * FROM clean_disp WHERE id=?', Number(id)); if (!dp) throw err('مش موجود', 404); if (dp.resolved_at) throw err('اتحكم فيها قبل كده');
  if (!canJudge(u, dp)) throw err('مش مسموح', 403); const w = Number(who), wrong = w === 1 ? dp.second_by : w === 2 ? dp.first_by : null;
  if (![0, 1, 2].includes(w)) throw err('اختار مين صح');
  run('UPDATE clean_disp SET resolved_at=?, wrong_by=?, how=?, decided_by=? WHERE id=? AND resolved_at IS NULL', Date.now(), wrong, w ? 'judge' : 'none', u.id, dp.id);
  D.audit && D.audit(u.id, 'clean_judge', { id: dp.lfile_id, disp: dp.id, wrong: wrong || null });
  return { ok: true, msg: w ? `اتسجل إن ${uname(w === 1 ? dp.first_by : dp.second_by)} كان صح` : 'اتسجل إن محدش غلطان' };
}
// a dispute whose card was closed another way (the file deleted, the lecture cancelled …) → asked too
async function sweep() { ensure(); for (const dp of all("SELECT c.* FROM clean_disp c LEFT JOIN ac_jobs j ON j.id=c.job_id WHERE c.resolved_at IS NULL AND c.asked_at IS NULL AND (j.id IS NULL OR j.status<>'pending')")) await askWho(dp).catch(() => null); }
const row = r => ({ ...r, first_name: uname(r.first_by), second_name: uname(r.second_by), wrong_name: uname(r.wrong_by), judge_name: uname(r.decided_by), how_label: HOW[r.how] || null });
function list(u) { ensure(); const rs = all('SELECT * FROM clean_disp WHERE resolved_at IS NULL AND asked_at IS NOT NULL ORDER BY at DESC LIMIT 100'); return rs.filter(r => canJudge(u, r)).map(row); }
const ofFile = fid => { ensure(); return all('SELECT * FROM clean_disp WHERE lfile_id=? ORDER BY at', Number(fid)).map(row); };
// what he was found wrong in (for «دقة القرارات» and the follower's report)
const wrongOf = (uid, from, to) => { ensure(); return all('SELECT * FROM clean_disp WHERE wrong_by=? AND resolved_at>=? AND resolved_at<?', Number(uid), from, to).map(row); };
const partOf = (uid, from, to) => { ensure(); return (one('SELECT COUNT(*) n FROM clean_disp WHERE (first_by=? OR second_by=?) AND at>=? AND at<?', Number(uid), Number(uid), from, to) || {}).n || 0; };
module.exports = { ensure, sig, open, onClose, askWho, judge, canJudge, sweep, list, ofFile, wrongOf, partOf, HOW };
