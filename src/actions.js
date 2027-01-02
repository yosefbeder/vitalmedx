'use strict';
// Actions shared by the dashboard (server.js) and the Telegram bot (bot.js).
const { one, all, run, audit } = require('./db'); const D = require('./db');
const L = require('./logic');

class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const fail = (code, msg) => { throw new HttpError(code, msg); };
const int = v => (v === '' || v == null ? null : Number.parseInt(v, 10));
const real = v => (v === '' || v == null ? null : Number(v));
const str = (v, max = 4000) => (v == null ? null : String(v).trim().slice(0, max));
const req1 = (v, name) => { if (v == null || v === '' || Number.isNaN(v)) fail(400, `${name} مطلوب`); return v; };
const canBatch = (u, bid) => { const ids = L.batchIds(u); return u.role !== 'doctor' && (!ids || ids.includes(Number(bid))); };

// covers: lecture ids of the same batch a revision is about
function parseCovers(raw, bid) {
  const ids = (Array.isArray(raw) ? raw : String(raw || '').split(/[,\s]+/)).map(Number).filter(Boolean);
  if (!ids.length) return [];
  return all(`SELECT id FROM lectures WHERE batch_id=? AND id IN (${ids.map(() => '?').join(',')})`, bid, ...ids).map(r => r.id);
}

let dupCols = false; function ensureDupCols() { if (dupCols) return; for (const c of ['lec_sha TEXT', 'dup_note TEXT']) { try { run(`ALTER TABLE lectures ADD COLUMN ${c}`); } catch {} } try { run('CREATE INDEX IF NOT EXISTS lec_sha_i ON lectures(lec_sha)'); } catch {} dupCols = true; }
async function createLecture(u, body, files = {}) {
  const bot = require('./bot');
  // v2.46.24 «📚 طلب مراجعة»: its files (saved when it was asked) go to the doctor as they are; the first one is the lecture's file, the rest come with it
  const rq = Array.isArray(body.rq_files) ? body.rq_files.filter(x => x && x.path && require('node:fs').existsSync(x.path)) : [];
  const lecFromRq = !!(rq.length && !files.lec); // v2.50 kept as it is when it waits for the supervisor
  if (rq.length && !files.lec) { files = { ...files, lec: { buf: require('node:fs').readFileSync(rq[0].path), name: rq[0].name || 'file', mime: rq[0].mime || 'application/octet-stream' } }; body = { ...body, prep: 'self' }; }
  if (!['admin', 'coordinator', 'supervisor'].includes(u.role)) fail(403, 'مش مسموح');
  const bid = req1(int(body.batch_id), 'الدفعة'); if (!canBatch(u, bid)) fail(403, 'الدفعة دي مش بتاعتك');
  const did = req1(int(body.doctor_id), 'الدكتور'); const doc = one('SELECT u.*, d.* FROM users u JOIN doctors d ON d.user_id=u.id WHERE u.id=? AND u.active=1', did) || fail(400, 'الدكتور مش موجود');
  const type = body.type in L.TYPES ? body.type : fail(400, 'النوع غلط');
  const kind = body.kind in L.KINDS ? body.kind : 'new';
  const name = req1(str(body.name, 200), 'اسم المحاضرة');
  const price = kind === 'repeat' ? (real(body.price) ?? fail(400, 'اكتب سعر المحاضرة المعادة بإيدك')) : (real(body.price) ?? doc[`price_${type}`]);
  if (!(price >= 0)) fail(400, 'السعر غلط');
  const base = kind === 'repeat' ? null : doc[`price_${type}`], preason = str(body.price_reason, 300); // v2.42 a price different from the doctor's needs a reason
  if (base != null && real(body.price) != null && Number(price) !== Number(base) && !preason) fail(400, `اكتب سبب السعر (سعر الدكتور ${base})`);
  const covers = type === 'revision' ? parseCovers(body.covers, bid) : [];
  const coord = u.role === 'coordinator' ? u.id : (one('SELECT coordinator_id FROM batches WHERE id=?', bid) || {}).coordinator_id || u.id;
  const av = L.docAvail(did); if (av.suspended) fail(400, `${doc.name} مش متاح في الوقت الحالي (متعلّق مؤقتًا${av.suspended.reason ? `: ${av.suspended.reason}` : ''}). اختار دكتور تاني.`);
  const warn = L.availNote(av, doc.name);
  if (warn && !(body.force === true || body.force === '1' || body.force === 1)) { const e = new HttpError(409, warn + '. تبعت المحاضرة برضه؟'); e.warn = true; throw e; }
  const subj = int(body.subject_id) || null; if (subj && !one('SELECT 1 FROM subjects WHERE id=?', subj)) fail(400, 'المادة مش موجودة');
  // v2.43 a theory lecture always needs a questions file from the doctor, UNLESS its file came with the questions already under the slides (the automatic guide) or someone exempted it on purpose
  // v2.46.10 notes mode: every lecture needs the doctor's notes, unless the doctor is exempted or the lecture is (with who)
  const NO = L.notesOn(), noq = NO ? (!!doc.notes_exempt || body.no_notes === true || body.no_notes === '1') : body.no_q === true || body.no_q === '1' || body.no_q === 'on' || (type !== 'theory' && require('./db').setting('q_required') !== '1'), t0 = Date.now(), pr = Math.max(0, Math.min(3, int(body.priority) ?? 1));
  // v2.46.12 the same file twice for the same batch is never stopped: whoever sends it sees «sent before to Dr X (state)» and chooses; a deleted lecture doesn't count. From the team's automatic sending it only notes it.
  const lsha = files.lec && files.lec.buf ? require('node:crypto').createHash('sha256').update(files.lec.buf).digest('hex') : null, lfid = int(body.lfile_id) || null; let dupNote = null;
  { ensureDupCols(); const prevL = (lfid && (() => { const f = one('SELECT lecture_id FROM lfiles WHERE id=?', lfid); return f && f.lecture_id ? one('SELECT * FROM lectures WHERE id=? AND batch_id=?', f.lecture_id, bid) : null; })()) || (lsha && one('SELECT * FROM lectures WHERE lec_sha=? AND batch_id=? ORDER BY id DESC LIMIT 1', lsha, bid));
    if (prevL) { const dn = one('SELECT name FROM users WHERE id=?', prevL.doctor_id) || {}, st = prevL.video_ok_at ? '✅ اتشرحت واتعتمدت' : prevL.video_at ? '🎥 الدكتور سلّم ومستنية الاعتماد' : '⏳ لسه عند الدكتور', when = new Date(prevL.sent_at || prevL.created_at || Date.now()).toISOString().slice(0, 10);
      const go = body.force_dup === true || body.force_dup === '1' || body.force_dup === 1 || lfid || body.review_req; // v2.46.24 a review is on files sent before, on purpose
      if (!go) { const e = new HttpError(409, `⚠️ الملف ده اتبعت قبل كده لنفس الدفعة: «${prevL.name}» لـ ${dn.name || 'دكتور'} يوم ${when} · ${st}. لو عايز تبعته برضو دوس «كمّل».`);
        e.dup = { id: prevL.id, name: prevL.name, doctor: dn.name || null, state: st, when, can: true }; throw e; }
      dupNote = `اتبعت قبل كده لـ ${dn.name || 'دكتور'} (#${prevL.id}) · ${lfid ? 'من الفريق' : 'كمّل ' + u.name}${str(body.dup_why, 300) ? ': ' + str(body.dup_why, 300) : ''}`; }
    const other = lsha ? one('SELECT l.id, b.code FROM lectures l JOIN batches b ON b.id=l.batch_id WHERE l.lec_sha=? AND l.batch_id<>? ORDER BY l.id DESC LIMIT 1', lsha, bid) : null; if (other) body._other = `اتشرح قبل كده لدفعة ${other.code} (#${other.id})`; }
  // v2.46.11 every lecture gets its module: the one running for the batch (by the subject when several run together); several → the follower / supervisor picks
  let autoMid = null; if (!int(body.module_id)) { const MR = require('./modules').moduleFor(bid, subj, Date.now(), true); if (MR.id) autoMid = MR.id; else if (MR.choices.length > 1 && !body.no_module) { const e = new HttpError(409, `فيه ${MR.choices.length} موديولات شغالين للدفعة دي: اختار المحاضرة تبع أنهي موديول (${MR.choices.map(m => m.name).join('، ')})`); e.need_module = true; e.choices = MR.choices; throw e; } }
  // v2.45 «فريق المتابعة يجهّزه» (the default): the file is cleaned and prepared (questions / explanation as the batch is set) and then sent to the doctor
  const teamOn = files.lec && !u.ac && body.prep !== 'self' && body.prep !== undefined ? true : files.lec && !u.ac && body.prep === undefined && process.env.VMX_MANUAL_PREP !== '0' && require('./db').setting('manual_prep') !== '0';
  // v2.50 «⏳ محاضرات منتظرة الموافقة»: a lecture with a file waits for the batch supervisor (his own sends and the admin's are the approval); the lecture is made when it's approved
  if (require('./svhold').needs(u, bid, !!(files.lec || files.qsrc), body)) return require('./svhold').hold(u, { bid, did, doc, body, files, lecFromRq, teamOn, name, type, kind, mid: int(body.module_id) || autoMid || null });
  const r = run('INSERT INTO lectures(id,batch_id,doctor_id,coordinator_id,type,kind,name,price,sent_at,no_q,q_at,q_ok_at,priority,covers) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', D.nextId('lectures'),
    bid, did, coord, type, kind, name, price, t0, noq ? 1 : 0, noq ? t0 : null, noq ? t0 : null, pr, covers.length ? JSON.stringify(covers) : null);
  if (NO && noq) run('UPDATE lectures SET no_notes_by=?, no_notes_at=?, no_notes_why=? WHERE id=?', u.id, t0, doc.notes_exempt ? 'الدكتور معفي من النوتس' : str(body.no_notes_why, 300) || 'من غير نوتس', Number(r.lastInsertRowid));
  const mid = int(body.module_id) || autoMid || null;
  if (mid) { require('./modules').ensure(); const m = one("SELECT * FROM modules WHERE id=? AND batch_id=? AND status='open'", mid, bid); if (!m) fail(400, 'الموديول ده مش في الدفعة دي أو اتقفل'); run('UPDATE lectures SET module_id=?, show_module=? WHERE id=?', mid, (body.show_module === true || body.show_module === '1' || body.show_module === 'on' || body.show_module === 1) ? 1 : 0, Number(r.lastInsertRowid)); }
  const l = one('SELECT * FROM lectures WHERE id=?', Number(r.lastInsertRowid));
  run('UPDATE lectures SET created_by=?, lec_sha=?, dup_note=? WHERE id=?', u.id, lsha, dupNote, l.id); if (lfid) run('UPDATE lfiles SET lecture_id=? WHERE id=? AND (lecture_id IS NULL OR lecture_id NOT IN (SELECT id FROM lectures))', l.id, lfid); /* v2.46.12 the old one deleted → the file points at the new one */ if (preason) run('UPDATE lectures SET price_reason=? WHERE id=?', preason, l.id);
  if (int(body.parts) > 1) run('UPDATE lectures SET parts=? WHERE id=?', Math.min(5, int(body.parts)), l.id);
  { const nt = str(body.doc_note, 1500); if (nt) { run('UPDATE lectures SET doc_note=? WHERE id=?', nt, l.id); l.doc_note = nt; } } // v2.46.24
  if (subj || warn) run('UPDATE lectures SET subject_id=?, forced=? WHERE id=?', subj, warn, l.id);
  if (files.lec) { // keep the lecture file on the server too, so the doctor can get it again any time
    const path = require('node:path'), fs = require('node:fs'), aid = require('./db').aid(), dir = path.join(require('./db').DATA_DIR, 'attachments', ...(aid === 1 ? [] : [`a${aid}`]));
    fs.mkdirSync(dir, { recursive: true }); const fp = path.join(dir, `lec-${l.id}-${String(files.lec.name || 'file').replace(/[^\w.\-]+/g, '_').slice(-60)}`);
    fs.writeFileSync(fp, files.lec.buf); run('UPDATE lectures SET lec_path=?, lec_name=?, lec_mime=? WHERE id=?', fp, files.lec.name || 'file', files.lec.mime || 'application/octet-stream', l.id);
  }
  if (teamOn) { require('./autocoord').ensure(); run('UPDATE lectures SET team_at=? WHERE id=?', Date.now(), l.id); const aid = require('./db').aid();
    setImmediate(() => require('./db').withAcademy(aid, () => require('./autocoord').prepManual(l.id, files, u.id)).catch(e => console.error('prep manual', e.message)));
    return { id: l.id, team: true, doctor: doc.name, jumped: 0, delivered_to_bot: null, ...(body._other ? { other_batch: body._other } : {}) }; }
  const fl = [];
  if (files.lec) fl.push({ ...files.lec, field: 'lec_file', label: rq.length > 1 ? `📎 ملف 1 من ${rq.length}` : 'ملف المحاضرة' });
  if (rq.length) { const fs = require('node:fs'); try { fs.rmSync(rq[0].path, { force: true }); } catch { /* kept as the lecture's file */ }
    rq.slice(1).forEach((x, i) => { const id = Number(run('INSERT INTO lecture_files(lecture_id,n,path,name,mime) VALUES(?,?,?,?,?)', l.id, i + 2, x.path, x.name || 'file', x.mime || null).lastInsertRowid); try { fl.push({ buf: fs.readFileSync(x.path), name: x.name || 'file', mime: x.mime, field: null, lf_id: id, label: `📎 ملف ${i + 2} من ${rq.length}` }); } catch { /* gone */ } }); }
  if (files.qsrc) fl.push({ ...files.qsrc, field: 'src_q_file', label: 'مرجع ملف الأسئلة' });
  const sent = await bot.sendLecture(l, fl);
  if (files.lec && !u.ac && !body.review_req && !body.sv_ok) await bot.fileToSupervisor(one('SELECT * FROM lectures WHERE id=?', l.id), u).catch(e => console.error('file review', e.message));
  if (body.sv_ok) { try { run('UPDATE lectures SET fr_sent_at=?, fr_at=?, fr_ok=1, fr_by=? WHERE id=?', Number(body.sv_at) || t0, Date.now(), int(body.sv_ok), l.id); } catch (e) { console.error('sv review', e.message); } } // v2.50 the supervisor's approval before the doctor = his look at the file
  const today = all('SELECT COUNT(*) n FROM lectures WHERE doctor_id=? AND sent_at>=?', did, L.dayStart())[0].n;
  try { require('./leaders').onLecture(one('SELECT * FROM lectures WHERE id=?', l.id)); } catch (e) { console.error('leaders link', e.message); }
  // v2.42 the same content sent again (to this doctor or another one): the supervisor knows right away, before the second doctor starts
  if (files.lec && !u.ac && !body.review_req && require('./db').setting('cmp_v2') !== '0') { const aid = require('./db').aid(); setImmediate(() => require('./db').withAcademy(aid, async () => { try {
    const X = require('./docindex'), r = await X.compare('l' + l.id), x = r && r.ok && r.current.find(m => m.ref[0] === 'l' && (m.inflight || m.video));
    if (x && (x.content >= r.th.review || x.same_file)) { const b = one('SELECT code, supervisor_id FROM batches WHERE id=?', l.batch_id) || {}, sup = b.supervisor_id && one('SELECT tg_id FROM users WHERE id=? AND active=1', b.supervisor_id);
      const t = `⚠️ محاضرة اتبعتت بنفس محتوى محاضرة تانية\n#${l.id} «${l.name}» · ${b.code || ''} · ${doc.name}\nشبه: ${X.line(x)}\nلو مكررة امسحها قبل ما الدكتور يبدأ.`;
      if (sup && sup.tg_id) await bot.send(sup.tg_id, t, { reply_markup: { inline_keyboard: [[{ text: '🗑 امسح المحاضرة الجديدة', callback_data: `lx:${l.id}` }]] } }).catch(() => null); else await bot.sendAdmin(t).catch(() => null); }
  } catch (e) { console.error('dup check', e.message); } })); }
  // v2.29 a more important lecture jumped ahead of older ones: tell the doctor the new order and that waiting ones won't count as late
  let jumped = 0; try { const q = L.queueSort(all('SELECT * FROM lectures WHERE doctor_id=? AND (video_at IS NULL OR (no_q=0 AND q_at IS NULL))', did)), pos = q.findIndex(x => x.id === l.id);
    jumped = q.slice(pos + 1).filter(x => x.sent_at < l.sent_at).length;
    const du = one('SELECT tg_id FROM users WHERE id=?', did);
    if (jumped && du && du.tg_id) await bot.send(du.tg_id, `🔝 المحاضرة الجديدة #${l.id} أهم، فجت قبل ${jumped === 1 ? 'محاضرة' : jumped + ' محاضرات'} كانت عندك.\nالترتيب الجديد (من المشرف):\n${q.slice(0, 8).map((x, i) => `${i + 1}) #${x.id} ${x.name}`).join('\n')}\n\nاشرح بالترتيب ده. المحاضرات اللي اتأخرت عشان قبلها محاضرات أهم مش هيتحسب عليك فيها تأخير، طول ما إنت ماشي على الريت اليومي بتاعك (${doc.capacity} في اليوم).`).catch(() => null); } catch (e) { console.error('queue notice', e.message); }
  return { id: l.id, ...(body._other ? { other_batch: body._other } : {}), jumped, delivered_to_bot: sent, over_capacity: today > doc.capacity, left: Math.max(0, doc.capacity - today), doctor: doc.name };
}

// delete a lecture: the manager any time; the batch's supervisor and follower (v2.46.21) any lecture of their batches, asked first if the video came
// v2.46.5 why the delete button isn't there (shown instead of nothing)
function cancelWhy(u, l) { if (!l || canCancel(u, l)) return null; if (l.settlement_id) return 'الدكتور اتحاسب عليها خلاص، فمش بتتمسح'; if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) return null;
  if (l.self_rev) return 'مراجعة الدكتور بعتها بنفسه واتوافق عليها'; return 'مش من دفعاتك'; }
function canCancel(u, l) {
  if (!l || l.settlement_id) return false;
  if (u.role === 'admin') return true;
  if (!['coordinator', 'supervisor'].includes(u.role) || !canBatch(u, l.batch_id)) return false;
  if (l.self_rev) return !l.video_ok_at && !l.q_ok_at; // a revision the doctor sent by himself: the batch staff may refuse it until they approve it
  if (u.role === 'supervisor' || u.role === 'coordinator') return true; // v2.46.21 the batch follower too, like the supervisor · v2.41 a supervisor can delete any lecture sent to a doctor in his batches (with a warning if the video came)
  return false;
}
async function cancelLecture(u, l, opts = {}) {
  if (l.settlement_id) fail(400, 'المحاضرة دي دخلت في حساب اتقفل، مينفعش تتمسح');
  if (['supervisor', 'coordinator'].includes(u.role) && l.video_at && !opts.force && !l.self_rev) fail(409, 'الدكتور سلّم الفيديو بالفعل. لو متأكد إنك عايز تمسحها أكّد تاني.');
  if (!canCancel(u, l)) fail(403, l.self_rev ? 'المراجعة دي اتعتمدت خلاص، مسحها من المدير بس.' : l.created_by !== u.id ? 'تقدر تمسح المحاضرات اللي إنت باعتها بس. كلّم المدير.' : 'الدكتور سلّم حاجة في المحاضرة دي، مينفعش تتمسح غير من المدير.');
  const msgs = all('SELECT chat, msg_id FROM lecture_msgs WHERE lecture_id=?', l.id);
  run('UPDATE tickets SET lecture_id=NULL WHERE lecture_id=?', l.id); require('./autopen').cancelAuto('lecture_id=? AND ticket_id IS NULL', l.id);
  // v2.53 «🗑 سجل المحذوفات»: the lecture as it was + its files kept (who, when, why)
  { let lf = []; try { lf = all('SELECT * FROM lecture_files WHERE lecture_id=?', l.id); } catch { /* */ } const row = one('SELECT * FROM lectures WHERE id=?', l.id) || l;
    try { require('./trash').add('lecture', row, [{ path: row.lec_path, name: row.lec_name || row.name }, ...lf.map(x => ({ path: x.path, name: x.name || x.file_name || null }))], u, opts.reason); } catch (e) { console.error('trash lecture', e.message); try { for (const x of lf) if (x.path) require('node:fs').rmSync(x.path, { force: true }); } catch { /* */ } } }
  run('DELETE FROM price_log WHERE lecture_id=?', l.id); run('DELETE FROM lecture_msgs WHERE lecture_id=?', l.id); try { run('DELETE FROM lecture_files WHERE lecture_id=?', l.id); } catch { /* */ } run('DELETE FROM lectures WHERE id=?', l.id);
  audit(u.id, 'lecture_cancel', { lecture: l.id, name: l.name, doctor: l.doctor_id, reason: opts.reason || null });
  // v2.46.15 its leader file goes back to the team (it was left «اتبعتت للدكتور» pointing at a lecture that is gone)
  try { require('./leaders').ensure(); for (const f of all("SELECT id, title, batch_id, sup_at FROM lfiles WHERE lecture_id=?", l.id)) { run("UPDATE lfiles SET status=?, lecture_id=NULL, doc_at=NULL, doc_by=NULL, team_go_at=NULL, team_go_by=NULL WHERE id=?", f.sup_at ? 'sup' : 'new', f.id);
      require('./autocoord').tellAll(f.batch_id, `↩️ المحاضرة #${l.id} «${l.name}» اتمسحت، فالملف ${f.id} «${f.title || ''}» رجع للملفات الواردة. ابعته تاني أو اقفله.`).catch(() => null); } } catch (e) { console.error('cancel lfile', e.message); }
  try { run('DELETE FROM nerdio_jobs WHERE lecture_id=?', l.id); } catch { /* no table */ } try { run('DELETE FROM nx_check WHERE lecture_id=?', l.id); } catch { /* no table */ }
  require('./bot').lectureCancelled(l, msgs).catch(e => console.error('cancel notify', e));
  return { ok: true };
}

// a doctor sends a revision by himself, to a coordinator he picks by name
function revCoordinators(doc) {
  const mine = all("SELECT DISTINCT u.id, u.name FROM lectures l JOIN batches b ON b.id=l.batch_id JOIN users u ON u.id=b.coordinator_id WHERE l.doctor_id=? AND u.active=1 AND u.role='coordinator' ORDER BY u.name", doc.id);
  return mine.length ? mine : all("SELECT id, name FROM users WHERE role='coordinator' AND active=1 AND owner_id IS NULL ORDER BY name");
}
async function doctorRevision(u, body) {
  if (u.role !== 'doctor') fail(403, 'للدكاترة بس');
  const c = one("SELECT * FROM users WHERE id=? AND role='coordinator' AND active=1", int(body.coordinator_id)) || fail(400, 'اختار مسؤول الدفعة');
  const bs = all('SELECT id FROM batches WHERE coordinator_id=? AND active=1 ORDER BY id', c.id); if (!bs.length) fail(400, `${c.name} ملوش دفعات دلوقتي`);
  const last = one(`SELECT batch_id FROM lectures WHERE doctor_id=? AND batch_id IN (${bs.map(b => b.id).join(',')}) ORDER BY sent_at DESC`, u.id);
  const bid = last ? last.batch_id : bs[0].id, doc = one('SELECT * FROM doctors WHERE user_id=?', u.id) || {};
  const name = str(body.name, 200) || 'مراجعة', t0 = Date.now();
  const r = run("INSERT INTO lectures(id,batch_id,doctor_id,coordinator_id,type,kind,name,price,sent_at,no_q,priority,self_rev,created_by) VALUES(?,?,?,?,'revision','new',?,?,?,0,1,1,?)", D.nextId('lectures'), bid, u.id, c.id, name, doc.price_revision || 0, t0, u.id);
  const l = one('SELECT * FROM lectures WHERE id=?', Number(r.lastInsertRowid));
  audit(u.id, 'self_revision', { lecture: l.id, coordinator: c.id });
  await require('./bot').notifySelfRev(l).catch(e => console.error('selfrev', e));
  return { id: l.id, coordinator: c.name };
}

// who may chat with whom
const CHAT_PEERS = { admin: ['admin', 'supervisor', 'coordinator', 'cs', 'doctor'], supervisor: ['admin', 'supervisor', 'coordinator', 'cs', 'doctor'], coordinator: ['admin', 'supervisor', 'coordinator', 'cs', 'doctor'], cs: ['admin', 'supervisor', 'coordinator'], doctor: ['admin', 'supervisor', 'coordinator'] };
const canChat = (a, b) => !!(a && b && a.id !== b.id && (CHAT_PEERS[a.role] || []).includes(b.role) && (CHAT_PEERS[b.role] || []).includes(a.role));
function chatContacts(u) {
  const roles = CHAT_PEERS[u.role] || [];
  let rows = all(`SELECT id, name, role, tg_id IS NOT NULL linked FROM users WHERE active=1 AND id!=? AND role IN (${roles.map(() => '?').join(',')}) ORDER BY role, name`, u.id, ...roles);
  if (u.role === 'doctor') { // a doctor sees the people of the batches he teaches + admins
    const bs = all('SELECT DISTINCT b.coordinator_id c, b.supervisor_id s FROM lectures l JOIN batches b ON b.id=l.batch_id WHERE l.doctor_id=?', u.id), keep = new Set(bs.flatMap(b => [b.c, b.s]));
    rows = rows.filter(r => r.role === 'admin' || keep.has(r.id));
  }
  return rows;
}
// a message both ways: saved, then delivered on the bot (reply to it = answer)
async function sendChat(from, to, { body, file } = {}) {
  const bot = require('./bot');
  if (!canChat(from, to)) fail(403, 'مش مسموح تكلّم الشخص ده');
  const text = str(body, 4000); if (!text && !file) fail(400, 'اكتب الرسالة');
  const r = run('INSERT INTO messages(from_id,to_id,body,file_id,file_kind,path,mime,name,created_at) VALUES(?,?,?,?,?,?,?,?,?)', from.id, to.id, text, file && file.file_id || null, file && file.kind || null, file && file.path || null, file && file.mime || null, file && file.name || null, Date.now());
  const id = Number(r.lastInsertRowid), delivered = await bot.deliverChat(one('SELECT * FROM messages WHERE id=?', id));
  return { id, delivered };
}

module.exports = { cancelWhy, revCoordinators, doctorRevision, HttpError, fail, createLecture, canCancel, cancelLecture, parseCovers, canChat, chatContacts, sendChat, CHAT_PEERS };
