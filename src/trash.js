'use strict';
// v2.53 «🗑 سجل المحذوفات»: every incoming file and every lecture deleted — who, when, why — with its file kept (moved here, not
//  erased), so it can be downloaded again; an incoming file can be brought back by the admin.
const fs = require('node:fs'), path = require('node:path');
const D = require('./db'), { one, all, run } = D, L = require('./logic');
const err = (m, s = 400) => Object.assign(new Error(m), { status: s });
const ensure = () => D.cur().exec(`CREATE TABLE IF NOT EXISTS trash(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, ref_id INTEGER, title TEXT, batch_id INTEGER,
  data TEXT, paths TEXT, names TEXT, reason TEXT, by_id INTEGER, at INTEGER NOT NULL, restored_at INTEGER, restored_by INTEGER, new_id INTEGER)`);
const dir = () => { const d = path.join(D.DATA_DIR, 'trash'); fs.mkdirSync(d, { recursive: true }); return d; };
const J = (s, d) => { try { return JSON.parse(s || '') ?? d; } catch { return d; } };
const KIND = { lfile: 'ملف وارد', lecture: 'محاضرة' };

// move each file into the trash folder (copy + remove if it's on another disk); a file that isn't there → null
function keep(paths, tag) {
  return paths.map((p, i) => {
    if (!p || !fs.existsSync(p)) return null;
    const to = path.join(dir(), `a${D.aid()}-${tag}-${Date.now()}-${i}-${path.basename(p)}`.slice(0, 200));
    try { fs.renameSync(p, to); return to; } catch { try { fs.copyFileSync(p, to); fs.rmSync(p, { force: true }); return to; } catch { return null; } }
  });
}
// kind: 'lfile' | 'lecture'; row: the deleted row as it was; files: [{ path, name }]
function add(kind, row, files, u, reason) {
  ensure(); const kept = keep(files.map(f => f.path), kind + row.id);
  run('INSERT INTO trash(kind, ref_id, title, batch_id, data, paths, names, reason, by_id, at) VALUES(?,?,?,?,?,?,?,?,?,?)', kind, row.id, row.title || row.name || row.file_name || null,
    row.batch_id || null, JSON.stringify(row), JSON.stringify(kept), JSON.stringify(files.map(f => f.name || null)), reason ? String(reason).trim().slice(0, 500) || null : null, u ? u.id : null, Date.now());
  return kept;
}
const mayAll = u => u && u.role === 'admin';
function seeRow(u, t) { if (!u || !['admin', 'supervisor', 'coordinator'].includes(u.role)) return false; if (u.role === 'admin') return true; const ids = L.batchIds(u); return !ids || (t.batch_id && ids.includes(t.batch_id)); }
function list(u, q = {}) {
  ensure(); if (!u || !['admin', 'supervisor', 'coordinator'].includes(u.role)) throw err('مش مسموح', 403);
  const ids = mayAll(u) ? null : L.batchIds(u), inB = ids ? ` AND t.batch_id IN (${(ids.length ? ids : [0]).join(',')})` : '';
  const kind = KIND[q.kind] ? ` AND t.kind='${q.kind}'` : '';
  return all(`SELECT t.*, w.name by_name, w.role by_role, r.name restored_name, b.code batch_code FROM trash t LEFT JOIN users w ON w.id=t.by_id LEFT JOIN users r ON r.id=t.restored_by
    LEFT JOIN batches b ON b.id=t.batch_id WHERE 1=1${inB}${kind} ORDER BY t.at DESC LIMIT 300`).map(t => {
    const d = J(t.data, {}), ps = J(t.paths, []), ns = J(t.names, []);
    return { id: t.id, kind: t.kind, kind_label: KIND[t.kind] || t.kind, ref_id: t.ref_id, title: t.title, batch: t.batch_code || null, at: t.at, reason: t.reason,
      by: t.by_name || null, by_role: t.by_role || null, status_before: d.status || null, doctor: t.kind === 'lecture' && d.doctor_id ? (one('SELECT name FROM users WHERE id=?', d.doctor_id) || {}).name || null : null,
      files: ps.map((p, i) => ({ n: i, name: ns[i] || `ملف ${i + 1}`, ok: !!(p && fs.existsSync(p)) })).filter(f => f.ok),
      restored_at: t.restored_at || null, restored_by: t.restored_name || null, new_id: t.new_id || null, can_restore: mayAll(u) && t.kind === 'lfile' && !t.restored_at };
  });
}
function file(u, id, n) {
  ensure(); const t = one('SELECT * FROM trash WHERE id=?', Number(id)); if (!t || !seeRow(u, t)) throw err('مش موجود', 404);
  const p = J(t.paths, [])[Number(n) || 0], nm = J(t.names, [])[Number(n) || 0]; if (!p || !fs.existsSync(p)) throw err('الملف مش موجود', 404);
  return { path: p, name: nm || path.basename(p) };
}
// an incoming file comes back as it was (same number if free), its files back in place; its decisions don't come back
function restore(u, id) {
  ensure(); if (!mayAll(u)) throw err('الإرجاع للأدمن بس', 403);
  const t = one('SELECT * FROM trash WHERE id=?', Number(id)); if (!t) throw err('مش موجود', 404); if (t.kind !== 'lfile') throw err('المحاضرة المتمسوحة ما بترجعش، حمّل ملفها وابعتها تاني', 400); if (t.restored_at) throw err('اترجع قبل كده', 400);
  require('./leaders').ensure(); const d = J(t.data, {}), ps = J(t.paths, []), cols = new Set(all('PRAGMA table_info(lfiles)').map(c => c.name));
  const back = (kept, orig) => { if (!kept || !fs.existsSync(kept)) return null; const to = orig || path.join(dir(), path.basename(kept) + '.back'); try { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(kept, to); return to; } catch { try { fs.copyFileSync(kept, to); fs.rmSync(kept, { force: true }); return to; } catch { return null; } } };
  const row = { ...d }; row.path = back(ps[0], d.path); row.clean_path = back(ps[1], d.clean_path); if (one('SELECT 1 x FROM lfiles WHERE id=?', d.id)) delete row.id;
  if (row.lecture_id && !one('SELECT 1 x FROM lectures WHERE id=?', row.lecture_id)) row.lecture_id = null;
  const ks = Object.keys(row).filter(k => cols.has(k)), r = run(`INSERT INTO lfiles(${ks.join(',')}) VALUES(${ks.map(() => '?').join(',')})`, ...ks.map(k => row[k] ?? null));
  const nid = row.id || Number(r.lastInsertRowid); run('UPDATE trash SET restored_at=?, restored_by=?, new_id=? WHERE id=?', Date.now(), u.id, nid, t.id);
  D.audit && D.audit(u.id, 'lfile_restore', { id: nid, title: d.title || null, from: t.id });
  return { ok: true, id: nid };
}
module.exports = { ensure, add, list, file, restore, KIND };
