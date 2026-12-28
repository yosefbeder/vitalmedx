'use strict';
// v2.50 «📢 قنوات التفاعل»: the owner adds a channel's link (public, or a private invite); the academy's Telegram account joins it and puts its
// reactions on every new post by itself — 3 with Premium (1 without), chosen from what the post is about, never the same three twice in a row,
// only what the channel allows, never a negative one. Slowly (one post, then a few seconds), and Telegram's «wait» stops it for as long as it asks.
// Its report: each channel's posts that did best (views + reactions + forwards), the channel's average, and the hours its posts do best.
const D = require('./db');
const L = require('./logic');
const { one, all, run, setting } = D;
const set = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const J = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const TU = () => require('./tguser');
const DAY = 864e5;
const sleep = ms => new Promise(r => setTimeout(r, ms));

let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid();
  D.cur().exec(`CREATE TABLE IF NOT EXISTS rx_channels(id INTEGER PRIMARY KEY, link TEXT NOT NULL, chat_id INTEGER UNIQUE, title TEXT, username TEXT, private INTEGER NOT NULL DEFAULT 0, on_ INTEGER NOT NULL DEFAULT 1,
      last_id INTEGER NOT NULL DEFAULT 0, allowed TEXT, lim INTEGER, members INTEGER, info_at INTEGER, last_set TEXT, error TEXT, added_by INTEGER, added_at INTEGER NOT NULL, stat_at INTEGER);
    CREATE TABLE IF NOT EXISTS rx_posts(chat_id INTEGER NOT NULL, msg_id INTEGER NOT NULL, text TEXT, media TEXT, at INTEGER, emojis TEXT, reacted_at INTEGER, views INTEGER, forwards INTEGER, reactions INTEGER, stat_at INTEGER, PRIMARY KEY(chat_id, msg_id));`);
}

/* ---------------- which reactions: what the post is about ---------------- */
const norm = t => String(t || '').replace(/[\u0640\u064B-\u065F]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();
// the topics, the first that matches wins; each has a few sets of three so they change from post to post
const TOPICS = [
  { k: 'sad', re: /(وفا[هت]|توفي|البقاء لله|انا لله|رحمه الله|الله يرحم|عزاء|تعازي|مصاب|حادث|دعواتكم|شفاء|مريض)/, sets: [['🙏', '💔', '🕊'], ['🙏', '😢', '💔'], ['🕊', '🙏', '😢']] },
  { k: 'win', re: /(مبروك|الف مبروك|تهنئ|نتيج|نجاح|نجح|الاوائل|الاول علي|تفوق|متفوق|امتياز|full mark|درجه كامله|congrat|🎉|🏆)/, sets: [['🎉', '👏', '❤'], ['🏆', '🎉', '🔥'], ['👏', '🥰', '🎉'], ['❤', '🏆', '👏']] },
  { k: 'offer', re: /(عرض|خصم|تخفيض|اشترك|اشتراك|سجل الان|احجز|لفتر[ةه] محدود|الحق|متاح الان|كوبون|discount|offer|sale)/, sets: [['🔥', '🤩', '⚡'], ['⚡', '🔥', '💯'], ['🤩', '👌', '🔥']] },
  { k: 'question', re: /(\?|؟|استطلاع|رايكم|راي ?كم|صوتو|صوت|تفضلو|تحبو|مين فيكم|poll)/, sets: [['🤔', '👀', '👍'], ['👀', '🤔', '❤'], ['🤔', '👍', '🔥']] },
  { k: 'study', re: /(محاضر[هت]|شرح|ملخص|مراجع[هت]|مذاكر[هت]|كويز|امتحان|اختبار|سؤال|اسئله|mcq|lecture|summary|revision|exam|quiz|notes|ملزم[هت]|دليل)/, sets: [['🔥', '💯', '✍'], ['💯', '👏', '🔥'], ['✍', '🔥', '❤'], ['🤓', '💯', '👌']] },
  { k: 'news', re: /(اعلان|تنبيه|هام|مهم|ميعاد|موعد|جدول|تاجيل|تعديل|غدا|بكره|النهارده|اليوم|الساعه|announcement|schedule)/, sets: [['👍', '❤', '👌'], ['👌', '👍', '🔥'], ['❤', '👍', '🫡']] },
];
const GENERIC = [['❤', '🔥', '👏'], ['🥰', '💯', '👌'], ['👍', '❤', '🔥'], ['🔥', '👏', '🥰'], ['❤', '💯', '👍']];
const SAFE = ['❤', '👍', '🔥', '👏', '🥰', '💯', '👌', '🎉', '🤩', '🙏', '⚡', '🏆', '✍', '🤓', '🫡', '😍', '❤‍🔥'];
const SAD_SAFE = ['🙏', '💔', '🕊', '😢'];
const topicOf = (text) => { const x = norm(text); if (!x.trim()) return null; return TOPICS.find(t => t.re.test(x)) || null; };
// n reactions for a post: from its topic, allowed by the channel, not the same set as the post before
function pick(text, allowed, n, lastSet, seed = Date.now()) {
  const t = topicOf(text), sets = t ? t.sets : GENERIC, ok = e => allowed === 'all' || (Array.isArray(allowed) && allowed.includes(e)), last = (lastSet || []).slice().sort().join('');
  const order = sets.map((s, i) => sets[(i + seed) % sets.length]);
  let best = null; for (const s of order) { const f = s.filter(ok); if (f.slice().sort().join('') === last && order.length > 1) continue; if (!best || f.length > best.length) best = f; if (f.length >= n) break; }
  const out = (best || []).slice(0, n), pool = (t && t.k === 'sad' ? SAD_SAFE : SAFE).filter(e => ok(e) && !out.includes(e)); // never a laugh on sad news, never a negative one
  for (const e of pool) { if (out.length >= n) break; out.push(e); }
  return out.slice(0, n);
}

/* ---------------- the channels ---------------- */
const linkOk = l => /^(https?:\/\/)?(t\.me|telegram\.me)\/(\+|joinchat\/)?[A-Za-z0-9_+-]{4,}\/?$/i.test(l) || /^@[A-Za-z][A-Za-z0-9_]{3,}$/.test(l);
async function info(ch, force) {
  if (!force && ch.info_at && Date.now() - ch.info_at < 6 * 3600e3) return ch;
  const r = await TU().call('GET', `/channel/info?chat_id=${Number(ch.chat_id)}`);
  run('UPDATE rx_channels SET allowed=?, lim=?, members=?, title=COALESCE(?,title), info_at=?, error=NULL WHERE id=?', JSON.stringify(r.allowed), r.limit || null, r.members ?? null, r.title || null, Date.now(), ch.id);
  set('rx_premium', r.premium ? '1' : '0'); return one('SELECT * FROM rx_channels WHERE id=?', ch.id);
}
async function add(u, link) {
  ensure(); const l = String(link || '').trim().replace(/\s+/g, ''); if (!linkOk(l)) throw err('ابعت لينك القناة (t.me/… أو لينك الدعوة t.me/+…)');
  if (!await TU().ready()) throw err('حساب تليجرام الأكاديمية مش متسجل دخول');
  const r = await TU().call('POST', '/channel/join', { link: l }).catch(e => { throw err(e.code === 'requested' ? 'القناة بتوافق على الأعضاء الجداد: اتبعت طلب انضمام، وأول ما يتقبل ضيف اللينك تاني' : e.code === 'invite' ? 'لينك الدعوة منتهي أو غلط' : e.code === 'link' ? 'اللينك ده مش لقناة' : e.message); });
  if (!r.broadcast) throw err('ده جروب مش قناة: الرياكتات التلقائية للقنوات بس');
  const old = one('SELECT * FROM rx_channels WHERE chat_id=?', r.chat_id); if (old) { run('UPDATE rx_channels SET on_=1, link=?, title=?, username=? WHERE id=?', l, r.title, r.username || null, old.id); return { ok: true, id: old.id, title: r.title, again: true }; }
  // from now on, plus the posts of the last day (so the newest ones aren't left bare)
  let last = 0; try { const ps = (await TU().call('GET', `/channel/posts?chat_id=${Number(r.chat_id)}&limit=30`)).posts || []; const old1 = ps.filter(p => p.at < Date.now() - DAY); last = old1.length ? Math.max(...old1.map(p => p.id)) : ps.length ? Math.min(...ps.map(p => p.id)) - 1 : 0; } catch { /* from the next post */ }
  const id = Number(run('INSERT INTO rx_channels(link,chat_id,title,username,private,last_id,added_by,added_at) VALUES(?,?,?,?,?,?,?,?)', l, r.chat_id, r.title || null, r.username || null, /\/(\+|joinchat\/)/.test(l) ? 1 : 0, last, u ? u.id : null, Date.now()).lastInsertRowid);
  try { await info(one('SELECT * FROM rx_channels WHERE id=?', id), true); } catch { /* next round */ }
  D.audit && u && D.audit(u.id, 'rx_add', { id, title: r.title }); return { ok: true, id, title: r.title, joined: !!r.joined };
}
function setOn(u, id, on) { ensure(); if (!one('SELECT 1 x FROM rx_channels WHERE id=?', id)) throw err('مش موجودة', 404); run('UPDATE rx_channels SET on_=? WHERE id=?', on ? 1 : 0, id); return { ok: true }; }
function remove(u, id) { ensure(); run('DELETE FROM rx_posts WHERE chat_id=(SELECT chat_id FROM rx_channels WHERE id=?)', id); run('DELETE FROM rx_channels WHERE id=?', id); D.audit && u && D.audit(u.id, 'rx_remove', { id }); return { ok: true }; }
function list() {
  ensure(); return { premium: setting('rx_premium') === '1', wait: Number(setting('rx_wait') || 0) > Date.now() ? Number(setting('rx_wait')) : null,
    channels: all('SELECT * FROM rx_channels ORDER BY id').map(c => ({ id: c.id, link: c.link, title: c.title, username: c.username, private: !!c.private, on: !!c.on_, members: c.members, error: c.error, added_at: c.added_at,
      allowed: J(c.allowed, null), reacted: one('SELECT COUNT(*) n FROM rx_posts WHERE chat_id=? AND reacted_at IS NOT NULL', c.chat_id).n, last_at: (one('SELECT MAX(reacted_at) t FROM rx_posts WHERE chat_id=?', c.chat_id) || {}).t || null })) };
}

/* ---------------- every few minutes: the new posts get their reactions ---------------- */
const busyA = new Set(), lastA = new Map(); // per academy
async function tick(force) {
  ensure(); const aid = D.aid(); if (busyA.has(aid) || (!force && Date.now() - (lastA.get(aid) || 0) < 3 * 60e3)) return 0; lastA.set(aid, Date.now());
  if (setting('rx_on') === '0' || Date.now() < Number(setting('rx_wait') || 0)) return 0;
  const chs = all('SELECT * FROM rx_channels WHERE on_=1 ORDER BY id'); if (!chs.length) return 0;
  if (!await TU().ready()) return 0; busyA.add(aid); let n = 0; const cap = Number(setting('rx_cap') || 25), gap = Number(process.env.VMX_RX_GAP ?? 6000);
  try {
    for (let ch of chs) { if (n >= cap) break;
      try { ch = await info(ch); } catch (e) { if (e.status === 429) throw e; run('UPDATE rx_channels SET error=? WHERE id=?', String(e.message).slice(0, 200), ch.id); continue; }
      const allowed = J(ch.allowed, 'all'); if (Array.isArray(allowed) && !allowed.length) { run('UPDATE rx_channels SET error=? WHERE id=?', 'القناة قافلة الرياكتات', ch.id); continue; }
      const prem = setting('rx_premium') === '1', want = Math.max(1, Math.min(prem ? 3 : 1, ch.lim || 3));
      let ps; try { ps = (await TU().call('GET', `/channel/posts?chat_id=${Number(ch.chat_id)}&after=${Number(ch.last_id) || 0}&limit=40`)).posts || []; } catch (e) { if (e.status === 429) throw e; run('UPDATE rx_channels SET error=? WHERE id=?', String(e.message).slice(0, 200), ch.id); continue; }
      let lastSet = J(ch.last_set, []), album = null;
      for (const p of ps) {
        if (n >= cap) break; const done = () => run('UPDATE rx_channels SET last_id=MAX(last_id,?) WHERE id=?', p.id, ch.id);
        if (p.album && p.album === album) { done(); continue; } album = p.album || null; // an album: one reaction set, on its first part
        if ((p.mine || []).length || p.at < Date.now() - 3 * DAY) { done(); continue; } // already reacted / too old (a backlog never floods)
        const em = pick(p.text || '', allowed, want, lastSet, p.id); if (!em.length) { done(); continue; }
        try { const r = await TU().call('POST', '/react', { chat_id: ch.chat_id, msg_id: p.id, emojis: em }); const put = r.put || em;
          run('INSERT INTO rx_posts(chat_id,msg_id,text,media,at,emojis,reacted_at,views,forwards,reactions) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(chat_id,msg_id) DO UPDATE SET emojis=excluded.emojis, reacted_at=excluded.reacted_at',
            ch.chat_id, p.id, String(p.text || '').slice(0, 800), p.media || null, p.at, JSON.stringify(put), Date.now(), p.views || 0, p.forwards || 0, (p.reactions || 0) + put.length);
          lastSet = put; run('UPDATE rx_channels SET last_set=?, error=NULL WHERE id=?', JSON.stringify(put), ch.id); n++; }
        catch (e) { if (e.status === 429) throw e; if (e.code !== 'msg') run('UPDATE rx_channels SET error=? WHERE id=?', String(e.message).slice(0, 200), ch.id); }
        done(); if (gap) await sleep(gap + Math.floor(Math.random() * gap * 0.6));
      }
    }
  } catch (e) { if (e.status === 429) set('rx_wait', Date.now() + Math.max(300, Number(e.wait) || 3600) * 1000); else console.error('rx tick', e.message); }
  finally { busyA.delete(aid); }
  return n;
}

/* ---------------- the report: what did best ---------------- */
const hourOf = t => Number(new Intl.DateTimeFormat('en-GB', { timeZone: L.TZ || 'Africa/Cairo', hour: '2-digit', hour12: false }).format(t)) % 24;
const score = p => (p.reactions || 0) + 3 * (p.forwards || 0);
async function report(id, fresh) {
  ensure(); const ch = one('SELECT * FROM rx_channels WHERE id=?', id); if (!ch) throw err('مش موجودة', 404);
  if ((fresh || !ch.stat_at || Date.now() - ch.stat_at > 6 * 3600e3) && await TU().ready()) {
    try { const ps = (await TU().call('GET', `/channel/posts?chat_id=${Number(ch.chat_id)}&limit=100`)).posts || [];
      for (const p of ps) run('INSERT INTO rx_posts(chat_id,msg_id,text,media,at,views,forwards,reactions,stat_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(chat_id,msg_id) DO UPDATE SET views=excluded.views, forwards=excluded.forwards, reactions=excluded.reactions, stat_at=excluded.stat_at, text=COALESCE(rx_posts.text, excluded.text)',
        ch.chat_id, p.id, String(p.text || '').slice(0, 800), p.media || null, p.at, p.views || 0, p.forwards || 0, p.reactions || 0, Date.now());
      run('UPDATE rx_channels SET stat_at=? WHERE id=?', Date.now(), ch.id); } catch (e) { if (e.status !== 429) console.error('rx report', e.message); }
  }
  const ps = all('SELECT * FROM rx_posts WHERE chat_id=? AND at>? ORDER BY at DESC', ch.chat_id, Date.now() - 30 * DAY), grown = ps.filter(p => p.at < Date.now() - DAY);
  const avg = k => (grown.length ? Math.round(grown.reduce((a, p) => a + (p[k] || 0), 0) / grown.length) : null);
  const hrs = new Map(); for (const p of grown) { const h = hourOf(p.at), x = hrs.get(h) || { hour: h, n: 0, views: 0, score: 0 }; x.n++; x.views += p.views || 0; x.score += score(p); hrs.set(h, x); }
  const hours = [...hrs.values()].filter(x => x.n >= 2).map(x => ({ hour: x.hour, posts: x.n, views: Math.round(x.views / x.n), score: Math.round(x.score / x.n * 10) / 10 })).sort((a, b) => b.views - a.views).slice(0, 3);
  const top = ps.slice().sort((a, b) => score(b) - score(a) || (b.views || 0) - (a.views || 0)).slice(0, 5).map(p => ({ id: p.msg_id, at: p.at, text: String(p.text || '').slice(0, 160) || (p.media ? `[${p.media}]` : ''), views: p.views || 0, reactions: p.reactions || 0, forwards: p.forwards || 0,
    link: ch.username ? `https://t.me/${ch.username}/${p.msg_id}` : `https://t.me/c/${String(ch.chat_id).replace(/^-100/, '')}/${p.msg_id}` }));
  return { id: ch.id, title: ch.title, members: ch.members, posts_30: ps.length, avg: { views: avg('views'), reactions: avg('reactions'), forwards: avg('forwards') }, top, hours, ours: ps.filter(p => p.reacted_at).length };
}

module.exports = { ensure, pick, topicOf, add, setOn, remove, list, tick, report, linkOk };
