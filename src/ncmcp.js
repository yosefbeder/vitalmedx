'use strict';
// v2.44 «دكاترة Nerdio»: the platform owner's own link to Nerdio as ADMIN (all teachers, courses, money).
// Same MCP + OAuth as nerdiomcp.js, but kept once for the whole platform (not per academy).
const crypto = require('node:crypto');
const D = require('./db');
const C = D.core;
C.exec('CREATE TABLE IF NOT EXISTS platform_settings(key TEXT PRIMARY KEY, value TEXT)');
const pget = (k, d = null) => { const r = C.prepare('SELECT value FROM platform_settings WHERE key=?').get(k); try { return r ? JSON.parse(r.value) : d; } catch { return d; } };
const pset = (k, v) => C.prepare('INSERT INTO platform_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, JSON.stringify(v));
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function mcpUrl() {
  const own = (pget('nc_mcp_url') || '').trim(); if (own) return own;
  if (process.env.NERDIO_MCP_URL) return process.env.NERDIO_MCP_URL.trim();
  try { return (D.withAcademy(1, () => D.setting('nerdio_mcp_url')) || '').trim(); } catch { return ''; }
}
const redirectUri = base => String(base || process.env.PUBLIC_URL || '').replace(/\/$/, '') + '/api/ncare/oauth/cb';
const connected = () => { const o = pget('nc_oauth'); return !!(mcpUrl() && o && (o.refresh_token || o.access_token)); };

async function getJson(u, opts) { const r = await fetch(u, { ...opts, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw err(`${u} → ${r.status}`, 502); return r.json(); }
async function discover() {
  const url = mcpUrl(); if (!url) throw err('لينك الـ MCP بتاع نيرديو مش متسجل. اكتبه في إعدادات «دكاترة Nerdio»');
  const u = new URL(url); let asBase = null, resource = url;
  try { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{}', signal: AbortSignal.timeout(15000) });
    const m = /resource_metadata="([^"]+)"/.exec(r.headers.get('www-authenticate') || ''); if (m) { const pr = await getJson(m[1]); asBase = (pr.authorization_servers || [])[0]; resource = pr.resource || url; } } catch { /* well-known */ }
  if (!asBase) for (const p of [`/.well-known/oauth-protected-resource${u.pathname}`, '/.well-known/oauth-protected-resource']) { try { const pr = await getJson(u.origin + p); asBase = (pr.authorization_servers || [])[0]; resource = pr.resource || url; break; } catch { /* next */ } }
  asBase = asBase || u.origin; const ab = new URL(asBase); let meta = null;
  for (const p of [`/.well-known/oauth-authorization-server${ab.pathname === '/' ? '' : ab.pathname}`, '/.well-known/oauth-authorization-server', `/.well-known/openid-configuration${ab.pathname === '/' ? '' : ab.pathname}`, '/.well-known/openid-configuration']) { try { meta = await getJson(ab.origin + p); break; } catch { /* next */ } }
  if (!meta || !meta.authorization_endpoint || !meta.token_endpoint) throw err('مقدرتش ألاقي صفحة تسجيل الدخول بتاعة نيرديو', 502);
  return { meta, resource };
}
async function start(base) {
  if (!base && !process.env.PUBLIC_URL) throw err('PUBLIC_URL مش متظبط في .env'); const ru = redirectUri(base);
  const { meta, resource } = await discover(); let o = pget('nc_oauth') || {};
  if (!o.client_id || o.redirect_uri !== ru || o.token_endpoint !== meta.token_endpoint) {
    if (!meta.registration_endpoint) throw err('نيرديو مش بيسمح بتسجيل تطبيق جديد', 502);
    const reg = await getJson(meta.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'VitalMedX · Nerdio doctors', redirect_uris: [ru], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }) });
    o = { client_id: reg.client_id, client_secret: reg.client_secret || null, redirect_uri: ru };
  }
  Object.assign(o, { token_endpoint: meta.token_endpoint, resource });
  const verifier = b64u(crypto.randomBytes(32)), state = b64u(crypto.randomBytes(18));
  o.pending = { state, verifier, at: Date.now() }; pset('nc_oauth', o);
  const q = new URLSearchParams({ response_type: 'code', client_id: o.client_id, redirect_uri: o.redirect_uri, code_challenge: b64u(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256', state, resource });
  if (meta.scopes_supported && meta.scopes_supported.length) q.set('scope', meta.scopes_supported.join(' '));
  return meta.authorization_endpoint + (meta.authorization_endpoint.includes('?') ? '&' : '?') + q;
}
async function tokenReq(o, params) {
  const r = await fetch(o.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ client_id: o.client_id, ...(o.client_secret ? { client_secret: o.client_secret } : {}), resource: o.resource, ...params }), signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({})); if (!r.ok || !j.access_token) throw err('نيرديو رفض الدخول: ' + (j.error_description || j.error || r.status), 424);
  Object.assign(o, { access_token: j.access_token, refresh_token: j.refresh_token || o.refresh_token, expires_at: Date.now() + (Number(j.expires_in) || 3600) * 1000 - 60e3 }); delete o.pending; pset('nc_oauth', o); return o;
}
async function finish(code, state) {
  const o = pget('nc_oauth'); if (!o || !o.pending || o.pending.state !== state || Date.now() - o.pending.at > 15 * 60e3) throw err('رابط الدخول انتهى، دوس «ربط نيرديو» تاني');
  await tokenReq(o, { grant_type: 'authorization_code', code, redirect_uri: o.redirect_uri, code_verifier: o.pending.verifier });
  sess = null; pset('nc_expired', null); const me = await identity().catch(() => null); pset('nc_account', me); return me;
}
// one refresh at a time: Nerdio gives a new refresh token each time and refuses the old one (invalid_grant),
// so several calls refreshing together used to break the link
let refreshing = null;
async function token(force) {
  const o = pget('nc_oauth'); if (!o || !o.access_token) throw err('نيرديو مش مربوط. اربطه من إعدادات «دكاترة Nerdio»');
  if (!force && o.expires_at > Date.now()) return o.access_token;
  if (!refreshing) {
    const used = o.access_token;
    refreshing = (async () => {
      const cur = pget('nc_oauth') || o; if (cur.access_token !== used && cur.expires_at > Date.now()) return cur; // someone else already refreshed
      if (!cur.refresh_token) throw err('الدخول على نيرديو انتهى. من «الربط والإعدادات» دوس «فصل» وبعدين «ربط نيرديو» تاني', 424);
      try { return await tokenReq(cur, { grant_type: 'refresh_token', refresh_token: cur.refresh_token }); }
      catch (e) { if (/invalid_grant/.test(e.message)) { pset('nc_expired', Date.now()); throw err('الدخول على نيرديو انتهى. من «الربط والإعدادات» دوس «فصل» وبعدين «ربط نيرديو» تاني', 424); } throw e; }
    })().finally(() => { refreshing = null; });
  }
  return (await refreshing).access_token;
}
function disconnect() { pset('nc_oauth', null); pset('nc_account', null); sess = null; }
const account = () => pget('nc_account');
const expired = () => !!pget('nc_expired');

let sess = null, rid = 0;
async function post(body, sid, tok) {
  return fetch(mcpUrl(), { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + tok, 'mcp-protocol-version': '2025-06-18', ...(sid ? { 'mcp-session-id': sid } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(120000) });
}
async function parse(r, id) {
  const ct = r.headers.get('content-type') || '', txt = await r.text();
  if (ct.includes('event-stream')) { let last = null; for (const ln of txt.split(/\r?\n/)) if (ln.startsWith('data:')) { try { const j = JSON.parse(ln.slice(5).trim()); if (j.id === id || last == null) last = j; } catch { /* skip */ } } return last; }
  try { return JSON.parse(txt); } catch { return null; }
}
async function rpc(method, params, retry = true) {
  const tok = await token();
  if (!sess && method !== 'initialize') {
    const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'vitalmedx-ncare', version: '2.44' } }, retry);
    if (!init) throw err('نيرديو مردش', 502);
    await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, sess, tok).then(r => r.text()).catch(() => null);
  }
  const id = ++rid, r = await post({ jsonrpc: '2.0', id, method, params }, method === 'initialize' ? null : sess, tok);
  if (r.status === 401 && retry) { await token(true); sess = null; return rpc(method, params, false); }
  if (r.status === 404 && sess && retry) { sess = null; return rpc(method, params, false); }
  if (method === 'initialize') sess = r.headers.get('mcp-session-id') || 'none';
  if (!r.ok) throw err(`نيرديو رد بـ ${r.status}`, 502);
  const j = await parse(r, id); if (!j) throw err('رد نيرديو مش مفهوم', 502); if (j.error) throw err('نيرديو: ' + (j.error.message || 'خطأ'), 502);
  return j.result;
}
async function tool(name, args) {
  const res = await rpc('tools/call', { name, arguments: args }), txt = ((res && res.content) || []).filter(c => c.type === 'text').map(c => c.text).join('');
  let j = null; try { j = JSON.parse(txt); } catch { j = { status: res && res.isError ? 500 : 200, body: txt }; }
  if (res && res.isError || (j && j.status >= 400)) throw err('نيرديو: ' + ((j && j.body && (j.body.error || j.body.message)) || (j && j.error) || txt.slice(0, 160) || 'خطأ'), j && j.status === 403 ? 403 : 502);
  return j && 'body' in j ? j.body : j;
}
const read = (action, parameters, query) => tool('read_dashboard', { action, ...(parameters ? { parameters } : {}), ...(query ? { query } : {}) });
const change = (action, parameters, body) => tool('change_dashboard', { action, ...(parameters ? { parameters } : {}), ...(body ? { body } : {}) });
const changeForm = (action, form, parameters) => tool('change_dashboard', { action, form, ...(parameters ? { parameters } : {}) });
async function identity() { const r = await tool('dashboard_identity', {}); const u = (r && r.user) || r || {}; return { name: u.fullName || u.name || null, role: u.role || null }; }

module.exports = { token, expired, pget, pset, mcpUrl, connected, start, finish, disconnect, account, identity, read, change, changeForm };
