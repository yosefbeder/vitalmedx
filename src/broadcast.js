'use strict';
// v2.30 bulk messages: to leaders (leaders bot) and to the team (team bot: doctors, coordinators, supervisors, customer service).
// Sent one by one in the background so Telegram doesn't block the bot; each send is logged with how many arrived.
const D = require('./db');

const ensured = new Set();
function ensure() { const aid = D.aid(); if (ensured.has(aid)) return; ensured.add(aid); D.cur().exec('CREATE TABLE IF NOT EXISTS broadcasts(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, seg TEXT, label TEXT, text TEXT, by INTEGER, at INTEGER, total INTEGER, sent INTEGER DEFAULT 0, failed INTEGER DEFAULT 0, done_at INTEGER)'); }
const ROLES = { doctor: 'الدكاترة', coordinator: 'ماسكين الدفعات', supervisor: 'المشرفين', cs: 'خدمة العملاء' };

function leaderSegments(u) {
  const LD = require('./leaders'); LD.ensure(); const L = require('./logic'), ids = L.batchIds(u);
  const lds = D.all("SELECT l.*, b.code FROM leaders l JOIN batches b ON b.id=l.batch_id WHERE l.active=1 AND l.tg_id IS NOT NULL AND b.active=1").filter(l => !ids || ids.includes(l.batch_id));
  const A = LD.assess(), rate = id => { for (const a of Object.values(A)) { const x = a.leaders.find(y => y.id === id); if (x) return x.k; } return null; };
  const segs = [{ key: 'all', label: 'كل الليدرز', list: lds }];
  for (const [k, [l]] of Object.entries(LD.LBL)) { if (k === 'off' || k === 'unlinked') continue; segs.push({ key: 'rate:' + k, label: `الليدرز «${l}»`, list: lds.filter(x => rate(x.id) === k) }); }
  for (const b of [...new Set(lds.map(l => l.batch_id))]) { const f = lds.filter(l => l.batch_id === b); segs.push({ key: 'batch:' + b, label: `ليدرز دفعة ${f[0].code}`, list: f }); }
  return segs.filter(s => s.list.length || s.key === 'all');
}
function teamSegments() {
  const us = D.all("SELECT * FROM users WHERE active=1 AND tg_id IS NOT NULL AND owner_id IS NULL AND role<>'admin'");
  return [{ key: 'all', label: 'الفريق كله', list: us }, ...Object.entries(ROLES).map(([r, l]) => ({ key: 'role:' + r, label: l, list: us.filter(u => u.role === r) })), { key: 'staff', label: 'الفريق من غير الدكاترة', list: us.filter(u => u.role !== 'doctor') }];
}
function segments(kind, u) { return (kind === 'leaders' ? leaderSegments(u) : teamSegments()).map(s => ({ key: s.key, label: s.label, n: s.list.length })); }
function log(kind) { ensure(); return D.all('SELECT b.*, u.name by_name FROM broadcasts b LEFT JOIN users u ON u.id=b.by WHERE b.kind=? ORDER BY b.id DESC LIMIT 30', kind); }

// v2.47.3 one group or several (e.g. two batches' leaders): everyone in any of them, each once
async function send(kind, u, key, text) {
  ensure(); text = String(text || '').trim().slice(0, 3500); if (text.length < 5) throw Object.assign(new Error('اكتب الرسالة'), { status: 400 });
  const keys = (Array.isArray(key) ? key : [key]).map(String).filter(Boolean), all_ = kind === 'leaders' ? leaderSegments(u) : teamSegments(), segs = all_.filter(s => keys.includes(s.key));
  const seen = new Set(), list = []; for (const sg of segs) for (const x of sg.list) { const k = String(x.tg_id || x.id); if (seen.has(k)) continue; seen.add(k); list.push(x); }
  const seg = { key: segs.map(s => s.key).join(','), label: segs.map(s => s.label).join(' + '), list }; if (!segs.length || !list.length) throw Object.assign(new Error('مفيش حد في المجموعة دي'), { status: 400 });
  if (kind === 'leaders' && !require('./leaders').botOf(D.aid()).token) throw Object.assign(new Error('بوت الليدرز مش متربط'), { status: 400 });
  const aid = D.aid(), id = Number(D.run('INSERT INTO broadcasts(kind,seg,label,text,by,at,total) VALUES(?,?,?,?,?,?,?)', kind, seg.key, seg.label.slice(0, 300), text, u.id, Date.now(), seg.list.length).lastInsertRowid);
  const job = D.withAcademy(aid, async () => { let ok = 0, bad = 0;
    for (const x of seg.list) {
      const t = text.replace(/\{الاسم\}/g, x.name || '');
      const r = kind === 'leaders' ? await require('./leaders').say(x.tg_id, t).catch(() => null) : await require('./bot').send(x.tg_id, `📣 ${t}`).catch(() => null);
      if (r) ok++; else bad++; if ((ok + bad) % 10 === 0) D.run('UPDATE broadcasts SET sent=?, failed=? WHERE id=?', ok, bad, id);
      await new Promise(z => setTimeout(z, 60));
    }
    D.run('UPDATE broadcasts SET sent=?, failed=?, done_at=? WHERE id=?', ok, bad, Date.now(), id); }).catch(e => console.error('broadcast', e));
  return { id, total: seg.list.length, job };
}
module.exports = { ROLES, segments, log, send };
