'use strict';
// v2.35 the batch's public channel: Claude suggests posts (religious / motivation, subscription activation, ideas);
// nothing is posted before the supervisor approves — he can edit the text and add a picture first.
const fs = require('node:fs'), path = require('node:path');
const D = require('./db');
const L = require('./logic');
const { one, all, run, setting } = D;
const KINDS = { religious: '🤲 رسالة دينية', subs: '📈 تنشيط الاشتراكات', idea: '💡 فكرة للدفعة', exam: '📚 قبل الامتحان', custom: '✍️ بوست حر' };
let ready = 0;
function ensure() {
  if (ready === D.aid()) return; ready = D.aid(); require('./autocoord').ensure();
  D.cur().exec(`CREATE TABLE IF NOT EXISTS pub_posts(id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, image_path TEXT, image_mime TEXT, status TEXT NOT NULL DEFAULT 'pending', by_ai INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, created_by INTEGER, edited_by INTEGER, decided_by INTEGER, decided_at INTEGER, posted_at INTEGER, msg_id INTEGER, note TEXT);
    CREATE INDEX IF NOT EXISTS pub_posts_b ON pub_posts(batch_id, status);`);
}
const bot = () => require('./bot');
const batch = bid => one('SELECT b.*, u.name uni FROM batches b JOIN universities u ON u.id=b.university_id WHERE b.id=?', bid);
async function tellSup(b, text, markup) { const AC = require('./autocoord'); for (const u of [...(AC._deciders || (() => []))(b.id), ...(AC.followers || (() => []))(b.id)].filter((x, i, a) => x && x.tg_id && a.findIndex(y => String(y.tg_id) === String(x.tg_id)) === i)) await /* v2.46.24 the batch follower too */ bot().send(u.tg_id, text, markup ? { reply_markup: markup } : {}).catch(() => null); }
function context(b) {
  const T = Date.now(), M = require('./modules'); try { M.ensure(); } catch {}
  const ex = (() => { try { return all("SELECT e.date, e.title, m.name FROM module_exams e JOIN modules m ON m.id=e.module_id WHERE m.batch_id=? AND e.date>=? ORDER BY e.date LIMIT 3", b.id, L.dayStr()); } catch { return []; } })();
  const wk = one('SELECT COUNT(*) n FROM lectures WHERE batch_id=? AND sent_at>?', b.id, T - 7 * L.DAY).n, up = one('SELECT COUNT(*) n FROM lectures WHERE batch_id=? AND video_at>?', b.id, T - 7 * L.DAY).n;
  const mod = (() => { try { return (one("SELECT name FROM modules WHERE batch_id=? AND status='open' ORDER BY ord LIMIT 1", b.id) || {}).name; } catch { return null; } })();
  return { year: b.year, module: mod, exams: ex.map(e => `${e.name}${e.title ? ' ' + e.title : ''} يوم ${e.date}`), lectures_this_week: up || wk };
}
async function suggest(bid, kind, topic, uid) {
  ensure(); const CL = require('./claude'); if (!CL.enabled()) throw Object.assign(new Error('مفتاح الـ AI مش متظبط على السيرفر'), { status: 400 });
  const b = batch(bid), brand = setting('brand') || 'الأكاديمية', ctx = context(b), k = KINDS[kind] ? kind : 'custom';
  const guide = { religious: 'رسالة دينية قصيرة ودافية تشجّع على المذاكرة والصبر والنية. استخدم آية قرآنية مشهورة بنصها الصحيح مع اسم السورة، أو دعاء عام للمذاكرة والامتحانات. ممنوع أي حديث إلا لو صحيح ومشهور جدًا (البخاري أو مسلم) مع ذكر المصدر، ولو مش متأكد متكتبش أحاديث خالص.',
    subs: 'بوست يشجّع الطلبة اللي مش مشتركين يشتركوا ويفكّر المشتركين بقيمة اللي بياخدوه: المحاضرات المشروحة، ملفات الأسئلة، الملخصات، المتابعة. من غير مبالغة ولا وعود مش حقيقية، ومن غير أسعار.',
    idea: 'فكرة تفاعلية للقناة تزوّد التفاعل والاشتراكات: سؤال اليوم، تحدي مذاكرة، استفتاء، تذكير بجدول، إلخ. اكتب البوست جاهز للنشر.',
    exam: 'بوست قبل الامتحان: تنظيم وقت، أهم حاجات تتراجع، تشجيع، وتذكير إن المراجعات والتجميعات موجودة.', custom: 'بوست مناسب لقناة الدفعة.' }[k];
  const t = await CL.ask(`إنت مسؤول محتوى قناة تليجرام لطلبة طب في أكاديمية اسمها «${brand}». اكتب بالعربي البسيط القريب من الطلبة، بوست واحد جاهز للنشر (من 40 لـ 120 كلمة)، إيموجي خفيفة، من غير هاشتاجات كتير. ممنوع ذكر أي اسم جامعة أو دكتور أو أرقام تليفونات أو أسعار. رد بنص البوست بس.`,
    [{ role: 'user', content: `النوع: ${KINDS[k]}\n${guide}\n${topic ? `الموضوع اللي المشرف طالبه: ${topic}\n` : ''}معلومات الدفعة: سنة ${ctx.year || '—'}${ctx.module ? `، الموديول الحالي ${ctx.module}` : ''}${ctx.exams.length ? `، الامتحانات الجاية: ${ctx.exams.join('، ')}` : ''}، محاضرات نزلت الأسبوع ده: ${ctx.lectures_this_week}.` }], 800);
  if (!t || !t.trim()) throw Object.assign(new Error('مقدرتش أكتب البوست دلوقتي، جرّب تاني'), { status: 502 });
  const r = run('INSERT INTO pub_posts(batch_id,kind,text,by_ai,created_at,created_by) VALUES(?,?,?,?,?,?)', bid, k, require('./fullreport').noPhones(t.trim()).slice(0, 3500), 1, Date.now(), uid || null);
  const p = one('SELECT * FROM pub_posts WHERE id=?', Number(r.lastInsertRowid)); await notify(p); return p;
}
async function notify(p) {
  const b = batch(p.batch_id);
  await tellSup(b, `📢 بوست مقترح للقناة العامة · دفعة ${b.code} · ${KINDS[p.kind] || ''}\n\n${p.text}\n\n— محتاج موافقتك قبل النشر. تقدر تعدّل النص أو تضيف صورة من الداشبورد ← فريق المتابعة ← القناة العامة.`,
    { inline_keyboard: [[{ text: '✅ انشره زي ما هو', callback_data: `pp:ok:${p.id}` }], [{ text: '❌ ارفضه', callback_data: `pp:no:${p.id}` }]] });
}
async function publish(u, id) {
  if (setting('pub_v2') !== '0') return require('./channels').publish(u, id); // v2.43 quizzes, scheduled posts, picture cards
  ensure(); const p = one('SELECT * FROM pub_posts WHERE id=?', id); if (!p) throw Object.assign(new Error('البوست مش موجود'), { status: 404 });
  if (p.status !== 'pending') throw Object.assign(new Error('البوست ده اتاخد فيه قرار قبل كده'), { status: 400 });
  const b = batch(p.batch_id); if (!b.pub_chan_id) throw Object.assign(new Error('اكتب رقم القناة العامة للدفعة الأول'), { status: 400 });
  let r; if (p.image_path && fs.existsSync(p.image_path)) r = await bot().sendFile('sendPhoto', 'photo', b.pub_chan_id, fs.readFileSync(p.image_path), 'post.jpg', p.text.slice(0, 1024), p.image_mime || 'image/jpeg');
  else r = await bot().send(b.pub_chan_id, p.text);
  if (!r) throw Object.assign(new Error(`مقدرتش أنشر. اتأكد إن بوت الفريق${(() => { try { const b = require('./db').academy(require('./db').aid()).bot_username || process.env.BOT_USERNAME; return b ? ` (@${b})` : ''; } catch { return ''; } })()} أدمن في القناة العامة`), { status: 400 });
  if (p.image_path && p.text.length > 1024) await bot().send(b.pub_chan_id, p.text.slice(1024));
  run("UPDATE pub_posts SET status='posted', decided_by=?, decided_at=?, posted_at=?, msg_id=? WHERE id=?", u.id, Date.now(), Date.now(), r.message_id || null, p.id); D.audit(u.id, 'pub_post', { post: p.id, batch: p.batch_id }); return { ok: true };
}
function reject(u, id, note) { ensure(); const p = one("SELECT * FROM pub_posts WHERE id=? AND status IN ('pending','scheduled')", id); if (!p) throw Object.assign(new Error('البوست مش مستني قرار'), { status: 400 }); run("UPDATE pub_posts SET status='rejected', decided_by=?, decided_at=?, note=? WHERE id=?", u.id, Date.now(), note || null, id); return { ok: true }; }
function edit(u, id, text, img) {
  ensure(); const p = one("SELECT * FROM pub_posts WHERE id=? AND status IN ('pending','scheduled')", id); if (!p) throw Object.assign(new Error('البوست مش مستني قرار'), { status: 400 });
  let ip = p.image_path, im = p.image_mime;
  if (img === null) { ip = null; im = null; }
  else if (img) { if (!/^image\//.test(img.mime || '')) throw Object.assign(new Error('الصورة لازم JPG أو PNG'), { status: 400 }); const dir = path.join(D.DATA_DIR, 'posts'); fs.mkdirSync(dir, { recursive: true }); ip = path.join(dir, `a${D.aid()}-p${id}-${Date.now()}.${/png/.test(img.mime) ? 'png' : 'jpg'}`); fs.writeFileSync(ip, img.buf); im = img.mime; }
  run('UPDATE pub_posts SET text=?, image_path=?, image_mime=?, edited_by=? WHERE id=?', text != null ? String(text).trim().slice(0, 4000) || p.text : p.text, ip, im, u.id, id); return one('SELECT * FROM pub_posts WHERE id=?', id);
}
function create(u, bid, kind, text) { ensure(); const r = run('INSERT INTO pub_posts(batch_id,kind,text,by_ai,created_at,created_by) VALUES(?,?,?,0,?,?)', bid, KINDS[kind] ? kind : 'custom', String(text || '').trim().slice(0, 4000) || '—', Date.now(), u.id); return one('SELECT * FROM pub_posts WHERE id=?', Number(r.lastInsertRowid)); }
const list = bids => { ensure(); return all(`SELECT p.*, b.code FROM pub_posts p JOIN batches b ON b.id=p.batch_id WHERE p.batch_id IN (${(bids.length ? bids : [0]).join(',')}) ORDER BY CASE p.status WHEN 'pending' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END, p.id DESC LIMIT 150`).map(p => ({ ...p, image: !!p.image_path, image_path: undefined, orig_text: undefined, poll: p.poll ? JSON.parse(p.poll) : null })); };
// daily: one religious/motivation post every morning, a subscription post on Sundays and Wednesdays, an exam post 3 days before exams
async function tick() {
  if (setting('pub_v2') !== '0') return require('./channels').tick(); // v2.43 calendar + exams + variety + numbers
  ensure(); if (!require('./claude').enabled() || setting('pub_auto') === '0') return; const hm = L.localHM(); if (hm < (setting('pub_time') || '09:30')) return;
  const day = L.dayStr(), wd = new Intl.DateTimeFormat('en-US', { timeZone: L.TZ, weekday: 'short' }).format(Date.now());
  for (const b of all("SELECT * FROM batches WHERE active=1 AND pub_chan_id IS NOT NULL AND pub_chan_id<>''")) {
    const done = k => !!one("SELECT 1 FROM alert_log WHERE key=?", `pub:${b.id}:${k}:${day}`), markIt = k => run('INSERT OR IGNORE INTO alert_log(key,at) VALUES(?,?)', `pub:${b.id}:${k}:${day}`, Date.now());
    const todo = ['religious']; if (wd === 'Sun' || wd === 'Wed') todo.push('subs');
    try { const soon = one("SELECT 1 FROM module_exams e JOIN modules m ON m.id=e.module_id WHERE m.batch_id=? AND e.date=?", b.id, L.dayStr(Date.now() + 3 * L.DAY)); if (soon) todo.push('exam'); } catch {}
    for (const k of todo) { if (done(k)) continue; markIt(k); try { await suggest(b.id, k, null, null); } catch (e) { console.error('pub suggest', e.message); } }
  }
}
module.exports = { KINDS, ensure, suggest, publish, reject, edit, create, list, tick, notify };
