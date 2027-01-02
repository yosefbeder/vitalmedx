'use strict';
// v2.27 الليدرز والملفات: a separate bot per academy for the batch leaders (students).
// A leader links with a code, then sends lecture files one by one: file → name → subject → type (نظري / عملي / مراجعة).
// Each file lands on the batch coordinator (team bot, with the file and buttons) and in the dashboard, where every step is timed:
// اتعدلت واتبعتت للمشرف → اتبعتت للدكتور → اتشرحت (or: اتبعتت قبل كده / ملغية). Customer service searches everything by meaning, not exact name.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const D = require('./db');
const L = require('./logic');

const TYPES = { theory: 'نظري', practical: 'عملي', revision: 'مراجعة', collection: 'تجميعات', unknown: 'مش عارف النوع' }; // v2.46.15 the sender may not know: the team picks it in the first review
const ST = { draft: 'لسه الليدر بيكمّل بياناته', new: 'وصل · مستني تعديل', sup: 'اتعدلت واتبعتت للمشرف', doctor: 'اتبعتت للدكتور', done: 'اتشرحت ✅', dup: 'اتبعتت قبل كده', cancel: 'ملغية', reused: 'مش متغيرة عن السنة اللي فاتت' };
// v2.46.5 «اترفعت» only once it's really shown on Nerdio
const nxLabel = f => { let st = null; try { st = f.nx_show ? JSON.parse(f.nx_show) : null; } catch { /* */ } return !st || st.state === 'none' ? '' : st.state === 'done' ? ' · 👁 ظاهرة على نيرديو ✅' : ' · ⏳ مستنية إظهار على نيرديو'; };
// v2.46.10 where the team's «كمّل تلقائي» is: the guide being made → ready, waiting for approval
function goStage(f) { if (!f.team_go_at || !['new', 'sup'].includes(f.status)) return null;
  if (f.edit_wait_at && !f.edit_sent_at) return f.edit_file_at ? { k: 'edited', label: '✍️ النسخة المعدّلة اترفعت · أكّد إرسالها للدكتور' } : { k: 'edit', label: '⏳ مستني الملف المعدّل' }; // v2.50 «هعدل الملف بنفسي»
  try { if (one("SELECT 1 x FROM ac_jobs WHERE lfile_id=? AND kind IN ('clean','gbig') AND status='pending'", f.id)) return { k: 'review', label: '📘 الدليل جاهز · مستني الاعتماد' };
    const g = one("SELECT status FROM guides WHERE lfile_id=? ORDER BY id DESC", f.id); if (g && g.status === 'error') return { k: 'error', label: '⚠️ الدليل وقف: افتح الملف' };
    if (g && g.status === 'done' && Date.now() - f.team_go_at > 30 * 60e3) return null; // v2.46.15 the guide is ready and nothing waits: not «being made» (shows its real state)
    return { k: 'making', label: '⏳ بيتجهز الدليل…' }; } catch { return null; } }
const stLabel = f => { const g = goStage(f); return g ? g.label : (ST[f.status] || f.status) + (f.status === 'reused' ? nxLabel(f) : ''); };
const NOTE_KINDS = { cancelled: 'المحاضرة اتلغت', not_ours: 'مش علينا نشرحها', done_before: 'اتشرحت قبل كده', other: 'ملاحظة' };

D.core.exec('CREATE TABLE IF NOT EXISTS ld_bots(aid INTEGER PRIMARY KEY, token TEXT, username TEXT, secret TEXT)');
const ensured = new Set();
function ensure() {
  const aid = D.aid(); if (ensured.has(aid)) return; ensured.add(aid);
  for (const c of ['alert_esc INTEGER', 'link TEXT', 'src TEXT', 'src_leader INTEGER', 'prio INTEGER', 'mod_pick INTEGER', 'arch_at INTEGER', 'arch_sha1 TEXT', 'arch_note TEXT', 'edit_wait_at INTEGER', 'edit_wait_by INTEGER', 'edit_file_at INTEGER', 'edit_file_by INTEGER', 'edit_sent_at INTEGER', 'edit_how TEXT']) { try { D.cur().exec('ALTER TABLE lfiles ADD COLUMN ' + c); } catch {} } // v2.50 edit_*: «هعدل الملف بنفسي»
  for (const c of ['by_user INTEGER', 'batch_id INTEGER']) { try { D.cur().exec('ALTER TABLE leader_msgs ADD COLUMN ' + c); } catch {} }
  D.cur().exec(`CREATE TABLE IF NOT EXISTS leaders(id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL, name TEXT NOT NULL, phone TEXT, module_id INTEGER, code TEXT UNIQUE, tg_id TEXT, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER, created_by INTEGER, linked_at INTEGER, last_at INTEGER);
    CREATE TABLE IF NOT EXISTS lfiles(id INTEGER PRIMARY KEY, batch_id INTEGER, module_id INTEGER, leader_id INTEGER, by_user INTEGER, title TEXT, norm TEXT, subject_id INTEGER, subject_name TEXT, type TEXT,
      file_id TEXT, file_name TEXT, mime TEXT, size INTEGER, sha1 TEXT, path TEXT, status TEXT NOT NULL, step TEXT, chat TEXT, arrived_at INTEGER, received_at INTEGER,
      sup_at INTEGER, sup_by INTEGER, doc_at INTEGER, doc_by INTEGER, done_at INTEGER, done_by INTEGER, closed_at INTEGER, closed_by INTEGER, dup_of INTEGER, dup_lecture INTEGER, lecture_id INTEGER,
      note TEXT, note_kind TEXT, note_by INTEGER, note_at INTEGER, alert_sup INTEGER, alert_doc INTEGER, alert_esc INTEGER, link TEXT);
    CREATE INDEX IF NOT EXISTS lfiles_batch ON lfiles(batch_id, status);
    CREATE TABLE IF NOT EXISTS leader_msgs(id INTEGER PRIMARY KEY, leader_id INTEGER, kind TEXT, text TEXT, file_id TEXT, media TEXT, at INTEGER, reply TEXT, reply_by INTEGER, reply_at INTEGER, read_at INTEGER);
    CREATE TABLE IF NOT EXISTS leader_state(tg_id TEXT PRIMARY KEY, step TEXT, data TEXT, at INTEGER);
    CREATE TABLE IF NOT EXISTS leader_log(leader_id INTEGER, kind TEXT, day TEXT, PRIMARY KEY(leader_id, kind, day));`);
  for (const c of ['by_user INTEGER', 'batch_id INTEGER']) { try { D.cur().exec('ALTER TABLE leader_msgs ADD COLUMN ' + c); } catch {} }
  for (const c of ['src TEXT', 'src_leader INTEGER']) { try { D.cur().exec('ALTER TABLE lfiles ADD COLUMN ' + c); } catch {} }
  for (const c of ['mean_cmp TEXT', 'auto_dup_at INTEGER', 'dup_pct INTEGER', 'dup_ok_at INTEGER', 'dup_ok_by INTEGER', 'mean_at INTEGER', 'nx_show TEXT', 'prio INTEGER', 'mod_pick INTEGER', 'arch_at INTEGER', 'arch_sha1 TEXT', 'arch_note TEXT', 'team_go_at INTEGER', 'team_go_by INTEGER', 'nx_course TEXT', 'nx_section TEXT', 'nx_place TEXT', 'nx_place_by INTEGER', 'nx_place_at INTEGER']) { try { D.cur().exec('ALTER TABLE lfiles ADD COLUMN ' + c); } catch {} } // v2.45 the compare by meaning, done by itself
  try { D.cur().exec("ALTER TABLE leaders ADD COLUMN kind TEXT NOT NULL DEFAULT 'leader'"); } catch {} // v2.45 a student can be added to the bot too (sends files like a leader, not counted as a leader)
  try { D.cur().exec('ALTER TABLE leaders ADD COLUMN cust_id INTEGER'); } catch {} // v2.48.0 👮 the student (his code on «خدمة العملاء») this leader is
  // v2.46.11 files named by a command typed by mistake («لا خلاص», «<<خلصت>>», «تمام»): their name comes from the file
  if (!setting('v24612_titles')) { try { for (const f of all("SELECT id, title, file_name FROM lfiles WHERE title IS NOT NULL")) if (isJunkTitle(f.title) && f.file_name) run('UPDATE lfiles SET title=? WHERE id=?', fileTitle(f), f.id); } catch (e) { console.error('v24612 titles', e.message); } run("INSERT INTO settings(key,value) VALUES('v24612_titles','1') ON CONFLICT(key) DO NOTHING"); } // v2.46.12 the wider rule («وقف الملف هذا خلاص»)
  if (!setting('v24611_titles')) { try { for (const f of all("SELECT id, title, file_name FROM lfiles WHERE title IS NOT NULL")) if (isJunkTitle(f.title) && f.file_name) run('UPDATE lfiles SET title=? WHERE id=?', fileTitle(f), f.id); } catch (e) { console.error('v24611 titles', e.message); } run("INSERT INTO settings(key,value) VALUES('v24611_titles','1') ON CONFLICT(key) DO NOTHING"); }
}
const one = (s, ...a) => D.one(s, ...a), all = (s, ...a) => D.all(s, ...a), run = (s, ...a) => D.run(s, ...a);
const J = s => { try { return JSON.parse(s || '{}'); } catch { return {}; } };
const setting = (k, d) => { const r = one('SELECT value FROM settings WHERE key=?', k); return r && r.value !== '' && r.value != null ? r.value : d; };
const cfg = () => ({ sla_sup: Number(setting('ld_sla_sup', 30)) || 30, sla_doc: Number(setting('ld_sla_doc', 60)) || 60, sla_esc: Number(setting('ld_sla_esc', 30)) || 30, remind: setting('ld_remind', '12:30'), friday: setting('ld_friday', '1') === '1' });

/* ---------------- smart matching (names differ from leader to leader; content is the same) ---------------- */
const STOP = new Set(['lec', 'lect', 'lecture', 'lectures', 'l', 'part', 'pt', 'pdf', 'pptx', 'ppt', 'docx', 'doc', 'final', 'edited', 'edit', 'new', 'copy', 'the', 'of', 'and', 'in', 'to', 'a', 'an', 'for', 'on', 'dr', 'doctor', 'slides', 'slide', 'file', 'v', 'version', 'محاضره', 'المحاضره', 'محاضرات', 'د', 'دكتور', 'ملف', 'جزء', 'الجزء', 'نسخه', 'معدله', 'و', 'في', 'من', 'على', 'عن']);
const SYN = { cvs: 'cardiovascular', cardio: 'cardiovascular', cardiac: 'heart', git: 'gastrointestinal', gi: 'gastrointestinal', cns: 'nervous', neuro: 'nervous', resp: 'respiratory', rs: 'respiratory', msk: 'musculoskeletal', phys: 'physiology', physio: 'physiology', anat: 'anatomy', path: 'pathology', patho: 'pathology', pharm: 'pharmacology', pharma: 'pharmacology', biochem: 'biochemistry', histo: 'histology', micro: 'microbiology', immuno: 'immunology', prac: 'practical', pract: 'practical', practical: 'practical', theo: 'theory', theoretical: 'theory', rev: 'revision', revision: 'revision', intro: 'introduction', ch: 'chapter', chap: 'chapter',
  اناتومي: 'anatomy', تشريح: 'anatomy', فسيولوجي: 'physiology', فيزيولوجي: 'physiology', فارما: 'pharmacology', فارماكولوجي: 'pharmacology', باثولوجي: 'pathology', هستولوجي: 'histology', هيستولوجي: 'histology', بايوكيمستري: 'biochemistry', بيوكيميا: 'biochemistry', ميكرو: 'microbiology', ميكروبيولوجي: 'microbiology', عملي: 'practical', نظري: 'theory', مراجعه: 'revision', مقدمه: 'introduction', القلب: 'heart', قلب: 'heart' };
const NUMW = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', first: '1', second: '2', third: '3', fourth: '4', fifth: '5', i: '1', ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9', x: '10', الاول: '1', الاولي: '1', الثاني: '2', الثانيه: '2', التاني: '2', التانيه: '2', الثالث: '3', الثالثه: '3', التالت: '3', التالته: '3', الرابع: '4', الخامس: '5' };
function normText(s) {
  return L.toEn(String(s || '')).toLowerCase().replace(/\.(pdf|pptx?|docx?|mp4|zip|rar)$/i, ' ').replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2').replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim();
}
function tokens(s) {
  const out = [];
  for (let w of normText(s).split(' ')) { if (!w) continue; if (w.startsWith('ال') && w.length > 4 && !SYN[w]) { const b = w.slice(2); if (SYN[b]) w = b; } w = NUMW[w] || SYN[w] || w; if (!STOP.has(w)) out.push(w); }
  return out;
}
const grams = s => { const t = ` ${s} `, g = new Map(); for (let i = 0; i < t.length - 2; i++) { const k = t.slice(i, i + 3); g.set(k, (g.get(k) || 0) + 1); } return g; };
function dice(a, b) { if (!a || !b) return 0; const A = grams(a), B = grams(b); let n = 0, ta = 0, tb = 0; for (const v of A.values()) ta += v; for (const v of B.values()) tb += v; for (const [k, v] of A) if (B.has(k)) n += Math.min(v, B.get(k)); return (2 * n) / (ta + tb || 1); }
const tokEq = (x, y) => x === y || (x.length >= 4 && y.length >= 4 && (x.startsWith(y) || y.startsWith(x))) || (x.length >= 5 && y.length >= 5 && dice(x, y) >= 0.72);
// 0..1 — how likely two lecture names mean the same lecture
function similarity(a, b) {
  const ta = tokens(a), tb = tokens(b); if (!ta.length || !tb.length) return 0;
  const na = ta.filter(t => /^\d+$/.test(t)), nb = tb.filter(t => /^\d+$/.test(t)), wa = ta.filter(t => !/^\d+$/.test(t)), wb = tb.filter(t => !/^\d+$/.test(t));
  let hit = 0; const used = new Set(); for (const x of wa) { const j = wb.findIndex((y, i) => !used.has(i) && tokEq(x, y)); if (j >= 0) { used.add(j); hit++; } }
  const tok = wa.length + wb.length ? (2 * hit) / (wa.length + wb.length) : 0;
  let s = 0.65 * tok + 0.35 * dice(wa.join(' '), wb.join(' '));
  if (na.length && nb.length) s *= na.some(n => nb.includes(n)) ? 1.08 : 0.4; // «Lec 3» vs «Lec 4» are different lectures
  return Math.max(0, Math.min(1, s));
}
function rank(q, items, key = x => x.title, min = 0.2) { return items.map(x => ({ ...x, score: similarity(q, key(x)) })).filter(x => x.score >= min).sort((a, b) => b.score - a.score); }

/* ---------------- shared helpers ---------------- */
const botOf = aid => D.core.prepare('SELECT * FROM ld_bots WHERE aid=?').get(aid) || {};
const TGAPI = () => process.env.TG_API || 'https://api.telegram.org';
async function tg(method, body) {
  const b = botOf(D.aid()); if (!b.token) return null;
  if (body && typeof body.text === 'string') body = { ...body, text: L.toEn(body.text).slice(0, 4000) };
  try { body = require('./codefmt').body(body); } catch { /* */ }
  try { const r = await fetch(`${TGAPI()}/bot${b.token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }); const j = await r.json(); if (!j.ok) console.error('ld tg', method, j.description); return j.ok ? j.result : null; } catch (e) { console.error('ld tg', method, e.message); return null; }
}
const say = (chat, text, extra = {}) => tg('sendMessage', { chat_id: chat, text, ...extra });
const say0 = (...a) => say(...a);
const ik = rows => ({ reply_markup: { inline_keyboard: rows } });
const MENU = { send: '📤 ابعت محاضرة', tt: '📅 ابعت جدول', msg: '✉️ رسالة للإدارة', fb: '💬 فيدباك' };
const menuKb = () => ({ reply_markup: { keyboard: [[{ text: MENU.send }, { text: MENU.tt }], [{ text: MENU.msg }, { text: MENU.fb }]], resize_keyboard: true, is_persistent: true } });
const isMenu = t => Object.values(MENU).includes(t);
const state = chat => { const s = one('SELECT * FROM leader_state WHERE tg_id=?', chat); return s ? { step: s.step, data: J(s.data) } : { step: 'idle', data: {} }; };
const setState = (chat, step, data = {}) => run('INSERT INTO leader_state(tg_id,step,data,at) VALUES(?,?,?,?) ON CONFLICT(tg_id) DO UPDATE SET step=excluded.step, data=excluded.data, at=excluded.at', chat, step, JSON.stringify(data), Date.now());
const batchOf = id => one('SELECT b.*, un.name uni FROM batches b LEFT JOIN universities un ON un.id=b.university_id WHERE b.id=?', id) || {};
const userName = id => (id ? (one('SELECT name FROM users WHERE id=?', id) || {}).name : null) || null;
const modName = id => { if (!id) return null; try { const m = one('SELECT name FROM modules WHERE id=?', id); return m && m.name; } catch { return null; } };
// v2.40 the team can send through the leaders bot too (owner, batch follower, supervisor, customer service): same Telegram account as the team bot
const STAFF_ROLES = { admin: 'الإدارة', supervisor: 'المشرف', coordinator: 'متابع الدفعة', cs: 'خدمة العملاء' };
const staffOf = chat => one(`SELECT * FROM users WHERE tg_id=? AND active=1 AND role IN (${Object.keys(STAFF_ROLES).map(r => `'${r}'`).join(',')})`, chat);
function staffBatches(sf) { const ids = L.batchIds(sf); return all('SELECT b.id, b.code, un.name uni FROM batches b LEFT JOIN universities un ON un.id=b.university_id WHERE b.active=1 ORDER BY un.name, b.code').filter(b => !ids || ids.includes(b.id)); }
function srcLabel(f) { if (!f.by_user) return null; if (f.src === 'student') return 'طالب'; if (f.src === 'leader') { const l = f.src_leader && one('SELECT name FROM leaders WHERE id=?', f.src_leader); return l ? `الليدر ${l.name}` : 'ليدر (مش محدد)'; } return null; }
function staffWho(f) { const u = f.by_user ? one('SELECT name, role FROM users WHERE id=?', f.by_user) : null; if (!u) return '🎧 خدمة العملاء'; const sl = srcLabel(f); return `${u.role === 'cs' ? '🎧 ' : ''}${STAFF_ROLES[u.role] || ''} (${u.name})${sl ? ` · جاية من ${sl}` : ''}`; }
// the module a leader is sending for: his own, else the batch's open module running today
// v2.44 two (or more) modules running together now: the sender picks, the bot never guesses one of them
function parallelModules(d) {
  try { require('./modules').ensure(); const t = L.dayStr();
    if (d.leader_id) { const ld = one('SELECT module_id FROM leaders WHERE id=?', d.leader_id); if (ld && ld.module_id) { const m = one('SELECT * FROM modules WHERE id=?', ld.module_id); if (m && m.status === 'open' && (!m.end_date || m.end_date >= t)) return []; } }
    return all("SELECT id, name, code FROM modules WHERE batch_id=? AND status='open' AND start_date IS NOT NULL AND start_date<=? AND (end_date IS NULL OR end_date>=?) ORDER BY term, ord, id", d.batch_id, t, t); } catch { return []; } }
function curModule(ld) {
  try { require('./modules').ensure(); const t = L.dayStr();
    if (ld.module_id) { const m = one('SELECT * FROM modules WHERE id=?', ld.module_id); if (m && m.status === 'open' && (!m.end_date || m.end_date >= t)) return m.id; } // a manual pick lasts while that module runs
    const ms = all("SELECT * FROM modules WHERE batch_id=? AND status='open' ORDER BY term, ord", ld.batch_id);
    const now = ms.filter(m => m.start_date && m.start_date <= t && (!m.end_date || m.end_date >= t));
    const next = ms.filter(m => m.start_date && m.start_date > t).sort((a, b) => (a.start_date < b.start_date ? -1 : 1));
    return (now[0] || ms.find(m => !m.start_date && (!m.end_date || m.end_date >= t)) || next[0] || {}).id || null; } catch { return ld.module_id || null; }
}
function newCode() { for (;;) { const c = String(crypto.randomInt(100000, 999999)); if (!one('SELECT 1 FROM leaders WHERE code=?', c)) return c; } }
// a lecture link in a message: the URL (also hidden text links), and whatever text came with it as the name
// v2.46.11 «خلصت», «لا خلاص», «<<خلصت>>», «تمام»…: a command, never the name of a lecture
const isDone = t => /^(لا\s+)?(خلصت|خلصنا|خلاص|خلص|تم|done|finish(ed)?|\/done|كده خلاص|بس كده)$/i.test(String(t || '').replace(/[^\p{L}\p{N}\s/]+/gu, ' ').replace(/\s+/g, ' ').trim());
// v2.46.12 a sentence made only of stop / cancel / done words («وقف الملف هذا خلاص», «الغي ده», «مش عايزه») is a message, never a title
const STOPW = new Set(['وقف', 'اوقف', 'أوقف', 'وقفه', 'الغي', 'ألغي', 'الغى', 'الغيه', 'إلغاء', 'الغاء', 'امسح', 'امسحه', 'شيل', 'شيله', 'cancel', 'stop', 'delete', 'خلاص', 'خلص', 'خلصت', 'خلصنا', 'تم', 'done', 'الملف', 'ملف', 'المحاضره', 'المحاضرة', 'محاضره', 'محاضرة', 'هذا', 'هذه', 'ده', 'دي', 'دا', 'ديه', 'دول', 'كده', 'كدا', 'بس', 'مش', 'عايز', 'عايزه', 'عاوز', 'عاوزه', 'لا', 'لأ', 'يا', 'معلش', 'غلط', 'بالغلط', 'the', 'file', 'this', 'it', 'please', 'لو', 'سمحت', 'تمام', 'اوك', 'ok']);
const STOPV = /^(وقف|اوقف|أوقف|وقفه|الغي|ألغي|الغى|الغيه|إلغاء|الغاء|امسح|امسحه|شيل|شيله|cancel|stop|delete|غلط|بالغلط|خلاص|خلص|خلصت|تم|done)$/i;
const stopSentence = t => { const ws = String(t || '').replace(/[^\p{L}\p{N}\s]+/gu, ' ').trim().split(/\s+/).filter(Boolean); return ws.length > 0 && ws.length <= 8 && ws.every(w => STOPW.has(w.toLowerCase())) && ws.some(w => STOPV.test(w)); };
// v2.46.15 a forwarded system message as the caption («⏰ متأخر: محاضرة #247 … دفعة 1 → N1 … 31د») is no lecture name: the bot asks for the name
const sysText = t => { const x = String(t || ''); return x.length > 90 || (x.match(/\n/g) || []).length >= 2 || /#\d{2,}|دفعة\s*\S*\s*\d|\d+\s*(د|دقيقة|دقايق|ساعة)\b|متأخر|اتعتمدت|ماترفعتش|مااترفعتش|المسؤول:|كود الملف|📍|⏰|⚠️|✅|📥/.test(x); };
const isJunkTitle = t => isDone(t) || sysText(t) || stopSentence(t) || /^(تمام|اوك|أوك|ok|okay|شكرا|شكرًا|لا|ايوه|أيوه|اه|آه|\.|\?)$/i.test(String(t || '').replace(/[^\p{L}\p{N}\s]+/gu, ' ').trim()) || String(t || '').replace(/[^\p{L}\p{N}]+/gu, '').length < 2;
const fileTitle = f => String(f.file_name || 'file').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
function linkOf(m) {
  const t = L.toEn(m.text || m.caption || ''), ents = m.entities || m.caption_entities || [];
  const tl = ents.find(e => e.type === 'text_link' && e.url); let url = tl ? tl.url : null, raw = '';
  if (!url) { const u = /(https?:\/\/\S+|(?:www\.|drive\.google\.com|docs\.google\.com|t\.me\/|youtu\.be\/|youtube\.com\/)\S+)/i.exec(t); if (u) { raw = u[1]; url = /^https?:/i.test(raw) ? raw : 'https://' + raw; } }
  if (!url) return null;
  return { url, rest: (raw ? t.replace(raw, '') : t).replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim() };
}
const subjectsAll = () => all('SELECT id, name FROM subjects WHERE active=1 ORDER BY name');
function batchSubjects(bid) {
  const c = {}; const add = (id, n) => { if (id) c[id] = (c[id] || 0) + n; };
  for (const r of all('SELECT subject_id, COUNT(*) n FROM lectures WHERE batch_id=? AND subject_id IS NOT NULL AND sent_at>? GROUP BY subject_id', bid, Date.now() - 120 * L.DAY)) add(r.subject_id, r.n);
  for (const r of all('SELECT subject_id, COUNT(*) n FROM lfiles WHERE batch_id=? AND subject_id IS NOT NULL GROUP BY subject_id', bid)) add(r.subject_id, r.n * 2);
  const by = Object.fromEntries(subjectsAll().map(s => [s.id, s])); try { for (const h of require('./autocoord').hiddenSubjects(bid)) delete c[h]; } catch { /* */ }
  return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([id]) => by[id]).filter(Boolean).slice(0, 8);
}
const nFiles = n => (n === 1 ? 'ملف واحد' : n === 2 ? 'ملفين' : n >= 3 && n <= 10 ? `${n} ملفات` : `${n} ملف`);
const subjLabel = f => f.subject_id ? ((one('SELECT name FROM subjects WHERE id=?', f.subject_id) || {}).name || f.subject_name) : f.subject_name;
function fileDir() { const aid = D.aid(), dir = path.join(D.DATA_DIR, 'leaders', ...(aid === 1 ? [] : [`a${aid}`])); fs.mkdirSync(dir, { recursive: true }); return dir; }
function storeBuf(id, name, buf) { const fp = path.join(fileDir(), `lf-${id}-${String(name || 'file').replace(/[^\w.\-]+/g, '_').slice(-60)}`); fs.writeFileSync(fp, buf); return fp; }
async function download(fileId) {
  const b = botOf(D.aid()); if (!b.token) return null; const f = await tg('getFile', { file_id: fileId }); if (!f || !f.file_path) return null;
  if (require('node:path').isAbsolute(f.file_path) && fs.existsSync(f.file_path)) return fs.readFileSync(f.file_path); // local Bot API server sharing the disk
  for (let i = 0; i < 2; i++) { try { const r = await fetch(`${TGAPI()}/file/bot${b.token}/${f.file_path}`, { signal: AbortSignal.timeout(300e3) }); if (r.ok) return Buffer.from(await r.arrayBuffer()); } catch { /* retry once (big files) */ } }
  return null;
}
async function fileBuf(f) { if (f.path && fs.existsSync(f.path)) return fs.readFileSync(f.path); if (f.file_id) { const b = await download(f.file_id); if (b) { const fp = storeBuf(f.id, f.file_name, b); run('UPDATE lfiles SET path=? WHERE id=?', fp, f.id); return b; } } return null; }

/* ---------------- the leaders bot ---------------- */
const DAILY = [
  n => `أهلًا يا ${n} 👋 إزيك؟ يارب تكون بخير.\nلو نزلتلكم محاضرات جديدة النهارده ابعتهالنا هنا، ملف ملف 📤`,
  n => `صباح الفل يا ${n} ☀️ طمّنا عليك.\nفيه محاضرات جديدة النهارده؟ ابعتها هنا عشان نلحق نجهزها بسرعة.`,
  n => `إزيك يا ${n}؟ 🌿 يارب يومك يكون حلو.\nلو عندك أي محاضرة جديدة ابعتها، وبعد كل ملف اكتب اسمه واختار المادة والنوع.`,
  n => `أهلًا يا ${n} 🙌 متابعتك فارقة معانا جدًا.\nلو فيه محاضرات نزلت النهارده ابعتها هنا، ولما تخلص اكتب «خلصت».`,
  n => `يا هلا يا ${n} 👋 عامل إيه النهارده؟\nمستنيين أي محاضرات جديدة منك، ابعتها ملف ملف وإحنا نكمّل الباقي.`,
];
const HOWTO = 'ابعت ملف المحاضرة هنا (PDF أو باوربوينت أو صورة) أو لينكها (درايف / تليجرام)، ملف ملف.\nبعد كل ملف هسألك:\n1️⃣ اسم المحاضرة (لو كتبته في الكابشن بنعدّي السؤال ده)\n2️⃣ المادة\n3️⃣ نظري ولا عملي ولا مراجعة\nولما تخلص كل الملفات اكتب «خلصت» ✅';
async function onUpdate(aid, u) {
  return D.withAcademy(aid, async () => {
    ensure();
    if (u.callback_query) return onCb(u.callback_query);
    const m = u.message; if (!m || !m.chat || m.chat.type !== 'private') return null;
    const chat = String(m.chat.id), text = L.toEn((m.text || '').trim());
    let ld = one('SELECT * FROM leaders WHERE tg_id=? AND active=1', chat);
    if (!ld) { const sf = staffOf(chat); if (sf) return onStaff(chat, sf, m, text); }
    if (!ld) {
      const code = (/\d{6}/.exec(text) || [])[0], hit = code && one('SELECT * FROM leaders WHERE code=? AND active=1', code);
      if (!hit) return say(chat, /^\/start/.test(text) ? 'أهلًا بيك 👋\nاكتب الكود اللي وصلك من الأكاديمية عشان نربط حسابك.' : 'الكود ده مش صح. اكتب الكود اللي وصلك (6 أرقام)، ولو مش معاك كلّم مسؤول دفعتك.');
      if (hit.tg_id && String(hit.tg_id) !== chat) { // v2.46.7 a code works once: another account can't take the leader's place (the follower is told)
        try { const b = one('SELECT code, coordinator_id, supervisor_id FROM batches WHERE id=?', hit.batch_id) || {}, who = [m.from && [m.from.first_name, m.from.last_name].filter(Boolean).join(' '), m.from && m.from.username && '@' + m.from.username].filter(Boolean).join(' ');
          for (const uid of [b.coordinator_id, b.supervisor_id].filter(Boolean)) { const x = one('SELECT tg_id FROM users WHERE id=? AND active=1', uid); if (x && x.tg_id) await require('./bot').send(x.tg_id, `⚠️ حد حاول يدخل بوت الليدرز بكود الليدر ${hit.name} (دفعة ${b.code || ''})${who ? `\nالحساب: ${who}` : ''}\nالكود اتقفل ومادخلش. لو الليدر نفسه غيّر حسابه، اعمله «🔄 كود جديد» من «👥 الليدرز».`).catch(() => null); } } catch { /* */ }
        return say(chat, 'الكود ده مستخدم قبل كده من حساب تاني. لو ده كودك وغيّرت حسابك، كلّم مسؤول دفعتك يعملك كود جديد.'); }
      run('UPDATE leaders SET tg_id=NULL WHERE tg_id=?', chat); run('UPDATE leaders SET tg_id=?, linked_at=? WHERE id=?', chat, Date.now(), hit.id); ld = one('SELECT * FROM leaders WHERE id=?', hit.id);
      const mn = modName(curModule(ld));
      return say(chat, `أهلًا يا ${ld.name} 👋 حسابك اتربط ✅${ld.kind === 'student' ? '\nشكرًا إنك بتساعدنا 🤍 أي محاضرة توصلك ابعتهالنا هنا.' : ''}\n${mn ? `هنستقبل منك محاضرات مديول «${mn}».\n` : ''}\n${HOWTO}\n\nوتقدر من تحت تبعت رسالة للإدارة أو فيدباك في أي وقت.`, menuKb());
    }
    run('UPDATE leaders SET last_at=? WHERE id=?', Date.now(), ld.id);
    if (/^\/start/.test(text)) { setState(chat, 'idle'); const mn = modName(curModule(ld)); return say(chat, `أهلًا يا ${ld.name} 👋${mn ? `\nمديول «${mn}».` : ''}\n\n${HOWTO}`, menuKb()); }
    const file = m.document ? { file_id: m.document.file_id, name: m.document.file_name || 'file', mime: m.document.mime_type, size: m.document.file_size }
      : m.photo ? { file_id: m.photo[m.photo.length - 1].file_id, name: `photo-${m.message_id}.jpg`, mime: 'image/jpeg', size: m.photo[m.photo.length - 1].file_size }
        : m.video ? { file_id: m.video.file_id, name: m.video.file_name || `video-${m.message_id}.mp4`, mime: m.video.mime_type || 'video/mp4', size: m.video.file_size } : null;
    const st = state(chat);
    const link = !file && st.step !== 'msg' && st.step !== 'fb' ? linkOf(m) : null;
    // a message / feedback for the admin (text or media)
    if (['msg', 'fb', 'tt', 'note', 'newsubj'].includes(st.step) && /^(إلغاء|الغاء|✖️ ?إلغاء|\/cancel)(@\w+)?$/i.test(text)) { setState(chat, 'idle'); return say(chat, '✖️ اتلغى. مفيش حاجة اتبعتت.', menuKb()); } // v2.46.11
    if ((st.step === 'msg' || st.step === 'fb') && !isMenu(text) && !/^(\/cancel|\/back|إلغاء|الغاء|رجوع|✖️ ?إلغاء|⬅️ ?رجوع)(@\w+)?$/i.test(String(text || '').trim())) { // v2.46.15 /cancel is a cancel, never a message
      const body = text || m.caption || ''; if (!body && !file) return say(chat, 'اكتب رسالتك أو ابعتها صورة/فويس.');
      const media = file || (m.voice ? { file_id: m.voice.file_id, name: 'voice.ogg', mime: 'audio/ogg' } : null);
      const id = Number(run('INSERT INTO leader_msgs(leader_id,batch_id,kind,text,file_id,media,at) VALUES(?,?,?,?,?,?,?)', ld.id, ld.batch_id, st.step, body, media && media.file_id, media ? JSON.stringify(media) : null, Date.now()).lastInsertRowid);
      setState(chat, 'idle'); await notifyMsg(ld, id, st.step, body, !!media);
      return say(chat, st.step === 'fb' ? 'شكرًا جدًا على الفيدباك 🙏 كلامك بيوصل للإدارة على طول، وبناخده بثقة.' : 'رسالتك وصلت للإدارة ✅ هنرد عليك هنا.', menuKb());
    }
    if (text === MENU.msg) { setState(chat, 'msg'); return say(chat, 'اكتب رسالتك للإدارة (أو ابعت صورة / فويس):'); }
    if (text === MENU.fb) { setState(chat, 'fb'); return say(chat, 'قولّنا رأيك بصراحة في أي حاجة: الشرح، التنظيم، المتابعة… الحلو والوحش 🙏'); }
    if (text === MENU.send) { setState(chat, 'idle'); return say(chat, HOWTO); }
    if (text === MENU.tt) { setState(chat, 'tt', { bid: ld.batch_id }); return say(chat, TT_HOWTO); }
    if (st.step === 'tt' && (file || link)) return onTimetable(chat, { id: ld.id, user: null, name: ld.name }, st.data.bid || ld.batch_id, file, m);
    if (link) { // a link to the lecture (Google Drive, Telegram, …): same steps as a file
      const busy = one("SELECT id, step FROM lfiles WHERE chat=? AND status='draft' ORDER BY id LIMIT 1", chat);
      {
        const cap = L.toEn(link.rest).slice(0, 200);
        const id = Number(run("INSERT INTO lfiles(id,batch_id,module_id,leader_id,title,file_name,mime,status,step,chat,arrived_at,link) VALUES(?,?,?,?,?,?,'text/uri-list','draft',?,?,?,?)", D.nextId('lfiles'),
          ld.batch_id, curModule(ld), ld.id, cap || null, link.url.slice(0, 120), cap ? 'subject' : 'title', chat, Date.now(), link.url).lastInsertRowid);
        if (busy) { await say(chat, `استلمت اللينك ✓ هنكمّل بياناته بعد الملف اللي قبله.`, { reply_to_message_id: m.message_id }); return pendingAsk(chat); }
        return prompt(chat, one('SELECT * FROM lfiles WHERE id=?', id));
      }
    }
    if (file) {
      const pending = one("SELECT id FROM lfiles WHERE chat=? AND status='draft' ORDER BY id LIMIT 1", chat), cap0 = L.toEn((m.caption || '').trim()).slice(0, 200), cap = isJunkTitle(cap0) ? '' : cap0; // v2.46.11 «خلصت» as a caption isn't a name
      const id = Number(run("INSERT INTO lfiles(id,batch_id,module_id,leader_id,title,file_id,file_name,mime,size,status,step,chat,arrived_at) VALUES(?,?,?,?,?,?,?,?,?,'draft',?,?,?)", D.nextId('lfiles'),
        ld.batch_id, curModule(ld), ld.id, cap || null, file.file_id, file.name, file.mime || null, file.size || null, cap ? 'subject' : 'title', chat, Date.now()).lastInsertRowid);
      if (pending) { await say(chat, `استلمت «${file.name}» ✓ هنكمّل بياناته بعد الملف اللي قبله.`, { reply_to_message_id: m.message_id }); await pendingAsk(chat); }
      else await prompt(chat, one('SELECT * FROM lfiles WHERE id=?', id));
      const buf = await download(file.file_id); // keep a copy on the server: the coordinator gets it on the team bot and the dashboard can open it
      if (buf) run('UPDATE lfiles SET path=?, size=COALESCE(size,?), sha1=? WHERE id=?', storeBuf(id, file.name, buf), buf.length, crypto.createHash('sha1').update(buf).digest('hex'), id);
      return null;
    }
    { const dx = /^(إلغاء|الغاء|✖️ ?إلغاء|\/cancel|رجوع|⬅️ ?رجوع|\/back)(@\w+)?$/i.test(text) ? one("SELECT * FROM lfiles WHERE chat=? AND status='draft' ORDER BY id LIMIT 1", chat) : null; if (dx) return /رجوع|back/i.test(text) ? draftBack(chat, dx) : draftCancel(chat, dx); if (/^(إلغاء|الغاء|✖️ ?إلغاء|\/cancel)(@\w+)?$/i.test(text)) { setState(chat, 'idle'); return say(chat, '✖️ اتلغى.', menuKb()); } } // v2.46.11
    if (st.step === 'note' && text && !isMenu(text) && !isDone(text)) return saveNote(chat, st.data.fid, text, `الليدر ${ld.name}`);
    if (isDone(text)) { const dr0 = one("SELECT * FROM lfiles WHERE chat=? AND status='draft' ORDER BY id LIMIT 1", chat); if (dr0 && dr0.step === 'title') { await say(chat, `قبل ما تخلص: «${dr0.file_name || 'الملف'}» لسه محتاج اسم المحاضرة.`); return prompt(chat, dr0); } return finish(chat, ld); } // v2.46.11 never the lecture's name
    const d = one("SELECT * FROM lfiles WHERE chat=? AND status='draft' ORDER BY id LIMIT 1", chat);
    if (d && text && st.step === 'newsubj' && d.step === 'subject') return addSubject(chat, ld, d, text);
    if (d && text) {
      if (d.step === 'title') { if (stopSentence(text) && /(^|\s)(وقف|اوقف|أوقف|الغي|ألغي|الغى|الغيه|امسح|امسحه|شيل|شيله|cancel|stop|delete)(\s|$)/i.test(text)) return draftCancel(chat, d); /* v2.46.12 «وقف الملف هذا خلاص» = cancel this file */ if (isJunkTitle(text)) return say(chat, `«${text.slice(0, 30)}» مش اسم محاضرة. اكتب اسم المحاضرة (زي: Lec 5 Cardiac cycle) أو دوس «📄 استخدم اسم الملف».`).then(() => prompt(chat, d)); run("UPDATE lfiles SET title=?, step='subject' WHERE id=?", text.slice(0, 200), d.id); return prompt(chat, one('SELECT * FROM lfiles WHERE id=?', d.id)); }
      if (d.step === 'subject' && !d.mod_pick && parallelModules(d).length >= 2) return prompt(chat, d); // pick the module first
      if (d.step === 'subject') { // typed subject: match it against the academy's list
        const hits = rank(text, subjectsAll(), s => s.name, 0.3).slice(0, 5); const exact = hits.find(h => normText(h.name) === normText(text));
        if (exact) return pickSubject(chat, d, exact.id);
        setState(chat, 'idle', { raw: text.slice(0, 80) });
        return say(chat, hits.length ? `تقصد أنهي مادة؟` : 'مش لاقي المادة دي في القايمة.', ik([...hits.map(h => [{ text: h.name, callback_data: `ld:s:${h.id}` }]), [{ text: `➕ ضيف «${text.slice(0, 30)}» مادة جديدة`, callback_data: 'ld:sa' }]]));
      }
      if (d.step === 'type') { const t = /مش عارف|معرفش|مش متأكد|unknown/i.test(text) ? 'unknown' : /عملي|prac/i.test(text) ? 'practical' : /مراجع|rev/i.test(text) ? 'revision' : /نظري|theo/i.test(text) ? 'theory' : null; if (t) return pickType(chat, d, t); return prompt(chat, d); }
    }
    return say(chat, `${HOWTO}`, menuKb());
  });
}
// v2.40 timetables from the bot: every file is read and merged into the batch's one final list (no duplicates)
const TT_HOWTO = '📅 ابعت جدول المحاضرات (PDF أو صورة أو Word). تقدر تبعت أكتر من جدول لنفس الدفعة، وأنا بدمجهم في جدول نهائي واحد من غير تكرار.\nلما تخلص اكتب «خلصت».';
async function onTimetable(chat, who, bid, file, m) {
  if (!bid) return say(chat, 'اختار الدفعة الأول من «📅 ابعت جدول».');
  const AC = require('./autocoord'), buf = await download(file.file_id); if (!buf) return say(chat, 'مقدرتش أنزّل الملف، ابعته تاني.');
  await say(chat, '⏳ بقرا الجدول…', { reply_to_message_id: m.message_id });
  let items; try { items = await AC.extractPlan(buf, file.name, file.mime); } catch (e) { return say(chat, `مقدرتش أقرا الجدول: ${e.message}`); }
  if (!items.length) return say(chat, 'مالقيتش محاضرات في الملف ده. ابعت صورة أوضح.');
  const mid = curModule({ batch_id: bid, module_id: null }), dir = path.join(D.DATA_DIR, 'plans'); fs.mkdirSync(dir, { recursive: true });
  const fp = path.join(dir, `a${D.aid()}-b${bid}-${Date.now()}-${String(file.name || 'plan').replace(/[^\w.\-]+/g, '_').slice(-40)}`); fs.writeFileSync(fp, buf);
  const r = AC.mergePlan(bid, mid, items, who.user || null, fp);
  try { const bot = require('./bot'), b = batchOf(bid), uid = b.coordinator_id || b.supervisor_id, u = uid && one('SELECT tg_id FROM users WHERE id=? AND active=1', uid); if (u && u.tg_id && u.tg_id !== chat) await bot.send(u.tg_id, `📅 جدول جديد لدفعة ${b.code} من ${who.id ? 'الليدر ' : ''}${who.name}: ${r.added} محاضرة جديدة اتضافت للجدول النهائي (${r.merged} كانت موجودة). الجدول كله ${r.total} محاضرة.`).catch(() => null); } catch { /* optional */ }
  const show = r.plan.slice(0, 40).map(x => `• ${x.subject ? x.subject + ': ' : ''}${x.title}${x.date ? ` (${x.date})` : ''}`).join('\n');
  return say(chat, `✅ اتدمج في الجدول النهائي لدفعة ${batchOf(bid).code}${mid ? ` · ${modName(mid)}` : ''}\n➕ ${r.added} جديدة · 🔁 ${r.merged} كانت موجودة · المجموع ${r.total}\n\n${show}${r.plan.length > 40 ? `\n… و${r.plan.length - 40} كمان (الجدول كامل على الداشبورد)` : ''}\n\nابعت جدول تاني لو فيه، أو اكتب «خلصت».`);
}
// v2.40 a team member sends a lecture through the leaders bot: batch (if more than one) → from whom (student / leader) → name → subject → type
const STAFF_HOWTO = 'ابعت ملف المحاضرة أو لينكها هنا، ملف ملف.\nبعد كل ملف هسألك: الدفعة، وجالك من مين (طالب ولا ليدر، وتقدر تحدد الليدر)، واسم المحاضرة والمادة والنوع.\nبيوصل لمتابع الدفعة والمشرف زي ملفات الليدرز بالظبط.';
async function onStaff(chat, sf, m, text) {
  if (/^\/start/.test(text)) { setState(chat, 'idle'); return say(chat, `أهلًا يا ${sf.name} 👋 (${STAFF_ROLES[sf.role]})\n\n${STAFF_HOWTO}`, menuKb()); }
  if (text === MENU.send) { setState(chat, 'idle'); return say(chat, STAFF_HOWTO); }
  const st0 = state(chat);
  if ((st0.step === 'msg' || st0.step === 'fb') && !isMenu(text) && !/^(\/cancel|\/back|إلغاء|الغاء|رجوع|✖️ ?إلغاء|⬅️ ?رجوع)(@\w+)?$/i.test(String(text || '').trim())) { /* v2.46.15 /cancel is a cancel, never a message to the admin */ const body = text || m.caption || ''; const media0 = m.document || m.photo || m.voice ? (m.voice ? { file_id: m.voice.file_id, name: 'voice.ogg', mime: 'audio/ogg' } : m.document ? { file_id: m.document.file_id, name: m.document.file_name, mime: m.document.mime_type } : { file_id: m.photo[m.photo.length - 1].file_id, name: 'photo.jpg', mime: 'image/jpeg' }) : null;
    if (!body && !media0) return say(chat, 'اكتب رسالتك أو ابعتها صورة/فويس.');
    const id = Number(run('INSERT INTO leader_msgs(leader_id,by_user,batch_id,kind,text,file_id,media,at) VALUES(NULL,?,?,?,?,?,?,?)', sf.id, st0.data.bid || null, st0.step, body, media0 && media0.file_id, media0 ? JSON.stringify(media0) : null, Date.now()).lastInsertRowid);
    setState(chat, 'idle'); await notifyMsg({ id: null, name: `${STAFF_ROLES[sf.role]} ${sf.name}`, batch_id: st0.data.bid || null }, id, st0.step, body, !!media0);
    return say(chat, st0.step === 'fb' ? 'شكرًا على الفيدباك 🙏 وصل للإدارة.' : 'رسالتك وصلت للإدارة ✅', menuKb()); }
  if (text === MENU.msg || text === MENU.fb || text === MENU.tt) { const k = text === MENU.msg ? 'msg' : text === MENU.fb ? 'fb' : 'tt', bs = staffBatches(sf);
    if (bs.length === 1 || (k !== 'tt' && !bs.length)) { setState(chat, k, { bid: bs[0] ? bs[0].id : null }); return say(chat, k === 'tt' ? TT_HOWTO : k === 'msg' ? 'اكتب رسالتك للإدارة:' : 'اكتب الفيدباك:'); }
    if (!bs.length) return say(chat, 'مفيش دفعات متاحة ليك.');
    setState(chat, 'pickb', { k }); const rows = []; for (let i = 0; i < Math.min(bs.length, 40); i += 2) rows.push(bs.slice(i, i + 2).map(b => ({ text: `${b.code}${b.uni ? ' · ' + b.uni : ''}`.slice(0, 32), callback_data: `ld:pb:${b.id}` })));
    if (k !== 'tt') rows.push([{ text: 'مش تبع دفعة معينة', callback_data: 'ld:pb:0' }]); return say(chat, k === 'tt' ? 'الجدول ده تبع أنهي دفعة؟' : 'تبع أنهي دفعة؟', ik(rows)); }
  if (st0.step === 'tt' && (m.document || m.photo)) { const f0 = m.document ? { file_id: m.document.file_id, name: m.document.file_name || 'file', mime: m.document.mime_type } : { file_id: m.photo[m.photo.length - 1].file_id, name: 'table.jpg', mime: 'image/jpeg' }; return onTimetable(chat, { id: null, user: sf.id, name: sf.name }, st0.data.bid, f0, m); }
  const file = m.document ? { file_id: m.document.file_id, name: m.document.file_name || 'file', mime: m.document.mime_type, size: m.document.file_size }
    : m.photo ? { file_id: m.photo[m.photo.length - 1].file_id, name: `photo-${m.message_id}.jpg`, mime: 'image/jpeg', size: m.photo[m.photo.length - 1].file_size }
      : m.video ? { file_id: m.video.file_id, name: m.video.file_name || `video-${m.message_id}.mp4`, mime: m.video.mime_type || 'video/mp4', size: m.video.file_size } : null;
  const st = state(chat), link = !file ? linkOf(m) : null;
  if (file || link) {
    const bs = staffBatches(sf); if (!bs.length) return say(chat, 'مفيش دفعات متاحة ليك على السيستم.');
    const one_ = bs.length === 1 ? bs[0].id : null, cap0 = L.toEn(file ? (m.caption || '').trim() : link.rest).slice(0, 200), cap = isJunkTitle(cap0) ? '' : cap0;
    const pending = one("SELECT id FROM lfiles WHERE chat=? AND status='draft' ORDER BY id LIMIT 1", chat);
    const id = Number(run("INSERT INTO lfiles(id,batch_id,module_id,by_user,title,file_id,file_name,mime,size,status,step,chat,arrived_at,link) VALUES(?,?,?,?,?,?,?,?,?,'draft',?,?,?,?)", D.nextId('lfiles'),
      one_, one_ ? curModule({ batch_id: one_, module_id: null }) : null, sf.id, cap || null, file ? file.file_id : null, file ? file.name : link.url.slice(0, 120), file ? file.mime || null : 'text/uri-list', file ? file.size || null : null, one_ ? 'src' : 'batch', chat, Date.now(), link ? link.url : null).lastInsertRowid);
    if (pending) { await say(chat, `استلمت ${file ? `«${file.name}»` : 'اللينك'} ✓ هنكمّل بياناته بعد اللي قبله.`, { reply_to_message_id: m.message_id }); await pendingAsk(chat); }
    else await prompt(chat, one('SELECT * FROM lfiles WHERE id=?', id));
    if (file) { const buf = await download(file.file_id); if (buf) run('UPDATE lfiles SET path=?, size=COALESCE(size,?), sha1=? WHERE id=?', storeBuf(id, file.name, buf), buf.length, crypto.createHash('sha1').update(buf).digest('hex'), id); }
    return null;
  }
  const actor = { id: null, name: sf.name, batch_id: null };
  { const dx = /^(إلغاء|الغاء|✖️ ?إلغاء|\/cancel|رجوع|⬅️ ?رجوع|\/back)(@\w+)?$/i.test(text) ? one("SELECT * FROM lfiles WHERE chat=? AND status='draft' ORDER BY id LIMIT 1", chat) : null; if (dx) return /رجوع|back/i.test(text) ? draftBack(chat, dx) : draftCancel(chat, dx); if (/^(إلغاء|الغاء|✖️ ?إلغاء|\/cancel)(@\w+)?$/i.test(text)) { setState(chat, 'idle'); return say(chat, '✖️ اتلغى.'); } } // v2.46.11
  if (st.step === 'note' && text && !isMenu(text) && !isDone(text)) return saveNote(chat, st.data.fid, text, `${STAFF_ROLES[sf.role]} ${sf.name}`);
  if (isDone(text)) { const dr0 = one("SELECT * FROM lfiles WHERE chat=? AND status='draft' ORDER BY id LIMIT 1", chat); if (dr0 && dr0.step === 'title') { await say(chat, `قبل ما تخلص: «${dr0.file_name || 'الملف'}» لسه محتاج اسم المحاضرة.`); return prompt(chat, dr0); } return finish(chat, actor); }
  const d = one("SELECT * FROM lfiles WHERE chat=? AND status='draft' ORDER BY id LIMIT 1", chat);
  if (d && text) { actor.batch_id = d.batch_id;
    if (st.step === 'newsubj' && d.step === 'subject') return addSubject(chat, actor, d, text);
    if (d.step === 'batch' || d.step === 'src') return prompt(chat, d);
    if (d.step === 'title') { if (stopSentence(text) && /(^|\s)(وقف|اوقف|أوقف|الغي|ألغي|الغى|الغيه|امسح|امسحه|شيل|شيله|cancel|stop|delete)(\s|$)/i.test(text)) return draftCancel(chat, d); /* v2.46.12 «وقف الملف هذا خلاص» = cancel this file */ if (isJunkTitle(text)) return say(chat, `«${text.slice(0, 30)}» مش اسم محاضرة. اكتب اسم المحاضرة أو دوس «📄 استخدم اسم الملف».`).then(() => prompt(chat, d)); run("UPDATE lfiles SET title=?, step='subject' WHERE id=?", text.slice(0, 200), d.id); return prompt(chat, one('SELECT * FROM lfiles WHERE id=?', d.id)); }
    if (d.step === 'subject' && !d.mod_pick && parallelModules(d).length >= 2) return prompt(chat, d);
    if (d.step === 'subject') { const hits = rank(text, subjectsAll(), s_ => s_.name, 0.3).slice(0, 5); const exact = hits.find(h => normText(h.name) === normText(text)); if (exact) return pickSubject(chat, d, exact.id);
      setState(chat, 'idle', { raw: text.slice(0, 80) }); return say(chat, hits.length ? 'تقصد أنهي مادة؟' : 'مش لاقي المادة دي في القايمة.', ik([...hits.map(h => [{ text: h.name, callback_data: `ld:s:${h.id}` }]), [{ text: `➕ ضيف «${text.slice(0, 30)}» مادة جديدة`, callback_data: 'ld:sa' }]])); }
    if (d.step === 'type') { const t = /مش عارف|معرفش|مش متأكد|unknown/i.test(text) ? 'unknown' : /عملي|prac/i.test(text) ? 'practical' : /مراجع|rev/i.test(text) ? 'revision' : /نظري|theo/i.test(text) ? 'theory' : null; if (t) return pickType(chat, d, t); return prompt(chat, d); }
  }
  return say(chat, STAFF_HOWTO);
}
// v2.46.11 back one step / cancel this file (a file sent by mistake, a wrong subject…)
const navKb = (x, d) => { const rows = ((x && x.reply_markup && x.reply_markup.inline_keyboard) || []).slice(); rows.push([{ text: '⬅️ رجوع', callback_data: `ld:bk:${d.id}` }, { text: '✖️ إلغاء الملف ده', callback_data: `ld:cx:${d.id}` }]); return { ...(x || {}), reply_markup: { inline_keyboard: rows } }; };
const STEPS = f => [...(f.leader_id ? [] : ['batch', 'src']), 'title', 'subject', 'type'];
async function draftBack(chat, d) { const st = STEPS(d), i = st.indexOf(d.step); if (i <= 0) { await say0(chat, 'دي أول خطوة للملف ده. لو بعته بالغلط دوس «✖️ إلغاء الملف ده».'); return prompt(chat, d); }
  const prev = st[i - 1]; run('UPDATE lfiles SET step=?' + (prev === 'subject' ? ', subject_id=NULL, subject_name=NULL, mod_pick=NULL' : '') + ' WHERE id=?', prev, d.id); return prompt(chat, one('SELECT * FROM lfiles WHERE id=?', d.id)); }
// v2.46.15 the file waiting before the new one: shown again with its question (it was silent, so everything after it looked stuck)
async function pendingAsk(chat) { const d = one("SELECT * FROM lfiles WHERE chat=? AND status='draft' ORDER BY id LIMIT 1", chat); if (!d) return null;
  await say(chat, `⏳ قبله الملف «${d.title || d.file_name || 'من غير اسم'}» لسه ناقصه بيانات (من ${L.dayStr(d.arrived_at)} ${L.localHM(d.arrived_at)}). كمّله الأول، أو ابعت /cancel لو مش محتاجه.`); return prompt(chat, d); }
async function draftCancel(chat, d) { run("DELETE FROM lfiles WHERE id=? AND status='draft'", d.id); setState(chat, 'idle');
  const nx = one("SELECT * FROM lfiles WHERE chat=? AND status='draft' ORDER BY id LIMIT 1", chat); await say0(chat, `✖️ اتلغى «${d.title || d.file_name || 'الملف'}» ومش هيتسجل.${nx ? '\nنكمّل الملف اللي بعده:' : ''}`); return nx ? prompt(chat, nx) : null; }
async function prompt(chat, d) {
  const say = (c, t, x) => say0(c, t, navKb(x, d)); // v2.46.11 every step: ⬅️ رجوع · ✖️ إلغاء
  if (d.step === 'batch') { const sf = staffOf(chat), bs = sf ? staffBatches(sf) : []; const rows = []; for (let i = 0; i < Math.min(bs.length, 40); i += 2) rows.push(bs.slice(i, i + 2).map(b => ({ text: `${b.code}${b.uni ? ' · ' + b.uni : ''}`.slice(0, 32), callback_data: `ld:b:${b.id}` })));
    return say(chat, `📄 «${d.title || d.file_name}»
تبع أنهي دفعة؟`, ik(rows)); }
  if (d.step === 'src') return say(chat, `«${d.title || d.file_name}» · دفعة ${batchOf(d.batch_id).code}
الملف ده جالك من مين؟`, ik([[{ text: '👨‍🎓 من طالب', callback_data: 'ld:o:st' }, { text: '🧑‍💼 من ليدر', callback_data: 'ld:o:ld' }]]));
  if (d.step === 'title') return d.link ? say(chat, `🔗 وصل اللينك.\nاكتب اسم المحاضرة (زي: Lec 5 Cardiac cycle):`) : say(chat, `📄 «${d.file_name}»\nاكتب اسم المحاضرة (زي: Lec 5 Cardiac cycle):`, ik([[{ text: '📎 استخدم اسم الملف', callback_data: `ld:t:${d.id}` }]]));
  if (d.step === 'subject' && !d.mod_pick) { const par = parallelModules(d); if (par.length >= 2) return say(chat, `«${d.title || d.file_name}»\nفيه ${par.length} مديولات شغالين مع بعض دلوقتي. المحاضرة دي تبع أنهي مديول؟`, ik(par.slice(0, 10).map(m => [{ text: `${m.name}${m.code ? ' · ' + m.code : ''}`.slice(0, 60), callback_data: `ld:md:${m.id}` }]))); }
  if (d.step === 'subject') { let ms_ = []; try { if (d.module_id) ms_ = require('./modules').modSubjects(d.module_id); } catch {} let ss = [...ms_, ...batchSubjects(d.batch_id).filter(x => !ms_.some(y => y.id === x.id))].slice(0, Math.max(8, ms_.length)); if (ss.length < 2) { const all_ = subjectsAll(); ss = [...ss, ...all_.filter(x => !ss.some(y => y.id === x.id))].slice(0, all_.length <= 12 ? 12 : 8); } const rows = []; for (let i = 0; i < ss.length; i += 2) rows.push(ss.slice(i, i + 2).map(s => ({ text: s.name.slice(0, 30), callback_data: `ld:s:${s.id}` })));
    rows.push([{ text: '🔎 مادة تانية (اكتب اسمها)', callback_data: 'ld:so' }], [{ text: '➕ ضيف مادة جديدة مش موجودة', callback_data: 'ld:sn' }], [{ text: '❔ مش عارف المادة (كمّل من غيرها)', callback_data: 'ld:sx' }]); return say(chat, `📚 «${d.title}» تبع أنهي مادة؟${ss.length ? '' : '\nاكتب اسم المادة:'}`, ik(rows)); }
  if (d.step === 'type') return say(chat, `«${d.title}» · ${subjLabel(d)}\nنوعها إيه؟`, ik([[{ text: '📘 نظري', callback_data: 'ld:y:theory' }, { text: '🔬 عملي', callback_data: 'ld:y:practical' }, { text: '🔁 مراجعة', callback_data: 'ld:y:revision' }], [{ text: '📚 تجميعات (أسئلة سنين فاتت)', callback_data: 'ld:y:collection' }], [{ text: '❓ مش عارف', callback_data: 'ld:y:unknown' }]]));
  return null;
}
// v2.28 the leader adds a subject that isn't in the list yet: checked against the list first, then added for everyone
async function addSubject(chat, ld, d, name, force) {
  name = L.toEn(String(name || '')).replace(/\s+/g, ' ').trim().slice(0, 60); if (name.length < 2) return say(chat, 'اكتب اسم المادة (حرفين على الأقل):');
  const same = require('./subjmerge').canonRow(one('SELECT * FROM subjects WHERE name=? COLLATE NOCASE', name)) || subjectsAll().find(x => normText(x.name) === normText(name)); // v2.47 a merged name lands on the subject kept
  if (same) { setState(chat, 'idle'); if (!same.active) run('UPDATE subjects SET active=1 WHERE id=?', same.id); return pickSubject(chat, d, same.id); }
  const close = rank(name, subjectsAll(), x => x.name, 0.55).slice(0, 3);
  if (close.length && !force) { setState(chat, 'idle', { raw: name }); return say(chat, `فيه مادة شبهها. هي واحدة من دول؟`, ik([...close.map(h => [{ text: h.name, callback_data: `ld:s:${h.id}` }]), [{ text: `لأ، ضيف «${name.slice(0, 30)}» جديدة`, callback_data: 'ld:sf' }]])); }
  const sid = Number(run('INSERT INTO subjects(name,active,created_at) VALUES(?,1,?)', name, Date.now()).lastInsertRowid); setState(chat, 'idle');
  const bot = require('./bot'), b = batchOf(ld.batch_id), txt = `📚 مادة جديدة اتضافت من ${ld.id ? 'الليدر ' : ''}${ld.name}${b.code ? ` (دفعة ${b.code})` : ''}: «${name}»\nلو اسمها غلط أو مكررة عدّلها من «المواد».`;
  let sent = false; for (const u of all("SELECT tg_id FROM users WHERE active=1 AND tg_id IS NOT NULL AND (role='admin' OR id=?)", b.supervisor_id || 0)) { await bot.send(u.tg_id, txt).catch(() => null); sent = true; } if (!sent && bot.sendAdmin) await bot.sendAdmin(txt).catch(() => null);
  try { if (d.module_id) run('INSERT OR IGNORE INTO module_subjects(module_id,subject_id) VALUES(?,?)', d.module_id, sid); } catch {}
  await say(chat, `اتضافت ✅ «${name}»`); return pickSubject(chat, d, sid);
}
function pickSubject(chat, d, sid, raw) {
  if (sid && d.module_id) { try { require('./modules').ensure(); run('INSERT OR IGNORE INTO module_subjects(module_id,subject_id) VALUES(?,?)', d.module_id, sid); } catch {} } // the module learns its subjects
  run("UPDATE lfiles SET subject_id=?, subject_name=?, step='type' WHERE id=?", sid || null, raw || (one('SELECT name FROM subjects WHERE id=?', sid) || {}).name || null, d.id); return prompt(chat, one('SELECT * FROM lfiles WHERE id=?', d.id)); }
async function pickType(chat, d, t) {
  const n = Date.now(); run("UPDATE lfiles SET type=?, status='new', step=NULL, received_at=?, norm=? WHERE id=?", t, n, tokens(d.title).join(' '), d.id);
  const f = one('SELECT * FROM lfiles WHERE id=?', d.id);
  const next = one("SELECT * FROM lfiles WHERE chat=? AND status='draft' ORDER BY id LIMIT 1", d.chat || chat);
  // v2.42 every file gets its code right away; then «add a note» or «done»
  await say(chat, `وصلت ✅ «${f.title}» · ${subjLabel(f)} · ${TYPES[t]}\n🆔 كود الملف: ${f.id}${f.file_id || f.path ? '\n🔍 ببص لو اتشرحت قبل كده، وهقولك حالتها.' : ''}`, next ? {} : ik([[{ text: '📝 إضافة ملاحظة على المحاضرة', callback_data: `ld:nt:${f.id}` }], [{ text: '✅ خلصت', callback_data: 'ld:done' }]]));
  const aid = D.aid(); setImmediate(() => D.withAcademy(aid, async () => { try { await notifyNew(f); } catch (e) { console.error('ld notify', e.message); } try { await senderStatus(chat, f.id); } catch (e) { console.error('ld status', e.message); } try { await manualAlert(f.id); } catch (e) { console.error('ld manual alert', e.message); } }));
  if (next) await prompt(chat, next);
}
// v2.42 to whoever sent the file: the same lecture is already here (≥ «same» %) → its code and where it is now (at the doctor / preparing / recording / explained / on Nerdio)
// v2.43 the status of the lecture / file a new file matched («موجودة قبل كده»): explained, at the doctor (preparing / recording), still in the cycle, last year, on Nerdio
function prevStatus(ref, extra = {}) {
  const LX = require('./lecx'), day = t => new Date(t + 3 * 3600e3).toISOString().slice(0, 10);
  const lec = id => { const l = one('SELECT * FROM lectures WHERE id=?', id); if (!l) return null; return { key: l.video_at ? 'done' : 'doctor', st: l.video_at ? `✅ اتشرحت واترفعت (${day(l.video_at)})` : `👨‍⚕️ عند الدكتور · ${LX.prepLabel(l)}`, code: `محاضرة #${l.id}`, title: l.name, lecture_id: l.id }; };
  if (!ref) return extra.nerdio ? { key: 'nerdio', st: `🎬 موجودة على نيرديو${extra.module ? ' · ' + extra.module : ''}`, code: '', title: extra.title || '' } : null;
  const k = ref[0], id = Number(ref.slice(1));
  if (k === 'l') return lec(id);
  if (k === 'f') { const f = one('SELECT * FROM lfiles WHERE id=?', id); if (!f) return null; const lid = f.lecture_id || f.dup_lecture; if (lid) { const x = lec(lid); if (x) return { ...x, code: `ملف ${f.id} · ${x.code}`, title: f.title || x.title }; }
    if (f.dup_of && f.dup_of !== id) { const x = prevStatus('f' + f.dup_of); if (x) return { ...x, code: `ملف ${f.id}`, title: f.title }; }
    const st = f.status === 'reused' ? '🗃 مش متغيرة عن السنة اللي فاتت' + nxLabel(f) : ['dup'].includes(f.status) ? '♻️ اتقفلت إنها اتشرحت قبل كده' : f.status === 'closed' ? '🚫 اتقفلت' : '📥 وصلت قبل كده ولسه في الدورة (مراجعة / اختيار دكتور)';
    return { key: 'cycle', st, code: `ملف ${f.id}`, title: f.title }; }
  if (k === 'o') { let t = ''; try { const o = one('SELECT title FROM old_items WHERE id=?', id); t = o ? o.title : ''; } catch { /* */ } return { key: 'old', st: '🗃 اتشرحت السنة اللي فاتت', code: '', title: t }; }
  return null;
}
// v2.43 the one who sent the file (a leader in the leaders bot, customer service / a follower in the team bot) is told what happened to it, once per status
async function tellSender(fid, ps, why) {
  try { const f = one('SELECT * FROM lfiles WHERE id=?', fid); if (!f || !ps) return false;
    const key = `sstat:${D.aid()}:${fid}:${ps.key}`; if (one('SELECT 1 FROM alert_log WHERE key=?', key)) return false; run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', key, Date.now());
    const sa = sameAs(fid), place = sa && sa.place ? `\n${sa.place}` : '';
    const text = `${why || '♻️'} الملف ${fid} «${f.title}» ${ps.key === 'done' && why ? 'اتشرحت خلاص' : 'موجودة قبل كده'}${ps.title && ps.title !== f.title ? `\nزي «${ps.title}»` : ''}${ps.code ? ` · ${ps.code}` : ''}${place}\nالحالة: ${ps.st}`;
    if (f.chat) { await say(f.chat, text); return true; }
    if (f.by_user) { const u = one('SELECT tg_id FROM users WHERE id=? AND tg_id IS NOT NULL', f.by_user); if (u) { await require('./bot').send(u.tg_id, text).catch(() => null); return true; } }
  } catch (e) { console.error('tellSender', e.message); } return false; }
async function senderStatus(chat, fid) {
  const X = require('./docindex'); if (setting('cmp_v2') === '0') return; const f = one('SELECT * FROM lfiles WHERE id=?', fid); if (!f || (!f.file_id && !f.path)) return;
  const r = X.result('f' + fid) || await X.compare('f' + fid); if (!r || !r.ok) return;
  const T = r.th || X.th(), x = [...r.current, ...r.old].find(m => m.same_file || m.content >= T.same);
  const v = !x && (r.nerdio || []).find(m => m.content != null && m.content >= T.same);
  if (!x && !v) return;
  const ps0 = x ? prevStatus(x.ref || (x.lecture_id ? 'l' + x.lecture_id : null)) : prevStatus(null, { nerdio: 1, module: v.module, title: v.title }); if (ps0) { try { run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', `sstat:${D.aid()}:${fid}:${ps0.key}`, Date.now()); } catch { /* */ } }
  let st = ps0 ? ps0.st : '';
  if (st) { /* from prevStatus */ } else if (x && x.lecture_id) { const l = one('SELECT * FROM lectures WHERE id=?', x.lecture_id); if (l) { const LX = require('./lecx'); st = l.video_at ? `✅ اتشرحت (${new Date(l.video_at + 3 * 3600e3).toISOString().slice(0, 10)})` : `👨‍⚕️ عند الدكتور · ${LX.prepLabel(l)}`; } }
  else if (x && x.kind === 'file') st = x.inflight ? '📥 وصلت قبل كده ولسه في الدورة' : '📂 وصلت قبل كده';
  else if (x && x.kind === 'old') st = '🗃 متشرحة السنة اللي فاتت';
  else if (v) st = `🎬 موجودة على نيرديو${v.module ? ' · ' + v.module : ''}`;
  const code = x ? (x.lecture_id ? `محاضرة #${x.lecture_id}` : x.file_id ? `ملف ${x.file_id}` : '') : '';
  return say(chat, `♻️ الملف ${fid} «${f.title}» موجود قبل كده (تطابق ${x ? (x.same_file ? 100 : x.content) : v.content}%)\n«${x ? x.title : v.title}»${code ? ` · ${code}` : ''}\nالحالة: ${st}`, ik([[{ text: '📝 إضافة ملاحظة', callback_data: `ld:nt:${fid}` }], [{ text: '✅ خلصت', callback_data: 'ld:done' }]]));
}
// v2.42 a note on a file from whoever sent it, understood: «مهمة جدا» → top priority, «مستعجلة» → important, «ملغية» → told to the reviewer, «مراجعة/عملي» → the type
function readNote(t) { const s = String(t || '').toLowerCase(), out = {};
  if (/مهم(ه|ة)? (جدا|جداً|اوي|قوي)|ضروري|عاجل|urgent|very important/.test(s)) out.prio = 3; else if (/مستعجل|مهم|important|بسرعه|بسرعة/.test(s)) out.prio = 2; else if (/مش مهم|مش مستعجل|براحت/.test(s)) out.prio = 0;
  if (/ملغي|اتلغت|مش علينا|cancel/.test(s)) out.cancel = true; if (/مراجع|revision/.test(s)) out.type = 'revision'; else if (/عملي|practical|osce|lab/.test(s)) out.type = 'practical';
  return out; }
const NOTE_LABEL = x => [x.prio === 3 ? '🔴 مهمة جدًا' : x.prio === 2 ? '🟠 مهمة' : x.prio === 0 ? '⚪ مش مستعجلة' : null, x.cancel ? '🚫 ممكن تكون ملغية' : null, x.type ? `النوع: ${TYPES[x.type] || x.type}` : null].filter(Boolean).join(' · ');
async function saveNote(chat, fid, text, who) {
  const f = one('SELECT * FROM lfiles WHERE id=?', fid); if (!f) return say(chat, 'الملف مش موجود');
  const x = readNote(text), n = Date.now(); run('UPDATE lfiles SET note=?, note_kind=?, note_at=? WHERE id=?', String(text).slice(0, 1000), 'sender', n, f.id);
  if (x.prio != null) run('UPDATE lfiles SET prio=? WHERE id=?', x.prio, f.id); if (x.type && !f.lecture_id) run('UPDATE lfiles SET type=? WHERE id=?', x.type, f.id);
  if (f.lecture_id && x.prio != null) run('UPDATE lectures SET priority=? WHERE id=?', x.prio, f.lecture_id);
  const b = batchOf(f.batch_id) || {}, lab = NOTE_LABEL(x), msg = `📝 ملاحظة على الملف ${f.id} «${f.title}» · دفعة ${b.code || ''}\nمن: ${who}\n«${String(text).slice(0, 500)}»${lab ? `\n← ${lab}` : ''}`;
  const ids = [b.coordinator_id, b.supervisor_id].filter(Boolean); for (const id of [...new Set(ids)]) { const u = one('SELECT tg_id FROM users WHERE id=? AND active=1', id); if (u && u.tg_id) await require('./bot').send(u.tg_id, msg).catch(() => null); }
  setState(chat, 'idle'); return say(chat, `✓ الملاحظة اتسجلت على الملف ${f.id}${lab ? ` (${lab})` : ''} ووصلت للمسؤول.`, ik([[{ text: '📝 ملاحظة تانية', callback_data: `ld:nt:${f.id}` }], [{ text: '✅ خلصت', callback_data: 'ld:done' }]]));
}
async function finish(chat, ld) {
  const d = one("SELECT * FROM lfiles WHERE chat=? AND status='draft' ORDER BY id LIMIT 1", chat); if (d) { await say(chat, 'لسه فيه ملف ناقص بياناته 👇'); return prompt(chat, d); }
  const n = ld.id ? one('SELECT COUNT(*) n FROM lfiles WHERE leader_id=? AND received_at>=?', ld.id, L.dayStart()).n : one('SELECT COUNT(*) n FROM lfiles WHERE chat=? AND received_at>=?', chat, L.dayStart()).n;
  setState(chat, 'idle'); return say(chat, `تمام، شكرًا يا ${ld.name} 🙏${n ? ` وصلنا منك ${nFiles(n)} النهارده.` : ''}\nلو فيه أي ملف تاني ابعته في أي وقت.`, menuKb());
}
async function onCb(q) {
  const chat = String(q.message ? q.message.chat.id : q.from.id), [, k, v] = String(q.data || '').split(':'); await tg('answerCallbackQuery', { callback_query_id: q.id });
  let ld = one('SELECT * FROM leaders WHERE tg_id=? AND active=1', chat); const sf = !ld && staffOf(chat);
  if (!ld && !sf) return say(chat, 'اكتب الكود بتاعك الأول.');
  if (sf) ld = { id: null, name: sf.name, batch_id: null };
  if (sf && k === 'pb') { const st1 = state(chat), bid = Number(v) || null; if (bid && !staffBatches(sf).some(b => b.id === bid)) return null; const kk = st1.data.k || 'msg'; setState(chat, kk, { bid }); return say(chat, kk === 'tt' ? TT_HOWTO : kk === 'msg' ? 'اكتب رسالتك للإدارة:' : 'اكتب الفيدباك:'); }
  if (k === 'done') return finish(chat, ld);
  if (k === 'nt') { const f = one('SELECT id, title, chat FROM lfiles WHERE id=?', Number(v)); if (!f || String(f.chat) !== chat) return say(chat, 'الملف ده مش موجود'); setState(chat, 'note', { fid: f.id }); return say(chat, `📝 اكتب ملاحظتك على الملف ${f.id} «${f.title}» (مثلًا: المحاضرة دي مهمة جدًا):`); }
  if (k === 'fb') { setState(chat, 'fb'); return say(chat, 'قولّنا رأيك بصراحة في الأسبوع اللي فات: الحلو والوحش 🙏'); }
  if (k === 'bk' || k === 'cx') { const dx = one("SELECT * FROM lfiles WHERE id=? AND chat=? AND status='draft'", Number(v), chat); if (!dx) return say(chat, 'الملف ده بياناته خلصت ✓ (لو عايز تغيّر حاجة فيه كلّم متابع الدفعة).'); return k === 'bk' ? draftBack(chat, dx) : draftCancel(chat, dx); } // v2.46.11
  const d = one("SELECT * FROM lfiles WHERE chat=? AND status='draft' ORDER BY id LIMIT 1", chat); if (!d) return say(chat, 'الملف ده بياناته خلصت ✓ ابعت الملف اللي بعده.');
  if (!ld.batch_id) ld.batch_id = d.batch_id;
  if (sf && k === 'b' && d.step === 'batch') { const bid = Number(v); if (!staffBatches(sf).some(b => b.id === bid)) return prompt(chat, d); run("UPDATE lfiles SET batch_id=?, module_id=?, step='src' WHERE id=?", bid, curModule({ batch_id: bid, module_id: null }), d.id); return prompt(chat, one('SELECT * FROM lfiles WHERE id=?', d.id)); }
  if (sf && k === 'o' && d.step === 'src') { const nx = d.title ? 'subject' : 'title';
    if (v === 'st') { run("UPDATE lfiles SET src='student', src_leader=NULL, step=? WHERE id=?", nx, d.id); return prompt(chat, one('SELECT * FROM lfiles WHERE id=?', d.id)); }
    if (v === 'ld') { const lds = all('SELECT id, name FROM leaders WHERE batch_id=? AND active=1 ORDER BY name', d.batch_id); return say(chat, 'أنهي ليدر؟ (عشان نعرف مين شغال ومين بيبعت عن طريقكم بدل البوت)', ik([...lds.slice(0, 20).map(l => [{ text: l.name.slice(0, 40), callback_data: `ld:o:l${l.id}` }]), [{ text: 'ليدر، ومش هحدد مين', callback_data: 'ld:o:lx' }]])); }
    if (v === 'lx') { run("UPDATE lfiles SET src='leader', src_leader=NULL, step=? WHERE id=?", nx, d.id); return prompt(chat, one('SELECT * FROM lfiles WHERE id=?', d.id)); }
    if (/^l\d+$/.test(v)) { const l = one('SELECT id FROM leaders WHERE id=? AND batch_id=?', Number(v.slice(1)), d.batch_id); if (!l) return prompt(chat, d); run("UPDATE lfiles SET src='leader', src_leader=?, step=? WHERE id=?", l.id, nx, d.id); return prompt(chat, one('SELECT * FROM lfiles WHERE id=?', d.id)); } }
  if (k === 't' && d.step === 'title') { run("UPDATE lfiles SET title=?, step='subject' WHERE id=?", String(d.file_name || 'file').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ').slice(0, 200), d.id); return prompt(chat, one('SELECT * FROM lfiles WHERE id=?', d.id)); }
  if (k === 'md' && d.step === 'subject') { const par = parallelModules(d), mid = Number(v); if (!par.some(m => m.id === mid)) return prompt(chat, d); run('UPDATE lfiles SET module_id=?, mod_pick=1 WHERE id=?', mid, d.id); return prompt(chat, one('SELECT * FROM lfiles WHERE id=?', d.id)); }
  if (k === 's' && d.step === 'subject') return pickSubject(chat, d, Number(v));
  if (k === 'sx' && d.step === 'subject') return pickSubject(chat, d, null, null); // v2.41 no subject: the supervisor/follower picks the doctor
  if (k === 'so' && d.step === 'subject') return say(chat, 'اكتب اسم المادة:');
  if (k === 'sn' && d.step === 'subject') { setState(chat, 'newsubj'); return say(chat, 'اكتب اسم المادة الجديدة (زي: Pharmacology):'); }
  if (k === 'sa' && d.step === 'subject') { const raw = state(chat).data.raw; if (!raw) { setState(chat, 'newsubj'); return say(chat, 'اكتب اسم المادة الجديدة:'); } return addSubject(chat, ld, d, raw, true); }
  if (k === 'sf' && d.step === 'subject') { const raw = state(chat).data.raw; if (!raw) return prompt(chat, d); return addSubject(chat, ld, d, raw, true); }
  if (k === 'sr' && d.step === 'subject') { const raw = state(chat).data.raw; if (!raw) return say(chat, 'اكتب اسم المادة:'); setState(chat, 'idle'); return pickSubject(chat, d, null, raw); }
  if (k === 'y' && d.step === 'type' && TYPES[v]) return pickType(chat, d, v);
  return prompt(chat, d);
}

/* ---------------- notifications on the team bot ---------------- */
// v2.50 the academy's edit mode decides the first buttons: «كمّل تلقائي» and/or «هعدل الملف بنفسي» + «الملف مش محتاج تعديل»
const edMode = () => { try { return require('./autocoord').editMode(); } catch { return 'auto'; } };
const goBtns = f => { if (!(f.file_id || f.path)) return []; if (f.edit_wait_at && !f.edit_sent_at) return []; const m = edMode(), out = [];
  if (m !== 'manual') out.push([{ text: '✅ كمّل تلقائي (الدكتور المقترح)', callback_data: `ldf:tg:${f.id}` }]);
  if (m !== 'auto') out.push([{ text: '✍️ هعدل الملف بنفسي', callback_data: `ldf:tm:${f.id}` }, { text: '✔️ مش محتاج تعديل', callback_data: `ldf:tn:${f.id}` }]); return out; };
const teamBtns = f => ({ inline_keyboard: [...goBtns(f), [{ text: '♻️ مش متغيرة عن السنة اللي فاتت', callback_data: `ldf:r:${f.id}` }], [{ text: '✅ اتشرحت', callback_data: `ldf:x:${f.id}` }], /* v2.46.6 «اتعدلت واتبعتت للمشرف» and «اتبعتت للدكتور» are gone: sending happens from «كمّل تلقائي» and the status follows by itself */ [{ text: '🔁 اتبعتت قبل كده', callback_data: `ldf:p:${f.id}` }]] });
function hints(f) {
  const out = [], same = (f.sha1 && one("SELECT * FROM lfiles WHERE sha1=? AND id<>? AND batch_id=? AND status NOT IN ('draft','cancel') ORDER BY id LIMIT 1", f.sha1, f.id, f.batch_id)) || (f.link && one("SELECT * FROM lfiles WHERE link=? AND id<>? AND batch_id=? AND status NOT IN ('draft','cancel') ORDER BY id LIMIT 1", f.link, f.id, f.batch_id));
  if (same) out.push(`⚠️ نفس الملف ده بالظبط وصل قبل كده: #${same.id} «${same.title}» (${ST[same.status]})`);
  const sim = similar(f, 0.6).filter(x => !same || x.key !== 'f' + same.id).slice(0, 2);
  for (const x of sim) out.push(`🔎 شبه: «${x.title}» (${x.status_label}) ${Math.round(x.score * 100)}%`);
  return out;
}
async function notifyNew(f) {
  if (f.type === 'collection') try { if (require('./claude').enabled()) require('./collections').create(null, f.batch_id, f.module_id || null, f.title, null, f.id); } catch (e) { console.error('collection', e.message); } // v2.35 formatted automatically
  try { const AC = require('./autocoord'); if (AC.isAuto(f.batch_id) && f.type !== 'collection') return AC.onFile(f); } catch (e) { console.error('auto coordinator', e.message); } // v2.32 the AI coordinator takes it
  return notifyTeam(f);
}
// the file with its buttons to whoever holds the batch (v2.50: also what the auto coordinator hands back when the academy edits its files by hand)
async function notifyTeam(f) {
  const bot = require('./bot'), b = batchOf(f.batch_id), ld = f.leader_id ? one('SELECT name FROM leaders WHERE id=?', f.leader_id) : null, c = cfg();
  const who = ld ? `الليدر ${ld.name}` : staffWho(f), mn = modName(f.module_id);
  const cap = `📥 ${f.link ? 'لينك محاضرة' : 'ملف'} جديد من ${who}\n«${f.title}» · ${subjLabel(f) || '—'} · ${TYPES[f.type] || ''}\nدفعة ${b.code}${mn ? ` · مديول ${mn}` : ''}\n\nالمطلوب: تعدّله وتبعته للمشرف خلال ${c.sla_sup} دقيقة، وللدكتور خلال ${c.sla_doc} دقيقة.${f.link ? `\n🔗 ${f.link}` : ''}${hints(f).map(h => '\n' + h).join('')}`;
  const ids = new Set([b.coordinator_id || b.supervisor_id, f.by_user ? b.supervisor_id : null].filter(x => x && x !== f.by_user)); const buf = await fileBuf(f);
  for (const id of ids) { const u = one('SELECT tg_id FROM users WHERE id=? AND active=1', id); if (!u || !u.tg_id) continue;
    if (buf) await bot.sendFile('sendDocument', 'document', u.tg_id, buf, f.file_name || 'file', cap, f.mime, null, teamBtns(f)); else await bot.send(u.tg_id, cap, { reply_markup: teamBtns(f) }); }
}
async function notifyMsg(ld, id, kind, body, media) {
  const bot = require('./bot'), b = ld.batch_id ? batchOf(ld.batch_id) : {}, ids = new Set([...all("SELECT id FROM users WHERE role='admin' AND active=1").map(x => x.id), b.supervisor_id].filter(Boolean));
  const txt = `${kind === 'fb' ? '💬 فيدباك' : '✉️ رسالة'} من الليدر ${ld.name} (دفعة ${b.code})\n\n${body || ''}${media ? '\n[فيه مرفق]' : ''}\n\n${kind === 'fb' ? 'تفاصيله في «الليدرز والملفات» ← الرسايل.' : 'ترد عليه من «الليدرز والملفات» ← الرسايل.'}`;
  let sent = false; for (const uid of ids) { const u = one('SELECT tg_id FROM users WHERE id=? AND active=1', uid); if (u && u.tg_id) { await bot.send(u.tg_id, txt).catch(() => null); sent = true; } }
  if (!sent && bot.sendAdmin) await bot.sendAdmin(txt).catch(() => null);
}

/* ---------------- steps (dashboard + team bot) ---------------- */
function canAct(u, f) { if (!u) return false; if (u.role === 'admin') return true; if (!['coordinator', 'supervisor'].includes(u.role)) return false; const ids = L.batchIds(u); return !ids || ids.includes(f.batch_id); }
function act(u, f, a, x = {}) {
  if (!f || f.status === 'draft') throw Object.assign(new Error('الملف مش موجود أو لسه بيتكمّل'), { status: 404 });
  if (!canAct(u, f)) throw Object.assign(new Error('مش مسموح'), { status: 403 });
  const n = Date.now();
  if (a === 'sup') run("UPDATE lfiles SET status=CASE WHEN status='new' THEN 'sup' ELSE status END, sup_at=COALESCE(sup_at,?), sup_by=COALESCE(sup_by,?) WHERE id=?", n, u.id, f.id);
  else if (a === 'doctor' && x.lecture_id && !one('SELECT 1 x FROM lectures WHERE id=? AND batch_id=?', x.lecture_id, f.batch_id)) throw Object.assign(new Error('المحاضرة دي مش من نفس دفعة الملف'), { status: 400 }); // v2.46.15 never linked across batches
  else if (a === 'doctor') run("UPDATE lfiles SET status='doctor', doc_at=COALESCE(doc_at,?), doc_by=COALESCE(doc_by,?), lecture_id=COALESCE(?, lecture_id) WHERE id=?", n, u.id, x.lecture_id || null, f.id);
  else if (a === 'done') run("UPDATE lfiles SET status='done', doc_at=COALESCE(doc_at,?), done_at=COALESCE(done_at,?), done_by=COALESCE(done_by,?) WHERE id=?", n, n, u.id, f.id);
  else if (a === 'reused') { if (!['new', 'sup'].includes(f.status)) throw Object.assign(new Error('الملف ده اتقفل أو اتبعت للدكتور خلاص'), { status: 400 });
    run("UPDATE lfiles SET status='reused', closed_at=?, closed_by=? WHERE id=?", n, u.id, f.id);
    if (x.nx_show) run('UPDATE lfiles SET nx_show=? WHERE id=?', JSON.stringify(x.nx_show), f.id); /* v2.46.5 already shown on Nerdio */
    else { const aid = D.aid(); setImmediate(() => D.withAcademy(aid, () => require('./autocoord').nxShowStart(f.id, u).catch(e => console.error('nx show', e.message)))); } } // v2.46.5 the follower + the supervisor show it on Nerdio
  else if (a === 'dup') { if (!x.dup_of && !x.dup_lecture) { const m = bestSame(f); if (m) { if (m.lecture_id) x.dup_lecture = m.lecture_id; else x.dup_of = m.file_id; } } // v2.46.15 «اتبعتت قبل كده» with no pick: linked to its ≥ 90% match in the same batch by itself
    if (!x.dup_of && !x.dup_lecture) throw Object.assign(new Error('اختار المحاضرة اللي اتبعتت قبل كده'), { status: 400 });
    run("UPDATE lfiles SET status='dup', dup_of=?, dup_lecture=?, closed_at=?, closed_by=? WHERE id=?", x.dup_of || null, x.dup_lecture || null, n, u.id, f.id);
    { const ps = prevStatus(x.dup_lecture ? 'l' + x.dup_lecture : 'f' + x.dup_of), aid = D.aid(); if (ps) setImmediate(() => D.withAcademy(aid, () => tellSender(f.id, ps).catch(() => null))); } } // v2.43 the sender hears what happened to it
  else if (a === 'cancel' || a === 'note') { const note = String(x.note || '').trim().slice(0, 1000), kind = NOTE_KINDS[x.note_kind] ? x.note_kind : 'other'; if (!note && kind === 'other') throw Object.assign(new Error('اكتب الملاحظة'), { status: 400 });
    run(`UPDATE lfiles SET note=?, note_kind=?, note_by=?, note_at=?${a === 'cancel' ? ", status='cancel', closed_at=?, closed_by=?" : ''} WHERE id=?`, note || null, kind, u.id, n, ...(a === 'cancel' ? [n, u.id] : []), f.id);
    if (f.by_user && f.by_user !== u.id) { const cs = one('SELECT tg_id FROM users WHERE id=?', f.by_user); if (cs && cs.tg_id) require('./bot').send(cs.tg_id, `📝 ملاحظة على المحاضرة اللي بعتّها «${f.title}» (دفعة ${batchOf(f.batch_id).code}):\n${NOTE_KINDS[kind]}${note ? `: ${note}` : ''}${a === 'cancel' ? '\n(اتقفلت ومش هتتشرح)' : ''}\n— ${u.name}`).catch(() => null); } }
  else if (a === 'undo') { const back = { done: ['doctor', 'done_at=NULL, done_by=NULL'], doctor: [f.sup_at ? 'sup' : 'new', 'doc_at=NULL, doc_by=NULL, lecture_id=NULL'], sup: ['new', 'sup_at=NULL, sup_by=NULL'], dup: ['new', 'dup_of=NULL, dup_lecture=NULL, closed_at=NULL, closed_by=NULL'], cancel: ['new', 'closed_at=NULL, closed_by=NULL'], reused: ['new', 'closed_at=NULL, closed_by=NULL, nx_show=NULL'] }[f.status]; if (f.status === 'reused') { try { run("UPDATE ac_jobs SET status='done', decided_at=?, decided_by=?, result='اترجعت' WHERE kind='nxshow' AND lfile_id=? AND status='pending'", n, u.id, f.id); } catch { /* */ } } // v2.46.5 nothing left to show
    if (!back) throw Object.assign(new Error('مفيش خطوة ترجعها'), { status: 400 }); run(`UPDATE lfiles SET status=?, ${back[1]}, team_go_at=NULL, team_go_by=NULL, edit_wait_at=NULL, edit_wait_by=NULL, edit_file_at=NULL, edit_file_by=NULL, edit_sent_at=NULL, edit_how=NULL WHERE id=?`, back[0], f.id); } // v2.46.15 «كمّل تلقائي» is forgotten too: no endless «⏳ بيتجهز الدليل…», and it can be pressed again
  else if (a === 'edit') { // v2.41 supervisor/admin fix anything about the file: title, subject, module, type
    if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) throw Object.assign(new Error('مش مسموح'), { status: 403 }); // v2.45.1 the batch follower fixes it too (first review)
    const AC = require('./autocoord'), why = String(x.reason || '').trim(), chB = x.batch_id && Number(x.batch_id) !== f.batch_id, chD = x.doctor_id !== undefined && x.doctor_id !== '' && Number(x.doctor_id) !== f.doc_ok; // v2.46 a change needs its reason
    if ((chB || chD) && why.length < 3) throw Object.assign(new Error('اكتب سبب تغيير الدفعة أو الدكتور'), { status: 400 });
    if (chB) AC.logChange(u, f, 'batch', f.batch_id, Number(x.batch_id), why); if (chD) AC.logChange(u, f, 'doctor', f.doc_ok || ((AC.teamDoctors(f).find(d => d.main) || {}).id) || null, Number(x.doctor_id), why);
    if (x.batch_id && Number(x.batch_id) !== f.batch_id) { const nb = Number(x.batch_id), ids = L.batchIds(u); if (ids && !ids.includes(nb)) throw Object.assign(new Error('الدفعة دي مش بتاعتك'), { status: 403 }); if (!one('SELECT 1 x FROM batches WHERE id=? AND active=1', nb)) throw Object.assign(new Error('الدفعة مش موجودة'), { status: 400 });
      run('UPDATE lfiles SET batch_id=?, module_id=NULL, doc_ok=NULL WHERE id=?', nb, f.id); try { run("UPDATE ac_jobs SET batch_id=? WHERE lfile_id=? AND status='pending'", nb, f.id); } catch { /* */ } }
    if (x.doctor_id !== undefined && x.doctor_id !== '') { const did = Number(x.doctor_id) || null; if (did && !one("SELECT 1 x FROM users WHERE id=? AND role='doctor' AND active=1", did)) throw Object.assign(new Error('الدكتور مش موجود'), { status: 400 }); run('UPDATE lfiles SET doc_ok=? WHERE id=?', did, f.id); }
    if (x.title) run('UPDATE lfiles SET title=?, norm=? WHERE id=?', String(x.title).slice(0, 200), tokens(String(x.title)).join(' '), f.id);
    if (x.subject_id !== undefined) { const sid = Number(x.subject_id) || null; run('UPDATE lfiles SET subject_id=?, subject_name=? WHERE id=?', sid, sid ? (one('SELECT name FROM subjects WHERE id=?', sid) || {}).name || null : null, f.id); if (sid !== (f.subject_id || null) && f.nx_section && !f.nx_done_at) run('UPDATE lfiles SET nx_section=NULL, nx_place=NULL WHERE id=?', f.id); /* v2.53 another subject → its own place on Nerdio (chosen / suggested again) */ }
    if (x.module_id !== undefined && !(x.batch_id && Number(x.batch_id) !== f.batch_id && !x.module_id)) { const mid = Number(x.module_id) || null; if (mid && !one('SELECT 1 x FROM modules WHERE id=? AND batch_id=(SELECT batch_id FROM lfiles WHERE id=?)', mid, f.id)) throw Object.assign(new Error('المديول ده مش في الدفعة دي'), { status: 400 }); run('UPDATE lfiles SET module_id=? WHERE id=?', mid, f.id); }
    if (x.type && TYPES[x.type]) run('UPDATE lfiles SET type=? WHERE id=?', x.type, f.id); }
  else if (a === 'delete') { // v2.41 a file sent by mistake: gone, with its open decisions · v2.53 the batch follower too; kept in «🗑 سجل المحذوفات»
    if (!['admin', 'supervisor', 'coordinator'].includes(u.role)) throw Object.assign(new Error('المسح للمتابع والمشرف والأدمن'), { status: 403 });
    if (f.lecture_id && one('SELECT 1 FROM lectures WHERE id=?', f.lecture_id)) throw Object.assign(new Error('الملف ده اتبعت للدكتور كمحاضرة. امسح المحاضرة الأول من صفحتها'), { status: 400 });
    try { run("UPDATE ac_jobs SET status='skipped', decided_at=?, decided_by=?, result='الملف اتمسح' WHERE lfile_id=? AND status='pending'", n, u.id, f.id); } catch { /* */ }
    try { require('./trash').add('lfile', f, [{ path: f.path, name: f.file_name || f.title }, { path: f.clean_path, name: `نسخة نضيفة - ${f.file_name || f.title || 'ملف'}` }], u, x.reason); } catch (e) { console.error('trash lfile', e.message); for (const pth of [f.path, f.clean_path]) if (pth) try { require('node:fs').unlinkSync(pth); } catch { /* gone */ } }
    run('DELETE FROM lfiles WHERE id=?', f.id); D.audit && D.audit(u.id, 'lfile_delete', { id: f.id, title: f.title, reason: x.reason || null }); return { ...f, status: 'deleted' }; }
  else throw Object.assign(new Error('إجراء غير معروف'), { status: 400 });
  D.audit && D.audit(u.id, 'lfile_' + a, { id: f.id });
  return one('SELECT * FROM lfiles WHERE id=?', f.id);
}
// v2.46.24 «✅ كمّل تلقائي» from the bot (right away, or right after the place on Nerdio is chosen)
const GO_ED = { tg: 'auto', ts: 'auto', tm: 'manual', tsm: 'manual', tny: 'none', tsn: 'none' }; // v2.50 the button → how the file is edited
async function goTeam(u, f, k, other, chat) { const bot = require('./bot'), AC = require('./autocoord'), ed = GO_ED[k] || 'auto';
  try { const r = await AC.teamGo(u, f.id, k === 'tg' && other ? Number(other) : null, { ...(['ts', 'tsm', 'tsn'].includes(k) ? { subject_id: Number(other) } : {}), place_skip: true, edit: ed, sure: ed === 'none' });
    if (r.manual) return bot.send(chat, `✍️ «${f.title}»: اتسجل إنك هتعدله بنفسك، وهيروح لـ ${AC.dr(r.doctor)} بعد ما تبعت نسختك.`); // the next message asks for his copy (a reply to it)
    if (ed === 'none') return bot.send(chat, `✔️ «${f.title}»: هيكمّل من غير تعديل وهيروح لـ ${AC.dr(r.doctor)} لوحده. لو عايز دكتور تاني أو دفعة تانية غيّرها من الداشبورد ← 📥 الملفات الواردة.`);
    return bot.send(chat, `✅ «${f.title}»: هتكمّل تلقائي وهتروح لـ ${AC.dr(r.doctor)} لوحدها. لو عايز دكتور تاني أو دفعة تانية غيّرها من الداشبورد ← 📥 الملفات الواردة.`); }
  catch (e) { return bot.send(chat, `⚠️ «${f.title}»: ${e.message}`); } }
// team bot buttons: ldf:s|d|x|p:<id>, lf:pd:<id>:f<id>|l<id>
async function onTeamCb(q, u) {
  const bot = require('./bot'), [, k, id, other] = String(q.data).split(':'), f = one('SELECT * FROM lfiles WHERE id=?', Number(id));
  if (!f) return bot.answer(q, 'الملف مش موجود');
  try {
    if (k === 'tn') { await bot.answer(q); return bot.send(q.message.chat.id, `«${f.title}»\nمتأكد إن الملف مش محتاج تعديل وراجعت كل الصفحات؟`, { reply_markup: { inline_keyboard: [[{ text: '✅ أيوه، متأكد', callback_data: `ldf:tny:${f.id}` }, { text: '↩️ لأ', callback_data: `ldf:tnx:${f.id}` }]] } }); } // v2.50
    if (k === 'tnx') { await bot.answer(q, 'تمام'); return bot.editKeyboard(q, []).catch(() => null); }
    if (k === 'es' || k === 'ex') { const AC = require('./autocoord'); // v2.50 his edited copy from the bot: send it to the doctor, or wait for another one
      if (k === 'ex') { await bot.answer(q, 'تمام'); await bot.editKeyboard(q, []).catch(() => null); const m0 = await AC.editAsk(u, f.id); return m0; }
      try { const r = await AC.editSend(u, f.id); await bot.answer(q, '📨'); await bot.editKeyboard(q, []).catch(() => null); return bot.send(q.message.chat.id, r.pending ? `⏳ «${f.title}»: ${r.msg}` : `📨 «${f.title}»: نسختك المعدّلة اتبعتت${r.doctor ? ` لـ ${AC.dr(r.doctor)}` : ' للدكتور'} ✓`); }
      catch (e) { return bot.answer(q, e.message); } }
    if (GO_ED[k]) { const AC = require('./autocoord'); // v2.46.5 no subject on the file → it's chosen first (the doctor follows from it)
      if (['tg', 'tm', 'tny'].includes(k) && !AC.sidOf(f)) { const subs = AC.batchSubjects(f.batch_id).slice(0, 24), sk = { tg: 'ts', tm: 'tsm', tny: 'tsn' }[k]; await bot.answer(q); if (k === 'tny') await bot.editKeyboard(q, []).catch(() => null); return bot.send(q.message.chat.id, `📚 «${f.title}»: اختار المادة الأول، والدكتور المقترح هيتحدد منها:`, { reply_markup: { inline_keyboard: subs.reduce((rows, x, i) => { if (i % 2 === 0) rows.push([]); rows[rows.length - 1].push({ text: x.name.slice(0, 30), callback_data: `ldf:${sk}:${f.id}:${x.id}` }); return rows; }, []) } }); }
      const NP = require('./nxplace'); NP.ensure(); if (NP.needPlace(one('SELECT * FROM lfiles WHERE id=?', f.id))) { await bot.answer(q); await bot.editKeyboard(q, []).catch(() => null); // v2.46.24 the place on Nerdio first (a must), then it goes on by itself
        await bot.send(q.message.chat.id, `📍 «${f.title}»: اختار مكان النشر على نيرديو الأول، وبعدها هتكمّل تلقائي لوحدها.`); if (await NP.holdGo(u, f, k, other)) return; }
      await bot.answer(q, '🚀'); await bot.editKeyboard(q, []).catch(() => null); return goTeam(u, f, k, other, q.message.chat.id); }
    if (k === 'p') { const cand = similar(f, 0.3).slice(0, 6); if (!cand.length) return bot.answer(q, 'مش لاقي محاضرة شبهها. اختارها من الداشبورد ← الليدرز والملفات');
      await bot.answer(q); return bot.send(q.message.chat.id, `«${f.title}» اتبعتت قبل كده؟ اختار هي نفس أنهي واحدة:`, { reply_markup: { inline_keyboard: cand.map(c => [{ text: `${c.title.slice(0, 40)} · ${c.status_label} · ${Math.round(c.score * 100)}%`, callback_data: `ldf:pd:${f.id}:${c.key}` }]) } }); }
    const a = { s: 'sup', d: 'doctor', x: 'done', pd: 'dup', r: 'reused' }[k]; if (!a) return bot.answer(q);
    const x = k === 'pd' ? (other[0] === 'f' ? { dup_of: Number(other.slice(1)) } : other[0] === 'n' ? null : { dup_lecture: Number(other.slice(1)) }) : {};
    const nf = x === null ? act(u, f, 'reused') : act(u, f, a, x); await bot.answer(q, 'اتسجل ✓');
    return bot.send(q.message.chat.id, `✓ «${nf.title}»: ${stLabel(nf)}`, nf.status === 'doctor' ? { reply_markup: { inline_keyboard: [[{ text: '✅ اتشرحت', callback_data: `ldf:x:${nf.id}` }]] } } : {});
  } catch (e) { return bot.answer(q, e.message); }
}

/* ---------------- views, search, timing ---------------- */
function lateOf(f, c = cfg(), T = Date.now()) {
  if (!f.received_at || f.status === 'draft') return { sup_late: false, doc_late: false, sup_min: null, doc_min: null };
  const b = batchOf(f.batch_id), uid = b.coordinator_id, end = f.closed_at || null;
  const supEnd = f.sup_at || f.doc_at || end, docEnd = f.doc_at || end, m = (a, z) => Math.round(L.bizMs('coordinator', a, z, uid) / 6e4);
  const supMin = m(f.received_at, supEnd || T), docMin = m(f.received_at, docEnd || T);
  // escalation: past the coordinator's time the supervisor has sla_esc more minutes to do it himself
  return { sup_late: supMin > c.sla_sup, doc_late: docMin > c.sla_doc, esc_late: docMin > c.sla_doc + c.sla_esc, sup_min: supMin, doc_min: docMin, sup_open: !supEnd, doc_open: !docEnd, by_sup: !!(f.doc_by && f.doc_by !== uid && f.doc_by === b.supervisor_id) };
}
function lectureStatus(l) { return l.cancelled_at ? 'اتلغت' : l.video_at ? 'اتشرحت ✅' : 'عند الدكتور'; }
// everything known about lectures in a batch: leader files + lectures sent to doctors (not linked to a file)
function pool(bid) {
  const fsx = all("SELECT * FROM lfiles WHERE batch_id=? AND status<>'draft' ORDER BY id DESC LIMIT 2000", bid);
  const linked = new Set(fsx.map(f => f.lecture_id).filter(Boolean));
  let ls = []; try { ls = all('SELECT l.*, d.name doctor FROM lectures l LEFT JOIN users d ON d.id=l.doctor_id WHERE l.batch_id=? AND l.sent_at>? ORDER BY l.id DESC LIMIT 2000', bid, Date.now() - 365 * L.DAY).filter(l => !linked.has(l.id)); } catch {}
  return [...fsx.map(f => ({ key: 'f' + f.id, kind: 'file', id: f.id, title: f.title || f.file_name, subject: subjLabel(f), type: f.type, status: f.status, status_label: stLabel(f), at: f.received_at, module_id: f.module_id, sha1: f.sha1 || (f.link ? 'L:' + f.link : null), lecture_id: f.lecture_id })),
    ...ls.map(l => ({ key: 'l' + l.id, kind: 'lecture', id: l.id, title: l.name, subject: l.subject_id ? (one('SELECT name FROM subjects WHERE id=?', l.subject_id) || {}).name : null, type: l.type, status: l.video_at ? 'done' : 'doctor', status_label: lectureStatus(l), at: l.sent_at, doctor: l.doctor })), ...require('./oldyear').poolItems(bid)]; // v2.40 + lectures that are only on Nerdio
}
function similar(f, min = 0.3) {
  return rank(f.title || f.file_name, pool(f.batch_id).filter(x => x.key !== 'f' + f.id && !(f.lecture_id && x.key === 'l' + f.lecture_id)), x => x.title, min)
    .map(x => ({ ...x, same_file: !!((f.sha1 || (f.link ? 'L:' + f.link : null)) && x.sha1 === (f.sha1 || (f.link ? 'L:' + f.link : null))), same_subject: !!(x.subject && subjLabel(f) && normText(x.subject) === normText(subjLabel(f))), same_type: x.type === f.type }))
    .map(x => ({ ...x, score: Math.min(1, x.same_file ? 1 : x.score + (x.same_subject ? 0.05 : 0)) })).sort((a, b) => b.score - a.score);
}
// v2.43 the earlier lecture / file this one equals (≥ the «same» %), with its status: shown on the card and to the follower before «اتبعتت للدكتور»
// v2.44 several lectures/files equal to the new one: the one already EXPLAINED wins (explained > on Nerdio > last year > at the doctor > still in the cycle), never just the same name
const RANK = { done: 5, nerdio: 4, old: 3, doctor: 2, moved: 2, cycle: 1 };
function sameMatches(r, minPct) { if (!r || !r.ok) return []; const X = require('./docindex'), T = r.th || X.th(), lim = minPct ?? T.same;
  return [...(r.current || []), ...(r.old || [])].filter(m => m.same_file || m.content >= lim).map(m => { const ps = prevStatus(m.ref || (m.lecture_id ? 'l' + m.lecture_id : null)); return { m, ps, rank: ps ? RANK[ps.key] || 0 : 0 }; })
    .sort((a, b) => b.rank - a.rank || (b.m.same_file ? 100 : b.m.content) - (a.m.same_file ? 100 : a.m.content)); }
function sameAs(fid) { try { const X = require('./docindex'), r = X.result('f' + fid); if (!r || !r.ok) return null; const T = r.th || X.th();
  const placeOf = x => { try { const lid = x.lecture_id || (x.ref && x.ref[0] === 'l' ? Number(x.ref.slice(1)) : null), fid = x.ref && x.ref[0] === 'f' ? Number(x.ref.slice(1)) : null;
    const src = lid ? one('SELECT batch_id, module_id FROM lectures WHERE id=?', lid) : fid ? one('SELECT batch_id, module_id FROM lfiles WHERE id=?', fid) : null; if (x.section === 'old') return { text: `🗃 السنة اللي فاتت${x.module ? ' · مديول ' + x.module : ''}`, link: null };
    if (!src) return null; const b = one('SELECT code FROM batches WHERE id=?', src.batch_id), md = src.module_id ? modName(src.module_id) : null;
    return { text: `📍 دفعة ${b ? b.code : '?'}${md ? ` · مديول ${md}` : ''}${lid ? ` · محاضرة #${lid}` : fid ? ` · ملف ${fid}` : ''}`, link: lid ? `#lec/${lid}` : null }; } catch { return null; } };
  const sm = sameMatches(r), x = sm.length ? sm[0].m : null;
  const others = sm.slice(1, 5).map(o => { const pl2 = placeOf(o.m); return { ref: o.m.ref, title: o.m.title, content: o.m.same_file ? 100 : o.m.content, st: o.ps ? o.ps.st : '', code: o.ps ? o.ps.code : '', place: pl2 ? pl2.text : '', link: pl2 ? pl2.link : null }; });
  if (x) { const ps = sm[0].ps, pl = placeOf(x); return { others, place: pl ? pl.text : '', link: pl ? pl.link : null, ref: x.ref, title: x.title, content: x.same_file ? 100 : x.content, st: ps ? ps.st : '', code: ps ? ps.code : '', doctor: x.lecture_id ? (one('SELECT u.name FROM lectures l JOIN users u ON u.id=l.doctor_id WHERE l.id=?', x.lecture_id) || {}).name || null : null, old: x.section === 'old' }; }
  const v = (r.nerdio || []).find(m => m.content != null && m.content >= T.same); return v ? { ref: null, title: v.title, content: v.content, st: `🎬 موجودة على نيرديو${v.module ? ' · ' + v.module : ''}`, place: `🎬 نيرديو${v.module ? ' · مديول ' + v.module : ''}`, link: v.link || null, code: '', nerdio: true } : null; } catch { return null; } }
// v2.43 a batch without the automatic team: the follower + the supervisor are warned right away that the file is already here
async function manualAlert(fid) {
  const f = one('SELECT * FROM lfiles WHERE id=?', fid); if (!f || !['new', 'sup'].includes(f.status)) return false; const b = one('SELECT auto, code FROM batches WHERE id=?', f.batch_id); if (!b || b.auto) return false;
  const m = sameAs(fid); if (!m) return false; const key = `mcmp:${D.aid()}:${fid}`; if (one('SELECT 1 FROM alert_log WHERE key=?', key)) return false; run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', key, Date.now());
  const AC = require('./autocoord'), to = [...AC.followers(f.batch_id), ...AC.deciders(f.batch_id)].filter((u, i, a) => u.tg_id && a.findIndex(y => String(y.tg_id) === String(u.tg_id)) === i);
  const who = f.leader_id ? `الليدر ${(one('SELECT name FROM leaders WHERE id=?', f.leader_id) || {}).name || ''}` : f.by_user ? userName(f.by_user) : '';
  const text = `⚠️ ماتبعتهاش للدكتور قبل ما تتأكد\nالملف ${f.id} «${f.title}» · دفعة ${b.code}${who ? ` · من ${who}` : ''}\nموجود قبل كده بنسبة ${m.content}%: «${m.title}»${m.code ? ` · ${m.code}` : ''}${m.doctor ? ` · د. ${m.doctor}` : ''}${m.place ? `\n${m.place}` : ''}\nالحالة: ${m.st}${(m.others || []).length ? `\n\nوشبهها كمان:\n${m.others.map(o => `• «${o.title}» ${o.content}%${o.code ? ' · ' + o.code : ''} · ${o.st}`).join('\n')}` : ''}`;
  const btn = (x, lab) => [{ text: `🔁 ${lab}: «${String(x.title || '').slice(0, 28)}»${x.code ? ` · ${x.code.replace(/^ملف \d+ · /, '')}` : ''}`.slice(0, 64), callback_data: `ldf:pd:${f.id}:${x.ref[0] === 'o' ? 'n' : x.ref}` }];
  const rows = m.ref ? [btn(m, 'نفس'), ...(m.others || []).filter(o => o.ref).slice(0, 3).map(o => btn(o, 'ولا'))] : [[{ text: '♻️ موجودة على نيرديو (ماتتشرحش)', callback_data: `ldf:r:${f.id}` }]];
  const bot = require('./bot'); for (const u of to) await bot.send(u.tg_id, text, { reply_markup: { inline_keyboard: rows } }).catch(() => null);
  return to.length > 0; }
// v2.46.7 the compare as one clear table: the file itself, then every source it was compared with (best first), each match with WHERE it is and how to open it
const CMP_SRC = { old: '🗃 ملف السنة اللي فاتت', file: '📥 ملف تاني من السنة دي', lecture: '👨‍⚕️ محاضرة اتبعتت لدكتور', nerdio: '🎬 فيديو على نيرديو' };
// the color of a compare result: 🔴 ≥ «same» (90) · 🟠 ≥ «review» (75) or pages that couldn't be read · 🟢 nothing like it; Nerdio videos count only by what was SAID (a name alone never colors)
function cmpRows(r) { const T = (() => { try { return require('./docindex').th(); } catch { return r.th || { same: 88, review: 88 }; } })() /* v2.46.20 today's percentage, not the one saved with an old result */, bc = x => x && x.batch ? x.batch.code : '';
  const where = x => x.kind === 'old' ? ['ملفات السنة اللي فاتت', bc(x) && 'دفعة ' + bc(x), x.module && 'مديول ' + x.module].filter(Boolean).join(' › ')
    : x.kind === 'lecture' ? [`محاضرة #${x.lecture_id}`, x.doctor && 'د. ' + x.doctor, bc(x) && 'دفعة ' + bc(x), x.module && 'مديول ' + x.module].filter(Boolean).join(' › ')
      : [`ملف ${x.file_id}`, bc(x) && 'دفعة ' + bc(x), x.module && 'مديول ' + x.module, x.status && (ST[x.status] || x.status)].filter(Boolean).join(' › ');
  const it = x => ({ ref: x.ref, src: x.kind, title: x.title || '—', pct: x.same_file ? 100 : x.content || 0, how: x.same_file ? 'نفس الملف بالظبط' : 'بالمحتوى', back: x.back != null ? x.back : null, where: where(x), at: x.at || null, same_file: !!x.same_file, topic: x.topic != null ? x.topic : null, lecture_id: x.lecture_id || null, file_id: x.kind === 'file' ? x.file_id : null, state: x.kind === 'lecture' ? (x.video ? 'اتشرحت' : 'لسه عند الدكتور') : null });
  // v2.46.21 a file matched while it was linked to a lecture that it isn't linked to any more (#123 ↔ #249): shown as it is NOW, never with the old link
  const live = x => { if (!x || !x.file_id || x.kind !== 'lecture') return x; const f0 = one('SELECT id, title, lecture_id, status FROM lfiles WHERE id=?', x.file_id); if (!f0 || f0.lecture_id === x.lecture_id) return x;
    if (f0.lecture_id) { const l0 = one('SELECT id, name FROM lectures WHERE id=?', f0.lecture_id); if (l0) return { ...x, lecture_id: l0.id, title: l0.name }; }
    return { ...x, kind: 'file', lecture_id: null, title: f0.title || x.title, status: f0.status }; };
  const items = [...(r.old || []).map(it), ...(r.current || []).map(live).map(it)];
  const nx = (setting('cmp_nerdio') !== '0' ? r.nerdio || [] : []).map(v => ({ ref: null, src: 'nerdio', title: v.title || '—', pct: v.content != null ? v.content : v.name, how: v.content != null ? 'بكلام الفيديو' : 'بالاسم بس', by_name: v.content == null, where: ['نيرديو', v.module && 'كورس ' + v.module, v.hidden ? 'مخفي' : 'ظاهر'].filter(Boolean).join(' › '), link: v.link || null, hidden: !!v.hidden }));
  return { T, items, nx }; }
// v2.46.10 two colors only: 🔴 a match of 90% or more · 🟢 below that (⚪ pages it couldn't read). A file of this year that came AFTER this one is a copy of it, not its source: left out
function cmpColor(r, f = null) { let { T, items, nx } = cmpRows(r); if (f) { const me = f.received_at || f.arrived_at || 0; items = items.filter(x => !(x.src === 'file' && x.file_id && (() => { const o = fileAt(x.file_id); return o && ((o.at || 0) > me || ((o.at || 0) === me && o.file_id > f.id)); })())); }
  const strong = [...items, ...nx.filter(v => !v.by_name)].sort((a, b) => b.pct - a.pct), top = strong[0] || null;
  // v2.46.12 an older file / lecture that sits WHOLE inside this one (it has it + more pages): red too, «محاضرة X كلها جوه الملف ده»
  const inside = !(top && top.pct >= T.same) ? items.filter(x => x.src !== 'old' && x.back != null && x.back >= T.same && x.pct >= 50).sort((a, b) => b.back - a.back)[0] || null : null;
  const nxRed = nx.filter(v => !v.by_name && v.pct >= (T.nx || 80)).sort((a, b) => b.pct - a.pct)[0] || null; // v2.53 a Nerdio video is red from 80%
  const level = (top && top.pct >= T.same) || inside || nxRed ? 'red' : r.unread ? 'unread' : 'green';
  return { level, T, items, nx, inside, top: top && top.pct >= T.same ? top : inside || nxRed || (top && top.pct >= T.review ? top : null), more: strong.slice(1, 3).filter(x => x.pct >= T.review) }; }
// v2.46.9 the exact same file sent twice: the newer one is «مكرر» of the first one sent (with when each was sent), even if the first one isn't explained yet
const fileAt = id => { const x = one('SELECT id, title, status, received_at, arrived_at FROM lfiles WHERE id=?', id); return x ? { file_id: x.id, title: x.title, status: x.status, status_label: ST[x.status] || x.status, at: x.received_at || x.arrived_at || null } : null; };
// v2.46.10 not only the exact same file: any file of this year 90% or more like it
const sameFiles = (f, r) => { const T = (r.th || {}).same || 90; return (r.current || []).filter(x => x.kind === 'file' && x.file_id && x.file_id !== f.id && !x.cancelled && (x.same_file || (x.content || 0) >= T)).map(x => { const o = fileAt(x.file_id); return o && { ...o, pct: x.same_file ? 100 : x.content || 0, same_file: !!x.same_file }; }).filter(x => x && !['cancel', 'draft', 'closed'].includes(x.status)); };
function dupInfo(f, r) { const me = f.received_at || f.arrived_at || 0, older = sameFiles(f, r).filter(x => (x.at || 0) < me || ((x.at || 0) === me && x.file_id < f.id)).sort((a, b) => (a.status === 'dup') - (b.status === 'dup') || (a.at || 0) - (b.at || 0)); return older[0] || null; }
function twinsOf(f, r) { const me = f.received_at || f.arrived_at || 0; return sameFiles(f, r).filter(x => (x.at || 0) > me || ((x.at || 0) === me && x.file_id > f.id)).sort((a, b) => (a.at || 0) - (b.at || 0)); }
const CMP_CACHE = new Map();
// v2.46.15 the comparison's best match of the same batch at ≥ 90% (a lecture first, else a file): what a «اتبعتت قبل كده» file is linked to
function bestSame(f, min = 90) { let c = null; try { c = cmpOf(f, true); } catch { return null; } const out = [];
  for (const g of (c && c.groups) || []) for (const it of g.items || []) { if ((it.pct || 0) < min) continue;
    if (it.lecture_id) { const l = one('SELECT id, batch_id FROM lectures WHERE id=?', it.lecture_id); if (l && l.batch_id === f.batch_id) out.push({ lecture_id: l.id, pct: it.pct }); }
    else if (it.file_id && it.file_id !== f.id) { const x = one('SELECT id, batch_id, lecture_id FROM lfiles WHERE id=?', it.file_id); if (x && x.batch_id === f.batch_id) out.push(x.lecture_id && one('SELECT 1 FROM lectures WHERE id=? AND batch_id=?', x.lecture_id, f.batch_id) ? { lecture_id: x.lecture_id, pct: it.pct } : { file_id: x.id, pct: it.pct }); } }
  return out.sort((p, q) => q.pct - p.pct || (q.lecture_id ? 1 : 0) - (p.lecture_id ? 1 : 0))[0] || null; }
// v2.53 the comparison screen: 3 boxes in priority order (1 نيرديو · 2 السنة اللي فاتت · 3 السنة دي), each with its ONE closest item
//  (what was explained first); two colours only (a file red from «same» %, a Nerdio video from its own %); which box opens by itself:
//  this year's explained / at a doctor (red) first, else the first red box in order; all green → none
function boxesOf(f) {
  if (!f.file_id && !f.path) return { state: 'nofile', boxes: [] };
  let r = null; try { r = require('./docindex').result('f' + f.id); } catch { /* */ } if (!r) return { state: 'wait', boxes: [] };
  const T = r.th || {}, same = T.same || 88, nxT = T.nx || 80, me = f.received_at || f.arrived_at || 0, bc = x => (x.batch && x.batch.code) || '';
  const pctOf = x => (x.same_file ? 100 : x.content || 0), later = x => x.kind === 'file' && x.file_id && (() => { const o = fileAt(x.file_id); return o && ((o.at || 0) > me || ((o.at || 0) === me && o.file_id > f.id)); })();
  const RANK = { explained: 3, doctor: 2, file: 1 }, liveOf = x => (x.kind === 'lecture' ? (x.video ? 'explained' : 'doctor') : 'file');
  const pick = (xs, th, rk) => { const red = xs.filter(x => pctOf(x) >= th); return (red.length ? red.sort((a, b) => (rk ? (RANK[liveOf(b)] || 0) - (RANK[liveOf(a)] || 0) : 0) || pctOf(b) - pctOf(a)) : xs.slice().sort((a, b) => pctOf(b) - pctOf(a)))[0] || null; };
  const cur = (r.current || []).filter(x => !x.cancelled && !(x.kind === 'file' && x.file_id === f.id) && !later(x)), old = r.old || [];
  const cb = pick(cur, same, true), ob = pick(old, same, false);
  const nxs = setting('cmp_nerdio') !== '0' ? r.nerdio || [] : [], nxc = nxs.filter(v => v.content != null).sort((a, b) => b.content - a.content), nb = nxc[0] || nxs.slice().sort((a, b) => (b.name || 0) - (a.name || 0))[0] || null;
  const itF = (x, box) => x && ({ box, ref: x.ref, title: x.title || '—', pct: pctOf(x), red: pctOf(x) >= same, same_file: !!x.same_file, kind: x.kind, live: box === 'cur' ? liveOf(x) : 'old',
    state: box === 'old' ? 'ملف السنة اللي فاتت' : x.kind === 'lecture' ? (x.video ? 'محاضرة اتشرحت' : 'محاضرة عند الدكتور ولسه ما سلّمش') : `ملف وارد${x.status ? ' · ' + (ST[x.status] || x.status) : ''}`,
    doctor: x.doctor || null, batch: bc(x), batch_id: (x.batch && x.batch.id) || null, other_batch: !!(x.batch && x.batch.id && x.batch.id !== f.batch_id), module: x.module || null, module_id: x.module_id || null,
    at: x.at || null, video_at: x.video_at || null, lecture_id: x.lecture_id || null, file_id: x.file_id || null, old_id: x.old_id || null, extra: (x.extra || []).length, extra_pages: x.extra || [], back: x.back != null ? x.back : null, name: x.name != null ? x.name : null });
  const itN = v => v && ({ box: 'nx', title: v.title || '—', pct: v.content != null ? v.content : v.name || 0, red: v.content != null && v.content >= nxT, by_name: v.content == null, state: 'فيديو اتشرح على نيرديو',
    course: v.module || '', own: !!v.own, section: v.section || null, hidden: !!v.hidden, content_id: v.content_id || null, link: v.link || null, at: v.at || null, module_id: v.module_id || null, name: v.name != null ? v.name : null });
  let nxHas = false; try { nxHas = !!f.module_id && require('./nxcmp').hasAny(f.module_id); } catch { /* */ }
  const boxes = [{ k: 'nx', n: 1, label: 'نيرديو', item: itN(nb), count: nxs.length, note: !f.module_id ? 'الملف مش متحدد له مديول' : !nxHas ? 'المديول مالوش لينكات مقارنة على نيرديو' : null },
    { k: 'old', n: 2, label: 'السنة اللي فاتت', item: itF(ob, 'old'), count: old.length }, { k: 'cur', n: 3, label: 'السنة دي', item: itF(cb, 'cur'), count: cur.length }];
  const reds = boxes.filter(b => b.item && b.item.red), curI = boxes[2].item;
  const open = curI && curI.red && ['explained', 'doctor'].includes(curI.live) ? 'cur' : (reds[0] || {}).k || null;
  return { state: 'ok', boxes, red: reds.length > 0, reds: reds.map(b => ({ box: b.k, label: b.label, title: b.item.title, pct: b.item.pct, ref: b.item.ref || null, content_id: b.item.content_id || null })), open, th: { same, nx: nxT }, unread: !!r.unread, at: r.at || null, file_status: f.status, module_id: f.module_id || null, batch_id: f.batch_id };
}
function cmpOf(f, full) {
  if (!f.file_id && !f.path) return full ? { level: 'nofile', label: 'مفيش ملف يتقارن', groups: [] } : { level: 'nofile', label: 'مفيش ملف' };
  const ck = `${D.aid()}:f${f.id}`; let atCol = null; if (!full) { try { const a = one('SELECT at FROM cmp_results WHERE ref=?', 'f' + f.id); atCol = a ? a.at : null; if (a && CMP_CACHE.has(ck) && CMP_CACHE.get(ck).at === a.at) return CMP_CACHE.get(ck).v; } catch { /* */ } } // the list: one small read per file, the big result only when it changed
  let r = null; try { r = require('./docindex').result('f' + f.id); } catch { /* */ }
  if (!r && f.status === 'dup' && f.dup_of && f.sha1) { const tw = one('SELECT id, sha1, status, received_at, arrived_at, title FROM lfiles WHERE id=?', f.dup_of); if (tw && tw.sha1 === f.sha1) { const d0 = { file_id: tw.id, title: tw.title, status: tw.status, status_label: ST[tw.status] || tw.status, at: tw.received_at || tw.arrived_at || null, pct: 100, same_file: true }, lb = `🔁 مكرر: نفس ملف ${tw.id} بالظبط`; return full ? { level: 'dup', label: lb, dup: d0, twins: [], groups: [] } : { level: 'dup', label: lb, dup: d0, top: null }; } } // v2.46.24 closed at once (the same bytes): never compared
  if (!r) return full ? { level: 'wait', label: 'لسه بيتقارن', groups: [] } : { level: 'wait', label: 'لسه بيتقارن' };
  let { level, T, items, nx, top, inside } = cmpColor(r, f);
  let label = inside ? `📦 ${inside.lecture_id ? `محاضرة #${inside.lecture_id}` : `ملف ${inside.file_id}`} كلها جوه الملف ده (${inside.back}%) + صفحات زيادة` : top ? `${CMP_SRC[top.src].replace(/^\S+ /, '')} ${top.pct}%` : r.unread ? 'صفحات ما اتقرتش، قارنه بنفسك' : 'مفيش شبيه: اشرح';
  const dup = dupInfo(f, r); if (dup) { level = 'dup'; label = dup.same_file ? `🔁 مكرر: نفس ملف ${dup.file_id} بالظبط` : `🔁 شبه ملف ${dup.file_id} (${dup.pct}%)`; }
  // v2.46.21 closed as a copy of ANOTHER file than the closest one: the label says the one it was closed on (the record), and how like it it really is
  if (f.status === 'dup' && f.dup_of && (!dup || dup.file_id !== f.dup_of)) { const it = (items || []).find(x => x.src === 'file' && x.file_id === f.dup_of); level = 'dup';
    label = `🔁 اتقفل مكرر على ملف ${f.dup_of}${it ? ` (${it.pct}%)` : ' (المحتوى مش شبهه)'}${dup ? ` · الأقرب بالمحتوى: ملف ${dup.file_id}${dup.same_file ? ' (نفس الملف)' : ` (${dup.pct}%)`}` : ''}`; }
  if (!full) { const v = { level, label, dup, top: top ? { title: top.title, pct: top.pct, src: top.src } : null }; if (CMP_CACHE.size > 5000) CMP_CACHE.clear(); if (atCol != null && !dup) CMP_CACHE.set(ck, { at: atCol, v }); return v; }
  const groups = ['old', 'file', 'lecture', 'nerdio'].map(k => { const list = (k === 'nerdio' ? nx : items.filter(x => x.src === k)).sort((a, b) => b.pct - a.pct).slice(0, 5); return { key: k, label: CMP_SRC[k], items: list, best: list.length ? list[0].pct : -1 }; }).sort((a, b) => b.best - a.best);
  return { level, label, dup, twins: twinsOf(f, r), th: T, unread: !!r.unread, at: r.at || null, top: top ? { title: top.title, pct: top.pct, src: top.src, where: top.where } : null, groups };
}
function row(f, c = cfg()) { const mean = meanOf(f);
  const ld = f.leader_id ? one('SELECT name FROM leaders WHERE id=?', f.leader_id) : null, b = batchOf(f.batch_id);
  return { auto_dup: f.auto_dup_at && !f.dup_ok_at && ['dup', 'reused'].includes(f.status) ? { at: f.auto_dup_at, pct: f.dup_pct, like: (() => { try { return lifeOf(f.dup_lecture ? 'l' + f.dup_lecture : f.dup_of ? 'f' + f.dup_of : null); } catch { return null; } })() } : null, id: f.id, nx_place: f.nx_place || null, batch_id: f.batch_id, batch: b.code, uni: b.uni, module_id: f.module_id, module: modName(f.module_id), title: f.title, subject_id: f.subject_id || null, subject: subjLabel(f), type: f.type, type_label: TYPES[f.type] || '', file_name: f.file_name, has_file: !!(f.path || f.file_id), link: f.link || null, size: f.size,
    leader: ld && ld.name, by_cs: f.by_user ? userName(f.by_user) : null, by_staff: f.by_user ? staffWho(f) : null, src: f.src || null, src_label: srcLabel(f), status: f.status, status_label: stLabel(f), nx_show: (() => { try { return f.nx_show ? JSON.parse(f.nx_show) : null; } catch { return null; } })(), received_at: f.received_at, sup_at: f.sup_at, doc_at: f.doc_at, done_at: f.done_at, closed_at: f.closed_at,
    sup_by: userName(f.sup_by), go: (() => { const g = goStage(f); return g ? { ...g, by: userName(f.team_go_by), at: f.team_go_at } : null; })(), doc_by: (() => { if (!f.doc_by || !f.lecture_id) return userName(f.doc_by); try { const H = require('./history'), au = H.autoSend(one('SELECT * FROM lectures WHERE id=?', f.lecture_id)); if (au) return au.by ? `🤖 المنصة (وافق ${userName(au.by)})` : '🤖 المنصة'; } catch { /* */ } return userName(f.doc_by); })() /* v2.48 */, lecture_id: f.lecture_id, uploaded: f.status === 'reused' ? /"state":"done"/.test(f.nx_show || '') : f.lecture_id ? !!(one('SELECT uploaded_at FROM lectures WHERE id=?', f.lecture_id) || {}).uploaded_at : null, dup_of: f.dup_of, dup_lecture: f.dup_lecture, note: f.note, note_kind: f.note_kind, note_label: f.note_kind ? NOTE_KINDS[f.note_kind] : null, note_by: userName(f.note_by), note_at: f.note_at, same_as: ['new', 'sup', 'doctor'].includes(f.status) && !f.dup_of && !f.dup_lecture ? sameAs(f.id) : null, mean: mean ? mean.note : null, mean_at: f.mean_at || null, cmp: cmpOf(f), ...lateOf(f, c) };
}
function list(u, q = {}) {
  ensure(); const ids = L.batchIds(u), c = cfg(), w = [], a = [];
  w.push("status<>'draft'"); if (ids) { if (!ids.length) return []; w.push(`batch_id IN (${ids.map(() => '?').join(',')})`); a.push(...ids); }
  if (q.batch_id) { w.push('batch_id=?'); a.push(Number(q.batch_id)); } if (q.module_id) { w.push('module_id=?'); a.push(Number(q.module_id)); }
  const days = Number(q.days) || 60; w.push('received_at>?'); a.push(Date.now() - days * L.DAY);
  let rows = all(`SELECT * FROM lfiles WHERE ${w.join(' AND ')} ORDER BY received_at DESC LIMIT 1500`, ...a).map(f => row(f, c));
  if (q.status === 'autodup') rows = rows.filter(r => r.auto_dup); else if (q.status === 'open') rows = rows.filter(r => ['new', 'sup'].includes(r.status)); /* v2.46.15 at the doctor / explained / sent before = closed: out of «المفتوحة» */ else if (q.status === 'late') rows = rows.filter(r => (r.sup_open && r.sup_late) || (r.doc_open && r.doc_late)); else if (q.status === 'editwait') rows = rows.filter(r => r.go && ['edit', 'edited'].includes(r.go.k)); /* v2.50 */ else if (q.status && q.status !== 'all') rows = rows.filter(r => r.status === q.status);
  if (q.q) { const sc = Object.fromEntries(rows.map(r => [r.id, Math.max(similarity(q.q, r.title), r.link ? 0 : similarity(q.q, r.file_name || ''))]).filter(([, v]) => v >= 0.25)); rows = rows.filter(r => sc[r.id]).sort((x, y) => sc[y.id] - sc[x.id]).map(r => ({ ...r, score: sc[r.id] })); }
  return rows;
}
// customer service: search a batch (and module) for a lecture by meaning; files + lectures, each with where it stands
// v2.46.12 where a lecture stands, in words for customer service: a file closed as a copy shows the lecture it copies (never «مكرر»)
function lifeOf(ref, seen = new Set()) {
  if (!ref || seen.has(ref)) return null; seen.add(ref); const day = t => (t ? new Date(t + 3 * 3600e3).toISOString().slice(0, 10) : '');
  const k = ref[0], id = Number(ref.slice(1));
  if (k === 'l') { const l = one('SELECT * FROM lectures WHERE id=?', id); if (!l) return null; const due = (l.sent_at || l.created_at || 0) + (Number(setting('deadline_hours')) || 72) * 3600e3;
    const nx = (() => { try { return one("SELECT sent_at FROM nerdio_jobs WHERE lecture_id=? AND status='sent'", l.id); } catch { return null; } })();
    const st = l.uploaded_at || (nx && nx.sent_at) ? `✅ اتشرحت ونزلت على المنصة (${day(l.uploaded_at || nx.sent_at)})` : l.video_ok_at ? `✅ اتشرحت (${day(l.video_ok_at)}) وهتنزل على المنصة قريب` : l.video_at ? `🎥 الدكتور سلّمها (${day(l.video_at)}) وبتتراجع قبل ما تنزل`
      : due < Date.now() ? `⏳ عند الدكتور، اتأخرت عن ميعادها (${day(due)}) والفريق بيتابع` : `⏳ عند الدكتور، المفروض تخلص يوم ${day(due)}`;
    return { title: l.name, st, key: l.uploaded_at || l.video_ok_at ? 'done' : l.video_at ? 'review' : 'doctor', lecture_id: l.id }; }
  if (k === 'f') { const f = one('SELECT * FROM lfiles WHERE id=?', id); if (!f) return null; const lid = f.lecture_id || f.dup_lecture;
    const via = (lid && lifeOf('l' + lid, seen)) || (f.dup_of && lifeOf('f' + f.dup_of, seen)); if (via) return { ...via, title: f.title || via.title };
    const st = f.status === 'reused' ? '✅ اتشرحت السنة اللي فاتت وموجودة على المنصة' : f.status === 'cancel' || f.status === 'closed' ? '🚫 اتلغت' : f.status === 'done' ? '✅ اتعملت' : `📥 وصلتنا (${day(f.received_at)}) ولسه بتتجهز عشان تتبعت لدكتور`;
    return { title: f.title || f.file_name, st, key: 'cycle' }; }
  if (k === 'o') { let t = ''; try { t = (one('SELECT title FROM old_items WHERE id=?', id) || {}).title || ''; } catch { /* */ } return { title: t, st: '✅ اتشرحت السنة اللي فاتت وموجودة على المنصة', key: 'old' }; }
  return null; }
// search for customer service: titles of the batch (all modules: a file put in the wrong module is still found) + the pages' text; each answer is the lecture's life
function csFind(bid, mid, q) { ensure(); const p = pool(bid), byT = rank(q, p, x => x.title, 0.25), seen = new Set(), out = [];
  const push = (ref, score) => { const lf = lifeOf(ref); if (!lf) return; const k = lf.lecture_id ? 'l' + lf.lecture_id : ref; if (seen.has(k)) return; seen.add(k); out.push({ ...lf, score }); };
  const boost = y => y.score + (mid && y.module_id === mid ? 0.05 : 0); for (const x of byT.sort((a, b) => boost(b) - boost(a))) { push(x.key, x.score); if (out.length >= 4) break; }
  if (out.length < 2) { try { for (const r of require('./docindex').searchContent(q, 30)) { const m = one('SELECT batch_id FROM doc_index WHERE ref=?', r.ref); if (!m || m.batch_id !== bid) continue; push(r.ref, 0.2); if (out.length >= 4) break; } } catch { /* */ } }
  return out; }

function search(u, { batch_id, module_id, q }) {
  ensure(); const bid = Number(batch_id) || 0; if (!bid) return [];
  const ids = L.batchIds(u); if (ids && !ids.includes(bid)) return [];
  let p = pool(bid); if (module_id) p = p.filter(x => x.kind !== 'file' || x.module_id === Number(module_id));
  const out = (q ? rank(q, p, x => x.title, 0.25) : p).sort((a, b) => (q ? (b.score - a.score) : 0) || ((a.status === 'dup') - (b.status === 'dup'))).slice(0, q ? 30 : 40);
  return out.map(x => { if (x.kind !== 'file') return x; const f = one('SELECT * FROM lfiles WHERE id=?', x.id), r = { ...x, ...row(f), key: x.key, kind: 'file', score: x.score };
    if (f.dup_of) { const o = one('SELECT title, status FROM lfiles WHERE id=?', f.dup_of); if (o) r.status_label = `اتبعتت قبل كده: «${o.title}» (${ST[o.status]})`; } else if (f.dup_lecture) { const l = one('SELECT name, video_at FROM lectures WHERE id=?', f.dup_lecture); if (l) r.status_label = `اتبعتت قبل كده: «${l.name}» (${l.video_at ? 'اتشرحت ✅' : 'عند الدكتور'})`; } return r; });
}
async function aiMatch(title, extra, cands) {
  const C = require('./claude'); if (!C.enabled || !C.enabled()) throw Object.assign(new Error('مفتاح الـ AI مش متفعّل على السيرفر'), { status: 400 });
  const lines = cands.map(c => `${c.key} | ${c.title} | ${c.subject || '—'} | ${TYPES[c.type] || c.type || '—'} | ${c.status_label}`).join('\n');
  const sys = 'إنت مساعد بيطابق أسماء محاضرات طب. الليدرز بيكتبوا اسم نفس المحاضرة بطرق مختلفة (اختصارات، عربي/إنجليزي، ترقيم مختلف). رقم المحاضرة لو مختلف يبقى محاضرة تانية. ردّك JSON بس.';
  const msg = `المحاضرة: «${title}»${extra ? ` (${extra})` : ''}\nالمرشحين (key | الاسم | المادة | النوع | الحالة):\n${lines}\n\nرجّع JSON بالشكل ده بس: {"matches":[{"key":"f12","pct":85,"sure":true,"why":"سبب قصير"}]} — pct = نسبة إنها نفس المحاضرة بالمعنى (0-100). حط بس اللي نسبتها 40 أو أكتر. لو مفيش رجّع {"matches":[]}`;
  const t = await C.ask(sys, [{ role: 'user', content: msg }], 1500, { kind: 'other', what: 'مقارنة بالمعنى' }); if (!t) throw Object.assign(new Error('مسؤول المطابقة مردّش، جرّب تاني'), { status: 502 });
  let j = {}; try { j = JSON.parse((/\{[\s\S]*\}/.exec(t) || ['{}'])[0]); } catch {}
  const by = Object.fromEntries(cands.map(c => [c.key, c]));
  return (j.matches || []).filter(m => by[m.key]).map(m => ({ ...by[m.key], ai_sure: !!m.sure, ai_pct: Math.max(0, Math.min(100, Math.round(Number(m.pct ?? (m.sure ? 90 : 60)) || 0))), ai_why: String(m.why || '').slice(0, 200) })).sort((a, b) => b.ai_pct - a.ai_pct);
}
// v2.45 «المقارنة بالمعنى» runs by itself on every file that arrives (no one has to press it); its result is a note under the file's name:
//  under 70% → «ما لقيتش شبهها» · 70%+ → the status of the similar one; several → the fastest status (explained > Nerdio > last year > at the doctor > in the cycle);
//  if the most similar one is slower than another one, both are shown so the follower picks
const MEAN_TH = () => Number(setting('mean_th') || 70);
const FAST = { done: 5, nerdio: 4, reused: 4, old: 3, doctor: 2, moved: 2, sup: 1, new: 1, cycle: 1 };
const speedOf = c => { const ps = prevStatus(c.key); return ps ? RANK[ps.key] || 0 : FAST[c.status] || 0; };
function meanNote(list) {
  const th = MEAN_TH(), ok = (list || []).filter(x => x.ai_pct >= th);
  if (!ok.length) return { kind: 'none', text: 'ما لقيتش شبهها' };
  const best = ok[0], fast = [...ok].sort((a, b) => speedOf(b) - speedOf(a) || b.ai_pct - a.ai_pct)[0];
  const lab = x => { const ps = prevStatus(x.key); return { key: x.key, title: x.title, pct: x.ai_pct, st: ps ? ps.st : x.status_label, code: ps ? ps.code : '', why: x.ai_why }; };
  if (best.key === fast.key) return { kind: 'one', items: [lab(best)] };
  return { kind: 'two', items: [lab(fast), lab(best)] }; // fastest first, then the most similar
}
async function meanRun(fid) {
  ensure(); const f = one('SELECT * FROM lfiles WHERE id=?', fid); if (!f || !f.title) return null; const C = require('./claude'); if (!C.enabled() || (C.blocked && C.blocked())) return null;
  const p = similar(f, 0.05).slice(0, 50); let list = [];
  if (p.length) { try { list = await aiMatch(f.title, `${subjLabel(f) || ''} ${TYPES[f.type] || ''}`.trim(), p); } catch (e) { console.error('mean cmp', e.message); return null; } }
  const note = meanNote(list); run('UPDATE lfiles SET mean_cmp=?, mean_at=? WHERE id=?', JSON.stringify({ list: list.slice(0, 8), note }), Date.now(), f.id); return { list, note };
}
function meanOf(f) { if (!f || !f.mean_cmp) return null; try { return JSON.parse(f.mean_cmp); } catch { return null; } }
// a few each minute: the files that arrived in the last 3 days and weren't compared yet
async function meanTick() { ensure(); for (const f of all("SELECT id FROM lfiles WHERE mean_at IS NULL AND title IS NOT NULL AND status NOT IN ('draft') AND COALESCE(received_at, arrived_at)>? ORDER BY id DESC LIMIT 4", Date.now() - 3 * L.DAY)) await meanRun(f.id).catch(e => console.error('mean tick', e.message)); }
async function aiSearch(u, { batch_id, module_id, q }) {
  const bid = Number(batch_id); if (!bid || !q) throw Object.assign(new Error('اختار الدفعة واكتب اسم المحاضرة'), { status: 400 });
  const ids = L.batchIds(u); if (ids && !ids.includes(bid)) throw Object.assign(new Error('مش مسموح'), { status: 403 });
  let p = pool(bid); if (module_id) p = p.filter(x => x.kind !== 'file' || x.module_id === Number(module_id));
  const local = rank(q, p, x => x.title, 0.05), cands = [...local.slice(0, 40), ...p.filter(x => !local.slice(0, 40).some(y => y.key === x.key)).slice(0, Math.max(0, 60 - Math.min(40, local.length)))];
  return aiMatch(q, null, cands);
}
async function aiCompare(u, f) { if (!canAct(u, f) && !['cs'].includes(u.role)) throw Object.assign(new Error('مش مسموح'), { status: 403 }); const p = similar(f, 0.05).slice(0, 50); return aiMatch(f.title, `${subjLabel(f) || ''} ${TYPES[f.type] || ''}`.trim(), p); }

// a lecture was created: link it to a waiting leader file with the same name (the coordinator just sent it to the doctor)
// v2.52 never when the lecture came from a file (it's linked already), never across subjects, never «Lecture 3» to «Lecture 6» (the week «W4» made them look alike)
const lecNo = t => { const m = /(?:^|[^a-z])(?:lecture|lect|lec|lab|l)\s*(\d{1,3})(?!\d)/i.exec(L.toEn(String(t || '')).replace(/[_|#\-]+/g, ' ')); return m ? Number(m[1]) : null; };
function onLecture(l) {
  try { ensure(); if (!l || one('SELECT 1 x FROM lfiles WHERE lecture_id=?', l.id)) return;
    const ln = lecNo(l.name);
    const c = all("SELECT * FROM lfiles WHERE batch_id=? AND status IN ('new','sup') AND received_at>? ", l.batch_id, Date.now() - 21 * L.DAY)
      .filter(f => !(f.subject_id && l.subject_id && f.subject_id !== l.subject_id) && !(ln != null && lecNo(f.title) != null && lecNo(f.title) !== ln) && !(f.type && l.type && f.type !== 'unknown' && f.type !== l.type && l.type !== 'revision'))
      .map(f => ({ f, s: similarity(f.title, l.name) + (f.subject_id && f.subject_id === l.subject_id ? 0.05 : 0) })).filter(x => x.s >= 0.62).sort((a, b) => b.s - a.s)[0];
    if (c) run("UPDATE lfiles SET status='doctor', doc_at=COALESCE(doc_at,?), doc_by=COALESCE(doc_by,?), lecture_id=? WHERE id=?", l.sent_at || Date.now(), l.created_by || l.coordinator_id || null, l.id, c.f.id); } catch (e) { console.error('leaders onLecture', e.message); }
}

/* ---------------- tick: late alerts, auto «اتشرحت», reminders ---------------- */
// v2.46.7 every lecture file that arrives is kept in the module's private channel (the year's archive): with what it is, once per identical file; next year they're pulled into «🗃 السنة اللي فاتت»
const hashTag = s => '#' + String(s || 'ملف').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 40);
function archCaption(f) { const b = batchOf(f.batch_id), mod = modName(f.module_id), sub = subjLabel(f);
  return `📥 ملف ${f.id} · ${f.title || f.file_name || ''}\n📚 ${sub || 'من غير مادة'} · ${TYPES[f.type] || ''}\n🎓 دفعة ${b.code || ''}${mod ? ` · مديول ${mod}` : ''}\n📅 وصل ${new Date(f.received_at || f.arrived_at || Date.now()).toISOString().slice(0, 10)}\n${sub ? hashTag(sub) + ' ' : ''}${hashTag('دفعة_' + (b.code || ''))}`; }
async function archiveTick(n = 3) {
  if (setting('ld_archive') === '0') return 0; const bot = require('./bot'); if (!bot.enabled || !bot.enabled()) return 0; let done = 0;
  for (const f of all("SELECT * FROM lfiles WHERE arch_at IS NULL AND status NOT IN ('draft','cancel') AND COALESCE(type,'')<>'collection' AND (file_id IS NOT NULL OR path IS NOT NULL) ORDER BY COALESCE(received_at,arrived_at,0) LIMIT 20")) {
    if (done >= n) break; const chan = (f.module_id && (one('SELECT chan_id FROM modules WHERE id=?', f.module_id) || {}).chan_id) || (one('SELECT chan_id FROM batches WHERE id=?', f.batch_id) || {}).chan_id;
    if (!chan) { run("UPDATE lfiles SET arch_at=?, arch_note='nochan' WHERE id=?", Date.now(), f.id); continue; } // no channel: skipped (a channel added later → «🔄 ارفعهم تاني»)
    const buf = await fileBuf(f).catch(() => null); if (!buf) { run("UPDATE lfiles SET arch_at=?, arch_note='nofile' WHERE id=?", Date.now(), f.id); continue; }
    if (buf.length > 49e6) { run("UPDATE lfiles SET arch_at=?, arch_note='big' WHERE id=?", Date.now(), f.id); continue; } // Telegram bots can't send more than 50 MB
    const sha = crypto.createHash('sha1').update(buf).digest('hex');
    if (one("SELECT 1 FROM lfiles WHERE arch_sha1=? AND arch_note='sent' AND id<>?", sha, f.id)) { run("UPDATE lfiles SET arch_at=?, arch_sha1=?, arch_note='same' WHERE id=?", Date.now(), sha, f.id); continue; }
    run("UPDATE lfiles SET arch_at=?, arch_sha1=?, arch_note='sending' WHERE id=? AND arch_at IS NULL", Date.now(), sha, f.id); // claim it
    const r = await bot.sendFile('sendDocument', 'document', chan, buf, f.file_name || `${f.title || 'file'}.pdf`, archCaption(f), f.mime || 'application/octet-stream').catch(() => null);
    run('UPDATE lfiles SET arch_note=?, arch_at=? WHERE id=?', r ? 'sent' : 'error', r ? Date.now() : null, f.id); if (!r) break; done++; // Telegram refused: try again next time
  }
  return done;
}
const archiveRedo = bid => { ensure(); return run("UPDATE lfiles SET arch_at=NULL, arch_note=NULL WHERE batch_id=? AND arch_note IN ('nochan','error','nofile')", bid).changes; };
async function tick() {
  ensure(); const bot = require('./bot'), c = cfg(), T = Date.now();
  try { await archiveTick(); } catch (e) { console.error('archive', e.message); }
  // v2.46.15 once: leader files linked to a lecture of another batch, or to a lecture with a very different name (a reused number) → the supervisor checks them (nothing is changed)
  try { if (!one("SELECT 1 x FROM settings WHERE key='v24615_links'")) { run("INSERT INTO settings(key,value) VALUES('v24615_links', ?) ON CONFLICT(key) DO NOTHING", String(T)); const by = new Map();
    for (const f of all("SELECT f.id, f.title, f.batch_id, l.id lid, l.name, l.batch_id lb FROM lfiles f JOIN lectures l ON l.id=f.lecture_id WHERE f.lecture_id IS NOT NULL")) { if (f.lb === f.batch_id && similarity(f.title || '', f.name || '') >= 0.3) continue; if (!by.has(f.batch_id)) by.set(f.batch_id, []); by.get(f.batch_id).push(`• ملف ${f.id} «${f.title || ''}» ← محاضرة #${f.lid} «${f.name}»${f.lb !== f.batch_id ? ' (دفعة تانية)' : ''}`); }
    for (const [bid, xs] of by) await require('./autocoord').tellAll(bid, `🔎 مراجعة لمرة واحدة: الملفات دي مربوطة بمحاضرة شكلها مش بتاعتها (غالبًا رقم محاضرة اتمسحت واتاخد تاني). افتح كل ملف واتأكد، ولو غلط دوس ↩️ وابعته تاني:\n${xs.slice(0, 25).join('\n')}`).catch(() => null); } } catch (e) { console.error('links check', e.message); }
  // v2.46.15 a file left half-sent for 6 hours: its chat is reminded once (with the question), so nothing waits behind it silently
  try { for (const d of all("SELECT chat, MIN(id) id, MIN(arrived_at) at FROM lfiles WHERE status='draft' AND chat IS NOT NULL AND arrived_at<? AND arrived_at>? GROUP BY chat", T - 6 * 3600e3, T - 6 * L.DAY)) { const k = `drrem:${d.id}`; if (one('SELECT 1 x FROM settings WHERE key=?', k)) continue; run("INSERT INTO settings(key,value) VALUES(?, '1') ON CONFLICT(key) DO NOTHING", k); await pendingAsk(d.chat).catch(() => null); } } catch (e) { console.error('draft remind', e.message); }
  for (const f of all("SELECT f.* FROM lfiles f JOIN lectures l ON l.id=f.lecture_id WHERE f.status='doctor' AND l.video_at IS NOT NULL")) run("UPDATE lfiles SET status='done', done_at=COALESCE(done_at,(SELECT video_at FROM lectures WHERE id=?)) WHERE id=?", f.lecture_id, f.id);
  for (const f of all("SELECT * FROM lfiles WHERE status IN ('new','sup') AND received_at>? AND (alert_sup IS NULL OR alert_doc IS NULL OR alert_esc IS NULL)", T - 7 * L.DAY)) {
    const lt = lateOf(f, c, T), b = batchOf(f.batch_id), co = one('SELECT tg_id FROM users WHERE id=? AND active=1', b.coordinator_id || b.supervisor_id), sp = one('SELECT tg_id FROM users WHERE id=? AND active=1', b.supervisor_id);
    if (f.status === 'new' && lt.sup_late && !f.alert_sup) { run('UPDATE lfiles SET alert_sup=? WHERE id=?', T, f.id); if (co && co.tg_id) await bot.send(co.tg_id, `⏰ «${f.title}» (دفعة ${b.code}) عدّى عليه ${lt.sup_min} دقيقة ولسه ما اتبعتش للمشرف (المفروض ${c.sla_sup}).`, { reply_markup: teamBtns(f) }).catch(() => null); }
    if (lt.doc_late && !f.alert_doc) { run('UPDATE lfiles SET alert_doc=? WHERE id=?', T, f.id); const t = `⏰ «${f.title}» (دفعة ${b.code}) عدّى عليه ${lt.doc_min} دقيقة ولسه ما اتبعتش للدكتور (المفروض ${c.sla_doc}).`;
      if (co && co.tg_id) await bot.send(co.tg_id, t, { reply_markup: teamBtns(f) }).catch(() => null);
      if (sp && sp.tg_id && sp.tg_id !== (co || {}).tg_id) { const buf = await fileBuf(f), cn = b.coordinator_id ? (one('SELECT name FROM users WHERE id=?', b.coordinator_id) || {}).name : null, st = `${t}\nالمتابع ${cn || 'ماسك الدفعة'} ما لحقش، والملف اتفتح عليك ${c.sla_esc} دقيقة تعمله بداله، وعلّم عليه من هنا 👇`; /* v2.50 who was late */ if (buf) await bot.sendFile('sendDocument', 'document', sp.tg_id, buf, f.file_name || 'file', st, f.mime, null, teamBtns(f)); else await bot.send(sp.tg_id, st, { reply_markup: teamBtns(f) }).catch(() => null); } }
    if (lt.esc_late && !f.alert_esc && sp && sp.tg_id) { run('UPDATE lfiles SET alert_esc=? WHERE id=?', T, f.id); await bot.send(sp.tg_id, `🚨 «${f.title}» (دفعة ${b.code}) عدّى عليه ${lt.doc_min} دقيقة ولسه ما اتبعتش للدكتور، والوقت الإضافي بتاعك خلص. ابعتها حالًا.`, { reply_markup: teamBtns(f) }).catch(() => null);
      // v2.50 the admins hear it too: the follower and the supervisor are both late on it
      const names = [b.coordinator_id, b.supervisor_id].map(id => (id ? (one('SELECT name FROM users WHERE id=?', id) || {}).name : null) || '—'); for (const a of all("SELECT DISTINCT tg_id FROM users WHERE role='admin' AND active=1 AND tg_id IS NOT NULL")) if (String(a.tg_id) !== String(sp.tg_id)) await bot.send(a.tg_id, `🚨 ملف الليدر «${f.title}» (دفعة ${b.code}) لسه ما اتبعتش للدكتور: المتابع ${names[0]} اتأخر، والمشرف ${names[1]} ما لحقش في وقته الإضافي.`).catch(() => null); }
  }
  // v2.27.1 end of the coordinator's day: the leader files still open on him (once a day)
  { const day0 = L.dayStr(T), hm0 = L.localHM(T), [eh, em] = String(setting('ld_open_at', '21:00')).split(':').map(Number), cur = hm0.split(':').map(Number), mm = cur[0] * 60 + cur[1];
    if (eh >= 0 && mm >= eh * 60 + (em || 0) && mm < eh * 60 + (em || 0) + 180 && !one("SELECT 1 FROM leader_log WHERE leader_id=0 AND kind='open' AND day=?", day0)) { run("INSERT INTO leader_log(leader_id,kind,day) VALUES(0,'open',?)", day0);
      const by = {}; for (const f of all("SELECT * FROM lfiles WHERE status IN ('new','sup') ORDER BY received_at")) { const b = batchOf(f.batch_id), uid = b.coordinator_id || b.supervisor_id; if (uid) (by[uid] ||= []).push({ f, b }); }
      for (const [uid, arr] of Object.entries(by)) { const u = one('SELECT tg_id FROM users WHERE id=? AND active=1', Number(uid)); if (!u || !u.tg_id) continue;
        await bot.send(u.tg_id, `📂 الملفات المفتوحة عندك من الليدرز (${arr.length}):\n\n${arr.slice(0, 15).map(({ f, b }, i) => `${i + 1}) «${f.title}» دفعة ${b.code} · ${ST[f.status]} · وصل ${L.localHM(f.received_at)}${f.received_at < L.dayStart(T) ? ` (${L.dayStr(f.received_at)})` : ''}`).join('\n')}\n\nعلّم على كل واحد اللي حصل فيه 👇`,
          { reply_markup: { inline_keyboard: arr.slice(0, 8).map(({ f }) => [{ text: `✏️ ${f.title.slice(0, 18)}: للمشرف`, callback_data: `ldf:s:${f.id}` }, { text: '👨‍⚕️ للدكتور', callback_data: `ldf:d:${f.id}` }, { text: '🔁 قبل كده', callback_data: `ldf:p:${f.id}` }]) } }).catch(() => null); } } }
  if (!botOf(D.aid()).token) return;
  const day = L.dayStr(T), hm = L.localHM(T), fri = new Date(day + 'T12:00:00Z').getUTCDay() === 5, inWin = (h0, hrs) => { const [a, b] = h0.split(':').map(Number), cur = hm.split(':').map(Number), m = cur[0] * 60 + cur[1], s = a * 60 + b; return m >= s && m < s + hrs * 60; };
  const lds = all("SELECT l.* FROM leaders l JOIN batches b ON b.id=l.batch_id WHERE l.active=1 AND l.tg_id IS NOT NULL AND b.active=1");
  if (fri && c.friday && inWin('13:00', 4)) for (const ld of lds) { if (one("SELECT 1 FROM leader_log WHERE leader_id=? AND kind='fri' AND day=?", ld.id, day)) continue; run("INSERT INTO leader_log(leader_id,kind,day) VALUES(?,'fri',?)", ld.id, day);
    await say(ld.tg_id, `جمعة مباركة يا ${ld.name} 🤍\nربنا يتقبل منك ويكتبلك الخير كله ويوفقك في دراستك.\n\nطمّنا عليك، وحابين نسمع منك فيدباك عن الأسبوع اللي فات: أي حاجة حلوة أو وحشة تقدر تقولها بصراحة، وكلامك بناخده بثقة 🙏`, ik([[{ text: '💬 ابعت فيدباك', callback_data: 'ld:fb' }]])); }
  if (!fri && c.remind && /^\d{1,2}:\d{2}$/.test(c.remind) && inWin(c.remind, 3)) { const t0 = L.dayStart(T), di = Math.floor(T / L.DAY);
    for (const ld of lds) { if (one("SELECT 1 FROM leader_log WHERE leader_id=? AND kind='daily' AND day=?", ld.id, day)) continue; run("INSERT INTO leader_log(leader_id,kind,day) VALUES(?,'daily',?)", ld.id, day);
      if (one('SELECT 1 FROM lfiles WHERE leader_id=? AND arrived_at>=?', ld.id, t0)) continue; // already sent today: no need
      await say(ld.tg_id, DAILY[(di + ld.id) % DAILY.length](ld.name), menuKb()); } }
}

/* ---------------- who is really working: each leader against the other leaders of his batch ---------------- */
const LBL = { star: ['⭐ مهتم ومتابع أول بأول', 'ok'], ok: ['✅ بيبعت', 'ok'], low: ['⚠️ بيبعت قليل', 'warn'], none: ['❌ مش بيبعت', 'bad'], unlinked: ['🔌 ما ربطش البوت', 'bad'], new: ['🆕 جديد', 'pd'], off: ['⏸ موقوف', 'pd'], bypass: ['📨 بيبعت للفريق مش للبوت', 'warn'] };
function assess(days = 30) {
  ensure(); const T = Date.now(), r0 = T - days * L.DAY, d10 = T - 10 * L.DAY, out = {};
  for (const b of all('SELECT id, code, coordinator_id, supervisor_id FROM batches WHERE active=1')) {
    const lds = all('SELECT * FROM leaders WHERE batch_id=?', b.id), fsx = all("SELECT * FROM lfiles WHERE batch_id=? AND status<>'draft' AND received_at>=?", b.id, r0);
    let lecs = 0, lecs10 = 0; try { lecs = one('SELECT COUNT(*) n FROM lectures WHERE batch_id=? AND sent_at>=?', b.id, r0).n; lecs10 = one('SELECT COUNT(*) n FROM lectures WHERE batch_id=? AND sent_at>=?', b.id, d10).n; } catch {}
    const fromL = fsx.filter(f => f.leader_id), viaStaff = fsx.filter(f => f.by_user && f.src === 'leader'), fromCS = fsx.filter(f => f.by_user && f.src !== 'leader');
    // who sent it first: a leader whose file others later marked «sent before»
    const firsts = {}; for (const f of fsx) if (f.dup_of) { const o = one('SELECT leader_id FROM lfiles WHERE id=?', f.dup_of); if (o && o.leader_id) firsts[o.leader_id] = (firsts[o.leader_id] || 0) + 1; }
    const per = lds.map(l => { const mine = fromL.filter(f => f.leader_id === l.id), via = viaStaff.filter(f => f.src_leader === l.id).length; return { l, via, n: mine.length, days: new Set(mine.map(f => L.dayStr(f.received_at))).size, last: mine.reduce((m, f) => Math.max(m, f.received_at), 0) || (one('SELECT MAX(received_at) t FROM lfiles WHERE leader_id=?', l.id) || {}).t || null, firsts: firsts[l.id] || 0, dups: mine.filter(f => f.status === 'dup').length }; });
    const best = Math.max(0, ...per.filter(x => x.l.active).map(x => x.n)), active = per.filter(x => x.l.active);
    for (const x of per) { const age = (T - (x.l.created_at || T)) / L.DAY, why = [];
      let k = !x.l.active ? 'off' : !x.l.tg_id ? (age < 3 ? 'new' : 'unlinked') : x.n === 0 ? (age < 7 ? 'new' : 'none') : best && x.n >= 0.7 * best && x.n >= 3 ? 'star' : best && x.n >= 0.35 * best ? 'ok' : age < 7 ? 'new' : 'low'; // a week before calling anyone «قليل»
      if (k === 'new' && x.n) why.push('لسه بادئ، التقييم بيتحسب بعد أسبوع');
      if (['star', 'ok'].includes(k) && lecs10 >= 3 && (!x.last || x.last < d10)) { k = 'low'; why.push(`بقاله ${x.last ? Math.floor((T - x.last) / L.DAY) : '+10'} يوم ما بعتش والدفعة نزلها ${lecs10} محاضرة`); }
      if (k === 'star' && x.firsts) why.push(`أول واحد يبعت ${x.firsts} مرة`);
      if (x.via) { why.push(`بعت ${nFiles(x.via)} عن طريق الفريق (المتابع/المشرف/خدمة العملاء) بدل البوت`); if (x.l.active && x.via >= Math.max(2, x.n)) k = 'bypass'; }
      if (x.n) why.push(`${nFiles(x.n)} في ${x.days} يوم${best && active.length > 1 ? ` (أعلى ليدر في الدفعة ${best})` : ''}`);
      if (k === 'unlinked') why.push(`اتضاف من ${Math.floor(age)} يوم ولسه ما كتبش الكود`);
      if (k === 'none') why.push(`مبعتش ولا ملف آخر ${days} يوم`);
      x.k = k; x.why = why; x.replace = ['none', 'unlinked'].includes(k) && age >= 14; }
    const settled = lds.some(l => l.active && (T - (l.created_at || T)) >= 7 * L.DAY); // judge the batch only after its leaders had a week
    const working = per.filter(x => ['star', 'ok'].includes(x.k)).length, coverage = lecs ? Math.min(1, fromL.length / lecs) : null, reasons = [];
    if (viaStaff.length >= 3) reasons.push(`${nFiles(viaStaff.length)} من الليدرز جت عن طريق الفريق بدل البوت`);
    if (fromCS.length >= 3 && fromCS.length >= fromL.length) reasons.push(`${fromCS.length} محاضرة جت من خدمة العملاء (من باقي الطلبة) مقابل ${fromL.length} بس من الليدرز`);
    if (lecs >= 5 && coverage != null && coverage < 0.4) reasons.push(`الليدرز بعتوا ${fromL.length} ملف بس من ${lecs} محاضرة اتبعتت للدكاترة (${Math.round(coverage * 100)}%)`);
    if (settled && lds.filter(l => l.active).length && working < 2) reasons.push(`فيه ${working} ليدر بس شغال فعلًا`);
    if (!settled && fromCS.length < 3) reasons.length = 0;
    out[b.id] = { batch_id: b.id, code: b.code, supervisor_id: b.supervisor_id, lecs, from_leaders: fromL.length, from_cs: fromCS.length, via_staff: viaStaff.length, coverage, working, needs: reasons.length > 0 && lds.length > 0 || fromCS.length >= 3 && !lds.filter(l => l.active).length, reasons,
      leaders: per.map(x => ({ id: x.l.id, name: x.l.name, via: x.via, k: x.k, label: LBL[x.k][0], tone: LBL[x.k][1], why: x.why, n: x.n, days: x.days, last: x.last, firsts: x.firsts, replace: x.replace })) };
  }
  return out;
}
/* ---------------- leaders admin ---------------- */
// v2.48.0 👮 a student made a leader: his code (or his file) + the batch, then who he is: one of the batch's leaders, or a new one
const E = (m, s = 400) => Object.assign(new Error(m), { status: s });
function custOf({ code, cust_id } = {}) { try { require('./customers').ensure(); } catch { return null; }
  if (cust_id) return one('SELECT * FROM cust WHERE id=?', Number(cust_id)) || null; const c0 = String(code || '').trim().toUpperCase().replace(/\s+/g, ''); if (!c0) return null;
  const c = one('SELECT * FROM cust WHERE UPPER(code)=?', c0); if (c) return c; const o = one('SELECT cust_id FROM cust_old WHERE UPPER(code)=? ORDER BY id DESC LIMIT 1', c0); return o ? one('SELECT * FROM cust WHERE id=?', o.cust_id) || null : null; }
function studentOf(l) { if (!l || !l.cust_id) return null; try { return one('SELECT id, code, name FROM cust WHERE id=?', l.cust_id) || null; } catch { return null; } }
const leaderOfCust = cid => one('SELECT l.id, l.name, l.batch_id, l.active, l.tg_id IS NOT NULL linked, b.code batch FROM leaders l LEFT JOIN batches b ON b.id=l.batch_id WHERE l.cust_id=? ORDER BY l.active DESC, l.id DESC LIMIT 1', cid) || null;
function studentInfo(u, q) { ensure(); const c = custOf(q); if (!c) throw E(q && q.code ? 'مفيش طالب بالكود ده' : 'اكتب كود الطالب', 404);
  const ids = L.batchIds(u); if (ids && c.batch_id && !ids.includes(c.batch_id)) throw E('الطالب ده مش في دفعاتك', 403);
  const b = c.batch_id ? one('SELECT id, code FROM batches WHERE id=?', c.batch_id) : null;
  return { id: c.id, code: c.code || null, name: c.name || null, batch_id: b ? b.id : null, batch: b ? b.code : null, leader: leaderOfCust(c.id) }; }
function linkStudent(u, { code, cust_id, batch_id, leader_id, name, module_id } = {}) {
  ensure(); const c = custOf({ code, cust_id }); if (!c) throw E(code ? 'مفيش طالب بالكود ده' : 'اكتب كود الطالب', 404);
  const bid = Number(batch_id) || c.batch_id || null; if (!bid) throw E('اختار الدفعة'); const b = one('SELECT id, code FROM batches WHERE id=?', bid); if (!b) throw E('الدفعة مش موجودة', 404);
  const ids = L.batchIds(u); if (ids && !ids.includes(bid)) throw E('مش مسموح', 403);
  if (leader_id !== 'new' && !Number(leader_id)) throw E('اختار هو مين من الليدرز، أو «ليدر جديد»');
  const n = Date.now(), before = leaderOfCust(c.id); let l, made = false, replaced = null;
  if (leader_id === 'new') {
    const nm = String(name || c.name || '').trim().slice(0, 80); if (!nm) throw E('اكتب اسمه');
    const id = Number(run("INSERT INTO leaders(batch_id,name,phone,module_id,code,active,created_at,created_by,kind,cust_id) VALUES(?,?,?,?,?,1,?,?,'leader',?)", bid, nm, c.phone || null, Number(module_id) || null, newCode(), n, u.id, c.id).lastInsertRowid);
    l = one('SELECT * FROM leaders WHERE id=?', id); made = true;
  } else {
    l = one('SELECT * FROM leaders WHERE id=?', Number(leader_id)); if (!l || l.batch_id !== bid) throw E('الليدر ده مش في الدفعة دي', 404);
    if (l.cust_id && l.cust_id !== c.id) replaced = one('SELECT id, code, name FROM cust WHERE id=?', l.cust_id) || null; // the leader was tied to another student: now he's this one
    run("UPDATE leaders SET cust_id=?, phone=COALESCE(phone, ?), kind='leader', active=1 WHERE id=?", c.id, c.phone || null, l.id); l = one('SELECT * FROM leaders WHERE id=?', l.id);
  }
  run('UPDATE leaders SET cust_id=NULL WHERE cust_id=? AND id<>?', c.id, l.id); // one student, one leader
  const was = before && before.id !== l.id ? `${before.name}${before.batch ? ' · ' + before.batch : ''}` : null;
  if (!before || before.id !== l.id) run('INSERT INTO cust_log(cust_id,what,old,new,by,via,at) VALUES(?,?,?,?,?,?,?)', c.id, 'leader', was, `${l.name} · ${b.code}`, u.id, 'dash', n);
  if (replaced) run('INSERT INTO cust_log(cust_id,what,old,new,by,via,at) VALUES(?,?,?,?,?,?,?)', replaced.id, 'leader', `${l.name} · ${b.code}`, null, u.id, 'dash', n);
  try { require('./customers').leadersReset(); } catch { /* */ }
  return { id: l.id, name: l.name, code: l.code, batch: b.code, cust_id: c.id, student: { code: c.code || null, name: c.name || null }, made, linked: !!l.tg_id, moved: before && before.id !== l.id ? before : null, replaced, bot: botOf(D.aid()).username || null };
}
function unlinkStudent(u, l) { ensure(); if (!l || !l.cust_id) return { ok: true }; const b = one('SELECT code FROM batches WHERE id=?', l.batch_id) || {};
  run('UPDATE leaders SET cust_id=NULL WHERE id=?', l.id); run('INSERT INTO cust_log(cust_id,what,old,new,by,via,at) VALUES(?,?,?,?,?,?,?)', l.cust_id, 'leader', `${l.name}${b.code ? ' · ' + b.code : ''}`, null, u.id, 'dash', Date.now());
  try { require('./customers').leadersReset(); } catch { /* */ } return { ok: true }; }
function leadersView(u, bid) {
  ensure(); const ids = L.batchIds(u), A = u.role === 'cs' ? {} : assess();
  const bs = all('SELECT b.id, b.code, b.active, un.name uni FROM batches b LEFT JOIN universities un ON un.id=b.university_id WHERE b.active=1 ORDER BY un.name, b.code').filter(b => !ids || ids.includes(b.id));
  const lds = all('SELECT * FROM leaders ORDER BY active DESC, name').filter(l => bs.some(b => b.id === l.batch_id) && (!bid || l.batch_id === Number(bid)));
  const m30 = Date.now() - 30 * L.DAY;
  return { bot: botOf(D.aid()).username || null, min: 2, batches: bs.map(b => { const n = lds.filter(l => l.batch_id === b.id && l.active && (l.kind || 'leader') === 'leader').length; let mods = []; try { require('./modules').ensure(); mods = all('SELECT id, name, status FROM modules WHERE batch_id=? ORDER BY term, ord', b.id); } catch {} const a = A[b.id]; return { ...b, leaders: n, short: n < 2, modules: mods, ...(a ? { health: { needs: a.needs, reasons: a.reasons, coverage: a.coverage, lecs: a.lecs, from_leaders: a.from_leaders, from_cs: a.from_cs, working: a.working } } : {}) }; }),
    leaders: lds.map(l => ({ id: l.id, kind: l.kind || 'leader', batch_id: l.batch_id, name: l.name, phone: l.phone, module_id: l.module_id, module: modName(l.module_id), cur_module: modName(curModule(l)), code: l.code, linked: !!l.tg_id, linked_at: l.linked_at, last_at: l.last_at, active: !!l.active, student: studentOf(l),
      files30: one('SELECT COUNT(*) n FROM lfiles WHERE leader_id=? AND received_at>?', l.id, m30).n, ...(() => { const a = (A[l.batch_id] || { leaders: [] }).leaders.find(x => x.id === l.id); return a ? { rating: { k: a.k, label: a.label, tone: a.tone, why: a.why, days: a.days, firsts: a.firsts, replace: a.replace } } : {}; })(), last_file: (one('SELECT MAX(received_at) t FROM lfiles WHERE leader_id=?', l.id) || {}).t || null })) };
}
function shortBatches() { ensure(); if (!botOf(D.aid()).token) return []; return all(`SELECT b.id, b.code, b.supervisor_id, (SELECT COUNT(*) FROM leaders l WHERE l.batch_id=b.id AND l.active=1 AND COALESCE(l.kind,'leader')='leader') n FROM batches b WHERE b.active=1`).filter(b => b.n < 2); }
function stats(u, days = 30) {
  ensure(); const ids = L.batchIds(u), c = cfg(), out = {};
  for (const f of all("SELECT * FROM lfiles WHERE status NOT IN ('draft') AND received_at>?", Date.now() - days * L.DAY)) {
    if (ids && !ids.includes(f.batch_id)) continue; const b = batchOf(f.batch_id), k = b.coordinator_id || 0, lt = lateOf(f, c);
    const o = (out[k] ||= { coordinator_id: k, name: userName(k) || '—', files: 0, sup_late: 0, doc_late: 0, sup_sum: 0, sup_n: 0, doc_sum: 0, doc_n: 0, open: 0 });
    o.files++; if (lt.sup_late) o.sup_late++; if (lt.doc_late) o.doc_late++; if (!lt.sup_open) { o.sup_sum += lt.sup_min; o.sup_n++; } if (!lt.doc_open) { o.doc_sum += lt.doc_min; o.doc_n++; } if (['new', 'sup'].includes(f.status)) o.open++;
  }
  return Object.values(out).map(o => ({ ...o, sup_avg: o.sup_n ? Math.round(o.sup_sum / o.sup_n) : null, doc_avg: o.doc_n ? Math.round(o.doc_sum / o.doc_n) : null })).sort((a, b) => b.files - a.files);
}
async function setBot(aid, token) {
  const call = (tok, m, b) => fetch(`${TGAPI()}/bot${tok}/${m}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json()).catch(() => ({ ok: false }));
  const cur = botOf(aid);
  if (!token) { if (cur.token) await call(cur.token, 'deleteWebhook'); D.core.prepare('DELETE FROM ld_bots WHERE aid=?').run(aid); return { ok: true }; }
  if (!/^\d+:[A-Za-z0-9_-]{30,}$/.test(token)) throw Object.assign(new Error('التوكن شكله غلط. انسخه زي ما هو من @BotFather'), { status: 400 });
  if (D.academies(true).some(a => a.bot_token === token) || D.core.prepare('SELECT 1 FROM fb_bots WHERE token=?').get(token) || D.core.prepare('SELECT 1 FROM ld_bots WHERE token=? AND aid<>?').get(token, aid)) throw Object.assign(new Error('البوت ده مستخدم في حاجة تانية. اعمل بوت جديد للليدرز'), { status: 400 });
  const me = await call(token, 'getMe'); if (!me.ok) throw Object.assign(new Error('التوكن مش شغال'), { status: 400 });
  const base = (process.env.PUBLIC_URL || '').replace(/\/$/, ''); if (!base) throw Object.assign(new Error('PUBLIC_URL مش متظبط في .env على السيرفر'), { status: 400 });
  const secret = crypto.randomBytes(24).toString('hex');
  const wh = await call(token, 'setWebhook', { url: `${base}/tg/ld/${aid}/${secret}`, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
  if (!wh.ok) throw Object.assign(new Error('تليجرام رفض ربط البوت'), { status: 400 });
  D.core.prepare('INSERT INTO ld_bots(aid,token,username,secret) VALUES(?,?,?,?) ON CONFLICT(aid) DO UPDATE SET token=excluded.token, username=excluded.username, secret=excluded.secret').run(aid, token, me.result.username, secret);
  return { ok: true, username: me.result.username };
}
// Claude report lines
function reportText(r0, r1) {
  try { ensure(); const fsx = all("SELECT * FROM lfiles WHERE status<>'draft' AND received_at>=? AND received_at<?", r0, r1); if (!fsx.length && !all('SELECT 1 FROM leaders LIMIT 1').length) return '';
    const c = cfg(), out = [`[ملفات الليدرز] المفروض تتبعت للمشرف خلال ${c.sla_sup} دقيقة وللدكتور خلال ${c.sla_doc} دقيقة (وقت الشغل). الدفعة | الملفات | اتبعتت للمشرف متأخر | للدكتور متأخر | مستنية | متوسط دقايق للدكتور | ماسك الدفعة | عدد الليدرز`];
    const by = {}; for (const f of fsx) (by[f.batch_id] ||= []).push(f);
    for (const [bid, arr] of Object.entries(by)) { const b = batchOf(Number(bid)), lts = arr.map(f => lateOf(f, c)), dn = lts.filter(x => !x.doc_open);
      out.push(`${b.code} | ${arr.length} | ${lts.filter(x => x.sup_late).length} | ${lts.filter(x => x.doc_late).length} | ${arr.filter(f => ['new', 'sup'].includes(f.status)).length} | ${dn.length ? Math.round(dn.reduce((s, x) => s + x.doc_min, 0) / dn.length) : '—'} | ${userName(b.coordinator_id) || '—'} | ${one('SELECT COUNT(*) n FROM leaders WHERE batch_id=? AND active=1', Number(bid)).n}`); }
    const sh = shortBatches(); if (sh.length) out.push('دفعات فيها عجز ليدرز (أقل من 2): ' + sh.map(b => b.code).join('، '));
    const A = assess(); out.push('[تقييم الليدرز آخر 30 يوم، كل ليدر مقارنة بزمايله في نفس الدفعة] الدفعة | الليدر | التقييم | ملفات | أيام بعت فيها | أول واحد يبعت | آخر ملف | ملاحظات | يتبدل؟');
    for (const a of Object.values(A)) { if (!a.leaders.length && !a.from_cs) continue;
      out.push(`دفعة ${a.code}: محاضرات اتبعتت للدكاترة ${a.lecs} · من الليدرز ${a.from_leaders} · من خدمة العملاء/الطلبة ${a.from_cs} · من الليدرز عن طريق الفريق ${a.via_staff || 0} · تغطية الليدرز ${a.coverage == null ? '—' : Math.round(a.coverage * 100) + '%'} · شغالين فعلًا ${a.working}${a.needs ? ` · ⚠️ محتاجة ليدرز: ${a.reasons.join('؛ ')}` : ''}`);
      for (const x of a.leaders) out.push(`${a.code} | ${x.name} | ${x.label} | ${x.n} | ${x.days} | ${x.firsts} | ${x.last ? L.dayStr(x.last) : '—'} | ${x.why.join('، ')} | ${x.replace ? 'مرشح يتبدل' : 'يكمل'}`); }
    const fb = all("SELECT m.text, l.name FROM leader_msgs m JOIN leaders l ON l.id=m.leader_id WHERE m.kind='fb' AND m.at>=? AND m.at<? ORDER BY m.id DESC LIMIT 15", r0, r1); if (fb.length) out.push('فيدباك الليدرز: ' + fb.map(x => `${x.name}: ${String(x.text || '').slice(0, 160).replace(/\n/g, ' / ')}`).join(' | '));
    return out.join('\n'); } catch (e) { return ''; }
}
module.exports = { boxesOf, notifyTeam, teamBtns, studentInfo, linkStudent, unlinkStudent, studentOf, leaderOfCust, custOf, goTeam, bestSame, lifeOf, csFind, isDone, isJunkTitle, dupInfo, twinsOf, archiveTick, archiveRedo, archCaption, cmpOf, cmpColor, CMP_SRC, meanRun, meanTick, meanNote, meanOf, MEAN_TH, sameMatches, parallelModules, sameAs, manualAlert, prevStatus, tellSender, readNote, senderStatus, saveNote, STAFF_ROLES, staffOf, srcLabel, curModule, linkOf, assess, LBL, TYPES, ST, NOTE_KINDS, ensure, cfg, normText, tokens, similarity, rank, botOf, onUpdate, onTeamCb, act, canAct, list, row, search, similar, aiSearch, aiCompare, onLecture, tick, leadersView, shortBatches, stats, setBot, fileBuf, storeBuf, newCode, notifyNew, lateOf, reportText, say, menuKb };
