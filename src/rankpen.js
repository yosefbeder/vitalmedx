'use strict';
// v2.50 the doctors' SHOWN place (what a doctor sees of his rank — the real ranking stays as it is on the ranking page):
//  • a day he was late on lectures → his shown place goes down: one place for every 2 late lectures when he takes about a lecture a day or less,
//    every 3 when he takes more, every 4 when he takes 2+ a day (it fits how much work he has) — and it can keep going down to the very last
//  • a day he worked and wasn't late on anything → he climbs back slowly: he starts showing a better place after 2 such days, a full place every 3
//    — never better than the manager's shift (e.g. «4 places») · a day with no lectures at all doesn't count either way
//  • it carries over from month to month until he's committed again · two people never see the same number (the made-up competitors count as people)
const D = require('./db');
const L = require('./logic');
const { one, all, run, setting } = D;
const set = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
const J = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };

let ready = 0;
function ensure() { if (ready === D.aid()) return; ready = D.aid(); D.cur().exec('CREATE TABLE IF NOT EXISTS rank_pen(uid INTEGER PRIMARY KEY, pen REAL NOT NULL DEFAULT 0, streak INTEGER NOT NULL DEFAULT 0, day TEXT, log TEXT, updated_at INTEGER)'); }
const on = () => setting('rank_pen_on') !== '0';
const upDays = () => Math.max(1, Math.min(10, Number(setting('rank_up_days') || 3)));

// a day's window in the academy's time
function dayWin(day) { const a = L.dayStart(Date.parse(`${day}T12:00:00Z`)); return [a, L.dayStart(a + L.DAY + 3 * 3600e3)]; }
const prevDay = day => L.dayStr(Date.parse(`${day}T12:00:00Z`) - L.DAY);
// his lectures that crossed their deadline that day without being delivered by it (excused / postponed ones never count)
function lateOn(uid, a, b) {
  const H = L.deadline();
  return all('SELECT id, sent_at, video_at, q_at, excused, deferred FROM lectures WHERE doctor_id=? AND sent_at>=? AND sent_at<?', uid, a - H, b - H)
    .filter(l => !l.excused && !l.deferred && (l.sent_at + H >= a && l.sent_at + H < b) && (!l.video_at || l.video_at > l.sent_at + H || !l.q_at || l.q_at > l.sent_at + H)).length;
}
// a lecture still overdue when the day ended (late before, not delivered yet): the day isn't «committed»
function overdueAt(uid, b) { const H = L.deadline(); return !!all('SELECT sent_at, video_at, q_at, excused, deferred FROM lectures WHERE doctor_id=? AND sent_at<?', uid, b - H).find(l => !l.excused && !l.deferred && (!l.video_at || l.video_at > b || !l.q_at || l.q_at > b)); }
// he had work that day: a lecture with him that wasn't delivered before the day started
function workedOn(uid, a, b) { return !!one('SELECT 1 x FROM lectures WHERE doctor_id=? AND sent_at<? AND NOT (video_at IS NOT NULL AND q_at IS NOT NULL AND MAX(video_at, q_at)<?) LIMIT 1', uid, b, a); }
// how many late lectures make one place: by how many lectures he takes a day (the last two weeks)
function perPlace(uid, b) { const n = one('SELECT COUNT(*) n FROM lectures WHERE doctor_id=? AND sent_at>=? AND sent_at<?', uid, b - 14 * L.DAY, b).n, rate = n / 14; return rate >= 2 ? 4 : rate > 1 ? 3 : 2; }

// one day, for every active doctor (idempotent: a day is counted once)
function evalDay(day) {
  ensure(); const [a, b] = dayWin(day), out = [];
  for (const d of all("SELECT id FROM users WHERE role='doctor' AND active=1 AND COALESCE(test,0)=0")) {
    const r = one('SELECT * FROM rank_pen WHERE uid=?', d.id) || { uid: d.id, pen: 0, streak: 0, day: null, log: null };
    if (r.day && r.day >= day) continue;
    const late = lateOn(d.id, a, b), worked = late > 0 || workedOn(d.id, a, b); let pen = Number(r.pen) || 0, streak = r.streak || 0, ev = null;
    if (late) { const k = perPlace(d.id, b); pen += late / k; streak = 0; ev = { day, late, k }; }
    else if (worked && overdueAt(d.id, b)) { streak = 0; } // still owes a late lecture: no climbing (and no new places down: counted the day it was late)
    else if (worked) { streak++; pen = Math.max(0, pen - 1 / upDays()); ev = pen > 0 || r.pen > 0 ? { day, ok: streak } : null; }
    const log = J(r.log, []); if (ev) { log.push(ev); while (log.length > 30) log.shift(); }
    run('INSERT INTO rank_pen(uid,pen,streak,day,log,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET pen=excluded.pen, streak=excluded.streak, day=excluded.day, log=excluded.log, updated_at=excluded.updated_at',
      d.id, pen < 1e-3 ? 0 : Math.round(pen * 1e6) / 1e6, streak, day, JSON.stringify(log), Date.now());
    out.push({ uid: d.id, late, worked, pen });
  }
  return out;
}
// once a day, a little after midnight: yesterday (and any day missed while the server was down, up to a week back)
const nextDay = day => L.dayStr(Date.parse(`${day}T12:00:00Z`) + L.DAY);
function tick(T = Date.now()) {
  if (!on()) return 0; ensure(); const stop = prevDay(L.dayStr(T)), last = setting('rank_pen_done'); if (last && last >= stop) return 0;
  const floor = L.dayStr(Date.parse(`${stop}T12:00:00Z`) - 6 * L.DAY); let d = last ? nextDay(last) : stop, n = 0; if (d < floor) d = floor;
  while (d <= stop && n < 8) { evalDay(d); set('rank_pen_done', d); d = nextDay(d); n++; }
  return n;
}
const placesOf = uid => { try { ensure(); const r = one('SELECT pen FROM rank_pen WHERE uid=?', uid); return r ? Math.round(Number(r.pen) || 0) : 0; } catch { return 0; } };

// the shown places for a whole list: real rank + the manager's shift + his places down, then every number used once, within «of»
// rows: [{ key, rank }]; penOf(row) → places
function shownList(rows, shift, of, penOf) {
  const want = rows.map(r => ({ key: r.key, rank: r.rank, w: Math.max(1, r.rank + shift + (penOf(r) || 0)) })).sort((x, y) => x.w - y.w || x.rank - y.rank);
  let prev = 0; for (const x of want) { x.s = Math.max(x.w, prev + 1); prev = x.s; }
  let next = of + 1; for (let i = want.length - 1; i >= 0; i--) { want[i].s = Math.min(want[i].s, next - 1); next = want[i].s; } // the bottom is the last place: pushed up from there, never two on one number
  return new Map(want.map(x => [x.key, Math.max(1, x.s)]));
}
function view() { ensure(); return Object.fromEntries(all('SELECT * FROM rank_pen').map(r => [r.uid, { places: Math.round(Number(r.pen) || 0), pen: r.pen, streak: r.streak, day: r.day, log: J(r.log, []).slice(-8) }])); }
function reset(uid) { ensure(); run('UPDATE rank_pen SET pen=0, streak=0 WHERE uid=?', uid); return { ok: true }; }

module.exports = { overdueAt, ensure, evalDay, tick, placesOf, shownList, view, reset, lateOn, workedOn, perPlace, dayWin };
