'use strict';
// v2.46.11 the same subject written twice (Pathology / pathology / Patho / Pathology 1…): find look-alikes, warn before adding one, and merge two into one
// v2.47 a merged name is kept as a pointer to the subject kept (merged_into, hidden), never deleted: a file, a Nerdio section or a
// request with the old name lands on the kept subject and the old name never comes back as a new subject (that split the doctors again).
// The doctors of both names keep their order: the kept subject's order first, the other's after it (in the subject and in every batch).
// Typos the dictionary doesn't know (Genitics, Emberyology, Histololgy…) are found too, word by word.
const D = require('./db');
const { one, all, run } = D;
// v2.46.12 the medical subjects dictionary decides (subjdict.js): same subject + same kind (theory / practical / revision / OSCE) + same part (CNS / PNS)
const SD = require('./subjdict');
const norm = SD.norm;
function alike(a, b) { const x = SD.parse(a), y = SD.parse(b); return x.key === y.key && (x.subjects.length > 0 || x.rest.length > 0); }
const hasMerged = () => { try { return !!one("SELECT 1 x FROM pragma_table_info('subjects') WHERE name='merged_into'"); } catch { return false; } };
const live = () => (hasMerged() ? ' AND merged_into IS NULL' : '');
const similar = (name, exceptId = 0) => all(`SELECT id, name, active FROM subjects WHERE id<>?${live()}`, exceptId).filter(s => alike(s.name, name) || typo(s.name, name));

// v2.47 the kept subject behind a merged one
function canon(id) { let x = Number(id) || null; if (!x || !hasMerged()) return x; for (let i = 0; i < 6; i++) { const r = one('SELECT merged_into FROM subjects WHERE id=?', x); if (!r || !r.merged_into) break; x = r.merged_into; } return x; }
const canonRow = row => { if (!row || !row.merged_into) return row; return one('SELECT * FROM subjects WHERE id=?', canon(row.id)) || row; };

// v2.47 a typo of the same words: a short word (CNS / PNS, 1 / 2) must be the same, a long one may differ by one letter (two in a long word with the same start);
// «Rev» / «revision» / «مراجعة» are one word, and a revision subject is only ever like another revision subject
const REV = /(rev|revision|review|مراجع)/i;
const nrm = s => String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}]+/gu, '');
const words = n => String(n || '').replace(/(revisions?|reviews?|\brevs?\b|مراجعات|مراجعة|مراجعه)/gi, ' ').split(/[^\p{L}\p{N}]+/u).map(w => nrm(w).replace(/(.)\1+/g, '$1')).filter(Boolean);
function lev(a, b) { if (a === b) return 0; const m = a.length, n = b.length; if (!m || !n) return m + n; let p = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[n]; }
function typo(a, b) { if (REV.test(a) !== REV.test(b)) return false; const x = words(a), y = words(b); if (!x.length || x.length !== y.length || x.join('').length < 4) return false;
  for (let i = 0; i < x.length; i++) { const p = x[i], q = y[i]; if (p === q) continue; if (/\d/.test(p + q)) return false; const L0 = Math.min(p.length, q.length), d = lev(p, q);
    if (L0 >= 5 && d <= 1) continue; if (L0 >= 9 && d <= 2 && p.slice(0, 3) === q.slice(0, 3)) continue; return false; }
  return true; }

function groups() { const by = {}, ss = all(`SELECT id, name, active FROM subjects WHERE 1=1${live()} ORDER BY id`), key = new Map();
  for (const s of ss) { const p = SD.parse(s.name); if (!p.subjects.length && !p.rest.length) continue; (by[p.key] ||= []).push(s); key.set(s.id, p.key); }
  // v2.47 typos the dictionary didn't put together: joined to the group of either one (or a group of their own)
  for (let i = 0; i < ss.length; i++) for (let j = i + 1; j < ss.length; j++) { const a = ss[i], b = ss[j]; const ka = key.get(a.id), kb = key.get(b.id); if (ka && ka === kb) continue; if (!typo(a.name, b.name)) continue;
    const k = ka || kb || 't' + a.id; (by[k] ||= []); for (const s of [a, b]) { const old = key.get(s.id); if (old && old !== k && by[old]) by[old] = by[old].filter(x => x.id !== s.id); if (!by[k].some(x => x.id === s.id)) by[k].push(s); key.set(s.id, k); } }
  return Object.values(by).filter(g => g.length > 1).map(g => g.map(t => ({ ...t, lectures: (one('SELECT COUNT(*) n FROM lectures WHERE subject_id=?', t.id) || {}).n, doctors: (one("SELECT COUNT(*) n FROM doctor_subjects WHERE subject_id=? AND status='approved'", t.id) || {}).n }))
    .sort((a, b) => b.lectures - a.lectures || b.doctors - a.doctors || a.id - b.id)); }
// every table with a subject_id column moves to the kept subject; a row that would repeat (same doctor + subject…) is dropped
function merge(u, keep, drop) { keep = canon(Number(keep)); drop = Number(drop); if (!keep || !drop || keep === drop) throw Object.assign(new Error('اختار المادتين'), { status: 400 });
  const K = one('SELECT * FROM subjects WHERE id=?', keep), X = one('SELECT * FROM subjects WHERE id=?', drop); if (!K || !X) throw Object.assign(new Error('المادة مش موجودة'), { status: 404 });
  try { require('./autocoord').ensure(); } catch { /* */ }
  const moved = {}, pointer = hasMerged();
  D.tx(() => {
    // v2.47 the doctors and their order: the subject's general order (kept subject first, then the other's), and each batch's own list the same way
    let r = (one("SELECT COALESCE(MAX(rank),0) r FROM doctor_subjects WHERE subject_id=? AND status='approved'", keep) || {}).r || 0;
    for (const x of all('SELECT * FROM doctor_subjects WHERE subject_id=? ORDER BY COALESCE(rank, 999)', drop)) { const has = one('SELECT * FROM doctor_subjects WHERE doctor_id=? AND subject_id=?', x.doctor_id, keep);
      if (!has) run('UPDATE doctor_subjects SET subject_id=?, rank=? WHERE doctor_id=? AND subject_id=?', keep, x.status === 'approved' ? ++r : null, x.doctor_id, drop);
      else { if (x.status === 'approved' && has.status !== 'approved') run("UPDATE doctor_subjects SET status='approved', rank=? WHERE doctor_id=? AND subject_id=?", ++r, x.doctor_id, keep); run('DELETE FROM doctor_subjects WHERE doctor_id=? AND subject_id=?', x.doctor_id, drop); } }
    try { for (const bt of all('SELECT DISTINCT batch_id FROM batch_doctors WHERE subject_id=?', drop)) {
      const mine = all('SELECT doctor_id FROM batch_doctors WHERE batch_id=? AND subject_id=? ORDER BY ord', bt.batch_id, keep).map(x => x.doctor_id), other = all('SELECT doctor_id FROM batch_doctors WHERE batch_id=? AND subject_id=? ORDER BY ord', bt.batch_id, drop).map(x => x.doctor_id);
      run('DELETE FROM batch_doctors WHERE batch_id=? AND subject_id IN (?,?)', bt.batch_id, keep, drop);
      [...mine, ...other.filter(d => !mine.includes(d))].slice(0, 6).forEach((d, i) => run('INSERT OR IGNORE INTO batch_doctors(batch_id,subject_id,doctor_id,ord) VALUES(?,?,?,?)', bt.batch_id, keep, d, i + 1)); moved.batch_doctors = (moved.batch_doctors || 0) + 1; } } catch { /* no table yet */ }
    for (const t of all("SELECT name FROM sqlite_master WHERE type='table' AND name<>'subjects'")) { const cols = all(`PRAGMA table_info("${t.name}")`).map(c => c.name); if (!cols.includes('subject_id') || ['doctor_subjects', 'batch_doctors'].includes(t.name)) continue;
      const n = run(`UPDATE OR IGNORE "${t.name}" SET subject_id=? WHERE subject_id=?`, keep, drop).changes; run(`DELETE FROM "${t.name}" WHERE subject_id=?`, drop); if (n) moved[t.name] = n; }
    for (const t of all("SELECT name FROM sqlite_master WHERE type='table'")) { const cols = all(`PRAGMA table_info("${t.name}")`).map(c => c.name); if (cols.includes('subject_name')) run(`UPDATE "${t.name}" SET subject_name=? WHERE subject_name=? COLLATE NOCASE`, K.name, X.name); }
    if (pointer) { run('UPDATE subjects SET active=0, merged_into=? WHERE id=?', keep, drop); run('UPDATE subjects SET merged_into=? WHERE merged_into=?', keep, drop); } else run('DELETE FROM subjects WHERE id=?', drop); });
  try { D.audit && D.audit(u.id, 'subject_merge', { keep, drop, name: X.name, moved }); } catch { /* */ }
  return { ok: true, keep: K.name, dropped: X.name, moved }; }
module.exports = { norm, alike, typo, similar, groups, merge, canon, canonRow };
