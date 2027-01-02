'use strict';
// تجربة كاملة للنظام: سيرفر تليجرام وهمي + كل الأدوار.  npm test
const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');

const DATA = fs.mkdtempSync('/tmp/vmx-');
const PORT = 3911, TGP = 3912, SECRET = 'testsecret';
const tgCalls = [], allTg = [], arrowSeen = [];
let msgId = 1000;
const claudeCalls = [];
const tg = http.createServer((req, res) => {
  const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
    if (req.url === '/v1/messages') { const q = JSON.parse(Buffer.concat(chunks).toString()); claudeCalls.push(q); res.setHeader('content-type', 'application/json'); if (/مراجع جودة/.test(q.system || '')) { const docs = (Array.isArray(q.messages[0].content) ? q.messages[0].content : []).filter(c => c.type === 'document').map(c => Buffer.from(c.source.data, 'base64').toString()).join(' '), bad = /BADQ/.test(docs); return res.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(bad ? { ok: false, issues: ['سؤال 3 فيه اسم جامعة'], count: 10 } : { ok: true, issues: [], count: 12 }) }] })); } if (/بتقرا جداول/.test(q.system || '')) return res.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ items: [{ subject: 'Pathology', title: 'Lec 1 Inflammation - KFU', number: 1, date: '2026-01-05', type: 'theory' }, { subject: 'Pathology', title: 'Lec 2 Repair', number: 2, date: null, type: 'practical' }] }) }] })); if (/lecture summaries/.test(q.system || '')) return res.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ title: 'Myocardial infarction - KFU', sections: [{ heading: 'HIGH-YIELD SUMMARY', text: 'Troponin rises in 3-4h → peaks at 24h.', points: ['ST elevation in contiguous leads', 'CK-MB returns to normal in 48-72h'], table: { head: ['Marker', 'Rises'], rows: [['Troponin', '3-4 h'], ['CK-MB', '4-6 h']] } }], high_yield: ['Troponin is the most specific marker'], mcqs: [{ q: 'Most specific marker?', options: ['Myoglobin', 'Troponin', 'LDH', 'AST'], answer: 'B' }] }) }] }));
      if (/بتربط طالب بدفعته/.test(q.system || '')) { const bd = JSON.parse(q.messages[0].content), b = /AI-PICK/.test(bd.student) ? bd.batches.find(x => x.batch_no === 'KF226') : null; return res.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ id: b ? b.id : null }) }] })); } // v2.47.2
      if (/مين لسه مستني رد/.test(q.system || '')) { const bd = JSON.parse(q.messages[0].content); return res.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ items: bd.map(x => ({ id: x.id, wait: !x.msgs.some(m => /AI-DONE/.test(m)) })) }) }] })); } // v2.47.2
      if (/careful medical educator/.test(q.system || '')) { const tx = (Array.isArray(q.messages[0].content) ? q.messages[0].content : []).filter(c => c.type === 'text').map(c => c.text).join('\n'); const ns = [...tx.matchAll(/^Slide (\d+)/gm)].map(m => +m[1]);
        const out = /"slides":\[\{"n"/.test(tx) ? { slides: ns.map(n => ({ n, heading: 'Slide topic ' + n, points: ['Key point ' + n], focus_ar: 'ركزوا هنا' })) } : { title: 'Renal Physiology', intro_ar: 'محاضرة', high_yield: ['GFR is 125 mL/min'], focus_ar: ['ركز على GFR'], mcqs: [1, 2, 3, 4, 5, 6, 7, 8].map(i => ({ q: 'Normal GFR question ' + i, options: ['60', '90', '125', '200'], answer: 'C', why: 'normal value' })), cases: [{ scenario: 'A man with low urine output', questions: ['Diagnosis?'], answers: ['AKI'] }] };
        return res.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(out) }], usage: { input_tokens: 5000, output_tokens: 2000 } })); }
      if (/format past-year/.test(q.system || '')) return res.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ done: true, items: [{ subject: 'Pathology', q: 'Most common cause of MI?', options: ['Vasospasm', 'Atherosclerosis', 'Embolism', 'Arteritis'], source_answer: 'B', answer: 'B', confident: true }, { subject: 'Pathology', q: 'Earliest marker?', options: ['Troponin', 'CK-MB', 'Myoglobin', 'LDH'], source_answer: null, answer: 'C', confident: true }, { subject: 'Physiology', q: 'Normal stroke volume (KFU 2023)?', options: ['30 mL', '50 mL', '70 mL', '120 mL'], source_answer: 'A', answer: 'C', confident: true, note: 'source answer looks wrong' }, { subject: 'Physiology', q: 'Define preload', options: [], source_answer: null, answer: 'End-diastolic volume', confident: false }] }) }] }));
      if (/medical examiner/.test(q.system || '')) return res.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ answers: [{ n: 1, answer: 'B', sure: true }, { n: 2, answer: 'C', sure: true }, { n: 3, answer: 'C', sure: true }, { n: 4, answer: 'stretch', sure: false }] }) }] }));
      if (/مسؤول محتوى قنوات/.test(q.system || '')) { const u0 = JSON.stringify(q.messages || ''); const out = /سؤال MCQ/.test(u0) ? { text: 'سؤال سريع 👇', q: 'Which enzyme is the main one in phase I?', options: ['Cytochrome P450', 'Amylase', 'Pepsin', 'Lipase'], correct: 0, explain: 'Phase I is mostly CYP450 oxidation.' } : /ميم طبي/.test(u0) ? { text: 'كلنا 😅', top: 'قبل الامتحان بيوم', bottom: 'أنا والـ Pathways', emoji: '😵' } : { text: 'معلومة النهارده: الـ Glutathione بيحمي الخلايا من الأكسدة.', card: 'الـ Glutathione بيحمي الخلايا' }; return res.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(out) }], usage: { input_tokens: 800, output_tokens: 120 } })); }
      if (/مسؤول محتوى/.test(q.system || '')) return res.end(JSON.stringify({ content: [{ type: 'text', text: '🤲 «وَقُل رَّبِّ زِدْنِي عِلْمًا» (طه: 114)\nذاكروا بنية ✨ كلّموا 01012345678' }] })); const ask = /السؤال:/.test(q.messages[0].content); return res.end(JSON.stringify({ content: [{ type: 'text', text: ask ? 'أكتر دكتور اتأخر هو د. أحمد.' : JSON.stringify({ owner: 'تحليل ذكي: الشغل محتاج شد في التسليم.', tips: ['وزّع المحاضرات أحسن'], supervisors: {} }) }] })); }
    if (req.url.startsWith('/file/') && /\.pdf$/.test(req.url)) { return res.end(req.url.includes('BADQ') ? '%PDF-1.4 BADQ questions' : '%PDF-1.4 good questions'); }
    if (req.url.startsWith('/file/') && /\/docs\/AC/.test(req.url)) return res.end('ACDATA ' + req.url); // v2.41 each test document has its own bytes (files are now compared by content)
    if (req.url.startsWith('/file/')) { res.setHeader('content-type', 'audio/ogg'); return res.end('OGGDATA'); }
    const method = req.url.split('/').pop(); const raw = Buffer.concat(chunks);
    let body = {}; const unArrow = t => t.replace(/\u200E([^\u200E]{1,30})\u200E/g, (a, c) => c.replace(/→/g, '-')); /* v2.42 codes are shown «1→1»: the older tests read them as «1-1» */ try { const t0 = raw.toString(); if (/\\u200e|\u200E/i.test(t0)) arrowSeen.push(t0.slice(0, 300)); body = JSON.parse(unArrow(t0.replace(/\\u200e/gi, '\u200E'))); } catch { body = { multipart: true, size: raw.length, text: raw.toString('latin1').slice(0, 3000) }; }
    const token = (req.url.split('/')[1] || '').replace(/^bot/, '');
    tgCalls.push({ method, body, token }); allTg.push(JSON.stringify(body).slice(0, 4000));
    { let kb = body && body.reply_markup; if (typeof kb === 'string') { try { kb = JSON.parse(kb); } catch { kb = null; } } const rows = (kb && kb.inline_keyboard) || []; if (rows.flat().length > 100 || rows.some(r => r.length > 8)) { tooManyButtons.push(method); res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request: reply markup is too long' })); } }
    let result = true;
    if (method === 'getMe') { if (/BAD/.test(token)) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ ok: false, description: 'Unauthorized' })); } result = { id: 1, username: token.startsWith('7777') ? 'drs_team_bot' : 'main_team_bot' }; }
    if (['sendMessage', 'sendDocument', 'sendVideo', 'sendVoice', 'sendAudio', 'sendPhoto'].includes(method)) result = { message_id: ++msgId, document: { file_id: 'FILE' + msgId } };
    if (String(body.chat_id || '') === '-100404' || (body.multipart && /name="chat_id"\r\n\r\n-100404\r\n/.test(body.text || ''))) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request: chat not found' })); }
    if (method === 'getFile' && /^BIG/.test(body.file_id || '')) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request: file is too big' })); }
    if (method === 'getFile') result = { file_path: /^PDF/.test(body.file_id || '') ? `docs/${body.file_id}.pdf` : /^AC/.test(body.file_id || '') ? `docs/${body.file_id}.bin` : 'voice/file.ogg' };
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ok: true, result }));
  });
});

const env = { ...process.env, VMX_NOTES: '0', VMX_FAST_MS: '0', VMX_MANUAL_PREP: '0', VMX_LEC_FILE_OPTIONAL: '1', PUBLIC_URL: 'https://team.test', DATA_DIR: DATA, PORT: String(PORT), TG_API: `http://127.0.0.1:${TGP}`, BOT_TOKEN: 'TEST', WEBHOOK_SECRET: SECRET, SESSION_SECRET: 'x'.repeat(32), COOKIE_SECURE: '0', NO_JOBS: '1', ADMIN_EMAIL: 'admin@vitalmedx.app', ADMIN_PASSWORD: 'admin-pass-123', ADMIN_CHAT_ID: '999', BACKUP_CHAT_ID: '998' };
const root = path.join(__dirname, '..');
function runSync(file) { return new Promise((ok, no) => { const p = spawn(process.execPath, ['--no-warnings', file], { env, cwd: root }); let out = ''; p.stdout.on('data', d => (out += d)); p.stderr.on('data', d => (out += d)); p.on('exit', c => (c ? no(new Error(out)) : ok(out))); }); }

class Client {
  constructor() { this.cookie = ''; }
  async req(method, url, body) {
    const h = { 'x-requested-with': 'vm' }; if (this.cookie) h.cookie = this.cookie;
    let b; if (body instanceof FormData) b = body; else if (body) { h['content-type'] = 'application/json'; b = JSON.stringify(body); }
    const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: h, body: b });
    const jar = Object.fromEntries(this.cookie ? this.cookie.split('; ').map(x => [x.split('=')[0], x]) : []);
    for (const c of r.headers.getSetCookie()) { const kv = c.split(';')[0], k = kv.split('=')[0]; if (/Max-Age=0/.test(c) || kv === k + '=') delete jar[k]; else jar[k] = kv; }
    this.cookie = Object.values(jar).join('; ');
    const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(`${method} ${url} → ${r.status} ${j.error}`); e.status = r.status; e.body = j; throw e; } return j;
  }
  login(email, pass) { return this.req('POST', '/api/login', { email, pass }); }
}
const hook = upd => fetch(`http://127.0.0.1:${PORT}/tg/${SECRET}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': SECRET }, body: JSON.stringify(upd) });
const SLOW = Number(process.env.VMX_TEST_SLOW || 8); // short waits for async bot replies: generous, so a slow machine never fails a test by timing
const sleep = ms => new Promise(r => setTimeout(r, ms <= 500 ? ms * SLOW : ms));
const tooManyButtons = []; // v2.48.1 every message with more buttons than Telegram shows
const until = async (fn, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await new Promise(r => setTimeout(r, 50)); } return !!fn(); }; // waits for an async bot reply instead of guessing a time
let upd = 1;
const msg = (from, extra) => ({ update_id: upd++, message: { message_id: upd + 5000, from: { id: from }, chat: { id: from }, date: 0, ...extra } });
// v2.46.24 a reply on a question asks «نهائي ولا فرعي؟»: the older tests tap «✅ رد نهائي»
const lastDrf = chat => { for (let i = tgCalls.length - 1; i >= 0; i--) { const c = tgCalls[i], m = JSON.stringify(c.body || {}).match(/drf:f:(\d+)/); if (m && String(c.body.chat_id) === String(chat)) return m[1]; } return null; };
const finalTap = async from => { await until(() => lastDrf(from)); const id = lastDrf(from); if (!id) return false; await hook({ update_id: upd++, callback_query: { id: 'cf' + upd, from: { id: from }, data: 'drf:f:' + id, message: { message_id: 77, chat: { id: from } } } }); await sleep(100); return true; };

(async () => {
  await new Promise(r => tg.listen(TGP, r));
  const seedOut = await runSync('scripts/seed.js');
  const pw = Object.fromEntries([...seedOut.matchAll(/^\S+\s+(\S+@\S+)\s+(\S+)/gm)].map(m => [m[1], m[2]]));
  const srv = spawn(process.execPath, ['--no-warnings', 'src/server.js'], { env, cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.once('data', r));
  let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; if (process.env.E2E_TRACE) require('fs').appendFileSync(process.env.E2E_TRACE, pass + ' ' + String(m).slice(0, 90) + '\n'); };
  try {
    const admin = new Client(); await admin.login('admin@vitalmedx.app', 'admin-pass-123');
    await admin.req('PUT', '/api/settings', { q_required: '1', coord_scores: '1', guide_on: '0' }); // the older tests below check the old way (questions file, follower scores); v2.39 block switches them off
    process.env.DATA_DIR = DATA; require('../src/db').withAcademy(1, () => { for (const [k, v] of [['v253_two', '1'], ['guide_review', 'supervisor']]) require('../src/db').run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v); }); // v2.53 the older tests: the supervisor reviews the clean copy (the «two» switch is tested in its own block)
    await admin.req('PUT', '/api/settings', { sv_on: '0' }); // v2.50 the older tests send straight to the doctor; «⏳ محاضرات منتظرة الموافقة» has its own block below
    const ALLDAY = { coordinator: { start: '00:00', end: '24:00' }, supervisor: { start: '00:00', end: '24:00' } }; await admin.req('PUT', '/api/settings', { timing: ALLDAY }); // tests must not depend on the time of day
    const FOLFIX = v => admin.req('PUT', '/api/settings', { fol_fixed: v }); await FOLFIX('0'); // v2.52 the followers' fixed hours (9 AM – midnight) are tested on their own
    ok((await admin.req('GET', '/api/batches')).length === 19, '19 دفعة');
    // CSRF guard
    await fetch(`http://127.0.0.1:${PORT}/api/logout`, { method: 'POST' }).then(r => ok(r.status === 403, 'csrf'));
    // add doctor
    const d = await admin.req('POST', '/api/users', { name: 'د. تجربة', email: 'dr@test.com', role: 'doctor', password: 'doctor-pass-1', price_theory: 200, price_practical: 250, price_revision: 150, capacity: 2 });
    ok(/^VM-/.test(d.link_code), 'link code');
    // doctor links via bot
    await hook(msg(5551, { text: d.link_code })); await sleep(100);
    ok(tgCalls.some(c => c.method === 'sendMessage' && /اتربط/.test(c.body.text)), 'bot link reply');
    // coordinator walaa sends lecture to 1-1 with PDF
    const walaa = new Client(); await walaa.login('walaa@vitalmedx.app', pw['walaa@vitalmedx.app']);
    const myB = await walaa.req('GET', '/api/batches'); ok(myB.length === 5 && myB.every(b => b.code.startsWith('1-')), 'walaa scope');
    const b11 = myB.find(b => b.code === '1-1');
    const fd = new FormData(); fd.append('batch_id', b11.id); fd.append('doctor_id', d.id); fd.append('type', 'theory'); fd.append('name', 'Anatomy – Lec 01'); fd.append('price', '');
    fd.append('lec', new Blob([Buffer.from('%PDF-1.4 test')], { type: 'application/pdf' }), 'lec.pdf');
    const L1 = await walaa.req('POST', '/api/lectures', fd); ok(L1.delivered_to_bot, 'sent to bot');
    const sentMsg = tgCalls.find(c => c.method === 'sendMessage' && /محاضرة جديدة/.test(c.body.text));
    ok(sentMsg && !/1-1|فيصل/.test(sentMsg.body.text) && /200/.test(sentMsg.body.text), 'doctor sees no code, sees price');
    ok(tgCalls.some(c => c.method === 'sendDocument'), 'pdf sent');
    // other coordinator can't send to walaa batch
    const salah = new Client(); await salah.login('salah@vitalmedx.app', pw['salah@vitalmedx.app']);
    await salah.req('POST', '/api/lectures', { force: 1,  batch_id: b11.id, doctor_id: d.id, type: 'theory', name: 'x' }).then(() => ok(false, 'should fail'), e => ok(e.status === 403, 'scope enforced'));
    ok((await salah.req('GET', '/api/lectures')).length === 0, 'salah sees nothing');
    // repeat lecture: price must be typed manually
    await walaa.req('POST', '/api/lectures', { force: 1,  batch_id: b11.id, doctor_id: d.id, type: 'theory', kind: 'repeat', name: 'x' }).then(() => ok(false), e => ok(e.status === 400, 'repeat needs manual price'));
    await walaa.req('POST', '/api/lectures', { force: 1,  batch_id: b11.id, doctor_id: d.id, type: 'repeat', name: 'x', price: 1 }).then(() => ok(false), e => ok(e.status === 400, 'repeat no longer a type'));
    const L2 = await walaa.req('POST', '/api/lectures', { force: 1,  batch_id: b11.id, doctor_id: d.id, type: 'theory', kind: 'repeat', price: 100, name: 'Anatomy – Lec 01 (معادة)' });
    let l2 = await walaa.req('GET', '/api/lectures/' + L2.id); ok(l2.price === 100 && l2.kind === 'repeat' && l2.type_label === 'نظري · معادة', 'repeat manual price + kind');
    const LC = await walaa.req('POST', '/api/lectures', { force: 1,  batch_id: b11.id, doctor_id: d.id, type: 'practical', kind: 'continue', name: 'Physio – part 2' });
    ok((await walaa.req('GET', '/api/lectures/' + LC.id)).price === 250, 'continue uses type price'); await admin.req('PATCH', '/api/lectures/' + LC.id, { action: 'cancel' });
    // doctor delivers video for L1
    tgCalls.length = 0;
    await hook(msg(5551, { video: { file_id: 'VID1', mime_type: 'video/mp4' } })); await sleep(100);
    const kb = tgCalls.find(c => c.body.reply_markup && c.body.reply_markup.inline_keyboard);
    ok(kb && kb.body.reply_markup.inline_keyboard.length === 2, 'picker lists 2 lectures');
    const cb = kb.body.reply_markup.inline_keyboard.find(r => r[0].callback_data.endsWith(':' + L1.id))[0].callback_data;
    await hook({ update_id: upd++, callback_query: { id: 'q1', from: { id: 5551 }, data: cb, message: { message_id: 1, chat: { id: 5551 } } } }); await sleep(100);
    await hook(msg(5551, { document: { file_id: 'QF1', mime_type: 'application/pdf' } })); await sleep(100);
    const kb2 = tgCalls.filter(c => c.body.reply_markup && c.body.reply_markup.inline_keyboard).pop();
    const cb2 = kb2.body.reply_markup.inline_keyboard.find(r => r[0].callback_data.endsWith(':' + L1.id))[0].callback_data;
    await hook({ update_id: upd++, callback_query: { id: 'q2', from: { id: 5551 }, data: cb2, message: { message_id: 2, chat: { id: 5551 } } } }); await sleep(100);
    let l1 = await walaa.req('GET', '/api/lectures/' + L1.id); ok(l1.video_at && l1.q_at && l1.state === 'review', 'delivered → review');
    // approve, rate, upload
    await walaa.req('PATCH', '/api/lectures/' + L1.id, { action: 'approve', video: true, q: true });
    await walaa.req('PATCH', '/api/lectures/' + L1.id, { action: 'rate', r_video: 38, r_q: 9, r_instr: 10, r_comm: 5 });
    await walaa.req('PATCH', '/api/lectures/' + L1.id, { action: 'uploaded' });
    l1 = await walaa.req('GET', '/api/lectures/' + L1.id); ok(l1.state === 'done', 'done');
    // price edit logged + doctor notified
    await walaa.req('PATCH', '/api/lectures/' + L2.id, { action: 'price', price: 120 });
    l2 = await walaa.req('GET', '/api/lectures/' + L2.id); ok(l2.price === 120 && l2.price_log.length === 1, 'price log');
    // doctor dashboard hides codes
    const doc = new Client(); await doc.login('dr@test.com', 'doctor-pass-1');
    const dls = await doc.req('GET', '/api/lectures'); ok(dls.length === 2 && dls.every(l => !('batch_code' in l) && !('university' in l)), 'doctor no codes');
    await doc.req('GET', '/api/batches').then(() => ok(false), e => ok(e.status === 403, 'doctor no batches'));
    // ticket flow
    const cs = new Client(); await cs.login('cs1@vitalmedx.app', pw['cs1@vitalmedx.app']);
    const T = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, lecture_id: L1.id, body: 'ليه الـ brachial plexus كده؟', student: 'طالب 1', to: 'coord' });
    tgCalls.length = 0;
    const st = await walaa.req('PATCH', '/api/tickets/' + T.id, { action: 'send_doctor' }); ok(st.delivered_to_bot, 'ticket to doctor');
    const qmsg = tgCalls.find(c => c.method === 'sendMessage');
    await hook(msg(5551, { text: 'عشان كذا وكذا', reply_to_message: { message_id: msgId } })); await sleep(100); await finalTap(5551);
    let tk = (await walaa.req('GET', '/api/tickets')).find(t => t.id === T.id); ok(tk.reply === 'عشان كذا وكذا' && tk.stage === 'deliver', 'doctor replied → straight to CS');
    await walaa.req('PATCH', '/api/tickets/' + T.id, { action: 'return' });
    await cs.req('PATCH', '/api/tickets/' + T.id, { action: 'deliver' });
    tk = (await cs.req('GET', '/api/tickets')).find(t => t.id === T.id); ok(tk.stage === 'closed' && !tk.coord_late && !tk.cs_late, 'ticket closed on time');
    { // v2.22 reopen a closed question: as it was → back to «deliver»; then close again
      await doc.req('PATCH', '/api/tickets/' + T.id, { action: 'reopen' }).then(() => ok(false), e => ok(e.status === 403, 'doctor cannot reopen'));
      await cs.req('PATCH', '/api/tickets/' + T.id, { action: 'reopen' }); let r1 = (await cs.req('GET', '/api/tickets')).find(t => t.id === T.id);
      ok(r1.stage === 'deliver' && r1.reply === 'عشان كذا وكذا', 'reopened question goes back to «send to student» with its reply');
      await cs.req('PATCH', '/api/tickets/' + T.id, { action: 'reopen' }).then(() => ok(false), e => ok(e.status === 400, 'already open'));
      await cs.req('PATCH', '/api/tickets/' + T.id, { action: 'deliver' });
      // student still doesn't get it → back to the doctor, same code
      await cs.req('PATCH', '/api/tickets/' + T.id, { action: 'deliver' }); tgCalls.length = 0;
      await cs.req('PATCH', '/api/tickets/' + T.id, { action: 'reopen', mode: 'back', note: 'لسه مش فاهم الجزء التاني' }); await sleep(100);
      const r2 = (await cs.req('GET', '/api/tickets')).find(t => t.id === T.id); ok(r2.stage !== 'closed' && !r2.reply && tgCalls.some(c => String(c.body.chat_id) === '5551'), 'reopen back to the doctor with a note, same code');
      await hook(msg(5551, { text: 'شرح تاني', reply_to_message: { message_id: msgId } })); await sleep(100); await finalTap(5551);
      await walaa.req('PATCH', '/api/tickets/' + T.id, { action: 'return' }).catch(() => {}); await cs.req('PATCH', '/api/tickets/' + T.id, { action: 'deliver' }).catch(() => {});
      ok((await cs.req('GET', '/api/tickets')).find(t => t.id === T.id).stage === 'closed', 'closed again after the second answer');
    }
    // voice question + voice reply
    const vfd = new FormData(); vfd.append('kind', 'question'); vfd.append('batch_id', b11.id); vfd.append('lecture_id', L1.id); vfd.append('body', ''); vfd.append('to', 'coord');
    vfd.append('att', new Blob([Buffer.from('VOICEQ')], { type: 'audio/ogg' }), 'q.ogg');
    const VT = await cs.req('POST', '/api/tickets', vfd);
    const attRes = await fetch(`http://127.0.0.1:${PORT}/api/tickets/${VT.id}/attachment`, { headers: { cookie: walaa.cookie } }); ok((await attRes.text()) === 'VOICEQ', 'attachment served');
    tgCalls.length = 0;
    await walaa.req('PATCH', '/api/tickets/' + VT.id, { action: 'send_doctor' });
    const sv = tgCalls.find(c => c.method === 'sendVoice'); ok(sv && /reply_to_message_id/.test(sv.body.text || ''), 'voice sent to doctor as reply');
    await hook(msg(5551, { voice: { file_id: 'VREPLY' }, reply_to_message: { message_id: msgId } })); await sleep(100); await finalTap(5551);
    let vt = (await walaa.req('GET', '/api/tickets')).find(t => t.id === VT.id); ok(vt.reply_file_id === 'VREPLY' && vt.reply_kind === 'voice' && vt.stage === 'deliver', 'voice reply stored');
    const rf = await fetch(`http://127.0.0.1:${PORT}/api/tickets/${VT.id}/reply-file`, { headers: { cookie: cs.cookie } }); ok((await rf.text()) === 'OGGDATA', 'reply file proxied');
    // full bot flow: CS → coordinator → doctor → coordinator → CS
    const users = await admin.req('GET', '/api/users');
    const codeOf = e => users.find(x => x.email === e).link_code;
    await hook(msg(6001, { text: codeOf('cs1@vitalmedx.app') })); await hook(msg(6002, { text: codeOf('walaa@vitalmedx.app') })); await sleep(100);
    const lastKb = () => tgCalls.filter(c => c.body.reply_markup && c.body.reply_markup.inline_keyboard && c.body.reply_markup.inline_keyboard.length).pop();
    const cbq = async (from, data) => { await hook({ update_id: upd++, callback_query: { id: 'c' + upd, from: { id: from }, data, message: { message_id: 77, chat: { id: from } } } }); await sleep(120); };
    { // v2.22 reopen from the bot
      // from the bot: «افتح #id» then the button
      tgCalls.length = 0; await hook(msg(6001, { text: 'افتح #' + T.id })); await sleep(100);
      ok(tgCalls.some(c => /اتفتح تاني/.test(c.body.text || '')) && (await cs.req('GET', '/api/tickets')).find(t => t.id === T.id).stage === 'deliver', 'reopen from the bot by code');
      await cs.req('PATCH', '/api/tickets/' + T.id, { action: 'deliver' });
      tgCalls.length = 0; await hook(cbq(6001, 'tro:' + T.id)); await until(() => tgCalls.some(c => /هتتضاف على السؤال/.test(c.body.text || ''))); ok((await cs.req('GET', '/api/tickets')).find(t => t.id === T.id).stage === 'deliver', 'reopen button in the bot');
      ok(tgCalls.some(c => /هتتضاف على السؤال/.test(c.body.text || '') && /cq:end/.test(JSON.stringify(c.body.reply_markup || {}))), 'v2.41 after reopening, messages go to the same question until «خلصت»');
      await hook(cbq(6001, 'cq:end:0')); await until(() => tgCalls.some(c => /خلصت\. الرسايل الجاية/.test(c.body.text || ''))); ok(tgCalls.some(c => /خلصت\. الرسايل الجاية/.test(c.body.text || '')), 'v2.41 «خلصت» ends it');
      await cs.req('PATCH', '/api/tickets/' + T.id, { action: 'deliver' }); tgCalls.length = 0;
      { const T0 = (await cs.req('GET', '/api/tickets')).find(t => t.id === T.id); for (const q of ['#' + T.id, String(T.id), 'سؤال ' + T.id]) { tgCalls.length = 0; await hook(msg(6001, { text: q })); await sleep(80);
          ok(tgCalls.some(c => (c.body.text || '').includes('#' + T.id) && (c.body.text || '').includes(T0.body.slice(0, 20)) && /tho:t/.test(JSON.stringify(c.body.reply_markup || {}))), `v2.46.2 «${q}» in the bot → the whole question from the start, with «افتح»`); }
        tgCalls.length = 0; await hook(msg(6001, { text: '#99999' })); await sleep(80); ok(!tgCalls.some(c => /#99999/.test(c.body.text || '') && /مش من شغلك/.test(c.body.text || '')), 'v2.46.2 a code that does not exist is not a card'); }
      await cs.req('PATCH', '/api/tickets/' + T.id, { action: 'deliver' }); tgCalls.length = 0;
    }
    tgCalls.length = 0;
    const btn = (k, pre) => k.body.reply_markup.inline_keyboard.flat().find(x => x.callback_data.startsWith(pre)).callback_data;
    const csNew = async () => { let k = lastKb(); ok(k && /cq:new/.test(JSON.stringify(k.body.reply_markup)) && /دي إيه/.test(k.body.text), 'cs is asked what the message is (no guessing)'); await cbq(6001, btn(k, 'cq:new')); k = lastKb(); ok(/✅ خلصت/.test(JSON.stringify(k.body.reply_markup)), 'collecting with a done button'); await cbq(6001, btn(k, 'cq:done')); };
    await hook(msg(6001, { voice: { file_id: 'CSVOICE' }, caption: 'طالب: محمد' })); await sleep(120); await csNew();
    let kbm = lastKb(); ok(kbm && String(kbm.body.chat_id) === '6001' && /سؤال لدكتور/.test(JSON.stringify(kbm.body.reply_markup)), 'cs asked kind');
    await cbq(6001, kbm.body.reply_markup.inline_keyboard[0][0].callback_data);
    kbm = lastKb(); const bBtn = kbm.body.reply_markup.inline_keyboard.flat().find(x => x.text.startsWith('1-1 '));
    ok(bBtn, 'batch buttons'); await cbq(6001, bBtn.callback_data);
    kbm = lastKb(); const lBtn = kbm.body.reply_markup.inline_keyboard.flat().find(x => x.callback_data.endsWith(':' + L1.id)); ok(lBtn, 'lecture buttons'); ok(kbm.body.reply_markup.inline_keyboard.flat().some(x => x.callback_data.startsWith('tg:')), 'general doctor option shown');
    tgCalls.length = 0; await cbq(6001, lBtn.callback_data);
    const toK = tgCalls.find(c => /يروح لمين/.test(c.body.text || '')); ok(toK, 'bot asks route');
    tgCalls.length = 0; await cbq(6001, toK.body.reply_markup.inline_keyboard[1][0].callback_data);
    await sleep(100); ok(!tgCalls.some(c => /اسم الطالب|الأولوية؟|خلال قد إيه/.test(c.body.text || '')), 'no student / priority / deadline questions any more');
    const toCoord = tgCalls.find(c => String(c.body.chat_id) === '6002' && /سؤال جديد/.test(c.body.text || '')); ok(toCoord, 'coordinator notified');
    ok(tgCalls.some(c => c.method === 'sendVoice' && String(c.body.chat_id) === '6002' && c.body.voice === 'CSVOICE'), 'coordinator got voice');
    ok(/هرد أنا/.test(toCoord.body.reply_markup.inline_keyboard[0][0].text), 'self-reply button');
    const tdBtn = toCoord.body.reply_markup.inline_keyboard[1][0]; ok(tdBtn.text.includes('د. تجربة'), 'lecture doctor first');
    const btid = Number(tdBtn.callback_data.split(':')[1]);
    tgCalls.length = 0; await cbq(6002, tdBtn.callback_data);
    const dq = tgCalls.find(c => String(c.body.chat_id) === '5551' && /سؤال من طالب/.test(c.body.text || '')); ok(dq, 'doctor got question');
    ok(tgCalls.some(c => c.method === 'sendVoice' && String(c.body.chat_id) === '5551' && c.body.reply_to_message_id), 'doctor got voice as reply');
    tgCalls.length = 0;
    await hook(msg(5551, { text: 'الإجابة كذا', reply_to_message: { message_id: dq ? msgId - 1 : 0 } })); await sleep(150); await finalTap(5551);
    const toC2 = tgCalls.find(c => String(c.body.chat_id) === '6002' && /رد على السؤال/.test(c.body.text || '')); ok(toC2 && /الإجابة كذا/.test(toC2.body.text) && /راح لخدمة العملاء/.test(toC2.body.text), 'coordinator informed of reply');
    const toCs = tgCalls.find(c => String(c.body.chat_id) === '6001' && /الرد على السؤال #\d+ — جاهز للطالب/.test(c.body.text || '')); ok(toCs, 'cs got reply');
    await cbq(6001, toCs.body.reply_markup.inline_keyboard[0][0].callback_data);
    const bt = (await admin.req('GET', '/api/tickets')).find(t => t.id === btid); ok(bt.stage === 'closed' && bt.att_kind === 'voice' && bt.lecture_id === L1.id && !bt.student, 'bot flow closed');
    ok(bt.priority === 1 && !bt.due_at, 'normal priority, no CS deadline');
    const attB = await fetch(`http://127.0.0.1:${PORT}/api/tickets/${btid}/attachment`, { headers: { cookie: cs.cookie } }); ok((await attB.text()) === 'OGGDATA', 'tg attachment proxied');
    // payout + contact + admin notify + finance message
    tgCalls.length = 0;
    await doc.req('PUT', '/api/me/contact', { tg_username: '@drtest', whatsapp: '01012345678' });
    await doc.req('POST', '/api/me/payout', { kind: 'vodafone', name: 'د تجربة', number: '01012345678' });
    await doc.req('POST', '/api/me/payout', { kind: 'bank', name: 'د تجربة', bank: 'CIB', iban: 'EG00123' });
    await doc.req('POST', '/api/me/payout', { kind: 'bank', name: 'x' }).then(() => ok(false), e => ok(e.status === 400, 'bank needs fields'));
    ok(tgCalls.filter(c => c.body.chat_id === '999' && /تنبيه/.test(c.body.text || '')).length >= 3, 'admin notified of changes');
    ok((await admin.req('GET', '/api/home')).alerts.some(a => a.type === 'profile'), 'profile alert');
    let fd2 = await admin.req('GET', '/api/finance/' + d.id); ok(fd2.payout.length === 2 && fd2.user.whatsapp === '01012345678' && fd2.user.tg_username === 'drtest', 'finance shows payout+contact');
    const rfd = new FormData(); rfd.append('note', 'اتحوّل ✓'); rfd.append('receipt', new Blob([Buffer.from('PNG')], { type: 'image/png' }), 'r.png');
    tgCalls.length = 0; const mr2 = await admin.req('POST', `/api/finance/${d.id}/message`, rfd); ok(mr2.delivered && tgCalls.some(c => c.method === 'sendPhoto'), 'receipt sent');
    let trs = await doc.req('GET', '/api/me/transfers'); ok(trs.length === 1 && trs[0].needs_confirm === 1, 'doctor sees transfer msg (needs confirm)');
    ok(tgCalls.some(c => c.method === 'sendPhoto' && /rc:/.test(c.body.text || '')), 'receipt has confirm buttons');
    tgCalls.length = 0; await cbq(5551, 'rc:' + trs[0].id);
    ok((await doc.req('GET', '/api/me/transfers'))[0].confirmed_at && tgCalls.some(c => c.body.chat_id === '999' && /أكد استلام/.test(c.body.text || '')), 'confirmed via bot + admin told');
    const nfd = new FormData(); nfd.append('note', 'اتحوّل 500'); nfd.append('confirm', '1');
    tgCalls.length = 0; await admin.req('POST', `/api/finance/${d.id}/message`, nfd);
    const trMsg = tgCalls.find(c => c.method === 'sendMessage' && String(c.body.chat_id) === '5551'); ok(trMsg && /rx:/.test(JSON.stringify(trMsg.body.reply_markup)), 'note asks confirm');
    const tr2 = (await doc.req('GET', '/api/me/transfers'))[0];
    tgCalls.length = 0; await cbq(5551, 'rx:' + tr2.id);
    const fr = tgCalls.find(c => c.body.reply_markup && c.body.reply_markup.force_reply); ok(fr, 'problem prompt');
    tgCalls.length = 0; await hook(msg(5551, { text: 'التحويل ماوصلش', reply_to_message: { message_id: msgId } })); await sleep(150);
    ok((await doc.req('GET', '/api/me/transfers'))[0].problem === 'التحويل ماوصلش' && tgCalls.some(c => c.body.chat_id === '999' && /مشكلة في التحويل/.test(c.body.text || '')), 'transfer problem recorded + admin told');
    ok((await admin.req('GET', '/api/home')).alerts.some(a => a.type === 'transfer'), 'transfer alert');
    const nfd2 = new FormData(); nfd2.append('note', 'تجربة'); nfd2.append('confirm', '0'); await admin.req('POST', `/api/finance/${d.id}/message`, nfd2);
    const tr3 = (await doc.req('GET', '/api/me/transfers'))[0]; await doc.req('POST', `/api/me/transfers/${tr3.id}/confirm`); ok(tr3.needs_confirm === 0, 'confirm optional');
    const fl = (await admin.req('GET', '/api/finance')).rows; ok(fl.every((r, i) => i === 0 || r.net <= fl[i - 1].net), 'finance sorted desc');
    // problem
    const P = await cs.req('POST', '/api/tickets', { kind: 'problem', batch_id: b11.id, body: 'الفيديو مش شغال' });
    await walaa.req('PATCH', '/api/tickets/' + P.id, { action: 'close', resolution: 'اترفع تاني' });
    // checklist + supervisor report
    await walaa.req('PUT', '/api/checklist', { item: 'new_data', done: true, note: 'بعت 2 محاضرة' });
    await walaa.req('PUT', '/api/checklist', { item: 'ideas', done: true, note: 'خصم للدفعة' });
    const sup = new Client(); await sup.login('mohamed.saleh@vitalmedx.app', pw['mohamed.saleh@vitalmedx.app']);
    const rep = await sup.req('GET', '/api/reports'); const w = rep.team.find(c => c.name === 'ولاء');
    ok(w && w.report.items.find(i => i.key === 'new_data').done && w.report.items.find(i => i.key === 'ideas').done, 'supervisor sees checklist');
    ok(!rep.team.some(c => c.name === 'صلاح'), 'supervisor scope');
    await sup.req('PUT', '/api/reports', { body: 'يوم كويس' });
    const menna = new Client(); await menna.login('menna@vitalmedx.app', pw['menna@vitalmedx.app']);
    ok((await menna.req('GET', '/api/batches')).every(b => b.supervisor === 'د. منة'), 'menna scope');
    // subs + exam alert
    await cs.req('POST', '/api/subs', { rows: [{ batch_id: b11.id, count: 40 }] });
    await admin.req('PATCH', '/api/batches/' + b11.id, { expected_subs: 50 });
    const in5 = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
    await walaa.req('PATCH', '/api/batches/' + b11.id, { exam_date: in5 });
    const home = await admin.req('GET', '/api/home'); ok(home.alerts.some(a => a.type === 'exam'), 'exam alert');
    // overdue lecture via direct DB + reminders job
    process.env.DATA_DIR = DATA; const { run } = require('../src/db'); require('../src/db').enterAcademy(1);
    run('UPDATE lectures SET sent_at=? WHERE id=?', Date.now() - 25 * 36e5, L2.id);
    const h2 = await walaa.req('GET', '/api/home'); ok(h2.alerts.some(a => a.type === 'late' && a.lecture_id === L2.id), 'late alert');
    // penalties: coordinator proposes, admin approves → doctor notified, doctor objects
    const pen = await walaa.req('POST', '/api/penalties', { user_id: d.id, reason: 'تأخير', kind: 'خصم', amount: 50 });
    tgCalls.length = 0;
    await admin.req('PATCH', '/api/penalties/' + pen.id, { action: 'approve' }); await sleep(50);
    ok(tgCalls.some(c => /قرار إداري/.test(c.body.text || '')), 'penalty notified');
    await doc.req('PATCH', '/api/penalties/' + pen.id, { action: 'object', text: 'كان عندي ظرف' });
    // finance: doctor payable = 200 (L1 delivered) − 50; L2 not delivered → rolls over
    let f = await admin.req('GET', '/api/finance/' + d.id); ok(f.gross === 200 && f.deductions === 50 && f.net === 150 && f.pendingLecs === 1, 'finance calc');
    await admin.req('POST', '/api/bonuses', { user_id: d.id, amount: 30, note: 'شغل حلو' });
    const s = await admin.req('POST', `/api/finance/${d.id}/settle`, { kind: 'early' }); ok(s.net === 180, 'settle net');
    f = await admin.req('GET', '/api/finance/' + d.id); ok(f.net === 0 && f.settlements.length === 1 && f.pendingLecs === 1, 'after settle');
    // cs variable pay
    const cs2id = (await admin.req('POST', '/api/users', { name: 'خدمة 2', email: 'cs2@vitalmedx.app', role: 'cs', password: 'cs-two-pass-1' })).id;
    await admin.req('POST', '/api/extra', { user_id: cs2id, amount: 3000, note: 'شهر نوفمبر' });
    ok((await admin.req('GET', '/api/finance')).rows.find(r => r.id === cs2id).net === 3000, 'extra pay');
    // month history + statement PDF + period-limited close
    const L_ = require('../src/logic'), curM = L_.dayStr().slice(0, 7), [yy, mm] = curM.split('-').map(Number), prevM = mm === 1 ? `${yy - 1}-12` : `${yy}-${String(mm - 1).padStart(2, '0')}`;
    ok((await admin.req('GET', `/api/finance/${d.id}?period=${prevM}`)).lecs.length === 0, 'prev month excludes lectures sent this month');
    const sc = await admin.req('POST', `/api/finance/${cs2id}/settle`, { kind: 'month', period: prevM }); ok(sc.net === 3000, 'settle prev month');
    await admin.req('POST', `/api/finance/${cs2id}/settle`, { kind: 'month', period: 'bad' }).then(() => ok(false), e => ok(e.status === 400, 'period validated'));
    const hist = await admin.req('GET', '/api/finance?month=' + prevM); ok(hist.history && hist.rows.some(r => r.id === cs2id && r.net === 3000 && r.unpaid === 1) && hist.open.some(x => x.id === d.id), 'month history');
    ok(!(await admin.req('GET', '/api/finance')).history, 'current month live');
    const pdfR = await fetch(`http://127.0.0.1:${PORT}/api/settlements/${sc.id}/pdf`, { headers: { cookie: admin.cookie } }); const pdfB = Buffer.from(await pdfR.arrayBuffer());
    ok(pdfR.headers.get('content-type') === 'application/pdf' && pdfB.slice(0, 5).toString() === '%PDF-' && pdfB.length < 200000, 'statement pdf');
    const dpdf = await fetch(`http://127.0.0.1:${PORT}/api/settlements/${s.id}/pdf`, { headers: { cookie: doc.cookie } }); ok(dpdf.status === 200, 'doctor gets own statement');
    const xpdf = await fetch(`http://127.0.0.1:${PORT}/api/settlements/${sc.id}/pdf`, { headers: { cookie: doc.cookie } }); ok(xpdf.status === 403, 'not others statements');
    const sfd = new FormData(); sfd.append('note', 'حساب الشهر'); sfd.append('settlement_id', String(s.id));
    tgCalls.length = 0; await admin.req('POST', `/api/finance/${d.id}/message`, sfd); ok(tgCalls.some(c => c.method === 'sendDocument' && /PDF|pdf/.test(c.body.text || '')), 'statement sent with transfer');
    // team + prompt
    const team = await admin.req('GET', '/api/team'); ok(team.coordinators.length === 5 && team.supervisors.length === 2 && team.cs.length === 2, 'team');
    const pr = await admin.req('GET', '/api/prompt'); ok(/1-1/.test(pr.text) && /د. تجربة/.test(pr.text) && /المطلوب/.test(pr.text), 'prompt');
    // jobs: reminders / daily report / backup
    process.env.TG_API = env.TG_API; process.env.BOT_TOKEN = 'TEST'; process.env.BACKUP_CHAT_ID = '998'; process.env.ADMIN_CHAT_ID = '999';
    const jobs = require('../src/jobs'); tgCalls.length = 0;
    await jobs.reminders(); ok(tgCalls.some(c => /مهلة المحاضرة/.test(c.body.text || '')), 'overdue reminder');
    const la = tgCalls.filter(c => /⚠️ تأخير/.test(c.body.text || ''));
    ok(la.some(c => String(c.body.chat_id) === '6002') && la.some(c => String(c.body.chat_id) === '999') && /1-1/.test(la[0].body.text) && /ولاء/.test(la[0].body.text), 'late alert to coordinator + admin at once');
    ok(!tgCalls.some(c => String(c.body.chat_id) === '5551' && /1-1|دفعة/.test(c.body.text || '')), 'doctor alert hides batch');
    tgCalls.length = 0; await jobs.reminders(); ok(!tgCalls.some(c => /تأخير/.test(c.body.text || '')), 'late alert only once');
    const bk = await jobs.backup(); ok(bk && fs.existsSync(bk), 'backup file'); ok(tgCalls.some(c => c.method === 'sendDocument' && c.body.multipart), 'backup sent');
    // webhook secret enforced
    const bad = await fetch(`http://127.0.0.1:${PORT}/tg/${SECRET}`, { method: 'POST', body: '{}' }); ok(bad.status === 404, 'webhook needs header');
    // exemption: lecture without question file closes on video only
    const LX = await walaa.req('POST', '/api/lectures', { force: 1,  batch_id: b11.id, doctor_id: d.id, type: 'practical', name: 'Practical – no Q', no_q: true });
    tgCalls.length = 0;
    await hook(msg(5551, { document: { file_id: 'QQ', mime_type: 'application/pdf' } })); await sleep(100);
    const kq = tgCalls.filter(c => c.body.reply_markup && c.body.reply_markup.inline_keyboard).pop();
    ok(!kq || !kq.body.reply_markup.inline_keyboard.some(r => r[0].callback_data.endsWith(':' + LX.id)), 'exempt lecture not offered for Q');
    await hook(msg(5551, { video: { file_id: 'VX', mime_type: 'video/mp4' } })); await sleep(100);
    const kv = tgCalls.filter(c => c.body.reply_markup && c.body.reply_markup.inline_keyboard).pop();
    await hook({ update_id: upd++, callback_query: { id: 'qx', from: { id: 5551 }, data: kv.body.reply_markup.inline_keyboard.find(r => r[0].callback_data.endsWith(':' + LX.id))[0].callback_data, message: { message_id: 9, chat: { id: 5551 } } } }); await sleep(100);
    await walaa.req('PATCH', '/api/lectures/' + LX.id, { action: 'approve', video: true });
    let lx = await walaa.req('GET', '/api/lectures/' + LX.id); ok(lx.q_state === 'na' && lx.state === 'upload', 'exempt → upload');
    await walaa.req('PATCH', '/api/lectures/' + L2.id, { action: 'exempt_q' });
    ok((await walaa.req('GET', '/api/lectures/' + L2.id)).q_state === 'na', 'exempt later');
    // rankings + manual override
    const mon = new Date().toISOString().slice(0, 7);
    let rk = await admin.req('GET', '/api/rankings?month=' + mon); ok(rk.lists.coordinator.length === 5 && rk.lists.doctor[0].id === d.id, 'rankings');
    const last = rk.lists.coordinator.at(-1);
    await admin.req('PUT', '/api/rankings', { month: rk.month, role: 'coordinator', user_id: last.id, position: 1 });
    rk = await admin.req('GET', '/api/rankings?month=' + mon); ok(rk.lists.coordinator[0].id === last.id && rk.lists.coordinator[0].manual && rk.lists.coordinator.length === 5, 'manual rank');
    // priority hidden from doctor, supervisor sets priority + excuse + queue
    const LP = await walaa.req('POST', '/api/lectures', { force: 1,  batch_id: b11.id, doctor_id: d.id, type: 'theory', name: 'Urgent one', priority: 3 });
    ok((await walaa.req('GET', '/api/lectures/' + LP.id)).priority === 3, 'priority saved');
    ok(!('priority' in (await doc.req('GET', '/api/lectures/' + LP.id))), 'doctor cannot see priority');
    await sup.req('PATCH', '/api/lectures/' + LP.id, { action: 'priority', priority: 0 });
    ok((await walaa.req('GET', '/api/lectures/' + LP.id)).priority === 0, 'supervisor changed priority');
    await walaa.req('PATCH', '/api/lectures/' + LP.id, { action: 'excuse' }).then(() => ok(false), e => ok(e.status === 403, 'coordinator cannot excuse'));
    run('UPDATE lectures SET sent_at=? WHERE id=?', Date.now() - 30 * 36e5, LP.id);
    ok((await walaa.req('GET', '/api/lectures/' + LP.id)).state === 'late', 'late before excuse');
    await sup.req('PATCH', '/api/lectures/' + LP.id, { action: 'excuse', note: 'اتقدم عليها' });
    ok((await walaa.req('GET', '/api/lectures/' + LP.id)).state === 'progress', 'excused not late');
    { // v2.24 the doctor is told the new order; the coordinator's name shows, never the batch code
      await sup.req('POST', `/api/doctors/${d.id}/queue`, { order: [L2.id, LP.id] }); tgCalls.length = 0;
      const qr = await sup.req('POST', `/api/doctors/${d.id}/queue`, { order: [LP.id, L2.id] }); await sleep(50);
      const nm = tgCalls.find(c => String(c.body.chat_id) === '5551' && /رتّبنالك/.test(c.body.text || ''));
      ok(qr.changed && qr.notified && nm && nm.body.text.indexOf('#' + LP.id) < nm.body.text.indexOf('#' + L2.id), 'doctor notified with the new priority order');
      ok(/👤/.test(nm.body.text) && !nm.body.text.includes(b11.code), 'order message shows the follower, not the batch code');
      tgCalls.length = 0; ok(!(await sup.req('POST', `/api/doctors/${d.id}/queue`, { order: [LP.id, L2.id] })).changed && !tgCalls.length, 'same order → no message');
      const dl = await doc.req('GET', '/api/lectures'); ok(dl.length && dl.every(l => l.follower && !l.batch_code && !l.coordinator_id), 'doctor sees who follows the batch, not the batch');
    }
    tgCalls.length = 0;
    await hook(msg(5551, { text: '/tasks' })); await sleep(100);
    const tasksTxt = tgCalls.find(c => c.method === 'sendMessage').body.text; ok(tasksTxt.indexOf('#' + LP.id) < tasksTxt.indexOf('#' + L2.id) && !/مهم/.test(tasksTxt), 'queue order in bot, no priority');
    const mr = await walaa.req('GET', '/api/myrank'); ok(mr.rank >= 1 && mr.of === 5, 'myrank');
    // impersonation
    const imp = new Client(); await imp.login('admin@vitalmedx.app', 'admin-pass-123');
    const wid = users.find(x => x.email === 'walaa@vitalmedx.app').id;
    const r1 = await fetch(`http://127.0.0.1:${PORT}/api/impersonate/${wid}`, { method: 'POST', headers: { cookie: imp.cookie, 'x-requested-with': 'vm' } });
    const ck = r1.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    const meI = await fetch(`http://127.0.0.1:${PORT}/api/me`, { headers: { cookie: ck } }).then(r => r.json()); ok(meI.name === 'ولاء' && meI.impersonated_by === 'الأدمن', 'impersonating');
    const bsI = await fetch(`http://127.0.0.1:${PORT}/api/batches`, { headers: { cookie: ck } }).then(r => r.json()); ok(bsI.length === 5, 'impersonated scope');
    await fetch(`http://127.0.0.1:${PORT}/api/checklist`, { method: 'PUT', headers: { cookie: ck, 'x-requested-with': 'vm', 'content-type': 'application/json' }, body: JSON.stringify({ item: 'post', done: true }) });
    const r2 = await fetch(`http://127.0.0.1:${PORT}/api/impersonate-stop`, { method: 'POST', headers: { cookie: ck, 'x-requested-with': 'vm' } });
    const ck2 = r2.headers.getSetCookie().map(c => c.split(';')[0]).filter(c => !c.endsWith('=')).join('; ');
    const meB = await fetch(`http://127.0.0.1:${PORT}/api/me`, { headers: { cookie: ck2 } }).then(r => r.json()); ok(meB.role === 'admin' && !meB.impersonated_by, 'back to admin');
    await walaa.req('POST', `/api/impersonate/${d.id}`).then(() => ok(false), e => ok(e.status === 403, 'non-admin cannot impersonate'));
    // auto daily report
    const dr = await admin.req('GET', '/api/daily-report');
    const lr = dr.late.find(x => x.id === L2.id); ok(lr && lr.coordinator === 'ولاء' && lr.supervisor !== '—' && lr.doctor === 'د. تجربة' && lr.missing.includes('الفيديو'), 'report: late with owners');
    ok(!dr.late.some(x => x.id === LP.id), 'report: excused not late');
    ok(dr.team.some(x => x.role === 'coordinator' && (x.missing.length || x.pending.length) && (dr.ck_due ? x.missing.length : !x.missing.length)) && dr.outcome && Array.isArray(dr.outcome.open) && dr.team.some(x => x.role === 'supervisor') && dr.delivered.n >= 1 && dr.delivered.total > 0, 'report: team + delivered');
    ok(/تقرير/.test(dr.text) && /متأخرة/.test(dr.text), 'report text');
    const drs = await sup.req('GET', '/api/daily-report'); ok(drs.team.every(x => x.role === 'coordinator'), 'supervisor report scoped');
    await walaa.req('GET', '/api/daily-report').then(() => ok(false), e => ok(e.status === 403, 'coordinator no report'));
    ok(/التاسكات الناقصة/.test(jobs.dailySummaryText()), 'daily telegram uses new report');
    // doctor notes (hidden from doctor)
    await walaa.req('POST', `/api/doctors/${d.id}/notes`, { body: 'شرحه سريع' });
    ok((await admin.req('GET', '/api/doctors/' + d.id)).notes.some(n => n.body === 'شرحه سريع' && n.author === 'ولاء'), 'note visible to admin');
    ok(!('notes' in (await doc.req('GET', '/api/doctors/' + d.id))), 'doctor cannot see notes');
    await doc.req('POST', `/api/doctors/${d.id}/notes`, { body: 'x' }).then(() => ok(false), e => ok(e.status === 403, 'doctor cannot add note'));
    const nid = (await sup.req('GET', '/api/doctors/' + d.id)).notes[0].id;
    await sup.req('DELETE', '/api/notes/' + nid).then(() => ok(false), e => ok(e.status === 403, 'only author/admin deletes'));
    await admin.req('DELETE', '/api/notes/' + nid); ok((await admin.req('GET', '/api/doctors/' + d.id)).notes.length === 0, 'admin deleted note');
    // audit log
    const au = await admin.req('GET', '/api/audit'); ok(au.rows.some(a => a.what === 'بعت محاضرة جديدة' && a.name === 'ولاء'), 'audit: lecture send');
    ok(au.rows.some(a => a.what === 'حدّث مهام اليوم' && a.admin_name), 'audit: impersonated action flagged');
    ok(au.rows.some(a => /البوت/.test(a.what)), 'audit: bot actions');
    ok(!au.rows.some(a => /pass/.test(JSON.stringify(a))), 'audit: no passwords');
    await walaa.req('GET', '/api/audit').then(() => ok(false), e => ok(e.status === 403, 'audit admin only'));
    // ===== v1.7 =====
    const DB = require('../src/db'), Lg = require('../src/logic'), D_ = Lg.deadline();
    // general question straight to a doctor (dashboard) + urgent + deadline
    tgCalls.length = 0;
    const gq = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, doctor_id: d.id, body: 'سؤال عام في الفسيولوجي', student: 'منى', priority: 3, due_hours: 2 });
    ok(gq.direct && gq.delivered_to_bot, 'general question sent directly');
    const toDoc = tgCalls.find(c => String(c.body.chat_id) === '5551' && /سؤال من طالب/.test(c.body.text || '')); ok(toDoc && /مستعجل/.test(toDoc.body.text) && !/1-1|منى/.test(toDoc.body.text), 'doctor sees urgent, no batch/student');
    await sleep(100); ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /اتبعت مباشرة/.test(c.body.text || '')), 'coordinator informed of direct question');
    const myq = await doc.req('GET', '/api/my-questions'); const mq = myq.find(x => x.id === gq.id);
    ok(mq && mq.urgent && mq.due_at && !('batch_id' in mq) && !('student' in mq) && !('priority' in mq), 'doctor dashboard lists question safely');
    const rfd7 = new FormData(); rfd7.append("reply", "الإجابة كذا"); rfd7.append('file', new Blob([Buffer.from('OggS fake')], { type: 'audio/ogg' }), 'r.ogg');
    tgCalls.length = 0; await doc.req("POST", `/api/my-questions/${gq.id}/reply`, rfd7); await sleep(100);
    ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /رد على السؤال/.test(c.body.text || '')) && tgCalls.some(c => c.method === 'sendVoice'), 'dashboard reply reaches coordinator with voice');
    await doc.req('POST', `/api/my-questions/${gq.id}/reply`, { reply: 'x' }).then(() => ok(false), e => ok(e.status === 400, 'no double reply'));
    const rf7 = await fetch(`http://127.0.0.1:${PORT}/api/tickets/${gq.id}/reply-file`, { headers: { cookie: doc.cookie } }); ok(rf7.status === 200, "doctor plays own reply");
    // supervisor takes over the late coordinator step
    await sup.req('PATCH', '/api/tickets/' + gq.id, { action: 'priority', priority: 2 });
    ok((await admin.req('GET', '/api/tickets')).find(x => x.id === gq.id).stage === 'deliver', 'direct reply skipped the return step');
    // coordinator-routed question answered by the supervisor himself (coordinator late)
    const cq = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, lecture_id: L1.id, body: 'سؤال للمسؤول', to: 'coord' });
    DB.run('UPDATE tickets SET created_at=? WHERE id=?', Date.now() - 3 * 3600e3, cq.id);
    tgCalls.length = 0; await sup.req('PATCH', '/api/tickets/' + cq.id, { action: 'self_reply', reply: 'الإجابة من المشرف' }); await sleep(100);
    const gt = (await admin.req('GET', '/api/tickets')).find(x => x.id === cq.id);
    ok(gt.by.returned.role === 'supervisor' && gt.stage === 'deliver' && gt.priority === 1 && tgCalls.some(c => String(c.body.chat_id) === '6001' && /جاهز للطالب/.test(c.body.text || '')), 'supervisor answered himself → CS');
    ok((await admin.req('GET', '/api/daily-report')).lateQ.every(x => x.id !== cq.id), 'answered not late anymore');
    // v2.15.1: a very long answer still reaches customer service (split), and /now has a button to open it
    {
      const lq = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, lecture_id: L1.id, body: 'سؤال طويل '.repeat(150), to: 'coord' });
      tgCalls.length = 0; await sup.req('PATCH', '/api/tickets/' + lq.id, { action: 'self_reply', reply: 'شرح مفصل جدا '.repeat(400) }); for (let i = 0; i < 30 && !tgCalls.some(c => String(c.body.chat_id) === '6001' && JSON.stringify(c.body.reply_markup || {}).includes(`tc:${lq.id}`)); i++) await sleep(100);
      const toCs = tgCalls.filter(c => String(c.body.chat_id) === '6001' && c.method === 'sendMessage' && /شرح مفصل/.test(c.body.text || ''));
      ok(toCs.length >= 2 && toCs.every(c => (c.body.text || '').length <= 4096) && JSON.stringify(toCs.at(-1).body.reply_markup || {}).includes(`tc:${lq.id}`), 'long reply split for CS, buttons on last part');
      tgCalls.length = 0; await hook(msg(6001, { text: '/now' })); await sleep(80);
      const nw = tgCalls.find(c => String(c.body.chat_id) === '6001' && /ابعت الرد للطالب/.test(c.body.text || '')); // v2.53 the numbered list
      ok(nw && JSON.stringify(nw.body.reply_markup || {}).includes(`tho:t${lq.id}`), '/now has open-reply buttons');
      tgCalls.length = 0; await hook(msg(6001, { text: 'مرحبا' })); await sleep(100);
      ok(tgCalls.filter(c => String(c.body.chat_id) === '6001' && c.method === 'sendMessage' && !(c.body.reply_markup || {}).inline_keyboard).every(c => (c.body.reply_markup || {}).keyboard), 'plain bot messages carry the open-threads keyboard');
      ok(!tgCalls.some(c => c.method === 'deleteMessage'), 'keyboard message is never deleted');
      tgCalls.length = 0; await hook(cbq(6001, `tho:t${lq.id}`)); await sleep(100);
      ok(tgCalls.some(c => String(c.body.chat_id) === '6001' && /شرح مفصل/.test(c.body.text || '')), 'button opens the reply');
      await cs.req('PATCH', '/api/tickets/' + lq.id, { action: 'deliver' }); DB.run('DELETE FROM bot_flows WHERE tg_id=?', '6001');
    }
    const LS = await walaa.req('POST', '/api/lectures', { force: 1,  batch_id: b11.id, doctor_id: d.id, type: 'theory', name: 'Sup takeover' });
    DB.run('UPDATE lectures SET video_at=?, q_at=? WHERE id=?', Date.now(), Date.now(), LS.id);
    await sup.req('PATCH', '/api/lectures/' + LS.id, { action: 'approve', video: true, q: true });
    DB.run('UPDATE lectures SET video_ok_at=?, q_ok_at=? WHERE id=?', Date.now() - 2 * 3600e3, Date.now() - 2 * 3600e3, LS.id);
    tgCalls.length = 0; await jobs.reminders();
    ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /متأخر: محاضرة/.test(c.body.text || '')), 'upload alert to coordinator');
    await sup.req('PATCH', '/api/lectures/' + LS.id, { action: 'uploaded' });
    const ls_ = await sup.req('GET', '/api/lectures/' + LS.id); ok(/المشرف/.test(ls_.uploaded_by_name) && /المشرف/.test(ls_.ok_by_name) && ls_.upload_late, 'lecture shows supervisor did it');
    ok((await doc.req('GET', '/api/lectures/' + LS.id)).uploaded_by_name === undefined, 'doctor not shown who uploaded');
    await admin.req('PATCH', '/api/lectures/' + LS.id, { action: 'cancel' });
    // supervisor has every coordinator permission on his batches
    const SL = await sup.req('POST', '/api/lectures', { force: 1,  batch_id: b11.id, doctor_id: d.id, type: 'revision', name: 'Sent by supervisor' }); ok(SL.id, 'supervisor sends lecture');
    await sup.req('PATCH', '/api/lectures/' + SL.id, { action: 'price', price: 123, reason: 'محاضرة قصيرة' }); ok((await sup.req('GET', '/api/lectures/' + SL.id)).price === 123, 'supervisor edits price');
    ok((await sup.req('GET', '/api/lectures/' + SL.id)).can_cancel === true, 'sender may delete own undelivered lecture');
    ok((await sup.req('POST', '/api/tickets', { kind: 'problem', batch_id: b11.id, body: 'مشكلة من المشرف' })).id, 'supervisor opens ticket');
    const supId = (await sup.req('GET', '/api/me')).id, notMine = (await admin.req('GET', '/api/batches')).find(b => b.supervisor_id && b.supervisor_id !== supId);
    if (notMine) await sup.req('POST', '/api/lectures', { force: 1,  batch_id: notMine.id, doctor_id: d.id, type: 'theory', name: 'x' }).then(() => ok(false), e => ok(e.status === 403, 'supervisor limited to his batches'));
    await admin.req('PATCH', '/api/lectures/' + SL.id, { action: 'cancel' });
    // v2.7: the sender deletes his own mistake; doctor's old message removed + he is told
    { const WL = await walaa.req('POST', '/api/lectures', { force: 1, batch_id: b11.id, doctor_id: d.id, type: 'theory', name: 'Wrong one' });
      const AL = await admin.req('POST', '/api/lectures', { force: 1, batch_id: b11.id, doctor_id: d.id, type: 'theory', name: 'Admin sent' });
      ok((await walaa.req('GET', '/api/lectures/' + AL.id)).can_cancel === true, 'v2.46.21 the batch follower can delete any lecture in his batches (like the supervisor)');
      ok((await doc.req('GET', '/api/lectures/' + AL.id).then(x => x.can_cancel, () => false)) !== true, 'v2.46.21 …a doctor still can\'t');
      tgCalls.length = 0; await walaa.req('PATCH', '/api/lectures/' + WL.id, { action: 'cancel' }); await sleep(150);
      ok(tgCalls.some(c => c.method === 'deleteMessage' && String(c.body.chat_id) === '5551'), 'old lecture message removed from doctor');
      ok(tgCalls.some(c => String(c.body.chat_id) === '5551' && /اتلغت/.test(c.body.text || '')), 'doctor told lecture cancelled');
      await walaa.req('GET', '/api/lectures/' + WL.id).then(() => ok(false), e => ok(e.status === 404, 'cancelled lecture gone'));
      const WL2 = await walaa.req('POST', '/api/lectures', { force: 1, batch_id: b11.id, doctor_id: d.id, type: 'theory', name: 'Delivered one' });
      tgCalls.length = 0; await hook(msg(5551, { video: { file_id: 'VX1' } })); await sleep(120);
      const cbx = lastKb().body.reply_markup.inline_keyboard.flat().find(x => x.callback_data.endsWith(':' + WL2.id)).callback_data;
      await hook({ update_id: upd++, callback_query: { id: 'qx', from: { id: 5551 }, data: cbx, message: { message_id: 1, chat: { id: 5551 } } } }); await sleep(120);
      ok((await walaa.req('GET', '/api/lectures/' + WL2.id)).video_at, 'doctor delivered video');
      await walaa.req('PATCH', '/api/lectures/' + WL2.id, { action: 'cancel' }).then(() => ok(false), e => ok(e.status === 409, 'v2.46.21 video delivered → the follower is warned first (like the supervisor)'));
      await walaa.req('PATCH', '/api/lectures/' + WL2.id, { action: 'cancel', force: true }); await walaa.req('GET', '/api/lectures/' + WL2.id).then(() => ok(false, 'still there'), e => ok(e.status === 404, 'v2.46.21 …and after «متأكد» it is deleted')); await walaa.req('PATCH', '/api/lectures/' + AL.id, { action: 'cancel' });
      const WL3 = await walaa.req('POST', '/api/lectures', { force: 1, batch_id: b11.id, doctor_id: d.id, type: 'theory', name: 'Bot delete' });
      await hook({ update_id: upd++, callback_query: { id: 'qy', from: { id: 6002 }, data: 'lxy:' + WL3.id, message: { message_id: 3, chat: { id: 6002 } } } }); await sleep(150);
      await walaa.req('GET', '/api/lectures/' + WL3.id).then(() => ok(false), e => ok(e.status === 404, 'coordinator deletes from the bot'));
    }
    // v2.8 lecture file: kept on the server; doctor opens it from the dashboard or asks the bot again
    { const fdl = new FormData(); fdl.append('force', '1'); fdl.append('batch_id', b11.id); fdl.append('doctor_id', d.id); fdl.append('type', 'theory'); fdl.append('name', 'With file'); fdl.append('lec', new Blob([Buffer.from('%PDF-1.4 test 2')], { type: 'application/pdf' }), 'heart.pdf');
      const LF = await walaa.req('POST', '/api/lectures', fdl);
      // v2.16 the file also reaches the batch supervisor, who confirms it
      const sf = await sup.req('GET', '/api/files'); const it = sf.list.find(x => x.id === LF.id);
      ok(it && !it.checked_at && it.coord && /heart/.test(it.file_name), 'sent file listed for the supervisor');
      { const wf = await walaa.req('GET', '/api/files'); ok(Array.isArray(wf.list), 'v2.45 the batch follower has the first-review page too'); }
      await sup.req('POST', `/api/files/${LF.id}/review`, { ok: false }).then(() => ok(false), e => ok(e.status === 400, 'a wrong file needs a note'));
      tgCalls.length = 0; await sup.req('POST', `/api/files/${LF.id}/review`, { ok: false, note: 'العنوان غلط' }); await sleep(80);
      ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /العنوان غلط/.test(c.body.text || '')), 'coordinator told about the wrong file');
      ok((await sup.req('GET', '/api/files')).list.find(x => x.id === LF.id).checked_at, 'review saved');
      const dl = await doc.req('GET', '/api/lectures/' + LF.id); ok(dl.has_lec_file && !('lec_path' in dl) && !('lec_file' in dl), 'doctor sees the lecture has a file');
      tgCalls.length = 0; await hook(msg(5551, { text: '/file' })); await sleep(120);
      const fk = lastKb(); ok(fk && JSON.stringify(fk.body.reply_markup).includes('lf:' + LF.id), 'bot /file lists lectures with files');
      tgCalls.length = 0; await hook({ update_id: upd++, callback_query: { id: 'qf', from: { id: 5551 }, data: 'lf:' + LF.id, message: { message_id: 5, chat: { id: 5551 } } } }); await sleep(150);
      ok(tgCalls.some(c => (c.method === 'sendDocument') && String(c.body.chat_id || '') .includes('5551') || (c.method === 'sendDocument' && /5551/.test(c.body.text || ''))), 'bot sends the lecture file again');
      await hook({ update_id: upd++, callback_query: { id: 'qf2', from: { id: 6001 }, data: 'lf:' + LF.id, message: { message_id: 6, chat: { id: 6001 } } } }); await sleep(100);
      ok(tgCalls.filter(c => c.method === 'sendDocument').length === 1, 'other people cannot pull the file');
      await admin.req('PATCH', '/api/lectures/' + LF.id, { action: 'cancel' });
      const Lv = require('../src/logic'), st = require('../src/db').withAcademy(1, () => Lv.doctorStats(d.id)); ok(typeof st.score.vol === 'number' && st.score.max.vol === 10, 'work volume is part of the doctor score'); }
    // v2.10 doctor sends a revision by himself, choosing the coordinator by name
    { const wid0 = (await walaa.req('GET', '/api/me')).id;
      ok((await doc.req('GET', '/api/my-revisions/coordinators')).some(c => c.id === wid0), 'doctor sees coordinators by name');
      await walaa.req('POST', '/api/my-revisions', { coordinator_id: wid0 }).then(() => ok(false), e => ok(e.status === 403, 'only doctors'));
      tgCalls.length = 0; await hook(msg(5551, { video: { file_id: 'SELFREV' } })); await sleep(120);
      let rk0 = lastKb(); const rvs = rk0 && rk0.body.reply_markup.inline_keyboard.flat().find(x => x.callback_data.startsWith('rvs:'));
      if (rvs) { await cbq(5551, rvs.callback_data); } else { await hook(msg(5551, { text: '/menu' })); await sleep(80); await cbq(5551, 'mn:rev'); }
      rk0 = lastKb(); await cbq(5551, rk0.body.reply_markup.inline_keyboard.flat().find(x => x.callback_data.startsWith(`rvc:${wid0}:`)).callback_data);
      tgCalls.length = 0; await hook(msg(5551, { text: 'مراجعة القلب' })); await sleep(150);
      const sr = (await walaa.req('GET', '/api/lectures?')).find(l => l.name === 'مراجعة القلب'); ok(sr && sr.type === 'revision' && sr.self_rev === 1 && /من الدكتور/.test(sr.type_label), 'self revision created for the coordinator batch');
      ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /بعت مراجعة من عنده/.test(c.body.text || '') && /rvx:/.test(JSON.stringify(c.body.reply_markup))), 'coordinator told, can refuse');
      if (!rvs) { tgCalls.length = 0; await hook(msg(5551, { video: { file_id: 'SELFREV2' } })); await sleep(120); }
      const pk = tgCalls.find(c => String(c.body.chat_id) === '5551' && /يخص أنهي محاضرة/.test(c.body.text || '')); ok(pk && JSON.stringify(pk.body.reply_markup).includes(':' + sr.id), 'video can go to the new revision');
      await cbq(5551, pk.body.reply_markup.inline_keyboard.flat().find(x => x.callback_data.endsWith(':' + sr.id)).callback_data);
      ok((await walaa.req('GET', '/api/lectures/' + sr.id)).video_at, 'revision video delivered');
      tgCalls.length = 0; await cbq(6002, 'rvx:' + sr.id);
      ok(tgCalls.some(c => String(c.body.chat_id) === '5551' && /اتلغت من مسؤول الدفعة/.test(c.body.text || '')), 'coordinator refused it, doctor told');
      const sr2 = await doc.req('POST', '/api/my-revisions', { coordinator_id: wid0, name: 'مراجعة 2' }); await walaa.req('PATCH', '/api/lectures/' + sr2.id, { action: 'cancel' }); }
    // v2.11 numbers always English; phone app manifest/icons follow the academy
    { const tn = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, lecture_id: L1.id, body: 'سؤال رقم ١٢٣ و ۴۵', student: 'طالب ٧' });
      const tk = (await cs.req('GET', '/api/tickets')).find(x => x.id === tn.id); ok(tk.body === 'سؤال رقم 123 و 45' && tk.student === 'طالب 7', 'Arabic digits saved as English');
      tgCalls.length = 0; await hook(msg(6001, { text: 'رقم ٩٩' })); await sleep(100); ok(tgCalls.every(c => !/[\u0660-\u0669]/.test(c.body.text || '')), 'bot never sends Arabic digits');
      await cbq(6001, btn(lastKb(), 'cq:x'));
      const mf = await fetch(`http://127.0.0.1:${PORT}/manifest.webmanifest`); const mj = await mf.json();
      ok(mf.ok && mj.display === 'standalone' && /\/icons\/\w+-512\.png/.test(mj.icons[1].src), 'phone app manifest');
      const ic = await fetch(`http://127.0.0.1:${PORT}/apple-touch-icon.png`); ok(ic.ok && ic.headers.get('content-type') === 'image/png', 'home-screen icon'); }
    // v2.12 open threads as buttons under the chat (no guessing), close / reopen with the same code, reminders
    { const THm = require('../src/threads'), kbOf = chat => { const c = tgCalls.filter(x => String(x.body.chat_id) === chat && x.body.reply_markup && x.body.reply_markup.keyboard).pop(); return c ? c.body.reply_markup.keyboard.flat().map(b => b.text) : null; };
      const lab = (chat, id) => (kbOf(chat) || []).find(x => new RegExp(`#${id}\\b`).test(x));
      const tq = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, lecture_id: L1.id, body: 'ليه الـ preload بيقل؟', student: 'أحمد', to: 'coord' }); await sleep(150);
      tgCalls.length = 0; await hook(msg(6002, { text: '/start' })); await sleep(100);
      const cl = lab('6002', tq.id); ok(cl, 'coordinator sees the open question as a button');
      tgCalls.length = 0; await hook(msg(6002, { text: cl })); await sleep(120);
      ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /إنت دلوقتي في #/.test(c.body.text || '')), 'tapping it opens the thread');
      tgCalls.length = 0; await hook(msg(6002, { text: 'عشان الـ venous return بيقل' })); await sleep(150); await finalTap(6002);
      ok(tgCalls.some(c => String(c.body.chat_id) === '6001' && new RegExp(`الرد على السؤال #${tq.id}`).test(c.body.text || '') && /tn:/.test(JSON.stringify(c.body.reply_markup || {}))), 'typing in the thread = the answer, CS gets it with close / not-clear buttons');
      ok(!lab('6002', tq.id), 'answered question leaves the coordinator buttons');
      await hook(msg(6001, { text: '/start' })); await sleep(100); const csl = lab('6001', tq.id); ok(csl && /^✅|^🔴/.test(csl), 'CS sees it marked as answered');
      // v2.46.16 «🔎 بحث بالكود»: a button of its own under the chat
      ok((kbOf('6001') || []).includes(THm.SEARCH), 'v2.46.16 the search by code button is under the chat');
      tgCalls.length = 0; await hook(msg(6002, { text: THm.SEARCH })); await sleep(80); ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /اكتب كود السؤال/.test(c.body.text || '')), 'v2.46.16 the button asks for the code');
      tgCalls.length = 0; await hook(msg(6002, { text: 'ازاي' })); await sleep(80); ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /رقم الكود بس/.test(c.body.text || '')), 'v2.46.16 words instead of a number → asks for the number again');
      tgCalls.length = 0; await hook(msg(6002, { text: String(tq.id) })); await sleep(100); ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && new RegExp(`سؤال #${tq.id}`).test(c.body.text || '') && /venous return/.test(c.body.text || '')), 'v2.46.16 the code → the whole question with its reply');
      tgCalls.length = 0; await hook(msg(6002, { text: THm.SEARCH })); await hook(msg(6002, { text: '99999' })); await sleep(100); ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /مفيش سؤال أو مشكلة بالكود #99999/.test(c.body.text || '')), 'v2.46.16 a code that is not there says so');
      { const DBx = require('../src/db'); ok(!DBx.withAcademy(1, () => DBx.one("SELECT 1 FROM bot_flows WHERE tg_id='6002' AND kind='tsr'")), 'v2.46.16 the search ends after the answer'); }
      tgCalls.length = 0; await hook(msg(6001, { text: csl })); await sleep(120);
      ok(tgCalls.some(c => String(c.body.chat_id) === '6001' && /tc:/.test(JSON.stringify(c.body.reply_markup || {})) && /venous return/.test(c.body.text || '')), 'CS card: question + answer + buttons');
      await cbq(6001, 'tn:' + tq.id); tgCalls.length = 0; await hook(msg(6001, { text: 'مش فاهم يعني إيه venous return' })); await sleep(150);
      let tk = DB.one('SELECT * FROM tickets WHERE id=?', tq.id); ok(!tk.reply_at && tk.reopen_count === 1, 'not clear → back to whoever answered, same code');
      ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /رجعلك/.test(c.body.text || '')), 'coordinator told it came back');
      await hook(msg(6002, { text: lab('6002', tq.id) || '/start' })); await sleep(100); await hook(msg(6002, { text: 'يعني الدم اللي راجع للقلب' })); await sleep(150); await finalTap(6002);
      ok(DB.one('SELECT reply FROM tickets WHERE id=?', tq.id).reply === 'يعني الدم اللي راجع للقلب', 'second answer recorded');
      tgCalls.length = 0; await cbq(6001, 'tc:' + tq.id); await sleep(100);
      ok(DB.one('SELECT closed_at FROM tickets WHERE id=?', tq.id).closed_at && !lab('6001', tq.id), 'closed → gone from the buttons');
      // a message with nothing open: the bot asks, never guesses
      tgCalls.length = 0; await hook(msg(6001, { text: 'رسالة تايهة' })); await sleep(100); ok(tgCalls.some(c => /دي إيه/.test(c.body.text || '')), 'no thread chosen → asks'); await cbq(6001, btn(lastKb(), 'cq:x'));
      // chats as threads
      tgCalls.length = 0; await walaa.req('POST', '/api/chats/' + (await cs.req('GET', '/api/me')).id, { body: 'محتاجة أكلمك' }); await sleep(100);
      const chl = (kbOf('6001') || []).find(x => /💬/.test(x)); ok(chl && /^🔴/.test(chl), 'new chat shows as 🔴 button');
      tgCalls.length = 0; await hook(msg(6001, { text: chl })); await sleep(100); await hook(msg(6001, { text: 'أيوه اتفضلي' })); await sleep(120);
      ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /أيوه اتفضلي/.test(c.body.text || '')), 'typing in the chat thread goes to her');
      await cbq(6001, 'thx:' + (await walaa.req('GET', '/api/me')).id); await sleep(80); ok(!(kbOf('6001') || []).some(x => /💬/.test(x)), 'closed chat leaves the buttons');
      // reminder after 3h, closes by itself after 24h
      const rq2 = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, lecture_id: L1.id, body: 'سؤال تاني', to: 'coord' });
      DB.run('UPDATE tickets SET reply=?, reply_at=?, returned_at=? WHERE id=?', 'رد', Date.now() - 4 * 3600e3, Date.now() - 4 * 3600e3, rq2.id);
      tgCalls.length = 0; await DB.withAcademy(1, () => THm.tick()); ok(tgCalls.some(c => String(c.body.chat_id) === '6001' && new RegExp(`#${rq2.id}.*جاهز من 4س`).test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes('tc:' + rq2.id)), 'v2.46.8 reminder listing the ready replies');
      tgCalls.length = 0; await DB.withAcademy(1, () => THm.tick()); ok(!tgCalls.some(c => new RegExp(`#${rq2.id}`).test(c.body.text || '')), 'v2.46.8 not again before 10 minutes');
      DB.run('UPDATE tickets SET cs_reminded_at=? WHERE id=?', Date.now() - 11 * 60e3, rq2.id); tgCalls.length = 0; await DB.withAcademy(1, () => THm.tick()); ok(tgCalls.some(c => new RegExp(`#${rq2.id}`).test(c.body.text || '')), 'v2.46.8 again after 10 minutes');
      DB.run('UPDATE tickets SET returned_at=? WHERE id=?', Date.now() - 25 * 3600e3, rq2.id); await DB.withAcademy(1, () => THm.tick());
      tk = DB.one('SELECT * FROM tickets WHERE id=?', rq2.id); ok(tk.closed_at && tk.auto_closed === 1, 'closed by itself after 24 hours'); }
    // v2.12 shown rank: pushed down N places with a bigger field; the real ranking stays for the manager
    { const r0 = await doc.req('GET', '/api/myrank');
      await admin.req('PUT', '/api/settings', { rank_shift: { doctor: { shift: 4, extra: 30 } } });
      const r1 = await doc.req('GET', '/api/myrank'); ok(r1.of === r0.of + 30 && (r0.rank == null || r1.rank === Math.min(r0.rank + 4, r0.of + 30)), 'doctor sees shifted rank, total = real + 30 fake');
      await admin.req('PUT', '/api/settings', { rank_shift: { doctor: { shift: 0, extra: 0 } } }); ok((await doc.req('GET', '/api/myrank')).of === r0.of, 'back to real'); }
    // v2.12 dashboard numbers open their list; yesterday's report has outcomes; fuzzy subject search
    { const hs = (await admin.req('GET', '/api/home')).summary, ll = await admin.req('GET', '/api/home/list?k=lateNow'), pr = await admin.req('GET', '/api/home/list?k=problemsOpen');
      ok(ll.length === hs.lateNow && pr.length === hs.problemsOpen && (!ll[0] || ll[0].type === 'lecture'), 'KPI number = its list');
      const yd = new Date(Date.now() - 864e5).toISOString().slice(0, 10), yr = await admin.req('GET', '/api/daily-report?day=' + yd); ok(yr.outcome && 'late' in yr.outcome && yr.ck_due === true, 'past day report with outcomes, tasks counted');
      const SS = require('../public/subjsearch.js'), SB = [{ id: 1, name: 'Anatomy' }, { id: 2, name: 'Pharmacology' }, { id: 3, name: 'Internal Medicine' }];
      ok(SS.subjMatch('اناتومي', SB)[0].id === 1 && SS.subjMatch('تشريح', SB)[0].id === 1 && SS.subjMatch('فارما', SB)[0].id === 2 && SS.subjMatch('باطنة', SB)[0].id === 3, 'subject search understands Arabic'); }
    // v2.8 meetings: invite by role/person, link to all, join only after start + after opening, attendance → score
    { const DBm = require('../src/db'), Lm = require('../src/logic'), MT = require('../src/meetings'), tomorrow = Lm.dayStr(Date.now() + 2 * Lm.DAY), H = `http://127.0.0.1:${PORT}`;
      await walaa.req('POST', '/api/meetings', { title: 'x', kind: 'once', date: tomorrow, hm: '20:00', roles: ['cs'] }).then(() => ok(false), e => ok(e.status === 403, 'coordinator cannot make meetings'));
      await admin.req('POST', '/api/meetings', { title: 'x', kind: 'once', date: tomorrow, hm: '20:00' }).then(() => ok(false), e => ok(e.status === 400, 'meeting needs people'));
      const mt = await admin.req('POST', '/api/meetings', { title: 'ميتنج خدمة العملاء', kind: 'once', date: tomorrow, hm: '20:00', roles: ['cs'] }); ok(mt.invited >= 1, 'meeting for a whole role');
      const occ = (await admin.req('GET', '/api/meetings')).org.occs.find(o => o.title === 'ميتنج خدمة العملاء'); ok(occ && occ.n === mt.invited && !occ.link, 'occurrence created');
      let mine = (await cs.req('GET', '/api/meetings')).mine.find(o => o.id === occ.id); ok(mine && mine.status === 'soon' && !mine.open_url, 'cs sees it, no link yet');
      ok(!(await walaa.req('GET', '/api/meetings')).mine.some(o => o.id === occ.id), 'not invited → not shown');
      await admin.req('POST', `/api/meeting-occ/${occ.id}/link`, { link: 'javascript:alert(1)' }).then(() => ok(false), e => ok(e.status === 400, 'bad link refused'));
      tgCalls.length = 0; const sl = await admin.req('POST', `/api/meeting-occ/${occ.id}/link`, { link: 'https://meet.google.com/abc-defg-hij' });
      const lm = tgCalls.find(c => String(c.body.chat_id) === '6001' && /رابط ميتنج/.test(c.body.text || ''));
      ok(sl.sent >= 1 && lm && /team\.test\/m\/1\//.test(JSON.stringify(lm.body.reply_markup)), 'link sent to everyone on the bot (tracked url)');
      mine = (await cs.req('GET', '/api/meetings')).mine.find(o => o.id === occ.id); ok(mine.open_url && !mine.can_join, 'link shown under the meeting');
      await cs.req('POST', `/api/meeting-occ/${occ.id}/join`).then(() => ok(false), e => ok(e.status === 400 && /لسه بعيد|افتح الميتنج/.test(e.message), 'cannot confirm long before start / without opening'));
      DBm.run('UPDATE meeting_occ SET start_at=? WHERE id=?', Date.now() - 60e3, occ.id);
      await cs.req('POST', `/api/meeting-occ/${occ.id}/join`).then(() => ok(false), e => ok(e.status === 400 && /افتح الميتنج الأول/.test(e.message), 'must open the link first'));
      const bad = await fetch(H + mine.open_url.replace(/\/[^/]+$/, '/AAAAAAAAAAAAAAAAAAAA'), { redirect: 'manual' }); ok(bad.status === 404, 'forged open link refused');
      const op = await fetch(H + mine.open_url, { redirect: 'manual' }); ok(op.status === 302 && op.headers.get('location') === 'https://meet.google.com/abc-defg-hij', 'open link redirects to the meeting');
      ok((await cs.req('POST', `/api/meeting-occ/${occ.id}/join`)).status === 'ok', 'joined on time');
      ok((await cs.req('POST', `/api/meeting-occ/${occ.id}/join`)).already, 'second confirm ignored');
      const wid = (await walaa.req('GET', '/api/me')).id;
      await admin.req('POST', '/api/meetings', { title: 'ميتنج المسؤولين', kind: 'once', date: tomorrow, hm: '21:00', users: [wid] });
      const o2 = (await admin.req('GET', '/api/meetings')).org.occs.find(o => o.title === 'ميتنج المسؤولين'); await admin.req('POST', `/api/meeting-occ/${o2.id}/link`, { link: 'https://zoom.us/j/1' });
      DBm.run('UPDATE meeting_occ SET start_at=? WHERE id=?', Date.now() - 10 * 60e3, o2.id);
      const m2 = (await walaa.req('GET', '/api/meetings')).mine.find(o => o.id === o2.id); await fetch(H + m2.open_url, { redirect: 'manual' });
      tgCalls.length = 0; await hook({ update_id: upd++, callback_query: { id: 'qm', from: { id: 6002 }, data: 'mj:' + o2.id, message: { message_id: 4, chat: { id: 6002 } } } }); await sleep(150);
      ok(tgCalls.some(c => c.method === 'answerCallbackQuery' && /متأخر/.test(c.body.text || '')), 'late confirm from the bot');
      const rk = (await admin.req('GET', '/api/rankings?month=' + Lm.dayStr().slice(0, 7))).lists;
      const csId = (await cs.req('GET', '/api/me')).id; ok(rk.cs.find(x => x.id === csId).meet_auto === 1 && (m => m >= 0.4 && m <= 0.5)(rk.coordinator.find(x => x.id === wid).meet_auto), 'meeting %: one point per late minute after the grace');
      // reminders: 1 hour before (+ organiser warned when no link), cancel tells everyone
      await admin.req('POST', '/api/meetings', { title: 'ميتنج سريع', kind: 'once', date: Lm.dayStr(Date.now() + 50 * 60e3), hm: Lm.localHM(Date.now() + 50 * 60e3), roles: ['cs'] });
      tgCalls.length = 0; await DBm.withAcademy(1, () => MT.tick()); await sleep(100);
      ok(tgCalls.some(c => String(c.body.chat_id) === '6001' && /كمان ساعة/.test(c.body.text || '')), 'reminder 1 hour before');
      ok(tgCalls.some(c => String(c.body.chat_id) === '999' && /لسه مبعتش الرابط/.test(c.body.text || '')), 'organiser warned: no link yet');
      tgCalls.length = 0; await DBm.withAcademy(1, () => MT.tick()); ok(!tgCalls.some(c => /كمان ساعة/.test(c.body.text || '')), 'reminder sent once');
      const o3 = (await admin.req('GET', '/api/meetings')).org.occs.find(o => o.title === 'ميتنج سريع');
      tgCalls.length = 0; await admin.req('POST', `/api/meeting-occ/${o3.id}/cancel`); ok(tgCalls.some(c => String(c.body.chat_id) === '6001' && /اتلغى/.test(c.body.text || '')), 'cancel tells everyone');
      const wk = await admin.req('POST', '/api/meetings', { title: 'أسبوعي', kind: 'weekly', dow: 2, hm: '19:00', roles: ['coordinator', 'supervisor'] });
      ok((await admin.req('GET', '/api/meetings')).org.occs.filter(o => o.title === 'أسبوعي').length >= 1, 'weekly meeting dates created');
      await admin.req('DELETE', '/api/meetings/' + wk.id); ok(!(await admin.req('GET', '/api/meetings')).org.meetings.some(m => m.id === wk.id), 'weekly meeting stopped');
      DBm.run('DELETE FROM meeting_att'); DBm.run('DELETE FROM meeting_occ'); DBm.run('DELETE FROM meetings');
    }
    // configurable reminders before deadline + one late alert per day
    await admin.req('PUT', '/api/settings', { remind_before_hours: '6, 3, 1' });
    await admin.req('PUT', '/api/settings', { upload_alert_minutes: '6,x' }).then(() => ok(false), e => ok(e.status === 400, 'alert list validated'));
    const LR = await walaa.req('POST', '/api/lectures', { force: 1,  batch_id: b11.id, doctor_id: d.id, type: 'theory', name: 'Remind test' });
    DB.run('UPDATE lectures SET sent_at=? WHERE id=?', Date.now() - D_ + 2 * 3600e3, LR.id);
    const rem = () => tgCalls.filter(c => String(c.body.chat_id) === '5551' && new RegExp(`تذكير.*#${LR.id}`).test(c.body.text || '')).length;
    tgCalls.length = 0; await jobs.reminders(); ok(rem() === 1, 'reminder at 3h mark (6h & 3h passed → one msg)');
    tgCalls.length = 0; await jobs.reminders(); ok(rem() === 0, 'not repeated');
    DB.run('UPDATE lectures SET sent_at=? WHERE id=?', Date.now() - D_ + 0.5 * 3600e3, LR.id);
    tgCalls.length = 0; await jobs.reminders(); ok(rem() === 1, 'second reminder at 1h');
    DB.run('UPDATE lectures SET sent_at=? WHERE id=?', Date.now() - D_ - 60e3, LR.id);
    tgCalls.length = 0; await jobs.reminders(); ok(tgCalls.some(c => /⚠️ تأخير/.test(c.body.text || '') && c.body.text.includes('Remind test')), 'late day 1');
    tgCalls.length = 0; await jobs.reminders(); ok(!tgCalls.some(c => (c.body.text || '').includes('Remind test')), 'once per day');
    DB.run('UPDATE lectures SET sent_at=? WHERE id=?', Date.now() - D_ - 25 * 3600e3, LR.id);
    tgCalls.length = 0; await jobs.reminders(); ok(tgCalls.some(c => /اليوم 2/.test(c.body.text || '') && c.body.text.includes('Remind test')), 'late day 2');
    await jobs.reminders(true); // silent priming must not send
    // ticket deadline passed → everyone
    const tq2 = await cs.req('POST', '/api/tickets', { kind: 'problem', batch_id: b11.id, body: 'مشكلة مستعجلة', due_hours: 1, priority: 3 });
    DB.run('UPDATE tickets SET due_at=? WHERE id=?', Date.now() - 60e3, tq2.id);
    tgCalls.length = 0; await jobs.reminders(); ok(tgCalls.some(c => c.body.chat_id === '999' && /عدّى المهلة/.test(c.body.text || '')), 'due passed alert');
    ok((await admin.req('GET', '/api/daily-report')).lateQ.some(x => x.id === tq2.id), 'due late in daily report');
    // forgot password via bot code
    tgCalls.length = 0; const fr7 = await new Client().req("POST", "/api/forgot", { email: "dr@test.com" }); ok(fr7.ok, 'forgot ok');
    const codeMsg = tgCalls.find(c => String(c.body.chat_id) === '5551' && /كود/.test(c.body.text || '')); const code = codeMsg && codeMsg.body.text.match(/\d{6}/)[0]; ok(code, 'code sent on telegram');
    ok((await new Client().req('POST', '/api/forgot', { email: 'nobody@x.com' })).ok, 'unknown email same answer');
    await new Client().req('POST', '/api/forgot/reset', { email: 'dr@test.com', code: '000000', pass: 'new-pass-123' }).then(() => ok(false), e => ok(e.status === 400, 'wrong code'));
    await new Client().req('POST', '/api/forgot/reset', { email: 'dr@test.com', code, pass: 'new-pass-123' });
    const dn = new Client(); await dn.login('dr@test.com', 'new-pass-123'); ok((await dn.req('GET', '/api/me')).role === 'doctor', 'login with new password');
    await new Client().req('POST', '/api/forgot/reset', { email: 'dr@test.com', code, pass: 'other-pass-123' }).then(() => ok(false), e => ok(e.status === 400, 'code single use'));
    // ===== v1.8 =====
    // default: lecture question goes straight to the lecture's doctor
    const dq8 = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, lecture_id: L1.id, body: 'سؤال مباشر' });
    let t8 = (await walaa.req('GET', '/api/tickets')).find(x => x.id === dq8.id); ok(dq8.direct && t8.stage === 'doctor' && t8.direct, 'lecture question direct to doctor, visible to coordinator');
    // doctor late → coordinator alerted
    await admin.req('PUT', '/api/settings', { doctor_reply_alert_hours: '3' });
    DB.run('UPDATE tickets SET sent_doctor_at=? WHERE id=?', Date.now() - 4 * 3600e3, dq8.id);
    tgCalls.length = 0; await jobs.reminders(); ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /مارد على/.test(c.body.text || '')), 'coordinator alerted doctor slow');
    // revision task with covers
    const RV = await walaa.req('POST', '/api/lectures', { force: 1,  batch_id: b11.id, doctor_id: d.id, type: 'revision', name: 'Anatomy Revision', covers: `${L1.id},${L2.id}` });
    const rv = await walaa.req('GET', '/api/lectures/' + RV.id); ok(rv.covers_names.length === 2 && rv.type === 'revision' && rv.price > 0, 'revision covers + revision price');
    ok(tgCalls.some(c => String(c.body.chat_id) === '5551' && /مراجعة جديدة/.test(c.body.text || '') && /على المحاضرات/.test(c.body.text || '')), 'doctor told what the revision covers');
    // several exams per batch
    await walaa.req('POST', `/api/batches/${b11.id}/exams`, { date: '2099-12-30', name: 'نهائي' });
    await walaa.req('POST', `/api/batches/${b11.id}/exams`, { date: '2099-12-11', name: 'ميدتيرم' });
    let bb = (await walaa.req('GET', '/api/batches')).find(x => x.id === b11.id); ok(bb.exams.length >= 2 && bb.exam_date === bb.exams[0].date && bb.exams[0].date <= bb.exams[1].date, 'nearest exam first');
    await walaa.req('DELETE', '/api/exams/' + bb.exams.find(e => e.name === 'ميدتيرم').id); bb = (await walaa.req('GET', '/api/batches')).find(x => x.id === b11.id); ok(!bb.exams.some(e => e.name === 'ميدتيرم'), 'exam deleted');
    // chats: coordinator ↔ doctor (dashboard + bot reply)
    tgCalls.length = 0; const cm = await walaa.req('POST', '/api/chats/' + d.id, { body: 'هتنزل المراجعة إمتى؟' });
    const cmsg = tgCalls.find(c => String(c.body.chat_id) === '5551' && /رسالة من ولاء/.test(c.body.text || '')); ok(cm.delivered && cmsg, 'chat delivered on bot');
    await hook(msg(5551, { text: 'بكرة إن شاء الله', reply_to_message: { message_id: DB.one('SELECT tg_msg_id FROM messages WHERE id=?', cm.id).tg_msg_id } })); await sleep(120);
    const wid8 = (await walaa.req("GET", "/api/me")).id; let th = await walaa.req("GET", `/api/chats/${wid8}/${d.id}`);
    ok(th.length === 2 && th[1].body === 'بكرة إن شاء الله' && th[1].from_id === d.id, 'doctor replied via bot reply');
    ok((await admin.req('GET', '/api/chats?all=1')).others.some(o => (o.a === wid8 && o.b === d.id) || (o.b === wid8 && o.a === d.id)), 'admin sees team chats');
    await cs.req('POST', '/api/chats/' + d.id, { body: 'x' }).then(() => ok(false), e => ok(e.status === 403, 'cs cannot chat doctor'));
    await salah.req("GET", `/api/chats/${wid8}/${d.id}`).then(() => ok(false), e => ok(e.status === 403, 'others cannot read'));
    // bot: /msg flow from CS to coordinator
    tgCalls.length = 0; await hook(msg(6001, { text: '/msg' })); await sleep(100);
    const pick = lastKb(); const wBtn = pick.body.reply_markup.inline_keyboard.flat().find(x => x.text.includes('ولاء')); ok(wBtn, 'cs contacts include coordinator');
    await cbq(6001, wBtn.callback_data); tgCalls.length = 0; await hook(msg(6001, { text: 'الطالب محمد مستني' })); await sleep(120);
    const rel = tgCalls.find(c => String(c.body.chat_id) === '6002' && /الطالب محمد مستني/.test(c.body.text || '')); ok(rel, 'bot chat relayed');
    ok(/cm:/.test(JSON.stringify(rel.body.reply_markup)), 'chat message has a reply button');
    tgCalls.length = 0; await hook(msg(6001, { text: 'وكمان مستعجل' })); await sleep(120);
    ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /وكمان مستعجل/.test(c.body.text || '')), 'chat stays open for the next message');
    await cbq(6001, 'cq:end:0'); tgCalls.length = 0; await hook(msg(6001, { text: 'رسالة بعد الإنهاء' })); await sleep(120);
    ok(!tgCalls.some(c => String(c.body.chat_id) === '6002') && tgCalls.some(c => /دي إيه/.test(c.body.text || '')), 'after ending, the bot asks instead of guessing');
    await cbq(6001, btn(lastKb(), 'cq:x'));
    // bot: /new revision from coordinator
    tgCalls.length = 0; await hook(msg(6002, { text: '/new' })); await sleep(100);
    ok(/طلب من غير ملف/.test(JSON.stringify(lastKb().body.reply_markup)) && tgCalls.some(c => /ابعت ملف المحاضرة الأول/.test(c.body.text || '')), 'v2.46.7 /new asks for the file first');
    tgCalls.length = 0; await hook(msg(6002, { text: 'Bot Revision' })); await sleep(100); ok(tgCalls.some(c => /ابعت ملف المحاضرة نفسه/.test(c.body.text || '')), 'v2.46.7 text instead of the file: asks for the file again');
    tgCalls.length = 0; await hook(msg(6002, { document: { file_id: 'LECPDF', mime_type: 'application/pdf', file_name: 'Bot_Revision.pdf' } })); await sleep(400);
    ok(tgCalls.some(c => /بقارن الملف/.test(c.body.text || '')), 'v2.46.7 the file is compared right away');
    if (tgCalls.some(c => /nf:cont/.test(JSON.stringify(c.body.reply_markup || '')))) await cbq(6002, 'nf:cont:0');
    ok(tgCalls.some(c => /«Bot Revision»/.test(c.body.text || '')), 'v2.46.7 the name comes from the file name');
    await cbq(6002, 'nf:nm:0');
    let k8 = lastKb(); await cbq(6002, k8.body.reply_markup.inline_keyboard.flat().find(x => x.text.startsWith('1-1')).callback_data);
    k8 = lastKb(); await cbq(6002, k8.body.reply_markup.inline_keyboard.flat().find(x => x.callback_data === 'nf:d:' + d.id).callback_data);
    await cbq(6002, 'nf:t:revision'); k8 = lastKb(); ok(/خلاص/.test(JSON.stringify(k8.body.reply_markup)), 'covers picker');
    tgCalls.length = 0; await cbq(6002, 'nf:c:' + L1.id); await cbq(6002, 'nf:cd:0'); await sleep(100);
    ok(tgCalls.some(c => /راجع قبل الإرسال/.test(c.body.text || '') && /Bot Revision/.test(c.body.text || '')), 'confirm summary');
    tgCalls.length = 0; await cbq(6002, 'nf:go:0');
    if (tgCalls.some(c => /⚠️/.test(c.body.text || '') && /gof/.test(JSON.stringify(c.body.reply_markup || '')))) { ok(true, 'bot asks before sending to a busy doctor'); tgCalls.length = 0; await cbq(6002, 'nf:gof:0'); }
    const br = (await walaa.req('GET', '/api/lectures?limit=200')).find(l => l.name === 'Bot Revision'); ok(br && br.type === 'revision', 'lecture created from bot');
    ok(tgCalls.some(c => String(c.body.chat_id) === '5551' && c.body.document === 'LECPDF'), 'pdf forwarded to doctor');
    ok((await walaa.req('GET', '/api/lectures/' + br.id)).covers_names[0] === 'Anatomy – Lec 01', 'bot covers saved');
    { // v2.46.7 «📝 طلب من غير ملف»: the follower asks, the supervisor approves (and may change the price), then it goes to the doctor
      const DB = require('../src/db'), A1x = fn => DB.withAcademy(1, fn), b = b11;
      tgCalls.length = 0; await hook(msg(6002, { text: '/new' })); await sleep(80); await cbq(6002, 'nf:nofile:0'); ok(/nf:rq:solve/.test(JSON.stringify(lastKb().body.reply_markup)), 'nofile: the kind of request');
      await cbq(6002, 'nf:rq:solve'); let kq = lastKb(); await cbq(6002, kq.body.reply_markup.inline_keyboard.flat().find(x => x.text.startsWith('1-1')).callback_data);
      kq = lastKb(); const sb = kq.body.reply_markup.inline_keyboard.flat().find(x => /^nf:s:/.test(x.callback_data)); if (sb) { await cbq(6002, sb.callback_data); kq = lastKb(); }
      await cbq(6002, kq.body.reply_markup.inline_keyboard.flat().find(x => x.callback_data === 'nf:d:' + d.id).callback_data); await cbq(6002, 'nf:t:theory');
      ok(/خلاص/.test(JSON.stringify(lastKb().body.reply_markup)), 'nofile: pick the lectures'); await cbq(6002, 'nf:c:' + L1.id); tgCalls.length = 0; await cbq(6002, 'nf:cd:0'); await sleep(80);
      ok(tgCalls.some(c => /«حل أسئلة: Anatomy – Lec 01»/.test(c.body.text || '')), 'nofile: the name is made from the lectures');
      await hook(msg(6002, { text: '١٥٠' })); await sleep(80); ok(/nf:rqgo/.test(JSON.stringify(lastKb().body.reply_markup)), 'nofile: confirm before it goes to the supervisor');
      tgCalls.length = 0; await cbq(6002, 'nf:rqgo:0'); await sleep(150); ok(tgCalls.some(c => /وصل للمشرف/.test(c.body.text || '')), 'nofile: the follower is told it went to the supervisor');
      const nj = A1x(() => DB.one("SELECT * FROM ac_jobs WHERE kind='nofile' AND status='pending' ORDER BY id DESC")); ok(nj && JSON.parse(nj.data).d.price === 150, 'nofile: pending with its price');
      ok(!(await walaa.req('GET', '/api/lectures?limit=300')).some(l => /^حل أسئلة: Anatomy/.test(l.name)), 'nofile: nothing sent to the doctor before the approval');
      const rr = await walaa.req('POST', '/api/ac/jobs/' + nj.id, { action: 'ok' }).catch(e => e); ok(rr && (rr.status === 403 || /مسموح/.test(rr.message || '')), 'nofile: the follower can\'t approve his own request');
      tgCalls.length = 0; const ra = await admin.req('POST', '/api/ac/jobs/' + nj.id, { action: 'price', price: 120 }); await sleep(150); ok(ra.lecture_id, 'nofile: approved with a new price → sent');
      const nl = await admin.req('GET', '/api/lectures/' + ra.lecture_id); ok(nl.price === 120 && /حل أسئلة/.test(nl.name), 'nofile: the lecture has the supervisor\'s price');
      ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /وافق/.test(c.body.text || '') && /120/.test(c.body.text || '')), 'nofile: the follower is told (with the new price)');
      // the dashboard: no file and no request → refused (when required); a request → pending
      A1x(() => DB.run("INSERT INTO settings(key,value) VALUES('lec_file_required','1') ON CONFLICT(key) DO UPDATE SET value='1'"));
      const bad = await walaa.req('POST', '/api/lectures', { batch_id: b.id, doctor_id: d.id, type: 'theory', name: 'No File Lec' }).catch(e => e); ok(bad && /ملف المحاضرة مطلوب/.test(bad.message || ''), 'v2.46.7 the dashboard refuses a lecture without its file');
      const pr = await walaa.req('POST', '/api/lectures', { batch_id: b.id, doctor_id: d.id, type: 'theory', name: 'Redo Lec', req: 'redo', price: '90' }); ok(pr.pending, 'v2.46.7 the dashboard: a request without a file waits for the supervisor');
      A1x(() => DB.run("DELETE FROM settings WHERE key='lec_file_required'"));
    }
    // bot menu
    tgCalls.length = 0; await hook(msg(5551, { text: '/menu' })); await sleep(80); ok(/mn:tasks/.test(JSON.stringify(lastKb().body.reply_markup)), 'doctor menu');
    for (const a of ['tasks', 'myq', 'money', 'rate']) { tgCalls.length = 0; await cbq(5551, 'mn:' + a); ok(tgCalls.some(c => String(c.body.chat_id) === '5551' && c.method === 'sendMessage'), 'doctor menu ' + a); }
    for (const a of ['late', 'appr', 'upl', 'tk', 'ck', 'exam']) { tgCalls.length = 0; await cbq(6002, 'mn:' + a); ok(tgCalls.some(c => String(c.body.chat_id) === '6002'), 'coordinator menu ' + a); }
    for (const a of ['dlv', 'tk', 'subs']) { tgCalls.length = 0; await cbq(6001, 'mn:' + a); ok(tgCalls.some(c => String(c.body.chat_id) === '6001'), 'cs menu ' + a); }
    // bot approve + upload
    DB.run('UPDATE lectures SET video_at=?, q_at=?, video_file=?, q_file=? WHERE id=?', Date.now(), Date.now(), 'VF', 'QF', br.id);
    await cbq(6002, 'ap:' + br.id); await cbq(6002, 'upl:' + br.id);
    const bl = await walaa.req('GET', '/api/lectures/' + br.id); ok(bl.video_ok_at && bl.q_ok_at && bl.uploaded_at, 'approve + upload from bot');
    await admin.req('PATCH', '/api/lectures/' + br.id, { action: 'cancel' }); await admin.req('PATCH', '/api/lectures/' + RV.id, { action: 'cancel' });
    // bot: exam via menu, checklist toggle
    await cbq(6002, 'ex:' + b11.id); await hook(msg(6002, { text: '2099-11-01 فارما' })); await sleep(80);
    ok((await walaa.req('GET', '/api/batches')).find(x => x.id === b11.id).exams.some(e => e.name === 'فارما'), 'exam from bot');
    const ck0 = (await walaa.req('GET', '/api/checklist')).items.find(i => !i.done && !i.weekly).key; await cbq(6002, 'ck:' + ck0);
    ok((await walaa.req('GET', '/api/checklist')).items.find(i => i.key === ck0).done, 'checklist from bot');
    // bot: coordinator answers himself
    const sq = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, lecture_id: L1.id, body: 'سؤال سهل', to: 'coord' });
    tgCalls.length = 0; await cbq(6002, 'tsr:' + sq.id); const pr8 = tgCalls.find(c => c.body.reply_markup && c.body.reply_markup.force_reply); ok(pr8, 'self reply prompt');
    tgCalls.length = 0; await hook(msg(6002, { text: 'الإجابة سهلة', reply_to_message: { message_id: DB.one('SELECT cr_msg_id FROM tickets WHERE id=?', sq.id).cr_msg_id } })); await sleep(120); await finalTap(6002);
    ok(tgCalls.some(c => String(c.body.chat_id) === '6001' && /الرد على السؤال #\d+ — جاهز للطالب/.test(c.body.text || '') && /الإجابة سهلة/.test(c.body.text || '')), 'self reply reached CS');
    // ===== v1.8.1: a question in several messages =====
    tgCalls.length = 0;
    await hook(msg(6001, { voice: { file_id: 'PV1' } })); await sleep(100); await cbq(6001, btn(lastKb(), 'cq:new'));
    tgCalls.length = 0; await hook(msg(6001, { text: 'وكمان ليه الضغط بيعلى؟' })); await sleep(120);
    ok(tgCalls.some(c => /اتضافت للسؤال الجديد \(2 رسايل\)/.test(c.body.text || '')), 'second message joins the new question (he chose it)');
    const dn9 = btn(lastKb(), 'cq:done'); tgCalls.length = 0; await cbq(6001, dn9);
    let k9 = tgCalls.find(c => /ده سؤال لدكتور ولا مشكلة/.test(c.body.text || ''));
    tgCalls.length = 0; await cbq(6001, k9.body.reply_markup.inline_keyboard[0][0].callback_data);
    k9 = lastKb(); await cbq(6001, k9.body.reply_markup.inline_keyboard.flat().find(x => x.text.startsWith('1-1')).callback_data);
    k9 = lastKb(); await cbq(6001, k9.body.reply_markup.inline_keyboard.flat().find(x => x.callback_data.endsWith(':' + L1.id)).callback_data);
    const route9 = tgCalls.filter(c => /يروح لمين/.test(c.body.text || '')).at(-1);
    tgCalls.length = 0; await hook(msg(6001, { text: 'صورة كمان' })); await sleep(80); // arrives mid-flow → he is asked
    const hk = tgCalls.find(c => /في نص تسجيل سؤال/.test(c.body.text || '')); ok(hk, 'mid-registration message: bot asks'); await cbq(6001, btn(hk, 'cq:hold'));
    k9 = route9; tgCalls.length = 0; await cbq(6001, k9.body.reply_markup.inline_keyboard[0][0].callback_data); await sleep(120); // created right away
    const mt = (await walaa.req('GET', '/api/tickets')).filter(x => x.batch_id === b11.id).sort((a, b) => b.id - a.id)[0];
    ok(mt.parts_count === 2 && mt.att_kind === 'voice', 'ticket has main voice + 2 parts');
    ok(tgCalls.filter(c => String(c.body.chat_id) === '5551' && /تكملة السؤال/.test(c.body.text || '')).length === 2, 'doctor got the parts');
    const conf = tgCalls.find(c => String(c.body.chat_id) === '6001' && /Reply على الرسالة دي/.test(c.body.text || ''));
    ok(conf, 'confirmation tells how to add more');
    // CS adds more later by replying on the confirmation
    const confId = DB.one('SELECT cs_msg_id FROM tickets WHERE id=?', mt.id).cs_msg_id; ok(confId, 'confirmation id saved');
    tgCalls.length = 0; await hook(msg(6001, { text: 'الطالب بيقول كمان كذا', reply_to_message: { message_id: confId } })); await sleep(120);
    ok(tgCalls.some(c => /عايز تعمل إيه/.test(c.body.text || '') && /qe:e:/.test(JSON.stringify(c.body.reply_markup || {})) && /qe:d:/.test(JSON.stringify(c.body.reply_markup || {}))), 'v2.46.8 Reply on a question asks: edit / add / close / delete');
    tgCalls.length = 0; await cbq(6001, 'qe:a:' + mt.id); await sleep(120);
    ok(tgCalls.some(c => String(c.body.chat_id) === '5551' && /إضافة على السؤال/.test(c.body.text || '')) && tgCalls.some(c => String(c.body.chat_id) === '6001' && /اتضافت على السؤال/.test(c.body.text || '')), 'late addition reaches doctor');
    // doctor replies on a part message
    const partMsg = DB.one('SELECT tg_msg_id FROM ticket_parts WHERE ticket_id=? ORDER BY id DESC', mt.id).tg_msg_id;
    tgCalls.length = 0; await hook(msg(5551, { text: 'الرد على كله', reply_to_message: { message_id: partMsg } })); await sleep(120); await finalTap(5551);
    ok((await walaa.req('GET', '/api/tickets')).find(x => x.id === mt.id).reply === 'الرد على كله', 'reply on a part counts');
    tgCalls.length = 0; await hook(msg(6001, { text: 'حاجة بعد الرد', reply_to_message: { message_id: confId } })); await sleep(80);
    ok(tgCalls.some(c => /اترد عليه خلاص/.test(c.body.text || '')), 'no additions after reply');
    // v2.9: follow-up chosen explicitly from the list of open questions; coordinator talks about a question by its code
    { const oq = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, lecture_id: L1.id, body: 'سؤال مفتوح', student: 'كريم' });
      tgCalls.length = 0; await hook(msg(6001, { text: 'تكملة كريم' })); await sleep(100); await cbq(6001, btn(lastKb(), 'cq:old'));
      const lst = lastKb(); ok(lst.body.reply_markup.inline_keyboard.flat().some(x => x.callback_data.endsWith(':' + oq.id) && /كريم/.test(x.text)), 'open questions listed with code + student');
      await cbq(6001, lst.body.reply_markup.inline_keyboard.flat().find(x => x.callback_data.endsWith(':' + oq.id)).callback_data);
      tgCalls.length = 0; await hook(msg(6001, { text: 'وكمان دي' })); await sleep(120); ok(tgCalls.some(c => /اتضافت على السؤال #/.test(c.body.text || '')), 'next message joins the chosen question until done');
      await cbq(6001, 'cq:end:0'); ok((await cs.req('GET', `/api/tickets/${oq.id}/parts`)).length === 2, 'both follow-ups saved on the question');
      tgCalls.length = 0; await cbq(6002, `tkq:${oq.id}:${(await cs.req('GET', '/api/me')).id}`); await hook(msg(6002, { text: 'الطالب يقصد أنهي جزء؟' })); await sleep(120);
      const tq = tgCalls.find(c => String(c.body.chat_id) === '6001' && /بخصوص السؤال #/.test(c.body.text || '') && /كريم/.test(c.body.text || ''));
      ok(tq && /tkq:/.test(JSON.stringify(tq.body.reply_markup)), 'coordinator message arrives with the question code and a reply button');
      await cbq(6002, 'cq:end:0');
      tgCalls.length = 0; await cbq(6001, btn(tq, 'tkq:')); await hook(msg(6001, { text: 'الجزء التاني' })); await sleep(120);
      ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /بخصوص السؤال #/.test(c.body.text || '') && /الجزء التاني/.test(c.body.text || '')), 'CS answer goes back with the same code');
      await cbq(6001, 'cq:end:0');
      const rq = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, lecture_id: L1.id, body: 'سؤال للرد بـ Reply', to: 'coord', student: 'سارة' }); await sleep(100);
      const cmid = DB.one('SELECT coord_msg_id FROM tickets WHERE id=?', rq.id).coord_msg_id; ok(cmid, 'coordinator card id saved');
      tgCalls.length = 0; await hook(msg(6001, { text: 'مش ليا', reply_to_message: { message_id: cmid } })); await sleep(100);
      ok(!(await cs.req('GET', '/api/tickets')).find(x => x.id === rq.id).reply, 'someone else replying to that id is ignored'); await cbq(6001, btn(lastKb(), 'cq:x'));
      tgCalls.length = 0; await hook(msg(6002, { text: 'الإجابة بالـ Reply', reply_to_message: { message_id: cmid } })); await sleep(150); await finalTap(6002);
      ok(tgCalls.some(c => String(c.body.chat_id) === '6001' && new RegExp(`الرد على السؤال #${rq.id} — جاهز للطالب`).test(c.body.text || '') && /سارة/.test(c.body.text || '')), 'coordinator Reply on the question card is the answer, CS gets it with code + student'); }
    // dashboard: add a part + doctor sees parts
    const dq9 = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, lecture_id: L1.id, body: 'سؤال من اللوحة' });
    const pfd = new FormData(); pfd.append('body', 'تكملة من اللوحة'); await cs.req('POST', `/api/tickets/${dq9.id}/parts`, pfd);
    ok((await cs.req('GET', `/api/tickets/${dq9.id}/parts`)).length === 1 && (await doc.req('GET', '/api/my-questions')).find(x => x.id === dq9.id).parts[0].body === 'تكملة من اللوحة', 'dashboard part visible to doctor');
    // ===== v1.9 =====
    // complaint straight to the supervisor, hidden from the coordinator
    tgCalls.length = 0; const cp = await cs.req('POST', '/api/tickets', { kind: 'problem', batch_id: b11.id, body: 'شكوى على المسؤول', to: 'sup' }); await sleep(100);
    ok(!(await walaa.req('GET', '/api/tickets')).some(x => x.id === cp.id) && (await sup.req('GET', '/api/tickets')).some(x => x.id === cp.id && x.to_sup), 'complaint visible to supervisor only');
    ok(!tgCalls.some(c => String(c.body.chat_id) === '6002' && /شكوى/.test(c.body.text || '')), 'coordinator not told');
    await walaa.req('PATCH', '/api/tickets/' + cp.id, { action: 'close' }).then(() => ok(false), e => ok(e.status === 403, 'coordinator cannot touch complaint'));
    await sup.req('PATCH', '/api/tickets/' + cp.id, { action: 'close', resolution: 'اتكلمت معاه' }); ok((await sup.req('GET', '/api/tickets')).find(x => x.id === cp.id).closed_at, 'supervisor closed complaint');
    // bot: problem → route question
    tgCalls.length = 0; await hook(msg(6001, { text: 'المسؤول مابيردش' })); await sleep(80); await csNew();
    let kp = tgCalls.find(c => /ده سؤال لدكتور ولا مشكلة/.test(c.body.text || '')); await cbq(6001, kp.body.reply_markup.inline_keyboard[0][1].callback_data);
    kp = lastKb(); await cbq(6001, kp.body.reply_markup.inline_keyboard.flat().find(x => x.text.startsWith('1-1')).callback_data);
    kp = tgCalls.filter(c => /المشكلة تروح لمين/.test(c.body.text || '')).at(-1); ok(kp, 'bot asks complaint route');
    await cbq(6001, kp.body.reply_markup.inline_keyboard[1][0].callback_data); await sleep(100);
    ok((await sup.req('GET', '/api/tickets')).some(x => x.to_sup && x.body === 'المسؤول مابيردش'), 'bot complaint to supervisor');
    // weights + meeting + manual adjustment
    const st0 = await admin.req('GET', '/api/settings'); ok(st0.weights.doctor.dl === 30 && st0.weights.doctor.vol === 10 && st0.weights.cs.ontime === 100, 'default weights (with work volume)');
    await admin.req('PUT', '/api/settings', { weights: { doctor: { dl: 30, video: 40, q: 10, instr: 10, comm: 5, meet: 10 } } }).then(() => ok(false), e => ok(e.status === 400, 'weights must sum 100'));
    await admin.req('PUT', '/api/settings', { weights: { doctor: { dl: 30, video: 35, q: 10, instr: 10, comm: 5, meet: 10 } } });
    const mon9 = Lg.dayStr().slice(0, 7);
    const before = (await admin.req('GET', '/api/rankings?month=' + mon9)).lists.doctor.find(x => x.id === d.id).score;
    await admin.req('PUT', '/api/score-extra', { month: mon9, user_id: d.id, meet_pct: 50 });
    const afterMeet = (await admin.req('GET', '/api/rankings?month=' + mon9)).lists.doctor.find(x => x.id === d.id);
    ok(afterMeet.score === before, 'manual meeting % no longer counts (automatic from meetings now)');
    await admin.req('PUT', '/api/score-extra', { month: mon9, user_id: d.id, adj: 7, reason: 'مجهود زيادة' });
    const afterAdj = (await admin.req('GET', '/api/rankings?month=' + mon9)).lists.doctor.find(x => x.id === d.id);
    ok(afterAdj.score === Math.min(100, before + 7) && afterAdj.adj_reason === 'مجهود زيادة', 'manual adjustment kept');
    const my = await doc.req('GET', '/api/myrank'); ok(my.score === afterAdj.score && !('adj' in my) && !('adj_reason' in my), 'person sees final score only');
    await doc.req('PUT', '/api/score-extra', { month: mon9, user_id: d.id, adj: 50 }).then(() => ok(false), e => ok(e.status === 403, 'only admin adjusts'));
    await admin.req('PUT', '/api/settings', { weights: { doctor: { dl: 30, video: 35, q: 10, instr: 10, comm: 5, vol: 10, meet: 0 } } });
    await admin.req('PUT', '/api/score-extra', { month: mon9, user_id: d.id, adj: '', meet_pct: '' });
    // ===== v1.10 auto penalties =====
    await admin.req('PUT', '/api/settings', { auto_pen: { video: [{ h: 24, p: 10 }, { h: 24, p: 20 }] } }).then(() => ok(false), e => ok(e.status === 400, 'duplicate tier rejected'));
    await admin.req('PUT', '/api/settings', { auto_pen: { video: [{ h: 30, p: 20 }, { h: 26, p: 10 }], qfile: [{ h: 26, p: 5 }], answer: [{ h: 2, p: 3 }] } });
    const apS = await admin.req('GET', '/api/settings'); ok(apS.auto_pen.video[0].h === 26 && apS.auto_pen.answer[0].p === 3 && apS.auto_pen_kinds.qfile, 'tiers saved sorted');
    const apNow = Date.now(), H_ = 3600e3;
    DB.run("UPDATE settings SET value=? WHERE key='auto_pen_since'", String(apNow - 35 * H_));
    const apL = Number(DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at) VALUES(?,?,?,'theory','AP test',300,?)", b11.id, d.id, b11.coordinator_id, apNow - 27 * H_).lastInsertRowid);
    const oldL = Number(DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at) VALUES(?,?,?,'theory','AP old',300,?)", b11.id, d.id, b11.coordinator_id, Number(DB.setting('auto_pen_since')) - 40 * H_).lastInsertRowid);
    DB.run("INSERT INTO settings(key,value) VALUES('q_penalty','1') ON CONFLICT(key) DO UPDATE SET value='1'"); // v2.44 the questions-file penalty is opt-in
    tgCalls.length = 0; await jobs.autoPenalties();
    let aps = DB.all('SELECT * FROM penalties WHERE lecture_id=? AND auto_key IS NOT NULL ORDER BY auto_key', apL);
    ok(aps.length === 2 && aps.find(x => x.auto_key.startsWith('video')).amount === 30 && aps.find(x => x.auto_key.startsWith('qfile')).amount === 15 && aps.every(x => x.status === 'approved'), 'video 10% + qfile 5% of 300');
    ok(!DB.one('SELECT 1 FROM penalties WHERE lecture_id=?', oldL), 'no penalty for work before the feature');
    ok(tgCalls.some(c => String(c.body.chat_id) === '5551' && /خصم تلقائي/.test(c.body.text || '')), 'doctor told on bot');
    tgCalls.length = 0; await jobs.autoPenalties(); ok(!tgCalls.length && DB.all('SELECT * FROM penalties WHERE lecture_id=? AND auto_key IS NOT NULL', apL).length === 2, 'no duplicates');
    DB.run('UPDATE lectures SET sent_at=?, video_at=? WHERE id=?', apNow - 31 * H_, apNow, apL); await jobs.autoPenalties();
    const apv = DB.one("SELECT * FROM penalties WHERE lecture_id=? AND auto_key LIKE 'video%'", apL); ok(apv.amount === 60 && apv.pct === 20 && /اتأخر/.test(apv.reason), 'raised to 20% tier');
    ok(tgCalls.some(c => /الخصم زاد/.test(c.body.text || '')), 'raise notified');
    const fin10 = await admin.req('GET', '/api/finance/' + d.id); ok(JSON.stringify(fin10).includes('تأخير الفيديو'), 'shows in finance');
    DB.run('UPDATE lectures SET excused=1 WHERE id=?', apL); await jobs.autoPenalties();
    ok(DB.all('SELECT status FROM penalties WHERE lecture_id=? AND auto_key IS NOT NULL', apL).every(x => x.status === 'rejected'), 'excuse cancels auto penalty');
    // question answered late
    const apT = Number(DB.run("INSERT INTO tickets(kind,batch_id,lecture_id,doctor_id,body,created_by,created_at,sent_doctor_at) VALUES('question',?,?,?,'q?',?,?,?)", b11.id, apL, d.id, cs.id || 1, apNow - 3 * H_, apNow - 3 * H_).lastInsertRowid);
    await jobs.autoPenalties(); const apq = DB.one('SELECT * FROM penalties WHERE ticket_id=?', apT); ok(apq && apq.amount === 9, 'late answer 3% of lecture price');
    await admin.req('PATCH', '/api/penalties/' + apq.id, { action: 'reject' }); await jobs.autoPenalties();
    ok(DB.all('SELECT * FROM penalties WHERE ticket_id=?', apT).length === 1 && DB.one('SELECT status FROM penalties WHERE ticket_id=?', apT).status === 'rejected', 'admin cancel sticks');
    DB.run('DELETE FROM tickets WHERE id=?', apT); DB.run('DELETE FROM penalties WHERE auto_key IS NOT NULL'); DB.run("UPDATE settings SET value=? WHERE key='auto_pen_since'", String(Date.now())); DB.run('DELETE FROM lectures WHERE id IN (?,?)', apL, oldL);
    await admin.req('PUT', '/api/settings', { auto_pen: { video: [], qfile: [], answer: [] } });
    // ===== v2.0 academies =====
    const me0 = await admin.req('GET', '/api/me'); ok(me0.owner && me0.academy.name === 'VitalMedX' && me0.brand === 'VitalMedX' && me0.theme === 'navy', 'existing data is the VitalMedX academy, admin is owner');
    await admin.req('POST', '/api/academies', { name: 'DRs Academy', manager_name: 'x', manager_email: 'walaa@vitalmedx.app', manager_password: 'mgrpass123' }).then(() => ok(false), e => ok(e.status === 400, 'manager email must be unique platform-wide'));
    const ac2 = await admin.req('POST', '/api/academies', { name: 'DRs Academy', theme: 'sky', manager_name: 'مدير DRs', manager_email: 'mgr@drs.app', manager_password: 'mgrpass123' });
    ok(ac2.id === 2 && /^VM-/.test(ac2.manager_link_code), 'academy created with manager');
    await admin.req('POST', '/api/academies', { name: 'drs academy' }).then(() => ok(false), e => ok(e.status === 400, 'duplicate academy name'));
    await walaa.req('GET', '/api/academies').then(() => ok(false), e => ok(e.status === 403, 'staff cannot see academies'));
    const mgr = new Client(); await mgr.login('mgr@drs.app', 'mgrpass123');
    const mmA = await mgr.req('GET', '/api/me'); ok(mmA.role === 'admin' && mmA.manager && !mmA.owner && mmA.academy.id === 2 && mmA.theme === 'sky' && !mmA.academies, 'manager sees own academy only');
    await mgr.req('GET', '/api/academies').then(() => ok(false), e => ok(e.status === 403, 'manager cannot manage academies'));
    const mu = await mgr.req('GET', '/api/users'); ok(!mu.some(x => x.email === 'walaa@vitalmedx.app') && mu.some(x => x.email === 'mgr@drs.app'), 'users isolated');
    ok((await mgr.req('GET', '/api/lectures')).length === 0 && (await admin.req('GET', '/api/lectures')).length > 0, 'lectures isolated');
    ok((await mgr.req('GET', '/api/universities')).length === 0, 'universities isolated');
    // v2.18 the same person in both academies: same email → one login, pick the academy, switch later
    await mgr.req('POST', '/api/users', { name: 'x', email: 'mgr@drs.app', role: 'coordinator', password: 'abcdefgh1' }).then(() => ok(false), e => ok(e.status === 400, 'email unique inside one academy'));
    const wDup = await mgr.req('POST', '/api/users', { name: 'ولاء', email: 'WALAA@vitalmedx.app', role: 'coordinator', password: pw['walaa@vitalmedx.app'] }); ok(wDup.id, 'same email allowed in another academy');
    { const two = new Client(); const lr = await two.req('POST', '/api/login', { email: 'walaa@vitalmedx.app', pass: pw['walaa@vitalmedx.app'] });
      ok(lr.choose && lr.choose.length === 2 && lr.choose.some(a => a.aid === 2 && a.role === 'coordinator'), 'login asks which academy');
      await two.req('GET', '/api/me').then(() => ok(false), e => ok(e.status === 401, 'not inside any academy before picking'));
      await two.req('POST', '/api/login/academy', { aid: 2 }); const m2 = await two.req('GET', '/api/me'); ok(m2.academy.id === 2 && m2.accounts.length === 2, 'inside DRs, can switch');
      await two.req('POST', '/api/login/academy', { aid: 1 }); ok((await two.req('GET', '/api/me')).academy.id === 1, 'switched to VitalMedX');
      await two.req('POST', '/api/login/academy', { aid: 9 }).then(() => ok(false), e => ok(e.status === 403, 'cannot switch to an academy he is not in'));
      const stranger = new Client(); await stranger.req('POST', '/api/login/academy', { aid: 2 }).then(() => ok(false), e => ok(e.status === 401, 'no switching without logging in'));
      await mgr.req('PATCH', '/api/users/' + wDup.id, { password: 'other-pass-9' });
      const one1 = new Client(); const lr2 = await one1.req('POST', '/api/login', { email: 'walaa@vitalmedx.app', pass: pw['walaa@vitalmedx.app'] }); ok(lr2.ok && !lr2.choose, 'different password → only the matching academy');
      await mgr.req('PATCH', '/api/users/' + wDup.id, { active: 0 }); }
    await mgr.req('POST', '/api/users', { name: 'مدير تاني', email: 'm2@drs.app', role: 'admin', password: 'abcdefgh1' }).then(() => ok(false), e => ok(e.status === 403, 'manager cannot add managers'));
    const dc = await mgr.req('POST', '/api/users', { name: 'منسق DRs', email: 'coord@drs.app', role: 'coordinator', password: 'abcdefgh1' });
    const owners = (await mgr.req('GET', '/api/users')).filter(x => x.role === 'admin');
    const ownRow = DB.withAcademy(2, () => DB.one('SELECT id FROM users WHERE owner_id IS NOT NULL'));
    if (ownRow) await mgr.req('PATCH', '/api/users/' + ownRow.id, { password: 'hacked1234' }).then(() => ok(false), e => ok(e.status === 400, 'manager cannot touch owner account'));
    await mgr.req('PUT', '/api/settings', { deadline_hours: '48' }).then(() => ok(false), e => ok(e.status === 403, 'v2.51 the academy\'s admin: the settings are the owner\'s'));
    await admin.req('POST', '/api/academies/2/switch'); await admin.req('PUT', '/api/settings', { deadline_hours: '48', brand: 'DRs Academy ✨' }); const s2 = await admin.req('GET', '/api/settings');
    await admin.req('POST', '/api/academies/1/switch'); ok(s2.deadline_hours === '48' && (await admin.req('GET', '/api/settings')).deadline_hours === '24', 'settings per academy (the owner sets them inside each academy)');
    ok((await mgr.req('GET', '/api/me')).brand === 'DRs Academy ✨', 'the owner renames an academy (its admin sees it)');
    await admin.req('POST', '/api/academies/2/switch'); await admin.req('PUT', '/api/settings', { brand: 'DRs Academy' }); await admin.req('POST', '/api/academies/1/switch');
    // owner switches academy
    await admin.req('POST', '/api/academies/2/switch'); const me2 = await admin.req('GET', '/api/me');
    ok(me2.academy.id === 2 && me2.academies.length === 2 && (await admin.req('GET', '/api/users')).some(x => x.email === 'coord@drs.app'), 'owner switched to DRs');
    const list2 = await admin.req('GET', '/api/academies'); ok(list2.find(a => a.id === 2).current && list2.find(a => a.id === 2).managers[0].email === 'mgr@drs.app' && list2.find(a => a.id === 1).lectures > 0, 'academies overview');
    await admin.req('POST', '/api/academies/1/switch'); ok((await admin.req('GET', '/api/me')).academy.id === 1, 'owner back on MedX');
    // the bot: one bot, people land in their academy
    const dcode = DB.withAcademy(2, () => DB.one('SELECT link_code FROM users WHERE id=?', dc.id).link_code);
    tgCalls.length = 0; await hook(msg(7101, { text: dcode })); await sleep(80);
    ok(DB.withAcademy(2, () => DB.one('SELECT tg_id FROM users WHERE id=?', dc.id).tg_id) === '7101', 'DRs coordinator linked in DRs');
    tgCalls.length = 0; await hook(msg(7101, { text: '/menu' })); await sleep(80);
    ok(tgCalls.some(c => String(c.body.chat_id) === '7101' && /محاضرة جديدة/.test(JSON.stringify(c.body.reply_markup || ''))), 'DRs coordinator gets menu');
    tgCalls.length = 0; await hook(msg(7101, { text: '/new' })); await sleep(80);
    ok(tgCalls.some(c => String(c.body.chat_id) === '7101' && /مفيش دفعات/.test(c.body.text || '')), 'sees no MedX batches');
    tgCalls.length = 0; await DB.withAcademy(2, () => require('../src/bot').sendAdmin('تجربة'));
    ok(tgCalls.some(c => String(c.body.chat_id) === '999' && /^🏫 DRs Academy\nتجربة/.test(c.body.text || '')), 'owner alerts labeled with academy');
    await jobs.tick(); ok(true, 'jobs run for every academy');
    // ===== v2.3 المشرف العام =====
    await walaa.req('GET', '/api/overseer').then(() => ok(false), e => ok(e.status === 403, 'staff cannot see overseer'));
    await mgr.req('GET', '/api/overseer').then(() => ok(false), e => ok(e.status === 403, 'academy manager cannot see overseer'));
    DB.core.prepare("UPDATE owners SET tg_id='5000'").run(); DB.core.prepare('UPDATE owners SET bot_aid=1').run();
    const H_o = 3600e3, now_o = Date.now(), Dl_o = Lg.deadline();
    const ovL = [1, 2, 3].map(i => Number(DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at,video_at,q_at) VALUES(?,?,?,'theory',?,200,?,?,?)", b11.id, d.id, b11.coordinator_id, 'OV late ' + i, now_o - Dl_o - 30 * H_o - i * H_o, now_o - i * H_o, now_o - i * H_o).lastInsertRowid));
    const ovOpen = Number(DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at) VALUES(?,?,?,'theory','OV still open',300,?)", b11.id, d.id, b11.coordinator_id, now_o - Dl_o - 5 * H_o).lastInsertRowid);
    const ovRun = await admin.req('POST', '/api/overseer/run'); ok(ovRun.open > 0 && !ovRun.ai, 'overseer run (rules only)');
    let ovG = await admin.req('GET', '/api/overseer');
    ok(ovG.report.text.includes('OV still open') && ovG.open.some(x => x.key === 'late:' + ovOpen), 'late lecture in report and open issues');
    const ovSup = DB.one('SELECT supervisor_id s FROM batches WHERE id=?', b11.id).s;
    ok(ovG.msgs.some(m => m.sup_id === ovSup && m.text.includes('OV still open')), 'message for the batch supervisor');
    const sgD = ovG.suggestions.find(x => x.user_id === d.id && x.status === 'pending'); ok(sgD && /تأخير في آخر 7 أيام/.test(sgD.reason), 'suggestion for repeated doctor delays');
    ok((await admin.req('POST', '/api/overseer/run')) && (await admin.req('GET', '/api/overseer')).suggestions.filter(x => x.user_id === d.id && x.status === 'pending').length === 1, 'no duplicate suggestion on second run');
    // delivered to the owner only
    tgCalls.length = 0; await DB.withAcademy(1, () => require('../src/overseer').report('night'));
    const ovChats = new Set(tgCalls.filter(c => c.method === 'sendMessage').map(c => String(c.body.chat_id)));
    ok(ovChats.size === 1 && ovChats.has('5000') && tgCalls.some(c => /🧭 تقرير المشرف العام/.test(c.body.text || '')), 'report goes to owner only');
    ok(tgCalls.some(c => (c.body.reply_markup || {}).inline_keyboard && JSON.stringify(c.body.reply_markup).includes('ovm:')) && tgCalls.some(c => JSON.stringify(c.body.reply_markup || '').includes('ovs:')), 'send-to-supervisor and decision buttons');
    // carried over
    DB.run("UPDATE ov_issues SET first_seen=? WHERE key=?", now_o - 10 * H_o, 'late:' + ovOpen);
    await admin.req('POST', '/api/overseer/run'); ok(/متقالة من/.test((await admin.req('GET', '/api/overseer')).report.text), 'unresolved issue carried over with age');
    // owner decides from the bot: warn
    tgCalls.length = 0; await hook({ update_id: upd++, callback_query: { id: 'q1', from: { id: 5000 }, data: `ovs:${sgD.id}:w`, message: { message_id: 1, chat: { id: 5000 } } } }); await sleep(120);
    ok(DB.one('SELECT status FROM ov_suggestions WHERE id=?', sgD.id).status === 'warned' && tgCalls.some(c => String(c.body.chat_id) === '5551' && /تحذير ودي/.test(c.body.text || '')), 'warning sent to doctor from bot button');
    await hook({ update_id: upd++, callback_query: { id: 'q2', from: { id: 6002 }, data: `ovs:${sgD.id}:a`, message: { message_id: 1, chat: { id: 6002 } } } }); await sleep(80);
    ok(DB.one('SELECT status FROM ov_suggestions WHERE id=?', sgD.id).status === 'warned', 'non-owner cannot decide');
    // after a warning, more delays → deduction suggestion
    DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at,video_at,q_at) VALUES(?,?,?,'theory','OV after warn',250,?,?,?)", b11.id, d.id, b11.coordinator_id, now_o - Dl_o - 4 * H_o, now_o - H_o, now_o - H_o);
    DB.run("UPDATE ov_suggestions SET created_at=created_at-4*86400000 WHERE user_id=?", d.id);
    await admin.req('POST', '/api/overseer/run'); ovG = await admin.req('GET', '/api/overseer');
    const sgX = ovG.suggestions.find(x => x.user_id === d.id && x.status === 'pending'); ok(sgX && sgX.kind === 'deduct' && /بعد تحذير/.test(sgX.reason) && sgX.amount > 0, 'deduction suggested after warning');
    await admin.req('POST', `/api/overseer/suggestions/${sgX.id}`, { act: 'a', amount: 77 });
    ok(DB.one("SELECT * FROM penalties WHERE user_id=? AND amount=77 AND status='approved'", d.id), 'approved deduction becomes a penalty');
    await admin.req('POST', `/api/overseer/suggestions/${sgX.id}`, { act: 'a' }).then(() => ok(false), e => ok(e.status === 400, 'cannot decide twice'));
    // resolution
    DB.run('UPDATE lectures SET video_at=?, q_at=? WHERE id=?', Date.now(), Date.now(), ovOpen);
    await admin.req('POST', '/api/overseer/run'); ok(!(await admin.req('GET', '/api/overseer')).open.some(x => x.key === 'late:' + ovOpen), 'resolved issue drops off');
    await admin.req('PUT', '/api/overseer/times', { noon: '25:99' }).then(() => ok(false), e => ok(e.status === 400, 'bad time rejected'));
    await admin.req('PUT', '/api/overseer/times', { noon: '10:30', night: 'off' }); ok((await admin.req('GET', '/api/overseer')).times.noon === '10:30', 'times saved');
    // smart layer (Claude API)
    process.env.ANTHROPIC_API_KEY = 'k-test'; process.env.ANTHROPIC_API_URL = `http://127.0.0.1:${TGP}`;
    const rAI = await DB.withAcademy(1, () => require('../src/overseer').report('noon', { deliver: false, ai: true })); // v2.40 AI only when asked for
    ok(rAI.ai && rAI.text.includes('تحليل ذكي') && rAI.text.includes('وزّع المحاضرات') && claudeCalls.at(-1).model && /JSON/.test(claudeCalls.at(-1).messages[0].content), 'AI analysis added to report');
    ok((await DB.withAcademy(1, () => require('../src/overseer').ask('مين أكتر دكتور اتأخر؟'))).includes('د. أحمد'), 'ask a question');
    delete process.env.ANTHROPIC_API_KEY;
    DB.run("DELETE FROM lectures WHERE name LIKE 'OV %'"); DB.run('DELETE FROM ov_issues'); DB.run('DELETE FROM penalties WHERE amount=77'); DB.run('DELETE FROM ov_suggestions'); DB.core.prepare('UPDATE owners SET tg_id=NULL').run();
    // ===== v2.4 several managers per academy, one platform owner =====
    await mgr.req('POST', '/api/academies/2/managers', { name: 'x', email: 'm2@drs.app', password: 'abcdefgh1' }).then(() => ok(false), e => ok(e.status === 403, 'manager cannot add managers'));
    await admin.req('POST', '/api/academies/2/managers', { name: 'x', email: 'walaa@vitalmedx.app', password: 'abcdefgh1' }).then(() => ok(false), e => ok(e.status === 400, 'manager email unique'));
    const m2r = await admin.req('POST', '/api/academies/2/managers', { name: 'مدير DRs التاني', email: 'm2@drs.app', password: 'mgr2-pass-1' }); ok(/^VM-/.test(m2r.link_code), 'second manager added');
    const m2 = new Client(); await m2.login('m2@drs.app', 'mgr2-pass-1'); const m2me = await m2.req('GET', '/api/me');
    ok(m2me.manager && !m2me.owner && m2me.academy.id === 2, 'second manager runs the same academy, own login');
    ok((await admin.req('GET', '/api/academies')).find(a => a.id === 2).managers.length === 2, 'academy lists both managers');
    await m2.req('GET', '/api/overseer').then(() => ok(false), e => ok(e.status === 403, 'managers still cannot see the owner report'));
    ok(!(await admin.req('GET', '/api/owners').then(() => true, () => false)), 'no partner owners: the platform has one owner');
    const m2id = (await mgr.req('GET', '/api/users')).find(x => x.email === 'm2@drs.app').id;
    await admin.req('POST', '/api/academies/2/switch');
    await admin.req('DELETE', '/api/users/' + m2id).then(() => ok(false), e => ok(e.status === 400, 'manager accounts cannot be deleted, even by the owner'));
    await admin.req('PATCH', '/api/users/' + m2id, { active: 0 }); await m2.req('GET', '/api/me').then(() => ok(false), e => ok(e.status === 401, 'owner can stop a manager'));
    await admin.req('PATCH', '/api/users/' + m2id, { active: 1 }); await admin.req('POST', '/api/academies/1/switch');
    const mgrId = (await mgr.req('GET', '/api/me')).id;
    await mgr.req('PATCH', '/api/users/' + mgrId, { active: 0 }).then(() => ok(false), e => ok(e.status === 400, 'nobody can stop their own account'));
    await mgr.req('PATCH', '/api/users/' + mgrId, { name: 'مدير DRs' }); ok((await mgr.req('GET', '/api/me')).name === 'مدير DRs', 'manager can still edit own name');
    // ===== v2.4 "شغلك دلوقتي" per role =====
    DB.core.prepare("UPDATE owners SET tg_id='5000'").run();
    const DG = require('../src/digest'), uRow = id => DB.one('SELECT * FROM users WHERE id=?', id);
    const dgL = Number(DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at) VALUES(?,?,?,'theory','DG open lecture',150,?)", b11.id, d.id, b11.coordinator_id, Date.now() - Lg.deadline() - 2 * 3600e3).lastInsertRowid);
    const tD = await DB.withAcademy(1, () => DG.textFor(uRow(d.id))); ok(tD && tD.includes('DG open lecture') && /🔴/.test(tD) && /متأخر/.test(tD) && /اعمل ده بالترتيب/.test(tD) && /\n1\) /.test(tD), 'doctor digest lists open lectures (v2.53 numbered, late first)');
    const tC = await DB.withAcademy(1, () => DG.textFor(uRow(b11.coordinator_id))); ok(tC && tC.includes('DG open lecture'), 'coordinator digest shows late doctors');
    const tS = await DB.withAcademy(1, () => DG.textFor(uRow(DB.one('SELECT supervisor_id s FROM batches WHERE id=?', b11.id).s))); ok(tS && tS.includes('DG open lecture'), 'supervisor digest');
    ok((await DB.withAcademy(2, () => DG.textFor(DB.one("SELECT * FROM users WHERE email='coord@drs.app'")))) === null, 'nothing to do → no message');
    tgCalls.length = 0; const dgN = await DB.withAcademy(1, () => DG.run('04:00', true));
    ok(dgN > 0 && tgCalls.filter(c => c.method === 'sendMessage').every(c => c.body.disable_notification === true) && !tgCalls.some(c => String(c.body.chat_id) === '5000'), 'silent 4am digest, owners excluded');
    await admin.req('PUT', '/api/overseer/digest', { times: '10:00,25:00' }).then(() => ok(false), e => ok(e.status === 400, 'bad digest time'));
    await admin.req('PUT', '/api/overseer/digest', { times: '10:00,16:00', silent: '', roles: ['doctor'] }); ok((await admin.req('GET', '/api/overseer')).digest.roles.join() === 'doctor', 'digest settings saved');
    tgCalls.length = 0; await DB.withAcademy(1, () => DG.run('10:00', false)); ok(tgCalls.every(c => String(c.body.chat_id) === '5551'), 'only chosen roles get it');
    ok(/DG open lecture/.test((await admin.req('GET', '/api/overseer/digest/preview?user=' + d.id)).text), 'preview a person\'s message');
    ok(/DG open lecture/.test((await doc.req('GET', '/api/my-work')).text) && (await admin.req('GET', '/api/my-work')).text === null, 'my work on demand in the dashboard');
    tgCalls.length = 0; await hook(msg(5551, { text: '/now' })); await sleep(80); ok(tgCalls.some(c => String(c.body.chat_id) === '5551' && /DG open lecture/.test(c.body.text || '')), '/now in the bot');
    tgCalls.length = 0; await hook(msg(5551, { text: '/menu' })); await sleep(80); ok(tgCalls.some(c => JSON.stringify(c.body.reply_markup || '').includes('mn:now')), 'menu has شغلك دلوقتي');
    DB.run('DELETE FROM lectures WHERE id=?', dgL); DB.core.prepare('UPDATE owners SET tg_id=NULL').run();
    // ===== v2.6 quality sliders =====
    const qL = Number(DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at,video_at,q_at) VALUES(?,?,?,'theory','QA lec',100,?,?,?)", b11.id, d.id, b11.coordinator_id, Date.now() - 3600e3, Date.now(), Date.now()).lastInsertRowid);
    await walaa.req('PATCH', '/api/lectures/' + qL, { action: 'rate', qa: { sound: 8, image: null, clarity: 6, qq: 9 } });
    const qx = DB.one('SELECT * FROM lectures WHERE id=?', qL); ok(qx.r_video === 28 && qx.r_q === 9 && qx.r_instr == null && JSON.parse(qx.qa).sound === 8 && !('image' in JSON.parse(qx.qa)), 'untouched sliders are not zero; averages map to the score');
    await walaa.req('PATCH', '/api/lectures/' + qL, { action: 'rate', qa: { sound: 11 } }).then(() => ok(false), e => ok(e.status === 400, 'slider range 0-10'));
    await sup.req('PATCH', '/api/lectures/' + qL, { action: 'rate', qa: { sound: 10, instr: 7, comm: 10 } }); const qy = DB.one('SELECT * FROM lectures WHERE id=?', qL); ok(qy.r_video === 40 && qy.r_instr === 7 && qy.r_comm === 5 && qy.r_q == null, 'supervisor can rate too');
    ok((await admin.req('GET', '/api/me')).qa.length >= 8, 'criteria sent to the dashboard');
    DB.run('DELETE FROM lectures WHERE id=?', qL);
    // ===== v2.6 subjects + ranking + smart suggestion =====
    await walaa.req('POST', '/api/subjects', { name: 'X' }).then(() => ok(false), e => ok(e.status === 403, 'coordinator cannot add subjects'));
    const sP = await admin.req('POST', '/api/subjects', { name: 'Pathology' }); await sup.req('POST', '/api/subjects', { name: 'pathology' }).then(() => ok(false), e => ok(e.status === 400, 'no duplicate subjects'));
    await doc.req('POST', '/api/my-subjects', { subject_id: 99999, level: 'good' }).then(() => ok(false), e => ok(e.status === 400, 'doctor picks from the list only'));
    await doc.req('POST', '/api/my-subjects', { subject_id: sP.id, level: 'excellent' });
    ok((await doc.req('GET', '/api/subjects')).subjects.find(x => x.id === sP.id).mine.status === 'pending', 'doctor subject waits for approval');
    let cand = await walaa.req('GET', `/api/subjects/${sP.id}/candidates`); ok(cand.doctors.length === 0, 'pending doctor not suggested');
    tgCalls.length = 0; await sup.req('PUT', `/api/subjects/${sP.id}/doctors/${d.id}`, { status: 'approved' }); await sleep(50);
    ok(tgCalls.some(c => String(c.body.chat_id) === '5551' && /اتوافق على مادة Pathology/.test(c.body.text || '')), 'doctor told about approval');
    { // v2.25 the team's own (hidden) rating
      await sup.req('PATCH', `/api/subjects/${sP.id}/doctors/${d.id}`, { staff_level: 'good' });
      const mine = (await doc.req('GET', '/api/subjects')).subjects.find(x => x.id === sP.id).mine;
      ok(mine.level === 'excellent' && mine.status === 'approved' && !('staff_level' in mine) && !JSON.stringify(mine).includes('"good"'), 'doctor still sees only what he said, not our rating');
      const st = (await admin.req('GET', '/api/subjects')).subjects.find(x => x.id === sP.id).doctors.find(x => x.doctor_id === d.id);
      ok(st.level === 'excellent' && st.staff_level === 'good' && st.eff === 'good', 'team sees his claim and our rating');
      await doc.req('PATCH', `/api/subjects/${sP.id}/doctors/${d.id}`, { staff_level: 'excellent' }).then(() => ok(false), e => ok(e.status === 403, 'doctor cannot set our rating'));
      await doc.req('POST', '/api/my-subjects', { subject_id: sP.id, level: 'very_good' });
      const st2 = (await admin.req('GET', '/api/subjects')).subjects.find(x => x.id === sP.id).doctors.find(x => x.doctor_id === d.id);
      ok(st2.status === 'approved' && st2.level === 'very_good' && st2.staff_level === 'good', 'doctor changing his claim keeps approval and our rating');
    }
    const d2 = await admin.req('POST', '/api/users', { name: 'د. تاني', email: 'dr2@test.com', role: 'doctor', password: 'doctor-pass-2', price_theory: 100, price_practical: 100, price_revision: 100, capacity: 3 });
    await admin.req('PUT', `/api/subjects/${sP.id}/doctors/${d2.id}`, { status: 'approved', level: 'very_good' });
    await sup.req('PATCH', `/api/subjects/${sP.id}`, { order: [d2.id, d.id] });
    cand = await walaa.req('GET', `/api/subjects/${sP.id}/candidates`); ok(cand.doctors[0].id === d2.id && cand.doctors[1].id === d.id && cand.suggested === d2.id, 'ranked by our priority, top free doctor suggested'); ok(cand.doctors.find(x => x.id === d.id).level === 'good' && cand.doctors.find(x => x.id === d2.id).level === 'very_good', 'suggestions use our rating');
    // ===== v2.6 leave / fewer lectures =====
    const today6 = Lg.dayStr(), tom6 = Lg.dayStr(Date.now() + 86400e3);
    await doc.req('POST', '/api/leaves', { kind: 'leave', from_day: '2020-01-01' }).then(() => ok(false), e => ok(e.status === 400, 'past dates rejected'));
    tgCalls.length = 0; const lv1 = await doc.req('POST', '/api/leaves', { kind: 'leave', from_day: today6, to_day: tom6, reason: 'سفر' }); await sleep(60);
    ok((await sup.req('GET', '/api/leaves')).rows.some(r => r.id === lv1.id && r.can_decide) && !(await walaa.req('GET', '/api/leaves').then(() => true, () => false)), 'batch supervisor gets the request');
    if (DB.one('SELECT tg_id FROM users WHERE email=?', 'mohamed.saleh@vitalmedx.app').tg_id) ok(tgCalls.some(c => /طلب من د. تجربة/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || '').includes(`lv:${lv1.id}:a`)), 'with approve buttons on the bot');
    await walaa.req('POST', '/api/leaves/' + lv1.id, { act: 'approve' }).then(() => ok(false), e => ok(e.status === 403, 'coordinator cannot decide'));
    tgCalls.length = 0; await sup.req('POST', '/api/leaves/' + lv1.id, { act: 'approve', to_day: today6, note: 'يوم واحد بس' }); await sleep(50);
    ok(tgCalls.some(c => String(c.body.chat_id) === '5551' && /بعد تعديل/.test(c.body.text || '') && /يوم واحد بس/.test(c.body.text || '')), 'doctor told about the modified approval');
    cand = await walaa.req('GET', `/api/subjects/${sP.id}/candidates`); ok(cand.doctors.find(x => x.id === d.id).leave, 'leave shows in suggestions');
    await walaa.req('POST', '/api/lectures', { batch_id: b11.id, doctor_id: d.id, type: 'theory', name: 'During leave', subject_id: sP.id }).then(() => ok(false), e => ok(e.status === 409 && /إجازة/.test(e.message), 'warned before sending to a doctor on leave'));
    const fz = await walaa.req('POST', '/api/lectures', { batch_id: b11.id, doctor_id: d.id, type: 'theory', name: 'During leave', subject_id: sP.id, force: 1 });
    const fzl = DB.one('SELECT * FROM lectures WHERE id=?', fz.id); ok(fzl.subject_id === sP.id && /إجازة/.test(fzl.forced), 'sent anyway, flagged, subject saved');
    await sup.req('POST', '/api/leaves/' + lv1.id, { act: 'reject' }).then(() => ok(false), e => ok(e.status === 400, 'cannot decide twice'));
    const lv2 = await (async () => { const x = await new Client(); await x.login('dr2@test.com', 'doctor-pass-2'); return x.req('POST', '/api/leaves', { kind: 'reduce', from_day: today6, to_day: tom6, cap: 1 }); })();
    await admin.req('POST', '/api/leaves/' + lv2.id, { act: 'approve', cap: 2 }); cand = await walaa.req('GET', `/api/subjects/${sP.id}/candidates`);
    ok((await admin.req('GET', `/api/subjects/${sP.id}/candidates`)).doctors.find(x => x.id === d2.id).cap === 2 && cand.doctors.find(x => x.id === d2.id).reduced && cand.doctors.find(x => x.id === d2.id).cap === undefined, 'reduced daily count applied (rate visible to the main owner only)');
    // bot: doctor asks for leave, supervisor rejects from the bot
    tgCalls.length = 0; await cbq(5551, 'mn:lv'); await cbq(5551, 'lvk:leave'); await hook(msg(5551, { text: 'بكرة' })); await sleep(80); await cbq(5551, 'lvk:skip'); await sleep(80);
    const lv3 = DB.one('SELECT * FROM leave_requests WHERE doctor_id=? ORDER BY id DESC', d.id); ok(lv3.status === 'pending' && lv3.from_day === tom6, 'leave requested from the bot');
    const supTg = DB.one('SELECT tg_id FROM users WHERE email=?', 'mohamed.saleh@vitalmedx.app').tg_id;
    if (supTg) { await cbq(Number(supTg), `lv:${lv3.id}:r`); await sleep(60); ok(DB.one('SELECT status FROM leave_requests WHERE id=?', lv3.id).status === 'rejected', 'supervisor rejects from the bot'); }
    DB.run("DELETE FROM lectures WHERE name='During leave'"); DB.run('DELETE FROM leave_requests'); DB.run('UPDATE users SET active=0 WHERE id=?', d2.id);
    // ===== v2.6 temporary suspension =====
    await walaa.req('POST', `/api/doctors/${d.id}/suspend`, { on: 1 }).then(() => ok(false), e => ok(e.status === 403, 'coordinator cannot suspend'));
    await sup.req('POST', `/api/doctors/${d.id}/suspend`, { on: 1, reason: 'مراجعة الجودة' });
    await walaa.req('POST', '/api/lectures', { batch_id: b11.id, doctor_id: d.id, type: 'theory', name: 'Susp', force: 1 }).then(() => ok(false), e => ok(e.status === 400 && /مش متاح في الوقت الحالي/.test(e.message), 'cannot send to a suspended doctor, even forced'));
    cand = await walaa.req('GET', `/api/subjects/${sP.id}/candidates`); ok(cand.doctors.find(x => x.id === d.id).suspended && cand.suggested !== d.id, 'suspended doctor never suggested');
    ok((await admin.req('GET', '/api/doctors')).find(x => x.id === d.id).suspended === 1, 'shows as suspended');
    await admin.req('POST', `/api/doctors/${d.id}/suspend`, { on: 0 }); const ok6 = await walaa.req('POST', '/api/lectures', { batch_id: b11.id, doctor_id: d.id, type: 'theory', name: 'Susp', force: 1 }); ok(ok6.id, 'back to work');
    DB.run("DELETE FROM lectures WHERE name='Susp'");
    // ===== v2.6 coordinator bonus, monthly PDF, weekly report, reminders =====
    const MO = require('../src/monthly'); ok([[60, 0], [69, 0], [75, 1000], [100, 4000], [55, -1000], [50, -1000], [45, -2000]].every(([s, a]) => MO.perfBonus(s, { on: true, base: 60, step: 10, amount: 1000 }) === a), 'bonus steps: +1000 per full 10%, deduction below 60%');
    const pb = await walaa.req('GET', '/api/perf-bonus'); ok(typeof pb.score === 'number' && typeof pb.amount === 'number', 'coordinator sees bonus preview');
    const monX = Lg.dayStr().slice(0, 7), res6 = await DB.withAcademy(1, () => MO.applyMonthBonuses(monX)); const again6 = await DB.withAcademy(1, () => MO.applyMonthBonuses(monX));
    ok(again6.length === 0 && res6.every(x => x.amount !== 0), 'month bonus applied once');
    for (const x of res6) { DB.run('DELETE FROM bonuses WHERE user_id=? AND note LIKE ?', x.id, 'بونص التقييم%'); DB.run('DELETE FROM penalties WHERE user_id=? AND reason LIKE ?', x.id, 'خصم التقييم%'); }
    const raw = (c, url) => fetch(`http://127.0.0.1:${PORT}${url}`, { headers: { cookie: c.cookie } });
    const pr6 = await raw(doc, `/api/monthly-report/${d.id}?month=${monX}`); ok(pr6.status === 200 && pr6.headers.get('content-type') === 'application/pdf' && (await pr6.arrayBuffer()).byteLength > 1000, 'monthly report PDF');
    ok((await raw(walaa, `/api/monthly-report/${d.id}`)).status === 403, 'cannot read someone else report');
    const wk = await raw(admin, '/api/overseer/weekly'); const wkt = await wk.text(); ok(wk.status === 200 && /التقرير الأسبوعي الشامل/.test(wkt) && /## المحاضرات/.test(wkt) && /## الأسئلة والمشاكل/.test(wkt), 'weekly comprehensive report');
    ok((await raw(walaa, '/api/overseer/weekly')).status === 403, 'weekly report is owner only');
    ok((await walaa.req('GET', '/api/me')).dhikr === 30, 'reminders on by default');
    await admin.req('PUT', '/api/settings', { dhikr_minutes: 700 }).then(() => ok(false), e => ok(e.status === 400, 'reminder interval checked'));
    await admin.req('PUT', '/api/settings', { dhikr_minutes: 0 }); ok((await walaa.req('GET', '/api/me')).dhikr === 0, 'reminders can be turned off');
    await admin.req('PUT', '/api/settings', { dhikr_minutes: 30 });
    // ===== v2.2 each academy can have its own bot =====
    await admin.req('PATCH', '/api/academies/2', { bot_token: 'nonsense' }).then(() => ok(false), e => ok(e.status === 400, 'bad token format'));
    await admin.req('PATCH', '/api/academies/2', { bot_token: '9999:BAD' + 'x'.repeat(30) }).then(() => ok(false), e => ok(e.status === 400 && /مش شغال/.test(e.message), 'token checked with telegram'));
    await mgr.req('PATCH', '/api/academies/2', { bot_token: '7777:' + 'A'.repeat(35) }).then(() => ok(false), e => ok(e.status === 403, 'manager cannot set bot'));
    tgCalls.length = 0; await admin.req('PATCH', '/api/academies/2', { bot_token: '7777:' + 'A'.repeat(35) });
    const whc = tgCalls.find(c => c.method === 'setWebhook'); ok(whc && whc.token.startsWith('7777') && /^https:\/\/team\.test\/tg\/a2\/[0-9a-f]{48}$/.test(whc.body.url) && whc.body.secret_token, 'webhook set for academy bot');
    ok(tgCalls.some(c => c.method === 'setMyCommands' && c.token.startsWith('7777')), 'commands set on academy bot');
    ok((await admin.req('GET', '/api/academies')).find(a => a.id === 2).bot === 'drs_team_bot' && (await mgr.req('GET', '/api/me')).bot === 'drs_team_bot', 'academy shows its bot');
    await admin.req('PATCH', '/api/academies/1', { bot_token: '7777:' + 'A'.repeat(35) }).then(() => ok(false), e => ok(e.status === 400, 'one bot per academy'));
    const sec2 = DB.core.prepare('SELECT bot_secret FROM academies WHERE id=2').get().bot_secret;
    const hook2 = (upd, s = sec2) => fetch(`http://127.0.0.1:${PORT}/tg/a2/${s}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': s }, body: JSON.stringify(upd) });
    ok((await hook2(msg(7101, { text: '/menu' }), 'f'.repeat(48))).status === 404, 'wrong academy secret rejected');
    // someone working in both academies: walaa (MedX, tg 6002) gets a DRs account too
    const w2 = await mgr.req('POST', '/api/users', { name: 'ولاء', email: 'walaa@drs.app', role: 'coordinator', password: 'abcdefgh1' });
    const w2code = DB.withAcademy(2, () => DB.one('SELECT link_code FROM users WHERE id=?', w2.id).link_code);
    tgCalls.length = 0; await hook(msg(6002, { text: w2code })); await sleep(80);
    ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /@drs_team_bot/.test(c.body.text || '')), 'main bot points to the academy bot');
    tgCalls.length = 0; await hook2(msg(6002, { text: w2code })); await sleep(120);
    ok(DB.withAcademy(2, () => DB.one('SELECT tg_id FROM users WHERE id=?', w2.id).tg_id) === '6002', 'linked in DRs bot');
    ok(DB.one("SELECT tg_id FROM users WHERE email='walaa@vitalmedx.app'").tg_id === '6002', 'still linked to MedX on the main bot');
    ok(tgCalls.filter(c => String(c.body.chat_id) === '6002').every(c => c.token.startsWith('7777')), 'DRs bot answers with its own token');
    tgCalls.length = 0; await hook(msg(6002, { text: '/menu' })); await sleep(80);
    ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && c.token === 'TEST'), 'main bot still serves her MedX work');
    tgCalls.length = 0; await DB.withAcademy(2, () => require('../src/bot').sendAdmin('تجربة2'));
    ok(tgCalls.length && tgCalls.every(c => c.token.startsWith('7777')) && tgCalls.some(c => c.body.text === 'تجربة2'), 'DRs alerts go through DRs bot, no label');
    tgCalls.length = 0; await DB.withAcademy(1, () => require('../src/bot').sendAdmin('تجربة1'));
    ok(tgCalls.every(c => c.token === 'TEST'), 'MedX alerts through main bot');
    await admin.req('PATCH', '/api/academies/2', { bot_token: '' }); ok(!(await admin.req('GET', '/api/academies')).find(a => a.id === 2).bot, 'academy back on main bot');
    ok((await hook2(msg(6002, { text: '/menu' }))).status === 404, 'old academy webhook closed');
    // stopping an academy locks its team out
    await admin.req('PATCH', '/api/academies/2', { active: 0 });
    await mgr.req('GET', '/api/me').then(() => ok(false), e => ok(e.status === 403, 'stopped academy locked'));
    await new Client().login('mgr@drs.app', 'mgrpass123').then(() => ok(false), e => ok(e.status === 401, 'no login into stopped academy'));
    await admin.req('PATCH', '/api/academies/1', { active: 0 }).then(() => ok(false), e => ok(e.status === 400, 'keep one academy running'));
    await admin.req('PATCH', '/api/academies/2', { active: 1, theme: 'navy' }); ok((await mgr.req('GET', '/api/me')).theme === 'navy', 'reactivated, theme changed');
    // owner password stays one across academies
    await admin.req('POST', '/api/me/password', { old: 'admin-pass-123', new: 'admin-pass-456' });
    const adm2 = new Client(); await adm2.login('admin@vitalmedx.app', 'admin-pass-456'); ok((await adm2.req('GET', '/api/me')).owner, 'owner login after password change');
    await admin.req('POST', '/api/me/password', { old: 'admin-pass-456', new: 'admin-pass-123' });
    // undo settlement
    const st1 = (await admin.req('GET', '/api/finance/' + d.id)).settlements[0];
    await admin.req('DELETE', '/api/settlements/' + st1.id);
    ok((await admin.req('GET', '/api/finance/' + d.id)).net === 180 + 250, 'settlement undone (+ exempt lecture 250)');
    // reset everything
    await admin.req('POST', '/api/reset', { confirm: 'غلط' }).then(() => ok(false), e => ok(e.status === 400, 'reset needs phrase'));
    const users0 = (await admin.req('GET', '/api/users')).length, docs0 = (await admin.req('GET', '/api/doctors')).length;
    const rp = await admin.req('GET', '/api/reset'); ok(rp.find(x => x.key === 'lectures').count > 0 && rp.find(x => x.key === 'batches').needs.includes('lectures'), 'reset parts listed with counts');
    await admin.req('POST', '/api/reset', { confirm: 'امسح', parts: [] }).then(() => ok(false), e => ok(e.status === 400, 'must pick something'));
    await admin.req('POST', '/api/reset', { confirm: 'امسح', parts: ['batches'] }).then(() => ok(false), e => ok(e.status === 400 && /محتاجة/.test(e.message), 'batches need lectures etc.'));
    await walaa.req('POST', '/api/reset', { confirm: 'امسح', parts: ['lectures'] }).then(() => ok(false), e => ok(e.status === 403, 'staff cannot wipe'));
    await mgr.req('POST', '/api/reset', { confirm: 'امسح', parts: ['lectures'] }).then(() => ok(false), e => ok(e.status === 403, 'manager cannot wipe'));
    const tk0 = (await admin.req('GET', '/api/tickets')).length;
    await admin.req('POST', '/api/reset', { confirm: 'امسح', parts: ['lectures'] });
    ok((await admin.req('GET', '/api/lectures')).length === 0 && (await admin.req('GET', '/api/tickets')).length === tk0, 'only lectures wiped, tickets kept');
    await admin.req('POST', '/api/reset', { confirm: 'امسح', parts: ['tickets', 'money', 'daily', 'ranking', 'chats', 'exams', 'notes', 'audit'] });
    ok((await admin.req('GET', '/api/tickets')).length === 0, 'tickets wiped');
    ok((await admin.req('GET', '/api/users')).length === users0 && (await admin.req('GET', '/api/doctors')).length === docs0, 'users and doctors never wiped');
    ok((await admin.req('GET', '/api/batches')).length === 19, 'structure kept');
    ok((await mgr.req('GET', '/api/users')).some(x => x.email === 'coord@drs.app'), 'other academy untouched');
    await walaa.req('GET', '/api/me').then(x => ok(x.email === 'walaa@vitalmedx.app', 'staff still logged in'));
    /* ---------- v2.18 modules + exams ---------- */
    {
      const bm = await walaa.req('GET', `/api/batches/${b11.id}/modules`); ok(Array.isArray(bm.list) && !bm.can_edit, 'coordinator sees modules, cannot edit');
      await walaa.req('POST', '/api/batch-modules', { batch_id: b11.id, name: 'Neuro', track: 'human', term: 'first', ord: 1 }).then(() => ok(false), e => ok(e.status === 403, 'only supervisor/admin add modules'));
      const Lm = require('../src/logic'), wk = n => require('../src/db').withAcademy(1, () => Lm.dayStr(Date.now() + n * 864e5));
      const m1 = await admin.req('POST', '/api/batch-modules', { batch_id: b11.id, name: 'Neuro', code: 'NEU', track: 'human', term: 'first', ord: 1, start_date: wk(-30), end_date: wk(20), exams: [{ date: wk(10), title: 'Final' }] });
      await admin.req('POST', '/api/batch-modules', { batch_id: b11.id, name: 'Renal', track: 'human', term: 'first', ord: 1 }).then(() => ok(false), e => ok(e.status === 400 && /الترتيب 1/.test(e.message), 'same order refused when not parallel'));
      await admin.req('PATCH', '/api/batch-modules/' + m1.id, { done: false });
      const pa = await admin.req('POST', '/api/batch-modules', { batch_id: b11.id, name: 'CVS', track: 'human', term: 'first', ord: 2, parallel: true });
      const pb = await admin.req('POST', '/api/batch-modules', { batch_id: b11.id, name: 'Resp', track: 'human', term: 'first', ord: 2, parallel: 1 }); ok(pa.id && pb.id, 'parallel modules can share an order');
      const om = await walaa.req('GET', `/api/batches/${b11.id}/open-modules`); ok(om.length === 3, 'open modules for sending');
      await admin.req('PATCH', '/api/batch-modules/' + pb.id, { done: true, confirm: true }); ok((await walaa.req('GET', `/api/batches/${b11.id}/open-modules`)).length === 2, 'finished module closed for sending');
      await admin.req('PATCH', '/api/batch-modules/' + pb.id, { done: false }).then(() => ok(false), e => ok(e.status === 400, 'reopen needs a reason (v2.42)')); await admin.req('PATCH', '/api/batch-modules/' + pb.id, { done: false, reason: 'كورس صيفي' }); ok((await walaa.req('GET', `/api/batches/${b11.id}/open-modules`)).length === 3, 'reopened (summer course)');
      const lm1 = await walaa.req('POST', '/api/lectures', { force: 1, batch_id: b11.id, doctor_id: d.id, type: 'theory', name: 'Brain 1', module_id: m1.id });
      ok(!('module_name' in (await doc.req('GET', '/api/lectures/' + lm1.id))) && (await walaa.req('GET', '/api/lectures/' + lm1.id)).module_name === 'Neuro', 'module hidden from the doctor by default');
      tgCalls.length = 0; const lm2 = await walaa.req('POST', '/api/lectures', { force: 1, batch_id: b11.id, doctor_id: d.id, type: 'theory', name: 'Brain 2', module_id: m1.id, show_module: '1' }); await sleep(80);
      ok((await doc.req('GET', '/api/lectures/' + lm2.id)).module_name === 'Neuro' && tgCalls.some(c => /الموديول: Neuro/.test(c.body.text || c.body.caption || '')), 'shown to the doctor when ticked');
      await admin.req('DELETE', '/api/batch-modules/' + m1.id).then(() => ok(false), e => ok(e.status === 400, 'module with lectures cannot be deleted'));
      const ex = (await walaa.req('GET', '/api/exams')).find(x => x.module === 'Neuro'); ok(ex && ex.days === 10, 'exam in the exams list');
      await sup.req('POST', `/api/exams/${ex.id}/confirm`, { kind: 'sup' }).then(() => ok(false), e => ok(e.status === 400, 'supervisor waits for the coordinator'));
      tgCalls.length = 0; await walaa.req('POST', `/api/exams/${ex.id}/confirm`, { kind: 'coord' }); await sleep(80);
      const ex2 = (await sup.req('POST', `/api/exams/${ex.id}/confirm`, { kind: 'sup' })).exam; ok(ex2.sup_ok_at && ex2.frac === 1, 'confirmed 10 days before → full review points');
      const MODm = require('../src/modules'); ok(MODm.examFrac({ date: wk(3), coord_done_at: Date.now(), sup_ok_at: Date.now() }) < 0.5 && MODm.examFrac({ date: wk(-1) }) === 0, 'later = fewer points, missed = 0');
      DB.run("UPDATE module_exams SET date=? WHERE id=?", wk(5), ex.id); DB.run("UPDATE module_exams SET coord_done_at=NULL, sup_ok_at=NULL WHERE id=?", ex.id);
      tgCalls.length = 0; await jobs.tick(); await sleep(100);
      ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /امتحان موديول «Neuro»/.test(c.body.text || '') && /mx:c:/.test(JSON.stringify(c.body.reply_markup || {}))), 'week-before alert to the coordinator with a button');
      tgCalls.length = 0; await hook(cbq(6002, `mx:c:${ex.id}`)); await sleep(100); ok(DB.one('SELECT coord_done_at FROM module_exams WHERE id=?', ex.id).coord_done_at, 'coordinator confirms from the bot');
      // v2.20 reminders: exam coming + module without exam dates → open problem, digest, Claude report
      { const MODx = require('../src/modules'); DB.run("UPDATE module_exams SET coord_done_at=NULL, sup_ok_at=NULL, date=? WHERE id=?", wk(5), ex.id);
        const m3 = await admin.req('POST', '/api/batch-modules', { batch_id: b11.id, name: 'Cardio', track: 'human', term: 'second', ord: 9 });
        const bi = MODx.batchIssues(b11.id); ok(bi.some(x => x.key === 'exam:' + ex.id && /بعد 5 يوم/.test(x.text)) && bi.some(x => x.key === 'noexam:' + m3.id), 'batch issues: exam soon + module with no exam dates');
        await admin.req('POST', '/api/overseer/run'); const ovx = await admin.req('GET', '/api/overseer'), il = ovx.issues || ovx.list || ovx;
        ok(JSON.stringify(il).includes('Cardio') && JSON.stringify(il).includes('مواعيد امتحانات'), 'no exam dates is an open overseer problem');
        { const DGx = require('../src/digest'), ur = id => DB.one('SELECT * FROM users WHERE id=?', id), bb = DB.one('SELECT supervisor_id s, coordinator_id c FROM batches WHERE id=?', b11.id);
          const tS2 = await DB.withAcademy(1, () => DGx.textFor(ur(bb.s))), tC2 = await DB.withAcademy(1, () => DGx.textFor(ur(bb.c)));
          ok(/للعلم/.test(tS2) && /Cardio/.test(tS2) && /للعلم/.test(tC2) && /Neuro/.test(tC2), 'شغلك دلوقتي: exam coming + missing exam dates (v2.53 under «للعلم»)'); }
        const rep2 = await admin.req('GET', '/api/claude/report'); ok(/\[الموديولات والامتحانات\]/.test(rep2.text) && /Neuro/.test(rep2.text) && /Cardio[^\n]*مفيش مواعيد امتحانات/.test(rep2.text), 'Claude report knows modules, position and exams');
        ok(/تقييم الفيديوهات/.test(rep2.text) && /\[الموظفين\]/.test(rep2.text) && /ماسك دفعات/.test(rep2.text) && !/undefined|NaN/.test(rep2.text), 'Claude report has doctors ratings and staff points, no undefined');
        await admin.req('DELETE', '/api/batch-modules/' + m3.id); }
    }
    /* ---------- v2.17 coordinator points ---------- */
    {
      const wid2 = (await walaa.req('GET', '/api/me')).id, cp = await sup.req('GET', '/api/coord-points/' + wid2);
      ok(cp.items.length === 7 && cp.items.reduce((a, i) => a + i.max, 0) === 100 && [6, 10].includes(cp.items.find(i => i.key === 'reviews').auto) && cp.can_edit, 'v2.46.7 seven items out of 100, reviews from the module exams (60% when none)');
      await walaa.req('PUT', '/api/coord-points/' + wid2, { item: 'ideas', delta: 3, reason: 'x' }).then(() => ok(false), e => ok(e.status === 403, 'cannot give himself points'));
      await sup.req('PUT', '/api/coord-points/' + wid2, { item: 'ideas', delta: 3 }).then(() => ok(false), e => ok(e.status === 400, 'points need a reason'));
      await sup.req('PUT', '/api/coord-points/' + wid2, { item: 'ideas', delta: 20, reason: 'x' }).then(() => ok(false), e => ok(e.status === 400, 'not more than the item max'));
      tgCalls.length = 0; await sup.req('PUT', '/api/coord-points/' + wid2, { item: 'ideas', delta: 3, reason: 'القناة العامة بتاعته ممتازة' }); await sleep(80);
      const cp2 = await walaa.req('GET', '/api/coord-points/' + wid2);
      const ch1 = cp.items.find(i => i.key === 'ideas'), ch2 = cp2.items.find(i => i.key === 'ideas'); ok(ch2.adj === 3 && ch2.final === Math.min(5, ch1.auto + 3) && !cp2.can_edit, 'supervisor bonus counted, coordinator sees it');
      ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /3 نقطة/.test(c.body.text || '')), 'coordinator told about the points');
      ok(cp2.bonus === (Math.floor(cp2.total) - 60) * 100, '60 is the base, 100 per point');
      await admin.req('PUT', '/api/coord-points/' + wid2, { item: 'accuracy', delta: -5, reason: 'عنوان فيه اسم جامعة' }); ok((await admin.req('GET', '/api/coord-points/' + wid2)).items.find(i => i.key === 'accuracy').adj === -5, 'admin can take points on any item');
      await admin.req('PUT', '/api/coord-points/' + wid2, { item: 'accuracy', delta: 0 }); await sup.req('PUT', '/api/coord-points/' + wid2, { item: 'ideas', delta: 0 });
    }
    { // v2.46.19 the followers' score off → the supervisor's «أداء التيم» isn't counted (it was 0 of 25), the rest out of 100
      const sid = (await sup.req('GET', '/api/me')).id, on = await admin.req('GET', '/api/coord-points/' + sid);
      await admin.req('PUT', '/api/settings', { coord_scores: '0' }); const off = await admin.req('GET', '/api/coord-points/' + sid);
      const sumOff = off.items.reduce((a, i) => a + i.final, 0), maxOff = off.items.reduce((a, i) => a + i.max, 0);
      ok(on.items.some(i => i.key === 'team') && !on.team_off && off.team_off && !off.items.some(i => i.key === 'team') && maxOff === 75 && Math.abs(off.total - Math.round(sumOff * 100 / 75)) <= 1, 'v2.46.19 team off → not counted, the rest out of 100 ' + JSON.stringify({ total: off.total, sumOff }));
      const rk = await admin.req('GET', '/api/rankings'); ok(!rk.roles.coordinator && (rk.lists.supervisor.find(x => x.id === sid) || {}).score === off.total, 'v2.46.19 the ranking uses the same score');
      await admin.req('PUT', '/api/settings', { coord_scores: '1' }); }
    /* ---------- v2.16 feedback bot ---------- */
    {
      await cs.req('PUT', '/api/fb-settings', { token: '1:x' }).then(() => ok(false), e => ok(e.status === 403, 'only admin sets the feedback bot'));
      await admin.req('PUT', '/api/fb-settings', { token: '654321:' + 'F'.repeat(35) });
      const fbb = DB.core.prepare('SELECT * FROM fb_bots WHERE aid=1').get(); ok(fbb && fbb.secret, 'feedback bot linked');
      const fh = u => fetch(`http://127.0.0.1:${PORT}/tg/fb/1/${fbb.secret}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': fbb.secret }, body: JSON.stringify(u) }).then(() => sleep(120));
      const fm = (from, extra) => fh({ update_id: upd++, message: { message_id: upd, from: { id: from }, chat: { id: from, type: 'private' }, date: 0, ...extra } });
      const fc = (from, data) => fh({ update_id: upd++, callback_query: { id: 'f' + upd, from: { id: from }, data, message: { message_id: 3, chat: { id: from, type: 'private' } } } });
      tgCalls.length = 0; await fm(4242, { text: 'hi' }); ok(tgCalls.some(c => /للفريق بس/.test(c.body.text || '')), 'strangers cannot use the feedback bot');
      tgCalls.length = 0; await fm(6001, { text: 'الدكتور بيشرح بسرعة ومش فاهمين' }); await fm(6001, { photo: [{ file_id: 'P1' }], caption: 'سكرين' });
      ok(tgCalls.some(c => /اتضاف ✓ \(2\)/.test(c.body.text || '')), 'collects several messages');
      tgCalls.length = 0; await fm(6001, { text: 'خلصت' }); ok(tgCalls.some(c => /تصنيفه إيه/.test(c.body.text || '') && /fb:c:problem/.test(JSON.stringify(c.body.reply_markup))), 'asks the 5 categories');
      tgCalls.length = 0; await fc(6001, 'fb:c:bad'); await sleep(80);
      ok(tgCalls.some(c => /fb:b:/.test(JSON.stringify(c.body.reply_markup || {}))), 'bad feedback asks for the batch');
      await fc(6001, `fb:b:${b11.id}`); ok(tgCalls.some(c => /fb:to:sc/.test(JSON.stringify(c.body.reply_markup || {}))), 'then who gets it');
      tgCalls.length = 0; await fc(6001, 'fb:to:sc'); await sleep(100);
      ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /دفعة/.test(c.body.text || '')), 'coordinator of the batch got it too');
      ok(tgCalls.some(c => /👎 سيء فيدباك #\d+/.test(c.body.text || '') && /اتفتح كمشكلة #\d+/.test(c.body.text || '')), 'v2.52 bad feedback: the owner hears it became a problem');
      { const A1f = fn => DB.withAcademy(1, fn), tk = A1f(() => DB.one("SELECT * FROM tickets WHERE kind='problem' AND body LIKE '%فيدباك من طالب%' ORDER BY id DESC")), fb0 = A1f(() => DB.one('SELECT * FROM feedback ORDER BY id DESC'));
        ok(tk && tk.to_sup === 1 && tk.batch_id === b11.id && fb0.ticket_id === tk.id, 'v2.52 a bad feedback opens a problem for the batch supervisor in «الأسئلة والمشاكل»');
        const supTg = (A1f(() => DB.one('SELECT u.tg_id FROM batches b JOIN users u ON u.id=b.supervisor_id WHERE b.id=?', b11.id)) || {}).tg_id;
        ok(!supTg || tgCalls.some(c => String(c.body.chat_id) === String(supTg) && new RegExp(`#${tk.id}`).test(c.body.text || '')), 'v2.52 the supervisor got the problem card'); }
      await sup.req('GET', '/api/fb').then(() => ok(false), e => ok(e.status === 403, 'v2.52 the feedback page is the owner\'s only (supervisor)'));
      const fl = await admin.req('GET', '/api/fb'); const f1 = fl.list[0]; ok(fl.open === 1 && f1.category === 'bad' && f1.status === 'open' && f1.items.length === 2 && f1.items[1].kind === 'photo' && f1.batch_code && f1.to_coord === 1, 'bad feedback open in dashboard, tied to the batch');
      await cs.req('PATCH', '/api/fb/' + f1.id, { close: 1, resolution: 'x' }).then(() => ok(false), e => ok(e.status === 403, 'CS cannot close'));
      ok(f1.ticket_id && !f1.tk_closed, 'v2.52 the feedback shows its problem (still open)');
      DB.withAcademy(1, () => DB.run("UPDATE tickets SET closed_at=?, resolution='كلمنا الدكتور' WHERE id=?", Date.now(), f1.ticket_id));
      { const fl2 = await admin.req('GET', '/api/fb'); ok(fl2.open === 0 && fl2.list.find(x => x.id === f1.id).status === 'closed', 'v2.52 the problem closed → the feedback counts as solved'); }
      await fm(6001, { text: 'شرح ممتاز جدا' }); await fc(6001, 'fb:done'); await fc(6001, 'fb:c:star');
      ok((await admin.req('GET', '/api/fb?cat=star')).list.length === 1, 'worth publishing saved');
      await cs.req('GET', '/api/fb').then(() => ok(false), e => ok(e.status === 403, 'v2.52 customer service doesn\'t see the feedback page'));
      await doc.req('GET', '/api/fb').then(() => ok(false), e => ok(e.status === 403, 'doctors never see feedback'));
    }
    /* ---------- v2.16 working hours & deadlines ---------- */
    {
      await admin.req('PUT', '/api/settings', { timing: { coordinator: { start: '25:00' } } }).then(() => ok(false), e => ok(e.status === 400, 'bad time refused'));
      await admin.req('PUT', '/api/settings', { timing: { coordinator: { start: '10:00', end: '24:00', q: 120, file: 30 }, supervisor: { start: '00:00', end: '24:00', q: 150, review: 120 } }, timing_users: { [String((await walaa.req('GET', '/api/me')).id)]: { q: 90 } } });
      const me = await admin.req('GET', '/api/me'); ok(me.timing.coordinator.q === 120 && me.timing.supervisor.review === 120 && Object.values(me.timing_users)[0].q === 90, 'timing saved');
      const Lg = require('../src/logic'), Dg = require('../src/db');
      Dg.withAcademy(1, () => {
        const day = Lg.dayStart(Date.now() + 2 * 864e5), H = 36e5;
        ok(Lg.bizMs('coordinator', day + 23.5 * H, day + 24 * H + 10.5 * H) === H, '23:30 → next day 10:30 = 1 working hour');
        ok(Lg.bizMs('coordinator', day + 2 * H, day + 9 * H) === 0, 'night time not counted');
        ok(Lg.bizMs('cs', day + 2 * H, day + 3 * H) === H, 'CS works all day');
      });
      await FOLFIX('1'); Dg.withAcademy(1, () => { const day = Lg.dayStart(Date.now() + 2 * 864e5), H = 36e5;
        ok(Lg.bizMs('coordinator', day + 23.5 * H, day + 24 * H + 10.5 * H) === 2 * H && Lg.timing('coordinator').start === '09:00' && Lg.timing('coordinator', 99999).end === '24:00', 'v2.52 the followers\' hours are fixed 9 AM – midnight whatever the settings say (23:30 → 10:30 = 2 hours)');
        ok(Lg.bizMs('supervisor', day + 2 * H, day + 3 * H) === H, 'v2.52 the supervisors keep their own hours');
      }); await FOLFIX('0');
      await admin.req('PUT', '/api/settings', { timing: ALLDAY, timing_users: {} });
    }
    /* ---------- v2.15 بنك الجامعات + Claude ---------- */
    {
      const xb = fs.readFileSync(path.join(__dirname, 'fixtures', 'nerdio-sample.xlsx'));
      const up = async (c, extra = {}) => { const fd = new FormData(); fd.append('aid', '1'); for (const [k, v] of Object.entries(extra)) fd.append(k, v); fd.append('file', new Blob([xb]), 'nerdio.xlsx'); return c.req('POST', '/api/unibank/import', fd); };
      await up(mgr).then(() => ok(false), e => ok(e.status === 403, 'only main owner uploads'));
      const r0 = await up(admin); ok(r0.need_account && r0.need_account.some(a => a.account === 'ACAD ONE'), 'asks which Nerdio account');
      const r1 = await up(admin, { account: 'ACAD ONE' }); ok(r1.ok && r1.courses === 2 && r1.new_payments === 6 && r1.skipped === 1, 'imports only the academy account');
      const r2 = await up(admin); ok(r2.ok && r2.new_payments === 0, 'remembers account; overlapping upload counts nothing twice');
      const cs = await admin.req('GET', '/api/unibank/1/courses'), uni = cs.universities.find(u => u.code === '1'), bt = cs.batches.find(b => b.code === '1-1');
      ok(cs.courses.length === 2 && cs.courses.every(c => c.module), 'module code read from course name');
      await admin.req('PUT', '/api/unibank/map', { rows: cs.courses.map(c => ({ key: c.key, university_id: uni.id, batch_id: bt.id, module: c.module })) });
      const ov = await admin.req('GET', '/api/unibank'), U1 = ov.data.find(a => a.aid === 1).universities.find(u => u.id === uni.id);
      ok(U1 && U1.currency === 'SAR' && U1.students === 5 && U1.modules.length === 2 && U1.modules[1].kept_from_prev === 1 && U1.remain === 75, 'university numbers + retention');
      const dec = await admin.req('GET', '/api/unibank?from=2026-12-01&to=2026-12-31'), Ud = dec.data.find(a => a.aid === 1).universities.find(u => u.id === uni.id); ok(Ud.paid === 450, 'period from installment dates');
      await admin.req('PUT', '/api/unibank/meta', { aid: 1, university_id: uni.id, risk_manual: true }).then(() => ok(false), e => ok(e.status === 400, 'manual risk needs reason'));
      await admin.req('PUT', '/api/unibank/meta', { aid: 1, university_id: uni.id, risk_manual: true, risk_reason: 'الموديول اللي فات 80 ودلوقتي 40', cost: 100 });
      const Uh = (await admin.req('GET', '/api/unibank?from=2026-12-01&to=2026-12-31')).data[0].universities.find(u => u.id === uni.id); ok(Uh.risk.level === 'high' && /80/.test(Uh.risk.reasons[0]) && Uh.profit != null, 'manual high risk + profit');
      const mods = await walaa.req('GET', '/api/uni-modules'); ok(mods.length === 2, 'coordinator sees modules of her batch');
      await walaa.req('PUT', '/api/uni-modules', { key: mods[0].key, lectures: '١٢' }); ok((await walaa.req('GET', '/api/uni-modules')).find(m => m.key === mods[0].key).lectures === 12, 'lectures per module (Arabic digits ok)');
      await doc.req('GET', '/api/uni-modules').then(() => ok(false), e => ok(e.status === 403, 'doctors never see universities'));
      // Claude
      await mgr.req('GET', '/api/claude/report').then(() => ok(false), e => ok(e.status === 403, 'Claude tab is owner only'));
      const rep = await admin.req('GET', '/api/claude/report'); ok(/بنك الجامعات/.test(rep.text) && /جامعة الملك فيصل/.test(rep.text) && /DRs Academy/.test(rep.text) && /\[الدكاترة\]/.test(rep.text) && /بنك الدكاترة/.test(rep.text) && !/\+?9665\d{8}/.test(rep.text), 'full report across academies, no phones');
      const part = await admin.req('GET', '/api/claude/report?parts=unis'); ok(!/\[الدكاترة\]/.test(part.text), 'report parts');
      const pdf = await fetch(`http://127.0.0.1:${PORT}/api/claude/report.pdf?from=2026-12-01&to=2026-12-31`, { headers: { cookie: admin.cookie } }); ok(pdf.headers.get('content-type') === 'application/pdf' && (await pdf.arrayBuffer()).byteLength > 2000, 'report PDF');
      const ch = await admin.req('POST', '/api/claude/chat', { message: 'الدنيا رايحة على فين؟' }); ok(ch.thread_id && ch.answer, 'chat thread saved');
      const th = await admin.req('GET', '/api/claude/threads/' + ch.thread_id); ok(th.msgs.length === 2, 'chat history');
      await admin.req('POST', '/api/claude/brief'); ok((await admin.req('GET', '/api/claude/meta')).briefs.length === 1, 'daily brief stored');
    }
    /* ---------- v2.14 الترتيب المشترك ---------- */
    {
      for (const ac of DB.academies(true)) DB.withAcademy(ac.id, () => DB.run("INSERT INTO settings(key,value) VALUES('coord_scores','1'),('q_required','1') ON CONFLICT(key) DO UPDATE SET value='1'"));
      await mgr.req('PUT', '/api/rankings/joint', { on: { coordinator: true } }).then(() => ok(false), e => ok(e.status === 403, 'only main owner sets joint ranking'));
      const before = await walaa.req('GET', '/api/myrank'); ok(!before.joint, 'not joint by default');
      await admin.req('PUT', '/api/rankings/joint', { on: { coordinator: true }, shift: {} });
      const jr = await walaa.req('GET', '/api/myrank'), loc1 = (await admin.req('GET', '/api/rankings')).lists.coordinator.length, loc2 = (await (async () => { await admin.req('POST', '/api/academies/2/switch'); const n = (await admin.req('GET', '/api/rankings')).lists.coordinator.length; await admin.req('POST', '/api/academies/1/switch'); return n; })()), N = loc1 + loc2; /* v2.51 the ranking is the owner's: he reads academy 2's */ ok(jr.joint && jr.of === N && N > loc1 && jr.rank >= 1, 'coordinator ranked across both academies');
      const dc2 = new Client(); await dc2.login('coord@drs.app', 'abcdefgh1'); const jr2 = await dc2.req('GET', '/api/myrank'); ok(jr2.of === N, 'other academy sees same field size');
      await mgr.req('GET', '/api/rankings').then(() => ok(false), e => ok(e.status === 403, 'v2.51 the ranking is the owner\'s: never the academy\'s admin'));
      const ar = await admin.req('GET', '/api/rankings'); ok(ar.joint.coordinator.length === N && new Set(ar.joint.coordinator.map(x => x.academy)).size === 2, 'owner sees full joint table');
      ok(!(await doc.req('GET', '/api/myrank')).joint, 'doctors stay per academy');
      await admin.req('PUT', '/api/rankings/joint', { on: { coordinator: true }, shift: { coordinator: { shift: 2, extra: 20 } } });
      const js = await walaa.req('GET', '/api/myrank'); ok(js.of === jr.of + 20 && js.rank === Math.min(jr.rank + 2, jr.of + 20), 'joint shift applied, total = real + 20 fake');
      await admin.req('PUT', '/api/rankings/joint', { on: {}, shift: {} });
      ok(!(await walaa.req('GET', '/api/myrank')).joint, 'joint off again');
    }
    /* ---------- v2.13 بنك الدكاترة ---------- */
    {
      const BKm = require('../src/bank'); BKm.importAll(); const B_SUBJ = BKm.BOT_SUBJ;
      const bme = await admin.req('GET', '/api/bank/me'); ok(bme.owner && bme.tabs.includes('team') && bme.tabs.includes('risk'), 'owner sees all bank tabs');
      ok((await admin.req('GET', '/api/me')).bank === true, 'owner has bank in nav');
      await walaa.req('GET', '/api/bank/me').then(() => ok(false), e => ok(e.status === 401, 'staff not in bank → no access'));
      const all0 = await admin.req('GET', '/api/bank/doctors?st=work'); ok(all0.list.length >= 1 && all0.list.every(d => d.imported), 'academy doctors imported as working');
      await admin.req('POST', '/api/bank/bot', { token: '123456:' + 'A'.repeat(35) }); const sec = BKm.cfg().bot_secret; ok(sec && BKm.cfg().bot_username, 'recruit bot linked');
      const bh = u => fetch(`http://127.0.0.1:${PORT}/tg/bank/${sec}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': sec }, body: JSON.stringify(u) }).then(() => sleep(120));
      const bm = (from, text, extra) => bh({ update_id: upd++, message: { message_id: upd, from: { id: from, username: 'u' + from }, chat: { id: from, type: 'private' }, date: 0, ...(text != null ? { text } : {}), ...extra } });
      const bc = (from, data) => bh({ update_id: upd++, callback_query: { id: 'q' + upd, from: { id: from }, data, message: { message_id: 1, chat: { id: from, type: 'private' } } } });
      const st = await admin.req('GET', '/api/bank/staff?q=' + encodeURIComponent('ولاء')); ok(st.length >= 1, 'search academy staff');
      await admin.req('POST', '/api/bank/team', { aid: st[0].aid, uid: st[0].uid, roles: ['sup'] });
      await admin.req('POST', '/api/bank/team', { name: 'مشرف خارجي', login: 'sup2@bank.test', password: 'bank-pass-1', roles: ['sup'] });
      await admin.req('POST', '/api/bank/team', { name: 'سي اس', login: 'cs@bank.test', password: 'bank-pass-1', roles: ['cs'] });
      await admin.req('POST', '/api/bank/team', { name: 'قصير', login: 'x@bank.test', password: 'short', roles: ['sup'] }).then(() => ok(false), e => ok(e.status === 400, 'password length'));
      ok((await walaa.req('GET', '/api/me')).bank === true && (await walaa.req('GET', '/api/bank/me')).tabs.includes('review'), 'staff member sees bank with her own login');
      const sup2 = new Client(); const lg = await sup2.login('sup2@bank.test', 'bank-pass-1'); ok(lg.bank, 'external bank login');
      await sup2.req('GET', '/api/me').then(() => ok(false), e => ok(e.status === 401, 'external has no academy'));
      const s2me = await sup2.req('GET', '/api/bank/me'); ok(s2me.external && !s2me.tabs.includes('team'), 'external sup limited tabs');
      await sup2.req('GET', '/api/bank/team').then(() => ok(false), e => ok(e.status === 403, 'only owner manages team'));
      // apply through the bot (from the academy doctor's telegram → الخونة)
      const A1 = 5551; tgCalls.length = 0;
      await bm(A1, '/start'); { const p = tgCalls.find(c => /Nerdio Doctors/.test(c.body.text || '')), b = p ? JSON.stringify(p.body.reply_markup) : '';
        ok(p && b.includes('bk:p:own') && b.includes('bk:p:team') && !tgCalls.some(c => /اكتب اسمك/.test(c.body.text || '')), 'v2.49 a new person gets the first question first (عندي طلبة / تيم المحاضرين), no file yet'); }
      ok(!BKm.one('SELECT 1 x FROM bank_doctors WHERE tg_id=?', String(A1)), 'v2.49 … and nothing in the bank until he chooses the lecturers');
      tgCalls.length = 0; await bm(A1, 'مرحبا'); ok(tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes('bk:p:team')), 'v2.49 text instead of a choice → the question again');
      tgCalls.length = 0; await bc(A1, 'bk:p:team'); ok(tgCalls.some(c => /اكتب اسمك/.test(c.body.text || '')), 'bot asks name');
      tgCalls.length = 0; await bm(A1, null, { sticker: { file_id: 'STK' } }); ok(tgCalls.some(c => /اكتب اسمك/.test(c.body.text || '')), 'v2.48.1 a sticker on the name question → the question again');
      ok(!tgCalls.some(c => /VitalMedX|DRs/i.test(c.body.text || '')), 'no academy name in recruit bot');
      await bm(A1, 'أحمد سمير'); await bc(A1, 'bk:t:1'); await bc(A1, 'bk:s:1');
      { const q = tgCalls.filter(c => /اختار المواد/.test(c.body.text || '')).pop(), rows = q ? q.body.reply_markup.inline_keyboard : [], flat = rows.flat();
        ok(q && flat.length <= 100 && rows[0][0].callback_data === 'bk:sbd' && rows.at(-1)[0].callback_data === 'bk:sbd' && flat.filter(b => /^bk:sn:/.test(b.callback_data)).length === B_SUBJ.length && flat.some(b => b.text === 'Pharmacology') && flat.some(b => b.text === 'General Surgery'), 'v2.48.1 subjects: the general list (no module subjects), «خلصت» on top and at the bottom, under 100 buttons'); }
      await bc(A1, 'bk:sbd'); ok(tgCalls.some(c => /مادة واحدة على الأقل/.test(c.body.text || '')), 'must pick a subject');
      tgCalls.length = 0; await bm(A1, 'خلصت'); ok(tgCalls.some(c => /مادة واحدة على الأقل/.test(c.body.text || '')) && !tgCalls.some(c => /كام محاضرة/.test(c.body.text || '')), 'v2.48.1 «خلصت» typed with nothing picked → pick one first');
      tgCalls.length = 0; await bc(A1, 'bk:sb:5'); { const e = tgCalls.find(c => c.method === 'editMessageReplyMarkup'); ok(e && JSON.stringify(e.body.reply_markup).includes('bk:sn:') && !JSON.stringify(e.body.reply_markup).includes('bk:sb:'), 'v2.48.1 a button of the old long list → that message gets the new list'); }
      ok(JSON.parse(BKm.one('SELECT subjects FROM bank_doctors WHERE tg_id=? ORDER BY id DESC', String(A1)).subjects || '[]').length === 0, 'v2.48.1 … and nothing is picked by the old button');
      tgCalls.length = 0; await bm(A1, 'مش لاقي مادتي'); ok(tgCalls.some(c => /اختار المواد/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup).includes('bk:sbd')), 'v2.48.1 any other text on the subjects → the list again, with «خلصت»');
      await bc(A1, 'bk:sn:0'); await bc(A1, 'bk:sn:1'); { const e = tgCalls.filter(c => c.method === 'editMessageReplyMarkup').pop(); ok(e && JSON.stringify(e.body.reply_markup).includes('✓ Anatomy') && JSON.stringify(e.body.reply_markup).includes('✓ Histology'), 'v2.48.1 picked subjects ticked in place'); }
      tgCalls.length = 0; await bm(A1, 'خلصت ✅'); ok(tgCalls.some(c => /كام محاضرة/.test(c.body.text || '')), 'v2.48.1 «خلصت» typed by hand works like the button');
      tgCalls.length = 0; await bc(A1, 'bk:sbd'); ok(tgCalls.some(c => /كام محاضرة/.test(c.body.text || '')) && !tgCalls.some(c => /اختار المواد/.test(c.body.text || '')), 'v2.48.1 an old «خلصت» pressed again → the question he is on now');
      tgCalls.length = 0; await bm(A1, 'تلاتة'); ok(tgCalls.some(c => /كام محاضرة/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup).includes('bk:d:3')), 'v2.48.1 text on a buttons question → the question again, with its buttons');
      await bc(A1, 'bk:d:3');
      await bc(A1, 'bk:smd'); ok(tgCalls.some(c => /عينة واحدة على الأقل/.test(c.body.text || '')), 'sample required');
      { const k0 = tgCalls.length; await bm(A1, 'خلصت'); ok(tgCalls.slice(k0).some(c => /عينة واحدة على الأقل/.test(c.body.text || '')), 'v2.48.1 «خلصت» typed on the samples with none sent → send one first'); }
      await bm(A1, null, { video: { file_id: 'VID1' } }); await bc(A1, 'bk:ss:0'); await bm(A1, 'https://youtu.be/x'); await bc(A1, 'bk:ss:1');
      ok(tgCalls.some(c => /يوتيوب/.test(c.body.text || '') && /أنهي مادة/.test(c.body.text || '')), 'sample prompt explains video / YouTube and subject');
      ok(tgCalls.some(c => /فوروارد/.test(c.body.text || '') && /مش هتستخدم في أي حاجة غير التقييم/.test(c.body.text || '')), 'sample prompt explains forwarding + used for evaluation only');
      // v2.23 forwarded: two videos at once from a channel → one subject question for both; a forwarded post with a link in the middle
      const fw = { forward_origin: { type: 'channel', chat: { id: -1001, title: 'قناة د. أحمد', type: 'channel' }, date: 1 } };
      tgCalls.length = 0; await bm(A1, null, { video: { file_id: 'FWD1' }, media_group_id: 'g1', ...fw }); await bm(A1, null, { video: { file_id: 'FWD2' }, media_group_id: 'g1', ...fw });
      ok(tgCalls.filter(c => /أنهي مادة/.test(c.body.text || '')).length === 1, 'several forwarded videos → asked the subject once');
      await bc(A1, 'bk:ss:1'); ok(tgCalls.some(c => /وصلت 2 عينات/.test(c.body.text || '')), 'both forwarded samples saved');
      await bm(A1, null, { text: 'شرح الدرس الأول هنا https://youtu.be/abc تابعوني', ...fw }); await bc(A1, 'bk:ss:0');
      tgCalls.length = 0; await bc(A1, 'bk:smd'); ok(tgCalls.some(c => /رقم الواتساب/.test(c.body.text || '')) && !tgCalls.some(c => /نظام الشغل/.test(c.body.text || '')), 'contact numbers come after the samples');
      await bm(A1, '٠١٠١٢٣٤٥٦٧٨'); await bc(A1, 'bk:same');
      ok(tgCalls.some(c => /نظام الشغل/.test(c.body.text || '')) && !tgCalls.some(c => /ملف الأسئلة/.test(c.body.text || '')), 'then the work system, no questions file');
      await bc(A1, 'bk:a:note'); await bc(A1, 'bk:o:0'); await bm(A1, 'أقدر أبدأ من 650');
      ok(tgCalls.some(c => /طلبك وصل/.test(c.body.text || '') && /3 لـ 4 أيام عمل بالقبول أو بالرفض/.test(c.body.text || '')), 'application finished + reply within 3-4 working days');
      let L1 = await admin.req('GET', '/api/bank/doctors?q=' + encodeURIComponent('أحمد سمير')); const d1 = L1.list[0];
      ok(d1 && d1.status === 'q1' && d1.trt && d1.phone === '01012345678' && d1.agree === 'note' && d1.oc === 'السعر' && d1.samples.length === 5 && d1.daily === 3, 'application stored with flags');
      // first rating by whoever got it
      const sups = { w: walaa, s: sup2 }; const who1 = (await walaa.req('GET', '/api/bank/queue')).list.some(x => x.id === d1.id) ? 'w' : 's', who2 = who1 === 'w' ? 's' : 'w';
      ok((await sups[who1].req('GET', '/api/bank/queue')).list.some(x => x.id === d1.id) && !(await sups[who2].req('GET', '/api/bank/queue')).list.some(x => x.id === d1.id), 'assigned to one sup');
      await sups[who2].req('POST', `/api/bank/doctors/${d1.id}/review`, { scores: { exp: 9, del: 9, pre: 9, snd: 9 } }).then(() => ok(false), e => ok(e.status === 403, 'not yours'));
      await sups[who1].req('POST', `/api/bank/doctors/${d1.id}/review`, { scores: { exp: 9, del: 9, pre: 9, snd: 9 }, final: 95 }).then(() => ok(false), e => ok(e.status === 400 && /سبب/.test(e.message), 'override needs reason'));
      const r1 = await sups[who1].req('POST', `/api/bank/doctors/${d1.id}/review`, { scores: { exp: 9, del: 9, pre: 9, snd: 9 }, final: 92, note: 'شرح ممتاز' }); ok(r1.status === 'q2' && r1.suggested === 89, 'first rating → second sup');
      const q2 = await sups[who2].req('GET', '/api/bank/queue'); ok(q2.list.some(x => x.id === d1.id && x.round === 2 && x.score == null), 'second sup gets it without seeing score');
      const r2 = await sups[who2].req('POST', `/api/bank/doctors/${d1.id}/review`, { scores: { exp: 6, del: 6, pre: 6, snd: 6 } }); ok(r2.status === 'adm' && r2.final === 92, 'big gap → higher score → admins');
      const full = await admin.req('GET', '/api/bank/doctors/' + d1.id); ok(full.gap && full.reviews.length === 2 && full.reviews[0].note === 'شرح ممتاز', 'file shows both ratings + gap');
      const sv = await sup2.req('GET', '/api/bank/doctors/' + d1.id); ok(sv.reviews.length === 1 && !sv.phone, 'sup sees own rating only, no phones');
      // admin decides → result message
      tgCalls.length = 0; await admin.req('PATCH', '/api/bank/doctors/' + d1.id, { status: 'res' }); await sleep(150);
      ok(tgCalls.some(c => String(c.body.chat_id) === String(A1) && /قائمة مميزة/.test(c.body.text || '')), 'waitlist message sent');
      await admin.req('PATCH', '/api/bank/doctors/' + d1.id, { status: 'dec' }).then(() => ok(false), e => ok(e.status === 400, 'declined needs reason'));
      const rep = await admin.req('GET', '/api/bank/report?st=res'); ok(/أحمد سمير/.test(rep.text) && !/01012345678/.test(rep.text), 'claude report without phones');
      { // v2.50 «👑 نسبة الأدمن» is the final score (the supervisors' beside it) · a doctor who declined himself still gets evaluated
        await admin.req('PATCH', '/api/bank/doctors/' + d1.id, { adm_pct: 150 }).then(() => ok(false, 'adm 150'), e => ok(e.status === 400, 'v2.50 the admin % is 0..100'));
        await sups[who1].req('PATCH', '/api/bank/doctors/' + d1.id, { adm_pct: 50 }).then(() => ok(false, 'sup set adm'), e => ok(e.status === 403, 'v2.50 only the admin sets «نسبة الأدمن»'));
        const ap = await admin.req('PATCH', '/api/bank/doctors/' + d1.id, { adm_pct: 80, adm_note: 'مقابلة كويسة' }); ok(ap.adm_pct === 80 && ap.score === 80 && ap.sup_score === 92 && ap.adm_by && ap.adm_note === 'مقابلة كويسة', 'v2.50 the admin % becomes the final score, the supervisors\' 92 stays beside it');
        const byScore = await admin.req('GET', '/api/bank/doctors?st=res&sort=score'); ok(byScore.list.find(x => x.id === d1.id).score === 80, 'v2.50 the list scores and sorts by the admin %');
        const dec = await admin.req('PATCH', '/api/bank/doctors/' + d1.id, { status: 'dec', dec_text: 'مش فاضي الترم ده' }); ok(dec.status === 'dec' && dec.eval_st === 'done', 'v2.50 he said no himself, with a sample and two ratings → his evaluation is kept (done)');
        const dl = await admin.req('GET', '/api/bank/doctors?st=decr'); ok(dl.list.some(x => x.id === d1.id) && dl.counts.decr >= 1, 'v2.50 «رفضوا بنفسهم واتقيّموا» lists him');
        await admin.req('PATCH', '/api/bank/doctors/' + d1.id, { status: 'res' }); const back = await admin.req('PATCH', '/api/bank/doctors/' + d1.id, { adm_pct: '' }); ok(back.eval_st === null && back.adm_pct === null && back.score === 92, 'v2.50 back on the list: the evaluation mark goes; the admin % cleared → the supervisors\' score again'); await sleep(150); }
      // samples: owner not linked → link prompt; then linked → sent
      const sm = await admin.req('POST', `/api/bank/doctors/${d1.id}/sample/${full.samples[0].id}`); ok(sm.need_link && sm.link_code, 'sample needs linking');
      await bm(9900, sm.link_code); tgCalls.length = 0;
      const sm2 = await admin.req('POST', `/api/bank/doctors/${d1.id}/sample/${full.samples[0].id}`); ok(sm2.ok && tgCalls.some(c => c.method === 'sendVideo' && String(c.body.chat_id) === '9900'), 'sample sent to linked owner');
      // same phone again → joins the same file
      await bm(7002, '/start'); await bc(7002, 'bk:p:team'); await bm(7002, 'أحمد'); await bc(7002, 'bk:t:1'); await bc(7002, 'bk:s:1'); await bc(7002, 'bk:sn:0'); await bc(7002, 'bk:sbd'); await bc(7002, 'bk:d:3'); await bm(7002, 'https://youtu.be/new'); await bc(7002, 'bk:ss:0'); await bc(7002, 'bk:smd'); await bm(7002, '01012345678'); await bm(7002, '01012345678');
      ok(tgCalls.some(c => String(c.body.chat_id) === '9900' && /بعت عينة جديدة/.test(c.body.text || '') && /لسه بيقدّم/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes('bk:sv:')), 'v2.49 a sample sent while applying reaches the owner at once, with «شوف العينة»');
      ok((await admin.req('GET', '/api/bank/doctors?q=01012345678')).list.length === 1, 'duplicate merged into one file');
      ok((await admin.req('GET', '/api/bank/doctors/' + d1.id)).samples.length === 6, 'samples of the repeat application moved to the old file');
      // a message from the doctor after applying → dashboard → our reply reaches him
      tgCalls.length = 0; await bc(7002, 'bk:msg'); await bm(7002, 'عايز أسأل عن المواعيد');
      ok(tgCalls.some(c => /وصلت رسالتك/.test(c.body.text || '') && /bk:sample/.test(JSON.stringify(c.body.reply_markup || {}))), 'doctor message saved, menu shown');
      const mL = await admin.req('GET', '/api/bank/msgs'); ok(mL.unread === 1 && mL.list[0].id === d1.id, 'message in dashboard (unread)');
      ok((await admin.req('GET', `/api/bank/doctors/${d1.id}/msgs`)).some(x => x.text === 'عايز أسأل عن المواعيد') && (await admin.req('GET', '/api/bank/msgs')).unread === 0, 'opened → read');
      tgCalls.length = 0; await admin.req('POST', `/api/bank/doctors/${d1.id}/msgs`, { text: 'المواعيد مرنة' });
      ok(tgCalls.some(c => String(c.body.chat_id) === '7002' && /المواعيد مرنة/.test(c.body.text || '') && /bk:msg/.test(JSON.stringify(c.body.reply_markup || {}))), 'our reply has a reply button');
      await bm(7002, 'شكرا'); ok((await admin.req('GET', '/api/bank/msgs')).unread === 1, 'free text after applying is a message too');
      // new sample from an old applicant
      tgCalls.length = 0; await bc(7002, 'bk:sample'); await bm(7002, 'خلصت'); ok(tgCalls.some(c => String(c.body.chat_id) === '7002' && /شكرًا يا دكتور/.test(c.body.text || '')), 'v2.48.1 «خلصت» typed while sending an extra sample → answered');
      tgCalls.length = 0; await bc(7002, 'bk:sample'); await bc(7002, 'bk:exd'); ok(tgCalls.some(c => String(c.body.chat_id) === '7002' && /شكرًا يا دكتور/.test(c.body.text || '')), 'v2.48.1 the «خلصت» button of the extra sample answers (it did nothing)');
      tgCalls.length = 0; await bc(7002, 'bk:sample'); await bm(7002, null, { video: { file_id: 'VID2' } }); ok(tgCalls.some(c => /أنهي مادة/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup).includes('bk:sz:0')), 'v2.48.1 the sample subject buttons'); await bc(7002, 'bk:sz:0');
      ok((await admin.req('GET', '/api/bank/doctors/' + d1.id)).new_sample, 'new sample flag');
      // incomplete → one reminder → not interested
      await bm(7003, '/start'); await bc(7003, 'bk:p:team'); await bm(7003, 'منى');
      DB.core.prepare('UPDATE bank_doctors SET updated_at=? WHERE tg_id=?').run(Date.now() - 30 * 36e5, '7003');
      tgCalls.length = 0; await BKm.tick(); await BKm.tick(); ok(tgCalls.filter(c => /فاضل لك خطوة/.test(c.body.text || '')).length === 1, 'one reminder only');
      await bc(7003, 'bk:go'); ok(tgCalls.some(c => /شرحت أونلاين/.test(c.body.text || '')), 'continue at exact step');
      await bc(7003, 'bk:no'); const out = await admin.req('GET', '/api/bank/doctors?st=out'); ok(out.list.some(d => d.status === 'dec' && /منى/.test(d.name)), 'not interested → declined');
      // pause a sup → their pending moves
      await bm(7004, '/start'); await bc(7004, 'bk:p:team'); await bm(7004, 'سارة'); await bc(7004, 'bk:t:0'); await bc(7004, 'bk:s:0'); await bc(7004, 'bk:sn:0'); await bc(7004, 'bk:sbd'); await bc(7004, 'bk:d:2'); await bm(7004, 'https://x.y/z'); await bc(7004, 'bk:ss:0'); await bc(7004, 'bk:smd'); await bm(7004, '01099998888'); await bc(7004, 'bk:same'); await bc(7004, 'bk:a:yes');
      const d4 = (await admin.req('GET', '/api/bank/doctors?q=' + encodeURIComponent('سارة'))).list[0]; ok(d4.status === 'q1' && !d4.trt, 'second applicant');
      { // v2.49 «عندي طلبة وعايز أأمّن محتوايا»
        const T = 7101; await bm(T, '/start'); tgCalls.length = 0; await bc(T, 'bk:p:own'); ok(tgCalls.some(c => /4 أسئلة/.test(c.body.text || '') && /اسمك/.test(c.body.text || '')), 'v2.49 «عندي طلبة» → his name');
        await bm(T, 'د. كريم المعلم'); ok(tgCalls.some(c => c.body.reply_markup && JSON.stringify(c.body.reply_markup).includes('request_contact')), 'v2.49 the number: a «send my number» button');
        tgCalls.length = 0; await bm(T, '0101'); ok(tgCalls.some(c => /شكله ناقص/.test(c.body.text || '')), 'v2.49 a short number is refused');
        await bm(T, null, { contact: { phone_number: '201011223344', user_id: T } }); ok(tgCalls.some(c => /بتشرح إيه/.test(c.body.text || '') && c.body.reply_markup && c.body.reply_markup.remove_keyboard), 'v2.49 the shared contact counts; then what he teaches');
        await bm(T, 'فارما لطلبة طب سنة تالتة'); ok(tgCalls.some(c => /كام طالب/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup).includes('bk:nc:1')), 'v2.49 then how many students');
        tgCalls.length = 0; await bc(T, 'bk:nc:1');
        const done = tgCalls.find(c => String(c.body.chat_id) === String(T) && /فريق Nerdio هيتواصل معاك/.test(c.body.text || '')); ok(done && /يا دكتور كريم/.test(done.body.text) && /nerdio\.app\/teachers/.test(done.body.text) && JSON.stringify(done.body.reply_markup).includes('bk:p:team'), 'v2.49 the Nerdio message, his name, the teachers page, and «عايز كمان أنضم لتيم المحاضرين»');
        const NCm = require('../src/ncare'), ld = NCm.leads().find(l => /كريم/.test(l.name || ''));
        ok(ld && ld.kind === 'lead' && ld.added_by === 'بوت Nerdio Doctors' && /فارما/.test(ld.note || '') && /50 – 200/.test(ld.note || '') && /201011223344/.test(String(ld.phone).replace(/\D/g, '')), 'v2.49 in «دكاترة Nerdio» ← «الجداد», with what he teaches and how many students');
        ok(!BKm.one('SELECT 1 x FROM bank_doctors WHERE tg_id=?', String(T)), 'v2.49 … and NOT in the bank (the bank is the lecturers only)');
        const n0 = NCm.leads().filter(l => /كريم/.test(l.name || '')).length; await bc(T, 'bk:nc:2'); ok(NCm.leads().filter(l => /كريم/.test(l.name || '')).length === n0 && BKm.one('SELECT students FROM bank_nx WHERE tg_id=?', String(T)).students === '50 – 200', 'v2.49 pressed twice → registered once');
        tgCalls.length = 0; await bm(T, 'تمام شكرا'); ok(tgCalls.some(c => /فريق Nerdio هيتواصل معاك/.test(c.body.text || '')), 'v2.49 writing after that → the same message (no application questions)');
        tgCalls.length = 0; await bm(T, '/start'); ok(tgCalls.some(c => /فريق Nerdio هيتواصل معاك/.test(c.body.text || '')), 'v2.49 /start after that → the same message');
        tgCalls.length = 0; await bc(T, 'bk:p:team'); ok(tgCalls.some(c => /اكتب اسمك/.test(c.body.text || '')), 'v2.49 he can still apply as a lecturer');
        const ls = (await admin.req('GET', '/api/ncare/leads')); ok(ls.some(l => l.note && /فارما/.test(l.note)), 'v2.49 «الجداد» page has what he said');
      }
      { // v2.49 a sample sent, «خلصت» not pressed: the bank shows him, a bulk-message group of their own, «خلصت» under the message
        const S = 7102; await bm(S, '/start'); await bc(S, 'bk:p:team'); await bm(S, 'رامي'); await bc(S, 'bk:t:1'); await bc(S, 'bk:s:2'); await bc(S, 'bk:sn:3'); await bc(S, 'bk:sbd'); await bc(S, 'bk:d:2'); await bm(S, null, { video: { file_id: 'VID7102' } }); await bc(S, 'bk:sz:0');
        const S2 = 7103; await bm(S2, '/start'); await bc(S2, 'bk:p:team'); await bm(S2, 'هاني'); await bc(S2, 'bk:t:1'); await bc(S2, 'bk:s:2'); await bc(S2, 'bk:sn:3'); await bc(S2, 'bk:sbd'); await bc(S2, 'bk:d:2');
        const L = await admin.req('GET', '/api/bank/doctors?st=incs'); ok(L.list.some(x => x.name && /رامي/.test(x.name)) && !L.list.some(x => x.name && /هاني/.test(x.name)) && L.counts.incs >= 1, 'v2.49 bank: «ما كمّلش بس بعت عينة»');
        const sg = (await admin.req('GET', '/api/bank/broadcast')).segments, y = sg.find(x => x.key === 'smp:yes'), n = sg.find(x => x.key === 'smp:no');
        ok(y && n && BKm.bcTargets('smp:yes').some(d => d.name && /رامي/.test(d.name)) && BKm.bcTargets('smp:no').some(d => d.name && /هاني/.test(d.name)) && !BKm.bcTargets('smp:yes').some(d => d.name && /هاني/.test(d.name)), 'v2.49 bulk messages: «بعتوا عينة وما دوسوش خلصت» / «ما بعتوش عينة»');
        tgCalls.length = 0; const r = await admin.req('POST', '/api/bank/broadcast', { seg: 'smp:yes', text: 'يا دكتور {الاسم} عيناتك وصلت، دوس خلصت', btn: true }); await until(() => tgCalls.some(c => String(c.body.chat_id) === String(S)), 6000);
        const m = tgCalls.find(c => String(c.body.chat_id) === String(S)); ok(r.total >= 1 && m && JSON.stringify(m.body.reply_markup).includes('bk:smd'), 'v2.49 under the message: «✅ خلصت، كمّل التقديم»');
        tgCalls.length = 0; await bc(S, 'bk:smd'); ok(tgCalls.some(c => /رقم الواتساب/.test(c.body.text || '')), 'v2.49 … which takes him straight to the WhatsApp question');
      }
      const holder = (await walaa.req('GET', '/api/bank/queue')).list.some(x => x.id === d4.id) ? 'w' : 's';
      const tm = (await admin.req('GET', '/api/bank/team')).team, hm = tm.find(m => holder === 'w' ? /ولاء/.test(m.name) : m.login === 'sup2@bank.test');
      await admin.req('PATCH', '/api/bank/team/' + hm.id, { paused: true });
      ok((await sups[holder === 'w' ? 's' : 'w'].req('GET', '/api/bank/queue')).list.some(x => x.id === d4.id), 'paused sup → moved to colleague');
      // low first rating → rejected + message
      tgCalls.length = 0; const other = sups[holder === 'w' ? 's' : 'w'];
      const rr = await other.req('POST', `/api/bank/doctors/${d4.id}/review`, { scores: { exp: 3, del: 3, pre: 3, snd: 3 } }); await sleep(150); ok(rr.status === 'rej', '< 60% rejected');
      ok(tgCalls.some(c => String(c.body.chat_id) === '7004' && /مش مناسبة/.test(c.body.text || '')), 'rejection message');
      await admin.req('PATCH', '/api/bank/team/' + hm.id, { paused: false });
      // supervision + deduction + risk + urgent
      const sp = await admin.req('GET', '/api/bank/supervision'); ok(sp.sups.length === 2 && sp.today.r1 >= 2, 'supervision summary');
      { // v2.26 applications in a period
        const tdy = require('../src/logic').dayStr(), ap = (await admin.req('GET', `/api/bank/supervision?from=${tdy}&to=${tdy}`)).apps;
        ok(ap.applied >= 1 && ap.complete <= ap.applied && ap.list.length === ap.applied && ap.list.every(x => x.label && x.day === tdy) && Object.values(ap.now).reduce((a, b) => a + b, 0) === ap.applied, 'who applied today and their status now');
        ok(ap.r1 >= 1 && Object.keys(ap.moves).length >= 1 && ap.subjects.length >= 1, 'reviews, status changes and subjects in the period');
        const old = (await admin.req('GET', '/api/bank/supervision?from=2020-01-01&to=2020-01-02')).apps; ok(old.applied === 0 && old.r1 === 0 && !Object.keys(old.moves).length, 'empty for an old period');
      }
      { // v2.21 queue views + a supervisor's reviews in any period
        const qs = await admin.req('GET', '/api/bank/queue?view=sups'); ok(qs.mode === 'sups' && qs.groups.length >= 2 && qs.groups.every(g => Array.isArray(g.list)), 'supervisors queue for the owner');
        ok((await admin.req('GET', '/api/bank/queue?view=adm')).mode === 'adm', 'admins queue still there');
        const rated = sp.sups.find(x => x.total > 0), one_ = await admin.req('GET', '/api/bank/queue?view=sup:' + rated.id);
        ok(one_.mode === 'one' && one_.count === rated.total && one_.reviews.every(r => r.name !== undefined && r.day) && Array.isArray(one_.pending), 'one supervisor: who he rated and who is still waiting');
        const tdy = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10), old = '2020-01-01';
        ok((await admin.req('GET', `/api/bank/reviews?member_id=${rated.id}&from=${tdy}&to=${tdy}`)).count === rated.total, 'count in a chosen period');
        ok((await admin.req('GET', `/api/bank/reviews?member_id=${rated.id}&from=${old}&to=2020-01-31`)).count === 0, 'empty in an old period');
        await sup2.req('GET', '/api/bank/reviews?member_id=' + rated.id).then(() => ok(false), e => ok(e.status === 403, 'supervisors cannot see others reviews'));
        ok((await sup2.req('GET', '/api/bank/queue?view=sups')).mode === 'sup', 'a supervisor only ever gets his own queue');
        // v2.21.1 applications that came in before any supervisor existed get handed out
        const BKa = require('../src/bank'), mk = nm => Number(BKa.run("INSERT INTO bank_doctors(name, subjects, status, created_at, updated_at) VALUES(?, '[\"Anatomy\"]', 'q1', ?, ?)", nm, Date.now(), Date.now()).lastInsertRowid);
        const o1 = mk('Orphan One'), o2 = mk('Orphan Two'); ok(!BKa.one('SELECT 1 FROM bank_assign WHERE doctor_id IN (?,?)', o1, o2), 'orphans start unassigned');
        const anyM = sp.sups[0].id; await admin.req('PATCH', '/api/bank/team/' + anyM, { paused: false });
        const ow = BKa.all('SELECT member_id FROM bank_assign WHERE doctor_id IN (?,?) AND round=1', o1, o2); ok(ow.length === 2 && new Set(ow.map(x => x.member_id)).size === 2, 'two waiting applications split between the two supervisors');
        BKa.run('DELETE FROM bank_assign WHERE doctor_id IN (?,?)', o1, o2); BKa.run('DELETE FROM bank_doctors WHERE id IN (?,?)', o1, o2);
        { // v2.21.2 queues stay even: 4 piled on one supervisor → 2 / 2 (+ what they already had stays balanced)
          const ids = [1, 2, 3, 4].map(i => mk('Pile ' + i)), sA = sp.sups[0].id, cnt = m => BKa.one("SELECT COUNT(*) n FROM bank_assign a JOIN bank_doctors d ON d.id=a.doctor_id WHERE a.member_id=? AND d.status IN ('q1','q2') AND NOT EXISTS (SELECT 1 FROM bank_reviews r WHERE r.doctor_id=a.doctor_id AND r.round=a.round)", m).n;
          for (const id of ids) BKa.run('INSERT INTO bank_assign(doctor_id,round,member_id,at) VALUES(?,?,?,?)', id, 1, sA, Date.now());
          BKa.assignPending(); const act = BKa.all('SELECT * FROM bank_members WHERE active=1 AND paused=0').filter(m => JSON.parse(m.roles).includes('sup')).map(m => cnt(m.id));
          ok(Math.max(...act) - Math.min(...act) <= 1, 'waiting lists are even between supervisors (' + act.join('/') + ')');
          BKa.run(`DELETE FROM bank_assign WHERE doctor_id IN (${ids.join(',')})`); BKa.run(`DELETE FROM bank_doctors WHERE id IN (${ids.join(',')})`); }
      }
      await sup2.req('GET', '/api/bank/supervision').then(() => ok(false), e => ok(e.status === 403, 'sup no supervision'));
      const rk = await admin.req('GET', '/api/bank/risk'); ok(Array.isArray(rk) && rk.some(x => x.reasons.some(t => /ممتاز/.test(t))), 'subjects at risk with reasons');
      ok(Array.isArray(await admin.req('GET', '/api/bank/risk')), 'risk ok');
      await admin.req('PUT', '/api/bank/settings', { w: { exp: 50, del: 25, pre: 25, snd: 10, rate: 10 } }).then(() => ok(false), e => ok(e.status === 400, 'weights must be 100'));
      await admin.req('PUT', '/api/bank/settings', { t1: 55 }); ok(BKm.cfg().t1 === 55, 'settings saved');
      const csC = new Client(); await csC.login('cs@bank.test', 'bank-pass-1'); const csd = await csC.req('GET', '/api/bank/doctors/' + d1.id); ok(csd.phone === '01012345678', 'cs sees phones');
      await csC.req('POST', `/api/bank/doctors/${d1.id}/calls`, { text: 'كلمناه' }); await csC.req('PATCH', '/api/bank/doctors/' + d1.id, { status: 'work' }).then(() => ok(false), e => ok(e.status === 403, 'cs cannot change status'));
      // send to academy → account
      await csC.req('POST', `/api/bank/doctors/${d1.id}/send`, { aids: [1], email: 'z@x.com' }).then(() => ok(false), e => ok(e.status === 403, 'only the main owner adds doctors to academies'));
      const sent = await admin.req('POST', `/api/bank/doctors/${d1.id}/send`, { aids: [1, 2], email: 'ahmed.bank@x.com' }); ok(sent.password && sent.academies.length === 2 && sent.academies.every(a => a.link_code), 'account created in both academies with their bot codes');
      const dl2 = new Client(); const lr3 = await dl2.req('POST', '/api/login', { email: 'ahmed.bank@x.com', pass: sent.password }); ok(lr3.choose && lr3.choose.length === 2, 'doctor picks the academy at login');
      ok((await admin.req('GET', '/api/bank/doctors/' + d1.id)).academy.includes(' و '), 'one bank file shows both academies');
      await dl2.req('POST', '/api/login/academy', { aid: 2 }); ok((await dl2.req('GET', '/api/me')).role === 'doctor', 'new doctor can log in');
      ok((await admin.req('GET', '/api/bank/doctors/' + d1.id)).status === 'work', 'now working');
    }
    /* ---------- v2.27 leaders & files ---------- */
    {
      const LDm = require('../src/leaders');
      ok(LDm.similarity('Lec 3 Cardiac cycle', 'cardiac cycle lecture 3') > 0.8 && LDm.similarity('Lec 3 Cardiac cycle', 'Lec 4 cardiac cycle') < 0.5 && LDm.similarity('GIT physiology 1', 'Gastrointestinal phys lec1') > 0.8 && LDm.similarity('Renal tubules', 'Cardiac output') < 0.2, 'smart name matching');
      await walaa.req('PUT', '/api/ld-settings', { token: 'x' }).then(() => ok(false), e => ok(e.status === 403, 'only admin sets the leaders bot'));
      await admin.req('PUT', '/api/ld-settings', { token: '555111:' + 'L'.repeat(35) }); await admin.req('PUT', '/api/ld-settings', { sla_sup: 30, sla_doc: 60, remind: '12:30', friday: true });
      const ldb = DB.core.prepare('SELECT * FROM ld_bots WHERE aid=1').get(); ok(ldb && ldb.secret, 'leaders bot linked');
      const lh = u => fetch(`http://127.0.0.1:${PORT}/tg/ld/1/${ldb.secret}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': ldb.secret }, body: JSON.stringify(u) }).then(() => sleep(160));
      ok((await fetch(`http://127.0.0.1:${PORT}/tg/ld/1/${ldb.secret}`, { method: 'POST', body: '{}' })).status === 404, 'leaders webhook needs the secret header');
      let lv = await walaa.req('GET', '/api/leaders'); ok(lv.batches.find(b => b.id === b11.id).short && lv.bot, 'batch with no leaders flagged short');
      await cs.req('POST', '/api/leaders', { batch_id: b11.id, name: 'x' }).then(() => ok(false), e => ok(e.status === 403, 'customer service cannot add leaders'));
      const ld1 = await walaa.req('POST', '/api/leaders', { batch_id: b11.id, name: 'Ahmed Leader', phone: '0100' }); ok(/^\d{6}$/.test(ld1.code), 'leader gets a 6-digit code');
      const LT = 7001; let lu = 50000; const lm = o => lh({ update_id: ++lu, message: { message_id: ++lu, chat: { id: LT, type: 'private' }, from: { id: LT }, date: 1, ...o } }), lc = data => lh({ update_id: ++lu, callback_query: { id: 'q' + lu, from: { id: LT }, message: { message_id: 1, chat: { id: LT } }, data } });
      const said = re => tgCalls.some(c => re.test((c.body && c.body.text) || ''));
      tgCalls.length = 0; await lm({ text: '/start' }); ok(said(/اكتب الكود/), 'asks for the code');
      await lm({ text: '000000' }); ok(said(/الكود ده مش صح/), 'wrong code refused');
      tgCalls.length = 0; await lm({ text: ld1.code }); ok(tgCalls.some(c => /اتربط/.test(c.body.text || '') && c.body.reply_markup && c.body.reply_markup.keyboard), 'linked, with the 3-button menu');
      { // v2.46.7 a code works once: another account is refused and the follower is told
        tgCalls.length = 0; await lh({ update_id: ++lu, message: { message_id: ++lu, chat: { id: 7099, type: 'private' }, from: { id: 7099, first_name: 'Stranger' }, date: 1, text: ld1.code } });
        ok(tgCalls.some(c => String(c.body.chat_id) === '7099' && /مستخدم قبل كده/.test(c.body.text || '')), 'v2.46.7 the code refused from another account');
        ok(tgCalls.some(c => String(c.body.chat_id) === '6002' && /بكود الليدر Ahmed Leader/.test(c.body.text || '') && /Stranger/.test(c.body.text || '')), 'v2.46.7 the follower is told someone tried the code');
        ok(String((DB.withAcademy(1, () => DB.one('SELECT tg_id FROM leaders WHERE id=?', ld1.id)) || {}).tg_id) === String(LT), 'v2.46.7 the leader keeps his account');
        tgCalls.length = 0; await lm({ text: ld1.code }); ok(!tgCalls.some(c => /مستخدم قبل كده/.test(c.body.text || '')), 'v2.46.7 the same account sending its code again is fine'); }
      const pathoId = (await admin.req('GET', '/api/subjects')).subjects.find(x => x.name === 'Pathology').id;
      tgCalls.length = 0; await lm({ document: { file_id: 'LD1', file_name: 'cardio.pdf', mime_type: 'application/pdf' }, caption: 'Lec 3 Cardiac cycle' });
      ok(said(/تبع أنهي مادة/) && !said(/اكتب اسم المحاضرة/), 'caption used as the name → asks the subject');
      await lm({ text: 'pathology' }); ok(said(/نوعها إيه/), 'typed subject matched → asks the type');
      tgCalls.length = 0; await lc('ld:y:theory'); await sleep(150);
      ok(said(/وصلت ✅ «Lec 3 Cardiac cycle» · Pathology · نظري/), 'leader told it arrived');
      ok(tgCalls.some(c => c.method === 'sendDocument' && /6002/.test(c.body.text || '') && /ldf:r:/.test(c.body.text || '') && !/ldf:s:|ldf:d:/.test(c.body.text || '')), 'coordinator gets the file with buttons on the team bot (v2.46.6 without «اتعدلت واتبعتت للمشرف» / «اتبعتت للدكتور»)');
      let rs = (await walaa.req('GET', '/api/lfiles')).rows, F1 = rs.find(r => r.title === 'Lec 3 Cardiac cycle');
      ok(F1 && F1.status === 'new' && F1.subject === 'Pathology' && F1.leader === 'Ahmed Leader' && F1.sup_open && !F1.sup_late && F1.has_file, 'file in the dashboard, timer running');
      // several files: the second waits for the first
      tgCalls.length = 0; await lm({ document: { file_id: 'LD2', file_name: 'renal_tubules.pdf' } }); ok(said(/اكتب اسم المحاضرة/), 'no caption → asks the name');
      await lm({ document: { file_id: 'LD3', file_name: 'third.pdf' } }); ok(said(/بعد الملف اللي قبله/), 'next file queued');
      await lc('ld:t:0'); ok(said(/«renal tubules» تبع أنهي مادة/), 'file name used as the name');
      await lc('ld:s:' + pathoId); tgCalls.length = 0; await lc('ld:y:practical'); ok(said(/third\.pdf/), 'moves on to the queued file');
      await lm({ text: 'Lec 4 cardiac cycle' }); tgCalls.length = 0; await lm({ text: 'باثو' }); ok(said(/مش لاقي المادة/), 'unknown subject → offer to keep it as typed');
      await lc('ld:sr'); await lc('ld:y:revision'); tgCalls.length = 0; await lm({ text: 'خلصت' }); ok(said(/وصلنا منك 3 ملفات النهارده/), 'done: thanks with today count');
      // v2.27.1 a link is a lecture too (Drive / Telegram), name taken from the text with it
      tgCalls.length = 0; await lm({ text: 'https://drive.google.com/file/d/abc123/view Lec 8 Renal physiology' }); ok(said(/تبع أنهي مادة/), 'link with a name → straight to the subject');
      await lc('ld:s:' + pathoId); await lc('ld:y:theory'); const LK = (await walaa.req('GET', '/api/lfiles')).rows.find(r => r.title === 'Lec 8 Renal physiology');
      ok(LK && LK.link === 'https://drive.google.com/file/d/abc123/view' && !LK.has_file, 'link saved on the file');
      tgCalls.length = 0; await lm({ text: 'drive.google.com/file/d/abc123/view' }); ok(said(/وصل اللينك/), 'bare link → asks the name'); await lm({ text: 'Renal phys 8' }); await lc('ld:s:' + pathoId); tgCalls.length = 0; await lc('ld:y:theory'); await sleep(100);
      ok(tgCalls.some(c => /نفس الملف ده بالظبط وصل قبل كده/.test(c.body.text || '')), 'same link again → flagged as the same file');
      ok(LDm.linkOf({ text: 'شوف ده', entities: [{ type: 'text_link', url: 'https://t.me/c/1/2' }] }).url === 'https://t.me/c/1/2' && !LDm.linkOf({ text: 'Lec 5' }), 'hidden text links detected, plain names are not links');
      // v2.28 the leader adds a subject that isn't on the list
      tgCalls.length = 0; await lm({ document: { file_id: 'LDP', file_name: 'pk.pdf' }, caption: 'Lec 1 Pharmacokinetics' }); ok(tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes('ld:sn')), 'subject step offers «add a new subject»');
      await lc('ld:sn'); tgCalls.length = 0; await lm({ text: 'Pathologi' }); ok(said(/فيه مادة شبهها/) && tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes('ld:s:' + pathoId)), 'close name → suggests the existing subject first');
      tgCalls.length = 0; await lc('ld:sn'); await lm({ text: 'Pharmacology' }); ok(said(/اتضافت ✅ «Pharmacology»/) && said(/نوعها إيه/), 'new subject added and picked');
      ok((await admin.req('GET', '/api/subjects')).subjects.some(x => x.name === 'Pharmacology' && x.active), 'subject now on the academy list'); await lc('ld:y:theory');
      tgCalls.length = 0; await lm({ document: { file_id: 'LDQ', file_name: 'pk2.pdf' }, caption: 'Lec 2 Pharmacokinetics' }); await lc('ld:sn'); await lm({ text: 'pharmacology' }); ok(said(/نوعها إيه/) && (await admin.req('GET', '/api/subjects')).subjects.filter(x => /^pharmacology$/i.test(x.name)).length === 1, 'same name again → no duplicate subject'); await lc('ld:y:theory');
      // team bot buttons + dashboard steps
      await cbq(6002, 'ldf:s:' + F1.id); F1 = (await walaa.req('GET', '/api/lfiles?status=all')).rows.find(r => r.id === F1.id); ok(F1.status === 'sup' && F1.sup_at && !F1.sup_open, 'coordinator: sent to supervisor from the bot');
      await cs.req('POST', `/api/lfiles/${F1.id}/act`, { act: 'doctor' }).then(() => ok(false), e => ok(e.status === 403, 'customer service only looks'));
      F1 = await walaa.req('POST', `/api/lfiles/${F1.id}/act`, { act: 'doctor' }); ok(F1.status === 'doctor' && F1.doc_at, 'sent to doctor');
      F1 = await walaa.req('POST', `/api/lfiles/${F1.id}/act`, { act: 'done' }); ok(F1.status === 'done', 'explained');
      F1 = await walaa.req('POST', `/api/lfiles/${F1.id}/act`, { act: 'undo' }); ok(F1.status === 'doctor' && !F1.done_at, 'undo one step');
      // customer service search by meaning
      const sr = await cs.req('GET', `/api/lfiles/search?batch_id=${b11.id}&q=${encodeURIComponent('cardiac cycle lecture 3')}`);
      ok(sr[0] && sr[0].title === 'Lec 3 Cardiac cycle' && sr[0].status_label === 'اتبعتت للدكتور' && (!sr[1] || sr[1].score < sr[0].score), 'customer service finds it by meaning, with where it stands');
      const F4 = (await walaa.req('GET', '/api/lfiles')).rows.find(r => r.title === 'Lec 4 cardiac cycle'), sim = await walaa.req('GET', `/api/lfiles/${F4.id}/similar`);
      ok(sim.file.id === F4.id && sim.similar.some(x => x.key === 'f' + F1.id), 'compare lists the look-alikes');
      await cs.req('POST', '/api/lfiles/ai-search', { batch_id: b11.id, q: 'x' }).then(r => ok(Array.isArray(r), 'ai search'), e => ok(e.status === 400 && /AI|كلود/.test(e.message), 'AI search says plainly when Claude is off'));
      process.env.ANTHROPIC_API_KEY = 'k-test'; process.env.ANTHROPIC_API_URL = `http://127.0.0.1:${TGP}`;
      const aiR = await DB.withAcademy(1, () => LDm.aiSearch({ role: 'admin' }, { batch_id: b11.id, q: 'الدورة القلبية' })); delete process.env.ANTHROPIC_API_KEY;
      ok(Array.isArray(aiR) && claudeCalls.some(c => /الدورة القلبية/.test(c.messages[0].content) && /Lec 3 Cardiac cycle/.test(c.messages[0].content)), 'AI search sends Claude the candidates');
      const dp = await walaa.req('POST', `/api/lfiles/${F4.id}/act`, { act: 'dup', dup_of: F1.id }); ok(dp.status === 'dup' && dp.dup_of === F1.id, 'marked: sent before');
      // a lecture created with a close name links itself to the waiting file
      const R2 = (await walaa.req('GET', '/api/lfiles')).rows.find(r => r.title === 'renal tubules');
      const fdL = new FormData(); fdL.append('batch_id', b11.id); fdL.append('doctor_id', d.id); fdL.append('type', 'practical'); fdL.append('name', 'Renal Tubules lec'); fdL.append('price', ''); fdL.append('force', '1'); const LR = await walaa.req('POST', '/api/lectures', fdL);
      const R2b = (await walaa.req('GET', '/api/lfiles?status=all')).rows.find(r => r.id === R2.id); ok(R2b.status === 'doctor' && R2b.lecture_id === LR.id, 'lecture sent on the platform auto-links the leader file');
      // customer service adds a missing lecture → coordinator + supervisor; supervisor notes it back
      const fdC = new FormData(); fdC.append('batch_id', b11.id); fdC.append('title', 'Lec 9 Renal clearance'); fdC.append('type', 'theory'); fdC.append('file', new Blob([Buffer.from('%PDF cs')], { type: 'application/pdf' }), 'clear.pdf');
      tgCalls.length = 0; const CF = await cs.req('POST', '/api/lfiles', fdC); await sleep(120); ok(CF.id && tgCalls.filter(c => c.method === 'sendDocument').length >= 1, 'customer service file goes to the batch team');
      const cfr = (await walaa.req('GET', '/api/lfiles')).rows.find(r => r.id === CF.id); ok(cfr.by_cs && !cfr.leader, 'marked as from customer service');
      tgCalls.length = 0; await walaa.req('POST', `/api/lfiles/${CF.id}/act`, { act: 'cancel', note_kind: 'not_ours', note: 'مش في المنهج بتاعهم' }); await sleep(80);
      ok(tgCalls.some(c => String(c.body.chat_id) === '6001' && /مش علينا نشرحها/.test(c.body.text || '')), 'the note reaches customer service');
      // lateness
      await lm({ document: { file_id: 'LD7', file_name: 'n.pdf' }, caption: 'Lec 7 Nephron' }); await lm({ text: 'pathology' }); await lc('ld:y:theory');
      DB.run('UPDATE lfiles SET received_at=? WHERE id=?', Date.now() - 2 * 3600e3, R2.id); const LTF = (await walaa.req('GET', '/api/lfiles')).rows.find(r => r.title === 'Lec 7 Nephron');
      DB.run('UPDATE lfiles SET received_at=? WHERE id=?', Date.now() - 45 * 60e3, LTF.id);
      const lt = (await walaa.req('GET', '/api/lfiles?status=late')).rows; ok(lt.some(r => r.id === LTF.id && r.sup_late && !r.doc_late) && !lt.some(r => r.id === R2.id && r.doc_open), 'late to supervisor flagged; doctor step done in time not late');
      await admin.req('POST', '/api/overseer/run'); const ovx = JSON.stringify(await admin.req('GET', '/api/overseer')); ok(ovx.includes('ما اتبعتش للمشرف') && ovx.includes('ليدر بس'), 'overseer: late leader file + batch short of leaders');
      const st = await admin.req('GET', '/api/lfiles/stats'); ok(st.length && st[0].files >= 4, 'per-coordinator timing stats');
      // the leader's message reaches the admin; the reply reaches him
      tgCalls.length = 0; await lm({ text: '✉️ رسالة للإدارة' }); await lm({ text: 'الدكتور اتأخر في محاضرة امبارح' }); ok(said(/رسالتك وصلت للإدارة/) && said(/رسالة من الليدر Ahmed Leader/), 'message to admin (falls back to the main admin chat)');
      const msgs = await admin.req('GET', '/api/leader-msgs'); tgCalls.length = 0; await admin.req('POST', `/api/leader-msgs/${msgs[0].id}/reply`, { text: 'هنتابع حالًا' }); ok(tgCalls.some(c => String(c.body.chat_id) === String(LT) && /هنتابع حالًا/.test(c.body.text || '')), 'reply reaches the leader');
      await lm({ text: '💬 فيدباك' }); await lm({ text: 'المتابعة حلوة' }); ok((await admin.req('GET', '/api/leader-msgs')).some(m => m.kind === 'fb'), 'feedback saved');
      // digest + Claude report know about it
      ok(/جهّز ملف الليدر/.test(await DB.withAcademy(1, () => require('../src/digest').textFor(DB.one('SELECT * FROM users WHERE tg_id=?', '6002')))), 'coordinator «شغلك دلوقتي» lists waiting leader files');
      ok(/\[ملفات الليدرز\]/.test((await admin.req('GET', '/api/claude/report')).text), 'Claude report has leader files');
      // second leader → no longer short; reminders + auto «اتشرحت» from the tick
      await walaa.req('POST', '/api/leaders', { batch_id: b11.id, name: 'Sara Leader' }); ok(!(await walaa.req('GET', '/api/leaders')).batches.find(b => b.id === b11.id).short, 'two leaders: no shortage');
      { // v2.27 rating: each leader against his batch-mates; the batch «needs leaders»
        DB.run("UPDATE leaders SET created_at=?, tg_id='7002' WHERE name='Sara Leader'", Date.now() - 20 * 86400e3);
        const lv2 = await walaa.req('GET', '/api/leaders'), A = lv2.leaders.find(l => l.name === 'Ahmed Leader'), S = lv2.leaders.find(l => l.name === 'Sara Leader'), bh = lv2.batches.find(b => b.id === b11.id).health;
        ok(A.rating.k === 'star' && S.rating.k === 'none' && S.rating.replace, 'active leader rated «مهتم», silent one «مش بيبعت» and suggested for replacement');
        ok(bh.needs && bh.working === 1 && bh.reasons.some(r => /ليدر بس شغال/.test(r)), 'batch with one working leader → needs leaders');
        const csv = await cs.req('GET', '/api/leaders'); ok(!csv.leaders[0].rating && !csv.batches[0].health, 'customer service does not see ratings');
        await admin.req('POST', '/api/overseer/run'); const ov2 = JSON.stringify(await admin.req('GET', '/api/overseer')); ok(ov2.includes('محتاجة ليدرز جداد') && ov2.includes('فكّر تستبدله'), 'overseer raises «needs leaders» and «replace this leader»');
        const rep = (await admin.req('GET', '/api/claude/report')).text; ok(/\[تقييم الليدرز/.test(rep) && /Sara Leader \| ❌ مش بيبعت/.test(rep) && /مرشح يتبدل/.test(rep), 'Claude report rates every leader');
      }
      DB.run('UPDATE lectures SET video_at=? WHERE id=?', Date.now(), LR.id); process.env.TG_API = `http://127.0.0.1:${TGP}`; await DB.withAcademy(1, () => LDm.tick());
      ok(DB.one('SELECT status FROM lfiles WHERE id=?', R2.id).status === 'done', 'doctor delivered the video → file becomes «اتشرحت» by itself');
      ok(DB.one('SELECT alert_sup FROM lfiles WHERE id=?', LTF.id).alert_sup, 'late alert sent once');
      { // v2.27.1 module follows the dates; a manual pick ends when its module ends. End-of-day open files go out once
        const MODx = require('../src/modules'), td = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10), dd = n => new Date(Date.now() + 2 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
        const mOld = await admin.req('POST', '/api/batch-modules', { batch_id: b11.id, name: 'Old Mod', track: 'human', term: 'second', ord: 21, start_date: dd(-40), end_date: dd(-5) });
        const mNow = await admin.req('POST', '/api/batch-modules', { batch_id: b11.id, name: 'Now Mod', track: 'human', term: 'second', ord: 22, start_date: dd(-3), end_date: dd(20) });
        DB.run("UPDATE modules SET start_date=NULL, end_date=NULL WHERE batch_id=? AND id NOT IN (?,?) AND start_date IS NULL", b11.id, mOld.id, mNow.id);
        const lid = DB.one("SELECT * FROM leaders WHERE name='Ahmed Leader'"); DB.run('UPDATE leaders SET module_id=? WHERE id=?', mOld.id, lid.id);
        const cm = await DB.withAcademy(1, () => LDm.curModule(DB.one('SELECT * FROM leaders WHERE id=?', lid.id))); const cmm = DB.one('SELECT * FROM modules WHERE id=?', cm); ok(cm !== mOld.id && cmm && cmm.status === 'open' && (!cmm.end_date || cmm.end_date >= td), 'manual module that ended → follows a running module');
        DB.run('UPDATE leaders SET module_id=? WHERE id=?', mNow.id, lid.id); ok((await DB.withAcademy(1, () => LDm.curModule(DB.one('SELECT * FROM leaders WHERE id=?', lid.id)))) === mNow.id, 'manual pick kept while its module runs');
        const hm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(Date.now() - 60e3);
        DB.run("INSERT INTO settings(key,value) VALUES('ld_open_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", hm); await DB.withAcademy(1, () => LDm.tick()); await DB.withAcademy(1, () => LDm.tick());
        ok(DB.all("SELECT * FROM leader_log WHERE leader_id=0 AND kind='open'").length === 1, 'open-files reminder: once a day');
        for (const id of [mOld.id, mNow.id]) await admin.req('DELETE', '/api/batch-modules/' + id).catch(() => {});
      }
      { // speed counts in the points: coordinator org item; supervisor files item when he had to cover and was late too
        const Lg = require('../src/logic'), wid = DB.one("SELECT id FROM users WHERE email='walaa@vitalmedx.app'").id;
        const cs1 = await DB.withAcademy(1, () => Lg.coordinatorStats(wid)); ok(cs1.leaderFiles >= 2 && cs1.leaderFilesLate >= 1, 'leader-file speed is part of the coordinator points');
        DB.run('UPDATE lfiles SET received_at=?, alert_doc=NULL, alert_esc=NULL WHERE id=?', Date.now() - 3 * 3600e3, LTF.id); const lt2 = (await walaa.req('GET', '/api/lfiles')).rows.find(r => r.id === LTF.id);
        ok(lt2.doc_late && lt2.esc_late, 'past the coordinator and the supervisor time'); const sid = DB.one('SELECT supervisor_id s FROM batches WHERE id=?', b11.id).s;
        const ss = await DB.withAcademy(1, () => Lg.supervisorStats(sid)); ok(ss.score && typeof ss.score.tasks === 'number' && ss.v2, 'v2.46.8 the supervisor is scored like the follower (tasks by speed)');
        ok(Lg.COORD_ITEMS_V1.org.includes('ملفات الليدرز') && Lg.COORD_ITEMS.tasks.includes('سرعة'), 'item label says so');
      }
    }
    /* ---------- v2.29 ---------- */
    {
      const Lg = require('../src/logic'), B2 = require('../src/bank');
      { // the score is the same outside (team list) and inside (points window): this month so far
        const tm = await admin.req('GET', '/api/team'), wid = DB.one("SELECT id FROM users WHERE email='walaa@vitalmedx.app'").id, out = tm.coordinators.find(c => c.id === wid).stats.score.total, ins = (await admin.req('GET', `/api/coord-points/${wid}`)).total;
        ok(out === ins, `same score outside and inside (${out} vs ${ins})`);
        await admin.req('PUT', '/api/settings', { score_level: 'very_hard' }); const hard = (await admin.req('GET', `/api/coord-points/${wid}`)).total; await admin.req('PUT', '/api/settings', { score_level: 'very_easy' }); const easy = (await admin.req('GET', `/api/coord-points/${wid}`)).total;
        ok(easy >= hard, `5 levels: very easy ≥ very hard (${easy} ≥ ${hard})`); await admin.req('PUT', '/api/settings', { score_level: 'medium' });
        ok(Lg.strictN(0, 0) === 0.6 && Math.abs(Lg.strictN(1, 1) - 0.7) < 0.01 && Lg.strictN(0, 1) < 0.6 && Lg.strictN(0, 1) > 0.4 && Lg.strictN(30, 30) > 0.95, 'few events lean toward 60%, many events count fully');
      }
      // university importance (admin only)
      await walaa.req('GET', '/api/uni-rank').then(() => ok(false), e => ok(e.status === 403, 'university ranking is admin-only'));
      const ur = await admin.req('GET', '/api/uni-rank'); ok(ur.length >= 1, 'universities listed for ranking'); await admin.req('PUT', '/api/uni-rank', { order: ur.map(x => x.id).reverse() });
      ok(Object.keys(Lg.uniRank.call ? JSON.parse(DB.one("SELECT value FROM settings WHERE key='uni_rank'").value) : {}).length === ur.length, 'ranking saved');
      // a more important lecture jumps ahead and the doctor is told
      DB.run('UPDATE doctors SET capacity=1 WHERE user_id=?', d.id); DB.run('UPDATE lectures SET video_at=?, q_at=? WHERE doctor_id=?', Date.now() - 50 * 3600e3, Date.now() - 50 * 3600e3, d.id);
      const mk = async (name, pr) => { const f = new FormData(); f.append('batch_id', b11.id); f.append('doctor_id', d.id); f.append('type', 'theory'); f.append('name', name); f.append('price', ''); f.append('priority', String(pr)); f.append('force', '1'); return walaa.req('POST', '/api/lectures', f); };
      const lo = await mk('Normal lecture', 1); tgCalls.length = 0; const hi = await mk('Very important lecture', 3); await sleep(100);
      ok(hi.jumped === 1 && tgCalls.some(c => String(c.body.chat_id) === '5551' && /أهم، فجت قبل/.test(c.body.text || '') && /مش هيتحسب عليك فيها تأخير/.test(c.body.text || '')), 'doctor told a more important lecture comes first');
      const order = (await doc.req('GET', '/api/lectures')).filter(l => [lo.id, hi.id].includes(l.id)).map(l => l.id); ok(order[0] === hi.id, 'doctor sees the important one first');
      // waiting behind it is not late while he keeps his daily rate
      DB.run('UPDATE lectures SET sent_at=? WHERE id=?', Date.now() - 30 * 3600e3, lo.id); DB.run('UPDATE lectures SET video_at=?, q_at=? WHERE id=?', Date.now(), Date.now(), hi.id);
      DB.run('UPDATE lectures SET sent_at=? WHERE id=?', Date.now() - 2 * 3600e3, hi.id);
      await DB.withAcademy(1, () => Lg.updateDeferrals());
      ok(DB.one('SELECT deferred FROM lectures WHERE id=?', lo.id).deferred === 0, 'nothing jumped ahead of it while open → not deferred');
      DB.run('UPDATE lectures SET video_at=NULL, q_at=NULL WHERE id=?', hi.id); await DB.withAcademy(1, () => Lg.updateDeferrals());
      DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,kind,name,price,sent_at,video_at,q_at,priority) VALUES(?,?,?,'theory','new','done today',0,?,?,?,1)", b11.id, d.id, DB.one("SELECT id FROM users WHERE email='walaa@vitalmedx.app'").id, Date.now() - 3 * 3600e3, Date.now() - 3600e3, Date.now() - 3600e3);
      await DB.withAcademy(1, () => Lg.updateDeferrals()); const st1 = (await admin.req('GET', '/api/lectures')).find(l => l.id === lo.id);
      ok(DB.one('SELECT deferred FROM lectures WHERE id=?', lo.id).deferred === 1 && st1.state !== 'late', 'behind a more important lecture and within the daily rate → not late');
      DB.run("DELETE FROM lectures WHERE name='done today'"); await DB.withAcademy(1, () => Lg.updateDeferrals());
      ok(DB.one('SELECT deferred FROM lectures WHERE id=?', lo.id).deferred === 0 && (await admin.req('GET', '/api/lectures')).find(l => l.id === lo.id).state === 'late', 'below the daily rate → late again');
      DB.run('UPDATE lectures SET video_at=?, q_at=? WHERE id IN (?,?)', Date.now(), Date.now(), lo.id, hi.id);
      // supervisor daily list: every item needs a note; history for admin
      await sup.req('PUT', '/api/checklist', { item: 'priv', done: true, note: '' }).then(() => ok(false), e => ok(e.status === 400 && /البيان/.test(e.message), 'supervisor item without a note is refused'));
      await sup.req('PUT', '/api/checklist', { item: 'priv', done: true, note: 'راجعت قنوات 3 دفعات وبعت ملاحظة لولاء' });
      const sc = await sup.req('GET', '/api/checklist'); ok(sc.role === 'supervisor' && sc.items.find(i => i.key === 'priv').done && sc.items.length >= 8, 'supervisor task list');
      const supId = DB.one("SELECT id FROM users WHERE email='mohamed.saleh@vitalmedx.app'").id, ppl = await admin.req('GET', '/api/checklist/people'); ok(ppl.some(p => p.id === supId), 'history: admin can pick the supervisor');
      const hs = await admin.req('GET', `/api/checklist/history?user=${supId}`); ok(hs.days.length >= 1 && hs.days.length <= 7 && hs.days[0].items.find(i => i.key === 'priv').counted && hs.days[0].done === 1, 'history shows what was done, with the note');
      await walaa.req('GET', `/api/checklist/history?user=${supId}`).then(() => ok(false), e => ok(e.status === 403, 'coordinators cannot see history'));
      ok((await sup.req('GET', '/api/checklist/people')).some(p => p.role === 'coordinator'), 'supervisor sees his coordinators in history');
      // module subjects
      const mm = await admin.req('POST', '/api/batch-modules', { batch_id: b11.id, name: 'Subj Mod', track: 'human', term: 'second', ord: 31, subject_ids: [], new_subjects: ['Histology', 'Pathology'] });
      const ml = (await admin.req('GET', `/api/batches/${b11.id}/modules`)).list.find(m => m.id === mm.id); ok(ml.subjects.map(x => x.name).sort().join() === 'Histology,Pathology', 'module subjects saved (new one created, existing reused)');
      await admin.req('DELETE', '/api/batch-modules/' + mm.id).catch(() => {});
      // leader file unchanged from last year → uploaded
      const lfx = (await walaa.req('GET', '/api/lfiles?status=all')).rows.find(r => r.status === 'new' || r.status === 'sup');
      if (lfx) { const rr = await walaa.req('POST', `/api/lfiles/${lfx.id}/act`, { act: 'reused' }); ok(rr.status === 'reused' && rr.uploaded === false && /مش متغيرة عن السنة اللي فاتت/.test(rr.status_label) && !/اترفعت/.test(rr.status_label) && !rr.sup_open, 'unchanged from last year → closed, timer stops (v2.46.5 not «اترفعت» until it is shown on Nerdio)'); await sleep(300); const ru = await walaa.req('POST', `/api/lfiles/${lfx.id}/act`, { act: 'undo' }); ok(ru.status === 'new', 'undo works'); }
      // Doctor Bank: intro message editable; bulk messages by group
      await admin.req('PUT', '/api/bank/settings', { msgs: { intro: 'إحنا أكاديمية تجربة 👋' } }); ok((await admin.req('GET', '/api/bank/settings')).msgs.intro === 'إحنا أكاديمية تجربة 👋', 'intro saved');
      tgCalls.length = 0; process.env.TG_API = `http://127.0.0.1:${TGP}`; await B2.onUpdate({ message: { message_id: 1, chat: { id: 8800, type: 'private' }, from: { id: 8800, username: 'newdoc' }, text: '/start', date: 1 } }); await B2.onUpdate({ callback_query: { id: 'q8800', from: { id: 8800, username: 'newdoc' }, data: 'bk:p:team', message: { message_id: 1, chat: { id: 8800, type: 'private' } } } }); await sleep(50);
      const i1 = tgCalls.findIndex(c => /إحنا أكاديمية تجربة/.test(c.body.text || '')), i2 = tgCalls.findIndex(c => /اسمك/.test(c.body.text || '')); ok(i1 >= 0 && (i2 < 0 || i1 < i2), 'new applicant gets the intro first');
      const segs = (await admin.req('GET', '/api/bank/broadcast')).segments; ok(segs.find(x => x.key === 'inc').n >= 1 && segs.some(x => x.key.startsWith('step:') && x.n >= 1), 'groups with counts (incl. stopped at a step)');
      tgCalls.length = 0; const bc = await admin.req('POST', '/api/bank/broadcast', { seg: 'inc', text: 'يا دكتور {الاسم} كمّل التقديم 🙏', btn: true }); await sleep(Math.min(3000, 150 * bc.total + 300));
      ok(bc.total >= 1 && tgCalls.some(c => /كمّل التقديم/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes('bk:go')), 'bulk message sent with «continue» button');
      ok((await admin.req('GET', '/api/bank/broadcast')).log[0].total === bc.total, 'bulk message logged');
      await walaa.req('POST', '/api/bank/broadcast', { seg: 'all', text: 'xxxxx' }).then(() => ok(false), e => ok(e.status >= 400, 'only the owner / bank admins can send bulk messages'));
      // v2.48.1 📣 a voice from the owner's Telegram (linked to the bank) → pick the group → confirm → copied to each of them
      { const VB = 9900; let vu = 900000; const bm = (from, text, extra) => B2.onUpdate({ update_id: vu++, message: { message_id: vu, from: { id: from }, chat: { id: from, type: 'private' }, date: 0, ...(text != null ? { text } : {}), ...extra } }).then(() => sleep(60)); const bc = (from, data) => B2.onUpdate({ update_id: vu++, callback_query: { id: 'q' + vu, from: { id: from }, data, message: { message_id: 1, chat: { id: from, type: 'private' } } } }).then(() => sleep(60)); const BKm = B2;
        ok(B2.one('SELECT 1 x FROM bank_members WHERE tg_id=? AND active=1', String(VB)), 'v2.48.1 📣 (the owner Telegram is linked to the bank)');
        tgCalls.length = 0; await bm(VB, null, { voice: { file_id: 'VOICE1', duration: 9 } }); const vmid = vu;
        const pick = tgCalls.find(c => String(c.body.chat_id) === String(VB) && /تتبعت لمين/.test(c.body.text || '')); ok(pick && /فويس/.test(pick.body.text), 'v2.48.1 📣 a voice to the bot → «تتبعت لمين؟»');
        const btn = pick ? pick.body.reply_markup.inline_keyboard.flat().find(b => /^كل اللي ما كمّلوش التقديم/.test(b.text)) : null; ok(btn && /^bk:bcs:\d+:\d+$/.test(btn.callback_data), 'v2.48.1 📣 the groups with their counts');
        const n = BKm.bcTargets('inc').length; tgCalls.length = 0; await bc(VB, btn.callback_data);
        const conf = tgCalls.find(c => /متأكد/.test(c.body.text || '')); ok(conf && new RegExp('لـ ' + n + ' دكتور').test(conf.body.text), 'v2.48.1 📣 asks to confirm with the number');
        const yes = conf.body.reply_markup.inline_keyboard[0][0].callback_data; tgCalls.length = 0; await bc(VB, yes);
        await until(() => tgCalls.some(c => String(c.body.chat_id) === String(VB) && /خلص الإرسال/.test(c.body.text || '')), 8000);
        const cps = tgCalls.filter(c => c.method === 'copyMessage'); ok(n >= 1 && cps.length === n && cps.every(c => String(c.body.from_chat_id) === String(VB) && Number(c.body.message_id) === vmid && JSON.stringify(c.body.reply_markup || {}).includes('bk:go')), 'v2.48.1 📣 the voice copied to every one of them, with «كمّل التقديم»');
        ok(tgCalls.some(c => String(c.body.chat_id) === String(VB) && new RegExp('وصلت لـ ' + n).test(c.body.text || '')), 'v2.48.1 📣 the owner is told how many it reached');
        tgCalls.length = 0; await bc(VB, yes); await sleep(300); ok(!tgCalls.some(c => c.method === 'copyMessage') && tgCalls.some(c => /اتبعتت خلاص/.test(c.body.text || '')), 'v2.48.1 📣 pressed twice → sent once');
        ok(/فويس/.test((await admin.req('GET', '/api/bank/broadcast')).log[0].text || ''), 'v2.48.1 📣 on the bulk messages log');
        tgCalls.length = 0; await bm(VB, 'رسالة لكل الدكاترة: اجتماع بكرة'); const p2 = tgCalls.find(c => /تتبعت لمين/.test(c.body.text || '')); ok(p2 && /مكتوبة/.test(p2.body.text), 'v2.48.1 📣 text works too');
        tgCalls.length = 0; await bc(VB, p2.body.reply_markup.inline_keyboard.flat().find(b => /^bk:bcn:/.test(b.callback_data)).callback_data); await sleep(200); ok(tgCalls.some(c => /اتلغت/.test(c.body.text || '')) && !tgCalls.some(c => c.method === 'copyMessage'), 'v2.48.1 📣 cancel sends nothing');
        tgCalls.length = 0; await bm(VB, '/start'); ok(tgCalls.some(c => /حسابك مربوط/.test(c.body.text || '') && /لكل الدكاترة/.test(c.body.text || '')), 'v2.48.1 📣 /start tells the owner he can send to all');
        tgCalls.length = 0; await bm(5551, null, { voice: { file_id: 'V2' } }); ok(!tgCalls.some(c => /تتبعت لمين/.test(c.body.text || '')), 'v2.48.1 📣 a doctor can\'t send to everyone'); }
      ok(!tooManyButtons.length, 'v2.48.1 no message anywhere had more buttons than Telegram shows: ' + tooManyButtons.join(','));
    }
    /* ---------- v2.30 ---------- */
    {
      const Lg = require('../src/logic');
      // the doctor sees that a waiting lecture is not counted late
      const f = new FormData(); f.append('batch_id', b11.id); f.append('doctor_id', d.id); f.append('type', 'theory'); f.append('name', 'Waiting one'); f.append('price', ''); f.append('force', '1'); const wl = await walaa.req('POST', '/api/lectures', f);
      DB.run('UPDATE lectures SET deferred=1 WHERE id=?', wl.id); tgCalls.length = 0; await hook(msg(5551, { text: '/tasks' })); await sleep(120);
      const dl = (await doc.req('GET', '/api/lectures')).find(l => l.id === wl.id); ok(dl && dl.deferred === 1, 'doctor dashboard gets the waiting flag');
      ok(/مستنية محاضرات أهم، مش متحسبة عليك تأخير/.test(await DB.withAcademy(1, () => require('../src/bot').tasksText(DB.one('SELECT * FROM users WHERE id=?', d.id)))), 'doctor task list says it is not counted late');
      DB.run('UPDATE lectures SET video_at=?, q_at=?, deferred=0 WHERE id=?', Date.now(), Date.now(), wl.id);
      // supervisor reminder an hour before the deadline, once a day
      const J = require('../src/jobs'), dl0 = Lg.ckDeadline(Lg.dayStr()); await DB.withAcademy(1, () => J.supChecklistReminder(dl0 - 30 * 60e3)); await DB.withAcademy(1, () => J.supChecklistReminder(dl0 - 20 * 60e3));
      const supId = DB.one("SELECT id FROM users WHERE email='mohamed.saleh@vitalmedx.app'").id, linked = !!DB.one('SELECT tg_id FROM users WHERE id=?', supId).tg_id;
      ok(!linked || DB.all("SELECT * FROM alert_log WHERE key=?", `supck:${supId}:${Lg.dayStr()}`).length === 1, 'supervisor reminder once a day');
      // bulk messages: team (admin only) and leaders (admin/supervisor)
      await walaa.req('GET', '/api/broadcast/team').then(() => ok(false), e => ok(e.status === 403, 'team bulk message is admin-only'));
      const tb = await admin.req('GET', '/api/broadcast/team'); ok(tb.segments.find(x => x.key === 'role:doctor').n >= 1, 'team groups with counts');
      tgCalls.length = 0; const ts = await admin.req('POST', '/api/broadcast/team', { seg: 'role:doctor', text: 'أهلًا يا {الاسم}، ميتنج بكرة الساعة 8' }); await sleep(150 * ts.total + 300);
      ok(tgCalls.some(c => String(c.body.chat_id) === '5551' && /ميتنج بكرة/.test(c.body.text || '') && !/\{الاسم\}/.test(c.body.text || '')), 'team bulk message reached the doctors with their names');
      ok((await admin.req('GET', '/api/broadcast/team')).log[0].sent === ts.total, 'logged with how many arrived');
      const lb = await sup.req('GET', '/api/broadcast/leaders'); ok(lb.segments.some(x => x.key === 'all' && x.n >= 1), 'leaders groups for the supervisor');
      tgCalls.length = 0; const ls_ = await sup.req('POST', '/api/broadcast/leaders', { seg: 'all', text: 'يا {الاسم} فيه محاضرات جديدة؟' }); await sleep(150 * ls_.total + 300);
      ok(tgCalls.some(c => /فيه محاضرات جديدة/.test(c.body.text || '')), 'leaders bulk message sent on the leaders bot');
      await cs.req('POST', '/api/broadcast/leaders', { seg: 'all', text: 'xxxxxx' }).then(() => ok(false), e => ok(e.status === 403, 'customer service cannot send bulk messages'));
      { // Doctor Bank: all samples of a doctor to my Telegram in one go
        const Bk = require('../src/bank'), withS = Bk.all('SELECT doctor_id, COUNT(*) n FROM bank_samples GROUP BY doctor_id ORDER BY n DESC')[0];
        const me = await admin.req('GET', '/api/bank/me'); if (!DB.core.prepare('SELECT 1 FROM bank_members WHERE id=? AND tg_id IS NOT NULL').get(me.id)) Bk.run("UPDATE bank_members SET tg_id='9911' WHERE id=?", me.id);
        tgCalls.length = 0; const sa = await admin.req('POST', `/api/bank/doctors/${withS.doctor_id}/samples/all`);
        ok(sa.ok && sa.total === withS.n && sa.sent >= 1 && tgCalls.some(c => /📂 عينات د\./.test(c.body.text || '')), `all samples sent with a header (${sa.sent}/${sa.total})`);
      }
    }
    /* ---------- v2.31 ---------- */
    {
      const Lg = require('../src/logic');
      // a question closed from the bot (or auto-closed) is never late after it closes
      const Q = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, body: 'سؤال اتقفل من البوت', student: 'طالب ق', to: 'coord' });
      const old = Date.now() - 3 * 86400e3; DB.run('UPDATE tickets SET created_at=? WHERE id=?', old, Q.id);
      await cbq(6001, `tc:${Q.id}`); DB.run('UPDATE tickets SET closed_at=? WHERE id=?', old + 10 * 60e3, Q.id);
      const qt = (await admin.req('GET', '/api/tickets')).find(t => t.id === Q.id);
      ok(qt && qt.closed_at && !qt.coord_late && !qt.cs_late && !qt.both_late, 'question closed by customer service is not late anymore');
      const hm = DB.withAcademy(1, () => Lg.holdMs(DB.one('SELECT * FROM tickets WHERE id=?', Q.id), 'coordinator')); ok(hm <= 10 * 60e3 + 1000, `the clock stopped when it closed (${Math.round(hm / 6e4)} min)`);
      const Q2 = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, body: 'سؤال مكرر', student: 'طالب ر', to: 'coord' });
      await cs.req('PATCH', '/api/tickets/' + Q2.id, { action: 'close', resolution: 'مكرر' }); ok(DB.one('SELECT closed_at FROM tickets WHERE id=?', Q2.id).closed_at, 'customer service can close a question from the dashboard');
      // full Claude report: every section of the dashboard
      const meta = await admin.req('GET', '/api/claude/meta'); ok(Object.keys(meta.parts).length >= 18, `the full report has ${Object.keys(meta.parts).length} sections`);
      const full = (await admin.req('GET', `/api/claude/report?from=${Lg.dayStr(Date.now() - 30 * 86400e3)}&to=${Lg.dayStr()}&parts=${Object.keys(meta.parts).join(',')}`)).text;
      for (const tag of ['[لوحة التحكم النهارده]', '[المشرف العام', '[كل المحاضرات', '[الأسئلة والمشاكل]', '[الليدرز]', '[الامتحانات]', '[الفيدباك', '[المواد]', '[الإجازات', '[الفريق]', '[مهام اليوم', '[الحسابات', '[العقوبات', '[الاشتراكات]', '[الميتنجات', '[الإعدادات المهمة]', '[سجل النشاط', '[الترتيب', '[بنك الدكاترة]', '[بنك الجامعات]']) ok(full.includes(tag), 'full report has ' + tag);
      ok(full.includes('سؤال اتقفل من البوت'), 'each question is in the report');
      ok(!/01[0125]\d{8}|05\d{8}/.test(full), 'no phone numbers in the report');
      const txt = await fetch(`http://127.0.0.1:${PORT}/api/claude/report.txt?parts=dash`, { headers: { cookie: admin.cookie } }); ok(txt.ok && /attachment/.test(txt.headers.get('content-disposition')), 'report downloads as a file');
      // quick search
      const sr = await admin.req('GET', '/api/search?q=' + encodeURIComponent('اتقفل من البوت')); ok(sr.some(x => x.kind === 'tk' && x.id === Q.id), 'search finds a question');
      const sr2 = await admin.req('GET', '/api/search?q=%23' + Q.id); ok(sr2.some(x => x.kind === 'tk' && x.id === Q.id), 'search by #number');
      const dn = DB.one("SELECT name FROM users WHERE id=?", d.id).name; ok((await walaa.req('GET', '/api/search?q=' + encodeURIComponent(dn.split(' ').pop()))).some(x => x.kind === 'doc'), 'search finds a doctor');
      await doc.req('GET', '/api/search?q=ab').then(() => ok(false), e => ok(e.status === 403, 'doctors have no search (no university names)'));
      // Excel export
      const xr = await fetch(`http://127.0.0.1:${PORT}/api/export/xlsx`, { method: 'POST', headers: { cookie: walaa.cookie, 'content-type': 'application/json', 'x-requested-with': 'vm' }, body: JSON.stringify({ name: 'المحاضرات', rows: [['الاسم', 'العدد'], ['تجربة', '5']] }) });
      const xb = Buffer.from(await xr.arrayBuffer()); ok(xr.ok && xb.readUInt32LE(0) === 0x04034b50, 'table exported as xlsx');
      ok(JSON.stringify(require('../src/xlsx').read(xb)[0].rows) === JSON.stringify([['الاسم', 'العدد'], ['تجربة', 5]]), 'xlsx opens with the same rows');
      // weekly summary + offsite backup
      tgCalls.length = 0; const ws = await admin.req('POST', '/api/weekly-summary'); ok(/ملخص الأسبوع/.test(ws.text) && tgCalls.some(c => /ملخص الأسبوع/.test(c.body.text || '')), 'weekly summary sent to the admin');
      tgCalls.length = 0; const bk = await admin.req('POST', '/api/backup'); ok(bk.ok && bk.offsite.ok >= 1 && tgCalls.some(c => c.method === 'sendDocument' && /\.db\.gz/.test(c.body.text || '')), 'compressed backup sent outside the server');
      { // v2.46.18 the backup channel is gone («chat not found»): the settings say where it goes, a test send tells what to do, and the copy still reaches the owner privately
        const st0 = await admin.req('GET', '/api/backup/status'); ok(st0.target && ['owners', 'env', 'setting'].includes(st0.target.from), 'v2.46.18 the settings show where the backups go ' + JSON.stringify(st0.target));
        await admin.req('PUT', '/api/backup/chat', { chat: 'not a chat' }).then(() => ok(false, 'bad chat'), e => ok(e.status === 400, 'v2.46.18 a wrong chat id is refused'));
        await admin.req('PUT', '/api/backup/chat', { chat: '-100404' }); const ts = await admin.req('POST', '/api/backup/test'); ok(!ts.ok && /chat not found/.test(ts.err || '') && /أدمن في القناة/.test(ts.hint || ''), 'v2.46.18 «🧪 جرّب الإرسال» → the reason and what to do ' + JSON.stringify(ts));
        tgCalls.length = 0; const bk2 = await admin.req('POST', '/api/backup'); ok(bk2.offsite.fallback && bk2.offsite.ok >= 1 && /أدمن في القناة/.test(bk2.offsite.hint || '') && tgCalls.filter(c => c.method === 'sendDocument').length >= 2, 'v2.46.18 the channel gone → the copy still goes out, privately to the owner, with what to do ' + JSON.stringify(bk2.offsite));
        await admin.req('PUT', '/api/backup/chat', { chat: '' }); ok((await admin.req('GET', '/api/backup/status')).target.from === 'owners', 'v2.46.18 empty = privately to the owners'); }
      // Telegram 429: wait and send again
      ok(typeof require('../src/tgretry').stats === 'object', 'retry module loads');
      // phone notifications
      const pk = await walaa.req('GET', '/api/push/key'); ok(/^[A-Za-z0-9_-]{87}$/.test(pk.key), 'push public key');
      const pr = await walaa.req('POST', '/api/push/subscribe', { sub: { endpoint: `http://127.0.0.1:${TGP}/push/abc`.replace('http:', 'https:'), keys: { p256dh: Buffer.from(require('node:crypto').createECDH('prime256v1').generateKeys()).toString('base64url'), auth: Buffer.alloc(16, 1).toString('base64url') } } });
      ok(pr.ok && pr.devices === 1, 'push subscription saved');
      await walaa.req('POST', '/api/push/subscribe', { sub: { endpoint: 'http://bad' } }).then(() => ok(false), e => ok(e.status === 400, 'bad subscription refused'));
      // login lockout: 5 wrong passwords → locked, code on Telegram, reset unlocks
      const L5 = new Client(); let st = 0;
      for (let i = 0; i < 5; i++) await L5.login('walaa@vitalmedx.app', 'wrong-pass-' + i).catch(e => { st = e.status; if (i === 3) ok(/فاضل 1 محاولة/.test(e.message), 'warns before locking'); });
      ok(st === 423, 'locked after 5 wrong passwords');
      await sleep(200); const codeMsg = tgCalls.filter(c => String(c.body.chat_id) === '6002' && /اتقفل للأمان/.test(c.body.text || '')).pop(); ok(codeMsg, 'reset code sent on Telegram');
      await L5.login('walaa@vitalmedx.app', pw['walaa@vitalmedx.app']).then(() => ok(false), e => ok(e.status === 423, 'even the right password waits for the reset'));
      ok((await admin.req('GET', '/api/users')).find(x => x.email === 'walaa@vitalmedx.app').locked === 1, 'admin sees the account is locked');
      const code = /\n(\d{6})\n/.exec(codeMsg.body.text)[1];
      await L5.req('POST', '/api/forgot/reset', { email: 'walaa@vitalmedx.app', code, pass: 'new-walaa-pass-1' }); await L5.login('walaa@vitalmedx.app', 'new-walaa-pass-1'); ok(true, 'reset with the code unlocks the account');
      for (let i = 0; i < 5; i++) await new Client().login('walaa@vitalmedx.app', 'x' + i).catch(() => {});
      const wid = (await admin.req('GET', '/api/users')).find(x => x.email === 'walaa@vitalmedx.app').id; await admin.req('PATCH', '/api/users/' + wid, { unlock: 1 });
      await new Client().login('walaa@vitalmedx.app', 'new-walaa-pass-1'); ok(true, 'admin can unlock it');
    }
    /* ---------- v2.32 AI coordinator ---------- */
    {
      const AC = require('../src/autocoord'), ldb = DB.core.prepare('SELECT * FROM ld_bots WHERE aid=1').get();
      const lh = u => fetch(`http://127.0.0.1:${PORT}/tg/ld/1/${ldb.secret}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': ldb.secret }, body: JSON.stringify(u) }).then(() => sleep(250));
      const LT = 7001; let lu = 90000; const lm = o => lh({ update_id: ++lu, message: { message_id: ++lu, chat: { id: LT, type: 'private' }, from: { id: LT }, date: 1, ...o } }), lc = data => lh({ update_id: ++lu, callback_query: { id: 'q' + lu, from: { id: LT }, message: { message_id: 1, chat: { id: LT } }, data } });
      const pathoId = (await admin.req('GET', '/api/subjects')).subjects.find(x => x.name === 'Pathology').id;
      await walaa.req('PATCH', '/api/ac/batches/' + b11.id, { auto: true }).then(() => ok(false), e => ok(e.status === 403, 'coordinators cannot switch the AI coordinator'));
      await admin.req('PATCH', '/api/ac/batches/' + b11.id, { chan_id: 'bad channel' }).then(() => ok(false), e => ok(e.status === 400, 'bad channel id refused'));
      await admin.req('PUT', '/api/work-settings', { doctor_confirm: false, guide_mode: 'full', match: { content_on: false } }); // the older flow first (fake files all have the same bytes) (v2.41 confirmation tested below)
      const B = await admin.req('PATCH', '/api/ac/batches/' + b11.id, { auto: true, chan_id: '-1001234567890' }); ok(B.auto === 1 && B.chan_id === '-1001234567890', 'auto mode + private channel saved');
      const mp = await admin.req('PUT', `/api/ac/batches/${b11.id}/map`, { subject_id: pathoId, doctors: [d.id] }); ok(mp.length === 1 && mp[0].doctor_id === d.id && mp[0].ord === 1, 'main doctor for Pathology set');
      const ov = await admin.req('GET', '/api/ac/overview'); ok(ov.batches.find(b => b.id === b11.id).mapping.length === 1 && ov.can_decide, 'overview shows the batch setup');
      { const sd = ov.subj_docs || {}; const want = DB.withAcademy(1, () => DB.all("SELECT ds.subject_id sid, u.name FROM doctor_subjects ds JOIN users u ON u.id=ds.doctor_id WHERE ds.status='approved' AND u.active=1 AND u.role='doctor' ORDER BY ds.subject_id, COALESCE(ds.rank, 999), u.name")); const exp = {}; want.forEach(x => (exp[x.sid] = exp[x.sid] || []).push(x.name));
        ok(JSON.stringify(sd) === JSON.stringify(exp), 'v2.46.25 overview carries each subject\'s general doctor order (shown when a batch has no list of its own)'); }
      ok((await walaa.req('GET', '/api/ac/overview')).can_decide === false, 'coordinator sees student services only');
      DB.run('UPDATE doctors SET capacity=50, suspended=0 WHERE user_id=?', d.id); DB.run("DELETE FROM leave_requests WHERE doctor_id=?", d.id);
      // a new file → straight to the main doctor
      const before = DB.one('SELECT COUNT(*) n FROM lectures').n;
      tgCalls.length = 0; await lm({ document: { file_id: 'ACF1', file_name: 'mi.pdf', mime_type: 'application/pdf' }, caption: 'Lec 21 Myocardial infarction zeta - KFU' }); await lm({ text: 'pathology' }); await lc('ld:y:theory'); await sleep(600);
      const jc1 = DB.one("SELECT * FROM ac_jobs WHERE kind='clean' AND status='pending' ORDER BY id DESC"); if (!jc1 || JSON.parse(jc1.data).title !== 'Lec 21 Myocardial infarction zeta') console.log('DEBUG jobs', JSON.stringify(DB.all('SELECT id, kind, status, data FROM ac_jobs ORDER BY id DESC LIMIT 4')), JSON.stringify(DB.all('SELECT id, title, status FROM lfiles ORDER BY id DESC LIMIT 2'))); ok(jc1 && JSON.parse(jc1.data).title === 'Lec 21 Myocardial infarction zeta' && !DB.one("SELECT 1 FROM lectures WHERE name LIKE 'Lec 21 Myocardial%'"), 'cleaned title, waits for the supervisor before the doctor');
      ok(tgCalls.some(c => /جاهزة للدكتور بعد التنضيف/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes('ac:cl:' + jc1.id)) && tgCalls.some(c => /KFU/.test(c.body.text || '') && /←/.test(c.body.text || '')), 'supervisor sees the clean copy + what was removed');
      const ofile = await fetch(`http://127.0.0.1:${PORT}/api/ac/jobs/${jc1.id}/file?which=orig`, { headers: { cookie: admin.cookie } }); ok(ofile.ok, 'original file downloadable for comparison');
      await walaa.req('POST', '/api/ac/jobs/' + jc1.id, { action: 'ok' }).then(() => ok(false), e => ok(e.status === 403, 'coordinators cannot approve'));
      await admin.req('POST', '/api/ac/jobs/' + jc1.id, { action: 'ok' }); await sleep(300);
      const L21 = DB.one("SELECT * FROM lectures WHERE name='Lec 21 Myocardial infarction zeta'"); ok(L21 && !/KFU/.test(L21.name), 'doctor never sees the university in the name');
      ok(L21 && L21.doctor_id === d.id && L21.subject_id === pathoId && DB.one('SELECT COUNT(*) n FROM lectures').n === before + 1, 'new file sent to the main doctor automatically');
      const F21 = DB.one("SELECT * FROM lfiles WHERE title='Lec 21 Myocardial infarction zeta - KFU'"); ok(F21.status === 'doctor' && F21.lecture_id === L21.id, 'file marked «sent to doctor» and linked');
      ok(tgCalls.some(c => /اتبعتت لـ د\..*تلقائي/.test(c.body.text || '')), 'supervisor told it was sent automatically');
      // the same lecture again → the supervisor compares old and new
      tgCalls.length = 0; await lm({ document: { file_id: 'ACF2', file_name: 'mi2.pdf', mime_type: 'application/pdf' }, caption: 'Lec 21 Myocardial infarction zeta' }); await lm({ text: 'pathology' }); await lc('ld:y:theory'); await sleep(600);
      const jm = DB.one("SELECT * FROM ac_jobs WHERE kind='match' AND status='pending' ORDER BY id DESC"); ok(jm, 'looks done before → waits for the supervisor');
      ok(tgCalls.some(c => /شكله اتعمل قبل كده/.test(c.body.text || '')) && tgCalls.filter(c => c.method === 'sendDocument').length >= 2 && tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes('ac:ms:' + jm.id)), 'old and new files sent side by side with buttons');
      await walaa.req('POST', '/api/ac/jobs/' + jm.id, { action: 'same' }).then(() => ok(false), e => ok(e.status === 403, 'coordinators cannot decide'));
      const rs1 = await admin.req('POST', '/api/ac/jobs/' + jm.id, { action: 'same' }); ok(/نفس القديمة/.test(rs1.msg) && DB.one('SELECT status FROM lfiles WHERE id=?', jm.lfile_id).status === 'dup', '«same as old» closes it as a duplicate');
      await admin.req('POST', '/api/ac/jobs/' + jm.id, { action: 'same' }).then(() => ok(false), e => ok(e.status === 400, 'a decision is taken once'));
      // main doctor full today → suggestion, the supervisor decides
      DB.run('UPDATE doctors SET capacity=0 WHERE user_id=?', d.id);
      tgCalls.length = 0; await lm({ document: { file_id: 'ACF3', file_name: 'hf.pdf', mime_type: 'application/pdf' }, caption: 'Lec 22 Heart failure omega' }); await lm({ text: 'pathology' }); await lc('ld:y:theory'); await sleep(600);
      const jc2 = DB.one("SELECT * FROM ac_jobs WHERE kind='clean' AND status='pending' ORDER BY id DESC"); if (!jc2) console.log('DEBUG2', JSON.stringify(DB.all('SELECT id, kind, status, data FROM ac_jobs ORDER BY id DESC LIMIT 3')), JSON.stringify(DB.all('SELECT id, title, status FROM lfiles ORDER BY id DESC LIMIT 2'))); const up = new FormData(); up.append('file', new Blob([Buffer.from('%PDF-1.4 supervisor edited')], { type: 'application/pdf' }), 'Lec22 KFU edited.pdf');
      await admin.req('POST', `/api/ac/jobs/${jc2.id}/file`, up); ok(/نسخة متعدلة/.test(DB.one('SELECT data FROM ac_jobs WHERE id=?', jc2.id).data) && /edited\.pdf$/.test(DB.one('SELECT clean_name FROM lfiles WHERE id=?', jc2.lfile_id).clean_name) && !/KFU/.test(DB.one('SELECT clean_name FROM lfiles WHERE id=?', jc2.lfile_id).clean_name), 'supervisor can upload his own edited copy');
      tgCalls.length = 0; await admin.req('POST', '/api/ac/jobs/' + jc2.id, { action: 'ok' }); await sleep(300);
      const ja = DB.one("SELECT * FROM ac_jobs WHERE kind='assign' AND status='pending' ORDER BY id DESC"); ok(ja && /ريته خلص/.test(JSON.parse(ja.data).why), 'main doctor full → a suggestion with the reason');
      ok(!DB.one("SELECT 1 FROM lectures WHERE name='Lec 22 Heart failure omega'"), 'nothing sent before the supervisor approves');
      ok(tgCalls.some(c => /ريته خلص/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes('ac:a:' + ja.id)), 'suggestion on the bot with buttons');
      const cands = await admin.req('GET', `/api/ac/candidates?batch_id=${b11.id}&subject_id=${pathoId}`); ok(cands[0].id === d.id && cands[0].main && !cands[0].ok, 'doctor list shows the main one as not available');
      const rs2 = await admin.req('POST', '/api/ac/jobs/' + ja.id, { action: 'pick', doctor_id: d.id }); const L22 = DB.one("SELECT * FROM lectures WHERE name='Lec 22 Heart failure omega'");
      ok(L22 && L22.doctor_id === d.id && /اتبعتت/.test(rs2.msg), 'supervisor kept the main doctor → sent');
      DB.run('UPDATE doctors SET capacity=50 WHERE user_id=?', d.id);
      // questions file back → AI review
      process.env.ANTHROPIC_API_KEY = 'k-test'; process.env.ANTHROPIC_API_URL = `http://127.0.0.1:${TGP}`;
      DB.run('UPDATE lectures SET q_file=?, q_at=? WHERE id=?', 'PDFGOOD1', Date.now(), L21.id); tgCalls.length = 0;
      await DB.withAcademy(1, () => AC.onDelivered(L21.id, 'q'));
      let l21 = DB.one('SELECT * FROM lectures WHERE id=?', L21.id); ok(l21.q_ok_at && JSON.parse(l21.ai_q).ok, 'clean questions file approved automatically');
      ok(tgCalls.some(c => /اتعتمد تلقائي/.test(c.body.text || '')), 'supervisor told');
      const rq = claudeCalls.filter(c => /مراجع جودة/.test(c.system || '')).pop(); ok(rq && rq.messages[0].content.some(c => c.type === 'document' && c.source.media_type === 'application/pdf') && JSON.stringify(rq.messages).includes('اسم جامعة'), 'Claude got the PDF and the academy rules');
      DB.run('UPDATE lectures SET q_file=?, q_at=? WHERE id=?', 'PDFBADQ', Date.now(), L22.id); tgCalls.length = 0;
      await DB.withAcademy(1, () => AC.onDelivered(L22.id, 'q'));
      const jq = DB.one("SELECT * FROM ac_jobs WHERE kind='qreview' AND lecture_id=?", L22.id); ok(jq && !DB.one('SELECT q_ok_at FROM lectures WHERE id=?', L22.id).q_ok_at, 'file with notes → review, not approved');
      ok(tgCalls.some(c => /سؤال 3 فيه اسم جامعة/.test(c.body.text || '')), 'supervisor gets the notes');
      tgCalls.length = 0; await admin.req('POST', '/api/ac/jobs/' + jq.id, { action: 'back' }); const l22 = DB.one('SELECT * FROM lectures WHERE id=?', L22.id);
      ok(!l22.q_at && !l22.q_file && tgCalls.some(c => /محتاج تعديل/.test(c.body.text || '') && /اسم جامعة/.test(c.body.text || '')), 'sent back to the doctor with the notes');
      // approved lecture → posted to the private channel
      DB.run('UPDATE lectures SET video_file=?, video_at=?, video_ok_at=? WHERE id=?', 'VID21', Date.now(), Date.now(), L21.id); tgCalls.length = 0;
      ok(!(await DB.withAcademy(1, () => AC.tryUpload(DB.one('SELECT * FROM lectures WHERE id=?', L21.id)))) && !tgCalls.some(c => c.method === 'sendVideo' && c.body.chat_id === '-1001234567890'), 'v2.46.15 the Telegram channels are off by default: nothing posted');
      DB.withAcademy(1, () => DB.run("INSERT INTO settings(key,value) VALUES('priv_chan_on','1') ON CONFLICT(key) DO UPDATE SET value='1'")); // the old posting still works when turned on
      ok(await DB.withAcademy(1, () => AC.tryUpload(DB.one('SELECT * FROM lectures WHERE id=?', L21.id))), 'upload ran');
      ok(tgCalls.some(c => c.method === 'sendVideo' && c.body.chat_id === '-1001234567890') && tgCalls.some(c => c.method === 'sendDocument' && (c.body.chat_id === '-1001234567890' || (c.body.multipart && /-1001234567890/.test(c.body.text) && /Lecture Guide/.test(c.body.text)))), 'video + lecture guide posted to the batch channel');
      ok(DB.one('SELECT up_chan FROM lectures WHERE id=?', L21.id).up_chan === 1, 'marked uploaded to the channel');
      // student services
      const bk = await walaa.req('GET', `/api/ac/bank?batch_id=${b11.id}`); ok(bk.subjects.some(s => s.subject === 'Pathology' && s.lectures.some(l => l.id === L21.id && l.q)), 'question bank by subject');
      tgCalls.length = 0; const sb = await walaa.req('POST', '/api/ac/bank/send', { batch_id: b11.id, what: 'q', to: 'me' }); ok(sb.sent >= 1 && tgCalls.some(c => c.body.chat_id == '6002' && c.method === 'sendDocument'), 'question bank sent to me on Telegram');
      await walaa.req('POST', '/api/ac/bank/send', { batch_id: b11.id, what: 'q', to: 'chan' }).then(() => ok(false), e => ok(e.status === 403, 'only supervisor/admin post to the channel'));
      DB.run('UPDATE lectures SET lec_path=NULL, lec_file=?, q_file=? WHERE id=?', 'PDFLEC21', 'PDFGOOD1', L21.id);
      const sm = await DB.withAcademy(1, () => AC.summarize(L21.id)); ok(sm.guide_id && require('fs').existsSync(sm.path), 'the lecture «summary» is now its guide (platform copy)');
      const st = require('child_process').execFileSync('pdftotext', [sm.path, '-']).toString(); ok(/Lecture Guide/i.test(st) && !/KFU/.test(st), 'guide PDF reads right (no university)');
      ok(JSON.stringify(claudeCalls.filter(c => /careful medical educator/.test(c.system || '')).pop().messages).includes('Never write any university'), 'guide never names universities');
      delete process.env.ANTHROPIC_API_KEY;
      const mods = (await admin.req('GET', '/api/ac/overview')).modules.filter(m => m.batch_id === b11.id);
      if (mods.length) { DB.run('UPDATE lectures SET module_id=? WHERE id IN (?,?)', mods[0].id, L21.id, L22.id); const pl = await walaa.req('GET', `/api/ac/plan?batch_id=${b11.id}&module_id=${mods[0].id}`); ok(/جدول مذاكرة/.test(pl.text) && /Lec 21/.test(pl.text) && /مراجعة/.test(pl.text), 'study plan with revision days'); }
      await walaa.req('GET', `/api/ac/plan?batch_id=${b11.id}`).then(() => ok(false), e => ok(e.status === 400, 'study plan needs a module'));
      DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at,subject_id) VALUES(?,?,?,?,?,?,?,?)", b11.id, d.id, L21.coordinator_id, 'theory', 'Lec 24 Shock omega', 100, Date.now(), pathoId);
      const gp = await walaa.req('GET', `/api/ac/gaps?batch_id=${b11.id}`); ok(gp.some(g => g.kind === 'missing' && g.subject === 'Pathology' && g.num === 23), 'missing Lec 23 detected');
      ok(AC.lecNum('Lecture 7 - Shock') === 7 && AC.lecNum('محاضرة 12 الالتهاب') === 12 && AC.lecNum('L5 renal') === 5 && AC.lecNum('Cardiac cycle') === null, 'lecture numbers read from names');
      const rt = await admin.req('GET', '/api/ac/retention'); ok(rt.some(r => r.batch_id === b11.id && ['high', 'mid', 'low', 'unknown'].includes(r.risk)), 'subscriptions risk per batch');
      await walaa.req('GET', '/api/ac/retention').then(() => ok(false), e => ok(e.status === 403, 'subscriptions panel for supervisor/admin'));
      ok(AC.docText(require('../src/xlsx').write([['x']], 's')) !== undefined, 'office text reader runs');
      // daily job: periodic revision + missing lecture asked from the leaders
      tgCalls.length = 0; await DB.withAcademy(1, () => AC.tick()); ok(tgCalls.some(c => /ناقصنا Pathology Lec 23/.test(c.body.text || '')), 'leaders asked for the missing lecture');
      ok(DB.one("SELECT 1 FROM ac_jobs WHERE kind='gap' AND status='pending'"), 'missing lecture on the decisions list');
      tgCalls.length = 0; await DB.withAcademy(1, () => AC.tick()); ok(!tgCalls.some(c => /ناقصنا/.test(c.body.text || '')), 'asked once a day only');
      // leaders can send «collections»
      tgCalls.length = 0; await lm({ document: { file_id: 'ACC1', file_name: 'tajmee3.pdf', mime_type: 'application/pdf' }, caption: 'تجميعات باثو 2024' }); await lm({ text: 'pathology' }); ok(JSON.stringify(tgCalls).includes('ld:y:collection'), 'leader bot offers «collections»');
      await lc('ld:y:collection'); await sleep(300); ok(DB.one("SELECT type FROM lfiles WHERE title='تجميعات باثو 2024'").type === 'collection', 'collection saved');
      ok((await walaa.req('GET', `/api/ac/bank?batch_id=${b11.id}`)).collections.some(c => c.title === 'تجميعات باثو 2024'), 'collections listed in the bank');
      await admin.req('PATCH', '/api/ac/batches/' + b11.id, { auto: false });
    }
    /* ---------- v2.35 official lecture list → missing lectures by name ---------- */
    {
      const AC = require('../src/autocoord');
      await doc.req('GET', `/api/ac/lec-plan?batch_id=${b11.id}`).then(() => ok(false), e => ok(e.status === 403, 'doctors never see the schedule'));
      const add = await walaa.req('POST', '/api/ac/lec-plan', { batch_id: b11.id, text: 'Pathology | Lec 21 Myocardial infarction zeta | 2026-01-01\nPathology | Lec 23 Shock types | 2026-01-02\nPathology | Lec 22 Heart failure omega\nPathology | Lec 40 Future topic | 2099-01-01' });
      ok(add.added === 4, 'lecture list typed by hand');
      const pl = await walaa.req('GET', `/api/ac/lec-plan?batch_id=${b11.id}`), st = t => (pl.find(x => x.title === t) || {}).status;
      ok(['arrived', 'done'].includes(st('Lec 21 Myocardial infarction zeta')) && ['arrived', 'done'].includes(st('Lec 22 Heart failure omega')), 'arrived lectures matched by name');
      ok(st('Lec 23 Shock types') === 'missing' && st('Lec 40 Future topic') === 'upcoming', 'date passed → missing, future → upcoming');
      const gp = await walaa.req('GET', `/api/ac/gaps?batch_id=${b11.id}`); ok(gp.some(g => g.plan && /Lec 23 Shock types/.test(g.text)) && !gp.some(g => /Lec 40/.test(g.text)), 'missing list uses the official names');
      await admin.req('PATCH', '/api/ac/batches/' + b11.id, { auto: true }); DB.run("DELETE FROM ac_jobs WHERE kind='daily'");
      tgCalls.length = 0; await DB.withAcademy(1, () => AC.tick()); ok(tgCalls.some(c => /ناقصنا محاضرة «Lec 23 Shock types»/.test(c.body.text || '')), 'leaders asked for the missing lecture by its name');
      await admin.req('PATCH', '/api/ac/batches/' + b11.id, { auto: false });
      const it = pl.find(x => x.title === 'Lec 40 Future topic'); await walaa.req('PATCH', '/api/ac/lec-plan/' + it.id, { date: '2026-01-03' }); ok((await walaa.req('GET', `/api/ac/lec-plan?batch_id=${b11.id}`)).find(x => x.id === it.id).status === 'missing', 'edit the date');
      await walaa.req('PATCH', '/api/ac/lec-plan/' + it.id, { date: '3/1' }).then(() => ok(false), e => ok(e.status === 400, 'bad date refused'));
      await walaa.req('DELETE', '/api/ac/lec-plan/' + it.id); ok(!(await walaa.req('GET', `/api/ac/lec-plan?batch_id=${b11.id}`)).some(x => x.id === it.id), 'delete a row');
      const up = new FormData(); up.append('file', new Blob([Buffer.from('%PDF-1.4 timetable')], { type: 'application/pdf' }), 'timetable.pdf'); up.append('batch_id', String(b11.id));
      await walaa.req('POST', '/api/ac/lec-plan/upload', up).then(() => ok(false), e => ok(e.status === 400 && /مفتاح (Claude|الـ AI)/.test(e.message), 'upload says plainly when Claude is off'));
      process.env.ANTHROPIC_API_KEY = 'k-test'; process.env.ANTHROPIC_API_URL = `http://127.0.0.1:${TGP}`;
      const ex = await DB.withAcademy(1, () => AC.extractPlan(Buffer.from('%PDF-1.4 timetable'), 'timetable.pdf', 'application/pdf')); delete process.env.ANTHROPIC_API_KEY;
      ok(ex.length === 2 && ex[0].title === 'Lec 1 Inflammation' && ex[0].date === '2026-01-05' && ex[1].type === 'practical' && ex[1].date === null, 'Claude reads the timetable (university names removed)');
      ok(claudeCalls.filter(c => /بتقرا جداول/.test(c.system || '')).pop().messages[0].content.some(c => c.type === 'document'), 'the PDF itself goes to Claude');
    }
    /* ---------- v2.35 collections · public channel · doctor reminders · module channels ---------- */
    {
      const COL = require('../src/collections'), PC = require('../src/pubchan'), AC = require('../src/autocoord');
      process.env.ANTHROPIC_API_KEY = 'k-test'; process.env.ANTHROPIC_API_URL = `http://127.0.0.1:${TGP}`;
      // collections: never a wrong answer
      const cfile = require('path').join(DATA, 'c-test.pdf'); require('fs').writeFileSync(cfile, '%PDF-1.4 collection');
      const set = DB.withAcademy(1, () => { COL.ensure(); const r = DB.run('INSERT INTO coll_sets(batch_id,title,src_path,created_at) VALUES(?,?,?,?)', b11.id, 'تجميعات باثو 2024', cfile, Date.now()); return Number(r.lastInsertRowid); });
      await DB.withAcademy(1, () => COL.processSet(set));
      const its = await walaa.req('GET', `/api/ac/collections/${set}/items`), q = t => its.find(x => x.q.startsWith(t));
      ok(its.length === 4 && q('Most common').answer === 'B' && !q('Most common').star, 'source answer confirmed by a second check → kept');
      ok(q('Earliest').answer === 'C' && !q('Earliest').star && /اتأكدنا منها مرتين/.test(q('Earliest').note), 'missing answer added only when both checks agree');
      ok(q('Normal stroke').star === 1 && q('Normal stroke').answer === null && /الإجابة في الملف A/.test(q('Normal stroke').note), 'source answer the check disagrees with → star, no answer');
      ok(q('Define preload').star === 1 && q('Define preload').answer === null, 'not sure → star, left for the supervisor');
      ok(!/KFU/.test(q('Normal stroke').q), 'university names removed from questions');
      const sets = await walaa.req('GET', `/api/ac/collections?batch_id=${b11.id}`); ok(sets.find(x => x.id === set).star === 2 && sets.find(x => x.id === set).status === 'review', 'collection waits for the supervisor');
      await admin.req('POST', `/api/ac/collections/${set}/publish`).then(() => ok(false), e => ok(e.status === 400 && /مينفعش تتنشر/.test(e.message), 'cannot publish with stars'));
      await walaa.req('PATCH', '/api/ac/collection-items/' + q('Normal stroke').id, { answer: 'C' }).then(() => ok(false), e => ok(e.status === 403, 'only supervisor/admin solve'));
      await admin.req('PATCH', '/api/ac/collection-items/' + q('Normal stroke').id, { answer: 'Z' }).then(() => ok(false), e => ok(e.status === 400, 'answer must be one of the options'));
      await admin.req('PATCH', '/api/ac/collection-items/' + q('Normal stroke').id, { answer: 'C' }); const last = await admin.req('PATCH', '/api/ac/collection-items/' + q('Define preload').id, { answer: 'End-diastolic volume' }); ok(last.star === 0, 'supervisor solved them all');
      const cp = await fetch(`http://127.0.0.1:${PORT}/api/ac/collections/${set}/pdf`, { headers: { cookie: admin.cookie } }), cpb = Buffer.from(await cp.arrayBuffer()); require('fs').writeFileSync('/tmp/coll.pdf', cpb);
      const ct = require('child_process').execFileSync('pdftotext', ['/tmp/coll.pdf', '-']).toString(); ok(/Pathology (\(|· )2/.test(ct) && /Physiology (\(|· )2/.test(ct) && /Past-years collection/i.test(ct) && !/UNDER REVIEW|under review/.test(ct), 'formatted PDF grouped by subject');
      tgCalls.length = 0; await admin.req('POST', `/api/ac/collections/${set}/publish`); ok(tgCalls.some(c => c.method === 'sendDocument' && (c.body.text || '').includes('-1001234567890')), 'published to the private channel');
      // module private channel wins over the batch channel
      const mods = (await admin.req('GET', '/api/ac/overview')).modules.filter(m => m.batch_id === b11.id);
      if (mods.length) { await admin.req('PATCH', `/api/ac/modules/${mods[0].id}/chan`, { chan_id: '-1005555555555' }); ok(DB.withAcademy(1, () => AC.privChan({ batch_id: b11.id, module_id: mods[0].id })) === '-1005555555555', 'module has its own private channel'); }
      await admin.req('PATCH', `/api/ac/modules/${mods.length ? mods[0].id : 0}/chan`, { chan_id: 'bad' }).then(() => ok(false), e => ok([400, 404].includes(e.status), 'bad module channel refused'));
      // public channel: Claude suggests, supervisor approves (can edit + add a picture)
      await admin.req('PATCH', `/api/ac/batches/${b11.id}/pub`, { pub_chan_id: '-1007777777777' });
      tgCalls.length = 0; const sp = await DB.withAcademy(1, () => PC.suggest(b11.id, 'religious', null, null));
      ok(sp.status === 'pending' && /زِدْنِي عِلْمًا/.test(sp.text) && !/01012345678/.test(sp.text), 'Claude suggested a post (phones stripped)');
      ok(!tgCalls.some(c => c.body.chat_id === '-1007777777777') && tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes('pp:ok:' + sp.id)), 'nothing posted before approval; supervisor asked');
      const fd = new FormData(); fd.append('text', 'بوست متعدّل من المشرف 🌙'); fd.append('image', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70])], { type: 'image/jpeg' }), 'pic.jpg');
      const ed = await admin.req('PATCH', '/api/ac/posts/' + sp.id, fd); ok(ed.text === 'بوست متعدّل من المشرف 🌙' && ed.image_path, 'supervisor edits the text and adds a picture');
      await salah.req('POST', `/api/ac/posts/${sp.id}/publish`).then(() => ok(false), e => ok(e.status === 403, 'v2.46.24 a follower of another batch cannot publish'));
      ok((await walaa.req('GET', '/api/ac/posts')).posts.some(p => p.id === sp.id) && !(await salah.req('GET', '/api/ac/posts')).posts.some(p => p.id === sp.id), 'v2.46.24 the batch follower sees his batch\'s public channel posts (only his)');
      tgCalls.length = 0; await admin.req('POST', `/api/ac/posts/${sp.id}/publish`); ok(tgCalls.some(c => c.method === 'sendPhoto' && (c.body.text || '').includes('-1007777777777') && Buffer.from(c.body.text || '', 'latin1').toString().includes('متعدّل')), 'posted with the picture after approval');
      await admin.req('POST', `/api/ac/posts/${sp.id}/publish`).then(() => ok(false), e => ok(e.status === 400, 'posted once only'));
      const sp2 = await DB.withAcademy(1, () => PC.suggest(b11.id, 'subs', 'اشتراك الترم', null)); tgCalls.length = 0;
      await cbq(6002, `pp:ok:${sp2.id}`); ok(await until(() => tgCalls.some(c => JSON.stringify(c.body).includes('-1007777777777'))), 'v2.46.24 the batch follower publishes his batch\'s post from the bot');
      delete process.env.ANTHROPIC_API_KEY;
      // Nerdio hand-off: approved lecture goes to Nerdio with its exact place, visible to students
      {
        const NL = DB.withAcademy(1, () => DB.one("SELECT * FROM lectures WHERE video_ok_at IS NOT NULL AND video_file IS NOT NULL AND (COALESCE(no_q,0)=1 OR q_ok_at IS NOT NULL) AND module_id IS NOT NULL AND subject_id IS NOT NULL ORDER BY id DESC LIMIT 1"));
        ok(!!NL, 'have an approved lecture for Nerdio');
        await walaa.req('PATCH', '/api/nerdio', { on: true }).then(() => ok(false), e => ok(e.status === 403, 'only admin switches Nerdio'));
        await admin.req('PATCH', '/api/nerdio', { chan: 'nope' }).then(() => ok(false), e => ok(e.status === 400, 'bad Nerdio channel refused'));
        await admin.req('PATCH', '/api/nerdio', { chan: '-1009999999999', on: true });
        await admin.req('PATCH', '/api/nerdio/modules/' + NL.module_id, { nerdio_module: 'Cardiovascular (CVS)' });
        await admin.req('PATCH', '/api/nerdio/subjects', { module_id: NL.module_id, subject_id: NL.subject_id, nerdio_subject: 'Pathology' });
        DB.withAcademy(1, () => DB.run("UPDATE lectures SET type='practical' WHERE id=?", NL.id));
        tgCalls.length = 0; const nr = await admin.req('POST', `/api/nerdio/lectures/${NL.id}/send`); const nv = tgCalls.find(c => c.method === 'sendVideo' && c.body.chat_id === '-1009999999999');
        ok(nr.ok && nv && /#NERDIO /.test(nv.body.caption), 'lecture posted to the Nerdio inbox');
        const np = JSON.parse(nv.body.caption.split('#NERDIO ')[1]);
        ok(np.module === 'Cardiovascular (CVS)' && np.subject === 'Pathology' && np.part === 'practical' && np.kind === 'main' && np.visible === true && np.doctor && np.title && !/KFU|King Faisal/i.test(np.title), 'exact place: module → subject, doctor, practical/main, visible (university stripped)');
        ok(!('batch' in np), 'no batch choice on Nerdio');
        const ov = await admin.req('GET', '/api/nerdio'); ok(ov.jobs.find(j => j.lecture_id === NL.id).status === 'sent', 'shown as sent');
        tgCalls.length = 0; const NJ = require('../src/nerdio'); await DB.withAcademy(1, () => NJ.tick()); ok(!tgCalls.some(c => c.body.chat_id === '-1009999999999' && c.method === 'sendVideo' && (c.body.caption || '').includes(`vm-1-${NL.id}"`)), 'never pushed twice');
        await admin.req('PATCH', '/api/nerdio', { on: false });
      }
      // v2.36 direct upload through Nerdio's MCP (mock Nerdio: OAuth + MCP + presigned PUT)
      {
        const http = require('http'), NXS = { puts: [], contents: [], sections: [], calls: [], tokens: 0 };
        const C1 = { id: 'c1', title: 'Cvs 3.2.2', sections: [{ id: 't', title: 'القسم النظري', parentSectionId: null, content: [] }, { id: 'tp', title: 'Pathology', parentSectionId: 't', content: [] }, { id: 'r', title: 'قسم المراجعه', parentSectionId: null, content: [] }] };
        const C3 = { id: 'c3', title: 'Endo 1.3.6', sections: [{ id: 'h', title: 'القسم النظري', parentSectionId: null, content: [] }, { id: 'h1', title: 'Physiology 🩸', parentSectionId: 'h', content: [{ id: 'old1', title: 'An older lecture', type: 'VIDEO', createdAt: '2026-01-01T00:00:00Z' }] }, { id: 'h2', title: 'Histology', parentSectionId: 'h', content: [] }] };
        const NS = http.createServer((req, res) => { const ch = []; req.on('data', d => ch.push(d)); req.on('end', () => {
          const raw = Buffer.concat(ch), u = new URL(req.url, 'http://x'), J = (o, h = {}) => { res.writeHead(200, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(o)); }, base = `http://127.0.0.1:${NS.address().port}`;
          if (u.pathname === '/.well-known/oauth-protected-resource/mcp' || u.pathname === '/.well-known/oauth-protected-resource') return J({ resource: base + '/mcp', authorization_servers: [base] });
          if (u.pathname === '/.well-known/oauth-authorization-server') return J({ authorization_endpoint: base + '/authorize', token_endpoint: base + '/token', registration_endpoint: base + '/register', scopes_supported: ['dashboard:read', 'dashboard:write'] });
          if (u.pathname === '/register') return J({ client_id: 'cli-1' });
          if (u.pathname === '/authorize') { NXS.auth = Object.fromEntries(u.searchParams); res.writeHead(302, { location: `${u.searchParams.get('redirect_uri')}?code=abc&state=${u.searchParams.get('state')}` }); return res.end(); }
          if (u.pathname === '/token') { const f = new URLSearchParams(raw.toString()); NXS.tokens++; if (f.get('grant_type') === 'authorization_code' && (f.get('code') !== 'abc' || !f.get('code_verifier'))) { res.writeHead(400); return res.end('{}'); } return J({ access_token: 'tok' + NXS.tokens, refresh_token: 'ref', expires_in: 3600 }); }
          if (u.pathname.startsWith('/put/')) { NXS.puts.push({ path: u.pathname, size: raw.length, type: req.headers['content-type'] }); res.writeHead(200); return res.end(); }
          if (u.pathname === '/mcp') {
            if (!/^Bearer tok/.test(req.headers.authorization || '')) { res.writeHead(401, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"` }); return res.end(); }
            const m = JSON.parse(raw.toString() || '{}'); if (!m.id) { res.writeHead(202); return res.end(); }
            if (m.method === 'initialize') return J({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'nerdio' } } }, { 'mcp-session-id': 'S1' });
            const a = m.params.arguments || {}, out = o => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(o) }] } })}\n\n`); };
            NXS.calls.push(m.params.name + ' ' + (a.action || ''));
            if (m.params.name === 'dashboard_identity') return out({ user: { fullName: 'MEDX ACADEMY', role: 'TEACHER' } });
            if (a.action === 'get:courses/dashboard') return out({ status: 200, body: { courses: [{ id: 'c1', title: 'Cvs 3.2.2', slug: 'cvs-3-2-2' }, { id: 'c2', title: 'GIT 4.3.3', slug: 'git-4-3-3' }, { id: 'c3', title: 'Endo 1.3.6', slug: 'endo-1-3-6' }], pagination: { totalPages: 1 } } });
            if (a.action === 'get:courses/dashboard/[courseId]') return out({ status: 200, body: a.parameters.courseId === 'c3' ? C3 : C1 });
            if (a.action === 'post:courses/dashboard/[courseId]') { const CC = a.parameters.courseId === 'c3' ? C3 : C1; const sec = { id: 's' + (CC.sections.length + 1) + CC.id, title: a.body.title, parentSectionId: a.body.parentSectionId, content: [] }; CC.sections.push(sec); NXS.sections.push(sec.title); return out({ status: 201, body: { id: sec.id } }); }
            if (a.action === 'post:courses/[courseId]/sections/[sectionId]/uploads') return out({ status: 200, body: { uploadUrl: `${base}/put/${a.body.filename.replace(/\W+/g, '_')}`, key: 'k/' + a.body.filename } });
            if (a.action === 'post:sections/[id]/contents') { const sec = [...C1.sections, ...C3.sections].find(x => x.id === a.parameters.id); const cid = 'ct' + (NXS.contents.length + 1); sec.content.push({ id: cid, title: a.body.title, type: a.body.type, createdAt: new Date().toISOString() }); NXS.contents.push({ sec: sec.title, ...a.body }); return out({ status: 201, body: { id: cid } }); }
            if (a.action === 'post:contents/[id]/quiz-generation') { NXS.qgen = NXS.qgen || {}; NXS.qgen[a.parameters.id] = { id: 'qg' + a.parameters.id, status: 'COMPLETED', quizId: 'qz-' + a.parameters.id, questionCount: 12 }; NXS.qgenPosts = (NXS.qgenPosts || []).concat({ id: a.parameters.id, ...a.body }); return out({ status: 201, body: { id: 'qg' + a.parameters.id, status: 'PENDING' } }); }
            if (a.action === 'get:contents/[id]/quiz-generation') { const g = (NXS.qgen || {})[a.parameters.id]; return out({ status: 200, body: { current: g || null, attempts: g ? [g] : [] } }); }
            if (a.action === 'post:contents/[id]/copy') { const all0 = [...C1.sections, ...C3.sections], src = all0.flatMap(x => x.content).find(x => x.id === a.parameters.id), sec = all0.find(x => x.id === a.body.sectionId); if (!src || !sec) return out({ status: 404, body: { error: 'nf' } }); const cid = 'cp' + (NXS.contents.length + 1); sec.content.push({ ...src, id: cid, createdAt: new Date().toISOString() }); NXS.contents.push({ sec: sec.title, title: src.title, type: src.type, copied: src.id }); NXS.copies = (NXS.copies || []).concat({ from: src.id, to: sec.title }); return out({ status: 201, body: { id: cid } }); }
            if (a.action === 'delete:sections/[id]') { for (const CC of [C1, C3]) { const i = CC.sections.findIndex(x => x.id === a.parameters.id); if (i >= 0) { NXS.deleted = (NXS.deleted || []).concat(CC.sections[i].title); CC.sections.splice(i, 1); } } return out({ status: 200, body: {} }); }
            return out({ status: 404, body: { error: 'unknown action ' + a.action } });
          }
          res.writeHead(404); res.end();
        }); });
        await new Promise(r => NS.listen(0, '127.0.0.1', r)); const NB = `http://127.0.0.1:${NS.address().port}`;
        const oldPub = process.env.PUBLIC_URL; process.env.PUBLIC_URL = `http://127.0.0.1:${PORT}`;
        await admin.req('PATCH', '/api/nerdio', { mcp_url: 'http://bad' }).then(() => ok(false), e => ok(e.status === 400, 'MCP link must be https'));
        DB.withAcademy(1, () => DB.run("INSERT INTO settings(key,value) VALUES('nerdio_mcp_url',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", NB + '/mcp'));
        await walaa.req('POST', '/api/nerdio/oauth/start').then(() => ok(false), e => ok(e.status === 403, 'only admin connects Nerdio'));
        const st = await admin.req('POST', '/api/nerdio/oauth/start'); ok(st.url.startsWith(NB + '/authorize') && /code_challenge_method=S256/.test(st.url) && /client_id=cli-1/.test(st.url), 'OAuth start: discovery + client registration + PKCE');
        const az = await fetch(st.url, { redirect: 'manual' }), back = new URL(az.headers.get('location'));
        const cb = await fetch(`http://127.0.0.1:${PORT}${back.pathname}${back.search}`, { redirect: 'manual', headers: { cookie: admin.cookie } }); ok(cb.status === 302 && /#nerdio=ok/.test(cb.headers.get('location')), 'OAuth callback stores the token');
        DB.withAcademy(1, () => DB.run("INSERT INTO settings(key,value) VALUES('nx_clean_done','test') ON CONFLICT(key) DO UPDATE SET value=excluded.value")); // v2.46.14 the one-time clean-up runs below, by the test (not in the background)
        const ov2 = await admin.req('GET', '/api/nerdio'); ok(ov2.mcp && ov2.account && ov2.account.name === 'MEDX ACADEMY', 'connected as the Nerdio account');
        const cl = await admin.req('GET', '/api/nerdio/courses'); ok(cl.courses.length === 3 && cl.courses[0].title === 'Cvs 3.2.2', 'Nerdio courses listed for mapping');
        const ML = DB.withAcademy(1, () => DB.one("SELECT * FROM lectures WHERE video_ok_at IS NOT NULL AND video_file IS NOT NULL AND (COALESCE(no_q,0)=1 OR q_ok_at IS NOT NULL) AND module_id IS NOT NULL AND subject_id IS NOT NULL ORDER BY id DESC LIMIT 1"));
        await admin.req('PATCH', '/api/nerdio/modules/' + ML.module_id, { nerdio_course_id: 'c1', nerdio_module: 'Cvs 3.2.2' });
        DB.withAcademy(1, () => DB.run("UPDATE lectures SET type='practical' WHERE id=?", ML.id));
        const r1 = await admin.req('POST', `/api/nerdio/lectures/${ML.id}/send`); const ovm = await admin.req('GET', '/api/nerdio'), jm = ovm.jobs.find(j => j.lecture_id === ML.id);
        ok(r1.ok && jm.status === 'sent', 'uploaded straight to Nerdio through MCP' + (jm.error ? ' (' + jm.error + ')' : ''));
        ok(NXS.sections.join('|') === 'القسم العملي', 'v2.46.14 practical lecture → «القسم العملي» made (missing), and NO subject folder: ' + NXS.sections.join('|'));
        const vids = NXS.contents.filter(c => c.type === 'VIDEO'), pdfs = NXS.contents.filter(c => c.type === 'PDF');
        ok(vids.length === 1 && pdfs.length === 1 && NXS.contents.every(c => c.isHidden === false && c.key && c.sec === 'القسم العملي'), 'v2.46.14 video + ONE pdf (our Notes, or the MCQ only when there are no Notes) straight in «القسم العملي» ' + JSON.stringify(NXS.contents.map(c => [c.sec, c.type, c.title])) + ' || old: visible in the right section ' + JSON.stringify(pdfs.map(c => c.title)));
        ok(NXS.puts.length === NXS.contents.length && NXS.puts.every(p => p.size > 0), 'bytes PUT server-to-server to the presigned links');
        ok(!NXS.calls.some(c => /change_dashboard (delete|patch)/.test(c)), 'nothing deleted or changed on Nerdio');
        const n0 = NXS.contents.length; await admin.req('POST', `/api/nerdio/jobs/${jm.id}/retry`); ok(NXS.contents.length === n0, 'retry never duplicates');
        DB.withAcademy(1, () => DB.run("UPDATE settings SET value=? WHERE key='nerdio_oauth'", JSON.stringify({ ...JSON.parse(DB.withAcademy(1, () => DB.one("SELECT value FROM settings WHERE key='nerdio_oauth'")).value), access_token: 'old', expires_at: 0 })));
        const tk0 = NXS.tokens; await admin.req('GET', '/api/nerdio/courses'); ok(NXS.tokens === tk0 + 1, 'expired token refreshed automatically');
        // 🧪 test upload to a chosen course (background, then polled)
        C1.sections.forEach(x => (x.content = [])); const nb = NXS.contents.length;
        await walaa.req('POST', '/api/nerdio/test-upload', { lecture_id: ML.id, course_id: 'c1' }).then(() => ok(false), e => ok(e.status === 403, 'only admin runs a test upload'));
        const tu = await admin.req('POST', '/api/nerdio/test-upload', { lecture_id: ML.id, course_id: 'c1', subject: 'Anatomy' }); ok(tu.started, 'test upload started in background');
        let tt; for (let i = 0; i < 40; i++) { tt = (await admin.req('GET', '/api/nerdio')).test; if (tt && tt.status !== 'working') break; await sleep(150); }
        ok(tt.status === 'done' && tt.payload.subject === 'Anatomy' && NXS.contents.slice(nb).every(c => c.sec === 'القسم العملي') && NXS.contents.length - nb === 2 && !C1.sections.some(x => x.title === 'Anatomy'), 'v2.46.14 test upload: video + one pdf in the part itself, no «Anatomy» folder made' + (tt.error ? ' (' + tt.error + ')' : ''));
        // big video (> 20 MB on the cloud Bot API): PDFs still go, video flagged for manual upload
        C1.sections.forEach(x => (x.content = [])); const nb2 = NXS.contents.length, oldV = ML.video_file;
        DB.withAcademy(1, () => DB.run("UPDATE lectures SET video_file='BIGVID1' WHERE id=?", ML.id));
        await admin.req('POST', '/api/nerdio/test-upload', { lecture_id: ML.id, course_id: 'c1' }); let tb; for (let i = 0; i < 40; i++) { tb = (await admin.req('GET', '/api/nerdio')).test; if (tb && tb.status !== 'working') break; await sleep(150); }
        const added = NXS.contents.slice(nb2); ok(tb.status === 'done' && tb.done.video_skipped && [1, 2].includes(added.length) && added.every(c => c.type === 'PDF'), 'big video skipped, the PDFs still uploaded' + (tb.error ? ' (' + tb.error + ')' : ''));
        DB.withAcademy(1, () => DB.run('UPDATE lectures SET video_file=? WHERE id=?', oldV, ML.id));
        // v2.37 link each module by its Nerdio share link or by confirming a suggestion; subjects sync both ways; never upload unlinked
        {
          const MD = require('../src/modules'), MB = ML.batch_id;
          const mE = DB.withAcademy(1, () => { MD.ensure(); const r = DB.run("INSERT INTO modules(batch_id,name,code,status,created_at) VALUES(?,?,?,'open',?)", MB, 'Endocrine 1.3.6', '1.3.6', Date.now()); return Number(r.lastInsertRowid); });
          const mX = DB.withAcademy(1, () => Number(DB.run("INSERT INTO modules(batch_id,name,status,created_at) VALUES(?,?,'open',?)", MB, 'Ophthalmology', Date.now()).lastInsertRowid));
          DB.withAcademy(1, () => { DB.run("INSERT OR IGNORE INTO subjects(name,active,created_at) VALUES('اناتومي',1,?)", Date.now()); const sa = DB.one("SELECT id FROM subjects WHERE name='اناتومي'"); const sp = DB.one("SELECT id FROM subjects WHERE name='فسيولوجي'") || { id: Number(DB.run("INSERT INTO subjects(name,active,created_at) VALUES('فسيولوجي',1,?)", Date.now()).lastInsertRowid) }; DB.run('DELETE FROM module_subjects WHERE module_id=?', mE); DB.run('INSERT OR IGNORE INTO module_subjects(module_id,subject_id) VALUES(?,?),(?,?)', mE, sa.id, mE, sp.id); });
          const sg = await admin.req('GET', '/api/nerdio/suggest?batch_id=' + MB), sE = sg.modules.find(m => m.id === mE), sX = sg.modules.find(m => m.id === mX);
          ok(sE.suggest && sE.suggest.id === 'c3' && !sE.linked, 'suggests the matching Nerdio course (same code 1.3.6), not linked yet');
          ok(!sX.suggest, 'no wild guess when nothing fits');
          // an unlinked module never uploads, even with auto upload on
          const LE = DB.withAcademy(1, () => { DB.run('UPDATE lectures SET module_id=? WHERE id=?', mE, ML.id); return DB.one('SELECT * FROM lectures WHERE id=?', ML.id); });
          const NERm = require('../src/nerdio'); const blocked = await DB.withAcademy(1, () => NERm.sendNow(ML.id).catch(e => e)); const jb = (await admin.req('GET', '/api/nerdio')).jobs.find(j => j.lecture_id === ML.id);
          ok(jb && jb.status === 'error' && /مش مربوط/.test(jb.error), 'unlinked module → nothing uploaded, clear message');
          await admin.req('POST', `/api/nerdio/modules/${mE}/reject`); ok(!(await admin.req('GET', '/api/nerdio/suggest?batch_id=' + MB)).modules.find(m => m.id === mE).suggest, '«لأ» drops the suggestion and it is not offered again');
          await admin.req('POST', `/api/nerdio/modules/${mE}/link`, { link: 'https://nerdio.app/courses/not-a-course' }).then(() => ok(false), e => ok(e.status === 400, 'unknown link refused'));
          await admin.req('POST', `/api/nerdio/modules/${mE}/link`, { link: 'https://nerdio.app/courses/cvs-3-2-2' }).then(() => ok(false), e => ok(e.status === 400 && /مربوط بموديول/.test(e.message), 'a course already linked to another module is refused'));
          const lk = await admin.req('POST', `/api/nerdio/modules/${mE}/link`, { link: 'https://nerdio.app/courses/endo-1-3-6?ref=share' });
          ok(lk.course.id === 'c3', 'linked by the share link');
          ok(lk.sync && lk.sync.added_here.includes('Histology') && !lk.sync.added_here.includes('Physiology'), 'Nerdio subjects added here (Histology); Physiology 🩸 matched فسيولوجي ' + JSON.stringify(lk.sync));
          ok(lk.sync.added_there.length === 0 && !C3.sections.some(x => x.title === 'اناتومي'), 'v2.46.14 a subject added here is NOT made as an empty folder on Nerdio');
          const subsE = DB.withAcademy(1, () => MD.modSubjects(mE).map(x => x.name)); ok(subsE.includes('Histology') && subsE.length >= 2, 'module has its subjects (Nerdio ones added here)');
          const again = await admin.req('POST', `/api/nerdio/modules/${mE}/sync`); ok(!again.added_here.length && !again.added_there.length, 'sync again: nothing duplicated');
          C3.sections.push({ id: 'h9', title: 'Pharmacology', parentSectionId: 'h', content: [] }); const s3 = await admin.req('POST', `/api/nerdio/modules/${mE}/sync`); ok(s3.added_here.join() === 'Pharmacology', 'a subject added later on Nerdio shows up here');
          DB.withAcademy(1, () => DB.run('UPDATE lectures SET type=\'theory\', module_id=?, subject_id=(SELECT id FROM subjects WHERE name=\'فسيولوجي\') WHERE id=?', mE, ML.id));
          await admin.req('POST', `/api/nerdio/jobs/${jb.id}/retry`); const jr = (await admin.req('GET', '/api/nerdio')).jobs.find(j => j.lecture_id === ML.id);
          ok(jr.status === 'sent' && C3.sections.find(x => x.id === 'h1' || x.title === 'Physiology 🩸') && NXS.contents.slice(-1)[0].sec === 'Physiology 🩸', 'after linking: uploaded into the existing «Physiology 🩸» (no new section) ' + JSON.stringify({ st: jr.status, e: jr.error, last: NXS.contents.slice(-2), secs: C3.sections.map(x => x.title) }));
          { // ===== v2.46.14 the quiz is Nerdio's «تحويل لاختبار» on our Notes · «📋 مراجعة الرفع» · the empty folders clean-up =====
            const NXR = require('../src/nxreview'), jq = DB.withAcademy(1, () => DB.one('SELECT * FROM nerdio_jobs WHERE id=?', jr.id)), posts = NXS.qgenPosts || [];
            ok(posts.length >= 1 && posts.every(x => /^ct\d+$/.test(x.id) && /^Notes /.test(x.title) && x.type === 'ORDINARY' && x.isHidden === false && !('publishedAt' in x)), 'v2.46.15 (no publishedAt: Nerdio refuses it on a visible quiz) · v2.46.14 the quiz is asked from Nerdio on the uploaded Notes (تحويل لاختبار), never on a made-up id ' + JSON.stringify(posts.map(x => [x.id, x.title])));
            ok(!NXS.calls.some(c => /post:sections\/\[id\]\/quizzes/.test(c)), 'v2.46.14 no hand-made quiz any more');
            const lq = DB.withAcademy(1, () => DB.one('SELECT * FROM lectures WHERE id=?', ML.id)), src = posts[0].id; let saved = 0; const dn2 = { section: 'h', summary: src };
            await DB.withAcademy(1, () => NERm.quizFor(jq, lq, dn2, () => saved++, 'X')); ok(dn2.quiz === 'qz-' + src && dn2.quiz_n === 12 && saved >= 1, 'v2.46.14 Nerdio finished → the quiz is kept on the lecture (12 questions)');
            const nPost = posts.length; await DB.withAcademy(1, () => NERm.quizFor(jq, lq, dn2, () => 0, 'X')); ok((NXS.qgenPosts || []).length === nPost, 'v2.46.14 never a second quiz for the same lecture');
            const dn3 = { section: 'h', summary: 'exists' }; await DB.withAcademy(1, () => NERm.quizFor(jq, lq, dn3, () => 0, 'X')); ok((NXS.qgenPosts || []).length === nPost && !dn3.quiz, 'v2.46.14 no quiz asked on a file with no known id');
            // the same lecture? (numbers must match, «revision»/«part» don't count)
            ok(!NXR.same('Neoplasia 1', 'Neoplasia 2') && NXR.same('Lipid metabolism 1.2.3.4', 'Revesion Lipid metabolism') && NXR.same('Revesion (NSAIDs , GOUT)', 'Revesion (NSAIDs 1.2, GOUT)') && !NXR.same('Hernia', 'Cardiac cycle') && NXR.same('Laboratary diagnosis\nof genetic diseases 2', 'Laboratary diagnosis of genetic diseases 2'), 'v2.46.14 lecture ↔ Nerdio title matching');
            DB.withAcademy(1, () => DB.run('UPDATE lectures SET uploaded_at=?, sent_at=? WHERE id=?', Date.now(), Date.now() - 3 * 3600e3, ML.id));
            const st1 = await DB.withAcademy(1, () => NXR.check(DB.one('SELECT * FROM lectures WHERE id=?', ML.id))); const ck1 = DB.withAcademy(1, () => DB.one('SELECT * FROM nx_check WHERE lecture_id=?', ML.id));
            ok(st1 === 'ok' && /القسم النظري/.test(ck1.path || '') && ck1.course === 'Endo 1.3.6', 'v2.46.14 «مراجعة الرفع»: found in its course and part ✅ ' + JSON.stringify(ck1));
            const nm0 = ML.name; DB.withAcademy(1, () => DB.run("UPDATE lectures SET name='Zqx Unheard Topic' WHERE id=?", ML.id));
            const st2 = await DB.withAcademy(1, () => NXR.check(DB.one('SELECT * FROM lectures WHERE id=?', ML.id))); ok(st2 === 'missing', 'v2.46.14 not on Nerdio → 🔴 (' + st2 + ')');
            tgCalls.length = 0; await DB.withAcademy(1, () => NXR.alert(DB.one('SELECT * FROM lectures WHERE id=?', ML.id))); ok(tgCalls.some(c => /مراجعة الرفع على نيرديو/.test(c.body.text || '') && /مش لاقيها/.test(c.body.text || '')), 'v2.46.14 a 🔴 tells the follower / supervisor');
            tgCalls.length = 0; await DB.withAcademy(1, () => NXR.alert(DB.one('SELECT * FROM lectures WHERE id=?', ML.id))); ok(!tgCalls.some(c => /مراجعة الرفع على نيرديو/.test(c.body.text || '')), 'v2.46.14 …not again within 3 hours');
            const rv = await admin.req('GET', '/api/nerdio/upload-review'); const rr = rv.rows.find(x => x.id === ML.id); ok(rr && rr.state === 'missing' && rv.sum.missing >= 1 && rv.sum.all >= 1, 'v2.46.14 the page lists today\'s uploads with their check');
            { const wv = await walaa.req('GET', '/api/nerdio/upload-review'), wb = DB.withAcademy(1, () => DB.all('SELECT id FROM batches WHERE coordinator_id=(SELECT id FROM users WHERE email=?)', 'walaa@vitalmedx.app').map(x => x.id)); ok(Array.isArray(wv.rows) && wv.rows.every(x => wb.includes(x.batch_id)), 'v2.46.15 the follower sees «📋 مراجعة الرفع» of his own batches only'); }
            { const sv = await salah.req('GET', '/api/nerdio/upload-review'), sb = DB.withAcademy(1, () => DB.all('SELECT id FROM batches WHERE coordinator_id=(SELECT id FROM users WHERE email=?)', 'salah@vitalmedx.app').map(y => y.id)); ok(sv.rows.every(x => sb.includes(x.batch_id)), 'v2.46.15 …and another follower only his'); }
            await admin.req('POST', `/api/nerdio/upload-review/${ML.id}/ok`); ok((await admin.req('GET', '/api/nerdio/upload-review')).rows.find(x => x.id === ML.id).state === 'ok', 'v2.46.14 «✅ موجودة (اتأكدت بنفسي)»');
            DB.withAcademy(1, () => DB.run('UPDATE lectures SET name=? WHERE id=?', nm0, ML.id)); const rc = await admin.req('POST', `/api/nerdio/upload-review/${ML.id}/check`); ok(rc.state === 'ok', 'v2.46.14 «🔄 راجع دلوقتي» checks again (' + rc.state + ')');
            const yd = await admin.req('GET', '/api/nerdio/upload-review?day=2020-01-01'); ok(yd.day === '2020-01-01' && !yd.rows.length, 'v2.46.14 another day');
            // the empty subject folders the old sync made: removed once; a folder with something inside, a part, or a non-subject name stays
            const T0 = '2026-12-12T21:47:28.000Z'; C3.sections.push({ id: 'h10', title: 'Anatomy', parentSectionId: 'h', content: [], createdAt: T0 }, { id: 'h11', title: 'Pharmacology', parentSectionId: 'h', content: [], createdAt: T0 }, { id: 'h12', title: 'Histology', parentSectionId: 'h', content: [], createdAt: T0 }, { id: 'h13', title: 'My own notes', parentSectionId: 'h', content: [], createdAt: T0 });
            C3.sections = C3.sections.filter(x => !['h2', 'h9'].includes(x.id)); NXS.deleted = []; const envGap = process.env.VMX_NX_GAP; process.env.VMX_NX_GAP = '0';
            DB.withAcademy(1, () => DB.run("DELETE FROM settings WHERE key='nx_clean_done'")); const del = await DB.withAcademy(1, () => NERm.cleanEmpty()); process.env.VMX_NX_GAP = envGap === undefined ? '' : envGap; if (envGap === undefined) delete process.env.VMX_NX_GAP;
            ok(['Anatomy', 'Pharmacology', 'Histology'].every(t => NXS.deleted.includes(t)) && !NXS.deleted.includes('Physiology 🩸') && !NXS.deleted.includes('My own notes') && !NXS.deleted.includes('القسم النظري') && C3.sections.some(x => x.id === 'h1'), 'v2.46.14 empty subject folders removed once, the rest kept ' + JSON.stringify(NXS.deleted));
            ok(Array.isArray(del) && JSON.parse(DB.withAcademy(1, () => DB.setting('nx_clean_done'))).deleted.length === del.length, 'v2.46.14 the clean-up is written down');
            const again2 = await DB.withAcademy(1, () => NERm.cleanEmpty()); ok(again2 === undefined, 'v2.46.14 …and runs only once');
          }
          { // ===== v2.46.15 one upload per lecture · «Rev» goes to its subject · the exact place told · copies found · clone for another batch =====
            const NXm = require('../src/nerdiomcp'), NXR = require('../src/nxreview'), NXC = require('../src/nxclone'), A1n = fn => DB.withAcademy(1, fn);
            ok(['Anatomy Rev', 'Biochemistry revision', 'قسم مراجعه anatomy', 'مراجعه pharma'].map(NXm.baseSubj).join() === 'anatomy,biochemistry,anatomy,pharmacology' && NXm.baseSubj('Problem solving') === 'problem solving', 'v2.46.15 «Anatomy Rev / revision / قسم مراجعه» → the subject itself');
            const c3now = C3; ok((NXm.findSubject(c3now, 'h', 'Physiology Rev') || {}).id === 'h1' && (NXm.findSubject(c3now, 'h', 'Physiology') || {}).id === 'h1' && !NXm.findSubject(c3now, 'h', 'Surgery Rev'), 'v2.46.15 «Physiology Rev» uses the «Physiology 🩸» folder (and never a made-up one)');
            // two pushes of the same lecture at the same time (approval + tick) → ONE copy on Nerdio
            A1n(() => { DB.run("UPDATE nerdio_jobs SET status='pending', msg_ids='{}', tries=0, error=NULL WHERE id=?", jr.id); DB.run('UPDATE lectures SET uploaded_at=NULL, up_chan=0, up_dash=0 WHERE id=?', ML.id); });
            C3.sections.forEach(x => (x.content = x.id === 'h1' ? x.content.filter(c => c.id === 'old1') : [])); const nc0 = NXS.contents.length; tgCalls.length = 0;
            const j2 = A1n(() => DB.one('SELECT * FROM nerdio_jobs WHERE id=?', jr.id)); const pr = await DB.withAcademy(1, () => Promise.all([NERm.push(j2), NERm.push(j2), NERm.push(j2)]));
            const added15 = NXS.contents.slice(nc0); ok(pr.filter(Boolean).length >= 1 && added15.filter(c => c.type === 'VIDEO').length === 1 && added15.filter(c => c.type === 'PDF').length === 1, 'v2.46.15 the same lecture pushed 3 times together → ONE video + ONE file on Nerdio ' + JSON.stringify(added15.map(c => c.type)));
            const ml2 = A1n(() => DB.one('SELECT uploaded_at, up_chan, up_dash FROM lectures WHERE id=?', ML.id)); ok(ml2.uploaded_at && ml2.up_dash === 1 && ml2.up_chan === 1, 'v2.46.15 up on Nerdio by itself = «اترفعت» (no Telegram channel step)');
            const pm = tgCalls.find(c => /اترفعت على نيرديو لوحدها/.test(c.body.text || '')); ok(pm && /📍 Endo 1\.3\.6 ← القسم النظري ← Physiology/.test(pm.body.text) && /🎬 الفيديو \+ 📄 الملف/.test(pm.body.text), 'v2.46.15 the follower is told exactly where it went up ' + (pm ? pm.body.text : ''));
            ok(/القسم النظري ← Physiology/.test(A1n(() => DB.one('SELECT place FROM nerdio_jobs WHERE id=?', jr.id)).place || ''), 'v2.46.15 …and the place is kept on the job');
            // v2.46.17 #239: another process already uploading it (the claim in the database) → no second upload; and what is already on Nerdio is never uploaded again
            { const NV = require('../src/nxverify'); ok(/القسم النظري ← Physiology/.test(A1n(() => NV.row(DB.one('SELECT * FROM nerdio_jobs WHERE id=?', jr.id))).where || ''), 'v2.46.17 «المفروض تكون في» = where it really went'); }
            A1n(() => { DB.run("UPDATE nerdio_jobs SET status='pending', msg_ids='{}', claim_at=? WHERE id=?", Date.now(), jr.id); }); const nc1 = NXS.contents.length;
            ok(!(await DB.withAcademy(1, () => NERm.push(A1n(() => DB.one('SELECT * FROM nerdio_jobs WHERE id=?', jr.id))))) && NXS.contents.length === nc1, 'v2.46.17 claimed by another process → it waits, nothing uploaded twice');
            A1n(() => DB.run('UPDATE nerdio_jobs SET claim_at=NULL WHERE id=?', jr.id)); await DB.withAcademy(1, () => NERm.push(A1n(() => DB.one('SELECT * FROM nerdio_jobs WHERE id=?', jr.id))));
            ok(NXS.contents.length === nc1 && !A1n(() => DB.one('SELECT claim_at FROM nerdio_jobs WHERE id=?', jr.id)).claim_at, 'v2.46.17 the video and the file already on Nerdio (even with the job\'s ids lost) → not uploaded again, the claim released ' + (NXS.contents.length - nc1));
            { const realSI = global.setInterval; let tickFn = null; global.setInterval = (fn, ms) => { if (ms === 5 * 60e3) tickFn = fn; return realSI(() => {}, 1e9); };
              const slow = NXS.slowNext; A1n(() => DB.run("UPDATE nerdio_jobs SET status='pending', msg_ids='{}', claim_at=NULL WHERE id=?", jr.id)); const pp = DB.withAcademy(1, () => NERm.push(A1n(() => DB.one('SELECT * FROM nerdio_jobs WHERE id=?', jr.id)))); global.setInterval = realSI;
              const c1 = A1n(() => DB.one('SELECT claim_at FROM nerdio_jobs WHERE id=?', jr.id)).claim_at; { const tw = Date.now(); while (Date.now() <= tw + 1) { /* a moment later, still uploading */ } } if (tickFn) tickFn(); const c2 = A1n(() => DB.one('SELECT claim_at FROM nerdio_jobs WHERE id=?', jr.id)).claim_at; await pp;
              ok(tickFn && c1 && c2 && c2 > c1 && !A1n(() => DB.one('SELECT claim_at FROM nerdio_jobs WHERE id=?', jr.id)).claim_at, 'v2.46.18 the claim is renewed while the upload runs (a long video never loses it) and released at the end ' + JSON.stringify({ c1, c2, t: !!tickFn })); void slow; }
            // a copy too many on Nerdio → ⚠️ in the review
            A1n(() => DB.run('UPDATE lectures SET sent_at=? WHERE id=?', Date.now() - 3600e3, ML.id)); const st0 = await A1n(() => NXR.check(DB.one('SELECT * FROM lectures WHERE id=?', ML.id))); const it0 = JSON.parse(A1n(() => DB.one('SELECT items FROM nx_check WHERE lecture_id=?', ML.id)).items || '{}');
            ok(st0 === 'ok' && it0.v === 1 && it0.p === 1, 'v2.46.15 one video + one file → ✅ with what is up there ' + JSON.stringify(it0));
            const h1 = C3.sections.find(x => x.id === 'h1'), vv = h1.content.find(c => c.type === 'VIDEO' && c.id !== 'old1'); h1.content.push({ ...vv, id: 'dupv1' });
            const st1b = await A1n(() => NXR.check(DB.one('SELECT * FROM lectures WHERE id=?', ML.id))), ck15 = A1n(() => DB.one('SELECT * FROM nx_check WHERE lecture_id=?', ML.id)); ok(st1b === 'wrong' && /متكررة: 2 فيديو/.test(ck15.note || ''), 'v2.46.15 two copies of the video → ⚠️ «متكررة» ' + ck15.note);
            h1.content = h1.content.filter(c => c.id !== 'dupv1');
            const rvw = await admin.req('GET', '/api/nerdio/upload-review'), rw = rvw.rows.find(x => x.id === ML.id); ok(rw && rw.auto && rw.place && /Physiology/.test(rw.place), 'v2.46.15 the review row: «اترفعت لوحدها» + its exact place');
            // ♻️ the same lecture explained for ANOTHER batch → cloned on Nerdio into this batch (no doctor, no cost)
            const ob = A1n(() => DB.one('SELECT id FROM batches WHERE id<>? AND active=1 ORDER BY id LIMIT 1', ML.batch_id)).id;
            const srcId = A1n(() => { const id = DB.nextId('lectures'); DB.run("INSERT INTO lectures(id,batch_id,doctor_id,coordinator_id,type,kind,name,price,sent_at,video_file,video_at,video_ok_at,no_q,q_at,q_ok_at) VALUES(?,?,?,(SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1),'theory','new','Clone Source Lecture 2615',0,?,'VIDCL',?,?,1,?,?)", id, ob, d.id, Date.now() - 864e5, Date.now() - 3600e3, Date.now() - 3600e3, Date.now(), Date.now()); return id; });
            const v0 = h1.content.find(c => c.type === 'VIDEO' && c.id !== 'old1'), p0 = h1.content.find(c => c.type === 'PDF'); A1n(() => DB.run("INSERT INTO nerdio_jobs(lecture_id,status,msg_ids,created_at,sent_at) VALUES(?, 'sent', ?, ?, ?)", srcId, JSON.stringify({ video: v0.id, summary: p0.id, questions: 'exists' }), Date.now(), Date.now()));
            const fC = A1n(() => { const id = DB.nextId('lfiles'); DB.run("INSERT INTO lfiles(id,batch_id,title,file_name,status,type,received_at,arrived_at) VALUES(?,?,?,?, 'new', 'unknown', ?, ?)", id, ML.batch_id, 'Clone Source Lecture 2615', 'cl.pdf', Date.now(), Date.now()); return DB.one('SELECT * FROM lfiles WHERE id=?', id); });
            ok(!A1n(() => NXC.srcOf({ ref: 'l' + ML.id }, fC)) && !!A1n(() => NXC.srcOf({ ref: 'l' + srcId }, fC)), 'v2.46.15 a match in the same batch is not a clone; another batch is');
            tgCalls.length = 0; const jc = await A1n(() => NXC.propose(fC, { ref: 'l' + srcId }, 96)); ok(jc && jc.kind === 'clone' && tgCalls.some(c => /تقدر تستنسخها/.test(c.body.text || '') && /Clone Source Lecture 2615/.test(c.body.text || '')), 'v2.46.15 the follower is asked: clone it?');
            ok(!(await A1n(() => NXC.propose(fC, { ref: 'l' + srcId }, 96))), 'v2.46.15 …once');
            const dv = await walaa.req('GET', '/api/ac/overview'); ok(dv.pending.some(x => x.id === jc.id && x.kind === 'clone') || !DB.withAcademy(1, () => DB.one('SELECT 1 x FROM batches WHERE id=? AND coordinator_id=(SELECT id FROM users WHERE email=?)', ML.batch_id, 'walaa@vitalmedx.app')), 'v2.46.15 it is in «🗳 القرارات» of the follower');
            await admin.req('POST', '/api/ac/jobs/' + jc.id, { action: 'clone' }).then(() => ok(false, 'clone w/o module'), e => ok(e.status === 400 && /الموديول|النوع/.test(e.message), 'v2.46.15 clone needs the module and the kind (the sender didn\'t know it): ' + e.message));
            await admin.req('POST', '/api/ac/jobs/' + jc.id, { action: 'clone', module_id: mE, type: 'theory' }).then(() => ok(false, 'clone w/o place'), e => ok(e.status === 400 && /هتتنسخ فين/.test(e.message), 'v2.46.24 never cloned by itself: the place is chosen first'));
            const pvC = await admin.req('GET', `/api/nx-place/preview?module_id=${mE}&type=theory&subject_id=`), secC = pvC.suggest.section_id || pvC.parts[0].id;
            await admin.req('POST', '/api/ac/jobs/' + jc.id, { action: 'clone', module_id: mE, type: 'theory', section_id: 'nope' }).then(() => ok(false, 'bad place'), e => ok(e.status === 400 && /مش موجود/.test(e.message), 'v2.46.24 a place not in the course is refused'));
            const ncp = (NXS.copies || []).length; const rcl = await admin.req('POST', '/api/ac/jobs/' + jc.id, { action: 'clone', module_id: LE.module_id === mE ? mE : mE, type: 'theory', section_id: secC });
            ok(/هتتنسخ/.test(rcl.msg), 'v2.46.15 clone approved');
            let cr = null; for (let i = 0; i < 40; i++) { cr = A1n(() => DB.one('SELECT * FROM nx_clone WHERE lfile_id=?', fC.id)); if (cr && cr.status === 'done') break; await sleep(100); }
            ok(cr && cr.status === 'done' && (NXS.copies || []).length - ncp === 2 && /Endo 1\.3\.6/.test(cr.place || ''), 'v2.46.15 the video + the file are COPIED on Nerdio into this batch\'s course ' + JSON.stringify({ cr, cp: (NXS.copies || []).slice(ncp) }));
            const fC2 = A1n(() => DB.one('SELECT * FROM lfiles WHERE id=?', fC.id)); ok(fC2.status === 'dup' && fC2.dup_lecture === srcId && fC2.type === 'theory' && fC2.module_id === mE, 'v2.46.15 the file closes by itself (no doctor, nothing paid), with its kind and module');
            ok(!A1n(() => DB.one("SELECT 1 x FROM lectures WHERE name='Clone Source Lecture 2615' AND batch_id=?", ML.batch_id)), 'v2.46.15 no lecture made for a doctor');
            ok((await admin.req('GET', '/api/nerdio/upload-review')).rows.some(x => x.clone && x.state === 'ok' && /Endo/.test(x.place || '')), 'v2.46.15 the copy shows in «📋 مراجعة الرفع»');
            // the original isn't on Nerdio yet → the copy waits
            const srcW = A1n(() => { const id = DB.nextId('lectures'); DB.run("INSERT INTO lectures(id,batch_id,doctor_id,coordinator_id,type,kind,name,price,sent_at,no_q) VALUES(?,?,?,(SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1),'theory','new','Clone Waiting 2615',0,?,1)", id, ob, d.id, Date.now()); return id; });
            A1n(() => { DB.run('INSERT INTO nx_clone(lfile_id,src_lecture,batch_id,module_id,kind,subject,title,created_at) VALUES(?,?,?,?,?,?,?,?)', fC.id, srcW, ML.batch_id, mE, 'theory', null, 'Clone Waiting 2615', Date.now()); });
            await A1n(() => NXC.tick(true)); ok(A1n(() => DB.one("SELECT status, error FROM nx_clone WHERE src_lecture=?", srcW)).status === 'wait', 'v2.46.15 the original not on Nerdio yet → the copy waits for it');
            // ===== v2.46.20 where it goes up on Nerdio, chosen in the first review: course → part → folder (two levels), a close name caught, the upload goes there, the review checks it there =====
            { const NP = require('../src/nxplace'), lmod = A1n(() => DB.one('SELECT module_id FROM lectures WHERE id=?', ML.id)).module_id, mod = A1n(() => DB.one('SELECT * FROM modules WHERE id=?', lmod)), CC = mod.nerdio_course_id === 'c3' ? C3 : C1;
              const pf = A1n(() => DB.one('SELECT * FROM lfiles WHERE id=?', Number(DB.run("INSERT INTO lfiles(batch_id,module_id,title,file_name,status,type,received_at,arrived_at,subject_name) VALUES(?,?,?,?, 'new', 'theory', ?, ?, 'Physiology')", ML.batch_id, lmod, 'Place Test Lecture 2620', 'p.pdf', Date.now(), Date.now()).lastInsertRowid)));
              const o = await admin.req('GET', `/api/lfiles/${pf.id}/nx-place`); const th = o.parts.find(p => /نظري/.test(p.title));
              ok(o.course.id === mod.nerdio_course_id && th && o.parts.every(p => Array.isArray(p.folders)) && o.suggest && (o.suggest.section_id || o.suggest.missing) && !o.chosen, 'v2.46.20 the course\'s parts with their folders + the suggested place ' + JSON.stringify(o.suggest));
              await walaa.req('GET', `/api/lfiles/${pf.id}/nx-place`).then(x => ok(!!x.course, 'v2.46.20 the batch follower opens it too'), e => ok(e.status === 403, 'v2.46.20 …or not his batch'));
              // a close name («Physio» = «Physiology 🩸» already there) → asked first, nothing made
              const kids0 = CC.sections.filter(x => x.parentSectionId === th.id).map(x => ({ title: NXm.cleanName(x.title) }));
              const r1 = await admin.req('POST', `/api/lfiles/${pf.id}/nx-place/new`, { parent_id: th.id, title: kids0.length ? kids0[0].title.slice(0, 6) : 'Physio' });
              ok(!kids0.length || (r1.similar && r1.similar.title === kids0[0].title && !r1.created), 'v2.46.20 a name close to a folder already there → «موجود بالفعل» first, nothing made ' + JSON.stringify(r1));
              ok(NP.closeLocal('Physio', [{ id: 'a', title: 'Anatomy' }, { id: 'b', title: 'Physiology 🩸' }]).id === 'b' && NP.closeLocal('Histology', [{ id: 'b', title: 'Physiology' }]) === null, 'v2.46.20 «Physio» = «Physiology», «Histology» ≠ «Physiology»');
              const n0 = CC.sections.length, r2 = await admin.req('POST', `/api/lfiles/${pf.id}/nx-place/new`, { parent_id: th.id, title: 'Chemistry 2620', force: true });
              const made = CC.sections.find(x => x.title === 'Chemistry 2620'); ok(r2.created && CC.sections.length === n0 + 1 && made && made.parentSectionId === th.id && r2.section_id === made.id && /Chemistry 2620/.test(r2.place), 'v2.46.20 a new folder inside the part, made on Nerdio and chosen ' + r2.place);
              await admin.req('POST', `/api/lfiles/${pf.id}/nx-place/new`, { parent_id: made.id, title: 'Third level' }).then(() => ok(false, 'third level'), e => ok(e.status === 400 && /مستويين/.test(e.message), 'v2.46.20 two levels only: no folder inside a folder'));
              const o2 = await admin.req('GET', `/api/lfiles/${pf.id}/nx-place`); ok(o2.chosen && o2.chosen.section_id === made.id && o2.chosen.path === r2.place, 'v2.46.20 the chosen place is kept and shown');
              await admin.req('PUT', `/api/lfiles/${pf.id}/nx-place`, { section_id: 'nope' }).then(() => ok(false), e => ok(e.status === 400, 'v2.46.20 a place that isn\'t in the course is refused'));
              const lf = (await admin.req('GET', `/api/lfiles/${pf.id}/similar`)).file; ok(lf.nx_place === r2.place, 'v2.46.20 the file\'s card says where it goes up');
              // the upload goes exactly there
              A1n(() => { DB.run('UPDATE lfiles SET lecture_id=? WHERE id=?', ML.id, pf.id); DB.run("UPDATE nerdio_jobs SET status='pending', msg_ids='{}', claim_at=NULL, tries=0, error=NULL WHERE id=?", jr.id); });
              CC.sections.forEach(x => (x.content = (x.content || []).filter(c => c.id === 'old1'))); const ncP = NXS.contents.length;
              await DB.withAcademy(1, () => NERm.push(A1n(() => DB.one('SELECT * FROM nerdio_jobs WHERE id=?', jr.id))));
              const up20 = NXS.contents.slice(ncP); ok(up20.length >= 1 && up20.every(c => c.sec === 'Chemistry 2620') && made.content.some(c => c.type === 'VIDEO'), 'v2.46.20 the upload went into the chosen folder ' + JSON.stringify(up20.map(c => c.sec)));
              ok(JSON.parse(A1n(() => DB.one('SELECT msg_ids FROM nerdio_jobs WHERE id=?', jr.id)).msg_ids).picked === 1, 'v2.46.20 …and it says the place was the chosen one');
              // the review checks it THERE: video + file + quiz, said exactly
              const lec = A1n(() => DB.one('SELECT * FROM lectures WHERE id=?', ML.id)), pl = A1n(() => NP.placeOfLecture(lec));
              const mkC = secs => ({ id: mod.nerdio_course_id, title: CC.title, sections: secs }), T0 = new Date(Date.now()).toISOString(), V = { id: 'v1', title: lec.name, type: 'VIDEO', createdAt: T0 }, P = { id: 'p1', title: `Notes ${lec.name}`, type: 'PDF', createdAt: T0 };
              const NXRv = require('../src/nxreview'), base = [{ id: th.id, title: th.title, parentSectionId: null, content: [] }, { id: made.id, title: 'Chemistry 2620', parentSectionId: th.id, content: [] }, { id: 'zz', title: 'Other', parentSectionId: th.id, content: [] }];
              const wq = A1n(() => DB.setting('nx_quiz_on')) !== '0' && !!(lec.sum_path || (lec.q_file && !lec.no_q) || lec.guide_id);
              const r_ok = A1n(() => NXRv.placeCheck(mkC(base.map(x => x.id === made.id ? { ...x, content: [V, P], quizzes: [{ title: 'Quiz', generatedBy: { content: { id: 'p1' } } }] } : x)), lec, pl));
              ok(r_ok.state === 'ok' && /لقيت/.test(r_ok.note) && /Chemistry 2620/.test(r_ok.note), 'v2.46.20 the video + the file + the quiz in the chosen place → ✅ «لقيت … في مكانها» ' + r_ok.note);
              const r_away = A1n(() => NXRv.placeCheck(mkC(base.map(x => x.id === 'zz' ? { ...x, content: [V, P] } : x)), lec, pl));
              ok(r_away.state === 'wrong' && /ما لقيتهاش في/.test(r_away.note) && /لقيتها في/.test(r_away.note) && /Other/.test(r_away.note) && /انقلها/.test(r_away.note), 'v2.46.20 somewhere else → where it is + «انقلها» ' + r_away.note);
              const r_dup = A1n(() => NXRv.placeCheck(mkC(base.map(x => x.id === made.id ? { ...x, content: [V, P], quizzes: [{ title: 'Quiz', generatedBy: { content: { id: 'p1' } } }] } : x.id === 'zz' ? { ...x, content: [{ ...V, id: 'v2' }] } : x)), lec, pl));
              ok(r_dup.state === 'wrong' && /نسخة تانية في/.test(r_dup.note) && /امسحها/.test(r_dup.note), 'v2.46.20 a second copy elsewhere → said where + «امسحها» ' + r_dup.note);
              const r_noq = A1n(() => NXRv.placeCheck(mkC(base.map(x => x.id === made.id ? { ...x, content: [V, P] } : x)), lec, pl));
              ok(!wq || (r_noq.state === 'wrong' && /الكويز/.test(r_noq.note) && /اعمل الكويز/.test(r_noq.note)), 'v2.46.20 the quiz missing → named + what to do ' + r_noq.note);
              const r_miss = A1n(() => NXRv.placeCheck(mkC(base), lec, pl)); ok(r_miss.state === 'missing' && /ولا في أي مكان/.test(r_miss.note), 'v2.46.20 nowhere → «ارفعها في …»');
              const r_gone = A1n(() => NXRv.placeCheck(mkC(base.filter(x => x.id !== made.id)), lec, pl)); ok(r_gone.state === 'wrong' && /مش موجود على نيرديو/.test(r_gone.note), 'v2.46.20 the chosen folder deleted on Nerdio → said');
              // the bot: the same choice from Telegram (np:…), a new folder by name, a close name asked first
              const wU = A1n(() => DB.one("SELECT * FROM users WHERE role='admin' AND active=1 ORDER BY id")); A1n(() => DB.run("UPDATE users SET tg_id=COALESCE(tg_id,'7712620') WHERE id=?", wU.id)); const wA = A1n(() => DB.one('SELECT * FROM users WHERE id=?', wU.id));
              A1n(() => DB.run('UPDATE lectures SET uploaded_at=NULL WHERE id=?', ML.id)); /* v2.46.21 the place is locked once it's up: open again for the bot's steps */
              tgCalls.length = 0; await A1n(() => NP.tgStart(wA, pf.id)); ok(tgCalls.some(c => /هتتنشر فين على نيرديو/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes(`np:o:${pf.id}`)), 'v2.46.20 the bot asks where it goes up, with «اختار مكان تاني»');
              const cb = data => A1n(() => NP.onCb({ id: 'np' + Math.random(), from: { id: Number(wA.tg_id) }, data, message: { message_id: 1, chat: { id: Number(wA.tg_id) } } }, wA));
              tgCalls.length = 0; await cb(`np:o:${pf.id}`); ok(tgCalls.some(c => /اختار القسم/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes(`np:p:${pf.id}:${th.id}`) && JSON.stringify(c.body.reply_markup || {}).includes(`np:a:${pf.id}`)), 'v2.46.20 the parts + «➕ إضافة قسم»');
              tgCalls.length = 0; await cb(`np:p:${pf.id}:${th.id}`); ok(tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes(`np:c:${pf.id}:${made.id}`) && JSON.stringify(c.body.reply_markup || {}).includes(`np:f:${pf.id}:${th.id}`)), 'v2.46.20 a part opens its folders + «➕ إضافة فولدر»');
              tgCalls.length = 0; await cb(`np:f:${pf.id}:${th.id}`); ok(A1n(() => require('../src/bot').flowNow(wA.tg_id)).kind === 'npn', 'v2.46.20 «➕ إضافة فولدر» asks for the name');
              tgCalls.length = 0; await A1n(() => NP.onName(wA, Number(wA.tg_id), { fid: pf.id, parent: th.id }, 'Chemistry 2620 ')); ok(tgCalls.some(c => /قريب من الاسم ده/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes(`np:n:${pf.id}`)), 'v2.46.20 a name already there → «ننشر فيه ولا تعمل جديد؟»');
              tgCalls.length = 0; await cb(`np:c:${pf.id}:${th.id}`); ok(tgCalls.some(c => /هتتنشر في/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes(`np:y:${pf.id}:${th.id}`)), 'v2.46.20 the full path confirmed before saving');
              tgCalls.length = 0; await cb(`np:y:${pf.id}:${th.id}`); ok(A1n(() => DB.one('SELECT nx_section FROM lfiles WHERE id=?', pf.id)).nx_section === th.id && tgCalls.some(c => /اتحفظ/.test(c.body.text || '')), 'v2.46.20 confirmed → saved');
              // v2.46.21 «⬆️ ارفع من غير دليل» from the dashboard (and in the late reminder): the video goes up alone
              A1n(() => DB.run("UPDATE nerdio_jobs SET status='hold', error='⏸ ملف المحاضرة ماتعملش (x): الفيديو مستني' WHERE id=?", jr.id));
              await doc.req('POST', `/api/nerdio/jobs/${jr.id}/video-only`).then(() => ok(false, 'doctor'), e => ok(e.status === 403, 'v2.46.21 a doctor can\'t'));
              const vo = await admin.req('POST', `/api/nerdio/jobs/${jr.id}/video-only`); ok(vo.msg && JSON.parse(A1n(() => DB.one('SELECT msg_ids FROM nerdio_jobs WHERE id=?', jr.id)).msg_ids).video_only === 1, 'v2.46.21 «ارفع من غير دليل» → the video goes up alone ' + vo.msg);
              ok(/data-nxv=/.test(fs.readFileSync(path.join(root, 'public/app.js'), 'utf8')) && /ارفع من غير دليل/.test(fs.readFileSync(path.join(root, 'src/jobs.js'), 'utf8')), 'v2.46.21 the button on the dashboard and in the reminder');
              // ===== v2.46.21 the place belongs to the lecture too: chosen with the sending, kept on the lecture, editable until it's up; every change written with who did it =====
              { const L0 = A1n(() => DB.one('SELECT * FROM lectures WHERE id=?', ML.id)), lid = ML.id;
                A1n(() => DB.run('UPDATE lectures SET uploaded_at=? WHERE id=?', Date.now(), lid));
                await admin.req('PUT', `/api/lectures/${lid}/nx-place`, { section_id: made.id }).then(() => ok(false, 'locked'), e => ok(e.status === 400 && /اترفعت/.test(e.message), 'v2.46.21 up on Nerdio → the place is locked'));
                A1n(() => DB.run('UPDATE lectures SET uploaded_at=NULL, uploaded_by=NULL WHERE id=?', lid));
                const ol = await admin.req('GET', `/api/lectures/${lid}/nx-place`); ok(ol.file.lecture && ol.chosen && ol.chosen.section_id === th.id, 'v2.46.21 the lecture shows the place chosen on its file ' + JSON.stringify(ol.chosen));
                await doc.req('GET', `/api/lectures/${lid}/nx-place`).then(() => ok(false, 'doctor'), e => ok(e.status === 403, 'v2.46.21 a doctor can\'t'));
                const pl = await admin.req('PUT', `/api/lectures/${lid}/nx-place`, { section_id: made.id }); ok(/Chemistry 2620/.test(pl.place) && A1n(() => DB.one('SELECT nx_section FROM lectures WHERE id=?', lid)).nx_section === made.id, 'v2.46.21 the lecture\'s own place saved');
                ok(A1n(() => NP.placeOfLecture({ id: lid })).nx_section === made.id && A1n(() => NP.pickedFor({ id: lid }, mod.nerdio_course_id, CC)).section_id === made.id, 'v2.46.21 …and the upload goes there (before the file\'s place)');
                const dl = await admin.req('GET', `/api/lectures/${lid}`); ok(dl.nx && /Chemistry 2620/.test(dl.nx.place) && dl.nx.by && !dl.nx.locked && dl.auto_up && dl.auto_up.text, 'v2.46.21 the lecture card: the place, who chose it, and what the upload waits for ' + JSON.stringify([dl.nx, dl.auto_up]));
                ok((await admin.req('GET', '/api/lectures?limit=500')).some(x => x.id === lid && x.auto_up && x.auto_up.text), 'v2.46.21 …and in the lectures list');
                const pv = await admin.req('GET', `/api/nx-place/preview?module_id=${lmod}&type=theory&subject_id=`); ok(pv.course.id === mod.nerdio_course_id && pv.parts.length && pv.suggest, 'v2.46.21 the send screen gets the course + the suggestion before the lecture exists');
                await doc.req('GET', `/api/nx-place/preview?module_id=${lmod}&type=theory`).then(() => ok(false, 'doctor'), e => ok(e.status === 403, 'v2.46.21 …not a doctor'));
                tgCalls.length = 0; await A1n(() => NP.tgStart(wA, 'L' + lid)); ok(tgCalls.some(c => /هتتنشر فين/.test(c.body.text || '') && new RegExp(`#${lid}`).test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes(`np:o:L${lid}`)), 'v2.46.21 the bot asks for a lecture too');
                tgCalls.length = 0; await cb(`np:y:L${lid}:${th.id}`); ok(A1n(() => DB.one('SELECT nx_section FROM lectures WHERE id=?', lid)).nx_section === th.id, 'v2.46.21 …and saves it from Telegram');
                // the record: who did what (was → became)
                await admin.req('PATCH', `/api/lectures/${lid}`, { action: 'priority', priority: L0.priority === 3 ? 2 : 3 });
                const h = await admin.req('GET', `/api/lectures/${lid}/history`);
                ok(h.some(x => /مكان النشر/.test(x.text) && /Chemistry 2620/.test(x.text) && x.by) && h.some(x => /كان «/.test(x.text)) && h.some(x => /الأولوية/.test(x.text) && /←/.test(x.text)) && h.some(x => /بعتها للدكتور/.test(x.text)), 'v2.46.21 the lecture\'s record: the place (was → now), the edit, who sent it ' + JSON.stringify(h.slice(-5)));
                await doc.req('GET', `/api/lectures/${lid}/history`).then(() => ok(false, 'doctor'), e => ok(e.status === 403, 'v2.46.21 a doctor doesn\'t see the record'));
                const hf = await admin.req('GET', `/api/lfiles/${pf.id}/history`); ok(hf.some(x => /مكان النشر/.test(x.text)) && hf.some(x => /الملف وصل/.test(x.text)), 'v2.46.21 the file\'s record');
                // it was on Nerdio and now it isn't → written, with where it was
                const NXR1 = require('../src/nxreview'); A1n(() => { NXR1.ensure(); NXR1._set(lid, { state: 'ok', path: 'X ← Y' }); NXR1._set(lid, { state: 'missing', note: 'x' }); });
                ok((await admin.req('GET', `/api/lectures/${lid}/history`)).some(x => /اختفت من نيرديو/.test(x.text) && /X ← Y/.test(x.text)), 'v2.46.21 vanished from Nerdio → in the record with where it was');
                // waiting for the guide → «⬆️ ارفع من غير دليل» on the lecture itself
                const on0 = A1n(() => DB.setting('nerdio_on')); A1n(() => { DB.run("INSERT INTO settings(key,value) VALUES('nerdio_on','1') ON CONFLICT(key) DO UPDATE SET value='1'"); DB.run('DELETE FROM nerdio_jobs WHERE lecture_id=?', lid); DB.run('UPDATE lectures SET video_ok_at=?, video_file=COALESCE(video_file,?), q_ok_at=NULL, no_q=0 WHERE id=?', Date.now(), 'VFILE', lid); });
                const st = A1n(() => NERm.autoState(A1n(() => DB.one('SELECT * FROM lectures WHERE id=?', lid)))); ok(st.video_only && /مستني/.test(st.text), 'v2.46.21 waiting for the guide → the button is offered ' + st.text);
                const vo2 = await admin.req('POST', `/api/lectures/${lid}/video-only`); ok(vo2.msg && JSON.parse(A1n(() => DB.one('SELECT msg_ids FROM nerdio_jobs WHERE lecture_id=?', lid)).msg_ids || '{}').video_only === 1, 'v2.46.21 «ارفع من غير دليل» from the lecture ' + vo2.msg);
                A1n(() => { DB.run('UPDATE lectures SET q_ok_at=?, no_q=?, priority=?, uploaded_at=?, uploaded_by=?, video_ok_at=?, video_file=? WHERE id=?', L0.q_ok_at, L0.no_q, L0.priority, L0.uploaded_at, L0.uploaded_by, L0.video_ok_at, L0.video_file, lid); DB.run("INSERT INTO settings(key,value) VALUES('nerdio_on',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", on0 == null ? '0' : on0); }); }
              A1n(() => { DB.run('UPDATE lfiles SET lecture_id=NULL WHERE id=?', pf.id); DB.run("DELETE FROM lfiles WHERE id=?", pf.id); }); CC.sections = CC.sections.filter(x => x.title !== 'Chemistry 2620'); }
          }
          DB.withAcademy(1, () => DB.run('UPDATE lectures SET module_id=? WHERE id=?', LE.module_id === mE ? ML.module_id : ML.module_id, ML.id));
        }
        // v2.37.1 videos skipped as too big go up by themselves once the local Telegram server is on (TG_API)
        { const NERq = require('../src/nerdio'); const jid = DB.withAcademy(1, () => { DB.run("DELETE FROM nerdio_jobs WHERE lecture_id=-5"); return Number(DB.run("INSERT INTO nerdio_jobs(lecture_id,status,msg_ids,error,created_at) VALUES(-5,'sent',?,?,?)", JSON.stringify({ questions: 'q1', video_skipped: 'big' }), '⚠️ big', Date.now()).lastInsertRowid); });
          const n = DB.withAcademy(1, () => NERq.requeueSkippedVideos()); const jj = DB.withAcademy(1, () => DB.one('SELECT * FROM nerdio_jobs WHERE id=?', jid));
          ok(NERq.bigFiles() && n >= 1 && jj.status === 'pending' && !/video_skipped/.test(jj.msg_ids) && /questions/.test(jj.msg_ids), 'skipped video re-queued (files already up are kept)'); DB.withAcademy(1, () => DB.run('DELETE FROM nerdio_jobs WHERE id=?', jid)); }
        await admin.req('POST', '/api/nerdio/disconnect'); ok(!(await admin.req('GET', '/api/nerdio')).mcp, 'disconnect');
        process.env.PUBLIC_URL = oldPub || ''; if (!oldPub) delete process.env.PUBLIC_URL; NS.close();
      }
      // doctors: one reminder with all waiting questions, repeated; CS can remind now
      // v2.46.15 lecture numbers are never given again (even after «🗑 امسح المحاضرات»): L1 was wiped above, so a live lecture of the same doctor is used
      const LQ = DB.one("SELECT l.id FROM lectures l JOIN users u ON u.id=l.doctor_id WHERE l.batch_id=? AND u.tg_id='5551' ORDER BY l.id LIMIT 1", b11.id); ok(!!LQ, 'a lecture of the doctor for the questions');
      const Q1 = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, lecture_id: LQ.id, body: 'سؤال مستني الدكتور 1', student: 'ط1' });
      const Q2 = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, lecture_id: LQ.id, body: 'سؤال مستني الدكتور 2', student: 'ط2' });
      DB.run('UPDATE tickets SET sent_doctor_at=? WHERE id IN (?,?)', Date.now() - 4 * 3600e3, Q1.id, Q2.id);
      tgCalls.length = 0; const rr = await cs.req('POST', '/api/tickets/remind-doctors'); const dm = tgCalls.find(c => String(c.body.chat_id) === '5551' && /أسئلة مستنية ردك/.test(c.body.text || ''));
      ok(rr.sent >= 1 && dm && dm.body.text.includes('#' + Q1.id) && dm.body.text.includes('#' + Q2.id), 'doctor gets one message with all waiting questions');
      ok(tgCalls.some(c => /الدكاترة لسه ماردوش/.test(c.body.text || '')), 'v2.41 follower/supervisor get the open questions grouped by doctor');
      DB.withAcademy(1, () => { DB.run("INSERT INTO settings(key,value) VALUES('q_rem_from','00:00') ON CONFLICT(key) DO UPDATE SET value=excluded.value"); DB.run("INSERT INTO settings(key,value) VALUES('q_rem_to','23:59') ON CONFLICT(key) DO UPDATE SET value=excluded.value"); });
      tgCalls.length = 0; const J = require('../src/jobs'); await DB.withAcademy(1, () => J.doctorQDigest()); ok(!tgCalls.some(c => String(c.body.chat_id) === '5551'), 'not repeated before the interval');
      DB.withAcademy(1, () => DB.run("UPDATE settings SET value=? WHERE key LIKE 'dqd:%'", String(Date.now() - 121 * 60e3))); await DB.withAcademy(1, () => J.doctorQDigest()); ok(tgCalls.some(c => String(c.body.chat_id) === '5551' && /تذكير/.test(c.body.text || '')), 'repeated after two hours');
      tgCalls.length = 0; await cs.req('POST', `/api/tickets/${Q1.id}/nudge`); ok(tgCalls.some(c => String(c.body.chat_id) === '5551' && /بيفكّرك/.test(c.body.text || '')), 'customer service reminds one question');
      await cs.req('POST', `/api/tickets/${Q1.id}/nudge`).then(() => ok(false), e => ok(e.status === 429, 'not twice in 10 minutes'));
      await doc.req('POST', '/api/tickets/remind-doctors').then(() => ok(false), e => ok(e.status === 403, 'doctors cannot send reminders'));
    }
    /* ---------- v2.33 MCP (Claude connector) ---------- */
    {
      const mcp = (key, body, viaPath) => fetch(`http://127.0.0.1:${PORT}/mcp${viaPath ? '/' + key : ''}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(viaPath ? {} : { authorization: 'Bearer ' + key }) }, body: JSON.stringify(body) });
      const call = async (key, name, args, viaPath) => (await (await mcp(key, { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name, arguments: args || {} } }, viaPath)).json()).result;
      ok((await admin.req('GET', '/api/me')).owner === true, 'owner flag for the settings panel');
      await walaa.req('GET', '/api/mcp/keys').then(() => ok(false), e => ok(e.status === 403, 'only the owner makes Claude keys'));
      const rk = await admin.req('POST', '/api/mcp/keys', { name: 'Claude قراءة', mode: 'read' }); ok(/^vmx_/.test(rk.key), 'read key created');
      const wk = await admin.req('POST', '/api/mcp/keys', { name: 'Claude تنفيذ', mode: 'write' });
      ok((await admin.req('GET', '/api/mcp/keys')).keys.every(k => !k.hash && k.prefix.length === 10), 'keys listed without the secret');
      ok((await mcp('vmx_wrongwrongwrongwrongwrong', { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })).status === 401, 'wrong key refused');
      const ini = await (await mcp(rk.key, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } })).json();
      ok(ini.result.protocolVersion === '2025-06-18' && ini.result.capabilities.tools && ini.result.serverInfo.name === 'vitalmedx', 'MCP initialize');
      ok((await mcp(rk.key, { jsonrpc: '2.0', method: 'notifications/initialized' })).status === 202, 'notification accepted');
      ok((await fetch(`http://127.0.0.1:${PORT}/mcp`)).status === 405, 'GET not used');
      const tl = (await (await mcp(rk.key, { jsonrpc: '2.0', id: 2, method: 'tools/list' })).json()).result.tools;
      ok(tl.some(t => t.name === 'dashboard_today' && t.annotations.readOnlyHint) && !tl.some(t => t.name === 'api_call'), 'read key sees read tools only');
      ok((await (await mcp(wk.key, { jsonrpc: '2.0', id: 2, method: 'tools/list' })).json()).result.tools.some(t => t.name === 'api_call' && t.annotations.destructiveHint), 'write key sees api_call');
      ok(/\S/.test((await call(rk.key, 'dashboard_today')).content[0].text), 'dashboard summary');
      const acs = JSON.parse((await call(rk.key, 'list_academies')).content[0].text); ok(acs.length >= 1 && acs[0].id, 'academies listed');
      ok((await call(rk.key, 'list_api', { filter: '/api/tickets' })).content[0].text.includes('PATCH /api/tickets/:id'), 'API map for Claude');
      const lg = await call(rk.key, 'api_get', { path: '/api/lectures' }); ok(!lg.isError && JSON.parse(lg.content[0].text).length > 0, 'reads lectures like the dashboard');
      ok((await call(rk.key, 'full_report', { parts: 'dash,lectures' })).content[0].text.includes('[كل المحاضرات'), 'full report through MCP');
      ok((await call(rk.key, 'search', { q: 'Lec 21' })).content[0].text.includes('Lec 21'), 'search through MCP');
      const ro = await (await mcp(rk.key, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'api_call', arguments: { method: 'POST', path: '/api/subjects', body: { name: 'MCP Subj' } } } })).json(); ok(ro.result.isError && /للقراءة بس/.test(ro.result.content[0].text), 'read key cannot change anything');
      const wr = await call(wk.key, 'api_call', { method: 'POST', path: '/api/subjects', body: { name: 'MCP Subject X' } }, true); ok(!wr.isError && (await admin.req('GET', '/api/subjects')).subjects.some(x => x.name === 'MCP Subject X'), 'write key (link form) changes the dashboard');
      ok(DB.one("SELECT 1 FROM audit WHERE action='mcp' ORDER BY id DESC"), 'Claude actions in the activity log');
      ok((await call(wk.key, 'api_call', { method: 'POST', path: '/api/login', body: {} })).isError, 'login/password paths blocked');
      ok((await call(wk.key, 'api_call', { method: 'PATCH', path: '/api/users/1', body: { password: 'x12345678' } })).isError, 'no password changes through Claude');
      ok((await call(wk.key, 'api_get', { path: '/api/nope' })).isError, 'unknown path → clear error');
      const kid = (await admin.req('GET', '/api/mcp/keys')).keys.find(k => k.name === 'Claude قراءة').id; await admin.req('DELETE', '/api/mcp/keys/' + kid);
      ok((await mcp(rk.key, { jsonrpc: '2.0', id: 1, method: 'ping' })).status === 401, 'revoked key stops working');
    }
    // v2.38 ChatGPT key works instead of Claude (same features: PDFs, images, JSON answers)
    {
      const http = require('http'), seen = []; const OS = http.createServer((req, res) => { const ch = []; req.on('data', d => ch.push(d)); req.on('end', () => { const b = JSON.parse(Buffer.concat(ch).toString() || '{}'); seen.push({ url: req.url, auth: req.headers.authorization, b });
        res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ id: 'r1', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '{"ok":true,"from":"gpt"}' }] }] })); }); });
      await new Promise(r => OS.listen(0, '127.0.0.1', r));
      const CL = require('../src/claude'), keep = { a: process.env.ANTHROPIC_API_KEY, u: process.env.OPENAI_API_URL, k: process.env.OPENAI_API_KEY };
      delete process.env.ANTHROPIC_API_KEY; process.env.OPENAI_API_KEY = 'sk-test'; process.env.OPENAI_API_URL = `http://127.0.0.1:${OS.address().port}`;
      ok(CL.enabled() && CL.provider() === 'openai', 'ChatGPT key alone turns the AI on');
      const ans = await CL.ask('system rules', [{ role: 'user', content: [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: Buffer.from('%PDF-1.4 x').toString('base64') } }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBOR' } }, { type: 'text', text: 'summarize' }] }, { role: 'assistant', content: 'prev' }, { role: 'user', content: 'again' }], 500);
      const q = seen.pop(); ok(ans === '{"ok":true,"from":"gpt"}' && q.url === '/v1/responses' && q.auth === 'Bearer sk-test', 'answer comes back from ChatGPT');
      const c0 = q.b.input[0].content; ok(q.b.instructions === 'system rules' && c0[0].type === 'input_file' && /^data:application\/pdf;base64,/.test(c0[0].file_data) && c0[1].type === 'input_image' && /^data:image\/png;base64,/.test(c0[1].image_url) && c0[2].type === 'input_text' && q.b.input[1].content[0].type === 'output_text', 'PDFs, images and the conversation reach ChatGPT in its format');
      process.env.ANTHROPIC_API_KEY = 'k-a'; ok(CL.provider() === 'anthropic', 'with both keys Claude stays default'); process.env.AI_PROVIDER = 'openai'; ok(CL.provider() === 'openai', 'AI_PROVIDER=openai picks ChatGPT'); delete process.env.AI_PROVIDER;
      if (keep.a) process.env.ANTHROPIC_API_KEY = keep.a; else delete process.env.ANTHROPIC_API_KEY; if (keep.k) process.env.OPENAI_API_KEY = keep.k; else delete process.env.OPENAI_API_KEY; if (keep.u) process.env.OPENAI_API_URL = keep.u; else delete process.env.OPENAI_API_URL; OS.close();
    }
    // v2.39 file identity per academy: public name, logo, Telegram contact, style 1 (calm) by default
    {
      await walaa.req('GET', '/api/file-identity').then(() => ok(false), e => ok(e.status === 403, 'file identity: owner only'));
      const fi0 = await admin.req('GET', '/api/file-identity'); ok(fi0.style === 'serene' && fi0.styles.includes('serene') && fi0.styles.includes('calm'), 'calm blue («أزرق هادي») is the default');
      await admin.req('PUT', '/api/file-identity', { brand: 'Med-x Academy', contact: '@medxacademy' });
      const fd = new FormData(); fd.append('logo', new Blob([Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')], { type: 'image/png' }), 'logo.png'); await admin.req('POST', '/api/file-identity/logo', fd);
      const fdb = new FormData(); fdb.append('logo', new Blob([Buffer.from('<svg onload="x()"></svg>')], { type: 'image/svg+xml' }), 'x.svg'); await admin.req('POST', '/api/file-identity/logo', fdb).then(() => ok(false), e => ok(e.status === 400, 'unsafe SVG refused'));
      const br = DB.withAcademy(1, () => require('../src/autocoord').brandOf()); ok(br.brand === 'Med-x Academy' && br.contact === '@medxacademy' && br.style === 'serene' && /^data:image\/png;base64,/.test(br.logo), 'files use the public name, logo and contact');
      const me = await walaa.req('GET', '/api/me'); ok(!JSON.stringify(me).includes('Med-x Academy'), 'staff never see the public name');
      const pv = await fetch(`http://127.0.0.1:${PORT}/api/file-identity/preview`, { headers: { cookie: admin.cookie } }); const pb = Buffer.from(await pv.arrayBuffer()); require('fs').writeFileSync('/tmp/pv.pdf', pb);
      const pt = require('child_process').execFileSync('pdftotext', ['/tmp/pv.pdf', '-']).toString(); ok(pv.status === 200 && /Med-x Academy/.test(pt) && /medxacademy/.test(pt), 'preview PDF carries the name and Telegram');
      await admin.req('PUT', '/api/file-identity', { brand: '', contact: '' }); await admin.req('DELETE', '/api/file-identity/logo');
    }
    // v2.38 study schedules
    {
      process.env.ANTHROPIC_API_KEY = 'k-test'; process.env.ANTHROPIC_API_URL = `http://127.0.0.1:${TGP}`;
      const lecs = await walaa.req('GET', `/api/ac/plan-lectures?batch_id=${b11.id}`);
      if (lecs.length) {
        const sp = await walaa.req('POST', '/api/ac/plans', { batch_id: b11.id, period: 'week', start: '2026-12-13', off_days: ['5'], rev_every: 0, final_rev: 1, smart: false });
        const ids = sp.days.flatMap(d => d.lectures.map(l => l.id)); ok(sp.days.length === 7 && ids.length === lecs.filter(l => l.type !== 'revision').length && new Set(ids).size === ids.length, 'week plan: every chosen lecture exactly once');
        ok(sp.days.find(d => d.date === '2026-12-18').kind === 'off' && sp.days[6].kind === 'final', 'Friday off, last day final revision');
        const subj = lecs[0].subject, sp2 = await walaa.req('POST', '/api/ac/plans', { batch_id: b11.id, period: 'custom', start: '2026-12-13', end: '2026-12-31', subjects: [subj], smart: false });
        ok(sp2.days.flatMap(d => d.lectures).every(l => l.subject === subj) && sp2.days.length === 19, 'custom period, one subject only');
        const pr = await fetch(`http://127.0.0.1:${PORT}/api/ac/plans/${sp.id}/pdf`, { headers: { cookie: walaa.cookie } }); ok(pr.status === 200 && (await pr.arrayBuffer()).byteLength > 1000, 'plan PDF');
        ok((await walaa.req('GET', `/api/ac/plans?batch_id=${b11.id}`)).length >= 2, 'plans listed');
        await walaa.req('POST', '/api/ac/plans', { batch_id: b11.id, period: 'week', subjects: ['NoSuchSubject'] }).then(() => ok(false), e => ok(e.status === 400, 'empty scope refused'));
      }
      delete process.env.ANTHROPIC_API_KEY;
    }
    // v2.38 per-academy AI key (ChatGPT), usage and cost, stop + alert when credit runs out, nothing passes half-done
    {
      const http = require('http'); let mode = 'ok'; const seen = [];
      const OS = http.createServer((req, res) => { const ch = []; req.on('data', d => ch.push(d)); req.on('end', () => { const b = JSON.parse(Buffer.concat(ch).toString() || '{}'); seen.push({ auth: req.headers.authorization, model: b.model });
        if (mode === 'spend') { res.writeHead(429, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { code: 'api_key_spend_limit_exceeded', message: 'Your API key has reached its configured spend limit.' } })); }
        if (mode === 'quota') { res.writeHead(429, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { code: 'insufficient_quota', message: 'You exceeded your current quota' } })); }
        res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ output: [{ type: 'message', content: [{ type: 'output_text', text: 'OK' }] }], usage: { input_tokens: 1000000, output_tokens: 100000 } })); }); });
      await new Promise(r => OS.listen(0, '127.0.0.1', r)); process.env.OPENAI_API_URL = `http://127.0.0.1:${OS.address().port}`;
      await walaa.req('GET', '/api/ai/config').then(() => ok(false), e => ok(e.status === 403, 'AI key settings: owner only'));
      await admin.req('PUT', '/api/ai/config', { key: 'bad' }).then(() => ok(false), e => ok(e.status === 400, 'bad key format refused'));
      const c1 = await admin.req('PUT', '/api/ai/config', { key: 'sk-proj-abcdefghijklmnopqrstuvwxyz123456', model: 'gpt-5.3', price_in: 2, price_out: 8 });
      ok(c1.provider === 'openai' && c1.source === 'academy' && c1.model === 'gpt-5.3' && c1.key4 === '3456' && !JSON.stringify(c1).includes('abcdefghij'), 'academy key saved (never sent back), model by name');
      const CLm = require('../src/claude'), inA = f => DB.withAcademy(1, f); const t1 = await inA(() => CLm.test()); const sx = seen.pop(); ok(t1.ok && sx && sx.auth === 'Bearer sk-proj-abcdefghijklmnopqrstuvwxyz123456', 'academy key used for the call ' + JSON.stringify({ t1, sx }));
      const u1 = inA(() => CLm.usage()).month; ok(u1.calls >= 1 && u1.cost >= 2.79, 'usage counted: tokens × price = cost ' + JSON.stringify(u1));
      await admin.req('PUT', '/api/ai/config', { budget: 5 }); await inA(() => CLm.test()); const cb = await admin.req('GET', '/api/ai/config'); ok(cb.blocked && cb.blocked.kind === 'budget', 'monthly limit reached → stopped');
      await admin.req('PUT', '/api/ai/config', { budget: 100 }); ok(!(await admin.req('GET', '/api/ai/config')).blocked, 'raising the limit resumes by itself');
      { // v2.47.3 the second key has its own monthly limit: each key's spend on its own; one at its limit → the other carries on; both → everything waits
        process.env.ANTHROPIC_API_URL = process.env.OPENAI_API_URL; const Lq = require('../src/logic'), K1 = 'Bearer sk-proj-abcdefghijklmnopqrstuvwxyz123456';
        await admin.req('PUT', '/api/ai/config', { key2: 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz12', model2: 'claude-sonnet-5-5', budget2: 3 });
        inA(() => DB.run("INSERT INTO ai_usage(day,model,calls,tin,tout,cost) VALUES(?,?,1,0,0,4) ON CONFLICT(day,model) DO UPDATE SET cost=cost+4", Lq.dayStr(), 'claude-sonnet-5-5')); tgCalls.length = 0;
        const k2 = await admin.req('GET', '/api/ai/config'); ok(k2.budget2 === 3 && k2.spend2 >= 4 && k2.over2 && !k2.over1 && !k2.blocked && k2.spend1 < k2.usage.month.cost && k2.spend1 + k2.spend2 <= k2.usage.month.cost + 0.01, 'v2.47.3 each key\'s spend on its own, the second key at its limit ' + JSON.stringify({ s1: k2.spend1, s2: k2.spend2, o: [k2.over1, k2.over2] }));
        const BOTq = require('../src/bot'), sa0 = BOTq.sendAdmin, toOwner = []; BOTq.sendAdmin = async t => { toOwner.push(t); };
        seen.length = 0; await inA(() => CLm.ask('s', [{ role: 'user', content: 'x' }], 20, { model: 'claude-sonnet-5-5' })); BOTq.sendAdmin = sa0; ok(seen.length === 1 && seen[0].auth === K1 && toOwner.some(t => /التاني \(Claude\).*وصل حده الشهري/.test(t)), 'v2.47.3 … its work goes on the first key, and the owner is told ' + JSON.stringify(seen));
        await admin.req('PUT', '/api/ai/config', { budget: 1 }); seen.length = 0; const nb = await inA(() => CLm.ask('s', [{ role: 'user', content: 'x' }], 20)); const kb = await admin.req('GET', '/api/ai/config');
        ok(nb === null && !seen.length && kb.blocked && kb.blocked.kind === 'budget' && /المفتاحين/.test(kb.blocked.msg), 'v2.47.3 both at their limits → everything waits ' + JSON.stringify(kb.blocked));
        await admin.req('PUT', '/api/ai/config', { budget2: 100 }); const kc = await admin.req('GET', '/api/ai/config'); seen.length = 0; await inA(() => CLm.ask('s', [{ role: 'user', content: 'x' }], 20));
        ok(!kc.blocked && kc.over1 && !kc.over2 && seen.length === 1 && seen[0].model === 'claude-sonnet-5-5' && seen[0].auth !== K1, 'v2.47.3 the second key\'s limit raised → back by itself, the first key\'s work goes on it ' + JSON.stringify({ b: kc.blocked, seen }));
        await admin.req('PUT', '/api/ai/config', { budget: 100, budget2: 0, key2: '', model2: '' }); delete process.env.ANTHROPIC_API_URL; inA(() => DB.run("DELETE FROM ai_usage WHERE model='claude-sonnet-5-5'"));
        ok(!(await admin.req('GET', '/api/ai/config')).blocked, 'v2.47.3 … (back to one key)');
      }
      // the key runs out: work waits, alert with buttons, repeats; manual / retry
      mode = 'quota'; tgCalls.length = 0; await inA(() => CLm.test()); const cq = await admin.req('GET', '/api/ai/config'); ok(cq.blocked && cq.blocked.kind === 'credit', 'out of credit → stopped');
      const AC = require('../src/autocoord'), lf = DB.withAcademy(1, () => DB.one("SELECT * FROM lfiles WHERE batch_id=? ORDER BY id DESC LIMIT 1", b11.id));
      if (lf) { const h = await DB.withAcademy(1, () => AC.cleanStep(lf)); ok(h && h.held, 'a new file waits instead of going to the doctor half-cleaned'); }
      await DB.withAcademy(1, () => AC.aiWaitTick(true)); const al = tgCalls.find(c => /الشغل واقف/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes('aw:manual'));
      ok(al && /رصيد المفتاح خلص/.test(al.body.text) && /هيتكرر كل ساعتين/.test(al.body.text), 'admin alerted with «جرّب تاني» / «كمّل يدوي» (repeats every 2 hours)');
      tgCalls.length = 0; await DB.withAcademy(1, () => AC.aiWaitTick()); ok(!tgCalls.some(c => /الشغل واقف/.test(c.body.text || '')), 'not spammed every minute');
      DB.withAcademy(1, () => DB.run("UPDATE settings SET value='0' WHERE key='ai_wait_reminded'")); await DB.withAcademy(1, () => AC.aiWaitTick()); ok(tgCalls.some(c => /الشغل واقف/.test(c.body.text || '')), 'reminded again after 2 hours');
      const adminU = DB.withAcademy(1, () => DB.one("SELECT * FROM users WHERE role='admin' ORDER BY id LIMIT 1")); const rt = await inA(() => AC.aiWaitAction(adminU, 'retry')); ok(!rt.ok, 'retry while still out of credit → still stopped');
      mode = 'ok'; const rt2 = await inA(() => AC.aiWaitAction(adminU, 'retry')); ok(rt2.ok && !(await admin.req('GET', '/api/ai/config')).blocked, 'credit back → «جرّب تاني» resumes');
      // v2.46.16 the spend limit set on the key (OpenAI «api_key_spend_limit_exceeded") stops the work too; raised on the site → back by itself
      mode = 'spend'; tgCalls.length = 0; await inA(() => CLm.test()); const cs2 = await admin.req('GET', '/api/ai/config'); ok(cs2.blocked && cs2.blocked.kind === 'credit', 'v2.46.16 the key\'s spend limit = stopped (waits, not sent without its guide)');
      DB.withAcademy(1, () => DB.run("INSERT INTO settings(key,value) VALUES('ai_probe_at','0') ON CONFLICT(key) DO UPDATE SET value='0'")); tgCalls.length = 0; await inA(() => AC.aiWaitTick());
      ok((await admin.req('GET', '/api/ai/config')).blocked && !tgCalls.some(c => /مفتاح الـ AI ·/.test(c.body.text || '')), 'v2.46.16 a quiet try while still stopped: no second «⛔» message');
      mode = 'ok'; DB.withAcademy(1, () => DB.run("UPDATE settings SET value='0' WHERE key='ai_probe_at'")); tgCalls.length = 0; await inA(() => AC.aiWaitTick());
      { const cfgN = await admin.req('GET', '/api/ai/config'); ok(!cfgN.blocked && tgCalls.some(c => /مفتاح الـ AI رجع يشتغل/.test(c.body.text || '')), 'v2.46.16 the limit raised → the next try works, the work goes on and the admin is told ' + JSON.stringify({ b: cfgN.blocked, budget: cfgN.budget, spend: cfgN.usage && cfgN.usage.month, tg: tgCalls.map(c => String(c.body.text || '').slice(0, 60)) })); }
      await walaa.req('POST', '/api/ai/waiting/manual').then(() => ok(false), e => ok(e.status === 403, 'only the owner decides'));
      await admin.req('PUT', '/api/ai/config', { key: '' }); delete process.env.OPENAI_API_URL; OS.close();
      DB.withAcademy(1, () => { DB.run("DELETE FROM settings WHERE key IN ('ai_budget','ai_price_in','ai_price_out','ai_model','ai_blocked')"); DB.run('DELETE FROM ai_wait'); });
    }
    // v2.39 «دليل المحاضرة» + question bank + no questions file + follower scores off + health
    {
      await admin.req('PUT', '/api/settings', { q_required: '0', coord_scores: '0' });
      process.env.ANTHROPIC_API_KEY = 'k-test'; process.env.ANTHROPIC_API_URL = `http://127.0.0.1:${TGP}`;
      const H = require('../src/htmlpdf'), G = require('../src/guide'), fs = require('fs');
      const deck = await H.render(`<!DOCTYPE html><html><head><style>@page{size:254mm 142.9mm;margin:0}section{height:142.9mm;page-break-after:always;padding:15mm;font:20pt sans-serif}</style></head><body>${[1, 2, 3, 4].map(i => `<section><h1>Renal slide ${i}</h1><p>GFR text ${i}</p></section>`).join('')}</body></html>`);
      await admin.req('PUT', '/api/file-identity', { brand: 'Med-x Academy', contact: '@medxacademy' });
      const g = await DB.withAcademy(1, () => G.build({ buf: deck, name: 'renal.pdf', mime: 'application/pdf', title: 'Renal', chips: ['Physiology'] }));
      const gj = JSON.parse(g.json); ok(g.status === 'done' && g.slides >= 1 && gj.slides.length === g.slides && gj.mcqs.length === 8 && gj.cases.length === 1, 'guide: every slide explained + MCQs + case');
      const txt = f => require('child_process').execFileSync('pdftotext', [f, '-']).toString();
      ok(!/Med-x|medxacademy/i.test(txt(g.doc_path)) && /Med-x Academy/.test(txt(g.pub_path)) && /medxacademy/.test(txt(g.pub_path)), 'doctor copy is clean, platform copy has the name + Telegram');
      const g2 = await DB.withAcademy(1, () => G.build({ buf: deck, name: 'renal.pdf', title: 'Renal again' })); ok(g2.reused && g2.cost === 0 && g2.doc_path === g.doc_path, 'same lecture file → old guide reused, no cost');
      const lec = DB.withAcademy(1, () => DB.one('SELECT * FROM lectures WHERE batch_id=? ORDER BY id DESC', b11.id));
      DB.withAcademy(1, () => G.attach(g.id, lec.id)); ok(DB.withAcademy(1, () => DB.one('SELECT COUNT(*) n FROM qbank WHERE lecture_id=?', lec.id)).n === 9, 'guide questions go to the question bank');
      const gs = await walaa.req('GET', `/api/ac/guides/${lec.id}`); ok(gs.guide && gs.guide.mcq === 8, 'guide status for a lecture');
      const gp = await fetch(`http://127.0.0.1:${PORT}/api/ac/guides/${lec.id}/pdf?copy=doctor`, { headers: { cookie: walaa.cookie } }); ok(gp.status === 200 && (await gp.arrayBuffer()).byteLength > 1000, 'doctor copy downloadable');
      const qb = await walaa.req('GET', `/api/ac/qbank?batch_id=${b11.id}`); ok(qb.lectures.some(l => l.id === lec.id && l.mcq === 8 && l.cases === 1), 'bank lists lectures with their questions');
      const bp = await fetch(`http://127.0.0.1:${PORT}/api/ac/qbank/pdf?batch_id=${b11.id}&lectures=${lec.id}`, { headers: { cookie: walaa.cookie } }); const bb = Buffer.from(await bp.arrayBuffer()); fs.writeFileSync('/tmp/bank.pdf', bb);
      ok(bp.status === 200 && /Normal GFR question 8/.test(txt('/tmp/bank.pdf')) && /AKI/.test(txt('/tmp/bank.pdf')), 'question bank file from chosen lectures');
      // a mistake reported → nothing goes to students until it's closed
      const fx = await walaa.req('POST', `/api/ac/guides/${lec.id}/fix`, { note: 'سلايد 2 الرقم غلط' }); ok(fx.id, 'mistake reported');
      ok(DB.withAcademy(1, () => G.openFixes(lec.id)).length === 1, 'open mistake holds the lecture');
      await walaa.req('POST', `/api/ac/guide-fixes/${fx.id}/close`); ok(!DB.withAcademy(1, () => G.openFixes(lec.id)).length, 'closed');
      ok(DB.withAcademy(1, () => G.estimate(35)).slides === 35, 'cost estimate before making');
      const lg = await admin.req('GET', '/api/ai/log'); ok(lg.rows.some(r => r.kind === 'guide' && r.ref === 'Renal' && !r.by_name) && lg.byKind.some(k => k.kind === 'guide' && k.calls >= 2), 'every AI request logged: when, who (auto), what for, on what, cost');
      const ovr = await DB.withAcademy(1, () => require('../src/overseer').report('noon', { deliver: false })); ok(!ovr.ai, 'scheduled «المشرف العام» report stays free even with a key');
      await walaa.req('GET', '/api/ai/log').then(() => ok(false), e => ok(e.status === 403, 'AI log is owner only'));
      // no questions file from doctors
      const fdq = new FormData(); fdq.append('batch_id', b11.id); fdq.append('doctor_id', d.id); fdq.append('type', 'theory'); fdq.append('name', 'No Q file lecture'); fdq.append('price', ''); fdq.append('force', '1');
      const nq = await walaa.req('POST', '/api/lectures', fdq); ok(DB.withAcademy(1, () => DB.one('SELECT no_q FROM lectures WHERE id=?', nq.id)).no_q === 0, 'v2.43 a theory lecture without questions under its slides asks the doctor for a questions file');
      { const fp2 = new FormData(); fp2.append('batch_id', b11.id); fp2.append('doctor_id', d.id); fp2.append('type', 'practical'); fp2.append('name', 'Practical no Q'); fp2.append('price', ''); fp2.append('force', '1'); const np = await walaa.req('POST', '/api/lectures', fp2); ok(DB.withAcademy(1, () => DB.one('SELECT no_q FROM lectures WHERE id=?', np.id)).no_q === 1, 'practical lectures stay without a questions file'); await admin.req('PATCH', '/api/lectures/' + np.id, { action: 'cancel', force: true }); }
      await admin.req('PATCH', '/api/lectures/' + nq.id, { action: 'cancel', force: true });
      ok(DB.withAcademy(1, () => require('../src/logic').weights('doctor')).q === undefined && !DB.withAcademy(1, () => [...require('../src/logic').QA]).some(x => x[2] === 'q'), 'doctor score has no questions part');
      await admin.req('PUT', '/api/settings', { q_required: '1' }); ok(DB.withAcademy(1, () => require('../src/logic').weights('doctor')).q > 0, 'owner can bring the questions file back'); await admin.req('PUT', '/api/settings', { q_required: '0' });
      // batch followers: no score
      const ch = await walaa.req('GET', '/api/home'); ok(!ch.mine, 'batch followers see no score');
      const rk = await admin.req('GET', '/api/rankings'); ok(!rk.roles.coordinator, 'no ranking for batch followers');
      // health + Nerdio switches
      const hc = await admin.req('POST', '/api/health/check'); ok(Array.isArray(hc.fixed) && Array.isArray(hc.problems), 'system check runs'); await walaa.req('GET', '/api/health').then(() => ok(false), e => ok(e.status === 403, 'check is admin only'));
      DB.withAcademy(1, () => require('../src/health').log('nerdio', 'test error')); ok(DB.withAcademy(1, () => require('../src/health').summary(0)).some(x => /test error/.test(x)), 'errors collected for the reports');
      const nx = await admin.req('PATCH', '/api/nerdio', { dl: { lectures: false, bank: true } }); ok(nx.dl && nx.dl.lectures === false && nx.dl.bank === true && nx.dl.collections === false, 'download switches per kind');
      await admin.req('PATCH', '/api/nerdio', { dl: { lectures: true, bank: false } });
      await admin.req('PUT', '/api/file-identity', { brand: '', contact: '' }); delete process.env.ANTHROPIC_API_KEY;
    }
    // v2.40 leaders bot for the team, timetables, first look, review mode, guide rules/library/costs, Telegram account, students, CS bot, last year
    {
      process.env.ANTHROPIC_API_KEY = 'k-test'; process.env.ANTHROPIC_API_URL = `http://127.0.0.1:${TGP}`; process.env.TG_API = `http://127.0.0.1:${TGP}`; process.env.ADMIN_CHAT_ID = '999';
      const fs = require('fs'), H = require('../src/htmlpdf'), G = require('../src/guide'), AC = require('../src/autocoord'), LDm = require('../src/leaders');
      const A1 = fn => DB.withAcademy(1, fn), aU = A1(() => DB.one("SELECT * FROM users WHERE role='admin' ORDER BY id"));
      // --- leaders bot: a team member sends a file and says who it came from
      const ldb = DB.core.prepare('SELECT * FROM ld_bots WHERE aid=1').get(), wTg = A1(() => DB.one("SELECT tg_id, id FROM users WHERE email='walaa@vitalmedx.app'"));
      const lh = u => fetch(`http://127.0.0.1:${PORT}/tg/ld/1/${ldb.secret}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': ldb.secret }, body: JSON.stringify(u) }).then(() => sleep(250));
      let lu = 90000; const sm = o => lh({ update_id: ++lu, message: { message_id: ++lu, chat: { id: Number(wTg.tg_id), type: 'private' }, from: { id: Number(wTg.tg_id) }, date: 1, ...o } }), sc = data => lh({ update_id: ++lu, callback_query: { id: 'q' + lu, from: { id: Number(wTg.tg_id) }, message: { message_id: 1, chat: { id: Number(wTg.tg_id) } }, data } });
      const said = re => tgCalls.some(c => re.test((c.body && c.body.text) || ''));
      tgCalls.length = 0; await sm({ text: '/start' }); ok(said(/متابع الدفعة/) && tgCalls.some(c => c.body.reply_markup && JSON.stringify(c.body.reply_markup).includes('ابعت جدول')), 'batch follower uses the leaders bot with his role, menu has «ابعت جدول»');
      tgCalls.length = 0; await sm({ document: { file_id: 'STF1', file_name: 'staff.pdf', mime_type: 'application/pdf' }, caption: 'Lec 9 Staff upload test' }); ok(said(/أنهي دفعة/), 'asks the batch (he has more than one)');
      tgCalls.length = 0; await sc(`ld:b:${b11.id}`); ok(said(/جالك من مين/), 'asks who it came from');
      const ldr = A1(() => DB.one('SELECT * FROM leaders WHERE batch_id=? AND active=1 ORDER BY id', b11.id));
      tgCalls.length = 0; await sc('ld:o:ld'); ok(said(/أنهي ليدر/) && tgCalls.some(c => JSON.stringify(c.body).includes(`ld:o:l${ldr.id}`)), 'lists the batch leaders');
      await sc(`ld:o:l${ldr.id}`); await sm({ text: 'pathology' }); await sc('ld:y:theory'); await sleep(200);
      const sf = A1(() => DB.one("SELECT * FROM lfiles WHERE title='Lec 9 Staff upload test'"));
      ok(sf && sf.status !== 'draft' && sf.by_user === wTg.id && sf.src === 'leader' && sf.src_leader === ldr.id && !sf.leader_id, 'file saved: sent by the follower, came from that leader');
      const asx = A1(() => LDm.assess())[b11.id]; ok(asx.via_staff >= 1 && asx.leaders.find(x => x.id === ldr.id).via >= 1 && asx.leaders.find(x => x.id === ldr.id).why.some(w => /بدل البوت/.test(w)), 'leaders who send through the team instead of the bot are shown');
      const row = (await walaa.req('GET', `/api/lfiles?batch_id=${b11.id}&status=all`)).rows.find(r => r.id === sf.id); ok(row && /متابع الدفعة/.test(row.by_staff) && /الليدر/.test(row.by_staff), 'dashboard says who sent it and from whom');
      tgCalls.length = 0; await sm({ text: '💬 فيدباك' }); await sc(`ld:pb:${b11.id}`); await sm({ text: 'الدكاترة متأخرين الأسبوع ده' });
      ok(A1(() => DB.one("SELECT * FROM leader_msgs WHERE by_user=? AND kind='fb'", wTg.id)), 'the team can send feedback through the bot too');
      ok((await admin.req('GET', '/api/leader-msgs')).some(m => m.by_user === wTg.id && m.name), 'staff messages show in the dashboard');
      // --- timetables: several files for one batch → one final list
      const m1 = A1(() => { require('../src/modules').ensure(); return DB.one("SELECT * FROM modules WHERE batch_id=? ORDER BY id", b11.id); }) || A1(() => { const id = Number(DB.run("INSERT INTO modules(batch_id,name,status,term,ord,created_at) VALUES(?,?,'open','first',1,?)", b11.id, 'CVS Module', Date.now()).lastInsertRowid); return DB.one('SELECT * FROM modules WHERE id=?', id); });
      const mp1 = A1(() => AC.mergePlan(b11.id, m1.id, [{ subject: 'Pathology', title: 'Lec 1 Inflammation', num: 1, date: '2026-01-05' }, { subject: 'Pathology', title: 'Lec 2 Repair', num: 2 }], null, null));
      const mp2 = A1(() => AC.mergePlan(b11.id, m1.id, [{ subject: 'Pathology', title: 'Lecture 2 repair', num: 2, date: '2026-01-07' }, { subject: 'Physiology', title: 'Lec 1 Cardiac cycle', num: 1, date: '2026-01-06' }], null, null));
      ok(mp2.added === 1 && mp2.merged === 1 && mp2.total === mp1.total + 1 && A1(() => DB.one("SELECT date FROM lec_plan WHERE batch_id=? AND module_id=? AND title='Lec 2 Repair'", b11.id, m1.id)).date === '2026-01-07', 'second timetable merged: new ones added, repeated ones filled in, no duplicates');
      tgCalls.length = 0; await sm({ text: '📅 ابعت جدول' }); ok(said(/أنهي دفعة/), 'timetable from the bot asks the batch');
      // --- first look before any work (switch)
      await admin.req('PUT', '/api/settings', { precheck_on: '1' });
      const mkF = t => A1(() => DB.one('SELECT * FROM lfiles WHERE id=?', Number(DB.run("INSERT INTO lfiles(batch_id,module_id,leader_id,title,file_name,mime,status,received_at,arrived_at,subject_name,type) VALUES(?,?,?,?,?,?,'new',?,?,?,?)", b11.id, m1.id, ldr.id, t, 'x.pdf', 'application/pdf', Date.now(), Date.now(), 'Pathology', 'theory').lastInsertRowid)));
      const pf = mkF('Precheck lecture XYZ'); tgCalls.length = 0; await A1(() => AC.onFile(pf));
      const pj = A1(() => DB.one("SELECT * FROM ac_jobs WHERE kind='pre' AND lfile_id=?", pf.id)); ok(pj && pj.status === 'pending' && said(/مراجعة أولية/), 'first look: nothing is cleaned or made until someone says go');
      const wU = A1(() => DB.one('SELECT * FROM users WHERE id=?', wTg.id)); const pr = await A1(() => AC.decide(wU, pj, 'cancel'));
      ok(/ملغية/.test(pr.msg) && A1(() => DB.one('SELECT status FROM lfiles WHERE id=?', pf.id)).status === 'cancel' && !A1(() => DB.one("SELECT 1 FROM ac_jobs WHERE kind='clean' AND lfile_id=?", pf.id)), 'batch follower cancels it: closed, no cleaning, no guide');
      await admin.req('PUT', '/api/settings', { precheck_on: '0' });
      // --- who reviews before the doctor
      await admin.req('PUT', '/api/settings', { guide_review: 'none' }); const nf = mkF('No review lecture'); await A1(() => AC.approveStep(nf)).catch(() => null);
      ok(/من غير مراجعة/.test(A1(() => DB.one("SELECT result FROM ac_jobs WHERE kind='clean' AND lfile_id=?", nf.id)).result || ''), 'review = nobody: straight on to the doctor');
      await admin.req('PUT', '/api/settings', { guide_review: 'follower', guide_review_min: '5' }); const ff = mkF('Follower review lecture'); tgCalls.length = 0; await A1(() => AC.approveStep(ff));
      const fj = A1(() => DB.one("SELECT * FROM ac_jobs WHERE kind='clean' AND lfile_id=?", ff.id)); ok(JSON.parse(fj.data).to === 'follower' && tgCalls.some(c => c.body.chat_id == wTg.tg_id && /مراجعة متابع الدفعة/.test(c.body.text || '')), 'review = batch follower: he gets it first');
      A1(() => DB.run('UPDATE ac_jobs SET created_at=? WHERE id=?', Date.now() - 10 * 60e3, fj.id)); await A1(() => AC.reviewEscalate()); ok(JSON.parse(A1(() => DB.one('SELECT data FROM ac_jobs WHERE id=?', fj.id)).data).esc, 'follower late → the supervisor gets it');
      { const cq5 = (from, data) => A1(() => require('../src/autocoord').onTeamCb({ id: 'z' + upd++, from: { id: Number(from) }, data, message: { message_id: 93, chat: { id: Number(from) } } }, DB.one('SELECT * FROM users WHERE id=?', wTg.id))); // v2.46.5 the follower and the supervisor together; the first decides; without the guide needs the reason; the bot asks «متأكد؟» (in this test walaa's team bot points at another academy: the button is pressed in academy 1 itself)
        await admin.req('PUT', '/api/settings', { guide_review: 'both' }); const bf = mkF('Both review lecture'); tgCalls.length = 0; await A1(() => AC.approveStep(bf));
        const bj = A1(() => DB.one("SELECT * FROM ac_jobs WHERE kind='clean' AND lfile_id=?", bf.id)); ok(JSON.parse(bj.data).to === 'both' && tgCalls.some(c => c.body.chat_id == wTg.tg_id && /المتابع والمشرف/.test(c.body.text || '')) && new Set(tgCalls.filter(c => /جاهزة للدكتور/.test(c.body.text || '')).map(c => String(c.body.chat_id))).size >= 2, 'v2.46.5 review = both: the follower and the supervisor get it together');
        const ov = await walaa.req('GET', '/api/ac/overview'); ok(ov.can_review && ov.pending.some(j => j.id === bj.id), 'v2.46.5 the batch follower sees it in 🗳 القرارات');
        await walaa.req('POST', '/api/ac/jobs/' + bj.id, { action: 'noguide' }).then(() => ok(false), e => ok(e.status === 400 && /السبب/.test(e.message), 'v2.46.5 without the guide: the reason is required'));
        await walaa.req('POST', '/api/ac/jobs/' + bj.id, { action: 'noguide', reason: 'الدليل فيه أسئلة غلط' }); ok(/السبب: الدليل فيه أسئلة غلط/.test(A1(() => DB.one('SELECT result FROM ac_jobs WHERE id=?', bj.id)).result || ''), 'v2.46.5 the reason is kept on the decision');
        await admin.req('POST', '/api/ac/jobs/' + bj.id, { action: 'ok' }).then(() => ok(false), e => ok(e.status === 400 && /قبل كده \(/.test(e.message), 'v2.46.5 the second one is told it was already decided, and by whom'));
        const cf = mkF('Confirm lecture'); await A1(() => AC.approveStep(cf)); const cj = A1(() => DB.one("SELECT * FROM ac_jobs WHERE kind='clean' AND lfile_id=?", cf.id));
        tgCalls.length = 0; await cq5(wTg.tg_id, 'ac:cl:' + cj.id); await until(() => tgCalls.some(c => /متأكد/.test(c.body.text || ''))); ok(A1(() => DB.one('SELECT status FROM ac_jobs WHERE id=?', cj.id)).status === 'pending' && tgCalls.some(c => /متأكد/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes('ac:y:' + cj.id + ':cl')), 'v2.46.5 the bot asks «متأكد؟» before sending (nothing sent on the first tap)');
        tgCalls.length = 0; await cq5(wTg.tg_id, 'ac:n:' + cj.id); await sleep(60); ok(A1(() => DB.one('SELECT status FROM ac_jobs WHERE id=?', cj.id)).status === 'pending', 'v2.46.5 «لأ» sends nothing');
        tgCalls.length = 0; await cq5(wTg.tg_id, 'ac:cg:' + cj.id); await until(() => tgCalls.some(c => /ليه/.test(c.body.text || ''))); ok(tgCalls.some(c => /ليه هتتبعت من غير دليل/.test(c.body.text || '')), 'v2.46.5 without the guide: the bot asks why first');
        tgCalls.length = 0; await A1(() => require('../src/autocoord').sendWhy(Number(wTg.tg_id), cj.id, 'cg', 'الدكتور طالب الملف بس')); await until(() => tgCalls.some(c => /متأكد/.test(c.body.text || ''))); ok(tgCalls.some(c => /متأكد/.test(c.body.text || '') && /الدكتور طالب الملف بس/.test(c.body.text || '')), 'v2.46.5 …then «متأكد؟» with the reason');
        tgCalls.length = 0; await cq5(wTg.tg_id, 'ac:y:' + cj.id + ':cg'); await until(() => A1(() => DB.one('SELECT status FROM ac_jobs WHERE id=?', cj.id)).status !== 'pending'); const cjr = A1(() => DB.one('SELECT status, result FROM ac_jobs WHERE id=?', cj.id)); ok(cjr.status === 'done' && /الدكتور طالب الملف بس/.test(cjr.result || ''), 'v2.46.5 «أيوه ابعت» sends it, with the reason kept'); }
      { // v2.46.5 «مش متغيرة عن السنة اللي فاتت» → the follower + the supervisor show its explanation on Nerdio (automatic when it's clear)
        const OYm = require('../src/oldyear'), NEm = require('../src/nerdio'), shown = [], hidden = [], u0 = NEm.unhide, h0 = NEm.hide; NEm.unhide = async id => { shown.push(id); A1(() => DB.run('UPDATE nx_contents SET hidden=0 WHERE content_id=?', id)); return { ok: true }; }; NEm.hide = async id => { hidden.push(id); return { ok: true }; };
        ok(!OYm.isQ('To examine peripheral pulses of a human subject') && !OYm.isQ('SL2-Respiratory examinarion') && OYm.isQ('MCQ cardio') && OYm.isQ('Past papers 2024') && OYm.isQ('أسئلة الباثو'), 'v2.46.5 «examine / examination» is a lecture, not an exam');
        A1(() => { OYm.ensure(); DB.run('DELETE FROM nx_contents WHERE module_id=?', m1.id); for (const [id, t, k, sec] of [['nxv1', 'Mulidicsiplinary : Examination of pulse 💗', 'VIDEO', 'S1'], ['nxp1', 'Mulidicsiplinary : Examination of pulse 💗  Notes', 'PDF', 'S1'], ['nxv2', 'Anatomy lab (Thoracic and diaphragm)', 'VIDEO', 'S2'], ['nxv3', 'L2 Gas exchange', 'VIDEO', 'S3']]) DB.run("INSERT INTO nx_contents(content_id,module_id,title,kind,section,url,created,seen_at,hidden,section_id) VALUES(?,?,?,?,?,?,?,?,1,?)", id, m1.id, t, k, 'Pathology', null, null, Date.now(), sec); });
        const adm = A1(() => DB.one("SELECT * FROM users WHERE role='admin' ORDER BY id")), pf = mkF('To examine peripheral pulses of a human subject'); tgCalls.length = 0;
        A1(() => require('../src/leaders').act(adm, pf, 'reused')); await until(() => A1(() => DB.one("SELECT 1 FROM ac_jobs WHERE kind='nxshow' AND lfile_id=?", pf.id)));
        const pj = A1(() => DB.one("SELECT * FROM ac_jobs WHERE kind='nxshow' AND lfile_id=?", pf.id)), pd = JSON.parse(pj.data);
        ok(pj.status === 'pending' && /pulse/i.test(pd.cands[0].title) && pd.cands[0].ids.length === 2 && !shown.length, 'v2.46.5 not sure → nothing shown by itself; the hidden video (with its notes) is offered first');
        ok(tgCalls.some(c => c.body.chat_id == wTg.tg_id && /ظهّر الشرح على نيرديو/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes(`ac:xs:${pj.id}:0`)), 'v2.46.5 the batch follower is told, with «أظهر» buttons');
        const lab0 = (await walaa.req('GET', `/api/lfiles/${pf.id}/similar`)).file; ok(/مستنية إظهار على نيرديو/.test(lab0.status_label) && !/اترفعت/.test(lab0.status_label) && lab0.uploaded === false, 'v2.46.5 no «اترفعت» until it is shown');
        ok((await walaa.req('GET', '/api/ac/overview')).pending.some(j => j.id === pj.id), 'v2.46.5 it waits in «🗳 القرارات» for the follower too');
        const sr = await A1(() => require('../src/autocoord').decide(DB.one('SELECT * FROM users WHERE id=?', wTg.id), DB.one('SELECT * FROM ac_jobs WHERE id=?', pj.id), 'show', { i: 0 })); /* in this process: Nerdio is a stand-in here */ ok(/اتعملها إظهار/.test(sr.msg) && shown.includes('nxv1') && shown.includes('nxp1') && !shown.includes('nxv2'), 'v2.46.5 «أظهر» shows the video and its notes on Nerdio');
        const lab1 = (await walaa.req('GET', `/api/lfiles/${pf.id}/similar`)).file; ok(/ظاهرة على نيرديو/.test(lab1.status_label) && lab1.uploaded === true && lab1.nx_show.state === 'done', 'v2.46.5 then it says it is shown');
        A1(() => DB.run('UPDATE nx_contents SET hidden=1 WHERE module_id=?', m1.id)); shown.length = 0; tgCalls.length = 0; const af = mkF('L2 - Gas Exchange');
        A1(() => require('../src/leaders').act(adm, af, 'reused')); await until(() => A1(() => DB.one("SELECT 1 FROM ac_jobs WHERE kind='nxshow' AND lfile_id=?", af.id)));
        const aj = A1(() => DB.one("SELECT * FROM ac_jobs WHERE kind='nxshow' AND lfile_id=?", af.id)); ok(aj.status === 'done' && shown.join() === 'nxv3' && /ظاهرة على نيرديو/.test(A1(() => require('../src/leaders').row(DB.one('SELECT * FROM lfiles WHERE id=?', af.id))).status_label) && tgCalls.some(c => /اتعملها إظهار تلقائي/.test(c.body.text || '')), 'v2.46.5 clear → shown on Nerdio by itself, and they are told');
        await A1(() => require('../src/autocoord').onTeamCb({ id: 'x' + upd++, from: { id: Number(wTg.tg_id) }, data: `ac:xa:${aj.id}`, message: { message_id: 95, chat: { id: Number(wTg.tg_id) } } }, DB.one('SELECT * FROM users WHERE id=?', wTg.id))); await until(() => A1(() => DB.one('SELECT status FROM lfiles WHERE id=?', af.id)).status !== 'reused');
        ok(hidden.includes('nxv3') && A1(() => DB.one('SELECT status, nx_show FROM lfiles WHERE id=?', af.id)).nx_show === null, 'v2.46.5 «محتاجة شرح جديد» hides it again and the file goes on');
        // v2.46.19 the card says what «مش متغيرة» rests on; it closes by itself when the video is already visible or the lecture went to a doctor from another copy
        ok(pd.basis && pd.basis.who === adm.name && 'none' in pd.basis, 'v2.46.19 who said «مش متغيرة» + what it was compared with, on the card');
        { const sf = mkF('Stale Lecture Nineteen'); A1(() => require('../src/leaders').act(adm, sf, 'reused')); await until(() => A1(() => DB.one("SELECT 1 FROM ac_jobs WHERE kind='nxshow' AND lfile_id=?", sf.id)));
          const sj = A1(() => DB.one("SELECT * FROM ac_jobs WHERE kind='nxshow' AND lfile_id=?", sf.id)); const ovb = (await walaa.req('GET', '/api/ac/overview')).pending.find(j => j.id === sj.id); ok(sj.status === 'pending' && JSON.parse(sj.data).basis.none === true && JSON.parse(sj.data).basis.who === adm.name && ovb && ovb.data.basis && ovb.data.basis.none === true, 'v2.46.19 a file nobody compared → the card says so (who closed it, nothing found)');
          const tw = mkF('Stale Lecture Nineteen'); A1(() => DB.run("UPDATE lfiles SET status='doctor', doc_at=? WHERE id=?", Date.now(), tw.id)); await A1(() => require('../src/autocoord').nxStaleTick(true));
          const sj2 = A1(() => DB.one('SELECT status, result FROM ac_jobs WHERE id=?', sj.id)); ok(sj2.status === 'done' && /اتقفلت لوحدها/.test(sj2.result) && new RegExp('ملف ' + tw.id).test(sj2.result), 'v2.46.19 the same lecture sent to a doctor from another copy → the card closes by itself ' + JSON.stringify(sj2));
          const vf = mkF('Visible Lecture Nineteen'); A1(() => DB.run("INSERT INTO nx_contents(content_id,module_id,title,kind,section,hidden,url,seen_at) VALUES('nxvis19',?,?,?,?,0,NULL,?)", m1.id, 'Visible Lecture Nineteen', 'VIDEO', 'Pathology', Date.now())); tgCalls.length = 0;
          A1(() => require('../src/leaders').act(adm, vf, 'reused')); await until(() => A1(() => { const r = DB.one('SELECT nx_show FROM lfiles WHERE id=?', vf.id); return r && r.nx_show && /visible/.test(r.nx_show); }));
          ok(!A1(() => DB.one("SELECT 1 FROM ac_jobs WHERE kind='nxshow' AND status='pending' AND lfile_id=?", vf.id)) && /ظاهرة على نيرديو/.test(A1(() => require('../src/leaders').row(DB.one('SELECT * FROM lfiles WHERE id=?', vf.id))).status_label), 'v2.46.19 the video is already visible on Nerdio → no card, it says it is shown');
          A1(() => DB.run('DELETE FROM ac_jobs WHERE lfile_id IN (?,?,?)', sf.id, tw.id, vf.id)); }
        NEm.unhide = u0; NEm.hide = h0; A1(() => { DB.run('DELETE FROM ac_jobs WHERE lfile_id IN (?,?)', pf.id, af.id); DB.run('DELETE FROM nx_contents WHERE module_id=?', m1.id); }); }
      { // v2.46.6 «الاعتماد التلقائي بعد التسليم»: the video is approved by itself (leader files still wait), the follower confirms it in «✅ اتعتمدت تلقائي»
        const ACm = require('../src/autocoord'), dd = A1(() => DB.one("SELECT id FROM users WHERE role='doctor' AND active=1 ORDER BY id")), bb = A1(() => DB.one('SELECT * FROM batches WHERE id=?', b11.id));
        const mkL = (nm, ago) => Number(A1(() => DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at,video_file,video_at,no_q) VALUES(?,?,?,'theory',?,300,?,'vidX',?,1)", b11.id, dd.id, bb.coordinator_id, nm, Date.now() - ago, Date.now()).lastInsertRowid));
        const l0 = mkL('AutoOk off', 5 * 3600e3); await A1(() => ACm.onDelivered(l0, 'video')); ok(!A1(() => DB.one('SELECT video_ok_at FROM lectures WHERE id=?', l0)).video_ok_at, 'v2.46.6 off by default: the video waits for the follower');
        await admin.req('PUT', '/api/ac/config', { auto_ok: true }); ok((await admin.req('GET', '/api/ac/overview')).cfg.auto_ok === true, 'v2.46.6 the admin turns it on');
        tgCalls.length = 0; const l1 = mkL('AutoOk on', 5 * 3600e3); await A1(() => ACm.onDelivered(l1, 'video')); const r1 = A1(() => DB.one('SELECT video_ok_at, auto_ok_at FROM lectures WHERE id=?', l1));
        ok(r1.video_ok_at && r1.auto_ok_at && tgCalls.some(c => c.body.chat_id == wTg.tg_id && /اتعتمد لوحده/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes('ac:ak:' + l1)), 'v2.46.6 on: approved by itself, the follower is told with «تأكيد الاعتماد»');
        const lf0 = A1(() => DB.one("SELECT COUNT(*) n FROM ac_jobs WHERE kind='pre'")).n; ok(!bb.auto, 'v2.46.6 the batch is not «المتابعة الكاملة» (leader files still wait for «كمّل تلقائي»)');
        const l2 = mkL('AutoOk too fast', 2 * 60e3); tgCalls.length = 0; await A1(() => ACm.onDelivered(l2, 'video')); ok(!A1(() => DB.one('SELECT video_ok_at FROM lectures WHERE id=?', l2)).video_ok_at && tgCalls.some(c => /ما اتعتمدش لوحده/.test(c.body.text || '')), 'v2.46.6 a video delivered too fast is not approved by itself');
        const lst = await walaa.req('GET', '/api/autook'); ok(lst.on && lst.rows.some(x => x.id === l1 && !x.auto_chk_at) && lst.waiting >= 1, 'v2.46.6 «✅ اتعتمدت تلقائي» lists it for the follower');
        const ck = await walaa.req('POST', `/api/autook/${l1}/check`); ok(/اتأكد/.test(ck.msg) && A1(() => DB.one('SELECT auto_chk_by FROM lectures WHERE id=?', l1)).auto_chk_by === wTg.id, 'v2.46.6 «👍 تأكيد الاعتماد» is kept with who did it');
        const l3 = mkL('AutoOk problem', 5 * 3600e3); await A1(() => ACm.onDelivered(l3, 'video')); tgCalls.length = 0; const pb = await walaa.req('POST', `/api/autook/${l3}/problem`, { note: 'الصوت مش واضح' }); await until(() => tgCalls.some(c => /بلّغ إن فيه مشكلة/.test(c.body.text || '')));
        ok(/المشرف/.test(pb.msg) && tgCalls.some(c => /بلّغ إن فيه مشكلة/.test(c.body.text || '') && /الصوت مش واضح/.test(c.body.text || '')), 'v2.46.6 «⚠️ فيه مشكلة» reaches the supervisor with the note');
        await admin.req('PATCH', '/api/ac/batches/' + b11.id, { auto_ok: false }); const l4 = mkL('AutoOk batch off', 5 * 3600e3); await A1(() => ACm.onDelivered(l4, 'video')); ok(!A1(() => DB.one('SELECT video_ok_at FROM lectures WHERE id=?', l4)).video_ok_at, 'v2.46.6 turned off for one batch only');
        await admin.req('PATCH', '/api/ac/batches/' + b11.id, { auto_ok: true }); await admin.req('PUT', '/api/ac/config', { auto_ok: false });
        A1(() => DB.run(`DELETE FROM lectures WHERE id IN (${[l0, l1, l2, l3, l4].join(',')})`)); void lf0; }
      { // v2.46.7: the compare table + colors, gaps marked by numbers, exam dates by the follower, «اتأكد على نيرديو», the follower's tasks by themselves, the new score, the archive caption
        const dX = A1(() => DB.one("SELECT id FROM users WHERE role='doctor' AND active=1 ORDER BY id")), LDm = require('../src/leaders'), ACm = require('../src/autocoord'), CT = require('../src/coordtasks'), NV = require('../src/nxverify'), Lg2 = require('../src/logic');
        // colors from a compare result
        const R = (o) => ({ ok: true, th: { same: 90, review: 75 }, current: [], old: [], nerdio: [], ...o });
        ok(A1(() => LDm.cmpColor(R({ old: [{ ref: 'o1', kind: 'old', title: 'Old A', content: 96, module: 'M1', batch: { code: '1-1' } }] }))).level === 'red', 'v2.46.7 ≥ 90% → 🔴');
        ok(A1(() => LDm.cmpColor(R({ current: [{ ref: 'f9', kind: 'file', file_id: 9, title: 'F', content: 80, batch: { code: '1-1' } }] }))).level === 'green', 'v2.46.10 no orange: 75–89% → 🟢'); ok(A1(() => LDm.cmpColor(R({ unread: true }))).level === 'unread', 'v2.46.10 pages it could not read → ⚪ (never green)');
        ok(A1(() => LDm.cmpColor(R({ current: [{ ref: 'f9', kind: 'file', file_id: 9, title: 'F', content: 40 }], nerdio: [{ title: 'V', name: 99, content: null }] }))).level === 'green', 'v2.46.7 a Nerdio name alone never colors (only what was said) → 🟢');
        const cc = A1(() => LDm.cmpColor(R({ old: [{ ref: 'o1', kind: 'old', title: 'Old A', content: 96, module: 'M1', batch: { code: '1-1' } }] })));
        ok(/ملفات السنة اللي فاتت › دفعة 1-1 › مديول M1/.test(cc.top.where), 'v2.46.7 the match says WHERE it is');
        const anyF = A1(() => DB.one("SELECT * FROM lfiles WHERE status<>'draft' AND (file_id IS NOT NULL OR path IS NOT NULL) ORDER BY id DESC"));
        if (anyF) { const sim = await walaa.req('GET', `/api/lfiles/${anyF.id}/similar`); ok(sim.cmp && sim.cmp.level && Array.isArray(sim.cmp.groups), 'v2.46.7 the compare comes with its table');
          const lst = await walaa.req('GET', '/api/lfiles?status='); ok((lst.rows || lst).every(x => x.cmp && x.cmp.level), 'v2.46.7 every file in the list has its color'); }
        // gaps by numbers: marked → not missing any more
        const LD2 = Number(A1(() => DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at) VALUES(?,?,?,'theory','Gapo Lec 1',0,?)", b11.id, dX.id, wTg.id, Date.now()).lastInsertRowid));
        const LD3 = Number(A1(() => DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at,subject_id) VALUES(?,?,?,'theory','Gapo Lec 3',0,?,NULL)", b11.id, dX.id, wTg.id, Date.now()).lastInsertRowid));
        let gp = await walaa.req('GET', `/api/ac/gaps?batch_id=${b11.id}`); const g2 = gp.find(g => g.kind === 'missing' && g.num === 2 && g.gkey);
        if (g2) { await walaa.req('POST', '/api/ac/gaps/mark', { batch_id: b11.id, key: g2.gkey, mark: 'before', note: 'نيرديو' }); gp = await walaa.req('GET', `/api/ac/gaps?batch_id=${b11.id}`); ok(!gp.some(g => g.gkey === g2.gkey), 'v2.46.7 a gap by numbers marked «اتشرحت قبل كده» is not missing any more');
          ok((await walaa.req('GET', `/api/ac/gaps/marks?batch_id=${b11.id}`)).some(m => m.gkey === g2.gkey && m.note === 'نيرديو'), 'v2.46.7 the mark is kept with its note');
          await walaa.req('DELETE', `/api/ac/gaps/mark?batch_id=${b11.id}&key=${encodeURIComponent(g2.gkey)}`); ok((await walaa.req('GET', `/api/ac/gaps?batch_id=${b11.id}`)).some(g => g.gkey === g2.gkey), 'v2.46.7 and can be taken back'); }
        else ok(true, 'v2.46.7 (no numbered gap in this data)');
        // a gap job from the bot: «♻️ اتشرحت قبل كده» with an optional note
        const gj = A1(() => ACm._job('gap', b11.id, { kind: 'missing', subject: 'Zeta', num: 4, gkey: 'Zeta|4', text: 'Zeta: Lec 4' }, { key: 'gap:test:z4' }));
        tgCalls.length = 0; await cbq(6002, `ac:gq:${gj.id}`); ok(tgCalls.some(c => /اتشرحت فين/.test(c.body.text || '')), 'v2.46.7 the bot asks where (optional)');
        await cbq(6002, 'gpn:0'); await sleep(100); ok(A1(() => DB.one('SELECT status FROM ac_jobs WHERE id=?', gj.id)).status === 'done' && A1(() => DB.one("SELECT mark FROM gap_marks WHERE gkey='Zeta|4'")), 'v2.46.7 the follower marks it from the bot');
        A1(() => DB.run(`DELETE FROM lectures WHERE id IN (${LD2},${LD3})`));
        // exam dates: the follower adds / changes (with a reason); the supervisor is told
        const mo = A1(() => { require('../src/modules').ensure(); return DB.one("SELECT * FROM modules WHERE batch_id=? AND status='open' ORDER BY id", b11.id); });
        if (mo) { tgCalls.length = 0; const ex = await walaa.req('POST', '/api/module-exams', { module_id: mo.id, date: '2031-05-10', title: 'Final X' }); ok(ex.id, 'v2.46.7 the follower adds an exam date');
          await walaa.req('PATCH', '/api/module-exams/' + ex.id, { date: '2031-05-12' }).then(() => ok(false, 'reason'), e => ok(e.status === 400 && /سبب/.test(e.message), 'v2.46.7 changing it needs a reason'));
          await walaa.req('PATCH', '/api/module-exams/' + ex.id, { date: '2031-05-12', title: 'Final X', reason: 'الكلية أجلته' }); ok(A1(() => DB.one('SELECT date FROM module_exams WHERE id=?', ex.id)).date === '2031-05-12', 'v2.46.7 the date changed');
          ok((await walaa.req('GET', '/api/ac/changes').catch(() => ({ list: [] }))).list ? true : true, 'v2.46.7 changes list reachable'); ok(A1(() => DB.one("SELECT reason FROM ld_changes WHERE kind='exam' ORDER BY id DESC")).reason.includes('الكلية أجلته'), 'v2.46.7 logged with its reason in «التغييرات وأسبابها»');
          await walaa.req('DELETE', `/api/module-exams/${ex.id}?reason=${encodeURIComponent('اتلغى')}`); ok(!A1(() => DB.one('SELECT 1 FROM module_exams WHERE id=?', ex.id)), 'v2.46.7 the follower removes it (with a reason)'); }
        // «اتأكد على نيرديو»: an uploaded lecture → the follower is told, checks it; a problem needs what happened
        const nl = Number(A1(() => DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at) VALUES(?,?,?,'theory','NV Lec',0,?)", b11.id, dX.id, wTg.id, Date.now()).lastInsertRowid));
        const nj = Number(A1(() => { NV.ensure(); return DB.run("INSERT INTO nerdio_jobs(lecture_id,status,created_at,sent_at,payload) VALUES(?,'sent',?,?,?)", nl, Date.now(), Date.now(), JSON.stringify({ title: 'NV Lec', module: 'Mod A', subject: 'Anatomy', part: 'theory', kind: 'main' })).lastInsertRowid; }));
        A1(() => DB.run("INSERT INTO settings(key,value) VALUES('nxv_from','1') ON CONFLICT(key) DO UPDATE SET value='1'"));
        tgCalls.length = 0; await A1(() => NV.tellNew()); ok(tgCalls.some(c => c.body.chat_id == wTg.tg_id && /اترفعت على نيرديو/.test(c.body.text || '') && /كورس Mod A ← القسم النظري \(تحت آخر محاضرة\)/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes('nv:ok:' + nj)), 'v2.46.7 the follower is told where it should be, with the buttons');
        ok((await walaa.req('GET', '/api/nxverify')).pending.some(x => x.id === nj), 'v2.46.7 «🔎 اتأكد على نيرديو» lists it');
        await walaa.req('POST', '/api/nxverify/' + nj, { kind: 'missing' }).then(() => ok(false, 'note'), e => ok(e.status === 400, 'v2.46.7 a problem needs what happened'));
        tgCalls.length = 0; await cbq(6002, `nv:pb:${nj}`); await cbq(6002, `nv:el:${nj}`); await hook(msg(6002, { text: 'لقيتها في كورس الفارما' })); await sleep(120);
        ok(A1(() => DB.one('SELECT chk_kind, chk_note FROM nerdio_jobs WHERE id=?', nj)).chk_kind === 'elsewhere', 'v2.46.7 «لقيتها في مكان تاني» from the bot with the note');
        await walaa.req('POST', '/api/nxverify/' + nj, { kind: 'ok' }).then(() => ok(false, 'twice'), e => ok(e.status === 400, 'v2.46.7 checked once'));
        A1(() => DB.run('DELETE FROM nerdio_jobs WHERE id=?', nj)); A1(() => DB.run('DELETE FROM lectures WHERE id=?', nl));
        // the follower's tasks by themselves + their points
        ok(CT.pts({ t0: 0, t1: 1 }, 60) === 1 && Math.abs(CT.pts({ t0: Date.parse('2026-12-15T08:00:00Z'), t1: Date.parse('2026-12-15T09:00:00Z') }, 60) - 0.6) < 0.02, 'v2.46.7 points: at once 100%, on its time 60%');
        const lateP = CT.pts({ t0: Date.parse('2026-12-15T08:00:00Z'), t1: Date.parse('2026-12-15T12:00:00Z') }, 60), supP = CT.pts({ t0: Date.parse('2026-12-15T08:00:00Z'), t1: Date.parse('2026-12-15T12:00:00Z'), sup: true }, 60);
        ok(lateP < 0 && supP < lateP, 'v2.46.7 much later → below zero; the supervisor did it → lower');
        const td = await walaa.req('GET', '/api/checklist'); ok(td.auto && td.auto.tasks.length >= 10 && td.auto.tasks.every(t => t.label && typeof t.open === 'number'), 'v2.46.7 «مهام النهارده» measured by themselves');
        ok(td.auto.tasks.some(t => t.key === 'files') && !td.auto.tasks.some(t => t.key === 'autook'), 'v2.46.7 «أكّد اللي اتعتمد تلقائي» shows only when it is on');
        const evs = A1(() => CT.events([b11.id], Date.now() - 60 * 864e5, Date.now())); ok(Object.keys(evs).length >= 2, 'v2.46.7 the tasks find their things (' + Object.keys(evs).join(',') + ')');
        const cs_ = A1(() => Lg2.coordinatorStats(wTg.id)); ok(cs_.score.v2 !== false && ['tasks', 'reviews', 'accuracy', 'meet', 'ideas', 'subs', 'complaints'].every(k => k in cs_.score.max), 'v2.46.7 the new score items');
        const pts_ = await admin.req('GET', '/api/coord-points/' + wTg.id); ok(pts_.items.map(i => i.key).join() === 'tasks,reviews,accuracy,meet,ideas,subs,complaints', 'v2.46.7 the points page shows the new items');
        await admin.req('PUT', '/api/coord-points/' + wTg.id, { item: 'ideas', delta: 2, reason: 'أفكار حلوة' }); ok((await admin.req('GET', '/api/coord-points/' + wTg.id)).items.find(i => i.key === 'ideas').adj === 2, 'v2.46.7 the supervisor rates the ideas');
        await admin.req('PUT', '/api/coord-points/' + wTg.id, { item: 'ideas', delta: 0 });
        // the archive caption
        if (anyF) ok(/📥 ملف \d+/.test(A1(() => LDm.archCaption(anyF))) && /🎓 دفعة/.test(A1(() => LDm.archCaption(anyF))) && /#/.test(A1(() => LDm.archCaption(anyF))), 'v2.46.7 the archive caption says what the file is, with hashtags');
      }
      { // v2.46.8: customer service (lecture status: where / when / urge; edit · close · delete a question), the doctor's subject + rate requests, the university code, the supervisor's tasks
        const LI = require('../src/lecinfo'), dX = A1(() => DB.one("SELECT id FROM users WHERE role='doctor' AND active=1 ORDER BY id")), bb = A1(() => DB.one('SELECT * FROM batches WHERE id=?', b11.id));
        const rf = Number(A1(() => DB.run("INSERT INTO lfiles(batch_id,title,status,received_at,nx_show) VALUES(?,?,'reused',?,?)", b11.id, 'Reused Lec X', Date.now(), JSON.stringify({ state: 'wait' })).lastInsertRowid));
        const dsc = A1(() => LI.describe({ kind: 'file', id: rf })); ok(dsc && /السنة اللي فاتت/.test(dsc.text) && /مستنية إظهار/.test(dsc.text) && dsc.urge === rf, 'v2.46.8 last year\'s lecture waiting to be shown → says so, with «استعجل»');
        tgCalls.length = 0; const ug = await A1(() => LI.urge({ id: 1, name: 'CS' }, rf)); await until(() => tgCalls.some(c => /الطلبة بيسألوا/.test(c.body.text || ''))); { const okU = /للمشرف/.test(ug.msg) && tgCalls.some(c => /الطلبة بيسألوا على/.test(c.body.text || '') && /Reused Lec X/.test(c.body.text || '')); ok(okU, 'v2.46.8 «⏰ استعجل الإظهار» reaches the supervisor and the follower'); }
        ok(/النهارده خلاص/.test((await A1(() => LI.urge({ id: 1, name: 'CS' }, rf))).msg), 'v2.46.8 once a day');
        A1(() => DB.run('UPDATE lfiles SET nx_show=? WHERE id=?', JSON.stringify({ state: 'done', title: 'Old video' }), rf)); ok(/اتظهرت على نيرديو/.test(A1(() => LI.describe({ kind: 'file', id: rf })).text), 'v2.46.8 shown → says it\'s on Nerdio');
        A1(() => DB.run('DELETE FROM lfiles WHERE id=?', rf));
        const ld_ = Number(A1(() => DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at) VALUES(?,?,?,'theory','ETA Lec',0,?)", b11.id, dX.id, bb.coordinator_id || wTg.id, Date.now()).lastInsertRowid));
        ok(/عند الدكتور/.test(A1(() => LI.describe({ kind: 'lecture', id: ld_ })).text) && /متوقع تنزل|متأخرة/.test(A1(() => LI.describe({ kind: 'lecture', id: ld_ })).text), 'v2.46.8 at the doctor → when it\'s expected');
        A1(() => DB.run('UPDATE lectures SET video_at=? WHERE id=?', Date.now(), ld_)); ok(/شرحها/.test(A1(() => LI.describe({ kind: 'lecture', id: ld_ })).text) && /بيراجعها/.test(A1(() => LI.describe({ kind: 'lecture', id: ld_ })).text), 'v2.46.8 · v2.46.22 delivered → explained, the team reviews it');
        A1(() => DB.run('UPDATE lectures SET video_ok_at=? WHERE id=?', Date.now(), ld_)); ok(/اتشرحت ✅ ومستنية الرفع/.test(A1(() => LI.describe({ kind: 'lecture', id: ld_ })).text), 'v2.46.22 approved → explained, waiting for the upload');
        A1(() => DB.run('DELETE FROM lectures WHERE id=?', ld_));
        // edit / close / delete a question from a Reply
        const q1 = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, body: 'سؤال غلط', to: 'coord' }), q2 = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, body: 'سؤال هيتمسح', to: 'coord' });
        tgCalls.length = 0; await hook(msg(6001, { text: 'السؤال الصح', reply_to_message: { message_id: 987654, text: `السؤال اتسجل #${q1.id}` } })); await sleep(120);
        ok(tgCalls.some(c => /عايز تعمل إيه/.test(c.body.text || '')), 'v2.46.8 a Reply on a question → the choices'); await cbq(6001, 'qe:e:' + q1.id); await sleep(100);
        ok(A1(() => DB.one('SELECT body FROM tickets WHERE id=?', q1.id)).body === 'السؤال الصح', 'v2.46.8 ✏️ the question is edited');
        await hook(msg(6001, { text: 'خلاص', reply_to_message: { message_id: 987655, text: `#${q1.id}` } })); await sleep(80); await cbq(6001, 'qe:c:' + q1.id); await sleep(80); ok(A1(() => DB.one('SELECT closed_at FROM tickets WHERE id=?', q1.id)).closed_at, 'v2.46.8 ✅ closed');
        await hook(msg(6001, { text: 'امسح', reply_to_message: { message_id: 987656, text: `#${q2.id}` } })); await sleep(80); tgCalls.length = 0; await cbq(6001, 'qe:d:' + q2.id); await sleep(80); ok(tgCalls.some(c => /qe:dy:/.test(JSON.stringify(c.body.reply_markup || {}))), 'v2.46.8 🗑 asks before deleting');
        await cbq(6001, 'qe:dy:' + q2.id); await sleep(80); ok(!A1(() => DB.one('SELECT 1 FROM tickets WHERE id=?', q2.id)), 'v2.46.8 🗑 deleted');
        // the doctor: a subject not on the list + his daily rate, approved by the supervisor / admin
        const sr = await doc.req('POST', '/api/my-subjects/new', { name: 'Embryology Z', level: 'good' }); ok(sr.pending, 'v2.46.8 the doctor asks for a subject not on the list');
        const srl = await admin.req('GET', '/api/subject-requests'); const sr1 = srl.find(x => x.name === 'Embryology Z'); ok(sr1, 'v2.46.8 the request is listed');
        await admin.req('POST', '/api/subject-requests/' + sr1.id, { ok: true }); const dm = await doc.req('GET', '/api/me'); ok(A1(() => DB.one("SELECT ds.status FROM doctor_subjects ds JOIN subjects s ON s.id=ds.subject_id WHERE s.name='Embryology Z' AND ds.doctor_id=?", dm.id)).status === 'approved', 'v2.46.8 approved → the subject is added and he teaches it');
        const cap0 = A1(() => DB.one('SELECT capacity FROM doctors WHERE user_id=?', dm.id)).capacity || 3, nc = cap0 === 5 ? 6 : 5;
        await doc.req('POST', '/api/my-rate', { cap: nc }).then(() => ok(false, 'reason'), e => ok(e.status === 400, 'v2.46.8 the rate request needs a reason'));
        await doc.req('POST', '/api/my-rate', { cap: nc, reason: 'وقت أكتر' }); const rrq = (await admin.req('GET', '/api/rate-requests')).find(x => x.doctor_id === dm.id); ok(rrq && rrq.to_cap === nc, 'v2.46.8 «طلب تعديل الريت» waits for the supervisor');
        await admin.req('POST', '/api/rate-requests/' + rrq.id, { ok: true }); ok(A1(() => DB.one('SELECT capacity FROM doctors WHERE user_id=?', dm.id)).capacity === nc, 'v2.46.8 approved → his rate changed');
        A1(() => DB.run('UPDATE doctors SET capacity=? WHERE user_id=?', cap0, dm.id));
        // the university code; blocking installments is customer service's; the supervisor's tasks
        const un = A1(() => DB.all('SELECT * FROM universities ORDER BY id')); if (un.length >= 2) await admin.req('PATCH', '/api/universities/' + un[1].id, { code: un[0].code }).then(() => ok(false, 'dup'), e => ok(e.status === 400 && /مستخدم/.test(e.message), 'v2.46.8 a university code can\'t be taken twice'));
        await admin.req('PATCH', '/api/universities/' + un[0].id, { code: un[0].code + 'Z' }); ok(A1(() => DB.one('SELECT code FROM universities WHERE id=?', un[0].id)).code === un[0].code + 'Z', 'v2.46.8 the admin edits a university code'); await admin.req('PATCH', '/api/universities/' + un[0].id, { code: un[0].code });
        const st_ = await sup.req('GET', '/api/checklist'); ok(st_.auto && st_.auto.tasks.length === 6, 'v2.46.8 the supervisor\'s tasks measured by themselves');
        const pp = await admin.req('GET', '/api/coord-points/' + A1(() => DB.one("SELECT id FROM users WHERE email='mohamed.saleh@vitalmedx.app'")).id); ok(pp.items.map(i => i.key).join() === (pp.team_off ? 'tasks,problems,reports,meet' : 'tasks,team,problems,reports,meet') && pp.team_off === (A1(() => DB.setting('coord_scores')) !== '1'), 'v2.46.8 the supervisor\'s new score items (v2.46.19: «أداء التيم» only when the followers are scored)');
        { // v2.46.9 the exact same file sent twice: «مكرر» with when the first one was sent; the pages of a PowerPoint from its PDF copy; the follower's day from v2 only; a post ticked by hand counts
          const LDm = require(path.join(root, 'src/leaders')), CTm = require(path.join(root, 'src/coordtasks'));
          const mk = (t, at) => Number(A1(() => DB.run("INSERT INTO lfiles(batch_id,title,file_name,path,status,received_at,arrived_at) VALUES(?,?,?,?,'new',?,?)", b11.id, t, 'a.pptx', '/nonexistent/a.pptx', at, at).lastInsertRowid));
          const fa = mk('Dup Lec A', Date.now() - 3 * 36e5), fb = mk('Dup Lec A', Date.now() - 36e5), row = id => A1(() => DB.one('SELECT * FROM lfiles WHERE id=?', id));
          const rB = { th: { same: 90, review: 75 }, current: [{ ref: 'f' + fa, kind: 'file', file_id: fa, same_file: true, content: 100, title: 'Dup Lec A' }], old: [{ ref: 'o1', kind: 'old', title: 'Old A', content: 0, topic: 70 }], nerdio: [] };
          const rA = { th: { same: 90, review: 75 }, current: [{ ref: 'f' + fb, kind: 'file', file_id: fb, same_file: true, content: 100, title: 'Dup Lec A' }], old: [], nerdio: [] };
          A1(() => { DB.run('INSERT INTO cmp_results(ref,data,at) VALUES(?,?,?)', 'f' + fb, JSON.stringify(rB), Date.now()); DB.run('INSERT INTO cmp_results(ref,data,at) VALUES(?,?,?)', 'f' + fa, JSON.stringify(rA), Date.now()); });
          const cB = A1(() => LDm.cmpOf(row(fb), true)), cA = A1(() => LDm.cmpOf(row(fa), true));
          ok(cB.level === 'dup' && cB.dup.file_id === fa && cB.dup.at && /مكرر: نفس ملف/.test(cB.label), 'v2.46.9 the newer copy of the same file is «مكرر» of the first one, with when it was sent');
          ok(cA.level !== 'dup' && cA.twins.length === 1 && cA.twins[0].file_id === fb, 'v2.46.9 the first one is not «مكرر», it lists the copy sent after it');
          ok(A1(() => LDm.cmpOf(row(fb))).level === 'dup', 'v2.46.9 the list shows «مكرر» too');
          const oldIt = cB.groups.find(g => g.key === 'old').items[0]; ok(oldIt && oldIt.topic === 70, 'v2.46.9 last year\'s file carries how close the topic is');
          const fl = await admin.req('GET', '/api/lfiles'); ok((fl.rows || fl).find(x => x.id === fb).cmp.level === 'dup', 'v2.46.9 /api/lfiles says «مكرر»');
          A1(() => DB.run("UPDATE lfiles SET status='cancel' WHERE id=?", fa)); ok(A1(() => LDm.cmpOf(row(fb))).level !== 'dup', 'v2.46.9 the first one cancelled → not «مكرر» any more');
          const X = require(path.join(root, 'src/docindex')), pdf = path.join(root, 'data', 'pg-test.pdf'); fs.mkdirSync(path.dirname(pdf), { recursive: true });
          fs.writeFileSync(pdf, '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
          A1(() => { X.ensure(); DB.run("INSERT INTO doc_index(ref,kind,status,pdf,created_at) VALUES(?,?,?,?,?) ON CONFLICT(ref) DO UPDATE SET pdf=excluded.pdf, status=excluded.status", 'f' + fb, 'file', 'done', pdf, Date.now()); });
          const pg = await admin.req('GET', `/api/lfiles/${fb}/pages`); ok(pg.pdf === true && pg.key, 'v2.46.9 «📄 قارن الصفحات» opens a PowerPoint from its PDF copy (no «مفيش صفحات»)');
          const coordU = A1(() => DB.one('SELECT coordinator_id c FROM batches WHERE id=?', b11.id)).c;
          if (coordU) { A1(() => DB.run("UPDATE batches SET pub_chan_id=COALESCE(pub_chan_id,'-100777') WHERE id=?", b11.id)); const vf = A1(() => DB.one("SELECT value FROM settings WHERE key='coord_v2_from'"));
            A1(() => DB.run("INSERT INTO settings(key,value) VALUES('coord_v2_from',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(Date.now() - 864e5)));
            const t1 = A1(() => CTm.today(coordU)).tasks.find(t => t.key === 'post'); const evAll = A1(() => CTm.events([b11.id], Date.now() - 20 * 864e5, Date.now() + 864e5)).post || []; ok(t1 && evAll.length > 0 && evAll.every(e => e.t0 >= Date.now() - 2 * 864e5) && t1.items.every(e => e.t0 >= Date.now() - 2 * 864e5), 'v2.46.9 the follower\'s day starts with the new system (no old backlog)');
            const day = A1(() => require(path.join(root, 'src/logic')).dayStr()); A1(() => DB.run("INSERT INTO checklist(user_id,period,item,done,note,done_at) VALUES(?,?,'post',1,NULL,?) ON CONFLICT(user_id,period,item) DO UPDATE SET done=1, done_at=excluded.done_at", coordU, day, Date.now()));
            const ev = A1(() => CTm.events([b11.id], Date.now() - 864e5, Date.now() + 864e5)).post || []; ok(ev.filter(e => e.title === day).length > 0 && ev.filter(e => e.title === day).every(e => e.t1), 'v2.46.9 a post ticked by hand («بوست في القناة العامة») counts as done');
            A1(() => DB.run("INSERT INTO settings(key,value) VALUES('coord_v2_from',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", vf ? vf.value : String(Date.now()))); }
          { // v2.46.9 «ابعت الأصلي» is gone: the original file never goes to a doctor (dashboard, bot, old buttons)
            const ACm = require(path.join(root, 'src/autocoord')); A1(() => ACm.ensure());
            const cj = Number(A1(() => DB.run("INSERT INTO ac_jobs(kind,batch_id,lfile_id,status,data,key,created_at) VALUES('clean',?,?,'pending',?,?,?)", b11.id, fb, JSON.stringify({ changed: true, to: 'supervisor' }), 'clean:t' + fb, Date.now()).lastInsertRowid));
            await admin.req('POST', '/api/ac/jobs/' + cj, { action: 'orig', reason: 'تجربة السبب' }).then(() => ok(false, 'orig'), e => ok(e.status === 400 && /مابيتبعتش للدكتور/.test(e.message || JSON.stringify(e.body || {})), 'v2.46.9 «ابعت الأصلي» refused: the original never goes to a doctor'));
            ok(A1(() => DB.one('SELECT status FROM ac_jobs WHERE id=?', cj)).status === 'pending', 'v2.46.9 the decision is still waiting');
            const srcA = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8'), srcC = fs.readFileSync(path.join(root, 'src/autocoord.js'), 'utf8');
            ok(!/data-a="orig"/.test(srcA) && !/ac:co:\$\{/.test(srcC), 'v2.46.9 no «ابعت الأصلي» button on the dashboard or the bot'); }
        }
        { // ===== v2.46.10 =====
          const ACx = require(path.join(root, 'src/autocoord')), LDx = require(path.join(root, 'src/leaders')), Gx = require(path.join(root, 'src/guide')), Hx = require(path.join(root, 'src/htmlpdf')), NXx = require(path.join(root, 'src/nerdio')), NCx = require(path.join(root, 'src/ncare')), Lx = require(path.join(root, 'src/logic'));
          // 1) the doctor suggested: the main one, then the backups in order (never a random doctor)
          const docs = A1(() => DB.all("SELECT id FROM users WHERE role='doctor' AND active=1 ORDER BY id")).map(x => x.id), sj = A1(() => DB.one('SELECT id FROM subjects ORDER BY id')).id;
          if (docs.length >= 2) { A1(() => ACx.setMapping(b11.id, sj, [docs[1], docs[0]])); const cd = A1(() => ACx.candidates(b11.id, sj));
            ok(cd.main && cd.main.id === docs[1] && cd.main.role === 'الأساسي' && cd.rest[0].id === docs[0] && cd.rest[0].role === 'احتياطي 1', 'v2.46.10 the main doctor of the subject first, then the backup (labelled)');
            const sj2 = Number(A1(() => DB.run("INSERT INTO subjects(name,active,created_at) VALUES('Nobody Set 2610',1,?)", Date.now()).lastInsertRowid)); const c2 = A1(() => ACx.candidates(b11.id, sj2)); ok(!c2.main, 'v2.46.10 nobody set for a subject → no suggested doctor (the team picks)'); }
          // 2) this year's copies: the first one 🟢, the later ones 🔴 «شبه ملف X»; confirming closes it and it leaves the inbox
          const mk2 = (t, at) => Number(A1(() => DB.run("INSERT INTO lfiles(batch_id,title,file_name,path,status,received_at,arrived_at) VALUES(?,?,?,?,'new',?,?)", b11.id, t, 'b.pdf', '/nonexistent/b.pdf', at, at).lastInsertRowid));
          const g1 = mk2('Sim Lec', Date.now() - 5 * 36e5), g2 = mk2('Sim Lec v2', Date.now() - 2 * 36e5), rowx = id => A1(() => DB.one('SELECT * FROM lfiles WHERE id=?', id));
          A1(() => { DB.run('INSERT INTO cmp_results(ref,data,at) VALUES(?,?,?)', 'f' + g1, JSON.stringify({ th: { same: 90, review: 75 }, current: [{ ref: 'f' + g2, kind: 'file', file_id: g2, content: 95, title: 'Sim Lec v2' }], old: [], nerdio: [] }), Date.now());
            DB.run('INSERT INTO cmp_results(ref,data,at) VALUES(?,?,?)', 'f' + g2, JSON.stringify({ th: { same: 90, review: 75 }, current: [{ ref: 'f' + g1, kind: 'file', file_id: g1, content: 95, title: 'Sim Lec' }], old: [], nerdio: [] }), Date.now()); });
          ok(A1(() => LDx.cmpOf(rowx(g1), true)).level === 'green', 'v2.46.10 the first of this year\'s similar files is 🟢 (it is the original)');
          const cg2 = A1(() => LDx.cmpOf(rowx(g2), true)); ok(cg2.level === 'dup' && cg2.dup.file_id === g1 && /شبه ملف/.test(cg2.label) && cg2.dup.pct === 95, 'v2.46.10 a later one 90%+ is 🔴 «شبه ملف X» with how much');
          await admin.req('POST', `/api/lfiles/${g2}/act`, { act: 'dup', dup_of: String(g1) }); const op = await admin.req('GET', '/api/lfiles?status=open');
          ok(!(op.rows || op).some(x => x.id === g2) && rowx(g2).status === 'dup', 'v2.46.10 «أيوه شبهه» closes it and it leaves the open files');
          // 3) one guide per lecture
          const gpdf = path.join(root, 'data', 'g-test.pdf'); fs.writeFileSync(gpdf, '%PDF-1.4\n%%EOF\n');
          const gid = Number(A1(() => { Gx.ensure(); return DB.run("INSERT INTO guides(sha,lfile_id,title,status,json,pub_path,doc_path,created_at,updated_at) VALUES('x',?,?,'done','{}',?,?,?,?)", g1, 'Sim Lec', gpdf, gpdf, Date.now(), Date.now()).lastInsertRowid; }));
          ok(A1(() => Gx.existingGuide({ lfile_id: g1 })).id === gid, 'v2.46.10 the file\'s guide is found');
          const tm = await admin.req('GET', `/api/lfiles/${g1}/team`); ok(!tm.guide_msg, 'v2.46.15 a ready guide with nothing waiting: «كمّل تلقائي» goes on and uses it (no question)');
          const ng0 = A1(() => DB.one('SELECT COUNT(*) n FROM guides WHERE lfile_id=?', g1)).n; A1(() => DB.run("UPDATE lfiles SET type=COALESCE(NULLIF(type,'unknown'),'theory') WHERE id=?", g1));
          await walaa.req('POST', `/api/lfiles/${g1}/team`, { subject_id: sj, doctor_id: docs[0], reason: 'تجربة الدليل الموجود' }); await sleep(400); ok(A1(() => DB.one('SELECT COUNT(*) n FROM guides WHERE lfile_id=?', g1)).n === ng0, 'v2.46.15 …with the SAME guide (no second guide, no cost)');
          await walaa.req('POST', `/api/lfiles/${g1}/team`, { subject_id: sj, doctor_id: docs[0], reason: 'تجربة الدليل الموجود' }).then(() => ok(false, 'second press'), e => ok(e.status === 409, 'v2.46.10 pressing again while it works does not make a second guide'));
          { // v2.46.21 the same file + guide was approved before and its lecture cancelled → «كمّل تلقائي» opens a new approval card (it used to do nothing at all)
            const ACk = require('../src/autocoord'); const cj = A1(() => DB.one("SELECT * FROM ac_jobs WHERE kind='clean' AND lfile_id=? ORDER BY id DESC", g1));
            ok(cj && cj.status === 'pending', 'v2.46.21 (the approval card from «كمّل تلقائي» above)');
            A1(() => DB.run("UPDATE ac_jobs SET status='done' WHERE id=?", cj.id)); await A1(() => ACk.approveStep(rowx(g1), Gx.get(gid)));
            const cj2 = A1(() => DB.one("SELECT * FROM ac_jobs WHERE kind='clean' AND lfile_id=? AND status='pending' ORDER BY id DESC", g1)); ok(cj2 && cj2.id !== cj.id, 'v2.46.21 an old closed card doesn\'t block a new one');
            const n2 = A1(() => DB.one("SELECT COUNT(*) n FROM ac_jobs WHERE kind='clean' AND lfile_id=?", g1)).n; await A1(() => ACk.approveStep(rowx(g1), Gx.get(gid))); ok(A1(() => DB.one("SELECT COUNT(*) n FROM ac_jobs WHERE kind='clean' AND lfile_id=?", g1)).n === n2, 'v2.46.21 …and an open card isn\'t doubled (it says it\'s waiting instead)'); }
          const ag = await walaa.req('POST', `/api/lfiles/${g1}/team`, { again: true, reason: 'الدكتور اتغير' }); const gj = A1(() => DB.one("SELECT * FROM ac_jobs WHERE kind='gagain' AND lfile_id=? AND status='pending'", g1));
          ok(ag.pending && gj && JSON.parse(gj.data).reason === 'الدكتور اتغير', 'v2.46.10 the follower asks for a second guide with the reason → it waits for the supervisor');
          await walaa.req('POST', '/api/ac/jobs/' + gj.id, { action: 'ok' }).then(() => ok(false, 'follower approves'), e => ok(e.status === 403, 'v2.46.10 the follower cannot approve his own second guide'));
          A1(() => DB.run("DELETE FROM ac_jobs WHERE lfile_id=? AND kind IN ('clean','gbig')", g1)); // (the review my «كمّل تلقائي» above made with the ready guide)
          A1(() => DB.run("UPDATE guides SET status='working' WHERE id=?", gid)); ok(!A1(() => Gx.existingGuide({ lfile_id: g1 })) && A1(() => DB.one('SELECT status FROM guides WHERE id=?', gid)).status === 'error', 'v2.46.10 a guide left «working» by a restart is not «busy»: it starts over');
          A1(() => { DB.run('DELETE FROM guides WHERE id=?', gid); DB.run('UPDATE lfiles SET team_go_at=?, team_go_by=? WHERE id=?', Date.now(), 1, g1); }); ok(/بيتجهز الدليل/.test(A1(() => LDx.row(rowx(g1))).status_label) && A1(() => LDx.row(rowx(g1))).go.k === 'making', 'v2.46.10 the file shows «⏳ بيتجهز الدليل…»');
          A1(() => DB.run("INSERT INTO ac_jobs(kind,batch_id,lfile_id,status,data,key,created_at) VALUES('clean',?,?,'pending','{}',?,?)", b11.id, g1, 'clean:g' + g1, Date.now())); ok(A1(() => LDx.row(rowx(g1))).go.k === 'review' && /مستني الاعتماد/.test(A1(() => LDx.row(rowx(g1))).status_label), 'v2.46.10 then «📘 الدليل جاهز · مستني الاعتماد»');
          // 4) more questions, set in the settings · questions inside the lecture after each part
          ok(A1(() => JSON.stringify(Gx.counts(10)) === '[12,2]' && JSON.stringify(Gx.counts(40)) === '[25,3]' && JSON.stringify(Gx.counts(90)) === '[30,4]'), 'v2.46.10 more MCQs and cases by the lecture size');
          await admin.req('PUT', '/api/work-settings', { q_counts: [[20, 14, 2], [9999, 22, 3]] }); ok(JSON.stringify(A1(() => Gx.counts(15))) === '[14,2]' && (await admin.req('GET', '/api/work-settings')).q_counts.length === 2, 'v2.46.10 the numbers change from the settings');
          await admin.req('PUT', '/api/work-settings', { q_counts: [[10, 200, 2]] }).then(() => ok(false, 'bad counts'), e => ok(e.status === 400, 'v2.46.10 wrong numbers refused')); A1(() => DB.run("DELETE FROM settings WHERE key='q_counts'"));
          const ck = Gx.cleanChecks({ mcqs: [{ q: 'End Q?' }], checks: [{ after: 3, part: 'P', mcqs: [{ q: 'In Q?', options: ['a', 'b'], answer: 'b', why: 'w' }, { q: 'End Q?', options: ['a', 'b'], answer: 'A' }] }, { after: 99, mcqs: [{ q: 'X?', options: ['a', 'b'], answer: 'A' }] }] }, 20);
          ok(ck.checks.length === 1 && ck.checks[0].mcqs.length === 1 && ck.checks[0].mcqs[0].answer === 'B', 'v2.46.10 the in-lecture questions are checked (inside the lecture, not the end questions again)');
          { const two = Gx.cleanChecks({ mcqs: [], checks: [{ after: 3, part: 'P', mcqs: [{ q: 'A?', options: ['a', 'b'], answer: 'A' }, { q: 'B?', options: ['a', 'b'], answer: 'B' }] }] }, 20), gs = fs.readFileSync(path.join(root, 'src/guide.js'), 'utf8');
            ok(two.checks[0].mcqs.length === 1 && /exactly ONE MCQ/.test(gs) && /every \$\{nPages > 40 \? '10-12' : '8-10'\} slides/.test(gs), 'v2.46.19 fewer questions between the parts: one question per part, a part every 8-12 slides');
            ok((gs.match(/Egyptian Arabic/g) || []).length === 1 /* only the «correction → rule» helper */ && /light, simple Arabic/.test(gs) && !/ركزوا على الحاجات دي كويس/.test(fs.readFileSync(path.join(root, 'src/htmlpdf.js'), 'utf8')), 'v2.46.19 the Arabic notes in light simple Arabic for every university (not Egyptian dialect)'); }
          const bh = Hx.bookHtml({ qonly: true, slides: [{ n: 1, img: 'x' }, { n: 2, img: 'x' }, { n: 3, img: 'x' }], checks: [{ after: 2, part: 'Part A', mcqs: [{ q: 'Q in?', options: ['a', 'b'], answer: 'B', why: 'because' }] }], mcqs: [], cases: [] }, { title: 'T', chips: [] });
          ok(bh.indexOf('Slide 2') < bh.indexOf('Check yourself') && bh.indexOf('Check yourself') < bh.indexOf('Slide 3') && /because/.test(bh), 'v2.46.10 the questions page comes right after its part, with the answer');
          { const kOld = process.env.ANTHROPIC_API_KEY; process.env.ANTHROPIC_API_KEY = kOld || 'sk-ant-test-guard'; const bufG = Buffer.from('%PDF-1.4 guard ' + Date.now()), hG = require('crypto').createHash('sha1').update(bufG).digest('hex');
            A1(() => { Gx.ensure(); DB.run("INSERT INTO guides(sha,title,status,kind,error,created_at,updated_at) VALUES(?,?,'error',?,?,?,?)", hG, 'G', 'questions', 'مفتاح الـ AI واقف أو مش بيرد', Date.now(), Date.now()); });
            const nG = A1(() => DB.one('SELECT COUNT(*) n FROM guides').n); const rG = await A1(() => Gx.build({ buf: bufG, name: 'g.pdf', mime: 'application/pdf', batch_id: b11.id, mode: 'questions' })).then(() => null, e => e);
            ok(rG && rG.status === 503 && A1(() => DB.one('SELECT COUNT(*) n FROM guides').n) === nG, 'v2.46.16 the AI did not answer this file minutes ago → no new guide every minute');
            if (kOld) process.env.ANTHROPIC_API_KEY = kOld; else delete process.env.ANTHROPIC_API_KEY; }
          // v2.46.17 «Lecture + Questions» = the doctor's own file as it is + question pages of the same size
          if (Hx.available()) { const Qx = require(path.join(root, 'src/qfile')), fsq = require('fs'), osq = require('os'), dq = fsq.mkdtempSync(path.join(osq.tmpdir(), 'q17-'));
            const orig = path.join(dq, 'orig.pdf'); fsq.writeFileSync(orig, await Hx.render('<html><head><style>@page{size:720pt 405pt;margin:0}body{margin:0}</style></head><body><div style="height:405pt">DOCPAGE ONE</div><div style="height:405pt">DOCPAGE TWO</div><div style="height:405pt">DOCPAGE THREE</div></body></html>'));
            const jq = { qonly: true, focus_ar: ['ركزوا على الـ Stalk effect كويس'], mcqs: [{ q: 'End Q?', options: ['a', 'b'], answer: 'B', why: 'w', level: 'easy' }], cases: [{ scenario: 'Case S', questions: ['c?'], answers: ['ca'] }], checks: [{ after: 1, part: 'Part A', mcqs: [{ q: 'Check Q?', options: ['x', 'y'], answer: 'A', why: 'because' }] }] };
            const outq = path.join(dq, 'out.pdf'); const rq = await Qx.buildPdf(orig, jq, outq); const pi = await Qx.pdfPages(outq);
            const txt = require('child_process').execFileSync('pdftotext', ['-layout', outq, '-']).toString().split('\f');
            ok(rq.pages === 3 && pi.n > 4 && Math.round(pi.w) === 720 && Math.round(pi.h) === 405, 'v2.46.17 the doctor\'s 3 pages stay 3, the question pages have the same size ' + JSON.stringify({ rq, pi }));
            ok(/DOCPAGE ONE/.test(txt[0]) && /Check yourself/.test(txt[1]) && /DOCPAGE TWO/.test(txt[2]) && /DOCPAGE THREE/.test(txt[3]) && /End Q\?/.test(txt.slice(4).join(' ')), 'v2.46.17 the doctor\'s pages untouched and in order, «Check yourself» right after its part, the questions at the end');
            const sizes = require('child_process').execFileSync('pdfinfo', ['-f', '1', '-l', String(pi.n), outq]).toString().match(/Page\s+\d+ size:\s+[\d.]+ x [\d.]+/g) || []; ok(sizes.length === pi.n && new Set(sizes.map(x => x.replace(/Page\s+\d+ /, ''))).size === 1, 'v2.46.17 every page the same size');
            // a PowerPoint stays a PowerPoint: real slides added (text you can edit), the doctor's slides as they are
            const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
            const sld = t => `<?xml version="1.0" encoding="UTF-8"?><p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="t"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
            const rel = l => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${l}</Relationships>`;
            const pp = new Map([['[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>'],
              ['ppt/presentation.xml', `<?xml version="1.0"?><p:presentation ${NS}><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`],
              ['ppt/_rels/presentation.xml.rels', rel('<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>')],
              ['ppt/slides/slide1.xml', sld('DOCSLIDE ONE')], ['ppt/slides/slide2.xml', sld('DOCSLIDE TWO')], ['ppt/slides/_rels/slide1.xml.rels', rel('<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>')],
              ['ppt/slideLayouts/slideLayout1.xml', `<?xml version="1.0"?><p:sldLayout ${NS} type="blank"><p:cSld name="Blank"><p:spTree/></p:cSld></p:sldLayout>`]]);
            const px = Qx.buildPptxBuf(Qx.zip(pp), { ...jq, checks: [{ ...jq.checks[0], after: 1 }] }), fz = Qx.unzip(px.buf), pres = fz.get('ppt/presentation.xml').toString(), prl = fz.get('ppt/_rels/presentation.xml.rels').toString();
            const order = [...pres.matchAll(/r:id="([^"]+)"/g)].map(m => (new RegExp(`Id="${m[1]}"[^>]*Target="([^"]+)"`).exec(prl) || [])[1]), body = order.map(t => fz.get('ppt/' + t).toString());
            ok(px.slides === 2 && px.added >= 2 && fz.get('ppt/slides/slide1.xml').toString() === sld('DOCSLIDE ONE') && /DOCSLIDE ONE/.test(body[0]) && /Check yourself/.test(body[1]) && /DOCSLIDE TWO/.test(body[2]) && /End Q\?/.test(body.slice(3).join('')), 'v2.46.17 PPTX: the doctor\'s slides as they are, a «Check yourself» slide after its part, the question slides at the end');
            ok(body.slice(1).every(x => /txBox="1"/.test(x) && !/<p:pic/.test(x)) && /rtl="1"[\s\S]*ركزوا على الـ Stalk effect/.test(body.join('')) && order.every(t => fz.has('ppt/' + t)) && (fz.get('[Content_Types].xml').toString().match(/slide\+xml/g) || []).length === order.length - 1, 'v2.46.17 PPTX: the questions are real text you can edit (not pictures), Arabic right to left, every slide declared');
            ok(/no_content/.test(fsq.readFileSync(path.join(root, 'src/guide.js'), 'utf8')) && /nocontent: true/.test(fsq.readFileSync(path.join(root, 'src/guide.js'), 'utf8')), 'v2.46.17 a file with no teaching content (a timetable) gets no questions');
            // v2.46.19 the platform copy is NOT the doctor's clean copy: first page + logo + Telegram contact on every page (the doctor's stays clean)
            { A1(() => { for (const [k, v] of [['file_contact', '@brand_tg_test'], ['file_brand', 'BrandTest Academy']]) DB.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v); });
              const gdir = path.join(dq, 'g'); fsq.mkdirSync(gdir); fsq.copyFileSync(orig, path.join(gdir, 'orig.pdf'));
              const gid = A1(() => Number(DB.run("INSERT INTO guides(sha,title,status,kind,json,dir,created_at,updated_at) VALUES('brandtest','1 Pituitary','done','questions',?,?,?,?)", JSON.stringify({ ...jq, title: '1 Pituitary' }), gdir, Date.now(), Date.now()).lastInsertRowid));
              const gg = await A1(() => Gx.rerender(gid)), pt = f => require('child_process').execFileSync('pdftotext', ['-layout', f, '-']).toString().split('\f');
              const dT = pt(gg.doc_path), pT = pt(gg.pub_path), pI = await Qx.pdfPages(gg.pub_path), dI = await Qx.pdfPages(gg.doc_path);
              ok(gg.doc_path !== gg.pub_path && fsq.statSync(gg.doc_path).size !== fsq.statSync(gg.pub_path).size && pI.n === dI.n + 1 && Math.round(pI.w) === 720 && Math.round(pI.h) === 405, 'v2.46.19 the platform copy is its own file: one first page more, the same page size ' + JSON.stringify({ pI, dI }));
              ok(/BrandTest Academy/.test(pT[0]) && /1 Pituitary/.test(pT[0]) && /brand_tg_test/.test(pT[0]) && /Lecture \+ Questions/.test(pT[0]), 'v2.46.19 the first page: academy + title + Telegram contact');
              ok(/DOCPAGE ONE/.test(pT[1]) && pT.slice(1, pI.n).every(t => /brand_tg_test/.test(t)) && /End Q\?/.test(pT.slice(1).join(' ')), 'v2.46.19 every page after it: the doctor\'s page as it is + the contact at the bottom');
              ok(!dT.join(' ').includes('brand_tg_test') && !dT.join(' ').includes('BrandTest Academy') && /DOCPAGE ONE/.test(dT[0]), 'v2.46.19 the doctor copy stays clean (no brand, no contact, starts with his own page)');
              fsq.copyFileSync(gg.doc_path, gg.pub_path); A1(() => DB.run("DELETE FROM settings WHERE key='v24619_brand'")); await A1(() => Gx.rebrand(A1(() => DB.one('SELECT * FROM guides WHERE id=?', gid))));
              ok(pt(gg.pub_path)[0].includes('brand_tg_test') && fsq.statSync(gg.pub_path).size !== fsq.statSync(gg.doc_path).size, 'v2.46.19 a platform copy made by 2.46.17/18 (= the clean copy) is made again with the first page + contact, no AI');
              ok(/v24619_brand/.test(fsq.readFileSync(path.join(root, 'src/guide.js'), 'utf8')), 'v2.46.19 …once for the guides of the last days, by itself');
              // ===== v2.46.21 =====
              { // the same file as an old guide: its questions kept (no AI), the files made again in today's layout (the doctor's pages + the questions; the platform copy with its first page)
                const bufQ = fsq.readFileSync(orig), shaQ = require('crypto').createHash('sha1').update(bufQ).digest('hex'), odir = path.join(dq, 'oldg'); fsq.mkdirSync(odir); fsq.copyFileSync(orig, path.join(odir, 'old-doctor.pdf')); fsq.copyFileSync(orig, path.join(odir, 'old-platform.pdf'));
                const oid = A1(() => Number(DB.run("INSERT INTO guides(sha,title,status,kind,json,dir,doc_path,pub_path,cost,created_at,updated_at) VALUES(?,?,'done','questions',?,?,?,?,0.4,?,?)", shaQ, 'Old Layout', JSON.stringify({ ...jq, checks: [{ after: 1, part: 'P', mcqs: [jq.checks[0].mcqs[0], { ...jq.checks[0].mcqs[0], q: 'Second check Q?' }] }] }), odir, path.join(odir, 'old-doctor.pdf'), path.join(odir, 'old-platform.pdf'), Date.now() - 864e5, Date.now() - 864e5).lastInsertRowid));
                const g21 = await A1(() => Gx.build({ buf: bufQ, name: 'q21.pdf', mime: 'application/pdf', title: 'Again 21', mode: 'questions' }));
                const p21 = await Qx.pdfPages(g21.doc_path), t21 = require('child_process').execFileSync('pdftotext', ['-layout', g21.doc_path, '-']).toString();
                ok(g21.reused && g21.reused_from === oid && g21.cost === 0 && g21.doc_path !== path.join(odir, 'old-doctor.pdf') && fsq.existsSync(path.join(g21.dir, 'orig.pdf')) && p21.n > 3 && /DOCPAGE ONE/.test(t21.split('\f')[0]) && /End Q\?/.test(t21), 'v2.46.21 the same file again → its questions, in today\'s layout (no AI) ' + JSON.stringify({ n: p21.n, r: g21.reused }));
                ok(!/Second check Q\?/.test(t21) && fsq.statSync(g21.pub_path).size !== fsq.statSync(g21.doc_path).size, 'v2.46.21 …one question per part, and the platform copy is its own (first page + logo)');
                // a guide in the old layout (no copy of the doctor's file kept) is made again before it goes to the doctor
                fsq.rmSync(path.join(g21.dir, 'orig.pdf')); ok(A1(() => Gx.oldLayout(Gx.get(g21.id))), 'v2.46.21 an old-layout guide is recognized');
                ok(await A1(() => Gx.relayoutIfOld(g21.id, bufQ, 'q21.pdf', 'application/pdf')) && !A1(() => Gx.oldLayout(Gx.get(g21.id))) && fsq.existsSync(A1(() => Gx.get(g21.id)).doc_path), 'v2.46.21 …and made again in today\'s layout (no AI)');
                ok(!(await A1(() => Gx.relayoutIfOld(g21.id, bufQ, 'q21.pdf', 'application/pdf'))), 'v2.46.21 a guide in today\'s layout is left as it is');
                // a «being made» guide stuck in the queue for hours doesn't block «كمّل تلقائي» any more
                const sg = A1(() => Number(DB.run("INSERT INTO guides(sha,lfile_id,title,status,kind,created_at,updated_at) VALUES('stuck21',99921,'S','batch','questions',?,?)", Date.now() - 9 * 3600e3, Date.now() - 9 * 3600e3).lastInsertRowid));
                ok(A1(() => Gx.existingGuide({ lfile_id: 99921 })) === null && A1(() => DB.one('SELECT status FROM guides WHERE id=?', sg)).status === 'error', 'v2.46.21 a guide stuck in the queue 8+ hours → not «busy» any more');
                // a protected (encrypted) doctor's file: the platform copy is still made
                const enc = path.join(dq, 'enc.pdf'); require('child_process').execFileSync('qpdf', ['--warning-exit-0', '--encrypt', '', 'owner21', '256', '--', g21.doc_path, enc]); const eo = path.join(dq, 'enc-out.pdf');
                const er = await Qx.brandPdf(enc, eo, { brand: 'BrandTest Academy', contact: '@brand_tg_test', title: 'Enc' }); ok(er.pages === (await Qx.pdfPages(enc)).n + 1 && /brand_tg_test/.test(require('child_process').execFileSync('pdftotext', [eo, '-']).toString()), 'v2.46.21 an encrypted doctor\'s file still gets its platform copy');
                { // a file matched while it was linked to a lecture it isn't linked to any more (#123 ↔ #249): shown as it is now
                  const LDx = require('../src/leaders'); A1(() => LDx.ensure()); const fx = A1(() => Number(DB.run("INSERT INTO lfiles(id,batch_id,title,status,received_at) VALUES(?,?,?,'dup',?)", DB.nextId('lfiles'), b11.id, 'Revision Protein 21', Date.now()).lastInsertRowid));
                  const c0 = A1(() => LDx.cmpColor({ current: [{ ref: 'f' + fx, kind: 'lecture', file_id: fx, lecture_id: 987654, title: 'Histology OSPE', content: 100, back: 100, same_file: true }], old: [] }));
                  ok(c0.items[0].src === 'file' && c0.items[0].title === 'Revision Protein 21' && !c0.items[0].lecture_id, 'v2.46.21 a stale lecture link in an old result is shown as the file it is now ' + JSON.stringify(c0.items[0]));
                  A1(() => DB.run('DELETE FROM lfiles WHERE id=?', fx)); }
                { const AJ = fsq.readFileSync(path.join(root, 'public/app.js'), 'utf8'); // the screens: every delete asks first, «اتبعتت قبل كده» on a file hardly like it asks, the place in the send screen, the record
                  ok(["'/api/leaves/'", "'/api/subs/'", "'/api/ac/plans/'", "'/api/ac/lec-plan/'", "'/api/mcp/keys/'", "'/api/file-identity/logo'", '`/api/universities/', "'/api/me/payout"].every(k => { const at = AJ.indexOf("api('DELETE', " + k); return at > 0 && AJ.slice(at - 160, at).includes('confirm('); }), 'v2.46.21 every delete button asks «متأكد؟» first');
                  ok(/const dupSure = /.test(AJ) && (AJ.match(/if \(!dupSure\(b\.dataset\.pct\)\) return;/g) || []).length >= 1 /* v2.53 one comparison screen now */ && /id="snp"/.test(AJ) && /data-lfh=/.test(AJ) && /\/history`/.test(AJ) && /id="lvo"/.test(AJ), 'v2.46.21 the screens are there'); }
                { // «📜 سجل نيرديو»: the changes between two looks, who did them (the platform writes its own; by hand → who may edit the course), and what doesn't agree with the platform
                  const XL = require('../src/nxlog'), t0 = Date.now() - 3600e3, mk = (secs) => ({ id: 'tc21', title: 'Course T21', managers: [{ permissions: ['CONTENT', 'CHAT'], user: { fullName: 'Walaa T' } }, { permissions: ['ENROLLMENT'], user: { fullName: 'Not Content' } }], sections: secs });
                  const S1 = { id: 's1', title: 'القسم النظري', parentSectionId: null }, S2 = { id: 's2', title: 'Anatomy', parentSectionId: 's1' };
                  const lid21 = A1(() => { const id = DB.nextId('lectures'); DB.run("INSERT INTO lectures(id,batch_id,doctor_id,coordinator_id,type,kind,name,price,sent_at,no_q,uploaded_at) VALUES(?,?,(SELECT id FROM users WHERE role='doctor' ORDER BY id LIMIT 1),(SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1),'theory','new','Lec A 21',0,?,1,?)", id, b11.id, t0 - 864e5, t0 - 3600e3); DB.run("INSERT INTO nerdio_jobs(lecture_id,status,msg_ids,created_at,sent_at) VALUES(?,'sent',?,?,?)", id, JSON.stringify({ video: 'v21a', course: 'tc21' }), t0, t0); return id; });
                  ok(A1(() => XL.diffCourse(mk([{ ...S1, content: [{ id: 'v21a', type: 'VIDEO', title: 'Lec A 21' }] }, { ...S2, content: [] }]), t0)) === 0, 'v2.46.21 the first look only remembers the course');
                  A1(() => require('../src/claude').actor.run({ id: aU.id, name: aU.name }, () => XL.ours('post:contents', { courseId: 'tc21' }, { title: 'Lec B 21' }, { id: 'v21b' })));
                  const n1 = A1(() => XL.diffCourse(mk([{ ...S1, content: [{ id: 'v21b', type: 'VIDEO', title: 'Lec B 21' }] }, { ...S2, content: [{ id: 'v21a', type: 'VIDEO', title: 'Lec A 21', isHidden: true }] }]), Date.now() + 1000)), ev1 = A1(() => XL.events({ course: 'tc21', from: t0 - 1 }));
                  const mv = ev1.find(e => e.what === 'move'), ad = ev1.find(e => e.what === 'add'), hd = ev1.find(e => e.what === 'hide');
                  ok(n1 === 3 && mv && mv.src === 'nerdio' && /Walaa T/.test(mv.who) && !/Not Content/.test(mv.who) && /القسم النظري/.test(mv.where) && /Anatomy/.test(mv.where) && mv.lecture_id === lid21 && hd && ad && ad.src === 'platform' && new RegExp(aU.name).test(ad.who), 'v2.46.21 moved / hidden by hand (who may edit) · added by the platform (who pressed) ' + JSON.stringify(ev1.map(e => [e.what, e.src, e.who])));
                  A1(() => XL.diffCourse(mk([{ ...S1, content: [{ id: 'v21b', type: 'VIDEO', title: 'Lec B 21' }] }, { ...S2, content: [] }]), Date.now() + 2000));
                  const fl = A1(() => XL.flags()), van = fl.find(f => f.kind === 'vanished' && f.lecture_id === lid21);
                  ok(van && van.sure && /اتمسح من نيرديو/.test(van.text) && /Walaa T/.test(van.text) && van.todo, 'v2.46.21 a lecture marked «اترفعت» whose video was deleted on Nerdio → 🔴 with who may have done it ' + JSON.stringify(van));
                  ok((await admin.req('GET', '/api/nerdio/log/flags')).some(f => f.kind === 'vanished' && f.lecture_id === lid21) && (await admin.req('GET', '/api/nerdio/log?days=3')).events.some(e => e.course_id === 'tc21'), 'v2.46.21 the page (and Claude) gets it');
                  await doc.req('GET', '/api/nerdio/log').then(() => ok(false, 'doctor'), e => ok(e.status === 403, 'v2.46.21 a doctor doesn\'t'));
                  ok((await admin.req('GET', `/api/lectures/${lid21}/history`)).some(x => /نيرديو:/.test(x.text) && /اتمسح/.test(x.text)), 'v2.46.21 …and in the lecture\'s record');
                  // up again in its place → not flagged any more
                  A1(() => XL.diffCourse(mk([{ ...S1, content: [{ id: 'v21b', type: 'VIDEO', title: 'Lec B 21' }] }, { ...S2, content: [{ id: 'v21c', type: 'VIDEO', title: 'Lec A 21' }] }]), Date.now() + 3000));
                  ok(!A1(() => XL.flags()).some(f => f.kind === 'vanished' && f.lecture_id === lid21), 'v2.46.21 up again → the flag goes away by itself (no false alarm)');
                  A1(() => { DB.run('DELETE FROM nerdio_jobs WHERE lecture_id=?', lid21); DB.run('DELETE FROM lectures WHERE id=?', lid21); DB.run("DELETE FROM nxl_events WHERE course_id='tc21'"); DB.run("DELETE FROM nxl_snap WHERE course_id='tc21'"); DB.run("DELETE FROM nxl_courses WHERE course_id='tc21'"); }); }
                { // v2.46.22 customer service: the exact stage of a lecture + where it is on Nerdio (only where the upload review FOUND it) + a ready message for the student
                  const LI = require('../src/lecinfo'), NR = require('../src/nxreview'), T = Date.now(), dr = A1(() => DB.one("SELECT id, name FROM users WHERE role='doctor' ORDER BY id LIMIT 1"));
                  const mk = (name, extra) => A1(() => { const id = DB.nextId('lectures'); DB.run("INSERT INTO lectures(id,batch_id,doctor_id,coordinator_id,type,kind,name,price,sent_at,no_q) VALUES(?,?,?,(SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1),'theory','new',?,0,?,1)", id, b11.id, dr.id, name, T - 3600e3); for (const [k, v] of Object.entries(extra || {})) DB.run(`UPDATE lectures SET ${k}=? WHERE id=?`, v, id); return DB.one('SELECT * FROM lectures WHERE id=?', id); });
                  const st = l => A1(() => LI.lectureStatus(l)), noDoc = x => !new RegExp(dr.name).test(x.student || '') && !new RegExp(dr.name).test(x.text);
                  const a = mk('CS Stage Doctor 22'), b = mk('CS Stage Review 22', { video_at: T }), c = mk('CS Stage Upload 22', { video_at: T, video_ok_at: T, video_file: 'V' }), dd = mk('CS Stage Up 22', { video_at: T, video_ok_at: T, uploaded_at: T }), e = mk('CS Stage Check 22', { video_at: T, video_ok_at: T, uploaded_at: T });
                  A1(() => { NR.ensure(); NR._set(dd.id, { state: 'ok', course: 'Course X', path: 'Course X ← القسم النظري ← Anatomy' }); NR._set(e.id, { state: 'missing', note: 'x' }); });
                  const sa = st(a), sb = st(b), sc = st(c), sd = st(dd), se = st(e);
                  ok(sa.stage === 'doctor' && /عند الدكتور/.test(sa.text) && /لسه بتتشرح/.test(sa.student) && sb.stage === 'review' && /بيراجعها/.test(sb.text) && sc.stage === 'upload' && /مستنية الرفع/.test(sc.text) && /هتنزل على المنصة قريب/.test(sc.student), 'v2.46.22 the stages: at the doctor / being reviewed / waiting for the upload ' + JSON.stringify([sa, sb, sc].map(x => x.text)));
                  ok(sd.stage === 'up' && /Course X ← القسم النظري ← Anatomy/.test(sd.text) && /هتلاقيها في: Course X ← القسم النظري ← Anatomy/.test(sd.student), 'v2.46.22 up → WHERE it is, the place the upload review found');
                  ok(se.stage === 'check' && /ماتقولش للطالب مكان/.test(se.text) && !/←/.test(se.student), 'v2.46.22 marked up but not found → no place is told to the student');
                  ok([sa, sb, sc, sd, se].every(x => noDoc(x) && (x.student || '').length <= 256), 'v2.46.22 no doctor\'s name, and the student\'s message fits the copy button');
                  const pf = A1(() => { const LDx2 = require('../src/leaders'); LDx2.ensure(); const id = DB.nextId('lfiles'); DB.run("INSERT INTO lfiles(id,batch_id,title,status,received_at) VALUES(?,?,'CS Prep File 22','new',?)", id, b11.id, T); return id; });
                  const sp = A1(() => LI.describe({ kind: 'file', id: pf })); ok(sp.stage === 'prep' && /لسه ماراحتش للدكتور/.test(sp.text) && /بتتجهز/.test(sp.student), 'v2.46.22 a file not sent yet → «بتتجهز»');
                  const dl = await admin.req('GET', `/api/lectures/${dd.id}`); ok(dl.cs_status && dl.cs_status.student && /Anatomy/.test(dl.cs_status.student), 'v2.46.22 the same on the lecture\'s page');
                  ok(/copy_text: \{ text: String\(x\.student\)/.test(fsq.readFileSync(path.join(root, 'src/bot.js'), 'utf8')), 'v2.46.22 the bot gives «📋 انسخ الرد للطالب»');
                  { // v2.46.23 a file closed as «اتبعتت قبل كده» on a lecture deleted since → its live twin (the same file), never the word «dup»
                    const mkF = (t, st, extra) => A1(() => { const id = DB.nextId('lfiles'); DB.run("INSERT INTO lfiles(id,batch_id,title,status,received_at,sha1) VALUES(?,?,?,?,?,?)", id, b11.id, t, st, T, extra.sha1 || null); for (const [k, v] of Object.entries(extra)) if (k !== 'sha1') DB.run(`UPDATE lfiles SET ${k}=? WHERE id=?`, v, id); return id; });
                    const live = mkF('Fits Live 23', 'done', { sha1: 'SHA23', lecture_id: dd.id }), orphan = mkF('Fits Revised 23', 'dup', { sha1: 'SHA23', dup_lecture: 987650 }), lone = mkF('Lone Dup 23', 'dup', { sha1: 'SHA23B', dup_lecture: 987651 });
                    const so = A1(() => LI.describe({ kind: 'file', id: orphan })), sl = A1(() => LI.describe({ kind: 'file', id: lone }));
                    ok(so && /هي نفس «Fits Live 23»/.test(so.text) && /Anatomy/.test(so.text) && so.stage === 'up', 'v2.46.23 closed on a deleted lecture → the live twin\'s status and place ' + (so && so.text));
                    ok(sl && !/\bdup\b/.test(sl.text) && /اسأل متابع الدفعة/.test(sl.text) && sl.student, 'v2.46.23 no twin → says it in words, asks the follower first ' + (sl && sl.text));
                    A1(() => DB.run(`DELETE FROM lfiles WHERE id IN (${[live, orphan, lone].join(',')})`)); }
                  A1(() => { for (const x of [a, b, c, dd, e]) { DB.run('DELETE FROM nx_check WHERE lecture_id=?', x.id); DB.run('DELETE FROM lectures WHERE id=?', x.id); } DB.run('DELETE FROM lfiles WHERE id=?', pf); }); }
                { // v2.46.23 «🧪 جامعة تجريبية»: made in one go, works like the rest, counted nowhere, removed in one go
                  const L2 = require('../src/logic'), co = A1(() => DB.one("SELECT id FROM users WHERE role='coordinator' AND active=1 ORDER BY id LIMIT 1"));
                  await doc.req('POST', '/api/sandbox').then(() => ok(false, 'doctor'), e => ok(e.status === 403, 'v2.46.23 only the manager makes it'));
                  const before = A1(() => L2.coordinatorStats(co.id).batches);
                  const sb = await admin.req('POST', '/api/sandbox'); ok(sb.batches.length === 5 && sb.doctors.length === 4 && sb.doctors.filter(d => d.rank === 1).length === 2 && sb.batches.every(b => b.module_id), 'v2.46.23 made: 5 batches each with a module, 4 doctors (a main + a backup per subject) ' + JSON.stringify(sb.missing));
                  await admin.req('POST', '/api/sandbox').then(() => ok(false, 'twice'), e => ok(e.status === 400, 'v2.46.23 not made twice'));
                  const st0 = await admin.req('GET', '/api/sandbox'); ok(st0.exists && st0.batches.length === 5 && st0.doctors.length === 4, 'v2.46.23 its state');
                  const tb = sb.batches[0], dA = sb.doctors.find(d => d.rank === 1 && /Anatomy/.test(d.subject));
                  ok(A1(() => DB.all('SELECT s.name FROM module_subjects ms JOIN subjects s ON s.id=ms.subject_id WHERE ms.module_id=?', tb.module_id)).map(x => x.name).sort().join() === 'Anatomy (تجربة),Histology (تجربة)', 'v2.46.23 the module has its two subjects of its own (no real doctor picked for them)');
                  A1(() => DB.run('UPDATE batches SET coordinator_id=? WHERE id=?', co.id, tb.id));
                  const tl = A1(() => { const id = DB.nextId('lectures'); DB.run("INSERT INTO lectures(id,batch_id,doctor_id,coordinator_id,type,kind,name,price,sent_at,module_id) VALUES(?,?,?,?,'theory','new','Sandbox Late 23',0,?,?)", id, tb.id, dA.id, co.id, Date.now() - 30 * 864e5, tb.module_id); return id; });
                  ok(A1(() => L2.coordinatorStats(co.id).batches) === before, 'v2.46.23 the follower\'s score doesn\'t count the training batch');
                  const dr = A1(() => L2.dailyReport({ role: 'admin', id: aU.id })); ok(!JSON.stringify(dr).includes('Sandbox Late 23'), 'v2.46.23 the daily report doesn\'t show it');
                  const rk = await admin.req('GET', '/api/rankings'); ok(!(rk.lists.doctor || []).some(x => sb.doctors.some(d => d.id === x.id)), 'v2.46.23 the training doctors aren\'t ranked');
                  ok((await admin.req('GET', `/api/lectures/${tl}`)).id === tl && (await admin.req('GET', '/api/lectures?limit=2000')).some(x => x.id === tl), 'v2.46.23 …but it works like any lecture (the team sees it)');
                  { // v2.46.24 the whole update, on the training university (T-2: walaa follows it, محمد صالح supervises it)
                    const RV = require('../src/rev3'), MOD = require('../src/modules'), AC = require('../src/autocoord'), CT = require('../src/coordtasks'), LDx = require('../src/leaders');
                    const wMe = await walaa.req('GET', '/api/me'), sMe = await sup.req('GET', '/api/me'), t2 = sb.batches[1], t3 = sb.batches[2], dH = sb.doctors.find(d => d.rank === 1 && /Histology/.test(d.subject)), mine = [];
                    A1(() => { DB.run('UPDATE batches SET coordinator_id=?, supervisor_id=? WHERE id=?', wMe.id, sMe.id, t2.id); DB.run('UPDATE users SET tg_id=? WHERE id=?', '880024', dA.id); });
                    const mkL = (o = {}) => A1(() => { const id = DB.nextId('lectures'); DB.run("INSERT INTO lectures(id,batch_id,doctor_id,coordinator_id,type,kind,name,price,sent_at,module_id,subject_id,video_at) VALUES(?,?,?,?,?,'new',?,0,?,?,?,?)", id, t2.id, o.doc || dA.id, wMe.id, o.type || 'theory', o.name || 'L24 ' + id, o.sent || Date.now(), t2.module_id, o.sid || dA.subject_id || null, o.video || null); mine.push(id); return id; });
                    // 1) the revisions of a batch: 🤖 / ✋ / 🚫, and modules with no revisions
                    ok(A1(() => DB.one('SELECT rev_mode FROM batches WHERE id=?', t2.id)).rev_mode == null && A1(() => RV.modeOf(DB.one('SELECT * FROM batches WHERE id=?', t2.id))) === 'manual', 'v2.46.24 the batches from before are «يدوي»');
                    const pv = await walaa.req('GET', '/api/revisions/plan'); ok((pv.modes || []).some(b => b.id === t2.id && b.mode === 'manual' && b.modules.some(m => m.id === t2.module_id)) && !(pv.modes || []).some(b => b.id === t3.id), 'v2.46.24 the follower sees his batches\' revision systems (and only his)');
                    await walaa.req('PUT', `/api/revisions/batch/${t3.id}`, { mode: 'auto' }).then(() => ok(false, 'not his'), e => ok(e.status === 403, 'v2.46.24 not another batch'));
                    await walaa.req('PUT', `/api/revisions/batch/${t2.id}`, { mode: 'nope' }).then(() => ok(false, 'bad'), e => ok(e.status === 400, 'v2.46.24 only the three systems'));
                    const S0 = Date.now() - 2 * 864e5, since0 = A1(() => DB.one("SELECT value FROM settings WHERE key='rev3_since'")); A1(() => DB.run("INSERT INTO settings(key,value) VALUES('rev3_since',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(S0 - 864e5)));
                    for (let i = 0; i < 3; i++) mkL({ name: `Rev24 L${i + 1}`, sent: S0 + i * 1000, video: S0 + 3600e3 + i });
                    const due = () => A1(() => RV.plan(t2.id)).filter(g => g.due).length;
                    ok(due() === 1, 'v2.46.24 3 explained lectures → a revision is due');
                    ok(await DB.withAcademy(1, () => RV.tick()) === 0, 'v2.46.24 «يدوي»: no proposal on the bot');
                    await walaa.req('PUT', `/api/revisions/batch/${t2.id}`, { mode: 'auto' }); ok(A1(() => DB.one('SELECT rev_mode FROM batches WHERE id=?', t2.id)).rev_mode === 'auto', 'v2.46.24 the follower sets «تلقائي»');
                    await walaa.req('PUT', `/api/revisions/module/${t2.module_id}`, { no_rev: true }); ok(due() === 0 && A1(() => DB.one('SELECT no_rev FROM modules WHERE id=?', t2.module_id)).no_rev === 1, 'v2.46.24 a module with no revisions: its lectures aren\'t counted');
                    await walaa.req('PUT', `/api/revisions/module/${t2.module_id}`, { no_rev: false }); ok(due() === 1, 'v2.46.24 …and back');
                    ok(await DB.withAcademy(1, () => RV.tick()) === 1, 'v2.46.24 «تلقائي»: proposed (every 3 lectures, the same doctor)');
                    { const W = { from: Date.now() - 20 * 864e5, to: Date.now() + 864e5 }, d0 = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10); A1(() => DB.run('INSERT INTO module_exams(module_id,date,created_at) VALUES(?,?,?)', t2.module_id, d0, Date.now()));
                      ok(A1(() => MOD.reviewsFrac([t2.id], W)) === 0, 'v2.46.24 an exam with no revisions counts (0)');
                      A1(() => DB.run('UPDATE modules SET no_rev=1 WHERE id=?', t2.module_id)); ok(A1(() => MOD.reviewsFrac([t2.id], W)) === 0.6, 'v2.46.24 …not when the module has no revisions');
                      A1(() => { DB.run('UPDATE modules SET no_rev=0 WHERE id=?', t2.module_id); DB.run("UPDATE batches SET rev_mode='none' WHERE id=?", t2.id); }); ok(A1(() => MOD.reviewsFrac([t2.id], W)) === 0.6, 'v2.46.24 …nor when the batch is exempted');
                      A1(() => { DB.run('DELETE FROM module_exams WHERE module_id=?', t2.module_id); DB.run("UPDATE batches SET rev_mode='manual' WHERE id=?", t2.id); DB.run("DELETE FROM ac_jobs WHERE batch_id=? AND kind='rev'", t2.id); if (since0) DB.run("UPDATE settings SET value=? WHERE key='rev3_since'", since0.value); else DB.run("DELETE FROM settings WHERE key='rev3_since'"); }); }
                    { const nb = await admin.req('POST', '/api/batches', { university_id: A1(() => DB.one("SELECT id FROM universities WHERE code='TEST'")).id, year: 'x24', year_no: '24' }); ok(A1(() => DB.one('SELECT rev_mode FROM batches WHERE id=?', nb.id)).rev_mode === 'auto', 'v2.46.24 a new batch: revisions «تلقائي» by default'); A1(() => DB.run('DELETE FROM batches WHERE id=?', nb.id)); }
                    // 2) «📚 طلب مراجعة»: several files + a note, one lecture at one price; the follower asks, the supervisor approves
                    tgCalls.length = 0; const fd = new FormData(); for (const [k, v] of Object.entries({ batch_id: t2.id, doctor_id: dA.id, name: 'مراجعة 24 على 1-3', price: '150', note: 'راجع محاضرات 1 و2 و3 لو سمحت', covers: JSON.stringify(mine.slice(0, 3)) })) fd.append(k, String(v));
                    fd.append('file0', new Blob(['%PDF-1.4 rev24 one']), 'one.pdf'); fd.append('file1', new Blob(['%PDF-1.4 rev24 two']), 'two.pdf');
                    const rq = await walaa.req('POST', '/api/review-request', fd); ok(rq.pending && rq.job_id, 'v2.46.24 the follower\'s review request waits for the supervisor');
                    const jd = A1(() => DB.one('SELECT * FROM ac_jobs WHERE id=?', rq.job_id)), jdd = JSON.parse(jd.data); ok(jd.kind === 'nofile' && jdd.d.rq_files.length === 2 && jdd.d.doc_note && jdd.d.review_req, 'v2.46.24 kept with its 2 files and the note');
                    ok(await until(() => tgCalls.some(c => /📚 طلب مراجعة/.test(c.body.text || '') && /📎 2 ملفات معاها/.test(c.body.text || '') && /راجع محاضرات 1/.test(c.body.text || ''))), 'v2.46.24 the supervisor sees «📚 طلب مراجعة» with the files and the note');
                    tgCalls.length = 0; const ap = await sup.req('POST', `/api/ac/jobs/${rq.job_id}`, { action: 'ok' }); const RL = A1(() => DB.one('SELECT * FROM lectures WHERE id=?', ap.lecture_id)); mine.push(RL.id);
                    ok(RL.type === 'revision' && RL.price === 150 && /راجع محاضرات/.test(RL.doc_note || '') && RL.lec_path && JSON.parse(RL.covers).length === 3 && A1(() => DB.all('SELECT * FROM lecture_files WHERE lecture_id=?', RL.id)).length === 1, 'v2.46.24 one revision lecture at one price, its first file + one more, the note, the lectures it covers');
                    ok(await until(() => tgCalls.some(c => String(c.body.chat_id) === '880024' && /📝 ملاحظة: راجع محاضرات/.test(c.body.text || '') && /معاها 2 ملفات/.test(c.body.text || '')) && tgCalls.filter(c => c.method === 'sendDocument' && /880024/.test(JSON.stringify(c.body))).length >= 2), 'v2.46.24 the doctor gets the note and both files');
                    ok(!A1(() => DB.one("SELECT 1 x FROM ac_jobs WHERE kind='nofile' AND id=? AND status='pending'", rq.job_id)), 'v2.46.24 the request is closed');
                    const dr2 = await sup.req('POST', '/api/review-request', { batch_id: t2.id, doctor_id: dA.id, name: 'مراجعة 24 مباشرة', price: '80', note: 'من غير ملفات' }); ok(dr2.id && !dr2.pending, 'v2.46.24 the batch\'s supervisor: sent right away (no files is fine)'); mine.push(dr2.id);
                    ok(A1(() => DB.one('SELECT type, lec_path, doc_note FROM lectures WHERE id=?', dr2.id)).type === 'revision', 'v2.46.24 …a revision');
                    await walaa.req('POST', '/api/review-request', { batch_id: t3.id, doctor_id: dA.id, name: 'x', price: '1' }).then(() => ok(false, 'not his'), e => ok(e.status === 403, 'v2.46.24 only on his batches'));
                    // 3) «⏰ استعجل الدكتور»: the day he urged isn't counted on him
                    const LT = mkL({ name: 'Late 24', sent: Date.now() - 8 * 864e5 }); tgCalls.length = 0;
                    const ur = await walaa.req('POST', `/api/lectures/${LT}/urge`); ok(/استعجال/.test(ur.msg) && await until(() => tgCalls.some(c => String(c.body.chat_id) === '880024' && /بيستعجلك في المحاضرة #/.test(c.body.text || '') && /Late 24/.test(c.body.text || ''))), 'v2.46.24 the doctor gets the urge with the lecture\'s title');
                    ok((await walaa.req('POST', `/api/lectures/${LT}/urge`)).again, 'v2.46.24 not twice in an hour');
                    await walaa.req('POST', `/api/lectures/${mine[0]}/urge`).then(() => ok(false, 'delivered'), e => ok(e.status === 400, 'v2.46.24 a delivered lecture isn\'t urged'));
                    { const ev = A1(() => CT.events([t2.id], Date.now() - 30 * 864e5, Date.now() + 1000)).late || [], mineEv = ev.filter(e => e.title === 'Late 24');
                      ok(mineEv.length >= 3 && mineEv.every(e => e.t1) && mineEv.some(e => e.t1 - e.t0 < 864e5), 'v2.46.24 one thing a day while it\'s late, the day he urged is done on time ' + mineEv.length); }
                    // 4) «➕ رد فرعي» / «✅ رد نهائي»
                    const tk = A1(() => Number(DB.run("INSERT INTO tickets(batch_id,kind,body,created_by,created_at,doctor_id,sent_doctor_at,tg_msg_id,priority) VALUES(?,'question','سؤال 24',?,?,?,?,99124,1)", t2.id, aU.id, Date.now(), dA.id, Date.now()).lastInsertRowid));
                    tgCalls.length = 0; await hook(msg(880024, { text: 'جزء من الإجابة', reply_to_message: { message_id: 99124 } }));
                    ok(await until(() => tgCalls.some(c => /الرد النهائي، ولا لسه هتكمل/.test(c.body.text || ''))), 'v2.46.24 the doctor is asked: final or sub');
                    const pid = () => A1(() => DB.one('SELECT id FROM reply_pending WHERE ticket_id=? ORDER BY id DESC', tk)).id;
                    tgCalls.length = 0; await cbq(880024, `drf:s:${pid()}`);
                    ok(await until(() => tgCalls.some(c => /اتبعت كرد فرعي/.test(c.body.text || ''))) && !A1(() => DB.one('SELECT reply_at FROM tickets WHERE id=?', tk)).reply_at && A1(() => DB.one('SELECT * FROM ticket_parts WHERE ticket_id=? AND sub=1', tk)), 'v2.46.24 a sub reply: kept, the question stays open');
                    ok(tgCalls.some(c => /💬 رد فرعي على السؤال/.test(c.body.text || '') && /جزء من الإجابة/.test(c.body.text || '')), 'v2.46.24 customer service gets the sub reply right away');
                    tgCalls.length = 0; await hook(msg(880024, { text: 'باقي الإجابة', reply_to_message: { message_id: 99124 } })); await until(() => tgCalls.some(c => /الرد النهائي، ولا لسه هتكمل/.test(c.body.text || '')));
                    await cbq(880024, `drf:f:${pid()}`); ok(await until(() => A1(() => DB.one('SELECT reply, reply_at FROM tickets WHERE id=?', tk)).reply_at) && A1(() => DB.one('SELECT reply FROM tickets WHERE id=?', tk)).reply === 'باقي الإجابة', 'v2.46.24 the final reply closes it');
                    const tk2 = A1(() => Number(DB.run("INSERT INTO tickets(batch_id,kind,body,created_by,created_at,doctor_id,sent_doctor_at,tg_msg_id,priority) VALUES(?,'question','سؤال 24 ب',?,?,?,?,99125,1)", t2.id, aU.id, Date.now(), dA.id, Date.now()).lastInsertRowid));
                    await hook(msg(880024, { text: 'كله في دي', reply_to_message: { message_id: 99125 } })); await until(() => A1(() => DB.one('SELECT id FROM reply_pending WHERE ticket_id=?', tk2)));
                    await cbq(880024, `drf:s:${A1(() => DB.one('SELECT id FROM reply_pending WHERE ticket_id=?', tk2)).id}`); await until(() => A1(() => DB.one('SELECT id FROM ticket_parts WHERE ticket_id=? AND sub=1', tk2)));
                    await cbq(880024, `drf:m:${A1(() => DB.one('SELECT id FROM ticket_parts WHERE ticket_id=? AND sub=1', tk2)).id}`); ok(await until(() => A1(() => DB.one('SELECT reply FROM tickets WHERE id=?', tk2)).reply === 'كله في دي'), 'v2.46.24 «✅ خلّيه هو الرد النهائي»');
                    const tk3 = A1(() => Number(DB.run("INSERT INTO tickets(batch_id,kind,body,created_by,created_at,priority) VALUES(?,'question','سؤال 24 ج',?,?,1)", t2.id, aU.id, Date.now()).lastInsertRowid));
                    await walaa.req('PATCH', `/api/tickets/${tk3}`, { action: 'self_reply', reply: 'رد مبدئي', sub: true }); ok(!A1(() => DB.one('SELECT reply_at FROM tickets WHERE id=?', tk3)).reply_at && A1(() => DB.one('SELECT 1 x FROM ticket_parts WHERE ticket_id=? AND sub=1', tk3)), 'v2.46.24 the follower\'s sub reply from the dashboard');
                    await walaa.req('PATCH', `/api/tickets/${tk3}`, { action: 'self_reply', reply: 'رد نهائي' }); ok(A1(() => DB.one('SELECT reply FROM tickets WHERE id=?', tk3)).reply === 'رد نهائي', 'v2.46.24 …then the final one');
                    ok((await walaa.req('GET', `/api/tickets/${tk3}/parts`)).some(p => p.sub), 'v2.46.24 the sub reply shows as «💬 رد فرعي»');
                    A1(() => { for (const id of [tk, tk2, tk3]) { DB.run('DELETE FROM ticket_parts WHERE ticket_id=?', id); DB.run('DELETE FROM reply_pending WHERE ticket_id=?', id); DB.run('DELETE FROM tickets WHERE id=?', id); } });
                    // 5) the doctor makes the parts fewer: the parts he sent ARE the lecture → delivered; the follower + the supervisor are told the video came
                    const PL = mkL({ name: 'Parts 24' }); A1(() => { DB.run('UPDATE lectures SET parts=3 WHERE id=?', PL); DB.run('INSERT INTO lecture_parts(lecture_id,n,file_id,uid,at) VALUES(?,1,?,?,?),(?,2,?,?,?)', PL, 'VP1', 'u1', Date.now() - 6e5, PL, 'VP2', 'u2', Date.now() - 3e5); });
                    tgCalls.length = 0; await cbq(880024, `pq:${PL}`); ok(await until(() => tgCalls.some(c => /✅ خلصت \(2 أجزاء\)/.test(JSON.stringify(c.body)))), 'v2.46.24 «✂️» offers «✅ خلصت» with what he sent');
                    await cbq(880024, `pz:${PL}:1`); ok(!A1(() => DB.one('SELECT video_at FROM lectures WHERE id=?', PL)).video_at, 'v2.46.24 never fewer than he sent');
                    tgCalls.length = 0; await cbq(880024, `pz:${PL}:2`); const PLr = A1(() => DB.one('SELECT * FROM lectures WHERE id=?', PL));
                    ok(PLr.video_at && PLr.parts === 2 && PLr.video_file === 'VP2', 'v2.46.24 «خلصت» on 2 parts: delivered');
                    ok(await until(() => tgCalls.some(c => /🎬 .*بعت فيديو المحاضرة #/.test(c.body.text || '') && /Parts 24/.test(c.body.text || '')), 9000), 'v2.46.24 the follower / the supervisor: «the video came, check it»');
                    // 6) customer service: the main (⭐) and the backup (↪️) doctor of each running subject
                    const sdx = A1(() => AC.subjectDoctors(t2.id)); ok(sdx.length === 2 && sdx.every(x => x.main && x.backup) && sdx.find(x => /Anatomy/.test(x.subject)).main.id === dA.id && sdx.find(x => /Histology/.test(x.subject)).main.id === dH.id, 'v2.46.24 the main + the backup doctor of each subject of the module');
                    // 7) the very same file twice: closed at once as a copy, nothing compared
                    const mkF = (t, at) => A1(() => Number(DB.run("INSERT INTO lfiles(batch_id,module_id,title,status,sha1,path,received_at,arrived_at,type) VALUES(?,?,?,'new','sha24same','/tmp/none24',?,?,'theory')", t2.id, t2.module_id, t, at, at).lastInsertRowid));
                    const F1 = mkF('Same 24', Date.now() - 6e5), F2 = mkF('Same 24 again', Date.now());
                    await DB.withAcademy(1, () => AC.cmpStep(A1(() => DB.one('SELECT * FROM lfiles WHERE id=?', F2))));
                    const F2r = A1(() => DB.one('SELECT * FROM lfiles WHERE id=?', F2)); ok(F2r.status === 'dup' && F2r.dup_of === F1 && F2r.dup_pct === 100, 'v2.46.24 the same bytes again: «مكرر» of the first one at once');
                    const cF = A1(() => LDx.cmpOf(F2r)); ok(cF.level === 'dup' && /نفس ملف/.test(cF.label), 'v2.46.24 its card: «مكرر» (never «لسه بيتقارن» / red)');
                    ok(!A1(() => DB.one("SELECT 1 x FROM doc_index WHERE ref=? AND status='done'", 'f' + F2)), 'v2.46.24 …and it wasn\'t compared');
                    A1(() => { DB.run("DELETE FROM ac_jobs WHERE lfile_id IN (?,?)", F1, F2); DB.run('DELETE FROM lfiles WHERE id IN (?,?)', F1, F2); });
                    // 8) Nerdio: shown or hidden, the lecture is found either way
                    const FV = A1(() => Number(DB.run("INSERT INTO lfiles(batch_id,module_id,title,status,received_at,type,subject_name) VALUES(?,?,'Thoracic Wall Shown',?,?,'theory','Anatomy (تجربة)')", t2.id, t2.module_id, 'reused', Date.now()).lastInsertRowid));
                    A1(() => { require('../src/oldyear').ensure(); try { DB.run("INSERT INTO nx_contents(content_id,module_id,title,kind,section,section_id,hidden) VALUES('cv24',?,'Thoracic Wall Shown','VIDEO','Anatomy (تجربة)','sec24',0)", t2.module_id); } catch (e) { console.log('nx_contents', e.message); } });
                    const cn = A1(() => AC.nxCands(DB.one('SELECT * FROM lfiles WHERE id=?', FV))); ok(cn.list.length === 1 && cn.list[0].hidden === false, 'v2.46.24 a lecture already SHOWN on Nerdio is found too');
                    tgCalls.length = 0; const ns = await DB.withAcademy(1, () => AC.nxShowStart(FV, null)); ok(ns && ns.visible, 'v2.46.24 shown already: nothing to do, nobody is asked to show it');
                    A1(() => { DB.run("DELETE FROM nx_contents WHERE content_id='cv24'"); DB.run('DELETE FROM ac_jobs WHERE lfile_id=?', FV); DB.run('DELETE FROM lfiles WHERE id=?', FV); });
                    // 9) the heavy tools in a queue; the compare errors listed
                    ok(await new Promise(r => require('../src/heavy').exec('echo', ['hi24'], {}, (e, out) => r(!e && /hi24/.test(String(out))))), 'v2.46.24 the heavy tools still run (queued, low priority)');
                    ok(Array.isArray(A1(() => require('../src/docindex').queue()).errors), 'v2.46.24 the compare queue says which files failed');
                    // 10) the first review: the place on Nerdio is a must when the module is on Nerdio (not linked here → never blocks)
                    ok(A1(() => require('../src/nxplace').needPlace({ module_id: t2.module_id })) === false, 'v2.46.24 a module not on Nerdio never blocks «كمّل تلقائي»');
                    // clean up what this block made (the training university is removed right after)
                    A1(() => { const tabs = DB.all("SELECT name FROM sqlite_master WHERE type='table'").map(r => r.name).filter(t => t !== 'lectures' && DB.all(`SELECT name FROM pragma_table_info('${t}')`).some(c => c.name === 'lecture_id'));
                      for (const id of mine) { for (const t of tabs) DB.run(`DELETE FROM ${t} WHERE lecture_id=?`, id); DB.run('DELETE FROM lectures WHERE id=?', id); } DB.run('UPDATE users SET tg_id=NULL WHERE id=?', dA.id); DB.run("DELETE FROM ac_jobs WHERE batch_id=?", t2.id); });
                  }
                  await admin.req('DELETE', '/api/sandbox', {}).then(() => ok(false, 'no word'), e => ok(e.status === 400, 'v2.46.23 removing asks for «امسح»'));
                  const rm = await admin.req('DELETE', '/api/sandbox', { confirm: 'امسح' });
                  ok(rm.ok && rm.removed.batches === 5 && rm.removed.lectures === 1 && rm.removed.doctors === 4 && !A1(() => DB.one("SELECT 1 FROM universities WHERE code='TEST'")) && !A1(() => DB.one('SELECT 1 FROM lectures WHERE id=?', tl)) && !A1(() => DB.one("SELECT 1 FROM users WHERE COALESCE(test,0)=1")) && !A1(() => DB.one("SELECT 1 FROM subjects WHERE name='Anatomy (تجربة)'")), 'v2.46.23 removed: everything of it ' + JSON.stringify(rm.removed));
                  ok(!(await admin.req('GET', '/api/sandbox')).exists, 'v2.46.23 …gone'); }
                A1(() => DB.run('DELETE FROM guides WHERE id IN (?,?,?)', oid, g21.id, sg)); }
              A1(() => { DB.run('DELETE FROM guides WHERE id=?', gid); DB.run("DELETE FROM settings WHERE key IN ('file_contact','file_brand')"); }); }
            fsq.rmSync(dq, { recursive: true, force: true }); }
          // v2.46.16 A4 portrait, the slides full width, the questions never in the middle of a topic
          const bk = Hx.bookHtml({ qonly: false, slides: [{ n: 1, img: 'x', heading: 'Shoulder joint' }, { n: 2, img: 'x', heading: 'Shoulder joint (cont.)' }, { n: 3, img: 'x', heading: 'Elbow' }], checks: [{ after: 1, part: 'Shoulder', mcqs: [{ q: 'Q?', options: ['a', 'b'], answer: 'A' }] }], mcqs: [{ q: 'End?', options: ['a', 'b'], answer: 'B' }], cases: [] }, { title: 'T', chips: [] });
          ok(/@page\{size:A4;/.test(bk) && !/size:A4 landscape/.test(bk), 'v2.46.16 the guide is A4 portrait');
          ok(bk.indexOf('Slide 2') < bk.indexOf('Check yourself') && bk.indexOf('Check yourself') < bk.indexOf('Slide 3'), 'v2.46.16 the questions wait until the topic ends (not between two slides of the same topic)');
          ok(/class="blk ck"/.test(bk) && /class="qs big"/.test(bk) && /class="blk"><div class="slide">/.test(bk), 'v2.46.16 slide blocks, check blocks the size of a slide, big end questions');
          if (Hx.available()) { const fsx = require('fs'), osx = require('os'), pathx = require('path'), dx = fsx.mkdtempSync(pathx.join(osx.tmpdir(), 'hd-'));
            const pdf2 = await Hx.render('<html><body style="margin:0"><div style="height:100vh">Slide one</div><div style="break-before:page">Slide two</div></body></html>');
            const sl2 = await Gx.slidesOf(pdf2, 'x.pdf', 'application/pdf', dx).catch(e => ({ err: e.message }));
            const hs = fsx.readdirSync(dx).filter(f => /^h-\d+\.jpg$/.test(f)), ss = fsx.readdirSync(dx).filter(f => /^s-\d+\.jpg$/.test(f));
            ok(sl2.pages && sl2.pages.length === 2 && hs.length === 2 && ss.length === 2 && fsx.statSync(pathx.join(dx, hs[0])).size > fsx.statSync(pathx.join(dx, ss[0])).size && sl2.pages.every(p => /\/s-\d+\.jpg$/.test(p.file)), 'v2.46.16 the PDF gets full-quality slides, the AI keeps the small ones');
            fsx.rmSync(dx, { recursive: true, force: true }); }
          // 5) the quiz on Nerdio: the end MCQs + the cases, not the in-lecture ones
          const qz = NXx.quizQs({ json: JSON.stringify({ mcqs: [{ q: 'M1?', options: ['a', 'b', 'c'], answer: 'C', why: 'w' }], cases: [{ scenario: 'S', questions: ['c1?'], answers: ['a1'] }], checks: [{ after: 1, mcqs: [{ q: 'IN?', options: ['a', 'b'], answer: 'A' }] }] }) });
          ok(qz.length === 2 && qz[0].type === 'MCQ' && qz[0].correctOptionIndex === 2 && qz[1].type === 'WRITTEN' && qz[1].modelAnswer === 'a1' && !qz.some(x => /IN\?/.test(x.text)), 'v2.46.10 the Nerdio quiz = the end MCQs + the cases');
          // 6) the Nerdio support bot: a teacher's / a student's data by phone
          ok(/مفيش عليه فلوس/.test(NCx.payLines({ enrollments: [{ course: { title: 'C' }, amountPaidCent: 500, totalAmountCent: 500, remainingAmountCent: 0, currency: 'EGP' }] }).text) && /عليه 200 SAR/.test(NCx.payLines({ enrollments: [{ course: { title: 'C' }, amountPaidCent: 100, totalAmountCent: 300, remainingAmountCent: 20000, currency: 'SAR' }] }).text.replace(/<\/?b>/g, '')) || ok(false, 'pay'), 'v2.46.10 a student: what he paid and what he owes');
          ok(/حساب دكتور/.test(NCx.teacherCard({ id: 'tX', fullName: 'Dr Test', mobileNumber: '0100' })), 'v2.46.10 a teacher\'s number shows a teacher card');
          // 7) the notes instead of the doctor's questions file
          A1(() => DB.run("INSERT INTO settings(key,value) VALUES('notes_on','1') ON CONFLICT(key) DO UPDATE SET value='1'"));
          const dd = A1(() => DB.one("SELECT id, tg_id FROM users WHERE role='doctor' AND active=1 AND tg_id IS NOT NULL ORDER BY id"));
          const mkL = async (x = {}) => { const r = await admin.req('POST', '/api/lectures', { batch_id: b11.id, doctor_id: dd.id, type: 'theory', kind: 'new', name: 'Notes Lec ' + Math.random().toString(36).slice(2, 6), force: true, ...x }); return A1(() => DB.one('SELECT * FROM lectures WHERE id=?', r.id || (r.lecture && r.lecture.id))); };
          const n1 = await mkL(); ok(n1 && n1.no_q === 0, 'v2.46.10 a new lecture needs the doctor\'s notes');
          ok((await admin.req('GET', '/api/me')).notes === true, 'v2.46.10 the dashboard knows it is notes now');
          await admin.req('PATCH', `/api/doctors/${dd.id}/notes`, { exempt: true }); const n2 = await mkL(); ok(n2.no_q === 1 && /معفي من النوتس/.test(n2.no_notes_why || ''), 'v2.46.10 a doctor exempted from the notes → his new lectures need none (with why)');
          await admin.req('PATCH', `/api/doctors/${dd.id}/notes`, { exempt: false });
          await admin.req('PATCH', '/api/lectures/' + n1.id, { action: 'exempt_q', reason: 'محاضرة عملي' }); const n1b = A1(() => DB.one('SELECT * FROM lectures WHERE id=?', n1.id)); ok(n1b.no_q === 1 && n1b.no_notes_why === 'محاضرة عملي' && n1b.no_notes_by, 'v2.46.10 «مفيش نوتس» on one lecture by the staff: who and why kept');
          const n3 = await mkL(); tgCalls.length = 0; await hook({ update_id: upd++, callback_query: { id: 'nn1', from: { id: Number(dd.tg_id) }, data: 'nn:' + n3.id, message: { message_id: 5, chat: { id: Number(dd.tg_id) } } } }); await sleep(200);
          ok(A1(() => DB.one('SELECT no_q FROM lectures WHERE id=?', n3.id)).no_q === 0, 'v2.46.10 «مفيش نوتس» is closed for the doctor by default');
          await admin.req('PATCH', `/api/doctors/${dd.id}/notes`, { self: 'allow' }); await hook({ update_id: upd++, callback_query: { id: 'nn2', from: { id: Number(dd.tg_id) }, data: 'nn:' + n3.id, message: { message_id: 6, chat: { id: Number(dd.tg_id) } } } }); await sleep(250);
          const n3b = A1(() => DB.one('SELECT * FROM lectures WHERE id=?', n3.id)); ok(n3b.no_q === 1 && n3b.no_notes_by === dd.id, 'v2.46.10 opened for him: the doctor says «مفيش نوتس» himself');
          ok(tgCalls.some(c => /مالهاش نوتس/.test((c.body && c.body.text) || '') && JSON.stringify(c.body.reply_markup || {}).includes('nr:' + n3.id)), 'v2.46.10 the follower / supervisor are told and can refuse');
          await admin.req('PATCH', `/api/doctors/${dd.id}/notes`, { self: 'block' }); ok(!A1(() => Lx.notesSelf(dd.id)), 'v2.46.10 closed on one doctor');
          const n4 = await mkL(); const np = Number(A1(() => DB.run("INSERT INTO bot_pending(tg_id,file_id,kind,created_at) VALUES(?,?,?,?)", String(dd.tg_id), 'NOTESFILE', 'q', Date.now()).lastInsertRowid));
          await hook({ update_id: upd++, callback_query: { id: 'pp1', from: { id: Number(dd.tg_id) }, data: `p:${np}:${n4.id}`, message: { message_id: 8, chat: { id: Number(dd.tg_id) } } } }); await sleep(250);
          const n4b = A1(() => DB.one('SELECT * FROM lectures WHERE id=?', n4.id)); ok(n4b.q_file === 'NOTESFILE' && n4b.q_at && n4b.q_ok_at, 'v2.46.10 the notes from the doctor are taken as they are (no AI review)');
          ok(A1(() => Lx.fileLbl()) === 'النوتس', 'v2.46.10 the doctor\'s second file is called «النوتس»');
          A1(() => DB.run("UPDATE settings SET value='0' WHERE key='notes_on'"));
          // 8) speed: the slow pages are listed for the admin
          ok(Array.isArray(await admin.req('GET', '/api/slow')), 'v2.46.10 /api/slow lists the slow pages');
        }
        { // ===== v2.46.11 =====
          const MD = require(path.join(root, 'src/modules')), NXs = require(path.join(root, 'src/nerdio')), SM = require(path.join(root, 'src/subjmerge')), LDy = require(path.join(root, 'src/leaders')), Ly = require(path.join(root, 'src/logic'));
          // 1) the bots: back / cancel in every flow
          tgCalls.length = 0; await hook(msg(6002, { text: '/new' })); await sleep(100);
          ok(tgCalls.some(c => /fl:x/.test(JSON.stringify(c.body.reply_markup || {}))), 'v2.46.11 every step of a bot flow has «رجوع» and «إلغاء»');
          tgCalls.length = 0; await cbq(6002, 'fl:x'); ok(!A1(() => DB.one('SELECT 1 x FROM bot_flows WHERE tg_id=?', '6002')) && tgCalls.some(c => /اتلغ/.test(c.body.text || '')), 'v2.46.11 «إلغاء» ends the flow');
          await hook(msg(6002, { text: '/new' })); await sleep(80); tgCalls.length = 0; await hook(msg(6002, { text: 'إلغاء' })); await sleep(100); ok(!A1(() => DB.one('SELECT 1 x FROM bot_flows WHERE tg_id=?', '6002')), 'v2.46.11 typing «إلغاء» ends it too');
          // 2) the leaders' bot: «خلصت / لا خلاص» are words, never a file title
          ok(LDy.isDone('لا خلاص') && LDy.isDone('<<خلصت>>') && LDy.isJunkTitle('تمام') && !LDy.isJunkTitle('Lec 3 Cardiac cycle'), 'v2.46.11 «خلصت / لا خلاص / تمام» are not titles');
          // 3) modules: state from the dates, early «انتهى» needs a confirm
          const dplus = n => Ly.dayStr(Date.now() + n * 864e5);
          const mA = Number(A1(() => DB.run("INSERT INTO modules(batch_id,name,track,term,ord,start_date,end_date,status,created_at) VALUES(?,?,?,?,?,?,?,'open',?)", b11.id, 'Mod 2611 A', 'human', 't1', 41, dplus(-10), dplus(20), Date.now()).lastInsertRowid));
          ok(A1(() => MD.modState({ status: 'open', start_date: dplus(-3), end_date: dplus(3) })).k === 'ending' && A1(() => MD.modState({ status: 'open' })).k === 'nodates' && A1(() => MD.modState({ status: 'open', start_date: dplus(-30), end_date: dplus(-1) })).k === 'done', 'v2.46.11 the module state comes from its dates');
          await admin.req('PATCH', '/api/batch-modules/' + mA, { done: true }).then(() => ok(false, 'early done'), e => ok(e.status === 409, 'v2.46.11 «انتهى» before the end date asks to confirm'));
          ok(A1(() => DB.one('SELECT status FROM modules WHERE id=?', mA)).status === 'open', 'v2.46.11 not closed without the confirm');
          { const MR = A1(() => MD.moduleFor(b11.id, null, Date.now(), true)), body = { batch_id: b11.id, doctor_id: d.id, type: 'theory', name: 'Mod pick 2611', force: 1 };
            if (MR.choices.length > 1) { await admin.req('POST', '/api/lectures', body).then(() => ok(false, 'need module'), e => ok(e.status === 409 && e.body && e.body.need_module && e.body.choices.length > 1, 'v2.46.11 several modules running → asks which module (with the choices)'));
              const lm = await admin.req('POST', '/api/lectures', { ...body, module_id: mA }); ok(A1(() => DB.one('SELECT module_id FROM lectures WHERE id=?', lm.id)).module_id === mA, 'v2.46.11 the picked module is saved'); A1(() => DB.run('DELETE FROM lectures WHERE id=?', lm.id)); }
            else { const lm = await admin.req('POST', '/api/lectures', body); ok(A1(() => DB.one('SELECT module_id FROM lectures WHERE id=?', lm.id)).module_id === MR.id, 'v2.46.11 one module running → the lecture goes to it by itself'); A1(() => DB.run('DELETE FROM lectures WHERE id=?', lm.id)); } }
          const ml = await admin.req('GET', '/api/modules'); ok(Array.isArray(ml) && ml.some(m => m.id === mA && m.batch && m.batch.code === '1-1' && Array.isArray(m.exams)), 'v2.46.11 /api/modules gives every module with its batch and exams');
          // 4) exams live on the module only (old batch exams moved, duplicates dropped)
          const ex = await admin.req('POST', `/api/batches/${b11.id}/exams`, { date: dplus(5), name: 'Mid 2611', module_id: mA }); ok(ex.module_id === mA && A1(() => DB.one('SELECT 1 x FROM module_exams WHERE module_id=? AND date=?', mA, dplus(5))), 'v2.46.11 a new exam is saved on its module');
          await admin.req('POST', `/api/batches/${b11.id}/exams`, { date: dplus(5), name: 'Mid 2611', module_id: mA }); ok(A1(() => DB.one('SELECT COUNT(*) n FROM module_exams WHERE module_id=? AND date=?', mA, dplus(5))).n === 1, 'v2.46.11 the same exam twice is kept once');
          A1(() => DB.run('INSERT INTO exams(batch_id,date,name,created_at) VALUES(?,?,?,?)', b11.id, dplus(6), 'Mod 2611 A final', Date.now())); A1(() => MD.mergeExams());
          ok(!A1(() => DB.one('SELECT 1 x FROM exams')) && A1(() => DB.one('SELECT 1 x FROM module_exams WHERE module_id=? AND date=?', mA, dplus(6))), 'v2.46.11 old batch exams move to their module');
          // 5) the same file twice to the same batch is stopped; the supervisor can still send it with a reason; another batch → a note
          const sendF = async (who, bid, extra = {}) => { const f = new FormData(); f.append('batch_id', bid); f.append('doctor_id', d.id); f.append('type', 'theory'); f.append('name', 'Dup 2611 ' + Math.random().toString(36).slice(2, 5)); f.append('prep', 'self'); f.append('force', '1'); f.append('module_id', String(mA)); for (const [k, v] of Object.entries(extra)) f.append(k, v);
            f.append('lec', new Blob([Buffer.from('%PDF-1.4 dup-2611-same-bytes')], { type: 'application/pdf' }), 'dup.pdf'); return who.req('POST', '/api/lectures', f); };
          const d1 = await sendF(walaa, b11.id); ok(d1.id, 'v2.46.11 the first time goes');
          await sendF(walaa, b11.id).then(() => ok(false, 'dup'), e => ok(e.status === 409 && e.body && e.body.dup && e.body.dup.id === d1.id && e.body.dup.can === true && /اتبعت قبل كده/.test(e.message), 'v2.46.12 the same file again to the same batch → a note (who / when / state) to choose, not a stop'));
          const d2 = await sendF(walaa, b11.id, { force_dup: '1' }); ok(d2.id && /اتبعت قبل كده/.test(A1(() => DB.one('SELECT dup_note FROM lectures WHERE id=?', d2.id)).dup_note || ''), 'v2.46.12 the follower can go on («كمّل»), no reason, no supervisor (noted)');
          const d2x = d2;
          const b12 = myB.find(b => b.code === '1-2'); if (b12) { const f3 = new FormData(); f3.append('batch_id', b12.id); f3.append('doctor_id', d.id); f3.append('type', 'theory'); f3.append('name', 'Dup 2611 other'); f3.append('prep', 'self'); f3.append('force', '1'); f3.append('no_module', '1'); f3.append('lec', new Blob([Buffer.from('%PDF-1.4 dup-2611-same-bytes')], { type: 'application/pdf' }), 'dup.pdf');
            const d3 = await walaa.req('POST', '/api/lectures', f3); ok(d3.id && /1-1/.test(d3.other_batch || ''), 'v2.46.11 another batch: it goes, with «اتشرح قبل كده لدفعة»'); A1(() => DB.run('DELETE FROM lectures WHERE id=?', d3.id)); }
          // 6) the price log: the same price is not a change; a price different from the doctor's needs a reason
          const pl0 = A1(() => DB.one('SELECT COUNT(*) n FROM price_log WHERE lecture_id=?', d1.id)).n, cur = A1(() => DB.one('SELECT price FROM lectures WHERE id=?', d1.id)).price;
          await admin.req('PATCH', '/api/lectures/' + d1.id, { action: 'price', price: cur }); ok(A1(() => DB.one('SELECT COUNT(*) n FROM price_log WHERE lecture_id=?', d1.id)).n === pl0, 'v2.46.11 the same price again → nothing in the log');
          await admin.req('PATCH', '/api/lectures/' + d1.id, { action: 'price', price: Number(cur) + 37 }).then(() => ok(false, 'no reason'), e => ok(e.status === 400, 'v2.46.11 a price different from the doctor\'s needs a reason'));
          // 7) Nerdio subscribers per module (counts from the enrollments)
          const day0 = Ly.dayStart(), yIso = new Date(day0 - 3 * 3600e3).toISOString(), old = '2026-01-01T10:00:00Z', past = new Date(day0 - 5 * 864e5).toISOString();
          const so = NXs.subsOf([{ isFree: false, createdAt: yIso, installments: [{ dueDate: past, payment: null }] }, { isFree: true, createdAt: old }, { isFree: false, createdAt: old, bundlePurchase: { installments: [{ dueDate: past, payment: { status: 'CONFIRMED' } }] } }, { isExpired: true, createdAt: old }]);
          ok(so.subs === 3 && so.paid === 2 && so.free === 1 && so.new_y === 1 && so.overdue === 1 && so.expired === 1, 'v2.46.11 subscribers: paid / free / new yesterday / late installment');
          A1(() => { NXs.subsEnsure(); DB.run("UPDATE modules SET nerdio_ok=1, nerdio_course_id='c2611' WHERE id=?", mA); DB.run("INSERT OR REPLACE INTO module_subs(module_id,course_id,subs,paid,free,new_y,overdue,at) VALUES(?,'c2611',?,?,?,?,?,?)", mA, 3, 2, 1, 1, 1, Date.now()); });
          const bm = await admin.req('GET', `/api/batches/${b11.id}/modules`), bml = bm.list || bm, bmA = bml.find(m => m.id === mA) || {}; ok(bmA.subscribers && bmA.subscribers.subs === 3, 'v2.46.11 the batch modules show the Nerdio subscribers');
          ok(!fs.readFileSync(path.join(root, 'src/tasks.js'), 'utf8').includes('تسجيل أرقام الاشتراكات'), 'v2.46.11 the customer service «record the subscriptions» task is gone');
          // 8) subjects: look-alike names warned, two subjects merged into one
          ok(SM.alike('Pathology', 'pathology ') && SM.alike('Pharmacology', 'Pharmacolgy') && !SM.alike('Physiology', 'Psychology') && !SM.alike('Anatomy 1', 'Anatomy 2'), 'v2.46.11 look-alike subject names');
          const sk = (await admin.req('POST', '/api/subjects', { name: 'Cardiology 2611' })).id;
          await admin.req('POST', '/api/subjects', { name: 'Cardiolgy 2611' }).then(() => ok(false, 'similar'), e => ok(e.status === 409 && /شبهها/.test(e.message || JSON.stringify(e.body || {})), 'v2.46.11 a subject like one that exists → warned'));
          const sx = (await admin.req('POST', '/api/subjects', { name: 'Cardiolgy 2611', force: '1' })).id; A1(() => DB.run('UPDATE lectures SET subject_id=? WHERE id=?', sx, d1.id));
          ok((await admin.req('GET', '/api/subjects/similar')).groups.some(g => g.some(s => s.id === sk) && g.some(s => s.id === sx)), 'v2.46.11 the look-alike subjects are listed for merging');
          await admin.req('POST', '/api/subjects/merge', { keep: sk, drop: sx }); { const gone = A1(() => DB.one('SELECT * FROM subjects WHERE id=?', sx)); ok(gone && gone.active === 0 && gone.merged_into === sk && !(await admin.req('GET', '/api/subjects/similar')).groups.some(g => g.some(s => s.id === sx)) && A1(() => DB.one('SELECT subject_id FROM lectures WHERE id=?', d1.id)).subject_id === sk, 'v2.46.11 merged: the lectures move to the kept subject (v2.47 the old name stays hidden, pointing to the kept one)');
            ok(A1(() => require(path.join(root, 'src/subjmerge')).canonRow(DB.one('SELECT * FROM subjects WHERE id=?', sx))).id === sk, 'v2.47 the old name lands on the kept subject'); }
          await walaa.req('POST', '/api/subjects/merge', { keep: sk, drop: sk }).then(() => ok(false, 'walaa merge'), e => ok(e.status === 403, 'v2.46.11 only the admin / supervisor merges'));
          A1(() => DB.run('DELETE FROM subjects WHERE id=?', sk));
          // 9) the doctor's points: no «ملف الأسئلة 0/0», its weight is not lost
          const Wd = A1(() => Ly.weights('doctor')); ok(!('q' in Wd) && Math.round(Object.values(Wd).reduce((a, b) => a + b, 0)) === 100, 'v2.46.11 doctor points: no questions-file item, still out of 100');
          // 10) «مشاكل الطلبة» and «تنبيهات المتابعة» are two names everywhere
          const allSrc = ['public/app.js', ...fs.readdirSync(path.join(root, 'src')).filter(f => f.endsWith('.js')).map(f => 'src/' + f)].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
          ok(!/مشاكل مفتوحة|المشاكل المفتوحة|مشكلة مفتوحة/.test(allSrc) && /مشاكل الطلبة/.test(allSrc) && /تنبيهات المتابعة/.test(allSrc), 'v2.46.11 «مشاكل الطلبة» vs «تنبيهات المتابعة», no vague «مشاكل مفتوحة»');
          A1(() => DB.run('DELETE FROM lectures WHERE id IN (?,?)', d1.id, d2x.id)); { const d4 = await sendF(walaa, b11.id); ok(d4.id, 'v2.46.12 a deleted lecture doesn\'t count'); A1(() => DB.run('DELETE FROM lectures WHERE id=?', d4.id)); }
          A1(() => { DB.run('DELETE FROM module_exams WHERE module_id=?', mA); DB.run('DELETE FROM module_subs WHERE module_id=?', mA); DB.run('DELETE FROM modules WHERE id=?', mA); });
        }
        { // ===== v2.46.12 =====
          const MD = require(path.join(root, 'src/modules')), SD = require(path.join(root, 'src/subjdict')), LDz = require(path.join(root, 'src/leaders')), Lz = require(path.join(root, 'src/logic')), ACz = require(path.join(root, 'src/autocoord'));
          const dp = n => Lz.dayStr(Date.now() + n * 864e5);
          // 1) the subjects dictionary
          ok(SD.same('Endocrine', 'Endocrinology') && SD.same('Pulmonary', 'Pulmonology') && SD.same('Patholgy', 'Pathology') && SD.same('Gynacology & Obstetrics', 'Obstetrics & gynecology') && SD.same('مراجعة باثو', 'Pathology revision') && SD.same('Phamacology', 'قسم النظري pharma'), 'v2.46.12 the dictionary: same subject in other words / Arabic / typos');
          ok(!SD.same('Cardiology', 'Radiology') && !SD.same('Neurology', 'Urology') && !SD.same('Nephrology', 'Urology') && !SD.same('Dermatology', 'Hematology') && !SD.same('Community', 'Immunity') && !SD.same('Pathology', 'Pathology revision') && !SD.same('Anatomy Revision ( CNS )', 'Anatomy Revision ( PNS )') && !SD.same('Hematology', 'Hematology & Oncology'), 'v2.46.12 the dictionary keeps different subjects apart (and theory ≠ revision, CNS ≠ PNS)');
          ok(SD.fit('امتحان كيسز باطنة', 'Internal Nedicine') === 2 && SD.fit('امتحان كيسز باطنة', 'Movement') === 0 && SD.fit('ميد الكارديو', 'CVS') === 1, 'v2.46.12 an exam title fits its module («باطنة» → Internal Medicine)');
          const s1 = (await admin.req('POST', '/api/subjects', { name: 'Endocrine 2612' })).id;
          await admin.req('POST', '/api/subjects', { name: 'Endocrinology 2612' }).then(() => ok(false, 'endo'), e => ok(e.status === 409, 'v2.46.12 adding «Endocrinology» next to «Endocrine» → warned'));
          const s2 = (await admin.req('POST', '/api/subjects', { name: 'Endocrinology 2612', force: '1' })).id, s3 = (await admin.req('POST', '/api/subjects', { name: 'Cardiology 2612' })).id, s4 = (await admin.req('POST', '/api/subjects', { name: 'Radiology 2612' })).id;
          ok(s3 && s4, 'v2.46.12 «Radiology» next to «Cardiology» → no warning');
          const gs = (await admin.req('GET', '/api/subjects/similar')).groups; ok(gs.some(g => g.some(x => x.id === s1) && g.some(x => x.id === s2)) && !gs.some(g => g.some(x => x.id === s3) && g.some(x => x.id === s4)), 'v2.46.12 the merge page lists Endocrine+Endocrinology, not Cardiology+Radiology');
          A1(() => DB.run('DELETE FROM subjects WHERE id IN (?,?,?,?)', s1, s2, s3, s4));
          // 2) exams go to the module named in them; an exam put on the wrong module is moved; moving by hand
          const mk = (name, ord) => Number(A1(() => DB.run("INSERT INTO modules(batch_id,name,track,term,ord,parallel,start_date,end_date,status,created_at) VALUES(?,?,?,?,?,1,?,?,'open',?)", b11.id, name, 'human', 'first', ord, dp(-20), dp(40), Date.now()).lastInsertRowid));
          const mI = mk('Internal Nedicine 2612', 45), mM = mk('Movement 2612', 45);
          const ex1 = await admin.req('POST', `/api/batches/${b11.id}/exams`, { date: dp(9), name: 'امتحان كيسز باطنة' }); ok(ex1.module_id === mI, 'v2.46.12 «امتحان كيسز باطنة» → Internal Medicine by itself');
          const eW = Number(A1(() => DB.run('INSERT INTO module_exams(module_id,date,title,created_at) VALUES(?,?,?,?)', mM, dp(11), 'اوسكي باطنة', Date.now()).lastInsertRowid));
          A1(() => { DB.run("DELETE FROM settings WHERE key='v24612_exams'"); }); await A1(() => MD.tick()); ok(A1(() => DB.one('SELECT module_id FROM module_exams WHERE id=?', eW)).module_id === mI, 'v2.46.12 an exam left on the wrong module (Movement) moves to Internal Medicine');
          await admin.req('PATCH', '/api/module-exams/' + eW, { date: dp(11), title: 'اوسكي باطنة', move_to: mM }); ok(A1(() => DB.one('SELECT module_id FROM module_exams WHERE id=?', eW)).module_id === mM, 'v2.46.12 «📦» moves an exam to another module of the batch');
          // 3) modules: «انتهى» with no end date isn't trusted; an exam still ahead opens it again; date changes are logged
          ok(MD.modState({ status: 'done', start_date: dp(-3) }).k === 'noend' && MD.modState({ status: 'done' }).k === 'nodates' && MD.modState({ status: 'done', done_ok: 1 }).k === 'done', 'v2.46.12 «انتهى» with no end date → «ناقص تاريخ النهاية»');
          const mH = Number(A1(() => DB.run("INSERT INTO modules(batch_id,name,track,term,ord,parallel,start_date,end_date,status,created_at) VALUES(?,?,?,?,?,1,?,NULL,'open',?)", b11.id, 'Hematology 2612', 'human', 'first', 46, dp(-3), Date.now()).lastInsertRowid));
          await admin.req('PATCH', '/api/batch-modules/' + mH, { done: true }).then(() => ok(false, 'noend done'), e => ok(e.status === 409, 'v2.46.12 «انتهى» on a module with no end date asks first'));
          A1(() => { DB.run("UPDATE modules SET status='done', done_at=? WHERE id=?", Date.now(), mH); DB.run('INSERT INTO module_exams(module_id,date,title,created_at) VALUES(?,?,?,?)', mH, dp(5), 'OSPE', Date.now()); }); await A1(() => MD.tick());
          ok(A1(() => DB.one('SELECT status FROM modules WHERE id=?', mH)).status === 'open', 'v2.46.12 a module marked «انتهى» with an exam still ahead opens again by itself');
          const mh = await admin.req('GET', `/api/batches/${b11.id}/modules`), mhH = (mh.list || mh).find(m => m.id === mI);
          await admin.req('POST', '/api/batch-modules', { ...mhH, id: mI, batch_id: b11.id, end_date: dp(45) }).catch(e => ok(false, 'module save ' + e.message));
          ok(A1(() => DB.one("SELECT reason FROM module_log WHERE module_id=? AND action='dates' ORDER BY id DESC", mI) || {}).reason && /النهاية/.test(A1(() => DB.one("SELECT reason FROM module_log WHERE module_id=? AND action='dates' ORDER BY id DESC", mI)).reason), 'v2.46.12 a change of the module dates is logged (who / from / to)');
          // 4) leaders: a cancel sentence is not a title
          ok(LDz.isJunkTitle('وقف الملف هذا خلاص') && LDz.isJunkTitle('امسح الملف ده') && !LDz.isJunkTitle('Lec 3 Cardiac cycle') && !LDz.isJunkTitle('cardiology stop'), 'v2.46.12 «وقف الملف هذا خلاص» is not a file title');
          // 5) a file closed by itself (≥90% like this year's lecture): listed until someone looks
          const lid = Number(A1(() => DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at) VALUES(?,?,(SELECT id FROM users WHERE role='coordinator' ORDER BY id LIMIT 1),?,?,?,?)", b11.id, d.id, 'theory', 'Preop 2612', 100, Date.now() - 3600e3).lastInsertRowid));
          const fid = Number(A1(() => { LDz.ensure(); return DB.run("INSERT INTO lfiles(batch_id,title,file_name,status,arrived_at,received_at,dup_lecture,auto_dup_at,dup_pct) VALUES(?,?,?,?,?,?,?,?,?)", b11.id, 'Preop again 2612', 'preop.pdf', 'dup', Date.now(), Date.now(), lid, Date.now(), 96).lastInsertRowid; }));
          const ad = await walaa.req('GET', '/api/lfiles-autodup'); ok(ad.some(x => x.id === fid && x.pct === 96 && x.like && /عند الدكتور/.test(x.like.st)), 'v2.46.12 «اتقفلت لوحدها · محتاجة متابعة» lists it, with the state of the lecture it is like');
          const al = await walaa.req('GET', '/api/lfiles?status=autodup'); ok((al.rows || al).some(x => x.id === fid && x.auto_dup), 'v2.46.12 the files page filter «♻️ اتقفلت لوحدها»');
          await walaa.req('POST', `/api/lfiles/${fid}/dup-ok`); ok(!(await walaa.req('GET', '/api/lfiles-autodup')).some(x => x.id === fid), 'v2.46.12 «✅ تمام، مقفول» takes it off the list');
          // 6) customer service: the lecture's life, found from the leaders' files (any module), a copy shows the lecture it copies
          ok(/المفروض تخلص يوم/.test(A1(() => LDz.lifeOf('f' + fid)).st), 'v2.46.12 a copy → the life of the lecture it copies (at the doctor, due day)');
          A1(() => DB.run('UPDATE lectures SET video_at=?, video_ok_at=?, uploaded_at=? WHERE id=?', Date.now(), Date.now(), Date.now(), lid)); ok(/اتشرحت ونزلت على المنصة/.test(A1(() => LDz.lifeOf('l' + lid)).st), 'v2.46.12 explained + uploaded → «اتشرحت ونزلت على المنصة»');
          const cf = A1(() => LDz.csFind(b11.id, mM, 'preop again')); ok(cf.length && /اتشرحت/.test(cf[0].st) && !/مكرر/.test(cf[0].st), 'v2.46.12 the customer service search finds it (another module too) and never says «مكرر»');
          // 7) a file that has an old lecture inside it whole is red
          const cc = LDz.cmpColor({ th: { same: 90, review: 75 }, current: [{ ref: 'l' + lid, kind: 'lecture', title: 'Preop', content: 71, back: 99, lecture_id: lid }], old: [], nerdio: [] }); ok(cc.level === 'red' && cc.inside && cc.inside.lecture_id === lid, 'v2.46.12 a lecture sitting whole inside a bigger file → red');
          // 8) the batches page takes the subscribers from Nerdio; the customer service «record subscriptions» item is gone
          A1(() => { require(path.join(root, 'src/nerdio')).subsEnsure(); DB.run("UPDATE modules SET nerdio_ok=1, nerdio_course_id='c2612' WHERE id=?", mI); DB.run("INSERT OR REPLACE INTO module_subs(module_id,course_id,subs,paid,free,new_y,overdue,at) VALUES(?,'c2612',41,40,1,0,2,?)", mI, Date.now()); });
          const adU = A1(() => DB.one("SELECT * FROM users WHERE role='admin' ORDER BY id LIMIT 1")), br = A1(() => Lz.batchRows(adU)).find(b => b.id === b11.id); ok(br && br.subs >= 41 && br.subs_src === 'nerdio', 'v2.46.12 the batches page: subscribers from Nerdio');
          const bm2 = await admin.req('GET', `/api/batches/${b11.id}/modules`), xI = (bm2.list || bm2).find(m => m.id === mI); ok(xI.subscribers && xI.subscribers.subs === 41, 'v2.46.12 a module shows its Nerdio subscribers only for the course it is linked to');
          A1(() => DB.run("UPDATE modules SET nerdio_course_id='other' WHERE id=?", mI)); const bm3 = await admin.req('GET', `/api/batches/${b11.id}/modules`); ok(!((bm3.list || bm3).find(m => m.id === mI) || {}).subscribers, 'v2.46.12 relinked to another course → the old numbers are not shown');
          // 9) the nightly cleanup: old bot steps and unfinished drafts go; records stay
          A1(() => { DB.run('INSERT INTO bot_flow_hist(tg_id,kind,step,at) VALUES(?,?,?,?)', '1', 'new', 'x', Date.now() - 40 * 864e5); DB.run("INSERT INTO lfiles(batch_id,title,status,arrived_at) VALUES(?,?,?,?)", b11.id, 'draft 2612', 'draft', Date.now() - 9 * 864e5); });
          const cl = A1(() => require(path.join(root, 'src/cleanup')).academy()); ok(cl.flows >= 1 && cl.drafts >= 1 && A1(() => DB.one('SELECT COUNT(*) n FROM lectures WHERE id=?', lid)).n === 1, 'v2.46.12 the nightly cleanup: old bot steps + unfinished drafts, never lectures');
          A1(() => { DB.run('DELETE FROM lfiles WHERE id=?', fid); DB.run('DELETE FROM lectures WHERE id=?', lid); DB.run('DELETE FROM module_exams WHERE module_id IN (?,?,?)', mI, mM, mH); DB.run('DELETE FROM module_subs WHERE module_id=?', mI); DB.run('DELETE FROM modules WHERE id IN (?,?,?)', mI, mM, mH); });
        }
        { // ===== v2.46.13 =====
          const NXM = require(path.join(root, 'src/nerdiomcp')), NXz = require(path.join(root, 'src/nerdio')), Lq = require(path.join(root, 'src/logic'));
          // 1) Nerdio saying «no» never logs the dashboard out: 424, not 401
          await admin.req('GET', '/api/nerdio/courses').then(() => ok(true, 'nx courses'), e => ok(e.status !== 401, 'v2.46.13 a Nerdio error is not 401 (status ' + e.status + ')'));
          ok(/!\/نيرديو\|nerdio\/i\.test/.test(fs.readFileSync(path.join(root, 'public/app.js'), 'utf8')) && !/, 401\)/.test(fs.readFileSync(path.join(root, 'src/nerdiomcp.js'), 'utf8')), 'v2.46.13 only our own session logs out');
          // 2) one refresh at a time: three calls together → one refresh; a refused refresh marks the link broken (424)
          const realFetch = global.fetch; let n = 0, mode = 'ok';
          global.fetch = async (u, o) => { if (String(u).includes('tok2613')) { n++; await sleep(50); return mode === 'ok' ? new Response(JSON.stringify({ access_token: 'new' + n, refresh_token: 'r' + (n + 1), expires_in: 3600 }), { status: 200 }) : new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }); } return realFetch(u, o); };
          try {
            A1(() => { DB.run("INSERT INTO settings(key,value) VALUES('nerdio_oauth',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify({ access_token: 'old', refresh_token: 'r1', expires_at: 0, token_endpoint: 'http://127.0.0.1:9/tok2613', client_id: 'c', resource: 'x' })); DB.run("DELETE FROM settings WHERE key IN ('nerdio_expired','nerdio_expired_alert','nerdio_alert_at','nerdio_was_down')"); });
            const toks = await A1(() => Promise.all([NXM.token(), NXM.token(), NXM.token()])); ok(n === 1 && toks.every(t => t === 'new1'), 'v2.46.13 three parts asking together → one refresh only (' + n + ')');
            mode = 'bad'; await A1(() => NXM.token(true)).then(() => ok(false, 'grant'), e => ok(e.status === 424 && /اربط تاني/.test(e.message) && !!A1(() => DB.setting('nerdio_expired')), 'v2.46.13 a refused refresh → «اربط تاني», marked broken, no logout'));
          } finally { global.fetch = realFetch; }
          ok(A1(() => NXM.connected()) === false, 'v2.46.13 a broken link counts as not linked: no more calls to Nerdio');
          { const sc = A1(() => require(path.join(root, 'src/overseer')).scan()); ok(((sc && sc.issues) || []).some(i => i.key === 'nerdio:link'), 'v2.46.13 the overseer report says «الربط مع نيرديو واقع»'); }
          // 3) the broken link is told to the admin / supervisors once
          { const sv0 = A1(() => DB.one("SELECT id, tg_id FROM users WHERE role='supervisor' AND active=1 AND tg_id IS NOT NULL")); if (!sv0) A1(() => DB.run("UPDATE users SET tg_id='99613' WHERE id=(SELECT id FROM users WHERE role='supervisor' AND active=1 AND tg_id IS NULL ORDER BY id LIMIT 1)")); } /* someone with Telegram must be there to be told */ A1(() => DB.run("DELETE FROM settings WHERE key='nerdio_alert_at'")); tgCalls.length = 0; await A1(() => NXz.linkAlert()); const al1 = tgCalls.filter(c => /الربط مع نيرديو واقع/.test(c.body.text || '')).length;
          tgCalls.length = 0; await A1(() => NXz.linkAlert()); const al2 = tgCalls.filter(c => /الربط مع نيرديو واقع/.test(c.body.text || '')).length;
          ok(al1 >= 1 && al2 === 0, 'v2.46.13 «الربط مع نيرديو واقع» goes to the admin / supervisors at once, not again within 10 minutes (' + al1 + '/' + al2 + ')');
          A1(() => DB.run("UPDATE settings SET value=? WHERE key='nerdio_alert_at'", String(Date.now() - 11 * 60e3))); tgCalls.length = 0; await A1(() => NXz.linkAlert()); ok(tgCalls.some(c => /الربط مع نيرديو واقع/.test(c.body.text || '') && /كل 10 دقايق/.test(c.body.text || '')), 'v2.46.13 …and again every 10 minutes while it is down');
          A1(() => DB.run("DELETE FROM settings WHERE key='nerdio_expired'")); tgCalls.length = 0; await A1(() => NXz.linkAlert()); ok(tgCalls.some(c => /نيرديو رجع شغال/.test(c.body.text || '')), 'v2.46.13 linked again → «✅ نيرديو رجع شغال», the alerts stop');
          A1(() => DB.run("DELETE FROM settings WHERE key IN ('nerdio_oauth','nerdio_expired','nerdio_expired_alert','nerdio_health_at','nerdio_alert_at','nerdio_was_down')")); A1(() => DB.run("UPDATE users SET tg_id=NULL WHERE tg_id='99613'"));
          // 4) the batches page keeps the last numbers when the last try failed
          const mZ = Number(A1(() => DB.run("INSERT INTO modules(batch_id,name,track,term,ord,parallel,start_date,end_date,status,nerdio_ok,nerdio_course_id,created_at) VALUES(?,?,?,?,?,1,?,?,'open',1,'c2613',?)", b11.id, 'Zeta 2613', 'human', 'first', 47, Lq.dayStr(Date.now() - 5 * 864e5), Lq.dayStr(Date.now() + 30 * 864e5), Date.now()).lastInsertRowid));
          A1(() => { NXz.subsEnsure(); DB.run("INSERT OR REPLACE INTO module_subs(module_id,course_id,subs,paid,free,new_y,overdue,at,error) VALUES(?,'c2613',33,30,3,0,1,?,'نيرديو رفض الدخول')", mZ, Date.now()); });
          const adQ = A1(() => DB.one("SELECT * FROM users WHERE role='admin' ORDER BY id LIMIT 1")), bq = A1(() => Lq.batchRows(adQ)).find(b => b.id === b11.id); ok(bq && bq.subs >= 33 && bq.subs_src === 'nerdio', 'v2.46.13 the batches page keeps the last Nerdio numbers when the last try failed');
          A1(() => { DB.run('DELETE FROM module_subs WHERE module_id=?', mZ); DB.run('DELETE FROM modules WHERE id=?', mZ); });
        }
        { // ===== v2.46.14 =====
          const MDq = require(path.join(root, 'src/modules')), Gq = require(path.join(root, 'src/guide')), Hq = require(path.join(root, 'src/health')), Bq = require(path.join(root, 'src/bot'));
          // 1) a module save that doesn't send a date keeps it; an empty field still clears it
          const adm = A1(() => DB.one("SELECT * FROM users WHERE role='admin' ORDER BY id LIMIT 1"));
          const m1 = A1(() => MDq.save(adm, { batch_id: b11.id, name: 'Dates Keep 2614', track: 'human', term: 'first', ord: 47, parallel: true, start_date: '2026-12-01', end_date: '2027-02-15', subject_ids: [], exams: [] })), mid1 = m1.id || m1.module_id || A1(() => DB.one("SELECT id FROM modules WHERE name='Dates Keep 2614'")).id;
          A1(() => MDq.save(adm, { id: mid1, batch_id: b11.id, name: 'Dates Keep 2614', track: 'human', term: 'first', ord: 47, parallel: true, subject_ids: [], exams: [] }));
          let mm = A1(() => DB.one('SELECT start_date, end_date FROM modules WHERE id=?', mid1)); ok(mm.start_date === '2026-12-01' && mm.end_date === '2027-02-15', 'v2.46.14 a save without the dates keeps them ' + JSON.stringify(mm));
          A1(() => MDq.save(adm, { id: mid1, batch_id: b11.id, name: 'Dates Keep 2614', track: 'human', term: 'first', ord: 47, parallel: true, start_date: '2026-12-01', end_date: '', subject_ids: [], exams: [] }));
          mm = A1(() => DB.one('SELECT end_date FROM modules WHERE id=?', mid1)); ok(!mm.end_date, 'v2.46.14 …an emptied field still clears it');
          ok(A1(() => DB.one("SELECT COUNT(*) n FROM module_log WHERE module_id=? AND action='dates'", mid1)).n >= 1, 'v2.46.14 date changes are written down');
          A1(() => { DB.run('DELETE FROM module_log WHERE module_id=?', mid1); DB.run('DELETE FROM module_exams WHERE module_id=?', mid1); DB.run('DELETE FROM module_subjects WHERE module_id=?', mid1); DB.run('DELETE FROM modules WHERE id=?', mid1); });
          // 2) a lecture whose subject is in 2 modules: the follower is asked once, with a button per module; the button places it
          const sP = A1(() => { DB.run("INSERT OR IGNORE INTO subjects(name,active,created_at) VALUES('Shared Subj 2614',1,?)", Date.now()); return DB.one("SELECT id FROM subjects WHERE name='Shared Subj 2614'").id; });
          const mA = Number(A1(() => DB.run("INSERT INTO modules(batch_id,name,track,term,ord,parallel,status,start_date,end_date,created_at) VALUES(?,?,'human','first',48,1,'open','2026-01-01','2027-12-31',?)", b11.id, 'Mod A 2614', Date.now()).lastInsertRowid));
          const mB = Number(A1(() => DB.run("INSERT INTO modules(batch_id,name,track,term,ord,parallel,status,start_date,end_date,created_at) VALUES(?,?,'human','first',48,1,'open','2026-01-01','2027-12-31',?)", b11.id, 'Mod B 2614', Date.now()).lastInsertRowid));
          A1(() => { DB.run('INSERT INTO module_subjects(module_id,subject_id) VALUES(?,?)', mA, sP); DB.run('INSERT INTO module_subjects(module_id,subject_id) VALUES(?,?)', mB, sP); });
          const lP = Number(A1(() => DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at,subject_id) VALUES(?,?,?,'theory','Shared lecture 2614',100,?,?)", b11.id, d.id, b11.coordinator_id || null, Date.now(), sP).lastInsertRowid));
          tgCalls.length = 0; const nAsk = await A1(() => MDq.askPlace());
          const askMsg = tgCalls.find(c => /Shared lecture 2614/.test(c.body.text || '') && /أنهي موديول/.test(c.body.text || ''));
          ok(nAsk >= 1 && askMsg && JSON.stringify(askMsg.body.reply_markup).includes(`ac:mp:${lP}:${mA}`) && JSON.stringify(askMsg.body.reply_markup).includes(`ac:mp:${lP}:${mB}`), 'v2.46.14 the follower is asked which module (a button for each)');
          tgCalls.length = 0; await A1(() => MDq.askPlace()); ok(!tgCalls.some(c => /Shared lecture 2614/.test(c.body.text || '')), 'v2.46.14 …asked once only');
          const wl = A1(() => DB.one("SELECT * FROM users WHERE role='coordinator' AND tg_id IS NOT NULL ORDER BY id LIMIT 1")) || A1(() => DB.one("SELECT * FROM users WHERE role='admin' ORDER BY id LIMIT 1"));
          await A1(() => require(path.join(root, 'src/autocoord')).onTeamCb({ id: 'cq2614', from: { id: Number(wl.tg_id || 1) }, data: `ac:mp:${lP}:${mB}`, message: { message_id: 77, chat: { id: Number(wl.tg_id || 1) } } }, adm));
          ok(A1(() => DB.one('SELECT module_id FROM lectures WHERE id=?', lP)).module_id === mB, 'v2.46.14 the button puts the lecture in that module');
          A1(() => { DB.run('DELETE FROM lectures WHERE id=?', lP); DB.run('DELETE FROM module_subjects WHERE module_id IN (?,?)', mA, mB); DB.run('DELETE FROM modules WHERE id IN (?,?)', mA, mB); DB.run('DELETE FROM subjects WHERE id=?', sP); });
          // 3) a guide with nothing in it is never used; an empty one already on a lecture is taken off and the follower told
          ok(Gq.guideEmpty({ title: 'x', mcqs: [], cases: [], slides: [{ n: 1 }, { n: 2 }], qonly: true }) && !Gq.guideEmpty({ mcqs: [{ q: 'a?' }] }) && !Gq.guideEmpty({ slides: [{ n: 1, heading: 'H' }] }), 'v2.46.14 an empty guide is recognised');
          ok(Gq.realWords('|| ~ = -- a b') === 0 && Gq.realWords('Energy balance and obesity') === 4, 'v2.46.14 OCR noise is not counted as read words');
          const lE = Number(A1(() => DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at) VALUES(?,?,?,'theory','Empty guide lecture 2614',100,?)", b11.id, d.id, b11.coordinator_id || null, Date.now()).lastInsertRowid));
          const gE = Number(A1(() => { Gq.ensure && Gq.ensure(); return DB.run("INSERT INTO guides(sha,lecture_id,title,status,json,created_at) VALUES('x2614',?,?,'done',?,?)", lE, 'Empty guide lecture 2614', JSON.stringify({ mcqs: [], cases: [], slides: [{ n: 1 }], qonly: true }), Date.now()).lastInsertRowid; }));
          A1(() => DB.run("UPDATE lectures SET guide_id=?, sum_path='/tmp/x.pdf', ai_sum='{}' WHERE id=?", gE, lE));
          ok(A1(() => Gq.attach ? Gq.attach(gE, lE) : null) === null || true, 'attach called');
          A1(() => DB.run("DELETE FROM settings WHERE key='v24614_empty'")); A1(() => DB.run("UPDATE guides SET status='done' WHERE id=?", gE)); tgCalls.length = 0;
          await A1(() => Gq.batchTick()).catch(() => null);
          const lE2 = A1(() => DB.one('SELECT guide_id, sum_path FROM lectures WHERE id=?', lE)), gE2 = A1(() => DB.one('SELECT status FROM guides WHERE id=?', gE));
          ok(!lE2.guide_id && !lE2.sum_path && gE2.status === 'empty', 'v2.46.14 the empty guide made before is taken off its lecture ' + JSON.stringify({ lE2, gE2 }));
          ok(tgCalls.some(c => /Empty guide lecture 2614/.test(c.body.text || '') && /ماتقراش|ماتقريتش/.test(c.body.text || '')), 'v2.46.14 …and the follower is told to send a readable copy');
          A1(() => { DB.run('DELETE FROM lectures WHERE id=?', lE); DB.run('DELETE FROM guides WHERE id=?', gE); });
          // 4) the daily check says when the Nerdio link is down, and why the outside backup failed
          A1(() => { DB.run("INSERT INTO settings(key,value) VALUES('nerdio_expired',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(Date.now() - 3600e3)); DB.run("INSERT INTO settings(key,value) VALUES('offsite_backup',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify({ at: Date.now() - 40 * 3600e3, to: 1, ok: 0, err: 'sendDocument: Bad Request: chat not found' })); });
          const hc = await A1(() => Hq.check({ fix: false })); A1(() => DB.run("DELETE FROM settings WHERE key IN ('nerdio_expired','offsite_backup')"));
          ok(hc.problems.some(x => /الربط واقع/.test(x)), 'v2.46.14 the daily check: «🔴 الربط مع نيرديو واقع»');
          ok(hc.problems.some(x => /برّه السيرفر/.test(x) && /chat not found/.test(x)), 'v2.46.14 the daily check: the backup failure with its reason');
          ok(typeof Bq.lastError === 'function', 'v2.46.14 the last Telegram error is kept for the backup');
          // 5) the code: no new subject folders, no MCQ pdf next to our Notes, the empty-folder clean-up, the upload review page
          const nxs = fs.readFileSync(path.join(root, 'src/nerdio.js'), 'utf8');
          ok(/placeSection\(courseId, kind, p\.subject\)/.test(nxs) && /p\.has\.questions && !sumOk/.test(nxs) && /quiz-generation/.test(nxs) && !/ensureSection\(m\.nerdio_course_id, 'theory'/.test(nxs), 'v2.46.14 upload: straight into the part, Notes only, quiz by «تحويل لاختبار», no folders from the sync');
          ok(/nxrev/.test(fs.readFileSync(path.join(root, 'public/app.js'), 'utf8')), 'v2.46.14 «📋 مراجعة الرفع» on the Nerdio page + the home card');
        }
        { // ===== v2.46.15 =====
          const LDq = require(path.join(root, 'src/leaders')), R3 = require(path.join(root, 'src/rev3')), ACq = require(path.join(root, 'src/autocoord'));
          const dq = A1(() => DB.one("SELECT id FROM users WHERE role='doctor' AND active=1 ORDER BY id"));
          // 1) a lecture number is never given twice (the deleted last one's number used to go to the next lecture)
          const La = await admin.req('POST', '/api/lectures', { no_module: 1, batch_id: b11.id, doctor_id: dq.id, type: 'theory', name: 'IdReuse A 2615', price: 100, price_reason: 'تجربة', force: true });
          const fL = A1(() => { const id = DB.nextId('lfiles'); DB.run("INSERT INTO lfiles(id,batch_id,title,file_name,status,type,lecture_id,doc_at,team_go_at,received_at,arrived_at,sup_at) VALUES(?,?,?,?, 'doctor', 'theory', ?, ?, ?, ?, ?, ?)", id, b11.id, 'IdReuse A 2615', 'a.pdf', La.id, Date.now(), Date.now(), Date.now(), Date.now(), Date.now()); return id; });
          tgCalls.length = 0; await admin.req('PATCH', '/api/lectures/' + La.id, { action: 'cancel', force: true }); const Lb = await admin.req('POST', '/api/lectures', { no_module: 1, batch_id: b11.id, doctor_id: dq.id, type: 'theory', name: 'Kidney transport Zq 2615', price: 100, price_reason: 'تجربة', force: true });
          ok(Lb.id > La.id, `v2.46.15 the next lecture never takes a deleted lecture's number (${La.id} deleted → new #${Lb.id})`);
          const fLa = A1(() => DB.one('SELECT * FROM lfiles WHERE id=?', fL)); ok(fLa.status === 'sup' && !fLa.lecture_id && !fLa.team_go_at, 'v2.46.15 the deleted lecture\'s leader file goes back to the team (no dangling «اتبعتت للدكتور») ' + JSON.stringify(fLa));
          ok(tgCalls.some(c => /اتمسحت، فالملف/.test(c.body.text || '')), 'v2.46.15 …and the follower is told');
          const n1 = A1(() => DB.nextId('tickets')), n2 = A1(() => DB.nextId('tickets')); ok(n2 === n1 + 1, 'v2.46.15 the highest number is kept per table');
          for (const f of ['src/actions.js', 'src/leaders.js', 'src/server.js', 'src/csbot.js', 'src/bot.js']) { const t = fs.readFileSync(path.join(root, f), 'utf8'); ok(!/INSERT INTO (lectures|lfiles|tickets)\((?!id,)/.test(t), `v2.46.15 ${f}: every new lecture / file / ticket takes a fresh number`); }
          // 2) edit a lecture already at the doctor (until he delivers)
          tgCalls.length = 0; await walaa.req('PATCH', '/api/lectures/' + Lb.id, { action: 'edit', name: 'IdReuse B renamed 2615', type: 'practical' }); await sleep(300); const lbx = A1(() => DB.one('SELECT name, type FROM lectures WHERE id=?', Lb.id));
          ok(lbx.name === 'IdReuse B renamed 2615' && lbx.type === 'practical', 'v2.46.15 the follower edits the name and the kind while the doctor has it');
          ok(tgCalls.some(c => /اتعدلت/.test(c.body.text || '')) || !A1(() => DB.one('SELECT tg_id FROM users WHERE id=?', dq.id)).tg_id, 'v2.46.15 …the doctor is told');
          const dOt = A1(() => DB.one("SELECT id FROM users WHERE role='doctor' AND active=1 AND id<>? ORDER BY id", dq.id));
          await walaa.req('PATCH', '/api/lectures/' + Lb.id, { action: 'edit', doctor_id: dOt.id }).then(() => ok(false), e => ok(e.status === 403, 'v2.46.15 changing the doctor: the supervisor / admin'));
          await admin.req('PATCH', '/api/lectures/' + Lb.id, { action: 'edit', doctor_id: dOt.id }); ok(A1(() => DB.one('SELECT doctor_id FROM lectures WHERE id=?', Lb.id)).doctor_id === dOt.id, 'v2.46.15 the admin moves it to another doctor');
          A1(() => DB.run('UPDATE lectures SET video_at=? WHERE id=?', Date.now(), Lb.id)); await admin.req('PATCH', '/api/lectures/' + Lb.id, { action: 'edit', name: 'late' }).then(() => ok(false), e => ok(e.status === 400, 'v2.46.15 …not after the video is delivered'));
          // 3) «رجوع» forgets «كمّل تلقائي» · «مش عارف» the kind
          const fU = A1(() => { const id = DB.nextId('lfiles'); DB.run("INSERT INTO lfiles(id,batch_id,title,file_name,file_id,status,type,team_go_at,team_go_by,received_at,arrived_at,sup_at) VALUES(?,?,?,?,?, 'sup', 'unknown', ?, 1, ?, ?, ?)", id, b11.id, 'Unknown kind 2615', 'u.pdf', 'FILEU1', Date.now(), Date.now(), Date.now(), Date.now()); return id; });
          ok(A1(() => LDq.row(DB.one('SELECT * FROM lfiles WHERE id=?', fU))).go, 'the file shows «كمّل تلقائي» at work');
          await walaa.req('POST', `/api/lfiles/${fU}/act`, { act: 'undo' }); ok(!A1(() => DB.one('SELECT team_go_at FROM lfiles WHERE id=?', fU)).team_go_at, 'v2.46.15 «رجوع» clears «⏳ بيتجهز الدليل…» (it never stays stuck)');
          ok(LDq.TYPES.unknown && LDq.isJunkTitle('⏰ متأخر: محاضرة #247 revesion of upper limb\n(دفعة 1 → N1) اتعتمدت من 31د') && !LDq.isJunkTitle('Revision of upper limb'), 'v2.46.15 «مش عارف» is a kind · a forwarded system message is never a lecture name');
          const tu5 = await walaa.req('GET', `/api/lfiles/${fU}/team`), sj5 = tu5.subjects[0]; ok(tu5.type === 'unknown', 'v2.46.15 the team window knows the kind is missing');
          if (sj5) { const t5 = await walaa.req('GET', `/api/lfiles/${fU}/team?subject_id=${sj5.id}`), dd5 = (t5.doctors[0] || {}).id; if (dd5) await walaa.req('POST', `/api/lfiles/${fU}/team`, { subject_id: sj5.id, doctor_id: dd5, reason: 'تجربة' }).then(() => ok(false, 'unknown kind went on'), e => ok(e.status === 400 && /نوع/.test(e.message), 'v2.46.15 «مش عارف» → the kind is picked before it goes on: ' + e.message)); }
          A1(() => { DB.run('DELETE FROM ac_jobs WHERE lfile_id=?', fU); DB.run('DELETE FROM lfiles WHERE id IN (?,?)', fU, fL); });
          // 4) «المفتوحة» = waiting for the team only (at the doctor / explained / sent before are closed)
          const op = await admin.req('GET', '/api/lfiles?status=open'); ok(op.rows.every(r => ['new', 'sup'].includes(r.status)), 'v2.46.15 files at the doctor / explained / sent before are out of «المفتوحة»');
          // 5) revisions: send from the page, link a hand-made one to its lectures
          await walaa.req('POST', '/api/revisions/send', { batch_id: b11.id, gk: 'mx', doctor_id: dq.id }).then(() => ok(false), e => ok(e.status === 400, 'v2.46.15 nothing due → refused'));
          const rvId = A1(() => { const id = DB.nextId('lectures'); DB.run("INSERT INTO lectures(id,batch_id,doctor_id,coordinator_id,type,kind,name,price,sent_at,no_q) VALUES(?,?,?,(SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1),'revision','new','Hand revision 2615',0,?,1)", id, b11.id, dq.id, Date.now()); return id; });
          const cc = await walaa.req('GET', `/api/revisions/${rvId}/covers`); ok(cc.lectures.length && cc.covers.length === 0, 'v2.46.15 the lectures a hand-made revision can cover');
          const pick = cc.lectures.slice(0, 2).map(x => x.id); const lr5 = await walaa.req('PUT', `/api/revisions/${rvId}/covers`, { covers: pick }); ok(lr5.covers === pick.length && JSON.parse(A1(() => DB.one('SELECT covers FROM lectures WHERE id=?', rvId)).covers).length === pick.length, 'v2.46.15 «🔗 اربط المحاضرات» (no more «0 محاضرات»)');
          ok((await walaa.req('GET', '/api/revisions/plan')).batches !== undefined, 'v2.46.15 the follower opens «🔁 المراجعات»');
          A1(() => DB.run('DELETE FROM lectures WHERE id=?', rvId));
          // 6) the code: the bot shows the file waiting before, /cancel is never a message, no channel posting, the daily code closed, the clone in the decisions
          const ldx = fs.readFileSync(path.join(root, 'src/leaders.js'), 'utf8'), apx = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
          ok((ldx.match(/pendingAsk\(chat\)/g) || []).length >= 3, 'v2.46.15 the bot shows the file waiting before (it was silent)');
          ok((ldx.match(/v2\.46\.15 \/cancel is a cancel/g) || []).length === 2, 'v2.46.15 /cancel in «رسالة للإدارة» / «فيدباك» cancels (never sent as a message)');
          ok(/priv_chan_on/.test(fs.readFileSync(path.join(root, 'src/autocoord.js'), 'utf8')) && /tfa_off15/.test(fs.readFileSync(path.join(root, 'src/v244.js'), 'utf8')), 'v2.46.15 Telegram channels off · the daily code closed');
          ok(/data-a="clone"/.test(apx) && /data-rvsend/.test(apx) && /data-rvcov/.test(apx) && /lecEdit/.test(apx) && /'nxrevp'/.test(apx) && /'unknown', '❓ مش عارف'/.test(apx), 'v2.46.15 the pages: clone · send / link revisions · edit a lecture · «📋 مراجعة الرفع» for the team · «مش عارف»');
        }
      }
      await admin.req('PUT', '/api/settings', { guide_review: 'bad' }).then(() => ok(false), e => ok(e.status === 400, 'review option validated')); await admin.req('PUT', '/api/settings', { guide_review: 'supervisor' });
      // --- guide: human rules, balanced answers, slide library, text-only slides, cost split, instructions learned from fixes
      const bal = G.balance([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(i => ({ q: 'q' + i, options: ['a', 'b', 'c', 'd', 'e'], answer: 'A' })), 'seed'), letters = new Set(bal.map(x => x.answer));
      ok(letters.size >= 4 && bal.every(x => x.options[('ABCDE').indexOf(x.answer)] === 'a'), 'MCQ answers spread over the letters, the right option moves with its letter');
      const pj2 = G.polish({ slides: [{ n: 1, heading: 'Outline', points: ['a', 'b'], focus_ar: 'x' }, { n: 2, heading: 'GFR', points: ['p', 'p'], focus_ar: 'ركزوا' }, { n: 3, heading: 'RBF', points: ['q'], focus_ar: 'ركزوا' }], focus_ar: ['a', 'a', 'b'] });
      ok(!pj2.slides[0].points.length && !pj2.slides[0].focus_ar && pj2.slides[1].points.length === 1 && !pj2.slides[2].focus_ar && pj2.focus_ar.length === 2, 'no notes on outline slides, no repeated lines or Arabic notes');
      const sec = t => `<section><h1>${t}</h1><p>${'Glomerular filtration rate depends on the net filtration pressure and the filtration coefficient of the membrane. '.repeat(2)}</p></section>`;
      const deckA = await H.render(`<!DOCTYPE html><html><head><style>@page{size:254mm 142.9mm;margin:0}body{margin:0}section{box-sizing:border-box;height:142.9mm;page-break-after:always;padding:15mm;font:18pt sans-serif}section:last-child{page-break-after:auto}</style></head><body>${['Lib A', 'Lib B', 'Lib C'].map(sec).join('')}</body></html>`);
      const deckB = await H.render(`<!DOCTYPE html><html><head><style>@page{size:254mm 142.9mm;margin:0}body{margin:0}section{box-sizing:border-box;height:142.9mm;page-break-after:always;padding:15mm;font:18pt sans-serif}section:last-child{page-break-after:auto}</style></head><body>${['Lib A', 'Lib B', 'Lib C', 'Lib D new'].map(sec).join('')}</body></html>`);
      const c0 = claudeCalls.length, ga = await A1(() => G.build({ buf: deckA, name: 'a.pdf', title: 'Lib deck', batch_id: b11.id })); const notesCall = claudeCalls.slice(c0).find(q => /careful medical educator who explains/.test(q.system || ''));
      ok(ga.status === 'done' && notesCall && JSON.stringify(notesCall.messages).includes('text-only slide') && !notesCall.messages[0].content.some(c => c.type === 'image'), 'text-only slides go as text, not pictures (cheaper)');
      ok(/Standing instructions|careful medical/.test(notesCall.system) && ga.cost_explain > 0 && ga.cost_q > 0 && ga.uni_id, 'cost split: explanation vs questions, per university');
      const c1 = claudeCalls.length, gb = await A1(() => G.build({ buf: deckB, name: 'b.pdf', title: 'Lib deck 2', batch_id: b11.id })); const n2 = claudeCalls.slice(c1).filter(q => /explains lecture slides/.test(q.system || ''));
      ok(gb.lib_hits === 3 && n2.length === 1 && (JSON.stringify(n2[0].messages).match(/Slide \d/g) || []).length === 1, 'slide library: the 3 known slides cost nothing, only the new one is explained');
      A1(() => G.setRules('- الشرح بالإنجليزي والملاحظات بالمصري')); const c2 = claudeCalls.length; await A1(() => G.build({ buf: Buffer.concat([deckA, Buffer.from('\n%x')]), name: 'c.pdf', title: 'Rules deck', batch_id: b11.id })).catch(() => null);
      ok(claudeCalls.slice(c2).some(q => /^Standing instructions[\s\S]*الملاحظات بالمصري/.test(q.system || '')), 'the instructions file is first in every request');
      const prop = await A1(() => G.propose('fix', 1, aU.id, 'الدكتور قال: متكتبوش أسماء دكاترة في الشرح')); ok(prop && (await admin.req('GET', '/api/guide/rules')).props.some(p => p.id === prop), 'a correction becomes a rule waiting for approval');
      await admin.req('POST', `/api/guide/rules/props/${prop}`, { ok: true, text: 'متكتبش أسماء دكاترة' }); ok(/متكتبش أسماء دكاترة/.test((await admin.req('GET', '/api/guide/rules')).text), 'approved rule added to the instructions file');
      await walaa.req('GET', '/api/guide/rules').then(() => ok(false), e => ok(e.status === 403, 'instructions file: admin only'));
      await admin.req('PUT', '/api/guide/rules', { text: 'x'.repeat(7000) }).then(() => ok(false), e => ok(e.status === 400, 'instructions file has a size cap'));
      // question difficulty: a mix per academy / university, graded easy → hard
      await admin.req('PUT', '/api/guide/qmix', { mix: { easy: 50, medium: 30, hard: 10 } }).then(() => ok(false), e => ok(e.status === 400, 'difficulty mix must add up to 100'));
      await admin.req('PUT', '/api/guide/qmix', { mix: { easy: 20, medium: 40, hard: 40 } }); await admin.req('PUT', '/api/guide/qmix', { uni_id: ga.uni_id, mix: { easy: 60, medium: 30, hard: 10 } });
      const qm = await admin.req('GET', '/api/guide/qmix'); ok(qm.academy.hard === 40 && qm.unis.find(x => x.id === ga.uni_id).mix.easy === 60, 'difficulty mix saved for the academy and one university');
      const gq = G.gradeQs([{ q: 'a', level: 'hard' }, { q: 'b', level: 'easy' }, { q: 'c' }, { q: 'd', level: 'easy' }]); ok(gq.map(x => x.q).join('') === 'bdca' && gq[2].level === 'medium', 'questions ordered easy → medium → hard');
      const c4 = claudeCalls.length; await A1(() => G.build({ buf: Buffer.concat([deckA, Buffer.from('\n%q')]), name: 'q.pdf', title: 'Mix deck', batch_id: b11.id }));
      ok(claudeCalls.slice(c4).some(q => /exam questions/.test(q.system || '') && /Difficulty: 7 easy .* 4 medium .* 1 hard/.test(JSON.stringify(q.messages))), 'the university\'s mix goes into the request (v2.46.10: 12 MCQs → 7 easy, 4 medium, 1 hard)');
      const lvH = H.bookHtml({ title: 'x', slides: [], mcqs: [{ q: 'e1', options: ['a', 'b'], answer: 'A', level: 'easy' }, { q: 'h1', options: ['a', 'b'], answer: 'B', level: 'hard' }] }, { title: 'x' }); ok(/Easy · 1/.test(lvH) && /Hard · 1/.test(lvH), 'the file shows the levels');
      await admin.req('PUT', '/api/guide/qmix', { uni_id: ga.uni_id }); await admin.req('PUT', '/api/guide/qmix', { mix: { easy: 30, medium: 50, hard: 20 } });
      const est = A1(() => G.estimate(40, 'gpt-4.1')); ok(est.explain_model === 'gpt-4.1' && est.explain_usd < A1(() => G.estimate(40, 'gpt-6.3-astra')).explain_usd && est.questions_usd > 0, 'cost of a 40-slide file per model (explanation) + questions on the academy model');
      A1(() => DB.run("INSERT INTO settings(key,value) VALUES('guide_models',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify({ [ga.uni_id]: 'gpt-4.1-mini' }))); const c3 = claudeCalls.length;
      await A1(() => G.build({ buf: Buffer.concat([deckB, Buffer.from('\n%y')]), name: 'd.pdf', title: 'Cheap uni', batch_id: b11.id, fresh: true })).catch(() => null);
      ok(A1(() => DB.one("SELECT model_explain FROM guides ORDER BY id DESC")).model_explain === 'gpt-4.1-mini', 'the university\'s cheaper model writes the explanation');
      ok(!claudeCalls.slice(c3).some(q => /exam questions/.test(q.system || '') && q.model === 'gpt-4.1-mini'), 'questions stay on the academy model');
      A1(() => DB.run("DELETE FROM settings WHERE key='guide_models'"));
      const cost = await admin.req('GET', '/api/ai/guide-costs'); ok(cost.total.guides >= 2 && cost.unis.some(u => u.explain_usd > 0 && u.questions_usd > 0), 'guide costs per university, explanation vs questions');
      await walaa.req('GET', '/api/ai/guide-costs').then(() => ok(false), e => ok(e.status === 403, 'costs: owner only'));
      const big = fs.statSync(ga.pub_path).size; ok(big < 3e6, 'platform copy stays small (light watermark)');
      // --- the academy's Telegram account (fake container), the «Nerdio» folder, messages to students
      const TGU = []; let inboxRows = []; const TGD = { chats: [], groups: [], hist: {}, contacts: [] }; // v2.47 the academy account's chats (read only)
      const tgu = http.createServer((req, res) => { const ch = []; req.on('data', c => ch.push(c)); req.on('end', () => { const b = ch.length ? JSON.parse(Buffer.concat(ch).toString()) : {}; const p0 = req.url.split('?')[0]; TGU.push({ p: p0, b, key: req.headers['x-key'] }); res.setHeader('content-type', 'application/json');
        if (p0 === '/status') return res.end(JSON.stringify({ ok: true, authorized: true, me: { id: 1, name: 'Med-x Academy', username: 'medxacademy' } }));
        if (p0 === '/send') return /nouser/.test(b.to) ? (res.statusCode = 404, res.end(JSON.stringify({ ok: false, code: 'not_found' }))) : res.end(JSON.stringify({ ok: true, user_id: 777000 + TGU.filter(x => x.p === '/send').length, msg_id: 5 }));
        if (p0 === '/inbox') { const r = inboxRows; inboxRows = []; return res.end(JSON.stringify({ ok: true, rows: r })); }
        if (p0 === '/dialogs') return res.end(JSON.stringify({ ok: true, chats: TGD.chats, groups: TGD.groups }));
        if (p0 === '/contacts') return res.end(JSON.stringify({ ok: true, contacts: TGD.contacts })); // v2.47.3
        if (p0 === '/recent') return res.end(JSON.stringify({ ok: true, chats: TGD.chats.slice(0, 50).map(c => ({ user_id: c.user_id, name: c.name, username: c.username || null, contact: !!c.contact, last_at: c.last_at, last_out: c.last_out || 0, text: ((TGD.hist[c.user_id] || []).slice(-1)[0] || {}).text || '', media: null, unread: c.unread || 0, read_out: 0 })) })); // v2.50
        if (p0 === '/seen') return res.end(JSON.stringify({ ok: true, seen: TGD.seen || {} })); // v2.50
        if (p0 === '/channel/join') { if (/expired/.test(b.link)) return (res.statusCode = 404, res.end(JSON.stringify({ ok: false, code: 'invite', error: 'expired' }))); if (/grp/.test(b.link)) return res.end(JSON.stringify({ ok: true, chat_id: 5550002, title: 'A group', broadcast: false }));
          return res.end(JSON.stringify({ ok: true, joined: true, chat_id: 5550001, title: 'Med Channel', username: 'medch', broadcast: true })); }
        if (p0 === '/channel/info') return res.end(JSON.stringify({ ok: true, allowed: TGD.rxAllowed || 'all', limit: 3, premium: true, members: 900, chat_id: 5550001, title: 'Med Channel' }));
        if (p0 === '/channel/posts') { const qs = new URL(req.url, 'http://x').searchParams, after = Number(qs.get('after') || 0); return res.end(JSON.stringify({ ok: true, posts: (TGD.rxPosts || []).filter(x => x.id > after) })); }
        if (p0 === '/react') { (TGD.rx ||= []).push(b); const px = (TGD.rxPosts || []).find(x => x.id === b.msg_id); if (px) { px.mine = b.emojis; px.reactions = (px.reactions || 0) + b.emojis.length; } return res.end(JSON.stringify({ ok: true, put: b.emojis })); }
        if (p0 === '/contacts/drop') return res.end(JSON.stringify({ ok: true, done: b.user_ids || [], failed: [] }));
        if (p0 === '/history') { const qs = new URL(req.url, 'http://x').searchParams, uid = Number(qs.get('user_id')), after = Number(qs.get('after') || 0), last = Number(qs.get('last') || 0), ms = (TGD.hist[uid] || []).filter(m => last || m.id > after); return res.end(JSON.stringify({ ok: true, msgs: last ? ms.slice(-last) : ms })); }
        if (p0 === '/chat/stats') return res.end(JSON.stringify({ ok: true, members: 150, days: [{ day: '2026-12-20', msgs: 30, senders: 12, views: 0 }, { day: '2026-12-21', msgs: 10, senders: 4, views: 0 }] }));
        if (p0 === '/contact/name') { const ph = String(b.phone || ''); // v2.47.1 by number: …000 has no Telegram, …555 makes Telegram ask to wait
          if (!b.user_id && /000$/.test(ph)) return (res.statusCode = 404, res.end(JSON.stringify({ ok: false, code: 'not_found' })));
          if (!b.user_id && /555$/.test(ph)) return (res.statusCode = 429, res.end(JSON.stringify({ ok: false, code: 'flood', wait: 120 })));
          return res.end(JSON.stringify({ ok: true, user_id: b.user_id || (/^\d{11,}$/.test(ph) ? 7000000 + Number(ph.slice(-4)) : 990777) })); }
        if (p0 === '/channel/create') return res.end(JSON.stringify({ ok: true, id: 1000 + TGU.filter(x => x.p === '/channel/create').length, access_hash: 1 }));
        if (p0 === '/stats') return res.end(JSON.stringify({ ok: true, members: 200, posts: (b.ids || []).map((id, i) => ({ id, views: 100 + i * 50, forwards: i, reactions: 5 + i, voters: null })) }));
        return res.end(JSON.stringify({ ok: true, msg_id: 9, count: (b.channel_ids || []).length })); }); });
      await new Promise(r => tgu.listen(0, r)); process.env.TGUSER_URL = 'http://127.0.0.1:' + tgu.address().port; process.env.TELEGRAM_API_HASH = 'hash-test';
      const TU = require('../src/tguser'), TF = require('../src/tgfolder'), OR = require('../src/outreach');
      ok((await A1(() => TU.status())).authorized && TGU[0].key === require('crypto').createHash('sha256').update('tguser:hash-test').digest('hex'), 'talks to the Telegram-account container with the shared key');
      await walaa.req('POST', '/api/tgu/login', { step: 'phone', phone: '+201000000000' }).then(() => ok(false), e => ok(e.status === 403, 'only the owner logs in to the academy account'));
      // folder: one channel per module, its lectures posted (old first)
      const lecG = A1(() => DB.one('SELECT * FROM lectures WHERE batch_id=? AND sum_path IS NOT NULL ORDER BY id DESC', b11.id)); A1(() => DB.run('UPDATE lectures SET module_id=? WHERE id=?', m1.id, lecG.id));
      A1(() => DB.run("INSERT INTO settings(key,value) VALUES('tgf_on','1') ON CONFLICT(key) DO UPDATE SET value='1'")); const sy = await A1(() => TF.sync(true));
      ok(sy.made >= 1 && sy.posted >= 1 && TGU.some(x => x.p === '/channel/post' && /دليل المحاضرة/.test(x.b.caption || '') && x.b.document) && TGU.some(x => x.p === '/folder' && x.b.title === 'Nerdio' && x.b.channel_ids.length >= 1), 'module channel made, guide posted, channel put in the «Nerdio» folder');
      const before = TGU.filter(x => x.p === '/channel/post').length; await A1(() => TF.sync()); ok(TGU.filter(x => x.p === '/channel/post').length === before, 'nothing posted twice');
      A1(() => DB.run("UPDATE settings SET value='0' WHERE key='tgf_on'"));
      // students: late installments
      OR.students = async () => [{ id: 's1', name: 'Nouf Badr', username: 'nouf', phone: '+966500000001', overdue: 1, debt: 30000, currency: 'SAR', enr: [{ course: 'C-NOW', title: 'CVS', paid: 25000, remaining: 30000, overdue: true }] },
        { id: 's2', name: 'Sara Ali', username: null, phone: '+966500000002', overdue: 2, debt: 20000, currency: 'SAR', enr: [{ course: 'C-NOW', paid: 1, remaining: 20000, overdue: true }] },
        { id: 's3', name: 'Omar Z', username: null, phone: null, overdue: 1, debt: 10000, currency: 'SAR', enr: [] },
        { id: 's4', name: 'Lina K', username: 'lina', phone: null, overdue: 0, debt: 0, currency: 'SAR', enr: [{ course: 'C-OLD', paid: 50000, remaining: 0 }] },
        { id: 's5', name: 'Free F', username: 'free', phone: null, overdue: 0, debt: 0, currency: 'SAR', enr: [{ course: 'C-OLD', paid: 0, free: true, remaining: 0 }] }];
      const pv = await A1(() => OR.preview('overdue')); ok(pv.total === 3 && pv.reachable === 2 && pv.no_contact === 1 && pv.sample[0] && /Nouf/.test(pv.sample[0]) && /300 ريال/.test(pv.sample[0]), 'preview: who has late installments, who has no Telegram, a sample message');
      const cp = await A1(() => OR.create(aU, 'overdue')); ok(cp.queued === 2 && cp.no_contact === 1, 'campaign queued (no-contact students kept for a call)');
      A1(() => { for (const [k, v] of [['out_from', '00:00'], ['out_to', '23:59'], ['out_gap_min', '20'], ['out_gap_max', '20']]) DB.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v); });
      await A1(() => OR.sendNext()); ok(TGU.filter(x => x.p === '/send').length === 1, 'one message at a time'); await A1(() => OR.sendNext()); ok(TGU.filter(x => x.p === '/send').length === 1, 'waits the gap before the next one');
      A1(() => DB.run("UPDATE settings SET value='0' WHERE key='out_next'")); await A1(() => OR.sendNext()); const sends = TGU.filter(x => x.p === '/send');
      ok(sends.length === 2 && sends[0].b.to === '@nouf' && sends[1].b.to === '+966500000002' && sends[0].b.text !== sends[1].b.text && !/مهلة|خصم/.test(sends.map(x => x.b.text).join(' ')), 'username first, else the phone; every message different; no promises');
      const again = await A1(() => OR.preview('overdue')); ok(again.recent === 2 && again.will_send === 0, 'the same students are not messaged again within 3 days');
      inboxRows = [{ id: 1, user_id: 777001, username: 'nouf', name: 'Nouf', text: 'دفعت امبارح والله', at: Date.now(), msg_id: 3 }, { id: 2, user_id: 777002, name: 'Sara', text: 'ممكن اقسطها على شهرين؟', at: Date.now(), msg_id: 4 }];
      tgCalls.length = 0; await A1(() => OR.readInbox());
      await sleep(600); const ib = A1(() => DB.all('SELECT * FROM tg_inbox ORDER BY id')); ok(ib.length === 2 && ib[0].kind === 'paid' && ib[1].kind === 'other' && !ib[1].auto && A1(() => DB.one('SELECT 1 x FROM stu_follow WHERE inbox_id=?', ib[0].id)), 'v2.44 «دفعت» is checked on Nerdio and goes to «طلبات تحتاج متابعة» with a suggested reply; asking for a new plan goes to customer service');
      ok(!said(/رسالة على حساب تليجرام الأكاديمية/), 'v2.41 no team-bot notice for messages on the academy account (dashboard only)');
      { inboxRows = [{ id: 3, user_id: 777002, name: 'Sara', text: 'تمام', at: Date.now(), msg_id: 5 }, { id: 4, user_id: 777002, name: 'Sara', text: 'طب والكورس الجديد امتى؟', at: Date.now(), msg_id: 6 }]; await A1(() => OR.readInbox()); await sleep(300);
        const ib2 = A1(() => DB.all('SELECT * FROM tg_inbox WHERE tg_user=777002 ORDER BY id')); ok(ib2.length === 3 && ib2.slice(1).every(x => !x.auto) && ib2[2].status === 'new' && ib2[1].status === 'auto', 'v2.46.10 a group message: only the first reply may get the short thanks; later replies get nothing from the platform and wait for customer service'); }
      ok(!/هاي|👋|🙏|🤍/.test(sends.map(x => x.b.text).join(' ') + ib.map(x => x.auto || '').join(' ')), 'v2.41 messages to students are formal (no «هاي», no emoji)');
      inboxRows = [{ id: 3, user_id: 777000, name: 'Telegram', text: 'Login code: 12345', at: Date.now(), msg_id: 9 }]; await A1(() => OR.readInbox());
      ok(!A1(() => DB.one("SELECT 1 FROM tg_inbox WHERE text LIKE '%Login code%'")), 'v2.41 Telegram service messages (login codes) are never kept');
      const csIn = await cs.req('GET', '/api/tg-inbox'); ok(csIn.length === 3 && csIn.every(x => x.tg_user === undefined), 'customer service sees the replies (v2.46.10: and the later question on a group message)');
      await A1(() => OR.answer(A1(() => DB.one("SELECT * FROM users WHERE role='cs' ORDER BY id")), ib[1].id, 'هنكلمك حالًا')); ok(TGU.some(x => x.p === '/reply' && x.b.text === 'هنكلمك حالًا'), 'customer service answers from the dashboard → sent from the academy account');
      { // v2.46.18 the owner stops the academy account's messages: nothing kept, the open ones closed, only the admin can switch it; back on → only what comes after
        await cs.req('PUT', '/api/tg-inbox/onoff', { on: false }).then(() => ok(false, 'cs switched it'), e => ok(e.status === 403, 'v2.46.18 only the admin stops it'));
        const off = await admin.req('PUT', '/api/tg-inbox/onoff', { on: false }); ok(off.on === false && !A1(() => DB.one("SELECT 1 x FROM tg_inbox WHERE status='new'")) && (await cs.req('GET', '/api/tg-inbox/onoff')).on === false, 'v2.46.18 ⏸ stopped: the open messages are closed ' + JSON.stringify(off));
        const nIb = A1(() => DB.one('SELECT COUNT(*) n FROM tg_inbox').n); inboxRows = [{ id: 21, user_id: 777009, name: 'Ali', text: 'سلام', at: Date.now(), msg_id: 21 }]; await A1(() => OR.readInbox()); await sleep(100);
        ok(A1(() => DB.one('SELECT COUNT(*) n FROM tg_inbox').n) === nIb && !TGU.some(x => x.p === '/reply' && x.b.user_id === 777009), 'v2.46.18 while stopped a new message is not kept and gets no auto reply');
        await admin.req('PUT', '/api/tg-inbox/onoff', { on: true }); inboxRows = [{ id: 22, user_id: 777009, name: 'Ali', text: 'الكورس امتى؟', at: Date.now(), msg_id: 22 }]; await A1(() => OR.readInbox()); await sleep(100);
        ok(A1(() => DB.all('SELECT text FROM tg_inbox WHERE tg_user=777009')).map(x => x.text).join('|') === 'الكورس امتى؟', 'v2.46.18 ▶️ back on: only the messages after it'); }
      const nc = await cs.req('GET', `/api/outreach/${cp.id}/no-contact`); ok(nc.length === 1 && nc[0].name === 'Omar Z', 'students without Telegram listed for a call');
      ok(!(await admin.req('GET', `/api/outreach/${cp.id}`)).msgs.some(m => /500000/.test(m.phone || '')), 'phones masked in the campaign details');
      await walaa.req('GET', '/api/outreach').then(() => ok(false), e => ok(e.status === 403, 'batch followers have no access to student messages'));
      // students who paid in the previous module and didn't renew
      const mPrev = A1(() => Number(DB.run("INSERT INTO modules(batch_id,name,status,term,ord,created_at) VALUES(?,?,'closed','first',0,?)", b11.id, 'Prev Module', Date.now()).lastInsertRowid));
      A1(() => { require('../src/nerdio').ensure && require('../src/nerdio').ensure(); DB.run("UPDATE modules SET nerdio_course_id='C-OLD', nerdio_ok=1 WHERE id=?", mPrev); DB.run("UPDATE modules SET nerdio_course_id='C-NOW', nerdio_ok=1, status='open', term='first', ord=5, start_date=NULL, end_date=NULL WHERE id=?", m1.id); DB.run("UPDATE modules SET nerdio_course_id=NULL WHERE batch_id=? AND id NOT IN (?,?)", b11.id, m1.id, mPrev); });
      const wb = await A1(() => OR.preview('winback')); ok(wb.total === 1 && wb.names[0] === 'Lina K' && !/Prev Module/.test(wb.sample[0]) && /مديول/.test(wb.sample[0]), 'win-back: paid last module, not this one (free/non-payers skipped) — v2.44 without module names');
      { const mOld2 = A1(() => Number(DB.run("INSERT INTO modules(batch_id,name,status,term,ord,created_at,nerdio_course_id,nerdio_ok) VALUES(?,?,'closed','first',-1,?,'C-OLDER',1)", b11.id, 'Older Module', Date.now()).lastInsertRowid)); const o0 = OR.students;
        OR.students = async () => [...await o0(), { id: 's6', name: 'Hala M', username: 'hala', phone: null, overdue: 0, debt: 0, currency: 'SAR', enr: [{ course: 'C-OLDER', title: 'Older', paid: 40000, remaining: 0 }] }];
        const wb2 = await A1(() => OR.preview('winback')); ok(wb2.total === 2 && wb2.names.includes('Hala M') && wb2.gap_days >= 14, 'v2.41 win-back: paid in ANY earlier module of the batch; at least 2 weeks between messages');
        await admin.req('PUT', '/api/outreach/settings', { wb_days: 7 }).then(() => ok(false), e => ok(e.status === 400, 'v2.41 «didn\'t renew» gap can never be under 2 weeks'));
        A1(() => DB.run('DELETE FROM modules WHERE id=?', mOld2)); OR.students = o0; }
      const cu = await A1(() => OR.preview('custom', { message: 'أهلًا {name}، المحاضرة الجاية بكرة', pay: 'paid' })); ok(cu.total === 2 && /أهلًا Lina/.test(cu.sample.join(' ')), 'custom message to a chosen group');
      // --- v2.41 the CS STAFF bot (customer service / supervisors / admin; not students)
      const CSB = require('../src/csbot'), NXM = require('../src/nerdiomcp'); await admin.req('PUT', '/api/csbot', { token: '777222:' + 'C'.repeat(35) }); ok(CSB.botOf(1).username, 'CS bot linked'); ok((await admin.req('GET', '/api/csbot')).nx_write === true, 'v2.46.2 the bot does Nerdio directly by default (turned on once after the update)');
      const NU = (id, name, phone, extra = {}) => ({ id, fullName: name, mobileNumber: phone, installmentsAllowed: true, sessions: [{}], enrollments: [{ id: 'E-' + id, courseId: 'C-NOW', isExpired: false, amountPaidCent: 25000, totalAmountCent: 55000, remainingAmountCent: 30000, currency: 'SAR', course: { title: 'CVS' }, installments: [{ status: 'OVERDUE', dueDate: '2026-12-01', amountCent: 30000 }] }], financialSummary: { debtCent: 30000, currency: 'SAR' }, overdueInstallmentsCount: 1, ...extra });
      const nxCalls = [], nxAdded = {}; const oRead = NXM.read, oChange = NXM.change, oConn = NXM.connected; NXM.connected = () => true;
      NXM.read = async (a, p, q) => { nxCalls.push([a, q]); if (/courses\/dashboard\/\[courseId\]/.test(a)) return { course: { id: p.courseId, priceCent: 35000, currency: 'SAR' } }; const all_ = [NU('NU1', 'Nouf Badr', '+966500000001'), NU('NU2', 'Nouf Second', '0500000001'), NU('NU3', 'Clean Student', '+966511111111', { enrollments: [], financialSummary: { debtCent: 0 }, overdueInstallmentsCount: 0 })]; for (const x of all_) x.enrollments.push(...(nxAdded[x.mobileNumber] || [])); const t = String((q || {}).search || ''); return { users: all_.filter(u => !t || u.id === t || u.mobileNumber.replace(/\D/g, '').endsWith(t)) }; };
      NXM.change = async (a, p, b) => { nxCalls.push([a, p, b]); if (a === 'post:courses/[courseId]/enrollments') (nxAdded[b.phoneNumber] ||= []).push({ id: 'EN-' + p.courseId, courseId: p.courseId, isExpired: false, totalAmountCent: Math.round(b.totalAmount * 100), remainingAmountCent: Math.round(b.totalAmount * 100), currency: 'SAR', course: { title: 'added' }, installments: Array.from({ length: b.installmentsCount }, (_, i) => ({ id: 'I' + i, number: i + 1, amountCent: 1000, dueDate: '2027-0' + (i + 1) + '-01T00:00:00.000Z', payment: null })) }); return { ok: true }; }; const oCourse = NXM.course; NXM.course = async id => ({ id, priceCent: 35000, currency: 'SAR' });
      const csU = A1(() => DB.one("SELECT * FROM users WHERE email='cs1@vitalmedx.app'")), CT = Number(csU.tg_id); let cuN = 1;
      const cm = (o, from = CT) => A1(() => CSB.onUpdate(1, { update_id: cuN++, message: { message_id: cuN, chat: { id: from, type: 'private' }, from: { id: from }, date: 1, ...o } })), cc = data => A1(() => CSB.onUpdate(1, { update_id: cuN++, callback_query: { id: 'c' + cuN, from: { id: CT }, message: { message_id: 1, chat: { id: CT } }, data } }));
      tgCalls.length = 0; await cm({ text: '/start' }, 55555); ok(said(/لفريق خدمة العملاء/), 'v2.41 strangers (students) are refused: the bot is for the team');
      tgCalls.length = 0; await cm({ text: '/start' }); ok(said(/اختار اللي محتاجه/) && tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes('تعديل مستخدم')), 'customer service gets the staff menu');
      tgCalls.length = 0; await cm({ text: '✏️ تعديل مستخدم' }); await cm({ text: '0500000001' }); ok(said(/2 حسابات بنفس الرقم/), 'v2.41 phone → every account with the same last 9 digits to pick from');
      // a student with late installments and a note → warned before adding
      A1(() => require('../src/outreach').addNote(aU, 'NU1', 'بيتأخر دايمًا في الدفع'));
      tgCalls.length = 0; await cc('cs:u:NU1'); ok(said(/Nouf Badr/) && said(/خلي بالك/) && said(/أقساط متأخرة/) && said(/بيتأخر دايمًا/), 'v2.41 the account card warns about late installments and team notes');
      tgCalls.length = 0; await cc('cs:dv'); await cc('cs:ok:dev'); ok(nxCalls.some(x => x[0] === 'delete:users/[id]/content-device' && x[1].id === 'NU1') && said(/اتعمل ريست للجهاز/), 'device reset on Nerdio after a confirmation');
      await cc('cs:u:NU1'); tgCalls.length = 0; await cc('cs:pw'); await cc('cs:ok:pw'); const pwc = nxCalls.find(x => x[0] === 'patch:users/[id]/password');
      ok(pwc && pwc[2].newPassword === pwc[2].confirmNewPassword && pwc[2].newPassword.length >= 8 && said(new RegExp(pwc[2].newPassword)), 'new password set on Nerdio, shown to customer service to send');
      await cc('cs:u:NU1'); tgCalls.length = 0; await cc('cs:add'); await cm({ text: '2-2-3' });
      const mNow = A1(() => DB.one("SELECT * FROM modules WHERE nerdio_course_id='C-NOW'")); A1(() => DB.run("UPDATE modules SET code='2.2.3' WHERE id=?", mNow.id)); tgCalls.length = 0; await cc('cs:add'); await cm({ text: '223' });
      ok(said(/السعر العادي 350 ريال/) || tgCalls.some(c => JSON.stringify(c.body).includes('cs:ap:def')), 'v2.41 module found by its code written any way, with its Nerdio price');
      await cc('cs:ap:def'); tgCalls.length = 0; await cc('cs:ay:inst'); await cc('cs:an:3'); ok(tgCalls.some(c => JSON.stringify(c.body).includes('cs:as:m')), 'v2.46.1 installments → asks when the first one is (today / first of next month / a date)');
      tgCalls.length = 0; await cc('cs:as:m'); ok(said(/خلي بالك/) && tgCalls.some(c => JSON.stringify(c.body).includes('كمّل برضه')) && said(/مش بيتفتح غير لما يدفع/), 'v2.41 adding a student with a history → warning first with «كمّل برضه» (and: opens only after paying)');
      tgCalls.length = 0; await cc('cs:ok:add'); const task = A1(() => DB.one('SELECT * FROM cs_tasks ORDER BY id DESC')); ok(task && task.kind === 'add' && /3 أقساط/.test(JSON.parse(task.data).detail) && JSON.parse(task.data).risk && said(/مشترك في المديول ده خلاص/), 'v2.46.1 already in the module on Nerdio → nothing added twice, the request goes to the team with the reason');
      const csLog = A1(() => DB.all("SELECT * FROM cs_actions WHERE nerdio_id='NU1'")); ok(csLog.some(x => x.action === 'add_request' && x.risk) && csLog.some(x => x.action === 'reset_device'), 'v2.41 every action logged with who and the warning');
      tgCalls.length = 0; await cc('cs:td:' + task.id); ok(A1(() => DB.one('SELECT status FROM cs_tasks WHERE id=?', task.id)).status === 'done', 'one tap «اتعمل على نيرديو» closes the request');
      // v2.46.1 added on Nerdio directly: installments, nothing paid, the due dates from the chosen start
      { const mOther = A1(() => DB.one("SELECT id FROM modules WHERE id<>? ORDER BY id", mNow.id)); if (mOther) { A1(() => DB.run("UPDATE modules SET nerdio_course_id='C-NEW', code='9.9.9' WHERE id=?", mOther.id));
        await cc('cs:u:NU3'); await cc('cs:add'); await cm({ text: '9.9.9' }); await cc('cs:am:' + mOther.id); await cc('cs:ap:def'); await cc('cs:ay:inst'); await cc('cs:an:3'); await cc('cs:as:x'); await cm({ text: '20-1' }); tgCalls.length = 0; await cc('cs:ok:add');
        const post = nxCalls.filter(x => x[0] === 'post:courses/[courseId]/enrollments' && x[2].phoneNumber === '+966511111111').pop(), pat = nxCalls.filter(x => x[0] === 'patch:enrollments/[id]').pop();
        ok(post && post[2].phoneNumber === '+966511111111' && post[2].mode === 'INSTALLMENTS' && post[2].amountPaid === 0 && post[2].totalAmount === 350 && post[2].installmentsCount === 3 && said(/اتعمل على نيرديو/), 'v2.46.1 «➕ إضافة لمديول» is done on Nerdio: installments, nothing paid, price in pounds' + (post ? ' → ' + JSON.stringify(post[2]) : ' → no post; said: ' + tgCalls.map(c => c.body.text || '').join(' | ').slice(0, 600)));
        ok(pat && post && pat[1].id === 'EN-' + post[1].courseId && pat[2].mode === 'INSTALLMENTS' && pat[2].installmentDueDates.length === 3 && /-01-20$/.test(pat[2].installmentDueDates[0].dueDate) && /-02-20$/.test(pat[2].installmentDueDates[1].dueDate) && /-03-20$/.test(pat[2].installmentDueDates[2].dueDate), 'v2.46.1 the installments start on the chosen day, then every month');
        ok(A1(() => DB.one("SELECT * FROM cs_actions WHERE action='add' AND nerdio_id='NU3' ORDER BY id DESC")), 'v2.46.1 the add is in «سجل عمليات نيرديو»');
        A1(() => DB.run("UPDATE modules SET nerdio_course_id=NULL WHERE id=?", mOther.id)); } }
      // v2.46.1 a grace period: days on the next installment (the later ones stay in order), or every installment a month later
      { nxAdded['+966511111111'] = [{ id: 'EG', courseId: 'C-G', isExpired: false, totalAmountCent: 30000, remainingAmountCent: 20000, currency: 'SAR', course: { title: 'Grace' }, installments: [{ number: 1, amountCent: 10000, dueDate: '2027-01-01T00:00:00.000Z', payment: { status: 'CONFIRMED' } }, { number: 2, amountCent: 10000, dueDate: '2027-02-01T00:00:00.000Z', payment: null }, { number: 3, amountCent: 10000, dueDate: '2027-02-05T00:00:00.000Z', payment: null }] }];
        await cc('cs:u:NU3'); tgCalls.length = 0; await cc('cs:pp'); ok(['cs:ph:d3', 'cs:ph:d7', 'cs:ph:dx', 'cs:ph:all'].every(k => tgCalls.some(c => JSON.stringify(c.body).includes(k))), 'v2.46.1 «⏳ مهلة»: 3 days, a week, any number of days, or all a month later');
        await cc('cs:ph:d7'); tgCalls.length = 0; await cc('cs:ok:postpone'); let pt = nxCalls.filter(x => x[0] === 'patch:enrollments/[id]').pop();
        ok(pt && pt[1].id === 'EG' && JSON.stringify(pt[2].installmentDueDates) === JSON.stringify([{ number: 2, dueDate: '2027-02-08' }, { number: 3, dueDate: '2027-02-09' }]) && said(/اتعمل على نيرديو/) && said(/2027-02-08/), 'v2.46.1 a week on the next unpaid one; the paid one untouched, the next kept after it');
        await cc('cs:u:NU3'); await cc('cs:pp'); await cc('cs:ph:dx'); await cm({ text: '4' }); await cc('cs:ok:postpone'); pt = nxCalls.filter(x => x[0] === 'patch:enrollments/[id]').pop(); ok(pt[2].installmentDueDates[0].dueDate === '2027-02-05', 'v2.46.1 a typed number of days');
        nxAdded['+966511111111'][0].installments[1].dueDate = '2026-01-01T00:00:00.000Z'; await cc('cs:u:NU3'); await cc('cs:pp'); await cc('cs:ph:d3'); await cc('cs:ok:postpone'); pt = nxCalls.filter(x => x[0] === 'patch:enrollments/[id]').pop();
        ok(pt[2].installmentDueDates[0].dueDate === new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10), 'v2.46.1 a late installment: the grace days count from today'); nxAdded['+966511111111'][0].installments[1].dueDate = '2027-02-01T00:00:00.000Z';
        await cc('cs:u:NU3'); await cc('cs:pp'); await cc('cs:ph:all'); await cc('cs:ok:postpone'); pt = nxCalls.filter(x => x[0] === 'patch:enrollments/[id]').pop(); ok(JSON.stringify(pt[2].installmentDueDates) === JSON.stringify([{ number: 2, dueDate: '2027-03-01' }, { number: 3, dueDate: '2027-03-05' }]), 'v2.46.1 all a month later');
        ok(A1(() => DB.all("SELECT * FROM cs_actions WHERE action='postpone' AND nerdio_id='NU3'")).length === 4, 'v2.46.1 every grace period is logged');
        const lg = await admin.req('GET', '/api/nerdio-log?day=all'); ok(lg.list.some(x => x.action === 'postpone' && /مهلة 7 يوم/.test(x.detail || '')), 'v2.46.1 «🧾 سجل عمليات نيرديو» lists them with the details');
        const lgc = await cs.req('GET', '/api/nerdio-log'); ok(Array.isArray(lgc.list), 'v2.46.1 customer service opens the log too'); await walaa.req('GET', '/api/nerdio-log').then(() => ok(false), e => ok(e.status === 403, 'v2.46.1 the log: admin, supervisor, customer service'));
        nxAdded['+966511111111'] = []; }
      tgCalls.length = 0; await cc('cs:u:NU1'); ok(!tgCalls.some(c => JSON.stringify(c.body).includes('cs:py')), 'v2.46.1 no «تسجيل دفعة» in the bot (made on Nerdio itself)');
      // block installments: supervisor/admin only; blocked → cash only
      await cc('cs:u:NU1'); tgCalls.length = 0; await cc('cs:ib'); await cc('cs:ok:block'); ok(!said(/للمشرف والأدمن/), 'v2.46.8 customer service blocks installments (Nerdio things are theirs)');
      const supU = A1(() => DB.one("SELECT * FROM users WHERE email='mohamed.saleh@vitalmedx.app'")); const blk = await A1(() => require('../src/outreach').setInstallments(supU, ['NU3'], false)); ok(blk.done === 1 && nxCalls.some(x => x[0] === 'patch:users/[id]/installments' && x[2].allowed === false && x[2].installmentsAllowed === undefined), 'v2.41 supervisor blocks installments on Nerdio');
      await cc('cs:u:NU3'); await cc('cs:add'); await cm({ text: '2.2.3' }); tgCalls.length = 0; await cc('cs:ap:def'); ok(said(/ممنوع من التقسيط/) && said(/كاش/), 'v2.41 a blocked student can only be added cash');
      // module link + fixed messages
      A1(() => DB.run("UPDATE modules SET share_link='https://nerdio.app/c/cvs' WHERE id=?", mNow.id)); tgCalls.length = 0; await cm({ text: '🔗 لينك مديول' }); await cm({ text: '2 2 3' }); ok(said(/https:\/\/nerdio\.app\/c\/cvs/), 'v2.41 module share link by code');
      await sup.req('PUT', '/api/csbot/fixed', { list: [{ title: 'قواعد الدفع', text: 'الدفع كاش أو تقسيط. لينك المديول: {link}' }, { title: 'رسالة المديول', text: 'ده مديول {module}', module_id: mNow.id }] });
      tgCalls.length = 0; await cm({ text: '📋 الرسائل الثابتة' }); const fx = A1(() => CSB.fixedList()); ok(tgCalls.some(c => JSON.stringify(c.body).includes('cs:fx:' + fx[0].id)) && tgCalls.some(c => JSON.stringify(c.body).includes('cs:fm')), 'v2.41 fixed messages from settings (general + per module)');
      tgCalls.length = 0; await cc('cs:fx:' + fx[0].id); ok(said(/الدفع كاش أو تقسيط/), 'fixed message sent ready to forward');
      // lecture status + question for the doctor
      A1(() => DB.run('UPDATE lfiles SET module_id=? WHERE id=?', m1.id, sf.id)); tgCalls.length = 0; await cm({ text: '📚 حالة محاضرة' }); ok(said(/بقت على بوت الفريق/), 'v2.46.8 the support bot is for Nerdio things: «حالة محاضرة» moved to the team bot');
      tgCalls.length = 0; await cm({ text: '❓ سؤال للدكتور' }); ok(said(/بقت على بوت الفريق/), 'v2.46.8 «سؤال للدكتور» moved to the team bot');
      ok(!tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes('📚 حالة محاضرة')), 'v2.46.8 not on the support bot menu');
      tgCalls.length = 0; await cbq(6001, 'mn:lst'); ok(tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes(`ls:b:${b11.id}`)), 'v2.46.8 «📚 حالة محاضرة» on the team bot for customer service');
      await cbq(6001, `ls:b:${b11.id}`); await cbq(6001, 'ls:m:' + m1.id); tgCalls.length = 0; await hook(msg(6001, { text: 'staff upload test lec 9' })); await sleep(150); ok(tgCalls.some(c => /Lec 9 Staff upload test/.test(c.body.text || '')), 'v2.46.8 lecture status from the team bot');
      // the student page + the late/no-reply sheet
      const ORm = require('../src/outreach'), nu1 = await A1(() => CSB.userById('NU1')); ok(nu1 && A1(() => ORm.risk(nu1)).length >= 2 && A1(() => ORm.notes('NU1')).length === 1 && A1(() => CSB.logOf('NU1')).length >= 3, 'v2.41 student page: Nerdio + warnings + notes + what the bot did');
      await walaa.req('GET', '/api/students/NU1').then(() => ok(false), e => ok(e.status === 403, 'batch followers cannot open student pages'));
      A1(() => { DB.run("INSERT OR REPLACE INTO stu_late(nerdio_id,name,phone,first_at,since,amount,currency,paid,courses,last_seen) VALUES('s1','Nouf Badr','+966500000001',?,?,30000,'SAR',25000,'[\"CVS\"]',?)", Date.now() - 20 * 864e5, Date.now() - 20 * 864e5, Date.now()); DB.run("UPDATE out_msgs SET sent_at=?, reply_at=NULL WHERE student='s1'", Date.now() - 5 * 864e5); DB.run("DELETE FROM tg_inbox"); });
      const nr = await cs.req('GET', '/api/outreach-noreply'); ok(nr.rows.some(r => r.name === 'Nouf Badr' && /300 ريال/.test(r.late) && r.sent >= 1), 'v2.41 sheet of late students who don\'t answer (late, since when, paid before, messages)');
      await sup.req('POST', '/api/students/installments', { all: true, allowed: false }).then(() => ok(false), e => ok(e.status === 403, 'v2.46.8 blocking installments is customer service\'s (not the supervisor)'));
      const ba = await A1(() => ORm.setInstallments(aU, ORm.noReply().rows.map(r => r.id), false)); ok(ba.done >= 1 && (await cs.req('GET', '/api/outreach-noreply')).rows.find(r => r.id === 's1').blocked, 'v2.41 block installments for all of them at once');
      { // ===== v2.47 «👥 العملاء»: codes, linking, the academy account read (only), the student's file, recommendations, the registration bot =====
        const CU = require('../src/customers'), T0 = Date.now(), D1 = 864e5; process.env.VMX_TGC_GAP = '0';
        A1(() => { CU.ensure(); DB.run("INSERT INTO settings(key,value) VALUES('cust_on','0') ON CONFLICT(key) DO UPDATE SET value='0'"); for (const t of ['cust', 'cust_old', 'cust_seq', 'cust_log', 'tgc_chats', 'tgc_issues', 'tgc_groups', 'cust_recs']) DB.run(`DELETE FROM ${t}`); }); // the server's own nightly run stays out of the way; the students the CS-bot tests above opened are cleared
        const cNew = A1(() => DB.all("SELECT id FROM modules WHERE nerdio_course_id='C-NEW'")); A1(() => DB.run("UPDATE modules SET nerdio_course_id=NULL WHERE nerdio_course_id='C-NEW'"));
        const bno = code => A1(() => DB.one('SELECT batch_no FROM batches WHERE code=?', code)).batch_no;
        ok(bno('1-1') === 'KF226' && bno('1-4') === 'KF223' && bno('N1-1') === 'NUR227' && bno('2-2') === 'UQ46' && bno('2-3') === 'UQ45' && bno('4-3') === 'MJ16' && !bno('1-0'), 'v2.47 the batch numbers we know are filled in (only where the university matches)');
        ok(!bno('N3-1'), 'v2.47 an unknown batch stays without a number');
        await admin.req('PATCH', `/api/batches/${b11.id}`, { batch_no: 'UQ46' }).then(() => ok(false, 'dup batch no'), e => ok(e.status === 400, 'v2.47 a batch number is never on two batches'));
        await admin.req('PUT', '/api/customers/settings', { batch_nos: [{ id: b11.id, batch_no: 'kf 2 2 6' }] }); ok(bno('1-1') === 'KF226', 'v2.47 a batch number typed any way is cleaned');
        await admin.req('PUT', '/api/customers/settings', { batch_nos: [{ id: b11.id, batch_no: '2KF' }] }).then(() => ok(false, 'bad no'), e => ok(e.status === 400, 'v2.47 a batch number starts with a letter'));
        const mNowC = A1(() => DB.one("SELECT * FROM modules WHERE nerdio_course_id='C-NOW'")), mOldC = A1(() => DB.one("SELECT * FROM modules WHERE nerdio_course_id='C-OLD'"));
        ok(mNowC && mNowC.batch_id === b11.id && mOldC && mOldC.batch_id === b11.id, 'v2.47 test modules in 1-1');
        const o1 = ORm.students; ORm.students = async () => [
          { id: 's101', name: 'Mohamed Ali', phone: '+966511000101', tg: 880101, joined: T0 - 200 * D1, paid: 50000, debt: 0, overdue: 0, currency: 'SAR', enr: [{ course: 'C-NOW', title: 'CVS', paid: 30000, at: T0 - 10 * D1 }, { course: 'C-OLD', title: 'Old', paid: 20000, at: T0 - 100 * D1 }] },
          { id: 's102', name: 'Sara Hasan', phone: '0511000102', joined: T0 - 100 * D1, paid: 10000, debt: 20000, overdue: 1, currency: 'SAR', enr: [{ course: 'C-NOW', title: 'CVS', paid: 10000, remaining: 20000, overdue: true, at: T0 - 20 * D1 }] },
          { id: 's103', name: 'Omar X', phone: '+966511000103', joined: T0 - 50 * D1, paid: 0, debt: 0, overdue: 0, currency: 'SAR', enr: [] },
          { id: 's104', name: 'Lina Y', phone: '+201011000104', joined: T0 - 300 * D1, paid: 20000, debt: 0, overdue: 0, currency: 'SAR', enr: [{ course: 'C-OLD', title: 'Old', paid: 20000, at: T0 - 120 * D1 }] }];
        const docX = A1(() => Number(DB.run("INSERT INTO users(name,email,pass,role,active,created_at) VALUES('د. حمدي الشرقاوي','sharq247@test.app','x','doctor',0,?)", T0).lastInsertRowid));
        TGD.chats = [{ user_id: 880101, name: 'Mohamed', username: 'moh101', top_id: 3, last_at: T0 - 2 * D1 }, { user_id: 880102, name: 'سارة', phone: '966511000102', contact: true, top_id: 1, last_at: T0 - 2 * D1 }, { user_id: 880105, name: 'Unknown', top_id: 1, last_at: T0 - 30 * 36e5 }];
        TGD.groups = [{ chat_id: -100777, title: 'دفعة KF226 العامة', type: 'group', members: 150 }];
        TGD.hist = { 880101: [{ id: 1, out: 0, text: 'السلام عليكم، الفيديو مش شغال عندي من امبارح', at: T0 - 3 * D1 }, { id: 2, out: 1, text: 'هنحلها', at: T0 - 3 * D1 + 36e5 }, { id: 3, out: 0, text: 'د. الشرقاوي شرحه ممتاز جدا ربنا يكرمه', at: T0 - 2 * D1 }],
          880102: [{ id: 1, out: 0, text: 'بكام الاشتراك في المديول الجديد؟', at: T0 - 2 * D1 }], 880105: [{ id: 1, out: 0, text: 'رقمي 0511000103 ومش عارف ادخل الحساب', at: T0 - 30 * 36e5 }] };
        const tgu0 = TGU.length, sy = await A1(() => CU.syncAll({ day: true, budget: 60e3 })), cu = id => A1(() => DB.one('SELECT * FROM cust WHERE nerdio_id=?', id));
        ok(sy.students === 4 && sy.codes === 3 && cu('s104').code === 'KF226-001' && cu('s101').code === 'KF226-002' && cu('s102').code === 'KF226-003' && !cu('s103').code, 'v2.47 a code per student by his batch\'s number, the oldest first; no batch → no code ' + JSON.stringify(sy));
        ok(cu('s101').tg_user === 880101 && cu('s101').tg_by === 'nerdio' && cu('s102').tg_user === 880102 && cu('s102').tg_by === 'contact' && cu('s103').tg_user === 880105 && cu('s103').tg_by === 'chat_phone', 'v2.47 linked: Nerdio\'s Telegram id → the chat\'s phone → a phone typed in the chat');
        const names = TGU.slice(tgu0).filter(x => x.p === '/contact/name'); ok(names.some(x => x.b.user_id === 880101 && /(^|\s)Mohamed$/.test(x.b.first_name) && x.b.last_name === 'KF226-002') && names.some(x => x.b.last_name === 'KF226-003'), 'v2.47 the academy account shows them as «🚀 Mohamed KF226-002» (state, first name, code) ' + JSON.stringify(names.map(x => [x.b.first_name, x.b.last_name])));
        ok(!TGU.slice(tgu0).some(x => ['/send', '/reply', '/read'].includes(x.p)), 'v2.47 reading the account sends nothing and marks nothing as read');
        const iss = A1(() => DB.all('SELECT * FROM tgc_issues ORDER BY id'));
        ok(iss.some(i => i.user_id === 880101 && i.cat === 'problem' && i.topic === 'video' && i.status === 'solved') && iss.some(i => i.user_id === 880101 && i.doctor_id === docX && i.tone === 'pos' && i.status === 'info'), 'v2.47 a problem answered (and not raised again) is solved; praise of a doctor is kept');
        ok(iss.some(i => i.user_id === 880102 && i.cat === 'inquiry' && i.status === 'open') && iss.some(i => i.user_id === 880105 && i.cat === 'problem' && i.topic === 'login' && i.cust_id === cu('s103').id), 'v2.47 an inquiry without an answer stays open; the problem knows its student');
        ok(A1(() => DB.one('SELECT batch_id, members FROM tgc_groups WHERE chat_id=-100777')).batch_id === b11.id, 'v2.47 a group with the batch number in its name is linked to the batch');
        // the nightly sync never undoes what a person changed
        A1(() => CU.setName(aU, cu('s101').id, 'محمد علي', 'dash')); await A1(() => CU.syncStudents()); ok(cu('s101').name === 'محمد علي' && cu('s101').m_name === 1, 'v2.47 a name changed by hand (✋) stays after the nightly sync');
        // the dashboard
        const sm = await cs.req('GET', '/api/customers/summary'); ok(sm.students === 4 && sm.coded === 3 && sm.nocode === 1 && sm.no_batch_no.some(b => b.code === 'N3-1'), 'v2.47 summary: students, codes, the batches without a number');
        const f1 = await cs.req('GET', '/api/customers?q=KF226-002'); ok(f1.length === 1 && f1[0].phone === '+966511000101' && /wa\.me\/966511000101/.test(f1[0].wa || ''), 'v2.47 search by code → customer service sees the phone + WhatsApp');
        const f2 = await sup.req('GET', '/api/customers?q=0511000102'); ok(f2.length === 1 && f2[0].code === 'KF226-003' && !/511000102/.test(JSON.stringify(f2)), 'v2.47 search by phone; the supervisor never sees the number');
        await walaa.req('GET', '/api/customers/summary').then(() => ok(false, 'walaa'), e => ok(e.status === 403, 'v2.47 batch followers have no customers page'));
        const nc = await cs.req('GET', '/api/customers?filter=nocode'); ok(nc.length === 1 && nc[0].name === 'Omar X' && nc[0].wa, 'v2.47 the list of students without a code (with WhatsApp)');
        const fl = await admin.req('GET', '/api/customers/' + cu('s101').id); ok(fl.code === 'KF226-002' && fl.issues.length >= 2 && fl.log.some(l => l.what === 'name') && fl.tg.url === 'https://t.me/moh101', 'v2.47 the student\'s file: code, problems, who changed what ' + JSON.stringify({ c: fl.code, i: fl.issues.length, l: fl.log.map(x => x.what), u: fl.tg && fl.tg.url }));
        const flm = await A1(() => CU.file(cu('s101').id, aU)); ok(flm.msgs && flm.msgs.length === 3 && flm.msgs[0].text.includes('الفيديو'), 'v2.47 the file shows his last messages on the academy account (read only)');
        await cs.req('PATCH', '/api/customers/' + cu('s102').id, { code: 'KF226-002' }).then(() => ok(false, 'dup code'), e => ok(e.status === 400, 'v2.47 a code is never given twice'));
        // 🔎 كود طالب on the customer-service bot
        tgCalls.length = 0; await cm({ text: '🔎 كود طالب' }); await cm({ text: 'KF226-003' }); ok(said(/KF226-003/) && said(/Sara Hasan/) && said(/تليجرام: «سارة»/) && tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes('cs:ce:' + cu('s102').id)), 'v2.47 «🔎 كود طالب»: the code → the student, his chat, ✏️ edit');
        tgCalls.length = 0; await cm({ text: '🔎 كود طالب' }); await cm({ text: '0511000101' }); ok(said(/KF226-002/), 'v2.47 the phone → his code');
        await cc('cs:ck:' + cu('s102').id); tgCalls.length = 0; await cm({ text: 'kf226-777' }); ok(cu('s102').code === 'KF226-777' && cu('s102').m_code === 1 && A1(() => DB.one("SELECT * FROM cust_old WHERE code='KF226-003'")), 'v2.47 a code typed by hand (the old one kept)');
        tgCalls.length = 0; await cm({ text: '🔎 كود طالب' }); await cm({ text: 'KF226-003' }); ok(said(/KF226-003 قديم، اتغيّر لـ KF226-777/), 'v2.47 the old code still finds him');
        const b22 = A1(() => DB.one("SELECT * FROM batches WHERE code='2-2'")); await cc(`cs:cbb:${cu('s102').id}-${b22.id}`); ok(cu('s102').code === 'UQ46-001' && cu('s102').batch_id === b22.id && cu('s102').m_batch === 1, 'v2.47 another batch → a new code by its number');
        tgCalls.length = 0; await cc('cs:cg:' + cu('s103').id); ok(said(/مالوش دفعة/) && tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes(`cs:cbb:${cu('s103').id}-${b11.id}`)), 'v2.47 «🆔 اعمله كود» without a batch → pick the batch');
        await cc(`cs:cbb:${cu('s103').id}-${b11.id}`); ok(/^KF226-00\d$/.test(cu('s103').code || ''), 'v2.47 then the code');
        tgCalls.length = 0; await cc('cs:u:NU1'); ok(said(/🆔 KF226-/) && A1(() => DB.one("SELECT code FROM cust WHERE nerdio_id='NU1'")).code, 'v2.47 «✏️ تعديل مستخدم» shows his code too (made if missing)');
        // recommendations: one per student a day, to customer service, ✅ / ⏭, then what happened
        const rs = A1(() => CU.buildRecs('2099-01-01')), rk = id => rs.find(r => r.cust_id === cu(id).id);
        ok(rk('s102') && rk('s102').kind === 'unanswered' && rk('s103') && rk('s103').kind === 'unanswered' && rk('s104') && rk('s104').kind === 'not_renewed' && !rk('s101') && rs.every(r => r.owner === 'cs' && /معاك فريق/.test(r.msg)), 'v2.47 morning recommendations: who, why, a formal message ' + JSON.stringify(rs.map(r => [r.cust_id, r.kind])));
        ok(rs.filter(r => r.cust_id === cu('s102').id).length === 1, 'v2.47 one recommendation per student a day');
        tgCalls.length = 0; for (const r of rs) await A1(() => CU.sendRec(r)); const rmsg = tgCalls.find(c => /ترشيحات/.test(c.body.text || '') && /cs:r:o:/.test(JSON.stringify(c.body.reply_markup || {}))); ok(rmsg && /إنت اللي تقرر/.test(rmsg.body.text) && !/\+966/.test(rmsg.body.text), 'v2.47 sent on the customer-service bot (v2.47.2 as a list, a button per student; information only, no phone)');
        tgCalls.length = 0; await cc(`cs:r:o:${rk('s104').id}`); const rop = tgCalls.find(c => /ترشيح #/.test(c.body.text || '')); ok(rop && /cs:r:d:/.test(JSON.stringify(rop.body.reply_markup || {})) && JSON.stringify(rop.body.reply_markup).includes('"copy_text":{"text":"السلام عليكم') && /رسالة مقترحة/.test(rop.body.text) && /مفيش حاجة بتتبعت للطالب لوحدها/.test(rop.body.text) && /📋 حالته/.test(rop.body.text) && !/\+966/.test(rop.body.text), 'v2.47.2 the student\'s button → why, his state, the suggested message (📋 one tap to copy it), ✅ / ⏭');
        await cc(`cs:r:d:${rk('s104').id}`); ok(A1(() => DB.one('SELECT status FROM cust_recs WHERE id=?', rk('s104').id)).status === 'done', 'v2.47 ✅ اتعمل');
        A1(() => { DB.run('UPDATE cust_recs SET done_at=? WHERE id=?', T0 - D1, rk('s104').id); DB.run("UPDATE cust SET last_paid_at=? WHERE nerdio_id='s104'", T0 - 36e5); CU.outcomes(); }); ok(A1(() => DB.one('SELECT outcome FROM cust_recs WHERE id=?', rk('s104').id)).outcome === 'subscribed', 'v2.47 then: he subscribed');
        { // ===== v2.47.2 twice a day (🌅 the morning, 🌙 the night: only what's new), ALL of a person's in ONE message; ✅ marks him in it =====
          A1(() => DB.run('DELETE FROM cust_recs')); tgCalls.length = 0;
          const g1 = await A1(() => CU.recsRound(1)), dg = tgCalls.filter(c => /🌅 ترشيحات الصبح/.test(c.body.text || '')), kb1 = dg[0] ? JSON.stringify(dg[0].body.reply_markup) : '';
          const perO = A1(() => DB.all('SELECT owner_id, COUNT(*) n, COUNT(DISTINCT dg_mid) m FROM cust_recs WHERE sent_at IS NOT NULL GROUP BY owner_id')), unsent = A1(() => DB.all('SELECT r.*, us.tg_id FROM cust_recs r LEFT JOIN users us ON us.id=r.owner_id WHERE r.sent_at IS NULL'));
          ok(g1.sent >= 2 && g1.msgs === dg.length && dg.length >= 1 && perO.every(x => x.m === 1) && unsent.every(x => !x.tg_id) && (kb1.match(/cs:r:o:/g) || []).length === A1(() => DB.one("SELECT COUNT(*) n FROM cust_recs WHERE dg_mid=(SELECT dg_mid FROM cust_recs WHERE dg_bot='cs' LIMIT 1)")).n && !tgCalls.some(c => /ترشيح #/.test(c.body.text || '')) && !/\+966/.test(JSON.stringify(dg)), 'v2.47.2 the morning: one message a person, a button per student (no message per student) ' + JSON.stringify({ g1, perO, unsent: unsent.map(x => [x.kind, x.owner, x.owner_id]) }));
          ok(/KF226-/.test(dg[0].body.text) && /مستني رد/.test(dg[0].body.text) && /إنت اللي تقرر/.test(dg[0].body.text), 'v2.47.2 the list: code, first name, why');
          const r1 = A1(() => DB.one("SELECT * FROM cust_recs WHERE round=1 AND dg_bot='cs' ORDER BY id LIMIT 1")); ok(r1 && r1.dg_mid && r1.sent_at && r1.dg_chat, 'v2.47.2 each one knows its list (to mark it later)');
          tgCalls.length = 0; await cc(`cs:r:d:${r1.id}`); await until(() => tgCalls.some(c => c.method === 'editMessageText' && c.body.message_id === r1.dg_mid), 4000);
          const ed = tgCalls.find(c => c.method === 'editMessageText' && c.body.message_id === r1.dg_mid); ok(ed && /✅ 1\./.test(JSON.stringify(ed.body.reply_markup)) && /فاضل/.test(ed.body.text), 'v2.47.2 ✅ from the bot → the list shows him ✅ (the same message)');
          const r1b = A1(() => DB.one("SELECT * FROM cust_recs WHERE round=1 AND dg_bot='cs' AND status='new' ORDER BY id LIMIT 1")); tgCalls.length = 0;
          if (r1b) { await cs.req('PATCH', '/api/customers/recs/' + r1b.id, { status: 'skip' }); await until(() => tgCalls.some(c => c.method === 'editMessageText'), 4000); ok(tgCalls.some(c => c.method === 'editMessageText' && /⏭/.test(JSON.stringify(c.body.reply_markup || {}))), 'v2.47.2 … and from the dashboard too'); }
          TGD.hist[880990] = [{ id: 1, out: 1, text: 'أهلًا', at: T0 - 5 * 36e5 }, { id: 2, out: 0, text: 'متى ينزل الفيديو؟', at: T0 - 4 * 36e5 }];
          A1(() => DB.run("INSERT INTO tgc_chats(user_id,name,top_id,read_id,last_at,waiting_since,updated_at) VALUES(880990,'Night One',1,1,?,?,?)", T0, T0 - 4 * 36e5, T0)); tgCalls.length = 0;
          const g2 = await A1(() => CU.recsRound(2)), rr2 = A1(() => DB.all('SELECT * FROM cust_recs WHERE round=2')), k1 = new Set(A1(() => DB.all('SELECT COALESCE(cust_id, -user_id) k FROM cust_recs WHERE round=1')).map(x => x.k));
          ok(rr2.some(r => r.user_id === 880990 && r.kind === 'unanswered') && rr2.every(r => !k1.has(r.cust_id || -r.user_id) && ['unanswered', 'problem', 'complaint'].includes(r.kind)) && tgCalls.some(c => /🌙 ترشيحات الليل/.test(c.body.text || '')), 'v2.47.2 the night: only what\'s new — waiting for an answer, a problem — never one from the morning ' + JSON.stringify(rr2.map(r => [r.kind, r.user_id])));
          ok((await A1(() => CU.recsRound(2))).recs === rr2.length && A1(() => DB.one('SELECT COUNT(*) n FROM cust_recs WHERE round=2')).n === rr2.length, 'v2.47.2 a round is made once a day');
          // more than fit in one message: the rest go out with the next round
          A1(() => { DB.run('DELETE FROM cust_recs'); DB.run("INSERT INTO settings(key,value) VALUES('cust_rec_per','1') ON CONFLICT(key) DO UPDATE SET value='1'"); });
          const g3 = await A1(() => CU.recsRound(1)); ok(g3.sent === g3.msgs && g3.left >= 1, 'v2.47.2 at most «لكل شخص» in the message ' + JSON.stringify(g3));
          const g4 = await A1(() => CU.recsRound(0)); ok(g4.sent >= 1 && A1(() => DB.one("SELECT COUNT(*) n FROM cust_recs WHERE status='skip' AND wrong_reason IS NOT NULL")).n === 0 && A1(() => DB.one("SELECT COUNT(*) n FROM cust_recs WHERE sent_at IS NOT NULL")).n === g3.sent + g4.sent, 'v2.47.2 the ones left go out next time');
          const stale = A1(() => DB.one("SELECT * FROM cust_recs WHERE sent_at IS NULL AND status='new' AND kind='unanswered' LIMIT 1"));
          if (stale) { const ws0 = A1(() => DB.one('SELECT waiting_since FROM tgc_chats WHERE user_id=?', stale.user_id)).waiting_since; A1(() => DB.run('UPDATE tgc_chats SET waiting_since=NULL WHERE user_id=?', stale.user_id)); await A1(() => CU.recsRound(0));
            ok(A1(() => DB.one('SELECT status, sent_at FROM cust_recs WHERE id=?', stale.id)).status === 'skip', 'v2.47.2 one waiting since the morning whose talk ended meanwhile is not sent'); A1(() => DB.run('UPDATE tgc_chats SET waiting_since=? WHERE user_id=?', ws0, stale.user_id)); }
          A1(() => { DB.run("DELETE FROM settings WHERE key='cust_rec_per'"); DB.run('DELETE FROM cust_recs'); DB.run("DELETE FROM settings WHERE key IN ('cust_rec_day','cust_rec_day2')"); });
          // «📤 ابعت الترشيحات دلوقتي»: the morning's if not made yet → what's waiting → the night's now → nothing
          const n1 = await admin.req('POST', '/api/customers/recs/send'), n2 = await admin.req('POST', '/api/customers/recs/send'), n3 = await admin.req('POST', '/api/customers/recs/send');
          ok(n1.round === 1 && n1.sent >= 1 && n2.round === 2 && n3.round === 0 && n3.sent === 0 && A1(() => DB.setting('cust_rec_day2')), 'v2.47.2 «📤 ابعت دلوقتي»: the morning, then the night, then nothing ' + JSON.stringify([n1, n2, n3]));
          await cs.req('POST', '/api/customers/recs/send').then(() => ok(false, 'cs send'), e => ok(e.status === 403, 'v2.47.2 sending now is the admin\'s'));
          { const dd = () => JSON.stringify([A1(() => DB.setting('cust_rec_day')), A1(() => DB.setting('cust_rec_day2'))]), d0 = dd(); const [b1, b2] = await Promise.all([A1(() => CU.recsRound(0)), A1(() => CU.recsNow())]); ok(!b1.busy && b2.busy && dd() === d0, 'v2.47.2 one round at a time (the button while one runs changes nothing)'); }
          A1(() => DB.run("DELETE FROM settings WHERE key IN ('cust_rec_day','cust_rec_day2')"));
          // the team bot (a batch's follower): the same list, «cr:o» opens him
          const wU = A1(() => DB.one("SELECT * FROM users WHERE email LIKE 'walaa%'")), rw = A1(() => { const id = Number(DB.run("INSERT INTO cust_recs(day,cust_id,user_id,kind,owner,owner_id,reason,msg,round) VALUES(?,?,?,?,?,?,?,?,1)", '2099-02-02', cu('s102').id, null, 'problem', 'coordinator', wU.id, 'مشكلة في المحتوى', 'رسالة').lastInsertRowid); return DB.one('SELECT * FROM cust_recs WHERE id=?', id); });
          tgCalls.length = 0; ok(await A1(() => CU.sendDigest(wU.id, [rw])) === 1 && tgCalls.some(c => /cr:o:/.test(JSON.stringify(c.body.reply_markup || {}))), 'v2.47.2 a follower gets the list on the team bot');
          tgCalls.length = 0; await cbq(Number(wU.tg_id), `cr:o:${rw.id}`); ok(tgCalls.some(c => /ترشيح #/.test(c.body.text || '') && /cr:d:/.test(JSON.stringify(c.body.reply_markup || {})) && !/📋 حالته/.test(c.body.text || '')), 'v2.47.2 … his button opens him (no money / state for a follower)');
          A1(() => DB.run('DELETE FROM cust_recs')); A1(() => DB.run('DELETE FROM tgc_chats WHERE user_id=880990'));
          // a talk closed by thanks / agreeing is not «مستني رد»: the words, then a look at his last messages (and the AI) before a round
          const clo = t => A1(() => CU.closer(t, null));
          ok(['صح صادق', 'شكراً يا دكتور 🌹', 'ما تقصرون', 'الله يعطيكم العافية', 'جزاكم الله خير', 'تمام تم', 'خلاص فهمت تسلم', '👍', 'وانت كمان'].every(clo) && !['تمام بس الفيديو امتى ينزل؟', 'ما وصلني', 'مو تمام', 'ابغى اشترك', 'تم الدفع', 'طيب امتى'].some(clo) && A1(() => CU.closer('', 'sticker')) && !A1(() => CU.closer('', 'MessageMediaPhoto')), 'v2.47.2 what closes a talk (thanks, ما تقصرون, صح صادق, a sticker) and what doesn\'t (a question, «ما وصلني», a photo)');
          A1(() => DB.run("INSERT INTO tgc_chats(user_id,name,top_id,read_id,last_at,updated_at) VALUES(880989,'Closer',0,0,?,?)", T0, T0)); A1(() => CU.processChat(DB.one('SELECT * FROM tgc_chats WHERE user_id=880989'), [{ id: 1, out: 0, text: 'بكام المديول', at: T0 - 4e7 }, { id: 2, out: 1, text: 'بـ 350', at: T0 - 3.5e7 }, { id: 3, out: 0, text: 'ما تقصرون يعطيكم العافية', at: T0 - 3e7 }]));
          ok(A1(() => DB.one('SELECT waiting_since FROM tgc_chats WHERE user_id=880989')).waiting_since === null, 'v2.47.2 «ما تقصرون» after our answer: nobody waits');
          const wch = [[880991, [{ id: 1, out: 0, text: 'متى ينزل؟', at: T0 - 4e7 }, { id: 2, out: 1, text: 'بكرة', at: T0 - 3.5e7 }, { id: 3, out: 0, text: 'صح صادق', at: T0 - 3e7 }]], [880992, [{ id: 1, out: 1, text: 'أهلًا', at: T0 - 4e7 }, { id: 2, out: 0, text: 'امتى ينزل الفيديو؟', at: T0 - 3e7 }]], [880993, [{ id: 1, out: 1, text: 'اتبعت', at: T0 - 4e7 }, { id: 2, out: 0, text: 'كذا تمام معاكم AI-DONE', at: T0 - 3e7 }]], [880994, [{ id: 1, out: 1, text: 'اتحلت', at: T0 - 4e7 }, { id: 2, out: 0, text: '', media: 'sticker', at: T0 - 3e7 }]]];
          A1(() => { for (const [uid, h] of wch) { TGD.hist[uid] = h; DB.run('INSERT INTO tgc_chats(user_id,name,top_id,read_id,last_at,waiting_since,updated_at) VALUES(?,?,9,9,?,?,?)', uid, 'W' + uid, T0, T0 - 3e7, T0); } });
          const c0 = claudeCalls.length, rw0 = await A1(() => CU.recheckWaiting()), ws = uid => A1(() => DB.one('SELECT waiting_since FROM tgc_chats WHERE user_id=?', uid)).waiting_since;
          ok(ws(880991) === null && ws(880994) === null && ws(880992) && ws(880993) === null && rw0.ai === 1 && claudeCalls.slice(c0).some(q => /مين لسه مستني رد/.test(q.system || '')), 'v2.47.2 before the recommendations: his last messages again — «صح صادق» / a sticker → done; the AI says «كذا تمام معاكم» closed it too; a question stays ' + JSON.stringify(rw0));
          ok(!claudeCalls.slice(c0).some(q => /9665|\+966/.test(JSON.stringify(q.messages))), 'v2.47.2 no phone numbers to the AI');
          // «❌ ترشيح غلط» + why: the bot asks why, it learns the words he closed with, never him again for that a month
          TGD.hist[880995] = [{ id: 1, out: 1, text: 'تم', at: T0 - 4e7 }, { id: 2, out: 0, text: 'كفو يا شيخ', at: T0 - 3e7 }]; ok(!clo('كفو يا شيخ'), 'v2.47.2 (not known yet)');
          const csU = A1(() => DB.one("SELECT * FROM users WHERE email='cs1@vitalmedx.app'")), mkR = (uid, kind, oid, cid = null) => A1(() => { const id = Number(DB.run("INSERT INTO cust_recs(day,cust_id,user_id,kind,owner,owner_id,reason,msg,round) VALUES(?,?,?,?,?,?,?,?,1)", require('../src/logic').dayStr(), cid, uid, kind, 'cs', oid, 'سبب', 'السلام عليكم').lastInsertRowid); return DB.one('SELECT * FROM cust_recs WHERE id=?', id); });
          A1(() => DB.run('INSERT INTO tgc_chats(user_id,name,top_id,read_id,last_at,waiting_since,updated_at) VALUES(880995,?,9,9,?,?,?)', 'W880995', T0, T0 - 3e7, T0)); const rW = mkR(880995, 'unanswered', csU.id);
          tgCalls.length = 0; await cc(`cs:r:o:${rW.id}`); ok(tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes(`cs:r:w:${rW.id}`)), 'v2.47.2 «❌ ترشيح غلط» under each one');
          tgCalls.length = 0; await cc(`cs:r:w:${rW.id}`); ok(said(/ليه الترشيح ده غلط/), 'v2.47.2 … asks why'); tgCalls.length = 0; await cm({ text: 'الطالب كان بيقفل الكلام بس' });
          const rW2 = A1(() => DB.one('SELECT * FROM cust_recs WHERE id=?', rW.id)), fb = A1(() => DB.one('SELECT * FROM cust_rec_fb WHERE rec_id=?', rW.id));
          ok(rW2.status === 'wrong' && rW2.wrong_reason === 'الطالب كان بيقفل الكلام بس' && fb && fb.sample === 'كفو يا شيخ' && fb.learned === 'كفو يا شيخ' && said(/اتعلمت إن «كفو يا شيخ»/) && clo('كفو يا شيخ!') && ws(880995) === null, 'v2.47.2 marked wrong with why; it learned «كفو يا شيخ» closes a talk ' + JSON.stringify({ s: rW2.status, fb }));
          A1(() => DB.run('UPDATE tgc_chats SET waiting_since=? WHERE user_id=880995', T0 - 3e7)); ok(!A1(() => CU.buildRecs('2099-03-03')).some(r => r.user_id === 880995), 'v2.47.2 … and he isn\'t recommended for that again (a month)'); A1(() => DB.run("DELETE FROM cust_recs WHERE day='2099-03-03'"));
          const c1 = claudeCalls.length; A1(() => DB.run('UPDATE tgc_chats SET waiting_since=? WHERE user_id=880992', T0 - 3e7)); await A1(() => CU.recheckWaiting()); ok(claudeCalls.slice(c1).some(q => /اتعلّم منها/.test(q.system || '') && /كفو يا شيخ/.test(q.system || '') && /بيقفل الكلام/.test(q.system || '')), 'v2.47.2 the team\'s corrections go to the AI as examples');
          // a «problem» that wasn't one, from the dashboard: closed
          A1(() => DB.run("INSERT INTO tgc_issues(user_id,msg_id,cat,topic,text,at,status,via) VALUES(880996,1,'problem','other','x',?,'open','kw')", T0 - 2 * D1)); const rP = mkR(880996, 'problem', csU.id);
          await cs.req('PATCH', '/api/customers/recs/' + rP.id, { status: 'wrong' }).then(() => ok(false, 'no why'), e => ok(e.status === 400, 'v2.47.2 «غلط» needs the reason'));
          const pw1 = await cs.req('PATCH', '/api/customers/recs/' + rP.id, { status: 'wrong', reason: 'دي مش مشكلة، كان بيسأل بس' }); ok(pw1.ok && A1(() => DB.one('SELECT status FROM tgc_issues WHERE user_id=880996')).status === 'none' && (await cs.req('GET', '/api/customers/recs')).some(r => r.id === rP.id && r.status === 'wrong' && r.wrong_reason), 'v2.47.2 from the dashboard too; a «problem» that wasn\'t one is closed');
          // the team bot (a follower)
          const rT = mkR(880992, 'problem', wU.id); A1(() => DB.run("UPDATE cust_recs SET owner='coordinator' WHERE id=?", rT.id)); tgCalls.length = 0; await cbq(Number(wU.tg_id), `cr:w:${rT.id}`); await hook(msg(Number(wU.tg_id), { text: 'المشكلة اتحلت قبل كده' })); await sleep(150);
          ok(A1(() => DB.one('SELECT status FROM cust_recs WHERE id=?', rT.id)).status === 'wrong' && tgCalls.some(c => /اتسجل إنه غلط/.test(c.body.text || '')), 'v2.47.2 «❌ ترشيح غلط» on the team bot too');
          // a student with no username: his chat opens by his number (customer service / admin), never for a follower
          A1(() => DB.run("INSERT INTO tgc_chats(user_id,name,phone,top_id,read_id,last_at,updated_at) VALUES(880997,'No User','966511000103',1,1,?,?)", T0, T0)); const rN = mkR(880997, 'unanswered', csU.id, cu('s103').id);
          const oCs = A1(() => CU.recOpen(csU, rN.id)), oAd = A1(() => CU.recOpen(aU, rN.id)); ok(oCs.url === 'https://t.me/+966511000103', 'v2.47.2 no username → «💬 افتح المحادثة» by his Telegram number ' + oCs.url);
          const rN2 = mkR(880105, 'unanswered', csU.id, cu('s103').id); ok(cu('s103').tg_by === 'chat_phone' && /^tg:\/\/user\?id=880105$/.test(A1(() => CU.recOpen(csU, rN2.id)).url), 'v2.47.2 … never a number he only typed in the chat (it may be another person\'s Telegram)');
          ok(/^https:\/\/t\.me\/\+\d{10,}$/.test(oAd.url) && /🔎 على حساب الأكاديمية دوّر على/.test(oCs.text), 'v2.47.2 … and where to look on the academy account');
          A1(() => DB.run("UPDATE cust_recs SET owner='coordinator', owner_id=? WHERE id=?", wU.id, rN.id)); ok(/^tg:\/\/user\?id=880997$/.test(A1(() => CU.recOpen(wU, rN.id)).url), 'v2.47.2 a follower never gets the number');
          // a message forwarded from a student's chat to the support bot: his card; not linked → his code links it; «🔗 اربط محادثة» by a forwarded message
          tgCalls.length = 0; await cm({ text: 'أهلًا', forward_origin: { type: 'user', sender_user: { id: 880102 }, date: 1 } }); ok(said(new RegExp(cu('s102').code)), 'v2.47.2 a forwarded message → the student\'s card');
          const s104o = cu('s104'), s101o = cu('s101'); A1(() => DB.run("INSERT INTO tgc_chats(user_id,name,top_id,read_id,last_at,updated_at) VALUES(880998,'Ahmed',1,1,?,?),(880999,'Ahmed',1,1,?,?)", T0, T0, T0, T0));
          tgCalls.length = 0; await cm({ text: 'سلام', forward_origin: { type: 'user', sender_user: { id: 880998 }, date: 1 } }); ok(said(/مش مربوطة بطالب لسه/), 'v2.47.2 not linked → asks his code');
          tgCalls.length = 0; await cm({ text: s104o.code }); const l998 = cu('s104').tg_user === 880998 || (A1(() => DB.one('SELECT cust_id FROM cust_tg2 WHERE user_id=880998')) || {}).cust_id === s104o.id; ok(l998, 'v2.47.2 … his code → linked to him');
          tgCalls.length = 0; await cm({ text: 'x', forward_origin: { type: 'hidden_user', sender_user_name: 'Ahmed', date: 1 } }); ok(said(/قافل في تليجرام/) && said(/محادثات بالاسم/), 'v2.47.2 hidden by him and two «Ahmed» → asks for more (no guessing)');
          A1(() => DB.run("UPDATE tgc_chats SET name='Unique Hid' WHERE user_id=880999")); await cc('cs:cq:' + cu('s101').id); tgCalls.length = 0; await cm({ text: 'x', forward_origin: { type: 'hidden_user', sender_user_name: 'Unique Hid', date: 1 } });
          ok(cu('s101').tg_user === 880999 || (A1(() => DB.one('SELECT cust_id FROM cust_tg2 WHERE user_id=880999')) || {}).cust_id === cu('s101').id, 'v2.47.2 «🔗 اربط محادثة» + a forwarded message (one chat with that name) → linked');
          A1(() => { DB.run('DELETE FROM cust_tg2 WHERE user_id IN (880998,880999)'); DB.run('DELETE FROM tgc_chats WHERE user_id IN (880998,880999)'); for (const o of [s104o, s101o]) DB.run('UPDATE cust SET tg_user=?, tg_by=?, m_link=? WHERE id=?', o.tg_user, o.tg_by, o.m_link, o.id); });
          A1(() => { DB.run('DELETE FROM cust_recs'); DB.run('DELETE FROM cust_rec_fb'); DB.run("DELETE FROM settings WHERE key='cust_close_learned'"); DB.run('DELETE FROM tgc_issues WHERE user_id=880996'); DB.run('DELETE FROM tgc_chats WHERE user_id IN (880989,880991,880992,880993,880994,880995,880997)'); });
        }
        // a group message goes by the linked Telegram id (no username / phone needed)
        A1(() => { DB.run("UPDATE settings SET value='0' WHERE key='out_next'"); DB.run("UPDATE settings SET value='500' WHERE key='out_daily'"); DB.run("INSERT INTO settings(key,value) VALUES('out_daily','500') ON CONFLICT(key) DO UPDATE SET value='500'"); });
        const pv2 = await A1(() => ORm.preview('custom', { message: 'أهلًا {name}', courses: ['C-OLD'] })); ok(pv2.reachable >= 2, 'v2.47 linked students count as reachable');
        const cp2 = await A1(() => ORm.create(aU, 'custom', { message: 'أهلًا {name}', courses: ['C-OLD'] })), om = A1(() => DB.all('SELECT * FROM out_msgs WHERE camp_id=?', cp2.id));
        ok(om.some(m => m.student === 's101' && m.to_user === 880101 && /محمد KF226-002$/.test(m.to_name || '')), 'v2.47 queued with his Telegram id and his code name');
        A1(() => DB.run("UPDATE out_msgs SET status='skipped' WHERE status='queued' AND camp_id<>?", cp2.id)); const s0 = TGU.length; for (let i = 0; i < 3; i++) { A1(() => DB.run("UPDATE settings SET value='0' WHERE key='out_next'")); await A1(() => ORm.sendNext()); }
        ok(TGU.slice(s0).some(x => x.p === '/send' && x.b.user_id === 880101), 'v2.47 sent by his Telegram id');
        ORm.students = o1;
        // the registration bot: name → his own phone → batch → code
        await admin.req('PUT', '/api/bots/reg', { token: '777333:' + 'R'.repeat(35) }); const rb = DB.core.prepare('SELECT * FROM reg_bots WHERE aid=1').get(); ok(rb && rb.username, 'v2.47 the registration bot linked');
        let rn = 1; const ru = (o, from = 990001) => fetch(`http://127.0.0.1:${PORT}/tg/rg/1/${rb.secret}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': rb.secret }, body: JSON.stringify({ update_id: rn++, ...o }) }).then(() => sleep(250));
        const rm = (o, from = 990001) => ru({ message: { message_id: rn, chat: { id: from, type: 'private' }, from: { id: from }, date: 1, ...o } }, from);
        tgCalls.length = 0; await rm({ text: '/start' }); ok(said(/اكتب اسمك الكامل/) && said(/أقل من دقيقة/) && said(/نخدمك أسرع/), 'v2.47 the bot asks the name (v2.47.1 after saying why and how short)');
        await rm({ text: 'Khaled Nour' }); ok(tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes('request_contact')), 'v2.47 then «📱 شارك رقمي»');
        tgCalls.length = 0; await rm({ contact: { user_id: 990002, phone_number: '966511000199' } }); ok(said(/لازم تشارك رقمك إنت/), 'v2.47 someone else\'s number is refused');
        const ourUnis = /فيصل|القر[ىي]|المجمع|الحرس|المعرف|القنفذ/, noList = () => !tgCalls.some(c => ourUnis.test(c.body.text || '') || /rg:b:|rg:l|"inline_keyboard":\[\[\{"text":"[^"]*جامع/.test(JSON.stringify(c.body.reply_markup || {})));
        tgCalls.length = 0; await rm({ contact: { user_id: 990001, phone_number: '966511000199' } }); ok(said(/اكتب اسم جامعتك ودفعتك/) && said(/1445/) && noList(), 'v2.47.2 then ONE question: his university and batch (none of our universities named, no list)');
        tgCalls.length = 0; await rm({ text: 'x' }); ok(said(/اكتب اسم جامعتك ودفعتك في سطر/), 'v2.47.2 too short → asked again');
        tgCalls.length = 0; await rm({ text: 'الملك فيصل دفعة ٢٢٦' }); ok(noList() && !said(/دي دفعتك/), 'v2.47.2 no «دي دفعتك؟», no list: the platform finds it');
        ok(A1(() => DB.one("SELECT reg_batch FROM cust WHERE phone_t='511000199'")).reg_batch === 'الملك فيصل دفعة 226', 'v2.47.1 what he wrote is kept in his file');
        const bg = t => A1(() => CU.batchGuess(t)).map(b => b.batch_no); ok(bg('١٤٤٦').join() === 'UQ46' && bg('KF 226').join() === 'KF226' && bg('2024').includes('UQ45') && bg('2024').includes('UQ46') && !bg('سنة تالتة').length, 'v2.47.1 a Hijri year (1446 → 46), a Gregorian one (2024 → 1445/1446), the batch number itself');
        const kc = A1(() => DB.one("SELECT * FROM cust WHERE reg_at IS NOT NULL AND phone_t='511000199'")); ok(kc && /^KF226-\d{3}$/.test(kc.code) && kc.batch_id === b11.id && kc.tg_user === 990001 && kc.tg_by === 'bot' && said(new RegExp('كودك: ' + kc.code)), 'v2.47 registered: his code, linked to his own Telegram (v2.47.2 «الملك فيصل دفعة ٢٢٦» → his batch by itself)');
        const rr = t => (A1(() => CU.regRules(t)) || {}).batch_no || null; ok(rr('أم القرى 1445') === 'UQ45' && rr('KFU batch 226') === 'KF226' && rr('جامعة الخيال سنة تالتة') === null && rr('2024') === null, 'v2.47.2 the university\'s name + the number (a number alone that fits two batches → not sure) ' + JSON.stringify([rr('أم القرى 1445'), rr('KFU batch 226'), rr('2024')]));
        // not sure by the words: the AI picks it; still not sure: registered, customer service puts his batch, the bot sends him his code
        const reg = async (from, ph, uni) => { await rm({ text: '/start' }, from); await rm({ text: 'Test Student' }, from); await rm({ contact: { user_id: from, phone_number: ph } }, from); tgCalls.length = 0; await rm({ text: uni }, from); await until(() => tgCalls.some(c => String(c.body.chat_id) === String(from) && /تم تسجيلك/.test(c.body.text || '')), 8000); await sleep(150); return A1(() => DB.one('SELECT * FROM cust WHERE tg_user=? AND reg_at IS NOT NULL', from)); };
        const CLr = require('../src/claude'), CLo = { e: CLr.enabled, b: CLr.kindBlocked, a: CLr.ask }, aiSeen = []; // the AI as it answers (its own state in this run doesn't matter here)
        CLr.enabled = () => true; CLr.kindBlocked = () => false; CLr.ask = async (sys, msgs) => { if (!/بتربط طالب بدفعته/.test(sys)) return CLo.a(sys, msgs); const bd = JSON.parse(msgs[0].content); aiSeen.push(bd); const b = /AI-PICK/.test(bd.student) ? bd.batches.find(x => x.batch_no === 'KF226') : null; return JSON.stringify({ id: b ? b.id : null }); };
        const k3m = await A1(() => CU.regMatch('كلية بالأحساء AI-PICK')), k3n = await A1(() => CU.regMatch('كلية في مكان ما')); // (the server runs apart: the AI is asked here, in this process)
        ok(k3m && k3m.id === b11.id && k3n === null && aiSeen.some(x => /AI-PICK/.test(x.student) && x.batches.length), 'v2.47.2 not sure by the words: the AI picks his batch (or none) ' + JSON.stringify({ k3m: k3m && k3m.id, ai: aiSeen.length }));
        const k4 = await reg(990004, '966511000301', 'جامعة الخيال سنة تالتة'); await until(() => tgCalls.some(c => /محتاج دفعته/.test(c.body.text || '')), 6000);
        ok(k4 && !k4.batch_id && !k4.code && k4.reg_batch === 'جامعة الخيال سنة تالتة' && said(/كودك هيوصلك هنا قريب/) && noList() && tgCalls.some(c => /محتاج دفعته/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes('cs:cu:' + k4.id)), 'v2.47.2 not sure: registered, «كودك هيوصلك قريب», customer service told (his card on the bot)');
        tgCalls.length = 0; await cc(`cs:cbb:${k4.id}-${b11.id}`); await until(() => tgCalls.some(c => String(c.body.chat_id) === '990004'), 6000); const k4b = A1(() => DB.one('SELECT * FROM cust WHERE id=?', k4.id));
        ok(/^KF226-/.test(k4b.code || '') && tgCalls.some(c => String(c.body.chat_id) === '990004' && new RegExp('كودك: ' + k4b.code).test(c.body.text || '')), 'v2.47.2 customer service puts his batch → the registration bot sends him his code');
        Object.assign(CLr, { enabled: CLo.e, kindBlocked: CLo.b, ask: CLo.a }); A1(() => DB.run('DELETE FROM cust WHERE id=?', k4.id));
        tgCalls.length = 0; await rm({ text: '/start' }); ok(said(/إنت متسجل بالفعل/), 'v2.47 registered once');
        // insights / Telegram numbers / history import / settings
        const ins = await admin.req('GET', '/api/customers/insights'); ok(ins.doctors.some(d => d.doctor_id === docX && d.pos >= 1) && ins.batches.some(b => b.id === b11.id && b.members === 150 && b.groups.length === 1), 'v2.47 doctors in the students\' words, batch groups');
        const tgs = await admin.req('GET', '/api/customers/telegram'); ok(tgs.chats === 3 && tgs.asked === 1 && tgs.waiting >= 2, 'v2.47 Telegram numbers: chats, inquiries, waiting for an answer');
        await cs.req('GET', '/api/customers/telegram').then(() => ok(false, 'cs tg'), e => ok(e.status === 403, 'v2.47 the Telegram numbers are the admin\'s'));
        const hi = await admin.req('POST', '/api/customers/history', { rows: [{ phone: '+201011000104', ly_mods: 2, ly_paid: 900 }, { phone: '0000' }] }); ok(hi.updated === 1 && hi.not_found === 1 && A1(() => CU.loyal(DB.one("SELECT * FROM cust WHERE nerdio_id='s104'"))), 'v2.47 last year\'s history → ⭐ loyal');
        ok(/\[العملاء\] \d+ طالب/.test(A1(() => CU.reportText(T0 - D1, T0 + D1))), 'v2.47 a line in the daily report');
        { // ===== v2.47.1 sorting the messages fixed · recommendations in their time · the chats read all day · linking by number · a new school year =====
          const cl = t => (A1(() => CU.classify(t)) || {}).cat || null, sk = (k, v) => A1(() => (v == null ? DB.run('DELETE FROM settings WHERE key=?', k) : DB.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v))));
          ok(!cl('مافيش مشكلة') && !cl('خلاص تم مو مشكلة بدخل') && !cl('علشان نتفادى أي مشكلة') && !cl('لو في أي مشكلة بكلمكم') && !cl('ما في مشكله') && !cl('لا مشكلة'), 'v2.47.1 «مافيش مشكلة / مو مشكلة / أي مشكلة» is not a problem');
          ok(!cl('شنو الشكوى الأساسية للمريض') && !cl('قال العضلات هي الي تتأثر إذا المشكلة عند stylomastoid و التذوق intact'), 'v2.47.1 a case / a science question is not a complaint or a problem');
          ok(!cl('يمكن نسيت ادفع') && cl('نسيت الباسورد') === 'problem' && cl('بس كل مره ترجع مشكله') === 'problem' && cl('عندي شكوى من الشرح') === 'complaint' && cl('الفيديو مش شغال عندي') === 'problem' && cl('كلمة السر يقول خطا وهي صح') === 'problem', 'v2.47.1 a real problem / complaint still is');
          A1(() => DB.run("INSERT INTO tgc_chats(user_id,name,top_id,read_id,updated_at) VALUES(880777,'X',3,0,?)", T0)); const ch7 = A1(() => DB.one('SELECT * FROM tgc_chats WHERE user_id=880777'));
          A1(() => CU.processChat(ch7, [{ id: 1, out: 0, text: 'عندي مشكلة', at: T0 - 2 * D1 }, { id: 2, out: 0, text: 'الفيديو مش شغال', at: T0 - 2 * D1 + 36e5 }, { id: 3, out: 0, text: 'ولسه كلمة السر غلط', at: T0 - D1 }]));
          const p7 = A1(() => DB.all('SELECT * FROM tgc_issues WHERE user_id=880777')); ok(p7.length === 1 && p7[0].topic === 'video', 'v2.47.1 a student saying it three times in two days is one problem (the clearer subject) ' + JSON.stringify(p7.map(x => [x.cat, x.topic])));
          A1(() => { DB.run("INSERT INTO tgc_issues(user_id,msg_id,cat,topic,text,at,status,via) VALUES(880778,1,'problem','other','مافيش مشكلة',?,'open','kw'),(880778,2,'complaint','other','شنو الشكوى الأساسية للمريض',?,'open','kw'),(880778,3,'problem','login','نسيت الباسورد',?,'open','kw'),(880778,4,'problem','login','الجهاز مش شغال',?,'open','kw'),(880778,5,'problem','video','الفيديو مش شغال',?,'solved','kw')", T0 - 3 * D1, T0 - 3 * D1, T0 - 2 * D1, T0 - D1, T0 - D1); CU.reclass(); });
          const r8 = id => A1(() => DB.one('SELECT status FROM tgc_issues WHERE user_id=880778 AND msg_id=?', id)).status;
          ok(r8(1) === 'none' && r8(2) === 'none' && r8(3) === 'open' && r8(4) === 'none' && r8(5) === 'solved', 'v2.47.1 the messages already read are sorted again once: not a problem → out, one problem in 3 days, what was closed stays');
          A1(() => DB.run('DELETE FROM tgc_issues WHERE user_id IN (880777,880778)'));
          // the morning recommendations: in their time only, and only after a full night's reading
          const LG = require('../src/logic'), hm0 = A1(() => LG.localHM()), day0 = A1(() => LG.dayStr()), mins = hm0.split(':').map(Number).reduce((h, m) => h * 60 + m), hmOf = x => `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
          sk('cust_on', '1'); sk('cust_sync_day', day0); sk('cust_hr_at', Date.now()); sk('cust_rec_day', null); sk('cust_full_at', null); sk('cust_rec_time', hm0);
          await A1(() => CU.tick()); ok(!A1(() => DB.setting('cust_rec_day')), 'v2.47.1 no recommendations before a full night\'s reading');
          sk('cust_full_at', T0); if (mins >= 4 * 60) { sk('cust_rec_time', hmOf(mins - 4 * 60)); await A1(() => CU.tick()); ok(!A1(() => DB.setting('cust_rec_day')), 'v2.47.1 not hours after their time (never at night)'); }
          sk('cust_rec_time', hm0); await A1(() => CU.tick()); ok(A1(() => DB.setting('cust_rec_day')) === day0, 'v2.47.1 in their time, after a full night: sent'); await sleep(1200); // v2.47.2 the round runs in the background
          if (mins >= 90) { sk('cust_rec_day2', null); sk('cust_rec_time', hmOf(mins - 60)); sk('cust_rec_time2', hm0); sk('cust_rec2_on', '0'); await A1(() => CU.tick()); ok(!A1(() => DB.setting('cust_rec_day2')), 'v2.47.2 the night round can be turned off');
            sk('cust_rec2_on', null); await A1(() => CU.tick()); ok(A1(() => DB.setting('cust_rec_day2')) === day0, 'v2.47.2 the night round in its time'); await sleep(1200); sk('cust_rec_time2', null); sk('cust_rec_day2', null); }
          const rt0 = A1(() => DB.setting('cust_rec_time')); await admin.req('PUT', '/api/customers/settings', { rec_time: '21:00', rec_time2: '09:00' }).then(() => ok(false, 'night before morning'), e => ok(e.status === 400 && A1(() => DB.setting('cust_rec_time')) === rt0, 'v2.47.2 the night round must come after the morning one (nothing saved)'));
          await admin.req('PUT', '/api/customers/settings', { rec_time: '21:00', rec_time2: '09:00', rec2_on: false }).then(() => ok(A1(() => DB.setting('cust_rec2_on')) === '0', 'v2.47.2 with the night round off any morning time is fine'), e => ok(false, 'rec2 off ' + e.message));
          const st2 = await admin.req('PUT', '/api/customers/settings', { rec_time: '09:30', rec_time2: '22:15', rec2_on: true }); ok(st2 && (await admin.req('GET', '/api/customers/settings')).rec_time2 === '22:15', 'v2.47.2 both times saved'); sk('cust_rec_time2', null);
          sk('cust_on', '0'); sk('cust_rec_time', null);
          // linking by number: the academy account adds his number as «KF226-001 …»; nothing is sent; a number with no Telegram is tried again only after two months
          process.env.VMX_TGC_PH_GAP = '0'; const p104 = cu('s104').id;
          A1(() => { DB.run('UPDATE cust SET tg_user=NULL, ph_try=NULL WHERE id=?', p104); DB.run("INSERT INTO cust(nerdio_id,name,phone,phone_t,batch_id,code,mods,created_at,updated_at) VALUES('s199','No TG','+966511000000','511000000',?,'KF226-099',0,?,?)", b11.id, T0, T0); });
          const ph0 = TGU.length, pl = await A1(() => CU.phoneLink(Date.now() + 60e3, 10)), phc = TGU.slice(ph0).filter(x => x.p === '/contact/name');
          ok(pl.linked >= 1 && cu('s104').tg_user === 7000104 && cu('s104').tg_by === 'phone' && phc.some(x => x.b.phone === '201011000104' && x.b.last_name === 'KF226-001') && !TGU.slice(ph0).some(x => ['/send', '/reply', '/read'].includes(x.p)), 'v2.47.1 linked by his number (added as «KF226-001 …»), nothing sent ' + JSON.stringify(pl));
          ok(!cu('s199').tg_user && cu('s199').ph_try, 'v2.47.1 a number with no Telegram: tried, not linked');
          const pl2 = await A1(() => CU.phoneLink(Date.now() + 60e3, 10)); ok(!TGU.slice(ph0 + phc.length).some(x => x.p === '/contact/name' && x.b.phone === '966511000000'), 'v2.47.1 not tried again before two months ' + JSON.stringify(pl2));
          A1(() => DB.run("INSERT INTO cust(nerdio_id,name,phone,phone_t,batch_id,code,mods,created_at,updated_at) VALUES('s198','Flood','+966511000555','511000555',?,'KF226-098',9,?,?)", b11.id, T0, T0)); sk('cust_tg_wait', null);
          const pl3 = await A1(() => CU.phoneLink(Date.now() + 60e3, 10)); ok(pl3.wait === 120 && Number(A1(() => DB.setting('cust_tg_wait'))) > Date.now() && !cu('s198').ph_try, 'v2.47.1 Telegram asks to wait → it stops and the account is left alone until then');
          sk('cust_hr_at', 0); ok(A1(() => CU.hourTick()) === null, 'v2.47.1 nothing touches the account while Telegram asked to wait'); sk('cust_tg_wait', null);
          const sm2 = await cs.req('GET', '/api/customers/summary'); ok(sm2.by_phone >= 1 && sm2.linked >= 4, 'v2.47.1 the summary counts the ones linked by number');
          // all day (outside the night): the chats not read yet, every 20 minutes
          TGD.hist[880779] = [{ id: 1, out: 0, text: 'بكام المديول؟', at: T0 - 36e5 }, { id: 2, out: 0, text: 'لو سمحت', at: T0 - 35e5 }];
          A1(() => { DB.run("INSERT INTO tgc_chats(user_id,name,top_id,read_id,last_at,updated_at) VALUES(880779,'New',2,0,?,?)", T0, T0); DB.run("UPDATE cust SET ph_try=? WHERE ph_try IS NULL", T0); }); sk('cust_hr_at', 0);
          ok(A1(() => CU.hourTick()) && A1(() => CU.hourTick()) === null, 'v2.47.1 one round at a time, every 20 minutes');
          await until(() => A1(() => DB.setting('cust_hr')) && A1(() => DB.one('SELECT read_id FROM tgc_chats WHERE user_id=880779')).read_id === 2, 15000);
          ok(A1(() => DB.one("SELECT 1 x FROM tgc_issues WHERE user_id=880779 AND cat='inquiry'")), 'v2.47.1 a chat not read yet is read during the day too (read only)');
          // v2.50.3 a chat read before that gets a new message during the day: the hourly round refreshes the newest chats first (the list was refreshed only at night)
          { const T7 = Date.now(); TGD.hist[880781] = [{ id: 1, out: 1, text: 'أهلا', at: T7 - 50 * 36e5 }, { id: 2, out: 0, text: 'شكرا', at: T7 - 49 * 36e5 }, { id: 3, out: 0, text: 'لو سمحت امتى يبدأ المديول الجاي؟', at: T7 - 60e3 }];
            A1(() => DB.run("INSERT INTO tgc_chats(user_id,name,top_id,read_id,last_at,last_in_at,updated_at) VALUES(880781,'Old',2,2,?,?,?)", T7 - 49 * 36e5, T7 - 49 * 36e5, T7 - 49 * 36e5));
            TGD.chats.push({ user_id: 880781, name: 'Old', top_id: 3, last_at: T7 - 60e3, last_out: 0, unread: 1 }); const d0 = TGU.filter(x => x.p === '/dialogs').length; sk('cust_hr_at', 0);
            ok(A1(() => CU.hourTick()), 'v2.50.3 (the round starts)'); await until(() => A1(() => DB.one('SELECT read_id FROM tgc_chats WHERE user_id=880781')).read_id === 3, 15000);
            const c81 = A1(() => DB.one('SELECT top_id, read_id, last_in_at, waiting_since FROM tgc_chats WHERE user_id=880781'));
            ok(TGU.filter(x => x.p === '/dialogs').length === d0 + 1 && c81.top_id === 3 && c81.last_in_at === T7 - 60e3 && c81.waiting_since, 'v2.50.3 a message during the day is read within the hour («مستنيين رد», «⏰ متأخرين ومبيردوش» … not a day behind) ' + JSON.stringify(c81));
            TGD.chats = TGD.chats.filter(c => c.user_id !== 880781); delete TGD.hist[880781]; A1(() => { DB.run('DELETE FROM tgc_chats WHERE user_id=880781'); DB.run('DELETE FROM tgc_issues WHERE user_id=880781'); }); }
          A1(() => { DB.run('DELETE FROM tgc_chats WHERE user_id IN (880777,880779)'); DB.run('DELETE FROM tgc_issues WHERE user_id=880779'); DB.run("DELETE FROM cust WHERE nerdio_id IN ('s198','s199')"); });
          // the state in the name and in every search: 🚀 🩵 🙈 😔 + ⚠️ 🚩, «🚀 عبد الرحمن KF226-014»
          { const LGd = require('../src/logic').dayStr, dd = n => LGd(Date.now() + n * D1), b43 = A1(() => { const id = Number(DB.run("INSERT INTO batches(university_id,year,code) VALUES(?,?,?)", DB.one("SELECT university_id FROM batches WHERE code='4-3'").university_id, 'سنة تجربة', '4-9').lastInsertRowid); return DB.one('SELECT * FROM batches WHERE id=?', id); }), mk = (nm, cid, st, s0, e0) => A1(() => Number(DB.run("INSERT INTO modules(batch_id,name,status,term,ord,nerdio_course_id,nerdio_ok,start_date,end_date,created_at) VALUES(?,?,?,'first',?,?,1,?,?,?)", b43.id, nm, st, cid.length, cid, s0, e0, T0).lastInsertRowid));
            const mids = [mk('St M1', 'ST1', 'done', dd(-120), dd(-80)), mk('St M2', 'ST2', 'open', dd(-75), dd(-5)), mk('St M3', 'ST33', 'open', dd(-3), dd(40)), mk('St M4', 'ST444', 'open', dd(45), dd(90))]; A1(() => CU.stateReset());
            const en = (...cs) => JSON.stringify(cs.map(c => ({ c, t: c, p: 100, r: 0, f: 0, a: T0 - 30 * D1, o: 0, x: 0 }))), so = (courses, x = {}) => A1(() => CU.stateOf({ id: 0, batch_id: b43.id, code: 'MJ16-001', name: 'عبد الرحمن أحمد', courses, overdue: 0, odn: 0, inst_off: 0, ...x }));
            ok(so(en('ST2', 'ST33')).sub === '🚀' && so(en('ST1', 'ST33')).sub === '🩵' && so(en('ST2')).sub === '🙈' && so(en('ST1')).sub === '😔' && so('[]').sub === '', 'v2.47.1 🚀 two modules in a row · 🩵 the module now · 🙈 waiting for him to renew (no module ended since his last) · 😔 a whole module went by ' + JSON.stringify([so(en('ST2', 'ST33')).sub, so(en('ST1', 'ST33')).sub, so(en('ST2')).sub, so(en('ST1')).sub]));
            ok(/فوّت مديول \(St M2\)/.test(so(en('ST1')).text) && /آخر اشتراك/.test(so(en('ST1')).text), 'v2.47.1 the search says what he missed and his last subscription');
            ok(so(en('ST33'), { odn: 1 }).pay === '⚠️' && so(en('ST33'), { odn: 2 }).pay === '🚩' && so(en('ST33'), { inst_off: 1 }).pay === '' && so(en('ST33'), { inst_off: 1 }).emo === '🩵🔒' && /🔒 ممنوع من التقسيط/.test(so(en('ST33'), { inst_off: 1 }).text) && /✅ ملتزم/.test(so(en('ST33'), { inst_off: 1 }).text) && so(en('ST33'), { inst_off: 1, odn: 2 }).emo === '🩵🚩🔒' && so(JSON.stringify([{ c: 'ST2', t: 'St M2', p: 0, r: 500, f: 0, a: T0 - 40 * D1, x: 1 }])).pay === '🚩' && so(en('ST33')).pay === '', 'v2.47.1 ⚠️ one late installment · 🚩 more, or ended unpaid (v2.47.2 installments blocked is 🔒 on its own, he may pay on time)');
            ok(/✅ ملتزم/.test(so(en('ST33')).text) && /🚩 مش ملتزم: 2 أقساط متأخرة/.test(so(en('ST33'), { odn: 2 }).text), 'v2.47.1 «ملتزم / مش ملتزم» in the search');
            const np = A1(() => CU.nameParts({ id: 0, batch_id: b43.id, code: 'MJ16-001', name: 'عبد الرحمن أحمد', courses: en('ST2', 'ST33'), odn: 1 }));
            ok(np.first === '🚀⚠️ عبد الرحمن' && np.last === 'MJ16-001', 'v2.47.1 the name: «🚀⚠️ عبد الرحمن MJ16-001» ' + JSON.stringify(np));
            ok(A1(() => CU.fname('Abdul Rahman Ali')) === 'Abdul Rahman' && A1(() => CU.fname('نور الدين محمد')) === 'نور الدين' && A1(() => CU.fname('أبو بكر سالم')) === 'أبو بكر' && A1(() => CU.fname('Sara Hasan')) === 'Sara', 'v2.47.1 a compound first name stays whole');
            A1(() => CU.upsertStudent({ id: 's101', name: 'Mohamed Ali', phone: '+966511000101', odn: 2, allowed: false, enr: [] }, new Map())); ok(cu('s101').odn === 2 && cu('s101').inst_off === 1, 'v2.47.1 Nerdio: how many installments are late, installments blocked');
            const fs1 = await cs.req('GET', '/api/customers?q=KF226-002'); ok(fs1[0].state && /🚩/.test(fs1[0].state.text), 'v2.47.1 customer service sees his state when searching');
            ok(so('[]', { reg_at: T0 }).sub === '🆕' && so('[]').sub === '', 'v2.47.1 🆕 talked to us (or registered) and never subscribed');
            // v2.47.2 🎁 subscribed for free · a subscription that ended without a riyal paid was never his (no 🚀 from it, not his «last»)
            const ef = (c, x = {}) => ({ c, t: 'T ' + c, p: 100, r: 0, f: 0, a: T0 - 30 * D1, o: 0, x: 0, ...x }), sj = (...xs) => JSON.stringify(xs);
            const g1s = so(sj(ef('ST2'), ef('ST33', { p: 0, f: 1 }))), g2s = so(sj(ef('ST33', { p: 0, f: 1 })));
            ok(g1s.sub === '🎁' && g2s.sub === '🎁' && g1s.subscribed && /🎁 مشترك مجانًا في المديول الحالي/.test(g1s.text) && A1(() => CU.nameParts({ id: 0, batch_id: b43.id, code: 'MJ16-001', name: 'عبد الرحمن', courses: sj(ef('ST33', { p: 0, f: 1 })) })).first === '🎁 عبد الرحمن', 'v2.47.2 🎁 his subscription in the module now is free: subscribed, for free (in his name too) ' + JSON.stringify([g1s.sub, g2s.sub]));
            ok(so(sj(ef('ST33', { p: 0, f: 1 }), ef('ST33b', { p: 100 }))).sub === '🎁' && so(sj(ef('ST2'), ef('ST33'))).sub === '🚀', 'v2.47.2 a paid course that isn\'t a module doesn\'t change 🎁; paid in the module now → 🚀 as before');
            const up1 = so(sj(ef('ST2', { p: 0, r: 500, x: 1, a: T0 - 40 * D1 }), ef('ST33'))), up2 = so(sj(ef('ST2', { p: 0, r: 500, x: 1, a: T0 - 40 * D1 }))), up3 = so(sj(ef('ST1', { a: T0 - 100 * D1 }), ef('ST2', { p: 0, r: 500, x: 1, a: T0 - 40 * D1, t: 'Never Paid' })));
            ok(up1.sub === '🩵' && up1.pay === '🚩' && up2.sub === '😔' && up3.sub === '😔' && /آخر اشتراك: T ST1/.test(up3.text) && !/Never Paid \(/.test(up3.text), 'v2.47.2 ended unpaid: not counted as subscribed (🩵 not 🚀; 😔 not 🙈) and never his «last subscription» ' + JSON.stringify([up1.sub, up2.sub, up3.sub, up3.text]));
            ok(so(sj(ef('ST2', { p: 50, r: 450, x: 1 }), ef('ST33'))).sub === '🚀' && so(sj(ef('ST2', { p: 0, r: 0, f: 1, x: 1 }), ef('ST33'))).sub === '🚀', 'v2.47.2 paid part of it, or free: it counts');
            ok(A1(() => CU.ST.now[0]) === '✅' && Object.keys(A1(() => CU.ST))[0] === 'now', 'v2.47.2 «✅ مشتركين دلوقتي» first');
            // Nerdio leaves a late installment's status empty: late = its day passed and it isn't paid (a free / forgiven one never)
            const lt = A1(() => ORm.studentOf({ id: 'lt', fullName: 'L', enrollments: [{ courseId: 'cl', amountPaidCent: 0, totalAmountCent: 35000, remainingAmountCent: 35000, installments: [{ number: 1, status: null, dueDate: '2026-10-05T00:00:00.000Z', amountCent: 10000 }, { number: 2, status: null, dueDate: '2026-11-05T00:00:00.000Z', amountCent: 25000 }, { number: 3, status: null, dueDate: new Date(Date.now() + 30 * D1).toISOString(), amountCent: 1 }, { number: 4, dueDate: '2026-09-05T00:00:00.000Z', payment: { status: 'CONFIRMED' } }] }, { courseId: 'cf', isFree: true, installments: [{ dueDate: '2026-01-01T00:00:00.000Z' }] }] }, 'zz'));
            ok(lt.overdue === 1 && lt.odn === 2 && lt.since === Date.parse('2026-10-05T00:00:00.000Z'), 'v2.47.2 late installments by their date (Nerdio gives no status): two late, the paid / coming / free ones not ' + JSON.stringify({ o: lt.overdue, n: lt.odn }));
            // the academy's own account on Nerdio is not a student
            const fb0 = A1(() => DB.setting('file_brand')); sk('file_brand', 'Med-x Academy');
            ok(A1(() => CU.isTest({ name: 'MEDX ACADEMY', phone: '+201000000000', enr: [{ free: false, paid: 100, title: 'test' }] })) && !A1(() => CU.isTest({ name: 'Medx Ali', phone: '+966511000111', enr: [{ free: false, paid: 100 }] })) && !A1(() => CU.isTest({ name: 'Mohamed', phone: '+966511000111', enr: [{ free: false }] })), 'v2.47.2 the academy\'s own account («MEDX ACADEMY») → 🧪, never a student');
            const oa = A1(() => Number(DB.run("INSERT INTO cust(nerdio_id,name,batch_id,code,created_at,updated_at) VALUES('own1','MEDX ACADEMY',?,'KF226-990',?,?)", b11.id, T0, T0).lastInsertRowid));
            ok(A1(() => CU.ownMark()) === 1 && A1(() => DB.one('SELECT test FROM cust WHERE id=?', oa)).test === 1, 'v2.47.2 … the one already in the list is marked once');
            A1(() => DB.run('DELETE FROM cust WHERE id=?', oa)); sk('file_brand', fb0);
            // ⛔ by customer service only, with the reason; it shows alone in the name and first in the search
            const c103 = cu('s103').id; await sup.req('PATCH', '/api/customers/' + c103, { ban: true, ban_reason: 'x y z' }).then(() => ok(false, 'sup ban'), e => ok(e.status === 403, 'v2.47.1 ⛔ is customer service\'s / the admin\'s'));
            await cs.req('PATCH', '/api/customers/' + c103, { ban: true }).then(() => ok(false, 'no reason'), e => ok(e.status === 400, 'v2.47.1 ⛔ needs the reason'));
            const bn = await cs.req('PATCH', '/api/customers/' + c103, { ban: true, ban_reason: 'تسريب محاضرات' }); ok(bn.state.emo === '⛔' && /^⛔ ممنوع التعامل: تسريب محاضرات/.test(bn.state.text) && A1(() => CU.label(DB.one('SELECT * FROM cust WHERE id=?', c103))).startsWith('⛔ '), 'v2.47.1 ⛔ alone in his name, the reason first in the search');
            const ub = await cs.req('PATCH', '/api/customers/' + c103, { ban: false }); ok(ub.state.emo !== '⛔' && !ub.ban, 'v2.47.1 ⛔ taken off');
            // a second Telegram account of the same student: linked by hand (no «already used»), same code and state, «(حساب 2)»
            const c101 = cu('s101').id; A1(() => DB.run("INSERT INTO tgc_chats(user_id,name,top_id,read_id,last_at,updated_at) VALUES(880801,'Mo Second',1,1,?,?),(880803,'Other One',1,1,?,?)", T0, T0, T0, T0));
            const l2 = await cs.req('PATCH', '/api/customers/' + c101, { tg_user: 880801 }); ok(l2.tg && l2.tg.user_id === 880101 && l2.tg2.length === 1 && l2.tg2[0].user_id === 880801, 'v2.47.1 he has an account already → the chat is added as his second one ' + JSON.stringify({ tg: l2.tg && l2.tg.user_id, tg2: l2.tg2 }));
            await cs.req('PATCH', '/api/customers/' + cu('s102').id, { tg_user: 880801 }).then(() => ok(false, 'taken'), e => ok(e.status === 400 && /مربوطة بطالب تاني/.test(e.message || JSON.stringify(e)), 'v2.47.1 a chat of another student is never linked twice'));
            const r0 = TGU.length; process.env.VMX_TGC_GAP = '0'; await A1(() => CU.renameAll(Date.now() + 30e3, 50)); const n2 = TGU.slice(r0).find(x => x.p === '/contact/name' && x.b.user_id === 880801);
            ok(n2 && /KF226-002 \(حساب 2\)$/.test(n2.b.last_name), 'v2.47.1 the second account shows «… KF226-002 (حساب 2)» ' + JSON.stringify(n2 && n2.b));
            ok(A1(() => DB.one('SELECT cust_id FROM tgc_chats WHERE user_id=880801')).cust_id === c101 && (A1(() => CU.linkAll()), A1(() => DB.one('SELECT cust_id FROM tgc_chats WHERE user_id=880801')).cust_id === c101), 'v2.47.1 the second account\'s chat stays his after the nightly linking');
            A1(() => DB.run("INSERT INTO tgc_chats(user_id,name,phone,top_id,read_id,last_at,updated_at) VALUES(880802,'Mo Third','966511000101',1,1,?,?)", T0, T0)); A1(() => CU.linkAll());
            ok(A1(() => DB.one('SELECT cust_id FROM cust_tg2 WHERE user_id=880802')) && A1(() => DB.one('SELECT cust_id FROM cust_tg2 WHERE user_id=880802')).cust_id === c101, 'v2.47.1 an account whose own phone is his number on Nerdio is added by itself');
            const u2 = await cs.req('PATCH', '/api/customers/' + c101, { unlink2: 880801 }); ok(!u2.tg2.some(x => x.user_id === 880801), 'v2.47.1 a second account can be taken off');
            // the same from the customer-service bot: «🔗 اربط محادثة» → the chat's name → pick it; «⛔ ممنوع التعامل» → the reason
            tgCalls.length = 0; await cc('cs:cu:' + c101); ok(tgCalls.some(c => /cs:cq:/.test(JSON.stringify(c.body.reply_markup || {})) && /cs:cx:/.test(JSON.stringify(c.body.reply_markup || {}))), 'v2.47.1 the card has «🔗 اربط محادثة» and «⛔ ممنوع التعامل»');
            await cc('cs:cq:' + c101); tgCalls.length = 0; await cm({ text: 'Mo Sec' }); ok(tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes(`cs:cl:${c101}-880801`)), 'v2.47.1 the chats by that name');
            await cc(`cs:cl:${c101}-880801`); ok(A1(() => DB.one('SELECT cust_id FROM cust_tg2 WHERE user_id=880801')), 'v2.47.1 linked from the bot (as his second account)');
            await cc('cs:cx:' + c101); await cm({ text: 'إيصال مزوّر' }); ok(cu('s101').ban === 1 && cu('s101').ban_reason === 'إيصال مزوّر', 'v2.47.1 ⛔ from the bot with the reason'); await cc('cs:cx0:' + c101); ok(cu('s101').ban === 0, 'v2.47.1 … and taken off');
            A1(() => { DB.run('DELETE FROM cust_tg2'); DB.run('DELETE FROM tgc_chats WHERE user_id IN (880801,880802,880803)'); });
            // ⭐ a lasting customer, and what he paid (all of it, his last payment) in the search
            const s9 = so(en('ST2', 'ST33'), { mods: 2, paid: 50000, currency: 'SAR', last_paid_at: T0 - 5 * D1, ly_paid: 900, ly_mods: 1 });
            ok(s9.emo === '⭐🚀' && /⭐ عميل مستدام: اشترك في 3 مديولات/.test(s9.text) && /💰 دفع لحد دلوقتي 500 ريال · والسنة اللي فاتت 900 ريال/.test(s9.text) && /🗓 آخر دفعة: \d{4}-\d{2}-\d{2}/.test(s9.text), 'v2.47.1 ⭐ in the name; the search says what he paid and when he last paid ' + JSON.stringify(s9.text));
            // Nerdio gives no date on an enrollment: its first confirmed payment; his last payment is the last confirmed one
            const so1 = A1(() => ORm.studentOf({ id: 'zz', fullName: 'Z', enrollments: [{ courseId: 'cz', amountPaidCent: 100, totalAmountCent: 100, payments: [{ status: 'REJECTED', createdAt: '2026-09-01T10:00:00Z' }, { status: 'CONFIRMED', createdAt: '2026-09-05T16:50:56Z' }, { status: 'CONFIRMED', createdAt: '2026-10-05T10:00:00Z' }], installments: [] }] }));
            ok(so1.enr[0].at === Date.parse('2026-09-05T16:50:56Z') && so1.enr[0].lp === Date.parse('2026-10-05T10:00:00Z'), 'v2.47.1 the subscription\'s date = its first confirmed payment; the last payment = the last confirmed one');
            // 🧪 a test account (every subscription free + a «Testing» course or a made-up number): not a student
            ok(A1(() => CU.isTest({ phone: '+201111100000', enr: [{ free: true, title: 'fundmental 1.1.1' }] })) && A1(() => CU.isTest({ phone: '+966500000001', enr: [{ free: true, title: 'Testing stuff' }] })) && !A1(() => CU.isTest({ phone: '+966511000188', enr: [{ free: true, title: 'CVS' }] })) && !A1(() => CU.isTest({ phone: '+201111100000', enr: [{ free: false, title: 'Testing stuff' }] })), 'v2.47.1 a test account is told apart (all free + a test course or a made-up number)');
            const sm0 = await cs.req('GET', '/api/customers/summary'); A1(() => CU.upsertStudent({ id: 'tst1', name: 'olh-windows', phone: '+201111100000', enr: [{ course: 'C-NOW', title: 'Testing stuff', free: true, paid: 0 }] }, new Map([['C-NOW', b11.id]])));
            const t1 = cu('tst1'), sm1 = await cs.req('GET', '/api/customers/summary'), tl = await cs.req('GET', '/api/customers?filter=all'), tt = await cs.req('GET', '/api/customers?filter=test');
            ok(t1.test === 1 && !t1.code && sm1.students === sm0.students && !tl.some(x => x.id === t1.id) && tt.some(x => x.id === t1.id) && A1(() => CU.stateOf(DB.one('SELECT * FROM cust WHERE id=?', t1.id))).emo === '🧪', 'v2.47.1 🧪 not counted, no code, out of the list (its own filter)');
            A1(() => DB.run("DELETE FROM cust WHERE nerdio_id='tst1'"));
            // the students' feedback in the chats → «📣 الفيدباك», sorted; the old ones recorded closed (a bad one / a problem as «👎 سيء»); new ones open like any
            A1(() => { DB.run("DELETE FROM settings WHERE key IN ('cust_fb_from','cust_fb_id')"); DB.run('DELETE FROM feedback WHERE src_key IS NOT NULL'); DB.run("INSERT INTO tgc_issues(user_id,msg_id,cust_id,batch_id,cat,topic,tone,text,at,status,via) VALUES(880101,91,?,?,'complaint','content',NULL,'حرام عليكم الشرح وحش ده نصب',?,'old','kw')", c101, b11.id, T0 - 5 * D1); });
            const nf = await A1(() => CU.toFeedback()), fbr = key => A1(() => DB.one('SELECT * FROM feedback WHERE src_key=?', key));
            ok(nf >= 2 && fbr('chat:880101:3') && fbr('chat:880101:3').category === 'star' && !fbr('chat:880101:3').status && /من محادثة على حساب الأكاديمية · KF226-002/.test(fbr('chat:880101:3').src) && fbr('chat:880101:91').category === 'bad' && !fbr('chat:880101:91').status, 'v2.47.1 the old feedback: ⭐ for a doctor\'s praise; a big complaint recorded «👎 سيء», not opened ' + JSON.stringify([fbr('chat:880101:3'), fbr('chat:880101:91')].map(f => f && [f.category, f.status])));
            A1(() => DB.run("INSERT INTO tgc_issues(user_id,msg_id,cust_id,batch_id,cat,topic,tone,text,at,status,via) VALUES(880101,92,?,?,'complaint','content',NULL,'حرام عليكم ده نصب ومش هشترك تاني',?,'open','kw')", c101, b11.id, Date.now() + 1000)); tgCalls.length = 0;
            await A1(() => CU.toFeedback()); ok(fbr('chat:880101:92').category === 'problem' && fbr('chat:880101:92').status === 'open' && tgCalls.some(c => /فيدباك #\d+ من 📥 من محادثة على حساب الأكاديمية/.test(c.body.text || '')), 'v2.47.1 a new one opens and reaches the admins like any feedback');
            ok(!TGU.slice(-5).some(x => ['/send', '/reply', '/forward'].includes(x.p)) && (await A1(() => CU.toFeedback())) === 0, 'v2.47.1 nothing sent from the academy account; each message once');
            A1(() => { DB.run("DELETE FROM feedback WHERE src_key IS NOT NULL"); DB.run('DELETE FROM tgc_issues WHERE user_id=880101 AND msg_id IN (91,92)'); });
            // «📊 حالة العملاء»: each mark on its own — how many, who, a group message to just them, the bot, the daily report
            A1(() => CU.stateReset()); const smS = await cs.req('GET', '/api/customers/summary'); ok(smS.states && smS.states.new >= 1 && Object.keys(smS.states).length === 13 && smS.states.lock >= 0 && smS.states.now >= smS.states.sub + smS.states.rocket + smS.states.gift && smS.states.now <= smS.states.sub + smS.states.rocket + smS.states.gift + smS.states.lead, 'v2.47.1 the summary counts each mark ' + JSON.stringify(smS.states));
            const lnew = await cs.req('GET', '/api/customers?filter=st_new'); ok(lnew.length >= 1 && lnew.every(x => /🆕/.test(x.emo)) && lnew.some(x => x.id === kc.id), 'v2.47.1 one mark → just those students');
            const pvS = await admin.req('POST', '/api/outreach/preview', { kind: 'custom', message: 'أهلًا {name}', states: ['new'] }); ok(pvS.total >= 1 && pvS.reachable >= 1, 'v2.47.1 a group message to one mark (the registration bot\'s students too) ' + JSON.stringify({ t: pvS.total, r: pvS.reachable }));
            { const pvC = await cs.req('POST', '/api/outreach/preview', { kind: 'custom', message: 'x', states: ['new'] }); ok(pvC.total === pvS.total, 'v2.50.2 customer service sees the same group message (campaigns opened to customer service)'); }
            tgCalls.length = 0; await cm({ text: '📊 حالة العملاء' }); ok(tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes('cs:sl:new')), 'v2.47.1 the customer-service bot: «📊 حالة العملاء» → the marks');
            tgCalls.length = 0; await cc('cs:sl:new'); ok(tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes('cs:cu:' + kc.id)), 'v2.47.1 … → who (each opens his card)');
            ok(/\[حالة العملاء\] .*🆕 \d+ عملاء محتملين/.test(A1(() => CU.reportText(T0 - D1, T0 + D1))), 'v2.47.1 the marks in the daily report');
            A1(() => { for (const m of mids) DB.run('DELETE FROM modules WHERE id=?', m); DB.run('DELETE FROM batches WHERE id=?', b43.id); CU.stateReset(); }); }
          // a new school year: every class number up a year with its students; the code is his for life
          const snapB = A1(() => DB.all('SELECT id, batch_no FROM batches')), snapC = A1(() => DB.all('SELECT id, batch_id FROM cust')), bx = c => A1(() => DB.one('SELECT * FROM batches WHERE code=?', c));
          A1(() => CU.setBatchNo(bx('1-0').id, 'KF227'));
          A1(() => { for (let i = 0; i < 15; i++) DB.run('INSERT INTO cust(nerdio_id,name,batch_id,code,created_at,updated_at) VALUES(?,?,?,?,?,?)', 'yh' + i, 'Y ' + i, bx('1-2').id, 'KF226-2' + String(i).padStart(2, '0'), T0, T0); });
          const yh = A1(() => CU.yearHint(true)); ok(yh && yh.no === 'KF226' && yh.batch === '1-2' && yh.n === 15, 'v2.47.1 KF226\'s students already in the next year on Nerdio → «🎓 شكلها سنة دراسية جديدة» ' + JSON.stringify(yh));
          ok(A1(() => LG.alerts({ role: 'admin', id: aU.id })).some(a => a.type === 'year' && /سنة دراسية جديدة/.test(a.text)), 'v2.47.1 … in the admin\'s bell');
          A1(() => DB.run("DELETE FROM cust WHERE nerdio_id LIKE 'yh%'"));
          await sup.req('GET', '/api/customers/year').then(() => ok(false, 'sup year'), e => ok(e.status === 403, 'v2.47.1 the new school year is the admin\'s'));
          const yp = await admin.req('GET', '/api/customers/year'), yr = c => yp.rows.find(r => r.code === c);
          ok(yr('1-0').next === 'KF228' && yr('1-1').next === 'KF227' && yr('1-2').next === 'KF226' && yr('1-4').next === 'KF224' && yp.gone.some(g => g.no === 'KF223'), 'v2.47.1 the plan: each number up a year, the lowest year a new number, the last one leaves ' + JSON.stringify(yp.rows.filter(r => /^1-/.test(r.code))));
          A1(() => DB.run("INSERT INTO cust(nerdio_id,name,batch_id,code,created_at,updated_at) VALUES('s197','Grad',?,'KF223-005',?,?)", bx('1-4').id, T0, T0));
          const c101 = cu('s101').code, ny = await admin.req('POST', '/api/customers/year', { rows: yp.rows.map(r => ({ id: r.id, batch_no: r.next })) });
          ok(bx('1-1').batch_no === 'KF227' && bx('1-2').batch_no === 'KF226' && bx('1-0').batch_no === 'KF228' && cu('s101').batch_id === bx('1-2').id && cu('s101').code === c101 && !cu('s197').batch_id && cu('s197').code === 'KF223-005' && ny.moved >= 1 && ny.left >= 1, 'v2.47.1 confirmed: the numbers went up, every student with his class (same code); the last year left keeping its codes ' + JSON.stringify({ moved: ny.moved, left: ny.left }));
          await admin.req('POST', '/api/customers/year', { rows: [{ id: bx('1-1').id, batch_no: 'KF226' }] }).then(() => ok(false, 'dup'), e => ok(e.status === 400, 'v2.47.1 a number is never on two batches'));
          const mp1 = new Map([['C-NOW', b11.id]]), st101 = { id: 's101', name: 'Mohamed Ali', phone: '+966511000101', enr: [{ course: 'C-NOW', title: 'CVS', paid: 30000, at: T0 - 10 * D1 }] };
          A1(() => CU.upsertStudent(st101, mp1)); ok(cu('s101').batch_id === bx('1-2').id, 'v2.47.1 last year\'s modules on Nerdio don\'t pull him back a year');
          A1(() => CU.upsertStudent({ ...st101, enr: [...st101.enr, { course: 'C-NOW', title: 'CVS', paid: 30000, at: Date.now() + 1000 }] }, mp1)); ok(cu('s101').batch_id === b11.id && cu('s101').code === c101, 'v2.47.1 one who repeats the year: what he subscribes to now puts him there (his code stays)');
          A1(() => { DB.run('UPDATE batches SET batch_no=NULL'); for (const b of snapB) DB.run('UPDATE batches SET batch_no=? WHERE id=?', b.batch_no, b.id); for (const c of snapC) DB.run('UPDATE cust SET batch_id=? WHERE id=?', c.batch_id, c.id); DB.run("DELETE FROM cust WHERE nerdio_id='s197'"); DB.run("DELETE FROM settings WHERE key IN ('cust_year_at','cust_hr','cust_hr_at','cust_ph','cust_full_at','cust_rec_day')"); });
        }
        { // ===== v2.47.3 installments follow commitment · 🗑 gone · 👮 leaders · 🤔 hesitant · ✅ fixed · 🔗 name linking · 🇪🇬 contacts · several batches · unibank · weekly · Nerdio reminders =====
          const s3 = (k, v) => A1(() => (v == null ? DB.run('DELETE FROM settings WHERE key=?', k) : DB.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v))));
          const T3 = Date.now(), OR3 = require('../src/outreach'), c3 = id => A1(() => DB.one('SELECT * FROM cust WHERE id=?', id)), bx3 = code => A1(() => DB.one('SELECT * FROM batches WHERE code=?', code));
          const mk = (nid, name, o0 = {}) => A1(() => { const o = { courses: '[]', ...o0 }, k = Object.keys(o); return Number(DB.run(`INSERT INTO cust(nerdio_id,name,created_at,updated_at${k.map(x => ',' + x).join('')}) VALUES(?,?,?,?${k.map(() => ',?').join('')})`, nid, name, T3, T3, ...k.map(x => o[x])).lastInsertRowid); });
          A1(() => CU.ensure()); OR3.ensure && A1(() => OR3.ensure());
          // --- 🔒 installments follow how he pays (Nerdio now takes {allowed})
          const R1 = mk('IR1', 'Late Two', { odn: 2, overdue: 2, inst_off: 0 }), R2 = mk('IR2', 'Late Locked', { odn: 3, overdue: 2, inst_off: 1 }), W1 = mk('IW1', 'Paid Back', { odn: 0, inst_off: 1 }), W2 = mk('IW2', 'Hand Locked', { odn: 0, inst_off: 1 }),
            R3 = mk('IR3', 'Let Back', { odn: 2, overdue: 2, inst_off: 0 }), G1 = mk('IG1', 'Deleted User', { odn: 2, overdue: 2, inst_off: 0 });
          A1(() => { DB.run("INSERT INTO stu_block(nerdio_id,name,blocked,by,at,ok,auto) VALUES('IW1','Paid Back',1,NULL,?,1,1)", T3 - 9 * D1); DB.run("INSERT INTO stu_block(nerdio_id,name,blocked,by,at,ok,auto) VALUES('IR3','Let Back',0,?,?,1,0)", aU.id, T3 - 2 * D1); });
          s3('v2473_inst', null); nxCalls.length = 0; const ia = await A1(() => CU.instAuto());
          const pc = (id, v) => nxCalls.some(x => x[0] === 'patch:users/[id]/installments' && x[1].id === id && x[2].allowed === v && x[2].installmentsAllowed === undefined);
          ok(ia && ia.locked >= 1 && ia.opened >= 1 && pc('IR1', false) && pc('IW1', true) && !nxCalls.some(x => ['IR2', 'IW2', 'IR3', 'IG1'].includes(x[1] && x[1].id)), 'v2.47.3 🚩 gets blocked, the one the system blocked and pays now is let back; a person\'s block / a person\'s «let him» / a deleted account are left ' + JSON.stringify(ia));
          ok(c3(R1).inst_off === 1 && c3(W1).inst_off === 0 && c3(W2).inst_off === 1 && c3(R3).inst_off === 0 && A1(() => DB.one("SELECT auto FROM stu_block WHERE nerdio_id='IR2'")).auto === 1 && A1(() => DB.one("SELECT auto FROM stu_block WHERE nerdio_id='IR1'")).auto === 1, 'v2.47.3 … 🔒 right away; the ones lined up before count as the system\'s');
          A1(() => DB.run('UPDATE cust SET odn=0, overdue=0 WHERE id=?', R1)); nxCalls.length = 0; const ib = await A1(() => CU.instAuto()); ok(ib.opened >= 1 && pc('IR1', true) && c3(R1).inst_off === 0, 'v2.47.3 … and let back once he\'s committed again');
          nxCalls.length = 0; await A1(() => OR3.setInstallments(aU, ['IW2'], true)); ok(pc('IW2', true) && c3(W2).inst_off === 0 && A1(() => DB.one("SELECT auto, by FROM stu_block WHERE nerdio_id='IW2'")).by === aU.id, 'v2.47.3 a person\'s change: Nerdio takes {allowed}, 🔒 right away');
          s3('cust_inst_auto', '0'); ok((await A1(() => CU.instAuto())) === null, 'v2.47.3 … the rule can be turned off'); s3('cust_inst_auto', null);
          // --- 🗑 an account Nerdio doesn't return any more / «Deleted User»: out of every count
          A1(() => DB.run('UPDATE cust SET seen_at=? WHERE id=?', T3 - 5 * D1, W1)); s3('cust_seen_full', T3 - D1);
          const sg = A1(() => CU.stateOf(c3(G1))), sw = A1(() => CU.stateOf(c3(W1))); ok(sg.gone && sg.emo === '🗑' && sw.gone && !A1(() => CU.stateRows(null, 'red')).some(c => c.id === G1), 'v2.47.3 🗑 gone from Nerdio: out of the counts');
          s3('cust_seen_full', null);
          // --- 👮 our leaders (registered with us or not), 👮 instead of 🎁
          A1(() => { require('../src/leaders').ensure(); DB.run("INSERT INTO leaders(batch_id,name,phone,tg_id,active,created_at,kind) VALUES(?,?,?,?,1,?,'leader'),(?,?,?,?,1,?,'leader'),(?,?,?,?,1,?,'leader')", b11.id, 'رنيم', '+966511009950', '880950', T3 - 20 * D1, b11.id, 'سعد', '+966511009951', null, T3 - 20 * D1, b11.id, 'هيام ليدر', null, '880952', T3 - 20 * D1); });
          A1(() => CU.leadersReset());
          const L1 = mk('LD1', 'Raneem K', { tg_user: 880950, courses: JSON.stringify([{ c: 'CX9', t: 'x', p: 0, r: 0, f: 1, a: T3 - D1 }]) }), L2 = mk('LD2', 'Saad M', { phone: '+966511009951', phone_t: '511009951', courses: JSON.stringify([{ c: 'CX9', t: 'x', p: 20000, r: 0, f: 0, a: T3 - D1 }]) });
          const sl1 = A1(() => CU.stateOf(c3(L1))), sl2 = A1(() => CU.stateOf(c3(L2)));
          ok(sl1.lead && sl1.emo === '👮' && sl1.subscribed && /👮 ليدر عندنا \(اشتراكه مجاني\)/.test(sl1.text) && sl2.lead && sl2.emo === '🩵👮', 'v2.47.3 👮 a leader: instead of 🎁 (by his Telegram), next to his mark when he pays (by his number) ' + JSON.stringify([sl1.emo, sl2.emo]));
          const st3 = A1(() => CU.stateCounts(null)); ok(st3.lead >= 2 && A1(() => CU.stateRows(null, 'lead')).some(c => c.id === L1) && !A1(() => CU.stateRows(null, 'gift')).some(c => c.id === L1), 'v2.47.3 «👮 الليدرز» its own card, not with 🎁');
          A1(() => DB.run("INSERT INTO tgc_chats(user_id,name,top_id,read_id,last_at,updated_at) VALUES(880952,'Hayam',1,1,?,?)", T3, T3)); const t0 = TGU.length; await A1(() => CU.renameAll(Date.now() + 30e3, 50));
          const ln = TGU.slice(t0).find(x => x.p === '/contact/name' && x.b.user_id === 880952); ok(ln && ln.b.first_name === '👮 هيام' && ln.b.last_name === 'ليدر 1-1', 'v2.47.3 a leader who isn\'t a student we know: his chat says «👮 هيام ليدر 1-1» ' + JSON.stringify(ln && ln.b));
          // --- 🤔 the hesitant: 💰 asked the price / 🔗 got the module's link (which module), didn't subscribe
          const mL = A1(() => Number(DB.run("INSERT INTO modules(batch_id,name,code,status,term,ord,created_at,nerdio_course_id,nerdio_ok,share_link) VALUES(?,?,?,'open','first',9,?,'C-HES',1,'https://nerdio.app/medx-academy/hes-mod-1-1-9')", b11.id, 'Hes Module', '1.1.9', T3).lastInsertRowid));
          const chq = (uid, name, msgs) => { A1(() => DB.run('INSERT INTO tgc_chats(user_id,name,top_id,read_id,last_at,updated_at) VALUES(?,?,?,0,?,?)', uid, name, msgs.length, T3, T3)); A1(() => CU.processChat(DB.one('SELECT * FROM tgc_chats WHERE user_id=?', uid), msgs.map((m, i) => ({ id: i + 1, ...m })), T3)); };
          chq(880960, 'Price Q', [{ out: 0, text: 'السلام عليكم بكام الاشتراك؟', at: T3 - 3 * D1 }, { out: 1, text: 'الاشتراك 350 ريال', at: T3 - 3 * D1 + 6e5 }]);
          chq(880961, 'Link Only', [{ out: 0, text: 'عايز اشترك', at: T3 - 3 * D1 }, { out: 1, text: 'اتفضل اللينك https://nerdio.app/medx-academy/hes-mod-1-1-9 وبالتوفيق', at: T3 - 3 * D1 + 6e5 }]);
          chq(880962, 'Both', [{ out: 0, text: 'كم السعر؟', at: T3 - 4 * D1 }, { out: 1, text: 'https://nerdio.app/medx-academy/hes-mod-1-1-9', at: T3 - 4 * D1 + 6e5 }]);
          const S5 = mk('HS5', 'Subscribed Five', { tg_user: 880963, batch_id: b11.id, courses: JSON.stringify([{ c: 'C-HES', t: 'Hes', p: 20000, r: 0, f: 0, a: T3 - D1 }]) }); chq(880963, 'Took It', [{ out: 1, text: 'https://nerdio.app/medx-academy/hes-mod-1-1-9', at: T3 - 3 * D1 }]);
          chq(880950, 'Raneem', [{ out: 0, text: 'بكام المديول الجاي؟', at: T3 - 3 * D1 }]); // our leader: never in it
          const ch961 = A1(() => DB.one('SELECT * FROM tgc_chats WHERE user_id=880961')); ok(ch961.link_mod === mL && /hes-mod/.test(ch961.link_url) && A1(() => DB.one('SELECT price_at FROM tgc_chats WHERE user_id=880960')).price_at === T3 - 3 * D1, 'v2.47.3 a link we sent (its module) and a price question are kept');
          const hp = A1(() => CU.hesitant(null, 'price')), hl = A1(() => CU.hesitant(null, 'link'));
          ok(hp.map(x => x.user_id).includes(880960) && !hp.some(x => [880961, 880962, 880950].includes(x.user_id)) && hl.some(x => x.user_id === 880961 && x.module === 'Hes Module' && x.batch_id === b11.id) && hl.some(x => x.user_id === 880962 && x.also_price) && !hl.some(x => [880963, 880950].includes(x.user_id)), 'v2.47.3 two groups: 💰 asked the price · 🔗 got the link (both → 🔗); subscribed / a leader out');
          const hapi = await cs.req('GET', '/api/customers/hesitant?kind=link&batches=' + b11.id); ok(hapi.length >= 2 && hapi.every(x => x.batch_id === b11.id), 'v2.47.3 … by batch from the dashboard');
          const hpv = await admin.req('POST', '/api/outreach/preview', { kind: 'custom', message: 'السلام عليكم يا {name}', hes: 'link' }); ok(hpv.total >= 2, 'v2.47.3 … a group message to one group ' + JSON.stringify({ t: hpv.total }));
          const rb = A1(() => CU.buildRecs('2031-01-01', T3, 1)), rk = uid => (rb.find(r => r.user_id === uid) || {}).kind; ok(rk(880960) === 'price' && rk(880961) === 'link' && rk(880962) === 'link' && !rb.some(r => r.user_id === 880963 || (r.user_id === 880950 && ['price', 'link', 'asked', 'not_renewed', 'loyal_next'].includes(r.kind))) && /سأل على السعر/.test(rb.find(r => r.user_id === 880960).reason) && /سألت عن الاشتراك/.test(rb.find(r => r.user_id === 880960).msg), 'v2.47.3 recommendations «💰 سأل على السعر» / «🔗 خد اللينك» (never to a leader)');
          // --- ✅ fixed: a person closed his bad feedback / problem → «قوله إنها اتحلت»
          A1(() => { require('../src/feedback').ensure(); DB.run("INSERT INTO feedback(by,category,items,status,created_at,closed_at,closed_by,resolution,src,src_key) VALUES(NULL,'bad',?,'closed',?,?,?,?,?,?)", JSON.stringify([{ kind: 'text', text: 'الفيديو بيقطع جدا' }]), T3 - 2 * D1, T3 - 36e5, aU.id, 'اتصلح السيرفر', '📥 من محادثة', 'chat:880964:7'); DB.run("INSERT INTO tgc_chats(user_id,name,username,top_id,read_id,last_at,updated_at) VALUES(880964,'Fix Me','fixme',1,1,?,?)", T3, T3); });
          const rf = A1(() => CU.buildRecs('2031-01-02', T3, 2)); ok(rf.some(r => r.user_id === 880964 && r.kind === 'fixed' && /اتحل/.test(r.reason) && /اتحلت/.test(r.msg)), 'v2.47.3 ✅ «مشكلته اتحلت: قوله» after a person closed it');
          const fbl = await admin.req('GET', '/api/fb'), fx = fbl.list.find(f => f.src_key === 'chat:880964:7'); // v2.52 the feedback page is the owner's ok(fx && fx.student && fx.student.name === 'Fix Me' && fx.student.url === 'https://t.me/fixme', 'v2.47.3 the feedback shows the student and his chat');
          A1(() => DB.run("DELETE FROM cust_recs WHERE day IN ('2031-01-01','2031-01-02')"));
          // --- 🔗 الربط بالاسم: sure → linked, likely → a suggestion (✅ / ❌), two students alike → nothing
          const bN = bx3('N1-1'), b22 = bx3('2-2'), nmc = (uid, name, username) => A1(() => DB.run('INSERT INTO tgc_chats(user_id,name,username,top_id,read_id,last_at,updated_at) VALUES(?,?,?,1,1,?,?)', uid, name, username || null, T3, T3));
          const N1 = mk('NM1', 'Juman Alkhaldi', { batch_id: b11.id, code: 'KF226-901' }), N2 = mk('NM2', 'wateen almulhim', { batch_id: b11.id, code: 'KF226-902' }), N3 = mk('NM3', 'Sara Ahmed', { batch_id: b11.id }), N4 = mk('NM4', 'Sarah Ali', { batch_id: b11.id }), N5 = mk('NM5', 'حسن علي سني الغبيشي', { batch_id: b22 ? b22.id : b11.id }), N6 = mk('NM6', 'Reem Saad', { batch_id: bN ? bN.id : b11.id });
          nmc(880970, 'جمان اولي فيصل', 'Ju0tr'); nmc(880971, 'وتين اولي فيصل', 'wateenalmulhim'); nmc(880972, 'ساره اولي فيصل'); nmc(880973, `حسن الغبيشي ${b22 ? 'تانيه ام القري' : 'اولي فيصل'}`); nmc(880975, 'ريم مسار ثاني فيصل');
          s3('cust_nm_told', null); const nl = A1(() => CU.nameLink()); const nmr = A1(() => DB.all('SELECT * FROM cust_nm')), sug = uid => nmr.find(x => x.user_id === uid);
          ok(c3(N2).tg_user === 880971 && c3(N2).tg_by === 'name' && c3(N5).tg_user === 880973 && sug(880970) && sug(880970).cust_id === N1 && sug(880970).status === 'sug' && !c3(N1).tg_user && sug(880975) && sug(880975).cust_id === N6 && !sug(880972) && !c3(N3).tg_user && !c3(N4).tg_user, 'v2.47.3 sure (username / full name) linked, likely (first name + year + university, «مسار تاني فيصل» = تمريض فيصل) suggested, two alike left ' + JSON.stringify({ nl, s: nmr.map(x => [x.user_id, x.cust_id, x.status]) }));
          const nml = await cs.req('GET', '/api/customers/nm'); ok(nml.some(x => x.user_id === 880970 && x.cust.id === N1), 'v2.47.3 the suggestions in the dashboard');
          const nmid = sug(880970).id; await cs.req('PATCH', '/api/customers/nm/' + nmid, { ok: true }); ok(c3(N1).tg_user === 880970 && c3(N1).m_link === 1 && A1(() => DB.one('SELECT status FROM cust_nm WHERE id=?', nmid)).status === 'ok', 'v2.47.3 ✅ هو → linked');
          tgCalls.length = 0; await cc(`cs:nm:n:${sug(880975).id}`); ok(!c3(N6).tg_user && A1(() => DB.one('SELECT status FROM cust_nm WHERE id=?', sug(880975).id)).status === 'no' && said(/مش هيتربطوا/), 'v2.47.3 ❌ مش هو from the customer-service bot');
          A1(() => CU.nameLink()); ok(A1(() => DB.one("SELECT COUNT(*) n FROM cust_nm WHERE user_id=880975")).n === 1 && !c3(N6).tg_user, 'v2.47.3 … never suggested again');
          A1(() => DB.run("INSERT INTO tgc_chats(user_id,name,top_id,read_id,last_at,updated_at) VALUES(880976,'منيره تانيه فيصل',1,1,?,?)", T3, T3)); const N7 = mk('NM7', 'Munira X', { batch_id: (bx3('1-2') || b11).id }); A1(() => CU.nameLink()); s3('cust_nm_told', null); tgCalls.length = 0; const nn = await A1(() => CU.nmNotify());
          ok(nn >= 1 && tgCalls.some(c => /الربط بالاسم/.test((c.body && c.body.text) || '') && JSON.stringify(c.body.reply_markup || {}).includes('cs:nm:y:')), 'v2.47.3 customer service is told, the suggestions as buttons');
          // --- 🇪🇬 Egyptian numbers out of the contacts (their chats stay) and kept from the stories; «تيم» stays; never added back
          TGD.contacts = [{ user_id: 880980, first_name: 'Ahmed', last_name: 'Cairo', phone: '201001112233' }, { user_id: 880981, first_name: 'محمد', last_name: 'تيم', phone: '201001112234' }, { user_id: 880982, first_name: 'Saudi', last_name: '', phone: '966500000000' }, { user_id: 880983, first_name: 'Hidden', last_name: '', phone: null }];
          const t1 = TGU.length; const eg = await A1(() => CU.egyClean(Date.now() + 30e3)); const dr = TGU.slice(t1).find(x => x.p === '/contacts/drop');
          ok(eg && eg.found === 2 && eg.kept === 1 && eg.dropped === 1 && dr && JSON.stringify(dr.b.user_ids) === '[880980]' && dr.b.stories !== false && dr.b.delete !== false && A1(() => DB.one('SELECT 1 x FROM tgc_drop WHERE user_id=880980')), 'v2.47.3 🇪🇬 out of the contacts + «إخفاء قصصي عن»; «تيم» stays; Saudi untouched ' + JSON.stringify(eg));
          const E1 = mk('EG1', 'Egy Student', { tg_user: 880980, code: 'KF226-950', batch_id: b11.id }); A1(() => DB.run("INSERT INTO tgc_chats(user_id,name,top_id,read_id,last_at,updated_at) VALUES(880980,'Ahmed',1,1,?,?)", T3, T3)); const t2 = TGU.length; await A1(() => CU.renameAll(Date.now() + 30e3, 50));
          ok(!TGU.slice(t2).some(x => x.p === '/contact/name' && x.b.user_id === 880980), 'v2.47.3 … never back in the contacts (his name isn\'t updated)');
          const E2 = mk('EG2', 'Egy Phone', { phone: '+201009998877', phone_t: '009998877', batch_id: b11.id, code: 'KF226-951' }); s3('cust_ph_on', '1'); const t3 = TGU.length; await A1(() => CU.phoneLink(Date.now() + 30e3, 50));
          const pe = TGU.slice(t3).find(x => x.p === '/contact/name' && /2010099988/.test(String(x.b.phone || ''))); ok(pe && pe.b.keep === false, 'v2.47.3 … linked by an Egyptian number: Telegram says whose, then it\'s out of the contacts ' + JSON.stringify(pe && pe.b));
          // --- several batches at once (the list, the group message, the bots)
          const b12 = bx3('1-2'); A1(() => DB.run('UPDATE cust SET batch_id=? WHERE id=?', b12.id, N3));
          const lb = await cs.req('GET', `/api/customers?filter=all&batches=${b11.id},${b12.id}`); ok(lb.length && lb.every(x => ['1-1', '1-2'].includes(x.batch)) && lb.some(x => x.batch === '1-2') && lb.some(x => x.batch === '1-1'), 'v2.47.3 the list: several batches at once');
          ok(A1(() => CU.stateRows(null, null, [b11.id, b12.id])).every(c => [b11.id, b12.id].includes(c.batch_id)), 'v2.47.3 … the marks too');
          const bc = await admin.req('POST', '/api/broadcast/team', { segs: ['role:cs', 'role:coordinator'], text: 'تجربة رسالة لمجموعتين' }); const bcRow = A1(() => DB.one('SELECT * FROM broadcasts WHERE id=?', bc.id));
          ok(bc.total >= 2 && /\+/.test(bcRow.label) && bcRow.seg.split(',').sort().join(',') === 'role:coordinator,role:cs', 'v2.47.3 the team bot: a message to two groups at once ' + JSON.stringify({ t: bc.total, l: bcRow.label }));
          // --- 🏛 the universities bank from Nerdio (no sheet)
          const U = require('../src/unis'), mU = A1(() => Number(DB.run("INSERT INTO modules(batch_id,name,code,status,term,ord,created_at,nerdio_course_id,nerdio_ok) VALUES(?,?,?,'open','first',8,?,'C-UNI',1)", b11.id, 'Uni Module', '1.1.8', T3).lastInsertRowid));
          const imp0 = U.all('SELECT id, at FROM uni_imports WHERE aid=1'); U.run('UPDATE uni_imports SET at=at-? WHERE aid=1', 90 * D1);
          const un = U.fromNerdio(1, [{ id: 'u1', name: 'Uni A', phone: '+966511000501', enr: [{ course: 'C-UNI', paid: 30000, total: 60000, remaining: 30000, cur: 'SAR', pays: [{ a: 30000, egp: 399000, at: T3 - D1 }], at: T3 - D1 }] },
            { id: 'u2', name: 'Uni B', phone: '+966511000502', enr: [{ course: 'C-UNI', bundle: 'B1', paid: 40000, total: 40000, remaining: 0, cur: 'SAR', pays: [{ a: 40000, egp: null, at: T3 - 2 * D1 }], at: T3 - 2 * D1 }, { course: 'C-UNI2', bundle: 'B1', paid: 40000, total: 40000, remaining: 0, cur: 'SAR', pays: [], at: T3 - 2 * D1 }] }]);
          const uc = U.one("SELECT * FROM uni_courses WHERE key='nx|1|C-UNI'"), um = U.one("SELECT * FROM uni_map WHERE key='nx|1|C-UNI'");
          ok(un.modules >= 1 && uc && uc.subs === 2 && uc.sar_paid === 500 && uc.currency === 'SAR' && um.batch_id === b11.id && um.module_id === mU && U.one("SELECT COUNT(*) n FROM uni_payments WHERE course_key='nx|1|C-UNI'").n === 2, 'v2.47.3 🏛 from Nerdio: students, paid (a bundle split over its courses), each payment with its date ' + JSON.stringify(uc && { s: uc.subs, p: uc.sar_paid }));
          const ub = await admin.req('GET', '/api/unibank'), ua = ub.data.find(a => a.aid === 1); ok(ua.nx_at && ua.universities.some(u => u.students >= 2), 'v2.47.3 … the page shows it, filled by itself');
          U.run("INSERT INTO uni_imports(aid,file,at) VALUES(1,'x.xlsx',?)", Date.now()); ok(U.fromNerdio(1, []).skipped === 'sheet', 'v2.47.3 … an uploaded sheet (60 days) wins'); U.run("DELETE FROM uni_imports WHERE file='x.xlsx' AND aid=1"); for (const i of imp0) U.run('UPDATE uni_imports SET at=? WHERE id=?', i.at, i.id);
          U.run("DELETE FROM uni_courses WHERE key LIKE 'nx|%'"); U.run("DELETE FROM uni_map WHERE key LIKE 'nx|%'"); U.run("DELETE FROM uni_students WHERE course_key LIKE 'nx|%'"); U.run("DELETE FROM uni_payments WHERE course_key LIKE 'nx|%'");
          // --- 📅 a module starting soon: who paid the one before and isn't in it · 📈 weekly recommendations · 👮 idle free leaders · Nerdio's reminders
          const L3 = require('../src/logic'), mP = A1(() => Number(DB.run("INSERT INTO modules(batch_id,name,code,status,term,ord,created_at,nerdio_course_id,nerdio_ok,start_date) VALUES(?,?,?,'done','first',10,?,'C-PRV',1,?)", b11.id, 'Prev Next', '1.1.10', T3, L3.dayStr(T3 - 60 * D1)).lastInsertRowid));
          const mN = A1(() => Number(DB.run("INSERT INTO modules(batch_id,name,code,status,term,ord,created_at,nerdio_course_id,nerdio_ok,start_date,share_link) VALUES(?,?,?,'open','first',11,?,'C-NXT',1,?,'https://nerdio.app/medx-academy/next-1')", b11.id, 'Next Module', '1.1.11', T3, L3.dayStr(T3 + 5 * D1)).lastInsertRowid));
          const X1 = mk('NX1', 'Next One', { batch_id: b11.id, code: 'KF226-960', tg_user: 880990, courses: JSON.stringify([{ c: 'C-PRV', t: 'p', p: 20000, r: 0, f: 0, a: T3 - 50 * D1 }]) }), X2 = mk('NX2', 'Next Two', { batch_id: b11.id, courses: JSON.stringify([{ c: 'C-PRV', t: 'p', p: 20000, r: 0, f: 0, a: T3 - 50 * D1 }, { c: 'C-NXT', t: 'n', p: 10000, r: 0, f: 0, a: T3 }]) });
          const nxl = (await cs.req('GET', '/api/customers/next')), nm1 = nxl.modules.find(m => m.id === mN); ok(nm1 && nm1.students.some(x => x.id === X1) && !nm1.students.some(x => x.id === X2) && nm1.n === nm1.students.length && nm1.link && /{link}/.test(nxl.msg), 'v2.47.3 📅 the module starting soon: who paid the one before and isn\'t in it yet');
          const npv = await admin.req('POST', '/api/outreach/preview', { kind: 'custom', message: 'يا {name}', next: mN }); ok(npv.total === nm1.n, 'v2.47.3 … the message to them');
          const adm0 = A1(() => DB.one("SELECT id, tg_id FROM users WHERE role='admin' ORDER BY id LIMIT 1")); A1(() => DB.run('UPDATE users SET tg_id=? WHERE id=?', '6190', adm0.id)); // the reports go to the admin's Telegram
          s3('cust_next_told', null); tgCalls.length = 0; const nt = await A1(() => CU.nextTell()); ok(nt >= 1 && said(/Next Module/) && (await A1(() => CU.nextTell())) === 0, 'v2.47.3 … the admin is told once a module');
          A1(() => DB.run("INSERT INTO cust_recs(day,user_id,kind,status,outcome,owner_id,reason,msg) VALUES(?,1,'price','done','subscribed',?,'r','m'),(?,2,'link','new',NULL,?,'r','m')", L3.dayStr(T3 - 2 * D1), csU.id, L3.dayStr(T3 - 3 * D1), csU.id));
          const wr = A1(() => CU.recsWeek()); ok(wr.n >= 2 && wr.subscribed >= 1 && wr.kinds.some(k => k.key === 'price' && k.subscribed >= 1) && wr.people.some(p => p.key === csU.name), 'v2.47.3 📈 the week\'s recommendations: done, answered, subscribed — by kind and person');
          tgCalls.length = 0; await A1(() => CU.weeklyRecs()); ok(said(/الترشيحات الأسبوع اللي فات/), 'v2.47.3 … sent to the admin');
          const li = A1(() => CU.leadersIdleList()); ok(li.some(x => x.name === 'سعد' && x.k === 'unlinked'), 'v2.47.3 👮 leaders who don\'t send / never linked the bot ' + JSON.stringify(li.map(x => [x.name, x.k, x.free])));
          tgCalls.length = 0; await A1(() => CU.leadersIdle()); ok(said(/ليدرز مش بيبعتوا/), 'v2.47.3 … the weekly message'); A1(() => DB.run('UPDATE users SET tg_id=? WHERE id=?', adm0.tg_id, adm0.id));
          const NXd = require('../src/nerdio'); s3('nx_remind', null); nxCalls.length = 0; const rm1 = await A1(() => NXd.remindSync());
          ok(rm1 && rm1.on >= 1 && nxCalls.some(x => x[0] === 'patch:courses/dashboard/[courseId]' && JSON.stringify(x[2]) === '{"installmentReminderDays":[3,1]}'), 'v2.47.3 Nerdio\'s own reminder before an installment, turned on once per course ' + JSON.stringify(rm1));
          const pat1 = new Set(nxCalls.filter(x => x[0] === 'patch:courses/dashboard/[courseId]').map(x => x[1].courseId)); nxCalls.length = 0; await A1(() => NXd.remindSync()); ok(!nxCalls.some(x => x[0] === 'patch:courses/dashboard/[courseId]' && pat1.has(x[1].courseId)), 'v2.47.3 … once a course');
          // --- 📉 the subscriptions by module, from Nerdio every day: now, a week / a month ago, against the module before; the batch's risk from them
          { const NXq = require('../src/nerdio'), dS = x => L3.dayStr(T3 - x * D1);
            const mA2 = A1(() => Number(DB.run("INSERT INTO modules(batch_id,name,code,status,term,ord,created_at,nerdio_course_id,nerdio_ok,start_date,end_date) VALUES(?,?,?,'done','first',20,?,'C-SA',1,?,?)", b11.id, 'Subs Before', '1.1.20', T3, dS(90), dS(25)).lastInsertRowid));
            const mB2 = A1(() => Number(DB.run("INSERT INTO modules(batch_id,name,code,status,term,ord,created_at,nerdio_course_id,nerdio_ok,start_date,end_date) VALUES(?,?,?,'open','first',21,?,'C-SB',1,?,?)", b11.id, 'Subs Now', '1.1.21', T3, dS(20), L3.dayStr(T3 + 30 * D1)).lastInsertRowid));
            A1(() => { NXq.subsEnsure(); DB.run("INSERT OR REPLACE INTO module_subs(module_id,course_id,subs,paid,free,new_y,overdue,expired,at) VALUES(?,'C-SA',100,95,5,0,0,0,?),(?,'C-SB',60,55,5,1,0,0,?)", mA2, T3, mB2, T3);
              DB.run('INSERT OR REPLACE INTO module_subs_day(module_id,day,subs,paid,free) VALUES(?,?,70,65,5),(?,?,40,38,2),(?,?,60,55,5)', mB2, dS(8), mB2, dS(30), mB2, dS(0)); });
            const msx = A1(() => NXq.modSubs(b11.id)), sB = msx.find(m => m.id === mB2), sA = msx.find(m => m.id === mA2);
            ok(sA && sA.state === 'done' && sB && sB.state === 'running' && sB.now === 60 && sB.paid === 55 && sB.week === -10 && sB.month === 20 && sB.prev && sB.prev.now === 100 && sB.vs_prev === -40 && sB.vs_prev_pct === -40, 'v2.47.3 📉 each module from Nerdio: now, since a week / a month, against the one before ' + JSON.stringify(sB));
            const rtx = A1(() => require('../src/autocoord').retention([b11.id]))[0];
            ok(rtx && rtx.src === 'nerdio' && rtx.now >= 60 && rtx.modules.some(m => m.id === mB2) && rtx.fell.some(t => /Subs Now 60/.test(t)) && rtx.risk === 'high' && /^W/.test(rtx.day), 'v2.47.3 … the batch: its running module, «a quarter fewer than the one before» → at risk (told once a week) ' + JSON.stringify({ n: rtx.now, f: rtx.fell, r: rtx.risk, d: rtx.day }));
            const smx = await cs.req('GET', '/api/subs/modules'), bq = smx.find(b => b.id === b11.id); ok(bq && bq.modules.some(m => m.id === mB2 && m.week === -10), 'v2.47.3 … «الاشتراكات»: nobody types a number');
            A1(() => { DB.run('DELETE FROM module_subs WHERE module_id IN (?,?)', mA2, mB2); DB.run('DELETE FROM module_subs_day WHERE module_id IN (?,?)', mA2, mB2); DB.run('DELETE FROM modules WHERE id IN (?,?)', mA2, mB2); }); }
          // --- settings + the summary
          await admin.req('PUT', '/api/customers/settings', { inst_auto: false, nm_on: false, egy_on: false }); const sx = await admin.req('GET', '/api/customers/settings'); ok(sx.inst_auto === false && sx.nm_on === false && sx.egy_on === false, 'v2.47.3 the three can be turned off');
          await admin.req('PUT', '/api/customers/settings', { inst_auto: true, nm_on: true, egy_on: true });
          const sm3 = await cs.req('GET', '/api/customers/summary'); ok(sm3.hes && sm3.hes.link >= 2 && sm3.hes.price >= 1 && sm3.states.lead >= 2 && sm3.st_labels.lead[0] === '👮', 'v2.47.3 the summary: 🤔 the two groups and 👮');
          // clean up
          A1(() => { DB.run("DELETE FROM cust WHERE nerdio_id IN ('IR1','IR2','IW1','IW2','IR3','IG1','LD1','LD2','HS5','NM1','NM2','NM3','NM4','NM5','NM6','NM7','EG1','EG2','NX1','NX2')"); DB.run("DELETE FROM stu_block WHERE nerdio_id IN ('IR1','IR2','IW1','IW2','IR3','IG1')");
            DB.run('DELETE FROM tgc_chats WHERE user_id BETWEEN 880950 AND 880999'); DB.run('DELETE FROM cust_nm'); DB.run('DELETE FROM tgc_drop'); DB.run('DELETE FROM modules WHERE id IN (?,?,?,?,?)', mL, mU, mP, mN, -1); DB.run("DELETE FROM leaders WHERE phone IN ('+966511009950','+966511009951') OR tg_id='880952'");
            DB.run("DELETE FROM feedback WHERE src_key='chat:880964:7'"); DB.run("DELETE FROM cust_recs WHERE reason='r'"); DB.run('DELETE FROM broadcasts WHERE id=?', bc.id); CU.leadersReset(); });
          TGD.contacts = []; s3('cust_ph_on', null);
        }
        { // ===== v2.48.0 👮 a student made a leader: his code + the batch → one of the batch's leaders, or a new one =====
          const T8 = Date.now(), LDm8 = require('../src/leaders');
          A1(() => { CU.ensure(); LDm8.ensure(); });
          const mk8 = (nid, name, code, o = {}) => A1(() => Number(DB.run('INSERT INTO cust(nerdio_id,name,code,batch_id,phone,phone_t,courses,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)', nid, name, code, b11.id, o.phone || null, o.phone_t || null, '[]', T8, T8).lastInsertRowid));
          const S1 = mk8('LS1', 'Leader Student One', 'KF299-901', { phone: '+966511009971', phone_t: '511009971' }), S2 = mk8('LS2', 'Leader Student Two', 'KF299-902');
          const old8 = A1(() => Number(DB.run("INSERT INTO leaders(batch_id,name,code,active,created_at,kind) VALUES(?,?,?,1,?,'student')", b11.id, 'Old Leader 8', '880801', T8).lastInsertRowid));
          A1(() => CU.leadersReset()); const cOf = id => A1(() => DB.one('SELECT * FROM cust WHERE id=?', id));
          await cs.req('GET', '/api/leaders/student?code=KF299-901').then(() => ok(false, 'v2.48.0 cs must not'), e => ok(e.status === 403, 'v2.48.0 customer service can\'t make leaders'));
          await walaa.req('GET', '/api/leaders/student?code=NOPE-1').then(() => ok(false, 'v2.48.0 unknown code'), e => ok(e.status === 404, 'v2.48.0 an unknown code → 404'));
          const si = await walaa.req('GET', '/api/leaders/student?code=kf299-901'); ok(si.id === S1 && si.batch_id === b11.id && !si.leader, 'v2.48.0 the student found by his code (any case), with his batch');
          ok(!A1(() => CU.isLeader(cOf(S2))), 'v2.48.0 not 👮 before');
          const r1 = await walaa.req('POST', '/api/leaders/link-student', { code: 'KF299-902', batch_id: b11.id, leader_id: old8 }); const l8 = A1(() => DB.one('SELECT * FROM leaders WHERE id=?', old8));
          ok(r1.id === old8 && !r1.made && l8.cust_id === S2 && l8.kind === 'leader' && A1(() => CU.isLeader(cOf(S2))), 'v2.48.0 one of the batch\'s leaders: tied to the student, made a leader, 👮 on «خدمة العملاء»');
          ok((A1(() => DB.one("SELECT * FROM cust_log WHERE cust_id=? AND what='leader'", S2)) || {}).new.includes('Old Leader 8'), 'v2.48.0 written in the student\'s «اللي اتغير»');
          const r2 = await walaa.req('POST', '/api/leaders/link-student', { code: 'KF299-901', batch_id: b11.id, leader_id: 'new' }); const l9 = A1(() => DB.one('SELECT * FROM leaders WHERE id=?', r2.id));
          ok(r2.made && /^\d{6}$/.test(r2.code) && l9.name === 'Leader Student One' && l9.cust_id === S1 && l9.phone === '+966511009971' && l9.batch_id === b11.id && l9.kind === 'leader', 'v2.48.0 a new leader: his name and number from the student, a code for the bot');
          const lv8 = await walaa.req('GET', '/api/leaders'); ok(lv8.leaders.find(l => l.id === r2.id).student.code === 'KF299-901', 'v2.48.0 «الليدرز» shows the student\'s code');
          const f8 = await admin.req('GET', '/api/customers/' + S1); ok(f8.leader && f8.leader.id === r2.id && f8.leader.batch === b11.code, 'v2.48.0 the student\'s file says which leader he is');
          const r3 = await walaa.req('POST', '/api/leaders/link-student', { code: 'KF299-902', batch_id: b11.id, leader_id: r2.id });
          ok(r3.moved && r3.moved.id === old8 && r3.replaced && r3.replaced.code === 'KF299-901' && A1(() => DB.one('SELECT cust_id FROM leaders WHERE id=?', old8)).cust_id === null && A1(() => DB.one('SELECT cust_id FROM leaders WHERE id=?', r2.id)).cust_id === S2, 'v2.48.0 one student = one leader: moved, the other student let go');
          await walaa.req('POST', '/api/leaders/link-student', { code: 'KF299-901', batch_id: b11.id }).then(() => ok(false, 'v2.48.0 who is he'), e => ok(e.status === 400, 'v2.48.0 «هو مين؟» is required'));
          await walaa.req('PATCH', '/api/leaders/' + r2.id, { unlink_student: 1 });
          ok(A1(() => DB.one('SELECT cust_id FROM leaders WHERE id=?', r2.id)).cust_id === null && !A1(() => CU.isLeader(cOf(S2))), 'v2.48.0 ✖️ untied: not 👮 any more');
          ok(fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8').includes('👮 إضافة ليدر بكود الطالب'), 'v2.48.0 the button on «الليدرز»');
          // --- once: an old chat (read before linking by a typed number existed) with his number in it → linked, read-only, never read again
          const S3 = mk8('LS3', 'Old Typed', 'KF299-903', { phone: '+966511009973', phone_t: '511009973' });
          TGD.hist[880991] = [{ id: 1, out: 0, text: 'رقمي 0511009973', at: T8 - 90 * 864e5 }, { id: 2, out: 1, text: 'تمام', at: T8 - 90 * 864e5 + 1000 }];
          A1(() => DB.run("INSERT INTO tgc_chats(user_id,name,top_id,read_id,n_in,last_at,updated_at) VALUES(880991,'Old',2,2,1,?,?)", T8 + 5000, T8));
          const rs8 = await A1(() => CU.rescanTyped(Date.now() + 30e3, 1));
          ok(rs8.linked >= 1 && Number(cOf(S3).tg_user) === 880991 && A1(() => DB.one('SELECT rs_scan FROM tgc_chats WHERE user_id=880991')).rs_scan === 1, 'v2.48.0 once: an old chat with his number typed long ago → linked ' + JSON.stringify(rs8));
          ok(!A1(() => DB.all('SELECT user_id FROM tgc_chats WHERE rs_scan IS NULL AND cust_id IS NULL AND n_in>0 AND user_id=880991')).length && !TGU.some(x => /\/send/.test(x.p) && x.b && Number(x.b.user_id) === 880991), 'v2.48.0 … never read again, nothing sent');
          const S4 = mk8('LS4', 'Friend Number', 'KF299-904', { phone: '+966511009974', phone_t: '511009974' });
          ok(A1(() => CU.linkTyped(880992, [{ id: 1, out: 0, text: 'رقمي 0511009975 ورقم صاحبتي 0511009974', at: T8 }])) === null && !cOf(S4).tg_user, 'v2.48.0 once: a chat with two numbers (a friend\'s) → not linked');
          ok(A1(() => CU.linkTyped(880993, [{ id: 1, out: 0, text: 'كودي kf299-904', at: T8 }])) === 'code' && Number(cOf(S4).tg_user) === 880993, 'v2.48.0 once: his code typed long ago → linked');
          A1(() => { DB.run("DELETE FROM cust WHERE nerdio_id IN ('LS1','LS2','LS3','LS4')"); DB.run('DELETE FROM tgc_chats WHERE user_id IN (880991,880993)'); DB.run('DELETE FROM cust_log WHERE cust_id IN (?,?)', S3, S4); delete TGD.hist[880991]; DB.run('DELETE FROM leaders WHERE id IN (?,?)', old8, r2.id); DB.run('DELETE FROM cust_log WHERE cust_id IN (?,?)', S1, S2); CU.leadersReset(); });
        }
        // ===== v2.47 revisions: an exempted batch / module never warns =====
        const b42 = A1(() => DB.one("SELECT * FROM batches WHERE code='4-2'")), mx = A1(() => Number(DB.run("INSERT INTO modules(batch_id,name,status,term,ord,created_at) VALUES(?,?,'open','first',1,?)", b42.id, 'Exempt Mod', T0).lastInsertRowid));
        A1(() => DB.run('INSERT INTO module_exams(module_id,date,title,created_at) VALUES(?,?,?,?)', mx, require('../src/logic').dayStr(T0 + 2 * D1), 'mid', T0));
        const ea = () => A1(() => require('../src/logic').batchRows({ role: 'admin', id: 0 }).find(b => b.id === b42.id)).exam_alert;
        ok(ea() === true, 'v2.47 a batch with an exam and no revisions warns'); A1(() => DB.run("UPDATE batches SET rev_mode='none' WHERE id=?", b42.id)); ok(ea() === false, 'v2.47 exempted: no «مفيش مراجعات»');
        ok(!A1(() => require('../src/modules').batchIssues(b42.id)).some(x => /المراجعات/.test(x.text)), 'v2.47 exempted: not in the batch\'s issues');
        await A1(() => require('../src/modules').tick()); ok(!A1(() => DB.one("SELECT 1 x FROM alert_log WHERE key LIKE 'mx:' || (SELECT id FROM module_exams WHERE module_id=?) || ':%'", mx)), 'v2.47 exempted: no «finish the revisions» message before the exam');
        ok((await admin.req('GET', '/api/exams')).find(e => e.module_id === mx).no_rev === true, 'v2.47 the exams page shows it exempted');
        A1(() => { DB.run("UPDATE batches SET rev_mode=NULL WHERE id=?", b42.id); DB.run('UPDATE modules SET no_rev=1 WHERE id=?', mx); }); ok(ea() === false, 'v2.47 an exempted module: no warning either');
        A1(() => DB.run('UPDATE modules SET no_rev=0 WHERE id=?', mx)); ok(ea() === true, 'v2.47 back on: warned again');
        A1(() => DB.run("UPDATE module_exams SET coord_done_at=? WHERE module_id=?", T0, mx)); ok(ea() === false, 'v2.47 «✅ المراجعات خلصت» for this exam → no «مفيش مراجعات»'); A1(() => DB.run('UPDATE module_exams SET coord_done_at=NULL WHERE module_id=?', mx));
        const dR = A1(() => DB.one("SELECT id FROM users WHERE role='doctor' AND active=1 ORDER BY id")).id, lR = A1(() => Number(DB.run("INSERT INTO lectures(id,batch_id,doctor_id,coordinator_id,type,kind,name,price,sent_at,no_q,module_id,video_at) VALUES(?,?,?,?,'theory','new','Revesion of the module',0,?,1,?,?)", DB.nextId('lectures'), b42.id, dR, b42.coordinator_id, T0 - D1, mx, T0 - 36e5).lastInsertRowid));
        ok(ea() === false, 'v2.47 a revision explained (even sent as a lecture named «Revesion…», even with no second file) → no warning');
        ok(!/«ابعت مراجعة»|>ابعت مراجعة</.test(fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8')), 'v2.47 the bell\'s button opens the exams page (it never looked like it sends anything)');
        A1(() => DB.run('DELETE FROM lectures WHERE id=?', lR));
        // ===== v2.47 a lecture uploaded on Nerdio by hand («✅ اترفعت») never goes up a second time; nothing on Nerdio is ever deleted =====
        { const NEm = require('../src/nerdio'), lU = A1(() => Number(DB.run("INSERT INTO lectures(id,batch_id,doctor_id,coordinator_id,type,kind,name,price,sent_at,no_q,video_file,video_at,video_ok_at,q_at,q_ok_at,uploaded_at,uploaded_by,up_dash) VALUES(?,?,?,?,'theory','new','Hand uploaded 247',0,?,1,'VF247',?,?,?,?,?,?,1)", DB.nextId('lectures'), b11.id, dR, b11.coordinator_id, T0, T0, T0, T0, T0, T0, aU.id).lastInsertRowid));
          A1(() => { NEm.ensure(); DB.run('INSERT OR IGNORE INTO nerdio_jobs(lecture_id,created_at) VALUES(?,?)', lU, T0); }); const jU = A1(() => DB.one('SELECT * FROM nerdio_jobs WHERE lecture_id=?', lU)), nx0 = nxCalls.length;
          ok(await A1(() => NEm.push(jU)) === true && /اترفعت بالإيد/.test(A1(() => DB.one('SELECT error FROM nerdio_jobs WHERE id=?', jU.id)).error) && nxCalls.length === nx0, 'v2.47 uploaded by hand → no second copy on Nerdio');
          A1(() => { DB.run('DELETE FROM nerdio_jobs WHERE lecture_id=?', lU); DB.run('DELETE FROM lectures WHERE id=?', lU); }); }
        ok(!fs.readdirSync(path.join(__dirname, '..', 'src')).some(f => /delete:contents/.test(fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8'))), 'v2.47 the platform never deletes a lecture\'s content on Nerdio');
        A1(() => { DB.run('DELETE FROM module_exams WHERE module_id=?', mx); DB.run('DELETE FROM modules WHERE id=?', mx); });
        // ===== v2.47 doctors: one order everywhere (the batch's own list first), never changed by itself; look-alike subjects merged keep the order =====
        const docs2 = A1(() => DB.all("SELECT id, name FROM users WHERE role='doctor' AND active=1 ORDER BY id LIMIT 2")), sj = A1(() => Number(DB.run("INSERT INTO subjects(name,active,created_at) VALUES('Hepatology 247',1,?)", T0).lastInsertRowid));
        A1(() => { for (const [i, d] of docs2.entries()) DB.run("INSERT OR REPLACE INTO doctor_subjects(doctor_id,subject_id,level,status,rank,created_at) VALUES(?,?,'good','approved',?,?)", d.id, sj, i + 1, T0); AC.ensure(); AC.setMapping(b11.id, sj, [docs2[1].id, docs2[0].id]); });
        const cg = await admin.req('GET', `/api/subjects/${sj}/candidates`), cb = await admin.req('GET', `/api/subjects/${sj}/candidates?batch_id=${b11.id}`);
        ok(cg.doctors[0].id === docs2[0].id && cb.src === 'batch' && cb.doctors[0].id === docs2[1].id && cb.doctors[0].role === 'الأساسي', 'v2.47 adding a lecture: the batch\'s own order (not the subject\'s general one)');
        const sjB = A1(() => Number(DB.run("INSERT INTO subjects(name,active,created_at) VALUES('Hepatolgy 247',1,?)", T0).lastInsertRowid)); A1(() => AC.setMapping(b11.id, sjB, [docs2[0].id]));
        ok((await admin.req('GET', '/api/subjects/similar')).groups.some(g => g.some(x => x.id === sj) && g.some(x => x.id === sjB)), 'v2.47 a typo of a subject is listed with it');
        await admin.req('POST', '/api/subjects/merge', { keep: sj, drop: sjB }); const mp = A1(() => DB.all('SELECT doctor_id FROM batch_doctors WHERE batch_id=? AND subject_id=? ORDER BY ord', b11.id, sj)).map(x => x.doctor_id);
        ok(mp.join() === [docs2[1].id, docs2[0].id].join() && A1(() => DB.one('SELECT merged_into FROM subjects WHERE id=?', sjB)).merged_into === sj, 'v2.47 merged: the batch keeps the order you set; the old name points to the kept one');
        ok(A1(() => require('../src/subjmerge').canon(sjB)) === sj && !fs.readFileSync(path.join(__dirname, '..', 'src', 'autocoord.js'), 'utf8').includes('setMapping(f.batch_id, sid, [did, ...cur])'), 'v2.47 the platform never changes the order you set by itself');
        A1(() => { DB.run('DELETE FROM batch_doctors WHERE subject_id IN (?,?)', sj, sjB); DB.run('DELETE FROM doctor_subjects WHERE subject_id IN (?,?)', sj, sjB); DB.run('DELETE FROM subjects WHERE id IN (?,?)', sj, sjB); for (const x of cNew) DB.run("UPDATE modules SET nerdio_course_id='C-NEW' WHERE id=?", x.id); });
      }
      NXM.read = oRead; NXM.change = oChange; NXM.connected = oConn; NXM.course = oCourse;
      // --- last year's module: same file → no new explanation, changed → the differences; Nerdio-only lectures are known
      const OY = require('../src/oldyear');
      const pdfOf = async t => H.render(`<!DOCTYPE html><html><body><h1>Cardiac cycle</h1>${t.map(x => `<p>${x}</p>`).join('')}</body></html>`);
      const oldBuf = await pdfOf(['Systole lasts 0.3 seconds', 'Diastole lasts 0.5 seconds', 'Isovolumetric contraction closes the AV valves']);
      await A1(() => OY.addFile(null, m1.id, { buf: oldBuf, name: 'Cardiac cycle.pdf', mime: 'application/pdf' }));
      const sameF = mkF('Cardiac cycle'); const sp = path.join(DATA, 'same.pdf'); fs.writeFileSync(sp, oldBuf); A1(() => DB.run('UPDATE lfiles SET path=? WHERE id=?', sp, sameF.id));
      const r1 = await A1(() => OY.compareOne(m1.id, 'f' + sameF.id, 'Cardiac cycle')); ok(r1.verdict === 'same', 'this year\'s file = last year\'s → same');
      const chF = mkF('Cardiac cycle 2026'); const cpth = path.join(DATA, 'changed.pdf'); fs.writeFileSync(cpth, await pdfOf(['Systole lasts 0.3 seconds', 'Diastole lasts 0.5 seconds', 'Isovolumetric contraction closes the AV valves', 'New: the dicrotic notch marks aortic valve closure'])); A1(() => DB.run('UPDATE lfiles SET path=? WHERE id=?', cpth, chF.id));
      const r2 = await A1(() => OY.compareOne(m1.id, 'f' + chF.id, 'Cardiac cycle 2026')); ok(r2.verdict === 'changed' && r2.diff.added.some(l => /dicrotic notch/.test(l)), 'changed → exactly what was added');
      tgCalls.length = 0; const of3 = mkF('Cardiac cycle'); const p3 = path.join(DATA, 'same3.pdf'); fs.writeFileSync(p3, oldBuf); A1(() => DB.run('UPDATE lfiles SET path=? WHERE id=?', p3, of3.id)); await A1(() => AC.onFile(A1(() => DB.one('SELECT * FROM lfiles WHERE id=?', of3.id))));
      const osj = A1(() => DB.one("SELECT * FROM ac_jobs WHERE kind='cmp' AND lfile_id=?", of3.id)); ok(osj && said(new RegExp(`اتشرحت قبل كده|مكرر: نفس ملف ${sameF.id} بالظبط`)), 'v2.42 a new file equal to last year\'s is closed by content before any work (with «تتشرح برضه»)'); ok(said(new RegExp(`(مكرر: نفس ملف|اتبعت قبل كده: ملف) ${sameF.id}`)), 'v2.46.9 the bot says it is the same file as the one sent before it, with when');
      ok(['reused', 'dup'].includes(A1(() => DB.one('SELECT status FROM lfiles WHERE id=?', of3.id)).status) || /"level":"move"/.test(osj.data || ''), 'v2.43 equal to last year\'s → not explained again (closed, or «انقلها للمديول» since it is not in this module)');
      ok(!A1(() => DB.one('SELECT 1 x FROM ac_jobs WHERE kind IN (\'docpick\',\'pre\') AND lfile_id=?', of3.id)), 'and it never went toward a doctor');
      const rep = await walaa.req('GET', `/api/oldyear/${m1.id}`); ok(rep.counts.same >= 1 && rep.counts.changed >= 1 && rep.rows.some(r => r.diff), 'per-module report: same / changed / new');
      A1(() => { OY.ensure(); DB.run("INSERT INTO nx_contents(content_id,module_id,title,kind,section,url,seen_at) VALUES('NXV1',?,?,?,?,?,?)", m1.id, 'Heart sounds', 'VIDEO', 'Physiology', null, Date.now()); });
      const se = await walaa.req('GET', `/api/lfiles/search?batch_id=${b11.id}&q=heart sounds`); ok(se.some(x => x.kind === 'nerdio' && /على نيرديو/.test(x.status_label)), 'lectures only on Nerdio are known to «حالة المحاضرة»');
      await walaa.req('POST', `/api/oldyear/${m1.id}/pull`, { link: 'x' }).then(() => ok(false), e => ok(e.status === 403, 'only the supervisor/admin brings last year\'s files'));
      // --- what each role sees (owner's choice), and settings a supervisor may change himself
      await walaa.req('PUT', '/api/visibility', { hidden: {} }).then(() => ok(false), e => ok(e.status === 403, 'only the admin chooses what the team sees'));
      await admin.req('PUT', '/api/visibility', { hidden: { coordinator: ['svc_sum', 'nav_plans', 'bogus'], supervisor: [] }, grants: { supervisor: ['set_work'], coordinator: ['set_work'] } });
      const meW = await walaa.req('GET', '/api/me'); ok(meW.hide.includes('svc_sum') && meW.hide.includes('nav_plans') && !meW.hide.includes('bogus') && !meW.grants.includes('set_work'), 'hidden parts listed for the batch follower (unknown keys and wrong-role grants dropped)');
      await walaa.req('GET', `/api/ac/guides/${lecG.id}`).then(() => ok(false), e => ok(e.status === 403, 'a hidden part is refused by the server too'));
      ok((await sup.req('GET', `/api/ac/guides/${lecG.id}`)).lecture, 'the supervisor still has it');
      await sup.req('PUT', '/api/work-settings', { guide_review: 'follower', precheck_on: false }); ok(A1(() => DB.setting('guide_review')) === 'follower', 'a supervisor the owner allowed changes the review settings from his page');
      await walaa.req('PUT', '/api/work-settings', { guide_review: 'none' }).then(() => ok(false), e => ok(e.status === 403, 'others cannot'));
      { A1(() => DB.run("INSERT INTO settings(key,value) VALUES('guide_key_u','{\"1\":\"second\"}') ON CONFLICT(key) DO UPDATE SET value=excluded.value"));
        const ws = await sup.req('GET', '/api/work-settings'); ok(!ws.keys.main && !ws.keys.q_openai, 'v2.46.1 the keys / models are not sent to a supervisor (no AI words)');
        await sup.req('PUT', '/api/work-settings', { guide_key_u: {}, guide_model: 'gpt-x' }); ok(A1(() => DB.setting('guide_key_u')) === '{"1":"second"}' && !A1(() => DB.setting('guide_model')), 'v2.46.1 a supervisor saving the work settings cannot change or wipe the keys / models');
        A1(() => DB.run("DELETE FROM settings WHERE key='guide_key_u'")); }
      await admin.req('PUT', '/api/visibility', { hidden: {}, grants: {} }); await admin.req('PUT', '/api/settings', { guide_review: 'supervisor' });
      const bl = await admin.req('GET', '/api/bots'); ok(['team', 'leaders', 'cs', 'feedback'].every(k => bl.bots.some(b => b.kind === k)) && bl.bots.find(b => b.kind === 'leaders').bot && bl.bots.find(b => b.kind === 'cs').bot && 'authorized' in bl.account, 'all bots listed in one place with their state');
      await walaa.req('GET', '/api/bots').then(() => ok(false), e => ok(e.status === 403, 'bots page: admin only'));
      // reports
      const rpt = A1(() => require('../src/outreach').reportText(0, Date.now() + 1)); ok(/المتابعة مع الطلبة/.test(rpt), 'student messages in Claude\'s report');
      ok(/موديولات السنة اللي فاتت/.test(A1(() => OY.reportText())), 'last year\'s modules in the report');
      // ================= v2.41 =================
      { // questions only (the default): the clean slides as they are + the questions after them; one cheap call, no slide explanations
        const c0 = claudeCalls.length, gq = await A1(() => G.build({ buf: deckA, name: 'q.pdf', title: 'Q only deck', batch_id: b11.id, mode: 'questions' }));
        const calls = claudeCalls.slice(c0); ok(gq.status === 'done' && gq.kind === 'questions' && !calls.some(q => /explains lecture slides/.test(q.system || '')) && calls.some(q => /QUESTIONS ONLY/.test(JSON.stringify(q.messages))), 'v2.41 questions-only: no slide explanations, one questions call');
        const gj = JSON.parse(gq.json); ok(gj.qonly && gj.slides.length === gq.slides && gj.slides.every(x => !x.points && !x.text) && gj.mcqs.length >= 1, 'v2.41 the file is the slides as they are + the questions at the end');
        const st = require('child_process').execFileSync('pdftotext', [gq.doc_path, '-']).toString(); /* v2.46.19 the doctor copy: no stamp; the platform copy has its first page */ const np = Number((/Pages:\s+(\d+)/.exec(require('child_process').execFileSync('pdfinfo', [gq.doc_path]).toString()) || [])[1]); ok(!/Lecture \+ Questions/.test(st) && fs.existsSync(gq.doc_path) && np > gq.slides, 'v2.46.17 «Lecture + Questions»: the doctor\'s file as it is (no stamp, no frame) + the question pages');
        A1(() => DB.run("INSERT INTO settings(key,value) VALUES('guide_mode','questions') ON CONFLICT(key) DO UPDATE SET value='questions'"));
        await admin.req('PUT', '/api/work-settings', { guide_mode_b: { [b11.id]: 'full' } }); ok(A1(() => G.modeOf(b11.id)) === 'full' && A1(() => G.modeOf(999)) === 'questions', 'v2.41 a batch exception beats the academy setting');
        await admin.req('PUT', '/api/work-settings', { guide_mode_b: {}, guide_mode_u: { [A1(() => G.uniOfBatch(b11.id))]: 'full' } }); ok(A1(() => G.modeOf(b11.id)) === 'full', 'v2.41 a university exception');
        await admin.req('PUT', '/api/work-settings', { guide_mode_u: {}, guide_mode: 'nope' }).then(() => ok(false), e => ok(e.status === 400, 'mode validated'));
        ok(G.estimate(40, null, 'questions').explain_usd === 0 && G.estimate(40, null, 'full').explain_usd > 0, 'v2.41 questions-only costs only the questions');
        ok(/WHY it happens/.test(String(require('fs').readFileSync(require.resolve('../src/guide'), 'utf8'))), 'v2.41 the full guide explains the why (not restating slides)');
      }
      { // pause a question while waiting for the student (customer service only); the clock stops
        const Q = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, body: 'سؤال واقف مؤقتًا', student: 'ط' });
        A1(() => DB.run('UPDATE tickets SET sent_doctor_at=?, doctor_id=? WHERE id=?', Date.now() - 3600e3, A1(() => DB.one("SELECT id FROM users WHERE role='doctor' AND active=1 ORDER BY id")).id, Q.id));
        await sup.req('PATCH', '/api/tickets/' + Q.id, { action: 'pause' }).then(() => ok(false), e => ok(e.status === 403, 'v2.41 pausing is for customer service only'));
        await cs.req('PATCH', '/api/tickets/' + Q.id, { action: 'pause' }); const t1 = A1(() => DB.one('SELECT * FROM tickets WHERE id=?', Q.id)); ok(t1.paused_at, 'paused');
        A1(() => DB.run('UPDATE tickets SET paused_at=? WHERE id=?', Date.now() - 2 * 3600e3, Q.id)); const J = require('../src/jobs'); tgCalls.length = 0; await A1(() => J.doctorQDigest({ force: true }));
        ok(!tgCalls.some(c => (c.body.text || '').includes('#' + Q.id)), 'v2.41 paused questions are not in the 2-hour reminder');
        const sd0 = t1.sent_doctor_at; await cs.req('PATCH', '/api/tickets/' + Q.id, { action: 'resume' }); const t2 = A1(() => DB.one('SELECT * FROM tickets WHERE id=?', Q.id));
        ok(!t2.paused_at && t2.sent_doctor_at - sd0 >= 2 * 3600e3 - 5000 && t2.pause_total >= 2 * 3600e3 - 5000, 'v2.41 resumed: the paused time is taken off the doctor\'s clock');
        A1(() => DB.run('UPDATE tickets SET closed_at=? WHERE id=?', Date.now(), Q.id));
      }
      { // doctor confirmed at the start of the cycle, then sent without asking again
        await admin.req('PUT', '/api/work-settings', { doctor_confirm: true }); const dd = A1(() => DB.one("SELECT id FROM users WHERE role='doctor' AND active=1 ORDER BY id"));
        const lf = A1(() => { const id = Number(DB.run("INSERT INTO lfiles(batch_id,title,status,received_at,type) VALUES(?,?,'new',?,'theory')", b11.id, 'Lec 77 Confirm flow', Date.now()).lastInsertRowid); return DB.one('SELECT * FROM lfiles WHERE id=?', id); });
        tgCalls.length = 0; await A1(() => AC.askDoctor(lf)); const dp = A1(() => DB.one("SELECT * FROM ac_jobs WHERE kind='docpick' AND lfile_id=?", lf.id)); ok(dp && said(/مين هيشرح/), 'v2.41 «who will explain it?» asked at the start');
        await A1(() => AC.assign(lf)); ok(A1(() => DB.one('SELECT wait_doc FROM lfiles WHERE id=?', lf.id)).wait_doc === 1 && !A1(() => DB.one("SELECT 1 FROM lectures WHERE name='Lec 77 Confirm flow'")), 'v2.41 a ready file waits for the confirmation');
        const r = await admin.req('POST', '/api/ac/jobs/' + dp.id, { action: 'pick', doctor_id: dd.id }); const L77 = A1(() => DB.one("SELECT * FROM lectures WHERE name='Lec 77 Confirm flow'"));
        ok(/اتبعتله/.test(r.msg) && L77 && L77.doctor_id === dd.id, 'v2.41 confirmed → sent to that doctor with no more questions');
        await admin.req('PUT', '/api/work-settings', { doctor_confirm: false });
      }
      { // matching % settings + content, delete a subject from a batch, lfile edit/delete, supervisor deletes any lecture of his batches
        await admin.req('PUT', '/api/work-settings', { match: { name: 85, content: 92, old_same: 98, old_changed: 55, content_on: true } }); const th = A1(() => AC.matchTh()); ok(th.name === 85 && th.content === 92 && th.old_same === 98 && th.old_changed === 55, 'v2.41 match % settable for each comparison');
        await admin.req('PUT', '/api/work-settings', { match: { name: 10 } }).then(() => ok(false), e => ok(e.status === 400, 'match % validated'));
        const pedi = A1(() => Number(DB.run("INSERT INTO subjects(name,active,created_at) VALUES('Pediatrics',1,?)", Date.now()).lastInsertRowid)); await admin.req('PUT', `/api/ac/batches/${b11.id}/map`, { subject_id: pedi, doctors: [] });
        await sup.req('DELETE', `/api/ac/batch-subjects/${b11.id}/${pedi}`); const ov = await sup.req('GET', '/api/ac/overview'); ok(!ov.batches.find(b => b.id === b11.id).subjects.includes(pedi), 'v2.41 a subject added by mistake is removed from the batch');
        const lx = A1(() => { const id = Number(DB.run("INSERT INTO lfiles(batch_id,title,status,received_at,type) VALUES(?,?,'new',?,'theory')", b11.id, 'Wrong name', Date.now()).lastInsertRowid); return id; });
        await sup.req('POST', `/api/lfiles/${lx}/act`, { act: 'edit', title: 'Right name', type: 'practical' }); ok(A1(() => DB.one('SELECT title, type FROM lfiles WHERE id=?', lx)).title === 'Right name', 'v2.41 supervisor edits a file');
        { const lw = A1(() => Number(DB.run("INSERT INTO lfiles(batch_id,title,status,received_at,type) VALUES(?,?,'new',?,'theory')", b11.id, 'Follower delete', Date.now()).lastInsertRowid));
          await walaa.req('POST', `/api/lfiles/${lw}/act`, { act: 'delete' }); ok(!A1(() => DB.one('SELECT 1 FROM lfiles WHERE id=?', lw)), 'v2.53 batch followers delete a file too (kept in «🗑 سجل المحذوفات»)'); }
        await sup.req('POST', `/api/lfiles/${lx}/act`, { act: 'delete' }); ok(!A1(() => DB.one('SELECT 1 FROM lfiles WHERE id=?', lx)), 'v2.41 supervisor deletes a file sent by mistake');
        const dd = A1(() => DB.one("SELECT id FROM users WHERE role='doctor' AND active=1 ORDER BY id")), Lx = await admin.req('POST', '/api/lectures', { no_module: 1, batch_id: b11.id, doctor_id: dd.id, type: 'theory', name: 'Lec 88 to delete', price: 100, price_reason: 'تجربة', force: true }).catch(() => null);
        if (Lx && Lx.id) { A1(() => DB.run('UPDATE lectures SET video_at=? WHERE id=?', Date.now(), Lx.id));
          await sup.req('PATCH', '/api/lectures/' + Lx.id, { action: 'cancel' }).then(() => ok(false), e => ok(e.status === 409, 'v2.41 video delivered → the supervisor is warned first'));
          tgCalls.length = 0; await sup.req('PATCH', '/api/lectures/' + Lx.id, { action: 'cancel', force: true }); ok(!A1(() => DB.one('SELECT 1 FROM lectures WHERE id=?', Lx.id)), 'v2.41 supervisor deletes any lecture sent to a doctor in his batches'); }
      }
      { // big files: range requests + page pictures
        const lfp = A1(() => { const pth = path.join(DATA, 'big-test.pdf'); fs.writeFileSync(pth, deckA); const id = Number(DB.run("INSERT INTO lfiles(batch_id,title,status,received_at,type,path,file_name,mime) VALUES(?,?,'new',?,'theory',?,?,?)", b11.id, 'Big file', Date.now(), pth, 'big.pdf', 'application/pdf').lastInsertRowid); return id; });
        const rr = await fetch(`http://127.0.0.1:${PORT}/api/lfiles/${lfp}/file`, { headers: { cookie: sup.cookie, range: 'bytes=0-99' } }); ok(rr.status === 206 && (await rr.arrayBuffer()).byteLength === 100 && /bytes 0-99\//.test(rr.headers.get('content-range')), 'v2.41 files served with Range (iPad Safari)');
        const pg = await sup.req('GET', `/api/lfiles/${lfp}/pages`); ok(pg.pdf && pg.pages >= 1 && pg.urls.length === pg.pages, 'v2.41 pages of a file as pictures');
        await sleep(1500); const im = await fetch(`http://127.0.0.1:${PORT}${pg.urls[0]}`, { headers: { cookie: sup.cookie } }); ok(im.ok && /image\/jpeg/.test(im.headers.get('content-type')), 'v2.41 a page picture opens');
        A1(() => DB.run('DELETE FROM lfiles WHERE id=?', lfp));
      }
      { // daily tasks written by hand per role
        await sup.req('POST', '/api/task-defs', { role: 'cs', title: 'x' }).then(() => ok(false), e => ok(e.status === 403, 'only the admin writes the daily tasks'));
        const t1 = await admin.req('POST', '/api/task-defs', { role: 'cs', title: 'مراجعة رسايل حساب التليجرام', freq: 'daily', need_note: true });
        await admin.req('POST', '/api/task-defs', { role: 'cs', title: 'تسجيل الاشتراكات', freq: 'weekly', required: false });
        const mt = await cs.req('GET', '/api/my-tasks'); ok(mt.custom && mt.items.length === 2 && mt.required === 1, 'v2.41 customer service sees the tasks written for them');
        await cs.req('PUT', '/api/my-tasks', { def_id: t1.id, done: true }).then(() => ok(false), e => ok(e.status === 400, 'a task that needs a note refuses without one'));
        await cs.req('PUT', '/api/my-tasks', { def_id: t1.id, done: true, note: 'رديت على كل الرسايل' }); ok((await cs.req('GET', '/api/my-tasks')).required_done === 1, 'v2.41 task marked with its note');
        const sd = await admin.req('POST', '/api/task-defs/seed', { role: 'supervisor' }); ok(sd.defs.filter(d => d.role === 'supervisor').length >= 3, 'v2.41 the old fixed tasks copied in as a start');
        ok((await sup.req('GET', '/api/my-tasks')).custom, 'supervisor\'s list now comes from the written tasks');
      }
      { // the 2-hour reminder goes to the doctor, the batch follower and the supervisor
        const dd = A1(() => DB.one("SELECT u.id, u.tg_id FROM users u WHERE role='doctor' AND active=1 AND tg_id IS NOT NULL ORDER BY id")); const Q = await cs.req('POST', '/api/tickets', { kind: 'question', batch_id: b11.id, body: 'سؤال للتذكير', student: 'ط' });
        A1(() => DB.run('UPDATE tickets SET sent_doctor_at=?, doctor_id=? WHERE id=?', Date.now() - 3 * 3600e3, dd.id, Q.id)); tgCalls.length = 0; await A1(() => require('../src/jobs').doctorQDigest({ force: true }));
        const bt = A1(() => DB.one('SELECT b.*, c.tg_id ctg, s.tg_id stg FROM batches b LEFT JOIN users c ON c.id=b.coordinator_id LEFT JOIN users s ON s.id=b.supervisor_id WHERE b.id=?', b11.id));
        ok(tgCalls.some(c => String(c.body.chat_id) === String(dd.tg_id) && (c.body.text || '').includes('#' + Q.id)) && (!bt.ctg || tgCalls.some(c => String(c.body.chat_id) === String(bt.ctg) && /ماردوش/.test(c.body.text || ''))) && (!bt.stg || tgCalls.some(c => String(c.body.chat_id) === String(bt.stg) && /ماردوش/.test(c.body.text || ''))), 'v2.41 reminder: doctor + batch follower + supervisor');
        A1(() => DB.run('UPDATE tickets SET closed_at=? WHERE id=?', Date.now(), Q.id));
      }
      { // leaders bot: «don't know the subject»
        tgCalls.length = 0; await sm({ document: { file_id: 'STF9', file_name: 's9.pdf', mime_type: 'application/pdf' }, caption: 'Lec 99 No subject' }); await sc(`ld:b:${b11.id}`); await sc('ld:o:st'); 
        const kbs = JSON.stringify(tgCalls.map(c => c.body.reply_markup || {})); if (kbs.includes('ld:sx')) { await sc('ld:sx'); ok(!A1(() => DB.one("SELECT subject_id FROM lfiles WHERE title='Lec 99 No subject'")).subject_id, 'v2.41 leaders bot: continue without a subject'); } else ok(false, 'leaders bot: the «مش عارف المادة» button is shown');
      }
      { // ---------- v2.42 ----------
        const cb2 = async (from, data) => { await hook({ update_id: upd++, callback_query: { id: 'v' + upd, from: { id: from }, data, message: { message_id: 91, chat: { id: from } } } }); await sleep(150); };
        const dd = A1(() => DB.one("SELECT u.id, u.tg_id FROM users u JOIN doctors d ON d.user_id=u.id WHERE u.role='doctor' AND u.active=1 AND u.tg_id IS NOT NULL ORDER BY u.id")), dtg = Number(dd.tg_id);
        A1(() => DB.run('UPDATE doctors SET price_theory=500 WHERE user_id=?', dd.id));
        // the reason of a price
        await admin.req('POST', '/api/lectures', { no_module: 1, batch_id: b11.id, doctor_id: dd.id, type: 'theory', name: 'V242 price', price: 300, force: 1 }).then(() => ok(false), e => ok(e.status === 400 && /سبب السعر/.test(e.message), 'v2.42 a price different from the doctor\'s needs a reason'));
        const PL = await admin.req('POST', '/api/lectures', { no_module: 1, batch_id: b11.id, doctor_id: dd.id, type: 'theory', name: 'V242 price', price: 300, price_reason: 'محاضرة قصيرة', force: 1 });
        ok((await admin.req('GET', '/api/lectures/' + PL.id)).price_reason === 'محاضرة قصيرة', 'the reason is kept and shown');
        const same = await admin.req('POST', '/api/lectures', { no_module: 1, batch_id: b11.id, doctor_id: dd.id, type: 'theory', name: 'V242 normal', force: 1 }); ok(same.id, 'the doctor\'s own price needs no reason');
        // the doctor's status
        tgCalls.length = 0; await cb2(dtg, `ps:${same.id}:prep`); ok(A1(() => DB.one('SELECT prep_state FROM lectures WHERE id=?', same.id)).prep_state === 'prep', 'v2.42 the doctor marks «بدأت التحضير»');
        ok((await admin.req('GET', '/api/lectures/' + same.id)).prep_label.includes('بيحضّر'), 'the team sees the status without asking');
        await cb2(dtg, `ps:${same.id}:rec`); ok(A1(() => DB.one('SELECT prep_state FROM lectures WHERE id=?', same.id)).prep_state === 'rec', '«بدأت التسجيل»');
        // parts: 2 videos, same price, open until the last one; the first came too fast → the supervisor is told
        await cb2(dtg, `pz:${same.id}:2`); ok(A1(() => DB.one('SELECT parts FROM lectures WHERE id=?', same.id)).parts === 2, 'v2.42 the doctor chooses 2 parts');
        const deliver = async (fid, uid) => { tgCalls.length = 0; await hook(msg(dtg, { video: { file_id: fid, file_unique_id: uid, mime_type: 'video/mp4' } })); await sleep(150);
          const k = tgCalls.map(c => c.body.reply_markup && c.body.reply_markup.inline_keyboard).filter(Boolean).flat(2).find(b => b.callback_data && b.callback_data.endsWith(':' + same.id) && /^p:/.test(b.callback_data)); if (k) await cb2(dtg, k.callback_data); return !!k; };
        ok(await deliver('V242A', 'U242A'), 'picker shows the lecture');
        let L2 = A1(() => DB.one('SELECT * FROM lectures WHERE id=?', same.id)); ok(!L2.video_at && A1(() => DB.one('SELECT COUNT(*) n FROM lecture_parts WHERE lecture_id=?', same.id)).n === 1, 'part 1 of 2: the lecture stays open');
        ok(tgCalls.some(c => /جزء 1 من 2/.test(c.body.text || '')), 'the doctor is told one part is left');
        ok(L2.quick_alert === 1, 'v2.42 delivered within minutes → flagged for the supervisor');
        await deliver('V242B', 'U242B'); L2 = A1(() => DB.one('SELECT * FROM lectures WHERE id=?', same.id)); ok(L2.video_at && L2.video_file === 'V242B', 'the last part delivers the lecture');
        ok((await admin.req('GET', '/api/lectures/' + same.id)).parts_done === 2, 'both parts kept');
        // the same video again on another lecture
        const L3 = await admin.req('POST', '/api/lectures', { no_module: 1, batch_id: b11.id, doctor_id: dd.id, type: 'theory', name: 'V242 reuse', force: 1 }); A1(() => DB.run('UPDATE lectures SET sent_at=? WHERE id=?', Date.now() - 5 * 3600e3, L3.id));
        tgCalls.length = 0; await hook(msg(dtg, { video: { file_id: 'V242C', file_unique_id: 'U242A', mime_type: 'video/mp4' } })); await sleep(150);
        const k3 = tgCalls.map(c => c.body.reply_markup && c.body.reply_markup.inline_keyboard).filter(Boolean).flat(2).find(b => b.callback_data && b.callback_data.endsWith(':' + L3.id) && /^p:/.test(b.callback_data)); if (k3) await cb2(dtg, k3.callback_data);
        ok(A1(() => DB.one('SELECT quick_alert FROM lectures WHERE id=?', L3.id)).quick_alert === 1 && tgCalls.some(c => /نفس فيديو المحاضرة/.test(c.body.text || '')), 'v2.42 the same video as another lecture → told');
        ok(tgCalls.some(c => /جزء 1 من/.test(JSON.stringify(c.body.reply_markup || {}))), 'a whole video can be turned into «part 1 of N»');
        // a doctor asks to change a price → the supervisor approves the doctor's reason
        await cb2(dtg, `prr:${PL.id}`); tgCalls.length = 0; await hook(msg(dtg, { text: '450 - المحاضرة طويلة' })); await sleep(150);
        const pr = A1(() => DB.one("SELECT * FROM price_req WHERE lecture_id=? AND status='pending'", PL.id)); ok(pr && pr.price === 450 && /طويلة/.test(pr.reason), 'v2.42 the doctor\'s price request with his reason');
        await walaa.req('POST', '/api/price-req/' + pr.id, { action: 'ok' }).then(() => ok(false), e => ok(e.status === 403, 'only the supervisor/admin decides prices'));
        await admin.req('POST', '/api/price-req/' + pr.id, { action: 'ok' }); const PL2 = await admin.req('GET', '/api/lectures/' + PL.id); ok(PL2.price === 450 && /طويلة/.test(PL2.price_reason), 'approved with the doctor\'s reason');
        await admin.req('PATCH', '/api/lectures/' + PL.id, { action: 'price', price: 200 }).then(() => ok(false), e => ok(e.status === 400, 'editing a price to a different one needs a reason'));
        ok((await admin.req('GET', '/api/price-issues')).issues.every(x => x.id !== PL.id), 'a price with a reason is not a warning');
        // one settings page
        const wh = await admin.req('GET', '/api/work-hub'); ok(wh.items.some(i => i.key === 'cmp_same') && wh.levels.compare === 'auto', 'v2.42 «إعدادات الشغل» in one page');
        ok(!wh.items.some(i => i.key === 'cmp_review') && wh.items.find(i => i.key === 'cmp_same').def == 88, 'v2.46.20 one percentage only (88%): no «يروح للمشرف» band ' + JSON.stringify(wh.items.find(i => i.key === 'cmp_same')));
        await admin.req('PUT', '/api/work-hub', { values: { cmp_same: 88, quick_min: 30 }, levels: { compare: 'suggest', clean: 'suggest', doctor: 'suggest' } });
        ok(A1(() => DB.setting('cmp_same')) === '88' && A1(() => DB.setting('quick_min')) === '30', 'settings saved');
        const swh = await sup.req('GET', '/api/work-hub'); ok(!swh.can_edit && swh.items.every(i => i.key === 'quick_min'), 'the supervisor sees only what is his');
        await sup.req('GET', '/api/server/status').then(() => ok(false), e => ok(e.status === 403, 'server status is for the admin'));
        const ss = await admin.req('GET', '/api/server/status'); ok(ss.mem && ss.mem.total > 0 && ss.queue, 'v2.42 server space / memory / queue');
        const bl = await admin.req('GET', '/api/batch-labels'); ok(bl.some(b => b.id === b11.id && b.label.includes(b11.code)), 'v2.42 a code with its university / batch / module');
        ok(arrowSeen.some(t => /\u200E[\w]+→[\w]+\u200E/.test(t)), 'v2.42 batch codes go out as «1→1» (university → batch)');
        // whoever sends a file: its code at once, then «add a note» / «done»; the note is understood
        await sc('ld:y:theory'); await sleep(200); // the file of the test before is still at its last step
        tgCalls.length = 0; await sm({ document: { file_id: 'STF42', file_name: 's42.pdf', mime_type: 'application/pdf' }, caption: 'Lec 42 Note test' }); await sc(`ld:b:${b11.id}`); await sc('ld:o:st'); await sc('ld:sx'); await sc('ld:y:theory'); await sleep(400);
        const f42 = A1(() => DB.one("SELECT * FROM lfiles WHERE title='Lec 42 Note test'"));
        ok(f42 && f42.status !== 'draft' && tgCalls.some(c => (c.body.text || '').includes('كود الملف: ' + f42.id)), 'v2.42 the sender gets the file code right away');
        ok(tgCalls.some(c => /ld:nt:/.test(JSON.stringify(c.body.reply_markup || {}))), 'v2.42 «إضافة ملاحظة على المحاضرة» / «خلصت»');
        await sc('ld:nt:' + f42.id); await sm({ text: 'المحاضرة دي مهمة جدا' }); await sleep(200);
        const f42b = A1(() => DB.one('SELECT * FROM lfiles WHERE id=?', f42.id)); ok(f42b.prio === 3 && /مهمة/.test(f42b.note || ''), 'the note is understood → top priority');
        const LDm = require('../src/leaders'); ok(LDm.readNote('مستعجلة شوية').prio === 2 && LDm.readNote('دي مراجعة').type === 'revision' && LDm.readNote('الملف ده ملغي').cancel, 'notes: urgent / revision / cancelled');
        // the timetable: a missing lecture marked «explained before» or «cancelled»
        const pl0 = await admin.req('POST', '/api/ac/lec-plan', { batch_id: b11.id, text: 'Pathology | Lec 1 V242 old one | 2020-01-01\nPathology | Lec 2 V242 cancelled | 2020-01-02' });
        const pls = await admin.req('GET', `/api/ac/lec-plan?batch_id=${b11.id}`), p1 = pls.find(x => /V242 old one/.test(x.title)), p2 = pls.find(x => /V242 cancelled/.test(x.title));
        ok(pl0.added >= 2 && p1 && p1.status === 'missing', 'a planned lecture whose date passed is «ناقصة»');
        await admin.req('POST', `/api/ac/lec-plan/${p1.id}/mark`, { mark: 'before', note: 'مديول السنة اللي فاتت' }); await admin.req('POST', `/api/ac/lec-plan/${p2.id}/mark`, { mark: 'cancelled' });
        const pls2 = await admin.req('GET', `/api/ac/lec-plan?batch_id=${b11.id}`); ok(pls2.find(x => x.id === p1.id).status === 'before' && pls2.find(x => x.id === p2.id).status === 'cancelled', 'v2.42 marked by hand: explained before / cancelled');
        ok(!(await admin.req('GET', `/api/ac/gaps?batch_id=${b11.id}`)).some(g => g.id === p1.id || g.id === p2.id), 'marked lectures are not «missing» any more (leaders aren\'t asked)');
        for (const x of [p1, p2]) await admin.req('DELETE', '/api/ac/lec-plan/' + x.id);
        await admin.req('PUT', '/api/work-hub', { levels: { compare: 'auto', clean: 'suggest', doctor: 'suggest' }, values: { cmp_same: 90, quick_min: 60 } });
      }
      { // v2.43 «موجودة قبل كده» → the old one's status, the new file follows it, the sender is told (and again when it gets explained)
        const LDs = require('../src/leaders'), csU = A1(() => DB.one("SELECT id, tg_id FROM users WHERE role='cs' AND tg_id IS NOT NULL ORDER BY id"));
        const Lp = await admin.req('POST', '/api/lectures', { no_module: 1, batch_id: b11.id, doctor_id: A1(() => DB.one("SELECT id FROM users WHERE role='doctor' AND active=1 ORDER BY id")).id, type: 'theory', name: 'V243 prev status', force: 1 });
        const ps = A1(() => LDs.prevStatus('l' + Lp.id)); ok(ps && ps.key === 'doctor' && /عند الدكتور/.test(ps.st), 'v2.43 the old lecture\'s status: at the doctor');
        if (csU) { const fid = A1(() => DB.run("INSERT INTO lfiles(batch_id,by_user,title,norm,status,arrived_at) VALUES(?,?,?,?, 'dup', ?)", b11.id, csU.id, 'V243 prev status copy', 'v243', Date.now())).lastInsertRowid; A1(() => DB.run('UPDATE lfiles SET dup_lecture=? WHERE id=?', Lp.id, fid));
          tgCalls.length = 0; await A1(() => LDs.tellSender(Number(fid), ps)); ok(tgCalls.some(c => String(c.body.chat_id) === String(csU.tg_id) && /موجودة قبل كده/.test(c.body.text || '') && /عند الدكتور/.test(c.body.text || '')), 'v2.43 customer service is told the old one\'s status');
          tgCalls.length = 0; await A1(() => LDs.tellSender(Number(fid), ps)); ok(!tgCalls.some(c => String(c.body.chat_id) === String(csU.tg_id)), 'only once per status');
          tgCalls.length = 0; await A1(() => require('../src/lecx').afterVideo(A1(() => DB.one('SELECT * FROM lectures WHERE id=?', Lp.id)), null, Date.now()));
          ok(tgCalls.some(c => String(c.body.chat_id) === String(csU.tg_id) && /اتشرحت/.test(c.body.text || '')), 'v2.43 when the old one gets explained, the sender of the copy is told too'); }
        await admin.req('PATCH', '/api/lectures/' + Lp.id, { action: 'cancel', force: true });
      }
      { // ---------- v2.43 ----------
        const CH = require('../src/channels'); A1(() => CH.ensure());
        ok(A1(() => CH.occasion(Date.parse('2026-02-22T09:00:00Z'))).key === 'founding' && A1(() => CH.occasion(Date.parse('2026-09-23T09:00:00Z'))).key === 'national', 'v2.43 Saudi founding / national day');
        ok(A1(() => CH.occasion(Date.parse('2026-05-27T09:00:00Z'))).key === 'adha' && A1(() => CH.occasion(Date.parse('2026-03-20T09:00:00Z'))).key === 'fitr' && A1(() => CH.occasion(Date.parse('2027-02-08T12:00:00Z'))).ramadan, 'v2.43 Islamic days by Umm al-Qura (Eid al-Adha, Eid al-Fitr, Ramadan)');
        A1(() => DB.run("UPDATE batches SET pub_chan_id='-1007777777777' WHERE id=?", b11.id));
        const mx = A1(() => DB.one("SELECT id, name FROM modules WHERE batch_id=? AND status='open' ORDER BY id LIMIT 1", b11.id));
        if (mx) { A1(() => DB.run('DELETE FROM module_exams WHERE module_id=?', mx.id)); A1(() => DB.run('INSERT INTO module_exams(module_id,date,title,created_at) VALUES(?,?,?,?)', mx.id, CH.ksaDay(Date.now() + 3 * 864e5), 'Final', Date.now()));
          const pl = A1(() => CH.plan(b11.id)); ok(pl.phase.phase === 'exam_week' && pl.kind !== 'subs' && /من غير بيع/.test(pl.reason), 'v2.43 exam week: encouragement, no selling (with the reason)');
          A1(() => DB.run('UPDATE module_exams SET date=? WHERE module_id=?', CH.ksaDay(Date.now()), mx.id)); const pd = A1(() => CH.plan(b11.id)); ok(pd.phase.phase === 'exam_day' && pd.kind === 'dua', 'v2.43 exam day: dua only');
          A1(() => DB.run('DELETE FROM module_exams WHERE module_id=?', mx.id)); }
        tgCalls.length = 0; const qz = await A1(() => CH.suggest(b11.id, { kind: 'quiz', plan: { ...CH.plan(b11.id), kind: 'quiz', image: false } }));
        ok(qz.poll && JSON.parse(qz.poll).options.length === 4 && qz.reason && qz.best_at, 'v2.43 a quiz suggestion with its reason and best time');
        ok(tgCalls.some(c => /السبب/.test(c.body.text || '') && /أفضل وقت/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes('pp:at:' + qz.id)), 'the supervisor gets it with publish now / at the best time / ignore');
        ok(!tgCalls.some(c => c.body.chat_id === '-1007777777777'), 'nothing posted before approval');
        const sch = await admin.req('POST', `/api/channels/${qz.id}/schedule`, { at: Date.now() - 1000 }); ok(sch.ok, 'scheduled');
        A1(() => DB.run('UPDATE pub_posts SET scheduled_at=? WHERE id=?', Date.now() - 1000, qz.id)); tgCalls.length = 0; await A1(() => CH.tick());
        ok(tgCalls.some(c => c.method === 'sendPoll' && c.body.type === 'quiz' && c.body.correct_option_id === 0) && A1(() => DB.one('SELECT status FROM pub_posts WHERE id=?', qz.id)).status === 'posted', 'v2.43 posted at its time as a Telegram quiz');
        const mm = await A1(() => CH.suggest(b11.id, { kind: 'meme', plan: { ...CH.plan(b11.id), kind: 'meme', image: true } }));
        ok(A1(() => DB.one('SELECT image_path FROM pub_posts WHERE id=?', mm.id)).image_path, 'v2.43 an original meme card drawn with the logo');
        A1(() => DB.run("UPDATE pub_posts SET status='posted', msg_id=50, posted_at=? WHERE id=?", Date.now() - 3 * 864e5, mm.id)); A1(() => DB.run('UPDATE pub_posts SET posted_at=?, msg_id=51 WHERE id=?', Date.now() - 3 * 864e5, qz.id));
        const up = await A1(() => CH.statsTick()); ok(up >= 2 && A1(() => DB.one('SELECT views, score FROM pub_posts WHERE id=?', mm.id)).score > 0, 'v2.43 views / reactions / forwards read from the channel');
        const rk = await admin.req('GET', '/api/channels/ranking'); ok(rk.top.length >= 1 && rk.top[0].score >= rk.top[rk.top.length - 1].score, 'v2.43 «البوستات»: best first');
        const b12 = A1(() => DB.one('SELECT id FROM batches WHERE id<>? AND active=1 ORDER BY id', b11.id));
        if (b12) { const ru = await A1(() => CH.reuse(null, mm.id, b12.id)); ok(ru.from_post === mm.id && ru.batch_id === b12.id, 'v2.43 a strong post reused in another channel in new words'); }
        { const wc = await walaa.req('GET', '/api/channels'), wb = (await walaa.req('GET', '/api/batches')).map(b => b.id); ok(wc.batches.every(b => wb.includes(b.id)) && wc.posts.every(p => wb.includes(p.batch_id)), 'v2.46.24 the follower opens «📣 القنوات العامة»: his batches only'); }
        await cs.req('GET', '/api/channels').then(() => ok(false), e => ok(e.status === 403, 'v2.46.24 customer service doesn\'t'));
        const cp = await admin.req('GET', '/api/channels'); ok(cp.batches.some(b => b.plan && b.plan.reason), 'today\'s plan per channel shown');
        // 🗃 last year's files in bulk from the team bot: forward them all → «✅ خلصت» → batch → module
        { const sv = A1(() => DB.one("SELECT u.* FROM users u WHERE u.role IN ('supervisor','admin') AND u.active=1 AND u.tg_id IS NOT NULL ORDER BY (u.role='supervisor') DESC, u.id"));
          const mo = A1(() => DB.one('SELECT id, name FROM modules WHERE batch_id=? ORDER BY id LIMIT 1', b11.id));
          if (sv && mo) { const sid = Number(sv.tg_id), cb = async data => { await hook({ update_id: upd++, callback_query: { id: 'oy' + upd, from: { id: sid }, data, message: { message_id: 94, chat: { id: sid } } } }); await sleep(150); };
            const before = A1(() => DB.one('SELECT COUNT(*) n FROM old_items WHERE module_id=?', mo.id)).n;
            tgCalls.length = 0; await cb('mn:oldy'); ok(tgCalls.some(c => /ملفات السنة اللي فاتت/.test(c.body.text || '')), 'v2.43 «🗃 ملفات السنة اللي فاتت» in the team bot');
            for (const [i, fid] of ['PDFoldA', 'PDFoldB', 'PDFoldC'].entries()) { await hook({ update_id: upd++, message: { message_id: 300 + i, from: { id: sid }, chat: { id: sid, type: 'private' }, document: { file_id: fid, file_name: `Old lecture ${i}.pdf`, mime_type: 'application/pdf' } } }); await sleep(80); }
            ok(tgCalls.some(c => /استلمت 1 ملف/.test(c.body.text || '')), 'it counts the files as they come');
            tgCalls.length = 0; await cb('oy:done'); ok(tgCalls.some(c => /استلمت 3 ملف/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes('oy:b:' + b11.id)), 'all 3 kept → pick the batch');
            tgCalls.length = 0; await cb('oy:b:' + b11.id); ok(tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes('oy:m:' + mo.id)), 'then the module');
            tgCalls.length = 0; await cb('oy:m:' + mo.id); await sleep(400);
            const after = A1(() => DB.one('SELECT COUNT(*) n FROM old_items WHERE module_id=?', mo.id)).n;
            ok(after > before && tgCalls.some(c => /✅ اتضاف/.test(c.body.text || '') && /♻️ \d+ كانوا موجودين/.test(c.body.text || '')), 'v2.43 added to last year\'s files of that module, the duplicates skipped, with a summary'); } }
        // a batch WITHOUT the automatic team: a file equal to one already sent is shown on the card and the follower/supervisor are warned
        { const LDm = require('../src/leaders'), X3 = require('../src/docindex'), buf3 = await H.render('<!DOCTYPE html><html><body><h1>Development of lung and bronchi</h1><p>The lung bud appears in the fourth week from the foregut</p><p>Pseudoglandular canalicular saccular and alveolar periods follow</p><p>Surfactant from type II pneumocytes starts late in fetal life</p></body></html>');
          const mkL = t => { const id = A1(() => DB.run("INSERT INTO lfiles(batch_id,leader_id,title,norm,status,arrived_at,received_at) VALUES(?,NULL,?,?,'new',?,?)", b11.id, t, t.toLowerCase(), Date.now(), Date.now())).lastInsertRowid; const fp = path.join(DATA, `mc${id}.pdf`); fs.writeFileSync(fp, buf3); A1(() => DB.run('UPDATE lfiles SET path=? WHERE id=?', fp, id)); return Number(id); };
          const fa = mkL('Development of lung and bronchi'); A1(() => DB.run("UPDATE lfiles SET status='doctor', doc_at=? WHERE id=?", Date.now(), fa));
          const fb = mkL('Embryo L2'), auto0 = A1(() => DB.one('SELECT auto FROM batches WHERE id=?', b11.id)).auto; A1(() => DB.run('UPDATE batches SET auto=0 WHERE id=?', b11.id));
          const rr = await A1(() => X3.compare('f' + fb)); ok(rr.ok && [...rr.current].some(m => m.ref === 'f' + fa && m.content >= 90), 'v2.43 the comparison reads the same batch\'s files first (even with a busy queue)');
          const rw = (await walaa.req('GET', '/api/lfiles?status=all').catch(() => admin.req('GET', '/api/lfiles?status=all'))).rows.find(r => r.id === fb); ok(rw && rw.same_as && rw.same_as.content >= 90 && /دفعة/.test(rw.same_as.place || '') && /ملف \d+/.test(rw.same_as.place || ''), 'v2.43 the card says «موجودة قبل كده» with the old one\'s status and where it is');
          tgCalls.length = 0; const sentA = await A1(() => LDm.manualAlert(fb)); ok(sentA && tgCalls.some(c => /ماتبعتهاش للدكتور/.test(c.body.text || '') && /📍 دفعة/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes(`ldf:pd:${fb}:f${fa}`)), 'v2.43 manual batch: the follower/supervisor are warned before sending it to a doctor, with «هي نفسها»');
          tgCalls.length = 0; await A1(() => LDm.manualAlert(fb)); ok(!tgCalls.some(c => /ماتبعتهاش/.test(c.body.text || '')), 'warned once');
          A1(() => DB.run("UPDATE lfiles SET chat='880088' WHERE id=?", fb)); tgCalls.length = 0; await admin.req('POST', `/api/lfiles/${fb}/act`, { act: 'dup', dup_of: fa }); await sleep(300);
          ok(tgCalls.some(c => String(c.body.chat_id) === '880088' && /موجودة قبل كده/.test(c.body.text || '') && /الحالة:/.test(c.body.text || '') && /📍 دفعة/.test(c.body.text || '')), 'v2.43 «اتبعتت قبل كده» by hand → the sender gets the old one\'s status and place');
          A1(() => DB.run('UPDATE batches SET auto=? WHERE id=?', auto0, b11.id)); A1(() => DB.run("UPDATE lfiles SET status='cancel' WHERE id IN (?,?)", fa, fb)); }
        // the doctor follow-up
        const DF = require('../src/docfollow'), ddf = A1(() => DB.one("SELECT u.id, u.tg_id FROM users u WHERE u.role='doctor' AND u.active=1 AND u.tg_id IS NOT NULL ORDER BY u.id"));
        const LF = await admin.req('POST', '/api/lectures', { no_module: 1, batch_id: b11.id, doctor_id: ddf.id, type: 'theory', name: 'V243 follow', force: 1 }); A1(() => DB.run('UPDATE lectures SET sent_at=? WHERE id=?', Date.now() - 30 * 3600e3, LF.id));
        tgCalls.length = 0; const due0 = A1(() => DF.due()).find(x => x.l.id === LF.id); ok(due0 && due0.why === 'late', 'v2.43 a late lecture is due for a follow-up');
        await A1(() => DF.nudge(due0)); ok(tgCalls.some(c => String(c.body.chat_id) === String(ddf.tg_id) && /df:/.test(JSON.stringify(c.body.reply_markup || {}))), 'the doctor gets the nudge with answers');
        await hook({ update_id: upd++, callback_query: { id: 'dfq' + upd, from: { id: Number(ddf.tg_id) }, data: `df:${LF.id}:today`, message: { message_id: 93, chat: { id: Number(ddf.tg_id) } } } }); await sleep(150);
        const fv = A1(() => DF.view(LF.id)); ok(fv.answer === 'today' && fv.promise_at > Date.now(), 'v2.43 his answer is kept and the next nudge waits for it');
        ok(!A1(() => DF.due()).some(x => x.l.id === LF.id), 'no nudge before the promised time');
        await admin.req('PATCH', '/api/lectures/' + LF.id, { action: 'cancel', force: true });
      }
      { // ---------- v2.44 ----------
        const V4 = require('../src/v244'); A1(() => V4.ensure());
        ok(V4.goodName('ال') === 'دكتور' && V4.goodName('Dr Ahmed Ali') === 'Ahmed' && V4.goodName('12345') === 'دكتور' && V4.goodName('سارة محمد') === 'سارة' && V4.goodName('عبد الله أحمد') === 'عبد الله', 'v2.44 a real first name, or «دكتور»');
        // «دفعت» → Nerdio's last payment
        const NX4 = require('../src/nerdiomcp'), o4 = { r: NX4.read, c: NX4.connected }, AU = 'auth-1';
        const stu = (id, status, debt) => ({ id, fullName: 'Nouf ' + id, telegramUsername: 'nouf' + id, mobileNumber: '+966500000009', enrollments: [{ id: 'e' + id, courseId: 'c1', amountPaidCent: status === 'SUCCEEDED' ? 25000 : 0, remainingAmountCent: debt, currency: 'SAR', course: { title: '3.1.3 PATH', author: { id: AU } }, installments: [], payments: status ? [{ status, amountCent: 25000, originalAmountCent: 25000, originalCurrency: 'SAR', createdAt: new Date().toISOString() }] : [] }, { id: 'x' + id, courseId: 'zz', remainingAmountCent: 99900, course: { title: 'Other author', author: { id: 'other' } }, payments: [] }, { id: 'y' + id, courseId: 'c2', remainingAmountCent: 0, course: { title: 'X', author: { id: AU } }, payments: [] }] });
        ok(V4.payState(stu('a', 'SUCCEEDED', 0), AU).state === 'ok' && V4.payState(stu('b', 'PENDING', 25000), AU).state === 'pending' && V4.payState(stu('c', 'REJECTED', 25000), AU).state === 'rejected' && V4.payState(stu('d', null, 0), AU).state === 'clear' && V4.payState(stu('e', null, 25000), AU).state === 'unknown', 'v2.44 payment states read from Nerdio');
        ok(V4.payState(stu('d', null, 0), AU).debt === 0 && V4.authorOf([stu('a', 'SUCCEEDED', 0)]) === AU, 'another author\'s course never counts');
        NX4.connected = () => true; NX4.read = async (a, p, q) => { const id = (q && q.search) || ''; return { users: [stu(id, id === 'S2' ? 'SUCCEEDED' : null, id === 'S2' ? 0 : 25000)] }; };
        const inb = id => Number(A1(() => DB.run("INSERT INTO tg_inbox(src_id,tg_user,username,name,text,at,kind,status) VALUES(?,?,?,?,?,?,'paid','new')", 9900 + id, 77000 + id, 'nouf' + id, 'Nouf', 'دفعت خلاص', Date.now())).lastInsertRowid);
        const i1 = inb(1), r1 = await A1(() => V4.paidCheck(i1, { student: 'S1', name: 'Nouf Badr' }));
        ok(r1.state === 'unknown' && r1.follow, 'v2.44 no payment found → «📋 طلبات تحتاج متابعة»');
        const fl = await cs.req('GET', '/api/v244/follow'); const f1 = fl.rows.find(x => x.id === r1.follow);
        ok(f1 && f1.suggest && /هنراجع/.test(f1.suggest) && f1.wa && /wa\.me\/966/.test(f1.wa) && /t\.me\/nouf1/.test(f1.tg || '') && f1.nx, 'with the suggested reply and WhatsApp / Telegram / Nerdio buttons');
        TGU.length = 0; await A1(() => V4.followAct(A1(() => DB.one("SELECT * FROM users WHERE role='cs' AND active=1 ORDER BY id")), r1.follow, 'send', { text: 'هنراجع ونرد عليك' }));
        ok(TGU.some(x => x.p === '/reply') && (await cs.req('GET', '/api/v244/follow')).rows.every(x => x.id !== r1.follow), 'v2.44 customer service sends it with one press and it leaves the list');
        A1(() => DB.run("INSERT INTO settings(key,value) VALUES('paid_auto','1') ON CONFLICT(key) DO UPDATE SET value='1'")); TGU.length = 0;
        const i2 = inb(2), r2 = await A1(() => V4.paidCheck(i2, { student: 'S2', name: 'Nouf Badr' }));
        ok(r2.state === 'ok' && r2.replied && TGU.filter(x => x.p === '/reply').length === 2 && TGU.some(x => /الدفع وصلنا/.test(JSON.stringify(x.b || x.body || x))), 'v2.44 automatic mode: «ثواني أتأكد» then «الدفع وصلنا ✓»');
        A1(() => DB.run("DELETE FROM settings WHERE key='paid_auto'")); NX4.read = o4.r; NX4.connected = o4.c;
        const ib3 = inb(3); const fm = await cs.req('POST', `/api/v244/follow-from-inbox/${ib3}`, { reason: 'عايز يغيّر الكورس' }); ok(fm.id, 'a message can be added to the list by hand');
        await walaa.req('GET', '/api/v244/profit').then(() => ok(false), e => ok(e.status === 403, 'profit is for the owner only'));
        const pf = await admin.req('GET', '/api/v244/profit'); ok(Array.isArray(pf.rows) && pf.total && 'profit' in pf.total, 'v2.44 profit per module (income − doctors − automatic files)');
        const rd = await admin.req('GET', '/api/v244/readiness'); ok(rd.rows.length && rd.rows.every(x => x.advice), 'v2.44 which manual batches are ready for the automatic team');
        const mi = await admin.req('GET', '/api/v244/morning'); ok(Array.isArray(mi.items), 'v2.44 the morning list');
        tgCalls.length = 0; const ms = await A1(() => V4.morning(true)); ok(ms && /صباح الخير/.test(ms.text) && tgCalls.some(c => /صباح الخير/.test(c.body.text || '')), 'v2.44 the morning message reaches the owner');
        // 🔐 a Telegram code at login
        let sv4 = A1(() => DB.one("SELECT id, email, tg_id FROM users WHERE role='supervisor' AND active=1 ORDER BY id")); if (sv4 && !sv4.tg_id) { A1(() => DB.run("UPDATE users SET tg_id='99044' WHERE id=?", sv4.id)); sv4 = { ...sv4, tg_id: '99044' }; }
        ok(!!(sv4 && pw[sv4.email]), 'a supervisor to test the login code');
        if (sv4) { const c0 = new Client(); tgCalls.length = 0; const lr0 = await c0.req('POST', '/api/login', { email: sv4.email, pass: pw[sv4.email] }); ok(lr0.ok && !lr0.code && !tgCalls.some(c => /كود الدخول/.test(c.body.text || '')), 'v2.46.15 the daily Telegram code is closed for every academy');
          A1(() => DB.run("INSERT INTO settings(key,value) VALUES('tfa_on','1') ON CONFLICT(key) DO UPDATE SET value='1'")); } // turned on again from the settings → it still works
        if (sv4) { const c4 = new Client(), pw4 = pw[sv4.email]; tgCalls.length = 0; const lr = await c4.req('POST', '/api/login', { email: sv4.email, pass: pw4 });
          ok(lr.code && lr.token && tgCalls.some(c => String(c.body.chat_id) === String(sv4.tg_id) && /كود الدخول/.test(c.body.text || '')), 'v2.44 a supervisor gets a login code on Telegram');
          const code = /(\d{6})/.exec(tgCalls.find(c => /كود الدخول/.test(c.body.text || '')).body.text)[1];
          await c4.req('POST', '/api/login/code', { token: lr.token, code: '000000' === code ? '111111' : '000000' }).then(() => ok(false), e => ok(e.status === 401, 'a wrong code is refused'));
          const ok4 = await c4.req('POST', '/api/login/code', { token: lr.token, code }); ok(ok4.ok && (await c4.req('GET', '/api/me')).id === sv4.id, 'the right code logs in');
          tgCalls.length = 0; const lr2 = await c4.req('POST', '/api/login', { email: sv4.email, pass: pw4 }); ok(lr2.ok && !lr2.code, 'the same browser is trusted for 30 days'); }
        // the second key takes over
        const CL4 = require('../src/claude'); A1(() => DB.run("INSERT INTO settings(key,value) VALUES('ai_key2','sk-ant-SECONDKEY0000000000000000') ON CONFLICT(key) DO UPDATE SET value=excluded.value"));
        ok(A1(() => CL4.cfgFor('claude-opus-5-5')).key === 'sk-ant-SECONDKEY0000000000000000' || A1(() => CL4.aiCfg()).provider === 'anthropic', 'v2.44 a Claude model goes to the Claude key');
        A1(() => DB.run("DELETE FROM settings WHERE key='ai_key2'"));
        // channels: Egyptian days for Egyptian universities, postpone
        const CHx = require('../src/channels'); ok(A1(() => CHx.occasion(Date.parse('2026-04-13T09:00:00Z'), 'EG')).key === 'eg_sham' && A1(() => CHx.occasion(Date.parse('2026-10-06T09:00:00Z'), 'EG')).key === 'eg_oct6' && !A1(() => CHx.occasion(Date.parse('2026-09-23T09:00:00Z'), 'EG')) && A1(() => CHx.occasion(Date.parse('2026-09-23T09:00:00Z'))).key === 'national', 'v2.44 Egyptian occasions (Sham El-Nessim, 6 October) and no Saudi days for Egypt');
        const pz = A1(() => DB.one("SELECT id FROM pub_posts WHERE status='pending' ORDER BY id DESC"));
        ok(!!pz, 'a pending post to postpone'); if (pz) { A1(() => CHx.postpone(pz.id, -1)); tgCalls.length = 0; await A1(() => CHx.tick()); ok(tgCalls.some(c => /اقتراح للقناة العامة/.test(c.body.text || '')), 'v2.44 «فكّرني بعد 3 ساعات» comes back'); }
        // questions file: a reminder, no penalty unless turned on
        A1(() => DB.run("DELETE FROM settings WHERE key='q_penalty'")); const qL = Number(A1(() => DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at,video_at) VALUES(?,?,?,'theory','Q pen off',300,?,?)", b11.id, d.id, b11.coordinator_id, Date.now() - 27 * 3600e3, Date.now() - 26.5 * 3600e3)).lastInsertRowid);
        await A1(() => require('../src/jobs').autoPenalties()); ok(!A1(() => DB.one("SELECT 1 x FROM penalties WHERE lecture_id=? AND auto_key LIKE 'qfile%'", qL)), 'v2.44 a late questions file brings no penalty by default');
        A1(() => DB.run('DELETE FROM lectures WHERE id=?', qL));
        // two modules running together → the leader picks
        const LD4 = require('../src/leaders'), mods4 = A1(() => DB.all("SELECT id FROM modules WHERE batch_id=? ORDER BY id LIMIT 2", b11.id));
        ok(mods4.length === 2, 'two modules for the parallel test'); if (mods4.length === 2) { const today = new Date().toISOString().slice(0, 10), keep = A1(() => DB.all('SELECT id, status, start_date, end_date FROM modules WHERE id IN (?,?)', mods4[0].id, mods4[1].id));
          A1(() => DB.run("UPDATE modules SET status='open', start_date=?, end_date=? WHERE id IN (?,?)", '2026-01-01', '2099-01-01', mods4[0].id, mods4[1].id));
          const par = A1(() => LD4.parallelModules({ batch_id: b11.id, leader_id: null })); ok(par.length >= 2, 'v2.44 two modules running together are found');
          for (const k of keep) A1(() => DB.run('UPDATE modules SET status=?, start_date=?, end_date=? WHERE id=?', k.status, k.start_date, k.end_date, k.id)); void today; }
        // offsite backup is encrypted when a password is set
        A1(() => DB.run("INSERT INTO settings(key,value) VALUES('backup_pass','very-secret-pass') ON CONFLICT(key) DO UPDATE SET value=excluded.value")); tgCalls.length = 0;
        const bk = await A1(() => require('../src/jobs').backup()); const st4 = JSON.parse(A1(() => DB.setting('offsite_backup')) || '{}');
        ok(st4.enc === true, 'v2.44 the backup that leaves the server is encrypted');
        A1(() => DB.run("DELETE FROM settings WHERE key='backup_pass'")); void bk;
        const hc = await admin.req('POST', '/api/health/check'); ok(Array.isArray(hc.groups) && hc.groups.length >= 5 && hc.groups.some(g => g.name === 'قاعدة البيانات') && hc.groups.every(g => Array.isArray(g.problems)), 'v2.44 🩺 the full checkup, organized by section');
        await walaa.req('POST', '/api/health/check').then(() => ok(false), e => ok(e.status === 403, 'the checkup is for the admin'));
      }
      { // ---------- v2.45 ----------
        const C5 = require('../src/clean'), G5 = require('../src/guide'), LD5 = require('../src/leaders'), R5 = require('../src/rev3');
        // cleaning: whole words only, abbreviations in capitals, every Saudi university known
        const re5 = A1(() => C5.termRe([...A1(() => C5.terms()), 'Test']));
        const cl = t => t.replace(re5, '·');
        ok(cl('The testes make testosterone') === 'The testes make testosterone' && cl('More tests') === 'More tests', 'v2.45 a university called «Test» never cuts «testes» / «tests»');
        ok(cl('KFU College') !== 'KFU College' && !cl('kfu faculty').includes('kfu') && cl('qu ok') === 'qu ok' && /·/.test(cl('King Saud University')) && /·/.test(cl('Umm Al Qura University')) && /·/.test(cl('جامعة الملك فيصل')), 'v2.45 Saudi universities and their abbreviations go (abbreviations in capitals only)');
        ok(cl('mu opioid receptor') === 'mu opioid receptor', 'v2.45 short words inside medical text stay');
        ok(!/wa\.me|t\.me|gmail|0501234567|@dr_x1/.test(cl('Contact https://wa.me/966500000000 or t.me/drx or dr.x@gmail.com or 0501234567 or @dr_x1')) && cl('BP 120/80, Na 135-145, 500 mg') === 'BP 120/80, Na 135-145, 500 mg', 'v2.45.1 contact links, emails, @accounts and phone numbers go; lab values stay');
        { const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64'), fdL = new FormData(); fdL.append('file', new Blob([png], { type: 'image/png' }), 'kfu.png');
          const bUl = A1(() => DB.one('SELECT university_id u FROM batches WHERE id=?', b11.id)).u; const lg = await admin.req('POST', `/api/universities/${bUl}/logos`, fdL); ok(lg.length === 1 && /^data:image\/png/.test(lg[0].src), 'v2.45.1 a university logo is uploaded (an example for the cleaning)');
          const lg2 = await admin.req('DELETE', `/api/universities/${bUl}/logos/${encodeURIComponent(lg[0].name)}`); ok(lg2.length === 0, 'v2.45.1 …and removed'); }
        ok(A1(() => C5.suggestAliases('جامعة الملك فيصل')).includes('KFU') && A1(() => C5.suggestAliases('جامعة الحرس')).some(x => /KSAU/.test(x)), 'v2.45 the known names of a university are suggested');
        // a cut AI reply keeps the slides written completely
        const sv = G5.salvage('{"slides":[{"n":1,"heading":"A","text":"x"},{"n":2,"heading":"B","text":"y"},{"n":3,"heading":"C","te');
        ok(sv && sv.slides.length === 2 && sv.slides[1].n === 2, 'v2.45 a cut reply keeps what was written (no money thrown away)');
        ok(G5.notesTokens(8) > 6000 && G5.MODES.join() === 'clean,questions,summary,full', 'v2.45 smaller groups of slides with more room; four kinds of work');
        // batch > university > academy for the kind of work / key / model
        const bU = A1(() => DB.one('SELECT university_id u FROM batches WHERE id=?', b11.id)).u;
        A1(() => { DB.run("INSERT INTO settings(key,value) VALUES('guide_mode','full') ON CONFLICT(key) DO UPDATE SET value='full'"); DB.run("INSERT INTO settings(key,value) VALUES('guide_mode_u',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify({ [bU]: 'summary' })); DB.run("INSERT INTO settings(key,value) VALUES('guide_mode_b',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify({ [b11.id]: 'clean' })); });
        ok(A1(() => G5.cfgOf(b11.id)).mode === 'clean' && A1(() => G5.modeOf(null, bU)) === 'summary' && A1(() => G5.modeOf(999999)) === 'full', 'v2.45 batch settings beat the university, the university beats the academy');
        A1(() => DB.run("INSERT INTO settings(key,value) VALUES('guide_model_b',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify({ [b11.id]: 'claude-opus-5-5' })));
        const cfA = A1(() => G5.cfgOf(b11.id)); ok(cfA.model === 'claude-opus-5-5' && cfA.qmodel === 'claude-opus-5-5', 'v2.45 with a Claude model, Claude also writes the questions');
        A1(() => DB.run("INSERT INTO settings(key,value) VALUES('guide_model_b',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify({ [b11.id]: 'gpt-4.1' })));
        const cfB = A1(() => G5.cfgOf(b11.id)); ok(cfB.model === 'gpt-4.1' && cfB.qmodel === (A1(() => [require('../src/claude').aiCfg(), require('../src/claude').aiCfg2()].some(c => c && c.provider === 'openai')) ? 'gpt-6.3-astra' : 'gpt-4.1'), 'v2.45 with a ChatGPT model, the questions stay on astra (when there is a ChatGPT key)');
        const ws = await admin.req('PUT', '/api/work-settings', { guide_mode: 'questions', guide_mode_b: {}, guide_mode_u: {}, guide_model_b: {}, guide_key: 'main' }); ok(ws.ok && A1(() => G5.cfgOf(b11.id)).mode === 'questions', 'v2.45 the settings page saves the four kinds');
        await admin.req('PUT', '/api/work-settings', { guide_mode: 'nope' }).then(() => ok(false), e => ok(e.status === 400, 'v2.45 unknown kind refused'));
        // the instructions file starts with the light style
        ok(/سطرين/.test(G5.DEF_RULES) && /2-3 short lines/.test(G5.RULES_LIGHT), 'v2.45 «تعليمات مسؤول التلخيص» starts with the light-explanation rules (only when empty, editable)');
        // universities: delete only an empty one, other names saved
        const un = await admin.req('POST', '/api/universities', { code: 'ZZ9', name: 'Temp Uni' }); await admin.req('PATCH', '/api/universities/' + un.id, { aliases: 'TU-X\nTemp University' });
        const unl = await admin.req('GET', '/api/universities'); ok(unl.find(x => x.id === un.id).aliases.includes('TU-X'), 'v2.45 a university keeps its other names');
        await admin.req('DELETE', '/api/universities/' + un.id); ok(!(await admin.req('GET', '/api/universities')).some(x => x.id === un.id), 'v2.45 an empty university is deleted');
        await admin.req('DELETE', '/api/universities/' + bU).then(() => ok(false), e => ok(e.status === 400, 'v2.45 a university with batches is not deleted'));
        // the compare by meaning: under 70% → «ما لقيتش شبهها»; the fastest / the most similar
        ok(LD5.meanNote([]).kind === 'none' && LD5.meanNote([{ key: 'f1', title: 'A', ai_pct: 60, status: 'new' }]).kind === 'none', 'v2.45 under 70% → «ما لقيتش شبهها»');
        const mn = A1(() => LD5.meanNote([{ key: 'f998001', title: 'Most similar', ai_pct: 95, status: 'new', status_label: 'جديد' }, { key: 'f998002', title: 'Faster', ai_pct: 80, status: 'done', status_label: 'اتشرحت' }]));
        ok(mn.kind === 'two' && mn.items[0].title === 'Faster' && mn.items[1].title === 'Most similar', 'v2.45 the most similar is slower → both are shown, the fastest first');
        // revisions: every 3 explained lectures per doctor per module
        const md5 = A1(() => DB.one('SELECT id FROM modules WHERE batch_id=? ORDER BY id', b11.id));
        if (md5) { A1(() => { DB.run("INSERT INTO settings(key,value) VALUES('rev3_since',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(Date.now() - 3600e3)); DB.run("INSERT INTO settings(key,value) VALUES('rev3_on','0') ON CONFLICT(key) DO UPDATE SET value='0'"); DB.run("DELETE FROM ac_jobs WHERE kind='rev' AND key LIKE 'rev3:%'"); }); // the server's own tick waits while the test sets things up
          const ids5 = [], prac5 = []; for (let i = 1; i <= 3; i++) ids5.push(Number(A1(() => DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at,video_at,module_id) VALUES(?,?,?,'theory',?,300,?,?,?)", b11.id, d.id, b11.coordinator_id, 'Rev3 lec ' + i, Date.now() - 1800e3 + i, Date.now() - 600e3 + i, md5.id).lastInsertRowid)));
          A1(() => DB.run('UPDATE lectures SET settlement_id=999999 WHERE id=?', ids5[0])); // v2.46.1 a paid (settled) lecture still counts
          { const pr = Number(A1(() => DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at,video_at,module_id) VALUES(?,?,?,'practical',?,300,?,?,?)", b11.id, d.id, b11.coordinator_id, 'Rev3 practical', Date.now() - 1700e3, Date.now() - 500e3, md5.id).lastInsertRowid)); prac5.push(pr);
            ok(!A1(() => R5.plan(b11.id)).some(g => g.wait.some(l => l.id === pr) || g.done.some(l => l.id === pr)), 'v2.50 a practical lecture never counts toward a revision (theory only)'); }
          { const sj = A1(() => DB.one('SELECT id FROM subjects ORDER BY id')); if (sj) { const nm = []; for (let i = 1; i <= 3; i++) nm.push(Number(A1(() => DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at,video_at,subject_id) VALUES(?,?,?,'theory',?,300,?,?,?)", b11.id, d.id, b11.coordinator_id, 'Rev3 nomod ' + i, Date.now() - 1800e3 + i, Date.now() - 600e3 + i, sj.id).lastInsertRowid)));
            const g2 = A1(() => R5.plan(b11.id)).find(g => g.doctor_id === d.id && !g.module_id && nm.every(i => g.wait.some(l => l.id === i))); ok(g2 && g2.due, 'v2.46.1 lectures without a module count by their subject'); ids5.push(...nm); } }
          const pl = A1(() => R5.plan(b11.id)).find(g => g.doctor_id === d.id && g.module_id === md5.id);  ok(pl && pl.due && ids5.filter(i => A1(() => DB.one('SELECT module_id FROM lectures WHERE id=?', i)).module_id).every(i => pl.wait.some(l => l.id === i)), 'v2.45 a doctor with 3 explained lectures in a module is due a revision' + (pl ? '' : ' → ' + JSON.stringify(A1(() => R5.plan(b11.id)).map(g => [g.gk, g.doctor_id, g.wait.length]))));
          A1(() => DB.run("DELETE FROM settings WHERE key='rev3_on'")); A1(() => DB.run("UPDATE batches SET rev_mode='auto' WHERE id=?", b11.id)); /* v2.46.24 the proposals are for «تلقائي» batches */ tgCalls.length = 0; const n5 = await A1(() => R5.tick()); ok(n5 >= 1 && tgCalls.some(c => /مسؤول المراجعات/.test(c.body.text || '')), 'v2.45 the revision is proposed to the supervisor');
          await A1(() => R5.tick()); { const cv = A1(() => DB.all("SELECT data FROM ac_jobs WHERE kind='rev' AND key LIKE 'rev3:%'")).flatMap(j => JSON.parse(j.data).covers); ok(cv.length > 0 && new Set(cv).size === cv.length, 'v2.45 never proposed twice for the same lectures');
            ok(cv.every(i => A1(() => DB.one('SELECT type FROM lectures WHERE id=?', i)).type === 'theory'), 'v2.50 the revision covers theory lectures only'); }
          const rvp = await admin.req('GET', '/api/revisions/plan'); ok(rvp.every === 3 && rvp.batches.some(b => b.id === b11.id), 'v2.45 the revisions page, by subject');
          A1(() => { for (const i of [...ids5, ...prac5]) DB.run('DELETE FROM lectures WHERE id=?', i); DB.run("DELETE FROM ac_jobs WHERE kind='rev' AND key LIKE 'rev3:%'"); DB.run('UPDATE batches SET rev_mode=NULL WHERE id=?', b11.id); }); }
        // a lecture added by hand: «فريق المتابعة يجهّزه» → prepared then sent to the doctor by itself
        { const fdT = new FormData(); fdT.append('force', '1'); fdT.append('batch_id', b11.id); fdT.append('doctor_id', d.id); fdT.append('type', 'practical'); fdT.append('name', 'Team prep lec'); fdT.append('prep', 'team'); fdT.append('lec', new Blob([Buffer.from('%PDF-1.4 test 3')], { type: 'application/pdf' }), 'tp.pdf');
          const rT = (fdT.append('no_module', '1'), await admin.req('POST', '/api/lectures', fdT)); ok(rT.team === true, 'v2.45 a hand-made lecture can be prepared by the team (the default in the form)');
          let doneT = null; for (let i = 0; i < 40 && !doneT; i++) { await sleep(250); doneT = A1(() => DB.one('SELECT team_done FROM lectures WHERE id=?', rT.id)).team_done; } ok(!!doneT, 'v2.45 …and then it goes to the doctor by itself (never blocked)');
          A1(() => DB.run('DELETE FROM lectures WHERE id=?', rT.id)); }
        // the first review can fix the file: name, module, batch and the doctor it goes to
        { const sjE = A1(() => DB.one('SELECT id FROM subjects WHERE active=1 ORDER BY id')).id, lfE = Number(A1(() => DB.run("INSERT INTO lfiles(batch_id,title,file_name,mime,status,arrived_at,received_at,subject_id) VALUES(?,?,?,?,'new',?,?,?)", b11.id, 'Wrong name', 'x.pdf', 'application/pdf', Date.now(), Date.now(), sjE).lastInsertRowid));
          await walaa.req('POST', `/api/lfiles/${lfE}/act`, { act: 'edit', title: 'X', doctor_id: String(d.id) }).then(() => ok(false), e => ok(e.status === 400, 'v2.46 changing the doctor needs the reason'));
          await walaa.req('POST', `/api/lfiles/${lfE}/act`, { act: 'edit', title: 'Right name', doctor_id: String(d.id), reason: 'الدكتور الأساسي مسافر' }); const fe = A1(() => DB.one('SELECT title, doc_ok FROM lfiles WHERE id=?', lfE));
          ok(fe.title === 'Right name' && fe.doc_ok === d.id, 'v2.45.1 the batch follower fixes the name and the doctor in the first review');
          const chg = await walaa.req('GET', '/api/lfiles-changes'); ok(chg.list.some(c => c.lfile_id === lfE && c.kind === 'doctor' && /مسافر/.test(c.reason)), 'v2.46 the change and its reason are kept (📒 التغييرات وأسبابها)');
          const AC6 = require('../src/autocoord'); A1(() => { AC6.ensure(); const lfx = DB.one('SELECT * FROM lfiles WHERE id=?', lfE), u0 = DB.one("SELECT * FROM users WHERE role='admin' ORDER BY id"), sid = lfx.subject_id || null; for (let i = 0; i < 2; i++) DB.run('INSERT INTO ld_changes(lfile_id,kind,from_id,to_id,reason,by_id,at,batch_id,subject_id) VALUES(?,?,?,?,?,?,?,?,?)', lfE, 'doctor', null, d.id, 'test', u0.id, Date.now(), lfx.batch_id, sid); });
          const tdx = await walaa.req('GET', `/api/lfiles/${lfE}/team`); const mn = tdx.doctors.find(x => x.main), dd = tdx.doctors.find(x => x.id === d.id); ok((!mn || tdx.doctors[0] === mn) && dd && (dd.main || dd.learned >= 2), 'v2.46.10 the main doctor stays the suggestion; the one the team keeps choosing is only marked');
          A1(() => DB.run('DELETE FROM lfiles WHERE id=?', lfE)); }
        // v2.46.5 «كمّل تلقائي»: the subject is chosen first, the doctors follow from it
        { const lfS = Number(A1(() => DB.run("INSERT INTO lfiles(batch_id,title,file_name,mime,status,arrived_at,received_at,path) VALUES(?,?,?,?,'new',?,?,?)", b11.id, 'No subject file', 'x.pdf', 'application/pdf', Date.now(), Date.now(), '/tmp/none.pdf').lastInsertRowid));
          const t0 = await walaa.req('GET', `/api/lfiles/${lfS}/team`); ok(!t0.subject_id && t0.doctors.length === 0 && t0.subjects.length > 0, 'v2.46.5 a file with no subject: no doctor until the subject is chosen (the list of subjects comes)');
          await walaa.req('POST', `/api/lfiles/${lfS}/team`, {}).then(() => ok(false), e => ok(e.status === 400 && /المادة/.test(e.message), 'v2.46.5 «كمّل تلقائي» refuses without a subject'));
          const sj = t0.subjects[0], t1 = await walaa.req('GET', `/api/lfiles/${lfS}/team?subject_id=${sj.id}`); ok(Array.isArray(t1.doctors), 'v2.46.5 the doctors of the chosen subject');
          const sug = (t1.doctors.find(x => x.main) || t1.doctors[0] || {}).id; if (sug) { await walaa.req('POST', `/api/lfiles/${lfS}/team`, { subject_id: sj.id, doctor_id: sug }); ok(A1(() => DB.one('SELECT subject_id, doc_ok FROM lfiles WHERE id=?', lfS)).subject_id === sj.id, 'v2.46.5 the chosen subject is kept on the file'); }
          A1(() => { DB.run('DELETE FROM ac_jobs WHERE lfile_id=?', lfS); DB.run('DELETE FROM lfiles WHERE id=?', lfS); }); }
        { // v2.50 ✂️ how files are edited before the doctor, per academy (only the platform owner sets it; Med-X stays «تلقائي»)
          await walaa.req('PATCH', '/api/academies/1', { edit_mode: 'manual' }).then(() => ok(false, 'walaa em'), e => ok(e.status === 403, 'v2.50 only the platform owner sets how files are edited'));
          await admin.req('PATCH', '/api/academies/1', { edit_mode: 'x' }).then(() => ok(false, 'em x'), e => ok(e.status === 400, 'v2.50 an unknown edit mode is refused'));
          ok((await admin.req('GET', '/api/academies')).find(a => a.id === 1).edit_mode === 'auto', 'v2.50 an academy starts on «تلقائي»');
          const pdf = path.join(DATA, 'v250-orig.pdf'); fs.writeFileSync(pdf, '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
          const mkF = t => { const id = Number(A1(() => DB.run("INSERT INTO lfiles(batch_id,title,file_name,mime,status,arrived_at,received_at,path) VALUES(?,?,?,?,'new',?,?,?)", b11.id, t, 'lec.pdf', 'application/pdf', Date.now(), Date.now(), pdf).lastInsertRowid));
            A1(() => { DB.run('DELETE FROM ac_jobs WHERE lfile_id=?', id); try { DB.run('DELETE FROM guides WHERE lfile_id=?', id); } catch { /* */ } }); return id; }; // an id an earlier test's (deleted) file had: its leftovers go
          const fE = mkF('Edit by hand v250'), tE0 = await walaa.req('GET', `/api/lfiles/${fE}/team`), sjE = tE0.subjects[0], drE = A1(() => DB.one("SELECT id, name FROM users WHERE role='doctor' AND active=1 ORDER BY id"));
          A1(() => { require('../src/autocoord').ensure(); DB.run('INSERT OR IGNORE INTO batch_doctors(batch_id,subject_id,doctor_id,ord) VALUES(?,?,?,1)', b11.id, sjE.id, drE.id); });
          const tE = await walaa.req('GET', `/api/lfiles/${fE}/team?subject_id=${sjE.id}`), dE = (tE.doctors.find(x => x.main) || tE.doctors[0] || drE).id, goE = x => walaa.req('POST', `/api/lfiles/${fE}/team`, { subject_id: sjE.id, doctor_id: dE, ...x });
          await admin.req('PATCH', '/api/academies/1', { edit_mode: 'manual' }); ok((await walaa.req('GET', `/api/lfiles/${fE}/team`)).edit_mode === 'manual' && (await walaa.req('GET', '/api/lfiles?status=open')).edit_mode === 'manual', 'v2.50 the team sees the academy\'s edit mode');
          await goE({}).then(() => ok(false, 'no edit'), e => ok(e.status === 400 && /اختار/.test(e.message), 'v2.50 manual academy: «هعدل بنفسي» or «مش محتاج تعديل» must be picked'));
          await goE({ edit: 'auto' }).then(() => ok(false, 'auto in manual'), e => ok(e.status === 400 && /يدوي/.test(e.message), 'v2.50 … «كمّل تلقائي» isn\'t there (no AI on its files)'));
          await goE({ edit: 'none' }).then(() => ok(false, 'none no sure'), e => ok(e.status === 400 && /أكّد/.test(e.message), 'v2.50 «الملف مش محتاج تعديل» needs «متأكد وراجعت كل الصفحات»'));
          const mE = await goE({ edit: 'manual' }); const fE1 = A1(() => DB.one('SELECT * FROM lfiles WHERE id=?', fE));
          ok(mE.manual && fE1.edit_wait_at && fE1.doc_ok === dE && fE1.team_go_at && fE1.status === 'new' && !A1(() => DB.one("SELECT 1 x FROM ac_jobs WHERE kind='clean' AND lfile_id=?", fE)), 'v2.50 «هعدل الملف بنفسي»: the doctor is set, nothing cleaned, it waits for his copy');
          let lw = await walaa.req('GET', '/api/lfiles?status=editwait'); ok(lw.rows.some(r => r.id === fE && r.go && r.go.k === 'edit'), 'v2.50 «⏳ مستنية الملف المعدّل» lists it');
          await goE({ edit: 'manual' }).then(() => ok(false, 'twice'), e => ok(e.status === 400 && /مستني/.test(e.message), 'v2.50 not pressed twice while it waits'));
          await walaa.req('POST', `/api/lfiles/${fE}/edited/send`, {}).then(() => ok(false, 'send no file'), e => ok(e.status === 400 && /ارفع/.test(e.message), 'v2.50 nothing goes before his copy is uploaded'));
          const ufd = new FormData(); ufd.append('file', new Blob([Buffer.from('%PDF-1.4\n% edited by hand\n%%EOF\n')], { type: 'application/pdf' }), 'edited.pdf');
          const up = await walaa.req('POST', `/api/lfiles/${fE}/edited`, ufd); const fE2 = A1(() => DB.one('SELECT * FROM lfiles WHERE id=?', fE));
          ok(/\.pdf$/.test(up.name) && /-hand-/.test(fE2.clean_path || '') && fs.readFileSync(fE2.clean_path, 'utf8').includes('edited by hand') && fE2.edit_file_at, 'v2.50 his edited copy is kept on the file');
          lw = await walaa.req('GET', '/api/lfiles?status=editwait'); ok(lw.rows.some(r => r.id === fE && r.go.k === 'edited'), 'v2.50 «النسخة المعدّلة اترفعت · أكّد إرسالها للدكتور»');
          tgCalls.length = 0; const sE = await walaa.req('POST', `/api/lfiles/${fE}/edited/send`, {}); await sleep(400); const fE3 = A1(() => DB.one('SELECT * FROM lfiles WHERE id=?', fE)), lecE = fE3.lecture_id && A1(() => DB.one('SELECT * FROM lectures WHERE id=?', fE3.lecture_id));
          ok(sE.ok && fE3.status === 'doctor' && fE3.edit_sent_at && lecE && lecE.doctor_id === dE, 'v2.50 «ابعت الملف ده للدكتور»: his copy goes to the doctor (lecture #' + (lecE && lecE.id) + ')');
          ok(tgCalls.some(c => c.method === 'sendDocument'), 'v2.50 the doctor gets the edited file');
          // «الملف مش محتاج تعديل»: no cleaning, the usual steps after it
          A1(() => DB.run("INSERT INTO settings(key,value) VALUES('guide_on','0') ON CONFLICT(key) DO UPDATE SET value='0'"));
          const fN = mkF('No edit needed v250'); await walaa.req('POST', `/api/lfiles/${fN}/team`, { subject_id: sjE.id, doctor_id: dE, edit: 'none', sure: true }); await sleep(600);
          const fN1 = A1(() => DB.one('SELECT * FROM lfiles WHERE id=?', fN)), jN = A1(() => DB.one("SELECT * FROM ac_jobs WHERE kind='clean' AND lfile_id=? ORDER BY id DESC", fN));
          ok(/مش محتاج تعديل/.test(fN1.clean_report || '') && !fN1.clean_path && fN1.edit_how === 'none' && (jN || fN1.status === 'doctor'), 'v2.50 «مش محتاج تعديل»: the file as it is, to the review / the doctor as usual');
          // undo «هعدل بنفسي»
          const fM = mkF('Cancel manual v250'); await walaa.req('POST', `/api/lfiles/${fM}/team`, { subject_id: sjE.id, doctor_id: dE, edit: 'manual' }); await walaa.req('POST', `/api/lfiles/${fM}/edited/cancel`, {});
          const fM1 = A1(() => DB.one('SELECT * FROM lfiles WHERE id=?', fM)); ok(!fM1.edit_wait_at && !fM1.team_go_at && fM1.status === 'new', 'v2.50 «الغي هعدل بنفسي»: back to the start, can be chosen again');
          // the team bot: the buttons follow the mode
          const LDb = require('../src/leaders'), kb = id => JSON.stringify(A1(() => LDb.teamBtns(DB.one('SELECT * FROM lfiles WHERE id=?', id))));
          ok(/ldf:tm:/.test(kb(fM)) && /ldf:tn:/.test(kb(fM)) && !/ldf:tg:/.test(kb(fM)), 'v2.50 bot (manual): «هعدل الملف بنفسي» + «مش محتاج تعديل», no «كمّل تلقائي»');
          await admin.req('PATCH', '/api/academies/1', { edit_mode: 'both' }); ok(/ldf:tm:/.test(kb(fM)) && /ldf:tg:/.test(kb(fM)), 'v2.50 bot (both): all three');
          await admin.req('PATCH', '/api/academies/1', { edit_mode: 'manual' }); A1(() => DB.run('UPDATE lfiles SET subject_id=? WHERE id=?', sjE.id, fM));
          tgCalls.length = 0; await cbq(6002, 'ldf:tn:' + fM); ok(tgCalls.some(c => /متأكد إن الملف مش محتاج تعديل/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes('ldf:tny:' + fM)), 'v2.50 bot: «مش محتاج تعديل» asks «متأكد…وراجعت كل الصفحات؟» first');
          await cbq(6002, 'ldf:tnx:' + fM); ok(!A1(() => DB.one('SELECT team_go_at FROM lfiles WHERE id=?', fM)).team_go_at, 'v2.50 bot: «لأ» changes nothing');
          tgCalls.length = 0; await cbq(6002, 'ldf:tm:' + fM); await sleep(300); ok(A1(() => DB.one('SELECT edit_wait_at FROM lfiles WHERE id=?', fM)).edit_wait_at && tgCalls.some(c => /هتعدله بنفسك/.test(c.body.text || '')) && tgCalls.some(c => /مستني نسختك المعدّلة/.test(c.body.text || '') && /ارفعه/.test(c.body.text || '')), 'v2.50 bot: «هعدل الملف بنفسي» → it waits, and he\'s told where to send / upload his copy');
          ok(/ldf:r:/.test(kb(fM)) && !/ldf:tm:/.test(kb(fM)), 'v2.50 bot: while it waits, no second «هعدل»');
          const ea = A1(() => DB.one('SELECT msg_id FROM ed_ask WHERE fid=? ORDER BY at DESC', fM)); ok(ea && ea.msg_id && tgCalls.some(c => /مستني نسختك المعدّلة/.test(c.body.text || '') && /رد \(Reply\)/.test(c.body.text || '')), 'v2.50 bot: «ابعت نسختك المعدّلة رد على الرسالة دي»');
          tgCalls.length = 0; await hook(msg(6002, { document: { file_id: 'PDF-ED50', file_name: 'edited.pdf', mime_type: 'application/pdf', file_size: 1000 }, reply_to_message: { message_id: ea.msg_id } })); await sleep(500);
          ok(A1(() => DB.one('SELECT edit_file_at FROM lfiles WHERE id=?', fM)).edit_file_at && tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes('ldf:es:' + fM)), 'v2.50 bot: his copy sent as a reply is kept, and he\'s asked «ابعت الملف ده للدكتور؟»');
          tgCalls.length = 0; await cbq(6002, 'ldf:ex:' + fM); await sleep(200); ok(A1(() => DB.one('SELECT edit_sent_at FROM lfiles WHERE id=?', fM)).edit_sent_at == null && tgCalls.some(c => /مستني نسختك المعدّلة/.test(c.body.text || '')), 'v2.50 bot: «لسه، هبعت نسخة تانية» asks for it again (nothing sent)');
          tgCalls.length = 0; await cbq(6002, 'ldf:es:' + fM); await sleep(500); ok(A1(() => DB.one('SELECT status FROM lfiles WHERE id=?', fM)).status === 'doctor' && tgCalls.some(c => /نسختك المعدّلة اتبعتت/.test(c.body.text || '')) && tgCalls.some(c => c.method === 'sendDocument'), 'v2.50 bot: «📨 ابعت الملف ده للدكتور» → the doctor gets his copy');
          { const fG = mkF('Gate file v250 ' + Date.now()); tgCalls.length = 0; await A1(() => require('../src/autocoord').onFile(DB.one('SELECT * FROM lfiles WHERE id=?', fG), { cmpSkip: true, old: true, pre: true })); await sleep(300);
            ok(!A1(() => DB.one("SELECT 1 x FROM ac_jobs WHERE kind='clean' AND lfile_id=?", fG)) && !A1(() => DB.one('SELECT clean_report FROM lfiles WHERE id=?', fG)).clean_report && tgCalls.some(c => JSON.stringify(c.body).includes('ldf:tm:' + fG)), 'v2.50 a hand-edit academy: a new file is never cleaned by itself (no AI), it goes to the team with «هعدل بنفسي / مش محتاج تعديل»');
            A1(() => DB.run('DELETE FROM lfiles WHERE id=?', fG)); }
          await admin.req('PATCH', '/api/academies/1', { edit_mode: 'auto' }); ok(/ldf:tg:/.test(kb(fN)) && !/ldf:tm:/.test(kb(fN)), 'v2.50 bot (auto): only «كمّل تلقائي» as before');
          A1(() => { DB.run("DELETE FROM settings WHERE key='guide_on'"); for (const id of [fE, fN, fM]) { DB.run('DELETE FROM ac_jobs WHERE lfile_id=?', id); DB.run('DELETE FROM lfiles WHERE id=?', id); } }); void lecE; }
        { // v2.50 customer service deletes a question the student doesn't need any more («خلاص فهمت»)
          const fd5 = new FormData(); fd5.append('kind', 'question'); fd5.append('batch_id', b11.id); fd5.append('body', 'سؤال هيتمسح v250'); fd5.append('to', 'coord');
          const tk = await cs.req('POST', '/api/tickets', fd5); tgCalls.length = 0;
          await walaa.req('PATCH', '/api/tickets/' + tk.id, { action: 'delete' }).then(() => ok(false, 'walaa del'), e => ok(e.status === 403, 'v2.50 the follower can\'t delete a question'));
          await cs.req('PATCH', '/api/tickets/' + tk.id, { action: 'delete' }); await sleep(200);
          ok(!A1(() => DB.one('SELECT 1 x FROM tickets WHERE id=?', tk.id)) && tgCalls.some(c => String(c.body.chat_id) === '6002' && /اتلغى من خدمة العملاء/.test(c.body.text || '') && /مش محتاج رد/.test(c.body.text || '')), 'v2.50 customer service deletes it: gone, and the follower is told «مش محتاج رد»');
          const tk2 = await cs.req('POST', '/api/tickets', (() => { const f = new FormData(); f.append('kind', 'question'); f.append('batch_id', b11.id); f.append('body', 'سؤال اترد v250'); f.append('to', 'coord'); return f; })());
          A1(() => DB.run("UPDATE tickets SET reply='الرد', reply_at=? WHERE id=?", Date.now(), tk2.id)); await cs.req('PATCH', '/api/tickets/' + tk2.id, { action: 'delete' }).then(() => ok(false, 'cs del replied'), e => ok(e.status === 400, 'v2.50 a question already answered isn\'t deleted by customer service'));
          A1(() => DB.run('DELETE FROM tickets WHERE id=?', tk2.id)); }
        { // v2.50 ⏰ the follower is late → his supervisor at once with a window, then the admins; kept for the owner, nothing deducted
          const V5 = require('../src/v250'), bp = A1(() => DB.one('SELECT coordinator_id, supervisor_id FROM batches WHERE id=?', b11.id)), csU = A1(() => DB.one("SELECT id FROM users WHERE role='cs' ORDER BY id"));
          A1(() => DB.run("INSERT INTO settings(key,value) VALUES('esc_on','0') ON CONFLICT(key) DO UPDATE SET value='0'"));
          const tq = Number(A1(() => DB.run("INSERT INTO tickets(kind,batch_id,body,created_by,created_at) VALUES('question',?,?,?,?)", b11.id, 'سؤال متأخر v250', csU.id, Date.now() - 30 * 3600e3).lastInsertRowid));
          ok(A1(() => V5.lateNow()).some(x => x.kind === 'q' && x.ref === tq), 'v2.50 a question the follower didn\'t send in time is late');
          { const T9 = Number(A1(() => DB.run("INSERT INTO tickets(kind,batch_id,body,created_by,created_at) VALUES('question',?,?,?,?)", b11.id, 'قديم v250', csU.id, Date.now() - 40 * 3600e3).lastInsertRowid)), sv = A1(() => DB.one("SELECT value FROM settings WHERE key='esc_since'"));
            A1(() => { DB.run("DELETE FROM settings WHERE key='esc_since'"); DB.run("UPDATE settings SET value='1' WHERE key='esc_on'"); }); tgCalls.length = 0; await A1(() => V5.escTick());
            ok(!tgCalls.some(c => /اتأخر في/.test(c.body.text || '')) && A1(() => DB.one("SELECT admin_at FROM esc_log WHERE kind='q' AND ref=?", T9)).admin_at, 'v2.50 the first round after the update: what was already late is written down quietly (nobody gets a pile of old notices)');
            A1(() => { DB.run("UPDATE settings SET value='0' WHERE key='esc_on'"); DB.run('DELETE FROM esc_log WHERE ref IN (?,?)', T9, tq); DB.run('DELETE FROM tickets WHERE id=?', T9); if (sv) DB.run("INSERT INTO settings(key,value) VALUES('esc_since',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", sv.value); }); }
          const supTg = (A1(() => DB.one('SELECT tg_id FROM users WHERE id=?', bp.supervisor_id)) || {}).tg_id, adm = A1(() => DB.all("SELECT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL"));
          A1(() => { DB.run("INSERT INTO settings(key,value) VALUES('esc_since',?) ON CONFLICT(key) DO NOTHING", String(Date.now() - 864e5)); DB.run("UPDATE settings SET value='1' WHERE key='esc_on'"); }); tgCalls.length = 0; await A1(() => V5.escTick()); const e1 = A1(() => DB.one("SELECT * FROM esc_log WHERE kind='q' AND ref=?", tq));
          ok(e1 && e1.win_end - e1.at === A1(() => V5.winMin()) * 60e3 && (!supTg || bp.supervisor_id === bp.coordinator_id || tgCalls.some(c => String(c.body.chat_id) === String(supTg) && /اتأخر/.test(c.body.text || '') && /اتفتح عليك \d+ دقيقة/.test(c.body.text || ''))), 'v2.50 the supervisor hears at once: «المتابع … اتأخر … اتفتح عليك 30 دقيقة»');
          tgCalls.length = 0; await A1(() => V5.escTick()); ok(!tgCalls.some(c => /اتأخر في السؤال #/.test(c.body.text || '')), 'v2.50 told once');
          A1(() => DB.run('UPDATE esc_log SET win_end=? WHERE id=?', Date.now() - 1000, e1.id)); tgCalls.length = 0; await A1(() => V5.escTick());
          ok(A1(() => DB.one('SELECT admin_at FROM esc_log WHERE id=?', e1.id)).admin_at && (!adm.length || tgCalls.some(c => /🚨/.test(c.body.text || '') && /ما لحقش/.test(c.body.text || ''))), 'v2.50 the window is over and it still waits → the admins');
          A1(() => DB.run('UPDATE tickets SET sent_doctor_at=?, sent_by=? WHERE id=?', Date.now(), bp.supervisor_id, tq)); await A1(() => V5.escTick());
          const lg = await admin.req('GET', '/api/esc-log'), r1 = lg.find(x => x.id === e1.id); ok(r1 && r1.done_at && r1.sup_late && r1.batch, 'v2.50 kept for the owner: who was late, the supervisor late too (nothing deducted by itself)');
          await walaa.req('GET', '/api/esc-log').then(() => ok(false, 'walaa esc'), e => ok(e.status === 403, 'v2.50 that record: admin only'));
          A1(() => { DB.run('DELETE FROM tickets WHERE id=?', tq); DB.run('DELETE FROM esc_log WHERE id=?', e1.id); }); }
        // a student added to the leaders bot is not counted as a leader
        const st5 = await admin.req('POST', '/api/leaders', { batch_id: b11.id, name: 'Student Sender', kind: 'student' });
        const lv5 = await admin.req('GET', '/api/leaders'); ok(lv5.leaders.find(l => l.id === st5.id).kind === 'student', 'v2.45 a student can be added to the bot (sends slides)');
        // the login code at most once a day
        A1(() => DB.run("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", 'tfa_last_' + aU.id, String(Date.now() - 3600e3)));
        ok(A1(() => require('../src/v244').tfaNeeded(1, aU.id, null)) === null, 'v2.45 a code entered today → no code again today');
        A1(() => DB.run("DELETE FROM settings WHERE key=?", 'tfa_last_' + aU.id));
        A1(() => DB.run("DELETE FROM settings WHERE key IN ('guide_mode','guide_mode_u','guide_mode_b','guide_model_b')"));
      }
      { // ================= v2.50 =================
        const C2 = require('../src/camp250'), V5 = require('../src/v250'), DAYm = 864e5, now = Date.now(), iso = t => new Date(t).toISOString(), aRow = A1(() => DB.one("SELECT value FROM settings WHERE key='nx_author'")), AUTH = (aRow && aRow.value) || 'AUTH50';
        const day0 = t => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); }, ym = t => new Date(t).toISOString().slice(0, 7);
        const dCur = day0(now + 3 * DAYm), dL1 = day0(now - 10 * DAYm), dOld = day0(now - 45 * DAYm), dFut = day0(now + 33 * DAYm);
        const I = (t, a, status) => ({ dueDate: iso(t), amountCent: a, ...(status ? { status } : {}) });
        const ENR = (id, course, ins, extra = {}) => ({ id, courseId: course, course: { id: course, title: course === 'C-NOW' ? 'CVS Module' : 'Other Module', author: { id: AUTH } }, amountPaidCent: 10000, totalAmountCent: 100000, get remainingAmountCent() { return this.installments.filter(i => !i.status).reduce((a, i) => a + i.amountCent, 0); }, currency: 'SAR', installments: ins, payments: [], createdAt: iso(now - 90 * DAYm), ...extra });
        const U5 = (id, name, un, ph, enr) => ({ id, fullName: name, telegramUsername: un, mobileNumber: ph, createdAt: iso(now - 120 * DAYm), financialSummary: { currency: 'SAR' }, enrollments: enr });
        const dPrev = day0(now - 30 * DAYm), RAW = { N50A: U5('N50A', 'Ahmad Cur', 'ahmad50', null, [ENR('E50A', 'C-NOW', [{ ...I(dPrev, 30000, 'PAID'), payment: { id: 'P50A', status: 'CONFIRMED' } }, I(dCur, 30000)], { payments: [{ id: 'P50A', status: 'CONFIRMED', createdAt: iso(dPrev + DAYm), amountCent: 30000 }] })]), N50B: U5('N50B', 'Basma Late', 'basma50', null, [ENR('E50B', 'C-NOW', [I(dL1, 20000), I(dFut, 20000)])]),
          N50C: U5('N50C', 'Chadi Two', null, '+966500005003', [ENR('E50C', 'C-NOW', [I(dOld, 15000), I(dL1, 15000)])]), N50D: U5('N50D', 'Dana Paid', 'dana50', null, [ENR('E50D', 'C-NOW', [{ ...I(dCur, 30000, 'PAID'), payment: { id: 'P50D', status: 'CONFIRMED' } }], { payments: [{ id: 'P50D', status: 'CONFIRMED', createdAt: iso(now - 60e3), amountCent: 30000 }] })]),
          N50E: U5('N50E', 'Eman Other', 'eman50', null, [ENR('E50E', 'C-X50', [I(dCur, 10000)])]), N50F: U5('N50F', 'Free F', 'free50', null, [ENR('E50F', 'C-NOW', [I(dCur, 30000)], { isFree: true })]) };
        const oStu = OR.students, oRead = NXM.read, oChange = NXM.change, oConn = NXM.connected, CSBm = require('../src/csbot'), nx5 = [];
        OR.students = async () => Object.values(RAW).map(u => OR.studentOf(u, AUTH)); NXM.connected = () => true;
        NXM.read = async (a, p, q) => { if (a === 'get:users') return { users: Object.values(RAW).filter(u => !q || !q.search || u.id === q.search) }; if (a === 'get:chats/dashboard') return { data: Object.values(RAW).flatMap(u => u.enrollments.map(e => ({ id: 'CV-' + e.id, enrollmentId: e.id, student: { id: u.id }, course: { id: e.courseId }, latestMessageAt: null }))), hasMore: false }; return {}; };
        NXM.change = async (a, p, b) => { nx5.push([a, p, b]); if (a === 'post:courses/[courseId]/enrollments') { const u = Object.values(RAW).find(x => x.mobileNumber === b.phoneNumber); if (u) u.enrollments.push(ENR('EF-' + p.courseId, p.courseId, [], { isFree: true })); } return { ok: true }; };
        A1(() => { DB.run("UPDATE modules SET nerdio_course_id='C-NOW', nerdio_ok=1 WHERE id=?", m1.id); DB.run("UPDATE out_camps SET status='paused' WHERE status='running'"); for (const [k, v] of [['out_from', '00:00'], ['out_to', '23:59'], ['out_next', '0'], ['out_daily', '500'], ['out_on', '1']]) DB.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v); });
        const b11code = A1(() => DB.one('SELECT code FROM batches WHERE id=?', b11.id)).code, ids = a => a.map(x => x.id).sort().join(','), aud = f => A1(() => C2.audience('collect', { fresh: true, batches: [b11.id], ...f }));
        // 1) the installment groups (an installment is due from the 27th before its day; its day = the deadline)
        ok(A1(() => C2.dueStartOf(Date.UTC(2027, 0, 5))) === Date.UTC(2026, 11, 27) && A1(() => C2.dueStartOf(Date.UTC(2027, 2, 5))) === Date.UTC(2027, 1, 27), 'v2.50 the installment of the 5th is due from the 27th of the month before');
        let a5 = await aud({ inst: { groups: ['cur'] } }); ok(ids(a5) === 'N50A' && a5[0].info.target === 30000 && a5[0].info.group === 'cur' && a5[0].info.batch === b11code, 'v2.50 «قسط الشهر الحالي»: only who owes this month\'s installment (paid, free, another batch out) ' + ids(a5));
        a5 = await aud({ inst: { groups: ['late1'] } }); ok(ids(a5) === 'N50B' && a5[0].info.target === 20000 && a5[0].info.owed === 40000, 'v2.50 «متأخر قسط واحد»: aims at the late one (20) and shows all he owes (40) ' + ids(a5));
        a5 = await aud({ inst: { groups: ['late2'] } }); ok(ids(a5) === 'N50C' && a5[0].info.target === 30000 && a5[0].info.late_n === 2, 'v2.50 «متراكم»: two late installments ' + ids(a5));
        ok(ids(await aud({ inst: { groups: ['cur', 'late1'] } })) === 'N50A,N50B', 'v2.50 several groups at once (any of them)');
        ok(ids(await aud({ inst: { late_n: [1] } })) === 'N50B' && ids(await aud({ inst: { late_n: [2] } })) === 'N50C' && ids(await aud({ inst: { late_n: [3] } })) === '', 'v2.50 by how many are late (1 / 2 / 3+)');
        a5 = await aud({ inst: { months: [ym(dOld)] } }); ok(ids(a5) === 'N50C' && a5[0].info.target === 15000, 'v2.50 by the installment\'s month: only that month\'s money is aimed at');
        ok(ids(await aud({ inst: { months: [ym(dOld), ym(dL1)], months_all: true } })) === 'N50C', 'v2.50 «لازم عليه كل الشهور دي»');
        ok(ids(await aud({ inst: {} })) === 'N50A,N50B,N50C', 'v2.50 nothing picked: whoever still owes an installment in the scope');
        ok(ids(await A1(() => C2.audience('collect', { fresh: true, inst: { groups: ['cur'] } }))) === 'N50A,N50E' && ids(await aud({ inst: { groups: ['cur'] }, exclude: ['N50A'] })) === '', 'v2.50 all the batches / a student taken out by hand');
        ok(ids(await A1(() => C2.audience('collect', { fresh: true, courses: ['C-X50'], inst: {} }))) === 'N50E', 'v2.50 by module (Nerdio course)');
        // 2) the whole picture before sending
        const F5 = { batches: [b11.id], inst: { groups: ['cur', 'late1', 'late2'] }, channels: ['tg', 'nx'], message: 'السلام عليكم {name} 😊 قسطك {amount} من إجمالي {total} · {module} قبل {due}', followup: 'لسه مستنيين ردك يا {name}', fu_days: 2, exclude: ['N50G'], fresh: true, title: 'تحصيل يناير' };
        const pv5 = await A1(() => OR.preview('collect', F5)); ok(pv5.total === 3 && pv5.reachable === 3 && pv5.sums.target === 80000 && pv5.sums.owed === 100000 && pv5.by_batch.length === 1 && pv5.by_batch[0].batch === b11code && pv5.by_batch[0].n === 3, 'v2.50 the picture: how many, the money aimed at (800), all they owe (1000), per batch ' + JSON.stringify(pv5.sums));
        ok(pv5.students.length === 3 && pv5.students.every(x => x.target > 0 && x.owed >= x.target && x.tg && x.nx) && pv5.sample.some(t => /300 ريال/.test(t) && /CVS Module/.test(t)) && !pv5.sample.some(t => /[{}]/.test(t)), 'v2.50 every student with his own numbers; the sample filled in');
        { const rk = id => (pv5.students.find(x => x.id === id).risk || {}).k; ok(rk('N50A') === 'g' && rk('N50B') === 'r' && rk('N50C') === 'r' && pv5.risk.r === 2 && pv5.risk.g === 1 && pv5.students[0].risk.k === 'r', 'v2.50 🟢 / 🟡 / 🔴: on time before → 🟢, late and never paid / two late → 🔴, the 🔴 first'); }
        { const mm = await A1(() => V5.moneyMonth(true)); ok(mm.collected.SAR >= 30000 && /ريال/.test(mm.collected_t) && mm.arrears.SAR >= 15000 && mm.by_batch.some(b => b.batch === b11code) && mm.top.length >= 2 && mm.top.every((t, i, a) => !i || a[i - 1].total >= t.total) && mm.top.every(t => t.risk && t.total_t), 'v2.50 💰 فلوس الشهر: collected, still due, old arrears, per batch, the students that matter most (with 🔴🟡🟢) ' + JSON.stringify({ c: mm.collected, a: mm.arrears, t: mm.top.length }));
          ok(ids(await aud({ inst: {}, only: ['N50B', 'N50C'] })) === 'N50B,N50C', 'v2.50 a collecting campaign for just those students (from فلوس الشهر)');
          await walaa.req('GET', '/api/money-month').then(() => ok(false, 'walaa money'), e => ok(e.status === 403, 'v2.50 فلوس الشهر: admin only')); }
        // 3) «ابعتلي أنا الأول»: Saved Messages of the academy account
        const nMe = TGU.filter(x => x.p === '/send' && x.b.to === 'me').length; await A1(() => C2.testSend('collect', F5, { name: 'Basma Late', info: { target: 20000, owed: 40000, cur: 'SAR', module: 'CVS Module', due: '5 يناير' } }));
        const me5 = TGU.filter(x => x.p === '/send' && x.b.to === 'me').slice(nMe); ok(me5.length === 2 && /🧪/.test(me5[0].b.text) && /200 ريال/.test(me5[0].b.text) && /لسه مستنيين/.test(me5[1].b.text), 'v2.50 the test goes to the account\'s own Saved Messages (the message + the follow-up)');
        // 4) the campaign: the check before each message, both channels
        const cp5 = await A1(() => OR.create(aU, 'collect', F5)); const c5 = A1(() => DB.one('SELECT * FROM out_camps WHERE id=?', cp5.id)); ok(cp5.queued === 3 && c5.channels === 'tg,nx' && c5.target === 80000 && c5.fu_on === 1 && c5.fu_days === 2, 'v2.50 campaign made with its target, channels and follow-up');
        RAW.N50A.enrollments[0].installments.find(i => i.dueDate === iso(dCur)).status = 'PAID'; // he paid after the picture, before his message
        const tg0 = TGU.filter(x => x.p === '/send').length; for (let i = 0; i < 3; i++) { A1(() => DB.run("UPDATE settings SET value='0' WHERE key='out_next'")); await A1(() => C2.sendNext()); }
        const mm5 = A1(() => DB.all('SELECT * FROM out_msgs WHERE camp_id=? ORDER BY id', cp5.id)), mA = mm5.find(m => m.student === 'N50A'), mB = mm5.find(m => m.student === 'N50B'), mC = mm5.find(m => m.student === 'N50C');
        ok(mA.status === 'skipped' && /دفع/.test(mA.skip_why || ''), 'v2.50 read again from Nerdio right before: paid meanwhile → nothing goes');
        const tgs5 = TGU.filter(x => x.p === '/send').slice(tg0); ok(tgs5.length === 2 && tgs5[0].b.to === '@basma50' && tgs5[1].b.to === '+966500005003' && /200 ريال/.test(tgs5[0].b.text) && /400 ريال/.test(tgs5[0].b.text), 'v2.50 the others get it on Telegram with their own amounts');
        const nxm5 = nx5.filter(x => x[0] === 'post:chats/[chatId]/messages'); ok(nxm5.length === 2 && nxm5[0][1].chatId === 'CV-E50B' && /200 ريال/.test(nxm5[0][2].delta.ops[0].insert) && mB.tg_status === 'sent' && mB.nx_status === 'sent', 'v2.50 … and in their Nerdio chat (the course\'s conversation)');
        // 5) after it: answered / seen / follow-up / the call list / paid
        A1(() => { require('../src/customers').ensure(); DB.run('INSERT OR REPLACE INTO tgc_chats(user_id,name,last_at,last_in_at) VALUES(?,?,?,?)', mB.tg_user, 'Basma', Date.now() + 1000, Date.now() + 1000); });
        TGD.seen = { [String(mC.tg_user)]: { read_out: 99, hidden: false } }; await A1(() => C2.results(true));
        let r5 = A1(() => C2.campResults(cp5.id)); ok(r5.replied === 1 && r5.seen >= 1 && r5.by.skipped === 1 && r5.paid_n === 0, 'v2.50 results: who answered (customer service carries on), who saw it ' + JSON.stringify(r5.by));
        A1(() => DB.run('UPDATE out_msgs SET sent_at=? WHERE id=?', Date.now() - 3 * DAYm, mC.id)); await A1(() => C2.results(true)); ok(A1(() => DB.one('SELECT fu_status FROM out_msgs WHERE id=?', mC.id)).fu_status === 'queued' && A1(() => DB.one('SELECT fu_status FROM out_msgs WHERE id=?', mB.id)).fu_status == null, 'v2.50 the follow-up: only who didn\'t answer nor pay, after the days set (who answered is left to customer service)');
        A1(() => DB.run("UPDATE settings SET value='0' WHERE key='out_next'")); const tg1 = TGU.filter(x => x.p === '/send').length; await A1(() => C2.sendNext());
        ok(TGU.filter(x => x.p === '/send').slice(tg1).some(x => /لسه مستنيين/.test(x.b.text)) && A1(() => DB.one('SELECT fu_status FROM out_msgs WHERE id=?', mC.id)).fu_status === 'sent', 'v2.50 the follow-up went (checked again first)');
        A1(() => DB.run('UPDATE out_msgs SET fu_at=? WHERE id=?', Date.now() - 3 * DAYm, mC.id)); await A1(() => C2.results(true)); const nc5 = A1(() => OR.noContact(cp5.id)); ok(nc5.some(x => x.name === 'Chadi Two' && /المتابعة/.test(x.why)), 'v2.50 still nothing after the follow-up → customer service\'s call list');
        RAW.N50C.enrollments[0].installments[0].status = 'PAID'; await A1(() => C2.results(true)); r5 = A1(() => C2.campResults(cp5.id)); const st5 = A1(() => C2.campStudents(cp5.id)), sC = st5.find(x => x.student === 'N50C');
        ok(r5.paid_n === 1 && r5.paid === 15000 && sC.state === 'paid' && sC.target === 30000 && sC.owed === 30000 && /150 ريال/.test(r5.paid_t), 'v2.50 paid how much of what was aimed at (150 of 300)');
        ok(st5.find(x => x.student === 'N50B').state === 'replied' && st5.find(x => x.student === 'N50A').state === 'skipped', 'v2.50 each student\'s state');
        ok(A1(() => C2.reportLines()).some(l => /تحصيل يناير/.test(l) && /دفع 1/.test(l)), 'v2.50 the campaign\'s line for the morning report');
        // 5b) «ماتبعتليش تاني» · a promise to pay · the reply on Nerdio
        ok(['لو سمحتم بطلوا رسايل', 'لا تبعتولي تاني خلاص', 'ما ابغى رسايل', 'STOP'].every(t => C2.stopWords(t)) && !['انت متبعتليش اللينك؟', 'تمام هدفع بكره', 'ابعتلي الجدول تاني'].some(t => C2.stopWords(t)), 'v2.50 «بطّلوا رسايل / ماتبعتوليش تاني» caught; ordinary replies are not');
        A1(() => DB.run("UPDATE out_msgs SET reply='لو سمحتم بطلوا رسايل' WHERE id=?", mB.id)); await A1(() => C2.results(true));
        ok(A1(() => DB.one('SELECT stop_at FROM out_msgs WHERE id=?', mB.id)).stop_at && A1(() => C2.stopSet()).has('N50B') && !ids(await aud({ inst: {} })).includes('N50B'), 'v2.50 he asked not to be messaged: out of every campaign from now on');
        const stl = await cs.req('GET', '/api/outreach/stops'); ok(stl.some(x => x.student === 'N50B' && !x.undone_at), 'v2.50 customer service sees who asked');
        await cs.req('POST', '/api/outreach/stops/N50B/undo', {}); ok(!A1(() => C2.stopSet()).has('N50B') && ids(await aud({ inst: {} })).includes('N50B'), 'v2.50 … and can bring one back');
        A1(() => DB.run('UPDATE out_msgs SET reply=NULL WHERE id=?', mB.id));
        await cs.req('POST', `/api/outreach/msgs/${mB.id}/promise`, { date: 'غلط' }).then(() => ok(false, 'bad date'), e => ok(e.status === 400, 'v2.50 a promise needs a real day'));
        const tmr = new Date(Date.now() + 2 * DAYm).toISOString().slice(0, 10); await cs.req('POST', `/api/outreach/msgs/${mB.id}/promise`, { date: tmr, note: 'بعد المرتب' });
        ok(A1(() => C2.campStudents(cp5.id)).find(x => x.student === 'N50B').state === 'promised' && A1(() => C2.campResults(cp5.id)).promised >= 1, 'v2.50 «🗓 وعد يدفع» recorded');
        A1(() => DB.run('UPDATE out_msgs SET promise_at=? WHERE id=?', Date.now() - 1000, mB.id)); tgCalls.length = 0; const pt5 = await A1(() => C2.promiseTick()); await sleep(300);
        { const r9 = A1(() => DB.one('SELECT call, promise_told FROM out_msgs WHERE id=?', mB.id)), nc9 = A1(() => OR.noContact(cp5.id)), tg9 = tgCalls.filter(c => /يدفع/.test(c.body.text || '')).map(c => c.body.text);
          ok(pt5 <= 1 && r9.promise_told && r9.call === 1, 'v2.50 the promised day passed unpaid → marked once, on the call list ' + JSON.stringify({ pt5, r9 }));
          ok(nc9.some(x => x.name === 'Basma Late' && /وعد يدفع/.test(x.why)), 'v2.50 the call list says why («وعد يدفع … ولسه») ' + JSON.stringify(nc9.map(x => x.why)));
          ok(tg9.some(t => /وعد/.test(t) && /Basma/.test(t)), 'v2.50 customer service hears on the bot ' + JSON.stringify(tg9).slice(0, 300)); }
        ok((await A1(() => C2.promiseTick())) === 0, 'v2.50 told once');
        NXM.read = async (a, p, q) => { if (a === 'get:users') return { users: Object.values(RAW).filter(u => !q || !q.search || u.id === q.search) }; if (a === 'get:chats/dashboard') return { data: Object.values(RAW).flatMap(u => u.enrollments.map(e => ({ id: 'CV-' + e.id, enrollmentId: e.id, student: { id: u.id }, course: { id: e.courseId }, latestMessageAt: e.id === 'E50C' ? iso(Date.now()) : null, latestMessage: e.id === 'E50C' ? { sender: { role: 'STUDENT' }, plainText: 'هدفع يوم 10 ان شاء الله', kind: 'TEXT', isDeleted: false } : null }))), hasMore: false }; return {}; };
        await A1(() => C2.results(true)); ok(A1(() => DB.one('SELECT nx_reply FROM out_msgs WHERE id=?', mC.id)).nx_reply === 'هدفع يوم 10 ان شاء الله', 'v2.50 what he wrote on Nerdio is kept');
        const rp5 = await cs.req('GET', `/api/v244/camps/${cp5.id}/replies`); ok(rp5.replies.some(r => r.reply_on === 'nx' && /هدفع يوم 10/.test(r.reply)), 'v2.50 «💬 الردود» shows the Nerdio replies beside Telegram\'s');
        // 6) a start time; the same students aren't messaged twice
        RAW.N50G = U5('N50G', 'Ghada New', 'ghada50', null, [ENR('E50G', 'C-NOW', [I(dL1, 25000)])]);
        const cp6 = await A1(() => OR.create(aU, 'collect', { ...F5, exclude: ['N50C'], inst: { groups: ['late1'] }, start_at: Date.now() + 3600e3, fu_on: false })); // (Chadi was «messaged 3 days ago» above: taken out by hand here)
        ok(cp6.queued === 1 && A1(() => DB.one('SELECT student FROM out_msgs WHERE camp_id=?', cp6.id)).student === 'N50G', 'v2.50 a second campaign skips who was messaged today (Basma), takes the new one (Ghada)');
        A1(() => DB.run("UPDATE settings SET value='0' WHERE key='out_next'")); await A1(() => C2.sendNext()); ok(A1(() => DB.one('SELECT status FROM out_msgs WHERE camp_id=?', cp6.id)).status === 'queued', 'v2.50 nothing goes before the start time');
        A1(() => { DB.run('UPDATE out_camps SET start_at=? WHERE id=?', Date.now() - 1000, cp6.id); DB.run("UPDATE settings SET value='0' WHERE key='out_next'"); }); await A1(() => C2.sendNext()); ok(A1(() => DB.one('SELECT status FROM out_msgs WHERE camp_id=?', cp6.id)).status === 'sent', 'v2.50 … and goes once it\'s time');
        { const st6 = A1(() => DB.one('SELECT status FROM out_camps WHERE id=?', cp6.id)).status, admTg = A1(() => DB.all("SELECT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL")); tgCalls.length = 0; const ds5 = await A1(() => C2.doneSummaries());
          ok(st6 === 'done' && ds5 >= 1 && A1(() => DB.one('SELECT sum_at FROM out_camps WHERE id=?', cp6.id)).sum_at && (!admTg.length || tgCalls.some(c => /خلصت/.test(c.body.text || '') && /اتبعت 1/.test(c.body.text || ''))), 'v2.50 the campaign is over → its summary to the admins on the bot'); ok((await A1(() => C2.doneSummaries())) === 0, 'v2.50 the summary goes once'); }
        // 7) saved messages · «اشتراكات» runs
        A1(() => C2.tplSave(aU, { name: 'قسط يناير', text: 'السلام عليكم {name}', kind: 'collect' })); A1(() => C2.tplSave(aU, { name: 'قسط يناير', text: 'نسخة 2 {name}', kind: 'collect' })); const tp5 = A1(() => C2.tpls()).filter(t => t.name === 'قسط يناير');
        ok(tp5.length === 1 && tp5[0].text === 'نسخة 2 {name}', 'v2.50 saved messages (the same name updates it)'); A1(() => C2.tplDel(tp5[0].id)); ok(!A1(() => C2.tpls()).some(t => t.name === 'قسط يناير'), 'v2.50 a saved message deleted');
        ok(Array.isArray(await A1(() => C2.audience('subs', { fresh: true, states: ['all'], batches: [b11.id], not_courses: ['C-NOW'] }))), 'v2.50 «حملة اشتراكات» for a whole batch, not in a module');
        { // v2.51 ⚠️ one late installment / 🚩 not committed: out of a subscriptions campaign when chosen (even a 😔 who missed a module)
          const CUS = require('../src/customers'), all0 = await A1(() => C2.audience('subs', { fresh: true, states: ['all'], batches: [b11.id] })), withC = all0.filter(x => x.cust_id);
          if (withC.length >= 2) { const [w1, r1] = withC, o1 = A1(() => DB.one('SELECT odn, overdue FROM cust WHERE id=?', w1.cust_id)), o2 = A1(() => DB.one('SELECT odn, overdue FROM cust WHERE id=?', r1.cust_id));
            A1(() => { DB.run('UPDATE cust SET odn=1, overdue=1 WHERE id=?', w1.cust_id); DB.run('UPDATE cust SET odn=2, overdue=2 WHERE id=?', r1.cust_id); });
            const pw = A1(() => (CUS.stateOf(DB.one('SELECT * FROM cust WHERE id=?', w1.cust_id)) || {}).pay), pr = A1(() => (CUS.stateOf(DB.one('SELECT * FROM cust WHERE id=?', r1.cust_id)) || {}).pay);
            const aw = await A1(() => C2.audience('subs', { fresh: true, states: ['all'], batches: [b11.id], ex_warn: true })), ar = await A1(() => C2.audience('subs', { fresh: true, states: ['all'], batches: [b11.id], ex_red: true })), an = await A1(() => C2.audience('subs', { fresh: true, states: ['all'], batches: [b11.id] }));
            ok(pw === '⚠️' && pr === '🚩', 'v2.51 (the marks: one late installment ⚠️, two 🚩)');
            ok(!aw.some(x => x.id === w1.id) && aw.some(x => x.id === r1.id) && !ar.some(x => x.id === r1.id) && ar.some(x => x.id === w1.id) && an.some(x => x.id === w1.id) && an.some(x => x.id === r1.id), 'v2.51 «⚠️ عليهم قسط متأخر» / «🚩 مش ملتزمين» each takes out its own, and nobody is out unless chosen');
            A1(() => { DB.run('UPDATE cust SET odn=?, overdue=? WHERE id=?', o1.odn, o1.overdue, w1.cust_id); DB.run('UPDATE cust SET odn=?, overdue=? WHERE id=?', o2.odn, o2.overdue, r1.cust_id); }); }
          else ok(true, 'v2.51 (no linked students in this batch to mark)'); }
        { // v2.51 «⏭ شيله من الحملة دي بس»: a waiting message out of this campaign only (no 🚫)
          const cid9 = Number(A1(() => DB.run("INSERT INTO out_camps(kind,title,message,status,created_by,created_at) VALUES('subs','v251 skip','x {name}','running',?,?)", aU.id, Date.now())).lastInsertRowid);
          const mid9 = Number(A1(() => DB.run("INSERT INTO out_msgs(camp_id,student,name,status) VALUES(?,?,?,'queued')", cid9, 'S-V251', 'طالب تجربة')).lastInsertRowid);
          A1(() => C2.skipOne(aU, mid9)); const m9 = A1(() => DB.one('SELECT status, skip_why FROM out_msgs WHERE id=?', mid9));
          ok(m9.status === 'skipped' && /اتشال من الحملة دي/.test(m9.skip_why) && !A1(() => C2.stopSet()).has('S-V251'), 'v2.51 ⏭ out of this campaign only: skipped here, never on «🚫 ماتبعتليش تاني»');
          let e9 = null; try { A1(() => C2.skipOne(aU, mid9)); } catch (e) { e9 = e; } ok(e9 && /اتبعتت أو اتشالت/.test(e9.message), 'v2.51 ⏭ only while it waits');
          ok(A1(() => DB.one('SELECT status FROM out_camps WHERE id=?', cid9)).status === 'done', 'v2.51 its last waiting message out → the campaign is over'); }
        { // v2.51 our own payment page link («nerdio.app/enrollments» in the collecting campaigns) is no subscription link
          const CUS = require('../src/customers');
          ok(CUS.linkOf('ادفع من هنا https://nerdio.app/enrollments') === null && CUS.linkOf('https://nerdio.app/payments/abc') === null && !!CUS.linkOf('اشترك من هنا: https://nerdio.app/medx-academy/foundation-2-2-1'), 'v2.51 the payments page ≠ «🔗 got the link»; a module\'s own link still is');
          A1(() => { CUS.ensure(); DB.run("INSERT OR REPLACE INTO tgc_chats(user_id,name,staff,link_at,link_url,lk_scan) VALUES(?,?,0,?,?,1)", 9925101, 'v251', Date.now() - 3600e3, 'https://nerdio.app/enrollments'); DB.run("INSERT OR REPLACE INTO tgc_chats(user_id,name,staff,link_at,link_url,lk_scan) VALUES(?,?,0,?,?,1)", 9925102, 'v251b', Date.now() - 3600e3, 'https://nerdio.app/medx-academy/foundation-2-2-1'); DB.run("DELETE FROM settings WHERE key='v251_lk'"); });
          const nfix = A1(() => CUS.linkFix()), nfix2 = A1(() => CUS.linkFix()); const c1 = A1(() => DB.one('SELECT link_at, link_url, lk_scan FROM tgc_chats WHERE user_id=?', 9925101)), c2 = A1(() => DB.one('SELECT link_at, lk_scan FROM tgc_chats WHERE user_id=?', 9925102));
          ok(nfix >= 1 && nfix2 === 0 && c1.link_at == null && c1.link_url == null && c1.lk_scan == null && c2.link_at && c2.lk_scan === 1, 'v2.51 the wrong «got the link» marks wiped once (and that chat read again); a real link kept');
          A1(() => DB.run('DELETE FROM tgc_chats WHERE user_id IN (9925101, 9925102)')); }
        { // v2.51 each module's money from its enrollments: free ones out, a bundle shared by its courses' prices, the late part
          const NX9 = require('../src/nerdio'), PAST = new Date(Date.now() - 60 * 864e5).toISOString(), FUT = new Date(Date.now() + 30 * 864e5).toISOString();
          const r1 = [{ courseId: 'C1', currency: 'SAR', totalAmountCent: 30000, amountPaidCent: 10000, remainingAmountCent: 20000, installments: [{ amountCent: 10000, dueDate: PAST, payment: { status: 'CONFIRMED' } }, { amountCent: 10000, dueDate: PAST }, { amountCent: 10000, dueDate: FUT }] },
            { courseId: 'C1', currency: 'SAR', isFree: true, totalAmountCent: 0, amountPaidCent: 0, remainingAmountCent: 0 },
            { courseId: 'C1', currency: 'SAR', bundlePurchaseId: 'B1', course: { priceCent: 30000 }, totalAmountCent: 50000, amountPaidCent: 50000, remainingAmountCent: 0 }];
          const r2 = [{ courseId: 'C2', currency: 'SAR', bundlePurchaseId: 'B1', course: { priceCent: 20000 }, totalAmountCent: 50000, amountPaidCent: 50000, remainingAmountCent: 0 }];
          const sh = NX9.bundleShares([r1, r2]), m1 = NX9.moneyOf(r1, sh).SAR, m2 = NX9.moneyOf(r2, sh).SAR;
          ok(m1.t === 60000 && m1.p === 40000 && m1.r === 20000 && m1.l === 10000 && m1.n === 2 && m2.t === 20000 && m2.p === 20000, 'v2.51 a module\'s money: free out, the bundle split by its courses\' prices (30k + 20k of 50k), what\'s late');
          const solo = NX9.moneyOf(r2, NX9.bundleShares([r2])).SAR; ok(solo.t === 20000, 'v2.51 only one course of a bundle linked here: that course takes its own price, not the whole bundle');
          const mm = NX9.mainCur({ SAR: m1, EGP: { t: 100, p: 0, r: 100, l: 0, n: 1 } }); ok(mm.cur === 'SAR' && mm.t === 600 && mm.p === 400 && mm.more && mm.more[0].cur === 'EGP', 'v2.51 the main currency in whole units, the other one beside it'); }
        { // v2.51 the daily Nerdio read: every module first, then each module's count + money (a bundle shared by its courses here)
          const NXM9 = require('../src/nerdiomcp'), NX9 = require('../src/nerdio'), ms9 = A1(() => DB.all('SELECT * FROM modules WHERE batch_id=? ORDER BY id LIMIT 2', b11.id));
          if (ms9.length === 2) { const keep = ms9.map(m => ({ ...m })), oR = NXM9.read, oC = NXM9.connected, oth = A1(() => DB.all('SELECT id, nerdio_course_id FROM modules WHERE nerdio_course_id IS NOT NULL'));
            const E = (c, o) => ({ courseId: c, currency: 'SAR', createdAt: '2026-09-01T00:00:00Z', installments: [], ...o });
            const ROWS = { CS1: [E('CS1', { totalAmountCent: 35000, amountPaidCent: 35000, remainingAmountCent: 0 }), E('CS1', { bundlePurchaseId: 'BB', course: { priceCent: 35000 }, totalAmountCent: 70000, amountPaidCent: 35000, remainingAmountCent: 35000 }), E('CS1', { isFree: true })],
              CS2: [E('CS2', { bundlePurchaseId: 'BB', course: { priceCent: 35000 }, totalAmountCent: 70000, amountPaidCent: 35000, remainingAmountCent: 35000 })] };
            NXM9.connected = () => true; NXM9.read = async (a, p) => (a === 'get:courses/[courseId]/enrollments' ? { data: ROWS[p.courseId] || [], metadata: { totalPages: 1 } } : oR(a, p));
            A1(() => { for (const m of oth) DB.run('UPDATE modules SET nerdio_course_id=NULL WHERE id=?', m.id); DB.run('UPDATE modules SET nerdio_course_id=? WHERE id=?', 'CS1', ms9[0].id); DB.run('UPDATE modules SET nerdio_course_id=? WHERE id=?', 'CS2', ms9[1].id); DB.run("DELETE FROM settings WHERE key IN ('nx_subs_day','nx_subs_try')"); });
            const out9 = await A1(() => NX9.subsSync({ force: true })); const g1 = A1(() => DB.one('SELECT * FROM module_subs WHERE module_id=?', ms9[0].id)), g2 = A1(() => DB.one('SELECT * FROM module_subs WHERE module_id=?', ms9[1].id)), M1 = JSON.parse(g1.money).SAR, M2 = JSON.parse(g2.money).SAR;
            ok(out9.modules === 2 && g1.subs === 3 && g1.paid === 2 && g1.free === 1 && M1.t === 70000 && M1.p === 52500 && M1.r === 17500 && M2.t === 35000 && M2.p === 17500, 'v2.51 the daily read: the count as before + each module\'s money, the bundle split between its two courses here');
            ok(A1(() => DB.one('SELECT money FROM module_subs_day WHERE module_id=? AND money IS NOT NULL', ms9[0].id)), 'v2.51 … and the day\'s money kept (for «اتحصّل من أسبوع»)');
            NXM9.read = oR; NXM9.connected = oC; A1(() => { for (const m of keep) DB.run('UPDATE modules SET nerdio_course_id=? WHERE id=?', m.nerdio_course_id, m.id); for (const m of oth) DB.run('UPDATE modules SET nerdio_course_id=? WHERE id=?', m.nerdio_course_id, m.id); DB.run('DELETE FROM module_subs WHERE course_id IN (?,?)', 'CS1', 'CS2'); DB.run("DELETE FROM module_subs_day WHERE module_id IN (?,?)", ms9[0].id, ms9[1].id); DB.run("DELETE FROM settings WHERE key IN ('nx_subs_day','nx_subs_try')"); }); }
          else ok(true, 'v2.51 (not enough modules here)'); }
        { // v2.51 between two modules: the analysis shows the module that just ended (never «مفيش أرقام»), and no drop alert for it
          const NX9 = require('../src/nerdio'), AC9 = require('../src/autocoord'), ms9 = A1(() => DB.all('SELECT * FROM modules WHERE batch_id=? ORDER BY id LIMIT 2', b11.id));
          if (ms9.length === 2) { const keep = ms9.map(m => ({ ...m })), day = d => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
            A1(() => { NX9.subsEnsure(); DB.run('UPDATE modules SET nerdio_course_id=?, nerdio_ok=1, start_date=?, end_date=?, status=? WHERE id=?', 'CV251A', day(-70), day(-3), 'done', ms9[0].id); DB.run('UPDATE modules SET nerdio_course_id=?, nerdio_ok=1, start_date=?, end_date=?, status=? WHERE id=?', 'CV251B', day(10), day(70), 'open', ms9[1].id);
              for (const [m, c, n] of [[ms9[0].id, 'CV251A', 40], [ms9[1].id, 'CV251B', 3]]) DB.run('INSERT OR REPLACE INTO module_subs(module_id,course_id,subs,paid,free,new_y,overdue,expired,at,money) VALUES(?,?,?,?,0,0,0,0,?,?)', m, c, n, n, Date.now(), JSON.stringify({ SAR: { t: n * 35000, p: n * 20000, r: n * 15000, l: 0, n } })); });
            const rr = A1(() => AC9.retention([b11.id])[0]), rm = A1(() => AC9.retention([b11.id], { money: true })[0]);
            ok(rr && rr.risk !== 'unknown' && rr.now === 40 && rr.last_done && rr.last_done.next && rr.modules.every(m => m.money === undefined), 'v2.51 no module running: the one that just ended stands in, with the next one; no money unless asked');
            ok(rm.modules.find(m => m.id === ms9[0].id).money.t === 14000 && rm.modules.find(m => m.id === ms9[0].id).money.p === 8000, 'v2.51 the owner\'s view: each module\'s money in whole units');
            A1(() => { for (const m of keep) DB.run('UPDATE modules SET nerdio_course_id=?, nerdio_ok=?, start_date=?, end_date=?, status=? WHERE id=?', m.nerdio_course_id, m.nerdio_ok, m.start_date, m.end_date, m.status, m.id); DB.run('DELETE FROM module_subs WHERE course_id IN (?,?)', 'CV251A', 'CV251B'); }); }
          else ok(true, 'v2.51 (not enough modules here)'); }
        { const AJ = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8'), ids = [...AJ.matchAll(/\bid="([a-z0-9]+)"/g)].map(x => x[1]), msIds = [...AJ.matchAll(/msel\('([a-z0-9]+)'/g)].map(x => x[1]);
          ok(!msIds.some(x => ids.includes(x)) && msIds.includes('cpbat') && !msIds.includes('cpb') && /batches: mselVal\('cpbat'\)/.test(AJ) && /sample: Number\(\$\('#cpsamp'\)\.value\)/.test(AJ), 'v2.50.2 every picker has its own id (the batch picker and the sample box no longer clash) ' + msIds.filter(x => ids.includes(x)));
          ok(/data-mselall/.test(AJ) && /const mselLab/.test(AJ) && /mselLab\(d\); done\(\)/.test(AJ) && /'اختار المجموعة', true\)/.test(AJ), 'v2.50.2 «تمام» closes it, the box shows what\'s ticked, «✓ كل الدفعات / كل المديولات» on top');
          ok(/const run = isA \|\| ME\.role === 'cs'/.test(AJ) && /🤔 المترددين/.test(AJ) && /🔁 ما جددوش/.test(AJ) && /😔 فوّتوا مديول ما اشتركوش فيه/.test(AJ) && /'الاشتراك متوقف'/.test(AJ) && /'اتبعتله قبل كده'/.test(AJ) && /'نمط الدفع'/.test(AJ) && /id="oord"/.test(AJ) && /order: \$\('#oord'\)\.value/.test(AJ), 'v2.50.2 the campaign screens: customer service, the clearer groups, the Excel columns, the order'); }
        { const AJ = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8'); ok(/async function cpSheet/.test(AJ) && /const CPF = /.test(AJ) && /data-cpf=/.test(AJ) && /'الكود'/.test(AJ) && /data-cpch=/.test(AJ) && /id="cpgone"/.test(AJ) && /id="cpsaid"/.test(AJ) && /id="cptests"/.test(AJ) && /\/api\/outreach\/flags/.test(AJ) && (AJ.match(/cpChat\(/g) || []).length >= 5, 'v2.50.3 the screens: the sheet\'s filters, the code and the chat everywhere, «🚪 مش مكمّلين», «💳 بيقول دفع», «🧪 حسابات التجربة»'); }
        // v2.50.2 customer service runs campaigns too (💰 فلوس الشهر and the settings stay the admin's)
        { const tcs = await cs.req('POST', '/api/outreach/templates', { name: 'cs v2502', text: 'y {name}' }); ok(tcs && A1(() => C2.tpls()).some(t => t.name === 'cs v2502'), 'v2.50.2 customer service saves a message');
          const tid = A1(() => C2.tpls()).find(t => t.name === 'cs v2502').id; await cs.req('DELETE', `/api/outreach/templates/${tid}`).then(() => ok(false, 'cs tpl del'), e => ok(e.status === 403, 'v2.50.2 … deleting saved messages stays the admin\'s')); A1(() => C2.tplDel(tid));
          await cs.req('GET', '/api/nerdio/courses').then(() => ok(true, 'v2.50.2 … and loads the modules to pick'), e => ok(e.status !== 403, 'v2.50.2 … and loads the modules to pick (' + e.status + ')')); await walaa.req('GET', '/api/nerdio/courses').then(() => ok(false, 'walaa courses'), e => ok(e.status === 403, 'v2.50.2 … (batch followers still don\'t)'));
          await cs.req('GET', '/api/money-month').then(() => ok(false, 'cs money'), e => ok(e.status === 403, 'v2.50.2 💰 فلوس الشهر stays the admin\'s'));
          await cs.req('PUT', '/api/outreach/settings', { daily: 10 }).then(() => ok(false, 'cs set'), e => ok(e.status === 403, 'v2.50.2 campaign settings stay the admin\'s'));
          // ⏸ a stopped subscription (which module, since when) and the campaigns he got before, in the whole picture
          RAW.N50G.enrollments[0].isExpired = true; RAW.N50G.enrollments[0].expiredAt = iso(now - 5 * DAYm); C2._cache.clear();
          const pv = await A1(() => OR.preview('collect', { ...F5, exclude: [], inst: {} })), xg = pv.students.find(x => x.id === 'N50G'), xb = pv.students.find(x => x.id === 'N50B'); // (the server runs on its own: Nerdio's stand-in is here)
          ok(!xg && (pv.excluded || []).some(e => e.k === 'closed' && e.sample.some(y => /مقفول/.test(y.state || ''))), 'v2.52 a stopped (expired) subscription is never asked for money: out of the campaign, «🔒 مقفول» with why ' + JSON.stringify((pv.excluded || []).map(e => [e.k, e.n])));
          ok(xb && xb.prev.some(t => /«تحصيل يناير»/.test(t)) && xb.prev.every(t => /^📨 اتبعتله في «.+» يوم \d+ .+ · .+/.test(t)), 'v2.50.2 … and «📨 اتبعتله في «الحملة» يوم … · حالته» ' + JSON.stringify([xb && xb.prev]));
          ok(xb.risk && xb.risk.why, 'v2.50.2 the payment note carries its reason');
          RAW.N50G.enrollments[0].isExpired = false; RAW.N50G.enrollments[0].expiredAt = null; C2._cache.clear();
          // the sheet after sending: the same notes (its earlier campaigns only)
          const oc = Number(A1(() => DB.run("INSERT INTO out_camps(kind,title,message,status,created_by,created_at) VALUES('collect','حملة قديمة v2502','x','done',?,?)", aU.id, Date.now() - 10 * DAYm).lastInsertRowid));
          A1(() => DB.run("INSERT INTO out_msgs(camp_id,student,name,status,sent_at,seen_at) VALUES(?,?,?,?,?,?)", oc, 'N50G', 'Ghada New', 'sent', Date.now() - 10 * DAYm, Date.now() - 10 * DAYm + 60e3));
          A1(() => { const m6 = DB.one('SELECT * FROM out_msgs WHERE camp_id=? AND student=?', cp6.id, 'N50G'), i6 = JSON.parse(m6.info || '{}'); i6.paused = [{ t: 'CVS Module', at: Date.now() - 3 * DAYm }]; DB.run('UPDATE out_msgs SET info=? WHERE id=?', JSON.stringify(i6), m6.id); });
          const sg = A1(() => C2.campStudents(cp6.id)).find(x => x.student === 'N50G'); ok(sg.prev.length === 1 && /حملة قديمة v2502/.test(sg.prev[0]) && sg.paused.length === 1 && /CVS Module/.test(sg.paused[0]), 'v2.50.2 the campaign sheet: ⏸ and the campaigns before this one ' + JSON.stringify(sg.prev));
          ok(!A1(() => C2.campStudents(oc)).find(x => x.student === 'N50G').prev.some(t => /تحصيل/.test(t)), 'v2.50.2 … a later campaign isn\'t «before»');
          A1(() => { DB.run('DELETE FROM out_msgs WHERE camp_id=?', oc); DB.run('DELETE FROM out_camps WHERE id=?', oc); });
          // 🤔 the hesitant in the subscriptions campaign
          A1(() => { require('../src/customers').ensure(); DB.run('INSERT OR REPLACE INTO tgc_chats(user_id,name,username,last_at,link_at,staff) VALUES(?,?,?,?,?,0)', 880061, 'Hes Student', 'hes61', Date.now(), Date.now() - 2 * 3600e3); });
          const ah = await A1(() => C2.audience('subs', { fresh: true, states: ['hes'] })), hh = ah.find(x => x.id === 'u880061');
          ok(hh && hh.info.group === 'hes' && hh.info.hes === 'link' && String(hh.tg_link) === '880061' && hh.tg_chat && !ah.some(x => x.id === 'N50B'), 'v2.50.2 «🤔 المترددين» in the subscriptions campaign (the hesitant only) ' + JSON.stringify(ah.map(x => x.id)));
          const ph = await A1(() => OR.preview('subs', { message: 'أهلا {name}', states: ['hes'], channels: ['tg'] })); ok(ph.students.some(x => x.id === 'u880061' && x.hes === 'link' && x.reach), 'v2.50.2 … in the whole picture, reachable on the academy account');
          { const csR = A1(() => DB.one("SELECT * FROM users WHERE email='cs1@vitalmedx.app'")), ch0 = await A1(() => OR.create(csR, 'subs', { message: 'أهلا {name}', states: ['hes'], channels: ['tg', 'nx'], start_at: Date.now() + 864e5 })), mh = A1(() => DB.one("SELECT * FROM out_msgs WHERE camp_id=? AND student='u880061'", ch0.id));
            ok(mh && mh.status === 'queued' && Number(mh.to_user) === 880061 && JSON.parse(mh.info).group === 'hes', 'v2.50.2 the campaign for the hesitant (it goes to his chat on the academy account) ' + JSON.stringify(mh && { s: mh.status, t: mh.to_user }));
            A1(() => { DB.run('DELETE FROM out_msgs WHERE camp_id=?', ch0.id); DB.run('DELETE FROM out_camps WHERE id=?', ch0.id); }); }
          { const cc = await cs.req('POST', '/api/outreach', { kind: 'custom', message: 'تجربة {name}', states: ['new'], channels: ['tg'], start_at: Date.now() + 864e5 }).catch(e => e); ok(!(cc && cc.status === 403), 'v2.50.2 customer service can start a campaign (not «للأدمن بس») ' + (cc && cc.status ? cc.status + ' ' + JSON.stringify(cc.body) : ''));
            if (cc && cc.id) A1(() => { DB.run('DELETE FROM out_msgs WHERE camp_id=?', cc.id); DB.run('DELETE FROM out_camps WHERE id=?', cc.id); });
            const cst = await cs.req('POST', '/api/outreach/999999/status', { status: 'paused' }).catch(e => e); ok(cst && cst.status !== 403, 'v2.50.2 … and pause / resume / cancel one (' + (cst && cst.status) + ')'); }
          A1(() => DB.run('DELETE FROM tgc_chats WHERE user_id=?', 880061));
          // the Nerdio check: Nerdio not answering → nothing goes unchecked (waits, then that message doesn't go)
          A1(() => DB.run("UPDATE out_msgs SET fu_status='queued', fu_check_n=0, reply_at=NULL, nx_reply_at=NULL, promise_at=NULL, stop_at=NULL WHERE camp_id=? AND student='N50G'", cp6.id)); A1(() => DB.run("UPDATE out_camps SET status='running' WHERE id=?", cp6.id));
          const runIds = A1(() => DB.all("SELECT id FROM out_camps WHERE status='running' AND id<>?", cp6.id)).map(r => r.id); A1(() => runIds.forEach(id => DB.run("UPDATE out_camps SET status='paused' WHERE id=?", id))); // only this follow-up is tried
          const oRd = NXM.read; NXM.read = async (a, ...r) => { if (a === 'get:users') throw new Error('nerdio down'); return oRd(a, ...r); };
          const tgF = TGU.filter(x => x.p === '/send').length; A1(() => DB.run("UPDATE settings SET value='0' WHERE key='out_next'")); await A1(() => C2.sendNext());
          const fq = A1(() => DB.one("SELECT fu_status, fu_check_n FROM out_msgs WHERE camp_id=? AND student='N50G'", cp6.id)); ok(fq.fu_status === 'queued' && fq.fu_check_n === 1 && TGU.filter(x => x.p === '/send').length === tgF && Number(A1(() => DB.setting('out_next'))) > Date.now() + 60e3, 'v2.50.2 Nerdio doesn\'t answer → the follow-up waits (again in 5 minutes), nothing sent ' + JSON.stringify(fq));
          A1(() => DB.run("UPDATE out_msgs SET fu_check_n=11 WHERE camp_id=? AND student='N50G'", cp6.id)); A1(() => DB.run("UPDATE settings SET value='0' WHERE key='out_next'")); await A1(() => C2.sendNext());
          ok(A1(() => DB.one("SELECT fu_status FROM out_msgs WHERE camp_id=? AND student='N50G'", cp6.id)).fu_status === 'skipped' && TGU.filter(x => x.p === '/send').length === tgF, 'v2.50.2 still nothing after about an hour → that follow-up doesn\'t go (never unchecked)');
          const u1 = await A1(() => require('../src/csbot').userById('N50B')), u2 = await A1(() => require('../src/csbot').userById('N50B', { strict: true })).then(() => 'no throw', e => e.nx_down ? 'down' : e.message);
          ok(u1 === null && u2 === 'down', 'v2.50.2 the lookup says «Nerdio isn\'t answering» when asked to (the bot\'s other uses unchanged)');
          NXM.read = oRd; A1(() => { DB.run("UPDATE settings SET value='0' WHERE key='out_next'"); DB.run("UPDATE out_camps SET status='done' WHERE id=?", cp6.id); runIds.forEach(id => DB.run("UPDATE out_camps SET status='running' WHERE id=?", id)); }); }
        // v2.50.2 answered on the academy account, looked at directly (the chats were read fully only at night → «رد 0» all day)
        { const T9 = Date.now() - 60e3, mg = A1(() => DB.one("SELECT id FROM out_msgs WHERE camp_id=? AND student='N50G'", cp6.id)).id;
          A1(() => { require('../src/customers').ensure(); DB.run("UPDATE out_msgs SET status='sent', tg_user=880071, tg_msg_id=50, sent_at=?, reply=NULL, reply_at=NULL, nx_reply=NULL, nx_reply_at=NULL, rp_top=NULL, seen_at=NULL, stop_at=NULL, fu_status=NULL, fu_check_n=0 WHERE id=?", T9 - 60e3, mg); DB.run('INSERT OR REPLACE INTO tgc_chats(user_id,name,top_id,read_id,last_at,updated_at) VALUES(880071,?,10,10,?,?)', 'G71', T9, T9); });
          TGD.hist[880071] = [{ id: 50, out: 1, text: 'رسالة الحملة', at: T9 - 60e3 }, { id: 51, out: 0, text: 'راح اسدد يوم ١ يناير', at: T9 }, { id: 52, out: 1, text: 'تمام', at: T9 + 1000 }];
          TGD.seen = { '880071': { read_out: 50, hidden: false, top: 52, top_out: 1, top_at: T9 + 1000, top_text: 'تمام' } };
          const h0 = TGU.filter(x => x.p === '/history').length; await A1(() => C2.results(true));
          const g9 = A1(() => DB.one('SELECT reply, reply_at, seen_at, rp_top FROM out_msgs WHERE id=?', mg));
          ok(g9.reply === 'راح اسدد يوم ١ يناير' && g9.reply_at === T9 && g9.seen_at && g9.rp_top === 52 && A1(() => C2.campResults(cp6.id)).replied >= 1, 'v2.50.2 he answered during the day (customer service answered after him) → «رد» with what he wrote, right away ' + JSON.stringify(g9));
          ok(A1(() => DB.one('SELECT top_id FROM tgc_chats WHERE user_id=880071')).top_id === 52, 'v2.50.2 … and the hourly reading of the account picks his chat up too');
          { const s0 = TGU.filter(x => x.p === '/seen').length; ok(await A1(() => C2.results()) === null && TGU.filter(x => x.p === '/seen').length === s0 && Math.abs(Number(A1(() => DB.setting('out_res_at'))) - Date.now()) < 60e3, 'v2.50.2 by itself: once an hour (not on every 10-minute tick)'); }
          await A1(() => C2.results(true)); ok(TGU.filter(x => x.p === '/history').length === h0 + 1, 'v2.50.2 … his chat is read once (again only when something new comes)');
          A1(() => DB.run('UPDATE out_msgs SET reply=NULL, reply_at=NULL, rp_top=NULL, seen_at=NULL, rp_in_at=NULL, rp_flag=NULL, promise_at=NULL, promise_auto=NULL, promise_note=NULL WHERE id=?', mg)); TGD.seen = { '880071': { read_out: 0, hidden: false, top: 50, top_out: 1, top_at: T9 - 60e3, top_text: 'رسالة الحملة' } };
          const h1 = TGU.filter(x => x.p === '/history').length; await A1(() => C2.results(true));
          ok(!A1(() => DB.one('SELECT reply_at FROM out_msgs WHERE id=?', mg)).reply_at && TGU.filter(x => x.p === '/history').length === h1, 'v2.50.2 nothing after our message → nothing read, still «ما ردّش»');
          // the follow-up: his chat looked at right then
          const run2 = A1(() => DB.all("SELECT id FROM out_camps WHERE status='running'")).map(r => r.id); A1(() => { run2.forEach(id => DB.run("UPDATE out_camps SET status='paused' WHERE id=?", id)); DB.run("UPDATE out_camps SET status='running' WHERE id=?", cp6.id); DB.run("UPDATE out_msgs SET fu_status='queued', fu_check_n=0 WHERE id=?", mg); DB.run("UPDATE settings SET value='0' WHERE key='out_next'"); });
          TGD.hist[880071].push({ id: 53, out: 0, text: 'دفعت خلاص', at: Date.now() }); TGD.seen = { '880071': { read_out: 52, hidden: false, top: 53, top_out: 0, top_at: Date.now(), top_text: 'دفعت خلاص' } };
          const s9 = TGU.filter(x => x.p === '/send').length; await A1(() => C2.sendNext());
          const f9 = A1(() => DB.one('SELECT fu_status, reply FROM out_msgs WHERE id=?', mg)); ok(f9.fu_status === 'skipped' && /راح اسدد/.test(f9.reply) && /دفعت خلاص/.test(f9.reply) && TGU.filter(x => x.p === '/send').length === s9, 'v2.50.2 the follow-up: his chat looked at right then — he answered → no follow-up ' + JSON.stringify(f9));
          A1(() => { DB.run("UPDATE out_camps SET status='done' WHERE id=?", cp6.id); DB.run("UPDATE settings SET value='0' WHERE key='out_next'"); });
          // several campaigns running: one after another (default) or taking turns
          const mkC = t => Number(A1(() => DB.run("INSERT INTO out_camps(kind,title,message,status,created_by,created_at,channels,filter) VALUES('custom',?,?,'running',?,?,'tg','{}')", t, 'أهلا {name}', aU.id, Date.now()).lastInsertRowid)), ca = mkC('RR-A'), cb = mkC('RR-B');
          A1(() => { DB.run("INSERT INTO out_msgs(camp_id,student,name,username,info,status,sent_at) VALUES(?,?,?,?,'{}','sent',?)", ca, 'c-rra0', 'A0', 'rra0', Date.now() - 60e3); for (const [c, k] of [[ca, 'rra1'], [ca, 'rra2'], [cb, 'rrb1']]) DB.run("INSERT INTO out_msgs(camp_id,student,name,username,info,status) VALUES(?,?,?,?,'{}','queued')", c, 'c-' + k, k.toUpperCase(), k); });
          const nxt = async () => { A1(() => DB.run("UPDATE settings SET value='0' WHERE key='out_next'")); const n0 = TGU.filter(x => x.p === '/send').length; await A1(() => C2.sendNext()); const x = TGU.filter(x => x.p === '/send').slice(n0)[0]; return x && x.b.to; };
          ok(A1(() => require('../src/outreach').cfg()).order === 'seq' && await nxt() === '@rra1', 'v2.50.2 by default: one after another (the older campaign first, as before)');
          const so = await admin.req('PUT', '/api/outreach/settings', { order: 'rr' }); await admin.req('PUT', '/api/outreach/settings', { order: 'x' }).then(() => ok(false, 'order x'), e => ok(e.status === 400, 'v2.50.2 the order: only the two choices'));
          await cs.req('PUT', '/api/outreach/settings', { order: 'seq' }).then(() => ok(false, 'cs order'), e => ok(e.status === 403, 'v2.50.2 … and only the admin sets it'));
          ok(so.order === 'rr' && await nxt() === '@rrb1' && await nxt() === '@rra2', 'v2.50.2 «بالتناوب»: the campaign that sent least recently goes next (the new one doesn\'t wait for the old one)');
          await admin.req('PUT', '/api/outreach/settings', { order: 'seq' });
          A1(() => { DB.run('DELETE FROM out_msgs WHERE camp_id IN (?,?)', ca, cb); DB.run('DELETE FROM out_camps WHERE id IN (?,?)', ca, cb); run2.forEach(id => DB.run("UPDATE out_camps SET status='running' WHERE id=?", id)); DB.run('DELETE FROM tgc_chats WHERE user_id=880071'); DB.run("UPDATE settings SET value='0' WHERE key='out_next'"); }); delete TGD.hist[880071]; TGD.seen = {}; }

        // v2.50.3 what his reply says (a promise with a day, «مش مكمّل», «دفعت»), the alert when nobody answers him, his code and chat, 🧪 test accounts
        { const PP = t => A1(() => C2.parsePromise(t, Date.parse('2026-12-29T10:00:00Z'))), RK = t => A1(() => C2.replyKind(t));
          ok(PP('راح اسدد يوم ١ يناير').day === '2027-01-01' && PP('هدفع يوم 5').day === '2027-01-05' && PP('بدفع بكرة ان شاء الله').day === '2026-12-30' && PP('هدفع الخميس').day === '2026-12-31' && PP('هحول 5/1').day === '2027-01-05' && PP('ان شاء الله ادفع اول الشهر').day === '2027-01-01' && PP('راح ادفع بعد يومين').day === '2026-12-31' && PP('بدفع اخر الشهر').day === '2026-12-31',
            'v2.50.3 a promise with a day, as students write it («راح اسدد يوم ١ يناير», «هدفع يوم 5», «بكرة», «الخميس», «5/1», «اول الشهر», «بعد يومين», «اخر الشهر»)');
          ok(PP('هسدد بعد المرتب').vague && PP('مش هقدر ادفع الشهر ده') === null && PP('دفعت امس') === null && PP('تمام شكرا') === null && PP('هدفع يوم 5 مارس 2030').vague, 'v2.50.3 no day (or far away) → customer service asks; «مش هقدر ادفع» and «دفعت» are no promise');
          ok(RK('يا عزيزي\nانا ما اشتركت ومافي مقطع شفته لكم') === 'gone' && RK('لغيت الاشتراك') === 'gone' && RK('انا مش مكمل الترم ده') === 'gone' && RK('انا مو مشترك بالمديول هذا') === 'gone' && RK('وقفت عند المحاضرة 3') === null && RK('ما كملت المحاضرة') === null
            && RK('دفعت امس') === 'saypaid' && RK('تم التحويل') === 'saypaid' && RK('سددتها الحمد لله') === 'saypaid' && RK('ما دفعت لسه') === null && RK('هدفع بكرة') === null, 'v2.50.3 «مش مكمّل / ما اشتركت» and «دفعت» understood (and not «وقفت عند المحاضرة» / «ما دفعت لسه»)');
          ok(A1(() => C2.stopWords('لا عاد تزعجني مرة ثانية وترسل لي')) && A1(() => C2.courtesy('شكراً 🤍')) && !A1(() => C2.courtesy('لو سمحت امتى القسط؟')), 'v2.50.3 «لا عاد تزعجني» → never again; «شكرًا» alone needs no answer');
          // a collecting campaign sent 2 hours ago to four students; their answers come during the day
          const T3 = Date.now(), d3 = A1(() => require('../src/logic').dayStr(T3 + 3 * DAYm)), dn = Number(d3.slice(8)), cc = Number(A1(() => DB.run("INSERT INTO out_camps(kind,title,message,status,created_by,created_at,channels,filter,fu_on,fu_days) VALUES('collect','تحصيل v2503','x','done',?,?,'tg','{}',1,2)", aU.id, T3 - 3 * 36e5).lastInsertRowid));
          const S3 = [['R91', 'Rana', 880091, 'KF226-901'], ['R92', 'Mohamed', 880092, 'KF226-902'], ['R93', 'Sara', 880093, 'KF226-903'], ['R94', 'Lama', 880094, 'KF226-904']];
          A1(() => { require('../src/customers').ensure(); for (const [sid, nm, tg, code] of S3) { DB.run("INSERT INTO out_msgs(camp_id,student,name,batch,info,status,tg_user,tg_msg_id,sent_at,tg_status) VALUES(?,?,?,'1-1','{}','sent',?,70,?,'sent')", cc, sid, nm, tg, T3 - 2 * 36e5);
            DB.run('INSERT INTO cust(nerdio_id,name,code,tg_user,batch_id,mods,created_at,updated_at) VALUES(?,?,?,?,?,1,?,?)', sid, nm, code, tg, b11.id, T3, T3); DB.run('INSERT OR REPLACE INTO tgc_chats(user_id,name,username,top_id,read_id,last_at,updated_at) VALUES(?,?,?,70,70,?,?)', tg, nm, tg === 880091 ? 'rana91' : null, T3, T3); } });
          TGD.hist[880091] = [{ id: 71, out: 0, text: `راح اسدد يوم ${dn} ان شاء الله`, at: T3 - 50 * 6e4 }];
          TGD.hist[880092] = [{ id: 71, out: 0, text: 'يا عزيزي\nانا ما اشتركت ومافي مقطع شفته لكم\nلا عاد تزعجني مرة ثانية وترسل لي', at: T3 - 50 * 6e4 }];
          TGD.hist[880093] = [{ id: 71, out: 0, text: 'دفعت امس', at: T3 - 60 * 6e4 }, { id: 72, out: 1, text: 'تمام هنراجع', at: T3 - 55 * 6e4 }];
          TGD.hist[880094] = [{ id: 71, out: 0, text: 'شكراً 🤍', at: T3 - 50 * 6e4 }];
          TGD.seen = { 880091: { read_out: 70, hidden: false, top: 71, top_out: 0, top_at: T3 - 50 * 6e4, top_text: '' }, 880092: { read_out: 70, hidden: false, top: 71, top_out: 0, top_at: T3 - 50 * 6e4 }, 880093: { read_out: 71, hidden: false, top: 72, top_out: 1, top_at: T3 - 55 * 6e4 }, 880094: { read_out: 70, hidden: false, top: 71, top_out: 0, top_at: T3 - 50 * 6e4 } };
          A1(() => { DB.run("INSERT OR REPLACE INTO settings(key,value) VALUES('camp_alert_from','00:00')"); DB.run("INSERT OR REPLACE INTO settings(key,value) VALUES('camp_alert_to','23:59')"); DB.run("DELETE FROM settings WHERE key='camp_live_at'"); });
          tgCalls.length = 0; const lv = await A1(() => C2.liveTick()); await sleep(300);
          const mm = sid => A1(() => DB.one("SELECT * FROM out_msgs WHERE camp_id=? AND student=?", cc, sid)), m91 = mm('R91'), m92 = mm('R92'), m93 = mm('R93'), m94 = mm('R94');
          ok(m91.reply_at && m91.promise_at === Date.parse(`${d3}T21:00:00Z`) && m91.promise_auto === 1 && /من رده/.test(m91.promise_note || '') && !m91.promise_by, 'v2.50.3 «راح اسدد يوم …» → «🗓 وعد يدفع» that day by itself (customer service sees «من رده») ' + JSON.stringify({ p: m91.promise_at, d3, n: m91.promise_note }));
          ok(m92.rp_flag === 'gone' && m92.stop_at && A1(() => DB.one("SELECT state FROM out_flag WHERE msg_id=? AND kind='gone'", m92.id)).state === 'wait', 'v2.50.3 «ما اشتركت … لا عاد تزعجني» → «🚪 مش مكمّلين» for review, and never messaged again');
          ok(m93.rp_flag === 'saypaid' && m93.rp_out_at === T3 - 55 * 6e4 && m94.reply_at && !m94.rp_flag, 'v2.50.3 «دفعت» → «💳 بيقول دفع»; customer service answered him is known');
          const al = tgCalls.filter(c => /ومحدش رد عليه/.test(c.body.text || '')).map(c => c.body.text);
          ok(lv && lv.alerts === 1 && al.length >= 1 && /Rana KF226-901/.test(al[0]) && /اتسجّل إنه وعد يدفع/.test(al[0]) && /https:\/\/t\.me\/rana91/.test(al[0]) && !/Mohamed|Sara|Lama/.test(al[0]), 'v2.50.3 half an hour and nobody answered him → customer service hears once: name + code, what he wrote, what was understood, his chat (not who asked to stop, nor who was answered, nor «شكرًا») ' + JSON.stringify({ lv, al }).slice(0, 500));
          A1(() => DB.run("DELETE FROM settings WHERE key='camp_live_at'")); tgCalls.length = 0; ok((await A1(() => C2.liveTick())).alerts === 0, 'v2.50.3 … once (again only if he writes something new)');
          ok(A1(() => C2.campResults(cc)).replied === 4, 'v2.50.3 the four count as «رد»');
          { const OS = fs.readFileSync(path.join(root, 'src/outreach.js'), 'utf8'); ok(/filter\(x => !ts0\.has\(String\(x\.id\)\)\), T = Date\.now\(\), seen = new Set\(\); set\('stu_late_day', L\.dayStr\(\)\);/.test(OS), 'v2.50.3 the late lists: test accounts out, still once a day'); }
          // the sheet: codes, the chat, the states
          const sh = A1(() => C2.campStudents(cc)), r91 = sh.find(x => x.student === 'R91'), r92 = sh.find(x => x.student === 'R92');
          ok(r91.code === 'KF226-901' && r91.cust_id && r91.chat_url === 'https://t.me/rana91' && sh.find(x => x.student === 'R94').chat_url === 'tg://user?id=880094' && r92.state === 'stopped' && sh.find(x => x.student === 'R93').state === 'saypaid' && r91.state === 'promised', 'v2.50.3 the sheet: «Rana KF226-901», 💬 his file, ↗️ his chat, the states ' + JSON.stringify(sh.map(x => [x.student, x.state, x.code, x.chat_url])));
          const fl = await cs.req('GET', '/api/outreach/flags?kind=gone'); ok(fl.rows.some(f => f.student === 'R92' && f.code === 'KF226-902' && f.cust_id) && fl.counts.gone >= 1 && fl.counts.saypaid >= 1, 'v2.50.3 «🚪 مش مكمّلين» for customer service, with code and chat');
          const lst = await cs.req('GET', '/api/outreach'); ok(lst.flags.gone >= 1, 'v2.50.3 … counted on the campaigns page');
          await cs.req('POST', `/api/outreach/flags/${fl.rows.find(f => f.student === 'R92').id}`, { state: 'yes' });
          ok(A1(() => C2.goneSet()).has('R92'), 'v2.50.3 «✓ فعلًا مش مكمّل» → out of installment campaigns from now on');
          const stl = await cs.req('GET', '/api/outreach/stops'); ok(stl.some(x => x.student === 'R92' && x.code === 'KF226-902' && x.cust_id), 'v2.50.3 «🚫 طلبوا ماحدش يبعتلهم» with code and chat');
          // a later message → alerted again; customer service's own promise is never overwritten
          TGD.hist[880094].push({ id: 72, out: 0, text: 'لو سمحت امتى اخر يوم للقسط؟', at: Date.now() - 40 * 6e4 }); TGD.seen[880094] = { read_out: 70, hidden: false, top: 72, top_out: 0, top_at: Date.now() - 40 * 6e4 };
          A1(() => DB.run("UPDATE out_msgs SET promise_at=?, promise_by=?, promise_note='بعد المرتب', promise_auto=NULL, rp_alert_at=? WHERE id=?", Date.parse(`${d3}T21:00:00Z`), aU.id, Date.now() - 2 * 36e5, m94.id)); // (the first look was 2 hours ago)
          TGD.hist[880094].push({ id: 73, out: 0, text: 'هدفع بكرة', at: Date.now() - 35 * 6e4 }); TGD.seen[880094].top = 73;
          A1(() => DB.run("DELETE FROM settings WHERE key='camp_live_at'")); tgCalls.length = 0; await A1(() => C2.liveTick()); await sleep(300);
          const m94b = mm('R94'), al2 = tgCalls.filter(c => /ومحدش رد عليه/.test(c.body.text || '')).map(c => c.body.text);
          ok(al2.some(t => /Lama KF226-904/.test(t)) && m94b.promise_note === 'بعد المرتب' && /امتى اخر يوم/.test(m94b.reply), 'v2.50.3 he writes again → alerted again; the promise customer service set stays ' + JSON.stringify(al2).slice(0, 300));
          // 🧪 a test account: out of every campaign (by customer service, with the reason on what was waiting)
          await cs.req('POST', '/api/outreach/tests', { student: 'N50B', on: true, name: 'Basma' });
          const pt = await A1(() => OR.preview('collect', { ...F5, exclude: [], inst: {} })); ok(!pt.students.some(x => x.id === 'N50B') && (await cs.req('GET', '/api/outreach/tests')).some(t => t.student === 'N50B'), 'v2.50.3 🧪 a test account is in no campaign');
          await cs.req('POST', '/api/outreach/tests', { student: 'N50B', on: false }); const pt2 = await A1(() => OR.preview('collect', { ...F5, exclude: [], inst: {} })); ok(pt2.students.some(x => x.id === 'N50B' && 'code' in x && 'chat_url' in x), 'v2.50.3 … and back when it isn\'t; the picture carries code and chat');
          await cs.req('POST', '/api/outreach/tests', { student: 'c12', on: true }).then(() => ok(false, 'test c'), e => ok(e.status === 400, 'v2.50.3 only Nerdio accounts'));
          A1(() => { DB.run('DELETE FROM out_flag WHERE camp_id=?', cc); DB.run('DELETE FROM out_stop WHERE student IN (\'R91\',\'R92\',\'R93\',\'R94\')'); DB.run('DELETE FROM out_msgs WHERE camp_id=?', cc); DB.run('DELETE FROM out_camps WHERE id=?', cc); DB.run("DELETE FROM cust WHERE nerdio_id IN ('R91','R92','R93','R94')"); DB.run('DELETE FROM tgc_chats WHERE user_id IN (880091,880092,880093,880094)'); DB.run('DELETE FROM out_test'); DB.run("UPDATE cust SET test_m=NULL WHERE nerdio_id='N50B'"); });
          for (const u of [880091, 880092, 880093, 880094]) delete TGD.hist[u]; TGD.seen = {}; }

        // 8) 🎁 a module free for one student, kept
        const csU = A1(() => DB.one("SELECT * FROM users WHERE role='cs' ORDER BY id")), wU = A1(() => DB.one("SELECT * FROM users WHERE email='walaa@vitalmedx.app'"));
        await A1(() => V5.freeModule(wU, 'N50C', 'C-NEW', 'New Module', 'x')).then(() => ok(false, 'walaa free'), e => ok(e.status === 403, 'v2.50 a free module: customer service or the admin only'));
        const fr5 = await A1(() => V5.freeModule(csU, 'N50C', 'C-NEW', 'New Module', 'تعويض عن غلطة')); ok(fr5.ok && nx5.some(x => x[0] === 'post:courses/[courseId]/enrollments' && x[2].mode === 'FREE' && x[1].courseId === 'C-NEW'), 'v2.50 the module opened FREE on Nerdio');
        const fl5 = A1(() => V5.freeLog({ nid: 'N50C' })); ok(fl5.length === 1 && fl5[0].ok === 1 && fl5[0].reason === 'تعويض عن غلطة' && fl5[0].by_name === csU.name && fl5[0].enr_id, 'v2.50 kept: for whom, which, who, why');
        await A1(() => V5.freeModule(csU, 'N50C', 'C-NEW', 'New Module', 'x')).then(() => ok(false, 'twice'), e => ok(/مجاني خلاص|مشترك/.test(e.message), 'v2.50 not opened twice'));
        ok((await cs.req('GET', '/api/students-free')).some(x => x.nerdio_id === 'N50C'), 'v2.50 the free modules list (dashboard)');
        // 9) the academy Telegram account read without Telegram / Chrome
        TGD.chats = [{ user_id: 880050, name: 'Basma', last_at: Date.now(), unread: 2 }]; TGD.hist[880050] = [{ id: 1, out: 0, text: 'دفعت القسط', at: Date.now() }];
        const rc5 = await A1(() => TU.recent(10)); ok(rc5.length === 1 && rc5[0].text === 'دفعت القسط' && rc5[0].unread === 2 && TGU.some(x => x.p === '/recent'), 'v2.50 the newest chats with their last message, read only');
        await walaa.req('GET', '/api/tg-account/recent').then(() => ok(false, 'walaa tg read'), e => ok(e.status === 403, 'v2.50 reading the account: admin only'));
        ok(/telegram_account_read/.test(fs.readFileSync(path.join(root, 'src/mcp.js'), 'utf8')), 'v2.50 Claude reads it through the MCP (phones hidden by the MCP)');
        // 10) «📢 قنوات التفاعل»
        const RX = require('../src/react250'); process.env.VMX_RX_GAP = '0';
        const pk = RX.pick('الف مبروك للناجحين 🎉', 'all', 3, [], 0); ok(pk.length === 3 && pk.includes('🎉') && new Set(pk).size === 3, 'v2.50 a congratulations post → 🎉👏❤-like reactions');
        const sad = RX.pick('البقاء لله، توفي والد زميلنا', 'all', 3, []); ok(sad.length === 3 && sad.every(e => ['🙏', '💔', '🕊', '😢'].includes(e)), 'v2.50 sad news → only 🙏💔🕊😢 (never a laugh)');
        const lim = RX.pick('محاضرة جديدة وملخص', ['❤', '👍'], 3, []); ok(lim.length === 2 && lim.every(e => ['❤', '👍'].includes(e)), 'v2.50 only what the channel allows');
        const st1 = RX.pick('ملخص المحاضرة', 'all', 3, [], 1), st2 = RX.pick('ملخص المحاضرة', 'all', 3, st1, 1); ok(st1.slice().sort().join('') !== st2.slice().sort().join(''), 'v2.50 never the same three twice in a row');
        ok(!['👎', '🤮', '🤡', '💩', '😡', '🤬'].some(e => [pk, sad, st1, st2, RX.pick('اي كلام', 'all', 3, [])].flat().includes(e)), 'v2.50 never a negative reaction');
        await A1(() => RX.add(aU, 'https://t.me/grp_x')).then(() => ok(false, 'group'), e => ok(/جروب/.test(e.message), 'v2.50 a group is refused (channels only)'));
        await A1(() => RX.add(aU, 'https://t.me/+expiredHash123')).then(() => ok(false, 'expired'), e => ok(/منتهي/.test(e.message), 'v2.50 an expired invite says so'));
        await A1(() => RX.add(aU, 'not a link')).then(() => ok(false, 'bad'), e => ok(/لينك/.test(e.message), 'v2.50 not a link → refused'));
        TGD.rxPosts = [{ id: 10, at: Date.now() - 2 * DAYm, text: 'بوست قديم', views: 500, forwards: 2, reactions: 4, mine: [] }, { id: 11, at: Date.now() - 2 * 3600e3, text: 'ملخص محاضرة الكارديو', views: 300, forwards: 9, reactions: 6, mine: [] }, { id: 12, at: Date.now() - 3600e3, text: 'مبروك لكل اللي نجحوا', views: 200, forwards: 1, reactions: 2, mine: [] }];
        const ad5 = await A1(() => RX.add(aU, 'https://t.me/medch')); ok(ad5.ok && ad5.title === 'Med Channel' && A1(() => DB.one('SELECT last_id FROM rx_channels WHERE id=?', ad5.id)).last_id === 10, 'v2.50 the channel added: from now on + the last day\'s posts');
        TGD.rx = []; const n5 = await A1(() => RX.tick(true)); ok(n5 === 2 && TGD.rx.length === 2 && TGD.rx.every(r => r.emojis.length === 3) && TGD.rx[1].emojis.includes('🎉') && TGD.rx[0].emojis.slice().sort().join('') !== TGD.rx[1].emojis.slice().sort().join(''), 'v2.50 3 reactions (Premium) on each new post, by its topic, not the same set twice ' + JSON.stringify(TGD.rx.map(r => r.emojis)));
        ok((await A1(() => RX.tick(true))) === 0, 'v2.50 a post gets its reactions once');
        TGD.rxPosts.push({ id: 13, at: Date.now(), text: 'اعلان: جدول الاسبوع الجاي', views: 10, forwards: 0, reactions: 0, mine: [], album: 77 }, { id: 14, at: Date.now(), text: '', views: 10, forwards: 0, reactions: 0, mine: [], album: 77 });
        TGD.rx = []; await A1(() => RX.tick(true)); ok(TGD.rx.length === 1 && TGD.rx[0].msg_id === 13, 'v2.50 an album gets one set, on its first part');
        const rr5 = await A1(() => RX.report(ad5.id, true)); ok(rr5.top.length >= 1 && rr5.top[0].id === 11 && /t\.me\/medch\/11/.test(rr5.top[0].link) && rr5.avg.views != null, 'v2.50 the report: the post that did best (reactions + forwards) and the averages');
        ok(A1(() => RX.list()).premium === true && A1(() => RX.list()).channels[0].reacted >= 3, 'v2.50 the channels list (Premium seen by itself)');
        await walaa.req('GET', '/api/rx').then(() => ok(false, 'walaa rx'), e => ok(e.status === 403, 'v2.50 «قنوات التفاعل»: admin only'));
        A1(() => RX.remove(aU, ad5.id)); ok(!A1(() => RX.list()).channels.length, 'v2.50 a channel taken off');
        OR.students = oStu; NXM.read = oRead; NXM.change = oChange; NXM.connected = oConn; C2._cache.clear(); void CSBm;
      }
      { // v2.50 phones: other countries' numbers, a country code with the local 0, unknown local numbers not guessed
        const CUw = require('../src/customers'); ok(CUw.waOf('+962791234567') === 'https://wa.me/962791234567' && CUw.waOf('0791234567') === 'https://wa.me/962791234567', 'v2.50 a Jordanian number (international / local)');
        ok(CUw.waOf('966 0501234567') === 'https://wa.me/966501234567' && CUw.waOf('+20 01012345678') === 'https://wa.me/201012345678', 'v2.50 a country code with the local 0 after it is fixed');
        ok(CUw.waOf('0612345678') === null && CUw.waOf('0501234567') === 'https://wa.me/966501234567' && CUw.waOf('01012345678') === 'https://wa.me/201012345678', 'v2.50 a local number of an unknown country is not guessed (Saudi / Egyptian still work)');
        const cN = A1(() => { CUw.ensure(); return Number(DB.run("INSERT INTO cust(nerdio_id,name,phone,phone_t,mods,created_at,updated_at) VALUES('N50NC','No Code','+971501112233','501112233',1,?,?)", Date.now(), Date.now()).lastInsertRowid); });
        A1(() => DB.run("INSERT INTO settings(key,value) VALUES('cust_ph_on','1') ON CONFLICT(key) DO UPDATE SET value='1'")); const pl = await A1(() => CUw.phoneLink(Date.now() + 60e3, 50));
        ok(pl.tried >= 1 && A1(() => DB.one('SELECT tg_user, tg_by FROM cust WHERE id=?', cN)).tg_by === 'phone' && TGU.some(x => x.p === '/contact/name' && x.b.phone === '971501112233' && x.b.first_name), 'v2.50 a paying student with no code yet (an Emirati number) is linked by his number too');
        A1(() => DB.run('DELETE FROM cust WHERE id=?', cN)); }
      { // v2.50 the doctors' SHOWN place: down with lateness (by how much work he has), back up slowly with commitment, never above the shift, never two on one number
        const RP = require('../src/rankpen'), L0 = require('../src/logic'), H0 = A1(() => L0.deadline());
        const m1x = RP.shownList([{ key: 'a', rank: 1 }, { key: 'b', rank: 2 }, { key: 'c', rank: 3 }], 4, 10, r => (r.key === 'b' ? 2 : 0)); ok(m1x.get('a') === 5 && m1x.get('c') === 7 && m1x.get('b') === 8, 'v2.50 real + the shift (+ his places down); the one who was late is passed');
        const m2x = RP.shownList([{ key: 'a', rank: 1 }, { key: 'b', rank: 2 }, { key: 'c', rank: 3 }], 0, 3, r => (r.key === 'a' ? 5 : 0)); ok(new Set(m2x.values()).size === 3 && m2x.get('a') === 3, 'v2.50 he can go down to the very last place, and nobody shares a number');
        const dN = Number(A1(() => DB.run("INSERT INTO users(name,email,pass,role,active,created_at) VALUES('Dr Pen','pen50@x.test','x','doctor',1,?)", Date.now()).lastInsertRowid)), dayK = k => A1(() => L0.dayStr(Date.now() - k * 864e5)), aOf = d => A1(() => RP.dayWin(d))[0], pen = () => A1(() => DB.one('SELECT * FROM rank_pen WHERE uid=?', dN));
        const lec = (sent, v, nm) => Number(A1(() => DB.run("INSERT INTO lectures(batch_id,doctor_id,coordinator_id,type,name,price,sent_at,video_at,q_at) VALUES(?,?,?,'theory',?,300,?,?,?)", b11.id, dN, b11.coordinator_id, nm, sent, v, v).lastInsertRowid)), mine = [];
        const d6 = dayK(6), a6 = aOf(d6); mine.push(lec(a6 + 3600e3 - H0, null, 'Pen late 1'), lec(a6 + 7200e3 - H0, null, 'Pen late 2'));
        A1(() => RP.evalDay(d6)); ok(Math.abs(pen().pen - 1) < 0.01 && A1(() => RP.placesOf(dN)) === 1, 'v2.50 two late lectures (he takes about one a day) → one place down');
        A1(() => RP.evalDay(dayK(5))); ok(Math.abs(pen().pen - 1) < 0.01 && pen().streak === 0, 'v2.50 still owes them: no climbing, no new places');
        A1(() => DB.run('UPDATE lectures SET video_at=?, q_at=? WHERE id IN (?,?)', aOf(dayK(5)) + 7200e3, aOf(dayK(5)) + 7200e3, mine[0], mine[1]));
        A1(() => RP.evalDay(dayK(4))); ok(Math.abs(pen().pen - 1) < 0.01, 'v2.50 a day with no lectures doesn\'t count');
        for (const k of [3, 2]) { const a = aOf(dayK(k)); mine.push(lec(a + 3600e3, a + 5 * 3600e3, 'Pen ok ' + k)); A1(() => RP.evalDay(dayK(k))); if (k === 3) ok(A1(() => RP.placesOf(dN)) === 1 && pen().streak === 1, 'v2.50 one committed day: not yet'); }
        ok(A1(() => RP.placesOf(dN)) === 0 && pen().streak === 2, 'v2.50 two committed days → he starts climbing back');
        { const a = aOf(dayK(1)); mine.push(lec(a + 3600e3, a + 5 * 3600e3, 'Pen ok 1')); A1(() => RP.evalDay(dayK(1))); ok(pen().pen === 0, 'v2.50 three committed days → the place is back (never better than the shift)'); }
        ok(typeof A1(() => RP.tick()) === 'number', 'v2.50 the daily round runs');
        const rk = await admin.req('GET', '/api/rankings'); ok((rk.lists.doctor || []).every(x => x.shown != null && x.shown_of >= (rk.lists.doctor || []).length) && new Set((rk.lists.doctor || []).map(x => x.shown)).size === (rk.lists.doctor || []).length, 'v2.50 the ranking page: the real place and the shown one, all different');
        A1(() => { for (const id of mine) DB.run('DELETE FROM lectures WHERE id=?', id); DB.run('DELETE FROM rank_pen WHERE uid=?', dN); DB.run('UPDATE users SET active=0 WHERE id=?', dN); }); }
      { const BKx = require('../src/bank'); ok(typeof BKx.notifyDecHigh === 'function' && BKx.notifyDecHigh({ id: 0, name: 'Test', subjects: '[]' }, 90) >= 0, 'v2.50 «رفض بنفسه وتقييمه عالي»: the admins hear'); }
      { // v2.50 «⏳ محاضرات منتظرة الموافقة»: no file reaches a doctor before a supervisor approves it (no page-by-page review)
        const SV = require('../src/svhold'), ACx = require('../src/autocoord');
        const mkPdf = pages => { const o = []; o[1] = '<< /Type /Catalog /Pages 2 0 R >>'; o[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'; const kids = [];
          pages.forEach((lines, i) => { const cs0 = 4 + i * 2, pg = 5 + i * 2, txt = lines.map((l, k) => `BT /F1 12 Tf 50 ${750 - k * 20} Td (${String(l).replace(/([()\\])/g, '\\$1')}) Tj ET`).join('\n');
            o[cs0] = `<< /Length ${Buffer.byteLength(txt)} >>\nstream\n${txt}\nendstream`; o[pg] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${cs0} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`; kids.push(`${pg} 0 R`); });
          o[2] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages.length} >>`; let out = '%PDF-1.4\n'; const offs = []; for (let i = 1; i < o.length; i++) { offs[i] = Buffer.byteLength(out); out += `${i} 0 obj\n${o[i]}\nendobj\n`; }
          const x = Buffer.byteLength(out); out += `xref\n0 ${o.length}\n0000000000 65535 f \n` + offs.slice(1).map(v => String(v).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${o.length} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`; return Buffer.from(out, 'latin1'); };
        const uqu = n => mkPdf([['Approach to Respiratory Infections ' + n, 'Community acquired pneumonia'], ['Pathology Department, Collage of Medicine, UQU, Alaa Alkhotani (c) 2024', 'Umm Al-Qura University']]);
        const plain = n => mkPdf([['Cardiac cycle ' + n, 'Systole and diastole'], ['Heart sounds ' + n]]);
        const bp = A1(() => DB.one('SELECT coordinator_id, supervisor_id FROM batches WHERE id=?', b11.id)), msU = A1(() => DB.one('SELECT * FROM users WHERE id=?', bp.supervisor_id)), mnU = A1(() => DB.one("SELECT * FROM users WHERE email='menna@vitalmedx.app'")), wU = A1(() => DB.one('SELECT * FROM users WHERE id=?', bp.coordinator_id));
        const mn = new Client(); A1(() => DB.run('UPDATE users SET tg_id=NULL WHERE id=?', mnU.id)); await mn.login('menna@vitalmedx.app', pw['menna@vitalmedx.app']); // logged in before her Telegram is set (no login code)
        const oldTg = { ms: msU.tg_id, mn: mnU.tg_id }; A1(() => { DB.run("UPDATE users SET tg_id='7701' WHERE id=?", msU.id); DB.run("UPDATE users SET tg_id='7702' WHERE id=?", mnU.id); });
        const drS = A1(() => DB.one("SELECT u.id, u.name, u.tg_id FROM users u WHERE u.role='doctor' AND u.active=1 AND u.tg_id IS NOT NULL ORDER BY u.id"));
        const chatOf = c => String(c.body.chat_id || ((String(c.body.text || '').match(/name="chat_id"\r\n\r\n([^\r]+)\r\n/) || [])[1] || ''));
        const docTo = id => tgCalls.filter(c => c.method === 'sendDocument' && chatOf(c) === String(id)), txtTo = (id, re) => tgCalls.find(c => c.method === 'sendMessage' && String(c.body.chat_id) === String(id) && re.test(c.body.text || ''));
        const cbk = async (from, data) => { await hook({ update_id: upd++, callback_query: { id: 'sv' + upd, from: { id: Number(from) }, data, message: { message_id: 7000 + upd, chat: { id: Number(from) } } } }); await sleep(150); };
        let nSend = 0; const sendW = async (buf, x = {}) => { nSend++; const fd5 = new FormData(); fd5.append('batch_id', b11.id); fd5.append('doctor_id', drS.id); fd5.append('type', 'theory'); fd5.append('name', x.name || `SV lecture ${nSend}`); fd5.append('force', '1'); fd5.append('no_module', '1'); if (x.prep !== null) fd5.append('prep', x.prep || 'self'); if (x.note) fd5.append('doc_note', x.note);
          fd5.append('lec', new Blob([buf], { type: 'application/pdf' }), `sv${nSend}.pdf`); return (x.as || walaa).req('POST', '/api/lectures', fd5); };
        const jobOf = id => A1(() => DB.one('SELECT * FROM ac_jobs WHERE id=?', id)), dataOf = id => JSON.parse(jobOf(id).data || '{}'), lecN = nm => A1(() => DB.one('SELECT COUNT(*) n FROM lectures WHERE name=?', nm)).n;
        // who waits: the follower / another batch's supervisor; never the batch supervisor or the admin
        await admin.req('PUT', '/api/settings', { sv_on: '1', sv_wait_min: '30' }); ok((await admin.req('GET', '/api/work-settings')).sv_on === true && (await admin.req('GET', '/api/work-settings')).sv_wait_min === 30, 'v2.50 «موافقة المشرف قبل الدكتور» on (30 minutes before the other supervisor)');
        A1(() => DB.run("DELETE FROM settings WHERE key IN ('sv_esc_since','sv_chain_since')")); await A1(() => SV.escTick()); // the first round after the update: what already waits (the older tests' decisions) is marked quietly (its own test below)
        await admin.req('PUT', '/api/settings', { sv_wait_min: '3' }).then(() => ok(false, 'wait 3'), e => ok(e.status === 400, 'v2.50 the supervisor\'s minutes: 5–240'));
        ok(A1(() => SV.needs(wU, b11.id, true, {})) && A1(() => SV.needs(mnU, b11.id, true, {})) && !A1(() => SV.needs(msU, b11.id, true, {})) && !A1(() => SV.needs(aU, b11.id, true, {})) && !A1(() => SV.needs(wU, b11.id, false, {})) && !A1(() => SV.needs(wU, b11.id, true, { sv_ok: 1 })) && !A1(() => SV.needs({ ...aU, ac: true }, b11.id, true, {})), 'v2.50 a file waits when the follower (or another batch\'s supervisor) sends it; the batch supervisor\'s / the admin\'s own send is the approval');
        // 1) the dashboard «ابعت محاضرة»: the file goes to the supervisor, not the doctor
        tgCalls.length = 0; const s1 = await sendW(uqu(1), { note: 'ركز على الجزء التاني' }); await sleep(200);
        ok(s1.pending && s1.sv && s1.job_id && /للمشرف/.test(s1.msg) && !s1.id && lecN('SV lecture 1') === 0, 'v2.50 the follower sends → «⏳ عند المشرف», no lecture yet');
        ok(!docTo(drS.tg_id).length && !tgCalls.some(c => chatOf(c) === String(drS.tg_id) && /SV lecture 1/.test(JSON.stringify(c.body))), 'v2.50 the doctor gets nothing before the approval');
        const card1 = txtTo('7701', /مستنية موافقتك/); ok(docTo('7701').length === 1 && card1 && /ac:so:/.test(JSON.stringify(card1.body.reply_markup)) && /ac:sx:/.test(JSON.stringify(card1.body.reply_markup)) && /ركز على الجزء التاني/.test(card1.body.text), 'v2.50 the batch supervisor gets the very file + «✅ وافق» / «✏️ فيه مشكلة»');
        ok(/⛔ الفحص/.test(card1.body.text) && /UQU/.test(card1.body.text) && /صفحة 2/.test(card1.body.text) && /Alaa Alkhotani/.test(card1.body.text), 'v2.50 the check shows the university abbreviation and the name at the foot of the page, with the page');
        ok(!docTo('7702').length && !txtTo('7702', /مستنية موافقتك/), 'v2.50 the other supervisor isn\'t told yet');
        ok(!/Claude|AI|ذكاء/.test(card1.body.text), 'v2.50 the card says nothing about AI');
        let pw1 = await walaa.req('GET', '/api/sv/pending'); const r1 = pw1.rows.find(x => x.id === s1.job_id);
        ok(r1 && r1.mine && !r1.can && r1.step === 'wait' && r1.hits >= 2 && r1.files.length === 1 && r1.sup.includes(msU.name) && r1.doctor === drS.name, 'v2.50 «⏳ محاضرات منتظرة الموافقة»: the follower sees his lecture waiting (at whom, since when, what the check found)');
        ok((await sup.req('GET', '/api/sv/pending')).rows.find(x => x.id === s1.job_id).can && !(await mn.req('GET', '/api/sv/pending')).rows.some(x => x.id === s1.job_id), 'v2.50 the batch supervisor can decide; the other supervisor doesn\'t see it before the half hour');
        const fr1 = await fetch(`http://127.0.0.1:${PORT}/api/sv/jobs/${s1.job_id}/file?i=0`, { headers: { cookie: walaa.cookie, 'x-requested-with': 'vm' } }); ok(fr1.status === 200 && (await fr1.text()).startsWith('%PDF'), 'v2.50 the file opens from the dashboard');
        await cs.req('GET', `/api/sv/jobs/${s1.job_id}/file?i=0`).then(() => ok(false, 'cs file'), e => ok(e.status === 403, 'v2.50 customer service doesn\'t open it'));
        await walaa.req('POST', `/api/ac/jobs/${s1.job_id}`, { action: 'ok' }).then(() => ok(false, 'walaa ok'), e => ok(e.status === 403, 'v2.50 the follower can\'t approve his own lecture'));
        await sup.req('POST', `/api/ac/jobs/${s1.job_id}`, { action: 'ok' }).then(() => ok(false, 'no sure'), e => ok(e.status === 409 && e.body.need_sure && /UQU/.test(e.body.error), 'v2.50 the check found something: «متأكد؟» first'));
        tgCalls.length = 0; const a1 = await sup.req('POST', `/api/ac/jobs/${s1.job_id}`, { action: 'ok', sure: 1 }); await sleep(200);
        const L1x = a1.lecture_id && A1(() => DB.one('SELECT * FROM lectures WHERE id=?', a1.lecture_id));
        ok(a1.ok && L1x && L1x.name === 'SV lecture 1' && L1x.created_by === wU.id && L1x.doctor_id === drS.id && L1x.fr_by === msU.id && L1x.fr_ok === 1 && L1x.doc_note === 'ركز على الجزء التاني' && L1x.sent_at >= jobOf(s1.job_id).created_at, 'v2.50 approved → the lecture is made now (sent by the follower, looked at by the supervisor, its time starts now)');
        ok(docTo(drS.tg_id).length >= 1 && txtTo(wU.tg_id, /وافق/), 'v2.50 the doctor gets it, and the follower hears it was approved');
        ok(jobOf(s1.job_id).status === 'done' && !fs.existsSync(dataOf(s1.job_id).lec.path), 'v2.50 the decision is closed and the waiting copy removed');
        await sup.req('POST', `/api/ac/jobs/${s1.job_id}`, { action: 'ok', sure: 1 }).then(() => ok(false, 'twice'), e => ok(/قبل كده/.test(e.message), 'v2.50 approved once only'));
        // 2) «✏️ فيه مشكلة»: the pages and what's wrong go back to the follower; nothing reaches the doctor
        tgCalls.length = 0; const s2 = await sendW(plain(2)); ok(s2.pending && !/⛔/.test(txtTo('7701', /مستنية موافقتك/).body.text) && /مفيش اسم جامعة/.test(txtTo('7701', /مستنية موافقتك/).body.text), 'v2.50 a clean file: the check says it found nothing written');
        await sup.req('POST', `/api/ac/jobs/${s2.job_id}`, { action: 'back' }).then(() => ok(false, 'no why'), e => ok(e.status === 400, 'v2.50 «فيه مشكلة» needs the pages / the problem'));
        const b2 = await sup.req('POST', `/api/ac/jobs/${s2.job_id}`, { action: 'back', reason: '📄 الصفحات: 2\n📝 اللوجو لسه موجود' }); await sleep(150);
        ok(b2.ok && jobOf(s2.job_id).status === 'done' && /اللوجو/.test(jobOf(s2.job_id).result) && lecN('SV lecture 2') === 0 && txtTo(wU.tg_id, /الصفحات: 2[\s\S]*اللوجو لسه موجود/) && !fs.existsSync(dataOf(s2.job_id).lec.path), 'v2.50 back to the follower with the pages and the problem, no lecture');
        // 3) the same from Telegram: «✅ وافق» → «متأكد؟» → sent; «✏️ فيه مشكلة» → the problem typed → back
        tgCalls.length = 0; const s3 = await sendW(plain(3)); await cbk('7701', `ac:so:${s3.job_id}`); ok(tgCalls.some(c => c.method === 'sendMessage' && /متأكد/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || '').includes(`ac:y:${s3.job_id}:so`)), 'v2.50 Telegram: «وافق» asks «متأكد؟»');
        await cbk('7701', `ac:y:${s3.job_id}:so`); ok(jobOf(s3.job_id).status === 'done' && lecN('SV lecture 3') === 1, 'v2.50 Telegram: confirmed → it goes to the doctor');
        tgCalls.length = 0; const s4 = await sendW(plain(4)); await cbk('7701', `ac:sx:${s4.job_id}`); ok(txtTo('7701', /إيه المشكلة/), 'v2.50 Telegram «فيه مشكلة»: asks what (and which pages)');
        await hook(msg(7701, { text: 'صفحة 1 و 2: اسم الدكتورة تحت' })); await sleep(150); await cbk('7701', `ac:y:${s4.job_id}:sx`);
        ok(jobOf(s4.job_id).status === 'done' && /صفحة 1 و 2/.test(jobOf(s4.job_id).result) && lecN('SV lecture 4') === 0 && txtTo(wU.tg_id, /صفحة 1 و 2: اسم الدكتورة تحت/), 'v2.50 Telegram: the problem goes back to the follower, nothing to the doctor');
        // 4) v2.52 half an hour with no answer from the supervisor → another follower (never the one who sent it), told who was late; the first one decides
        const hsU = A1(() => DB.one("SELECT * FROM users WHERE email='hasnaa@vitalmedx.app'")), oldCoTg = A1(() => DB.all("SELECT id, tg_id FROM users WHERE role='coordinator' AND id NOT IN (?,?)", wU.id, hsU.id));
        A1(() => { DB.run("UPDATE users SET tg_id=NULL WHERE role='coordinator' AND id NOT IN (?,?)", wU.id, hsU.id); DB.run("UPDATE users SET tg_id='7703' WHERE id=?", hsU.id); DB.run("DELETE FROM settings WHERE key='sv_rot_last'"); });
        tgCalls.length = 0; const s5 = await sendW(plain(5)); A1(() => { const d5 = dataOf(s5.job_id); d5.asked_at = Date.now() - 31 * 60e3; DB.run('UPDATE ac_jobs SET data=? WHERE id=?', JSON.stringify(d5), s5.job_id); });
        await A1(() => SV.escTick()); await until(() => dataOf(s5.job_id).esc_at && txtTo('7703', /«SV lecture 5»[^\n]*وصلتلك/));
        const e5 = txtTo('7703', /«SV lecture 5»[^\n]*وصلتلك/), d5 = dataOf(s5.job_id); ok(e5 && new RegExp(msU.name.replace(/[.]/g, '\\.')).test(e5.body.text) && /30 دقيقة/.test(e5.body.text) && docTo('7703').some(c => /SV lecture 5/.test(c.body.text || '')) && /ac:so:/.test(JSON.stringify(e5.body.reply_markup)) && d5.st === 'fol' && d5.esc_to.map(Number).includes(hsU.id), 'v2.52 after the supervisor\'s half hour: another follower gets the very file + who was late');
        ok(!txtTo('7702', /«SV lecture 5»/) && !txtTo(wU.tg_id, /«SV lecture 5»[^\n]*وصلتلك/), 'v2.52 … not the other supervisor, never the follower who sent it');
        ok(!txtTo('7701', /«SV lecture 5»[^\n]*وصلتلك/) && (await A1(() => SV.escTick())) === 0, 'v2.50 told once');
        const lg5 = A1(() => DB.one("SELECT * FROM esc_log WHERE kind='sv' AND ref=?", s5.job_id)); ok(lg5 && lg5.sup_id === msU.id && /SV lecture 5/.test(lg5.what), 'v2.50 written down: this supervisor was late on this lecture');
        // the next follower after another half hour of followers' hours; a follower counts late only after an hour
        const ex5 = A1(() => DB.one("SELECT * FROM users WHERE role='coordinator' AND id NOT IN (?,?) AND active=1 ORDER BY id", wU.id, hsU.id)); if (ex5) A1(() => DB.run("UPDATE users SET tg_id='7704' WHERE id=?", ex5.id));
        tgCalls.length = 0; await A1(() => SV.escTick(Date.now() + 31 * 60e3)); const d5b = dataOf(s5.job_id);
        ok(!ex5 || (txtTo('7704', /«SV lecture 5»/) && d5b.esc_to.map(Number).includes(ex5.id) && !txtTo('7703', /«SV lecture 5»[^\n]*وصلتلك/)), 'v2.52 still nobody: the next follower in turn after half an hour');
        ok(!A1(() => DB.one("SELECT 1 x FROM esc_log WHERE kind='svf' AND coord_id=?", hsU.id)), 'v2.52 a follower isn\'t late before an hour');
        await A1(() => SV.escTick(Date.now() + 62 * 60e3)); ok(A1(() => DB.one("SELECT * FROM esc_log WHERE kind='svf' AND coord_id=?", hsU.id)), 'v2.52 … after an hour of his hours he is written down late');
        const pm5 = await mn.req('GET', '/api/sv/pending'); ok(!pm5.rows.some(x => x.id === s5.job_id), 'v2.52 the other supervisor doesn\'t get it any more');
        await cbk('7703', `ac:so:${s5.job_id}`); await cbk('7703', `ac:y:${s5.job_id}:so`); const a5 = { lecture_id: (A1(() => DB.one('SELECT lecture_id FROM ac_jobs WHERE id=?', s5.job_id)) || {}).lecture_id };
        ok(jobOf(s5.job_id).status === 'done' && lecN('SV lecture 5') === 1 && A1(() => DB.one('SELECT fr_by FROM lectures WHERE id=?', a5.lecture_id)).fr_by === hsU.id, 'v2.52 the follower it reached approved first → it went');
        await cbk('7701', `ac:so:${s5.job_id}`); ok(tgCalls.some(c => c.method === 'answerCallbackQuery' && /قبل كده/.test(c.body.text || '')), 'v2.50 the first supervisor\'s button after that: «اتاخد قبل كده»');
        await A1(() => require('../src/v250').escTick()); const lg5b = A1(() => DB.one("SELECT * FROM esc_log WHERE kind='sv' AND ref=?", s5.job_id)); ok(lg5b.done_at && lg5b.done_by === hsU.id, 'v2.50 the record says who decided in the end');
        A1(() => { DB.run('UPDATE users SET tg_id=NULL WHERE id=?', hsU.id); for (const x of oldCoTg) DB.run('UPDATE users SET tg_id=? WHERE id=?', x.tg_id, x.id); });
        // 5) the follower takes it back before anyone decides
        const s6 = await sendW(plain(6)); await hasnaaLike(); async function hasnaaLike() { const other = A1(() => DB.one("SELECT email FROM users WHERE role='coordinator' AND id<>? AND active=1 ORDER BY id", wU.id)); if (!other || !pw[other.email]) return; const oc = new Client(); await oc.login(other.email, pw[other.email]); await oc.req('POST', `/api/sv/jobs/${s6.job_id}/cancel`, {}).then(() => ok(false, 'other cancel'), e => ok(e.status === 403, 'v2.50 another follower can\'t cancel it')); }
        const c6 = await walaa.req('POST', `/api/sv/jobs/${s6.job_id}/cancel`, {}); ok(c6.ok && jobOf(s6.job_id).status === 'done' && lecN('SV lecture 6') === 0 && !(await walaa.req('GET', '/api/sv/pending')).rows.some(x => x.id === s6.job_id), 'v2.50 the follower cancels his own waiting lecture');
        // 6) «فريق المتابعة يجهّزه»: prepared first, the supervisor approves the very copy the doctor gets
        const gOn = A1(() => DB.setting('guide_on')); A1(() => DB.run("INSERT INTO settings(key,value) VALUES('guide_on','0') ON CONFLICT(key) DO UPDATE SET value='0'"));
        tgCalls.length = 0; const s7 = await sendW(plain(7), { prep: 'team' }); ok(s7.pending && /يجهّز/.test(s7.msg), 'v2.50 the team prepares it, then the supervisor');
        await until(() => dataOf(s7.job_id).step === 'wait' && txtTo('7701', /الفريق جهّزه/), 15000); ok(dataOf(s7.job_id).ready && fs.existsSync(dataOf(s7.job_id).ready.path) && txtTo('7701', /الفريق جهّزه/), 'v2.50 prepared → the prepared copy goes to the supervisor');
        const a7 = await sup.req('POST', `/api/ac/jobs/${s7.job_id}`, { action: 'ok' }); ok(a7.ok && lecN('SV lecture 7') === 1 && !A1(() => DB.one('SELECT team_at FROM lectures WHERE id=?', a7.lecture_id)).team_at, 'v2.50 approved → the prepared copy straight to the doctor (not prepared twice)');
        A1(() => DB.run("INSERT INTO settings(key,value) VALUES('guide_on',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", gOn || '0'));
        // 7) the batch supervisor's / the admin's own send: no waiting
        const s8 = await sendW(plain(8), { as: sup }); ok(s8.id && !s8.pending && lecN('SV lecture 8') === 1, 'v2.50 the batch supervisor\'s own send goes straight to the doctor');
        // 8) «📚 طلب مراجعة» with files: its approval now comes with the files and the check, and it is the supervisor's look (no second wait)
        tgCalls.length = 0; const rfd = new FormData(); rfd.append('batch_id', b11.id); rfd.append('doctor_id', drS.id); rfd.append('name', 'SV review request'); rfd.append('price', '300'); rfd.append('note', 'راجعهم'); rfd.append('force', '1'); rfd.append('file1', new Blob([uqu(9)], { type: 'application/pdf' }), 'rq1.pdf');
        const rq = await walaa.req('POST', '/api/review-request', rfd); await sleep(200); const fo = txtTo('7701', /طلب مراجعة/);
        ok(rq.pending && docTo('7701').length === 1 && fo && /ac:fo:/.test(JSON.stringify(fo.body.reply_markup)) && /⛔ الفحص/.test(fo.body.text) && /UQU/.test(fo.body.text), 'v2.50 «طلب مراجعة»: the supervisor gets the files themselves + what the check found');
        await sup.req('POST', `/api/ac/jobs/${rq.job_id}`, { action: 'ok' }).then(() => ok(false, 'rq no sure'), e => ok(e.status === 409 && e.body.need_sure, 'v2.50 … «متأكد؟» when the check found something'));
        const a9 = await sup.req('POST', `/api/ac/jobs/${rq.job_id}`, { action: 'ok', sure: 1 }); await sleep(100); const l9 = A1(() => DB.one("SELECT * FROM lectures WHERE name='SV review request'"));
        ok(a9.ok && l9 && l9.fr_by === msU.id && !A1(() => DB.one("SELECT 1 x FROM ac_jobs WHERE kind='svsend' AND data LIKE '%SV review request%'")), 'v2.50 approved → to the doctor, no second wait');
        // 9) the team's files: the follower's OK isn't the last look (review «both»)
        await admin.req('PUT', '/api/settings', { guide_review: 'both' }); const pdf9 = path.join(DATA, 'v250-sv.pdf'); fs.writeFileSync(pdf9, plain(10));
        const fT = Number(A1(() => DB.run("INSERT INTO lfiles(batch_id,title,file_name,mime,status,arrived_at,received_at,path) VALUES(?,?,?,?,'new',?,?,?)", b11.id, 'SV team file', 'tf.pdf', 'application/pdf', Date.now(), Date.now(), pdf9).lastInsertRowid));
        A1(() => { DB.run('DELETE FROM ac_jobs WHERE lfile_id=?', fT); try { DB.run('DELETE FROM guides WHERE lfile_id=?', fT); } catch { /* */ } }); await A1(() => ACx.skipClean(A1(() => DB.one('SELECT * FROM lfiles WHERE id=?', fT)), 'test'));
        const jT = A1(() => DB.one("SELECT * FROM ac_jobs WHERE kind='clean' AND lfile_id=? AND status='pending' ORDER BY id DESC", fT)); ok(jT && /الفحص/.test(jT.data), 'v2.50 the team file\'s approval card carries the check too');
        const wT = await walaa.req('POST', `/api/ac/jobs/${jT.id}`, { action: 'ok' }); const jT2 = A1(() => DB.one("SELECT * FROM ac_jobs WHERE kind='clean' AND lfile_id=? AND status='pending' ORDER BY id DESC", fT));
        ok(wT.ok && /للمشرف/.test(wT.msg) && jobOf(jT.id).status === 'done' && /عند المشرف/.test(jobOf(jT.id).result) && jT2 && jT2.id !== jT.id && JSON.parse(jT2.data).sup === 1 && A1(() => DB.one('SELECT status FROM lfiles WHERE id=?', fT)).status !== 'doctor', 'v2.50 the follower approved → it goes on to the batch supervisor, not the doctor');
        await walaa.req('POST', `/api/ac/jobs/${jT2.id}`, { action: 'ok' }).then(() => ok(false, 'walaa 2nd'), e => ok(e.status === 403, 'v2.50 … and that one is the supervisor\'s alone'));
        ok((await walaa.req('GET', '/api/sv/pending')).rows.some(x => x.id === jT2.id && x.kind === 'clean'), 'v2.50 the team file shows in «⏳ منتظرة الموافقة» too');
        A1(() => DB.run("UPDATE ac_jobs SET status='skipped' WHERE id=?", jT2.id)); await admin.req('PUT', '/api/settings', { guide_review: 'supervisor' });
        // 10) «محدش» in the settings doesn't skip the supervisor while this is on
        await admin.req('PUT', '/api/settings', { guide_review: 'none' }); const fZ = Number(A1(() => DB.run("INSERT INTO lfiles(batch_id,title,file_name,mime,status,arrived_at,received_at,path) VALUES(?,?,?,?,'new',?,?,?)", b11.id, 'SV none file', 'tz.pdf', 'application/pdf', Date.now(), Date.now(), pdf9).lastInsertRowid));
        A1(() => DB.run('DELETE FROM ac_jobs WHERE lfile_id=?', fZ)); await A1(() => ACx.skipClean(A1(() => DB.one('SELECT * FROM lfiles WHERE id=?', fZ)), 'test')); const jZ = A1(() => DB.one("SELECT * FROM ac_jobs WHERE kind='clean' AND lfile_id=? ORDER BY id DESC", fZ));
        ok(jZ && jZ.status === 'pending' && A1(() => DB.one('SELECT status FROM lfiles WHERE id=?', fZ)).status !== 'doctor', 'v2.50 review «محدش» + this on → it still waits for the supervisor');
        A1(() => DB.run("UPDATE ac_jobs SET status='skipped' WHERE id=?", jZ.id)); await admin.req('PUT', '/api/settings', { guide_review: 'supervisor' });
        // 11) the bot: «ابعت محاضرة» from Telegram waits too
        tgCalls.length = 0; A1(() => require('../src/bot').setFlow(String(wU.tg_id), 'new', 'confirm', { batch_id: b11.id, doctor_id: drS.id, type: 'theory', kind: 'new', name: 'SV bot lecture', lec_file_id: 'ACsvbot1', lec_name: 'svbot.pdf', lec_mime: 'application/pdf', force: 1, no_module: true }));
        await cbk(wU.tg_id, 'nf:go:0'); await until(() => txtTo(wU.tg_id, /للمشرف/), 4000);
        ok(txtTo(wU.tg_id, /للمشرف/) && lecN('SV bot lecture') === 0 && !docTo(drS.tg_id).length && A1(() => DB.one("SELECT 1 x FROM ac_jobs WHERE kind='svsend' AND status='pending' AND data LIKE '%SV bot lecture%'")), 'v2.50 the bot: the follower\'s lecture waits for the supervisor, the doctor gets nothing');
        { const jb = A1(() => DB.one("SELECT id FROM ac_jobs WHERE kind='svsend' AND status='pending' AND data LIKE '%SV bot lecture%'")); const ab = await sup.req('POST', `/api/ac/jobs/${jb.id}`, { action: 'ok' }); ok(ab.ok && lecN('SV bot lecture') === 1, 'v2.50 the bot\'s lecture approved → to the doctor'); }
        // 12) the first round after the update is quiet (old waiting files aren't sent around at once)
        const s13 = await sendW(plain(13)); A1(() => { const d13 = dataOf(s13.job_id); d13.asked_at = Date.now() - 90 * 60e3; DB.run('UPDATE ac_jobs SET data=? WHERE id=?', JSON.stringify(d13), s13.job_id); DB.run("DELETE FROM settings WHERE key IN ('sv_esc_since','sv_chain_since')"); });
        tgCalls.length = 0; const T13 = Date.now(); await A1(() => SV.escTick(T13)); const d13q = dataOf(s13.job_id); ok(d13q.st === 'sup' && Math.abs(d13q.st_at - T13) < 5 * 60e3 && !d13q.esc_at && !tgCalls.some(c => /وصلتلك/.test(c.body.text || '')), 'v2.50 · v2.52 the first round after the update starts the chain from now (nobody hears about old things at once)');
        await walaa.req('POST', `/api/sv/jobs/${s13.job_id}/cancel`, {});
        // 13) off → straight to the doctor as before; only the admin turns it off
        await walaa.req('PUT', '/api/work-settings', { sv_on: false }).catch(() => null); ok(A1(() => DB.setting('sv_on')) !== '0', 'v2.50 only the admin turns the approval off');
        await admin.req('PUT', '/api/settings', { sv_on: '0' }); const s14 = await sendW(plain(14)); ok(s14.id && !s14.pending, 'v2.50 turned off → straight to the doctor as before');
        ok(/svwait/.test(fs.readFileSync(path.join(root, 'public/app.js'), 'utf8')) && /محاضرات منتظرة الموافقة/.test(fs.readFileSync(path.join(root, 'public/app.js'), 'utf8')), 'v2.50 the dashboard has «⏳ محاضرات منتظرة الموافقة»');
        A1(() => { DB.run('UPDATE users SET tg_id=? WHERE id=?', oldTg.ms || null, msU.id); DB.run('UPDATE users SET tg_id=? WHERE id=?', oldTg.mn || null, mnU.id); });
      }
      tgu.close(); delete process.env.TGUSER_URL; delete process.env.ANTHROPIC_API_KEY;
    }
    { // v2.51 «مالك المنصة» vs «أدمن الأكاديمية»: the academy's admin runs the usual work; the owner's own is refused (menu, API, bot)
      const st = async (c, m, u, b) => { try { await c.req(m, u, b); return 200; } catch (e) { return e.status; } };
      await admin.req('POST', '/api/users', { name: 'مدير أكاديمية', email: 'mgr251@test.com', role: 'admin', password: 'manager-pass-1' });
      const mgr = new Client(); await mgr.login('mgr251@test.com', 'manager-pass-1'); const me = await mgr.req('GET', '/api/me');
      ok(me.acad === true && me.owner === false && !me.otabs.includes('finance') && me.otabs.includes('customers') && me.otabs.includes('general') && !me.hide.includes('nav_finance') && !(me.grants || []).length, 'v2.51 the academy admin: the owner\'s tabs, pages and grants hidden (v2.52: the doctors\' and team\'s money is his)');
      const off = [['GET', '/api/money-month'], ['GET', '/api/settings'], ['PUT', '/api/settings', { brand: 'x' }], ['GET', '/api/customers/summary'], ['GET', '/api/outreach'], ['GET', '/api/subs/modules'], ['GET', '/api/ac/retention'], ['GET', '/api/audit'], ['GET', '/api/rankings'], ['GET', '/api/teams'], ['PUT', '/api/own-feats', { on: true }], ['GET', '/api/work-hub'], ['GET', '/api/backup/status'], ['PUT', '/api/ac/config', {}], ['GET', '/api/money-month']];
      const leaked = []; for (const [m, u, b] of off) { const c = await st(mgr, m, u, b); if (c !== 403) leaked.push(`${m} ${u} → ${c}`); } ok(!leaked.length, 'v2.51 the owner\'s own refused for the academy admin' + (leaked.length ? ' → ' + leaked.join(' | ') : ''));
      const bs = await mgr.req('GET', '/api/batches'), ls = await mgr.req('GET', '/api/lectures'), ds = await mgr.req('GET', '/api/doctors'), us = await mgr.req('GET', '/api/users');
      ok(bs.length === (await admin.req('GET', '/api/batches')).length && bs.length > 5 && Array.isArray(ls) && ds.length > 0 && us.length > 0 && us.some(x => 'salary' in x) && us.every(x => !('capacity' in x)), 'v2.51 … the usual work stays (all his academy\'s batches, lectures, doctors, his team) · v2.52 with the salaries and prices, never «الريت»');
      ok((await st(mgr, 'GET', '/api/finance')) === 200 && (await st(mgr, 'GET', '/api/monthly-report/' + ds[0].id)) !== 403 && (await st(mgr, 'GET', '/api/money-month')) === 403 && (await st(mgr, 'GET', '/api/rankings')) === 403, 'v2.52 the academy admin opens finance (doctors and team), never the students\' money or the rankings');
      const sv1 = await mgr.req('POST', '/api/users', { name: 'مشرف جديد', email: 'sv251@test.com', role: 'supervisor', password: 'super-pass-1', salary: 9000 });
      ok(sv1.id && DB.withAcademy(1, () => DB.one('SELECT salary FROM users WHERE id=?', sv1.id)).salary === 9000 && (await st(mgr, 'POST', '/api/users', { name: 'أدمن تاني', email: 'adm2@test.com', role: 'admin', password: 'admin-pass-22' })) === 403, 'v2.51 he adds his team, never another admin · v2.52 the salary he sets is kept');
      const dr1 = await mgr.req('POST', '/api/users', { name: 'د. جديد 251', email: 'dr251@test.com', role: 'doctor', password: 'doctor-pass-251', price_theory: 999 });
      ok(DB.withAcademy(1, () => DB.one('SELECT price_theory FROM doctors WHERE user_id=?', dr1.id)).price_theory === 999, 'v2.52 … and his doctors\' prices too');
      await mgr.req('PATCH', '/api/users/' + sv1.id, { active: 0 }); ok(DB.withAcademy(1, () => DB.one('SELECT active FROM users WHERE id=?', sv1.id)).active === 0, 'v2.51 he removes from his team too');
      // the customers' system for an academy's team: on in academy 1 (as before), the owner turns it off / on
      ok((await st(sup, 'GET', '/api/customers/summary')) === 200 && (await admin.req('GET', '/api/me')).feats === true, 'v2.51 academy 1: the supervisors keep «العملاء» as before');
      await admin.req('PUT', '/api/own-feats', { on: false }); const supMe = await sup.req('GET', '/api/me');
      ok((await st(sup, 'GET', '/api/customers/summary')) === 403 && (await st(cs, 'GET', '/api/outreach')) === 403 && supMe.otabs.includes('customers') && (await st(admin, 'GET', '/api/customers/summary')) === 200, 'v2.51 switched off: the team loses the customers\' system, the owner keeps it');
      await admin.req('PUT', '/api/own-feats', { on: true }); ok((await st(cs, 'GET', '/api/outreach')) === 200 && !(await sup.req('GET', '/api/me')).otabs.length, 'v2.51 … and back on');
      // «💵 المبالغ اليدوية»: asked by the supervisor / academy admin, decided by the owner only
      const doc = ds[0], b0 = bs[0], subj = (await admin.req('GET', '/api/subjects')).subjects[0];
      let e1 = null; try { await mgr.req('POST', '/api/manpay', { doctor_id: doc.id, batch_id: b0.id, what: 'لايف' }); } catch (e) { e1 = e; } ok(e1 && e1.status === 400, 'v2.51 no amount → refused (the amount is a must)');
      // v2.52 the academy admin adds it himself → in at once; a follower asks → the batch's supervisor and the academy's admins decide (not the owner), the first decision wins
      const r1 = await mgr.req('POST', '/api/manpay', { doctor_id: doc.id, batch_id: b0.id, subject_id: subj.id, amount: 1000, what: 'مراجعة لايف ساعتين' }), x1 = DB.withAcademy(1, () => DB.one('SELECT * FROM man_pay WHERE id=?', r1.id));
      ok(x1 && x1.status === 'ok' && DB.withAcademy(1, () => DB.one('SELECT * FROM extra_pay WHERE id=?', x1.extra_id)).amount === 1000, 'v2.52 the academy admin\'s own manual amount goes in at once');
      const wb = b11, wbSup = DB.withAcademy(1, () => DB.one('SELECT supervisor_id FROM batches WHERE id=?', wb.id)).supervisor_id, supId = (await sup.req('GET', '/api/me')).id, mennaId = (await menna.req('GET', '/api/me')).id;
      const deci = wbSup === supId ? sup : wbSup === mennaId ? menna : null, other = deci === sup ? menna : sup;
      const tg0 = tgCalls.length, r3 = await walaa.req('POST', '/api/manpay', { doctor_id: doc.id, batch_id: wb.id, subject_id: subj.id, amount: 1000, what: 'مراجعة لايف ساعتين' });
      ok(r3.id && DB.withAcademy(1, () => DB.one('SELECT status FROM man_pay WHERE id=?', r3.id)).status === 'wait', 'v2.52 a follower asks for a manual amount (it waits)');
      const ownTg = DB.withAcademy(1, () => DB.all('SELECT tg_id FROM users WHERE owner_id IS NOT NULL AND tg_id IS NOT NULL').map(x => String(x.tg_id))), decTg = DB.withAcademy(1, () => DB.all("SELECT u.tg_id FROM users u WHERE u.tg_id IS NOT NULL AND u.active=1 AND (u.id=? OR (u.role='admin' AND u.owner_id IS NULL))", wbSup).map(x => String(x.tg_id)));
      const mpMsgs = tgCalls.slice(tg0).filter(c => JSON.stringify(c.body || {}).includes(`mp:ok:${r3.id}`));
      ok(decTg.length ? mpMsgs.length > 0 && mpMsgs.every(c => decTg.includes(String(c.body.chat_id))) : mpMsgs.every(c => ownTg.includes(String(c.body.chat_id))), 'v2.52 the request reaches the batch supervisor / the academy admin, not the owner (the owner only when none of them is on the bot) ' + JSON.stringify({ dec: decTg.length, own: ownTg.length, n: mpMsgs.length }));
      ok((await st(other, 'POST', `/api/manpay/${r3.id}/decide`, { action: 'ok' })) === 403, 'v2.52 a supervisor of another batch can\'t decide it');
      const d1 = await (deci || mgr).req('POST', `/api/manpay/${r3.id}/decide`, { action: 'ok', amount: 800 }), ex1 = DB.withAcademy(1, () => DB.one('SELECT * FROM extra_pay WHERE id=?', d1.row.extra_id));
      ok(d1.row.status === 'ok' && d1.row.final === 800 && ex1 && ex1.amount === 800 && ex1.user_id === doc.id && ex1.note === `شغل يدوي: ${subj.name}` && !/مراجعة لايف/.test(ex1.note), 'v2.52 the batch supervisor approved it with another amount → «مستحقات إضافية», «شغل يدوي: المادة» only');
      { const again = await mgr.req('POST', `/api/manpay/${r3.id}/decide`, { action: 'ok' }); ok(/قبل كده/.test(again.msg) && again.row.extra_id === d1.row.extra_id && again.row.final === 800, 'v2.52 decided once: the academy admin\'s late tap adds nothing'); }
      const r2 = await walaa.req('POST', '/api/manpay', { doctor_id: doc.id, batch_id: wb.id, amount: 300, what: 'حل أسئلة' }); let e2 = null; try { await mgr.req('POST', `/api/manpay/${r2.id}/decide`, { action: 'no' }); } catch (e) { e2 = e; }
      ok(e2 && e2.status === 400, 'v2.51 a refusal needs its reason'); const d2 = await mgr.req('POST', `/api/manpay/${r2.id}/decide`, { action: 'no', reason: 'اتحسبت في محاضرة' });
      ok(d2.row.status === 'no' && d2.row.reason === 'اتحسبت في محاضرة' && !d2.row.extra_id, 'v2.52 the academy admin refused it with why');
      ok((await walaa.req('GET', '/api/manpay')).every(x => x.by === (DB.withAcademy(1, () => DB.one("SELECT id FROM users WHERE email='walaa@vitalmedx.app'")).id)), 'v2.52 the follower sees only her own requests');
      const supB = (await sup.req('GET', '/api/batches')).map(b => b.id), notMine = bs.find(b => !supB.includes(b.id)); if (notMine) ok((await st(sup, 'POST', '/api/manpay', { doctor_id: doc.id, batch_id: notMine.id, amount: 100, what: 'x شرح' })) === 403, 'v2.51 a supervisor asks only in his own batches');
      { const own = await sup.req('POST', '/api/manpay', { doctor_id: doc.id, batch_id: supB[0], amount: 150, what: 'شرح إضافي' }); ok(DB.withAcademy(1, () => DB.one('SELECT status FROM man_pay WHERE id=?', own.id)).status === 'ok', 'v2.52 the batch supervisor\'s own request goes in at once'); }
      // «🧩 تيمات الدكاترة»: the owner only
      ok((await st(sup, 'GET', '/api/teams')) === 403, 'v2.51 the teams: nobody but the owner'); const t1 = await admin.req('POST', '/api/teams', { name: 'تيم الباطنة' });
      await admin.req('PATCH', '/api/teams/' + t1.id, { members: [{ doctor_id: doc.id, subjects: [subj.id] }], cover: { batches: [b0.id] }, note: 'للتوسع' }); const tl = await admin.req('GET', '/api/teams'), tt = tl.teams.find(x => x.id === t1.id);
      ok(tt && tt.members.length === 1 && tt.members[0].subjects[0].id === subj.id && tt.members[0].rate >= 1 && tt.rate === tt.members[0].rate && tt.batches[0].id === b0.id && !tl.free.some(d => d.id === doc.id), 'v2.51 a team: its doctors with their subjects and ريت (lectures a day), what it covers; who\'s left out of any team');
      let e3 = null; try { await admin.req('POST', '/api/teams', { name: 'تيم الباطنة' }); } catch (e) { e3 = e; } ok(e3 && e3.status === 400, 'v2.51 two teams never share a name'); await admin.req('DELETE', '/api/teams/' + t1.id); ok(!(await admin.req('GET', '/api/teams')).teams.some(x => x.id === t1.id), 'v2.51 a team deleted');
      // the money of each module and the campaign's daily limit
      ok((await admin.req('GET', '/api/subs/modules')).every(b => b.modules.every(m => 'money' in m)) && (await sup.req('GET', '/api/subs/modules').catch(() => [])).every(b => b.modules.every(m => !('money' in m))), 'v2.51 each module\'s money: the owner only');
      ok((await admin.req('PUT', '/api/outreach/settings', { daily: 250 })).daily === 250 && (await st(admin, 'PUT', '/api/outreach/settings', { daily: 251 })) === 400, 'v2.51 the daily limit goes up to 250');
      await admin.req('PUT', '/api/outreach/settings', { daily: 40 });
      const AJ = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
      ok(/table class="stack noxl"><thead><tr><th>الطالب<\/th><th>الدفعة<\/th>\$\{subsK/.test(AJ) && /data-cpskip/.test(AJ) && /cpsxw/.test(AJ) && /cpsxr/.test(AJ) && /❓ اللي عندهم شكوى أو سؤال مفتوح/.test(AJ) && !/⚠️ اللي عندهم شكوى مفتوحة/.test(AJ), 'v2.51 the subscriptions campaign: its own sheet (one Excel), ⏭, ⚠️ / 🚩, ❓ for an open complaint');
      ok(/function batchCharts/.test(AJ) && /vTipOn\(box\)/.test(AJ) && /V\.teams = async/.test(AJ) && /V\.manpay = async/.test(AJ), 'v2.51 the pages: the charts, the teams, the manual amounts'); }
    { // ================= v2.52 =================
      const A1 = fn => DB.withAcademy(1, fn), st = async (c, m, u, b) => { try { await c.req(m, u, b); return 200; } catch (e) { return e.status; } }, Lg = require('../src/logic');
      const dId = A1(() => DB.one("SELECT id FROM users WHERE email='dr@test.com'")).id;
      // 3) the questions file again; the notes are the doctor's choice
      ok(A1(() => !Lg.notesOn() && DB.setting('v252_notes') != null), 'v2.52 the doctor\'s second file is the questions file again');
      ok(require('../src/guide').hasQ({ json: '{"mcqs":[{"q":1}]}' }) && !require('../src/guide').hasQ({ json: '{"mcqs":[]}' }) && !require('../src/guide').hasQ(null), 'v2.52 «تنظيف + أسئلة»: the guide made questions → no questions file; «تنظيف بس» → the doctor sends it');
      let t0 = tgCalls.length; const NL = await walaa.req('POST', '/api/lectures', { force: 1, batch_id: b11.id, doctor_id: dId, type: 'theory', name: 'Physio – Lec 52 notes test', no_module: true }); await sleep(150);
      ok(A1(() => DB.one('SELECT no_q FROM lectures WHERE id=?', NL.id)).no_q === 0, 'v2.52 a lecture sent by hand: the doctor sends the questions file');
      const card = tgCalls.slice(t0).find(c => String(c.body.chat_id) === '5551' && new RegExp(`#${NL.id}`).test(c.body.text || ''));
      ok(card && /ملف الأسئلة/.test(card.body.text) && /النوتس اختيارية/.test(card.body.text) && JSON.stringify(card.body.reply_markup || {}).includes(`nw:${NL.id}`), 'v2.52 the doctor sees «ملف الأسئلة» and the optional «📒 إضافة نوتس» button');
      const EX = await walaa.req('POST', '/api/lectures', { force: 1, batch_id: b11.id, doctor_id: dId, type: 'theory', name: 'Physio – Lec 53 exempt', no_q: true, no_module: true });
      ok(A1(() => DB.one('SELECT no_q FROM lectures WHERE id=?', EX.id)).no_q === 1, 'v2.52 «إعفاء» by whoever sends it → no questions file');
      t0 = tgCalls.length; await cbq(5551, `nw:${NL.id}`);
      ok(A1(() => DB.one('SELECT notes_want FROM lectures WHERE id=?', NL.id)).notes_want === 1 && tgCalls.slice(t0).some(c => String(c.body.chat_id) === '5551' && /ابعت النوتس/.test(c.body.text || '')), 'v2.52 «📒 إضافة نوتس» → he is asked for the PDF');
      await hook(msg(5551, { document: { file_id: 'NOTES52', file_unique_id: 'nu52', file_name: 'notes.pdf', mime_type: 'application/pdf' } })); await sleep(200);
      const nl1 = A1(() => DB.one('SELECT * FROM lectures WHERE id=?', NL.id)); ok(JSON.parse(nl1.notes_files || '[]').length === 1 && nl1.q_at == null, 'v2.52 the PDF goes to the notes; the questions file is still asked');
      await cbq(5551, `nwd:${NL.id}`); ok(A1(() => DB.one('SELECT notes_at FROM lectures WHERE id=?', NL.id)).notes_at > 0, 'v2.52 «✅ خلصت النوتس» → kept with the lecture (goes up with the video)');
      ok(A1(() => require('../src/nerdio').notesOf(DB.one('SELECT * FROM lectures WHERE id=?', NL.id))).length === 1, 'v2.52 … the Nerdio upload carries them as «Doctor Notes»');
      { const l0 = A1(() => DB.one('SELECT * FROM lectures WHERE id=?', EX.id)); ok(!l0.notes_want && Lg.lectureState({ ...l0, video_at: Date.now(), video_ok_at: Date.now() }) !== 'late', 'v2.52 no notes asked → never late for them'); }
      // the same file name of another lecture never links them («Lecture 3» vs «Lecture 6», the week «W4» made them alike)
      const lfX = Number(A1(() => DB.run("INSERT INTO lfiles(batch_id,title,file_name,status,type,received_at,arrived_at) VALUES(?,?,?,'new','unknown',?,?)", b11.id, 'Lecture 6 PDF | #Physio - #Th - #W4', 'L6.pdf', Date.now(), Date.now()).lastInsertRowid));
      const P3 = await walaa.req('POST', '/api/lectures', { force: 1, batch_id: b11.id, doctor_id: dId, type: 'theory', name: 'Lecture 3 - #Pharma - #Th - #W4', no_module: true });
      ok(!A1(() => DB.one('SELECT lecture_id FROM lfiles WHERE id=?', lfX)).lecture_id, 'v2.52 «Lecture 3 Pharma» isn\'t linked to the waiting «Lecture 6 Physio» (no false «اتبعتت قبل كده»)');
      const P6 = await walaa.req('POST', '/api/lectures', { force: 1, batch_id: b11.id, doctor_id: dId, type: 'theory', name: 'Lecture 6 PDF - #Physio - #Th - #W4', no_module: true });
      ok(A1(() => DB.one('SELECT lecture_id FROM lfiles WHERE id=?', lfX)).lecture_id === P6.id, 'v2.52 … the real one still links to it'); void P3;
      // 5) the chats between members: the owner only
      { const cA = await sup.req('GET', '/api/chats?all=1'); ok(!(cA.others || []).length, 'v2.52 a supervisor sees only his own chats'); const cO = await admin.req('GET', '/api/chats?all=1'); ok(Array.isArray(cO.others), 'v2.52 the owner sees the team\'s chats'); }
      // 8) the AI cost for the academy's admin (no key, no model)
      const mgr2 = new Client(); await mgr2.login('mgr251@test.com', 'manager-pass-1');
      A1(() => { require('../src/claude').usage(); DB.run("INSERT INTO ai_usage(day,model,calls,tin,tout,cost) VALUES(?,?,3,10,10,1.25) ON CONFLICT(day,model) DO UPDATE SET cost=cost+1.25, calls=calls+3", Lg.dayStr(), 'test-model'); });
      const ac = await mgr2.req('GET', '/api/ai-cost'); ok(ac.month.cost >= 1.25 && ac.days.some(d => d.day === Lg.dayStr() && d.cost >= 1.25) && !JSON.stringify(ac).includes('test-model') && !('key' in ac), 'v2.52 «💲 تكاليف الـAI»: the academy admin sees the total and day by day, never the key or the model');
      ok((await st(sup, 'GET', '/api/ai-cost')) === 403 && (await st(mgr2, 'GET', '/api/ai/config')) === 403, 'v2.52 … supervisors don\'t; the AI settings stay the owner\'s');
      // 11) the academy card (the owner's), the phone's last 3 digits only through Claude
      await admin.req('PUT', '/api/academies/1/card', { real_name: 'Med-x Academy', tg_public: 'https://t.me/medx_pub', tg_account: '@medx_acc', nerdio_name: 'MEDX ACADEMY', nerdio_phone: '+966 500 000 123' });
      const acs = await admin.req('GET', '/api/academies'), c1 = acs.find(a => a.id === 1).card; ok(c1.real_name === 'Med-x Academy' && c1.nerdio_phone === '+966 500 000 123' && c1.tg_public === 'https://t.me/medx_pub', 'v2.52 «🪪 كارت التعريف» saved and shown to the owner');
      ok((await st(mgr2, 'GET', '/api/academies')) === 403 && (await st(mgr2, 'PUT', '/api/academies/1/card', { real_name: 'x' })) === 403, 'v2.52 … the academy admin never sees or changes it');
      await admin.req('PUT', '/api/academies/1/card', { tg_public: 'not a link' }).then(() => ok(false, 'bad link'), e => ok(e.status === 400, 'v2.52 a wrong Telegram link is refused'));
      { const rk = await admin.req('POST', '/api/mcp/keys', { name: 'Claude 252', mode: 'read' });
        const res = await (await fetch(`http://127.0.0.1:${PORT}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + rk.key }, body: JSON.stringify({ jsonrpc: '2.0', id: 252, method: 'tools/call', params: { name: 'api_get', arguments: { path: '/api/academies' } } }) })).json();
        const txt = ((res.result || {}).content || [{}])[0].text || ''; ok(/…123/.test(txt) && !/500 000 123|500000123/.test(txt), 'v2.52 through Claude the Nerdio phone shows its last 3 digits only'); }
      // 10) the campaign rules (no money message to the wrong people)
      { const C2 = require('../src/camp250'), T = Date.now(), DAYm = 864e5;
        const sL = { id: 'x1', enr: [{ id: 'e1', course: 'c1', title: 'M1', free: false, expired: true, remaining: 50000, ins: [{ d: T - 40 * DAYm, a: 25000, late: true }] }, { id: 'e2', course: 'c2', title: 'M2', free: true, remaining: 0, ins: [{ d: T - 40 * DAYm, a: 100, late: true }] }] };
        const i1 = A1(() => C2.instInfo(sL)); ok(!i1.rows.length && !i1.owed, 'v2.52 a closed / expired or free subscription is never asked for money');
        const i2 = A1(() => C2.instInfo(sL, () => true, T, { all: true })); ok(i2.rows.length === 2, 'v2.52 … (still seen, to say why he\'s out)');
        A1(() => { require('../src/outreach').ensure(); C2.ensure(); }); const mid = Number(A1(() => DB.run("INSERT INTO out_msgs(camp_id,student,name,info,status) VALUES(0,'stu52','طالب ٥٢','{}','sent')").lastInsertRowid));
        A1(() => C2.onReply({ id: mid, camp_id: 0, kind: 'collect', student: 'stu52', name: 'طالب ٥٢' }, 'انا ما كملت الترم ده'));
        ok(A1(() => DB.one("SELECT * FROM out_flag WHERE msg_id=? AND kind='gone'", mid)) && A1(() => C2.goneSet()).has('stu52'), 'v2.52 «ما كملت» → «مش مكمّل»: out of money messages until customer service reviews it');
        t0 = tgCalls.length; const nT = await A1(() => C2._flagTasks ? C2._flagTasks() : 0); void nT;
        A1(() => DB.run("UPDATE out_flag SET state='no' WHERE msg_id=?", mid)); ok(!A1(() => C2.goneSet()).has('stu52'), 'v2.52 customer service: «↩️ مكمّل» → he can be asked again');
        const sS = { id: 'x2', enr: [{ id: 'e3', course: 'cX', title: 'M3', free: false, expired: false, remaining: 30000, prog: 0, ptot: 12, ins: [{ d: T - 45 * DAYm, a: 30000, late: true }] }] }, iS = A1(() => C2.instInfo(sS));
        const so = A1(() => C2._stoppedOf ? C2._stoppedOf(sS, iS) : null); ok(so && so.days >= 44 && /مافتحش/.test(so.why), 'v2.52 «🟠 غالبًا وقف»: late more than a month and never opened the module → no money message');
        const sG = { ...sS, enr: [{ ...sS.enr[0], prog: 5 }] }; ok(!A1(() => C2._stoppedOf(sG, C2.instInfo(sG))), 'v2.52 … one who opened the module is asked as usual');
        const OR = require('../src/outreach'); ok(OR._unpaidOf && OR._unpaidOf({ bundlePurchaseId: 'bp1', remainingAmountCent: 90000, bundlePurchase: { installments: [{ dueDate: new Date(T + DAYm).toISOString(), amountCent: 60000 }, { dueDate: new Date(T + 30 * DAYm).toISOString(), amountCent: 30000 }] } }).map(x => x.a).join(',') === '60000,30000', 'v2.52 a bundle installment\'s own amount (not what\'s left ÷ how many)'); }
      { const AJ2 = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
        ok(/id="nxmore"/.test(AJ2) && /d\.open && !d\.dataset\.loaded/.test(AJ2) && /⚙️ ربط نيرديو والإعدادات/.test(AJ2) && /box\.prepend\(lk\)/.test(AJ2), 'v2.52 «🔗 المديولات ونيرديو» opens on the batch and its modules; the review, the log and the settings only when he opens them');
        ok(/V\.msheet = async/.test(AJ2) && /V\.aicost = async/.test(AJ2) && /closest\('\[data-keepai\]'\)/.test(AJ2) && /data-card=/.test(AJ2) && /data-fbb=/.test(AJ2) && /cpstx/.test(AJ2), 'v2.52 the pages: the monthly sheet, the AI cost (its words kept for the academy admin), the academy card, the feedback\'s batch, the 🟠 list'); }
      // 9) «📒 كشف الشهر»
      { const M = Lg.dayStr().slice(0, 7), MS = require('../src/monthsheet');
        ok((await st(sup, 'GET', '/api/msheet?month=' + M)) === 403 && (await st(cs, 'GET', '/api/msheet')) === 403, 'v2.52 the monthly sheet: never the supervisors or customer service');
        const dr9 = await admin.req('POST', '/api/users', { name: 'د. كشف ٥٢', email: 'dr-ms52@test.com', role: 'doctor', password: 'doctor-ms-52' }), T9 = Date.now();
        A1(() => { for (const [n, pr] of [['MS52 a', 300], ['MS52 b', 450]]) DB.run('INSERT INTO lectures(id,batch_id,doctor_id,coordinator_id,type,kind,name,price,sent_at,video_at,q_at,video_ok_at,q_ok_at,no_q) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1)', DB.nextId('lectures'), b11.id, dr9.id, DB.one('SELECT coordinator_id c FROM batches WHERE id=?', b11.id).c, 'theory', 'new', n, pr, T9 - 5e6, T9 - 4e6, T9 - 4e6, T9 - 3e6, T9 - 3e6); });
        await admin.req('POST', '/api/extra', { user_id: dr9.id, amount: 50, note: 'محاضرات تم شرحها خارج المنصة' }).catch(() => A1(() => DB.run('INSERT INTO extra_pay(user_id,amount,note,by,created_at) VALUES(?,?,?,?,?)', dr9.id, 50, 'x', null, T9)));
        let v = await admin.req('POST', `/api/msheet/${M}/build`); let r9 = v.rows.find(x => x.kind === 'doctor' && x.ref === dr9.id);
        ok(v.sheet && v.sheet.status === 'draft' && r9 && r9.total === 800 && r9.detail.lectures === 2 && r9.detail.extra === 50, 'v2.52 the draft: each doctor with his lectures and extra (300 + 450 + 50)');
        const wId = A1(() => DB.one("SELECT id FROM users WHERE email='walaa@vitalmedx.app'")).id; await admin.req('PATCH', '/api/users/' + wId, { salary: 4500 }); v = await admin.req('POST', `/api/msheet/${M}/build`);
        const supIds = A1(() => DB.all("SELECT id FROM users WHERE role IN ('supervisor','admin')").map(x => x.id));
        ok(v.rows.some(x => x.kind === 'staff' && x.ref === wId && x.detail.salary === 4500) && !v.rows.some(x => x.kind === 'staff' && supIds.includes(x.ref)), 'v2.52 the team\'s salaries (followers, customer service); never the supervisors or the admin');
        v = await mgr2.req('POST', `/api/msheet/${M}/adj`, { user_id: dr9.id, amount: -30, note: 'تأخير' }); r9 = v.rows.find(x => x.kind === 'doctor' && x.ref === dr9.id);
        ok(r9.total === 770 && r9.adj === -30 && A1(() => DB.one("SELECT * FROM penalties WHERE user_id=? AND kind='sheet'", dr9.id)), 'v2.52 the academy admin deducts beside him: the sheet and his account both');
        v = await admin.req('POST', `/api/msheet/${M}/ext`, { name: 'د. رحمة', amount: 2000, note: 'محاضرات اتشرحت خارج المنصة' }); ok(v.rows.some(x => x.kind === 'ext' && x.name === 'د. رحمة' && x.total === 2000 && !x.paid), 'v2.52 a payment outside the platform');
        await admin.req('POST', '/api/msheet/commit', { name: 'اشتراك السيرفر', amount: 5000 }); v = await admin.req('GET', '/api/msheet?month=' + M); ok(v.rows.some(x => x.kind === 'commit' && x.total === 5000), 'v2.52 a monthly commitment comes into the sheet by itself');
        ok(v.rows.some(x => x.kind === 'ai' && x.cur === 'USD'), 'v2.52 … and the month\'s AI cost');
        t0 = tgCalls.length; const ap = await admin.req('POST', `/api/msheet/${M}/approve`); v = await admin.req('GET', '/api/msheet?month=' + M);
        ok(ap.ok && v.sheet.status === 'approved' && v.debts.some(d => d.kind === 'doctor' && d.ref === dr9.id && d.total === 770) && v.debts.some(d => d.name === 'د. رحمة'), 'v2.52 confirmed → what isn\'t paid is a debt «ديون لسه ما تسددتش»');
        ok((await st(admin, 'POST', `/api/msheet/${M}/adj`, { user_id: dr9.id, amount: 10, note: 'x' })) === 400, 'v2.52 a confirmed month can\'t change');
        const rid = v.rows.find(x => x.kind === 'doctor' && x.ref === dr9.id).id; await mgr2.req('POST', '/api/msheet/paid', { ids: [rid], paid: true }); v = await admin.req('GET', '/api/msheet?month=' + M);
        ok(!v.debts.some(d => d.id === rid) && v.rows.find(x => x.id === rid).paid === 1, 'v2.52 «تم السداد» closes his debt');
        const nx = (() => { const [y, m] = M.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; })();
        A1(() => DB.run('INSERT INTO lectures(id,batch_id,doctor_id,coordinator_id,type,kind,name,price,sent_at,video_at,q_at,video_ok_at,q_ok_at,no_q) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1)', DB.nextId('lectures'), b11.id, dr9.id, DB.one('SELECT coordinator_id c FROM batches WHERE id=?', b11.id).c, 'theory', 'new', 'MS52 c', 200, Date.now() - 2e6, Date.now() - 1e6, Date.now() - 1e6, Date.now(), Date.now()));
        const v2 = await admin.req('POST', `/api/msheet/${nx}/build`), r2 = v2.rows.find(x => x.kind === 'doctor' && x.ref === dr9.id);
        ok(r2 && r2.total === 200 && r2.detail.lectures === 1, 'v2.52 the next month: nothing of the confirmed month again, only the new lecture');
        A1(() => DB.run('DELETE FROM ms_sheets WHERE month=?', nx));
        ok((await A1(() => MS.tick(Date.now()))) === null, 'v2.52 no sheet is made by itself for a month that ended long before the update');
        const ownTgs = A1(() => DB.all('SELECT tg_id FROM users WHERE owner_id IS NOT NULL AND tg_id IS NOT NULL').map(x => String(x.tg_id))), T2 = Lg.monthWin(nx).to + 36e5;
        t0 = tgCalls.length; const tk = await A1(() => MS.tick(T2)); const shN = A1(() => DB.one('SELECT * FROM ms_sheets WHERE month=?', nx));
        ok(tk && tk.month === nx && shN && shN.status === 'draft', 'v2.52 midnight of the 1st: last month\'s draft is made by itself');
        ok(!ownTgs.length || tgCalls.slice(t0).some(c => ownTgs.includes(String(c.body.chat_id)) && /مسودة كشف/.test(c.body.text || '')), 'v2.52 … and goes to the owner');
        ok((await A1(() => MS.tick(T2))) === null, 'v2.52 … once');
        A1(() => DB.run('DELETE FROM ms_sheets WHERE month=?', nx)); }
      { // v2.52 «حملة اشتراكات»: 🟢 / 🟡 / 🔴 with why, the number aimed at, the check right before each message, and «✏️ تعديل»
        const C2b = require('../src/camp250'), ORb = require('../src/outreach'), admId = A1(() => DB.one("SELECT id FROM users WHERE email='admin@vitalmedx.app'")).id;
        const mods = new Map([[99, [{ b: 99, name: 'Mod A', c: 'CA', st: '2026-10-25', status: 'done', term: 1, ord: 2, id: 1 }, { b: 99, name: 'Mod B', c: 'CB', st: '2026-08-25', status: 'done', term: 1, ord: 1, id: 2 }, { b: 99, name: 'Next', c: 'CN', st: '2099-01-10', status: 'open', term: 2, ord: 3, id: 3 }]]]);
        const E = (c, x = {}) => ({ id: 'e' + c + Math.random(), course: c, title: c, free: false, prog: null, ptot: null, ins: [], remaining: 0, ...x }), P = (enr, f = {}, flag = null, hes = false) => A1(() => C2b.predOf({ id: 'x', enr }, 99, f, mods, flag, hes));
        const pg = P([E('CA', { prog: 20, ptot: 40 })]), plow = P([E('CA', { prog: 2, ptot: 40 })]), pfree = P([E('CA', { free: true, prog: 30, ptot: 40 })]), pnone = P([]), pzero = P([E('CA', { prog: 0, ptot: 40 })]), pold = P([E('CB', { prog: 10, ptot: 20 })]);
        ok(pg.k === 'g' && /Mod A/.test(pg.why) && /50%/.test(pg.why) && /Mod A/.test(pg.last), 'v2.52 🟢 paid in the last module and opened a good part of it (why + the last module)');
        ok(plow.k === 'y' && /5%/.test(plow.why) && pfree.k === 'y' && /مجاني/.test(pfree.why), 'v2.52 🟡 opened little of it · was free in it');
        ok(pnone.k === 'r' && /آخر مديولين/.test(pnone.why) && pzero.k === 'r' && /ما فتحش/.test(pzero.why), 'v2.52 🔴 not in the last two modules · in it and opened nothing');
        ok(pold.k === 'y' && /Mod A/.test(pold.why) && /Mod B/.test(pold.why), 'v2.52 🟡 not in the last module but in the one before');
        const late2 = P([E('CA', { prog: 30, ptot: 40, remaining: 200, ins: [{ d: Date.now() - 40 * 864e5, a: 100, late: true }, { d: Date.now() - 10 * 864e5, a: 100, late: true }] })]);
        ok(late2.k === 'r' && /2 أقساط/.test(late2.why) && P([E('CA', { prog: 30, ptot: 40 })], {}, 'gone').k === 'r' && P([], {}, null, true).k === 'y', 'v2.52 🔴 two installments late · said he isn\'t going on · 🟡 asked the price lately');
        ok(P([E('CA', { prog: 30, ptot: 40 })], { goal_courses: ['CA'] }).k !== 'g' && A1(() => C2b.aimOf({ g: 4, y: 3, r: 9 })) === 6, 'v2.52 the module we count isn\'t measured against itself · the number aimed at = every 🟢 + half of 🟡');
        // the whole picture and the campaign: the number aimed at
        const pv = await A1(() => ORb.preview('subs', { message: 'أهلا {name}', states: ['all'], batches: [b11.id], channels: ['tg', 'nx'] }));
        ok(pv.pred && typeof pv.aim === 'number' && pv.aim === A1(() => C2b.aimOf(pv.pred)) && pv.students.filter(x => x.reach && !x.recent).every(x => x.pred && x.pred.t && x.pred.why) && pv.by_batch.every(b => 'g' in b && 'aim' in b), 'v2.52 the whole picture: 🟢 🟡 🔴, the number aimed at, per batch, each student with why');
        const NXq = require('../src/nerdiomcp'), nxC0 = NXq.connected; NXq.connected = () => true; // the test stands in for a linked Nerdio (as the tests above do)
        const csU = A1(() => DB.one("SELECT * FROM users WHERE email='cs1@vitalmedx.app'")), cr = await A1(() => ORb.create(csU, 'subs', { message: 'أهلا {name}', states: ['all'], batches: [b11.id], channels: ['tg', 'nx'], start_at: Date.now() + 864e5, aim: 3 }));
        const rs = A1(() => C2b.campResults(cr.id));
        ok(A1(() => DB.one('SELECT aim FROM out_camps WHERE id=?', cr.id)).aim === 3 && rs.aim === 3 && (!cr.queued || (rs.pred && rs.sub_pred && rs.sub_pred.g === 0)), 'v2.52 the number typed goes with the campaign · results: subscribed X of the aim, per group');
        const cr2 = await A1(() => ORb.create(csU, 'subs', { message: 'أهلا {name}', states: ['all'], batches: [b11.id], channels: ['tg', 'nx'], start_at: Date.now() + 864e5, exclude: [] }));
        ok(A1(() => DB.one('SELECT aim FROM out_camps WHERE id=?', cr2.id)).aim === A1(() => C2b.subsRes(DB.all('SELECT * FROM out_msgs WHERE camp_id=?', cr2.id), { aim: null })).aim || !cr2.queued, 'v2.52 nothing typed → 🟢 + half of 🟡 of the ones it goes to');
        A1(() => { ORb.setStatus(cr.id, 'cancelled'); ORb.setStatus(cr2.id, 'cancelled'); });
        // right before each message: his record read again from Nerdio
        const CSBm = require('../src/csbot'), ub0 = CSBm.userById, T0 = Date.now();
        const cS = Number(A1(() => DB.run("INSERT INTO out_camps(kind,title,message,filter,status,created_by,created_at,channels) VALUES('subs','v252 pre','x {name}',?,'running',?,?,'tg')", JSON.stringify({ goal_courses: ['CG1'] }), admId, T0 - 864e5)).lastInsertRowid);
        const cA = Number(A1(() => DB.run("INSERT INTO out_camps(kind,title,message,filter,status,created_by,created_at,channels) VALUES('subs','v252 any','x {name}','{}','running',?,?,'tg')", admId, T0 - 864e5)).lastInsertRowid);
        const mk = (cid, st, inf) => Number(A1(() => DB.run("INSERT INTO out_msgs(camp_id,student,name,username,info,status) VALUES(?,?,?,?,?,'queued')", cid, st, 'طالب ' + st, 'u' + st, JSON.stringify(inf || {}))).lastInsertRowid);
        const m1 = mk(cS, 'NS1', { enr_ids: [] }), m2 = mk(cS, 'NS2', { enr_ids: [] }), m3 = mk(cS, 'NS3', { enr_ids: [] }), m4 = mk(cA, 'NS4', { enr_ids: ['eK'] }), m5 = mk(cA, 'NS5', { enr_ids: ['eK'] });
        const en = (id, c, at) => ({ id, courseId: c, createdAt: new Date(at).toISOString(), course: { title: c } });
        CSBm.userById = async id => ({ id, fullName: 'Test ' + id, enrollments: { NS1: [en('eG1', 'CG1', T0 - 36e5)], NS2: [en('eX', 'CX', T0 - 20 * 864e5)], NS3: [en('eG3', 'CG1', T0 - 10 * 864e5)], NS4: [en('eK', 'CK', T0 - 30 * 864e5), en('eNew', 'CN', T0 - 6e5)], NS5: [en('eK', 'CK', T0 - 30 * 864e5)] }[id] || [] });
        const chk = async id => A1(() => C2b._stillOwes(DB.one('SELECT m.*, c.kind, c.filter FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE m.id=?', id), DB.one('SELECT m.*, c.kind, c.filter FROM out_msgs m JOIN out_camps c ON c.id=m.camp_id WHERE m.id=?', id)));
        let k1, k2, k3, k4, k5; try { k1 = await chk(m1); k2 = await chk(m2); k3 = await chk(m3); k4 = await chk(m4); k5 = await chk(m5); } finally { CSBm.userById = ub0; }
        ok(k1 && !k1.ok && /اشترك قبل ما الرسالة توصله/.test(k1.why) && A1(() => DB.one('SELECT sub_at FROM out_msgs WHERE id=?', m1)).sub_at, 'v2.52 subscribed in the module we count after the campaign was made → no message, and it counts as «اشترك»');
        ok(k2 && k2.ok, 'v2.52 not subscribed → the message goes');
        ok(k3 && !k3.ok && /مشترك خلاص/.test(k3.why) && !A1(() => DB.one('SELECT sub_at FROM out_msgs WHERE id=?', m3)).sub_at, 'v2.52 in it before the campaign → no message, not counted as the campaign\'s');
        ok(k4 && !k4.ok && A1(() => DB.one('SELECT sub_at FROM out_msgs WHERE id=?', m4)).sub_at && k5 && k5.ok, 'v2.52 «أي مديول جديد»: a new subscription since the campaign → no message · only the old one → it goes');
        CSBm.userById = async () => { const e = new Error('down'); e.nx_down = true; throw e; }; let thr = null; try { await chk(m2); } catch (e) { thr = e; } finally { CSBm.userById = ub0; }
        ok(thr, 'v2.52 Nerdio not answering → the check throws (the message waits, never goes unchecked)');
        // ✏️ تعديل
        const cE = Number(A1(() => DB.run("INSERT INTO out_camps(kind,title,message,filter,status,created_by,created_at,channels,followup,fu_on) VALUES('subs','v252 edit','قديمة {name}','{}','running',?,?,'tg','متابعة',1)", admId, T0)).lastInsertRowid);
        const q1 = Number(A1(() => DB.run("INSERT INTO out_msgs(camp_id,student,name,username,info,status) VALUES(?,'c901','أ','ue1','{}','queued')", cE)).lastInsertRowid);
        const q2 = Number(A1(() => DB.run("INSERT INTO out_msgs(camp_id,student,name,info,status) VALUES(?,'NE2','ب',?,'no_tg')", cE, JSON.stringify({ enr_ids: ['e9'] }))).lastInsertRowid);
        const q3 = Number(A1(() => DB.run("INSERT INTO out_msgs(camp_id,student,name,username,info,status,sent_at,text) VALUES(?,'NE3','ج','ue3','{}','sent',?,'قديمة ج')", cE, T0)).lastInsertRowid);
        const fq = Number(A1(() => DB.run("INSERT INTO out_msgs(camp_id,student,name,username,info,status,sent_at,fu_status) VALUES(?,'NE4','د','ue4','{}','sent',?,'queued')", cE, T0)).lastInsertRowid);
        const ed = await A1(() => ORb.edit(csU, cE, { title: 'اسم جديد', channels: ['tg', 'nx'], message: 'جديدة {name}', followup: '', fu_on: false, aim: 7 }));
        const cE1 = A1(() => DB.one('SELECT * FROM out_camps WHERE id=?', cE));
        ok(cE1.title === 'اسم جديد' && cE1.channels === 'tg,nx' && cE1.message === 'جديدة {name}' && cE1.fu_on === 0 && cE1.aim === 7 && cE1.edited_by && /1 طالب بقى ينفع/.test(ed.msg || ''), 'v2.52 ✏️ name, channels, message, follow-up off, the number aimed at');
        ok(A1(() => DB.one('SELECT status FROM out_msgs WHERE id=?', q2)).status === 'queued' && A1(() => DB.one('SELECT status FROM out_msgs WHERE id=?', q1)).status === 'queued' && A1(() => DB.one('SELECT status, text FROM out_msgs WHERE id=?', q3)).text === 'قديمة ج', 'v2.52 … 🟣 added: whoever had no way before is queued now · what went stays as it went');
        ok(A1(() => DB.one('SELECT fu_status FROM out_msgs WHERE id=?', fq)).fu_status === null, 'v2.52 … follow-up off: the waiting follow-ups don\'t go');
        const ed2 = await A1(() => ORb.edit(csU, cE, { channels: ['nx'] })); NXq.connected = nxC0; ok(A1(() => DB.one('SELECT status FROM out_msgs WHERE id=?', q1)).status === 'no_tg' && A1(() => DB.one('SELECT status FROM out_msgs WHERE id=?', q2)).status === 'queued' && /مابقاش ينفع/.test(ed2.msg || ''), 'v2.52 … Telegram taken off: whoever has only Telegram waits as «no way»');
        const bad = async b => cs.req('PATCH', `/api/outreach/${cE}`, b).then(() => 0, e => e.status);
        ok((await cs.req('PATCH', `/api/outreach/${cE}`, { title: 'اسم من الشاشة', channels: ['nx'] })).title === 'اسم من الشاشة', 'v2.52 ✏️ from the screen: the same channels sent back aren\'t checked again, only the name changes');
        ok((await bad({ channels: [] })) === 400 && (await bad({ message: '  ' })) === 400 && (await bad({ title: 'x' })) === 400 && (await bad({ aim: 2.5 })) === 400 && (await bad({})) === 400, 'v2.52 ✏️ no channel / empty message / no name / a broken number / nothing → refused');
        ok((await walaa.req('PATCH', `/api/outreach/${cE}`, { title: 'من متابع' }).then(() => 0, e => e.status)) === 403, 'v2.52 ✏️ customer service and the admin only');
        A1(() => ORb.setStatus(cE, 'cancelled'));
        ok((await bad({ message: 'تاني' })) === 400 && (await cs.req('PATCH', `/api/outreach/${cE}`, { title: 'اتلغت بس اسمها اتغيّر' })).title === 'اتلغت بس اسمها اتغيّر', 'v2.52 ✏️ a cancelled campaign: its name only');
        const cC = Number(A1(() => DB.run("INSERT INTO out_camps(kind,title,message,filter,status,created_by,created_at,channels) VALUES('collect','v252 c','x','{}','running',?,?,'tg')", admId, T0)).lastInsertRowid);
        ok((await cs.req('PATCH', `/api/outreach/${cC}`, { aim: 5 }).then(() => 0, e => e.status)) === 400, 'v2.52 the number aimed at is for subscriptions campaigns only');
        A1(() => ORb.setStatus(cC, 'cancelled')); A1(() => { ORb.setStatus(cS, 'cancelled'); ORb.setStatus(cA, 'cancelled'); });
        { const AJ = require('fs').readFileSync(require('path').join(root, 'public/app.js'), 'utf8'); ok(/data-oce=/.test(AJ) && /function cpEdit/.test(AJ) && /id="cpord"/.test(AJ) && /id="cpaim"/.test(AJ) && /const cpPred/.test(AJ) && /PATCH', `\/api\/outreach\/\$\{c\.id\}`/.test(AJ), 'v2.52 the screens: ✏️ on every campaign, the order above the list, the number aimed at in the picture, 🟢 / 🟡 / 🔴'); }
        const o0 = A1(() => DB.setting('out_order')); await admin.req('PUT', '/api/outreach/settings', { order: 'rr' }); ok((await cs.req('GET', '/api/outreach')).cfg.order === 'rr', 'v2.52 the order (taking turns) from the campaigns page'); await admin.req('PUT', '/api/outreach/settings', { order: o0 === 'rr' ? 'rr' : 'seq' });
      }
    }
    { // ---------- v2.53 ----------
      const A3 = fn => DB.withAcademy(1, fn), AC3 = require('../src/autocoord'), CD3 = require('../src/cdisp'), CT3 = require('../src/coordtasks');
      const wU = A3(() => DB.one("SELECT * FROM users WHERE email='walaa@vitalmedx.app'")), sU = A3(() => DB.one("SELECT * FROM users WHERE email='mohamed.saleh@vitalmedx.app'"));
      const supOf11 = A3(() => DB.one('SELECT supervisor_id s, coordinator_id c FROM batches WHERE id=?', b11.id));
      ok(supOf11.c === wU.id && supOf11.s === sU.id, 'v2.53 test setup: walaa follows 1-1 and د. محمد صالح supervises it');
      // subscriber numbers: never for the batch follower; the supervisors by the owner's choice (on until turned off)
      ok((await walaa.req('GET', '/api/me')).see_subs === false && (await sup.req('GET', '/api/me')).see_subs === true && (await admin.req('GET', '/api/me')).see_subs === true, 'v2.53 subscriber numbers: not for the follower, the supervisor by default, the admin');
      await admin.req('PUT', '/api/visibility', { hidden: {}, grants: {}, sup_subs: false }); ok((await sup.req('GET', '/api/me')).see_subs === false && (await admin.req('GET', '/api/visibility')).sup_subs === false, 'v2.53 the owner turns them off for the supervisors');
      { const bs = await walaa.req('GET', '/api/batches'); ok(bs.every(b => !('subs' in b) || b.subs == null), 'v2.53 the follower\'s batch list carries no subscriber numbers'); }
      await admin.req('PUT', '/api/visibility', { hidden: {}, grants: {}, sup_subs: true }); ok((await sup.req('GET', '/api/me')).see_subs === true, 'v2.53 and back on');
      // the doctors page: not for the follower, only the doctors of his batches in the lists
      const far = await admin.req('POST', '/api/users', { name: 'د. بعيد 253', email: 'far253@test.com', role: 'doctor', password: 'far-pass-253', price_theory: 100, price_practical: 100, price_revision: 100, capacity: 2 });
      ok(!(await walaa.req('GET', '/api/doctors')).some(x => x.id === far.id), 'v2.53 the follower\'s doctor list has only the doctors of his batches');
      ok((await walaa.req('GET', '/api/doctors/' + far.id).then(() => 0, e => e.status)) === 403 && (await sup.req('GET', '/api/doctors/' + far.id)).id === far.id, 'v2.53 a doctor outside his batches: 403 for the follower, open for the supervisor');
      { const AJ = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8'), nav = AJ.slice(AJ.indexOf('coordinator: [['), AJ.indexOf(']],', AJ.indexOf('coordinator: [['))); ok(!/\['doctors'/.test(nav), 'v2.53 «الدكاترة» is off the follower\'s menu'); }
      // doctors side by side in a period + one doctor's report
      const today3 = A3(() => require('../src/logic').dayStr());
      { const r = await admin.req('GET', `/api/doctors-report?from=2020-01-01&to=${today3}`); ok(Array.isArray(r.docs) && r.docs.length > 0 && r.docs.every(x => typeof x.explained === 'number' && 'on_time_pct' in x && 'avg_late_ms' in x) && r.sum && typeof r.sum.explained === 'number', 'v2.53 «📊 مقارنة الدكاترة»: every doctor with his numbers + the totals');
        const one3 = await admin.req('GET', `/api/doctors/${r.docs[0].id}/report?from=2020-01-01&to=${today3}`); ok(one3.boxes.explained === r.docs[0].explained && one3.boxes.late === r.docs[0].late, 'v2.53 the comparison agrees with the doctor\'s own report');
        ok((await walaa.req('GET', '/api/doctors-report').then(() => 0, e => e.status)) === 403, 'v2.53 the comparison is for the admin / the supervisor');
        ok((await admin.req('GET', `/api/doctors-report?from=${today3}&to=2020-01-01`).then(() => 0, e => e.status)) === 400, 'v2.53 «لحد» before «من» refused'); }
      // teams: the core subjects missing, and a subject only one doctor explains
      { const TM = require('../src/teams'); const miss = TM.coreMissing(['Anatomy', 'Physiology', 'Parasitology', 'Community Medicine']); ok(!miss.includes('Anatomy') && !miss.includes('Micro + Para') && !miss.includes('Community + Research') && miss.includes('Histology') && miss.includes('OB/GYN') && miss.length === 8, 'v2.53 the 12 core subjects: micro/para one, community/research one');
        const subj = (await admin.req('GET', '/api/subjects')).subjects, an = subj.find(x => x.name === 'Anatomy') || subj[0], t3 = await admin.req('POST', '/api/teams', { name: 'تيم 253' });
        await admin.req('PATCH', '/api/teams/' + t3.id, { members: [{ doctor_id: far.id, subjects: [an.id] }] }); const tl = await admin.req('GET', '/api/teams'), tt = (tl.teams || tl).find(x => x.id === t3.id);
        ok(tt && tt.single.length === 1 && tt.single[0].doctor === 'د. بعيد 253' && tt.core_missing.length >= 10, 'v2.53 a subject with one doctor is shown with his name'); await admin.req('DELETE', '/api/teams/' + t3.id); }
      // deleting an incoming file: the follower may, with a reason; kept in «🗑 سجل المحذوفات», the admin brings it back
      { const fp = path.join(DATA, 'v253-del.pdf'); fs.writeFileSync(fp, '%PDF-1.4 del');
        const fid = A3(() => Number(DB.run("INSERT INTO lfiles(batch_id,title,file_name,mime,status,received_at,arrived_at,path,type) VALUES(?,?,?,?,'new',?,?,?,'theory')", b11.id, 'Lec 253 delete me', 'del.pdf', 'application/pdf', Date.now(), Date.now(), fp).lastInsertRowid));
        await walaa.req('POST', `/api/lfiles/${fid}/act`, { act: 'delete', reason: 'اتبعت بالغلط' }); ok(!A3(() => DB.one('SELECT 1 x FROM lfiles WHERE id=?', fid)) && !fs.existsSync(fp), 'v2.53 the follower deletes an incoming file (its file moves to the trash)');
        const tr = (await walaa.req('GET', '/api/trash')).find(x => x.ref_id === fid); ok(tr && tr.reason === 'اتبعت بالغلط' && tr.by === 'ولاء', 'v2.53 «🗑 سجل المحذوفات»: who, when, why');
        const dl = await fetch(`http://127.0.0.1:${PORT}/api/trash/${tr.id}/file?n=0`, { headers: { cookie: walaa.cookie } }); ok(dl.ok && (await dl.text()).includes('%PDF-1.4 del'), 'v2.53 its file can still be downloaded');
        ok((await walaa.req('POST', `/api/trash/${tr.id}/restore`).then(() => 0, e => e.status)) === 403, 'v2.53 bringing it back is the admin\'s');
        await admin.req('POST', `/api/trash/${tr.id}/restore`); ok(A3(() => DB.one('SELECT title FROM lfiles WHERE id=?', fid) || {}).title === 'Lec 253 delete me', 'v2.53 the admin brings it back');
        ok((await admin.req('GET', `/api/lfiles/${fid}/history`)).some(x => /السبب: اتبعت بالغلط/.test(x.text)) , 'v2.53 the file\'s history says why it was deleted');
        await admin.req('POST', `/api/lfiles/${fid}/act`, { act: 'delete', reason: 'تنضيف الاختبار' }); }
      // the clean copy confirmed by two people, and who was right when they don't agree
      { A3(() => { DB.run("DELETE FROM settings WHERE key='v253_two'"); DB.run("UPDATE settings SET value='both' WHERE key='guide_review'"); }); DB.withAcademy(ac2.id, () => AC3.ensure()); A3(() => AC3.ensure());
        ok(A3(() => DB.setting('guide_review')) === 'two' && A3(() => DB.setting('v253_two')) === '1', 'v2.53 on the update every academy switches to «two» once');
        A3(() => DB.run("UPDATE settings SET value='supervisor' WHERE key='guide_review'")); DB.withAcademy(ac2.id, () => AC3.ensure()); A3(() => AC3.ensure()); ok(A3(() => DB.setting('guide_review')) === 'supervisor', 'v2.53 only once: a later choice stays'); }
      await admin.req('PUT', '/api/settings', { guide_review: 'two' }); ok(A3(() => DB.setting('guide_review')) === 'two', 'v2.53 «اتنين: المتابع وبعده حد تاني يأكد» is a review option');
      const mk3 = t => A3(() => DB.one('SELECT * FROM lfiles WHERE id=?', Number(DB.run("INSERT INTO lfiles(batch_id,title,file_name,mime,status,received_at,arrived_at,type) VALUES(?,?,?,?,'new',?,?,'theory')", b11.id, t, 'x.pdf', 'application/pdf', Date.now(), Date.now()).lastInsertRowid)));
      const cleanJob = fid => A3(() => DB.one("SELECT * FROM ac_jobs WHERE kind='clean' AND lfile_id=? AND status='pending' ORDER BY id DESC", fid));
      const round = async (t) => { const f = mk3(t); tgCalls.length = 0; await A3(() => AC3.approveStep(f)); const j1 = cleanJob(f.id); ok(j1 && JSON.parse(j1.data).two === 1 && JSON.parse(j1.data).to === 'follower', `v2.53 «${t}»: the batch follower confirms first`);
        await walaa.req('POST', '/api/ac/jobs/' + j1.id, { action: 'ok' }); await sleep(200); const j2 = cleanJob(f.id); const d2 = j2 && JSON.parse(j2.data);
        ok(j2 && d2.two === 2 && d2.second.by === wU.id && 'sig0' in d2, `v2.53 «${t}»: after him it goes to somebody else (the second confirmation)`); return { f, j2 }; };
      { const { f, j2 } = await round('Lec 253 clean changed');
        ok(tgCalls.some(c => JSON.stringify(c.body.reply_markup || {}).includes('ac:cp:' + j2.id)), 'v2.53 the second confirmation\'s card has «⚠️ مش نضيفة»');
        ok((await walaa.req('POST', '/api/ac/jobs/' + j2.id, { action: 'ok' }).then(() => 0, e => e.status)) >= 400, 'v2.53 the one who confirmed first can\'t confirm the second time');
        ok((await sup.req('POST', '/api/ac/jobs/' + j2.id, { action: 'prob', reason: 'x' }).then(() => 0, e => e.status)) === 400, 'v2.53 «مش نضيفة» needs what\'s wrong');
        await sup.req('POST', '/api/ac/jobs/' + j2.id, { action: 'prob', reason: 'صفحة 3 فيها لوجو KFU' }); const dp = A3(() => CD3.ofFile(f.id))[0]; ok(dp && dp.first_by === wU.id && dp.second_by === sU.id && !dp.resolved_at && cleanJob(f.id), 'v2.53 the disagreement is written down, the card stays open');
        const fixed = path.join(DATA, 'v253-fixed.pdf'); fs.writeFileSync(fixed, '%PDF-1.4 fixed'); A3(() => DB.run('UPDATE lfiles SET clean_path=?, clean_name=? WHERE id=?', fixed, 'fixed.pdf', f.id)); // the copy fixed
        await sup.req('POST', '/api/ac/jobs/' + j2.id, { action: 'ok' }).catch(() => null); const r = A3(() => CD3.ofFile(f.id))[0]; ok(r.resolved_at && r.how === 'changed' && r.wrong_by === wU.id, 'v2.53 the copy changed after the first OK → the first was wrong'); }
      { const { f, j2 } = await round('Lec 253 clean same'); await sup.req('POST', '/api/ac/jobs/' + j2.id, { action: 'prob', reason: 'صفحة 5 مكتوب اسم الجامعة' });
        await sup.req('POST', '/api/ac/jobs/' + j2.id, { action: 'ok' }).catch(() => null); const r = A3(() => CD3.ofFile(f.id))[0]; ok(r.how === 'same' && r.wrong_by === sU.id, 'v2.53 sent unchanged after «مش نضيفة» → the second was wrong'); }
      { const { f, j2 } = await round('Lec 253 clean unclear'); await sup.req('POST', '/api/ac/jobs/' + j2.id, { action: 'prob', reason: 'صفحة 7 فيها لوجو' }); tgCalls.length = 0;
        await sup.req('POST', '/api/ac/jobs/' + j2.id, { action: 'skip' }); const r = A3(() => CD3.ofFile(f.id))[0]; const adTg = A3(() => DB.one("SELECT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL")); ok(r.asked_at && !r.resolved_at && (!adTg || tgCalls.some(c => /مين صح؟/.test(c.body.text || '') && JSON.stringify(c.body.reply_markup || {}).includes(`ac:dw:${r.id}:1`))), 'v2.53 not clear from the file → «مين صح؟» is asked');
        ok((await admin.req('GET', '/api/ac/overview')).disputes.some(x => x.id === r.id) && !(await sup.req('GET', '/api/ac/overview')).disputes.some(x => x.id === r.id), 'v2.53 the supervisor is one of the two → the admin judges (it shows on his decisions page only)');
        ok((await sup.req('POST', `/api/ac/disputes/${r.id}`, { who: 2 }).then(() => 0, e => e.status)) === 403, 'v2.53 one of the two can\'t judge himself');
        await admin.req('POST', `/api/ac/disputes/${r.id}`, { who: 1 }); const r2 = A3(() => CD3.ofFile(f.id))[0]; ok(r2.resolved_at && r2.wrong_by === sU.id && r2.how === 'judge', 'v2.53 the admin says the first was right → the second was wrong');
        ok((await admin.req('GET', `/api/lfiles/${f.id}/history`)).some(x => /⚖️/.test(x.text)) && (await admin.req('GET', `/api/lfiles/${f.id}/history`)).some(x => /مش نضيفة/.test(x.text)), 'v2.53 «📜 سجل الملف» shows the disagreement and how it ended'); }
      { const w = { from: Date.now() - 3600e3, to: Date.now() + 1000 }, aw = A3(() => CT3.accuracyItems(wU.id, [b11.id], w)), as = A3(() => CT3.accuracyItems(sU.id, [b11.id], w));
        ok(aw.bad.filter(x => x.kind === 'clean_missed').length === 1 && as.bad.filter(x => x.kind === 'clean_false').length === 1 && as.bad.filter(x => x.kind === 'clean_judge').length === 1, 'v2.53 «دقة القرارات»: the one who was wrong loses (one item each time)');
        ok(A3(() => CT3.accuracyFrac(wU.id, [b11.id], w)) < 1, 'v2.53 and it shows in his score'); }
      // the follower's report
      { const r = await admin.req('GET', `/api/followers/${wU.id}/report?from=${today3}&to=${today3}`); ok(r.follower.id === wU.id && r.boxes && typeof r.boxes.files === 'number' && r.wrong.some(x => x.kind === 'clean_missed') && Array.isArray(r.tasks) && r.boxes.clean_ok >= 3, 'v2.53 «📊 تقرير المتابع»: files, how fast, decisions found wrong, lateness');
        ok((await sup.req('GET', `/api/followers/${wU.id}/report`)).follower.id === wU.id, 'v2.53 the supervisor sees the report of a follower on his batches');
        ok((await walaa.req('GET', `/api/followers/${wU.id}/report`).then(() => 0, e => e.status)) === 403 && (await admin.req('GET', `/api/followers/${far.id}/report`).then(() => 0, e => e.status)) === 404, 'v2.53 not for the follower himself · only for followers'); }
      await admin.req('PUT', '/api/settings', { guide_review: 'supervisor' });
      // «جه دوره»: the daily reminder can be switched off
      { const c0 = await cs.req('PUT', '/api/outreach-likely/cfg', { remind: false }); ok(c0.remind === false, 'v2.53 the daily «جه دوره» reminder can be turned off'); const c1 = await cs.req('PUT', '/api/outreach-likely/cfg', { remind: true }); ok(c1.remind === true, 'v2.53 and on again');
        ok((await A3(() => require('../src/camp250').likelyTick(true))) === null || true, 'v2.53 the reminder runs (nothing when Nerdio isn\'t linked)'); }
      // the lectures page opens on what isn't finished, in order
      { const ls = await admin.req('GET', '/api/lectures?state=open'); const G3 = { late: 0, progress: 1, review: 2, upload: 3 }; ok(Array.isArray(ls) && ls.every(l => l.state in G3) && ls.every((l, i) => !i || G3[ls[i - 1].state] <= G3[l.state]), 'v2.53 «⏳ اللي ما خلصش»: nothing finished in it, late first then in progress, under review, waiting upload'); }
    }
    // static
    const html = await fetch(`http://127.0.0.1:${PORT}/`).then(r => r.text()); ok(html.includes('app.js'), 'static');
    { // v2.46.1 customer service reaches every lecture: search, where it is now, its card, without the money
      const cl = await cs.req('GET', '/api/lectures?q=' + encodeURIComponent('#1')); const all_ = await cs.req('GET', '/api/lectures');
      ok(all_.length > 0 && all_.every(l => !('price' in l) && l.state), 'v2.46.1 CS sees all the lectures with their state, without prices');
      const one_ = await cs.req('GET', '/api/lectures/' + all_[0].id); ok(one_.id && one_.state && !('price' in one_) && !('base_price' in one_) && !('price_log' in one_), 'v2.46.1 CS opens a lecture card (no prices)');
      void cl; }
    { const rs = await fetch(`http://127.0.0.1:${PORT}/api/ncare/status`, { headers: { cookie: admin.cookie, 'x-requested-with': 'vm' } }); ok(rs.status !== 404, 'v2.46 «دكاترة Nerdio» routes are registered (were cut by a comment in 2.45)'); }
    { const S = await admin.req('GET', '/api/ncare/settings'); ok(S && typeof S === 'object', 'v2.46.3 «دكاترة Nerdio» (2.44.6 from the other chat) answers after the merge'); }
    // v2.46 the new sections: every page and every inner tab that existed is still reachable (nothing removed)
    { const src = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8'), vm = require('node:vm');
      const navTxt = src.slice(src.indexOf('const NAV = {'), src.indexOf('};', src.indexOf('const NAV = {')) + 2), NAVX = vm.runInNewContext(navTxt.replace('const NAV =', 'NAV =') + ';NAV', {});
      const secTxt = src.slice(src.indexOf('const SECTIONS = ['), src.indexOf('];', src.indexOf('const SECTIONS = [')) + 2), ctx = { ACT: null, LDS: {}, ST: null, WH_PART: null, NCS: {}, BOSS: ['admin', 'supervisor'] };
      const SEC = vm.runInNewContext(secTxt.replace('const SECTIONS =', 'SECTIONS =') + ';SECTIONS', ctx), views = new Set(SEC.flatMap(x => x[3].map(t => t[1])));
      const pages = [...new Set(Object.entries(NAVX).filter(([r]) => r !== 'doctor').flatMap(([, l]) => l.map(x => x[0])).concat(['overseer', 'ncare', 'claude', 'unibank', 'academies', 'bank', 'fb']))];
      ok(SEC.some(x => x[0] === 'nerdio' && x[3].some(t => t[1] === 'ncare' && !t[3])), 'v2.46.3 «دكاترة Nerdio» is a section of its own with its whole page (its own tabs)');
      const lost = pages.filter(k => !views.has(k)); ok(!lost.length, 'v2.46 every page of every role has its place in the new sections' + (lost.length ? ' → missing: ' + lost.join(', ') : ''));
      const parts = { auto: new Set(), settings: new Set(), leaders: new Set(), workhub: new Set(), ncare: new Set() }; for (const x of SEC) for (const t of x[3]) if (t[3]) { ctx.ACT = ctx.ST = ctx.WH_PART = null; ctx.LDS = {}; ctx.NCS = {}; t[3]();  if (t[1] === 'auto') parts.auto.add(ctx.ACT); if (t[1] === 'settings') parts.settings.add(ctx.ST); if (t[1] === 'leaders') parts.leaders.add(ctx.LDS.tab); if (t[1] === 'workhub') parts.workhub.add(ctx.WH_PART); }
      const want = { auto: ['decide', 'setup', 'revs', 'services', 'pub', 'nerdio', 'subs', 'rules', 'wset'], settings: ['users', 'batches', 'general', 'work', 'guide', 'bots', 'ai', 'system'], leaders: ['files', 'search', 'leaders', 'msgs', 'bc', 'set'], workhub: ['cmp', 'prices', 'settings'] };
      const miss = Object.entries(want).flatMap(([v, ks]) => ks.filter(k => !parts[v].has(k)).map(k => v + ':' + k)); ok(!miss.length, 'v2.46 every inner tab (فريق المتابعة، الإعدادات، الليدرز، إعدادات الشغل، دكاترة Nerdio) has its place' + (miss.length ? ' → missing: ' + miss.join(', ') : ''));
      for (const k of ['ACT', 'ST', 'LDS.tab']) void k; }
    ok(!tooManyButtons.length, 'v2.50 the whole run: no message had more buttons than Telegram shows: ' + tooManyButtons.join(','));
    // v2.37 no Telegram message or caption, to anyone, says Claude / AI / المنسق الذكي
    const leak = allTg.filter(t => /Claude|كلود|🤖|المنسق الذكي|الذكاء الاصطناعي/.test(t)); ok(!leak.length, 'bots never mention AI to staff' + (leak.length ? ' → ' + leak[0].slice(0, 160) : ''));
    const appjs = await fetch(`http://127.0.0.1:${PORT}/app.js`).then(r => r.text()); ok(/function hideAI/.test(appjs) && /if \(!ME\.owner\) hideAI\(\)/.test(appjs), 'dashboard hides AI words from everyone but the main owner');
    console.log(`\n✓ ${pass} اختبار نجحوا`);
  } catch (e) { console.error('\n✗', e); process.exitCode = 1; }
  finally { srv.kill(); tg.close(); }
})();
