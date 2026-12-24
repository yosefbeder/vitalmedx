'use strict';
// v2.47 routes for «👥 العملاء»: the students' codes, their file, the academy account's chats (read only), recommendations, settings.
// Customer service, supervisors (their batches) and the admin. Phone numbers only for customer service and the admin.
const D = require('./db');
const { fail } = require('./actions');
const int = v => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : null);
const str = (v, n = 200) => (v == null ? '' : String(v).trim().slice(0, n));

module.exports = function register(route) {
  const C = () => require('./customers');
  const staff = u => { if (!['admin', 'cs', 'supervisor'].includes(u.role)) fail(403, 'مش مسموح'); };
  const admin = u => { if (u.role !== 'admin') fail(403, 'للأدمن بس'); };
  const wrap = async fn => { try { return await fn(); } catch (e) { if (e.status) fail(e.status, e.message); throw e; } };
  const idOf = p => int(p.id) || fail(404, 'مش موجود');

  route('GET', '/api/customers/summary', async ({ u }) => { staff(u); return C().summary(u); });
  route('GET', '/api/customers/recs', async ({ u, q }) => { if (!['admin', 'cs', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); return C().recs(u, { day: /^\d{4}-\d{2}-\d{2}$/.test(q.day || '') ? q.day : null }); });
  route('PATCH', '/api/customers/recs/:id', async ({ u, p, body }) => { if (!['admin', 'cs', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); return wrap(() => (body.status === 'wrong' ? C().recWrong(u, idOf(p), body.reason) : C().recDecide(u, idOf(p), body.status === 'done' ? 'done' : 'skip'))); }); // v2.47.2 «❌ ترشيح غلط» + why
  // v2.47.2 the morning's, what's waiting, or the night's — the chats are looked at again first (can take a minute): after 25 s the answer is «on its way»
  route('POST', '/api/customers/recs/send', async ({ u }) => { admin(u); const job = Promise.resolve(wrap(() => C().recsNow())); job.catch(e => console.error('cust recs now', e && e.message));
    return Promise.race([job, new Promise(ok => setTimeout(() => ok({ started: true }), Number(process.env.VMX_RECS_WAIT || 25000)).unref())]); });
  route('GET', '/api/customers/issues', async ({ u, q }) => { staff(u); return C().issues(u, { status: ['open', 'solved', 'info', 'old'].includes(q.status) ? q.status : null, cat: str(q.cat, 20) || null, batch: int(q.batch) }); });
  route('PATCH', '/api/customers/issues/:id', async ({ u, p, body }) => { staff(u); return wrap(() => C().setIssue(u, idOf(p), str(body.status, 10))); });
  route('GET', '/api/customers/insights', async ({ u }) => { if (!['admin', 'supervisor'].includes(u.role)) fail(403, 'للأدمن والمشرف'); return C().insights(u); });
  route('GET', '/api/customers/telegram', async ({ u }) => { admin(u); return C().tgStats(); });
  // v2.47.3 🤔 the hesitant (🔗 got the link / 💰 asked the price, didn't subscribe) · 🔗 الربط بالاسم: the suggestions, ✅ / ❌
  const bl = v => (v ? String(v).split(',').map(x => int(x)).filter(Boolean).slice(0, 60) : null);
  route('GET', '/api/customers/hesitant', async ({ u, q }) => { staff(u); return wrap(() => C().hesitant(u, ['link', 'price'].includes(q.kind) ? q.kind : null, { batches: bl(q.batches) })); });
  route('GET', '/api/customers/next', async ({ u }) => { staff(u); return wrap(() => ({ modules: C().nextList(u), msg: C().NEXT_MSG })); }); // v2.47.3 📅
  route('GET', '/api/customers/nm', async ({ u }) => { staff(u); return wrap(() => C().nmList(u)); });
  route('PATCH', '/api/customers/nm/:id', async ({ u, p, body }) => { staff(u); return wrap(() => C().nmDecide(u, idOf(p), !!(body && body.ok))); });
  route('POST', '/api/customers/nm/ask', async ({ u, body }) => { staff(u); return wrap(() => C().nmAsk(u, Array.isArray(body && body.ids) ? body.ids : null)); }); // v2.48 «📨 ابعتلهم يتأكدوا»
  route('GET', '/api/customers/chats', async ({ u, q }) => { if (!['admin', 'cs'].includes(u.role)) fail(403, 'لخدمة العملاء والأدمن'); return C().chatsUnlinked(str(q.q, 60)); });
  route('GET', '/api/customers/settings', async ({ u }) => { admin(u); return C().settings(); });
  route('PUT', '/api/customers/settings', async ({ u, body }) => { admin(u); return wrap(() => C().saveSettings(u, body || {})); });
  route('POST', '/api/customers/sync', async ({ u }) => { admin(u); return C().kick({ day: true }); });
  route('POST', '/api/customers/history', async ({ u, body }) => { admin(u); if (!u.owner_id) fail(403, 'لمالك المنصة بس'); return wrap(() => C().importHistory(u, body.rows)); });
  // v2.47.1 «🎓 سنة دراسية جديدة»: first what would change, then (the admin confirms) every class number goes up a year with its students
  route('GET', '/api/customers/year', async ({ u }) => { admin(u); return C().yearPlan(); });
  route('POST', '/api/customers/year', async ({ u, body }) => { admin(u); return wrap(() => C().newYear(u, (body || {}).rows)); });
  route('GET', '/api/customers/by-nerdio/:nid', async ({ u, p }) => { staff(u); return wrap(async () => { const c = await C().fromNerdio(str(p.nid, 80)); if (!c) fail(404, 'الطالب مش موجود على نيرديو'); return C().card(c.id, u); }); });
  route('GET', '/api/customers', async ({ u, q }) => { staff(u); const s = str(q.q, 80); return s ? C().search(s, u, 50) : C().list(u, { filter: str(q.filter, 20) || 'all', batch: int(q.batch), batches: bl(q.batches) }); }); // v2.47.3 several batches
  route('GET', '/api/customers/:id', async ({ u, p }) => { staff(u); return wrap(() => C().file(idOf(p), u)); });
  route('POST', '/api/customers/:id/code', async ({ u, p }) => { staff(u); return wrap(() => C().makeCode(u, idOf(p), 'dash')); });
  // ✏️ the code: another batch (a new code) / the name / a code typed by hand / the chat it belongs to
  route('PATCH', '/api/customers/:id', async ({ u, p, body }) => { staff(u); const id = idOf(p); return wrap(() => {
    let r = null; if (body.batch_id != null && body.batch_id !== '') r = C().setBatch(u, id, int(body.batch_id), 'dash');
    if (body.name != null && str(body.name, 60)) r = C().setName(u, id, body.name, 'dash');
    if (body.code != null && str(body.code, 30)) r = C().setCode(u, id, body.code, 'dash');
    if ('tg_user' in body) { if (!['admin', 'cs'].includes(u.role)) fail(403, 'لخدمة العملاء والأدمن'); r = C().setLink(u, id, body.tg_user || null, 'dash'); }
    if ('unlink2' in body) { if (!['admin', 'cs'].includes(u.role)) fail(403, 'لخدمة العملاء والأدمن'); r = C().unlink2(u, id, body.unlink2, 'dash'); } // v2.47.1
    if ('ban' in body) r = C().setBan(u, id, !!body.ban, body.ban_reason, 'dash'); // v2.47.1 ⛔
    return r || C().card(id, u); }); });
};
