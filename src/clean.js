'use strict';
// v2.34 «تنضيف الملف»: before a lecture file reaches the doctor, remove anything that points to the university or Saudi Arabia:
//  title: names + abbreviations · PowerPoint / Word: the words inside the slides + the logo images (Claude confirms which picture is a logo)
//  PDF / images: every page is redrawn as a clean picture with the names (exact word boxes) and logos (Claude finds them) covered.
// Needs poppler on the server for PDF (pdftoppm + pdftotext): apt-get install -y poppler-utils
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { execFile } = require('node:child_process');
const D = require('./db');
const run = (cmd, args, opts = {}) => new Promise((ok, no) => execFile(cmd, args, { maxBuffer: 200 * 1024 * 1024, timeout: 180e3, encoding: opts.enc || 'utf8' }, (e, out) => (e ? no(e) : ok(out))));

const BASE = ['Kingdom of Saudi Arabia', 'Saudi Arabia', 'Saudi', 'KSA', 'المملكة العربية السعودية', 'السعودية', 'السعوديه', 'المملكة', 'Ministry of Education', 'وزارة التعليم', 'وزارة التعليم العالي',
  'King Faisal University', 'King Faisal', 'KFU', 'جامعة الملك فيصل', 'الملك فيصل', 'Umm Al-Qura University', 'Umm Al-Qura', 'Umm AlQura', 'UQU', 'جامعة أم القرى', 'أم القرى', 'ام القرى',
  'King Saud University', 'King Saud', 'KSU', 'جامعة الملك سعود', 'King Abdulaziz University', 'King Abdulaziz', 'KAU', 'جامعة الملك عبدالعزيز', 'جامعة الملك عبد العزيز',
  'Majmaah University', 'Majmaah', 'MU', 'جامعة المجمعة', 'المجمعة', 'AlMaarefa University', 'Al-Maarefa', 'Almaarefa', 'Maarefa', 'جامعة المعرفة', 'المعرفة',
  'King Saud bin Abdulaziz University for Health Sciences', 'KSAU-HS', 'KSAU', 'National Guard', 'NGHA', 'الحرس الوطني', 'جامعة الملك سعود بن عبدالعزيز للعلوم الصحية',
  'Qassim University', 'Qassim', 'جامعة القصيم', 'القصيم', 'Taibah University', 'Taibah', 'جامعة طيبة', 'Jazan University', 'Jazan', 'جامعة جازان', 'جازان',
  'Imam Abdulrahman Bin Faisal University', 'IAU', 'جامعة الإمام عبدالرحمن بن فيصل', 'Imam Mohammad Ibn Saud Islamic University', 'IMSIU', 'جامعة الإمام محمد بن سعود',
  'King Khalid University', 'KKU', 'جامعة الملك خالد', 'Princess Nourah', 'PNU', 'جامعة الأميرة نورة', 'Al-Qunfudhah', 'Qunfudhah', 'القنفذة', 'Taif University', 'جامعة الطائف',
  'Northern Border University', 'NBU', 'جامعة الحدود الشمالية', 'University of Hail', 'جامعة حائل', 'Najran University', 'جامعة نجران', 'Al Jouf University', 'Jouf University', 'جامعة الجوف',
  'University of Tabuk', 'جامعة تبوك', 'Al-Baha University', 'جامعة الباحة', 'Shaqra University', 'جامعة شقراء', 'Prince Sattam', 'PSAU', 'جامعة الأمير سطام', 'Alfaisal University', 'Alfaisal', 'جامعة الفيصل',
  'Batterjee', 'جامعة البترجي', 'Ibn Sina', 'Dar Al Uloom', 'Vision 2030', 'رؤية 2030'];
function terms() {
  let extra = []; try { extra = String(D.setting('clean_terms') || '').split(/[\n,،]+/); } catch {}
  let unis = []; try { unis = D.all('SELECT name FROM universities').map(r => r.name); } catch {}
  const all = [...new Set([...BASE, ...unis, ...extra].map(s => String(s || '').trim()).filter(s => s.length >= 2))];
  return all.sort((a, b) => b.length - a.length);
}
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ar = s => s.replace(/[اأإآ]/g, '[اأإآ]').replace(/[ةه]/g, '[ةه]').replace(/[يى]/g, '[يى]');
function termRe(list = terms()) {
  const parts = list.map(t => { const short = /^[A-Z][A-Z-]{1,6}$/.test(t); const body = ar(esc(t)).replace(/\\-|\s+/g, '[\\s\\-]*'); return short ? `(?<![A-Za-z])${body}(?![A-Za-z])` : body; });
  // «University / College of Medicine / جامعة / كلية» glued to a removed name go with it
  return new RegExp(`(?:(?:جامعة|جامعه|كلية|كليه)\\s+)?(?:${parts.join('|')})(?:\\s+(?:University|College(?:\\s+of\\s+Medicine)?|Univ\\.?))?`, 'giu');
}
function cleanTitle(t) {
  const out = String(t || '').replace(termRe(), ' ').replace(/[\s\-_|·•,،]{2,}/g, m => (/[-_|·•]/.test(m) ? ' - ' : ' ')).replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/^[\s\-_|·•,،]+|[\s\-_|·•,،]+$/g, '').replace(/\(\s*\)|\[\s*\]/g, '').replace(/\s{2,}/g, ' ').trim();
  return out || String(t || '').trim();
}

/* ---------- Office files (pptx / docx) ---------- */
const X = require('./xlsx');
const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const resc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// remove matches inside one paragraph even when the name is split over several text runs
function cleanParas(xml, pTag, tTag, re) {
  let hits = 0;
  const out = xml.replace(new RegExp(`<${pTag}[ >][\\s\\S]*?</${pTag}>`, 'g'), para => {
    const runs = []; para.replace(new RegExp(`(<${tTag}(?: [^>]*)?>)([\\s\\S]*?)(</${tTag}>)`, 'g'), (m, a, txt, b, off) => { runs.push({ off, len: m.length, a, txt: unesc(txt), b }); return m; });
    if (!runs.length) return para;
    const full = runs.map(r => r.txt).join(''); re.lastIndex = 0; const kill = new Uint8Array(full.length); let any = false, m;
    while ((m = re.exec(full))) { if (!m[0].length) { re.lastIndex++; continue; } any = true; hits++; kill.fill(1, m.index, m.index + m[0].length); }
    if (!any) return para;
    let pos = 0, res = '', last = 0;
    for (const r of runs) { let nt = ''; for (let i = 0; i < r.txt.length; i++) if (!kill[pos + i]) nt += r.txt[i]; pos += r.txt.length;
      res += para.slice(last, r.off) + `${r.a.includes('xml:space') ? r.a : r.a.replace(new RegExp(`^<${tTag}`), `<${tTag} xml:space="preserve"`)}${resc(nt)}${r.b}`; last = r.off + r.len; }
    return res + para.slice(last);
  });
  return { xml: out, hits };
}
const imgMime = n => (/\.png$/i.test(n) ? 'image/png' : /\.jpe?g$/i.test(n) ? 'image/jpeg' : /\.gif$/i.test(n) ? 'image/gif' : /\.webp$/i.test(n) ? 'image/webp' : null);
async function askLogos(images) { // [{name, buf}] → names Claude says are logos / emblems / university or Saudi marks
  const CL = require('./claude'); if (!CL.enabled() || !images.length) return null;
  const content = []; images.forEach((im, i) => { content.push({ type: 'text', text: `صورة ${i + 1}:` }, { type: 'image', source: { type: 'base64', media_type: imgMime(im.name), data: im.buf.toString('base64') } }); });
  content.push({ type: 'text', text: 'أنهي صورة من دول لوجو أو شعار أو ختم أو اسم مكتوب لجامعة أو كلية أو جهة سعودية (زي شعار المملكة أو وزارة التعليم أو رؤية 2030)؟ الصور الطبية أو الرسومات التوضيحية أو الجداول مش لوجو. رد JSON بس: {"logos":[أرقام الصور]}' });
  const t = await CL.ask('إنت بتساعد في إخفاء هوية جامعة من ملفات محاضرات طب. ردك JSON بس.', [{ role: 'user', content }], 300);
  try { return (JSON.parse(/\{[\s\S]*\}/.exec(t || '')[0]).logos || []).map(n => images[Number(n) - 1]).filter(Boolean).map(x => x.name); } catch { return null; }
}
async function cleanOffice(buf, kind) {
  const z = X.unzip(buf), names = Object.keys(z), files = Object.fromEntries(names.map(n => [n, z[n]()])), re = termRe(), report = [];
  const isPpt = kind === 'pptx', xmlParts = names.filter(n => isPpt ? /^ppt\/(slides|slideLayouts|slideMasters|notesSlides)\/[^/]+\.xml$/.test(n) : /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(n));
  let words = 0, slidesHit = new Set();
  for (const n of xmlParts) { const r = cleanParas(files[n].toString('utf8'), isPpt ? 'a:p' : 'w:p', isPpt ? 'a:t' : 'w:t', re); if (r.hits) { files[n] = Buffer.from(r.xml, 'utf8'); words += r.hits; slidesHit.add(n); } }
  if (words) report.push(`شلت اسم الجامعة/السعودية ${words} مرة (${[...slidesHit].filter(n => /slides\/slide|document/.test(n)).length || slidesHit.size} ${isPpt ? 'سلايد' : 'جزء'}${[...slidesHit].some(n => /Master|Layout|header|footer/i.test(n)) ? ' + القالب' : ''})`);
  // pictures: who uses which media file
  const rels = {}; for (const n of names.filter(n => /_rels\/[^/]+\.rels$/.test(n))) { const owner = n.replace(/_rels\/([^/]+)\.rels$/, '$1'); for (const m of files[n].toString('utf8').matchAll(/<Relationship [^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)) (rels[owner] ||= {})[m[1]] = path.posix.normalize(path.posix.join(path.posix.dirname(owner), m[2])); }
  const useBy = {}; const slides = names.filter(n => isPpt ? /^ppt\/slides\/slide\d+\.xml$/.test(n) : /^word\/(document|header\d*|footer\d*)\.xml$/.test(n));
  const containers = names.filter(n => isPpt ? /^ppt\/(slides|slideLayouts|slideMasters)\/[^/]+\.xml$/.test(n) : /^word\/(document|header\d*|footer\d*)\.xml$/.test(n));
  for (const n of containers) for (const m of files[n].toString('utf8').matchAll(/r:embed="([^"]+)"/g)) { const tgt = (rels[n] || {})[m[1]]; if (tgt) (useBy[tgt] ||= new Set()).add(n); }
  const media = Object.keys(useBy).filter(t => files[t] && imgMime(t));
  const cand = media.filter(t => [...useBy[t]].some(n => /Master|Layout|header|footer/i.test(n)) || [...useBy[t]].filter(n => slides.includes(n)).length >= Math.max(2, Math.ceil(slides.length * 0.3)) || files[t].length < 60e3).sort((a, b) => useBy[b].size - useBy[a].size).slice(0, 8);
  let logos = cand.length ? await askLogos(cand.map(n => ({ name: n, buf: files[n] }))).catch(() => null) : [];
  let unsure = false;
  if (logos === null) { unsure = cand.length > 0; logos = []; if (unsure) report.push(`⚠️ فيه ${cand.length} صورة ممكن تكون لوجو ومقدرتش أتأكد (مسؤول المراجعة مش متاح) — بص عليها`); }
  if (logos.length) {
    let removed = 0;
    for (const n of containers) { let x = files[n].toString('utf8'); const rid = Object.entries(rels[n] || {}).filter(([, t]) => logos.includes(t)).map(([id]) => id); if (!rid.length) continue;
      const tag = isPpt ? 'p:pic' : 'w:drawing'; x = x.replace(new RegExp(`<${tag}[ >][\\s\\S]*?</${tag}>`, 'g'), el => (rid.some(id => el.includes(`r:embed="${id}"`)) ? (removed++, '') : el)); files[n] = Buffer.from(x, 'utf8'); }
    report.push(`شلت ${logos.length} لوجو (${removed} مكان)`);
  }
  return { buf: X.zip(names.map(n => [n, files[n]])), report, unsure, changed: words > 0 || logos.length > 0 };
}

/* ---------- PDF / images: redraw each page as a picture with the bad parts covered ---------- */
function pdfFromJpegs(pages) { // pages: [{jpg, w, h (points), iw, ih, rects:[[x,y,w,h] in points from top-left]}]
  const objs = []; const add = s => { objs.push(s); return objs.length; };
  const catalog = add(null), pagesId = add(null), kids = [];
  for (const p of pages) {
    const img = add({ stream: p.jpg, dict: `<< /Type /XObject /Subtype /Image /Width ${p.iw} /Height ${p.ih} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>` });
    const ops = [`q ${p.w} 0 0 ${p.h} 0 0 cm /Im Do Q`, '1 1 1 rg', ...p.rects.map(([x, y, w, h]) => `${x.toFixed(2)} ${(p.h - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`)].join('\n');
    const cs = add({ stream: Buffer.from(ops), dict: `<< /Length ${Buffer.byteLength(ops)} >>` });
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${p.w} ${p.h}] /Resources << /XObject << /Im ${img} 0 R >> >> /Contents ${cs} 0 R >>`));
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`; objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
  const parts = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'binary')], offs = []; let len = parts[0].length;
  objs.forEach((o, i) => { offs.push(len); const b = typeof o === 'string' ? Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`) : Buffer.concat([Buffer.from(`${i + 1} 0 obj\n${o.dict}\nstream\n`), o.stream, Buffer.from('\nendstream\nendobj\n')]); parts.push(b); len += b.length; });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${len}\n%%EOF\n`;
  return Buffer.concat([...parts, Buffer.from(xref)]);
}
const jpegSize = b => { let i = 2; while (i < b.length) { if (b[i] !== 0xff) return null; const m = b[i + 1], l = b.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) }; i += 2 + l; } return null; };
async function hasPoppler() { try { await run('pdftoppm', ['-v']); return true; } catch (e) { return e.code !== 'ENOENT'; } }
async function askBoxes(pages) { // [{n, jpg}] small renders → [{page, x,y,w,h (0..1), every}]
  const CL = require('./claude'); if (!CL.enabled() || !pages.length) return null;
  const content = []; for (const p of pages) content.push({ type: 'text', text: `صفحة ${p.n}:` }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: p.jpg.toString('base64') } });
  content.push({ type: 'text', text: 'حدد مكان أي لوجو أو شعار أو ختم لجامعة أو كلية أو جهة سعودية، وأي اسم جامعة مكتوب كصورة. متحددش رسومات طبية أو جداول أو نص علمي. الإحداثيات نسبة من عرض/طول الصفحة (0 لـ 1) من فوق شمال. لو العنصر بيتكرر في نفس المكان في كل الصفحات (هيدر/فوتر) خلّي every=true. رد JSON بس: {"boxes":[{"page":رقم,"x":0.1,"y":0.02,"w":0.2,"h":0.08,"what":"logo","every":true}]}' });
  const t = await CL.ask('إنت بتحدد أماكن لوجوهات الجامعات في صفحات محاضرات طب عشان تتغطى. ردك JSON بس.', [{ role: 'user', content }], 1200);
  try { return (JSON.parse(/\{[\s\S]*\}/.exec(t || '')[0]).boxes || []).filter(b => [b.x, b.y, b.w, b.h].every(v => typeof v === 'number' && v >= 0 && v <= 1) && b.w * b.h < 0.35); } catch { return null; }
}
async function cleanPdf(buf, isImage) {
  if (!(await hasPoppler())) return { buf, report: ['⚠️ أدوات تنضيف PDF مش متثبتة على السيرفر (poppler-utils) — الملف زي ما هو'], unsure: true, changed: false };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vmx-clean-')), src = path.join(dir, 'in.pdf');
  try {
    if (isImage) { const s = jpegSize(buf); if (!s) return { buf, report: ['⚠️ نوع الصورة ده مش مدعوم للتنضيف'], unsure: true, changed: false }; fs.writeFileSync(src, pdfFromJpegs([{ jpg: buf, w: s.w * 0.75, h: s.h * 0.75, iw: s.w, ih: s.h, rects: [] }])); }
    else fs.writeFileSync(src, buf);
    const info = await run('pdfinfo', [src]).catch(() => ''); const nPages = Number((/Pages:\s+(\d+)/.exec(info) || [])[1] || 0);
    if (!nPages) return { buf, report: ['⚠️ مقدرتش أقرا الـ PDF'], unsure: true, changed: false };
    if (nPages > 150) return { buf, report: [`⚠️ الملف ${nPages} صفحة، أكبر من حد التنضيف (150)`], unsure: true, changed: false };
    // exact word boxes for names written as text
    const bbox = await run('pdftotext', ['-bbox', src, '-']).catch(() => ''); const re = termRe(), rects = {}, sizes = {}; let words = 0;
    let pg = 0; for (const pm of bbox.matchAll(/<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g)) { pg++; sizes[pg] = [Number(pm[1]), Number(pm[2])];
      const ws = [...pm[3].matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map(m => ({ x0: +m[1], y0: +m[2], x1: +m[3], y1: +m[4], t: unesc(m[5]) }));
      let full = '', at = []; ws.forEach((w, i) => { at.push([full.length, full.length + w.t.length, i]); full += w.t + ' '; });
      re.lastIndex = 0; let m; while ((m = re.exec(full))) { if (!m[0].trim()) { re.lastIndex++; continue; } words++; const hit = at.filter(([s, e]) => s < m.index + m[0].length && e > m.index).map(([, , i]) => ws[i]);
        const byLine = {}; for (const w of hit) (byLine[Math.round(w.y0)] ||= []).push(w);
        for (const line of Object.values(byLine)) { const x0 = Math.min(...line.map(w => w.x0)) - 4, y0 = Math.min(...line.map(w => w.y0)) - 4, x1 = Math.max(...line.map(w => w.x1)) + 4, y1 = Math.max(...line.map(w => w.y1)) + 4; (rects[pg] ||= []).push([x0, y0, x1 - x0, y1 - y0]); } } }
    // logos: Claude looks at a few small renders (first pages + a middle + last)
    const sample = [...new Set([1, 2, Math.ceil(nPages / 2), nPages].filter(n => n >= 1 && n <= nPages))];
    const small = []; for (const n of sample) { const o = path.join(dir, `s${n}`); await run('pdftoppm', ['-jpeg', '-r', '45', '-f', String(n), '-l', String(n), '-singlefile', src, o]); small.push({ n, jpg: fs.readFileSync(o + '.jpg') }); }
    const boxes = await askBoxes(small).catch(() => null); let logoN = 0;
    if (boxes) for (const b of boxes) { const pagesFor = b.every ? Array.from({ length: nPages }, (_, i) => i + 1) : [Number(b.page)]; for (const p of pagesFor) { const [W, H] = sizes[p] || sizes[1] || [595, 842]; (rects[p] ||= []).push([b.x * W - 3, b.y * H - 3, b.w * W + 6, b.h * H + 6]); } logoN++; }
    const report = []; if (words) report.push(`غطيت اسم الجامعة/السعودية ${words} مرة في ${Object.keys(rects).length} صفحة`); if (logoN) report.push(`غطيت ${logoN} لوجو${boxes.some(b => b.every) ? ' (متكرر في كل الصفحات)' : ''}`);
    if (boxes === null) report.push('⚠️ مقدرتش أدوّر على اللوجوهات (مسؤول المراجعة مش متاح) — بص عليه');
    if (!words && !logoN) return { buf, report: report.length ? report : ['مالقيتش أي اسم جامعة أو لوجو'], unsure: boxes === null, changed: false };
    // redraw every page as a clean picture
    await run('pdftoppm', ['-jpeg', '-jpegopt', 'quality=82', '-r', '110', src, path.join(dir, 'p')]);
    const files = fs.readdirSync(dir).filter(f => /^p-\d+\.jpg$/.test(f)).sort((a, b) => parseInt(a.slice(2)) - parseInt(b.slice(2)));
    const pages = files.map((f, i) => { const jpg = fs.readFileSync(path.join(dir, f)), s = jpegSize(jpg), [W, H] = sizes[i + 1] || [s.w * 72 / 110, s.h * 72 / 110]; return { jpg, w: W, h: H, iw: s.w, ih: s.h, rects: rects[i + 1] || [] }; });
    return { buf: pdfFromJpegs(pages), report, unsure: false, changed: true, mime: 'application/pdf', ext: 'pdf' };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
async function cleanFile(buf, name, mime) {
  if (!buf) return null; const n = String(name || '').toLowerCase();
  const head = buf.slice(0, 4).toString('binary');
  if (head.startsWith('PK') && (/\.pptx$/.test(n) || /presentation/.test(mime || ''))) return cleanOffice(buf, 'pptx');
  if (head.startsWith('PK') && (/\.docx$/.test(n) || /wordprocessing/.test(mime || ''))) return cleanOffice(buf, 'docx');
  if (head === '%PDF') return cleanPdf(buf, false);
  if (buf[0] === 0xff && buf[1] === 0xd8) return cleanPdf(buf, true);
  return { buf, report: ['⚠️ نوع الملف ده مش بنضّفه تلقائي (اتبعت زي ما هو)'], unsure: true, changed: false };
}
module.exports = { terms, termRe, cleanTitle, cleanFile, cleanOffice, cleanPdf, pdfFromJpegs, hasPoppler };
