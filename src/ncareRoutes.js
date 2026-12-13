'use strict';
// v2.44 «دكاترة Nerdio» routes — the platform owner only
const { fail } = require('./actions');
module.exports = function register(route) {
  const NC = require('./ncare');
  const own = u => { if (!u || !u.owner_id) fail(403, 'مالك المنصة بس'); };
  const wrap = async fn => { try { return await fn(); } catch (e) { if (e.status) fail(e.status, e.message); throw e; } };
  const base = req => { const h = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim(); return /^[a-z0-9.-]+(:\d+)?$/i.test(h) ? `${/^(localhost|127\.)/.test(h) ? 'http' : 'https'}://${h}` : null; };

  route('GET', '/api/ncare/status', async ({ u }) => { own(u); return wrap(() => NC.status()); });
  route('GET', '/api/ncare/summary', async ({ u }) => { own(u); return NC.summary(); });
  route('POST', '/api/ncare/sync', async ({ u }) => { own(u); NC.sync().catch(e => console.error('ncare sync', e.message)); return { ok: true }; });

  route('GET', '/api/ncare/teachers', async ({ u }) => { own(u); return NC.teachers(); });
  route('GET', '/api/ncare/teachers/:id', async ({ u, p }) => { own(u); return wrap(() => NC.teacher(p.id)); });
  route('POST', '/api/ncare/teachers/:id/payments', async ({ u, p, body }) => { own(u); return wrap(() => NC.addPayment(p.id, body)); });
  route('DELETE', '/api/ncare/payments/:id', async ({ u, p }) => { own(u); NC.delPayment(Number(p.id)); return { ok: true }; });
  route('POST', '/api/ncare/teachers/:id/settle', async ({ u, p }) => { own(u); return wrap(() => NC.settle(p.id)); });
  route('POST', '/api/ncare/teachers/:id/ask-feedback', async ({ u, p }) => { own(u); return wrap(() => NC.askOne(p.id)); });

  route('GET', '/api/ncare/suspended', async ({ u }) => { own(u); return NC.suspendedList(); });
  route('POST', '/api/ncare/teachers/:id/suspend', async ({ u, p }) => { own(u); return wrap(() => NC.suspend(p.id, u.name)); });
  route('POST', '/api/ncare/teachers/:id/restore', async ({ u, p }) => { own(u); return wrap(() => NC.restore(p.id)); });
  route('GET', '/api/ncare/leads', async ({ u }) => { own(u); return NC.leads(); });
  route('POST', '/api/ncare/leads/:id/steps', async ({ u, p }) => { own(u); return wrap(() => NC.sendSteps(Number(p.id))); });
  route('POST', '/api/ncare/leads/:id/remind', async ({ u, p }) => { own(u); return wrap(() => NC.leadReminder(Number(p.id))); });
  route('POST', '/api/ncare/contacts/:id/kind', async ({ u, p, body }) => { own(u); return wrap(() => NC.setKind(Number(p.id), body.kind)); });

  route('GET', '/api/ncare/tickets', async ({ u, q }) => { own(u); return NC.tickets(q.status); });
  route('GET', '/api/ncare/tickets/:id/msgs', async ({ u, p }) => { own(u); return NC.ticketMsgs(Number(p.id)); });
  route('POST', '/api/ncare/tickets/:id/close', async ({ u, p }) => { own(u); return wrap(() => NC.closeTicket(Number(p.id))); });

  route('GET', '/api/ncare/requests', async ({ u }) => { own(u); return NC.requests(); });
  route('POST', '/api/ncare/requests/:id', async ({ u, p, body }) => { own(u); return wrap(async () => { await NC.decideRequest(Number(p.id), !!body.ok, 'الإدارة'); return { ok: true }; }); });

  route('GET', '/api/ncare/feedback', async ({ u }) => { own(u); return NC.feedbackList(); });
  route('POST', '/api/ncare/campaigns', async ({ u, body }) => { own(u); return wrap(() => NC.campaign({ text: body.text, to_students: !!body.to_students, to_teachers: !!body.to_teachers, with_store: body.with_store !== false })); });

  route('GET', '/api/ncare/reports', async ({ u }) => { own(u); return NC.reports(); });
  route('POST', '/api/ncare/reports/build', async ({ u, body }) => { own(u); const m = /^\d{4}-\d{2}$/.test(body.month || '') ? body.month : NC.prevMonth(require('./logic').dayStr().slice(0, 7)); return NC.buildMonth(m); });
  route('POST', '/api/ncare/reports/:m/analyze', async ({ u, p }) => { own(u); return wrap(() => NC.analyze(p.m)); });

  route('GET', '/api/ncare/sent-log', async ({ u }) => { own(u); return NC.sentLog(); });
  route('GET', '/api/ncare/settings', async ({ u }) => { own(u); return NC.settingsGet(); });
  route('PUT', '/api/ncare/settings', async ({ u, body }) => { own(u); return NC.settingsSet(body); }, { noAudit: true });
  route('POST', '/api/ncare/video', async ({ u, files }) => { own(u); return wrap(() => NC.saveVideo(files.video || files.file)); });
  route('GET', '/api/ncare/replies', async ({ u }) => { own(u); return NC.replies(); });
  route('POST', '/api/ncare/replies', async ({ u, body }) => { own(u); return wrap(() => NC.saveReply(body)); });
  route('DELETE', '/api/ncare/replies/:id', async ({ u, p }) => { own(u); NC.delReply(Number(p.id)); return { ok: true }; });

  // Nerdio (admin) link: OAuth like the academy link, kept once for the platform
  route('POST', '/api/ncare/oauth/start', async ({ u, req }) => { own(u); return wrap(async () => ({ url: await NC.NX.start(base(req)) })); });
  route('GET', '/api/ncare/oauth/cb', async ({ q, res }) => { let msg = 'ok'; try { if (q.error) throw new Error(q.error_description || q.error); await NC.NX.finish(String(q.code || ''), String(q.state || '')); NC.sync().catch(() => {}); } catch (e) { msg = e.message; } res.writeHead(302, { location: '/#ncare=' + encodeURIComponent(msg) }); res.end(); }, { public: true });
  route('POST', '/api/ncare/oauth/disconnect', async ({ u }) => { own(u); NC.NX.disconnect(); return { ok: true }; });
  route('PUT', '/api/ncare/mcp-url', async ({ u, body }) => { own(u); NC.NX.pset('nc_mcp_url', String(body.url || '').trim()); return { ok: true }; });

  // Nerdio's support Telegram account
  route('POST', '/api/ncare/tg/login', async ({ u, body }) => { own(u); return wrap(() => NC.TU.loginStart(String(body.phone || '').trim())); }, { noAudit: true });
  route('POST', '/api/ncare/tg/code', async ({ u, body }) => { own(u); return wrap(() => NC.TU.loginCode(String(body.code || '').trim())); }, { noAudit: true });
  route('POST', '/api/ncare/tg/password', async ({ u, body }) => { own(u); return wrap(() => NC.TU.loginPassword(String(body.password || ''))); }, { noAudit: true });
  route('POST', '/api/ncare/tg/logout', async ({ u }) => { own(u); return wrap(() => NC.TU.logout()); });
};
