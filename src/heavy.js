'use strict';
// v2.46.24 the heavy tools (LibreOffice, pdftoppm, OCR, ghostscript …) run at most two at a time and at a lower priority,
// so the dashboard and the bots stay quick while files are being compared / cleaned / guides made.
const fs = require('node:fs');
const { execFile } = require('node:child_process');
const MAX = Math.max(1, Math.min(8, Number(process.env.VMX_HEAVY) || 2));
let running = 0; const queue = [];
let NICE = null;
function nice() { if (NICE !== null) return NICE; NICE = ''; for (const p of ['/usr/bin/nice', '/bin/nice']) { try { fs.accessSync(p, fs.constants.X_OK); NICE = p; break; } catch { /* next */ } } return NICE; }
function next() { while (running < MAX && queue.length) { const job = queue.shift(); running++; let freed = false; job(() => { if (freed) return; freed = true; running--; setImmediate(next); }); } }
// the same as child_process.execFile(cmd, args, opts, cb), queued
function exec(cmd, args, opts, cb) {
  queue.push(done => { const n = process.env.VMX_NICE === '0' ? '' : nice(), c = n || cmd, a = n ? ['-n', '10', cmd, ...args] : args;
    try { execFile(c, a, opts, (e, out, err) => { done(); cb(e, out, err); }); } catch (e) { done(); cb(e); } });
  next();
}
const stats = () => ({ running, waiting: queue.length, max: MAX });
module.exports = { exec, stats };
