'use strict';
// v2.41 opening big lecture files on any device (a 31 MB PDF on an iPad showed a black screen):
//  • files are kept on the server the first time they're fetched from Telegram (on arrival, by the matching step)
//  • served from disk with Range support and a real size (Safari / iPad need both)
//  • a light «pages» view: each page as a small picture (pdftoppm), so comparing two files works on a phone,
//    side by side, without opening the PDF at all. Pictures are made once and kept.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const D = require('./db');

const dir = () => { const d = path.join(D.DATA_DIR || path.join(__dirname, '..', 'data'), 'pages'); fs.mkdirSync(d, { recursive: true }); return d; };
const sh = (cmd, args, timeout = 300e3) => new Promise((ok, no) => execFile(cmd, args, { timeout, maxBuffer: 50 * 1024 * 1024 }, (e, out) => (e ? no(e) : ok(out))));

// stream a file from disk; supports «Range: bytes=a-b» (Safari asks for the PDF in pieces)
function send(req, res, file, mime, name, inline = true) {
  const st = fs.statSync(file), size = st.size, disp = `${inline ? 'inline' : 'attachment'}; filename="file"; filename*=UTF-8''${encodeURIComponent(name || path.basename(file))}`;
  const base = { 'content-type': mime || 'application/octet-stream', 'content-disposition': disp, 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(String((req && req.headers && req.headers.range) || ''));
  if (m && (m[1] || m[2])) {
    let a = m[1] ? Number(m[1]) : size - Number(m[2]), b = m[1] && m[2] ? Number(m[2]) : size - 1; if (!m[1]) b = size - 1;
    if (!(a >= 0 && a < size && b >= a)) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end(); }
    b = Math.min(b, size - 1); res.writeHead(206, { ...base, 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': b - a + 1 });
    return fs.createReadStream(file, { start: a, end: b }).pipe(res);
  }
  res.writeHead(200, { ...base, 'content-length': size }); return fs.createReadStream(file).pipe(res);
}
// a buffer kept as a file (when the original is only on Telegram), keyed by its content
function keep(buf, ext = '') { const h = crypto.createHash('sha1').update(buf).digest('hex'), f = path.join(dir(), `${h}${ext}`); if (!fs.existsSync(f)) fs.writeFileSync(f, buf); return f; }
const isPdf = file => { try { const fd = fs.openSync(file, 'r'), b = Buffer.alloc(4); fs.readSync(fd, b, 0, 4, 0); fs.closeSync(fd); return b.toString('binary') === '%PDF'; } catch { return false; } };
// page pictures of a PDF: made once (up to «max» pages), returns how many pages exist and how many pictures are ready
const busy = new Map();
async function pages(file, max = 80) {
  if (!file || !fs.existsSync(file) || !isPdf(file)) return { pages: 0, ready: 0, pdf: false };
  const h = crypto.createHash('sha1').update(file + ':' + fs.statSync(file).size).digest('hex').slice(0, 20), d = path.join(dir(), h); fs.mkdirSync(d, { recursive: true });
  let n = 0; try { const info = await sh('pdfinfo', [file], 30e3); n = Number((/Pages:\s+(\d+)/.exec(info) || [])[1] || 0); } catch { /* unreadable */ }
  const have = () => fs.readdirSync(d).filter(x => /^p-\d+\.jpg$/.test(x)).length;
  if (have() < Math.min(n, max) && !busy.has(h)) busy.set(h, sh('pdftoppm', ['-jpeg', '-jpegopt', 'quality=70', '-scale-to', '900', '-f', '1', '-l', String(Math.min(n, max)), file, path.join(d, 'p')], 600e3).catch(e => console.error('pages', e.message)).finally(() => busy.delete(h)));
  if (busy.has(h) && have() === 0) await Promise.race([busy.get(h), new Promise(r => setTimeout(r, 25e3))]);
  return { pages: n, ready: have(), pdf: true, key: h, limit: max };
}
function pageFile(key, n) {
  if (!/^[a-f0-9]{20}$/.test(String(key))) return null; const d = path.join(dir(), key);
  if (!fs.existsSync(d)) return null; const f = fs.readdirSync(d).find(x => new RegExp(`^p-0*${Number(n)}\\.jpg$`).test(x)); return f ? path.join(d, f) : null;
}
module.exports = { send, keep, pages, pageFile, isPdf };
