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
// per batch → module → doctor: the explained lectures since the start, how many are waiting for a revision, and the next ones due
function plan(bid) {
  const s = since(), cov = covered(bid), out = [];
  const ls = all(`SELECT l.id, l.name, l.doctor_id, l.module_id, l.subject_id, l.video_at, l.sent_at, d.name doctor, s.name subject, m.name module FROM lectures l LEFT JOIN users d ON d.id=l.doctor_id LEFT JOIN subjects s ON s.id=l.subject_id LEFT JOIN modules m ON m.id=l.module_id
    WHERE l.batch_id=? AND l.type<>'revision' AND (l.module_id IS NOT NULL OR l.subject_id IS NOT NULL) AND l.sent_at>=? AND l.video_at IS NOT NULL ORDER BY l.video_at`, bid, s);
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
  if (!on()) return 0; const AC = require('./autocoord'); AC.ensure(); let n = 0; const N = EVERY();
  for (const b of all('SELECT id, code FROM batches WHERE active=1')) {
    for (const g of plan(b.id).filter(x => x.due)) {
      const part = g.wait.slice(0, N), subj = [...new Set(part.map(l => l.subject).filter(Boolean))].join(' + '), name = `مراجعة ${subj || g.module || ''} (${part.length} محاضرات)`.replace(/\s+/g, ' ').trim();
      const j = AC._job('rev', b.id, { name, covers: part.map(l => l.id), module_id: g.module_id, subject_id: part[0].subject_id || null, doctor_id: g.doctor_id, every: N }, { key: `rev3:${g.module_id || g.gk}:${g.doctor_id}:${part[0].id}` });
      if (!j) continue; n++;
      await AC.tellAll(b.id, `🔁 مسؤول المراجعات · دفعة ${b.code}${g.module ? ` · ${g.module}` : ''}\n${AC.dr(g.doctor)} شرح ${part.length} محاضرات${subj ? ` (${subj})` : ''}، فليه محاضرة مراجعة عليهم:\n${part.map(l => '• ' + l.name).join('\n')}`, { inline_keyboard: [[{ text: `✅ ابعت المراجعة لـ ${String(g.doctor || '').slice(0, 26)}`, callback_data: `ac:rs:${j.id}` }], [{ text: '⏭ مش دلوقتي', callback_data: `ac:rx:${j.id}` }]] }).catch(() => null);
    }
  }
  return n;
}
function view(u) { const ids = L.batchIds(u), bs = all('SELECT id, code FROM batches WHERE active=1 ORDER BY code').filter(b => !ids || ids.includes(b.id));
  return { every: EVERY(), since: since(), on: on(), batches: bs.map(b => { const p = plan(b.id), m = made(b.id), subj = new Map();
    for (const g of p) for (const s of g.subjects) { if (!subj.has(s)) subj.set(s, { subject: s, doctors: [], revisions: [] }); subj.get(s).doctors.push({ doctor: g.doctor, module: g.module, explained: g.done.length + g.wait.length, waiting: g.wait.length, left: g.left, due: g.due }); }
    for (const r of m) { const s = r.subject || '—'; if (!subj.has(s)) subj.set(s, { subject: s, doctors: [], revisions: [] }); subj.get(s).revisions.push({ id: r.id, name: r.name, doctor: r.doctor, module: r.module, sent_at: r.sent_at, done: !!r.video_at, covers: r.covers.length }); }
    return { id: b.id, code: b.code, subjects: [...subj.values()] }; }).filter(b => b.subjects.length) }; }
module.exports = { since, plan, made, tick, view, covered, EVERY };
