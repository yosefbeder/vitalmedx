'use strict';
// v2.43 routes: «📣 القنوات العامة» (suggestions with reason + best time, schedule, numbers, best/weakest, reuse)
const D = require('./db');
const L = require('./logic');
const { fail } = require('./actions');
const { one, all } = D;
const int = v => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : null);
module.exports = function register(route) {
  const CH = require('./channels'), PC = require('./pubchan');
  const boss = u => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'للأدمن والمشرف ومتابع الدفعة بس'); }; // v2.46.24 the follower too: his batches' channels only (mine(u))
  const wrap = async fn => { try { return await fn(); } catch (e) { if (e.status) fail(e.status, e.message); throw e; } };
  const mine = u => L.batchIds(u) || all('SELECT id FROM batches WHERE active=1').map(x => x.id);
  const bOk = (u, bid) => { const b = one('SELECT * FROM batches WHERE id=?', bid) || fail(404, 'الدفعة مش موجودة'); if (!mine(u).includes(b.id)) fail(403, 'الدفعة دي مش بتاعتك'); return b; };
  const postOk = (u, id) => { const p = one('SELECT * FROM pub_posts WHERE id=?', id) || fail(404, 'البوست مش موجود'); bOk(u, p.batch_id); return p; };
  route('GET', '/api/channels', async ({ u }) => { boss(u); CH.ensure(); const ids = mine(u);
    const bs = all(`SELECT b.id, b.code, b.pub_chan_id, un.name uni FROM batches b JOIN universities un ON un.id=b.university_id WHERE b.active=1 AND b.id IN (${ids.map(Number).join(',') || 0}) ORDER BY b.code`);
    return { kinds: CH.KINDS2, posts: PC.list(ids), batches: bs.map(b => { let pl = null; try { const x = CH.plan(b.id); pl = { kind: x.kind, reason: x.reason, best_at: x.best_at, phase: x.phase.phase, occasion: x.occasion && x.occasion.name }; } catch { /* */ } return { ...b, plan: pl }; }) }; });
  route('POST', '/api/channels/suggest', async ({ u, body }) => { boss(u); const b = bOk(u, int(body.batch_id)); return wrap(() => CH.suggest(b.id, { kind: CH.KINDS2[body.kind] ? body.kind : undefined, uid: u.id })); });
  route('POST', '/api/channels/:id/schedule', async ({ u, p, body }) => { boss(u); postOk(u, int(p.id)); return wrap(() => CH.schedule(u, int(p.id), int(body.at))); });
  route('GET', '/api/channels/ranking', async ({ u, q }) => { boss(u); return CH.ranking(mine(u), { kind: q.kind || null, batch: int(q.batch) || null, days: int(q.days) || null }); });
  route('POST', '/api/channels/:id/reuse', async ({ u, p, body }) => { boss(u); postOk(u, int(p.id)); const b = bOk(u, int(body.batch_id)); return wrap(() => CH.reuse(u, int(p.id), b.id)); });
  route('POST', '/api/channels/stats', async ({ u }) => { boss(u); return wrap(async () => ({ updated: await CH.statsTick() })); });
};
