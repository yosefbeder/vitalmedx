'use strict';
// المشرف العام: مراجعة كل أكاديمية مرتين في اليوم، تقرير لمالك المنصة بس،
// رسالة جاهزة لكل مشرف، واقتراحات تحذير/خصم محتاجة موافقة المالك.
const D = require('./db');
const { one, all, run, setting, num } = D;
const L = require('./logic');

const H = L.H, DAY = L.DAY;
const fmtDur = L.fmtDur;
const money = n => (Math.round((n || 0) * 100) / 100).toLocaleString('en-US');
const dr = n => (/^د\.?\s/.test(n || '') ? n : `د. ${n}`);
const first = s => String(s || '').trim().split(/\s+/)[0];
const ROLE = { doctor: 'دكتور', coordinator: 'مسؤول دفعة', cs: 'خدمة عملاء', supervisor: 'مشرف' };

function ensureTables() {
  D.cur().exec(`CREATE TABLE IF NOT EXISTS ov_issues(key TEXT PRIMARY KEY, kind TEXT NOT NULL, user_id INTEGER, batch_id INTEGER, sup_id INTEGER, text TEXT NOT NULL, sev INTEGER NOT NULL DEFAULT 1, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, resolved_at INTEGER);
CREATE TABLE IF NOT EXISTS ov_suggestions(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, kind TEXT NOT NULL, amount REAL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, decided_at INTEGER, penalty_id INTEGER);
CREATE TABLE IF NOT EXISTS ov_reports(id INTEGER PRIMARY KEY, slot TEXT NOT NULL, at INTEGER NOT NULL, text TEXT NOT NULL, ai INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS ov_msgs(id INTEGER PRIMARY KEY, report_id INTEGER NOT NULL, sup_id INTEGER NOT NULL, text TEXT NOT NULL, sent_at INTEGER);`);
}

/* ---------------- what's wrong right now + what happened lately ---------------- */
function scan(T = Date.now()) {
  ensureTables();
  const Dl = L.deadline(), names = Object.fromEntries(all('SELECT id, name, role, tg_id, active, salary FROM users').map(u => [u.id, u]));
  const nm = id => (names[id] || {}).name || '—';
  const batches = Object.fromEntries(all('SELECT id, code, coordinator_id, supervisor_id FROM batches').map(b => [b.id, b]));
  const sup = bid => (batches[bid] || {}).supervisor_id || null;
  const issues = [], events = [];
  const issue = (key, kind, user_id, batch_id, text, sev = 1) => issues.push({ key, kind, user_id, batch_id, sup_id: sup(batch_id), text, sev });
  const ev = (user_id, role, at, text, late_ms, ref) => { if (user_id) events.push({ user_id, role, at, text, late_ms, ref }); };
  const lim = num('coord_reply_minutes') * 60e3, csLim = num('cs_reply_minutes') * 60e3, upLim = num('upload_minutes') * 60e3, g = L.supGrace();
  const drH = (L.numList(setting('doctor_reply_alert_hours'))[0] || 3) * H;

  // ---- lectures
  for (const l of all('SELECT * FROM lectures WHERE sent_at>=? OR video_at IS NULL OR q_at IS NULL OR uploaded_at IS NULL', T - 30 * DAY)) {
    const b = batches[l.batch_id] || {}, due = l.sent_at + Dl, tag = `#${l.id} ${l.name} (دفعة ${b.code || '?'})`;
    if (!l.excused && !l.deferred) {
      const vMiss = !l.video_at, qMiss = !l.no_q && !l.q_at;
      if ((vMiss || qMiss) && T > due) issue(`late:${l.id}`, 'late', l.doctor_id, l.batch_id, `${tag}: ${dr(nm(l.doctor_id))} متأخر ${fmtDur(T - due)} في ${[vMiss && 'الفيديو', qMiss && 'ملف الأسئلة'].filter(Boolean).join(' و')}`, T - due > DAY ? 3 : 2);
      for (const [at, what] of [[l.video_at, 'الفيديو'], [l.no_q ? null : l.q_at, 'ملف الأسئلة']]) if (at && at - l.sent_at > Dl) ev(l.doctor_id, 'doctor', at, `${what} ${tag} اتأخر ${fmtDur(at - due)}`, at - due, `l${l.id}`);
      if ((vMiss || qMiss) && T > due) ev(l.doctor_id, 'doctor', T, `${tag} لسه متأخرة ${fmtDur(T - due)}`, T - due, `l${l.id}`);
    }
    // approval and upload are on the batch coordinator
    const ready = l.video_at && (l.no_q || l.q_at), okAt = l.video_ok_at && (l.no_q || l.q_ok_at) ? Math.max(l.video_ok_at, l.no_q ? 0 : l.q_ok_at) : null;
    if (ready && !okAt) { const since = Math.max(l.video_at, l.no_q ? 0 : l.q_at); if (T - since > 6 * H) issue(`apr:${l.id}`, 'approve', b.coordinator_id, l.batch_id, `${tag}: الدكتور سلّم من ${fmtDur(T - since)} ولسه ما اتعتمدتش (${nm(b.coordinator_id)})`, 2); }
    if (okAt && !l.uploaded_at && T - okAt > upLim) issue(`upl:${l.id}`, 'upload', b.coordinator_id, l.batch_id, `${tag}: معتمدة من ${fmtDur(T - okAt)} ولسه ما اترفعتش على المنصة (${nm(b.coordinator_id)})`, 2);
    if (okAt && l.uploaded_at && l.uploaded_at - okAt > upLim) ev(b.coordinator_id, 'coordinator', l.uploaded_at, `رفع ${tag} اتأخر ${fmtDur(l.uploaded_at - okAt - upLim)}`, l.uploaded_at - okAt - upLim, `u${l.id}`);
    if (!(l.price > 0)) issue(`price:${l.id}`, 'odd', l.coordinator_id, l.batch_id, `${tag}: مالهاش سعر (0)`, 1);
    if (names[l.doctor_id] && !names[l.doctor_id].active && !l.video_at) issue(`inact:${l.id}`, 'odd', l.coordinator_id, l.batch_id, `${tag}: مبعوتة لدكتور حسابه متوقف`, 2);
  }
  // doctors with open work and no bot
  for (const d of all("SELECT DISTINCT l.doctor_id id, MIN(l.batch_id) bid FROM lectures l JOIN users u ON u.id=l.doctor_id WHERE (l.video_at IS NULL OR l.q_at IS NULL) AND l.deferred=0 AND l.excused=0 AND (u.tg_id IS NULL OR u.tg_id='') AND u.active=1 GROUP BY l.doctor_id"))
    issue(`nobot:${d.id}`, 'odd', d.id, d.bid, `${dr(nm(d.id))} عنده محاضرات مفتوحة وحسابه مش مربوط بالبوت، يعني مش بيوصله حاجة`, 2);
  for (const b of Object.values(batches)) {
    if (!b.coordinator_id || !(names[b.coordinator_id] || {}).active) issue(`nocoord:${b.id}`, 'odd', null, b.id, `دفعة ${b.code} مالهاش مسؤول دفعة شغال`, 2);
    if (!b.supervisor_id || !(names[b.supervisor_id] || {}).active) issue(`nosup:${b.id}`, 'odd', null, b.id, `دفعة ${b.code} مالهاش مشرف`, 1);
  }
  // v2.27 leader files: late to the supervisor / doctor (on the coordinator); a batch with fewer than 2 leaders (on the supervisor)
  try { const LD = require('./leaders'); LD.ensure(); const c = LD.cfg();
    for (const f of all("SELECT * FROM lfiles WHERE status IN ('new','sup') AND received_at>?", T - 14 * DAY)) { const b = batches[f.batch_id] || {}, lt = LD.lateOf(f, c, T);
      if (lt.doc_late) issue(`lfdoc:${f.id}`, 'lfile', b.coordinator_id || b.supervisor_id, f.batch_id, `ملف الليدر «${f.title}» (دفعة ${b.code}) عدّى عليه ${lt.doc_min} دقيقة ولسه ما اتبعتش للدكتور (المفروض ${c.sla_doc})`, 3);
      else if (f.status === 'new' && lt.sup_late) issue(`lfsup:${f.id}`, 'lfile', b.coordinator_id || b.supervisor_id, f.batch_id, `ملف الليدر «${f.title}» (دفعة ${b.code}) عدّى عليه ${lt.sup_min} دقيقة ولسه ما اتبعتش للمشرف (المفروض ${c.sla_sup})`, 2); }
    if (LD.botOf(require('./db').aid()).token) for (const a of Object.values(LD.assess())) {
      if (a.needs) issue(`needleaders:${a.batch_id}`, 'leaders', a.supervisor_id, a.batch_id, `دفعة ${a.code} محتاجة ليدرز جداد: ${a.reasons.join('؛ ')}`, 2);
      for (const x of a.leaders.filter(x => x.replace)) issue(`leaderidle:${x.id}`, 'leaders', a.supervisor_id, a.batch_id, `الليدر ${x.name} (دفعة ${a.code}): ${x.label}. ${x.why.join('، ')}. فكّر تستبدله`, 1); }
    for (const b of LD.shortBatches()) issue(`noleaders:${b.id}`, 'leaders', b.supervisor_id, b.id, `دفعة ${b.code} فيها ${b.n} ليدر بس، والمفروض 2 على الأقل. ضيف ليدر من «الليدرز والملفات»`, 2);
  } catch (e) { console.error('overseer leaders', e.message); }
  // v2.20 modules / exams per batch → open issues (on the batch supervisor)
  try { const MOD = require('./modules'); for (const b of Object.values(batches)) for (const x of MOD.batchIssues(b.id, T)) issue(x.key, 'exam', b.supervisor_id, b.id, `دفعة ${b.code}: ${x.text}`, x.sev); } catch (e) { console.error('overseer modules', e.message); }
  // staff not linked to the bot
  for (const u of Object.values(names)) if (u.active && ['coordinator', 'supervisor', 'cs'].includes(u.role) && !u.tg_id) issue(`nobotu:${u.id}`, 'odd', u.id, null, `${ROLE[u.role]} ${u.name} حسابه مش مربوط بالبوت`, 1);

  // ---- tickets
  for (const t of all('SELECT * FROM tickets WHERE created_at>=? OR closed_at IS NULL', T - 30 * DAY)) {
    const b = batches[t.batch_id] || {}, tag = `${t.kind === 'problem' ? (t.to_sup ? 'شكوى' : 'مشكلة') : 'سؤال'} #${t.id} (دفعة ${b.code || '?'})`, open = !t.closed_at;
    if (t.kind === 'problem') {
      const who = t.to_sup ? b.supervisor_id : b.coordinator_id;
      if (open && T - t.created_at > DAY) issue(`prob:${t.id}`, 'problem', who, t.batch_id, `${tag} مفتوحة من ${fmtDur(T - t.created_at)} عند ${nm(who)}: ${String(t.body).slice(0, 70)}`, t.to_sup ? 3 : 2);
      continue;
    }
    if (t.due_at && open && !t.delivered_at && T > t.due_at) issue(`due:${t.id}`, 'question', null, t.batch_id, `${tag} عدّى المهلة اللي خدمة العملاء حددتها بـ ${fmtDur(T - t.due_at)}`, 2);
    // doctor reply
    if (t.doctor_id && t.sent_doctor_at) {
      const end = t.reply_at || (open ? null : t.closed_at), wait = (end || T) - t.sent_doctor_at;
      if (wait > drH) { ev(t.doctor_id, 'doctor', end || T, `الرد على ${tag} اتأخر ${fmtDur(wait)}`, wait - drH, `t${t.id}`); if (!end && open) issue(`drep:${t.id}`, 'question', t.doctor_id, t.batch_id, `${tag}: ${dr(nm(t.doctor_id))} مارديش من ${fmtDur(wait)}`, 2); }
    }
    // coordinator forwarding (questions that go through him)
    if (!t.direct && !t.lecture_id) {
      const sentAt = t.sent_doctor_at || (t.reply_at && t.replied_by === b.coordinator_id ? t.reply_at : null), late = (sentAt || T) - t.created_at - lim;
      if (late > 0 && (sentAt || open)) { ev(b.coordinator_id, 'coordinator', sentAt || T, `${tag} اتأخر عنده ${fmtDur(late)} قبل ما يتبعت أو يترد`, late, `t${t.id}`); if (late > g) ev(b.supervisor_id, 'supervisor', sentAt || T, `${tag} عدّى مهلة المشرف بـ ${fmtDur(late - g)}`, late - g, `t${t.id}`); if (!sentAt && open) issue(`fwd:${t.id}`, 'question', b.coordinator_id, t.batch_id, `${tag} مستني ${nm(b.coordinator_id)} يبعته للدكتور أو يرد من ${fmtDur(T - t.created_at)}`, 2); }
    }
    // CS delivering the reply to the student
    if (t.returned_at) {
      const late = (t.delivered_at || T) - t.returned_at - csLim, csId = t.created_by;
      if (late > 0 && (t.delivered_at || open)) { ev(csId, 'cs', t.delivered_at || T, `رد ${tag} اتأخر يوصل للطالب ${fmtDur(late)}`, late, `t${t.id}`); if (!t.delivered_at && open) issue(`dlv:${t.id}`, 'question', csId, t.batch_id, `${tag}: الرد جاهز من ${fmtDur(T - t.returned_at)} ولسه ماوصلش للطالب`, 2); }
    }
  }
  // ---- checklist (coordinators) over the last 7 days
  for (const c of all("SELECT id FROM users WHERE role='coordinator' AND active=1")) for (let i = 1; i <= 7; i++) {
    const day = L.dayStr(T - i * DAY), done = one('SELECT COUNT(*) n FROM checklist WHERE user_id=? AND period=? AND done=1', c.id, day).n;
    if (done < Object.keys(L.DAILY).length) ev(c.id, 'coordinator', L.dayStart(T - i * DAY) + DAY - 1, `مهام يوم ${day}: خلّص ${done} من ${Object.keys(L.DAILY).length}`, 0, `ck${day}`);
  }
  return { T, issues, events: events.filter(e => e.at >= T - 7 * DAY && e.at <= T), names, batches };
}

/* ---------------- keep track of issues so unresolved ones carry over ---------------- */
function track(issues, T) {
  const seen = new Set();
  for (const i of issues) {
    seen.add(i.key);
    const ex = one('SELECT * FROM ov_issues WHERE key=?', i.key);
    if (!ex) run('INSERT INTO ov_issues(key,kind,user_id,batch_id,sup_id,text,sev,first_seen,last_seen) VALUES(?,?,?,?,?,?,?,?,?)', i.key, i.kind, i.user_id, i.batch_id, i.sup_id, i.text, i.sev, T, T);
    else run('UPDATE ov_issues SET text=?, sev=?, user_id=?, sup_id=?, last_seen=?, resolved_at=NULL WHERE key=?', i.text, i.sev, i.user_id, i.sup_id, T, i.key);
  }
  const resolved = all('SELECT * FROM ov_issues WHERE resolved_at IS NULL').filter(x => !seen.has(x.key));
  for (const x of resolved) run('UPDATE ov_issues SET resolved_at=? WHERE key=?', T, x.key);
  const open = all('SELECT * FROM ov_issues WHERE resolved_at IS NULL ORDER BY sev DESC, first_seen');
  return { open, resolved, carried: open.filter(x => x.first_seen < T - 6 * H) };
}

/* ---------------- warnings / deductions to suggest ---------------- */
function suggest(sc, T) {
  const by = new Map();
  for (const e of sc.events) { if (!by.has(e.user_id)) by.set(e.user_id, []); by.get(e.user_id).push(e); }
  const out = [];
  for (const [uid, evs] of by) {
    const u = sc.names[uid]; if (!u || !u.active) continue;
    const real = evs.filter(e => !String(e.ref).startsWith('ck')), refs = new Set(real.map(e => e.ref)), n = refs.size, worst = Math.max(0, ...real.map(e => e.late_ms)); // مهام اليوم بتتحسب لوحدها
    const ckMiss = evs.filter(e => String(e.ref).startsWith('ck')).length;
    if (n < 2 && worst < DAY && ckMiss < 4) continue; // مرة بالصدفة
    if (one("SELECT 1 FROM ov_suggestions WHERE user_id=? AND created_at>? AND status IN ('pending','ignored')", uid, T - 3 * DAY)) continue;
    const warned = one("SELECT created_at FROM ov_suggestions WHERE user_id=? AND status='warned' AND decided_at>? ORDER BY decided_at DESC", uid, T - 14 * DAY);
    const heavy = n >= 4 || worst >= 2 * DAY;
    const kind = warned && n >= 1 ? 'deduct' : heavy ? 'deduct' : 'warn';
    let amount = null;
    if (kind === 'deduct') {
      if (u.role === 'doctor') { const ids = [...refs].filter(r => r[0] === 'l').map(r => Number(r.slice(1))); const sum = ids.length ? one(`SELECT COALESCE(SUM(price),0) s FROM lectures WHERE id IN (${ids.join(',')})`).s : 0; amount = Math.round(sum * 0.1) || null; }
      else if (u.salary > 0) amount = Math.round(Math.min(0.1, 0.02 * Math.max(1, n)) * u.salary);
    }
    const lines = real.slice().sort((a, b) => b.late_ms - a.late_ms).filter((e, i, a) => a.findIndex(x => x.ref === e.ref) === i).slice(0, 5).map(e => `• ${e.text}`);
    if (ckMiss) lines.push(`• مهام اليوم ناقصة ${ckMiss} يوم من آخر 7`);
    const head = n ? `${n} تأخير في آخر 7 أيام${worst ? `، أكبرهم ${fmtDur(worst)}` : ''}` : `مهام اليوم ناقصة ${ckMiss} يوم من آخر 7`;
    const why = `${ROLE[u.role] || ''} ${u.name}: ${head}${warned ? '، وده بعد تحذير' : ''}\n${lines.join('\n')}`;
    const r = run('INSERT INTO ov_suggestions(user_id,kind,amount,reason,created_at) VALUES(?,?,?,?,?)', uid, kind, amount, why, T);
    out.push({ id: Number(r.lastInsertRowid), user_id: uid, kind, amount, reason: why });
  }
  return out;
}

/* ---------------- texts (rules-based; AI rewrites them when available) ---------------- */
function supervisorsOf(sc) { return all("SELECT id, name FROM users WHERE role='supervisor' AND active=1 ORDER BY name"); }
function ownerText(slot, sc, tr, sugs, ai) {
  const brand = setting('brand'), byKind = k => tr.open.filter(x => x.kind === k), age = x => fmtDur(sc.T - x.first_seen);
  const L_ = [`🧭 تقرير المشرف العام · ${brand} · ${slot === 'noon' ? 'الضهر' : slot === 'night' ? 'بالليل' : 'دلوقتي'} ${L.dayStr(sc.T)}`, ''];
  if (ai && ai.owner) L_.push(ai.owner.trim(), '');
  L_.push(`📌 مشاكل مفتوحة دلوقتي: ${tr.open.length}${tr.resolved.length ? ` · اتحل من آخر تقرير: ${tr.resolved.length} ✓` : ''}`);
  const sec = (title, arr, n = 8) => { if (!arr.length) return; L_.push('', `${title} (${arr.length})`); for (const x of arr.slice(0, n)) L_.push(`• ${x.text}${x.first_seen < sc.T - 6 * H ? ` ⏳ متقالة من ${age(x)}` : ''}`); if (arr.length > n) L_.push(`… و${arr.length - n} كمان في صفحة المشرف العام`); };
  sec('⏰ محاضرات متأخرة', byKind('late'));
  sec('✅ مستنية اعتماد', byKind('approve'), 5); sec('⬆️ مستنية رفع', byKind('upload'), 5);
  sec('💬 أسئلة متأخرة', byKind('question'), 6); sec('❗ مشاكل وشكاوى', byKind('problem'), 6);
  sec('🔍 حاجات غريبة', byKind('odd'), 8);
  // per supervisor
  const sups = supervisorsOf(sc);
  if (sups.length) {
    L_.push('', '👥 المشرفين:');
    for (const s of sups) { const mine = tr.open.filter(x => x.sup_id === s.id), own = sc.events.filter(e => e.user_id === s.id).length; L_.push(`• ${s.name}: ${mine.length ? `${mine.length} مشكلة مفتوحة في دفعاته` : 'دفعاته نضيفة ✓'}${own ? ` · اتأخر يتدخل ${own} مرة الأسبوع ده` : ''}`); }
  }
  // repeat offenders
  const cnt = new Map(); for (const e of sc.events) if (!String(e.ref).startsWith('ck')) cnt.set(e.user_id, new Set([...(cnt.get(e.user_id) || []), e.ref]));
  const rep = [...cnt].map(([id, s]) => ({ id, n: s.size })).filter(x => x.n >= 2).sort((a, b) => b.n - a.n);
  if (rep.length) { L_.push('', '🔁 بيكرروا التأخير (آخر 7 أيام):'); for (const x of rep.slice(0, 8)) { const u = sc.names[x.id] || {}; L_.push(`• ${ROLE[u.role] || ''} ${u.name}: ${x.n} مرة`); } }
  if (ai && ai.tips && ai.tips.length) { L_.push('', '💡 اقتراحات للتحسين:'); for (const t of ai.tips.slice(0, 5)) L_.push(`• ${t}`); }
  const pend = all("SELECT COUNT(*) n FROM ov_suggestions WHERE status='pending'")[0].n;
  if (sugs.length || pend) L_.push('', `⚖️ اقتراحات تحذير/خصم مستنية قرارك: ${pend} (تحت في رسايل منفصلة)`);
  if (!tr.open.length && !rep.length) L_.push('', 'كله ماشي تمام النهارده 👌');
  return L_.join('\n').slice(0, 4000);
}
function supText(s, sc, tr, ai) {
  if (ai && ai.supervisors && ai.supervisors[String(s.id)]) return ai.supervisors[String(s.id)].trim().slice(0, 3800);
  const mine = tr.open.filter(x => x.sup_id === s.id), own = sc.events.filter(e => e.user_id === s.id);
  if (!mine.length && !own.length) return null;
  const L_ = [`يا ${s.name.startsWith('د.') ? s.name : first(s.name)}، صباح الفل 🌿`, 'دي الحاجات اللي محتاجة متابعة منك في دفعاتك:', ''];
  const grp = {}; for (const x of mine) { const b = (sc.batches[x.batch_id] || {}).code || 'عام'; (grp[b] ||= []).push(x); }
  for (const [b, xs] of Object.entries(grp)) { L_.push(`📍 دفعة ${b}:`); for (const x of xs.slice(0, 8)) L_.push(`• ${x.text}${x.first_seen < sc.T - 6 * H ? ` (قايلينها من ${fmtDur(sc.T - x.first_seen)})` : ''}`); L_.push(''); }
  const cnt = new Map(); for (const e of sc.events) { if (String(e.ref).startsWith('ck')) continue; cnt.set(e.user_id, new Set([...(cnt.get(e.user_id) || []), e.ref])); }
  const mineIds = new Set(all('SELECT coordinator_id id FROM batches WHERE supervisor_id=? UNION SELECT DISTINCT doctor_id FROM lectures WHERE batch_id IN (SELECT id FROM batches WHERE supervisor_id=?)', s.id, s.id).map(r => r.id));
  const rep = [...cnt].filter(([id, set]) => mineIds.has(id) && set.size >= 2);
  if (rep.length) { L_.push('🔁 ناس بتكرر التأخير الأسبوع ده:'); for (const [id, set] of rep) L_.push(`• ${(sc.names[id] || {}).name}: ${set.size} مرة`); L_.push(''); }
  if (own.length) L_.push(`وبصراحة إنت كمان اتأخرت تتدخل ${own.length} مرة بعد ما المسؤول اتأخر، يا ريت تبقى أسرع شوية 🙏`, '');
  L_.push('يا ريت تتابع الحاجات دي النهارده وتطمني. شكرًا 💙');
  return L_.join('\n').slice(0, 3800);
}

/* ---------------- optional AI layer (Claude API) ---------------- */
async function claude(system, user, maxTokens = 2500) {
  const key = process.env.ANTHROPIC_API_KEY; if (!key) return null;
  try {
    const r = await fetch((process.env.ANTHROPIC_API_URL || 'https://api.anthropic.com') + '/v1/messages', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
      signal: AbortSignal.timeout(90e3),
    });
    const j = await r.json(); if (!r.ok) { console.error('claude', j.error && j.error.message); return null; }
    return (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('').trim() || null;
  } catch (e) { console.error('claude', e.message); return null; }
}
const SYS = 'إنت "المشرف العام" لأكاديمية بتشرح محاضرات طب، وبتشتغل لصاحب الأكاديمية. بتكتب بالعامية المصرية البسيطة، مختصر ومباشر ومحترم، من غير فصحى ومن غير مبالغة. اعتمد بس على البيانات اللي قدامك، ماتألفش أرقام أو أسماء.';
async function aiLayer(slot, sc, tr) {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  const sups = supervisorsOf(sc).map(s => ({ id: s.id, name: s.name, batches: Object.values(sc.batches).filter(b => b.supervisor_id === s.id).map(b => ({ code: b.code, coordinator: (sc.names[b.coordinator_id] || {}).name })) }));
  const data = { academy: setting('brand'), slot, now: L.dayStr(sc.T), open_issues: tr.open.map(x => ({ text: x.text, kind: x.kind, since_hours: Math.round((sc.T - x.first_seen) / H), supervisor_id: x.sup_id })), resolved_since_last: tr.resolved.length,
    week_events: sc.events.filter(e => !String(e.ref).startsWith('ck')).map(e => ({ who: (sc.names[e.user_id] || {}).name, role: e.role, what: e.text })), supervisors: sups };
  const out = await claude(SYS, `دي بيانات النهارده بصيغة JSON:\n${JSON.stringify(data).slice(0, 60000)}\n\nرجّع JSON بس (من غير أي كلام قبله أو بعده) بالشكل ده:\n{"owner": "تحليل لصاحب الأكاديمية في 4-8 سطور: الشغل ماشي إزاي، أهم 3 حاجات محتاجة تدخل، والسبب الغالب للمشاكل", "tips": ["3-5 اقتراحات عملية لتحسين الشغل"], "supervisors": {"<supervisor id>": "رسالة لكل مشرف عنده مشاكل، كأن صاحب الأكاديمية هو اللي كاتبها، بالعامية، فيها مشاكل دفعاته بالأسماء والأرقام، والحاجات اللي هو نفسه مقصّر فيها بأسلوب لطيف وواضح، وتختم بطلب متابعة"}}`);
  if (!out) return null;
  try { const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)); return typeof j.owner === 'string' ? j : null; } catch { return null; }
}
async function ask(question) {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  const sc = scan(), tr = { open: all('SELECT * FROM ov_issues WHERE resolved_at IS NULL') };
  const T = Date.now(), M = 30 * DAY;
  const people = all('SELECT id, name, role FROM users WHERE active=1 AND owner_id IS NULL').map(u => ({ name: u.name, role: u.role }));
  const lectures = all('SELECT l.name, l.type, l.price, l.sent_at, l.video_at, l.q_at, l.uploaded_at, l.excused, d.name doctor, b.code batch FROM lectures l JOIN users d ON d.id=l.doctor_id JOIN batches b ON b.id=l.batch_id WHERE l.sent_at>? ORDER BY l.sent_at DESC LIMIT 400', T - M)
    .map(l => ({ ...l, sent: L.dayStr(l.sent_at), video_late_h: l.video_at ? Math.round((l.video_at - l.sent_at - L.deadline()) / H) : null, sent_at: undefined, video_at: undefined, q_at: l.q_at ? 1 : 0, uploaded_at: l.uploaded_at ? 1 : 0 }));
  const data = { academy: setting('brand'), today: L.dayStr(T), people, batches: Object.values(sc.batches).map(b => ({ code: b.code, coordinator: (sc.names[b.coordinator_id] || {}).name, supervisor: (sc.names[b.supervisor_id] || {}).name })), open_issues: tr.open.map(x => x.text), week_events: sc.events.map(e => ({ who: (sc.names[e.user_id] || {}).name, what: e.text })), lectures_last_30_days: lectures };
  return claude(SYS + ' جاوب على سؤال صاحب الأكاديمية من البيانات، في رسالة تليجرام قصيرة (أقل من 15 سطر).', `البيانات:\n${JSON.stringify(data).slice(0, 80000)}\n\nالسؤال: ${String(question).slice(0, 800)}`, 1500);
}

/* ---------------- run one report and deliver it to the platform owners only ---------------- */
async function report(slot = 'night', { deliver = true } = {}) {
  ensureTables();
  const sc = scan(), tr = track(sc.issues, sc.T), sugs = suggest(sc, sc.T);
  const ai = await aiLayer(slot, sc, tr);
  const text = ownerText(slot, sc, tr, sugs, ai);
  const rid = Number(run('INSERT INTO ov_reports(slot,at,text,ai) VALUES(?,?,?,?)', slot, sc.T, text, ai ? 1 : 0).lastInsertRowid);
  const msgs = [];
  for (const s of supervisorsOf(sc)) { const t = supText(s, sc, tr, ai); if (t) msgs.push({ id: Number(run('INSERT INTO ov_msgs(report_id,sup_id,text) VALUES(?,?,?)', rid, s.id, t).lastInsertRowid), sup: s, text: t }); }
  if (deliver) await send(text, msgs, all("SELECT * FROM ov_suggestions WHERE status='pending' ORDER BY created_at"));
  return { id: rid, text, msgs, suggestions: sugs, open: tr.open.length, ai: !!ai };
}
const ownerChats = () => D.core.prepare('SELECT tg_id FROM owners WHERE active=1 AND tg_id IS NOT NULL').all().map(o => o.tg_id);
const sugText = s => { const u = one('SELECT name, role FROM users WHERE id=?', s.user_id) || {}; return `${s.kind === 'deduct' ? '💸 اقتراح خصم' : '⚠️ اقتراح تحذير'} · ${ROLE[u.role] || ''} ${u.name || ''}\n${s.reason}${s.kind === 'deduct' ? `\n\nالخصم المقترح: ${s.amount ? money(s.amount) : 'حدده إنت من صفحة المشرف العام'}` : ''}`; };
const sugKb = s => ({ inline_keyboard: [[...(s.kind === 'deduct' && s.amount ? [{ text: `✅ اعتمد الخصم (${money(s.amount)})`, callback_data: `ovs:${s.id}:a` }] : []), { text: '⚠️ ابعتله تحذير', callback_data: `ovs:${s.id}:w` }], [{ text: 'تجاهل', callback_data: `ovs:${s.id}:i` }]] });
async function send(text, msgs, sugs) {
  const bot = require('./bot');
  for (const chat of ownerChats()) {
    const site = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
    await bot.send(chat, text, /^https:\/\//.test(site) ? { reply_markup: { inline_keyboard: [[{ text: '📊 افتح المشاكل في المنصة (عرض + حل)', url: `${site}/#overseer` }]] } } : {});
    for (const m of msgs) await bot.send(chat, `✉️ رسالة جاهزة لـ ${m.sup.name}:\n\n${m.text}`, { reply_markup: { inline_keyboard: [[{ text: `📤 ابعتها لـ ${m.sup.name}`, callback_data: `ovm:${m.id}` }]] } });
    for (const s of sugs) await bot.send(chat, sugText(s), { reply_markup: sugKb(s) });
  }
}

/* ---------------- owner decisions ---------------- */
function warnText(u, s) { return `أهلاً ${first(u.name)} 👋\nإحنا لاحظنا إن فيه تأخير اتكرر الفترة اللي فاتت:\n${s.reason.split('\n').slice(1).join('\n')}\n\nده تحذير ودي، يا ريت نلتزم بالمواعيد عشان مانضطرش لخصم المرة الجاية. ولو فيه ظرف أو حاجة معطّلاك كلّمنا على طول 🙏`; }
async function decide(owner, sid, act, amount) {
  ensureTables();
  const s = one('SELECT * FROM ov_suggestions WHERE id=?', sid); if (!s) return { error: 'الاقتراح ده مش موجود' };
  if (s.status !== 'pending') return { error: 'اتاخد فيه قرار قبل كده' };
  const u = one('SELECT * FROM users WHERE id=?', s.user_id), bot = require('./bot'), n = Date.now();
  if (act === 'a') {
    const amt = Number(amount ?? s.amount); if (!(amt > 0)) return { error: 'حدد مبلغ الخصم' };
    const r = run("INSERT INTO penalties(user_id,reason,kind,amount,status,proposed_by,decided_by,created_at,decided_at) VALUES(?,?,?,?,'approved',?,?,?,?)", s.user_id, s.reason.split('\n')[0] + ' (المشرف العام)', 'خصم', amt, owner.id, owner.id, n, n);
    run("UPDATE ov_suggestions SET status='approved', amount=?, decided_at=?, penalty_id=? WHERE id=?", amt, n, Number(r.lastInsertRowid), sid);
    const p = one('SELECT * FROM penalties WHERE id=?', Number(r.lastInsertRowid)); await bot.notifyPenalty(p);
    return { ok: true, msg: `الخصم اتسجل على ${u.name} ✓` };
  }
  if (act === 'w') { run("UPDATE ov_suggestions SET status='warned', decided_at=? WHERE id=?", n, sid); if (u.tg_id) await bot.send(u.tg_id, warnText(u, s)); return { ok: true, msg: u.tg_id ? `التحذير اتبعت لـ ${u.name} ✓` : `${u.name} مش مربوط بالبوت، التحذير اتسجل بس` }; }
  run("UPDATE ov_suggestions SET status='ignored', decided_at=? WHERE id=?", n, sid); return { ok: true, msg: 'اتجاهل' };
}
async function sendSupMsg(mid) {
  ensureTables();
  const m = one('SELECT * FROM ov_msgs WHERE id=?', mid); if (!m) return { error: 'الرسالة دي مش موجودة' };
  const s = one('SELECT name, tg_id FROM users WHERE id=?', m.sup_id) || {};
  if (m.sent_at) return { error: 'اتبعتت قبل كده' };
  if (!s.tg_id) return { error: `${s.name || 'المشرف'} مش مربوط بالبوت. انسخ الرسالة وابعتهاله بنفسك.` };
  await require('./bot').send(s.tg_id, m.text); run('UPDATE ov_msgs SET sent_at=? WHERE id=?', Date.now(), mid);
  return { ok: true, msg: `اتبعتت لـ ${s.name} ✓` };
}
async function onCallback(q, user) {
  const bot = require('./bot'), ans = text => bot.call('answerCallbackQuery', { callback_query_id: q.id, text, show_alert: text.length > 40 });
  if (!user || !user.owner_id) return ans('ده لمالك المنصة بس');
  let r;
  const m1 = /^ovm:(\d+)$/.exec(q.data), m2 = /^ovs:(\d+):([awi])$/.exec(q.data);
  if (m1) r = await sendSupMsg(Number(m1[1])); else if (m2) r = await decide(user, Number(m2[1]), m2[2]); else return ans('');
  if (r.error) return ans(r.error);
  await ans(r.msg);
  return bot.call('editMessageReplyMarkup', { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [[{ text: r.msg, callback_data: 'noop' }]] } });
}

/* ---------------- schedule ---------------- */
const SLOTS = { night: 'ov_night_time', noon: 'ov_noon_time' };
async function tick() {
  const hm = L.localHM(), day = L.dayStr();
  for (const [slot, key] of Object.entries(SLOTS)) {
    const t = setting(key) || (slot === 'night' ? '23:00' : '11:00'); if (!t || t === 'off') continue;
    const [h, m] = t.split(':').map(Number), now = Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5)), at = h * 60 + m;
    if (now >= at && now < at + 120 && run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', `ov:${slot}:${day}`, Date.now()).changes) await report(slot);
  }
}

async function deliverNow(r) { return send(r.text, r.msgs, all("SELECT * FROM ov_suggestions WHERE status='pending' ORDER BY created_at")); }
module.exports = { deliverNow, scan, track, suggest, report, decide, sendSupMsg, onCallback, ask, tick, ensureTables, claude };
