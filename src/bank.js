'use strict';
// v2.13 بنك الدكاترة — platform level (above academies), only for the VitalMedX main owner and the bank team.
// Applicants come through a separate, anonymous Telegram bot; samples are kept in a private channel.
const crypto = require('node:crypto');
const D = require('./db');
const A = require('./auth');
const L = require('./logic');
const C = D.core;

/* ================= schema ================= */
C.exec(`CREATE TABLE IF NOT EXISTS bank_members(id INTEGER PRIMARY KEY, name TEXT NOT NULL, login TEXT UNIQUE COLLATE NOCASE, pass TEXT, phone TEXT, roles TEXT NOT NULL DEFAULT '[]',
  src_aid INTEGER, src_uid INTEGER, src_label TEXT, tg_id TEXT, link_code TEXT, paused INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bank_settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS bank_doctors(id INTEGER PRIMARY KEY, name TEXT, phone TEXT, wa TEXT, tg_id TEXT, tg_user TEXT, taught INTEGER, study TEXT, subjects TEXT NOT NULL DEFAULT '[]', daily INTEGER,
  agree TEXT, oc TEXT, objection TEXT, status TEXT NOT NULL DEFAULT 'inc', step TEXT, trt INTEGER NOT NULL DEFAULT 0, urg INTEGER NOT NULL DEFAULT 0, ban INTEGER NOT NULL DEFAULT 0,
  imported INTEGER NOT NULL DEFAULT 0, acad_aid INTEGER, acad_uid INTEGER, dec_cat TEXT, dec_text TEXT, history TEXT NOT NULL DEFAULT '[]', reminded_at INTEGER, new_sample_at INTEGER,
  submitted_at INTEGER, decided_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bank_samples(id INTEGER PRIMARY KEY, doctor_id INTEGER NOT NULL, kind TEXT NOT NULL, file_id TEXT, chan_msg INTEGER, url TEXT, subject TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bank_reviews(id INTEGER PRIMARY KEY, doctor_id INTEGER NOT NULL, round INTEGER NOT NULL, member_id INTEGER NOT NULL, scores TEXT NOT NULL, suggested INTEGER NOT NULL, final INTEGER NOT NULL, note TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bank_assign(doctor_id INTEGER NOT NULL, round INTEGER NOT NULL, member_id INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(doctor_id, round));
CREATE TABLE IF NOT EXISTS bank_calls(id INTEGER PRIMARY KEY, doctor_id INTEGER NOT NULL, member TEXT, text TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bank_late(id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL, day TEXT NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bank_ded(id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL, from_day TEXT NOT NULL, to_day TEXT NOT NULL, days INTEGER NOT NULL, amount REAL NOT NULL, status TEXT NOT NULL, decided_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bank_msgs(id INTEGER PRIMARY KEY, doctor_id INTEGER NOT NULL, dir TEXT NOT NULL, text TEXT, file_id TEXT, kind TEXT, is_reply INTEGER NOT NULL DEFAULT 0, by TEXT, read_at INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bank_bot(tg_id TEXT PRIMARY KEY, doctor_id INTEGER, step TEXT, data TEXT, at INTEGER);`);
const one = (s, ...a) => C.prepare(s).get(...a), all = (s, ...a) => C.prepare(s).all(...a), run = (s, ...a) => C.prepare(s).run(...a);
try { C.exec('ALTER TABLE bank_doctors ADD COLUMN acads TEXT'); } catch {}
// v2.50 the admin's own % (the final word) · a doctor who said no himself still goes through the evaluation (eval_st q1 / q2 / done)
for (const [c, t] of [['adm_pct', 'INTEGER'], ['adm_by', 'TEXT'], ['adm_at', 'INTEGER'], ['adm_note', 'TEXT'], ['eval_st', 'TEXT']]) try { C.exec(`ALTER TABLE bank_doctors ADD COLUMN ${c} ${t}`); } catch {}

/* ================= settings ================= */
const DEF = {
  w: { exp: 30, del: 25, pre: 25, snd: 10, rate: 10 }, min_exc: 2, exc: 85, t1: 60, t2: 75, gap: 15, quota: 5, ded: 2000, reap: 60, rem: 24, stale: 48,
  perm: { sup: { own: 1, other: 0, admin: 0, status: 1, search: 1, phones: 0 }, cs: { own: 0, other: 0, admin: 0, status: 1, search: 1, phones: 1 }, admin: { own: 1, other: 1, admin: 1, status: 1, search: 1, phones: 1 } },
  msgs: {
    purpose: 'أهلًا بيك في Nerdio Doctors 👋\nاختار اللي يناسبك:\n\n1️⃣ عندي طلبة وعايز أأمّن المحتوى بتاعي\nإنت بتشرح كورسات أونلاين وعندك محتواك وطلبتك. مش هتشرح محاضرات لينا: Nerdio كمنصة بتأمّن محتواك وفلوسك، وبتنظّم لك كل الإداريات، ولينا نسبة بسيطة من أرباحك.\n\n2️⃣ ما عنديش طلبة وعايز أنضم لتيم محاضرين Nerdio\nهتشتغل مع تيم الدكاترة بتوعنا: نبعتلك محاضرات وإنت تشرحها مقابل مبلغ مادي.',
    nx_done: 'شكرًا يا دكتور {الاسم} 🙏\nعلى Nerdio محتواك وفلوسك في أمان: فيديوهاتك محمية (كل طالب على جهاز واحد)، والطلبة بيدفعوا أونلاين، ومعاك لوحة تحكم كاملة لكورساتك وطلبتك وفلوسك، وتطبيقات على كل المتاجر.\nمفيش أي اشتراك ثابت، إحنا بناخد نسبة بسيطة من أرباحك بس.\n\nفريق Nerdio هيتواصل معاك قريب جدًا 🌷\nولو حابب تشوف التفاصيل دلوقتي: https://nerdio.app/teachers',
    intro: 'أهلًا بيك يا دكتور 👋\nإحنا فريق أكاديمية بتشرح مواد الطب لطلبة الجامعات، وبنشتغل مع دكاترة مميزين بيشرحوا محاضرات جاهزة بملفاتها.\nالتقديم بياخد دقايق: شوية أسئلة عنك وعن المواد اللي بتشرحها، وبعدها عينة من شرحك.\nكل بياناتك وعيناتك بتفضل عندنا وبتتستخدم في التقييم بس 🔒\nيلا نبدأ 👇',
    ok: 'يا دكتور {الاسم} 🌟\nبجد عيناتك عجبتنا جدًا، وشرحك فيه لمسة مميزة.\nحابين نكمل مع بعض، وهنكلمك في أقرب وقت عشان نتفق على كل التفاصيل.\nمستنيين نشتغل سوا 🤝',
    wait: 'يا دكتور {الاسم}، شكرًا جدًا على وقتك وعيناتك 🙏\nشرحك فيه حاجات كتير حلوة، وطلبك اتقبل واتحفظ عندنا في قائمة مميزة.\nأول ما يبقى فيه احتياج في المواد اللي بتشرحها، هتلاقينا بنكلمك على طول.\nونورتنا 💙',
    rej: 'أهلًا يا دكتور {الاسم} 👋\nشكرًا جدًا على وقتك وعلى العينات اللي بعتها.\nبعد ما راجعناها، شايفين إن الفرصة الحالية مش مناسبة للتعاون.\nبياناتك محفوظة عندنا، ولو عملت عينات جديدة يسعدنا نشوفها بعد {المدة} يوم من زرار "إرسال عينة شرح".\nبالتوفيق يا دكتور 🌷',
    system: '📋 نظام الشغل:\n• بنبعتلك ملف المحاضرة (PDF) جاهز، وإنت بتشرحه بس.\n• مدة المحاضرة غالبًا حوالي 45 دقيقة.\n• الشغل بالمحاضرة، والسعر من 450 لـ 600 جنيه.\n• أهم حاجة: شرح واضح وكتابة على الشاشة.\n• لو شرحك كويس، نوفرلك أي عدد محاضرات تقدر عليه يوميًا.'
  }
};
function cfg() {
  const o = JSON.parse(JSON.stringify(DEF));
  for (const r of all('SELECT key, value FROM bank_settings')) { try { const v = JSON.parse(r.value); if (v && typeof v === 'object' && !Array.isArray(v) && o[r.key] && typeof o[r.key] === 'object') Object.assign(o[r.key], v); else o[r.key] = v; } catch { o[r.key] = r.value; } }
  for (const r of ['sup', 'cs', 'admin']) o.perm[r] = { ...DEF.perm[r], ...(o.perm[r] || {}) };
  return o;
}
const setCfg = (k, v) => run('INSERT INTO bank_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, JSON.stringify(v));
const ST = { q1: 'مستني التقييم الأول', q2: 'مستني التقييم التاني', adm: 'مستني الأدمنز', res: 'مقبول احتياطي', work: 'شغال معانا', rej: 'اترفض منّا', dec: 'هو اللي رفض', inc: 'ما استكملش التقديم', stop: 'موقوف' };
const STUDY = ['طالب', 'امتياز', 'خريج'], OC = ['السعر', 'عدد المحاضرات', 'مدة المحاضرة', 'طريقة الشرح', 'المواعيد', 'حاجة تانية'];
const AG = { yes: 'موافق على الشروط', note: 'موافق وعنده ملاحظة', no: 'مش موافق على الشروط' };
const CRIT = [['exp', 'الشرح وتوصيل المعلومة'], ['del', 'الإلقاء'], ['pre', 'العرض والكتابة على الشاشة'], ['snd', 'الصوت']];
const DEF_SUBJ = ['Anatomy', 'Histology', 'Embryology', 'Physiology', 'Biochemistry', 'Pathology', 'Pharmacology', 'Microbiology', 'Immunology', 'Parasitology', 'Genetics', 'Biostatistics', 'Community Medicine', 'Forensic Medicine', 'Medical Ethics', 'Behavioral Sciences', 'Internal Medicine', 'General Surgery', 'Pediatrics', 'Obstetrics & Gynecology', 'Ophthalmology', 'ENT', 'Dermatology', 'Psychiatry', 'Neurology', 'Orthopedics', 'Urology', 'Cardiology', 'Emergency Medicine', 'Anesthesia', 'Radiology', 'Family Medicine'];
// v2.48.1 the recruitment bot shows these general subjects only: the academies' module subjects are over 200, and Telegram shows the first 100 buttons only (the rest of the list and the «خلصت» button were cut)
const BOT_SUBJ = ['Anatomy', 'Histology', 'Embryology', 'Physiology', 'Biochemistry', 'Pathology', 'Pharmacology', 'Microbiology', 'Immunology', 'Parasitology', 'Genetics', 'Biostatistics', 'Community Medicine', 'Forensic Medicine', 'Medical Ethics', 'Behavioral Sciences', 'Internal Medicine', 'Cardiology', 'Respiratory', 'Gastroenterology', 'Nephrology', 'Endocrinology', 'Hematology', 'Oncology', 'Infectious Diseases', 'Rheumatology', 'Neurology', 'Psychiatry', 'General Surgery', 'Orthopedics', 'Urology', 'Pediatrics', 'Obstetrics & Gynecology', 'Ophthalmology', 'ENT', 'Dermatology', 'Emergency Medicine', 'Anesthesia', 'Radiology', 'Family Medicine'];
// the subjects the academies use (same list everywhere)
function subjects() {
  const s = new Set(); for (const a of D.academies(true)) { try { for (const r of D.open(a.id).prepare('SELECT name FROM subjects WHERE active=1').all()) s.add(r.name); } catch {} }
  return s.size ? [...s].sort() : DEF_SUBJ;
}
const rateScore = n => (n >= 4 ? 10 : n === 3 ? 8 : n === 2 ? 6 : 4);
function pct(sc, daily, c = cfg()) { let t = 0; for (const [k] of CRIT) t += c.w[k] * (Number(sc[k]) || 0) / 10; t += c.w.rate * rateScore(daily || 1) / 10; return Math.round(t); }
const digits = s => String(s || '').replace(/[^\d]/g, '').replace(/^(2|20|966|00966|0020)?0?1/, '01');
const J = (s, d = []) => { try { return JSON.parse(s || ''); } catch { return d; } };

/* ================= who is asking ================= */
function who(req) {
  const s = A.sessionFromReq(req); if (!s) return null;
  if (s.owner) {
    const o = D.owner(s.owner); if (!o || !o.active) return null; const lbl = 'owner:' + o.id;
    let r = one('SELECT * FROM bank_members WHERE src_label=?', lbl);
    if (!r) { run("INSERT INTO bank_members(name,roles,src_label,link_code,active,created_at) VALUES(?,'[]',?,?,1,?)", o.name, lbl, linkCode(), Date.now()); r = one('SELECT * FROM bank_members WHERE src_label=?', lbl); }
    return { ...r, name: o.name, roles: ['owner'], owner: true };
  }
  let m = null;
  if (s.bank) m = one('SELECT * FROM bank_members WHERE id=? AND active=1', s.bank);
  else if (s.aid) m = one('SELECT * FROM bank_members WHERE src_aid=? AND src_uid=? AND active=1', s.aid, s.uid);
  return m ? { ...m, roles: J(m.roles), owner: false } : null;
}
const has = (w, r) => w && (w.owner || w.roles.includes(r));
const isAdmin = w => has(w, 'admin');
const can = (w, p, c = cfg()) => w.owner || ['admin', 'sup', 'cs'].some(r => w.roles.includes(r) && c.perm[r][p]);
const memberFor = (aid, uid) => !!one('SELECT 1 FROM bank_members WHERE src_aid=? AND src_uid=? AND active=1', aid, uid);

/* ================= doctors ================= */
const final = rs => { const r1 = rs.find(r => r.round === 1), r2 = rs.find(r => r.round === 2), g = cfg().gap; if (!r1) return null; if (!r2) return r1.final; return Math.abs(r1.final - r2.final) >= g ? Math.max(r1.final, r2.final) : Math.round((r1.final + r2.final) / 2); };
const reviews = id => all('SELECT r.*, COALESCE(m.name, ?) by_name FROM bank_reviews r LEFT JOIN bank_members m ON m.id=r.member_id WHERE r.doctor_id=? ORDER BY round', 'الأدمن', id).map(r => ({ ...r, scores: J(r.scores, {}) }));
function audit(id, text) { const d = one('SELECT history FROM bank_doctors WHERE id=?', id); if (!d) return; const h = J(d.history); h.push({ at: Date.now(), t: text }); run('UPDATE bank_doctors SET history=?, updated_at=? WHERE id=?', JSON.stringify(h.slice(-60)), Date.now(), id); }
// a doctor working in an academy who applies again = الخونة 🐍
function workingMatch(d) {
  const ph = new Set([digits(d.phone), digits(d.wa)].filter(x => x.length >= 10)), tgid = d.tg_id && String(d.tg_id), tgu = (d.tg_user || '').toLowerCase().replace(/^@/, '');
  for (const a of D.academies(true)) { try {
    for (const u of D.open(a.id).prepare("SELECT id, phone, whatsapp, tg_id, tg_username FROM users WHERE role='doctor' AND active=1").all())
      if ((tgid && String(u.tg_id) === tgid) || (tgu && (u.tg_username || '').toLowerCase() === tgu) || [u.phone, u.whatsapp].some(p => p && ph.has(digits(p)))) return { aid: a.id, uid: u.id };
  } catch {} }
  return null;
}
// every academy doctor is in the bank as "شغال معانا" (now and whenever a new one is added)
// v2.19 one file per doctor even when he works in both academies (same phone / WhatsApp / Telegram)
const acadsOf = d => { const l = J(d.acads, []); if (d.acad_aid && !l.some(x => x.aid === d.acad_aid)) l.unshift({ aid: d.acad_aid, uid: d.acad_uid }); return l; };
function sameDoctor(u) {
  const ph = [u.phone, u.whatsapp].map(digits).filter(x => x.length >= 10), tgid = u.tg_id && String(u.tg_id);
  return all('SELECT * FROM bank_doctors WHERE imported=1').find(d => (tgid && String(d.tg_id) === tgid) || [d.phone, d.wa].some(p => p && ph.includes(digits(p))));
}
function importUser(aid, u, dr = {}) {
  if (one('SELECT 1 FROM bank_doctors WHERE acad_aid=? AND acad_uid=?', aid, u.id) || all("SELECT acads FROM bank_doctors WHERE acads IS NOT NULL").some(d => J(d.acads, []).some(x => x.aid === aid && x.uid === u.id))) return;
  const ex = sameDoctor(u);
  if (ex) { const l = acadsOf(ex); l.push({ aid, uid: u.id }); run('UPDATE bank_doctors SET acads=?, updated_at=? WHERE id=?', JSON.stringify(l), Date.now(), ex.id); return; }
  const subs = (() => { try { return D.open(aid).prepare("SELECT s.name FROM doctor_subjects ds JOIN subjects s ON s.id=ds.subject_id WHERE ds.doctor_id=? AND ds.status='approved'").all(u.id).map(r => r.name); } catch { return []; } })();
  const n = Date.now();
  run("INSERT INTO bank_doctors(name,phone,wa,tg_id,tg_user,subjects,daily,status,imported,acad_aid,acad_uid,created_at,updated_at,submitted_at) VALUES(?,?,?,?,?,?,?,'work',1,?,?,?,?,?)",
    u.name, u.phone || null, u.whatsapp || null, u.tg_id || null, u.tg_username || null, JSON.stringify(subs), dr.capacity || null, aid, u.id, n, n, n);
}
function dedupeImported() {
  const ds = all('SELECT * FROM bank_doctors WHERE imported=1 ORDER BY id');
  for (const d of ds) { if (!one('SELECT 1 FROM bank_doctors WHERE id=?', d.id)) continue;
    const ph = [d.phone, d.wa].map(digits).filter(x => x.length >= 10);
    for (const o of ds) { if (o.id <= d.id || !one('SELECT 1 FROM bank_doctors WHERE id=?', o.id)) continue;
      if (!((d.tg_id && String(o.tg_id) === String(d.tg_id)) || [o.phone, o.wa].some(p => p && ph.includes(digits(p))))) continue;
      const cur = one('SELECT * FROM bank_doctors WHERE id=?', d.id), l = acadsOf(cur); for (const x of acadsOf(o)) if (!l.some(y => y.aid === x.aid)) l.push(x);
      run('UPDATE bank_doctors SET acads=?, subjects=? WHERE id=?', JSON.stringify(l), JSON.stringify([...new Set([...J(cur.subjects), ...J(o.subjects)])]), d.id);
      run('UPDATE bank_samples SET doctor_id=? WHERE doctor_id=?', d.id, o.id); run('UPDATE bank_calls SET doctor_id=? WHERE doctor_id=?', d.id, o.id); run('UPDATE bank_msgs SET doctor_id=? WHERE doctor_id=?', d.id, o.id);
      run('DELETE FROM bank_doctors WHERE id=?', o.id); } }
}
function importAll() {
  for (const a of D.academies(true)) { try { const db = D.open(a.id); for (const u of db.prepare("SELECT u.*, d.capacity FROM users u LEFT JOIN doctors d ON d.user_id=u.id WHERE u.role='doctor'").all()) importUser(a.id, u, u); } catch (e) { console.error('bank import', e.message); } }
  dedupeImported();
}
// share applications among supervisors (not paused, never the same person twice for one doctor)
// v2.21.1 hand out every waiting application that nobody holds (e.g. it came in before any supervisor existed)
function assignPending() {
  let n = 0;
  // v2.50 the ones who said no BEFORE this update: lined up («wait»), and let in a few a day so the supervisors don't get a pile at once
  if (!one("SELECT 1 x FROM bank_settings WHERE key='v250_dec_eval'")) { run("INSERT OR REPLACE INTO bank_settings(key,value) VALUES('v250_dec_eval','1')"); for (const x of all("SELECT id FROM bank_doctors WHERE status='dec' AND eval_st IS NULL")) if (hasSample(x.id)) run("UPDATE bank_doctors SET eval_st='wait' WHERE id=?", x.id); }
  { const day = L.dayStr(), k = one("SELECT value FROM bank_settings WHERE key='v250_dec_day'"); if (!k || k.value !== day) { run("INSERT OR REPLACE INTO bank_settings(key,value) VALUES('v250_dec_day',?)", day);
    for (const x of all("SELECT id FROM bank_doctors WHERE status='dec' AND eval_st='wait' ORDER BY COALESCE(submitted_at, created_at) DESC LIMIT 4")) { run('UPDATE bank_doctors SET eval_st=NULL WHERE id=?', x.id); decEval(x.id); } } }
  for (const d of all("SELECT id, status, eval_st FROM bank_doctors d WHERE COALESCE(d.eval_st,d.status) IN ('q1','q2') AND NOT EXISTS (SELECT 1 FROM bank_assign a WHERE a.doctor_id=d.id AND a.round=(CASE COALESCE(d.eval_st,d.status) WHEN 'q1' THEN 1 ELSE 2 END)) ORDER BY urg DESC, created_at")) {
    const rd = (d.eval_st || d.status) === 'q1' ? 1 : 2; assign(d.id, rd); if (one('SELECT 1 FROM bank_assign WHERE doctor_id=? AND round=?', d.id, rd)) n++;
  }
  return n + balance();
}
// keep the waiting lists even: whoever has 2+ more than a colleague hands his newest waiting ones over
const PEND = "FROM bank_assign a JOIN bank_doctors d ON d.id=a.doctor_id WHERE a.member_id=? AND COALESCE(d.eval_st,d.status) IN ('q1','q2') AND a.round=(CASE COALESCE(d.eval_st,d.status) WHEN 'q1' THEN 1 ELSE 2 END) AND NOT EXISTS (SELECT 1 FROM bank_reviews r WHERE r.doctor_id=a.doctor_id AND r.round=a.round)";
function balance() {
  const sups = all('SELECT * FROM bank_members WHERE active=1 AND paused=0').filter(m => J(m.roles).includes('sup')); if (sups.length < 2) return 0;
  let moved = 0;
  for (let guard = 0; guard < 500; guard++) {
    const ld = sups.map(m => ({ m, n: one('SELECT COUNT(*) n ' + PEND, m.id).n })).sort((a, b) => a.n - b.n || a.m.id - b.m.id);
    const lo = ld[0], hi = ld[ld.length - 1]; if (hi.n - lo.n <= 1) break;
    const cand = all('SELECT a.doctor_id, a.round ' + PEND + ' ORDER BY a.at DESC', hi.m.id).find(x => !one('SELECT 1 FROM bank_reviews WHERE doctor_id=? AND member_id=?', x.doctor_id, lo.m.id));
    if (!cand) { sups.splice(sups.indexOf(lo.m), 1); if (sups.length < 2) break; continue; }
    run('UPDATE bank_assign SET member_id=?, at=? WHERE doctor_id=? AND round=?', lo.m.id, Date.now(), cand.doctor_id, cand.round); moved++;
  }
  return moved;
}
function assign(docId, round) {
  if (one('SELECT 1 FROM bank_assign WHERE doctor_id=? AND round=?', docId, round)) return;
  const done = new Set(all('SELECT member_id FROM bank_reviews WHERE doctor_id=?', docId).map(r => r.member_id));
  const sups = all('SELECT * FROM bank_members WHERE active=1 AND paused=0').filter(m => J(m.roles).includes('sup') && !done.has(m.id));
  if (!sups.length) return;
  const load = m => one("SELECT COUNT(*) n FROM bank_assign a JOIN bank_doctors d ON d.id=a.doctor_id WHERE a.member_id=? AND COALESCE(d.eval_st,d.status) IN ('q1','q2') AND NOT EXISTS (SELECT 1 FROM bank_reviews r WHERE r.doctor_id=a.doctor_id AND r.round=a.round)", m.id).n;
  const today = m => one('SELECT COUNT(*) n FROM bank_assign WHERE member_id=? AND at>=?', m.id, L.dayStart()).n;
  sups.sort((a, b) => load(a) - load(b) || today(a) - today(b) || a.id - b.id);
  run('INSERT INTO bank_assign(doctor_id,round,member_id,at) VALUES(?,?,?,?)', docId, round, sups[0].id, Date.now());
}
function reassignFrom(memberId) {
  for (const a of all("SELECT a.* FROM bank_assign a JOIN bank_doctors d ON d.id=a.doctor_id WHERE a.member_id=? AND COALESCE(d.eval_st,d.status) IN ('q1','q2') AND NOT EXISTS (SELECT 1 FROM bank_reviews r WHERE r.doctor_id=a.doctor_id AND r.round=a.round)", memberId)) {
    run('DELETE FROM bank_assign WHERE doctor_id=? AND round=?', a.doctor_id, a.round); assign(a.doctor_id, a.round);
  }
}
// v2.50 a doctor who said no himself still gets evaluated when he sent a sample: the owner may like him and talk to him again
function decEval(id) {
  const d = one('SELECT * FROM bank_doctors WHERE id=?', id); if (!d || d.status !== 'dec' || d.eval_st || !hasSample(d.id)) return false;
  const rs = reviews(d.id), r1 = rs.find(r => r.round === 1), st = !r1 ? 'q1' : rs.length >= 2 ? 'done' : r1.final >= cfg().t1 ? 'q2' : 'done';
  run('UPDATE bank_doctors SET eval_st=? WHERE id=?', st, d.id); if (st !== 'done') { assign(d.id, st === 'q1' ? 1 : 2); audit(d.id, 'رفض بنفسه، ودخل التقييم برضو علشان لو عجبنا نتفاوض معاه'); } return true;
}
function setStatus(d, st, by, extra = {}) {
  run('UPDATE bank_doctors SET status=?, decided_at=?, updated_at=? WHERE id=?', st, Date.now(), Date.now(), d.id);
  if (st !== 'dec') run('UPDATE bank_doctors SET eval_st=NULL WHERE id=? AND eval_st IS NOT NULL', d.id); // v2.50
  if (st === 'q1') assign(d.id, 1); if (st === 'q2') assign(d.id, 2); if (st === 'dec') decEval(d.id);
  audit(d.id, `${by}: الحالة بقت «${ST[st]}»${extra.note ? ` — ${extra.note}` : ''}`);
  const key = { work: 'ok', res: 'wait', rej: 'rej' }[st];
  if (key && d.tg_id && !extra.silent) { const c = cfg(); tgSend(d.tg_id, c.msgs[key].replace(/\{الاسم\}/g, (d.name || '').replace(/^د\.?\s*/, '')).replace(/\{المدة\}/g, c.reap), sampleKb(true)).then(() => st === 'work' ? sendOnboarding(d.tg_id) : null).catch(() => null); }
}
const scoreOf = (d, rs) => (d.adm_pct != null ? d.adm_pct : final(rs || reviews(d.id))); // v2.50 the admin's % is the final word
function row(d, w, c, opt = {}) {
  const rs = reviews(d.id), f = scoreOf(d, rs), smp = all('SELECT id, kind, subject, created_at FROM bank_samples WHERE doctor_id=? ORDER BY id', d.id), phones = can(w, 'phones', c);
  const ac = acadsOf(d).map(x => (D.academy(x.aid) || {}).name).filter(Boolean).join(' و ') || null;
  const out = { id: d.id, name: d.name, study: d.study, taught: d.taught, subjects: J(d.subjects), daily: d.daily, agree: d.agree, oc: d.oc, objection: d.objection, status: d.status, status_label: ST[d.status],
    trt: !!d.trt, urg: !!d.urg, ban: !!d.ban, imported: !!d.imported, academy: ac, step: d.status === 'inc' ? d.step : null, score: f, gap: rs.length === 2 && Math.abs(rs[0].final - rs[1].final) >= c.gap,
    prev: J(d.history).some(h => /قدّم تاني/.test(h.t)), new_sample: !!d.new_sample_at, samples: smp, created_at: d.created_at, submitted_at: d.submitted_at, dec_cat: d.dec_cat, dec_text: d.dec_text,
    sup_score: final(rs), adm_pct: d.adm_pct ?? null, adm_by: d.adm_by || null, adm_at: d.adm_at || null, adm_note: d.adm_note || null, eval_st: d.eval_st || null }; // v2.50
  if (phones) Object.assign(out, { phone: d.phone, wa: d.wa, tg_user: d.tg_user });
  // a supervisor never sees a colleague's score (unless allowed)
  if (!w.owner && !w.roles.includes('admin') && !can(w, 'other', c) && rs.some(r => r.member_id !== w.id)) { const mine = rs.find(r => r.member_id === w.id); out.score = mine ? mine.final : null; out.gap = false; }
  if (!w.owner && !w.roles.includes('admin')) { if (d.adm_pct != null && out.score === d.adm_pct && !can(w, 'other', c)) out.score = final(rs); Object.assign(out, { adm_pct: null, adm_by: null, adm_note: null }); } // v2.50 the admin's % is for the admins
  if (opt.full) {
    const mine = r => !w.owner && r.member_id === w.id;
    out.reviews = rs.filter(r => w.owner || isAdmin(w) && can(w, 'admin', c) || mine(r) && can(w, 'own', c) || !mine(r) && can(w, 'other', c)).map(r => ({ round: r.round, by: r.by_name, scores: r.scores, suggested: r.suggested, final: r.final, note: r.note, at: r.created_at }));
    out.calls = all('SELECT * FROM bank_calls WHERE doctor_id=? ORDER BY id DESC', d.id); out.history = J(d.history).slice(-30).reverse();
    if (d.acad_aid && d.acad_uid) { try { out.perf = D.withAcademy(d.acad_aid, () => { const s = L.doctorStats(d.acad_uid); return { n: s.delivered, score: s.score && typeof s.score === 'object' ? Math.round(s.score.total ?? s.score.pct ?? 0) : (typeof s.score === 'number' ? Math.round(s.score) : null), late: s.assigned ? Math.round(s.lateEver / s.assigned * 100) : 0 }; }); } catch {} }
  }
  return out;
}
function filtered(f, w, c) {
  let ds = all('SELECT * FROM bank_doctors ORDER BY id DESC');
  if (!can(w, 'status', c)) ds = ds.filter(d => d.status !== 'rej');
  const q = String(f.q || '').trim(), qd = digits(q);
  return ds.map(d => ({ d, f: scoreOf(d) })).filter(({ d, f: sc }) => {
    if (f.sub && !J(d.subjects).includes(f.sub)) return false;
    if (q && !(String(d.name || '').includes(q) || (qd.length >= 4 && [d.phone, d.wa].some(p => digits(p).includes(qd))))) return false;
    if (f.st) { const st = f.st; if (st === 'incs' ? !(d.status === 'inc' && hasSample(d.id)) : st === 'trt' ? !d.trt : st === 'ban' ? !d.ban : st === 'out' ? !['dec', 'inc'].includes(d.status) : st === 'decr' ? !(d.status === 'dec' && sc != null) : st === 'none' ? !(['q1'].includes(d.status) && !sc) : d.status !== st) return false; }
    if (f.min && (sc || 0) < Number(f.min)) return false;
    if (f.ag) { if (f.ag.startsWith('oc:') ? d.oc !== f.ag.slice(3) : d.agree !== f.ag) return false; }
    return true;
  }).sort((a, b) => f.sort === 'new' ? b.d.id - a.d.id : (b.f ?? -1) - (a.f ?? -1)).map(x => x.d);
}
function claudeReport(f, w) {
  const c = cfg(), ds = filtered(f, w, c), avg = (rs, k) => rs.length ? (rs.reduce((s, r) => s + (Number(r.scores[k]) || 0), 0) / rs.length).toFixed(1) : '-';
  let t = `تقرير بنك الدكاترة — ${f.sub || 'كل المواد'}${f.st ? ` — ${ST[f.st] || f.st}` : ''} — ${ds.length} دكتور\nالمعايير من 10 · الأوزان: الشرح ${c.w.exp}% · الإلقاء ${c.w.del}% · العرض والكتابة ${c.w.pre}% · الصوت ${c.w.snd}% · الريت ${c.w.rate}%\n\n`;
  t += ds.map((d, i) => { const rs = reviews(d.id), sc = scoreOf(d, rs), r = row(d, { ...w, owner: true }, c, { full: true }); // v2.50 the admin's % is the final score
    return `${i + 1}) ${d.name} | ${ST[d.status]}${r.academy ? ' في ' + r.academy : ''}${d.trt ? ' | الخونة' : ''}\n   الدرجة النهائية: ${sc ?? 'لسه ما اتقيّمش'}${sc != null ? '%' : ''}${d.adm_pct != null ? ` (نسبة الأدمن · المشرفين ${final(rs) ?? '—'}${final(rs) != null ? '%' : ''})` : ''} | الشرح ${avg(rs, 'exp')} · الإلقاء ${avg(rs, 'del')} · العرض ${avg(rs, 'pre')} · الصوت ${avg(rs, 'snd')}\n   ${d.study || '—'} · ريت يومي ${d.daily || '—'} محاضرات · المواد: ${J(d.subjects).join('، ') || '—'}${r.perf ? `\n   أداء فعلي معانا: ${r.perf.n ?? '—'} محاضرة · تقييم ${r.perf.score ?? '—'}% · تأخير ${r.perf.late}%` : ''}\n   الشروط: ${AG[d.agree] || '—'}${d.oc ? ' (على ' + d.oc + ')' : ''}${d.objection ? ' — ' + d.objection : ''}${d.dec_cat ? `\n   رفض: ${d.dec_cat} — ${d.dec_text || ''}` : ''}`; }).join('\n\n');
  return t + '\n\nالمطلوب: رتّب لي أنسب الدكاترة، مع مقارنة اللي شغالين معانا باللي في الاحتياطي، وقول السبب.';
}

/* ================= supervision ================= */
const dayOf = t => L.dayStr(t);
// every review a supervisor made, optionally between two days (inclusive, Cairo days)
function memberReviews(mid, from, to) {
  const ok = x => /^\d{4}-\d{2}-\d{2}$/.test(x || '');
  let f = ok(from) ? from : null, t = ok(to) ? to : null; if (f && t && f > t) [f, t] = [t, f];
  const r0 = f ? L.dayStart(Date.parse(f + 'T12:00:00Z')) : 0, r1 = t ? L.dayStart(Date.parse(t + 'T12:00:00Z')) + L.DAY : 9e15;
  const rv = all('SELECT r.*, d.name, d.subjects, d.status FROM bank_reviews r JOIN bank_doctors d ON d.id=r.doctor_id WHERE r.member_id=? AND r.created_at>=? AND r.created_at<? ORDER BY r.created_at DESC', mid, r0, r1);
  const per = {}; for (const r of rv) { const d = dayOf(r.created_at); per[d] = (per[d] || 0) + 1; }
  const total = one('SELECT COUNT(*) n FROM bank_reviews WHERE member_id=?', mid).n;
  return { from: f, to: t, count: rv.length, total, r1: rv.filter(r => r.round === 1).length, r2: rv.filter(r => r.round === 2).length,
    avg: rv.length ? Math.round(rv.reduce((s, r) => s + r.final, 0) / rv.length) : null, overrides: rv.filter(r => r.final !== r.suggested).length,
    per_day: Object.entries(per).sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([day, n]) => ({ day, n })),
    reviews: rv.map(r => ({ id: r.id, doctor_id: r.doctor_id, name: r.name, subjects: J(r.subjects), round: r.round, suggested: r.suggested, final: r.final, note: r.note, at: r.created_at, day: dayOf(r.created_at), status: r.status, status_label: ST[r.status] })) };
}
// v2.26 who applied in a period, what happened to them, and every status change that happened in it
function applications(r0, r1) {
  const ds = all('SELECT id, name, subjects, status, created_at, submitted_at, history FROM bank_doctors WHERE imported=0 AND created_at>=? AND created_at<? ORDER BY created_at DESC', r0, r1);
  const now = {}, subj = {}, per = {}; for (const d of ds) { now[d.status] = (now[d.status] || 0) + 1; per[dayOf(d.created_at)] = (per[dayOf(d.created_at)] || 0) + 1; if (d.status !== 'inc') for (const s of J(d.subjects)) subj[s] = (subj[s] || 0) + 1; }
  const LBL = Object.fromEntries(Object.entries(ST).map(([k, v]) => [v, k])), moves = {}; let again = 0, samples = 0;
  for (const d of all('SELECT history FROM bank_doctors WHERE updated_at>=?', r0)) for (const h of J(d.history)) { if (h.at < r0 || h.at >= r1) continue;
    const m = /الحالة بقت «(.+?)»/.exec(h.t); if (m && LBL[m[1]]) moves[LBL[m[1]]] = (moves[LBL[m[1]]] || 0) + 1; if (/قدّم تاني/.test(h.t)) again++; if (/بعت عينة جديدة/.test(h.t)) samples++; }
  return { applied: ds.length, complete: ds.filter(d => d.status !== 'inc').length, incomplete: now.inc || 0, again, new_samples: samples,
    r1: one('SELECT COUNT(*) n FROM bank_reviews WHERE round=1 AND created_at>=? AND created_at<?', r0, r1).n, r2: one('SELECT COUNT(*) n FROM bank_reviews WHERE round=2 AND created_at>=? AND created_at<?', r0, r1).n,
    now, moves, labels: ST, subjects: Object.entries(subj).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })), per_day: Object.entries(per).sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([day, n]) => ({ day, n })),
    list: ds.slice(0, 400).map(d => ({ id: d.id, name: d.name, subjects: J(d.subjects), status: d.status, label: ST[d.status], at: d.created_at, day: dayOf(d.created_at) })) };
}
function supervision(from, to) {
  const c = cfg(), T = Date.now(), t0 = L.dayStart(T), r0 = L.dayStart(Date.parse(from + 'T12:00:00Z')), r1 = L.dayStart(Date.parse(to + 'T12:00:00Z')) + L.DAY; // v2.41 the academy's time zone (was fixed at +3)
  const today = { applied: one('SELECT COUNT(*) n FROM bank_doctors WHERE imported=0 AND created_at>=?', t0).n, incomplete: one("SELECT COUNT(*) n FROM bank_doctors WHERE status='inc' AND created_at>=?", t0).n,
    r1: one('SELECT COUNT(*) n FROM bank_reviews WHERE round=1 AND created_at>=?', t0).n, r2: one('SELECT COUNT(*) n FROM bank_reviews WHERE round=2 AND created_at>=?', t0).n,
    adm: all("SELECT history FROM bank_doctors WHERE status='adm'").filter(d => J(d.history).some(h => h.at >= t0 && /مستني الأدمنز/.test(h.t))).length,
    pending: one("SELECT COUNT(*) n FROM bank_doctors WHERE status IN ('q1','q2')").n, new_samples: one('SELECT COUNT(*) n FROM bank_doctors WHERE new_sample_at IS NOT NULL').n };
  const days = []; for (let t = r0 + 12 * L.H; t < r1 && t <= T + L.DAY; t += L.DAY) days.push(dayOf(t));
  const sups = all('SELECT * FROM bank_members WHERE active=1').filter(m => J(m.roles).includes('sup')).map(m => {
    const rv = all('SELECT * FROM bank_reviews WHERE member_id=?', m.id), inR = rv.filter(r => r.created_at >= r0 && r.created_at < r1);
    const per = Object.fromEntries(days.map(d => [d, 0])); for (const r of inR) { const d = dayOf(r.created_at); if (d in per) per[d]++; }
    const low = days.filter(d => d < dayOf(T) && per[d] < c.quota).map(d => ({ day: d, n: per[d] }));
    const dd = one('SELECT * FROM bank_ded WHERE member_id=? AND from_day=? AND to_day=? ORDER BY id DESC', m.id, from, to);
    return { id: m.id, name: m.name, paused: !!m.paused, in_range: inR.length, total: rv.length, avg: rv.length ? Math.round(rv.reduce((s, r) => s + r.final, 0) / rv.length) : null,
      overrides: rv.filter(r => r.final !== r.suggested).length, pending: one("SELECT COUNT(*) n FROM bank_assign a JOIN bank_doctors d ON d.id=a.doctor_id WHERE a.member_id=? AND COALESCE(d.eval_st,d.status) IN ('q1','q2') AND NOT EXISTS (SELECT 1 FROM bank_reviews r WHERE r.doctor_id=a.doctor_id AND r.round=a.round)", m.id).n,
      low, deduction: low.length * c.ded, ded_status: dd ? dd.status : null, reasons: all('SELECT day, reason, created_at FROM bank_late WHERE member_id=? ORDER BY id DESC LIMIT 5', m.id) };
  });
  const all_avg = sups.filter(s => s.avg != null); const mean = all_avg.length ? all_avg.reduce((s, x) => s + x.avg, 0) / all_avg.length : null;
  for (const s of sups) s.high = mean != null && s.avg != null && s.avg - mean >= 10;
  const stale = all("SELECT d.id, d.name, a.member_id, a.at, m.name sup FROM bank_assign a JOIN bank_doctors d ON d.id=a.doctor_id LEFT JOIN bank_members m ON m.id=a.member_id WHERE COALESCE(d.eval_st,d.status) IN ('q1','q2') AND a.at<? AND NOT EXISTS (SELECT 1 FROM bank_reviews r WHERE r.doctor_id=a.doctor_id AND r.round=a.round)", T - c.stale * L.H);
  const unassigned = one("SELECT COUNT(*) n FROM bank_doctors d WHERE COALESCE(d.eval_st,d.status) IN ('q1','q2') AND NOT EXISTS (SELECT 1 FROM bank_assign a WHERE a.doctor_id=d.id AND a.round=(CASE COALESCE(d.eval_st,d.status) WHEN 'q1' THEN 1 ELSE 2 END))").n;
  return { today, sups, stale, unassigned, quota: c.quota, ded: c.ded, days, apps: applications(r0, r1) };
}


/* ================= subjects at risk ================= */
// per subject across all academies: how many working doctors, how loaded they are, lateness, reserve depth
function risk() {
  const T = Date.now(), m0 = T - 30 * L.DAY, w0 = T - 7 * L.DAY, S = {};
  const get = n => (S[n] ||= { subject: n, doctors: new Map(), exc: new Set(), lec30: 0, late30: 0, open: 0 });
  const c = cfg(); for (const n of subjects()) get(n);
  for (const a of D.academies(true)) {
    let db; try { db = D.open(a.id); } catch { continue; }
    const dl = D.withAcademy(a.id, () => L.deadline());
    const caps = Object.fromEntries(db.prepare("SELECT u.id, COALESCE(d.capacity,3) cap FROM users u JOIN doctors d ON d.user_id=u.id WHERE u.role='doctor' AND u.active=1").all().map(r => [r.id, r.cap]));
    const week = Object.fromEntries(db.prepare('SELECT doctor_id, COUNT(*) n FROM lectures WHERE sent_at>=? GROUP BY doctor_id').all(w0).map(r => [r.doctor_id, r.n]));
    for (const r of db.prepare("SELECT ds.doctor_id, COALESCE(ds.staff_level, ds.level) level, s.name FROM doctor_subjects ds JOIN subjects s ON s.id=ds.subject_id WHERE ds.status='approved' AND s.active=1").all()) {
      if (!(r.doctor_id in caps)) continue;
      const cap = caps[r.doctor_id] * 6, used = week[r.doctor_id] || 0; // capacity per day × 6 working days
      get(r.name).doctors.set(`${a.id}:${r.doctor_id}`, { load: cap ? used / cap : 0 });
      if (r.level === 'excellent') get(r.name).exc.add(`${a.id}:${r.doctor_id}`);
    }
    let ls = []; try { ls = db.prepare('SELECT l.sent_at, l.video_at, l.q_at, s.name FROM lectures l JOIN subjects s ON s.id=l.subject_id WHERE l.sent_at>=?').all(m0); } catch {}
    for (const l of ls) { const x = get(l.name); x.lec30++; const done = l.video_at && l.q_at ? Math.max(l.video_at, l.q_at) : null;
      if (done ? done - l.sent_at > dl : T - l.sent_at > dl) x.late30++; if (!done) x.open++; }
  }
  const bank = all("SELECT id, status, subjects FROM bank_doctors WHERE status IN ('res','adm','q1','q2') AND ban=0").map(d => ({ ...d, score: final(reviews(d.id)) }));
  const out = [];
  for (const x of Object.values(S)) {
    const n = x.doctors.size, loads = [...x.doctors.values()].map(d => d.load), avg = n ? loads.reduce((s, v) => s + v, 0) / n : 0, busy = loads.filter(v => v >= 0.85).length;
    const reserve = bank.filter(d => ['res', 'adm'].includes(d.status) && J(d.subjects).includes(x.subject)).length, pending = bank.filter(d => ['q1', 'q2'].includes(d.status) && J(d.subjects).includes(x.subject)).length;
    const excRes = bank.filter(d => ['res', 'adm'].includes(d.status) && (d.score || 0) >= c.exc && J(d.subjects).includes(x.subject)).length, exc = x.exc.size;
    const lateP = x.lec30 >= 3 ? Math.round(x.late30 / x.lec30 * 100) : 0, reasons = []; let lvl = 0;
    if (n === 0 && x.lec30) { reasons.push('مفيش ولا دكتور شغال فيها ومعتمد عليها'); lvl += 3; }
    else if (n === 1) { reasons.push('مفيش غير دكتور واحد شايلها'); lvl += 2; }
    if (n && avg >= 0.85) { reasons.push(`الدكاترة بتوعها مزحومين، شغالين بـ ${Math.round(avg * 100)}% من طاقتهم الأسبوع ده`); lvl += 2; }
    else if (busy && n > 1 && busy / n >= 0.5) { reasons.push(`${busy} من ${n} دكاترة فيها مزحومين الأسبوع ده`); lvl += 1; }
    if (lateP >= 20) { reasons.push(`${lateP}% من محاضراتها اتأخرت آخر 30 يوم (${x.late30} من ${x.lec30})`); lvl += lateP >= 40 ? 2 : 1; }
    if (exc < c.min_exc) { reasons.push(`${exc ? `فيها دكتور ممتاز واحد بس` : 'مفيش ولا دكتور ممتاز فيها'} (المطلوب ${c.min_exc} على الأقل)${excRes ? ` · في الاحتياطي ${excRes} بدرجة ${c.exc}% أو أكتر` : ''}`); lvl += exc ? 1 : 2; }
    if (!reserve && reasons.length) { reasons.push(pending ? `مفيش حد في الاحتياطي، و${pending} لسه مستنيين تقييم` : 'مفيش ولا دكتور في الاحتياطي'); lvl += 1; }
    if (reasons.length) out.push({ exc, exc_reserve: excRes, min_exc: c.min_exc, subject: x.subject, level: lvl >= 4 ? 'high' : lvl >= 2 ? 'mid' : 'low', score: lvl, reasons, doctors: n, load: Math.round(avg * 100), late: lateP, lectures: x.lec30, reserve, pending });
  }
  return out.sort((a, b) => b.score - a.score || a.subject.localeCompare(b.subject));
}

/* ================= recruitment bot ================= */
const TGAPI = () => process.env.TG_API || 'https://api.telegram.org';
const botToken = () => { const c = cfg(); return c.bot_token || process.env.RECRUIT_BOT_TOKEN || null; };
async function tg(method, body) {
  const t = botToken(); if (!t) return null;
  if (body && typeof body.text === 'string') body = { ...body, text: L.toEn(body.text) };
  try { const r = await fetch(`${TGAPI()}/bot${t}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }); const j = await r.json(); if (!j.ok) { lastErr = j.description; console.error('bank tg', method, j.description); } return j.ok ? j.result : null; } catch (e) { lastErr = e.message; return null; }
}
let lastErr = null;
const tgSend = (chat, text, extra = {}) => tg('sendMessage', { chat_id: chat, text, ...extra });
const ik = rows => ({ reply_markup: { inline_keyboard: rows } });
const pairs = a => { const r = []; for (let i = 0; i < a.length; i += 2) r.push(a.slice(i, i + 2)); return r; };
const state = tg_ => one('SELECT * FROM bank_bot WHERE tg_id=?', String(tg_));
const setState = (tg_, step, data = {}, docId) => run('INSERT INTO bank_bot(tg_id,doctor_id,step,data,at) VALUES(?,?,?,?,?) ON CONFLICT(tg_id) DO UPDATE SET doctor_id=COALESCE(excluded.doctor_id,bank_bot.doctor_id), step=excluded.step, data=excluded.data, at=excluded.at', String(tg_), docId || null, step, JSON.stringify(data), Date.now());
const STEP_LABEL = { name: 'كتابة الاسم', wa: 'رقم الواتساب', phone: 'رقم التليفون', taught: 'سؤال الشرح أونلاين', study: 'الحالة الدراسية', subjects: 'اختيار المواد', daily: 'عدد المحاضرات في اليوم', samples: 'رفع العينات', sample_subj: 'رفع العينات', system: 'نظام الشغل', agree: 'الموافقة على الشروط', oc: 'نوع الملاحظة', obj: 'تفاصيل الملاحظة' };
const docStep = (id, step) => run('UPDATE bank_doctors SET step=?, updated_at=? WHERE id=?', STEP_LABEL[step] || step, Date.now(), id);
// v2.48.1 «خلصت» on top and at the bottom: 40 subjects + 2 buttons, far under Telegram's 100
const subjKb = sel => { const done = [{ text: 'خلصت ✅', callback_data: 'bk:sbd' }]; return { inline_keyboard: [done, ...pairs(BOT_SUBJ.map((x, i) => ({ text: `${sel.has(x) ? '✓ ' : ''}${x}`.slice(0, 30), callback_data: `bk:sn:${i}` }))), done] }; };
// «خلصت» typed by hand (any spelling we've seen) counts as the button
const isDone = t => /^(خلصت|خلصط|خلصتت|خاصت|خلصنا|خلاص|تم|done|finish|finished)$/i.test(String(t || '').replace(/[^\p{L}]/gu, ''));
// which subjects a sample can be tagged with: his own; with none, the general list (legacy = the old buttons already sent: the old list)
const sampleSubs = (d, legacy) => { const own = J(d.subjects); return own.length ? own : legacy ? subjects() : BOT_SUBJ; };
const sampleSubjKb = d => ik(pairs(sampleSubs(d).slice(0, 40).map((x, i) => ({ text: String(x).slice(0, 30), callback_data: `bk:sz:${i}` }))));
const ASK_STEPS = ['name', 'taught', 'study', 'subjects', 'daily', 'samples', 'wa', 'phone', 'system', 'agree', 'oc', 'obj'];
// «خلصت» on the subjects: only from the subjects step (an old message pressed later goes back to where he is now)
function subjDone(chat, d, st) {
  d = one('SELECT * FROM bank_doctors WHERE id=?', d.id); if (!d || d.status !== 'inc') return null;
  const cur = (st || state(chat) || {}).step;
  if (cur && cur !== 'subjects' && (ASK_STEPS.includes(cur) || cur === 'sample_subj')) return ask(chat, cur === 'sample_subj' ? 'samples' : cur, d, { data: cur === 'sample_subj' ? {} : J((st || state(chat) || {}).data, {}) });
  if (!J(d.subjects).length) return tgSend(chat, 'اختار مادة واحدة على الأقل من الزراير، وبعدين دوس «خلصت ✅»', { reply_markup: subjKb(new Set()) });
  return ask(chat, 'daily', d);
}
// «خلصت» on the samples
function samplesDone(chat, d, st) {
  d = one('SELECT * FROM bank_doctors WHERE id=?', d.id); if (!d) return null;
  if (d.status !== 'inc') { setState(chat, 'done', {}, d.id); return tgSend(chat, 'تمام ✅ طلبك عندنا. لو عايز تبعت عينة تانية أو رسالة لينا، استخدم الزراير دي:', sampleKb()); }
  const cur = (st || state(chat) || {}).step;
  if (cur && !['samples', 'sample_subj'].includes(cur) && ['wa', 'phone', 'system', 'agree', 'oc', 'obj'].includes(cur)) return ask(chat, cur, d);
  if (!one('SELECT 1 FROM bank_samples WHERE doctor_id=?', d.id)) return tgSend(chat, 'ابعت عينة واحدة على الأقل (فيديو أو لينك)');
  return ask(chat, 'wa', d);
}
// v2.48.1 «خلصت» after an extra sample (the button had no answer)
function extraDone(chat, d) { setState(chat, 'done', {}, d.id); return tgSend(chat, 'تمام ✅ شكرًا يا دكتور.\nلو عايز تبعت عينة تانية أو رسالة لينا في أي وقت، استخدم الزراير دي:', sampleKb()); }

/* v2.48.1 📣 the main owner (or a bank admin) sends a voice, video, photo, file or text to this bot → he picks a group → it goes to all of them, copied as from the bot */
function bcDraftTable() { run('CREATE TABLE IF NOT EXISTS bank_bc_drafts(id INTEGER PRIMARY KEY, tg_id TEXT NOT NULL, member_id INTEGER, step TEXT NOT NULL, from_chat TEXT, msg_id INTEGER, kind TEXT, segs TEXT, seg TEXT, at INTEGER NOT NULL)'); }
const isBoss = mem => !!mem && (/^owner:/.test(mem.src_label || '') || J(mem.roles).includes('admin'));
const KIND_AR = { voice: 'فويس', audio: 'ملف صوتي', video_note: 'فيديو دايرة', video: 'فيديو', animation: 'فيديو قصير', photo: 'صورة', document: 'ملف', sticker: 'ستيكر', text: 'رسالة مكتوبة' };
const kindOf = m => ['voice', 'audio', 'video_note', 'video', 'animation', 'photo', 'document', 'sticker'].find(k => m[k]) || (m.text ? 'text' : null);
const OPEN_DRAFT = "('await','pick','confirm')";
async function bossMsg(chat, mem, m, text) {
  bcDraftTable();
  if (/^\/(send|bc)\b/i.test(text) || /^رسال[هة] جماعي[هة]$/.test(text)) {
    run(`DELETE FROM bank_bc_drafts WHERE tg_id=? AND step IN ${OPEN_DRAFT}`, chat); run("INSERT INTO bank_bc_drafts(tg_id,member_id,step,at) VALUES(?,?,'await',?)", chat, mem.id, Date.now());
    return tgSend(chat, '📣 ابعت الرسالة اللي عايزها توصل للدكاترة: فويس، أو فيديو، أو صورة، أو ملف، أو كلام مكتوب.\n(لو غيرت رأيك اكتب «إلغاء»)');
  }
  if (/^(إلغاء|الغاء|\/cancel)$/.test(text)) { if (run(`DELETE FROM bank_bc_drafts WHERE tg_id=? AND step IN ${OPEN_DRAFT}`, chat).changes) return tgSend(chat, 'اتلغت ✓'); return undefined; }
  const kind = kindOf(m); if (!kind || (kind === 'text' && /^\//.test(text))) return undefined;
  const wait = one("SELECT * FROM bank_bc_drafts WHERE tg_id=? AND step='await' AND at>? ORDER BY id DESC", chat, Date.now() - 30 * 60e3);
  const ap = state(chat), applying = ap && ap.step && ap.step !== 'done';
  // trying the application himself: his answers stay answers (a voice can't be one); «/send» first for anything else
  if (!wait && applying && !['voice', 'audio'].includes(kind)) return undefined;
  const segs = bcSegments().filter(x => x.n > 0);
  if (!segs.length) return tgSend(chat, 'مفيش دكاترة على البوت لسه.');
  run(`DELETE FROM bank_bc_drafts WHERE tg_id=? AND step IN ${OPEN_DRAFT}`, chat);
  const id = Number(run("INSERT INTO bank_bc_drafts(tg_id,member_id,step,from_chat,msg_id,kind,segs,at) VALUES(?,?,'pick',?,?,?,?,?)", chat, mem.id, chat, m.message_id, kind, JSON.stringify(segs.map(x => x.key)), Date.now()).lastInsertRowid);
  return tgSend(chat, `📣 الرسالة دي (${KIND_AR[kind]}) تتبعت لمين؟`, ik([...segs.map((x, i) => [{ text: `${x.label} (${x.n})`.slice(0, 60), callback_data: `bk:bcs:${id}:${i}` }]), [{ text: '❌ إلغاء', callback_data: `bk:bcn:${id}` }]]));
}
async function bossCb(chat, q) {
  bcDraftTable(); const mem = one('SELECT * FROM bank_members WHERE tg_id=? AND active=1', chat); if (!isBoss(mem)) return null;
  const [, k, idS, iS] = String(q.data || '').split(':'); const dr = one('SELECT * FROM bank_bc_drafts WHERE id=? AND tg_id=?', Number(idS), chat);
  if (!dr) return tgSend(chat, 'الرسالة دي مش متاحة، ابعتها تاني.');
  if (dr.step === 'sent') return tgSend(chat, 'الرسالة دي اتبعتت خلاص ✓');
  if (k === 'bcn') { run('DELETE FROM bank_bc_drafts WHERE id=?', dr.id); return tgSend(chat, 'اتلغت ✓'); }
  if (k === 'bcs') {
    const key = J(dr.segs)[Number(iS)], seg = key && bcSegments().find(x => x.key === key);
    if (!seg || !seg.n) return tgSend(chat, 'المجموعة دي مفيهاش حد دلوقتي، اختار غيرها.');
    run("UPDATE bank_bc_drafts SET step='confirm', seg=? WHERE id=?", key, dr.id);
    return tgSend(chat, `هتتبعت لـ ${seg.n} دكتور («${seg.label}»).\nاللي ما كمّلش التقديم هيلاقي تحتها زرار «كمّل التقديم من مكانك».\nمتأكد؟`, ik([[{ text: `✅ ابعت لـ ${seg.n} دكتور`, callback_data: `bk:bcy:${dr.id}` }], [{ text: '❌ إلغاء', callback_data: `bk:bcn:${dr.id}` }]]));
  }
  if (k === 'bcy') {
    if (dr.step !== 'confirm' || !dr.seg) return tgSend(chat, 'اختار المجموعة الأول.');
    if (!run("UPDATE bank_bc_drafts SET step='sent' WHERE id=? AND step='confirm'", dr.id).changes) return null; // pressed twice: sent once
    try {
      const r = await broadcast({ name: mem.name || 'الأدمن' }, dr.seg, `📣 ${KIND_AR[dr.kind] || 'رسالة'} اتبعت من البوت`, true, { from: dr.from_chat, msg: dr.msg_id, notify: (ok, bad) => tgSend(chat, `✅ خلص الإرسال: وصلت لـ ${ok} دكتور${bad ? `\nما وصلتش لـ ${bad} (غالبًا قافلين البوت أو مسحوه)` : ''}`) });
      return tgSend(chat, `⏳ بدأ الإرسال لـ ${r.total} دكتور، وهبعتلك هنا أول ما يخلص.`);
    } catch (e) { run("UPDATE bank_bc_drafts SET step='confirm' WHERE id=?", dr.id); return tgSend(chat, e.message || 'حصلت مشكلة، جرب تاني'); }
  }
  return null;
}
/* v2.49 Nerdio Doctors: the first question. «عندي طلبة وعايز أأمّن محتوايا» → 4 short questions → «دكاترة Nerdio» ← «الجداد» (NOT the bank)
   «عايز أنضم لتيم محاضرين Nerdio» → the application as before. Applicants who already have a file never see it. */
const NX_COUNT = ['أقل من 50', '50 – 200', '200 – 500', 'أكتر من 500'];
const nxT = () => run('CREATE TABLE IF NOT EXISTS bank_nx(id INTEGER PRIMARY KEY, tg_id TEXT UNIQUE NOT NULL, tg_user TEXT, name TEXT, phone TEXT, teaches TEXT, students TEXT, lead_ok INTEGER, lead_msg TEXT, created_at INTEGER, done_at INTEGER)');
const nxRow = chat => { nxT(); return one('SELECT * FROM bank_nx WHERE tg_id=?', String(chat)); };
const labelStep = l => (Object.entries(STEP_LABEL).find(([, v]) => v === l) || [])[0];
const hasSample = id => !!one('SELECT 1 x FROM bank_samples WHERE doctor_id=?', id);
function askPurpose(chat) {
  setState(chat, 'purpose', {});
  return tgSend(chat, String(cfg().msgs.purpose || DEF.msgs.purpose).slice(0, 3500), ik([[{ text: '1️⃣ عندي طلبة وعايز أأمّن محتوايا', callback_data: 'bk:p:own' }], [{ text: '2️⃣ عايز أنضم لتيم محاضرين Nerdio', callback_data: 'bk:p:team' }]]));
}
// «عايز أنضم لتيم المحاضرين»: his file + the intro + the application (one who has a file goes on from where he is)
async function startTeam(chat, from) {
  let d = one('SELECT * FROM bank_doctors WHERE tg_id=? AND imported=0 ORDER BY id DESC', String(chat));
  if (d && d.ban) return null;
  if (d && d.status !== 'inc') { setState(chat, 'done', {}, d.id); return tgSend(chat, 'أهلًا بيك تاني 👋 طلبك عندنا، والرد بيكون خلال 3 لـ 4 أيام عمل بالقبول أو بالرفض. لو عايز تبعت عينة جديدة دوس الزرار:', sampleKb()); }
  if (d && d.step) return ask(chat, labelStep(d.step) || 'name', d);
  const n = Date.now(), r = run("INSERT INTO bank_doctors(tg_id,tg_user,status,step,created_at,updated_at) VALUES(?,?,'inc',?,?,?)", String(chat), from && from.username ? '@' + from.username : null, STEP_LABEL.name, n, n);
  d = one('SELECT * FROM bank_doctors WHERE id=?', Number(r.lastInsertRowid));
  const intro = String(cfg().msgs.intro || '').trim(); if (intro) await tgSend(chat, intro.slice(0, 3500));
  return ask(chat, 'name', d);
}
function nxStart(chat, from) {
  nxT(); run('INSERT INTO bank_nx(tg_id,tg_user,created_at) VALUES(?,?,?) ON CONFLICT(tg_id) DO UPDATE SET tg_user=COALESCE(excluded.tg_user,bank_nx.tg_user), done_at=NULL', String(chat), from && from.username ? '@' + from.username : null, Date.now());
  return nxAsk(chat, 'nx_name');
}
function nxAsk(chat, step) {
  setState(chat, step, {});
  if (step === 'nx_name') return tgSend(chat, 'تمام 👌 هنسألك 4 أسئلة صغيرة، وبعدها فريق Nerdio هيتواصل معاك.\n\nاكتب اسمك بالكامل');
  if (step === 'nx_phone') return tgSend(chat, 'ابعت رقم موبايلك (واتساب) اللي نكلمك عليه، أو دوس «📱 ابعت رقمي» تحت 👇', { reply_markup: { keyboard: [[{ text: '📱 ابعت رقمي', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true } });
  if (step === 'nx_teach') return tgSend(chat, 'بتشرح إيه ولمين؟\nمثلًا: فارما لطلبة طب سنة تالتة', { reply_markup: { remove_keyboard: true } });
  if (step === 'nx_count') return tgSend(chat, 'عندك حوالي كام طالب؟', ik(pairs(NX_COUNT.map((x, i) => ({ text: x, callback_data: `bk:nc:${i}` })))));
  return askPurpose(chat);
}
const nxFirst = nx => String((nx && nx.name) || '').replace(/^(د|دكتور|dr)\.?\s*/i, '').trim().split(/\s+/)[0] || '';
const nxDoneMsg = (chat, nx) => tgSend(chat, String(cfg().msgs.nx_done || DEF.msgs.nx_done).replace(/\{الاسم\}/g, nxFirst(nx)).replace(/  +/g, ' ').slice(0, 3500), { reply_markup: { inline_keyboard: [[{ text: '🎓 عايز كمان أنضم لتيم محاضرين Nerdio', callback_data: 'bk:p:team' }]] }, disable_web_page_preview: true });
async function nxText(chat, step, m, text) {
  const nx = nxRow(chat); if (!nx) return askPurpose(chat);
  if (step === 'nx_done' || nx.done_at) { setState(chat, 'nx_done', {}); return nxDoneMsg(chat, nx); }
  if (step === 'nx_name') { if (text.length < 2 || /^\//.test(text)) return nxAsk(chat, 'nx_name'); run('UPDATE bank_nx SET name=? WHERE id=?', text.slice(0, 80), nx.id); return nxAsk(chat, 'nx_phone'); }
  if (step === 'nx_phone') { const p = String((m.contact && m.contact.phone_number) || text || ''); if (p.replace(/\D/g, '').length < 8) return tgSend(chat, 'الرقم ده شكله ناقص، ابعته تاني (ولو مش رقم مصري أو سعودي اكتبه بكود البلد)'); run('UPDATE bank_nx SET phone=? WHERE id=?', p.slice(0, 30), nx.id); return nxAsk(chat, 'nx_teach'); }
  if (step === 'nx_teach') { if (text.length < 2) return nxAsk(chat, 'nx_teach'); run('UPDATE bank_nx SET teaches=? WHERE id=?', text.slice(0, 300), nx.id); return nxAsk(chat, 'nx_count'); }
  if (step === 'nx_count') return text && !/^\//.test(text) ? nxFinish(chat, text.slice(0, 40)) : nxAsk(chat, 'nx_count');
  return askPurpose(chat);
}
// the last answer: into «دكاترة Nerdio» ← «الجداد» (customer service told on their bot), and the Nerdio message to him
async function nxFinish(chat, students) {
  const nx = nxRow(chat); if (!nx) return askPurpose(chat);
  if (nx.done_at) return nxDoneMsg(chat, nx); // pressed twice
  if (!run('UPDATE bank_nx SET students=?, done_at=? WHERE id=? AND done_at IS NULL', students, Date.now(), nx.id).changes) return nxDoneMsg(chat, nx);
  let r = { ok: false, msg: '' };
  try { r = await require('./ncare').addLeadFromBot({ name: nx.name || 'دكتور', phone: nx.phone, note: `بيشرح: ${nx.teaches || '-'} · عنده حوالي ${students} طالب`, tg: nx.tg_user }); } catch (e) { r = { ok: false, msg: e.message }; console.error('nx lead', e.message); }
  run('UPDATE bank_nx SET lead_ok=?, lead_msg=? WHERE id=?', r.ok ? 1 : 0, String(r.msg || '').replace(/<[^>]+>/g, '').slice(0, 300), nx.id);
  setState(chat, 'nx_done', {});
  return nxDoneMsg(chat, one('SELECT * FROM bank_nx WHERE id=?', nx.id));
}
async function ask(chat, step, d, st = {}) {
  setState(chat, step, st.data || {}, d && d.id); if (d) docStep(d.id, step);
  switch (step) {
    case 'name': return tgSend(chat, 'أهلًا بيك 👋\nهنسألك كام سؤال بسيط عشان نتعرف عليك.\n\nاكتب اسمك بالكامل');
    case 'wa': return tgSend(chat, 'ابعت رقم الواتساب بتاعك');
    case 'phone': return tgSend(chat, 'ورقم التليفون للمكالمات؟', ik([[{ text: 'نفس رقم الواتساب', callback_data: 'bk:same' }]]));
    case 'taught': return tgSend(chat, 'شرحت أونلاين أو قدمت كورسات قبل كده؟', ik([[{ text: 'أيوه', callback_data: 'bk:t:1' }, { text: 'لأ', callback_data: 'bk:t:0' }]]));
    case 'study': return tgSend(chat, 'إيه حالتك الدراسية دلوقتي؟', ik([STUDY.map((s, i) => ({ text: s, callback_data: `bk:s:${i}` }))]));
    case 'subjects': { const sel = new Set(J(d.subjects)); return tgSend(chat, 'اختار المواد اللي بتشرحها (تقدر تختار أكتر من مادة)، وبعدين دوس «خلصت ✅» (فوق أو تحت)', { reply_markup: subjKb(sel) }); }
    case 'daily': return tgSend(chat, 'كام محاضرة تقدر تشرحها في اليوم وتلتزم بيها؟', ik([[1, 2, 3, 4, 5].map(n => ({ text: n === 5 ? '5+' : String(n), callback_data: `bk:d:${n}` }))]));
    case 'samples': return tgSend(chat, '🎬 ابعت عينات الشرح:\n• فيديو بتشرح فيه: ابعته هنا، أو اعمله فوروارد من أي قناة أو جروب أو شات (تقدر تعمل فوروارد لكذا فيديو مرة واحدة)\n• أو لينك فيديو على يوتيوب\n• أو لينك قناتك على يوتيوب\n\nلو الفوروارد مش راضي (القناة قافلة الفوروارد)، ابعت اللينك أو نزّل الفيديو وابعته.\n\n'+PRIVACY+'\n\nبعد كل عينة هنسألك هي تبع أنهي مادة من المواد اللي اخترتها.\nابعت براحتك، ولما تخلص دوس «خلصت»', ik([[{ text: 'خلصت ✅', callback_data: 'bk:smd' }]]));
    case 'system': return tgSend(chat, cfg().msgs.system).then(() => ask(chat, 'agree', d));
    case 'agree': return tgSend(chat, 'موافق على نظام الشغل والشروط دي؟', ik([[{ text: 'موافق على كل حاجة', callback_data: 'bk:a:yes' }], [{ text: 'موافق بس عندي ملاحظة', callback_data: 'bk:a:note' }], [{ text: 'مش موافق', callback_data: 'bk:a:no' }]]));
    case 'oc': return tgSend(chat, d.agree === 'no' ? 'مش موافق على إيه؟' : 'الملاحظة على إيه؟', ik(pairs(OC.map((o, i) => ({ text: o, callback_data: `bk:o:${i}` })))));
    case 'obj': return tgSend(chat, 'اكتب ملاحظتك بالتفصيل');
  }
}
const sampleKb = (reply) => ik([...(reply ? [[{ text: '↩️ ابعت رد', callback_data: 'bk:msg' }]] : []), [{ text: '📤 ابعت عينة تانية', callback_data: 'bk:sample' }, { text: '✉️ ابعت رسالة', callback_data: 'bk:msg' }]]);
async function finish(chat, d) {
  const n = Date.now(), cur = one('SELECT * FROM bank_doctors WHERE id=?', d.id);
  const m = workingMatch(cur); if (m && !cur.imported) run('UPDATE bank_doctors SET trt=1 WHERE id=?', d.id);
  run("UPDATE bank_doctors SET status=?, step=NULL, submitted_at=?, updated_at=? WHERE id=?", cur.status === 'inc' ? 'q1' : cur.status, n, n, d.id);
  if (cur.status === 'inc') { assign(d.id, 1); audit(d.id, 'خلّص التقديم من البوت'); }
  setState(chat, 'done', {}, d.id);
  return tgSend(chat, 'شكرًا 🙏 طلبك وصل.\n⏳ هنرد عليك خلال 3 لـ 4 أيام عمل بالقبول أو بالرفض، والرد مضمون في الحالتين.\n\nلو عايز تبعت عينة تانية أو رسالة لينا في أي وقت، استخدم الزراير دي:', sampleKb());
}
// v2.23 samples: sent, forwarded (single or several at once), video notes, animations, or a link anywhere in the text/caption
const PRIVACY = '🔒 العينة دي مش هتستخدم في أي حاجة غير التقييم بس، ومش هتتنشر ولا هتتبعت لحد برة فريق التقييم.';
function sampleOf(m) {
  const v = m.video || m.animation || m.video_note;
  if (v) return { kind: 'video', fileId: v.file_id };
  if (m.document) return { kind: /^video\//.test(m.document.mime_type || '') ? 'video' : 'file', fileId: m.document.file_id };
  const t = m.text || m.caption || '', ents = m.entities || m.caption_entities || [];
  const tl = ents.find(e => e.type === 'text_link' && e.url); if (tl) return { kind: 'link', url: tl.url };
  const u = /https?:\/\/\S+/i.exec(t) || /(?:^|\s)((?:www\.)?(?:youtube\.com|youtu\.be)\/\S+)/i.exec(t);
  return u ? { kind: 'link', url: /^https?:/i.test(u[u.length - 1]) ? u[u.length - 1] : 'https://' + u[u.length - 1] } : null;
}
const fwdFrom = m => { const o = m.forward_origin || {}, ch = o.chat || o.sender_chat || m.forward_from_chat, us = o.sender_user || m.forward_from; return ch ? (ch.title || ch.username || '') : us ? [us.first_name, us.last_name].filter(Boolean).join(' ') : o.sender_user_name || m.forward_sender_name || (m.forward_date || o.date ? 'مصدر مخفي' : ''); };
async function saveSample(chat, d, kind, fileId, url, from) {
  const c = cfg(); let chanMsg = null;
  if (c.channel_id && fileId) { const r = await tg(kind === 'video' ? 'sendVideo' : 'sendDocument', { chat_id: c.channel_id, [kind === 'video' ? 'video' : 'document']: fileId, caption: `#${d.id} ${d.name || ''}${from ? `\n↪️ فوروارد من: ${from}` : ''}` }); if (r) chanMsg = r.message_id; }
  if (c.channel_id && url) { const r = await tgSend(c.channel_id, `#${d.id} ${d.name || ''}${from ? `\n↪️ فوروارد من: ${from}` : ''}\n${url}`); if (r) chanMsg = r.message_id; }
  const r = run('INSERT INTO bank_samples(doctor_id,kind,file_id,chan_msg,url,created_at) VALUES(?,?,?,?,?,?)', d.id, kind, fileId || null, chanMsg, url || null, Date.now());
  return Number(r.lastInsertRowid);
}
async function onUpdate(u) {
  if (u.callback_query) return onCb(u.callback_query);
  const m = u.message; if (!m || !m.chat || m.chat.type !== 'private') return;
  const chat = String(m.chat.id), text = L.toEn((m.text || '').trim());
  // bank team linking their account (BK-XXXXX)
  const code = /^(?:\/start\s+)?(BK-[A-Z0-9]{5})$/i.exec(text);
  if (code) { const mem = one('SELECT * FROM bank_members WHERE link_code=?', code[1].toUpperCase()); if (!mem) return tgSend(chat, 'الكود ده مش صحيح.'); run('UPDATE bank_members SET tg_id=NULL WHERE tg_id=?', chat); run('UPDATE bank_members SET tg_id=? WHERE id=?', chat, mem.id); return tgSend(chat, `أهلًا ${mem.name} ✓ حسابك اتربط. هيوصلك هنا العينات والتنبيهات.`); }
  const mem = one('SELECT * FROM bank_members WHERE tg_id=? AND active=1', chat);
  if (isBoss(mem)) { const r = await bossMsg(chat, mem, m, text); if (r !== undefined) return r; } // v2.48.1 📣
  if (mem && !state(chat)) return tgSend(chat, 'حسابك مربوط ✓ العينات والتنبيهات بتوصلك هنا.' + (isBoss(mem) ? '\n📣 ولو عايز تبعت رسالة لكل الدكاترة (فويس أو فيديو أو صورة أو كلام)، ابعتها هنا.' : ''));
  let st = state(chat), d = st && st.doctor_id ? one('SELECT * FROM bank_doctors WHERE id=?', st.doctor_id) : one('SELECT * FROM bank_doctors WHERE tg_id=? AND imported=0 ORDER BY id DESC', chat);
  if (d && d.ban) return;
  if (/^\/start/.test(text) || !st) {
    if (d && d.status !== 'inc') { if (/^\/start/.test(text)) return tgSend(chat, 'أهلًا بيك تاني 👋 طلبك عندنا، والرد بيكون خلال 3 لـ 4 أيام عمل بالقبول أو بالرفض. لو عايز تبعت عينة جديدة دوس الزرار:', sampleKb()); }
    else if (d && d.status === 'inc' && d.step) { const back = Object.entries(STEP_LABEL).find(([, v]) => v === d.step); return ask(chat, back ? back[0] : 'name', d); }
    else if (d) { const n = Date.now(); const r = run("INSERT INTO bank_doctors(tg_id,tg_user,status,step,created_at,updated_at) VALUES(?,?,'inc',?,?,?)", chat, m.from && m.from.username ? '@' + m.from.username : null, STEP_LABEL.name, n, n); d = one('SELECT * FROM bank_doctors WHERE id=?', Number(r.lastInsertRowid)); const intro = String(cfg().msgs.intro || '').trim(); if (intro) await tgSend(chat, intro.slice(0, 3500)); return ask(chat, 'name', d); }
    else { const nx = nxRow(chat); if (nx && nx.done_at) { setState(chat, 'nx_done', {}); return nxDoneMsg(chat, nx); } if (nx && st && /^nx_/.test(st.step || '')) return nxAsk(chat, st.step); return askPurpose(chat); } // v2.49 Nerdio Doctors: the first question
    if (!st) return;
  }
  st = state(chat); const data = J(st.data, {});
  if (st.step === 'purpose') return askPurpose(chat); // v2.49 the first question again, with its two buttons
  if (/^nx_/.test(st.step || '')) return nxText(chat, st.step, m, text); // v2.49 «عندي طلبة»
  if (!d) return tgSend(chat, 'اكتب /start عشان تبدأ من الأول 👋'); // v2.48.1 his file was deleted: no silent stop
  const step = st.step;
  if (step === 'name' && text) { run('UPDATE bank_doctors SET name=? WHERE id=?', text.startsWith('د') ? text : `د. ${text}`, d.id); return ask(chat, 'taught', d); }
  if (step === 'wa' && text) { if (digits(text).length < 10) return tgSend(chat, 'الرقم ده شكله ناقص، ابعته تاني'); run('UPDATE bank_doctors SET wa=? WHERE id=?', text, d.id); return ask(chat, 'phone', d); }
  if (step === 'phone' && text) { if (digits(text).length < 10) return tgSend(chat, 'الرقم ده شكله ناقص، ابعته تاني'); run('UPDATE bank_doctors SET phone=? WHERE id=?', text, d.id); return afterContacts(chat, d.id); }
  const smp = sampleOf(m);
  // several forwarded at once (or another one before picking the subject): keep them all, one subject question covers them
  if (step === 'sample_subj' && smp) { const sid = await saveSample(chat, d, smp.kind, smp.fileId, smp.url, fwdFrom(m)); setState(chat, 'sample_subj', { ...data, sids: [...(data.sids || [data.sid]), sid] }, d.id); return; }
  if (step === 'sample_subj') return tgSend(chat, 'العينة دي بتشرح أنهي مادة؟ اختار من الزراير دي 👇', sampleSubjKb(d));
  if (step === 'done' && smp && smp.kind === 'video') { setState(chat, 'extra', {}, d.id); st = state(chat); return onUpdate(u); }
  if ((step === 'samples' || step === 'extra') && smp) {
    const sid = await saveSample(chat, d, smp.kind, smp.fileId, smp.url, fwdFrom(m));
    setState(chat, 'sample_subj', { sid, sids: [sid], back: step }, d.id);
    return tgSend(chat, 'العينة دي بتشرح أنهي مادة؟', sampleSubjKb(d));
  }
  if (step === 'obj' && text) { run('UPDATE bank_doctors SET objection=? WHERE id=?', text, d.id); return finish(chat, d); }
  if (step === 'subjects') return isDone(text) ? subjDone(chat, d, st) : ask(chat, 'subjects', d, { data }); // v2.48.1
  if (step === 'samples' && isDone(text)) return samplesDone(chat, d, st);
  if (step === 'extra' && isDone(text)) return extraDone(chat, d);
  if (step === 'samples' || step === 'extra') return tgSend(chat, step === 'sample_subj' ? 'اختار المادة من الزراير اللي فوق' : 'ابعت فيديو (أو اعمله فوروارد) أو لينك العينة، أو دوس «خلصت»', ik([[{ text: 'خلصت ✅', callback_data: step === 'extra' ? 'bk:exd' : 'bk:smd' }]]));
  if (step === 'msg' || (step === 'done' && (text && !/^\//.test(text) || m.voice || m.document || m.photo || m.video))) return saveMsg(chat, d, m, text);
  if (step === 'done') return tgSend(chat, 'طلبك عندنا ✓ والرد بيكون خلال 3 لـ 4 أيام عمل بالقبول أو بالرفض.\nتقدر تبعت عينة تانية أو رسالة لينا من هنا:', sampleKb());
  if (d && d.status === 'inc' && ASK_STEPS.includes(step)) return ask(chat, step, d, { data }); // v2.48.1 the question again, with its buttons, at the bottom
  return tgSend(chat, 'اختار من الزراير اللي فوق 👆');
}
// one file per doctor: same phone/WhatsApp as an earlier application → join it
function afterContacts(chat, id) {
  const d = one('SELECT * FROM bank_doctors WHERE id=?', id), ph = [digits(d.phone), digits(d.wa)].filter(x => x.length >= 10);
  const old = all('SELECT * FROM bank_doctors WHERE id<>? AND status<>? AND imported=0', id, 'inc').find(o => [o.phone, o.wa].some(p => p && ph.includes(digits(p))));
  if (old) {
    const c = cfg(), wait = old.status === 'rej' && old.decided_at && Date.now() - old.decided_at < c.reap * L.DAY;
    const moved = run('UPDATE bank_samples SET doctor_id=? WHERE doctor_id=?', old.id, id).changes;
    run('UPDATE bank_doctors SET taught=COALESCE(?,taught), study=COALESCE(?,study), daily=COALESCE(?,daily), subjects=?, new_sample_at=CASE WHEN ? > 0 THEN ? ELSE new_sample_at END WHERE id=?', d.taught, d.study, d.daily, JSON.stringify([...new Set([...J(old.subjects), ...J(d.subjects)])]), moved, Date.now(), old.id);
    run('DELETE FROM bank_doctors WHERE id=?', id); run('UPDATE bank_doctors SET tg_id=? WHERE id=?', chat, old.id); setState(chat, 'done', {}, old.id);
    if (moved) notifySample(old, null);
    run('UPDATE bank_bot SET doctor_id=? WHERE tg_id=?', old.id, chat);
    audit(old.id, 'قدّم تاني من البوت');
    if (wait) return tgSend(chat, `أهلًا بيك تاني يا دكتور 👋 طلبك القديم عندنا، وعيناتك الجديدة اتضافت عليه. تقدر تقدّم من جديد بعد ${Math.ceil((old.decided_at + c.reap * L.DAY - Date.now()) / L.DAY)} يوم.`, sampleKb());
    if (old.status === 'rej') { setStatus(old, 'q1', 'البوت', { silent: true, note: 'قدّم تاني بعد مدة الانتظار' }); }
    return tgSend(chat, 'أهلًا بيك تاني يا دكتور 👋 لقينا طلبك القديم، وعيناتك الجديدة اتضافت عليه.', sampleKb());
  }
  return ask(chat, 'system', d);
}
async function onCb(q) {
  const chat = String(q.message ? q.message.chat.id : q.from.id), ans = t => tg('answerCallbackQuery', { callback_query_id: q.id, ...(t ? { text: t } : {}) });
  const st = state(chat); let d = st && st.doctor_id ? one('SELECT * FROM bank_doctors WHERE id=?', st.doctor_id) : one('SELECT * FROM bank_doctors WHERE tg_id=? AND imported=0 ORDER BY id DESC', chat);
  const [, k, v] = String(q.data || '').split(':');
  if (k === 'sv') { await ans(); return viewSampleTo(chat, Number(v)); }
  if (/^bc[sny]$/.test(k || '')) { await ans(); return bossCb(chat, q); } // v2.48.1 📣
  if (k === 'p') { await ans(); return v === 'own' ? nxStart(chat, q.from) : startTeam(chat, q.from); } // v2.49 the first question
  if (k === 'nc') { await ans(); const nx = nxRow(chat); return !nx ? askPurpose(chat) : nx.done_at ? nxDoneMsg(chat, nx) : nxFinish(chat, NX_COUNT[Number(v)] || NX_COUNT[0]); }
  if (!d) { await ans(); return tgSend(chat, 'اكتب /start عشان تبدأ'); }
  if (d.ban) return ans();
  if (k === 'go') { await ans(); if (d.status !== 'inc') return tgSend(chat, 'طلبك عندنا ✓ والرد بيكون خلال 3 لـ 4 أيام عمل.', sampleKb()); const back = Object.entries(STEP_LABEL).find(([, x]) => x === d.step); return ask(chat, back ? back[0] : 'name', d); }
  await ans();
  if (k === 'same') { run('UPDATE bank_doctors SET phone=wa WHERE id=?', d.id); return afterContacts(chat, d.id); }
  if (k === 't') { run('UPDATE bank_doctors SET taught=? WHERE id=?', Number(v) ? 1 : 0, d.id); return ask(chat, 'study', d); }
  if (k === 's') { run('UPDATE bank_doctors SET study=? WHERE id=?', STUDY[Number(v)] || null, d.id); return ask(chat, 'subjects', one('SELECT * FROM bank_doctors WHERE id=?', d.id)); }
  if (k === 'sn') { const x = BOT_SUBJ[Number(v)]; if (!x) return; const sel = new Set(J(d.subjects)); sel.has(x) ? sel.delete(x) : sel.add(x); run('UPDATE bank_doctors SET subjects=? WHERE id=?', JSON.stringify([...sel]), d.id);
    const r = q.message ? await tg('editMessageReplyMarkup', { chat_id: chat, message_id: q.message.message_id, reply_markup: subjKb(sel) }) : null;
    return r || ask(chat, 'subjects', one('SELECT * FROM bank_doctors WHERE id=?', d.id)); }
  // v2.48.1 a button of the old long list (sent before this update): that message gets the new list in place, nothing is picked
  if (k === 'sb') { if (d.status !== 'inc') return null; const sel = new Set(J(d.subjects)); const r = q.message ? await tg('editMessageReplyMarkup', { chat_id: chat, message_id: q.message.message_id, reply_markup: subjKb(sel) }) : null; return r || ask(chat, 'subjects', d); }
  if (k === 'sbd') return subjDone(chat, d, st);
  if (k === 'd') { run('UPDATE bank_doctors SET daily=? WHERE id=?', Number(v) || 1, d.id); return ask(chat, 'samples', d); }
  if (k === 'ss' || k === 'sz') { const s = sampleSubs(d, k === 'ss')[Number(v)], data = J(st && st.data, {}); for (const x of data.sids || (data.sid ? [data.sid] : [])) run('UPDATE bank_samples SET subject=? WHERE id=?', s || null, x); const many = (data.sids || []).length > 1 ? `${data.sids.length} عينات` : 'العينة';
    if (data.back === 'extra') { run('UPDATE bank_doctors SET new_sample_at=? WHERE id=?', Date.now(), d.id); audit(d.id, `بعت عينة جديدة في ${s}`); notifySample(d, s); setState(chat, 'done', {}, d.id); return tgSend(chat, `وصلت ${many} ✅ شكرًا يا دكتور.\n${PRIVACY}`, sampleKb()); }
    notifySample(d, s, true); // v2.49 reaches the team now, before his number
    setState(chat, 'samples', {}, d.id); return tgSend(chat, `وصلت ${many} ✅ تقدر تبعت كمان (أو فوروارد) أو تدوس خلصت`, ik([[{ text: 'خلصت ✅', callback_data: 'bk:smd' }]])); }
  if (k === 'smd') return samplesDone(chat, d, st);
  if (k === 'exd') return extraDone(chat, d); // v2.48.1
  if (k === 'a') { run('UPDATE bank_doctors SET agree=? WHERE id=?', ['yes', 'note', 'no'].includes(v) ? v : 'yes', d.id); d = one('SELECT * FROM bank_doctors WHERE id=?', d.id); return v === 'yes' ? finish(chat, d) : ask(chat, 'oc', d); }
  if (k === 'o') { run('UPDATE bank_doctors SET oc=? WHERE id=?', OC[Number(v)] || null, d.id); return ask(chat, 'obj', d); }
  if (k === 'sample') { if (d.status === 'inc') { const back = Object.entries(STEP_LABEL).find(([, x]) => x === d.step); return ask(chat, back ? back[0] : 'name', d); } setState(chat, 'extra', {}, d.id); return tgSend(chat, `ابعت العينة الجديدة: فيديو، أو فوروارد من أي قناة أو شات، أو لينك يوتيوب.\n\n${PRIVACY}`); }
  if (k === 'msg') { if (d.status === 'inc') { const back = Object.entries(STEP_LABEL).find(([, x]) => x === d.step); return ask(chat, back ? back[0] : 'name', d); } setState(chat, 'msg', {}, d.id); return tgSend(chat, '✍️ اكتب رسالتك (أو ابعت فويس/ملف)، وهتوصلنا على طول:'); }
  if (k === 'go') { const back = Object.entries(STEP_LABEL).find(([, x]) => x === d.step); return ask(chat, back ? back[0] : 'name', d); }
  if (k === 'no') { run("UPDATE bank_doctors SET status='dec', dec_cat='مش مهتم دلوقتي', dec_text='داس «مش مهتم دلوقتي» من رسالة التفكير', decided_at=?, updated_at=? WHERE id=?", Date.now(), Date.now(), d.id); audit(d.id, 'داس «مش مهتم دلوقتي»'); decEval(d.id); return tgSend(chat, 'تمام يا دكتور، شكرًا لوقتك 🌷 لو غيّرت رأيك في أي وقت ابعت /start'); }
}
async function saveMsg(chat, d, m, text) {
  const kind = m.voice ? 'voice' : m.document ? 'document' : m.photo ? 'photo' : m.video ? 'video' : null, fid = m.voice ? m.voice.file_id : m.document ? m.document.file_id : m.photo ? m.photo[m.photo.length - 1].file_id : m.video ? m.video.file_id : null;
  const body = text || m.caption || (kind ? `[${({ voice: 'فويس', document: 'ملف', photo: 'صورة', video: 'فيديو' })[kind]}]` : ''); if (!body) return null;
  const st = state(chat), isReply = st && st.step === 'msg' ? 1 : 0;
  run('INSERT INTO bank_msgs(doctor_id,dir,text,file_id,kind,is_reply,created_at) VALUES(?,?,?,?,?,?,?)', d.id, 'in', body, fid, kind, isReply, Date.now());
  setState(chat, 'done', {}, d.id); audit(d.id, 'بعت رسالة من البوت');
  for (const mm of all("SELECT * FROM bank_members WHERE active=1 AND tg_id IS NOT NULL")) if (J(mm.roles).includes('admin') || J(mm.roles).includes('cs') || /^owner:/.test(mm.src_label || '')) tgSend(mm.tg_id, `✉️ رسالة من ${d.name || 'دكتور'}:\n${body.slice(0, 1500)}`).catch(() => null);
  return tgSend(chat, 'وصلت رسالتك ✅ هنرد عليك هنا في أقرب وقت.', sampleKb());
}
// work-system video/PDF for everyone we start working with
async function sendOnboarding(chat) {
  const c = cfg(), list = Array.isArray(c.onboard) ? c.onboard : []; if (!list.length) return;
  await tgSend(chat, '📚 ده نظام الشغل بالتفصيل، اتفرج عليه/اقراه كويس قبل ما نبدأ:');
  let changed = false;
  for (const f of list) {
    const isVid = /^video\//.test(f.mime || ''), method = isVid ? 'sendVideo' : 'sendDocument', field = isVid ? 'video' : 'document';
    if (f.file_id) { const r = await tg(method, { chat_id: chat, [field]: f.file_id, caption: f.title || '' }); if (r) continue; }
    try { const buf = require('node:fs').readFileSync(f.path); const fd = new FormData(); fd.append('chat_id', String(chat)); if (f.title) fd.append('caption', f.title); fd.append(field, new Blob([buf], { type: f.mime || 'application/octet-stream' }), f.name || 'file');
      const r = await fetch(`${TGAPI()}/bot${botToken()}/${method}`, { method: 'POST', body: fd }).then(x => x.json()).catch(() => ({}));
      if (r.ok) { const res = r.result, id = (res.video || res.document || {}).file_id; if (id) { f.file_id = id; changed = true; } } else lastErr = r.description || 'upload failed';
    } catch (e) { console.error('onboard', e.message); }
  }
  if (changed) setCfg('onboard', list);
}
// v2.50 a doctor who said no himself and came out excellent in the evaluation: the admins hear, to talk to him before someone else does
function notifyDecHigh(d, score) { const subj = J(d.subjects).join('، '); let n = 0; for (const m of all("SELECT * FROM bank_members WHERE active=1 AND tg_id IS NOT NULL")) if (J(m.roles).includes('admin') || /^owner:/.test(m.src_label || '')) { tgSend(m.tg_id, `⭐ ${d.name || 'دكتور'} رفض بنفسه${d.dec_text ? ` («${String(d.dec_text).slice(0, 80)}»)` : ''}، بس تقييمه طلع ${score}%${subj ? ` في ${subj}` : ''}.\nلو عايزينه، كلّموه وفاوضوه قبل ما يروح لحد تاني.`).catch(() => null); n++; } audit(d.id, `تقييمه طلع ${score}% وهو رافض بنفسه: الأدمنز اتبلّغوا`); return n; }
function notifySample(d, subj, applying) { for (const m of all("SELECT * FROM bank_members WHERE active=1 AND tg_id IS NOT NULL")) if (J(m.roles).includes('admin') || /^owner:/.test(m.src_label || '')) tgSend(m.tg_id, `🔔 ${d.name || 'دكتور'} بعت عينة جديدة${subj ? ` في ${subj}` : ''}${applying ? '\n(لسه بيقدّم: ما كمّلش رقم الواتساب والموافقة)' : ''}`, ik([[{ text: '▶️ شوف العينة', callback_data: `bk:sv:${(one('SELECT MAX(id) id FROM bank_samples WHERE doctor_id=?', d.id) || {}).id}` }]])).catch(() => null); }
async function viewSampleTo(chat, sid) {
  const s = one('SELECT s.*, d.name FROM bank_samples s JOIN bank_doctors d ON d.id=s.doctor_id WHERE s.id=?', sid); if (!s) return null;
  const c = cfg(), cap = `${s.name || ''} · عينة${s.subject ? ` في ${s.subject}` : ''}`;
  if (s.url) return tgSend(chat, `${cap}\n${s.url}`);
  if (c.channel_id && s.chan_msg) { const r = await tg('copyMessage', { chat_id: chat, from_chat_id: c.channel_id, message_id: s.chan_msg }); if (r) return r; }
  return tg(s.kind === 'video' ? 'sendVideo' : 'sendDocument', { chat_id: chat, [s.kind === 'video' ? 'video' : 'document']: s.file_id, caption: cap });
}
// one reminder 24h after stopping half way: continue exactly where you stopped / not interested
async function tick() {
  try { assignPending(); } catch (e) { console.error('bank assignPending', e.message); }
  if (!botToken()) return;
  const c = cfg();
  for (const d of all("SELECT * FROM bank_doctors WHERE status='inc' AND reminded_at IS NULL AND tg_id IS NOT NULL AND updated_at<?", Date.now() - c.rem * L.H)) {
    run('UPDATE bank_doctors SET reminded_at=? WHERE id=?', Date.now(), d.id); audit(d.id, 'اتبعتله رسالة تفكير');
    await tgSend(d.tg_id, 'أهلًا يا دكتور 👋\nلسه فاضل لك خطوة صغيرة وطلبك يكمل.\nتحب تكمل من مكان ما وقفت؟', ik([[{ text: 'كمّل التقديم', callback_data: 'bk:go' }, { text: 'مش مهتم دلوقتي', callback_data: 'bk:no' }]]));
  }
}
async function setBot(token) {
  const c = cfg();
  const call = (tok, m, b) => fetch(`${TGAPI()}/bot${tok}/${m}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json()).catch(() => ({ ok: false }));
  if (!token) { if (c.bot_token) await call(c.bot_token, 'deleteWebhook'); setCfg('bot_token', null); setCfg('bot_username', null); return { ok: true }; }
  if (!/^\d+:[A-Za-z0-9_-]{30,}$/.test(token)) throw Object.assign(new Error('التوكن شكله غلط. انسخه زي ما هو من @BotFather'), { status: 400 });
  const me = await call(token, 'getMe'); if (!me.ok) throw Object.assign(new Error('التوكن مش شغال'), { status: 400 });
  const base = (process.env.PUBLIC_URL || '').replace(/\/$/, ''); if (!base) throw Object.assign(new Error('PUBLIC_URL مش متظبط في .env على السيرفر'), { status: 400 });
  const secret = crypto.randomBytes(24).toString('hex');
  const wh = await call(token, 'setWebhook', { url: `${base}/tg/bank/${secret}`, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
  if (!wh.ok) throw Object.assign(new Error('تليجرام رفض ربط البوت'), { status: 400 });
  setCfg('bot_token', token); setCfg('bot_username', me.result.username); setCfg('bot_secret', secret); return { ok: true, username: me.result.username };
}
function normChannel(v) {
  let x = String(v || '').trim(); if (!x) return null;
  let m = /t\.me\/c\/(\d+)/.exec(x); if (m) return '-100' + m[1];
  m = /(?:t\.me\/|^@)([A-Za-z][\w]{3,})$/.exec(x.replace(/\/$/, '')); if (m && !/^\+/.test(m[1])) return '@' + m[1];
  if (/t\.me\/\+|joinchat/.test(x)) throw Object.assign(new Error('ده لينك دعوة. محتاجين رقم القناة: ابعت أي رسالة في القناة واعملها Forward لـ @userinfobot، هيديك رقم بيبدأ بـ -100'), { status: 400 });
  x = x.replace(/[^\d-]/g, ''); if (/^-100\d+$/.test(x)) return x; if (/^100\d{8,}$/.test(x)) return '-' + x; if (/^-?\d{9,}$/.test(x)) return '-100' + x.replace('-', '');
  throw Object.assign(new Error('رقم القناة شكله غلط. لازم يبدأ بـ -100'), { status: 400 });
}
async function testChannel() {
  const c = cfg(); if (!botToken()) return { ok: false, error: 'بوت التقديم لسه مش متربط' }; if (!c.channel_id) return { ok: false, error: 'اكتب رقم القناة الأول' };
  lastErr = null; const r = await tgSend(c.channel_id, '🧪 رسالة تجربة من بنك الدكاترة: القناة شغالة ✓');
  if (r) return { ok: true };
  const e = String(lastErr || ''), hint = /chat not found/i.test(e) ? 'تليجرام مش لاقي القناة: الرقم غلط، أو البوت مش متضاف في القناة.' : /not enough rights|need administrator|have no rights/i.test(e) ? 'البوت متضاف بس ملوش صلاحية «نشر الرسائل». خليه أدمن وفعّل Post Messages.' : /bot is not a member|kicked/i.test(e) ? 'البوت مش عضو في القناة. ضيفه أدمن.' : '';
  return { ok: false, error: `${hint} (رد تليجرام: ${e || 'مفيش رد'})` };
}
async function backfillChannel() {
  const c = cfg(); if (!c.channel_id) return { sent: 0 }; let sent = 0, failed = 0;
  for (const s of all('SELECT s.*, d.name FROM bank_samples s JOIN bank_doctors d ON d.id=s.doctor_id WHERE s.chan_msg IS NULL ORDER BY s.id')) {
    const cap = `#${s.doctor_id} ${s.name || ''}${s.subject ? ' · ' + s.subject : ''}`;
    const r = s.url ? await tgSend(c.channel_id, `${cap}\n${s.url}`) : s.file_id ? await tg(s.kind === 'video' ? 'sendVideo' : 'sendDocument', { chat_id: c.channel_id, [s.kind === 'video' ? 'video' : 'document']: s.file_id, caption: cap }) : null;
    if (r) { run('UPDATE bank_samples SET chan_msg=? WHERE id=?', r.message_id, s.id); sent++; } else failed++;
  }
  return { sent, failed, error: failed ? lastErr : null };
}
const linkCode = () => 'BK-' + Array.from(crypto.randomBytes(5), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');

/* v2.29 bulk messages to doctors on the recruitment bot, by group */
function bcTargets(key) {
  const base = "SELECT * FROM bank_doctors WHERE tg_id IS NOT NULL AND imported=0 AND ban=0";
  if (key === 'all') return all(base); if (key === 'inc') return all(base + " AND status='inc'");
  if (key === 'smp:yes' || key === 'smp:no') return all(base + " AND status='inc'").filter(d => d.step === STEP_LABEL.samples && hasSample(d.id) === (key === 'smp:yes')); // v2.49
  if (key.startsWith('st:')) return all(base + ' AND status=?', key.slice(3)); if (key.startsWith('step:')) { const l = key.slice(5); return all(base + " AND status='inc'").filter(d => d.step === l || (STEP_LABEL[d.step] === l)); } return [];
}
function bcSegments() {
  const segs = [{ key: 'all', label: 'كل الدكاترة اللي على البوت' }, ...Object.entries(ST).filter(([k]) => k !== 'inc').map(([k, l]) => ({ key: 'st:' + k, label: l })), { key: 'inc', label: 'كل اللي ما كمّلوش التقديم' }, { key: 'smp:yes', label: 'بعتوا عينة وما دوسوش «خلصت»' }, { key: 'smp:no', label: 'وقفوا عند العينات وما بعتوش عينة خالص' }];
  for (const l of [...new Set(Object.values(STEP_LABEL))]) segs.push({ key: 'step:' + l, label: `ما كمّلوش: وقفوا عند «${l}»` });
  for (const x of segs) x.n = bcTargets(x.key).length; return segs;
}
function bcTable() { run('CREATE TABLE IF NOT EXISTS bank_broadcasts(id INTEGER PRIMARY KEY, seg TEXT, label TEXT, text TEXT, by_name TEXT, at INTEGER, total INTEGER, sent INTEGER DEFAULT 0, failed INTEGER DEFAULT 0, done_at INTEGER)'); }
async function broadcast(w, key, text, withBtn, copy) { // v2.48.1 copy = { from, msg, notify }: a message sent to the bot, copied to each doctor
  bcTable(); const ds = bcTargets(key); if (!ds.length) throw Object.assign(new Error('مفيش حد في المجموعة دي'), { status: 400 });
  const label = (bcSegments().find(x => x.key === key) || {}).label || key, id = Number(run('INSERT INTO bank_broadcasts(seg,label,text,by_name,at,total) VALUES(?,?,?,?,?,?)', key, label, text, (w && w.name) || null, Date.now(), ds.length).lastInsertRowid);
  const job = (async () => { let ok = 0, bad = 0;
    for (const d of ds) { const t = text.replace(/\{الاسم\}/g, d.name || 'دكتور'); const btn = withBtn && d.status === 'inc' && d.step === STEP_LABEL.samples && hasSample(d.id) ? { reply_markup: { inline_keyboard: [[{ text: '✅ خلصت، كمّل التقديم', callback_data: 'bk:smd' }], [{ text: '📤 ابعت عينة تانية الأول', callback_data: 'bk:go' }]] } } : withBtn && d.status === 'inc' ? { reply_markup: { inline_keyboard: [[{ text: '▶️ كمّل التقديم من مكانك', callback_data: 'bk:go' }]] } } : withBtn && ['q1', 'q2', 'adm', 'res', 'work'].includes(d.status) ? sampleKb() : {};
      const r = copy ? await tg('copyMessage', { chat_id: d.tg_id, from_chat_id: copy.from, message_id: copy.msg, ...btn }) : await tgSend(d.tg_id, t, btn); if (r) ok++; else bad++; audit(d.id, `📣 اتبعتله رسالة جماعية (${label})`);
      if ((ok + bad) % 10 === 0) run('UPDATE bank_broadcasts SET sent=?, failed=? WHERE id=?', ok, bad, id); await new Promise(z => setTimeout(z, 60)); }
    run('UPDATE bank_broadcasts SET sent=?, failed=?, done_at=? WHERE id=?', ok, bad, Date.now(), id); if (copy && copy.notify) await copy.notify(ok, bad); })().catch(e => console.error('broadcast', e));
  return { id, total: ds.length, job };
}
function bcLog() { bcTable(); return all('SELECT * FROM bank_broadcasts ORDER BY id DESC LIMIT 30'); }
module.exports = { notifyDecHigh, decEval, scoreOf, assign, bcSegments, bcTargets, broadcast, bcLog, balance, assignPending, memberReviews, tgRaw: (m, b) => tg(m, b), normChannel, testChannel, backfillChannel, sendOnboarding, risk, cfg, setCfg, ST, AG, OC, CRIT, STUDY, subjects, BOT_SUBJ, pct, rateScore, final, reviews, who, has, isAdmin, can, memberFor, row, filtered, claudeReport, supervision, assign, reassignFrom, setStatus, importUser, importAll, audit, onUpdate, tick, setBot, viewSampleTo, tgSend, linkCode, one, all, run, J, digits };
