'use strict';
// v2.36 direct link to Nerdio through its MCP server: the team server is an MCP client.
// Each academy signs in to its own Nerdio account once (OAuth with PKCE + dynamic client registration, the same way
// Claude connects). Tokens are kept per academy and refreshed automatically.
// Nerdio layout: course (= our module) → top section (القسم النظري / القسم العملي / قسم المراجعه) → subject section → contents.
// Upload: presigned upload → HTTP PUT of the bytes (server to server) → create the content (visible to students).
const crypto = require('node:crypto'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const D = require('./db');
const { setting, run } = D;
const set = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, typeof v === 'string' ? v : JSON.stringify(v));
const getJ = k => { try { return JSON.parse(setting(k) || 'null'); } catch { return null; } };
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const mcpUrl = () => (setting('nerdio_mcp_url') || process.env.NERDIO_MCP_URL || '').trim();
// the address the admin is actually using (team.vitalmedx.app or another domain of the same server), so he is still logged in when Nerdio sends him back
const redirectUri = base => String(base || process.env.PUBLIC_URL || '').replace(/\/$/, '') + '/api/nerdio/oauth/cb';
const connected = () => { if (D.setting('nerdio_expired')) return false; const o = getJ('nerdio_oauth'); return !!(mcpUrl() && o && o.refresh_token || o && o.access_token); }; // v2.46.13 a broken link counts as not linked: nothing calls Nerdio (and fails) until «اربط تاني»

/* ---------------- OAuth (RFC 9728 / 8414 / 7591 / PKCE) ---------------- */
async function getJson(u, opts) { const r = await fetch(u, { ...opts, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw err(`${u} → ${r.status}`, 502); return r.json(); }
async function discover() {
  const url = mcpUrl(); if (!url) throw err('اكتب لينك الـ MCP بتاع نيرديو الأول');
  const u = new URL(url); let asBase = null, resource = url;
  // protected-resource metadata: from the 401 header, else the well-known paths
  try { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{}', signal: AbortSignal.timeout(15000) });
    const m = /resource_metadata="([^"]+)"/.exec(r.headers.get('www-authenticate') || ''); if (m) { const pr = await getJson(m[1]); asBase = (pr.authorization_servers || [])[0]; resource = pr.resource || url; } } catch { /* try well-known */ }
  if (!asBase) for (const p of [`/.well-known/oauth-protected-resource${u.pathname}`, '/.well-known/oauth-protected-resource']) { try { const pr = await getJson(u.origin + p); asBase = (pr.authorization_servers || [])[0]; resource = pr.resource || url; break; } catch { /* next */ } }
  asBase = asBase || u.origin; const ab = new URL(asBase); let meta = null;
  for (const p of [`/.well-known/oauth-authorization-server${ab.pathname === '/' ? '' : ab.pathname}`, '/.well-known/oauth-authorization-server', `/.well-known/openid-configuration${ab.pathname === '/' ? '' : ab.pathname}`, '/.well-known/openid-configuration']) { try { meta = await getJson(ab.origin + p); break; } catch { /* next */ } }
  if (!meta || !meta.authorization_endpoint || !meta.token_endpoint) throw err('مقدرتش ألاقي صفحة تسجيل الدخول بتاعة نيرديو. اتأكد من لينك الـ MCP', 502);
  return { meta, resource };
}
async function start(base) {
  if (!base && !process.env.PUBLIC_URL) throw err('PUBLIC_URL مش متظبط في .env على السيرفر'); const ru = redirectUri(base);
  const { meta, resource } = await discover(); let o = getJ('nerdio_oauth') || {};
  if (!o.client_id || o.redirect_uri !== ru || o.token_endpoint !== meta.token_endpoint) {
    if (!meta.registration_endpoint) throw err('نيرديو مش بيسمح بتسجيل تطبيق جديد (dynamic registration)', 502);
    const reg = await getJson(meta.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'VitalMedX Team Server', redirect_uris: [ru], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }) });
    o = { client_id: reg.client_id, client_secret: reg.client_secret || null, redirect_uri: ru };
  }
  Object.assign(o, { token_endpoint: meta.token_endpoint, resource });
  const verifier = b64u(crypto.randomBytes(32)), state = b64u(crypto.randomBytes(18));
  o.pending = { state, verifier, at: Date.now() }; set('nerdio_oauth', o);
  const q = new URLSearchParams({ response_type: 'code', client_id: o.client_id, redirect_uri: o.redirect_uri, code_challenge: b64u(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256', state, resource });
  if (meta.scopes_supported && meta.scopes_supported.length) q.set('scope', meta.scopes_supported.join(' '));
  return meta.authorization_endpoint + (meta.authorization_endpoint.includes('?') ? '&' : '?') + q;
}
async function tokenReq(o, params) {
  const r = await fetch(o.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ client_id: o.client_id, ...(o.client_secret ? { client_secret: o.client_secret } : {}), resource: o.resource, ...params }), signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({})); if (!r.ok || !j.access_token) throw err('نيرديو رفض الدخول: ' + (j.error_description || j.error || r.status), 424); // v2.46.13 Nerdio's «no» is not the user's session: 424, never 401 (401 logs the dashboard out)
  Object.assign(o, { access_token: j.access_token, refresh_token: j.refresh_token || o.refresh_token, expires_at: Date.now() + (Number(j.expires_in) || 3600) * 1000 - 60e3 }); delete o.pending; set('nerdio_oauth', o); return o;
}
// Nerdio sends the browser back here; the state says which academy started it (no login needed on this step)
function academyOfState(state) {
  for (const a of D.academies()) { const o = D.withAcademy(a.id, () => getJ('nerdio_oauth')); if (o && o.pending && state && o.pending.state === state) return a.id; }
  return null;
}
async function finish(code, state) {
  const aid = academyOfState(state); if (aid && aid !== D.aid()) return D.withAcademy(aid, () => finish(code, state));
  const o = getJ('nerdio_oauth'); if (!o || !o.pending || o.pending.state !== state || Date.now() - o.pending.at > 15 * 60e3) throw err('رابط الدخول انتهى، دوس «ربط نيرديو» تاني');
  await tokenReq(o, { grant_type: 'authorization_code', code, redirect_uri: o.redirect_uri, code_verifier: o.pending.verifier });
  sess = null; set('nerdio_expired', ''); set('nerdio_expired_alert', ''); const me = await identity().catch(() => null); if (me) set('nerdio_account', me); return me; // v2.46.13 linked again
}
// v2.46.13 one refresh at a time per academy: Nerdio gives a new refresh token each time and refuses the old one (invalid_grant),
// so two parts of the system refreshing together used to break the link
const REFRESHING = new Map(), RELINK = 'الدخول على نيرديو انتهى. من حساب الأدمن: 🎓 الجامعات والدفعات ← 🔗 المديولات ونيرديو ← أي دفعة ← «🔄 اربط تاني»';
async function token(force) {
  const o = getJ('nerdio_oauth'); if (!o || !o.access_token) throw err('نيرديو مش مربوط. من حساب الأدمن: 🎓 الجامعات والدفعات ← 🔗 المديولات ونيرديو ← «🔐 ربط نيرديو»', 424);
  if (D.setting('nerdio_expired')) throw err(RELINK, 424); // v2.46.13 broken: no more tries (each one used to wait on Nerdio and slow everything) until «اربط تاني»
  if (!force && o.expires_at > Date.now()) return o.access_token;
  const aid = D.aid();
  if (!REFRESHING.has(aid)) { const used = o.access_token;
    REFRESHING.set(aid, (async () => { const cur = getJ('nerdio_oauth') || o; if (cur.access_token && cur.access_token !== used && cur.expires_at > Date.now()) return cur; // someone else already refreshed
      if (!cur.refresh_token) { if (!D.setting('nerdio_expired')) set('nerdio_expired', String(Date.now())); throw err(RELINK, 424); }
      try { return await tokenReq(cur, { grant_type: 'refresh_token', refresh_token: cur.refresh_token }); }
      catch (e) { if (/invalid_grant/.test(e.message)) { if (!D.setting('nerdio_expired')) set('nerdio_expired', String(Date.now())); throw err(RELINK, 424); } throw e; } })().finally(() => REFRESHING.delete(aid))); }
  return (await REFRESHING.get(aid)).access_token;
}
function disconnect() { set('nerdio_oauth', 'null'); set('nerdio_account', 'null'); sess = null; }

/* ---------------- MCP client (Streamable HTTP) ---------------- */
let sess = null, sessAcademy = null, rid = 0;
async function post(body, sid, tok) {
  return fetch(mcpUrl(), { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + tok, 'mcp-protocol-version': '2025-06-18', ...(sid ? { 'mcp-session-id': sid } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(120000) });
}
async function parse(r, id) {
  const ct = r.headers.get('content-type') || '', txt = await r.text();
  if (ct.includes('event-stream')) { let last = null; for (const ln of txt.split(/\r?\n/)) if (ln.startsWith('data:')) { try { const j = JSON.parse(ln.slice(5).trim()); if (j.id === id || last == null) last = j; } catch { /* skip */ } } return last; }
  try { return JSON.parse(txt); } catch { return null; }
}
async function rpc(method, params, retry = true) {
  const academy = D.aid(); if (sessAcademy !== academy) { sess = null; sessAcademy = academy; }
  let tok = await token();
  if (!sess && method !== 'initialize') {
    const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'vitalmedx-team', version: '2.36' } }, retry);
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
const change = async (action, parameters, body) => { const r = await tool('change_dashboard', { action, ...(parameters ? { parameters } : {}), ...(body ? { body } : {}) }); try { require('./nxlog').ours(action, parameters, body, r); } catch { /* */ } return r; }; // v2.46.21 every change the platform makes is written (never taken for a change by hand)
async function identity() { const r = await tool('dashboard_identity', {}); const u = (r && r.user) || r || {}; return { name: u.fullName || u.name || null, role: u.role || null }; }

/* ---------------- Nerdio structure ---------------- */
async function courses() {
  const out = []; for (let page = 1; page <= 30; page++) {
    const b = await read('get:courses/dashboard', null, { page: String(page), limit: '50' }); const cs = (b && b.courses) || [];
    out.push(...cs.filter(c => !c.isDeleted).map(c => ({ id: c.id, title: c.title, slug: c.slug || null })));
    const pg = b && b.pagination; if (!pg || page >= pg.totalPages || !cs.length) break;
  }
  return out;
}
async function course(id) { const b = await read('get:courses/dashboard/[courseId]', { courseId: id }); return (b && (b.course || b)) || null; }
const norm = s => String(s || '').toLowerCase().replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').replace(/[ًٌٍَُِّْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ه\b/g, 'ة').replace(/[^\p{L}\p{N}.]+/gu, ' ').trim();
const SUBJ_AR = { 'اناتومي': 'anatomy', 'تشريح': 'anatomy', 'فسيولوجي': 'physiology', 'فيسيولوجي': 'physiology', 'فسيو': 'physiology', 'باثولوجي': 'pathology', 'باثو': 'pathology', 'فارما': 'pharmacology', 'فارماكولوجي': 'pharmacology', 'بيوكيميستري': 'biochemistry', 'بيوكيمستري': 'biochemistry', 'بيوكيميا': 'biochemistry', 'ميكرو': 'microbiology', 'ميكروبيولوجي': 'microbiology', 'هستولوجي': 'histology', 'هستو': 'histology', 'امبريولوجي': 'embryology', 'امبريو': 'embryology', 'باراسيتولوجي': 'parasitology', 'بارا': 'parasitology', 'راديولوجي': 'radiology', 'جينيتكس': 'genetics', 'جيناتكس': 'genetics' };
const SUBJ_EN = { physio: 'physiology', phys: 'physiology', patho: 'pathology', path: 'pathology', pharma: 'pharmacology', biochem: 'biochemistry', bio: 'biochemistry', micro: 'microbiology', histo: 'histology', embryo: 'embryology', emberyo: 'embryology', para: 'parasitology', ana: 'anatomy' };
// one name for the same subject whatever language/emoji/abbreviation is used on either side
const canon = s => { const n = norm(s).replace(/\s+/g, ' ').trim(); if (SUBJ_AR[n]) return SUBJ_AR[n]; if (SUBJ_EN[n]) return SUBJ_EN[n]; return n; };
const KIND_RE = { theory: /نظري|theor/i, practical: /عملي|practical|\blab\b/i, review: /مراجع|revision|review/i }, KIND_TITLE = { theory: 'القسم النظري', practical: 'القسم العملي', review: 'قسم المراجعه' };
function pickParent(c, kind) {
  const tops = (c.sections || []).filter(s => !s.parentSectionId);
  const hit = tops.find(s => KIND_RE[kind].test(s.title)); if (hit) return { parent: hit };
  const headed = tops.some(s => Object.values(KIND_RE).some(re => re.test(s.title)) && (c.sections || []).some(x => x.parentSectionId === s.id));
  return headed ? { create: KIND_TITLE[kind] } : { parent: null }; // flat course: subjects at the top level
}
// v2.46.15 «Anatomy Rev», «Biochemistry revision», «قسم مراجعه anatomy» → the subject itself (anatomy): the folder of the main subject
const PART_WORDS = /\b(rev|revs|revision|revisions|review|reviews|revesion|theory|theoretical|practical|lab|part|section)\b|(^|\s)(ال)?(قسم|مراجعة|مراجعه|مراجعات|نظري|النظري|عملي|العملي)(?=\s|$)/giu;
const baseSubj = s => { const n = norm(s).replace(PART_WORDS, ' ').replace(/\s+/g, ' ').trim(); return n ? canon(n) : ''; };
function findSubject(c, parentId, subject) {
  const xs = (c.sections || []).filter(s => (s.parentSectionId || null) === (parentId || null)), n = canon(subject);
  const ex = xs.find(s => canon(s.title) === n); if (ex) return ex; // exact (after language/emoji folding) first: never a «close enough» subject
  const b = baseSubj(subject); return b ? xs.find(s => baseSubj(s.title) === b) || null : null; // then the same subject without «Rev / مراجعة / قسم …»
}
function subjectSections(c) {
  const secs = c.sections || [], tops = secs.filter(s => !s.parentSectionId), heads = tops.filter(s => Object.values(KIND_RE).some(re => re.test(s.title)));
  const kids = secs.filter(s => s.parentSectionId), headed = heads.some(h => kids.some(k => k.parentSectionId === h.id));
  return headed ? kids.filter(k => heads.some(h => h.id === k.parentSectionId)) : tops.filter(t => !heads.includes(t));
}
const cleanName = s => String(s || '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').replace(/\s+/g, ' ').trim();
// a course share link (or its id / slug) → the course
function courseFromLink(link, list) {
  const t = String(link || '').trim(); if (!t) return null;
  const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(t); if (uuid) return list.find(c => c.id.toLowerCase() === uuid[0].toLowerCase()) || null;
  let parts = []; try { const u = new URL(/^https?:/i.test(t) ? t : 'https://x/' + t); parts = [...u.pathname.split('/'), ...u.searchParams.values()]; } catch { parts = [t]; }
  parts = parts.map(x => decodeURIComponent(x || '').trim().toLowerCase()).filter(Boolean);
  for (const p of parts.reverse()) { const c = list.find(x => x.slug && x.slug.toLowerCase() === p); if (c) return c; }
  return null;
}
const idOf = r => r && (r.id || (r.section && r.section.id) || (r.data && r.data.id) || (r.content && r.content.id));
async function ensureSection(courseId, kind, subject) {
  let c = await course(courseId); if (!c) throw err('الكورس مش موجود على نيرديو');
  let { parent, create } = pickParent(c, kind);
  if (create) { const r = await change('post:courses/dashboard/[courseId]', { courseId }, { title: create, parentSectionId: null }); c = await course(courseId); parent = (c.sections || []).find(s => s.id === idOf(r)) || (c.sections || []).find(s => !s.parentSectionId && KIND_RE[kind].test(s.title)); }
  let sec = findSubject(c, parent && parent.id, subject);
  if (!sec) { const r = await change('post:courses/dashboard/[courseId]', { courseId }, { title: subject, parentSectionId: parent ? parent.id : null }); c = await course(courseId); sec = (c.sections || []).find(s => s.id === idOf(r)) || findSubject(c, parent && parent.id, subject); }
  if (!sec) throw err('مقدرتش أعمل قسم المادة على نيرديو');
  return { course: c, section: sec, parent };
}

// v2.46.14 where a lecture goes: straight into its part (نظري / عملي / مراجعة) under the last lecture, the way the team uploads.
// A subject folder is used only when the team already uses it (it has something inside). Never a new subject folder.
async function placeSection(courseId, kind, subject) {
  let c = await course(courseId); if (!c) throw err('الكورس مش موجود على نيرديو');
  let { parent, create } = pickParent(c, kind);
  if (create) { const r = await change('post:courses/dashboard/[courseId]', { courseId }, { title: create, parentSectionId: null }); c = await course(courseId); parent = (c.sections || []).find(s => s.id === idOf(r)) || (c.sections || []).find(s => !s.parentSectionId && KIND_RE[kind].test(s.title)); }
  const secs = c.sections || [], used = s => !!s && ((s.content || []).length > 0 || (s.quizzes || []).length > 0 || secs.some(x => x.parentSectionId === s.id));
  const sub = subject ? findSubject(c, parent && parent.id, subject) : null;
  if (sub && used(sub)) return { course: c, section: sub, parent };
  if (parent) return { course: c, section: parent, parent };
  if (sub) return { course: c, section: sub, parent: null };
  const tops = secs.filter(s => !s.parentSectionId).sort((a, b) => (b.content || []).length - (a.content || []).length); // a flat course with no parts: its busiest section
  if (tops.length && used(tops[0])) return { course: c, section: tops[0], parent: null };
  return ensureSection(courseId, kind, subject || 'Lectures'); // an empty course: the old way
}

/* ---------------- moving the bytes (server to server) ---------------- */
function putFile(url, file, mime, headers = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url), mod = u.protocol === 'http:' ? require('node:http') : require('node:https'), size = fs.statSync(file).size;
    const req = mod.request(u, { method: 'PUT', headers: { 'content-type': mime, 'content-length': size, ...headers }, timeout: 30 * 60e3 }, res => { let b = ''; res.on('data', d => (b += d)); res.on('end', () => (res.statusCode < 300 ? resolve(true) : reject(err(`رفع الملف لنيرديو فشل (${res.statusCode})`, 502)))); });
    req.on('error', reject); req.on('timeout', () => req.destroy(err('رفع الملف خد وقت أكتر من اللازم', 504)));
    fs.createReadStream(file).pipe(req);
  });
}
async function postForm(url, fields, file, mime, name) {
  const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.append(k, v); fd.append('file', new Blob([fs.readFileSync(file)], { type: mime }), name);
  const r = await fetch(url, { method: 'POST', body: fd, signal: AbortSignal.timeout(30 * 60e3) }); if (!r.ok) throw err(`رفع الملف لنيرديو فشل (${r.status})`, 502); return true;
}
// a Telegram file → a temp file on disk. Works with the cloud Bot API (≤ 20 MB) and the local Bot API server (≤ 2 GB).
async function tgToFile(fileId, ext) {
  const bot = require('./bot'), f = await bot.call('getFile', { file_id: fileId });
  if (!f || !f.file_path) throw err('تليجرام مش مديني الملف. لو الفيديو أكبر من 20 ميجا لازم سيرفر تليجرام المحلي يكون شغال (TG_API)', 413);
  const tmp = path.join(os.tmpdir(), `nx-${crypto.randomBytes(6).toString('hex')}${ext}`);
  if (path.isAbsolute(f.file_path)) { if (!fs.existsSync(f.file_path)) throw err('سيرفر تليجرام المحلي شغال بس ملفاته مش متوصلة بالسيستم (الـ volume بتاع tgapi)', 500); fs.copyFileSync(f.file_path, tmp); return tmp; } // local Bot API (--local)
  const url = await bot.getFileUrl(fileId);
  const r = await fetch(url, { signal: AbortSignal.timeout(30 * 60e3) }); if (!r.ok || !r.body) throw err('مقدرتش أنزّل الملف من تليجرام', 502);
  const { Readable } = require('node:stream'), { pipeline } = require('node:stream/promises'); await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(tmp)); return tmp;
}
async function uploadContent({ courseId, sectionId, title, type, file, mime, filename, shareable }) {
  const p = await change('post:courses/[courseId]/sections/[sectionId]/uploads', { courseId, sectionId }, { filename, contentType: mime });
  const u = p && (p.uploadUrl || p.url || p.presignedUrl || p.signedUrl || (p.upload && (p.upload.url || p.upload.uploadUrl)));
  const key = p && (p.key || p.objectKey || p.fileKey || (p.upload && p.upload.key) || (p.fields && p.fields.key));
  if (!u || !key) throw err('نيرديو مادانيش لينك الرفع', 502);
  if (p.fields && typeof p.fields === 'object') await postForm(u, p.fields, file, mime, filename); else await putFile(u, file, mime, p.headers || {});
  const size = fs.statSync(file).size;
  const c = await change('post:sections/[id]/contents', { id: sectionId }, { title, type, key, isHidden: false, hideUntilProcessed: true, fileSize: size, ...(type === 'PDF' ? { isShareable: !!shareable } : {}) });
  return idOf(c) || true;
}
module.exports = { baseSubj, canon, cleanName, subjectSections, courseFromLink, KIND_TITLE, KIND_RE, mcpUrl, redirectUri, connected, start, finish, token, disconnect, tool, read, change, identity, courses, course, ensureSection, placeSection, uploadContent, tgToFile, putFile, norm, pickParent, findSubject, _reset: () => { sess = null; } };
