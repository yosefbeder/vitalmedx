'use strict';
// v2.42 where every file is: a file that stays in the same step too long → its owner is told (then the supervisor),
// and a short daily report: arrived / sent / waiting (where) / duplicates stopped and the money saved / by the bot or by hand.
const D = require('./db');
const L = require('./logic');
const { one, all, run, setting } = D;
const bot = () => require('./bot');
const STEP = { cmp: 'قرار المقارنة', clean: 'مراجعة النسخة النضيفة', docpick: 'اختيار الدكتور', assign: 'توزيع على دكتور', gbig: 'موافقة تكلفة ملف كبير', pre: 'المراجعة الأولية', match: 'قرار التشابه', oldsame: 'قرار السنة اللي فاتت' };
const hours = () => { const v = Number(setting('stuck_hours')); return v >= 1 && v <= 72 ? v : 6; };
const once = key => { try { if (one('SELECT 1 FROM alert_log WHERE key=?', key)) return false; run('INSERT INTO alert_log(key,at) VALUES(?,?)', key, Date.now()); return true; } catch { return false; } };

// a decision waiting longer than «stuck_hours» → the person of that step; twice as long → the supervisor too
async function stuckTick() {
  let jobs = []; try { jobs = all("SELECT * FROM ac_jobs WHERE status='pending' AND created_at<?", Date.now() - hours() * 3600e3); } catch { return; }
  for (const j of jobs) {
    const age = (Date.now() - j.created_at) / 3600e3, f = j.lfile_id ? one('SELECT title FROM lfiles WHERE id=?', j.lfile_id) : null, b = one('SELECT code, coordinator_id, supervisor_id FROM batches WHERE id=?', j.batch_id) || {};
    const text = `⏳ ملف واقف ${Math.round(age)} ساعة في «${STEP[j.kind] || j.kind}»\n«${f ? f.title : '#' + j.id}» · دفعة ${b.code || ''}\nخلّصه من البوت أو من الداشبورد ← ⚙️ إعدادات الشغل.`;
    const first = j.kind === 'docpick' || (j.kind === 'clean' && (() => { try { return JSON.parse(j.data || '{}').to === 'follower'; } catch { return false; } })()) || (j.kind === 'cmp' && ['follower', 'both'].includes(setting('cmp_review_by'))) ? b.coordinator_id : b.supervisor_id;
    if (first && once(`stk1:${j.id}`)) { const u = one('SELECT tg_id FROM users WHERE id=? AND active=1', first); if (u && u.tg_id) await bot().send(u.tg_id, text).catch(() => null); }
    if (age >= hours() * 2 && b.supervisor_id && b.supervisor_id !== first && once(`stk2:${j.id}`)) { const u = one('SELECT tg_id FROM users WHERE id=? AND active=1', b.supervisor_id); if (u && u.tg_id) await bot().send(u.tg_id, '⬆️ ' + text).catch(() => null); }
  }
}

// lectures made by the bot cycle (from a file of the leaders bot) vs sent by hand from the dashboard
function sources(from, to, bids) {
  const w = bids ? ` AND l.batch_id IN (${bids.map(Number).join(',') || 0})` : '';
  let viaBot = new Set(); try { viaBot = new Set(all('SELECT lecture_id FROM lfiles WHERE lecture_id IS NOT NULL').map(x => x.lecture_id)); } catch { /* */ }
  const ls = all(`SELECT l.id, l.created_by, u.name FROM lectures l LEFT JOIN users u ON u.id=l.created_by WHERE l.sent_at>=? AND l.sent_at<? AND COALESCE(l.self_rev,0)=0${w}`, from, to), by = {};
  for (const l of ls) { const k = viaBot.has(l.id) ? 'bot' : 'manual', who = viaBot.has(l.id) ? 'البوت' : (l.name || '—'); by[who] = by[who] || { bot: 0, manual: 0 }; by[who][k]++; }
  return { bot: ls.filter(l => viaBot.has(l.id)).length, manual: ls.filter(l => !viaBot.has(l.id)).length, by };
}
function day(T = Date.now(), bids = null) {
  const from = L.dayStart(T), to = from + 864e5, inB = bid => !bids || bids.includes(bid), r = { arrived: 0, sent: 0, dup: 0, saved: 0, waiting: {}, src: sources(from, to, bids) };
  try { r.arrived = all('SELECT batch_id FROM lfiles WHERE COALESCE(received_at, arrived_at)>=? AND COALESCE(received_at, arrived_at)<?', from, to).filter(x => inB(x.batch_id)).length; } catch { /* */ }
  r.sent = all('SELECT batch_id FROM lectures WHERE sent_at>=? AND sent_at<?', from, to).filter(x => inB(x.batch_id)).length;
  try { for (const d of all("SELECT * FROM cmp_decisions WHERE at>=? AND at<? AND decision IN ('same','extract')", from, to)) {
    const ix = one('SELECT batch_id FROM doc_index WHERE ref=?', d.ref); if (ix && !inB(ix.batch_id)) continue; r.dup++;
    const o = d.other && d.other[0] === 'l' ? one('SELECT price FROM lectures WHERE id=?', Number(d.other.slice(1))) : null; if (o && d.decision === 'same') r.saved += Number(o.price) || 0; } } catch { /* no compare yet */ }
  try { for (const j of all("SELECT kind, batch_id FROM ac_jobs WHERE status='pending'")) if (inB(j.batch_id)) r.waiting[j.kind] = (r.waiting[j.kind] || 0) + 1; } catch { /* */ }
  return r;
}
function text(T = Date.now(), bids = null) {
  const r = day(T, bids), w = Object.entries(r.waiting).map(([k, n]) => `${STEP[k] || k}: ${n}`).join(' · ');
  return [`📂 الملفات النهارده: وصل ${r.arrived} · اتبعت للدكاترة ${r.sent} (من البوت ${r.src.bot} · يدوي ${r.src.manual})`,
    r.dup ? `♻️ اتمنع ${r.dup} ملف مكرر${r.saved ? ` · وفّر حوالي ${Math.round(r.saved)}` : ''}` : '', w ? `⏳ مستني: ${w}` : ''].filter(Boolean).join('\n');
}
async function tick() { try { await stuckTick(); } catch (e) { console.error('stuck', e.message); } }
module.exports = { tick, stuckTick, day, text, sources, STEP };
