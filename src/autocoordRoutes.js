'use strict';
// v2.32 routes for «المنسق الذكي» (AI coordinator) + student services
const D = require('./db');
const L = require('./logic');
const AC = require('./autocoord');
const { fail } = require('./actions');
const { one, all, run } = D;
const str = (v, n = 200) => (v == null ? '' : String(v).trim().slice(0, n));
const int = v => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : null);

module.exports = function register(route) {
  const staff = u => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); };
  const boss = u => { if (!['admin', 'supervisor'].includes(u.role)) fail(403, 'للأدمن والمشرف بس'); };
  const canB = (u, bid) => { const ids = L.batchIds(u); if (ids && !ids.includes(Number(bid))) fail(403, 'الدفعة دي مش بتاعتك'); const b = AC.batch(bid); if (!b) fail(404, 'الدفعة مش موجودة'); return b; };
  const wrap = async fn => { try { return await fn(); } catch (e) { if (e.status) { try { fail(e.status, e.message); } catch (h) { if (e.need_sure) h.need_sure = true; if (e.need_reason) h.need_reason = true; throw h; } } throw e; } }; // v2.50 «متأكد؟» / «اكتب المشكلة» reach the page

  // v2.41 the supervisor/admin removes a subject added to a batch by mistake (its doctors list + module links; old lectures stay)
  route('DELETE', '/api/ac/batch-subjects/:bid/:sid', async ({ u, p }) => { boss(u); const bid = int(p.bid), sid = int(p.sid); const ids = L.batchIds(u); if (ids && !ids.includes(bid)) fail(403, 'مش مسموح'); AC.ensure();
    return AC.removeSubject(u, bid, sid); });
  route('GET', '/api/ac/overview', async ({ u }) => {
    staff(u); AC.ensure(); const ids = L.batchIds(u);
    const bs = all(`SELECT b.id, b.code, b.year, b.auto, b.auto_ok, b.chan_id, b.pub_chan_id, b.supervisor_id, un.name uni FROM batches b JOIN universities un ON un.id=b.university_id WHERE b.active=1${ids ? ` AND b.id IN (${(ids.length ? ids : [0]).join(',')})` : ''} ORDER BY un.name, b.year`);
    let modSubj = []; try { require('./modules').ensure(); modSubj = all('SELECT DISTINCT m.batch_id, ms.subject_id FROM module_subjects ms JOIN modules m ON m.id=ms.module_id'); } catch {}
    const used = all('SELECT DISTINCT batch_id, subject_id FROM lectures WHERE subject_id IS NOT NULL');
    const c = AC.cfg();
    return {
      disputes: (() => { try { return require('./cdisp').list(u); } catch { return []; } })(), // v2.53 «⚖️ مين صح؟»
      cfg: u.role === 'admin' ? { ...c, auto_ok: AC.setting ? AC.setting('ac_auto_ok') === '1' : false } : { video_auto: c.video_auto, auto_ok: AC.setting ? AC.setting('ac_auto_ok') === '1' : false }, ai: require('./claude').enabled(), can_decide: ['admin', 'supervisor'].includes(u.role), can_review: u.role === 'coordinator', /* v2.46.5 the batch follower takes the decisions of his batches (القرارات) */
      batches: bs.map(b => { const hid = new Set(AC.hiddenSubjects(b.id)); return { ...b, mapping: AC.mapping(b.id), subjects: [...new Set([...modSubj, ...used].filter(x => x.batch_id === b.id && !hid.has(x.subject_id)).map(x => x.subject_id))] }; }),
      subjects: all('SELECT id, name FROM subjects WHERE active=1 ORDER BY name'),
      /* v2.46.25 the subject's general order (subjects page): used when a batch has no list of its own */
      subj_docs: (() => { const m = {}; try { all("SELECT ds.subject_id sid, u.name FROM doctor_subjects ds JOIN users u ON u.id=ds.doctor_id WHERE ds.status='approved' AND u.active=1 AND u.role='doctor' ORDER BY ds.subject_id, COALESCE(ds.rank, 999), u.name").forEach(x => (m[x.sid] = m[x.sid] || []).push(x.name)); } catch {} return m; })(),
      doctors: all("SELECT u.id, u.name FROM users u WHERE u.role='doctor' AND u.active=1 ORDER BY u.name"),
      modules: (() => { try { return all(`SELECT id, batch_id, name, status, chan_id FROM modules${ids ? ` WHERE batch_id IN (${(ids.length ? ids : [0]).join(',')})` : ''} ORDER BY batch_id, ord, id`); } catch { return []; } })(),
      pending: AC.pending(u), history: AC.history(u),
    };
  });
  route('PATCH', '/api/ac/batches/:id', async ({ u, p: params, body }) => {
    boss(u); const b = canB(u, int(params.id));
    if (body.auto !== undefined) run('UPDATE batches SET auto=? WHERE id=?', body.auto ? 1 : 0, b.id);
    if (body.auto_ok !== undefined) run('UPDATE batches SET auto_ok=? WHERE id=?', body.auto_ok ? null : 0, b.id); // v2.46.6 off for this batch only
    if (body.chan_id !== undefined) { const c = String(body.chan_id || '').trim(); if (c && !/^(-?\d{5,20}|@[A-Za-z0-9_]{4,64})$/.test(c)) fail(400, 'رقم القناة لازم يبدأ بـ -100 أو يكون @اسم_القناة'); run('UPDATE batches SET chan_id=? WHERE id=?', c || null, b.id); }
    D.audit(u.id, 'ac_batch', { batch: b.id, auto: body.auto, chan: body.chan_id !== undefined }); return AC.batch(b.id);
  });
  route('POST', '/api/ac/batches/:id/test-channel', async ({ u, p: params }) => {
    boss(u); const b = canB(u, int(params.id)); if (!b.chan_id) fail(400, 'اكتب رقم القناة الأول');
    const r = await require('./bot').send(b.chan_id, '🧪 تجربة من المنسق الذكي: القناة شغالة ✓'); if (!r) fail(400, 'مقدرتش أبعت. اتأكد إن بوت الفريق أدمن في القناة وإن الرقم صح.'); return { ok: true };
  });
  route('PUT', '/api/ac/batches/:id/map', async ({ u, p: params, body }) => {
    boss(u); const b = canB(u, int(params.id)), sid = int(body.subject_id); if (!sid || !one('SELECT 1 FROM subjects WHERE id=?', sid)) fail(400, 'اختار المادة');
    const docs = (Array.isArray(body.doctors) ? body.doctors : []).map(Number).filter(d => one("SELECT 1 FROM users WHERE id=? AND role='doctor'", d));
    D.audit(u.id, 'ac_map', { batch: b.id, subject: sid, doctors: docs }); return AC.setMapping(b.id, sid, docs);
  });
  // v2.46.6 «✅ اتعتمدت تلقائي»: what was approved by itself, the follower checks it
  route('GET', '/api/autook', async ({ u, q }) => { staff(u); AC.ensure(); if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); const ids = L.batchIds(u), all0 = (q && q.all) === '1';
    const rows = all(`SELECT l.id, l.name, l.batch_id, l.type, l.auto_ok_at, l.auto_ok_what, l.auto_chk_at, l.auto_chk_by, l.auto_prob, l.video_at, l.q_at, l.no_q, l.uploaded_at, l.sent_at, b.code, d.name doctor, c.name chk FROM lectures l JOIN batches b ON b.id=l.batch_id LEFT JOIN users d ON d.id=l.doctor_id LEFT JOIN users c ON c.id=l.auto_chk_by WHERE l.auto_ok_at IS NOT NULL${ids ? ` AND l.batch_id IN (${(ids.length ? ids : [0]).join(',')})` : ''}${all0 ? ' AND l.auto_ok_at>' + (Date.now() - 30 * 864e5) : ' AND (l.auto_chk_at IS NULL OR l.auto_ok_at>' + (Date.now() - 864e5) + ')'} ORDER BY (l.auto_chk_at IS NOT NULL), l.auto_ok_at DESC LIMIT 300`);
    return { rows, on: AC.setting ? AC.setting('ac_auto_ok') === '1' : false, waiting: rows.filter(r => !r.auto_chk_at).length }; });
  route('POST', '/api/autook/:id/check', async ({ u, p }) => { staff(u); if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); return wrap(() => AC.autoCheck(u, int(p.id))); });
  route('POST', '/api/autook/:id/problem', async ({ u, p, body }) => { staff(u); if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); return wrap(() => AC.autoProblem(u, int(p.id), body && body.note)); });
  route('PUT', '/api/ac/config', async ({ u, body }) => {
    if (u.role !== 'admin') fail(403, 'للأدمن بس');
    if (body.rules !== undefined) AC.set('ac_rules', String(body.rules || '').trim().slice(0, 4000) || AC.DEF_RULES);
    if (body.video_auto !== undefined) AC.set('ac_video_auto', body.video_auto ? '1' : '0');
    if (body.auto_ok !== undefined) AC.set('ac_auto_ok', body.auto_ok ? '1' : '0'); // v2.46.6 «الاعتماد التلقائي بعد التسليم»
    if (body.clean_terms !== undefined) { AC.set('clean_terms', String(body.clean_terms || '').slice(0, 4000)); require('./clean').resetCache(); }
    for (const k of ['rev_days', 'rev_before', 'gap_days']) if (body[k] !== undefined) { const n = int(body[k]); if (n == null || n < 1 || n > 60) fail(400, 'رقم الأيام لازم من 1 لـ 60'); AC.set('ac_' + k, n); }
    D.audit(u.id, 'ac_config'); return AC.cfg();
  });
  route('POST', '/api/ac/disputes/:id', async ({ u, p: params, body }) => { staff(u); return wrap(() => require('./cdisp').judge(u, int(params.id), int(body.who))); }); // v2.53 «⚖️ مين صح؟»
  route('POST', '/api/ac/jobs/:id', async ({ u, p: params, body }) => {
    staff(u); AC.ensure(); // v2.40 the batch follower decides the first look / review when the settings say so (decide() checks)
    const j = one('SELECT * FROM ac_jobs WHERE id=?', int(params.id)) || fail(404, 'مش موجود');
    return wrap(() => AC.decide(u, j, String(body.action || ''), { doctor_id: int(body.doctor_id), note: body.note, reason: typeof body.reason === 'string' ? body.reason.slice(0, 500) : undefined, i: body.i != null ? int(body.i) : undefined, price: body.price != null && body.price !== '' ? Number(body.price) : undefined, subject_id: int(body.subject_id) || undefined, module_id: int(body.module_id) || undefined, type: typeof body.type === 'string' ? body.type : undefined, section_id: typeof body.section_id === 'string' && body.section_id ? body.section_id.slice(0, 80) : undefined, place_skip: !!body.place_skip, sure: body.sure === true || body.sure === 1 || body.sure === '1' })); // v2.46.24 the clone's place · v2.50 «متأكد؟» after the check found something
  });
  // v2.34 the file before / after cleaning, and the supervisor's own edited copy
  route('GET', '/api/ac/jobs/:id/file', async ({ u, p, q, res }) => {
    staff(u); AC.ensure(); const j = one('SELECT * FROM ac_jobs WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); if (!(u.role === 'supervisor' && AC.canDecide(u, j))) canB(u, j.batch_id); // v2.50 the other supervisor an escalated file went to opens it too
    const f = one('SELECT * FROM lfiles WHERE id=?', j.lfile_id) || fail(404, 'الملف مش موجود'), fs = require('node:fs');
    let buf = null, name = f.file_name || 'file', mime = f.mime || 'application/octet-stream';
    let gd = null; try { gd = JSON.parse(j.data || '{}').guide_id; } catch { /* */ } const gg = q.which === 'guide' && gd ? require('./guide').get(gd) : null;
    const dO = gg && require('./guide').docOut(gg, f.clean_title || f.title); if (dO) { buf = dO.buf; name = dO.name; mime = dO.mime; } else if (q.which === 'clean' && f.clean_path && fs.existsSync(f.clean_path)) { buf = fs.readFileSync(f.clean_path); name = f.clean_name || name; mime = f.clean_mime || mime; } else buf = await require('./leaders').fileBuf(f);
    if (!buf) fail(404, 'الملف مش متاح'); res.writeHead(200, { 'content-type': mime, 'content-disposition': `attachment; filename="file"; filename*=UTF-8''${encodeURIComponent(name)}`, 'cache-control': 'no-store' }); res.end(buf);
  });
  route('POST', '/api/ac/jobs/:id/file', async ({ u, p, files }) => {
    boss(u); AC.ensure(); const j = one('SELECT * FROM ac_jobs WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); canB(u, j.batch_id); if (j.kind !== 'clean' || j.status !== 'pending') fail(400, 'الملف ده مش مستني مراجعة');
    const fl = files.file || fail(400, 'اختار الملف'), path = require('node:path'), fs = require('node:fs'), dir = path.join(D.DATA_DIR, 'clean'); fs.mkdirSync(dir, { recursive: true });
    const ext = (String(fl.name || '').split('.').pop() || 'bin').replace(/[^\w]/g, '').slice(0, 8) || 'bin', fp = path.join(dir, `a${D.aid()}-f${j.lfile_id}-sup-${Date.now()}.${ext}`); fs.writeFileSync(fp, fl.buf);
    run('UPDATE lfiles SET clean_path=?, clean_name=?, clean_mime=? WHERE id=?', fp, require('./clean').cleanTitle(String(fl.name || 'file').replace(/\.[^.]+$/, '')) + '.' + ext, fl.mime || null, j.lfile_id);
    const d = JSON.parse(j.data || '{}'); (d.report ||= []).push(`المشرف ${u.name} رفع نسخة متعدلة بإيده`); run('UPDATE ac_jobs SET data=? WHERE id=?', JSON.stringify(d), j.id); return { ok: true };
  });
  route('GET', '/api/ac/candidates', async ({ u, q }) => { boss(u); const b = canB(u, int(q.batch_id)); const r = AC.candidates(b.id, int(q.subject_id)); return [r.main, ...r.rest].filter(Boolean).map(x => ({ id: x.id, name: x.name, ok: x.ok, main: x === r.main, role: x.role || null, why: x.ok ? '' : (x.avail.leave ? 'إجازة' : x.avail.suspended ? 'متعلّق' : 'ريته خلص'), open: x.avail.open, today: x.avail.today, cap: x.avail.cap })); });

  // student services
  route('GET', '/api/ac/bank', async ({ u, q }) => { staff(u); const b = canB(u, int(q.batch_id)); return AC.bank(b.id, int(q.module_id)); });
  route('POST', '/api/ac/bank/send', async ({ u, body }) => { staff(u); const b = canB(u, int(body.batch_id)); if (body.to === 'chan') boss(u); return wrap(() => AC.sendBank(u, b.id, int(body.module_id), body.what === 'all' ? 'all' : 'q', body.to === 'chan' ? 'chan' : 'me')); });
  route('POST', '/api/ac/summary/:id', async ({ u, p: params }) => { staff(u); const l = one('SELECT batch_id FROM lectures WHERE id=?', int(params.id)) || fail(404, 'مش موجودة'); canB(u, l.batch_id); const a = D.aid(); const pr = D.withAcademy(a, () => AC.summarize(int(params.id))); pr.catch(() => null); const r = await wrap(() => Promise.race([pr, new Promise(ok => setTimeout(() => ok(null), 25e3))])); if (r) return r; return { started: true, msg: 'الدليل بيتعمل (بياخد دقايق). افتحه كمان شوية' }; });
  route('GET', '/api/ac/summary/:id', async ({ u, p: params }) => { staff(u); AC.ensure(); const l = one('SELECT id, name, batch_id, ai_sum, sum_path FROM lectures WHERE id=?', int(params.id)) || fail(404, 'مش موجودة'); canB(u, l.batch_id); return { id: l.id, name: l.name, summary: l.ai_sum ? AC.summaryText(l.ai_sum) : null, pdf: !!l.sum_path }; });
  route('GET', '/api/ac/summary/:id/pdf', async ({ u, p: params, res }) => {
    staff(u); AC.ensure(); const l = one('SELECT id, name, batch_id, sum_path FROM lectures WHERE id=?', int(params.id)) || fail(404, 'مش موجودة'); canB(u, l.batch_id); const fs = require('node:fs');
    if (!l.sum_path || !fs.existsSync(l.sum_path)) fail(404, 'اعمل الملخص الأول'); res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="summary.pdf"; filename*=UTF-8''${encodeURIComponent(require('./clean').cleanTitle(l.name) + ' - summary.pdf')}`, 'cache-control': 'no-store' }); res.end(fs.readFileSync(l.sum_path));
  });
  route('POST', '/api/ac/summary/:id/send', async ({ u, p: params, body }) => {
    staff(u); AC.ensure(); const l = one('SELECT id, name, batch_id, module_id, sum_path FROM lectures WHERE id=?', int(params.id)) || fail(404, 'مش موجودة'); const b = canB(u, l.batch_id), fs = require('node:fs'); if (!l.sum_path || !fs.existsSync(l.sum_path)) fail(400, 'اعمل الملخص الأول');
    const chat = body.to === 'chan' ? (boss(u), AC.privChan(l)) : (one('SELECT tg_id FROM users WHERE id=?', u.id) || {}).tg_id; if (!chat) fail(400, body.to === 'chan' ? 'اكتب رقم القناة الخاصة للموديول أو الدفعة الأول' : 'اربط حسابك بالبوت الأول');
    await require('./bot').sendFile('sendDocument', 'document', chat, fs.readFileSync(l.sum_path), `${require('./clean').cleanTitle(l.name).replace(/[^\w\- ]+/g, '').slice(0, 60) || 'lecture'} - summary.pdf`, `📒 ملخص: ${require('./clean').cleanTitle(l.name)}`, 'application/pdf'); return { ok: true };
  });
  // v2.39 «دليل المحاضرة» per lecture: status, make it (in the background: it takes minutes), the two copies, mistakes, edits
  const G = require('./guide'), busy = new Map();
  const lecOf = (u, id) => { staff(u); AC.ensure(); const l = one('SELECT * FROM lectures WHERE id=?', int(id)) || fail(404, 'المحاضرة مش موجودة'); canB(u, l.batch_id); return l; };
  const slidesCount = async l => { const fs = require('node:fs'); if (!(l.lec_path && fs.existsSync(l.lec_path))) return null; try { const buf = fs.readFileSync(l.lec_path); if (buf.slice(0, 4).toString() !== '%PDF') return null; const os = require('node:os'), path = require('node:path'), f = path.join(os.tmpdir(), `vmx-cnt-${l.id}.pdf`); fs.writeFileSync(f, buf); const out = await new Promise(ok => require('node:child_process').execFile('pdfinfo', [f], (e, o) => ok(e ? '' : o))); fs.unlinkSync(f); return Number((/Pages:\s+(\d+)/.exec(out) || [])[1]) || null; } catch { return null; } };
  route('GET', '/api/ac/guides/:id', async ({ u, p: params }) => {
    const l = lecOf(u, params.id), g = l.guide_id ? G.get(l.guide_id) : one('SELECT * FROM guides WHERE lecture_id=? ORDER BY id DESC', l.id), j = g && g.json ? JSON.parse(g.json) : null;
    const n = g && g.slides ? g.slides : await slidesCount(l), key = `${D.aid()}:${l.id}`;
    return { lecture: { id: l.id, name: l.name, delivered: !!l.video_at }, working: busy.has(key), error: !busy.has(key) && g && g.status === 'error' ? g.error : null,
      guide: g && g.status === 'done' ? { id: g.id, slides: g.slides, mcq: (j.mcqs || []).length, cases: (j.cases || []).length, cost: g.cost, reused: !!g.reused_from, json: u.role === 'coordinator' ? undefined : j } : null,
      big: g && g.status === 'big', batch: g && g.status === 'batch', can_batch: require('./claude').canBatch(), estimate: n ? (cf => G.estimate(n, cf.model, cf.mode === 'clean' ? 'full' : cf.mode, cf.qmodel))(G.cfgOf(l.batch_id)) : null, kind: g ? (g.kind || 'full') : G.modeOf(l.batch_id), cfg: G.cfgOf(l.batch_id), fixes: G.openFixes(l.id) };
  });
  route('POST', '/api/ac/guides/:id/build', async ({ u, p: params, body }) => {
    const l = lecOf(u, params.id), key = `${D.aid()}:${l.id}`; if (busy.has(key)) return { started: true };
    if (body && body.big && u.role !== 'admin') fail(403, 'الأدمن بس اللي يوافق على تكلفة الملف الكبير');
    if (body && body.model && !(u.role === 'admin' || u.role === 'supervisor')) fail(403, 'تغيير الموديل للمشرف والأدمن');
    { const g0 = AC.guideNow({ lecture_id: l.id }); if (g0) { if (!(body && String(body.reason || '').trim().length >= 3)) fail(409, AC.guideBusyMsg(g0)); if (g0.status !== 'done') fail(409, AC.guideBusyMsg(g0)); // v2.46.10 one guide per lecture; a second one: the reason (+ the supervisor)
      if (!['admin', 'supervisor'].includes(u.role)) return AC.guideAgain(u, { lecture_id: l.id }, body.reason); D.audit && D.audit(u.id, 'guide_again', { lecture_id: l.id, reason: String(body.reason).slice(0, 300) }); } }
    const a = D.aid(); busy.set(key, Date.now());
    D.withAcademy(a, () => AC.summarize(l.id, { again: !!(body && String(body.reason || '').trim().length >= 3), fresh: !!(body && (body.fresh || body.model)), bigOk: !!(body && body.big), batch: !!(body && body.batch), model: body && body.model ? String(body.model).slice(0, 60) : null })).catch(e => D.withAcademy(a, () => { try { require('./health').log('guide', `#${l.id}: ${e.message}`); } catch { /* */ } })).finally(() => busy.delete(key));
    return { started: true };
  });
  route('GET', '/api/ac/guides/:id/pdf', async ({ u, p: params, q, res }) => {
    const l = lecOf(u, params.id), g = l.guide_id && G.get(l.guide_id), fs = require('node:fs'); if (!g || g.status !== 'done') fail(404, 'الدليل لسه ماتعملش');
    const fp = q.copy === 'doctor' ? g.doc_path : g.pub_path; if (!fp || !fs.existsSync(fp)) fail(404, 'الملف مش موجود');
    res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="guide.pdf"; filename*=UTF-8''${encodeURIComponent(require('./clean').cleanTitle(l.name) + ' - Lecture Guide.pdf')}`, 'cache-control': 'no-store' }); res.end(fs.readFileSync(fp));
  });
  route('POST', '/api/ac/guides/:id/send', async ({ u, p: params, body }) => {
    const l = lecOf(u, params.id), g = l.guide_id && G.get(l.guide_id), fs = require('node:fs'); if (!g || g.status !== 'done') fail(400, 'اعمل الدليل الأول');
    const to = body.to === 'doctor' ? (one('SELECT tg_id FROM users WHERE id=?', l.doctor_id) || {}).tg_id : body.to === 'chan' ? (boss(u), AC.privChan(l)) : (one('SELECT tg_id FROM users WHERE id=?', u.id) || {}).tg_id;
    if (!to) fail(400, body.to === 'doctor' ? 'الدكتور مش رابط البوت' : body.to === 'chan' ? 'اكتب رقم القناة الخاصة للموديول أو الدفعة الأول' : 'اربط حسابك بالبوت الأول');
    const doc = body.to === 'doctor', name = `${require('./clean').cleanTitle(l.name).replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80)} - Lecture Guide.pdf`;
    const dO = doc ? G.docOut(g, require('./clean').cleanTitle(l.name)) : null; // v2.46.17 PowerPoint stays PowerPoint for the doctor
    await require('./bot').sendFile('sendDocument', 'document', to, dO ? dO.buf : fs.readFileSync(doc ? g.doc_path : g.pub_path), dO ? dO.name : name, doc ? `📘 دليل المحاضرة #${l.id}: اشرح منه 🙏` : `📘 دليل المحاضرة: ${require('./clean').cleanTitle(l.name)}`, dO ? dO.mime : 'application/pdf', null, doc ? { inline_keyboard: [[{ text: '🧾 فيه غلطة في الدليل', callback_data: `gx:${l.id}` }]] } : undefined);
    return { ok: true };
  });
  route('POST', '/api/ac/guides/:id/fix', async ({ u, p: params, body }) => { const l = lecOf(u, params.id); if (!str(body.note, 1500)) fail(400, 'اكتب الغلطة'); return wrap(() => G.reportFix(u, l.id, str(body.note, 1500))); });
  route('POST', '/api/ac/guide-fixes/:id/close', async ({ u, p: params }) => { staff(u); G.ensure(); const f = one('SELECT * FROM guide_fixes WHERE id=?', int(params.id)) || fail(404, 'مش موجود'); const l = lecOf(u, f.lecture_id); G.closeFix(u, f.id);
    if (!G.openFixes(l.id).length) { const x = one('SELECT * FROM lectures WHERE id=?', l.id); AC.tryUpload && AC.tryUpload(x).catch(() => null); } return { ok: true }; });
  // v2.46.21 the platform copy (first page + logo + contact) made again from the doctor's file, no AI; the reason is returned when it can't be made
  route('POST', '/api/ac/guides/:id/rebrand', async ({ u, p: params }) => { boss(u); const l = lecOf(u, params.id); if (!l.guide_id) fail(400, 'مفيش دليل'); const g = G.get(l.guide_id); if (!g || !G.isQ(g)) fail(400, 'الدليل ده مش «محاضرة + أسئلة»'); try { await G.rebrand(g); const g2 = G.get(g.id); return { ok: true, doctor: require('node:fs').statSync(g2.doc_path).size, platform: require('node:fs').statSync(g2.pub_path).size }; } catch (e) { fail(500, 'نسخة المنصة ماتعملتش: ' + e.message); } });
  route('PUT', '/api/ac/guides/:id/json', async ({ u, p: params, body }) => { boss(u); const l = lecOf(u, params.id); if (!l.guide_id) fail(400, 'مفيش دليل'); return wrap(async () => { const g = await G.editGuide(l.guide_id, body.json, u); return { ok: true, id: g.id }; }); });
  // v2.39 question bank: every MCQ / case of every guide; any lectures or a whole module → one file
  route('GET', '/api/ac/qbank', async ({ u, q }) => { staff(u); const b = canB(u, int(q.batch_id)); return { lectures: G.bankList(b.id, int(q.module_id)) }; });
  const bankArgs = (u, x) => { const b = canB(u, int(x.batch_id)); return { batch_id: b.id, module_id: int(x.module_id), lectures: String(x.lectures || '').split(',').map(Number).filter(Boolean), cases: x.cases !== '0' && x.cases !== false }; };
  route('GET', '/api/ac/qbank/pdf', async ({ u, q, res }) => { staff(u); const r = await wrap(() => G.bankPdf(bankArgs(u, q))); res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="bank.pdf"; filename*=UTF-8''${encodeURIComponent(r.name)}`, 'cache-control': 'no-store' }); res.end(r.buf); });
  route('POST', '/api/ac/qbank/send', async ({ u, body }) => {
    staff(u); const a = bankArgs(u, body), r = await wrap(() => G.bankPdf(a));
    if (body.to === 'nerdio') { boss(u); if (!a.module_id) fail(400, 'اختار الموديول'); const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), f = path.join(os.tmpdir(), `vmx-bank-${Date.now()}.pdf`); fs.writeFileSync(f, r.buf);
      try { return await wrap(() => require('./nerdio').uploadPdf({ module_id: a.module_id, title: r.name.replace(/\.pdf$/, ''), file: f, kind: 'bank' })); } finally { try { fs.unlinkSync(f); } catch { /* */ } } }
    const chat = body.to === 'chan' ? (boss(u), a.module_id ? AC.privChan({ module_id: a.module_id, batch_id: a.batch_id }) : AC.batch(a.batch_id).chan_id) : (one('SELECT tg_id FROM users WHERE id=?', u.id) || {}).tg_id;
    if (!chat) fail(400, body.to === 'chan' ? 'اكتب رقم القناة الخاصة الأول' : 'اربط حسابك بالبوت الأول');
    await require('./bot').sendFile('sendDocument', 'document', chat, r.buf, r.name, `📝 ${r.name.replace(/\.pdf$/, '')} · ${r.count} سؤال`, 'application/pdf'); return { ok: true, count: r.count };
  });
  // v2.38 «جداول مذاكرة»
  const SP = require('./studyplans'), planOf = (u, id) => { const p = SP.get(int(id)); canB(u, p.batch_id); return p; };
  route('GET', '/api/ac/plans', async ({ u, q }) => { staff(u); const b = canB(u, int(q.batch_id)); return SP.list(b.id); });
  route('POST', '/api/ac/plans', async ({ u, body }) => { staff(u); const b = canB(u, int(body.batch_id)); const arr = v => (Array.isArray(v) ? v : String(v || '').split(',')).map(x => String(x).trim()).filter(Boolean);
    return wrap(() => SP.create(u, { batch_id: b.id, module_id: int(body.module_id), period: ['week', 'month', 'custom'].includes(body.period) ? body.period : 'week', start: str(body.start, 10) || null, end: str(body.end, 10) || null, subjects: arr(body.subjects), lecture_ids: arr(body.lecture_ids).map(Number).filter(Boolean), received_from: str(body.received_from, 10) || null, received_to: str(body.received_to, 10) || null, off_days: arr(body.off_days).map(Number).filter(n => n >= 0 && n <= 6), rev_every: int(body.rev_every) || 0, final_rev: body.final_rev === undefined ? 1 : int(body.final_rev) || 0, include_revision: !!body.include_revision, smart: body.smart !== false && body.smart !== 'false', title: str(body.title, 120) })); });
  route('GET', '/api/ac/plans/:id', async ({ u, p }) => { staff(u); return planOf(u, p.id); });
  route('GET', '/api/ac/plans/:id/pdf', async ({ u, p, res }) => { staff(u); planOf(u, p.id); const r = SP.pdfOf(int(p.id)); res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="plan.pdf"; filename*=UTF-8''${encodeURIComponent(r.name)}` }); res.end(r.buf); });
  route('POST', '/api/ac/plans/:id/send', async ({ u, p, body }) => { staff(u); planOf(u, p.id); if (body.to !== 'me') boss(u); return wrap(() => SP.send(u, int(p.id), ['me', 'chan', 'pub'].includes(body.to) ? body.to : 'me')); });
  route('DELETE', '/api/ac/plans/:id', async ({ u, p }) => { boss(u); planOf(u, p.id); SP.remove(int(p.id)); return { ok: true }; });
  route('GET', '/api/ac/plan-lectures', async ({ u, q }) => { staff(u); const b = canB(u, int(q.batch_id)); return SP.pickLectures(b.id, { module_id: modOk(b, int(q.module_id)), include_revision: true }); });
  route('GET', '/api/ac/plan', async ({ u, q }) => { staff(u); const b = canB(u, int(q.batch_id)); return wrap(() => AC.studyPlan(b.id, int(q.module_id))); });
  route('POST', '/api/ac/plan/send', async ({ u, body }) => {
    staff(u); const b = canB(u, int(body.batch_id)); const p = await wrap(() => AC.studyPlan(b.id, int(body.module_id)));
    const chat = body.to === 'chan' ? (boss(u), b.chan_id) : (one('SELECT tg_id FROM users WHERE id=?', u.id) || {}).tg_id; if (!chat) fail(400, body.to === 'chan' ? 'اكتب رقم القناة الخاصة للدفعة الأول' : 'اربط حسابك بالبوت الأول');
    await require('./bot').send(chat, p.text); return { ok: true };
  });
  // v2.35 the module's lecture list / timetable
  const modOk = (b, mid) => { if (mid && !one('SELECT 1 FROM modules WHERE id=? AND batch_id=?', mid, b.id)) fail(400, 'الموديول ده مش تبع الدفعة'); return mid || null; };
  route('GET', '/api/ac/lec-plan', async ({ u, q }) => { staff(u); const b = canB(u, int(q.batch_id)); return AC.plan(b.id, modOk(b, int(q.module_id))); });
  route('POST', '/api/ac/lec-plan/upload', async ({ u, body, files }) => {
    staff(u); const b = canB(u, int(body.batch_id)), mid = modOk(b, int(body.module_id)), fl = files.file || fail(400, 'اختار ملف الجدول (PDF أو صورة)'); if (fl.buf.length > 30e6) fail(400, 'الملف أكبر من 30 ميجا');
    const items = await wrap(() => AC.extractPlan(fl.buf, fl.name, fl.mime)); if (!items.length) fail(422, 'مالقيتش محاضرات في الملف ده');
    const fs = require('node:fs'), path = require('node:path'), dir = path.join(D.DATA_DIR, 'plans'); fs.mkdirSync(dir, { recursive: true }); const fp = path.join(dir, `a${D.aid()}-b${b.id}-${Date.now()}-${String(fl.name || 'plan').replace(/[^\w.\-]+/g, '_').slice(-40)}`); fs.writeFileSync(fp, fl.buf);
    D.audit(u.id, 'lec_plan_upload', { batch: b.id, module: mid, n: items.length }); if (body.replace === '1' || body.replace === true) return { added: items.length, plan: AC.savePlan(b.id, mid, items, u.id, fp, true) }; const r = AC.mergePlan(b.id, mid, items, u.id, fp); return { added: r.added, merged: r.merged, total: r.total, plan: AC.plan(b.id, mid) }; // v2.40 merged into one final list
  });
  route('POST', '/api/ac/lec-plan', async ({ u, body }) => { staff(u); const b = canB(u, int(body.batch_id)), mid = modOk(b, int(body.module_id)), items = AC.parsePlanText(body.text); if (!items.length) fail(400, 'اكتب المحاضرات، سطر لكل محاضرة'); return { added: items.length, plan: AC.savePlan(b.id, mid, items, u.id, 'manual', !!body.replace) }; });
  route('PATCH', '/api/ac/lec-plan/:id', async ({ u, p, body }) => {
    staff(u); AC.ensure(); const it = one('SELECT * FROM lec_plan WHERE id=?', int(p.id)) || fail(404, 'مش موجودة'); canB(u, it.batch_id);
    const date = body.date === '' || body.date === null ? null : body.date !== undefined ? (/^\d{4}-\d{2}-\d{2}$/.test(String(body.date)) ? String(body.date) : fail(400, 'التاريخ لازم YYYY-MM-DD')) : it.date;
    run('UPDATE lec_plan SET title=?, subject=?, date=?, num=? WHERE id=?', body.title !== undefined ? (String(body.title).trim().slice(0, 200) || fail(400, 'العنوان مطلوب')) : it.title, body.subject !== undefined ? String(body.subject).trim().slice(0, 80) || null : it.subject, date, body.num !== undefined ? int(body.num) : it.num, it.id); return { ok: true };
  });
  // v2.42 a lecture of the timetable marked by hand: explained before (an older module / Nerdio) or cancelled → not «ناقصة» any more; «clear» undoes it
  route('POST', '/api/ac/lec-plan/:id/mark', async ({ u, p, body }) => { staff(u); AC.ensure(); const it = one('SELECT * FROM lec_plan WHERE id=?', int(p.id)) || fail(404, 'مش موجودة'); canB(u, it.batch_id);
    const m = body.mark === 'before' ? 'before' : body.mark === 'cancelled' ? 'cancelled' : body.mark === 'clear' ? null : fail(400, 'اختار: اتشرحت قبل كده أو ملغية');
    run('UPDATE lec_plan SET mark=?, mark_note=?, mark_by=?, mark_at=? WHERE id=?', m, m ? String(body.note || '').trim().slice(0, 300) || null : null, m ? u.id : null, m ? Date.now() : null, it.id); D.audit(u.id, 'lec_plan_mark', { id: it.id, mark: m }); return { ok: true }; });
  route('DELETE', '/api/ac/lec-plan/:id', async ({ u, p }) => { staff(u); AC.ensure(); const it = one('SELECT * FROM lec_plan WHERE id=?', int(p.id)) || fail(404, 'مش موجودة'); canB(u, it.batch_id); run('DELETE FROM lec_plan WHERE id=?', it.id); return { ok: true }; });
  // v2.35 collections (past-years questions)
  const COL = require('./collections');
  const setOf = (u, id) => { COL.ensure(); const s = one('SELECT * FROM coll_sets WHERE id=?', id) || fail(404, 'التجميعة مش موجودة'); canB(u, s.batch_id); return s; };
  route('GET', '/api/ac/collections', async ({ u, q }) => { staff(u); const b = canB(u, int(q.batch_id)); return COL.sets(b.id); });
  route('POST', '/api/ac/collections', async ({ u, body, files }) => { staff(u); const b = canB(u, int(body.batch_id)), mid = modOk(b, int(body.module_id)); if (!require('./claude').enabled()) fail(400, 'محتاج مفتاح الـ AI على السيرفر عشان أنسّق التجميعات'); const fl = Object.keys(files).filter(k => /^file/.test(k)).sort().map(k => files[k]); if (!fl.length) fail(400, 'اختار ملف التجميعة'); if (fl.length > 15) fail(400, 'أقصى حاجة 15 ملف في التجميعة الواحدة'); if (fl.some(f => f.buf.length > 40e6)) fail(400, 'فيه ملف أكبر من 40 ميجا'); return COL.create(u, b.id, mid, str(body.title, 120) || (fl.length > 1 ? `تجميعات (${fl.length} ملفات)` : fl[0].name), fl[0], null, fl.slice(1)); });
  route('POST', '/api/ac/collections/:id/redo', async ({ u, p: params }) => { boss(u); const s = setOf(u, int(params.id)); setImmediate(() => { const aid = D.aid(); D.withAcademy(aid, () => COL.processSet(s.id)).catch(() => {}); }); run("UPDATE coll_sets SET status='working' WHERE id=?", s.id); return { ok: true }; });
  route('GET', '/api/ac/collections/:id/items', async ({ u, p: params }) => { staff(u); setOf(u, int(params.id)); return COL.items(int(params.id)); });
  route('PATCH', '/api/ac/collection-items/:id', async ({ u, p: params, body }) => { boss(u); COL.ensure(); const it = one('SELECT * FROM coll_items WHERE id=?', int(params.id)) || fail(404, 'مش موجود'); setOf(u, it.set_id); return wrap(() => COL.solve(u, it.id, body)); });
  route('GET', '/api/ac/collections/:id/filters', async ({ u, p: params }) => { staff(u); setOf(u, int(params.id)); COL.ensure(); return { subjects: all('SELECT subject, COUNT(*) n FROM coll_items WHERE set_id=? GROUP BY subject ORDER BY subject', int(params.id)), lectures: all('SELECT l.id, l.name, COUNT(*) n FROM coll_items ci JOIN lectures l ON l.id=ci.lecture_id WHERE ci.set_id=? GROUP BY l.id ORDER BY l.sent_at', int(params.id)) }; });
  route('POST', '/api/ac/collections/:id/nerdio', async ({ u, p: params }) => { boss(u); const COL0 = require('./collections'); COL0.ensure && COL0.ensure(); const c = one('SELECT * FROM coll_sets WHERE id=?', int(params.id)) || fail(404, 'مش موجودة'); canB(u, c.batch_id); if (!c.module_id) fail(400, 'التجميعة مش على موديول');
    const r = await wrap(() => COL0.pdf(c.id, {})), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), f = path.join(os.tmpdir(), `vmx-col-${c.id}-${Date.now()}.pdf`); fs.writeFileSync(f, r.buf);
    try { return await wrap(() => require('./nerdio').uploadPdf({ module_id: c.module_id, title: require('./clean').cleanTitle(c.title), file: f, kind: 'collections' })); } finally { try { fs.unlinkSync(f); } catch { /* */ } } });
  route('GET', '/api/ac/collections/:id/doubtful.pdf', async ({ u, p: params, res }) => { staff(u); setOf(u, int(params.id)); const r = await wrap(() => COL.doubtfulPdf(int(params.id))); res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="to-confirm.pdf"; filename*=UTF-8''${encodeURIComponent(r.name)}` }); res.end(r.buf); });
  route('GET', '/api/ac/collections/:id/pdf', async ({ u, p: params, res, q }) => { staff(u); setOf(u, int(params.id)); const sp = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean); const r = await wrap(async () => COL.pdf(int(params.id), { subjects: sp(q.subjects), lectures: sp(q.lectures).map(Number).filter(Boolean), from: str(q.from, 10) || null, to: str(q.to, 10) || null })); res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="collection.pdf"; filename*=UTF-8''${encodeURIComponent(r.name)}`, 'cache-control': 'no-store' }); res.end(r.buf); });
  route('POST', '/api/ac/collections/:id/publish', async ({ u, p: params }) => { boss(u); setOf(u, int(params.id)); return wrap(() => COL.publish(u, int(params.id))); });
  // v2.35 public channel posts (supervisor approves every post)
  const PC = require('./pubchan');
  // v2.35 Nerdio hand-off
  const NER = require('./nerdio'), myB = u => L.batchIds(u) || all('SELECT id FROM batches WHERE active=1').map(x => x.id);
  route('GET', '/api/nerdio', async ({ u }) => { boss(u); const o = NER.overview(myB(u)); if (!u.owner_id) delete o.accounts; return o; });
  route('PATCH', '/api/nerdio', async ({ u, body }) => { if (u.role !== 'admin') fail(403, 'للأدمن بس'); return wrap(() => NER.configure(body || {})); });
  route('POST', '/api/nerdio/test', async ({ u }) => { boss(u); const c = NER.cfg(); if (!c.chan) fail(400, 'اكتب قناة استلام نيرديو الأول'); const r = await require('./bot').send(c.chan, '🧪 تجربة ربط فيتال ميد ← نيرديو\n#NERDIO_TEST'); if (!r) fail(400, 'البوت مقدرش يبعت للقناة، اتأكد إنه أدمن فيها'); return { ok: true }; });
  route('PATCH', '/api/nerdio/modules/:id', async ({ u, p, body }) => { boss(u); const m = one('SELECT * FROM modules WHERE id=?', int(p.id)); if (!m || !myB(u).includes(m.batch_id)) fail(404, 'مش موجود'); NER.mapModule(m.id, body.nerdio_module, body.nerdio_course_id === undefined ? undefined : str(body.nerdio_course_id, 60)); return { ok: true }; });
  const NXM = require('./nerdiomcp');
  const modOf = (u, id) => { const m = one('SELECT * FROM modules WHERE id=?', int(id)); if (!m || !myB(u).includes(m.batch_id)) fail(404, 'مش موجود'); return m; };
  route('GET', '/api/nerdio/suggest', async ({ u, q }) => { boss(u); const b = int(q.batch_id); if (!myB(u).includes(b)) fail(404, 'مش موجود'); if (!NXM.connected()) return { connected: false, modules: [] }; return wrap(async () => ({ connected: true, modules: (await NER.suggest(b)).map(m => ({ id: m.id, name: m.name, linked: m.nerdio_ok ? { id: m.nerdio_course_id, title: m.nerdio_module } : null, suggest: !m.nerdio_ok && m.nerdio_sug_id ? { id: m.nerdio_sug_id, title: m.nerdio_sug_title } : null, synced_at: m.nerdio_synced_at, note: m.nerdio_sync_note, cmp: (() => { try { return require('./nxcmp').list(m.id); } catch { return []; } })() /* v2.53 */ })) })); });
  // v2.53 «🎬 مقارنة فيديوهات نيرديو» links of a module (its own course is always first)
  const modB = (u, mid) => { const m = one('SELECT id, batch_id FROM modules WHERE id=?', int(mid)) || fail(404, 'الموديول مش موجود'); if (!myB(u).includes(m.batch_id)) fail(404, 'مش موجود'); return m; };
  route('GET', '/api/modules/:id/cmp-links', async ({ u, p }) => { boss(u); const m = modB(u, p.id); return require('./nxcmp').list(m.id); });
  route('POST', '/api/modules/:id/cmp-links', async ({ u, p, body }) => { boss(u); const m = modB(u, p.id); return wrap(() => require('./nxcmp').add(u, m.id, body.link)); });
  route('DELETE', '/api/modules/:id/cmp-links/:cid', async ({ u, p }) => { boss(u); const m = modB(u, p.id); return wrap(() => require('./nxcmp').remove(u, m.id, decodeURIComponent(String(p.cid)))); });
  route('POST', '/api/nerdio/modules/:id/link', async ({ u, p, body }) => { boss(u); const m = modOf(u, p.id); return wrap(() => NER.link(m.id, { link: str(body.link, 500), course_id: str(body.course_id, 60), accept: !!body.accept })); });
  route('POST', '/api/nerdio/modules/:id/reject', async ({ u, p }) => { boss(u); NER.reject(modOf(u, p.id).id); return { ok: true }; });
  route('POST', '/api/nerdio/modules/:id/unlink', async ({ u, p }) => { boss(u); NER.unlink(modOf(u, p.id).id); return { ok: true }; });
  route('POST', '/api/nerdio/modules/:id/sync', async ({ u, p }) => { boss(u); return wrap(() => NER.syncModule(modOf(u, p.id).id)); });
  route('POST', '/api/nerdio/oauth/start', async ({ u, req }) => { if (u.role !== 'admin') fail(403, 'للأدمن بس'); const h = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim(), base = /^[a-z0-9.-]+(:\d+)?$/i.test(h) ? `${/^(localhost|127\.)/.test(h) ? 'http' : 'https'}://${h}` : null; return wrap(async () => ({ url: await NXM.start(base) })); });
  route('GET', '/api/nerdio/oauth/cb', async ({ q, res }) => { let msg = 'ok'; try { if (q.error) throw new Error(q.error_description || q.error); await NXM.finish(String(q.code || ''), String(q.state || '')); } catch (e) { msg = e.message; } res.writeHead(302, { location: '/#nerdio=' + encodeURIComponent(msg) }); res.end(); }, { public: true });
  route('POST', '/api/nerdio/disconnect', async ({ u }) => { if (u.role !== 'admin') fail(403, 'للأدمن بس'); NXM.disconnect(); return { ok: true }; });
  route('POST', '/api/nerdio/test-upload', async ({ u, body }) => { if (u.role !== 'admin') fail(403, 'للأدمن بس'); const l = one('SELECT batch_id FROM lectures WHERE id=?', int(body.lecture_id)); if (!l || !myB(u).includes(l.batch_id)) fail(404, 'مش موجودة'); const c = str(body.course_id, 60); if (!c) fail(400, 'اختار الكورس'); return NER.startTest(int(body.lecture_id), c, u.id, str(body.subject, 120)); });
  route('GET', '/api/nerdio/courses', async ({ u }) => { if (u.role !== 'cs') boss(u); /* v2.50.2 customer service picks modules in campaigns */ return wrap(async () => ({ courses: await NXM.courses() })); });
  route('PATCH', '/api/nerdio/subjects', async ({ u, body }) => { boss(u); const m = one('SELECT * FROM modules WHERE id=?', int(body.module_id)); if (!m || !myB(u).includes(m.batch_id)) fail(404, 'مش موجود'); NER.mapSubject(m.id, int(body.subject_id), body.nerdio_subject); return { ok: true }; });
  route('POST', '/api/nerdio/jobs/:id/video-only', async ({ u, p }) => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); const j = D.one('SELECT n.id, l.batch_id FROM nerdio_jobs n JOIN lectures l ON l.id=n.lecture_id WHERE n.id=?', int(p.id)) || fail(404, 'مش موجود'); const ids = require('./logic').batchIds(u); if (ids && !ids.includes(j.batch_id)) fail(403, 'مش مسموح'); return wrap(async () => await NER.onWaitCb(`nxw:v:${j.id}`, u)); }); // v2.46.21 «⬆️ ارفع من غير دليل»
  route('POST', '/api/lectures/:id/video-only', async ({ u, p }) => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); const l = D.one('SELECT id, batch_id FROM lectures WHERE id=?', int(p.id)) || fail(404, 'مش موجودة'); // v2.46.21 from the lecture itself
    const ids = require('./logic').batchIds(u); if (ids && !ids.includes(l.batch_id)) fail(403, 'مش مسموح'); try { return await require('./nerdio').videoOnly(l.id, u); } catch (e) { fail(e.status || 400, e.message); } });
  route('POST', '/api/nerdio/jobs/:id/retry', async ({ u, p }) => { boss(u); return wrap(async () => ({ ok: await NER.retry(int(p.id)) })); });
  route('POST', '/api/nerdio/lectures/:id/send', async ({ u, p }) => { boss(u); const l = one('SELECT batch_id FROM lectures WHERE id=?', int(p.id)); if (!l || !myB(u).includes(l.batch_id)) fail(404, 'مش موجود'); return wrap(async () => ({ ok: await NER.sendNow(int(p.id)) })); });
  const pubB = u => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'للأدمن والمشرف ومتابع الدفعة بس'); }; // v2.46.24 the follower sees and decides his batches' public channel posts
  route('GET', '/api/ac/posts', async ({ u }) => { pubB(u); const ids = L.batchIds(u) || all('SELECT id FROM batches WHERE active=1').map(x => x.id); return { kinds: PC.KINDS, posts: PC.list(ids) }; });
  route('POST', '/api/ac/posts/suggest', async ({ u, body }) => { pubB(u); const b = canB(u, int(body.batch_id)); return wrap(() => PC.suggest(b.id, String(body.kind || 'custom'), String(body.topic || '').slice(0, 300), u.id)); });
  route('POST', '/api/ac/posts', async ({ u, body }) => { pubB(u); const b = canB(u, int(body.batch_id)); if (!String(body.text || '').trim()) fail(400, 'اكتب البوست'); return PC.create(u, b.id, body.kind, body.text); });
  const postOf = (u, id) => { PC.ensure(); const p = one('SELECT * FROM pub_posts WHERE id=?', id) || fail(404, 'البوست مش موجود'); canB(u, p.batch_id); return p; };
  route('PATCH', '/api/ac/posts/:id', async ({ u, p: params, body, files }) => { pubB(u); postOf(u, int(params.id)); return wrap(() => PC.edit(u, int(params.id), body.text, body.remove_image === '1' || body.remove_image === true ? null : files.image)); });
  route('POST', '/api/ac/posts/:id/publish', async ({ u, p: params }) => { pubB(u); postOf(u, int(params.id)); return wrap(() => PC.publish(u, int(params.id))); });
  route('POST', '/api/ac/posts/:id/reject', async ({ u, p: params, body }) => { pubB(u); postOf(u, int(params.id)); return wrap(() => PC.reject(u, int(params.id), String(body.note || '').slice(0, 300))); });
  route('GET', '/api/ac/posts/:id/image', async ({ u, p: params, res }) => { pubB(u); const p = postOf(u, int(params.id)), fs = require('node:fs'); if (!p.image_path || !fs.existsSync(p.image_path)) fail(404, 'مفيش صورة'); res.writeHead(200, { 'content-type': p.image_mime || 'image/jpeg', 'cache-control': 'no-store' }); res.end(fs.readFileSync(p.image_path)); });
  route('PATCH', '/api/ac/batches/:id/pub', async ({ u, p: params, body }) => { boss(u); const b = canB(u, int(params.id)); const c = String(body.pub_chan_id || '').trim(); if (c && !/^(-?\d{5,20}|@[A-Za-z0-9_]{4,64})$/.test(c)) fail(400, 'رقم القناة لازم يبدأ بـ -100 أو يكون @اسم_القناة'); run('UPDATE batches SET pub_chan_id=? WHERE id=?', c || null, b.id); return { ok: true }; });
  route('PATCH', '/api/ac/modules/:id/chan', async ({ u, p: params, body }) => { boss(u); AC.ensure(); const m = one('SELECT * FROM modules WHERE id=?', int(params.id)) || fail(404, 'الموديول مش موجود'); canB(u, m.batch_id); const c = String(body.chan_id || '').trim(); if (c && !/^(-?\d{5,20}|@[A-Za-z0-9_]{4,64})$/.test(c)) fail(400, 'رقم القناة لازم يبدأ بـ -100 أو يكون @اسم_القناة'); run('UPDATE modules SET chan_id=? WHERE id=?', c || null, m.id); return { ok: true }; });
  route('POST', '/api/ac/test-chan', async ({ u, body }) => { boss(u); const c = String(body.chan_id || '').trim(); if (!c) fail(400, 'اكتب رقم القناة'); const r = await require('./bot').send(c, '🧪 تجربة من المنسق الذكي: البوت يقدر ينشر هنا ✓'); if (!r) fail(400, 'مقدرتش أبعت. اتأكد إن بوت الفريق أدمن في القناة وإن الرقم صح.'); return { ok: true }; });
  route('GET', '/api/ac/gaps', async ({ u, q }) => { staff(u); const b = canB(u, int(q.batch_id)); return AC.gaps(b.id, int(q.module_id)); });
  route('GET', '/api/nxverify', async ({ u, q }) => { staff(u); return require('./nxverify').list(u, { all: q.all === '1' }); }); // v2.46.7
  route('POST', '/api/nxverify/:id', async ({ u, p, body }) => { staff(u); return wrap(() => require('./nxverify').check(u, int(p.id), String(body.kind || ''), body.note)); });
  route('POST', '/api/ac/gaps/mark', async ({ u, body }) => { staff(u); const b = canB(u, int(body.batch_id)); return wrap(() => AC.markGap(u, b.id, { gkey: String(body.key || '') }, String(body.mark || ''), body.note)); }); // v2.46.7
  route('GET', '/api/ac/gaps/marks', async ({ u, q }) => { staff(u); const b = canB(u, int(q.batch_id)); return AC.gapMarks(b.id); });
  route('DELETE', '/api/ac/gaps/mark', async ({ u, q }) => { staff(u); const b = canB(u, int(q.batch_id)); AC.ensure(); run('DELETE FROM gap_marks WHERE batch_id=? AND gkey=?', b.id, String(q.key || '')); return { ok: true }; });
  route('GET', '/api/ac/retention', async ({ u }) => { boss(u); if (!L.seeSubs(u)) fail(403, 'أعداد المشتركين مش متاحة للمشرفين في الأكاديمية دي'); /* v2.53 */ const ids = L.batchIds(u) || all('SELECT id FROM batches WHERE active=1').map(x => x.id); return AC.retention(ids, { money: !!u.owner_id }); }); // v2.51 the money in the chart: the owner only
  route('POST', '/api/ac/retention/:id/ideas', async ({ u, p: params }) => { boss(u); if (!L.seeSubs(u)) fail(403, 'أعداد المشتركين مش متاحة للمشرفين في الأكاديمية دي'); const b = canB(u, int(params.id)); return wrap(() => AC.retentionIdeas(b.id)); });
};
