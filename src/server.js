'use strict';
require('./tgretry'); // v2.31 Telegram 429 retry for every bot
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const D = require('./db');
const { one, all, run, setting, audit, tx } = D;
const A = require('./auth');
const L = require('./logic');
const bot = require('./bot');
const jobs = require('./jobs');
const PDF = require('./pdf');
const BANK = require('./bank');
const { DATA_DIR } = require('./db');
const ATT0 = path.join(DATA_DIR, 'attachments'); fs.mkdirSync(ATT0, { recursive: true });
// each academy keeps its files apart (academy #1 keeps the original folder)
const attDir = () => { const a = D.aid(), d = a === 1 ? ATT0 : path.join(ATT0, `a${a}`); fs.mkdirSync(d, { recursive: true }); return d; };

const VERSION = '2.53.0';
const PORT = Number(process.env.PORT || 3000);
const PUBLIC = path.join(__dirname, '..', 'public');
const WEBHOOK = process.env.WEBHOOK_SECRET || '';
const MAX_BODY = 50 * 1024 * 1024;

const ACT_ = require('./actions');
const MEET = require('./meetings');
const { HttpError, fail } = ACT_;
const need = (u, ...roles) => { if (!roles.includes(u.role)) fail(403, 'مش مسموح'); };
const int = v => (v === '' || v == null ? null : Number.parseInt(v, 10));
const real = v => (v === '' || v == null ? null : Number(v));
const str = (v, max = 4000) => (v == null ? null : String(v).trim().slice(0, max));
const req1 = (v, name) => { if (v == null || v === '' || Number.isNaN(v)) fail(400, `${name} مطلوب`); return v; };

const canTicket = (u, t) => (canBatch(u, t.batch_id) && !(t.to_sup && u.role === 'coordinator')) || (u.role === 'doctor' && t.doctor_id === u.id && !!t.sent_doctor_at);
const PRI = v => Math.max(0, Math.min(3, int(v) ?? 1));
function dueFrom(body) { // hours (number) or custom hours; '' / 0 = no deadline
  const h = real(body.due_hours); return h && h > 0 ? Date.now() + Math.min(h, 24 * 30) * 3600e3 : null;
}
function canBatch(u, bid) { const ids = L.batchIds(u); return u.role !== 'doctor' && (!ids || ids.includes(Number(bid))); }
function sanitizeLecture(l, u) {
  const d = L.decorate(l);
  if (l.module_id) { const m = one('SELECT name, code FROM modules WHERE id=?', l.module_id); if (m && (u.role !== 'doctor' || l.show_module)) d.module_name = m.name; }
  if (u.role === 'doctor') { delete d.module_id; delete d.show_module; d.follower = L.followerName(l); }
  if (u.role === 'cs') for (const k of ['price', 'base_price', 'price_log', 'price_reqs', 'price_reason', 'settlement_id', 'paid', 'penalty', 'deduction']) delete d[k]; // v2.46.2 customer service sees every lecture and where it is, not the money
  if (u.role === 'doctor') { delete d.batch_code; delete d.batch_year; delete d.university; delete d.coordinator; delete d.batch_id; delete d.coordinator_id; delete d.lec_file; delete d.src_q_file; delete d.video_file; delete d.q_file; delete d.priority; delete d.excuse_note; delete d.ok_by_name; delete d.uploaded_by_name; }
  return d;
}

/* ---------------- routes ---------------- */
const routes = [];
const route = (method, pattern, fn, opts = {}) => routes.push({ method, pattern, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn, ...opts });

// find who owns an email anywhere on the platform → { owner } | { aid, uid }
const findLogin = email => { D.promoteIfNeeded(); return D.emailOwner(email); };
// run fn as that person inside their academy (owners: the academy they're on)
function asLogin(f, fn) {
  if (f.owner) { const o = D.owner(f.owner); if (!o || !o.active) return null; const a = pickAcademy(o, null); return D.withAcademy(a, () => fn(D.ensureOwner(o.id), o)); }
  const a = D.academy(f.aid); if (!a || !a.active) return null;
  return D.withAcademy(f.aid, () => { const u = one('SELECT * FROM users WHERE id=? AND active=1', f.uid); return u ? fn(u, null) : null; });
}
const ownerOk = (o, id) => { const a = id && D.academy(id); return a && a.active ? a.id : null; };
function pickAcademy(o, want) { return ownerOk(o, want) || ownerOk(o, o.bot_aid) || (D.academies()[0] || { id: 1 }).id; }
// v2.31 brute-force guard: 5 wrong passwords → the account is locked until the password is reset with the Telegram code (or the admin unlocks it)
D.core.exec('CREATE TABLE IF NOT EXISTS login_fails(email TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, locked INTEGER NOT NULL DEFAULT 0, last INTEGER)');
const LOCK_N = 5;
const lockKey = e => String(e || '').trim().toLowerCase().slice(0, 200);
const lockRow = e => D.core.prepare('SELECT * FROM login_fails WHERE email=?').get(lockKey(e));
const clearFails = e => D.core.prepare('DELETE FROM login_fails WHERE email=?').run(lockKey(e));
async function sendResetCode(f, lockedNow) {
  return asLogin(f, async u => {
    if (!u.tg_id) return false;
    const old = one('SELECT sent_at FROM reset_codes WHERE user_id=?', u.id); if (!lockedNow && old && Date.now() - old.sent_at < 60e3) return true;
    const code = String(require('node:crypto').randomInt(0, 1e6)).padStart(6, '0');
    run('INSERT INTO reset_codes(user_id,code,exp,tries,sent_at) VALUES(?,?,?,0,?) ON CONFLICT(user_id) DO UPDATE SET code=excluded.code, exp=excluded.exp, tries=0, sent_at=excluded.sent_at', u.id, A.hash(code), Date.now() + 30 * 60e3, Date.now());
    await bot.send(u.tg_id, lockedNow
      ? `🔒 حد كتب كلمة سر غلط ${LOCK_N} مرات على حسابك، فالحساب اتقفل للأمان.\nعشان تفتحه: من صفحة الدخول اضغط «نسيت كلمة السر» واكتب الكود ده وكلمة سر جديدة:\n\n${code}\n\nالكود صالح 30 دقيقة. لو مش انت اللي بتحاول، غيّر كلمة السر برضه.`
      : `🔐 كود تغيير كلمة السر: ${code}\nصالح 30 دقيقة.\nلو مش انت اللي طلبته، تجاهل الرسالة دي.`);
    audit(u.id, lockedNow ? 'login_locked' : 'reset_request'); return true;
  });
}
async function loginFailed(email) {
  const k = lockKey(email); if (!k) return;
  D.core.prepare('INSERT INTO login_fails(email,n,last) VALUES(?,1,?) ON CONFLICT(email) DO UPDATE SET n=n+1, last=excluded.last').run(k, Date.now());
  const r = lockRow(k);
  if (r.n >= LOCK_N && !r.locked) {
    D.core.prepare('UPDATE login_fails SET locked=? WHERE email=?').run(Date.now(), k);
    const f = findLogin(k); if (f) { try { await sendResetCode(f, true); } catch (e) { console.error('lock code', e.message); } }
  }
}
const LOCK_MSG = 'الحساب ده اتقفل بعد 5 محاولات غلط. اضغط «نسيت كلمة السر» وهيوصلك كود على تليجرام تغيّر بيه كلمة السر ويتفتح الحساب. لو حسابك مش مربوط بالبوت كلّم الأدمن.';
route('POST', '/api/login', async ({ req, body, res }) => {
  const em = str(body.email) || '';
  if (lockRow(em)?.locked) fail(423, LOCK_MSG);
  const f = findLogin(em), bad = async () => { await loginFailed(em); const r = lockRow(em); if (r?.locked) fail(423, LOCK_MSG); fail(401, `الإيميل أو كلمة المرور غلط${r && r.n >= LOCK_N - 2 ? ` · فاضل ${LOCK_N - r.n} ${LOCK_N - r.n === 1 ? 'محاولة' : 'محاولات'} وبعدها الحساب هيتقفل` : ''}`); };
  if (!f) { // بنك الدكاترة: external team accounts
    const m = BANK.one('SELECT * FROM bank_members WHERE login=? AND active=1', (str(body.email) || '').toLowerCase());
    if (!m || !m.pass || !A.verify(body.pass || '', m.pass)) await bad();
    clearFails(em); res.setHeader('Set-Cookie', [A.makeCookie(`b${m.id}`), A.clearImp()]); return { ok: true, bank: true };
  }
  if (f.owner) { const o = D.owner(f.owner); if (!o.active || !A.verify(body.pass || '', o.pass)) await bad(); clearFails(em); res.setHeader('Set-Cookie', [A.makeCookie(`o${o.id}`), A.clearImp()]); asLogin(f, u => audit(u.id, 'login')); return { ok: true }; }
  // v2.18 every academy account with this email AND this password → one login, then pick the academy
  const accs = D.emailAccounts(str(body.email) || '').filter(x => asLogin(x, u => A.verify(body.pass || '', u.pass)));
  if (!accs.length) await bad();
  clearFails(em);
  const list = accs.map(x => `a${x.aid}u${x.uid}`).join('-');
  if (accs.length === 1) {
    // v2.44 admins / supervisors confirm with a code on Telegram (once per browser for 30 days)
    const tok = await require('./v244').tfaStart(accs[0].aid, accs[0].uid, list, tfaTrusted(req)).catch(() => null);
    if (tok) return { code: true, token: tok, to: 'تليجرام' };
    asLogin(accs[0], u => audit(u.id, 'login')); res.setHeader('Set-Cookie', [A.makeCookie(list), A.clearImp(), A.signedCookie('accts', list, 'accts:', 30 * 86400)]); return { ok: true }; }
  res.setHeader('Set-Cookie', [A.signedCookie('accts', list, 'accts:', 30 * 86400), A.clearImp()]);
  return { choose: accountsOf(list) };
}, { public: true, noAudit: true });
// v2.44 the browsers that already confirmed a code
const tfaTrusted = req => { try { return A.readRaw(req, 'tfa', 'tfa:'); } catch { return null; } };
route('POST', '/api/login/code', async ({ req, body, res }) => {
  let p; try { p = require('./v244').tfaCheck(body.token, body.code); } catch (e) { fail(e.status || 400, e.message); } const list = p.list, f = { aid: p.aid, uid: p.uid };
  asLogin(f, u => audit(u.id, 'login', { tfa: true })); const prev = tfaTrusted(req), keep = [...new Set([...(prev ? String(prev).split('_') : []), `${p.aid}u${p.uid}`])].slice(-6).join('_'); // «_»: a signed cookie value can't hold dots
  res.setHeader('Set-Cookie', [A.makeCookie(list), A.clearImp(), A.signedCookie('accts', list, 'accts:', 30 * 86400), A.signedCookie('tfa', keep, 'tfa:', 30 * 86400)]); return { ok: true };
}, { public: true, noAudit: true });
const accountsOf = list => String(list || '').split('-').map(x => /^a(\d+)u(\d+)$/.exec(x)).filter(Boolean).map(m => { const a = D.academy(Number(m[1])); if (!a || !a.active) return null;
  return D.withAcademy(a.id, () => { const u = one('SELECT id, name, role FROM users WHERE id=? AND active=1', Number(m[2])); return u ? { aid: a.id, academy: setting('brand') || a.name, theme: setting('theme') || 'navy', role: u.role } : null; }); }).filter(Boolean);
// pick / switch academy: only among the accounts this browser proved with the password
route('POST', '/api/login/academy', async ({ req, body, res }) => {
  const list = A.readRaw(req, 'accts', 'accts:'); if (!list) fail(401, 'سجل دخول تاني');
  const m = String(list).split('-').map(x => /^a(\d+)u(\d+)$/.exec(x)).filter(Boolean).find(x => Number(x[1]) === Number(body.aid)); if (!m) fail(403, 'مش مسموح');
  if (!asLogin({ aid: Number(m[1]), uid: Number(m[2]) }, u => { audit(u.id, 'login'); return true; })) fail(403, 'الحساب ده موقوف');
  res.setHeader('Set-Cookie', [A.makeCookie(`a${m[1]}u${m[2]}`), A.clearImp()]); return { ok: true };
}, { public: true, noAudit: true });
route('POST', '/api/forgot', async ({ body }) => {
  const msg = { ok: true, message: 'لو الإيميل ده متسجل وحسابه مربوط بالبوت، الكود وصله على تليجرام. لو حسابك مش مربوط بالبوت كلّم الأدمن يعملك كلمة سر جديدة.' };
  const f = findLogin(str(body.email, 200) || ''); if (!f) return msg;
  await sendResetCode(f, false);
  return msg;
}, { public: true, noAudit: true });
route('POST', '/api/forgot/reset', async ({ body }) => {
  const bad = () => fail(400, 'الكود غلط أو خلص، اطلب كود جديد'), f = findLogin(str(body.email, 200) || ''); if (!f) bad();
  const pass = String(body.pass || '');
  const r = asLogin(f, u => {
    const rc = one('SELECT * FROM reset_codes WHERE user_id=?', u.id); if (!rc || rc.exp < Date.now() || rc.tries >= 5) return 'bad';
    if (!A.verify(String(body.code || '').trim(), rc.code)) { run('UPDATE reset_codes SET tries=tries+1 WHERE user_id=?', u.id); return 'bad'; }
    if (pass.length < 8) return 'short';
    const h = A.hash(pass); if (u.owner_id) D.syncOwner(u.owner_id, { pass: h }); else run('UPDATE users SET pass=? WHERE id=?', h, u.id);
    run('DELETE FROM reset_codes WHERE user_id=?', u.id); audit(u.id, 'password_reset'); clearFails(body.email); return 'ok';
  });
  if (r === 'short') fail(400, 'كلمة السر لازم 8 حروف على الأقل'); if (r !== 'ok') bad();
  return { ok: true };
}, { public: true, noAudit: true });
route('POST', '/api/logout', async ({ res }) => { res.setHeader('Set-Cookie', [A.clearCookie(), A.clearImp(), 'ac=; Path=/; Max-Age=0', 'accts=; HttpOnly; Path=/; Max-Age=0']); return { ok: true }; }, { public: true, noAudit: true });
route('POST', '/api/impersonate/:id', async ({ u, p, res, req }) => {
  const realAdmin = u.role === 'admin' ? u : A.impFromReq(req); if (!realAdmin) fail(403, 'الأدمن بس');
  const t = one('SELECT id, name, role, active, owner_id FROM users WHERE id=?', int(p.id)) || fail(404, 'مش موجود');
  if (!t.active) fail(400, 'الحساب ده مقفول'); if (t.role === 'admin') fail(400, 'مينفعش تدخل على حساب أدمن');
  res.setHeader('Set-Cookie', [A.makeCookie(`a${D.aid()}u${t.id}`), A.impCookie(A.subj(realAdmin))]); audit(realAdmin.id, 'impersonate', { as: t.id });
  return { ok: true };
}, { noAudit: true });
route('POST', '/api/impersonate-stop', async ({ res, req }) => {
  const a = A.impFromReq(req) || fail(400, 'إنت مش داخل على حساب حد');
  res.setHeader('Set-Cookie', [A.makeCookie(A.subj(a)), A.clearImp()]); return { ok: true };
});
route('GET', '/api/me', async ({ u, req }) => {
  const x = one('SELECT id,name,email,role,tg_id,link_code,tg_username,whatsapp FROM users WHERE id=?', u.id);
  const imp = x.role !== 'admin' ? A.impFromReq(req) : null;
  const ac = D.academy(D.aid());
  const bu = ac.bot_username || process.env.BOT_USERNAME || null;
  x.codes = u.role === 'doctor' ? {} : (() => { try { return Object.fromEntries(require('./codefmt').map()); } catch { return {}; } })(); // v2.42 batch codes with an arrow (doctors never see codes)
  return { ...x, see_subs: L.seeSubs(u) /* v2.53 */, version: VERSION, owner: !!u.owner_id, accounts: !u.owner_id && req ? (accts => accts.length > 1 ? accts : undefined)(accountsOf(A.readRaw(req, 'accts', 'accts:'))) : undefined, fb: !!u.owner_id, /* v2.52 the feedback page is the owner's only */ bank: !!u.owner_id || BANK.memberFor(D.aid(), u.id), bot: bu, hide: [...require('./vis').hideList(x), ...require('./ownerOnly').hideMore(u)], otabs: require('./ownerOnly').tabsOff(u), feats: require('./ownerOnly').feats(), acad: require('./ownerOnly').acad(u), grants: require('./ownerOnly').acad(u) ? [] : require('./vis').grants(x), owner: !!u.owner_id, manager: x.role === 'admin' && !u.owner_id, academy: { id: ac.id, name: ac.name }, academies: u.owner_id ? D.academies().map(a => ({ id: a.id, name: a.name })) : undefined, theme: setting('theme') || 'navy',
    impersonated_by: imp ? imp.name : null, linked: !!x.tg_id, brand: setting('brand'), notes: L.notesOn(), notes_self: x.role === 'doctor' ? L.notesSelf(x.id) : undefined, pb: { sup: setting('pb_sup') === '1', on: setting('pb_on') !== '0', base: Number(setting('pb_base') ?? 60), step: Number(setting('pb_step') ?? 10), amount: Number(setting('pb_amount') ?? 1000) }, dhikr: Number(setting('dhikr_minutes') ?? 30), qa: L.QA, types: L.TYPES, daily: L.DAILY, weekly: L.WEEKLY,
    timing: { coordinator: L.timing('coordinator'), supervisor: L.timing('supervisor'), cs: L.timing('cs') }, timing_users: (() => { try { return JSON.parse(setting('timing_users') || '{}'); } catch { return {}; } })(),
    score_level: setting('score_level') || 'medium',
    settings: { deadline_hours: setting('deadline_hours'), upload_minutes: setting('upload_minutes'), coord_reply_minutes: setting('coord_reply_minutes'), cs_reply_minutes: setting('cs_reply_minutes'), sup_grace_minutes: setting('sup_grace_minutes') }, kinds: L.KINDS, today: L.dayStr(), week: L.weekStr() };
});
route('POST', '/api/me/password', async ({ u, body }) => {
  const x = u.owner_id ? D.owner(u.owner_id) : one('SELECT pass FROM users WHERE id=?', u.id);
  if (!A.verify(body.old || '', x.pass)) fail(400, 'كلمة المرور الحالية غلط');
  if (!body.new || String(body.new).length < 8) fail(400, 'كلمة المرور الجديدة لازم 8 حروف على الأقل');
  const h = A.hash(body.new); if (u.owner_id) D.syncOwner(u.owner_id, { pass: h }); else run('UPDATE users SET pass=? WHERE id=?', h, u.id); return { ok: true };
});

/* payout methods */
const PAYOUT = { vodafone: 'فودافون كاش', instapay: 'إنستاباي', bank: 'حساب بنكي' };
const ROLE_AR = { admin: 'مدير الأكاديمية', supervisor: 'مشرف', coordinator: 'مسؤول دفعة', cs: 'خدمة عملاء', doctor: 'دكتور' };
function notifyChange(u, what) { audit(u.id, 'profile_change', { what }); const x = one('SELECT name, role FROM users WHERE id=?', u.id); if (x.role !== 'admin') bot.sendAdmin(`تنبيه: ${x.name} (${ROLE_AR[x.role]}) ${what}.\nراجعها من الحسابات.`).catch(() => {}); }
route('GET', '/api/me/payout', async ({ u }) => all('SELECT * FROM payout_methods WHERE user_id=? ORDER BY id', u.id));
route('PUT', '/api/me/contact', async ({ u, body }) => {
  const tgu = (str(body.tg_username, 64) || '').replace(/^@/, '').replace(/[^\w]/g, '') || null, wa = (str(body.whatsapp, 30) || '').replace(/[^\d+]/g, '') || null;
  const old = one('SELECT tg_username, whatsapp FROM users WHERE id=?', u.id);
  run('UPDATE users SET tg_username=?, whatsapp=? WHERE id=?', tgu, wa, u.id);
  if (old.tg_username !== tgu || old.whatsapp !== wa) notifyChange(u, `غيّر بيانات التواصل (تليجرام: ${tgu ? '@' + tgu : '—'} · واتساب: ${wa || '—'})`);
  return { ok: true };
}, { noAudit: true });
route('GET', '/api/me/transfers', async ({ u }) => all('SELECT id, note, file_name, mime, created_at, needs_confirm, confirmed_at, problem, problem_at, settlement_id, (file_path IS NOT NULL) has_file FROM transfer_msgs WHERE user_id=? ORDER BY created_at DESC LIMIT 30', u.id));
route('POST', '/api/me/transfers/:id/confirm', async ({ u, p }) => {
  const t = one('SELECT * FROM transfer_msgs WHERE id=? AND user_id=?', int(p.id), u.id) || fail(404, 'مش موجود');
  if (!t.confirmed_at) await bot.confirmTransfer(t, u); return { ok: true };
}, { noAudit: true });
route('POST', '/api/me/transfers/:id/problem', async ({ u, p, body }) => {
  const t = one('SELECT * FROM transfer_msgs WHERE id=? AND user_id=?', int(p.id), u.id) || fail(404, 'مش موجود');
  await bot.recordTransferProblem(t, u, req1(str(body.text, 1000), 'المشكلة'), null); return { ok: true };
}, { noAudit: true });
route('GET', '/api/transfers/:id/file', async ({ u, p, res }) => {
  const t = one('SELECT * FROM transfer_msgs WHERE id=?', int(p.id)) || fail(404, 'مش موجود');
  if (u.role !== 'admin' && t.user_id !== u.id) fail(403, 'مش مسموح'); if (!t.file_path || !fs.existsSync(t.file_path)) fail(404, 'مفيش ملف');
  res.writeHead(200, { 'content-type': t.mime || 'application/octet-stream', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' }); fs.createReadStream(t.file_path).pipe(res);
});
route('POST', '/api/finance/:id/message', async ({ u, body, files, p }) => {
  need(u, 'admin'); const id = int(p.id), target = one('SELECT id, name, tg_id FROM users WHERE id=?', id) || fail(404, 'مش موجود');
  const note = str(body.note, 2000), f = files.receipt; if (!note && !f) fail(400, 'اكتب ملاحظة أو ارفع الإيصال');
  const confirm = body.confirm === undefined ? !!f : ['1', 'true', 'on', true, 1].includes(body.confirm), sid = int(body.settlement_id);
  const st = sid ? one('SELECT * FROM settlements WHERE id=? AND user_id=?', sid, id) || fail(400, 'التقفيل ده مش بتاعه') : null;
  let fp = null; if (f) { fp = path.join(attDir(), `tr-${id}-${Date.now()}-${f.name.replace(/[^\w.\-]+/g, '_').slice(-50)}`); fs.writeFileSync(fp, f.buf); }
  const r = run('INSERT INTO transfer_msgs(user_id,note,file_path,file_name,mime,by,created_at,needs_confirm,settlement_id) VALUES(?,?,?,?,?,?,?,?,?)', id, note, fp, f ? f.name : null, f ? f.mime : null, u.id, Date.now(), confirm ? 1 : 0, st ? st.id : null);
  const tid = Number(r.lastInsertRowid);
  let ok = false;
  if (target.tg_id) {
    if (st) await bot.sendFile('sendDocument', 'document', target.tg_id, statementPdf(st.id), `كشف-حساب-${st.period}.pdf`, `كشف حساب ${st.period}`, 'application/pdf');
    const cap = `رسالة من الحسابات${note ? `\n\n${note}` : ''}${confirm ? '\n\nلما يوصلك التحويل دوس "استلمت ✓"، ولو فيه مشكلة دوس "فيه مشكلة".' : ''}`;
    const kb = confirm ? bot.transferKb(tid) : undefined;
    if (f) ok = !!(await bot.sendFile((f.mime || '').startsWith('image/') ? 'sendPhoto' : 'sendDocument', (f.mime || '').startsWith('image/') ? 'photo' : 'document', target.tg_id, f.buf, f.name, cap, f.mime, null, kb));
    else ok = !!(await bot.send(target.tg_id, cap, kb ? { reply_markup: kb } : {}));
  }
  run('UPDATE transfer_msgs SET delivered=? WHERE id=?', ok ? 1 : 0, tid);
  return { ok: true, delivered: ok };
});
route('POST', '/api/me/payout', async ({ u, body }) => {
  const kind = body.kind in PAYOUT ? body.kind : fail(400, 'اختار طريقة التحويل');
  const name = req1(str(body.name, 120), 'الاسم');
  if (kind === 'bank') { req1(str(body.bank, 120), 'اسم البنك'); if (!str(body.iban, 60) && !str(body.account, 60)) fail(400, 'اكتب الأيبان أو رقم الحساب'); }
  else req1(str(body.number, 60), 'الرقم');
  run('INSERT INTO payout_methods(user_id,kind,name,number,bank,iban,account,created_at) VALUES(?,?,?,?,?,?,?,?)', u.id, kind, name, str(body.number, 60), str(body.bank, 120), str(body.iban, 60), str(body.account, 60), Date.now());
  notifyChange(u, `ضاف طريقة تحويل جديدة (${PAYOUT[kind]})`);
  return { ok: true };
}, { noAudit: true });
route('DELETE', '/api/me/payout/:id', async ({ u, p }) => { const x = one('SELECT kind FROM payout_methods WHERE id=? AND user_id=?', int(p.id), u.id); if (x) { run('DELETE FROM payout_methods WHERE id=?', int(p.id)); notifyChange(u, `مسح طريقة تحويل (${PAYOUT[x.kind]})`); } return { ok: true }; }, { noAudit: true });

/* home */
route('GET', '/api/home/list', async ({ u, q }) => { need(u, 'admin', 'supervisor', 'coordinator', 'cs'); return L.summaryList(u, String(q.k || '')); });
route('GET', '/api/home', async ({ u }) => {
  const out = { summary: u.role === 'doctor' ? null : L.daySummary(u), alerts: L.alerts(u).slice(0, 60) };
  if (u.role !== 'doctor') out.batches = L.batchRows(u);
  if (u.role === 'doctor') out.stats = L.doctorStats(u.id);
  if (u.role === 'coordinator' && L.coordScoresOn()) out.mine = L.coordinatorStats(u.id);
  if (u.role === 'supervisor') out.mine = L.supervisorStats(u.id);
  if (u.role === 'cs') out.mine = L.csStats(u.id);
  if (u.role === 'admin' || u.role === 'supervisor') {
    const days = []; const t0 = L.dayStart();
    const ls = L.scopedLectures(u, 'AND sent_at>=?', t0 - 13 * L.DAY);
    for (let i = 13; i >= 0; i--) { const a = t0 - i * L.DAY, b = a + L.DAY, d = ls.filter(l => l.sent_at >= a && l.sent_at < b);
      days.push({ day: L.dayStr(a + L.H * 12), sent: d.length, late: d.filter(l => L.isLate(l.video_at, l.sent_at, l.excused || l.deferred) || L.isLate(l.q_at, l.sent_at, l.excused || l.deferred)).length, ontime: d.filter(l => L.delivered(l) && !L.isLate(l.video_at, l.sent_at, l.excused || l.deferred) && !L.isLate(l.q_at, l.sent_at, l.excused || l.deferred)).length }); }
    out.days = days;
  }
  return out;
});

/* universities & batches */
// v2.29 importance of each university (admin only): decides which lecture a doctor explains first when importance is equal
route('GET', '/api/uni-rank', async ({ u }) => { need(u, 'admin'); const r = L.uniRank(); return all('SELECT id, code, name FROM universities ORDER BY name').map(x => ({ ...x, rank: r[x.id] ?? null })).sort((a, b) => (a.rank ?? 1e6) - (b.rank ?? 1e6) || a.name.localeCompare(b.name)); });
route('PUT', '/api/uni-rank', async ({ u, body }) => { need(u, 'admin'); const ids = (Array.isArray(body.order) ? body.order : []).map(int).filter(Boolean); const m = {}; ids.forEach((id, i) => { m[id] = i + 1; });
  run("INSERT INTO settings(key,value) VALUES('uni_rank',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(m)); audit(u.id, 'uni_rank', m); try { L.updateDeferrals(); } catch {} return { ok: true }; });
route('GET', '/api/universities', async ({ u }) => { need(u, 'admin', 'supervisor', 'coordinator', 'cs'); require('./clean').ensureAliases(); return all('SELECT u.*, (SELECT COUNT(*) FROM batches b WHERE b.university_id=u.id) batches FROM universities u ORDER BY code').map(x => ({ ...x, suggest: require('./clean').suggestAliases(x.name).filter(a => !String(x.aliases || '').split(/[\n,،]+/).map(s => s.trim()).includes(a)) })); });
// v2.45 delete a university (only when no batch is under it) · its other names / abbreviations for the cleaning
route('DELETE', '/api/universities/:id', async ({ u, p }) => { need(u, 'admin'); const id = int(p.id), x = one('SELECT * FROM universities WHERE id=?', id) || fail(404, 'الجامعة مش موجودة');
  const n = (one('SELECT COUNT(*) n FROM batches WHERE university_id=?', id) || {}).n || 0; if (n) fail(400, `مينفعش تتمسح: تحتها ${n} دفعة. انقل الدفعات أو امسحها الأول.`);
  run('DELETE FROM universities WHERE id=?', id); require('./clean').resetCache(); audit(u.id, 'uni_delete', { id, name: x.name }); return { ok: true }; });
route('POST', '/api/universities', async ({ u, body }) => { need(u, 'admin'); const r = run('INSERT INTO universities(code,name) VALUES(?,?)', req1(str(body.code, 20), 'الكود'), req1(str(body.name, 100), 'الاسم')); require('./clean').resetCache(); return { id: Number(r.lastInsertRowid) }; });
route('PATCH', '/api/universities/:id', async ({ u, body, p }) => { need(u, 'admin'); require('./clean').ensureAliases(); if (str(body.code, 20) && one('SELECT 1 FROM universities WHERE code=? AND id<>?', str(body.code, 20), int(p.id))) fail(400, 'الكود ده مستخدم لجامعة تانية'); run('UPDATE universities SET code=COALESCE(?,code), name=COALESCE(?,name) WHERE id=?', str(body.code, 20), str(body.name, 100), int(p.id));
  if (typeof body.aliases === 'string' || Array.isArray(body.aliases)) run('UPDATE universities SET aliases=? WHERE id=?', [...new Set((Array.isArray(body.aliases) ? body.aliases : String(body.aliases).split(/[\n,،]+/)).map(s => String(s).trim()).filter(s => s.length >= 2))].join('\n').slice(0, 2000), int(p.id)); require('./clean').resetCache(); return { ok: true }; });
route('GET', '/api/batches', async ({ u }) => { need(u, 'admin', 'supervisor', 'coordinator', 'cs'); return L.batchRows(u); });
route('POST', '/api/batches', async ({ u, body }) => {
  need(u, 'admin');
  const uni = one('SELECT * FROM universities WHERE id=?', req1(int(body.university_id), 'الجامعة')) || fail(400, 'الجامعة مش موجودة');
  const year = req1(str(body.year, 40), 'السنة'), code = str(body.code, 20) || `${uni.code}-${str(body.year_no, 5) || year}`;
  const r = run('INSERT INTO batches(university_id,year,code,supervisor_id,coordinator_id,expected_subs,rev_mode) VALUES(?,?,?,?,?,?,?)', uni.id, year, code, int(body.supervisor_id), int(body.coordinator_id), int(body.expected_subs) || 0, ['auto', 'manual', 'none'].includes(body.rev_mode) ? body.rev_mode : 'auto'); // v2.46.24 a new batch: revisions automatic unless chosen otherwise
  return { id: Number(r.lastInsertRowid) };
});
route('POST', '/api/batches/:id/exams', async ({ u, body, p }) => {
  const id = int(p.id); if (!canBatch(u, id) || !['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح');
  const d = /^\d{4}-\d{2}-\d{2}$/.test(body.date || '') ? body.date : fail(400, 'اكتب تاريخ الامتحان');
  try { return require('./modules').addExam(id, d, str(body.name, 200), u.id, int(body.module_id)); } catch (e) { fail(e.status || 400, e.message); } // v2.46.11 the module is the one source
});
route('DELETE', '/api/exams/:id', async ({ u, p }) => {
  const e = one('SELECT * FROM exams WHERE id=?', int(p.id)) || fail(404, 'مش موجود');
  if (!canBatch(u, e.batch_id) || !['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); run('DELETE FROM exams WHERE id=?', e.id); return { ok: true };
});
route('PATCH', '/api/batches/:id', async ({ u, body, p }) => {
  const id = int(p.id); if (!canBatch(u, id) || u.role === 'cs') fail(403, 'مش مسموح');
  if (body.exam_date && /^\d{4}-\d{2}-\d{2}$/.test(body.exam_date)) { try { require('./modules').addExam(id, body.exam_date, str(body.exam_note, 200), u.id, int(body.module_id)); } catch (e) { fail(e.status || 400, e.message); } }
  if (u.role === 'admin') {
    for (const [k, f] of [['year', v => str(v, 40)], ['code', v => str(v, 20)], ['supervisor_id', int], ['coordinator_id', int], ['expected_subs', int], ['active', int]])
      if (k in body) run(`UPDATE batches SET ${k}=? WHERE id=?`, f(body[k]), id);
    if ('batch_no' in body) { try { require('./customers').setBatchNo(id, body.batch_no); } catch (e) { fail(e.status || 400, e.message); } } // v2.47 the batch's number (KF226…): the start of its students' codes
  }
  return { ok: true };
});

/* doctors */
function doctorRow(id, u) {
  const d = one('SELECT u.id,u.name,u.email,u.phone,u.tg_id,u.link_code,u.active,doc.* FROM users u JOIN doctors doc ON doc.user_id=u.id WHERE u.id=?', id);
  if (!d) return null;
  const st = L.doctorStats(id); const r = { ...d, linked: !!d.tg_id, stats: { ...st } };
  { const a = L.docAvail(id); r.left_today = Math.max(0, a.cap - a.today); r.late_now = a.late; } if (!u.owner_id && u.id !== id) { delete r.capacity; delete r.stats.capacity; }
  delete r.tg_id; if (u.role !== 'admin') { delete r.link_code; delete r.adj; }
  if (!['admin', 'coordinator', 'supervisor'].includes(u.role)) { delete r.price_theory; delete r.price_practical; delete r.price_revision; }
  return r;
}
// temporary suspension: we're not working with this doctor right now
route('POST', '/api/doctors/:id/suspend', async ({ u, p, body }) => {
  need(u, 'admin', 'supervisor'); const id = int(p.id); one("SELECT 1 FROM users WHERE id=? AND role='doctor'", id) || fail(404, 'الدكتور مش موجود');
  const on = body.on === true || body.on === 1 || body.on === '1';
  run('UPDATE doctors SET suspended=?, suspend_reason=?, suspended_at=?, suspended_by=? WHERE user_id=?', on ? 1 : 0, on ? str(body.reason, 300) : null, on ? Date.now() : null, on ? u.id : null, id);
  return { ok: true, suspended: on };
});
route('GET', '/api/doctors', async ({ u }) => {
  need(u, 'admin', 'supervisor', 'coordinator', 'cs');
  const ids = u.role === 'coordinator' ? coordDocIds(u) /* v2.53 a follower: the doctors of his batches only */ : ['admin', 'supervisor', 'cs'].includes(u.role) ? all("SELECT id FROM users WHERE role='doctor' AND active=1").map(r => r.id) : L.scopedDoctorIds(u);
  return ids.map(id => doctorRow(id, u)).filter(Boolean);
});
// v2.53 the doctors a follower may see: who explained (or has) a lecture in his batches + who is set for a subject of them
function coordDocIds(u) {
  const b = L.batchIds(u) || []; if (!b.length) return [];
  const s = new Set(L.scopedDoctorIds(u)); try { for (const r of all(`SELECT DISTINCT doctor_id id FROM batch_doctors WHERE batch_id IN (${b.join(',')})`)) s.add(r.id); } catch { /* no table yet */ }
  return [...s].filter(id => one("SELECT 1 x FROM users WHERE id=? AND role='doctor' AND active=1", id));
}
route('GET', '/api/doctors/:id', async ({ u, p }) => {
  const id = int(p.id); if (u.role === 'doctor' && u.id !== id) fail(403, 'مش مسموح');
  if (u.role === 'coordinator' && !coordDocIds(u).includes(id)) fail(403, 'الدكتور ده مش بيشرح لدفعاتك'); // v2.53
  const d = doctorRow(id, u) || fail(404, 'مش موجود');
  d.lectures = L.scopedLectures(u, 'AND doctor_id=? ORDER BY sent_at DESC LIMIT 40', id).map(l => sanitizeLecture(l, u));
  d.penalties = all('SELECT * FROM penalties WHERE user_id=? ORDER BY created_at DESC', id);
  if (u.role !== 'doctor') { const x = one('SELECT notes_exempt, notes_self FROM users WHERE id=?', id) || {}; d.notes_cfg = { on: L.notesOn(), exempt: !!x.notes_exempt, self: x.notes_self == null ? 'default' : x.notes_self ? 'allow' : 'block', self_now: L.notesSelf(id), def_self: setting('notes_self') === '1', no_notes_30: (one('SELECT COUNT(*) n FROM lectures WHERE doctor_id=? AND no_notes_by=? AND no_notes_at>?', id, id, Date.now() - 30 * L.DAY) || {}).n || 0 }; } // v2.46.10
  if (NOTE_ROLES.includes(u.role)) d.notes = doctorNotes(id, u);
  return d;
});
const NOTE_ROLES = ['admin', 'supervisor', 'coordinator'];
const doctorNotes = (id, u) => all('SELECT n.id, n.body, n.created_at, n.by, w.name author, w.role author_role FROM doctor_notes n LEFT JOIN users w ON w.id=n.by WHERE n.doctor_id=? ORDER BY n.created_at DESC', id).map(n => ({ ...n, mine: n.by === u.id || u.role === 'admin' }));
// v2.53 «📊 تقرير الدكتور»: a period (from–to, days in the academy's time) → explained (the video came in the period), on time / late,
//  total lateness, still with him (sent in the period, no video yet) + every lecture. The supervisor: his batches only.
// v2.53 a doctor's lectures in a period (one doctor, or every doctor side by side)
function docRange(q) { const okD = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')), today = L.dayStr(), from = okD(q.from) ? q.from : today, to = okD(q.to) ? q.to : from;
  if (to < from) fail(400, 'التاريخ «لحد» قبل «من»'); return { from, to, a: L.dayStart(Date.parse(from + 'T12:00:00Z')), z: L.dayStart(Date.parse(to + 'T12:00:00Z') + L.DAY) }; }
function docRow(l, Dl) { const due = l.sent_at + Dl, free = !!(l.excused || l.deferred), late = l.video_at && !free ? Math.max(0, l.video_at - due) : 0, bc = one('SELECT code FROM batches WHERE id=?', l.batch_id) || {};
  return { id: l.id, doctor_id: l.doctor_id, name: l.name, batch: bc.code || '', type: l.type, type_label: L.typeLabel(l), sent_at: l.sent_at, video_at: l.video_at || null, q_at: l.q_at || null, no_q: !!l.no_q, due, late_ms: late, excused: free, open: !l.video_at, open_late_ms: !l.video_at && !free && Date.now() > due ? Date.now() - due : 0 }; }
function docBoxes(rows) { const ex = rows.filter(r => !r.open), lateR = ex.filter(r => r.late_ms > 0);
  return { explained: ex.length, on_time: ex.length - lateR.length, late: lateR.length, late_ms: lateR.reduce((s, r) => s + r.late_ms, 0), open: rows.filter(r => r.open).length, open_late: rows.filter(r => r.open_late_ms > 0).length }; }
const DOC_IN = 'AND ((video_at>=? AND video_at<?) OR (video_at IS NULL AND sent_at>=? AND sent_at<?))';
route('GET', '/api/doctors/:id/report', async ({ u, p, q }) => {
  need(u, 'admin', 'supervisor'); const id = int(p.id), d = one("SELECT id, name FROM users WHERE id=? AND role='doctor'", id) || fail(404, 'مش موجود');
  const { from, to, a, z } = docRange(q), Dl = L.deadline();
  const rows = L.scopedLectures(u, `AND doctor_id=? ${DOC_IN} ORDER BY COALESCE(video_at, sent_at)`, id, a, z, a, z).map(l => docRow(l, Dl));
  return { doctor: d, from, to, boxes: docBoxes(rows), rows };
});
route('GET', '/api/followers/:id/report', async ({ u, p, q }) => { try { return require('./folrep').report(u, int(p.id), q || {}); } catch (e) { fail(e.status || 400, e.message); } }); // v2.53 «📊 تقرير المتابع»
route('GET', '/api/doctors-report', async ({ u, q }) => {
  need(u, 'admin', 'supervisor'); const { from, to, a, z } = docRange(q), Dl = L.deadline();
  const by = new Map(); for (const l of L.scopedLectures(u, `AND doctor_id IS NOT NULL ${DOC_IN} ORDER BY COALESCE(video_at, sent_at)`, a, z, a, z)) { const r = docRow(l, Dl); if (!by.has(r.doctor_id)) by.set(r.doctor_id, []); by.get(r.doctor_id).push(r); }
  const docs = [...by.entries()].map(([id, rows]) => { const d = one('SELECT id, name FROM users WHERE id=?', id) || { id, name: '#' + id }, b = docBoxes(rows);
    return { id: d.id, name: d.name, ...b, total: rows.length, on_time_pct: b.explained ? Math.round(100 * b.on_time / b.explained) : null, avg_late_ms: b.late ? Math.round(b.late_ms / b.late) : 0 }; });
  docs.sort((x, y) => y.explained - x.explained || (y.on_time_pct ?? -1) - (x.on_time_pct ?? -1) || x.name.localeCompare(y.name));
  const sum = docBoxes([...by.values()].flat());
  return { from, to, docs, sum };
});
route('POST', '/api/doctors/:id/notes', async ({ u, p, body }) => {
  need(u, ...NOTE_ROLES); const id = int(p.id); one("SELECT 1 FROM users WHERE id=? AND role='doctor'", id) || fail(404, 'مش موجود');
  run('INSERT INTO doctor_notes(doctor_id,by,body,created_at) VALUES(?,?,?,?)', id, u.id, req1(str(body.body, 2000), 'الملاحظة'), Date.now());
  return doctorNotes(id, u);
});
route('DELETE', '/api/notes/:id', async ({ u, p }) => {
  need(u, ...NOTE_ROLES); const n = one('SELECT * FROM doctor_notes WHERE id=?', int(p.id)) || fail(404, 'مش موجودة');
  if (n.by !== u.id && u.role !== 'admin') fail(403, 'تقدر تمسح ملاحظاتك بس'); run('DELETE FROM doctor_notes WHERE id=?', n.id); return { ok: true };
});
route('PATCH', '/api/doctors/:id', async ({ u, body, p }) => {
  need(u, 'admin'); const id = int(p.id);
  if ('capacity' in body && !u.owner_id) delete body.capacity;
  for (const k of ['price_theory', 'price_practical', 'price_revision', 'capacity', 'adj']) if (k in body) run(`UPDATE doctors SET ${k}=? WHERE user_id=?`, real(body[k]) ?? 0, id);
  return { ok: true };
});

// v2.46.10 the notes of one doctor: exempted from them · may he say «مفيش نوتس» himself (default / allowed / not allowed)
route('PATCH', '/api/doctors/:id/notes', async ({ u, body, p }) => { need(u, 'admin', 'supervisor'); const id = int(p.id); one("SELECT 1 x FROM users WHERE id=? AND role='doctor'", id) || fail(404, 'مش موجود');
  if ('exempt' in body) run('UPDATE users SET notes_exempt=? WHERE id=?', body.exempt === true || body.exempt === 1 || body.exempt === '1' ? 1 : 0, id);
  if ('self' in body) { if (!['default', 'allow', 'block'].includes(body.self)) fail(400, 'اختار'); run('UPDATE users SET notes_self=? WHERE id=?', body.self === 'default' ? null : body.self === 'allow' ? 1 : 0, id); }
  audit(u.id, 'doctor_notes', { id, ...body }); return { ok: true }; });
route('POST', '/api/doctors/:id/queue', async ({ u, body, p }) => {
  need(u, 'admin', 'supervisor'); const did = int(p.id), ids = (Array.isArray(body.order) ? body.order : []).map(Number);
  const before = L.queueSort(all('SELECT * FROM lectures WHERE doctor_id=? AND (video_at IS NULL OR q_at IS NULL)', did)).map(x => x.id).join(',');
  tx(() => ids.forEach((lid, i) => { const l = one('SELECT batch_id FROM lectures WHERE id=? AND doctor_id=?', lid, did); if (l && canBatch(u, l.batch_id)) run('UPDATE lectures SET queue_pos=? WHERE id=?', i + 1, lid); }));
  const after = L.queueSort(all('SELECT * FROM lectures WHERE doctor_id=? AND (video_at IS NULL OR q_at IS NULL)', did)).map(x => x.id).join(',');
  let notified = false; // v2.24 tell the doctor the new order so he starts with the most important
  if (after !== before && body.notify !== false) { const d = one('SELECT * FROM users WHERE id=?', did); if (d && d.tg_id) notified = !!(await bot.send(d.tg_id, '🔢 رتّبنالك محاضراتك حسب الأهمية، ابدأ بالأولى وبعدها اللي بعدها:\n\n' + bot.tasksText(d))); }
  audit(u.id, 'doctor_queue', { doctor: did, order: ids });
  return { ok: true, changed: after !== before, notified };
});
// v2.50 what each person SEES of his place: real + the manager's shift + (doctors) the places his lateness cost him; every number once (the made-up competitors count as people)
function shownRanks(role, m, list, joint) {
  const RP = require('./rankpen');
  if (joint) { const sh = jointShift(role), of = Math.max(list.length + fakeExtra(sh, list.length), list.length + sh.shift);
    return { of, map: RP.shownList(list.map(x => ({ key: `${x.aid}:${x.id}`, rank: x.rank, aid: x.aid, id: x.id })), sh.shift, of, r => (role === 'doctor' ? D.withAcademy(r.aid, () => RP.placesOf(r.id)) : 0)) }; }
  let sh = {}; try { sh = JSON.parse(setting('rank_shift') || '{}')[role] || {}; } catch {}
  const shift = Math.max(0, Number(sh.shift) || 0), of = Math.max(list.length + fakeExtra(sh, list.length), list.length + shift);
  return { of, map: RP.shownList(list.map(x => ({ key: String(x.id), rank: x.rank })), shift, of, r => (role === 'doctor' ? RP.placesOf(Number(r.key)) : 0)) };
}
route('GET', '/api/myrank', async ({ u }) => {
  if (u.role === 'admin') return { rank: null };
  const m = L.dayStr().slice(0, 7);
  if (jointRoles()[u.role]) { const all_ = jointRankings(m, u.role), me = all_.find(x => x.aid === D.aid() && x.id === u.id), sr = shownRanks(u.role, m, all_, true);
    return { month: m, rank: me ? sr.map.get(`${D.aid()}:${u.id}`) : null, of: sr.of, score: me ? me.score : null, joint: true }; }
  const list = rankings(m)[u.role] || [], me = list.find(x => x.id === u.id);
  // what staff see: the manager can push everyone down N places and show a bigger field (real ranking stays on the ranking page)
  const sr = shownRanks(u.role, m, list, false);
  return { month: m, rank: me ? sr.map.get(String(u.id)) : null, of: sr.of, score: me ? me.score : null };
});

/* lectures */
route('GET', '/api/lectures', async ({ u, q }) => {
  if (q.doctor_id && !q.doctor) q.doctor = q.doctor_id; if (q.batch_id && !q.batch) q.batch = q.batch_id; if (q.status && !q.state) q.state = q.status; // v2.48 the names people (and the report checker) try first
  let ls = L.scopedLectures(u, 'ORDER BY sent_at DESC LIMIT 1500');
  if (q.batch) ls = ls.filter(l => l.batch_id === int(q.batch));
  if (q.doctor) ls = ls.filter(l => l.doctor_id === int(q.doctor));
  if (q.type) ls = ls.filter(l => l.type === q.type);
  if (q.priority !== undefined && q.priority !== '' && u.role !== 'doctor') ls = ls.filter(l => l.priority === int(q.priority));
  if (q.sort === 'priority' && u.role !== 'doctor') ls.sort((a, b) => b.priority - a.priority || a.sent_at - b.sent_at);
  if (u.role === 'doctor' || q.sort === 'queue') { const open = L.queueSort(ls.filter(l => !L.delivered(l))), done = ls.filter(l => L.delivered(l)).sort((a, b) => b.sent_at - a.sent_at); ls = [...open, ...done]; }
  let out = ls.map(l => sanitizeLecture(l, u));
  if (q.state === 'open') { // v2.53 what isn't finished, in the order to work on it: late (most late first) → in progress (nearest deadline) → under review (oldest) → waiting upload (oldest approval)
    const G = { late: 0, progress: 1, review: 2, upload: 3 }, raw = new Map(ls.map(l => [l.id, l])), at = d => { const l = raw.get(d.id) || d; return d.state === 'review' ? Math.max(l.video_at || 0, l.q_at || 0) || l.sent_at : d.state === 'upload' ? Math.max(l.video_ok_at || 0, l.q_ok_at || 0) || l.sent_at : l.sent_at; };
    out = out.filter(d => d.state in G).sort((a, b) => G[a.state] - G[b.state] || at(a) - at(b) || a.id - b.id);
  } else if (q.state) out = out.filter(l => l.state === q.state);
  if (q.q) { const nz = x => String(x || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي'), s = nz(q.q).replace(/^#/, '').trim(), words = s.split(/\s+/).filter(Boolean); // v2.46 every word: name, number, doctor, subject, batch, university
    out = out.filter(l => { const hay = nz(`#${l.id} ${l.id} ${l.name} ${l.batch_code || ''} ${l.doctor || ''} ${l.university || ''} ${l.type_label || ''} ${(one('SELECT name FROM subjects WHERE id=?', l.subject_id || 0) || {}).name || ''}`); return words.every(w => hay.includes(w)); }); }
  out = out.slice(0, int(q.limit) || (q.state === 'open' ? 800 : 300));
  // v2.48 «light=1»: the list without the big texts (the guide's / questions' JSON …) — the same lectures, a small answer
  if (q.light === '1' || q.light === 'true') out = out.map(d => { const o = {}; for (const [k, v] of Object.entries(d)) { if (['ai_sum', 'ai_q', 'sum_ai'].includes(k)) continue; if (typeof v === 'string' && v.length > 600) continue; if (v && typeof v === 'object' && JSON.stringify(v).length > 1500) continue; o[k] = v; } return o; });
  if (['admin', 'supervisor', 'coordinator'].includes(u.role)) { const NER = require('./nerdio'), raw = new Map(ls.map(l => [l.id, l])); for (const d of out) if (!d.uploaded_at && raw.get(d.id)) { try { d.auto_up = NER.autoState(raw.get(d.id)); } catch { /* */ } } } // v2.46.21 what the automatic upload waits for
  return out;
});
route('GET', '/api/lectures/:id', async ({ u, p }) => {
  const l = one('SELECT * FROM lectures WHERE id=?', int(p.id)) || fail(404, 'مش موجودة');
  if (u.role === 'doctor' ? l.doctor_id !== u.id : !canBatch(u, l.batch_id)) fail(403, 'مش مسموح');
  const d = sanitizeLecture(l, u); d.has_lec_file = !!(l.lec_file || l.lec_path); delete d.lec_path;
  if (u.role !== 'doctor') { try { const lf = one('SELECT id, leader_id, by_user, note, note_kind FROM lfiles WHERE lecture_id=? ORDER BY id LIMIT 1', l.id); if (lf) { const ld = lf.leader_id ? one('SELECT name FROM leaders WHERE id=?', lf.leader_id) : null, bu = lf.by_user ? one('SELECT name FROM users WHERE id=?', lf.by_user) : null; d.from_file = { id: lf.id, by: ld ? `الليدر ${ld.name}` : bu ? bu.name : null, note: lf.note_kind === 'sender' ? lf.note : null }; } } catch { /* no leaders yet */ } }
  if (u.role !== 'doctor') { try { d.follow = require('./docfollow').view(l.id); } catch { /* */ } }
  if (l.no_notes_by) d.no_notes_by_name = (one('SELECT name FROM users WHERE id=?', l.no_notes_by) || {}).name || null; // v2.46.10 who said «من غير نوتس»
  { const LX = require('./lecx'); d.prep_label = LX.prepLabel(l); d.parts_done = LX.partsDone(l); d.base_price = LX.basePrice(l); d.price_reason = l.price_reason || null; if (u.role !== 'doctor') { d.price_reqs = LX.requests(l.id); d.parts_list = LX.parts(l.id).map(x => ({ n: x.n, at: x.at })); d.quick_alert = !!l.quick_alert; } delete d.video_uid; } if (u.role !== 'doctor') d.can_cancel = ACT_.canCancel(u, l); d.cancel_why = ACT_.cancelWhy(u, l); if (u.role !== 'doctor') d.price_log = all('SELECT pl.*, us.name by_name FROM price_log pl LEFT JOIN users us ON us.id=pl.by WHERE lecture_id=? AND (pl.old IS NULL OR pl.new IS NULL OR pl.old<>pl.new) ORDER BY at', l.id); // v2.46.11 a «change» to the same price is not a change
  if (u.role !== 'doctor') { try { const x = require('./lecinfo').lectureStatus(l); d.cs_status = { text: x.text, student: x.student || null, stage: x.stage }; } catch (e) { console.error('cs status', e.message); } } // v2.46.22 what to tell a student
  if (u.role !== 'doctor' && u.role !== 'cs') { try { d.nx = require('./nxplace').lineOf(l); } catch { /* */ } try { d.auto_up = require('./nerdio').autoState(l); } catch (e) { console.error('auto state', e.message); } } // v2.46.21
  if (u.role === 'cs') for (const k of ['price', 'base_price', 'price_log', 'price_reqs', 'price_reason', 'settlement_id']) delete d[k];
  return d;
});
route('POST', '/api/lectures', async ({ u, body, files = {} }) => { // v2.46.7 the lecture file is required; without it → «📝 طلب من غير ملف» the supervisor approves (the batch's supervisor / the admin: sent right away)
  if (!(files.lec && files.lec.size !== 0) && body.req) { if (!['admin', 'coordinator', 'supervisor'].includes(u.role)) fail(403, 'مش مسموح'); const r = await require('./autocoord').nofileRequest(u, { ...body, batch_id: int(body.batch_id), doctor_id: int(body.doctor_id), subject_id: int(body.subject_id) || null, covers: body.covers }); return r.direct ? placeAfterSend(u, r, body) : { ok: true, pending: true, job_id: r.job_id }; }
  if (!(files.lec) && !u.ac && (D.setting('lec_file_required') ?? (process.env.VMX_LEC_FILE_OPTIONAL === '1' ? '0' : '1')) !== '0') fail(400, 'ملف المحاضرة مطلوب. لو مراجعة أو حل أسئلة أو إعادة تسجيل من غير ملف، اختار «📝 طلب من غير ملف» والمشرف يوافق.');
  const r = await ACT_.createLecture(u, body, files); return placeAfterSend(u, r, body); });
route('POST', '/api/lectures/:id/urge', async ({ u, p }) => { try { return await require('./docfollow').urgeBy(u, int(p.id)); } catch (e) { fail(e.status || 400, e.message); } }); // v2.46.24 «⏰ استعجل الدكتور» (the delay isn't counted on the one who urged)
// v2.46.24 «📚 طلب مراجعة» (the follower / the supervisor / the admin): a revision with any number of files (or none) and a note to the doctor, one lecture at one price.
//  The batch's supervisor / the admin: sent right away; the follower: the supervisor approves on the bot (and picks the place on Nerdio)
route('POST', '/api/review-request', async ({ u, body, files = {} }) => {
  if (!['admin', 'coordinator', 'supervisor'].includes(u.role)) fail(403, 'مش مسموح'); const bid = int(body.batch_id) || fail(400, 'اختار الدفعة'); if (!canBatch(u, bid)) fail(403, 'الدفعة دي مش بتاعتك');
  const did = int(body.doctor_id) || fail(400, 'اختار الدكتور'), name = str(body.name, 200) || fail(400, 'اكتب اسم المراجعة');
  const fl = Object.keys(files).filter(k => /^file\d+$/.test(k)).sort((a, b) => Number(a.slice(4)) - Number(b.slice(4))).map(k => files[k]).filter(f => f && f.buf && f.buf.length).slice(0, 12);
  const fs = require('node:fs'), path = require('node:path'), aid = D.aid(), dir = path.join(D.DATA_DIR, 'attachments', ...(aid === 1 ? [] : [`a${aid}`]), 'rq'); fs.mkdirSync(dir, { recursive: true });
  const saved = fl.map((f, i) => { const fp = path.join(dir, `rq-${Date.now()}-${i + 1}-${String(f.name || 'file').replace(/[^\w.\-]+/g, '_').slice(-60)}`); fs.writeFileSync(fp, f.buf); return { path: fp, name: f.name || 'file', mime: f.mime || 'application/octet-stream' }; });
  let covers = []; try { covers = Array.isArray(body.covers) ? body.covers : JSON.parse(body.covers || '[]'); } catch { /* none */ }
  try { const r = await require('./autocoord').nofileRequest(u, { batch_id: bid, doctor_id: did, subject_id: int(body.subject_id) || null, module_id: int(body.module_id) || null, name, price: body.price, req: 'revision', covers, doc_note: str(body.note, 1500) || null, rq_files: saved, priority: body.priority, nx_section: body.nx_section || null, force: body.force });
    return r.direct ? placeAfterSend(u, r, body) : { ok: true, pending: true, job_id: r.job_id };
  } catch (e) { for (const x of saved) { try { fs.rmSync(x.path, { force: true }); } catch { /* */ } } throw e; } });
// v2.46.21 the place on Nerdio chosen in the send screen is saved with the lecture (a place that can't be saved never stops the sending: it's said)
async function placeAfterSend(u, r, body) { if (!r || !r.id || !body || !body.nx_section) return r;
  try { const x = await require('./nxplace').choose(u, 'L' + r.id, String(body.nx_section)); return { ...r, nx_place: x.place }; } catch (e) { return { ...r, nx_place_err: e.message }; } }
/* v2.16 الملفات المرسلة: every lecture file sent to a doctor, for the supervisor to confirm */
const frLate = l => !!(l.fr_sent_at && L.bizMs('supervisor', l.fr_sent_at, l.fr_at || Date.now(), (one('SELECT supervisor_id FROM batches WHERE id=?', l.batch_id) || {}).supervisor_id) > L.timing('supervisor', (one('SELECT supervisor_id FROM batches WHERE id=?', l.batch_id) || {}).supervisor_id).review * 6e4);
/* v2.16 الفيدباك */
const FB = require('./feedback');
const fbCan = u => !!(u && u.owner_id); // v2.52 «شيل الفيدباك من عند الأدمن وخليها للمالك بس»: the page is the owner's; a bad one becomes a problem for the batch's supervisor
route('GET', '/api/fb', async ({ u, q }) => {
  if (!fbCan(u)) fail(403, 'مش مسموح'); FB.ensure();
  const cat = FB.CAT[q.cat] ? q.cat : null, rows = all(`SELECT f.*, a.name by_name, c.name closed_name, bt.code batch_code, tk.closed_at tk_closed, tk.resolution tk_res FROM feedback f LEFT JOIN users a ON a.id=f.by LEFT JOIN users c ON c.id=f.closed_by LEFT JOIN batches bt ON bt.id=f.batch_id LEFT JOIN tickets tk ON tk.id=f.ticket_id ${cat ? 'WHERE f.category=?' : ''} ORDER BY (f.status='open' AND tk.closed_at IS NULL) DESC, f.id DESC LIMIT 300`, ...(cat ? [cat] : []));
  const counts = Object.fromEntries(Object.keys(FB.CAT).map(k => [k, (one('SELECT COUNT(*) n FROM feedback WHERE category=?', k) || {}).n || 0]));
  return { cats: FB.CAT, counts, open: (one("SELECT COUNT(*) n FROM feedback f LEFT JOIN tickets tk ON tk.id=f.ticket_id WHERE f.status='open' AND tk.closed_at IS NULL") || {}).n || 0, list: rows.map(f => ({ ...f, status: f.status === 'open' && f.tk_closed ? 'closed' : f.status, closed_at: f.closed_at || f.tk_closed, resolution: f.resolution || f.tk_res, student: (() => { try { return f.src_key ? require('./customers').fbStudent(f.src_key, u) : null; } catch { return null; } })(), items: JSON.parse(f.items || '[]').map((i, n) => ({ kind: i.kind, text: i.text || '', name: i.name || null, n })) })), // v2.47.3 who sent it (from his chat) and his chat
    bot: FB.botOf(D.aid()).username || null, can_close: true, batches: all('SELECT id, code FROM batches WHERE active=1 ORDER BY code') };
});
route('PATCH', '/api/fb/:id', async ({ u, p, body }) => {
  if (!fbCan(u)) fail(403, 'مش مسموح'); FB.ensure(); const f = one('SELECT * FROM feedback WHERE id=?', Number(p.id)) || fail(404, 'مش موجود');
  const boss = true;
  // v2.52 a feedback with no batch: the owner picks it → a bad / problem one becomes a problem for that batch's supervisor
  if (body.batch_id) { const bid = int(body.batch_id); one('SELECT 1 FROM batches WHERE id=?', bid) || fail(400, 'الدفعة مش موجودة'); run('UPDATE feedback SET batch_id=? WHERE id=?', bid, f.id); const g = one('SELECT * FROM feedback WHERE id=?', f.id); if (FB.OPEN.includes(g.category) && g.status === 'open' && !g.ticket_id) await FB.toTicket(g); }
  if (body.category) { if (!FB.CAT[body.category]) fail(400, 'التصنيف غلط'); if (!boss && f.by !== u.id) fail(403, 'مش مسموح');
    const open = FB.OPEN.includes(body.category); run('UPDATE feedback SET category=?, status=CASE WHEN ? THEN COALESCE(status, \'open\') ELSE NULL END WHERE id=?', body.category, open ? 1 : 0, f.id);
    if (open && !FB.OPEN.includes(f.category)) await FB.alertOpen(one('SELECT * FROM feedback WHERE id=?', f.id)); }
  if (body.close) { if (!boss) fail(403, 'الأدمن أو مسؤولين الفيدباك بس'); const r = str(body.resolution, 2000) || fail(400, 'اكتب اتعمل إيه'); run("UPDATE feedback SET status='closed', closed_at=?, closed_by=?, resolution=? WHERE id=?", Date.now(), u.id, r, f.id); }
  if (body.reopen) { if (!boss) fail(403, 'مش مسموح'); run("UPDATE feedback SET status='open', closed_at=NULL, closed_by=NULL WHERE id=?", f.id); }
  return { ok: true };
});
route('GET', '/api/fb/:id/file/:n', async ({ u, p, res }) => {
  const f = one('SELECT * FROM feedback WHERE id=?', Number(p.id)) || fail(404, 'مش موجود'), it = JSON.parse(f.items)[Number(p.n)];
  if (!fbCan(u)) { const t = f.ticket_id ? one('SELECT batch_id FROM tickets WHERE id=?', f.ticket_id) : null; if (!t || !['admin', 'supervisor', 'coordinator', 'cs'].includes(u.role) || !canBatch(u, t.batch_id)) fail(403, 'مش مسموح'); } // v2.52 the problem's people see its attachments
  if (!it || !it.file_id) fail(404, 'مفيش ملف'); const x = await FB.fileStream(D.aid(), it.file_id); if (!x) fail(404, 'الملف مش متاح');
  const ext = (/\.(\w+)$/.exec(x.path) || [, 'bin'])[1].toLowerCase(), mime = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', oga: 'audio/ogg', ogg: 'audio/ogg', mp3: 'audio/mpeg', mp4: 'video/mp4', pdf: 'application/pdf' }[ext] || 'application/octet-stream';
  res.writeHead(200, { 'content-type': mime, 'cache-control': 'private, max-age=86400' }); res.end(x.buf);
});
route('GET', '/api/fb-settings', async ({ u }) => { need(u, 'admin'); return { bot: FB.botOf(D.aid()).username || null, handlers: FB.handlers(), remind_hours: Number(setting('fb_remind_hours') || 3) }; });
route('PUT', '/api/fb-settings', async ({ u, body }) => {
  need(u, 'admin');
  if (body.handlers) { const ids = (Array.isArray(body.handlers) ? body.handlers : []).map(Number).filter(id => one('SELECT 1 FROM users WHERE id=? AND active=1', id)); run("INSERT INTO settings(key,value) VALUES('fb_handlers',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(ids)); }
  if (body.remind_hours != null) { const n = Number(body.remind_hours); if (!(n >= 0.5 && n <= 72)) fail(400, 'من نص ساعة لـ 72 ساعة'); run("INSERT INTO settings(key,value) VALUES('fb_remind_hours',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(n)); }
  if (body.token !== undefined) { try { return await FB.setBot(D.aid(), str(body.token, 200)); } catch (e) { fail(e.status || 400, e.message); } }
  return { ok: true };
});
/* v2.30 bulk messages: leaders (admin/supervisor) and team (admin) */
const BC = require('./broadcast');
const bcOk = (u, kind) => (kind === 'leaders' ? ['admin', 'supervisor'].includes(u.role) : kind === 'team' ? u.role === 'admin' : false);
route('GET', '/api/broadcast/:kind', async ({ u, p }) => { if (!bcOk(u, p.kind)) fail(403, 'مش مسموح'); return { segments: BC.segments(p.kind, u), log: BC.log(p.kind) }; });
route('POST', '/api/broadcast/:kind', async ({ u, p, body }) => { if (!bcOk(u, p.kind)) fail(403, 'مش مسموح'); try { const r = await BC.send(p.kind, u, Array.isArray(body.segs) && body.segs.length ? body.segs.slice(0, 60) : String(body.seg || ''), body.text); audit(u.id, 'broadcast_' + p.kind, { seg: Array.isArray(body.segs) && body.segs.length ? body.segs.slice(0, 60).join(',') : body.seg, total: r.total }); return { id: r.id, total: r.total }; } catch (e) { fail(e.status || 400, e.message); } });
/* v2.27 الليدرز والملفات */
const LD = require('./leaders');
const ldSee = u => ['admin', 'supervisor', 'coordinator', 'cs'].includes(u.role);
const ldErr = async fn => { try { return await fn(); } catch (e) { if (e.status) fail(e.status, e.message); throw e; } };
const ldBatchOk = (u, bid) => { const ids = L.batchIds(u); return !ids || ids.includes(Number(bid)); };
route('GET', '/api/lfiles', async ({ u, q }) => { if (!ldSee(u)) fail(403, 'مش مسموح'); return { edit_mode: (() => { try { return require('./autocoord').editMode(); } catch { return 'auto'; } })(), rows: LD.list(u, q), cfg: LD.cfg(), types: LD.TYPES, notes: LD.NOTE_KINDS, can_act: ['admin', 'supervisor', 'coordinator'].includes(u.role) }; });
route('GET', '/api/lfiles/stats', async ({ u, q }) => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); return LD.stats(u, Number(q.days) || 30); });
route('GET', '/api/lfiles/search', async ({ u, q }) => { if (!ldSee(u)) fail(403, 'مش مسموح'); return LD.search(u, q); });
route('POST', '/api/lfiles/ai-search', async ({ u, body }) => { if (!ldSee(u)) fail(403, 'مش مسموح'); return ldErr(() => LD.aiSearch(u, body)); });
const SIM_C = new Map();
route('GET', '/api/lfiles/:id/similar', async ({ u, p }) => { if (!ldSee(u)) fail(403, 'مش مسموح'); LD.ensure(); const f = one('SELECT * FROM lfiles WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); if (!ldBatchOk(u, f.batch_id)) fail(403, 'مش مسموح'); let sim; const sk = `${D.aid()}|${f.id}|${f.title}|${f.batch_id}`, sc = SIM_C.get(sk); if (sc && Date.now() - sc.at < 120e3) sim = sc.sim; else { try { sim = (await require('./autocoord').matchFile(f)).sim; } catch { sim = LD.similar(f, 0.25); } if (SIM_C.size > 500) SIM_C.clear(); SIM_C.set(sk, { at: Date.now(), sim }); } /* v2.46.12 kept 2 min */ const mean = LD.meanOf(f);
  let old_same = null; try { const r = require('./docindex').result('f' + f.id); const o = r && (r.old || []).find(x => x.content >= ((r.th || {}).review || 75)); if (o) old_same = { ref: o.ref, title: o.title, content: o.content, same: o.content >= ((r.th || {}).same || 90), module: o.module || null }; } catch { /* */ } // v2.46.5 the compare with LAST YEAR's file, shown on top
  return { file: LD.row(f), similar: sim.slice(0, 12), mean: mean ? mean.list : null, mean_note: mean ? mean.note : null, old_same, cmp: LD.cmpOf(f, true), boxes: LD.boxesOf(f) /* v2.53 the 3 boxes */, can: LD.canAct(u, f) && ['new', 'sup', 'dup', 'reused'].includes(f.status) }; });
// v2.53 the decisions of the new comparison screen + the pages of the new file that aren't in the old one, as a PDF
route('POST', '/api/lfiles/:id/cmp-act', async ({ u, p, body }) => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); return ldErr(() => require('./cmpact').act(u, int(p.id), body || {})); });
route('GET', '/api/lfiles/:id/extract.pdf', async ({ req, u, p, q, res }) => { if (!ldSee(u)) fail(403, 'مش مسموح'); return ldErr(async () => { const x = await require('./cmpact').extractPdf(u, int(p.id), q.ref); const fp = require('node:path').join(D.DATA_DIR, 'clean', `a${D.aid()}-x${int(p.id)}-${Date.now()}.pdf`); fs.mkdirSync(require('node:path').dirname(fp), { recursive: true }); fs.writeFileSync(fp, x.buf); setTimeout(() => fs.rmSync(fp, { force: true }), 10 * 60e3).unref?.(); return require('./fileview').send(req, res, fp, 'application/pdf', x.name, q.dl !== '1'); }); });
route('POST', '/api/lfiles/:id/ai-compare', async ({ u, p }) => { if (!ldSee(u)) fail(403, 'مش مسموح'); LD.ensure(); const f = one('SELECT * FROM lfiles WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); if (!ldBatchOk(u, f.batch_id)) fail(403, 'مش مسموح'); return ldErr(async () => { if (!LD.canAct(u, f) && u.role !== 'cs') fail(403, 'مش مسموح'); const r = await LD.meanRun(f.id); if (!r) return LD.aiCompare(u, f); return r.list; }); });
route('POST', '/api/lfiles/:id/act', async ({ u, p, body }) => { LD.ensure(); const f = one('SELECT * FROM lfiles WHERE id=?', int(p.id)) || fail(404, 'مش موجود');
  return ldErr(() => LD.row(LD.act(u, f, String(body.act || ''), { dup_of: int(body.dup_of) || null, dup_lecture: int(body.dup_lecture) || null, lecture_id: int(body.lecture_id) || null, note: str(body.note, 1000), note_kind: body.note_kind, title: str(body.title, 200) || null, subject_id: body.subject_id, module_id: body.module_id, type: body.type, batch_id: body.batch_id, doctor_id: body.doctor_id, reason: str(body.reason, 500) }))); });
route('GET', '/api/lfiles/:id/file', async ({ req, u, p, q, res }) => {
  if (!ldSee(u)) fail(403, 'مش مسموح'); LD.ensure(); let f = one('SELECT * FROM lfiles WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); if (!ldBatchOk(u, f.batch_id)) fail(403, 'مش مسموح');
  if (!(f.path && fs.existsSync(f.path))) { const buf = await LD.fileBuf(f); if (!buf) fail(404, 'الملف مش متاح (تليجرام مارجعوش، جرّب كمان شوية)'); f = one('SELECT * FROM lfiles WHERE id=?', f.id); }
  return require('./fileview').send(req, res, f.path, f.mime, f.file_name || 'file', q.dl !== '1'); // v2.41 from disk, with Range (iPad)
});
// v2.53 «🗑 سجل المحذوفات»
route('GET', '/api/trash', async ({ u, q }) => require('./trash').list(u, q));
route('GET', '/api/trash/:id/file', async ({ req, u, p, q, res }) => { const f = require('./trash').file(u, int(p.id), q.n); return require('./fileview').send(req, res, f.path, null, f.name, q.dl !== '1'); });
route('POST', '/api/trash/:id/restore', async ({ u, p }) => require('./trash').restore(u, int(p.id)));
// v2.41 the pages of a file as small pictures (compare side by side on any device)
const pagesOf = async (file, kind, id) => { let fp = file; if (!(fp && require('./fileview').isPdf(fp) && fs.existsSync(fp))) { try { const X = require('./docindex'), ref = (kind === 'file' ? 'f' : 'l') + id; fp = X.pdfOf(ref); if (!fp) { await Promise.race([X.indexNow(ref).catch(() => null), new Promise(r => setTimeout(r, 25e3))]); fp = X.pdfOf(ref); } fp = fp || file; } catch { /* */ } } /* v2.46.9 a PowerPoint / Word file: its PDF copy */ const r = await require('./fileview').pages(fp); return { ...r, urls: r.key ? Array.from({ length: Math.min(r.pages, r.limit || 80) }, (_, i) => `/api/pages/${r.key}/${i + 1}`) : [], kind, id }; };
route('GET', '/api/lfiles/:id/pages', async ({ u, p }) => {
  if (!ldSee(u)) fail(403, 'مش مسموح'); LD.ensure(); let f = one('SELECT * FROM lfiles WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); if (!PAGE_STAFF.includes(u.role) && !ldBatchOk(u, f.batch_id)) fail(403, 'مش مسموح'); // v2.53 the pages of any batch's file (comparing a file shared by two batches)
  if (!(f.path && fs.existsSync(f.path))) { await LD.fileBuf(f); f = one('SELECT * FROM lfiles WHERE id=?', f.id); } return pagesOf(f.path, 'file', f.id); });
route('GET', '/api/lectures/:id/pages', async ({ u, p }) => {
  const l = one('SELECT * FROM lectures WHERE id=?', int(p.id)) || fail(404, 'مش موجودة'); if (u.role === 'doctor' ? l.doctor_id !== u.id : !PAGE_STAFF.includes(u.role) && !canBatch(u, l.batch_id)) fail(403, 'مش مسموح');
  return pagesOf(await lecPath(l), 'lecture', l.id); });
const PAGE_STAFF = ['admin', 'supervisor', 'coordinator']; // v2.53
route('GET', '/api/pages/:key/:n', async ({ req, p, res }) => { const f = require('./fileview').pageFile(p.key, int(p.n)); if (!f) fail(404, 'لسه بتتجهز'); return require('./fileview').send(req, res, f, 'image/jpeg', `page-${int(p.n)}.jpg`); });
// customer service (or anyone on the team) adds a lecture nobody sent yet: it goes to the coordinator and the supervisor
route('POST', '/api/lfiles', async ({ u, body, files }) => {
  if (!ldSee(u)) fail(403, 'مش مسموح'); LD.ensure(); const bid = int(body.batch_id) || fail(400, 'اختار الدفعة'); if (!ldBatchOk(u, bid)) fail(403, 'مش مسموح');
  one('SELECT 1 FROM batches WHERE id=? AND active=1', bid) || fail(404, 'الدفعة مش موجودة'); const title = str(body.title, 200) || fail(400, 'اكتب اسم المحاضرة');
  const type = LD.TYPES[body.type] ? body.type : fail(400, 'اختار نظري ولا عملي ولا مراجعة'), sid = int(body.subject_id) || null, sname = sid ? (one('SELECT name FROM subjects WHERE id=?', sid) || {}).name : str(body.subject_name, 80);
  const fl = files.file || null; if (fl && fl.buf.length > 50e6) fail(400, 'الملف أكبر من 50 ميجا'); const n = Date.now(), lk = /^https?:\/\/\S+$/i.test(str(body.link, 500) || '') ? str(body.link, 500) : null;
  const id = Number(run("INSERT INTO lfiles(id,batch_id,module_id,by_user,title,norm,subject_id,subject_name,type,file_name,mime,size,sha1,status,arrived_at,received_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'new',?,?)", D.nextId('lfiles'),
    bid, int(body.module_id) || null, u.id, title, LD.tokens(title).join(' '), sid, sname || null, type, fl ? fl.name : null, fl ? fl.mime : null, fl ? fl.buf.length : null, fl ? require('node:crypto').createHash('sha1').update(fl.buf).digest('hex') : null, n, n).lastInsertRowid);
  if (fl) run('UPDATE lfiles SET path=? WHERE id=?', LD.storeBuf(id, fl.name, fl.buf), id); if (lk) run('UPDATE lfiles SET link=? WHERE id=?', lk, id);
  { const src = ['student', 'leader'].includes(body.src) ? body.src : null, sl = src === 'leader' && int(body.src_leader) ? (one('SELECT id FROM leaders WHERE id=? AND batch_id=?', int(body.src_leader), bid) || {}).id || null : null; if (src) run('UPDATE lfiles SET src=?, src_leader=? WHERE id=?', src, sl, id); } // v2.40 where it came from
  const f = one('SELECT * FROM lfiles WHERE id=?', id); await LD.notifyNew(f).catch(e => console.error('ld notify', e.message)); audit(u.id, 'lfile_add', { id });
  return { id, similar: LD.similar(f, 0.5).slice(0, 5) };
});
// leaders
route('GET', '/api/leaders', async ({ u, q }) => { if (!ldSee(u)) fail(403, 'مش مسموح'); return LD.leadersView(u, q.batch_id); });
const ldStaff = u => ['admin', 'supervisor', 'coordinator'].includes(u.role);
route('POST', '/api/leaders', async ({ u, body }) => {
  if (!ldStaff(u)) fail(403, 'مش مسموح'); LD.ensure(); const bid = int(body.batch_id) || fail(400, 'اختار الدفعة'); if (!ldBatchOk(u, bid)) fail(403, 'مش مسموح');
  one('SELECT 1 FROM batches WHERE id=?', bid) || fail(404, 'الدفعة مش موجودة'); const name = str(body.name, 80) || fail(400, 'اكتب الاسم'), code = LD.newCode();
  const kind = body.kind === 'student' ? 'student' : 'leader'; // v2.45 a student instead of a leader
  const id = Number(run('INSERT INTO leaders(batch_id,name,phone,module_id,code,active,created_at,created_by,kind) VALUES(?,?,?,?,?,1,?,?,?)', bid, name, str(body.phone, 30) || null, int(body.module_id) || null, code, Date.now(), u.id, kind).lastInsertRowid);
  audit(u.id, kind === 'student' ? 'leader_add_student' : 'leader_add', { id, bid }); return { id, code, bot: LD.botOf(D.aid()).username || null };
});
route('PATCH', '/api/leaders/:id', async ({ u, p, body }) => {
  if (!ldStaff(u)) fail(403, 'مش مسموح'); LD.ensure(); const l = one('SELECT * FROM leaders WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); if (!ldBatchOk(u, l.batch_id)) fail(403, 'مش مسموح');
  if (str(body.name, 80)) run('UPDATE leaders SET name=? WHERE id=?', str(body.name, 80), l.id); if ('phone' in body) run('UPDATE leaders SET phone=? WHERE id=?', str(body.phone, 30) || null, l.id);
  if ((str(body.name, 80) && str(body.name, 80) !== l.name) || ('phone' in body && (str(body.phone, 30) || null) !== (l.phone || null))) audit(u.id, 'leader_edit', { id: l.id, name: str(body.name, 80) && str(body.name, 80) !== l.name ? { from: l.name, to: str(body.name, 80) } : undefined, phone: 'phone' in body ? 'changed' : undefined }); // v2.46.24 (the number itself never goes in the log)
  if ('module_id' in body) run('UPDATE leaders SET module_id=? WHERE id=?', int(body.module_id) || null, l.id); if ('active' in body) run('UPDATE leaders SET active=? WHERE id=?', int(body.active) ? 1 : 0, l.id);
  if (body.new_code) run('UPDATE leaders SET code=?, tg_id=NULL, linked_at=NULL WHERE id=?', LD.newCode(), l.id);
  if (body.unlink_student && l.cust_id) { LD.unlinkStudent(u, l); audit(u.id, 'leader_student_off', { id: l.id, cust: l.cust_id }); } // v2.48.0 not this student any more
  return { ok: true, code: one('SELECT code FROM leaders WHERE id=?', l.id).code };
});
// v2.48.0 👮 a student made a leader: his code + the batch → one of the batch's leaders, or a new one
route('GET', '/api/leaders/student', async ({ u, q }) => { if (!ldStaff(u)) fail(403, 'مش مسموح'); try { return LD.studentInfo(u, { code: str(q.code, 40), cust_id: int(q.cust_id) }); } catch (e) { fail(e.status || 400, e.message); } });
route('POST', '/api/leaders/link-student', async ({ u, body }) => {
  if (!ldStaff(u)) fail(403, 'مش مسموح'); let r;
  try { r = LD.linkStudent(u, { code: str(body.code, 40), cust_id: int(body.cust_id), batch_id: int(body.batch_id), leader_id: body.leader_id === 'new' ? 'new' : int(body.leader_id), name: str(body.name, 80), module_id: int(body.module_id) }); } catch (e) { fail(e.status || 400, e.message); }
  audit(u.id, 'leader_student', { id: r.id, cust: r.cust_id, made: r.made }); return r;
});
route('DELETE', '/api/leaders/:id', async ({ u, p }) => { if (!ldStaff(u)) fail(403, 'مش مسموح'); LD.ensure(); const l = one('SELECT * FROM leaders WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); if (!ldBatchOk(u, l.batch_id)) fail(403, 'مش مسموح');
  if (one('SELECT 1 FROM lfiles WHERE leader_id=? LIMIT 1', l.id)) run('UPDATE leaders SET active=0, tg_id=NULL WHERE id=?', l.id); else run('DELETE FROM leaders WHERE id=?', l.id); return { ok: true }; });
// the batch moved to another module: every leader of it follows
route('PUT', '/api/leaders/module', async ({ u, body }) => { if (!ldStaff(u)) fail(403, 'مش مسموح'); LD.ensure(); const bid = int(body.batch_id) || fail(400, 'اختار الدفعة'); if (!ldBatchOk(u, bid)) fail(403, 'مش مسموح');
  run('UPDATE leaders SET module_id=? WHERE batch_id=?', int(body.module_id) || null, bid); return { ok: true }; });
route('GET', '/api/leader-msgs', async ({ u }) => { if (!['admin', 'supervisor'].includes(u.role)) fail(403, 'مش مسموح'); LD.ensure(); const ids = L.batchIds(u);
  return all("SELECT m.*, COALESCE(l.name, su.name) name, COALESCE(l.batch_id, m.batch_id) batch_id, b.code batch, su.role staff_role FROM leader_msgs m LEFT JOIN leaders l ON l.id=m.leader_id LEFT JOIN users su ON su.id=m.by_user LEFT JOIN batches b ON b.id=COALESCE(l.batch_id, m.batch_id) ORDER BY m.id DESC LIMIT 300").filter(m => !ids || ids.includes(m.batch_id)).map(m => ({ ...m, reply_by_name: m.reply_by ? (one('SELECT name FROM users WHERE id=?', m.reply_by) || {}).name : null })); });
route('POST', '/api/leader-msgs/:id/reply', async ({ u, p, body }) => { if (!['admin', 'supervisor'].includes(u.role)) fail(403, 'مش مسموح'); LD.ensure();
  const m = one('SELECT m.*, COALESCE(l.tg_id, su.tg_id) tg_id, COALESCE(l.batch_id, m.batch_id) batch_id FROM leader_msgs m LEFT JOIN leaders l ON l.id=m.leader_id LEFT JOIN users su ON su.id=m.by_user WHERE m.id=?', int(p.id)) || fail(404, 'مش موجودة'); if (!ldBatchOk(u, m.batch_id)) fail(403, 'مش مسموح');
  const t = str(body.text, 3000) || fail(400, 'اكتب الرد'); if (!m.tg_id) fail(400, 'الليدر مش مربوط بالبوت دلوقتي');
  await D.withAcademy(D.aid(), () => LD.say(m.tg_id, `📩 رد الإدارة:\n${t}`, LD.menuKb())); run('UPDATE leader_msgs SET reply=?, reply_by=?, reply_at=?, read_at=COALESCE(read_at,?) WHERE id=?', t, u.id, Date.now(), Date.now(), m.id); return { ok: true }; });
route('POST', '/api/leader-msgs/:id/read', async ({ u, p }) => { if (!['admin', 'supervisor'].includes(u.role)) fail(403, 'مش مسموح'); LD.ensure(); run('UPDATE leader_msgs SET read_at=COALESCE(read_at,?) WHERE id=?', Date.now(), int(p.id)); return { ok: true }; });
route('GET', '/api/ld-settings', async ({ u }) => { need(u, 'admin'); LD.ensure(); return { bot: LD.botOf(D.aid()).username || null, ...LD.cfg() }; });
route('PUT', '/api/ld-settings', async ({ u, body }) => {
  need(u, 'admin'); const S = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
  if (body.sla_sup != null) { const n = Number(body.sla_sup); if (!(n >= 5 && n <= 1440)) fail(400, 'الوقت من 5 دقايق لـ 24 ساعة'); S('ld_sla_sup', n); }
  if (body.sla_doc != null) { const n = Number(body.sla_doc); if (!(n >= 5 && n <= 2880)) fail(400, 'الوقت من 5 دقايق لـ 48 ساعة'); S('ld_sla_doc', n); }
  if (body.sla_esc != null) { const n = Number(body.sla_esc); if (!(n >= 5 && n <= 1440)) fail(400, 'الوقت من 5 دقايق لـ 24 ساعة'); S('ld_sla_esc', n); }
  if (body.remind != null) { const v = String(body.remind).trim(); if (v && !/^\d{1,2}:\d{2}$/.test(v)) fail(400, 'اكتب الوقت كده 12:30'); S('ld_remind', v || 'off'); }
  if (body.friday != null) S('ld_friday', body.friday ? '1' : '0');
  if (body.token !== undefined) { try { return await LD.setBot(D.aid(), str(body.token, 200)); } catch (e) { fail(e.status || 400, e.message); } }
  return { ok: true };
});
/* v2.18 الموديولات والامتحانات */
const MOD = require('./modules');
route('GET', '/api/batches/:id/modules', async ({ u, p }) => { try { return { list: MOD.list(u, int(p.id)), can_edit: u.role === 'admin' || (u.role === 'supervisor' && (one('SELECT supervisor_id FROM batches WHERE id=?', int(p.id)) || {}).supervisor_id === u.id) }; } catch (e) { fail(e.status || 400, e.message); } });
route('GET', '/api/batches/:id/open-modules', async ({ u, p }) => { if (u.role === 'doctor') fail(403, 'مش مسموح'); return MOD.openFor(int(p.id)); });
route('POST', '/api/batch-modules', async ({ u, body }) => { try { return MOD.save(u, body); } catch (e) { fail(e.status || 400, e.message); } });
route('PATCH', '/api/batch-modules/:id', async ({ u, p, body }) => { try { return MOD.setStatus(u, int(p.id), !!body.done, body.reason, !!body.confirm); } catch (e) { fail(e.status || 400, e.message); } });
// v2.46.11 lectures with no module (the team picks) · every module of the academy (batch, dates, state, Nerdio course, exams, lectures, subscribers)
route('GET', '/api/modules-unplaced', async ({ u }) => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); return MOD.unplaced(u); });
route('POST', '/api/lectures/:id/module', async ({ u, p, body }) => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); try { return MOD.placeLecture(u, int(p.id), int(body.module_id)); } catch (e) { fail(e.status || 400, e.message); } });
route('DELETE', '/api/batch-modules/:id', async ({ u, p }) => { try { return MOD.remove(u, int(p.id)); } catch (e) { fail(e.status || 400, e.message); } });
route('POST', '/api/module-exams', async ({ u, body }) => { try { return MOD.examEdit(u, { module_id: int(body.module_id), date: body.date, title: body.title }); } catch (e) { fail(e.status || 400, e.message); } }); // v2.46.7 the follower too
route('PATCH', '/api/module-exams/:id', async ({ u, p, body }) => { try { return MOD.examEdit(u, { id: int(p.id), date: body.date, title: body.title, reason: body.reason, move_to: int(body.move_to) || null }); } catch (e) { fail(e.status || 400, e.message); } });
route('DELETE', '/api/module-exams/:id', async ({ u, p, q }) => { try { return MOD.examEdit(u, { id: int(p.id), del: true, reason: q.reason }); } catch (e) { fail(e.status || 400, e.message); } });
route('GET', '/api/exams', async ({ u, q }) => { if (u.role === 'doctor') fail(403, 'مش مسموح'); return MOD.exams(u, { all: q.all === '1' }); });
route('POST', '/api/exams/:id/confirm', async ({ u, p, body }) => { try { return MOD.confirm(u, int(p.id), String(body.kind || ''), str(body.note, 500)); } catch (e) { fail(e.status || 400, e.message); } });
route('GET', '/api/files', async ({ u, q }) => {
  need(u, 'admin', 'supervisor', 'coordinator'); // v2.45 the batch followers do the first review too
  const day = /^\d{4}-\d{2}-\d{2}$/.test(q.day || '') ? q.day : L.dayStr(), t0 = L.dayStart(Date.parse(day + 'T12:00:00Z')), t1 = t0 + L.DAY;
  const ids = u.role === 'supervisor' ? all('SELECT id FROM batches WHERE supervisor_id=?', u.id).map(r => r.id) : u.role === 'coordinator' ? [...new Set([...(L.batchIds(u) || []), ...all('SELECT id FROM batches WHERE coordinator_id=?', u.id).map(r => r.id)])] : null;
  const ls = all(`SELECT l.*, b.code batch, un.name uni, c.name coord, d.name doctor, r.name reviewer FROM lectures l JOIN batches b ON b.id=l.batch_id JOIN universities un ON un.id=b.university_id LEFT JOIN users c ON c.id=COALESCE(l.created_by, l.coordinator_id) LEFT JOIN users d ON d.id=l.doctor_id LEFT JOIN users r ON r.id=l.fr_by
    WHERE l.sent_at>=? AND l.sent_at<? AND (l.lec_path IS NOT NULL OR l.lec_file IS NOT NULL) ${ids ? `AND l.batch_id IN (${ids.map(Number).join(',') || 0})` : ''} ORDER BY l.sent_at DESC`, t0, t1);
  return { day, review_minutes: L.timing('supervisor', u.role === 'supervisor' ? u.id : null).review, list: ls.map(l => ({ id: l.id, name: l.name, batch: l.batch, uni: l.uni, coord: l.coord, doctor: l.doctor, sent_at: l.sent_at, file_name: l.lec_name, checked_at: l.fr_at, ok: l.fr_ok, note: l.fr_note, reviewer: l.reviewer, late: frLate(l) })) };
});
route('POST', '/api/files/:id/review', async ({ u, p, body }) => {
  need(u, 'admin', 'supervisor', 'coordinator'); const l = await bot.fileReviewed(u, Number(p.id), !!body.ok, str(body.note, 1000)); if (!l) fail(403, 'الملف ده مش في دفعاتك');
  if (!body.ok && !str(body.note, 1000)) fail(400, 'اكتب الغلط'); return { ok: true };
});
route('GET', '/api/lectures/:id/file', async ({ req, u, p, q, res }) => {
  const l = one('SELECT * FROM lectures WHERE id=?', int(p.id)) || fail(404, 'مش موجودة');
  if (u.role === 'doctor' ? l.doctor_id !== u.id : !canBatch(u, l.batch_id)) fail(403, 'مش مسموح');
  const hdr = (mime, name) => ({ 'content-type': mime || 'application/octet-stream', 'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(name || `lecture-${l.id}`)}`, 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=3600' });
  void hdr; const fp = await lecPath(l); if (!fp) fail(l.lec_file ? 502 : 404, l.lec_file ? 'تليجرام مارجعش الملف، استخدم زرار «ابعتلي الملف على تليجرام»' : 'المحاضرة دي مفيهاش ملف');
  return require('./fileview').send(req, res, fp, l.lec_mime || 'application/pdf', l.lec_name || `lecture-${l.id}.pdf`, q.dl !== '1');
});
// v2.41 the lecture file on disk (fetched once from Telegram and kept), so it opens fast every time after
async function lecPath(l) {
  if (l.lec_path && fs.existsSync(l.lec_path)) return l.lec_path; if (!l.lec_file) return null;
  for (let i = 0; i < 2; i++) { try { const url = await bot.getFileUrl(l.lec_file), r = url && await fetch(url, { signal: AbortSignal.timeout(300e3) }); if (r && r.ok) { const fp = require('./fileview').keep(Buffer.from(await r.arrayBuffer()), '.' + ((l.lec_name || '').split('.').pop() || 'pdf').slice(0, 5));
    run('UPDATE lectures SET lec_path=?, lec_mime=COALESCE(lec_mime,?), lec_name=COALESCE(lec_name,?) WHERE id=?', fp, 'application/pdf', `lecture-${l.id}.pdf`, l.id); return fp; } } catch { /* retry */ } }
  return null;
}
route('POST', '/api/lectures/:id/file/tg', async ({ u, p }) => {
  const l = one('SELECT * FROM lectures WHERE id=?', int(p.id)) || fail(404, 'مش موجودة');
  if (u.role === 'doctor' ? l.doctor_id !== u.id : !canBatch(u, l.batch_id)) fail(403, 'مش مسموح');
  const me = one('SELECT tg_id FROM users WHERE id=?', u.id); if (!me.tg_id) fail(400, 'اربط حسابك بالبوت الأول من صفحة حسابي');
  if (!(await bot.sendLecFile(me.tg_id, l))) fail(404, 'المحاضرة دي مفيهاش ملف'); return { ok: true };
});
route('GET', '/api/my-revisions/coordinators', async ({ u }) => { need(u, 'doctor'); return ACT_.revCoordinators(u); });
route('POST', '/api/my-revisions', async ({ u, body }) => ACT_.doctorRevision(u, body));
/* open threads (v2.12): same list the bot shows under the chat */
route('GET', '/api/threads', async ({ u }) => require('./threads').openFor(u).map(x => ({ key: x.key, kind: x.kind, id: x.id, label: x.label, unread: x.unread })));
route('POST', '/api/threads/:key/seen', async ({ u, p }) => { if (!/^[tc]\d+$/.test(p.key)) fail(400, 'غلط'); require('./threads').markSeen(u.id, p.key); require('./threads').refresh(u).catch(() => null); return { ok: true }; });
/* meetings (v2.8) */
route('GET', '/api/meetings', async ({ u }) => { MEET.ensure(); return { mine: MEET.mine(u), org: MEET.organiser(u), pct: MEET.meetPct(u.id, L.monthWin(L.dayStr().slice(0, 7))) }; });
route('POST', '/api/meetings', async ({ u, body }) => MEET.create(u, body));
route('DELETE', '/api/meetings/:id', async ({ u, p }) => { MEET.stop(u, int(p.id)); return { ok: true }; });
route('POST', '/api/meeting-occ/:id/link', async ({ u, p, body }) => MEET.sendLink(u, int(p.id), body.link));
route('POST', '/api/meeting-occ/:id/cancel', async ({ u, p }) => { await MEET.cancelOcc(u, int(p.id)); return { ok: true }; });
route('POST', '/api/meeting-occ/:id/join', async ({ u, p }) => MEET.join(u, int(p.id)));
route('PATCH', '/api/lectures/:id', async ({ u, body, p }) => {
  const l = one('SELECT * FROM lectures WHERE id=?', int(p.id)) || fail(404, 'مش موجودة');
  if (!canBatch(u, l.batch_id) || !['admin', 'coordinator', 'supervisor'].includes(u.role)) fail(403, 'مش مسموح'); // supervisor = everything the coordinator can do, on his batches
  if ((body.action === 'excuse' || body.action === 'unexcuse') && !['admin', 'supervisor'].includes(u.role)) fail(403, 'استثناء التأخير للمشرف والأدمن بس');
  const t = Date.now();
  switch (body.action) {
    case 'approve':
      if (body.video && l.video_at && !l.video_ok_at) run('UPDATE lectures SET video_ok_at=?, ok_by=? WHERE id=?', t, u.id, l.id);
      if (body.q && l.q_at && !l.q_ok_at) run('UPDATE lectures SET q_ok_at=?, ok_by=? WHERE id=?', t, u.id, l.id);
      try { await require('./autocoord').tryUpload(one('SELECT * FROM lectures WHERE id=?', l.id)); } catch (e) { console.error('ac upload', e.message); } // v2.32 auto batches: straight to the private channel
      break;
    case 'rate': {
      if (body.qa && typeof body.qa === 'object') {
        const qa = {}; for (const [k] of L.QA) { const v = body.qa[k]; if (v != null && v !== '') { const n = Number(v); if (!(n >= 0 && n <= 10)) fail(400, 'التقييم من 0 لـ 10'); qa[k] = Math.round(n); } }
        const sc = L.qaScores(qa); run('UPDATE lectures SET qa=?, qa_by=?, qa_at=?, r_video=?, r_q=?, r_instr=?, r_comm=? WHERE id=?', JSON.stringify(qa), u.id, t, sc.r_video, sc.r_q, sc.r_instr, sc.r_comm, l.id); break;
      }
      const c = (v, m) => Math.max(0, Math.min(m, Number(v) || 0));
      run('UPDATE lectures SET r_video=?, r_q=?, r_instr=?, r_comm=? WHERE id=?', c(body.r_video, 40), c(body.r_q, 10), c(body.r_instr, 10), c(body.r_comm, 5), l.id); break; }
    case 'uploaded': if (!(l.video_ok_at && l.q_ok_at)) fail(400, 'لازم الفيديو والأسئلة يتعتمدوا الأول'); if (body.dash === undefined && body.chan === undefined) body.dash = body.chan = 1; if (!body.dash && !body.chan) fail(400, 'علّم اترفع فين'); run('UPDATE lectures SET uploaded_at=?, uploaded_by=?, up_dash=?, up_chan=? WHERE id=?', t, u.id, body.dash ? 1 : 0, body.chan ? 1 : 0, l.id); break;
    case 'price': { // v2.42 a price different from the doctor's price needs a reason (the doctor sees it too)
      const np = real(body.price); if (np == null || np < 0) fail(400, 'السعر غلط');
      try { await require('./lecx').setPrice(u, l, np, body.reason); } catch (e) { fail(e.status || 400, e.message); } break; }
    case 'parts': { try { require('./lecx').setParts(u, l.id, int(body.parts)); } catch (e) { fail(e.status || 400, e.message); } break; }
    case 'forward': {
      const me = one('SELECT tg_id FROM users WHERE id=?', u.id);
      if (!me.tg_id) fail(400, 'اربط حسابك بالبوت الأول من صفحة حسابي');
      { const pts = l.parts > 1 ? all('SELECT n, file_id FROM lecture_parts WHERE lecture_id=? ORDER BY n', l.id) : []; if (pts.length) { for (const x of pts) await bot.forwardFile(me.tg_id, x.file_id, 'video', `#${l.id} ${l.name} · فيديو جزء ${x.n} من ${l.parts}`); } else if (l.video_file) await bot.forwardFile(me.tg_id, l.video_file, 'video', `#${l.id} ${l.name} · فيديو`); }
      if (l.q_file) await bot.forwardFile(me.tg_id, l.q_file, 'doc', `#${l.id} ${l.name} · ${L.fileLbl()}`);
      if (l.lec_file || l.lec_path) await bot.sendLecFile(me.tg_id, l);
      break; }
    case 'priority': run('UPDATE lectures SET priority=? WHERE id=?', Math.max(0, Math.min(3, int(body.priority) ?? 1)), l.id); break;
    case 'excuse': run('UPDATE lectures SET excused=1, excuse_note=? WHERE id=?', str(body.note, 300), l.id); break;
    case 'unexcuse': run('UPDATE lectures SET excused=0, excuse_note=NULL WHERE id=?', l.id); break;
    case 'exempt_q': if (l.q_at && !l.no_q) fail(400, `${L.fileLbl()} اتسلم خلاص`); run('UPDATE lectures SET no_q=1, q_at=sent_at, q_ok_at=?, q_file=NULL, no_notes_by=?, no_notes_at=?, no_notes_why=? WHERE id=?', t, u.id, t, String(body.reason || '').trim().slice(0, 300) || null, l.id); break; // v2.46.10 who exempted it, when, why
    case 'unexempt_q': if (!l.no_q) fail(400, 'المحاضرة مش معفية'); if (l.settlement_id) fail(400, 'المحاضرة اتحاسبت'); run('UPDATE lectures SET no_q=0, q_at=NULL, q_ok_at=NULL, no_notes_by=NULL, no_notes_at=NULL, no_notes_why=NULL WHERE id=?', l.id); break;
    case 'cancel': return ACT_.cancelLecture(u, l, { force: !!body.force, reason: body.reason || null });
    case 'edit': { // v2.46.15 anything of the lecture, as long as the doctor hasn't delivered it yet
      if (l.video_at) fail(400, 'الدكتور سلّم الفيديو خلاص، التعديل بعد كده من المحاضرة نفسها (السعر / الموديول)'); if (l.settlement_id) fail(400, 'المحاضرة دخلت في حساب اتقفل');
      const ch = [], nm = str(body.name, 200); if (nm && nm !== l.name) { run('UPDATE lectures SET name=? WHERE id=?', nm, l.id); ch.push(`الاسم: «${nm}»`); }
      if (body.type && L.TYPES[body.type] && body.type !== l.type) { run('UPDATE lectures SET type=? WHERE id=?', body.type, l.id); ch.push(`النوع: ${L.TYPES[body.type]}`); }
      if ('subject_id' in body) { const sid = int(body.subject_id) || null; if (sid !== (l.subject_id || null)) { if (sid && !one('SELECT 1 FROM subjects WHERE id=?', sid)) fail(400, 'المادة مش موجودة'); run('UPDATE lectures SET subject_id=? WHERE id=?', sid, l.id); try { if (!l.uploaded_at && l.nx_section) run('UPDATE lectures SET nx_section=NULL, nx_place=NULL WHERE id=?', l.id); /* v2.53 the place on Nerdio follows the new subject */ } catch { /* no column */ } ch.push(`المادة: ${sid ? one('SELECT name FROM subjects WHERE id=?', sid).name : 'من غير مادة'}`); } }
      if (body.module_id && int(body.module_id) !== l.module_id) { MOD.placeLecture(u, l.id, int(body.module_id)); ch.push('الموديول اتغير'); }
      if (body.priority != null && body.priority !== '' && int(body.priority) !== l.priority) run('UPDATE lectures SET priority=? WHERE id=?', Math.max(0, Math.min(3, int(body.priority))), l.id);
      let newDoc = null; if (body.doctor_id && int(body.doctor_id) !== l.doctor_id) { if (!['admin', 'supervisor'].includes(u.role)) fail(403, 'تغيير الدكتور للمشرف والأدمن بس'); if (l.q_at && !l.no_q) fail(400, 'الدكتور سلّم ملف فيها، مينفعش تتنقل لدكتور تاني');
        newDoc = one("SELECT id, name, tg_id FROM users WHERE id=? AND role='doctor' AND active=1", int(body.doctor_id)) || fail(400, 'الدكتور مش موجود'); run('UPDATE lectures SET doctor_id=? WHERE id=?', newDoc.id, l.id); ch.push(`الدكتور: ${newDoc.name}`); }
      if (!ch.length && body.priority == null) fail(400, 'مفيش حاجة اتغيرت');
      audit(u.id, 'lecture_edit', { lecture: l.id, changes: ch });
      const old = one('SELECT tg_id FROM users WHERE id=?', l.doctor_id) || {}, nl = one('SELECT * FROM lectures WHERE id=?', l.id);
      if (newDoc) { if (old.tg_id) bot.send(old.tg_id, `↩️ المحاضرة #${l.id} «${l.name}» اتنقلت لدكتور تاني. مش مطلوبة منك.`).catch(() => null);
        if (newDoc.tg_id) { bot.send(newDoc.tg_id, `📥 محاضرة جديدة #${l.id} «${nl.name}» (${L.TYPES[nl.type] || ''}). الملف جاي في الرسالة اللي بعدها.`).then(() => bot.sendLecFile(newDoc.tg_id, nl)).catch(() => null); } }
      else if (ch.length && old.tg_id) bot.send(old.tg_id, `✏️ المحاضرة #${l.id} اتعدلت: ${ch.join(' · ')}`).catch(() => null);
      break; }
    default: fail(400, 'إجراء غير معروف');
  }
  return { ok: true };
});

/* tickets */
route('GET', '/api/tickets', async ({ u, q }) => {
  if (u.role === 'doctor') fail(403, 'مش مسموح');
  const ids = L.batchIds(u);
  let ts = all(`SELECT t.*, b.code batch_code, d.name doctor, l.name lecture, c.name created_by_name FROM tickets t JOIN batches b ON b.id=t.batch_id LEFT JOIN users d ON d.id=t.doctor_id LEFT JOIN lectures l ON l.id=t.lecture_id LEFT JOIN users c ON c.id=t.created_by
    WHERE ${ids ? `t.batch_id IN (${L.inList(ids)})` : '1=1'} ${u.role === 'coordinator' ? 'AND t.to_sup=0' : ''} ${q.open === '1' ? 'AND t.closed_at IS NULL' : ''} ORDER BY t.closed_at IS NOT NULL, t.created_at DESC LIMIT 400`);
  const lim = Number(setting('coord_reply_minutes')) * 60e3, cl = Number(setting('cs_reply_minutes')) * 60e3, n = Date.now();
  const g = L.supGrace(), nm = Object.fromEntries(all('SELECT id, name, role FROM users').map(x => [x.id, x]));
  ts.sort((a, b) => (!!a.closed_at - !!b.closed_at) || (a.closed_at ? b.created_at - a.created_at : (b.priority - a.priority) || ((a.due_at || 9e15) - (b.due_at || 9e15)) || b.created_at - a.created_at));
  return ts.map(({ att_path, reply_path, ...t }) => ({ ...t, has_att: !!(att_path || t.att_file_id), has_reply_file: !!(reply_path || t.reply_file_id), parts_count: (one('SELECT COUNT(*) n FROM ticket_parts WHERE ticket_id=?', t.id) || {}).n || 0, holder: L.ticketHolder(t), due_late: !!(t.due_at && !t.closed_at && n > t.due_at),
    by: { sent: nm[t.sent_by], returned: nm[t.returned_by], closed: nm[t.closed_by] }, both_late: L.returnLate(t, true), stage: t.closed_at ? 'closed' : t.kind === 'problem' ? 'problem' : t.returned_at ? 'deliver' : !t.sent_doctor_at ? 'new' : !t.reply_at ? 'doctor' : !t.returned_at ? 'return' : 'deliver',
    coord_late: t.paused_at ? false : !t.closed_at || t.reply_at ? L.qLate(t) : false, cs_late: !t.paused_at && !!(t.returned_at && (t.delivered_at || t.closed_at || n) - t.returned_at > cl) }));
});
// v2.35 remind doctors about unanswered questions — all late doctors at once, or one question
route('POST', '/api/tickets/remind-doctors', async ({ u }) => { need(u, 'admin', 'cs', 'coordinator', 'supervisor'); const n = await jobs.doctorQDigest({ force: true, batches: L.batchIds(u) || undefined, by: u.name }); return { sent: n }; });
route('POST', '/api/tickets/:id/nudge', async ({ u, p }) => {
  need(u, 'admin', 'cs', 'coordinator', 'supervisor'); const t = one('SELECT * FROM tickets WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); if (!canBatch(u, t.batch_id)) fail(403, 'مش مسموح');
  if (t.closed_at || t.reply_at || !t.sent_doctor_at || !t.doctor_id) fail(400, 'السؤال ده مش مستني رد الدكتور');
  const k = `nudge:${t.id}`, prev = Number((one('SELECT value FROM settings WHERE key=?', k) || {}).value || 0); if (Date.now() - prev < 10 * 60e3) fail(429, 'اتفكّر من أقل من 10 دقايق، استنى شوية');
  const d = one('SELECT tg_id, name FROM users WHERE id=?', t.doctor_id); if (!d || !d.tg_id) fail(400, 'الدكتور مش رابط البوت');
  run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(Date.now()));
  await bot.send(d.tg_id, `🔔 ${u.name} بيفكّرك بـ${t.kind === 'problem' ? 'المشكلة' : 'السؤال'} #${t.id}${t.priority >= 2 ? ' 🔴' : ''} — مستني ردك من ${L.fmtDur(Date.now() - t.sent_doctor_at)}.${t.body ? `\n\n${String(t.body).slice(0, 300)}` : ''}\n\nرد من رسالة السؤال أو من /menu ← الأسئلة 🙏`); return { ok: true, doctor: d.name };
});
route('POST', '/api/tickets', async ({ u, body, files }) => {
  need(u, 'admin', 'cs', 'coordinator', 'supervisor');
  const bid = req1(int(body.batch_id), 'الدفعة'); if (!canBatch(u, bid)) fail(403, 'مش مسموح');
  const kind = body.kind === 'problem' ? 'problem' : 'question';
  const lid = int(body.lecture_id); const lec = lid ? one('SELECT * FROM lectures WHERE id=? AND batch_id=?', lid, bid) : null;
  // general question: straight to a doctor, no lecture
  // straight to the doctor (default) — a general question picks the doctor, a lecture question goes to its doctor unless sent to the coordinator
  const gdoc = kind !== 'question' ? null : !lec && int(body.doctor_id) ? one("SELECT id, name FROM users WHERE id=? AND role='doctor' AND active=1", int(body.doctor_id)) || fail(400, 'الدكتور مش موجود')
    : lec && body.to !== 'coord' ? one('SELECT id, name FROM users WHERE id=?', lec.doctor_id) : null;
  const att = files.att; const text = str(body.body) || (att ? (/^audio|ogg|opus/.test(att.mime || '') ? '[سؤال صوتي]' : '[سؤال مرفق]') : null);
  const n0 = Date.now();
  const toSup = kind === 'problem' && body.to === 'sup' ? 1 : 0;
  const r = run('INSERT INTO tickets(id,kind,batch_id,lecture_id,doctor_id,body,student,created_by,created_at,priority,due_at,direct,sent_doctor_at,sent_by,to_sup) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', D.nextId('tickets'), kind, bid, lec ? lec.id : null, lec ? lec.doctor_id : gdoc ? gdoc.id : null,
    req1(text, 'النص أو الريكورد'), str(body.student, 200), u.id, n0, PRI(body.priority), dueFrom(body), gdoc ? 1 : 0, gdoc ? n0 : null, gdoc ? u.id : null, toSup);
  const id = Number(r.lastInsertRowid);
  if (att) { const f = path.join(attDir(), `${id}-${att.name.replace(/[^\w.\-]+/g, '_').slice(-60)}`); fs.writeFileSync(f, att.buf); run('UPDATE tickets SET att_path=?, att_name=?, att_mime=? WHERE id=?', f, att.name, att.mime || 'application/octet-stream', id); }
  let delivered = null;
  if (gdoc) { delivered = await bot.sendTicket(one('SELECT * FROM tickets WHERE id=?', id)); setImmediate(() => bot.notifyCoordDirect(one('SELECT * FROM tickets WHERE id=?', id)).catch(e => console.error(e))); }
  else setImmediate(() => bot.notifyCoordNew(one('SELECT * FROM tickets WHERE id=?', id)).catch(e => console.error(e)));
  return { id, direct: !!gdoc, delivered_to_bot: delivered };
});
route('PATCH', '/api/tickets/:id', async ({ u, body, p }) => {
  const t = one('SELECT * FROM tickets WHERE id=?', int(p.id)) || fail(404, 'مش موجودة');
  if (!canBatch(u, t.batch_id) || (t.to_sup && u.role === 'coordinator')) fail(403, 'مش مسموح');
  const n = Date.now(), coordOk = ['admin', 'coordinator', 'supervisor'].includes(u.role), csOk = ['admin', 'cs'].includes(u.role);
  switch (body.action) {
    case 'send_doctor': {
      if (!coordOk) fail(403, 'مش مسموح');
      const did = int(body.doctor_id) || t.doctor_id; if (!did) fail(400, 'اختار الدكتور');
      run('UPDATE tickets SET doctor_id=?, lecture_id=COALESCE(?,lecture_id), sent_doctor_at=?, sent_by=? WHERE id=?', did, int(body.lecture_id), n, u.id, t.id);
      const ok = await bot.sendTicket(one('SELECT * FROM tickets WHERE id=?', t.id));
      return { ok: true, delivered_to_bot: ok }; }
    case 'self_reply': { // the coordinator answers himself → straight to customer service
      if (!coordOk) fail(403, 'مش مسموح'); if (t.reply_at) fail(400, 'السؤال ده اترد عليه');
      if (body.sub === true || body.sub === '1' || body.sub === 1) { await bot.subReply(t, u, { body: req1(str(body.reply, 4000), 'الرد') }); return { ok: true, sub: true }; } // v2.46.24 «➕ رد فرعي»
      run('UPDATE tickets SET reply=?, reply_at=?, replied_by=?, returned_at=?, returned_by=? WHERE id=?', req1(str(body.reply, 4000), 'الرد'), n, u.id, n, u.id, t.id);
      setImmediate(() => bot.notifyCsReturn(one('SELECT * FROM tickets WHERE id=?', t.id)).catch(e => console.error(e))); break;
    }
    case 'set_reply': if (!coordOk) fail(403, 'مش مسموح'); run('UPDATE tickets SET reply=?, reply_at=COALESCE(reply_at,?) WHERE id=?', req1(str(body.reply), 'الرد'), n, t.id); if (t.kind === 'question' && !t.returned_at) await bot.afterDoctorReply(one('SELECT * FROM tickets WHERE id=?', t.id)); break;
    case 'return': if (!coordOk || !t.reply_at) fail(400, 'لسه الدكتور مارد'); run('UPDATE tickets SET returned_at=?, returned_by=? WHERE id=? AND returned_at IS NULL', n, u.id, t.id); if (!t.returned_at) await bot.notifyCsReturn(one('SELECT * FROM tickets WHERE id=?', t.id)); break;
    case 'deliver': if (!csOk || !t.returned_at) fail(400, 'الرد لسه مارجعش'); run('UPDATE tickets SET delivered_at=?, delivered_by=?, closed_at=? WHERE id=?', n, u.id, n, t.id); break;
    case 'delete': { // v2.50 customer service deletes a question the student doesn't need any more («خلاص فهمت»): gone from the doctor / follower / supervisor, nothing counted late
      if (!['admin', 'supervisor', 'cs'].includes(u.role)) fail(403, 'مش مسموح'); if (u.role === 'cs' && t.reply_at) fail(400, 'اترد عليه خلاص، فمش بيتمسح. تقدر تقفله');
      audit(u.id, 'ticket_delete', { id: t.id, by_role: u.role }); if (!t.reply_at && !t.closed_at) await bot.ticketCancelled(t).catch(e => console.error('ticket cancelled', e.message));
      for (const f of [t.att_path, t.reply_path]) if (f) fs.rmSync(f, { force: true }); run('DELETE FROM ticket_parts WHERE ticket_id=?', t.id); try { run('DELETE FROM reply_pending WHERE ticket_id=?', t.id); } catch { /* no pending replies */ }
      run('DELETE FROM tickets WHERE id=?', t.id); try { await require('./threads').touchTicket({ ...t, closed_at: Date.now() }); } catch { /* */ } break; }
    case 'priority': if (!(coordOk || csOk)) fail(403, 'مش مسموح'); run('UPDATE tickets SET priority=? WHERE id=?', PRI(body.priority), t.id); break;
    case 'due': if (!(coordOk || csOk)) fail(403, 'مش مسموح'); run('UPDATE tickets SET due_at=? WHERE id=?', dueFrom(body), t.id); break;
    case 'forward': {
      const me = one('SELECT tg_id FROM users WHERE id=?', u.id); if (!me.tg_id) fail(400, 'اربط حسابك بالبوت الأول من صفحة حسابي');
      if (t.reply_file_id) await bot.call({ voice: 'sendVoice', audio: 'sendAudio', photo: 'sendPhoto', video: 'sendVideo', video_note: 'sendVideoNote' }[t.reply_kind] || 'sendDocument', { chat_id: me.tg_id, [t.reply_kind === 'voice' ? 'voice' : t.reply_kind === 'audio' ? 'audio' : t.reply_kind === 'photo' ? 'photo' : t.reply_kind === 'video' ? 'video' : t.reply_kind === 'video_note' ? 'video_note' : 'document']: t.reply_file_id, ...(t.reply_kind === 'video_note' ? {} : { caption: `رد الدكتور على السؤال #${t.id}` }) });
      else fail(400, 'الرد مفيهوش ملف');
      break; }
    case 'reopen': { // v2.22 open a closed question/problem again: as it was, or back to whoever answered with a note
      if (!(coordOk || csOk)) fail(403, 'مش مسموح'); if (!t.closed_at) fail(400, 'مفتوحة أصلًا');
      if (body.mode === 'back') { const note = req1(str(body.note, 4000), 'اكتب الطالب محتاج إيه'); const r = await bot.reopenTicket(t, u, { body: note }); if (r && r.ok === false) fail(400, r.msg); }
      else { const r = await bot.reopenOpen(t, u); if (!r.ok) fail(400, r.msg); }
      break; }
    case 'pause': case 'resume': { // v2.41 customer service only: waiting for the student isn't counted on anyone
      if (!['cs', 'admin'].includes(u.role)) fail(403, 'الإيقاف المؤقت لخدمة العملاء بس'); if (t.closed_at) fail(400, 'اتقفلت');
      const r = body.action === 'pause' ? bot.pauseTicket(t, u) : bot.resumeTicket(t, u); if (!r.ok) fail(400, r.msg); setImmediate(() => require('./threads').touchTicket(t.id).catch(() => null)); break; }
    case 'close': if (!(coordOk || csOk)) fail(403, 'مش مسموح'); if (t.closed_at) fail(400, 'اتقفلت قبل كده'); run(`UPDATE tickets SET resolution=?, closed_at=?, closed_by=?${t.returned_at && !t.delivered_at && csOk ? ', delivered_at=?, delivered_by=?' : ''} WHERE id=?`, str(body.resolution) || `اتقفلت (${u.name})`, n, u.id, ...(t.returned_at && !t.delivered_at && csOk ? [n, u.id] : []), t.id); setImmediate(() => { try { require('./threads').touchTicket(t.id); } catch {} }); break;
    default: fail(400, 'إجراء غير معروف');
  }
  return { ok: true };
});

/* ----- chats ----- */
const pairWhere = '((from_id=? AND to_id=?) OR (from_id=? AND to_id=?))';
function canSeePair(u, a, b) { // v2.52 «المحادثات تظهر للمالك بس اللي بين الأعضاء وبعض»: everyone his own chats; the team's chats with each other → the owner only
  if (u.id === a || u.id === b) return true;
  return !!u.owner_id;
}
route('GET', '/api/chats', async ({ u, q }) => {
  const contacts = ACT_.chatContacts(u);
  const last = all('SELECT * FROM messages WHERE from_id=? OR to_id=? ORDER BY id DESC LIMIT 500', u.id, u.id), byPeer = {};
  for (const m of last) { const peer = m.from_id === u.id ? m.to_id : m.from_id; const x = (byPeer[peer] ||= { last: m, unread: 0 }); if (m.to_id === u.id && !m.read_at) x.unread++; }
  const list = contacts.map(c => ({ ...c, last: byPeer[c.id] ? { body: byPeer[c.id].last.body || '[ملف]', at: byPeer[c.id].last.created_at, mine: byPeer[c.id].last.from_id === u.id } : null, unread: byPeer[c.id] ? byPeer[c.id].unread : 0 }))
    .sort((a, b) => (b.last ? b.last.at : 0) - (a.last ? a.last.at : 0));
  let others = [];
  if (u.owner_id && q.all) { // v2.52 the owner only
    const nm = Object.fromEntries(all('SELECT id, name, role FROM users').map(x => [x.id, x]));
    const pairs = all('SELECT MIN(from_id,to_id) a, MAX(from_id,to_id) b, MAX(created_at) at, COUNT(*) n FROM messages WHERE from_id!=? AND to_id!=? GROUP BY a, b ORDER BY at DESC LIMIT 200', u.id, u.id);
    others = pairs.filter(x => canSeePair(u, x.a, x.b)).map(x => ({ ...x, a_name: (nm[x.a] || {}).name, b_name: (nm[x.b] || {}).name, a_role: (nm[x.a] || {}).role, b_role: (nm[x.b] || {}).role }));
  }
  return { contacts: list, others };
});
route('GET', '/api/chats/:a/:b', async ({ u, p }) => {
  const a = int(p.a), b = int(p.b); if (!canSeePair(u, a, b)) fail(403, 'مش مسموح');
  if (u.id === a || u.id === b) run('UPDATE messages SET read_at=? WHERE to_id=? AND from_id=? AND read_at IS NULL', Date.now(), u.id, u.id === a ? b : a);
  return all(`SELECT id, from_id, to_id, body, file_kind, mime, name, created_at, read_at, (file_id IS NOT NULL OR path IS NOT NULL) has_file FROM messages WHERE ${pairWhere} ORDER BY id LIMIT 1000`, a, b, b, a);
});
route('POST', '/api/chats/:id', async ({ u, p, body, files }) => {
  const to = one('SELECT * FROM users WHERE id=? AND active=1', int(p.id)) || fail(404, 'مش موجود'); let file = null;
  if (files.file) { const fp = path.join(attDir(), `m${Date.now()}-${files.file.name.replace(/[^\w.\-]+/g, '_').slice(-60)}`); fs.writeFileSync(fp, files.file.buf); file = { path: fp, mime: files.file.mime, name: files.file.name }; }
  return ACT_.sendChat(u, to, { body: body.body, file });
});
route('GET', '/api/messages/:id/file', async ({ u, p, res }) => {
  const m = one('SELECT * FROM messages WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); if (!canSeePair(u, m.from_id, m.to_id)) fail(403, 'مش مسموح');
  if (m.path && fs.existsSync(m.path)) { res.writeHead(200, { 'content-type': m.mime || 'application/octet-stream', 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=3600' }); return res.end(fs.readFileSync(m.path)); }
  if (!m.file_id) fail(404, 'مفيش ملف');
  const url = await bot.getFileUrl(m.file_id); if (!url) fail(404, 'الملف مش متاح');
  const r = await fetch(url); res.writeHead(200, { 'content-type': { voice: 'audio/ogg', audio: 'audio/mpeg', photo: 'image/jpeg', video: 'video/mp4' }[m.file_kind] || r.headers.get('content-type') || 'application/octet-stream', 'x-content-type-options': 'nosniff' }); res.end(Buffer.from(await r.arrayBuffer()));
});
const partsOf = id => all('SELECT id, body, file_kind, mime, name, created_at, COALESCE(sub,0) sub, (file_id IS NOT NULL OR path IS NOT NULL) has_file FROM ticket_parts WHERE ticket_id=? ORDER BY id', id);
route('GET', '/api/tickets/:id/parts', async ({ u, p }) => { const t = one('SELECT * FROM tickets WHERE id=?', int(p.id)) || fail(404, 'مش موجودة'); if (!canTicket(u, t)) fail(403, 'مش مسموح'); return partsOf(t.id); });
route('POST', '/api/tickets/:id/parts', async ({ u, p, body, files }) => {
  const t = one('SELECT * FROM tickets WHERE id=?', int(p.id)) || fail(404, 'مش موجودة'); if (!canBatch(u, t.batch_id) || u.role === 'doctor') fail(403, 'مش مسموح');
  const f = files.file; let fp = null; if (f) { fp = path.join(attDir(), `p${t.id}-${Date.now()}-${f.name.replace(/[^\w.\-]+/g, '_').slice(-50)}`); fs.writeFileSync(fp, f.buf); }
  if (!str(body.body) && !f) fail(400, 'اكتب الإضافة أو ارفع ملف');
  const r = await bot.addPart(t, u, { body: str(body.body, 4000), path: fp, mime: f ? f.mime : null, name: f ? f.name : null }); if (!r.ok) fail(400, r.msg); return r;
});
route('GET', '/api/ticket-parts/:id/file', async ({ u, p, res }) => {
  const x = one('SELECT * FROM ticket_parts WHERE id=?', int(p.id)) || fail(404, 'مش موجود'), t = one('SELECT * FROM tickets WHERE id=?', x.ticket_id); if (!t || !canTicket(u, t)) fail(403, 'مش مسموح');
  if (x.path && fs.existsSync(x.path)) { res.writeHead(200, { 'content-type': x.mime || 'application/octet-stream', 'x-content-type-options': 'nosniff' }); return res.end(fs.readFileSync(x.path)); }
  if (!x.file_id) fail(404, 'مفيش ملف'); const url = await bot.getFileUrl(x.file_id); if (!url) fail(404, 'الملف مش متاح');
  const r = await fetch(url); res.writeHead(200, { 'content-type': { voice: 'audio/ogg', audio: 'audio/mpeg', photo: 'image/jpeg', video: 'video/mp4' }[x.file_kind] || r.headers.get('content-type') || 'application/octet-stream', 'x-content-type-options': 'nosniff' }); res.end(Buffer.from(await r.arrayBuffer()));
});
route('GET', '/api/my-questions', async ({ u }) => {
  need(u, 'doctor');
  return all("SELECT t.id, t.kind, t.body, t.priority, t.due_at, t.sent_doctor_at, t.reply, t.reply_at, t.reply_kind, t.att_kind, t.att_mime, t.closed_at, (t.att_path IS NOT NULL OR t.att_file_id IS NOT NULL) has_att, (t.reply_path IS NOT NULL OR t.reply_file_id IS NOT NULL) has_reply_file, l.name lecture FROM tickets t LEFT JOIN lectures l ON l.id=t.lecture_id WHERE t.doctor_id=? AND t.sent_doctor_at IS NOT NULL ORDER BY t.reply_at IS NOT NULL, t.priority DESC, t.sent_doctor_at DESC LIMIT 200", u.id)
    .map(t => ({ ...t, urgent: t.priority >= 2, priority: undefined, parts: partsOf(t.id) }));
});
route('POST', '/api/my-questions/:id/reply', async ({ u, p, body, files }) => {
  need(u, 'doctor'); const t = one('SELECT * FROM tickets WHERE id=? AND doctor_id=? AND sent_doctor_at IS NOT NULL', int(p.id), u.id) || fail(404, 'مش موجود');
  if (t.reply_at) fail(400, 'انت رديت على السؤال ده خلاص');
  const f = files.file || files.reply, text = str(body.reply, 4000) || (f ? (/^audio|ogg|opus|webm/.test(f.mime || '') ? '[رد صوتي]' : '[رد مرفق]') : null);
  req1(text, 'الرد أو الريكورد'); let fp = null;
  if (f) { fp = path.join(attDir(), `r${t.id}-${f.name.replace(/[^\w.\-]+/g, '_').slice(-60)}`); fs.writeFileSync(fp, f.buf); }
  if (body.sub === '1' || body.sub === true || body.sub === 1) { await bot.subReply(t, u, { body: text, path: fp, mime: f ? f.mime || 'application/octet-stream' : null, name: f ? f.name : null }); return { ok: true, sub: true }; } // v2.46.24 «➕ رد فرعي»: the question stays open
  run('UPDATE tickets SET reply=?, reply_at=?, reply_path=?, reply_mime=?, reply_name=? WHERE id=?', text, Date.now(), fp, f ? f.mime || 'application/octet-stream' : null, f ? f.name : null, t.id);
  await bot.afterDoctorReply(one('SELECT * FROM tickets WHERE id=?', t.id)); return { ok: true };
});
route('GET', '/api/tickets/:id/attachment', async ({ u, p, res }) => {
  const t = one('SELECT * FROM tickets WHERE id=?', int(p.id)) || fail(404, 'مش موجودة');
  if (!canTicket(u, t)) fail(404, 'مفيش مرفق');
  if (!t.att_path && t.att_file_id) { const url = await bot.getFileUrl(t.att_file_id); if (!url) fail(502, 'تليجرام مارجعش الملف'); const r = await fetch(url); if (!r.ok) fail(502, 'تليجرام مارجعش الملف'); res.writeHead(200, { 'content-type': t.att_mime || 'application/octet-stream', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' }); return res.end(Buffer.from(await r.arrayBuffer())); }
  if (!t.att_path || !fs.existsSync(t.att_path)) fail(404, 'مفيش مرفق');
  res.writeHead(200, { 'content-type': t.att_mime || 'application/octet-stream', 'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(t.att_name || 'file')}`, 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=3600' });
  fs.createReadStream(t.att_path).pipe(res);
});
route('GET', '/api/tickets/:id/reply-file', async ({ u, p, res }) => {
  const t = one('SELECT * FROM tickets WHERE id=?', int(p.id)) || fail(404, 'مش موجودة');
  if (!canTicket(u, t) || !(t.reply_file_id || t.reply_path)) fail(404, 'مفيش ملف');
  if (t.reply_path && fs.existsSync(t.reply_path)) { res.writeHead(200, { 'content-type': t.reply_mime || 'application/octet-stream', 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=3600' }); return res.end(fs.readFileSync(t.reply_path)); }
  const url = await bot.getFileUrl(t.reply_file_id); if (!url) fail(502, 'تليجرام مارجعش الملف، استخدم زرار ابعتلي على تليجرام');
  const r = await fetch(url); if (!r.ok) fail(502, 'تليجرام مارجعش الملف');
  const types = { voice: 'audio/ogg', audio: 'audio/mpeg', photo: 'image/jpeg', video: 'video/mp4', video_note: 'video/mp4' };
  res.writeHead(200, { 'content-type': r.headers.get('content-type') && r.headers.get('content-type') !== 'application/octet-stream' ? r.headers.get('content-type') : (types[t.reply_kind] || 'application/octet-stream'), 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' });
  res.end(Buffer.from(await r.arrayBuffer()));
});

/* v2.41 daily tasks written by hand per role (settings «✅ المهام اليومية») */
const TK = require('./tasks');
route('GET', '/api/task-defs', async ({ u }) => { need(u, 'admin'); return TK.list(); });
route('POST', '/api/task-defs', async ({ u, body }) => { need(u, 'admin'); try { return TK.save(u, body || {}); } catch (e) { fail(e.status || 400, e.message); } });
route('DELETE', '/api/task-defs/:id', async ({ u, p }) => { need(u, 'admin'); return TK.remove(u, int(p.id)); });
route('POST', '/api/task-defs/seed', async ({ u, body }) => { need(u, 'admin'); try { return TK.seed(u, body.role); } catch (e) { fail(e.status || 400, e.message); } });
route('GET', '/api/my-tasks', async ({ u, q }) => {
  let id = u.id; if (q.user) { id = int(q.user); const t = one('SELECT role FROM users WHERE id=?', id) || fail(404, 'مش موجود');
    if (!(u.role === 'admin' || (u.role === 'supervisor' && (id === u.id || one('SELECT 1 FROM batches WHERE supervisor_id=? AND coordinator_id=?', u.id, id))))) fail(403, 'مش مسموح'); void t; }
  const role = (one('SELECT role FROM users WHERE id=?', id) || {}).role; if (!TK.has(role)) return { custom: false };
  if (q.from && q.to) return { custom: true, history: TK.history(id, str(q.from, 10), str(q.to, 10)) };
  return TK.forUser(id, str(q.day, 10) || L.dayStr()); });
route('PUT', '/api/my-tasks', async ({ u, body }) => { if (!TK.has(u.role)) fail(400, 'مفيش مهام مكتوبة لدورك'); try { return TK.mark(u, body || {}); } catch (e) { fail(e.status || 400, e.message); } });
/* checklist & reports */
route('GET', '/api/checklist', async ({ u, q }) => {
  if (u.role === 'supervisor' && !q.user) { const r = L.supervisorChecklist(u.id, str(q.day, 10) || L.dayStr()); try { r.auto = require('./coordtasks').supToday(u.id, r.day); } catch (e) { console.error('sup tasks', e.message); } return r; } // v2.46.8 his tasks measured by themselves too
  const id = u.role === 'coordinator' ? u.id : int(q.user) || fail(400, 'المستخدم مطلوب');
  if (u.role === 'supervisor' && !all('SELECT 1 FROM batches WHERE supervisor_id=? AND coordinator_id=?', u.id, id).length) fail(403, 'مش مسموح');
  if (!['coordinator', 'supervisor', 'admin'].includes(u.role)) fail(403, 'مش مسموح');
  const day = str(q.day, 10) || L.dayStr(), rep = L.coordinatorReport(id, day); try { rep.auto = require('./coordtasks').today(id, day); } catch (e) { console.error('coord tasks', e.message); } return rep;
});
route('PUT', '/api/checklist', async ({ u, body }) => {
  need(u, 'coordinator', 'supervisor');
  const IT = L.checklistItems(u.role), weekly = body.item in IT.weekly; if (!(body.item in IT.daily) && !weekly) fail(400, 'بند غير معروف');
  if (u.role === 'supervisor' && body.done && String(body.note || '').trim().length < L.NOTE_MIN) fail(400, 'اكتب تحت المهمة عملت فيها إيه بالظبط. من غير البيان ما بتتحسبش');
  const period = weekly ? L.weekStr() : L.dayStr();
  run(`INSERT INTO checklist(user_id,period,item,done,note,done_at) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,period,item) DO UPDATE SET done=excluded.done, note=excluded.note, done_at=excluded.done_at`, u.id, period, body.item, body.done ? 1 : 0, str(body.note, 1000), body.done ? Date.now() : null);
  return { ok: true };
});
// v2.29 task-list history: any day range for a coordinator or supervisor (admin: everyone; supervisor: himself and his coordinators)
const ckPeople = u => u.role === 'admin' ? all("SELECT id, name, role FROM users WHERE role IN ('coordinator','supervisor') AND active=1 AND owner_id IS NULL ORDER BY role DESC, name")
  : u.role === 'supervisor' ? [{ id: u.id, name: u.name, role: 'supervisor' }, ...all("SELECT DISTINCT c.id, c.name, c.role FROM batches b JOIN users c ON c.id=b.coordinator_id WHERE b.supervisor_id=? AND c.active=1 ORDER BY c.name", u.id)] : [];
route('GET', '/api/checklist/people', async ({ u }) => { need(u, 'admin', 'supervisor'); return ckPeople(u); });
route('GET', '/api/checklist/history', async ({ u, q }) => {
  need(u, 'admin', 'supervisor'); const p = ckPeople(u).find(x => x.id === int(q.user)) || fail(403, 'مش مسموح');
  const ok = x => /^\d{4}-\d{2}-\d{2}$/.test(x || ''); let to = ok(q.to) ? q.to : L.dayStr(), from = ok(q.from) ? q.from : L.dayStr(Date.now() - 6 * L.DAY); if (from > to) [from, to] = [to, from];
  const IT = L.checklistItems(p.role), days = [], since = L.dayStr((one('SELECT created_at FROM users WHERE id=?', p.id) || {}).created_at || 0); // days before he joined don't count
  for (let t = Date.parse(to + 'T12:00:00Z'); L.dayStr(t) >= from && L.dayStr(t) >= since && days.length < 92; t -= L.DAY) days.push(L.dayStr(t));
  const rows = all("SELECT period, item, done, note, done_at FROM checklist WHERE user_id=? AND period>=? AND period<=?", p.id, from, to + '~'), by = {}; for (const r of rows) (by[r.period] ||= {})[r.item] = r;
  const wk = all("SELECT period, item, done, note, done_at FROM checklist WHERE user_id=? AND period LIKE 'W%'", p.id), wby = {}; for (const r of wk) (wby[r.period] ||= {})[r.item] = r;
  const need_note = p.role === 'supervisor';
  return { person: p, from, to, note_min: L.NOTE_MIN, days: days.map(d => { const m = by[d] || {}, items = Object.entries(IT.daily).map(([k, label]) => { const r = m[k] || {}; const counted = !!r.done && (!need_note || String(r.note || '').trim().length >= L.NOTE_MIN); return { key: k, label, done: !!r.done, counted, note: r.note || '', done_at: r.done_at || null }; });
    const w = wby[L.weekStr(Date.parse(d + 'T12:00:00Z'))] || {}; return { day: d, done: items.filter(i => i.counted).length, total: items.length, items, weekly: Object.entries(IT.weekly).map(([k, label]) => ({ key: k, label, done: !!(w[k] || {}).done, note: (w[k] || {}).note || '' })) }; }) };
});
route('GET', '/api/reports', async ({ u, q }) => {
  const day = str(q.day, 10) || L.dayStr();
  if (u.role === 'supervisor') {
    const coords = all('SELECT DISTINCT u.id, u.name FROM batches b JOIN users u ON u.id=b.coordinator_id WHERE b.supervisor_id=?', u.id);
    return { day, mine: one('SELECT * FROM reports WHERE user_id=? AND day=?', u.id, day), draft: L.daySummary(u, Date.parse(day + 'T12:00:00Z')), team: coords.map(c => ({ ...c, report: L.coordinatorReport(c.id, day) })) };
  }
  if (u.role === 'admin') return { day, supervisors: all("SELECT u.id, u.name, r.body, r.created_at FROM users u LEFT JOIN reports r ON r.user_id=u.id AND r.day=? WHERE u.role='supervisor' AND u.active=1", day), summary: L.daySummary(u, Date.parse(day + 'T12:00:00Z')) };
  fail(403, 'مش مسموح');
});
route('PUT', '/api/reports', async ({ u, body }) => {
  need(u, 'supervisor');
  run('INSERT INTO reports(user_id,day,body,created_at) VALUES(?,?,?,?) ON CONFLICT(user_id,day) DO UPDATE SET body=excluded.body, created_at=excluded.created_at', u.id, L.dayStr(), req1(str(body.body, 8000), 'التقرير'), Date.now());
  return { ok: true };
});
route('GET', '/api/daily-report', async ({ u, q }) => {
  need(u, 'admin', 'supervisor'); const day = /^\d{4}-\d{2}-\d{2}$/.test(q.day || '') ? q.day : L.dayStr();
  const t = day === L.dayStr() ? Date.now() : Date.parse(day + 'T12:00:00Z'), r = L.dailyReport(u, t);
  return { ...r, text: L.dailyReportText(r) };
});
route('POST', '/api/daily-report/send', async ({ u, body }) => {
  need(u, 'admin', 'supervisor'); const day = /^\d{4}-\d{2}-\d{2}$/.test(body.day || '') ? body.day : L.dayStr();
  const me = one('SELECT tg_id FROM users WHERE id=?', u.id); if (!me.tg_id) fail(400, 'اربط حسابك بالبوت الأول من صفحة حسابي');
  const t = day === L.dayStr() ? Date.now() : Date.parse(day + 'T12:00:00Z'); await bot.send(me.tg_id, L.dailyReportText(L.dailyReport(u, t))); return { ok: true };
}, { noAudit: true });
route('GET', '/api/prompt', async ({ u, q }) => { need(u, 'admin'); return { text: L.aiPrompt(q.day ? Date.parse(q.day + 'T12:00:00Z') : Date.now()) }; });

/* subscriptions & shift notes */
route('GET', '/api/subs', async ({ u, q }) => { need(u, 'admin', 'cs', 'supervisor', 'coordinator'); const bid = int(q.batch); if (bid && !canBatch(u, bid)) fail(403, 'مش مسموح'); return all(`SELECT s.*, b.code FROM subs s JOIN batches b ON b.id=s.batch_id ${bid ? 'WHERE s.batch_id=?' : ''} ORDER BY s.day DESC, s.id DESC LIMIT 300`, ...(bid ? [bid] : [])); });
// v2.47.3 each batch's modules with their subscribers from Nerdio (every day): now, a week / a month ago, against the module before
route('GET', '/api/subs/modules', async ({ u }) => { need(u, 'admin', 'cs', 'supervisor', 'coordinator'); const ids = L.batchIds(u), NX = require('./nerdio');
  return all('SELECT id, code, year, expected_subs FROM batches WHERE active=1 ORDER BY code').filter(b => !ids || ids.includes(b.id)).map(b => ({ id: b.id, code: b.code, year: b.year, expected: b.expected_subs || null, modules: NX.modSubs(b.id, Date.now(), { money: !!u.owner_id }) })).filter(b => b.modules.length); }); // v2.51 each module's money: the owner only
route('POST', '/api/subs', async ({ u, body }) => {
  need(u, 'admin', 'cs');
  const rows = Array.isArray(body.rows) ? body.rows : [body], day = str(body.day, 10) || L.dayStr();
  tx(() => { for (const r of rows) { const c = int(r.count); if (c == null) continue; run('INSERT INTO subs(batch_id,day,count,by,created_at) VALUES(?,?,?,?,?)', req1(int(r.batch_id), 'الدفعة'), day, c, u.id, Date.now()); } });
  return { ok: true };
});
route('GET', '/api/shift', async ({ u }) => { need(u, 'admin', 'cs'); return all('SELECT s.*, u.name FROM shift_notes s JOIN users u ON u.id=s.user_id ORDER BY s.created_at DESC LIMIT 30'); });
route('POST', '/api/shift', async ({ u, body }) => { need(u, 'cs'); run('INSERT INTO shift_notes(user_id,body,created_at) VALUES(?,?,?)', u.id, req1(str(body.body), 'الملاحظة'), Date.now()); return { ok: true }; });

/* team */
route('GET', '/api/team', async ({ u }) => {
  need(u, 'admin', 'supervisor');
  if (u.role === 'supervisor') return { coord_scores: L.coordScoresOn(), coordinators: all('SELECT DISTINCT u.id, u.name FROM batches b JOIN users u ON u.id=b.coordinator_id WHERE b.supervisor_id=?', u.id).map(c => ({ ...c, stats: L.coordinatorStats(c.id), batches: all('SELECT code FROM batches WHERE coordinator_id=? AND supervisor_id=?', c.id, u.id).map(b => b.code) })) };
  return {
    supervisors: all("SELECT id,name FROM users WHERE role='supervisor' AND active=1").map(s => ({ ...s, stats: L.supervisorStats(s.id) })),
    coord_scores: L.coordScoresOn(), coordinators: all("SELECT id,name FROM users WHERE role='coordinator' AND active=1").map(c => ({ ...c, stats: L.coordinatorStats(c.id), batches: all('SELECT code FROM batches WHERE coordinator_id=?', c.id).map(b => b.code) })),
    cs: all("SELECT id,name FROM users WHERE role='cs' AND active=1").map(c => ({ ...c, stats: L.csStats(c.id) })),
  };
});

/* penalties */
route('GET', '/api/penalties', async ({ u }) => {
  const base = 'SELECT p.*, t.name target, t.role target_role, a.name proposer, d.name decider FROM penalties p JOIN users t ON t.id=p.user_id LEFT JOIN users a ON a.id=p.proposed_by LEFT JOIN users d ON d.id=p.decided_by';
  if (u.role === 'admin') return all(base + ' ORDER BY p.created_at DESC');
  if (u.role === 'doctor' || u.role === 'cs') return all(base + " WHERE p.user_id=? AND p.status!='proposed' ORDER BY p.created_at DESC", u.id);
  const docs = L.scopedDoctorIds(u), coords = u.role === 'supervisor' ? all('SELECT DISTINCT coordinator_id id FROM batches WHERE supervisor_id=?', u.id).map(r => r.id) : [];
  return all(base + ` WHERE (p.user_id IN (${L.inList([...docs, ...coords])}) OR p.proposed_by=? OR (p.user_id=? AND p.status!='proposed')) ORDER BY p.created_at DESC`, u.id, u.id);
});
route('POST', '/api/penalties', async ({ u, body }) => {
  need(u, 'admin', 'supervisor', 'coordinator');
  const target = one('SELECT * FROM users WHERE id=?', req1(int(body.user_id), 'الشخص')) || fail(400, 'مش موجود');
  if (u.role !== 'admin') { const ok = target.role === 'doctor' || (u.role === 'supervisor' && all('SELECT 1 FROM batches WHERE supervisor_id=? AND coordinator_id=?', u.id, target.id).length); if (!ok) fail(403, 'مش في نطاقك'); }
  const admin = u.role === 'admin', n = Date.now();
  const r = run('INSERT INTO penalties(user_id,reason,kind,amount,status,proposed_by,decided_by,created_at,decided_at) VALUES(?,?,?,?,?,?,?,?,?)', target.id, req1(str(body.reason, 500), 'السبب'), str(body.kind, 60) || 'خصم', real(body.amount) || 0, admin ? 'approved' : 'proposed', u.id, admin ? u.id : null, n, admin ? n : null);
  const pen = one('SELECT * FROM penalties WHERE id=?', Number(r.lastInsertRowid)); if (admin) await bot.notifyPenalty(pen);
  return { id: pen.id };
});
route('PATCH', '/api/penalties/:id', async ({ u, body, p }) => {
  const pen = one('SELECT * FROM penalties WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); const n = Date.now();
  if (body.action === 'object') { if (pen.user_id !== u.id || pen.status === 'proposed') fail(403, 'مش مسموح'); run('UPDATE penalties SET objection=? WHERE id=?', req1(str(body.text, 1000), 'الاعتراض'), pen.id); return { ok: true }; }
  need(u, 'admin');
  if (body.action === 'approve') { run("UPDATE penalties SET status='approved', decided_by=?, decided_at=?, amount=COALESCE(?,amount) WHERE id=?", u.id, n, real(body.amount), pen.id); await bot.notifyPenalty(one('SELECT * FROM penalties WHERE id=?', pen.id)); }
  else if (body.action === 'reject') run("UPDATE penalties SET status='rejected', decided_by=?, decided_at=? WHERE id=?", u.id, n, pen.id);
  else if (body.action === 'reply') { run('UPDATE penalties SET reply=? WHERE id=?', req1(str(body.text, 1000), 'الرد'), pen.id); if (body.cancel && !pen.settlement_id) run("UPDATE penalties SET status='rejected' WHERE id=?", pen.id); }
  else fail(400, 'إجراء غير معروف');
  return { ok: true };
});

/* finance */
const isMonth = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || '');
route('GET', '/api/finance', async ({ u, q }) => {
  need(u, 'admin'); const cur = L.dayStr().slice(0, 7), month = isMonth(q.month) ? q.month : cur;
  if (month !== cur) {
    const rows = all(`SELECT u.id, u.name, u.role, SUM(s.gross) gross, SUM(s.bonus) bonus, SUM(s.deductions) deductions, SUM(s.net) net, COUNT(s.id) n,
      SUM(s.paid_at IS NULL) unpaid, MAX(s.paid_at) paid_at, GROUP_CONCAT(s.id) sids FROM settlements s JOIN users u ON u.id=s.user_id WHERE s.period=? GROUP BY u.id ORDER BY net DESC`, month)
      .map(r => { const ids = String(r.sids).split(',').map(Number), tr = one(`SELECT MAX(confirmed_at) c, MAX(problem IS NOT NULL AND confirmed_at IS NULL) p, COUNT(*) n FROM transfer_msgs WHERE settlement_id IN (${ids.join(',')})`) || {};
        return { ...r, sids: ids, last_sid: Math.max(...ids), lectures: r.role === 'doctor' ? (one(`SELECT COUNT(*) n FROM lectures WHERE settlement_id IN (${ids.join(',')})`) || {}).n : 0, confirmed_at: tr.c || null, problem: !!tr.p, sent: tr.n || 0 }; });
    const open = all("SELECT id, name, role FROM users WHERE active=1 AND role!='admin' AND id NOT IN (SELECT user_id FROM settlements WHERE period=?) ORDER BY role, name", month);
    return { month, history: true, rows, open };
  }
  return { month, history: false, rows: all("SELECT id,name,role,salary FROM users WHERE active=1 AND role!='admin' ORDER BY role,name").map(x => { const pq = L.payable(x.id); return { ...x, gross: pq.gross, bonus: pq.bonus, deductions: pq.deductions, net: pq.net, lectures: pq.lecs.length, pending: pq.pendingLecs, payout: (one('SELECT COUNT(*) n FROM payout_methods WHERE user_id=?', x.id) || {}).n }; }).sort((a, b) => b.net - a.net) };
});
route('GET', '/api/finance/:id', async ({ u, p, q }) => {
  const id = int(p.id); if (u.role !== 'admin' && u.id !== id) fail(403, 'مش مسموح');
  const period = isMonth(q.period) ? q.period : null, pq = L.payable(id, Date.now(), period ? L.monthWin(period).to : undefined);
  const lecs = pq.lecs.map(l => ({ id: l.id, name: l.name, type: l.type, price: l.price, sent_at: l.sent_at, delivered_at: Math.max(l.video_at, l.q_at) }));
  return { period, user: one('SELECT id,name,role,salary,tg_username,whatsapp,phone,(tg_id IS NOT NULL) linked FROM users WHERE id=?', id), transfers: u.role === 'admin' ? all('SELECT id, note, file_name, mime, delivered, created_at, needs_confirm, confirmed_at, problem, problem_at, settlement_id, (file_path IS NOT NULL) has_file FROM transfer_msgs WHERE user_id=? ORDER BY created_at DESC LIMIT 20', id) : [],
    notes: u.role === 'admin' && one("SELECT 1 FROM users WHERE id=? AND role='doctor'", id) ? doctorNotes(id, u) : undefined, ...pq, lecs, payout: all('SELECT * FROM payout_methods WHERE user_id=? ORDER BY id', id), settlements: all('SELECT * FROM settlements WHERE user_id=? ORDER BY created_at DESC LIMIT 24', id) };
});
route('POST', '/api/finance/:id/settle', async ({ u, body, p }) => {
  need(u, 'admin'); const id = int(p.id), n = Date.now(), kind = body.kind === 'early' ? 'early' : 'month';
  const period = body.period ? (isMonth(body.period) ? body.period : fail(400, 'الشهر لازم يكون بالشكل 2026-11')) : L.dayStr().slice(0, 7);
  const pq = L.payable(id, n, kind === 'month' ? L.monthWin(period).to : undefined);
  const sid = tx(() => {
    const r = run('INSERT INTO settlements(user_id,kind,period,gross,bonus,deductions,net,detail,by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)', id, kind, period, pq.gross, pq.bonus, pq.deductions, pq.net,
      JSON.stringify({ byType: pq.byType, salary: pq.salary, lectures: pq.lecs.map(l => l.id) }), u.id, n);
    const s = Number(r.lastInsertRowid);
    for (const [t, rows] of [['lectures', pq.lecs], ['penalties', pq.pens], ['bonuses', pq.bons], ['extra_pay', pq.extra]]) for (const x of rows) run(`UPDATE ${t} SET settlement_id=? WHERE id=?`, s, x.id);
    return s;
  });
  return { id: sid, net: pq.net };
});
route('PATCH', '/api/settlements/:id', async ({ u, p }) => { need(u, 'admin'); run('UPDATE settlements SET paid_at=? WHERE id=?', Date.now(), int(p.id)); return { ok: true }; });
function statementData(sid) {
  const s = one('SELECT * FROM settlements WHERE id=?', sid) || fail(404, 'التقفيل مش موجود'), d = JSON.parse(s.detail || '{}');
  const lectures = all('SELECT id, name, type, price, video_at, q_at FROM lectures WHERE settlement_id=? ORDER BY MAX(video_at,q_at)', sid).map(l => ({ ...l, delivered_at: Math.max(l.video_at, l.q_at) }));
  const byType = {}; for (const l of lectures) { const x = (byType[l.type] ||= { n: 0, sum: 0 }); x.n++; x.sum += l.price; }
  return { brand: setting('brand'), tz: L.TZ, user: one('SELECT id, name, role FROM users WHERE id=?', s.user_id), period: s.period, kind: s.kind, created_at: s.created_at, paid_at: s.paid_at,
    lectures, byType, salary: d.salary || 0, extras: all('SELECT amount, note FROM extra_pay WHERE settlement_id=?', sid), bonuses: all('SELECT amount, note FROM bonuses WHERE settlement_id=?', sid),
    penalties: all('SELECT amount, reason FROM penalties WHERE settlement_id=? AND amount>0', sid), gross: s.gross, bonus: s.bonus, deductions: s.deductions, net: s.net,
    payout: one('SELECT * FROM payout_methods WHERE user_id=? ORDER BY id LIMIT 1', s.user_id) };
}
const statementPdf = sid => PDF.statementPdf(statementData(sid));
const MON = () => require('./monthly');
/* v2.17 نقط ماسك الدفعة: the supervisor / admin sees every item and can add or take points on any of them */
const canPoints = (u, cid) => u.role === 'admin' || (u.role === 'supervisor' && !!one('SELECT 1 FROM batches WHERE coordinator_id=? AND supervisor_id=?', cid, u.id));
const ptsRole = id => (one("SELECT role FROM users WHERE id=? AND role IN ('coordinator','supervisor')", id) || {}).role;
route('GET', '/api/coord-points/:id', async ({ u, p, q }) => {
  const cid = Number(p.id), c = one("SELECT * FROM users WHERE id=? AND role IN ('coordinator','supervisor')", cid) || fail(404, 'مش موجود'), isSup = c.role === 'supervisor';
  if (u.id !== cid && !canPoints(u, cid)) fail(403, 'مش مسموح');
  const month = /^\d{4}-\d{2}$/.test(q.month || '') ? q.month : L.dayStr().slice(0, 7), st = isSup ? L.supervisorStats(cid, L.monthWin(month)) : L.coordinatorStats(cid, L.monthWin(month)), s = st.score, W = s.v1 ? (isSup ? L.SUP_V1_W : L.V1_W) : L.weights(c.role);
  const reasons = Object.fromEntries(all('SELECT item, reason, delta, at, by FROM score_items WHERE user_id=? AND month=?', cid, month).map(r => [r.item, r]));
  const items = Object.entries(isSup ? (s.v1 ? L.SUP_ITEMS_V1 : L.SUP_ITEMS) : s.v1 ? L.COORD_ITEMS_V1 : L.COORD_ITEMS).filter(([k]) => !(s.team_off && k === 'team')).map(([k, label]) => ({ key: k, label, max: W[k], auto: Math.round(((k === 'meet' ? s.meet_auto : (s.auto || {})[k]) ?? 0) * 10) / 10, adj: (reasons[k] || {}).delta || 0, reason: (reasons[k] || {}).reason || '', final: Math.round((s[k] ?? 0) * 10) / 10, given: L.GIVEN.includes(k) }));
  const c_ = MON().bonusPreview(cid, month);
  return { name: c.name, role: c.role, month, items, total: s.total, team_off: !!s.team_off, salary: c.salary, bonus: c_ ? c_.amount : null, stats: isSup ? { team_avg: st.team_avg, filesLate: st.filesLate, dashDays: st.dashDays, openProblems: st.openProblems } : { replyLate: st.replyLate, uploadLate: st.uploadLate, unrated: st.unrated, wrongFiles: st.wrongFiles }, can_edit: (isSup ? u.role === 'admin' : canPoints(u, cid)) && u.id !== cid };
});
// مراجعة الداشبورد: the supervisor confirms once a day that he checked what is uploaded / open / missing
route('GET', '/api/sup-check', async ({ u }) => { need(u, 'supervisor'); return one("SELECT * FROM sup_checks WHERE user_id=? AND day=? AND kind='dash'", u.id, L.dayStr()) || {}; });
route('POST', '/api/sup-check', async ({ u, body }) => {
  need(u, 'supervisor'); const note = str(body.note, 1000) || fail(400, 'اكتب لقيت إيه (اللي مرفوع، اللي مفتوح، اللي ناقص)');
  run("INSERT INTO sup_checks(user_id,day,kind,note,at) VALUES(?,?,'dash',?,?) ON CONFLICT(user_id,day,kind) DO UPDATE SET note=excluded.note, at=excluded.at", u.id, L.dayStr(), note, Date.now()); return { ok: true };
});
route('PUT', '/api/coord-points/:id', async ({ u, p, body }) => {
  const cid = Number(p.id), role = ptsRole(cid); if (!role || (role === 'supervisor' ? u.role !== 'admin' : !canPoints(u, cid)) || u.id === cid) fail(403, 'مش مسموح');
  const month = /^\d{4}-\d{2}$/.test(body.month || '') ? body.month : L.dayStr().slice(0, 7), item = String(body.item || ''), old = L.coordV1(L.monthWin(month));
  const ITEMS = role === 'supervisor' ? (old ? L.SUP_ITEMS_V1 : L.SUP_ITEMS) : old ? L.COORD_ITEMS_V1 : L.COORD_ITEMS; if (!ITEMS[item]) fail(400, 'البند غلط');
  const W = old ? (role === 'supervisor' ? L.SUP_V1_W : L.V1_W) : L.weights(role), d = Number(L.toEn(body.delta ?? 0)); if (!Number.isFinite(d) || Math.abs(d) > W[item]) fail(400, `من −${W[item]} لـ +${W[item]}`);
  const reason = str(body.reason, 500); if (d && !reason) fail(400, 'اكتب السبب');
  if (!d) run('DELETE FROM score_items WHERE user_id=? AND month=? AND item=?', cid, month, item);
  else run('INSERT INTO score_items(user_id,month,item,delta,reason,by,at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,month,item) DO UPDATE SET delta=excluded.delta, reason=excluded.reason, by=excluded.by, at=excluded.at', cid, month, item, d, reason, u.id, Date.now());
  audit(u.id, 'coord_points', { cid, month, item, d });
  const c = one('SELECT tg_id FROM users WHERE id=?', cid); if (c && c.tg_id && d) bot.send(c.tg_id, `${d > 0 ? '🌟' : '⚠️'} ${u.name} ${d > 0 ? 'اداك' : 'خصم منك'} ${Math.abs(d)} نقطة في «${ITEMS[item]}» (شهر ${month})\nالسبب: ${reason}`).catch(() => null);
  return { ok: true };
});
route('GET', '/api/monthly-report/:uid', async ({ u, p, q, res }) => {
  const uid = int(p.uid); if (u.role !== 'admin' && uid !== u.id) fail(403, 'مش مسموح');
  const m = /^\d{4}-\d{2}$/.test(q.month || '') ? q.month : MON().prevMonth(); const d = MON().reportData(uid, m) || fail(404, 'مش موجود');
  res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="report-${m}.pdf"`, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }); res.end(MON().reportPdf(d));
});
route('GET', '/api/perf-bonus', async ({ u, q }) => { const uid = u.role === 'admin' && q.user ? int(q.user) : u.id; return MON().bonusPreview(uid) || { none: true }; });
route('GET', '/api/overseer/weekly', async ({ u, res }) => {
  needOwner(u); const txt = MON().weekly(), day = L.dayStr();
  res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`التقرير-الأسبوعي-${day}.md`)}`, 'cache-control': 'private, no-store' }); res.end(txt);
});
route('GET', '/api/settlements/:id/pdf', async ({ u, p, res }) => {
  const s = one('SELECT id, user_id, period FROM settlements WHERE id=?', int(p.id)) || fail(404, 'مش موجود');
  if (u.role !== 'admin' && s.user_id !== u.id) fail(403, 'مش مسموح');
  const buf = statementPdf(s.id);
  res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="statement-${s.period}.pdf"`, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }); res.end(buf);
});
route('POST', '/api/settlements/:id/send', async ({ u, p }) => {
  need(u, 'admin'); const s = one('SELECT s.*, u.tg_id FROM settlements s JOIN users u ON u.id=s.user_id WHERE s.id=?', int(p.id)) || fail(404, 'مش موجود');
  if (!s.tg_id) fail(400, 'مش رابط البوت');
  const ok = await bot.sendFile('sendDocument', 'document', s.tg_id, statementPdf(s.id), `كشف-حساب-${s.period}.pdf`, `كشف حساب ${s.period}`, 'application/pdf');
  if (!ok) fail(502, 'ماوصلش، جرّب تاني'); return { ok: true };
});
route('POST', '/api/bonuses', async ({ u, body }) => { need(u, 'admin'); run('INSERT INTO bonuses(user_id,amount,note,by,created_at) VALUES(?,?,?,?,?)', req1(int(body.user_id), 'الشخص'), req1(real(body.amount), 'المبلغ'), str(body.note, 300), u.id, Date.now()); return { ok: true }; });
route('POST', '/api/extra', async ({ u, body }) => { need(u, 'admin'); run('INSERT INTO extra_pay(user_id,amount,note,by,created_at) VALUES(?,?,?,?,?)', req1(int(body.user_id), 'الشخص'), req1(real(body.amount), 'المبلغ'), str(body.note, 300), u.id, Date.now()); return { ok: true }; });

/* deletes (admin) */
route('DELETE', '/api/penalties/:id', async ({ u, p }) => { need(u, 'admin'); const x = one('SELECT settlement_id FROM penalties WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); if (x.settlement_id) fail(400, 'دخل في حساب اتقفل، امسح التقفيل الأول'); run('DELETE FROM penalties WHERE id=?', int(p.id)); return { ok: true }; });
route('DELETE', '/api/bonuses/:id', async ({ u, p }) => { need(u, 'admin'); run('DELETE FROM bonuses WHERE id=? AND settlement_id IS NULL', int(p.id)); return { ok: true }; });
// v2.51 «👥 تيمات الدكاترة»: the owner only (planning)
route('GET', '/api/teams', async ({ u }) => require('./teams').list(u));
route('POST', '/api/teams', async ({ u, body }) => require('./teams').create(u, body || {}));
route('PATCH', '/api/teams/:id', async ({ u, p, body }) => require('./teams').save(u, int(p.id), body || {}));
route('DELETE', '/api/teams/:id', async ({ u, p }) => require('./teams').remove(u, int(p.id)));
// v2.52 «📒 كشف الشهر» (the owner and the academy's admin)
{ const MS = () => require('./monthsheet');
  route('GET', '/api/msheet', async ({ u, q }) => MS().view(u, q.month));
  route('POST', '/api/msheet/:month/build', async ({ u, p }) => { if (u.role !== 'admin') fail(403, 'مش مسموح'); MS().build(p.month, { audit: u.id }); return MS().view(u, p.month); });
  route('POST', '/api/msheet/:month/adj', async ({ u, p, body }) => MS().addAdj(u, p.month, body || {}));
  route('DELETE', '/api/msheet/adj/:id', async ({ u, p }) => MS().delAdj(u, int(p.id)));
  route('POST', '/api/msheet/:month/ext', async ({ u, p, body }) => MS().saveExt(u, p.month, body || {}));
  route('DELETE', '/api/msheet/ext/:id', async ({ u, p }) => MS().delExt(u, int(p.id)));
  route('POST', '/api/msheet/commit', async ({ u, body }) => MS().saveCommit(u, body || {}));
  route('POST', '/api/msheet/paid', async ({ u, body }) => MS().setPaid(u, (body || {}).ids, !!(body || {}).paid));
  route('POST', '/api/msheet/:month/approve', async ({ u, p }) => MS().approve(u, p.month)); }
// v2.51 «➕ مبلغ يدوي» · v2.52 the team asks, the batch's supervisor / the academy's admin decides
route('GET', '/api/manpay', async ({ u, q }) => require('./manpay').list(u, q && q.status ? String(q.status) : null));
route('POST', '/api/manpay', async ({ u, body }) => require('./manpay').create(u, body || {}));
route('POST', '/api/manpay/:id/decide', async ({ u, p, body }) => require('./manpay').decide(u, int(p.id), String((body || {}).action || ''), body || {}));
route('POST', '/api/manpay/:id/cancel', async ({ u, p }) => require('./manpay').cancel(u, int(p.id)));
route('DELETE', '/api/extra/:id', async ({ u, p }) => { need(u, 'admin'); run('DELETE FROM extra_pay WHERE id=? AND settlement_id IS NULL', int(p.id)); return { ok: true }; });
route('DELETE', '/api/subs/:id', async ({ u, p }) => { need(u, 'admin'); run('DELETE FROM subs WHERE id=?', int(p.id)); return { ok: true }; });
route('DELETE', '/api/settlements/:id', async ({ u, p }) => {
  need(u, 'admin'); const id = int(p.id);
  tx(() => { for (const t of ['lectures', 'penalties', 'bonuses', 'extra_pay']) run(`UPDATE ${t} SET settlement_id=NULL WHERE settlement_id=?`, id); run('DELETE FROM settlements WHERE id=?', id); });
  return { ok: true };
});
route('DELETE', '/api/users/:id', async ({ u, p }) => {
  need(u, 'admin'); const id = int(p.id); if (id === u.id) fail(400, 'مينفعش تمسح نفسك');
  const tu = one('SELECT owner_id, role FROM users WHERE id=?', id); if (tu && tu.owner_id) fail(400, 'ده حساب مالك المنصة'); if (tu && tu.role === 'admin') fail(400, 'حساب المدير مينفعش يتمسح. تقدر توقفه بس');
  const used = one('SELECT (SELECT COUNT(*) FROM lectures WHERE doctor_id=?1 OR coordinator_id=?1) + (SELECT COUNT(*) FROM tickets WHERE created_by=?1 OR doctor_id=?1) + (SELECT COUNT(*) FROM settlements WHERE user_id=?1) + (SELECT COUNT(*) FROM batches WHERE supervisor_id=?1 OR coordinator_id=?1) n', id).n;
  if (used) fail(400, 'المستخدم ده ليه شغل متسجل أو دفعات، اقفل حسابه بدل المسح (شيل علامة الحساب شغال)');
  tx(() => { for (const t of ['penalties', 'bonuses', 'extra_pay', 'checklist', 'reports', 'shift_notes', 'rank_overrides']) run(`DELETE FROM ${t} WHERE user_id=?`, id); run('DELETE FROM doctors WHERE user_id=?', id); run('DELETE FROM users WHERE id=?', id); });
  return { ok: true };
});
// مسح بيانات بالاختيار. الحسابات (الفريق والدكاترة) والإعدادات عمرها ما بتتمسح
const WIPE = {
  lectures: { label: 'المحاضرات', note: 'المحاضرات وسجل الأسعار والتقييمات', tables: ['price_log', 'lectures'], before: () => run('UPDATE tickets SET lecture_id=NULL') },
  tickets: { label: 'الأسئلة والمشاكل', note: 'كل الأسئلة والمشاكل والشكاوى وردودها', tables: ['ticket_parts', 'tickets', 'bot_drafts'] },
  money: { label: 'الحسابات والقرارات', note: 'العقوبات والخصومات والبونص والمستحقات الإضافية والتقفيلات والتحويلات', tables: ['transfer_msgs', 'settlements', 'penalties', 'bonuses', 'extra_pay'] },
  daily: { label: 'المهام اليومية والتقارير والاشتراكات', tables: ['checklist', 'reports', 'subs', 'shift_notes'] },
  ranking: { label: 'الترتيب وتعديلات التقييم', note: 'الترتيب اليدوي ونسب الميتينج والتعديلات', tables: ['rank_overrides', 'score_extra'] },
  chats: { label: 'المحادثات', tables: ['messages'] },
  exams: { label: 'مواعيد الامتحانات', tables: ['exams'], after: () => run('UPDATE batches SET exam_date=NULL, exam_note=NULL') },
  notes: { label: 'ملاحظاتك على الدكاترة', tables: ['doctor_notes'] },
  audit: { label: 'سجل العمليات', tables: ['audit'] },
  batches: { label: 'الجامعات والدفعات', note: 'لازم معاها المحاضرات والأسئلة والامتحانات والاشتراكات، وتعيين المسؤولين والمشرفين على الدفعات بيتشال', needs: ['lectures', 'tickets', 'exams', 'daily'], tables: ['batches', 'universities'] },
};
// v2.51 the customers' system (customers, campaigns, subscriptions) for this academy's team: the owner turns it on / off per academy
route('PUT', '/api/own-feats', async ({ u, body }) => { if (!u.owner_id) fail(403, 'مالك المنصة بس'); run("INSERT INTO settings(key,value) VALUES('own_feats',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", body && body.on ? '1' : '0'); return { on: require('./ownerOnly').feats() }; });
route('GET', '/api/reset', async ({ u }) => { need(u, 'admin'); if (!u.owner_id) fail(403, 'مالك المنصة بس');
  return Object.entries(WIPE).map(([k, w]) => ({ key: k, label: w.label, note: w.note || '', needs: w.needs || [], count: w.tables.reduce((a, t) => a + one(`SELECT COUNT(*) n FROM ${t}`).n, 0) })); });
route('POST', '/api/reset', async ({ u, body }) => {
  need(u, 'admin'); if (!u.owner_id) fail(403, 'مالك المنصة بس'); if (body.confirm !== 'امسح') fail(400, 'اكتب كلمة "امسح" عشان تأكد');
  const parts = new Set((Array.isArray(body.parts) ? body.parts : []).filter(k => WIPE[k]));
  if (!parts.size) fail(400, 'اختار حاجة واحدة على الأقل');
  for (const k of [...parts]) for (const n of WIPE[k].needs || []) if (!parts.has(n)) fail(400, `"${WIPE[k].label}" محتاجة تختار معاها "${WIPE[n].label}"`);
  await jobs.backup();
  const order = ['tickets', 'lectures', 'money', 'daily', 'ranking', 'chats', 'exams', 'notes', 'audit', 'batches'];
  tx(() => { for (const k of order) if (parts.has(k)) { const w = WIPE[k]; if (w.before) w.before(); for (const t of w.tables) run(`DELETE FROM ${t}`); if (w.after) w.after(); }
    for (const t of ['alert_log', 'bot_flows', 'bot_pending']) run(`DELETE FROM ${t}`); });
  if (['lectures', 'tickets', 'money', 'chats'].every(k => parts.has(k))) { const dir = attDir(); for (const f of fs.readdirSync(dir)) { const fp = path.join(dir, f); if (fs.statSync(fp).isFile()) fs.rmSync(fp, { force: true }); } }
  audit(u.id, 'reset', { parts: [...parts] });
  return { ok: true, wiped: [...parts].map(k => WIPE[k].label) };
});

/* rankings */
const RANK_ROLES = { doctor: 'الدكاترة', coordinator: 'مسؤولين الدفعات', supervisor: 'المشرفين', cs: 'خدمة العملاء' };
function rankings(month) {
  const w = L.monthWin(month), out = {};
  for (const role of Object.keys(RANK_ROLES)) {
    if (role === 'coordinator' && !L.coordScoresOn()) { out[role] = []; continue; }
    const users = all('SELECT id, name FROM users WHERE role=? AND active=1 AND COALESCE(test,0)=0', role);
    const rows = users.map(x => {
      let score, detail;
      if (role === 'doctor') { const s = L.doctorStats(x.id, w); score = s.assigned ? s.score.total : null; const wait = Math.max(0, s.open - s.lateNow); detail = `${s.delivered}/${s.assigned} محاضرة${wait ? ` · ${wait} لسه في معادها` : ''}${s.lateNow ? ` · ${s.lateNow} متأخرة` : ''} · التزام ${Math.round(s.compliance * 100)}%`; } // v2.46.19 what isn't due yet is said (it never counts against him)
      else if (role === 'coordinator') { const s = L.coordinatorStats(x.id, w); score = s.score.total; detail = `ردود اتأخرت ${s.replyLate} · رفع اتأخر ${s.uploadLate}`; }
      else if (role === 'supervisor') { const s = L.supervisorStats(x.id, w); score = s.score.total; detail = `${s.batches} دفعة · مشاكل الطلبة ${s.openProblems}`; }
      else { const s = L.csStats(x.id, w); score = s.handled ? s.score : null; detail = `${s.handled} تذكرة · اتأخر ${s.late}`; }
      return { id: x.id, name: x.name, score, detail, meet_auto: MEET.meetPct(x.id, w) };
    }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    rows.forEach((r, i) => (r.auto = i + 1));
    const ov = Object.fromEntries(all('SELECT user_id, position FROM rank_overrides WHERE month=? AND role=?', month, role).map(o => [o.user_id, o.position]));
    const fixed = rows.filter(r => ov[r.id]).sort((a, b) => ov[a.id] - ov[b.id]), free = rows.filter(r => !ov[r.id]);
    const final = new Array(rows.length).fill(null);
    for (const r of fixed) { let pos = Math.min(Math.max(1, ov[r.id]), rows.length) - 1; while (final[pos]) pos++; if (pos >= rows.length) pos = final.indexOf(null); final[pos] = { ...r, manual: true }; }
    for (const r of free) final[final.indexOf(null)] = r;
    const ex = Object.fromEntries(all('SELECT * FROM score_extra WHERE month=?', month).map(e => [e.user_id, e]));
    out[role] = final.map((r, i) => ({ ...r, rank: i + 1, meet_pct: (ex[r.id] || {}).meet_pct ?? null, adj: (ex[r.id] || {}).adj ?? null, adj_reason: (ex[r.id] || {}).reason ?? null }));
  }
  return out;
}
route('PUT', '/api/score-extra', async ({ u, body }) => {
  need(u, 'admin'); const m = /^\d{4}-\d{2}$/.test(body.month || '') ? body.month : fail(400, 'الشهر غلط'), uid = req1(int(body.user_id), 'الشخص');
  const cur = one('SELECT * FROM score_extra WHERE user_id=? AND month=?', uid, m) || {};
  const meet = 'meet_pct' in body ? (body.meet_pct === '' || body.meet_pct == null ? null : Math.max(0, Math.min(100, Number(body.meet_pct)))) : cur.meet_pct ?? null;
  const adj = 'adj' in body ? (body.adj === '' || body.adj == null ? null : Math.max(-100, Math.min(100, Number(body.adj)))) : cur.adj ?? null;
  if ((meet != null && Number.isNaN(meet)) || (adj != null && Number.isNaN(adj))) fail(400, 'اكتب رقم');
  run('INSERT INTO score_extra(user_id,month,meet_pct,adj,reason,by,at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,month) DO UPDATE SET meet_pct=excluded.meet_pct, adj=excluded.adj, reason=excluded.reason, by=excluded.by, at=excluded.at',
    uid, m, meet, adj, 'reason' in body ? str(body.reason, 300) : cur.reason ?? null, u.id, Date.now());
  return { ok: true };
});
/* v2.14 الترتيب المشترك: the main owner can make a role compete across all academies */
D.core.exec('CREATE TABLE IF NOT EXISTS platform_settings(key TEXT PRIMARY KEY, value TEXT)');
const pget = (k, d) => { const r = D.core.prepare('SELECT value FROM platform_settings WHERE key=?').get(k); try { return r ? JSON.parse(r.value) : d; } catch { return d; } };
const pset = (k, v) => D.core.prepare('INSERT INTO platform_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, JSON.stringify(v));
const jointRoles = () => pget('joint_rank', {});
function jointRankings(month, role) {
  const rows = [];
  for (const a of D.academies()) { try { for (const r of D.withAcademy(a.id, () => rankings(month)[role] || [])) rows.push({ ...r, aid: a.id, academy: a.name, local_rank: r.rank }); } catch (e) { console.error('joint', e.message); } }
  rows.sort((x, y) => (y.score ?? -1) - (x.score ?? -1) || x.local_rank - y.local_rank);
  return rows.map((r, i) => ({ ...r, rank: i + 1 }));
}
const jointShift = role => { const s = pget('joint_shift', {})[role] || {}; return { shift: Math.max(0, Number(s.shift) || 0), extra: s.extra, total: Math.max(0, Number(s.total) || 0) }; };
// v2.29 fake entries are ADDED to the real count, so the total grows when someone joins (an old fixed «total» still works: extra = total - real)
const fakeExtra = (s, n) => (s && s.extra != null && s.extra !== '' ? Math.max(0, Math.min(5000, Number(s.extra) || 0)) : Math.max(0, (Number(s && s.total) || 0) - n));
try { require('./claude').hooks.rankings = rankings; } catch {}
route('GET', '/api/rankings', async ({ u, q }) => {
  need(u, 'admin'); const m = /^\d{4}-\d{2}$/.test(q.month || '') ? q.month : L.dayStr().slice(0, 7), lists = rankings(m), J = jointRoles(), joint = {};
  for (const role of Object.keys(RANK_ROLES)) if (J[role]) {
    const all_ = jointRankings(m, role), here = D.aid();
    if (u.owner_id) joint[role] = all_;
    // the academy manager only sees «X of N» for his own people, nothing about the other academy
    const pos = Object.fromEntries(all_.filter(r => r.aid === here).map(r => [r.id, r.rank]));
    for (const x of lists[role]) { x.joint_rank = pos[x.id] ?? null; x.joint_of = all_.length; }
  }
  const roles = L.coordScoresOn() ? RANK_ROLES : Object.fromEntries(Object.entries(RANK_ROLES).filter(([k]) => k !== 'coordinator'));
  // v2.50 beside the real place: the place the person sees, and (doctors) how many places his lateness cost him
  const pv = (() => { try { return require('./rankpen').view(); } catch { return {}; } })();
  for (const role of Object.keys(lists)) { try { const jt = !!J[role], sr = shownRanks(role, m, jt ? jointRankings(m, role) : lists[role], jt), of = sr.of; for (const x of lists[role]) { x.shown = sr.map.get(jt ? `${D.aid()}:${x.id}` : String(x.id)) ?? null; x.shown_of = of; if (role === 'doctor' && pv[x.id]) { x.pen_places = pv[x.id].places; x.pen_streak = pv[x.id].streak; x.pen_log = pv[x.id].log; } } } catch (e) { console.error('shown ranks', e.message); } }
  return { month: m, roles, lists, joint_on: J, joint: u.owner_id ? joint : undefined, joint_shift: u.owner_id ? pget('joint_shift', {}) : undefined, academies: u.owner_id ? D.academies().map(a => a.name) : undefined };
});
route('PUT', '/api/rankings/joint', async ({ u, body }) => {
  need(u, 'admin'); needOwner(u);
  const on = {}, sh = {}; for (const r of Object.keys(RANK_ROLES)) { on[r] = !!(body.on && body.on[r]); const x = (body.shift && body.shift[r]) || {}; sh[r] = { shift: Math.max(0, Math.min(50, int(x.shift) || 0)), extra: Math.max(0, Math.min(5000, int(x.extra) || 0)) }; }
  pset('joint_rank', on); pset('joint_shift', sh); return { ok: true };
});
route('PUT', '/api/rankings', async ({ u, body }) => {
  need(u, 'admin'); const m = /^\d{4}-\d{2}$/.test(body.month || '') ? body.month : fail(400, 'الشهر غلط');
  if (!(body.role in RANK_ROLES)) fail(400, 'الدور غلط');
  const pos = int(body.position), uid = req1(int(body.user_id), 'الشخص');
  if (!pos) run('DELETE FROM rank_overrides WHERE month=? AND role=? AND user_id=?', m, body.role, uid);
  else run('INSERT INTO rank_overrides(month,role,user_id,position,by,at) VALUES(?,?,?,?,?,?) ON CONFLICT(month,role,user_id) DO UPDATE SET position=excluded.position, by=excluded.by, at=excluded.at', m, body.role, uid, pos, u.id, Date.now());
  return { ok: true };
});

/* users & settings (admin) */
const noPay = (u, b) => { if (b && u && !u.owner_id) for (const k of u.role === 'admin' ? ['capacity'] : ['salary', 'price_theory', 'price_practical', 'price_revision', 'capacity']) delete b[k]; return b; }; // v2.51 · v2.52 an academy's admin pays his doctors and his team: their salaries and prices are his too; the «ريت» stays the owner's
route('GET', '/api/users', async ({ u }) => { need(u, 'admin'); const pay = u.role === 'admin'; /* v2.52 the academy's admin too */ return all('SELECT u.id,u.name,u.email,u.role,u.active,u.salary,u.phone,u.link_code,(u.tg_id IS NOT NULL) linked, d.price_theory,d.price_practical,d.price_revision,d.capacity FROM users u LEFT JOIN doctors d ON d.user_id=u.id WHERE u.owner_id IS NULL ORDER BY u.role,u.name').map(x => { const r = { ...x, locked: x.email && lockRow(x.email)?.locked ? 1 : 0 }; if (!pay) for (const k of ['salary', 'price_theory', 'price_practical', 'price_revision', 'capacity']) delete r[k]; if (!u.owner_id) delete r.capacity; /* «الريت» stays the owner's */ return r; }); });
route('POST', '/api/users', async ({ u, body }) => {
  need(u, 'admin'); noPay(u, body);
  const role = ['admin', 'supervisor', 'coordinator', 'cs', 'doctor'].includes(body.role) ? body.role : fail(400, 'الصلاحية غلط');
  if (role === 'admin' && !u.owner_id) fail(403, 'مدير الأكاديمية بيضيفه مالك المنصة بس');
  if (D.emailTaken(str(body.email, 200), D.aid())) fail(400, 'الإيميل ده مستخدم قبل كده في الأكاديمية دي');
  const pass = str(body.password, 100) || fail(400, 'كلمة المرور مطلوبة'); if (pass.length < 8) fail(400, 'كلمة المرور لازم 8 حروف على الأقل');
  const id = tx(() => {
    const r = run('INSERT INTO users(name,email,pass,role,salary,phone,link_code,created_at) VALUES(?,?,?,?,?,?,?,?)', req1(str(body.name, 100), 'الاسم'), req1(str(body.email, 200), 'الإيميل').toLowerCase(), A.hash(pass), role, real(body.salary) || 0, str(body.phone, 30), A.linkCode(), Date.now());
    const id = Number(r.lastInsertRowid);
    if (role === 'doctor') run('INSERT INTO doctors(user_id,price_theory,price_practical,price_revision,capacity) VALUES(?,?,?,?,?)', id, real(body.price_theory) || 0, real(body.price_practical) || 0, real(body.price_revision) || 0, int(body.capacity) || 3);
    return id;
  });
  if (role === 'doctor') try { const nu = one('SELECT * FROM users WHERE id=?', id); BANK.importUser(D.aid(), nu, { capacity: int(body.capacity) || 3 }); } catch (e) { console.error('bank import', e.message); }
  return { id, link_code: one('SELECT link_code FROM users WHERE id=?', id).link_code };
});
route('PATCH', '/api/users/:id', async ({ u, body, p }) => {
  need(u, 'admin'); noPay(u, body); const id = int(p.id);
  const tu = one('SELECT owner_id, role FROM users WHERE id=?', id) || fail(404, 'مش موجود'); if (tu.owner_id) fail(400, 'ده حساب مالك المنصة، بيتعدل من حسابه هو');
  if (tu.role === 'admin' && !u.owner_id && id !== u.id) fail(403, 'مالك المنصة بس اللي يعدّل مدير الأكاديمية');
  if (id === u.id && 'active' in body && !int(body.active)) fail(400, 'مينفعش توقف حسابك إنت');
  if ('email' in body && D.emailTaken(str(body.email, 200), D.aid(), id)) fail(400, 'الإيميل ده مستخدم قبل كده في الأكاديمية دي');
  for (const [k, f] of [['name', v => str(v, 100)], ['email', v => str(v, 200).toLowerCase()], ['salary', real], ['phone', v => str(v, 30)], ['active', int]]) if (k in body) run(`UPDATE users SET ${k}=? WHERE id=?`, f(body[k]), id);
  if (body.password) { if (String(body.password).length < 8) fail(400, 'كلمة المرور لازم 8 حروف على الأقل'); run('UPDATE users SET pass=? WHERE id=?', A.hash(body.password), id); }
  if (body.password || body.unlock) { const em = one('SELECT email FROM users WHERE id=?', id)?.email; if (em) clearFails(em); }
  if (body.new_code) run('UPDATE users SET link_code=?, tg_id=NULL WHERE id=?', A.linkCode(), id);
  return { ok: true };
});
const ACT = {
  'POST /api/lectures': 'بعت محاضرة جديدة', 'POST /api/my-revisions': 'بعت مراجعة من عنده', 'POST /api/meetings': 'عمل ميتنج', 'DELETE /api/meetings/:id': 'وقّف ميتنج', 'POST /api/meeting-occ/:id/link': 'بعت رابط ميتنج', 'POST /api/meeting-occ/:id/cancel': 'لغى ميتنج', 'POST /api/meeting-occ/:id/join': 'أكد دخول ميتنج', 'PATCH /api/lectures/:id': { approve: 'اعتمد ملفات محاضرة', rate: 'قيّم محاضرة', uploaded: 'سجّل رفع محاضرة على Nerdio', price: 'عدّل سعر محاضرة', forward: 'طلب ملفات محاضرة على تليجرام', priority: 'غيّر أولوية محاضرة', excuse: 'استثنى محاضرة من التأخير', unexcuse: 'شال استثناء التأخير', exempt_q: 'أعفى محاضرة من النوتس', unexempt_q: 'لغى إعفاء النوتس', cancel: 'مسح محاضرة' },
  'POST /api/tickets': 'فتح تذكرة', 'PATCH /api/tickets/:id': { send_doctor: 'بعت سؤال للدكتور', set_reply: 'سجّل رد الدكتور', return: 'رجّع الرد لخدمة العملاء', deliver: 'سجّل إن الرد وصل للطالب', delete: 'مسح تذكرة', forward: 'طلب تذكرة على تليجرام', close: 'قفل مشكلة' },
  'PATCH /api/doctors/:id': 'عدّل تعاقد دكتور', 'POST /api/doctors/:id/queue': 'رتّب محاضرات دكتور', 'POST /api/doctors/:id/notes': 'كتب ملاحظة على دكتور', 'DELETE /api/notes/:id': 'مسح ملاحظة على دكتور',
  'PUT /api/checklist': 'حدّث مهام اليوم', 'PUT /api/reports': 'رفع التقرير اليومي', 'POST /api/subs': 'سجّل اشتراكات', 'POST /api/shift': 'كتب ملاحظة شيفت',
  'POST /api/penalties': 'سجّل قرار', 'PATCH /api/penalties/:id': { object: 'اعترض على قرار', approve: 'اعتمد قرار', reject: 'رفض قرار', reply: 'رد على اعتراض' },
  'POST /api/finance/:id/settle': 'قفل حساب', 'PATCH /api/settlements/:id': 'سجّل دفع حساب', 'POST /api/finance/:id/message': 'بعت إيصال أو رسالة حسابات', 'POST /api/settlements/:id/send': 'بعت كشف حساب على البوت',
  'POST /api/bonuses': 'ضاف بونص', 'POST /api/extra': 'ضاف مستحق إضافي', 'DELETE /api/penalties/:id': 'مسح قرار', 'DELETE /api/bonuses/:id': 'مسح بونص', 'DELETE /api/extra/:id': 'مسح مستحق إضافي',
  'DELETE /api/subs/:id': 'مسح تسجيل اشتراكات', 'DELETE /api/settlements/:id': 'لغى تقفيل حساب', 'DELETE /api/users/:id': 'مسح مستخدم', 'POST /api/reset': 'مسح كل بيانات التجربة',
  'PUT /api/rankings': 'عدّل الترتيب', 'POST /api/users': 'ضاف مستخدم', 'PATCH /api/users/:id': 'عدّل بيانات مستخدم', 'PUT /api/settings': 'غيّر الإعدادات', 'POST /api/backup': 'عمل نسخة احتياطية',
  'POST /api/universities': 'ضاف جامعة', 'PATCH /api/universities/:id': 'عدّل جامعة', 'DELETE /api/universities/:id': 'مسح جامعة', 'POST /api/batches': 'ضاف دفعة', 'PATCH /api/batches/:id': 'عدّل دفعة', 'POST /api/me/password': 'غيّر كلمة المرور', 'POST /api/impersonate-stop': 'رجع لحسابه',
};
const EVT = { login: 'سجّل دخول', impersonate: 'دخل على حساب', tg_link: 'ربط حسابه بالبوت', deliver: 'سلّم ملف محاضرة من البوت', ticket_send_doctor: 'بعت سؤال للدكتور من البوت', ticket_return: 'رجّع رد لخدمة العملاء من البوت', ticket_deliver: 'سجّل إن الرد وصل للطالب من البوت', ticket_bot_new: 'فتح تذكرة من البوت', ticket_bot_close: 'قفل مشكلة من البوت', transfer_confirm: 'أكد استلام التحويل', transfer_problem: 'بلّغ عن مشكلة في التحويل' };
const KEEP = ['item', 'done', 'amount', 'price', 'reason', 'kind', 'note', 'period', 'name', 'role', 'priority', 'position', 'month', 'type', 'body', 'text', 'video', 'q', 'active', 'salary', 'email'];
// v2.33 MCP: keys for Claude (platform owner only)
const MCP = require('./mcp');
// v2.39 how files look for students: public academy name, logo, Telegram contact, style (per academy, owner only)
const setK = (k, v) => (v == null || v === '' ? run('DELETE FROM settings WHERE key=?', k) : run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v)));
route('GET', '/api/file-identity', async ({ u }) => { needOwner(u); return { brand: setting('file_brand') || '', contact: setting('file_contact') || '', style: setting('file_style') || 'serene', styles: require('./htmlpdf').STYLES, logo: !!setting('file_logo'), internal: setting('brand') }; });
route('PUT', '/api/file-identity', async ({ u, body }) => { needOwner(u); if (body.brand !== undefined) setK('file_brand', str(body.brand, 80)); if (body.contact !== undefined) setK('file_contact', str(body.contact, 120)); if (body.style !== undefined) { if (!require('./htmlpdf').STYLES.includes(body.style)) fail(400, 'شكل غير معروف'); setK('file_style', body.style); } D.audit && D.audit(u.id, 'file_identity', { brand: body.brand, style: body.style }); return { ok: true }; });
route('POST', '/api/file-identity/logo', async ({ u, files }) => { needOwner(u); const f = files.logo || fail(400, 'اختار صورة اللوجو'); if (f.buf.length > 3e6) fail(400, 'الصورة أكبر من 3 ميجا');
  const ext = /png/.test(f.mime) ? 'png' : /jpe?g/.test(f.mime) ? 'jpg' : /webp/.test(f.mime) ? 'webp' : /svg/.test(f.mime) ? 'svg' : fail(400, 'اللوجو لازم PNG أو JPG أو WEBP أو SVG');
  if (ext === 'svg' && /<script|on\w+=/i.test(f.buf.toString())) fail(400, 'ملف SVG ده مش مسموح');
  const dir = require('node:path').join(D.DATA_DIR, 'brand'); require('node:fs').mkdirSync(dir, { recursive: true }); const fp = require('node:path').join(dir, `a${D.aid()}-logo-${Date.now()}.${ext}`); require('node:fs').writeFileSync(fp, f.buf);
  const old = setting('file_logo'); if (old && old !== fp) try { require('node:fs').unlinkSync(old); } catch { /* gone */ } setK('file_logo', fp); return { ok: true }; });
route('DELETE', '/api/file-identity/logo', async ({ u }) => { needOwner(u); const old = setting('file_logo'); if (old) try { require('node:fs').unlinkSync(old); } catch { /* gone */ } setK('file_logo', null); return { ok: true }; });
route('GET', '/api/file-identity/logo', async ({ u, res }) => { needOwner(u); const p = setting('file_logo'); if (!p || !require('node:fs').existsSync(p)) fail(404, 'مفيش لوجو'); const ext = p.split('.').pop(); res.writeHead(200, { 'content-type': { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' }[ext] || 'application/octet-stream', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" }); res.end(require('node:fs').readFileSync(p)); });
route('GET', '/api/file-identity/preview', async ({ u, res }) => { needOwner(u); const H = require('./htmlpdf'), AC = require('./autocoord'); if (!H.available()) fail(400, 'برنامج الـ PDF مش متسطب على السيرفر');
  const j = { title: 'Myocardial Infarction', intro_ar: 'دي معاينة لشكل ملفات الأكاديمية: الملخص، والأسئلة، والتجميعات، والجداول.', sections: [{ heading: 'Definition', text: 'Irreversible necrosis of heart muscle secondary to prolonged ischemia.', points: ['Atherosclerosis is the most common cause', 'Subendocardium is the most vulnerable zone'], focus_ar: 'ركزوا على الـ subendocardium.' }, { heading: 'Cardiac Markers', table: { head: ['Marker', 'Rises', 'Peaks'], rows: [['Troponin', '3-4 h', '24-48 h'], ['CK-MB', '4-6 h', '24 h']] } }], high_yield: ['Troponin is the most specific marker'], mcqs: [{ q: 'Most specific marker of MI?', options: ['Myoglobin', 'Troponin I', 'LDH', 'AST'], answer: 'B' }] };
  const b = await H.render(H.summaryHtml(j, { ...AC.brandOf(), title: j.title, chips: ['Cardiovascular', 'Pathology'], seed: String(Date.now()) })); res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="preview.pdf"' }); res.end(b); });
// v2.38 the AI key of this academy (ChatGPT or Claude), its model, monthly limit and spend; what is waiting when it stops
route('GET', '/api/ai/log', async ({ u, q }) => { needOwner(u); return require('./claude').callLog({ kind: q.kind || null }); });
// v2.52 «تكاليف الـAI» for the academy's admin (and the owner): totals only, never the key or the model
route('GET', '/api/ai-cost', async ({ u }) => {
  if (u.role !== 'admin') fail(403, 'للأدمن بس'); const x = require('./claude').usage(), d0 = L.dayStr(), m0 = d0.slice(0, 8) + '01', pm = new Date(Date.parse(m0 + 'T12:00:00Z') - 5 * 864e5).toISOString().slice(0, 8) + '01';
  const r2 = v => Math.round((Number(v) || 0) * 100) / 100, last = (one('SELECT SUM(cost) c FROM ai_usage WHERE day>=? AND day<?', pm, m0) || {}).c;
  return { month: { cost: r2(x.month.cost), calls: x.month.calls || 0 }, month_name: d0.slice(0, 7), today: r2((x.days.find(d => d.day === d0) || {}).cost), last_month: r2(last), days: x.days.map(d => ({ day: d.day, calls: d.calls || 0, cost: r2(d.cost) })) };
});
route('GET', '/api/ai/config', async ({ u }) => { needOwner(u); const CL = require('./claude'), AC = require('./autocoord'); return { ...CL.getConfig(), waiting: AC.waiting() }; });
route('PUT', '/api/ai/config', async ({ u, body }) => { needOwner(u); const CL = require('./claude'); try { const r = CL.setConfig(body || {}); D.audit && D.audit(u.id, 'ai_config', { model: body.model, budget: body.budget, key: body.key !== undefined ? 'changed' : undefined }); return { ...r, waiting: require('./autocoord').waiting() }; } catch (e) { fail(e.status || 400, e.message); } });
route('POST', '/api/ai/test', async ({ u }) => { needOwner(u); return require('./claude').test(); });
route('POST', '/api/ai/waiting/:action', async ({ u, p }) => { needOwner(u); try { return await require('./autocoord').aiWaitAction(u, p.action); } catch (e) { fail(e.status || 400, e.message); } });
route('GET', '/api/mcp/keys', async ({ u }) => { if (!u.owner_id) fail(403, 'للمالك بس'); const base = (process.env.PUBLIC_URL || '').replace(/\/$/, ''); return { base: base ? base + '/mcp' : null, keys: MCP.listKeys(u.owner_id) }; });
route('POST', '/api/mcp/keys', async ({ u, body }) => { if (!u.owner_id) fail(403, 'للمالك بس'); const key = MCP.createKey(u.owner_id, str(body.name, 60) || 'Claude', body.mode === 'write' ? 'write' : 'read'); const base = (process.env.PUBLIC_URL || '').replace(/\/$/, ''); return { key, url: base ? `${base}/mcp/${key}` : null, base: base ? base + '/mcp' : null }; }, { noAudit: true });
route('DELETE', '/api/mcp/keys/:id', async ({ u, p }) => { if (!u.owner_id) fail(403, 'للمالك بس'); if (!MCP.revokeKey(u.owner_id, int(p.id))) fail(404, 'مش موجود'); return { ok: true }; });
function logAction(req, u, r, pathname, p, body) {
  const imp = A.impFromReq(req), b = {};
  for (const k of KEEP) if (body[k] != null && body[k] !== '') b[k] = String(body[k]).slice(0, 120);
  audit(u.id, 'api', { k: `${r.method} ${r.pattern}`, a: body.action || null, id: p.id ? Number(p.id) : null, b }, imp && imp.id !== u.id ? imp.id : null);
}
function targetOf(k, id) {
  if (!id) return '';
  if (k.includes('/lectures/')) { const l = one('SELECT name FROM lectures WHERE id=?', id); return `محاضرة #${id}${l ? ' ' + l.name : ''}`; }
  if (k.includes('/tickets/')) return `تذكرة #${id}`;
  if (/\/(doctors|users|finance)\//.test(k)) { const x = one('SELECT name FROM users WHERE id=?', id); return x ? x.name : `#${id}`; }
  if (k.includes('/settlements/')) { const s = one('SELECT s.period, u.name FROM settlements s JOIN users u ON u.id=s.user_id WHERE s.id=?', id); return s ? `${s.name} · ${s.period}` : `تقفيل #${id}`; }
  if (k.includes('/batches/')) { const x = one('SELECT code FROM batches WHERE id=?', id); return x ? `دفعة ${x.code}` : ''; }
  if (k.includes('/penalties/')) { const x = one('SELECT u.name FROM penalties p JOIN users u ON u.id=p.user_id WHERE p.id=?', id); return x ? `قرار على ${x.name}` : ''; }
  return `#${id}`;
}
const FLD = { item: 'البند', done: 'خلّص', amount: 'المبلغ', price: 'السعر', reason: 'السبب', kind: 'النوع', note: 'ملاحظة', period: 'الفترة', name: 'الاسم', role: 'الدور', priority: 'الأولوية', position: 'المركز', month: 'الشهر', type: 'النوع', body: 'النص', text: 'النص', active: 'شغال', salary: 'المرتب', email: 'الإيميل' };
const VAL = { month: 'شهري', early: 'معجّل', question: 'سؤال', problem: 'مشكلة', true: 'آه', false: 'لأ', ...L.TYPES, ...ROLE_AR };
const auditVal = (k, v) => (k === 'priority' ? L.PRIORITY[v] ?? v : k === 'item' ? L.DAILY[v] || L.WEEKLY[v] || v : k === 'active' ? (String(v) === '1' ? 'آه' : 'لأ') : ['kind', 'type', 'role', 'done'].includes(k) ? VAL[v] ?? v : v);
route('GET', '/api/audit', async ({ u, q }) => {
  need(u, 'admin');
  const where = ['1=1'], args = [];
  if (int(q.user)) { where.push('(a.user_id=? OR a.as_admin=?)'); args.push(int(q.user), int(q.user)); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.day || '')) { const t0 = L.dayStart(Date.parse(q.day + 'T12:00:00Z')); where.push('a.at>=? AND a.at<?'); args.push(t0, t0 + L.DAY); }
  if (q.before) { where.push('a.id<?'); args.push(int(q.before)); }
  const rows = all(`SELECT a.*, u.name, u.role, ad.name admin_name FROM audit a LEFT JOIN users u ON u.id=a.user_id LEFT JOIN users ad ON ad.id=a.as_admin WHERE ${where.map(w => `(${w})`).join(' AND ')} ORDER BY a.id DESC LIMIT 150`, ...args);
  const out = rows.map(a => {
    const d = a.detail ? JSON.parse(a.detail) : {};
    let what, target = '', extra = '';
    if (a.action === 'api') { const v = ACT[d.k]; what = typeof v === 'object' ? v[d.a] || `${d.k} (${d.a})` : v || d.k; target = targetOf(d.k, d.id); extra = Object.entries(d.b || {}).filter(([k]) => FLD[k]).map(([k, v]) => `${FLD[k]}: ${auditVal(k, v)}`).join(' · '); }
    else if (a.action === 'profile_change') what = d.what || 'غيّر بياناته';
    else { what = EVT[a.action] || a.action; if (d.lecture) target = targetOf('/lectures/', d.lecture); else if (d.id && a.action.startsWith('ticket')) target = `تذكرة #${d.id}`; else if (d.as) target = (one('SELECT name FROM users WHERE id=?', d.as) || {}).name || ''; }
    return { id: a.id, at: a.at, user_id: a.user_id, name: a.name || '—', role: a.role, admin_name: a.admin_name, what, target, extra };
  });
  return { rows: out, more: rows.length === 150 ? rows.at(-1).id : null, users: all('SELECT id, name, role FROM users ORDER BY role, name') };
});
route('POST', '/api/nerdio/subs', async ({ u }) => { need(u, 'admin'); return require('./nerdio').subsSync({ force: true }); }); // v2.46.11 Nerdio subscribers per module now
route('POST', '/api/nerdio/sheet', async ({ u }) => { need(u, 'admin'); const c = await require('./nerdio').sheet({ fresh: true }); if (c && c.error && !c.rows.length) fail(502, c.error); return { at: c && c.at, courses: (c && c.rows || []).length, students: (c && c.rows || []).reduce((a, r) => a + r.students, 0) }; });
// v2.39 «فحص النظام»
route('GET', '/api/health', async ({ u }) => { need(u, 'admin'); const HL = require('./health'); return { last: HL.last(), log: HL.recent(Date.now() - 7 * 86400e3).slice(0, 80) }; });
route('POST', '/api/health/check', async ({ u }) => { need(u, 'admin'); const r = await require('./health').check({ fix: true }); return r; });
route('GET', '/api/settings', async ({ u }) => { need(u, 'admin'); return { ...Object.fromEntries(all("SELECT key,value FROM settings WHERE key NOT LIKE 'last_%' AND key NOT IN ('ai_key','nerdio_oauth','tgu_session') AND key NOT LIKE '%secret%' AND key NOT LIKE '%token%'").map(r => [r.key, r.value])), auto_pen: require('./autopen').rules(), auto_pen_kinds: require('./autopen').KINDS, weights: Object.fromEntries(Object.keys(L.DEF_W).map(r => [r, L.weights(r)])), weight_labels: L.W_LABELS }; });
const THEMES = ['navy', 'green', 'sky', 'grape', 'rose'];
const BOT_COMMANDS = [{ command: 'now', description: 'شغلك دلوقتي' }, { command: 'menu', description: 'كل اللي تقدر تعمله' }, { command: 'new', description: 'محاضرة جديدة (للمسؤول والمشرف)' }, { command: 'msg', description: 'ابعت رسالة' }, { command: 'tasks', description: 'المحاضرات المفتوحة (للدكتور)' }, { command: 'file', description: 'ابعتلي ملف محاضرة (للدكتور)' }, { command: 'cancel', description: 'إلغاء' }];
const ALERT_KEYS = ['q_rem_minutes', 'pause_remind_hours', 'doctor_q_every_minutes', 'doctor_q_escalate_hours', 'doctor_reply_alert_hours', 'remind_before_hours', 'upload_alert_minutes', 'send_alert_minutes', 'return_alert_minutes', 'deliver_alert_minutes', 'due_alert_minutes', 'sup_grace_minutes'];
route('PUT', '/api/settings', async ({ u, body }) => {
  need(u, 'admin');
  if (body.auto_pen !== undefined) { let v; try { v = require('./autopen').validate(body.auto_pen); } catch (e) { fail(400, e.message); } run("INSERT INTO settings(key,value) VALUES('auto_pen',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(v)); }
  if (body.weights && typeof body.weights === 'object') {
    const out = {};
    for (const role of Object.keys(L.DEF_W)) { const w = body.weights[role]; if (!w) continue; const o = {};
      for (const k of Object.keys(L.DEF_W[role])) { const v = Number(w[k] ?? 0); if (!(v >= 0)) fail(400, 'الأوزان لازم أرقام'); o[k] = v; }
      const sum = Object.values(o).reduce((a, b) => a + b, 0); if (Math.round(sum) !== 100) fail(400, `مجموع أوزان ${ROLE_AR[role]} لازم يبقى 100 (دلوقتي ${sum})`); out[role] = o; }
    run("INSERT INTO settings(key,value) VALUES('score_weights',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(out));
  }
  if (body.timing !== undefined || body.timing_users !== undefined) {
    const okHM = v => /^([01]?\d|2[0-4]):[0-5]\d$/.test(String(v || '')), clean = (o, roles) => { const out = {}; for (const [k, v] of Object.entries(o || {})) { if (roles && !roles.includes(k)) continue; const x = {};
      for (const f of ['start', 'end']) if (v[f] != null && v[f] !== '') { if (!okHM(v[f])) fail(400, 'المواعيد تتكتب كده: 10:00'); x[f] = String(v[f]).padStart(5, '0'); }
      for (const f of ['q', 'file', 'review']) if (v[f] != null && v[f] !== '') { const n = Number(L.toEn(v[f])); if (!(n > 0 && n <= 10080)) fail(400, 'المهلة بالدقايق (رقم أكبر من صفر)'); x[f] = n; }
      if (Object.keys(x).length) out[k] = x; } return out; };
    if (body.timing !== undefined) run("INSERT INTO settings(key,value) VALUES('timing',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(clean(body.timing, ['coordinator', 'supervisor', 'cs'])));
    if (body.timing_users !== undefined) run("INSERT INTO settings(key,value) VALUES('timing_users',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(clean(body.timing_users)));
  }
  if (body.score_level !== undefined) { if (!['very_easy', 'easy', 'medium', 'hard', 'very_hard'].includes(body.score_level)) fail(400, 'اختار الصعوبة'); run("INSERT INTO settings(key,value) VALUES('score_level',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", body.score_level); }
  for (const k of ALERT_KEYS) if (k in body) { const v = String(body[k]).trim(); if (v && !/^[\d.]+([,،\s]+[\d.]+)*$/.test(v)) fail(400, 'التنبيهات: اكتب أرقام بينها فاصلة، زي 6, 3, 1'); if (k === 'sup_grace_minutes' && !(Number(v) > 0)) fail(400, 'مهلة المشرف لازم رقم'); }
  for (const k of ALERT_KEYS) if (k in body && String(body[k]).trim() === '' && k !== 'sup_grace_minutes') run("INSERT INTO settings(key,value) VALUES(?,'0') ON CONFLICT(key) DO UPDATE SET value='0'", k);
  if (str(body.brand, 60)) D.core.prepare('UPDATE academies SET name=? WHERE id=?').run(str(body.brand, 60), D.aid());
  for (const [k, lo, hi] of [['pb_base', 0, 100], ['pb_step', 1, 100], ['pb_amount', 0, 1e6]]) if (k in body && body[k] !== '') { const n = Number(body[k]); if (!(n >= lo && n <= hi)) fail(400, 'أرقام البونص غلط'); run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(n)); }
  // v2.39 the new way of working (owner switches): questions file from doctors, batch-follower scores, the lecture guide, dollar rate
  // v2.40 first look before any work, who reviews the guide before the doctor
  if ('guide_review' in body) { if (!['follower', 'supervisor', 'both', 'none', 'two'].includes(body.guide_review)) fail(400, 'اختار مين يراجع'); run("INSERT INTO settings(key,value) VALUES('guide_review',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", body.guide_review); }
  // v2.50 «⏳ محاضرات منتظرة الموافقة»: on / off, and the supervisor's minutes before the other supervisors get it too
  if ('sv_on' in body) run("INSERT INTO settings(key,value) VALUES('sv_on',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", body.sv_on === false || body.sv_on === '0' || body.sv_on === 0 || body.sv_on === 'off' ? '0' : '1');
  if ('sv_wait_min' in body && body.sv_wait_min !== '' && body.sv_wait_min != null) { const n = int(body.sv_wait_min); if (!(n >= 5 && n <= 240)) fail(400, 'مهلة المشرف من 5 لـ 240 دقيقة'); run("INSERT INTO settings(key,value) VALUES('sv_wait_min',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(n)); }
  if ('guide_review_min' in body) { const n = int(body.guide_review_min); if (!(n >= 5 && n <= 1440)) fail(400, 'المهلة من 5 دقايق لـ 1440'); run("INSERT INTO settings(key,value) VALUES('guide_review_min',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(n)); }
  for (const k of ['q_required', 'coord_scores', 'guide_on', 'precheck_on', 'fol_fixed']) if (k in body) run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, body[k] === true || body[k] === '1' || body[k] === 'on' ? '1' : '0');
  if ('usd_egp' in body) { const n = Number(body.usd_egp); if (!(n > 1 && n < 1000)) fail(400, 'سعر الدولار غلط'); run("INSERT INTO settings(key,value) VALUES('usd_egp',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(n)); }
  if ('guide_big' in body) { const n = int(body.guide_big); if (!(n >= 10 && n <= 250)) fail(400, 'حد الملف الكبير من 10 لـ 250'); run("INSERT INTO settings(key,value) VALUES('guide_big',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(n)); }
  if ('pb_sup' in body) run("INSERT INTO settings(key,value) VALUES('pb_sup',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", body.pb_sup === '1' ? '1' : '0');
  if ('pb_on' in body) run("INSERT INTO settings(key,value) VALUES('pb_on',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", body.pb_on === '1' || body.pb_on === true || body.pb_on === 'on' ? '1' : '0');
  if ('dhikr_minutes' in body) { const n = int(body.dhikr_minutes); if (!(n >= 0 && n <= 600)) fail(400, 'المدة غلط'); run("INSERT INTO settings(key,value) VALUES('dhikr_minutes',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(n)); }
  if ('theme' in body) { if (!THEMES.includes(body.theme)) fail(400, 'اللون غلط'); run("INSERT INTO settings(key,value) VALUES('theme',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", body.theme); }
  if ('meet_grace_minutes' in body && body.meet_grace_minutes !== '') { const n = int(body.meet_grace_minutes); if (!(n >= 0 && n <= 60)) fail(400, 'مهلة الميتنج غلط'); run("INSERT INTO settings(key,value) VALUES('meet_grace_minutes',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(n)); }
  if (body.rank_shift && typeof body.rank_shift === 'object') { const o = {}; for (const r of ['doctor', 'coordinator', 'supervisor']) { const x = body.rank_shift[r] || {}; o[r] = { shift: Math.max(0, Math.min(500, int(x.shift) || 0)), extra: Math.max(0, Math.min(5000, int(x.extra) || 0)) }; } run("INSERT INTO settings(key,value) VALUES('rank_shift',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(o)); }
  for (const k of ['checklist_deadline', 'q_rem_from', 'q_rem_to']) if (k in body && /^([01]\d|2[0-3]):[0-5]\d$/.test(body[k] || '')) run("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", k, body[k]);
  for (const [k, lo, hi] of [['cs_remind_hours', 1, 48], ['cs_autoclose_hours', 2, 168], ['issue_sla_hours', 1, 168]]) if (k in body && body[k] !== '') { const n = int(body[k]); if (!(n >= lo && n <= hi)) fail(400, 'رقم غلط'); run("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", k, String(n)); }
  if ('meet_morning_time' in body && /^([01]\d|2[0-3]):[0-5]\d$/.test(body.meet_morning_time || '')) run("INSERT INTO settings(key,value) VALUES('meet_morning_time',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", body.meet_morning_time);
  for (const k of ['deadline_hours', 'upload_minutes', 'coord_reply_minutes', 'cs_reply_minutes', 'exam_alert_days', 'report_time', 'backup_time', ...ALERT_KEYS])
    if (k in body && String(body[k]).trim() !== '') run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(body[k]).trim().slice(0, 60));
  return { ok: true };
});
/* ---------------- academies (platform owners only) ---------------- */
const needOwner = u => { if (!u.owner_id) fail(403, 'مالك المنصة بس'); };
// v2.52 «كارت تعريف» of each academy (the owner's only): its real name, public Telegram link, its Telegram account, its Nerdio account and that account's phone.
//   Through Claude (MCP) the phone shows only its last 3 digits.
let cardCol = false; const cardEnsure = () => { if (cardCol) return; try { D.core.exec('ALTER TABLE academies ADD COLUMN card TEXT'); } catch { /* there */ } cardCol = true; };
const CARD_K = ['real_name', 'tg_public', 'tg_account', 'nerdio_name', 'nerdio_phone'];
const cardOf = (a, mcp) => { let c = {}; try { c = JSON.parse(a.card || '{}') || {}; } catch { /* */ } const out = {}; for (const k of CARD_K) out[k] = c[k] || null; if (out.nerdio_phone && mcp) out.nerdio_phone = '…' + String(out.nerdio_phone).replace(/\D+/g, '').slice(-3); return out; };
route('PUT', '/api/academies/:id/card', async ({ u, p, body, req }) => {
  needOwner(u); cardEnsure(); const a = D.academy(int(p.id)) || fail(404, 'الأكاديمية مش موجودة'); let c = {}; try { c = JSON.parse(a.card || '{}') || {}; } catch { /* */ }
  const mcp = req && req.socket && req.socket.remoteAddress === 'mcp';
  for (const k of CARD_K) if (k in body) { if (k === 'nerdio_phone' && mcp) fail(400, 'رقم التليفون بيتكتب من الداشبورد بس'); const v = str(body[k], k === 'tg_public' ? 300 : 120); c[k] = v || null; }
  if (c.tg_public && !/^(https?:\/\/)?(t\.me|telegram\.me)\//i.test(c.tg_public) && !/^@?[\w]{4,}$/.test(c.tg_public)) fail(400, 'رابط التليجرام لازم يبقى t.me/… أو @اسم');
  if (c.nerdio_phone && !/^[+\d][\d\s\-]{6,20}$/.test(c.nerdio_phone)) fail(400, 'رقم التليفون مش مظبوط');
  D.core.prepare('UPDATE academies SET card=? WHERE id=?').run(JSON.stringify(c), a.id); return { ok: true, card: cardOf({ card: JSON.stringify(c) }, mcp) };
});
route('GET', '/api/academies', async ({ u, req }) => {
  needOwner(u); cardEnsure(); const mcp = !!(req && req.socket && req.socket.remoteAddress === 'mcp');
  return D.academies(true).map(a => ({ id: a.id, name: a.name, active: a.active, created_at: a.created_at, current: a.id === D.aid(), bot: a.bot_username || null, card: cardOf(a, mcp),
    ...D.withAcademy(a.id, () => ({ theme: setting('theme') || 'navy', edit_mode: ['auto', 'manual', 'both'].includes(setting('file_edit_mode')) ? setting('file_edit_mode') : 'auto', users: one("SELECT COUNT(*) n FROM users WHERE active=1 AND owner_id IS NULL").n, managers: all("SELECT name, email FROM users WHERE role='admin' AND owner_id IS NULL AND active=1"), batches: one('SELECT COUNT(*) n FROM batches').n, lectures: one('SELECT COUNT(*) n FROM lectures').n })) }));
});
route('POST', '/api/academies', async ({ u, body }) => {
  needOwner(u);
  const name = str(body.name, 60) || fail(400, 'اكتب اسم الأكاديمية');
  if (D.academies(true).some(a => a.name.toLowerCase() === name.toLowerCase())) fail(400, 'فيه أكاديمية بنفس الاسم');
  const m = body.manager_email ? { name: req1(str(body.manager_name, 100), 'اسم المدير'), email: str(body.manager_email, 200).toLowerCase(), pass: String(body.manager_password || '') } : null;
  if (m) { if (m.pass.length < 8) fail(400, 'كلمة سر المدير لازم 8 حروف على الأقل'); if (D.emailOwner(m.email)) fail(400, 'إيميل المدير مستخدم قبل كده'); }
  if (body.theme && !THEMES.includes(body.theme)) fail(400, 'اللون غلط');
  const id = D.createAcademy(name);
  const code = D.withAcademy(id, () => {
    if (body.theme) run("INSERT INTO settings(key,value) VALUES('theme',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", body.theme);
    D.ensureOwner(u.owner_id);
    if (!m) return null;
    const lc = A.linkCode(); run("INSERT INTO users(name,email,pass,role,link_code,created_at) VALUES(?,?,?,'admin',?,?)", m.name, m.email, A.hash(m.pass), lc, Date.now()); return lc;
  });
  return { id, manager_link_code: code };
});
route('PATCH', '/api/academies/:id', async ({ u, body, p }) => {
  needOwner(u); const a = D.academy(int(p.id)) || fail(404, 'مش موجود');
  if ('name' in body) { const n = str(body.name, 60) || fail(400, 'اكتب الاسم'); D.core.prepare('UPDATE academies SET name=? WHERE id=?').run(n, a.id); }
  if ('active' in body) { const on = int(body.active) ? 1 : 0; if (!on && D.academies().filter(x => x.id !== a.id).length === 0) fail(400, 'لازم تفضل أكاديمية واحدة شغالة على الأقل'); D.core.prepare('UPDATE academies SET active=? WHERE id=?').run(on, a.id); }
  if ('bot_token' in body) await setAcademyBot(a, String(body.bot_token || '').trim());
  if ('theme' in body) { if (!THEMES.includes(body.theme)) fail(400, 'اللون غلط'); D.withAcademy(a.id, () => run("INSERT INTO settings(key,value) VALUES('theme',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", body.theme)); }
  // v2.50 how the academy's files are edited before the doctor (platform owner only)
  if ('edit_mode' in body) { if (!['auto', 'manual', 'both'].includes(body.edit_mode)) fail(400, 'اختار: تلقائي أو يدوي أو الاتنين'); D.withAcademy(a.id, () => run("INSERT INTO settings(key,value) VALUES('file_edit_mode',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", body.edit_mode)); D.audit && D.audit(u.id, 'academy_edit_mode', { academy: a.id, mode: body.edit_mode }); }
  return { ok: true };
});
// connect an academy to its own Telegram bot (or back to the main bot when token is empty)
async function setAcademyBot(a, token) {
  const tg = (tok, m, b) => fetch(`${bot.TG}/bot${tok}/${m}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json()).catch(() => ({ ok: false, description: 'مقدرناش نوصل لتليجرام' }));
  if (!token) {
    if (a.bot_token) await tg(a.bot_token, 'deleteWebhook', {});
    D.core.prepare('UPDATE academies SET bot_token=NULL, bot_username=NULL, bot_secret=NULL WHERE id=?').run(a.id); return;
  }
  if (!/^\d+:[A-Za-z0-9_-]{30,}$/.test(token)) fail(400, 'التوكن شكله غلط. انسخه زي ما هو من @BotFather');
  if (token === process.env.BOT_TOKEN || D.academies(true).some(x => x.id !== a.id && x.bot_token === token)) fail(400, 'البوت ده مستخدم لأكاديمية تانية');
  const me = await tg(token, 'getMe'); if (!me.ok) fail(400, 'التوكن مش شغال: ' + (me.description || ''));
  const base = (process.env.PUBLIC_URL || '').replace(/\/$/, ''); if (!base) fail(400, 'PUBLIC_URL مش متظبط في .env على السيرفر');
  const secret = require('node:crypto').randomBytes(24).toString('hex');
  const wh = await tg(token, 'setWebhook', { url: `${base}/tg/a${a.id}/${secret}`, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
  if (!wh.ok) fail(400, 'تليجرام رفض ربط البوت: ' + (wh.description || ''));
  await tg(token, 'setMyCommands', { commands: BOT_COMMANDS });
  D.core.prepare('UPDATE academies SET bot_token=?, bot_username=?, bot_secret=? WHERE id=?').run(token, me.result.username, secret, a.id);
}
/* ---------------- subjects + who teaches them (ranked) ---------------- */
const STAFF = u => ['admin', 'supervisor'].includes(u.role);
const LV = v => (v in L.LEVELS ? v : fail(400, 'المستوى غلط'));
route('GET', '/api/subjects', async ({ u }) => {
  const subs = all('SELECT * FROM subjects ORDER BY active DESC, name');
  if (u.role === 'doctor') { const mine = Object.fromEntries(all('SELECT subject_id, level, status, by_staff FROM doctor_subjects WHERE doctor_id=?', u.id).map(x => [x.subject_id, { subject_id: x.subject_id, status: x.status, level: x.by_staff ? null : x.level }])); return { levels: L.LEVELS, subjects: subs.filter(x => x.active).map(x => ({ id: x.id, name: x.name, mine: mine[x.id] || null })) }; }
  const ds = all("SELECT ds.*, COALESCE(ds.staff_level, ds.level) eff, u.name FROM doctor_subjects ds JOIN users u ON u.id=ds.doctor_id WHERE u.active=1 ORDER BY ds.status='approved' DESC, COALESCE(ds.rank, 999), u.name");
  return { levels: L.LEVELS, can_edit: STAFF(u), subjects: subs.map(x => ({ ...x, doctors: ds.filter(d => d.subject_id === x.id) })) };
});
route('POST', '/api/subjects', async ({ u, body }) => { if (!STAFF(u)) fail(403, 'مش مسموح'); const n = str(body.name, 80) || fail(400, 'اكتب اسم المادة'); if (one('SELECT 1 FROM subjects WHERE name=? COLLATE NOCASE', n)) fail(400, 'المادة موجودة');
  { const sim = require('./subjmerge').similar(n); if (sim.length && !(body.force === true || body.force === '1')) { const e = new HttpError(409, `⚠️ فيه مادة اسمها شبهها: ${sim.map(x => '«' + x.name + '»').join('، ')}. اختارها بدل ما تضيف واحدة جديدة. لو دي مادة مختلفة فعلًا، كمّل.`); e.warn = true; throw e; } } return { id: Number(run('INSERT INTO subjects(name,created_at) VALUES(?,?)', n, Date.now()).lastInsertRowid) }; });
route('GET', '/api/subjects/similar', async ({ u }) => { if (!STAFF(u)) fail(403, 'مش مسموح'); return { groups: require('./subjmerge').groups() }; }); // v2.46.11
route('POST', '/api/subjects/merge', async ({ u, body }) => { if (!['admin', 'supervisor'].includes(u.role)) fail(403, 'الأدمن أو المشرف بس'); try { return require('./subjmerge').merge(u, body.keep, body.drop); } catch (e) { fail(e.status || 400, e.message); } });
route('PATCH', '/api/subjects/:id', async ({ u, p, body }) => {
  if (!STAFF(u)) fail(403, 'مش مسموح'); const sid = int(p.id); one('SELECT 1 FROM subjects WHERE id=?', sid) || fail(404, 'مش موجودة');
  if (str(body.name, 80)) { if (one('SELECT 1 FROM subjects WHERE name=? COLLATE NOCASE AND id!=?', str(body.name, 80), sid)) fail(400, 'فيه مادة بنفس الاسم'); run('UPDATE subjects SET name=? WHERE id=?', str(body.name, 80), sid); }
  if ('active' in body) run('UPDATE subjects SET active=? WHERE id=?', int(body.active) ? 1 : 0, sid);
  if (Array.isArray(body.order)) body.order.map(Number).forEach((did, i) => run("UPDATE doctor_subjects SET rank=? WHERE subject_id=? AND doctor_id=? AND status='approved'", i + 1, sid, did));
  return { ok: true };
});
// staff: approve / reject / add a doctor to a subject
route('PUT', '/api/subjects/:id/doctors/:did', async ({ u, p, body }) => {
  if (!STAFF(u)) fail(403, 'مش مسموح'); const sid = int(p.id), did = int(p.did);
  one("SELECT 1 FROM users WHERE id=? AND role='doctor'", did) || fail(404, 'الدكتور مش موجود'); one('SELECT 1 FROM subjects WHERE id=?', sid) || fail(404, 'المادة مش موجودة');
  const st = ['approved', 'rejected', 'removed'].includes(body.status) ? body.status : 'approved', n = Date.now();
  if (st === 'removed') { run('DELETE FROM doctor_subjects WHERE doctor_id=? AND subject_id=?', did, sid); return { ok: true }; }
  const ex = one('SELECT * FROM doctor_subjects WHERE doctor_id=? AND subject_id=?', did, sid), slv = body.level ? LV(body.level) : ex ? ex.staff_level : null;
  const rank = st === 'approved' ? (ex && ex.rank) || (one("SELECT COALESCE(MAX(rank),0)+1 r FROM doctor_subjects WHERE subject_id=? AND status='approved'", sid).r) : null;
  // the team's level goes to staff_level only; the doctor's own claim (level) is never overwritten
  run('INSERT INTO doctor_subjects(doctor_id,subject_id,level,staff_level,by_staff,status,rank,created_at,decided_by,decided_at) VALUES(?,?,?,?,1,?,?,?,?,?) ON CONFLICT(doctor_id,subject_id) DO UPDATE SET staff_level=excluded.staff_level, status=excluded.status, rank=excluded.rank, decided_by=excluded.decided_by, decided_at=excluded.decided_at', did, sid, slv || 'good', slv, st, rank, n, u.id, n);
  const d = one('SELECT tg_id FROM users WHERE id=?', did), sn = one('SELECT name FROM subjects WHERE id=?', sid).name;
  if (d && d.tg_id && (!ex || ex.status !== st)) bot.send(d.tg_id, st === 'approved' ? `✅ اتوافق على مادة ${sn} ليك.` : `❌ مادة ${sn} ماتوافقش عليها دلوقتي.`).catch(() => {});
  return { ok: true };
});
// v2.25 the team's own rating of a doctor in a subject (hidden from the doctor); empty = go by what he said
route('PATCH', '/api/subjects/:id/doctors/:did', async ({ u, p, body }) => {
  if (!STAFF(u)) fail(403, 'مش مسموح'); const sid = int(p.id), did = int(p.did);
  one('SELECT 1 FROM doctor_subjects WHERE doctor_id=? AND subject_id=?', did, sid) || fail(404, 'الدكتور مش في المادة دي');
  const v = body.staff_level ? LV(body.staff_level) : null;
  run('UPDATE doctor_subjects SET staff_level=? WHERE doctor_id=? AND subject_id=?', v, did, sid); audit(u.id, 'subject_staff_level', { sid, did, v });
  return { ok: true };
});
// doctor: the subjects I teach (from the list only)
route('POST', '/api/my-subjects', async ({ u, body }) => {
  need(u, 'doctor'); const sid = int(body.subject_id); one('SELECT 1 FROM subjects WHERE id=? AND active=1', sid) || fail(400, 'اختار مادة من القايمة');
  const lvl = LV(body.level), ex = one('SELECT * FROM doctor_subjects WHERE doctor_id=? AND subject_id=?', u.id, sid);
  if (ex && ex.level === lvl && !ex.by_staff && ex.status !== 'rejected') return { ok: true };
  if (ex && ex.status === 'approved') { run('UPDATE doctor_subjects SET level=?, by_staff=0 WHERE doctor_id=? AND subject_id=?', lvl, u.id, sid); return { ok: true }; } // already approved: just his own claim changes
  run("INSERT INTO doctor_subjects(doctor_id,subject_id,level,status,created_at) VALUES(?,?,?,'pending',?) ON CONFLICT(doctor_id,subject_id) DO UPDATE SET level=excluded.level, by_staff=0, status='pending', rank=NULL", u.id, sid, lvl, Date.now());
  return { ok: true, pending: true };
});
// v2.46.8 a subject that isn't on the list: the doctor asks for it, the supervisor / admin approves (it's added and he's on it)
route('GET', '/api/my-rate', async ({ u }) => { need(u, 'doctor'); return require('./ratereq').mine(u); }); // v2.46.8 «طلب تعديل الريت»
route('POST', '/api/my-rate', async ({ u, body }) => { need(u, 'doctor'); try { return await require('./ratereq').create(u, body.cap, body.reason); } catch (e) { fail(e.status || 400, e.message); } });
route('GET', '/api/rate-requests', async ({ u }) => { if (!['admin', 'supervisor'].includes(u.role)) fail(403, 'مش مسموح'); return require('./ratereq').pending(); });
route('POST', '/api/rate-requests/:id', async ({ u, p, body }) => { try { return await require('./ratereq').decide(u, int(p.id), body.ok === true || body.ok === '1'); } catch (e) { fail(e.status || 400, e.message); } });
route('POST', '/api/my-subjects/new', async ({ u, body }) => { need(u, 'doctor'); try { return await require('./subjreq').create(u, body.name, LV(body.level || 'good')); } catch (e) { fail(e.status || 400, e.message); } });
route('GET', '/api/my-subjects/requests', async ({ u }) => { need(u, 'doctor'); return require('./subjreq').mine(u); });
route('POST', '/api/subject-requests/:id', async ({ u, p, body }) => { try { return await require('./subjreq').decide(u, int(p.id), body.ok === true || body.ok === '1'); } catch (e) { fail(e.status || 400, e.message); } });
route('GET', '/api/subject-requests', async ({ u }) => { if (!['admin', 'supervisor'].includes(u.role)) fail(403, 'مش مسموح'); return require('./subjreq').pending(); });
route('DELETE', '/api/my-subjects/:sid', async ({ u, p }) => { need(u, 'doctor'); run('DELETE FROM doctor_subjects WHERE doctor_id=? AND subject_id=?', u.id, int(p.sid)); return { ok: true }; });
// who should take a lecture of this subject: ranked + availability
route('GET', '/api/subjects/:id/candidates', async ({ u, p, q }) => {
  if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح');
  const bid = int(q.batch_id); let rows, src = 'subject';
  // v2.47 one order everywhere: the batch's own list («👨‍⚕️ الدكاترة لكل مادة») first, then the subject's general order — the same as the leaders' files and the team bot
  if (bid && canBatch(u, bid)) { const AC = require('./autocoord'); AC.ensure(); const c = AC.candidates(bid, int(p.id)), lv = id => (one('SELECT COALESCE(staff_level, level) l FROM doctor_subjects WHERE doctor_id=? AND subject_id=?', id, int(p.id)) || {}).l || null;
    rows = (c.main ? [c.main, ...c.rest] : []).map(x => ({ id: x.id, name: x.name, level: lv(x.id), rank: null, tg_id: (one('SELECT tg_id FROM users WHERE id=?', x.id) || {}).tg_id, role: x.role })); if (one('SELECT 1 x FROM batch_doctors WHERE batch_id=? AND subject_id=?', bid, int(p.id))) src = 'batch'; }
  if (!rows) rows = all("SELECT ds.doctor_id id, COALESCE(ds.staff_level, ds.level) level, ds.rank, u.name, u.tg_id FROM doctor_subjects ds JOIN users u ON u.id=ds.doctor_id WHERE ds.subject_id=? AND ds.status='approved' AND u.active=1 ORDER BY COALESCE(ds.rank, 999), u.name", int(p.id));
  const out = rows.map(r => { const a = L.docAvail(r.id); return { id: r.id, name: r.name, level: r.level, rank: r.rank, linked: !!r.tg_id, suspended: !!a.suspended, today: a.today, left: Math.max(0, a.cap - a.today), ...(u.owner_id ? { cap: a.cap } : {}), late: a.late, open: a.open, leave: a.leave ? { to: a.leave.to_day, reason: a.leave.reason } : null, reduced: a.reduced ? { to: a.reduced.to_day, ...(u.owner_id ? { cap: a.cap } : {}) } : null, free: !a.leave && !a.full && !a.suspended, role: r.role || null }; });
  // v2.47 the suggestion is the one you set (the main), unless he can't today → the next one in YOUR order
  const best = out.find(x => x.free) || null;
  return { doctors: out, suggested: best && best.id, src };
});

/* ---------------- leave / fewer lectures requests ---------------- */
const dayOk = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
// approvers: supervisors of the batches the doctor teaches (fallback: academy admins)
function leaveApprovers(did) {
  const sups = all("SELECT DISTINCT u.id, u.name, u.tg_id FROM lectures l JOIN batches b ON b.id=l.batch_id JOIN users u ON u.id=b.supervisor_id WHERE l.doctor_id=? AND u.active=1 AND (l.sent_at>? OR l.video_at IS NULL)", did, Date.now() - 60 * L.DAY);
  return sups.length ? sups : all("SELECT id, name, tg_id FROM users WHERE role='admin' AND active=1");
}
const canDecideLeave = (u, r) => u.role === 'admin' || (u.role === 'supervisor' && leaveApprovers(r.doctor_id).some(x => x.id === u.id));
const leaveText = r => `${r.kind === 'leave' ? 'إجازة' : `تقليل لـ ${r.cap} محاضرات في اليوم`} ${r.from_day === r.to_day ? `يوم ${r.from_day}` : `من ${r.from_day} لـ ${r.to_day}`}`;
route('GET', '/api/leaves', async ({ u }) => {
  const rows = all('SELECT r.*, u.name doctor, d.name decided_name FROM leave_requests r JOIN users u ON u.id=r.doctor_id LEFT JOIN users d ON d.id=r.decided_by ORDER BY r.status=\'pending\' DESC, r.id DESC LIMIT 200');
  if (u.role === 'doctor') return { rows: rows.filter(r => r.doctor_id === u.id) };
  if (!['admin', 'supervisor'].includes(u.role)) fail(403, 'مش مسموح');
  return { rows: rows.filter(r => u.role === 'admin' || canDecideLeave(u, r)).map(r => ({ ...r, can_decide: r.status === 'pending' && canDecideLeave(u, r) })) };
});
async function newLeave(u, body) {
  const kind = body.kind === 'reduce' ? 'reduce' : 'leave', from = String(body.from_day || ''), to = String(body.to_day || body.from_day || '');
  if (!dayOk(from) || !dayOk(to) || to < from) fail(400, 'التواريخ غلط'); if (to < L.dayStr()) fail(400, 'التاريخ فات');
  const cap = kind === 'reduce' ? int(body.cap) : null; if (kind === 'reduce' && !(cap >= 0)) fail(400, 'اكتب عدد المحاضرات في اليوم');
  const id = Number(run('INSERT INTO leave_requests(doctor_id,kind,from_day,to_day,cap,reason,created_at) VALUES(?,?,?,?,?,?,?)', u.id, kind, from, to, cap, str(body.reason, 300), Date.now()).lastInsertRowid);
  const r = one('SELECT * FROM leave_requests WHERE id=?', id), base = (one('SELECT capacity FROM doctors WHERE user_id=?', u.id) || {}).capacity;
  for (const a of leaveApprovers(u.id)) if (a.tg_id) { const m = await bot.send(a.tg_id, `🗓️ طلب من ${u.name}:\n${leaveText(r)}${kind === 'reduce' ? ` (المتفق عليه ${base})` : ''}${r.reason ? `\nالسبب: ${r.reason}` : ''}`, { reply_markup: { inline_keyboard: [[{ text: '✅ موافق', callback_data: `lv:${id}:a` }, { text: '❌ رفض', callback_data: `lv:${id}:r` }], [{ text: '✏️ عدّل ووافق', callback_data: `lv:${id}:e` }]] } }); if (m) run('INSERT INTO leave_msgs(req_id,chat,msg_id) VALUES(?,?,?)', id, String(a.tg_id), m.message_id); }
  return { id };
}
async function decideLeave(u, id, body) {
  const r = one('SELECT * FROM leave_requests WHERE id=?', id) || fail(404, 'الطلب مش موجود'); if (r.status !== 'pending') fail(400, 'الطلب اتاخد فيه قرار قبل كده');
  if (!canDecideLeave(u, r)) fail(403, 'مش مسموح');
  const act = body.act; let note = str(body.note, 300);
  if (act === 'reject') { run("UPDATE leave_requests SET status='rejected', note=?, decided_by=?, decided_at=? WHERE id=?", note, u.id, Date.now(), id); }
  else if (act === 'approve') {
    const from = body.from_day || r.from_day, to = body.to_day || r.to_day, cap = r.kind === 'reduce' ? (int(body.cap) ?? r.cap) : null;
    if (!dayOk(from) || !dayOk(to) || to < from) fail(400, 'التواريخ غلط'); if (r.kind === 'reduce' && !(cap >= 0)) fail(400, 'العدد غلط');
    const changed = from !== r.from_day || to !== r.to_day || cap !== r.cap;
    run("UPDATE leave_requests SET status='approved', from_day=?, to_day=?, cap=?, note=?, orig=?, decided_by=?, decided_at=? WHERE id=?", from, to, cap, note, changed ? JSON.stringify({ from_day: r.from_day, to_day: r.to_day, cap: r.cap }) : null, u.id, Date.now(), id);
  } else fail(400, 'قرار غلط');
  const x = one('SELECT * FROM leave_requests WHERE id=?', id), d = one('SELECT tg_id FROM users WHERE id=?', r.doctor_id);
  const txt = x.status === 'approved' ? `✅ ${x.orig ? 'اتوافق بعد تعديل' : 'اتوافق على'} طلبك: ${leaveText(x)}${x.orig ? `\n(إنت كنت طالب: ${leaveText({ ...r })})` : ''}` : `❌ طلبك (${leaveText(r)}) اترفض`;
  if (d && d.tg_id) await bot.send(d.tg_id, `${txt}${x.note ? `\nملاحظة ${u.name}: ${x.note}` : ''}`);
  for (const m of all('SELECT * FROM leave_msgs WHERE req_id=?', id)) bot.call('editMessageReplyMarkup', { chat_id: m.chat, message_id: m.msg_id, reply_markup: { inline_keyboard: [[{ text: `${x.status === 'approved' ? '✅ اتوافق' : '❌ اترفض'} · ${u.name}`, callback_data: 'noop' }]] } }).catch(() => {});
  return { ok: true, status: x.status };
}
route('POST', '/api/leaves', async ({ u, body }) => { need(u, 'doctor'); return newLeave(u, body); });
route('POST', '/api/leaves/:id', async ({ u, p, body }) => decideLeave(u, int(p.id), body));
route('DELETE', '/api/leaves/:id', async ({ u, p }) => { need(u, 'doctor'); const r = one("SELECT * FROM leave_requests WHERE id=? AND doctor_id=? AND status='pending'", int(p.id), u.id) || fail(400, 'مينفعش تلغيه'); run("UPDATE leave_requests SET status='cancelled' WHERE id=?", r.id); return { ok: true }; });
ACT_.leave = { newLeave, decideLeave, leaveText };

/* ---------------- المشرف العام (platform owners only) ---------------- */
const OV = () => { const o = require('./overseer'); o.ensureTables(); return o; };
route('GET', '/api/overseer', async ({ u, q }) => {
  needOwner(u); OV();
  const rid = int(q.report) || (one('SELECT MAX(id) id FROM ov_reports') || {}).id;
  const rep = rid ? one('SELECT * FROM ov_reports WHERE id=?', rid) : null;
  return { ai: require('./claude').enabled(), times: { night: setting('ov_night_time') || '23:00', noon: setting('ov_noon_time') || '11:00' }, digest: { times: setting('dg_times') ?? '10:00,16:00,22:00,04:00', silent: setting('dg_silent') ?? '04:00', roles: (setting('dg_roles') ?? 'doctor,coordinator,supervisor,cs,admin').split(',').filter(Boolean) },
    report: rep, reports: all('SELECT id, slot, at, ai FROM ov_reports ORDER BY id DESC LIMIT 40'),
    msgs: rep ? all('SELECT m.*, u.name sup_name, u.tg_id IS NOT NULL linked FROM ov_msgs m JOIN users u ON u.id=m.sup_id WHERE report_id=?', rep.id) : [],
    open: all('SELECT * FROM ov_issues WHERE resolved_at IS NULL ORDER BY sev DESC, first_seen'),
    suggestions: all("SELECT s.*, u.name, u.role FROM ov_suggestions s JOIN users u ON u.id=s.user_id ORDER BY s.status='pending' DESC, s.id DESC LIMIT 60") };
});
route('POST', '/api/overseer/run', async ({ u, body }) => { needOwner(u); const r = await OV().report('now', { deliver: false, ai: !!(body && body.ai) }); return { id: r.id, open: r.open, ai: r.ai }; });
route('POST', '/api/overseer/suggestions/:id', async ({ u, p, body }) => { needOwner(u); const r = await OV().decide(u, int(p.id), ['a', 'w', 'i'].includes(body.act) ? body.act : fail(400, 'قرار غلط'), body.amount != null && body.amount !== '' ? Number(body.amount) : undefined); if (r.error) fail(400, r.error); return r; });
route('POST', '/api/overseer/msgs/:id/send', async ({ u, p }) => { needOwner(u); const r = await OV().sendSupMsg(int(p.id)); if (r.error) fail(400, r.error); return r; });
route('POST', '/api/overseer/ask', async ({ u, body }) => { needOwner(u); if (!require('./claude').enabled()) fail(400, 'محتاج مفتاح الـ AI على السيرفر (Claude أو ChatGPT)'); const q = str(body.q, 800) || fail(400, 'اكتب السؤال'); return { answer: (await OV().ask(q)) || 'معرفتش أجاوب دلوقتي، جرّب تاني.' }; });
route('PUT', '/api/overseer/times', async ({ u, body }) => {
  needOwner(u);
  for (const [k, key] of [['night', 'ov_night_time'], ['noon', 'ov_noon_time']]) if (k in body) { const v = String(body[k] || 'off'); if (v !== 'off' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) fail(400, 'الوقت غلط'); run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, v); }
  return { ok: true };
});
// more than one manager for an academy (only the platform owner adds them)
route('POST', '/api/academies/:id/managers', async ({ u, p, body }) => {
  needOwner(u); const a = D.academy(int(p.id)) || fail(404, 'مش موجود');
  const name = req1(str(body.name, 100), 'الاسم'), email = (str(body.email, 200) || fail(400, 'اكتب الإيميل')).toLowerCase(), pass = String(body.password || '');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, 'الإيميل شكله غلط'); if (pass.length < 8) fail(400, 'كلمة السر لازم 8 حروف على الأقل');
  if (D.emailOwner(email)) fail(400, 'الإيميل ده مستخدم قبل كده');
  const code = A.linkCode();
  D.withAcademy(a.id, () => run("INSERT INTO users(name,email,pass,role,link_code,created_at) VALUES(?,?,?,'admin',?,?)", name, email, A.hash(pass), code, Date.now()));
  return { ok: true, link_code: code };
});
route('PUT', '/api/overseer/digest', async ({ u, body }) => {
  needOwner(u);
  const times = String(body.times || '').split(/[,،\s]+/).filter(Boolean); if (times.some(t => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t))) fail(400, 'المواعيد لازم بالشكل 10:00');
  const silent = String(body.silent || '').split(/[,،\s]+/).filter(Boolean); if (silent.some(t => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t))) fail(400, 'المواعيد الصامتة لازم بالشكل 04:00');
  const roles = (Array.isArray(body.roles) ? body.roles : []).filter(r => ['doctor', 'coordinator', 'supervisor', 'cs', 'admin'].includes(r));
  const put = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v);
  put('dg_times', times.join(',')); put('dg_silent', silent.join(',')); put('dg_roles', roles.join(',')); return { ok: true };
});
route('GET', '/api/my-work', async ({ u }) => { if (u.owner_id) return { text: null }; const me = one('SELECT * FROM users WHERE id=?', u.id), DG = require('./digest'), r = DG.itemsFor(me); return { text: r ? DG.textFor(me) : null, ...(r || {}) }; }); // v2.53 the numbered list, each line opens its item
route('GET', '/api/overseer/digest/preview', async ({ u, q }) => { needOwner(u); const t = one('SELECT * FROM users WHERE id=? AND owner_id IS NULL', int(q.user)) || fail(404, 'مش موجود'); return { text: require('./digest').textFor(t) || 'مفيش حاجة تتبعتله دلوقتي (الرسالة مش هتتبعت).' }; });
route('POST', '/api/academies/:id/switch', async ({ u, p, res }) => {
  needOwner(u); const a = D.academy(int(p.id)); if (!a || !a.active) fail(400, 'الأكاديمية دي مش شغالة');
  D.withAcademy(a.id, () => D.ensureOwner(u.owner_id));
  res.setHeader('Set-Cookie', [`ac=${a.id}; SameSite=Lax; Path=/; Max-Age=${365 * 86400}`, A.clearImp()]); return { ok: true };
}, { noAudit: true });
// v2.31 quick search (top bar): doctors, lectures, questions/problems, batches, leaders, team — only what this person can already see
const normAr = x => String(x || '').toLowerCase().replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[ًٌٍَُِّْـ]/g, '').replace(/\s+/g, ' ').trim();
route('GET', '/api/search', async ({ u, q }) => {
  if (u.role === 'doctor') fail(403, 'مش مسموح');
  const raw = str(q.q, 80) || '', n = normAr(raw); if (n.length < 2 && !/^#?\d+$/.test(raw)) return [];
  const id = /^#?(\d+)$/.exec(raw) ? Number(RegExp.$1) : null, hit = t => normAr(t).includes(n), out = [];
  const ids = L.batchIds(u), inB = ids ? `batch_id IN (${L.inList(ids.length ? ids : [0])})` : '1=1';
  const bcode = Object.fromEntries(all('SELECT id, code FROM batches').map(b => [b.id, b.code])), uname = Object.fromEntries(all('SELECT id, name FROM users').map(x => [x.id, x.name]));
  if (['admin', 'supervisor', 'coordinator'].includes(u.role)) for (const d of all("SELECT id, name FROM users WHERE role='doctor' AND active=1")) if (hit(d.name) && out.length < 40) out.push({ kind: 'doc', id: d.id, icon: '🩺', title: d.name, sub: 'دكتور' });
  for (const l of all(`SELECT id, name, batch_id, doctor_id, sent_at FROM lectures WHERE ${inB} ORDER BY sent_at DESC LIMIT 4000`)) if ((id && l.id === id) || (n.length >= 2 && hit(l.name))) { out.push({ kind: 'lec', id: l.id, icon: '🎬', title: l.name, sub: `محاضرة #${l.id} · ${bcode[l.batch_id] || ''} · ${uname[l.doctor_id] || ''}` }); if (out.filter(x => x.kind === 'lec').length >= 15) break; }
  const tkw = `${inB}${u.role === 'coordinator' ? ' AND to_sup=0' : ''}`;
  for (const t of all(`SELECT id, kind, body, student, batch_id, closed_at FROM tickets WHERE ${tkw} ORDER BY id DESC LIMIT 4000`)) if ((id && t.id === id) || (n.length >= 2 && (hit(t.body) || hit(t.student)))) { out.push({ kind: 'tk', id: t.id, icon: t.kind === 'question' ? '❓' : '⚠️', title: String(t.body || '').slice(0, 70), sub: `${t.kind === 'question' ? 'سؤال' : 'مشكلة'} #${t.id} · ${bcode[t.batch_id] || ''}${t.closed_at ? ' · مقفول' : ' · مفتوح'}` }); if (out.filter(x => x.kind === 'tk').length >= 12) break; }
  if (u.role !== 'cs') for (const b of all(`SELECT b.id, b.code, b.year, un.name uni FROM batches b JOIN universities un ON un.id=b.university_id WHERE b.active=1 AND ${ids ? `b.id IN (${L.inList(ids.length ? ids : [0])})` : '1=1'}`)) if (hit(b.code) || hit(b.uni)) out.push({ kind: 'go', go: 'batches', icon: '🎓', title: b.code, sub: `دفعة · ${b.uni} ${b.year}` });
  try { if (ldSee(u)) { LD.ensure(); for (const x of all(`SELECT id, name, batch_id FROM leaders WHERE active=1 AND ${inB}`)) if (hit(x.name)) out.push({ kind: 'go', go: 'leaders', icon: '📥', title: x.name, sub: `ليدر · ${bcode[x.batch_id] || ''}` }); } } catch {}
  if (u.role === 'admin') for (const x of all("SELECT id, name, role FROM users WHERE active=1 AND owner_id IS NULL AND role<>'doctor'")) if (hit(x.name)) out.push({ kind: 'go', go: 'settings', icon: '👤', title: x.name, sub: 'الفريق' });
  return out.slice(0, 40);
});
// v2.31 phone notifications (web push)
const WP = require('./webpush');
route('GET', '/api/push/key', async () => ({ key: WP.publicKey() }));
route('POST', '/api/push/subscribe', async ({ u, body, req }) => { if (u.role === 'bankonly' || !u.id) fail(400, 'مش متاح'); try { WP.subscribe(u.id, body.sub, req.headers['user-agent']); } catch (e) { fail(e.status || 400, e.message); } return { ok: true, devices: WP.count(u.id) }; });
route('POST', '/api/push/unsubscribe', async ({ u, body }) => { WP.unsubscribe(u.id, body.endpoint); return { ok: true }; });
route('POST', '/api/push/test', async ({ u }) => ({ sent: await WP.toUser(u.id, `🔔 الإشعارات شغالة ✓\nكده أي رسالة من البوت هتوصلك هنا كمان.`) }));
// v2.31 any table on the dashboard → Excel (the browser sends the rows it already shows)
route('POST', '/api/export/xlsx', async ({ u, body, res }) => {
  const rows = Array.isArray(body.rows) ? body.rows.slice(0, 20000).map(r => (Array.isArray(r) ? r.slice(0, 100).map(v => (v == null ? '' : typeof v === 'number' ? v : String(v).slice(0, 2000))) : [])) : fail(400, 'مفيش بيانات');
  const name = (str(body.name, 60) || 'جدول').replace(/[\\/:*?"<>|\n\r]/g, ' ').trim() || 'جدول', buf = require('./xlsx').write(rows, name);
  res.writeHead(200, { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="export.xlsx"; filename*=UTF-8''${encodeURIComponent(name + ' ' + L.dayStr() + '.xlsx')}`, 'cache-control': 'no-store' }); res.end(buf);
});
route('POST', '/api/backup', async ({ u }) => { need(u, 'admin'); const f = await jobs.backup(); let st = {}; try { st = JSON.parse(setting('offsite_backup') || '{}'); } catch {} return { ok: !!f, offsite: st }; });
route('GET', '/api/backup/status', async ({ u }) => { need(u, 'admin'); let st = null; try { st = JSON.parse(setting('offsite_backup') || 'null'); } catch {} const t = jobs.backupTarget(); return { offsite: st, env: !!process.env.BACKUP_CHAT_ID, target: { from: t.from, chat: t.chat, owners: t.owners.length } }; });
// v2.46.18 where the backups go (shown in the settings), a test send, and changing it from the dashboard
route('POST', '/api/backup/test', async ({ u }) => { need(u, 'admin'); return jobs.backupTest(); });
route('PUT', '/api/backup/chat', async ({ u, body }) => { need(u, 'admin'); const c = String((body && body.chat) || '').trim(); if (c && !/^(-?\d{5,20}|@[A-Za-z0-9_]{5,64})$/.test(c)) fail(400, 'اكتب رقم القناة (زي -1001234567890) أو @اسمها');
  run("INSERT INTO settings(key,value) VALUES('backup_chat',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", c || 'me'); /* empty = privately to the owners */ audit(u.id, 'backup_chat', { chat: c || null }); return { ok: true, target: jobs.backupTarget().from }; });
route('POST', '/api/weekly-summary', async ({ u }) => { need(u, 'admin'); return { text: await jobs.weeklySummary(true) }; });

/* ---------------- http plumbing ---------------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(new HttpError(413, 'الملف كبير')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject);
  });
}
async function parse(req) {
  const ct = req.headers['content-type'] || '', buf = await readBody(req), out = { body: {}, files: {} };
  if (!buf.length) return out;
  if (ct.includes('application/json')) { try { out.body = JSON.parse(buf.toString('utf8')); } catch { fail(400, 'JSON غلط'); } }
  else if (ct.includes('multipart/form-data')) {
    const fd = await new Response(buf, { headers: { 'content-type': ct } }).formData();
    for (const [k, v] of fd.entries()) {
      if (typeof v === 'string') out.body[k] = v;
      else if (v.size) out.files[k] = { buf: Buffer.from(await v.arrayBuffer()), name: v.name || 'file', mime: v.type };
    }
  }
  const norm = (o, k = '') => (typeof o === 'string' ? (/pass/i.test(k) ? o : L.toEn(o)) : Array.isArray(o) ? o.map(x => norm(x, k)) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([kk, v]) => [kk, norm(v, kk)])) : o);
  out.body = norm(out.body);
  return out;
}
function send(res, code, data, headers = {}) {
  const body = typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data);
  res.writeHead(code, { 'content-type': typeof data === 'object' && !Buffer.isBuffer(data) ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff', ...headers });
  res.end(body);
}
// phone home-screen app: name + colors + icon follow the academy of whoever is signed in
const THEME_HEX = { navy: ['#1a3363', '#f6f4ee'], green: ['#134a3a', '#f4f7f6'], sky: ['#1f6fbf', '#f2f7fc'], grape: ['#3d2c86', '#f6f4fd'], rose: ['#7a1f3d', '#fbf4f5'] };
function appIcon(req, res, pathname) {
  const s = A.sessionFromReq(req); let aid = null;
  if (s && s.owner) { const o = D.owner(s.owner); const m = /(?:^|;\s*)ac=(\d+)/.exec(req.headers.cookie || ''); aid = o && o.active ? pickAcademy(o, m && Number(m[1])) : null; }
  else if (s) { const a = D.academy(s.aid); aid = a && a.active ? a.id : null; }
  if (!aid) aid = (D.academies()[0] || { id: 1 }).id;
  const { theme, brand } = D.withAcademy(aid, () => ({ theme: D.setting('theme') || 'navy', brand: D.setting('brand') || 'VitalMedX' }));
  const t = THEME_HEX[theme] ? theme : 'navy';
  if (pathname === '/manifest.webmanifest') {
    const m = { name: brand, short_name: brand.slice(0, 12), description: 'نظام متابعة الفريق', lang: 'ar', dir: 'rtl', start_url: '/', scope: '/', display: 'standalone', orientation: 'portrait', theme_color: THEME_HEX[t][0], background_color: THEME_HEX[t][1],
      icons: [{ src: `/icons/${t}-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: `/icons/${t}-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: `/icons/${t}-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' }] };
    res.writeHead(200, { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'no-cache' }); return res.end(JSON.stringify(m));
  }
  const f = path.join(PUBLIC, 'icons', `${t}-${pathname === '/icon.png' ? 64 : 180}.png`);
  res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-cache' }); return fs.createReadStream(f).pipe(res);
}
function serveStatic(req, res, pathname) {
  let f = path.normalize(path.join(PUBLIC, pathname === '/' ? 'index.html' : pathname));
  if (!f.startsWith(PUBLIC) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(PUBLIC, 'index.html');
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': f.endsWith('index.html') ? 'no-cache' : 'public, max-age=300', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin' });
  fs.createReadStream(f).pipe(res);
}
require('./bankRoutes')(route);
require('./unisRoutes')(route, { PDF });
require('./autocoordRoutes')(route); // v2.32 AI coordinator
// v2.40 every bot in one place: what it is for, whether it's linked, link/unlink it
route('GET', '/api/bots', async ({ u }) => {
  need(u, 'admin'); const a = D.academy(D.aid()), owner = !!u.owner_id; LD.ensure();
  const out = [
    { kind: 'team', name: 'بوت الفريق', what: 'الدكاترة والمشرفين ومتابعين الدفعات: المحاضرات والتسليم والأسئلة والتنبيهات', bot: a.bot_username || process.env.BOT_USERNAME || null, can: owner },
    { kind: 'leaders', name: 'بوت الليدرز', what: 'الليدرز (والفريق) يبعتوا المحاضرات والجداول والرسايل والفيدباك', bot: LD.botOf(D.aid()).username || null, can: true },
    { kind: 'cs', name: 'بوت خدمة العملاء (للفريق)', what: 'لخدمة العملاء والمشرفين: حالة محاضرة، تعديل مستخدم على نيرديو (ريست جهاز، باسورد، إضافة لمديول، تأجيل أقساط، منع التقسيط)، لينك مديول، الرسائل الثابتة، سؤال للدكتور', bot: require('./csbot').botOf(D.aid()).username || null, can: true },
    { kind: 'feedback', name: 'بوت الفيدباك', what: 'الطلبة يبعتوا رأيهم ومشاكلهم', bot: FB.botOf(D.aid()).username || null, can: true },
    { kind: 'reg', name: 'بوت تسجيل الطلبة', what: 'الطالب يكتب اسمه ويشارك رقمه، فياخد كوده (زي KF226-014) ومحادثته على حساب الأكاديمية تتسمّى بيه', bot: require('./customers').regBotOf(D.aid()).username || null, can: true }, // v2.47
  ];
  if (owner) { try { const c = require('./bank').cfg(); out.push({ kind: 'recruit', name: 'بوت التقديم للدكاترة', what: 'الدكاترة الجداد يقدّموا ويبعتوا عيناتهم (من غير اسم الأكاديمية)', bot: c.bot_username || null, can: true }); } catch { /* no bank */ } }
  return { bots: out, account: await require('./tguser').status() };
});
route('PUT', '/api/bots/:kind', async ({ u, p, body }) => {
  need(u, 'admin'); const k = p.kind, t = str(body.token, 200);
  const go = async fn => { try { return await fn(); } catch (e) { fail(e.status || 400, e.message); } };
  if (k === 'team') { needOwner(u); await setAcademyBot(D.academy(D.aid()), t); return { ok: true }; }
  if (k === 'leaders') return go(() => LD.setBot(D.aid(), t));
  if (k === 'cs') return go(() => require('./csbot').setBot(D.aid(), t));
  if (k === 'feedback') return go(() => FB.setBot(D.aid(), t));
  if (k === 'reg') return go(() => require('./customers').setRegBot(D.aid(), t)); // v2.47
  if (k === 'recruit') { needOwner(u); return go(() => require('./bank').setBot(t)); }
  fail(400, 'بوت غير معروف');
});
// v2.40 what each role sees + settings a supervisor may change himself
route('GET', '/api/visibility', async ({ u }) => { need(u, 'admin'); return require('./vis').view(); });
route('PUT', '/api/visibility', async ({ u, body }) => { need(u, 'admin'); audit(u.id, 'visibility'); return require('./vis').save(body); });
route('GET', '/api/work-settings', async ({ u }) => { if (!require('./vis').can(u, 'set_work')) fail(403, 'مش مسموح'); const JS = k => { try { return JSON.parse(setting(k) || '{}') || {}; } catch { return {}; } };
  return { precheck_on: setting('precheck_on') === '1', guide_review: setting('guide_review') || 'supervisor', guide_review_min: Number(setting('guide_review_min') || 60), sv_on: setting('sv_on') !== '0', sv_wait_min: require('./svhold').waitMin(),
    doctor_confirm: setting('doctor_confirm') !== '0', match: { ...require('./autocoord').matchTh(), content_on: setting('ac_match_content_on') !== '0' },
    guide_mode: require('./guide').MODES.includes(setting('guide_mode')) ? setting('guide_mode') : 'questions', guide_mode_u: JS('guide_mode_u'), guide_mode_b: JS('guide_mode_b'),
    q_counts: require('./guide').qCounts(), guide_key: setting('guide_key') || 'main', guide_key_u: JS('guide_key_u'), guide_key_b: JS('guide_key_b'), guide_model: setting('guide_model') || '', guide_model_u: { ...JS('guide_models'), ...JS('guide_model_u') }, guide_model_b: JS('guide_model_b'),
    keys: !u.owner_id ? {} : (() => { const CL = require('./claude'), a = CL.aiCfg(), b = CL.aiCfg2 && CL.aiCfg2(); return { main: a ? { provider: a.provider, model: a.model } : null, second: b ? { provider: b.provider, model: b.model } : null, q_openai: setting('q_model_openai') || 'gpt-6.3-astra' }; })(),
    unis: all('SELECT id, name FROM universities ORDER BY name'), batches: all('SELECT b.id, b.code, b.university_id uni_id FROM batches b WHERE b.active=1 ORDER BY b.code') }; });
route('PUT', '/api/work-settings', async ({ u, body }) => {
  if (!require('./vis').can(u, 'set_work')) fail(403, 'مش مسموح'); const set = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
  if ('precheck_on' in body) set('precheck_on', body.precheck_on ? '1' : '0');
  if ('guide_review' in body) { if (!['follower', 'supervisor', 'both', 'none', 'two'].includes(body.guide_review)) fail(400, 'اختار مين يراجع'); set('guide_review', body.guide_review); }
  // v2.50 «⏳ محاضرات منتظرة الموافقة»: on / off, and the supervisor's minutes before the other supervisors get it too
  if ('sv_on' in body && u.role === 'admin') run("INSERT INTO settings(key,value) VALUES('sv_on',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", body.sv_on === false || body.sv_on === '0' || body.sv_on === 0 || body.sv_on === 'off' ? '0' : '1');
  if ('sv_wait_min' in body && body.sv_wait_min !== '' && body.sv_wait_min != null && u.role === 'admin') { const n = int(body.sv_wait_min); if (!(n >= 5 && n <= 240)) fail(400, 'مهلة المشرف من 5 لـ 240 دقيقة'); run("INSERT INTO settings(key,value) VALUES('sv_wait_min',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(n)); }
  if ('guide_review_min' in body) { const n = int(body.guide_review_min); if (!(n >= 5 && n <= 1440)) fail(400, 'المهلة من 5 دقايق لـ 1440'); set('guide_review_min', n); }
  // v2.41 doctor confirmed at the start · matching % (name / content / last year) · questions only or summary + questions (academy > university > batch)
  if ('doctor_confirm' in body) set('doctor_confirm', body.doctor_confirm ? '1' : '0');
  if (body.match && typeof body.match === 'object') { for (const [k, key, lo, hi] of [['name', 'ac_match_name', 30, 100], ['content', 'ac_match_content', 30, 100], ['old_same', 'oy_same', 50, 100], ['old_changed', 'oy_changed', 20, 100]]) if (body.match[k] !== undefined) { const n = int(body.match[k]); if (!(n >= lo && n <= hi)) fail(400, `نسبة المطابقة لازم من ${lo} لـ ${hi}`); set(key, n); }
    if ('content_on' in body.match) set('ac_match_content_on', body.match.content_on ? '1' : '0'); }
  if (!u.owner_id) for (const k of ['guide_key', 'guide_key_u', 'guide_key_b', 'guide_model', 'guide_model_u', 'guide_model_b', 'q_model_openai']) delete body[k]; // v2.46.2 keys / models: the owner only
  const GM = require('./guide').MODES; // v2.45 clean · questions · summary · full (cleaning always), + key and model, batch > university > academy
  if ('guide_mode' in body) { if (!GM.includes(body.guide_mode)) fail(400, 'اختار نوع الشغل'); set('guide_mode', body.guide_mode); }
  for (const k of ['guide_mode_u', 'guide_mode_b']) if (body[k] && typeof body[k] === 'object') { const o = {}; for (const [id, v] of Object.entries(body[k])) if (GM.includes(v) && Number(id) > 0) o[Number(id)] = v; set(k, JSON.stringify(o)); }
  if ('guide_key' in body) { if (!['main', 'second'].includes(body.guide_key)) fail(400, 'اختار المفتاح'); set('guide_key', body.guide_key); }
  for (const k of ['guide_key_u', 'guide_key_b']) if (body[k] && typeof body[k] === 'object') { const o = {}; for (const [id, v] of Object.entries(body[k])) if (['main', 'second'].includes(v) && Number(id) > 0) o[Number(id)] = v; set(k, JSON.stringify(o)); }
  const okModel = v => typeof v === 'string' && /^[\w.\-:]{2,60}$/.test(v.trim());
  if ('guide_model' in body) { if (body.guide_model && !okModel(body.guide_model)) fail(400, 'اسم الموديل غلط'); set('guide_model', String(body.guide_model || '').trim()); }
  for (const k of ['guide_model_u', 'guide_model_b']) if (body[k] && typeof body[k] === 'object') { const o = {}; for (const [id, v] of Object.entries(body[k])) if (okModel(v) && Number(id) > 0) o[Number(id)] = String(v).trim(); set(k, JSON.stringify(o)); if (k === 'guide_model_u') set('guide_models', JSON.stringify(o)); }
  if (Array.isArray(body.q_counts)) { const v = body.q_counts.map(r => (Array.isArray(r) ? r : []).map(Number)); if (!v.length || v.some(r => r.length !== 3 || r.some(x => !(x >= 0 && x <= 9999)) || r[1] > 80 || r[2] > 10)) fail(400, 'أرقام الأسئلة غلط'); set('q_counts', JSON.stringify(v.sort((a, b) => a[0] - b[0]))); } // v2.46.10 how many MCQs / cases by the lecture's size
  if ('q_model_openai' in body) { if (!okModel(body.q_model_openai)) fail(400, 'اسم موديل الأسئلة غلط'); set('q_model_openai', String(body.q_model_openai).trim()); }
  audit(u.id, 'work_settings', body); return { ok: true };
});
require('./v240Routes')(route); // v2.40 guide instructions, model per university, costs
require('./v240Ops')(route); // v2.40 Telegram account, outreach, CS bot, last-year modules
require('./customersRoutes')(route); // v2.47 «👥 العملاء»
require('./v242Routes')(route);
require('./v243Routes')(route); require('./v244Routes')(route); require('./v245Routes')(route); // v2.45 revisions every 3 lectures, batch automatic settings
require('./v248Routes')(route); // v2.48 the old lectures checked for logos
require('./ncareRoutes')(route); // v2.44.1 «دكاترة Nerdio» (owner only)
// // v2.44 students follow-up, calls, profit, watching, readiness, morning // v2.43 public channels // v2.42 compare by content, price reasons, one settings page, AI spending, server
// v2.46.21 «📜 السجل»: who did what on a lecture / a file (staff only)
route('GET', '/api/lectures/:id/history', async ({ u, p }) => { const l = one('SELECT id, batch_id FROM lectures WHERE id=?', int(p.id)) || fail(404, 'مش موجودة'); if (!['admin', 'supervisor', 'coordinator'].includes(u.role) || !canBatch(u, l.batch_id)) fail(403, 'مش مسموح'); return require('./history').lectureLog(l.id); });
route('GET', '/api/lfiles/:id/history', async ({ u, p }) => { LD.ensure(); const f = one('SELECT id, batch_id FROM lfiles WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); if (!['admin', 'supervisor', 'coordinator'].includes(u.role) || !ldBatchOk(u, f.batch_id)) fail(403, 'مش مسموح'); return require('./history').fileLog(f.id); });
// v2.46.21 «📜 سجل نيرديو»: every change on Nerdio + where the platform and Nerdio don't agree (the courses of one's batches)
const nxlBatches = u => { if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) fail(403, 'مش مسموح'); const ids = L.batchIds(u); return ids ? new Set(all(`SELECT DISTINCT nerdio_course_id c FROM modules WHERE nerdio_course_id IS NOT NULL AND batch_id IN (${ids.map(() => '?').join(',') || 'NULL'})`, ...ids).map(r => r.c)) : null; };
route('GET', '/api/nerdio/log', async ({ u, q }) => { const cs = nxlBatches(u), X = require('./nxlog'); const ev = X.events({ course: q.course || null, src: q.src || null, what: q.what || null, lecture: q.lecture || null, limit: int(q.limit) || 300, from: q.days ? Date.now() - Math.min(60, int(q.days) || 7) * 864e5 : null });
  const keep = e => !cs || cs.has(e.course_id);
  return { at: Number(setting('nxl_at') || 0) || null, every: '30 دقيقة (8 الصبح – 2 بالليل)', events: ev.filter(keep), courses: all('SELECT course_id id, title, people, at FROM nxl_courses ORDER BY title').filter(c => !cs || cs.has(c.id)).map(c => ({ ...c, people: (() => { try { return JSON.parse(c.people || '[]'); } catch { return []; } })() })) }; });
route('GET', '/api/nerdio/log/flags', async ({ u }) => { const cs = nxlBatches(u), ids = L.batchIds(u), X = require('./nxlog'); return X.flags().filter(f => !ids || (f.lecture_id ? ids.includes((one('SELECT batch_id FROM lectures WHERE id=?', f.lecture_id) || {}).batch_id) : !f.course_id || (cs && cs.has(f.course_id)))); });
route('POST', '/api/nerdio/log/now', async ({ u }) => { if (!['admin', 'supervisor'].includes(u.role)) fail(403, 'مش مسموح'); const n = await require('./nxlog').tick(true); return { ok: true, changes: n }; });
// v2.46.23 «🧪 جامعة تجريبية» for training: made / removed in one go (the manager only); removing asks for the word «امسح»
route('GET', '/api/sandbox', async ({ u }) => { need(u, 'admin'); return require('./sandbox').state(); });
route('POST', '/api/sandbox', async ({ u }) => { need(u, 'admin'); try { return require('./sandbox').create(u); } catch (e) { fail(e.status || 400, e.message); } });
route('DELETE', '/api/sandbox', async ({ u, body, q }) => { need(u, 'admin'); if (((body && body.confirm) || q.confirm) !== 'امسح') fail(400, 'اكتب «امسح» عشان تأكد'); try { return require('./sandbox').remove(u); } catch (e) { fail(e.status || 400, e.message); } });
require('./history').wrap(routes);
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'); const pathname = url.pathname;
  try {
    if (req.method === 'GET' && pathname === '/healthz') return send(res, 200, { ok: true, version: VERSION });
    const bk = /^\/tg\/bank\/([A-Za-z0-9_-]{16,})$/.exec(pathname);
    if (bk) {
      const c = BANK.cfg(); if (!c.bot_token || bk[1] !== c.bot_secret || req.headers['x-telegram-bot-api-secret-token'] !== c.bot_secret) return send(res, 404, 'not found');
      const upd = JSON.parse((await readBody(req)).toString('utf8') || '{}'); send(res, 200, { ok: true });
      return BANK.onUpdate(upd).catch(e => console.error('bank update', e));
    }
    const fbm = /^\/tg\/fb\/(\d+)\/([A-Za-z0-9_-]{16,})$/.exec(pathname);
    if (fbm) {
      const FB = require('./feedback'), b = FB.botOf(Number(fbm[1]));
      if (!b.token || fbm[2] !== b.secret || req.headers['x-telegram-bot-api-secret-token'] !== b.secret) return send(res, 404, 'not found');
      const upd = JSON.parse((await readBody(req)).toString('utf8') || '{}'); send(res, 200, { ok: true });
      return FB.onUpdate(Number(fbm[1]), upd).catch(e => console.error('fb update', e));
    }
    const ldm = /^\/tg\/ld\/(\d+)\/([A-Za-z0-9_-]{16,})$/.exec(pathname);
    if (ldm) {
      const LD = require('./leaders'), b = LD.botOf(Number(ldm[1]));
      if (!b.token || ldm[2] !== b.secret || req.headers['x-telegram-bot-api-secret-token'] !== b.secret) return send(res, 404, 'not found');
      const upd = JSON.parse((await readBody(req)).toString('utf8') || '{}'); send(res, 200, { ok: true });
      return LD.onUpdate(Number(ldm[1]), upd).catch(e => console.error('ld update', e));
    }
    const csm = /^\/tg\/cs\/(\d+)\/([a-f0-9]{48})$/.exec(pathname); // v2.40 the students' customer-service bot
    if (csm) {
      const CSB = require('./csbot'), b = CSB.botOf(Number(csm[1]));
      if (!b.token || csm[2] !== b.secret || req.headers['x-telegram-bot-api-secret-token'] !== b.secret) return send(res, 404, 'not found');
      const upd = JSON.parse((await readBody(req)).toString('utf8') || '{}'); send(res, 200, { ok: true });
      return timed('🤖 بوت خدمة العملاء', CSB.onUpdate(Number(csm[1]), upd)).catch(e => console.error('cs update', e));
    }
    const rgm = /^\/tg\/rg\/(\d+)\/([a-f0-9]{48})$/.exec(pathname); // v2.47 the students' registration bot
    if (rgm) {
      const CU = require('./customers'), b = CU.regBotOf(Number(rgm[1]));
      if (!b.token || rgm[2] !== b.secret || req.headers['x-telegram-bot-api-secret-token'] !== b.secret) return send(res, 404, 'not found');
      const upd = JSON.parse((await readBody(req)).toString('utf8') || '{}'); send(res, 200, { ok: true });
      return timed('🤖 بوت تسجيل الطلبة', CU.regUpdate(Number(rgm[1]), upd)).catch(e => console.error('reg update', e));
    }
    const ab = /^\/tg\/a(\d+)\/([A-Za-z0-9_-]{16,})$/.exec(pathname);
    if (ab) {
      const a = D.academy(Number(ab[1]));
      if (!a || !a.bot_token || !a.active || ab[2] !== a.bot_secret || req.headers['x-telegram-bot-api-secret-token'] !== a.bot_secret) return send(res, 404, 'not found');
      const upd = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      send(res, 200, { ok: true });
      return timed(upd.callback_query ? '🤖 بوت الفريق (زرار)' : '🤖 بوت الفريق (رسالة)', bot.handleAcademyUpdate(a.id, upd)).catch(e => console.error('update', e));
    }
    if (pathname.startsWith('/tg/')) {
      if (!WEBHOOK || pathname !== '/tg/' + WEBHOOK || req.headers['x-telegram-bot-api-secret-token'] !== WEBHOOK) return send(res, 404, 'not found');
      const upd = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      send(res, 200, { ok: true });
      return timed('🤖 البوت', bot.handleUpdate(upd)).catch(e => console.error('update', e));
    }
    const mo = /^\/m\/(\d+)\/(\d+)\/(\d+)\/([A-Za-z0-9_-]{20})$/.exec(pathname);
    if (mo && req.method === 'GET') {
      const a = D.academy(Number(mo[1])); if (!a || !a.active) return send(res, 404, 'not found');
      const r = MEET.openRedirect(a.id, Number(mo[2]), Number(mo[3]), mo[4]);
      if (r.status === 302) { res.writeHead(302, { location: r.location, 'cache-control': 'no-store' }); return res.end(); }
      res.writeHead(r.status, { 'content-type': 'text/html; charset=utf-8' }); return res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body dir="rtl" style="font:18px Tahoma,sans-serif;text-align:center;padding:60px 20px">${r.text}</body>`);
    }
    if (req.method === 'GET' && /^\/(manifest\.webmanifest|icon\.png|apple-touch-icon(-precomposed)?\.png)$/.test(pathname)) return appIcon(req, res, pathname);
    if (pathname === '/mcp' || pathname.startsWith('/mcp/')) return await MCP.handle(req, res, pathname, readBody); // v2.33 Claude connector
    if (!pathname.startsWith('/api/')) return serveStatic(req, res, pathname);
    if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'vm') fail(403, 'طلب غير مسموح'); // CSRF guard
    const r = routes.find(x => x.method === req.method && x.re.test(pathname)) || fail(404, 'مش موجود');
    const s = A.sessionFromReq(req); let ctxA;
    if (s && s.owner) { const o = D.owner(s.owner); const m = /(?:^|;\s*)ac=(\d+)/.exec(req.headers.cookie || ''); ctxA = o && o.active ? pickAcademy(o, m && Number(m[1])) : null; }
    else if (s && s.aid) { const a = D.academy(s.aid); if (a && !a.active && !r.public) fail(403, 'الأكاديمية دي موقوفة، كلّم الإدارة'); ctxA = a && a.active ? a.id : null; }
    if (!ctxA) ctxA = (D.academies()[0] || { id: 1 }).id;
    return await D.withAcademy(ctxA, () => handle(req, res, r, url, pathname));
  } catch (e) { return fail500(res, e); }
});
// v2.46.10 speed: switching between the dashboard and the decisions doesn't redo the heavy work every time (15 s, per person; any change in the academy clears it). Slow pages are noted for the checkup
const FAST_MS = Number(process.env.VMX_FAST_MS ?? 15000), FAST = new Map(), FAST_ROUTES = new Set(['/api/home', '/api/ac/overview', '/api/checklist', '/api/lfiles', '/api/lfiles/stats', '/api/alerts']), SLOW = [];
const fastKey = (u, url) => { try { return `${D.aid()}|${u.id}|${url.pathname}${url.search}`; } catch { return null; } };
// v2.46.12 a change empties the changer's own pages; everybody else's are marked old: the home / decisions pages then open at once with the last copy (≤ 2 min) and refresh behind it
const SWR = new Set(['/api/home', '/api/ac/overview']), SWR_MS = 120e3;
function fastClear(u) { try { const a = D.aid() + '|', me = u ? `${a}${u.id}|` : null; for (const [k, v] of FAST) { if (!k.startsWith(a)) continue; if (me && k.startsWith(me)) FAST.delete(k); else v.stale = true; } } catch { FAST.clear(); } }
async function handle(req, res, r, url, pathname) {
  const t0 = Date.now();
  try {
    const u = A.userFromReq(req); if (!r.public && !u) fail(401, 'سجل دخول الأول');
    if (u && require('./vis').guard(u, pathname)) fail(403, 'الجزء ده مقفول لدورك'); // v2.40 the owner chose what this role sees
    if (u) { const og = require('./ownerOnly').guard(u, req.method, pathname); if (og) fail(403, og); } // v2.51 the owner's own (settings, money, customers…): never for an academy's admin
    const { body, files } = req.method === 'GET' ? { body: {}, files: {} } : await parse(req);
    const p = r.re.exec(pathname).groups || {};
    if (req.method !== 'GET') fastClear(u);
    const fk = FAST_MS > 0 && req.method === 'GET' && u && FAST_ROUTES.has(r.pattern) && !url.searchParams.has('fresh') && req.headers['x-fresh'] !== '1' ? fastKey(u, url) : null, hit = fk && FAST.get(fk);
    if (hit && !hit.stale && Date.now() - hit.at < FAST_MS) return send(res, 200, hit.out);
    const runFn = () => require('./claude').actor.run(u ? { id: u.id, name: u.name } : null, () => r.fn({ req, res, u, body, files, q: Object.fromEntries([...url.searchParams].map(([k, v]) => [k, L.toEn(v)])), p }));
    if (hit && SWR.has(r.pattern) && Date.now() - hit.at < SWR_MS) { send(res, 200, hit.out); if (!hit.busy) { hit.busy = true; setImmediate(async () => { try { const o2 = await runFn(); if (o2) FAST.set(fk, { at: Date.now(), out: o2 }); } catch { FAST.delete(fk); } }); } return; }
    const out = await runFn();
    if (req.method !== 'GET' && u && !r.noAudit) try { logAction(req, u, r, pathname, p, body); } catch (e) { console.error('audit', e.message); }
    if (fk && out && !res.headersSent) { if (FAST.size > 2000) FAST.clear(); FAST.set(fk, { at: Date.now(), out }); }
    if (!res.headersSent) send(res, 200, out ?? { ok: true });
  } catch (e) { return fail500(res, e); }
  finally { const ms = Date.now() - t0; if (ms > 1500 && !/\/(file|pdf|pages|download|upload)/.test(pathname)) { SLOW.push({ at: Date.now(), path: r.pattern, ms }); if (SLOW.length > 200) SLOW.shift(); } }
}
route('GET', '/api/slow', async ({ u }) => { need(u, 'admin'); const by = {}; for (const x of SLOW) { const b = by[x.path] || (by[x.path] = { path: x.path, n: 0, max: 0, sum: 0 }); b.n++; b.max = Math.max(b.max, x.ms); b.sum += x.ms; } return Object.values(by).map(b => ({ path: b.path, n: b.n, max_ms: b.max, avg_ms: Math.round(b.sum / b.n) })).sort((a, b) => b.max_ms - a.max_ms); });
// v2.46.13 how long the bots take to answer, and when the server itself is busy (a blocked event loop slows every bot and page)
function timed(name, pr) { const t0 = Date.now(); return Promise.resolve(pr).finally(() => { const ms = Date.now() - t0; if (ms > 1500) { SLOW.push({ at: Date.now(), path: name, ms }); if (SLOW.length > 200) SLOW.shift(); } }); }
{ let last = Date.now(); setInterval(() => { const now = Date.now(), lag = now - last - 1000; last = now; if (lag > 400) { SLOW.push({ at: now, path: '⏳ السيرفر كان مشغول (كل حاجة استنت)', ms: lag }); if (SLOW.length > 200) SLOW.shift(); } }, 1000).unref(); }
function fail500(res, e) {
  {
    if (res.headersSent) return;
    if (e instanceof HttpError) return send(res, e.code, { error: e.message, ...(e.dup ? { dup: e.dup } : {}), ...(e.need_module ? { need_module: true, choices: (e.choices || []).map(m => ({ id: m.id, name: m.name })) } : {}), ...(e.warn ? { warn: true } : {}), ...(e.need_sure ? { need_sure: true } : {}), ...(e.need_reason ? { need_reason: true } : {}) });
    if (e && Number.isInteger(e.status) && e.status >= 400 && e.status < 500) return send(res, e.status, { error: e.message }); // v2.51 a module's own refusal (status on a plain Error)
    if (/UNIQUE constraint failed: users.email/.test(e.message)) return send(res, 400, { error: 'الإيميل ده مستخدم قبل كده' });
    if (/UNIQUE constraint failed/.test(e.message)) return send(res, 400, { error: 'القيمة دي موجودة قبل كده' });
    console.error(e); send(res, 500, { error: 'حصل خطأ في السيرفر' });
  }
}

MCP.setup({ routes, logAction, ACT, pickAcademy, version: VERSION });
if (require.main === module) {
  if (process.env.NODE_ENV === 'production' && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32)) { console.error('SESSION_SECRET لازم يكون 32 حرف على الأقل في ملف .env'); process.exit(1); }
  server.listen(PORT, () => {
    console.log(`VitalMedX on :${PORT}`);
    if (bot.enabled()) { bot.call('setMyCommands', { commands: BOT_COMMANDS }).catch(() => {}); if (!process.env.BOT_USERNAME) bot.call('getMe', {}).then(m => { if (m && m.username) process.env.BOT_USERNAME = m.username; }).catch(() => {}); }
  });
  if (process.env.NO_JOBS !== '1') { jobs.start(); require('./ncare').start(); }
}
module.exports = { server };
