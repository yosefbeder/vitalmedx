'use strict';
// v2.38 «جداول مذاكرة»: a full study schedule for any period (a week, a month, custom dates) over exactly the part of the
// curriculum the supervisor picks: a module, some subjects, some lectures, or the lectures that arrived between two dates.
// Every chosen lecture appears exactly once. The AI (the academy's key) orders them sensibly and writes a short tip per day;
// the layout itself is computed here, so the plan is always complete and the dates are always right.
const fs = require('node:fs'), path = require('node:path');
const D = require('./db');
const L = require('./logic');
const { one, all, run } = D;
let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid();
  D.cur().exec('CREATE TABLE IF NOT EXISTS study_plans(id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL, module_id INTEGER, title TEXT NOT NULL, opts TEXT, data TEXT, pdf_path TEXT, ai INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, created_by INTEGER)');
}
const DAYN = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const dayMs = s => Date.parse(String(s).slice(0, 10) + 'T00:00:00Z');
const err = (m, status = 400) => Object.assign(new Error(m), { status });

// which lectures: module / subjects / lecture ids / arrived between two dates (delivered lectures only)
function pickLectures(bid, o) {
  let ls = require('./autocoord')._modLectures(bid, o.module_id || null).filter(l => l.video_file || l.q_file);
  if (!o.include_revision) ls = ls.filter(l => l.type !== 'revision');
  if (o.subjects && o.subjects.length) { const set = new Set(o.subjects.map(s => String(s).toLowerCase())); ls = ls.filter(l => set.has(String(l.subject || '').toLowerCase())); }
  if (o.lecture_ids && o.lecture_ids.length) { const set = new Set(o.lecture_ids.map(Number)); ls = ls.filter(l => set.has(l.id)); }
  if (o.received_from) ls = ls.filter(l => (l.sent_at || 0) >= dayMs(o.received_from));
  if (o.received_to) ls = ls.filter(l => (l.sent_at || 0) < dayMs(o.received_to) + L.DAY);
  return ls.map(l => ({ id: l.id, name: require('./clean').cleanTitle(l.name), subject: l.subject || 'عام', type: l.type, at: l.sent_at }));
}
function calendar(o) {
  const start = dayMs(o.start || L.dayStr()); let end;
  if (o.period === 'week') end = start + 6 * L.DAY; else if (o.period === 'month') end = start + 29 * L.DAY; else end = dayMs(o.end || iso(start + 13 * L.DAY));
  if (!(end >= start)) throw err('تاريخ النهاية لازم بعد البداية'); if ((end - start) / L.DAY > 120) throw err('أقصى مدة 120 يوم');
  const off = new Set((o.off_days || []).map(Number)), days = [];
  for (let t = start; t <= end; t += L.DAY) days.push({ date: iso(t), dow: new Date(t).getUTCDay(), off: off.has(new Date(t).getUTCDay()) });
  return days;
}
// lay the lectures over the study days: even spread, a revision day every N study days, final revision at the end
function layout(lectures, days, o) {
  const work = days.filter(d => !d.off), finalRev = Math.min(Number(o.final_rev ?? 1) || 0, Math.max(0, work.length - 1));
  const studyPool = work.slice(0, work.length - finalRev), every = Number(o.rev_every || 0);
  const revIdx = new Set(); if (every > 1) studyPool.forEach((d, i) => { if ((i + 1) % every === 0 && i < studyPool.length - 1) revIdx.add(d.date); });
  const studyDays = studyPool.filter(d => !revIdx.has(d.date)); if (!studyDays.length && lectures.length) throw err('مفيش أيام مذاكرة كفاية في الفترة دي');
  const out = new Map(days.map(d => [d.date, { date: d.date, day: DAYN[d.dow], kind: d.off ? 'off' : 'study', lectures: [], tip: '' }]));
  studyDays.forEach((d, i) => { const chunk = lectures.slice(Math.round(i * lectures.length / studyDays.length), Math.round((i + 1) * lectures.length / studyDays.length)); const x = out.get(d.date); x.lectures = chunk; if (!chunk.length) x.kind = 'practice'; });
  let sinceRev = []; for (const d of days) { const x = out.get(d.date); if (x.kind === 'study') sinceRev.push(...x.lectures); if (revIdx.has(d.date)) { x.kind = 'rev'; x.covers = sinceRev.map(l => l.name); sinceRev = []; } }
  work.slice(work.length - finalRev).forEach((d, i, arr) => { const x = out.get(d.date); x.kind = i === arr.length - 1 ? 'final' : 'rev'; x.covers = i === arr.length - 1 ? ['كل المنهج + التجميعات + بنك الأسئلة'] : ['النص الأول من المنهج']; });
  return [...out.values()];
}
// AI: a sensible order (same subject together, basics before what builds on them) + one short tip per study day
async function aiOrder(lectures) {
  const CL = require('./claude'); if (!CL.enabled() || lectures.length < 3) return null;
  if (CL.blocked()) throw err('مفتاح الـ AI واقف (الرصيد خلص أو وصل الحد). زوّد الرصيد أو اعمل الجدول من غير ترتيب ذكي.', 409);
  const list = lectures.map((l, i) => `${i + 1}. [${l.subject}] ${l.name}`).join('\n');
  const t = await CL.ask('You plan medical study schedules. Output JSON only.', [{ role: 'user', content: `Order these lectures for studying: keep each subject's lectures together and in their natural sequence (basics first, lecture numbers ascending), and interleave subjects only when it helps. Use EVERY number exactly once.\n${list}\nReturn {"order":[numbers...]}` }], 2000);
  if (!t && CL.blocked()) throw err('مفتاح الـ AI وقف وإحنا بنعمل الجدول (الرصيد خلص). زوّد الرصيد وجرّب تاني.', 409);
  let j; try { j = JSON.parse(/\{[\s\S]*\}/.exec(t || '')[0]); } catch { return null; }
  const ord = (j.order || []).map(Number); if (ord.length !== lectures.length || new Set(ord).size !== lectures.length || ord.some(n => !(n >= 1 && n <= lectures.length))) return null; // not a full permutation → keep our order
  return ord.map(n => lectures[n - 1]);
}
async function aiTips(days) {
  const CL = require('./claude'); const study = days.filter(d => d.kind === 'study' && d.lectures.length); if (!CL.enabled() || CL.blocked() || !study.length) return;
  const t = await CL.ask('You are a friendly Egyptian medical tutor. Output JSON only.', [{ role: 'user', content: `For each study day write ONE short tip in Egyptian Arabic (max 14 words), practical, about how to study that day's lectures (keep medical terms in English). No university names.\n${study.map((d, i) => `${i + 1}. ${d.lectures.map(l => l.name).join(' + ')}`).join('\n')}\nReturn {"tips":["..."]}` }], 1500);
  try { const tips = JSON.parse(/\{[\s\S]*\}/.exec(t || '')[0]).tips || []; study.forEach((d, i) => { if (tips[i]) d.tip = String(tips[i]).replace(/(?:\+?\d[\d\s-]{8,}\d)/g, '').slice(0, 140); }); } catch { /* no tips */ }
}
async function create(u, o) {
  ensure(); const bid = Number(o.batch_id), b = one('SELECT * FROM batches WHERE id=?', bid); if (!b) throw err('الدفعة مش موجودة', 404);
  const m = o.module_id ? one('SELECT * FROM modules WHERE id=? AND batch_id=?', Number(o.module_id), bid) : null; if (o.module_id && !m) throw err('الموديول مش من الدفعة دي');
  let lectures = pickLectures(bid, { ...o, module_id: m ? m.id : null }); if (!lectures.length) throw err('مفيش محاضرات وصلت بالاختيار ده');
  const days = calendar(o); let ai = 0;
  if (o.smart !== false) { const ord = await aiOrder(lectures); if (ord) { lectures = ord; ai = 1; } }
  const plan = layout(lectures, days, o); if (ai || o.smart !== false) await aiTips(plan).catch(() => null);
  const scope = [m ? m.name : 'كل الموديولات', o.subjects && o.subjects.length ? o.subjects.join('، ') : null, o.lecture_ids && o.lecture_ids.length ? `${lectures.length} محاضرة مختارة` : null, o.received_from || o.received_to ? `اللي وصل من ${o.received_from || 'الأول'} لـ ${o.received_to || 'النهارده'}` : null].filter(Boolean).join(' · ');
  const title = String(o.title || '').trim().slice(0, 120) || `جدول مذاكرة ${o.period === 'week' ? 'أسبوعي' : o.period === 'month' ? 'شهري' : ''} · ${m ? require('./clean').cleanTitle(m.name) : 'الدفعة'}`.replace(/\s+/g, ' ');
  const data = { title, scope, from: days[0].date, to: days[days.length - 1].date, lectures: lectures.length, days: plan };
  const r = run('INSERT INTO study_plans(batch_id,module_id,title,opts,data,ai,created_at,created_by) VALUES(?,?,?,?,?,?,?,?)', bid, m ? m.id : null, title, JSON.stringify(o), JSON.stringify(data), ai, Date.now(), u ? u.id : null);
  const id = Number(r.lastInsertRowid); await makePdf(id).catch(e => console.error('plan pdf', e.message)); return get(id);
}
function text(d) {
  const K = { off: '😴 إجازة', practice: '📝 حل أسئلة اللي فات', rev: '🔁 مراجعة', final: '🏁 مراجعة نهائية' };
  return [`📅 ${d.title}`, `${d.scope}`, `من ${d.from} لـ ${d.to} · ${d.lectures} محاضرة`, '', ...d.days.map(x => `${x.day} ${x.date.slice(5).replace('-', '/')}‏: ${x.kind === 'study' ? `⁦${x.lectures.map(l => l.name).join(' · ')}⁩${x.tip ? `\n   💡 ${x.tip}` : ''}` : K[x.kind] + (x.covers && x.covers.length ? `: ${x.covers.slice(0, 6).join(' · ')}${x.covers.length > 6 ? '…' : ''}` : '')}`), '', 'ذاكر المحاضرة وحل أسئلتها في نفس اليوم ✍️ بالتوفيق 🤍'].join('\n');
}
async function makePdf(id) {
  const p = one('SELECT * FROM study_plans WHERE id=?', id), d = JSON.parse(p.data), H = require('./htmlpdf'), AC = require('./autocoord');
  let buf; if (H.available()) buf = await H.render(H.planHtml(d, { ...AC.brandOf(), title: d.title, chips: [d.scope, `${d.from} → ${d.to}`, `${d.lectures} محاضرة`] }));
  else { const blocks = [{ note: `${d.scope} · ${d.from} → ${d.to}` }]; for (const x of d.days) { blocks.push({ h: `${x.day} ${x.date}` }); blocks.push(x.kind === 'study' ? { bullets: x.lectures.map(l => `[${l.subject}] ${l.name}`) } : { p: x.kind }); } buf = require('./pdfdoc').render({ ...AC.brandOf(), kind: 'Study plan', title: d.title, blocks }); }
  const dir = path.join(D.DATA_DIR, 'plans'); fs.mkdirSync(dir, { recursive: true }); const fp = path.join(dir, `a${D.aid()}-p${id}.pdf`); fs.writeFileSync(fp, buf);
  run('UPDATE study_plans SET pdf_path=? WHERE id=?', fp, id); return fp;
}
function get(id) { ensure(); const p = one('SELECT * FROM study_plans WHERE id=?', id); if (!p) throw err('الجدول مش موجود', 404); const d = JSON.parse(p.data); return { id: p.id, batch_id: p.batch_id, module_id: p.module_id, title: p.title, ai: !!p.ai, created_at: p.created_at, ...d, text: text(d), pdf: !!p.pdf_path }; }
function list(bid) { ensure(); return all('SELECT id, title, module_id, ai, created_at, data FROM study_plans WHERE batch_id=? ORDER BY id DESC LIMIT 50', bid).map(p => { const d = JSON.parse(p.data); return { id: p.id, title: p.title, ai: !!p.ai, created_at: p.created_at, from: d.from, to: d.to, lectures: d.lectures, scope: d.scope }; }); }
function pdfOf(id) { ensure(); const p = one('SELECT * FROM study_plans WHERE id=?', id); if (!p || !p.pdf_path || !fs.existsSync(p.pdf_path)) throw err('مفيش PDF', 404); return { buf: fs.readFileSync(p.pdf_path), name: `${p.title.replace(/[^\w؀-ۿ\- ]+/g, '').slice(0, 60) || 'plan'}.pdf`, plan: p }; }
async function send(u, id, to) {
  const { buf, name, plan } = pdfOf(id), AC = require('./autocoord'), b = one('SELECT * FROM batches WHERE id=?', plan.batch_id);
  const chat = to === 'pub' ? b.pub_chan_id : to === 'chan' ? AC.privChan({ batch_id: plan.batch_id, module_id: plan.module_id }) : (one('SELECT tg_id FROM users WHERE id=?', u.id) || {}).tg_id;
  if (!chat) throw err(to === 'me' ? 'اربط حسابك بالبوت الأول' : 'اكتب رقم القناة الأول من «الدفعات والدكاترة» ← القنوات');
  const r = await require('./bot').sendFile('sendDocument', 'document', chat, buf, name, `📅 ${plan.title}`, 'application/pdf'); if (!r) throw err('مقدرتش أبعت، اتأكد إن البوت أدمن في القناة', 502);
  return { ok: true };
}
function remove(id) { ensure(); const p = one('SELECT pdf_path FROM study_plans WHERE id=?', id); if (p && p.pdf_path) try { fs.unlinkSync(p.pdf_path); } catch { /* gone */ } run('DELETE FROM study_plans WHERE id=?', id); }
module.exports = { ensure, create, get, list, pdfOf, send, remove, layout, calendar, pickLectures };
