'use strict';
// v2.45 routes: revisions every 3 lectures per doctor (by subject) · what the automatic work of a batch will use
const D = require('./db');
const { fail } = require('./actions');
const int = v => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : null);
module.exports = function register(route) {
  route('GET', '/api/revisions/plan', async ({ u }) => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); return require('./rev3').view(u); });
  // v2.46.15 send a due revision from the page / link a hand-made revision to its lectures
  const rvStaff = u => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); };
  route('POST', '/api/revisions/send', async ({ u, body }) => { rvStaff(u); try { return await require('./rev3').sendNow(u, int(body.batch_id), String(body.gk || ''), int(body.doctor_id)); } catch (e) { fail(e.status || 400, e.message); } });
  route('GET', '/api/revisions/:id/covers', async ({ u, p }) => { rvStaff(u); try { return require('./rev3').coverChoices(u, int(p.id)); } catch (e) { fail(e.status || 400, e.message); } });
  route('PUT', '/api/revisions/:id/covers', async ({ u, p, body }) => { rvStaff(u); try { return require('./rev3').linkCovers(u, int(p.id), body.covers); } catch (e) { fail(e.status || 400, e.message); } });
  route('PUT', '/api/revisions/batch/:id', async ({ u, p, body }) => { rvStaff(u); try { return require('./rev3').setMode(u, int(p.id), String(body.mode || '')); } catch (e) { fail(e.status || 400, e.message); } }); // v2.46.24
  route('PUT', '/api/revisions/module/:id', async ({ u, p, body }) => { rvStaff(u); try { return require('./rev3').setModule(u, int(p.id), !!body.no_rev); } catch (e) { fail(e.status || 400, e.message); } });
  route('PUT', '/api/revisions/settings', async ({ u, body }) => { if (u.role !== 'admin') fail(403, 'للأدمن بس'); const set = (k, v) => D.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
    if ('every' in body) { const n = int(body.every); if (!(n >= 2 && n <= 10)) fail(400, 'من 2 لـ 10 محاضرات'); set('rev_every', n); } if ('on' in body) set('rev3_on', body.on ? '1' : '0'); D.audit(u.id, 'rev3_settings', body); return { ok: true }; });
  // v2.45 «🚀 الفريق يكمّلها» for a leader file (any batch)
  route('POST', '/api/lfiles/:id/dup-ok', async ({ u, p }) => { try { return require('./autocoord').dupOk(u, int(p.id)); } catch (e) { fail(e.status || 400, e.message); } }); // v2.46.12
  // v2.46.14 «📋 مراجعة الرفع على نيرديو» (admin)
  // v2.46.15 the follower and the supervisor see their batches too (they review the uploads)
  const rvB = u => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); return u.role === 'admin' ? null : (require('./logic').batchIds(u) || []); };
  const rvL = (u, id) => { const b = rvB(u), l = D.one('SELECT batch_id FROM lectures WHERE id=?', id); if (!l || (b && !b.includes(l.batch_id))) fail(404, 'مش موجود'); };
  route('GET', '/api/nerdio/upload-review', async ({ u, q }) => require('./nxreview').view(q.day, rvB(u)));
  route('POST', '/api/nerdio/upload-review/:id/check', async ({ u, p }) => { rvL(u, int(p.id)); try { return await require('./nxreview').recheck(u, int(p.id)); } catch (e) { fail(e.status || 400, e.message); } });
  route('POST', '/api/nerdio/upload-review/:id/ok', async ({ u, p }) => { rvL(u, int(p.id)); try { return require('./nxreview').markOk(u, int(p.id)); } catch (e) { fail(e.status || 400, e.message); } });
  route('GET', '/api/lfiles-autodup', async ({ u }) => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); return require('./autocoord').dupReview(u); });
  // v2.46.20 where it goes up on Nerdio (first review / the file's card): the course's parts and folders, the suggested place, choose / add a part or a folder
  const NPx = () => require('./nxplace'), npErr = e => fail(e.status || 400, e.message);
  route('GET', '/api/lfiles/:id/nx-place', async ({ u, p, q }) => { try { return await NPx().options(u, int(p.id), { subject_id: int(q.subject_id) }); } catch (e) { npErr(e); } }); // v2.53 ?subject_id: the suggestion for the subject just chosen
  route('PUT', '/api/lfiles/:id/nx-place', async ({ u, p, body }) => { try { return await NPx().choose(u, int(p.id), String((body && body.section_id) || '')); } catch (e) { npErr(e); } });
  route('POST', '/api/lfiles/:id/nx-place/new', async ({ u, p, body }) => { try { return await NPx().create(u, int(p.id), body && body.parent_id ? String(body.parent_id) : null, String((body && body.title) || ''), !!(body && body.force)); } catch (e) { npErr(e); } });
  // v2.46.21 the same for a lecture (a revision / anything sent to a doctor): editable until it's up on Nerdio
  route('GET', '/api/lectures/:id/nx-place', async ({ u, p }) => { try { return await NPx().options(u, 'L' + int(p.id)); } catch (e) { npErr(e); } });
  route('PUT', '/api/lectures/:id/nx-place', async ({ u, p, body }) => { try { return await NPx().choose(u, 'L' + int(p.id), String((body && body.section_id) || '')); } catch (e) { npErr(e); } });
  route('POST', '/api/lectures/:id/nx-place/new', async ({ u, p, body }) => { try { return await NPx().create(u, 'L' + int(p.id), body && body.parent_id ? String(body.parent_id) : null, String((body && body.title) || ''), !!(body && body.force)); } catch (e) { npErr(e); } });
  // the send screen, before the lecture exists: where it would go (module + type + subject)
  route('GET', '/api/nx-place/preview', async ({ u, q }) => { if (!u || !['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); try { return await NPx().preview(int(q.module_id), String(q.type || 'theory'), int(q.subject_id) || null); } catch (e) { npErr(e); } });
  route('GET', '/api/lfiles/:id/team', async ({ u, p, q }) => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); const f = D.one('SELECT * FROM lfiles WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); const AC = require('./autocoord'); AC.ensure(); const L = require('./logic'), ids = L.batchIds(u); const sid0 = int(q.subject_id) || AC.sidOf(f), fx = int(q.subject_id) ? { ...f, subject_id: int(q.subject_id) } : f; AC.edEnsure(); return { edit_mode: AC.editMode(), edit_wait: !!(f.edit_wait_at && !f.edit_sent_at), subject_id: sid0 || null, subjects: AC.batchSubjects(f.batch_id), doctors: sid0 ? AC.teamDoctors(fx) : [], batch_id: f.batch_id, batches: D.all('SELECT id, code FROM batches WHERE active=1 ORDER BY code').filter(b => !ids || ids.includes(b.id)), mode: require('./guide').cfgOf(f.batch_id).mode, type: f.type || null, cmp_level: (() => { try { const c = require('./leaders').cmpOf(f); return c && c.level === 'unread' ? 'unread' : f.cmp_level || null; } catch { return f.cmp_level || null; } })(), guide_msg: (() => { const st = AC.teamState(f); return st ? st.msg : null; })(),
    subject_set: f.subject_id ? (() => { const w = f.by_user ? D.one('SELECT name, role FROM users WHERE id=?', f.by_user) : null; return { id: f.subject_id, name: (D.one('SELECT name FROM subjects WHERE id=?', f.subject_id) || {}).name || f.subject_name || null, by: w ? (w.role === 'admin' ? `الأدمن (${w.name})` : w.role === 'cs' ? `خدمة العملاء (${w.name})` : w.name) : 'الليدر' }; })() : null /* v2.53 who set the subject: changing it asks first */ }; });
  route('POST', '/api/lfiles/:id/team', async ({ u, p, body }) => { const AC = require('./autocoord'); try { return await AC.teamGo(u, int(p.id), int(body.doctor_id), { batch_id: int(body.batch_id), reason: body.reason, subject_id: int(body.subject_id), again: !!body.again, type: body.type ? String(body.type) : undefined, place_skip: !!body.place_skip, place_new: !!body.place_new, edit: ['auto', 'manual', 'none'].includes(body.edit) ? body.edit : undefined, sure: body.sure === true || body.sure === 1 || body.sure === '1' }); } catch (e) { fail(e.status || 400, e.message); } });
  // v2.50 «هعدل الملف بنفسي»: upload the edited copy → «ابعت الملف ده للدكتور» (or cancel it to go back to the usual way)
  route('POST', '/api/lfiles/:id/edited', async ({ u, p, files = {} }) => { try { return await require('./autocoord').editUpload(u, int(p.id), files.file); } catch (e) { fail(e.status || 400, e.message); } });
  route('POST', '/api/lfiles/:id/edited/send', async ({ u, p }) => { try { return await require('./autocoord').editSend(u, int(p.id)); } catch (e) { fail(e.status || 400, e.message); } });
  route('POST', '/api/lfiles/:id/edited/cancel', async ({ u, p }) => { try { return require('./autocoord').editCancel(u, int(p.id)); } catch (e) { fail(e.status || 400, e.message); } });
  route('GET', '/api/lfiles-editwait', async ({ u }) => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); return require('./autocoord').editWaiting(u); });
  route('POST', '/api/ac/jobs/:id/missed', async ({ u, p, body }) => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); const slide = int(body.slide), hint = String(body.hint || '').trim().slice(0, 300); if (!(slide >= 1)) fail(400, 'اكتب رقم السلايد'); if (hint.length < 2) fail(400, 'اكتب وصف اللي فات');
    const j = D.one('SELECT batch_id FROM ac_jobs WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); const ids = require('./logic').batchIds(u); if (ids && !ids.includes(j.batch_id)) fail(403, 'مش مسموح'); try { return await require('./autocoord').fixMissed(u, int(p.id), slide, hint); } catch (e) { fail(e.status || 400, e.message); } });
  // v2.46.1 «🧾 سجل عمليات نيرديو»: everything done on Nerdio from the customer-service bot (and its requests), by day / person / student
  route('GET', '/api/nerdio-log', async ({ u, q }) => { if (!['admin', 'supervisor', 'cs'].includes(u.role)) fail(403, 'مش مسموح'); const CSB = require('./csbot'); CSB.ensure();
    const day = /^\d{4}-\d{2}-\d{2}$/.test(q.day || '') ? q.day : null, from = day ? Date.parse(day + 'T00:00:00+02:00') : Date.now() - 30 * 864e5, to = day ? from + 864e5 : Date.now() + 1;
    const rows = D.all(`SELECT a.id, a.action, a.nerdio_id, a.student, a.detail, a.ok, a.risk, a.at, a.user_id, us.name by_name FROM cs_actions a LEFT JOIN users us ON us.id=a.user_id WHERE a.at>=? AND a.at<?${int(q.user) ? ' AND a.user_id=?' : ''} ORDER BY a.id DESC LIMIT 1000`, from, to, ...(int(q.user) ? [int(q.user)] : []));
    const s = String(q.q || '').trim().toLowerCase(); const list = s ? rows.filter(r => `${r.student || ''} ${r.detail || ''} ${r.nerdio_id || ''}`.toLowerCase().includes(s)) : rows;
    const who = D.all("SELECT DISTINCT us.id, us.name FROM cs_actions a JOIN users us ON us.id=a.user_id WHERE a.at>=? ORDER BY us.name", Date.now() - 90 * 864e5);
    return { list, who, day, failed: list.filter(r => !r.ok).length }; });
  route('GET', '/api/lfiles-changes', async ({ u }) => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); return require('./autocoord').changesView(u); });
  // v2.45.1 a university's logos (examples for the cleaning)
  const C = () => require('./clean'), adm = u => { if (u.role !== 'admin') fail(403, 'للأدمن بس'); };
  const view = uid => C().uniLogos(uid).map(l => ({ name: l.name, src: `data:${/png$/i.test(l.name) ? 'image/png' : 'image/jpeg'};base64,${require('node:fs').readFileSync(l.file).toString('base64')}` }));
  route('GET', '/api/universities/:id/logos', async ({ u, p }) => { adm(u); return view(int(p.id)); });
  route('POST', '/api/universities/:id/logos', async ({ u, p, files }) => { adm(u); const f = files.file || files.logo || fail(400, 'ابعت صورة اللوجو'); D.one('SELECT 1 x FROM universities WHERE id=?', int(p.id)) || fail(404, 'الجامعة مش موجودة'); try { C().addUniLogo(int(p.id), f.buf, f.name); } catch (e) { fail(e.status || 400, e.message); } D.audit(u.id, 'uni_logo', { uni: int(p.id) }); return view(int(p.id)); });
  route('DELETE', '/api/universities/:id/logos/:name', async ({ u, p }) => { adm(u); C().delUniLogo(int(p.id), String(p.name || '')); return view(int(p.id)); });
  route('GET', '/api/ac/batch-cfg/:id', async ({ u, p }) => { if (!['admin', 'supervisor'].includes(u.role)) fail(403, 'مش مسموح'); const G = require('./guide'); G.ensure(); return G.cfgOf(int(p.id)); });
};
