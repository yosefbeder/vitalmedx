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
      if (s && s.state === 'done') { const m = f.module_id ? (one('SELECT name FROM modules WHERE id=?', f.module_id) || {}).name : null; return { text: `«${f.title}»: اتشرحت السنة اللي فاتت ✅ واتظهرت على نيرديو${s.title ? ` باسم «${s.title}»` : ''}${m ? `\n📍 في كورس المديول (${m}) على نيرديو` : ''}` }; }
      return { text: `«${f.title}»: اتشرحت السنة اللي فاتت ✅، بس لسه مستنية إظهار على نيرديو ⏳ (المشرف أو المتابع بيظهرها)`, urge: f.id }; }
    const l = lec(f.lecture_id || f.dup_lecture); if (l) return describe({ kind: 'lecture', id: l.id, title: f.title });
    if (f.dup_of) { const o = one('SELECT id, title FROM lfiles WHERE id=?', f.dup_of); if (o) { const r = describe({ kind: 'file', id: o.id }); if (r) return { ...r, text: `«${f.title}» هي نفس «${o.title}»\n${r.text}` }; } }
    if (['new', 'sup', 'doctor'].includes(f.status)) return { text: `«${f.title}»: وصلتنا وبتتجهز للدكتور ⏳` };
    if (f.status === 'cancel') return { text: `«${f.title}»: اتلغت / مش علينا ❌${f.note ? ` (${f.note})` : ''}` };
    if (f.status === 'done') return { text: `«${f.title}»: اتشرحت ✅` };
    return { text: `«${f.title}»: ${x.status_label || f.status}` }; }
  const l = lec(x.id); if (!l) return null; const nm = x.title || l.name;
  if (l.status === 'cancelled') return { text: `«${nm}»: اتلغت ❌` };
  if (l.video_at) { const p = nerdioPlace(l); return { text: `«${nm}»: اتشرحت ✅${p.where ? `\n📍 مكانها على نيرديو: ${p.where}` : ''}${p.sent ? '' : '\n⏳ بتترفع على نيرديو دلوقتي'}` }; }
  return { text: `«${nm}»: عند الدكتور بتتشرح ⏳\n🕒 ${eta(l)}` };
}
// only what's going on now: the open modules (or the module picked), lectures of the last 60 days when no module is known
function answer(bid, mid, q) {
  const LD = require('./leaders'); let hits = LD.search({ role: 'admin' }, { batch_id: bid, module_id: mid || undefined, q }) || [];
  const open = new Set((() => { try { return all("SELECT id FROM modules WHERE batch_id=? AND status='open'", bid).map(m => m.id); } catch { return []; } })()), recent = Date.now() - 60 * 864e5;
  const modOf = x => (x.kind === 'file' ? x.module_id : (one('SELECT module_id FROM lectures WHERE id=?', x.id) || {}).module_id);
  hits = hits.filter(x => { const m = modOf(x); return mid ? (!m || m === Number(mid)) : m ? open.has(m) : (x.at || 0) > recent; }).slice(0, 4);
  return hits.map(describe).filter(Boolean);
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
module.exports = { answer, describe, urge, eta, nerdioPlace };
