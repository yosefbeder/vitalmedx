'use strict';
// Moves every bot of the platform to the local Telegram Bot API server (files up to 2 GB instead of 20 MB),
// so lecture videos can go to Nerdio server-to-server. Run once after starting the «tgapi» service:
//   docker compose --profile tgapi up -d
//   docker compose exec app node scripts/tg-local.js            ← move all bots to the local server
//   docker compose exec app node scripts/tg-local.js --back     ← move them back to Telegram's cloud
// It keeps each bot's webhook address and secret exactly as they are.
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const LOCAL = process.env.TG_LOCAL_URL || 'http://tgapi:8081', CLOUD = 'https://api.telegram.org', back = process.argv.includes('--back');
const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const call = (base, tok, m, b) => fetch(`${base}/bot${tok}/${m}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json()).catch(e => ({ ok: false, description: e.message }));
const RE = /^\d{6,}:[A-Za-z0-9_-]{30,}$/;
function tokens() {
  const set = new Set([process.env.BOT_TOKEN].filter(t => t && RE.test(t)));
  for (const f of fs.readdirSync(DATA).filter(f => f.endsWith('.db'))) {
    let db; try { db = new DatabaseSync(path.join(DATA, f), { readOnly: true }); } catch { continue; }
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()) {
      const cols = db.prepare(`PRAGMA table_info("${name}")`).all().filter(c => /token|value/i.test(c.name)).map(c => c.name);
      for (const c of cols) for (const r of db.prepare(`SELECT "${c}" v FROM "${name}" WHERE typeof("${c}")='text' AND "${c}" LIKE '%:%' LIMIT 500`).all()) if (RE.test(String(r.v).trim())) set.add(String(r.v).trim());
    }
    db.close();
  }
  return [...set];
}
(async () => {
  const from = back ? LOCAL : CLOUD, to = back ? CLOUD : LOCAL, ts = tokens();
  if (!back) { const ping = await fetch(LOCAL).then(() => true).catch(() => false); if (!ping) { console.error(`سيرفر تليجرام المحلي مش شغال على ${LOCAL}. شغّله الأول: docker compose --profile tgapi up -d`); process.exit(1); } }
  console.log(`${ts.length} بوت هيتنقلوا ${back ? 'لسيرفر تليجرام' : 'للسيرفر المحلي'}…`);
  for (const t of ts) {
    const me = await call(from, t, 'getMe'), name = me.ok ? '@' + me.result.username : t.split(':')[0];
    const wi = await call(from, t, 'getWebhookInfo'); const url = wi.ok && wi.result.url;
    if (!url) { console.log(`⏭ ${name}: مالوش webhook، اتساب`); continue; }
    const secret = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop());
    const lo = await call(from, t, back ? 'close' : 'logOut');
    if (!lo.ok && !back) { console.log(`⚠️ ${name}: logOut فشل (${lo.description}). جرّب تاني بعد 10 دقايق`); continue; }
    let wh = { ok: false };
    for (let i = 0; i < 6 && !wh.ok; i++) { wh = await call(to, t, 'setWebhook', { url, secret_token: secret, allowed_updates: wi.result.allowed_updates || ['message', 'callback_query'] }); if (!wh.ok) await new Promise(r => setTimeout(r, 5000)); }
    console.log(`${wh.ok ? '✅' : '❌'} ${name}${wh.ok ? '' : ': ' + wh.description}`);
  }
  console.log(back ? 'خلاص. شيل TG_API من .env واعمل restart.' : 'خلاص. حط في .env السطرين دول واعمل restart:\nTG_API=http://tgapi:8081\n(وسيب الـ volume بتاع tgapi متوصل زي ما هو في docker-compose.yml)');
})();
