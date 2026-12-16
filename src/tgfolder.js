'use strict';
// v2.40 «Nerdio» folder on the academy's own Telegram account: one private channel per module (a backup copy of the module),
// every lecture of the module posted there (video + its guide), old ones first (backfill), then a sync every 24 hours.
// A folder holds up to 100 chats (Telegram's limit): more modules → «Nerdio 2», «Nerdio 3»…
const fs = require('node:fs'), path = require('node:path');
const D = require('./db');
const L = require('./logic');
const TU = require('./tguser');
const { one, all, run, setting } = D;
const set = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
const PER_RUN = 25; // posts per run, so Telegram never sees a burst

let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid();
  D.cur().exec(`CREATE TABLE IF NOT EXISTS tg_chans(module_id INTEGER PRIMARY KEY, channel_id TEXT NOT NULL, title TEXT, created_at INTEGER, synced_at INTEGER, error TEXT);
    CREATE TABLE IF NOT EXISTS tg_fail(module_id INTEGER NOT NULL, kind TEXT NOT NULL, ref_id INTEGER NOT NULL, err TEXT, n INTEGER NOT NULL DEFAULT 1, at INTEGER NOT NULL, PRIMARY KEY(module_id, kind, ref_id));
    CREATE TABLE IF NOT EXISTS tg_posts(module_id INTEGER NOT NULL, kind TEXT NOT NULL, ref_id INTEGER NOT NULL, msg_id INTEGER, at INTEGER, PRIMARY KEY(module_id, kind, ref_id));`);
}
const on = () => setting('tgf_on') === '1';
const cfg = () => ({ on: on(), name: setting('tgf_name') || 'Nerdio', time: setting('tgf_time') || '03:00', last: Number(setting('tgf_last') || 0) });
function modulesAll() { try { require('./modules').ensure(); return all("SELECT m.*, b.code, un.name uni FROM modules m JOIN batches b ON b.id=m.batch_id LEFT JOIN universities un ON un.id=b.university_id WHERE b.active=1 ORDER BY un.name, b.code, m.term, m.ord"); } catch { return []; } }
const cleanT = s => require('./clean').cleanTitle(String(s || ''));
// what a module's channel should hold: delivered lectures (video + guide), in the order they were sent
function itemsOf(m) {
  const out = [];
  for (const l of all('SELECT * FROM lectures WHERE module_id=? ORDER BY sent_at, id', m.id)) {
    const subj = (one('SELECT name FROM subjects WHERE id=?', l.subject_id) || {}).name;
    const hasFile = !!(l.sum_path && fs.existsSync(l.sum_path));
    // v2.41 the video waits for its file (questions / guide) so the two are posted next to each other (up to a day; then the video goes alone)
    const waitFile = !hasFile && l.video_at && Date.now() - l.video_at < 86400e3 && setting('guide_on') !== '0' && (() => { try { return require('./claude').enabled(); } catch { return false; } })();
    const pts = l.parts > 1 && l.video_at ? all('SELECT id, n, file_id, at FROM lecture_parts WHERE lecture_id=? ORDER BY n', l.id) : [];
    if (pts.length && !waitFile) { for (const p of pts) out.push({ kind: 'vpart', ref: p.id, file_id: p.file_id, caption: `🎬 ${cleanT(l.name)} · جزء ${p.n} من ${l.parts}${subj ? `\n${subj}` : ''}`, at: l.video_at + p.n }); } // v2.42 every part, in order
    else if (l.video_file && l.video_at && !waitFile) out.push({ kind: 'video', ref: l.id, file_id: l.video_file, caption: `🎬 ${cleanT(l.name)}${subj ? `\n${subj}` : ''}`, at: l.video_at });
    if (hasFile) { let lab = '📘 دليل المحاضرة'; try { const g = l.guide_id ? require('./guide').get(l.guide_id) : null; if (g) lab = require('./guide').fileAr(g); } catch { /* */ } out.push({ kind: 'guide', ref: l.id, path: l.sum_path, caption: `${lab}: ${cleanT(l.name)}`, at: l.video_at || l.sent_at }); }
  }
  // lectures that are only on Nerdio (older ones, or uploaded there by hand): copied from Nerdio
  try { for (const x of require('./oldyear').nerdioOnlyAll(m.id)) if (x.url && !x.hidden) out.push({ kind: 'nx', ref: nxRef(x.content_id), url: x.url, video: x.kind === 'VIDEO', caption: `${x.kind === 'VIDEO' ? '🎬' : '📄'} ${x.title}${x.section ? `\n${x.section}` : ''}`, at: x.created ? Date.parse(x.created) : 0 }); } catch { /* not read yet */ }
  return out;
}
// a stable number for a Nerdio content id (tg_posts.ref_id is a number)
const nxRef = id => parseInt(require('node:crypto').createHash('sha1').update(String(id)).digest('hex').slice(0, 12), 16);
const BL = new Map(); // v2.46.13 the backlog count is heavy (every lecture of every module): kept 10 minutes
function backlog() { const k = D.aid(), h = BL.get(k); if (h && Date.now() - h.at < 1800e3) return h.n; const n = backlog0(); BL.set(k, { at: Date.now(), n }); return n; }
function backlog0() { ensure(); let n = 0; for (const m of modulesAll()) { const done = new Set(all('SELECT kind, ref_id FROM tg_posts WHERE module_id=?', m.id).map(x => x.kind + x.ref_id)); n += itemsOf(m).filter(x => !done.has(x.kind + x.ref)).length; } return n; }
async function ensureChannel(m) {
  ensure(); const c = one('SELECT * FROM tg_chans WHERE module_id=?', m.id); if (c) return c.channel_id;
  const title = `${cleanT(m.name)}${m.code ? ' · ' + m.code : ''}`.slice(0, 120), r = await TU.channelCreate(title, 'نسخة احتياطية للموديول');
  run('INSERT INTO tg_chans(module_id,channel_id,title,created_at) VALUES(?,?,?,?)', m.id, String(r.id), title, Date.now()); return String(r.id);
}
async function postOne(chan, m, it) {
  let fp = null, tmp = null;
  try {
    if (it.kind === 'video' || it.kind === 'vpart') { const NX = require('./nerdiomcp'); tmp = await NX.tgToFile(it.file_id, '.mp4'); fp = TU.outFile(`${it.kind === 'vpart' ? 'p' : 'v'}${it.ref}.mp4`); fs.copyFileSync(tmp, fp); }
    else if (it.kind === 'nx') { fp = TU.outFile(it.video ? `n${it.ref}.mp4` : `n${it.ref}.pdf`);
      // v2.42 Nerdio files are protected: try with the academy's Nerdio sign-in; still refused → a clear reason, and it's not retried every hour
      let r0 = await fetch(it.url, { signal: AbortSignal.timeout(40 * 60e3) });
      if (r0.status === 401 || r0.status === 403) { try { const tok = await require('./nerdiomcp').token(); r0 = await fetch(it.url, { headers: { authorization: 'Bearer ' + tok }, signal: AbortSignal.timeout(40 * 60e3) }); } catch { /* no token */ } }
      if (!r0.ok || !r0.body) throw Object.assign(new Error(r0.status === 403 || r0.status === 401 ? 'نيرديو رافض تحميل الملف (محمي). محتاج لينك تحميل من نيرديو' : `نيرديو مدّاش الملف (${r0.status})`), { nx403: r0.status === 403 || r0.status === 401 });
      const { Readable } = require('node:stream'), { pipeline } = require('node:stream/promises'); await pipeline(Readable.fromWeb(r0.body), fs.createWriteStream(fp)); }
    else { fp = TU.outFile(path.basename(it.path)); fs.copyFileSync(it.path, fp); }
    const r = await TU.post(chan, { file: fp, caption: it.caption, document: it.kind === 'guide' || (it.kind === 'nx' && !it.video) });
    run('INSERT OR REPLACE INTO tg_posts(module_id,kind,ref_id,msg_id,at) VALUES(?,?,?,?,?)', m.id, it.kind, it.ref, r.msg_id || null, Date.now());
  } finally { for (const f of [tmp, fp]) if (f) try { fs.unlinkSync(f); } catch { /* */ } }
}
async function updateFolders() {
  const ids = all('SELECT channel_id FROM tg_chans ORDER BY created_at').map(x => x.channel_id), name = cfg().name;
  for (let i = 0, k = 0; i < Math.max(ids.length, 1); i += 100, k++) await TU.folder(k ? `${name} ${k + 1}`.slice(0, 12) : name.slice(0, 12), ids.slice(i, i + 100), 40 + k);
}
// one run: channels for new modules, then up to PER_RUN missing posts (old first). Returns what happened.
async function sync(force) {
  ensure(); if (!await TU.ready()) throw Object.assign(new Error('حساب تليجرام الأكاديمية مش متسجل دخول'), { status: 400 });
  let posted = 0, made = 0, errors = [];
  for (const m of modulesAll()) {
    const items = itemsOf(m); if (!items.length && !one('SELECT 1 FROM tg_chans WHERE module_id=?', m.id)) continue;
    let chan; try { const had = !!one('SELECT 1 FROM tg_chans WHERE module_id=?', m.id); chan = await ensureChannel(m); if (!had) made++; } catch (e) { errors.push(`${m.name}: ${e.message}`); if (e.status === 429) break; continue; }
    const done = new Set(all('SELECT kind, ref_id FROM tg_posts WHERE module_id=?', m.id).map(x => x.kind + x.ref_id));
    const failed = new Set(all('SELECT kind, ref_id FROM tg_fail WHERE module_id=? AND at>?', m.id, Date.now() - (24 * 3600e3)).map(x => x.kind + x.ref_id));
    let nxBlocked = false; // v2.42 the platform's own lectures (Telegram videos) first, Nerdio copies after; one refusal from Nerdio = skip its items this run
    for (const it of items.filter(x => !done.has(x.kind + x.ref) && !failed.has(x.kind + x.ref)).sort((a, b) => ((a.kind === 'nx') - (b.kind === 'nx')) || a.at - b.at)) {
      if (posted >= PER_RUN) break; if (nxBlocked && it.kind === 'nx') continue;
      try { await postOne(chan, m, it); posted++; run('DELETE FROM tg_fail WHERE module_id=? AND kind=? AND ref_id=?', m.id, it.kind, it.ref); await new Promise(r => setTimeout(r, 2500 + Math.random() * 2500)); }
      catch (e) { errors.push(`${m.name} #${it.ref}: ${e.message}`); run('UPDATE tg_chans SET error=? WHERE module_id=?', String(e.message).slice(0, 200), m.id);
        run('INSERT INTO tg_fail(module_id,kind,ref_id,err,at) VALUES(?,?,?,?,?) ON CONFLICT(module_id,kind,ref_id) DO UPDATE SET err=excluded.err, n=tg_fail.n+1, at=excluded.at', m.id, it.kind, it.ref, String(e.message).slice(0, 200), Date.now());
        if (e.nx403) nxBlocked = true; if (e.status === 429) { posted = PER_RUN; break; } }
    }
    run('UPDATE tg_chans SET synced_at=? WHERE module_id=?', Date.now(), m.id);
    if (posted >= PER_RUN) break;
  }
  if (made || force) await updateFolders().catch(e => errors.push('الفولدر: ' + e.message));
  set('tgf_last', Date.now()); const left = backlog();
  return { posted, made, left, errors: errors.slice(0, 10) };
}
// every 24h at tgf_time; while old lectures are still being copied (backfill), every hour
async function tick() {
  if (!on()) return; ensure(); const c = cfg(), T = Date.now();
  // v2.41 new lectures go up within the hour (checked hourly; nothing new → nothing sent); the full check stays daily at tgf_time
  const due = T - c.last > 23.5 * 3600e3 ? L.localHM(T) >= c.time : (T - c.last > 3600e3 && (setting('tgf_backlog') === '1' || backlog() > 0));
  if (!due) return;
  try { const r = await sync(); try { BL.set(D.aid(), { at: Date.now(), n: backlog0() }); } catch { BL.delete(D.aid()); } /* v2.46.14 counted here, not when the page opens */ set('tgf_backlog', r.left ? '1' : '0'); } catch (e) { set('tgf_last', T); try { require('./health').log('tgfolder', e.message); } catch { /* */ } }
}
function view() {
  ensure(); const ms = modulesAll(), ch = Object.fromEntries(all('SELECT * FROM tg_chans').map(x => [x.module_id, x]));
  return { ...cfg(), backlog: backlog(), modules: ms.map(m => ({ id: m.id, name: m.name, batch: m.code, uni: m.uni, status: m.status, channel: !!ch[m.id], synced_at: ch[m.id] ? ch[m.id].synced_at : null, error: ch[m.id] ? ch[m.id].error : null, posts: one('SELECT COUNT(*) n FROM tg_posts WHERE module_id=?', m.id).n, ...(() => { const it = itemsOf(m); return { items: it.length, platform: it.filter(x => x.kind !== 'nx').length, nerdio: it.filter(x => x.kind === 'nx').length }; })(), failing: (one('SELECT COUNT(*) n FROM tg_fail WHERE module_id=?', m.id) || {}).n || 0, lectures: (one('SELECT COUNT(*) n FROM lectures WHERE module_id=?', m.id) || {}).n || 0 })), no_module: (one('SELECT COUNT(*) n FROM lectures WHERE module_id IS NULL AND video_at IS NOT NULL AND sent_at>=?', Number(setting('v242_since') || Date.now())) || {}).n || 0 };
}
module.exports = { ensure, tick, sync, view, itemsOf, backlog, cfg };
