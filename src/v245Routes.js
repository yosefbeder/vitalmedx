'use strict';
// v2.45 routes: revisions every 3 lectures per doctor (by subject) · what the automatic work of a batch will use
const D = require('./db');
const { fail } = require('./actions');
const int = v => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : null);
module.exports = function register(route) {
  route('GET', '/api/revisions/plan', async ({ u }) => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); return require('./rev3').view(u); });
  route('PUT', '/api/revisions/settings', async ({ u, body }) => { if (u.role !== 'admin') fail(403, 'للأدمن بس'); const set = (k, v) => D.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
    if ('every' in body) { const n = int(body.every); if (!(n >= 2 && n <= 10)) fail(400, 'من 2 لـ 10 محاضرات'); set('rev_every', n); } if ('on' in body) set('rev3_on', body.on ? '1' : '0'); D.audit(u.id, 'rev3_settings', body); return { ok: true }; });
  // v2.45 «🚀 الفريق يكمّلها» for a leader file (any batch)
  route('GET', '/api/lfiles/:id/team', async ({ u, p }) => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); const f = D.one('SELECT * FROM lfiles WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); const AC = require('./autocoord'); AC.ensure(); return { doctors: AC.teamDoctors(f) }; });
  route('POST', '/api/lfiles/:id/team', async ({ u, p, body }) => { const AC = require('./autocoord'); try { return await AC.teamGo(u, int(p.id), int(body.doctor_id)); } catch (e) { fail(e.status || 400, e.message); } });
  // v2.45.1 a university's logos (examples for the cleaning)
  const C = () => require('./clean'), adm = u => { if (u.role !== 'admin') fail(403, 'للأدمن بس'); };
  const view = uid => C().uniLogos(uid).map(l => ({ name: l.name, src: `data:${/png$/i.test(l.name) ? 'image/png' : 'image/jpeg'};base64,${require('node:fs').readFileSync(l.file).toString('base64')}` }));
  route('GET', '/api/universities/:id/logos', async ({ u, p }) => { adm(u); return view(int(p.id)); });
  route('POST', '/api/universities/:id/logos', async ({ u, p, files }) => { adm(u); const f = files.file || files.logo || fail(400, 'ابعت صورة اللوجو'); D.one('SELECT 1 x FROM universities WHERE id=?', int(p.id)) || fail(404, 'الجامعة مش موجودة'); try { C().addUniLogo(int(p.id), f.buf, f.name); } catch (e) { fail(e.status || 400, e.message); } D.audit(u.id, 'uni_logo', { uni: int(p.id) }); return view(int(p.id)); });
  route('DELETE', '/api/universities/:id/logos/:name', async ({ u, p }) => { adm(u); C().delUniLogo(int(p.id), String(p.name || '')); return view(int(p.id)); });
  route('GET', '/api/ac/batch-cfg/:id', async ({ u, p }) => { if (!['admin', 'supervisor'].includes(u.role)) fail(403, 'مش مسموح'); const G = require('./guide'); G.ensure(); return G.cfgOf(int(p.id)); });
};
