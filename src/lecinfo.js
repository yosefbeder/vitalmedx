'use strict';
// v2.46.8 «📚 حالة محاضرة» for customer service (team bot): only the lectures of now (open modules), and for each one what to tell the student:
// explained → WHERE it is on Nerdio (course ← part ← kind ← subject) · at the doctor → when it's expected · explained last year → shown on Nerdio or waiting
// (with «⏰ استعجل الإظهار» → the supervisor and the batch follower).
const D = require('./db'), L = require('./logic');
const { one, all, run } = D;
const PART = { theory: 'نظري', practical: 'عملي' }, KIND = { main: 'أساسي', review: 'مراجعة' };
const day = t => new Date(t + 3 * 3600e3).toISOString().slice(0, 10);
const when = t => { const d = day(t), today = day(Date.now()), tom = day(Date.now() + 864e5); return d === today ? 'النهارده' : d === tom ? 'بكرة' : `يوم ${d}`; };
function nerdioPlace(l) {
  let j = null; try { require('./nerdio').ensure(); j = one('SELECT * FROM nerdio_jobs WHERE lecture_id=?', l.id); } catch { /* */ }
  let p = {}; try { p = j && j.payload ? JSON.parse(j.payload) : require('./nerdio').payload(l); } catch { /* */ }
  const where = [p.module && `كورس ${p.module}`, PART[p.part], KIND[p.kind], p.subject].filter(Boolean).join(' ← ');
  return { sent: !!(j && j.status === 'sent'), where };
}
function eta(l) {
  let f = null; try { require('./docfollow').ensure(); f = one('SELECT * FROM doc_follow WHERE lecture_id=?', l.id); } catch { /* */ }
  if (f && f.answer === 'now' && f.answer_at > Date.now() - 6 * 3600e3) return 'الدكتور قال إنه بيسجّلها دلوقتي، فمتوقع تنزل النهارده';
  if (f && f.promise_at && f.promise_at > Date.now() - 864e5) return `الدكتور قال هيبعتها ${when(f.promise_at)}`;
  if (f && f.answer === 'today' && day(f.answer_at || 0) === day(Date.now())) return 'الدكتور قال هيبعتها النهارده';
  if (f && f.answer === 'tom' && f.answer_at > Date.now() - 2 * 864e5) return `الدكتور قال هيبعتها ${when(f.answer_at + 864e5)}`;
  const due = l.sent_at + L.deadline();
  return due > Date.now() ? `متوقع تنزل في خلال ${when(due)}` : 'متأخرة عند الدكتور، والمتابع بيستعجله';
}
// one hit → its line(s) and buttons
function describe(x) {
  const lec = id => (id ? one('SELECT * FROM lectures WHERE id=?', id) : null);
  if (x.kind === 'file') { const f = one('SELECT * FROM lfiles WHERE id=?', x.id); if (!f) return null;
    if (f.status === 'reused') { let s = null; try { s = f.nx_show ? JSON.parse(f.nx_show) : null; } catch { /* */ }
      if (s && s.state === 'done') { const m = f.module_id ? one('SELECT name, share_link FROM modules WHERE id=?', f.module_id) : null; let path = null; // v2.46.22 where it is now (the course list «سجل تغييرات نيرديو» keeps)
        try { require('./nxlog').ensure(); const ids = [].concat(s.ids || []).filter(Boolean); const r = ids.length ? one(`SELECT path, title FROM nxl_snap WHERE item_id IN (${ids.map(() => '?').join(',')}) LIMIT 1`, ...ids) : s.title ? one("SELECT path FROM nxl_snap WHERE kind='video' AND title=? LIMIT 1", C0(s.title)) : null; if (r && r.path) path = r.path; } catch { /* */ }
        const where = path || (m ? `كورس المديول (${C0(m.name)})` : null);
        return { stage: 'old', text: `«${f.title}»: اتشرحت السنة اللي فاتت ✅ واتظهرت على نيرديو${s.title ? ` باسم «${s.title}»` : ''}${where ? `\n📍 مكانها: ${where}` : ''}${m && m.share_link ? `\n🔗 ${m.share_link}` : ''}`, student: `المحاضرة «${C0(f.title)}» مشروحة ومتاحة على المنصة ✅${where ? ` هتلاقيها في: ${where}` : ''}`.slice(0, 200) }; }
      return { text: `«${f.title}»: اتشرحت السنة اللي فاتت ✅، بس لسه مستنية إظهار على نيرديو ⏳ (المشرف أو المتابع بيظهرها)`, urge: f.id }; }
    const l = lec(f.lecture_id || f.dup_lecture); if (l) return describe({ kind: 'lecture', id: l.id, title: f.title });
    if (f.status === 'dup' || f.dup_of || f.dup_lecture) { const alt = liveTwin(f); if (alt) { const r = describe(alt); if (r) return { ...r, text: `«${f.title}» هي نفس «${alt.title}»\n${r.text}` }; } } // v2.46.23 closed on a lecture deleted since: its live twin (by content)
    if (f.dup_of) { const o = one('SELECT id, title FROM lfiles WHERE id=?', f.dup_of); if (o) { const r = describe({ kind: 'file', id: o.id }); if (r) return { ...r, text: `«${f.title}» هي نفس «${o.title}»\n${r.text}` }; } }
    if (['new', 'sup', 'doctor'].includes(f.status)) return { stage: 'prep', text: `«${f.title}»: وصلتنا وبتتجهز للدكتور ⏳ (لسه ماراحتش للدكتور)`, student: `المحاضرة «${C0(f.title)}» وصلتنا وبتتجهز، وأول ما تنزل على المنصة هتلاقيها`.slice(0, 200) };
    if (f.status === 'cancel') return { text: `«${f.title}»: اتلغت / مش علينا ❌${f.note ? ` (${f.note})` : ''}` };
    if (f.status === 'done') return { text: `«${f.title}»: اتشرحت ✅` };
    if (f.status === 'dup') return { stage: 'check', text: `«${f.title}»: اتقفلت إنها اتبعتت قبل كده، بس المحاضرة الأصلية مش لاقيها (غالبًا اتمسحت) ⚠️\nاسأل متابع الدفعة قبل ما ترد على الطالب.`, student: `المحاضرة «${C0(f.title)}» بنتأكد من حالتها وهنرد عليك في أقرب وقت`.slice(0, 200) };
    return { text: `«${f.title}»: ${x.status_label || ST_AR[f.status] || 'حالتها مش واضحة، اسأل متابع الدفعة'}` }; }
  const l = lec(x.id); if (!l) return null; return lectureStatus(l, x.title || l.name);
}
// v2.46.23 the words, never the codes
const ST_AR = { new: 'وصلتنا وبتتجهز ⏳', sup: 'وصلتنا وبتتجهز ⏳', doctor: 'عند الدكتور ⏳', done: 'اتشرحت ✅', reused: 'اتشرحت السنة اللي فاتت ✅', dup: 'اتبعتت قبل كده', cancel: 'اتلغت ❌', draft: 'لسه مسودة' };
// a file closed as «اتبعتت قبل كده» on a lecture deleted since → the same file (or ≥88% of its content) that is alive: explained / up / at the doctor
function liveTwin(f) { const seen = new Set([f.id]), score = x => (x.lecture_id && one('SELECT 1 FROM lectures WHERE id=? AND uploaded_at IS NOT NULL', x.lecture_id) ? 3 : x.lecture_id ? 2 : x.status === 'reused' ? 1 : 0);
  const cands = [];
  if (f.sha1) for (const x of all("SELECT id, title, status, lecture_id FROM lfiles WHERE sha1=? AND id<>? AND status NOT IN ('cancel','draft')", f.sha1, f.id)) { seen.add(x.id); if ((x.lecture_id && one('SELECT 1 FROM lectures WHERE id=?', x.lecture_id)) || x.status === 'reused') cands.push(x); }
  try { const r = require('./docindex').result('f' + f.id), th = (require('./docindex').th() || {}).same || 88;
    for (const it of (r && r.current) || []) { if (!(it.same_file || (it.content || 0) >= th)) continue;
      if (it.file_id && !seen.has(it.file_id)) { seen.add(it.file_id); const x = one('SELECT id, title, status, lecture_id FROM lfiles WHERE id=?', it.file_id); if (x && ((x.lecture_id && one('SELECT 1 FROM lectures WHERE id=?', x.lecture_id)) || x.status === 'reused')) cands.push(x); }
      else if (!it.file_id && it.lecture_id && one('SELECT 1 FROM lectures WHERE id=?', it.lecture_id)) cands.push({ id: null, title: it.title, lecture_id: it.lecture_id }); } } catch { /* */ }
  const best = cands.sort((a, b) => score(b) - score(a))[0]; if (!best) return null;
  return best.id ? { kind: 'file', id: best.id, title: best.title } : { kind: 'lecture', id: best.lecture_id, title: best.title }; }
// v2.46.22 a lecture's exact stage, for customer service: and for each stage a ready message for the student (no doctor's name, nothing inside)
// the place on Nerdio is the one «📋 مراجعة الرفع» FOUND there; marked «اترفعت» and not found → the team checks first, no place is said
const C0 = s => { try { return require('./clean').cleanTitle(s); } catch { return String(s || ''); } };
function verifiedPlace(l) { let c = null; try { require('./nxreview').ensure(); c = one('SELECT * FROM nx_check WHERE lecture_id=?', l.id); } catch { /* */ }
  const m = l.module_id ? one('SELECT share_link FROM modules WHERE id=?', l.module_id) : null, link = (m && m.share_link) || null;
  const cn = t => { try { return require('./nerdiomcp').cleanName(t); } catch { return String(t || ''); } }; // the course's name first, the titles without their emojis
  if (c && c.path) { const p = c.path.split(' ← ').map(cn).join(' ← '), co = c.course ? cn(c.course) : ''; c = { ...c, path: co && !p.startsWith(co) ? `${co} ← ${p}` : p }; }
  if (c && c.state === 'ok' && c.path) return { ok: true, path: c.path, link, at: c.at };
  if (c && c.state === 'wrong' && c.path && !/ولا في أي مكان|الفيديو مش لاقيه|🎬 الفيديو[^·]*مش موجود/.test(c.note || '')) return { ok: true, path: c.path, link, note: true, at: c.at };
  if (c && ['missing', 'wrong'].includes(c.state)) return { ok: false, checking: true };
  let pl = null; try { pl = require('./nxplace').placeOfLecture(l); } catch { /* */ }
  return { ok: false, expected: (pl && pl.nx_place) || nerdioPlace(l).where || null, link }; }
function lectureStatus(l, nm0) { const nm = C0(nm0 || l.name), sh = s => String(s || '').slice(0, 200);
  if (l.status === 'cancelled') return { stage: 'cancel', text: `«${nm}»: اتلغت ❌` };
  if (l.uploaded_at) { const v = verifiedPlace(l);
    if (v.ok) return { stage: 'up', text: `«${nm}»: اتشرحت ✅ ومرفوعة على نيرديو من ${when(l.uploaded_at)}\n📍 مكانها: ${v.path}${v.link ? `\n🔗 ${v.link}` : ''}${v.note ? '\n(فيه ملاحظة صغيرة للفريق على الرفع، بس هي موجودة)' : ''}`,
      student: sh(`المحاضرة «${nm}» مشروحة ومرفوعة على المنصة ✅ هتلاقيها في: ${v.path}`) };
    if (v.checking) return { stage: 'check', text: `«${nm}»: اتعلّم إنها اترفعت، بس مراجعة الرفع مش لاقياها في مكانها على نيرديو ⚠️\nالفريق بيتأكد منها: ماتقولش للطالب مكان دلوقتي، قوله إنها هتنزل قريب.`, student: sh(`المحاضرة «${nm}» مشروحة، وهتكون متاحة على المنصة قريب جدًا إن شاء الله`) };
    return { stage: 'up', text: `«${nm}»: اتشرحت ✅ واترفعت على نيرديو ${when(l.uploaded_at)}${v.expected ? `\n📍 المفروض تكون في: ${v.expected} (لسه مراجعة الرفع ما اتأكدتش)` : ''}${v.link ? `\n🔗 ${v.link}` : ''}`,
      student: v.expected ? sh(`المحاضرة «${nm}» مشروحة ومرفوعة على المنصة ✅ هتلاقيها في: ${v.expected}`) : sh(`المحاضرة «${nm}» مشروحة ومرفوعة على المنصة ✅`) }; }
  if (l.video_ok_at) { let a = null; try { a = require('./nerdio').autoState(l); } catch { /* */ }
    const why = a && a.k === 'guide' ? 'ملف المحاضرة بيتجهز' : a && ['queue', 'working'].includes(a.k) ? 'بتترفع دلوقتي' : a && ['nomod', 'off', 'old'].includes(a.k) ? 'هيترفع بالإيد' : a ? a.text.replace(/^[⏳⏸⚪⚠️]\s*/u, '') : '';
    return { stage: 'upload', text: `«${nm}»: اتشرحت ✅ ومستنية الرفع على نيرديو ⏳${why ? `\n(${why})` : ''}`, student: sh(`المحاضرة «${nm}» اتشرحت، وهتنزل على المنصة قريب إن شاء الله`) }; }
  if (l.video_at) return { stage: 'review', text: `«${nm}»: الدكتور شرحها 🎥 والفريق بيراجعها قبل ما تنزل ⏳`, student: sh(`المحاضرة «${nm}» اتشرحت وبتتراجع، وهتنزل على المنصة قريب إن شاء الله`) };
  const e = eta(l); return { stage: 'doctor', text: `«${nm}»: عند الدكتور بتتشرح ⏳\n🕒 ${e}`, student: sh(/متأخرة/.test(e) ? `المحاضرة «${nm}» لسه بتتشرح، وبنتابعها عشان تنزل في أقرب وقت` : `المحاضرة «${nm}» لسه بتتشرح، ومتوقع تنزل ${/دلوقتي/.test(e) ? 'النهارده' : ((/هيبعتها (.+)$/.exec(e) || /في خلال (.+)$/.exec(e) || [])[1] || 'قريب')} إن شاء الله`) };
}
// only what's going on now: the open modules (or the module picked), lectures of the last 60 days when no module is known
function answer(bid, mid, q) {
  const LD = require('./leaders'); let hits = LD.search({ role: 'admin' }, { batch_id: bid, module_id: mid || undefined, q }) || [];
  const open = new Set((() => { try { return all("SELECT id FROM modules WHERE batch_id=? AND status='open'", bid).map(m => m.id); } catch { return []; } })()), recent = Date.now() - 60 * 864e5;
  const modOf = x => (x.kind === 'file' ? x.module_id : (one('SELECT module_id FROM lectures WHERE id=?', x.id) || {}).module_id);
  hits = hits.filter(x => { const m = modOf(x); return mid ? (!m || m === Number(mid)) : m ? open.has(m) : (x.at || 0) > recent; }).slice(0, 6);
  // v2.46.23 the same lecture once (a closed copy and its original say the same), the explained / up ones first
  const RANK = { up: 6, old: 5, upload: 4, review: 3, doctor: 2, prep: 1, check: 0 }, out = [], keyOf = r => r.text.split('\n').slice(-3).join('\n');
  for (const r of hits.map(describe).filter(Boolean)) { if (out.some(o => keyOf(o) === keyOf(r))) continue; out.push(r); }
  return out.sort((a, b) => (RANK[b.stage] ?? 2) - (RANK[a.stage] ?? 2)).slice(0, 4);
}
// «⏰ استعجل الإظهار»: one problem to the supervisor AND the batch follower (both can show it)
const URGED = new Set();
async function urge(u, fid) {
  const f = one('SELECT * FROM lfiles WHERE id=?', Number(fid)); if (!f) throw Object.assign(new Error('مش موجودة'), { status: 404 });
  let s = null; try { s = f.nx_show ? JSON.parse(f.nx_show) : null; } catch { /* */ } if (s && s.state === 'done') return { msg: 'اتظهرت خلاص ✅' };
  const key = `${D.aid()}:${f.id}:${L.dayStr()}`; if (URGED.has(key)) return { msg: 'اتبعت استعجال النهارده خلاص ✓' }; URGED.add(key); if (URGED.size > 2000) URGED.clear();
  D.audit && D.audit(u.id, 'nx_urge', { lfile: f.id });
  const b = one('SELECT code, supervisor_id, coordinator_id FROM batches WHERE id=?', f.batch_id) || {}, bot = require('./bot');
  let pend = null; try { require('./autocoord').ensure(); pend = one("SELECT id FROM ac_jobs WHERE lfile_id=? AND kind='nxshow' AND status='pending' ORDER BY id DESC", f.id); } catch { /* */ }
  let sent = 0; for (const id of [b.supervisor_id, b.coordinator_id].filter((x, i, a) => x && a.indexOf(x) === i)) { const x = one('SELECT tg_id FROM users WHERE id=? AND active=1', id); if (x && x.tg_id && ++sent) await bot.send(x.tg_id, `⏰ ${u.name} (خدمة العملاء): الطلبة بيسألوا على «${f.title}» (دفعة ${b.code || ''})\nاتشرحت السنة اللي فاتت ولسه مستنية إظهار على نيرديو. ظهّرها من «🗳 القرارات»${pend ? '' : ' أو بنفسك على نيرديو'}.`).catch(() => null); }
  return { msg: sent ? '✓ اتبعت للمشرف ومتابع الدفعة' : '⚠️ المشرف والمتابع مش رابطين البوت، كلّمهم', sent };
}
module.exports = { answer, describe, urge, eta, nerdioPlace, lectureStatus, verifiedPlace };
