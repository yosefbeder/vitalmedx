'use strict';
// v2.15 routes: بنك الجامعات (main owner) + عدد محاضرات الموديولات (academy staff) + خانة Claude (main owner)
const D = require('./db');
const L = require('./logic');
const U = require('./unis');
const CL = require('./claude');
const { fail } = require('./actions');
const str = (v, max = 4000) => (v == null ? null : String(v).trim().slice(0, max));
const day = v => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);

module.exports = function register(route, { PDF }) {
  const own = u => { if (!u.owner_id) fail(403, 'الأدمن الرئيسي بس'); };
  const acad = id => { const a = D.academy(Number(id)); if (!a) fail(400, 'اختار الأكاديمية'); return a; };

  /* ---------- بنك الجامعات ---------- */
  route('GET', '/api/unibank', async ({ u, q }) => { own(u); return { academies: D.academies().map(a => ({ id: a.id, name: a.name })), data: U.overview(day(q.from), day(q.to)), imports: U.all('SELECT id, aid, file, account, courses, students, payments, new_payments, by, at FROM uni_imports ORDER BY id DESC LIMIT 20') }; });
  route('POST', '/api/unibank/import', async ({ u, body, files }) => {
    own(u); const a = acad(body.aid), f = files.file || fail(400, 'ارفع ملف الإكسل');
    if (!/\.xlsx$/i.test(f.name || '')) fail(400, 'الملف لازم يكون .xlsx زي ما بينزل من نيرديو');
    try { return U.importFile(a.id, f.buf, f.name, u.name, str(body.account, 200)); } catch (e) { fail(e.status || 400, e.message); }
  });
  route('GET', '/api/unibank/:aid/courses', async ({ u, p }) => {
    own(u); const a = acad(p.aid);
    const cs = U.all('SELECT c.key, c.name, c.account, c.currency, c.subs, m.university_id, m.batch_id, m.module, m.module_id, m.ignore, m.lectures, m.auto FROM uni_courses c LEFT JOIN uni_map m ON m.key=c.key WHERE c.aid=? ORDER BY (COALESCE(m.ignore,0)=0 AND (m.university_id IS NULL OR m.auto=1)) DESC, c.subs DESC', a.id);
    const bs = U.batchesOf(a.id).filter(b => b.active);
    return { courses: cs, universities: U.unisOf(a.id), batches: bs.map(b => ({ id: b.id, code: b.code, year: b.year, university_id: b.university_id, modules: U.batchModules(a.id, b.id).map(m => ({ id: m.id, name: m.name, code: m.code })) })) };
  });
  route('PUT', '/api/unibank/map', async ({ u, body }) => {
    own(u); const rows = Array.isArray(body.rows) ? body.rows : [body]; let n = 0;
    for (const r of rows) {
      const c = U.one('SELECT * FROM uni_courses WHERE key=?', String(r.key)); if (!c) continue;
      const uid = r.university_id ? Number(r.university_id) : null, bid = r.batch_id ? Number(r.batch_id) : null;
      if (uid && !U.unisOf(c.aid).some(x => x.id === uid)) fail(400, 'الجامعة مش في الأكاديمية دي');
      if (bid && !U.batchesOf(c.aid).some(b => b.id === bid && (!uid || b.university_id === uid))) fail(400, 'الدفعة مش تبع الجامعة دي');
      let mid = r.module_id ? Number(r.module_id) : null; if (mid && !(bid && U.batchModules(c.aid, bid).some(m => m.id === mid))) fail(400, 'الموديول مش تبع الدفعة دي'); if (!mid && bid && r.module_id === undefined) mid = U.guessModule(c.aid, bid, c.name);
      U.run(`INSERT INTO uni_map(key,university_id,batch_id,module,module_id,ignore,auto) VALUES(?,?,?,?,?,?,0) ON CONFLICT(key) DO UPDATE SET university_id=excluded.university_id, batch_id=excluded.batch_id, module=excluded.module, module_id=excluded.module_id, ignore=excluded.ignore, auto=0`,
        c.key, uid, bid, str(r.module, 30) || U.modOf(c.name), mid, r.ignore ? 1 : 0); n++;
    }
    return { ok: true, n };
  });
  route('PUT', '/api/unibank/meta', async ({ u, body }) => {
    own(u); const a = acad(body.aid), uid = Number(body.university_id); if (!U.unisOf(a.id).some(x => x.id === uid)) fail(400, 'الجامعة مش موجودة');
    const cur = U.one('SELECT * FROM uni_meta WHERE aid=? AND university_id=?', a.id, uid) || {};
    const v = k => (k in body ? body[k] : cur[k]);
    const cost = v('cost') === '' || v('cost') == null ? null : Number(v('cost')); if (cost != null && !(cost >= 0)) fail(400, 'التكلفة رقم');
    const rm = v('risk_manual') ? 1 : 0, rr = str(v('risk_reason'), 500); if (rm && !rr) fail(400, 'اكتب سبب الخطر');
    U.run('INSERT INTO uni_meta(aid,university_id,cost,risk_manual,risk_reason,note) VALUES(?,?,?,?,?,?) ON CONFLICT(aid,university_id) DO UPDATE SET cost=excluded.cost, risk_manual=excluded.risk_manual, risk_reason=excluded.risk_reason, note=excluded.note', a.id, uid, cost, rm, rr, str(v('note'), 1000));
    return { ok: true };
  });
  route('DELETE', '/api/unibank/accounts/:account', async ({ u, p }) => { own(u); U.run('DELETE FROM uni_accounts WHERE account=?', decodeURIComponent(p.account)); return { ok: true }; });

  /* ---------- عدد محاضرات كل موديول: ماسك الدفعة / خدمة العملاء / المشرف / الأدمن ---------- */
  const myBatches = u => { if (['admin', 'cs'].includes(u.role)) return null; return D.all(`SELECT id FROM batches WHERE ${u.role === 'supervisor' ? 'supervisor_id' : 'coordinator_id'}=?`, u.id).map(r => r.id); };
  route('GET', '/api/modules', async ({ u }) => { // v2.46.11 every module of the academy, with its batch, dates, state, Nerdio course, exams, lectures and subscribers
    if (!['admin', 'cs', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); return require('./modules').allModules(u); });
  route('GET', '/api/uni-modules', async ({ u }) => {
    if (!['admin', 'cs', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح');
    const ids = myBatches(u), bs = Object.fromEntries(D.all('SELECT b.id, b.code, b.year, un.name uni FROM batches b JOIN universities un ON un.id=b.university_id').map(b => [b.id, b]));
    return U.all('SELECT c.key, c.name, m.batch_id, m.module, m.lectures, m.lectures_by FROM uni_courses c JOIN uni_map m ON m.key=c.key WHERE c.aid=? AND m.batch_id IS NOT NULL AND m.ignore=0 ORDER BY m.batch_id, m.module', D.aid())
      .filter(r => !ids || ids.includes(r.batch_id)).map(r => ({ ...r, batch: bs[r.batch_id] ? `${bs[r.batch_id].uni} ${bs[r.batch_id].year} (${bs[r.batch_id].code})` : '' }));
  });
  route('PUT', '/api/uni-modules', async ({ u, body }) => {
    if (!['admin', 'cs', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح');
    const m = U.one('SELECT c.aid, m.* FROM uni_courses c JOIN uni_map m ON m.key=c.key WHERE c.key=?', String(body.key)); if (!m || m.aid !== D.aid()) fail(404, 'الموديول مش موجود');
    const ids = myBatches(u); if (ids && !ids.includes(m.batch_id)) fail(403, 'الدفعة دي مش عندك');
    const n = body.lectures === '' || body.lectures == null ? null : Number.parseInt(L.toEn(body.lectures), 10); if (n != null && !(n >= 0 && n <= 500)) fail(400, 'اكتب عدد صحيح');
    U.run('UPDATE uni_map SET lectures=?, lectures_by=? WHERE key=?', n, u.name, m.key); return { ok: true };
  });

  /* ---------- خانة Claude ---------- */
  const parts = q => String(q.parts || '').split(',').filter(k => k in CL.PARTS);
  route('GET', '/api/claude/meta', async ({ u }) => { own(u); return { parts: CL.PARTS, ai: CL.enabled(), threads: CL.all('SELECT id, title, from_day, to_day, created_at, updated_at FROM claude_threads WHERE owner_id=? ORDER BY updated_at DESC LIMIT 50', u.owner_id), briefs: CL.all('SELECT day, text, ai FROM claude_briefs ORDER BY day DESC LIMIT 30') }; });
  route('GET', '/api/claude/report', async ({ u, q }) => { own(u); return { text: CL.buildReport({ from: day(q.from), to: day(q.to), parts: parts(q) }) }; });
  route('GET', '/api/claude/report.txt', async ({ u, q, res }) => { own(u); const t = CL.buildReport({ from: day(q.from), to: day(q.to), parts: parts(q) }); res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': `attachment; filename="claude-report-${day(q.to) || 'all'}.txt"` }); res.end('\ufeff' + t); });
  route('GET', '/api/claude/report.pdf', async ({ u, q, res }) => {
    own(u); const f = day(q.from), t = day(q.to), buf = PDF.textPdf(`تقرير شامل · ${f || 'من الأول'} → ${t || L.dayStr()}`, CL.buildReport({ from: f, to: t, parts: parts(q) }));
    res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="report-${f || 'all'}-${t || L.dayStr()}.pdf"`, 'cache-control': 'no-store' }); res.end(buf);
  });
  route('GET', '/api/claude/threads/:id', async ({ u, p }) => { own(u); const th = CL.one('SELECT id, title, from_day, to_day, parts FROM claude_threads WHERE id=? AND owner_id=?', Number(p.id), u.owner_id) || fail(404, 'مش موجود'); return { ...th, msgs: CL.all('SELECT role, content, at FROM claude_msgs WHERE thread_id=? ORDER BY id', th.id) }; });
  route('POST', '/api/claude/chat', async ({ u, body }) => { own(u); const m = str(body.message, 8000) || fail(400, 'اكتب سؤالك'); return CL.chat(u.owner_id, { thread_id: Number(body.thread_id) || null, message: m, from: day(body.from), to: day(body.to), parts: Array.isArray(body.parts) ? body.parts.filter(k => k in CL.PARTS) : [] }); });
  route('DELETE', '/api/claude/threads/:id', async ({ u, p }) => { own(u); CL.run('DELETE FROM claude_msgs WHERE thread_id IN (SELECT id FROM claude_threads WHERE id=? AND owner_id=?)', Number(p.id), u.owner_id); CL.run('DELETE FROM claude_threads WHERE id=? AND owner_id=?', Number(p.id), u.owner_id); return { ok: true }; });
  route('POST', '/api/claude/brief', async ({ u, body }) => { own(u); return { text: await CL.dailyBrief(true, !!(body && body.ai)) }; });
};
