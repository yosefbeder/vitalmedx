'use strict';
// v2.40 routes: «تعليمات مسؤول التلخيص», explanation model per university (owner only), guide costs per university
const D = require('./db');
const { fail } = require('./actions');
const { one, all, run } = D;
const int = v => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : null);
const setS = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));

module.exports = function register(route) {
  const G = require('./guide'), CL = require('./claude');
  const admin = u => { if (u.role !== 'admin') fail(403, 'للأدمن بس'); };
  const owner = u => { if (!u.owner_id) fail(403, 'لمالك المنصة بس'); };
  const wrap = async fn => { try { return await fn(); } catch (e) { if (e.status) fail(e.status, e.message); throw e; } };

  // the instructions file + the rules learned from corrections waiting for approval
  route('GET', '/api/guide/rules', async ({ u }) => { admin(u); return G.rulesView(); });
  route('PUT', '/api/guide/rules', async ({ u, body }) => { admin(u); return wrap(() => G.setRules(body.text)); });
  route('POST', '/api/guide/rules/props/:id', async ({ u, p, body }) => { admin(u); return wrap(() => G.decideProp(u, int(p.id), !!body.ok, body.text)); });
  route('POST', '/api/guide/rules/props', async ({ u, body }) => { admin(u); const t = String(body.text || '').trim(); if (!t) fail(400, 'اكتب التعليمة'); G.ensure(); return wrap(() => G.decideProp(u, Number(run('INSERT INTO rule_props(text,src,by_id,at) VALUES(?,?,?,?)', t.slice(0, 300), 'owner', u.id, Date.now()).lastInsertRowid), true)); });

  // how hard the guide questions are: % easy / medium / hard for the academy, and per university if different
  route('GET', '/api/guide/qmix', async ({ u }) => { admin(u); let per = {}; try { per = JSON.parse(D.setting('q_mix_u') || '{}') || {}; } catch { /* */ }
    return { academy: G.mixFor(null), per, unis: all('SELECT id, name FROM universities ORDER BY name').map(x => ({ ...x, mix: per[x.id] || null })) }; });
  route('PUT', '/api/guide/qmix', async ({ u, body }) => { admin(u);
    const ok = m => { const e = int(m.easy), md = int(m.medium), h = int(m.hard); if ([e, md, h].some(x => x == null || x < 0 || x > 100) || e + md + h !== 100) fail(400, 'النسب لازم مجموعها 100'); return { easy: e, medium: md, hard: h }; };
    if (body.uni_id) { let per = {}; try { per = JSON.parse(D.setting('q_mix_u') || '{}') || {}; } catch { /* */ } const id = int(body.uni_id); if (!one('SELECT 1 FROM universities WHERE id=?', id)) fail(400, 'الجامعة مش موجودة');
      if (body.mix) per[id] = ok(body.mix); else delete per[id]; setS('q_mix_u', JSON.stringify(per)); }
    else setS('q_mix', JSON.stringify(ok(body.mix || {})));
    return { ok: true, academy: G.mixFor(null) }; });
  // the models on the key, each with the approximate cost of a 40-slide lecture
  const modelsMap = () => { try { return JSON.parse(D.setting('guide_models') || '{}') || {}; } catch { return {}; } };
  route('GET', '/api/ai/models', async ({ u, q }) => {
    owner(u); G.ensure(); const list = await wrap(() => CL.listModels()), n = Math.max(5, Math.min(250, int(q.slides) || 40)), t = G.tokensOf(n), rate = Number(D.setting('usd_egp') || 55), r2 = x => Math.round(x * 100) / 100;
    const qUsd = G.priceUsd(list.main, t.qin, t.qout);
    const models = list.models.map(id => { const pr = CL.knownPrice(id); if (!pr) return { id, known: false };
      const e = G.priceUsd(id, t.ein, t.eout); return { id, known: true, price: pr, explain_usd: r2(e), full_usd: r2(e + qUsd), full_egp: Math.round((e + qUsd) * rate), main: id === list.main }; });
    const map = modelsMap();
    return { slides: n, main: list.main, provider: list.provider, questions_usd: r2(qUsd), models, can_batch: CL.canBatch(), diag_main: D.setting('guide_diag_main') === '1', lib: D.setting('guide_lib') !== '0',
      unis: all('SELECT id, name FROM universities ORDER BY name').map(x => ({ ...x, model: map[x.id] || null })) };
  });
  route('PUT', '/api/ai/guide-models', async ({ u, body }) => {
    owner(u); const map = modelsMap(), uid = int(body.uni_id); if (!uid || !one('SELECT 1 FROM universities WHERE id=?', uid)) fail(400, 'اختار الجامعة');
    const m = String(body.model || '').trim().slice(0, 80); if (m && !CL.knownPrice(m)) fail(400, 'الموديل ده سعره مش معروف. اكتب سعره الأول');
    if (m) map[uid] = m; else delete map[uid]; setS('guide_models', JSON.stringify(map)); D.audit(u.id, 'guide_model', { uni: uid, model: m || null }); return { ok: true, map };
  });
  route('PUT', '/api/ai/prices', async ({ u, body }) => {
    owner(u); const m = String(body.model || '').trim().toLowerCase().slice(0, 80); if (!m) fail(400, 'اكتب اسم الموديل');
    const cp = CL.customPrices(), pin = Number(body.in), pout = Number(body.out);
    if (pin > 0 && pout > 0) cp[m] = [pin, pout]; else delete cp[m]; setS('ai_prices', JSON.stringify(cp)); return { ok: true, prices: cp };
  });
  route('PUT', '/api/ai/guide-opts', async ({ u, body }) => {
    owner(u); if ('diag_main' in body) setS('guide_diag_main', body.diag_main ? '1' : '0'); if ('lib' in body) setS('guide_lib', body.lib ? '1' : '0'); return { ok: true };
  });
  // what the guides cost, overall and per university (explanation vs questions)
  route('GET', '/api/ai/guide-costs', async ({ u, q }) => {
    owner(u); G.ensure(); const from = q.from ? Date.parse(q.from + 'T00:00:00Z') : Date.now() - 30 * 86400e3, to = q.to ? Date.parse(q.to + 'T23:59:59Z') : Date.now() + 1;
    const rows = all(`SELECT g.uni_id, un.name uni, COUNT(*) n, SUM(COALESCE(g.slides,0)) slides, SUM(COALESCE(g.cost,0)) cost, SUM(COALESCE(g.cost_explain,0)) ce, SUM(COALESCE(g.cost_q,0)) cq, SUM(COALESCE(g.lib_hits,0)) lib, SUM(CASE WHEN g.reused_from IS NOT NULL THEN 1 ELSE 0 END) reused, GROUP_CONCAT(DISTINCT g.model_explain) models
      FROM guides g LEFT JOIN universities un ON un.id=g.uni_id WHERE g.created_at>=? AND g.created_at<? AND g.status='done' GROUP BY g.uni_id ORDER BY cost DESC`, from, to);
    const r2 = x => Math.round((x || 0) * 100) / 100, tot = rows.reduce((a, r) => ({ n: a.n + r.n, cost: a.cost + r.cost, ce: a.ce + r.ce, cq: a.cq + r.cq }), { n: 0, cost: 0, ce: 0, cq: 0 });
    return { total: { guides: tot.n, usd: r2(tot.cost), explain_usd: r2(tot.ce), questions_usd: r2(tot.cq), per_guide: tot.n ? r2(tot.cost / tot.n) : 0 }, unis: rows.map(r => ({ uni_id: r.uni_id, uni: r.uni || 'من غير جامعة', guides: r.n, slides: r.slides, usd: r2(r.cost), explain_usd: r2(r.ce), questions_usd: r2(r.cq), per_guide: r.n ? r2(r.cost / r.n) : 0, lib_slides: r.lib, reused: r.reused, models: r.models })) };
  });
};
