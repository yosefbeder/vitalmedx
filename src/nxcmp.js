'use strict';
// v2.53 «🎬 مقارنة فيديوهات نيرديو» for each module: a new file is compared with the videos of these Nerdio modules only.
//  The first is ALWAYS the module's own Nerdio course (fixed); more Nerdio modules can be added by their share link (e.g. last
//  year's). A module with no Nerdio course and no links → no comparing with Nerdio at all.
const D = require('./db'), { one, all, run } = D;
const err = (m, s = 400) => Object.assign(new Error(m), { status: s });
const NX = () => require('./nerdiomcp');
const ensure = () => D.cur().exec(`CREATE TABLE IF NOT EXISTS nx_cmp_links(module_id INTEGER NOT NULL, course_id TEXT NOT NULL, title TEXT, link TEXT, by_id INTEGER, at INTEGER NOT NULL, PRIMARY KEY(module_id, course_id));
  CREATE TABLE IF NOT EXISTS nx_cmp_contents(content_id TEXT PRIMARY KEY, course_id TEXT NOT NULL, title TEXT, kind TEXT, section TEXT, section_id TEXT, url TEXT, created TEXT, hidden INTEGER, seen_at INTEGER);
  CREATE INDEX IF NOT EXISTS nx_cmp_contents_c ON nx_cmp_contents(course_id);`);
const clean = t => String(t || '').replace(/\s+/g, ' ').trim();
const modOf = mid => one('SELECT * FROM modules WHERE id=?', Number(mid)); // every column the module has (some come with later parts)
const ownCourse = m => (m && m.nerdio_ok !== 0 && m.nerdio_course_id ? m.nerdio_course_id : null);
const vids = (tbl, col, v) => { try { return (one(`SELECT COUNT(*) n FROM ${tbl} WHERE ${col}=? AND kind='VIDEO'`, v) || {}).n || 0; } catch { return 0; } };

function list(mid) {
  ensure(); const m = modOf(mid); if (!m) throw err('الموديول مش موجود', 404); const own = ownCourse(m), out = [];
  if (own) out.push({ own: true, course_id: own, title: m.nerdio_module || m.name, link: m.share_link || null, videos: vids('nx_contents', 'module_id', m.id) });
  for (const x of all('SELECT * FROM nx_cmp_links WHERE module_id=? ORDER BY at', m.id)) if (x.course_id !== own) out.push({ own: false, course_id: x.course_id, title: x.title, link: x.link, videos: vids('nx_cmp_contents', 'course_id', x.course_id) });
  return out;
}
async function syncCourse(cid) {
  ensure(); if (!NX().connected()) return 0; const c = await NX().course(cid); if (!c) return 0; const T = Date.now(); let n = 0;
  for (const s of c.sections || []) for (const x of s.content || []) { if (!['VIDEO', 'PDF'].includes(x.type)) continue; n++;
    run(`INSERT INTO nx_cmp_contents(content_id,course_id,title,kind,section,section_id,url,created,hidden,seen_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(content_id) DO UPDATE SET course_id=excluded.course_id, title=excluded.title,
      kind=excluded.kind, section=excluded.section, section_id=excluded.section_id, url=excluded.url, hidden=excluded.hidden, seen_at=excluded.seen_at`, x.id, cid, clean(x.title), x.type, clean(NX().cleanName ? NX().cleanName(s.title) : s.title), s.id || null, x.url || null, x.createdAt || null, x.isHidden ? 1 : 0, T); }
  run('DELETE FROM nx_cmp_contents WHERE course_id=? AND seen_at<?', cid, T - 1000);
  return n;
}
async function add(u, mid, link) {
  ensure(); const m = modOf(mid); if (!m) throw err('الموديول مش موجود', 404);
  if (!NX().connected()) throw err('نيرديو مش مربوط للأكاديمية دي'); const l = String(link || '').trim(); if (!l) throw err('الزق لينك المشاركة بتاع الموديول على نيرديو');
  const c = NX().courseFromLink(l, await NX().courses()); if (!c) throw err('مش لاقي الكورس ده على حساب نيرديو بتاع الأكاديمية. انسخ لينك المشاركة بتاع الموديول من نيرديو');
  if (c.id === ownCourse(m)) throw err('ده لينك المديول نفسه، وهو موجود دايمًا أول واحد');
  if (one('SELECT 1 x FROM nx_cmp_links WHERE module_id=? AND course_id=?', m.id, c.id)) throw err('اللينك ده متضاف قبل كده');
  run('INSERT INTO nx_cmp_links(module_id,course_id,title,link,by_id,at) VALUES(?,?,?,?,?,?)', m.id, c.id, c.title || null, l, u ? u.id : null, Date.now());
  D.audit && D.audit(u ? u.id : null, 'nx_cmp_add', { module: m.id, course: c.id, title: c.title || null });
  let n = 0; try { n = await syncCourse(c.id); } catch (e) { console.error('nx cmp sync', e.message); }
  return { ok: true, course: { id: c.id, title: c.title }, items: n, list: list(m.id) };
}
function remove(u, mid, cid) {
  ensure(); const m = modOf(mid); if (!m) throw err('الموديول مش موجود', 404); if (String(cid) === String(ownCourse(m))) throw err('لينك المديول نفسه مش بيتشال');
  run('DELETE FROM nx_cmp_links WHERE module_id=? AND course_id=?', m.id, String(cid)); D.audit && D.audit(u ? u.id : null, 'nx_cmp_del', { module: m.id, course: String(cid) });
  if (!one('SELECT 1 x FROM nx_cmp_links WHERE course_id=?', String(cid))) run('DELETE FROM nx_cmp_contents WHERE course_id=?', String(cid));
  return { ok: true, list: list(m.id) };
}
async function syncAll() { ensure(); let n = 0; for (const r of all('SELECT DISTINCT course_id FROM nx_cmp_links')) { try { n += await syncCourse(r.course_id); } catch (e) { console.error('nx cmp sync', e.message); } } return n; }
// the videos a file of this module is compared with: its own course's + the added modules'
function videosFor(mid) {
  ensure(); const m = mid ? modOf(mid) : null; if (!m) return []; const own = ownCourse(m), out = [];
  if (own) { try { for (const v of all("SELECT * FROM nx_contents WHERE module_id=? AND kind='VIDEO'", m.id)) out.push({ ...v, course_id: own, course_title: m.nerdio_module || m.name, own: true, module_id: m.id }); } catch { /* no table yet */ } }
  for (const x of all('SELECT * FROM nx_cmp_links WHERE module_id=?', m.id)) { if (x.course_id === own) continue;
    for (const v of all("SELECT * FROM nx_cmp_contents WHERE course_id=? AND kind='VIDEO'", x.course_id)) out.push({ ...v, course_title: x.title || '', own: false, module_id: null }); }
  return out;
}
const hasAny = mid => { try { ensure(); const m = mid ? modOf(mid) : null; return !!(m && (ownCourse(m) || one('SELECT 1 x FROM nx_cmp_links WHERE module_id=?', m.id))); } catch (e) { console.error('nx cmp', e.message); return false; } };
module.exports = { ensure, list, add, remove, syncCourse, syncAll, videosFor, hasAny };
