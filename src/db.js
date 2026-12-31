'use strict';
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const { AsyncLocalStorage } = require('node:async_hooks');
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'vitalmedx.db'); // academy #1 keeps the original file

const DEFAULTS = {
  notes_on: process.env.VMX_NOTES === '1' ? '1' : '0', notes_self: '0', // v2.46.10 the notes replaced the questions file · v2.52 back to the questions file; the notes are the doctor's choice (a button)
  cmp_review_by: 'both', // v2.46.7 the compare decisions go to the follower and the supervisor (either decides)
  deadline_hours: '24', remind_hours: '6', upload_minutes: '30', coord_reply_minutes: '60', cs_reply_minutes: '30',
  exam_alert_days: '10', report_time: '23:00', backup_time: '03:00', repeat_ratio: '0.5', brand: 'VitalMedX',
  // alerts: comma-separated lists the admin edits from Settings → التنبيهات
  doctor_reply_alert_hours: '3', remind_before_hours: '', upload_alert_minutes: '30,60', send_alert_minutes: '60', return_alert_minutes: '60,120', deliver_alert_minutes: '30,60', due_alert_minutes: '30', sup_grace_minutes: '30',
};

// ---------- core: academies + platform owners ----------
const core = new DatabaseSync(path.join(DATA_DIR, 'core.db'));
core.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
core.exec(`CREATE TABLE IF NOT EXISTS academies(id INTEGER PRIMARY KEY, name TEXT NOT NULL, file TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS owners(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, pass TEXT NOT NULL, tg_id TEXT, active INTEGER NOT NULL DEFAULT 1, bot_aid INTEGER, created_at INTEGER NOT NULL);`);
core.prepare("UPDATE academies SET name='VitalMedX' WHERE id=1 AND name='MedX ACADEMY'").run(); // old default name
for (const c of ['bot_token', 'bot_username', 'bot_secret']) { try { core.exec(`ALTER TABLE academies ADD COLUMN ${c} TEXT`); } catch {} }
if (!core.prepare('SELECT 1 FROM academies').get())
  core.prepare('INSERT INTO academies(id,name,file,created_at) VALUES(1,?,?,?)').run('VitalMedX', path.relative(DATA_DIR, DB_PATH).startsWith('..') ? DB_PATH : path.relative(DATA_DIR, DB_PATH), Date.now());

function migrate(db) {

db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, pass TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','supervisor','coordinator','cs','doctor')),
  active INTEGER NOT NULL DEFAULT 1, salary REAL NOT NULL DEFAULT 0, tg_id TEXT, phone TEXT,
  link_code TEXT UNIQUE, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS doctors(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  price_theory REAL NOT NULL DEFAULT 0, price_practical REAL NOT NULL DEFAULT 0, price_revision REAL NOT NULL DEFAULT 0,
  capacity INTEGER NOT NULL DEFAULT 3, adj INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS universities(id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS batches(
  id INTEGER PRIMARY KEY, university_id INTEGER NOT NULL REFERENCES universities(id),
  year TEXT NOT NULL, code TEXT UNIQUE NOT NULL,
  supervisor_id INTEGER REFERENCES users(id), coordinator_id INTEGER REFERENCES users(id),
  expected_subs INTEGER NOT NULL DEFAULT 0, exam_date TEXT, exam_note TEXT, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS lectures(
  id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL REFERENCES batches(id), doctor_id INTEGER NOT NULL REFERENCES users(id),
  coordinator_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK(type IN ('theory','practical','revision','repeat')), name TEXT NOT NULL, price REAL NOT NULL,
  sent_at INTEGER NOT NULL, lec_file TEXT, src_q_file TEXT,
  video_file TEXT, video_at INTEGER, q_file TEXT, q_at INTEGER, video_ok_at INTEGER, q_ok_at INTEGER,
  r_video INTEGER, r_q INTEGER, r_instr INTEGER, r_comm INTEGER, uploaded_at INTEGER,
  reminded INTEGER NOT NULL DEFAULT 0, overdue_notified INTEGER NOT NULL DEFAULT 0, settlement_id INTEGER);
CREATE INDEX IF NOT EXISTS lec_doc ON lectures(doctor_id); CREATE INDEX IF NOT EXISTS lec_batch ON lectures(batch_id);
CREATE TABLE IF NOT EXISTS price_log(id INTEGER PRIMARY KEY, lecture_id INTEGER, old REAL, new REAL, by INTEGER, at INTEGER);
CREATE TABLE IF NOT EXISTS tickets(
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('question','problem')), batch_id INTEGER NOT NULL REFERENCES batches(id),
  lecture_id INTEGER REFERENCES lectures(id), doctor_id INTEGER REFERENCES users(id), body TEXT NOT NULL, student TEXT,
  created_by INTEGER NOT NULL, created_at INTEGER NOT NULL, sent_doctor_at INTEGER, tg_msg_id INTEGER,
  reply TEXT, reply_at INTEGER, returned_at INTEGER, returned_by INTEGER, delivered_at INTEGER, delivered_by INTEGER,
  resolution TEXT, closed_at INTEGER);
CREATE TABLE IF NOT EXISTS checklist(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, period TEXT NOT NULL, item TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0, note TEXT, done_at INTEGER, UNIQUE(user_id, period, item));
CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, day TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(user_id, day));
CREATE TABLE IF NOT EXISTS subs(id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL, by INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS penalties(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, reason TEXT NOT NULL, kind TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'proposed', proposed_by INTEGER, decided_by INTEGER, created_at INTEGER NOT NULL, decided_at INTEGER,
  objection TEXT, reply TEXT, settlement_id INTEGER);
CREATE TABLE IF NOT EXISTS bonuses(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, amount REAL NOT NULL, note TEXT, by INTEGER, created_at INTEGER NOT NULL, settlement_id INTEGER);
CREATE TABLE IF NOT EXISTS extra_pay(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, amount REAL NOT NULL, note TEXT, by INTEGER, created_at INTEGER NOT NULL, settlement_id INTEGER);
CREATE TABLE IF NOT EXISTS settlements(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, kind TEXT NOT NULL, period TEXT NOT NULL,
  gross REAL NOT NULL, bonus REAL NOT NULL, deductions REAL NOT NULL, net REAL NOT NULL, detail TEXT, paid_at INTEGER, by INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS shift_notes(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bot_pending(id INTEGER PRIMARY KEY, tg_id TEXT NOT NULL, kind TEXT NOT NULL, file_id TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT NOT NULL, detail TEXT, at INTEGER NOT NULL);
`);

if (!db.prepare("SELECT 1 FROM pragma_table_info('lectures') WHERE name='no_q'").get()) db.exec('ALTER TABLE lectures ADD COLUMN no_q INTEGER NOT NULL DEFAULT 0');
for (const [c, d] of [['priority', 'INTEGER NOT NULL DEFAULT 1'], ['queue_pos', 'INTEGER'], ['excused', 'INTEGER NOT NULL DEFAULT 0'], ['excuse_note', 'TEXT'], ['deferred', 'INTEGER NOT NULL DEFAULT 0']]) if (!db.prepare("SELECT 1 FROM pragma_table_info('lectures') WHERE name=?").get(c)) db.exec(`ALTER TABLE lectures ADD COLUMN ${c} ${d}`);
for (const [c, d] of [['att_path', 'TEXT'], ['att_name', 'TEXT'], ['att_mime', 'TEXT'], ['att_file_id', 'TEXT'], ['att_msg_id', 'INTEGER'], ['reply_file_id', 'TEXT'], ['reply_kind', 'TEXT']]) if (!db.prepare("SELECT 1 FROM pragma_table_info('tickets') WHERE name=?").get(c)) db.exec(`ALTER TABLE tickets ADD COLUMN ${c} ${d}`);
for (const [c, d] of [['tg_username', 'TEXT'], ['whatsapp', 'TEXT']]) if (!db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name=?").get(c)) db.exec(`ALTER TABLE users ADD COLUMN ${c} ${d}`);
db.exec('CREATE TABLE IF NOT EXISTS transfer_msgs(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, note TEXT, file_path TEXT, file_name TEXT, mime TEXT, by INTEGER, delivered INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)');
db.exec(`CREATE TABLE IF NOT EXISTS payout_methods(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('vodafone','instapay','bank')), name TEXT, number TEXT, bank TEXT, iban TEXT, account TEXT, created_at INTEGER NOT NULL)`);
db.exec(`CREATE TABLE IF NOT EXISTS bot_drafts(id INTEGER PRIMARY KEY, tg_id TEXT NOT NULL, kind TEXT, body TEXT, file_id TEXT, file_kind TEXT, batch_id INTEGER, created_at INTEGER NOT NULL)`);
if (!db.prepare("SELECT 1 FROM pragma_table_info('tickets') WHERE name='att_kind'").get()) db.exec('ALTER TABLE tickets ADD COLUMN att_kind TEXT');
const addCol = (t, c, d) => { if (db.prepare(`SELECT 1 FROM pragma_table_info('${t}') WHERE name=?`).get(c)) return false; db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${d}`); return true; };
for (const [c, d] of [['lecture_id', 'INTEGER'], ['await_student', 'INTEGER NOT NULL DEFAULT 0']]) addCol('bot_drafts', c, d);
for (const [c, d] of [['needs_confirm', 'INTEGER NOT NULL DEFAULT 0'], ['confirmed_at', 'INTEGER'], ['problem', 'TEXT'], ['problem_at', 'INTEGER'], ['problem_msg_id', 'INTEGER'], ['problem_wait', 'INTEGER'], ['reminded', 'INTEGER NOT NULL DEFAULT 0'], ['settlement_id', 'INTEGER']]) addCol('transfer_msgs', c, d);
if (addCol('lectures', 'late_alerted', 'INTEGER NOT NULL DEFAULT 0')) db.exec('UPDATE lectures SET late_alerted=overdue_notified'); // don't re-alert old lates after upgrade
addCol('audit', 'as_admin', 'INTEGER');
for (const t of ['universities', 'users']) addCol(t, 'test', 'INTEGER NOT NULL DEFAULT 0'); // v2.46.23 «🧪 تجريبية»: works like the rest, counted nowhere
addCol('lectures', 'doc_note', 'TEXT'); // v2.46.24 a note to the doctor (the review request: «راجع محاضرات 1، 2، 3»)
db.exec('CREATE TABLE IF NOT EXISTS lecture_files(id INTEGER PRIMARY KEY, lecture_id INTEGER NOT NULL, n INTEGER NOT NULL, path TEXT, name TEXT, mime TEXT, file_id TEXT)'); // v2.46.24 the other files of a review request (one lecture, one price)
addCol('batches', 'rev_mode', 'TEXT'); // v2.46.24 the revisions of a batch: auto (every 3 lectures) / manual (the follower sends them) / none (exempted). Empty = manual (the batches from before)
db.exec('CREATE INDEX IF NOT EXISTS audit_at ON audit(at)');
// v1.7: lecture kind, ticket priority/deadline, who-did-it, alerts log, password reset
for (const [c, d] of [['kind', "TEXT NOT NULL DEFAULT 'new'"], ['ok_by', 'INTEGER'], ['uploaded_by', 'INTEGER']]) if (addCol('lectures', c, d) && c === 'kind') db.exec("UPDATE lectures SET kind='repeat', type='theory' WHERE type='repeat'");
for (const [c, d] of [['priority', 'INTEGER NOT NULL DEFAULT 1'], ['due_at', 'INTEGER'], ['sent_by', 'INTEGER'], ['closed_by', 'INTEGER'], ['direct', 'INTEGER NOT NULL DEFAULT 0'], ['reply_path', 'TEXT'], ['reply_mime', 'TEXT'], ['reply_name', 'TEXT']]) addCol('tickets', c, d);
for (const [c, d] of [['doctor_id', 'INTEGER'], ['student', 'TEXT'], ['priority', 'INTEGER'], ['stage', 'TEXT'], ['route', 'TEXT']]) addCol('bot_drafts', c, d);
// v1.8: revision covers, coordinator self-replies, chats, multi exams, bot flows, single CS
addCol('lectures', 'covers', 'TEXT');
for (const [c, d] of [['replied_by', 'INTEGER'], ['cr_msg_id', 'INTEGER']]) addCol('tickets', c, d);
db.exec('CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, from_id INTEGER NOT NULL, to_id INTEGER NOT NULL, body TEXT, file_id TEXT, file_kind TEXT, path TEXT, mime TEXT, name TEXT, tg_msg_id INTEGER, read_at INTEGER, created_at INTEGER NOT NULL)');
db.exec('CREATE INDEX IF NOT EXISTS msg_pair ON messages(from_id, to_id, created_at)');
db.exec('CREATE TABLE IF NOT EXISTS bot_flows(tg_id TEXT PRIMARY KEY, kind TEXT NOT NULL, step TEXT, data TEXT, prompt_id INTEGER, at INTEGER NOT NULL)');
for (const [c, d] of [['ptext', 'TEXT'], ['pmarkup', 'TEXT']]) if (!db.prepare("SELECT 1 FROM pragma_table_info('bot_flows') WHERE name=?").get(c)) db.exec(`ALTER TABLE bot_flows ADD COLUMN ${c} ${d}`); // v2.46.11 the step's question, to show it again on «⬅️ رجوع»
db.exec('CREATE TABLE IF NOT EXISTS bot_flow_hist(id INTEGER PRIMARY KEY, tg_id TEXT NOT NULL, kind TEXT, step TEXT, data TEXT, ptext TEXT, pmarkup TEXT, at INTEGER)');
if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='exams'").get()) {
  db.exec('CREATE TABLE exams(id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL, date TEXT NOT NULL, name TEXT, created_by INTEGER, created_at INTEGER NOT NULL)');
  for (const b of db.prepare('SELECT id, exam_date, exam_note FROM batches WHERE exam_date IS NOT NULL').all()) db.prepare('INSERT INTO exams(batch_id,date,name,created_at) VALUES(?,?,?,?)').run(b.id, b.exam_date, b.exam_note, Date.now());
}
if (!db.prepare("SELECT 1 FROM settings WHERE key='single_cs_v18'").get()) { // one customer-service account from now on (history kept)
  db.prepare("UPDATE users SET active=0 WHERE role='cs' AND email='cs2@vitalmedx.app'").run();
  db.prepare("INSERT INTO settings(key,value) VALUES('single_cs_v18','1')").run();
}
// v1.9: complaints to the supervisor, meeting score, manual score adjustments
addCol('tickets', 'to_sup', 'INTEGER NOT NULL DEFAULT 0'); addCol('bot_drafts', 'to_sup', 'INTEGER');
db.exec('CREATE TABLE IF NOT EXISTS score_extra(user_id INTEGER NOT NULL, month TEXT NOT NULL, meet_pct REAL, adj REAL, reason TEXT, by INTEGER, at INTEGER, PRIMARY KEY(user_id, month))');
// v1.8.1: a question in several messages
db.exec('CREATE TABLE IF NOT EXISTS ticket_parts(id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL, body TEXT, file_id TEXT, file_kind TEXT, path TEXT, mime TEXT, name TEXT, by INTEGER, tg_msg_id INTEGER, created_at INTEGER NOT NULL)');
db.exec('CREATE INDEX IF NOT EXISTS tp_ticket ON ticket_parts(ticket_id)');
addCol('ticket_parts', 'sub', 'INTEGER'); // v2.46.24 «➕ رد فرعي» (the question stays open)
addCol('bot_drafts', 'extra', 'TEXT'); addCol('tickets', 'cs_msg_id', 'INTEGER');
db.exec('CREATE TABLE IF NOT EXISTS reset_codes(user_id INTEGER PRIMARY KEY, code TEXT NOT NULL, exp INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, sent_at INTEGER NOT NULL)');
if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='alert_log'").get()) {
  db.exec('CREATE TABLE alert_log(key TEXT PRIMARY KEY, at INTEGER NOT NULL)');
  // lectures already alerted as late before the upgrade: mark today's daily alert as sent (no burst on upgrade)
  const dl = Number((db.prepare("SELECT value FROM settings WHERE key='deadline_hours'").get() || {}).value || 24) * 3600e3, n = Date.now();
  for (const l of db.prepare('SELECT id, sent_at FROM lectures WHERE late_alerted=1 AND (video_at IS NULL OR q_at IS NULL)').all()) {
    const day = Math.floor((n - l.sent_at - dl) / 864e5) + 1; for (let d = 1; d <= day; d++) db.prepare('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)').run(`late:${l.id}:${d}`, n);
  }
}
db.exec('CREATE TABLE IF NOT EXISTS doctor_notes(id INTEGER PRIMARY KEY, doctor_id INTEGER NOT NULL, by INTEGER NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL)');
db.exec('CREATE TABLE IF NOT EXISTS rank_overrides(month TEXT NOT NULL, role TEXT NOT NULL, user_id INTEGER NOT NULL, position INTEGER NOT NULL, by INTEGER, at INTEGER, PRIMARY KEY(month, role, user_id))');

for (const [k, v] of Object.entries(DEFAULTS)) db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)').run(k, v);
// v1.10 automatic doctor deductions: only for work that starts after this upgrade
for (const [c, d] of [['auto_key', 'TEXT'], ['lecture_id', 'INTEGER'], ['ticket_id', 'INTEGER'], ['pct', 'REAL']]) addCol('penalties', c, d);
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS pen_auto ON penalties(auto_key) WHERE auto_key IS NOT NULL');
db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES('auto_pen_since',?)").run(String(Date.now()));
db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES('auto_pen',?)").run(JSON.stringify({ video: [], qfile: [], answer: [] }));
if (!(db.prepare("SELECT value FROM settings WHERE key='remind_before_hours'").get() || {}).value) db.prepare("UPDATE settings SET value=? WHERE key='remind_before_hours'").run(String((db.prepare("SELECT value FROM settings WHERE key='remind_hours'").get() || {}).value || '6') + ',1');

addCol('users', 'owner_id', 'INTEGER');
db.exec(`CREATE TABLE IF NOT EXISTS subjects(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS doctor_subjects(doctor_id INTEGER NOT NULL, subject_id INTEGER NOT NULL, level TEXT NOT NULL DEFAULT 'good', status TEXT NOT NULL DEFAULT 'pending', rank INTEGER, created_at INTEGER NOT NULL, decided_by INTEGER, decided_at INTEGER, PRIMARY KEY(doctor_id, subject_id));
CREATE TABLE IF NOT EXISTS leave_requests(id INTEGER PRIMARY KEY, doctor_id INTEGER NOT NULL, kind TEXT NOT NULL, from_day TEXT NOT NULL, to_day TEXT NOT NULL, cap INTEGER, reason TEXT, status TEXT NOT NULL DEFAULT 'pending', note TEXT, orig TEXT, decided_by INTEGER, decided_at INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS leave_msgs(req_id INTEGER NOT NULL, chat TEXT NOT NULL, msg_id INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS lecture_msgs(lecture_id INTEGER NOT NULL, chat TEXT NOT NULL, msg_id INTEGER NOT NULL);`);
// v2.25 doctor_subjects: level = what the doctor says about himself; staff_level = the team's own rating (never shown to the doctor)
for (const [c, d] of [['staff_level', 'TEXT'], ['by_staff', 'INTEGER NOT NULL DEFAULT 0']]) if (!db.prepare("SELECT 1 FROM pragma_table_info('doctor_subjects') WHERE name=?").get(c)) db.exec(`ALTER TABLE doctor_subjects ADD COLUMN ${c} ${d}`);
addCol('lectures', 'created_by', 'INTEGER'); addCol('bot_drafts', 'hold', 'TEXT');
// v2.12 open threads
db.exec(`CREATE TABLE IF NOT EXISTS thread_seen(user_id INTEGER NOT NULL, key TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(user_id, key));
CREATE TABLE IF NOT EXISTS thread_kb(tg_id TEXT PRIMARY KEY, map TEXT, sig TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS chat_state(a INTEGER NOT NULL, b INTEGER NOT NULL, closed_at INTEGER, closed_by INTEGER, PRIMARY KEY(a, b));`);
addCol('tickets', 'cs_reminded_at', 'INTEGER'); addCol('tickets', 'auto_closed', 'INTEGER NOT NULL DEFAULT 0'); addCol('tickets', 'reopen_count', 'INTEGER NOT NULL DEFAULT 0'); if (addCol('tickets', 'cs_notified_at', 'INTEGER')) db.exec("UPDATE tickets SET cs_notified_at=returned_at WHERE returned_at IS NOT NULL AND (delivered_at IS NOT NULL OR closed_at IS NOT NULL)"); addCol('tickets', 'cs_notify_err', 'TEXT'); if (addCol('lectures', 'up_dash', 'INTEGER')) db.exec('UPDATE lectures SET up_dash=1 WHERE uploaded_at IS NOT NULL'); if (addCol('lectures', 'up_chan', 'INTEGER')) db.exec('UPDATE lectures SET up_chan=1 WHERE uploaded_at IS NOT NULL');
db.exec('CREATE TABLE IF NOT EXISTS sup_checks(user_id INTEGER NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, note TEXT, at INTEGER, PRIMARY KEY(user_id, day, kind))');
db.exec('CREATE TABLE IF NOT EXISTS score_items(user_id INTEGER NOT NULL, month TEXT NOT NULL, item TEXT NOT NULL, delta REAL NOT NULL, reason TEXT, by INTEGER, at INTEGER, PRIMARY KEY(user_id, month, item))');
if (!db.prepare("SELECT 1 FROM settings WHERE key='pb_points_v1'").get()) { for (const [k, v] of [['pb_base', '60'], ['pb_step', '1'], ['pb_amount', '100'], ['pb_points_v1', '1']]) db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v); }
for (const [c, d] of [['fr_sent_at', 'INTEGER'], ['fr_at', 'INTEGER'], ['fr_by', 'INTEGER'], ['fr_note', 'TEXT'], ['fr_ok', 'INTEGER']]) addCol('lectures', c, d); addCol('lectures', 'self_rev', 'INTEGER NOT NULL DEFAULT 0'); addCol('tickets', 'coord_msg_id', 'INTEGER'); addCol('lectures', 'lec_path', 'TEXT'); addCol('lectures', 'lec_name', 'TEXT'); addCol('lectures', 'lec_mime', 'TEXT');
// v2.8 meetings
db.exec(`CREATE TABLE IF NOT EXISTS meetings(id INTEGER PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER, dow INTEGER, dom INTEGER, hm TEXT NOT NULL, roles TEXT, users TEXT, created_by INTEGER, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS meeting_occ(id INTEGER PRIMARY KEY, meeting_id INTEGER NOT NULL, start_at INTEGER NOT NULL, link TEXT, link_at INTEGER, sent TEXT NOT NULL DEFAULT '', cancelled INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, UNIQUE(meeting_id, start_at));
CREATE TABLE IF NOT EXISTS meeting_att(occ_id INTEGER NOT NULL, user_id INTEGER NOT NULL, opened_at INTEGER, joined_at INTEGER, PRIMARY KEY(occ_id, user_id));`);
for (const [c, d] of [['suspended', 'INTEGER NOT NULL DEFAULT 0'], ['suspend_reason', 'TEXT'], ['suspended_at', 'INTEGER'], ['suspended_by', 'INTEGER']]) addCol('doctors', c, d);
for (const [c, d] of [['qa', 'TEXT'], ['qa_by', 'INTEGER'], ['qa_at', 'INTEGER'], ['subject_id', 'INTEGER'], ['forced', 'TEXT']]) addCol('lectures', c, d);
// v2.41 pause a question while waiting for the student; files kept on the server on arrival; doctor confirmed at the start of a cycle
for (const [c, d] of [['paused_at', 'INTEGER'], ['paused_by', 'INTEGER'], ['pause_total', 'INTEGER NOT NULL DEFAULT 0'], ['pause_reminded_at', 'INTEGER'], ['qrem_at', 'INTEGER']]) addCol('tickets', c, d);
db.exec(`CREATE TABLE IF NOT EXISTS task_defs(id INTEGER PRIMARY KEY, role TEXT NOT NULL, title TEXT NOT NULL, freq TEXT NOT NULL DEFAULT 'daily', per_batch INTEGER NOT NULL DEFAULT 0, required INTEGER NOT NULL DEFAULT 1, need_note INTEGER NOT NULL DEFAULT 0, ord INTEGER NOT NULL DEFAULT 0, user_id INTEGER, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER);
  CREATE TABLE IF NOT EXISTS task_done(id INTEGER PRIMARY KEY, def_id INTEGER NOT NULL, user_id INTEGER NOT NULL, batch_id INTEGER, day TEXT NOT NULL, note TEXT, at INTEGER NOT NULL, UNIQUE(def_id, user_id, batch_id, day));`);
// v2.42 parts of a lecture, the doctor's own status, the reason of a price, price requests from doctors, same-video check
for (const [c, d] of [['parts', 'INTEGER'], ['prep_state', 'TEXT'], ['prep_at', 'INTEGER'], ['video_uid', 'TEXT'], ['price_reason', 'TEXT'], ['quick_alert', 'INTEGER']]) addCol('lectures', c, d);
addCol('price_log', 'reason', 'TEXT'); addCol('bot_pending', 'uid', 'TEXT');
// v2.46.10 the doctor's second file is the NOTES (no more questions file from doctors): who exempted a lecture, a doctor exempted, a doctor allowed / not allowed to say «مفيش نوتس»
for (const [c, d] of [['no_notes_by', 'INTEGER'], ['no_notes_at', 'INTEGER'], ['no_notes_why', 'TEXT']]) addCol('lectures', c, d);
for (const [c, d] of [['notes_exempt', 'INTEGER NOT NULL DEFAULT 0'], ['notes_self', 'INTEGER']]) addCol('users', c, d);
if (!db.prepare("SELECT 1 FROM settings WHERE key='notes_from'").get()) { const T = Date.now(); db.prepare("INSERT INTO settings(key,value) VALUES('notes_from',?)").run(String(T));
  try { db.prepare("UPDATE lectures SET no_q=1, q_at=COALESCE(q_at,sent_at), q_ok_at=COALESCE(q_ok_at,?), no_notes_why='قبل النوتس (الأسئلة اتلغت من على الدكاترة)' WHERE no_q=0 AND q_at IS NULL AND settlement_id IS NULL").run(T); } catch (e) { console.error('notes from', e.message); } } // the open lectures sent before: nothing more is asked
db.exec(`CREATE TABLE IF NOT EXISTS lecture_parts(id INTEGER PRIMARY KEY, lecture_id INTEGER NOT NULL, n INTEGER NOT NULL, file_id TEXT NOT NULL, uid TEXT, at INTEGER NOT NULL, UNIQUE(lecture_id, n));
  CREATE TABLE IF NOT EXISTS price_req(id INTEGER PRIMARY KEY, lecture_id INTEGER NOT NULL, doctor_id INTEGER NOT NULL, price REAL NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', decided_by INTEGER, decided_at INTEGER, final_price REAL, final_reason TEXT, at INTEGER NOT NULL);`);
for (const r of db.prepare("SELECT id FROM users WHERE link_code LIKE 'OW-%'").all()) db.prepare('UPDATE users SET link_code=? WHERE id=?').run(vmCode(), r.id); // owners link to the bot like everyone
addCol('subjects', 'merged_into', 'INTEGER'); // v2.47 two names for the same subject (Genetics / Genitics) merged into one: the old name points to the one kept
addCol('batches', 'batch_no', 'TEXT'); // v2.47 the batch's number in the public channels (KF226, UQ47…): the start of every student's code
// v2.46.12 faster pages: indexes on what every page filters by (made once, cheap)
for (const x of ['lec_sent ON lectures(sent_at)', 'lec_bsent ON lectures(batch_id, sent_at)', 'tk_st ON tickets(status, batch_id)', 'tk_batch ON tickets(batch_id, created_at)', 'lf_recv ON lfiles(received_at)', 'audit_user ON audit(user_id, at)', 'pl_lec ON price_log(lecture_id)']) { try { db.exec('CREATE INDEX IF NOT EXISTS ' + x); } catch { /* the table is made later */ } }
// v2.52 the doctor's second file is the questions file again: a lecture whose file came with the questions under it (the guide made them) needs none;
//   «تنظيف بس» and a lecture sent by hand → the doctor sends the questions file unless the sender pressed «إعفاء». The notes are optional (the doctor's button).
for (const [c, d] of [['notes_want', 'INTEGER'], ['notes_files', 'TEXT'], ['notes_at', 'INTEGER'], ['notes_sent', 'INTEGER']]) addCol('lectures', c, d);
addCol('bot_pending', 'mime', 'TEXT');
if (!db.prepare("SELECT 1 FROM settings WHERE key='v252_notes'").get()) { const T = Date.now(); let n = 0;
  try { db.prepare("INSERT INTO settings(key,value) VALUES('notes_on','0') ON CONFLICT(key) DO UPDATE SET value='0'").run();
    // open lectures still waiting for «النوتس» whose file has the guide's questions under it: nothing more is asked (the questions are there)
    const hasG = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='guides'").get();
    if (hasG) for (const l of db.prepare("SELECT l.id, g.json FROM lectures l JOIN guides g ON g.id=l.guide_id WHERE l.no_q=0 AND l.q_at IS NULL AND l.settlement_id IS NULL AND l.uploaded_at IS NULL").all()) {
      let q = 0; try { q = (JSON.parse(l.json || '{}').mcqs || []).length; } catch { /* */ }
      if (q) { db.prepare("UPDATE lectures SET no_q=1, q_at=sent_at, q_ok_at=?, no_notes_why='أسئلتها في الدليل تحت السلايدات (v2.52)' WHERE id=?").run(T, l.id); n++; } }
  } catch (e) { console.error('v252 notes', e.message); }
  db.prepare("INSERT INTO settings(key,value) VALUES('v252_notes',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(String(n)); }
}
const vmCode = () => 'VM-' + Array.from(require('node:crypto').randomBytes(5), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');

// ---------- per-academy databases, picked by the async context ----------
const als = new AsyncLocalStorage();
const handles = new Map();
const academy = id => core.prepare('SELECT * FROM academies WHERE id=?').get(Number(id));
const academies = (all = false) => core.prepare(`SELECT * FROM academies ${all ? '' : 'WHERE active=1'} ORDER BY id`).all();
function open(aid) {
  aid = Number(aid); if (handles.has(aid)) return handles.get(aid);
  const a = academy(aid); if (!a) throw new Error('academy not found: ' + aid);
  const db = new DatabaseSync(path.isAbsolute(a.file) ? a.file : path.join(DATA_DIR, a.file));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  migrate(db); handles.set(aid, db);
  if (aid === 1 && !core.prepare('SELECT 1 FROM owners').get()) promoteAdmins(db);
  return db;
}
// first run after the upgrade: the existing admins become platform owners (they keep their login)
function promoteAdmins(db) {
  for (const u of db.prepare("SELECT * FROM users WHERE role='admin' AND active=1 AND owner_id IS NULL").all()) {
    const r = core.prepare('INSERT OR IGNORE INTO owners(name,email,pass,tg_id,bot_aid,created_at) VALUES(?,?,?,?,1,?)').run(u.name, u.email, u.pass, u.tg_id, Date.now());
    const o = core.prepare('SELECT id FROM owners WHERE email=?').get(u.email); if (o) db.prepare('UPDATE users SET owner_id=? WHERE id=?').run(o.id, u.id);
  }
}
const promoteIfNeeded = () => { if (!core.prepare('SELECT 1 FROM owners').get()) promoteAdmins(open(1)); };
const ctx = () => als.getStore();
const aid = () => { const s = ctx(); if (!s || !s.aid) throw new Error('no academy context'); return s.aid; };
const cur = () => open(aid());
const withAcademy = (id, fn) => als.run({ aid: Number(id) }, fn);
const enterAcademy = id => als.enterWith({ aid: Number(id) });
function createAcademy(name) {
  const r = core.prepare('INSERT INTO academies(name,file,created_at) VALUES(?,?,?)').run(name, 'pending', Date.now()), id = Number(r.lastInsertRowid);
  core.prepare('UPDATE academies SET file=? WHERE id=?').run(`academy-${id}.db`, id); open(id); return id;
}

const one = (sql, ...a) => cur().prepare(sql).get(...a);
const all = (sql, ...a) => cur().prepare(sql).all(...a);
const run = (sql, ...a) => cur().prepare(sql).run(...a);
const setting = k => (k === 'brand' ? (academy(aid()) || {}).name : (one('SELECT value FROM settings WHERE key=?', k) || {}).value ?? DEFAULTS[k]);
const num = k => Number(setting(k));
const audit = (user_id, action, detail, asAdmin) => run('INSERT INTO audit(user_id,action,detail,at,as_admin) VALUES(?,?,?,?,?)', user_id ?? null, action, detail ? JSON.stringify(detail) : null, Date.now(), asAdmin ?? null);
function tx(fn) { const db = cur(); db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }

// owners: one login for the whole platform; inside each academy they act through an admin row tied to owner_id
const owner = id => core.prepare('SELECT * FROM owners WHERE id=?').get(Number(id));
function ensureOwner(ownerId) {
  const o = owner(ownerId); if (!o || !o.active) return null;
  let u = one('SELECT * FROM users WHERE owner_id=?', o.id);
  if (!u) {
    const clash = one('SELECT id FROM users WHERE lower(email)=lower(?)', o.email);
    const email = clash ? `owner${o.id}+${Date.now()}@owner.local` : o.email;
    run("INSERT INTO users(name,email,pass,role,link_code,tg_id,created_at,owner_id) VALUES(?,?,?,'admin',?,?,?,?)", o.name, email, o.pass, vmCode(), o.tg_id, Date.now(), o.id);
    u = one('SELECT * FROM users WHERE owner_id=?', o.id);
  } else if ((u.tg_id || null) !== (o.tg_id || null) || u.name !== o.name) { run('UPDATE users SET tg_id=?, name=? WHERE id=?', o.tg_id, o.name, u.id); u = one('SELECT * FROM users WHERE id=?', u.id); }
  return u;
}
// keep an owner's password / telegram the same everywhere
function syncOwner(ownerId, patch) {
  const sets = Object.keys(patch); if (!sets.length) return;
  core.prepare(`UPDATE owners SET ${sets.map(k => `${k}=?`).join(',')} WHERE id=?`).run(...sets.map(k => patch[k]), ownerId);
  for (const a of academies(true)) { const db = open(a.id); db.prepare(`UPDATE users SET ${sets.map(k => `${k}=?`).join(',')} WHERE owner_id=?`).run(...sets.map(k => patch[k]), ownerId); }
}
function createOwner(name, email, pass) {
  const r = core.prepare('INSERT INTO owners(name,email,pass,bot_aid,created_at) VALUES(?,?,?,1,?)').run(name, email.toLowerCase(), pass, Date.now()); return Number(r.lastInsertRowid);
}
// email must be unique across the whole platform (login looks it up everywhere)
// v2.18 the same person can have an account in several academies with the same email
function emailAccounts(email) {
  email = String(email || '').toLowerCase(); const out = [];
  for (const a of academies()) { const u = open(a.id).prepare('SELECT id FROM users WHERE lower(email)=? AND owner_id IS NULL AND active=1').get(email); if (u) out.push({ aid: a.id, uid: u.id }); }
  return out;
}
// taken = a platform owner, or someone else in the same academy
function emailTaken(email, aid, skipUid) {
  email = String(email || '').toLowerCase(); if (core.prepare('SELECT 1 FROM owners WHERE email=?').get(email)) return true;
  const u = open(aid).prepare('SELECT id FROM users WHERE lower(email)=? AND owner_id IS NULL').get(email); return !!(u && u.id !== skipUid);
}
function emailOwner(email, skip = {}) {
  email = String(email || '').toLowerCase();
  const o = core.prepare('SELECT id FROM owners WHERE email=?').get(email); if (o && skip.owner !== o.id) return { owner: o.id };
  for (const a of academies(true)) { const u = open(a.id).prepare('SELECT id, owner_id FROM users WHERE lower(email)=? AND owner_id IS NULL').get(email);
    if (u && !(skip.aid === a.id && skip.uid === u.id)) return { aid: a.id, uid: u.id }; }
  return null;
}

// v2.46.15 a number is never given twice: SQLite gives a deleted last row's number to the next one (#249 protein → #249 histology).
//   The highest number ever given is kept per table; new rows of lectures / leader files / tickets take the next one.
const ID_T = new Set(['lectures', 'lfiles', 'tickets']);
function nextId(t) { if (!ID_T.has(t)) throw new Error('nextId: ' + t); const k = 'idhw_' + t, hw = Number((one('SELECT value FROM settings WHERE key=?', k) || {}).value || 0), mx = Number((one(`SELECT MAX(id) m FROM ${t}`) || {}).m || 0), n = Math.max(hw, mx) + 1;
  run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(n)); return n; }
module.exports = { nextId, emailAccounts, emailTaken, one, all, run, setting, num, audit, tx, DB_PATH, DATA_DIR, DEFAULTS, core, als, ctx, aid, cur, open, academy, academies, withAcademy, enterAcademy, createAcademy, owner, ensureOwner, syncOwner, createOwner, emailOwner, promoteIfNeeded };
