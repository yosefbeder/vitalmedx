'use strict';
// v2.35 branded PDF documents (lecture summaries, formatted collections) — one fixed design for every file, no libraries.
// Text in Helvetica (Latin / medical English); Arabic is left out on purpose (the content is English).
const W = 595.28, H = 841.89, M = 48;
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const HELVB = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
const WIN = { '•': 0x95, '–': 0x96, '—': 0x97, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '°': 0xb0, '±': 0xb1, 'µ': 0xb5, 'μ': 0xb5, '×': 0xd7, '÷': 0xf7, '²': 0xb2, '³': 0xb3, '¹': 0xb9, '½': 0xbd, '¼': 0xbc, '¾': 0xbe, '·': 0xb7, 'é': 0xe9, 'è': 0xe8, 'ö': 0xf6, 'ü': 0xfc, 'ä': 0xe4, 'ç': 0xe7, '…': 0x85, '‰': 0x89 };
const REPL = { '→': '->', '←': '<-', '↔': '<->', '⇒': '=>', '↑': '(up) ', '↓': '(down) ', '≥': '>=', '≤': '<=', '≈': '~', '≠': '!=', 'α': 'alpha', 'β': 'beta', 'γ': 'gamma', 'δ': 'delta', 'κ': 'kappa', 'λ': 'lambda', 'σ': 'sigma', 'θ': 'theta', 'Δ': 'Delta', '✓': 'v', '✔': 'v', '★': '*', '☆': '*', '‏': '', '‎': '', '\t': ' ' };
const norm = s => String(s ?? '').replace(/[؀-ۿ]+/g, '').replace(/./gu, c => (REPL[c] !== undefined ? REPL[c] : c)).replace(/[  ]+/g, ' ');
const enc = s => { let o = ''; for (const c of norm(s)) { const code = c.charCodeAt(0); const b = WIN[c] ?? (code >= 32 && code < 127 ? code : code >= 0xa0 && code <= 0xff ? code : 63); o += b === 40 || b === 41 || b === 92 ? '\\' + String.fromCharCode(b) : String.fromCharCode(b); } return o; };
const wch = (c, bold) => { const code = c.charCodeAt(0), t = bold ? HELVB : HELV; return code >= 32 && code < 127 ? t[code - 32] : 556; };
const width = (s, size, bold) => [...norm(s)].reduce((a, c) => a + wch(c, bold), 0) * size / 1000 * 1.02;
function wrap(s, size, bold, maxW) {
  const out = []; for (const para of norm(s).split('\n')) { let line = ''; for (const word of para.split(' ')) { const t = line ? line + ' ' + word : word; if (width(t, size, bold) <= maxW) line = t; else { if (line) out.push(line); let w = word; while (width(w, size, bold) > maxW) { let k = w.length; while (k > 1 && width(w.slice(0, k), size, bold) > maxW) k--; out.push(w.slice(0, k)); w = w.slice(k); } line = w; } } out.push(line); } return out;
}
const hex = h => { const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(h || '') || [0, '14', '28', '4b']; return [1, 2, 3].map(i => (parseInt(m[i], 16) / 255).toFixed(3)).join(' '); };
const THEMES = { navy: ['#14284b', '#c9a227'], blue: ['#1d4ed8', '#f26b5b'], coral: ['#1d4ed8', '#f26b5b'], green: ['#0f5e46', '#d6a737'], purple: ['#3b2a6b', '#e0a83b'], teal: ['#0e5a63', '#f0a13a'] };

// doc: { brand, theme, kind ('Lecture summary'), title, subtitle, blocks: [{h}|{p}|{bullets:[]}|{mcq:{n,q,options,answer,star,note}}|{table:{head,rows}}|{note}] }
function render(doc) {
  const [main, acc] = THEMES[doc.theme] || THEMES.navy, pages = []; let ops = [], y = 0;
  const T = (x, yy, s, size, bold, color = '0.12 0.14 0.17') => ops.push(`BT ${color} rg /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(2)} ${yy.toFixed(2)} Td (${enc(s)}) Tj ET`);
  const R = (x, yy, w, h, color) => ops.push(`${color} rg ${x.toFixed(2)} ${yy.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  const newPage = () => { if (ops.length) pages.push(ops); ops = [];
    R(0, H - 54, W, 54, hex(main)); R(0, H - 57, W, 3, hex(acc));
    T(M, H - 34, doc.brand || 'VitalMedX', 16, true, '1 1 1'); const k = doc.kind || ''; T(W - M - width(k, 10, false), H - 32, k, 10, false, '0.86 0.89 0.93');
    y = H - 57 - 28; };
  const need = h => { if (y - h < 56) newPage(); };
  newPage();
  // title block
  for (const l of wrap(doc.title || '', 22, true, W - 2 * M)) { need(28); T(M, y, l, 22, true, hex(main)); y -= 28; }
  if (doc.subtitle) { T(M, y + 6, doc.subtitle, 10.5, false, '0.42 0.46 0.52'); y -= 14; }
  R(M, y + 4, 60, 2.5, hex(acc)); y -= 18;
  for (const b of doc.blocks || []) {
    if (b.h) { need(40); y -= 6; T(M, y, b.h, 14, true, hex(main)); y -= 6; R(M, y, W - 2 * M, 0.7, '0.85 0.87 0.9'); y -= 16; }
    else if (b.p) { for (const l of wrap(b.p, 11, false, W - 2 * M)) { need(16); T(M, y, l, 11); y -= 15.5; } y -= 4; }
    else if (b.bullets) { for (const it of b.bullets) { const ls = wrap(it, 11, false, W - 2 * M - 16); need(16 * Math.min(ls.length, 3)); R(M + 2, y + 3, 4, 4, hex(acc)); ls.forEach((l, i) => { if (i) need(16); T(M + 16, y, l, 11); y -= 15.5; }); y -= 2.5; } y -= 4; }
    else if (b.note) { const ls = wrap(b.note, 10, false, W - 2 * M - 20); need(ls.length * 14 + 14); const h = ls.length * 14 + 10; R(M, y - h + 12, W - 2 * M, h, '0.98 0.96 0.88'); R(M, y - h + 12, 3, h, hex(acc)); ls.forEach(l => { T(M + 12, y, l, 10, false, '0.3 0.27 0.15'); y -= 14; }); y -= 10; }
    else if (b.table) { const cols = b.table.head.length, cw = (W - 2 * M) / cols, rowH = r => Math.max(...r.map(c => wrap(c, 9.5, false, cw - 8).length)) * 12.5 + 6;
      const drawRow = (r, head) => { const h = head ? 20 : rowH(r); need(h + 2); if (head) R(M, y - h + 13, W - 2 * M, h, hex(main)); else R(M, y - h + 13, W - 2 * M, 0.6, '0.86 0.88 0.9');
        r.forEach((c, i) => { wrap(c, head ? 10 : 9.5, head, cw - 8).forEach((l, k) => T(M + i * cw + 4, y - k * 12.5, l, head ? 10 : 9.5, head, head ? '1 1 1' : '0.12 0.14 0.17')); }); y -= h + 2; };
      drawRow(b.table.head, true); for (const r of b.table.rows) drawRow(r.map(String), false); y -= 8; }
    else if (b.mcq) { const q = b.mcq, qls = wrap(`${q.n}. ${q.q}`, 11, true, W - 2 * M - (q.star ? 70 : 0)), ols = (q.options || []).map((o, i) => wrap(`${'ABCDEFGH'[i]}. ${o}`, 10.5, false, W - 2 * M - 22));
      need(qls.length * 15 + Math.min(ols.flat().length, 4) * 14 + 10);
      if (q.star) { R(W - M - 66, y - 3, 66, 15, '0.99 0.9 0.82'); T(W - M - 61, y + 1, 'UNDER REVIEW', 7.5, true, '0.7 0.33 0.05'); }
      qls.forEach(l => { need(15); T(M, y, l, 11, true); y -= 15; });
      ols.forEach((ls, i) => { const right = !q.star && q.answer != null && 'ABCDEFGH'.indexOf(String(q.answer).toUpperCase()) === i; ls.forEach((l, k) => { need(14); if (right && !k) R(M + 14, y - 3.5, Math.min(width(l, 10.5, true) + 8, W - 2 * M - 14), 14, '0.9 0.96 0.91'); T(M + 18, y, l, 10.5, right, right ? '0.05 0.4 0.2' : '0.2 0.22 0.25'); y -= 14; }); });
      if (!(q.options || []).length && q.answer && !q.star) { for (const l of wrap('Answer: ' + q.answer, 10.5, true, W - 2 * M - 18)) { need(14); T(M + 18, y, l, 10.5, true, '0.05 0.4 0.2'); y -= 14; } }
      if (q.note) for (const l of wrap(q.note, 9, false, W - 2 * M - 18)) { need(12); T(M + 18, y, l, 9, false, '0.45 0.4 0.3'); y -= 12; }
      y -= 8; }
  }
  pages.push(ops);
  // footer with page numbers, then the file
  const N = pages.length; pages.forEach((p, i) => { p.push(`0.85 0.87 0.9 rg ${M} 40 ${W - 2 * M} 0.6 re f`); const ft = `${norm(doc.brand || '')}  |  ${norm(doc.title || '').slice(0, 70)}`; p.push(`BT 0.45 0.48 0.52 rg /F1 8.5 Tf ${M} 28 Td (${enc(ft)}) Tj ET`); const pn = `${i + 1} / ${N}`; p.push(`BT 0.45 0.48 0.52 rg /F1 8.5 Tf ${(W - M - width(pn, 8.5)).toFixed(2)} 28 Td (${pn}) Tj ET`); });
  const objs = [], add = o => (objs.push(o), objs.length);
  const cat = add(null), pgs = add(null), f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'), f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'), kids = [];
  const info = add(`<< /Title (${enc(doc.title || '')}) /Producer (${enc(doc.brand || 'VitalMedX')}) >>`);
  for (const p of pages) { const body = Buffer.from(p.join('\n'), 'latin1'), cs = add({ dict: `<< /Length ${body.length} >>`, stream: body }); kids.push(add(`<< /Type /Page /Parent ${pgs} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${cs} 0 R >>`)); }
  objs[cat - 1] = `<< /Type /Catalog /Pages ${pgs} 0 R >>`; objs[pgs - 1] = `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
  const parts = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')], offs = []; let len = parts[0].length;
  objs.forEach((o, i) => { offs.push(len); const b = typeof o === 'string' ? Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1') : Buffer.concat([Buffer.from(`${i + 1} 0 obj\n${o.dict}\nstream\n`), o.stream, Buffer.from('\nendstream\nendobj\n')]); parts.push(b); len += b.length; });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R /Info ${info} 0 R >>\nstartxref\n${len}\n%%EOF\n`;
  return Buffer.concat([...parts, Buffer.from(xref)]);
}
module.exports = { render, norm, wrap, width, THEMES };
