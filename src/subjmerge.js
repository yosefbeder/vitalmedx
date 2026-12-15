'use strict';
// v2.46.11 the same subject written twice (Pathology / pathology / Patho / Pathology 1…): find look-alikes, warn before adding one, and merge two into one
const D = require('./db');
const { one, all, run } = D;
// v2.46.12 the medical subjects dictionary decides (subjdict.js): same subject + same kind (theory / practical / revision / OSCE) + same part (CNS / PNS)
const SD = require('./subjdict');
const norm = SD.norm;
function alike(a, b) { const x = SD.parse(a), y = SD.parse(b); return x.key === y.key && (x.subjects.length > 0 || x.rest.length > 0); }
const similar = (name, exceptId = 0) => all('SELECT id, name, active FROM subjects WHERE id<>?', exceptId).filter(s => alike(s.name, name));
function groups() { const by = {};
  for (const s of all('SELECT id, name, active FROM subjects ORDER BY id')) { const p = SD.parse(s.name); if (!p.subjects.length && !p.rest.length) continue; (by[p.key] ||= []).push(s); }
  return Object.values(by).filter(g => g.length > 1).map(g => g.map(t => ({ ...t, lectures: (one('SELECT COUNT(*) n FROM lectures WHERE subject_id=?', t.id) || {}).n, doctors: (one("SELECT COUNT(*) n FROM doctor_subjects WHERE subject_id=? AND status='approved'", t.id) || {}).n }))
    .sort((a, b) => b.lectures - a.lectures || b.doctors - a.doctors || a.id - b.id)); }
// every table with a subject_id column moves to the kept subject; a row that would repeat (same doctor + subject…) is dropped
function merge(u, keep, drop) { keep = Number(keep); drop = Number(drop); if (!keep || !drop || keep === drop) throw Object.assign(new Error('اختار المادتين'), { status: 400 });
  const K = one('SELECT * FROM subjects WHERE id=?', keep), X = one('SELECT * FROM subjects WHERE id=?', drop); if (!K || !X) throw Object.assign(new Error('المادة مش موجودة'), { status: 404 });
  const moved = {};
  D.tx(() => { for (const t of all("SELECT name FROM sqlite_master WHERE type='table' AND name<>'subjects'")) { const cols = all(`PRAGMA table_info("${t.name}")`).map(c => c.name); if (!cols.includes('subject_id')) continue;
      const n = run(`UPDATE OR IGNORE "${t.name}" SET subject_id=? WHERE subject_id=?`, keep, drop).changes; run(`DELETE FROM "${t.name}" WHERE subject_id=?`, drop); if (n) moved[t.name] = n; }
    for (const t of all("SELECT name FROM sqlite_master WHERE type='table'")) { const cols = all(`PRAGMA table_info("${t.name}")`).map(c => c.name); if (cols.includes('subject_name')) run(`UPDATE "${t.name}" SET subject_name=? WHERE subject_name=? COLLATE NOCASE`, K.name, X.name); }
    run('DELETE FROM subjects WHERE id=?', drop); });
  try { D.audit && D.audit(u.id, 'subject_merge', { keep, drop, name: X.name, moved }); } catch { /* */ }
  return { ok: true, keep: K.name, dropped: X.name, moved }; }
module.exports = { norm, alike, similar, groups, merge };
