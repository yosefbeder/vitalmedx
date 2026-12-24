'use strict';
// v2.34 «تنضيف الملف»: before a lecture file reaches the doctor, remove anything that points to the university or Saudi Arabia:
//  title: names + abbreviations · PowerPoint / Word: the words inside the slides + the logo images (Claude confirms which picture is a logo)
//  PDF / images: every page is redrawn as a clean picture with the names (exact word boxes) and logos (Claude finds them) covered.
// Needs poppler on the server for PDF (pdftoppm + pdftotext): apt-get install -y poppler-utils
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { execFile } = require('node:child_process');
const D = require('./db');
const run = (cmd, args, opts = {}) => new Promise((ok, no) => require('./heavy').exec(cmd, args, { maxBuffer: 200 * 1024 * 1024, timeout: opts.timeout || 180e3, encoding: opts.enc || 'utf8' }, (e, out) => (e ? no(e) : ok(out))));

// v2.45 the full list of Saudi universities / medical colleges / hospitals / authorities lives in saudi.js (names + abbreviations + logos)
// + the academy's universities (names and their abbreviations) + the academy's own extra words. Everything is matched as a WHOLE word only
// (before v2.45 a university called «Test» removed «test» from «testes» and «testosterone»).
const BASE_EXTRA = ['Kingdom of Saudi Arabia', 'Saudi Arabia', 'المملكة العربية السعودية'];
// v2.45.1 abbreviations go in capitals AND small letters (kfu, Kfu); only the 2-letter ones (QU) stay capitals so they never hit a normal word
const SHORT = t => /^[A-Z][A-Z0-9&\-]{1}$/.test(t);
let alDone = 0;
function ensureAliases() { try { if (alDone === D.aid()) return; alDone = D.aid(); if (!D.all("SELECT name FROM pragma_table_info('universities')").some(r => r.name === 'aliases')) D.cur().exec('ALTER TABLE universities ADD COLUMN aliases TEXT'); } catch { /* no table yet */ } }
// the known names / abbreviations of a university the academy added (from saudi.js), so «KFU» goes with «جامعة الملك فيصل»
function suggestAliases(name) {
  const S = require('./saudi'), n = String(name || '').trim(), norm = x => String(x).replace(/[اأإآ]/g, 'ا').replace(/[ةه]/g, 'ه').replace(/[يى]/g, 'ي').replace(/\s+/g, ' ').toLowerCase().trim();
  const STOP = new Set(['جامعه', 'كليه', 'كليات', 'تمريض', 'طب', 'الطب', 'الملك', 'الامير', 'الاميره', 'مستشفي', 'بن', 'university', 'college', 'colleges', 'of', 'king', 'prince', 'the', 'al', 'nursing', 'medicine']), toks = x => norm(x).split(/[\s\-]+/).filter(w => w.length > 1 && !STOP.has(w));
  const nt = toks(n);
  const u = S.LIST.find(x => [...x.en, ...x.ar, ...x.abbr].some(v => norm(v) === norm(n) || norm(n).includes(norm(v)) && norm(v).length >= 6))
    || (nt.length ? S.LIST.find(x => x.ar.some(v => { const vt = toks(v); return vt.length && nt.every(w => vt.includes(w)); })) : null);
  return u ? [...new Set([...u.en, ...u.ar, ...u.abbr].filter(v => norm(v) !== norm(n)))] : [];
}
function terms() { ensureAliases();
  const S = require('./saudi'); let extra = []; try { extra = String(D.setting('clean_terms') || '').split(/[\n,،]+/); } catch {}
  let unis = []; try { unis = D.all('SELECT name, aliases FROM universities').flatMap(r => [r.name, ...String(r.aliases || '').split(/[\n,،]+/)]); } catch { try { unis = D.all('SELECT name FROM universities').map(r => r.name); } catch {} }
  const all = [...new Set([...BASE_EXTRA, ...S.names(), ...S.abbrs(), ...unis, ...extra].map(s => String(s || '').trim()).filter(s => s.length >= 2 && !/^(test|تجربة|تجربه)/i.test(s)))];
  return all.sort((a, b) => b.length - a.length);
}
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ar = s => s.replace(/[اأإآ]/g, '[اأإآ]').replace(/[ةه]/g, '[ةه]').replace(/[يى]/g, '[يى]');
const ci = s => s.replace(/[A-Za-z]/g, c => `[${c.toUpperCase()}${c.toLowerCase()}]`); // case-insensitive by hand (the abbreviations stay CAPITALS only)
const isAr = t => /[\u0600-\u06FF]/.test(t);
const LINKS = String.raw`(?:https?:\/\/|www\.)[^\s<>"'«»]+|(?<![\p{L}\p{N}])(?:wa\.me|t\.me|telegram\.me|bit\.ly|linktr\.ee|forms\.gle|chat\.whatsapp\.com|instagram\.com|facebook\.com|fb\.me|youtube\.com|youtu\.be|tiktok\.com|snapchat\.com|x\.com|twitter\.com)\/[^\s<>"'«»]*|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?<![\p{L}\p{N}@])@[A-Za-z][A-Za-z0-9_]{3,31}(?![\p{L}\p{N}])|(?<![\p{N}])(?:\+?966|00966|\+?20|0020)?[\s\-]?0?(?:5\d|1[0125])[\s\-]?\d{3}[\s\-]?\d{4,5}(?![\p{N}])`;
function termRe(list = terms()) {
  const parts = list.map(t => { const short = SHORT(t), body = t.split(/[\s\-]+/).filter(Boolean).map(w => { const e = ar(esc(w)); return short ? e : ci(e); }).join('[\\s\\-]*');
    if (isAr(t)) return `(?<![\\p{L}\\p{N}])(?:[وبلفك])?${body}(?![\\p{L}\\p{N}])`; // «وجامعة الملك فيصل» / «بجامعة» too
    return `(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`; });
  // v2.45.1 links / emails / @accounts / phone numbers the doctor left for contact go too
  parts.push(LINKS);
  // «University / College of Medicine / جامعة / كلية» glued to a removed name go with it
  return new RegExp(`(?:(?:جامعة|جامعه|كلية|كليه)\\s+)?(?:${parts.join('|')})(?:\\s+(?:[Uu]niversity|[Cc]ollege(?:\\s+of\\s+[Mm]edicine)?|[Uu]niv\\.?))?`, 'gu');
}
// v2.47.3 the big pattern (every Saudi university name + the academy's own) was built again on every title: ~10ms each, so a page
// with a thousand students took seconds. Now it's built once and again only when the academy's universities / extra words change;
// and a title already cleaned is remembered.
// The check itself (are the universities / extra words still the same?) is done once per turn of the event loop for each academy,
// not once per title, and again right after anything changes them (resetCache).
const trC = new Map(), trTurn = new Set(); let trSched = false;
function termReCached() { const aid = D.aid(); let c = trC.get(aid); if (c && trTurn.has(aid)) return c; ensureAliases(); let sig = '';
  try { sig = `${D.setting('clean_terms') || ''}|${(D.one("SELECT group_concat(name || '|' || COALESCE(aliases,''), '\n') s FROM universities") || {}).s || ''}`; } catch { try { sig = `${D.setting('clean_terms') || ''}|${(D.one("SELECT group_concat(name, '\n') s FROM universities") || {}).s || ''}`; } catch { sig = '?'; } }
  if (!c || c.key !== sig) { c = { key: sig, re: termRe(), memo: new Map() }; trC.set(aid, c); }
  trTurn.add(aid); if (!trSched) { trSched = true; setImmediate(() => { trTurn.clear(); trSched = false; }); } return c; }
const resetCache = () => { trTurn.clear(); };
function cleanTitle(t) {
  const src = String(t || ''); if (!src) return ''; const C = termReCached(), hit = C.memo.get(src); if (hit !== undefined) return hit;
  const v = cleanTitle0(src, C.re); if (C.memo.size > 5000) C.memo.clear(); C.memo.set(src, v); return v;
}
function cleanTitle0(t, re) {
  const out = String(t || '').replace(re, ' ').replace(/[\s\-_|·•,،]{2,}/g, m => (/[-_|·•]/.test(m) ? ' - ' : ' ')).replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/^[\s\-_|·•,،]+|[\s\-_|·•,،]+$/g, '').replace(/\(\s*\)|\[\s*\]/g, '').replace(/\s{2,}/g, ' ').trim();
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
// v2.45 logos learned: the sha1 of every picture confirmed as a logo (max 500)
function learned() { try { return new Set(JSON.parse(D.setting('logo_hashes') || '[]')); } catch { return new Set(); } }
function learn(list) { if (!list || !list.length) return; try { const s = [...new Set([...list, ...learned()])].slice(0, 500); D.run("INSERT INTO settings(key,value) VALUES('logo_hashes',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(s)); } catch { /* */ } }
// v2.48 pictures already asked and answered «not a logo» (a template's icons in every file): not asked again (the page check still sees them)
function notLogos() { try { return new Set(JSON.parse(D.setting('logo_no_hashes') || '[]')); } catch { return new Set(); } }
function learnNo(list) { if (!list || !list.length) return; try { const s = [...new Set([...list, ...notLogos()])].slice(0, 4000); D.run("INSERT INTO settings(key,value) VALUES('logo_no_hashes',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(s)); } catch { /* */ } }
// v2.45.1 logos the academy uploaded for its universities: shown to the AI as examples, and the same picture inside a file goes at once
const logoDir = () => path.join(D.DATA_DIR, 'logos', 'a' + D.aid());
function uniLogos(uid) { try { const d = logoDir(); return fs.readdirSync(d).filter(f => (!uid || f.startsWith(`u${uid}-`)) && imgMime(f)).map(f => ({ name: f, file: path.join(d, f), uni: Number(f.slice(1, f.indexOf('-'))) })); } catch { return []; } }
// v2.46 pictures seen in the files of a university: the same one in 3+ different files is probably its logo → the batch supervisor confirms once
function seenEnsure() { D.cur().exec('CREATE TABLE IF NOT EXISTS img_seen(sha TEXT NOT NULL, uni_id INTEGER NOT NULL, n INTEGER NOT NULL DEFAULT 0, files TEXT, status TEXT, path TEXT, batch_id INTEGER, at INTEGER, PRIMARY KEY(sha, uni_id))'); }
function seen(ctx, sha, buf, name) {
  seenEnsure(); const key = String(ctx.lfile_id || ctx.ref || ''), r = D.one('SELECT * FROM img_seen WHERE sha=? AND uni_id=?', sha, ctx.uni);
  if (!r) { D.run('INSERT INTO img_seen(sha,uni_id,n,files,batch_id,at) VALUES(?,?,1,?,?,?)', sha, ctx.uni, JSON.stringify([key]), ctx.batch_id || null, Date.now()); return; }
  const fl = (() => { try { return JSON.parse(r.files || '[]'); } catch { return []; } })(); if (fl.includes(key)) return; fl.push(key);
  D.run('UPDATE img_seen SET n=?, files=?, batch_id=COALESCE(?,batch_id) WHERE sha=? AND uni_id=?', fl.length, JSON.stringify(fl.slice(-12)), ctx.batch_id || null, sha, ctx.uni);
  if (fl.length >= 3 && !r.status) { const d = path.join(D.DATA_DIR, 'logos', 'a' + D.aid(), 'ask'); fs.mkdirSync(d, { recursive: true }); const fp = path.join(d, `${sha.slice(0, 16)}.${/\.jpe?g$/i.test(name) ? 'jpg' : 'png'}`); fs.writeFileSync(fp, buf);
    D.run("UPDATE img_seen SET status='ask', path=? WHERE sha=? AND uni_id=?", fp, sha, ctx.uni); const aid = D.aid(); setImmediate(() => D.withAcademy(aid, () => askSup(sha, ctx.uni)).catch(e => console.error('logo ask', e.message))); }
}
async function askSup(sha, uni) {
  seenEnsure(); const r = D.one('SELECT * FROM img_seen WHERE sha=? AND uni_id=?', sha, uni); if (!r || !r.path || !fs.existsSync(r.path)) return; const u = D.one('SELECT name FROM universities WHERE id=?', uni) || {};
  const sup = D.all('SELECT DISTINCT us.tg_id FROM batches b JOIN users us ON us.id=b.supervisor_id WHERE b.university_id=? AND b.active=1 AND us.active=1 AND us.tg_id IS NOT NULL', uni); const to = sup.length ? sup : D.all("SELECT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL");
  const B = require('./bot'), kb = { inline_keyboard: [[{ text: '✅ ده لوجو (يتشال من كل الملفات)', callback_data: `lgq:y:${uni}:${sha.slice(0, 40)}` }], [{ text: '❌ مش لوجو (صورة عادية)', callback_data: `lgq:n:${uni}:${sha.slice(0, 40)}` }]] };
  for (const x of to) await B.sendFile('sendPhoto', 'photo', x.tg_id, fs.readFileSync(r.path), path.basename(r.path), `🧽 الصورة دي اتكررت في ${r.n} ملفات من «${u.name || ''}».\nده لوجو؟`, /jpg$/.test(r.path) ? 'image/jpeg' : 'image/png', null, kb).catch(() => null);
}
function seenDecide(uni, sha, yes) { seenEnsure(); const r = D.one('SELECT * FROM img_seen WHERE uni_id=? AND sha LIKE ?', uni, sha + '%'); if (!r) return 'الصورة دي مش موجودة';
  if (r.status === 'logo' || r.status === 'no') return r.status === 'logo' ? 'اتسجلت لوجو قبل كده ✓' : 'اتسجلت صورة عادية قبل كده ✓';
  D.run('UPDATE img_seen SET status=? WHERE sha=? AND uni_id=?', yes ? 'logo' : 'no', r.sha, uni); if (yes) { learn([r.sha]); try { if (r.path && fs.existsSync(r.path)) addUniLogo(uni, fs.readFileSync(r.path), path.basename(r.path), true); } catch { /* */ } }
  return yes ? '✓ اتسجل لوجو، وهيتشال من أي ملف لوحده' : '✓ اتسجلت صورة عادية، ومش هتتسأل عليها تاني'; }
function addUniLogo(uid, buf, name, auto) {
  const ext = (/\.(png|jpe?g|webp|gif)$/i.exec(name || '') || [, buf[0] === 0x89 ? 'png' : 'jpg'])[1].toLowerCase(); if (!imgMime('x.' + ext)) throw Object.assign(new Error('ابعت صورة (PNG أو JPG)'), { status: 400 }); if (buf.length > 3e6) throw Object.assign(new Error('الصورة أكبر من 3 ميجا'), { status: 400 });
  const h = require('node:crypto').createHash('sha1').update(buf).digest('hex'); fs.mkdirSync(logoDir(), { recursive: true }); fs.writeFileSync(path.join(logoDir(), `u${uid}-${h.slice(0, 12)}.${ext}`), buf); learn([h]); return uniLogos(uid);
}
function delUniLogo(uid, name) { const f = uniLogos(uid).find(x => x.name === name); if (f) fs.unlinkSync(f.file); return uniLogos(uid); }
const refLogos = uni => { const all_ = uniLogos(); return [...all_.filter(l => uni && l.uni === Number(uni)), ...all_.filter(l => !uni || l.uni !== Number(uni))]; }; // v2.46.1 the file's own university first
const refImgs = uni => refLogos(uni).slice(0, 6).map(l => { try { return { type: 'image', source: { type: 'base64', media_type: imgMime(l.name), data: fs.readFileSync(l.file).toString('base64') } }; } catch { return null; } }).filter(Boolean);
function withRefs(content, uni) { const r = refImgs(uni); if (!r.length) return content; return [{ type: 'text', text: 'دي لوجوهات جامعات معروفة عندنا (أمثلة، شيل أي حاجة شبهها):' }, ...r, ...content]; }
async function askLogos(images, hint = '', uni = null, meta = null) { // [{name, buf}] → names Claude says are logos / emblems / university or Saudi marks
  const CL = require('./claude'); if (!CL.enabled() || !images.length) return null;
  const content = []; images.forEach((im, i) => { content.push({ type: 'text', text: `صورة ${i + 1}:` }, { type: 'image', source: { type: 'base64', media_type: imgMime(im.name), data: im.buf.toString('base64') } }); });
  content.push({ type: 'text', text: `أنهي صورة من دول لوجو أو شعار أو ختم أو علامة مائية أو اسم مكتوب لجامعة أو كلية أو مستشفى أو جهة سعودية (زي شعار المملكة: نخلة وسيفين، أو وزارة التعليم أو وزارة الصحة أو رؤية 2030)، حتى لو صغيرة أو باهتة أو اختصار بس (KFU، KSU…)؟${hint ? `\nالمراجع قال إن فيه: «${hint}»` : ''} الصور الطبية أو الرسومات التوضيحية أو الجداول مش لوجو.\nأوصاف لوجوهات معروفة:\n${require('./saudi').logoText().slice(0, 3500)}\nرد JSON بس: {"logos":[أرقام الصور]}` });
  const t = await CL.ask('إنت بتساعد في إخفاء هوية جامعة من ملفات محاضرات طب. ردك JSON بس.', [{ role: 'user', content: withRefs(content, uni) }], 1500, { kind: 'clean', what: 'تنضيف ملف (اسم الجامعة/اللوجو)', ...(meta || {}) });
  try { return (JSON.parse(/\{[\s\S]*\}/.exec(t || '')[0]).logos || []).map(n => images[Number(n) - 1]).filter(Boolean).map(x => x.name); } catch { return null; }
}
async function cleanOffice(buf, kind, ctx = {}) {
  const z = X.unzip(buf), names = Object.keys(z), files = Object.fromEntries(names.map(n => [n, z[n]()])), re = termRe(), report = [];
  const isPpt = kind === 'pptx', xmlParts = names.filter(n => isPpt ? /^ppt\/(slides|slideLayouts|slideMasters|notesSlides)\/[^/]+\.xml$/.test(n) : /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(n));
  let words = 0, metaN = 0, slidesHit = new Set();
  for (const n of xmlParts) { const r = cleanParas(files[n].toString('utf8'), isPpt ? 'a:p' : 'w:p', isPpt ? 'a:t' : 'w:t', re); if (r.hits) { files[n] = Buffer.from(r.xml, 'utf8'); words += r.hits; slidesHit.add(n); } }
  // v2.45.1 clickable links (a contact link under a word): the link goes, the word stays
  let links = 0; for (const n of xmlParts) { let x = files[n].toString('utf8'); const b = x; x = x.replace(/<a:hlinkClick\b[^>]*?(?:\/>|>[\s\S]*?<\/a:hlinkClick>)/g, () => (links++, '')).replace(/<w:hyperlink\b[^>]*>([\s\S]*?)<\/w:hyperlink>/g, (m, inner) => (links++, inner)); if (x !== b) files[n] = Buffer.from(x, 'utf8'); }
  if (links) report.push(`شلت ${links} لينك من الملف`);
  // v2.45 the file's own details (author, company, title) can carry the university name
  for (const n of names.filter(n => /^docProps\/(core|app)\.xml$/.test(n))) { let x = files[n].toString('utf8'); const before = x; x = x.replace(/<(dc:creator|cp:lastModifiedBy|Company|Manager)>[^<]*<\/\1>/g, '<$1></$1>').replace(/(<(?:dc:title|dc:subject|dc:description|cp:keywords)>)([^<]*)(<)/g, (m, a, t, b) => a + resc(unesc(t).replace(re, ' ')) + b); if (x !== before) { files[n] = Buffer.from(x, 'utf8'); re.lastIndex = 0; if (re.test(before.replace(/<[^>]+>/g, ' '))) words++; else metaN++; } } re.lastIndex = 0; // v2.48 the author / company alone isn't «the university's name found»
  if (words) report.push(`شلت اسم الجامعة/السعودية ${words} مرة (${[...slidesHit].filter(n => /slides\/slide|document/.test(n)).length || slidesHit.size} ${isPpt ? 'سلايد' : 'جزء'}${[...slidesHit].some(n => /Master|Layout|header|footer/i.test(n)) ? ' + القالب' : ''})`);
  // pictures: who uses which media file
  const rels = {}; for (const n of names.filter(n => /_rels\/[^/]+\.rels$/.test(n))) { const owner = n.replace(/_rels\/([^/]+)\.rels$/, '$1'); for (const m of files[n].toString('utf8').matchAll(/<Relationship [^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)) (rels[owner] ||= {})[m[1]] = path.posix.normalize(path.posix.join(path.posix.dirname(owner), m[2])); }
  const useBy = {}; const slides = names.filter(n => isPpt ? /^ppt\/slides\/slide\d+\.xml$/.test(n) : /^word\/(document|header\d*|footer\d*)\.xml$/.test(n));
  const containers = names.filter(n => isPpt ? /^ppt\/(slides|slideLayouts|slideMasters)\/[^/]+\.xml$/.test(n) : /^word\/(document|header\d*|footer\d*)\.xml$/.test(n));
  for (const n of containers) for (const m of files[n].toString('utf8').matchAll(/r:embed="([^"]+)"/g)) { const tgt = (rels[n] || {})[m[1]]; if (tgt) (useBy[tgt] ||= new Set()).add(n); }
  const media = Object.keys(useBy).filter(t => files[t] && imgMime(t));
  const edge = isPpt ? (() => { const ord = slides.slice().sort((a, b) => parseInt(a.replace(/\D+/g, '')) - parseInt(b.replace(/\D+/g, ''))); return new Set([...ord.slice(0, 2), ...ord.slice(-2)]); })() : new Set(slides); // v2.45.1 a logo only on the first or the last slide
  const known0 = learned(), sha0 = b => require('node:crypto').createHash('sha1').update(b).digest('hex'); // v2.46 a confirmed logo anywhere in the file goes too
  const cand = media.filter(t => known0.has(sha0(files[t])) || [...useBy[t]].some(n => /Master|Layout|header|footer/i.test(n) || edge.has(n)) || [...useBy[t]].filter(n => slides.includes(n)).length >= Math.max(2, Math.ceil(slides.length * 0.3)) || files[t].length < 150e3).sort((a, b) => useBy[b].size - useBy[a].size || files[a].length - files[b].length).slice(0, 24); // v2.48 up to 24 pictures under 150 KB (was 16 under 60 KB)
  // v2.45 a logo seen before (same picture) goes at once, no AI; the rest are asked (12 a question)
  let notLogo = new Set(); try { seenEnsure(); notLogo = new Set(D.all("SELECT sha FROM img_seen WHERE status='no'").map(r => r.sha)); } catch { /* */ }
  const known = learned(), nl = notLogos(), shaOf = b => require('node:crypto').createHash('sha1').update(b).digest('hex'), pre = cand.filter(n => known.has(shaOf(files[n]))), ask = cand.filter(n => !pre.includes(n) && !notLogo.has(shaOf(files[n])) && !nl.has(shaOf(files[n])));
  let logos = [], askFail = false;
  for (let i = 0; i < ask.length; i += 12) { const ch = ask.slice(i, i + 12), r = await askLogos(ch.map(n => ({ name: n, buf: files[n] })), '', ctx.uni, ctx.meta).catch(() => null); if (r === null) askFail = true; else { logos.push(...r); learnNo(ch.filter(n => !r.includes(n)).map(n => shaOf(files[n]))); } }
  if (logos.length) learn(logos.map(n => shaOf(files[n]))); logos = [...new Set([...pre, ...logos])];
  let unsure = false;
  if (askFail) { unsure = true; report.push(`⚠️ فيه ${cand.length} صورة ممكن تكون لوجو ومقدرتش أتأكد منها كلها (مسؤول المراجعة مش متاح) — بص عليها`); }
  // v2.46 every logo removed is kept in the university's library; every other picture is counted across the university's files (the same one in 3+ files → the supervisor is asked)
  if (ctx.uni && !ctx.noLearn) for (const n of logos) { try { addUniLogo(ctx.uni, files[n], n, true); } catch { /* */ } }
  if (ctx.uni && !ctx.noSeen) { try { for (const t of media.filter(t => !logos.includes(t) && files[t].length < 400e3 && files[t].length > 1500)) seen(ctx, shaOf(files[t]), files[t], t); } catch (e) { console.error('img seen', e.message); } }
  // v2.48 a logo goes wherever it is: a picture, a shape filled with it, a slide background (PowerPoint) · a drawing or an old-style picture (Word)
  const gone = new Set();
  const removeMedia = list => { let removed = 0; const tags = isPpt ? ['p:pic', 'p:sp', 'p:bg'] : ['w:drawing', 'w:pict'];
    for (const n of containers) { const rid = Object.entries(rels[n] || {}).filter(([, t]) => list.includes(t)).map(([id]) => id); if (!rid.length) continue; let x = files[n].toString('utf8');
      for (const tag of tags) x = x.replace(new RegExp(`<${tag}[ >][\\s\\S]*?</${tag}>`, 'g'), el => (rid.some(id => el.includes(`r:embed="${id}"`) || el.includes(`r:id="${id}"`)) ? (removed++, '') : el));
      files[n] = Buffer.from(x, 'utf8'); } list.forEach(t => gone.add(t)); return removed; };
  if (logos.length) report.push(`شلت ${logos.length} لوجو (${removeMedia(logos)} مكان)`);
  let out = X.zip(names.map(n => [n, files[n]])), pages = null, later = 0;
  // v2.48 the clean file is turned into pages and EVERY page is looked at: a logo the pictures list missed (a big picture, a middle slide …) is found here.
  //  The slide it's on → its pictures asked again with «there's a logo here» → removed. Not found → the slide is named for the reviewer and the file waits for him.
  if (!ctx.noLook) {
    const lk = await officeLook(out, kind, ctx).catch(e => ({ err: e.message }));
    if (lk.err) { unsure = true; report.push(`⚠️ ${lk.err} — قلّب الملف كله بنفسك`); pages = lk.pages || null; }
    else if (lk.allFailed) { unsure = true; report.push('⚠️ مقدرتش أدوّر على اللوجوهات في الصفحات (مسؤول المراجعة مش متاح) — قلّب الملف كله بنفسك'); pages = { total: lk.n, seen: 0, failed: lk.failed, hits: [], look: [] }; }
    else {
      const every = lk.boxes.some(b => b.every), flagged = [...new Set(lk.boxes.map(b => b.every ? 1 : Number(b.page)))].filter(n => n >= 1).sort((a, b) => a - b), look = [];
      const order = isPpt ? slideOrder(files, rels) : null, mapOk = isPpt && order.length === lk.n;
      const imgsOf = part => { const s = new Set(), walk = (p, d) => { for (const t of Object.values(rels[p] || {})) { if (files[t] && imgMime(t)) s.add(t); else if (d < 2 && /slideLayouts|slideMasters/.test(t)) walk(t, d + 1); } }; walk(part, 0); return [...s]; };
      for (const pg of flagged.slice(0, 8)) {
        const near = lk.boxes.filter(b => b.every || Number(b.page) === pg).map(b => `${b.what || 'logo'} عند ${Math.round(b.x * 100)}% من الشمال و ${Math.round(b.y * 100)}% من فوق`).join('، ');
        const pics = (mapOk ? imgsOf(order[pg - 1]) : media).filter(t => !gone.has(t) && files[t].length <= 3.5e6).sort((a, b) => files[a].length - files[b].length).slice(0, 12);
        const r = pics.length ? await askLogos(pics.map(n => ({ name: n, buf: files[n] })), `في ${isPpt ? 'السلايد' : 'الصفحة'} ده فيه لوجو (${near})`, ctx.uni, ctx.meta).catch(() => null) : [];
        if (r && r.length) { learn(r.map(n => shaOf(files[n]))); if (ctx.uni && !ctx.noLearn) for (const n of r.slice(0, 2)) { try { addUniLogo(ctx.uni, files[n], n, true); } catch { /* */ } } later += removeMedia(r); }
        else look.push(pg); }
      for (const pg of flagged.slice(8)) look.push(pg);
      if (later) { out = X.zip(names.map(n => [n, files[n]])); // the pages it was on, once more
        const again = flagged.filter(p => !look.includes(p)), lk2 = again.length ? await officeLook(out, kind, ctx, again).catch(e => ({ err: e.message })) : null;
        if (lk2 && (lk2.err || lk2.allFailed)) look.push(...again); else if (lk2) for (const b of lk2.boxes) look.push(b.every ? 1 : Number(b.page)); }
      const lookU = [...new Set(look)].sort((a, b) => a - b), pl = a => a.length > 12 ? `${a.slice(0, 12).join('، ')} …` : a.join('، '), unit = isPpt ? 'سلايد' : 'صفحة';
      if (later) report.push(`الفحص بالصفحات لقى لوجو تاني وشاله (${later} مكان)`);
      if (lk.failed.length) report.push(`⚠️ ${lk.failed.length} ${unit} مااتفحصتش: ${pl(lk.failed)} — بص عليها بنفسك`); else report.push(`🔎 اتفحصت كل الصفحات (${lk.n} ${unit})`);
      if (lookU.length) report.push(`⚠️ ${unit} ${pl(lookU)}: شكلها فيها لوجو ومقدرتش أشيله — بص عليها بنفسك`);
      if (lk.failed.length || lookU.length) unsure = true;
      pages = { total: lk.n, seen: lk.seen, failed: lk.failed, hits: flagged, look: lookU, every, unit };
    }
  }
  if (metaN) report.push('شلت اسم الكاتب والجهة من خصائص الملف');
  return { buf: out, report, unsure, changed: words > 0 || logos.length > 0 || links > 0 || later > 0 || metaN > 0, found: words > 0 || logos.length > 0 || links > 0 || later > 0, pages };
}
// v2.48 the slides as LibreOffice prints them: presentation order, hidden ones left out
function slideOrder(files, rels) {
  const pres = files['ppt/presentation.xml'] ? files['ppt/presentation.xml'].toString('utf8') : '', r = rels['ppt/presentation.xml'] || {};
  return [...pres.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map(m => r[m[1]]).filter(t => t && files[t] && !/<p:sld\b[^>]*\bshow="0"/.test(files[t].toString('utf8').slice(0, 3000)));
}
// v2.48 an office file → PDF (LibreOffice) → its pages (all, or the ones asked) looked at
async function officeLook(buf, kind, ctx = {}, only = null) {
  const pdf = await require('./docindex').toPdf(buf, 'file.' + kind).catch(() => null); if (!pdf) return { err: 'مقدرتش أحوّل الملف لصفحات علشان أتفحصها' };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vmx-look-')), src = path.join(dir, 'in.pdf');
  try { fs.writeFileSync(src, pdf); const info = await run('pdfinfo', [src]).catch(() => ''), n = Number((/Pages:\s+(\d+)/.exec(info) || [])[1] || 0); if (!n) return { err: 'مقدرتش أقرا صفحات الملف' };
    if (n > 150) return { err: `الملف ${n} صفحة، أكبر من حد الفحص (150)`, pages: { total: n, seen: 0, failed: [], hits: [], look: [] } };
    const nums = only ? only.filter(x => x >= 1 && x <= n) : Array.from({ length: n }, (_, i) => i + 1), c = await pageCheck(src, dir, nums, ctx);
    return { n, boxes: c.boxes, failed: c.failed, seen: c.seen, allFailed: nums.length > 0 && c.failed.length === nums.length };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); } }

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
async function askBoxes(pages, hint = '', uni = null, shapes = [], meta = null) { // [{n, jpg, must}] small renders → [{page, x,y,w,h (0..1), every}]
  const CL = require('./claude'); if (!CL.enabled() || !pages.length) return null;
  const content = []; if (shapes.length) { content.push({ type: 'text', text: 'ده شكل اللوجو اللي جوه الملف ده (اتأكدنا إنه لوجو):' }); for (const b of shapes.slice(0, 3)) content.push({ type: 'image', source: { type: 'base64', media_type: b[0] === 0xff ? 'image/jpeg' : 'image/png', data: b.toString('base64') } }); }
  for (const p of pages) content.push({ type: 'text', text: `صفحة ${p.n}:${p.must ? ' (الصفحة دي فيها لوجو متأكدين منه، لازم تحدد مكانه)' : ''}` }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: p.jpg.toString('base64') } });
  content.push({ type: 'text', text: 'بص على كل صفحة لوحدها كويس، وحدد مكان أي لوجو أو شعار أو ختم أو علامة مائية لجامعة أو كلية أو مستشفى أو جهة سعودية (حتى الصغير أو الباهت أو في الركن أو الهيدر أو الفوتر أو جوه صورة)، وأي اسم جامعة أو اختصارها (KFU، KSU، UQU…) مكتوب كصورة. متحددش رسومات طبية أو جداول أو نص علمي.' + (hint ? `\nالمراجع قال إن في الصفحة دي: «${hint}» — لازم تلاقيه.` : '') + '\nأوصاف لوجوهات معروفة:\n' + require('./saudi').logoText().slice(0, 3000) + '\n الإحداثيات نسبة من عرض/طول الصفحة (0 لـ 1) من فوق شمال، و page هو رقم الصفحة المكتوب فوقها. لو العنصر بيتكرر في نفس المكان في كل الصفحات (هيدر/فوتر) خلّي every=true. لو مفيش حاجة رد {"boxes":[]}. رد JSON بس: {"boxes":[{"page":رقم,"x":0.1,"y":0.02,"w":0.2,"h":0.08,"what":"logo","every":true}]}' });
  const t = await CL.ask('إنت بتحدد أماكن لوجوهات الجامعات في صفحات محاضرات طب عشان تتغطى. ردك JSON بس.', [{ role: 'user', content: withRefs(content, uni) }], 3000, { kind: 'clean', what: 'تنضيف ملف (اسم الجامعة/اللوجو)', ...(meta || {}) });
  try { return (JSON.parse(/\{[\s\S]*\}/.exec(t || '')[0]).boxes || []).filter(b => [b.x, b.y, b.w, b.h].every(v => typeof v === 'number' && v >= 0 && v <= 1) && b.w * b.h < 0.35); } catch { return null; }
}
// v2.48 EVERY page is looked at. Before, only ~12 small pages (45 dpi: the first 3, a quarter, the middle, three quarters, the last 2 + 4 more) were shown
// to the AI, so a logo on a page nobody looked at reached the doctor (lecture #327, slide 6). Now: all pages, 900px on the long side, 8 per question.
const LOOK_CHUNK = 8, LOOK_PAR = 2, LOOK_PX = 900;
async function pool(list, n, fn) { const out = new Array(list.length); let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { for (;;) { const k = i++; if (k >= list.length) return; out[k] = await fn(list[k], k); } })); return out; }
const runsOf = nums => { const rs = []; for (const n of [...new Set(nums.map(Number))].filter(n => n >= 1).sort((a, b) => a - b)) { const r = rs[rs.length - 1]; if (r && n === r[1] + 1) r[1] = n; else rs.push([n, n]); } return rs; };
async function renders(src, dir, tag, nums, px = LOOK_PX) { // [page numbers] → [{n, jpg}]
  const out = [];
  for (const [a, z] of runsOf(nums)) { const pre = `${tag}${a}`; await run('pdftoppm', ['-jpeg', '-jpegopt', 'quality=80', '-scale-to', String(px), '-f', String(a), '-l', String(z), src, path.join(dir, pre)], { timeout: 600e3 }).catch(e => console.error('clean render', e.message));
    for (const f of fs.readdirSync(dir)) { const m = /^(.+)-(\d+)\.jpg$/.exec(f); if (!m || m[1] !== pre) continue; out.push({ n: Number(m[2]), jpg: fs.readFileSync(path.join(dir, f)) }); try { fs.unlinkSync(path.join(dir, f)); } catch { /* */ } } }
  return out.sort((x, y) => x.n - y.n);
}
// the pages (all of them, or the ones asked) → { boxes, failed (pages the AI couldn't look at), seen }
async function pageCheck(src, dir, nums, ctx = {}, must = new Map(), tag = 'lk') {
  const pics = await renders(src, dir, tag, nums), got = new Set(pics.map(p => p.n)), failed = nums.filter(n => !got.has(Number(n))).map(Number), boxes = [], chunks = [];
  for (let i = 0; i < pics.length; i += LOOK_CHUNK) chunks.push(pics.slice(i, i + LOOK_CHUNK));
  await pool(chunks, LOOK_PAR, async ch => {
    const b = await askBoxes(ch.map(p => ({ ...p, must: must.has(p.n) })), ctx.hint || '', ctx.uni, [], ctx.meta).catch(() => null);
    if (b === null) { failed.push(...ch.map(p => p.n)); return; }
    const here = new Set(ch.map(p => p.n)); for (const x of b) { const pg = Number(x.page); if (here.has(pg) || x.every) boxes.push({ ...x, page: here.has(pg) ? pg : ch[0].n }); }
  });
  return { boxes, failed: [...new Set(failed)].sort((a, b) => a - b), seen: pics.length - [...new Set(failed)].filter(n => got.has(n)).length };
}
// v2.48 the small pictures INSIDE the PDF (on every page): a picture confirmed as a logo before (same bytes) → that page MUST get a box;
// the rest (repeated ones first) are asked once → a confirmed one is learned and its pages must get a box too
const pngDims = b => b && b.length > 24 && b.readUInt32BE(12) === 0x49484452 ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : null;
async function embedded(src, dir) { // → [{sha, buf, pages:Set}]
  const li = await run('pdfimages', ['-list', src]).catch(() => ''), pgs = new Set(), nums = new Set();
  for (const ln of String(li).split('\n').slice(2)) { const m = /^\s*(\d+)\s+(\d+)\s+(\w+)\s+(\d+)\s+(\d+)/.exec(ln); if (!m || m[3] !== 'image') continue; const w = +m[4], h = +m[5]; if (w >= 20 && h >= 20 && w * h <= 700 * 700) { pgs.add(+m[1]); nums.add(+m[2]); } }
  if (!pgs.size) return []; const by = new Map(), shaOf = b => require('node:crypto').createHash('sha1').update(b).digest('hex'); let n = 0;
  for (const [a, z] of runsOf([...pgs])) { const pre = `em${a}`; await run('pdfimages', ['-png', '-p', '-f', String(a), '-l', String(z), src, path.join(dir, pre)], { timeout: 300e3 }).catch(e => console.error('clean pdfimages', e.message));
    for (const f of fs.readdirSync(dir)) { const m = /^(.+)-(\d+)-(\d+)\.png$/.exec(f); if (!m || m[1] !== pre) continue; const fp = path.join(dir, f);
      try { if (nums.has(Number(m[3])) && n < 800) { const b = fs.readFileSync(fp), d = pngDims(b); if (d && d.w >= 20 && d.h >= 20 && d.w * d.h <= 700 * 700) { n++; const h = shaOf(b); const e = by.get(h) || { sha: h, buf: b, pages: new Set() }; e.pages.add(Number(m[2])); by.set(h, e); } } } catch { /* */ }
      try { fs.unlinkSync(fp); } catch { /* */ } } }
  return [...by.values()];
}
async function cleanPdf(buf, isImage, ctx = {}) {
  if (!(await hasPoppler())) return { buf, report: ['⚠️ أدوات تنضيف PDF مش متثبتة على السيرفر (poppler-utils) — الملف زي ما هو'], unsure: true, changed: false };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vmx-clean-')), src = path.join(dir, 'in.pdf');
  try {
    if (isImage) { const s = jpegSize(buf); if (!s) return { buf, report: ['⚠️ نوع الصورة ده مش مدعوم للتنضيف'], unsure: true, changed: false }; fs.writeFileSync(src, pdfFromJpegs([{ jpg: buf, w: s.w * 0.75, h: s.h * 0.75, iw: s.w, ih: s.h, rects: [] }])); }
    else fs.writeFileSync(src, buf);
    const info = await run('pdfinfo', [src]).catch(() => ''); const nPages = Number((/Pages:\s+(\d+)/.exec(info) || [])[1] || 0);
    if (!nPages) return { buf, report: ['⚠️ مقدرتش أقرا الـ PDF'], unsure: true, changed: false };
    if (nPages > 150) return { buf, report: [`⚠️ الملف ${nPages} صفحة، أكبر من حد التنضيف (150) — قلّبه كله بنفسك`], unsure: true, changed: false, pages: { total: nPages, seen: 0, failed: [], hits: [], look: [] } };
    const allPages = Array.from({ length: nPages }, (_, i) => i + 1);
    // exact word boxes for names written as text
    const bbox = await run('pdftotext', ['-bbox', src, '-']).catch(() => ''); const re = termRe(), rects = {}, sizes = {}; let words = 0;
    let pg = 0; for (const pm of bbox.matchAll(/<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g)) { pg++; sizes[pg] = [Number(pm[1]), Number(pm[2])];
      const ws = [...pm[3].matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map(m => ({ x0: +m[1], y0: +m[2], x1: +m[3], y1: +m[4], t: unesc(m[5]) }));
      let full = '', at = []; ws.forEach((w, i) => { at.push([full.length, full.length + w.t.length, i]); full += w.t + ' '; });
      re.lastIndex = 0; let m; while ((m = re.exec(full))) { if (!m[0].trim()) { re.lastIndex++; continue; } words++; const hit = at.filter(([s, e]) => s < m.index + m[0].length && e > m.index).map(([, , i]) => ws[i]);
        const byLine = {}; for (const w of hit) (byLine[Math.round(w.y0)] ||= []).push(w);
        for (const line of Object.values(byLine)) { const x0 = Math.min(...line.map(w => w.x0)) - 4, y0 = Math.min(...line.map(w => w.y0)) - 4, x1 = Math.max(...line.map(w => w.x1)) + 4, y1 = Math.max(...line.map(w => w.y1)) + 4; (rects[pg] ||= []).push([x0, y0, x1 - x0, y1 - y0]); } } }
    const report = [], wordPages = Object.keys(rects).length;
    // v2.48 the pictures inside the file: known logos (same picture as one confirmed before) + new ones asked (repeated first)
    const must = new Map(); let imgAsk = 0, imgFail = false;
    try { const em = await embedded(src, dir), known = learned(); let notLogo = new Set(); try { seenEnsure(); notLogo = new Set(D.all("SELECT sha FROM img_seen WHERE status='no'").map(r => r.sha)); } catch { /* */ }
      const nl = notLogos(), conf = em.filter(e => known.has(e.sha)), cand = em.filter(e => !known.has(e.sha) && !notLogo.has(e.sha) && !nl.has(e.sha)).sort((a, b) => b.pages.size - a.pages.size || a.buf.length - b.buf.length).slice(0, ctx.maxAsk ?? 24);
      for (let i = 0; i < cand.length; i += 12) { const ch = cand.slice(i, i + 12); imgAsk += ch.length; const r = await askLogos(ch.map((e, k) => ({ name: `e${k}.png`, buf: e.buf })), '', ctx.uni, ctx.meta).catch(() => null);
        if (r === null) { imgFail = true; continue; } const got = r.map(nm => ch[Number(String(nm).replace(/\D+/g, ''))]).filter(Boolean); learnNo(ch.filter(e => !got.includes(e)).map(e => e.sha)); if (got.length) { learn(got.map(e => e.sha)); conf.push(...got); if (ctx.uni && !ctx.noLearn) for (const e of got.slice(0, 3)) { try { addUniLogo(ctx.uni, e.buf, 'logo.png', true); } catch { /* */ } } } }
      for (const e of conf) for (const p of e.pages) if (!must.has(p)) must.set(p, e.buf); } catch (e) { console.error('clean embedded', e.message); }
    // v2.48 every page → the AI (8 pages a question); the pages that hold a known logo are marked «لازم تلاقيه»
    const chk = await pageCheck(src, dir, allPages, ctx, must), boxes = chk.failed.length === nPages ? null : chk.boxes;
    const hasBox = p => chk.boxes.some(b => b.every || Number(b.page) === p), look = [];
    for (const p of [...must.keys()].filter(p => !hasBox(p) && !chk.failed.includes(p)).slice(0, 6)) { // a known logo that wasn't placed: that page alone, bigger, with the logo's own picture
      const big = await renders(src, dir, 'mb', [p], 1400), b2 = big.length ? await askBoxes([{ ...big[0], must: true }], ctx.hint || '', ctx.uni, [must.get(p)], ctx.meta).catch(() => null) : null;
      if (b2 && b2.length) chk.boxes.push(...b2.map(b => ({ ...b, page: p }))); else look.push(p); }
    for (const p of [...must.keys()].filter(p => !hasBox(p) && !look.includes(p) && !chk.failed.includes(p))) look.push(p);
    let logoN = 0; const hitSet = new Set();
    for (const b of chk.boxes) { const pagesFor = b.every ? allPages : [Number(b.page)]; for (const p of pagesFor) { const [W, H] = sizes[p] || sizes[1] || [595, 842]; (rects[p] ||= []).push([b.x * W - 3, b.y * H - 3, b.w * W + 6, b.h * H + 6]); hitSet.add(p); } logoN++; }
    const every = chk.boxes.some(b => b.every), hits = [...hitSet].sort((a, b) => a - b), pl = a => a.length > 12 ? `${a.slice(0, 12).join('، ')} …` : a.join('، ');
    if (words) report.push(`غطيت اسم الجامعة/السعودية ${words} مرة في ${wordPages} صفحة`);
    if (logoN) report.push(`غطيت ${logoN} لوجو${every ? ' (متكرر في كل الصفحات)' : ` في ${hits.length} صفحة: ${pl(hits)}`}`);
    if (boxes === null) report.push('⚠️ مقدرتش أدوّر على اللوجوهات (مسؤول المراجعة مش متاح) — قلّب الملف كله بنفسك');
    else if (chk.failed.length) report.push(`⚠️ ${chk.failed.length} صفحة مااتفحصتش: ${pl(chk.failed)} — بص عليها بنفسك`);
    else report.push(`🔎 اتفحصت كل الصفحات (${nPages} صفحة)`);
    if (look.length) report.push(`⚠️ صفحات فيها لوجو اتأكدنا منه قبل كده ومقدرتش أحدد مكانه: ${pl(look)} — بص عليها بنفسك`);
    if (imgFail && boxes !== null) report.push('⚠️ مقدرتش أسأل على الصور الصغيرة اللي جوه الملف (الصفحات نفسها اتفحصت)');
    if (ctx.uni && chk.boxes.length && !ctx.noLearn) { for (const b of chk.boxes.slice(0, 4)) { try { const pgN = Number(b.page) || 1, [W, H] = sizes[pgN] || [595, 842], R = 110 / 72, o = path.join(dir, `lg${pgN}`);
      await run('pdftoppm', ['-png', '-r', '110', '-f', String(pgN), '-l', String(pgN), '-x', String(Math.max(0, Math.round(b.x * W * R))), '-y', String(Math.max(0, Math.round(b.y * H * R))), '-W', String(Math.max(8, Math.round(b.w * W * R))), '-H', String(Math.max(8, Math.round(b.h * H * R))), '-singlefile', src, o]); addUniLogo(ctx.uni, fs.readFileSync(o + '.png'), 'logo.png', true); } catch { /* */ } } }
    if (ctx.uni && !ctx.noSeen) { try { const ranges = [[1, Math.min(3, nPages)], [Math.max(1, nPages - 2), nPages]], shaOf = b => require('node:crypto').createHash('sha1').update(b).digest('hex'), got = new Set();
      for (const [a, z] of ranges) { const pre = path.join(dir, `im${a}`); await run('pdfimages', ['-png', '-f', String(a), '-l', String(z), src, pre]).catch(() => null);
        for (const fn of fs.readdirSync(dir).filter(x => x.startsWith(`im${a}-`) && x.endsWith('.png'))) { const b = fs.readFileSync(path.join(dir, fn)); if (b.length < 1500 || b.length > 400e3) continue; const h = shaOf(b); if (got.has(h)) continue; got.add(h); seen(ctx, h, b, fn); } } } catch (e) { console.error('pdf img seen', e.message); } }
    const meta = /^(Title|Author|Creator|Producer|Subject|Keywords):.*$/gm, metaHit = (String(info).match(meta) || []).some(l => { re.lastIndex = 0; return re.test(l); }); if (metaHit) report.push('شلت اسم الجامعة من بيانات الملف نفسه');
    const pages = { total: nPages, seen: chk.seen, failed: chk.failed, hits, look, every, asked: imgAsk };
    const unsure = boxes === null || chk.failed.length > 0 || look.length > 0;
    if (!words && !logoN && !metaHit) return { buf, report: boxes !== null && !chk.failed.length && !look.length ? [`🔎 اتفحصت كل الصفحات (${nPages} صفحة) ومالقيتش أي اسم جامعة أو لوجو`] : report, unsure, changed: false, pages };
    // redraw every page as a clean picture
    await run('pdftoppm', ['-jpeg', '-jpegopt', 'quality=82', '-r', '110', src, path.join(dir, 'p')], { timeout: 900e3 });
    const files = fs.readdirSync(dir).filter(f => /^p-\d+\.jpg$/.test(f)).sort((a, b) => parseInt(a.slice(2)) - parseInt(b.slice(2)));
    const pgs = files.map((f, i) => { const jpg = fs.readFileSync(path.join(dir, f)), s = jpegSize(jpg), [W, H] = sizes[i + 1] || [s.w * 72 / 110, s.h * 72 / 110]; return { jpg, w: W, h: H, iw: s.w, ih: s.h, rects: rects[i + 1] || [] }; });
    if (pgs.length !== nPages) return { buf, report: [...report, `⚠️ الصفحات اترسمت ${pgs.length} بدل ${nPages}، الملف رجع زي ما هو — قلّبه بنفسك`], unsure: true, changed: false, pages };
    let out = pdfFromJpegs(pgs);
    // v2.48 second look at the clean copy: the pages where something was covered + the pages with a known logo (is anything left?)
    try { const again = [...new Set([...(every ? [] : hits), ...must.keys()])].filter(n => n >= 1 && n <= nPages).sort((a, b) => a - b).slice(0, 16);
      if (again.length && boxes !== null) { const cp = path.join(dir, 'chk.pdf'); fs.writeFileSync(cp, out); const c2 = await pageCheck(cp, dir, again, ctx, new Map(), 'v2');
        if (c2.failed.length) { pages.look = [...new Set([...pages.look, ...c2.failed])].sort((a, b) => a - b); report.push(`⚠️ التشييك التاني مااتعملش على صفحات ${pl(c2.failed)} — بص عليها بنفسك`); }
        if (c2.boxes.length) { for (const b of c2.boxes) { const pagesFor = b.every ? allPages : [Number(b.page)]; for (const p of pagesFor) { const q = pgs[p - 1]; if (q) q.rects.push([b.x * q.w - 3, b.y * q.h - 3, b.w * q.w + 6, b.h * q.h + 6]); } } out = pdfFromJpegs(pgs); report.push(`التشييك التاني لقى ${c2.boxes.length} حاجة كمان وغطاها`); } } } catch (e) { console.error('clean 2nd look', e.message); }
    // v2.48 (the old lectures' check) only the pages where something was covered are redrawn; every other page stays exactly as it was (no second blur)
    if (ctx.keepPages) { try { const redraw = new Set(pgs.map((q, i) => (q.rects.length ? i + 1 : 0)).filter(Boolean)); if (redraw.size < nPages) { const k = await keepOthers(src, out, redraw, nPages, dir); if (k) { out = k; pages.kept = nPages - redraw.size; } } } catch (e) { console.error('clean keep pages', e.message); } }
    return { buf: out, report, unsure: unsure || pages.look.length > 0, changed: true, found: true, mime: 'application/pdf', ext: 'pdf', pages };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
async function keepOthers(src, outBuf, redraw, nPages, dir) { // the pages in «redraw» from the clean copy, the rest from the original (qpdf; no qpdf → null)
  const cp = path.join(dir, 'cov.pdf'), fin = path.join(dir, 'fin.pdf'), args = ['--empty', '--pages']; fs.writeFileSync(cp, outBuf);
  for (let i = 1; i <= nPages;) { const r = redraw.has(i); let j = i; while (j + 1 <= nPages && redraw.has(j + 1) === r) j++; args.push(r ? cp : src, `${i}-${j}`); i = j + 1; }
  args.push('--', fin); await run('qpdf', args, { timeout: 600e3 }).catch(() => null); // qpdf exits 3 on warnings with a good file
  if (!fs.existsSync(fin)) return null; const n = Number((/Pages:\s+(\d+)/.exec(await run('pdfinfo', [fin]).catch(() => '')) || [])[1] || 0); return n === nPages ? fs.readFileSync(fin) : null; }
async function cleanFile(buf, name, mime, ctx = {}) { // ctx: { uni, batch_id, lfile_id } (v2.46 the university's logo library + repeated pictures)
  if (!buf) return null; const n = String(name || '').toLowerCase();
  const head = buf.slice(0, 4).toString('binary');
  if (head.startsWith('PK') && (/\.pptx$/.test(n) || /presentation/.test(mime || ''))) return cleanOffice(buf, 'pptx', ctx);
  if (head.startsWith('PK') && (/\.docx$/.test(n) || /wordprocessing/.test(mime || ''))) return cleanOffice(buf, 'docx', ctx);
  if (head === '%PDF') return cleanPdf(buf, false, ctx);
  if (buf[0] === 0xff && buf[1] === 0xd8) return cleanPdf(buf, true, ctx);
  return { buf, report: ['⚠️ نوع الملف ده مش بنضّفه تلقائي (اتبعت زي ما هو)'], unsure: true, changed: false };
}
// v2.46 «🧽 فيه لوجو أو اختصار فاتك»: the reviewer says the slide and what it looks like → that slide is cleaned again with the hint
async function fixSlide(buf, name, mime, slide, hint, ctx = {}) {
  const head = buf.slice(0, 4).toString('binary'), report = [];
  if (head === '%PDF') {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vmx-fix-')), src = path.join(dir, 'in.pdf');
    try { fs.writeFileSync(src, buf); const info = await run('pdfinfo', [src]).catch(() => ''), nPages = Number((/Pages:\s+(\d+)/.exec(info) || [])[1] || 0), pg = Math.min(Math.max(1, Number(slide) || 1), nPages || 1);
      const o = path.join(dir, 'f'); await run('pdftoppm', ['-jpeg', '-r', '60', '-f', String(pg), '-l', String(pg), '-singlefile', src, o]);
      const boxes = await askBoxes([{ n: pg, jpg: fs.readFileSync(o + '.jpg') }], hint, ctx.uni).catch(() => null) || []; if (!boxes.length) return { buf, report: ['⚠️ مقدرتش ألاقيه في السلايد ده، جرّب وصف أوضح'], changed: false };
      const bbox = await run('pdftotext', ['-bbox', src, '-']).catch(() => ''), sizes = {}; let k = 0; for (const pm of bbox.matchAll(/<page width="([\d.]+)" height="([\d.]+)">/g)) sizes[++k] = [Number(pm[1]), Number(pm[2])];
      await run('pdftoppm', ['-jpeg', '-jpegopt', 'quality=82', '-r', '110', src, path.join(dir, 'p')]);
      const files = fs.readdirSync(dir).filter(f => /^p-\d+\.jpg$/.test(f)).sort((a, b) => parseInt(a.slice(2)) - parseInt(b.slice(2)));
      const pages = files.map((f, i) => { const jpg = fs.readFileSync(path.join(dir, f)), sz = jpegSize(jpg), [W, H] = sizes[i + 1] || [sz.w * 72 / 110, sz.h * 72 / 110]; return { jpg, w: W, h: H, iw: sz.w, ih: sz.h, rects: [] }; });
      for (const b of boxes) { const list = b.every ? pages : [pages[pg - 1]]; for (const p of list) if (p) p.rects.push([b.x * p.w - 3, b.y * p.h - 3, b.w * p.w + 6, b.h * p.h + 6]); }
      if (ctx.uni) { for (const b of boxes.slice(0, 2)) { try { const [W, H] = sizes[pg] || [595, 842], R = 110 / 72, lo = path.join(dir, 'lg'); await run('pdftoppm', ['-png', '-r', '110', '-f', String(pg), '-l', String(pg), '-x', String(Math.max(0, Math.round(b.x * W * R))), '-y', String(Math.max(0, Math.round(b.y * H * R))), '-W', String(Math.max(8, Math.round(b.w * W * R))), '-H', String(Math.max(8, Math.round(b.h * H * R))), '-singlefile', src, lo]); addUniLogo(ctx.uni, fs.readFileSync(lo + '.png'), 'logo.png', true); } catch { /* */ } } }
      report.push(`غطيت ${boxes.length} حاجة في سلايد ${pg}${boxes.some(b => b.every) ? ' (ومتكررة في كل الصفحات)' : ''}`);
      return { buf: pdfFromJpegs(pages), report, changed: true, mime: 'application/pdf', ext: 'pdf' };
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  if (head.startsWith('PK')) { // PowerPoint / Word: the words again (the new name / abbreviation is already in the list) + the pictures of that slide asked with the hint
    const z = X.unzip(buf), names = Object.keys(z), files = Object.fromEntries(names.map(n => [n, z[n]()])), sl = `ppt/slides/slide${Number(slide) || 1}.xml`;
    if (files[sl]) { const relN = `ppt/slides/_rels/slide${Number(slide) || 1}.xml.rels`, rels = {}; if (files[relN]) for (const m of files[relN].toString('utf8').matchAll(/<Relationship [^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)) rels[m[1]] = path.posix.normalize(path.posix.join('ppt/slides', m[2]));
      const imgs = [...new Set(Object.values(rels).filter(t => files[t] && imgMime(t)))]; const lg = imgs.length ? await askLogos(imgs.slice(0, 10).map(n => ({ name: n, buf: files[n] })), hint, ctx.uni).catch(() => null) || [] : [];
      if (lg.length) { learn(lg.map(n => require('node:crypto').createHash('sha1').update(files[n]).digest('hex'))); if (ctx.uni) for (const n of lg) { try { addUniLogo(ctx.uni, files[n], n, true); } catch { /* */ } } } }
    const r = await cleanFile(X.zip(names.map(n => [n, files[n]])), name, mime, ctx); return { ...r, report: ['اتنضّف تاني بالوصف', ...(r.report || [])], changed: true };
  }
  return { buf, report: ['⚠️ نوع الملف ده مينفعش يتصلّح بالطريقة دي'], changed: false };
}
module.exports = { resetCache, fixSlide, seenDecide, askSup, uniLogos, addUniLogo, delUniLogo, suggestAliases, ensureAliases, terms, termRe, cleanTitle, cleanFile, cleanOffice, cleanPdf, pdfFromJpegs, hasPoppler };
