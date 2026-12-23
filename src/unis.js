'use strict';
// v2.15 بنك الجامعات — Nerdio course reports (one academy per upload) → universities, batches, modules, money, retention, risk.
// Every student and every installment is kept with its date, so overlapping uploads never count twice and any period can be measured.
const D = require('./db');
const L = require('./logic');
const X = require('./xlsx');
const C = D.core;
C.exec(`CREATE TABLE IF NOT EXISTS uni_accounts(account TEXT PRIMARY KEY, aid INTEGER);
CREATE TABLE IF NOT EXISTS uni_imports(id INTEGER PRIMARY KEY, aid INTEGER NOT NULL, file TEXT, account TEXT, courses INTEGER, students INTEGER, payments INTEGER, new_payments INTEGER, by TEXT, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS uni_courses(key TEXT PRIMARY KEY, aid INTEGER NOT NULL, account TEXT, name TEXT NOT NULL, currency TEXT, subs INTEGER, egp_total REAL, egp_paid REAL, egp_remain REAL, sar_total REAL, sar_paid REAL, sar_remain REAL, comm REAL, paymob REAL, vat REAL, net REAL, updated_at INTEGER, import_id INTEGER);
CREATE TABLE IF NOT EXISTS uni_students(course_key TEXT NOT NULL, phone TEXT NOT NULL, name TEXT, cur TEXT, total REAL, paid REAL, remain REAL, first_at TEXT, PRIMARY KEY(course_key, phone));
CREATE TABLE IF NOT EXISTS uni_payments(course_key TEXT NOT NULL, phone TEXT NOT NULL, n INTEGER NOT NULL, cur TEXT, amount REAL, amount_egp REAL, kind TEXT, comm REAL, paymob REAL, vat REAL, at TEXT, PRIMARY KEY(course_key, phone, n));
CREATE TABLE IF NOT EXISTS uni_map(key TEXT PRIMARY KEY, university_id INTEGER, batch_id INTEGER, module TEXT, ignore INTEGER NOT NULL DEFAULT 0, lectures INTEGER, lectures_by TEXT, auto INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS uni_meta(aid INTEGER NOT NULL, university_id INTEGER NOT NULL, cost REAL, risk_manual INTEGER NOT NULL DEFAULT 0, risk_reason TEXT, note TEXT, PRIMARY KEY(aid, university_id));`);
const one = (s, ...a) => C.prepare(s).get(...a), all = (s, ...a) => C.prepare(s).all(...a), run = (s, ...a) => C.prepare(s).run(...a);
try { C.exec('ALTER TABLE uni_map ADD COLUMN module_id INTEGER'); } catch {}
// v2.20 the academy's own modules (from «بيانات الموديولات») for a batch, and where we are in each one today
function batchModules(aid, bid) {
  try { return D.withAcademy(aid, () => { require('./modules').ensure(); return D.all('SELECT * FROM modules WHERE batch_id=? ORDER BY term, ord', bid).map(m => ({ ...m, exams: D.all('SELECT * FROM module_exams WHERE module_id=? ORDER BY date', m.id) })); }); } catch { return []; }
}
function modPhase(m, today = L.dayStr()) {
  if (m.status === 'done') return { phase: 'انتهى', pct: 100 };
  if (!m.start_date || !m.end_date) return { phase: m.start_date && today < m.start_date ? 'لسه ما بدأش' : 'شغال', pct: null };
  if (today < m.start_date) return { phase: 'لسه ما بدأش', pct: 0 };
  if (today > m.end_date) return { phase: 'خلص (بالمواعيد)', pct: 100 };
  const p = Math.round((Date.parse(today) - Date.parse(m.start_date)) / Math.max(1, Date.parse(m.end_date) - Date.parse(m.start_date)) * 100);
  return { phase: p < 34 ? 'في أوله' : p < 67 ? 'في نصه' : 'في آخره', pct: p };
}
// match a Nerdio course to one of the batch modules: same code in the title, or the module name inside it
function guessModule(aid, bid, name) {
  const n = norm(name), ms = batchModules(aid, bid);
  return (ms.find(m => m.code && n.includes(norm(m.code))) || ms.find(m => m.name && n.includes(norm(m.name))) || {}).id || null;
}
const num = v => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/,/g, '')) || 0);
const phoneKey = p => String(p || '').replace(/[^\d]/g, '');
const modOf = name => { const m = /(\d)\s*[.\-]\s*(\d)\s*[.\-]\s*(\d)/.exec(String(name)); return m ? `${m[1]}.${m[2]}.${m[3]}` : null; };
const norm = s => L.toEn(String(s || '')).toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
const unisOf = aid => D.open(aid).prepare('SELECT id, code, name FROM universities ORDER BY name').all();
const batchesOf = aid => D.open(aid).prepare('SELECT b.id, b.code, b.year, b.university_id, b.expected_subs, b.exam_date, b.coordinator_id, b.supervisor_id, b.active FROM batches b').all();

/* ---------------- import ---------------- */
function parse(buf) {
  const sheets = X.read(buf), sum = sheets.find(s => /ملخص/.test(s.name)) || sheets[0];
  const H = sum.rows[0] || [], ix = re => H.findIndex(h => re.test(String(h || '')));
  const c = { name: ix(/اسم الكورس/), acc: ix(/المعلم/), subs: ix(/عدد الاشتراكات/), et: ix(/الكلّي \(EGP\)|الكلي \(EGP\)/), ep: ix(/المدفوع \(EGP\)/), er: ix(/المتبقي \(EGP\)/), st: ix(/الكلّي \(SAR\)|الكلي \(SAR\)/), sp: ix(/المدفوع \(SAR\)/), sr: ix(/المتبقي \(SAR\)/), comm: ix(/^العمولة/), pm: ix(/Paymob/), vat: ix(/^VAT/), net: ix(/صافي/) };
  if (c.name < 0 || c.acc < 0) throw Object.assign(new Error('الملف ده مش تقرير الكورسات الشامل من نيرديو'), { status: 400 });
  const courses = sum.rows.slice(1).filter(r => r && r[c.name] && String(r[c.name]).trim() !== 'الإجمالي').map(r => ({ name: String(r[c.name]).trim(), account: String(r[c.acc] || '').trim(), subs: num(r[c.subs]), egp_total: num(r[c.et]), egp_paid: num(r[c.ep]), egp_remain: num(r[c.er]), sar_total: num(r[c.st]), sar_paid: num(r[c.sp]), sar_remain: num(r[c.sr]), comm: num(r[c.comm]), paymob: num(r[c.pm]), vat: num(r[c.vat]), net: num(r[c.net]), students: null }));
  // each course sheet (Excel cuts names to 31 chars and adds (1) for repeats) → match in order
  const clean = n => String(n).replace(/[:\\/?*[\]]/g, '').slice(0, 31).trim().toLowerCase(), used = new Set(); let i = 0;
  for (const sh of sheets) {
    if (sh === sum || !sh.rows.length) continue;
    const b = sh.name.replace(/\(\d+\)$/, '').trim().toLowerCase(), find = (from, pre) => { for (let k = from; k < courses.length; k++) if (!used.has(k) && clean(courses[k].name).startsWith(pre)) return k; return -1; };
    let f = find(i, b); if (f < 0) f = find(0, b); if (f < 0 && b.length >= 12) f = find(0, b.slice(0, 12));
    if (f < 0) continue; used.add(f); i = f + 1; courses[f].students = students(sh.rows);
  }
  return courses;
}
function students(rows) {
  const H = (rows[0] || []).map(h => String(h || '')), ix = re => H.findIndex(h => re.test(h)), out = [];
  const cur = H.some(h => /\(SAR\)/.test(h)) ? 'SAR' : 'EGP';
  const c = { name: ix(/اسم الطالب/), phone: ix(/رقم الهاتف/), paid: ix(/^المبلغ المدفوع/), total: ix(/^المبلغ الكلّي|^المبلغ الكلي/), remain: ix(/^المتبقي/) };
  const inst = []; for (let n = 1; n < 40; n++) { const a = H.findIndex(h => h === `القسط ${n} (${cur})`); if (a < 0) break;
    inst.push({ n, a, egp: H.findIndex(h => h === `القسط ${n} (EGP)`), kind: H.findIndex(h => h === `نوع القسط ${n}`), comm: H.findIndex(h => h.startsWith(`عمولة القسط ${n}`)), pm: H.findIndex(h => h.startsWith(`رسوم Paymob للقسط ${n}`)), vat: H.findIndex(h => h.startsWith(`VAT للقسط ${n}`)), at: H.findIndex(h => h === `تاريخ القسط ${n}`) }); }
  for (const r of rows.slice(1)) {
    if (!r || r[c.phone] == null || r[c.name] == null) { if (r && r.every(x => x == null)) break; continue; }
    const pays = inst.map(s => ({ n: s.n, amount: num(r[s.a]), amount_egp: s.egp >= 0 ? num(r[s.egp]) : num(r[s.a]), kind: r[s.kind] ?? null, comm: num(r[s.comm]), paymob: num(r[s.pm]), vat: num(r[s.vat]), at: r[s.at] ? String(r[s.at]) : null })).filter(p => p.at && p.amount);
    out.push({ name: String(r[c.name]), phone: phoneKey(r[c.phone]), cur, paid: num(r[c.paid]), total: num(r[c.total]), remain: num(r[c.remain]), pays });
  }
  return out;
}
function importFile(aid, buf, file, by, account) {
  const courses = parse(buf), accs = {};
  for (const c of courses) (accs[c.account] ||= { account: c.account, courses: 0, subs: 0, aid: (one('SELECT aid FROM uni_accounts WHERE account=?', c.account) || {}).aid ?? null }), accs[c.account].courses++, accs[c.account].subs += c.subs;
  const list = Object.values(accs).sort((a, b) => b.subs - a.subs);
  let pick = account ? [account] : list.filter(a => a.aid === aid).map(a => a.account);
  if (!pick.length && list.length === 1) pick = [list[0].account];
  if (!pick.length) return { need_account: list.map(a => ({ ...a, academy: a.aid ? (D.academy(a.aid) || {}).name : null })) };
  for (const a of pick) { const o = one('SELECT aid FROM uni_accounts WHERE account=?', a); if (o && o.aid && o.aid !== aid) throw Object.assign(new Error(`الحساب «${a}» متربط بأكاديمية تانية`), { status: 400 }); run('INSERT INTO uni_accounts(account,aid) VALUES(?,?) ON CONFLICT(account) DO UPDATE SET aid=excluded.aid', a, aid); }
  const mine = courses.filter(c => pick.includes(c.account)), seen = {}, T = Date.now();
  let sN = 0, pN = 0, newP = 0;
  const imp = Number(run('INSERT INTO uni_imports(aid,file,account,courses,students,payments,new_payments,by,at) VALUES(?,?,?,?,?,?,?,?,?)', aid, file, pick.join('، '), mine.length, 0, 0, 0, by, T).lastInsertRowid);
  C.exec('BEGIN');
  try {
    for (const c of mine) {
      const base = `${aid}|${c.account}|${c.name}`, k = seen[base] = (seen[base] || 0) + 1, key = k > 1 ? `${base}|${k}` : base;
      const cur = c.sar_total > 0 || (c.students && c.students[0] && c.students[0].cur === 'SAR') ? 'SAR' : 'EGP';
      run(`INSERT INTO uni_courses(key,aid,account,name,currency,subs,egp_total,egp_paid,egp_remain,sar_total,sar_paid,sar_remain,comm,paymob,vat,net,updated_at,import_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(key) DO UPDATE SET currency=excluded.currency, subs=MAX(uni_courses.subs, excluded.subs), egp_total=excluded.egp_total, egp_paid=excluded.egp_paid, egp_remain=excluded.egp_remain, sar_total=excluded.sar_total, sar_paid=excluded.sar_paid, sar_remain=excluded.sar_remain, comm=excluded.comm, paymob=excluded.paymob, vat=excluded.vat, net=excluded.net, updated_at=excluded.updated_at, import_id=excluded.import_id`,
        key, aid, c.account, c.name, cur, c.subs, c.egp_total, c.egp_paid, c.egp_remain, c.sar_total, c.sar_paid, c.sar_remain, c.comm, c.paymob, c.vat, c.net, T, imp);
      if (!one('SELECT 1 FROM uni_map WHERE key=?', key)) autoMap(aid, key, c.name);
      for (const s of c.students || []) {
        if (!s.phone) continue; sN++;
        const first = s.pays.map(p => p.at).sort()[0] || null;
        run(`INSERT INTO uni_students(course_key,phone,name,cur,total,paid,remain,first_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(course_key,phone) DO UPDATE SET name=excluded.name, cur=excluded.cur, total=excluded.total, paid=excluded.paid, remain=excluded.remain, first_at=COALESCE(MIN(uni_students.first_at, excluded.first_at), uni_students.first_at, excluded.first_at)`, key, s.phone, s.name, s.cur, s.total, s.paid, s.remain, first);
        for (const p of s.pays) { pN++; const had = one('SELECT 1 FROM uni_payments WHERE course_key=? AND phone=? AND n=?', key, s.phone, p.n); if (!had) newP++;
          run('INSERT INTO uni_payments(course_key,phone,n,cur,amount,amount_egp,kind,comm,paymob,vat,at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(course_key,phone,n) DO UPDATE SET amount=excluded.amount, amount_egp=excluded.amount_egp, kind=excluded.kind, comm=excluded.comm, paymob=excluded.paymob, vat=excluded.vat, at=excluded.at', key, s.phone, p.n, s.cur, p.amount, p.amount_egp, p.kind, p.comm, p.paymob, p.vat, p.at); }
      }
    }
    C.exec('COMMIT');
  } catch (e) { C.exec('ROLLBACK'); throw e; }
  run('UPDATE uni_imports SET students=?, payments=?, new_payments=? WHERE id=?', sN, pN, newP, imp);
  return { ok: true, accounts: pick, courses: mine.length, students: sN, payments: pN, new_payments: newP, skipped: courses.length - mine.length, unmapped: unmapped(aid).length };
}
// guess the university from the course name (its name or code inside the title)
function autoMap(aid, key, name) {
  const n = norm(name), us = unisOf(aid); let u = null;
  for (const x of us) { const nm = norm(x.name), first = nm.split(' ').filter(w => w.length > 2 && !['جامعه', 'جامعة', 'كليه', 'university'].includes(w)); if (nm && (n.includes(nm) || first.some(w => n.includes(w)))) { u = x; break; } }
  run('INSERT OR IGNORE INTO uni_map(key,university_id,module,auto) VALUES(?,?,?,1)', key, u ? u.id : null, modOf(name));
}
const unmapped = aid => all('SELECT c.key, c.name, c.subs FROM uni_courses c LEFT JOIN uni_map m ON m.key=c.key WHERE c.aid=? AND (m.key IS NULL OR (m.ignore=0 AND (m.university_id IS NULL OR m.auto=1)))', aid);

/* ---------------- numbers ---------------- */
// window: local days [from, to] as 'YYYY-MM-DD' (null = all time)
function courseRows(aid, from, to) {
  const f = from ? `${from} 00:00:00` : '0000', t = to ? `${to} 23:59:59` : '9999';
  return all(`SELECT c.*, m.university_id, m.batch_id, m.module, m.module_id, m.ignore, m.lectures,
      (SELECT COUNT(*) FROM uni_students s WHERE s.course_key=c.key) st_all,
      (SELECT COUNT(*) FROM uni_students s WHERE s.course_key=c.key AND s.first_at>=? AND s.first_at<=?) st_new,
      (SELECT COALESCE(SUM(amount),0) FROM uni_payments p WHERE p.course_key=c.key AND p.at>=? AND p.at<=?) pay_cur,
      (SELECT COALESCE(SUM(amount_egp),0) FROM uni_payments p WHERE p.course_key=c.key AND p.at>=? AND p.at<=?) pay_egp,
      (SELECT COALESCE(SUM(comm+paymob+vat),0) FROM uni_payments p WHERE p.course_key=c.key AND p.at>=? AND p.at<=?) fees,
      (SELECT COALESCE(SUM(remain),0) FROM uni_students s WHERE s.course_key=c.key) remain_cur,
      (SELECT COUNT(*) FROM uni_students s WHERE s.course_key=c.key AND s.remain>0) owing
    FROM uni_courses c LEFT JOIN uni_map m ON m.key=c.key WHERE c.aid=?`, f, t, f, t, f, t, f, t, aid)
    .map(c => ({ ...c, students: c.st_all || c.subs, net_egp: c.pay_egp - c.fees }));
}
const phonesOf = key => new Set(all('SELECT phone FROM uni_students WHERE course_key=?', key).map(r => r.phone));
const months = (from, to) => { if (!from || !to) return null; return Math.max(1, (Date.parse(to) - Date.parse(from)) / 864e5 + 1) / 30.4; };
function universities(aid, from, to) {
  const us = unisOf(aid), bs = batchesOf(aid), rows = courseRows(aid, from, to).filter(c => !c.ignore), out = [];
  const db = D.open(aid), probs = Object.fromEntries(db.prepare("SELECT batch_id, COUNT(*) n FROM tickets WHERE kind='problem' AND closed_at IS NULL GROUP BY batch_id").all().map(r => [r.batch_id, r.n]));
  const subsLast = Object.fromEntries(db.prepare('SELECT batch_id, count FROM subs s WHERE id=(SELECT MAX(id) FROM subs WHERE batch_id=s.batch_id)').all().map(r => [r.batch_id, r.count]));
  // v2.47.3 the batch's running module(s) on Nerdio (every day) before any number typed by hand
  let subsNx = {}; try { subsNx = Object.fromEntries(db.prepare("SELECT m.batch_id, SUM(s.subs) n FROM module_subs s JOIN modules m ON m.id=s.module_id WHERE m.status='open' AND COALESCE(m.nerdio_ok,1)=1 AND s.course_id=m.nerdio_course_id AND s.subs IS NOT NULL GROUP BY m.batch_id").all().map(r => [r.batch_id, r.n])); } catch { /* no Nerdio numbers here */ }
  for (const u of us) {
    const cs = rows.filter(c => c.university_id === u.id); const meta = one('SELECT * FROM uni_meta WHERE aid=? AND university_id=?', aid, u.id) || {};
    const ub = bs.filter(b => b.university_id === u.id);
    if (!cs.length && !ub.length && !meta.risk_manual) continue;
    const cur = cs.some(c => c.currency === 'SAR') ? 'SAR' : 'EGP';
    const sum = k => cs.reduce((s, c) => s + (c[k] || 0), 0);
    const rate = sum('pay_cur') && cur === 'SAR' ? sum('pay_egp') / sum('pay_cur') : (cs.reduce((s, c) => s + c.sar_total, 0) ? cs.reduce((s, c) => s + c.egp_total, 0) / cs.reduce((s, c) => s + c.sar_total, 0) : null);
    const phones = new Set(); for (const c of cs) for (const p of phonesOf(c.key)) phones.add(p);
    // modules in order, per batch (or the whole university when no batch is set), with who stayed from the module before
    const groups = {}; for (const c of cs) (groups[c.batch_id || 0] ||= []).push(c);
    const mods = [], reasons = []; let lvl = 0;
    for (const [bid, list] of Object.entries(groups)) {
      list.sort((a, b) => String(a.module || a.name).localeCompare(String(b.module || b.name), 'en', { numeric: true }));
      let prev = null;
      for (const c of list) {
        const ph = phonesOf(c.key), kept = prev && Number(bid) ? [...prev.ph].filter(p => ph.has(p)).length : null;
        const am = c.module_id && Number(bid) ? batchModules(aid, Number(bid)).find(x => x.id === c.module_id) : null, aph = am ? modPhase(am) : null, nx = am ? am.exams.find(e => e.date >= L.dayStr()) : null;
        const m = { module_id: c.module_id || null, nerdio_subs: am ? (() => { try { return D.withAcademy(aid, () => { const x = require('./nerdio').subsList()[am.id]; return x ? (x.error ? { error: x.error } : { subs: x.subs, paid: x.paid, free: x.free, new_y: x.new_y, overdue: x.overdue, expired: x.expired, at: x.at }) : null; }); } catch { return null; } })() : null, academy_module: am ? { name: am.name, code: am.code, ord: am.ord, term: am.term, parallel: !!am.parallel, start: am.start_date, end: am.end_date, status: am.status, phase: aph.phase, pct: aph.pct, next_exam: nx ? nx.date : null, exams: am.exams.map(e => ({ date: e.date, title: e.title, reviews_done: !!(e.coord_done_at && e.sup_ok_at) })) } : null, key: c.key, name: c.name, module: c.module, batch_id: Number(bid) || null, batch: (bs.find(b => b.id === Number(bid)) || {}).code || null, students: c.students, new_in_period: c.st_new, paid_cur: c.pay_cur, net_egp: Math.round(c.net_egp), remain: c.remain_cur, owing: c.owing, lectures: c.lectures, kept_from_prev: kept, prev_students: prev ? prev.n : null, per_lecture: c.lectures ? Math.round(c.net_egp / c.lectures) : null };
        if (Number(bid) && prev && prev.n >= 5 && c.students < prev.n * 0.75) { reasons.push(`${m.batch ? m.batch + ': ' : ''}الموديول اللي فات (${prev.name}) كان ${prev.n} مشترك، و${c.name} بقى ${c.students} (−${Math.round((1 - c.students / prev.n) * 100)}%)`); lvl += 2; }
        mods.push(m); prev = { ph, n: c.students, name: c.name };
      }
    }
    const paid = sum('pay_cur'), net = Math.round(sum('net_egp')), remain = sum('remain_cur'), total_ever = cs.reduce((s, c) => s + (cur === 'SAR' ? c.sar_total : c.egp_total), 0);
    const mo = months(from, to), costCur = meta.cost != null && mo ? meta.cost * mo : meta.cost != null && !from ? null : null;
    const costEgp = costCur != null ? (cur === 'SAR' ? costCur * (rate || 0) : costCur) : null, profit = costEgp != null ? Math.round(net - costEgp) : null;
    const openP = ub.reduce((s, b) => s + (probs[b.id] || 0), 0);
    if (total_ever && remain / total_ever >= 0.25) { reasons.push(`متبقي على الطلبة ${Math.round(remain).toLocaleString('en')} ${cur === 'SAR' ? 'ريال' : 'جنيه'} (${Math.round(remain / total_ever * 100)}% من الإجمالي)`); lvl += 1; }
    if (openP >= 3) { reasons.push(`${openP} مشاكل طلبة مفتوحة في دفعاتها`); lvl += 1; }
    if (profit != null && profit < 0) { reasons.push(`خسرانة في الفترة دي: الصافي ${net.toLocaleString('en')} ج والتكلفة حوالي ${Math.round(costEgp).toLocaleString('en')} ج`); lvl += 2; }
    if (from && cs.length && !cs.some(c => c.pay_cur > 0)) { reasons.push('مفيش ولا اشتراك في الفترة دي'); lvl += 1; }
    if (meta.risk_manual) { reasons.unshift(`إنت معلّمها «خطر عالي»${meta.risk_reason ? `: ${meta.risk_reason}` : ''}`); lvl += 3; }
    const level = lvl >= 3 ? 'high' : lvl >= 1 ? 'mid' : 'low';
    const rec = meta.risk_manual || (profit != null && profit < 0 && reasons.length > 1) ? 'راجع الاستمرار فيها' : profit != null && profit < 0 ? 'قلّل التكلفة أو ارفع السعر' : reasons.some(r => /الموديول اللي فات/.test(r)) ? 'شوف سبب نزول الاشتراكات (الدكاترة/السعر/المواعيد)' : remain && total_ever && remain / total_ever >= 0.25 ? 'لمّ الأقساط المتأخرة' : 'كمّل';
    out.push({ id: u.id, name: u.name, code: u.code, currency: cur, rate: rate ? Math.round(rate * 100) / 100 : null, batches: ub.map(b => ({ id: b.id, code: b.code, year: b.year, expected: b.expected_subs, subs_cs: subsNx[b.id] ?? subsLast[b.id] ?? null, subs_src: subsNx[b.id] != null ? 'nerdio' : subsLast[b.id] != null ? 'hand' : null, exam: b.exam_date, problems: probs[b.id] || 0 })),
      courses: cs.length, students: phones.size, paid, net_egp: net, remain, owing: cs.reduce((s, c) => s + c.owing, 0), cost: meta.cost ?? null, cost_period_egp: costEgp != null ? Math.round(costEgp) : null, profit, risk: { level, score: lvl, reasons, manual: !!meta.risk_manual, reason: meta.risk_reason || '' }, recommendation: rec, note: meta.note || '', modules: mods, open_problems: openP });
  }
  return out.sort((a, b) => b.risk.score - a.risk.score || b.net_egp - a.net_egp);
}
function overview(from, to) {
  return D.academies().map(a => { const us = universities(a.id, from, to); return { aid: a.id, academy: a.name, universities: us, unmapped: unmapped(a.id).length, last_import: one('SELECT * FROM uni_imports WHERE aid=? ORDER BY id DESC', a.id) || null,
    nx_at: (() => { try { return D.withAcademy(a.id, () => Number(D.setting('uni_nx_at') || 0)) || null; } catch { return null; } })(), // v2.47.3 filled from Nerdio by itself
    totals: { students: us.reduce((s, u) => s + u.students, 0), net_egp: us.reduce((s, u) => s + u.net_egp, 0), high: us.filter(u => u.risk.level === 'high').length } }; });
}
function reportText(from, to) {
  const L_ = [`[بنك الجامعات] ${from || 'من الأول'} → ${to || 'لحد النهارده'} · المبالغ من نيرديو (بتتحدث لوحدها كل يوم، أو من تقرير نيرديو المرفوع)، بالأقساط وتواريخها`];
  for (const a of overview(from, to)) {
    L_.push('', `== ${a.academy} == ${a.universities.length} جامعة · ${a.totals.students} طالب · صافي ${a.totals.net_egp.toLocaleString('en')} ج${a.unmapped ? ` · ${a.unmapped} كورس لسه مش متربط بجامعة` : ''}${a.last_import ? ` · آخر رفع ${new Date(a.last_import.at).toISOString().slice(0, 10)}` : ' · لسه ما اترفعش تقرير'}`);
    for (const u of a.universities) {
      L_.push(`- ${u.name} (${u.currency}) | طلبة ${u.students} | المدفوع في الفترة ${Math.round(u.paid).toLocaleString('en')} ${u.currency} | الصافي ${u.net_egp.toLocaleString('en')} ج | متبقي على الطلبة ${Math.round(u.remain).toLocaleString('en')} ${u.currency} (${u.owing} طالب)${u.cost != null ? ` | التكلفة التقريبية ${u.cost}/شهر` : ''}${u.profit != null ? ` | الربح ${u.profit.toLocaleString('en')} ج` : ''} | مشاكل الطلبة ${u.open_problems} | الخطر: ${({ high: 'عالي', mid: 'متوسط', low: 'قليل' })[u.risk.level]}${u.risk.reasons.length ? ' — ' + u.risk.reasons.join(' · ') : ''} | التوصية: ${u.recommendation}`);
      for (const b of u.batches) L_.push(`   دفعة ${b.code} ${b.year}: المتوقع ${b.expected || '—'} · المشتركين دلوقتي ${b.subs_cs ?? '—'}${b.exam ? ` · امتحان ${b.exam}` : ''} · مشاكل ${b.problems}`);
      for (const m of u.modules) L_.push(`   موديول ${m.name}${m.batch ? ` [${m.batch}]` : ''}${m.academy_module ? ` = «${m.academy_module.name}» (ترتيبه ${m.academy_module.ord}${m.academy_module.parallel ? ' بالتوازي' : ''} · ${({ first: 'ترم أول', second: 'ترم تاني', year: 'طول السنة' })[m.academy_module.term] || ''} · ${m.academy_module.start || '?'} → ${m.academy_module.end || '?'} · ${m.academy_module.phase}${m.academy_module.pct != null ? ` ${m.academy_module.pct}%` : ''}${m.academy_module.exams.length ? ` · امتحانات: ${m.academy_module.exams.map(e => `${e.date}${e.title ? ' ' + e.title : ''}${e.reviews_done ? ' (المراجعات اتأكدت)' : ''}`).join('، ')}` : ''})` : ''}: ${m.students} طالب${m.kept_from_prev != null ? ` (كمّل منهم ${m.kept_from_prev} من ${m.prev_students} في اللي قبله)` : ''} · جديد في الفترة ${m.new_in_period} · صافي ${m.net_egp.toLocaleString('en')} ج${m.lectures ? ` · ${m.lectures} محاضرة (${m.per_lecture} ج للمحاضرة)` : ''}`);
    }
  }
  return L_.join('\n');
}
/* ---------------- v2.47.3 from Nerdio itself, every day (no sheet to upload) ----------------
   Every module linked to a Nerdio course: its students (by phone), what each paid and still owes, and each confirmed payment with its
   date (Nerdio's EGP for it when there is one). A bundle's money is split over its courses. Commissions aren't in it (gross). An academy
   that uploaded the full sheet in the last 60 days keeps the sheet's numbers (exact, with fees). */
const fmtAt = ms => (ms ? `${L.dayStr(ms)} ${L.localHM(ms)}:00` : null);
function fromNerdio(aid, st) {
  if (one('SELECT 1 x FROM uni_imports WHERE aid=? AND at>?', aid, Date.now() - 60 * 864e5)) return { skipped: 'sheet' };
  const mods = D.withAcademy(aid, () => { try { require('./modules').ensure(); } catch { /* */ } return D.all("SELECT m.id, m.name, m.code, m.batch_id, m.nerdio_course_id c, b.university_id FROM modules m JOIN batches b ON b.id=m.batch_id WHERE m.nerdio_course_id IS NOT NULL AND COALESCE(m.nerdio_ok,1)=1"); });
  if (!mods.length) return { modules: 0 };
  // SAR→EGP from Nerdio's own conversions (for a payment that has none)
  let rs = 0, rn = 0; for (const s of st) for (const e of s.enr || []) for (const p of e.pays || []) if (p.egp && e.cur === 'SAR' && p.a) { rs += p.egp / p.a; rn++; }
  const rate = rn ? rs / rn : 13.3, T = Date.now(); let sN = 0, pN = 0;
  C.exec('BEGIN');
  try {
    for (const m of mods) { const key = `nx|${aid}|${m.c}`, rows = [];
      for (const s of st) { const es = (s.enr || []).filter(e => e.course === m.c); if (!es.length) continue;
        for (const e of es) { if (e.expired && !(e.paid > 0) && !e.free) continue; // ended without a riyal paid: never his
          const share = e.bundle ? 1 / Math.max(1, (s.enr || []).filter(x => x.bundle === e.bundle).length) : 1; rows.push({ s, e, share }); } }
      const cur = rows.filter(r => r.e.cur === 'SAR').length >= rows.filter(r => r.e.cur === 'EGP').length ? 'SAR' : 'EGP', u = c => Math.round(c) / 100;
      const tot = k => rows.reduce((a, r) => a + (r.e[k] || 0) * r.share, 0), paid = tot('paid'), remain = tot('remaining'), total = tot('total'), egpPaid = rows.reduce((a, r) => a + (r.e.pays || []).reduce((b, p) => b + (p.egp != null ? p.egp : (r.e.cur === 'SAR' ? p.a * rate : p.a)), 0) * r.share, 0);
      run(`INSERT INTO uni_courses(key,aid,account,name,currency,subs,egp_total,egp_paid,egp_remain,sar_total,sar_paid,sar_remain,comm,paymob,vat,net,updated_at,import_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,0,0,0,?,?,NULL)
        ON CONFLICT(key) DO UPDATE SET name=excluded.name, currency=excluded.currency, subs=excluded.subs, egp_total=excluded.egp_total, egp_paid=excluded.egp_paid, egp_remain=excluded.egp_remain, sar_total=excluded.sar_total, sar_paid=excluded.sar_paid, sar_remain=excluded.sar_remain, net=excluded.net, updated_at=excluded.updated_at`,
        key, aid, 'نيرديو (تلقائي)', `${m.name}${m.code ? ' ' + m.code : ''}`, cur, rows.length, cur === 'EGP' ? u(total) : 0, u(egpPaid), cur === 'EGP' ? u(remain) : u(remain * rate), cur === 'SAR' ? u(total) : 0, cur === 'SAR' ? u(paid) : 0, cur === 'SAR' ? u(remain) : 0, u(egpPaid), T);
      run('INSERT INTO uni_map(key,university_id,batch_id,module,module_id,auto) VALUES(?,?,?,?,?,0) ON CONFLICT(key) DO UPDATE SET university_id=excluded.university_id, batch_id=excluded.batch_id, module_id=excluded.module_id, module=COALESCE(uni_map.module, excluded.module)', key, m.university_id, m.batch_id, m.code || modOf(m.name), m.id);
      run('DELETE FROM uni_students WHERE course_key=?', key); run('DELETE FROM uni_payments WHERE course_key=?', key);
      for (const r of rows) { const ph = phoneKey(r.s.phone) || 'nx' + r.s.id, at = (r.e.pays || []).map(p => p.at).filter(Boolean); sN++;
        run('INSERT INTO uni_students(course_key,phone,name,cur,total,paid,remain,first_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(course_key,phone) DO UPDATE SET paid=uni_students.paid+excluded.paid, total=uni_students.total+excluded.total, remain=uni_students.remain+excluded.remain',
          key, ph, r.s.name || null, r.e.cur || cur, u((r.e.total || 0) * r.share), u((r.e.paid || 0) * r.share), u((r.e.remaining || 0) * r.share), fmtAt(at.length ? Math.min(...at) : r.e.at));
        let n = (one('SELECT MAX(n) n FROM uni_payments WHERE course_key=? AND phone=?', key, ph) || {}).n || 0;
        for (const p of r.e.pays || []) { pN++; n++; const egp = p.egp != null ? p.egp : (r.e.cur === 'SAR' ? p.a * rate : p.a);
          run('INSERT INTO uni_payments(course_key,phone,n,cur,amount,amount_egp,kind,comm,paymob,vat,at) VALUES(?,?,?,?,?,?,?,0,0,0,?)', key, ph, n, r.e.cur || cur, u(p.a * r.share), u(egp * r.share), 'nerdio', fmtAt(p.at)); } } }
    // a module that isn't linked any more: its numbers go
    const keep = new Set(mods.map(m => `nx|${aid}|${m.c}`)); for (const x of all("SELECT key FROM uni_courses WHERE aid=? AND key LIKE 'nx|%'", aid)) if (!keep.has(x.key)) { run('DELETE FROM uni_courses WHERE key=?', x.key); run('DELETE FROM uni_students WHERE course_key=?', x.key); run('DELETE FROM uni_payments WHERE course_key=?', x.key); run('DELETE FROM uni_map WHERE key=?', x.key); }
    C.exec('COMMIT');
  } catch (e) { C.exec('ROLLBACK'); throw e; }
  D.withAcademy(aid, () => D.run("INSERT INTO settings(key,value) VALUES('uni_nx_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(T)));
  return { modules: mods.length, students: sN, payments: pN };
}
module.exports = { fromNerdio, batchModules, modPhase, guessModule, parse, importFile, unmapped, universities, overview, reportText, unisOf, batchesOf, modOf, one, all, run };
