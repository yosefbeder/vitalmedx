'use strict';
// v2.45 «المراجعات بنظام دوري»: every doctor who explained 3 lectures in a module gets a revision lecture on those 3, then the next 3, and so on.
//  Counting starts from the day v2.45 was installed (nothing before it counts). Explained = the doctor delivered the video.
//  The revision is proposed to the batch supervisor (team bot + «القرارات») with one button «ابعت المراجعة لـ د. …»; the same doctor by default.
const D = require('./db'), L = require('./logic');
const { one, all, run, setting } = D;
const EVERY = () => Math.max(2, Math.min(10, Number(setting('rev_every') || 3)));
function since() { let s = Number(setting('rev3_since') || 0); if (!s) { s = Date.now(); run("INSERT INTO settings(key,value) VALUES('rev3_since',?) ON CONFLICT(key) DO NOTHING", String(s)); s = Number(setting('rev3_since')) || s; } return s; }
const on = () => setting('rev3_on') !== '0';
// lecture ids already in a revision (sent, or proposed and not skipped)
function covered(bid) {
  const ids = new Set();
  for (const r of all("SELECT covers FROM lectures WHERE batch_id=? AND type='revision' AND covers IS NOT NULL", bid)) { try { for (const x of JSON.parse(r.covers)) ids.add(Number(x)); } catch { /* */ } }
  try { for (const j of all("SELECT data FROM ac_jobs WHERE batch_id=? AND kind='rev' AND status IN ('pending','done')", bid)) { try { for (const x of JSON.parse(j.data || '{}').covers || []) ids.add(Number(x)); } catch { /* */ } } } catch { /* no auto coordinator table */ }
  return ids;
}
// per batch → module → doctor: the explained THEORY lectures since the start (v2.50: practical ones never count nor go into a revision), how many are waiting for a revision, and the next ones due
function plan(bid) {
  require('./modules').ensure(); const s = since(), cov = covered(bid), out = [];
  const ls = all(`SELECT l.id, l.name, l.doctor_id, l.module_id, l.subject_id, l.video_at, l.sent_at, d.name doctor, s.name subject, m.name module FROM lectures l LEFT JOIN users d ON d.id=l.doctor_id LEFT JOIN subjects s ON s.id=l.subject_id LEFT JOIN modules m ON m.id=l.module_id
    WHERE l.batch_id=? AND COALESCE(l.type,'theory')='theory' AND (l.module_id IS NOT NULL OR l.subject_id IS NOT NULL) AND l.sent_at>=? AND l.video_at IS NOT NULL AND COALESCE(m.no_rev,0)=0 ORDER BY l.video_at`, bid, s); // v2.46.24 a module with no revisions is left out
  const by = new Map(); for (const l of ls) { const k = `${l.module_id ? 'm' + l.module_id : 's' + l.subject_id}:${l.doctor_id}`; /* v2.46.1 by module, or by subject when the lecture has no module; paid (settled) lectures still count */ if (!by.has(k)) by.set(k, { gk: k.split(':')[0], module_id: l.module_id, module: l.module, doctor_id: l.doctor_id, doctor: l.doctor, subjects: new Set(), done: [], wait: [] }); const g = by.get(k); g.subjects.add(l.subject || '—'); (cov.has(l.id) ? g.done : g.wait).push(l); }
  for (const g of by.values()) out.push({ ...g, subjects: [...g.subjects], left: Math.max(0, EVERY() - g.wait.length), due: g.wait.length >= EVERY() });
  return out;
}
// the revisions already made in a batch (for the page): grouped by subject
function made(bid) {
  return all(`SELECT l.id, l.name, l.covers, l.sent_at, l.video_at, d.name doctor, s.name subject, m.name module FROM lectures l LEFT JOIN users d ON d.id=l.doctor_id LEFT JOIN subjects s ON s.id=l.subject_id LEFT JOIN modules m ON m.id=l.module_id
    WHERE l.batch_id=? AND l.type='revision' AND l.sent_at>=? ORDER BY l.sent_at DESC LIMIT 200`, bid, since()).map(r => ({ ...r, covers: (() => { try { return JSON.parse(r.covers || '[]'); } catch { return []; } })() }));
}
// every few minutes: a doctor reached 3 → one proposal (never twice for the same lectures)
async function tick() {
  if (!on()) return 0; const AC = require('./autocoord'); AC.ensure(); require('./modules').ensure(); let n = 0; const N = EVERY();
  for (const b of all("SELECT id, code FROM batches WHERE active=1 AND rev_mode='auto'")) { // v2.46.24 only the batches on «تلقائي»: on «يدوي» the follower sends them himself
    for (const g of plan(b.id).filter(x => x.due)) {
      const part = g.wait.slice(0, N), subj = [...new Set(part.map(l => l.subject).filter(Boolean))].join(' + '), name = `مراجعة ${subj || g.module || ''} (${part.length} محاضرات)`.replace(/\s+/g, ' ').trim();
      const j = AC._job('rev', b.id, { name, covers: part.map(l => l.id), module_id: g.module_id, subject_id: part[0].subject_id || null, doctor_id: g.doctor_id, every: N }, { key: `rev3:${g.module_id || g.gk}:${g.doctor_id}:${part[0].id}` });
      if (!j) continue; n++;
      await AC.tellAll(b.id, `🔁 مسؤول المراجعات · دفعة ${b.code}${g.module ? ` · ${g.module}` : ''}\n${AC.dr(g.doctor)} شرح ${part.length} محاضرات نظري${subj ? ` (${subj})` : ''}، فليه محاضرة مراجعة عليهم:\n${part.map(l => '• ' + l.name).join('\n')}`, { inline_keyboard: [[{ text: `✅ ابعت المراجعة لـ ${String(g.doctor || '').slice(0, 26)}`, callback_data: `ac:rs:${j.id}` }], [{ text: '⏭ مش دلوقتي', callback_data: `ac:rx:${j.id}` }]] }).catch(() => null);
    }
  }
  return n;
}
function view(u) { const ids = L.batchIds(u), bs = all('SELECT id, code FROM batches WHERE active=1 ORDER BY code').filter(b => !ids || ids.includes(b.id));
  return { every: EVERY(), since: since(), on: on(), modes: modes(u), mode_names: MODES, batches: bs.map(b => { const p = plan(b.id), m = made(b.id), subj = new Map();
    for (const g of p) for (const s of g.subjects) { if (!subj.has(s)) subj.set(s, { subject: s, doctors: [], revisions: [] }); subj.get(s).doctors.push({ doctor: g.doctor, doctor_id: g.doctor_id, gk: g.gk, module: g.module, explained: g.done.length + g.wait.length, waiting: g.wait.length, left: g.left, due: g.due, next: g.due ? g.wait.slice(0, EVERY()).map(l => l.name) : [] }); }
    for (const r of m) { const s = r.subject || '—'; if (!subj.has(s)) subj.set(s, { subject: s, doctors: [], revisions: [] }); subj.get(s).revisions.push({ id: r.id, name: r.name, doctor: r.doctor, module: r.module, sent_at: r.sent_at, done: !!r.video_at, covers: r.covers.length, covers_names: r.covers.length ? all(`SELECT name FROM lectures WHERE id IN (${r.covers.map(Number).filter(Boolean).join(',') || 0})`).map(x => x.name) : [] }); }
    return { id: b.id, code: b.code, subjects: [...subj.values()] }; }).filter(b => b.subjects.length) }; }
// v2.46.15 «✅ ابعت المراجعة» from the page itself (even after «⏭ مش دلوقتي» on the bot): the next 3 waiting lectures of that doctor
async function sendNow(u, bid, gk, did) {
  const ids = L.batchIds(u); if (ids && !ids.includes(bid)) throw Object.assign(new Error('مش مسموح'), { status: 403 });
  const g = plan(bid).find(x => x.gk === gk && x.doctor_id === did); if (!g || !g.due) throw Object.assign(new Error('مفيش مراجعة مستحقة للدكتور ده دلوقتي'), { status: 400 });
  const N = EVERY(), part = g.wait.slice(0, N), subj = [...new Set(part.map(l => l.subject).filter(Boolean))].join(' + '), name = `مراجعة ${subj || g.module || ''} (${part.length} محاضرات)`.replace(/\s+/g, ' ').trim();
  const AC = require('./autocoord'), A = require('./actions'), b = one('SELECT id, supervisor_id FROM batches WHERE id=?', bid);
  const r = await A.createLecture({ id: (b && b.supervisor_id) || u.id, role: 'admin', name: u.name, ac: true }, { batch_id: bid, doctor_id: did, type: 'revision', name, covers: part.map(l => l.id), module_id: g.module_id, subject_id: part[0].subject_id || null, no_module: true, force: true });
  try { for (const j of all("SELECT id, data FROM ac_jobs WHERE batch_id=? AND kind='rev' AND status IN ('pending','skipped')", bid)) { const d = JSON.parse(j.data || '{}'); if ((d.covers || []).some(x => part.some(l => l.id === Number(x)))) run("UPDATE ac_jobs SET status='done', decided_at=?, decided_by=?, result=? WHERE id=?", Date.now(), u.id, `اتبعتت #${r.id} من صفحة المراجعات`, j.id); } } catch { /* */ }
  D.audit && D.audit(u.id, 'rev_send', { lecture: r.id, covers: part.map(l => l.id) }); return { ok: true, id: r.id, doctor: r.doctor };
}
// v2.46.15 a revision sent by hand without its lectures («0 محاضرات»): link them now
function linkCovers(u, rid, covers) {
  const r = one("SELECT id, batch_id FROM lectures WHERE id=? AND type='revision'", rid); if (!r) throw Object.assign(new Error('المراجعة مش موجودة'), { status: 404 });
  const ids = L.batchIds(u); if (ids && !ids.includes(r.batch_id)) throw Object.assign(new Error('مش مسموح'), { status: 403 });
  const cv = [...new Set((covers || []).map(Number).filter(Boolean))]; if (!cv.length) throw Object.assign(new Error('اختار المحاضرات اللي المراجعة بتغطيها'), { status: 400 });
  const ok = all(`SELECT id FROM lectures WHERE batch_id=? AND COALESCE(type,'theory')='theory' AND id IN (${cv.join(',')})`, r.batch_id).map(x => x.id); if (!ok.length) throw Object.assign(new Error('المحاضرات دي مش نظري من نفس الدفعة (المراجعة على النظري بس)'), { status: 400 }); // v2.50 theory only
  run('UPDATE lectures SET covers=? WHERE id=?', JSON.stringify(ok), rid); D.audit && D.audit(u.id, 'rev_covers', { lecture: rid, covers: ok }); return { ok: true, covers: ok.length };
}
// the lectures a revision can cover (its batch, theory only — v2.50, newest first)
function coverChoices(u, rid) { const r = one("SELECT id, batch_id, doctor_id, subject_id, module_id, covers FROM lectures WHERE id=? AND type='revision'", rid); if (!r) throw Object.assign(new Error('المراجعة مش موجودة'), { status: 404 });
  const ids = L.batchIds(u); if (ids && !ids.includes(r.batch_id)) throw Object.assign(new Error('مش مسموح'), { status: 403 }); let cur = []; try { cur = JSON.parse(r.covers || '[]'); } catch { /* */ }
  return { covers: cur, lectures: all("SELECT l.id, l.name, l.doctor_id, s.name subject, l.sent_at FROM lectures l LEFT JOIN subjects s ON s.id=l.subject_id WHERE l.batch_id=? AND COALESCE(l.type,'theory')='theory' ORDER BY (l.doctor_id=?) DESC, (l.subject_id IS ?) DESC, l.sent_at DESC LIMIT 80", r.batch_id, r.doctor_id, r.subject_id) }; }
// v2.46.24 «نظام المراجعات» of each batch: 🤖 تلقائي (every N lectures, proposed on the bot) · ✋ يدوي (the follower sends them) · 🚫 معفية (no revisions, not counted)
const MODES = { auto: '🤖 تلقائي', manual: '✋ يدوي', none: '🚫 معفية من المراجعات' };
const modeOf = b => (b && MODES[b.rev_mode] ? b.rev_mode : 'manual');
const mayB = (u, bid) => { const ids = L.batchIds(u); if (!['admin', 'supervisor', 'coordinator'].includes(u.role) || (ids && !ids.includes(bid))) throw Object.assign(new Error('مش مسموح'), { status: 403 }); };
function modes(u) { require('./modules').ensure(); const ids = L.batchIds(u);
  return all('SELECT id, code, rev_mode FROM batches WHERE active=1 ORDER BY code').filter(b => !ids || ids.includes(b.id)).map(b => ({ id: b.id, code: b.code, mode: modeOf(b),
    modules: all("SELECT id, name, status, COALESCE(no_rev,0) no_rev FROM modules WHERE batch_id=? AND status<>'done' ORDER BY term, ord, id", b.id).map(m => ({ id: m.id, name: m.name, no_rev: !!m.no_rev })) })); }
function setMode(u, bid, mode) { mayB(u, bid); if (!MODES[mode]) throw Object.assign(new Error('اختار نظام المراجعات'), { status: 400 }); const b = one('SELECT id, rev_mode FROM batches WHERE id=?', bid); if (!b) throw Object.assign(new Error('الدفعة مش موجودة'), { status: 404 });
  run('UPDATE batches SET rev_mode=? WHERE id=?', mode, bid); D.audit && D.audit(u.id, 'rev_mode', { batch: bid, from: modeOf(b), to: mode }); return { ok: true, mode }; }
function setModule(u, mid, noRev) { require('./modules').ensure(); const m = one('SELECT id, batch_id, no_rev FROM modules WHERE id=?', mid); if (!m) throw Object.assign(new Error('المديول مش موجود'), { status: 404 }); mayB(u, m.batch_id);
  run('UPDATE modules SET no_rev=? WHERE id=?', noRev ? 1 : 0, mid); D.audit && D.audit(u.id, 'rev_module', { module: mid, no_rev: !!noRev }); return { ok: true, no_rev: !!noRev }; }
module.exports = { since, plan, made, tick, view, covered, EVERY, sendNow, linkCovers, coverChoices, MODES, modeOf, modes, setMode, setModule };
