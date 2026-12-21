'use strict';
// v2.46.15 «♻️ استنساخ محاضرة من دفعة تانية»: a file that is the same lecture (≥ 90%) already explained for ANOTHER batch / university
//   (e.g. القنفذة ← أم القرى). The batch follower approves it in «🗳 القرارات», picks the subject / module / kind, and the
//   lecture's video + file are copied on Nerdio into this batch's course, in the right place. No doctor, nothing paid again,
//   the file closes by itself. The original not on Nerdio yet → the copy waits for it (checked every 10 minutes, 14 days).
const D = require('./db');
const { one, all, run } = D;
const L = require('./logic');
const NX = () => require('./nerdiomcp');
let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid();
  D.cur().exec(`CREATE TABLE IF NOT EXISTS nx_clone(id INTEGER PRIMARY KEY, lfile_id INTEGER, src_lecture INTEGER NOT NULL, batch_id INTEGER, module_id INTEGER, kind TEXT, subject TEXT, title TEXT, status TEXT NOT NULL DEFAULT 'wait', tries INTEGER NOT NULL DEFAULT 0, error TEXT, ids TEXT, place TEXT, by_user INTEGER, created_at INTEGER NOT NULL, done_at INTEGER, tried_at INTEGER)`);
  try { D.cur().exec('ALTER TABLE nx_clone ADD COLUMN section_id TEXT'); } catch { /* there */ } // v2.46.24 the place in this batch's course, chosen and confirmed
}
const KIND = t => (t === 'practical' ? 'practical' : t === 'revision' || t === 'collection' ? 'revision' : 'theory');
// the lecture of a comparison match (a lecture, or a file that became one), when it belongs to another batch
function srcOf(best, f) {
  if (!best || !best.ref) return null; let lid = null;
  if (best.ref[0] === 'l') lid = Number(best.ref.slice(1));
  else if (best.ref[0] === 'f') { const x = one('SELECT lecture_id FROM lfiles WHERE id=?', Number(best.ref.slice(1))); lid = x && x.lecture_id; }
  const l = lid ? one('SELECT id, name, batch_id, doctor_id, type FROM lectures WHERE id=?', lid) : null;
  return l && l.batch_id !== f.batch_id ? l : null;
}
// the comparison found it (cmpStep): the follower decides
async function propose(f, best, pct) {
  ensure(); const AC = require('./autocoord'), src = srcOf(best, f); if (!src) return null;
  const sb = one('SELECT b.code, un.name uni FROM batches b LEFT JOIN universities un ON un.id=b.university_id WHERE b.id=?', src.batch_id) || {}, b = one('SELECT code FROM batches WHERE id=?', f.batch_id) || {};
  const j = AC._job('clone', f.batch_id, { src: src.id, src_name: src.name, src_batch: sb.code || '', src_uni: sb.uni || '', pct, title: f.title || f.file_name || '' }, { lfile_id: f.id, key: `clone:${f.id}` }); if (!j) return null;
  await AC.tellAll(f.batch_id, `♻️ مسؤول تنظيم الملفات · دفعة ${b.code || ''} · الملف ${f.id}\n«${f.title || f.file_name || ''}» هي نفس محاضرة #${src.id} «${src.name}» اللي اتشرحت لدفعة ${sb.code || ''}${sb.uni ? ` (${sb.uni})` : ''} (تطابق ${pct}%).\nتقدر تستنسخها: الفيديو والملف يترفعوا على نيرديو للدفعة دي من غير دكتور ومن غير تكلفة.\nافتح الداشبورد ← 🗳 القرارات ← اختار المادة والموديول والنوع ← «♻️ استنسخها».`).catch(() => null);
  return j;
}
// the follower said yes
async function approve(u, j, x) {
  ensure(); const d = JSON.parse(j.data || '{}'), f = one('SELECT * FROM lfiles WHERE id=?', j.lfile_id); if (!f) throw Object.assign(new Error('الملف مش موجود'), { status: 404 });
  const LD = require('./leaders'), sid = Number(x.subject_id) || f.subject_id || null, mid = Number(x.module_id) || f.module_id || null, type = LD.TYPES[x.type] && x.type !== 'unknown' ? x.type : f.type;
  if (!mid) throw Object.assign(new Error('اختار الموديول اللي هتترفع فيه'), { status: 400, need_module: true });
  if (!type || type === 'unknown') throw Object.assign(new Error('اختار النوع (نظري / عملي / مراجعة)'), { status: 400, need_type: true });
  const m = one('SELECT id, name, nerdio_ok, nerdio_course_id FROM modules WHERE id=? AND batch_id=?', mid, f.batch_id); if (!m) throw Object.assign(new Error('الموديول ده مش تبع الدفعة'), { status: 400 });
  if (!m.nerdio_ok || !m.nerdio_course_id) throw Object.assign(new Error(`موديول «${m.name}» مش مربوط بكورس على نيرديو. اربطه الأول من 🔗 المديولات ونيرديو`), { status: 400 });
  const subj = sid ? (one('SELECT name FROM subjects WHERE id=?', sid) || {}).name : f.subject_name || null;
  // v2.46.24 never copied by itself: the place in this batch's course is chosen (and confirmed on the screen) first
  let sec = x.section_id ? String(x.section_id) : null;
  if (!sec && !x.place_skip) throw Object.assign(new Error('📍 اختار هتتنسخ فين في كورس المديول ده'), { status: 400, need_place: true });
  if (sec) { let pv = null; try { pv = await require('./nxplace').preview(mid, type, sid); } catch (e) { throw Object.assign(new Error(`مقدرتش أفتح كورس المديول على نيرديو دلوقتي (${e.message})، جرب كمان شوية`), { status: 502 }); }
    if (!(pv.parts || []).some(p => p.id === sec || (p.folders || []).some(fd => fd.id === sec))) throw Object.assign(new Error('المكان ده مش موجود في الكورس، اختار تاني'), { status: 400, need_place: true }); }
  run('UPDATE lfiles SET subject_id=?, subject_name=COALESCE(?, subject_name), module_id=?, type=? WHERE id=?', sid, subj, mid, type, f.id);
  run("UPDATE lfiles SET status='dup', dup_lecture=?, dup_of=NULL, closed_at=?, closed_by=?, note=COALESCE(note, ?), note_kind=COALESCE(note_kind, 'other') WHERE id=?", d.src, Date.now(), u.id, `♻️ مستنسخة من محاضرة #${d.src} (${d.src_batch || 'دفعة تانية'})`, f.id);
  run('INSERT INTO nx_clone(lfile_id,src_lecture,batch_id,module_id,kind,subject,title,by_user,created_at,section_id) VALUES(?,?,?,?,?,?,?,?,?,?)', f.id, d.src, f.batch_id, mid, KIND(type), subj, f.title || d.src_name || '', u.id, Date.now(), sec);
  D.audit && D.audit(u.id, 'nx_clone', { file: f.id, src: d.src, module: mid });
  const aid = D.aid(); setImmediate(() => D.withAcademy(aid, () => tick(true)).catch(e => console.error('nx clone', e.message)));
  return { ok: true, msg: `♻️ هتتنسخ على نيرديو في «${m.name}» من غير دكتور. هيوصلك أول ما تترفع.` };
}
// the content ids of the original on Nerdio: from its automatic upload, else found in its course
async function srcIds(src) {
  const j = one("SELECT msg_ids FROM nerdio_jobs WHERE lecture_id=? AND status='sent'", src.id);
  if (j) { let m = {}; try { m = JSON.parse(j.msg_ids || '{}'); } catch { /* */ } const ok = v => typeof v === 'string' && v !== 'exists' && v !== 'true';
    const ids = Object.entries(m).filter(([k, v]) => /^(video\d*|summary|questions)$/.test(k) && ok(v)).sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v); if (ids.length) return ids; }
  const mo = src.module_id ? one('SELECT nerdio_course_id, nerdio_ok FROM modules WHERE id=?', src.module_id) : null; if (!mo || !mo.nerdio_ok || !mo.nerdio_course_id) return [];
  const c = await NX().course(mo.nerdio_course_id).catch(() => null); if (!c) return [];
  const from = (src.sent_at || 0) - 12 * 3600e3, same = require('./nxreview').same, out = [];
  for (const s of c.sections || []) for (const x of s.content || []) if (Date.parse(x.createdAt || 0) >= from && same(src.name, x.title)) out.push(x);
  const v = out.filter(x => x.type === 'VIDEO'), p = out.filter(x => x.type !== 'VIDEO'); return [...v.slice(0, Math.max(1, Number(src.parts) || 1)), ...p.slice(0, 1)].map(x => x.id); // one copy of each, never the duplicates
}
// every 10 minutes (Nerdio tick), and right after an approval
let busy = false;
async function tick(now = false) {
  ensure(); if (busy || !NX().connected()) return 0; busy = true; let n = 0;
  try {
    for (const c of all("SELECT * FROM nx_clone WHERE status IN ('wait','error') AND tries<20 AND created_at>? ORDER BY id LIMIT 5", Date.now() - 14 * 864e5)) {
      if (!now && c.tried_at && Date.now() - c.tried_at < 10 * 60e3) continue;
      run('UPDATE nx_clone SET tried_at=?, tries=tries+1 WHERE id=?', Date.now(), c.id);
      const src = one('SELECT * FROM lectures WHERE id=?', c.src_lecture); if (!src) { run("UPDATE nx_clone SET status='error', error=? WHERE id=?", 'المحاضرة الأصلية اتمسحت', c.id); continue; }
      let ids = []; try { ids = await srcIds(src); } catch (e) { run("UPDATE nx_clone SET status='error', error=? WHERE id=?", String(e.message).slice(0, 200), c.id); continue; }
      if (!ids.length) { run("UPDATE nx_clone SET status='wait', error=? WHERE id=?", 'المحاضرة الأصلية لسه مارفعتش على نيرديو', c.id); continue; }
      try { const NE = require('./nerdio'), got = []; for (const id of ids) { const r = await NE.copyInto(id, c.module_id, c.kind, c.subject, c.section_id || null); got.push(r.id || id); }
        const m = one('SELECT name, nerdio_course_id FROM modules WHERE id=?', c.module_id) || {}; let place = m.name || '';
        try { const co = await NX().course(m.nerdio_course_id), last = got[0] && (co.sections || []).find(s => (s.content || []).some(x => x.id === got[0])); if (co && last) { const par = last.parentSectionId ? (co.sections || []).find(s => s.id === last.parentSectionId) : null; place = [co.title, par && par.title, last.title].filter(Boolean).map(x => NX().cleanName(x)).join(' ← '); } } catch { /* the names only */ }
        run("UPDATE nx_clone SET status='done', done_at=?, ids=?, place=?, error=NULL WHERE id=?", Date.now(), JSON.stringify(got), place, c.id); n++;
        await require('./autocoord').tellAll(c.batch_id, `✅ اتنسخت على نيرديو: «${c.title}» (من محاضرة #${src.id})\n📍 ${place}\n🎬 ${ids.length > 1 ? 'الفيديو والملف' : 'الفيديو'} · من غير دكتور ومن غير تكلفة.`).catch(() => null);
      } catch (e) { run("UPDATE nx_clone SET status='error', error=? WHERE id=?", String(e.message).slice(0, 200), c.id); }
    }
  } finally { busy = false; }
  return n;
}
// the upload review: the copies made that day
function dayRows(from, to, bids) { ensure(); return all(`SELECT c.*, b.code batch, m.name module FROM nx_clone c LEFT JOIN batches b ON b.id=c.batch_id LEFT JOIN modules m ON m.id=c.module_id WHERE COALESCE(c.done_at, c.created_at)>=? AND COALESCE(c.done_at, c.created_at)<? ${bids ? `AND c.batch_id IN (${bids.map(Number).join(',') || 0})` : ''} ORDER BY c.id DESC`, from, to); }
module.exports = { ensure, srcOf, propose, approve, tick, dayRows, srcIds };
