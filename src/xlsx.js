'use strict';
// minimal .xlsx reader (no dependencies): unzip with zlib, read shared strings + sheets → arrays of rows
const zlib = require('node:zlib');

function unzip(buf) {
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('الملف مش xlsx');
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16); const out = {};
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const meth = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lho = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl); p += 46 + nl + el + cl;
    const ln = buf.readUInt16LE(lho + 26), le = buf.readUInt16LE(lho + 28), s = lho + 30 + ln + le, data = buf.subarray(s, s + csize);
    out[name] = () => (meth === 0 ? data : zlib.inflateRawSync(data));
  }
  return out;
}
const ent = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, '&');
const colNum = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

function read(buf) {
  const z = unzip(buf), txt = f => (z[f] ? z[f]().toString('utf8') : '');
  const ss = []; for (const m of txt('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)) ss.push(ent([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => t[1]).join('')));
  const rels = Object.fromEntries([...txt('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map(m => [/Id="([^"]+)"/.exec(m[0])[1], /Target="([^"]+)"/.exec(m[0])[1]]));
  const sheets = [];
  for (const m of txt('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)) {
    const name = ent(/name="([^"]*)"/.exec(m[0])[1]), rid = /r:id="([^"]+)"/.exec(m[0])[1]; let t = rels[rid] || ''; t = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '');
    const rows = [];
    for (const r of txt(t).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const row = [];
      for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const a = c[1], ref = /r="([A-Z]+\d+)"/.exec(a), ty = (/t="([^"]+)"/.exec(a) || [])[1], body = c[2] || '';
        const v = (/<v>([\s\S]*?)<\/v>/.exec(body) || [])[1]; let val = null;
        if (ty === 's') val = ss[Number(v)] ?? null; else if (ty === 'inlineStr') val = ent([...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(''));
        else if (ty === 'str' || ty === 'e') val = v != null ? ent(v) : null; else if (ty === 'b') val = v === '1'; else if (v != null) val = Number(v);
        row[ref ? colNum(ref[1]) : row.length] = val;
      }
      rows.push(Array.from(row, x => (x === undefined ? null : x)));
    }
    sheets.push({ name, rows });
  }
  return sheets;
}
module.exports = { read };
