'use strict';
// v2.46.21 «📜 السجل» of a lecture / a file: who did what and when (was → became), so a problem can be traced back to the one who made it.
// Every change made through the dashboard on a lecture or a file is written down by itself (wrap), next to what the rest of the platform already writes (audit).
const D = require('./db');
const { one, all } = D;

const TYPES = { theory: 'نظري', practical: 'عملي', revision: 'مراجعة' };
const nameOf = (t, id) => { if (id == null || id === '') return '—'; try {
  if (t === 'u') return (one('SELECT name FROM users WHERE id=?', id) || {}).name || `#${id}`;
  if (t === 's') return (one('SELECT name FROM subjects WHERE id=?', id) || {}).name || `#${id}`;
  if (t === 'm') return (one('SELECT name FROM modules WHERE id=?', id) || {}).name || `#${id}`;
  if (t === 'b') return (one('SELECT code FROM batches WHERE id=?', id) || {}).code || `#${id}`;
} catch { /* */ } return String(id); };
const tm = v => (v ? 'اتعمل' : 'اتشال');
const LEC = { name: ['الاسم'], type: ['النوع', v => TYPES[v] || v], subject_id: ['المادة', v => nameOf('s', v)], module_id: ['الموديول', v => nameOf('m', v)], doctor_id: ['الدكتور', v => nameOf('u', v)],
  batch_id: ['الدفعة', v => nameOf('b', v)], price: ['السعر'], priority: ['الأولوية'], excused: ['استثناء التأخير', v => (v ? 'أيوه' : 'لأ')], no_q: ['إعفاء ملف الأسئلة', v => (v ? 'أيوه' : 'لأ')],
  video_ok_at: ['اعتماد الفيديو', tm], q_ok_at: ['اعتماد ملف الأسئلة', tm], uploaded_at: ['«اترفعت»', tm], deferred: ['مستنية محاضرات أهم', v => (v ? 'أيوه' : 'لأ')] };
const FILE = { title: ['الاسم'], type: ['النوع', v => TYPES[v] || v], subject_id: ['المادة', v => nameOf('s', v)], module_id: ['الموديول', v => nameOf('m', v)], batch_id: ['الدفعة', v => nameOf('b', v)],
  status: ['الحالة', v => { try { return require('./leaders').ST[v] || v; } catch { return v; } }], dup_of: ['اتقفل مكرر على ملف', v => (v ? `#${v}` : '—')], dup_lecture: ['اتقفل مكرر على محاضرة', v => (v ? `#${v}` : '—')],
  lecture_id: ['اتبعت كمحاضرة', v => (v ? `#${v}` : '—')], note: ['الملاحظة'], prio: ['الأولوية'] };
const show = (map, k, v) => (v == null || v === '' ? '—' : map[k][1] ? map[k][1](v) : String(v));
function diff(map, a, b) { if (!a || !b) return []; const out = [];
  for (const k of Object.keys(map)) { if (!(k in a) && !(k in b)) continue; const x = a[k] ?? null, y = b[k] ?? null; if (String(x) === String(y)) continue; out.push({ k, label: map[k][0], was: show(map, k, x), now: show(map, k, y) }); }
  return out; }

// every change through these routes is written with its before / after
const WATCH = [['PATCH', '/api/lectures/:id', 'l'], ['POST', '/api/lectures/:id/module', 'l'], ['POST', '/api/lfiles/:id/act', 'f'], ['POST', '/api/lfiles/:id/team', 'f'], ['POST', '/api/lfiles/:id/dup-ok', 'f']];
function wrap(routes) {
  for (const [m, pat, k] of WATCH) for (const r of routes.filter(x => x.method === m && x.pattern === pat)) { const fn = r.fn;
    r.fn = async ctx => { const id = Number(ctx.p && ctx.p.id), T = k === 'l' ? 'lectures' : 'lfiles', before = id ? one(`SELECT * FROM ${T} WHERE id=?`, id) : null; const out = await fn(ctx);
      try { const after = before ? one(`SELECT * FROM ${T} WHERE id=?`, id) : null, ch = diff(k === 'l' ? LEC : FILE, before, after);
        if (ch.length) D.audit(ctx.u ? ctx.u.id : null, k === 'l' ? 'lecture_change' : 'lfile_change', { [k === 'l' ? 'lecture' : 'file']: id, why: ctx.body && (ctx.body.action || ctx.body.act) || null, ch }); } catch (e) { console.error('history', e.message); }
      return out; }; }
}

const WHAT = {
  nx_place: d => `📍 مكان النشر على نيرديو: «${d.place}»${d.was ? ` (كان «${d.was}»)` : ''}`,
  nx_section_new: d => `➕ عمل على نيرديو ${d.parent ? `فولدر «${d.title}» جوه «${d.parent}»` : `قسم «${d.title}»`}`,
  lecture_change: d => `✏️ ${(d.ch || []).map(c => `${c.label}: «${c.was}» ← «${c.now}»`).join(' · ')}`,
  lfile_change: d => `✏️ ${(d.ch || []).map(c => `${c.label}: «${c.was}» ← «${c.now}»`).join(' · ')}`,
  lecture_edit: d => `✏️ عدّل: ${(d.changes || []).join(' · ')}`,
  lecture_cancel: () => '🗑 مسح المحاضرة', lfile_delete: d => `🗑 مسح الملف${d.reason ? ` · السبب: ${d.reason}` : ''}`, lfile_dup_ok: () => '✅ قال إنه مش مكرر', lfile_team: () => '✅ كمّل تلقائي',
  bot_uploaded: () => '⬆️ علّم إنها اترفعت (من البوت)', bot_approve: () => '✅ اعتمد (من البوت)', ac_upload: () => '⬆️ اترفعت (الفريق)',
  nerdio_push: () => '⬆️ اترفعت على نيرديو لوحدها', nerdio_video_only: () => '⬆️ رفع الفيديو من غير دليل', nx_check_ok: () => '👀 أكّد إنه شاف الرفع على نيرديو',
  nx_vanished: d => `🔴 اختفت من نيرديو${d.was ? ` (كانت في «${d.was}»)` : ''}${d.last_ok ? ` · آخر مرة كانت موجودة ${new Date(d.last_ok).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })}` : ''}${d.last_seen_by ? ` · آخر حد أكّد عليها: ${nameOf('u', d.last_seen_by)}` : ''} · (المسح من جوه نيرديو مابيقولش مين)`,
  deliver: d => `🎥 الدكتور سلّم ${d.kind === 'q' ? 'ملف الأسئلة' : 'الفيديو'}`, deliver_part: d => `🎥 الدكتور سلّم جزء ${d.n}`,
  guide_again: d => `🔁 طلب الدليل من جديد${d.reason ? ` · السبب: ${d.reason}` : ''}`, guide_fix: () => '🛠 بلّغ عن غلطة في الدليل', no_notes: () => '📝 من غير نوتس', no_notes_undo: () => '📝 رجّع النوتس',
  lecture_module: () => '📚 غيّر الموديول', self_revision: () => '📚 مراجعة من الدكتور', rev_send: () => '📚 اتبعتت مراجعة', rev_covers: () => '📚 غيّر المحاضرات اللي المراجعة عليها',
  doctor_confirm: () => '👨‍⚕️ أكّد الدكتور', doc_follow: d => `🧑‍💼 رد الدكتور على المتابعة: ${d.answer || ''}`, lecture_parts: d => `✂️ الأجزاء: ${d.parts}${d.finished ? ' (خلصت واتسلمت)' : ''}`, lecture_prep: d => `🗂 التجهيز: ${d.state}`,
  file_review: d => (d.ok ? '✅ وافق على الملف' : '❌ رفض الملف'), nx_urge: () => '⏰ استعجل الرفع', nx_clone: () => '♻️ استنساخ من السنة اللي فاتت', logo_missed: () => '🖼 بلّغ عن لوجو مافاتش',
  doc_urge: () => '⏰ استعجل الدكتور', // v2.46.24
  // v2.53 the comparison screen, the two confirmations of the clean copy, the trash
  lfile_explain: d => `📝 قال «مش هي: اشرحها»${d.note ? `: ${d.note}` : ''}`, cmp_nx_show: () => '👁 المكان على نيرديو صح: ظهّر الفيديو للطلبة وقفل الملف',
  cmp_nx_copy: () => '📋 المكان على نيرديو غلط: نسخ الفيديو للمكان الصح وقفل الملف', cmp_extract: d => `✂️ استخرج الصفحات المتغيرة (${d.pages || 0} صفحة) تتشرح لوحدها`,
  lfile_dup: () => '🔁 قفله «اتبعتت قبل كده»', lfile_reused: () => '♻️ قفله «مش متغيرة عن السنة اللي فاتت»', lfile_done: () => '✅ علّمه خلص', lfile_cancel: () => '🚫 لغاه',
  lfile_sup: () => '🗂 بعته للمشرف', lfile_doctor: () => '👨‍⚕️ بعته للدكتور', lfile_undo: () => '↩️ رجّع القرار خطوة',
  clean_prob: d => `⚠️ قال إن النسخة النضيفة مش نضيفة${d.note ? `: ${d.note}` : ''}`, clean_judge: () => '⚖️ حكم في الخلاف على النسخة النضيفة', lfile_restore: () => '♻️ رجّع الملف من سجل المحذوفات',
  logoscan_fixed: d => `🧽 فحص اللوجو القديم: لقى حاجة${(d.hits || []).length && d.hits[0] !== 'every' ? ` في ${d.hits.join('، ')}` : ''} واتعملت نسخة نضيفة`, nerdio_replace: d => `⬆️ النسخة النضيفة اترفعت على نيرديو مكان القديمة${d.title ? ` («${d.title}»)` : ''}`, // v2.48
};
const LF_ACTS = ['lfile_dup', 'lfile_reused', 'lfile_done', 'lfile_cancel', 'lfile_sup', 'lfile_doctor', 'lfile_undo'];
const ID_KEYS = { lecture_parts: 'l', lecture_prep: 'l', file_review: 'l', lfile_delete: 'f', lfile_add: 'f', lfile_team: 'f', lfile_explain: 'f', cmp_nx_show: 'f', cmp_nx_copy: 'f', cmp_extract: 'f', clean_prob: 'f', clean_judge: 'f', lfile_restore: 'f', ...Object.fromEntries(LF_ACTS.map(a => [a, 'f'])) };
function mine(a, d, kind, id) {
  if (kind === 'l') return Number(d.lecture) === id || Number(d.lecture_id) === id || (ID_KEYS[a] === 'l' && Number(d.id) === id);
  return Number(d.file) === id || Number(d.lfile) === id || Number(d.lfile_id) === id || (ID_KEYS[a] === 'f' && Number(d.id) === id);
}
function rows(kind, id) {
  id = Number(id); const out = [], seen = new Set();
  for (const r of all("SELECT * FROM audit WHERE detail LIKE ? ORDER BY at, id LIMIT 3000", `%${id}%`)) { let d = {}; try { d = JSON.parse(r.detail || '{}') || {}; } catch { continue; }
    if (!mine(r.action, d, kind, id)) continue; if (r.action === 'nx_place' && kind === 'l' && d.file && !d.lecture) continue;
    const f = WHAT[r.action]; let text; try { text = f ? f(d) : r.action; } catch { text = r.action; }
    const key = `${r.action}|${r.user_id}|${Math.round(r.at / 3000)}`; if (r.action === 'lecture_edit' && seen.has(`lecture_change|${r.user_id}|${Math.round(r.at / 3000)}`)) continue; seen.add(key);
    out.push({ at: r.at, by: r.user_id ? nameOf('u', r.user_id) : '🤖 المنصة', text, a: r.action, u: r.user_id }); }
  // v2.53 a status decision made from the card is written twice (the action + «✏️ الحالة»): the «✏️» line is enough
  const ch = out.filter(x => x.a === 'lfile_change');
  return out.filter(x => !(LF_ACTS.includes(x.a) && ch.some(c => c.u === x.u && Math.abs(c.at - x.at) < 5000))).map(({ a, u, ...x }) => x);
}
// v2.48 a lecture the platform sent by itself (the automatic flow) is saved under the batch supervisor's name, but she didn't send it:
//  it's shown as «🤖 المنصة» + the person who approved the doctor's copy (lecture #327 showed «د. منة» when صلاح had approved it)
function autoSend(l) { if (!l) return null; try {
  const f = one('SELECT id FROM lfiles WHERE lecture_id=? ORDER BY id LIMIT 1', l.id); if (!f) return null;
  const cj = one("SELECT decided_by, decided_at FROM ac_jobs WHERE kind='clean' AND lfile_id=? AND status='done' AND decided_at<=? ORDER BY decided_at DESC LIMIT 1", f.id, (l.sent_at || 0) + 15e3);
  let ac = false; try { ac = !!l.ac_sent; } catch { /* old */ }
  if (ac || (cj && Math.abs((cj.decided_at || 0) - (l.sent_at || 0)) < 15e3)) return { by: cj ? cj.decided_by : null };
} catch { /* old database */ } return null; }
const autoText = (a, doc) => `بعتها للدكتور${doc ? ` ${doc}` : ''} لوحدها${a.by ? `، بعد موافقة ${nameOf('u', a.by)} على النسخة اللي رايحة للدكتور` : ' (من غير مراجعة · الإعدادات)'}`;
// a lecture: who sent it + everything written about it (the file it came from too)
function lectureLog(lid) { const l = one('SELECT * FROM lectures WHERE id=?', Number(lid)); const out = rows('l', lid);
  if (l) { const au = autoSend(l); out.push(au ? { at: l.sent_at, by: '🤖 المنصة', text: '📤 ' + autoText(au, nameOf('u', l.doctor_id)), auto: 1 } : { at: l.sent_at, by: l.created_by ? nameOf('u', l.created_by) : '🤖 المنصة', text: `📤 بعتها للدكتور ${nameOf('u', l.doctor_id)}` });
    if (l.auto_chk_at && !out.some(x => /أكّد إنه شاف الرفع/.test(x.text))) out.push({ at: l.auto_chk_at, by: nameOf('u', l.auto_chk_by), text: '👀 أكّد إنه شاف الرفع على نيرديو' });
    if (l.uploaded_at && l.uploaded_by) out.push({ at: l.uploaded_at, by: nameOf('u', l.uploaded_by), text: '⬆️ علّم إنها اترفعت' });
    try { out.push(...require('./nxlog').lectureEvents(l.id)); } catch { /* */ } // v2.46.21 what happened to it on Nerdio
    const lf = one('SELECT id FROM lfiles WHERE lecture_id=? ORDER BY id LIMIT 1', l.id); if (lf) for (const x of fileLog(lf.id)) out.push({ ...x, text: `📥 الملف ${lf.id}: ${x.text}` }); }
  return out.sort((a, b) => (a.at || 0) - (b.at || 0)); }
function fileLog(fid) { const f = one('SELECT * FROM lfiles WHERE id=?', Number(fid)); const out = rows('f', fid);
  if (f) { out.push({ at: f.received_at || f.arrived_at, by: f.by_user ? nameOf('u', f.by_user) : f.leader_id ? `الليدر ${(one('SELECT name FROM leaders WHERE id=?', f.leader_id) || {}).name || ''}` : '—', text: '📥 الملف وصل' });
    if (f.team_go_at && f.team_go_by && !out.some(x => /كمّل تلقائي/.test(x.text))) out.push({ at: f.team_go_at, by: nameOf('u', f.team_go_by), text: '✅ كمّل تلقائي' });
    if (f.sup_at && f.sup_by) out.push({ at: f.sup_at, by: nameOf('u', f.sup_by), text: '🗂 اتبعت للمشرف' });
    if (f.doc_at && f.doc_by) { const au = f.lecture_id ? autoSend(one('SELECT * FROM lectures WHERE id=?', f.lecture_id)) : null; out.push(au ? { at: f.doc_at, by: '🤖 المنصة', text: '👨‍⚕️ ' + autoText(au) } : { at: f.doc_at, by: nameOf('u', f.doc_by), text: '👨‍⚕️ اتبعت للدكتور' }); }
    if (f.closed_at && f.closed_by) out.push({ at: f.closed_at, by: nameOf('u', f.closed_by), text: f.status === 'dup' ? `🔁 قفله «اتبعتت قبل كده»${f.dup_of ? ` على ملف ${f.dup_of}` : ''}${f.dup_lecture ? ` على محاضرة #${f.dup_lecture}` : ''}` : '🔒 قفل الملف' });
    if (f.dup_ok_at && f.dup_ok_by) out.push({ at: f.dup_ok_at, by: nameOf('u', f.dup_ok_by), text: '✅ قال إنه مش مكرر' });
    // v2.53 the team's cards about it: who had to look, who decided what (the clean copy's first and second confirmation too)
    try { const J = s => { try { return JSON.parse(s || '{}') || {}; } catch { return {}; } }, KL = { clean: '🧽 النسخة النضيفة', cmp: '🔍 المقارنة', docpick: '👨‍⚕️ مين يشرحها', pre: '👀 المراجعة الأولية', nxshow: '👁 الإظهار على نيرديو', match: '🔍 المقارنة', oldsame: '📚 نفس ملف السنة اللي فاتت', gbig: '📘 ملف كبير', clone: '♻️ الاستنساخ' };
      for (const j of all('SELECT * FROM ac_jobs WHERE lfile_id=? ORDER BY id', f.id)) { const d = J(j.data), k = KL[j.kind]; if (!k) continue;
        if (j.kind === 'clean') out.push({ at: j.created_at, by: '🤖 المنصة', text: `${k}: مستنية ${d.two === 2 ? 'التأكيد التاني' : d.two === 1 ? 'التأكيد الأول (من اتنين)' : 'المراجعة'} قبل الدكتور` });
        if (j.decided_at && j.status !== 'pending') out.push({ at: j.decided_at, by: j.decided_by ? nameOf('u', j.decided_by) : '🤖 المنصة', text: `${k}: ${j.result || (j.status === 'skipped' ? 'اتساب' : 'اتقرر')}` }); } } catch { /* old database */ }
    try { for (const x of require('./cdisp').ofFile(f.id)) if (x.resolved_at) out.push({ at: x.resolved_at, by: x.decided_by ? nameOf('u', x.decided_by) : '🤖 المنصة', text: x.wrong_by ? `⚖️ الخلاف على النسخة النضيفة: ${x.wrong_name} كان غلطان (${x.how_label || ''})` : '⚖️ الخلاف على النسخة النضيفة: محدش غلطان' }); } catch { /* */ }
    if (f.lecture_id) { const l = one('SELECT video_at, q_at, doctor_id FROM lectures WHERE id=?', f.lecture_id); if (l && l.video_at && !out.some(x => /سلّم الفيديو/.test(x.text))) out.push({ at: l.video_at, by: nameOf('u', l.doctor_id), text: `🎥 الدكتور سلّم الفيديو (محاضرة #${f.lecture_id})` }); } }
  return out.filter(x => x.at).sort((a, b) => (a.at || 0) - (b.at || 0)); }

module.exports = { wrap, diff, lectureLog, fileLog, autoSend, autoText, LEC, FILE };
