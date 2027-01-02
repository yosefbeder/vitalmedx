'use strict';
// v2.42 routes: compare by content, price reasons/requests, lecture content search, one «إعدادات الشغل» page, AI spending, server status
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { execFile } = require('node:child_process');
const D = require('./db');
const L = require('./logic');
const { fail } = require('./actions');
const { one, all, run, setting } = D;
const int = v => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : null);
const str = (v, n = 200) => (v == null ? '' : String(v).trim().slice(0, n));
const setS = (k, v) => (v == null || v === '' ? run('DELETE FROM settings WHERE key=?', k) : run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v)));
const sh = (cmd, args) => new Promise(ok => execFile(cmd, args, { timeout: 20e3 }, (e, out) => ok(e ? '' : String(out))));

// every setting of the work in one place: [key, section, label, help, type, default, options, who]
// who: 'boss' = admin + supervisor see it, 'admin', 'owner'
const WS = [
  // 📥 الملفات
  ['cmp_v2', 'files', 'المقارنة بالمحتوى قبل أي شغل', 'كل ملف جديد يتقارن بكل الملفات بالمحتوى قبل ما يروح لدكتور.', 'bool', '1', null, 'admin'],
  ['ocr_on', 'files', 'قراية الصفحات اللي هي صور (OCR)', 'الصفحات اللي معمولة صور تتقري عشان تتقارن هي كمان. مجاني على السيرفر.', 'bool', '1', null, 'admin'],
  // 🔍 المقارنة
  ['cmp_same', 'cmp', 'نسبة «نفس المحاضرة»', 'لو محتوى الملف الجديد طابق ملف أو محاضرة قبل كده بالنسبة دي أو أكتر: 🔴 ما تشرحش. أقل منها: 🟢 اشرح.', 'num', '88', [50, 100], 'admin'],
  ['cmp_extra', 'cmp', 'تحديد السلايدات الزيادة من نسبة', 'لو التشابه النسبة دي أو أكتر، يتكتب أرقام السلايدات الجديدة بالظبط.', 'num', '80', [50, 100], 'admin'],
  ['cmp_review_by', 'cmp', 'مين يقرر في المقارنة', 'اللي يستلم الملفين جنب بعض ويقرر (ابعت السلايدات الجديدة بس، انسخ فيديو نيرديو، نفس القديمة…).', 'sel', 'both', [['supervisor', 'المشرف'], ['follower', 'متابع الدفعة'], ['both', 'الاتنين']], 'admin'],
  // ✅ المراجعة
  ['guide_review', 'review', 'مراجعة النسخة النضيفة قبل الدكتور', 'مين يشوف النسخة اللي هتروح للدكتور قبل ما تتبعت.', 'sel', 'supervisor', [['two', 'اتنين: المتابع وبعده حد تاني يأكد'], ['supervisor', 'المشرف'], ['follower', 'متابع الدفعة'], ['both', 'المتابع والمشرف مع بعض'], ['none', 'من غير مراجعة']], 'admin'],
  ['doctor_confirm', 'review', 'تأكيد الدكتور في أول الدورة', 'المتابع/المشرف يختار الدكتور بضغطة (المنصة بتقترح الأنسب).', 'bool', '1', null, 'admin'],
  // 🎬 الدكاترة
  ['df_on', 'doctors', 'متابعة الدكاترة تلقائي', 'السيرفر يستعجل الدكتور في المحاضرات المتأخرة والمهمة، ويشوف رده، ويرجعله في الميعاد اللي وعد بيه، ويبلّغ المشرف لو مردش أو عنده مشكلة.', 'bool', '1', null, 'admin'],
  ['df_every_h', 'doctors', 'المتابعة كل (ساعة)', 'أقل وقت بين رسالتين للدكتور على نفس المحاضرة.', 'num', '4', [1, 48], 'admin'],
  ['df_per_day', 'doctors', 'أقصى عدد رسايل في اليوم للمحاضرة', '', 'num', '3', [1, 10], 'admin'],
  ['df_escalate', 'doctors', 'يبلّغ المشرف بعد كام رسالة من غير رد', '', 'num', '2', [1, 10], 'admin'],
  ['df_idle_h', 'doctors', 'محاضرة محدش بدأها بعد (ساعة)', 'لو الدكتور ماداسش «بدأت التحضير» بعد المدة دي، تبدأ المتابعة حتى لو لسه ماتأخرتش.', 'num', '12', [1, 120], 'admin'],
  ['quick_min', 'doctors', 'تنبيه التسليم السريع (دقيقة)', 'لو أول فيديو اتسلم في أقل من المدة دي من الإرسال، يجي تنبيه للمشرف والمتابع.', 'num', '60', [5, 1440], 'boss'],
  // v2.44 students, safety, the owner's morning
  ['paid_check', 'files', '«دفعت» يتشيك على نيرديو', 'لما طالب يرد «دفعت» على رسالة، المنصة تبص على آخر دفع ليه في نيرديو (وصل / بيتراجع / اترفض) قبل أي رد.', 'bool', '1', null, 'admin'],
  ['paid_auto', 'files', 'رد «دفعت» يتبعت لوحده', 'مقفول = الرد المقترح يروح «📋 طلبات تحتاج متابعة» وخدمة العملاء تبعته بضغطة (الأحسن أول أسبوع). مفتوح = البوت يرد لوحده لو الدفع وصل.', 'bool', '0', null, 'admin'],
  ['notes_on', 'doctors', '📒 النوتس إجبارية بدل ملف الأسئلة (النظام القديم)', 'مقفول (من v2.52) = الدكتور بيبعت الفيديو + ملف الأسئلة، إلا لو ملف المحاضرة جاله والأسئلة تحت السلايدات (الدليل عملها) أو اللي بعت دوس «إعفاء». والنوتس اختيارية: الدكتور يدوس «📒 إضافة نوتس مع فيديو المحاضرة» لو عايز. مفتوح = النوتس إجبارية على كل محاضرة زي الأول.', 'bool', '0', null, 'admin'],
  ['notes_self', 'doctors', '📝 الدكتور يقدر يقول «مفيش نوتس» بنفسه (للنظام القديم بس)', 'مفتوح = الدكاترة يقدروا يقولوا إن المحاضرة مالهاش نوتس من البوت (المتابع والمشرف بيوصلهم ويقدروا يرفضوا). تقدر تقفلها أو تفتحها لدكتور معين من صفحته. مقفول = المشرف والمتابع بس.', 'bool', '0', null, 'admin'],
  ['q_penalty', 'doctors', 'عقوبة تأخير ملف الأسئلة (قبل النوتس)', 'النوتس تأخيرها بيتحسب زي الفيديو دايمًا. ده لملفات الأسئلة القديمة: مقفول = تأخير ملف الأسئلة تذكير وتنبيه بس. مفتوح = بيتحسب في العقوبات الأوتوماتيك زي الفيديو.', 'bool', '0', null, 'admin'],
  ['tfa_on', 'server', 'كود تليجرام عند دخول الأدمن والمشرفين', 'أول مرة من أي جهاز: كود 6 أرقام يوصل على بوت الفريق (يفضل الجهاز معروف 30 يوم). لو البوت واقف الدخول بيكمل عادي.', 'bool', '1', null, 'owner'],
  ['tfa_owner', 'server', 'الكود لحساب المالك كمان', '', 'bool', '0', null, 'owner'],
  ['backup_pass', 'server', 'باسورد تشفير النسخة الاحتياطية اللي بتوصلك', 'النسخة اليومية اللي بتوصلك على تليجرام تتشفر بالباسورد ده. احفظه في مكان أمين: من غيره النسخة ماتتفكش. (اكتب - علشان تشيله)', 'secret', '', null, 'owner'],
  ['morning_on', 'alerts', 'رسالة الصبح للمالك', 'كل يوم الصبح: الحاجات اللي مستنياك بس (أسعار، ملفات واقفة، دكاترة اتصعّدوا، طلبة محتاجين متابعة، بوستات…) بأزرار.', 'bool', '1', null, 'owner'],
  ['morning_time', 'alerts', 'ميعاد رسالة الصبح', '', 'time', '09:00', null, 'owner'],
  ['sar_egp', 'server', 'سعر الريال بالجنيه (لحساب الأرباح)', '', 'num', '13.2', [1, 100], 'owner'],
  // 📣 القنوات العامة
  ['pub_v2', 'channels', 'مسؤول القنوات العامة الجديد', 'تقويم سعودي وإسلامي ومواعيد الامتحانات، محتوى متنوع، كروت باللوجو، وأرقام تفاعل كل بوست.', 'bool', '1', null, 'admin'],
  ['pub_auto', 'channels', 'اقتراح يومي لكل قناة', 'كل يوم اقتراح لكل دفعة ليها قناة عامة، يروح للمشرف بالسبب وأفضل وقت.', 'bool', '1', null, 'admin'],
  ['pub_plan_time', 'channels', 'ميعاد الاقتراح اليومي (بتوقيت السعودية)', '', 'time', '09:00', null, 'admin'],
  // ⏰ التنبيهات
  ['q_rem_minutes', 'alerts', 'تذكير أسئلة الطلبة كل (دقيقة)', 'تذكير الدكتور والمتابع والمشرف بالأسئلة المفتوحة.', 'num', '120', [15, 1440], 'admin'],
  ['q_rem_from', 'alerts', 'التذكير يبدأ الساعة', '', 'time', '09:00', null, 'admin'],
  ['q_rem_to', 'alerts', 'التذكير يقف الساعة', '', 'time', '23:00', null, 'admin'],
  ['pause_remind_hours', 'alerts', 'تذكير السؤال الموقوف بعد (ساعة)', '', 'num', '24', [1, 240], 'admin'],
  ['stuck_hours', 'alerts', 'ملف واقف في نفس المرحلة أكتر من (ساعة)', 'تنبيه للمسؤول عن المرحلة، وبعدها للمشرف.', 'num', '6', [1, 72], 'admin'],
];
const SECTIONS = [['files', '📥 استلام الملفات'], ['cmp', '🔍 المقارنة'], ['review', '✅ المراجعة'], ['doctors', '🎬 الدكاترة'], ['channels', '📣 القنوات العامة'], ['alerts', '⏰ التنبيهات والتذكيرات'], ['auto', '🤖 الأوتوماتيك'], ['ai', '🧠 الذكاء الاصطناعي'], ['server', '🖥 السيرفر']];
const canSee = (u, who) => who === 'boss' ? ['admin', 'supervisor'].includes(u.role) : who === 'owner' ? !!u.owner_id : u.role === 'admin';

module.exports = function register(route) {
  const X = require('./docindex'), LX = require('./lecx');
  const staff = u => { if (!['admin', 'supervisor', 'coordinator', 'cs'].includes(u.role)) fail(403, 'مش مسموح'); };
  const boss = u => { if (!['admin', 'supervisor'].includes(u.role)) fail(403, 'للأدمن والمشرف بس'); };
  const admin = u => { if (u.role !== 'admin') fail(403, 'للأدمن بس'); };
  const owner = u => { if (!u.owner_id) fail(403, 'لمالك المنصة بس'); };
  const wrap = async fn => { try { return await fn(); } catch (e) { if (e.status) fail(e.status, e.message); throw e; } };
  const bidOk = (u, bid) => { const ids = L.batchIds(u); if (bid && ids && !ids.includes(Number(bid))) fail(403, 'الدفعة دي مش بتاعتك'); };
  const refBatch = ref => { const r = one('SELECT batch_id FROM doc_index WHERE ref=?', ref); return r ? r.batch_id : null; };

  /* ---------- compare ---------- */
  // the manual way: a file picked in «ابعت محاضرة» is compared before the lecture is sent
  route('POST', '/api/cmp/check', async ({ u, body, files }) => { staff(u); const f = files.lec || files.file; if (!f) fail(400, 'مفيش ملف'); bidOk(u, int(body.batch_id));
    return wrap(() => X.checkUpload(f, { batch_id: int(body.batch_id), subject_id: int(body.subject_id), title: str(body.name, 200) || f.name })); });
  route('GET', '/api/cmp/queue', async ({ u }) => { staff(u); X.ensure(); return { ...X.queue(), accuracy: X.accuracy(30), levels: require('./autocoord').levels() }; });
  route('GET', '/api/cmp/pending', async ({ u }) => { staff(u); require('./autocoord').ensure(); const ids = L.batchIds(u);
    return all("SELECT * FROM ac_jobs WHERE kind='cmp' AND status='pending' ORDER BY id DESC LIMIT 60").filter(j => !ids || ids.includes(j.batch_id)).map(j => { const f = j.lfile_id ? one('SELECT id, title, batch_id FROM lfiles WHERE id=?', j.lfile_id) : null; return { id: j.id, at: j.created_at, data: JSON.parse(j.data || '{}'), file: f, result: f ? X.result('f' + f.id) : null, batch: (one('SELECT code FROM batches WHERE id=?', j.batch_id) || {}).code }; }); });
  route('GET', '/api/cmp/result/:ref', async ({ u, p }) => { staff(u); const ref = str(p.ref, 40); bidOk(u, refBatch(ref)); return X.result(ref) || fail(404, (require('./db').one('SELECT status FROM doc_index WHERE ref=?', ref) || {}).status === 'video' ? 'ده فيديو: الفيديوهات مش بتتقارن' : 'لسه متقارنش'); });
  route('POST', '/api/cmp/run/:ref', async ({ u, p }) => { staff(u); const ref = str(p.ref, 40); if (!/^[flox][\w]+$/.test(ref)) fail(400, 'غلط'); bidOk(u, refBatch(ref)); return wrap(() => X.compare(ref)); });
  // the PDF copy of any indexed file (every format was turned into PDF, so it opens next to the other one)
  route('GET', '/api/cmp/pdf/:ref', async ({ req, u, p, q, res }) => { staff(u); const ref = str(p.ref, 40); /* v2.53 the pages of any batch's file: staff compare across batches */ const fp = X.pdfOf(ref) || fail(404, 'الملف ده لسه متحولش');
    return require('./fileview').send(req, res, fp, 'application/pdf', `${ref}.pdf`, q.dl !== '1'); });
  route('GET', '/api/cmp/pages/:ref', async ({ u, p }) => { staff(u); const ref = str(p.ref, 40); /* v2.53 the pages of any batch's file: staff compare across batches */ const fp = X.pdfOf(ref) || fail(404, 'الملف ده لسه متحولش'); return wrap(async () => { const r = await require('./fileview').pages(fp); return { ...r, urls: r.key ? Array.from({ length: Math.min(r.pages, r.limit || 80) }, (_, i) => `/api/pages/${r.key}/${i + 1}`) : [] }; }); });
  route('POST', '/api/cmp/decide/:id', async ({ u, p, body }) => { staff(u); const AC = require('./autocoord'); const j = one('SELECT * FROM ac_jobs WHERE id=?', int(p.id)) || fail(404, 'مش موجود'); const a = { same: 'same', extract: 'extract', full: 'full', nxcopy: 'nxcopy', moved: 'moved' }[body.action] || fail(400, 'اختار');
    return wrap(() => AC.decide(u, j, a)); });
  route('POST', '/api/cmp/reindex', async ({ u }) => { admin(u); X.ensure(); const n = X.seedAll(); run("UPDATE doc_index SET status='pending', tries=0 WHERE status='error'"); return { ok: true, queued: n }; });

  /* ---------- prices ---------- */
  route('POST', '/api/price-req/:id', async ({ u, body, p }) => { boss(u); return wrap(() => LX.decidePrice(u, int(p.id), ['ok', 'no', 'edit'].includes(body.action) ? body.action : fail(400, 'اختار'), body.price, str(body.reason, 300))); });
  route('GET', '/api/price-issues', async ({ u }) => { boss(u); return { issues: LX.priceIssues(L.batchIds(u)), requests: LX.pendingRequests(L.batchIds(u)) }; });

  // a batch code with its university · batch · open module (the people who send lectures see this next to the code)
  route('GET', '/api/batch-labels', async ({ u }) => { staff(u); const ids = L.batchIds(u);
    return all('SELECT b.id, b.code, b.year, un.name uni FROM batches b LEFT JOIN universities un ON un.id=b.university_id WHERE b.active=1 ORDER BY b.code').filter(b => !ids || ids.includes(b.id)).map(b => { let mods = []; try { mods = all("SELECT name FROM modules WHERE batch_id=? AND status='open' ORDER BY term, ord", b.id).map(m => m.name); } catch { /* */ }
      return { id: b.id, code: b.code, label: [b.code, b.uni, b.year ? `دفعة ${b.year}` : null, mods.join(' / ') || null].filter(Boolean).join(' · ') }; }); });

  /* ---------- «إعدادات الشغل»: one page ---------- */
  route('GET', '/api/work-hub', async ({ u }) => { staff(u); const AC = require('./autocoord');
    const items = WS.filter(w => canSee(u, w[7])).map(([key, sec, label, help, type, def, opts]) => ({ key, sec, label, help, type, def, opts, value: type === 'secret' ? (setting(key) ? '••••••••' : '') : setting(key) ?? def }));
    const out = { sections: SECTIONS, items, can_edit: u.role === 'admin', levels: AC.levels(), level_def: AC.LEVEL_DEF };
    if (['admin', 'supervisor'].includes(u.role)) { X.ensure(); out.accuracy = X.accuracy(30); out.queue = X.queue(); try { const FR = require('./flowreport'); out.flow = { today: FR.text(Date.now(), L.batchIds(u)), week: FR.sources(Date.now() - 7 * 864e5, Date.now() + 1, L.batchIds(u)) }; } catch { /* */ } }
    if (u.owner_id) { const CL = require('./claude'); out.ai = { config: CL.getConfig(), spend: CL.spendDaily(30) }; }
    return out; });
  route('PUT', '/api/work-hub', async ({ u, body }) => { admin(u); const vals = body.values || {}, AC = require('./autocoord'), changed = [];
    /* v2.46.20 one percentage only (no «يروح للمشرف» band) */
    for (const [key, , , , type, def, opts, who] of WS) { if (!(key in vals) || !canSee(u, who)) continue; let v = vals[key];
      if (type === 'bool') v = v === true || v === '1' || v === 1 ? '1' : '0';
      else if (type === 'num') { v = Number(v); if (!Number.isFinite(v) || (opts && (v < opts[0] || v > opts[1]))) fail(400, `قيمة «${key}» لازم بين ${opts[0]} و ${opts[1]}`); v = String(v); }
      else if (type === 'sel') { if (!opts.some(o => o[0] === v)) fail(400, 'اختيار غلط'); }
      else if (type === 'time') { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v))) fail(400, 'الوقت غلط'); }
      else if (type === 'secret') { v = String(v || '').trim(); if (!v) continue; if (v === '-') { D.run('DELETE FROM settings WHERE key=?', key); changed.push(key); continue; } if (v.length < 8) fail(400, 'الباسورد لازم 8 حروف أو أكتر'); }
      setS(key, v); changed.push(key); }
    if (body.levels) { const lv = {}; for (const k in AC.LEVEL_DEF) if (['manual', 'suggest', 'auto'].includes(body.levels[k])) lv[k] = body.levels[k]; setS('step_levels', JSON.stringify(lv));
      // the levels drive the settings that already exist (one switch, no two places for the same thing)
      if (lv.clean === 'auto') setS('guide_review', 'none'); else if (lv.clean && setting('guide_review') === 'none') setS('guide_review', 'supervisor');
      if (lv.doctor === 'auto') setS('doctor_confirm', '0'); else if (lv.doctor) setS('doctor_confirm', '1'); changed.push('levels'); }
    if (u.owner_id && body.ai_limits) { const lim = {}; for (const k in body.ai_limits) { const n = Number(body.ai_limits[k]); if (n > 0) lim[String(k).slice(0, 30)] = Math.round(n * 100) / 100; } setS('ai_limits', JSON.stringify(lim)); changed.push('ai_limits'); }
    D.audit(u.id, 'work_hub', { changed }); return { ok: true, changed }; });
  route('POST', '/api/work-hub/reset/:sec', async ({ u, p }) => { admin(u); const sec = str(p.sec, 20); for (const w of WS) if (w[1] === sec && canSee(u, w[7])) run('DELETE FROM settings WHERE key=?', w[0]); if (sec === 'auto') run("DELETE FROM settings WHERE key='step_levels'"); D.audit(u.id, 'work_hub_reset', { sec }); return { ok: true }; });

  /* ---------- AI spending (owner) ---------- */
  route('GET', '/api/ai/spend', async ({ u, q }) => { owner(u); const CL = require('./claude'); return { ...CL.spendDaily(Math.min(180, int(q.days) || 30)), log: CL.callLog({ from: Date.now() - (Math.min(180, int(q.days) || 30)) * 864e5, limit: 500 }).rows }; });

  /* ---------- the server: space, memory, load, queue, last backup ---------- */
  route('GET', '/api/server/status', async ({ u }) => { admin(u); X.ensure();
    const df = await sh('df', ['-Pk', D.DATA_DIR]), ln = df.trim().split('\n')[1] || '', parts = ln.split(/\s+/), kb = n => Number(n) * 1024;
    const disk = parts.length >= 5 ? { total: kb(parts[1]), used: kb(parts[2]), free: kb(parts[3]), pct: Math.round((Number(parts[2]) / Number(parts[1])) * 100) } : null;
    let dataSize = 0; try { const du = await sh('du', ['-sk', D.DATA_DIR]); dataSize = kb((du.split(/\s+/)[0]) || 0); } catch { /* */ }
    const backups = fs.readdirSync(D.DATA_DIR).filter(f => /^backup-.*\.db$/.test(f)).map(f => ({ f, at: fs.statSync(path.join(D.DATA_DIR, f)).mtimeMs })).sort((a, b) => b.at - a.at);
    const mem = { total: os.totalmem(), free: os.freemem(), used: os.totalmem() - os.freemem(), pct: Math.round(((os.totalmem() - os.freemem()) / os.totalmem()) * 100), app: process.memoryUsage().rss };
    const warn = []; if (disk && disk.pct >= 85) warn.push(`المساحة قربت تخلص (${disk.pct}%)`); if (mem.pct >= 92) warn.push(`الذاكرة مليانة (${mem.pct}%)`);
    return { disk, data: dataSize, mem, load: os.loadavg().map(x => Math.round(x * 100) / 100), cpus: os.cpus().length, uptime: Math.round(process.uptime()), queue: X.queue(), backup: backups[0] ? { at: backups[0].at, count: backups.length } : null, offsite: (() => { try { return JSON.parse(setting('offsite_backup') || 'null'); } catch { return null; } })(), warn }; });
};
