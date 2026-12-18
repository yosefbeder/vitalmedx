'use strict';
// v2.46.21 «📜 سجل نيرديو»: what changed on Nerdio (added / deleted / moved / hidden / shown / renamed), when, and by whom
// Nerdio itself keeps no record of who did what: every 30 minutes (8 AM – 2 AM Cairo) the linked courses of the open modules are read and compared
// with the last look. A change the platform made (it writes down every change it sends) → «🤖 المنصة» + the person behind it; anything else was done
// inside Nerdio by hand → «✋ من جوه نيرديو» + the people who may edit that course. Then the platform and Nerdio are matched: what doesn't agree is flagged.
// No AI, nothing big downloaded (only the course lists, never the videos).
const D = require('./db');
const { one, all, run, setting } = D;
const NX = () => require('./nerdiomcp');

let ready = null;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid();
  D.cur().exec(`CREATE TABLE IF NOT EXISTS nxl_snap(course_id TEXT NOT NULL, item_id TEXT NOT NULL, kind TEXT, title TEXT, section_id TEXT, path TEXT, hidden INTEGER, created_at TEXT, at INTEGER, PRIMARY KEY(course_id, item_id));
    CREATE TABLE IF NOT EXISTS nxl_courses(course_id TEXT PRIMARY KEY, title TEXT, people TEXT, at INTEGER);
    CREATE TABLE IF NOT EXISTS nxl_events(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, since INTEGER, course_id TEXT, course TEXT, item_id TEXT, kind TEXT, what TEXT NOT NULL, title TEXT, from_path TEXT, to_path TEXT, src TEXT NOT NULL, by_id INTEGER, people TEXT, lecture_id INTEGER);
    CREATE INDEX IF NOT EXISTS nxl_ev_at ON nxl_events(at); CREATE INDEX IF NOT EXISTS nxl_ev_lec ON nxl_events(lecture_id);
    CREATE TABLE IF NOT EXISTS nxl_ours(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, action TEXT, course_id TEXT, item_id TEXT, title TEXT, by_id INTEGER);
    CREATE INDEX IF NOT EXISTS nxl_ours_at ON nxl_ours(at);`);
}
const KIND_AR = { video: '🎬 فيديو', pdf: '📄 ملف', quiz: '📝 كويز', section: '📁 قسم', folder: '📂 فولدر' };
const WHAT_AR = { add: 'اتضاف', del: 'اتمسح', move: 'اتنقل', hide: 'اتخبّى', show: 'اتظهر', rename: 'اسمه اتغير' };
const clean = s => { try { return NX().cleanName(s); } catch { return String(s || ''); } };
const idOf = r => r && (r.id || (r.content && r.content.id) || (r.section && r.section.id) || (r.quiz && r.quiz.id) || (r.data && r.data.id) || null);

// every change the platform sends to Nerdio (called from nerdiomcp.change): so it is never taken for a change made by hand
function ours(action, params, body, result) {
  try { ensure(); const p = params || {}, b = body || {}, a = require('./claude').actor.getStore();
    run('INSERT INTO nxl_ours(at,action,course_id,item_id,title,by_id) VALUES(?,?,?,?,?,?)', Date.now(), String(action || ''), p.courseId || b.courseId || null, p.id || p.contentId || p.sectionId || p.quizId || idOf(result) || null, b.title ? clean(b.title) : null, a && a.id ? a.id : null);
    if (Math.random() < 0.02) run('DELETE FROM nxl_ours WHERE at<?', Date.now() - 60 * 864e5);
  } catch { /* never stops the change */ }
}

// one course → its items: parts / folders, videos, files, quizzes, each with where it is
function itemsOf(c) {
  const secs = c.sections || [], S = new Map(secs.map(s => [s.id, s])), path = id => { const p = []; let s = S.get(id); while (s) { p.unshift(clean(s.title)); s = S.get(s.parentSectionId); } return p.join(' ← '); }, out = [];
  for (const s of secs) {
    out.push({ item_id: s.id, kind: s.parentSectionId ? 'folder' : 'section', title: clean(s.title), section_id: s.parentSectionId || null, path: s.parentSectionId ? path(s.parentSectionId) : '', hidden: 0, created_at: s.createdAt || null });
    for (const x of s.content || []) out.push({ item_id: x.id, kind: x.type === 'VIDEO' ? 'video' : 'pdf', title: clean(x.title), section_id: s.id, path: path(s.id), hidden: x.isHidden ? 1 : 0, created_at: x.createdAt || null });
    for (const q of s.quizzes || []) out.push({ item_id: q.id, kind: 'quiz', title: clean(q.title), section_id: s.id, path: path(s.id), hidden: q.isHidden ? 1 : 0, created_at: q.createdAt || null });
  }
  return out;
}
const peopleOf = c => (c.managers || []).filter(m => (m.permissions || []).includes('CONTENT')).map(m => clean((m.user && (m.user.fullName || m.user.name)) || '')).filter(Boolean);
// which lecture an item on Nerdio belongs to: the ids the platform got back when it uploaded it
function lectureOf(itemId) { if (!itemId) return null; const j = one('SELECT lecture_id FROM nerdio_jobs WHERE msg_ids LIKE ? LIMIT 1', `%"${itemId}"%`); return j ? j.lecture_id : null; }
// the platform did it? (the same item, or the same title in the same course, sent between the two looks)
function oursFor(courseId, it, from, to) {
  return one('SELECT * FROM nxl_ours WHERE at BETWEEN ? AND ? AND (item_id=? OR (course_id=? AND title IS NOT NULL AND title=?)) ORDER BY at DESC LIMIT 1', from - 5 * 60e3, to + 60e3, it.item_id, courseId, it.title)
    || (it.kind === 'quiz' ? one("SELECT * FROM nxl_ours WHERE at BETWEEN ? AND ? AND action LIKE '%quiz%' ORDER BY at DESC LIMIT 1", from - 5 * 60e3, to + 60e3) : null);
}

// compare one course with its last look; the first look of a course only remembers it (nothing before is known)
function diffCourse(c, now) {
  ensure(); const cid = c.id, title = clean(c.title), prevRows = all('SELECT * FROM nxl_snap WHERE course_id=?', cid), prev = new Map(prevRows.map(r => [r.item_id, r])), cur = itemsOf(c), people = peopleOf(c);
  const last = prevRows.reduce((m, r) => Math.max(m, r.at || 0), 0), events = [];
  if (prevRows.length) {
    const ev = (what, it, extra = {}) => { const o = oursFor(cid, it, last, now); events.push({ what, it, src: o ? 'platform' : 'nerdio', by_id: o ? o.by_id : null, ...extra }); };
    const curIds = new Set(cur.map(x => x.item_id));
    for (const it of cur) { const p = prev.get(it.item_id);
      if (!p) { ev('add', it, { to: it.path }); continue; }
      if (p.section_id !== it.section_id) ev('move', it, { from: p.path, to: it.path });
      if (Number(p.hidden) !== Number(it.hidden)) ev(it.hidden ? 'hide' : 'show', it, { to: it.path });
      if (p.title !== it.title) ev('rename', it, { from: p.title, to: it.title }); }
    for (const p of prevRows) if (!curIds.has(p.item_id)) ev('del', { item_id: p.item_id, kind: p.kind, title: p.title, path: p.path }, { from: p.path });
  }
  D.tx(() => {
    for (const e of events) run('INSERT INTO nxl_events(at,since,course_id,course,item_id,kind,what,title,from_path,to_path,src,by_id,people,lecture_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      now, last || null, cid, title, e.it.item_id, e.it.kind, e.what, e.it.title, e.from || null, e.to || null, e.src, e.by_id, e.src === 'nerdio' ? JSON.stringify(people) : null, lectureOf(e.it.item_id));
    run('DELETE FROM nxl_snap WHERE course_id=?', cid);
    for (const it of cur) run('INSERT INTO nxl_snap(course_id,item_id,kind,title,section_id,path,hidden,created_at,at) VALUES(?,?,?,?,?,?,?,?,?)', cid, it.item_id, it.kind, it.title, it.section_id, it.path, it.hidden, it.created_at, now);
    run('INSERT INTO nxl_courses(course_id,title,people,at) VALUES(?,?,?,?) ON CONFLICT(course_id) DO UPDATE SET title=excluded.title, people=excluded.people, at=excluded.at', cid, title, JSON.stringify(people), now);
  });
  return events.length;
}
const cairoHour = t => { try { return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', hour: 'numeric', hourCycle: 'h23' }).format(new Date(t))) % 24; } catch { return (new Date(t).getUTCHours() + 2) % 24; } };
const openCourses = () => all("SELECT DISTINCT m.nerdio_course_id id FROM modules m WHERE m.nerdio_ok=1 AND m.nerdio_course_id IS NOT NULL AND COALESCE(m.status,'open')='open'").map(r => r.id);
// every 30 minutes, 8 AM – 2 AM Cairo; the courses already read by «مراجعة الرفع» in the same round are reused
async function tick(force = false, cache = null) {
  ensure(); if (!NX().connected()) return 0; const now = Date.now(), h = cairoHour(now);
  if (!force && (h >= 2 && h < 8)) return 0;
  if (!force && now - Number(setting('nxl_at') || 0) < 30 * 60e3) return 0;
  run("INSERT INTO settings(key,value) VALUES('nxl_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(now));
  let n = 0;
  for (const id of openCourses()) {
    let c = cache && cache.get(id); if (!c) { await new Promise(r => setTimeout(r, Number(process.env.VMX_NX_GAP ?? 1500))); c = await NX().course(id).catch(() => null); }
    if (!c || !c.id) continue; try { n += diffCourse(c, Date.now()); } catch (e) { console.error('nx log', id, e.message); }
  }
  run('DELETE FROM nxl_events WHERE at<?', now - 60 * 864e5);
  try { await tellNew(); } catch (e) { console.error('nx log tell', e.message); }
  return n;
}
// each new disagreement once to the batch's team on the bot (the ones «مراجعة الرفع» already sends are left to it)
async function tellNew() { let told = {}; try { told = JSON.parse(setting('nxl_told') || '{}') || {}; } catch { /* */ } const T = Date.now(), AC = require('./autocoord'); let changed = false;
  for (const f of flags()) { if (['marked_missing', 'wrong_place'].includes(f.kind) || !f.batch_id) continue; const k = `${f.kind}:${f.key || f.lecture_id}`; if (told[k]) continue; told[k] = T; changed = true;
    await AC.tell(f.batch_id, `${f.sure ? '🔴' : '🟡 محتاج تتأكد'} سجل تغييرات نيرديو: ${f.text}\n👉 ${f.todo}`).catch(() => null); }
  for (const [k, t] of Object.entries(told)) if (T - t > 30 * 864e5) { delete told[k]; changed = true; }
  if (changed) run("INSERT INTO settings(key,value) VALUES('nxl_told',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(told)); }

const userName = id => (id ? (one('SELECT name FROM users WHERE id=?', id) || {}).name || `#${id}` : null);
function evRow(e) {
  let people = []; try { people = JSON.parse(e.people || '[]'); } catch { /* */ }
  const where = e.what === 'move' ? `من «${e.from_path || '—'}» لـ «${e.to_path || '—'}»` : e.what === 'rename' ? `من «${e.from_path}» لـ «${e.to_path}»` : e.what === 'del' ? `كان في «${e.from_path || '—'}»` : e.to_path ? `في «${e.to_path}»` : '';
  return { id: e.id, at: e.at, since: e.since, course_id: e.course_id, course: e.course, what: e.what, what_ar: WHAT_AR[e.what] || e.what, kind: e.kind, kind_ar: KIND_AR[e.kind] || e.kind, title: e.title, where, lecture_id: e.lecture_id,
    src: e.src, who: e.src === 'platform' ? `🤖 المنصة${e.by_id ? ` (بأمر ${userName(e.by_id)})` : ''}` : `✋ من جوه نيرديو${people.length ? ` · اللي عندهم صلاحية المحتوى: ${people.join('، ')}` : ''} (وصاحب حساب الأكاديمية)`,
    text: `${KIND_AR[e.kind] || ''} «${e.title}» ${WHAT_AR[e.what] || e.what} ${where}`.trim() };
}
function events(q = {}) { ensure(); const lim = Math.min(Number(q.limit) || 300, 1000), from = Number(q.from) || Date.now() - 7 * 864e5, args = [from], w = ['at>=?'];
  if (q.course) { w.push('course_id=?'); args.push(q.course); } if (q.src) { w.push('src=?'); args.push(q.src); } if (q.what) { w.push('what=?'); args.push(q.what); } if (q.lecture) { w.push('lecture_id=?'); args.push(Number(q.lecture)); }
  return all(`SELECT * FROM nxl_events WHERE ${w.join(' AND ')} ORDER BY at DESC, id DESC LIMIT ${lim}`, ...args).map(evRow); }

// the platform and Nerdio don't agree: each with how sure, why, and what to do. «sure» = certain; «check» = maybe, a person should look
function flags() { ensure(); const out = [], T = Date.now(), code = bid => (one('SELECT code FROM batches WHERE id=?', bid) || {}).code || '';
  // 1) marked «اترفعت» on the platform, not on Nerdio (the upload review looked)
  for (const r of all("SELECT l.id, l.name, l.batch_id, l.uploaded_at, l.uploaded_by, c.state, c.note, c.at FROM nx_check c JOIN lectures l ON l.id=c.lecture_id WHERE c.state IN ('missing','wrong') AND c.manual_at IS NULL AND l.uploaded_at>?", T - 14 * 864e5))
    out.push({ kind: r.state === 'missing' ? 'marked_missing' : 'wrong_place', sure: true, lecture_id: r.id, batch: code(r.batch_id), title: r.name, at: r.at, text: r.state === 'missing' ? `اتعلّم «اترفعت»${r.uploaded_by ? ` (${userName(r.uploaded_by)})` : ' (لوحدها)'} ومش موجودة على نيرديو` : `على نيرديو بس فيه مشكلة: ${r.note || ''}`, todo: r.note || 'ارفعها في مكانها' });
  // 2) up on Nerdio once and gone since (deleted / moved out of the course), while the lecture still counts as up
  for (const e of all("SELECT * FROM nxl_events WHERE what='del' AND kind IN ('video','pdf') AND lecture_id IS NOT NULL AND at>? ORDER BY at DESC", T - 14 * 864e5)) {
    const l = one('SELECT id, name, batch_id, uploaded_at FROM lectures WHERE id=?', e.lecture_id); if (!l || !l.uploaded_at) continue;
    const again = one("SELECT 1 FROM nxl_snap WHERE course_id=? AND kind=? AND title=?", e.course_id, e.kind, e.title) || one("SELECT 1 FROM nx_check WHERE lecture_id=? AND state='ok' AND at>?", l.id, e.at); if (again) continue; // up again since: fine
    const r = evRow(e); out.push({ kind: 'vanished', sure: true, lecture_id: l.id, batch_id: l.batch_id, batch: code(l.batch_id), title: l.name, at: e.at, text: `${r.kind_ar} «${e.title}» اتمسح من نيرديو ${r.where} · ${r.who}`, todo: 'لو المسح مش مقصود ارفعها تاني، ولو مقصود علّم عليها في «مراجعة الرفع»' }); }
  // 3) a video put on Nerdio by hand that no lecture on the platform says it is (maybe: someone forgot to mark it, or it isn't ours)
  for (const e of all("SELECT * FROM nxl_events WHERE what='add' AND kind='video' AND src='nerdio' AND lecture_id IS NULL AND at BETWEEN ? AND ? ORDER BY at DESC", T - 7 * 864e5, T - 3 * 3600e3)) {
    const ms = all('SELECT id, batch_id FROM modules WHERE nerdio_course_id=?', e.course_id); if (!ms.length) continue; const bids = ms.map(m => m.batch_id), mids = ms.map(m => m.id);
    const near = all(`SELECT id, name FROM lectures WHERE (module_id IN (${mids.map(() => '?').join(',')}) OR batch_id IN (${bids.map(() => '?').join(',')})) AND ((uploaded_at BETWEEN ? AND ?) OR (video_at BETWEEN ? AND ?))`, ...mids, ...bids, e.at - 36 * 3600e3, e.at + 6 * 3600e3, e.at - 7 * 864e5, e.at + 3600e3);
    const sim = (a, b) => { try { return require('./leaders').similarity(String(a).toLowerCase(), String(b).toLowerCase()); } catch { return 0; } };
    const best = near.map(l => ({ l, s: sim(l.name, e.title) })).sort((a, b) => b.s - a.s)[0];
    if (best && best.s >= 0.5) { const l2 = one('SELECT uploaded_at FROM lectures WHERE id=?', best.l.id); if (l2 && l2.uploaded_at) continue; // it's that lecture, and it's marked: fine
      out.push({ kind: 'not_marked', sure: false, lecture_id: best.l.id, batch_id: bids[0], batch: code(bids[0]), title: best.l.name, at: e.at, text: `فيديو «${e.title}» اترفع على نيرديو بالإيد في «${e.to_path || ''}»، والمحاضرة اللي شبهه (#${best.l.id}) مش متعلّم عليها «اترفعت»`, todo: 'لو هي، علّم عليها «اترفعت» من المنصة' }); continue; }
    out.push({ kind: 'not_ours', sure: false, lecture_id: null, course_id: e.course_id, batch_id: bids[0], key: 'n' + e.item_id, batch: code(bids[0]), title: e.title, at: e.at, text: `فيديو «${e.title}» اترفع على نيرديو بالإيد في «${e.course} ← ${e.to_path || ''}»، ومفيش محاضرة على المنصة شبهه في آخر أسبوع`, todo: 'لو محاضرة جديدة، سجّلها على المنصة؛ لو قديمة اتنقلت أو مقصودة، سيبها' }); }
  // 4) deleted on the platform, still on Nerdio
  for (const a of all("SELECT * FROM audit WHERE action='lecture_cancel' AND at>?", T - 14 * 864e5)) { let d = {}; try { d = JSON.parse(a.detail || '{}'); } catch { continue; }
    const j = one('SELECT msg_ids FROM nerdio_jobs WHERE lecture_id=?', d.lecture); if (!j) continue; let m = {}; try { m = JSON.parse(j.msg_ids || '{}'); } catch { continue; }
    const ids = ['video', 'summary', 'questions'].map(k => m[k]).filter(x => x && x !== 'exists'); const still = ids.length ? one(`SELECT title, path, course_id FROM nxl_snap WHERE item_id IN (${ids.map(() => '?').join(',')}) LIMIT 1`, ...ids) : null;
    if (still) out.push({ kind: 'deleted_here', sure: true, lecture_id: d.lecture, batch_id: (one('SELECT batch_id FROM modules WHERE nerdio_course_id=? ORDER BY id DESC LIMIT 1', still.course_id) || {}).batch_id || null, batch: '', title: d.name || still.title, at: a.at, text: `المحاضرة #${d.lecture} اتمسحت من المنصة (${userName(a.user_id)}) ولسه على نيرديو في «${still.path}»`, todo: 'امسحها من نيرديو لو مش مطلوبة' }); }
  return out.sort((a, b) => (b.sure - a.sure) || (b.at || 0) - (a.at || 0)); }

function lectureEvents(lid) { ensure(); return all('SELECT * FROM nxl_events WHERE lecture_id=? ORDER BY at', Number(lid)).map(e => { const r = evRow(e); return { at: e.at, by: e.src === 'platform' ? r.who : '✋ من جوه نيرديو', text: `نيرديو: ${r.text}${e.src === 'nerdio' ? ` · ${r.who}` : ''}` }; }); }
module.exports = { ensure, ours, itemsOf, diffCourse, tick, events, flags, lectureEvents, evRow };
