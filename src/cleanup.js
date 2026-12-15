'use strict';
// v2.46.12 nightly cleanup of things nobody needs to keep. Never touched: lectures, videos, the original files, the PDFs,
// the text read from the pages (the comparison needs it), anything made with AI (guides, questions, notes), money, prices,
// the activity log (who did what), ratings, tickets, exams.
const fs = require('node:fs');
const path = require('node:path');
const D = require('./db');
const { all, run, setting } = D;
const DAY = 864e5;

// per academy, once a day after 2 at night (Cairo / Riyadh)
function academy(now = Date.now()) {
  const out = { flows: 0, alerts: 0, drafts: 0 };
  const t = n => now - n * DAY;
  try { out.flows = run('DELETE FROM bot_flow_hist WHERE at<?', t(30)).changes; } catch { /* the table isn't there yet */ }
  // only the «once a day» alert marks (their key has a date in it): the other marks stop an alert from coming twice, they stay
  try { out.alerts = run("DELETE FROM alert_log WHERE at<? AND key GLOB '*20[0-9][0-9]-[01][0-9]-[0-3][0-9]*'", t(90)).changes; } catch { /* */ }
  // a file a leader started sending and never finished
  try { const dirL = path.join(D.DATA_DIR, 'leaders');
    for (const f of all("SELECT id, path FROM lfiles WHERE status='draft' AND COALESCE(received_at, arrived_at, 0)<?", t(7))) {
      if (f.path && path.resolve(f.path).startsWith(path.resolve(dirL) + path.sep) && !all('SELECT 1 FROM lfiles WHERE path=? AND id<>?', f.path, f.id).length) { try { fs.unlinkSync(f.path); } catch { /* gone already */ } }
      run("DELETE FROM lfiles WHERE id=? AND status='draft'", f.id); out.drafts++; } } catch (e) { console.error('cleanup drafts', e.message); }
  return out; }
// the page pictures shown in the viewer (made again by themselves the next time a file is opened): folders not used for 45 days
function pictures(now = Date.now()) { let n = 0; const d = path.join(D.DATA_DIR, 'pages'); let xs = []; try { xs = fs.readdirSync(d); } catch { return 0; }
  for (const x of xs) { if (!/^[a-f0-9]{20}$/.test(x)) continue; const p = path.join(d, x); try { const st = fs.statSync(p); if (!st.isDirectory() || now - st.mtimeMs < 45 * DAY) continue;
      const newest = fs.readdirSync(p).reduce((m, f) => { try { return Math.max(m, fs.statSync(path.join(p, f)).atimeMs, fs.statSync(path.join(p, f)).mtimeMs); } catch { return m; } }, st.mtimeMs);
      if (now - newest < 45 * DAY) continue; fs.rmSync(p, { recursive: true, force: true }); n++; } catch { /* */ } }
  return n; }
let lastPics = '';
function tick() { if (setting('cleanup_off') === '1') return null; const L = require('./logic'), day = L.dayStr(), h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', hour12: false }).format(new Date()));
  if (h < 2 || h > 6 || setting('cleanup_day') === day) return null;
  run("INSERT INTO settings(key,value) VALUES('cleanup_day',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", day);
  const r = academy(); if (lastPics !== day) { lastPics = day; r.pictures = pictures(); } return r; }
module.exports = { tick, academy, pictures };
