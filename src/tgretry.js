'use strict';
// v2.31 Telegram rate limits: when Telegram answers 429 (too many messages) it says how long to wait.
// Every bot (team, leaders, feedback, doctor bank) goes through fetch → wrap it once here:
// wait what Telegram asks and send again, instead of the message getting lost silently.
// Optional pacing per bot token with TG_MIN_GAP_MS.
const TG = () => process.env.TG_API || 'https://api.telegram.org';
const orig = globalThis.fetch;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const lastAt = new Map(); // token → last send time
const stats = { retried: 0, gaveUp: 0 };
const GAP = Number(process.env.TG_MIN_GAP_MS || 0); // optional pacing; bulk sends already pace themselves

async function pace(token) {
  if (!GAP) return;
  const prev = lastAt.get(token) || 0, now = Date.now(), at = Math.max(now, prev + GAP);
  lastAt.set(token, at); if (at > now) await sleep(at - now);
}

// v2.36 local Bot API server (--local): getFile gives an absolute path on disk instead of a download link.
// Every place that downloads «${TG}/file/bot<token>/<file_path>» keeps working: serve those from disk.
function localFile(u, base) {
  const m = u.startsWith(base + '/file/bot') ? /^\/file\/bot[^/]+\/(\/.+)$/.exec(u.slice(base.length)) : null; if (!m) return null;
  const fs = require('node:fs'), p = decodeURIComponent(m[1]); if (!p.startsWith('/') || p.includes('..') || !fs.existsSync(p)) return new Response(null, { status: 404 });
  const { Readable } = require('node:stream'); return new Response(Readable.toWeb(fs.createReadStream(p)), { status: 200, headers: { 'content-length': String(fs.statSync(p).size) } });
}
// v2.37 staff never read that the work is done by AI: role names in every bot message and caption
const AIW = [[/المنسق الذكي/g, 'فريق المتابعة'], [/مفتاح (?:Claude|كلود)(?: API)?/g, 'إعداد المراجعة'], [/(?:Claude|كلود)/g, 'مسؤول المراجعة'], [/الذكاء الاصطناعي/g, 'فريق المتابعة'], [/التحليل الذكي/g, 'التحليل'], [/الأسئلة الذكية/g, 'الأسئلة'], [/🤖/g, '🗂']];
const AIRE = /المنسق الذكي|Claude|كلود|الذكاء الاصطناعي|التحليل الذكي|الأسئلة الذكية|🤖/;
const unAI = t => (typeof t === 'string' && AIRE.test(t) ? AIW.reduce((x, [re, to]) => x.replace(re, to), t) : t);
function scrubBody(opts) {
  if (!opts || !opts.body || process.env.SHOW_AI_NAMES === '1') return opts;
  if (typeof opts.body === 'string') { if (!AIRE.test(opts.body)) return opts; try { const j = JSON.parse(opts.body); for (const k of ['text', 'caption']) if (j[k]) j[k] = unAI(j[k]); if (j.reply_markup && j.reply_markup.inline_keyboard) for (const row of j.reply_markup.inline_keyboard) for (const b of row) if (b.text) b.text = unAI(b.text); return { ...opts, body: JSON.stringify(j) }; } catch { return opts; } }
  if (typeof FormData !== 'undefined' && opts.body instanceof FormData) { const c = opts.body.get('caption'); if (typeof c === 'string' && AIRE.test(c)) opts.body.set('caption', unAI(c)); }
  return opts;
}
async function tgFetch(url, opts) {
  const u = String(url), base = TG();
  if (u.startsWith(base + '/bot') && opts && opts.method === 'POST') opts = scrubBody(opts);
  const lf = localFile(u, base); if (lf) return lf;
  if (!u.startsWith(base + '/bot') || !opts || opts.method !== 'POST') return orig(url, opts);
  const token = u.slice(base.length + 4).split('/')[0];
  for (let attempt = 0; ; attempt++) {
    await pace(token);
    let r;
    try { r = await orig(url, opts); } catch (e) { if (attempt < 2 && /ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket/i.test(String(e.cause?.code || e.message))) { await sleep(1000 * (attempt + 1)); continue; } throw e; }
    if (r.status === 429 || (r.status >= 502 && r.status <= 504)) {
      if (attempt >= 4) { stats.gaveUp++; return r; }
      let wait = 1;
      if (r.status === 429) { try { wait = Number((await r.clone().json()).parameters?.retry_after) || 1; } catch {} }
      wait = Math.min(Math.max(wait, 1), 60);
      stats.retried++;
      lastAt.set(token, Date.now() + wait * 1000);
      await sleep(wait * 1000 + 100);
      continue;
    }
    return r;
  }
}
if (!globalThis.fetch.__tgRetry) { tgFetch.__tgRetry = true; globalThis.fetch = tgFetch; }
module.exports = { stats, unAI };
