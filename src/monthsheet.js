'use strict';
/* v2.52 «📒 كشف الشهر»: one sheet per month per academy (the owner and the academy's admin; never the supervisors).
   • the doctors (each with what makes his amount: lectures by type, extra, bonuses, deductions) and the team's salaries
     (followers and customer service; the supervisors and the admin take none here), the month's AI cost, the monthly commitments
     (recurring: rent, a subscription…), and the payments / expenses outside the platform (a doctor who isn't on it, a purchase…).
   • a lecture counts in the month it was delivered; anything already in an approved sheet is never counted again.
     The very first sheet takes everything still unsettled (so nothing from before is lost).
   • before the month is confirmed: an addition / deduction beside anyone (written on his account too), refresh, cancel.
   • at midnight of the 1st the last month's draft is made and goes to the owner (and to the academy's admin outside academy 1).
   • «✅ تأكيد الشهر»: it's frozen; whatever isn't paid becomes a debt in «💳 ديون لسه ما تسددتش» until it's marked paid;
     each person is told «بدأنا شهر جديد… ليك عند الشركة كذا». Settling accounts on the finance page stays a separate step.
   • «تم السداد / لم يسدد بعد» per person or for many at once; every month is kept; Excel / PDF from the page. */
const D = require('./db');
const L = require('./logic');
const { one, all, run, setting } = D;
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const isMonth = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''));
const prevMonth = (m = L.dayStr().slice(0, 7)) => { const [y, mo] = m.split('-').map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`; };
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const mLabel = m => { const [y, mo] = String(m).split('-').map(Number); return mo ? `${MONTHS[mo - 1]} ${y}` : m; };
const r2 = v => Math.round((Number(v) || 0) * 100) / 100;
const egp = v => `${Math.round(Number(v) || 0).toLocaleString('en-US')} جنيه`;
const J = (s, d = {}) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };

let ready = null;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid();
  D.cur().exec(`CREATE TABLE IF NOT EXISTS ms_sheets(id INTEGER PRIMARY KEY, month TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'draft', first INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, built_at INTEGER, approved_at INTEGER, approved_by INTEGER, told_at INTEGER);
    CREATE TABLE IF NOT EXISTS ms_rows(id INTEGER PRIMARY KEY, sheet_id INTEGER NOT NULL, kind TEXT NOT NULL, ref INTEGER NOT NULL, name TEXT, role TEXT, base REAL NOT NULL DEFAULT 0, adj REAL NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0, cur TEXT NOT NULL DEFAULT 'EGP', detail TEXT, items TEXT, paid INTEGER NOT NULL DEFAULT 0, paid_at INTEGER, paid_by INTEGER, UNIQUE(sheet_id, kind, ref));
    CREATE TABLE IF NOT EXISTS ms_items(kind TEXT NOT NULL, item INTEGER NOT NULL, sheet_id INTEGER NOT NULL, PRIMARY KEY(kind, item));
    CREATE TABLE IF NOT EXISTS ms_adj(id INTEGER PRIMARY KEY, sheet_id INTEGER NOT NULL, user_id INTEGER NOT NULL, amount REAL NOT NULL, note TEXT, rec_kind TEXT, rec_id INTEGER, by INTEGER, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ms_commit(id INTEGER PRIMARY KEY, name TEXT NOT NULL, amount REAL NOT NULL, cur TEXT NOT NULL DEFAULT 'EGP', note TEXT, active INTEGER NOT NULL DEFAULT 1, by INTEGER, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ms_ext(id INTEGER PRIMARY KEY, month TEXT NOT NULL, name TEXT NOT NULL, amount REAL NOT NULL, cur TEXT NOT NULL DEFAULT 'EGP', note TEXT, kind TEXT NOT NULL DEFAULT 'pay', paid INTEGER NOT NULL DEFAULT 0, paid_at INTEGER, by INTEGER, at INTEGER NOT NULL);`);
  if (!setting('ms_installed')) run("INSERT INTO settings(key,value) VALUES('ms_installed',?) ON CONFLICT(key) DO NOTHING", String(Date.now())); // the first automatic draft: the month that ends after the update (or a week before it at most)
}
const can = u => !!u && u.role === 'admin'; // the owner (role admin + owner_id) and the academy's admin
const need = u => { if (!can(u)) throw err('كشف الشهر للمالك وأدمن الأكاديمية بس', 403); };
const sheetOf = m => one('SELECT * FROM ms_sheets WHERE month=?', m);
// items before this point that were settled already never come in (the first sheet takes only what is still unsettled)
const since = () => Number(setting('ms_since') || 0);
const settleOk = col => `(${col} IS NULL OR ${col} IN (SELECT id FROM settlements WHERE created_at>=${since() || 9e15}))`;

/* ---------------- what one person is owed for the month ---------------- */
function personItems(u, m, first) {
  const { to } = L.monthWin(m), used = k => `NOT EXISTS (SELECT 1 FROM ms_items mi WHERE mi.kind='${k}' AND mi.item=x.id)`;
  const lecs = u.role === 'doctor' ? all(`SELECT x.id, x.name, x.type, x.price, MAX(x.video_at, x.q_at) at FROM lectures x WHERE x.doctor_id=? AND ${L.realB('x.batch_id')} AND x.video_at IS NOT NULL AND x.q_at IS NOT NULL AND MAX(x.video_at, x.q_at)<? AND ${used('l')} AND ${first ? 'x.settlement_id IS NULL' : settleOk('x.settlement_id')}`, u.id, to) : [];
  const extra = all(`SELECT x.id, x.note, x.amount, x.created_at at FROM extra_pay x WHERE x.user_id=? AND x.created_at<? AND ${used('x')} AND ${first ? 'x.settlement_id IS NULL' : settleOk('x.settlement_id')}`, u.id, to);
  const bons = all(`SELECT x.id, x.note, x.amount, x.created_at at FROM bonuses x WHERE x.user_id=? AND x.created_at<? AND ${used('b')} AND ${first ? 'x.settlement_id IS NULL' : settleOk('x.settlement_id')}`, u.id, to);
  const pens = all(`SELECT x.id, x.reason note, x.amount, COALESCE(x.decided_at, x.created_at) at FROM penalties x WHERE x.user_id=? AND x.status='approved' AND x.amount>0 AND COALESCE(x.decided_at, x.created_at)<? AND ${used('p')} AND ${first ? 'x.settlement_id IS NULL' : settleOk('x.settlement_id')}`, u.id, to);
  const salary = u.role === 'coordinator' || u.role === 'cs' ? Number(u.salary) || 0 : 0; // the supervisors and the admin: «ليهم حساب تاني»
  const byType = {}; for (const l of lecs) { const t = (byType[l.type] ||= { n: 0, sum: 0 }); t.n++; t.sum += Number(l.price) || 0; }
  const sum = xs => xs.reduce((a, x) => a + (Number(x.amount) || 0), 0), lsum = lecs.reduce((a, l) => a + (Number(l.price) || 0), 0);
  const base = r2(lsum + salary + sum(extra) + sum(bons) - sum(pens));
  return { base, detail: { lectures: lecs.length, lec_sum: r2(lsum), byType, salary, extra: r2(sum(extra)), extra_n: extra.length, bonus: r2(sum(bons)), deduct: r2(sum(pens)), pens: pens.slice(0, 20).map(p => ({ note: String(p.note || '').slice(0, 80), a: p.amount })), extras: extra.slice(0, 20).map(x => ({ note: String(x.note || '').slice(0, 80), a: x.amount })) },
    items: { l: lecs.map(x => x.id), x: extra.map(x => x.id), b: bons.map(x => x.id), p: pens.map(x => x.id) } };
}

/* ---------------- build / refresh the draft (adjustments and paid marks stay) ---------------- */
function build(m, o = {}) {
  ensure(); if (!isMonth(m)) throw err('الشهر غلط');
  let sh = sheetOf(m); if (sh && sh.status === 'approved') return sh;
  const T = Date.now();
  if (!sh) { const first = !one("SELECT 1 x FROM ms_sheets WHERE status='approved'") && !one('SELECT 1 x FROM ms_sheets') ? 1 : 0; if (first && !since()) run("INSERT INTO settings(key,value) VALUES('ms_since',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(T));
    run('INSERT OR IGNORE INTO ms_sheets(month,status,first,created_at) VALUES(?,?,?,?)', m, 'draft', first, T); sh = sheetOf(m); }
  const keep = new Map(all('SELECT * FROM ms_rows WHERE sheet_id=?', sh.id).map(r => [`${r.kind}:${r.ref}`, r])), seen = new Set();
  const put = (kind, ref, name, role, base, cur, detail, items) => { const k = `${kind}:${ref}`, old = keep.get(k); seen.add(k);
    const adj = r2((one('SELECT SUM(amount) s FROM ms_adj WHERE sheet_id=? AND user_id=?', sh.id, ref) || {}).s || 0), total = r2(base); // the adjustment is already inside the base (it's on his account)
    if (old) run('UPDATE ms_rows SET name=?, role=?, base=?, adj=?, total=?, cur=?, detail=?, items=? WHERE id=?', name, role, r2(base), kind === 'doctor' || kind === 'staff' ? adj : 0, total, cur, JSON.stringify(detail || {}), JSON.stringify(items || {}), old.id);
    else run('INSERT INTO ms_rows(sheet_id,kind,ref,name,role,base,adj,total,cur,detail,items) VALUES(?,?,?,?,?,?,?,?,?,?,?)', sh.id, kind, ref, name, role, r2(base), kind === 'doctor' || kind === 'staff' ? adj : 0, total, cur, JSON.stringify(detail || {}), JSON.stringify(items || {})); };
  for (const u of all("SELECT id, name, role, salary, active FROM users WHERE role IN ('doctor','coordinator','cs') AND owner_id IS NULL ORDER BY role, name")) {
    const x = personItems(u, m, !!sh.first); if (!u.active && !x.base && !x.items.l.length && !x.items.x.length) continue;
    if (u.role === 'doctor' && !x.base && !x.items.l.length && !x.items.x.length && !x.items.b.length && !x.items.p.length) continue; // a doctor with nothing this month isn't listed
    if (u.role !== 'doctor' && !x.base && !x.items.x.length && !x.items.b.length && !x.items.p.length) continue; // no salary and nothing else: not listed
    put(u.role === 'doctor' ? 'doctor' : 'staff', u.id, u.name, u.role, x.base, 'EGP', x.detail, x.items);
  }
  // the month's AI cost (USD)
  try { const { from, to } = L.monthWin(m), d0 = L.dayStr(from), d1 = L.dayStr(to - 1); require('./claude').usage(); const c = (one('SELECT SUM(cost) c, SUM(calls) n FROM ai_usage WHERE day>=? AND day<=?', d0, d1) || {}); if (c.c > 0) put('ai', 0, 'تكاليف الـAI', null, c.c, 'USD', { calls: c.n || 0 }, null); } catch { /* no AI here */ }
  for (const c of all('SELECT * FROM ms_commit WHERE active=1 ORDER BY id')) put('commit', c.id, c.name, null, c.amount, c.cur || 'EGP', { note: c.note || null }, null);
  for (const e of all('SELECT * FROM ms_ext WHERE month=? ORDER BY id', m)) { put('ext', e.id, e.name, e.kind, e.amount, e.cur || 'EGP', { note: e.note || null, kind: e.kind }, null); run('UPDATE ms_rows SET paid=?, paid_at=? WHERE sheet_id=? AND kind=? AND ref=?', e.paid ? 1 : 0, e.paid_at || null, sh.id, 'ext', e.id); }
  for (const [k, r] of keep) if (!seen.has(k)) run('DELETE FROM ms_rows WHERE id=?', r.id); // nothing left for him (a lecture moved, an expense deleted)
  run('UPDATE ms_sheets SET built_at=? WHERE id=?', T, sh.id);
  if (o.audit) D.audit && D.audit(o.audit, 'ms_build', { month: m });
  return sheetOf(m);
}

/* ---------------- reading ---------------- */
function totals(rows) { const t = {}; for (const r of rows) { const c = r.cur || 'EGP'; (t[c] ||= { total: 0, paid: 0, unpaid: 0 }); t[c].total = r2(t[c].total + r.total); if (r.paid) t[c].paid = r2(t[c].paid + r.total); else t[c].unpaid = r2(t[c].unpaid + r.total); } return t; }
function view(u, m) {
  need(u); ensure(); const months = all('SELECT month, status, approved_at FROM ms_sheets ORDER BY month DESC LIMIT 36');
  m = isMonth(m) ? m : (months[0] || {}).month || L.dayStr().slice(0, 7); const sh = sheetOf(m); // nothing is made by opening the page
  const rows = sh ? all('SELECT * FROM ms_rows WHERE sheet_id=? ORDER BY CASE kind WHEN \'doctor\' THEN 0 WHEN \'staff\' THEN 1 WHEN \'ai\' THEN 2 WHEN \'commit\' THEN 3 ELSE 4 END, total DESC, name', sh.id).map(r => ({ ...r, detail: J(r.detail), items: undefined, paid_name: r.paid_by ? (one('SELECT name FROM users WHERE id=?', r.paid_by) || {}).name || null : null })) : [];
  const adj = sh ? all('SELECT a.*, b.name by_name FROM ms_adj a LEFT JOIN users b ON b.id=a.by WHERE a.sheet_id=? ORDER BY a.id', sh.id) : [];
  return { month: m, label: mLabel(m), sheet: sh ? { ...sh, approved_name: sh.approved_by ? (one('SELECT name FROM users WHERE id=?', sh.approved_by) || {}).name || null : null } : null, months: [...new Set([m, ...months.map(x => x.month)])].sort().reverse().map(x => ({ month: x, label: mLabel(x), status: (months.find(y => y.month === x) || {}).status || null })),
    rows, adj, totals: totals(rows), commits: all('SELECT * FROM ms_commit ORDER BY active DESC, id'), debts: debts(), can_approve: !!sh && sh.status === 'draft', owner: !!u.owner_id };
}
// «💳 ديون لسه ما تسددتش»: what approved months still owe (person, AI, commitments, outside payments)
function debts() { ensure(); return all("SELECT r.id, r.kind, r.ref, r.name, r.role, r.total, r.cur, s.month FROM ms_rows r JOIN ms_sheets s ON s.id=r.sheet_id WHERE s.status='approved' AND r.paid=0 AND r.total>0 ORDER BY s.month, r.kind, r.name").map(r => ({ ...r, label: mLabel(r.month) })); }

/* ---------------- changing a draft ---------------- */
function draftOf(m) { ensure(); const sh = sheetOf(m) || build(m); if (sh.status !== 'draft') throw err('الشهر ده اتأكد خلاص ومينفعش يتغيّر'); return sh; }
// an addition / deduction beside a person: written on his account (extra / a deduction) dated inside the month, so it's in the sheet and in his finance
function addAdj(u, m, b) {
  need(u); const sh = draftOf(m), uid = Number(b.user_id), amt = r2(b.amount), note = String(b.note || '').trim().slice(0, 200), p = one("SELECT id, name, role FROM users WHERE id=? AND role IN ('doctor','coordinator','cs')", uid);
  if (!p) throw err('الشخص مش موجود'); if (!amt) throw err('اكتب المبلغ (بالسالب للخصم)'); if (note.length < 2) throw err('اكتب السبب');
  const at = L.monthWin(m).to - 60e3, why = `كشف ${mLabel(m)}: ${note}`; let rk, rid;
  if (amt > 0) { rk = 'extra'; rid = Number(run('INSERT INTO extra_pay(user_id,amount,note,by,created_at) VALUES(?,?,?,?,?)', uid, amt, why, u.id, at).lastInsertRowid); }
  else { rk = 'pen'; rid = Number(run("INSERT INTO penalties(user_id,reason,kind,amount,status,proposed_by,decided_by,created_at,decided_at) VALUES(?,?,'sheet',?,'approved',?,?,?,?)", uid, why, -amt, u.id, u.id, at, at).lastInsertRowid); }
  run('INSERT INTO ms_adj(sheet_id,user_id,amount,note,rec_kind,rec_id,by,at) VALUES(?,?,?,?,?,?,?,?)', sh.id, uid, amt, note, rk, rid, u.id, Date.now());
  D.audit && D.audit(u.id, 'ms_adj', { month: m, user: uid, amount: amt }); build(m); return view(u, m);
}
function delAdj(u, id) {
  need(u); ensure(); const a = one('SELECT * FROM ms_adj WHERE id=?', Number(id)); if (!a) throw err('مش موجود', 404); const sh = one('SELECT * FROM ms_sheets WHERE id=?', a.sheet_id); if (!sh || sh.status !== 'draft') throw err('الشهر اتأكد خلاص');
  if (a.rec_kind === 'extra') { const x = one('SELECT settlement_id FROM extra_pay WHERE id=?', a.rec_id); if (x && x.settlement_id) throw err('المبلغ ده اتسوّى في الحسابات خلاص'); run('DELETE FROM extra_pay WHERE id=?', a.rec_id); }
  if (a.rec_kind === 'pen') { const x = one('SELECT settlement_id FROM penalties WHERE id=?', a.rec_id); if (x && x.settlement_id) throw err('الخصم ده اتسوّى في الحسابات خلاص'); run('DELETE FROM penalties WHERE id=?', a.rec_id); }
  run('DELETE FROM ms_adj WHERE id=?', a.id); D.audit && D.audit(u.id, 'ms_adj_del', { month: sh.month, user: a.user_id, amount: a.amount }); build(sh.month); return view(u, sh.month);
}
function saveExt(u, m, b) {
  need(u); ensure(); if (!isMonth(m)) throw err('الشهر غلط'); const sh = sheetOf(m); if (sh && sh.status !== 'draft') throw err('الشهر ده اتأكد خلاص: ضيفه على الشهر اللي بعده');
  const name = String(b.name || '').trim().slice(0, 80), amount = r2(b.amount), cur = ['EGP', 'SAR', 'USD'].includes(b.cur) ? b.cur : 'EGP', note = String(b.note || '').trim().slice(0, 200) || null, kind = b.kind === 'exp' ? 'exp' : 'pay';
  if (name.length < 2) throw err('اكتب الاسم'); if (!(amount > 0)) throw err('اكتب المبلغ');
  if (b.id) { const e = one('SELECT * FROM ms_ext WHERE id=? AND month=?', Number(b.id), m); if (!e) throw err('مش موجود', 404); run('UPDATE ms_ext SET name=?, amount=?, cur=?, note=?, kind=? WHERE id=?', name, amount, cur, note, kind, e.id); }
  else run('INSERT INTO ms_ext(month,name,amount,cur,note,kind,by,at) VALUES(?,?,?,?,?,?,?,?)', m, name, amount, cur, note, kind, u.id, Date.now());
  D.audit && D.audit(u.id, 'ms_ext', { month: m, name, amount }); build(m); return view(u, m);
}
function delExt(u, id) { need(u); ensure(); const e = one('SELECT * FROM ms_ext WHERE id=?', Number(id)); if (!e) throw err('مش موجود', 404); const sh = sheetOf(e.month); if (sh && sh.status !== 'draft') throw err('الشهر اتأكد خلاص'); run('DELETE FROM ms_ext WHERE id=?', e.id); if (sh) build(e.month); return view(u, e.month); }
function saveCommit(u, b) {
  need(u); ensure(); const name = String(b.name || '').trim().slice(0, 80), amount = r2(b.amount), cur = ['EGP', 'SAR', 'USD'].includes(b.cur) ? b.cur : 'EGP', note = String(b.note || '').trim().slice(0, 200) || null;
  if (b.id && b.active != null && !b.name) run('UPDATE ms_commit SET active=? WHERE id=?', b.active ? 1 : 0, Number(b.id));
  else { if (name.length < 2) throw err('اكتب اسم الالتزام'); if (!(amount > 0)) throw err('اكتب المبلغ'); if (b.id) run('UPDATE ms_commit SET name=?, amount=?, cur=?, note=? WHERE id=?', name, amount, cur, note, Number(b.id)); else run('INSERT INTO ms_commit(name,amount,cur,note,by,at) VALUES(?,?,?,?,?,?)', name, amount, cur, note, u.id, Date.now()); }
  for (const s of all("SELECT month FROM ms_sheets WHERE status='draft'")) build(s.month); // the open draft follows
  D.audit && D.audit(u.id, 'ms_commit', { name, amount }); return all('SELECT * FROM ms_commit ORDER BY active DESC, id');
}
// «تم السداد / لم يسدد بعد»: one row or many (also months already confirmed: that's how a debt is closed)
function setPaid(u, ids, paid) {
  need(u); ensure(); const T = Date.now(); let n = 0;
  for (const id of (Array.isArray(ids) ? ids : [ids]).map(Number).filter(Boolean)) { const r = one('SELECT * FROM ms_rows WHERE id=?', id); if (!r) continue;
    n += Number(run('UPDATE ms_rows SET paid=?, paid_at=?, paid_by=? WHERE id=?', paid ? 1 : 0, paid ? T : null, paid ? u.id : null, id).changes);
    if (r.kind === 'ext') run('UPDATE ms_ext SET paid=?, paid_at=? WHERE id=?', paid ? 1 : 0, paid ? T : null, r.ref); }
  D.audit && D.audit(u.id, 'ms_paid', { n, paid: !!paid }); return { ok: true, n };
}

/* ---------------- confirming the month ---------------- */
async function approve(u, m) {
  need(u); ensure(); const sh0 = sheetOf(m); if (!sh0) throw err('مفيش كشف للشهر ده'); if (sh0.status !== 'draft') throw err('الشهر ده اتأكد قبل كده');
  build(m); const sh = sheetOf(m), T = Date.now();
  if (!Number(run("UPDATE ms_sheets SET status='approved', approved_at=?, approved_by=? WHERE id=? AND status='draft'", T, u.id, sh.id).changes)) throw err('الشهر ده اتأكد قبل كده');
  // frozen: everything inside is never counted in another month
  for (const r of all("SELECT * FROM ms_rows WHERE sheet_id=? AND kind IN ('doctor','staff')", sh.id)) { const it = J(r.items); for (const k of ['l', 'x', 'b', 'p']) for (const id of it[k] || []) run('INSERT OR IGNORE INTO ms_items(kind,item,sheet_id) VALUES(?,?,?)', k, id, sh.id); }
  D.audit && D.audit(u.id, 'ms_approve', { month: m });
  const told = await tellPeople(sh.id).catch(e => { console.error('ms tell', e.message); return 0; });
  run('UPDATE ms_sheets SET told_at=? WHERE id=?', Date.now(), sh.id);
  return { ok: true, told, msg: `اتأكد ${mLabel(m)} ✓${told ? ` · اتبعت لـ ${told} من الفريق والدكاترة حسابهم` : ''}` };
}
// «بدأنا شهر جديد… ليك عند الشركة كذا» (his month + whatever is still unpaid from before)
async function tellPeople(sid) {
  const sh = one('SELECT * FROM ms_sheets WHERE id=?', sid), bot = require('./bot'); let n = 0;
  for (const r of all("SELECT r.*, u.tg_id FROM ms_rows r JOIN users u ON u.id=r.ref WHERE r.sheet_id=? AND r.kind IN ('doctor','staff') AND u.active=1 AND u.tg_id IS NOT NULL", sid)) {
    const owed = r2((one("SELECT SUM(r2.total) s FROM ms_rows r2 JOIN ms_sheets s2 ON s2.id=r2.sheet_id WHERE s2.status='approved' AND r2.kind=? AND r2.ref=? AND r2.paid=0 AND r2.total>0", r.kind, r.ref) || {}).s || 0);
    if (!(r.total > 0) && !(owed > 0)) continue; const d = J(r.detail), first = String(r.name || '').trim().split(/\s+/)[0] || '';
    const parts = [r.role === 'doctor' ? (d.lectures ? `${d.lectures} محاضرة: ${egp(d.lec_sum)}` : '') : d.salary ? `الراتب: ${egp(d.salary)}` : '', d.extra ? `مبالغ إضافية: ${egp(d.extra)}` : '', d.bonus ? `مكافآت: ${egp(d.bonus)}` : '', d.deduct ? `خصومات: ${egp(d.deduct)}` : ''].filter(Boolean);
    const txt = `أهلًا ${first} 🌷\nبدأنا شهر جديد، وده حسابك عن شهر ${mLabel(sh.month)}:${parts.length ? '\n' + parts.join('\n') : ''}\nالإجمالي: ${egp(r.total)}${r.paid ? ' (اتسدد ✓)' : ''}\n\nليك عند الشركة دلوقتي: ${egp(owed)}${owed > r.total && !r.paid ? ' (فيهم مبالغ من شهور قبل كده)' : ''}\nلو فيه أي حاجة مش مظبوطة كلّم الإدارة.`;
    if (await bot.send(r.tg_id, txt).catch(() => null)) n++;
  }
  return n;
}

/* ---------------- midnight of the 1st: last month's draft, to the owner (and the academy's admin outside academy 1) ---------------- */
async function tick(T = Date.now()) {
  if (setting('ms_on') === '0') return null; ensure(); const cur = L.dayStr(T).slice(0, 7), m = prevMonth(cur); if (sheetOf(m)) return null;
  if (L.monthWin(m).to < Number(setting('ms_installed') || 0) - 7 * 864e5) return null; // a month that ended long before the update: no sheet made for it by itself
  if (one("SELECT 1 x FROM ms_sheets WHERE month>?", m)) return null; // never back in time
  const sh = build(m), rows = all('SELECT * FROM ms_rows WHERE sheet_id=?', sh.id), t = totals(rows);
  if (!rows.length) return { month: m, rows: 0 }; // nothing this month (an academy not working yet): no message
  const sum = Object.entries(t).map(([c, x]) => `${Math.round(x.total).toLocaleString('en-US')} ${c === 'EGP' ? 'جنيه' : c === 'SAR' ? 'ريال' : '$'}`).join(' + ') || '0';
  const dn = rows.filter(r => r.kind === 'doctor').length, sn = rows.filter(r => r.kind === 'staff').length;
  const txt = `📒 مسودة كشف ${mLabel(m)} جاهزة${sh.first ? ' (أول كشف: فيه كل اللي لسه ماتسوّاش لحد آخر الشهر)' : ''}:\n👨‍⚕️ ${dn} دكتور · 👥 ${sn} من الفريق\nالإجمالي: ${sum}\n\nراجعها من الداشبورد ← الفلوس والتقارير ← 📒 كشف الشهر: تقدر تزوّد أو تخصم جنب أي حد، وتضيف المصاريف والمدفوعات اللي برا المنصة، وبعدين «✅ تأكيد الشهر».`;
  const bot = require('./bot'), to = all(`SELECT DISTINCT tg_id FROM users WHERE active=1 AND tg_id IS NOT NULL AND role='admin' AND (owner_id IS NOT NULL${D.aid() === 1 ? '' : ' OR owner_id IS NULL'})`);
  for (const x of to) await bot.send(x.tg_id, txt).catch(() => null);
  if (!to.length && bot.sendAdmin) await bot.sendAdmin(txt).catch(() => null);
  return { month: m, rows: rows.length };
}

module.exports = { ensure, build, view, debts, addAdj, delAdj, saveExt, delExt, saveCommit, setPaid, approve, tick, prevMonth, mLabel, isMonth, totals, _personItems: personItems };
