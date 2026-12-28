'use strict';
// v2.44 routes: students to follow up · calls · campaign replies & rephrasing · profit per module · video watching · ready for automatic · morning message
const D = require('./db');
const { fail } = require('./actions');
const { one, all } = D;
const int = v => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : null);
module.exports = function register(route) {
  const V = require('./v244');
  const csOk = u => { if (!['admin', 'supervisor', 'cs'].includes(u.role)) fail(403, 'لخدمة العملاء والمشرف والأدمن'); };
  const owner = u => { if (!u.owner_id) fail(403, 'للمالك بس'); };
  const boss = u => { if (!['admin', 'supervisor'].includes(u.role)) fail(403, 'للأدمن والمشرف بس'); };
  const wrap = async fn => { try { return await fn(); } catch (e) { if (e.status) fail(e.status, e.message); throw e; } };

  // 📋 students to follow up
  route('GET', '/api/v244/follow', async ({ u, q }) => { csOk(u); return { rows: V.follows({ status: q.status }) }; });
  route('POST', '/api/v244/follow/:id', async ({ u, p, body }) => { csOk(u); return wrap(() => V.followAct(u, int(p.id), String(body.act || ''), body)); });
  route('POST', '/api/v244/follow-from-inbox/:id', async ({ u, p, body }) => { csOk(u); const x = one('SELECT * FROM tg_inbox WHERE id=?', int(p.id)) || fail(404, 'الرسالة مش موجودة');
    const om = x.out_id ? one('SELECT * FROM out_msgs WHERE id=?', x.out_id) : null;
    const id = V.addFollow({ src: 'manual', inbox_id: x.id, nerdio_id: om && om.student, name: (om && om.name) || x.name, tg_name: x.name, username: x.username || (om && om.username), tg_user: x.tg_user, phone: om && om.phone, message: x.text, reason: String(body.reason || '').slice(0, 300) || 'محتاج متابعة' });
    return { ok: true, id }; });
  // 📞 calls
  route('GET', '/api/v244/calls', async ({ u }) => { csOk(u); return { rows: V.calls() }; });
  // campaigns: 3 versions of an idea, and the replies of one campaign
  route('POST', '/api/v244/rephrase', async ({ u, body }) => { csOk(u); const idea = String(body.idea || '').trim().slice(0, 1500); if (!idea) fail(400, 'اكتب الفكرة');
    const CL = require('./claude'); if (!CL.enabled()) fail(400, 'الصياغة الأوتوماتيك مش متاحة دلوقتي، اكتب الرسالة بنفسك');
    const brand = D.setting('brand') || 'الأكاديمية', kind = body.kind === 'feedback' ? 'رسالة بتطلب رأي الطالب (فيدباك) بأسئلة قصيرة واضحة' : 'رسالة للطلبة';
    const t = await CL.ask(`إنت مسؤول تواصل مع طلبة طب في ${brand}. اكتب ${kind} بالعامية المصرية المحترمة، من غير مبالغة ولا إيموجي كتير، تبدأ بـ «{name}» مكان اسم الطالب. رجّع JSON بس: {"v":["...","...","..."]} — 3 صيغ مختلفة فعلًا لنفس الفكرة، كل واحدة أقل من 600 حرف.`, [{ role: 'user', content: idea }], 1500, { kind: 'outreach' });
    let v = []; try { v = (JSON.parse(String(t || '').replace(/^```json?|```$/g, '').trim()).v || []).map(x => String(x).slice(0, 900)).slice(0, 3); } catch { v = []; }
    if (!v.length) fail(502, 'مقدرتش أكتب صيغ دلوقتي، جرّب تاني'); return { versions: v }; });
  route('GET', '/api/v244/camps/:id/replies', async ({ u, p }) => { csOk(u); const OR = require('./outreach'); OR.ensure(); const c = OR.camp(int(p.id)) || fail(404, 'الحملة مش موجودة');
    try { require('./camp250').ensure(); } catch { /* */ } // v2.50 the replies on Nerdio too, beside Telegram's
    const rows = all("SELECT id, name, username, COALESCE(reply, nx_reply) reply, COALESCE(reply_at, nx_reply_at) reply_at, reply_kind, info, CASE WHEN reply IS NOT NULL THEN 'tg' ELSE 'nx' END reply_on, promise_at, stop_at FROM out_msgs WHERE camp_id=? AND (reply IS NOT NULL OR nx_reply IS NOT NULL) ORDER BY COALESCE(reply_at, nx_reply_at)", c.id);
    const mods = {}; for (const r of rows) { let k = '—'; try { k = (JSON.parse(r.info || '{}').module) || '—'; } catch { /* */ } (mods[k] ||= []).push(r); }
    return { camp: { id: c.id, kind: c.kind, title: c.title }, total: (one('SELECT COUNT(*) n FROM out_msgs WHERE camp_id=?', c.id) || {}).n || 0, replies: rows, by_module: Object.entries(mods).map(([m, xs]) => ({ module: m, n: xs.length })) }; });
  // 💰 💬 🎬 ⚙️ for the owner
  route('GET', '/api/v244/profit', async ({ u }) => { owner(u); return wrap(() => V.profit()); });
  route('GET', '/api/v244/watch', async ({ u, q }) => { owner(u); return V.watch({ min: int(q.min) }); });
  route('POST', '/api/v244/watch/run', async ({ u }) => { owner(u); const a = D.aid(); setImmediate(() => D.withAcademy(a, () => V.watchTick(200)).catch(e => console.error('watch', e.message))); return { started: true }; });
  route('GET', '/api/v244/readiness', async ({ u }) => { boss(u); return { rows: V.readiness() }; });
  route('GET', '/api/v244/morning', async ({ u }) => { owner(u); return { items: V.morningItems() }; });
  route('POST', '/api/v244/morning/send', async ({ u }) => { owner(u); return wrap(() => V.morning(true)); });
};
