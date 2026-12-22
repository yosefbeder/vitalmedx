'use strict';
// v2.47 «👥 العملاء»: every student of the academy in one file, and the academy's Telegram account read (READ ONLY) to know them better.
//  • a permanent code per student in the public channels' style (KF226-014): the batch's number + a running number. It never changes by
//    itself; customer service / supervisors / the admin can change it (another batch → a new code, the name, or a code typed by hand).
//    Anything changed by hand (✋) is never overwritten by the nightly sync. Every change is logged, the old code stays searchable.
//  • each student is linked to his chat on the academy's Telegram account: Nerdio's Telegram id → the phone of the chat → a phone he
//    typed in the chat → the registration bot → by hand. The academy account shows him as «KF226-014 محمد» (only the account sees it).
//  • the chats are read at night (never answered, nothing marked as read, no notices): inquiries, problems, complaints, praise, doctors.
//  • every morning: recommendations (who to contact, why, a suggested formal message) to their owners on the bots, with ✅ / ⏭, and
//    what happened after (replied / subscribed). Recommendations and «مرشّح لخصم» are information only: customer service decides.
// Phone numbers show only to customer service and the admin.
const crypto = require('node:crypto');
const D = require('./db');
const L = require('./logic');
const { one, all, run, setting } = D;
const set = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
const err = (m, status = 400, x = {}) => Object.assign(new Error(m), { status, ...x });
const J = (s, d = {}) => { try { return JSON.parse(s || 'null') ?? d; } catch { return d; } };
const TU = () => require('./tguser');
const OR = () => require('./outreach');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const digits = p => String(p || '').replace(/\D+/g, '');
const tail = p => { const d = digits(L.toEn(p)); return d.length >= 8 ? d.slice(-9) : null; };
const H = 3600e3, DAY = 864e5;
const brand = () => setting('file_brand') || setting('brand') || 'الأكاديمية';
const first = n => { const g = require('./v244').goodName(n); return g === 'دكتور' ? '' : g; };
const money = (c, cur) => `${Math.round((c || 0) / 100)} ${cur === 'SAR' ? 'ريال' : cur === 'EGP' ? 'جنيه' : cur || ''}`.trim();

/* ================= tables ================= */
let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid();
  D.cur().exec(`CREATE TABLE IF NOT EXISTS cust(id INTEGER PRIMARY KEY, nerdio_id TEXT UNIQUE, name TEXT, phone TEXT, phone_t TEXT, batch_id INTEGER, code TEXT UNIQUE, code_at INTEGER,
      tg_user INTEGER, tg_by TEXT, tg_at INTEGER, tg_named TEXT, tg_named_at INTEGER, m_code INTEGER NOT NULL DEFAULT 0, m_name INTEGER NOT NULL DEFAULT 0, m_link INTEGER NOT NULL DEFAULT 0, m_batch INTEGER NOT NULL DEFAULT 0,
      mods INTEGER NOT NULL DEFAULT 0, paid INTEGER NOT NULL DEFAULT 0, debt INTEGER NOT NULL DEFAULT 0, overdue INTEGER NOT NULL DEFAULT 0, currency TEXT, courses TEXT, last_paid_at INTEGER,
      ly_mods INTEGER, ly_paid INTEGER, ly_code TEXT, joined INTEGER, reg_name TEXT, reg_at INTEGER, seen_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER);
    CREATE INDEX IF NOT EXISTS cust_tg ON cust(tg_user); CREATE INDEX IF NOT EXISTS cust_pt ON cust(phone_t); CREATE INDEX IF NOT EXISTS cust_b ON cust(batch_id);
    CREATE TABLE IF NOT EXISTS cust_old(id INTEGER PRIMARY KEY, cust_id INTEGER NOT NULL, code TEXT NOT NULL, new_code TEXT, until INTEGER, by INTEGER);
    CREATE INDEX IF NOT EXISTS cust_old_c ON cust_old(code);
    CREATE TABLE IF NOT EXISTS cust_log(id INTEGER PRIMARY KEY, cust_id INTEGER, what TEXT NOT NULL, old TEXT, new TEXT, by INTEGER, via TEXT, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS cust_log_c ON cust_log(cust_id);
    CREATE TABLE IF NOT EXISTS cust_seq(prefix TEXT PRIMARY KEY, n INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS tgc_chats(user_id INTEGER PRIMARY KEY, name TEXT, username TEXT, phone TEXT, contact INTEGER, last_at INTEGER, last_out INTEGER, top_id INTEGER NOT NULL DEFAULT 0, read_id INTEGER NOT NULL DEFAULT 0,
      unread INTEGER, first_at INTEGER, n_in INTEGER NOT NULL DEFAULT 0, n_out INTEGER NOT NULL DEFAULT 0, last_in_at INTEGER, last_out_at INTEGER, waiting_since INTEGER, reply_first INTEGER, reply_sum INTEGER NOT NULL DEFAULT 0, reply_n INTEGER NOT NULL DEFAULT 0,
      inquiry_at INTEGER, cust_id INTEGER, staff INTEGER NOT NULL DEFAULT 0, seen_at INTEGER, updated_at INTEGER);
    CREATE INDEX IF NOT EXISTS tgc_chats_c ON tgc_chats(cust_id);
    CREATE TABLE IF NOT EXISTS tgc_issues(id INTEGER PRIMARY KEY, user_id INTEGER, msg_id INTEGER, cust_id INTEGER, batch_id INTEGER, cat TEXT NOT NULL, topic TEXT, doctor_id INTEGER, tone TEXT, text TEXT, at INTEGER,
      status TEXT NOT NULL DEFAULT 'open', solved_at INTEGER, solved_by INTEGER, via TEXT, summary TEXT, UNIQUE(user_id, msg_id));
    CREATE INDEX IF NOT EXISTS tgc_issues_s ON tgc_issues(status, cat); CREATE INDEX IF NOT EXISTS tgc_issues_u ON tgc_issues(user_id);
    CREATE TABLE IF NOT EXISTS tgc_groups(chat_id INTEGER PRIMARY KEY, title TEXT, type TEXT, members INTEGER, username TEXT, admin INTEGER, batch_id INTEGER, m_batch INTEGER NOT NULL DEFAULT 0, last_at INTEGER, days TEXT, updated_at INTEGER);
    CREATE TABLE IF NOT EXISTS cust_recs(id INTEGER PRIMARY KEY, day TEXT NOT NULL, cust_id INTEGER, user_id INTEGER, kind TEXT NOT NULL, owner TEXT, owner_id INTEGER, reason TEXT, msg TEXT, status TEXT NOT NULL DEFAULT 'new',
      sent_at INTEGER, done_at INTEGER, done_by INTEGER, outcome TEXT, outcome_at INTEGER);
    CREATE INDEX IF NOT EXISTS cust_recs_d ON cust_recs(day); CREATE INDEX IF NOT EXISTS cust_recs_c ON cust_recs(cust_id);
    CREATE TABLE IF NOT EXISTS reg_steps(tg_id TEXT PRIMARY KEY, step TEXT, data TEXT, at INTEGER);`);
  try { require('./modules').ensure(); require('./nerdio').ensure(); OR().ensure(); } catch { /* */ }
  if (!setting('v247_batchno')) { set('v247_batchno', '1'); try { prefill(); } catch (e) { console.error('batch numbers', e.message); } }
}
// the batch numbers we already know (the public channels): only when the university's name says it's the same place
const PRE = [[/فيصل/, { '1-1': 'KF226', '1-2': 'KF225', '1-3': 'KF224', '1-4': 'KF223', 'N1-1': 'NUR227' }], [/(أم|ام) القرى/, { '2-0': 'UQ47', '2-2': 'UQ46', '2-3': 'UQ45', '2-4': 'UQ44' }], [/الحرس/, { '9-2': 'KS24', '9-3': 'KS23' }], [/المجمع[ةه]/, { '4-2': 'MJ17', '4-3': 'MJ16' }]];
function prefill() {
  for (const b of all("SELECT b.id, b.code, b.batch_no, un.name uni FROM batches b JOIN universities un ON un.id=b.university_id WHERE b.active=1 AND (b.batch_no IS NULL OR b.batch_no='')")) {
    for (const [re, map] of PRE) { const no = re.test(b.uni || '') && map[b.code]; if (no && !one('SELECT 1 x FROM batches WHERE batch_no=?', no)) { run('UPDATE batches SET batch_no=? WHERE id=?', no, b.id); break; } } }
}

/* ================= codes ================= */
const BN_RE = /^[A-Z][A-Z0-9]{1,9}$/;
const normNo = v => String(L.toEn(v || '')).toUpperCase().replace(/\s+/g, '');
const normCode = v => String(L.toEn(v || '')).toUpperCase().replace(/[\s_]+/g, '').replace(/[–—]/g, '-');
const CODE_RE = /^(?=.*[A-Z])(?=.*\d)[A-Z0-9]+(-[A-Z0-9]+){0,3}$/;
const pad = n => String(n).padStart(3, '0');
function setBatchNo(bid, no) {
  ensure(); const v = normNo(no); if (v && !BN_RE.test(v)) throw err('رقم الدفعة: حروف إنجليزي وأرقام بس، يبدأ بحرف (مثلًا KF226 أو UQ47)');
  if (v && one('SELECT 1 x FROM batches WHERE batch_no=? AND id<>?', v, bid)) throw err(`الرقم ${v} متحط لدفعة تانية`);
  run('UPDATE batches SET batch_no=? WHERE id=?', v || null, bid); return v || null;
}
// taken by another student (now or before): a code is never given twice
const taken = (code, cid = 0) => !!(one('SELECT 1 x FROM cust WHERE code=? AND id<>?', code, cid) || one('SELECT 1 x FROM cust_old WHERE code=? AND cust_id<>?', code, cid));
function nextCode(prefix) {
  // a code typed by hand never moves the running number; one already taken is skipped
  let n = (one('SELECT n FROM cust_seq WHERE prefix=?', prefix) || {}).n || 0, code;
  do { n++; code = `${prefix}-${pad(n)}`; } while (taken(code));
  run('INSERT INTO cust_seq(prefix,n) VALUES(?,?) ON CONFLICT(prefix) DO UPDATE SET n=excluded.n', prefix, n); return code;
}
const batchNo = bid => (bid ? (one('SELECT batch_no FROM batches WHERE id=?', bid) || {}).batch_no || null : null);
function log(cid, what, old, nw, by, via) { run('INSERT INTO cust_log(cust_id,what,old,new,by,via,at) VALUES(?,?,?,?,?,?,?)', cid, what, old == null ? null : String(old).slice(0, 200), nw == null ? null : String(nw).slice(0, 200), by || null, via || null, Date.now()); }
function assignCode(c, by, via) {
  if (!c || c.code || !c.batch_id) return null; const no = batchNo(c.batch_id); if (!no) return null;
  const code = nextCode(no); run('UPDATE cust SET code=?, code_at=?, updated_at=? WHERE id=?', code, Date.now(), Date.now(), c.id); log(c.id, 'code', null, code, by, via || 'auto'); return code;
}
const label = c => (c && c.code ? `${c.code} ${first(c.name)}`.trim() : '');
const get = id => one('SELECT * FROM cust WHERE id=?', id);

/* ================= edits by a person (✋ never overwritten by the nightly sync) ================= */
const EDITORS = ['admin', 'cs', 'supervisor'];
function mayEdit(u, c) { if (!u || !EDITORS.includes(u.role)) throw err('مش مسموح', 403); if (u.role === 'supervisor' && c && c.batch_id) { const ids = L.batchIds(u) || []; if (!ids.includes(c.batch_id)) throw err('الطالب ده مش في دفعاتك', 403); } }
function setCode(u, cid, code0, via) {
  ensure(); const c = get(cid); if (!c) throw err('الطالب مش موجود', 404); mayEdit(u, c);
  const code = normCode(code0); if (!CODE_RE.test(code) || code.length < 4 || code.length > 24) throw err('الكود لازم حروف إنجليزي وأرقام (ممكن شَرطة) زي KF226-014');
  if (code === c.code) return card(c.id); if (taken(code, c.id)) throw err(`الكود ${code} متاخد لطالب تاني`);
  if (c.code) run('INSERT INTO cust_old(cust_id,code,new_code,until,by) VALUES(?,?,?,?,?)', c.id, c.code, code, Date.now(), u.id);
  run('DELETE FROM cust_old WHERE cust_id=? AND code=?', c.id, code);
  run('UPDATE cust SET code=?, code_at=?, m_code=1, updated_at=? WHERE id=?', code, Date.now(), Date.now(), c.id); log(c.id, 'code', c.code, code, u.id, via);
  renameSoon(c.id); return card(c.id);
}
function setName(u, cid, name0, via) {
  ensure(); const c = get(cid); if (!c) throw err('الطالب مش موجود', 404); mayEdit(u, c);
  const name = String(name0 || '').replace(/\s+/g, ' ').trim().slice(0, 60); if (name.length < 2) throw err('اكتب الاسم');
  run('UPDATE cust SET name=?, m_name=1, updated_at=? WHERE id=?', name, Date.now(), c.id); log(c.id, 'name', c.name, name, u.id, via); renameSoon(c.id); return card(c.id);
}
// another batch → a new code by the new batch's number (the old one kept as «اتغيّر لـ …»)
function setBatch(u, cid, bid, via) {
  ensure(); const c = get(cid); if (!c) throw err('الطالب مش موجود', 404); mayEdit(u, c);
  const b = one('SELECT id, code, batch_no FROM batches WHERE id=?', bid); if (!b) throw err('الدفعة مش موجودة', 404); if (!b.batch_no) throw err(`دفعة ${b.code} مالهاش رقم لسه. الأدمن يحطه من «👥 العملاء» ← الإعدادات`, 400, { code: 'no_batch_no' });
  if (u.role === 'supervisor' && !(L.batchIds(u) || []).includes(b.id)) throw err('الدفعة دي مش من دفعاتك', 403);
  run('UPDATE cust SET batch_id=?, m_batch=1, updated_at=? WHERE id=?', b.id, Date.now(), c.id); log(c.id, 'batch', c.batch_id ? (one('SELECT code FROM batches WHERE id=?', c.batch_id) || {}).code : null, b.code, u.id, via);
  if (c.code && c.code.startsWith(b.batch_no + '-')) return card(c.id);
  const code = nextCode(b.batch_no); if (c.code) run('INSERT INTO cust_old(cust_id,code,new_code,until,by) VALUES(?,?,?,?,?)', c.id, c.code, code, Date.now(), u.id);
  run('UPDATE cust SET code=?, code_at=?, m_code=0, updated_at=? WHERE id=?', code, Date.now(), Date.now(), c.id); log(c.id, 'code', c.code, code, u.id, via);
  renameSoon(c.id); return card(c.id);
}
function makeCode(u, cid, via) {
  ensure(); const c = get(cid); if (!c) throw err('الطالب مش موجود', 404); mayEdit(u, c); if (c.code) return card(c.id);
  if (!c.batch_id) throw err('الطالب ده مالوش دفعة لسه. اختار دفعته الأول', 400, { code: 'need_batch' });
  if (!batchNo(c.batch_id)) throw err(`دفعة ${(one('SELECT code FROM batches WHERE id=?', c.batch_id) || {}).code || ''} مالهاش رقم لسه. الأدمن يحطه من «👥 العملاء» ← الإعدادات`, 400, { code: 'no_batch_no' });
  assignCode(c, u.id, via); renameSoon(c.id); return card(c.id);
}
// link a student to a chat on the academy account by hand (or unlink: never linked again by itself)
function setLink(u, cid, userId, via) {
  ensure(); const c = get(cid); if (!c) throw err('الطالب مش موجود', 404); mayEdit(u, c);
  const uid = userId ? Number(digits(userId)) || null : null;
  if (uid) { const o = one('SELECT id, code, name FROM cust WHERE tg_user=? AND id<>?', uid, c.id); if (o) throw err(`المحادثة دي مربوطة بطالب تاني: ${o.code || ''} ${o.name || ''}`.trim()); }
  run('UPDATE cust SET tg_user=?, tg_by=?, tg_at=?, m_link=1, tg_named=NULL, updated_at=? WHERE id=?', uid, uid ? 'manual' : null, Date.now(), Date.now(), c.id);
  run('UPDATE tgc_chats SET cust_id=NULL WHERE cust_id=?', c.id); if (uid) run('UPDATE tgc_chats SET cust_id=? WHERE user_id=?', c.id, uid);
  log(c.id, 'link', c.tg_user, uid, u.id, via); if (uid) renameSoon(c.id); return card(c.id);
}

/* ================= students from Nerdio ================= */
function courseBatch() { const m = new Map(); for (const r of all('SELECT nerdio_course_id c, batch_id b FROM modules WHERE nerdio_course_id IS NOT NULL')) if (!m.has(r.c)) m.set(r.c, r.b); return m; }
// the batch of his latest enrollment in this academy's courses (paid ones first)
function batchOf(enr, map) { const xs = (enr || []).filter(e => map.has(e.course)).sort((a, b) => ((b.paid > 0) - (a.paid > 0)) || ((b.at || 0) - (a.at || 0))); return xs.length ? map.get(xs[0].course) : null; }
function upsertStudent(s, map, T = Date.now()) {
  const t9 = tail(s.phone); let c = one('SELECT * FROM cust WHERE nerdio_id=?', s.id);
  if (!c && t9) c = one('SELECT * FROM cust WHERE nerdio_id IS NULL AND phone_t=? ORDER BY id LIMIT 1', t9); // registered on the bot before he had an account
  const bid = batchOf(s.enr, map), paid = (s.enr || []).filter(e => !e.free && e.paid > 0), mods = new Set(paid.map(e => e.course)).size;
  const lastPaid = paid.reduce((a, e) => Math.max(a, e.at || 0), 0) || null, courses = JSON.stringify((s.enr || []).slice(0, 40).map(e => ({ c: e.course, t: e.title, p: e.paid || 0, r: e.remaining || 0, f: e.free ? 1 : 0, a: e.at || null, o: e.overdue ? 1 : 0, x: e.expired ? 1 : 0 })));
  if (!c) { const tg = s.tg && !one('SELECT 1 x FROM cust WHERE tg_user=?', s.tg) ? s.tg : null;
    const id = Number(run('INSERT INTO cust(nerdio_id,name,phone,phone_t,batch_id,tg_user,tg_by,tg_at,mods,paid,debt,overdue,currency,courses,last_paid_at,joined,seen_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      s.id, s.name || null, s.phone || null, t9, bid, tg, tg ? 'nerdio' : null, tg ? T : null, mods, s.paid || 0, s.debt || 0, s.overdue || 0, s.currency || null, courses, lastPaid, s.joined || null, T, T, T).lastInsertRowid);
    return { c: get(id), fresh: true };
  }
  const nb = c.m_batch ? c.batch_id : (bid || c.batch_id), linkTg = !c.m_link && !c.tg_user && s.tg && !one('SELECT 1 x FROM cust WHERE tg_user=? AND id<>?', s.tg, c.id);
  run(`UPDATE cust SET nerdio_id=?, name=?, phone=?, phone_t=?, batch_id=?, mods=?, paid=?, debt=?, overdue=?, currency=?, courses=?, last_paid_at=?, joined=COALESCE(joined,?), seen_at=?, updated_at=?${linkTg ? ', tg_user=?, tg_by=?, tg_at=?' : ''} WHERE id=?`,
    s.id, c.m_name ? c.name : (s.name || c.name), s.phone || c.phone, t9 || c.phone_t, nb, mods, s.paid || 0, s.debt || 0, s.overdue || 0, s.currency || c.currency, courses, lastPaid, s.joined || null, T, T, ...(linkTg ? [s.tg, 'nerdio', T] : []), c.id);
  if (nb !== c.batch_id && c.batch_id) log(c.id, 'batch', c.batch_id, nb, null, 'nerdio');
  return { c: get(c.id), fresh: false };
}
async function syncStudents() {
  const NX = require('./nerdiomcp'); if (!NX.connected()) return { skipped: 'nerdio' };
  const st = await OR().students(), map = courseBatch(), T = Date.now(); let fresh = 0;
  for (const s of st) { const r = upsertStudent(s, map, T); if (r.fresh) fresh++; }
  return { students: st.length, fresh };
}
// one student right away (customer service opened him / the bot found him): from his Nerdio account
function ofNerdioUser(nu) { ensure(); if (!nu || !nu.id) return null; upsertStudent(OR().studentOf(nu, require('./v244').authorOf([nu])), courseBatch());
  const c = one('SELECT * FROM cust WHERE nerdio_id=?', String(nu.id)); if (c && !c.code) assignCode(c, null, 'auto'); return c ? get(c.id) : null; }
async function fromNerdio(nid) {
  ensure(); const c = one('SELECT * FROM cust WHERE nerdio_id=?', String(nid)); if (c) return c;
  return ofNerdioUser(await require('./csbot').userById(String(nid)));
}

/* ================= the academy account: chats (READ ONLY) ================= */
async function syncChats() {
  const r = await TU().dialogs(), T = Date.now();
  for (const x of r.chats || []) {
    run(`INSERT INTO tgc_chats(user_id,name,username,phone,contact,last_at,last_out,top_id,unread,seen_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET name=excluded.name, username=excluded.username, phone=COALESCE(excluded.phone,phone), contact=excluded.contact, last_at=excluded.last_at, last_out=excluded.last_out, top_id=excluded.top_id, unread=excluded.unread, seen_at=excluded.seen_at, updated_at=excluded.updated_at`,
      x.user_id, x.name || null, x.username || null, x.phone || null, x.contact ? 1 : 0, x.last_at || null, x.last_out ? 1 : 0, x.top_id || 0, x.unread || 0, T, T); }
  // the team's own chats (doctors, staff, leaders) are not students: never read, counted or recommended
  const team = new Set(all('SELECT tg_id FROM users WHERE tg_id IS NOT NULL').map(x => String(x.tg_id))); try { for (const x of all('SELECT tg_id FROM leaders WHERE tg_id IS NOT NULL')) team.add(String(x.tg_id)); } catch { /* */ }
  for (const x of r.chats || []) if (team.has(String(x.user_id))) run('UPDATE tgc_chats SET staff=1 WHERE user_id=?', x.user_id);
  const bs = all("SELECT id, code, batch_no FROM batches WHERE active=1 AND batch_no IS NOT NULL AND batch_no<>''");
  for (const g of r.groups || []) {
    const o = one('SELECT * FROM tgc_groups WHERE chat_id=?', g.chat_id), t = String(g.title || '').toUpperCase(), auto = (bs.find(b => t.includes(b.batch_no)) || {}).id || null;
    if (!o) run('INSERT INTO tgc_groups(chat_id,title,type,members,username,admin,batch_id,last_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)', g.chat_id, g.title || '', g.type || 'group', g.members ?? null, g.username || null, g.admin ? 1 : 0, auto, g.last_at || null, T);
    else run('UPDATE tgc_groups SET title=?, type=?, members=COALESCE(?,members), username=?, admin=?, batch_id=?, last_at=?, updated_at=? WHERE chat_id=?', g.title || '', g.type || 'group', g.members ?? null, g.username || null, g.admin ? 1 : 0, o.m_batch ? o.batch_id : (auto || o.batch_id), g.last_at || null, T, g.chat_id);
  }
  return { chats: (r.chats || []).length, groups: (r.groups || []).length };
}
// link a chat to a student: never two students on one chat; one changed by hand (✋) is left alone
function linkChat(c, uid, by) { if (!c || !uid || c.m_link || (c.tg_user && c.tg_user !== uid)) return false; if (one('SELECT 1 x FROM cust WHERE tg_user=? AND id<>?', uid, c.id)) return false;
  if (c.tg_user !== uid) { run('UPDATE cust SET tg_user=?, tg_by=?, tg_at=?, tg_named=NULL, updated_at=? WHERE id=?', uid, by, Date.now(), Date.now(), c.id); log(c.id, 'link', null, uid, null, by); }
  run('UPDATE tgc_chats SET cust_id=? WHERE user_id=?', c.id, uid); return true; }
function linkAll() {
  let n = 0;
  // the chat's own phone (he's a contact / shared his number)
  for (const ch of all('SELECT user_id, phone FROM tgc_chats WHERE phone IS NOT NULL AND cust_id IS NULL AND staff=0')) { const t9 = tail(ch.phone); if (!t9) continue;
    const cs = all('SELECT * FROM cust WHERE phone_t=? AND tg_user IS NULL AND m_link=0', t9); if (cs.length === 1 && linkChat(cs[0], ch.user_id, 'contact')) n++; }
  // Nerdio's Telegram id / the bot / by hand: the chat knows its student
  run('UPDATE tgc_chats SET cust_id=(SELECT id FROM cust WHERE cust.tg_user=tgc_chats.user_id LIMIT 1) WHERE cust_id IS NULL OR cust_id NOT IN (SELECT id FROM cust WHERE tg_user=tgc_chats.user_id)');
  return n;
}

/* ---------- what a message is about (free: words; optional AI later) ---------- */
const CAT = [
  ['complaint', /(شكو[ىي]|اشتك[يى]|مش راضي|مش راضيه|زعلان|زعلانه|سي[ئء]|وحش[هة]?|ضعيف|مستوى الشرح|الشرح (مش|وحش|ضعيف|سي)|أسوأ|اسوء|اسوأ|مقصر|تقصير|حرام عليكم|نصب|استغلال|استرجاع|رجعولي فلوسي|refund|مش مستاهل|ميستاهلش)/i],
  ['problem', /(مشكل[هة]|مش شغال|مابيشتغلش|مبيشتغلش|مش بيفتح|مابيفتحش|مبيفتحش|مش ظاهر|مش لاقي|مش لاقيه|مش عارف (ادخل|افتح|اشغل)|جهاز تاني|الجهاز|باسورد|كلم[هة] السر|نسيت|اتقفل|مقفول|error|ايرور|خطأ|بيقطع|مش بيحمل|login|مش قادر|مقدرش|ماقدرتش|معرفتش|ريست|reset|اختف|مش موجود[هة]?|ناقص[هة]?|مبتظهرش|مش راضي يفتح)/i],
  ['inquiry', /(بكام|السعر|سعره|سعرها|الاسعار|الأسعار|اشترك|اشتراك|تقسيط|قسط|اقساط|أقساط|ازاي ادفع|طريق[هة] الدفع|طرق الدفع|تحويل|عرض|خصم|امتى|متى|موعد|ميعاد|الكورس|المديول|الموديول|لينك|رابط|تفاصيل|استفسار|عايز اعرف|ممكن اعرف|هل فيه|هل في)/i],
  ['praise', /(شكرا|شكرًا|جزاكم الله|جزاك الله|تسلم|تسلموا|ممتاز|رائع|روع[هة]|الله يعطيكم|فادني|مفيد|استفدت|ابدع|ربنا يكرمكم|ربنا يبارك|حلو جدا|عظيم|متميز|perfect|thank)/i],
];
const TOPIC = [['login', /(باسورد|كلم[هة] السر|login|ادخل|الدخول|الجهاز|جهاز تاني|ريست|reset|اتقفل الحساب|الحساب)/i], ['video', /(فيديو|الفيديو|بيقطع|الصوت|مش بيحمل|الريكورد|التسجيل)/i],
  ['payment', /(بكام|اشتراك|دفع|ادفع|دفعت|قسط|اقساط|أقساط|تحويل|فلوس|سعر|خصم|استرجاع|فيزا|ابل باي|apple pay|بنك)/i], ['content', /(محاضر[هة]|شرح|ملف|الملفات|pdf|سلايد|اسئل[هة]|أسئل[هة]|كويز|quiz|تجميع|ناقص|الامتحان|ملخص)/i],
  ['schedule', /(امتى|متى|موعد|ميعاد|تأخير|اتأخر|متأخر|لسه ما نزل|لسه منزلش|منزلش|نزلت امتى)/i]];
const TOPIC_L = { login: 'الدخول والأجهزة', video: 'الفيديوهات', payment: 'الدفع والأقساط', content: 'المحتوى والملفات', schedule: 'المواعيد والتأخير', other: 'تاني' };
const CAT_L = { complaint: 'شكوى', problem: 'مشكلة', inquiry: 'استفسار', praise: 'شكر', doctor: 'عن دكتور' };
const NEG = /(وحش|ضعيف|مش فاهم|مش بيشرح|سي[ئء]|بطي[ءئ]|ملل|ممل|مش كويس|اسوأ|أسوأ|مش واضح|سريع جدا)/i;
const an = s => String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
const COMMON = new Set(['محمد', 'احمد', 'محمود', 'علي', 'عبد', 'عبدالله', 'مصطفي', 'سارة', 'ساره', 'عمرو', 'يوسف', 'علاء', 'حسن', 'حسين', 'عمر', 'خالد', 'ابراهيم', 'دكتور', 'دكتوره', 'mohamed', 'ahmed', 'mohammed', 'ali', 'salah', 'sara', 'omar', 'dr', 'doctor']);
let docCache = { at: 0, aid: 0, list: [] };
function doctorTokens() { if (docCache.aid === D.aid() && Date.now() - docCache.at < 10 * 60e3) return docCache.list;
  // the family name (the last word; a one-word name as it is): a first name students share (يوسف، عمرو…) would point at the wrong person
  const list = []; for (const d of all("SELECT id, name FROM users WHERE role='doctor'")) { const ws = an(d.name).replace(/^(د|دكتور|dr)\.?\s*/, '').split(/[^\p{L}]+/u).filter(Boolean), w = ws[ws.length - 1] || '';
    const t = w.replace(/^ال/, ''); if (t.length >= 4 && !COMMON.has(w) && !COMMON.has(t)) list.push({ id: d.id, t }); }
  docCache = { at: Date.now(), aid: D.aid(), list }; return list; }
function classify(text) {
  const t = String(text || '').trim(); if (t.length < 3) return null; const a = an(t);
  let cat = null; for (const [k, re] of CAT) if (re.test(t)) { cat = k; break; }
  if (cat === 'praise' && t.length < 15) cat = null; // a plain «شكرًا» after help isn't feedback
  const doc = doctorTokens().find(x => a.includes(x.t));
  if (!cat && !doc) return null;
  const topic = (TOPIC.find(([, re]) => re.test(t)) || ['other'])[0];
  return { cat: cat || 'doctor', topic, doctor_id: doc ? doc.id : null, tone: doc ? (cat === 'complaint' || NEG.test(t) ? 'neg' : cat === 'praise' ? 'pos' : 'mention') : null };
}
const ACK = /^(شكرا|شكرًا|شكرا جزيلا|متشكر|تمام|ماشي|اوك|أوك|ok|okay|thanks|thank you|حاضر|تسلم|👍|🙏|❤️|🌹|💙)[.!\s👍🙏❤️]*$/i;
const PHONE_RE = /(?:\+?966|00966|0)?5\d{8}|(?:\+?20|0020|0)?1[0125]\d{8}/g;
// one chat, the messages after the last one read
function processChat(ch, msgs, T = Date.now()) {
  let { n_in, n_out, first_at, last_in_at, last_out_at, reply_first, reply_sum, reply_n, inquiry_at } = ch, pending = ch.waiting_since || null, made = 0, readId = ch.read_id;
  const c = ch.cust_id ? get(ch.cust_id) : null, phones = new Set();
  for (const m of msgs) {
    readId = Math.max(readId, m.id); if (!first_at || m.at < first_at) first_at = m.at;
    if (m.out) { n_out++; last_out_at = Math.max(last_out_at || 0, m.at); if (pending) { const d = m.at - pending; if (reply_first == null) reply_first = d; reply_sum += d; reply_n++; pending = null; } continue; }
    n_in++; last_in_at = Math.max(last_in_at || 0, m.at);
    const text = String(m.text || ''), k = classify(text);
    // «شكرًا / تمام / 👍» or praise doesn't wait for an answer
    if (!pending && !(ACK.test(text.trim()) || (k && k.cat === 'praise'))) pending = m.at;
    for (const p of L.toEn(text).replace(/[\s-]+/g, '').match(PHONE_RE) || []) phones.add(p);
    if (!k) continue; if (k.cat === 'inquiry') inquiry_at = Math.max(inquiry_at || 0, m.at);
    const old = T - m.at > 30 * DAY, info = ['praise', 'doctor'].includes(k.cat);
    // the same thing said again in a few days is one problem, not two
    if (!info && one("SELECT 1 x FROM tgc_issues WHERE user_id=? AND cat=? AND topic=? AND status IN ('open','old') AND at>?", ch.user_id, k.cat, k.topic, m.at - 3 * DAY)) continue;
    const r = run('INSERT OR IGNORE INTO tgc_issues(user_id,msg_id,cust_id,batch_id,cat,topic,doctor_id,tone,text,at,status,via) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', ch.user_id, m.id, c ? c.id : null, c ? c.batch_id : null, k.cat, k.topic, k.doctor_id, k.tone, text.slice(0, 600), m.at, info ? 'info' : old ? 'old' : 'open', 'kw');
    if (r.changes) made++;
  }
  run(`UPDATE tgc_chats SET read_id=?, n_in=?, n_out=?, first_at=?, last_in_at=?, last_out_at=?, waiting_since=?, reply_first=?, reply_sum=?, reply_n=?, inquiry_at=?, updated_at=? WHERE user_id=?`,
    readId, n_in, n_out, first_at || null, last_in_at || null, last_out_at || null, pending, reply_first ?? null, reply_sum, reply_n, inquiry_at || null, T, ch.user_id);
  // a phone he typed in the chat → his account (only if exactly one student has it and neither is linked)
  if (!ch.cust_id) for (const p of phones) { const cs = all('SELECT * FROM cust WHERE phone_t=? AND tg_user IS NULL AND m_link=0', tail(p)); if (cs.length === 1 && linkChat(cs[0], ch.user_id, 'chat_phone')) break; }
  return made;
}
// open issues that got an answer: an inquiry once we answered; a problem / complaint once we answered and he didn't raise one again for 2 days
function settle(T = Date.now()) {
  let n = 0;
  for (const is of all("SELECT i.*, c.last_out_at, c.last_in_at FROM tgc_issues i JOIN tgc_chats c ON c.user_id=i.user_id WHERE i.status='open'")) {
    if (!is.last_out_at || is.last_out_at <= is.at) continue;
    if (is.cat === 'inquiry' || (T - is.last_out_at > 48 * H && !one("SELECT 1 x FROM tgc_issues WHERE user_id=? AND cat IN ('problem','complaint') AND at>? AND id<>?", is.user_id, is.last_out_at, is.id))) {
      run("UPDATE tgc_issues SET status='solved', solved_at=?, via=COALESCE(via,'kw') WHERE id=?", is.last_out_at, is.id); n++; }
  }
  run('UPDATE tgc_issues SET cust_id=(SELECT cust_id FROM tgc_chats WHERE tgc_chats.user_id=tgc_issues.user_id), batch_id=(SELECT batch_id FROM cust WHERE cust.id=(SELECT cust_id FROM tgc_chats WHERE tgc_chats.user_id=tgc_issues.user_id)) WHERE cust_id IS NULL AND user_id IN (SELECT user_id FROM tgc_chats WHERE cust_id IS NOT NULL)');
  return n;
}
async function readChats(deadline, maxChats) {
  let chats = 0, msgs = 0, issues = 0;
  for (const ch of all('SELECT * FROM tgc_chats WHERE top_id>read_id AND staff=0 ORDER BY last_at DESC LIMIT ?', maxChats)) {
    if (Date.now() > deadline) break; let ms;
    // the first time: its newest 300 messages (and when it started); after that, every new message
    try { if (!ch.read_id) { const r = await TU().firstRead(ch.user_id, 300); ms = r.msgs; if (r.first_at) { ch.first_at = r.first_at; run('UPDATE tgc_chats SET first_at=? WHERE user_id=?', r.first_at, ch.user_id); } } else ms = await TU().history(ch.user_id, ch.read_id, 500); }
    catch (e) { if (e.status === 429 || e.code === 'down' || e.code === 'login') break; run('UPDATE tgc_chats SET read_id=top_id WHERE user_id=?', ch.user_id); continue; }
    if (!ms.length) { run('UPDATE tgc_chats SET read_id=top_id WHERE user_id=?', ch.user_id); continue; }
    issues += processChat(ch, ms); chats++; msgs += ms.length; await sleep(Number(process.env.VMX_TGC_GAP ?? 350));
  }
  return { chats, msgs, issues };
}
// a group / channel: members and how alive it is (the last 30 days)
async function readGroups(deadline) { let n = 0;
  for (const g of all('SELECT * FROM tgc_groups WHERE batch_id IS NOT NULL ORDER BY updated_at LIMIT 40')) { if (Date.now() > deadline) break;
    try { const s = await TU().chatStats(g.chat_id, 30); run('UPDATE tgc_groups SET members=COALESCE(?,members), days=?, updated_at=? WHERE chat_id=?', s.members ?? null, JSON.stringify(s.days || []), Date.now(), g.chat_id); n++; } catch (e) { if (e.status === 429) break; }
    await sleep(Number(process.env.VMX_TGC_GAP ?? 350)); }
  return n; }

/* ---------- the name the academy account shows: «KF226-014 محمد» ---------- */
async function rename(c) {
  if (!c || !c.code || setting('cust_tg_name') === '0') return false; const want = label(c); if (c.tg_named === want) return true;
  const known = c.tg_user && one('SELECT 1 x FROM tgc_chats WHERE user_id=?', c.tg_user); if (!known && !c.phone) return false;
  try { const r = await TU().contactName({ user_id: known ? c.tg_user : null, phone: c.phone || null, first_name: c.code, last_name: first(c.name) });
    run('UPDATE cust SET tg_named=?, tg_named_at=? WHERE id=?', want, Date.now(), c.id);
    const got = r && Number(r.user_id); if (got && !c.tg_user && !c.m_link && !one('SELECT 1 x FROM cust WHERE tg_user=? AND id<>?', got, c.id)) { run("UPDATE cust SET tg_user=?, tg_by='phone', tg_at=? WHERE id=?", got, Date.now(), c.id); log(c.id, 'link', null, got, null, 'phone'); }
    return true;
  } catch (e) { if (e.status === 429) throw e; return false; }
}
function renameSoon(cid) { const aid = D.aid(); setImmediate(() => D.withAcademy(aid, async () => { if (!await TU().ready()) return; await rename(get(cid)); }).catch(e => console.error('cust rename', e.message))); }
async function renameAll(deadline, max) { let n = 0;
  for (const c of all("SELECT * FROM cust WHERE code IS NOT NULL AND (tg_named IS NULL OR substr(tg_named, 1, length(code))<>code) AND tg_user IS NOT NULL AND tg_user IN (SELECT user_id FROM tgc_chats) ORDER BY updated_at DESC LIMIT ?", max * 2)) {
    if (n >= max || Date.now() > deadline) break; if (c.tg_named === label(c)) continue;
    try { if (await rename(c)) n++; } catch { break; } await sleep(Number(process.env.VMX_TGC_GAP ?? 1200)); }
  return n; }

/* ---------- optional AI: a closer look at the new issues (a nightly cap) ---------- */
const AI_SYS = 'إنت بتصنّف رسايل طلبة لأكاديمية شرح طب على تليجرام. لكل رسالة رجّع: cat واحدة من complaint/problem/inquiry/praise/doctor/none، و topic واحدة من login/video/payment/content/schedule/other، و tone واحدة من pos/neg/mention/null، و summary جملة قصيرة بالعامية المصرية (أقل من 80 حرف) من غير أسماء ولا أرقام تليفونات. رجّع JSON بس: {"items":[{"id":..,"cat":..,"topic":..,"tone":..,"summary":".."}]}';
async function aiPass() {
  if (setting('cust_ai') !== '1') return 0; const CL = require('./claude'); if (!CL.enabled() || CL.kindBlocked('customers')) return 0;
  const cap = Math.max(0, Math.min(20, Number(setting('cust_ai_cap') || 3))); let calls = 0, done = 0;
  while (calls < cap) {
    const xs = all("SELECT id, text FROM tgc_issues WHERE via='kw' AND status IN ('open','info') AND at>? ORDER BY id DESC LIMIT 40", Date.now() - 3 * DAY); if (!xs.length) break;
    calls++; const txt = await CL.ask(AI_SYS, [{ role: 'user', content: JSON.stringify(xs.map(x => ({ id: x.id, text: String(x.text).replace(PHONE_RE, '…').slice(0, 400) }))) }], 3000, { kind: 'customers', what: 'تحليل رسايل الطلبة' });
    let j = null; try { j = JSON.parse(String(txt || '').replace(/^[^{]*/, '').replace(/[^}]*$/, '')); } catch { /* */ }
    const items = (j && Array.isArray(j.items)) ? j.items : []; if (!items.length) { run(`UPDATE tgc_issues SET via='kw0' WHERE id IN (${xs.map(x => x.id).join(',')})`); break; }
    for (const it of items) { const x = xs.find(y => y.id === Number(it.id)); if (!x) continue; const cat = ['complaint', 'problem', 'inquiry', 'praise', 'doctor'].includes(it.cat) ? it.cat : null;
      if (!cat) run("UPDATE tgc_issues SET status='none', via='ai' WHERE id=?", x.id);
      else run("UPDATE tgc_issues SET cat=?, topic=?, tone=COALESCE(?,tone), summary=?, via='ai', status=CASE WHEN ? IN ('praise','doctor') THEN 'info' ELSE status END WHERE id=?", cat, TOPIC_L[it.topic] ? it.topic : 'other', ['pos', 'neg', 'mention'].includes(it.tone) ? it.tone : null, String(it.summary || '').slice(0, 120) || null, cat, x.id);
      done++; }
    run(`UPDATE tgc_issues SET via='kw0' WHERE via='kw' AND id IN (${xs.map(x => x.id).join(',')})`);
  }
  return done;
}

/* ================= the nightly run (in the background, one at a time) ================= */
const running = new Map();
function state() { return J(setting('cust_sync'), {}); }
function kick(opts = {}) {
  ensure(); const aid = D.aid(); if (running.get(aid)) return { running: true };
  running.set(aid, Date.now()); set('cust_sync', JSON.stringify({ ...state(), running: true, started: Date.now() }));
  setImmediate(() => D.withAcademy(aid, () => syncAll(opts)).catch(e => { console.error('customers sync', e.message); D.withAcademy(aid, () => set('cust_sync', JSON.stringify({ ...state(), running: false, error: String(e.message).slice(0, 200), at: Date.now() }))); }).finally(() => running.delete(aid)));
  return { started: true };
}
async function syncAll(opts = {}) {
  ensure(); const t0 = Date.now(), out = { at: t0 }, night = !opts.day, deadline = t0 + (opts.budget || (night ? 150 : 20) * 60e3);
  try { Object.assign(out, await syncStudents()); } catch (e) { out.nerdio_error = String(e.message).slice(0, 160); }
  let codes = 0; for (const c of all('SELECT * FROM cust WHERE code IS NULL AND batch_id IS NOT NULL ORDER BY COALESCE(joined, created_at), id')) if (assignCode(c, null, 'auto')) codes++; out.codes = codes;
  if (await TU().ready()) {
    try { Object.assign(out, await syncChats()); out.linked = linkAll();
      Object.assign(out, { read: await readChats(deadline, Number(setting('cust_hist_chats') || (night ? 800 : 150))) }); out.settled = settle(); out.linked += linkAll();
      out.groups_read = await readGroups(deadline); out.named = await renameAll(deadline, Number(setting('cust_name_max') || (night ? 200 : 60)));
      out.ai = await aiPass().catch(e => { console.error('cust ai', e.message); return 0; });
    } catch (e) { out.tg_error = String(e.message).slice(0, 160); }
  } else out.tg = 'not_ready';
  try { outcomes(); } catch (e) { console.error('cust outcomes', e.message); }
  out.ms = Date.now() - t0; out.running = false; set('cust_sync', JSON.stringify(out)); return out;
}
const inWindow = hm => { const f = setting('cust_sync_from') || '02:00', t = setting('cust_sync_to') || '06:00'; return f <= t ? hm >= f && hm < t : hm >= f || hm < t; };
async function tick() {
  ensure(); if (setting('cust_on') === '0') return; const hm = L.localHM(), day = L.dayStr();
  if (!setting('cust_sync_day')) { set('cust_sync_day', 'first'); kick({ day: true }); } // the first time: a short run right away (the rest at night)
  else if (inWindow(hm) && setting('cust_sync_day') !== day) { set('cust_sync_day', day); kick(); }
  if (setting('cust_rec_on') !== '0' && hm >= (setting('cust_rec_time') || '09:30') && setting('cust_rec_day') !== day && !running.get(D.aid())) { set('cust_rec_day', day); try { await recsMorning(); } catch (e) { console.error('cust recs', e.message); } }
}

/* ================= recommendations (information: the owner decides) ================= */
const REC_L = { unanswered: '💬 مستني رد', problem: '🛠 مشكلة لسه مفتوحة', complaint: '⚠️ شكوى لسه مفتوحة', asked: '❓ سأل وما اشتركش', not_renewed: '🔁 ما جددش', overdue: '💳 عليه أقساط متأخرة', after_complaint: '🤝 متابعة بعد شكوى', loyal_next: '⭐ عميل دائم قبل المديول الجاي' };
const MSG = {
  unanswered: 'السلام عليكم يا {n}، معاك فريق {a}. نعتذر عن التأخير في الرد على حضرتك. إزاي نقدر نساعدك؟',
  problem: 'السلام عليكم يا {n}، معاك فريق {a}. حبينا نطمّن إن المشكلة اللي كلمتنا عنها اتحلت. لو لسه موجودة إحنا في الخدمة.',
  complaint: 'السلام عليكم يا {n}، معاك فريق {a}. وصلتنا ملاحظة حضرتك وبنهتم بيها جدًا. ممكن تحكيلنا التفاصيل علشان نحلها؟',
  asked: 'السلام عليكم يا {n}، معاك فريق {a}. حبينا نتابع مع حضرتك بخصوص استفسارك. لو محتاج أي تفاصيل عن الاشتراك إحنا موجودين.',
  not_renewed: 'السلام عليكم يا {n}، معاك فريق {a}. حضرتك كنت معانا في المديولات اللي فاتت، ونحب نطمّن هل فيه حاجة نقدر نساعدك فيها علشان تكمل معانا؟',
  overdue: 'السلام عليكم يا {n}، معاك فريق {a}. نحب نفكّر حضرتك بالقسط المتأخر. لو فيه أي استفسار بخصوص الدفع إحنا في الخدمة.',
  after_complaint: 'السلام عليكم يا {n}، معاك فريق {a}. حبينا نطمّن إن حضرتك راضي عن حل المشكلة اللي كلمتنا عنها.',
  loyal_next: 'السلام عليكم يا {n}، معاك فريق {a}. شكرًا إنك معانا من بدري. المديول الجاي قرّب، وحبينا نبلغ حضرتك أول بأول.',
};
const msgFor = (kind, name) => MSG[kind].replace('{n}', first(name) || 'دكتور').replace('{a}', brand());
// who takes it: customer service (in turns), the batch's follower (content / doctor) or its supervisor (complaints)
function ownerFor(kind, topic, bid, rr) {
  const b = bid ? one('SELECT coordinator_id, supervisor_id FROM batches WHERE id=?', bid) : null, act = id => id && one('SELECT id FROM users WHERE id=? AND active=1', id);
  if ((kind === 'complaint' || kind === 'after_complaint') && b && act(b.supervisor_id)) return ['supervisor', b.supervisor_id];
  if (kind === 'problem' && ['content', 'schedule'].includes(topic) && b && act(b.coordinator_id)) return ['coordinator', b.coordinator_id];
  const cs = all("SELECT id FROM users WHERE role='cs' AND active=1 ORDER BY id"); if (cs.length) return ['cs', cs[rr.i++ % cs.length].id];
  const ad = one("SELECT id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL ORDER BY id"); return ['admin', ad ? ad.id : null];
}
function curModules() { const out = new Map(); try { for (const p of OR().modulePairs()) { const b = one('SELECT id FROM batches WHERE code=?', p.batch); if (b) out.set(b.id, p); } } catch { /* */ } return out; }
const loyal = c => (c.mods || 0) + (c.ly_mods || 0) >= 2;
function buildRecs(day = L.dayStr(), T = Date.now()) {
  ensure(); if (one('SELECT 1 x FROM cust_recs WHERE day=?', day)) return all('SELECT * FROM cust_recs WHERE day=?', day);
  const want = [], seen = new Set(), rc = new Map(), recent = kind => { if (!rc.has(kind)) rc.set(kind, new Set(all('SELECT COALESCE(cust_id, -user_id) k FROM cust_recs WHERE kind=? AND day>=?', kind, L.dayStr(T - 7 * DAY)).map(x => x.k))); return rc.get(kind); };
  // one recommendation per student a day (the most important), and not the same kind again within a week
  const push = (kind, c, uid, reason, topic) => { const k = c ? c.id : -uid; if (!k || seen.has(k) || recent(kind).has(k)) return; seen.add(k); want.push({ kind, c, uid, reason, topic }); };
  const cOf = uid => one('SELECT * FROM cust WHERE id=(SELECT cust_id FROM tgc_chats WHERE user_id=?)', uid), nm = (c, ch) => (c && c.name) || (ch && ch.name) || '';
  // 1) wrote to us and nobody answered (3+ hours)
  for (const ch of all('SELECT * FROM tgc_chats WHERE staff=0 AND waiting_since IS NOT NULL AND waiting_since<? AND waiting_since>? ORDER BY waiting_since', T - 3 * H, T - 14 * DAY)) push('unanswered', cOf(ch.user_id), ch.user_id, `كتب لنا من ${L.dayStr(ch.waiting_since)} ${L.localHM(ch.waiting_since)} ومحدش رد عليه`);
  // 2) a problem / complaint still open after a day
  for (const is of all("SELECT * FROM tgc_issues WHERE status='open' AND cat IN ('complaint','problem') AND at<? AND at>? ORDER BY cat='complaint' DESC, at", T - DAY, T - 14 * DAY)) push(is.cat, is.cust_id ? get(is.cust_id) : null, is.user_id, `${CAT_L[is.cat]} (${TOPIC_L[is.topic] || 'تاني'}) من ${L.dayStr(is.at)}: «${String(is.summary || is.text).slice(0, 120)}»`, is.topic);
  // 3) asked about subscribing and didn't subscribe in the batch's module now
  const cur = curModules();
  for (const ch of all('SELECT * FROM tgc_chats WHERE staff=0 AND inquiry_at>? AND inquiry_at<? ORDER BY inquiry_at DESC', T - 14 * DAY, T - DAY)) { const c = cOf(ch.user_id), p = c && c.batch_id ? cur.get(c.batch_id) : null;
    const cs = c ? J(c.courses, []) : [], subd = p ? cs.some(e => e.c === p.cur.nerdio_course_id && !e.f) : cs.some(e => !e.f && (e.a || 0) > ch.inquiry_at - DAY); if (!subd) push('asked', c, ch.user_id, `سأل يوم ${L.dayStr(ch.inquiry_at)} ولسه ما اشتركش${p ? ` في ${require('./clean').cleanTitle(p.cur.name)}` : ''}`); }
  // 4) late installments
  for (const c of all('SELECT * FROM cust WHERE overdue>0 ORDER BY debt DESC LIMIT 60')) push('overdue', c, c.tg_user, `عليه ${money(c.debt, c.currency)} (${c.overdue} قسط متأخر)`);
  // 5) paid before in the batch, not in the module now
  for (const [bid, p] of cur) for (const c of all('SELECT * FROM cust WHERE batch_id=? AND mods>0 ORDER BY (COALESCE(mods,0)+COALESCE(ly_mods,0)) DESC, last_paid_at DESC', bid)) { const cs = J(c.courses, []); if (cs.some(e => e.c === p.cur.nerdio_course_id)) continue;
    const pm = [...p.prevs].reverse().find(m => cs.some(e => e.c === m.nerdio_course_id && !e.f && e.p > 0)); if (pm) push('not_renewed', c, c.tg_user, `اشترك في ${require('./clean').cleanTitle(pm.name)} وما اشتركش في ${require('./clean').cleanTitle(p.cur.name)}${loyal(c) ? ' · ⭐ عميل دائم' : ''}`); }
  // 6) a complaint solved 3-7 days ago: is he happy?
  for (const is of all("SELECT * FROM tgc_issues WHERE cat='complaint' AND status='solved' AND solved_at<? AND solved_at>?", T - 3 * DAY, T - 7 * DAY)) push('after_complaint', is.cust_id ? get(is.cust_id) : null, is.user_id, `شكوى اتحلت يوم ${L.dayStr(is.solved_at)}: نطمن إنه راضي`);
  // 7) a loyal student before the batch's next module
  try { for (const m of all("SELECT m.* FROM modules m JOIN batches b ON b.id=m.batch_id WHERE b.active=1 AND m.nerdio_course_id IS NOT NULL AND m.start_date>=? AND m.start_date<=?", L.dayStr(T), L.dayStr(T + 10 * DAY)))
    for (const c of all('SELECT * FROM cust WHERE batch_id=?', m.batch_id)) if (loyal(c) && !J(c.courses, []).some(e => e.c === m.nerdio_course_id)) push('loyal_next', c, c.tg_user, `⭐ اشترك في ${(c.mods || 0) + (c.ly_mods || 0)} مديولات، و«${require('./clean').cleanTitle(m.name)}» بيبدأ ${m.start_date}`); } catch { /* */ }
  const max = Math.max(5, Math.min(200, Number(setting('cust_rec_max') || 40))), rr = { i: Number(setting('cust_rr') || 0) };
  for (const w of want.slice(0, max)) { const [owner, oid] = ownerFor(w.kind, w.topic, w.c && w.c.batch_id, rr), ch = w.uid ? one('SELECT * FROM tgc_chats WHERE user_id=?', w.uid) : null;
    run('INSERT INTO cust_recs(day,cust_id,user_id,kind,owner,owner_id,reason,msg) VALUES(?,?,?,?,?,?,?,?)', day, w.c ? w.c.id : null, w.uid || (w.c && w.c.tg_user) || null, w.kind, owner, oid, w.reason, msgFor(w.kind, nm(w.c, ch))); }
  set('cust_rr', rr.i); return all('SELECT * FROM cust_recs WHERE day=?', day);
}
const chatUrl = (uid, username) => (username ? `https://t.me/${username}` : uid ? `tg://user?id=${uid}` : null);
function recText(r) { const c = r.cust_id ? get(r.cust_id) : null, ch = r.user_id ? one('SELECT name FROM tgc_chats WHERE user_id=?', r.user_id) : null, b = c && c.batch_id ? one('SELECT code FROM batches WHERE id=?', c.batch_id) : null;
  return `🎯 ترشيح #${r.id} · ${REC_L[r.kind] || r.kind}\n👤 ${c ? `${c.code ? c.code + ' · ' : ''}${c.name || ''}` : (ch && ch.name) || 'طالب على تليجرام'}${b ? ` · دفعة ${b.code}` : ''}\n📌 ${r.reason}\n\n💬 رسالة مقترحة (عدّلها براحتك):\n${r.msg}\n\n(ترشيح بس: إنت اللي تقرر)`; }
async function sendRec(r) {
  const to = r.owner_id ? one('SELECT * FROM users WHERE id=? AND active=1', r.owner_id) : null; if (!to || !to.tg_id) return false;
  const ch = r.user_id ? one('SELECT username FROM tgc_chats WHERE user_id=?', r.user_id) : null, url = chatUrl(r.user_id, ch && ch.username), text = recText(r);
  const viaCs = ['cs', 'admin', 'supervisor'].includes(to.role) && require('./csbot').botOf(D.aid()).token;
  const rows = d => [...(url ? [[{ text: '💬 افتح المحادثة', url }]] : []), [{ text: '✅ اتعمل', callback_data: `${d}:d:${r.id}` }, { text: '⏭ تخطي', callback_data: `${d}:s:${r.id}` }]];
  let ok = null;
  if (viaCs) { const CSB = require('./csbot'); ok = await CSB.say(to.tg_id, text, { reply_markup: { inline_keyboard: rows('cs:r') } }); if (!ok && url) ok = await CSB.say(to.tg_id, text, { reply_markup: { inline_keyboard: rows('cs:r').slice(1) } }); }
  // the team bot: the follower, or someone who never opened the customer-service bot
  if (!ok) { const B = require('./bot'); ok = await B.send(to.tg_id, text, { reply_markup: { inline_keyboard: rows('cr') } }).catch(() => null); if (!ok && url) ok = await B.send(to.tg_id, text, { reply_markup: { inline_keyboard: rows('cr').slice(1) } }).catch(() => null); }
  if (ok) run('UPDATE cust_recs SET sent_at=? WHERE id=?', Date.now(), r.id); return !!ok;
}
async function recsMorning() {
  const rs = buildRecs(), per = Math.max(1, Math.min(40, Number(setting('cust_rec_per') || 12))), cnt = {}; let sent = 0;
  for (const r of rs.filter(x => x.status === 'new' && !x.sent_at)) { const k = r.owner_id || 0; if ((cnt[k] = (cnt[k] || 0) + 1) > per) continue; if (await sendRec(r)) sent++; await sleep(Number(process.env.VMX_TGC_GAP ?? 400)); }
  return { recs: rs.length, sent };
}
function recDecide(u, id, what) {
  ensure(); const r = one('SELECT * FROM cust_recs WHERE id=?', id); if (!r) throw err('الترشيح مش موجود', 404);
  if (!(u.role === 'admin' || u.id === r.owner_id || (u.role === 'cs' && r.owner === 'cs') || u.role === 'supervisor')) throw err('مش مسموح', 403);
  if (r.status !== 'new') return { ok: true, msg: r.status === 'done' ? 'اتسجل قبل كده إنه اتعمل ✓' : 'اتسجل قبل كده إنه اتخطى' };
  run('UPDATE cust_recs SET status=?, done_at=?, done_by=? WHERE id=?', what === 'done' ? 'done' : 'skip', Date.now(), u.id, id);
  return { ok: true, msg: what === 'done' ? `✅ ترشيح #${id} اتسجل إنه اتعمل. هنتابع رد الطالب.` : `⏭ ترشيح #${id} اتخطى.` };
}
// after ✅: did he answer? did he subscribe? (nightly)
function outcomes(T = Date.now()) {
  for (const r of all("SELECT * FROM cust_recs WHERE status='done' AND (outcome IS NULL OR outcome='replied') AND done_at>?", T - 14 * DAY)) {
    const c = r.cust_id ? get(r.cust_id) : null, ch = r.user_id ? one('SELECT last_in_at FROM tgc_chats WHERE user_id=?', r.user_id) : null;
    if (c && c.last_paid_at && c.last_paid_at > r.done_at) run("UPDATE cust_recs SET outcome='subscribed', outcome_at=? WHERE id=?", c.last_paid_at, r.id);
    else if (!r.outcome && ch && ch.last_in_at && ch.last_in_at > r.done_at) run("UPDATE cust_recs SET outcome='replied', outcome_at=? WHERE id=?", ch.last_in_at, r.id);
  }
}

/* ================= reading for the dashboard and the bots ================= */
function scopeIds(u) { return u && u.role === 'supervisor' ? (L.batchIds(u) || []) : null; }
const phoneOk = u => !!u && ['admin', 'cs'].includes(u.role);
// a WhatsApp link that works: the country code in front (05… → 9665…, 01… → 201…)
function waOf(p) { let d = digits(L.toEn(p)); if (!d) return null; if (d.startsWith('00')) d = d.slice(2); else if (/^05\d{8}$/.test(d)) d = '966' + d.slice(1); else if (/^01\d{9}$/.test(d)) d = '20' + d.slice(1); else if (/^5\d{8}$/.test(d)) d = '966' + d; return d.length >= 10 ? 'https://wa.me/' + d : null; }
function card(id, u) {
  const c = get(id); if (!c) return null; const b = c.batch_id ? one('SELECT id, code, batch_no FROM batches WHERE id=?', c.batch_id) : null;
  const ch = c.tg_user ? one('SELECT * FROM tgc_chats WHERE user_id=?', c.tg_user) : null;
  const open = one("SELECT COUNT(*) n FROM tgc_issues WHERE cust_id=? AND status='open' AND cat IN ('problem','complaint')", c.id).n, compl = one("SELECT COUNT(*) n FROM tgc_issues WHERE cust_id=? AND cat='complaint'", c.id).n;
  const late = (() => { try { return one('SELECT * FROM stu_late WHERE nerdio_id=?', c.nerdio_id || '') || null; } catch { return null; } })(), total = (c.mods || 0) + (c.ly_mods || 0);
  const disc = loyal(c) && !c.overdue && !(late && late.times > 1) ? `اشترك في ${total} مديولات${late ? '' : ' ومعندوش أي تأخير'}` : null;
  return { id: c.id, code: c.code, name: c.name, nerdio_id: c.nerdio_id, batch: b ? { id: b.id, code: b.code, no: b.batch_no } : null, phone: u && !phoneOk(u) ? (c.phone ? '…' + digits(c.phone).slice(-3) : null) : c.phone, wa: !u || phoneOk(u) ? waOf(c.phone) : null,
    mods: c.mods, paid: c.paid, debt: c.debt, overdue: c.overdue, currency: c.currency, ly_mods: c.ly_mods, ly_paid: c.ly_paid, ly_code: c.ly_code, loyal: loyal(c), discount: disc,
    manual: { code: !!c.m_code, name: !!c.m_name, link: !!c.m_link, batch: !!c.m_batch }, reg_at: c.reg_at,
    tg: c.tg_user ? { user_id: c.tg_user, by: c.tg_by, name: ch ? ch.name : null, username: ch ? ch.username : null, last_at: ch ? ch.last_at : null, last_in_at: ch ? ch.last_in_at : null, waiting_since: ch ? ch.waiting_since : null, url: chatUrl(c.tg_user, ch && ch.username), chat: !!ch, named: c.tg_named } : null,
    open_issues: open, complaints: compl, old_codes: all('SELECT code, new_code, until FROM cust_old WHERE cust_id=? ORDER BY id DESC', c.id), courses: J(c.courses, []) };
}
function search(q, u, lim = 20) {
  ensure(); const s = String(L.toEn(q || '')).trim(); if (s.length < 2) return [];
  const sc = scopeIds(u), inS = sc ? ` AND (c.batch_id IN (${(sc.length ? sc : [0]).join(',')}) OR c.batch_id IS NULL)` : '', out = [], add = (rows, via) => { for (const r of rows) if (!out.some(x => x.id === r.id)) out.push({ ...r, via }); };
  const d = digits(s);
  if (d.length >= 8 && d.length === s.replace(/[\s+()-]/g, '').length) add(all(`SELECT c.* FROM cust c WHERE c.phone_t=?${inS} LIMIT ?`, d.slice(-9), lim), 'phone');
  else {
    const C = normCode(s);
    if (/[A-Z]/.test(C) && /\d/.test(C)) { add(all(`SELECT c.* FROM cust c WHERE c.code=?${inS}`, C), 'code'); add(all(`SELECT c.*, o.code old_code FROM cust_old o JOIN cust c ON c.id=o.cust_id WHERE o.code=?${inS}`, C), 'old_code'); add(all(`SELECT c.* FROM cust c WHERE c.code LIKE ?${inS} ORDER BY c.code LIMIT ?`, C + '%', lim), 'code'); }
    if (out.length < lim) add(all(`SELECT c.* FROM cust c LEFT JOIN tgc_chats t ON t.user_id=c.tg_user WHERE (c.name LIKE ? OR c.reg_name LIKE ? OR t.name LIKE ?)${inS} ORDER BY c.mods DESC LIMIT ?`, `%${s}%`, `%${s}%`, `%${s}%`, lim), 'name');
  }
  return out.slice(0, lim).map(r => ({ ...card(r.id, u), via: r.via, old_code: r.old_code || null }));
}
function list(u, f = {}) {
  ensure(); const sc = scopeIds(u), w = ['1=1'], a = [];
  if (sc) w.push(`c.batch_id IN (${(sc.length ? sc : [0]).join(',')})`);
  if (f.batch) { w.push('c.batch_id=?'); a.push(Number(f.batch)); }
  if (f.filter === 'nocode') w.push('c.code IS NULL'); if (f.filter === 'notg') w.push('(c.tg_user IS NULL OR c.tg_user NOT IN (SELECT user_id FROM tgc_chats))');
  if (f.filter === 'loyal') w.push('(COALESCE(c.mods,0)+COALESCE(c.ly_mods,0))>=2'); if (f.filter === 'manual') w.push('(c.m_code+c.m_name+c.m_link+c.m_batch)>0'); if (f.filter === 'reg') w.push('c.reg_at IS NOT NULL');
  if (f.filter === 'nonerdio') w.push('c.nerdio_id IS NULL'); if (f.filter !== 'all' && f.filter !== 'nonerdio' && f.filter !== 'reg') w.push('(c.nerdio_id IS NOT NULL OR c.reg_at IS NOT NULL)');
  const rows = all(`SELECT c.*, b.code bcode, b.batch_no FROM cust c LEFT JOIN batches b ON b.id=c.batch_id WHERE ${w.join(' AND ')} ORDER BY c.code IS NULL DESC, b.code, c.code LIMIT 1000`, ...a);
  return rows.map(c => ({ id: c.id, code: c.code, name: c.name, batch: c.bcode, batch_no: c.batch_no, phone: phoneOk(u) ? c.phone : null, wa: phoneOk(u) ? waOf(c.phone) : null, tg: !!c.tg_user, tg_by: c.tg_by, mods: c.mods, ly_mods: c.ly_mods, loyal: loyal(c), overdue: c.overdue, nerdio: !!c.nerdio_id, manual: !!(c.m_code || c.m_name || c.m_link || c.m_batch) }));
}
async function file(id, u) {
  ensure(); const k = card(id, u); if (!k) throw err('الطالب مش موجود', 404); const sc = scopeIds(u); if (sc && k.batch && !sc.includes(k.batch.id)) throw err('الطالب ده مش في دفعاتك', 403);
  const issues = all("SELECT id, cat, topic, tone, text, summary, at, status, solved_at, doctor_id, (SELECT name FROM users WHERE id=doctor_id) doctor FROM tgc_issues WHERE cust_id=? AND status<>'none' ORDER BY at DESC LIMIT 60", id).map(x => ({ ...x, text: x.text ? x.text.replace(PHONE_RE, '…') : x.text }));
  const logs = all('SELECT l.*, us.name by_name FROM cust_log l LEFT JOIN users us ON us.id=l.by WHERE l.cust_id=? ORDER BY l.id DESC LIMIT 60', id), recs = all('SELECT * FROM cust_recs WHERE cust_id=? ORDER BY id DESC LIMIT 20', id);
  let msgs = null, msgs_err = null; if (k.tg && k.tg.chat) { try { if (await TU().ready()) msgs = (await TU().lastMsgs(k.tg.user_id, 30)).map(m => ({ ...m, text: phoneOk(u) ? m.text : String(m.text || '').replace(PHONE_RE, '…') })); } catch (e) { msgs_err = e.message; } }
  return { ...k, issues, log: logs, recs, msgs, msgs_err, nerdio_notes: k.nerdio_id ? (() => { try { return OR().notes(k.nerdio_id); } catch { return []; } })() : [] };
}
function issues(u, f = {}) { ensure(); const sc = scopeIds(u), w = ["i.status<>'none'"], a = [];
  if (sc) w.push(`i.batch_id IN (${(sc.length ? sc : [0]).join(',')})`); if (f.status) { w.push('i.status=?'); a.push(f.status); } if (f.cat) { w.push('i.cat=?'); a.push(f.cat); } if (f.batch) { w.push('i.batch_id=?'); a.push(Number(f.batch)); }
  return all(`SELECT i.id, i.cat, i.topic, i.tone, i.summary, i.text, i.at, i.status, i.solved_at, i.batch_id, i.cust_id, b.code batch, c.code, c.name, t.name chat_name, (SELECT name FROM users WHERE id=i.doctor_id) doctor FROM tgc_issues i LEFT JOIN batches b ON b.id=i.batch_id LEFT JOIN cust c ON c.id=i.cust_id LEFT JOIN tgc_chats t ON t.user_id=i.user_id WHERE ${w.join(' AND ')} ORDER BY i.at DESC LIMIT 400`, ...a)
    .map(x => ({ ...x, text: x.text ? x.text.replace(PHONE_RE, '…') : x.text })); }
function setIssue(u, id, status) { ensure(); if (!['admin', 'cs', 'supervisor'].includes(u.role)) throw err('مش مسموح', 403); if (!['open', 'solved'].includes(status)) throw err('حالة غلط');
  const x = one('SELECT * FROM tgc_issues WHERE id=?', id); if (!x) throw err('مش موجودة', 404); const sc = scopeIds(u); if (sc && x.batch_id && !sc.includes(x.batch_id)) throw err('مش مسموح', 403);
  run('UPDATE tgc_issues SET status=?, solved_at=?, solved_by=? WHERE id=?', status, status === 'solved' ? Date.now() : null, status === 'solved' ? u.id : null, id); return { ok: true }; }
// problems many students of one batch have (14 days), doctors' mentions, each batch's groups and subscriptions
function insights(u) {
  ensure(); const T = Date.now(), sc = scopeIds(u), inB = sc ? ` AND i.batch_id IN (${(sc.length ? sc : [0]).join(',')})` : '';
  const repeated = all(`SELECT i.batch_id, b.code batch, i.topic, COUNT(DISTINCT i.user_id) students, COUNT(*) n, SUM(i.status='open') open FROM tgc_issues i LEFT JOIN batches b ON b.id=i.batch_id WHERE i.cat IN ('problem','complaint') AND i.at>?${inB} GROUP BY i.batch_id, i.topic HAVING students>=3 ORDER BY students DESC`, T - 14 * DAY).map(x => ({ ...x, topic_l: TOPIC_L[x.topic] || x.topic }));
  const topics = all(`SELECT i.topic, i.cat, COUNT(*) n FROM tgc_issues i WHERE i.at>? AND i.cat IN ('problem','complaint','inquiry')${inB} GROUP BY i.topic, i.cat`, T - 30 * DAY).map(x => ({ ...x, topic_l: TOPIC_L[x.topic] || x.topic, cat_l: CAT_L[x.cat] }));
  const doctors = all(`SELECT i.doctor_id, us.name doctor, SUM(i.tone='pos') pos, SUM(i.tone='neg') neg, SUM(i.tone='mention') mention, MAX(i.at) last_at FROM tgc_issues i JOIN users us ON us.id=i.doctor_id WHERE i.doctor_id IS NOT NULL AND i.at>?${inB} GROUP BY i.doctor_id ORDER BY neg DESC, pos DESC`, T - 90 * DAY);
  const cur = curModules(), batches = all(`SELECT b.id, b.code, b.batch_no FROM batches b WHERE b.active=1${sc ? ` AND b.id IN (${(sc.length ? sc : [0]).join(',')})` : ''} ORDER BY b.code`).map(b => {
    const gs = all('SELECT chat_id, title, type, members, days FROM tgc_groups WHERE batch_id=?', b.id).map(g => { const ds = J(g.days, []), d30 = ds.length || 1; return { chat_id: g.chat_id, title: g.title, type: g.type, members: g.members, msgs_day: Math.round(ds.reduce((a, x) => a + x.msgs, 0) / d30 * 10) / 10, senders_day: Math.round(ds.reduce((a, x) => a + x.senders, 0) / d30 * 10) / 10 }; });
    const p = cur.get(b.id), subs = p ? (() => { try { const r = one('SELECT subs FROM module_subs WHERE module_id=?', p.cur.id); return r ? r.subs : null; } catch { return null; } })() : null, members = gs.reduce((a, g) => Math.max(a, g.members || 0), 0) || null;
    return { ...b, students: one('SELECT COUNT(*) n FROM cust WHERE batch_id=? AND nerdio_id IS NOT NULL', b.id).n, module: p ? require('./clean').cleanTitle(p.cur.name) : null, subs, members, sub_pct: subs != null && members ? Math.round(subs / members * 100) : null, groups: gs,
      open: one("SELECT COUNT(*) n FROM tgc_issues WHERE batch_id=? AND status='open' AND cat IN ('problem','complaint')", b.id).n }; });
  return { repeated, topics, doctors, batches };
}
// how the Telegram account does: who talks to us, who subscribes, how fast we answer
function tgStats() {
  ensure(); const T = Date.now(), n = (q, ...a) => (one(q, ...a) || {}).n || 0;
  const students = n('SELECT COUNT(*) n FROM cust WHERE nerdio_id IS NOT NULL AND mods>0'), withChat = n('SELECT COUNT(*) n FROM cust WHERE nerdio_id IS NOT NULL AND mods>0 AND tg_user IN (SELECT user_id FROM tgc_chats)');
  const chats = n('SELECT COUNT(*) n FROM tgc_chats WHERE staff=0'), linked = n('SELECT COUNT(*) n FROM tgc_chats WHERE staff=0 AND cust_id IS NOT NULL'), converted = n('SELECT COUNT(*) n FROM tgc_chats t JOIN cust c ON c.id=t.cust_id WHERE c.mods>0');
  const asked = n('SELECT COUNT(*) n FROM tgc_chats WHERE staff=0 AND inquiry_at IS NOT NULL'), askedPaid = n('SELECT COUNT(*) n FROM tgc_chats t JOIN cust c ON c.id=t.cust_id WHERE t.inquiry_at IS NOT NULL AND c.mods>0');
  const rf = all('SELECT reply_first v FROM tgc_chats WHERE staff=0 AND reply_first IS NOT NULL ORDER BY reply_first').map(x => x.v), med = rf.length ? rf[Math.floor(rf.length / 2)] : null, u2 = rf.length ? Math.round(rf.filter(v => v <= 2 * H).length / rf.length * 100) : null;
  const months = all("SELECT strftime('%Y-%m', first_at/1000, 'unixepoch', '+3 hours') m, COUNT(*) n FROM tgc_chats WHERE staff=0 AND first_at>? GROUP BY m ORDER BY m", T - 200 * DAY);
  const recs = all("SELECT kind, COUNT(*) n, SUM(status='done') done, SUM(status='skip') skip, SUM(outcome='replied') replied, SUM(outcome='subscribed') subscribed FROM cust_recs WHERE day>=? GROUP BY kind", L.dayStr(T - 30 * DAY)).map(x => ({ ...x, label: REC_L[x.kind] || x.kind }));
  return { students, with_chat: withChat, contact_pct: students ? Math.round(withChat / students * 100) : null, self: students - withChat, chats, linked, converted, asked, asked_paid: askedPaid, asked_conv: asked ? Math.round(askedPaid / asked * 100) : null,
    reply_median_ms: med, reply_2h_pct: u2, waiting: n('SELECT COUNT(*) n FROM tgc_chats WHERE staff=0 AND waiting_since IS NOT NULL AND waiting_since<? AND waiting_since>?', T - 3 * H, T - 14 * DAY), months, recs };
}
function summary(u) {
  ensure(); const sc = scopeIds(u), inB = sc ? ` AND batch_id IN (${(sc.length ? sc : [0]).join(',')})` : '', n = (q, ...a) => (one(q, ...a) || {}).n || 0;
  const s = { students: n(`SELECT COUNT(*) n FROM cust WHERE nerdio_id IS NOT NULL${inB}`), coded: n(`SELECT COUNT(*) n FROM cust WHERE code IS NOT NULL AND (nerdio_id IS NOT NULL OR reg_at IS NOT NULL)${inB}`),
    linked: n(`SELECT COUNT(*) n FROM cust WHERE tg_user IN (SELECT user_id FROM tgc_chats) AND (nerdio_id IS NOT NULL OR reg_at IS NOT NULL)${inB}`), loyal: n(`SELECT COUNT(*) n FROM cust WHERE (COALESCE(mods,0)+COALESCE(ly_mods,0))>=2${inB}`),
    nocode: n(`SELECT COUNT(*) n FROM cust WHERE code IS NULL AND nerdio_id IS NOT NULL${inB}`), registered: n(`SELECT COUNT(*) n FROM cust WHERE reg_at IS NOT NULL${inB}`), open: n(`SELECT COUNT(*) n FROM tgc_issues WHERE status='open' AND cat IN ('problem','complaint')${inB}`),
    recs_today: n('SELECT COUNT(*) n FROM cust_recs WHERE day=?', L.dayStr()), recs_done: n("SELECT COUNT(*) n FROM cust_recs WHERE day=? AND status='done'", L.dayStr()), sync: state(),
    no_batch_no: all("SELECT id, code FROM batches WHERE active=1 AND (batch_no IS NULL OR batch_no='')").filter(b => !sc || sc.includes(b.id)) };
  s.notg = n(`SELECT COUNT(*) n FROM cust WHERE (nerdio_id IS NOT NULL OR reg_at IS NOT NULL) AND (tg_user IS NULL OR tg_user NOT IN (SELECT user_id FROM tgc_chats))${inB}`); return s;
}
function recs(u, f = {}) { ensure(); const w = ['r.day=?'], a = [f.day || L.dayStr()]; if (u.role === 'coordinator') { w.push('r.owner_id=?'); a.push(u.id); } else if (u.role === 'supervisor') { const sc = scopeIds(u); w.push(`(r.owner_id=? OR c.batch_id IN (${(sc.length ? sc : [0]).join(',')}))`); a.push(u.id); }
  return all(`SELECT r.*, c.code, c.name, ow.name owner_name, dn.name done_name, t.name chat_name, t.username FROM cust_recs r LEFT JOIN cust c ON c.id=r.cust_id LEFT JOIN users ow ON ow.id=r.owner_id LEFT JOIN users dn ON dn.id=r.done_by LEFT JOIN tgc_chats t ON t.user_id=r.user_id WHERE ${w.join(' AND ')} ORDER BY r.id`, ...a)
    .map(r => ({ ...r, label: REC_L[r.kind] || r.kind, url: chatUrl(r.user_id, r.username) })); }
function chatsUnlinked(q) { ensure(); const s = String(q || '').trim(); return all(`SELECT user_id, name, username, last_at FROM tgc_chats WHERE cust_id IS NULL AND staff=0${s ? ' AND (name LIKE ? OR username LIKE ?)' : ''} ORDER BY last_at DESC LIMIT 50`, ...(s ? [`%${s}%`, `%${s}%`] : [])); }
function reportText(r0, r1) {
  try { ensure(); const s = summary({ role: 'admin' }); if (!s.students && !s.registered) return '';
    const iss = all("SELECT cat, COUNT(*) n FROM tgc_issues WHERE at>=? AND at<? AND cat IN ('complaint','problem','inquiry') GROUP BY cat", r0, r1), rr = one("SELECT COUNT(*) n, SUM(status='done') d FROM cust_recs WHERE day=?", L.dayStr(r0)) || {};
    return `[العملاء] ${s.students} طالب · ${s.coded} بكود · ${s.linked} مربوطين بتليجرام · ${s.loyal} عميل دائم · مشاكل الطلبة اللي لسه ماتحلتش ${s.open}${iss.length ? ' · رسايل اليوم: ' + iss.map(x => `${CAT_L[x.cat]} ${x.n}`).join('، ') : ''}${rr.n ? ` · ترشيحات ${rr.n} (اتعمل ${rr.d || 0})` : ''}`;
  } catch { return ''; } }

/* ================= settings ================= */
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
function settings() { ensure(); return { on: setting('cust_on') !== '0', tg_name: setting('cust_tg_name') !== '0', ai: setting('cust_ai') === '1', ai_cap: Number(setting('cust_ai_cap') || 3), rec_on: setting('cust_rec_on') !== '0', rec_time: setting('cust_rec_time') || '09:30', rec_max: Number(setting('cust_rec_max') || 40), rec_per: Number(setting('cust_rec_per') || 12),
  sync_from: setting('cust_sync_from') || '02:00', sync_to: setting('cust_sync_to') || '06:00', final: setting('cust_final') || FINAL_DEF, reg_bot: regBotOf(D.aid()).username || null,
  batches: all('SELECT b.id, b.code, b.batch_no, un.name uni FROM batches b JOIN universities un ON un.id=b.university_id WHERE b.active=1 ORDER BY un.name, b.code'), groups: all('SELECT chat_id, title, type, members, batch_id, m_batch FROM tgc_groups ORDER BY title') }; }
function saveSettings(u, b = {}) {
  ensure(); const flag = (k, v) => { if (v !== undefined) set(k, v ? '1' : '0'); };
  flag('cust_on', b.on); flag('cust_tg_name', b.tg_name); flag('cust_rec_on', b.rec_on); if (b.ai !== undefined) { if (!u.owner_id) throw err('لمالك المنصة بس', 403); flag('cust_ai', b.ai); }
  if (b.ai_cap !== undefined) { if (!u.owner_id) throw err('لمالك المنصة بس', 403); set('cust_ai_cap', Math.max(0, Math.min(20, Number(b.ai_cap) || 0))); }
  for (const [k, key] of [['rec_time', 'cust_rec_time'], ['sync_from', 'cust_sync_from'], ['sync_to', 'cust_sync_to']]) if (b[k] !== undefined) { if (!HM.test(String(b[k]))) throw err('الوقت لازم يبقى كده 09:30'); set(key, b[k]); }
  if (b.rec_max !== undefined) set('cust_rec_max', Math.max(5, Math.min(200, Number(b.rec_max) || 40))); if (b.rec_per !== undefined) set('cust_rec_per', Math.max(1, Math.min(40, Number(b.rec_per) || 12)));
  if (b.final !== undefined) { const t = String(b.final || '').trim().slice(0, 1500); set('cust_final', t || FINAL_DEF); }
  if (Array.isArray(b.batch_nos)) for (const x of b.batch_nos) setBatchNo(Number(x.id), x.batch_no);
  if (Array.isArray(b.groups)) for (const g of b.groups) run('UPDATE tgc_groups SET batch_id=?, m_batch=1 WHERE chat_id=?', Number(g.batch_id) || null, Number(g.chat_id));
  D.audit && D.audit(u.id, 'customers_settings', Object.keys(b)); return settings();
}
// last year's history of linked students (imported once by the owner): modules / paid / old code
function importHistory(u, rows) {
  ensure(); if (!Array.isArray(rows)) throw err('ابعت قايمة'); let n = 0, miss = 0;
  for (const r of rows.slice(0, 5000)) { const c = (r.nerdio_id && one('SELECT * FROM cust WHERE nerdio_id=?', String(r.nerdio_id))) || (r.code && one('SELECT * FROM cust WHERE code=?', normCode(r.code))) || (tail(r.phone) && one('SELECT * FROM cust WHERE phone_t=? ORDER BY mods DESC', tail(r.phone)));
    if (!c) { miss++; continue; } run('UPDATE cust SET ly_mods=?, ly_paid=?, ly_code=COALESCE(?,ly_code) WHERE id=?', Math.max(0, Number(r.ly_mods) || 0), Math.max(0, Math.round(Number(r.ly_paid) || 0)), r.ly_code ? String(r.ly_code).slice(0, 40) : null, c.id); n++; }
  D.audit && D.audit(u.id, 'customers_history', { n, miss }); return { updated: n, not_found: miss };
}

/* ================= the registration bot (students): name → his own phone → batch → code ================= */
D.core.exec('CREATE TABLE IF NOT EXISTS reg_bots(aid INTEGER PRIMARY KEY, token TEXT, username TEXT, secret TEXT)');
const regBotOf = aid => D.core.prepare('SELECT * FROM reg_bots WHERE aid=?').get(aid) || {};
const TGAPI = () => process.env.TG_API || 'https://api.telegram.org';
const FINAL_DEF = 'تم تسجيلك بنجاح ✅\n🆔 كودك: {code}\nاحتفظ بيه، ولما تكلمنا ابعته علشان نخدمك أسرع.';
async function rtg(method, body) { const b = regBotOf(D.aid()); if (!b.token) return null;
  try { const r = await fetch(`${TGAPI()}/bot${b.token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(30e3) }); const j = await r.json(); if (!j.ok) console.error('reg tg', method, j.description); return j.ok ? j.result : null; } catch (e) { console.error('reg tg', e.message); return null; } }
const rsay = (chat, text, extra = {}) => rtg('sendMessage', { chat_id: chat, text: String(text).slice(0, 4000), ...extra });
const rstep = chat => { const r = one('SELECT * FROM reg_steps WHERE tg_id=?', String(chat)); return r ? { step: r.step, d: J(r.data, {}) } : { step: null, d: {} }; };
const rset = (chat, step, d = {}) => run('INSERT INTO reg_steps(tg_id,step,data,at) VALUES(?,?,?,?) ON CONFLICT(tg_id) DO UPDATE SET step=excluded.step, data=excluded.data, at=excluded.at', String(chat), step, JSON.stringify(d), Date.now());
const shareKb = { reply_markup: { keyboard: [[{ text: '📱 شارك رقمي', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true } };
async function regUpdate(aid, upd) {
  return D.withAcademy(aid, async () => {
    ensure(); if (upd.callback_query) return regCb(upd.callback_query);
    const m = upd.message; if (!m || !m.chat || m.chat.type !== 'private' || !m.from || m.from.is_bot) return null;
    const chat = String(m.chat.id), uid = Number(m.from.id), text = L.toEn(String(m.text || '').trim()), st = rstep(chat);
    const mine = one('SELECT * FROM cust WHERE tg_user=? AND reg_at IS NOT NULL', uid);
    if (/^\/start/.test(text)) { if (mine && mine.code) { rset(chat, null); return rsay(chat, `إنت متسجل بالفعل ✅\n🆔 كودك: ${mine.code}`, { reply_markup: { remove_keyboard: true } }); }
      rset(chat, 'name'); return rsay(chat, `أهلًا بيك في ${brand()} 👋\nعلشان نسجلك ونخدمك أسرع، اكتب اسمك الكامل:`, { reply_markup: { remove_keyboard: true } }); }
    if (st.step === 'name' && text) { const name = text.replace(/\s+/g, ' ').slice(0, 60); if (name.length < 3 || /\d/.test(name)) return rsay(chat, 'اكتب اسمك الكامل بالحروف (من غير أرقام):');
      rset(chat, 'phone', { name }); return rsay(chat, `تمام يا ${first(name) || name} ✅\nدوس الزرار اللي تحت علشان تشارك رقمك (نفس الرقم اللي مسجل بيه على المنصة):`, shareKb); }
    if (st.step === 'phone' && m.contact) { if (Number(m.contact.user_id) !== uid) return rsay(chat, 'لازم تشارك رقمك إنت، من الزرار اللي تحت 👇', shareKb); return regPhone(chat, uid, st.d, m.contact.phone_number); }
    if (st.step === 'phone') return rsay(chat, 'دوس زرار «📱 شارك رقمي» اللي تحت 👇', shareKb);
    if (st.step === 'batch') return rsay(chat, 'اختار دفعتك من الزراير اللي فوق 👆');
    return rsay(chat, mine && mine.code ? `🆔 كودك: ${mine.code}` : 'دوس /start علشان تتسجل.');
  });
}
async function regPhone(chat, uid, d, phone) {
  const t9 = tail(phone); if (!t9) return rsay(chat, 'الرقم ده مش واضح. جرّب تاني من الزرار 👇', shareKb);
  let c = null; const NX = require('./nerdiomcp');
  if (NX.connected()) { try { const us = await require('./csbot').findAll(phone); if (us.length) { const best = us.slice().sort((a, b) => (b.enrollments || []).length - (a.enrollments || []).length)[0]; c = await fromNerdio(best.id); } } catch (e) { console.error('reg nerdio', e.message); } }
  if (!c) c = one('SELECT * FROM cust WHERE phone_t=? ORDER BY nerdio_id IS NULL, mods DESC LIMIT 1', t9);
  const T = Date.now();
  if (!c) c = get(Number(run('INSERT INTO cust(name,phone,phone_t,reg_name,reg_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?)', d.name, '+' + digits(phone), t9, d.name, T, T, T).lastInsertRowid));
  else run('UPDATE cust SET reg_name=?, reg_at=?, name=CASE WHEN name IS NULL OR name=\'\' THEN ? ELSE name END, phone=COALESCE(phone,?), phone_t=COALESCE(phone_t,?) WHERE id=?', d.name, T, d.name, '+' + digits(phone), t9, c.id);
  // the student himself on his own account: stronger than anything found by itself (a link set by hand stays)
  if (!c.m_link && c.tg_user !== uid && !one('SELECT 1 x FROM cust WHERE tg_user=? AND id<>?', uid, c.id)) { run('UPDATE cust SET tg_user=?, tg_by=?, tg_at=?, tg_named=NULL WHERE id=?', uid, 'bot', T, c.id); log(c.id, 'link', c.tg_user, uid, null, 'bot'); }
  c = get(c.id); log(c.id, 'register', null, d.name, null, 'bot');
  if (!c.batch_id) { const bs = all("SELECT b.id, b.year, un.name uni FROM batches b JOIN universities un ON un.id=b.university_id WHERE b.active=1 AND COALESCE(un.test,0)=0 AND b.batch_no IS NOT NULL AND b.batch_no<>'' ORDER BY un.name, b.code");
    if (bs.length) { rset(chat, 'batch', { cid: c.id }); return rsay(chat, '🎓 إنت في أنهي جامعة وسنة؟', { reply_markup: { inline_keyboard: bs.slice(0, 40).map(b => [{ text: `${b.uni} · ${b.year}`.slice(0, 60), callback_data: `rg:b:${b.id}` }]) } }); } }
  return regDone(chat, c.id);
}
async function regCb(q) {
  const chat = String(q.message ? q.message.chat.id : q.from.id), [, k, v] = String(q.data || '').split(':'); await rtg('answerCallbackQuery', { callback_query_id: q.id });
  const st = rstep(chat); if (k !== 'b' || st.step !== 'batch' || !st.d.cid) return null;
  const c = get(st.d.cid), b = one("SELECT id FROM batches WHERE id=? AND active=1 AND batch_no IS NOT NULL AND batch_no<>''", Number(v)); if (!c || !b || Number(c.tg_user) !== Number(q.from.id)) return null;
  if (!c.batch_id) { run('UPDATE cust SET batch_id=? WHERE id=?', b.id, c.id); log(c.id, 'batch', null, b.id, null, 'bot'); }
  if (q.message) await rtg('editMessageReplyMarkup', { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } });
  return regDone(chat, c.id);
}
async function regDone(chat, cid) {
  rset(chat, null); let c = get(cid); if (!c.code) { assignCode(c, null, 'bot'); c = get(cid); }
  if (c.code) { const aid = D.aid(); setImmediate(() => D.withAcademy(aid, async () => { if (await TU().ready()) await rename(get(cid)); }).catch(e => console.error('reg rename', e.message))); }
  const t = c.code ? (setting('cust_final') || FINAL_DEF).replace(/\{code\}/g, c.code).replace(/\{name\}/g, first(c.reg_name || c.name) || '').replace(/\{brand\}/g, brand()) : 'تم تسجيلك ✅ وكودك هيوصلك قريب.';
  return rsay(chat, t, { reply_markup: { remove_keyboard: true } });
}
async function setRegBot(aid, token) {
  const call = (tok, m, b) => fetch(`${TGAPI()}/bot${tok}/${m}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json()).catch(() => ({ ok: false }));
  const cur = regBotOf(aid);
  if (!token) { if (cur.token) await call(cur.token, 'deleteWebhook'); D.core.prepare('DELETE FROM reg_bots WHERE aid=?').run(aid); return { ok: true }; }
  if (!/^\d+:[A-Za-z0-9_-]{30,}$/.test(token)) throw err('التوكن شكله غلط. انسخه زي ما هو من @BotFather');
  const used = D.academies(true).some(a => a.bot_token === token) || ['ld_bots', 'fb_bots', 'cs_bots'].some(t => { try { return D.core.prepare(`SELECT 1 FROM ${t} WHERE token=?`).get(token); } catch { return false; } }) || D.core.prepare('SELECT 1 FROM reg_bots WHERE token=? AND aid<>?').get(token, aid);
  if (used) throw err('البوت ده مستخدم في حاجة تانية. اعمل بوت جديد للتسجيل');
  const me = await call(token, 'getMe'); if (!me.ok) throw err('التوكن مش شغال');
  const b0 = (process.env.PUBLIC_URL || '').replace(/\/$/, ''); if (!b0) throw err('PUBLIC_URL مش متظبط في .env على السيرفر');
  const secret = crypto.randomBytes(24).toString('hex');
  const wh = await call(token, 'setWebhook', { url: `${b0}/tg/rg/${aid}/${secret}`, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true }); if (!wh.ok) throw err('تليجرام رفض ربط البوت');
  D.core.prepare('INSERT INTO reg_bots(aid,token,username,secret) VALUES(?,?,?,?) ON CONFLICT(aid) DO UPDATE SET token=excluded.token, username=excluded.username, secret=excluded.secret').run(aid, token, me.result.username, secret);
  return { ok: true, username: me.result.username };
}

module.exports = { ofNerdioUser, ensure, prefill, setBatchNo, nextCode, assignCode, setCode, setName, setBatch, makeCode, setLink, upsertStudent, syncStudents, fromNerdio, syncChats, linkAll, classify, processChat, settle, readChats, rename, renameAll, aiPass, kick, syncAll, tick, state,
  buildRecs, recsMorning, sendRec, recDecide, outcomes, card, search, list, file, issues, setIssue, insights, tgStats, summary, recs, chatsUnlinked, reportText, settings, saveSettings, importHistory, regBotOf, regUpdate, setRegBot, label, loyal, REC_L, CAT_L, TOPIC_L, running };
