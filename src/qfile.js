'use strict';
// v2.46.17 «Lecture + Questions» = the doctor's own file, untouched, with question pages added to it.
//  PDF → the same PDF (its pages exactly as they are) + question pages of the same size, after each part and at the end.
//  PPTX → the same PPTX (its slides as they are) + real, editable question slides (text boxes) of the same size.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), zlib = require('node:zlib');
const { execFile } = require('node:child_process');
const sh = (cmd, args, o = {}) => new Promise((res, rej) => require('./heavy').exec(cmd, args, { maxBuffer: 64 << 20, timeout: 300e3, ...o }, (e, out) => (e ? rej(e) : res(String(out)))));
const L8 = 'ABCDEFGH';
const ar = s => /[؀-ۿ]/.test(String(s || ''));
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const xesc = s => esc(s).replace(/'/g, '&apos;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const LV = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

/* ---------- what goes on the question pages (one list of lines, used for PDF and PPTX) ---------- */
// a line: { t: text, k: 'h' (heading) | 'sub' | 'q' | 'o' (option) | 'a' (answer) | 'ar' (Arabic line) | 'gap' }
function checkLines(c) {
  const out = [{ t: `Check yourself${c.part ? ` · ${c.part}` : ''}`, k: 'h' }];
  c.mcqs.forEach((q, i) => { out.push({ t: `${i + 1}. ${q.q}`, k: 'q' }); (q.options || []).forEach((o, k) => out.push({ t: `${L8[k]}. ${o}`, k: 'o' })); });
  out.push({ t: '', k: 'gap' });
  c.mcqs.forEach((q, i) => out.push({ t: `${i + 1}. ${q.answer || '?'}${q.why ? ` · ${q.why}` : ''}`, k: 'a' }));
  return out;
}
function endLines(j) {
  const out = [], mcq = j.mcqs || [], cases = j.cases || [];
  if (mcq.length) { out.push({ t: `Questions · ${mcq.length}`, k: 'h' });
    mcq.forEach((q, i) => { if (q.level && LV[q.level] && (i === 0 || mcq[i - 1].level !== q.level)) out.push({ t: `${LV[q.level]} · ${mcq.filter(x => x.level === q.level).length}`, k: 'sub' });
      out.push({ t: `${i + 1}. ${q.q}`, k: 'q' }); (q.options || []).forEach((o, k) => out.push({ t: `${L8[k]}. ${o}`, k: 'o' })); }); }
  if (cases.length) { out.push({ t: cases.length > 1 ? 'Cases' : 'Case', k: 'h', page: true });
    cases.forEach((c, i) => { out.push({ t: `Case ${i + 1}: ${c.scenario}`, k: 'q' }); (c.questions || []).forEach((q, k) => out.push({ t: `${k + 1}) ${q}`, k: 'o' })); }); }
  if ((j.focus_ar || []).length) { out.push({ t: 'ركّز على هذه النقاط', k: 'h', rtl: true, page: true }); j.focus_ar.forEach(x => out.push({ t: x, k: 'ar' })); }
  if (mcq.length || cases.length) { out.push({ t: 'Answers', k: 'h', page: true });
    mcq.forEach((q, i) => out.push({ t: `${i + 1}. ${q.answer || '?'}${q.why ? ` · ${q.why}` : ''}`, k: 'a' }));
    cases.forEach((c, i) => out.push({ t: `Case ${i + 1}: ${(c.answers || []).map((a, k) => `${k + 1}) ${a}`).join(' · ')}`, k: 'a' })); }
  return out;
}
// where the questions go: after the last page of each part; parts that are not clear → everything at the end
function plan(j, nPages) {
  const ck = (j.checks || []).filter(c => c && c.after >= 1 && c.after <= nPages && (c.mcqs || []).length).slice().sort((a, b) => a.after - b.after);
  return { checks: ck.filter(c => c.after < nPages), tail: ck.filter(c => c.after >= nPages) };
}

/* ---------- PDF ---------- */
async function pdfPages(file) {
  const info = await sh('pdfinfo', [file]); const n = Number((/Pages:\s+(\d+)/.exec(info) || [])[1] || 0);
  const m = /Page size:\s+([\d.]+) x ([\d.]+)/.exec(info), rot = Number((/Page rot:\s+(\d+)/.exec(info) || [])[1] || 0);
  let w = m ? Number(m[1]) : 595, h = m ? Number(m[2]) : 842; if (rot % 180 === 90) [w, h] = [h, w];
  return { n, w, h };
}
const FONTS = `'Noto Sans','DejaVu Sans',Arial,sans-serif`, AFONTS = `'Noto Naskh Arabic','Noto Sans Arabic','Noto Kufi Arabic','DejaVu Sans',sans-serif`;
function pageHtml(lines, w, h) {
  const base = Math.max(9.5, Math.min(14, w / 60)), pad = Math.round(Math.min(w, h) * 0.07);
  const row = x => {
    if (x.k === 'gap') return '<div class="gap"></div>';
    const rtl = x.rtl || x.k === 'ar' || ar(x.t) && !/[A-Za-z]{3}/.test(String(x.t).slice(0, 6));
    return `<div class="${x.k}${x.page ? ' pg' : ''}" dir="${rtl ? 'rtl' : 'ltr'}">${esc(x.t)}</div>`;
  };
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@page{size:${w}pt ${h}pt;margin:0}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;padding:0;background:#fff}
body{font-family:${FONTS};color:#1c2433;font-size:${base}pt;line-height:1.45}
table.p{width:100%;border-collapse:collapse}table.p>thead td{height:${pad}pt}table.p>tfoot td{height:${pad}pt}table.p>tbody>tr>td{padding:0 ${pad}pt}
div{unicode-bidi:plaintext}
[dir=rtl]{text-align:right;font-family:${AFONTS}}
.h{font-size:${(base * 1.35).toFixed(1)}pt;font-weight:700;color:#1f3b5c;border-bottom:1px solid #cfd8e3;padding-bottom:.25em;margin:0 0 .6em;break-after:avoid}
.blk.pg{break-before:page}
.sub{font-size:${(base * .85).toFixed(1)}pt;font-weight:700;color:#6b7a90;letter-spacing:.05em;text-transform:uppercase;margin:.8em 0 .3em;break-after:avoid}
.q{font-weight:700;margin:.75em 0 .25em;break-after:avoid}
.o{margin:.12em 0 .12em 1.2em;break-inside:avoid}
.a{font-size:${(base * .9).toFixed(1)}pt;margin:.3em 0;color:#2b3542;break-inside:avoid}
.ar{margin:.45em 0;font-size:${(base * 1.05).toFixed(1)}pt}
.blk{break-inside:avoid}.opts2{display:grid;grid-template-columns:1fr 1fr;column-gap:1.5em}
.gap{height:.6em;border-bottom:1px dashed #b9c3cf;margin-bottom:.5em}
</style></head><body><table class="p"><thead><tr><td></td></tr></thead><tfoot><tr><td></td></tr></tfoot><tbody><tr><td>
${blocksOf(lines).map(b => { const os = b.filter(x => x.k === 'o'), two = os.length >= 2 && os.every(x => String(x.t).length <= 48); return `<div class="blk${b.some(x => x.page) ? ' pg' : ''}">${b.filter(x => x.k !== 'o').map(row).join('')}${os.length ? `<div class="${two ? 'opts2' : 'opts'}">${os.map(row).join('')}</div>` : ''}</div>`; }).join('\n')}
</td></tr></tbody></table></body></html>`;
}
// orig.pdf + questions → out.pdf (the doctor's pages are copied as they are, never redrawn)
async function buildPdf(orig, j, out) {
  const H = require('./htmlpdf'), { n, w, h } = await pdfPages(orig); if (!n) throw new Error('مقدرتش أقرا ملف المحاضرة');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vmq-'));
  try {
    const p = plan(j, n), seg = [];
    for (const c of p.checks) { const f = path.join(dir, `ck${c.after}.pdf`); fs.writeFileSync(f, await H.render(pageHtml(checkLines(c), w, h))); seg.push([c.after, f]); }
    const endL = [...p.tail.flatMap(c => [...checkLines(c), { t: '', k: 'gap' }]), ...endLines(j)];
    let endF = null; if (endL.length) { endF = path.join(dir, 'end.pdf'); fs.writeFileSync(endF, await H.render(pageHtml(endL.map((x, i) => (i === 0 ? { ...x, page: false } : x)), w, h))); }
    await sh('pdfseparate', [orig, path.join(dir, 'p-%d.pdf')], { timeout: 600e3 });
    const list = []; for (let i = 1; i <= n; i++) { list.push(path.join(dir, `p-${i}.pdf`)); for (const [a, f] of seg) if (a === i) list.push(f); }
    if (endF) list.push(endF);
    await sh('pdfunite', [...list, out], { timeout: 600e3 });
    return { pages: n, added: list.length - n };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// v2.46.19 the platform copy (students / Nerdio): a first page with the logo, the academy, the title, the verse and the Telegram contact,
// then the same pages with the logo as a light watermark and a small line (logo · academy · Telegram) at the bottom of every page. The doctor copy stays clean.
function coverHtml(b, w, h) {
  const H = require('./htmlpdf'), [main, acc] = H.THEMES[b.theme] || H.THEMES.navy, s = Math.min(w, h), base = Math.max(10, Math.min(18, s / 34));
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>@page{size:${w}pt ${h}pt;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;padding:0;width:${w}pt;height:${h}pt;overflow:hidden}body{font-family:${FONTS};background:${main};color:#fff;position:relative}body:after{content:'';position:absolute;left:0;right:0;bottom:0;height:${(s * 0.025).toFixed(0)}pt;background:${acc}}
.box{position:absolute;inset:${(s * 0.08).toFixed(0)}pt;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:${(base * 0.9).toFixed(1)}pt}
.logo{height:${(s * 0.2).toFixed(0)}pt;max-width:${(w * 0.45).toFixed(0)}pt;object-fit:contain;background:#fff;border-radius:${(s * 0.02).toFixed(0)}pt;padding:${(s * 0.012).toFixed(0)}pt}
.brand{font-size:${(base * 1.15).toFixed(1)}pt;font-weight:700;letter-spacing:.04em;color:${acc}}
h1{margin:0;font-size:${(base * 2.1).toFixed(1)}pt;line-height:1.25;unicode-bidi:plaintext}
.kind{display:inline-block;background:${acc};color:${main};font-weight:700;border-radius:99pt;padding:.25em 1.1em;font-size:${base.toFixed(1)}pt}
.chips{display:flex;gap:.5em;flex-wrap:wrap;justify-content:center}.chip{border:1px solid rgba(255,255,255,.55);color:#fff;border-radius:99pt;padding:.25em 1em;font-size:${(base * 0.9).toFixed(1)}pt}
.verse{font-family:${AFONTS};font-size:${(base * 0.95).toFixed(1)}pt;color:#e8edf5;margin-top:${(base * 1.2).toFixed(1)}pt}
.tg{font-size:${(base * 0.9).toFixed(1)}pt;color:#fff;opacity:.9}</style></head><body><div class="box">
${b.logo ? `<img class="logo" src="${b.logo}">` : ''}${b.brand ? `<div class="brand">${esc(b.brand)}</div>` : ''}
<h1 dir="${ar(b.title) ? 'rtl' : 'ltr'}">${esc(b.title || '')}</h1><div class="chips"><span class="kind">Lecture + Questions</span>${(b.chips || []).filter(Boolean).map(c => `<span class="chip">${esc(c)}</span>`).join('')}</div>
<div class="verse" dir="rtl">🤍 ${esc(b.verse || '')}</div>${b.contact ? `<div class="tg" dir="rtl">للتواصل على تليجرام: <span dir="ltr">${esc(b.contact)}</span></div>` : ''}
</div></body></html>`;
}
function overlayHtml(b, w, h) {
  const s = Math.min(w, h), fh = Math.max(9, Math.min(16, s / 40));
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>@page{size:${w}pt ${h}pt;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;padding:0;width:${w}pt;height:${h}pt;overflow:hidden;background:transparent}body{font-family:${FONTS};position:relative}
.wm{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}.wm img{width:${(s * 0.55).toFixed(0)}pt;max-height:${(s * 0.55).toFixed(0)}pt;object-fit:contain;opacity:.06;transform:rotate(-18deg)}
.ft{position:absolute;bottom:${(fh * 0.3).toFixed(1)}pt;right:${(fh * 0.3).toFixed(1)}pt;opacity:.8;display:flex;align-items:center;gap:${(fh * 0.4).toFixed(1)}pt;background:rgba(255,255,255,.85);border-radius:99pt;padding:${(fh * 0.12).toFixed(1)}pt ${(fh * 0.7).toFixed(1)}pt;font-size:${(fh * 0.62).toFixed(1)}pt;color:#33415c;white-space:nowrap}
.ft img{height:${(fh * 0.95).toFixed(1)}pt;object-fit:contain}</style></head><body>
${b.logo ? `<div class="wm"><img src="${b.logo}"></div>` : ''}${b.brand || b.contact || b.logo ? `<div class="ft">${b.logo ? `<img src="${b.logo}">` : ''}${b.brand ? `<b>${esc(b.brand)}</b>` : ''}${b.contact ? `<span dir="ltr">✈️ Telegram: ${esc(b.contact)}</span>` : ''}</div>` : ''}
</body></html>`;
}
async function brandPdf(src, out, b) {
  const H = require('./htmlpdf'), { n, w, h } = await pdfPages(src); if (!n) throw new Error('مقدرتش أقرا الملف');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vmb-'));
  try {
    const cover = path.join(dir, 'cover.pdf'), ov = path.join(dir, 'ov.pdf'), body = path.join(dir, 'body.pdf');
    const W = Math.max(200, Math.min(2000, w || 595)), Hh = Math.max(200, Math.min(2000, h || 842)); // a page size read wrong never makes a broken first page
    fs.writeFileSync(cover, await H.render(coverHtml(b, W, Hh))); fs.writeFileSync(ov, await H.render(overlayHtml(b, W, Hh)));
    // qpdf exits 3 on warnings with a good file; without qpdf (an old image) the first page still goes, the pages stay as they are
    let laid = true; await sh('qpdf', [src, '--overlay', ov, '--repeat=1', '--', body], { timeout: 600e3 }).catch(e => { if (!fs.existsSync(body)) { laid = false; console.error('brand overlay', e.message); } });
    // v2.46.21 pdfunite refuses some files (encrypted / damaged): qpdf joins them instead; and the other way round
    const parts = [cover, laid ? body : src]; await sh('pdfunite', [...parts, out], { timeout: 600e3 }).catch(async e1 => { try { await sh('qpdf', ['--empty', '--pages', ...parts, '--', out], { timeout: 600e3 }); } catch (e2) { if (!fs.existsSync(out)) throw new Error(`مقدرتش أجمّع نسخة المنصة: ${String(e1.message || e1).slice(0, 120)}`); } });
    if (!fs.existsSync(out) || fs.statSync(out).size < 1000) throw new Error('نسخة المنصة طلعت فاضية');
    return { pages: n + 1, laid };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/* ---------- a small zip reader / writer (PPTX is a zip) ---------- */
let CRC; const crc32 = buf => { if (zlib.crc32) return zlib.crc32(buf) >>> 0; if (!CRC) { CRC = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC[i] = c >>> 0; } } let c = 0xFFFFFFFF; for (const b of buf) c = CRC[(c ^ b) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function unzip(buf) {
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--; if (e < 0) throw new Error('الملف مش PowerPoint سليم');
  const cnt = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16); const files = new Map();
  for (let i = 0; i < cnt; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('الملف مش PowerPoint سليم');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8'); p += 46 + nlen + xlen + clen;
    const ds = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), raw = buf.slice(ds, ds + csize);
    files.set(name, method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw));
  }
  return files;
}
function zip(files) {
  const parts = [], cen = []; let off = 0;
  for (const [name, data0] of files) {
    const data = Buffer.isBuffer(data0) ? data0 : Buffer.from(data0, 'utf8'), nb = Buffer.from(name, 'utf8'), comp = zlib.deflateRawSync(data, { level: 6 }), crc = crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(0x00210000, 10); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(0x00210000, 12); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, nb, comp); cen.push(ch, nb); off += 30 + nb.length + comp.length;
  }
  const cd = Buffer.concat(cen), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.size, 8); end.writeUInt16LE(files.size, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}

/* ---------- PPTX ---------- */
const EMU = 12700; // per point
// lines → blocks that never split: a heading / level stays with what follows it, a question stays with its options
function blocksOf(lines) {
  const out = []; let cur = null, carry = [];
  for (const x of lines) {
    if (x.k === 'h' || x.k === 'sub') { if (cur) { out.push(cur); cur = null; } carry.push(x); continue; }
    if (x.k === 'o' && cur) { cur.push(x); continue; }
    if (cur) out.push(cur); cur = [...carry, x]; carry = [];
  }
  if (cur) out.push(cur); if (carry.length) out.push(carry);
  return out;
}
function slidesOfLines(lines, cxPt, cyPt, size) { // split into slides that fit (measure: average letter ≈ .47 of the font size, line = 1.2)
  const boxW = cxPt * 0.88, boxH = cyPt * 0.84, pages = []; let cur = [], used = 0, head = null;
  const sz = x => (x.k === 'h' ? size * 1.3 : x.k === 'a' || x.k === 'sub' ? size * 0.85 : size);
  const hOf = x => (x.k === 'gap' ? size * 0.8 : Math.max(1, Math.ceil(String(x.t).length * sz(x) * 0.47 / (x.k === 'o' ? boxW - 27 : boxW))) * sz(x) * 1.2 + (x.k === 'q' || x.k === 'h' ? size * 0.45 : size * 0.1));
  for (const b of blocksOf(lines)) {
    const bh = b.reduce((a, x) => a + hOf(x), 0), newPage = b.some(x => x.page);
    for (const x of b) if (x.k === 'h') head = x;
    if (cur.length && (newPage || used + bh > boxH)) { pages.push(cur); cur = []; used = 0; if (head && !b.some(x => x.k === 'h')) { const h2 = { ...head, cont: true }; cur.push(h2); used += hOf(h2); } }
    cur.push(...b); used += bh;
  }
  if (cur.length) pages.push(cur);
  return pages;
}
function slideXml(lines, cx, cy, size) {
  const color = { h: '1F3B5C', sub: '6B7A90', q: '1C2433', o: '1C2433', a: '2B3542', ar: '1C2433' };
  const para = x => {
    if (x.k === 'gap') return `<a:p><a:pPr><a:spcBef><a:spcPts val="600"/></a:spcBef></a:pPr><a:endParaRPr lang="en-US" sz="${Math.round(size * 50)}" dirty="0"/></a:p>`;
    const rtl = x.rtl || x.k === 'ar', s = Math.round((x.k === 'h' ? size * 1.3 : x.k === 'a' || x.k === 'sub' ? size * 0.85 : size) * 100), b = x.k === 'h' || x.k === 'q' || x.k === 'sub' ? ' b="1"' : '';
    const before = x.k === 'q' || x.k === 'h' ? 900 : 200, ind = x.k === 'o' ? (rtl ? ' marR="342900"' : ' marL="342900"') : '';
    return `<a:p><a:pPr algn="${rtl ? 'r' : 'l'}"${rtl ? ' rtl="1"' : ''}${ind}><a:spcBef><a:spcPts val="${before}"/></a:spcBef></a:pPr><a:r><a:rPr lang="${rtl ? 'ar-EG' : 'en-US'}" altLang="en-US" sz="${s}"${b} dirty="0"><a:solidFill><a:srgbClr val="${color[x.k] || '1C2433'}"/></a:solidFill><a:latin typeface="Calibri"/><a:cs typeface="Arial"/></a:rPr><a:t>${xesc(x.cont ? x.t + ' (continued)' : x.t)}</a:t></a:r></a:p>`;
  };
  const x0 = Math.round(cx * 0.06), y0 = Math.round(cy * 0.08), w = Math.round(cx * 0.88), h = Math.round(cy * 0.84);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" showMasterSp="0"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr><p:sp><p:nvSpPr><p:cNvPr id="2" name="Questions"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x0}" y="${y0}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/>${lines.map(para).join('')}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}
const relsOf = (files, part) => { const d = path.posix.dirname(part), f = `${d}/_rels/${path.posix.basename(part)}.rels`; return files.has(f) ? files.get(f).toString('utf8') : null; };
function buildPptxBuf(buf, j) {
  const files = unzip(buf); let pres = files.get('ppt/presentation.xml'), prels = files.get('ppt/_rels/presentation.xml.rels'), ct = files.get('[Content_Types].xml');
  if (!pres || !prels || !ct) throw new Error('الملف مش PowerPoint سليم'); pres = pres.toString('utf8'); prels = prels.toString('utf8'); ct = ct.toString('utf8');
  const sz = /<p:sldSz[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/.exec(pres) || /<p:sldSz[^>]*\bcy="(\d+)"[^>]*\bcx="(\d+)"/.exec(pres); const cx = sz ? Number(sz[1]) : 12192000, cy = sz ? Number(sz[2]) : 6858000;
  const lst = /<p:sldIdLst>([\s\S]*?)<\/p:sldIdLst>/.exec(pres); if (!lst) throw new Error('الملف مفيهوش سلايدات');
  const ids = [...lst[1].matchAll(/<p:sldId\b[^>]*\/>/g)].map(m => m[0]); const n = ids.length;
  const relMap = new Map([...prels.matchAll(/<Relationship\b[^>]*>/g)].map(m => [(/Id="([^"]+)"/.exec(m[0]) || [])[1], (/Target="([^"]+)"/.exec(m[0]) || [])[1]]));
  // a layout for the new slides: the blank one, else the one of the last slide
  const layouts = [...files.keys()].filter(f => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(f));
  let layout = layouts.find(f => /<p:cSld[^>]*>/.test(files.get(f).toString('utf8')) && /type="blank"/.test(files.get(f).toString('utf8').slice(0, 600)));
  if (!layout) { const lastRid = (/r:id="([^"]+)"/.exec(ids[n - 1] || '') || [])[1], lastT = relMap.get(lastRid); const lr = lastT && relsOf(files, 'ppt/' + lastT.replace(/^\/?ppt\//, '')); const m = lr && /Target="([^"]*slideLayout\d+\.xml)"/.exec(lr); if (m) layout = path.posix.normalize(path.posix.join('ppt/slides', m[1])); }
  if (!layout) layout = layouts[0]; if (!layout) throw new Error('الملف مفيهوش layout');
  const size = Math.max(12, Math.min(24, (cx / EMU) / 34));
  let maxId = Math.max(255, ...[...lst[1].matchAll(/\bid="(\d+)"/g)].map(m => Number(m[1]))), slideNo = Math.max(0, ...[...files.keys()].map(f => Number((/^ppt\/slides\/slide(\d+)\.xml$/.exec(f) || [])[1] || 0))), rk = 0;
  const addSlides = lines => slidesOfLines(lines, cx / EMU, cy / EMU, size).map(ls => {
    slideNo++; maxId++; let rid; do rid = `rIdQ${++rk}`; while (relMap.has(rid));
    const part = `ppt/slides/slide${slideNo}.xml`; files.set(part, Buffer.from(slideXml(ls, cx, cy, size), 'utf8'));
    files.set(`ppt/slides/_rels/slide${slideNo}.xml.rels`, Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/${path.posix.basename(layout)}"/></Relationships>`, 'utf8'));
    ct = ct.replace('</Types>', `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>`);
    prels = prels.replace('</Relationships>', `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${slideNo}.xml"/></Relationships>`); relMap.set(rid, `slides/slide${slideNo}.xml`);
    return `<p:sldId id="${maxId}" r:id="${rid}"/>`; });
  const p = plan(j, n), after = new Map(); for (const c of p.checks) after.set(c.after, [...(after.get(c.after) || []), ...addSlides(checkLines(c))]);
  const tail = addSlides([...p.tail.flatMap(c => [...checkLines(c), { t: '', k: 'gap' }]), ...endLines(j)].map((x, i) => (i === 0 ? { ...x, page: false } : x)));
  const out = []; ids.forEach((x, i) => { out.push(x); out.push(...(after.get(i + 1) || [])); }); out.push(...tail);
  pres = pres.replace(lst[0], `<p:sldIdLst>${out.join('')}</p:sldIdLst>`);
  // PowerPoint «sections»: every slide must be in one, the new ones go in the section of the slide before them
  if (/<p14:sectionLst/.test(pres)) { const idOf = x => (/\bid="(\d+)"/.exec(x) || [])[1]; let prev = null; const follow = new Map();
    for (const x of out) { const isNew = /r:id="rIdQ\d+"/.test(x); if (isNew && prev) follow.set(prev, [...(follow.get(prev) || []), idOf(x)]); else if (!isNew) prev = idOf(x); }
    const last = new Map(); for (const [a, b] of follow) last.set(a, b);
    pres = pres.replace(/<p14:sldId id="(\d+)"\/>/g, (m, id) => m + (last.get(id) || []).map(n => `<p14:sldId id="${n}"/>`).join('')); }
  files.set('ppt/presentation.xml', Buffer.from(pres, 'utf8')); files.set('ppt/_rels/presentation.xml.rels', Buffer.from(prels, 'utf8')); files.set('[Content_Types].xml', Buffer.from(ct, 'utf8'));
  // the slide count in docProps/app.xml (PowerPoint shows it in the file info)
  if (files.has('docProps/app.xml')) files.set('docProps/app.xml', Buffer.from(files.get('docProps/app.xml').toString('utf8').replace(/<Slides>\d+<\/Slides>/, `<Slides>${out.length}</Slides>`), 'utf8'));
  return { buf: zip(files), slides: n, added: out.length - n };
}
async function buildPptx(orig, j, out) { const r = buildPptxBuf(fs.readFileSync(orig), j); fs.writeFileSync(out, r.buf); return r; }

module.exports = { brandPdf, coverHtml, overlayHtml, blocksOf, buildPdf, buildPptx, buildPptxBuf, pageHtml, checkLines, endLines, plan, pdfPages, unzip, zip };
