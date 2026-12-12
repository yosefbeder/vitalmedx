'use strict';
// v2.39 «فحص النظام»: one place that collects every error (AI, Nerdio, Telegram, guides…) and a daily check that fixes what it can by itself.
//  log(kind, msg)  → health_log (kept 60 days), goes into the daily brief and the weekly report
//  check({fix})    → looks at everything that can get stuck, fixes the safe ones, returns { fixed, problems, ok }
//  tick()          → once a day at «health_time» (default 09:00) + an admin message only when something needs a person
const D = require('./db');
const L = require('./logic');
const { one, all, run, setting } = D;
const H = 3600e3;

let ready = 0;
function ensure() { if (ready === D.aid()) return; ready = D.aid(); D.cur().exec('CREATE TABLE IF NOT EXISTS health_log(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL, msg TEXT NOT NULL); CREATE INDEX IF NOT EXISTS health_log_at ON health_log(at);'); }
const KINDS = { ai: 'الذكاء الاصطناعي', guide: 'دليل المحاضرة', nerdio: 'نيرديو', tg: 'تليجرام', upload: 'الرفع', check: 'الفحص اليومي', other: 'تاني' };
function log(kind, msg) {
  try { ensure(); const m = String(msg || '').slice(0, 400), last = one('SELECT msg, at FROM health_log WHERE kind=? ORDER BY id DESC LIMIT 1', kind);
    if (last && last.msg === m && Date.now() - last.at < 10 * 60e3) return; // the same error again and again: once per 10 minutes
    run('INSERT INTO health_log(at,kind,msg) VALUES(?,?,?)', Date.now(), kind in KINDS ? kind : 'other', m); } catch { /* no academy context: console only */ console.error('health', kind, msg); }
}
function recent(from, to) { ensure(); return all('SELECT * FROM health_log WHERE at>=? AND at<? ORDER BY id DESC LIMIT 300', from, to || Date.now() + 1); }
// grouped for reports: «نيرديو: 3 مرات — آخرها: …»
function summary(from, to) {
  const rows = recent(from, to), by = {}; for (const r of rows) (by[r.kind] ||= []).push(r);
  return Object.entries(by).map(([k, xs]) => `${KINDS[k] || k}: ${xs.length} مرة — آخرها ${L.dayStr(xs[0].at)}: ${xs[0].msg.slice(0, 160)}`);
}

async function check({ fix = true } = {}) {
  ensure(); const T = Date.now(), fixed = [], problems = [], ok = [];
  const safe = async (name, fn) => { try { await fn(); } catch (e) { problems.push(`⚠️ فحص «${name}» نفسه وقع: ${e.message}`); } };
  // 1. AI key
  await safe('المفتاح', async () => { const CL = require('./claude'); if (!CL.enabled()) return ok.push('مفيش مفتاح متظبط (الشغل الآلي مقفول)');
    if (CL.blocked()) { const b = CL.blockedInfo() || {}; problems.push(`⛔ الشغل الآلي واقف: ${b.kind === 'budget' ? 'وصلنا الحد الشهري' : b.kind === 'key' ? 'المفتاح اترفض' : 'الرصيد خلص'} — اشحن أو غيّر الحد من الإعدادات`); }
    else ok.push('المفتاح شغال'); });
  // 2. things waiting for the key
  await safe('المستني', async () => { const w = require('./autocoord').waiting(), n = w.reduce((a, x) => a + x.n, 0); if (n) problems.push(`⏸ ${n} حاجة مستنية (${w.map(x => `${x.n} ${x.kind}`).join('، ')})`); });
  // 3. guides stuck «working» (the server restarted in the middle) → mark error, the lecture file goes back in the queue
  await safe('الأدلة', async () => { const G = require('./guide'); G.ensure();
    for (const g of all("SELECT * FROM guides WHERE status='working' AND created_at<?", T - 2 * H)) {
      if (fix) { run("UPDATE guides SET status='error', error='اتقطع في النص (اتعاد)' WHERE id=?", g.id); if (g.lfile_id) { const f = one('SELECT * FROM lfiles WHERE id=?', g.lfile_id); if (f && !f.guide_id) { require('./autocoord').aiHold('guide', f.id); } } fixed.push(`📘 دليل «${g.title}» كان واقف في النص، اتحط في الطابور يتعمل تاني`); }
      else problems.push(`📘 دليل «${g.title}» واقف في النص`); }
    const fx = all("SELECT f.*, l.name FROM guide_fixes f JOIN lectures l ON l.id=f.lecture_id WHERE f.status='open' AND f.at<?", T - 24 * H);
    if (fx.length) problems.push(`🧾 ${fx.length} غلطة في أدلة المحاضرات مستنية تصليح من أكتر من يوم (${fx.slice(0, 3).map(x => `«${x.name}»`).join('، ')}) — المحاضرات دي مش هتتنشر لحد ما تتقفل`); });
  // 4. Nerdio: failed uploads → try again (up to 5 times), modules not linked
  await safe('نيرديو', async () => { const N = require('./nerdio'); N.ensure && N.ensure();
    const bad = all("SELECT j.*, l.name FROM nerdio_jobs j JOIN lectures l ON l.id=j.lecture_id WHERE j.status='error'");
    for (const j of bad) { if (fix && j.tries < 5 && !/مش مربوط|مالهاش مادة|مش متسجلة على موديول/.test(j.error || '')) { run("UPDATE nerdio_jobs SET status='pending', error=NULL WHERE id=?", j.id); fixed.push(`⬆️ «${j.name}» اترجّعت لطابور الرفع على نيرديو`); } else problems.push(`⬆️ «${j.name}» مارفعتش على نيرديو: ${j.error || '—'}`); }
    if (!bad.length) ok.push('الرفع على نيرديو مفيهوش أخطاء'); });
  // 5. approved lectures of auto batches never posted to their private channel
  await safe('القنوات', async () => { const AC = require('./autocoord');
    const ls = all(`SELECT l.* FROM lectures l JOIN batches b ON b.id=l.batch_id WHERE b.auto=1 AND COALESCE(l.up_chan,0)=0 AND l.video_file IS NOT NULL AND l.video_ok_at IS NOT NULL AND l.video_ok_at<? AND (l.no_q=1 OR l.q_ok_at IS NOT NULL) AND l.video_ok_at>?`, T - 3 * H, T - 30 * 24 * H);
    for (const l of ls.slice(0, 15)) { if (!AC.privChan(l)) { problems.push(`📢 «${l.name}» معتمدة ومفيش قناة خاصة للموديول/الدفعة تتنشر فيها`); continue; } if (fix) { const r = await AC.tryUpload(l).catch(() => false); (r ? fixed : problems).push(r ? `📢 «${l.name}» اتنشرت في القناة (كانت واقفة)` : `📢 «${l.name}» مش راضية تتنشر في القناة`); } } });
  // 6. storage
  await safe('المساحة', async () => { const fs = require('node:fs'); if (!fs.statfsSync) return; const s = fs.statfsSync(D.DATA_DIR), used = 1 - s.bavail / s.blocks;
    if (fix) { const n = require('./guide').cleanup(); if (n) fixed.push(`🧹 اتمسح صور سلايدات ${n} دليل قديم (الملفات نفسها فاضلة)`); }
    if (used > 0.85) problems.push(`💾 مساحة السيرفر ${Math.round(used * 100)}% مليانة`); else ok.push(`المساحة ${Math.round(used * 100)}%`); });
  // 7. errors of the last day
  const errs = summary(T - 24 * H, T); if (errs.length) problems.push(...errs.map(x => '🐞 ' + x));
  const res = { at: T, fixed, problems, ok }; run("INSERT INTO settings(key,value) VALUES('health_last',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(res));
  if (fixed.length) log('check', `اتصلّح لوحده: ${fixed.length}`);
  return res;
}
const last = () => { try { return JSON.parse(setting('health_last') || 'null'); } catch { return null; } };
const text = r => { let ac = ''; try { ac = (D.academy(D.aid()) || {}).name || ''; } catch { /* */ }
  return `🩺 فحص النظام · ${ac}\n${r.fixed.length ? `\n✅ اتصلّح لوحده (${r.fixed.length}):\n${r.fixed.map(x => '• ' + x).join('\n')}\n` : ''}${r.problems.length ? `\n⚠️ محتاج منك (${r.problems.length}):\n${r.problems.map(x => '• ' + x).join('\n')}` : '\nكله تمام ✓'}`.slice(0, 3900); };
async function tick() {
  const hm = L.localHM(), at = setting('health_time') || '09:00', today = L.dayStr(); if (hm < at || setting('health_day') === today) return;
  run("INSERT INTO settings(key,value) VALUES('health_day',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", today);
  const r = await check({ fix: true }); if (r.problems.length || r.fixed.length) await require('./bot').sendAdmin(text(r)).catch(() => null);
  try { run('DELETE FROM health_log WHERE at<?', Date.now() - 60 * 24 * H); } catch { /* */ }
}
module.exports = { ensure, log, recent, summary, check, last, text, tick, KINDS };
