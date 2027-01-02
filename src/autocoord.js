'use strict';
// v2.32 «المنسق الذكي»: what a batch coordinator does, done automatically for batches switched to auto mode.
//  1. a lecture file arrives (leader / customer service / admin) → compared with everything the batch already has.
//     looks done before → the supervisor gets the old and the new side by side and decides. new → step 2.
//  2. sent to the subject's main doctor of this batch. not available today (daily rate full / leave / suspended) →
//     a suggestion goes to the supervisor: approve the other doctor, keep the main one, or pick anyone.
//  3. the questions file comes back → Claude reviews it against the academy rules. notes → «مراجعة» at the supervisor
//     with the notes. clean → approved automatically. approved lectures are posted to the batch's private channel.
//  + student services: question bank, collections, summaries, study plan, periodic revisions, missing lectures, subscriptions.
const D = require('./db');
const L = require('./logic');
const { one, all, run, setting } = D;

const DEF_RULES = [
  'ممنوع يظهر أي اسم جامعة أو كلية أو اسم دكتور من الجامعة أو لوجو أو كود الدفعة.',
  'الأسئلة لازم تكون من نفس المحاضرة، وكل سؤال له إجابة واحدة صح وواضحة.',
  'مفيش أسئلة مكررة، ومفيش أخطاء علمية واضحة في الإجابات.',
  'الصيغة واضحة ومرتبة، والأسئلة مترقمة.',
].join('\n');
const set = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
const cfg = () => ({ clean_terms: setting('clean_terms') || '', rules: setting('ac_rules') || DEF_RULES, video_auto: setting('ac_video_auto') === '1', rev_days: Number(setting('ac_rev_days') || 14), rev_before: Number(setting('ac_rev_before') || 5), gap_days: Number(setting('ac_gap_days') || 7), match_min: Number(setting('ac_match_min') || 0.75) });
const dm = ms => { const d = new Date(ms + 3 * 3600e3); return `${d.getUTCDate()}/${d.getUTCMonth() + 1}`; };

let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid(); try { require('./leaders').ensure(); edEnsure(); } catch { /* the leaders' files come first */ } // v2.50 the edit columns
  try { if (!setting('v253_two')) { set('guide_review', 'two'); set('v253_two', '1'); } } catch { /* */ } // v2.53 the owner: the clean copy is confirmed by two people (the follower, then somebody else), every academy
  D.cur().exec(`CREATE TABLE IF NOT EXISTS batch_doctors(batch_id INTEGER NOT NULL, subject_id INTEGER NOT NULL, doctor_id INTEGER NOT NULL, ord INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(batch_id, subject_id, doctor_id));
    CREATE TABLE IF NOT EXISTS ac_jobs(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, batch_id INTEGER, lfile_id INTEGER, lecture_id INTEGER, status TEXT NOT NULL DEFAULT 'pending', data TEXT, key TEXT UNIQUE, created_at INTEGER NOT NULL, decided_at INTEGER, decided_by INTEGER, result TEXT);
    CREATE INDEX IF NOT EXISTS ac_jobs_st ON ac_jobs(status);
    CREATE TABLE IF NOT EXISTS lec_plan(id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL, module_id INTEGER, subject TEXT, title TEXT NOT NULL, num INTEGER, date TEXT, type TEXT, ord INTEGER, src TEXT, created_at INTEGER NOT NULL, created_by INTEGER);
    CREATE INDEX IF NOT EXISTS lec_plan_b ON lec_plan(batch_id, module_id);
    CREATE TABLE IF NOT EXISTS ai_wait(kind TEXT NOT NULL, ref INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(kind, ref));`);
  try { D.cur().exec('CREATE TABLE IF NOT EXISTS gap_marks(batch_id INTEGER NOT NULL, gkey TEXT NOT NULL, mark TEXT NOT NULL, note TEXT, by_id INTEGER, at INTEGER NOT NULL, PRIMARY KEY(batch_id, gkey))'); } catch { /* */ } // v2.46.7 a gap by numbers marked «اتشرحت قبل كده» / «ملغية»
  const cols = t => all('SELECT name FROM pragma_table_info(?)', t).map(r => r.name);
  const bc = cols('batches'); if (!bc.includes('auto')) run('ALTER TABLE batches ADD COLUMN auto INTEGER NOT NULL DEFAULT 0'); if (!bc.includes('chan_id')) run('ALTER TABLE batches ADD COLUMN chan_id TEXT'); if (!bc.includes('pub_chan_id')) run('ALTER TABLE batches ADD COLUMN pub_chan_id TEXT');
  try { const mc = cols('modules'); if (mc.length && !mc.includes('chan_id')) run('ALTER TABLE modules ADD COLUMN chan_id TEXT'); } catch {}
  const fc = cols('lfiles'); for (const c of ['clean_path', 'clean_name', 'clean_mime', 'clean_title']) if (fc.length && !fc.includes(c)) run(`ALTER TABLE lfiles ADD COLUMN ${c} TEXT`);
  try { const fc = cols('lfiles'); if (fc.length && !fc.includes('clean_report')) run('ALTER TABLE lfiles ADD COLUMN clean_report TEXT'); if (fc.length && !fc.includes('guide_id')) run('ALTER TABLE lfiles ADD COLUMN guide_id INTEGER'); } catch { /* no lfiles */ }
  try { require('./guide').ensure(); } catch (e) { console.error('guide ensure', e.message); }
  for (const c of ['auto_ok_at INTEGER', 'auto_ok_what TEXT', 'auto_chk_at INTEGER', 'auto_chk_by INTEGER', 'auto_prob TEXT', 'ac_sent INTEGER' /* v2.48 sent by the platform itself (its history shows who approved, not the batch supervisor) */]) { try { D.cur().exec('ALTER TABLE lectures ADD COLUMN ' + c); } catch { /* there */ } }
  try { D.cur().exec('ALTER TABLE batches ADD COLUMN auto_ok INTEGER'); } catch { /* there */ }
  try { const fc3 = cols('lfiles'); for (const c of ['part_path', 'part_pages', 'cmp_level', 'nx_show']) if (fc3.length && !fc3.includes(c)) run(`ALTER TABLE lfiles ADD COLUMN ${c} TEXT`); } catch { /* no lfiles */ }
  try { const fc2 = cols('lfiles'); if (fc2.length && !fc2.includes('doc_ok')) run('ALTER TABLE lfiles ADD COLUMN doc_ok INTEGER'); if (fc2.length && !fc2.includes('wait_doc')) run('ALTER TABLE lfiles ADD COLUMN wait_doc INTEGER'); } catch (e) { console.error('lfiles doc_ok', e.message); }
  { const pc = cols('lec_plan'); for (const c of ['mark TEXT', 'mark_note TEXT', 'mark_by INTEGER', 'mark_at INTEGER']) if (!pc.includes(c.split(' ')[0])) run('ALTER TABLE lec_plan ADD COLUMN ' + c); } // v2.42 «اتشرحت قبل كده» / «ملغية» by hand
  run('CREATE TABLE IF NOT EXISTS ld_changes(id INTEGER PRIMARY KEY, lfile_id INTEGER, kind TEXT NOT NULL, from_id INTEGER, to_id INTEGER, reason TEXT, by_id INTEGER, at INTEGER NOT NULL, batch_id INTEGER, subject_id INTEGER)'); // v2.46 a changed batch / doctor + why (the suggestions learn from it)
  { const lc2 = cols('lectures'); for (const c of ['team_at', 'team_done']) if (!lc2.includes(c)) run(`ALTER TABLE lectures ADD COLUMN ${c} INTEGER`); } // v2.45 «فريق المتابعة يجهّزه»
  const lc = cols('lectures'); for (const c of ['ai_q', 'ai_sum', 'sum_path']) if (!lc.includes(c)) run(`ALTER TABLE lectures ADD COLUMN ${c} TEXT`); if (!lc.includes('ai_q_at')) run('ALTER TABLE lectures ADD COLUMN ai_q_at INTEGER');
}
const batch = bid => { ensure(); return one('SELECT b.*, u.name uni FROM batches b JOIN universities u ON u.id=b.university_id WHERE b.id=?', bid); };
const isAuto = bid => { const b = batch(bid); return !!(b && b.auto); };
const dr = n => (/^\s*(د\.|د |dr\.?\s)/i.test(String(n || '')) ? String(n) : `د. ${n}`); // «د. سمير» stays as is
const uname = id => (one('SELECT name FROM users WHERE id=?', id) || {}).name || '';
const subjName = id => (one('SELECT name FROM subjects WHERE id=?', id) || {}).name || '';
const bot = () => require('./bot');
// who decides for a batch in auto mode: its supervisor; no supervisor → the admins
function deciders(bid) {
  const b = batch(bid), ids = [b && b.supervisor_id].filter(Boolean);
  const us = ids.map(id => one('SELECT id, tg_id FROM users WHERE id=? AND active=1', id)).filter(x => x && x.tg_id);
  if (us.length) return us; const ad = all("SELECT id, tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL");
  return ad.length ? ad : process.env.ADMIN_CHAT_ID ? [{ id: null, tg_id: process.env.ADMIN_CHAT_ID }] : [];
}
// v2.46.7 the follower AND the supervisor (either one decides): revisions, gaps…
async function tellAll(bid, text, markup) { const us = [...deciders(bid)]; for (const f of followers(bid)) if (!us.some(x => String(x.tg_id) === String(f.tg_id))) us.push(f); for (const u of us) await bot().send(u.tg_id, text, markup ? { reply_markup: markup } : {}).catch(() => null); }
async function tell(bid, text, markup) { const us = deciders(bid); for (const u of us) await bot().send(u.tg_id, text, markup ? { reply_markup: markup } : {}).catch(() => null); }
const actor = bid => { const b = batch(bid); const id = (b && b.supervisor_id) || (one("SELECT id FROM users WHERE role='admin' AND active=1 ORDER BY id") || {}).id; return { id, role: 'admin', name: 'فريق المتابعة', ac: true }; };
// v2.46.10 one guide per lecture. A second one: a reason; the follower's request goes to the supervisor, the supervisor / admin go ahead
function guideNow(o) { try { const G = require('./guide'); return G.existingGuide(o); } catch { return null; } }
// where the team's «كمّل تلقائي» stands: a guide made / being made, a review waiting, or pressed a moment ago → no second press (a guide that stopped → it works again)
function teamState(f) { const g = guideNow({ lfile_id: f.id }), jw = one("SELECT 1 x FROM ac_jobs WHERE lfile_id=? AND kind IN ('clean','gbig') AND status='pending'", f.id), gl = one('SELECT status FROM guides WHERE lfile_id=? ORDER BY id DESC', f.id);
  const going = !!f.team_go_at && ['new', 'sup'].includes(f.status) && !(gl && gl.status === 'error') && Date.now() - f.team_go_at < 30 * 60e3;
  if (!jw && !going && (!g || g.status === 'done')) return null; // v2.46.15 a ready guide with nothing waiting: «كمّل تلقائي» goes again and uses it (no new guide, no cost)
  return { g, msg: g ? guideBusyMsg(g) : jw ? 'الدليل جاهز ومستني الاعتماد في «🗳 القرارات».' : `الملف ده بيكمّل لوحده خلاص (${uname(f.team_go_by) || ''} ${L.dayStr(f.team_go_at)} ${L.localHM(f.team_go_at)}): الدليل بيتجهز.` }; }
function guideBusyMsg(g) { const when = g ? `${L.dayStr(g.created_at)} ${L.localHM(g.created_at)}` : ''; return g && g.status !== 'done' ? `الدليل بتاع المحاضرة دي بيتجهز دلوقتي (من ${when}). استنى لحد ما يخلص، وهتلاقيه في «🗳 القرارات» مستني الاعتماد.` : `المحاضرة دي اتعملها دليل قبل كده (${when}). لو لسه ما اتعتمدش هتلاقيه في «🗳 القرارات» مستني الاعتماد، أو راجعه من «📘 الدليل» وسجل القرارات. لو محتاج دليل تاني اكتب السبب، والمشرف يوافق.`; }
async function guideAgain(u, o, reason, approved = false) {
  const why = String(reason || '').trim(); if (why.length < 3) throw Object.assign(new Error('اكتب سبب الدليل التاني'), { status: 400, need_reason: true });
  const f = o.lfile_id ? one('SELECT * FROM lfiles WHERE id=?', o.lfile_id) : null, l = o.lecture_id ? one('SELECT * FROM lectures WHERE id=?', o.lecture_id) : null, bid = (f || l || {}).batch_id, title = f ? (f.clean_title || f.title) : l ? l.name : '';
  if (!approved && !['admin', 'supervisor'].includes(u.role)) {
    const j = job('gagain', bid, { reason: why, by: u.id, title }, { lfile_id: f ? f.id : null, lecture_id: l ? l.id : null, key: `gagain:${f ? 'f' + f.id : 'l' + l.id}:${Date.now()}` });
    const kb = { inline_keyboard: [[{ text: '✅ وافق: اعمل دليل تاني', callback_data: `ac:ga:${j.id}` }, { text: '❌ لا', callback_data: `ac:gx:${j.id}` }]] };
    await tell(bid, `📘 ${uname(u.id)} طالب دليل تاني لـ «${title}» · دفعة ${(batch(bid) || {}).code || ''}\nالسبب: ${why}\nالدليل الأول موجود. الدليل التاني هيتحسب تكلفته من تاني.`, kb);
    return { ok: true, pending: true, msg: 'الطلب راح للمشرف، والدليل التاني هيتعمل لما يوافق' }; }
  D.audit && D.audit(u.id, 'guide_again', { ...o, reason: why });
  const aid = D.aid(); setImmediate(() => D.withAcademy(aid, async () => { if (f) { const f2 = one('SELECT * FROM lfiles WHERE id=?', f.id); if (f2) await guideStep(f2, { again: true, bigOk: true }); } else if (l) await summarize(l.id, { again: true, fresh: true }); }).catch(e => console.error('guide again', e.message)));
  return { ok: true, msg: '⏳ الدليل التاني بيتعمل' }; }
function job(kind, bid, data, x = {}) {
  ensure(); if (x.key && one('SELECT 1 FROM ac_jobs WHERE key=?', x.key)) return null;
  const r = run('INSERT INTO ac_jobs(kind,batch_id,lfile_id,lecture_id,data,key,created_at) VALUES(?,?,?,?,?,?,?)', kind, bid, x.lfile_id || null, x.lecture_id || null, JSON.stringify(data || {}), x.key || null, Date.now());
  return one('SELECT * FROM ac_jobs WHERE id=?', Number(r.lastInsertRowid));
}
// «same as an old one»: a file → «sent before», a lecture → «sent before», a Nerdio-only lecture → already on the platform
function dupOf(u, f, key) { const LD = require('./leaders'); if (key[0] === 'n') return LD.act(u, f, 'reused'); return LD.act(u, f, 'dup', key[0] === 'f' ? { dup_of: Number(key.slice(1)) } : { dup_lecture: Number(key.slice(1)) }); }
const close = (j, status, uid, result) => run('UPDATE ac_jobs SET status=?, decided_at=?, decided_by=?, result=? WHERE id=?', status, Date.now(), uid || null, result || null, j.id);

// v2.46.12 files closed by themselves (≥90% like one of this batch this year): someone looks, «✅ تمام» takes it off the list; «🆕 تتشرح برضو» opens it again (the compare job)
function dupOk(u, fid) { require('./leaders').ensure(); const f = one('SELECT * FROM lfiles WHERE id=?', fid); if (!f) throw Object.assign(new Error('الملف مش موجود'), { status: 404 });
  if (!(u.role === 'admin' || ['supervisor', 'coordinator'].includes(u.role) && (L.batchIds(u) || []).includes(f.batch_id))) throw Object.assign(new Error('مش مسموح'), { status: 403 });
  if (f.dup_ok_at) return { ok: true, msg: 'اتراجع قبل كده ✓' }; run('UPDATE lfiles SET dup_ok_at=?, dup_ok_by=? WHERE id=?', Date.now(), u.id, f.id); D.audit(u.id, 'lfile_dup_ok', { lfile: f.id }); return { ok: true, msg: 'تمام ✓ اتشال من «محتاجة متابعة»' }; }
function dupReview(u) { require('./leaders').ensure(); const ids = L.batchIds(u); const rows = all(`SELECT f.*, b.code bcode FROM lfiles f JOIN batches b ON b.id=f.batch_id WHERE f.auto_dup_at IS NOT NULL AND f.dup_ok_at IS NULL AND f.status IN ('dup','reused') ${ids ? `AND f.batch_id IN (${ids.map(Number).join(',') || 0})` : ''} ORDER BY f.auto_dup_at DESC LIMIT 200`);
  return rows.map(f => { const j = one("SELECT id FROM ac_jobs WHERE lfile_id=? AND kind='cmp' ORDER BY id DESC LIMIT 1", f.id); const LD = require('./leaders'); let ps = null; try { ps = LD.lifeOf(f.dup_lecture ? 'l' + f.dup_lecture : f.dup_of ? 'f' + f.dup_of : null); } catch { /* */ }
    return { id: f.id, title: f.title || f.file_name, batch: f.bcode, batch_id: f.batch_id, at: f.auto_dup_at, pct: f.dup_pct, dup_of: f.dup_of, dup_lecture: f.dup_lecture, like: ps, job_id: j ? j.id : null }; }); }

/* ---------------- doctors of a batch per subject ---------------- */
function mapping(bid) { ensure(); return all('SELECT bd.*, u.name doctor, s.name subject FROM batch_doctors bd JOIN users u ON u.id=bd.doctor_id JOIN subjects s ON s.id=bd.subject_id WHERE bd.batch_id=? ORDER BY s.name, bd.ord', bid); }
function hiddenSubjects(bid) { try { D.cur().exec('CREATE TABLE IF NOT EXISTS batch_subj_hide(batch_id INTEGER NOT NULL, subject_id INTEGER NOT NULL, PRIMARY KEY(batch_id, subject_id))'); return all('SELECT subject_id FROM batch_subj_hide WHERE batch_id=?', bid).map(x => x.subject_id); } catch { return []; } }
function removeSubject(u, bid, sid) {
  hiddenSubjects(bid); run('DELETE FROM batch_doctors WHERE batch_id=? AND subject_id=?', bid, sid);
  try { run('DELETE FROM module_subjects WHERE subject_id=? AND module_id IN (SELECT id FROM modules WHERE batch_id=?)', sid, bid); } catch { /* no modules */ }
  run('INSERT OR IGNORE INTO batch_subj_hide(batch_id,subject_id) VALUES(?,?)', bid, sid); D.audit && D.audit(u.id, 'batch_subject_remove', { batch: bid, subject: sid });
  return { ok: true };
}
function setMapping(bid, subject_id, doctors) {
  ensure(); hiddenSubjects(bid); run('DELETE FROM batch_subj_hide WHERE batch_id=? AND subject_id=?', bid, subject_id); run('DELETE FROM batch_doctors WHERE batch_id=? AND subject_id=?', bid, subject_id);
  (doctors || []).map(Number).filter(Boolean).slice(0, 6).forEach((d, i) => run('INSERT OR IGNORE INTO batch_doctors(batch_id,subject_id,doctor_id,ord) VALUES(?,?,?,?)', bid, subject_id, d, i + 1));
  return mapping(bid);
}
const okNow = a => !a.suspended && !a.leave && !a.full;
const whyNot = (a, name) => a.suspended ? `${name} متعلّق مؤقتًا` : a.leave ? `${name} في إجازة النهارده` : a.full ? `${name} ريته خلص النهارده (${a.today}/${a.cap})` : '';
// best doctors for a subject in a batch: the batch's list first, then anyone approved for the subject; available first, least loaded, fewest late
function candidates(bid, sid) {
  const mapped = sid ? all('SELECT doctor_id id, ord FROM batch_doctors WHERE batch_id=? AND subject_id=? ORDER BY ord', bid, sid) : [];
  let others = []; try { others = sid ? all("SELECT ds.doctor_id id, ds.rank FROM doctor_subjects ds JOIN users u ON u.id=ds.doctor_id WHERE ds.subject_id=? AND ds.status='approved' AND u.active=1 ORDER BY COALESCE(ds.rank, 999), u.name", sid) : []; } catch {}
  const none = !mapped.length && !others.length; if (none) others = all("SELECT id FROM users WHERE role='doctor' AND active=1 ORDER BY name"); // v2.46.10 nobody set for the subject: no suggestion, the team picks
  const seen = new Set(), out = [];
  for (const [list, src] of [[mapped, 'batch'], [others, 'subject']]) for (const x of list) { if (seen.has(x.id)) continue; seen.add(x.id); const u = one("SELECT id, name FROM users WHERE id=? AND role='doctor' AND active=1", x.id); if (!u) continue; const a = L.docAvail(u.id); out.push({ id: u.id, name: u.name, src, ord: src === 'batch' ? x.ord || 99 : 100 + (x.rank || 99), avail: a, ok: okNow(a) }); }
  // v2.46.10 the order the admin set, nothing else: the batch's main doctor, its backups in order, then the subject's doctors by their rank (when the batch has none, the subject's first one is the main)
  const list = out.slice().sort((a, b) => a.ord - b.ord), main = none ? null : list[0] || null, rest = none ? list : list.slice(1), hasB = list.some(x => x.src === 'batch');
  let k = 0; for (const x of list) { x.role = none ? null : !hasB || x.src === 'batch' ? (k ? `احتياطي ${k}` : 'الأساسي') : 'دكتور المادة'; if (!hasB || x.src === 'batch') k++; }
  return { main, rest };
}

/* ---------------- v2.41 matching: by name AND by content (free: the text of the files, no AI), each with its own % ---------------- */
function matchTh() { const n = (k, d, lo, hi) => { const v = Number(setting(k)); return v >= lo && v <= hi ? v : d; };
  return { name: n('ac_match_name', setting('ac_match_min') ? Math.round(Number(setting('ac_match_min')) * 100) || 80 : 80, 30, 100), content: n('ac_match_content', 90, 30, 100), old_same: n('oy_same', 97, 50, 100), old_changed: n('oy_changed', 60, 20, 100) }; }
function ensureText() { D.cur().exec('CREATE TABLE IF NOT EXISTS lf_text(ref TEXT PRIMARY KEY, text TEXT, at INTEGER)'); }
async function textOfRef(ref) {
  ensureText(); const c = one('SELECT text FROM lf_text WHERE ref=?', ref); if (c) return c.text || '';
  const OY = require('./oldyear'); let t = ''; try { const buf = await OY.bufOfRef(ref); if (buf) t = String(await OY.textOf(buf) || '').slice(0, 200000); } catch { /* no file */ }
  run('INSERT INTO lf_text(ref,text,at) VALUES(?,?,?) ON CONFLICT(ref) DO UPDATE SET text=excluded.text, at=excluded.at', ref, t, Date.now()); return t;
}
// name score from LD.similar + content score against the closest files/lectures of the batch (the 15 most likely, to stay quick)
async function matchFile(f) {
  const LD = require('./leaders'), TH = matchTh(), sim = LD.similar(f, 0.15);
  if (setting('ac_match_content_on') !== '0') { const me = await textOfRef('f' + f.id);
    if (me && me.length > 200) { const OY = require('./oldyear');
      for (const x of sim.slice(0, 15)) { if (!/^[fl]\d+$/.test(x.key)) continue; const t = await textOfRef(x.key); x.content = t && t.length > 200 ? OY.textSim(me, t) : null; } } }
  for (const x of sim) x.hit = x.same_file || x.score * 100 >= TH.name || (x.content != null && x.content * 100 >= TH.content);
  sim.sort((a, b) => (b.hit - a.hit) || (Math.max(b.score, b.content || 0) - Math.max(a.score, a.content || 0)));
  return { sim: sim.filter(x => x.score >= 0.3 || (x.content || 0) >= 0.3), TH };
}
const pct = x => `اسم ${Math.round(x.score * 100)}%${x.content != null ? ` · محتوى ${Math.round(x.content * 100)}%` : ''}`;

/* ---------------- 1. a file arrives ---------------- */
async function onFile(f, opts = {}) {
  ensure(); if (cmpOn() && !opts.cmpDone && !opts.cmpSkip) return cmpStep(f, opts); // v2.42 compare by content with everything first; nothing goes on before it's done
  const LD = require('./leaders'), c = cfg(), b = batch(f.batch_id);
  const { sim } = opts.cmpDone ? { sim: [] } : await matchFile(f), top = sim[0];
  // v2.40 optional first look (settings): the batch follower / supervisor say «ours, go on», «cancelled» or «same as an old one» BEFORE any cleaning or AI cost
  if (!opts.pre && setting('precheck_on') === '1') {
    const j = job('pre', f.batch_id, { title: f.title, cand: sim.slice(0, 3).map(x => ({ key: x.key, title: x.title, status: x.status_label, score: Math.round(x.score * 100), content: x.content != null ? Math.round(x.content * 100) : null, same_file: x.same_file })) }, { lfile_id: f.id, key: `pre:${f.id}` }); if (!j) return;
    const who = [...followers(f.batch_id), ...deciders(f.batch_id)].filter((u, i, a) => a.findIndex(x => String(x.tg_id) === String(u.tg_id)) === i), buf = await LD.fileBuf(f);
    const msg = `👀 مراجعة أولية قبل الشغل · دفعة ${b.code}\n📥 «${f.title}»${f.subject_name ? ` · ${f.subject_name}` : ''}\n${sim.length ? `شبه:\n${sim.slice(0, 3).map(x => `• «${x.title}» · ${x.status_label} · ${x.same_file ? 'نفس الملف بالظبط' : `${Math.round(x.score * 100)}%`}`).join('\n')}\n` : ''}\nالملف ده بتاعنا ويتشرح؟ (مفيش أي تعديل ولا دليل هيتعمل غير لما توافق)`;
    const kb = { inline_keyboard: [[{ text: '✅ كمّل (نضّف واعمل الدليل)', callback_data: `ac:pg:${j.id}` }], ...(top ? [[{ text: `♻️ نفس «${String(top.title).slice(0, 28)}»`, callback_data: `ac:ps:${j.id}` }]] : []), [{ text: '🚫 ملغية / مش علينا', callback_data: `ac:pc:${j.id}` }]] };
    for (const u of who) { if (buf) await bot().sendFile('sendDocument', 'document', u.tg_id, buf, f.file_name || 'file', `📥 «${f.title}»`, f.mime).catch(() => null); else if (f.link) await bot().send(u.tg_id, `🔗 «${f.title}»\n${f.link}`).catch(() => null); await bot().send(u.tg_id, msg, { reply_markup: kb }).catch(() => null); }
    return;
  }
  // v2.40 last year's module: the same file → no new explanation (one tap), changed → the differences go with it to the review
  if (!opts.old && !opts.cmpDone) { const oc = await require('./oldyear').forFile(f);
    if (oc && oc.verdict === 'same') { require('./leaders').act(actor(f.batch_id), f, 'reused'); return; } // v2.46.5 closed by itself: the follower + the supervisor are told to show it on Nerdio
    if (false) { const j = job('oldsame', f.batch_id, { title: f.title, old: oc.old }, { lfile_id: f.id, key: `oldsame:${f.id}` }); if (j) await tell(f.batch_id, `📚 مسؤول تنظيم الملفات · دفعة ${b.code}\n«${f.title}» هي نفس ملف السنة اللي فاتت «${oc.old.title}» بالظبط.\nمش محتاجة شرح جديد؟`, { inline_keyboard: [[{ text: '♻️ نفس القديمة، اقفلها (من غير شرح)', callback_data: `ac:os:${j.id}` }], [{ text: '🆕 كمّل عادي', callback_data: `ac:on:${j.id}` }]] }); return; } }
  if (top && top.hit) {
    const j = job('match', f.batch_id, { cand: sim.slice(0, 3).map(x => ({ key: x.key, title: x.title, status: x.status_label, score: Math.round(x.score * 100), content: x.content != null ? Math.round(x.content * 100) : null, same_file: x.same_file })) }, { lfile_id: f.id, key: `match:${f.id}` });
    if (!j) return;
    await tell(f.batch_id, `🗂 مسؤول تنظيم الملفات · دفعة ${b.code}\n📥 وصل «${f.title}» وشكله اتعمل قبل كده:\n${sim.slice(0, 3).map(x => `• «${x.title}» · ${x.status_label} · ${x.same_file ? 'نفس الملف بالظبط' : `شبهه (${pct(x)})`}`).join('\n')}\n\nهبعتلك الملفين تقارنهم 👇`);
    await sendCompare(f, top);
    return tell(f.batch_id, `قرارك في «${f.title}»؟`, { inline_keyboard: [[{ text: '♻️ نفس القديمة، اقفلها', callback_data: `ac:ms:${j.id}` }], [{ text: '🆕 جديدة، كمّل', callback_data: `ac:mn:${j.id}` }]] });
  }
  if (editMode() !== 'auto') return require('./leaders').notifyTeam(one('SELECT * FROM lfiles WHERE id=?', f.id) || f); // v2.50 an academy that edits its files by hand (or chooses per file): nothing is cleaned by itself — the file waits for «هعدل الملف بنفسي» / «مش محتاج تعديل» (/ «كمّل تلقائي»)
  return cleanStep(f);
}
/* ---------------- v2.42 the platform learns from the team ---------------- */
function learnStep(step, suggested, decision, u, f) { try { require('./docindex').ensure(); run('INSERT INTO cmp_decisions(ref,other,pct,suggested,decision,step,by_id,at) VALUES(?,?,?,?,?,?,?,?)', f ? 'f' + f.id : '', null, null, suggested, decision, step, u ? u.id : null, Date.now()); } catch (e) { console.error('learn', e.message); } }
// the doctor picked at the start: the suggestion kept or changed. v2.47 picked the same other doctor twice → the supervisor is told once; the order he set never changes by itself
function learnDoctor(u, f, j, d, did) {
  learnStep('doctor', 'main', d.main && Number(d.main) === Number(did) ? 'main' : 'other', u, f);
  try { if (!d.main || Number(d.main) === Number(did)) return; const sid = f.subject_id || (f.subject_name ? require('./subjmerge').canon((one('SELECT id FROM subjects WHERE lower(name)=lower(?)', f.subject_name) || {}).id) : null); if (!sid) return;
    const last = all("SELECT j.data, j.result FROM ac_jobs j JOIN lfiles lf ON lf.id=j.lfile_id WHERE j.kind='docpick' AND j.status='done' AND j.batch_id=? AND (lf.subject_id=? OR lower(lf.subject_name)=lower(?)) ORDER BY j.id DESC LIMIT 2", f.batch_id, sid, subjName(sid));
    const nm = uname(did); if (last.length === 2 && last.every(x => String(x.result || '').includes(nm))) {
      // v2.47 what the admin set stays as it is: the platform only says so (it never changes the order by itself)
      const k = `learn:${f.batch_id}:${sid}:${did}`; if (!one('SELECT 1 FROM alert_log WHERE key=?', k)) { run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', k, Date.now()); deciders(f.batch_id).forEach(x => require('./bot').send(x.tg_id, `💡 مادة ${subjName(sid)} في دفعة ${(batch(f.batch_id) || {}).code || ''}: الفريق اختار ${dr(nm)} بدل الأساسي مرتين ورا بعض.\nالترتيب اللي انت حاطه زي ما هو. لو عايزه يبقى الأساسي، غيّره من «👨‍⚕️ الدكاترة لكل مادة».`).catch(() => null)); } } } catch (e) { console.error('learn doctor', e.message); }
}
/* ---------------- v2.42 compare by content (current files → last year → Nerdio), gate before anything else ---------------- */
const cmpOn = () => setting('cmp_v2') !== '0';
// how far each step goes by itself: manual / suggest (a person approves) / auto (does it and tells)
const LEVEL_DEF = { compare: 'auto', clean: 'suggest', doctor: 'suggest' };
function levels() { let j = {}; try { j = JSON.parse(setting('step_levels') || '{}') || {}; } catch { /* */ } const out = {}; for (const k in LEVEL_DEF) out[k] = ['manual', 'suggest', 'auto'].includes(j[k]) ? j[k] : LEVEL_DEF[k];
  // the settings that already exist decide when nothing was chosen here (saving the page never flips them by surprise)
  if (!j.clean && setting('guide_review') === 'none') out.clean = 'auto'; if (!j.doctor && setting('doctor_confirm') === '0') out.doctor = 'auto'; return out; }
// v2.42 who sent a file (a leader, customer service, a supervisor…): shown on every step
const whoSent = f => { try { if (f.leader_id) { const l = one('SELECT name FROM leaders WHERE id=?', f.leader_id); if (l) return `الليدر ${l.name}`; } if (f.by_user) { const u = one('SELECT name, role FROM users WHERE id=?', f.by_user); if (u) return `${({ cs: 'خدمة العملاء', supervisor: 'المشرف', coordinator: 'المتابع', admin: 'الإدارة' })[u.role] || ''} ${u.name}`.trim(); } } catch { /* */ } return ''; };
const noteLine = f => f.note && f.note_kind === 'sender' ? `📝 ملاحظة المرسل: «${String(f.note).slice(0, 200)}»` : '';
const cmpWho = bid => { const v = setting('cmp_review_by'), fol = followers(bid), sup = deciders(bid); const xs = v === 'follower' ? (fol.length ? fol : sup) : v === 'both' ? [...fol, ...sup] : sup; return xs.filter((u, i, a) => a.findIndex(x => String(x.tg_id) === String(u.tg_id)) === i); };
async function cmpStep(f, opts = {}) {
  const X = require('./docindex'), b = batch(f.batch_id), title = require('./clean').cleanTitle(f.title || f.file_name || '');
  // v2.46.24 the very same file (same bytes) sent again to the same batch: closed as a copy of the first one at once, nothing compared (no red mark, no load on the server)
  { const at0 = f.received_at || f.arrived_at || 0, tw = f.sha1 ? one("SELECT * FROM lfiles WHERE sha1=? AND id<>? AND batch_id=? AND status NOT IN ('draft','cancel') AND (COALESCE(received_at, arrived_at, 0)<? OR (COALESCE(received_at, arrived_at, 0)=? AND id<?)) ORDER BY COALESCE(received_at, arrived_at, 0), id LIMIT 1", f.sha1, f.id, f.batch_id, at0, at0, f.id) : null;
    if (tw && setting('dup_autoclose') !== '0') { const LD = require('./leaders'); dupOf(actor(f.batch_id), f, 'f' + tw.id); try { LD.ensure(); run('UPDATE lfiles SET auto_dup_at=?, dup_pct=100, cmp_level=? WHERE id=?', Date.now(), 'same', f.id); } catch (e) { console.error('same file', e.message); }
      const j = job('cmp', f.batch_id, { level: 'same', best: 'f' + tw.id, auto: true, same_file: true }, { lfile_id: f.id, key: `cmp:${f.id}:auto` }), twAt = tw.received_at || tw.arrived_at;
      for (const u of cmpWho(f.batch_id)) await bot().send(u.tg_id, `🔁 مسؤول تنظيم الملفات · دفعة ${b.code} · الملف ${f.id}${whoSent(f) ? ` · 📤 ${whoSent(f)}` : ''}\n«${title}» مكرر: نفس ملف ${tw.id} بالظبط${twAt ? `، اللي اتبعت ${L.dayStr(twAt)} ${L.localHM(twAt)}` : ''}.\nاتسجل مكرر ومش هيروح لدكتور (ومش محتاج مقارنة).`, j ? { reply_markup: { inline_keyboard: [[{ text: '✅ تمام، مقفول', callback_data: `ac:dk:${f.id}` }, { text: '🆕 لأ، تتشرح برضو', callback_data: `ac:cf:${j.id}` }]] } } : {}).catch(() => null);
      return; } }
  let r; try { r = await X.compare('f' + f.id); } catch (e) { console.error('compare', e.message); r = { ok: false, level: 'review', unread: true, reason: e.message, current: [], old: [], nerdio: [] }; }
  if (!r.ok) { run('UPDATE lfiles SET cmp_level=? WHERE id=?', 'unread', f.id); return onFile(f, { ...opts, cmpSkip: true }); } // a link / a format that can't be read at all: the old way (name + what the batch has)
  run('UPDATE lfiles SET cmp_level=? WHERE id=?', r.level, f.id);
  const lv = levels().compare; let best = r.ok && r.best ? [...r.current, ...r.old].find(x => x.ref === r.best.ref) : null;
  { const sm = require('./leaders').sameMatches(r); if (sm.length && (!best || sm[0].m.ref !== best.ref) && (best ? (best.same_file || best.content >= (r.th || {}).same) : true)) best = sm[0].m; } // v2.44 the explained one, not the same-named one
  if (r.level === 'new' && !r.subjWarn && lv !== 'manual') return onFile(f, { ...opts, cmpDone: true, old: true }); // «يدوي»: every file waits for a person, even a new one
  if (r.level === 'new' && r.subjWarn && lv === 'auto') { await tell(f.batch_id, `⚠️ «${title}» · دفعة ${b.code}: اخترت مادة «${r.subjWarn.picked}» بس المحتوى شبه «${r.subjWarn.looks}». كمّلت عادي، صحّح المادة لو غلط.`); return onFile(f, { ...opts, cmpDone: true, old: true }); }
  if (r.level === 'same' && lv === 'auto' && !best && r.where && r.where.nerdio) { // v2.43 the same lecture is on Nerdio in THIS module: closed; hidden there → shown again
    let shown = ''; if (r.where.hidden) { try { await require('./nerdio').unhide(r.where.nerdio); shown = '\n👁 كانت مخفية على نيرديو، واتعملها إظهار.'; } catch (e) { shown = `\n⚠️ كانت مخفية على نيرديو ومقدرتش أظهرها (${e.message})، اظهرها بإيدك.`; } }
    const LD = require('./leaders'); LD.act(actor(f.batch_id), f, 'reused', /مقدرتش/.test(shown) ? {} : { nx_show: { state: 'done', auto: true, at: Date.now(), title: r.nx_same.title, ids: [r.where.nerdio] } }); /* v2.46.5 couldn't show it → the follower + the supervisor are asked */ X.decide('f' + f.id, null, 'same', null, { step: 'compare-auto' });
    const j = job('cmp', f.batch_id, { level: 'same', nerdio: r.where.nerdio, auto: true }, { lfile_id: f.id, key: `cmp:${f.id}:auto` });
    await LD.tellSender(f.id, LD.prevStatus(null, { nerdio: 1, module: r.nx_same.module, title: r.nx_same.title }));
    for (const u of cmpWho(f.batch_id)) await bot().send(u.tg_id, `♻️ مسؤول تنظيم الملفات · دفعة ${b.code} · الملف ${f.id}\n«${title}» موجودة على نيرديو في نفس المديول («${r.nx_same.title}» · تطابق الكلام ${r.nx_same.content}%)، فمش هتتشرح تاني.${shown}`, j ? { reply_markup: { inline_keyboard: [[{ text: '🆕 لأ، تتشرح برضو', callback_data: `ac:cf:${j.id}` }]] } } : {}).catch(() => null);
    return; }
  // v2.46.15 the same lecture (≥ 90%) already explained for ANOTHER batch / university this year: the follower can clone it (Nerdio copy, no doctor, no cost)
  { const cross = best && !r.unread && best.section === 'current' && best.ref && best.ref[0] !== 'o' && !best.cancelled && best.batch && best.batch.id !== f.batch_id && (best.same_file || (best.content || 0) >= ((r.th || {}).same || 90));
    if (cross && require('./nxclone').srcOf(best, f)) { const jc = await require('./nxclone').propose(f, best, best.same_file ? 100 : best.content || 90); if (jc) return; } }
  // v2.46.12 ≥ the «same» % (90) like a file / lecture of THIS batch this year → closed by itself whatever the level, and listed in «اتقفلت لوحدها · محتاجة متابعة» until someone looks
  const thisYear = best && !r.unread && best.section === 'current' && best.ref[0] !== 'o' && !best.cancelled && best.batch && best.batch.id === f.batch_id && (best.same_file || (best.content || 0) >= ((r.th || {}).same || 90));
  if (r.level === 'same' && best && !r.unread && (lv === 'auto' || (thisYear && setting('dup_autoclose') !== '0'))) { // ≥ the «same» %: closed as explained before, the reviewer can still say «explain it again»
    const LD = require('./leaders'); dupOf(actor(f.batch_id), f, best.ref[0] === 'o' ? 'n' : best.ref); X.decide('f' + f.id, best.ref, 'same', null, { step: 'compare-auto' }); try { LD.ensure(); run('UPDATE lfiles SET auto_dup_at=?, dup_pct=? WHERE id=?', Date.now(), best.same_file ? 100 : best.content || null, f.id); } catch (e) { console.error('auto dup', e.message); }
    const j = job('cmp', f.batch_id, { level: r.level, best: best.ref, auto: true }, { lfile_id: f.id, key: `cmp:${f.id}:auto` });
    const ps = LD.prevStatus(best.ref); if (ps) await LD.tellSender(f.id, ps);
    const dp = (() => { try { return LD.dupInfo(f, r); } catch { return null; } })(); // v2.46.9 the exact same file sent before (maybe not explained yet): «مكرر», with when it was sent
    const dpW = dp ? `${dp.at ? `${L.dayStr(dp.at)} ${L.localHM(dp.at)}` : 'قبله'}` : '', dpMain = dp && best.ref === 'f' + dp.file_id;
    const text = dpMain ? `🔁 مسؤول تنظيم الملفات · دفعة ${b.code} · الملف ${f.id}${whoSent(f) ? ` · 📤 ${whoSent(f)}` : ''}\n«${title}» مكرر: نفس ملف ${dp.file_id} بالظبط، اللي اتبعت ${dpW} (حالته: ${dp.status_label}).\nاتسجل مكرر ومش هيروح لدكتور.` : `♻️ مسؤول تنظيم الملفات · دفعة ${b.code} · الملف ${f.id}${whoSent(f) ? ` · 📤 ${whoSent(f)}` : ''}\n«${title}» اتشرحت قبل كده (تطابق المحتوى ${best.content}%)، فمش هتروح لدكتور.${dp ? `\n🔁 ونفس الملف ده بالظبط اتبعت قبل كده: ملف ${dp.file_id} (${dpW}).` : ''}${ps ? `\n📌 القديمة: «${ps.title}»${ps.code ? ' · ' + ps.code : ''}${(() => { const sa = LD.sameAs(f.id); return sa && sa.place ? '\n' + sa.place : ''; })()}\nحالتها: ${ps.st}\nالملف الجديد واخد نفس الحالة.` : ''}\n\n${X.summaryText(r)}`;
    for (const u of cmpWho(f.batch_id)) await bot().send(u.tg_id, text.slice(0, 3900), j ? { reply_markup: { inline_keyboard: [[{ text: '✅ تمام، مقفول', callback_data: `ac:dk:${f.id}` }, { text: '🆕 لأ، تتشرح برضو', callback_data: `ac:cf:${j.id}` }]] } } : {}).catch(() => null);
    return; }
  if (r.level === 'move' && lv === 'auto' && !r.unread && best && best.section === 'old' && best.ref[0] === 'o' && f.module_id && best.module_id === f.module_id && best.content >= ((r.th || {}).same || 90) && !(r.where && r.where.nerdio)) { // v2.46.5 last year's file of this module, unchanged
    require('./leaders').act(actor(f.batch_id), f, 'reused'); X.decide('f' + f.id, best.ref, 'same', null, { step: 'compare-auto' }); return; }
  if (r.level === 'move') { // v2.43 explained before somewhere else: not explained again, the supervisor moves it into this module
    const nx = r.where && r.where.nerdio ? r.nx_same : null, src = best && !nx ? best : null, m0 = f.module_id ? one('SELECT nerdio_course_id, nerdio_ok, name FROM modules WHERE id=?', f.module_id) : null;
    const j = job('cmp', f.batch_id, { level: 'move', best: src && src.ref, nerdio: nx && nx.content_id }, { lfile_id: f.id, key: `cmp:${f.id}` }); if (!j) return;
    const rows = []; if (nx && m0 && m0.nerdio_course_id && m0.nerdio_ok) rows.push([{ text: '📋 انسخها على نيرديو للمديول ده', callback_data: `ac:cn:${j.id}` }]);
    rows.push([{ text: '✅ هنقلها بنفسي (ماتتشرحش)', callback_data: `ac:cm:${j.id}` }], [{ text: '🆕 تتشرح برضو', callback_data: `ac:cf:${j.id}` }]);
    const whereTxt = nx ? `🎬 على نيرديو: «${nx.title}» · ${nx.module || 'مديول تاني'} · تطابق الكلام ${nx.content}%` : `${src.section === 'old' ? '🗃 السنة اللي فاتت' : '📂'} ${X.line(src)}`;
    const text = `♻️ مسؤول تنظيم الملفات · دفعة ${b.code} · الملف ${f.id}${whoSent(f) ? ` · 📤 ${whoSent(f)}` : ''}\n«${title}» اتشرحت قبل كده بس في مكان تاني، مش في المديول ده:\n${whereTxt}\n\nمش هتروح لدكتور. انقلها للمديول${m0 ? ` «${m0.name}»` : ''}:`;
    for (const u of cmpWho(f.batch_id)) { await bot().send(u.tg_id, text.slice(0, 3900)).catch(() => null); if (src) await sendPair(u, f, [src]).catch(() => null); await bot().send(u.tg_id, `قرارك في «${title}»؟`, { reply_markup: { inline_keyboard: rows } }).catch(() => null); }
    return; }
  const j = job('cmp', f.batch_id, { level: r.level, best: best && best.ref, extra: best ? best.extra : [], subj: r.subjWarn || null }, { lfile_id: f.id, key: `cmp:${f.id}` }); if (!j) return;
  const psR = best ? require('./leaders').prevStatus(best.ref) : null;
  const head = r.level === 'same' ? `♻️ «${title}» شكلها اتشرحت قبل كده (تطابق المحتوى ${best ? best.content : '?'}%)${psR ? `\n📌 حالة القديمة: ${psR.st}` : ''}` : r.level === 'review' ? (best && best.content >= r.th.review ? `🔍 «${title}» شبه محاضرة قبل كده بنسبة ${best.content}%، محتاجة قرارك` : r.unread ? `🔍 «${title}»: صفحات كتير ماتقريتش كويس، راجعها بالعين` : `🔍 «${title}» محتاجة قرارك`) : r.subjWarn ? `⚠️ «${title}»: المادة مش شبه المحتوى` : `🆕 «${title}» جديدة، مفيش حاجة شبهها. أكمّل؟`;
  const rows = [];
  if (best && r.level !== 'new') rows.push([{ text: '♻️ نفس القديمة (ماتتشرحش)', callback_data: `ac:cs:${j.id}` }]);
  if (best && best.extra && best.extra.length && best.extra.length < (r.pages || 999)) rows.push([{ text: `✂️ ابعت السلايدات الجديدة بس (${best.extra.length})`, callback_data: `ac:ce:${j.id}` }]);
  rows.push([{ text: r.level === 'new' ? '✅ كمّل' : '🆕 تتشرح كاملة', callback_data: `ac:cf:${j.id}` }]);
  const text = `🗂 مسؤول تنظيم الملفات · دفعة ${b.code} · الملف ${f.id}${whoSent(f) ? ` · 📤 ${whoSent(f)}` : ''}\n${head}\n${noteLine(f) ? noteLine(f) + '\n' : ''}${best && best.extra && best.extra.length ? `الجديد فيها: سلايدات ${best.extra.slice(0, 30).join('، ')}\n` : ''}\n${X.summaryText(r)}\n\nالملفات جنب بعض 👇`;
  for (const u of cmpWho(f.batch_id)) {
    await bot().send(u.tg_id, text.slice(0, 3900)).catch(() => null);
    await sendPair(u, f, [...r.current, ...r.old].filter(x => x.content >= r.th.review - 20).slice(0, 2)).catch(e => console.error('cmp files', e.message));
    await bot().send(u.tg_id, `قرارك في «${title}»؟ (وكمان من الداشبورد ← فريق المتابعة ← المقارنة)`, { reply_markup: { inline_keyboard: rows } }).catch(() => null);
  }
}
// the new file + the closest old ones, as files (any format was turned into PDF, so they all open)
async function sendPair(u, f, olds) {
  const X = require('./docindex'), fs = require('node:fs'), np = X.pdfOf('f' + f.id);
  if (np) await bot().sendFile('sendDocument', 'document', u.tg_id, fs.readFileSync(np), `${String(f.title || 'new').slice(0, 60)} (الجديد).pdf`, `🆕 الجديد: «${f.title}»`, 'application/pdf').catch(() => null);
  for (const o of olds) { const op = X.pdfOf(o.ref); if (op) await bot().sendFile('sendDocument', 'document', u.tg_id, fs.readFileSync(op), `${String(o.title || 'old').slice(0, 60)} (القديم).pdf`, `📁 القديم: ${X.line(o)}`.slice(0, 1000), 'application/pdf').catch(() => null); }
}
// v2.34 before the doctor: remove the university / Saudi names and logos, then the supervisor approves the clean copy
// v2.39 then «دليل المحاضرة» is made from the clean copy (slides + explanation + questions) and THAT is what the doctor gets
const guideOn = () => setting('guide_on') !== '0' && require('./claude').enabled();
async function cleanStep(f, opts = {}) {
  ensure(); if (!opts.force && !opts.noAsk) askDoctor(f).catch(e => console.error('doctor confirm', e.message)); /* v2.41 the doctor is confirmed at the start of the cycle */ if (!opts.force && aiHeld()) return aiHold('clean', f.id); const LD = require('./leaders'), CLN = require('./clean'), title = CLN.cleanTitle(f.title || f.file_name || '');
  const part = f.part_path && require('node:fs').existsSync(f.part_path); if (part) f = { ...f, file_name: String(f.file_name || 'file').replace(/\.[^.]+$/, '') + '.pdf', mime: 'application/pdf' }; // v2.42 only the new slides
  const buf = part ? require('node:fs').readFileSync(f.part_path) : f.file_id || f.path ? await LD.fileBuf(f) : null;
  let res = null; if (buf) res = await CLN.cleanFile(buf, f.file_name, f.mime, { uni: (batch(f.batch_id) || {}).university_id, batch_id: f.batch_id, lfile_id: 'f' + f.id }).catch(e => ({ buf, report: ['⚠️ حصل خطأ في التنضيف: ' + e.message], unsure: true, changed: false }));
  if (!opts.force && aiHeld()) return aiHold('clean', f.id); // the key ran out while cleaning: nothing half-done goes on
  let cpath = null, cname = f.file_name, cmime = f.mime;
  if (res && res.changed) { const dir = require('node:path').join(D.DATA_DIR, 'clean'); require('node:fs').mkdirSync(dir, { recursive: true });
    const ext = res.ext || (String(f.file_name || '').split('.').pop() || 'bin'); cname = String(f.file_name || 'file').replace(/\.[^.]+$/, '') + '.' + ext; cname = CLN.cleanTitle(cname.replace(/\.[^.]+$/, '')) + '.' + ext;
    cpath = require('node:path').join(dir, `a${D.aid()}-f${f.id}-${Date.now()}.${ext}`); require('node:fs').writeFileSync(cpath, res.buf); if (res.mime) cmime = res.mime; }
  const report = res ? res.report : f.link ? ['🔗 لينك: مقدرش أنضّف اللي جواه، اتأكد إن مفيهوش اسم الجامعة'] : ['مفيش ملف'];
  if (title !== String(f.title || '').trim()) report.unshift(`العنوان: «${f.title}» ← «${title}»`);
  run('UPDATE lfiles SET clean_path=?, clean_name=?, clean_mime=?, clean_title=?, clean_report=?, guide_id=NULL WHERE id=?', cpath, cname, cmime, title, JSON.stringify({ report, unsure: !!(res && res.unsure), changed: !!(res && res.changed), pages: (res && res.pages) || null }), f.id);
  if (buf && guideOn() && !opts.force) return guideStep(one('SELECT * FROM lfiles WHERE id=?', f.id));
  return approveStep(one('SELECT * FROM lfiles WHERE id=?', f.id));
}
const cleanBuf = async f => { const fs = require('node:fs'); return f.clean_path && fs.existsSync(f.clean_path) ? fs.readFileSync(f.clean_path) : f.part_path && fs.existsSync(f.part_path) ? fs.readFileSync(f.part_path) : f.file_id || f.path ? require('./leaders').fileBuf(f) : null; };
async function guideStep(f, opts = {}) {
  const G = require('./guide'); G.ensure(); if (aiHeld()) return aiHold('guide', f.id);
  if (G.cfgOf(f.batch_id).mode === 'clean') return approveStep(f, null, '🧽 الدفعة دي على «تنظيف بس»: الملف النضيف من غير أسئلة ولا شرح'); // v2.45
  const buf = await cleanBuf(f); if (!buf) return approveStep(f);
  const chips = [f.subject_name || (f.subject_id ? subjName(f.subject_id) : null), f.type === 'practical' ? 'Practical' : f.type === 'revision' ? 'Revision' : null].filter(Boolean);
  try {
    const g = await G.build({ buf, name: f.clean_name || f.file_name, mime: f.clean_mime || f.mime, title: f.clean_title || f.title, chips, lfile_id: f.id, batch_id: f.batch_id, bigOk: !!opts.bigOk, again: !!opts.again });
    if (g.busy) { await tell(f.batch_id, `⏳ «${f.clean_title || f.title}»: الدليل بتاعه بيتجهز من ${L.localHM(g.created_at)}${g.status === 'batch' ? ' (في الطابور الرخيص)' : ''}، وأول ما يخلص هيوصلك هنا للاعتماد.`).catch(() => null); return; } // v2.46.10 being made already · v2.46.21 said, never silent
    if (g.big) { const e = g.estimate, j = job('gbig', f.batch_id, { guide_id: g.id, est: e }, { lfile_id: f.id, key: `gbig:${f.id}:${g.id}` }); if (!j) return;
      const text = `📘 مسؤول التلخيص · «${f.clean_title || f.title}»\nالملف كبير: ${e.slides} سلايد. الدليل هيكلّف حوالي ${e.usd}$ (≈ ${e.egp} جنيه).\nأعمله؟`, kb = { inline_keyboard: [[{ text: '✅ اعمل الدليل', callback_data: `ac:gb:${j.id}` }], [{ text: '📄 ابعت الملف من غير دليل', callback_data: `ac:gn:${j.id}` }]] };
      await tell(f.batch_id, text, kb); for (const a of all("SELECT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL")) if (!deciders(f.batch_id).some(d => String(d.tg_id) === String(a.tg_id))) await bot().send(a.tg_id, text, { reply_markup: kb }).catch(() => null);
      return; }
    run('UPDATE lfiles SET guide_id=? WHERE id=?', g.id, f.id);
    return approveStep(one('SELECT * FROM lfiles WHERE id=?', f.id), g);
  } catch (e) {
    if (e.held || aiHeld()) return aiHold('guide', f.id);
    return approveStep(f, null, `⚠️ دليل المحاضرة ماتعملش (${e.message}). هيروح الملف النضيف بس.`);
  }
}
// the supervisor sees exactly what the doctor will get (the clean guide, or the clean file) and approves
async function approveStep(f, g = null, warn = null, o = {}) { // v2.50 o: { sup: the batch supervisor decides (a copy edited by hand), direct: no doctor confirmation after }
  const fs = require('node:fs'), b = batch(f.batch_id), title = f.clean_title || require('./clean').cleanTitle(f.title || f.file_name || ''); let cr = {}; try { cr = JSON.parse(f.clean_report || '{}'); } catch { /* old */ }
  const report = [...(cr.report || [])]; if (warn) report.push(warn); { const ws = whoSent(f), nl = noteLine(f); if (ws) report.unshift(`📤 الملف ${f.id} من ${ws}`); if (nl) report.push(nl); } // v2.42
  try { const oc = one("SELECT * FROM old_cmp WHERE ref=?", 'f' + f.id); if (oc && oc.verdict === 'changed') { const d = JSON.parse(oc.diff || '{}'); report.push(`📚 اتغيرت عن السنة اللي فاتت: ${(d.added || []).length} سطر جديد، ${(d.removed || []).length} سطر اتشال${(d.added || []).length ? ` (زي: ${(d.added || []).slice(0, 3).map(x => '«' + x.slice(0, 60) + '»').join('، ')})` : ''}`); } } catch { /* no last-year files */ }
  if (g && g.kind === 'questions') { const gj = JSON.parse(g.json || '{}'); report.push(`📝 ملف المحاضرة + الأسئلة جاهز: ${g.slides || 0} سلايد زي ما هي + ${(gj.mcqs || []).length} MCQ · ${(gj.cases || []).length} كيس في الآخر${g.reused_from ? ' · نفس ملف قديم، من غير تكلفة' : g.cost ? ` · التكلفة ≈ ${Math.round(g.cost * 100) / 100}$` : ''}`); }
  else if (g) report.push(`📘 دليل المحاضرة جاهز: ${g.slides || 0} سلايد · ${(JSON.parse(g.json || '{}').mcqs || []).length} MCQ · ${(JSON.parse(g.json || '{}').cases || []).length} كيس${g.reused_from ? ' · نفس ملف قديم، اتاخد دليله من غير تكلفة' : g.cost ? ` · التكلفة ≈ ${Math.round(g.cost * 100) / 100}$` : ''}`);
  // v2.48 the check wasn't sure (a page not looked at, a known logo it couldn't place …): the pages to look at go first, and the file never goes on without a person
  if (cr.unsure) { const w = report.filter(x => /^⚠️/.test(x)), rest = report.filter(x => !/^⚠️/.test(x)); report.length = 0; report.push('⛔ الفحص مش متأكد: قلّب الصفحات المكتوبة هنا بنفسك قبل ما توافق', ...w, ...rest); if (reviewMode() === 'none') report.push('🛑 المراجعة قبل الدكتور مقفولة من الإعدادات، بس الملف ده وقف عندك علشان الفحص مش متأكد'); }
  // v2.40 who reviews before the doctor (settings): the batch follower (the supervisor covers if he doesn't), the supervisor, or nobody
  // v2.50 what the check finds written in the doctor's copy (a university name / abbreviation, a name with © at the foot of the page) goes first; with it the file never goes on by itself
  let sc = null; try { const G0 = require('./guide'), dO0 = g && G0.docOut(g, title), b0 = dO0 ? dO0.buf : await cleanBuf(f); if (b0) sc = await require('./svhold').scanBuf(b0, dO0 ? dO0.name : (f.clean_path && f.clean_name) || f.file_name, dO0 ? dO0.mime : (f.clean_path && f.clean_mime) || f.mime); } catch (e) { console.error('scan', e.message); }
  if (sc && sc.ok) report.unshift(require('./svhold').scanLine(sc));
  const hits = !!(sc && (sc.hits || []).length);
  const sec = o.second || null; // v2.53 «two»: the second confirmation (who confirmed first is never asked again)
  const mode0 = o.sup || (reviewMode() === 'none' && require('./svhold').on()) ? 'supervisor' : reviewMode(), mode = sec ? (['admin', 'supervisor'].includes(sec.role) ? 'follower' : 'supervisor') : mode0 === 'two' ? 'follower' : mode0;
  const fol = ['follower', 'both'].includes(mode) ? followers(f.batch_id).filter(x => !sec || Number(x.id) !== Number(sec.by)) : [], to = !fol.length ? 'supervisor' : mode === 'both' ? 'both' : 'follower'; /* v2.46.5 «both»: the batch follower and the supervisor get it together, the first one decides */
  if (mode === 'none' && hits) report.push('🛑 المراجعة قبل الدكتور مقفولة من الإعدادات، بس الملف ده وقف عندك علشان الفحص لقى حاجة مكتوبة'); // v2.50
  const two = mode0 === 'two' || !!sec;
  const j = job('clean', f.batch_id, { title, report, unsure: !!cr.unsure, changed: !!cr.changed, guide_id: g ? g.id : null, to, ...(sc && sc.ok ? { scan: sc } : {}), ...(o.direct ? { direct: 1 } : {}), ...(o.sup ? { sup: 1 } : {}), ...(two ? { two: sec ? 2 : 1 } : {}), ...(sec ? { second: sec, told: [Number(sec.by)], sig0: require('./cdisp').sig(f) } : {}) }, { lfile_id: f.id, key: sec ? `${cleanKey(f, g)}:2:${Date.now()}` : cleanKey(f, g) }); if (!j) { const o = one("SELECT * FROM ac_jobs WHERE kind='clean' AND lfile_id=? AND status='pending' ORDER BY id DESC", f.id); await tell(f.batch_id, o ? `🗳 «${title}» مستني الاعتماد من قبل (طلب #${o.id}) في «القرارات».` : `⚠️ «${title}»: مقدرتش أفتح طلب اعتماد جديد، كلّم الأدمن.`).catch(() => null); return; } /* v2.46.21 never silent */
  if (mode === 'none' && !cr.unsure && !hits) { close(j, 'done', null, 'اتبعتت للدكتور مباشرة (من غير مراجعة · الإعدادات)'); await assign(one('SELECT * FROM lfiles WHERE id=?', f.id) || f); return; }
  let who = to === 'both' ? [...fol, ...deciders(f.batch_id)].filter((x, i, a) => a.findIndex(y => String(y.tg_id) === String(x.tg_id)) === i) : fol.length ? fol : deciders(f.batch_id);
  if (sec) { who = who.filter(x => Number(x.id) !== Number(sec.by)); if (!who.length) { const nf = require('./svhold').nextFollowerFor ? require('./svhold').nextFollowerFor(new Set([Number(sec.by), ...followers(f.batch_id).map(x => Number(x.id))])) : null; if (nf) who = [nf]; } } // never the one who confirmed first
  return reviewSend(f, j, g, title, report, who, sec ? `التأكيد التاني (بعد ${sec.name})` : two ? 'متابع الدفعة (التأكيد الأول من اتنين)' : to === 'both' ? 'المتابع والمشرف (أول واحد يقرر)' : fol.length ? 'متابع الدفعة' : null);
}
async function relayoutOld(f) { if (!f || !f.guide_id) return; try { const G = require('./guide'), g = G.get(f.guide_id); if (!g || !G.oldLayout(g)) return; const fs0 = require('node:fs'), buf = f.clean_path && fs0.existsSync(f.clean_path) ? fs0.readFileSync(f.clean_path) : await require('./leaders').fileBuf(f); await G.relayoutIfOld(f.guide_id, buf, f.clean_name || f.file_name || 'lecture.pdf', f.mime || null); } catch (e) { console.error('relayout', f.id, e.message); } }
// v2.46.21 the same file + guide was approved before (its lecture then cancelled): a closed card doesn't block a new one any more
function cleanKey(f, g) { const k = `clean:${f.id}${g ? ':g' + g.id : ''}`; const o = one('SELECT status FROM ac_jobs WHERE key=?', k); if (!o || o.status === 'pending') return k; return `${k}:${Date.now()}`; }
const reviewMode = () => { const v = setting('guide_review'); return ['follower', 'supervisor', 'both', 'none', 'two'].includes(v) ? v : 'supervisor'; }; // v2.53 «two»: the follower, then somebody else confirms (two different people)
const followers = bid => { const b = batch(bid); const u = b && b.coordinator_id ? one('SELECT id, tg_id FROM users WHERE id=? AND active=1', b.coordinator_id) : null; return u && u.tg_id ? [u] : []; };
async function reviewSend(f, j, g, title, report, who, as) {
  const fs = require('node:fs'), b = batch(f.batch_id);
  const gname = `${title.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80)} - ${require('./guide').fileLabel(g)}.pdf`;
  for (const u of who) {
    const dO = g && require('./guide').docOut(g, title); // v2.46.17 PowerPoint stays PowerPoint
    if (dO) await bot().sendFile('sendDocument', 'document', u.tg_id, dO.buf, dO.name || gname, `${require('./guide').fileAr(g)} (نسخة الدكتور، نضيفة): «${title}»`, dO.mime).catch(() => null);
    else { const send = await cleanBuf(f); if (send) await bot().sendFile('sendDocument', 'document', u.tg_id, send, (f.clean_path && f.clean_name) || f.file_name || 'file', `🧽 ${f.clean_path ? 'النسخة النضيفة' : 'الملف (مكانش فيه حاجة تتشال)'}: «${title}»`, (f.clean_path && f.clean_mime) || f.mime).catch(() => null); else if (f.link) await bot().send(u.tg_id, `🔗 «${title}»\n${f.link}`).catch(() => null); }
  }
  const msg = `${as ? `👀 مراجعة ${as} قبل الدكتور\n` : ''}🗂 مسؤول تنظيم الملفات · دفعة ${b.code}\n🧽 «${title}» جاهزة للدكتور بعد التنضيف:\n${report.map(x => '• ' + x).join('\n')}\n\nراجع الملف اللي فوق، ولو تمام دوس «ابعتها» 👇`, kb = { inline_keyboard: [[{ text: `✅ تمام، ابعت${g ? ' الدليل' : 'ها'} للدكتور`, callback_data: `ac:cl:${j.id}` }], [{ text: '🧽 فيه لوجو أو اختصار فاتك', callback_data: `ac:lm:${j.id}` }], ...(g ? [[{ text: '📄 ابعت الملف النضيف من غير دليل', callback_data: `ac:cg:${j.id}` }]] : []), ...(j.data && /"two":2/.test(j.data) ? [[{ text: '⚠️ مش نضيفة (اكتب المشكلة)', callback_data: `ac:cp:${j.id}` }]] : []), [{ text: '✋ هتعامل معاها بنفسي', callback_data: `ac:cx:${j.id}` }]] };
  for (const u of who) await bot().send(u.tg_id, msg, { reply_markup: kb }).catch(() => null);
}
// v2.50 half an hour with no answer: the same card (the doctor's copy + the buttons) to the other supervisors too
async function cleanAsk(j, to, head) { const f = one('SELECT * FROM lfiles WHERE id=?', j.lfile_id); if (!f) return; let d = {}; try { d = JSON.parse(j.data || '{}'); } catch { /* */ } const g = d.guide_id ? require('./guide').get(d.guide_id) : null;
  return reviewSend(f, j, g, d.title || f.clean_title || f.title || '', [head, ...(d.report || [])].filter(Boolean), to, null); }
async function sendCompare(f, x) {
  const LD = require('./leaders');
  for (const u of deciders(f.batch_id)) {
    const nb = await LD.fileBuf(f); if (nb) await bot().sendFile('sendDocument', 'document', u.tg_id, nb, f.file_name || 'new', `🆕 الجديدة: «${f.title}»`, f.mime); else if (f.link) await bot().send(u.tg_id, `🆕 الجديدة: «${f.title}»\n${f.link}`);
    if (x.kind === 'file') { const of = one('SELECT * FROM lfiles WHERE id=?', x.id); const ob = of && await LD.fileBuf(of); if (ob) await bot().sendFile('sendDocument', 'document', u.tg_id, ob, of.file_name || 'old', `📁 القديمة: «${of.title}» · ${x.status_label}`, of.mime); else if (of && of.link) await bot().send(u.tg_id, `📁 القديمة: «${of.title}»\n${of.link}`); }
    else { const l = one('SELECT * FROM lectures WHERE id=?', x.id); if (!l) continue; const fs = require('node:fs');
      if (l.lec_path && fs.existsSync(l.lec_path)) await bot().sendFile('sendDocument', 'document', u.tg_id, fs.readFileSync(l.lec_path), l.lec_name || 'old', `📁 القديمة: «${l.name}» · ${x.status_label}`, l.lec_mime);
      else if (l.lec_file) await bot().forwardFile(u.tg_id, l.lec_file, 'doc', `📁 القديمة: «${l.name}» · ${x.status_label}`);
      else await bot().send(u.tg_id, `📁 القديمة: «${l.name}» · ${x.status_label}${l.video_at ? ' · الفيديو موجود' : ''}`); }
  }
}
function lectureType(f) { return f.type === 'practical' ? 'practical' : f.type === 'revision' || f.type === 'collection' ? 'revision' : 'theory'; }
// v2.41 at the start of a lecture's cycle the batch follower / supervisor confirm who will explain it: the main doctor of the subject
// (suggested) or another one (with how busy each is). After that the file goes to that doctor by itself, nobody is asked again.
const confirmOn = () => setting('doctor_confirm') !== '0';
async function askDoctor(f) {
  if (!confirmOn()) return; f = one('SELECT * FROM lfiles WHERE id=?', f.id) || f; if (f.doc_ok) return;
  if (one("SELECT 1 FROM ac_jobs WHERE kind='docpick' AND lfile_id=? AND status='pending'", f.id)) return;
  const b = batch(f.batch_id), sid = f.subject_id || (f.subject_name ? require('./subjmerge').canon((one('SELECT id FROM subjects WHERE lower(name)=lower(?)', f.subject_name) || {}).id) : null);
  const { main, rest } = candidates(f.batch_id, sid), subj = sid ? subjName(sid) : (f.subject_name || 'من غير مادة'), opts = [main, ...rest].filter(Boolean).slice(0, 6);
  const j = job('docpick', f.batch_id, { main: main && main.id, options: opts.map(x => x.id) }, { lfile_id: f.id, key: `docpick:${f.id}` }); if (!j) return;
  const av = x => x.ok ? `متاح · ${x.avail.open} مفتوحة` : whyNot(x.avail, '').trim() || 'مش متاح';
  const rows = opts.map(x => [{ text: `${x === main ? '⭐ ' : ''}${x.name.slice(0, 24)}${x.role ? ` (${x.role})` : ''} · ${av(x)}`.slice(0, 64), callback_data: `ac:dp:${j.id}:${x.id}` }]);
  const who = [...followers(f.batch_id), ...deciders(f.batch_id)].filter((u, i, a) => a.findIndex(x => String(x.tg_id) === String(u.tg_id)) === i);
  const text = `👨‍⚕️ مين هيشرح «${require('./clean').cleanTitle(f.title || f.file_name || '')}»؟ · دفعة ${b.code} · ${subj}\n${main ? `المقترح: ${dr(main.name)} (الدكتور الأساسي للمادة) · ${av(main)}` : 'مفيش دكتور أساسي محدد للمادة دي، اختار من تحت.'}\nبعد ما تختار، الملف هيروحله لوحده أول ما يجهز.`;
  for (const u of who) await bot().send(u.tg_id, text, { reply_markup: { inline_keyboard: rows } }).catch(() => null);
}
async function assign(f, opts = {}) {
  ensure(); f = one('SELECT * FROM lfiles WHERE id=?', f.id) || f;
  await relayoutOld(f); // v2.46.21 a guide in the old layout never goes to the doctor as it is (every way it is sent)
  if (f.type === 'unknown') { run('UPDATE lfiles SET team_go_at=NULL, team_go_by=NULL WHERE id=?', f.id); return tellAll(f.batch_id, `❓ الملف ${f.id} «${f.clean_title || f.title || ''}» جاهز بس نوعه «مش عارف». افتحه من الملفات الواردة ← ✏️ تعديل ← اختار النوع (نظري / عملي / مراجعة)، وبعدين «كمّل تلقائي».`); } // v2.46.15 never a guessed kind
  if (f.doc_ok) { run('UPDATE lfiles SET wait_doc=NULL WHERE id=?', f.id); const d = one("SELECT id FROM users WHERE id=? AND role='doctor' AND active=1", f.doc_ok); if (d) return sendTo(f, d.id, { why: 'الدكتور اللي اتأكد في الأول' }); }
  else if (confirmOn() && !opts.direct) { run('UPDATE lfiles SET wait_doc=1 WHERE id=?', f.id); if (!one("SELECT 1 FROM ac_jobs WHERE kind='docpick' AND lfile_id=? AND status='pending'", f.id)) await askDoctor(f); return; } // waits for the confirmation
  const b = batch(f.batch_id), sid = f.subject_id || (f.subject_name ? require('./subjmerge').canon((one('SELECT id FROM subjects WHERE lower(name)=lower(?)', f.subject_name) || {}).id) : null);
  const { main, rest } = candidates(f.batch_id, sid), subj = sid ? subjName(sid) : (f.subject_name || 'من غير مادة');
  if (main && main.ok) return sendTo(f, main.id, { why: 'الدكتور الأساسي للمادة' });
  const alt = main ? rest.find(x => x.ok) : null; // v2.46.10 the backup in order; nobody set → the team picks (no random doctor)
  const why = main ? whyNot(main.avail, main.name) : `مفيش دكتور أساسي محدد لمادة ${subj} في الدفعة دي`;
  const j = job('assign', f.batch_id, { main: main && main.id, alt: alt && alt.id, why, options: rest.slice(0, 5).map(x => x.id) }, { lfile_id: f.id, key: `assign:${f.id}` });
  if (!j) return;
  const rows = [];
  if (alt) rows.push([{ text: `✅ ابعتها لـ ${alt.name.slice(0, 30)}`, callback_data: `ac:a:${j.id}:${alt.id}` }]);
  if (main) rows.push([{ text: `⏳ خليها لـ ${main.name.slice(0, 28)} برضه`, callback_data: `ac:a:${j.id}:${main.id}:f` }]);
  for (const x of rest.filter(x => !alt || x.id !== alt.id).slice(0, 4)) rows.push([{ text: `👨‍⚕️ ${x.name.slice(0, 30)}${x.ok ? '' : ' (مش متاح)'}`, callback_data: `ac:a:${j.id}:${x.id}${x.ok ? '' : ':f'}` }]);
  return tell(f.batch_id, `🗂 مسؤول توزيع المحاضرات · دفعة ${b.code}\n📥 «${f.title}» · ${subj}\n⚠️ ${why}.\n${alt ? `💡 اقتراحي: ${dr(alt.name)} (متاح، عنده ${alt.avail.open} مفتوحة)` : 'مش لاقي دكتور متاح النهارده للمادة دي.'}\n\nاختار 👇 (أو من الداشبورد ← فريق المتابعة)`, { inline_keyboard: rows });
}
async function sendTo(f, did, x = {}) {
  const LD = require('./leaders'), A = require('./actions'), u = actor(f.batch_id), fs = require('node:fs'); f = one('SELECT * FROM lfiles WHERE id=?', f.id) || f;
  const G = require('./guide'), g = f.guide_id ? G.get(f.guide_id) : null, useG = g && g.status === 'done' && g.doc_path && fs.existsSync(g.doc_path);
  const title = f.clean_title || require('./clean').cleanTitle(f.title || f.file_name);
  const dO = useG ? G.docOut(g, title) : null; // v2.46.17 the doctor's own file + the questions (PowerPoint stays PowerPoint)
  const buf = dO ? dO.buf : f.clean_path && fs.existsSync(f.clean_path) ? fs.readFileSync(f.clean_path) : f.file_id || f.path ? await LD.fileBuf(f) : null;
  const lec = !buf ? null : dO ? { buf, name: dO.name, mime: dO.mime } : { buf, name: (f.clean_path && f.clean_name) || f.file_name || 'lecture', mime: (f.clean_path && f.clean_mime) || f.mime };
  const sid = f.subject_id || null;
  const r = await A.createLecture(u, { batch_id: f.batch_id, doctor_id: did, lfile_id: f.id, type: lectureType(f), name: title, subject_id: sid, module_id: f.module_id || null, no_module: true, force: true, ...(useG && G.hasQ(g) ? { no_q: true } : {}), /* v2.52 only when the guide put questions under the slides («تنظيف بس» / a summary only → the doctor sends the questions file) */ ...(f.prio != null ? { priority: f.prio } : {}) }, lec ? { lec } : {}); // v2.43 the questions are already under the slides → no questions file
  if (useG) { G.attach(g.id, r.id); const du = one('SELECT tg_id FROM users WHERE id=?', did); if (du && du.tg_id) await bot().send(du.tg_id, G.isQ(g) ? `📝 ملف المحاضرة #${r.id}: السلايدات زي ما هي، والأسئلة في الآخر. اشرح من السلايدات، وراجع الأسئلة والإجابات في آخر الملف.\nلو لقيت أي غلطة في الأسئلة دوس الزرار وابعتها.` : `📘 ده دليل المحاضرة #${r.id}: السلايدات على الشمال وشرحها قصادها، والأسئلة في الآخر. اشرح منه على طول 🙏
لو لقيت أي غلطة في الشرح أو الأسئلة دوس الزرار وابعتها.`, { reply_markup: { inline_keyboard: [[{ text: G.isQ(g) ? '🧾 فيه غلطة في الأسئلة' : '🧾 فيه غلطة في الدليل', callback_data: `gx:${r.id}` }]] } }).catch(() => null); }
  if (f.link) { const du = one('SELECT tg_id FROM users WHERE id=?', did); if (du && du.tg_id) await bot().send(du.tg_id, `🔗 لينك المحاضرة #${r.id}:\n${f.link}`); }
  const cj = one("SELECT * FROM ac_jobs WHERE kind='clean' AND lfile_id=? AND status='done' ORDER BY id DESC", f.id); if (cj) run('UPDATE lectures SET fr_sent_at=?, fr_at=?, fr_ok=1, fr_by=? WHERE id=?', cj.created_at, cj.decided_at || Date.now(), cj.decided_by, r.id); // the supervisor's approval of the clean copy = his file review
  try { run('UPDATE lectures SET ac_sent=? WHERE id=?', Date.now(), r.id); } catch { /* */ }
  LD.act(u, f, 'doctor', { lecture_id: r.id });
  await tell(f.batch_id, `📤 مسؤول توزيع المحاضرات: «${f.clean_title || f.title}» اتبعتت لـ ${dr(r.doctor)} تلقائي ✓ (محاضرة #${r.id}${x.why ? ` · ${x.why}` : ''})`);
  return r;
}

/* ---------------- team-bot buttons + dashboard decisions ---------------- */
function canDecide(u, j) { // v2.46.5 one place: who may take a decision (the dashboard list and the buttons agree)
  const folOk = u.role === 'coordinator' && (L.batchIds(u) || []).includes(j.batch_id) && (j.kind === 'pre' || j.kind === 'docpick' || j.kind === 'nxshow' || j.kind === 'gap' || j.kind === 'rev' || j.kind === 'clone' || (j.kind === 'cmp' && ['follower', 'both'].includes(setting('cmp_review_by'))) || (j.kind === 'clean' && (() => { try { return ['follower', 'both'].includes(JSON.parse(j.data || '{}').to); } catch { return false; } })()));
  const esc = (() => { try { return (JSON.parse(j.data || '{}').esc_to || []).map(Number).includes(Number(u.id)); } catch { return false; } })(); // v2.50 half an hour with no answer: the other supervisors decide too
  return !!(folOk || u.role === 'admin' || (u.role === 'supervisor' && ((L.batchIds(u) || []).includes(j.batch_id) || esc)) || (esc && u.role === 'coordinator' && ['svsend', 'nofile', 'clean'].includes(j.kind))); // v2.52 a follower it reached in turn decides too
}
// v2.46.5 sending to the doctor without the guide / the original file / a big file without a guide: the reason is required
const NEEDS_WHY = { clean: ['noguide'], gbig: ['skip'] };
async function decide(u, j, a, x = {}) {
  ensure(); if (j && j.kind === 'nxshow' && a === 'again' && j.status === 'done' && canDecide(u, j)) { const f0 = one('SELECT * FROM lfiles WHERE id=?', j.lfile_id); if (f0 && f0.status === 'reused') { run("UPDATE ac_jobs SET status='pending' WHERE id=?", j.id); return nxDecide(u, { ...j, status: 'pending' }, 'again', x, f0, JSON.parse(j.data || '{}')); } }
  if (!j || j.status !== 'pending') { const by = j && j.decided_by ? (one('SELECT name FROM users WHERE id=?', j.decided_by) || {}).name : null; throw Object.assign(new Error(`القرار ده اتاخد قبل كده${by ? ` (${by})` : ''}`), { status: 400 }); }
  if (!canDecide(u, j)) throw Object.assign(new Error('مش مسموح'), { status: 403 });
  const why = String(x.reason || '').trim(); if ((NEEDS_WHY[j.kind] || []).includes(a) && why.length < 3) throw Object.assign(new Error('اكتب السبب'), { status: 400, need_reason: true });
  const LD = require('./leaders'), f = j.lfile_id ? one('SELECT * FROM lfiles WHERE id=?', j.lfile_id) : null, l = j.lecture_id ? one('SELECT * FROM lectures WHERE id=?', j.lecture_id) : null, d = JSON.parse(j.data || '{}');
  if (j.kind === 'nxshow') return nxDecide(u, j, a, x, f, d);
  if (j.kind === 'nofile') return nofileDecide(u, j, a, x, d); // v2.46.7
  if (j.kind === 'svsend') return require('./svhold').decide(u, j, a, x, d); // v2.50 «⏳ عند المشرف»
  if (j.kind === 'gagain') { // v2.46.10 a second guide for the same lecture: the supervisor approves (with the reason it was asked for)
    if (a === 'no') { close(j, 'done', u.id, 'اترفض: مفيش دليل تاني'); if (d.by) { const r = one('SELECT tg_id FROM users WHERE id=?', d.by); if (r && r.tg_id) await bot().send(r.tg_id, `❌ طلب دليل تاني لـ «${d.title || ''}» اترفض من ${uname(u.id)}. راجع الدليل اللي اتعمل.`).catch(() => null); } return { ok: true, msg: 'اترفض ✓' }; }
    if (a === 'ok') { close(j, 'done', u.id, 'اتوافق على دليل تاني'); await guideAgain(u, j.lfile_id ? { lfile_id: j.lfile_id } : { lecture_id: j.lecture_id }, d.reason, true); return { ok: true, msg: '⏳ الدليل التاني بيتعمل' }; }
  }
  if (j.kind === 'oldsame') { // v2.40 the same file as last year's module
    if (a === 'reuse') { LD.act(u, f, 'reused'); close(j, 'done', u.id, 'نفس السنة اللي فاتت'); return { ok: true, msg: 'اتقفلت: نفس ملف السنة اللي فاتت (من غير شرح جديد)' }; }
    if (a === 'new') { close(j, 'done', u.id, 'كمّل'); await onFile(f, { pre: true, old: true }); return { ok: true, msg: 'تمام، كمّل عادي' }; }
  }
  if (j.kind === 'pre') {
    if (a === 'go') { close(j, 'done', u.id, 'كمّل'); if (x.via === 'tg') { const aid = D.aid(); setImmediate(() => D.withAcademy(aid, () => require('./nxplace').tgStart(u, f.id)).catch(e => console.error('nx place', e.message))); } // v2.46.20 where it goes up on Nerdio, asked right away
      await onFile(f, { pre: true }); return { ok: true, msg: 'تمام، الملف بيتنضّف ويتعمله الدليل', nx_place: true }; }
    if (a === 'cancel') { LD.act(u, f, 'cancel', { note_kind: 'cancelled', note: 'اتلغت في المراجعة الأولية' }); close(j, 'done', u.id, 'ملغية'); return { ok: true, msg: 'اتقفلت: ملغية (من غير أي تكلفة)' }; }
    if (a === 'same') { const c = (d.cand || [])[0]; if (!c) throw Object.assign(new Error('مفيش محاضرة قديمة شبهها'), { status: 400 }); dupOf(u, f, c.key); close(j, 'done', u.id, 'نفس القديمة'); return { ok: true, msg: 'اتقفلت: نفس القديمة' }; }
  }
  if (j.kind === 'clone') { // v2.46.15 ♻️ a lecture of another batch: cloned on Nerdio, or explained here after all
    if (a === 'clone') { const r = await require('./nxclone').approve(u, j, x); close(j, 'done', u.id, 'اتنسخت من دفعة تانية'); return r; }
    if (a === 'new') { close(j, 'done', u.id, 'تتشرح للدفعة دي'); try { require('./docindex').decide('f' + f.id, null, 'new', u.id); } catch { /* */ } await onFile(one('SELECT * FROM lfiles WHERE id=?', f.id), { cmpDone: true, old: true }); return { ok: true, msg: 'تمام، هتكمّل عادي وتتشرح للدفعة دي' }; }
  }
  if (j.kind === 'cmp') { const X = require('./docindex'), ref = 'f' + f.id;
    if (a === 'same') { if (!d.best) throw Object.assign(new Error('مفيش محاضرة قديمة'), { status: 400 }); dupOf(u, f, d.best[0] === 'o' ? 'n' : d.best); X.decide(ref, d.best, 'same', u.id); close(j, 'done', u.id, 'نفس القديمة'); const LD = require('./leaders'), ps = LD.prevStatus(d.best); if (ps) await LD.tellSender(f.id, ps); return { ok: true, msg: `اتقفلت: نفس القديمة، مش هتتشرح تاني${ps ? `\n📌 حالة القديمة: ${ps.st} · والجديدة واخدة نفس الحالة` : ''}` }; }
    if (a === 'nxcopy') { if (!d.nerdio) throw Object.assign(new Error('مفيش محاضرة على نيرديو'), { status: 400 }); await require('./nerdio').copyInto(d.nerdio, f.module_id, f.type, f.subject_name || (f.subject_id ? subjName(f.subject_id) : null));
      require('./leaders').act(u, f, 'reused'); X.decide(ref, null, 'same', u.id); close(j, 'done', u.id, 'اتنسخت على نيرديو للمديول'); await require('./leaders').tellSender(f.id, { key: 'nerdio', st: '🎬 اتنسخت على نيرديو في المديول بتاعها', code: '', title: '' }); return { ok: true, msg: 'اتنسخت على نيرديو في المديول ده ✓ ومش هتتشرح تاني' }; }
    if (a === 'moved') { require('./leaders').act(u, f, 'reused'); if (d.best) X.decide(ref, d.best, 'same', u.id); { const LD = require('./leaders'); await LD.tellSender(f.id, (d.best && LD.prevStatus(d.best)) || { key: 'moved', st: '♻️ اتشرحت قبل كده وهتتنقل للمديول بتاعها', code: '', title: '' }); } close(j, 'done', u.id, 'هتتنقل للمديول بإيد المشرف'); return { ok: true, msg: 'تمام، اتقفلت ومش هتتشرح تاني. انقلها للمديول' }; }
    if (a === 'extract') { const pages = d.extra || []; const buf = await X.extractPages(ref, pages); if (!buf) throw Object.assign(new Error('مقدرتش أطلع السلايدات الجديدة'), { status: 400 });
      const fp = require('node:path').join(D.DATA_DIR, 'clean', `a${D.aid()}-f${f.id}-new-${Date.now()}.pdf`); require('node:fs').mkdirSync(require('node:path').dirname(fp), { recursive: true }); require('node:fs').writeFileSync(fp, buf);
      run('UPDATE lfiles SET part_path=?, part_pages=? WHERE id=?', fp, pages.join(','), f.id); X.decide(ref, d.best, 'extract', u.id); close(j, 'done', u.id, `السلايدات الجديدة بس (${pages.length})`);
      if (d.auto) { try { run("UPDATE lfiles SET status='new', dup_of=NULL, dup_lecture=NULL, closed_at=NULL, closed_by=NULL WHERE id=?", f.id); } catch { /* */ } }
      await onFile(one('SELECT * FROM lfiles WHERE id=?', f.id), { cmpDone: true, old: true }); return { ok: true, msg: `تمام، ${pages.length} سلايد جديدة بس هتكمّل للدكتور` }; }
    if (a === 'full') { if (d.best) X.decide(ref, d.best, 'full', u.id); else X.decide(ref, null, 'new', u.id); close(j, 'done', u.id, 'تتشرح كاملة');
      if (d.auto || ['dup', 'reused'].includes(f.status)) { try { run("UPDATE lfiles SET status='new', dup_of=NULL, dup_lecture=NULL, closed_at=NULL, closed_by=NULL WHERE id=?", f.id); } catch { /* */ } }
      await onFile(one('SELECT * FROM lfiles WHERE id=?', f.id), { cmpDone: true, old: true }); return { ok: true, msg: 'تمام، هتكمّل وتتشرح كاملة' }; }
  }
  if (j.kind === 'match') {
    if (a === 'same') { const c = (d.cand || [])[0]; if (f && c) dupOf(u, f, c.key); close(j, 'done', u.id, 'نفس القديمة'); return { ok: true, msg: 'اتقفلت: نفس القديمة' }; }
    if (a === 'new') { close(j, 'done', u.id, 'جديدة'); await cleanStep(f); return { ok: true, msg: 'جديدة، اتنضّفت ومستنية موافقتك' }; }
  }
  if (j.kind === 'clean') {
    if (['ok', 'noguide'].includes(a)) require('./svhold').needSure(d.scan, x); // v2.50 the check found something written: «متأكد؟» first
    // v2.53 «two»: the first OK asks a second person; the second OK (somebody else) sends it
    if (['ok', 'noguide'].includes(a) && d.two) {
      if (d.two === 2 && d.second && Number(d.second.by) === Number(u.id)) throw Object.assign(new Error(`إنت أكدت التأكيد الأول، التأكيد التاني لازم من حد تاني`), { status: 400 });
      if (d.two === 1 && !d.direct_two) { learnStep('clean', 'ok', a, u, f); if (a === 'noguide') run('UPDATE lfiles SET guide_id=NULL WHERE id=?', f.id);
        const who0 = { by: u.id, name: u.name, role: u.role, at: Date.now(), a, note: why ? why.slice(0, 300) : null };
        close(j, 'done', u.id, `التأكيد الأول: ${u.name}${a === 'noguide' ? ' (من غير دليل)' : ''} · مستني التأكيد التاني` + (why ? ` · ملاحظة: ${why.slice(0, 300)}` : ''));
        const f2 = one('SELECT * FROM lfiles WHERE id=?', f.id), g2 = a === 'ok' && d.guide_id ? require('./guide').get(d.guide_id) : null;
        await approveStep(f2, g2, `✅ التأكيد الأول: ${u.name} (${u.role === 'coordinator' ? 'متابع' : u.role === 'supervisor' ? 'مشرف' : 'الأدمن'})${a === 'noguide' ? ' · وافق تتبعت من غير دليل' : ''}${why ? ` · ملاحظته: ${why.slice(0, 200)}` : ''}`, { second: who0, direct: !!d.direct });
        return { ok: true, msg: '✅ التأكيد الأول اتسجل، وراحت لحد تاني يأكد قبل الدكتور' }; }
      if (d.two === 2) { try { await require('./cdisp').onClose(j, 'ok', u); } catch (e) { console.error('clean disp', e.message); } // v2.53 who was right when the two didn't agree
        learnStep('clean', 'ok', a, u, f); if (a === 'noguide' || (d.second && d.second.a === 'noguide')) run('UPDATE lfiles SET guide_id=NULL WHERE id=?', f.id);
        close(j, 'done', u.id, `التأكيد التاني: ${u.name} (الأول: ${(d.second || {}).name || '—'})` + (why ? ` · ملاحظة: ${why.slice(0, 300)}` : ''));
        await assign(one('SELECT * FROM lfiles WHERE id=?', f.id), d.direct ? { direct: true } : {}); return { ok: true, msg: '✅ اتأكدت من اتنين، واتبعتت للتوزيع على الدكتور' }; } }
    // v2.50 «⏳ محاضرات منتظرة الموافقة»: the batch follower's OK isn't the last look: the batch supervisor gets it after him (the supervisor's / the admin's OK sends it)
    if (['ok', 'noguide'].includes(a) && require('./svhold').needs(u, j.batch_id, true, {})) {
      learnStep('clean', 'ok', a, u, f); if (a === 'noguide') run('UPDATE lfiles SET guide_id=NULL WHERE id=?', f.id);
      close(j, 'done', u.id, `المتابع وافق${a === 'noguide' ? ' (من غير دليل)' : ''} · عند المشرف` + (why ? ` · السبب: ${why.slice(0, 300)}` : ''));
      const f2 = one('SELECT * FROM lfiles WHERE id=?', f.id), g2 = a === 'ok' && d.guide_id ? require('./guide').get(d.guide_id) : null;
      await approveStep(f2, g2, `👀 ${u.name} (متابع الدفعة) راجعها ووافق${a === 'noguide' ? ' تتبعت من غير دليل' : ''}`, { sup: true, direct: !!d.direct });
      return { ok: true, msg: '⏳ تمام، راحت للمشرف يوافق عليها قبل الدكتور' }; }
    if (a === 'ok') { learnStep('clean', 'ok', 'ok', u, f);
      close(j, 'done', u.id, 'اتوافق على النسخة النضيفة'); await assign(f, d.direct ? { direct: true } : {}); return { ok: true, msg: 'تمام، اتبعتت للتوزيع على الدكتور' }; }
    if (a === 'noguide') { learnStep('clean', 'ok', 'noguide', u, f); run('UPDATE lfiles SET guide_id=NULL WHERE id=?', f.id); close(j, 'done', u.id, 'الملف النضيف من غير دليل' + (why ? ` · السبب: ${why.slice(0, 300)}` : '')); await assign(one('SELECT * FROM lfiles WHERE id=?', f.id), d.direct ? { direct: true } : {}); return { ok: true, msg: 'الملف النضيف اتبعت للتوزيع من غير دليل' }; }
    if (a === 'orig') throw Object.assign(new Error('الملف الأصلي مابيتبعتش للدكتور خالص'), { status: 400 }); // v2.46.9 the original never goes to a doctor
    if (a === 'prob') return require('./cdisp').open(u, j, why || x.reason || x.note); // v2.53 «⚠️ مش نضيفة» (the second confirmation)
    if (a === 'skip') { if (d.two === 2) { try { await require('./cdisp').onClose(j, 'skip', u); } catch (e) { console.error('clean disp', e.message); } } close(j, 'skipped', u.id, 'المشرف هيتعامل'); return { ok: true, msg: 'تمام، سيبتهالك' }; }
  }
  if (j.kind === 'gbig') {
    if (u.role !== 'admin' && a === 'build') throw Object.assign(new Error('الأدمن بس اللي يوافق على تكلفة الملف الكبير'), { status: 403 });
    if (a === 'build') { close(j, 'done', u.id, 'اتوافق على الدليل'); guideStep(f, { bigOk: true }).catch(e => console.error('guide', e.message)); return { ok: true, msg: 'تمام، الدليل بيتعمل وهيوصلك للمراجعة' }; }
    if (a === 'skip') { close(j, 'done', u.id, 'من غير دليل' + (why ? ` · السبب: ${why.slice(0, 300)}` : '')); await approveStep(f, null, 'اتقرر يتبعت من غير دليل (ملف كبير)' + (why ? `: ${why.slice(0, 200)}` : '')); return { ok: true, msg: 'هيتبعت الملف النضيف من غير دليل' }; }
  }
  if (j.kind === 'docpick') { const did = Number(x.doctor_id); const du = did && one("SELECT id, name FROM users WHERE id=? AND role='doctor' AND active=1", did); if (!du) throw Object.assign(new Error('اختار الدكتور'), { status: 400 });
    run('UPDATE lfiles SET doc_ok=? WHERE id=?', du.id, f.id); close(j, 'done', u.id, `اتأكد: ${du.name}`); D.audit && D.audit(u.id, 'doctor_confirm', { lfile: f.id, doctor: du.id });
    learnDoctor(u, f, j, d, du.id);
    if (d.main && du.id !== d.main) { const cid = Number(run('INSERT INTO ld_changes(lfile_id,kind,from_id,to_id,reason,by_id,at,batch_id,subject_id) VALUES(?,?,?,?,?,?,?,?,?)', f.id, 'doctor', d.main, du.id, String(x.reason || '').slice(0, 500) || null, u.id, Date.now(), f.batch_id, sidOf(f)).lastInsertRowid); // v2.46 not the suggested doctor → why?
      if (!x.reason && u.tg_id) bot().askWhy(u.tg_id, cid, `✍️ ليه اخترت ${dr(du.name)} بدل ${dr(uname(d.main))} لـ«${f.title || ''}»؟ اكتب السبب في رسالة (الاقتراحات بتتعلم منه).`).catch(() => null); }
    const nf = one('SELECT * FROM lfiles WHERE id=?', f.id); if (nf.wait_doc) { await assign(nf); return { ok: true, msg: `${dr(du.name)} ✓ والملف جاهز، اتبعتله` }; }
    return { ok: true, msg: `${dr(du.name)} ✓ هيروحله الملف لوحده أول ما يجهز` }; }
  if (j.kind === 'assign') { const did = Number(x.doctor_id); if (!did) throw Object.assign(new Error('اختار الدكتور'), { status: 400 }); const r = await sendTo(f, did, { why: `بقرار ${u.name}` }); close(j, 'done', u.id, `اتبعتت لـ ${r.doctor}`); return { ok: true, msg: `اتبعتت لـ ${dr(r.doctor)}`, lecture_id: r.id }; }
  if (j.kind === 'qreview') {
    if (a === 'ok') { run('UPDATE lectures SET q_ok_at=COALESCE(q_ok_at,?), ok_by=COALESCE(ok_by,?) WHERE id=?', Date.now(), u.id, l.id); close(j, 'done', u.id, 'اتعتمد'); await tryUpload(one('SELECT * FROM lectures WHERE id=?', l.id)); return { ok: true, msg: 'ملف الأسئلة اتعتمد' }; }
    if (a === 'back') { const notes = String(x.note || (JSON.parse(l.ai_q || '{}').issues || []).join('\n')).slice(0, 1500);
      run('UPDATE lectures SET q_at=NULL, q_file=NULL, q_ok_at=NULL WHERE id=?', l.id); close(j, 'done', u.id, 'رجع للدكتور');
      const du = one('SELECT tg_id FROM users WHERE id=?', l.doctor_id); if (du && du.tg_id) await bot().send(du.tg_id, `📝 ملف أسئلة المحاضرة #${l.id} «${l.name}» محتاج تعديل:\n\n${notes}\n\nعدّله وابعته تاني هنا واختار «#${l.id}» 🙏`);
      return { ok: true, msg: 'رجع للدكتور بالملاحظات' }; }
  }
  if (j.kind === 'rev') {
    if (a === 'skip') { close(j, 'skipped', u.id); return { ok: true, msg: 'اتجاهلت' }; }
    if (a === 'send') { const did = Number(x.doctor_id || d.doctor_id); const A = require('./actions');
      const r = await A.createLecture(actor(j.batch_id), { batch_id: j.batch_id, doctor_id: did, type: 'revision', name: d.name, covers: d.covers, module_id: d.module_id, subject_id: d.subject_id, no_module: true, force: true }); // v2.46.11 several running modules → placed later from «📚 الموديولات»
      close(j, 'done', u.id, `اتبعتت #${r.id}`); return { ok: true, msg: `المراجعة اتبعتت لـ ${dr(r.doctor)}` }; }
  }
  if (j.kind === 'gap' && ['before', 'cancelled'].includes(a)) { markGap(u, j.batch_id, d.plan ? { plan_id: d.id } : { gkey: d.gkey || `${d.subject}|${d.num}` }, a, x.note || x.reason); close(j, 'done', u.id, a === 'before' ? 'اتشرحت قبل كده' : 'ملغية'); return { ok: true, msg: a === 'before' ? '♻️ اتسجلت: اتشرحت قبل كده' : '🚫 اتسجلت: ملغية' }; }
  if (j.kind === 'gap' || j.kind === 'subs') { close(j, a === 'skip' ? 'skipped' : 'done', u.id); return { ok: true, msg: 'تمام' }; }
  throw Object.assign(new Error('إجراء غير معروف'), { status: 400 });
}
async function askSure(chat, j, k, why) {
  let d = {}; try { d = JSON.parse(j.data || '{}'); } catch { /* */ } const t = d.title || '';
  const what = { so: `تبعت «${t}» للدكتور`, sx: `ترجّع «${t}» للي بعته بالسبب ده`, cl: `تبعت «${t}» للدكتور بالدليل`, gb: `تعمل الدليل لـ«${t}»`, cg: `تبعت «${t}» للدكتور من غير الدليل`, co: `تبعت الملف الأصلي لـ«${t}» من غير التنضيف والدليل`, gn: `تبعت «${t}» من غير دليل`, fx: `ترفض الطلب «${(d.d || {}).name || ''}»`, fo: `توافق على «${(d.d || {}).name || ''}» وتبعتها للدكتور`, cp: `تقول إن «${t}» مش نضيفة` }[k];
  const sc = ['so', 'fo', 'cl', 'cg'].includes(k) ? require('./svhold').scanWarn(d.scan) : ''; // v2.50 what the check found, once more before it goes
  return bot().send(chat, `⚠️ متأكد إنك عايز ${what}؟${why ? `\nالسبب: ${why}` : ''}${sc ? `\n\n${sc}` : ''}`, { reply_markup: { inline_keyboard: [[{ text: k === 'fx' ? '✅ أيوه، ارفض' : k === 'sx' ? '✅ أيوه، رجّعه' : k === 'cp' ? '✅ أيوه، سجّلها' : '✅ أيوه، ابعت', callback_data: `ac:y:${j.id}:${k}` }, { text: '↩️ لأ', callback_data: `ac:n:${j.id}` }]] } });
}
// the reason typed in the bot → kept on the decision, then «متأكد؟»
async function sendWhy(chat, jid, k, text) { const j = one('SELECT * FROM ac_jobs WHERE id=?', jid); if (!j || j.status !== 'pending') return bot().send(chat, 'القرار ده اتاخد قبل كده.');
  let d = {}; try { d = JSON.parse(j.data || '{}'); } catch { /* */ } d.pend_why = { ...(d.pend_why || {}), [k]: String(text).slice(0, 300) }; run('UPDATE ac_jobs SET data=? WHERE id=?', JSON.stringify(d), j.id); return askSure(chat, j, k, String(text).slice(0, 300)); }
async function onTeamCb(q, u) {
  const [, k, id, did, force] = String(q.data).split(':'), j = one('SELECT * FROM ac_jobs WHERE id=?', Number(id));
  if (k === 'lm') { const j0 = one('SELECT * FROM ac_jobs WHERE id=?', Number(id)); if (!j0 || j0.status !== 'pending') return bot().answer(q, 'الملف ده اتبعت خلاص'); await bot().answer(q); return bot().askMissed(q.message.chat.id, j0.id); } // v2.46
  // v2.46.5 sending to the doctor asks «متأكد؟» first; without the guide (or the original / a big file without a guide) the reason comes first
  const SEND = { cl: 'بالدليل', gb: 'عمل الدليل', cg: 'من غير دليل', gn: 'من غير دليل', fo: 'للدكتور', so: 'للدكتور' }, WHY = ['cg', 'gn'];
  if (k === 'co') { await bot().answer(q, 'الملف الأصلي مابيتبعتش للدكتور خالص'); return bot().editKeyboard(q, []).catch(() => null); } // v2.46.9 the original file never goes to a doctor (old buttons)
  if (k === 'ak' || k === 'ap') { try { const r = k === 'ak' ? autoCheck(u, Number(id)) : await autoProblem(u, Number(id), ''); await bot().answer(q, r.msg); await bot().editKeyboard(q, []).catch(() => null); } catch (e) { await bot().answer(q, e.message); } return; } // v2.46.6
  if (k === 'mp') { try { const MD = require('./modules'); MD.placeLecture(u, Number(id), Number(did)); const m = one('SELECT name FROM modules WHERE id=?', Number(did)) || {}; await bot().answer(q, `✅ اتحطت في «${m.name || ''}»`); await bot().editKeyboard(q, []).catch(() => null); } catch (e) { await bot().answer(q, e.message); } return; } // v2.46.14 a lecture with no module: the follower picks
  if (k === 'dk') { try { const r = dupOk(u, Number(id)); await bot().answer(q, r.msg); await bot().editKeyboard(q, []).catch(() => null); } catch (e) { await bot().answer(q, e.message); } return; } // v2.46.12 a file closed by itself: «تمام، مقفول»
  if (k === 'n') { await bot().answer(q, 'تمام'); await bot().editKeyboard(q, []).catch(() => null); return bot().send(q.message.chat.id, '↩️ تمام، ماتبعتش حاجة. القرار لسه مستنيك.'); }
  if (SEND[k] && !q.confirmed) { if (!j || j.status !== 'pending') return bot().answer(q, 'القرار ده اتاخد قبل كده'); if (!canDecide(u, j)) return bot().answer(q, 'مش مسموح'); await bot().answer(q);
    if (WHY.includes(k)) return bot().askSendWhy(q.message.chat.id, j.id, k, `✍️ ليه هتتبعت ${SEND[k]}؟ اكتب السبب في رسالة.`);
    return askSure(q.message.chat.id, j, k, ''); }
  if (k === 'y') { if (!j || j.status !== 'pending') return bot().answer(q, 'القرار ده اتاخد قبل كده'); let d0 = {}; try { d0 = JSON.parse(j.data || '{}'); } catch { /* */ }
    return onTeamCb({ ...q, data: `ac:${did}:${id}`, confirmed: true, reason: (d0.pend_why || {})[did] || '' }, u); }
  if (k === 'gq' || k === 'gc') { if (!j || j.status !== 'pending') return bot().answer(q, 'القرار ده اتاخد قبل كده'); if (!canDecide(u, j)) return bot().answer(q, 'مش مسموح'); await bot().answer(q); return bot().askGapNote(q.message.chat.id, j.id, k === 'gq' ? 'before' : 'cancelled'); } // v2.46.7
  if (k === 'fp') { if (!j || j.status !== 'pending') return bot().answer(q, 'القرار ده اتاخد قبل كده'); if (!canDecide(u, j)) return bot().answer(q, 'مش مسموح'); await bot().answer(q); return bot().askPrice(q.message.chat.id, j.id); } // v2.46.7
  if (k === 'sx' && !q.reason) { if (!j || j.status !== 'pending') return bot().answer(q, 'القرار ده اتاخد قبل كده'); if (!canDecide(u, j)) return bot().answer(q, 'مش مسموح'); await bot().answer(q); return bot().askSendWhy(q.message.chat.id, j.id, 'sx', '✍️ إيه المشكلة في الملف؟ اكتبها في رسالة (هتوصل للي بعته علشان يعدّله).'); } // v2.50
  if (k === 'cp' && !q.reason) { if (!j || j.status !== 'pending') return bot().answer(q, 'القرار ده اتاخد قبل كده'); if (!canDecide(u, j)) return bot().answer(q, 'مش مسموح'); await bot().answer(q); return bot().askSendWhy(q.message.chat.id, j.id, 'cp', '✍️ إيه اللي مش نضيف؟ اكتب رقم الصفحة والمشكلة في رسالة.'); } // v2.53
  if (k === 'dw') { try { const r = require('./cdisp').judge(u, Number(id), Number(did)); await bot().answer(q, '✓'); await bot().editKeyboard(q, []).catch(() => null); return bot().send(q.message.chat.id, `✓ ${r.msg}`); } catch (e) { return bot().answer(q, e.message); } } // v2.53 «مين صح؟»
  if (k === 'fx' && !q.reason) { if (!j || j.status !== 'pending') return bot().answer(q, 'القرار ده اتاخد قبل كده'); await bot().answer(q); return bot().askSendWhy(q.message.chat.id, j.id, 'fx', '✍️ ليه رفضت؟ اكتب السبب في رسالة (هيوصل للي طلبها).'); }
  const map = { so: ['ok'], sx: ['back'], fo: ['ok'], fx: ['no'], cs: ['same'], ce: ['extract'], cf: ['full'], cn: ['nxcopy'], cm: ['moved'], cl: ['ok'], co: ['orig'], ga: ['ok'], gx: ['no'], cg: ['noguide'], gb: ['build'], gn: ['skip'], os: ['reuse'], on: ['new'], xs: ['show', { i: Number(did) }], xm: ['self'], xa: ['again'], pg: ['go'], pc: ['cancel'], ps: ['same'], cx: ['skip'], ms: ['same'], mn: ['new'], a: ['pick', { doctor_id: Number(did), force: !!force }], dp: ['pick', { doctor_id: Number(did) }], qo: ['ok'], qb: ['back'], rs: ['send'], rx: ['skip'], gx: ['skip'], cp: ['prob'] }[k];
  if (!map) return bot().answer(q);
  try { const r = await decide(u, j, map[0], { ...(map[1] || {}), via: 'tg', ...(q.reason ? { reason: q.reason } : {}), ...(q.confirmed ? { sure: true } : {}) }); await bot().answer(q, '✓'); await bot().editKeyboard(q, []); return bot().send(q.message.chat.id, `✓ ${r.msg}`); }
  catch (e) { return bot().answer(q, e.message); }
}


/* ---------------- v2.46.7 «📝 طلب من غير ملف»: a revision / solving questions / re-recording has no lecture file → the supervisor approves (and may change the price) before it goes to the doctor ---------------- */
const NOFILE = { revision: '📚 مراجعة', solve: '❓ حل أسئلة', redo: '🔁 إعادة تسجيل' };
const isBoss = (u, bid) => u.role === 'admin' || (u.role === 'supervisor' && (batch(bid) || {}).supervisor_id === u.id);
function nofileText(d, who) { const b = batch(d.batch_id) || {}, doc = one('SELECT name FROM users WHERE id=?', d.doctor_id) || {}, sub = d.subject_id ? (one('SELECT name FROM subjects WHERE id=?', d.subject_id) || {}).name : null, nf = (d.rq_files || []).length;
  return `${d.req === 'revision' ? '📚 طلب مراجعة' : `📝 طلب من غير ملف: ${NOFILE[d.req] || d.req}`}${who ? `\nمن: ${who}` : ''}\nالدفعة: ${b.code || ''}${sub ? `\nالمادة: ${sub}` : ''}\nالدكتور: ${dr(doc.name || '')}\nالاسم: ${d.name}\nالسعر: ${d.price} جنيه (محاضرة واحدة)${nf ? `\n📎 ${nf} ${nf === 1 ? 'ملف' : 'ملفات'} معاها` : ''}${d.doc_note ? `\n📝 للدكتور: ${String(d.doc_note).slice(0, 600)}` : ''}`; }
async function nofileRequest(u, d) {
  ensure(); if (!NOFILE[d.req]) throw Object.assign(new Error('اختار نوع الطلب'), { status: 400 });
  if (!(Number(d.price) >= 0) || d.price === '' || d.price == null) throw Object.assign(new Error('اكتب السعر'), { status: 400 });
  const body = { ...d, kind: d.kind || 'new', price: Number(d.price), price_reason: d.req === 'revision' ? 'طلب مراجعة' : `طلب من غير ملف (${NOFILE[d.req].replace(/^\S+ /, '')})` };
  if (d.req === 'revision') { body.type = 'revision'; body.review_req = 1; } // v2.46.24 «📚 طلب مراجعة»: a revision, with its files (any number) and a note, one lecture at one price
  if (isBoss(u, d.batch_id)) { const r = await require('./actions').createLecture(u, { no_module: true, ...body }, {}); return { direct: true, ...r }; } // the one who approves doesn't ask himself
  // v2.50 the supervisor gets the files themselves (not only their count) + what the check found, and the first look is timed (half an hour → the other supervisors too)
  let sc = null; if ((body.rq_files || []).length) { try { sc = await require('./svhold').scanList((body.rq_files || []).map(x => ({ ...x }))); } catch (e) { console.error('scan', e.message); } }
  const j = job('nofile', d.batch_id, { d: body, by: u.id, ...(sc ? { scan: sc } : {}), asked_at: Date.now() });
  await nofileAsk(j, JSON.parse(j.data || '{}'), deciders(d.batch_id), '');
  return { pending: true, job_id: j.id };
}
const nofileKb = j => ({ inline_keyboard: [[{ text: '✅ وافق وابعتها', callback_data: `ac:fo:${j.id}` }], [{ text: '💰 عدّل السعر', callback_data: `ac:fp:${j.id}` }, { text: '❌ ارفض', callback_data: `ac:fx:${j.id}` }]] });
async function nofileAsk(j, d, to, head) { const body = d.d || {}, fs = require('node:fs'), SV = require('./svhold'), fl = body.rq_files || [];
  const text = `${head ? head + '\n\n' : ''}${nofileText(body, uname(d.by))}${d.scan && d.scan.ok ? '\n' + SV.scanLine(d.scan) : ''}${fl.length ? '\n\nالملفات فوق 👆 افتحها وبصّ عليها قبل ما توافق.' : ''}\n\nتوافق؟`;
  for (const u of to) { if (!u || !u.tg_id) continue;
    for (const [i, x] of fl.entries()) { try { if (x.path && fs.existsSync(x.path)) await bot().sendFile('sendDocument', 'document', u.tg_id, fs.readFileSync(x.path), x.name || 'file', `📎 ${fl.length > 1 ? `ملف ${i + 1} من ${fl.length}` : 'الملف'}: «${body.name || ''}»`, x.mime || 'application/octet-stream').catch(() => null); } catch { /* the dashboard has it */ } }
    await bot().send(u.tg_id, text, { reply_markup: nofileKb(j) }).catch(() => null); } }
async function nofileDecide(u, j, a, x, d) {
  const by = d.by ? one('SELECT * FROM users WHERE id=? AND active=1', d.by) : null, body = { ...d.d, force: 1 }, tellBy = t => by && by.tg_id ? bot().send(by.tg_id, t).catch(() => null) : null;
  if (a === 'no') { for (const fl of (d.d && d.d.rq_files) || []) { try { require('node:fs').rmSync(fl.path, { force: true }); } catch { /* */ } } close(j, 'done', u.id, 'اترفض' + (x.reason ? ` · ${String(x.reason).slice(0, 300)}` : '')); await tellBy(`❌ ${u.name} رفض الطلب «${body.name}»${x.reason ? `\nالسبب: ${x.reason}` : ''}`); return { ok: true, msg: 'اترفض' }; }
  if (a === 'price') { const p = Number(x.price); if (!(p >= 0) || x.price == null) throw Object.assign(new Error('اكتب السعر رقم'), { status: 400 }); body.price = p; body.price_reason = `${body.price_reason || ''} · السعر عدّله ${u.name}`; a = 'ok'; x = { ...x, priced: true }; }
  if (a !== 'ok') throw Object.assign(new Error('مش معروف'), { status: 400 });
  if (a === 'ok' && !x.priced) require('./svhold').needSure(d.scan, x); // v2.50 the check found something written in the files: «متأكد؟» first
  const maker = by && ['admin', 'supervisor', 'coordinator'].includes(by.role) ? by : u, r = await require('./actions').createLecture(maker, { no_module: true, ...body, sv_ok: u.id, sv_at: d.asked_at || j.created_at }, {}); // v2.50 this approval is the supervisor's look
  close(j, 'done', u.id, `اتوافق واتبعتت #${r.id}${body.price !== d.d.price ? ` · السعر ${body.price}` : ''}`); await tellBy(`✅ ${u.name} وافق على «${body.name}»${body.price !== d.d.price ? ` بسعر ${body.price}` : ''}، واتبعتت لـ ${dr(r.doctor)} #${r.id}`);
  // v2.46.21 the place on Nerdio goes with the approval: the one asked for is kept, and the one approving sees it and can change it (Telegram: right away; the dashboard opens it)
  const NP = require('./nxplace'); let place = null; if (body.nx_section) { try { place = (await NP.choose(maker, 'L' + r.id, String(body.nx_section))).place; } catch { /* the usual place */ } }
  if (x.via === 'tg' && u.tg_id) await NP.tgStart(u, 'L' + r.id).catch(() => null);
  return { ok: true, msg: `اتبعتت لـ ${dr(r.doctor)} #${r.id}`, lecture_id: r.id, nx_place: place, ask_place: x.via !== 'tg' };
}

/* ---------------- v2.46.5 «مش متغيرة عن السنة اللي فاتت» → its explanation (already on Nerdio, hidden in this year's course) is shown ---------------- */
const nxBase = s => String(s || '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ').replace(/^[^:\n]{1,40}:\s*/, '').replace(/\b(notes?|mcqs?|pdf|video|summary|ملخص|نوتس)\b/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase().split(' ').map(w => w.length > 5 ? w.replace(/(ations?|ing|ed|es|e|s)$/, '') : w.length > 4 ? w.replace(/s$/, '') : w).join(' '); // «examine / Examination», «pulses / pulse»
function nxState(f) { try { return f && f.nx_show ? JSON.parse(f.nx_show) : null; } catch { return null; } }
function setNx(fid, st) { run('UPDATE lfiles SET nx_show=? WHERE id=?', st ? JSON.stringify(st) : null, fid); }
function oldTitleOf(f, res) { try { const o = (res && res.old || []).find(x => x.content >= ((res.th || {}).review || 75)); if (o) return o.title; } catch { /* */ } try { const oc = one('SELECT * FROM old_cmp WHERE ref=?', 'f' + f.id); if (oc && oc.old_id) { const it = one('SELECT title FROM old_items WHERE id=?', oc.old_id); if (it) return it.title; } } catch { /* */ } return null; }
// the hidden items of this year's course (same module) that could be this lecture: a video with its notes / MCQ go together
function nxCands(f) {
  if (!f || !f.module_id) return { list: [], old: null }; let rows = [];
  try { rows = all("SELECT content_id, title, kind, section, section_id, hidden FROM nx_contents WHERE module_id=? AND kind IN ('VIDEO','PDF')", f.module_id); } catch { return { list: [], old: null }; } // v2.46.24 hidden AND shown: the lecture is found either way
  let res = null; try { res = require('./docindex').result('f' + f.id); } catch { /* */ }
  const old = oldTitleOf(f, res), LD = require('./leaders'), g = new Map();
  for (const r of rows) { const k = (r.section_id || r.section || '') + '|' + nxBase(r.title); if (!g.has(k)) g.set(k, { title: r.title, section: r.section, ids: [], hid: [], video: false, hidden: true }); const x = g.get(k); x.ids.push(r.content_id); if (r.hidden) x.hid.push(r.content_id); if (r.kind === 'VIDEO') { x.video = true; x.title = r.title; x.hidden = !!r.hidden; } }
  const tr = new Map(); for (const v of (res && res.nerdio) || []) if (v.content != null && v.content_id) tr.set(v.content_id, v.content);
  const names = [f.title, f.clean_title, old].filter(Boolean), subj = f.subject_name || (f.subject_id ? (one('SELECT name FROM subjects WHERE id=?', f.subject_id) || {}).name : null);
  const list = [...g.values()].map(x => { const tx = Math.max(0, ...x.ids.map(id => tr.get(id) || 0)), nm = Math.max(0, ...names.map(n => LD.similarity(nxBase(n), nxBase(x.title)))), so = !subj || !x.section || LD.similarity(subj, x.section) >= 0.6;
    return { ...x, tx, so, name: Math.round(nm * 100), score: Math.max(tx / 100, nm * (so ? 1 : 0.9)) }; }).filter(x => x.video && (x.score >= 0.25 || x.tx >= 50)).sort((a, b) => b.score - a.score).slice(0, 4);
  return { list, old, th: (res && res.th) || { same: 90 } };
}
// shown for sure only when it's clear (its video says the same, or the name is clearly it and nothing else is close); otherwise the follower / the supervisor picks
const nxSure = c => { const [a, b] = c.list; if (!a) return null; if (a.tx >= (c.th.same || 90)) return a; return a.so && a.name >= 90 && (!b || a.score - b.score >= 0.25) ? a : null; }; // a lab and a lecture with close names are never guessed
async function nxUnhide(ids) { const NE = require('./nerdio'); const bad = []; for (const id of ids) { try { await NE.unhide(id); } catch (e) { bad.push(e.message); } } if (bad.length === ids.length) throw new Error(bad[0] || 'مقدرتش أظهرها'); return bad.length; }
const nxWho = bid => [...followers(bid), ...deciders(bid)].filter((u, i, a) => a.findIndex(x => String(x.tg_id) === String(u.tg_id)) === i);
// v2.46.19 what «مش متغيرة عن السنة اللي فاتت» rests on: who said it, and what the file was compared with (so it can be found and checked)
function nxBasis(f, by) {
  let res = null; try { res = require('./docindex').result('f' + f.id); } catch { /* */ }
  const o = ((res && res.old) || []).slice().sort((a, b) => (b.content || 0) - (a.content || 0))[0] || null;
  const v = ((res && res.nerdio) || []).filter(x => x && x.title).sort((a, b) => (b.content || 0) - (a.content || 0) || (b.name || 0) - (a.name || 0))[0] || null;
  let who = null; if (by) who = by.ac ? 'المنصة لوحدها (المقارنة)' : by.name || uname(by.id); else if (f.closed_by) who = uname(f.closed_by);
  const old = o ? { title: o.title, pct: o.content || 0, ref: o.ref || null } : (() => { const t = oldTitleOf(f, res); return t ? { title: t, pct: null, ref: null } : null; })();
  const nx = v ? { title: require('./nerdiomcp').cleanName(v.title), pct: v.content != null ? v.content : null, hidden: !!v.hidden, section: v.section || null } : null;
  return { who, old, nx, none: !old && !nx };
}
const basisTxt = b => b ? [b.who ? `👤 قال إنها مش متغيرة: ${b.who}` : null, b.old ? `🗃 اتقارنت بملف السنة اللي فاتت: «${b.old.title}»${b.old.pct != null ? ` (${b.old.pct}%)` : ''}` : null,
  b.nx ? `🎬 أقرب فيديو على نيرديو: «${b.nx.title}»${b.nx.section ? ` · ${b.nx.section}` : ''}${b.nx.pct != null ? ` (${b.nx.pct}%)` : ''} · ${b.nx.hidden ? 'مخفي' : 'ظاهر'}` : null,
  b.none ? '⚠️ المنصة ما لقتش ملف سنة فاتت ولا فيديو شبهها: اتأكد إنها فعلًا مش متغيرة' : null].filter(Boolean).join('\n') : '';
// v2.46.19 the lecture is already VISIBLE on this year's course (its video says the same, or the same name in the same subject) → nothing to show
function nxVisible(f) {
  if (!f || !f.module_id) return null; let rows = []; try { rows = all("SELECT content_id, title, section FROM nx_contents WHERE module_id=? AND hidden=0 AND kind='VIDEO'", f.module_id); } catch { return null; }
  let res = null; try { res = require('./docindex').result('f' + f.id); } catch { /* */ } const th = ((res && res.th) || {}).same || 90, tr = new Map(); for (const v of (res && res.nerdio) || []) if (v.content != null && v.content_id) tr.set(v.content_id, v.content);
  const LD = require('./leaders'), names = [f.title, f.clean_title].filter(Boolean), subj = f.subject_name || (f.subject_id ? (one('SELECT name FROM subjects WHERE id=?', f.subject_id) || {}).name : null);
  for (const r of rows) { if ((tr.get(r.content_id) || 0) >= th) return r;
    const so = subj && r.section && LD.similarity(subj, r.section) >= 0.6, nm = Math.max(0, ...names.map(n => LD.similarity(nxBase(n), nxBase(r.title)))); if (so && nm >= 0.92) return r; }
  return null;
}
// v2.46.19 the same lecture went to a doctor (or was explained) after all, from another copy of the file → the «show it» card has nothing left to do
function nxStaleOf(f) {
  const norm = t => nxBase(require('./clean').cleanTitle(String(t || ''))).toLowerCase(), me = norm(f.title), LD = require('./leaders');
  for (const x of all("SELECT * FROM lfiles WHERE batch_id=? AND id<>? AND status IN ('doctor','done') AND COALESCE(received_at,0)>=?", f.batch_id, f.id, (f.received_at || 0) - 30 * 864e5)) {
    if (x.module_id && f.module_id && x.module_id !== f.module_id) continue;
    if (me && me.length >= 4 && norm(x.title) === me) return x;
    try { const c = LD.cmpOf(x); if (c && c.dup && c.dup.file_id === f.id) return x; } catch { /* */ }
    if (x.dup_of === f.id) return x;
  }
  for (const d of all("SELECT * FROM lfiles WHERE dup_of=? AND status='dup'", f.id)) { const x = one("SELECT * FROM lfiles WHERE id<>? AND batch_id=? AND status IN ('doctor','done') AND (dup_of=? OR id IN (SELECT dup_of FROM lfiles WHERE id=?))", f.id, f.batch_id, d.id, d.id); if (x) return x; }
  return null;
}
const NX_STALE_AT = new Map();
async function nxStaleTick(force) { const k = D.aid(); if (!force && Date.now() - (NX_STALE_AT.get(k) || 0) < 10 * 60e3) return; NX_STALE_AT.set(k, Date.now()); // every 10 minutes
  for (const j of all("SELECT * FROM ac_jobs WHERE kind='nxshow' AND status='pending' ORDER BY id LIMIT 30")) {
    const f = j.lfile_id ? one('SELECT * FROM lfiles WHERE id=?', j.lfile_id) : null; if (!f) continue;
    const x = nxStaleOf(f), v = x ? null : nxVisible(f); if (!x && !v) continue;
    const why = x ? `اتقفلت لوحدها: نفس المحاضرة ${x.status === 'done' ? 'اتشرحت' : 'اتبعتت للدكتور'} من نسخة تانية (ملف ${x.id})` : `اتقفلت لوحدها: ظاهرة بالفعل على نيرديو «${require('./nerdiomcp').cleanName(v.title)}»`;
    setNx(f.id, { state: 'done', auto: true, at: Date.now(), ...(x ? { stale: x.id } : { visible: true, title: v.title }) }); close(j, 'done', null, why);
  }
}
async function nxShowStart(fid, by) {
  ensure(); const f = one('SELECT * FROM lfiles WHERE id=?', fid); if (!f || f.status !== 'reused' || nxState(f)) return null;
  const b = batch(f.batch_id), title = require('./clean').cleanTitle(f.title || f.file_name || ''), m = f.module_id ? one('SELECT id, name, nerdio_course_id, nerdio_ok FROM modules WHERE id=?', f.module_id) : null;
  if (m && m.nerdio_course_id && m.nerdio_ok) await require('./oldyear').syncNerdio(m.id).catch(e => console.error('nx sync', e.message));
  { const vis = nxVisible(f); if (vis) { setNx(f.id, { state: 'done', auto: true, visible: true, at: Date.now(), title: vis.title }); // v2.46.19 already shown: nothing to ask
    const bt = basisTxt(nxBasis(f, by)); for (const u of nxWho(f.batch_id)) await bot().send(u.tg_id, `👁 دفعة ${b ? b.code : ''} · الملف ${f.id}\n«${title}» مش متغيرة عن السنة اللي فاتت، وشرحها ظاهر بالفعل على نيرديو: «${require('./nerdiomcp').cleanName(vis.title)}»${vis.section ? ` · ${vis.section}` : ''}.${bt ? `\n${bt}` : ''}\nمفيش حاجة مطلوبة.`).catch(() => null);
    return { auto: true, visible: true, title: vis.title }; } }
  const basis = nxBasis(f, by), c = nxCands(f), sure = nxSure(c), oldTxt = basisTxt(basis) ? `\n${basisTxt(basis)}` : c.old ? `\n🗃 ملف السنة اللي فاتت: «${c.old}»` : '', head = `👁 ظهّر الشرح على نيرديو · دفعة ${b ? b.code : ''} · الملف ${f.id}${whoSent(f) ? ` · 📤 ${whoSent(f)}` : ''}\n«${title}» مش متغيرة عن السنة اللي فاتت، فمش هتتشرح تاني.${oldTxt}${m ? `\n📚 المديول: ${m.name}` : ''}`;
  if (sure && !sure.hidden) { if ((sure.hid || []).length) await nxUnhide(sure.hid).catch(e => console.error('nx unhide files', e.message)); setNx(f.id, { state: 'done', auto: true, visible: true, at: Date.now(), title: sure.title }); // v2.46.24 found SHOWN already: nothing to do (its hidden notes, if any, are shown too)
    const j = job('nxshow', f.batch_id, { title, old: c.old, basis, done: sure.title, auto: true, visible: true }, { lfile_id: f.id, key: `nxshow:${f.id}` }); if (j) close(j, 'done', null, `ظاهرة بالفعل على نيرديو: «${sure.title}»`);
    for (const u of nxWho(f.batch_id)) await bot().send(u.tg_id, `${head}\n\n👁 شرحها ظاهر بالفعل على نيرديو: «${sure.title}»${sure.section ? ` · ${sure.section}` : ''}. مفيش حاجة مطلوبة منك.`).catch(() => null);
    return { auto: true, visible: true, title: sure.title }; }
  let failed = null;
  if (sure) { try { await nxUnhide(sure.hid.length ? sure.hid : sure.ids); setNx(f.id, { state: 'done', auto: true, by: by ? by.id || null : null, at: Date.now(), title: sure.title, ids: sure.hid.length ? sure.hid : sure.ids });
      const j = job('nxshow', f.batch_id, { title, old: c.old, basis, done: sure.title, auto: true }, { lfile_id: f.id, key: `nxshow:${f.id}` }); if (j) close(j, 'done', null, `اتعملها إظهار تلقائي: «${sure.title}»`);
      for (const u of nxWho(f.batch_id)) await bot().send(u.tg_id, `${head}\n\n✅ اتعملها إظهار تلقائي على نيرديو: «${sure.title}»${sure.ids.length > 1 ? ` (الفيديو + ${sure.ids.length - 1} ملف معاه)` : ''}.`, j ? { reply_markup: { inline_keyboard: [[{ text: '🆕 لأ، محتاجة شرح جديد', callback_data: `ac:xa:${j.id}` }]] } } : {}).catch(() => null);
      return { auto: true, title: sure.title }; } catch (e) { console.error('nx unhide', e.message); failed = e.message; } }
  const j = job('nxshow', f.batch_id, { title, old: c.old, basis, failed, cands: c.list.map(x => ({ title: x.title, section: x.section, ids: x.hid && x.hid.length ? x.hid : x.ids, hidden: !!x.hidden, pct: x.tx >= 50 ? x.tx : x.name, how: x.tx >= 50 ? 'الكلام' : 'الاسم' })), nx: !!(m && m.nerdio_course_id && m.nerdio_ok) }, { lfile_id: f.id, key: `nxshow:${f.id}` });
  if (!j) return null; setNx(f.id, { state: 'pending', job: j.id, at: Date.now() });
  const rows = c.list.map((x, i) => [{ text: `${x.hidden ? '👁 المنصة تظهرها' : '✅ هي دي (ظاهرة)'}: ${String(x.title).slice(0, 36)}${x.section ? ` · ${String(x.section).slice(0, 12)}` : ''}`, callback_data: `ac:xs:${j.id}:${i}` }]);
  rows.push([{ text: '✅ ظهّرته بنفسي', callback_data: `ac:xm:${j.id}` }], [{ text: '🆕 لأ، محتاجة شرح جديد', callback_data: `ac:xa:${j.id}` }]);
  const body = (failed ? `\n\n⚠️ حاولت أظهرها لوحدي ومقدرتش (${String(failed).slice(0, 120)}): ادخل نيرديو وأظهرها بنفسك، ودوس «✅ ظهّرته بنفسي».` : '') + (c.list.length ? `\n\nاللي على نيرديو وشكله هو (اختار):\n${c.list.map((x, i) => `${i + 1}. «${x.title}»${x.section ? ` · ${x.section}` : ''} · ${x.hidden ? '🙈 لسه مخفية (المنصة هتظهرها لو اخترتها)' : '👁 ظاهرة بالفعل'} · شبهها ${x.tx >= 50 ? `بالكلام ${x.tx}%` : `بالاسم ${x.name}%`}`).join('\n')}\n\nلو مش أي واحدة فيهم: ادخل نيرديو وأظهرها بنفسك ودوس «✅ ظهّرته بنفسي».` : m && m.nerdio_course_id && m.nerdio_ok ? '\n\nمالقيتهاش في كورس السنة دي (لا ظاهرة ولا مخفية): ادخل نيرديو وأظهرها بنفسك، ودوس «✅ ظهّرته بنفسي».' : '\n\nالمديول لسه مش مربوط بكورس على نيرديو، ظهّره بنفسك واضغط «ظهّرته بنفسي».');
  for (const u of nxWho(f.batch_id)) await bot().send(u.tg_id, (head + body).slice(0, 3900), { reply_markup: { inline_keyboard: rows } }).catch(() => null);
  return { auto: false, job: j.id };
}
async function nxDecide(u, j, a, x, f, d) {
  if (a === 'show') { const c = (d.cands || [])[Number(x.i)]; if (!c) throw Object.assign(new Error('اختار الفيديو'), { status: 400 });
    if (c.hidden === false) { setNx(f.id, { state: 'done', by: u.id, at: Date.now(), title: c.title, visible: true }); close(j, 'done', u.id, `ظاهرة بالفعل: «${c.title}»`); return { ok: true, msg: `تمام ✓ «${c.title}» ظاهرة بالفعل على نيرديو` }; } // v2.46.24 shown already
    await nxUnhide(c.ids).catch(e => { throw Object.assign(new Error(`مقدرتش أظهرها على نيرديو (${e.message})، ظهّرها بإيدك واضغط «ظهّرته بنفسي»`), { status: 400 }); });
    setNx(f.id, { state: 'done', by: u.id, at: Date.now(), title: c.title, ids: c.ids }); close(j, 'done', u.id, `اتعملها إظهار: «${c.title}»`); return { ok: true, msg: `اتعملها إظهار على نيرديو: «${c.title}» 👁` }; }
  if (a === 'self') { setNx(f.id, { state: 'done', by: u.id, at: Date.now(), self: true }); close(j, 'done', u.id, 'ظهّرها بنفسه'); return { ok: true, msg: 'تمام، اتسجلت إنها ظاهرة على نيرديو ✓' }; }
  if (a === 'again') { const st = nxState(f); if (st && st.state === 'done' && st.ids && !st.self) { for (const id of st.ids) await require('./nerdio').hide(id).catch(() => null); }
    run("UPDATE lfiles SET status='new', closed_at=NULL, closed_by=NULL, nx_show=NULL WHERE id=?", f.id); close(j, 'done', u.id, 'محتاجة شرح جديد'); await onFile(one('SELECT * FROM lfiles WHERE id=?', f.id), { pre: true, old: true, cmpDone: true }); return { ok: true, msg: 'تمام، رجعت تتشرح من جديد' }; }
  throw Object.assign(new Error('اختار'), { status: 400 });
}

/* ---------------- 2. the doctor delivers → AI review ---------------- */
async function download(fileId) { const url = await bot().getFileUrl(fileId); if (!url) return null; try { const r = await fetch(url, { signal: AbortSignal.timeout(60e3) }); return r.ok ? Buffer.from(await r.arrayBuffer()) : null; } catch { return null; } }
function docText(buf) { // .docx / .pptx → plain text
  try { const z = require('./xlsx').unzip(buf), parts = Object.keys(z).filter(n => /^word\/document\.xml$|^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => (parseInt(a.replace(/\D+/g, '')) || 0) - (parseInt(b.replace(/\D+/g, '')) || 0));
    return parts.map(n => z[n]().toString('utf8').replace(/<\/(w:p|a:p)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')).join('\n\n').slice(0, 120000); } catch { return null; }
}
function contentBlocks(buf) {
  if (!buf) return null;
  if (buf.slice(0, 4).toString() === '%PDF') return [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: buf.toString('base64') } }];
  if (buf[0] === 0x89 && buf.slice(1, 4).toString() === 'PNG') return [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: buf.toString('base64') } }];
  if (buf[0] === 0xff && buf[1] === 0xd8) return [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: buf.toString('base64') } }];
  if (buf.slice(0, 2).toString() === 'PK') { const t = docText(buf); if (t) return [{ type: 'text', text: 'محتوى الملف:\n' + t }]; }
  const t = buf.toString('utf8'); return /[؀-ۿa-zA-Z]{20}/.test(t) ? [{ type: 'text', text: 'محتوى الملف:\n' + t.slice(0, 120000) }] : null;
}
const parseJson = t => { try { const m = /\{[\s\S]*\}/.exec(t || ''); return m ? JSON.parse(m[0]) : null; } catch { return null; } };
async function reviewQ(l) {
  ensure(); const CL = require('./claude'); if (!CL.enabled() || !l.q_file) return null;
  const buf = await download(l.q_file);
  if (!buf) return { ok: false, issues: ['مقدرتش أنزّل الملف (يمكن حجمه أكبر من 20 ميجا). محتاج مراجعة بإيدك.'], manual: true };
  const blocks = contentBlocks(buf); if (!blocks) return { ok: false, issues: ['نوع الملف ده مش بعرف أقراه. محتاج مراجعة بإيدك.'], manual: true };
  const sys = 'إنت مراجع جودة في أكاديمية بتشرح محاضرات طب. بتراجع ملف أسئلة بعته دكتور. ردّك JSON بس من غير أي كلام تاني.';
  const ask = `المحاضرة: «${l.name}»\n\nالقواعد اللازم تتطبق:\n${cfg().rules}\n\nراجع الملف المرفق على القواعد دي. لو فيه أي مخالفة واضحة اكتبها بالتحديد (رقم السؤال أو المكان). متعتبرش حاجة مخالفة لو مش متأكد.\nالرد بالشكل ده بالظبط:\n{"ok": true أو false, "issues": ["ملاحظة 1", "ملاحظة 2"], "count": عدد الأسئلة, "summary": "جملة واحدة عن الملف"}`;
  const t = await CL.ask(sys, [{ role: 'user', content: [...blocks, { type: 'text', text: ask }] }], 1500);
  const j = parseJson(t); if (!j) return t ? { ok: false, issues: ['المراجعة الأولى مش واضحة. محتاج مراجعة بإيدك.'], manual: true } : null;
  return { ok: !!j.ok && !(j.issues || []).length, issues: (j.issues || []).map(String).slice(0, 15), count: j.count, summary: j.summary };
}
/* ---------------- v2.46.6 «الاعتماد التلقائي بعد التسليم»: the video and the questions file are approved by themselves (the leader files still wait for «كمّل تلقائي») ---------------- */
const okOn = bid => { if (setting('ac_auto_ok') !== '1') return false; const b = batch(bid); return !!(b && b.auto_ok !== 0); };
const markAuto = (lid, what) => run("UPDATE lectures SET auto_ok_at=?, auto_ok_what=TRIM(COALESCE(auto_ok_what,'') || ' ' || ?), auto_chk_at=NULL, auto_chk_by=NULL WHERE id=?", Date.now(), what, lid);
async function tellAuto(l, text) { const kb = { inline_keyboard: [[{ text: '👍 تأكيد الاعتماد', callback_data: `ac:ak:${l.id}` }, { text: '⚠️ فيه مشكلة', callback_data: `ac:ap:${l.id}` }]] }; for (const u of followers(l.batch_id)) await bot().send(u.tg_id, text, { reply_markup: kb }).catch(() => null); }
async function videoAuto(l) {
  const LX = require('./lecx'), b = batch(l.batch_id) || {}, first = (LX.parts(l.id)[0] || {}).at || l.video_at, mins = Math.round((first - l.sent_at) / 60e3);
  const dup = l.video_uid ? one('SELECT id FROM lectures WHERE video_uid=? AND id<>?', l.video_uid, l.id) : null;
  if (mins < LX.quickMin() || dup) { for (const u of followers(l.batch_id)) await bot().send(u.tg_id, `✋ فيديو #${l.id} «${l.name}» (${b.code}) ما اتعتمدش لوحده: ${dup ? `نفس فيديو المحاضرة #${dup.id}` : `اتسلم بعد ${mins < 1 ? 'أقل من دقيقة' : mins + ' دقيقة'} بس من ما اتبعت`}. راجعه واعتمده بنفسك.`).catch(() => null); return false; } // too fast / the same video again: a person looks first
  run('UPDATE lectures SET video_ok_at=COALESCE(video_ok_at,?) WHERE id=?', Date.now(), l.id); markAuto(l.id, 'video');
  const x = one('SELECT * FROM lectures WHERE id=?', l.id);
  await tellAuto(x, `✅ اتعتمد لوحده: فيديو المحاضرة #${l.id} «${l.name}» (${b.code})${x.no_q || x.q_ok_at ? '\n⬆️ بيترفع دلوقتي' : '\n⏳ مستني ملف الأسئلة عشان يترفع'}\nبص عليه، ودوس «👍 تأكيد الاعتماد» أو «⚠️ فيه مشكلة». (ولقيته كمان في المحاضرات ← ✅ اتعتمدت تلقائي)`);
  await tryUpload(x).catch(e => console.error('auto upload', e.message)); return true;
}
// the follower checked it / found a problem (bot + dashboard)
function autoCheck(u, lid) { const l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l || !l.auto_ok_at) throw Object.assign(new Error('مش من اللي اتعتمدوا تلقائي'), { status: 404 }); const ids = L.batchIds(u); if (ids && !ids.includes(l.batch_id)) throw Object.assign(new Error('مش من دفعاتك'), { status: 403 });
  if (l.auto_chk_at) return { ok: true, msg: `اتأكدت قبل كده (${(one('SELECT name FROM users WHERE id=?', l.auto_chk_by) || {}).name || ''})` }; run('UPDATE lectures SET auto_chk_at=?, auto_chk_by=? WHERE id=?', Date.now(), u.id, l.id); return { ok: true, msg: 'اتأكد الاعتماد ✓' }; }
async function autoProblem(u, lid, note) { const l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l || !l.auto_ok_at) throw Object.assign(new Error('مش من اللي اتعتمدوا تلقائي'), { status: 404 }); const ids = L.batchIds(u); if (ids && !ids.includes(l.batch_id)) throw Object.assign(new Error('مش من دفعاتك'), { status: 403 });
  const n = String(note || '').trim().slice(0, 800); run("UPDATE lectures SET auto_chk_at=?, auto_chk_by=?, auto_prob=? WHERE id=?", Date.now(), u.id, n || 'فيه مشكلة', l.id); const b = batch(l.batch_id) || {};
  await tell(l.batch_id, `⚠️ ${u.name} بلّغ إن فيه مشكلة في محاضرة اتعتمدت لوحدها\n#${l.id} «${l.name}» (${b.code})${n ? `\n«${n}»` : ''}\nافتحها من المحاضرات واتصرف (الرفع ممكن يكون حصل).`); return { ok: true, msg: 'اتبلّغ المشرف ⚠️' }; }
// v2.46.24 the doctor sent the video: the follower and the supervisor know right away (where the upload stands, and a button to open it and check the place)
async function videoArrived(lid) {
  ensure(); const l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l || !l.video_at) return false; const key = `va:${D.aid()}:${l.id}`; try { if (one('SELECT 1 x FROM alert_log WHERE key=?', key)) return false; run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', key, Date.now()); } catch { /* */ }
  const b = batch(l.batch_id) || {}, d = one('SELECT name FROM users WHERE id=?', l.doctor_id) || {}; let st = null; await new Promise(r => setTimeout(r, 4000)); try { st = require('./nerdio').autoState(one('SELECT * FROM lectures WHERE id=?', l.id)); } catch { /* */ }
  const base = (process.env.PUBLIC_URL || '').replace(/\/$/, ''), kb = base ? { inline_keyboard: [[{ text: '📂 افتح المحاضرة وشوف حالتها', url: `${base}/#lec/${l.id}` }]] } : undefined;
  await tellAll(l.batch_id, `🎬 ${dr(d.name || 'الدكتور')} بعت فيديو المحاضرة #${l.id} «${require('./clean').cleanTitle(l.name)}» · دفعة ${b.code || ''}${l.parts > 1 ? ` (${l.parts} أجزاء)` : ''}\n${st && st.text ? st.text : '⬆️ بتترفع على نيرديو لوحدها'}\nادخل شوف حالتها، واتأكد إن مكان الرفع صح واعتمدها.`, kb).catch(() => null); return true;
}
async function onDelivered(lid, kind) {
  ensure(); const l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l) return; const full = isAuto(l.batch_id), on = okOn(l.batch_id); if (!full && !on) return;
  if (kind === 'video') return on || cfg().video_auto ? videoAuto(l) : undefined;
  if (kind !== 'q') return;
  if (L.notesOn()) return; // v2.46.10 the notes aren't reviewed by the AI (they're approved when they arrive)
  if (aiHeld()) return aiHold('qreview', l.id);
  const r = await reviewQ(l).catch(e => (console.error('ai review', e.message), null)); if (!r) return aiHeld() ? aiHold('qreview', l.id) : undefined; // no key → the supervisor approves as usual
  run('UPDATE lectures SET ai_q=?, ai_q_at=? WHERE id=?', JSON.stringify(r), Date.now(), l.id);
  const b = batch(l.batch_id);
  if (r.ok) { run('UPDATE lectures SET q_ok_at=COALESCE(q_ok_at,?) WHERE id=?', Date.now(), l.id); markAuto(l.id, 'q'); if (on) await tellAuto(l, `✅ اتعتمد لوحده: ملف أسئلة المحاضرة #${l.id} «${l.name}» (${b.code}) اتراجع على القواعد ومفيهوش ملاحظات${r.count ? ` · ${r.count} سؤال` : ''}.\nبص عليه، ودوس «👍 تأكيد الاعتماد» أو «⚠️ فيه مشكلة».`); await tell(l.batch_id, `📝 مسؤول مراجعة الأسئلة: ملف أسئلة #${l.id} «${l.name}» (${b.code}) اتراجع ومفيهوش ملاحظات → اتعتمد تلقائي ✓${r.count ? ` · ${r.count} سؤال` : ''}`); return tryUpload(one('SELECT * FROM lectures WHERE id=?', l.id)); }
  const j = job('qreview', l.batch_id, { issues: r.issues }, { lecture_id: l.id, key: `qrev:${l.id}:${l.q_file}` }); if (!j) return;
  for (const u of deciders(l.batch_id)) await bot().forwardFile(u.tg_id, l.q_file, 'doc', `#${l.id} ${l.name} · ملف الأسئلة`).catch(() => null);
  return tell(l.batch_id, `📝 مسؤول مراجعة الأسئلة: ملف أسئلة #${l.id} «${l.name}» (${b.code}) محتاج مراجعة:\n${r.issues.map(x => '• ' + x).join('\n')}`, { inline_keyboard: [[{ text: '✅ تمام، اعتمده', callback_data: `ac:qo:${j.id}` }], [{ text: '↩️ رجّعه للدكتور بالملاحظات', callback_data: `ac:qb:${j.id}` }]] });
}
// the lecture's private channel: its module's channel, otherwise the batch's
const privChan = l => { ensure(); const m = l.module_id ? one('SELECT chan_id FROM modules WHERE id=?', l.module_id) : null; return (m && m.chan_id) || (batch(l.batch_id) || {}).chan_id || null; };
// approved lectures of auto batches → private channel: video, then the questions file, then the summary PDF (made now if missing)
async function tryUpload(l, opts = {}) {
  if (l && !opts.force && aiHeld() && l.video_ok_at && (l.no_q || l.q_ok_at)) { aiHold('upload', l.id); return false; } // the summary is part of the upload
  if (l && !opts.force) { try { if (require('./guide').openFixes(l.id).length) return false; } catch { /* no guides */ } } // v2.39 a reported mistake in the guide: nothing goes to students until it's fixed
  if (l) await require('./nerdio').onApproved(l).catch(e => console.error('nerdio', e.message)); // v2.35: every academy, auto or not
  if (setting('priv_chan_on') !== '1') return false; // v2.46.15 no more posting to the Telegram channels: the lecture goes to Nerdio only
  if (!l || l.up_chan) return false; const b = batch(l.batch_id); if (!b || !(b.auto || okOn(b.id))) return false; const chan = privChan(l); if (!chan) return false;
  if (!(l.video_ok_at && (l.no_q || l.q_ok_at) && l.video_file)) return false;
  run('UPDATE lectures SET up_chan=1 WHERE id=? AND COALESCE(up_chan,0)=0', l.id); // claim it (no double posting)
  const name = require('./clean').cleanTitle(l.name), mod = l.module_id ? (one('SELECT name FROM modules WHERE id=?', l.module_id) || {}).name : null, cap = `${name}${mod ? `\n📚 ${mod}` : ''}`;
  // v2.38 the summary is made BEFORE anything is posted: if the AI key runs out now, the lecture waits (nothing half-posted)
  const fs = require('node:fs'); let sp = l.sum_path && fs.existsSync(l.sum_path) ? l.sum_path : null;
  if (!sp && require('./claude').enabled() && !opts.force) { try { sp = (await summarize(l.id)).path; } catch (e) { if (aiHeld()) { run('UPDATE lectures SET up_chan=0 WHERE id=?', l.id); aiHold('upload', l.id); return false; } await tell(l.batch_id, `⚠️ ملخص «${name}» ماتعملش (${e.message}). المحاضرة هتتنشر من غيره، تقدر تعمله من خدمات الطلبة ← تلخيص.`); } }
  const pts = l.parts > 1 ? all('SELECT n, file_id FROM lecture_parts WHERE lecture_id=? ORDER BY n', l.id) : []; let v = null; // v2.42 every part of the lecture
  if (pts.length) { for (const x of pts) { v = await bot().forwardFile(chan, x.file_id, 'video', `${cap}\nجزء ${x.n} من ${l.parts}`); if (!v) break; } } else v = await bot().forwardFile(chan, l.video_file, 'video', cap);
  if (!v) { run('UPDATE lectures SET up_chan=0 WHERE id=?', l.id); return false; }
  const gl = one('SELECT guide_id FROM lectures WHERE id=?', l.id) || {};
  if (l.q_file && !l.no_q && (L.notesOn() || !gl.guide_id)) await bot().forwardFile(chan, l.q_file, 'doc', L.notesOn() ? `📒 النوتس: ${name}` : `📝 أسئلة: ${name}`); // v2.46.10 the notes go with the lecture
  const gg = gl.guide_id ? require('./guide').get(gl.guide_id) : null;
  if (sp) await bot().sendFile('sendDocument', 'document', chan, fs.readFileSync(sp), `${name.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80) || 'lecture'} - ${gg ? require('./guide').fileLabel(gg) : 'summary'}.pdf`, `${gg ? require('./guide').fileAr(gg) : '📒 ملخص'}: ${name}`, 'application/pdf');
  D.audit && D.audit(null, 'ac_upload', { lecture: l.id }); return true;
}

/* ---------------- v2.38 the AI key ran out / was refused: everything that needs it waits ---------------- */
const aiHeld = () => { const CL = require('./claude'); return CL.enabled() && CL.blocked(); };
function aiHold(kind, ref) { ensure(); run('INSERT OR IGNORE INTO ai_wait(kind,ref,at) VALUES(?,?,?)', kind, ref, Date.now()); return { held: true }; }
const WAIT_NAMES = { guide: 'محاضرة مستنية دليل المحاضرة', clean: 'ملف مستني التنضيف', qreview: 'ملف أسئلة مستني المراجعة', upload: 'محاضرة مستنية الرفع (الملخص)', coll: 'تجميعة مستنية التنسيق', nerdio: 'محاضرة مستنية الرفع على نيرديو' };
function waiting() { ensure(); return all('SELECT kind, COUNT(*) n, MIN(at) since FROM ai_wait GROUP BY kind'); }
async function runWaiting(kind, ref, force) {
  if (kind === 'clean') { const f = one('SELECT * FROM lfiles WHERE id=?', ref); if (f) await cleanStep(f, { force }); }
  else if (kind === 'guide') { const f = one('SELECT * FROM lfiles WHERE id=?', ref); if (f) { if (force) await approveStep(f, null, 'الدليل ماتعملش (مفتاح الـ AI واقف واتختار «كمّل يدوي»)'); else await guideStep(f); } }
  else if (kind === 'qreview') { if (force) { const l = one('SELECT * FROM lectures WHERE id=?', ref); if (l) { const j = job('qreview', l.batch_id, { issues: ['المراجعة الآلية وقفت (مفتاح الـ AI). راجع الملف بنفسك.'] }, { lecture_id: l.id, key: `qrev:${l.id}:${l.q_file}:m` }); if (j) for (const u of deciders(l.batch_id)) await bot().forwardFile(u.tg_id, l.q_file, 'doc', `#${l.id} ${l.name} · ملف الأسئلة (مراجعة يدوي)`).catch(() => null); } } else await onDelivered(ref, 'q'); }
  else if (kind === 'upload') { const l = one('SELECT * FROM lectures WHERE id=?', ref); if (l) await tryUpload(l, { force }); }
  else if (kind === 'coll') { if (force) run("UPDATE coll_sets SET status='error', error=? WHERE id=?", 'اتوقفت والأدمن اختار يكمّلها يدوي', ref); else await require('./collections').processSet(ref); }
  else if (kind === 'nerdio') { const N = require('./nerdio'); const j = one('SELECT * FROM nerdio_jobs WHERE id=?', ref); if (j) await N.push(j, { force }); }
}
// every minute: resume when the key works again; while it doesn't, remind the admins every 2 hours (with buttons)
async function aiWaitTick(forceRemind) {
  ensure(); const w = waiting(), CL = require('./claude'); const total = w.reduce((a, x) => a + x.n, 0);
  if (!aiHeld()) { if (!total) return; for (const r of all('SELECT * FROM ai_wait ORDER BY at LIMIT 10')) { run('DELETE FROM ai_wait WHERE kind=? AND ref=?', r.kind, r.ref); await runWaiting(r.kind, r.ref, false).catch(e => console.error('ai resume', e.message)); } return; }
  { const b0 = CL.blockedInfo() || {}; // v2.46.16 the credit / the limit was raised on the provider's site: a quiet try every 15 minutes, and the work goes on by itself
    if (b0.kind !== 'budget' && Date.now() - Number(setting('ai_probe_at') || 0) > 15 * 60e3) { set('ai_probe_at', Date.now()); set('ai_probe', '1'); let ok = false;
      try { ok = (await CL.test()).ok; } catch { /* still down */ } finally { set('ai_probe', '0'); }
      if (ok) { set('ai_wait_reminded', 0); const chats = new Set(all("SELECT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL").map(x => String(x.tg_id))); if (process.env.ADMIN_CHAT_ID) chats.add(String(process.env.ADMIN_CHAT_ID));
        for (const c of chats) await bot().send(c, `✅ مفتاح الـ AI رجع يشتغل${total ? `، و${total} حاجة كانت مستنية بتكمّل دلوقتي` : ''}.`).catch(() => null); return aiWaitTick(); } } }
  const last = Number(setting('ai_wait_reminded') || 0); if (!forceRemind && Date.now() - last < 2 * 3600e3) return; set('ai_wait_reminded', Date.now());
  const b = CL.blockedInfo() || {}, why = b.kind === 'budget' ? 'وصلنا الحد الشهري اللي انت محدده' : b.kind === 'key' ? 'المفتاح اترفض (غلط أو اتلغى)' : 'رصيد المفتاح خلص';
  const ac = (() => { try { return (D.academy(D.aid()) || {}).name || ''; } catch { return ''; } })();
  const text = `⛔ تنبيه مهم · ${ac}
الشغل واقف: ${why}.
${total ? w.map(x => `• ${x.n} ${WAIT_NAMES[x.kind] || x.kind}`).join('\n') : 'لسه مفيش حاجة مستنية، بس أي ملف جديد هيقف.'}

مفيش حاجة هتعدّي من غير ما تتعمل صح لحد ما تختار:
🔄 زوّد الرصيد/الحد أو غيّر المفتاح من الداشبورد ← الإعدادات ← مفتاح الـ AI، وبعدها «جرّب تاني».
🛠 أو «كمّل يدوي»: المشرف يراجع/ينضّف بنفسه، والمحاضرات تترفع من غير ملخص.
(التنبيه ده هيتكرر كل ساعتين لحد ما المشكلة تتحل.)`;
  const kb = { inline_keyboard: [[{ text: '🔄 جرّب تاني', callback_data: 'aw:retry' }, { text: '🛠 كمّل يدوي', callback_data: 'aw:manual' }]] };
  const chats = new Set(all("SELECT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL").map(x => String(x.tg_id))); if (process.env.ADMIN_CHAT_ID) chats.add(String(process.env.ADMIN_CHAT_ID));
  for (const c of chats) await bot().send(c, text, { reply_markup: kb }).catch(() => null);
}
async function aiWaitAction(u, action) {
  ensure(); if (!u || u.role !== 'admin') throw Object.assign(new Error('للأدمن بس'), { status: 403 }); const CL = require('./claude');
  if (action === 'retry') { CL.unblock(); const t = await CL.test(); if (!t.ok) { set('ai_wait_reminded', 0); return { ok: false, msg: 'لسه المفتاح مش شغال. زوّد الرصيد أو غيّر المفتاح من الداشبورد.' }; } await aiWaitTick(); return { ok: true, msg: 'المفتاح رجع يشتغل ✓ والشغل الواقف بيكمّل' }; }
  if (action === 'manual') { const rows = all('SELECT * FROM ai_wait ORDER BY at'); for (const r of rows) { run('DELETE FROM ai_wait WHERE kind=? AND ref=?', r.kind, r.ref); await runWaiting(r.kind, r.ref, true).catch(e => console.error('ai manual', e.message)); } D.audit && D.audit(u.id, 'ai_manual', { n: rows.length }); return { ok: true, msg: `${rows.length} حاجة اتحولت يدوي. الجديد هيفضل يقف لحد ما المفتاح يرجع.` }; }
  throw Object.assign(new Error('أمر غير معروف'), { status: 400 });
}
async function onAiCb(q, u) { const a = String(q.data).split(':')[1]; try { const r = await aiWaitAction(u, a); await bot().answer(q, r.ok ? '✓' : '⚠️'); if (r.ok) await bot().editKeyboard(q, []); return bot().send(q.message.chat.id, (r.ok ? '✓ ' : '⚠️ ') + r.msg); } catch (e) { return bot().answer(q, e.message); } }

/* ---------------- student services ---------------- */
const lecNum = t => { const m = /(?:lec(?:ture)?|lect|l|محاضرة|محاضره)\s*[#.\-_ ]*\s*(\d{1,3})\b/i.exec(String(t || '')); return m ? Number(m[1]) : null; };
function modLectures(bid, mid) { return all(`SELECT l.*, s.name subject, d.name doctor FROM lectures l LEFT JOIN subjects s ON s.id=l.subject_id LEFT JOIN users d ON d.id=l.doctor_id WHERE l.batch_id=?${mid ? ' AND l.module_id=?' : ''} ORDER BY l.sent_at`, ...(mid ? [bid, mid] : [bid])); }
function bank(bid, mid) {
  ensure(); const ls = modLectures(bid, mid), by = {};
  for (const l of ls) { const k = l.subject || 'من غير مادة'; (by[k] ||= []).push({ id: l.id, name: l.name, type: l.type, q: !!l.q_file && !l.no_q, q_ok: !!l.q_ok_at, video: !!l.video_file, summary: !!l.ai_sum, sent_at: l.sent_at, doctor: l.doctor }); }
  let cols = []; try { cols = all("SELECT id, title, subject_name, received_at, file_name, link FROM lfiles WHERE batch_id=? AND type='collection' AND status<>'draft'" + (mid ? ' AND module_id=?' : '') + ' ORDER BY received_at DESC', ...(mid ? [bid, mid] : [bid])); } catch {}
  return { subjects: Object.entries(by).map(([subject, lectures]) => ({ subject, lectures })), collections: cols };
}
async function sendBank(u, bid, mid, what, to) {
  const b = batch(bid), chat = to === 'chan' ? b.chan_id : (one('SELECT tg_id FROM users WHERE id=?', u.id) || {}).tg_id;
  if (!chat) throw Object.assign(new Error(to === 'chan' ? `اكتب رقم القناة الخاصة للدفعة الأول (وبوت الفريق${(() => { try { const b = D.academy(D.aid()).bot_username || process.env.BOT_USERNAME; return b ? ` @${b}` : ''; } catch { return ''; } })()} يبقى أدمن فيها)` : 'اربط حسابك بالبوت الأول من «حسابي»'), { status: 400 });
  const ls = modLectures(bid, mid).filter(l => what === 'all' ? l.video_file : l.q_file && !l.no_q); let n = 0;
  const mod = mid ? (one('SELECT name FROM modules WHERE id=?', mid) || {}).name : 'كل الموديولات';
  await bot().send(chat, `${what === 'all' ? '📚 تجميعة' : '📝 بنك أسئلة'} ${mod} · ${ls.length} محاضرة`);
  for (const l of ls) { if (what === 'all' && l.video_file) { await bot().forwardFile(chat, l.video_file, 'video', l.name); n++; } if (l.q_file && !l.no_q) { await bot().forwardFile(chat, l.q_file, 'doc', `📝 ${l.name}`); n++; } await new Promise(r => setTimeout(r, 120)); }
  if (what === 'all' || what === 'q') { const LD = require('./leaders'); for (const f of bank(bid, mid).collections) { const fr = one('SELECT * FROM lfiles WHERE id=?', f.id); const buf = await LD.fileBuf(fr); if (buf) { await bot().sendFile('sendDocument', 'document', chat, buf, fr.file_name || 'file', `📚 تجميعات: ${fr.title}`, fr.mime); n++; } else if (fr.link) { await bot().send(chat, `📚 تجميعات: ${fr.title}\n${fr.link}`); n++; } } }
  return { sent: n };
}
// v2.35 lecture summary → one fixed branded PDF, built only from the lecture's own file (no outside facts)
// v2.39 what students see on every file: the public academy name (not the internal one), its logo, the Telegram contact and the style
function logoData() { const p = setting('file_logo'); if (!p) return null; try { const fs = require('node:fs'); if (!fs.existsSync(p)) return null; const ext = p.split('.').pop().toLowerCase(), mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' }[ext] || 'image/png'; return `data:${mime};base64,${fs.readFileSync(p).toString('base64')}`; } catch { return null; } }
const brandOf = () => ({ brand: setting('file_brand') || setting('brand') || 'VitalMedX', theme: setting('theme') || 'navy', style: setting('file_style') || 'serene', contact: setting('file_contact') || '', logo: logoData() });
// no university / college / phone ever reaches a student file
function scrub(o) { const C = require('./clean'), re = C.termRe(); const f = v => typeof v === 'string' ? v.replace(re, ' ').replace(/(?:\+?\d[\d\s-]{8,}\d)/g, '').replace(/\s{2,}/g, ' ').replace(/\(\s*\)/g, '').trim() : Array.isArray(v) ? v.map(f) : v && typeof v === 'object' ? (Object.keys(v).forEach(k => { v[k] = f(v[k]); }), v) : v; return f(o); }
async function summaryPdf(l, j) {
  const H = require('./htmlpdf');
  if (H.available()) { try { const chips = [l.module_name && require('./clean').cleanTitle(l.module_name), (one('SELECT name FROM subjects WHERE id=?', l.subject_id) || {}).name, l.type === 'practical' ? 'Practical' : l.type === 'revision' ? 'Revision' : null].filter(Boolean);
    return await H.render(H.summaryHtml(j, { ...brandOf(), title: require('./clean').cleanTitle(j.title || l.name), chips })); } catch (e) { console.error('html pdf', e.message); } }
  return require('./pdfdoc').render(summaryDoc(l, j));
}
function summaryDoc(l, j) {
  const blocks = []; for (const sec of j.sections || []) { if (sec.heading) blocks.push({ h: sec.heading }); if (sec.text) blocks.push({ p: sec.text }); if ((sec.points || []).length) blocks.push({ bullets: sec.points }); if (sec.table && (sec.table.head || []).length) blocks.push({ table: { head: sec.table.head, rows: sec.table.rows || [] } }); }
  if ((j.high_yield || []).length) { blocks.push({ h: 'High-yield points' }); blocks.push({ bullets: j.high_yield }); }
  if ((j.mcqs || []).length) { blocks.push({ h: 'Self-check questions' }); j.mcqs.forEach((q, i) => blocks.push({ mcq: { n: i + 1, q: q.q, options: q.options || [], answer: q.answer } })); }
  return { ...brandOf(), kind: 'Lecture summary', title: require('./clean').cleanTitle(j.title || l.name), subtitle: l.module_name ? `Module: ${l.module_name}` : '', blocks };
}
// v2.39 «الملخص» of a lecture is now its guide (platform copy): made from the lecture file if the lecture has none yet
async function summarize(lid, opts = {}) {
  ensure(); const CL = require('./claude'), G = require('./guide'), l = one('SELECT l.*, m.name module_name FROM lectures l LEFT JOIN modules m ON m.id=l.module_id WHERE l.id=?', lid); if (!l) throw Object.assign(new Error('المحاضرة مش موجودة'), { status: 404 });
  const fs = require('node:fs');
  if (l.guide_id && !opts.fresh) { const g = G.get(l.guide_id); if (g && g.status === 'done' && fs.existsSync(g.pub_path)) { G.attach(g.id, l.id); return { id: l.id, name: l.name, summary: summaryText(g.json), path: g.pub_path, guide_id: g.id }; } }
  if (!CL.enabled()) throw Object.assign(new Error('مفتاح الـ AI مش متظبط على السيرفر'), { status: 400 });
  let buf = null, name = l.lec_name, mime = l.lec_mime;
  // the doctor got a guide as his file? use the clean lecture file behind it, not the guide itself
  let lf = null; try { lf = one('SELECT * FROM lfiles WHERE id=(SELECT lfile_id FROM guides WHERE id=?)', l.guide_id || 0); } catch { /* no lfiles */ }
  if (lf) { buf = await cleanBuf(lf); name = lf.clean_name || lf.file_name; mime = lf.clean_mime || lf.mime; }
  if (!buf) buf = l.lec_path && fs.existsSync(l.lec_path) ? fs.readFileSync(l.lec_path) : null; if (!buf && l.lec_file) buf = await download(l.lec_file);
  if (!buf) throw Object.assign(new Error('مفيش ملف للمحاضرة أقدر أقراه (PDF أو PowerPoint أو Word)'), { status: 400 });
  const chips = [l.module_name && require('./clean').cleanTitle(l.module_name), (one('SELECT name FROM subjects WHERE id=?', l.subject_id) || {}).name, l.type === 'practical' ? 'Practical' : l.type === 'revision' ? 'Revision' : null].filter(Boolean);
  const g = await G.build({ buf, name, mime, title: require('./clean').cleanTitle(l.name), chips, lecture_id: l.id, batch_id: l.batch_id, bigOk: opts.bigOk !== false, batch: !!opts.batch, model: opts.model || null, fresh: !!opts.fresh, again: !!opts.again, mode: opts.mode && opts.mode !== 'clean' ? opts.mode : (G.modeOf(l.batch_id) === 'clean' ? 'full' : undefined) });
  if (g.busy) return { id: l.id, name: l.name, busy: true, guide_id: g.id };
  if (g.batch) return { id: l.id, name: l.name, batch: true, guide_id: g.id };
  if (g.big) throw Object.assign(new Error(`الملف كبير (${g.estimate.slides} سلايد ≈ ${g.estimate.usd}$). وافق عليه من «دليل المحاضرة»`), { status: 409, big: g.estimate });
  G.attach(g.id, l.id);
  return { id: l.id, name: l.name, summary: summaryText(g.json), path: g.pub_path, guide_id: g.id, cost: g.cost, reused: !!g.reused };
}
const summaryText = j => { try { j = typeof j === 'string' ? JSON.parse(j) : j; } catch { return String(j || ''); } if (!j || !j.sections) return String(j || '');
  return [j.title, '', ...j.sections.flatMap(s => [s.heading ? '■ ' + s.heading : '', s.text || '', ...(s.points || []).map(p => '• ' + p), ...(s.table ? [s.table.head.join(' | '), ...(s.table.rows || []).map(r => r.join(' | '))] : []), '']), ...(j.high_yield || []).length ? ['■ High-yield', ...j.high_yield.map(p => '• ' + p), ''] : [], ...(j.mcqs || []).map((q, i) => `${i + 1}. ${q.q}\n${(q.options || []).map((o, k) => `   ${'ABCDE'[k]}. ${o}`).join('\n')}\n   → ${q.answer}`)].join('\n'); };
function studyPlan(bid, mid) {
  ensure(); const M = require('./modules'); M.ensure();
  const m = mid ? one('SELECT * FROM modules WHERE id=? AND batch_id=?', mid, bid) : null; if (!m) throw Object.assign(new Error('اختار الموديول'), { status: 400 });
  const ex = all('SELECT * FROM module_exams WHERE module_id=? AND date>=? ORDER BY date', mid, L.dayStr()), exam = ex[0];
  const ls = modLectures(bid, mid).filter(l => l.type !== 'revision'), today = L.dayStart(), end = exam ? Date.parse(exam.date + 'T00:00:00Z') : today + 21 * L.DAY;
  const days = Math.max(1, Math.round((end - today) / L.DAY)), revDays = Math.min(3, Math.max(1, Math.floor(days / 5))), studyDays = Math.max(1, days - revDays);
  const per = Math.ceil(ls.length / studyDays) || 1, lines = [`📅 جدول مذاكرة ${m.name}${exam ? ` · الامتحان ${dm(Date.parse(exam.date + 'T12:00:00Z'))}${exam.title ? ` (${exam.title})` : ''}` : ''}`, `${ls.length} محاضرة على ${studyDays} يوم مذاكرة${revDays ? ` + ${revDays} يوم مراجعة` : ''} (حوالي ${Math.max(1, Math.round(ls.length / studyDays * 10) / 10)} في اليوم)`, ''];
  for (let d = 0; d < studyDays; d++) { const chunk = ls.slice(Math.round(d * ls.length / studyDays), Math.round((d + 1) * ls.length / studyDays)); if (!chunk.length) { lines.push(`📝 اليوم ${d + 1} · ${dm(today + d * L.DAY)}\u200F: حل أسئلة المحاضرات اللي فاتت`); continue; } lines.push(`📌 اليوم ${d + 1} · ${dm(today + d * L.DAY)}\u200F:\n\u2066${chunk.map(l => l.name).join(' · ')}\u2069`); }
  for (let r = 0; r < revDays; r++) lines.push(`🔁 اليوم ${studyDays + r + 1} · ${dm(today + (studyDays + r) * L.DAY)}\u200F: مراجعة${r === revDays - 1 ? ' نهائية + تجميعات + بنك الأسئلة' : ` (${r === 0 ? 'النص الأول' : 'النص التاني'})`}`);
  lines.push('', 'ذاكر المحاضرة وحل أسئلتها في نفس اليوم ✍️ بالتوفيق 🤍');
  return { text: lines.join('\n'), lectures: ls.length, days, exam: exam ? exam.date : null };
}
/* ---------- v2.35 the official lecture list / timetable of a module (from a PDF or a picture) ---------- */
async function extractPlan(buf, name, mime) {
  const CL = require('./claude'); if (!CL.enabled()) throw Object.assign(new Error('محتاج مفتاح الـ AI على السيرفر عشان أقرا الجدول. تقدر تكتب المحاضرات بإيدك تحت.'), { status: 400 });
  const blocks = contentBlocks(buf); if (!blocks) throw Object.assign(new Error('ابعت الجدول PDF أو صورة (JPG/PNG) أو Word'), { status: 400 });
  const t = await CL.ask('إنت بتقرا جداول محاضرات كليات طب وبتطلّع منها قايمة المحاضرات. ردك JSON بس.', [{ role: 'user', content: [...blocks, { type: 'text', text: `النهارده ${L.dayStr()}. طلّع كل المحاضرات اللي في الجدول/القايمة دي بالترتيب: اسم المادة، عنوان المحاضرة زي ما هو مكتوب، رقمها لو موجود، ميعادها لو موجود (YYYY-MM-DD، ولو السنة مش مكتوبة خمّنها من السنة الدراسية الحالية)، ونوعها (theory أو practical أو revision). متطلّعش الامتحانات والإجازات والأنشطة. متكتبش أي اسم جامعة أو دكتور.\n{"items":[{"subject":"Physiology","title":"Cardiac cycle","number":1,"date":"2026-12-14","type":"theory"}]}` }] }], 8000);
  let items; try { items = JSON.parse(/\{[\s\S]*\}/.exec(t || '')[0]).items; } catch { throw Object.assign(new Error('مقدرتش أقرا الجدول، جرّب صورة أوضح أو اكتب المحاضرات بإيدك'), { status: 422 }); }
  return (items || []).filter(x => x && x.title).slice(0, 600).map(x => ({ subject: String(x.subject || '').slice(0, 80) || null, title: require('./clean').cleanTitle(String(x.title)).slice(0, 200), num: Number.isFinite(Number(x.number)) && x.number !== null && x.number !== '' ? Math.trunc(Number(x.number)) : null, date: /^\d{4}-\d{2}-\d{2}$/.test(String(x.date || '')) ? String(x.date) : null, type: ['theory', 'practical', 'revision'].includes(x.type) ? x.type : 'theory' }));
}
function parsePlanText(text) { // one per line: «Physiology | Lec 3 Cardiac cycle | 2026-12-14» (subject and date optional)
  return String(text || '').split(/\n+/).map(l => l.trim()).filter(Boolean).slice(0, 600).map(l => { const p = l.split(/\s*[|،,\t]\s*/), date = p.find(x => /^\d{4}-\d{2}-\d{2}$/.test(x)) || null, rest = p.filter(x => x !== date);
    const title = rest.length > 1 ? rest.slice(1).join(' ') : rest[0]; return { subject: rest.length > 1 ? rest[0] : null, title: require('./clean').cleanTitle(title), num: lecNum(title), date, type: /practical|عملي|lab/i.test(l) ? 'practical' : /revision|مراجعة/i.test(l) ? 'revision' : 'theory' }; }).filter(x => x.title);
}
function savePlan(bid, mid, items, uid, src, replace) {
  ensure(); if (replace) run(`DELETE FROM lec_plan WHERE batch_id=? AND ${mid ? 'module_id=?' : 'module_id IS NULL'}`, ...(mid ? [bid, mid] : [bid]));
  const base = (one(`SELECT MAX(ord) m FROM lec_plan WHERE batch_id=? AND ${mid ? 'module_id=?' : 'module_id IS NULL'}`, ...(mid ? [bid, mid] : [bid])) || {}).m || 0;
  items.forEach((x, i) => run('INSERT INTO lec_plan(batch_id,module_id,subject,title,num,date,type,ord,src,created_at,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)', bid, mid || null, x.subject || null, x.title, x.num ?? lecNum(x.title), x.date || null, x.type || 'theory', base + i + 1, src || null, Date.now(), uid || null));
  return plan(bid, mid);
}
// v2.40 several timetables for the same batch → one final list: an item already there (same subject + same lecture) is merged, not repeated
function mergePlan(bid, mid, items, uid, src) {
  ensure(); const LD = require('./leaders'), W = mid ? 'module_id=?' : 'module_id IS NULL', A = mid ? [bid, mid] : [bid];
  const cur = all(`SELECT * FROM lec_plan WHERE batch_id=? AND ${W} ORDER BY ord, id`, ...A); let added = 0, merged = 0; const fresh = [];
  const sameS = (a, b) => !a || !b || LD.normText(a) === LD.normText(b);
  for (const x of items) {
    const num = x.num ?? lecNum(x.title);
    const hit = [...cur, ...fresh].find(c => sameS(c.subject, x.subject) && ((num && c.num === num && c.subject && x.subject && (c.type || 'theory') === (x.type || 'theory')) || LD.similarity(c.title, x.title) >= 0.8));
    if (hit) { merged++; if (hit.id && ((!hit.date && x.date) || (!hit.subject && x.subject))) run('UPDATE lec_plan SET date=COALESCE(date,?), subject=COALESCE(subject,?) WHERE id=?', x.date || null, x.subject || null, hit.id); continue; }
    fresh.push({ ...x, num }); added++;
  }
  if (fresh.length) savePlan(bid, mid, fresh, uid, src, false);
  // final order: by date when known, else as received
  const rows = all(`SELECT * FROM lec_plan WHERE batch_id=? AND ${W} ORDER BY ord, id`, ...A);
  const dated = rows.filter(r => r.date).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.ord - b.ord));
  if (dated.length >= rows.length / 2) { const order = [...rows].sort((a, b) => (a.date && b.date ? (a.date < b.date ? -1 : a.date > b.date ? 1 : a.ord - b.ord) : a.ord - b.ord)); order.forEach((r, i) => run('UPDATE lec_plan SET ord=? WHERE id=?', i + 1, r.id)); }
  const final = all(`SELECT * FROM lec_plan WHERE batch_id=? AND ${W} ORDER BY ord, id`, ...A);
  return { added, merged, total: final.length, plan: final };
}
// each item of the list ↔ what actually arrived (lectures sent to doctors + files from leaders/CS)
function plan(bid, mid) {
  ensure(); const LD = require('./leaders'), T = L.dayStr();
  const items = all(`SELECT * FROM lec_plan WHERE batch_id=?${mid ? ' AND module_id=?' : ''} ORDER BY ord, id`, ...(mid ? [bid, mid] : [bid])); if (!items.length) return [];
  const have = [...modLectures(bid, null).map(l => ({ kind: 'lecture', id: l.id, title: l.name, subject: l.subject, at: l.sent_at, done: !!l.video_at })),
    ...(() => { try { return all("SELECT id, title, subject_name subject, received_at at, status FROM lfiles WHERE batch_id=? AND status<>'draft' AND COALESCE(type,'')<>'collection'", bid).map(f => ({ kind: 'file', id: f.id, title: f.title, subject: f.subject, at: f.at })); } catch { return []; } })()];
  const used = new Set(), sameSubj = (a, b) => !a || !b || LD.normText(a) === LD.normText(b) || LD.normText(a).includes(LD.normText(b)) || LD.normText(b).includes(LD.normText(a));
  const out = items.map(it => {
    let best = null, bs = 0;
    for (const h of have) { if (used.has(h.kind + h.id) || !sameSubj(it.subject, h.subject)) continue; const n = lecNum(h.title); let sc = LD.similarity(it.title, h.title); if (it.num && n === it.num && sameSubj(it.subject, h.subject) && it.subject && h.subject) sc = Math.max(sc, 0.8); if (sc > bs) { bs = sc; best = h; } }
    if (best && bs >= 0.55) used.add(best.kind + best.id); else best = null;
    return { ...it, got: best ? { kind: best.kind, id: best.id, title: best.title, at: best.at, done: best.done } : null };
  });
  // missing = not arrived although its date passed, or a later lecture of the same subject already arrived
  for (const [i, it] of out.entries()) { if (it.mark === 'before' && !it.got) { it.status = 'before'; continue; } if (it.mark === 'cancelled') { it.status = 'cancelled'; continue; } if (it.got) { it.status = it.got.done ? 'done' : 'arrived'; continue; }
    const later = out.slice(i + 1).some(o => o.got && sameSubj(o.subject, it.subject));
    it.status = (it.date && it.date < T) || later ? 'missing' : 'upcoming'; }
  return out;
}
// lectures that should exist but never arrived: holes in the numbering per subject, and subjects that went quiet
function gaps(bid, mid) {
  ensure(); const c = cfg(), by = {};
  const pl = plan(bid, mid);
  if (pl.length) return pl.filter(x => x.status === 'missing').map(x => ({ kind: 'missing', plan: true, id: x.id, subject: x.subject || '—', num: x.num, title: x.title, date: x.date, text: `${x.subject ? x.subject + ': ' : ''}«${x.title}» مش وصلت${x.date ? ` (ميعادها ${x.date})` : ' (واللي بعدها وصل)'}` }));
  const items = [...modLectures(bid, mid).map(l => ({ subject: l.subject || '—', title: l.name, at: l.sent_at })), ...(() => { try { return all("SELECT subject_name subject, title, received_at at FROM lfiles WHERE batch_id=? AND status<>'draft'" + (mid ? ' AND module_id=?' : ''), ...(mid ? [bid, mid] : [bid])); } catch { return []; } })()];
  for (const x of items) { const k = x.subject || '—'; (by[k] ||= { nums: new Set(), last: 0, n: 0 }); const n = lecNum(x.title); if (n) by[k].nums.add(n); by[k].last = Math.max(by[k].last, x.at || 0); by[k].n++; }
  const out = [], T = Date.now(), active = Object.values(by).some(s => T - s.last < c.gap_days * L.DAY);
  let marked = new Set(); try { marked = new Set(all('SELECT gkey FROM gap_marks WHERE batch_id=?', bid).map(x => x.gkey)); } catch { /* */ }
  for (const [subject, s] of Object.entries(by)) {
    const ns = [...s.nums].sort((a, b) => a - b); if (ns.length >= 2) for (let i = ns[0]; i < ns[ns.length - 1]; i++) if (!s.nums.has(i) && !marked.has(`${subject}|${i}`)) out.push({ kind: 'missing', subject, num: i, gkey: `${subject}|${i}`, text: `${subject}: Lec ${i} مش موجودة (عندنا ${ns[0]} لـ ${ns[ns.length - 1]})` });
    if (active && s.n >= 2 && T - s.last > c.gap_days * L.DAY) out.push({ kind: 'quiet', subject, text: `${subject}: مفيش محاضرات جديدة من ${Math.round((T - s.last) / L.DAY)} يوم والمواد التانية شغالة` });
  }
  return out;
}
// v2.46.7 «♻️ اتشرحت قبل كده» / «🚫 ملغية» for a missing lecture: from the official list, the gaps by numbers, or the bot's message → it isn't missing anymore and the leaders aren't asked about it
function markGap(u, bid, x, mark, note) {
  ensure(); if (!['before', 'cancelled'].includes(mark)) throw Object.assign(new Error('اختار: اتشرحت قبل كده أو ملغية'), { status: 400 }); const nt = String(note || '').trim().slice(0, 300) || null;
  if (x.plan_id) { run('UPDATE lec_plan SET mark=?, mark_note=?, mark_by=?, mark_at=? WHERE id=? AND batch_id=?', mark, nt, u.id, Date.now(), Number(x.plan_id), bid); }
  else if (x.gkey) run('INSERT INTO gap_marks(batch_id,gkey,mark,note,by_id,at) VALUES(?,?,?,?,?,?) ON CONFLICT(batch_id,gkey) DO UPDATE SET mark=excluded.mark, note=excluded.note, by_id=excluded.by_id, at=excluded.at', bid, String(x.gkey).slice(0, 200), mark, nt, u.id, Date.now());
  else throw Object.assign(new Error('مش معروفة'), { status: 400 });
  D.audit && D.audit(u.id, 'gap_mark', { batch: bid, ...x, mark });
  for (const j of all("SELECT * FROM ac_jobs WHERE kind='gap' AND status='pending' AND batch_id=?", bid)) { let d = {}; try { d = JSON.parse(j.data || '{}'); } catch { /* */ } if ((x.plan_id && d.plan && Number(d.id) === Number(x.plan_id)) || (x.gkey && d.gkey === x.gkey)) close(j, 'done', u.id, mark === 'before' ? 'اتشرحت قبل كده' : 'ملغية'); }
  return { ok: true };
}
const gapMarks = bid => { ensure(); try { return all('SELECT g.*, u.name by_name FROM gap_marks g LEFT JOIN users u ON u.id=g.by_id WHERE g.batch_id=? ORDER BY g.at DESC', bid); } catch { return []; } };
// v2.47.3 by module, from Nerdio every day (nobody types a number): the batch's running module(s) now, the change since a week / a month
// ago, and each module against the one before it. A batch with no Nerdio numbers still uses the numbers typed by hand.
function retention(bids, opts = {}) {
  const out = [];
  for (const bid of bids) { const b = batch(bid); if (!b || !b.active) continue;
    let ms = []; try { ms = require('./nerdio').modSubs(bid, Date.now(), { money: !!opts.money }); } catch { /* no Nerdio here */ }
    const cur = ms.filter(m => m.state === 'running' && m.now != null), sum = (xs, k) => (xs.every(x => x[k] != null) ? xs.reduce((a, x) => a + x[k], 0) : null);
    let now, dw, dm, w, mth, day, src = 'nerdio', lastDone = null;
    // v2.51 between two modules (none running): the module that just ended stands in, never «مفيش أرقام»
    const ld = !cur.length ? ms.filter(m => m.state === 'done' && m.now != null).sort((a, b) => String(b.end || '').localeCompare(String(a.end || '')))[0] : null;
    if (ld) { now = { count: ld.now }; dw = ld.week; dm = ld.month; w = dw != null ? { count: ld.now - dw } : null; mth = dm != null ? { count: ld.now - dm } : null; day = L.weekStr();
      const nx = ms.filter(m => m.state === 'soon' && m.start).sort((a, b) => a.start.localeCompare(b.start))[0]; lastDone = { name: ld.name, end: ld.end, next: nx ? { name: nx.name, start: nx.start } : null }; }
    else if (cur.length) { const n = cur.reduce((a, x) => a + x.now, 0); dw = sum(cur, 'week'); dm = sum(cur, 'month'); now = { count: n }; w = dw != null ? { count: n - dw } : null; mth = dm != null ? { count: n - dm } : null; day = L.weekStr(); }
    else { src = 'hand'; const s = all('SELECT day, count FROM subs WHERE batch_id=? ORDER BY day DESC, id DESC LIMIT 60', bid);
      if (!s.length) { out.push({ batch_id: bid, code: b.code, risk: 'unknown', text: ms.length ? 'مفيش مديول شغال دلوقتي' : 'مفيش أرقام من نيرديو للدفعة دي', modules: ms, src: null }); continue; }
      now = s[0]; const at = days => s.find(x => Date.parse(x.day) <= Date.parse(now.day) - days * L.DAY); w = at(7); mth = at(28); dw = w ? now.count - w.count : null; dm = mth ? now.count - mth.count : null; day = now.day; }
    // the batch's newest running module (2+ weeks in) with a quarter fewer subscribers than the one before it
    const newest = cur.filter(m => m.start).sort((a, b) => b.start.localeCompare(a.start))[0];
    const fell = newest && newest.prev && newest.prev.now >= 5 && Date.parse(newest.start) <= Date.now() - 14 * L.DAY && newest.now < newest.prev.now * 0.75 ? [newest] : [];
    const T = Date.now(), ls = all('SELECT * FROM lectures WHERE batch_id=? AND sent_at>?', bid, T - 30 * L.DAY), Dl = L.deadline();
    const late = ls.filter(l => !l.excused && !l.deferred && ((l.video_at || T) - l.sent_at > Dl)).length;
    const probs = one("SELECT COUNT(*) n FROM tickets WHERE batch_id=? AND kind='problem' AND created_at>?", bid, T - 30 * L.DAY).n;
    let neg = 0; try { neg = one("SELECT COUNT(*) n FROM feedback WHERE batch_id=? AND category IN ('bad','problem') AND created_at>?", bid, T - 30 * L.DAY).n; } catch {}
    const drop = !lastDone && ((dw != null && w && dw / Math.max(1, w.count) <= -0.05) || (dm != null && mth && dm / Math.max(1, mth.count) <= -0.1) || fell.length > 0); // v2.51 a module that ended losing subscribers isn't a drop
    const risk = drop || (ls.length && late / ls.length > 0.25) || probs >= 5 || neg >= 3 ? 'high' : (!lastDone && dw != null && dw < 0) || late > 0 || probs ? 'mid' : 'low';
    out.push({ batch_id: bid, code: b.code, now: now.count, day, week: dw, month: dm, last_done: lastDone, expected: b.expected_subs, late, lectures: ls.length, problems: probs, negative: neg, risk, src, modules: ms,
      fell: fell.map(m => `${m.name} ${m.now} مشترك، واللي قبله (${m.prev.name}) كان ${m.prev.now}`) });
  }
  return out.sort((a, b) => ({ high: 0, mid: 1, low: 2, unknown: 3 })[a.risk] - ({ high: 0, mid: 1, low: 2, unknown: 3 })[b.risk]);
}
async function retentionIdeas(bid) {
  const CL = require('./claude'); if (!CL.enabled()) throw Object.assign(new Error('مفتاح الـ AI مش متظبط على السيرفر'), { status: 400 });
  const r = retention([bid])[0], b = batch(bid), g = gaps(bid).slice(0, 8);
  const t = await CL.ask('إنت خبير نمو واحتفاظ بالعملاء في أكاديمية بتشرح محاضرات طب لطلبة الجامعات أونلاين. ردك بالعامية المصري، عملي ومختصر، نقط مرقمة.', [{ role: 'user', content: `دفعة ${b.code} (سنة ${b.year}). أرقامها:\n${JSON.stringify(r)}\nمحاضرات ناقصة أو مواد واقفة: ${g.map(x => x.text).join(' · ') || 'مفيش'}\n\nإديني 5 حاجات عملية نعملها الأسبوع ده عشان نحافظ على اشتراكات الدفعة دي ونزودها، وأول حاجة تكون أهم حاجة. ومثال لرسالة قصيرة نبعتها في جروب الدفعة.` }], 1500);
  if (!t) throw Object.assign(new Error('مقدرتش أوصل لـ Claude دلوقتي'), { status: 502 }); return { text: t };
}

/* ---------------- every few minutes (jobs tick) ---------------- */
// v2.40 the batch follower didn't review in time → the supervisor gets the same file and buttons
async function reviewEscalate() {
  const mins = Number(setting('guide_review_min') || 60) || 60;
  for (const j of all("SELECT * FROM ac_jobs WHERE kind='clean' AND status='pending' AND created_at<?", Date.now() - mins * 60e3)) {
    let d = {}; try { d = JSON.parse(j.data || '{}'); } catch { continue; } if (d.to !== 'follower' || d.esc) continue;
    d.esc = Date.now(); run('UPDATE ac_jobs SET data=? WHERE id=?', JSON.stringify(d), j.id);
    const f = one('SELECT * FROM lfiles WHERE id=?', j.lfile_id); if (!f) continue; const g = d.guide_id ? require('./guide').get(d.guide_id) : null;
    await reviewSend(f, j, g, d.title, [...(d.report || []), `⏰ متابع الدفعة ما راجعهاش خلال ${mins} دقيقة`], deciders(f.batch_id), null).catch(e => console.error('review esc', e.message));
  }
}
// v2.46.5 files closed as «مش متغيرة عن السنة اللي فاتت» in the last 30 days before this version: their explanation is shown too (one file per tick, at most 40)
async function nxRetro() { if (setting('v2465_nxretro') === 'done') return; const fs0 = all("SELECT id FROM lfiles WHERE status='reused' AND nx_show IS NULL AND COALESCE(closed_at,0)>? ORDER BY closed_at DESC LIMIT 40", Date.now() - 30 * 864e5);
  if (!fs0.length) return set('v2465_nxretro', 'done'); const f = fs0[0];
  try { const r = await nxShowStart(f.id, null); if (!r) setNx(f.id, { state: 'none', at: Date.now() }); } catch (e) { console.error('nx retro', e.message); setNx(f.id, { state: 'none', at: Date.now() }); } }
async function tick() {
  ensure(); try { await reviewEscalate(); } catch (e) { console.error('review escalate', e.message); }
  try { await nxRetro(); } catch (e) { console.error('nx retro', e.message); }
  try { await nxStaleTick(); } catch (e) { console.error('nx stale', e.message); } // v2.46.19
  try { await require('./cdisp').sweep(); } catch (e) { console.error('clean disp sweep', e.message); } // v2.53
  const c = cfg(), autos = all('SELECT id FROM batches WHERE auto=1 AND active=1').map(x => x.id), oks = setting('ac_auto_ok') === '1' ? all('SELECT id FROM batches WHERE auto=0 AND active=1 AND COALESCE(auto_ok,1)=1').map(x => x.id) : []; if (!autos.length && !oks.length) return;
  const inB = [...autos, ...oks].join(','), inA = autos.join(',') || '0'; // v2.46.6 «الاعتماد التلقائي بعد التسليم»: the questions review + the upload, not the daily work
  // videos: approve automatically when the admin turned that on
  if (c.video_auto && autos.length) run(`UPDATE lectures SET video_ok_at=? WHERE batch_id IN (${inA}) AND video_at IS NOT NULL AND video_ok_at IS NULL`, Date.now());
  // questions files delivered while the review was off / failed: review now (one at a time)
  const pend = one(`SELECT id FROM lectures WHERE batch_id IN (${inB}) AND q_at IS NOT NULL AND q_ok_at IS NULL AND no_q=0 AND ai_q_at IS NULL AND q_file IS NOT NULL ORDER BY q_at LIMIT 1`);
  if (pend && require('./claude').enabled()) { run('UPDATE lectures SET ai_q_at=? WHERE id=?', Date.now(), pend.id); await onDelivered(pend.id, 'q').catch(e => console.error('ac review', e.message)); }
  for (const l of all(`SELECT * FROM lectures WHERE batch_id IN (${inB}) AND COALESCE(up_chan,0)=0 AND video_ok_at IS NOT NULL LIMIT 10`)) await tryUpload(l).catch(() => null);
  // once a day per batch: periodic revisions, missing lectures, subscriptions
  const day = L.dayStr(), M = require('./modules'); M.ensure();
  for (const bid of autos) {
    if (one('SELECT 1 FROM ac_jobs WHERE key=?', `day:${bid}:${day}`)) continue; job('daily', bid, {}, { key: `day:${bid}:${day}` }); run("UPDATE ac_jobs SET status='done' WHERE key=?", `day:${bid}:${day}`);
    const b = batch(bid);
    for (const m of all("SELECT * FROM modules WHERE batch_id=? AND status='open'", bid)) {
      const ls = modLectures(bid, m.id), lastRev = ls.filter(l => l.type === 'revision').pop(), since = ls.filter(l => l.type !== 'revision' && l.video_at && (!lastRev || l.sent_at > lastRev.sent_at));
      const ex = one('SELECT * FROM module_exams WHERE module_id=? AND date>=? ORDER BY date', m.id, day), soon = ex && (Date.parse(ex.date) - L.dayStart()) / L.DAY <= c.rev_before;
      const due = setting('rev3_on') === '0' && since.length >= 4 && (soon || !lastRev || Date.now() - lastRev.sent_at > c.rev_days * L.DAY); // v2.45 replaced by «every doctor, every 3 lectures» (rev3.js) unless it's turned off
      if (due) { const subjCount = {}; for (const l of since) if (l.subject_id) subjCount[l.subject_id] = (subjCount[l.subject_id] || 0) + 1; const sid = Number(Object.entries(subjCount).sort((a, b) => b[1] - a[1])[0]?.[0]) || null;
        const { main, rest } = candidates(bid, sid), doc = main ? (main.ok ? main : rest.find(x => x.ok) || main) : null; // v2.46.10 nobody set for the subject → no random doctor
        const j = job('rev', bid, { name: `مراجعة ${m.name}${soon ? ' قبل الامتحان' : ''} (${since.length} محاضرة)`, covers: since.map(l => l.id), module_id: m.id, subject_id: sid, doctor_id: doc && doc.id }, { key: `rev:${m.id}:${since[since.length - 1].id}` });
        if (j) await tellAll(bid, `🔁 مسؤول المراجعات: مراجعة ${soon ? 'قبل امتحان' : 'دورية'} · دفعة ${b.code} · ${m.name}\nفيه ${since.length} محاضرة من غير مراجعة:\n${since.slice(0, 12).map(l => '• ' + l.name).join('\n')}${since.length > 12 ? '\n…' : ''}${doc ? `\n\nاقتراحي: ${dr(doc.name)}` : ''}`, { inline_keyboard: [...(doc ? [[{ text: `✅ ابعت المراجعة لـ ${doc.name.slice(0, 26)}`, callback_data: `ac:rs:${j.id}` }]] : []), [{ text: '⏭ مش دلوقتي', callback_data: `ac:rx:${j.id}` }]] }); }

    }
    for (const g of gaps(bid)) { const j = job('gap', bid, g, { key: g.plan ? `gap:${bid}:plan:${g.id}` : `gap:${bid}:${g.subject}:${g.kind}:${g.num || L.dayStr().slice(0, 7)}` });
        if (j) { const kbg = { inline_keyboard: [...(g.kind === 'missing' ? [[{ text: '♻️ اتشرحت قبل كده', callback_data: `ac:gq:${j.id}` }, { text: '🚫 ملغية', callback_data: `ac:gc:${j.id}` }]] : []), [{ text: '✓ تمام، عارف', callback_data: `ac:gx:${j.id}` }]] }; await tell(bid, `🔎 مسؤول المتابعة · دفعة ${b.code}\n${g.text}`, kbg); for (const fu of followers(bid)) if (!deciders(bid).some(x => String(x.tg_id) === String(fu.tg_id))) await bot().send(fu.tg_id, `🔎 محاضرة ناقصة · دفعة ${b.code}\n${g.text}`, { reply_markup: kbg }).catch(() => null);
          if (g.kind === 'missing') try { const LD = require('./leaders'); for (const ld of all('SELECT * FROM leaders WHERE batch_id=? AND active=1 AND tg_id IS NOT NULL', bid)) await LD.say(ld.tg_id, g.plan ? `🙏 يا ${ld.name}، ناقصنا محاضرة «${g.title}»${g.subject && g.subject !== '—' ? ` (${g.subject})` : ''}${g.date ? ` اللي كانت يوم ${g.date}` : ''}. لو نزلت ابعتهالنا هنا.` : `🙏 يا ${ld.name}، ناقصنا ${g.subject} Lec ${g.num}. لو نزلت ابعتهالنا هنا.`).catch(() => null); } catch {} } }
    const r = retention([bid])[0]; if (r && r.risk === 'high' && !r.last_done) { /* v2.51 between two modules: no alert (as before) */ const j = job('subs', bid, r, { key: `subs:${bid}:${L.dayStr().slice(0, 7)}:${r.day}` }); if (j) await tell(bid, `⚠️ مسؤول الاشتراكات: الاشتراكات في خطر · دفعة ${b.code}\nدلوقتي ${r.now}${r.week != null ? ` · الأسبوع ده ${r.week >= 0 ? '+' : ''}${r.week}` : ''}${r.month != null ? ` · الشهر ده ${r.month >= 0 ? '+' : ''}${r.month}` : ''}${r.fell && r.fell.length ? '\n' + r.fell.map(x => '📉 ' + x).join('\n') : ''}\nمحاضرات متأخرة ${r.late}/${r.lectures} · مشاكل ${r.problems}${r.negative ? ` · فيدباك سلبي ${r.negative}` : ''}\nالاقتراحات في الداشبورد ← فريق المتابعة ← الاشتراكات.`); }
  }
}
const pending = u => { ensure(); const ids = L.batchIds(u); return all(`SELECT j.*, b.code FROM ac_jobs j LEFT JOIN batches b ON b.id=j.batch_id WHERE j.status='pending' AND j.kind<>'daily'${ids ? ` AND (j.batch_id IN (${(ids.length ? ids : [0]).join(',')}) OR (j.kind IN ('svsend','nofile','clean') AND j.data LIKE '%"esc_to"%'))` : ''} ORDER BY j.id DESC LIMIT 200`).filter(j => !['coordinator', 'supervisor'].includes(u.role) || canDecide(u, j)) /* v2.50 an escalated decision shows for the other supervisors too */.map(j => ({ ...j, data: (d => (j.kind === 'nxshow' && !d.basis && j.lfile_id ? (() => { try { const f = one('SELECT * FROM lfiles WHERE id=?', j.lfile_id); return f ? { ...d, basis: nxBasis(f, null) } : d; } catch { return d; } })() : d))(JSON.parse(j.data || '{}')), file: j.lfile_id ? one('SELECT id, title, subject_id, subject_name, file_name, link, module_id, type FROM lfiles WHERE id=?', j.lfile_id) : null, lecture: j.lecture_id ? one('SELECT id, name, doctor_id FROM lectures WHERE id=?', j.lecture_id) : null, ...svExtra(j) })); };
// v2.50 the files to open, what the check found, and who was late (half an hour with no answer)
function svExtra(j) { if (!['svsend', 'nofile', 'clean'].includes(j.kind)) return {}; let d = {}; try { d = JSON.parse(j.data || '{}'); } catch { return {}; } const SV = require('./svhold');
  return { svfiles: j.kind === 'svsend' ? SV._shown(d).map((x, i) => ({ i, label: x.label, name: x.name })) : j.kind === 'nofile' ? ((d.d || {}).rq_files || []).map((x, i, a) => ({ i, label: a.length > 1 ? `📎 ملف ${i + 1}` : '📎 الملف', name: x.name })) : [], scan_line: j.kind !== 'clean' && d.scan && d.scan.ok ? SV.scanLine(d.scan) : '', esc_line: d.esc_at && !d.esc_quiet ? `⏰ اتأخرت عند ${deciders(j.batch_id).map(x => uname(x.id)).filter(Boolean).join(' و') || 'المشرف'} أكتر من ${SV.waitMin()} دقيقة، فراحت للمشرفين التانيين كمان (${L.localHM(d.esc_at)})` : '' }; }
const history = u => { ensure(); const ids = L.batchIds(u); return all(`SELECT j.id, j.kind, j.status, j.result, j.created_at, j.decided_at, j.decided_by, b.code FROM ac_jobs j LEFT JOIN batches b ON b.id=j.batch_id WHERE j.status<>'pending' AND j.kind<>'daily'${ids ? ` AND j.batch_id IN (${(ids.length ? ids : [0]).join(',')})` : ''} ORDER BY j.id DESC LIMIT 100`).map(j => ({ ...j, by: j.decided_by ? uname(j.decided_by) : 'تلقائي' })); };
// v2.45 a lecture added by hand with «فريق المتابعة يجهّزه»: clean → questions / explanation (batch settings) → to the doctor. Never blocks: any problem → the file goes as it is
// v2.50 the preparing itself (clean → questions / explanation as the batch is set), with no lecture yet: «⏳ عند المشرف» prepares first, so the supervisor approves the very copy the doctor gets
async function prepOut(files, x) { // x: { batch_id, name, subject_id, type, lecture_id?, ref }
  const path = require('node:path'), CLN = require('./clean'), G = require('./guide'), notes = [];
  let buf = files.lec.buf, name = files.lec.name || 'lecture.pdf', mime = files.lec.mime || 'application/pdf';
  try { const r = await CLN.cleanFile(buf, name, mime, { uni: (batch(x.batch_id) || {}).university_id, batch_id: x.batch_id, lfile_id: x.ref }); if (r && r.changed) { buf = r.buf; if (r.ext) name = name.replace(/\.[^.]+$/, '') + '.' + r.ext; if (r.mime) mime = r.mime; } if (r) notes.push(...(r.report || []).slice(0, 3)); } catch (e) { notes.push('⚠️ التنضيف: ' + e.message); }
  const title = CLN.cleanTitle(x.name); let out = { buf, name: CLN.cleanTitle(name.replace(/\.[^.]+$/, '')) + (path.extname(name) || '.pdf'), mime, field: 'lec_file', label: 'ملف المحاضرة' }, g = null;
  const cf = G.cfgOf(x.batch_id);
  if (cf.mode !== 'clean' && guideOn() && !aiHeld()) { try { const chips = [(one('SELECT name FROM subjects WHERE id=?', x.subject_id) || {}).name, x.type === 'practical' ? 'Practical' : x.type === 'revision' ? 'Revision' : null].filter(Boolean);
      g = await G.build({ buf, name: out.name, mime, title, chips, ...(x.lecture_id ? { lecture_id: x.lecture_id } : {}), batch_id: x.batch_id, bigOk: true }); if (!g || g.big || g.batch || g.status !== 'done') g = null; } catch (e) { notes.push('⚠️ الملف اتبعت نضيف من غير أسئلة/شرح: ' + e.message); } }
  const dO = g && G.docOut(g, title); if (dO) out = { buf: dO.buf, name: dO.name, mime: dO.mime, field: 'lec_file', label: G.fileAr(g) };
  return { out, g, doc: !!dO, notes, title };
}
async function prepManual(lid, files, uid) {
  ensure(); const fs = require('node:fs'), G = require('./guide'), B = bot();
  let l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l) return null;
  const { out, g, doc: withG, notes, title } = await prepOut(files, { batch_id: l.batch_id, name: l.name, subject_id: l.subject_id, type: l.type, lecture_id: l.id, ref: 'l' + l.id });
  if (withG) G.attach(g.id, l.id);
  try { if (l.lec_path) { fs.writeFileSync(l.lec_path, out.buf); run('UPDATE lectures SET lec_name=?, lec_mime=? WHERE id=?', out.name, out.mime, l.id); } } catch { /* keep the original */ }
  l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l) return null; // deleted meanwhile
  const fl = [out]; if (files.qsrc) fl.push({ ...files.qsrc, field: 'src_q_file', label: 'مرجع ملف الأسئلة' });
  await B.sendLecture(l, fl); run('UPDATE lectures SET team_done=? WHERE id=?', Date.now(), l.id);
  const by = one('SELECT * FROM users WHERE id=?', uid); if (by) await B.fileToSupervisor(one('SELECT * FROM lectures WHERE id=?', l.id), by).catch(() => null);
  const doc = one('SELECT name FROM users WHERE id=?', l.doctor_id) || {};
  if (by && by.tg_id) await B.send(by.tg_id, `📤 فريق المتابعة جهّز المحاضرة #${l.id} «${title}» وبعتها لـ ${dr(doc.name)} ✓${g ? `\n${G.fileAr(g)}: ${(JSON.parse(g.json || '{}').mcqs || []).length} سؤال` : ''}${notes.length ? '\n' + notes.join('\n') : ''}`).catch(() => null);
  return { ok: true, guide: g ? g.id : null };
}
// v2.45 «🚀 الفريق يكمّلها»: a file in any batch (also the manual ones): the doctor is chosen (or the suggested one), and the rest is automatic (clean → questions / explanation → review as set → to the doctor)
const sidOf = f => f.subject_id || (f.subject_name ? require('./subjmerge').canon((one('SELECT id FROM subjects WHERE lower(name)=lower(?)', f.subject_name) || {}).id) : null);
// v2.46 learned: the team chose the same doctor (instead of the suggested one) 2+ times for this subject in this batch → he is the suggestion now
function learnedDoctor(bid, sid) { ensure(); const r = one(`SELECT to_id, COUNT(*) n FROM ld_changes WHERE kind='doctor' AND batch_id=? AND ${sid ? 'subject_id=?' : 'subject_id IS NULL'} AND at>? GROUP BY to_id ORDER BY n DESC, MAX(at) DESC LIMIT 1`, ...(sid ? [bid, sid] : [bid]), Date.now() - 120 * L.DAY); return r && r.n >= 2 && one("SELECT 1 x FROM users WHERE id=? AND role='doctor' AND active=1", r.to_id) ? r : null; }
// v2.46.5 the subjects to choose from for a batch: its doctors' subjects, its modules', what it was taught
// v2.46.24 the subjects running now in a batch (its open modules) with their main + backup doctor: customer service sends a question to the main one straight away
function subjectDoctors(bid) { ensure(); let sids = [];
  try { sids = all("SELECT DISTINCT ms.subject_id id FROM module_subjects ms JOIN modules m ON m.id=ms.module_id WHERE m.batch_id=? AND m.status='open'", bid).map(r => r.id); } catch { /* */ }
  const subs = (sids.length ? sids.map(id => one('SELECT id, name FROM subjects WHERE id=? AND active=1', id)).filter(Boolean) : batchSubjects(bid).filter(x => one('SELECT 1 x FROM batch_doctors WHERE batch_id=? AND subject_id=?', bid, x.id))).sort((a, b) => a.name.localeCompare(b.name));
  return subs.map(x => { const c = candidates(bid, x.id), back = (c.rest || []).find(r => /احتياطي/.test(r.role || '')) || (c.main ? (c.rest || [])[0] : null); return { subject_id: x.id, subject: x.name, main: c.main ? { id: c.main.id, name: c.main.name } : null, backup: back ? { id: back.id, name: back.name } : null }; }).filter(x => x.main || x.backup); }
function batchSubjects(bid) { const ids = new Set();
  try { for (const r of all('SELECT DISTINCT subject_id FROM batch_doctors WHERE batch_id=?', bid)) ids.add(r.subject_id); } catch { /* */ }
  try { for (const r of all('SELECT DISTINCT ms.subject_id FROM module_subjects ms JOIN modules m ON m.id=ms.module_id WHERE m.batch_id=?', bid)) ids.add(r.subject_id); } catch { /* */ }
  for (const r of all('SELECT DISTINCT subject_id FROM lectures WHERE batch_id=? AND subject_id IS NOT NULL', bid)) ids.add(r.subject_id);
  const list = [...ids].filter(Boolean).map(id => one('SELECT id, name FROM subjects WHERE id=? AND active=1', id)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  return list.length ? list : all('SELECT id, name FROM subjects WHERE active=1 ORDER BY name'); }
function teamDoctors(f) { const sid = sidOf(f), { main, rest } = candidates(f.batch_id, sid), lr = learnedDoctor(f.batch_id, sid);
  let list = [main, ...rest].filter(Boolean).slice(0, main ? 8 : 40).map(x => ({ id: x.id, name: x.name, main: x === main, ok: !!x.ok, open: (x.avail || {}).open || 0 }));
  list = list.map(d => ({ ...d, role: ([main, ...rest].find(x => x && x.id === d.id) || {}).role || null }));
  if (lr) { const x = list.find(d => d.id === lr.to_id); if (x && !x.main) x.learned = lr.n; } // v2.46.10 the main doctor stays the suggestion; the one the team picked twice is only marked
  return list; }
function logChange(u, f, kind, from, to, reason) { ensure(); run('INSERT INTO ld_changes(lfile_id,kind,from_id,to_id,reason,by_id,at,batch_id,subject_id) VALUES(?,?,?,?,?,?,?,?,?)', f.id, kind, from || null, to || null, String(reason || '').slice(0, 500), u.id, Date.now(), kind === 'batch' ? to : f.batch_id, sidOf(f)); }
function changesView(u) { ensure(); const ids = L.batchIds(u), inB = ids ? ` AND c.batch_id IN (${(ids.length ? ids : [0]).join(',')})` : '';
  const nm = (k, id) => !id ? null : k === 'batch' ? (one('SELECT code FROM batches WHERE id=?', id) || {}).code : (one('SELECT name FROM users WHERE id=?', id) || {}).name;
  const list = all(`SELECT c.*, f.title, u.name by_name FROM ld_changes c LEFT JOIN lfiles f ON f.id=c.lfile_id LEFT JOIN users u ON u.id=c.by_id WHERE 1=1${inB} ORDER BY c.id DESC LIMIT 300`).map(c => ({ ...c, from_name: nm(c.kind, c.from_id), to_name: nm(c.kind, c.to_id) }));
  const learned = all(`SELECT c.batch_id, c.subject_id, c.to_id, COUNT(*) n FROM ld_changes c WHERE c.kind='doctor' AND c.at>?${inB} GROUP BY c.batch_id, c.subject_id, c.to_id HAVING n>=2 ORDER BY n DESC`, Date.now() - 120 * L.DAY).map(x => ({ n: x.n, batch: (one('SELECT code FROM batches WHERE id=?', x.batch_id) || {}).code, subject: x.subject_id ? subjName(x.subject_id) : null, doctor: (one('SELECT name FROM users WHERE id=?', x.to_id) || {}).name }));
  return { list, learned }; }
// v2.50 how a file is edited before the doctor, per academy (only the platform owner sets it): «auto» the platform cleans it (AI) · «manual» the team edits it by hand · «both»
const editMode = () => { const v = setting('file_edit_mode'); return ['auto', 'manual', 'both'].includes(v) ? v : 'auto'; };
const E = (m, status = 400, x = {}) => Object.assign(new Error(m), { status, ...x });
let edReady = 0; const edEnsure = () => { if (edReady === D.aid()) return; edReady = D.aid(); for (const [c, t] of [['edit_wait_at', 'INTEGER'], ['edit_wait_by', 'INTEGER'], ['edit_file_at', 'INTEGER'], ['edit_file_by', 'INTEGER'], ['edit_sent_at', 'INTEGER'], ['edit_how', 'TEXT']]) try { D.cur().exec(`ALTER TABLE lfiles ADD COLUMN ${c} ${t}`); } catch { /* there */ } };
async function teamGo(u, fid, did, x = {}) {
  ensure(); edEnsure(); const f = one('SELECT * FROM lfiles WHERE id=?', fid); if (!f) throw Object.assign(new Error('الملف مش موجود'), { status: 404 });
  if (!['new', 'sup'].includes(f.status)) throw Object.assign(new Error('الملف ده اتصرف فيه خلاص'), { status: 400 });
  if (!(u.role === 'admin' || ['supervisor', 'coordinator'].includes(u.role) && (L.batchIds(u) || []).includes(f.batch_id))) throw Object.assign(new Error('مش مسموح'), { status: 403 });
  if (!f.file_id && !f.path) throw Object.assign(new Error('ده لينك مش ملف: ابعته يدوي'), { status: 400 });
  // v2.50 «كمّل تلقائي» / «هعدل الملف بنفسي» / «الملف مش محتاج تعديل», as the academy allows
  const em = editMode(), ed = ['auto', 'manual', 'none'].includes(x.edit) ? x.edit : em === 'manual' ? null : 'auto';
  if (!x.again) {
    if (f.edit_wait_at && !f.edit_sent_at) throw E('الملف ده مستني النسخة المعدّلة: ارفعها من الملف نفسه، أو الغي «هعدل بنفسي» الأول');
    if (!ed) throw E('اختار: «هعدل الملف بنفسي» أو «الملف مش محتاج تعديل»', 400, { need_edit: true });
    if (ed === 'auto' && em === 'manual') throw E('التعديل في الأكاديمية دي يدوي: اختار «هعدل الملف بنفسي» أو «الملف مش محتاج تعديل»', 400, { need_edit: true });
    if (ed !== 'auto' && em === 'auto') throw E('التعديل اليدوي مش مفتوح للأكاديمية دي: دوس «كمّل تلقائي»');
    if (ed === 'none' && !x.sure) throw E('أكّد إن الملف مش محتاج تعديل وإنك راجعت كل الصفحات', 400, { need_sure: true }); }
  { const st = teamState(f), g0 = st && st.g;
    if (x.again && (st || guideNow({ lfile_id: f.id }))) return guideAgain(u, { lfile_id: f.id }, x.reason); // v2.46.10 a second guide: only with a reason (+ the supervisor)
    if (st) {
      throw Object.assign(new Error(st.msg), { status: 409, guide_exists: true }); } }
  // v2.46 another batch / not the suggested doctor → the reason is required and kept
  const reason = String(x.reason || '').trim();
  if (x.batch_id && Number(x.batch_id) !== f.batch_id) { const nb = Number(x.batch_id), ids = L.batchIds(u); if (ids && !ids.includes(nb)) throw Object.assign(new Error('الدفعة دي مش بتاعتك'), { status: 403 }); if (!one('SELECT 1 x FROM batches WHERE id=? AND active=1', nb)) throw Object.assign(new Error('الدفعة مش موجودة'), { status: 400 });
    if (reason.length < 3) throw Object.assign(new Error('اكتب سبب تغيير الدفعة'), { status: 400, need_reason: true }); logChange(u, f, 'batch', f.batch_id, nb, reason); run('UPDATE lfiles SET batch_id=?, module_id=NULL WHERE id=?', nb, f.id); Object.assign(f, one('SELECT * FROM lfiles WHERE id=?', f.id)); }
  { const sid = Number(x.subject_id) || sidOf(f); // v2.46.5 the subject is chosen first: the doctor follows from it
    if (!sid) throw Object.assign(new Error('اختار المادة الأول'), { status: 400, need_subject: true });
    if (Number(x.subject_id) && Number(x.subject_id) !== sidOf(f)) { const sn = one('SELECT name FROM subjects WHERE id=?', sid); if (!sn) throw Object.assign(new Error('المادة مش موجودة'), { status: 400 }); run('UPDATE lfiles SET subject_id=?, subject_name=? WHERE id=?', sid, sn.name, f.id); Object.assign(f, { subject_id: sid, subject_name: sn.name }); } }
  { const TY = require('./leaders').TYPES; if (x.type && TY[x.type] && x.type !== 'unknown' && x.type !== f.type) { run('UPDATE lfiles SET type=? WHERE id=?', x.type, f.id); f.type = x.type; } // v2.46.15 «مش عارف» → the team picks the kind before it goes on
    if (f.type === 'unknown') throw Object.assign(new Error('اختار نوع المحاضرة الأول (نظري / عملي / مراجعة)'), { status: 400, need_type: true }); }
  { const sug = teamDoctors(f).find(d => d.main); if (did && sug && Number(did) !== sug.id) { if (reason.length < 3) throw Object.assign(new Error(`اكتب سبب اختيار دكتور غير المقترح (${sug.name})`), { status: 400, need_reason: true }); logChange(u, f, 'doctor', sug.id, Number(did), reason); } }
  const ds = teamDoctors(f), d = did ? ds.find(x => x.id === Number(did)) || (one("SELECT id, name FROM users WHERE id=? AND role='doctor' AND active=1", did)) : ds.find(x => x.main && x.ok) || (ds.some(x => x.main) ? ds.find(x => x.ok) || ds[0] : null); // v2.46.10 nobody set for the subject → the team picks
  if (!d) throw Object.assign(new Error('مفيش دكتور أساسي للمادة دي: اختار الدكتور'), { status: 400 });
  { const NP = require('./nxplace'); NP.ensure(); if (!x.again && !x.place_skip && !x.place_new && NP.needPlace(one('SELECT * FROM lfiles WHERE id=?', f.id))) throw Object.assign(new Error('📍 اختار مكان النشر على نيرديو الأول'), { status: 400, need_place: true }); } // v2.46.24 a must in the first review
  try { run('UPDATE lfiles SET team_go_at=COALESCE(team_go_at,?), team_go_by=COALESCE(team_go_by,?) WHERE id=?', Date.now(), u.id, f.id); } catch { /* */ } // v2.46.7 the moment he pressed «كمّل تلقائي» (his task is done; the rest is the platform's)
  run('UPDATE lfiles SET doc_ok=?, wait_doc=NULL WHERE id=?', d.id, f.id); try { run("UPDATE ac_jobs SET status='done', decided_at=?, decided_by=?, result='الفريق يكمّلها' WHERE lfile_id=? AND kind IN ('docpick','pre','cmp','match') AND status='pending'", Date.now(), u.id, f.id); } catch { /* */ }
  if (ed === 'manual' && !x.again) { run('UPDATE lfiles SET edit_wait_at=?, edit_wait_by=?, edit_how=?, edit_file_at=NULL, edit_file_by=NULL, edit_sent_at=NULL WHERE id=?', Date.now(), u.id, 'manual', f.id); D.audit && D.audit(u.id, 'lfile_edit_wait', { id: f.id, doctor: d.id }); const aid0 = D.aid(); setImmediate(() => D.withAcademy(aid0, () => editAsk(u, f.id)).catch(() => null)); return { ok: true, doctor: d.name, manual: true }; } // v2.50 waits for his edited copy
  if (!x.again) run('UPDATE lfiles SET edit_how=?, edit_wait_at=NULL, edit_wait_by=NULL, edit_file_at=NULL, edit_file_by=NULL, edit_sent_at=NULL WHERE id=?', ed, f.id);
  const aid = D.aid(); setImmediate(() => D.withAcademy(aid, async () => { const f2 = one('SELECT * FROM lfiles WHERE id=?', f.id); if (f2) { if (ed === 'none' && !x.again) await skipClean(f2, `✔️ ${u.name}: الملف مش محتاج تعديل وراجع كل الصفحات`); else await cleanStep(f2, { noAsk: true }); } }).catch(e => console.error('team go', e.message))); /* v2.46.5 a file removed meanwhile is skipped */
  D.audit && D.audit(u.id, 'lfile_team', { id: f.id, doctor: d.id, edit: ed }); return { ok: true, doctor: d.name, edit: ed };
}
// v2.50 «الملف مش محتاج تعديل»: no cleaning (no AI on the file), the usual steps after it (the guide if the academy makes guides, the review, the doctor)
async function skipClean(f, why) {
  const title = require('./clean').cleanTitle(f.title || f.file_name || '');
  run('UPDATE lfiles SET clean_path=NULL, clean_name=?, clean_mime=?, clean_title=?, clean_report=?, guide_id=NULL WHERE id=?', f.file_name, f.mime, title, JSON.stringify({ report: [why], unsure: false, changed: false }), f.id);
  const f2 = one('SELECT * FROM lfiles WHERE id=?', f.id); if (guideOn() && (f2.file_id || f2.path)) return guideStep(f2); return approveStep(f2);
}
// v2.50 «هعدل الملف بنفسي»: his edited copy is uploaded on the file → «ابعت الملف ده للدكتور» → straight to the doctor (he edited it himself: no AI, no second review)
function editCan(u, f) { if (!(u.role === 'admin' || ['supervisor', 'coordinator'].includes(u.role) && (L.batchIds(u) || []).includes(f.batch_id))) throw E('مش مسموح', 403); }
async function editUpload(u, fid, file) {
  ensure(); edEnsure(); const f = one('SELECT * FROM lfiles WHERE id=?', fid); if (!f) throw E('الملف مش موجود', 404); editCan(u, f);
  if (!f.edit_wait_at || f.edit_sent_at) throw E('الملف ده مش مستني نسخة معدّلة'); if (!['new', 'sup'].includes(f.status)) throw E('الملف ده اتصرف فيه خلاص');
  if (!file || !file.buf || !file.buf.length) throw E('ارفع الملف المعدّل'); if (file.buf.length > 200 * 1024 * 1024) throw E('الملف أكبر من 200 ميجا');
  const fs = require('node:fs'), path = require('node:path'), dir = path.join(D.DATA_DIR, 'clean'); fs.mkdirSync(dir, { recursive: true });
  const ext = (String(file.name || '').match(/\.([a-z0-9]{2,5})$/i) || [, String(f.file_name || '').split('.').pop() || 'pdf'])[1].toLowerCase(), cp = path.join(dir, `a${D.aid()}-f${f.id}-hand-${Date.now()}.${ext}`); fs.writeFileSync(cp, file.buf);
  const title = require('./clean').cleanTitle(f.title || f.file_name || ''), cname = `${title.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80) || 'file'}.${ext}`;
  run('UPDATE lfiles SET clean_path=?, clean_name=?, clean_mime=?, clean_title=?, clean_report=?, guide_id=NULL, edit_file_at=?, edit_file_by=? WHERE id=?', cp, cname, file.mime || f.mime, title, JSON.stringify({ report: [`✍️ اتعدل بإيد ${u.name}`], unsure: false, changed: true }), Date.now(), u.id, f.id);
  D.audit && D.audit(u.id, 'lfile_edit_file', { id: f.id }); return { ok: true, name: cname };
}
async function editSend(u, fid) {
  ensure(); edEnsure(); const f = one('SELECT * FROM lfiles WHERE id=?', fid); if (!f) throw E('الملف مش موجود', 404); editCan(u, f);
  if (!f.edit_wait_at || f.edit_sent_at) throw E('الملف ده مش مستني نسخة معدّلة'); if (!f.edit_file_at || !f.clean_path) throw E('ارفع الملف المعدّل الأول');
  run('UPDATE lfiles SET edit_sent_at=? WHERE id=?', Date.now(), f.id); try { run("UPDATE ac_jobs SET status='done', decided_at=?, decided_by=?, result='اتعدل بإيد الفريق' WHERE lfile_id=? AND kind IN ('clean','docpick','pre','cmp','match') AND status='pending'", Date.now(), u.id, f.id); } catch { /* */ }
  D.audit && D.audit(u.id, 'lfile_edit_send', { id: f.id });
  // v2.50 «⏳ عند المشرف»: the copy edited by hand goes to the batch supervisor first (his own copy / the admin's go straight on)
  if (require('./svhold').needs(u, f.batch_id, true, {})) { await approveStep(one('SELECT * FROM lfiles WHERE id=?', f.id), null, `✍️ نسخة اتعدلت بإيد ${u.name}`, { sup: true, direct: true }); return { ok: true, pending: true, msg: '⏳ النسخة المعدّلة عند المشرف، أول ما يوافق هتروح للدكتور' }; }
  await assign(one('SELECT * FROM lfiles WHERE id=?', f.id), { direct: true });
  const d = f.doc_ok ? one('SELECT name FROM users WHERE id=?', f.doc_ok) : null; return { ok: true, doctor: d ? d.name : null };
}
// v2.50 the bot side: «ابعت نسختك المعدّلة رد على الرسالة دي» (kept so his reply finds the file), his file → kept → «ابعت الملف ده للدكتور»
async function editAsk(u, fid) { if (!u || !u.tg_id) return null; const f = one('SELECT id, title, file_name FROM lfiles WHERE id=?', fid); if (!f) return null;
  const r = await bot().send(u.tg_id, `✍️ «${f.title || f.file_name || ''}» مستني نسختك المعدّلة.\nابعت الملف المعدّل رد (Reply) على الرسالة دي، أو ارفعه من الداشبورد ← 📥 الملفات الواردة ← الملف ده.`).catch(() => null);
  if (r && r.message_id) { D.cur().exec('CREATE TABLE IF NOT EXISTS ed_ask(chat TEXT NOT NULL, msg_id INTEGER NOT NULL, fid INTEGER NOT NULL, at INTEGER, PRIMARY KEY(chat, msg_id))'); run('INSERT OR REPLACE INTO ed_ask(chat,msg_id,fid,at) VALUES(?,?,?,?)', String(u.tg_id), r.message_id, fid, Date.now()); }
  return r; }
async function editFromBot(u, fid, m, chat) {
  const b = bot(), d = m.document; try {
    if (d.file_size && d.file_size > 19.5 * 1024 * 1024) return b.send(chat, '⚠️ الملف أكبر من 20 ميجا، والبوت مش بيقدر ينزّله. ارفعه من الداشبورد ← 📥 الملفات الواردة.');
    const buf = await b.dlFile(d.file_id); if (!buf) return b.send(chat, '⚠️ مقدرتش أنزّل الملف، ابعته تاني أو ارفعه من الداشبورد.');
    const r = await editUpload(u, fid, { buf, name: d.file_name || 'file.pdf', mime: d.mime_type || 'application/pdf' }), f = one('SELECT title, doc_ok FROM lfiles WHERE id=?', fid), dn = f && f.doc_ok ? (one('SELECT name FROM users WHERE id=?', f.doc_ok) || {}).name : null;
    return b.send(chat, `✓ نسختك المعدّلة لـ «${f.title || ''}» اتحفظت (${r.name}).\nأبعتها${dn ? ` لـ ${dr(dn)}` : ' للدكتور'}؟`, { reply_markup: { inline_keyboard: [[{ text: '📨 ابعت الملف ده للدكتور', callback_data: `ldf:es:${fid}` }], [{ text: '✖️ لسه، هبعت نسخة تانية', callback_data: `ldf:ex:${fid}` }]] } });
  } catch (e) { return b.send(chat, `⚠️ ${e.message}`); } }
function editCancel(u, fid) { ensure(); edEnsure(); const f = one('SELECT * FROM lfiles WHERE id=?', fid); if (!f) throw E('الملف مش موجود', 404); editCan(u, f); if (!f.edit_wait_at || f.edit_sent_at) throw E('الملف ده مش مستني نسخة معدّلة');
  run('UPDATE lfiles SET edit_wait_at=NULL, edit_wait_by=NULL, edit_file_at=NULL, edit_file_by=NULL, edit_how=NULL, team_go_at=NULL, team_go_by=NULL, clean_path=CASE WHEN clean_path LIKE ? THEN NULL ELSE clean_path END WHERE id=?', '%-hand-%', f.id); D.audit && D.audit(u.id, 'lfile_edit_cancel', { id: f.id }); return { ok: true }; }
function editWaiting(u) { ensure(); edEnsure(); const ids = L.batchIds(u), inB = ids ? ` AND f.batch_id IN (${(ids.length ? ids : [0]).join(',')})` : '';
  return all(`SELECT f.id, f.title, f.batch_id, b.code batch, f.edit_wait_at, f.edit_file_at, u.name by_name FROM lfiles f LEFT JOIN batches b ON b.id=f.batch_id LEFT JOIN users u ON u.id=f.edit_wait_by WHERE f.edit_wait_at IS NOT NULL AND f.edit_sent_at IS NULL AND f.status IN ('new','sup')${inB} ORDER BY f.edit_wait_at`); }
// v2.46 «🧽 فيه لوجو أو اختصار فاتك» from the review: a short name / abbreviation is learned for the university, the slide is cleaned again, the guide pictures are made again, the review comes back
async function fixMissed(u, jid, slide, hint) {
  ensure(); const j = one('SELECT * FROM ac_jobs WHERE id=?', jid), f = j && j.lfile_id ? one('SELECT * FROM lfiles WHERE id=?', j.lfile_id) : null; if (!f) throw Object.assign(new Error('الملف مش موجود'), { status: 404 });
  if (j.status !== 'pending') throw Object.assign(new Error('الملف ده اتبعت خلاص'), { status: 400 });
  const fs = require('node:fs'), path = require('node:path'), CLN = require('./clean'), b = batch(f.batch_id), uni = b && b.university_id;
  // words written in the hint that look like a name / abbreviation → the university's other names
  const toks = [...new Set([...String(hint).matchAll(/«([^»]{2,60})»|"([^"]{2,60})"|\b([A-Z][A-Z0-9&\-]{1,9})\b/g)].map(m => (m[1] || m[2] || m[3] || '').trim()).filter(t => t.length >= 2 && !/^(PDF|PPT|LOGO)$/i.test(t)))];
  if (uni && toks.length) { CLN.ensureAliases(); const cur = String((one('SELECT aliases FROM universities WHERE id=?', uni) || {}).aliases || ''); run('UPDATE universities SET aliases=? WHERE id=?', [...new Set([...cur.split(/[\n,،]+/).map(x => x.trim()).filter(Boolean), ...toks])].join('\n').slice(0, 2000), uni); CLN.resetCache(); }
  const buf = await cleanBuf(f); if (!buf) throw Object.assign(new Error('مفيش ملف'), { status: 400 });
  const name = (f.clean_path && f.clean_name) || f.file_name || 'file', mime = (f.clean_path && f.clean_mime) || f.mime;
  const r = await CLN.fixSlide(buf, name, mime, slide, hint, { uni, batch_id: f.batch_id, lfile_id: 'f' + f.id });
  if (r.changed && r.buf) { const dir = path.join(D.DATA_DIR, 'clean'); fs.mkdirSync(dir, { recursive: true }); const ext = r.ext || (String(name).split('.').pop() || 'bin'), cp = path.join(dir, `a${D.aid()}-f${f.id}-${Date.now()}.${ext}`); fs.writeFileSync(cp, r.buf);
    let cr = {}; try { cr = JSON.parse(f.clean_report || '{}'); } catch { /* */ } cr.report = [...(cr.report || []), ...r.report, toks.length ? `اتضاف للجامعة: ${toks.join('، ')}` : null].filter(Boolean);
    run('UPDATE lfiles SET clean_path=?, clean_name=?, clean_mime=?, clean_report=? WHERE id=?', cp, String(name).replace(/\.[^.]+$/, '') + '.' + ext, r.mime || mime, JSON.stringify(cr), f.id);
    const d = JSON.parse(j.data || '{}'), G = require('./guide'); if (d.guide_id) await G.reslide(d.guide_id, r.buf, name, r.mime || mime).catch(e => console.error('reslide', e.message)); }
  D.audit && D.audit(u.id, 'logo_missed', { lfile: f.id, slide, hint: String(hint).slice(0, 200) });
  const nf = one('SELECT * FROM lfiles WHERE id=?', f.id), d = JSON.parse(j.data || '{}'), g = d.guide_id ? require('./guide').get(d.guide_id) : null;
  if (u.tg_id) await reviewSend(nf, j, g && g.status === 'done' ? g : null, nf.clean_title || nf.title, r.report, [u], null).catch(() => null);
  return { ok: r.changed, report: r.report };
}
module.exports = { prepOut, _nofileAsk: (...a) => nofileAsk(...a), _cleanAsk: (...a) => cleanAsk(...a), uname: id => uname(id), editAsk, editFromBot, editMode, edEnsure, skipClean, editUpload, editSend, editCancel, editWaiting, subjectDoctors, videoArrived, nxBasis, nxVisible, nxStaleOf, nxStaleTick, dupOk, dupReview, teamState, guideAgain, guideNow, guideBusyMsg, tellAll, markGap, gapMarks, nofileRequest, NOFILE, setting, okOn, autoCheck, autoProblem, nxShowStart, nxCands, nxState, canDecide, sendWhy, batchSubjects, sidOf, fixMissed, learnedDoctor, logChange, changesView, teamDoctors, teamGo, prepManual, _job: (...a) => job(...a), followers, deciders, cmpStep, cmpOn, levels, LEVEL_DEF, hiddenSubjects, removeSubject, matchTh, matchFile, textOfRef, askDoctor, mergePlan, reviewMode, reviewEscalate, docText, guideStep, approveStep, guideOn, _modLectures: (b, m) => modLectures(b, m), aiHeld, aiHold, waiting, aiWaitTick, aiWaitAction, onAiCb, tell, summaryPdf, scrub, _deciders: bid => deciders(bid), privChan, summaryText, summaryDoc, brandOf, extractPlan, parsePlanText, savePlan, plan, cleanStep, dr, ensure, cfg, set, DEF_RULES, isAuto, batch, mapping, setMapping, candidates, onFile, assign, sendTo, decide, onTeamCb, reviewQ, onDelivered, tryUpload, contentBlocks, docText, lecNum, bank, sendBank, summarize, studyPlan, gaps, retention, retentionIdeas, tick, pending, history };
