'use strict';
// v2.33 MCP server: lets Claude (claude.ai custom connector, Claude Code, the API) read and run the dashboard.
// Remote MCP over Streamable HTTP (JSON responses), stateless. Auth: a key made by the platform owner,
// sent as «Authorization: Bearer <key>» or in the URL (/mcp/<key>). Every call runs as that owner, with the
// same permission checks as the dashboard, and is written to the activity log. Read-only keys can't change anything.
const crypto = require('node:crypto');
const D = require('./db');
const C = D.core;
C.exec(`CREATE TABLE IF NOT EXISTS mcp_keys(id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, prefix TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'read', created_at INTEGER NOT NULL, last_used INTEGER, calls INTEGER NOT NULL DEFAULT 0, revoked_at INTEGER)`);
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const BLOCK = /^\/api\/(login|logout|forgot|impersonate|me\/password|push|mcp|accounts|switch|ai\/config|nerdio\/oauth)/;
const noPhones = s => { try { return require('./fullreport').noPhones(s); } catch { return s; } };

function createKey(ownerId, name, mode) {
  const key = 'vmx_' + crypto.randomBytes(24).toString('base64url');
  C.prepare('INSERT INTO mcp_keys(owner_id,name,hash,prefix,mode,created_at) VALUES(?,?,?,?,?,?)').run(ownerId, String(name || 'Claude').slice(0, 60), sha(key), key.slice(0, 10), mode === 'write' ? 'write' : 'read', Date.now());
  return key;
}
const listKeys = ownerId => C.prepare('SELECT id,name,prefix,mode,created_at,last_used,calls,revoked_at FROM mcp_keys WHERE owner_id=? ORDER BY id DESC').all(ownerId);
const revokeKey = (ownerId, id) => C.prepare('UPDATE mcp_keys SET revoked_at=? WHERE id=? AND owner_id=? AND revoked_at IS NULL').run(Date.now(), id, ownerId).changes;
function keyFrom(req, pathname) {
  const h = String(req.headers.authorization || ''), m = /^Bearer\s+(\S+)$/i.exec(h), p = /^\/mcp\/(vmx_[A-Za-z0-9_-]{20,})$/.exec(pathname);
  const k = (m && m[1]) || (p && p[1]); if (!k) return null;
  const row = C.prepare('SELECT * FROM mcp_keys WHERE hash=? AND revoked_at IS NULL').get(sha(k)); if (!row) return null;
  const o = D.owner(row.owner_id); return o && o.active ? { key: row, owner: o } : null;
}
// simple rate limit: 120 calls a minute per key
const hits = new Map();
const limited = id => { const n = Date.now(), w = (hits.get(id) || []).filter(t => n - t < 60e3); w.push(n); hits.set(id, w); return w.length > 120; };

/* ---------------- tools ---------------- */
const T = (name, title, description, props, required, ro, fn, extra = {}) => ({ name, title, description, inputSchema: { type: 'object', properties: props, required, additionalProperties: false }, annotations: { title, readOnlyHint: ro, destructiveHint: !ro && !!extra.destructive, idempotentHint: ro, openWorldHint: !!extra.open }, fn, write: !ro });
const academyArg = { academy: { type: ['integer', 'string'], description: 'Academy id or name (default: the owner\'s main academy). Use list_academies to see them.' } };
let ctx = null; // set by server.js: { routes, logAction, A, pickAcademy, version }
function academyFor(o, want) {
  const list = D.academies().filter(a => a.active);
  if (want != null && want !== '') { const a = list.find(x => String(x.id) === String(want) || String(x.name || '').toLowerCase() === String(want).toLowerCase() || String(x.slug || '').toLowerCase() === String(want).toLowerCase()); if (!a) throw new Error(`مفيش أكاديمية اسمها ${want}. استخدم list_academies.`); const ok = ctx.pickAcademy(o, a.id); if (ok !== a.id) throw new Error('الحساب ده مش مسموحله بالأكاديمية دي'); return a.id; }
  return ctx.pickAcademy(o, o.bot_aid);
}
// run any dashboard route as the owner, inside an academy — same code and checks as the web UI
async function callRoute(o, aid, method, path, body, query) {
  method = String(method || 'GET').toUpperCase(); const url = new URL(String(path || ''), 'http://x'); const pathname = url.pathname;
  if (!pathname.startsWith('/api/') || BLOCK.test(pathname)) throw new Error('المسار ده مش متاح من خلال Claude');
  if (body && typeof body === 'object' && ('password' in body || 'pass' in body)) throw new Error('تغيير كلمات السر مش متاح من خلال Claude');
  const r = ctx.routes.find(x => x.method === method && x.re.test(pathname)); if (!r) throw new Error(`مفيش ${method} ${pathname}. استخدم list_api.`);
  const q = { ...Object.fromEntries(url.searchParams), ...(query || {}) };
  return D.withAcademy(aid, async () => {
    const u = D.ensureOwner(o.id); if (!u) throw new Error('حساب المالك مش موجود في الأكاديمية دي');
    const chunks = []; let status = 200, headers = {};
    const res = { headersSent: false, statusCode: 200, setHeader: (k, v) => { headers[String(k).toLowerCase()] = v; }, getHeader: k => headers[String(k).toLowerCase()], writeHead(s, h) { status = s; Object.assign(headers, Object.fromEntries(Object.entries(h || {}).map(([k, v]) => [k.toLowerCase(), v]))); this.headersSent = true; return this; }, write(c) { chunks.push(Buffer.from(c)); return true; }, end(c) { if (c) chunks.push(Buffer.from(c)); this.headersSent = true; } };
    const req = { method, headers: { 'user-agent': 'claude-mcp', 'x-requested-with': 'vm', cookie: '' }, socket: { remoteAddress: 'mcp' }, url: pathname };
    const p = r.re.exec(pathname).groups || {};
    let out = await r.fn({ req, res, u, body: body || {}, files: {}, q, p });
    if (method !== 'GET' && !r.noAudit) try { ctx.logAction(req, u, r, pathname, p, body || {}); D.audit(u.id, 'mcp', { k: `${method} ${r.pattern}` }); } catch {}
    if (res.headersSent && out === undefined) { const ct = String(headers['content-type'] || ''), buf = Buffer.concat(chunks); out = /json|text|csv/.test(ct) ? { status, content_type: ct, text: buf.toString('utf8').slice(0, 200000) } : { status, content_type: ct, bytes: buf.length, note: 'ملف (مش نص) — نزّله من الداشبورد' }; }
    return out ?? { ok: true };
  });
}
const tools = [
  T('list_academies', 'الأكاديميات', 'List the academies this owner runs (id, name). Pass one of them as `academy` to other tools.', {}, [], true, async ({ o }) => D.academies().filter(a => a.active && ctx.pickAcademy(o, a.id) === a.id).map(a => ({ id: a.id, name: a.name, slug: a.slug }))),
  T('dashboard_today', 'لوحة النهارده', 'Today\'s dashboard summary for an academy: lectures, late doctors, open questions/problems, leaders, supervisor tasks (Arabic text).', { ...academyArg }, [], true, async ({ o, a }) => D.withAcademy(academyFor(o, a.academy), () => { const L = require('./logic'), u = D.ensureOwner(o.id); return L.dailyReportText(L.dailyReport(u)); })),
  T('full_report', 'التقرير الكامل', 'The full detailed report of every dashboard page for a period (the same as «Claude» → «انسخ التقرير الكامل»). Dates YYYY-MM-DD; parts optional comma list (dash,unis,ops,lectures,tickets,leaders,exams,feedback,doctors,subjects,staff,team,ranking,finance,subs,meetings,bank,settings,audit).', { ...academyArg, from: { type: 'string' }, to: { type: 'string' }, parts: { type: 'string' } }, [], true,
    async ({ o, a }) => callRoute(o, academyFor(o, a.academy), 'GET', `/api/claude/report?${new URLSearchParams({ ...(a.from ? { from: a.from } : {}), ...(a.to ? { to: a.to } : {}), parts: a.parts || Object.keys(require('./claude').PARTS).join(',') })}`).then(r => r.text || r)),
  T('search', 'بحث', 'Quick search across doctors, lectures (#id or name), questions/problems, batches, leaders and team.', { ...academyArg, q: { type: 'string' } }, ['q'], true, async ({ o, a }) => callRoute(o, academyFor(o, a.academy), 'GET', '/api/search?q=' + encodeURIComponent(a.q))),
  T('list_api', 'كل صفحات وأوامر الداشبورد', 'List every dashboard endpoint (method + path + what it does) so you can use api_get / api_call for anything the dashboard can do.', { filter: { type: 'string', description: 'optional text to filter paths' } }, [], true, async ({ a }) => ctx.routes.filter(r => !BLOCK.test(r.pattern) && r.pattern.startsWith('/api/') && (!a.filter || r.pattern.includes(a.filter))).map(r => { const lb = ctx.ACT[`${r.method} ${r.pattern}`]; return `${r.method} ${r.pattern}${lb ? ' — ' + (typeof lb === 'string' ? lb : Object.values(lb).join(' / ')) : ''}`; }).join('\n')),
  T('api_get', 'قراءة من الداشبورد', 'Read anything from the dashboard: GET any /api/... path (see list_api), e.g. /api/lectures?status=late, /api/tickets, /api/doctors, /api/batches, /api/leaders, /api/rankings?month=2026-12, /api/penalties.', { ...academyArg, path: { type: 'string' }, query: { type: 'object', additionalProperties: { type: 'string' } } }, ['path'], true, async ({ o, a }) => callRoute(o, academyFor(o, a.academy), 'GET', a.path, null, a.query)),
  T('api_call', 'تنفيذ أمر في الداشبورد', 'Do anything the dashboard can do: POST/PUT/PATCH/DELETE any /api/... path with a JSON body (see list_api). Runs as the owner with the dashboard\'s own checks and is logged. Needs a write key. Confirm with the person before deleting or paying.', { ...academyArg, method: { type: 'string', enum: ['POST', 'PUT', 'PATCH', 'DELETE'] }, path: { type: 'string' }, body: { type: 'object' } }, ['method', 'path'], false, async ({ o, a }) => callRoute(o, academyFor(o, a.academy), a.method, a.path, a.body || {}), { destructive: true }),
  T('ai_coordinator_pending', 'قرارات المنسق الذكي', 'Decisions the AI coordinator is waiting for (similar old lecture, doctor not available, questions file with notes, periodic revision, missing lecture, subscriptions).', { ...academyArg }, [], true, async ({ o, a }) => callRoute(o, academyFor(o, a.academy), 'GET', '/api/ac/overview').then(r => r.pending)),
  T('ai_coordinator_decide', 'قرار للمنسق الذكي', 'Take a decision on a pending AI coordinator item. action: same|new (match), pick (assign; needs doctor_id), ok|back (questions review; back can carry note), send|skip (revision), skip (missing lecture / subscriptions).', { ...academyArg, job_id: { type: 'integer' }, action: { type: 'string', enum: ['same', 'new', 'pick', 'ok', 'back', 'send', 'skip'] }, doctor_id: { type: 'integer' }, note: { type: 'string' } }, ['job_id', 'action'], false, async ({ o, a }) => callRoute(o, academyFor(o, a.academy), 'POST', `/api/ac/jobs/${a.job_id}`, { action: a.action, doctor_id: a.doctor_id, note: a.note })),
  // v2.40 messages to students from the academy's own Telegram account: preview first (who, how many, sample), then send
  T('students_message', 'رسايل وحملات للطلبة (تليجرام / نيرديو)', 'Message students from the academy\'s own Telegram account and/or their Nerdio chat. kind: collect («حملة تحصيل»: inst = {groups: cur (this month\'s installment, due from the 27th, deadline the 5th) / late1 (one installment late, within a month) / late2 (2+ late or over a month), late_n: [1,2,3 (=3+)], months: ["YYYY-MM"], months_all} — any of what is picked; leaders, free and open complaints are left out unless ex_lead/ex_open/ex_free=false), subs («حملة اشتراكات»: states = now|wait|gone|star|sub|rocket|gift|all (the whole batch), courses = enrolled in, not_courses = not enrolled in, goal_courses = the module to count subscriptions), custom, overdue, winback. Scope with batches (ids) and courses (Nerdio course ids). Placeholders: {name} {amount} (the installments aimed at) {total} (all he owes) {module} {due}. channels: ["tg"], ["nx"] or both. followup (+fu_days, default 2, on by default) goes to whoever neither answered nor paid. start_at: ISO time to start. Call with send=false first (the whole picture: count, money aimed at, total owed, per batch, a sample) and show the person; test=true sends the message to the academy account\'s Saved Messages; only then send=true. Never promise extensions or discounts; replies go to customer service.', { ...academyArg, kind: { type: 'string', enum: ['collect', 'subs', 'custom', 'overdue', 'winback'] }, message: { type: 'string' }, followup: { type: 'string' }, fu_days: { type: 'integer' }, fu_on: { type: 'boolean' }, batches: { type: 'array', items: { type: 'integer' } }, courses: { type: 'array', items: { type: 'string' } }, not_courses: { type: 'array', items: { type: 'string' } }, goal_courses: { type: 'array', items: { type: 'string' } }, states: { type: 'array', items: { type: 'string' } }, inst: { type: 'object' }, channels: { type: 'array', items: { type: 'string', enum: ['tg', 'nx'] } }, exclude: { type: 'array', items: { type: 'string' } }, ex_lead: { type: 'boolean' }, ex_open: { type: 'boolean' }, ex_free: { type: 'boolean' }, start_at: { type: 'string' }, pay: { type: 'string', enum: ['debt', 'overdue', 'paid'] }, title: { type: 'string' }, send: { type: 'boolean' }, test: { type: 'boolean' } }, ['kind'], false,
    async ({ o, a }) => { const b = { kind: a.kind, message: a.message, followup: a.followup, fu_days: a.fu_days, fu_on: a.fu_on, batches: a.batches, courses: a.courses, not_courses: a.not_courses, goal_courses: a.goal_courses, states: a.states, inst: a.inst, channels: a.channels, exclude: a.exclude, ex_lead: a.ex_lead, ex_open: a.ex_open, ex_free: a.ex_free, start_at: a.start_at ? Date.parse(a.start_at) || Number(a.start_at) || null : null, pay: a.pay, title: a.title };
      if (a.test) return callRoute(o, academyFor(o, a.academy), 'POST', '/api/outreach/test', b);
      const r = await callRoute(o, academyFor(o, a.academy), 'POST', a.send ? '/api/outreach' : '/api/outreach/preview', b);
      if (!a.send && r && Array.isArray(r.students)) return { ...r, students: r.students.slice(0, 60).map(x => ({ name: x.name, batch: x.batch, target: x.target, owed: x.owed, group: x.group, late_n: x.late_n, recent: x.recent, reach: x.reach })), students_n: r.students.length };
      return r; }),
  T('students_message_status', 'حالة رسايل وحملات الطلبة', 'The student messaging campaigns: sent, seen, replied (customer service carries on), paid how much of the money aimed at, subscribed, follow-ups, the call list; campaign=<id> gives every student (aim, owes, state).', { ...academyArg, campaign: { type: 'integer' } }, [], true, async ({ o, a }) => a.campaign ? callRoute(o, academyFor(o, a.academy), 'GET', `/api/outreach/${Number(a.campaign)}/students`) : callRoute(o, academyFor(o, a.academy), 'GET', '/api/outreach')),
  T('telegram_account_read', 'اقرا حساب التليجرام بتاع الأكاديمية', 'Read the academy Telegram account without opening Telegram or Chrome (marks nothing as read). No chat: the newest private chats (who — the linked student / leader —, last message, unread, seen). chat=<Telegram id or student code>: that chat\'s last messages (n, default 30). unread=true: only chats with unread messages. Phone numbers are hidden.', { ...academyArg, chat: { type: ['integer', 'string'] }, n: { type: 'integer' }, limit: { type: 'integer' }, unread: { type: 'boolean' } }, [], true, async ({ o, a }) => a.chat != null && String(a.chat).trim() ? callRoute(o, academyFor(o, a.academy), 'GET', `/api/tg-account/chat/${encodeURIComponent(String(a.chat).trim())}?n=${Math.min(200, Number(a.n) || 30)}`) : callRoute(o, academyFor(o, a.academy), 'GET', `/api/tg-account/recent?limit=${Math.min(200, Number(a.limit) || 40)}${a.unread ? '&unread=1' : ''}`)),
  T('send_telegram', 'ابعت رسالة على البوت', 'Send a Telegram message from the academy team bot to a team member (by user id or exact name). They must be linked to the bot.', { ...academyArg, to: { type: ['integer', 'string'] }, text: { type: 'string' } }, ['to', 'text'], false, async ({ o, a }) => D.withAcademy(academyFor(o, a.academy), async () => {
    const u = /^\d+$/.test(String(a.to)) ? D.one('SELECT id,name,tg_id FROM users WHERE id=? AND active=1', Number(a.to)) : D.one('SELECT id,name,tg_id FROM users WHERE name=? AND active=1', String(a.to));
    if (!u) throw new Error('مش لاقي الشخص ده'); if (!u.tg_id) throw new Error(`${u.name} مش رابط البوت`);
    const r = await require('./bot').send(u.tg_id, String(a.text).slice(0, 4000)); D.audit(D.ensureOwner(o.id).id, 'mcp_send', { to: u.id }); return r ? `اتبعتت لـ ${u.name} ✓` : 'مااتبعتش'; })),
];

/* ---------------- JSON-RPC over HTTP ---------------- */
const rpcErr = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
async function rpc(m, auth) {
  const { id, method, params = {} } = m || {};
  if (!method) return rpcErr(id, -32600, 'Invalid request');
  if (method === 'initialize') { const want = params.protocolVersion; return { jsonrpc: '2.0', id, result: { protocolVersion: PROTOCOLS.includes(want) ? want : PROTOCOLS[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'vitalmedx', title: 'VitalMedX لوحة التحكم', version: ctx.version }, instructions: 'VitalMedX team dashboard (medical tutoring academies, Arabic). Start with dashboard_today or full_report; use list_api then api_get/api_call to reach any page. Each academy is separate (list_academies). Doctors must never be shown university names. Never share phone numbers. Ask the person before deleting, paying or penalising anyone.' } }; }
  if (method.startsWith('notifications/')) return null;
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: tools.filter(t => auth.key.mode === 'write' || !t.write).map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })) } };
  if (method === 'tools/call') {
    const t = tools.find(x => x.name === params.name); if (!t) return rpcErr(id, -32602, 'Unknown tool: ' + params.name);
    if (t.write && auth.key.mode !== 'write') return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: 'المفتاح ده للقراءة بس. اعمل مفتاح «قراءة وتنفيذ» من الإعدادات.' }] } };
    try { const out = await t.fn({ o: auth.owner, a: params.arguments || {} }); const text = noPhones(typeof out === 'string' ? out : JSON.stringify(out, null, 1)); return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: text.length > 180000 ? text.slice(0, 180000) + '\n…(اتقطع، قصّر الفترة أو استخدم فلتر)' : text }] } }; }
    catch (e) { return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: e.message || 'حصل خطأ' }] } }; }
  }
  return rpcErr(id, -32601, 'Method not found: ' + method);
}
async function handle(req, res, pathname, readBody) {
  const send = (s, obj, h = {}) => { res.writeHead(s, { 'content-type': 'application/json', 'cache-control': 'no-store', ...h }); res.end(obj === undefined ? '' : JSON.stringify(obj)); };
  if (req.method === 'GET' || req.method === 'HEAD') return send(405, { error: 'Use POST (MCP Streamable HTTP)' }, { allow: 'POST, DELETE' });
  if (req.method === 'DELETE') return send(200, { ok: true });
  if (req.method !== 'POST') return send(405, { error: 'POST only' }, { allow: 'POST' });
  const auth = keyFrom(req, pathname);
  if (!auth) return send(401, rpcErr(null, -32001, 'مفتاح MCP غلط أو اتلغى'), { 'www-authenticate': 'Bearer' });
  if (limited(auth.key.id)) return send(429, rpcErr(null, -32002, 'طلبات كتير، استنى دقيقة'));
  let msg; try { msg = JSON.parse((await readBody(req)).toString('utf8') || 'null'); } catch { return send(400, rpcErr(null, -32700, 'Parse error')); }
  C.prepare('UPDATE mcp_keys SET last_used=?, calls=calls+1 WHERE id=?').run(Date.now(), auth.key.id);
  const batch = Array.isArray(msg), outs = [];
  for (const m of batch ? msg : [msg]) { const r = await rpc(m, auth); if (r) outs.push(r); }
  if (!outs.length) { res.writeHead(202); return res.end(); }
  return send(200, batch ? outs : outs[0]);
}
module.exports = { setup: c => { ctx = c; }, handle, createKey, listKeys, revokeKey, tools, callRoute };
