'use strict';
// v2.46.11 the same subject written twice (Pathology / pathology / Patho / Pathology 1…): find look-alikes, warn before adding one, and merge two into one
const D = require('./db');
const { one, all, run } = D;
const norm = s => String(s || '').toLowerCase().replace(/[ً-ْ]/g, '').replace(/^(ال|the\s+)/, '').replace(/[^a-z0-9؀-ۿ]+/g, '').replace(/(ies)$/, 'y').replace(/([a-z]{4,})s$/, '$1');
function lev(a, b) { if (a === b) return 0; const m = a.length, n = b.length; if (!m || !n) return m + n; let p = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[n]; }
function alike(a, b) { const x = norm(a), y = norm(b); if (!x || !y) return false; if (x === y) return true; const dx = (x.match(/\d+$/) || [''])[0], dy = (y.match(/\d+$/) || [''])[0]; if (dx && dy && dx !== dy) return false; /* Anatomy 1 ≠ Anatomy 2 */ const s = x.length < y.length ? x : y, l = s === x ? y : x;
  if (s.length >= 4 && l.startsWith(s)) return true; return Math.min(x.length, y.length) >= 5 && lev(x, y) <= (Math.max(x.length, y.length) >= 9 ? 2 : 1); }
const similar = (name, exceptId = 0) => all('SELECT id, name, active FROM subjects WHERE id<>?', exceptId).filter(s => alike(s.name, name));
function groups() { const ss = all('SELECT id, name, active FROM subjects ORDER BY id'), seen = new Set(), out = [];
  for (const s of ss) { if (seen.has(s.id)) continue; const g = ss.filter(t => t.id !== s.id && !seen.has(t.id) && alike(s.name, t.name)); if (!g.length) continue; [s, ...g].forEach(t => seen.add(t.id));
    out.push([s, ...g].map(t => ({ ...t, lectures: (one('SELECT COUNT(*) n FROM lectures WHERE subject_id=?', t.id) || {}).n, doctors: (one("SELECT COUNT(*) n FROM doctor_subjects WHERE subject_id=? AND status='approved'", t.id) || {}).n }))); }
  return out; }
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
