'use strict';
// v2.35 professional, branded PDFs (lecture summaries + collections) rendered from HTML by headless Chromium:
// real Arabic shaping (Egyptian notes like «أهم النقط» / «ركزوا على دي»), colours, cards, tables.
// Falls back to the plain built-in PDF writer (pdfdoc.js) when Chromium is not installed.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { execFile } = require('node:child_process');

const THEMES = { navy: ['#14284b', '#c9a227'], blue: ['#1d4ed8', '#f26b5b'], coral: ['#1d4ed8', '#f26b5b'], green: ['#0f5e46', '#d6a737'], purple: ['#3b2a6b', '#e0a83b'], teal: ['#0e5a63', '#f0a13a'], red: ['#1d1d1f', '#d9342b'] };
let BIN;
function chrome() {
  if (BIN !== undefined) return BIN;
  const c = [process.env.CHROME_BIN, '/usr/bin/chromium-browser', '/usr/bin/chromium', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].filter(Boolean);
  BIN = c.find(p => { try { fs.accessSync(p, fs.constants.X_OK); return true; } catch { return false; } }) || null;
  return BIN;
}
const available = () => process.env.HTMLPDF_OFF !== '1' && !!chrome();
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ar = s => /[؀-ۿ]/.test(String(s || ''));
const t = s => `<span dir="${ar(s) ? 'rtl' : 'ltr'}">${esc(s)}</span>`; // keeps mixed Arabic/English lines in the right order

function render(html) {
  return new Promise((resolve, reject) => {
    const bin = chrome(); if (!bin) return reject(new Error('no chromium'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vmpdf-')), src = path.join(dir, 'doc.html'), out = path.join(dir, 'doc.pdf');
    fs.writeFileSync(src, html);
    execFile(bin, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-first-run', '--disable-extensions', '--hide-scrollbars', '--no-pdf-header-footer', '--run-all-compositor-stages-before-draw', '--virtual-time-budget=4000', `--user-data-dir=${path.join(dir, 'prof')}`, `--print-to-pdf=${out}`, 'file://' + src], { timeout: 60000 }, err => {
      let buf = null; try { buf = fs.readFileSync(out); } catch { /* no output */ }
      fs.rmSync(dir, { recursive: true, force: true });
      if (buf && buf.length > 500) resolve(buf); else reject(err || new Error('PDF render failed'));
    });
  });
}

const FONTS = `'Noto Kufi Arabic','Noto Sans Arabic','Cairo','Tajawal','Segoe UI','DejaVu Sans',Arial,sans-serif`;
// v2.39 per-academy file identity: logo (data URI), Telegram contact, a religious line that changes per file, and a style
const VERSES = ['«وَقُل رَّبِّ زِدْنِي عِلْمًا» · طه 114', '«يَرْفَعِ اللَّهُ الَّذِينَ آمَنُوا مِنكُمْ وَالَّذِينَ أُوتُوا الْعِلْمَ دَرَجَاتٍ» · المجادلة 11', '«فَإِنَّ مَعَ الْعُسْرِ يُسْرًا» · الشرح 5', '«وَمَا تَوْفِيقِي إِلَّا بِاللَّهِ» · هود 88', '«إِنَّ اللَّهَ لَا يُضِيعُ أَجْرَ الْمُحْسِنِينَ» · التوبة 120', '«وَمَن يَتَوَكَّلْ عَلَى اللَّهِ فَهُوَ حَسْبُهُ» · الطلاق 3', '«اقْرَأْ بِاسْمِ رَبِّكَ الَّذِي خَلَقَ» · العلق 1', '«وَعَلَّمَكَ مَا لَمْ تَكُن تَعْلَمُ» · النساء 113', '«ومن سلك طريقًا يلتمس فيه علمًا سهّل الله له به طريقًا إلى الجنة» · رواه مسلم', '«إن الله يحب إذا عمل أحدكم عملًا أن يتقنه» · رواه البيهقي وحسّنه الألباني', '«اللهم انفعني بما علمتني، وعلمني ما ينفعني، وزدني علمًا» · رواه الترمذي وابن ماجه', '«احرص على ما ينفعك واستعن بالله ولا تعجز» · رواه مسلم'];
const verseFor = seed => VERSES[[...String(seed || Date.now())].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % VERSES.length];
const STYLE_CSS = {
  classic: '',
  calm: `body{background:#fbf8f3}.bg{background:linear-gradient(180deg,#fbf8f3,#f6f1e8)}.strip{height:3mm}.hero{background:#fffdf9!important;color:#2b2a28;border:1px solid #e9dfcf;box-shadow:0 1mm 4mm rgba(80,60,20,.06)}.hero:before,.hero:after{display:none}.hero .brand{color:#7a6a52}.hero h1{color:#2f3b52}.chip{background:#f3ece0!important;border-color:#e6dac6!important;color:#5c5140}.intro{background:#f7f1e6!important;color:#4a4236}.sec{border-top:none!important;border-right:1.2mm solid var(--acc);box-shadow:none;border:1px solid #efe6d8}.num{background:#f3ece0!important;color:#2f3b52!important}.sec h3{color:#2f3b52}.hy{background:#fffaf0}table.t th{background:#2f3b52}`,
  minimal: `body{background:#fff}.bg{background:#fff}.strip{height:1.2mm}.strip:after{display:none}.hero{background:#fff!important;color:#111;border-bottom:2px solid var(--main);border-radius:0;padding:6mm 0 5mm}.hero:before,.hero:after{display:none}.hero .brand{color:#555}.hero h1{color:var(--main);font-size:24pt;letter-spacing:-.01em}.chip{background:#f2f4f7!important;border:none!important;color:#333}.intro{background:none!important;color:#333;padding:0}.sec{box-shadow:none;border:none!important;border-top:1px solid #e3e6ea!important;border-radius:0;padding:5mm 0}.num{background:none!important;color:var(--main)!important;border:1.5px solid var(--main)}.hy,.focus{border-radius:6px}.qs{border-style:solid;border-color:#e3e6ea}`,
  paper: `.bg{background:#faf7f1}.strip{height:1.2mm;background:#8a9a7b}.strip:after{display:none}body{color:#2f3437;background:#faf7f1}
.hero{background:#fff!important;color:#2f3437;border:1px solid #e6e1d6;border-radius:12px;box-shadow:none}.hero:before,.hero:after{display:none}.hero .brand{color:#3e4a3d}.hero h1{color:#3e4a3d;font-weight:700}.kind{background:#eef0e6!important;color:#3e4a3d!important;font-weight:600}
.chip{background:#eef0e6!important;border:none!important;color:#3e4a3d}.intro{background:#faf7f1!important;color:#2f3437;border-radius:8px}.verse{color:#7b8591}
.box{border-radius:12px}.hy{background:#fff;border:1px solid #e6e1d6;border-right:1.2mm solid #d8b46a}.hy h2{color:#3e4a3d}.focus{background:#fff;border:1px solid #e6e1d6;border-right:1.2mm solid #c9867a}.focus h2{color:#9a5146}
.sec{border:1px solid #e6e1d6!important;border-top:1px solid #e6e1d6!important;border-radius:12px;box-shadow:none;background:#fff}.sec h3{color:#3e4a3d;font-weight:700}.num{background:#eef0e6!important;color:#3e4a3d!important;font-weight:700}.sec .ul li:before{background:#8a9a7b;width:1.6mm;height:1.6mm;top:2.4mm}.ul li:before{background:#8a9a7b}.rtl li:before{background:#c9867a}
.eye{background:#faf7f1;border-right:1mm solid #d8b46a;border-radius:6px;color:#2f3437;font-weight:500}table.t{border:1px solid #e6e1d6;border-radius:8px}table.t th{background:#eef0e6;color:#3e4a3d}table.t td:first-child{color:#3e4a3d}table.t tr:nth-child(even) td{background:#faf7f1}
.slide{box-shadow:none!important;border:1px solid #e6e1d6}.qs{border:1px solid #e6e1d6;background:#fff;border-radius:12px}.qs h2{color:#3e4a3d}.opt{border:1px solid #e6e1d6;background:#fff;border-radius:6px}.opt b{color:#8a9a7b}.key{background:#faf7f1}.qcard{box-shadow:none;border:1px solid #e6e1d6}.n{background:#eef0e6;color:#3e4a3d}.subj span{background:#eef0e6;color:#3e4a3d}
.foot{background:#fff;border-top:1px solid #e6e1d6;color:#8a929c}.foot b{color:#3e4a3d}`,
  serene: `.bg{background:#f4f7fa}.strip{height:1.2mm;background:#5b86a8}.strip:after{display:none}body{color:#29323b;background:#f4f7fa}
.hero{background:#fff!important;color:#29323b;border:1px solid #dde5ec;border-radius:12px;box-shadow:none}.hero:before,.hero:after{display:none}.hero .brand{color:#2f5675}.hero h1{color:#2f5675;font-weight:700}.kind{background:#e8f0f6!important;color:#2f5675!important;font-weight:600}
.chip{background:#e8f0f6!important;border:none!important;color:#2f5675}.intro{background:#f4f7fa!important;color:#29323b;border-radius:8px}.verse{color:#7b8591}
.box{border-radius:12px}.hy{background:#fff;border:1px solid #dde5ec;border-right:1.2mm solid #e2b66b}.hy h2{color:#2f5675}.focus{background:#fff;border:1px solid #dde5ec;border-right:1.2mm solid #c9867a}.focus h2{color:#9a5146}
.sec{border:1px solid #dde5ec!important;border-top:1px solid #dde5ec!important;border-radius:12px;box-shadow:none;background:#fff}.sec h3{color:#2f5675;font-weight:700}.num{background:#e8f0f6!important;color:#2f5675!important;font-weight:700}.sec .ul li:before{background:#5b86a8;width:1.6mm;height:1.6mm;top:2.4mm}.ul li:before{background:#5b86a8}.rtl li:before{background:#c9867a}
.eye{background:#f4f7fa;border-right:1mm solid #e2b66b;border-radius:6px;color:#29323b;font-weight:500}table.t{border:1px solid #dde5ec;border-radius:8px}table.t th{background:#e8f0f6;color:#2f5675}table.t td:first-child{color:#2f5675}table.t tr:nth-child(even) td{background:#f4f7fa}
.slide{box-shadow:none!important;border:1px solid #dde5ec}.qs{border:1px solid #dde5ec;background:#fff;border-radius:12px}.qs h2{color:#2f5675}.opt{border:1px solid #dde5ec;background:#fff;border-radius:6px}.opt b{color:#5b86a8}.key{background:#f4f7fa}.qcard{box-shadow:none;border:1px solid #dde5ec}.n{background:#e8f0f6;color:#2f5675}.subj span{background:#e8f0f6;color:#2f5675}
.foot{background:#fff;border-top:1px solid #dde5ec;color:#8a929c}.foot b{color:#2f5675}
.pair{gap:7mm;margin:7mm 0}.pair .sec{border:none!important;background:transparent;padding:1mm 0}.pair .sec h3{font-size:12.5pt;margin-bottom:2mm}.pair .num{min-width:6.5mm;height:6.5mm;font-size:9pt}
.eye{background:transparent;border-right:.8mm solid #e2b66b;border-radius:0;padding:.5mm 3mm;margin-top:2.5mm;font-weight:500;color:#4a5560}.sec .ul li{margin:1.6mm 0}.slide .tag{background:transparent;color:#9aa6b2;font-weight:500}
.hy,.focus{border:none;border-right:1mm solid #e2b66b;background:#fff}.focus{border-right-color:#c9867a}.chip{font-size:8pt}`,
  sage: `.bg{background:#f6f8f5}.strip{height:1.2mm;background:#6f9480}.strip:after{display:none}body{color:#2c3330;background:#f6f8f5}
.hero{background:#fff!important;color:#2c3330;border:1px solid #dbe4dd;border-radius:12px;box-shadow:none}.hero:before,.hero:after{display:none}.hero .brand{color:#355446}.hero h1{color:#355446;font-weight:700}.kind{background:#e7efe9!important;color:#355446!important;font-weight:600}
.chip{background:#e7efe9!important;border:none!important;color:#355446}.intro{background:#f6f8f5!important;color:#2c3330;border-radius:8px}.verse{color:#7b8591}
.box{border-radius:12px}.hy{background:#fff;border:1px solid #dbe4dd;border-right:1.2mm solid #d9a86c}.hy h2{color:#355446}.focus{background:#fff;border:1px solid #dbe4dd;border-right:1.2mm solid #c9867a}.focus h2{color:#9a5146}
.sec{border:1px solid #dbe4dd!important;border-top:1px solid #dbe4dd!important;border-radius:12px;box-shadow:none;background:#fff}.sec h3{color:#355446;font-weight:700}.num{background:#e7efe9!important;color:#355446!important;font-weight:700}.sec .ul li:before{background:#6f9480;width:1.6mm;height:1.6mm;top:2.4mm}.ul li:before{background:#6f9480}.rtl li:before{background:#c9867a}
.eye{background:#f6f8f5;border-right:1mm solid #d9a86c;border-radius:6px;color:#2c3330;font-weight:500}table.t{border:1px solid #dbe4dd;border-radius:8px}table.t th{background:#e7efe9;color:#355446}table.t td:first-child{color:#355446}table.t tr:nth-child(even) td{background:#f6f8f5}
.slide{box-shadow:none!important;border:1px solid #dbe4dd}.qs{border:1px solid #dbe4dd;background:#fff;border-radius:12px}.qs h2{color:#355446}.opt{border:1px solid #dbe4dd;background:#fff;border-radius:6px}.opt b{color:#6f9480}.key{background:#f6f8f5}.qcard{box-shadow:none;border:1px solid #dbe4dd}.n{background:#e7efe9;color:#355446}.subj span{background:#e7efe9;color:#355446}
.foot{background:#fff;border-top:1px solid #dbe4dd;color:#8a929c}.foot b{color:#355446}`,
  breeze: `body{background:#f7fbfa;color:#2c3a3a}.bg{background:radial-gradient(circle at 92% 6%,#dff3ee 0,transparent 30%),radial-gradient(circle at 6% 40%,#e7f1fb 0,transparent 32%),radial-gradient(circle at 88% 88%,#fdf0e6 0,transparent 30%),#f7fbfa}.strip{height:2mm;background:linear-gradient(90deg,#8fd3c1,#9cc7ee,#f5c6a5)}.strip:after{display:none}
.hero{background:linear-gradient(135deg,#e6f6f1,#eaf3fc 60%,#fdf3ea)!important;color:#2c3a3a;border:none;border-radius:26px;box-shadow:0 1.5mm 5mm rgba(80,140,130,.10)}.hero:before{background:#ffffff;opacity:.55;width:44mm;height:44mm;right:-10mm;top:-16mm}.hero:after{border-color:#8fd3c1;opacity:.25}.hero .brand{color:#4f6f6a}.hero h1{color:#24544c}.kind{background:#ffffff!important;color:#3a7c70!important;box-shadow:0 .5mm 1.5mm rgba(0,0,0,.05)}
.chip{background:#ffffff!important;border:none!important;color:#3a7c70;box-shadow:0 .4mm 1.2mm rgba(0,0,0,.05)}.intro{background:rgba(255,255,255,.7)!important;color:#3b4b4a;border-radius:14px}.verse{color:#4f6f6a}
.box{border-radius:22px}.hy{background:#fff8ec;border:none;box-shadow:0 .6mm 2mm rgba(214,160,90,.12)}.hy h2{color:#b07b2c}.focus{background:#fdeff2;border:none}.focus h2{color:#c0506a}
.sec{border:none!important;border-radius:22px;box-shadow:0 .8mm 3mm rgba(60,120,110,.08);padding:5.5mm 6.5mm}.sec:nth-of-type(4n+1){background:#ffffff}.sec:nth-of-type(4n+2){background:#fbfdff}.sec:nth-of-type(4n+3){background:#fffdfa}.sec h3{color:#24544c}.num{background:#dff3ee!important;color:#2f7d6e!important}.sec .ul li:before{background:#8fd3c1}
.eye{background:#eef8f5;border-right:none;border-radius:14px;color:#2f5f57}table.t{border:none;border-radius:14px;box-shadow:0 .4mm 1.5mm rgba(0,0,0,.05)}table.t th{background:#dff3ee;color:#24544c}table.t td:first-child{color:#2f7d6e}table.t tr:nth-child(even) td{background:#f6fbfa}
.qs{border:none;background:#f4f8ff;border-radius:22px}.qs h2{color:#3b6ea8}.opt{border:none;background:#ffffff;border-radius:12px;box-shadow:0 .3mm 1mm rgba(0,0,0,.05)}.opt b{color:#3b6ea8}.key{background:#ffffff;border-radius:12px}
.foot{background:rgba(255,255,255,.9);border-top:none;color:#6f8a86}.foot b{color:#2f7d6e}`,
  sunny: `body{background:#fffaf5;color:#3a3340}.bg{background:radial-gradient(circle at 90% 8%,#ffe9d6 0,transparent 30%),radial-gradient(circle at 8% 35%,#efe8ff 0,transparent 30%),radial-gradient(circle at 85% 85%,#e5f6ff 0,transparent 30%),#fffaf5}.strip{height:2mm;background:linear-gradient(90deg,#ffb38a,#c9b6ff,#8fd0ff)}.strip:after{display:none}
.hero{background:linear-gradient(135deg,#fff1e6,#f3edff 60%,#e9f6ff)!important;color:#3a3340;border:none;border-radius:28px;box-shadow:0 1.5mm 5mm rgba(160,120,200,.12)}.hero:before{background:#ffd8bf;opacity:.5;width:36mm;height:36mm;right:-8mm;top:-12mm}.hero:after{border-color:#c9b6ff;opacity:.35}.hero .brand{color:#6b5a7a}.hero h1{color:#4a3a6a}.kind{background:#ffffff!important;color:#7a5ab8!important}
.chip{background:#ffffff!important;border:none!important;color:#7a5ab8}.intro{background:rgba(255,255,255,.75)!important;border-radius:16px;color:#4a4256}
.box{border-radius:24px}.hy{background:#fff4e8;border:none}.hy h2{color:#d0783c}.focus{background:#fff0f5;border:none}.focus h2{color:#cc4f7f}
.sec{border:none!important;border-radius:24px;box-shadow:0 .8mm 3mm rgba(140,110,190,.09)}.sec h3{color:#4a3a6a}.num{background:linear-gradient(135deg,#ffd2b8,#e3d6ff)!important;color:#4a3a6a!important}.sec .ul li:before{background:#c9b6ff}
.eye{background:#f6f1ff;border-right:none;border-radius:16px;color:#4a3a6a}table.t{border:none;border-radius:16px}table.t th{background:#efe8ff;color:#4a3a6a}table.t td:first-child{color:#7a5ab8}table.t tr:nth-child(even) td{background:#fbf9ff}
.qs{border:none;background:#eef8ff;border-radius:24px}.qs h2{color:#2f78b5}.opt{border:none;background:#fff;border-radius:14px;box-shadow:0 .3mm 1mm rgba(0,0,0,.05)}.opt b{color:#2f78b5}
.foot{background:rgba(255,255,255,.9);border-top:none;color:#8a7f96}.foot b{color:#7a5ab8}`,
  playful: `.bg{background:radial-gradient(circle at 10% 10%,#fff3d6 0,transparent 35%),radial-gradient(circle at 90% 30%,#e6f0ff 0,transparent 35%),radial-gradient(circle at 30% 90%,#ffe9f0 0,transparent 35%),#f7f9fc}.hero{background:linear-gradient(120deg,var(--main),#6d5dfc 70%,#ff7aa2)!important;border-radius:22px}.sec{border-radius:20px;border-top:none!important;border-left:2mm solid var(--acc)}.sec:nth-of-type(3n+1){border-left-color:#6d5dfc}.sec:nth-of-type(3n+2){border-left-color:#ff7aa2}.num{background:linear-gradient(135deg,var(--acc),#ff7aa2)!important;color:#1c2433!important}.hy{border-radius:20px;border-style:dashed}.focus{border-radius:20px}.opt{border-radius:12px}`
};
function shell({ brand, theme, kind, kindAr, title, chips = [], intro, body, logo, contact, style, seed, landscape, clean }) {
  if (clean) { brand = ''; logo = null; contact = null; }
  const [main, acc] = THEMES[theme] || THEMES.navy; const verse = verseFor(seed || title), st = STYLE_CSS[style] != null ? style : 'classic';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@page{size:A4${landscape ? ' landscape' : ''};margin:0}
:root{--main:${main};--acc:${acc}}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;padding:0}
body{font-family:${FONTS};color:#1c2433;font-size:10.6pt;line-height:1.55}
.bg{position:fixed;inset:0;background:linear-gradient(180deg,#f3f6fb 0%,#eef2f8 100%);z-index:-2}
.strip{position:fixed;top:0;left:0;right:0;height:7mm;background:${main};z-index:-1}
.strip:after{content:"";position:absolute;left:0;right:0;bottom:-1.2mm;height:1.2mm;background:${acc}}
.foot{position:fixed;bottom:0;left:0;right:0;height:10mm;display:flex;align-items:center;justify-content:space-between;padding:0 14mm;font-size:8pt;color:#6b7686;border-top:1px solid #dde3ec;background:#fff}
.foot b{color:${main}}
table.page{width:100%;border-collapse:collapse}
table.page>thead td{height:13mm} table.page>tfoot td{height:15mm}
table.page>tbody>tr>td{padding:0 13mm}
.hero{background:linear-gradient(135deg,${main} 0%,${main} 60%,${shade(main, 28)} 100%);color:#fff;border-radius:16px;padding:9mm 9mm 8mm;position:relative;overflow:hidden;margin-top:-6mm}
.hero:before{content:"";position:absolute;width:70mm;height:70mm;border-radius:50%;background:${acc};opacity:.16;right:-18mm;top:-30mm}
.hero:after{content:"";position:absolute;width:40mm;height:40mm;border-radius:50%;border:5mm solid #fff;opacity:.07;left:-12mm;bottom:-18mm}
.brand{display:flex;justify-content:space-between;align-items:center;font-size:9pt;letter-spacing:.08em;text-transform:uppercase;opacity:.9}
.brand b{font-size:12.5pt;letter-spacing:.02em;text-transform:none}
.kind{background:${acc};color:#1c2433;border-radius:20px;padding:1mm 3.5mm;font-weight:700;font-size:8.5pt;letter-spacing:0;text-transform:none}
h1{font-size:21pt;line-height:1.2;margin:5mm 0 3mm;font-weight:800;direction:ltr;text-align:left}
.chips{display:flex;gap:2mm;flex-wrap:wrap}.chip{background:rgba(255,255,255,.15);border:1px solid rgba(255,255,255,.25);border-radius:20px;padding:.7mm 3mm;font-size:8.5pt}
.intro{margin-top:4mm;background:rgba(255,255,255,.12);border-radius:10px;padding:2.5mm 4mm;direction:rtl;text-align:right;font-size:10.5pt}
.box{border-radius:14px;padding:5mm 6mm;margin:6mm 0;break-inside:avoid}
.box h2{margin:0 0 3mm;font-size:13pt;direction:rtl;text-align:right;display:flex;align-items:center;gap:2mm;justify-content:flex-start}
.hy{background:#fff8e6;border:1.5px solid ${acc}}
.hy h2{color:#8a5a00}
.focus{background:#fff0f0;border:1.5px solid #f2b8b8}.focus h2{color:#b42318}
.ul{margin:0;padding:0;list-style:none;direction:ltr;text-align:left}
.ul li{position:relative;padding-left:6mm;margin:1.3mm 0}
.ul li:before{content:"";position:absolute;left:1mm;top:2.1mm;width:2.2mm;height:2.2mm;border-radius:50%;background:${acc}}
.rtl{direction:rtl;text-align:right}.rtl li{padding-left:0;padding-right:6mm}.rtl li:before{left:auto;right:1mm;background:#e04646}
.sec{background:#fff;border-radius:14px;padding:5mm 6mm 4mm;margin:5mm 0;box-shadow:0 .6mm 2mm rgba(20,40,75,.08);border-top:1.6mm solid ${main}}
.sec h3{direction:ltr;text-align:left;margin:0 0 2.5mm;font-size:13.5pt;color:${main};display:flex;align-items:center;gap:3mm}
.num{display:inline-flex;align-items:center;justify-content:center;min-width:7.5mm;height:7.5mm;border-radius:50%;background:${main};color:#fff;font-size:10pt;font-weight:800}
.sec p{direction:ltr;text-align:left;margin:0 0 2mm}
.sec .ul li:before{background:${main}}
.eye{direction:rtl;text-align:right;background:${tint(acc)};border-right:1.4mm solid ${acc};border-radius:8px;padding:2.2mm 4mm;margin-top:3mm;font-weight:600}
table.t{width:100%;border-collapse:separate;border-spacing:0;margin:3mm 0;direction:ltr;font-size:9.6pt;border-radius:10px;overflow:hidden;border:1px solid #dbe2ec}
table.t th{background:${main};color:#fff;text-align:left;padding:2mm 3mm;font-weight:700}
table.t td{padding:1.8mm 3mm;border-top:1px solid #e6ebf2;vertical-align:top}
table.t tr:nth-child(even) td{background:#f5f8fc}
table.t td:first-child{font-weight:700;color:${main}}
.qs{background:#fff;border-radius:14px;padding:5mm 6mm;margin:5mm 0;border:1.5px dashed ${main}55}
.qs h2{color:${main}}
.q{direction:ltr;text-align:left;margin:0 0 4mm;break-inside:avoid}
.q .qt{font-weight:700;margin-bottom:1.5mm}
.opts{display:grid;grid-template-columns:1fr 1fr;gap:1.2mm 4mm}
.opt{border:1px solid #dbe2ec;border-radius:8px;padding:1.2mm 2.5mm;background:#fbfcfe}
.opt b{color:${main};margin-right:1.5mm}
.opt.ok{background:#e7f7ee;border-color:#4fb37a}.opt.ok b{color:#1f7a45}
.star{display:inline-block;background:#fff3cd;color:#8a5a00;border:1px solid #f0c75e;border-radius:20px;padding:0 2.5mm;font-size:8pt;margin-left:2mm}
.key{direction:ltr;text-align:left;font-size:9.5pt;color:#3b4656;background:#eef2f8;border-radius:10px;padding:2.5mm 4mm;margin-top:2mm}
.subj{display:flex;align-items:center;gap:3mm;margin:7mm 0 3mm;direction:ltr}
.subj span{background:${main};color:#fff;border-radius:10px;padding:1.5mm 4mm;font-weight:800;font-size:12pt}
.subj i{flex:1;height:1px;background:#cfd8e5}
.qcard{background:#fff;border-radius:12px;padding:3.5mm 5mm;margin:3mm 0;box-shadow:0 .4mm 1.5mm rgba(20,40,75,.07);break-inside:avoid}
.qcard.st{border:1.5px solid #f0c75e}
.n{display:inline-flex;align-items:center;justify-content:center;min-width:6mm;height:6mm;border-radius:6px;background:${tint(main)};color:${main};font-weight:800;font-size:9pt;margin-right:2mm}
${STYLE_CSS[st]}
.verse{direction:rtl;text-align:center;font-size:10pt;margin:2mm 0 0;opacity:.95}
.slide{margin:0 0 4mm;border-radius:14px;overflow:hidden;background:#fff;box-shadow:0 .6mm 2.4mm rgba(20,40,75,.12);break-inside:avoid;position:relative}
.slide img{display:block;width:100%;max-height:105mm;object-fit:contain;background:#fff}
.slide .tag{position:absolute;bottom:2mm;right:2mm;background:rgba(255,255,255,.92);color:#3b4656;border-radius:20px;padding:.4mm 2.6mm;font-size:7.5pt;font-weight:700;direction:ltr}
.slides2{display:grid;grid-template-columns:1fr 1fr;gap:3mm;margin:0 0 4mm}.slides2 .slide{margin:0}.slides2 .slide img{max-height:62mm}
.sec.hasimg{break-inside:auto}
.pair{display:grid;grid-template-columns:1.3fr 1fr;gap:5mm;align-items:start;break-inside:avoid;margin:5mm 0}
.pair .slide{margin:0}.pair .slide img{max-height:165mm}.pair .sec{margin:0;padding:4mm 5mm}.pair .sec h3{font-size:12pt}.pair .sec{font-size:9.8pt}
.cases .case{background:#fff;border-radius:14px;padding:4mm 5mm;margin:3mm 0;break-inside:avoid;direction:ltr;text-align:left}
.ans{direction:ltr;text-align:left;font-size:9.4pt}.ans div{margin:1.2mm 0}.qcols{columns:2;column-gap:7mm}.lvl{column-span:all;direction:ltr;text-align:left;font-size:9pt;font-weight:700;color:#6b7a90;letter-spacing:.04em;text-transform:uppercase;border-bottom:1px solid #dfe6ef;margin:3mm 0 2mm;padding-bottom:1mm}.qcols .q{break-inside:avoid}.keep{break-inside:avoid}.qs{break-inside:avoid}
.wm{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;z-index:50;pointer-events:none}.wm img{width:${landscape ? 120 : 130}mm;max-height:120mm;object-fit:contain;opacity:.045;transform:rotate(-18deg)}
</style></head><body><div class="bg"></div><div class="strip"></div>${logo ? `<div class="wm"><img src="${logo}"></div>` : ''}
<div class="foot"><span style="display:flex;align-items:center;gap:2mm">${logo ? `<img src="${logo}" style="height:7mm;max-width:20mm;object-fit:contain">` : ''}${brand ? `<b>${esc(brand)}</b> · ` : ''}${esc(kind)}</span><span dir="ltr">${contact ? `✈️ Telegram: ${esc(contact)}` : esc(kindAr || '')}</span></div>
<table class="page"><thead><tr><td></td></tr></thead><tfoot><tr><td></td></tr></tfoot><tbody><tr><td>
<div class="hero"><div class="brand"><span style="display:flex;align-items:center;gap:3mm">${logo ? `<img src="${logo}" style="height:24mm;max-width:62mm;object-fit:contain;border-radius:3mm;background:#fff;padding:1.5mm">` : ''}<b style="font-size:14pt">${esc(brand)}</b></span><span class="kind">${esc(kind)}</span></div>
<h1>${esc(title)}</h1>${chips.length ? `<div class="chips">${chips.map(c => `<span class="chip">${t(c)}</span>`).join('')}</div>` : ''}
${intro ? `<div class="intro">${esc(intro)}</div>` : ''}<div class="verse">🤍 ${esc(verse)}</div>${contact && !clean ? `<div class="verse" style="font-size:9pt;opacity:.85">للتواصل على تليجرام: <span dir="ltr">${esc(contact)}</span></div>` : ''}</div>
${body}
</td></tr></tbody></table></body></html>`;
}
function shade(hex, amt) { const n = parseInt(hex.slice(1), 16), c = s => Math.min(255, Math.max(0, ((n >> s) & 255) + amt)); return '#' + [16, 8, 0].map(s => c(s).toString(16).padStart(2, '0')).join(''); }
function tint(hex) { const n = parseInt(hex.slice(1), 16), c = s => Math.round(((n >> s) & 255) * 0.14 + 255 * 0.86); return '#' + [16, 8, 0].map(s => c(s).toString(16).padStart(2, '0')).join(''); }
const L8 = 'ABCDEFGH';
const ul = (xs, cls = '') => `<ul class="ul ${cls}">${xs.map(x => `<li>${t(x)}</li>`).join('')}</ul>`;
const table = tb => `<table class="t"><tr>${tb.head.map(h => `<th>${t(h)}</th>`).join('')}</tr>${(tb.rows || []).map(r => `<tr>${r.map(c => `<td>${t(c)}</td>`).join('')}</tr>`).join('')}</table>`;

// lecture summary JSON (see autocoord.summarize) → HTML
function summaryHtml(j, meta) {
  const parts = [];
  if ((j.high_yield || []).length) parts.push(`<div class="box hy"><h2>🔥 أهم النقط في المحاضرة</h2>${ul(j.high_yield)}</div>`);
  const slideImg = (s) => { const xs = (s.slides || []).filter(x => x && x.img); if (!xs.length) return ''; const one = x => `<div class="slide"><img src="${x.img}">${x.n ? `<span class="tag">Slide ${esc(String(x.n))}</span>` : ''}</div>`; return xs.length === 1 ? one(xs[0]) : `<div class="slides2">${xs.map(one).join('')}</div>`; };
  (j.sections || []).forEach((s, i) => parts.push(`<div class="sec${(s.slides || []).length ? ' hasimg' : ''}"><div class="keep">${slideImg(s)}<h3><span class="num">${i + 1}</span>${t(s.heading || '')}</h3></div>${s.text ? `<p>${t(s.text)}</p>` : ''}${(s.points || []).length ? ul(s.points) : ''}${s.table && (s.table.head || []).length ? table(s.table) : ''}${s.focus_ar ? `<div class="eye">👀 ${esc(s.focus_ar)}</div>` : ''}</div>`));
  if ((j.focus_ar || []).length) parts.push(`<div class="box focus"><h2>⚠️ ركّز جيدًا على هذه النقاط</h2>${ul(j.focus_ar, 'rtl')}</div>`);
  if ((j.mnemonics || []).length) parts.push(`<div class="box hy" style="background:#eef7ff;border-color:#9cc3ee"><h2 style="color:#1d4f8a">💡 عشان تحفظها بسهولة</h2>${ul(j.mnemonics)}</div>`);
  if ((j.mcqs || []).length) parts.push(`<div class="qs"><h2 class="rtl" style="margin:0 0 4mm">📝 اختبر نفسك</h2>${j.mcqs.map((q, i) => `<div class="q"><div class="qt"><span class="n">${i + 1}</span>${t(q.q)}</div><div class="opts">${(q.options || []).map((o, k) => `<div class="opt"><b>${L8[k]}</b>${t(o)}</div>`).join('')}</div></div>`).join('')}<div class="key"><b>Answers:</b> ${j.mcqs.map((q, i) => `${i + 1}-${esc(q.answer || '?')}`).join(' · ')}</div></div>`);
  return shell({ ...meta, kind: 'Lecture Summary', kindAr: 'ملخص المذاكرة · من المحاضرة نفسها', intro: j.intro_ar, body: parts.join('') });
}
// lecture book: every slide on the left, its explanation on the right, then MCQs + cases + answers. meta.clean → no brand/logo (doctor copy)
// v2.39.1 «human» look: no emoji, plain headings, slide number as a small caption, a tutor's margin note, highlighter on numbers
const HUMAN_CSS = `<style>
.hero{background:transparent!important;border:none!important;box-shadow:none!important;padding:2mm 0 4mm!important;border-bottom:1.5px solid #cfd8e3!important;border-radius:0!important}
.hero:before,.hero:after{display:none!important}.kind{background:transparent!important;padding:0!important;font-weight:600;letter-spacing:.04em}
.chip{background:transparent!important;border:1px solid #cfd8e3!important;font-weight:500}
h2{font-weight:700;letter-spacing:.01em}.box h2{font-size:12.5pt;border-bottom:1px solid #dfe6ee;padding-bottom:1.5mm;margin-bottom:2.5mm}
.hy,.focus{border:none!important;border-right:none!important;background:transparent!important;box-shadow:none!important;padding:2mm 0!important}
.pair{margin:3.5mm 0;gap:7mm}.pair .slide img{max-height:80mm!important}.pair.solo{grid-template-columns:1fr}.pair.solo .slide{max-width:62%;margin:0 auto}
.slide{border:1px solid #d5dde6!important;border-radius:4px!important;box-shadow:none!important}.slide .tag{display:none}
.cap{font-size:7.8pt;color:#8a95a3;margin-top:1mm;direction:ltr;text-align:left}
.pair .sec{padding:0!important}.sec h3{font-size:12pt!important;margin:0 0 1.5mm!important;border-bottom:none}
.sec p{margin:0 0 1.8mm;line-height:1.55}.sec .ul{margin-top:1mm}
.sec .ul li:before{width:1.3mm!important;height:1.3mm!important;border-radius:50%;top:2.5mm!important}
.eye{background:transparent!important;border:none!important;border-right:none!important;padding:0!important;margin-top:2.5mm!important;font-family:'Noto Naskh Arabic','Noto Sans Arabic',serif;font-size:10.4pt;color:#1f4f8a!important;font-weight:500}
.eye:before{content:'';display:inline-block;width:6mm;height:0;border-top:1.4px solid #1f4f8a;vertical-align:middle;margin-left:2mm;opacity:.6}
mark{background:linear-gradient(transparent 52%,#fff0a3 52%,#fff0a3 92%,transparent 92%);color:inherit;padding:0 .4mm}
.qs{background:transparent!important;border:none!important;padding:0!important}.opt{border:none!important;box-shadow:none!important;background:transparent!important;padding:.4mm 0!important}
.q .n{background:transparent!important;color:inherit!important;font-weight:700;min-width:auto!important;padding:0 1.5mm 0 0}
table.t{border:1px solid #d5dde6!important;box-shadow:none!important;border-radius:3px!important}table.t th{background:#f1f4f8!important}
.cases .case{border:none!important;border-top:1px solid #e3e8ee!important;border-radius:0!important;background:transparent!important;padding:3mm 0!important}
</style>`;
// v2.46.16 the owner chose: A4 portrait, two slides under each other, full width and clear; questions the same size, big letters
const BOOK_CSS = `<style>
.blk{break-inside:avoid;margin:0 0 5mm}
.blk .slide{border:none!important;box-shadow:none!important;background:transparent!important;border-radius:0!important;margin:0 -9mm!important;overflow:visible;display:flex;justify-content:center}
.blk .slide img{width:auto;max-width:100%;max-height:122mm;object-fit:contain;border:1px solid #d5dde6;border-radius:3px;background:#fff}
.blk .slide .tag{display:none}.blk .cap{text-align:center;margin:.8mm 0 0}
.note{direction:ltr;text-align:left;font-size:10pt;line-height:1.5;margin:2mm 1mm 0}
.note h3{direction:ltr;text-align:left;font-size:11pt;margin:0 0 1mm;color:var(--main);display:flex;align-items:center;gap:2mm}
.note p{margin:0 0 1mm}.note .ul li{margin:.6mm 0}.note .eye{margin-top:1.5mm!important}.note table.t{font-size:9.4pt;margin:1.5mm 0}
.blk.ck{min-height:100mm;background:#fff;border:1px solid #e2c27a;border-radius:8px;padding:5mm 7mm;font-size:11pt;line-height:1.45}
.blk.ck h2{margin:0 0 4mm;font-size:14pt;color:#8a5a00;display:flex;gap:2mm;align-items:center}
.blk.ck .q{margin:0 0 3.5mm}.blk.ck .qt{margin-bottom:1.5mm}.blk.ck .opt{padding:.4mm 0}.blk.ck .opts{gap:.6mm 5mm}
.ckans{direction:ltr;text-align:left;margin-top:3mm;border-top:1px dashed #bbb;padding-top:2mm;font-size:9.8pt}.ckans div{margin:1mm 0}
.big{font-size:12.5pt;line-height:1.6}.big h2{font-size:16pt!important}.big .qcols{columns:1}.big .q{margin:0 0 6mm}.big .qt{margin-bottom:2mm}.big .opt{padding:1mm 0}.big .lvl{font-size:10.5pt}.big .ans{font-size:11.5pt}.big .ans div{margin:2mm 0}.big .case{font-size:12pt}
</style>`;
// numbers + units get a highlighter stroke, like a student would mark them
const hl = h => h.replace(/(^|[\s(>])((?:[≥≤<>]\s?)?\d+(?:[.,]\d+)?(?:\s?[–-]\s?\d+(?:[.,]\d+)?)?\s?(?:mg\/dL|mmol\/L|µmol\/L|umol\/L|mL\/kg\/h|cc\/kg\/h|mL\/min|mmHg|mm Hg|mg|%|h\b|hours|days|months|×\s?baseline|\/min))/g, '$1<mark>$2</mark>');
const th = s => hl(t(s)), ulh = (xs, cls = '') => `<ul class="ul ${cls}">${xs.map(x => `<li>${th(x)}</li>`).join('')}</ul>`;
// lecture book: every slide on the left, its explanation on the right, then MCQs + cases + answers. meta.clean → no brand/logo (doctor copy)
function bookHtml(j, meta) {
  const parts = [], H = meta.human !== false, T = H ? th : t, U = H ? ulh : ul;
  const L = H ? { hy: 'Must know', focus: 'ركّز على هذه النقاط', mcq: n => `Questions · ${n}`, cases: n => (n > 1 ? 'Cases' : 'Case'), ans: 'Answers' } : { hy: '🔥 أهم النقط في المحاضرة', focus: '⚠️ ركّز جيدًا على هذه النقاط', mcq: n => `📝 أسئلة MCQ · ${n} سؤال`, cases: n => `🩺 Case${n > 1 ? 's' : ''}`, ans: '✅ الإجابات' };
  if (H) parts.push(HUMAN_CSS + ''); parts.push(BOOK_CSS);
  if ((j.high_yield || []).length) parts.push(`<div class="box hy"><h2>${L.hy}</h2>${U(j.high_yield)}</div>`);
  // v2.46.16 A4 portrait: every slide full width (two under each other on a page), its short note right under it.
  //  «اختبر نفسك» = a block the size of a slide, after a whole topic only (never in the middle of the explanation): under the slide if there is room, else the next page
  const SL = j.slides || [], CK = (j.checks || []).map(c => ({ ...c })).sort((a, b) => a.after - b.after);
  const topic = s => String((s && s.heading) || '').toLowerCase().replace(/\(?\s*(cont(inued|\.|'d)?|contd)\s*\.?\)?/g, '').replace(/\b(part|pt)\s*\d+\b|\(\d+\)|\b\d+\s*\/\s*\d+\b|[-–:·|]+\s*\d+\s*$/g, '').replace(/[^a-z\u0600-\u06ff]+/g, ' ').trim();
  const idxOf = n => SL.findIndex(s => (s.n || 0) === n);
  for (const c of CK) { let i = idxOf(c.after); if (i < 0) continue; // the topic goes on to the next slide → the questions move to where it ends
    while (i + 1 < SL.length && topic(SL[i]) && topic(SL[i + 1]) === topic(SL[i])) i++; c.after = SL[i].n || i + 1; }
  CK.sort((a, b) => a.after - b.after);
  const ckHtml = c => `<div class="blk ck"><h2 ${H ? 'style="direction:ltr;text-align:left"' : ''}>${H ? 'Check yourself' : '✍️ اختبر نفسك'}${c.part ? ` · ${t(c.part)}` : ''}</h2>${c.mcqs.map((q, i) => `<div class="q"><div class="qt"><span class="n">${i + 1}${H ? '.' : ''}</span>${t(q.q)}</div><div class="opts">${(q.options || []).map((o, k) => `<div class="opt"><b>${L8[k]}${H ? '.' : ''}</b> ${t(o)}</div>`).join('')}</div></div>`).join('')}<div class="ans ckans">${c.mcqs.map((q, i) => `<div><b>${i + 1}. ${esc(q.answer || '?')}</b>${q.why ? ` ${H ? '·' : '—'} ${t(q.why)}` : ''}</div>`).join('')}</div></div>`;
  const ckUpTo = n => { while (CK.length && CK[0].after <= n) parts.push(ckHtml(CK.shift())); };
  SL.forEach((s, i) => { if (i) ckUpTo((SL[i].n || i + 1) - 1); const has = s.text || (s.points || []).length || (s.table && (s.table.head || []).length) || s.focus_ar;
    const img = `<div class="slide"><img src="${s.img}"><span class="tag">Slide ${s.n || i + 1}</span></div>`;
    const note = has ? `<div class="note">${s.heading ? `<h3>${H ? '' : `<span class="num">${i + 1}</span>`}${t(s.heading)}</h3>` : ''}${s.text ? `<p>${T(s.text)}</p>` : ''}${(s.points || []).length ? U(s.points) : ''}${s.table && (s.table.head || []).length ? table(s.table) : ''}${s.focus_ar ? `<div class="eye">${H ? '' : '👀 '}${esc(s.focus_ar)}</div>` : ''}</div>` : '';
    parts.push(`<div class="blk">${img}${H ? `<div class="cap">slide ${s.n || i + 1}</div>` : ''}${note}</div>`); });
  if (SL.length) ckUpTo(1e9);
  if (!(j.slides || []).length) (j.sections || []).forEach((s, i) => parts.push(`<div class="sec"><h3>${H ? '' : `<span class="num">${i + 1}</span>`}${t(s.heading || '')}</h3>${s.text ? `<p>${T(s.text)}</p>` : ''}${(s.points || []).length ? U(s.points) : ''}${s.table && (s.table.head || []).length ? table(s.table) : ''}${s.focus_ar ? `<div class="eye">${H ? '' : '👀 '}${esc(s.focus_ar)}</div>` : ''}</div>`));
  if ((j.focus_ar || []).length) parts.push(`<div class="box focus"><h2>${L.focus}</h2>${ul(j.focus_ar, 'rtl')}</div>`);
  const mcq = j.mcqs || [], cases = j.cases || [];
  const LV = { easy: 'Easy', medium: 'Medium', hard: 'Hard' }, lvlAt = i => (mcq[i].level && LV[mcq[i].level] && (i === 0 || mcq[i - 1].level !== mcq[i].level) ? `<div class="lvl">${LV[mcq[i].level]} · ${mcq.filter(x => x.level === mcq[i].level).length}</div>` : ''); // v2.40 questions graded easy → hard
  if (mcq.length) parts.push(`<div class="qs big" style="break-before:page;break-inside:auto"><h2 ${H ? 'style="margin:0 0 4mm;direction:ltr;text-align:left"' : 'class="rtl" style="margin:0 0 4mm"'}>${L.mcq(mcq.length)}</h2><div class="qcols">${mcq.map((q, i) => `${lvlAt(i)}<div class="q"><div class="qt"><span class="n">${i + 1}${H ? '.' : ''}</span>${t(q.q)}</div><div class="opts">${(q.options || []).map((o, k) => `<div class="opt"><b>${L8[k]}${H ? '.' : ''}</b> ${t(o)}</div>`).join('')}</div></div>`).join('')}</div></div>`);
  if (cases.length) parts.push(`<div class="box hy cases big"><h2 ${H ? 'style="direction:ltr;text-align:left"' : ''}>${L.cases(cases.length)}</h2>${cases.map((c, i) => `<div class="case"><b>Case ${i + 1}:</b> ${t(c.scenario)}<ol style="margin:2mm 0 0">${(c.questions || []).map(q => `<li>${t(q)}</li>`).join('')}</ol></div>`).join('')}</div>`);
  if (mcq.length || cases.length) parts.push(`<div class="box focus big" style="break-inside:auto"><h2 ${H ? 'style="direction:ltr;text-align:left"' : ''}>${L.ans}</h2><div class="ans">${mcq.map((q, i) => `<div><b>${i + 1}. ${esc(q.answer || '?')}</b>${q.why ? ` ${H ? '·' : '—'} ${t(q.why)}` : ''}</div>`).join('')}${cases.map((c, i) => `<div style="margin-top:2mm"><b>Case ${i + 1}:</b> ${(c.answers || []).map((a, k) => `${k + 1}) ${t(a)}`).join(' · ')}</div>`).join('')}</div></div>`);
  return shell({ ...meta, landscape: false, kind: j.qonly ? 'Lecture + Questions' : 'Lecture Guide', kindAr: j.qonly ? 'Lecture + Questions' : H ? 'Lecture Guide' : 'السلايدات + الشرح + الأسئلة', intro: j.intro_ar, body: parts.join('') });
}
// v2.39 question bank: subject → questions (lecture name small), answers + cases answers at the end of each subject
function bankHtml(groups, meta) {
  const body = [];
  for (const g of groups) {
    const mcq = g.items.filter(x => x.kind === 'mcq'), cs = g.items.filter(x => x.kind === 'case');
    body.push(`<div class="subj"><span>${t(g.subject)} · ${mcq.length} MCQ${cs.length ? ` · ${cs.length} Case` : ''}</span><i></i></div>`);
    mcq.forEach((x, i) => body.push(`<div class="qcard"><div class="q" style="margin:0"><div class="qt"><span class="n">${i + 1}</span>${t(x.q)} <span style="font-weight:400;color:#8a94a3;font-size:8pt">· ${t(x.lecture)}${x.level ? ` · ${({ easy: 'Easy', medium: 'Medium', hard: 'Hard' })[x.level] || ''}` : ''}</span></div><div class="opts">${(x.options || []).map((o, k) => `<div class="opt"><b>${L8[k]}</b>${t(o)}</div>`).join('')}</div></div></div>`));
    cs.forEach((c, i) => body.push(`<div class="qcard" style="direction:ltr;text-align:left"><b>🩺 Case ${i + 1}</b> <span style="color:#8a94a3;font-size:8pt">· ${t(c.lecture)}</span><div style="margin-top:1.5mm">${t(c.scenario)}</div><ol style="margin:2mm 0 0">${(c.questions || []).map(q => `<li>${t(q)}</li>`).join('')}</ol></div>`));
    body.push(`<div class="box focus" style="break-inside:auto"><h2>✅ الإجابات · ${t(g.subject)}</h2><div class="ans">${mcq.map((x, i) => `<div><b>${i + 1}. ${esc(x.answer || '?')}</b>${x.why ? ` — ${t(x.why)}` : ''}</div>`).join('')}${cs.map((c, i) => `<div style="margin-top:2mm"><b>Case ${i + 1}:</b> ${(c.answers || []).map((a, k) => `${k + 1}) ${t(a)}`).join(' · ')}</div>`).join('')}</div></div>`);
  }
  return shell({ ...meta, kind: 'Question Bank', kindAr: 'بنك الأسئلة', body: body.join('') });
}
// past-years collection → HTML
function collectionHtml(groups, meta) {
  const body = [`<div class="box hy"><h2>📚 تجميعات السنين اللي فاتت</h2><div class="rtl">${esc(meta.note || '')}</div></div>`];
  for (const [subj, xs] of groups) {
    body.push(`<div class="subj"><span>${t(subj)} · ${xs.length}</span><i></i></div>`);
    xs.forEach((x, i) => body.push(`<div class="qcard${x.star ? ' st' : ''}"><div class="q" style="margin:0"><div class="qt"><span class="n">${i + 1}</span>${t(x.q)}${x.star ? '<span class="star">⭐ under review</span>' : ''}</div>${x.options.length ? `<div class="opts">${x.options.map((o, k) => `<div class="opt${x.answer === L8[k] ? ' ok' : ''}"><b>${L8[k]}</b>${t(o)}</div>`).join('')}</div>` : x.answer ? `<div class="opt ok"><b>✓</b>${t(x.answer)}</div>` : ''}</div></div>`));
  }
  return shell({ ...meta, kind: 'Past-years Collection', kindAr: 'تجميعات · الإجابة الصح بالأخضر', body: body.join('') });
}
// study plan → HTML: one card per day, colour by kind
function planHtml(d, meta) {
  const K = { study: ['📚', 'مذاكرة', '#ffffff'], practice: ['📝', 'حل أسئلة اللي فات', '#f4f7fb'], rev: ['🔁', 'مراجعة', '#fff8e6'], final: ['🏁', 'مراجعة نهائية', '#ffeef0'], off: ['😴', 'إجازة', '#eef2f6'] };
  const body = [`<div class="box hy"><h2>📅 جدولك من ${esc(d.from)} لـ ${esc(d.to)}</h2><div class="rtl">${esc(d.scope)} · ${d.lectures} محاضرة. ذاكر المحاضرة وحل أسئلتها في نفس اليوم ✍️</div></div>`];
  for (const x of d.days) {
    const [ic, nm, bg] = K[x.kind] || K.study;
    body.push(`<div class="qcard" style="background:${bg};display:flex;gap:4mm;align-items:flex-start"><div style="min-width:24mm;text-align:center;direction:rtl"><div style="font-weight:800;font-size:12pt">${esc(x.day)}</div><div class="mut" style="font-size:9pt;color:#6b7686" dir="ltr">${esc(x.date.slice(5).replace('-', '/'))}</div></div>
      <div style="flex:1">${x.kind === 'study' ? `<ul class="ul" style="margin:0">${x.lectures.map(l => `<li><b>${esc(l.subject)}</b> · ${t(l.name)}</li>`).join('')}</ul>${x.tip ? `<div class="eye" style="margin-top:2mm">💡 ${esc(x.tip)}</div>` : ''}` : `<div class="rtl" style="font-weight:700">${ic} ${nm}</div>${x.covers && x.covers.length ? `<div class="rtl" style="font-size:9pt;color:#4a5566;margin-top:1mm">${x.covers.map(esc).join(' · ')}</div>` : ''}`}</div></div>`);
  }
  return shell({ ...meta, kind: 'Study Plan', kindAr: 'جدول مذاكرة', body: body.join('') });
}
module.exports = { verseFor, bankHtml, bookHtml, STYLES: Object.keys(STYLE_CSS), VERSES, planHtml, available, render, summaryHtml, collectionHtml, chrome, THEMES };
