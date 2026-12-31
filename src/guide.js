'use strict';
// v2.39 «دليل المحاضرة»: the doctor explains from it, the students study from it.
//  every slide of the (cleaned) lecture on the left, its explanation + the important points on the right,
//  then MCQs + cases + answers at the end. Two copies of the same file:
//   • doctor copy: nothing about us (no logo, no academy name, no Telegram), clean name
//   • platform copy: our name, logo watermark, Telegram contact → students / Nerdio / the private channel
//  Same lecture file again (same bytes) → the old guide is reused (no new cost).
//  Every MCQ / case also goes to the question bank (qbank) so any set of lectures / a whole module can become one file.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), { execFile } = require('node:child_process');
const D = require('./db');
const { one, all, run, setting } = D;
const sh = (cmd, args, opts = {}) => new Promise((ok, no) => require('./heavy').exec(cmd, args, { maxBuffer: 300 * 1024 * 1024, timeout: opts.timeout || 240e3, encoding: opts.enc || 'utf8' }, (e, out) => (e ? no(e) : ok(out))));
const BIG = () => Number(setting('guide_big') || 70); // more slides than this → the owner approves the cost first
const CHUNK = 8; // v2.45 slides per AI call (24 made the reply too long: it was cut and thrown away)

let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid(); const db = D.cur();
  db.exec(`CREATE TABLE IF NOT EXISTS guides(id INTEGER PRIMARY KEY, sha TEXT, lfile_id INTEGER, lecture_id INTEGER, title TEXT, status TEXT NOT NULL DEFAULT 'new', slides INTEGER, json TEXT, dir TEXT,
      doc_path TEXT, pub_path TEXT, cost REAL, tin INTEGER, tout INTEGER, error TEXT, reused_from INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER);
    CREATE INDEX IF NOT EXISTS guides_sha ON guides(sha);
    CREATE TABLE IF NOT EXISTS guide_fixes(id INTEGER PRIMARY KEY, guide_id INTEGER, lecture_id INTEGER, by_id INTEGER, note TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', at INTEGER NOT NULL, done_by INTEGER, done_at INTEGER);
    CREATE TABLE IF NOT EXISTS qbank(id INTEGER PRIMARY KEY, guide_id INTEGER, lecture_id INTEGER, batch_id INTEGER, module_id INTEGER, subject_id INTEGER, kind TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS qbank_lec ON qbank(lecture_id); CREATE INDEX IF NOT EXISTS qbank_mod ON qbank(module_id);`);
  // v2.40 slide library (same slide again → its explanation is reused, no cost), learned instructions, batch jobs, cost split
  db.exec(`CREATE TABLE IF NOT EXISTS slide_lib(key TEXT PRIMARY KEY, data TEXT NOT NULL, model TEXT, uses INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS rule_props(id INTEGER PRIMARY KEY, text TEXT NOT NULL, src TEXT, ref INTEGER, by_id INTEGER, status TEXT NOT NULL DEFAULT 'pending', at INTEGER NOT NULL, done_by INTEGER, done_at INTEGER);`);
  const cols = t => db.prepare(`SELECT name FROM pragma_table_info('${t}')`).all().map(r => r.name);
  for (const c of ['batch_id TEXT', 'phase TEXT', 'ctx TEXT', 'uni_id INTEGER', 'model_explain TEXT', 'cost_explain REAL', 'cost_q REAL', 'lib_hits INTEGER', 'text_slides INTEGER', 'mode TEXT', 'kind TEXT']) if (!cols('guides').includes(c.split(' ')[0])) db.exec('ALTER TABLE guides ADD COLUMN ' + c);
  if (!cols('lectures').includes('guide_id')) db.exec('ALTER TABLE lectures ADD COLUMN guide_id INTEGER');
  try { if (!cols('lfiles').includes('guide_id')) db.exec('ALTER TABLE lfiles ADD COLUMN guide_id INTEGER'); } catch { /* no lfiles yet */ }
  // v2.43 one time: theory lectures sent since 13/12 that were exempted only by the old default (no guide, nobody exempted them by hand) need the questions file
  if (!setting('v243_noq')) { try { const since = Date.parse('2026-12-13T00:00:00+03:00'), ls = db.prepare("SELECT id FROM lectures WHERE type='theory' AND no_q=1 AND guide_id IS NULL AND q_file IS NULL AND settlement_id IS NULL AND sent_at>=? AND id NOT IN (SELECT CAST(json_extract(detail,'$.id') AS INTEGER) FROM audit WHERE detail LIKE '%exempt_q%' AND json_extract(detail,'$.a')='exempt_q' AND at>=?)").all(since, since).map(x => x.id);
      for (const id of ls) db.prepare('UPDATE lectures SET no_q=0, q_at=NULL, q_ok_at=NULL WHERE id=?').run(id);
      db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('v243_noq',?)").run(JSON.stringify(ls)); if (ls.length) setImmediate(() => askQuestions(ls).catch(e => console.error('v243 ask q', e.message)));
    } catch (e) { console.error('v243 noq', e.message); } }
  if (!setting('v245_rules')) { try { if (!String(setting('sum_rules') || '').trim()) db.prepare("INSERT INTO settings(key,value) VALUES('sum_rules',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(DEF_RULES); db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('v245_rules','1')").run(); } catch (e) { console.error('v245 rules', e.message); } }
  // v2.39 one time: doctors stop sending a questions file → open lectures don't wait for one any more
  if (!setting('v239_noq') && setting('q_required') !== '1') {
    try { db.exec('UPDATE lectures SET no_q=1 WHERE no_q=0 AND q_ok_at IS NULL AND uploaded_at IS NULL'); } catch (e) { console.error('v239 noq', e.message); }
    try { db.exec("UPDATE ac_jobs SET status='skipped', result='ملف الأسئلة اتلغى (v2.39)' WHERE kind='qreview' AND status='pending'"); } catch { /* no auto coordinator yet */ }
    run("INSERT INTO settings(key,value) VALUES('v239_noq','1') ON CONFLICT(key) DO UPDATE SET value='1'");
  }
  // one time: the softer «نسمة» look is the default for every academy
  if (!setting('v239_style')) { if (!setting('file_style') || ['calm', 'breeze'].includes(setting('file_style'))) run("INSERT INTO settings(key,value) VALUES('file_style','serene') ON CONFLICT(key) DO UPDATE SET value='serene'"); run("INSERT INTO settings(key,value) VALUES('v239_style','1') ON CONFLICT(key) DO UPDATE SET value='1'"); }
  // v2.46.18 once: the empty guides of the day the AI limit ran out (#57→#95 «Biochemistry Revision P2») go away; they hold nothing (no file, no cost)
  // v2.46.20 once: files marked «ماتقراش» while the AI was down (nothing spent on reading their pictures) are tried again now that it is back
  if (!setting('v24620_unread')) { try { run("INSERT INTO settings(key,value) VALUES('v24620_unread','1') ON CONFLICT(key) DO UPDATE SET value='1'"); run("UPDATE guides SET status='error', error='اتعاد بعد ما مفتاح الـ AI رجع (الصور ماكانتش اتقرت)' WHERE status='unread' AND COALESCE(cost,0)<0.01 AND created_at>?", Date.now() - 7 * 864e5); } catch (e) { console.error('v24620 unread', e.message); } }
  if (!setting('v24618_gclean')) { try { run("DELETE FROM guides WHERE status='error' AND doc_path IS NULL AND COALESCE(cost,0)=0 AND (error LIKE '%مش بيرد%' OR error LIKE '%رصيد%' OR error LIKE '%الحد%') AND id NOT IN (SELECT guide_id FROM lectures WHERE guide_id IS NOT NULL) AND id NOT IN (SELECT guide_id FROM lfiles WHERE guide_id IS NOT NULL)"); } catch (e) { console.error('v24618 gclean', e.message); } run("INSERT INTO settings(key,value) VALUES('v24618_gclean','1') ON CONFLICT(key) DO UPDATE SET value='1'"); }
}
const err = (m, status = 400, x = {}) => Object.assign(new Error(m), { status, ...x });
const sha = buf => crypto.createHash('sha1').update(buf).digest('hex');
const dataDir = () => { const d = path.join(D.DATA_DIR, 'guides'); fs.mkdirSync(d, { recursive: true }); return d; };

/* ---------- 1. the lecture file → one picture per slide/page + its text ---------- */
async function has(cmd) { try { await sh(cmd, ['--version'], { timeout: 20e3 }); return true; } catch (e) { return e.code !== 'ENOENT'; } }
async function toPdf(buf, name) { // pptx / ppt / docx → pdf with LibreOffice (if the server has it)
  const office = (await has('soffice')) ? 'soffice' : (await has('libreoffice')) ? 'libreoffice' : null; if (!office) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vmx-off-')), ext = (/\.(pptx?|docx?|odp|key)$/i.exec(name || '') || [, 'pptx'])[1].toLowerCase(), src = path.join(dir, 'in.' + ext);
  try { fs.writeFileSync(src, buf); await sh(office, ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', dir, src], { timeout: 300e3 }); const out = path.join(dir, 'in.pdf'); return fs.existsSync(out) ? fs.readFileSync(out) : null; }
  catch (e) { console.error('office→pdf', e.message); return null; } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// → { pages: [{ n, file, text }], text } ; pages empty = a file we can't draw (the guide is made from its text only)
async function slidesOf(buf, name, mime, dir) {
  const head = buf.slice(0, 4).toString('binary'); let pdf = null;
  if (head === '%PDF') pdf = buf;
  else if (head.startsWith('PK') || /\.(pptx?|docx?)$/i.test(name || '')) { pdf = await toPdf(buf, name); if (!pdf) { const t = require('./autocoord').docText ? require('./autocoord').docText(buf) : null; return { pages: [], text: t || '' }; } }
  else if ((buf[0] === 0xff && buf[1] === 0xd8) || (buf[0] === 0x89 && head.slice(1) === 'PNG')) { const f = path.join(dir, 's-1.' + (buf[0] === 0xff ? 'jpg' : 'png')); fs.writeFileSync(f, buf); return { pages: [{ n: 1, file: f, text: '' }], text: '' }; }
  else return { pages: [], text: buf.toString('utf8').slice(0, 120000) };
  const src = path.join(dir, 'in.pdf'); fs.writeFileSync(src, pdf);
  const info = await sh('pdfinfo', [src]).catch(() => ''), n = Number((/Pages:\s+(\d+)/.exec(info) || [])[1] || 0); if (!n) throw err('مقدرتش أقرا ملف المحاضرة');
  if (n > 250) throw err(`الملف ${n} صفحة، أكبر من الحد (250)`);
  await sh('pdftoppm', ['-jpeg', '-jpegopt', 'quality=78', '-scale-to', '1100', src, path.join(dir, 's')], { timeout: 600e3 }); // for the AI (small = cheap)
  // v2.46.16 the PDF gets the slides in full quality (h-N.jpg, ~200 dpi on the page; a very long lecture a bit less so the file stays light), the AI keeps the small ones
  await sh('pdftoppm', ['-jpeg', '-jpegopt', 'quality=85', '-scale-to', n > 90 ? '1450' : '1700', src, path.join(dir, 'h')], { timeout: 900e3 }).catch(e => console.error('hd slides', e.message));
  const txt = await sh('pdftotext', ['-layout', '-enc', 'UTF-8', src, '-']).catch(() => ''), per = txt.split('\f');
  const files = fs.readdirSync(dir).filter(f => /^s-\d+\.jpg$/.test(f)).sort((a, b) => parseInt(a.slice(2)) - parseInt(b.slice(2)));
  // v2.40 which pages carry pictures: a page with only text is sent to the AI as text (much cheaper than a picture)
  const imgPages = new Set(); try { const li = await sh('pdfimages', ['-list', src]); for (const ln of li.split('\n').slice(2)) { const m = /^\s*(\d+)\s+\d+\s+(\w+)\s+(\d+)\s+(\d+)/.exec(ln); if (m && m[2] !== 'smask' && Number(m[3]) * Number(m[4]) >= 120 * 120) imgPages.add(Number(m[1])); } } catch { for (let i = 1; i <= n; i++) imgPages.add(i); }
  // v2.46.17 the doctor's own file is kept (as PDF; a PowerPoint as the PDF of its own slides): «Lecture + Questions» = this file as it is + question pages
  try { fs.renameSync(src, path.join(dir, 'orig.pdf')); } catch { fs.unlinkSync(src); }
  return { pages: files.map((f, i) => { const file = path.join(dir, f), text = String(per[i] || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 2500);
    return { n: i + 1, file, text, textOnly: !imgPages.has(i + 1) && text.length >= 80 && fs.statSync(file).size < 90 * 1024 }; }), text: txt.slice(0, 150000) };
}

/* ---------- 2. the AI writes it ---------- */
const parse0 = t => { try { return JSON.parse(/\{[\s\S]*\}/.exec(t || '')[0]); } catch { return null; } };
// v2.45 a reply cut in the middle: keep every slide that was written completely (the money isn't thrown away)
function salvage(t) {
  const s = String(t || ''), at = s.indexOf('"slides"'); if (at < 0) return null; const open = s.indexOf('[', at); if (open < 0) return null;
  const out = []; let depth = 0, start = -1, str = false, esc = false;
  for (let i = open + 1; i < s.length; i++) { const ch = s[i];
    if (str) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') str = false; continue; }
    if (ch === '"') { str = true; continue; }
    if (ch === '{') { if (depth === 0) start = i; depth++; } else if (ch === '}') { depth--; if (depth === 0 && start >= 0) { try { out.push(JSON.parse(s.slice(start, i + 1))); } catch { /* broken one */ } start = -1; } } else if (ch === ']' && depth === 0) break; }
  return out.length ? { slides: out, salvaged: true } : null;
}
const parse = t => parse0(t);
const RULES = `Use ONLY what is in the lecture. Never add facts from outside. Never write any university, college, country, city or person name (no doctor names). Keep every number, dose and value exactly as written.
Medical content in clear English (medical terms always in English). Coaching notes in light, simple Arabic that every Arab student understands (simple Modern Standard Arabic close to everyday speech, never heavy dialect, never stiff classical), like a good tutor («ركّز جيدًا على ...»، «هذه النقطة تأتي كثيرًا في الامتحان»، «لا تخلط بين ... و ...»), medical terms in English inside the Arabic sentence.`;
// v2.41 the full guide explains, it doesn't restate: the why behind every slide, drug tables, figure notes (doctor's review of v2.40)
const RULES_FULL = `Keep EVERY fact written on the slides (never drop information). Do not just restate the slide: explain it like a good tutor in class: WHY it happens (mechanism, physiology behind it), HOW it connects to the slide before, and what it means clinically. You may add the standard textbook explanation needed to understand a terse slide; never add unrelated topics, never contradict the slide, never invent numbers or doses.
Drugs: whenever a slide lists drugs, give a small table (drug / class · mechanism · main use · key side effect or contraindication) using only well-established facts.
Figures: when a slide's picture or diagram matters, describe what to look at in it in one line starting with "Figure:".
Never write any university, college, country, city or person name (no doctor names). Keep every number, dose and value exactly as written.
Medical content in clear English (medical terms always in English). Coaching notes in light, simple Arabic that every Arab student understands (simple Modern Standard Arabic close to everyday speech, never heavy dialect, never stiff classical), like a good tutor («ركّز جيدًا على ...»، «هذه النقطة تأتي كثيرًا في الامتحان»، «لا تخلط بين ... و ...»), medical terms in English inside the Arabic sentence.`;
// v2.45 the owner: «شرح خفيف جنب السلايد، مش مرجع». The note beside each slide only makes the slide clear:
//  2-3 short lines in light simple Arabic, an extra fact only when the student needs it to understand the slide. Nothing the doctor would feel is "more than he teaches".
const RULES_LIGHT = `This is a LIGHT companion note beside each slide, NOT a reference book. The doctor teaches from the slide; your note only makes the slide clear for the student.
- Write the note ("text") in clear, simple medical English: 2-3 short lines. A clear slide gets one line or nothing.
- Explain only what is on the slide: an unclear word, an abbreviation, what an arrow / a diagram means, how two points on the slide connect.
- Add a fact from outside the slide ONLY if the student cannot understand the slide without it. Never add advanced details, extra topics, numbers or doses that are not on the slide.
- light simple Arabic ONLY where a point really needs it to be understood (one short sentence, medical terms in English) — put it in focus_ar, not in the English note.
- A small table only when the slide compares / classifies things or lists drugs. When the slide's picture or diagram matters, add one line starting with "Figure:" saying what to look at in it.
- "points": at most 3 very short English points, only when they help.
- Never write any university, college, country, city or person name (no doctor names). Keep every number written on the slide exactly as written.`;
const STYLE_LIGHT = `- No emoji, no stock phrases, no repeating the slide word for word.
- focus_ar («ركّز هنا») only on the really important slides (most slides have none). Never repeat the same Arabic sentence twice.
- Title, outline / objectives, references and "thank you" slides: heading only, nothing else.`;
// v2.40 the human look: what makes the file read like a tutor wrote it (approved on lecture #167)
const STYLE = `Write like an experienced human tutor, never like an AI:
- Vary the shape from slide to slide: a short paragraph on one, only points on another, a small table where things are compared. Never the same template every time.
- No emoji. No stock phrases ("In summary", "It is important to note", "Let's dive", "Key takeaways", "In conclusion", "Overall").
- Use the usual medical abbreviations (HR, BP, CO, ACEi, AKI…) and arrows (↑ ↓ →) the way a tutor writes on the board.
- Every fact written on the slide must be in your explanation (this is an explanation file, never drop information to be short). Middle length: fuller than a summary, shorter than a textbook.
- focus_ar (the blue margin note) only where a student really needs a warning or a memory hook; most slides have none. Never repeat the same Arabic sentence twice.
- Title, outline / objectives, references and "thank you" slides: heading only, no points, no note.`;
// v2.40 how hard the questions are: a mix per academy (or per university), graded easy → hard in the file
const MIX_DEF = { easy: 30, medium: 50, hard: 20 };
function mixFor(uniId) { let a = {}, u = {}; try { a = JSON.parse(setting('q_mix') || '{}') || {}; u = (JSON.parse(setting('q_mix_u') || '{}') || {})[uniId] || {}; } catch { /* default */ } const m = { ...MIX_DEF, ...a, ...u }, t = (m.easy + m.medium + m.hard) || 100; return { easy: Math.round(m.easy * 100 / t), medium: Math.round(m.medium * 100 / t), hard: 100 - Math.round(m.easy * 100 / t) - Math.round(m.medium * 100 / t) }; }
function mixText(q, mix) { const e = Math.round(q * mix.easy / 100), h = Math.round(q * mix.hard / 100), m = Math.max(0, q - e - h);
  return `Difficulty: ${e} easy (direct recall of one fact), ${m} medium (understanding / applying, comparing two things), ${h} hard (clinical vignette or two-step reasoning, or EXCEPT). Put "level":"easy"|"medium"|"hard" on every MCQ and order them easy first, then medium, then hard.`; }
const LVL = { easy: 0, medium: 1, hard: 2 };
const gradeQs = qs => (qs || []).filter(q => q && q.q).map((q, i) => ({ q, i, l: LVL[String(q.level || '').toLowerCase()] ?? 1 })).sort((a, b) => a.l - b.l || a.i - b.i).map(x => ({ ...x.q, level: ['easy', 'medium', 'hard'][x.l] }));
const MCQ_RULES = `MCQs like a real exam: one best answer; most with 5 options, some with 4; spread the correct letters evenly (never mostly A or B); include a few "EXCEPT"/"NOT" stems and a few short clinical vignettes (age, sex, complaint, one or two findings); distractors plausible and from the same lecture; no "all of the above".`;
// the instructions file of «مسؤول التلخيص»: the owner's own rules, learned from his and the doctors' corrections; first in every prompt (the same start every time is cached = cheaper)
const RULES_CAP = 6000;
const rulesText = () => String(setting('sum_rules') || '').trim().slice(0, RULES_CAP);
// v2.45 what the owner asked for, written in the instructions file once (only if it's empty) so he can change it any time from the dashboard
const DEF_RULES = `- الشرح جنب كل سلايد بالإنجليزي الطبي البسيط: سطرين أو تلاتة بس، بيوضّح السلايد مش مرجع.
- معلومة من بره السلايد بس لو الطالب محتاجها عشان يفهم السلايد، ومفيش حاجات advanced زيادة.
- العربي الخفيف (فصحى بسيطة يفهمها كل الطلبة) بس في النقطة اللي محتاجة توضيح فعلًا (جملة قصيرة في «ركّز هنا»).
- جدول بس لو السلايد فيه مقارنة أو تقسيم أو أدوية، وسطر «Figure:» لو الرسمة اللي في السلايد مهمة.
- السلايد الواضح ياخد سطر واحد أو مفيش شرح خالص.
- الـ High-yield من 7 لـ 10 نقط قصيرة بس.
- الأسئلة متدرجة (سهل ثم متوسط ثم صعب) وكل سؤال معاه «ليه» قصيرة.`;
const sysOf = base => { const r = rulesText(); return r ? `Standing instructions from the academy (always follow them):\n${r}\n\n${base}` : base; };
// v2.45 never the same request twice: the second try gets much more room (a cut reply was the cause), then it stops
async function ask(sys, content, maxTokens, meter, model) {
  const CL = require('./claude');
  for (let i = 0; i < 2; i++) {
    const t = await CL.ask(sysOf(sys), [{ role: 'user', content }], i ? Math.round(maxTokens * 1.8) : maxTokens, { timeout: 600e3, meter, kind: 'guide', what: 'دليل محاضرة', ref: meter && meter.ref, ...(model ? { model } : {}) });
    const j = parse(t); if (j) return j;
    if (CL.blocked() || t === null) throw err('مفتاح الـ AI واقف أو مش بيرد', 503, { held: CL.blocked() });
  }
  throw err('مسؤول التلخيص مقدرش يكمّل الأسئلة (الرد اتقطع مرتين). وقفت عشان مايصرفش تاني', 502, { stop: true });
}
// one call for a group of slides: a cut reply keeps what was written; what's missing is asked again in two halves (never the same request)
const notesTokens = n => 420 * n + 3500; // room for the thinking of the model + the light notes
async function notesCall(part, title, meter, model, got, miss, depth = 0) {
  const CL = require('./claude');
  const t = await CL.ask(sysOf(SYS_NOTES), [{ role: 'user', content: notesPrompt(part, title) }], notesTokens(part.length), { timeout: 600e3, meter, kind: 'guide', what: 'دليل محاضرة', ref: meter && meter.ref, ...(model ? { model } : {}) });
  if (t === null) { if (CL.blocked()) throw err('مفتاح الـ AI واقف', 503, { held: true }); throw err('مسؤول التلخيص مش بيرد دلوقتي. وقفت عشان مايصرفش تاني', 502, { stop: true }); }
  const j = parse(t) || salvage(t), by = new Map(((j && j.slides) || []).filter(x => x && x.n != null).map(x => [Number(x.n), x]));
  libSave(part, by, model); for (const [k, v] of by) got.set(k, v);
  const left = part.filter(p => !by.has(p.n)); if (!left.length) return;
  if (depth >= 1 || left.length === part.length && part.length === 1) { miss.push(...left.map(p => p.n)); return; }
  const half = Math.ceil(left.length / 2); for (const sub of [left.slice(0, half), left.slice(half)]) if (sub.length) await notesCall(sub, title, meter, model, got, miss, depth + 1);
}
const SYS_NOTES = 'You are a careful medical educator who explains lecture slides accurately. Output JSON only.';
const normKey = t => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();
const libKey = p => (p.textOnly ? 't2:' + sha(normKey(p.text)) : 'i2:' + sha(fs.readFileSync(p.file))); // v2.45 «2»: the long explanations of before aren't reused (new light style)
const isDiagram = p => !p.textOnly && String(p.text || '').length < 120;
function notesPrompt(part, title) {
  const content = [];
  for (const p of part) {
    if (p.textOnly) { content.push({ type: 'text', text: `Slide ${p.n} (text-only slide, no picture):\n${p.text.slice(0, 2000)}` }); continue; }
    content.push({ type: 'text', text: `Slide ${p.n}${p.text ? ` (text found on it):\n${p.text.slice(0, 1500)}` : ''}` });
    content.push({ type: 'image', source: { type: 'base64', media_type: /\.png$/.test(p.file) ? 'image/png' : 'image/jpeg', data: fs.readFileSync(p.file).toString('base64') } });
  }
  content.push({ type: 'text', text: `Lecture: «${title}». These are slides ${part[0].n} to ${part[part.length - 1].n}. A doctor will explain the lecture from a file where each slide is on the left and YOUR short note is on the right; students study from the same file.
${RULES_LIGHT}
${STYLE_LIGHT}
For EVERY slide above write: a short English heading, the light note ("text", simple English, 2-3 lines), a table / "Figure:" line only when needed, points only if they help, and focus_ar (light simple Arabic) only when a point really needs it.
Return JSON only: {"slides":[{"n":${part[0].n},"heading":"...","text":"optional","points":["..."],"table":{"head":[".."],"rows":[[".."]]},"focus_ar":"optional"}]}` });
  return content;
}
// explanation of each slide: the slide library first (no cost), text-only slides as text, CHUNK slides per call.
// o.model = the explanation model of this university; o.main = the academy model (for diagram-heavy chunks when «الرسومات المعقدة على Astra» is on)
function chunksOf(todo) { const out = []; for (let i = 0; i < todo.length; i += CHUNK) out.push(todo.slice(i, i + CHUNK)); return out; }
const chunkModel = (part, o) => (o.diagMain && part.filter(isDiagram).length >= part.length / 2 ? o.main : o.model) || null;
function mergeNotes(pages, got, stats) {
  const out = []; for (const p of pages) { const x = got.get(p.n); out.push({ heading: '', points: [], ...(x || {}), n: p.n }); }
  return out;
}
function libSave(part, by, model) { for (const p of part) { const x = by.get(p.n); if (!x || !x.heading) continue; const { n, ...data } = x; try { run('INSERT INTO slide_lib(key,data,model,at) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data, model=excluded.model, at=excluded.at', p.key, JSON.stringify(data), model || null, Date.now()); } catch { /* */ } } }
function libLookup(pages, stats, noLib) {
  const got = new Map(), todo = [];
  for (const p of pages) { p.key = libKey(p); const hit = noLib || setting('guide_lib') === '0' ? null : one('SELECT data FROM slide_lib WHERE key=?', p.key);
    if (hit) { try { got.set(p.n, { ...JSON.parse(hit.data), n: p.n }); run('UPDATE slide_lib SET uses=uses+1 WHERE key=?', p.key); stats.lib++; continue; } catch { /* redo it */ } }
    if (p.textOnly) stats.text++; todo.push(p); }
  return { got, todo };
}
async function notesFor(pages, title, meter, o = {}) {
  const stats = o.stats || { lib: 0, text: 0 }, { got, todo } = libLookup(pages, stats, o.noLib), miss = [];
  for (const part of chunksOf(todo)) await notesCall(part, title, meter, chunkModel(part, o), got, miss);
  // v2.45 a few slides failed: the guide goes on without their note (said in the report); many failed: stop, no more spending (the ones done are kept in the slide library = free next time)
  const real = pages.filter(p => !TITLE_RE.test(String(p.text || '').trim().split('\n')[0] || ''));
  if (miss.length && miss.length > Math.max(2, Math.ceil(real.length * 0.2))) throw err(`مسؤول التلخيص وقف: ${miss.length} سلايد من ${pages.length} ماتشرحوش (${miss.slice(0, 12).join('، ')}). اللي اتعمل اتحفظ ومش هيتدفع تاني لما تجرّب.`, 502, { stop: true, miss });
  stats.miss = miss; return mergeNotes(pages, got, stats);
}
// clean-up after the AI: no notes on title/outline/thanks slides, no repeated phrases, no repeated Arabic notes
const TITLE_RE = /^(outline|objectives?|learning objectives|contents?|agenda|references?|thank(s| you)|questions\??|any questions|summary of objectives)\b/i;
function polish(j) {
  const seenAr = new Set(), seenPt = new Set();
  for (const sl of j.slides || []) {
    if (TITLE_RE.test(String(sl.heading || '').trim()) || (!(sl.points || []).length && !sl.text && !sl.table)) { if (TITLE_RE.test(String(sl.heading || '').trim())) { sl.points = []; delete sl.text; delete sl.table; delete sl.focus_ar; } }
    sl.points = (sl.points || []).filter(x => { const k = normKey(x); if (!k || seenPt.has(k)) return false; seenPt.add(k); return true; });
    if (sl.focus_ar) { const k = normKey(sl.focus_ar); if (seenAr.has(k)) delete sl.focus_ar; else seenAr.add(k); }
  }
  if (Array.isArray(j.focus_ar)) j.focus_ar = [...new Set(j.focus_ar.map(x => String(x).trim()).filter(Boolean))];
  return j;
}
// the correct letters spread over A..E (the AI likes A/B): move each answer to a planned letter by swapping two options
function balance(mcqs, seed) {
  let h = 0; for (const ch of String(seed || 'x')) h = (h * 31 + ch.charCodeAt(0)) >>> 0; const rnd = () => ((h = (h * 1103515245 + 12345) >>> 0) / 4294967296);
  const L_ = 'ABCDEFGH'; let plan = [];
  return mcqs.map(q => {
    const n = q.options.length; if (n < 3 || /all of the above|none of the above|both|كل ما سبق/i.test(q.options.join(' '))) return q;
    if (!plan.length) { plan = [...Array(Math.min(n, 5)).keys()]; for (let i = plan.length - 1; i > 0; i--) { const k = Math.floor(rnd() * (i + 1)); [plan[i], plan[k]] = [plan[k], plan[i]]; } }
    const want = plan.shift() % n, cur = L_.indexOf(q.answer); if (cur < 0 || want === cur) return q;
    const opts = [...q.options]; [opts[cur], opts[want]] = [opts[want], opts[cur]]; return { ...q, options: opts, answer: L_[want] };
  });
}
// v2.46.10 more MCQs and cases (settings: «عدد الأسئلة»): [up to N slides, MCQs, cases]
const Q_COUNTS_DEF = [[12, 12, 2], [30, 18, 2], [50, 25, 3], [9999, 30, 4]];
function qCounts() { try { const v = JSON.parse(setting('q_counts') || 'null'); if (Array.isArray(v) && v.length && v.every(r => Array.isArray(r) && r.length === 3 && r.every(x => Number(x) >= 0))) return v.map(r => r.map(Number)).sort((a, b) => a[0] - b[0]); } catch { /* default */ } return Q_COUNTS_DEF; }
const counts = n => { const t = qCounts(), r = t.find(x => n <= x[0]) || t[t.length - 1]; return [r[1], r[2]]; };
// v2.46.10 questions INSIDE the lecture: after each part (a topic, a few slides), 1-2 MCQs on that part only, to tie it together while the doctor explains
const CHECKS = nPages => `checks: split the lecture into its natural parts (by topic, about every ${nPages > 40 ? '10-12' : '8-10'} slides, so a lecture has only a few parts; never cut a topic in the middle: \"after\" must be the slide right before a NEW topic starts, never between two slides that explain the same thing). After the LAST slide of each part put exactly ONE MCQ (or one short clinical mini-case question when the part is clinical) about THAT part only, testing understanding in the exam's style. "after" is the number of the last slide of the part. These are different from the end MCQs (never the same question). Each with the answer letter and a one-line "why".`;
const CHECKS_JSON = `"checks":[{"after":5,"part":"short topic name","mcqs":[{"q":"..","options":["..",".."],"answer":"A","why":".."}]}]`;
function cleanChecks(j, nPages) { const okQ = x => x && x.q && (x.options || []).length >= 2 && /^[A-H]$/i.test(String(x.answer || '').trim()) && 'ABCDEFGH'.indexOf(String(x.answer).trim().toUpperCase()) < x.options.length;
  const seen = new Set((j.mcqs || []).map(m => String(m.q || '').trim().toLowerCase()));
  j.checks = (Array.isArray(j.checks) ? j.checks : []).map(c => ({ after: Math.round(Number(c && c.after)), part: String((c && c.part) || '').slice(0, 80), mcqs: (c && c.mcqs || []).filter(okQ).filter(m => !seen.has(String(m.q).trim().toLowerCase())).slice(0, 1).map(m => ({ ...m, answer: String(m.answer).trim().toUpperCase() })) }))
    .filter(c => c.after >= 1 && (!nPages || c.after <= nPages) && c.mcqs.length).sort((a, b) => a.after - b.after).filter((c, i, a) => !i || c.after !== a[i - 1].after);
  return j; }
const HY = 'high_yield: 7 to 10 SHORT points only (one line each, the things a student must remember before the exam). Never more than 10.';
async function wrapUp(title, slides, text, nPages, meter, mix = mixFor(null), qm = null, noQ = false) { // intro, high-yield, MCQs, cases (text only: cheap)
  if (noQ) return summaryOnly(title, slides, text, meter, qm);
  const [q, c] = counts(nPages || Math.ceil((text || '').length / 1200));
  const notes = slides.map(s => `#${s.n} ${s.heading || ''}: ${[s.text, ...(s.points || [])].filter(Boolean).join(' | ')}`).join('\n').slice(0, 60000);
  const ask1 = `Lecture: «${title}».\n\nExplanation of the slides:\n${notes}\n\nText of the lecture file:\n${String(text || '').slice(0, 60000)}\n\n${RULES}
${slides.length ? '' : 'There are no slide pictures: also write the explanation itself as 4 to 10 sections.\n'}${STYLE}
Write about ${q} MCQs (more or fewer only if the lecture clearly needs it; answer clearly stated in the lecture, a short "why") and ${c} clinical case${c > 1 ? 's' : ''} with 2-4 questions each and their answers. Mix recall and understanding; no trick questions.
${MCQ_RULES}
${mixText(q, mix)}
${CHECKS(nPages || slides.length)}
focus_ar: exactly 5 light simple Arabic lines for the «ركزوا على الحاجات دي» page: the most important things and the common confusions of THIS lecture.
${HY}
Return JSON only: {"title":"lecture title","intro_ar":"one light simple Arabic sentence about the lecture","high_yield":["7-10 short points, English"],"focus_ar":["3-5 light simple Arabic lines: what to focus on, common confusions"],${slides.length ? '' : '"sections":[{"heading":"..","text":"..","points":[".."],"table":{"head":[".."],"rows":[[".."]]},"focus_ar":".."}],'}"mcqs":[{"q":"..","options":["..",".."],"answer":"A","why":"..","level":"easy"}],"cases":[{"scenario":"..","questions":[".."],"answers":[".."]}],${CHECKS_JSON}}`;
  const j = await ask(SYS_Q, [{ type: 'text', text: ask1 }], 16000, meter, qm);
  if (Array.isArray(j.high_yield)) j.high_yield = j.high_yield.slice(0, 10);
  j.mcqs = (j.mcqs || []).filter(x => x && x.q && (x.options || []).length >= 2 && /^[A-H]$/i.test(String(x.answer || '').trim()) && 'ABCDEFGH'.indexOf(String(x.answer).trim().toUpperCase()) < x.options.length).map(x => ({ ...x, answer: String(x.answer).trim().toUpperCase() }));
  j.mcqs = balance(gradeQs(j.mcqs), title);
  j.cases = (j.cases || []).filter(x => x && x.scenario && (x.questions || []).length);
  return cleanChecks(j, nPages || slides.length);
}
const SYS_Q = 'You are a careful medical educator who writes accurate exam questions. Output JSON only.';
// v2.45 «تنظيف + تلخيص» (no questions): only the intro, the high-yield points and the focus lines after the slides
async function summaryOnly(title, slides, text, meter, qm) {
  const notes = slides.map(s => `#${s.n} ${s.heading || ''}: ${[s.text, ...(s.points || [])].filter(Boolean).join(' | ')}`).join('\n').slice(0, 60000);
  const j = await ask(SYS_Q, [{ type: 'text', text: `Lecture: «${title}».\n\nNotes of the slides:\n${notes}\n\nText of the lecture file:\n${String(text || '').slice(0, 40000)}\n\n${RULES}\n${slides.length ? '' : 'There are no slide pictures: also write a light explanation as 4 to 10 short sections (simple English, 2-3 lines each; light simple Arabic only where a point needs it).\n'}${HY}\nfocus_ar: exactly 5 light simple Arabic lines for the «ركزوا على الحاجات دي» page.\nNO questions in this file.\nReturn JSON only: {"title":"..","intro_ar":"..","high_yield":[".."],"focus_ar":[".."]${slides.length ? '' : ',"sections":[{"heading":"..","text":"..","points":[".."]}]'}}` }], 4000, meter, qm);
  j.high_yield = (j.high_yield || []).slice(0, 10); j.mcqs = []; j.cases = []; j.noq = true; return j;
}
// v2.41 «أسئلة بس» (the default) or «تلخيص وأسئلة»: academy setting, a university can differ, a batch can differ (batch > university > academy)
// v2.45 four kinds of work (cleaning is always done first): clean · questions (clean + questions) · summary (clean + light explanation) · full (clean + questions + explanation)
const MODES = ['clean', 'questions', 'summary', 'full'];
const J0 = k => { try { return JSON.parse(setting(k) || '{}') || {}; } catch { return {}; } };
// batch > university > academy, for the kind of work, the key (main / second) and the model
function pick(key, batchId, uniId, ok) {
  const b = batchId ? J0(key + '_b')[batchId] : null; if (ok(b)) return { v: b, from: 'batch' };
  const u = uniId || (batchId ? uniOfBatch(batchId) : null), um = u ? J0(key + '_u')[u] : null; if (ok(um)) return { v: um, from: 'uni' };
  const a = setting(key); return ok(a) ? { v: a, from: 'academy' } : { v: null, from: 'default' };
}
function modeOf(batchId, uniId) { return pick('guide_mode', batchId, uniId, x => MODES.includes(x)).v || 'questions'; }
// which key + model does the work of this batch; questions on a ChatGPT key always use the fixed questions model (astra), on a Claude key Claude does everything
const Q_OPENAI = () => setting('q_model_openai') || 'gpt-6.3-astra';
function cfgOf(batchId, uniId, forced = null) {
  const CL = require('./claude'), uni = uniId || uniOfBatch(batchId), keyP = pick('guide_key', batchId, uni, x => ['main', 'second'].includes(x)), kc = keyP.v === 'second' ? (CL.aiCfg2 && CL.aiCfg2()) || CL.aiCfg() : CL.aiCfg();
  const modelP = pick('guide_model', batchId, uni, x => typeof x === 'string' && x.trim().length > 1), legacy = modelFor(uni);
  const model = forced || modelP.v || legacy || (kc && kc.model) || null;
  const prov = (model && CL.modelProv(model)) || (kc && kc.provider) || null, hasOA = [CL.aiCfg(), CL.aiCfg2 && CL.aiCfg2()].some(c => c && c.provider === 'openai');
  const qmodel = prov === 'openai' && hasOA ? Q_OPENAI() : model;
  return { mode: modeOf(batchId, uni), mode_from: pick('guide_mode', batchId, uni, x => MODES.includes(x)).from, key: keyP.v || 'main', key_from: keyP.from, model, model_from: forced ? 'forced' : modelP.v ? modelP.from : legacy ? 'uni' : 'key', qmodel, provider: prov || null, uni };
}
function qOnlyPrompt(title, text, nPages, mix) {
  const [q, c] = counts(nPages || Math.ceil((text || '').length / 1200));
  return `Lecture: «${title}».\n\nText of the lecture file (slide by slide):\n${String(text || '').slice(0, 90000)}\n\n${RULES}
${STYLE}
This file is QUESTIONS ONLY (the students study the slides with the doctor's video). Write about ${q} MCQs that cover the whole lecture from start to end (every important slide gets at least one question; answer clearly stated in the lecture, a short "why" that teaches the point) and ${c} NEW clinical case${c > 1 ? 's' : ''} (not copied from the slides) with 2-4 questions each and their answers.
${MCQ_RULES}
${mixText(q, mix)}
${CHECKS(nPages)}
focus_ar: exactly 5 light simple Arabic lines for the «ركزوا على الحاجات دي» page: the most important things and the common confusions of THIS lecture.
If the file has NO medical teaching content to ask about (only a timetable / list of sessions or lectures, an index, a schedule, an announcement, or empty / unreadable pages), do not invent questions about it: return only {"no_content":true,"why":"short reason in English"}.
Return JSON only: {"title":"lecture title","intro_ar":"one light simple Arabic sentence about the lecture","focus_ar":[".."],"mcqs":[{"q":"..","options":["..",".."],"answer":"A","why":"..","level":"easy"}],"cases":[{"scenario":"..","questions":[".."],"answers":[".."]}],${CHECKS_JSON}}`;
}
const NO_CONTENT = 'الملف مفيهوش محتوى علمي يتعمل عليه أسئلة (جدول أو فهرس أو صفحات ماتقريتش). اتبعت من غير أسئلة';
async function qOnly(title, text, nPages, meter, mix, qm = null) {
  const j = await ask(SYS_Q, [{ type: 'text', text: qOnlyPrompt(title, text, nPages, mix) }], 16000, meter, qm);
  if (j && j.no_content) throw err(NO_CONTENT, 422, { nocontent: true }); // v2.46.17 no questions about a timetable (#274)
  return cleanChecks(cleanQs(j, title), nPages);
}
function cleanQs(j, title) {
  j.mcqs = balance(gradeQs((j.mcqs || []).filter(x => x && x.q && (x.options || []).length >= 2 && /^[A-H]$/i.test(String(x.answer || '').trim()) && 'ABCDEFGH'.indexOf(String(x.answer).trim().toUpperCase()) < x.options.length).map(x => ({ ...x, answer: String(x.answer).trim().toUpperCase() }))), title);
  j.cases = (j.cases || []).filter(x => x && x.scenario && (x.questions || []).length); j.slides = []; j.sections = []; j.high_yield = []; j.qonly = true; return j;
}
// v2.46.14 slides that are pictures (no text inside the PDF): the questions-only guide used to get nothing and came out empty (#252).
// 1) OCR on the server (free) · 2) still unreadable → the AI reads the slide pictures (10 at a time) · 3) still nothing → «unread»: no empty guide
const realWords = t => (String(t || '').match(/[A-Za-z\u0600-\u06FF]{3,}/g) || []).length;
async function readPictures(sl, title, meter) {
  const pics = (sl.pages || []).filter(p => realWords(p.text) < 6 && p.file && fs.existsSync(p.file)); if (!pics.length) return { read: 0 };
  try { const DI = require('./docindex'), langs = DI.ocrLangs ? await DI.ocrLangs() : null;
    if (langs && setting('ocr_on') !== '0') for (const p of pics) { try { const t = await sh('tesseract', [p.file, 'stdout', '-l', langs, '--psm', '3'], { timeout: 120e3 }); if (realWords(t) > realWords(p.text)) p.text = String(t).replace(/[ \t]+/g, ' ').trim().slice(0, 2500); } catch { /* next */ } } } catch { /* no OCR */ }
  const still = pics.filter(p => realWords(p.text) < 6), CL = require('./claude');
  const aiOff = () => !CL.enabled() || CL.blocked(); // v2.46.20 the AI stopped (no credit / limit): the pictures were never really tried → the guide waits, it is not «ماتقراش»
  if (still.length && CL.enabled() && !CL.blocked()) for (let i = 0; i < still.length && i < 120; i += 10) {
    const part = still.slice(i, i + 10), content = [];
    for (const p of part) { content.push({ type: 'text', text: `Slide ${p.n}:` }); content.push({ type: 'image', source: { type: 'base64', media_type: /\.png$/.test(p.file) ? 'image/png' : 'image/jpeg', data: fs.readFileSync(p.file).toString('base64') } }); }
    content.push({ type: 'text', text: `Lecture «${title}». Copy the text written on each slide picture above (titles, bullets, table cells, labels on figures), as it is. Do not explain, do not add anything. A slide with nothing readable: empty text. JSON only: {"slides":[{"n":${part[0].n},"text":"..."}]}` });
    const t = await CL.ask('You copy the text from lecture slide pictures exactly. JSON only.', [{ role: 'user', content }], 300 * part.length + 800, { timeout: 300e3, meter, kind: 'guide', what: 'قراية سلايدات صور', ref: meter && meter.ref }).catch(() => null);
    const j = parse(t) || {}; for (const x of j.slides || []) { const p = part.find(q => q.n === Number(x.n)); if (p && realWords(x.text) > realWords(p.text)) p.text = String(x.text).slice(0, 2500); }
  }
  const left = pics.filter(p => realWords(p.text) < 6).length;
  return { read: pics.length - left, left, all: (sl.pages || []).length, aiOff: left > 0 && aiOff() };
}
// a guide with nothing in it (no questions, no cases, no slide notes) is never used
const guideEmpty = j => { const o = typeof j === 'string' ? (() => { try { return JSON.parse(j || '{}'); } catch { return {}; } })() : (j || {});
  return !((o.mcqs || []).length || (o.cases || []).length || (o.sections || []).length || (o.slides || []).some(x => x && (x.heading || x.text || (x.points || []).length))); };
const pagesText = sl => (sl.pages || []).length ? sl.pages.map(p => `[Slide ${p.n}] ${String(p.text || '').replace(/\s+/g, ' ').trim()}`).join('\n') + (sl.text && sl.pages.every(p => !p.text) ? '\n' + sl.text : '') : String(sl.text || '');

/* ---------- 3. the two PDFs ---------- */
const imgData = f => `data:${/\.png$/.test(f) ? 'image/png' : 'image/jpeg'};base64,${fs.readFileSync(f).toString('base64')}`;
async function render(g, j, meta) {
  const H = require('./htmlpdf'), AC = require('./autocoord'), files = g.dir && fs.existsSync(g.dir) ? fs.readdirSync(g.dir).filter(f => /^s-\d+\.(jpg|png)$/.test(f)) : [];
  const byN = new Map(files.map(f => [parseInt(f.slice(2)), path.join(g.dir, f)]));
  for (const f of g.dir && fs.existsSync(g.dir) ? fs.readdirSync(g.dir).filter(f => /^h-\d+\.jpg$/.test(f)) : []) byN.set(parseInt(f.slice(2)), path.join(g.dir, f)); // v2.46.16 full quality when we have it
  const doc = { ...j, slides: (j.slides || []).map(s => ({ ...s, img: byN.has(s.n) ? imgData(byN.get(s.n)) : null })).filter(s => s.img) };
  const stem0 = path.join(dataDir(), `a${D.aid()}-g${g.id}`), orig = g.dir && path.join(g.dir, 'orig.pdf');
  try { if (fs.existsSync(stem0 + '-doctor.pptx')) fs.unlinkSync(stem0 + '-doctor.pptx'); } catch { /* */ }
  // v2.46.17 «Lecture + Questions»: the doctor's file exactly as it is (same pages, same size), the questions added as pages of the same size
  let qok = false; if (j.qonly && orig && fs.existsSync(orig)) { const Q = require('./qfile');
    try { await Q.buildPdf(orig, j, stem0 + '-doctor.pdf'); qok = true;
      // v2.46.19 the platform copy is never the doctor's clean copy: a first page + the logo + the Telegram contact (only if that fails, the clean copy)
      const br = AC.brandOf(), title = require('./clean').cleanTitle(j.title || g.title || '');
      try { await Q.brandPdf(stem0 + '-doctor.pdf', stem0 + '-platform.pdf', { ...br, title, chips: (meta && meta.chips) || [], verse: H.verseFor(String(g.id) || title) }); } catch (e) { console.error('guide brand', e.message); try { require('./health').log('guide', `نسخة المنصة (صفحة البداية واللوجو) ماتعملتش لـ «${String(j.title || g.title || '').slice(0, 80)}»: ${String(e.message).slice(0, 200)}`); } catch { /* */ } fs.copyFileSync(stem0 + '-doctor.pdf', stem0 + '-platform.pdf'); } } catch (e) { console.error('guide q-pages', e.message); } } // a locked / broken PDF → the old way below
  if (qok) {
    // the owner chose the PDF way for every file (a PowerPoint comes back as a PDF of its own slides + the question pages)
    return { doc_path: stem0 + '-doctor.pdf', pub_path: stem0 + '-platform.pdf' }; }
  const base = { ...AC.brandOf(), title: require('./clean').cleanTitle(j.title || g.title || ''), chips: meta.chips || [], seed: String(g.id) };
  const docPdf = await H.render(H.bookHtml(doc, { ...base, clean: true })), pubPdf = await H.render(H.bookHtml(doc, base));
  const stem = path.join(dataDir(), `a${D.aid()}-g${g.id}`); fs.writeFileSync(stem + '-doctor.pdf', docPdf); fs.writeFileSync(stem + '-platform.pdf', pubPdf);
  return { doc_path: stem + '-doctor.pdf', pub_path: stem + '-platform.pdf' };
}

/* ---------- 4. the whole job ---------- */
// tokens of one lecture (approximate): the explanation part grows with the slides, the questions part is almost fixed
const tokensOf = n => ({ ein: n * 1400 + Math.ceil(n / CHUNK) * 1500, eout: n * 300, qin: Math.min(n, 60) * 200 + 3500, qout: 4500 + n * 40 });
function priceUsd(model, tin, tout) { const CL = require('./claude'), [pi, po] = CL.priceOf(model); return (tin * pi + tout * po) / 1e6; }
// USD / EGP before doing anything; explain model (per university) + questions on the academy model
function estimate(nSlides, explainModel, kind = 'full', qModel = null) {
  const CL = require('./claude'), c = CL.aiCfg(), main = qModel || (c ? c.model : ''), em = explainModel || main, t = tokensOf(nSlides), rate = Number(setting('usd_egp') || 55);
  if (kind === 'clean') return { kind, usd: 0, egp: 0, slides: nSlides, explain_usd: 0, questions_usd: 0, explain_model: null, questions_model: null };
  const e = kind === 'questions' ? 0 : priceUsd(em, t.ein, t.eout), q = kind === 'summary' ? priceUsd(main, 6000, 1500) : priceUsd(main, t.qin, t.qout), usd = e + q, r2 = x => Math.round(x * 100) / 100;
  return { kind, usd: r2(usd), egp: Math.round(usd * rate), slides: nSlides, explain_usd: r2(e), questions_usd: r2(q), explain_model: em, questions_model: main };
}
// the university's explanation model (settings), else the academy model
function modelFor(uniId) { let m = {}; try { m = JSON.parse(setting('guide_models') || '{}') || {}; } catch { /* */ } return (uniId && m[uniId]) || null; }
function uniOfBatch(bid) { const b = bid ? one('SELECT university_id FROM batches WHERE id=?', bid) : null; return b ? b.university_id : null; }
const get = id => { ensure(); return one('SELECT * FROM guides WHERE id=?', id); };
// opts: { buf, name, mime, title, chips, lfile_id, lecture_id, bigOk }
// the guide this file / lecture already has (done with its PDF, or being made now). Left «working» by a restart → marked stopped (it starts over)
function existingGuide(o) { ensure(); const w = o.lfile_id ? ['lfile_id=?', o.lfile_id] : o.lecture_id ? ['(lecture_id=? OR lfile_id IN (SELECT id FROM lfiles WHERE lecture_id=?))', o.lecture_id, o.lecture_id] : null; if (!w) return null;
  let ex = null; try { ex = one(`SELECT * FROM guides WHERE ${w[0]} AND status IN ('working','batch','done') ORDER BY id DESC`, ...w.slice(1)); } catch { return null; }
  if (ex && ex.status === 'done' && !(ex.pub_path && fs.existsSync(ex.pub_path))) return null;
  // v2.46.21 a guide «being made» for too long is stuck, not busy (it used to make «كمّل تلقائي» do nothing at all)
  if (ex && ex.status === 'working' && BUILDING.has(ex.id) && Date.now() - (ex.updated_at || ex.created_at) > 40 * 60e3) BUILDING.delete(ex.id);
  if (ex && ex.status === 'batch' && Date.now() - (ex.updated_at || ex.created_at) > 8 * 3600e3) { run("UPDATE guides SET status='error', error='الطابور اتأخر أكتر من 8 ساعات، اتعمل من تاني', updated_at=? WHERE id=?", Date.now(), ex.id); return null; }
  if (ex && ex.status === 'working' && !BUILDING.has(ex.id)) { run("UPDATE guides SET status='error', error='وقف في النص، اتعمل من تاني', updated_at=? WHERE id=?", Date.now(), ex.id); return null; }
  return ex; }
const BUILDING = new Set(); // v2.46.10 guides being made right now in this process (one «working» left from before a restart is stuck, not busy)
async function build(opts) { try { return await build0(opts); } finally { if (opts && opts._gid) BUILDING.delete(opts._gid); } }
async function build0(opts) {
  ensure(); const CL = require('./claude'); if (!CL.enabled()) throw err('مفتاح الـ AI مش متظبط');
  if (CL.blocked()) throw err('مفتاح الـ AI واقف', 503, { held: true });
  if (CL.kindBlocked && CL.kindBlocked('guide')) throw err('حد ملفات المحاضرات للشهر ده خلص (الإعدادات ← الذكاء الاصطناعي)', 503, { held: true });
  const buf = opts.buf; if (!buf || !buf.length) throw err('مفيش ملف للمحاضرة');
  const cfg = cfgOf(opts.batch_id, opts.uni_id, opts.model ? String(opts.model).slice(0, 60) : null), kind = MODES.includes(opts.mode) ? opts.mode : cfg.mode;
  if (kind === 'clean') throw err('الدفعة دي متظبطة على «تنظيف بس»: مفيش دليل يتعمل', 400, { cleanOnly: true });
  // v2.46.10 one guide per lecture: one already done / being made → that one (a second one only with opts.again: a reason, approved)
  if (!opts.again) { const ex = existingGuide(opts); if (ex) return { ...ex, existing: true, busy: ex.status !== 'done' }; }
  const fresh = !!(opts.fresh || opts.model); // v2.45 «جرّب بموديل تاني» really makes it again (no old guide, no saved slide notes)
  const h = sha(buf), T = Date.now(), old = fresh ? null : one("SELECT * FROM guides WHERE sha=? AND status='done' AND doc_path IS NOT NULL AND COALESCE(kind,'full')=? ORDER BY id DESC", h, kind);
  if (old && fs.existsSync(old.doc_path) && fs.existsSync(old.pub_path) && kind === 'questions') { // v2.46.21 the same file as before: its questions are kept (no AI), the files are made again in today's layout (the doctor's pages + the questions; the platform copy with its first page and logo)
    let oj = null; try { oj = JSON.parse(old.json || 'null'); } catch { /* */ }
    if (oj && (oj.qonly || (oj.mcqs || []).length)) {
      const id = Number(run("INSERT INTO guides(sha,lfile_id,lecture_id,title,status,kind,slides,json,cost,reused_from,created_at,updated_at) VALUES(?,?,?,?,'working',?,?,?,0,?,?,?)", h, opts.lfile_id || null, opts.lecture_id || null, opts.title || old.title, kind, old.slides, old.json, old.id, T, T).lastInsertRowid);
      const dir = path.join(dataDir(), `a${D.aid()}-g${id}`); fs.mkdirSync(dir, { recursive: true }); run('UPDATE guides SET dir=? WHERE id=?', dir, id); BUILDING.add(id);
      try { const sl = await slidesOf(buf, opts.name, opts.mime, dir), j = { ...oj, qonly: true, slides: sl.pages.map(p => ({ n: p.n })) }; j.checks = cleanChecks(j, sl.pages.length).checks;
        const paths = await render({ id, dir, title: opts.title || old.title }, j, opts);
        run("UPDATE guides SET status='done', slides=?, json=?, doc_path=?, pub_path=?, error=NULL, updated_at=? WHERE id=?", sl.pages.length, JSON.stringify(j), paths.doc_path, paths.pub_path, Date.now(), id);
        return { ...get(id), reused: true };
      } catch (e) { run("UPDATE guides SET status='error', error=?, updated_at=? WHERE id=?", 'إعادة عمل الدليل بالشكل الجديد: ' + String(e.message).slice(0, 200), Date.now(), id); /* falls through: a new guide is made */ } finally { BUILDING.delete(id); }
    }
  } else if (old && fs.existsSync(old.doc_path) && fs.existsSync(old.pub_path)) { // same lecture file as before: reuse it (no cost)
    const id = Number(run("INSERT INTO guides(sha,lfile_id,lecture_id,title,status,slides,json,dir,doc_path,pub_path,cost,reused_from,created_at,updated_at) VALUES(?,?,?,?,'done',?,?,?,?,?,0,?,?,?)", h, opts.lfile_id || null, opts.lecture_id || null, opts.title || old.title, old.slides, old.json, old.dir, old.doc_path, old.pub_path, old.id, T, T).lastInsertRowid);
    return { ...get(id), reused: true };
  }
  if (!fresh && !opts.again && one("SELECT id FROM guides WHERE sha=? AND status='unread' AND COALESCE(kind,'full')=?", h, kind)) throw err('الملف ده ماتقراش قبل كده (صفحاته صور). ابعت نسخة تانية تتقري: PDF من الباوربوينت نفسه', 422, { unread: true, known: true }); // v2.46.14 never paid twice for a file nobody can read
  // v2.46.16 the AI didn't answer this same file a few minutes ago: no new try (and no new guide) every minute, it's tried again after 20 minutes
  if (!fresh && !opts.again) { const lastErr = one("SELECT error FROM guides WHERE sha=? AND status='error' AND COALESCE(kind,'full')=? AND updated_at>? AND error LIKE '%مش بيرد%' ORDER BY id DESC", h, kind, T - 20 * 60e3); if (lastErr) throw err(lastErr.error, 503); }
  if (!fresh && !opts.again && one("SELECT id FROM guides WHERE sha=? AND status='error' AND COALESCE(kind,'full')=? AND error=?", h, kind, NO_CONTENT)) throw err(NO_CONTENT, 422, { nocontent: true }); // v2.46.17 never paid twice
  const id = Number(run("INSERT INTO guides(sha,lfile_id,lecture_id,title,status,kind,created_at,updated_at) VALUES(?,?,?,?,'working',?,?,?)", h, opts.lfile_id || null, opts.lecture_id || null, opts.title || '', kind, T, T).lastInsertRowid); BUILDING.add(id); opts._gid = id;
  const dir = path.join(dataDir(), `a${D.aid()}-g${id}`); fs.mkdirSync(dir, { recursive: true }); run('UPDATE guides SET dir=? WHERE id=?', dir, id);
  const meter = { ref: opts.title || '' }, mq = { ref: opts.title || '' }, uni = cfg.uni, em = cfg.model, qm = cfg.qmodel,
    main = (CL.aiCfg() || {}).model, stats = { lib: 0, text: 0 };
  run('UPDATE guides SET uni_id=?, model_explain=? WHERE id=?', uni || null, em || main || null, id);
  try {
    const sl = await slidesOf(buf, opts.name, opts.mime, dir); run('UPDATE guides SET slides=? WHERE id=?', sl.pages.length, id);
    if (!sl.pages.length && !String(sl.text || '').trim()) throw err('الملف مفيهوش سلايدات ولا كلام أقدر أقراه');
    const title = opts.title || 'Lecture';
    if (kind === 'questions') { // v2.41 questions only: text of the slides → MCQs + new cases (cheap: one call, no pictures)
      const rp = await readPictures(sl, title, mq); // v2.46.14
      if (rp.all && rp.aiOff && realWords(pagesText(sl)) < Math.max(20, rp.all * 3)) throw err('مفتاح الـ AI واقف: صفحات الملف صور ومستنية تتقري أول ما المفتاح يرجع', 503, { held: true }); // v2.46.20 never «ماتقراش» because the AI was down
      if (rp.all && realWords(pagesText(sl)) < Math.max(20, rp.all * 3)) throw err(`صفحات الملف صور ومقدرتش أقراها (${rp.left} من ${rp.all}). ابعت نسخة تانية: PDF من الباوربوينت نفسه`, 422, { unread: true });
      if (opts.batch && CL.canBatch()) { const ctx = { qonly: true, mix: mixFor(uni), title, text: pagesText(sl).slice(0, 150000), pages: sl.pages.map(p => ({ n: p.n })), opts: { chips: opts.chips, lecture_id: opts.lecture_id } };
        const bid = await CL.batchSubmit([{ id: 'wrap', system: sysOf(SYS_Q), content: [{ type: 'text', text: qOnlyPrompt(title, ctx.text, sl.pages.length, ctx.mix) }], maxTokens: 16000 }]);
        run("UPDATE guides SET status='batch', mode='batch', phase='wrap', batch_id=?, ctx=?, updated_at=? WHERE id=?", bid, JSON.stringify(ctx), Date.now(), id); return { ...get(id), batch: true }; }
      const j = await qOnly(title, pagesText(sl), sl.pages.length, mq, mixFor(uni), qm); j.title = j.title || title; polish(j); require('./autocoord').scrub(j);
      j.slides = sl.pages.map(p => ({ n: p.n })); // the clean slides as they are, the questions after them (doctor: clean copy · platform: our logo)
      const paths = await render({ id, dir, title }, j, opts), cost = mq.cost || 0;
      run("UPDATE guides SET status='done', json=?, doc_path=?, pub_path=?, cost=?, cost_explain=0, cost_q=?, tin=?, tout=?, title=?, error=NULL, updated_at=? WHERE id=?", JSON.stringify(j), paths.doc_path, paths.pub_path, cost, cost, mq.tin || 0, mq.tout || 0, j.title, Date.now(), id);
      return get(id);
    }
    if (sl.pages.length > BIG() && !opts.bigOk) { run("UPDATE guides SET status='big' WHERE id=?", id); return { ...get(id), big: true, estimate: estimate(sl.pages.length, em) }; }
    if (opts.batch && CL.canBatch()) return await batchStart(id, sl, title, opts, { model: em, main, diagMain: setting('guide_diag_main') === '1' });
    const slides = sl.pages.length ? await notesFor(sl.pages, title, meter, { model: em, main, diagMain: setting('guide_diag_main') === '1' && !['forced', 'batch'].includes(cfg.model_from), stats, noLib: fresh }) : [];
    const j = await wrapUp(title, slides, sl.text, sl.pages.length, mq, mixFor(uni), qm, kind === 'summary'); j.slides = slides; j.title = j.title || title; polish(j);
    if ((stats.miss || []).length) j.miss = stats.miss;
    require('./autocoord').scrub(j);
    const paths = await render({ id, dir, title }, j, opts);
    const cost = (meter.cost || 0) + (mq.cost || 0);
    run("UPDATE guides SET status='done', json=?, doc_path=?, pub_path=?, cost=?, cost_explain=?, cost_q=?, tin=?, tout=?, lib_hits=?, text_slides=?, title=?, error=NULL, updated_at=? WHERE id=?", JSON.stringify(j), paths.doc_path, paths.pub_path, cost, meter.cost || 0, mq.cost || 0, (meter.tin || 0) + (mq.tin || 0), (meter.tout || 0) + (mq.tout || 0), stats.lib, stats.text, j.title, Date.now(), id);
    return get(id);
  } catch (e) {
    run("UPDATE guides SET status=?, error=?, cost=?, updated_at=? WHERE id=?", e.held ? 'held' : e.unread ? 'unread' : 'error', String(e.message).slice(0, 300), (meter.cost || 0) + (mq.cost || 0), Date.now(), id);
    if (e.unread) unreadTell(opts, e.message).catch(() => null); // v2.46.14 a file of pictures nobody could read: ⚪ + the follower sends a readable copy
    try { require('./health').log('guide', `دليل #${id} «${opts.title || ''}»: ${e.message}`); } catch { /* optional */ }
    if (e.stop) try { const spent = (meter.cost || 0) + (mq.cost || 0); require('./bot').sendAdmin(`📘 مسؤول التلخيص وقف في «${opts.title || ''}»\n${e.message}\nاتصرف عليه ≈ ${Math.round(spent * 100) / 100}$ ومش هيتجرب تاني لوحده.`).catch(() => null); } catch { /* optional */ }
    throw e;
  }
}
/* ---------- v2.40 archive guides through the Batch API (half price, ready within 24h) ---------- */
async function batchStart(id, sl, title, opts, o) {
  const stats = { lib: 0, text: 0 }, { got, todo } = libLookup(sl.pages, stats), reqs = [];
  chunksOf(todo).forEach((part, k) => reqs.push({ id: `n${k}`, system: sysOf(SYS_NOTES), content: notesPrompt(part, title), maxTokens: notesTokens(part.length), model: chunkModel(part, o) || undefined }));
  const ctx = { mix: mixFor(opts.uni_id || uniOfBatch(opts.batch_id)), title, text: String(sl.text || '').slice(0, 150000), pages: sl.pages.map(p => ({ n: p.n, file: p.file, key: p.key, text: p.text, textOnly: p.textOnly })), parts: chunksOf(todo).map(pt => pt.map(p => p.n)), models: reqs.map(r => r.model || null), got: [...got.values()], stats, opts: { chips: opts.chips || [], lecture_id: opts.lecture_id || null, lfile_id: opts.lfile_id || null } };
  if (!reqs.length) { ctx.phase = 'wrap'; const bid = await require('./claude').batchSubmit([wrapReq(ctx)]); run("UPDATE guides SET status='batch', mode='batch', phase='wrap', batch_id=?, ctx=?, updated_at=? WHERE id=?", bid, JSON.stringify(ctx), Date.now(), id); return { ...get(id), batch: true }; }
  const bid = await require('./claude').batchSubmit(reqs);
  run("UPDATE guides SET status='batch', mode='batch', phase='notes', batch_id=?, ctx=?, updated_at=? WHERE id=?", bid, JSON.stringify(ctx), Date.now(), id);
  return { ...get(id), batch: true };
}
function wrapPrompt(title, slides, text, nPages, mix = mixFor(null)) { // same words as wrapUp (kept in one place)
  const [q, c] = counts(nPages || Math.ceil((text || '').length / 1200));
  const notes = slides.map(s => `#${s.n} ${s.heading || ''}: ${[s.text, ...(s.points || [])].filter(Boolean).join(' | ')}`).join('\n').slice(0, 60000);
  return `Lecture: «${title}».\n\nExplanation of the slides:\n${notes}\n\nText of the lecture file:\n${String(text || '').slice(0, 60000)}\n\n${RULES}\n${slides.length ? '' : 'There are no slide pictures: also write the explanation itself as 4 to 10 sections.\n'}${STYLE}\nWrite about ${q} MCQs (answer clearly stated in the lecture, a short "why") and ${c} clinical case${c > 1 ? 's' : ''} with 2-4 questions each and their answers.\n${MCQ_RULES}\n${mixText(q, mix)}\n${CHECKS(nPages || slides.length)}\nfocus_ar: exactly 5 light simple Arabic lines for the «ركزوا على الحاجات دي» page.\nReturn JSON only: {"title":"lecture title","intro_ar":"..","high_yield":[".."],"focus_ar":[".."],${slides.length ? '' : '"sections":[{"heading":"..","text":"..","points":[".."]}],'}"mcqs":[{"q":"..","options":["..",".."],"answer":"A","why":"..","level":"easy"}],"cases":[{"scenario":"..","questions":[".."],"answers":[".."]}],${CHECKS_JSON}}`;
}
const wrapReq = ctx => ({ id: 'wrap', system: sysOf(SYS_Q), content: [{ type: 'text', text: wrapPrompt(ctx.title, ctx.slides || [], ctx.text, ctx.pages.length, ctx.mix || mixFor(null)) }], maxTokens: 16000 });
async function batchTick() {
  ensure(); const CL = require('./claude');
  if (!setting('v24614_empty')) { run("INSERT INTO settings(key,value) VALUES('v24614_empty',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(Date.now())); // v2.46.14 the empty guides made before (#252): taken off their lectures
    for (const g of all("SELECT id, json, lfile_id, title FROM guides WHERE status='done'")) { if (!guideEmpty(g.json)) continue; run("UPDATE guides SET status='empty', error='الدليل طلع فاضي (اتعمل قبل قراية الصور)' WHERE id=?", g.id); // 'empty' (not 'unread'): it is made again once, now reading the pictures
      for (const l of all('SELECT id FROM lectures WHERE guide_id=? AND uploaded_at IS NULL', g.id)) { run('UPDATE lectures SET guide_id=NULL, ai_sum=NULL, sum_path=NULL WHERE id=?', l.id); await unreadTell({ lecture_id: l.id, lfile_id: g.lfile_id, title: g.title }, 'الدليل اللي اتعمل كان فاضي (صفحات الملف صور ماتقريتش)، اتشال، وهيتعمل تاني بقراية الصور. لو برضو ماتقراش هيوصلك', '').catch(() => null); } } }
  // v2.40 platform copies made before the lighter watermark were 5-15 MB: make them again (no AI, one per run)
  try { const big = all("SELECT id, pub_path, dir FROM guides WHERE status='done' AND reused_from IS NULL AND pub_path IS NOT NULL AND COALESCE(mode,'')<>'v240' ORDER BY id DESC LIMIT 20").find(g => { try { return fs.statSync(g.pub_path).size > 5e6 && g.dir && fs.existsSync(g.dir); } catch { return false; } });
    if (big) { await rerender(big.id); run("UPDATE guides SET mode='v240' WHERE id=?", big.id); for (const l of all('SELECT id FROM lectures WHERE guide_id=?', big.id)) run('UPDATE lectures SET sum_path=? WHERE id=?', get(big.id).pub_path, l.id); } } catch (e) { console.error('guide shrink', e.message); }
  // v2.46.19 «Lecture + Questions» made by 2.46.17/18: the platform copy was the doctor's clean copy (no first page, no logo, no contact) → made again from it (no AI, 3 per run)
  try { let tried = []; try { tried = JSON.parse(setting('v24619_brand') || '[]'); } catch { /* */ } const same = g => { try { if (!fs.existsSync(g.doc_path)) return false; return g.doc_path === g.pub_path || !fs.existsSync(g.pub_path) || fs.statSync(g.doc_path).size === fs.statSync(g.pub_path).size; } catch { return false; } }; // v2.46.21 also: the platform copy missing / the same file
    for (const g of all("SELECT * FROM guides WHERE status='done' AND doc_path IS NOT NULL AND pub_path IS NOT NULL AND created_at>=? ORDER BY id DESC LIMIT 200", Date.now() - 30 * 864e5).filter(g => isQ(g) && !tried.includes(g.id) && same(g)).slice(0, 3)) {
      tried.push(g.id); run("INSERT INTO settings(key,value) VALUES('v24619_brand',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(tried.slice(-500)));
      await rebrand(g).catch(e => { console.error('guide rebrand', g.id, e.message); try { require('./health').log('guide', `نسخة المنصة لدليل #${g.id} ماتعملتش تاني: ${String(e.message).slice(0, 200)}`); } catch { /* */ } }); } } catch (e) { console.error('guide rebrand', e.message); }
  for (const g of all("SELECT * FROM guides WHERE status='batch' AND batch_id IS NOT NULL ORDER BY id LIMIT 5")) {
    const ctx = JSON.parse(g.ctx || '{}'), meter = { ref: g.title };
    try {
      const r = await CL.batchPoll(g.batch_id, { meter, ref: g.title }); if (!r) continue;
      run('UPDATE guides SET cost=COALESCE(cost,0)+?, tin=COALESCE(tin,0)+?, tout=COALESCE(tout,0)+? WHERE id=?', meter.cost || 0, meter.tin || 0, meter.tout || 0, g.id);
      if (g.phase === 'notes') {
        const got = new Map((ctx.got || []).map(x => [x.n, x])); let miss = [];
        ctx.parts.forEach((nums, k) => { const res = r.results[`n${k}`], j = res && parse(res.text); if (!j) { miss.push(k); return; } const by = new Map((j.slides || []).map(x => [Number(x.n), x])); libSave(ctx.pages.filter(p => nums.includes(p.n)), by, ctx.models[k]); for (const [n, v] of by) got.set(n, v); });
        if (miss.length) { const pages = ctx.pages.filter(p => miss.some(k => ctx.parts[k].includes(p.n))), lost = []; for (const part of chunksOf(pages)) await notesCall(part, ctx.title, meter, ctx.models[0] || null, got, lost); } // the few that failed: normal call (split, never repeated)
        ctx.slides = mergeNotes(ctx.pages, got); const bid = await CL.batchSubmit([wrapReq(ctx)]);
        run("UPDATE guides SET phase='wrap', batch_id=?, ctx=?, cost_explain=COALESCE(cost_explain,0)+?, updated_at=? WHERE id=?", bid, JSON.stringify(ctx), meter.cost || 0, Date.now(), g.id); continue;
      }
      let j = r.results.wrap && parse(r.results.wrap.text);
      if (ctx.qonly && j && j.no_content) { run("UPDATE guides SET status='error', error=?, ctx=NULL, updated_at=? WHERE id=?", NO_CONTENT, Date.now(), g.id); continue; }
      if (ctx.qonly) { j = j ? cleanChecks(cleanQs(j, ctx.title), (ctx.pages || []).length) : await qOnly(ctx.title, ctx.text, ctx.pages.length, meter, ctx.mix); j.slides = (ctx.pages || []).map(p => ({ n: p.n })); }
      else if (!j) j = await wrapUp(ctx.title, ctx.slides || [], ctx.text, ctx.pages.length, meter, ctx.mix);
      else if (!ctx.qonly) { j.mcqs = balance(gradeQs(j.mcqs || []).filter(x => x && x.q && (x.options || []).length >= 2 && /^[A-H]$/i.test(String(x.answer || '').trim())).map(x => ({ ...x, answer: String(x.answer).trim().toUpperCase() })), ctx.title); j.cases = (j.cases || []).filter(x => x && x.scenario && (x.questions || []).length); cleanChecks(j, (ctx.pages || []).length); }
      if (!ctx.qonly) j.slides = ctx.slides || []; j.title = j.title || ctx.title; polish(j); require('./autocoord').scrub(j);
      const paths = await render(g, j, ctx.opts || {});
      run("UPDATE guides SET status='done', json=?, doc_path=?, pub_path=?, cost_q=?, lib_hits=?, text_slides=?, title=?, ctx=NULL, error=NULL, updated_at=? WHERE id=?", JSON.stringify(j), paths.doc_path, paths.pub_path, meter.cost || 0, (ctx.stats || {}).lib || 0, (ctx.stats || {}).text || 0, j.title, Date.now(), g.id);
      const lid = g.lecture_id || (ctx.opts || {}).lecture_id; if (lid) attach(g.id, lid);
      try { if (g.lfile_id) { const f = one('SELECT * FROM lfiles WHERE id=?', g.lfile_id); if (f && !f.guide_id) { run('UPDATE lfiles SET guide_id=? WHERE id=?', g.id, f.id); } } } catch { /* */ }
      try { require('./bot').sendAdmin(`📘 دليل «${j.title}» خلص (Batch) · التكلفة ≈ ${Math.round((get(g.id).cost || 0) * 100) / 100}$`).catch(() => null); } catch { /* */ }
    } catch (e) {
      if (e.held) continue; run("UPDATE guides SET status='error', error=? WHERE id=?", String(e.message).slice(0, 300), g.id);
      try { require('./health').log('guide', `دليل Batch #${g.id}: ${e.message}`); } catch { /* */ }
    }
  }
}

/* ---------- v2.40 «تعليمات مسؤول التلخيص»: learned from corrections, the owner approves each rule ---------- */
function rulesView() { ensure(); return { text: rulesText(), cap: RULES_CAP, props: all("SELECT p.*, u.name by_name FROM rule_props p LEFT JOIN users u ON u.id=p.by_id WHERE p.status='pending' ORDER BY p.id DESC LIMIT 50"), learned: all("SELECT * FROM rule_props WHERE status='approved' ORDER BY id DESC LIMIT 20") }; }
function setRules(text) { const t = String(text || '').trim(); if (t.length > RULES_CAP) throw err(`التعليمات أطول من الحد (${RULES_CAP} حرف). اختصرها.`); run("INSERT INTO settings(key,value) VALUES('sum_rules',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", t); return rulesView(); }
// a correction → one short general rule (cheap model); falls back to the correction itself
async function propose(src, ref, byId, note) {
  ensure(); note = String(note || '').trim(); if (!note) return null; let text = note.slice(0, 300);
  try { const CL = require('./claude'), c = CL.aiCfg(); if (c) { const cheap = c.provider === 'openai' ? 'gpt-4.1-mini' : 'claude-haiku-4-5';
    const t = await CL.ask('You turn one correction of a medical lecture guide into ONE short general instruction for future guides (Egyptian Arabic or English, max 25 words). If the correction is only about this one lecture (a single wrong fact) reply exactly: SKIP', [{ role: 'user', content: note.slice(0, 1500) }], 120, { model: cheap, kind: 'rules', what: 'تعليمات مسؤول التلخيص' });
    if (t && /^SKIP\b/i.test(t.trim())) return null; if (t) text = t.trim().replace(/^["'-•\s]+|["']$/g, '').slice(0, 300); } } catch { /* raw note */ }
  if (one("SELECT 1 FROM rule_props WHERE text=? AND status IN ('pending','approved')", text)) return null;
  return Number(run('INSERT INTO rule_props(text,src,ref,by_id,at) VALUES(?,?,?,?,?)', text, src, ref || null, byId || null, Date.now()).lastInsertRowid);
}
function decideProp(u, id, ok, text) {
  ensure(); const p = one('SELECT * FROM rule_props WHERE id=?', id); if (!p || p.status !== 'pending') throw err('الاقتراح مش موجود', 404);
  if (ok) { const t = String(text || p.text).trim().slice(0, 300), cur = rulesText(), next = (cur ? cur + '\n' : '') + '- ' + t; if (next.length > RULES_CAP) throw err('التعليمات وصلت للحد. اختصر الموجود الأول.'); setRules(next); run("UPDATE rule_props SET status='approved', text=?, done_by=?, done_at=? WHERE id=?", t, u.id, Date.now(), id); }
  else run("UPDATE rule_props SET status='rejected', done_by=?, done_at=? WHERE id=?", u.id, Date.now(), id);
  return rulesView();
}
// what the owner changed by hand in a guide → a correction text
function diffNote(a, b) {
  const out = []; const sa = new Map((a.slides || []).map(x => [x.n, x])); for (const x of b.slides || []) { const o = sa.get(x.n); if (!o) continue; const t0 = JSON.stringify([o.heading, o.text, o.points, o.focus_ar]), t1 = JSON.stringify([x.heading, x.text, x.points, x.focus_ar]); if (t0 !== t1) out.push(`slide ${x.n}: before ${t0.slice(0, 300)} → after ${t1.slice(0, 300)}`); if (out.length >= 6) break; }
  if (JSON.stringify(a.mcqs || []) !== JSON.stringify(b.mcqs || [])) out.push('the MCQs were edited');
  return out.join('\n');
}
// the platform copy again (new logo / style / name) from the saved slides + text, no AI
// v2.46.19 only the platform copy, from the doctor's «Lecture + Questions» PDF: first page + logo + Telegram contact (no AI)
async function rebrand(g) { const Q = require('./qfile'), H = require('./htmlpdf'), AC = require('./autocoord'), f = g.lfile_id ? one('SELECT subject_name, subject_id, type FROM lfiles WHERE id=?', g.lfile_id) : null;
  const chips = f ? [f.subject_name || (f.subject_id ? (one('SELECT name FROM subjects WHERE id=?', f.subject_id) || {}).name : null), f.type === 'practical' ? 'Practical' : f.type === 'revision' ? 'Revision' : null].filter(Boolean) : [];
  if (!g.pub_path || g.pub_path === g.doc_path) { g.pub_path = String(g.doc_path).replace(/-doctor\.pdf$/, '') + '-platform.pdf'; run('UPDATE guides SET pub_path=? WHERE id=?', g.pub_path, g.id); for (const l of all('SELECT id FROM lectures WHERE guide_id=?', g.id)) run('UPDATE lectures SET sum_path=? WHERE id=?', g.pub_path, l.id); }
  const title = require('./clean').cleanTitle(g.title || ''), tmp = g.pub_path + '.new.pdf'; let j = {}; try { j = JSON.parse(g.json || '{}'); } catch { /* */ }
  await Q.brandPdf(g.doc_path, tmp, { ...AC.brandOf(), title: require('./clean').cleanTitle(j.title || title), chips, verse: H.verseFor(String(g.id)) }); fs.renameSync(tmp, g.pub_path); return true; }
// v2.46.21 a «Lecture + Questions» guide made before 2.46.17 (the old shrunk-slides layout: no copy of the doctor's own file kept) is never sent as it is:
// its questions are kept and the files are made again from the lecture file in today's layout (no AI)
const oldLayout = g => { try { const j = JSON.parse(g.json || '{}'); return isQ(g) && !!j.qonly && !(g.dir && fs.existsSync(path.join(g.dir, 'orig.pdf'))); } catch { return false; } };
async function relayoutIfOld(gid, buf, name, mime) {
  const g = get(gid); if (!g || g.status !== 'done' || !oldLayout(g) || !buf) return false;
  const dir = path.join(dataDir(), `a${D.aid()}-g${gid}-v2${Date.now()}`); fs.mkdirSync(dir, { recursive: true });
  const sl = await slidesOf(buf, name, mime, dir), j = { ...JSON.parse(g.json), qonly: true, slides: sl.pages.map(p => ({ n: p.n })) }; j.checks = cleanChecks(j, sl.pages.length).checks;
  const p = await render({ id: gid, dir, title: g.title }, j, {});
  run('UPDATE guides SET dir=?, slides=?, json=?, doc_path=?, pub_path=?, updated_at=? WHERE id=?', dir, sl.pages.length, JSON.stringify(j), p.doc_path, p.pub_path, Date.now(), gid);
  for (const l of all('SELECT id FROM lectures WHERE guide_id=?', gid)) run('UPDATE lectures SET sum_path=?, ai_sum=? WHERE id=?', p.pub_path, JSON.stringify(j), l.id);
  return true;
}
// v2.48 the lecture's own pages were cleaned again (the check of the old lectures for logos): the doctor's and the platform's files are made again from them (same questions, no AI)
async function remake(gid) { const g = get(gid); if (!g || g.status !== 'done') throw err('الدليل مش جاهز'); let j = {}; try { j = JSON.parse(g.json || '{}'); } catch { /* */ }
  const f = g.lfile_id ? one('SELECT subject_name, subject_id, type FROM lfiles WHERE id=?', g.lfile_id) : null;
  const chips = f ? [f.subject_name || (f.subject_id ? (one('SELECT name FROM subjects WHERE id=?', f.subject_id) || {}).name : null), f.type === 'practical' ? 'Practical' : f.type === 'revision' ? 'Revision' : null].filter(Boolean) : [];
  const p = await render(g, j, { chips }); run('UPDATE guides SET doc_path=?, pub_path=?, updated_at=? WHERE id=?', p.doc_path, p.pub_path, Date.now(), gid);
  for (const l of all('SELECT id FROM lectures WHERE guide_id=?', gid)) run('UPDATE lectures SET sum_path=? WHERE id=?', p.pub_path, l.id); return get(gid); }
async function rerender(id) { const g = get(id); if (!g || g.status !== 'done') throw err('الدليل مش جاهز'); const j = JSON.parse(g.json); const p = await render(g, j, {}); run('UPDATE guides SET doc_path=?, pub_path=? WHERE id=?', p.doc_path, p.pub_path, id); return get(id); }

async function unreadTell(opts, why, tail = 'لحد ما توصل نسخة تتقري: مفيش دليل، والمقارنة بالعين.') {
  const lf = opts.lfile_id ? one('SELECT id, batch_id, lecture_id, title FROM lfiles WHERE id=?', opts.lfile_id) : null, l = opts.lecture_id ? one('SELECT id, batch_id, name FROM lectures WHERE id=?', opts.lecture_id) : null;
  try { if (lf) run("UPDATE lfiles SET cmp_level='unread' WHERE id=?", lf.id); if (l) run("UPDATE lfiles SET cmp_level='unread' WHERE lecture_id=?", l.id); } catch { /* */ }
  const bid = (l && l.batch_id) || (lf && lf.batch_id); if (!bid) return;
  await require('./autocoord').tellAll(bid, `⚪ ${l ? `محاضرة #${l.id} «${l.name}»` : `ملف «${(lf && lf.title) || opts.title || ''}»`}: ${why}${tail ? '\n' + tail : ''}`);
}
/* ---------- 5. link to a lecture + question bank ---------- */
function attach(gid, lid) {
  ensure(); const g = get(gid), l = one('SELECT * FROM lectures WHERE id=?', lid); if (!g || !l || g.status !== 'done') return null;
  if (guideEmpty(g.json)) { run("UPDATE guides SET status='unread', error=? WHERE id=?", 'الدليل طلع فاضي (الملف ماتقراش)', gid); unreadTell({ lecture_id: lid, lfile_id: g.lfile_id, title: g.title }, 'الدليل طلع فاضي، الملف ماتقراش').catch(() => null); return null; } // v2.46.14 never an empty guide
  run('UPDATE guides SET lecture_id=COALESCE(lecture_id,?) WHERE id=?', lid, gid);
  run('UPDATE lectures SET guide_id=?, ai_sum=?, sum_path=? WHERE id=?', gid, g.json, g.pub_path, lid);
  let hasQ = true; try { hasQ = (JSON.parse(g.json || '{}').mcqs || []).length > 0; } catch { /* */ } // v2.45 «تنظيف + تلخيص» has no questions → the doctor still sends the questions file
  try { if (hasQ && setting('notes_on') === '0' && (!l.q_at || !l.q_file)) run('UPDATE lectures SET no_q=1, q_at=COALESCE(q_at,sent_at), q_ok_at=COALESCE(q_ok_at,?) WHERE id=? AND settlement_id IS NULL', Date.now(), lid); } catch (e) { console.error('guide noq', e.message); } // v2.43 its questions are in the guide
  bankAdd(g, l); return g;
}
function bankAdd(g, l) {
  ensure(); run('DELETE FROM qbank WHERE lecture_id=?', l.id); let j; try { j = JSON.parse(g.json || '{}'); } catch { return 0; } const T = Date.now(); let n = 0;
  for (const q of j.mcqs || []) { run("INSERT INTO qbank(guide_id,lecture_id,batch_id,module_id,subject_id,kind,data,at) VALUES(?,?,?,?,?,'mcq',?,?)", g.id, l.id, l.batch_id, l.module_id || null, l.subject_id || null, JSON.stringify(q), T); n++; }
  for (const c of j.cases || []) { run("INSERT INTO qbank(guide_id,lecture_id,batch_id,module_id,subject_id,kind,data,at) VALUES(?,?,?,?,?,'case',?,?)", g.id, l.id, l.batch_id, l.module_id || null, l.subject_id || null, JSON.stringify(c), T); n++; }
  return n;
}
// lectures of a batch/module with how many bank questions each has
function bankList(bid, mid) {
  ensure(); return all(`SELECT l.id, l.name, l.sent_at, s.name subject, (SELECT COUNT(*) FROM qbank q WHERE q.lecture_id=l.id AND q.kind='mcq') mcq, (SELECT COUNT(*) FROM qbank q WHERE q.lecture_id=l.id AND q.kind='case') cases
    FROM lectures l LEFT JOIN subjects s ON s.id=l.subject_id WHERE l.batch_id=?${mid ? ' AND l.module_id=?' : ''} ORDER BY s.name, l.sent_at`, ...(mid ? [bid, mid] : [bid]));
}
// one question-bank file from chosen lectures (or a whole module): grouped by subject → lecture, answers at the end of each subject
async function bankPdf({ batch_id, module_id, lectures = [], cases = true }) {
  ensure(); const H = require('./htmlpdf'), AC = require('./autocoord'), C = require('./clean');
  const ids = lectures.map(Number).filter(Boolean); const where = ids.length ? `q.lecture_id IN (${ids.join(',')})` : module_id ? 'q.module_id=?' : 'q.batch_id=?';
  const rows = all(`SELECT q.*, l.name lname, s.name sname FROM qbank q JOIN lectures l ON l.id=q.lecture_id LEFT JOIN subjects s ON s.id=q.subject_id WHERE ${where}${ids.length ? ' AND q.batch_id=?' : ''} ORDER BY s.name, l.sent_at, q.id`, ...(ids.length ? [batch_id] : [module_id || batch_id]));
  const list = rows.filter(r => cases || r.kind === 'mcq'); if (!list.length) throw err('مفيش أسئلة للمحاضرات دي لسه (الأسئلة بتتجمع من أدلة المحاضرات)');
  const groups = new Map(); for (const r of list) { const k = r.sname || 'General'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  const m = module_id ? one('SELECT name FROM modules WHERE id=?', module_id) : null;
  const title = `Question Bank${m ? ' - ' + C.cleanTitle(m.name) : ''}`;
  const html = H.bankHtml([...groups].map(([subject, rs]) => ({ subject, items: rs.map(r => ({ kind: r.kind, lecture: C.cleanTitle(r.lname), ...JSON.parse(r.data) })) })), { ...AC.brandOf(), title, chips: [`${list.filter(r => r.kind === 'mcq').length} MCQ`, ...(cases ? [`${list.filter(r => r.kind === 'case').length} Cases`] : [])], seed: title });
  return { buf: await H.render(html), name: `${title}.pdf`, count: list.length };
}

/* ---------- 6. «فيه غلطة» from the doctor (or staff) ---------- */
async function reportFix(u, lid, note) {
  ensure(); const l = one('SELECT * FROM lectures WHERE id=?', lid); if (!l) throw err('المحاضرة مش موجودة', 404);
  if (u.role === 'doctor' && l.doctor_id !== u.id) throw err('مش مسموح', 403);
  const id = Number(run('INSERT INTO guide_fixes(guide_id,lecture_id,by_id,note,at) VALUES(?,?,?,?,?)', l.guide_id || null, l.id, u.id, String(note).slice(0, 1500), Date.now()).lastInsertRowid);
  const AC = require('./autocoord'), b = one('SELECT code FROM batches WHERE id=?', l.batch_id) || {};
  await AC.tell(l.batch_id, `🧾 غلطة في دليل المحاضرة #${l.id} «${l.name}» (${b.code || ''})\nمن: ${u.name}\n\n${String(note).slice(0, 1200)}\n\nصلّحها من الداشبورد ← فريق المتابعة ← دليل المحاضرة (النسخة اللي على المنصة مش هتترفع بالغلطة دي لحد ما تتقفل).`).catch(() => null);
  D.audit && D.audit(u.id, 'guide_fix', { lecture: l.id, fix: id }); return { id };
}
const openFixes = lid => { ensure(); return all("SELECT f.*, u.name by_name FROM guide_fixes f LEFT JOIN users u ON u.id=f.by_id WHERE f.lecture_id=? AND f.status='open' ORDER BY f.id", lid); };
// staff edits a slide's text / a question (by the JSON path) and the two PDFs are made again
async function editGuide(gid, j, u) { ensure(); const g = get(gid); if (!g) throw err('الدليل مش موجود', 404); if (!j || !Array.isArray(j.slides)) throw err('الشكل غلط'); require('./autocoord').scrub(j);
  let before = {}; try { before = JSON.parse(g.json || '{}'); } catch { /* */ } const dn = diffNote(before, j); if (dn) propose('edit', gid, u && u.id, 'The owner corrected this guide by hand:\n' + dn).catch(() => null);
  run('UPDATE guides SET json=? WHERE id=?', JSON.stringify(j), gid); const r = await rerender(gid);
  for (const l of all('SELECT * FROM lectures WHERE guide_id=?', gid)) { run('UPDATE lectures SET ai_sum=?, sum_path=? WHERE id=?', r.json, r.pub_path, l.id); bankAdd(r, l); } return r; }
function closeFix(u, id) { ensure(); const f = one('SELECT * FROM guide_fixes WHERE id=?', id); run("UPDATE guide_fixes SET status='done', done_by=?, done_at=? WHERE id=?", u.id, Date.now(), id); if (f) propose('fix', id, f.by_id, `A doctor reported: ${f.note}`).catch(() => null); }

// storage: keep the slide pictures of the last 120 days only (PDFs stay)
function cleanup() { ensure(); let n = 0; for (const g of all("SELECT id, dir FROM guides WHERE dir IS NOT NULL AND updated_at<? AND reused_from IS NULL", Date.now() - 120 * 86400e3)) { try { if (fs.existsSync(g.dir)) { fs.rmSync(g.dir, { recursive: true, force: true }); n++; } } catch { /* busy */ } } return n; }

// v2.46.17 what the doctor gets: the PowerPoint with the question slides when the lecture came as PowerPoint, else the PDF
function docOut(g, title) {
  if (!g || !g.doc_path) return null; const x = g.doc_path.replace(/\.pdf$/, '.pptx'), t = String(title || g.title || 'Lecture').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80);
  if (isQ(g) && x !== g.doc_path && fs.existsSync(x)) return { path: x, buf: fs.readFileSync(x), name: `${t} - ${fileLabel(g)}.pptx`, mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
  return fs.existsSync(g.doc_path) ? { path: g.doc_path, buf: fs.readFileSync(g.doc_path), name: `${t} - ${fileLabel(g)}.pdf`, mime: 'application/pdf' } : null;
}
// v2.41 names of the file: «Lecture + Questions» (questions only) or «Lecture Guide»
const isQ = g => !!g && g.kind === 'questions';
const hasQ = g => { if (!g) return false; try { return (JSON.parse(g.json || '{}').mcqs || []).length > 0; } catch { return false; } }; // v2.52 the guide made questions → no questions file from the doctor
const fileLabel = g => (isQ(g) ? 'Lecture + Questions' : 'Lecture Guide');
const fileAr = g => (isQ(g) ? '📝 المحاضرة + الأسئلة' : '📘 دليل المحاضرة');
// v2.43 the doctor of each lecture is told the questions file is needed too
async function askQuestions(ids) { const bot = require('./bot'), L = require('./logic');
  for (const id of ids) { const l = one('SELECT l.*, u.tg_id FROM lectures l JOIN users u ON u.id=l.doctor_id WHERE l.id=?', id); if (!l || !l.tg_id) continue;
    await bot.send(l.tg_id, `📝 محاضرة #${l.id} «${l.name}»\nمحتاجين منك كمان ملف الأسئلة بتاعها مع الفيديو. ابعته هنا رد على رسالة المحاضرة.`).catch(() => null); } }
// v2.46 the clean file was fixed (a missed logo): the slide pictures of the guide are made again from it, no AI (the explanations stay)
async function reslide(gid, buf, name, mime) { ensure(); const g = get(gid); if (!g || g.status !== 'done' || !g.dir) return null; fs.mkdirSync(g.dir, { recursive: true });
  for (const f of fs.readdirSync(g.dir).filter(f => /^[sh]-\d+\.(jpg|png)$/.test(f))) fs.unlinkSync(path.join(g.dir, f)); await slidesOf(buf, name, mime, g.dir); return rerender(gid); }
module.exports = { remake, oldLayout, relayoutIfOld, rebrand, docOut, guideEmpty, readPictures, realWords, qCounts, Q_COUNTS_DEF, cleanChecks, counts, existingGuide, BUILDING, reslide, DEF_RULES, cfgOf, pick, salvage, notesTokens, RULES_LIGHT, askQuestions, isQ, hasQ, fileLabel, fileAr, modeOf, MODES, qOnly, mixFor, gradeQs, MIX_DEF, batchTick, rulesView, setRules, propose, decideProp, modelFor, uniOfBatch, tokensOf, priceUsd, polish, balance, ensure, build, rerender, attach, bankAdd, bankList, bankPdf, estimate, get, reportFix, openFixes, editGuide, closeFix, cleanup, slidesOf, counts, BIG };
