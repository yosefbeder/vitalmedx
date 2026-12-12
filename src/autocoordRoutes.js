'use strict';
// v2.32 routes for «المنسق الذكي» (AI coordinator) + student services
const D = require('./db');
const L = require('./logic');
const AC = require('./autocoord');
const { fail } = require('./actions');
const { one, all, run } = D;
const int = v => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : null);

module.exports = function register(route) {
  const staff = u => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); };
  const boss = u => { if (!['admin', 'supervisor'].includes(u.role)) fail(403, 'للأدمن والمشرف بس'); };
  const canB = (u, bid) => { const ids = L.batchIds(u); if (ids && !ids.includes(Number(bid))) fail(403, 'الدفعة دي مش بتاعتك'); const b = AC.batch(bid); if (!b) fail(404, 'الدفعة مش موجودة'); return b; };
  const wrap = async fn => { try { return await fn(); } catch (e) { if (e.status) fail(e.status, e.message); throw e; } };

  route('GET', '/api/ac/overview', async ({ u }) => {
    staff(u); AC.ensure(); const ids = L.batchIds(u);
    const bs = all(`SELECT b.id, b.code, b.year, b.auto, b.chan_id, b.supervisor_id, un.name uni FROM batches b JOIN universities un ON un.id=b.university_id WHERE b.active=1${ids ? ` AND b.id IN (${(ids.length ? ids : [0]).join(',')})` : ''} ORDER BY un.name, b.year`);
    let modSubj = []; try { require('./modules').ensure(); modSubj = all('SELECT DISTINCT m.batch_id, ms.subject_id FROM module_subjects ms JOIN modules m ON m.id=ms.module_id'); } catch {}
    const used = all('SELECT DISTINCT batch_id, subject_id FROM lectures WHERE subject_id IS NOT NULL');
    const c = AC.cfg();
    return {
      cfg: u.role === 'admin' ? c : { video_auto: c.video_auto }, ai: require('./claude').enabled(), can_decide: ['admin', 'supervisor'].includes(u.role),
      batches: bs.map(b => ({ ...b, mapping: AC.mapping(b.id), subjects: [...new Set([...modSubj, ...used].filter(x => x.batch_id === b.id).map(x => x.subject_id))] })),
      subjects: all('SELECT id, name FROM subjects WHERE active=1 ORDER BY name'),
      doctors: all("SELECT u.id, u.name FROM users u WHERE u.role='doctor' AND u.active=1 ORDER BY u.name"),
      modules: (() => { try { return all(`SELECT id, batch_id, name, status FROM modules${ids ? ` WHERE batch_id IN (${(ids.length ? ids : [0]).join(',')})` : ''} ORDER BY batch_id, ord, id`); } catch { return []; } })(),
      pending: AC.pending(u), history: AC.history(u),
    };
  });
  route('PATCH', '/api/ac/batches/:id', async ({ u, p: params, body }) => {
    boss(u); const b = canB(u, int(params.id));
    if (body.auto !== undefined) run('UPDATE batches SET auto=? WHERE id=?', body.auto ? 1 : 0, b.id);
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
  route('PUT', '/api/ac/config', async ({ u, body }) => {
    if (u.role !== 'admin') fail(403, 'للأدمن بس');
    if (body.rules !== undefined) AC.set('ac_rules', String(body.rules || '').trim().slice(0, 4000) || AC.DEF_RULES);
    if (body.video_auto !== undefined) AC.set('ac_video_auto', body.video_auto ? '1' : '0');
    if (body.clean_terms !== undefined) AC.set('clean_terms', String(body.clean_terms || '').slice(0, 4000));
    for (const k of ['rev_days', 'rev_before', 'gap_days']) if (body[k] !== undefined) { const n = int(body[k]); if (n == null || n < 1 || n > 60) fail(400, 'رقم الأيام لازم من 1 لـ 60'); AC.set('ac_' + k, n); }
    D.audit(u.id, 'ac_config'); return AC.cfg();
  });
  route('POST', '/api/ac/jobs/:id', async ({ u, p: params, body }) => {
    boss(u); AC.ensure(); const j = one('SELECT * FROM ac_jobs WHERE id=?', int(params.id)) || fail(404, 'مش موجود');
    return wrap(() => AC.decide(u, j, String(body.action || ''), { doctor_id: int(body.doctor_id), note: body.note }));
  });
  // v2.34 the file before / after cleaning, and the supervisor's own edited copy
  route('GET', '/api/ac/jobs/:id/file', async ({ u, p, q, res }) => {
    boss(u); AC.ensure(); const j = one('SELECT * FROM ac_jobs WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); canB(u, j.batch_id);
    const f = one('SELECT * FROM lfiles WHERE id=?', j.lfile_id) || fail(404, 'الملف مش موجود'), fs = require('node:fs');
    let buf = null, name = f.file_name || 'file', mime = f.mime || 'application/octet-stream';
    if (q.which === 'clean' && f.clean_path && fs.existsSync(f.clean_path)) { buf = fs.readFileSync(f.clean_path); name = f.clean_name || name; mime = f.clean_mime || mime; } else buf = await require('./leaders').fileBuf(f);
    if (!buf) fail(404, 'الملف مش متاح'); res.writeHead(200, { 'content-type': mime, 'content-disposition': `attachment; filename="file"; filename*=UTF-8''${encodeURIComponent(name)}`, 'cache-control': 'no-store' }); res.end(buf);
  });
  route('POST', '/api/ac/jobs/:id/file', async ({ u, p, files }) => {
    boss(u); AC.ensure(); const j = one('SELECT * FROM ac_jobs WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); canB(u, j.batch_id); if (j.kind !== 'clean' || j.status !== 'pending') fail(400, 'الملف ده مش مستني مراجعة');
    const fl = files.file || fail(400, 'اختار الملف'), path = require('node:path'), fs = require('node:fs'), dir = path.join(D.DATA_DIR, 'clean'); fs.mkdirSync(dir, { recursive: true });
    const ext = (String(fl.name || '').split('.').pop() || 'bin').replace(/[^\w]/g, '').slice(0, 8) || 'bin', fp = path.join(dir, `a${D.aid()}-f${j.lfile_id}-sup-${Date.now()}.${ext}`); fs.writeFileSync(fp, fl.buf);
    run('UPDATE lfiles SET clean_path=?, clean_name=?, clean_mime=? WHERE id=?', fp, require('./clean').cleanTitle(String(fl.name || 'file').replace(/\.[^.]+$/, '')) + '.' + ext, fl.mime || null, j.lfile_id);
    const d = JSON.parse(j.data || '{}'); (d.report ||= []).push(`المشرف ${u.name} رفع نسخة متعدلة بإيده`); run('UPDATE ac_jobs SET data=? WHERE id=?', JSON.stringify(d), j.id); return { ok: true };
  });
  route('GET', '/api/ac/candidates', async ({ u, q }) => { boss(u); const b = canB(u, int(q.batch_id)); const r = AC.candidates(b.id, int(q.subject_id)); return [r.main, ...r.rest].filter(Boolean).map(x => ({ id: x.id, name: x.name, ok: x.ok, main: x === r.main, why: x.ok ? '' : (x.avail.leave ? 'إجازة' : x.avail.suspended ? 'متعلّق' : 'ريته خلص'), open: x.avail.open, today: x.avail.today, cap: x.avail.cap })); });

  // student services
  route('GET', '/api/ac/bank', async ({ u, q }) => { staff(u); const b = canB(u, int(q.batch_id)); return AC.bank(b.id, int(q.module_id)); });
  route('POST', '/api/ac/bank/send', async ({ u, body }) => { staff(u); const b = canB(u, int(body.batch_id)); if (body.to === 'chan') boss(u); return wrap(() => AC.sendBank(u, b.id, int(body.module_id), body.what === 'all' ? 'all' : 'q', body.to === 'chan' ? 'chan' : 'me')); });
  route('POST', '/api/ac/summary/:id', async ({ u, p: params }) => { staff(u); const l = one('SELECT batch_id FROM lectures WHERE id=?', int(params.id)) || fail(404, 'مش موجودة'); canB(u, l.batch_id); return wrap(() => AC.summarize(int(params.id))); });
  route('GET', '/api/ac/summary/:id', async ({ u, p: params }) => { staff(u); AC.ensure(); const l = one('SELECT id, name, batch_id, ai_sum FROM lectures WHERE id=?', int(params.id)) || fail(404, 'مش موجودة'); canB(u, l.batch_id); return { id: l.id, name: l.name, summary: l.ai_sum }; });
  route('POST', '/api/ac/summary/:id/send', async ({ u, p: params, body }) => {
    staff(u); AC.ensure(); const l = one('SELECT id, name, batch_id, ai_sum FROM lectures WHERE id=?', int(params.id)) || fail(404, 'مش موجودة'); const b = canB(u, l.batch_id); if (!l.ai_sum) fail(400, 'اعمل الملخص الأول');
    const chat = body.to === 'chan' ? (boss(u), b.chan_id) : (one('SELECT tg_id FROM users WHERE id=?', u.id) || {}).tg_id; if (!chat) fail(400, body.to === 'chan' ? 'اكتب رقم القناة الخاصة للدفعة الأول' : 'اربط حسابك بالبوت الأول');
    const buf = Buffer.from(`${l.name}\n\n${l.ai_sum}\n`, 'utf8'); await require('./bot').sendFile('sendDocument', 'document', chat, buf, `${l.name.replace(/[^\w\- ]+/g, '').slice(0, 50) || 'summary'} - summary.txt`, `📒 ملخص: ${l.name}`, 'text/plain'); return { ok: true };
  });
  route('GET', '/api/ac/plan', async ({ u, q }) => { staff(u); const b = canB(u, int(q.batch_id)); return wrap(() => AC.studyPlan(b.id, int(q.module_id))); });
  route('POST', '/api/ac/plan/send', async ({ u, body }) => {
    staff(u); const b = canB(u, int(body.batch_id)); const p = await wrap(() => AC.studyPlan(b.id, int(body.module_id)));
    const chat = body.to === 'chan' ? (boss(u), b.chan_id) : (one('SELECT tg_id FROM users WHERE id=?', u.id) || {}).tg_id; if (!chat) fail(400, body.to === 'chan' ? 'اكتب رقم القناة الخاصة للدفعة الأول' : 'اربط حسابك بالبوت الأول');
    await require('./bot').send(chat, p.text); return { ok: true };
  });
  route('GET', '/api/ac/gaps', async ({ u, q }) => { staff(u); const b = canB(u, int(q.batch_id)); return AC.gaps(b.id, int(q.module_id)); });
  route('GET', '/api/ac/retention', async ({ u }) => { boss(u); const ids = L.batchIds(u) || all('SELECT id FROM batches WHERE active=1').map(x => x.id); return AC.retention(ids); });
  route('POST', '/api/ac/retention/:id/ideas', async ({ u, p: params }) => { boss(u); const b = canB(u, int(params.id)); return wrap(() => AC.retentionIdeas(b.id)); });
};
