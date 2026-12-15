'use strict';
// خصومات تلقائية على الدكاترة: شرائح يحددها الأدمن (بعد كام ساعة → كام % من سعر المحاضرة)
const { one, all, run, setting } = require('./db');
const L = require('./logic');

const KINDS = { video: 'تأخير الفيديو', qfile: 'تأخير النوتس', answer: 'تأخير الرد على سؤال' };
function rules() {
  let r = {}; try { r = JSON.parse(setting('auto_pen') || '{}') || {}; } catch {}
  const out = {};
  for (const k of Object.keys(KINDS)) out[k] = (Array.isArray(r[k]) ? r[k] : []).map(x => ({ h: Number(x.h), p: Number(x.p) })).filter(x => x.h >= 0 && x.p > 0 && x.p <= 100).sort((a, b) => a.h - b.h);
  return out;
}
function validate(body) {
  if (!body || typeof body !== 'object') throw new Error('بيانات الخصومات غلط');
  const out = {};
  for (const k of Object.keys(KINDS)) {
    const list = Array.isArray(body[k]) ? body[k] : [];
    out[k] = list.map(x => ({ h: Number(x.h), p: Number(x.p) })).filter(x => !(Number.isNaN(x.h) && Number.isNaN(x.p)));
    for (const x of out[k]) { if (!(x.h >= 0)) throw new Error(`${KINDS[k]}: عدد الساعات لازم رقم`); if (!(x.p > 0 && x.p <= 100)) throw new Error(`${KINDS[k]}: النسبة لازم بين 1 و100`); }
    out[k].sort((a, b) => a.h - b.h);
    if (new Set(out[k].map(x => x.h)).size !== out[k].length) throw new Error(`${KINDS[k]}: فيه شريحتين بنفس عدد الساعات`);
  }
  return out;
}
const tierFor = (list, ms) => { let t = null; for (const x of list) if (ms >= x.h * L.H) t = x; return t; };
const docPrice = id => (one('SELECT price_theory FROM doctors WHERE user_id=?', id) || {}).price_theory || 0;

function cancelAuto(where, ...args) {
  return run(`UPDATE penalties SET status='rejected', decided_at=? WHERE auto_key IS NOT NULL AND status='approved' AND settlement_id IS NULL AND ${where}`, Date.now(), ...args).changes;
}

// returns the penalties to notify about
function apply() {
  const R = rules(), since = Number(setting('auto_pen_since') || 0), now = Date.now(), out = [];
  const upsert = (key, x) => {
    const amount = Math.round(x.price * x.tier.p) / 100, reason = `${KINDS[x.kind]}: ${x.what} — ${x.done ? 'اتأخر' : 'متأخر لحد دلوقتي'} ${L.fmtDur(x.el)} (شريحة بعد ${x.tier.h} ساعة = ${x.tier.p}% من ${x.price})`;
    const ex = one('SELECT * FROM penalties WHERE auto_key=?', key);
    if (!ex) {
      const r = run("INSERT INTO penalties(user_id,reason,kind,amount,status,created_at,decided_at,auto_key,lecture_id,ticket_id,pct) VALUES(?,?,?,?, 'approved',?,?,?,?,?,?)",
        x.user, reason, 'خصم تلقائي', amount, now, now, key, x.lec || null, x.tk || null, x.tier.p);
      out.push({ id: Number(r.lastInsertRowid), fresh: true });
    } else if (ex.status === 'approved' && !ex.settlement_id && x.tier.p > (ex.pct || 0)) {
      run('UPDATE penalties SET amount=?, pct=?, reason=? WHERE id=?', amount, x.tier.p, reason, ex.id); out.push({ id: ex.id, fresh: false });
    } else if (ex.status === 'approved' && !ex.settlement_id && x.done && ex.reason !== reason && x.tier.p === ex.pct) run('UPDATE penalties SET reason=? WHERE id=?', reason, ex.id);
  };
  if (R.video.length || R.qfile.length) for (const l of all('SELECT * FROM lectures WHERE sent_at>=?', since)) {
    cancelAuto('lecture_id=? AND user_id!=?', l.id, l.doctor_id); // اتنقلت لدكتور تاني
    if (l.excused || l.deferred) { cancelAuto('lecture_id=?', l.id); continue; }
    for (const [kind, at] of [['video', l.video_at], ['qfile', l.no_q || (setting('q_penalty') !== '1' && !L.notesOn()) ? -1 : l.q_at]]) { // v2.44 a late questions file is a reminder, a penalty only if the owner turns it on
      if (at === -1) continue;
      const el = (at || now) - l.sent_at, tier = tierFor(R[kind], el); if (!tier) continue;
      upsert(`${kind}:${l.id}:${l.doctor_id}`, { kind, tier, el, done: !!at, price: l.price, user: l.doctor_id, lec: l.id, what: `محاضرة #${l.id} ${l.name}` });
    }
  }
  if (R.answer.length) for (const t of all("SELECT * FROM tickets WHERE kind='question' AND doctor_id IS NOT NULL AND sent_doctor_at IS NOT NULL AND sent_doctor_at>=?", since)) {
    cancelAuto('ticket_id=? AND user_id!=?', t.id, t.doctor_id);
    const end = t.reply_at || t.closed_at, el = (end || t.paused_at || now) - t.sent_doctor_at, /* v2.41 a paused question's clock stops */ tier = tierFor(R.answer, el); if (!tier) continue;
    const l = t.lecture_id ? one('SELECT price, name FROM lectures WHERE id=?', t.lecture_id) : null;
    upsert(`answer:${t.id}:${t.doctor_id}`, { kind: 'answer', tier, el, done: !!end, price: l ? l.price : docPrice(t.doctor_id), user: t.doctor_id, tk: t.id, lec: t.lecture_id, what: `سؤال #${t.id}${l ? ` (${l.name})` : ''}` });
  }
  return out;
}
module.exports = { KINDS, rules, validate, apply, cancelAuto };
