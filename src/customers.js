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
  // v2.47.1 when his number was last tried on Telegram (the academy account adds it as a contact: «KF226-014 محمد»)
  if (!one("SELECT 1 x FROM pragma_table_info('cust') WHERE name='ph_try'")) D.cur().exec('ALTER TABLE cust ADD COLUMN ph_try INTEGER');
  if (!one("SELECT 1 x FROM pragma_table_info('cust') WHERE name='reg_batch'")) D.cur().exec('ALTER TABLE cust ADD COLUMN reg_batch TEXT'); // v2.47.1 his batch number as he wrote it on the bot
  // v2.47.1 how many installments are late (not just how many courses), and installments blocked for him on Nerdio
  // ⛔ «ممنوع التعامل» (set by a person only, with the reason) · a student's other Telegram accounts (same code, same state)
  D.cur().exec('CREATE TABLE IF NOT EXISTS cust_tg2(user_id INTEGER PRIMARY KEY, cust_id INTEGER NOT NULL, by TEXT, at INTEGER, named TEXT); CREATE INDEX IF NOT EXISTS cust_tg2_c ON cust_tg2(cust_id);');
  // v2.47.2 the recommendations come twice a day (1 the morning, 2 the night), all of one person's in one message (its chat / message id)
  // «❌ ترشيح غلط»: why (the team's words) and what the platform learned from it
  D.cur().exec('CREATE TABLE IF NOT EXISTS cust_rec_fb(id INTEGER PRIMARY KEY, rec_id INTEGER, kind TEXT, cust_id INTEGER, user_id INTEGER, sample TEXT, learned TEXT, reason TEXT, by INTEGER, at INTEGER)');
  for (const [k, t] of [['round', 'INTEGER NOT NULL DEFAULT 1'], ['dg_chat', 'TEXT'], ['dg_mid', 'INTEGER'], ['dg_bot', 'TEXT'], ['wrong_reason', 'TEXT']]) if (!one("SELECT 1 x FROM pragma_table_info('cust_recs') WHERE name=?", k)) D.cur().exec(`ALTER TABLE cust_recs ADD COLUMN ${k} ${t}`);
  for (const [k, t] of [['odn', 'INTEGER NOT NULL DEFAULT 0'], ['inst_off', 'INTEGER NOT NULL DEFAULT 0'], ['ban', 'INTEGER NOT NULL DEFAULT 0'], ['test', 'INTEGER NOT NULL DEFAULT 0'], ['ban_reason', 'TEXT'], ['ban_at', 'INTEGER'], ['ban_by', 'INTEGER'], ['test_m', 'INTEGER']]) if (!one("SELECT 1 x FROM pragma_table_info('cust') WHERE name=?", k)) D.cur().exec(`ALTER TABLE cust ADD COLUMN ${k} ${t}`);
  try { require('./modules').ensure(); require('./nerdio').ensure(); OR().ensure(); } catch { /* */ }
  // v2.47.3 🤔 who asked about the price (💰) / got a module's subscription link (🔗, which module) and didn't subscribe · a chat's old
  // messages looked at once for links · a chat matched to a student by its name (🔗 الربط بالاسم): the suggestion and what was decided
  for (const [k, t] of [['price_at', 'INTEGER'], ['link_at', 'INTEGER'], ['link_mod', 'INTEGER'], ['link_url', 'TEXT'], ['lk_scan', 'INTEGER'], ['nm_at', 'INTEGER'], ['rs_scan', 'INTEGER']]) if (!one("SELECT 1 x FROM pragma_table_info('tgc_chats') WHERE name=?", k)) D.cur().exec(`ALTER TABLE tgc_chats ADD COLUMN ${k} ${t}`);
  // v2.51 the «got the link» marks that came from our own campaigns' payment link (nerdio.app/enrollments) wiped, and those chats read
  //  again for a real subscription link sent before it (once)
  linkFix();
  D.cur().exec(`CREATE TABLE IF NOT EXISTS cust_nm(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, cust_id INTEGER NOT NULL, sure INTEGER NOT NULL DEFAULT 0, why TEXT, status TEXT NOT NULL DEFAULT 'sug', at INTEGER, by INTEGER, done_at INTEGER, sent_at INTEGER, UNIQUE(user_id, cust_id));
    CREATE INDEX IF NOT EXISTS cust_nm_s ON cust_nm(status);`);
  // v2.47.3 🇪🇬 the Egyptian numbers taken out of the account's contacts (and kept from its stories): never added back
  D.cur().exec('CREATE TABLE IF NOT EXISTS tgc_drop(user_id INTEGER PRIMARY KEY, phone TEXT, name TEXT, at INTEGER)');
  try { require('./leaders').ensure(); if (!one("SELECT 1 x FROM pragma_table_info('leaders') WHERE name='tg_named'")) D.cur().exec('ALTER TABLE leaders ADD COLUMN tg_named TEXT'); } catch { /* */ }
  if (!setting('v2473_price')) { set('v2473_price', '1'); try { run("UPDATE tgc_chats SET price_at=(SELECT MAX(i.at) FROM tgc_issues i WHERE i.user_id=tgc_chats.user_id AND i.cat='inquiry' AND i.topic='payment') WHERE price_at IS NULL"); } catch (e) { console.error('v2473 price', e.message); } }
  if (!setting('v247_batchno')) { set('v247_batchno', '1'); try { prefill(); } catch (e) { console.error('batch numbers', e.message); } }
  if (!setting('v2472_own')) { set('v2472_own', '1'); try { ownMark(); } catch (e) { console.error('own account', e.message); } }
  if (!setting('v2471_reclass')) { set('v2471_reclass', '1'); try { reclass(); } catch (e) { console.error('reclass', e.message); }
    // a night run already done before this version counts as the first full night
    try { const st = J(setting('cust_sync'), {}); if (st.at && !st.running && !st.tg_error && inWindow(L.localHM(st.at))) set('cust_full_at', st.at); } catch { /* */ } }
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
  if (!c || c.code || !c.batch_id || c.test) return null; const no = batchNo(c.batch_id); if (!no) return null;
  const code = nextCode(no); run('UPDATE cust SET code=?, code_at=?, updated_at=? WHERE id=?', code, Date.now(), Date.now(), c.id); log(c.id, 'code', null, code, by, via || 'auto'); return code;
}
// v2.47.1 a student's state at a glance, in the chat's name on the academy account and in every search («🚀⚠️ عبد الرحمن KF226-014»):
//   ⭐ a lasting customer (2+ modules, this year or last) + subscription (below, stateOf) + money: ⚠️ one late installment · 🚩 more than one late (v2.47.2 installments blocked is 🔒 on its own), doesn't answer our
//   installment messages, or a subscription that ended unpaid after a while.
let curC = { at: 0, aid: 0, m: null }, nrC = { at: 0, aid: 0, s: null };
// v2.47.3 when the last complete reading of Nerdio's students started: an account it didn't return any more (deleted on Nerdio / not a
// student any more) is gone — out of every count and list, and nothing is done to it on Nerdio
const seenFull = () => Number(setting('cust_seen_full') || 0);
const goneC = c => !!(c && c.nerdio_id && ((c.seen_at && seenFull() && c.seen_at < seenFull() - 60e3) || /^deleted user$/i.test(String(c.name || '').trim())));
// v2.47.3 👮 our leaders (the ones on «الليدرز», registered with us or not): by their Telegram (the leaders bot) or their number
// v2.47.3 a check asked many times in one go (a page of a thousand students): once per turn of the event loop, per academy
const perTurn = new Map(); let ptSched = false;
const turnOnce = (k, f) => { const kk = `${D.aid()}|${k}`; if (perTurn.has(kk)) return perTurn.get(kk); const v = f(); perTurn.set(kk, v);
  if (!ptSched) { ptSched = true; setImmediate(() => { perTurn.clear(); ptSched = false; }); } return v; };
let ldC = { sig: null, aid: 0, tg: new Set(), ph: new Set() };
function leaderSets() { let sig = ''; try { const x = turnOnce('ld', () => { const r = one("SELECT COUNT(*) n, COALESCE(MAX(id),0) m, COALESCE(SUM(active),0) a, COALESCE(SUM(LENGTH(COALESCE(tg_id,''))+LENGTH(COALESCE(phone,''))),0) t FROM leaders"); let s = 0; try { s = one("SELECT COALESCE(SUM(cust_id*(1+active)),0) s FROM leaders WHERE COALESCE(kind,'leader')='leader'").s; } catch { /* older table */ } return { ...r, s }; }); sig = `${x.n}|${x.m}|${x.a}|${x.t}|${x.s}`; } catch { return ldC.aid === D.aid() ? ldC : { tg: new Set(), ph: new Set(), cu: new Set() }; }
  if (ldC.aid === D.aid() && ldC.sig === sig) return ldC; const tg = new Set(), ph = new Set(), cu = new Set();
  try { for (const l of all("SELECT * FROM leaders WHERE active=1 AND COALESCE(kind,'leader')='leader'")) { if (l.tg_id) tg.add(String(l.tg_id)); const t = tail(l.phone); if (t) ph.add(t); if (l.cust_id) cu.add(Number(l.cust_id)); } } catch { /* no leaders here */ }
  ldC = { sig, aid: D.aid(), tg, ph, cu }; return ldC; }
const leadersReset = () => { ldC = { sig: null, aid: 0, tg: new Set(), ph: new Set(), cu: new Set() }; perTurn.clear(); };
// v2.48.0 + the student chosen on «👮 إضافة ليدر» (his code), even with no Telegram / number in common
const isLeader = c => { if (!c) return false; const s = leaderSets(); if (!s.tg.size && !s.ph.size && !(s.cu && s.cu.size)) return false;
  if (c.id && s.cu && s.cu.has(Number(c.id))) return true;
  if (c.tg_user && s.tg.has(String(c.tg_user))) return true; if (c.phone_t && s.ph.has(String(c.phone_t))) return true;
  return !!(c.id && s.tg.size && all('SELECT user_id FROM cust_tg2 WHERE cust_id=?', c.id).some(x => s.tg.has(String(x.user_id)))); };
// each batch's modules (with a Nerdio course) in order, and where today falls: the module(s) running now, or the gap after one ended.
// A module whose end date passed is over, even if it was left open.
function batchMods() {
  if (curC.aid === D.aid() && Date.now() - curC.at < 10 * 60e3) return curC.m; const T = L.dayStr(), m = new Map();
  try { require('./modules').ensure(); for (const b of all('SELECT id FROM batches WHERE active=1')) {
    const seq = all("SELECT id, name, nerdio_course_id c, status, start_date s, end_date e FROM modules WHERE batch_id=? AND nerdio_course_id IS NOT NULL AND COALESCE(nerdio_ok,1)=1 ORDER BY term, ord, id", b.id); if (!seq.length) continue;
    const over = x => over0(x, T), started = x => (x.s ? x.s <= T : x.status !== 'open' || !seq.some(y => y.s));
    const now = seq.map((x, i) => i).filter(i => started(seq[i]) && !over(seq[i])), done = seq.map((x, i) => i).filter(i => over(seq[i]));
    m.set(b.id, { seq, now, last: done.length ? done[done.length - 1] : -1 }); } } catch { /* */ }
  curC = { at: Date.now(), aid: D.aid(), m }; return m;
}
function noReplyIds() { if (nrC.aid === D.aid() && Date.now() - nrC.at < 10 * 60e3) return nrC.s; let s = new Set(); try { s = new Set(OR().noReply().rows.map(r => String(r.id))); } catch { /* */ } nrC = { at: Date.now(), aid: D.aid(), s }; return s; }
//   🚀 in the module now and the one before it · 🩵 in the module now · 🙈 not in the module now, but no module has ended since his last
//   one (waiting for him to renew) · 😔 a whole module ended since his last one without him · nothing: never subscribed
//   v2.47.2 🎁 in the module now for free (every subscription of his in it is free)
function stateOf(c, T = Date.now()) {
  if (!c) return null; const cs = J(c.courses, []), clean = t => require('./clean').cleanTitle(t || ''), live = cs.filter(e => !e.x || e.p > 0);
  // v2.47.2 a subscription that ended without a riyal paid (not free) was never his: it doesn't count for a module that's over either
  const kept = cs.filter(e => !unpaidX(e)), bm = c.batch_id ? batchMods().get(c.batch_id) : null, today = L.dayStr(T), inM = x => !!x && (over0(x, today) ? kept : live).some(e => e.c === x.c);
  let sub = '', cur = null, why = '';
  if (!cs.length && (c.reg_at || (c.id && one('SELECT 1 x FROM tgc_chats WHERE n_in>0 AND (user_id=? OR user_id IN (SELECT user_id FROM cust_tg2 WHERE cust_id=?))', c.tg_user || 0, c.id)))) { sub = '🆕'; why = '🆕 عميل محتمل: كلّمنا ولسه عمره ما اشترك'; }
  if (bm && cs.length) {
    const { seq, now } = bm, subI = seq.map((x, i) => i).filter(i => inM(seq[i])), lastI = subI.length ? subI[subI.length - 1] : -1;
    cur = now.length ? now.map(i => clean(seq[i].name)).join(' / ') : null;
    if (now.some(i => inM(seq[i]))) { const prev = seq[now[0] - 1]; sub = prev && inM(prev) ? '🚀' : '🩵'; why = sub === '🚀' ? `🚀 مكمّل معانا: مشترك في المديول الحالي (${cur}) واللي قبله` : `🩵 مشترك في المديول الحالي (${cur})`;
      // v2.47.2 🎁 every subscription of his in the module now is free (a gift / a pardon): subscribed, for free
      const mine = live.filter(e => now.some(i => seq[i].c === e.c)); if (mine.length && mine.every(e => e.f && !(e.p > 0))) { sub = '🎁'; why = `🎁 مشترك مجانًا في المديول الحالي (${cur})`; } }
    else { const missed = seq.find((x, i) => i > lastI && over0(x, today));
      if (missed) { sub = '😔'; why = `😔 فوّت مديول (${clean(missed.name)}) من غير ما يشترك${lastI >= 0 ? `، آخر مديول ليه ${clean(seq[lastI].name)}` : ''}`; }
      else { sub = '🙈'; why = `🙈 مستنيينه يجدد${cur ? ` في المديول الحالي (${cur})` : ''}${lastI >= 0 ? `، كان مشترك في ${clean(seq[lastI].name)}` : ''}`; } }
  } else if (cs.length) { const rs = live.filter(e => (e.a || 0) > T - 60 * DAY), r = rs.length > 0, g = r && rs.every(e => e.f && !(e.p > 0)); sub = g ? '🎁' : r ? '🩵' : '😔'; why = g ? '🎁 مشترك مجانًا دلوقتي' : r ? '🩵 مشترك دلوقتي' : '😔 مش مشترك دلوقتي'; }
  // his last subscription: never one that ended unpaid; a free one only when it's one of his batch's modules (not a free sample)
  const modC = new Set(bm ? bm.seq.map(x => x.c) : []), last = kept.filter(e => !e.f || e.p > 0 || modC.has(e.c)).sort((a, b) => (b.a || 0) - (a.a || 0))[0] || null;
  const cut = cs.filter(e => e.x && e.r > 0 && !e.f && e.a && T - e.a > 14 * DAY), odn = Math.max(c.odn || 0, c.overdue || 0), nr = !!(c.nerdio_id && noReplyIds().has(String(c.nerdio_id)));
  // v2.47.2 🚩 is for the late only; installments blocked on Nerdio is its own mark (🔒 cash only): many of them pay on time
  const bad = []; if (odn > 1) bad.push(`${odn} أقساط متأخرة`); if (nr) bad.push('مش بيرد على رسايل الأقساط'); if (cut.length) bad.push(`اشتراك اتقفل من غير ما يكمّل الدفع (${clean(cut[0].t)})`);
  const pay = bad.length ? '🚩' : odn === 1 ? '⚠️' : '';
  const lines = [why || 'لسه ما اشتركش في حاجة'];
  if (last) lines.push(`آخر اشتراك: ${clean(last.t)}${last.a ? ` (${L.dayStr(last.a)})` : ''}`);
  if (pay === '🚩') lines.push(`🚩 مش ملتزم: ${bad.join('، ')}`); else if (pay === '⚠️') lines.push('⚠️ عليه قسط متأخر'); else if (cs.length) lines.push('✅ ملتزم في الدفع');
  if (c.inst_off) lines.push('🔒 ممنوع من التقسيط على نيرديو (كاش بس)');
  // v2.47.1 what he paid: all of it, last year's, his last payment, what's left
  const curN = c.currency === 'SAR' ? 'ريال' : c.currency === 'EGP' ? 'جنيه' : c.currency || '', star = loyal(c);
  if (star) lines.unshift(`⭐ عميل مستدام: اشترك في ${(c.mods || 0) + (c.ly_mods || 0)} مديولات${c.ly_mods ? ` (منهم ${c.ly_mods} السنة اللي فاتت)` : ''}`);
  if (c.paid || c.ly_paid) lines.push(`💰 دفع لحد دلوقتي ${money(c.paid, c.currency)}${c.ly_paid ? ` · والسنة اللي فاتت ${c.ly_paid} ${curN}` : ''}`);
  if (c.last_paid_at) lines.push(`🗓 آخر دفعة: ${L.dayStr(c.last_paid_at)}`);
  if (c.debt > 0) lines.push(`💳 لسه عليه ${money(c.debt, c.currency)}${odn ? ` (${odn} قسط متأخر)` : ''}`);
  if (c.ban) lines.unshift(`⛔ ممنوع التعامل${c.ban_reason ? `: ${c.ban_reason}` : ''}`);
  if (goneC(c)) return { emo: '🗑', gone: true, sub: '', pay: '', subscribed: false, cur: null, last_title: null, last_at: null, odn: 0, blocked: false, noreply: false, cut: 0, text: '🗑 حسابه مش موجود على نيرديو (اتمسح أو مش حساب طالب): مش بيتحسب في أي حاجة' };
  if (c.test) return { emo: '🧪', test: true, sub: '', pay: '', subscribed: false, cur: null, last_title: null, last_at: null, odn: 0, blocked: false, noreply: false, cut: 0, text: '🧪 حساب تجربة (مش طالب): كل اشتراكاته مجانية' };
  const lead = isLeader(c); if (lead) lines.unshift(sub === '🎁' ? '👮 ليدر عندنا (اشتراكه مجاني)' : '👮 ليدر عندنا');
  const subE = lead ? (sub === '🎁' ? '👮' : sub + '👮') : sub;
  return { emo: c.ban ? '⛔' : (star ? '⭐' : '') + subE + pay + (c.inst_off ? '🔒' : ''), lead, star, ban: !!c.ban, ban_reason: c.ban_reason || null, sub, pay, subscribed: sub === '🩵' || sub === '🚀' || sub === '🎁', cur, last_title: last ? clean(last.t) : null, last_at: last ? last.a || null : null, odn, blocked: !!c.inst_off, noreply: nr, cut: cut.length, text: lines.join('\n') };
}
const over0 = (x, T) => (x.e && x.e < T) || x.status === 'done' || x.status === 'closed';
// v2.47.2 a subscription that ended (expired) without anything paid, and not free: he never really had it
const unpaidX = e => !!e.x && !e.f && !(e.p > 0) && e.r > 0;
// v2.47.1 «📊 حالة العملاء»: each mark on its own — how many, who, and a group message to just them
// v2.47.2 ✅ everyone subscribed now (🩵 + 🚀 + 🎁) first; 🎁 subscribed for free
const ST = { now: ['✅', 'مشتركين دلوقتي (الكل)'], sub: ['🩵', 'مشتركين (مش في اللي قبله)'], rocket: ['🚀', 'مكمّلين (الحالي واللي قبله)'], gift: ['🎁', 'مشتركين مجانًا'], lead: ['👮', 'الليدرز'], wait: ['🙈', 'محتاجين يجددوا'], gone: ['😔', 'فوّتوا مديول'], new: ['🆕', 'عملاء محتملين'], star: ['⭐', 'عملاء مستدامين'], warn: ['⚠️', 'قسط متأخر'], red: ['🚩', 'مش ملتزمين (متأخرين)'], lock: ['🔒', 'ممنوع من التقسيط (كاش بس)'], ban: ['⛔', 'ممنوع التعامل'] };
const stIs = (s, k) => !!s && (k === 'ban' ? s.ban : s.ban || s.test || s.gone ? false : k === 'now' ? s.subscribed : k === 'star' ? s.star : k === 'warn' ? s.pay === '⚠️' : k === 'red' ? s.pay === '🚩' : k === 'lock' ? !!s.blocked : k === 'lead' ? !!s.lead : k === 'gift' ? s.sub === '🎁' && !s.lead : s.sub === ST[k][0]);
function stateRows(u, key, batch) { ensure(); const sc = scopeIds(u), w = ['c.test=0', '(c.nerdio_id IS NOT NULL OR c.reg_at IS NOT NULL)'], a = [];
  const bs = Array.isArray(batch) ? batch.map(Number).filter(Boolean) : batch ? [Number(batch)] : []; // v2.47.3 one batch or several
  if (sc) w.push(`c.batch_id IN (${(sc.length ? sc : [0]).join(',')})`); if (bs.length) { w.push(`c.batch_id IN (${bs.map(() => '?').join(',')})`); a.push(...bs); }
  return all(`SELECT c.*, b.code bcode, b.batch_no FROM cust c LEFT JOIN batches b ON b.id=c.batch_id WHERE ${w.join(' AND ')} ORDER BY b.code, c.code`, ...a).filter(c => !key || stIs(stateOf(c), key)); }
function stateCounts(u) { const out = Object.fromEntries(Object.keys(ST).map(k => [k, 0])); for (const c of stateRows(u)) { const s = stateOf(c); for (const k of Object.keys(ST)) if (stIs(s, k)) out[k]++; } return out; }
// his first name only; a compound one stays whole (عبد الرحمن، أبو بكر، نور الدين، Abdul Rahman)
const fname = n => { const w = String(n || '').replace(/[^\p{L}\s'-]/gu, ' ').trim().split(/\s+/).filter(Boolean); if (!w.length) return '';
  const i = /^(د|دكتور|دكتوره|دكتورة|dr|mr|mrs|ms|miss)$/i.test(w[0]) && w[1] ? 1 : 0; let f = w[i];
  if (w[i + 1] && (/^(عبد|عبدال|ابو|أبو|abd|abdul|abdel|abdal|abu)$/i.test(f) || /^(الدين|الله|الرحمن|الاسلام|الإسلام|eldin|aldin|uddin)$/i.test(w[i + 1]))) f = `${f} ${w[i + 1]}`;
  return /^(user|student|test|null|undefined)$/i.test(f) ? '' : f.slice(0, 25); };
// v2.47.1 the name the academy account shows: «🩵⚠️ عبد الرحمن KF226-014» (his state, his first name, his code)
const nameParts = c => { const f = `${(stateOf(c) || {}).emo || ''} ${fname(c.name || c.reg_name)}`.trim(); return f ? { first: f.slice(0, 64), last: c.code } : { first: c.code, last: '' }; };
const label = c => { if (!c || !c.code) return ''; const p = nameParts(c); return `${p.first} ${p.last}`.trim(); };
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
  if (!c.code) regTell(c.id); // v2.47.2 registered on the bot and waiting for his code
  renameSoon(c.id); return card(c.id);
}
function makeCode(u, cid, via) {
  ensure(); const c = get(cid); if (!c) throw err('الطالب مش موجود', 404); mayEdit(u, c); if (c.code) return card(c.id);
  if (!c.batch_id) throw err('الطالب ده مالوش دفعة لسه. اختار دفعته الأول', 400, { code: 'need_batch' });
  if (!batchNo(c.batch_id)) throw err(`دفعة ${(one('SELECT code FROM batches WHERE id=?', c.batch_id) || {}).code || ''} مالهاش رقم لسه. الأدمن يحطه من «👥 العملاء» ← الإعدادات`, 400, { code: 'no_batch_no' });
  if (assignCode(c, u.id, via)) regTell(c.id); renameSoon(c.id); return card(c.id);
}
// link a student to a chat on the academy account by hand (or unlink: never linked again by itself)
// ⛔ «ممنوع التعامل»: only customer service / the admin, with the reason; never set by the platform itself
function setBan(u, cid, on, reason, via) {
  ensure(); if (!['admin', 'cs'].includes(u.role)) throw err('لخدمة العملاء والأدمن بس', 403); const c = get(cid); if (!c) throw err('الطالب مش موجود', 404);
  const r = String(reason || '').replace(/\s+/g, ' ').trim().slice(0, 200); if (on && r.length < 3) throw err('اكتب السبب');
  run('UPDATE cust SET ban=?, ban_reason=?, ban_at=?, ban_by=?, updated_at=? WHERE id=?', on ? 1 : 0, on ? r : null, Date.now(), u.id, Date.now(), c.id);
  log(c.id, 'ban', c.ban ? `⛔ ${c.ban_reason || ''}` : null, on ? `⛔ ${r}` : 'اتشال المنع', u.id, via); renameSoon(c.id); return card(c.id);
}
// v2.47.1 another Telegram account of the same student (a second phone): same code, same state; group messages still go to one account
function addLink2(c, uid, by) {
  if (!c || !uid || Number(c.tg_user) === Number(uid)) return false;
  if (one('SELECT 1 x FROM cust WHERE tg_user=?', uid) || one('SELECT 1 x FROM cust_tg2 WHERE user_id=?', uid)) return false;
  run('INSERT INTO cust_tg2(user_id,cust_id,by,at) VALUES(?,?,?,?)', uid, c.id, by, Date.now()); run('UPDATE tgc_chats SET cust_id=? WHERE user_id=?', c.id, uid); log(c.id, 'link2', null, uid, null, by); return true;
}
function setLink2(u, cid, userId, via) {
  ensure(); const c = get(cid); if (!c) throw err('الطالب مش موجود', 404); mayEdit(u, c); const uid = Number(digits(userId)) || null; if (!uid) throw err('اختار المحادثة');
  const o = one('SELECT id, code, name FROM cust WHERE (tg_user=? OR id=(SELECT cust_id FROM cust_tg2 WHERE user_id=?)) AND id<>?', uid, uid, c.id); if (o) throw err(`المحادثة دي مربوطة بطالب تاني: ${o.code || ''} ${o.name || ''}`.trim());
  if (!addLink2(c, uid, 'manual')) throw err('المحادثة دي مربوطة بيه أصلًا'); log(c.id, 'link2', null, uid, u.id, via); renameSoon(c.id); return card(c.id);
}
function unlink2(u, cid, userId, via) { ensure(); const c = get(cid); if (!c) throw err('الطالب مش موجود', 404); mayEdit(u, c); const uid = Number(digits(userId)) || 0;
  run('DELETE FROM cust_tg2 WHERE user_id=? AND cust_id=?', uid, c.id); run('UPDATE tgc_chats SET cust_id=NULL WHERE user_id=? AND cust_id=?', uid, c.id); log(c.id, 'link2', uid, null, u.id, via); return card(c.id); }
function setLink(u, cid, userId, via) {
  ensure(); const c = get(cid); if (!c) throw err('الطالب مش موجود', 404); mayEdit(u, c);
  const uid = userId ? Number(digits(userId)) || null : null;
  if (uid) { const o = one('SELECT id, code, name FROM cust WHERE (tg_user=? OR id=(SELECT cust_id FROM cust_tg2 WHERE user_id=?)) AND id<>?', uid, uid, c.id); if (o) throw err(`المحادثة دي مربوطة بطالب تاني: ${o.code || ''} ${o.name || ''}`.trim());
    if (c.tg_user && Number(c.tg_user) !== uid && one('SELECT 1 x FROM tgc_chats WHERE user_id=?', c.tg_user)) return setLink2(u, cid, uid, via); } // v2.47.1 he has an account already: a second one
  run('UPDATE cust SET tg_user=?, tg_by=?, tg_at=?, m_link=1, tg_named=NULL, updated_at=? WHERE id=?', uid, uid ? 'manual' : null, Date.now(), Date.now(), c.id);
  run('UPDATE tgc_chats SET cust_id=NULL WHERE cust_id=?', c.id); if (uid) run('UPDATE tgc_chats SET cust_id=? WHERE user_id=?', c.id, uid);
  log(c.id, 'link', c.tg_user, uid, u.id, via); if (uid) renameSoon(c.id); return card(c.id);
}

/* ================= students from Nerdio ================= */
function courseBatch() { const m = new Map(); for (const r of all('SELECT nerdio_course_id c, batch_id b FROM modules WHERE nerdio_course_id IS NOT NULL')) if (!m.has(r.c)) m.set(r.c, r.b); return m; }
// the batch of his latest enrollment in this academy's courses (paid ones first)
function batchOf(enr, map) { const xs = (enr || []).filter(e => map.has(e.course)).sort((a, b) => ((b.paid > 0) - (a.paid > 0)) || ((b.at || 0) - (a.at || 0))); return xs.length ? map.get(xs[0].course) : null; }
// v2.47.1 «🧪 حساب تجربة»: every subscription free and a test course («Testing…») or a made-up number (01111100000) — not a student
// v2.47.2 or the academy's own account on Nerdio («MEDX ACADEMY»: its name is the academy's name)
const normN = v => String(v || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
function ownAcc(name) { const k = normN(name); if (k.length < 5) return false;
  let an = ''; try { an = (D.core.prepare('SELECT name FROM academies WHERE id=?').get(D.aid()) || {}).name || ''; } catch { /* */ }
  let na = ''; try { na = (J(setting('nerdio_account'), {}) || {}).name || ''; } catch { /* */ }
  return [setting('file_brand'), setting('brand'), an, ...String(an).split(/[()]/), na].some(b => normN(b).length >= 5 && normN(b) === k); }
// once (the nightly sync keeps it): the academy's own account already in the list → 🧪
function ownMark() { let n = 0; for (const c of all('SELECT id, name FROM cust WHERE test=0 AND nerdio_id IS NOT NULL')) if (ownAcc(c.name)) { run('UPDATE cust SET test=1 WHERE id=?', c.id); n++; } return n; }
function isTest(s) { if (ownAcc(s.name)) return true; const enr = s.enr || []; if (!enr.length || enr.some(e => !e.free)) return false; const d = digits(s.phone);
  const nat = d.replace(/^(00)?(966|20)?0*/, ''); return enr.some(e => /\btest(ing)?\b/i.test(e.title || '')) || (nat.length >= 8 && new Set(nat).size <= 2); } // a made-up number: two digits only (1111100000)
function upsertStudent(s, map, T = Date.now()) {
  const t9 = tail(s.phone); let c = one('SELECT * FROM cust WHERE nerdio_id=?', s.id);
  if (!c && t9) c = one('SELECT * FROM cust WHERE nerdio_id IS NULL AND phone_t=? ORDER BY id LIMIT 1', t9); // registered on the bot before he had an account
  // v2.47.1 after «🎓 سنة دراسية جديدة» only what he subscribed to since then moves him (last year's modules would pull him back a year)
  const yAt = Number(setting('cust_year_at') || 0), bid = batchOf(yAt ? (s.enr || []).filter(e => (e.at || 0) >= yAt) : s.enr, map), paid = (s.enr || []).filter(e => !e.free && e.paid > 0), mods = new Set(paid.map(e => e.course)).size;
  // v2.47.1 his last confirmed payment
  const lastPaid = paid.reduce((a, e) => Math.max(a, e.lp || e.at || 0), 0) || null, courses = JSON.stringify((s.enr || []).slice(0, 40).map(e => ({ c: e.course, t: e.title, p: e.paid || 0, r: e.remaining || 0, f: e.free ? 1 : 0, a: e.at || null, o: e.overdue ? 1 : 0, x: e.expired ? 1 : 0 })));
  if (!c) { const tg = s.tg && !one('SELECT 1 x FROM cust WHERE tg_user=?', s.tg) ? s.tg : null;
    const id = Number(run('INSERT INTO cust(nerdio_id,name,phone,phone_t,batch_id,tg_user,tg_by,tg_at,mods,paid,debt,overdue,currency,courses,last_paid_at,joined,seen_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      s.id, s.name || null, s.phone || null, t9, bid, tg, tg ? 'nerdio' : null, tg ? T : null, mods, s.paid || 0, s.debt || 0, s.overdue || 0, s.currency || null, courses, lastPaid, s.joined || null, T, T, T).lastInsertRowid);
    run('UPDATE cust SET odn=?, inst_off=?, test=COALESCE(test_m,?) WHERE id=?', Number(s.odn) || 0, s.allowed === false ? 1 : 0, isTest(s) ? 1 : 0, id); // v2.47.1 (v2.50.3 a hand-set 🧪 stays)
    return { c: get(id), fresh: true };
  }
  const nb = c.m_batch ? c.batch_id : (bid || c.batch_id), linkTg = !c.m_link && !c.tg_user && s.tg && !one('SELECT 1 x FROM cust WHERE tg_user=? AND id<>?', s.tg, c.id);
  run('UPDATE cust SET odn=?, inst_off=?, test=COALESCE(test_m,?) WHERE id=?', Number(s.odn) || 0, s.allowed === false ? 1 : 0, isTest(s) ? 1 : 0, c.id); // v2.47.1 (v2.50.3 a hand-set 🧪 stays)
  run(`UPDATE cust SET nerdio_id=?, name=?, phone=?, phone_t=?, batch_id=?, mods=?, paid=?, debt=?, overdue=?, currency=?, courses=?, last_paid_at=?, joined=COALESCE(joined,?), seen_at=?, updated_at=?${linkTg ? ', tg_user=?, tg_by=?, tg_at=?' : ''} WHERE id=?`,
    s.id, c.m_name ? c.name : (s.name || c.name), s.phone || c.phone, t9 || c.phone_t, nb, mods, s.paid || 0, s.debt || 0, s.overdue || 0, s.currency || c.currency, courses, lastPaid, s.joined || null, T, T, ...(linkTg ? [s.tg, 'nerdio', T] : []), c.id);
  if (nb !== c.batch_id && c.batch_id) log(c.id, 'batch', c.batch_id, nb, null, 'nerdio');
  return { c: get(c.id), fresh: false };
}
async function syncStudents() {
  const NX = require('./nerdiomcp'); if (!NX.connected()) return { skipped: 'nerdio' };
  const T = Date.now(), st = await OR().students(), map = courseBatch(); let fresh = 0;
  for (const s of st) { const r = upsertStudent(s, map, T); if (r.fresh) fresh++; }
  if (st.length) set('cust_seen_full', String(T)); // v2.47.3 a complete reading: whoever it didn't return is gone
  let uni = null; if (st.length) try { uni = require('./unis').fromNerdio(D.aid(), st); } catch (e) { console.error('uni from nerdio', e.message); } // v2.47.3 «🏛 بنك الجامعات» every day
  return { students: st.length, fresh, ...(uni ? { uni } : {}) };
}
// one student right away (customer service opened him / the bot found him): from his Nerdio account
function ofNerdioUser(nu) { ensure(); if (!nu || !nu.id) return null; upsertStudent(OR().studentOf(nu, require('./v244').authorOf([nu])), courseBatch());
  const c = one('SELECT * FROM cust WHERE nerdio_id=?', String(nu.id)); if (c && !c.code) assignCode(c, null, 'auto'); return c ? get(c.id) : null; }
async function fromNerdio(nid) {
  ensure(); const c = one('SELECT * FROM cust WHERE nerdio_id=?', String(nid)); if (c) return c;
  return ofNerdioUser(await require('./csbot').userById(String(nid)));
}

/* ================= the academy account: chats (READ ONLY) ================= */
async function syncChats(limit) {
  const r = await TU().dialogs(limit), T = Date.now();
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
    const cs = all('SELECT * FROM cust WHERE phone_t=?', t9); if (cs.length !== 1) continue; const c = cs[0];
    if (!c.tg_user && !c.m_link) { if (linkChat(c, ch.user_id, 'contact')) n++; } else if (c.tg_user && Number(c.tg_user) !== Number(ch.user_id) && addLink2(c, ch.user_id, 'contact')) n++; }
  // Nerdio's Telegram id / the bot / by hand: the chat knows its student
  run(`UPDATE tgc_chats SET cust_id=COALESCE((SELECT id FROM cust WHERE cust.tg_user=tgc_chats.user_id LIMIT 1), (SELECT cust_id FROM cust_tg2 WHERE cust_tg2.user_id=tgc_chats.user_id))
    WHERE cust_id IS NULL OR (cust_id NOT IN (SELECT id FROM cust WHERE tg_user=tgc_chats.user_id) AND cust_id NOT IN (SELECT cust_id FROM cust_tg2 WHERE cust_tg2.user_id=tgc_chats.user_id))`);
  return n;
}

/* ---------- what a message is about (free: words; optional AI later) ---------- */
const CAT = [
  ['complaint', /(شكو[ىي]|اشتك[يى]|مش راضي|مش راضيه|زعلان|زعلانه|سي[ئء]|وحش[هة]?|ضعيف|مستوى الشرح|الشرح (مش|وحش|ضعيف|سي)|أسوأ|اسوء|اسوأ|مقصر|تقصير|حرام عليكم|نصب|استغلال|استرجاع|رجعولي فلوسي|refund|مش مستاهل|ميستاهلش)/i],
  ['problem', /(مشكل[هة]|مش شغال|مابيشتغلش|مبيشتغلش|مش بيفتح|مابيفتحش|مبيفتحش|مش ظاهر|مش لاقي|مش لاقيه|مش عارف (ادخل|افتح|اشغل)|جهاز تاني|الجهاز|باسورد|كلم[هة] السر|نسيت (ال)?(باسورد|باس|كلم[هة] ال?سر|الرقم السري|رقم سري|ال?[اإ]يميل|الحساب|ال?يوزر)|اتقفل|مقفول|error|ايرور|خطأ|بيقطع|مش بيحمل|login|مش قادر|مقدرش|ماقدرتش|معرفتش|ريست|reset|اختف|مش موجود[هة]?|ناقص[هة]?|مبتظهرش|مش راضي يفتح)/i],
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
// v2.47.1 words that only look like a problem / complaint: «مافيش مشكلة»، «مو مشكلة»، «نتفادى أي مشكلة»، «لو فيه أي مشكلة»،
// «إذا المشكلة عند …» (a science question), «الشكوى الأساسية للمريض» (a case, not a complaint)
const NOT_ISSUE = /(^|[^\p{L}])(?:م[اآ]\s?في[شه]?|مفيش|معندي?ش|م[اآ]\s?عندي|مو|مب|مش|لا|بدون|ولا|[اأإ]ي|ل[اأإ]ي|لو\s+(?:في[هه]?\s+)?(?:[اأإ]ي\s+)?|[اإأ]ذا\s+(?:في[هه]?\s+)?(?:[اأإ]ي\s+)?|لما\s+)\s*(?:ال)?مشكل[هة]/gu;
const CLINIC = /(المريض|مريض|للمريض|patient|chief\s*complaint|الشكو[ىي]\s*(ال)?([اأ]ساسي|رئيسي)[هة]?)/i;
const plain = t => { const s = t.replace(NOT_ISSUE, '$1 '); return CLINIC.test(s) ? s.replace(/(شكو[ىي]|اشتك[يى])/g, ' ') : s; };
function classify(text) {
  const t = String(text || '').trim(); if (t.length < 3) return null; const a = an(t), p = plain(t);
  let cat = null; for (const [k, re] of CAT) if (re.test(k === 'complaint' || k === 'problem' ? p : t)) { cat = k; break; }
  if (cat === 'praise' && t.length < 15) cat = null; // a plain «شكرًا» after help isn't feedback
  const doc = doctorTokens().find(x => a.includes(x.t));
  if (!cat && !doc) return null;
  const topic = (TOPIC.find(([, re]) => re.test(t)) || ['other'])[0];
  return { cat: cat || 'doctor', topic, doctor_id: doc ? doc.id : null, tone: doc ? (cat === 'complaint' || NEG.test(t) ? 'neg' : cat === 'praise' ? 'pos' : 'mention') : null };
}
const ACK = /^(شكرا|شكرًا|شكرا جزيلا|متشكر|تمام|ماشي|اوك|أوك|ok|okay|thanks|thank you|حاضر|تسلم|👍|🙏|❤️|🌹|💙)[.!\s👍🙏❤️]*$/i;
// v2.47.2 a message that only closes the talk — thanks, agreeing, a blessing, a sticker («شكراً يا دكتور 🌹»، «ما تقصرون»، «صح صادق»،
// «تمام تم»، «جزاكم الله خير») — needs no answer. A question («تمام بس الفيديو امتى؟»), a «ما / مو …» (ما وصلني) or a photo still does.
const CLOSE_P = /(ما\s*(ت?قصر(ون|وا|و|ت|تو|توا|تي|ي)?)|(الله\s+)?يعطي(ك|كم|كي)\s+(الف\s+)?العافي[هة]|تعطو[نا]?\s+العافي[هة]|جزا(ك|كم|كي)\s+الله\s+(كل\s+)?خير[اً]*|ان\s*شاء\s*الله|انشا?الله|ان\s*شالله|الحمد\s*لله|مع\s+السلام[هة]|في\s+امان\s+الله|thank\s+you|thanks\s+a\s+lot)/gu;
const CLOSE_W = new Set(('شكرا شكر شكرن مشكور مشكوره مشكورين متشكر متشكره متشكرين تسلم تسلمي تسلمو تسلموا تسلمين يسلمو يسلموا يسلم يسلمك يسلمكم يسلموو العافيه عافيه يعطيك يعطيكم '
  + 'جزاك جزاكم الله خير خيرا تمام تم تمم ماشي اوك اوكي اوكيه اوكى ok okay okk okey k حاضر طيب خلاص فهمت فاهم فاهمه وصل وصلت وصلني استلمت صح صحيح صادق صدقت بالضبط اكيد '
  + 'نعم اي ايوه ايوا اه اها يب حلو زين ممتاز جميل رائع روعه الحمدلله لله يارب امين اللهم ربنا يكرمك يكرمكم يوفقك يوفقكم يسعدك يسعدكم يحفظك يحفظكم يبارك فيك فيكم بارك '
  + 'واياك واياكم وياك وياكم thanks thank you thx tnx ty good great nice perfect fine yes yeah yep sure np دكتور دكتوره د يا استاذ استاذه اخي اختي اخوي جدا كتير كثير مره '
  + 'والله انت انتم انتي كمان برضو الشكر لك لكم ليك ليكم حبيبي حبيبتي عزيزي غالي غاليه عساكم القوه مبدعين مبدع الف ربي يخليك يخليكم الجميع').split(' '));
const closeNorm = t => an(t).replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[\p{Extended_Pictographic}\u200d\ufe0f\u{1F3FB}-\u{1F3FF}]/gu, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
// what the team taught it with «❌ ترشيح غلط» («صح صادق» closes the talk)
let lrnC = { at: 0, aid: 0, s: null }; const learnedClose = () => { if (lrnC.aid === D.aid() && Date.now() - lrnC.at < 5 * 60e3) return lrnC.s; let s = new Set(); try { s = new Set(J(setting('cust_close_learned'), [])); } catch { /* */ } lrnC = { at: Date.now(), aid: D.aid(), s }; return s; };
function closer(text, media) {
  const t0 = String(text || '').trim(); if (!t0) return !media || media === 'sticker'; if (/[?؟]/.test(t0) || t0.length > 90) return false;
  const n = closeNorm(t0); if (!n) return true; if (learnedClose().has(n)) return true;
  const a = closeNorm(an(t0).replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(CLOSE_P, ' '));
  return a.split(/\s+/).filter(Boolean).every(w => CLOSE_W.has(w) || (w.length > 2 && w[0] === 'و' && CLOSE_W.has(w.slice(1)))); }
const needsAnswer = (m, k) => !(ACK.test(String(m.text || '').trim()) || closer(m.text, m.media) || (k && k.cat === 'praise'));
const PHONE_RE = /(?:\+?966|00966|0)?5\d{8}|(?:\+?20|0020|0)?1[0125]\d{8}/g;
// one chat, the messages after the last one read
// v2.47.3 a Nerdio link we sent him (a module's subscription link): which module, when — 🔗 «خد اللينك وما اشتركش», and his batch for «الربط بالاسم»
const NX_LINK = /https?:\/\/(?:www\.)?nerdio\.app\/[^\s)>\]"'»]+/i;
let mlC = { sig: null, aid: 0, m: null };
const slugOf = u => { try { return decodeURIComponent(new URL(u).pathname).replace(/\/+$/, '').split('/').filter(Boolean).pop().toLowerCase(); } catch { return null; } };
function modLinks() { let sig = ''; try { const x = turnOnce('ml', () => one("SELECT COUNT(*) n, COALESCE(MAX(id),0) m, COALESCE(SUM(LENGTH(share_link)),0) t FROM modules WHERE share_link IS NOT NULL AND share_link<>''")); sig = `${x.n}|${x.m}|${x.t}`; } catch { /* */ }
  if (mlC.aid === D.aid() && mlC.sig === sig) return mlC.m; const m = new Map();
  try { for (const x of all("SELECT m.id, m.share_link FROM modules m JOIN batches b ON b.id=m.batch_id WHERE m.share_link IS NOT NULL AND m.share_link<>'' ORDER BY b.active DESC, m.id DESC")) { const k = slugOf(x.share_link); if (k && !m.has(k)) m.set(k, x.id); } } catch { /* */ }
  mlC = { sig, aid: D.aid(), m }; return m; }
// v2.51 Nerdio's own pages (the installments / payments page our collecting campaigns send, the login…) are no subscription link:
//  a student who got «https://nerdio.app/enrollments» to pay his installment isn't «🤔 got the link and didn't subscribe»
const NX_ACCT = /^\/(enrollments|payments?|checkout\/success|login|sign-?in|sign-?up|register|profile|account|settings|notifications|wallet|my-courses|my-learning|reset-password|forgot-password)(\/|$|\?|#)/i;
const nxAcct = url => { try { return NX_ACCT.test(new URL(url).pathname); } catch { return false; } };
function linkFix() { if (setting('v251_lk')) return 0; let n = 0; try { for (const ch of all("SELECT user_id, link_url FROM tgc_chats WHERE link_url IS NOT NULL")) if (nxAcct(ch.link_url)) { run('UPDATE tgc_chats SET link_at=NULL, link_url=NULL, link_mod=NULL, lk_scan=NULL WHERE user_id=?', ch.user_id); n++; } set('v251_lk', '1'); } catch (e) { console.error('v251 links', e.message); } return n; }
const linkOf = text => { const x = NX_LINK.exec(String(text || '')); if (!x) return null; const url = x[0].replace(/[.,،!؟?]+$/, ''); if (nxAcct(url)) return null; return { url, mod: modLinks().get(slugOf(url)) || null }; };
// v2.47.3 🇪🇬 Egyptian numbers out of the academy account's contacts — their chats stay, nothing is sent to them — and kept from its stories
// («إخفاء قصصي عن»); the account doesn't see theirs (not contacts any more). Whoever's saved name has «تيم» / team stays. Never added back:
// not when his name is updated, not when a student is linked by an Egyptian number (Telegram says whose it is, then it's taken out).
const EGY = p => /^20\d{9,10}$/.test(digits(L.toEn(p || '')));
const KEEP_W = /(^|[^\p{L}\p{N}])(ال)?(تيم|team)(?!\p{L})/iu; // «تيم» / «التيم» / «Team» / «تيم2» (not «تيماء»)
const noContact = (uid, phone) => (setting('cust_egy_on') !== '0' && ((uid && !!one('SELECT 1 x FROM tgc_drop WHERE user_id=?', uid)) || EGY(phone)));
async function egyClean(deadline, max = 100, T = Date.now()) {
  if (setting('cust_egy_on') === '0' || Date.now() < Number(setting('cust_tg_wait') || 0)) return null; const out = { found: 0, dropped: 0, kept: 0 };
  const xs = (await TU().contactsList()).filter(x => EGY(x.phone)); out.found = xs.length;
  const go = xs.filter(x => { const keep = KEEP_W.test(`${x.first_name || ''} ${x.last_name || ''}`); if (keep) out.kept++; return !keep; }).slice(0, max);
  for (let i = 0; i < go.length && Date.now() < deadline; i += 20) { const part = go.slice(i, i + 20);
    try { const r = await TU().contactsDrop(part.map(x => x.user_id)); for (const uid of r.done || []) { const x = part.find(y => y.user_id === uid);
      run('INSERT INTO tgc_drop(user_id,phone,name,at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET at=excluded.at', uid, x && x.phone, x ? `${x.first_name || ''} ${x.last_name || ''}`.trim().slice(0, 80) : null, T); out.dropped++; }
      if (r.wait) { tgWait({ status: 429, wait: r.wait }); break; } // Telegram said wait: the rest another time
    }
    catch (e) { tgWait(e); if (e.status === 429) break; console.error('cust egy', e.message); } }
  set('cust_egy_last', JSON.stringify({ ...out, at: T })); return out; }
// v2.47.3 the links we sent before this version (read once, the chats of the last 2 months, a few each hour, read-only)
async function linkScan(deadline, max, T = Date.now()) { let n = 0;
  for (const ch of all('SELECT * FROM tgc_chats WHERE staff=0 AND lk_scan IS NULL AND last_out_at>? ORDER BY last_at DESC LIMIT ?', T - 60 * DAY, max)) {
    if (Date.now() > deadline) break; let ms; try { ms = await TU().lastMsgs(ch.user_id, 80); } catch (e) { if (e.status === 429) throw e; continue; }
    let at = ch.link_at || null, url = ch.link_url || null, mod = ch.link_mod || null;
    for (const m of ms || []) if (m.out) { const lk = linkOf(m.text); if (lk && m.at >= (at || 0)) { at = m.at; url = lk.url.slice(0, 300); mod = lk.mod || mod; } }
    run('UPDATE tgc_chats SET lk_scan=1, link_at=?, link_url=?, link_mod=? WHERE user_id=?', at, url, mod, ch.user_id); n++;
    await sleep(Number(process.env.VMX_TGC_GAP ?? 1200)); }
  return n; }
// v2.48.0 once: the chats not linked to a student, read again (read-only, a few each hour, newest first) for a phone or a code he typed
// long ago — chats read before linking by a typed phone existed were never looked at for it. Same rule: one student with it, neither linked.
function linkTyped(uid, msgs) { if (one('SELECT 1 x FROM cust WHERE tg_user=?', uid) || one('SELECT 1 x FROM cust_tg2 WHERE user_id=?', uid)) return null;
  const ins = (msgs || []).filter(m => !m.out), phones = new Set(); for (const m of ins) for (const p of L.toEn(String(m.text || '')).replace(/[\s-]+/g, '').match(PHONE_RE) || []) phones.add(p);
  // one number in the whole chat only: a chat with several numbers is often someone sending a friend's
  if (new Set([...phones].map(tail)).size === 1) for (const p of phones) { const cs = all('SELECT * FROM cust WHERE phone_t=? AND tg_user IS NULL AND m_link=0', tail(p)); if (cs.length === 1 && linkChat(cs[0], uid, 'chat_phone')) return 'phone'; }
  for (const k of codesIn(ins.map(m => m.text).join('\n'))) { const cs = all('SELECT * FROM cust WHERE code=? AND tg_user IS NULL AND m_link=0', k); if (cs.length === 1 && linkChat(cs[0], uid, 'chat_code')) return 'code'; }
  return null; }
async function rescanTyped(deadline, max) { const out = { chats: 0, linked: 0 }; let bad = 0;
  for (const ch of all('SELECT * FROM tgc_chats WHERE staff=0 AND cust_id IS NULL AND rs_scan IS NULL AND n_in>0 ORDER BY last_at DESC LIMIT ?', max)) {
    if (Date.now() > deadline) break; let ms;
    // the account down / signed out / no answer: stops, nothing marked · one chat that can't be read is passed (3 in a row: stops till next time)
    try { ms = await TU().lastMsgs(ch.user_id, 200); bad = 0; } catch (e) { if (e.status === 429 || e.code === 'down' || e.code === 'login' || !e.status) throw e; run('UPDATE tgc_chats SET rs_scan=1 WHERE user_id=?', ch.user_id); if (++bad >= 3) break; continue; }
    if (linkTyped(ch.user_id, ms)) out.linked++; run('UPDATE tgc_chats SET rs_scan=1 WHERE user_id=?', ch.user_id); out.chats++;
    await sleep(Number(process.env.VMX_TGC_GAP ?? 1200)); }
  return out; }
// v2.47.3 💰 asking what it costs / how to pay (not when a lecture is, not a link)
const PRICE_RE = /(بكام|بكم|السعر|سعره|سعرها|الاسعار|الأسعار|كم سعر|كم السعر|التكلف|تكلفة|قيمة الاشتراك|الاشتراك كام|كم الاشتراك|تقسيط|قسط|اقساط|أقساط|طريق[هة] الدفع|طرق الدفع|ازاي ادفع|كيف ادفع|كيف اشترك|ازاي اشترك|عايز اشترك|ابغى اشترك|ابي اشترك|ودي اشترك|خصم|عرض|price|cost|how much)/i;
function processChat(ch, msgs, T = Date.now()) {
  let { n_in, n_out, first_at, last_in_at, last_out_at, reply_first, reply_sum, reply_n, inquiry_at } = ch, pending = ch.waiting_since || null, made = 0, readId = ch.read_id;
  let price_at = ch.price_at || null, link_at = ch.link_at || null, link_mod = ch.link_mod || null, link_url = ch.link_url || null;
  const c = ch.cust_id ? get(ch.cust_id) : null, phones = new Set();
  for (const m of msgs) {
    readId = Math.max(readId, m.id); if (!first_at || m.at < first_at) first_at = m.at;
    if (m.out) { n_out++; last_out_at = Math.max(last_out_at || 0, m.at); if (pending) { const d = m.at - pending; if (reply_first == null) reply_first = d; reply_sum += d; reply_n++; pending = null; }
      const lk = linkOf(m.text); if (lk && m.at >= (link_at || 0)) { link_at = m.at; link_url = lk.url.slice(0, 300); link_mod = lk.mod || link_mod; } continue; }
    n_in++; last_in_at = Math.max(last_in_at || 0, m.at);
    const text = String(m.text || ''), k = classify(text);
    // «شكرًا / تمام / 👍» or praise doesn't wait for an answer (v2.47.2 nor anything that only closes the talk)
    if (!pending && needsAnswer(m, k)) pending = m.at;
    for (const p of L.toEn(text).replace(/[\s-]+/g, '').match(PHONE_RE) || []) phones.add(p);
    if (!k) continue; if (k.cat === 'inquiry') inquiry_at = Math.max(inquiry_at || 0, m.at);
    if (k.cat === 'inquiry' && (k.topic === 'payment' || PRICE_RE.test(text))) price_at = Math.max(price_at || 0, m.at);
    const old = T - m.at > 30 * DAY, info = ['praise', 'doctor'].includes(k.cat);
    // the same thing said again in a few days is one problem, not two
    // v2.47.1 whatever it's about: one problem (one complaint) a student in 3 days; the clearer subject wins
    if (!info) { const d = one("SELECT id, topic FROM tgc_issues WHERE user_id=? AND cat=? AND status IN ('open','old') AND at>?", ch.user_id, k.cat, m.at - 3 * DAY);
      if (d) { if (d.topic === 'other' && k.topic !== 'other') run('UPDATE tgc_issues SET topic=? WHERE id=?', k.topic, d.id); continue; } }
    const r = run('INSERT OR IGNORE INTO tgc_issues(user_id,msg_id,cust_id,batch_id,cat,topic,doctor_id,tone,text,at,status,via) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', ch.user_id, m.id, c ? c.id : null, c ? c.batch_id : null, k.cat, k.topic, k.doctor_id, k.tone, text.slice(0, 600), m.at, info ? 'info' : old ? 'old' : 'open', 'kw');
    if (r.changes) made++;
  }
  run(`UPDATE tgc_chats SET read_id=?, n_in=?, n_out=?, first_at=?, last_in_at=?, last_out_at=?, waiting_since=?, reply_first=?, reply_sum=?, reply_n=?, inquiry_at=?, price_at=?, link_at=?, link_mod=?, link_url=?, updated_at=? WHERE user_id=?`,
    readId, n_in, n_out, first_at || null, last_in_at || null, last_out_at || null, pending, reply_first ?? null, reply_sum, reply_n, inquiry_at || null, price_at, link_at, link_mod, link_url, T, ch.user_id);
  // a phone he typed in the chat → his account (only if exactly one student has it and neither is linked)
  if (!ch.cust_id) for (const p of phones) { const cs = all('SELECT * FROM cust WHERE phone_t=? AND tg_user IS NULL AND m_link=0', tail(p)); if (cs.length === 1 && linkChat(cs[0], ch.user_id, 'chat_phone')) break; }
  // v2.48 his code typed in the chat («KF226-014») → his account, the same way (one student with it, neither linked)
  if (!one('SELECT cust_id FROM tgc_chats WHERE user_id=? AND cust_id IS NOT NULL', ch.user_id)) for (const k of codesIn(msgs.filter(m => !m.out).map(m => m.text).join('\n'))) { const cs = all('SELECT * FROM cust WHERE code=? AND tg_user IS NULL AND m_link=0', k); if (cs.length === 1 && linkChat(cs[0], ch.user_id, 'chat_code')) break; }
  try { nmAnswered(ch.user_id, msgs); } catch (e) { console.error('nm answered', e.message); }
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
// v2.47.1 once: the messages already read, sorted again with the fixed words («مافيش مشكلة» isn't a problem), and one problem
// (one complaint) a student in 3 days. What a person already closed is left as it is.
function reclass() {
  let n = 0;
  for (const x of all("SELECT * FROM tgc_issues WHERE via='kw' AND status IN ('open','old','info')")) {
    const k = classify(x.text); if (!k) { run("UPDATE tgc_issues SET status='none' WHERE id=?", x.id); n++; continue; }
    const info = ['praise', 'doctor'].includes(k.cat), st = info ? 'info' : x.status === 'info' ? (Date.now() - x.at > 30 * DAY ? 'old' : 'open') : x.status;
    if (k.cat !== x.cat || k.topic !== x.topic || st !== x.status) { run('UPDATE tgc_issues SET cat=?, topic=?, doctor_id=?, tone=?, status=? WHERE id=?', k.cat, k.topic, k.doctor_id, k.tone, st, x.id); n++; }
  }
  const kept = {};
  for (const x of all("SELECT id, user_id, cat, topic, at FROM tgc_issues WHERE status IN ('open','old') AND cat IN ('problem','complaint','inquiry') ORDER BY user_id, cat, at, id")) {
    const key = x.user_id + ':' + x.cat, k = kept[key];
    if (k && x.at - k.at < 3 * DAY) { if (k.topic === 'other' && x.topic !== 'other') { run('UPDATE tgc_issues SET topic=? WHERE id=?', x.topic, k.id); k.topic = x.topic; } run("UPDATE tgc_issues SET status='none' WHERE id=?", x.id); n++; }
    else kept[key] = { id: x.id, at: x.at, topic: x.topic };
  }
  return n;
}
/* ---------- v2.47.1 the students' feedback found in the chats → «📣 الفيدباك» (the feedback bot's list), sorted like the bot does:
   ⭐ يستحق النشر · 👍 حلو · 😐 عادي · 👎 سيء · 🚨 مشكلة. Nothing is sent from the academy account and the student isn't told.
   Messages from before this started are recorded closed (a bad one / a problem as «👎 سيء», not opened); new ones open like any. ---------- */
const FB_STAR = /(ممتاز|رائع|روع[هة]|أفضل|افضل|ابدع|أبدع|جزاكم الله|جزاك الله|يجزاكم|استفدت|فرق معاي|ربنا يكرمكم|الله يعطيكم|ما ?شاء الله|perfect|amazing|excellent|the best)/i;
const FB_SUGG = /(اقترح|أقترح|اقتراح|ياريت|يا ريت|لو تقدروا|لو ممكن تزودوا|ملاحظ[هة] بسيط)/i;
const FB_BIG = /(استرجاع|رجعولي فلوسي|refund|نصب|حرام عليكم|استغلال|مش هشترك|ما ?راح اشترك|مو مشترك تاني|هلغي|لغيت الاشتراك)/i;
function fbKind(is) {
  const t = String(is.text || '');
  if (is.cat === 'praise' || (is.cat === 'doctor' && is.tone === 'pos')) return FB_STAR.test(t) && (t.length >= 60 || is.doctor_id) ? 'star' : 'good';
  if (is.cat === 'complaint' || (is.cat === 'doctor' && is.tone === 'neg')) return FB_BIG.test(t) ? 'problem' : FB_SUGG.test(t) ? 'ok' : 'bad';
  return null;
}
async function toFeedback() {
  const FB = require('./feedback'); FB.ensure();
  for (const [k, t] of [['src', 'TEXT'], ['src_key', 'TEXT']]) if (!one("SELECT 1 x FROM pragma_table_info('feedback') WHERE name=?", k)) D.cur().exec(`ALTER TABLE feedback ADD COLUMN ${k} ${t}`);
  D.cur().exec('CREATE UNIQUE INDEX IF NOT EXISTS feedback_src ON feedback(src_key) WHERE src_key IS NOT NULL');
  let from = Number(setting('cust_fb_from') || 0); if (!from) { from = Date.now(); set('cust_fb_from', String(from)); }
  let last = Number(setting('cust_fb_id') || 0), n = 0; const opened = [];
  for (const is of all("SELECT i.*, c.code, c.name cname FROM tgc_issues i LEFT JOIN cust c ON c.id=i.cust_id WHERE i.id>? AND i.status<>'none' AND (i.cat IN ('praise','complaint') OR (i.cat='doctor' AND i.tone IN ('pos','neg'))) ORDER BY i.id LIMIT 3000", last)) {
    last = is.id; const k = fbKind(is); if (!k || String(is.text || '').trim().length < 12) continue;
    const old = (is.at || 0) < from, cat = old && k === 'problem' ? 'bad' : k, open = !old && FB.OPEN.includes(cat);
    const src = `📥 من محادثة على حساب الأكاديمية${is.code ? ` · ${is.code}` : ''}`, text = String(is.text).replace(PHONE_RE, '…').slice(0, 1500);
    const r = run('INSERT OR IGNORE INTO feedback(by,category,items,status,batch_id,to_coord,created_at,src,src_key) VALUES(NULL,?,?,?,?,0,?,?,?)', cat, JSON.stringify([{ kind: 'text', text }]), open ? 'open' : null, is.batch_id || null, is.at || Date.now(), src, `chat:${is.user_id}:${is.msg_id}`);
    if (r.changes) { n++; if (open) opened.push(Number(r.lastInsertRowid)); }
  }
  set('cust_fb_id', String(last));
  for (const id of opened) { try { await FB.alertOpen(one('SELECT * FROM feedback WHERE id=?', id)); } catch (e) { console.error('fb alert', e.message); } }
  return n;
}
async function readChats(deadline, maxChats) {
  let chats = 0, msgs = 0, issues = 0;
  for (const ch of all('SELECT * FROM tgc_chats WHERE top_id>read_id AND staff=0 ORDER BY last_at DESC LIMIT ?', maxChats)) {
    if (Date.now() > deadline) break; let ms;
    // the first time: its newest 300 messages (and when it started); after that, every new message
    try { if (!ch.read_id) { const r = await TU().firstRead(ch.user_id, 300); ms = r.msgs; if (r.first_at) { ch.first_at = r.first_at; run('UPDATE tgc_chats SET first_at=? WHERE user_id=?', r.first_at, ch.user_id); } } else ms = await TU().history(ch.user_id, ch.read_id, 500); }
    catch (e) { if (e.status === 429 || e.code === 'down' || e.code === 'login') { tgWait(e); break; } run('UPDATE tgc_chats SET read_id=top_id WHERE user_id=?', ch.user_id); continue; }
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
  const known = c.tg_user && one('SELECT phone FROM tgc_chats WHERE user_id=?', c.tg_user); if (!known && !c.phone) return false;
  if (noContact(c.tg_user, known ? known.phone : null) || (!known && EGY(c.phone))) return false; // v2.47.3 🇪🇬 never back in the contacts
  try { const np = nameParts(c), r = await TU().contactName({ user_id: known ? c.tg_user : null, phone: c.phone || null, first_name: np.first, last_name: np.last });
    run('UPDATE cust SET tg_named=?, tg_named_at=? WHERE id=?', want, Date.now(), c.id);
    const got = r && Number(r.user_id); if (got && !c.tg_user && !c.m_link && !one('SELECT 1 x FROM cust WHERE tg_user=? AND id<>?', got, c.id)) { run("UPDATE cust SET tg_user=?, tg_by='phone', tg_at=? WHERE id=?", got, Date.now(), c.id); log(c.id, 'link', null, got, null, 'phone'); }
    return true;
  } catch (e) { if (e.status === 429) throw e; return false; }
}
function renameSoon(cid) { const aid = D.aid(); setImmediate(() => D.withAcademy(aid, async () => { if (!await TU().ready()) return; await rename(get(cid)); }).catch(e => console.error('cust rename', e.message))); }
async function renameAll(deadline, max) { let n = 0;
  // v2.47.1 every linked student whose name is out of date (a new code or a new state), the latest chats first
  for (const c of all("SELECT c.*, t.phone ch_phone FROM cust c LEFT JOIN tgc_chats t ON t.user_id=c.tg_user WHERE c.code IS NOT NULL AND c.test=0 AND c.tg_user IS NOT NULL AND (t.user_id IS NOT NULL OR (c.tg_by IN ('phone','bot') AND c.phone IS NOT NULL)) AND c.tg_user NOT IN (SELECT user_id FROM tgc_drop) ORDER BY COALESCE(t.last_at,0) DESC, c.updated_at DESC")) {
    if (n >= max || Date.now() > deadline) break; if (c.tg_named === label(c) || noContact(c.tg_user, c.ch_phone)) continue;
    try { if (await rename(c)) n++; } catch (e) { tgWait(e); break; } await sleep(Number(process.env.VMX_TGC_GAP ?? 1200)); }
  // a student's other Telegram accounts: the same name
  for (const x of all('SELECT t2.user_id, t2.named, t2.cust_id, t.phone ch_phone FROM cust_tg2 t2 JOIN tgc_chats t ON t.user_id=t2.user_id ORDER BY t.last_at DESC')) {
    if (n >= max || Date.now() > deadline || setting('cust_tg_name') === '0') break; const c = get(x.cust_id); if (!c || !c.code || noContact(x.user_id, x.ch_phone)) continue;
    // «🩵 محمد KF226-014 (حساب 2)»: the same student, his second (third…) account
    const k = 1 + one('SELECT COUNT(*) n FROM cust_tg2 WHERE cust_id=? AND (at<(SELECT at FROM cust_tg2 WHERE user_id=?) OR (at=(SELECT at FROM cust_tg2 WHERE user_id=?) AND user_id<=?))', c.id, x.user_id, x.user_id, x.user_id).n, np = nameParts(c), last = np.last ? `${np.last} (حساب ${k})` : `(حساب ${k})`, want = `${np.first} ${last}`.trim();
    if (x.named === want) continue;
    try { await TU().contactName({ user_id: x.user_id, first_name: np.first, last_name: last }); run('UPDATE cust_tg2 SET named=? WHERE user_id=?', want, x.user_id); n++; } catch (e) { tgWait(e); if (e.status === 429) break; }
    await sleep(Number(process.env.VMX_TGC_GAP ?? 1200)); }
  // v2.47.3 👮 a leader who isn't a student we know (no Nerdio account / not linked): his chat still says he's our leader («👮 رنيم ليدر 2-2»)
  try { require('./leaders').ensure(); for (const l of all("SELECT l.id, l.name, l.tg_id, l.tg_named, l.phone, t.phone ch_phone, b.code bcode FROM leaders l JOIN tgc_chats t ON t.user_id=CAST(l.tg_id AS INTEGER) LEFT JOIN batches b ON b.id=l.batch_id WHERE l.active=1 AND COALESCE(l.kind,'leader')='leader' AND l.tg_id IS NOT NULL AND t.cust_id IS NULL AND NOT EXISTS (SELECT 1 FROM cust c WHERE c.tg_user=t.user_id) ORDER BY t.last_at DESC")) {
    if (n >= max || Date.now() > deadline || setting('cust_tg_name') === '0') break; const first = `👮 ${fname(l.name) || 'ليدر'}`.slice(0, 64), last = `ليدر${l.bcode ? ' ' + l.bcode : ''}`, want = `${first} ${last}`;
    if (l.tg_named === want || noContact(Number(l.tg_id), l.ch_phone || l.phone)) continue;
    try { await TU().contactName({ user_id: Number(l.tg_id), first_name: first, last_name: last }); run('UPDATE leaders SET tg_named=? WHERE id=?', want, l.id); n++; } catch (e) { tgWait(e); if (e.status === 429) break; }
    await sleep(Number(process.env.VMX_TGC_GAP ?? 1200)); } } catch (e) { if (!/no such/.test(e.message)) console.error('cust leaders names', e.message); }
  return n; }

/* ---------- v2.47.1 students not linked yet: the academy account adds his number as a contact («KF226-014 محمد») and Telegram
   says whose number it is. Nothing is sent to him and he isn't told. Spread over the day: a few every hour, 60 a day by default (the ones
   who paid most first), never during the nightly run; Telegram's «wait» stops it for as long as it asks. A number with no Telegram (or
   hidden) is taken out of the contacts at once and tried again after two months. ---------- */
async function phoneLink(deadline, max) {
  const out = { tried: 0, linked: 0 }; if (setting('cust_ph_on') === '0' || max <= 0) return out;
  const T = Date.now(), gap = Number(process.env.VMX_TGC_PH_GAP ?? 15000), named = setting('cust_tg_name') !== '0';
  for (const c of all(`SELECT * FROM cust WHERE (code IS NOT NULL OR (nerdio_id IS NOT NULL AND COALESCE(mods,0)>0)) AND tg_user IS NULL AND m_link=0 AND test=0 AND phone IS NOT NULL AND (ph_try IS NULL OR ph_try<?)
      ORDER BY (ph_try IS NOT NULL), (COALESCE(mods,0)+COALESCE(ly_mods,0)) DESC, COALESCE(last_paid_at,0) DESC, id LIMIT ?`, T - 60 * DAY, max)) {
    if (Date.now() > deadline) break; const w = waOf(c.phone); if (!w) { run('UPDATE cust SET ph_try=? WHERE id=?', T, c.id); continue; }
    let r = null;
    try { const np = nameParts(c), ph = w.replace(/^https:\/\/wa\.me\//, ''), f0 = (named ? np.first : (first(c.name) || c.code)) || first(c.name) || 'طالب'; r = await TU().contactName({ phone: ph, first_name: f0, last_name: (named ? np.last : '') || '', ...(noContact(null, ph) ? { keep: false } : {}) }); } // v2.47.3 🇪🇬 not left in the contacts · v2.50 a paying student with no code yet (no batch) is tried too
    catch (e) { if (e.status === 429) { out.wait = Number(e.wait) || 6 * 3600; tgWait({ status: 429, wait: out.wait }); break; } if (e.code === 'down' || e.code === 'login') break; }
    out.tried++; run('UPDATE cust SET ph_try=? WHERE id=?', Date.now(), c.id);
    const uid = r && Number(r.user_id);
    if (uid && !one('SELECT 1 x FROM cust WHERE tg_user=? AND id<>?', uid, c.id)) {
      run("UPDATE cust SET tg_user=?, tg_by='phone', tg_at=?, tg_named=?, tg_named_at=?, updated_at=? WHERE id=?", uid, Date.now(), named ? label(c) || null : null, Date.now(), Date.now(), c.id);
      log(c.id, 'link', null, uid, null, 'phone'); run('UPDATE tgc_chats SET cust_id=? WHERE user_id=?', c.id, uid); out.linked++; }
    // the number is another student's Telegram (two students, one phone): his name goes back to his own code
    else if (uid) { const o = one('SELECT * FROM cust WHERE tg_user=? AND id<>?', uid, c.id); if (o && named) try { await rename({ ...o, tg_named: null }); } catch { /* */ } }
    if (gap) await sleep(gap);
  }
  return out;
}

// v2.47.1 every 20 minutes, outside the nightly run, one at a time: the chats not read yet (until all are), their codes in the chat names, and a
// few students linked by their number. Slowly; when Telegram asks to wait, nothing touches the account until then.
const hrRun = new Map();
const tgWait = e => { if (e && e.status === 429) set('cust_tg_wait', String(Date.now() + (Number(e.wait) || 3600) * 1000)); };
function hourTick(T = Date.now()) {
  const aid = D.aid(); if (hrRun.get(aid) || running.get(aid) || inWindow(L.localHM(T))) return null;
  if (T < Number(setting('cust_tg_wait') || 0) || T - Number(setting('cust_hr_at') || 0) < 20 * 60e3) return null;
  set('cust_hr_at', String(T)); hrRun.set(aid, T);
  setImmediate(() => D.withAcademy(aid, async () => {
    if (!await TU().ready()) return; const dl = Date.now() + 12 * 60e3, out = { at: Date.now() };
    // v2.50.3 the newest chats first (who wrote since): the list itself was refreshed only at night, so a message during the day waited for the night
    //   («مستنيين رد», «⏰ متأخرين ومبيردوش», the hesitant, the problems all stayed a day behind). The newest 200 chats, then their new messages.
    if (setting('cust_day_read') !== '0') { try { out.list = await syncChats(Number(setting('cust_hr_list') || 200)); } catch (e) { tgWait(e); if (e && e.status === 429) return set('cust_hr', JSON.stringify(out)); }
      out.read = await readChats(dl, Number(setting('cust_hr_chats') || 80)); out.settled = settle(); out.linked = linkAll(); try { out.feedback = await toFeedback(); } catch (e) { console.error('cust feedback', e.message); } }
    if (Date.now() < Number(setting('cust_tg_wait') || 0)) return set('cust_hr', JSON.stringify(out));
    out.named = await renameAll(dl, Number(setting('cust_hr_names') || 25));
    try { out.links = await linkScan(dl, Number(setting('cust_lk_chats') || 40)); } catch (e) { tgWait(e); } // v2.47.3 once: links we sent before
    if (setting('cust_egy_day') !== L.dayStr() && Date.now() < dl) try { const r = await egyClean(dl); if (r) { out.egy = r; if (r.dropped >= (r.found - r.kept)) set('cust_egy_day', L.dayStr()); } } catch (e) { tgWait(e); console.error('cust egy', e.message); } // v2.47.3 🇪🇬
    try { if (Date.now() < dl) { out.members = await readMembers(dl, 6); out.mlink = memberLink(); } } catch (e) { console.error('cust members', e.message); } // v2.48
    try { if (Date.now() < dl && setting('cust_rs_on') !== '0') out.typed = await rescanTyped(dl, Number(setting('cust_rs_chats') || 40)); } catch (e) { tgWait(e); } // v2.48.0 once: a phone / code typed long ago
    try { out.nm = nameLink(); if ((out.nm && out.nm.sug) || (out.mlink && out.mlink.sug)) await nmNotify(); } catch (e) { console.error('cust name link', e.message); } // v2.47.3
    // linking by number: the day's count at most, a few each hour
    const max = Math.max(0, Math.min(300, Number(setting('cust_ph_max') || 60))), day = L.dayStr(), st = J(setting('cust_ph'), {}); // v2.47.2 up to 300 a day (all of them in two days); Telegram's «wait» still stops it
    if (st.day !== day) Object.assign(st, { day, n: 0, ok: 0 });
    if (setting('cust_ph_on') !== '0' && max && st.n < max && Date.now() < dl && Date.now() >= Number(setting('cust_tg_wait') || 0)) {
      const r = await phoneLink(dl, Math.min(max - st.n, Math.ceil(max / 54))); st.n += r.tried; st.ok += r.linked; if (r.wait) st.wait = Date.now() + r.wait * 1000; set('cust_ph', JSON.stringify(st)); out.by_phone = r; }
    set('cust_hr', JSON.stringify(out));
  }).catch(e => console.error('cust hour', e.message)).finally(() => hrRun.delete(aid)));
  return { started: true };
}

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
  ensure(); const aid = D.aid(); if (running.get(aid) || hrRun.get(aid)) return { running: true }; // v2.47.1 never two readings at once
  running.set(aid, Date.now()); set('cust_sync', JSON.stringify({ ...state(), running: true, started: Date.now() }));
  setImmediate(() => D.withAcademy(aid, () => syncAll(opts)).catch(e => { console.error('customers sync', e.message); D.withAcademy(aid, () => set('cust_sync', JSON.stringify({ ...state(), running: false, error: String(e.message).slice(0, 200), at: Date.now() }))); }).finally(() => running.delete(aid)));
  return { started: true };
}
// v2.47.3 installments follow how he pays: every 🚩 (not committed) is blocked on Nerdio (cash only), and one the SYSTEM blocked who isn't 🚩
// any more is let back. A person's block (the CS bot, the dashboard, Nerdio itself) is never undone here, and a 🚩 a person let back
// stays let back for a month. An account Nerdio refuses (deleted / not a student) isn't tried again for a week.
async function instAuto(T = Date.now()) {
  if (setting('cust_inst_auto') === '0') return null; const NX = require('./nerdiomcp'); if (!NX.connected()) return null; OR().ensure();
  // first time: whoever is blocked and 🚩 now was lined up on purpose — the system's
  if (!setting('v2473_inst')) { for (const c of all('SELECT * FROM cust WHERE inst_off=1 AND test=0 AND nerdio_id IS NOT NULL')) { const st = stateOf(c, T); if (st && st.pay === '🚩' && !st.gone)
    run('INSERT INTO stu_block(nerdio_id,name,blocked,by,at,ok,auto) VALUES(?,?,1,NULL,?,1,1) ON CONFLICT(nerdio_id) DO UPDATE SET auto=1, blocked=1, ok=1', c.nerdio_id, c.name, T); } set('v2473_inst', '1'); }
  const lock = [], open = [];
  for (const c of all('SELECT * FROM cust WHERE test=0 AND ban=0 AND nerdio_id IS NOT NULL')) { const st = stateOf(c, T); if (!st || st.test || st.gone) continue;
    const b = one('SELECT * FROM stu_block WHERE nerdio_id=?', c.nerdio_id);
    if (b && !b.ok && b.at > T - 7 * DAY && /غير موجود|مخصص للطلاب|not found|student/i.test(b.error || '')) continue;
    if (st.pay === '🚩' && !c.inst_off) { if (b && !b.auto && !b.blocked && b.by && b.at > T - 30 * DAY) continue; lock.push(c); }
    else if (st.pay !== '🚩' && c.inst_off && b && b.auto && b.blocked) open.push(c); }
  const out = { locked: 0, opened: 0, failed: 0 }, one_ = async (c, allowed) => { const r = await OR().setInstallments(null, [c.nerdio_id], allowed, true);
    if (r.done) { run('UPDATE cust SET inst_off=?, updated_at=? WHERE id=?', allowed ? 0 : 1, Date.now(), c.id); log(c.id, 'inst', allowed ? 1 : 0, allowed ? 0 : 1, null, 'auto'); out[allowed ? 'opened' : 'locked']++; } else out.failed++; }; // (their chat names follow with the others, slowly)
  for (const c of lock.slice(0, 150)) await one_(c, false);
  for (const c of open.slice(0, 150)) await one_(c, true);
  if (out.locked || out.opened) set('cust_inst_last', JSON.stringify({ ...out, at: T }));
  return out;
}
/* ---------- v2.47.3 🔗 الربط بالاسم: a chat nobody linked, matched to a student nobody linked, by what customer service named it
   («جمان اولي فيصل», «نور تانيه ام القري», «مسار تاني فيصل» = تمريض فيصل, an old code «UAQ2-246»), its username («wateenalmulhim»)
   and the module link we sent him (his batch). Sure (his name in the username / his full name, one on each side) → linked like by his
   number. Likely (his first name + his batch, one on each side) → a suggestion customer service confirms (✅ / ❌). Anything with two
   possible students is left alone. Nothing is sent to the student. ---------- */
const AR_SK = { 'ب': 'b', 'ت': 't', 'ث': 't', 'ج': 'j', 'ح': 'h', 'خ': 'k', 'د': 'd', 'ذ': 'd', 'ر': 'r', 'ز': 'z', 'س': 's', 'ش': 's', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'd', 'غ': 'j', 'ف': 'f', 'ق': 'k', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h', 'ة': '' };
// a name's consonants, the same for «جمان» and «Juman», «الملحم» and «almulhim» (vowels, ا و ي ع and «ال» left out)
const sk = w => { let x = String(w || '').toLowerCase().trim(); if (!x) return '';
  if (/[\u0600-\u06FF]/.test(x)) x = [...an(x).replace(/^ال(?=\S{3})/, '')].map(ch => AR_SK[ch] ?? '').join('');
  else x = x.replace(/[^a-z]/g, '').replace(/^(al|el)(?=[a-z]{4})/, '').replace(/sh/g, 's').replace(/th/g, 't').replace(/kh/g, 'k').replace(/gh/g, 'j').replace(/dh/g, 'd').replace(/ph/g, 'f').replace(/q|c/g, 'k').replace(/g/g, 'j').replace(/x/g, 'ks').replace(/[aeiouwy]/g, '');
  return x.replace(/(.)\1+/g, '$1').replace(/h$/, ''); };
const YEAR_W = [[/(تحضيري|تحضيرى|foundation)/i, 0], [/(^|\s)(اولي|اولى|الاولي|الاولى|first|1st)(?=\s|$)/i, 1], [/(^|\s)(تانيه|تانيه|ثانيه|تاني|ثاني|second|2nd)(?=\s|$)/i, 2], [/(^|\s)(تالته|ثالثه|تالت|ثالث|third|3rd)(?=\s|$)/i, 3], [/(^|\s)(رابعه|رابع|fourth|4th)(?=\s|$)/i, 4], [/(^|\s)(خامسه|خامس|fifth)(?=\s|$)/i, 5], [/(^|\s)(سادسه|سادس|sixth)(?=\s|$)/i, 6]];
const OLD_UNI = [[/^(uaq|uqu|uq)$/i, 'قري'], [/^(kf|kfu)$/i, 'فيصل'], [/^qnf$/i, 'قنفذه'], [/^mj$/i, 'مجمعه'], [/^(ks|ksau)$/i, 'حرس'], [/^amu$/i, 'معرفه']];
const NOISE = /^(ليدر|ليدره|مجاني|مجانى|فري|free|ريسيت|reset|ادمن|admin|تيم|team|جامعه|سنه|دفعه|دكتور|دكتوره|د|dr|ام|ان|في|من|و|مسار|تمريض|nurse|nursing|leader|ksa)$/i;
function parseChat(ch, bs) {
  let t = an(L.toEn(String(ch.name || ''))).replace(/[^\p{L}\p{N}\s-]/gu, ' '), nurse = /تمريض|nurs/i.test(t), year = null; const unis = new Set();
  if (/مسار\s*(ثاني|تاني)/.test(t)) { nurse = true; year = 1; unis.add('فيصل'); t = t.replace(/مسار\s*(ثاني|تاني)/, ' '); } // «مسار تاني فيصل» = تمريض فيصل (like a first year)
  for (const [re, w] of UNI_AKA) if (re.test(t)) unis.add(w); unis.delete('تمريض'); // (nursing is its own flag)
  if (year == null) for (const [re, y] of YEAR_W) if (re.test(t)) { year = y; break; }
  const oc = /\b([a-z]{1,4})\s*(\d{1,3})\s*-\s*\d{1,4}\b/i.exec(t); let bno = null;
  if (oc) { const pre = oc[1].toLowerCase(); for (const [re, w] of OLD_UNI) if (re.test(pre)) unis.add(w); const b = bs.find(x => String(x.batch_no || '').toLowerCase() === (pre + oc[2]).toLowerCase()); if (b) bno = b.id; }
  const skipW = new Set(['فيصل', 'القري', 'قري', 'القرى', 'المعرفه', 'معرفه', 'المجمعه', 'مجمعه', 'الحرس', 'حرس', 'القنفذه', 'قنفذه', 'ام']);
  const toks = t.replace(/\b[a-z]{1,4}\s*\d{1,3}\s*-\s*\d{1,4}\b/gi, ' ').split(/\s+/).filter(w => w && !/\d/.test(w) && !NOISE.test(w) && !skipW.has(w) && !YEAR_W.some(([re]) => re.test(' ' + w + ' ')) && w.length >= 2);
  // which of our batches: an old code with our batch number, else university + year (+ nursing), else the module link we sent
  let batches = bno ? [bno] : null;
  if (!batches && unis.size && year != null) { const xs = bs.filter(b => { const ut = uniTokens(b.uni); return [...unis].some(w => ut.includes(w) || ut.some(x => x.includes(w))) && ut.includes('تمريض') === nurse && Number(String(b.code).split('-')[1]) === year; }); if (xs.length) batches = xs.map(b => b.id); }
  if (!batches && ch.link_mod) { const m = one('SELECT batch_id FROM modules WHERE id=?', ch.link_mod); if (m && m.batch_id) batches = [m.batch_id]; }
  return { toks, first: toks[0] || null, batches, uname: ch.username ? sk(ch.username.replace(/\d+/g, '')) : '' };
}
const skM = new Map(), skc = w => { let v = skM.get(w); if (v === undefined) { v = sk(w); if (skM.size > 20000) skM.clear(); skM.set(w, v); } return v; };
const isAr = x => /[\u0600-\u06FF]/.test(x);
// the same name: the same letters in one script, the same consonants across scripts (3+ of them; 2 only where the batch says it's him)
const tokEq = (a, b, short) => { if (!a || !b) return false; if (isAr(a) && isAr(b)) return an(a).replace(/\s+/g, '').replace(/^ال/, '') === an(b).replace(/\s+/g, '').replace(/^ال/, '');
  if (!isAr(a) && !isAr(b) && a.toLowerCase() === b.toLowerCase()) return true; const x = skc(a), y = skc(b); return x === y && (x.length >= 3 || (!!short && x.length === 2 && isAr(a) !== isAr(b))); };
function nameLink(T = Date.now()) {
  ensure(); if (setting('cust_nm_on') === '0') return null; const bs = all(REG_B), out = { auto: 0, sug: 0 };
  const free = all('SELECT * FROM cust WHERE tg_user IS NULL AND test=0 AND ban=0 AND m_link=0 AND (nerdio_id IS NOT NULL OR reg_at IS NOT NULL)').filter(c => !goneC(c) && !isLeader(c))
    .map(c => { const toks = an(String(c.name || c.reg_name || '')).replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(w => w.length >= 2 && !/^(بن|ابن|bin|ibn|بنت|bint|al|el)$/i.test(w)); return { c, toks, first: fname(c.name || c.reg_name), sks: toks.map(skc).filter(x => x.length >= 2) }; });
  if (!free.length) return out; const no = new Set(all("SELECT user_id || ':' || cust_id k FROM cust_nm WHERE status IN ('no','sug')").map(x => x.k)), pending = new Set(all("SELECT user_id FROM cust_nm WHERE status='sug'").map(x => x.user_id));
  const sure = new Map(), likely = new Map(); // chat → [student]
  for (const ch of all("SELECT * FROM tgc_chats WHERE staff=0 AND cust_id IS NULL AND last_at>? AND NOT EXISTS (SELECT 1 FROM cust WHERE tg_user=tgc_chats.user_id) AND NOT EXISTS (SELECT 1 FROM cust_tg2 WHERE user_id=tgc_chats.user_id)", T - 400 * DAY)) {
    if (pending.has(ch.user_id)) continue; const p = parseChat(ch, bs); if (!p.first && !p.uname) continue; const S = [], Lk = [];
    for (const f of free) { if (no.has(ch.user_id + ':' + f.c.id)) continue; const inB = p.batches ? p.batches.includes(f.c.batch_id) : null; if (inB === false) continue;
      // his name in the username: 2 of his names in it, 6+ letters of them, one of 3+ («wateenalmulhim» = wateen + almulhim)
      const hit = p.uname.length >= 5 ? f.sks.filter(x => p.uname.includes(x)) : [], um = hit.length >= 2 && hit.join('').length >= 6 && hit.some(x => x.length >= 3);
      const fm = !!p.first && tokEq(p.first, f.first || f.toks[0], inB); if (!fm && !um) continue; const nm = fm ? p.toks.filter(w => f.toks.some(x => tokEq(w, x))).length : 0;
      if (um || (fm && nm >= 2)) S.push(f.c); else if (fm && inB) Lk.push(f.c); }
    if (S.length === 1) sure.set(ch.user_id, S[0]); else if (!S.length && Lk.length === 1) likely.set(ch.user_id, Lk[0]); }
  // one chat for one student: a student two chats point at is left alone (and a sure match wins over a likely one)
  const cnt = new Map(); for (const m of [sure, likely]) for (const c of m.values()) cnt.set(c.id, (cnt.get(c.id) || 0) + 1);
  for (const [uid, c] of sure) { if (cnt.get(c.id) !== 1) continue; if (linkChat(c, uid, 'name')) { run("INSERT OR IGNORE INTO cust_nm(user_id,cust_id,sure,why,status,at,done_at) VALUES(?,?,1,?,'auto',?,?)", uid, c.id, (one('SELECT name FROM tgc_chats WHERE user_id=?', uid) || {}).name || null, T, T); out.auto++; } }
  for (const [uid, c] of likely) { if (cnt.get(c.id) !== 1) continue; const r = run("INSERT OR IGNORE INTO cust_nm(user_id,cust_id,sure,why,status,at) VALUES(?,?,0,?,'sug',?)", uid, c.id, (one('SELECT name FROM tgc_chats WHERE user_id=?', uid) || {}).name || null, T); if (r.changes) out.sug++; }
  return out;
}
/* ---------- v2.48 👥 the people in the batch groups / channels (only read, each group once a day) ----------
   A student who never wrote to the academy account has no chat, but he's in his batch's group: his name there (+ the group's batch) finds him
   like a chat's name does: sure → linked (the account can write to him then) · likely → «🔗 الربط بالاسم» (and «📨 ابعتله يتأكد») */
function memEnsure() { D.cur().exec('CREATE TABLE IF NOT EXISTS tgc_members(chat_id INTEGER NOT NULL, user_id INTEGER NOT NULL, name TEXT, username TEXT, at INTEGER, PRIMARY KEY(chat_id, user_id)); CREATE INDEX IF NOT EXISTS tgc_members_u ON tgc_members(user_id);');
  for (const c of ['mem_day TEXT', 'mem_at INTEGER', 'mem_n INTEGER', 'mem_err TEXT']) { try { D.cur().exec('ALTER TABLE tgc_groups ADD COLUMN ' + c); } catch { /* there */ } } }
async function readMembers(deadline, max = 20) { ensure(); memEnsure(); if (setting('cust_mem_on') === '0') return null; const day = L.dayStr(); let groups = 0, people = 0;
  for (const g of all("SELECT * FROM tgc_groups WHERE batch_id IS NOT NULL AND COALESCE(mem_day,'')<>? ORDER BY COALESCE(mem_at,0) LIMIT ?", day, max)) { if (Date.now() > deadline || Date.now() < Number(setting('cust_tg_wait') || 0)) break;
    let ms; try { ms = await TU().members(g.chat_id); } catch (e) { if (e.status === 429) { tgWait(e); break; } if (e.code === 'down' || e.code === 'login') break; run('UPDATE tgc_groups SET mem_day=?, mem_at=?, mem_err=? WHERE chat_id=?', day, Date.now(), String(e.message).slice(0, 150), g.chat_id); continue; }
    const T = Date.now(); for (const m of ms) if (m && m.id) run('INSERT INTO tgc_members(chat_id,user_id,name,username,at) VALUES(?,?,?,?,?) ON CONFLICT(chat_id,user_id) DO UPDATE SET name=excluded.name, username=excluded.username, at=excluded.at', g.chat_id, m.id, m.name || null, m.username || null, T);
    run('DELETE FROM tgc_members WHERE chat_id=? AND at<?', g.chat_id, T); // the ones who left
    run('UPDATE tgc_groups SET mem_day=?, mem_at=?, mem_n=?, mem_err=NULL WHERE chat_id=?', day, T, ms.length, g.chat_id); groups++; people += ms.length; await sleep(Number(process.env.VMX_TGC_GAP ?? 1500)); }
  return { groups, people }; }
function memberLink(T = Date.now()) {
  ensure(); memEnsure(); if (setting('cust_nm_on') === '0' || setting('cust_mem_on') === '0') return null; const out = { auto: 0, sug: 0 };
  const staffTg = new Set(all('SELECT tg_id FROM users WHERE tg_id IS NOT NULL').map(x => String(x.tg_id)));
  const ppl = all(`SELECT m.user_id, MAX(m.name) name, MAX(m.username) username, g.batch_id, MAX(g.title) title FROM tgc_members m JOIN tgc_groups g ON g.chat_id=m.chat_id WHERE g.batch_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM cust WHERE tg_user=m.user_id) AND NOT EXISTS (SELECT 1 FROM cust_tg2 WHERE user_id=m.user_id) AND NOT EXISTS (SELECT 1 FROM tgc_chats WHERE user_id=m.user_id AND (staff=1 OR cust_id IS NOT NULL))
      GROUP BY m.user_id, g.batch_id`).filter(x => !staffTg.has(String(x.user_id)) && !isLeader({ tg_user: x.user_id }));
  if (!ppl.length) return out; const byU = new Map(); for (const x of ppl) { if (!byU.has(x.user_id)) byU.set(x.user_id, []); byU.get(x.user_id).push(x); }
  const free = all('SELECT * FROM cust WHERE tg_user IS NULL AND test=0 AND ban=0 AND m_link=0 AND (nerdio_id IS NOT NULL OR reg_at IS NOT NULL)').filter(c => !goneC(c) && !isLeader(c))
    .map(c => { const toks = an(String(c.name || c.reg_name || '')).replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(w => w.length >= 2 && !/^(بن|ابن|bin|ibn|بنت|bint|al|el)$/i.test(w)); return { c, toks, first: fname(c.name || c.reg_name), sks: toks.map(skc).filter(x => x.length >= 2) }; });
  const no = new Set(all("SELECT user_id || ':' || cust_id k FROM cust_nm WHERE status IN ('no','sug','ok','auto')").map(x => x.k)), pending = new Set(all("SELECT user_id FROM cust_nm WHERE status='sug'").map(x => x.user_id)), bs = all(REG_B);
  const sure = new Map(), likely = new Map(), why = new Map();
  for (const [uid, xs] of byU) { if (pending.has(uid)) continue; const bids = [...new Set(xs.map(x => x.batch_id))]; const p = parseChat({ name: xs[0].name, username: xs[0].username }, bs); if (!p.first && !p.uname) continue; const S = [], Lk = [];
    for (const f of free) { if (!bids.includes(f.c.batch_id) || no.has(uid + ':' + f.c.id)) continue; // only his group's batch
      const hit = p.uname.length >= 5 ? f.sks.filter(x => p.uname.includes(x)) : [], um = hit.length >= 2 && hit.join('').length >= 6 && hit.some(x => x.length >= 3);
      const fm = !!p.first && tokEq(p.first, f.first || f.toks[0], true); if (!fm && !um) continue; const nm = fm ? p.toks.filter(w => f.toks.some(x => tokEq(w, x))).length : 0;
      if (um || (fm && nm >= 2)) S.push(f.c); else if (fm) Lk.push(f.c); }
    why.set(uid, `👥 ${String(xs[0].name || xs[0].username || '').slice(0, 60)} · من «${String(xs[0].title || '').slice(0, 60)}»`);
    if (S.length === 1) sure.set(uid, S[0]); else if (!S.length && Lk.length === 1) likely.set(uid, Lk[0]); }
  const cnt = new Map(); for (const m of [sure, likely]) for (const c of m.values()) cnt.set(c.id, (cnt.get(c.id) || 0) + 1);
  for (const [uid, c] of sure) { if (cnt.get(c.id) !== 1) continue; if (linkChat(c, uid, 'group')) { run("INSERT OR IGNORE INTO cust_nm(user_id,cust_id,sure,why,status,at,done_at) VALUES(?,?,1,?,'auto',?,?)", uid, c.id, why.get(uid), T, T); out.auto++; } }
  for (const [uid, c] of likely) { if (cnt.get(c.id) !== 1) continue; const r = run("INSERT OR IGNORE INTO cust_nm(user_id,cust_id,sure,why,status,at) VALUES(?,?,0,?,'sug',?)", uid, c.id, why.get(uid), T); if (r.changes) out.sug++; }
  return out; }
function nmList(u) { ensure(); if (!['admin', 'cs', 'supervisor'].includes(u.role)) throw err('مش مسموح', 403); const sc = scopeIds(u);
  try { memEnsure(); } catch { /* */ } // v2.48 a member of a batch group has no chat: its name from the group
  return all("SELECT n.*, COALESCE(t.name, (SELECT MAX(name) FROM tgc_members WHERE user_id=n.user_id)) chat_name, COALESCE(t.username, (SELECT MAX(username) FROM tgc_members WHERE user_id=n.user_id)) username, c.code, c.name cname, c.batch_id, b.code bcode FROM cust_nm n LEFT JOIN tgc_chats t ON t.user_id=n.user_id JOIN cust c ON c.id=n.cust_id LEFT JOIN batches b ON b.id=c.batch_id WHERE n.status='sug' ORDER BY n.at DESC LIMIT 200")
    .filter(x => !sc || sc.includes(x.batch_id)).map(x => ({ id: x.id, user_id: x.user_id, chat_name: x.chat_name, username: x.username, cust: { id: x.cust_id, code: x.code, name: x.cname, batch: x.bcode, emo: (stateOf(get(x.cust_id)) || {}).emo || '' }, at: x.at, url: chatLink(x.user_id, x.username, null), q_at: x.q_at || null, sent_at: x.sent_at || null, reply: x.reply || null, res: x.res || null })); }
function nmDecide(u, id, yes) { ensure(); const x = one('SELECT * FROM cust_nm WHERE id=?', id); if (!x) throw err('الاقتراح مش موجود', 404); if (x.status !== 'sug') return { status: x.status, done: true };
  if (yes) { const o = one('SELECT id, code FROM cust WHERE (tg_user=? OR id=(SELECT cust_id FROM cust_tg2 WHERE user_id=?)) AND id<>?', x.user_id, x.user_id, x.cust_id); if (o) { run("UPDATE cust_nm SET status='no', by=?, done_at=? WHERE id=?", u.id, Date.now(), id); throw err(`المحادثة دي اتربطت بطالب تاني: ${o.code || ''}`.trim()); }
    setLink(u, x.cust_id, x.user_id, 'name'); }
  else mayEdit(u, get(x.cust_id));
  run('UPDATE cust_nm SET status=?, by=?, done_at=? WHERE id=?', yes ? 'ok' : 'no', u.id, Date.now(), id); return { status: yes ? 'ok' : 'no', card: card(x.cust_id) }; }
// the suggestions as buttons (customer service bot): who the chat looks like, ✅ it's him / ❌ it isn't
function nmKb(u) { const rows = []; for (const x of nmList(u).slice(0, 8)) { const who = `${x.cust.code || ''} ${x.cust.name || ''}`.trim();
    rows.push([x.username ? { text: `💬 ${String(x.chat_name || x.username).slice(0, 28)} ← ${cutU(who, 28)}`, url: `https://t.me/${x.username}` } : { text: `👤 ${String(x.chat_name || '').slice(0, 28)} ← ${cutU(who, 28)}`, callback_data: `cs:cu:${x.cust.id}` }]);
    rows.push([{ text: '✅ هو', callback_data: `cs:nm:y:${x.id}` }, { text: '❌ مش هو', callback_data: `cs:nm:n:${x.id}` }, x.sent_at ? { text: '📨 اتبعتله', callback_data: `cs:nm:i:${x.id}` } : x.q_at ? { text: '⏳ في الطابور', callback_data: `cs:nm:i:${x.id}` } : { text: '📨 ابعتله', callback_data: `cs:nm:s:${x.id}` }]); }
  if (rows.length) rows.push([{ text: '📨 ابعت للكل يتأكدوا (من حساب الأكاديمية)', callback_data: 'cs:nm:a:0' }]); // v2.48
  return rows; }
/* ---------- v2.48 «📨 ابعتلهم يتأكدوا»: a name-link suggestion confirmed by the student himself ----------
   The academy account sends him one short message (one every 1–2 minutes, 09:00–23:00, at most 60 a day); his answer is read with his chat:
   his phone or his code → linked by itself (✅) · «غلط / مش أنا» → ❌ (never suggested again) · anything else → stays for customer service */
const NM_MSG_DEF = 'السلام عليكم يا {name} 🌷 معاك فريق {academy}. حابين نتأكد من بياناتك: ممكن تبعتلنا رقم الموبايل اللي مسجل بيه على نيرديو أو كودك؟ علشان يوصلك كل جديد في مديولاتك. ولو الرسالة وصلتك بالغلط، قولنا ومتأسفين 🙏';
const CODE_IN = /\b[A-Z]{1,6}\d{1,4}-\d{1,4}\b/g, WRONG_RE = /((?<!مش\s)(?<!مو\s)غلط|مش [أا]نا|مو [أا]نا|ماعرفكم|wrong|not me)/i;
const codesIn = t => [...new Set((normCode(t).match(CODE_IN) || []))];
function nmEnsure() { ensure(); for (const c of ['q_at INTEGER', 'q_by INTEGER', 'reply TEXT', 'res TEXT']) { try { D.cur().exec('ALTER TABLE cust_nm ADD COLUMN ' + c); } catch { /* there */ } } }
const brandName = () => setting('file_brand') || setting('brand') || ((D.academy && D.academy(D.aid())) || {}).name || 'الأكاديمية';
function nmText(x) { const first = String(x.cname || '').trim().split(/\s+/)[0] || ''; return String(setting('cust_nm_msg') || NM_MSG_DEF).replace(/\{name\}/g, first).replace(/\{academy\}/g, brandName()).replace(/يا\s+🌷/, '🌷').replace(/\s{2,}/g, ' ').trim(); }
function nmAsk(u, ids) {
  nmEnsure(); if (!['admin', 'cs', 'supervisor'].includes(u.role)) throw err('مش مسموح', 403);
  const mine = new Set(nmList(u).map(x => x.id)), want = Array.isArray(ids) && ids.length ? ids.map(Number).filter(id => mine.has(id)) : [...mine]; let n = 0;
  for (const id of want) { const r = run("UPDATE cust_nm SET q_at=?, q_by=? WHERE id=? AND status='sug' AND sent_at IS NULL AND q_at IS NULL", Date.now(), u.id, id); n += r.changes || 0; }
  const left = (one("SELECT COUNT(*) n FROM cust_nm WHERE status='sug' AND q_at IS NOT NULL AND sent_at IS NULL") || {}).n || 0;
  if (n && D.audit) D.audit(u.id, 'cust_nm_ask', { n }); return { queued: n, waiting: left, minutes: Math.round(left * 1.5) }; }
async function nmSendTick(T = Date.now()) {
  nmEnsure(); if (setting('cust_nm_send') === '0') return 0; const hm = L.localHM(), day = L.dayStr(T);
  if (hm < (setting('cust_nm_from') || '09:00') || hm >= (setting('cust_nm_to') || '23:00') || T < Number(setting('cust_nm_next') || 0) || T < Number(setting('cust_nm_wait') || 0) || T < Number(setting('cust_tg_wait') || 0)) return 0;
  const sentToday = (one('SELECT COUNT(*) n FROM cust_nm WHERE sent_at>=?', L.dayStart ? L.dayStart(T) : Date.parse(day + 'T00:00:00')) || {}).n || 0;
  if (sentToday >= Number(setting('cust_nm_daily') || 60)) return 0;
  const x = one("SELECT n.*, c.name cname FROM cust_nm n JOIN cust c ON c.id=n.cust_id WHERE n.status='sug' AND n.q_at IS NOT NULL AND n.sent_at IS NULL ORDER BY n.q_at, n.id LIMIT 1"); if (!x) return 0;
  // linked meanwhile (his phone / someone pressed ✅): nothing to ask
  if (one('SELECT 1 x FROM cust WHERE id=? AND tg_user=?', x.cust_id, x.user_id)) { run("UPDATE cust_nm SET status='ok', done_at=?, res='linked' WHERE id=?", T, x.id); return 0; }
  set('cust_nm_next', String(T + (60 + Math.floor(Math.random() * 60)) * 1000));
  try { await TU().send(null, nmText(x), null, x.user_id); run('UPDATE cust_nm SET sent_at=? WHERE id=?', T, x.id); return 1; }
  catch (e) { if (e.code === 'down' || e.code === 'login') { set('cust_nm_next', String(T + 10 * 60e3)); return 0; }
    if (e.status === 429 || e.code === 'flood') { set('cust_nm_wait', String(T + (Number(e.wait) || 3600) * 1000)); return 0; }
    if (e.code === 'peer_flood') { set('cust_nm_wait', String(T + 24 * 3600e3)); return 0; }
    run('UPDATE cust_nm SET sent_at=?, res=? WHERE id=?', T, 'fail', x.id); run('UPDATE cust_nm SET reply=? WHERE id=?', 'ماوصلتلوش: ' + String(e.message).slice(0, 150), x.id); return 0; } }
// his answer (with the chat's new messages): linked by his phone / code (above) → ✅ · «غلط» → ❌ · linked to another student → ❌
function nmAnswered(uid, msgs) {
  const xs = all("SELECT * FROM cust_nm WHERE user_id=? AND status='sug' AND sent_at IS NOT NULL", uid); if (!xs.length) return 0; let n = 0;
  for (const x of xs) {
    const after = msgs.filter(m => !m.out && m.at >= x.sent_at), txt = after.map(m => String(m.text || '')).join(' ').trim(), linked = one('SELECT cust_id FROM tgc_chats WHERE user_id=?', uid) || {};
    if (txt) run('UPDATE cust_nm SET reply=? WHERE id=?', txt.slice(0, 300), x.id);
    if (linked.cust_id === x.cust_id || one('SELECT 1 x FROM cust WHERE id=? AND tg_user=?', x.cust_id, uid)) { run("UPDATE cust_nm SET status='ok', done_at=?, res='confirmed' WHERE id=?", Date.now(), x.id); n++; continue; }
    if (linked.cust_id) { run("UPDATE cust_nm SET status='no', done_at=?, res='other' WHERE id=?", Date.now(), x.id); n++; continue; }
    if (txt && WRONG_RE.test(txt) && !codesIn(txt).length) { run("UPDATE cust_nm SET status='no', done_at=?, res='wrong' WHERE id=?", Date.now(), x.id); n++; }
  }
  return n; }
// new suggestions → customer service is told (at most every 6 hours), with the first ones as buttons
async function nmNotify(T = Date.now()) { const n = (one("SELECT COUNT(*) n FROM cust_nm WHERE status='sug'") || {}).n || 0; if (!n || T - Number(setting('cust_nm_told') || 0) < 6 * H) return 0;
  const CSB = require('./csbot'); if (!CSB.botOf || !CSB.botOf(D.aid()).token) return 0; let sent = 0;
  for (const us of [all("SELECT * FROM users WHERE role='cs' AND active=1 AND tg_id IS NOT NULL"), all("SELECT * FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL ORDER BY id LIMIT 1")].find(x => x.length) || []) {
    try { await CSB.tg('sendMessage', { chat_id: us.tg_id, text: `🔗 الربط بالاسم: فيه ${n} محادثة على حساب الأكاديمية شكلها طالب مش مربوط (الاسم والسنة والجامعة شبهه).\nاتأكد من كل واحد: ✅ هو / ❌ مش هو.\n(اللي متأكدين منه اتربط لوحده؛ واللي فيه أكتر من طالب شبهه مش بيتقترح)`, reply_markup: { inline_keyboard: nmKb(us) } }); sent++; } catch (e) { console.error('nm notify', e.message); } }
  if (sent) set('cust_nm_told', String(T)); return sent; }
// v2.47.3 the student behind a feedback taken from his chat («chat:<his Telegram id>:<message>»): his name / code, and his chat for the team
function fbStudent(srcKey, u) { const m = /^chat:(\d+):/.exec(String(srcKey || '')); if (!m) return null; ensure(); const uid = Number(m[1]), ch = one('SELECT * FROM tgc_chats WHERE user_id=?', uid), c = custOfUser(uid);
  const team = !!u && ['admin', 'cs', 'supervisor'].includes(u.role);
  return { user_id: uid, cust_id: team && c ? c.id : null, code: c ? c.code : null, name: (c && c.name) || (ch && ch.name) || null, chat_name: ch ? ch.name : null, emo: c ? (stateOf(c) || {}).emo || '' : '',
    url: team ? chatLink(uid, ch && ch.username, phoneOk(u) ? tgPhone(c, ch, uid) : null) : (ch && ch.username ? `https://t.me/${ch.username}` : null) }; }
// v2.47.3 🤔 the hesitant, in two groups so the message fits what stopped them: 🔗 got a module's subscription link and didn't subscribe ·
// 💰 asked what it costs / how to pay (never got a link) and didn't subscribe. Someone in both is 🔗. The last 45 days; he leaves once he
// subscribes (to that module when we know it). A student already subscribed asking about his own installment isn't hesitant. Never a
// leader, a ⛔, a test account or one gone from Nerdio.
const HES_L = { link: '🔗 خد لينك الاشتراك وما اشتركش', price: '💰 سأل على السعر وما اشتركش' };
const custOfUser = uid => one('SELECT * FROM cust WHERE tg_user=?', uid) || one('SELECT c.* FROM cust c JOIN cust_tg2 t ON t.cust_id=c.id WHERE t.user_id=?', uid) || one('SELECT c.* FROM cust c JOIN tgc_chats t ON t.cust_id=c.id WHERE t.user_id=?', uid);
function hesitant(u, kind, f = {}, T = Date.now()) {
  ensure(); const since = T - 45 * DAY, out = [], clean = t => require('./clean').cleanTitle(t || ''), sc = u ? scopeIds(u) : null, bset = f.batches && f.batches.length ? new Set(f.batches.map(Number)) : null;
  for (const ch of all('SELECT * FROM tgc_chats WHERE staff=0 AND ((link_at>? AND link_at<?) OR (price_at>? AND price_at<?)) ORDER BY COALESCE(link_at, price_at) DESC', since, T - (f.fresh || 0), since, T - (f.fresh || 0))) {
    const k = ch.link_at && ch.link_at > since ? 'link' : 'price'; if (kind && k !== kind) continue;
    const at = k === 'link' ? ch.link_at : ch.price_at, c = custOfUser(ch.user_id); if (c && (c.ban || c.test || goneC(c) || isLeader(c))) continue;
    const m = k === 'link' && ch.link_mod ? one('SELECT id, name, batch_id, nerdio_course_id FROM modules WHERE id=?', ch.link_mod) : null, cs = c ? J(c.courses, []) : [];
    const subd = c && (m && m.nerdio_course_id ? cs.some(e => e.c === m.nerdio_course_id && !unpaidX(e)) : cs.some(e => !unpaidX(e) && (e.a || 0) >= at - 2 * DAY) || ((k === 'price' || !m) && (stateOf(c, T) || {}).subscribed)); // v2.51 a link to no known module: subscribed now = not hesitant
    if (subd) continue; const bid = (c && c.batch_id) || (m && m.batch_id) || null;
    if (sc && !(bid && sc.includes(bid))) continue; if (bset && !(bid && bset.has(bid))) continue;
    const q = k === 'price' || ch.price_at ? one("SELECT text FROM tgc_issues WHERE user_id=? AND cat='inquiry' ORDER BY at DESC LIMIT 1", ch.user_id) : null;
    out.push({ user_id: ch.user_id, kind: k, at, name: (c && c.name) || ch.name || '', chat_name: ch.name || null, username: ch.username || null, batch_id: bid, module: m ? clean(m.name) : null, also_price: k === 'link' && !!ch.price_at,
      asked: q ? String(q.text || '').replace(PHONE_RE, '…').slice(0, 160) : null, cust: c ? { id: c.id, code: c.code, emo: (stateOf(c, T) || {}).emo || '' } : null,
      url: chatLink(ch.user_id, ch.username, phoneOk(u) ? tgPhone(c, ch, ch.user_id) : null) }); }
  return out; }
function hesCounts(u) { const r = hesitant(u); return { link: r.filter(x => x.kind === 'link').length, price: r.filter(x => x.kind === 'price').length }; }
async function syncAll(opts = {}) {
  ensure(); const t0 = Date.now(), out = { at: t0 }, night = !opts.day, deadline = t0 + (opts.budget || (night ? 150 : 20) * 60e3);
  try { Object.assign(out, await syncStudents()); } catch (e) { out.nerdio_error = String(e.message).slice(0, 160); }
  let codes = 0; for (const c of all('SELECT * FROM cust WHERE code IS NULL AND batch_id IS NOT NULL ORDER BY COALESCE(joined, created_at), id')) if (assignCode(c, null, 'auto')) codes++; out.codes = codes;
  if (!out.nerdio_error) try { const r = await instAuto(); if (r) out.inst = r; } catch (e) { console.error('cust inst', e.message); } // v2.47.3
  if (await TU().ready()) {
    try { Object.assign(out, await syncChats()); out.linked = linkAll();
      Object.assign(out, { read: await readChats(deadline, Number(setting('cust_hist_chats') || (night ? 800 : 150))) }); out.settled = settle(); out.linked += linkAll();
      try { out.feedback = await toFeedback(); } catch (e) { console.error('cust feedback', e.message); } // v2.47.1
      out.groups_read = await readGroups(deadline); try { out.members = await readMembers(deadline, 40); out.mlink = memberLink(); } catch (e) { console.error('cust members', e.message); } // v2.48
      out.named = await renameAll(deadline, Number(setting('cust_name_max') || (night ? 200 : 60)));
      out.ai = await aiPass().catch(e => { console.error('cust ai', e.message); return 0; });
    } catch (e) { out.tg_error = String(e.message).slice(0, 160); }
  } else out.tg = 'not_ready';
  try { outcomes(); } catch (e) { console.error('cust outcomes', e.message); }
  out.ms = Date.now() - t0; out.running = false; set('cust_sync', JSON.stringify(out));
  // v2.47.1 the recommendations wait for the first full night (the first short run reads only part of the chats)
  if (night && !out.tg_error) set('cust_full_at', Date.now());
  return out;
}
const addHM = (hm, min) => { const [h, m] = String(hm).split(':').map(Number), t = Math.min(23 * 60 + 59, h * 60 + m + min); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
const inWindow = hm => { const f = setting('cust_sync_from') || '02:00', t = setting('cust_sync_to') || '06:00'; return f <= t ? hm >= f && hm < t : hm >= f || hm < t; };
async function tick() {
  ensure(); if (setting('cust_on') === '0') return; const hm = L.localHM(), day = L.dayStr();
  if (!setting('cust_sync_day')) { set('cust_sync_day', 'first'); kick({ day: true }); } // the first time: a short run right away (the rest at night)
  else if (inWindow(hm) && setting('cust_sync_day') !== day && !hrRun.get(D.aid())) { set('cust_sync_day', day); kick(); }
  try { hourTick(); } catch (e) { console.error('cust hour', e.message); }
  try { await nmSendTick(); } catch (e) { console.error('cust nm send', e.message); } // v2.48 «📨 ابعتلهم يتأكدوا»: one message at a time // v2.47.1 every 20 minutes: the chats not read yet, codes in names, a few linked by number
  // v2.47.1 the morning recommendations go out from their time to 3 hours after it (never at night), after a full night's reading
  // v2.47.2 and a second round at night: only what's new since the morning
  const rt = setting('cust_rec_time') || '09:30', rt2 = setting('cust_rec_time2') || '21:00', ok = setting('cust_rec_on') !== '0' && setting('cust_full_at') && !running.get(D.aid()) && !recBusy.has(D.aid());
  const due = [];
  if (ok && hm >= rt && hm < addHM(rt, 180) && setting('cust_rec_day') !== day) { set('cust_rec_day', day); due.push(1); }
  if (ok && setting('cust_rec2_on') !== '0' && rt2 > rt && hm >= rt2 && hm < addHM(rt2, 180) && setting('cust_rec_day2') !== day) { set('cust_rec_day2', day); due.push(2); }
  // in the background (his last messages are looked at again first): the other jobs don't wait; the morning before the night
  if (due.length) { const aid = D.aid(); setImmediate(() => D.withAcademy(aid, async () => { for (const rd of due) { try { await recsRound(rd); } catch (e) { console.error('cust recs ' + rd, e.message); } } }).catch(e => console.error('cust recs', e.message))); }
  // v2.47.3 the weekly reports (Sunday from 10:00): the recommendations' results · leaders who have it free and don't send · and each day the
  // modules starting soon (who hasn't subscribed yet, a message ready)
  const wk = L.weekStr ? L.weekStr() : day, sun = new Intl.DateTimeFormat('en-US', { timeZone: L.TZ, weekday: 'short' }).format(new Date()) === 'Sun';
  if (sun && hm >= '10:00' && hm < '20:00' && setting('cust_week') !== wk && !running.get(D.aid())) { set('cust_week', wk); const aid = D.aid();
    setImmediate(() => D.withAcademy(aid, async () => { try { await weeklyRecs(); } catch (e) { console.error('cust week recs', e.message); } try { await leadersIdle(); } catch (e) { console.error('cust week leaders', e.message); } }).catch(() => {})); }
  if (hm >= '10:00' && hm < '20:00' && setting('cust_next_day') !== day) { set('cust_next_day', day); const aid = D.aid(); setImmediate(() => D.withAcademy(aid, () => nextTell()).catch(e => console.error('cust next', e.message))); }
}
// to the admin(s) on the team bot
async function toAdmins(text) { const B = require('./bot'); let n = 0; for (const a of all("SELECT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL")) { try { await B.send(a.tg_id, text); n++; } catch { /* */ } } if (!n && B.sendAdmin) try { await B.sendAdmin(text); n = 1; } catch { /* */ } return n; }
// v2.47.3 📈 the recommendations of the last 7 days: how many, done, answered, subscribed — by kind and by person
function recsWeek(T = Date.now()) { ensure(); const from = L.dayStr(T - 7 * DAY), to = L.dayStr(T - DAY);
  const rs = all("SELECT r.kind, r.status, r.outcome, r.owner_id, u.name owner FROM cust_recs r LEFT JOIN users u ON u.id=r.owner_id WHERE r.day>=? AND r.day<=?", from, to), c = f => rs.filter(f).length;
  const sum = xs => ({ n: xs.length, done: xs.filter(r => r.status === 'done').length, wrong: xs.filter(r => r.status === 'wrong').length, replied: xs.filter(r => r.outcome === 'replied' || r.outcome === 'subscribed').length, subscribed: xs.filter(r => r.outcome === 'subscribed').length });
  const by = k => Object.entries(rs.reduce((a, r) => ((a[r[k] || '—'] ||= []).push(r), a), {})).map(([key, xs]) => ({ key, ...sum(xs) })).sort((a, b) => b.n - a.n);
  return { from, to, ...sum(rs), kinds: by('kind').map(x => ({ ...x, label: REC_L[x.key] || x.key })), people: by('owner'), skipped: c(r => r.status === 'skip') }; }
async function weeklyRecs() { const w = recsWeek(); if (!w.n) return 0;
  const t = `📈 الترشيحات الأسبوع اللي فات (${w.from} → ${w.to})\n${w.n} ترشيح · اتعمل ${w.done} · ردّوا ${w.replied} · اشتركوا ${w.subscribed}${w.wrong ? ` · ❌ غلط ${w.wrong}` : ''}${w.skipped ? ` · اتخطى ${w.skipped}` : ''}\n\nحسب النوع:\n${w.kinds.map(k => `• ${k.label}: ${k.n} · اتعمل ${k.done} · ردّوا ${k.replied} · اشتركوا ${k.subscribed}`).join('\n')}\n\nحسب الشخص:\n${w.people.map(p => `• ${p.key}: ${p.n} · اتعمل ${p.done} · اشتركوا ${p.subscribed}`).join('\n')}`;
  return toAdmins(t.slice(0, 3900)); }
// v2.47.3 👮 our leaders who aren't doing their part (no file for 30 days / never linked the leaders bot), the ones who have it free first
function leadersIdleList() { ensure(); let a = {}; try { a = require('./leaders').assess(30); } catch { return []; } const out = [];
  for (const b of Object.values(a)) for (const x of b.leaders || []) { if (!['none', 'unlinked'].includes(x.k)) continue; const l = one("SELECT * FROM leaders WHERE id=? AND active=1 AND COALESCE(kind,'leader')='leader'", x.id); if (!l) continue;
    const c = (l.tg_id && one('SELECT * FROM cust WHERE tg_user=?', Number(l.tg_id))) || (tail(l.phone) && one('SELECT * FROM cust WHERE phone_t=?', tail(l.phone))) || null, st = c ? stateOf(c) : null;
    out.push({ id: l.id, name: l.name, batch: b.code, k: x.k, label: x.label, why: (x.why || []).join('، '), free: st ? st.sub === '🎁' : null, paying: st ? ['🩵', '🚀'].includes(st.sub) : null, code: c ? c.code : null }); }
  return out.sort((p, q) => (q.free === true) - (p.free === true)); }
async function leadersIdle() { const xs = leadersIdleList(); if (!xs.length) return 0; const free = xs.filter(x => x.free);
  const t = `👮 ليدرز مش بيبعتوا (آخر 30 يوم): ${xs.length}${free.length ? ` · منهم ${free.length} واخدين المديول مجانًا` : ''}\n\n${xs.map(x => `• ${x.name} · دفعة ${x.batch} · ${x.label}${x.why ? `: ${x.why}` : ''}${x.free ? ' · 🎁 مجاني على نيرديو' : x.paying ? ' · بيدفع' : ''}`).join('\n')}\n\nالقرار ليك: يكمّل ولا يتغيّر.`;
  return toAdmins(t.slice(0, 3900)); }
// v2.47.3 📅 a module starting in the next 7 days: who paid an earlier module of the batch and isn't in this one yet — the admin is told
// once a module (one message, the list in «👥 العملاء ← 📅 المديول الجاي» with a message ready to send, the module's link in it)
function nextList(u, T = Date.now()) { ensure(); const out = [], today = L.dayStr(T), sc = u ? scopeIds(u) : null;
  for (const m of all("SELECT m.*, b.code bcode FROM modules m JOIN batches b ON b.id=m.batch_id WHERE b.active=1 AND m.nerdio_course_id IS NOT NULL AND m.start_date>=? AND m.start_date<=? ORDER BY m.start_date", today, L.dayStr(T + 14 * DAY))) {
    if (sc && !sc.includes(m.batch_id)) continue; const prev = new Set(all("SELECT nerdio_course_id c FROM modules WHERE batch_id=? AND id<>? AND nerdio_course_id IS NOT NULL AND (start_date IS NULL OR start_date<?)", m.batch_id, m.id, m.start_date).map(x => x.c));
    const xs = all('SELECT * FROM cust WHERE batch_id=? AND test=0 AND ban=0', m.batch_id).filter(c => { if (goneC(c) || isLeader(c)) return false; const cs = J(c.courses, []);
      return !cs.some(e => e.c === m.nerdio_course_id && !unpaidX(e)) && cs.some(e => prev.has(e.c) && !e.f && e.p > 0); });
    out.push({ id: m.id, name: require('./clean').cleanTitle(m.name), code: m.code, batch: m.bcode, batch_id: m.batch_id, start: m.start_date, link: m.share_link || null, n: xs.length,
      students: xs.map(c => ({ id: c.id, code: c.code, name: c.name, emo: (stateOf(c, T) || {}).emo || '', tg: !!c.tg_user })) }); }
  return out; }
const NEXT_MSG = 'السلام عليكم يا {name}، مديول {module} هيبدأ يوم {start} إن شاء الله، وحبينا نبلغ حضرتك بدري.\nلينك الاشتراك: {link}\nلو محتاج أي مساعدة إحنا موجودين.';
async function nextTell(T = Date.now()) { const told = J(setting('cust_next_told'), {}), xs = nextList(null, T).filter(m => m.n && m.start <= L.dayStr(T + 7 * DAY) && !told[m.id]); if (!xs.length) return 0;
  for (const m of xs) told[m.id] = T; set('cust_next_told', JSON.stringify(told));
  return toAdmins(`📅 مديولات قربت تبدأ ولسه فيه طلبة ما اشتركوش (كانوا مشتركين في اللي قبلها):\n${xs.map(m => `• ${m.name} · دفعة ${m.batch} · بيبدأ ${m.start}: ${m.n} طالب${m.link ? '' : ' (لسه مالوش لينك مشاركة)'}`).join('\n')}\n\nالقايمة والرسالة جاهزة في الداشبورد ← 👥 العملاء ← 📅 المديول الجاي، وإنت تدوس إرسال.`); }

/* ================= v2.47.1 a new school year: every batch number goes up a year with its students ================= */
// A student's code is his for life (KF224-031). The number (KF224) is his class: it sits on «1-3 تالتة» this year and on «1-4 رابعة» next
// year. «🎓 سنة دراسية جديدة» moves every number up a year in its university, the lowest year gets a new number (KF227 → KF228), the top
// one leaves (its students keep their codes, with no batch). The admin sees it first and can change any number before confirming.
const lvl = code => { const m = /-(\d+)$/.exec(String(code || '')); return m ? Number(m[1]) : 0; };
const bump = no => { const m = /^([A-Z]+)(\d+)$/.exec(String(no || '')); return m ? m[1] + String(Number(m[2]) + 1).padStart(m[2].length, '0') : ''; };
const cohortOf = code => (code && code.includes('-') ? code.slice(0, code.lastIndexOf('-')) : null);
function yearPlan() {
  ensure(); const bs = all('SELECT b.id, b.code, b.batch_no, b.university_id, un.name uni FROM batches b JOIN universities un ON un.id=b.university_id WHERE b.active=1 AND COALESCE(un.test,0)=0'), byU = new Map();
  for (const b of bs) { if (!byU.has(b.university_id)) byU.set(b.university_id, []); byU.get(b.university_id).push(b); }
  const rows = [];
  for (const xs of byU.values()) { xs.sort((a, b) => lvl(a.code) - lvl(b.code) || a.id - b.id);
    xs.forEach((b, i) => rows.push({ id: b.id, code: b.code, uni: b.uni, now: b.batch_no || '', next: i === 0 ? bump(b.batch_no) : (xs[i - 1].batch_no || ''), students: one('SELECT COUNT(*) n FROM cust WHERE batch_id=?', b.id).n })); }
  rows.sort((a, b) => a.uni.localeCompare(b.uni, 'ar') || lvl(a.code) - lvl(b.code));
  const nexts = new Set(rows.map(r => r.next).filter(Boolean)), gone = rows.filter(r => r.now && !nexts.has(r.now)).map(r => ({ no: r.now, code: r.code, uni: r.uni, students: r.students }));
  return { rows, gone, last: Number(setting('cust_year_at') || 0) || null };
}
function newYear(u, rows) {
  ensure(); const bs = all('SELECT b.id, b.code, b.batch_no FROM batches b JOIN universities un ON un.id=b.university_id WHERE b.active=1 AND COALESCE(un.test,0)=0'), want = new Map();
  for (const r of Array.isArray(rows) ? rows : []) { const b = bs.find(x => x.id === Number(r.id)); if (!b) continue; const v = normNo(r.batch_no);
    if (v && !BN_RE.test(v)) throw err(`رقم ${b.code}: حروف إنجليزي وأرقام بس، يبدأ بحرف`); want.set(b.id, v); }
  if (!want.size) throw err('مفيش أرقام');
  const oldNo = new Map(bs.map(b => [b.id, b.batch_no || ''])), newNo = new Map(bs.map(b => [b.id, want.has(b.id) ? want.get(b.id) : (b.batch_no || '')])), seen = new Set();
  for (const no of newNo.values()) if (no) { if (seen.has(no)) throw err(`الرقم ${no} متحط على دفعتين`); seen.add(no); }
  const rowOf = new Map([...newNo].filter(([, no]) => no).map(([id, no]) => [no, id])), known = new Set([...oldNo.values()].filter(Boolean)), T = Date.now();
  return D.tx(() => {
    for (const [id, no] of newNo) run('UPDATE batches SET batch_no=NULL WHERE id=?', id);
    for (const [id, no] of newNo) if (no) run('UPDATE batches SET batch_no=? WHERE id=?', no, id);
    // every student goes with his class: his code says it (a code typed by hand that isn't a class: his batch's number)
    let moved = 0, left = 0;
    for (const c of all('SELECT id, code, batch_id FROM cust')) {
      const pre = cohortOf(c.code), coh = pre && known.has(pre) ? pre : (c.batch_id ? oldNo.get(c.batch_id) : null); if (!coh) continue;
      const nb = rowOf.get(coh) || null; if (nb === c.batch_id) continue;
      run('UPDATE cust SET batch_id=?, updated_at=? WHERE id=?', nb, T, c.id); log(c.id, 'batch', c.batch_id, nb, u.id, 'year'); if (nb) moved++; else left++;
    }
    set('cust_year_at', T); return { moved, left, plan: yearPlan() };
  });
}
// the bell: Nerdio already shows a class in the next year (KF224's students subscribing in «1-4») → time for a new school year
let yh = { at: 0, aid: 0, v: null };
function yearHint(fresh) {
  if (!fresh && yh.aid === D.aid() && Date.now() - yh.at < 30 * 60e3) return yh.v; let v = null;
  try { ensure(); const ya = Number(setting('cust_year_at') || 0);
    if (!ya || Date.now() - ya > 200 * DAY) { const bs = all("SELECT b.id, b.code, b.batch_no, b.university_id FROM batches b JOIN universities un ON un.id=b.university_id WHERE b.active=1 AND COALESCE(un.test,0)=0 AND b.batch_no IS NOT NULL AND b.batch_no<>''");
      for (const b of bs) { const prev = bs.filter(x => x.university_id === b.university_id && lvl(x.code) < lvl(b.code)).sort((a, c) => lvl(c.code) - lvl(a.code))[0]; if (!prev) continue;
        const tot = one('SELECT COUNT(*) n FROM cust WHERE batch_id=? AND code IS NOT NULL', b.id).n, up = one("SELECT COUNT(*) n FROM cust WHERE batch_id=? AND m_code=0 AND code LIKE ?", b.id, prev.batch_no + '-%').n;
        if (up >= 15 && up >= tot * 0.25) { v = { batch: b.code, no: prev.batch_no, n: up }; break; } } }
  } catch { /* */ }
  yh = { at: Date.now(), aid: D.aid(), v }; return v;
}

/* ================= recommendations (information: the owner decides) ================= */
// v2.47.3 sales recommendations never go to our leaders
const SALES = new Set(['asked', 'price', 'link', 'not_renewed', 'loyal_next']);
const REC_L = { price: '💰 سأل على السعر وما اشتركش', link: '🔗 خد اللينك وما اشتركش', fixed: '✅ مشكلته اتحلت: قوله', unanswered: '💬 مستني رد', problem: '🛠 مشكلة لسه مفتوحة', complaint: '⚠️ شكوى لسه مفتوحة', asked: '❓ سأل وما اشتركش', not_renewed: '🔁 ما جددش', overdue: '💳 عليه أقساط متأخرة', after_complaint: '🤝 متابعة بعد شكوى', loyal_next: '⭐ عميل دائم قبل المديول الجاي' };
const MSG = {
  unanswered: 'السلام عليكم يا {n}، معاك فريق {a}. نعتذر عن التأخير في الرد على حضرتك. إزاي نقدر نساعدك؟',
  problem: 'السلام عليكم يا {n}، معاك فريق {a}. حبينا نطمّن إن المشكلة اللي كلمتنا عنها اتحلت. لو لسه موجودة إحنا في الخدمة.',
  complaint: 'السلام عليكم يا {n}، معاك فريق {a}. وصلتنا ملاحظة حضرتك وبنهتم بيها جدًا. ممكن تحكيلنا التفاصيل علشان نحلها؟',
  asked: 'السلام عليكم يا {n}، معاك فريق {a}. حبينا نتابع مع حضرتك بخصوص استفسارك. لو محتاج أي تفاصيل عن الاشتراك إحنا موجودين.',
  not_renewed: 'السلام عليكم يا {n}، معاك فريق {a}. حضرتك كنت معانا في المديولات اللي فاتت، ونحب نطمّن هل فيه حاجة نقدر نساعدك فيها علشان تكمل معانا؟',
  overdue: 'السلام عليكم يا {n}، معاك فريق {a}. نحب نفكّر حضرتك بالقسط المتأخر. لو فيه أي استفسار بخصوص الدفع إحنا في الخدمة.',
  after_complaint: 'السلام عليكم يا {n}، معاك فريق {a}. حبينا نطمّن إن حضرتك راضي عن حل المشكلة اللي كلمتنا عنها.',
  loyal_next: 'السلام عليكم يا {n}، معاك فريق {a}. شكرًا إنك معانا من بدري. المديول الجاي قرّب، وحبينا نبلغ حضرتك أول بأول.',
  price: 'السلام عليكم يا {n}، معاك فريق {a}. حضرتك سألت عن الاشتراك، وحبينا نوضّح لحضرتك السعر وطرق الدفع المتاحة. لو عندك أي سؤال إحنا موجودين.',
  link: 'السلام عليكم يا {n}، معاك فريق {a}. بعتنا لحضرتك لينك الاشتراك، وحبينا نطمّن إنه اشتغل معاك. لو واجهتك أي مشكلة في الاشتراك أو الدفع إحنا موجودين نساعدك.',
  fixed: 'السلام عليكم يا {n}، معاك فريق {a}. حبينا نبلغ حضرتك إن الملاحظة اللي بعتها لنا اتحلت. شكرًا إنك قلت لنا، ولو فيه أي حاجة تانية إحنا موجودين.',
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
// v2.47.2 round 1 (the morning): everything below · round 2 (the night): only what's new since — waiting for an answer, a problem /
// complaint still open after 3 hours — and never a student already in the morning's list
function buildRecs(day = L.dayStr(), T = Date.now(), round = 1) {
  ensure(); round = round === 2 ? 2 : 1; const mine = () => all('SELECT * FROM cust_recs WHERE day=? AND round=? ORDER BY id', day, round);
  if (one('SELECT 1 x FROM cust_recs WHERE day=? AND round=?', day, round)) return mine();
  const want = [], seen = new Set(round === 2 ? all('SELECT COALESCE(cust_id, -user_id) k FROM cust_recs WHERE day=?', day).map(x => x.k) : []), rc = new Map(), recent = kind => { if (!rc.has(kind)) rc.set(kind, new Set(all("SELECT COALESCE(cust_id, -user_id) k FROM cust_recs WHERE kind=? AND (day>=? OR (status='wrong' AND day>=?))", kind, L.dayStr(T - 7 * DAY), L.dayStr(T - 30 * DAY)).map(x => x.k))); return rc.get(kind); }; // v2.47.2 «❌ غلط»: not again for a month
  // one recommendation per student a day (the most important), and not the same kind again within a week
  const push = (kind, c, uid, reason, topic) => { const k = c ? c.id : -uid; if (!k || seen.has(k) || recent(kind).has(k) || (c && (c.ban || c.test || goneC(c) || (SALES.has(kind) && isLeader(c))))) return; seen.add(k); want.push({ kind, c, uid, reason, topic }); };
  const cOf = uid => one('SELECT * FROM cust WHERE id=(SELECT cust_id FROM tgc_chats WHERE user_id=?)', uid), nm = (c, ch) => (c && c.name) || (ch && ch.name) || '';
  // 1) wrote to us and nobody answered (3+ hours)
  for (const ch of all('SELECT * FROM tgc_chats WHERE staff=0 AND waiting_since IS NOT NULL AND waiting_since<? AND waiting_since>? ORDER BY waiting_since', T - 3 * H, T - 14 * DAY)) push('unanswered', cOf(ch.user_id), ch.user_id, `كتب لنا من ${L.dayStr(ch.waiting_since)} ${L.localHM(ch.waiting_since)} ومحدش رد عليه`);
  // v2.47.3 ✅ what we fixed (a person closed his bad feedback / problem / complaint): tell him — the last 3 days
  try { for (const f of all("SELECT id, src_key, closed_at, resolution FROM feedback WHERE status='closed' AND closed_by IS NOT NULL AND category IN ('bad','problem') AND src_key LIKE 'chat:%' AND closed_at>? ORDER BY closed_at DESC", T - 3 * DAY)) {
    const uid = Number(String(f.src_key).split(':')[1]); if (uid) push('fixed', custOfUser(uid), uid, `فيدباك #${f.id} اتحل يوم ${L.dayStr(f.closed_at)}${f.resolution ? `: ${String(f.resolution).slice(0, 100)}` : ''}`); } } catch { /* no feedback here */ }
  for (const is of all("SELECT * FROM tgc_issues WHERE cat IN ('problem','complaint') AND status='solved' AND solved_by IS NOT NULL AND solved_at>? ORDER BY solved_at DESC", T - 3 * DAY)) push('fixed', is.cust_id ? get(is.cust_id) : custOfUser(is.user_id), is.user_id, `${CAT_L[is.cat]} اتحلت يوم ${L.dayStr(is.solved_at)}: «${String(is.summary || is.text).slice(0, 100)}»`);
  // 2) a problem / complaint still open after a day
  for (const is of all("SELECT * FROM tgc_issues WHERE status='open' AND cat IN ('complaint','problem') AND at<? AND at>? ORDER BY cat='complaint' DESC, at", round === 2 ? T - 3 * H : T - DAY, T - 14 * DAY)) push(is.cat, is.cust_id ? get(is.cust_id) : null, is.user_id, `${CAT_L[is.cat]} (${TOPIC_L[is.topic] || 'تاني'}) من ${L.dayStr(is.at)}: «${String(is.summary || is.text).slice(0, 120)}»`, is.topic);
  if (round === 1) {
  // v2.47.3 🔗 got a module's link / 💰 asked the price, a day ago or more, and didn't subscribe
  for (const h of hesitant(null, null, { fresh: DAY }, T)) if (h.at < T - DAY && h.at > T - 14 * DAY) push(h.kind, h.cust ? get(h.cust.id) : null, h.user_id, h.kind === 'link' ? `خد لينك الاشتراك${h.module ? ` (${h.module})` : ''} يوم ${L.dayStr(h.at)} ولسه ما اشتركش${h.also_price ? ' · وكان سأل على السعر' : ''}` : `سأل على السعر يوم ${L.dayStr(h.at)}${h.asked ? `: «${h.asked.slice(0, 80)}»` : ''} ولسه ما اشتركش`);
  // 3) asked about subscribing and didn't subscribe in the batch's module now (v2.47.2 a free subscription counts)
  const cur = curModules();
  for (const ch of all('SELECT * FROM tgc_chats WHERE staff=0 AND inquiry_at>? AND inquiry_at<? ORDER BY inquiry_at DESC', T - 14 * DAY, T - DAY)) { const c = cOf(ch.user_id), p = c && c.batch_id ? cur.get(c.batch_id) : null;
    const cs = c ? J(c.courses, []) : [], subd = p ? cs.some(e => e.c === p.cur.nerdio_course_id && !unpaidX(e)) : cs.some(e => !unpaidX(e) && (e.a || 0) > ch.inquiry_at - DAY); if (!subd) push('asked', c, ch.user_id, `سأل يوم ${L.dayStr(ch.inquiry_at)} ولسه ما اشتركش${p ? ` في ${require('./clean').cleanTitle(p.cur.name)}` : ''}`); }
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
  }
  const max = recMax(), rr = { i: Number(setting('cust_rr') || 0) };
  for (const w of want.slice(0, max)) { const [owner, oid] = ownerFor(w.kind, w.topic, w.c && w.c.batch_id, rr), ch = w.uid ? one('SELECT * FROM tgc_chats WHERE user_id=?', w.uid) : null;
    run('INSERT INTO cust_recs(day,cust_id,user_id,kind,owner,owner_id,reason,msg,round) VALUES(?,?,?,?,?,?,?,?,?)', day, w.c ? w.c.id : null, w.uid || (w.c && w.c.tg_user) || null, w.kind, owner, oid, w.reason, msgFor(w.kind, nm(w.c, ch)), round); }
  set('cust_rr', rr.i); return mine();
}
const chatUrl = (uid, username) => (username ? `https://t.me/${username}` : uid ? `tg://user?id=${uid}` : null);
// v2.47.2 Telegram doesn't let a bot open a chat by id for someone with no username: his number does (t.me/+966…) — customer service / admin only
const chatLink = (uid, username, phone) => { if (username) return `https://t.me/${username}`; const w = phone ? waOf(phone) : null; return w ? 'https://t.me/+' + w.slice('https://wa.me/'.length) : chatUrl(uid, null); };
// his Telegram number: the chat's own, or his Nerdio number only when Telegram itself showed it's this account's (a contact, linked by his number,
// shared on the registration bot, Nerdio's Telegram) — never a number he typed or a link made by hand (it may be another person's Telegram)
const tgPhone = (c, ch, uid) => (ch && ch.phone) || (c && c.phone && Number(c.tg_user) === Number(uid) && ['contact', 'phone', 'bot', 'nerdio'].includes(c.tg_by) ? c.phone : null);
function recText(r, st) { const c = r.cust_id ? get(r.cust_id) : null, ch = r.user_id ? one('SELECT name FROM tgc_chats WHERE user_id=?', r.user_id) : null, b = c && c.batch_id ? one('SELECT code FROM batches WHERE id=?', c.batch_id) : null;
  return `🎯 ترشيح #${r.id} · ${REC_L[r.kind] || r.kind}\n👤 ${c ? `${c.code ? c.code + ' · ' : ''}${c.name || ''}` : (ch && ch.name) || 'طالب على تليجرام'}${b ? ` · دفعة ${b.code}` : ''}\n📌 ${r.reason}${st ? `\n\n📋 حالته:\n${st}` : ''}\n\n💬 رسالة مقترحة (انسخها، وابعتها إنت من حساب الأكاديمية بعد ما تعدّلها براحتك):\n${r.msg}\n\n(ترشيح بس: مفيش حاجة بتتبعت للطالب لوحدها. لما تبعتها دوس ✅ اتعمل)`; }
// v2.47.2 all of a person's recommendations in ONE message: a line and a button per student; the button opens why, the suggested
// message, his chat and ✅ / ⏭ — and the list marks him ✅ once done (from the bot or the dashboard)
// v2.47.2 one customer-service account for everyone (shifts): up to 60 a round, all of them in its one message
const recMax = () => Math.max(5, Math.min(200, Number(setting('cust_rec_max') || 60))), recPer = () => Math.max(1, Math.min(60, Number(setting('cust_rec_per') || 60)));
const REC_E = { price: '💰', link: '🔗', fixed: '✅', unanswered: '💬', problem: '🛠', complaint: '⚠️', asked: '❓', not_renewed: '🔁', overdue: '💳', after_complaint: '🤝', loyal_next: '⭐' };
const ROUND_L = { 1: '🌅 ترشيحات الصبح', 2: '🌙 ترشيحات الليل (الجديد بس)' };
// a cut that never splits an emoji in two (Telegram refuses half a character)
const cutU = (t, n) => Array.from(String(t || '')).slice(0, n).join('');
function recWho(r) { const c = r.cust_id ? get(r.cust_id) : null, ch = r.user_id ? one('SELECT name FROM tgc_chats WHERE user_id=?', r.user_id) : null;
  return cutU((c ? `${c.code ? c.code + ' ' : ''}${fname(c.name || c.reg_name) || c.name || ''}` : (ch && ch.name) || 'طالب على تليجرام').trim(), 40); }
const recMark = r => (r.status === 'done' ? '✅' : r.status === 'skip' ? '⏭' : r.status === 'wrong' ? '❌' : REC_E[r.kind] || '•');
function digestText(rs) { const round = rs.some(r => r.round === 2) ? 2 : 1, left = rs.filter(r => r.status === 'new').length;
  const make = (w, k) => `${ROUND_L[round]} · ${rs.length} ${rs.length === 1 ? 'طالب' : rs.length <= 10 ? 'طلبة' : 'طالب'}${left < rs.length ? ` · فاضل ${left}` : ''}\n\n${rs.map((r, i) => `${i + 1}. ${recMark(r)} ${cutU(recWho(r), w).trim()}${k ? ` · ${String(REC_L[r.kind] || r.kind).replace(/^\S+\s/, '')}` : ''}`).join('\n')}\n\n👇 دوس على الطالب: السبب، الرسالة المقترحة، والمحادثة\n(ترشيحات بس: إنت اللي تقرر)`;
  // Telegram takes 4096 characters: long names are cut shorter, then the why is left to the button
  for (const [w, k] of [[40, 1], [20, 1], [20, 0], [12, 0]]) { const t = make(w, k); if (t.length <= 3900) return t; } return cutU(make(12, 0), 3900); }
const digestKb = (rs, d) => rs.map((r, i) => [{ text: cutU(`${recMark(r)} ${i + 1}. ${recWho(r)}`, 60), callback_data: `${d}:o:${r.id}` }]);
async function sendDigest(oid, rs) {
  const to = oid ? one('SELECT * FROM users WHERE id=? AND active=1', oid) : null; if (!to || !to.tg_id || !rs.length) return 0;
  const text = digestText(rs); let m = null, bot = null;
  if (['cs', 'admin', 'supervisor'].includes(to.role) && require('./csbot').botOf(D.aid()).token) { m = await require('./csbot').say(to.tg_id, text, { reply_markup: { inline_keyboard: digestKb(rs, 'cs:r') } }); if (m) bot = 'cs'; }
  // the team bot: the follower, or someone who never opened the customer-service bot
  if (!m) { m = await Promise.resolve(require('./bot').send(to.tg_id, text, { reply_markup: { inline_keyboard: digestKb(rs, 'cr') }, _nonav: true })).catch(() => null); if (m) bot = 'team'; }
  if (!m) return 0; const T = Date.now();
  for (const r of rs) run('UPDATE cust_recs SET sent_at=?, dg_chat=?, dg_mid=?, dg_bot=? WHERE id=?', T, String(to.tg_id), m.message_id || null, bot, r.id);
  return rs.length;
}
// the list after a ✅ / ⏭: its lines and buttons again
async function refreshDigest(r) {
  if (!r || !r.dg_mid || !r.dg_chat) return false; const rs = all('SELECT * FROM cust_recs WHERE dg_chat=? AND dg_mid=? ORDER BY id', r.dg_chat, r.dg_mid); if (!rs.length) return false;
  const body = d => ({ chat_id: r.dg_chat, message_id: r.dg_mid, text: digestText(rs), reply_markup: { inline_keyboard: digestKb(rs, d) } });
  try { if (r.dg_bot === 'cs') return !!(await require('./csbot').tg('editMessageText', body('cs:r'))); const B = require('./bot'); const b = body('cr'); b.text = B.tagAcademy ? B.tagAcademy(r.dg_chat, b.text) : b.text; return !!(await B.call('editMessageText', b)); } catch { return false; }
}
// a round (1 the morning, 2 the night) is built once; then each person gets ONE message with today's recommendations not sent yet
// (the morning's that didn't fit go out with the night's) — at most «لكل شخص» in it, the rest stay on the dashboard. Round 0: send only.
// one round at a time per academy (the dashboard button and the clock never build the same day twice)
const recBusy = new Set();
async function recsRound(round = 1) {
  const a = D.aid(); if (recBusy.has(a)) return { busy: true, recs: 0, sent: 0, msgs: 0, round, left: 0 };
  recBusy.add(a); try { return await recsRound0(round); } finally { recBusy.delete(a); } }
async function recsRound0(round) {
  const day = L.dayStr(), fresh = (round === 1 || round === 2) && !one('SELECT 1 x FROM cust_recs WHERE day=? AND round=?', day, round);
  if (fresh || one(TODO_Q + " AND r.kind='unanswered' LIMIT 1", day)) try { await recheckWaiting(); } catch (e) { console.error('cust wait', e.message); }
  const built = round === 1 || round === 2 ? buildRecs(day, Date.now(), round) : [], per = recPer(), by = new Map();
  // one made earlier and not sent yet whose talk is over by now: not sent
  run("UPDATE cust_recs SET status='skip', wrong_reason=? WHERE day=? AND status='new' AND sent_at IS NULL AND kind='unanswered' AND user_id IN (SELECT user_id FROM tgc_chats WHERE waiting_since IS NULL)", 'المحادثة خلصت قبل ما يتبعت', day);
  const todo = all(TODO_Q + ' ORDER BY r.round DESC, r.id', day);
  for (const r of todo) { const k = r.owner_id || 0; if (!by.has(k)) by.set(k, []); if (by.get(k).length < per) by.get(k).push(r); }
  let sent = 0, msgs = 0; for (const [oid, xs] of by) { const n = await sendDigest(oid, xs); if (n) { sent += n; msgs++; } await sleep(Number(process.env.VMX_TGC_GAP ?? 400)); }
  return { recs: round ? built.length : todo.length, sent, msgs, round, left: todo.length - sent };
}
// today's not sent yet, to someone who can get them (active, Telegram linked)
const TODO_Q = "SELECT r.* FROM cust_recs r JOIN users us ON us.id=r.owner_id WHERE r.day=? AND r.status='new' AND r.sent_at IS NULL AND us.active=1 AND us.tg_id IS NOT NULL";
// «📤 ابعت دلوقتي» (dashboard): the morning's if not made yet, else what's waiting, else the night's now
async function recsNow() {
  ensure(); const day = L.dayStr(); if (recBusy.has(D.aid())) return { busy: true, recs: 0, sent: 0, msgs: 0, round: 0, left: 0 };
  // (a round that found nobody leaves no rows: its day setting says it was made)
  if (setting('cust_rec_day') !== day && !one('SELECT 1 x FROM cust_recs WHERE day=? AND round=1', day)) { set('cust_rec_day', day); return recsRound(1); }
  if (one(TODO_Q + ' LIMIT 1', day)) return recsRound(0);
  if (setting('cust_rec_day2') !== day && !one('SELECT 1 x FROM cust_recs WHERE day=? AND round=2', day)) { set('cust_rec_day2', day); return recsRound(2); }
  return { recs: 0, sent: 0, msgs: 0, round: 0, left: 0 };
}
const recsMorning = () => recsRound(1);
// kept for a recommendation sent alone (2.47.1 messages still in the chats)
async function sendRec(r) { return !!(await sendDigest(r.owner_id, [r])); }
const mayRec = (u, r) => { if (!(u.role === 'admin' || u.id === r.owner_id || (u.role === 'cs' && r.owner === 'cs') || u.role === 'supervisor')) throw err('مش مسموح', 403); };
// one student of the list: why, his state (customer service / admin / supervisor), the suggested message, his chat, ✅ / ⏭
function recOpen(u, id) {
  ensure(); const r = one('SELECT * FROM cust_recs WHERE id=?', id); if (!r) throw err('الترشيح مش موجود', 404); mayRec(u, r);
  const c = r.cust_id ? get(r.cust_id) : null, ch = r.user_id ? one('SELECT username, phone, name FROM tgc_chats WHERE user_id=?', r.user_id) : null, url = chatLink(r.user_id, ch && ch.username, phoneOk(u) ? tgPhone(c, ch, r.user_id) : null);
  const st = c && ['admin', 'cs', 'supervisor'].includes(u.role) ? (stateOf(c) || {}).text : null, by = r.done_by ? (one('SELECT name FROM users WHERE id=?', r.done_by) || {}).name : null;
  const look = ch && !ch.username ? `\n🔎 على حساب الأكاديمية دوّر على: ${c && c.code && c.tg_named ? c.code : (ch.name || '')}` : '';
  // «📋 انسخ الرسالة»: one tap copies the suggested message (Telegram takes up to 256 letters; a longer one is copied by a long press)
  const copy = r.msg && r.msg.length <= 256 ? [{ text: '📋 انسخ الرسالة', copy_text: { text: r.msg } }] : [];
  return { r, url, copy, cid: c ? c.id : null, text: recText(r, st) + look + (r.status !== 'new' ? `\n\n${r.status === 'done' ? '✅ اتعمل' : r.status === 'wrong' ? `❌ اتقال إنه غلط: ${r.wrong_reason || ''}` : '⏭ اتخطى'}${by ? ` (${by})` : ''}` : '') };
}
// v2.47.2 «❌ ترشيح غلط» + why: never this student for this reason again for a month, and the platform learns —
// the words he closed the talk with (now they close it), the reason (shown to the AI as an example), a problem that wasn't one (closed)
async function recWrong(u, id, reason) {
  ensure(); const r = one('SELECT * FROM cust_recs WHERE id=?', id); if (!r) throw err('الترشيح مش موجود', 404); mayRec(u, r);
  const why = String(reason || '').replace(/\s+/g, ' ').trim().slice(0, 300); if (why.length < 3) throw err('اكتب السبب في جملة');
  if (r.status === 'wrong') return { ok: true, msg: 'اتسجل قبل كده إنه غلط ✓' };
  const T = Date.now(); run("UPDATE cust_recs SET status='wrong', wrong_reason=?, done_at=?, done_by=? WHERE id=?", why, T, u.id, id);
  let sample = null; const learned = [];
  if (r.user_id) { try { if (await TU().ready()) { const ms = await TU().lastMsgs(r.user_id, 20); let lo = -1; ms.forEach((m, i) => { if (m.out) lo = i; });
      const after = ms.slice(lo + 1).filter(m => !m.out); sample = after.map(m => m.text || `[${m.media || ''}]`).join(' | ').slice(0, 400) || null;
      // a short message with no question, no request / problem in it: the way this student closes a talk
      if (r.kind === 'unanswered') for (const m of after) { const n = closeNorm(m.text || ''), k = classify(m.text || '');
        if (n && n.length <= 40 && n.split(' ').length <= 4 && !/[?؟]/.test(m.text || '') && (!k || k.cat === 'praise') && !learned.includes(n)) learned.push(n); } } } catch { /* the reason is kept anyway */ }
    if (r.kind === 'unanswered') run('UPDATE tgc_chats SET waiting_since=NULL WHERE user_id=?', r.user_id);
    if (r.kind === 'problem' || r.kind === 'complaint') run("UPDATE tgc_issues SET status='none', solved_at=?, solved_by=? WHERE user_id=? AND cat=? AND status='open'", T, u.id, r.user_id, r.kind); }
  if (learned.length) { const cur = J(setting('cust_close_learned'), []); for (const n of learned) if (!cur.includes(n)) cur.push(n); set('cust_close_learned', JSON.stringify(cur.slice(-300))); lrnC.at = 0; }
  run('INSERT INTO cust_rec_fb(rec_id,kind,cust_id,user_id,sample,learned,reason,by,at) VALUES(?,?,?,?,?,?,?,?,?)', id, r.kind, r.cust_id, r.user_id, sample, learned.join(' · ') || null, why, u.id, T);
  const aid = D.aid(); if (r.dg_mid) setImmediate(() => D.withAcademy(aid, () => refreshDigest(r)).catch(() => null));
  return { ok: true, learned, msg: `❌ ترشيح #${id} اتسجل إنه غلط، وشكرًا على السبب.${learned.length ? ` اتعلمت إن «${learned.join('»، «')}» معناها إن المحادثة خلصت.` : ''} مش هيترشح تاني لنفس السبب لمدة شهر.` };
}
// v2.47.2 before «💬 مستني رد» goes out: his last messages again — closed by thanks / agreeing (the words, then the AI, with the team's corrections) → not waiting
const WAIT_SYS = 'إنت بتراجع محادثات طلبة مع خدمة عملاء أكاديمية شرح طب على تليجرام، علشان تعرف مين لسه مستني رد من الأكاديمية. لكل محادثة عندك آخر رسايلها بالترتيب («الطالب» أو «الأكاديمية»). الطالب مستني رد لو آخر كلامه بعد آخر رد من الأكاديمية فيه سؤال، أو طلب، أو مشكلة، أو إيصال أو صورة أو ملف محتاج تأكيد. ومش مستني رد لو آخر كلامه شكر، أو موافقة، أو دعاء، أو تأكيد إنه فهم، أو إنهاء للكلام (زي: شكرا، ما تقصرون، صح، صادق، تمام، تم، جزاكم الله خير، ❤️). رجّع JSON بس: {"items":[{"id":..,"wait":true}]}';
async function recheckWaiting(T = Date.now()) {
  const out = { checked: 0, closed: 0, ai: 0 }; ensure(); if (!await TU().ready()) return out; const left = [];
  for (const ch of all('SELECT user_id FROM tgc_chats WHERE staff=0 AND waiting_since IS NOT NULL AND waiting_since<? AND waiting_since>? ORDER BY waiting_since DESC LIMIT 80', T - 3 * H, T - 14 * DAY)) {
    let ms; try { ms = await TU().lastMsgs(ch.user_id, 20); } catch (e) { if (e.status === 429 || e.code === 'down' || e.code === 'login') { tgWait(e); break; } continue; }
    if (!ms.length) continue; out.checked++; let lo = -1; ms.forEach((m, i) => { if (m.out) lo = i; });
    const first = ms.slice(lo + 1).filter(m => !m.out).find(m => needsAnswer(m, classify(m.text)));
    if (!first) { run('UPDATE tgc_chats SET waiting_since=NULL WHERE user_id=?', ch.user_id); out.closed++; } else { run('UPDATE tgc_chats SET waiting_since=? WHERE user_id=?', first.at, ch.user_id); if (first.at < T - 3 * H) left.push({ id: ch.user_id, ms: ms.slice(-6) }); }
    await sleep(Number(process.env.VMX_TGC_GAP ?? 350)); }
  const CL = require('./claude'); if (!left.length || !CL.enabled() || CL.kindBlocked('customers')) return out;
  try { const ex = all("SELECT sample, reason FROM cust_rec_fb WHERE kind='unanswered' AND sample IS NOT NULL ORDER BY id DESC LIMIT 15");
    const sys = WAIT_SYS + (ex.length ? `\nأمثلة فريق الأكاديمية قال فيها إن الطالب مش مستني رد (اتعلّم منها):\n${ex.map(x => `- «${String(x.sample).replace(PHONE_RE, '…').slice(0, 160)}» ← السبب: ${String(x.reason).slice(0, 160)}`).join('\n')}` : '');
    const body = left.slice(0, 40).map(x => ({ id: x.id, msgs: x.ms.map(m => `${m.out ? 'الأكاديمية' : 'الطالب'}: ${String(m.text || (m.media ? `[${m.media}]` : '')).replace(PHONE_RE, '…').slice(0, 220)}`) }));
    const txt = await CL.ask(sys, [{ role: 'user', content: JSON.stringify(body) }], 1500, { kind: 'customers', what: 'مين مستني رد' });
    let j = null; try { j = JSON.parse(String(txt || '').replace(/^[^{]*/, '').replace(/[^}]*$/, '')); } catch { /* */ }
    for (const it of (j && Array.isArray(j.items) ? j.items : [])) if (it && it.wait === false && body.some(x => x.id === Number(it.id))) { run('UPDATE tgc_chats SET waiting_since=NULL WHERE user_id=?', Number(it.id)); out.ai++; out.closed++; }
  } catch (e) { console.error('cust wait ai', e.message); }
  return out;
}
function recDecide(u, id, what) {
  ensure(); const r = one('SELECT * FROM cust_recs WHERE id=?', id); if (!r) throw err('الترشيح مش موجود', 404); mayRec(u, r);
  if (r.status !== 'new') return { ok: true, msg: r.status === 'done' ? 'اتسجل قبل كده إنه اتعمل ✓' : r.status === 'wrong' ? 'اتسجل قبل كده إنه غلط' : 'اتسجل قبل كده إنه اتخطى' };
  run('UPDATE cust_recs SET status=?, done_at=?, done_by=? WHERE id=?', what === 'done' ? 'done' : 'skip', Date.now(), u.id, id);
  const aid = D.aid(); if (r.dg_mid) setImmediate(() => D.withAcademy(aid, () => refreshDigest(r)).catch(() => null)); // v2.47.2 the list shows it ✅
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
function waOf(p) { let d = digits(L.toEn(p)); if (!d) return null; if (d.startsWith('00')) d = d.slice(2); else if (/^05\d{8}$/.test(d)) d = '966' + d.slice(1); else if (/^01\d{9}$/.test(d)) d = '20' + d.slice(1); else if (/^5\d{8}$/.test(d)) d = '966' + d; else if (/^07[789]\d{7}$/.test(d)) d = '962' + d.slice(1); // v2.50 🇯🇴 a local Jordanian number
  d = d.replace(/^(966|971|965|974|973|968|962|20|249|967|964|963|961|218|216|212|213)0(?=\d{8,10}$)/, '$1'); // v2.50 a country code with the local 0 after it («96605…», «2001…»)
  if (/^0/.test(d)) return null; return d.length >= 10 ? 'https://wa.me/' + d : null; } // v2.50 a local number of an unknown country: not guessed
function card(id, u) {
  const c = get(id); if (!c) return null; const b = c.batch_id ? one('SELECT id, code, batch_no FROM batches WHERE id=?', c.batch_id) : null;
  const ch = c.tg_user ? one('SELECT * FROM tgc_chats WHERE user_id=?', c.tg_user) : null;
  const open = one("SELECT COUNT(*) n FROM tgc_issues WHERE cust_id=? AND status='open' AND cat IN ('problem','complaint')", c.id).n, compl = one("SELECT COUNT(*) n FROM tgc_issues WHERE cust_id=? AND cat='complaint'", c.id).n;
  const late = (() => { try { return one('SELECT * FROM stu_late WHERE nerdio_id=?', c.nerdio_id || '') || null; } catch { return null; } })(), total = (c.mods || 0) + (c.ly_mods || 0);
  const disc = loyal(c) && !c.overdue && !(late && late.times > 1) ? `اشترك في ${total} مديولات${late ? '' : ' ومعندوش أي تأخير'}` : null;
  return { id: c.id, code: c.code, name: c.name, nerdio_id: c.nerdio_id, batch: b ? { id: b.id, code: b.code, no: b.batch_no } : null, phone: u && !phoneOk(u) ? (c.phone ? '…' + digits(c.phone).slice(-3) : null) : c.phone, wa: !u || phoneOk(u) ? waOf(c.phone) : null,
    mods: c.mods, paid: c.paid, debt: c.debt, overdue: c.overdue, currency: c.currency, ly_mods: c.ly_mods, ly_paid: c.ly_paid, ly_code: c.ly_code, loyal: loyal(c), discount: disc,
    manual: { code: !!c.m_code, name: !!c.m_name, link: !!c.m_link, batch: !!c.m_batch }, reg_at: c.reg_at, reg_batch: c.reg_batch || null, state: stateOf(c), ban: !!c.ban, ban_reason: c.ban_reason || null,
    tg2: all('SELECT t2.user_id, t2.by, t.name, t.username, t.last_at FROM cust_tg2 t2 LEFT JOIN tgc_chats t ON t.user_id=t2.user_id WHERE t2.cust_id=?', c.id).map(x => ({ ...x, url: chatUrl(x.user_id, x.username) })),
    tg: c.tg_user ? { user_id: c.tg_user, by: c.tg_by, name: ch ? ch.name : null, username: ch ? ch.username : null, last_at: ch ? ch.last_at : null, last_in_at: ch ? ch.last_in_at : null, waiting_since: ch ? ch.waiting_since : null, url: chatLink(c.tg_user, ch && ch.username, phoneOk(u) ? tgPhone(c, ch, c.tg_user) : null), chat: !!ch, named: c.tg_named } : null,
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
  const bsel = f.batches && f.batches.length ? f.batches.map(Number) : f.batch ? [Number(f.batch)] : null; // v2.47.3 one batch or several
  if (bsel) { w.push(`c.batch_id IN (${bsel.map(() => '?').join(',')})`); a.push(...bsel); }
  if (f.filter === 'nocode') w.push('c.code IS NULL'); if (f.filter === 'notg') w.push('c.tg_user IS NULL');
  if (f.filter === 'loyal') w.push('(COALESCE(c.mods,0)+COALESCE(c.ly_mods,0))>=2'); if (f.filter === 'manual') w.push('(c.m_code+c.m_name+c.m_link+c.m_batch)>0'); if (f.filter === 'reg') w.push('c.reg_at IS NOT NULL');
  if (f.filter === 'test') w.push('c.test=1'); else w.push('c.test=0'); // v2.47.1 «🧪 حسابات تجربة» only when asked
  if (f.filter === 'nonerdio') w.push('c.nerdio_id IS NULL'); if (f.filter !== 'all' && f.filter !== 'nonerdio' && f.filter !== 'reg') w.push('(c.nerdio_id IS NOT NULL OR c.reg_at IS NOT NULL)');
  const stk = /^st_(\w+)$/.exec(f.filter || ''), rows = stk && ST[stk[1]] ? stateRows(u, stk[1], bsel) : all(`SELECT c.*, b.code bcode, b.batch_no FROM cust c LEFT JOIN batches b ON b.id=c.batch_id WHERE ${w.join(' AND ')} ORDER BY c.code IS NULL DESC, b.code, c.code LIMIT 1000`, ...a);
  return rows.map(c => ({ id: c.id, code: c.code, name: c.name, emo: (stateOf(c) || {}).emo || '', url: c.tg_user ? chatUrl(c.tg_user, null) : null, batch: c.bcode, batch_no: c.batch_no, phone: phoneOk(u) ? c.phone : null, wa: phoneOk(u) ? waOf(c.phone) : null, tg: !!c.tg_user, tg_by: c.tg_by, mods: c.mods, ly_mods: c.ly_mods, loyal: loyal(c), overdue: c.overdue, nerdio: !!c.nerdio_id, manual: !!(c.m_code || c.m_name || c.m_link || c.m_batch) }));
}
async function file(id, u) {
  ensure(); const k = card(id, u); if (!k) throw err('الطالب مش موجود', 404); const sc = scopeIds(u); if (sc && k.batch && !sc.includes(k.batch.id)) throw err('الطالب ده مش في دفعاتك', 403);
  const issues = all("SELECT id, cat, topic, tone, text, summary, at, status, solved_at, doctor_id, (SELECT name FROM users WHERE id=doctor_id) doctor FROM tgc_issues WHERE cust_id=? AND status<>'none' ORDER BY at DESC LIMIT 60", id).map(x => ({ ...x, text: x.text ? x.text.replace(PHONE_RE, '…') : x.text }));
  const logs = all('SELECT l.*, us.name by_name FROM cust_log l LEFT JOIN users us ON us.id=l.by WHERE l.cust_id=? ORDER BY l.id DESC LIMIT 60', id), recs = all('SELECT * FROM cust_recs WHERE cust_id=? ORDER BY id DESC LIMIT 20', id);
  let msgs = null, msgs_err = null; if (k.tg && k.tg.chat) { try { if (await TU().ready()) msgs = (await TU().lastMsgs(k.tg.user_id, 30)).map(m => ({ ...m, text: phoneOk(u) ? m.text : String(m.text || '').replace(PHONE_RE, '…') })); } catch (e) { msgs_err = e.message; } }
  let leader = null; try { leader = require('./leaders').leaderOfCust(id); if (leader && !leader.active) leader = null; } catch { /* */ } // v2.48.0 👮 the leader he is on «الليدرز»
  return { ...k, leader, issues, log: logs, recs, msgs, msgs_err, nerdio_notes: k.nerdio_id ? (() => { try { return OR().notes(k.nerdio_id); } catch { return []; } })() : [] };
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
  const recs = all("SELECT kind, COUNT(*) n, SUM(status='done') done, SUM(status='skip') skip, SUM(status='wrong') wrong, SUM(outcome='replied') replied, SUM(outcome='subscribed') subscribed FROM cust_recs WHERE day>=? GROUP BY kind", L.dayStr(T - 30 * DAY)).map(x => ({ ...x, label: REC_L[x.kind] || x.kind }));
  return { students, with_chat: withChat, contact_pct: students ? Math.round(withChat / students * 100) : null, self: students - withChat, chats, linked, converted, asked, asked_paid: askedPaid, asked_conv: asked ? Math.round(askedPaid / asked * 100) : null,
    reply_median_ms: med, reply_2h_pct: u2, waiting: n('SELECT COUNT(*) n FROM tgc_chats WHERE staff=0 AND waiting_since IS NOT NULL AND waiting_since<? AND waiting_since>?', T - 3 * H, T - 14 * DAY), months, recs };
}
function summary(u) {
  ensure(); const sc = scopeIds(u), inB = sc ? ` AND batch_id IN (${(sc.length ? sc : [0]).join(',')})` : '', n = (q, ...a) => (one(q, ...a) || {}).n || 0;
  const s = { students: n(`SELECT COUNT(*) n FROM cust WHERE test=0 AND nerdio_id IS NOT NULL${inB}`), coded: n(`SELECT COUNT(*) n FROM cust WHERE test=0 AND code IS NOT NULL AND (nerdio_id IS NOT NULL OR reg_at IS NOT NULL)${inB}`),
    linked: n(`SELECT COUNT(*) n FROM cust WHERE test=0 AND tg_user IS NOT NULL AND (nerdio_id IS NOT NULL OR reg_at IS NOT NULL)${inB}`), loyal: n(`SELECT COUNT(*) n FROM cust WHERE test=0 AND (COALESCE(mods,0)+COALESCE(ly_mods,0))>=2${inB}`),
    nocode: n(`SELECT COUNT(*) n FROM cust WHERE test=0 AND code IS NULL AND nerdio_id IS NOT NULL${inB}`), registered: n(`SELECT COUNT(*) n FROM cust WHERE test=0 AND reg_at IS NOT NULL${inB}`), open: n(`SELECT COUNT(*) n FROM tgc_issues WHERE status='open' AND cat IN ('problem','complaint')${inB}`),
    recs_today: n('SELECT COUNT(*) n FROM cust_recs WHERE day=?', L.dayStr()), recs_done: n("SELECT COUNT(*) n FROM cust_recs WHERE day=? AND status='done'", L.dayStr()), sync: state(),
    no_batch_no: all("SELECT id, code FROM batches WHERE active=1 AND (batch_no IS NULL OR batch_no='')").filter(b => !sc || sc.includes(b.id)) };
  s.notg = n(`SELECT COUNT(*) n FROM cust WHERE test=0 AND (nerdio_id IS NOT NULL OR reg_at IS NOT NULL) AND tg_user IS NULL${inB}`);
  try { s.states = stateCounts(u); s.st_labels = ST; } catch (e) { console.error('cust states', e.message); }
  // v2.47.3 🤔 the hesitant · 🔗 name suggestions waiting · what the installments rule did last
  try { s.hes = hesCounts(u); } catch (e) { console.error('cust hes', e.message); }
  try { s.nm = nmList(u).length; s.nm_auto = n("SELECT COUNT(*) n FROM cust_nm WHERE status='auto'"); } catch { /* */ }
  s.inst_last = J(setting('cust_inst_last'), null);
  s.by_phone = n(`SELECT COUNT(*) n FROM cust WHERE test=0 AND tg_by='phone'${inB}`); s.ph_left = n(`SELECT COUNT(*) n FROM cust WHERE test=0 AND (code IS NOT NULL OR (nerdio_id IS NOT NULL AND COALESCE(mods,0)>0)) AND tg_user IS NULL AND m_link=0 AND phone IS NOT NULL AND ph_try IS NULL${inB}`); return s;
}
function recs(u, f = {}) { ensure(); const w = ['r.day=?'], a = [f.day || L.dayStr()]; if (u.role === 'coordinator') { w.push('r.owner_id=?'); a.push(u.id); } else if (u.role === 'supervisor') { const sc = scopeIds(u); w.push(`(r.owner_id=? OR c.batch_id IN (${(sc.length ? sc : [0]).join(',')}))`); a.push(u.id); }
  return all(`SELECT r.*, c.code, c.name, c.phone cph, c.tg_user ctg, c.tg_by cby, ow.name owner_name, dn.name done_name, t.name chat_name, t.username, t.phone tph FROM cust_recs r LEFT JOIN cust c ON c.id=r.cust_id LEFT JOIN users ow ON ow.id=r.owner_id LEFT JOIN users dn ON dn.id=r.done_by LEFT JOIN tgc_chats t ON t.user_id=r.user_id WHERE ${w.join(' AND ')} ORDER BY r.id`, ...a)
    .map(({ cph, tph, ctg, cby, ...r }) => ({ ...r, label: REC_L[r.kind] || r.kind, url: chatLink(r.user_id, r.username, phoneOk(u) ? tgPhone({ phone: cph, tg_user: ctg, tg_by: cby }, { phone: tph }, r.user_id) : null) })); }
function chatsUnlinked(q) { ensure(); const s = String(q || '').trim(); return all(`SELECT user_id, name, username, last_at FROM tgc_chats WHERE cust_id IS NULL AND staff=0${s ? ' AND (name LIKE ? OR username LIKE ?)' : ''} ORDER BY last_at DESC LIMIT 50`, ...(s ? [`%${s}%`, `%${s}%`] : [])); }
function reportText(r0, r1) {
  try { ensure(); const s = summary({ role: 'admin' }); if (!s.students && !s.registered) return '';
    const iss = all("SELECT cat, COUNT(*) n FROM tgc_issues WHERE at>=? AND at<? AND cat IN ('complaint','problem','inquiry') GROUP BY cat", r0, r1), rr = one("SELECT COUNT(*) n, SUM(status='done') d FROM cust_recs WHERE day=?", L.dayStr(r0)) || {};
    const stl = s.states ? Object.entries(ST).filter(([k]) => s.states[k]).map(([k, [e, l]]) => `${e} ${s.states[k]} ${l}`).join(' · ') : '';
    return `${stl ? `[حالة العملاء] ${stl}\n` : ''}[العملاء] ${s.students} طالب · ${s.coded} بكود · ${s.linked} مربوطين بتليجرام · ${s.loyal} عميل دائم · مشاكل الطلبة اللي لسه ماتحلتش ${s.open}${iss.length ? ' · رسايل اليوم: ' + iss.map(x => `${CAT_L[x.cat]} ${x.n}`).join('، ') : ''}${rr.n ? ` · ترشيحات ${rr.n} (اتعمل ${rr.d || 0})` : ''}`;
  } catch { return ''; } }

/* ================= settings ================= */
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
function settings() { ensure(); return { on: setting('cust_on') !== '0', tg_name: setting('cust_tg_name') !== '0', ph_on: setting('cust_ph_on') !== '0', ph_max: Number(setting('cust_ph_max') || 60), ph: J(setting('cust_ph'), {}), ai: setting('cust_ai') === '1', ai_cap: Number(setting('cust_ai_cap') || 3), rec_on: setting('cust_rec_on') !== '0', rec_time: setting('cust_rec_time') || '09:30', rec2_on: setting('cust_rec2_on') !== '0', rec_time2: setting('cust_rec_time2') || '21:00', rec_max: recMax(), rec_per: recPer(),
  inst_auto: setting('cust_inst_auto') !== '0', nm_on: setting('cust_nm_on') !== '0', egy_on: setting('cust_egy_on') !== '0', egy: J(setting('cust_egy_last'), null), // v2.47.3
  sync_from: setting('cust_sync_from') || '02:00', sync_to: setting('cust_sync_to') || '06:00', final: setting('cust_final') || FINAL_DEF, welcome: setting('cust_welcome') || WELCOME_DEF, reg_bot: regBotOf(D.aid()).username || null,
  batches: all('SELECT b.id, b.code, b.batch_no, un.name uni FROM batches b JOIN universities un ON un.id=b.university_id WHERE b.active=1 ORDER BY un.name, b.code'), groups: all('SELECT chat_id, title, type, members, batch_id, m_batch FROM tgc_groups ORDER BY title') }; }
function saveSettings(u, b = {}) {
  ensure(); const flag = (k, v) => { if (v !== undefined) set(k, v ? '1' : '0'); };
  // checked before anything is saved
  for (const k of ['rec_time', 'rec_time2', 'sync_from', 'sync_to']) if (b[k] !== undefined && !HM.test(String(b[k]))) throw err('الوقت لازم يبقى كده 09:30');
  // v2.47.2 the night round after the morning one (when it's on)
  if ((b.rec2_on !== undefined ? !!b.rec2_on : setting('cust_rec2_on') !== '0') && String(b.rec_time2 ?? (setting('cust_rec_time2') || '21:00')) <= String(b.rec_time ?? (setting('cust_rec_time') || '09:30'))) throw err('معاد ترشيحات الليل لازم يبقى بعد معاد الصبح');
  if ((b.ai !== undefined || b.ai_cap !== undefined) && !u.owner_id) throw err('لمالك المنصة بس', 403);
  flag('cust_inst_auto', b.inst_auto); flag('cust_nm_on', b.nm_on); flag('cust_egy_on', b.egy_on); // v2.47.3
  flag('cust_on', b.on); flag('cust_tg_name', b.tg_name); flag('cust_rec_on', b.rec_on); flag('cust_rec2_on', b.rec2_on); flag('cust_ph_on', b.ph_on); if (b.ph_max !== undefined) set('cust_ph_max', Math.max(0, Math.min(300, Math.trunc(Number(b.ph_max)) || 0))); if (b.ai !== undefined) { if (!u.owner_id) throw err('لمالك المنصة بس', 403); flag('cust_ai', b.ai); }
  if (b.ai_cap !== undefined) { if (!u.owner_id) throw err('لمالك المنصة بس', 403); set('cust_ai_cap', Math.max(0, Math.min(20, Number(b.ai_cap) || 0))); }
  for (const [k, key] of [['rec_time', 'cust_rec_time'], ['rec_time2', 'cust_rec_time2'], ['sync_from', 'cust_sync_from'], ['sync_to', 'cust_sync_to']]) if (b[k] !== undefined) set(key, b[k]);
  if (b.rec_max !== undefined) set('cust_rec_max', Math.max(5, Math.min(200, Number(b.rec_max) || 60))); if (b.rec_per !== undefined) set('cust_rec_per', Math.max(1, Math.min(60, Number(b.rec_per) || 60)));
  if (b.final !== undefined) { const t = String(b.final || '').trim().slice(0, 1500); set('cust_final', t || FINAL_DEF); }
  if (b.welcome !== undefined) { const t = String(b.welcome || '').trim().slice(0, 1500); set('cust_welcome', t || WELCOME_DEF); } // v2.47.1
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
// v2.47.1 the registration bot's first message: why register, and that it takes under a minute (editable in the settings)
const WELCOME_DEF = 'أهلًا بيك في {brand} 👋\nسجّل بياناتك هنا علشان:\n⚡ نخدمك أسرع: أول ما تكلّمنا نعرفك على طول من غير ما نسألك عن بياناتك كل مرة\n🆔 تاخد كودك الثابت معانا\n🛠 أي مشكلة أو استفسار يتتابع معاك لحد ما يتحل\n\n⏱ 3 خطوات بس وأقل من دقيقة:\n1️⃣ اسمك  2️⃣ رقمك (بضغطة زر)  3️⃣ رقم دفعتك\n\nيلا نبدأ 👇 اكتب اسمك الكامل:';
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
      rset(chat, 'name'); return rsay(chat, (setting('cust_welcome') || WELCOME_DEF).replace(/\{brand\}/g, brand()), { reply_markup: { remove_keyboard: true } }); }
    if (st.step === 'name' && text) { const name = text.replace(/\s+/g, ' ').slice(0, 60); if (name.length < 3 || /\d/.test(name)) return rsay(chat, 'اكتب اسمك الكامل بالحروف (من غير أرقام):');
      rset(chat, 'phone', { name }); return rsay(chat, `تمام يا ${first(name) || name} ✅\nدوس الزرار اللي تحت علشان تشارك رقمك (نفس الرقم اللي مسجل بيه على المنصة):`, shareKb); }
    if (st.step === 'phone' && m.contact) { if (Number(m.contact.user_id) !== uid) return rsay(chat, 'لازم تشارك رقمك إنت، من الزرار اللي تحت 👇', shareKb); return regPhone(chat, uid, st.d, m.contact.phone_number); }
    if (st.step === 'phone') return rsay(chat, 'دوس زرار «📱 شارك رقمي» اللي تحت 👇', shareKb);
    if ((st.step === 'bno' || st.step === 'batch') && text) return regBno(chat, st.d, text); // v2.47.2 his university and batch, in his words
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
  // v2.47.2 then ONE question: his university and batch in his own words (no list of ours, no names in the examples)
  rset(chat, 'bno', { cid: c.id });
  return rsay(chat, REG_Q, { reply_markup: { remove_keyboard: true } });
}
const REG_Q = '🎓 آخر سؤال: اكتب اسم جامعتك ودفعتك.\nزي ما بتكتبوها في الجروبات، مثلًا:\n• جامعة … دفعة 45\n• جامعة … 1445';
// v2.47.1 his batch from what he wrote: «45»، «١٤٤٥»، «دفعة 226»، «Batch 24»، «KF226»، or a year (Hijri 1445 → 45; Gregorian 2024 → 24, and its
// Hijri years 1445 / 1446). The number itself first, then what it may mean.
const REG_B = "SELECT b.id, b.code, b.year, b.batch_no, un.name uni FROM batches b JOIN universities un ON un.id=b.university_id WHERE b.active=1 AND COALESCE(un.test,0)=0 AND b.batch_no IS NOT NULL AND b.batch_no<>''";
function batchGuess(text) {
  const bs = all(REG_B + ' ORDER BY un.name, b.code'), s = normNo(text).replace(/[^A-Z0-9]/g, '');
  const ex = bs.filter(b => new RegExp(b.batch_no + '(?!\\d)').test(s)); if (ex.length) return ex;
  const numOf = b => { const m = /(\d+)$/.exec(b.batch_no); return m ? Number(m[1]) : null; }, first = new Set(), then = new Set();
  for (const n of (String(L.toEn(text || '')).match(/\d+/g) || []).map(Number)) {
    first.add(n);
    if (n >= 1400 && n <= 1499) first.add(n - 1400); // Hijri 1445 → 45
    if (n >= 1950 && n <= 2099) { first.add(n % 100); const h = Math.floor((n - 622) * 33 / 32); then.add(h - 1400); then.add(h + 1 - 1400); } // Gregorian 2024 → 24, then 1445 / 1446
  }
  const a = bs.filter(b => first.has(numOf(b))); return a.length ? [...a, ...bs.filter(b => !a.includes(b) && then.has(numOf(b)))] : bs.filter(b => then.has(numOf(b)));
}
const bLabel = b => `${b.uni} · ${b.year || b.code} · دفعة ${(/(\d+)$/.exec(b.batch_no) || [])[1] || b.batch_no}`.slice(0, 60);
// v2.47.2 his university from what he wrote: the words of its name (or a known short name), nursing only when he says nursing
const UNI_AKA = [[/kfu|faisal|فيصل/i, 'فيصل'], [/uqu?\b|umm\s*al|qura|القر[يى]/i, 'قري'], [/ksau|ngha|حرس/i, 'حرس'], [/majm|المجمع|مجمع/i, 'مجمعه'], [/maar?ef|almaar|المعرف|معرف/i, 'معرفه'], [/qunf|قنفذ/i, 'قنفذه'], [/nurs|تمريض/i, 'تمريض']];
const uniTokens = n => an(n).replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).map(w => w.replace(/^ال/, '')).filter(w => w.length >= 3 && !['جامعه', 'كليه', 'university', 'college', 'ملك'].includes(w));
function regRules(text) {
  const bs = all(REG_B), t = an(L.toEn(text)), toks = new Set(uniTokens(t)); for (const [re, w] of UNI_AKA) if (re.test(text) || re.test(t)) toks.add(w);
  const nurse = toks.has('تمريض'), unis = [...new Set(bs.map(b => b.uni))].map(u => { const ut = uniTokens(u); return { u, hit: ut.filter(w => w !== 'تمريض' && toks.has(w)).length, nurse: ut.includes('تمريض') }; }).filter(x => x.hit && x.nurse === nurse);
  const best = unis.length ? Math.max(...unis.map(x => x.hit)) : 0, mine = unis.filter(x => x.hit === best).map(x => x.u), g = batchGuess(text);
  if (mine.length === 1) { const inU = g.filter(b => b.uni === mine[0]); if (inU.length === 1) return inU[0]; const ub = bs.filter(b => b.uni === mine[0]); return ub.length === 1 && !/\d/.test(L.toEn(text)) ? ub[0] : null; }
  if (!mine.length && g.length === 1) return g[0];
  return null;
}
// then the AI (if it's on): which of our batches he means, or none
const REGB_SYS = 'إنت بتربط طالب بدفعته في أكاديمية شرح طب. الطالب كتب جامعته ودفعته بكلامه. عندك لستة الدفعات: id، الجامعة، السنة، ورقم الدفعة (KF226 = جامعة الملك فيصل دفعة 226، UQ45 = أم القرى دفعة 45 يعني 1445 هجري، والسنة الميلادي 2024 تقابل 1445/1446). اختار الدفعة اللي الطالب قصدها لو متأكد، ولو مش متأكد رجّع null. رجّع JSON بس: {"id": رقم أو null}';
async function regMatch(text) {
  const r = regRules(text); if (r) return r; const CL = require('./claude'); if (!CL.enabled() || CL.kindBlocked('customers')) return null;
  const bs = all(REG_B); if (!bs.length) return null;
  const txt = await CL.ask(REGB_SYS, [{ role: 'user', content: JSON.stringify({ student: String(text).replace(PHONE_RE, '…').slice(0, 120), batches: bs.map(b => ({ id: b.id, uni: b.uni, year: b.year, batch_no: b.batch_no })) }) }], 200, { kind: 'customers', what: 'دفعة طالب من بوت التسجيل' });
  let j = null; try { j = JSON.parse(String(txt || '').replace(/^[^{]*/, '').replace(/[^}]*$/, '')); } catch { /* */ }
  return j && j.id != null ? bs.find(b => b.id === Number(j.id)) || null : null;
}
// v2.47.2 never a list of our universities / batches to a student: he writes his university and batch, the platform finds it; not sure →
// he's registered, customer service is told and puts his batch (then the bot sends him his code)
async function regList(chat, cid) { rset(chat, 'bno', { cid }); return rsay(chat, REG_Q); }
async function regBno(chat, d, text) {
  const c = get(d.cid); if (!c) { rset(chat, null); return null; } const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (t.length < 3) return rsay(chat, 'اكتب اسم جامعتك ودفعتك في سطر، مثلًا: جامعة … دفعة 45');
  run('UPDATE cust SET reg_batch=?, updated_at=? WHERE id=?', t, Date.now(), c.id); log(c.id, 'reg_batch', c.reg_batch, t, null, 'bot');
  // his subscriptions on Nerdio already say his batch: that's the one (what he wrote stays in his file)
  if (c.batch_id) return regDone(chat, c.id);
  let b = null; try { b = await regMatch(t); } catch (e) { console.error('reg match', e.message); }
  if (b && !get(c.id).batch_id) { run('UPDATE cust SET batch_id=? WHERE id=?', b.id, c.id); log(c.id, 'batch', null, b.id, null, 'bot'); }
  const r = await regDone(chat, c.id); if (!b) regAsk(c.id, t); return r;
}
// customer service: «a student registered and his batch is for you to put» (his card opens on the bot)
function regAsk(cid, t) { const aid = D.aid(); setImmediate(() => D.withAcademy(aid, async () => { const c = get(cid), CSB = require('./csbot'); if (!c || c.batch_id || !CSB.botOf(aid).token) return;
  for (const u of all("SELECT tg_id FROM users WHERE role='cs' AND active=1 AND tg_id IS NOT NULL")) await CSB.say(u.tg_id, `🆕 طالب اتسجل من بوت التسجيل ومحتاج دفعته: ${c.reg_name || c.name || ''}\nكتب: «${t}»\nافتح كارته وحط دفعته (✏️ ← 🔁 غيّر الدفعة / 🆔 اعمله كود)، والبوت هيبعتله كوده لوحده.`, { reply_markup: { inline_keyboard: [[{ text: '👤 كارت الطالب', callback_data: `cs:cu:${c.id}` }]] } });
}).catch(e => console.error('reg ask', e.message))); }
// his code given later (customer service put his batch): the registration bot tells him
function regTell(cid) { const aid = D.aid(); setImmediate(() => D.withAcademy(aid, async () => { const c = get(cid); if (!c || !c.code || !c.reg_at || c.tg_by !== 'bot' || !c.tg_user || !regBotOf(aid).token) return;
  await rsay(String(c.tg_user), (setting('cust_final') || FINAL_DEF).replace(/\{code\}/g, c.code).replace(/\{name\}/g, first(c.reg_name || c.name) || '').replace(/\{brand\}/g, brand())); }).catch(e => console.error('reg tell', e.message))); }
async function regCb(q) {
  const chat = String(q.message ? q.message.chat.id : q.from.id), [, k, v] = String(q.data || '').split(':'); await rtg('answerCallbackQuery', { callback_query_id: q.id });
  const st = rstep(chat); if (!['b', 'l'].includes(k) || st.step !== 'batch' || !st.d.cid) return null;
  if (k === 'l') { const c0 = get(st.d.cid); if (!c0 || Number(c0.tg_user) !== Number(q.from.id)) return null; if (q.message) await rtg('editMessageReplyMarkup', { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }); return regList(chat, c0.id); }
  const c = get(st.d.cid), b = one("SELECT id FROM batches WHERE id=? AND active=1 AND batch_no IS NOT NULL AND batch_no<>''", Number(v)); if (!c || !b || Number(c.tg_user) !== Number(q.from.id)) return null;
  if (!c.batch_id) { run('UPDATE cust SET batch_id=? WHERE id=?', b.id, c.id); log(c.id, 'batch', null, b.id, null, 'bot'); }
  if (q.message) await rtg('editMessageReplyMarkup', { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } });
  return regDone(chat, c.id);
}
async function regDone(chat, cid) {
  rset(chat, null); let c = get(cid); if (!c.code) { assignCode(c, null, 'bot'); c = get(cid); }
  if (c.code) { const aid = D.aid(); setImmediate(() => D.withAcademy(aid, async () => { if (await TU().ready()) await rename(get(cid)); }).catch(e => console.error('reg rename', e.message))); }
  const t = c.code ? (setting('cust_final') || FINAL_DEF).replace(/\{code\}/g, c.code).replace(/\{name\}/g, first(c.reg_name || c.name) || '').replace(/\{brand\}/g, brand()) : 'تم تسجيلك ✅\nفريقنا هيراجع جامعتك ودفعتك، وكودك هيوصلك هنا قريب.';
  return rsay(chat, t, { reply_markup: { remove_keyboard: true } });
}
// v2.47.1 the registration bot's webhook as Telegram sees it: taken off or pointing elsewhere (another program using the same bot) → put back
async function regHook(aid, fix) {
  const b = regBotOf(aid), b0 = (process.env.PUBLIC_URL || '').replace(/\/$/, ''); if (!b.token || !b0) return null;
  const call = (m, x) => fetch(`${TGAPI()}/bot${b.token}/${m}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(x || {}), signal: AbortSignal.timeout(15e3) }).then(r => r.json()).catch(() => ({ ok: false }));
  const wi = await call('getWebhookInfo'); if (!wi.ok) return null; const want = `${b0}/tg/rg/${aid}/${b.secret}`, w = wi.result || {};
  if (w.url !== want) { if (!fix) return { off: true, was: !!w.url }; const r = await call('setWebhook', { url: want, secret_token: b.secret, allowed_updates: ['message', 'callback_query'] }); return r.ok ? { fixed: true, was: !!w.url } : { off: true }; }
  if (w.last_error_date && Date.now() / 1000 - w.last_error_date < 6 * 3600) return { error: w.last_error_message || 'error', pending: w.pending_update_count };
  return { ok: true, pending: w.pending_update_count };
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

module.exports = { linkOf, nxAcct, linkFix, waOf, rescanTyped, linkTyped, readMembers, memberLink, memEnsure, nmAsk, nmSendTick, nmAnswered, nmText, codesIn, leadersReset, recsWeek, weeklyRecs, leadersIdleList, leadersIdle, nextList, nextTell, NEXT_MSG, egyClean, fbStudent, hesitant, hesCounts, HES_L, nameLink, nmList, nmDecide, nmKb, nmNotify, instAuto, isLeader, goneC, linkOf, parseChat, sk, tokEq, linkScan, regRules, regMatch, cutU, ST, stateRows, stateCounts, isTest, ownAcc, ownMark, unpaidX, toFeedback, fbKind, setBan, setLink2, unlink2, addLink2, stateReset: () => { curC.at = 0; nrC.at = 0; }, fname, stateOf, nameParts, batchGuess, regHook, phoneLink, hourTick, yearPlan, newYear, yearHint, reclass, ofNerdioUser, ensure, prefill, setBatchNo, nextCode, assignCode, setCode, setName, setBatch, makeCode, setLink, upsertStudent, syncStudents, fromNerdio, syncChats, linkAll, classify, processChat, settle, readChats, rename, renameAll, aiPass, kick, syncAll, tick, state,
  buildRecs, recsMorning, recsRound, recsNow, recWrong, recheckWaiting, closer, chatLink, sendRec, sendDigest, refreshDigest, digestText, recOpen, recDecide, outcomes, card, search, list, file, issues, setIssue, insights, tgStats, summary, recs, chatsUnlinked, reportText, settings, saveSettings, importHistory, regBotOf, regUpdate, setRegBot, label, loyal, REC_L, CAT_L, TOPIC_L, running };
