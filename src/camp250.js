'use strict';
// v2.50 «حملات الطلبة»: collecting installments and bringing students back, one batch / module / group at a time.
//  • installment groups (an installment is «due» from the 27th of the month before its day, its day = the deadline (the 5th)):
//      cur = due now, its day not passed · late1 = ONE installment past its day, within a month · late2 «متراكم» = 2+ late, or the late one past a month
//    the filter is several things at once (any of them): the groups, how many are late (1 / 2 / 3+), the month(s) of the installment
//  • before sending: the whole picture (how many, the money we aim at, what they owe in all, per batch) and every student with his own numbers
//  • Telegram (the academy's account), Nerdio (the student's chat on Nerdio) or both · a file with it (the schedule) · a time to start
//  • right before each message the student is read again from Nerdio: paid meanwhile → nothing goes
//  • after it: seen / no answer / answered (customer service carries on) / paid how much / subscribed / probably blocked,
//    a second message to whoever didn't answer nor pay after N days, then customer service's call list
//  • «ابعتلي أنا الأول»: the message lands in the academy account's own Saved Messages
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const D = require('./db');
const L = require('./logic');
const { one, all, run, setting } = D;
const set = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const J = (s, d = {}) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const OR = () => require('./outreach');
const DAY = 864e5;

let ready = 0;
function ensure() {
  if (ready === D.aid()) return; OR().ensure(); ready = D.aid();
  const cols = (t, list) => { for (const [c, ty] of list) try { D.cur().exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${ty}`); } catch { /* there */ } };
  cols('out_camps', [['start_at', 'INTEGER'], ['channels', 'TEXT'], ['followup', 'TEXT'], ['fu_days', 'INTEGER'], ['fu_on', 'INTEGER'], ['att_path', 'TEXT'], ['att_name', 'TEXT'], ['att_mime', 'TEXT'], ['target', 'INTEGER'], ['owed', 'INTEGER'], ['cur', 'TEXT'], ['res_at', 'INTEGER']]);
  cols('out_msgs', [['target', 'INTEGER'], ['owed', 'INTEGER'], ['batch', 'TEXT'], ['tg_msg_id', 'INTEGER'], ['tg_status', 'TEXT'], ['nx_status', 'TEXT'], ['nx_conv', 'TEXT'], ['nx_error', 'TEXT'], ['seen_at', 'INTEGER'], ['tg_hidden', 'INTEGER'],
    ['paid_amt', 'INTEGER'], ['paid_at', 'INTEGER'], ['sub_at', 'INTEGER'], ['fu_status', 'TEXT'], ['fu_at', 'INTEGER'], ['fu_text', 'TEXT'], ['call', 'INTEGER'], ['blocked', 'INTEGER'], ['fu_check_n', 'INTEGER'], ['check_n', 'INTEGER'], ['skip_why', 'TEXT'], ['nx_reply_at', 'INTEGER'], ['nx_reply', 'TEXT'], ['promise_at', 'INTEGER'], ['promise_by', 'INTEGER'], ['promise_note', 'TEXT'], ['promise_told', 'INTEGER'], ['stop_at', 'INTEGER'], ['rp_top', 'INTEGER']]);
  cols('out_camps', [['sum_at', 'INTEGER']]); if (!setting('camp_sum_since')) set('camp_sum_since', Date.now()); // v2.50 the «it's over» summary: only for campaigns from now on
  D.cur().exec(`CREATE TABLE IF NOT EXISTS out_tpl(id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT, text TEXT NOT NULL, followup TEXT, by INTEGER, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS nx_convs(conv_id TEXT PRIMARY KEY, enrollment_id TEXT, student_id TEXT, course_id TEXT, last_at INTEGER, last_role TEXT, at INTEGER);
    CREATE INDEX IF NOT EXISTS nx_convs_s ON nx_convs(student_id); CREATE INDEX IF NOT EXISTS nx_convs_e ON nx_convs(enrollment_id);
    CREATE TABLE IF NOT EXISTS out_stop(student TEXT PRIMARY KEY, name TEXT, text TEXT, camp_id INTEGER, at INTEGER NOT NULL, by TEXT, undone_at INTEGER, undone_by INTEGER);`);
  cols('nx_convs', [['last_text', 'TEXT']]);
}

/* ---------------- installments: what each student owes, by group / count / month ---------------- */
const dueDay = () => Math.min(28, Math.max(1, Number(setting('inst_due_day') || 27)));
// the day an installment becomes due: the 27th of the month before its deadline (a deadline after the 15th: 9 days before it)
function dueStartOf(t) { const d = new Date(t), y = d.getUTCFullYear(), m = d.getUTCMonth(), day = d.getUTCDate(); return day <= 15 ? Date.UTC(y, m - 1, dueDay()) : t - 9 * DAY; }
const monthOf = t => new Date(t).toISOString().slice(0, 7);
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthLabel = ym => { const [y, m] = String(ym).split('-').map(Number); return m ? `${MONTHS[m - 1]} ${y}` : ym; };
const dayLabel = t => { const d = new Date(t); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
const money = (c, cur) => (c ? `${Math.round(c / 100).toLocaleString('en-US')} ${cur === 'SAR' ? 'ريال' : cur === 'EGP' ? 'جنيه' : cur || ''}`.trim() : '');
const GROUPS = { cur: '📅 قسط الشهر الحالي', late1: '⚠️ متأخر قسط واحد', late2: '🚩 متراكم (أكتر من قسط أو عدى شهر)' };

// every unpaid installment of a student inside the scope (a bundle once), and what that makes him
function instInfo(s, inScope = () => true, T = Date.now()) {
  const seen = new Set(), rows = []; let owed = 0;
  for (const e of s.enr || []) {
    if (!inScope(e)) continue; if (e.free) continue;
    if (e.bundle) { if (seen.has(e.bundle)) continue; seen.add(e.bundle); }
    owed += e.remaining || 0;
    for (const i of e.ins || []) rows.push({ d: i.d, a: i.a || 0, late: !!i.late, course: e.course, title: e.title, enr: e.id, key: `${e.bundle || e.id}:${i.d}` });
  }
  const late = rows.filter(r => r.late), cur = rows.filter(r => !r.late && T >= dueStartOf(r.d));
  const oldest = late.length ? Math.min(...late.map(r => r.d)) : null;
  const group = late.length ? (late.length === 1 && oldest + 31 * DAY >= T ? 'late1' : 'late2') : cur.length ? 'cur' : null;
  return { rows, late, cur, lateN: late.length, oldest, group, months: [...new Set(rows.map(r => monthOf(r.d)))].sort(), owed };
}
// does he match the picked filter (any of what's picked)? → the installments we aim at
function instMatch(info, q = {}) {
  const hit = new Map(), add = rs => rs.forEach(r => hit.set(r.key, r)); let any = false, ok = false;
  const groups = (q.groups || []).filter(g => GROUPS[g]), ln = (q.late_n || []).map(Number).filter(n => n >= 1), months = (q.months || []).filter(m => /^\d{4}-\d{2}$/.test(m));
  if (groups.length) { any = true; if (info.group && groups.includes(info.group)) { ok = true; add(info.group === 'cur' ? info.cur : info.late); } }
  if (ln.length) { any = true; if (info.lateN && ln.some(n => (n >= 3 ? info.lateN >= 3 : info.lateN === n))) { ok = true; add(info.late); } }
  if (months.length) { any = true; const has = months.filter(m => info.months.includes(m)); if (q.months_all ? has.length === months.length : has.length) { ok = true; add(info.rows.filter(r => months.includes(monthOf(r.d)))); } }
  if (!any) { if (!info.rows.length) return null; ok = true; add(info.rows); } // nothing picked: everyone who still owes an installment
  if (!ok || !hit.size) return null;
  const rs = [...hit.values()].sort((a, b) => a.d - b.d);
  return { target: rs.reduce((a, r) => a + r.a, 0), rows: rs };
}

/* ---------------- where a course belongs (batch) ---------------- */
function courseMap() { const m = new Map(); try { require('./modules').ensure(); for (const r of all('SELECT m.nerdio_course_id c, b.id bid, b.code FROM modules m JOIN batches b ON b.id=m.batch_id WHERE m.nerdio_course_id IS NOT NULL')) m.set(r.c, { bid: r.bid, code: r.code }); } catch { /* no modules */ } return m; }
const batchCode = id => (id ? (one('SELECT code FROM batches WHERE id=?', id) || {}).code || null : null);
// the scope of a campaign: picked modules (Nerdio courses), or the courses of the picked batches (a course not tied to any module: by the student's batch)
function scopeFn(f, cm, lmRow) {
  const cs = f.courses && f.courses.length ? new Set(f.courses) : null, bs = f.batches && f.batches.length ? new Set(f.batches.map(Number)) : null;
  return e => { if (cs) return cs.has(e.course); if (!bs) return true; const x = cm.get(e.course); return x ? bs.has(x.bid) : !!(lmRow && bs.has(Number(lmRow.batch))); };
}
const cleanTitle = t => { try { return require('./clean').cleanTitle(t || ''); } catch { return t || ''; } };

/* ---------------- who is out of a collecting campaign by default ---------------- */
function custOf(nid) { try { require('./customers').ensure(); return String(nid).startsWith('c') ? one('SELECT * FROM cust WHERE id=?', Number(String(nid).slice(1))) : one('SELECT * FROM cust WHERE nerdio_id=?', String(nid)); } catch { return null; } }
function isLead(c) { try { return !!c && require('./customers').isLeader(c); } catch { return false; } }
function openIssue(c) { if (!c) return false; try { return !!one("SELECT 1 x FROM tgc_issues WHERE status='open' AND cat IN ('complaint','problem') AND (cust_id=? OR (? IS NOT NULL AND user_id=?)) LIMIT 1", c.id, c.tg_user || null, c.tg_user || null); } catch { return false; } }

/* ---------------- the students (cached a few minutes: the picture and the sending use the same read) ---------------- */
const stuCache = new Map();
async function studentsCached(fresh) { const k = D.aid(), c = stuCache.get(k); if (!fresh && c && Date.now() - c.at < 5 * 60e3) return c.list; const list = await OR().students(); stuCache.set(k, { at: Date.now(), list }); return list; }

/* ---------------- the audience of «تحصيل» / «اشتراكات» ---------------- */
// one entry per student: { id, name, username, phone, enr, tg_link, tg_chat, tg_label, info: { target, owed, cur, batch, module, due, group, late_n, months, rows, enr_ids } }
async function audience(kind, f = {}) {
  ensure(); const lm = linkMap(), cm = courseMap(), ex = new Set((f.exclude || []).map(String)), only = f.only && f.only.length ? new Set(f.only.map(String)) : null, out = [];
  const collect = kind === 'collect', exLead = f.ex_lead ?? collect, exOpen = f.ex_open ?? collect, exFree = f.ex_free ?? collect;
  const st = await studentsCached(f.fresh);
  const stops = stopSet(), pass = (s, c) => { if (ex.has(String(s.id)) || stops.has(String(s.id)) || (only && !only.has(String(s.id)))) return false; /* v2.50 «only these» from 💰 فلوس الشهر */ /* v2.50 «ماتبعتليش تاني» */ const l = lm.get(s.id); if (l && l.ban) return false; if (exLead && isLead(c)) return false; if (exOpen && openIssue(c)) return false; return true; };
  if (collect) {
    for (const s of st) { const l = lm.get(s.id), inS = scopeFn(f, cm, l), info = instInfo(s, inS), m = instMatch(info, f.inst || {}); if (!m || !m.target) continue;
      const c = l ? custOf(s.id) : null; if (!pass(s, c)) continue;
      out.push(entry(s, l, { ...summary(s, info, m, cm, l), enr_ids: s.enr.filter(inS).map(e => e.id), paused: pausedOf(s, inS) })); }
    return out;
  }
  // «اشتراكات»: by the students' marks (or the whole batch), narrowed by modules they're in / not in
  const states0 = (f.states || []).filter(Boolean), wantHes = states0.includes('hes'), states = states0.filter(k => k !== 'hes'), allB = states.includes('all') || !states0.length, C = require('./customers'); C.ensure(); // v2.50.2 🤔 the hesitant are their own group
  let rows; if (allB) rows = C.stateRows(null, null, f.batches); else if (!states.length) rows = []; else { const seen = new Set(); rows = []; for (const k of states) for (const c of C.stateRows(null, k, f.batches)) if (!seen.has(c.id)) { seen.add(c.id); rows.push(c); } }
  const byId = new Map(st.map(s => [s.id, s])), cs = f.courses && f.courses.length ? new Set(f.courses) : null, ncs = f.not_courses && f.not_courses.length ? new Set(f.not_courses) : null;
  for (const c of rows) { const nid = c.nerdio_id || 'c' + c.id, s = byId.get(c.nerdio_id) || { id: nid, name: c.name || c.reg_name || '', username: null, phone: c.phone || null, enr: [] };
    if (cs && !s.enr.some(e => cs.has(e.course))) continue; if (ncs && s.enr.some(e => ncs.has(e.course))) continue;
    if (exFree && s.enr.length && s.enr.every(e => e.free)) continue;
    if (!pass(s, c)) continue; const l = lm.get(c.nerdio_id) || { tg: c.tg_user, chat: !!c.tg_user, label: c.code ? C.label(c) : null, batch: c.batch_id };
    const info = instInfo(s, () => true);
    out.push(entry(s, l, { target: 0, owed: info.owed, cur: s.currency || 'SAR', batch: c.bcode || batchCode(c.batch_id), module: '', due: '', group: null, late_n: info.lateN, months: info.months, enr_ids: s.enr.map(e => e.id), paused: pausedOf(s) })); }
  // v2.50.2 🤔 المترددين: got the subscription link / asked the price on the academy account in the last 45 days and didn't subscribe (known students or not)
  if (wantHes) { const have = new Set(out.map(x => String(x.id)));
    for (const h of C.hesitant(null, null, { batches: f.batches })) { const c = h.cust ? one('SELECT * FROM cust WHERE id=?', h.cust.id) : null, nid = c ? c.nerdio_id || 'c' + c.id : 'u' + h.user_id; if (have.has(String(nid))) continue;
      const s = byId.get(c && c.nerdio_id) || { id: nid, name: h.name || '', username: h.username || null, phone: null, enr: [] }; if (ncs && s.enr.some(e => ncs.has(e.course))) continue; if (!pass(s, c)) continue; have.add(String(nid));
      out.push({ ...entry(s, { tg: h.user_id, chat: true, label: c && c.code ? C.label(c) : null, batch: h.batch_id }, { target: 0, owed: 0, cur: 'SAR', batch: batchCode(h.batch_id), module: h.module || '', due: '', group: 'hes', hes: h.kind, late_n: 0, months: [], enr_ids: [] }), tg_link: h.user_id, tg_chat: true }); } }
  return out;
}
// v2.50 🟢 مضمون / 🟡 محتاج متابعة / 🔴 خطر: from what he owes now and how late he paid his last installments
function riskOf(s, info, T = Date.now()) {
  const h = [], seen = new Set(); for (const e of s.enr || []) { if (e.free) continue; const k = e.bundle || e.id; if (seen.has(k)) continue; seen.add(k); for (const x of e.hist || []) h.push(x); }
  const last = h.sort((a, b) => b.d - a.d).slice(0, 4), days = last.map(x => Math.max(0, Math.round((x.p - x.d) / DAY))), avg = days.length ? days.reduce((a, b) => a + b, 0) / days.length : null, n = last.length, ins = n > 2 ? 'أقساط' : n === 2 ? 'قسطين' : 'قسط';
  if (info.lateN >= 2 || (info.lateN && info.oldest + 31 * DAY < T)) return { k: 'r', t: '🔴 خطر', why: info.lateN >= 2 ? `عليه ${info.lateN} أقساط متأخرة` : 'قسط متأخر أكتر من شهر' };
  if (info.lateN && avg == null) return { k: 'r', t: '🔴 خطر', why: 'متأخر وما دفعش أي قسط قبل كده' };
  if (info.lateN && avg > 10) return { k: 'r', t: '🔴 خطر', why: `متأخر، وأقساطه اللي فاتت كان بيتأخر حوالي ${Math.round(avg)} يوم` };
  if (!info.lateN && avg != null && avg <= 3) return { k: 'g', t: '🟢 مضمون', why: `بيدفع في ميعاده (آخر ${n === 1 ? 'قسط' : n + ' ' + ins})` };
  return { k: 'y', t: '🟡 محتاج متابعة', why: info.lateN ? 'متأخر قسط واحد' : avg == null ? 'أول قسط ليه' : `بيتأخر حوالي ${Math.round(avg)} يوم` };
}
function summary(s, info, m, cm, l) {
  const codes = [...new Set(m.rows.map(r => (cm.get(r.course) || {}).code).filter(Boolean))];
  return { target: m.target, owed: info.owed, cur: s.currency || (s.enr.find(e => e.cur) || {}).cur || 'SAR', batch: codes.join('، ') || batchCode(l && l.batch), module: [...new Set(m.rows.map(r => cleanTitle(r.title)).filter(Boolean))].slice(0, 3).join('، '),
    due: m.rows.length ? dayLabel(m.rows[0].d) : '', group: info.group, late_n: info.lateN, months: info.months, rows: m.rows.map(r => ({ k: r.key, a: r.a, d: r.d })), risk: riskOf(s, info) };
}
function entry(s, l, info) { return { id: s.id, name: s.name || '', username: s.username || null, phone: s.phone || null, enr: s.enr || [], tg_link: l ? l.tg || null : null, tg_chat: !!(l && l.chat), tg_label: l ? l.label || null : null, info }; }
function linkMap() { try { const C = require('./customers'); C.ensure(); return new Map(all("SELECT *, (tg_user IN (SELECT user_id FROM tgc_chats) OR tg_by IN ('phone','bot')) chat FROM cust WHERE nerdio_id IS NOT NULL").map(c => [c.nerdio_id, { tg: c.tg_user, chat: !!c.chat, label: c.code ? C.label(c) : null, ban: !!c.ban, batch: c.batch_id || null }])); } catch { return new Map(); } }

// the message with the student's own details: {name} {amount} {total} {module} {due}
function fill(text, m) {
  const inf = typeof m.info === 'string' ? J(m.info) : m.info || {}, nm = (() => { try { const g = require('./v244').goodName(m.name); return g === 'دكتور' ? '' : g; } catch { return String(m.name || '').split(/\s+/)[0]; } })();
  return String(text || '').replace(/\{name\}|\{n\}|\{الاسم\}/g, nm || 'دكتور').replace(/\{amount\}|\{المبلغ\}/g, money(inf.target, inf.cur) || 'القسط').replace(/\{total\}|\{الإجمالي\}/g, money(inf.owed, inf.cur) || '')
    .replace(/\{module\}|\{المديول\}/g, inf.module || 'المديول').replace(/\{due\}|\{الميعاد\}/g, inf.due || '').replace(/[ \t]{2,}/g, ' ').trim();
}
const reachTg = s => !!(s.username || s.phone || s.tg_chat);
const reachNx = s => !String(s.id).startsWith('c') && !String(s.id).startsWith('u') && (s.enr || []).length > 0;
const chOf = f => { const c = (f.channels || []).filter(x => ['tg', 'nx'].includes(x)); return c.length ? c : ['tg']; };
function reachable(s, ch) { return (ch.includes('tg') && reachTg(s)) || (ch.includes('nx') && reachNx(s)); }

// v2.50.2 ⏸ his subscription stopped on Nerdio: which module, since when (in what the campaign is about)
function pausedOf(s, inScope = () => true) { const seen = new Set(), out = []; for (const e of s.enr || []) { if (!e.expired || e.free || !inScope(e)) continue; const k = e.bundle || e.id; if (seen.has(k)) continue; seen.add(k); out.push({ t: cleanTitle(e.title) || 'مديول', at: e.exp_at || null }); } return out.slice(0, 3); }
const pausedT = p => `⏸ اشتراك «${p.t}» متوقف${p.at ? ` من ${dayLabel(Date.parse(L.dayStr(p.at)))}` : ''}`;
// v2.50.2 the campaigns he got before: which, what day, how it went
function prevMap(ids, o = {}) { const out = new Map(); if (!ids.length) return out; ensure();
  const want = new Set(ids.map(String)), since = Date.now() - 120 * DAY;
  for (const m of all(`SELECT m.*, c.title ctitle, c.kind ckind, c.created_at cat FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE m.sent_at IS NOT NULL AND m.sent_at>?${o.except ? ' AND m.camp_id<>?' : ''}${o.before ? ' AND c.created_at<?' : ''} ORDER BY m.sent_at DESC`, since, ...(o.except ? [o.except] : []), ...(o.before ? [o.before] : []))) {
    const k = String(m.student); if (!want.has(k)) continue; const xs = out.get(k) || []; if (xs.length >= 2) continue;
    xs.push({ camp: m.camp_id, title: m.ctitle || KIND_T[m.ckind] || 'حملة', at: m.sent_at, state_t: stateOf(m).t }); out.set(k, xs); }
  return out; }
const KIND_T = { collect: 'حملة تحصيل', subs: 'حملة اشتراكات', custom: 'رسالة مخصوصة', feedback: 'رأي الطلبة', overdue: 'الأقساط المتأخرة', winback: 'اللي ما جددوش' };
const localDay = t => dayLabel(Date.parse(L.dayStr(t)));
const prevT = p => `📨 اتبعتله في «${p.title}» يوم ${localDay(p.at)} · ${p.state_t}`;
// the whole picture before anything goes: how many, the money we aim at, what they owe in all, per batch, and each student
function overview(kind, aud, f, recentSet) {
  const ch = chOf(f), by = new Map(); let target = 0, owed = 0, cur = null;
  const students = aud.map(s => { const i = s.info || {}, r = reachable(s, ch), rec = recentSet.has(s.id); cur = cur || i.cur;
    if (r && !rec) { target += i.target || 0; owed += i.owed || 0; const k = i.batch || '—', b = by.get(k) || { batch: k, n: 0, target: 0, owed: 0 }; b.n++; b.target += i.target || 0; b.owed += i.owed || 0; by.set(k, b); }
    return { id: s.id, name: s.name, batch: i.batch || '', target: i.target || 0, owed: i.owed || 0, group: i.group || null, late_n: i.late_n || 0, months: i.months || [], risk: i.risk || null, tg: ch.includes('tg') && reachTg(s), nx: ch.includes('nx') && reachNx(s), recent: rec, reach: r, paused: (i.paused || []).map(pausedT), hes: i.hes || null }; });
  { const pm = prevMap(students.map(x => x.id)); for (const x of students) x.prev = (pm.get(String(x.id)) || []).map(prevT); } // v2.50.2
  const RK = { r: 0, y: 1, g: 2 }; if (kind === 'collect') students.sort((a, b) => (RK[(a.risk || {}).k] ?? 1) - (RK[(b.risk || {}).k] ?? 1) || b.target - a.target); // v2.50 the 🔴 first
  const risk = { r: 0, y: 0, g: 0 }; for (const x of students) if (x.reach && !x.recent && x.risk) risk[x.risk.k]++;
  return { risk, sums: { target, owed, cur: cur || 'SAR', target_t: money(target, cur), owed_t: money(owed, cur) }, by_batch: [...by.values()].sort((a, b) => b.target - a.target || b.n - a.n).map(b => ({ ...b, target_t: money(b.target, cur), owed_t: money(b.owed, cur) })), students: students.slice(0, 2000) };
}

/* ---------------- Nerdio: every enrollment has its chat; the platform keeps which chat is whose ---------------- */
async function nxConvs(force) {
  ensure(); const NX = require('./nerdiomcp'); if (!NX.connected()) return 0;
  if (!force && Date.now() - Number(setting('nx_conv_at') || 0) < 20 * 60e3) return 0;
  set('nx_conv_at', Date.now()); let cursor = null, n = 0; const T = Date.now();
  for (let pg = 0; pg < 400; pg++) {
    const b = await NX.read('get:chats/dashboard', null, cursor ? { cursor } : null).catch(e => { console.error('nx convs', e.message); return null; }); if (!b) break;
    const xs = (b && (b.data || (b.body && b.body.data))) || [];
    for (const x of xs) { if (!x || !x.id) continue; const lm = x.latestMessage || null; n++;
      const lt = lm && !lm.isDeleted ? String(lm.plainText || x.latestMessagePreview || (lm.kind && lm.kind !== 'TEXT' ? `[${lm.kind}]` : '')).slice(0, 1000) || null : null; // v2.50 what he wrote (the replies list)
      run('INSERT INTO nx_convs(conv_id,enrollment_id,student_id,course_id,last_at,last_role,at,last_text) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(conv_id) DO UPDATE SET enrollment_id=excluded.enrollment_id, student_id=excluded.student_id, course_id=excluded.course_id, last_at=excluded.last_at, last_role=excluded.last_role, at=excluded.at, last_text=excluded.last_text',
        x.id, x.enrollmentId || null, (x.student && x.student.id) || null, (x.course && x.course.id) || null, x.latestMessageAt ? Date.parse(x.latestMessageAt) || null : null, lm && lm.sender ? lm.sender.role || null : null, T, lt); }
    const nc = b.nextCursor || (b.body && b.body.nextCursor), more = b.hasMore ?? (b.body && b.body.hasMore); if (!more || !nc || !xs.length) break; cursor = nc;
  }
  return n;
}
async function nxConvOf(studentId, enrIds = []) {
  const pick = () => { for (const e of enrIds) { const r = one('SELECT conv_id FROM nx_convs WHERE enrollment_id=?', e); if (r) return r.conv_id; } const r = one('SELECT conv_id FROM nx_convs WHERE student_id=? ORDER BY COALESCE(last_at,0) DESC LIMIT 1', studentId); return r ? r.conv_id : null; };
  let c = pick(); if (c) return c; await nxConvs(); return pick();
}
async function nxText(conv, text) { const NX = require('./nerdiomcp'); return NX.change('post:chats/[chatId]/messages', { chatId: conv }, { clientMessageId: crypto.randomUUID(), delta: { ops: [{ insert: String(text).replace(/\s*$/, '') + '\n' }] } }); }
// a file in the student's Nerdio chat: presigned upload → PUT → complete (any answer shape Nerdio gives)
async function nxFile(conv, file, name, mime) {
  const NX = require('./nerdiomcp'), p = await NX.change('post:chats/[chatId]/attachments', { chatId: conv }, { clientMessageId: crypto.randomUUID(), fileName: String(name || 'file').slice(0, 200), sourceMimeType: mime || 'application/octet-stream' });
  const q = (p && (p.data || p)) || {}, a = q.attachment || q.upload || q;
  const url = q.uploadUrl || q.url || q.presignedUrl || q.signedUrl || a.uploadUrl || a.url || a.presignedUrl || (q.upload && (q.upload.url || q.upload.uploadUrl));
  const id = a.id || q.attachmentId || q.id; if (!url || !id) throw err('نيرديو مادانيش لينك رفع الملف', 502);
  const hdr = q.headers || a.headers || {}, fields = q.fields || a.fields;
  if (fields && typeof fields === 'object') { const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.append(k, v); fd.append('file', new Blob([fs.readFileSync(file)], { type: mime }), name); const r = await fetch(url, { method: 'POST', body: fd, signal: AbortSignal.timeout(10 * 60e3) }); if (!r.ok) throw err(`رفع الملف لنيرديو فشل (${r.status})`, 502); }
  else { const r = await fetch(url, { method: 'PUT', headers: { 'content-type': mime, ...hdr }, body: fs.readFileSync(file), signal: AbortSignal.timeout(10 * 60e3) }); if (!r.ok) throw err(`رفع الملف لنيرديو فشل (${r.status})`, 502); }
  await NX.change('post:chat-attachments/[attachmentId]/complete', { attachmentId: id }, {}); return true;
}

/* ---------------- right before a message: still owing? (a collecting campaign) ---------------- */
async function stillOwes(m, cmp) {
  if (cmp.kind !== 'collect' || String(m.student).startsWith('c')) return { ok: true };
  const nu = await require('./csbot').userById(m.student, { strict: true }); if (!nu) return { ok: true, unknown: true }; // v2.50.2 Nerdio not answering → thrown (the message waits), never «sent unchecked»
  const s = OR().studentOf(nu, require('./v244').authorOf([nu])), f = J(cmp.filter), lm = linkMap(), inS = scopeFn(f, courseMap(), lm.get(s.id)), info = instInfo(s, inS), x = instMatch(info, f.inst || {});
  if (!x || !x.target) return { ok: false, why: 'دفع قبل ما الرسالة تتبعت' };
  const inf = J(m.info); inf.target = x.target; inf.owed = info.owed; inf.rows = x.rows.map(r => ({ k: r.key, a: r.a, d: r.d })); inf.due = x.rows.length ? dayLabel(x.rows[0].d) : inf.due;
  run('UPDATE out_msgs SET info=?, target=?, owed=? WHERE id=?', JSON.stringify(inf), x.target, info.owed, m.id); return { ok: true, info: inf };
}

/* ---------------- sending one student (first message or the follow-up) on the campaign's channels ---------------- */
async function sendOne(m, cmp, text, isFu) {
  const TU = require('./tguser'), ch = chOf({ channels: String(cmp.channels || 'tg').split(',') }), inf = J(m.info), att = cmp.att_path && fs.existsSync(cmp.att_path) ? { file: cmp.att_path, name: cmp.att_name || path.basename(cmp.att_path), mime: cmp.att_mime || 'application/octet-stream' } : null;
  let tgOk = false, nxOk = false, tgSt = m.tg_status || null, nxSt = m.nx_status || null, msgId = m.tg_msg_id || null, uid = m.tg_user || m.to_user || null, blocked = 0; const errs = [];
  if (ch.includes('tg') && (m.username || m.phone || m.to_user)) {
    try {
      const to = m.username ? '@' + m.username : m.phone, r = await TU.send(to, text, m.to_name || m.name, m.to_user); tgOk = true; tgSt = 'sent'; msgId = isFu ? msgId : r.msg_id || null; uid = r.user_id || uid;
      if (att && !isFu) { try { await TU.call('POST', '/sendfile', { user_id: uid || undefined, to: uid ? undefined : to, name: m.to_name || m.name, file: relData(att.file), caption: '' }); } catch (e) { errs.push('الملف على تليجرام: ' + e.message); } }
    } catch (e) {
      if (e.status === 429) throw e; if (e.code === 'login' || e.code === 'down') throw e;
      tgSt = e.code === 'privacy' ? 'blocked' : e.code === 'not_found' ? 'no_tg' : 'failed'; if (e.code === 'privacy') blocked = 1; errs.push('تليجرام: ' + e.message);
    }
  } else if (ch.includes('tg')) tgSt = 'no_tg';
  if (ch.includes('nx') && reachNx({ id: m.student, enr: inf.enr_ids || [1] })) {
    try { const conv = m.nx_conv || await nxConvOf(m.student, inf.enr_ids || []); if (!conv) { nxSt = 'no_conv'; errs.push('نيرديو: مالوش محادثة'); }
      else { await nxText(conv, text); nxOk = true; nxSt = 'sent'; run('UPDATE out_msgs SET nx_conv=? WHERE id=?', conv, m.id);
        if (att && !isFu) { try { await nxFile(conv, att.file, att.name, att.mime); } catch (e) { errs.push('الملف على نيرديو: ' + e.message); } } }
    } catch (e) { nxSt = 'failed'; errs.push('نيرديو: ' + e.message); }
  } else if (ch.includes('nx')) nxSt = 'none';
  return { ok: tgOk || nxOk, tgSt, nxSt, msgId, uid, blocked, error: errs.join(' · ').slice(0, 300) || null };
}
function relData(fp) { const r = path.relative(D.DATA_DIR, fp); if (r.startsWith('..') || path.isAbsolute(r)) throw err('الملف لازم يكون جوه مجلد الداتا'); return r; }

// the campaign's queue: first messages (after the start time), then the follow-ups that came due
async function sendNext(tgOk = true) {
  ensure(); const c = OR().cfg(); if (!c.on) return false;
  const hm = L.localHM(); if (!(hm >= c.from && hm < c.to)) return false;
  if (one("SELECT COUNT(*) n FROM out_msgs WHERE (sent_at>=? AND status='sent') OR fu_at>=?", L.dayStart(), L.dayStart()).n >= c.daily) return false;
  if (Date.now() < Number(setting('out_next') || 0)) return false;
  const rr = c.order === 'rr', T = Date.now(), m = one(`SELECT m.*, c.kind, c.message, c.offer, c.channels, c.att_path, c.att_name, c.att_mime, c.filter, c.followup FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE c.status='running' AND COALESCE(c.start_at,0)<=? AND (m.status='queued' OR m.fu_status='queued')${tgOk ? '' : " AND COALESCE(c.channels,'tg') NOT LIKE '%tg%'"} ORDER BY ${rr ? `(SELECT COALESCE(MAX(MAX(COALESCE(x.sent_at,0)), MAX(COALESCE(x.fu_at,0))),0) FROM out_msgs x WHERE x.camp_id=c.id), ` : ''}(m.status='queued') DESC, c.id, m.id LIMIT 1`, T); // v2.50.2 «بالتناوب»: the campaign that sent least recently goes next
  if (!m) return false;
  const gap = () => set('out_next', Date.now() + (c.gap[0] + Math.random() * Math.max(0, c.gap[1] - c.gap[0])) * 1000);
  const isFu = m.status !== 'queued';
  if (isFu) { let why = m.stop_at || stopSet().has(String(m.student)) ? 'طلب ماحدش يبعتله' : m.promise_at && !m.promise_told ? 'وعد يدفع' : null; try { require('./customers').ensure(); const ch = m.tg_user ? one('SELECT last_in_at FROM tgc_chats WHERE user_id=?', m.tg_user) : null; if (!why && (m.reply_at || m.nx_reply_at || (ch && ch.last_in_at > m.sent_at))) why = 'رد'; } catch { /* */ }
    // v2.50.2 his chat on the academy account looked at right now (not only last night's reading): answered → no follow-up
    if (!why && m.tg_user && m.tg_msg_id) { try { await tgLook([m]); if (m.reply_at || m.reply) why = 'رد'; } catch (e) { if (e.status === 429 || e.code === 'login' || e.code === 'down') { const n = (m.fu_check_n || 0) + 1; run('UPDATE out_msgs SET fu_check_n=? WHERE id=?', n, m.id); if (n < 12) { set('out_next', Date.now() + 5 * 60e3); return false; } why = 'مقدرناش نتأكد إنه ماردّش'; } } }
    if (!why) { try { const x = await stillOwes(m, m); if (!x.ok) why = 'دفع'; } catch (e) { // v2.50.2 never without the check: Nerdio doesn't answer → again in 5 minutes; still nothing after about an hour (12 tries) → this follow-up doesn't go
        const n = (m.fu_check_n || 0) + 1; run('UPDATE out_msgs SET fu_check_n=? WHERE id=?', n, m.id); if (n < 12) { set('out_next', Date.now() + 5 * 60e3); return false; } why = 'نيرديو مابيردّش'; } }
    if (why) { run("UPDATE out_msgs SET fu_status='skipped' WHERE id=?", m.id); return true; } }
  if (!isFu) { let chk; try { chk = await stillOwes(m, m); } catch (e) { const n = (m.check_n || 0) + 1; run('UPDATE out_msgs SET check_n=? WHERE id=?', n, m.id); if (n < 12) { set('out_next', Date.now() + 5 * 60e3); return false; } chk = { ok: false, why: 'نيرديو مابيردّش، فماتبعتتش من غير ما نتأكد' }; } // v2.50.2 never without the check (it used to go after 3 tries): every 5 minutes for about an hour, then this one doesn't go
    if (!chk.ok) { run("UPDATE out_msgs SET status='skipped', skip_why=? WHERE id=?", chk.why, m.id); doneCheck(); return true; }
    if (chk.info) m.info = JSON.stringify(chk.info); }
  const base = isFu ? m.followup : m.message;
  const last = (one("SELECT text FROM out_msgs WHERE status='sent' ORDER BY sent_at DESC LIMIT 1") || {}).text;
  const text = ['custom', 'feedback', 'collect', 'subs'].includes(m.kind) || isFu ? fill(base, m) : OR().compose(m.kind, m, m, OR().rng(m.id + ':' + Date.now()), last);
  if (!text) { run(isFu ? "UPDATE out_msgs SET fu_status='failed' WHERE id=?" : "UPDATE out_msgs SET status='failed', error='empty' WHERE id=?", m.id); return true; }
  let r; try { r = await sendOne(m, m, text, isFu); }
  catch (e) { if (e.status === 429) { set('out_next', Date.now() + Math.max(600, e.wait || 3600) * 1000); try { require('./health').log('outreach', e.message); } catch { /* */ } } return false; }
  if (isFu) run('UPDATE out_msgs SET fu_status=?, fu_at=?, fu_text=? WHERE id=?', r.ok ? 'sent' : 'failed', Date.now(), text, m.id);
  else run('UPDATE out_msgs SET status=?, error=?, text=?, tg_user=COALESCE(?,tg_user), tg_msg_id=?, sent_at=?, tg_status=?, nx_status=?, blocked=?, nx_error=? WHERE id=?', r.ok ? 'sent' : r.tgSt === 'no_tg' && (!r.nxSt || r.nxSt === 'none' || r.nxSt === 'no_conv') ? 'no_tg' : 'failed', r.ok ? null : r.error, text, r.uid || null, r.msgId || null, r.ok ? Date.now() : null, r.tgSt, r.nxSt, r.blocked, r.error, m.id);
  gap(); doneCheck(); return true;
}
function doneCheck() { for (const x of all("SELECT id FROM out_camps WHERE status='running'")) if (!one("SELECT 1 x FROM out_msgs WHERE camp_id=? AND (status='queued' OR fu_status='queued')", x.id) && !followupsLeft(x.id)) run("UPDATE out_camps SET status='done', done_at=? WHERE id=?", Date.now(), x.id); }
// a campaign with the follow-up on stays open until its follow-ups have had their chance
function followupsLeft(cid) { const c = one('SELECT * FROM out_camps WHERE id=?', cid); if (!c || !c.fu_on || !c.followup) return false; const days = Math.max(1, Number(c.fu_days) || 2); return !!one("SELECT 1 x FROM out_msgs WHERE camp_id=? AND status='sent' AND fu_status IS NULL AND sent_at>? LIMIT 1", cid, Date.now() - (days + 1) * DAY); }

/* ---------------- after sending: seen / answered / paid / subscribed / blocked, the follow-up and the call list ---------------- */
let resBusy = false;
/* v2.50.2 answered on the academy account, looked at directly: the chats were read fully only at night (02:00–06:00),
   so a student who answered during the day stayed «ما ردّش» (and could get the follow-up). Now: each chat's newest message (50 at a time,
   nothing is marked as read); something after our message → his messages after ours are read (once per new message). Also «شاف». */
async function tgLook(ms) {
  const TU = require('./tguser'), want = ms.filter(m => m.tg_user && m.tg_msg_id && (!m.seen_at || !m.reply)); if (!want.length) return 0;
  const ids = [...new Set(want.map(m => Number(m.tg_user)))], map = {}; let n = 0;
  for (let i = 0; i < ids.length; i += 50) { const r = await TU.call('POST', '/seen', { user_ids: ids.slice(i, i + 50) }); Object.assign(map, (r && r.seen) || {}); }
  for (const m of want) { const x = map[String(m.tg_user)]; if (!x) continue;
    if (x.read_out && x.read_out >= m.tg_msg_id && !m.seen_at) { run('UPDATE out_msgs SET seen_at=? WHERE id=? AND seen_at IS NULL', Date.now(), m.id); m.seen_at = Date.now(); }
    run('UPDATE out_msgs SET tg_hidden=? WHERE id=?', x.hidden ? 1 : 0, m.id); m.tg_hidden = x.hidden ? 1 : 0;
    if (m.reply || !x.top || x.top <= Math.max(Number(m.tg_msg_id) || 0, Number(m.rp_top) || 0)) continue; // nothing new after our message
    let his = null; try { his = (await TU.history(m.tg_user, m.tg_msg_id, 100)).filter(h => !h.out); } catch (e) { if (e.status === 429) throw e; if (x.top_out === 0) his = [{ at: x.top_at, text: x.top_text }]; else continue; } // couldn't read → again next time
    run('UPDATE out_msgs SET rp_top=? WHERE id=?', x.top, m.id); m.rp_top = x.top;
    try { require('./customers').ensure(); run('UPDATE tgc_chats SET top_id=MAX(top_id, ?) WHERE user_id=?', x.top, m.tg_user); } catch { /* the hourly reading picks the chat up too */ }
    if (!his.length) continue; const at = Number(his[0].at) || Date.now(), txt = his.map(h => String(h.text || (h.media ? `[${h.media}]` : '')).trim()).filter(Boolean).join('\n').slice(0, 1500) || null;
    run('UPDATE out_msgs SET reply_at=COALESCE(reply_at,?), reply=COALESCE(reply,?), seen_at=COALESCE(seen_at,?) WHERE id=?', at, txt, at, m.id); m.reply_at = m.reply_at || at; m.reply = m.reply || txt; m.seen_at = m.seen_at || at; n++; }
  return n;
}
async function results(force) {
  ensure(); if (resBusy) return null; resBusy = true;
  try {
    const since = Date.now() - 21 * DAY, camps = all("SELECT * FROM out_camps WHERE created_at>? AND kind IN ('collect','subs','custom','overdue','winback','feedback') AND status IN ('running','done','paused')", since); if (!camps.length) return null;
    if (!force && Date.now() - Number(setting('out_res_at') || 0) < 3600e3) return null; set('out_res_at', Date.now()); // v2.50.2 every hour (was 2)
    const ms = all(`SELECT m.*, c.kind, c.filter FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE c.id IN (${camps.map(c => c.id).join(',')}) AND m.status='sent'`); if (!ms.length) return { n: 0 };
    // answered: the reply the inbox caught, or a message from him in the account after ours (read every hour by «👥 العملاء»), or on Nerdio after ours
    try { require('./customers').ensure(); for (const m of ms) if (!m.reply_at && m.tg_user) { const ch = one('SELECT last_in_at FROM tgc_chats WHERE user_id=?', m.tg_user); if (ch && ch.last_in_at && ch.last_in_at > m.sent_at) { run('UPDATE out_msgs SET reply_at=? WHERE id=?', ch.last_in_at, m.id); m.reply_at = ch.last_in_at; } } } catch { /* no customers */ }
    try { if (ms.some(m => m.nx_conv)) { await nxConvs(true); for (const m of ms) if (m.nx_conv && !m.nx_reply_at) { const c = one('SELECT last_at, last_role, last_text FROM nx_convs WHERE conv_id=?', m.nx_conv); if (c && c.last_role === 'STUDENT' && c.last_at > m.sent_at) { run('UPDATE out_msgs SET nx_reply_at=?, nx_reply=? WHERE id=?', c.last_at, c.last_text || null, m.id); m.nx_reply = c.last_text || null; m.nx_reply_at = c.last_at; } } } } catch (e) { console.error('camp nx replies', e.message); }
    try { await tgLook(ms); } catch (e) { console.error('camp tg replies', e.message); } // v2.50.2 the academy account, looked at directly (+ «شاف»)
    // v2.50 «ماتبعتليش تاني / بطّلوا رسايل»: out of every campaign from now on (customer service sees the list and can bring him back)
    for (const m of ms) if (!m.stop_at) { const t = [m.reply, m.nx_reply].filter(Boolean).join('\n'); if (t && stopWords(t)) { markStop(m, t, 'auto'); m.stop_at = Date.now(); } }
    // paid / subscribed: the students read again from Nerdio
    let st = null; try { st = await studentsCached(true); } catch (e) { console.error('camp results', e.message); }
    if (st) { const by = new Map(st.map(s => [s.id, s])), lm = linkMap(), cm = courseMap();
      for (const m of ms) { const s = by.get(m.student); if (!s) continue; const f = J(m.filter), inf = J(m.info);
        if (m.kind === 'collect' || m.kind === 'overdue') { const keys = new Set(instInfo(s, scopeFn(f, cm, lm.get(s.id))).rows.map(r => r.key)), aim = inf.rows || [];
          const paid = aim.filter(r => !keys.has(r.k)).reduce((a, r) => a + (r.a || 0), 0); if (paid > 0 && paid !== m.paid_amt) run('UPDATE out_msgs SET paid_amt=?, paid_at=COALESCE(paid_at,?) WHERE id=?', paid, Date.now(), m.id); m.paid_amt = paid; }
        else if (m.kind === 'subs' || m.kind === 'winback') { const goal = f.goal_courses && f.goal_courses.length ? new Set(f.goal_courses) : null, had = new Set(inf.enr_ids || []);
          const ne = s.enr.find(e => (goal ? goal.has(e.course) : !had.has(e.id)) && (!e.at || e.at > m.sent_at - DAY)); if (ne && !m.sub_at) { run('UPDATE out_msgs SET sub_at=? WHERE id=?', ne.at && ne.at > m.sent_at ? ne.at : Date.now(), m.id); m.sub_at = Date.now(); } } } }
    // the follow-up (didn't answer, didn't pay / subscribe), then customer service's call list
    const byCamp = new Map(camps.map(c => [c.id, c]));
    for (const m of ms) { const c = byCamp.get(m.camp_id); if (!c) continue; const days = Math.max(1, Number(c.fu_days) || 2), answered = m.reply_at || m.nx_reply_at, done = m.paid_amt > 0 || m.sub_at;
      if (answered || done || m.blocked || m.stop_at || (m.promise_at && !m.promise_told)) continue; // v2.50 a promise to pay: customer service hears if the day passes
      if (c.fu_on && c.followup && !m.fu_status && m.sent_at < Date.now() - days * DAY) { run("UPDATE out_msgs SET fu_status='queued' WHERE id=? AND fu_status IS NULL", m.id); if (c.status === 'done') { run("UPDATE out_camps SET status='running', done_at=NULL WHERE id=?", c.id); c.status = 'running'; } }
      else if ((m.fu_status === 'sent' && m.fu_at < Date.now() - days * DAY) || (!c.fu_on && m.sent_at < Date.now() - (days + 1) * DAY)) run('UPDATE out_msgs SET call=1 WHERE id=? AND call IS NULL', m.id); }
    for (const c of camps) run('UPDATE out_camps SET res_at=? WHERE id=?', Date.now(), c.id);
    return { n: ms.length };
  } finally { resBusy = false; }
}

// one student's state in a campaign (for the list and the counts)
function stateOf(m) {
  if (m.status === 'queued') return { k: 'queued', t: '⏳ مستنية دورها' };
  if (m.status === 'skipped') return { k: 'skipped', t: m.skip_why ? `⏭ ${m.skip_why}` : '⏭ اتشالت' };
  if (m.status === 'no_tg') return { k: 'no_contact', t: '📵 مفيش طريقة نوصله' };
  if (m.status === 'failed') return { k: m.blocked ? 'blocked' : 'failed', t: m.blocked ? '⛔ قافل الرسايل أو عامل بلوك' : `✖️ ${m.error || 'فشلت'}` };
  if (m.paid_amt > 0) return { k: 'paid', t: '💰 دفع' };
  if (m.sub_at) return { k: 'subscribed', t: '✅ اشترك' };
  if (m.stop_at) return { k: 'stopped', t: '🚫 طلب ماحدش يبعتله تاني' }; // v2.50
  if (m.promise_at) return m.promise_told ? { k: 'promise_late', t: `🗓 وعد يدفع ${dayLabel(m.promise_at)} ولسه ما دفعش` } : { k: 'promised', t: `🗓 وعد يدفع ${dayLabel(m.promise_at)}` };
  if (m.reply_at || m.nx_reply_at) return { k: 'replied', t: '💬 رد (خدمة العملاء بتكمل)' };
  if (m.blocked) return { k: 'blocked', t: '⛔ قافل الرسايل أو عامل بلوك' };
  if (m.sent_at && m.sent_at < Date.now() - 2 * DAY && !m.seen_at && m.tg_hidden && m.tg_status === 'sent' && m.nx_status !== 'sent') return { k: 'likely_blocked', t: '⛔ غالبًا عامل بلوك أو مش بتوصله' };
  if (m.seen_at) return { k: 'seen', t: m.fu_status === 'sent' ? '👀 شاف وما ردش (اتبعتله متابعة)' : '👀 شاف وما ردش' };
  return { k: 'sent', t: m.fu_status === 'sent' ? '📨 اتبعت (واتبعتله متابعة)' : '📨 اتبعت' };
}
function campResults(cid) {
  ensure(); const ms = all('SELECT * FROM out_msgs WHERE camp_id=?', cid), c = one('SELECT * FROM out_camps WHERE id=?', cid) || {}, n = {};
  for (const m of ms) { const k = stateOf(m).k; n[k] = (n[k] || 0) + 1; }
  const paid = ms.reduce((a, m) => a + (m.paid_amt || 0), 0), target = ms.filter(m => m.status === 'sent' || m.status === 'queued').reduce((a, m) => a + (m.target || 0), 0), cur = c.cur || (J((ms[0] || {}).info).cur) || 'SAR';
  return { by: n, sent: ms.filter(m => m.status === 'sent').length, seen: ms.filter(m => m.seen_at).length, replied: ms.filter(m => m.reply_at || m.nx_reply_at).length, paid_n: ms.filter(m => m.paid_amt > 0).length, paid, paid_t: money(paid, cur), target, target_t: money(target, cur),
    subscribed: ms.filter(m => m.sub_at).length, fu_sent: ms.filter(m => m.fu_status === 'sent').length, fu_wait: ms.filter(m => m.fu_status === 'queued').length, call: ms.filter(m => m.call).length, blocked: ms.filter(m => ['blocked', 'likely_blocked'].includes(stateOf(m).k)).length, promised: ms.filter(m => m.promise_at && !(m.paid_amt > 0)).length, promise_late: ms.filter(m => m.promise_told && !(m.paid_amt > 0)).length, stopped: ms.filter(m => m.stop_at).length, res_at: c.res_at || null };
}
function campStudents(cid) {
  ensure(); const rows = all('SELECT * FROM out_msgs WHERE camp_id=? ORDER BY id', cid).map(m => { const inf = J(m.info), s = stateOf(m);
    return { id: m.id, student: m.student, name: m.name, batch: m.batch || inf.batch || '', target: m.target || 0, owed: m.owed || 0, target_t: money(m.target, inf.cur), owed_t: money(m.owed, inf.cur), paid_t: money(m.paid_amt, inf.cur), paid: m.paid_amt || 0,
      state: s.k, state_t: s.t, sent_at: m.sent_at, seen_at: m.seen_at, reply: m.reply || m.nx_reply || null, reply_on: m.reply ? 'tg' : m.nx_reply ? 'nx' : null, reply_at: m.reply_at || m.nx_reply_at || null, promise_at: m.promise_at || null, promise_note: m.promise_note || null, stop: !!m.stop_at, risk: inf.risk || null, tg: m.tg_status, nx: m.nx_status, fu: m.fu_status, call: !!m.call, months: inf.months || [], group: inf.group || null, paused: (inf.paused || []).map(pausedT), hes: inf.hes || null }; });
  const c = one('SELECT created_at FROM out_camps WHERE id=?', cid), pm = prevMap(rows.map(r => r.student), { except: cid, before: c ? c.created_at : null }); for (const r of rows) r.prev = (pm.get(String(r.student)) || []).map(prevT); // v2.50.2 the campaigns he got before this one
  return rows;
}

/* ---------------- v2.50 «ماتبعتليش تاني» ---------------- */
const norm = t => String(t || '').replace(/[\u0640\u064B-\u065F]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();
const STOP_RE = [/(بطل|بطلو|بطلوا|كفايه|كفايا|وقف|وقفو|وقفوا)\s*(\S+\s*){0,2}(رسايل|رسائل|الرسايل|الرسائل|ترسلو|تبعتو|تبعتوا|ازعاج)/, /(لا|ما|م)\s?(تبعتو|تبعتوا|تبعت|ترسلو|ترسلوا|ترسل|تراسلو|تراسلوني|تكلموني|تكلمني)\s?(لي|ليا|ليه|ليش|ني)?\s*(\S+\s*){0,1}(تاني|ثاني|مره تانيه|مره ثانيه|خلاص|نهائي|نهائيا|ابدا|بعد كده|بعد كدا)/,
  /(ما|م|مش)\s?(ابغي|ابغا|ابي|عايز|عاوز|حابب|ابغى)\s?(رسايل|رسائل|اي رسايل|اي رسائل)/, /(امسح|امسحو|امسحوا|احذف|احذفو|احذفوا|شيل|شيلو|شيلوا)\s?(رقمي|اسمي|رقمي من عندكم)/, /\b(stop|unsubscribe)\b/];
const stopWords = t => { const x = norm(t); return STOP_RE.some(re => re.test(x)); };
function stopSet() { ensure(); return new Set(all('SELECT student FROM out_stop WHERE undone_at IS NULL').map(r => String(r.student))); }
function markStop(m, text, by) { ensure(); run('UPDATE out_msgs SET stop_at=COALESCE(stop_at,?), fu_status=CASE WHEN fu_status=\'queued\' THEN \'skipped\' ELSE fu_status END WHERE id=?', Date.now(), m.id);
  run('INSERT INTO out_stop(student,name,text,camp_id,at,by) VALUES(?,?,?,?,?,?) ON CONFLICT(student) DO UPDATE SET text=excluded.text, camp_id=excluded.camp_id, at=excluded.at, by=excluded.by, undone_at=NULL, undone_by=NULL', String(m.student), m.name || null, String(text || '').slice(0, 500), m.camp_id || null, Date.now(), String(by || 'auto')); }
function stopList() { ensure(); return all('SELECT s.*, u.name undone_name FROM out_stop s LEFT JOIN users u ON u.id=s.undone_by ORDER BY (s.undone_at IS NULL) DESC, s.at DESC LIMIT 300').map(r => ({ ...r, text: r.text ? String(r.text).replace(/(\+?\d[\d\s-]{7,}\d)/g, '[رقم مخفي]') : null })); }
function stopUndo(u, student) { ensure(); const r = one('SELECT * FROM out_stop WHERE student=?', String(student)); if (!r) throw err('مش موجود في القايمة', 404); run('UPDATE out_stop SET undone_at=?, undone_by=? WHERE student=?', Date.now(), u ? u.id : null, String(student)); run('UPDATE out_msgs SET stop_at=NULL WHERE student=?', String(student)); return { ok: true }; }
function stopAdd(u, msgId) { ensure(); const m = one('SELECT * FROM out_msgs WHERE id=?', Number(msgId)); if (!m) throw err('مش موجود', 404); markStop(m, m.reply || m.nx_reply || '', u ? u.name || 'cs' : 'cs'); return { ok: true }; }

/* ---------------- v2.50 a promise to pay («هدفع يوم 10»): customer service sets it; the day passes unpaid → customer service hears ---------------- */
function setPromise(u, msgId, date, note) {
  ensure(); const m = one('SELECT * FROM out_msgs WHERE id=?', Number(msgId)); if (!m) throw err('مش موجود', 404);
  if (!date) { run('UPDATE out_msgs SET promise_at=NULL, promise_by=NULL, promise_note=NULL, promise_told=NULL WHERE id=?', m.id); return { ok: true, cleared: true }; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) throw err('التاريخ غلط'); const at = Date.parse(`${date}T21:00:00Z`); // the end of that day (Saudi / Egypt)
  if (!(at > Date.now() - DAY) || at > Date.now() + 75 * DAY) throw err('الميعاد لازم يكون من النهارده لحد شهرين ونص');
  run('UPDATE out_msgs SET promise_at=?, promise_by=?, promise_note=?, promise_told=NULL, call=NULL WHERE id=?', at, u ? u.id : null, String(note || '').slice(0, 300) || null, m.id);
  D.audit && u && D.audit(u.id, 'camp_promise', { msg: m.id, date }); return { ok: true, promise_at: at };
}
async function promiseTick() {
  ensure(); const due = () => all("SELECT m.*, c.kind FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE m.promise_at IS NOT NULL AND m.promise_at<? AND m.promise_told IS NULL AND COALESCE(m.paid_amt,0)=0", Date.now());
  if (!due().length) return 0; try { await results(true); } catch (e) { console.error('promise results', e.message); }
  const xs = due().filter(m => Number(run('UPDATE out_msgs SET promise_told=?, call=1 WHERE id=? AND promise_told IS NULL', Date.now(), m.id).changes) > 0); if (!xs.length) return 0; // claimed once, whoever runs it
  const bot = require('./bot'), lines = xs.slice(0, 30).map(m => `• ${m.name || ''}${m.batch ? ` (دفعة ${m.batch})` : ''}: وعد يدفع ${dayLabel(m.promise_at)}${m.promise_note ? ` — ${m.promise_note}` : ''}`);
  const t = `🗓 ${xs.length === 1 ? 'طالب وعد يدفع وعدّى الميعاد ولسه ما دفعش' : `${xs.length} طلبة وعدوا يدفعوا وعدّى الميعاد ولسه ما دفعوش`}:\n${lines.join('\n')}${xs.length > 30 ? '\n…' : ''}\nهتلاقيهم في «📞 محتاجين مكالمة» في الحملة.`;
  for (const r of all("SELECT DISTINCT tg_id FROM users WHERE role IN ('cs','admin') AND active=1 AND tg_id IS NOT NULL")) await bot.send(r.tg_id, t).catch(() => null);
  return xs.length;
}

/* ---------------- «ابعتلي أنا الأول»: the message lands in the academy account's own Saved Messages ---------------- */
async function testSend(kind, f, sampleOf) {
  const TU = require('./tguser'); if (!await TU.ready()) throw err('حساب تليجرام الأكاديمية مش متسجل دخول');
  const s = sampleOf || { name: 'محمد', info: { target: 35000, owed: 70000, cur: 'SAR', module: 'المديول', due: '5 يناير' } };
  const text = fill(f.message || '', s); if (!text) throw err('اكتب الرسالة');
  const head = `🧪 تجربة (زي ما هتوصل لـ ${s.name || 'طالب'}):`; await TU.send('me', `${head}\n\n${text}`);
  if (f.followup && f.fu_on !== false) await TU.send('me', `🧪 رسالة المتابعة (بعد ${Math.max(1, Number(f.fu_days) || 2)} يوم للي ما ردش ولا دفع):\n\n${fill(f.followup, s)}`);
  const att = f.att_path && fs.existsSync(f.att_path) ? f.att_path : null; if (att) await TU.call('POST', '/sendfile', { to: 'me', file: relData(att), caption: '🧪 الملف اللي هيتبعت مع الرسالة' });
  return { ok: true, to: 'Saved Messages' };
}

/* ---------------- a file with the campaign (the schedule): kept under the data folder ---------------- */
function saveAtt(file) {
  if (!file || !file.buf || !file.buf.length) throw err('مفيش ملف'); if (file.buf.length > 45 * 1024 * 1024) throw err('الملف أكبر من 45 ميجا');
  const ok = /^(image\/|application\/pdf)/i.test(file.mime || '') || /\.(pdf|png|jpe?g|webp)$/i.test(file.name || ''); if (!ok) throw err('الملف لازم يكون صورة أو PDF');
  const dir = path.join(D.DATA_DIR, 'outreach'); fs.mkdirSync(dir, { recursive: true }); const name = String(file.name || 'file').replace(/[^\w.\-\u0600-\u06FF ]+/g, '_').slice(-80);
  const fp = path.join(dir, `a${D.aid()}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${name.replace(/\s+/g, '_')}`); fs.writeFileSync(fp, file.buf);
  return { token: path.basename(fp), name, mime: file.mime || (/\.pdf$/i.test(name) ? 'application/pdf' : 'image/jpeg') };
}
function attOf(token) { const t = String(token || ''); if (!/^a\d+-\d+-[0-9a-f]{8}-[\w.\-\u0600-\u06FF]+$/.test(t) || !t.startsWith(`a${D.aid()}-`)) return null; const fp = path.join(D.DATA_DIR, 'outreach', t); return fs.existsSync(fp) ? fp : null; }

/* ---------------- saved messages ---------------- */
function tpls() { ensure(); return all('SELECT t.*, u.name by_name FROM out_tpl t LEFT JOIN users u ON u.id=t.by ORDER BY t.id DESC LIMIT 200'); }
function tplSave(u, b) { ensure(); const name = String(b.name || '').trim().slice(0, 60), text = String(b.text || '').trim().slice(0, 3000); if (!name) throw err('اكتب اسم للرسالة'); if (!text) throw err('اكتب الرسالة');
  const o = one('SELECT id FROM out_tpl WHERE name=?', name); if (o) run('UPDATE out_tpl SET text=?, followup=?, kind=?, by=?, at=? WHERE id=?', text, String(b.followup || '').slice(0, 3000) || null, b.kind || null, u ? u.id : null, Date.now(), o.id);
  else run('INSERT INTO out_tpl(name,kind,text,followup,by,at) VALUES(?,?,?,?,?,?)', name, b.kind || null, text, String(b.followup || '').slice(0, 3000) || null, u ? u.id : null, Date.now()); return tpls(); }
function tplDel(id) { ensure(); run('DELETE FROM out_tpl WHERE id=?', Number(id)); return tpls(); }

// the morning report's line per campaign (also for Claude through the MCP)
function reportLines() {
  ensure(); const cs = all("SELECT * FROM out_camps WHERE kind IN ('collect','subs') AND (status IN ('running','paused') OR done_at>?) ORDER BY id DESC LIMIT 20", Date.now() - 3 * DAY); if (!cs.length) return [];
  return cs.map(c => { const r = campResults(c.id); return `${c.title || OR().KIND_L[c.kind]} | اتبعت ${r.sent} | شاف ${r.seen} | رد ${r.replied} | ${c.kind === 'collect' ? `دفع ${r.paid_n} (${r.paid_t || 0} من ${r.target_t || 0})` : `اشترك ${r.subscribed}`} | متابعة ${r.fu_sent} | مكالمات ${r.call}`; });
}

// v2.50 a campaign is over (its follow-ups had their chance): its summary to the admins on the team bot
async function doneSummaries() {
  ensure(); const since = Number(setting('camp_sum_since') || Date.now()), cs = all("SELECT * FROM out_camps WHERE status='done' AND sum_at IS NULL AND kind IN ('collect','subs','custom') AND done_at>=? AND created_at>=?", Date.now() - 3 * DAY, since - DAY); if (!cs.length) return 0;
  try { await results(true); } catch (e) { console.error('camp sum results', e.message); }
  const bot = require('./bot'), adm = [...new Set(all("SELECT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL").map(x => String(x.tg_id)))]; let n = 0;
  for (const c0 of cs) { const c = one('SELECT * FROM out_camps WHERE id=?', c0.id); if (!c || c.status !== 'done' || c.sum_at) continue; if (!Number(run('UPDATE out_camps SET sum_at=? WHERE id=? AND sum_at IS NULL', Date.now(), c.id).changes)) continue; // once
    const r = campResults(c.id), t = `📣 حملة «${c.title || OR().KIND_L[c.kind]}» خلصت\nاتبعت ${r.sent} · شاف ${r.seen} · رد ${r.replied}\n${c.kind === 'collect' ? `💰 دفع ${r.paid_n} (${r.paid_t || 0} من ${r.target_t || 0})` : c.kind === 'subs' ? `✅ اشترك ${r.subscribed}` : ''}${r.promised ? `\n🗓 وعدوا يدفعوا: ${r.promised}` : ''}\n🔁 متابعة ${r.fu_sent} · 📞 محتاجين مكالمة ${r.call} · ⛔ بلوك ${r.blocked}${r.stopped ? ` · 🚫 طلبوا ماحدش يبعتلهم ${r.stopped}` : ''}`;
    for (const a of adm) await bot.send(a, t.replace(/\n\n/g, '\n')).catch(() => null); n++; }
  return n;
}
const lastTick = new Map(); // per academy
async function tick() { const aid = D.aid(); if (Date.now() - (lastTick.get(aid) || 0) < 10 * 60e3) return; lastTick.set(aid, Date.now()); try { await results(); } catch (e) { console.error('camp results', e.message); } try { await doneSummaries(); } catch (e) { console.error('camp summary', e.message); } try { await promiseTick(); } catch (e) { console.error('camp promises', e.message); } }

module.exports = { riskOf, ensure, dueStartOf, monthOf, monthLabel, dayLabel, instInfo, instMatch, GROUPS, scopeFn, courseMap, audience, fill, overview, reachTg, reachNx, reachable, chOf, nxConvs, nxConvOf, nxText, nxFile, stillOwes, sendOne, sendNext, results, stateOf, campResults, campStudents, testSend, saveAtt, attOf, tpls, tplSave, tplDel, reportLines, tick, doneSummaries, promiseTick, setPromise, stopWords, markStop, stopSet, stopList, stopUndo, stopAdd, money, studentsCached, tgLook, _cache: stuCache };
