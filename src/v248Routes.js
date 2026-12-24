'use strict';
// v2.48 «🧽 فحص اللوجو في المحاضرات القديمة»: the state + the list, start / stop (owner), the clean file up on Nerdio in place of the old one
const { fail } = require('./actions');
const int = v => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : null);
const S = () => require('./logoscan');
module.exports = function register(route) {
  const staff = u => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); };
  const adm = u => { if (u.role !== 'admin') fail(403, 'للأدمن بس'); };
  const go = async fn => { try { return await fn(); } catch (e) { fail(e.status || 400, e.message); } };
  route('GET', '/api/logoscan', async ({ u }) => { staff(u); return S().view(u); });
  route('GET', '/api/logoscan/estimate', async ({ u, q }) => { adm(u); return go(() => S().estimate(int(q.days) || 0)); });
  route('POST', '/api/logoscan/start', async ({ u, body }) => { adm(u); return go(() => S().start(u, int(body.days) || 0)); });
  route('POST', '/api/logoscan/stop', async ({ u }) => { adm(u); return go(() => S().stop(u)); });
  route('POST', '/api/logoscan/:id/nerdio', async ({ u, p }) => { staff(u); return go(() => S().nxReplace(u, int(p.id))); });
  route('POST', '/api/logoscan/batch/:bid/nerdio', async ({ u, p }) => { staff(u); return go(() => S().nxBatch(u, int(p.bid))); });
};
