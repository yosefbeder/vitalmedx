'use strict';
// v2.53 «📊 تقرير المتابع» (the admin, and the supervisor for the batches under him), like the doctor's report: a period →
//  the files that came to his batches, how many he prepared (took the first decision on), how long it took him (his work hours only),
//  the decisions of his that were found wrong (the same list «دقة القرارات» counts), and the things he was late on (each task has its time).
const D = require('./db'), L = require('./logic');
const { one, all } = D;
const err = (m, s = 400) => Object.assign(new Error(m), { status: s });
const J = s => { try { return JSON.parse(s || '{}') || {}; } catch { return {}; } };

function scope(u, id) {
  if (!u || !['admin', 'supervisor'].includes(u.role)) throw err('مش مسموح', 403);
  const c = one("SELECT id, name, role FROM users WHERE id=?", Number(id)); if (!c || c.role !== 'coordinator') throw err('مش موجود', 404);
  const bs = all('SELECT id, code, supervisor_id FROM batches WHERE coordinator_id=? AND active=1 ORDER BY code', c.id).filter(b => u.role === 'admin' || b.supervisor_id === u.id);
  if (!bs.length && u.role !== 'admin') throw err('المتابع ده مش على دفعاتك', 403);
  return { c, bs };
}
function range(q) { const okD = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')), today = L.dayStr(), from = okD(q.from) ? q.from : today, to = okD(q.to) ? q.to : from;
  if (to < from) throw err('التاريخ «لحد» قبل «من»'); return { from, to, a: L.dayStart(Date.parse(from + 'T12:00:00Z')), z: L.dayStart(Date.parse(to + 'T12:00:00Z') + 864e5) }; }

function report(u, id, q = {}) {
  const { c, bs } = scope(u, id), { from, to, a, z } = range(q), bids = bs.map(b => b.id), code = new Map(bs.map(b => [b.id, b.code])), now = Math.min(Date.now(), z);
  const inB = bids.length ? bids.join(',') : '0', ST = (() => { try { return require('./leaders').ST; } catch { return {}; } })();
  // his first touch on each file: an action written down, a card he decided, or the file's own «by» columns
  const first = new Map(), touch = (fid, at) => { if (!fid || !at) return; const o = first.get(Number(fid)); if (!o || at < o) first.set(Number(fid), at); };
  for (const r of all("SELECT action, detail, at FROM audit WHERE user_id=? AND at>=? AND action NOT IN ('lfile_add','lfile_restore') AND (action LIKE 'lfile_%' OR action LIKE 'cmp_%' OR action IN ('clean_prob','logo_missed','doctor_confirm','nx_clone'))", c.id, a)) { const d = J(r.detail); touch(d.id || d.lfile || d.file, r.at); }
  for (const j of all(`SELECT lfile_id, decided_at FROM ac_jobs WHERE decided_by=? AND lfile_id IS NOT NULL AND decided_at>=?`, c.id, a)) touch(j.lfile_id, j.decided_at);
  const files = all(`SELECT * FROM lfiles WHERE batch_id IN (${inB}) AND status<>'draft' AND COALESCE(received_at, arrived_at)>=? AND COALESCE(received_at, arrived_at)<? ORDER BY COALESCE(received_at, arrived_at)`, a, z).map(f => {
    const t0 = f.received_at || f.arrived_at; for (const [k, by] of [['team_go_at', 'team_go_by'], ['sup_at', 'sup_by'], ['doc_at', 'doc_by'], ['closed_at', 'closed_by'], ['done_at', 'done_by']]) if (f[by] === c.id) touch(f.id, f[k]);
    const t1 = first.get(f.id) || null, anyone = [f.team_go_at, f.sup_at, f.doc_at, f.closed_at, f.done_at].filter(Boolean).sort((x, y) => x - y)[0] || null;
    return { id: f.id, title: f.title || f.file_name || '', batch: code.get(f.batch_id) || '', received_at: t0, first_at: t1, prep_ms: t1 && t1 >= t0 ? L.bizMs('coordinator', t0, t1, c.id) : null,
      by_him: !!t1, other: !t1 && !!anyone, waiting: !t1 && !anyone && ['new', 'sup'].includes(f.status), status: f.status, status_label: ST[f.status] || f.status };
  });
  const mine = files.filter(x => x.by_him && x.prep_ms != null), avg = mine.length ? Math.round(mine.reduce((s, x) => s + x.prep_ms, 0) / mine.length) : null;
  const CT = require('./coordtasks'), acc = CT.accuracyItems(c.id, bids, { from: a, to: z });
  const code2 = fid => { const f = fid && one('SELECT batch_id FROM lfiles WHERE id=?', fid); return f ? code.get(f.batch_id) || '' : ''; };
  const wrong = acc.bad.map(x => ({ ...x, batch: x.lfile_id ? code2(x.lfile_id) : '', by_name: x.by ? (one('SELECT name FROM users WHERE id=?', x.by) || {}).name || '' : '' }));
  // what he was late on: each task has its time (his work hours); still open past its time counts too
  const ev = CT.events(bids, a, now), tasks = [];
  for (const t of CT.TASKS) { const es = ev[t.k] || []; if (!es.length) continue; let late = 0, open = 0;
    for (const e of es) { const used = L.bizMs('coordinator', e.t0, e.t1 || now) / 6e4; if (used > t.min) late++; if (!e.t1) open++; }
    tasks.push({ k: t.k, label: t.label, min: t.min, n: es.length, late, open }); }
  const cl = all("SELECT data FROM ac_jobs WHERE kind='clean' AND decided_by=? AND decided_at>=? AND decided_at<? AND status='done'", c.id, a, z).map(j => J(j.data));
  return { follower: { id: c.id, name: c.name }, batches: bs.map(b => b.code), from, to,
    boxes: { files: files.length, prepared: files.filter(x => x.by_him).length, by_other: files.filter(x => x.other).length, waiting: files.filter(x => x.waiting).length,
      avg_prep_ms: avg, decisions: acc.n, wrong: wrong.length, late: tasks.reduce((s, t) => s + t.late, 0), clean_ok: cl.length, clean_second: cl.filter(d => d.two === 2).length },
    files, wrong, tasks };
}
module.exports = { report };
