'use strict';
// v2.13 بنك الدكاترة — HTTP API. Every route checks the bank role itself (the bank lives above the academies).
const D = require('./db');
const A = require('./auth');
const L = require('./logic');
const B = require('./bank');
const { fail } = require('./actions');
const { one, all, run, J } = B;
const str = (v, max = 4000) => (v == null ? null : String(v).trim().slice(0, max));

module.exports = function register(route) {
  const R = (m, p, fn) => route(m, p, async ctx => { const w = B.who(ctx.req) || fail(401, 'سجل دخول الأول'); return fn({ ...ctx, w }); }, { public: true, noAudit: true });
  const needAny = (w, ...r) => { if (!w.owner && !r.some(x => w.roles.includes(x))) fail(403, 'مش مسموح'); };
  const doc = id => one('SELECT * FROM bank_doctors WHERE id=?', Number(id)) || fail(404, 'الدكتور مش موجود');

  R('GET', '/api/bank/me', async ({ w }) => {
    const c = B.cfg(), perms = Object.fromEntries(['own', 'other', 'admin', 'status', 'search', 'phones'].map(k => [k, !!B.can(w, k, c)]));
    const tabs = [];
    if (w.owner || w.roles.includes('admin')) tabs.push('sup', 'risk');
    if (perms.search) tabs.push('bank');
    if (w.owner || w.roles.includes('admin') || w.roles.includes('cs')) tabs.push('msgs');
    if (w.owner || w.roles.includes('admin')) tabs.push('bc');
    if (w.owner || w.roles.some(r => ['sup', 'admin'].includes(r))) tabs.push('review');
    if (w.owner) tabs.push('team');
    tabs.push('link');
    if (w.owner) tabs.push('set');
    return { unread: one("SELECT COUNT(*) n FROM bank_msgs WHERE dir='in' AND read_at IS NULL").n, id: w.id, name: w.name, roles: w.roles, owner: !!w.owner, perms, tabs, bot: c.bot_username || null, linked: !!w.tg_id, link_code: w.link_code, paused: !!w.paused, external: !w.owner && !w.src_aid,
      ST: B.ST, AG: B.AG, OC: B.OC, CRIT: B.CRIT, w: c.w, t1: c.t1, t2: c.t2, gap: c.gap, quota: c.quota, stale: c.stale, min_exc: c.min_exc, subjects: [...new Set([...B.BOT_SUBJ, ...B.subjects()])] }; // v2.48.1 + the general subjects the bot shows
  });

  /* ---------- the bank ---------- */
  R('GET', '/api/bank/doctors', async ({ w, q }) => {
    const c = B.cfg(); if (!B.can(w, 'search', c)) fail(403, 'مش مسموح');
    const list = B.filtered(q, w, c).map(d => B.row(d, w, c));
    const ds = all('SELECT id, status, trt, ban, adm_pct FROM bank_doctors'), rated = new Set(all('SELECT DISTINCT doctor_id FROM bank_reviews').map(r => r.doctor_id));
    const withSmp = new Set(all('SELECT DISTINCT doctor_id FROM bank_samples').map(x => x.doctor_id)); // v2.49 «ما كمّلش بس بعت عينة»
    const cnt = k => ds.filter(d => k === 'incs' ? d.status === 'inc' && withSmp.has(d.id) : k === 'trt' ? d.trt : k === 'out' ? ['dec', 'inc'].includes(d.status) : k === 'decr' ? d.status === 'dec' && B.scoreOf(d) != null : k === 'none' ? d.status === 'q1' && !rated.has(d.id) : k === '' ? true : d.status === k).length;
    const counts = Object.fromEntries(['', 'none', 'adm', 'res', 'work', 'rej', 'out', 'decr', 'incs', 'trt'].map(k => [k, cnt(k)]));
    const unrated = q.sub && (w.owner || w.roles.includes('admin')) ? all("SELECT id, subjects, urg FROM bank_doctors WHERE status IN ('q1','q2')").filter(d => J(d.subjects).includes(q.sub) && !d.urg).length : 0;
    return { list, counts, unrated };
  });
  R('GET', '/api/bank/doctors/:id', async ({ w, p }) => {
    const c = B.cfg(), d = doc(p.id);
    const assigned = one('SELECT 1 FROM bank_assign WHERE doctor_id=? AND member_id=?', d.id, w.id);
    if (!B.can(w, 'search', c) && !assigned) fail(403, 'مش مسموح');
    if (d.status === 'rej' && !B.can(w, 'status', c) && !assigned) fail(403, 'مش مسموح');
    return B.row(d, w, c, { full: true });
  });
  R('PATCH', '/api/bank/doctors/:id', async ({ w, p, body }) => {
    needAny(w, 'admin'); const d = doc(p.id);
    if (body.status != null) {
      const st = String(body.status); if (!B.ST[st]) fail(400, 'الحالة غلط');
      if (st === 'dec') { const t = str(body.dec_text, 500); if (!t) fail(400, 'اكتب سبب رفض الدكتور الأول'); run('UPDATE bank_doctors SET dec_cat=?, dec_text=? WHERE id=?', B.OC.includes(body.dec_cat) ? body.dec_cat : 'حاجة تانية', t, d.id); }
      if (st !== d.status) B.setStatus(d, st, w.name);
    }
    if ('adm_pct' in body) { // v2.50 the admin's own % = the doctor's final score (the supervisors' stay beside it)
      const v = body.adm_pct === '' || body.adm_pct == null ? null : Math.round(Number(body.adm_pct)); if (v != null && !(v >= 0 && v <= 100)) fail(400, 'النسبة من 0 لـ 100');
      run('UPDATE bank_doctors SET adm_pct=?, adm_by=?, adm_at=?, adm_note=? WHERE id=?', v, v == null ? null : w.name, v == null ? null : Date.now(), v == null ? null : str(body.adm_note, 500) || null, d.id); B.audit(d.id, v == null ? `${w.name}: شال نسبة الأدمن` : `${w.name}: نسبة الأدمن ${v}%`); }
    for (const k of ['trt', 'ban', 'urg']) if (body[k] != null) { run(`UPDATE bank_doctors SET ${k}=? WHERE id=?`, body[k] ? 1 : 0, d.id); B.audit(d.id, `${w.name}: ${({ trt: 'الخونة 🐍', ban: 'الحظر', urg: 'الاستعجال' })[k]} ${body[k] ? 'اتفعّل' : 'اتشال'}`); }
    if (body.dismiss_sample) run('UPDATE bank_doctors SET new_sample_at=NULL WHERE id=?', d.id);
    return B.row(doc(d.id), w, B.cfg(), { full: true });
  });
  R('POST', '/api/bank/doctors/:id/calls', async ({ w, p, body }) => {
    needAny(w, 'admin', 'cs'); const d = doc(p.id), t = str(body.text, 1000) || fail(400, 'اكتب نتيجة المكالمة');
    run('INSERT INTO bank_calls(doctor_id,member,text,created_at) VALUES(?,?,?,?)', d.id, w.name, t, Date.now()); return { ok: true };
  });
  R('POST', '/api/bank/doctors/:id/sample/:sid', async ({ w, p }) => {
    const c = B.cfg(), d = doc(p.id);
    if (!B.can(w, 'search', c) && !one('SELECT 1 FROM bank_assign WHERE doctor_id=? AND member_id=?', d.id, w.id)) fail(403, 'مش مسموح');
    const s = one('SELECT * FROM bank_samples WHERE id=? AND doctor_id=?', Number(p.sid), d.id) || fail(404, 'العينة مش موجودة');
    if (s.url) return { url: s.url };
    if (!w.tg_id) return { need_link: true, bot: c.bot_username || null, link_code: w.link_code };
    const r = await B.viewSampleTo(w.tg_id, s.id); if (!r) fail(400, 'مقدرناش نبعت العينة. اتأكد إنك داسس Start في بوت متابعة الدكاترة');
    return { ok: true };
  });
  // v2.30 all of a doctor's samples to my Telegram at once (with a header: who, status, score)
  R('POST', '/api/bank/doctors/:id/samples/all', async ({ w, p }) => {
    const c = B.cfg(), d = doc(p.id);
    if (!B.can(w, 'search', c) && !one('SELECT 1 FROM bank_assign WHERE doctor_id=? AND member_id=?', d.id, w.id)) fail(403, 'مش مسموح');
    const ss = all('SELECT id FROM bank_samples WHERE doctor_id=? ORDER BY id', d.id); if (!ss.length) fail(400, 'الدكتور ده مبعتش عينات');
    if (!w.tg_id) return { need_link: true, bot: c.bot_username || null, link_code: w.link_code };
    const sc = B.final(B.reviews(d.id)), head = `📂 عينات د. ${d.name || ''} (${ss.length})\nحالته: ${B.ST[d.status] || d.status}${sc != null ? ` · تقييمه ${sc}%` : ''}\nالمواد: ${B.J(d.subjects).join('، ') || '—'}`;
    if (!(await B.tgRaw('sendMessage', { chat_id: w.tg_id, text: head }))) fail(400, 'مقدرناش نبعتلك. اتأكد إنك داسس Start في بوت متابعة الدكاترة');
    let n = 0; for (const s of ss) { if (await B.viewSampleTo(w.tg_id, s.id)) n++; await new Promise(z => setTimeout(z, 120)); }
    return { ok: true, sent: n, total: ss.length };
  });
  // send to an academy: makes a doctor account there with the bank data
  R('POST', '/api/bank/doctors/:id/send', async ({ w, p, body }) => {
    // v2.19 only the main owner decides where a doctor works: one academy or several (same email + password → one login, pick the academy)
    if (!w.owner) fail(403, 'الأدمن الرئيسي بس اللي بيضيف الدكاترة للأكاديميات'); const d = doc(p.id);
    const aids = [...new Set((Array.isArray(body.aids) ? body.aids : [body.aid]).map(Number).filter(Boolean))], acs = aids.map(a => D.academy(a)).filter(a => a && a.active); if (!acs.length) fail(400, 'اختار أكاديمية واحدة على الأقل');
    const email = (str(body.email, 200) || '').toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, 'اكتب إيميل صحيح للدكتور');
    for (const a of acs) if (D.emailTaken(email, a.id)) fail(400, `الإيميل ده مستخدم في ${a.name} لحد تاني`);
    const pass = require('node:crypto').randomBytes(6).toString('base64url'), out = [], acads = B.J(d.acads, []);
    for (const a of acs) {
      const uid = D.withAcademy(a.id, () => D.tx(() => {
        const code = A.linkCode(); const r = D.run('INSERT INTO users(name,email,pass,role,phone,whatsapp,tg_username,link_code,created_at) VALUES(?,?,?,?,?,?,?,?,?)', d.name, email, A.hash(pass), 'doctor', d.phone, d.wa, d.tg_user, code, Date.now());
        const id = Number(r.lastInsertRowid); D.run('INSERT INTO doctors(user_id,price_theory,price_practical,price_revision,capacity) VALUES(?,?,?,?,?)', id, 0, 0, 0, d.daily || 3);
        for (const sn of J(d.subjects)) { const s = require('./subjmerge').canonRow(D.one('SELECT * FROM subjects WHERE name=?', sn)); if (s) D.run("INSERT OR IGNORE INTO doctor_subjects(doctor_id,subject_id,status,created_at) VALUES(?,?,'approved',?)", id, s.id, Date.now()); }
        return id;
      }));
      const lc = D.withAcademy(a.id, () => (D.one('SELECT link_code FROM users WHERE id=?', uid) || {}).link_code);
      if (!d.acad_aid && !acads.length && !out.length) run('UPDATE bank_doctors SET acad_aid=?, acad_uid=? WHERE id=?', a.id, uid, d.id); else acads.push({ aid: a.id, uid });
      out.push({ academy: a.name, bot: a.bot_username || null, link_code: lc });
    }
    if (acads.length) run('UPDATE bank_doctors SET acads=? WHERE id=?', JSON.stringify(acads), d.id);
    const names = out.map(x => x.academy).join(' و ');
    if (d.status !== 'work') B.setStatus(d, 'work', w.name, { note: `اتضاف لـ ${names}` }); else B.audit(d.id, `${w.name}: اتضاف لـ ${names}`);
    return { ok: true, academy: names, academies: out, email, password: pass };
  });
  R('POST', '/api/bank/urgent', async ({ w, body }) => {
    needAny(w, 'admin'); const sub = str(body.sub, 100) || fail(400, 'اختار المادة'); let n = 0;
    for (const d of all("SELECT id, subjects FROM bank_doctors WHERE status IN ('q1','q2') AND urg=0")) if (J(d.subjects).includes(sub)) { run('UPDATE bank_doctors SET urg=1 WHERE id=?', d.id); n++; }
    return { ok: true, n };
  });
  R('GET', '/api/bank/report', async ({ w, q }) => { if (!B.can(w, 'search')) fail(403, 'مش مسموح'); return { text: B.claudeReport(q, w) }; });

  /* ---------- messages from doctors (recruitment bot) ---------- */
  const canMsg = w => w.owner || w.roles.includes('admin') || w.roles.includes('cs');
  R('GET', '/api/bank/msgs', async ({ w }) => {
    if (!canMsg(w)) fail(403, 'مش مسموح');
    const last = all("SELECT d.id, d.name, d.status, MAX(m.created_at) at, SUM(CASE WHEN m.dir='in' AND m.read_at IS NULL THEN 1 ELSE 0 END) unread, (SELECT text FROM bank_msgs x WHERE x.doctor_id=d.id ORDER BY x.id DESC LIMIT 1) last FROM bank_msgs m JOIN bank_doctors d ON d.id=m.doctor_id GROUP BY d.id ORDER BY unread>0 DESC, at DESC LIMIT 200");
    return { list: last.map(x => ({ ...x, status_label: B.ST[x.status] })), unread: last.reduce((s, x) => s + (x.unread || 0), 0) };
  });
  R('GET', '/api/bank/doctors/:id/msgs', async ({ w, p }) => { if (!canMsg(w)) fail(403, 'مش مسموح'); const d = doc(p.id); run("UPDATE bank_msgs SET read_at=? WHERE doctor_id=? AND dir='in' AND read_at IS NULL", Date.now(), d.id); return all('SELECT id, dir, text, kind, is_reply, by, created_at FROM bank_msgs WHERE doctor_id=? ORDER BY id', d.id); });
  R('POST', '/api/bank/doctors/:id/msgs', async ({ w, p, body }) => {
    if (!canMsg(w)) fail(403, 'مش مسموح'); const d = doc(p.id), t = str(body.text, 3500) || fail(400, 'اكتب الرسالة');
    if (!d.tg_id) fail(400, 'الدكتور ده مش متواصل مع بوت التقديم');
    const r = await B.tgSend(d.tg_id, `💬 رسالة من فريق المتابعة:\n${t}`, { reply_markup: { inline_keyboard: [[{ text: '↩️ ابعت رد', callback_data: 'bk:msg' }]] } });
    if (!r) fail(400, 'الرسالة ما وصلتش (ممكن يكون عامل بلوك للبوت)');
    run('INSERT INTO bank_msgs(doctor_id,dir,text,by,read_at,created_at) VALUES(?,?,?,?,?,?)', d.id, 'out', t, w.name, Date.now(), Date.now()); return { ok: true };
  });
  R('GET', '/api/bank/msgs/:mid/file', async ({ w, p, res }) => {
    if (!canMsg(w)) fail(403, 'مش مسموح'); const m = one('SELECT * FROM bank_msgs WHERE id=?', Number(p.mid)); if (!m || !m.file_id) fail(404, 'مفيش ملف');
    if (!w.tg_id) fail(400, 'اربط حسابك ببوت التقديم الأول'); const kind = { voice: ['sendVoice', 'voice'], photo: ['sendPhoto', 'photo'], video: ['sendVideo', 'video'] }[m.kind] || ['sendDocument', 'document'];
    await B.tgSend(w.tg_id, `ملف من رسالة الدكتور #${m.doctor_id}`); return { ok: true, sent: !!(await require('./bank').tgRaw(kind[0], { chat_id: w.tg_id, [kind[1]]: m.file_id })) };
  });

  /* ---------- rating ---------- */
  R('GET', '/api/bank/queue', async ({ w, q }) => {
    const c = B.cfg();
    const v = String(q.view || ''), adminish = w.owner || w.roles.includes('admin');
    // a supervisor sees his own queue; an admin who also rates sees his own by default and can switch views
    if (w.roles.includes('sup') && (!adminish || v === 'mine' || (!v && !w.owner))) {
      const list = all("SELECT d.*, a.round FROM bank_assign a JOIN bank_doctors d ON d.id=a.doctor_id WHERE a.member_id=? AND COALESCE(d.eval_st,d.status) IN ('q1','q2') AND NOT EXISTS (SELECT 1 FROM bank_reviews r WHERE r.doctor_id=a.doctor_id AND r.round=a.round) ORDER BY d.urg DESC, a.at", w.id)
        .map(d => ({ ...B.row(d, { ...w, roles: ['sup'] }, c), round: d.round }));
      const y = L.dayStr(Date.now() - L.DAY), yN = one('SELECT COUNT(*) n FROM bank_reviews WHERE member_id=? AND created_at>=? AND created_at<?', w.id, L.dayStart(Date.now() - L.DAY), L.dayStart()).n;
      const why = one('SELECT 1 FROM bank_late WHERE member_id=? AND day=?', w.id, y);
      return { mode: 'sup', can_admin: adminish, list, yesterday: { day: y, n: yN, low: yN < c.quota && !why, quota: c.quota }, paused: !!w.paused };
    }
    needAny(w, 'admin');
    const sups = all('SELECT id, name, paused, roles, active FROM bank_members').filter(m => B.J(m.roles).includes('sup')).map(m => ({ id: m.id, name: m.name, paused: !!m.paused, active: !!m.active }));
    const pend = mid => all(`SELECT d.id, d.name, d.subjects, d.urg, a.round, a.at, a.member_id FROM bank_assign a JOIN bank_doctors d ON d.id=a.doctor_id WHERE ${mid ? 'a.member_id=? AND ' : ''}COALESCE(d.eval_st,d.status) IN ('q1','q2') AND NOT EXISTS (SELECT 1 FROM bank_reviews r WHERE r.doctor_id=a.doctor_id AND r.round=a.round) ORDER BY d.urg DESC, a.at`, ...(mid ? [mid] : []))
      .map(x => ({ id: x.id, name: x.name, subjects: B.J(x.subjects), urg: !!x.urg, round: x.round, since: x.at, hours: Math.round((Date.now() - x.at) / L.H), member_id: x.member_id }));
    if (v === 'sups') {
      const P = pend(0), unassigned = all("SELECT id, name, subjects, status FROM bank_doctors d WHERE COALESCE(d.eval_st,d.status) IN ('q1','q2') AND NOT EXISTS (SELECT 1 FROM bank_assign a WHERE a.doctor_id=d.id AND a.round=(CASE COALESCE(d.eval_st,d.status) WHEN 'q1' THEN 1 ELSE 2 END))").map(d => ({ id: d.id, name: d.name, subjects: B.J(d.subjects), round: d.status === 'q1' ? 1 : 2 }));
      return { mode: 'sups', sups, groups: sups.map(s => ({ ...s, list: P.filter(x => x.member_id === s.id), today: one('SELECT COUNT(*) n FROM bank_reviews WHERE member_id=? AND created_at>=?', s.id, L.dayStart()).n })).filter(g => g.active || g.list.length), unassigned, stale_h: B.cfg().stale };
    }
    if (/^sup:\d+$/.test(v)) {
      const mid = Number(v.slice(4)), m = sups.find(s => s.id === mid) || fail(404, 'المشرف مش موجود');
      return { mode: 'one', sups, sup: m, pending: pend(mid), ...B.memberReviews(mid, q.from, q.to) };
    }
    return { mode: 'adm', sups, can_sup: w.roles.includes('sup'), list: all("SELECT * FROM bank_doctors WHERE status='adm' ORDER BY urg DESC, updated_at").map(d => B.row(d, w, c)) };
  });
  R('POST', '/api/bank/doctors/:id/review', async ({ w, p, body }) => {
    const c = B.cfg(), d = doc(p.id);
    const est = d.eval_st || d.status; // v2.50 a doctor who said no himself is evaluated too (eval_st)
    const a = one('SELECT * FROM bank_assign WHERE doctor_id=? AND member_id=? AND round=?', d.id, w.id, est === 'q1' ? 1 : est === 'q2' ? 2 : 0) || fail(403, 'الطلب ده مش عندك');
    if (one('SELECT 1 FROM bank_reviews WHERE doctor_id=? AND round=?', d.id, a.round)) fail(400, 'اتقيّم قبل كده');
    if (one('SELECT 1 FROM bank_reviews WHERE doctor_id=? AND member_id=?', d.id, w.id)) fail(400, 'إنت قيّمت الدكتور ده قبل كده');
    const sc = {}; for (const [k] of B.CRIT) { const v = Number(body.scores && body.scores[k]); if (!(v >= 1 && v <= 10)) fail(400, 'كل المعايير لازم تتقيّم من 1 لـ 10'); sc[k] = Math.round(v); }
    const sug = B.pct(sc, d.daily, c); let fin = body.final === '' || body.final == null ? sug : Math.round(Number(body.final));
    if (!(fin >= 0 && fin <= 100)) fail(400, 'الدرجة من 0 لـ 100');
    const note = str(body.note, 1000); if (fin !== sug && !note) fail(400, 'اكتب سبب تعديل الدرجة الأول');
    run('INSERT INTO bank_reviews(doctor_id,round,member_id,scores,suggested,final,note,created_at) VALUES(?,?,?,?,?,?,?,?)', d.id, a.round, w.id, JSON.stringify(sc), sug, fin, fin !== sug ? note : null, Date.now());
    run('UPDATE bank_doctors SET urg=0 WHERE id=?', d.id);
    B.audit(d.id, `${w.name} قيّم التقييم ${a.round === 1 ? 'الأول' : 'التاني'}`);
    if (d.status === 'dec') { // v2.50 he said no himself: the evaluation only records how good he is (nothing sent to him, his state stays)
      const e2 = a.round === 1 ? (fin < c.t1 ? 'done' : 'q2') : 'done'; run('UPDATE bank_doctors SET eval_st=? WHERE id=?', e2, d.id); if (e2 === 'q2') B.assign(d.id, 2);
      { const f2 = B.final(B.reviews(d.id)); if (e2 === 'done' && f2 != null && f2 >= c.exc) B.notifyDecHigh(doc(d.id), f2); } // v2.50 excellent but said no: talk to him
      return { ok: true, status: 'dec', status_label: B.ST.dec, final: B.final(B.reviews(d.id)), suggested: sug, eval: e2 }; }
    let st;
    if (a.round === 1) st = fin < c.t1 ? 'rej' : 'q2';
    else { const f = B.final(B.reviews(d.id)); st = f >= c.t2 ? 'adm' : 'rej'; }
    B.setStatus(doc(d.id), st, 'السيستم');
    return { ok: true, status: st, status_label: B.ST[st], final: B.final(B.reviews(d.id)), suggested: sug };
  });
  R('POST', '/api/bank/late', async ({ w, body }) => {
    const t = str(body.reason, 1000) || fail(400, 'اكتب السبب'); run('INSERT INTO bank_late(member_id,day,reason,created_at) VALUES(?,?,?,?)', w.id, str(body.day, 10) || L.dayStr(Date.now() - L.DAY), t, Date.now()); return { ok: true };
  });

  R('GET', '/api/bank/risk', async ({ w }) => { if (!w.owner && !w.roles.includes('admin') && !B.can(w, 'search')) fail(403, 'مش مسموح'); return B.risk(); });

  R('GET', '/api/bank/reviews', async ({ w, q }) => { needAny(w, 'admin'); const mid = Number(q.member_id) || fail(400, 'اختار المشرف'); return B.memberReviews(mid, q.from, q.to); });
  /* ---------- supervision ---------- */
  R('GET', '/api/bank/supervision', async ({ w, q }) => {
    needAny(w, 'admin'); const today = L.dayStr(), from = /^\d{4}-\d{2}-\d{2}$/.test(q.from || '') ? q.from : today, to = /^\d{4}-\d{2}-\d{2}$/.test(q.to || '') ? q.to : today;
    return B.supervision(from <= to ? from : to, from <= to ? to : from);
  });
  R('POST', '/api/bank/ded', async ({ w, body }) => {
    needAny(w, 'admin'); const s = B.supervision(body.from, body.to).sups.find(x => x.id === Number(body.member_id)) || fail(404, 'المشرف مش موجود');
    const st = body.status === 'ok' ? 'ok' : 'no';
    run('INSERT INTO bank_ded(member_id,from_day,to_day,days,amount,status,decided_at) VALUES(?,?,?,?,?,?,?)', s.id, body.from, body.to, s.low.length, s.deduction, st, Date.now()); return { ok: true };
  });

  /* ---------- team (main owner only) ---------- */
  const memberOut = m => ({ id: m.id, name: m.name, roles: J(m.roles), src: m.src_aid ? m.src_label : 'حساب خارجي', login: m.login, phone: m.phone, linked: !!m.tg_id, paused: !!m.paused, active: !!m.active });
  R('GET', '/api/bank/team', async ({ w }) => {
    if (!w.owner) fail(403, 'الأدمن الرئيسي بس');
    return { team: all("SELECT * FROM bank_members WHERE src_label IS NULL OR src_label NOT LIKE 'owner:%' ORDER BY active DESC, id").map(memberOut), perm: B.cfg().perm };
  });
  R('GET', '/api/bank/staff', async ({ w, q }) => {
    if (!w.owner) fail(403, 'الأدمن الرئيسي بس'); const s = String(q.q || '').trim(); if (!s) return [];
    const RN = { admin: 'أدمن', supervisor: 'مشرف', coordinator: 'مسؤول دفعات', cs: 'خدمة عملاء', doctor: 'دكتور' }, out = [];
    for (const a of D.academies(true)) { try { for (const u of D.open(a.id).prepare('SELECT id, name, role, tg_id FROM users WHERE active=1 AND owner_id IS NULL AND name LIKE ?').all(`%${s}%`))
      if (!one('SELECT 1 FROM bank_members WHERE src_aid=? AND src_uid=?', a.id, u.id)) out.push({ aid: a.id, uid: u.id, name: u.name, where: `${RN[u.role] || u.role} · ${a.name}` }); } catch {} }
    return out.slice(0, 30);
  });
  const roles = r => { const x = (Array.isArray(r) ? r : [r]).filter(v => ['admin', 'sup', 'cs'].includes(v)); return x.length ? [...new Set(x)] : fail(400, 'اختار الدور'); };
  R('POST', '/api/bank/team', async ({ w, body }) => {
    if (!w.owner) fail(403, 'الأدمن الرئيسي بس'); const rl = roles(body.roles), n = Date.now();
    if (body.aid && body.uid) {
      const u = D.open(Number(body.aid)).prepare('SELECT * FROM users WHERE id=? AND active=1').get(Number(body.uid)) || fail(404, 'الموظف مش موجود'), a = D.academy(Number(body.aid));
      const old = one('SELECT id FROM bank_members WHERE src_aid=? AND src_uid=?', a.id, u.id);
      if (old) { run('UPDATE bank_members SET roles=?, active=1 WHERE id=?', JSON.stringify(rl), old.id); return { id: old.id, assigned: B.assignPending() }; }
      const r = run('INSERT INTO bank_members(name,phone,roles,src_aid,src_uid,src_label,link_code,created_at) VALUES(?,?,?,?,?,?,?,?)', u.name, u.phone, JSON.stringify(rl), a.id, u.id, `من الموظفين · ${a.name}`, B.linkCode(), n);
      return { id: Number(r.lastInsertRowid), assigned: B.assignPending() };
    }
    const name = str(body.name, 100) || fail(400, 'اكتب الاسم'), login = (str(body.login, 200) || fail(400, 'اكتب اسم المستخدم أو الإيميل')).toLowerCase(), pass = str(body.password, 100) || '';
    if (pass.length < 8) fail(400, 'كلمة السر لازم 8 حروف على الأقل');
    if (D.emailOwner(login) || one('SELECT 1 FROM bank_members WHERE login=?', login)) fail(400, 'اسم المستخدم ده مستخدم قبل كده');
    const r = run('INSERT INTO bank_members(name,login,pass,phone,roles,link_code,created_at) VALUES(?,?,?,?,?,?,?)', name, login, A.hash(pass), str(body.phone, 30), JSON.stringify(rl), B.linkCode(), n);
    return { id: Number(r.lastInsertRowid), assigned: B.assignPending() };
  });
  R('PATCH', '/api/bank/team/:id', async ({ w, p, body }) => {
    if (!w.owner) fail(403, 'الأدمن الرئيسي بس'); const m = one('SELECT * FROM bank_members WHERE id=?', Number(p.id)) || fail(404, 'مش موجود');
    if (body.roles != null) run('UPDATE bank_members SET roles=? WHERE id=?', JSON.stringify(roles(body.roles)), m.id);
    if (body.paused != null) { run('UPDATE bank_members SET paused=? WHERE id=?', body.paused ? 1 : 0, m.id); if (body.paused) B.reassignFrom(m.id); }
    if (body.active != null) { run('UPDATE bank_members SET active=? WHERE id=?', body.active ? 1 : 0, m.id); if (!body.active) B.reassignFrom(m.id); }
    if (body.unlink) run('UPDATE bank_members SET tg_id=NULL WHERE id=?', m.id);
    if (body.password) { if (!m.login) fail(400, 'ده حساب من الموظفين، كلمة سره من أكاديميته'); if (String(body.password).length < 8) fail(400, 'كلمة السر لازم 8 حروف على الأقل'); run('UPDATE bank_members SET pass=? WHERE id=?', A.hash(String(body.password)), m.id); }
    if (body.roles != null && !roles(body.roles).includes('sup')) B.reassignFrom(m.id);
    B.assignPending();
    return memberOut(one('SELECT * FROM bank_members WHERE id=?', m.id));
  });

  /* ---------- Telegram linking (each person, their own) ---------- */
  R('POST', '/api/bank/link', async ({ w, body }) => {
    if (body.unlink) run('UPDATE bank_members SET tg_id=NULL WHERE id=?', w.id);
    else run('UPDATE bank_members SET link_code=? WHERE id=?', B.linkCode(), w.id);
    const m = one('SELECT link_code, tg_id FROM bank_members WHERE id=?', w.id); return { link_code: m.link_code, linked: !!m.tg_id, bot: B.cfg().bot_username || null };
  });

  /* ---------- settings (main owner) ---------- */
  // v2.29 bulk message to a group of doctors on the recruitment bot
  R('GET', '/api/bank/broadcast', async ({ w }) => { if (!(w.owner || w.roles.includes('admin'))) fail(403, 'مش مسموح'); return { segments: B.bcSegments(), log: B.bcLog(), has_bot: !!B.cfg().bot_token }; });
  R('POST', '/api/bank/broadcast', async ({ w, body }) => { if (!(w.owner || w.roles.includes('admin'))) fail(403, 'مش مسموح');
    const text = String(body.text || '').trim().slice(0, 3500); if (text.length < 5) fail(400, 'اكتب الرسالة'); if (!B.cfg().bot_token) fail(400, 'بوت التقديم مش متربط');
    try { const r = await B.broadcast(w, String(body.seg || ''), text, body.btn !== false); return { id: r.id, total: r.total }; } catch (e) { fail(e.status || 400, e.message); } });
  R('GET', '/api/bank/settings', async ({ w }) => { if (!w.owner) fail(403, 'الأدمن الرئيسي بس'); const c = B.cfg(); return { ...c, bot_token: undefined, bot_secret: undefined, has_bot: !!c.bot_token }; });
  R('PUT', '/api/bank/settings', async ({ w, body }) => {
    if (!w.owner) fail(403, 'الأدمن الرئيسي بس');
    if (body.w) { const ww = {}; let t = 0; for (const k of ['exp', 'del', 'pre', 'snd', 'rate']) { ww[k] = Math.max(0, Number(body.w[k]) || 0); t += ww[k]; } if (t !== 100) fail(400, `مجموع الأوزان لازم يبقى 100% (دلوقتي ${t}%)`); B.setCfg('w', ww); }
    for (const k of ['t1', 't2', 'gap', 'quota', 'ded', 'reap', 'rem', 'stale', 'min_exc', 'exc']) if (body[k] != null && body[k] !== '') { const v = Number(body[k]); if (!(v >= 0)) fail(400, 'رقم غلط'); B.setCfg(k, v); }
    if (body.msgs) { const m = {}; for (const k of ['purpose', 'nx_done', 'intro', 'ok', 'wait', 'rej', 'system']) if (body.msgs[k] != null) m[k] = String(body.msgs[k]).slice(0, 3000); B.setCfg('msgs', m); }
    if (body.perm) { const pr = {}; for (const r of ['sup', 'cs', 'admin']) if (body.perm[r]) pr[r] = Object.fromEntries(['own', 'other', 'admin', 'status', 'search', 'phones'].map(k => [k, body.perm[r][k] ? 1 : 0])); B.setCfg('perm', pr); }
    if (body.channel_id !== undefined) { try { B.setCfg('channel_id', B.normChannel(body.channel_id)); } catch (e) { fail(400, e.message); } }
    return { ok: true };
  });
  R('POST', '/api/bank/channel/test', async ({ w }) => { if (!w.owner) fail(403, 'الأدمن الرئيسي بس'); return B.testChannel(); });
  R('POST', '/api/bank/channel/backfill', async ({ w }) => { if (!w.owner) fail(403, 'الأدمن الرئيسي بس'); return B.backfillChannel(); });
  // work-system files sent to every accepted doctor
  R('POST', '/api/bank/onboard', async ({ w, body, files }) => {
    if (!w.owner) fail(403, 'الأدمن الرئيسي بس'); const f = files.file || fail(400, 'اختار الملف');
    if (!/^(video\/|application\/pdf)/.test(f.mime || '') && !/\.(pdf|mp4|mov|m4v)$/i.test(f.name || '')) fail(400, 'ارفع فيديو أو PDF');
    if (f.buf.length > 49 * 1024 * 1024) fail(400, 'تليجرام بيقبل لحد 50 ميجا. اضغط الفيديو أو ارفعه على يوتيوب وحط اللينك في رسالة القبول');
    const dir = require('node:path').join(process.env.DATA_DIR || 'data', 'bank'); require('node:fs').mkdirSync(dir, { recursive: true });
    const p = require('node:path').join(dir, `onboard-${Date.now()}${(/\.[a-z0-9]+$/i.exec(f.name || '') || ['.bin'])[0]}`); require('node:fs').writeFileSync(p, f.buf);
    const list = Array.isArray(B.cfg().onboard) ? B.cfg().onboard : []; list.push({ name: f.name, title: str(body.title, 200) || '', mime: f.mime || (/\.pdf$/i.test(f.name) ? 'application/pdf' : 'video/mp4'), path: p, size: f.buf.length, at: Date.now() });
    B.setCfg('onboard', list); return { ok: true };
  });
  R('DELETE', '/api/bank/onboard/:i', async ({ w, p }) => { if (!w.owner) fail(403, 'الأدمن الرئيسي بس'); const list = Array.isArray(B.cfg().onboard) ? B.cfg().onboard : []; const [x] = list.splice(Number(p.i), 1); if (x) try { require('node:fs').unlinkSync(x.path); } catch {} B.setCfg('onboard', list); return { ok: true }; });
  R('POST', '/api/bank/onboard/test', async ({ w }) => { if (!w.owner) fail(403, 'الأدمن الرئيسي بس'); if (!w.tg_id) fail(400, 'اربط حسابك ببوت التقديم الأول من «ربط التليجرام»'); await B.sendOnboarding(w.tg_id); return { ok: true }; });
  R('POST', '/api/bank/bot', async ({ w, body }) => {
    if (!w.owner) fail(403, 'الأدمن الرئيسي بس');
    try { return await B.setBot(str(body.token, 200)); } catch (e) { fail(e.status || 400, e.message); }
  });
};
