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
  route('POST', '/api/ncare/teachers/:id/commission', async ({ u, p, body }) => { own(u); return wrap(() => NC.setCommission(p.id, body.rate)); });
  route('POST', '/api/ncare/teachers/:id/close-account', async ({ u, p, body, files }) => { own(u); return wrap(() => NC.closeAccount(p.id, { amount: body.amount, waive: body.waive === '1' || body.waive === true, file: files.receipt })); });
  route('POST', '/api/ncare/teachers/:id/exclude', async ({ u, p }) => { own(u); return wrap(() => NC.setExcluded(p.id, true)); });
  route('POST', '/api/ncare/teachers/:id/include', async ({ u, p }) => { own(u); return wrap(() => NC.setExcluded(p.id, false)); });
  route('GET', '/api/ncare/excluded', async ({ u }) => { own(u); return NC.excludedList(); });
  route('GET', '/api/ncare/suspended', async ({ u }) => { own(u); return NC.suspendedList(); });
  route('POST', '/api/ncare/teachers/:id/suspend', async ({ u, p }) => { own(u); return wrap(() => NC.suspend(p.id, u.name)); });
  route('POST', '/api/ncare/teachers/:id/restore', async ({ u, p }) => { own(u); return wrap(() => NC.restore(p.id)); });

  route('GET', '/api/ncare/chats', async ({ u }) => { own(u); return NC.chats(); });
  route('POST', '/api/ncare/chats/:cid/link', async ({ u, p, body }) => { own(u); return wrap(() => NC.linkChat(Number(p.cid), String(body.teacher_id || ''))); });
  route('POST', '/api/ncare/folder/sync', async ({ u }) => { own(u); await NC.syncFolder(); return NC.status(); });
  route('POST', '/api/ncare/teachers/:id/send', async ({ u, p, body }) => { own(u); return wrap(() => NC.sendToTeacher(p.id, body.text)); });
  route('GET', '/api/ncare/teachers/:id/draft', async ({ u, p, q }) => { own(u); return wrap(() => ({ text: NC.draftFor(p.id, q.kind === 'checkin' ? 'checkin' : 'statement') })); });
  route('POST', '/api/ncare/teachers/:id/task', async ({ u, p, body }) => { own(u); return wrap(() => NC.ownerTask(p.id, { kind: body.kind, text: body.text })); });
  route('POST', '/api/ncare/tasks/statements', async ({ u }) => { own(u); return wrap(() => NC.allStatements()); });
  route('GET', '/api/ncare/tasks', async ({ u }) => { own(u); return NC.tasksList(); });
  route('POST', '/api/ncare/tasks/:id/done', async ({ u, p }) => { own(u); await NC.closeTask(Number(p.id), u.name); return { ok: true }; });
  route('GET', '/api/ncare/reminders', async ({ u }) => { own(u); return NC.remindersList(); });
  route('POST', '/api/ncare/reminders', async ({ u, body }) => { own(u); return wrap(() => NC.addReminder(String(body.teacher_id || ''), body.due_day, body.note)); });
  route('POST', '/api/ncare/reminders/:id/done', async ({ u, p }) => { own(u); return NC.doneReminder(Number(p.id)); });
  route('GET', '/api/ncare/problems', async ({ u }) => { own(u); return NC.problems(); });
  route('POST', '/api/ncare/problems/run', async ({ u }) => { own(u); return wrap(() => NC.runProblems()); });
  route('GET', '/api/ncare/recs', async ({ u }) => { own(u); return NC.recs(); });
  route('POST', '/api/ncare/recs/done', async ({ u, body }) => { own(u); return wrap(() => NC.recDone(String(body.id || ''), String(body.kind || ''))); });
  route('GET', '/api/ncare/leads', async ({ u }) => { own(u); return NC.leads(); });
  route('POST', '/api/ncare/leads', async ({ u, body }) => { own(u); return wrap(() => { const p = String(body.phone || '').trim(); if (!body.name || !p) NC._fail('اكتب الاسم والرقم'); return NC.addLead(String(body.name).trim(), p, u.name); }); });
  route('DELETE', '/api/ncare/leads/:id', async ({ u, p }) => { own(u); return NC.delLead(Number(p.id)); });
  route('GET', '/api/ncare/waiting', async ({ u }) => { own(u); return NC.waiting(); });
  route('POST', '/api/ncare/waiting/:id/done', async ({ u, p }) => { own(u); return NC.doneWaiting(Number(p.id)); });
  route('GET', '/api/ncare/requests', async ({ u }) => { own(u); return NC.requests(); });

  route('GET', '/api/ncare/feedback', async ({ u }) => { own(u); return NC.feedbackList(); });
  route('GET', '/api/ncare/campaigns/preview', async ({ u }) => { own(u); return NC.campaignPreview(); });
  route('POST', '/api/ncare/campaigns', async ({ u, body }) => { own(u); return wrap(() => NC.campaign({ text: body.text, to_students: !!body.to_students, to_telegram: !!body.to_telegram, with_store: body.with_store !== false })); });

  route('GET', '/api/ncare/reports', async ({ u }) => { own(u); return NC.reports(); });
  route('POST', '/api/ncare/reports/build', async ({ u, body }) => { own(u); const m = /^\d{4}-\d{2}$/.test(body.month || '') ? body.month : NC.prevMonth(require('./logic').dayStr().slice(0, 7)); return NC.buildMonth(m); });
  route('POST', '/api/ncare/reports/:m/analyze', async ({ u, p }) => { own(u); return wrap(() => NC.analyze(p.m)); });

  route('GET', '/api/ncare/sent-log', async ({ u }) => { own(u); return NC.sentLog(); });
  route('GET', '/api/ncare/settings', async ({ u }) => { own(u); return NC.settingsGet(); });
  route('PUT', '/api/ncare/settings', async ({ u, body }) => { own(u); return NC.settingsSet(body); }, { noAudit: true });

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
