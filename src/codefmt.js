'use strict';
// v2.42 batch codes always read the same way, in Arabic or English text: university → batch → smaller, with a small arrow
// instead of «-» or «.» (e.g. «3-1» → «3→1», «N1-1» → «N1→1», «4.3.2» → «4→3→2»). The code in the database stays as it is;
// only what people read changes (bots + dashboard). A left-to-right mark on both sides keeps the order in Arabic text.
const D = require('./db');
const LRM = '‎';
const fmt = (code, uni) => {
  const c = String(code || '').trim(); if (!c) return c;
  let parts = c.split(/\s*[-–.\/_]\s*/).filter(Boolean);
  if (parts.length === 1 && uni && c.startsWith(uni) && c.length > uni.length) parts = [uni, c.slice(uni.length)]; // «312» with university «3» → 3→12
  return parts.length > 1 ? LRM + parts.join('→') + LRM : c;
};
const cache = new Map();
function map() {
  const aid = D.aid(), c = cache.get(aid); if (c && Date.now() - c.at < 60e3) return c.m;
  let m = new Map(); try { for (const b of D.all('SELECT b.code, u.code uni FROM batches b LEFT JOIN universities u ON u.id=b.university_id')) { const f = fmt(b.code, b.uni); if (f !== b.code) m.set(b.code, f); } } catch { m = new Map(); }
  cache.set(aid, { at: Date.now(), m, re: m.size ? new RegExp(`(^|[^\\w.\\-→])(${[...m.keys()].sort((a, b) => b.length - a.length).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w\\-→]|\\.\\w)`, 'g') : null });
  return m;
}
// every batch code inside a text → the arrow form
function apply(text) {
  if (typeof text !== 'string' || !text) return text; const m = map(), c = cache.get(D.aid()); if (!m.size || !c.re) return text;
  return text.replace(c.re, (all, pre, code) => pre + (m.get(code) || code));
}
// a Telegram call body: text, caption and button labels
function body(b) {
  if (!b || typeof b !== 'object') return b; const o = { ...b };
  if (typeof o.text === 'string') o.text = apply(o.text); if (typeof o.caption === 'string') o.caption = apply(o.caption);
  const kb = o.reply_markup && o.reply_markup.inline_keyboard; if (Array.isArray(kb)) o.reply_markup = { ...o.reply_markup, inline_keyboard: kb.map(r => Array.isArray(r) ? r.map(x => (x && typeof x.text === 'string' ? { ...x, text: apply(x.text) } : x)) : r) };
  return o;
}
const reset = () => cache.clear();
module.exports = { fmt, apply, body, map, reset };
