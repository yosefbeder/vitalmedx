'use strict';
// v2.40 routes: the academy's Telegram account (login), «Nerdio» folder, messages to students, the students' CS bot, last year's modules
const D = require('./db');
const L = require('./logic');
const { fail } = require('./actions');
const { one, all, run } = D;
const int = v => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : null);
const str = (v, n = 200) => (v == null ? '' : String(v).trim().slice(0, n));
const setS = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

module.exports = function register(route) {
  const TU = require('./tguser'), TF = require('./tgfolder'), OR = require('./outreach'), CSB = require('./csbot'), OY = require('./oldyear');
  const admin = u => { if (u.role !== 'admin') fail(403, 'للأدمن بس'); };
  const owner = u => { if (!u.owner_id) fail(403, 'لمالك المنصة بس'); };
  const csOk = u => { if (!['admin', 'cs'].includes(u.role)) fail(403, 'لخدمة العملاء والأدمن بس'); };
  const boss = u => { if (!['admin', 'supervisor'].includes(u.role)) fail(403, 'للأدمن والمشرف بس'); };
  const csBoss = u => { if (!['admin', 'cs', 'supervisor'].includes(u.role)) fail(403, 'مش مسموح'); };
  const staff = u => { if (!['admin', 'supervisor', 'coordinator', 'cs'].includes(u.role)) fail(403, 'مش مسموح'); };
  const wrap = async fn => { try { return await fn(); } catch (e) { if (e.status) fail(e.status, e.message); throw e; } };
  const modOk = (u, mid) => { const m = one('SELECT * FROM modules WHERE id=?', mid) || fail(404, 'المديول مش موجود'); const ids = L.batchIds(u); if (ids && !ids.includes(m.batch_id)) fail(403, 'مش مسموح'); return m; };

  /* ---------- the academy's own Telegram account ---------- */
  const MEMO = new Map(), memo = async (k, ms, f) => { const key = D.aid() + '|' + k, h = MEMO.get(key); if (h && Date.now() - h.at < ms) return h.v; const v = await f(); MEMO.set(key, { at: Date.now(), v }); return v; }; // v2.46.13 Telegram account pages: kept 2 minutes
  route('GET', '/api/tgu/status', async ({ u, q }) => { admin(u); if (q.fresh) MEMO.clear(); return { ...(await memo('tgu', 120e3, () => TU.status())), folder: TF.cfg(), out: OR.cfg() }; });
  route('POST', '/api/tgu/login', async ({ u, body }) => { owner(u); MEMO.clear(); return wrap(async () => {
    if (body.step === 'phone') return TU.loginStart(str(body.phone, 30));
    if (body.step === 'code') return TU.loginCode(str(body.code, 12));
    if (body.step === 'password') return TU.loginPassword(String(body.password || '').slice(0, 200));
    fail(400, 'خطوة غلط'); }).then(r => { D.audit(u.id, 'tgu_login', { step: body.step }); return r; }); });
  route('POST', '/api/tgu/logout', async ({ u }) => { owner(u); MEMO.clear(); D.audit(u.id, 'tgu_logout'); return wrap(() => TU.logout()); });

  /* ---------- «Nerdio» folder ---------- */
  route('GET', '/api/tgfolder', async ({ u }) => { admin(u); return TF.view(); });
  route('PUT', '/api/tgfolder', async ({ u, body }) => { owner(u); MEMO.clear();
    if ('on' in body) setS('tgf_on', body.on ? '1' : '0'); if (body.name !== undefined) setS('tgf_name', str(body.name, 12) || 'Nerdio');
    if (body.time !== undefined) { if (!HM.test(body.time)) fail(400, 'الميعاد لازم HH:MM'); setS('tgf_time', body.time); } return TF.view(); });
  route('POST', '/api/tgfolder/sync', async ({ u }) => { admin(u); MEMO.clear(); const a = D.aid(); setImmediate(() => D.withAcademy(a, async () => { try { require('./modules').linkLectures(); } catch { /* */ } try { await OY.syncNerdio(); } catch (e) { console.error('nx pull', e.message); } return TF.sync(true); }).then(r => run("INSERT INTO settings(key,value) VALUES('tgf_backlog',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", r.left ? '1' : '0')).catch(e => console.error('tgf sync', e.message))); return { started: true }; });

  /* ---------- messages to students (installments, renewals, custom) ---------- */
  const filt = b => ({ states: Array.isArray(b.states) ? b.states.map(String).filter(k => /^(now|new|wait|gone|sub|rocket|gift|lead|star|warn|red|lock|all|hes)$/.test(k)).slice(0, 14) : null, sample: Math.max(0, Math.min(500, Number(b.sample) || 0)) || null, seed: b.seed ? String(b.seed).slice(0, 40) : null, courses: Array.isArray(b.courses) && b.courses.length ? b.courses.map(String) : null, not_courses: Array.isArray(b.not_courses) && b.not_courses.length ? b.not_courses.map(String) : null, pay: ['debt', 'overdue', 'paid'].includes(b.pay) ? b.pay : null, message: str(b.message, 3000) || null, offer: b.offer !== undefined ? str(b.offer, 500) : undefined, title: str(b.title, 100) || null,
    batches: Array.isArray(b.batches) && b.batches.length ? b.batches.map(x => Math.trunc(Number(x))).filter(x => x > 0).slice(0, 60) : null, hes: ['link', 'price'].includes(b.hes) ? b.hes : null, next: Math.trunc(Number(b.next)) > 0 ? Math.trunc(Number(b.next)) : null, // v2.47.3 several batches · 🤔 the hesitant · 📅 a module starting soon
    ...camp(b) });
  // v2.50 «حملات الطلبة»: installment groups / counts / months (any of them), the marks or the whole batch, who's left out, channels, a start time, the follow-up, a file
  const bool = (v, d) => (v === undefined || v === null || v === '' ? d : v === true || v === 1 || v === '1' || v === 'true');
  const camp = b => { const i = b.inst && typeof b.inst === 'object' ? b.inst : {};
    return { inst: { groups: (Array.isArray(i.groups) ? i.groups : []).map(String).filter(g => ['cur', 'late1', 'late2'].includes(g)), late_n: (Array.isArray(i.late_n) ? i.late_n : []).map(Number).filter(n => [1, 2, 3].includes(n)), months: (Array.isArray(i.months) ? i.months : []).map(String).filter(m => /^\d{4}-\d{2}$/.test(m)).slice(0, 24), months_all: bool(i.months_all, false) },
      exclude: Array.isArray(b.exclude) ? b.exclude.map(String).slice(0, 3000) : null, only: onlyOf(b), ex_lead: b.ex_lead === undefined ? undefined : bool(b.ex_lead, true), ex_open: b.ex_open === undefined ? undefined : bool(b.ex_open, true), ex_warn: b.ex_warn === undefined ? undefined : !!b.ex_warn, ex_red: b.ex_red === undefined ? undefined : !!b.ex_red, ex_free: b.ex_free === undefined ? undefined : bool(b.ex_free, true),
      goal_courses: Array.isArray(b.goal_courses) && b.goal_courses.length ? b.goal_courses.map(String) : null, channels: (Array.isArray(b.channels) ? b.channels : String(b.channels || 'tg').split(',')).map(String).filter(c => ['tg', 'nx'].includes(c)),
      start_at: Number(b.start_at) > 0 ? Number(b.start_at) : null, followup: str(b.followup, 3000) || null, fu_days: Math.max(1, Math.min(14, int(b.fu_days) || 2)), fu_on: bool(b.fu_on, true), title: str(b.title, 120) || null,
      att: b.att ? String(b.att).slice(0, 200) : null, att_name: b.att_name ? String(b.att_name).slice(0, 120) : null, att_mime: b.att_mime ? String(b.att_mime).slice(0, 80) : null, fresh: bool(b.fresh, false),
      aim: b.aim !== undefined && b.aim !== null && b.aim !== '' && Number.isInteger(Number(b.aim)) && Number(b.aim) >= 0 && Number(b.aim) <= 100000 ? Number(b.aim) : null }; }; // v2.52 «اشتراكات»: the number aimed at (empty = 🟢 + half of 🟡)
  const onlyOf = b => (Array.isArray(b.only) && b.only.length ? b.only.slice(0, 500).map(x => String(x).slice(0, 60)) : null); // v2.50 a campaign for chosen students (💰 فلوس الشهر)
  const kindOk = k => (['overdue', 'winback', 'custom', 'feedback', 'collect', 'subs'].includes(k) ? k : fail(400, 'اختار نوع الرسايل'));
  const C2 = () => require('./camp250');
  // v2.50 «ابعتلي أنا الأول»: the message (with the first student's details), the follow-up and the file → the academy account's Saved Messages
  route('POST', '/api/outreach/test', async ({ u, body }) => { csOk(u); /* v2.50.2 customer service runs campaigns too */ return wrap(async () => { const k = kindOk(body.kind), f = filt(body); let s = null;
    if (body.sample !== false) { try { const aud = await OR.audience(k, { ...f, exclude: null }); s = aud[0] ? { name: aud[0].name, info: aud[0].info } : null; } catch { /* the made-up example */ } }
    return C2().testSend(k, { ...f, att_path: f.att ? C2().attOf(f.att) : null }, s); }); });
  route('POST', '/api/outreach/attach', async ({ u, files = {} }) => { csOk(u); return wrap(() => C2().saveAtt(files.file)); }); // the schedule (image / PDF) that goes with a campaign
  route('GET', '/api/outreach/templates', async ({ u }) => { csOk(u); return C2().tpls(); });
  route('POST', '/api/outreach/templates', async ({ u, body }) => { csOk(u); return wrap(() => C2().tplSave(u, body)); });
  route('DELETE', '/api/outreach/templates/:id', async ({ u, p }) => { admin(u); return C2().tplDel(int(p.id)); });
  route('GET', '/api/outreach/:id/students', async ({ u, p }) => { csOk(u); const c0 = OR.camp(int(p.id)) || fail(404, 'مش موجودة'); const rows = await C2().campStudentsLive(c0.id) /* v2.53 the prediction as it is now; an old campaign gets its own once */, c = OR.camp(c0.id) || c0; return { camp: c, rows }; }); // each student: aim, owes, state, paid
  route('POST', '/api/outreach/results', async ({ u }) => { csOk(u); return wrap(async () => ({ r: await C2().results(true) })); }); // read the results now (seen / answered / paid / subscribed)
  // v2.50 «هدفع يوم 10»: customer service sets the day (empty = clear) · «ماتبعتليش تاني»: the list, add one by hand, bring one back
  route('POST', '/api/outreach/msgs/:id/promise', async ({ u, p, body }) => { csOk(u); return wrap(() => C2().setPromise(u, int(p.id), body.date ? String(body.date) : '', str(body.note, 300))); });
  route('POST', '/api/outreach/msgs/:id/stop', async ({ u, p }) => { csOk(u); return wrap(() => C2().stopAdd(u, int(p.id))); });
  route('POST', '/api/outreach/msgs/:id/skip', async ({ u, p }) => { csOk(u); return wrap(() => C2().skipOne(u, int(p.id))); }); // v2.51 out of this campaign only
  route('GET', '/api/outreach/stops', async ({ u }) => { csOk(u); return C2().stopList(); });
  // v2.50.3 «🚪 مش مكمّلين» / «💳 بيقول دفع» (from his reply) and 🧪 test accounts
  route('GET', '/api/outreach/flags', async ({ u, q }) => { csOk(u); const k = ['gone', 'saypaid'].includes(q.kind) ? q.kind : 'gone'; return { rows: C2().flagList(k), counts: C2().flagCounts() }; });
  route('POST', '/api/outreach/flags/:id', async ({ u, p, body }) => { csOk(u); return wrap(() => C2().flagSet(u, int(p.id), String(body.state || ''))); });
  route('GET', '/api/outreach/tests', async ({ u }) => { csOk(u); return C2().testList(); });
  route('POST', '/api/outreach/tests', async ({ u, body }) => { csOk(u); return wrap(() => C2().testMark(u, str(body.student, 80), !!body.on, str(body.name || '', 120) || null)); });
  route('POST', '/api/outreach/stops/:student/undo', async ({ u, p }) => { csOk(u); return wrap(() => C2().stopUndo(u, decodeURIComponent(String(p.student)))); });
    // v2.50 the academy Telegram account read from here (no Chrome, no Telegram open): the newest chats and one chat's last messages. Reads only; nothing is marked read
  route('GET', '/api/tg-account/recent', async ({ u, q }) => { if (u.role !== 'admin') fail(403, 'للأدمن بس'); const TU = require('./tguser'); if (!await TU.ready()) fail(400, 'حساب التليجرام بتاع الأكاديمية مش متوصل');
    const C = require('./customers'); C.ensure(); const xs = await TU.recent(Math.min(200, Number(q.limit) || 40), q.unread === '1');
    return xs.map(x => { const c = D.one('SELECT c.id, c.code, c.name, b.code batch FROM cust c LEFT JOIN batches b ON b.id=c.batch_id WHERE c.tg_user=?', x.user_id) || (D.one('SELECT cust_id FROM cust_tg2 WHERE user_id=?', x.user_id) ? D.one('SELECT c.id, c.code, c.name, b.code batch FROM cust c LEFT JOIN batches b ON b.id=c.batch_id WHERE c.id=(SELECT cust_id FROM cust_tg2 WHERE user_id=?)', x.user_id) : null);
      const l = (() => { try { return D.one("SELECT name FROM leaders WHERE tg_id=? AND active=1", String(x.user_id)); } catch { return null; } })();
      return { user_id: x.user_id, chat_name: x.name, username: x.username, student: c ? { id: c.id, code: c.code, name: c.name, batch: c.batch } : null, leader: l ? l.name : null, last_at: x.last_at, from: x.last_out ? 'إحنا' : 'هو', text: x.text, media: x.media, unread: x.unread, seen: x.last_out ? !!x.read_out : null }; }); });
  route('GET', '/api/tg-account/chat/:uid', async ({ u, p, q }) => { if (u.role !== 'admin') fail(403, 'للأدمن بس'); const TU = require('./tguser'); if (!await TU.ready()) fail(400, 'حساب التليجرام بتاع الأكاديمية مش متوصل');
    let uid = /^\d{5,}$/.test(String(p.uid)) ? Number(p.uid) : null; if (!uid) { require('./customers').ensure(); const c = D.one('SELECT tg_user FROM cust WHERE upper(code)=upper(?)', decodeURIComponent(String(p.uid))); uid = c && c.tg_user; } if (!uid) fail(404, 'مش لاقي الشات ده (ابعت رقم التليجرام أو كود الطالب المربوط)');
    const ms = await TU.lastMsgs(uid, Math.min(200, Number(q.n) || 30)).catch(e => fail(e.status || 400, e.message));
    const c = D.one('SELECT c.code, c.name FROM cust c WHERE c.tg_user=?', uid);
    return { user_id: uid, student: c || null, msgs: ms.map(m => ({ at: m.at, from: m.out ? 'إحنا' : 'هو', text: m.text, media: m.media })) }; });
  route('GET', '/api/outreach-report', async ({ u }) => { csOk(u); return { lines: C2().reportLines() }; }); // the morning report's lines
  route('POST', '/api/outreach/preview', async ({ u, body }) => { csOk(u); return wrap(() => OR.preview(kindOk(body.kind), filt(body))); });
  route('POST', '/api/outreach', async ({ u, body }) => { csOk(u); return wrap(() => OR.create(u, kindOk(body.kind), filt(body))); });
  route('GET', '/api/outreach', async ({ u }) => { csOk(u); const camps = OR.list(); for (const c of camps) if (['subs', 'winback'].includes(c.kind) && c.aim == null && c.status !== 'cancelled') C2().backfillPred(c.id).catch(e => console.error('pred backfill', e.message)); /* v2.53 an old subscriptions campaign gets its predictions + aim (shown on the next load) */ return { camps, cfg: OR.cfg(), flags: C2().flagCounts() }; }); // v2.50.3 + the lists waiting for review
  route('GET', '/api/outreach/:id', async ({ u, p, q }) => { csOk(u); const c = OR.camp(int(p.id)) || fail(404, 'مش موجودة'); return { camp: c, msgs: OR.msgs(c.id, q) }; });
  route('GET', '/api/outreach/:id/no-contact', async ({ u, p }) => { csOk(u); return OR.noContact(int(p.id)); }); // phones: customer service calls them
  route('POST', '/api/outreach/:id/status', async ({ u, p, body }) => { csOk(u); return wrap(() => OR.setStatus(int(p.id), body.status)); });
  route('PATCH', '/api/outreach/:id', async ({ u, p, body }) => { csOk(u); return wrap(() => OR.edit(u, int(p.id), body || {})); }); // v2.52 ✏️ name, channels, message, follow-up, the number aimed at
  // v2.53 «🎯 طلبة ممكن يشتركوا»
  route('GET', '/api/outreach-likely', async ({ u, q }) => { csOk(u); return wrap(() => C2().likely(q || {})); });
  route('PUT', '/api/outreach-likely/cfg', async ({ u, body }) => { csOk(u); for (const [k, key] of [['g', 'likely_g_days'], ['y', 'likely_y_days'], ['r', 'likely_r_days']]) if (body[k] !== undefined) { const n = int(body[k]); if (!(n >= 1 && n <= 120)) fail(400, 'الأيام من 1 لـ 120'); setS(key, n); } if (body.remind !== undefined) setS('likely_remind', body.remind ? '1' : '0'); return C2().likelyCfg(); });
  route('PUT', '/api/outreach/settings', async ({ u, body }) => { admin(u);
    if (body.daily !== undefined) { const n = int(body.daily); if (!(n >= 1 && n <= 250)) fail(400, 'العدد في اليوم من 1 لـ 250'); setS('out_daily', n); } // v2.51 up to 250
    for (const k of ['from', 'to']) if (body[k] !== undefined) { if (!HM.test(body[k])) fail(400, 'المواعيد لازم HH:MM'); setS('out_' + k, body[k]); }
    if (body.gap_min !== undefined || body.gap_max !== undefined) { const a = int(body.gap_min), b = int(body.gap_max); if (!(a >= 20 && b >= a && b <= 1800)) fail(400, 'الفاصل بين الرسايل غلط (من 20 ثانية)'); setS('out_gap_min', a); setS('out_gap_max', b); }
    if (body.order !== undefined) { if (!['seq', 'rr'].includes(body.order)) fail(400, 'الترتيب: ورا بعض أو بالتناوب'); setS('out_order', body.order); } // v2.50.2
    if (body.offer !== undefined) setS('out_offer', str(body.offer, 500)); if ('on' in body) setS('out_on', body.on ? '1' : '0');
    if (body.wb_days !== undefined) { const n = int(body.wb_days); if (!(n >= 14 && n <= 120)) fail(400, 'أقل حاجة بين رسايل «ما جددوش» أسبوعين (14 يوم)'); setS('out_wb_days', n); }
    if (body.od_days !== undefined) { const n = int(body.od_days); if (!(n >= 1 && n <= 60)) fail(400, 'الأيام بين رسايل الأقساط من 1 لـ 60'); setS('out_od_days', n); }
    if (body.noreply_days !== undefined) { const n = int(body.noreply_days); if (!(n >= 1 && n <= 60)) fail(400, 'أيام عدم الرد من 1 لـ 60'); setS('out_noreply_days', n); }
    return OR.cfg(); });
  // v2.41 late students who don't answer: the sheet + block/allow installments on Nerdio (all or chosen)
  route('GET', '/api/outreach-noreply', async ({ u }) => { csOk(u); return OR.noReply(); });
  route('POST', '/api/outreach-noreply/sync', async ({ u }) => { csOk(u); return { late: await wrap(() => OR.syncLate(true)) }; });
  route('POST', '/api/students/installments', async ({ u, body }) => { if (!['admin', 'cs'].includes(u.role)) fail(403, 'لخدمة العملاء والأدمن بس'); // v2.46.8 Nerdio things are customer service's
    const ids = body.all ? OR.noReply().rows.map(r => r.id) : (Array.isArray(body.ids) ? body.ids.map(x => str(x, 80)).filter(Boolean) : []); if (!ids.length) fail(400, 'اختار طلبة');
    return wrap(() => OR.setInstallments(u, ids, !!body.allowed)); });
  // v2.41 one student: what Nerdio knows + warnings + notes + our messages + what the CS bot did (opened from the CS bot warning)
  route('GET', '/api/students/find', async ({ u, q }) => { csBoss(u); return wrap(() => CSB.findAll(str(q.phone, 30))).then(us => us.map(x => ({ id: x.id, name: x.fullName, phone: x.mobileNumber }))); });
  route('GET', '/api/students/:nid', async ({ u, p }) => { csBoss(u); const nu = await wrap(() => CSB.userById(str(p.nid, 80))); if (!nu) fail(404, 'الطالب مش موجود على نيرديو');
    const x = OR.studentOf(nu); return { student: { ...x, devices: (nu.sessions || []).length }, risk: OR.risk(nu), notes: OR.notes(nu.id), history: OR.history(nu.id), cs_log: CSB.logOf(nu.id), free: require('./v250').freeLog({ nid: nu.id }), can_free: ['admin', 'cs'].includes(u.role) }; });
  route('POST', '/api/students/:nid/notes', async ({ u, p, body }) => { csBoss(u); return wrap(() => OR.addNote(u, str(p.nid, 80), body.text)); });
  // v2.50 🎁 a module free for one student on Nerdio (customer service / admin), kept with who, for whom, when, why
  route('POST', '/api/students/:nid/free', async ({ u, p, body }) => { if (!['admin', 'cs'].includes(u.role)) fail(403, 'لخدمة العملاء والأدمن بس'); return wrap(() => require('./v250').freeModule(u, str(p.nid, 80), str(body.course_id, 80), str(body.course_title, 200), str(body.reason, 300))); });
  route('GET', '/api/students-free', async ({ u }) => { csOk(u); return require('./v250').freeLog(); });
  // v2.50 the follower was late → the supervisor's window → the admins: the record (nothing is deducted by itself)
  // v2.50 «📢 قنوات التفاعل»: the channels the account reacts on, their report
  const RX = () => require('./react250');
  route('GET', '/api/rx', async ({ u }) => { admin(u); return RX().list(); });
  route('POST', '/api/rx', async ({ u, body }) => { admin(u); return wrap(() => RX().add(u, String(body.link || ''))); });
  route('PATCH', '/api/rx/:id', async ({ u, p, body }) => { admin(u); return wrap(() => RX().setOn(u, int(p.id), bool(body.on, true))); });
  route('DELETE', '/api/rx/:id', async ({ u, p }) => { admin(u); return RX().remove(u, int(p.id)); });
  route('GET', '/api/rx/:id/report', async ({ u, p, q }) => { admin(u); return wrap(() => RX().report(int(p.id), q.fresh === '1')); });
  route('POST', '/api/rx/run', async ({ u }) => { admin(u); const aid = D.aid(); setImmediate(() => D.withAcademy(aid, () => RX().tick(true)).catch(e => console.error('rx run', e.message))); return { started: true }; });
  route('GET', '/api/money-month', async ({ u, q }) => { admin(u); return wrap(() => require('./v250').moneyMonth(q.fresh === '1')); }); // v2.50 💰 فلوس الشهر
  // v2.50 «⏳ محاضرات منتظرة الموافقة»
  const team = u => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); };
  route('GET', '/api/sv/pending', async ({ u }) => { team(u); return { on: require('./svhold').on(), wait_min: require('./svhold').waitMin(), rows: require('./svhold').list(u) }; });
  route('GET', '/api/sv/jobs/:id/file', async ({ u, p, q, res }) => { team(u); const x = await wrap(async () => require('./svhold').fileOf(u, int(p.id), int(q.i) || 0));
    res.writeHead(200, { 'content-type': x.mime, 'content-disposition': `${q.dl === '1' ? 'attachment' : 'inline'}; filename="file"; filename*=UTF-8''${encodeURIComponent(x.name)}`, 'cache-control': 'no-store' }); res.end(x.buf); });
  route('POST', '/api/sv/jobs/:id/cancel', async ({ u, p }) => { team(u); return wrap(async () => require('./svhold').cancel(u, int(p.id))); });
  route('GET', '/api/esc-log', async ({ u, q }) => { if (u.role !== 'admin') fail(403, 'للأدمن بس'); return require('./v250').escLog({ from: Number(q.from) || undefined }); });
  route('GET', '/api/tg-inbox', async ({ u, q }) => { csOk(u); return OR.inbox({ all: q.all === '1' }).map(x => ({ ...x, tg_user: undefined })); });
  // v2.46.18 the students' messages of the academy account: stopped / back on (admin only)
  route('GET', '/api/tg-inbox/onoff', async ({ u }) => { csOk(u); return { on: !OR.inboxOff() }; });
  route('PUT', '/api/tg-inbox/onoff', async ({ u, body }) => { admin(u); return OR.inboxOnOff(u, !!(body && body.on)); });
  route('POST', '/api/tg-inbox/:id/reply', async ({ u, p, body }) => { csOk(u); return wrap(() => OR.answer(u, int(p.id), body.text)); });
  route('POST', '/api/tg-inbox/:id/close', async ({ u, p }) => { csOk(u); return wrap(() => OR.close(u, int(p.id))); });

  /* ---------- the students' CS bot ---------- */
  route('GET', '/api/csbot', async ({ u, q }) => { csBoss(u); return { ...CSB.view(), tasks: CSB.tasks({ all: q.all === '1' }), log: CSB.log() }; });
  // v2.41 the staff bot: fixed messages, module share links, Nerdio requests done by hand
  route('PUT', '/api/csbot/fixed', async ({ u, body }) => { boss(u); return wrap(() => CSB.saveFixed(body.list)); });
  route('GET', '/api/csbot/links', async ({ u }) => { csBoss(u); return CSB.links(); });
  route('PUT', '/api/csbot/links/:mid', async ({ u, p, body }) => { boss(u); modOk(u, int(p.mid)); return wrap(() => CSB.setLink(int(p.mid), str(body.link, 500))); });
  route('POST', '/api/csbot/tasks/:id/done', async ({ u, p, body }) => { csBoss(u); return wrap(() => CSB.taskDone(u, int(p.id), str(body.note, 500))); });
  route('PUT', '/api/csbot', async ({ u, body }) => { admin(u); if (body.token !== undefined) return wrap(() => CSB.setBot(D.aid(), str(body.token, 100))); if ('nx_write' in body) { if (!u.owner_id) fail(403, 'لمالك المنصة بس'); setS('csb_nx_write', body.nx_write ? '1' : '0'); } return CSB.view(); });

  /* ---------- last year's modules + lectures only on Nerdio ---------- */
  route('GET', '/api/oldyear', async ({ u }) => { staff(u); const ids = L.batchIds(u); return OY.modulesView().filter(m => !ids || ids.includes(m.batch_id)); });
  route('GET', '/api/oldyear/archive-sources', async ({ u }) => { boss(u); const LD = require('./leaders'); LD.ensure(); return all("SELECT m.id, m.name, b.code, COUNT(f.id) n FROM modules m JOIN batches b ON b.id=m.batch_id JOIN lfiles f ON f.module_id=m.id AND f.status NOT IN ('draft','cancel') AND COALESCE(f.type,'')<>'collection' AND (f.path IS NOT NULL OR f.file_id IS NOT NULL) GROUP BY m.id ORDER BY b.code, m.name"); });
  route('GET', '/api/oldyear/:mid', async ({ u, p }) => { staff(u); const m = modOk(u, int(p.mid)); return { ...OY.report(m.id), nerdio_only: OY.nerdioOnlyAll(m.id).map(x => ({ title: x.title, kind: x.kind, section: x.section })) }; });
  route('POST', '/api/oldyear/:mid/files', async ({ u, p, body, files }) => { boss(u); const m = modOk(u, int(p.mid)); const fl = Object.values(files || {}); // the page sends file0, file1, … if (!fl.length) fail(400, 'اختار الملفات');
    const out = []; for (const f of fl) { if (f.buf.length > 80e6) { out.push({ name: f.name, error: 'أكبر من 80 ميجا' }); continue; } out.push({ name: f.name, ...(await wrap(() => OY.addFile(u, m.id, f, ['lecture', 'questions'].includes(body.kind) ? body.kind : null))) }); }
    D.audit(u.id, 'oldyear_upload', { module: m.id, n: out.length }); return { files: out }; });
  route('POST', '/api/oldyear/:mid/pull', async ({ u, p, body }) => { boss(u); const m = modOk(u, int(p.mid)); const link = str(body.link, 400) || fail(400, 'ابعت لينك كورس السنة اللي فاتت على نيرديو'); return wrap(() => OY.pullNerdio(u, m.id, link)); });
  // v2.46.7 next year: this year's archive (the lecture files of a module) becomes last year's files of the new module
  route('POST', '/api/oldyear/:mid/from-archive', async ({ u, p, body }) => { boss(u); const m = modOk(u, int(p.mid)), src = int(body.from_module_id) || fail(400, 'اختار المديول اللي هتاخد ملفاته'); if (src === m.id) fail(400, 'اختار مديول تاني');
    const LD = require('./leaders'); LD.ensure(); const fsx = all("SELECT * FROM lfiles WHERE module_id=? AND status NOT IN ('draft','cancel') AND COALESCE(type,'')<>'collection' AND (path IS NOT NULL OR file_id IS NOT NULL) ORDER BY received_at", src); const aid = D.aid();
    setImmediate(() => D.withAcademy(aid, async () => { let n = 0; for (const f of fsx) { try { const buf = await LD.fileBuf(f); if (!buf) continue; const ext = (/\.[a-z0-9]{2,5}$/i.exec(f.file_name || '') || ['.pdf'])[0]; const r = await OY.addFile(u, m.id, { buf, name: `${(f.title || f.file_name || 'file').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 120)}${ext}`, mime: f.mime }, 'lecture'); if (r && r.id) n++; } catch (e) { console.error('from archive', e.message); } } D.audit(u.id, 'oldyear_from_archive', { module: m.id, from: src, n }); }).catch(e => console.error('from archive', e.message)));
    return { ok: true, queued: fsx.length }; });
  route('POST', '/api/oldyear/:mid/compare', async ({ u, p }) => { boss(u); const m = modOk(u, int(p.mid)); return wrap(() => OY.compareModule(m.id)); });
  route('DELETE', '/api/oldyear/items/:id', async ({ u, p }) => { boss(u); const it = one('SELECT module_id FROM old_items WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); modOk(u, it.module_id); return wrap(() => OY.removeItem(int(p.id))); });
  route('POST', '/api/oldyear/items/:id/kind', async ({ u, p, body }) => { boss(u); const it = one('SELECT module_id FROM old_items WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); modOk(u, it.module_id); return wrap(() => OY.setKind(int(p.id), String(body.kind || ''))); }); // v2.46.5
  route('POST', '/api/oldyear/items/:id/pdf', async ({ u, p }) => { boss(u); const it = one('SELECT module_id FROM old_items WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); modOk(u, it.module_id); return wrap(() => OY.toPdfAgain(int(p.id))); });
  route('POST', '/api/oldyear/sync-nerdio', async ({ u }) => { admin(u); return { items: await wrap(() => OY.syncNerdio()) }; });
};
