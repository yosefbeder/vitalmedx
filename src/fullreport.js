'use strict';
const L0 = () => require('./logic');
// v2.31 «التقرير الكامل لـ Claude»: every page of the dashboard, in detail, for one academy and one period.
// Lines are plain text tables (one row per line) so Claude can read and compare them. Phone numbers never go out.
const D = require('./db');
const L = require('./logic');

const fmt = t => (t ? new Intl.DateTimeFormat('en-GB', { timeZone: L.TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(t) : '—');
const dur = ms => (ms == null ? '—' : L.fmtDur ? L.fmtDur(Math.max(0, ms)) : Math.round(ms / 6e4) + 'د');
const cut = (s, n = 140) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const pct = (a, b) => (b ? Math.round(a / b * 100) + '%' : '—');
const tryq = (fn, d = []) => { try { return fn(); } catch { return d; } };
const ROLE = { admin: 'أدمن', supervisor: 'مشرف', coordinator: 'ماسك دفعات', cs: 'خدمة عملاء', doctor: 'دكتور' };
const TYPE = { theory: 'نظري', practical: 'عملي', revision: 'مراجعة' };
const STATE = { late: 'متأخرة', progress: 'عند الدكتور', review: 'مستنية مراجعة', upload: 'مستنية رفع', done: 'خلصت' };
const MAX_ROWS = 1500;

// remove anything that looks like a phone number (Egyptian / Saudi / international)
const PHONE = [/(?<![\d+])(?:\+?20|0020)?\s?0?1[0125][ -]?\d{4}[ -]?\d{4}(?!\d)/g, /(?<![\d+])(?:\+?966|00966|0)\s?5\d[ -]?\d{3}[ -]?\d{4}(?!\d)/g, /\+\d[\d -]{8,15}\d(?!\d)/g];
const noPhones = s => PHONE.reduce((t, re) => t.replace(re, '[رقم مخفي]'), String(s));

function sections(a, w, P, hooks = {}) {
  const out = [];
  D.withAcademy(a.id, () => {
    const one = (s, ...x) => D.one(s, ...x), all = (s, ...x) => D.all(s, ...x);
    { const ex = Number(D.setting('nerdio_expired')) || 0; if (ex) out.push(`[🔴 تنبيه مهم] الربط مع نيرديو واقع من ${new Date(ex + 2 * 3600e3).toISOString().slice(0, 16).replace('T', ' ')} (بتوقيت مصر): مفيش رفع ولا كويزات ولا أرقام مشتركين جديدة لحد ما الأدمن يعمل «🔄 اربط تاني».`); } // v2.46.13
    const users = Object.fromEntries(all('SELECT id, name, role FROM users').map(u => [u.id, u]));
    const nm = id => (users[id] ? users[id].name : id ? '#' + id : '—');
    const batches = Object.fromEntries(all('SELECT b.*, u.name uni FROM batches b JOIN universities u ON u.id=b.university_id').map(b => [b.id, b]));
    const bc = id => (batches[id] ? batches[id].code : '—');
    const inW = 'BETWEEN ? AND ?', W = [w.from, w.to - 1];

    /* ---------- لوحة التحكم + المشرف العام ---------- */
    if (P.dash) {
      tryq(() => out.push('[لوحة التحكم النهارده]', L.dailyReportText(L.dailyReport({ role: 'admin', id: 0 }))));
      tryq(() => { require('./overseer').ensureTables();
        const iss = all('SELECT * FROM ov_issues WHERE resolved_at IS NULL ORDER BY sev DESC, first_seen');
        out.push(`[المشرف العام: تنبيهات المتابعة المفتوحة دلوقتي ${iss.length}] الخطورة | من إمتى | المسؤول | الدفعة | المشكلة`);
        for (const i of iss.slice(0, 200)) out.push(`${i.sev} | ${fmt(i.first_seen)} | ${nm(i.user_id)} | ${bc(i.batch_id)} | ${cut(i.text, 220)}`);
        const res = one('SELECT COUNT(*) n FROM ov_issues WHERE resolved_at ' + inW, ...W).n; out.push(`مشاكل اتحلت في الفترة: ${res}`);
        const rep = all('SELECT * FROM ov_reports WHERE at ' + inW + ' ORDER BY at DESC LIMIT 3', ...W);
        for (const r of rep) out.push(`[تقرير المشرف العام ${fmt(r.at)}]`, cut(r.text, 3000));
        const sg = all('SELECT * FROM ov_suggestions WHERE created_at ' + inW, ...W);
        if (sg.length) out.push(`اقتراحات عقوبات من المشرف العام: ${sg.length} · اتوافق ${sg.filter(s => s.status === 'approved' || s.penalty_id).length} · اتجاهل ${sg.filter(s => s.status === 'ignored').length}`);
      });
    }

    /* ---------- كل المحاضرات ---------- */
    if (P.lectures) {
      const ls = all('SELECT * FROM lectures WHERE ' + L0().realB() + ' AND sent_at ' + inW + ' ORDER BY sent_at', ...W); /* v2.46.23 no training batch */
      const st = {}; for (const l of ls) { const s = tryq(() => L.lectureState(l), '?'); st[s] = (st[s] || 0) + 1; }
      out.push(`[كل المحاضرات في الفترة: ${ls.length}] ${Object.entries(st).map(([k, n]) => `${STATE[k] || k} ${n}`).join(' · ')}`);
      out.push('# | الاسم | النوع | الدفعة | الدكتور | اتبعتت | الفيديو | الأسئلة | المراجعة | الرفع | الحالة | ملاحظات | تقييم (فيديو/أسئلة/تعليمات/تواصل)');
      for (const l of ls.slice(0, MAX_ROWS)) {
        const s = tryq(() => L.lectureState(l), '?'), notes = [l.deferred ? 'مستنية محاضرات أهم' : '', l.excused ? `معذور${l.excuse_note ? ': ' + cut(l.excuse_note, 50) : ''}` : '', l.no_q ? 'من غير أسئلة' : '', l.forced ? 'اتبعتت غصب' : '', l.fr_note ? 'ملف فيه غلط: ' + cut(l.fr_note, 60) : '', l.priority > 1 ? 'أولوية عالية' : ''].filter(Boolean).join('، ');
        out.push(`${l.id} | ${cut(l.name, 70)} | ${TYPE[l.type] || l.type || ''} | ${bc(l.batch_id)} | ${nm(l.doctor_id)} | ${fmt(l.sent_at)} | ${l.video_at ? fmt(l.video_at) + ` (${dur(l.video_at - l.sent_at)})` : '—'} | ${l.no_q ? 'مش مطلوبة' : l.q_at ? fmt(l.q_at) + ` (${dur(l.q_at - l.sent_at)})` : '—'} | ${l.video_ok_at && (l.no_q || l.q_ok_at) ? fmt(Math.max(l.video_ok_at, l.q_ok_at || 0)) : '—'} | ${l.uploaded_at ? fmt(l.uploaded_at) : '—'} | ${STATE[s] || s} | ${notes || '—'} | ${[l.r_video, l.r_q, l.r_instr, l.r_comm].map(x => x ?? '-').join('/')}`);
      }
      if (ls.length > MAX_ROWS) out.push(`… و ${ls.length - MAX_ROWS} محاضرة كمان (قصّر الفترة عشان تشوفهم)`);
      const open = all('SELECT * FROM lectures WHERE ' + L0().realB() + ' AND sent_at<? AND NOT (video_at IS NOT NULL AND (no_q=1 OR q_at IS NOT NULL))', w.from);
      if (open.length) out.push(`محاضرات اتبعتت قبل الفترة ولسه مفتوحة: ${open.length} — ` + open.slice(0, 60).map(l => `#${l.id} ${cut(l.name, 40)} (${bc(l.batch_id)}، ${nm(l.doctor_id)}، من ${fmt(l.sent_at)})`).join(' · '));
      const pl = tryq(() => all('SELECT * FROM price_log WHERE (old IS NULL OR old<>new) AND at ' + inW, ...W)); if (pl.length) out.push(`تغييرات أسعار محاضرات: ${pl.length} — ` + pl.slice(0, 40).map(p => `#${p.lecture_id} ${p.old}→${p.new} (${nm(p.by)})`).join(' · '));
    }

    /* ---------- الأسئلة والمشاكل ---------- */
    if (P.tickets) {
      const ts = all('SELECT * FROM tickets WHERE ' + L0().realB() + ' AND (created_at ' + inW + ' OR (closed_at IS NULL AND created_at<?)) ORDER BY created_at', ...W, w.to);
      const csLim = tryq(() => L.timing('cs').q * 6e4, 30 * 6e4), HOLD = { coordinator: 'ماسك الدفعة', doctor: 'الدكتور', cs: 'خدمة العملاء', supervisor: 'المشرف' };
      const q = ts.filter(t => t.kind === 'question'), p = ts.filter(t => t.kind === 'problem');
      out.push(`[الأسئلة والمشاكل] أسئلة ${q.length} (اتقفلت ${q.filter(t => t.closed_at).length}، اتقفلت تلقائي ${q.filter(t => t.auto_closed).length}) · مشاكل ${p.length} (اتقفلت ${p.filter(t => t.closed_at).length}) · شكاوى للمشرف ${ts.filter(t => t.to_sup).length} · اتفتحت تاني ${ts.filter(t => t.reopen_count).length}`);
      out.push('# | النوع | الدفعة | الدكتور | اتسجل | وصل الدكتور (بعد) | رد الدكتور (بعد) | رجع لخدمة العملاء (بعد) | اتبعت للطالب (بعد) | اتقفل | دلوقتي عند | متأخر عند | الموضوع');
      for (const t of ts.slice(0, MAX_ROWS)) {
        const lateAt = []; if (tryq(() => L.qLate(t), false)) lateAt.push('ماسك الدفعة'); if (t.returned_at && (t.delivered_at || t.closed_at || Date.now()) - t.returned_at > csLim) lateAt.push('خدمة العملاء');
        if (t.sent_doctor_at && (t.reply_at || t.closed_at || Date.now()) - t.sent_doctor_at > 24 * L.H) lateAt.push('الدكتور');
        const h = tryq(() => L.ticketHolder(t), null);
        out.push(`${t.id} | ${t.kind === 'question' ? 'سؤال' : t.to_sup ? 'شكوى' : 'مشكلة'} | ${bc(t.batch_id)} | ${nm(t.doctor_id)} | ${fmt(t.created_at)} | ${t.sent_doctor_at ? fmt(t.sent_doctor_at) + ` (${dur(t.sent_doctor_at - t.created_at)})` : '—'} | ${t.reply_at ? fmt(t.reply_at) + ` (${dur(t.reply_at - (t.sent_doctor_at || t.created_at))})` : '—'} | ${t.returned_at ? fmt(t.returned_at) + ` (${dur(t.returned_at - (t.reply_at || t.created_at))})` : '—'} | ${t.delivered_at ? fmt(t.delivered_at) + ` (${dur(t.delivered_at - (t.returned_at || t.created_at))})` : '—'} | ${t.closed_at ? fmt(t.closed_at) + (t.auto_closed ? ' تلقائي' : '') + (t.resolution ? ': ' + cut(t.resolution, 50) : '') : 'مفتوح'} | ${h ? HOLD[h] || h : '—'} | ${lateAt.join('، ') || '—'} | ${cut(t.body, 90)}`);
      }
      if (ts.length > MAX_ROWS) out.push(`… و ${ts.length - MAX_ROWS} كمان`);
    }

    /* ---------- الليدرز ---------- */
    if (P.leaders) tryq(() => { const LD = require('./leaders'); LD.ensure();
      const lds = all('SELECT * FROM leaders WHERE active=1 ORDER BY batch_id');
      out.push(`[الليدرز] ${lds.length} ليدر شغال · مربوطين بالبوت ${lds.filter(l => l.tg_id).length} · البوت ${LD.botOf(a.id).token ? 'متظبط' : 'مش متظبط'}`);
      const t = LD.reportText(w.from, w.to); if (t) out.push(t);
      const fs_ = all("SELECT * FROM lfiles WHERE status<>'draft' AND " + L0().realB() + ' AND received_at ' + inW + ' ORDER BY received_at', ...W);
      out.push('[ملفات الليدرز بالتفصيل] # | الدفعة | الليدر/خدمة العملاء | العنوان | المادة | النوع | وصل | للمشرف | للدكتور | خلص | الحالة');
      for (const f of fs_.slice(0, MAX_ROWS)) out.push(`${f.id} | ${bc(f.batch_id)} | ${f.leader_id ? (one('SELECT name FROM leaders WHERE id=?', f.leader_id) || {}).name || '—' : nm(f.by_user) + ' (خدمة عملاء)'} | ${cut(f.title, 60)} | ${f.subject_name || '—'} | ${f.type || '—'} | ${fmt(f.received_at)} | ${fmt(f.sup_at)} | ${fmt(f.doc_at)} | ${fmt(f.done_at || f.closed_at)} | ${(LD.ST || {})[f.status] || f.status}`);
    });

    /* ---------- الامتحانات (الموديولات) ---------- */
    if (P.exams) tryq(() => { const MOD = require('./modules'); MOD.ensure(); const T = L.dayStr();
      const ex = all('SELECT e.*, m.name mname, m.batch_id FROM module_exams e JOIN modules m ON m.id=e.module_id ORDER BY e.date');
      out.push('[الامتحانات] التاريخ | الدفعة | الموديول | الامتحان | المراجعات من ماسك الدفعة | تأكيد المشرف | ملاحظة المشرف');
      for (const e of ex.filter(e => e.date >= L.dayStr(w.from - 30 * L.DAY))) out.push(`${e.date}${e.date < T ? ' (عدّى)' : ''} | ${bc(e.batch_id)} | ${e.mname} | ${e.title || '—'} | ${e.coord_done_at ? fmt(e.coord_done_at) + ' ' + nm(e.coord_by) : 'لسه'} | ${e.sup_ok_at ? fmt(e.sup_ok_at) + ' ' + nm(e.sup_by) : 'لسه'} | ${cut(e.sup_note, 80) || '—'}`);
      const subj = tryq(() => all('SELECT ms.module_id, s.name FROM module_subjects ms JOIN subjects s ON s.id=ms.subject_id'));
      if (subj.length) { const by = {}; for (const r of subj) (by[r.module_id] ||= []).push(r.name); out.push('مواد كل موديول: ' + Object.entries(by).map(([m, ss]) => `${(one('SELECT name FROM modules WHERE id=?', Number(m)) || {}).name}: ${ss.join('، ')}`).join(' · ')); }
    });

    /* ---------- الفيدباك ---------- */
    if (P.feedback) tryq(() => { const FB = require('./feedback'); FB.ensure();
      const fbs = all('SELECT * FROM feedback WHERE created_at ' + inW + ' ORDER BY created_at', ...W), c = {}; for (const f of fbs) c[f.category] = (c[f.category] || 0) + 1;
      out.push(`[الفيدباك من الطلبة: ${fbs.length}] ` + Object.entries(FB.CAT).map(([k, l]) => `${l} ${c[k] || 0}`).join(' · ') + ` · لسه مفتوح ${fbs.filter(f => f.status !== 'closed' && FB.OPEN.includes(f.category)).length}`);
      out.push('التاريخ | النوع | الدفعة | سجّله | الحالة | الكلام');
      for (const f of fbs.slice(0, 400)) out.push(`${fmt(f.created_at)} | ${FB.CAT[f.category] || f.category} | ${bc(f.batch_id)} | ${nm(f.by)} | ${f.status === 'closed' ? 'اتحل' + (f.resolution ? ': ' + cut(f.resolution, 80) : '') : FB.OPEN.includes(f.category) ? 'مفتوح' : '—'} | ${cut(FB.preview(f), 220)}`);
    });

    /* ---------- المواد والإجازات ---------- */
    if (P.subjects) {
      out.push('[المواد] المادة | دكاترة معتمدين (المستوى) | طلبات مستنية');
      for (const s of all('SELECT * FROM subjects WHERE active=1 ORDER BY name')) {
        const ds = all("SELECT ds.*, u.name FROM doctor_subjects ds JOIN users u ON u.id=ds.doctor_id WHERE ds.subject_id=? AND u.active=1", s.id);
        const ok = ds.filter(d => d.status === 'approved');
        out.push(`${s.name} | ${ok.length ? ok.map(d => `${d.name}${(d.staff_level || d.level) ? ` (${d.staff_level || d.level})` : ''}`).join('، ') : '⚠️ مفيش'} | ${ds.filter(d => d.status === 'pending').length}`);
      }
      const lv = tryq(() => all('SELECT * FROM leave_requests WHERE created_at ' + inW + ' OR (from_day<=? AND to_day>=?) ORDER BY from_day', ...W, L.dayStr(w.to - 1), L.dayStr(w.from)));
      out.push(`[الإجازات وتقليل الريت: ${lv.length}] الدكتور | النوع | من → إلى | الريت وقتها | السبب | الحالة | قرار`);
      for (const r of lv) out.push(`${nm(r.doctor_id)} | ${r.kind === 'cap' ? 'تقليل ريت' : 'إجازة'} | ${r.from_day} → ${r.to_day} | ${r.cap ?? '—'} | ${cut(r.reason, 80) || '—'} | ${({ pending: 'مستنية', approved: 'اتوافق', rejected: 'اترفض', cancelled: 'اتلغت' })[r.status] || r.status} | ${r.decided_by ? nm(r.decided_by) : '—'}${r.note ? ': ' + cut(r.note, 60) : ''}`);
      const sus = all('SELECT d.*, u.name FROM doctors d JOIN users u ON u.id=d.user_id WHERE d.suspended=1');
      if (sus.length) out.push('دكاترة متعلّقين: ' + sus.map(d => `${d.name} (${cut(d.suspend_reason, 60)}، من ${fmt(d.suspended_at)})`).join(' · '));
      const dn = tryq(() => all('SELECT * FROM doctor_notes WHERE created_at ' + inW + ' ORDER BY created_at', ...W));
      if (dn.length) out.push('ملاحظات الفريق على الدكاترة: ' + dn.slice(0, 80).map(n => `${nm(n.doctor_id)} — ${nm(n.by)}: ${cut(n.body, 120)}`).join(' · '));
    }

    /* ---------- الفريق: مهام اليوم والتقارير والشيفت ---------- */
    if (P.team) {
      out.push('[الفريق] الاسم | الوظيفة | مربوط بالبوت | من إمتى');
      for (const u of all("SELECT id, name, role, tg_id, created_at FROM users WHERE active=1 AND owner_id IS NULL AND role<>'doctor' ORDER BY role, name")) out.push(`${u.name} | ${ROLE[u.role] || u.role} | ${u.tg_id ? 'آه' : 'لأ'} | ${L.dayStr(u.created_at || 0)}`);
      const ck = tryq(() => all('SELECT * FROM checklist WHERE done_at ' + inW + ' OR period>=? ORDER BY period', ...W, L.dayStr(w.from)));
      if (ck.length) { const by = {}; for (const c of ck) { const k = c.user_id; (by[k] ||= { done: 0, all: 0, noted: 0, notes: [] }); by[k].all++; if (c.done) by[k].done++; if (c.note) { by[k].noted++; if (by[k].notes.length < 12) by[k].notes.push(`${c.period} ${c.item}: ${cut(c.note, 90)}`); } }
        out.push('[مهام اليوم (التشيك ليست)] الاسم | اتعمل/المطلوب | بملاحظة | أمثلة من الملاحظات');
        for (const [uid, x] of Object.entries(by)) out.push(`${nm(Number(uid))} | ${x.done}/${x.all} (${pct(x.done, x.all)}) | ${x.noted} | ${x.notes.join(' / ')}`); }
      const sc = tryq(() => all('SELECT * FROM sup_checks WHERE at ' + inW, ...W)); if (sc.length) out.push(`مراجعات المشرفين للداشبورد: ${sc.length} — ` + Object.entries(sc.reduce((m, x) => ((m[x.user_id] = (m[x.user_id] || 0) + 1), m), {})).map(([u, n]) => `${nm(Number(u))} ${n}`).join(' · '));
      const rp = tryq(() => all('SELECT * FROM reports WHERE created_at ' + inW + ' ORDER BY created_at', ...W));
      out.push(`[التقارير اليومية: ${rp.length}]`); for (const r of rp.slice(0, 120)) out.push(`${r.day} ${nm(r.user_id)}: ${cut(r.body, 400)}`);
      const sn = tryq(() => all('SELECT * FROM shift_notes WHERE created_at ' + inW + ' ORDER BY created_at', ...W));
      if (sn.length) { out.push(`[ملاحظات الشيفت: ${sn.length}]`); for (const s of sn.slice(0, 80)) out.push(`${fmt(s.created_at)} ${nm(s.user_id)}: ${cut(s.body, 200)}`); }
      const msgs = tryq(() => one('SELECT COUNT(*) n FROM messages WHERE created_at ' + inW, ...W).n, 0); out.push(`رسايل المحادثات الداخلية في الفترة: ${msgs}`);
      const bcs = tryq(() => all('SELECT * FROM broadcasts WHERE at ' + inW + ' ORDER BY at', ...W)); if (bcs.length) out.push('رسايل جماعية: ' + bcs.map(b => `${fmt(b.at)} ${b.kind === 'leaders' ? 'لليدرز' : 'للفريق'} (${b.sent}/${b.total}): ${cut(b.text, 80)}`).join(' · '));
    }

    /* ---------- الترتيب ---------- */
    if (P.ranking && hooks.rankings) tryq(() => { const mon = L.dayStr(w.to - 1).slice(0, 7), r = hooks.rankings(mon) || {};
      out.push(`[الترتيب ${mon}]`);
      for (const [role, list] of Object.entries(r)) if (Array.isArray(list) && list.length) out.push(`${ROLE[role] || role}: ` + list.map(x => `${x.rank ?? ''}. ${x.name} ${x.score ?? x.total ?? ''}`).join(' · '));
    });

    /* ---------- الحسابات ---------- */
    if (P.finance) {
      const st = all('SELECT * FROM settlements WHERE created_at ' + inW + ' ORDER BY created_at', ...W);
      out.push(`[الحسابات: ${st.length} تقفيلة] الاسم | النوع | الفترة | الإجمالي | بونص | خصومات | الصافي | اتدفع`);
      for (const s of st) out.push(`${nm(s.user_id)} | ${s.kind || '—'} | ${s.period || '—'} | ${s.gross} | ${s.bonus} | ${s.deductions} | ${s.net} | ${s.paid_at ? fmt(s.paid_at) : 'لسه'}`);
      const unpaid = all('SELECT * FROM settlements WHERE paid_at IS NULL'); if (unpaid.length) out.push(`حسابات متقفلة ولسه مادفعتش: ${unpaid.length} بإجمالي ${unpaid.reduce((s, x) => s + (x.net || 0), 0)} — ` + unpaid.slice(0, 40).map(s => `${nm(s.user_id)} ${s.net}`).join(' · '));
      const pen = all('SELECT * FROM penalties WHERE created_at ' + inW + ' ORDER BY created_at', ...W);
      out.push(`[العقوبات والقرارات: ${pen.length}] الاسم | السبب | النوع | المبلغ | الحالة | اقترحها | اعتراض`);
      for (const p of pen.slice(0, 400)) out.push(`${nm(p.user_id)} | ${cut(p.reason, 110)} | ${p.kind} | ${p.amount || (p.pct ? p.pct + '%' : 0)} | ${({ proposed: 'مقترحة', approved: 'اتعتمدت', rejected: 'اترفضت', objected: 'عليها اعتراض' })[p.status] || p.status} | ${p.auto_key ? 'تلقائي' : nm(p.proposed_by)} | ${p.objection ? cut(p.objection, 80) + (p.reply ? ' ← الرد: ' + cut(p.reply, 60) : '') : '—'}`);
      const bo = all('SELECT * FROM bonuses WHERE created_at ' + inW, ...W), ex = all('SELECT * FROM extra_pay WHERE created_at ' + inW, ...W);
      if (bo.length) out.push('بونص: ' + bo.map(b => `${nm(b.user_id)} ${b.amount} (${cut(b.note, 50)})`).join(' · '));
      if (ex.length) out.push('مستحقات إضافية: ' + ex.map(b => `${nm(b.user_id)} ${b.amount} (${cut(b.note, 50)})`).join(' · '));
      const sal = all("SELECT name, role, salary FROM users WHERE active=1 AND owner_id IS NULL AND role<>'doctor' AND salary>0"); if (sal.length) out.push('المرتبات: ' + sal.map(s => `${s.name} (${ROLE[s.role]}) ${s.salary}`).join(' · ') + ` · الإجمالي ${sal.reduce((s, x) => s + x.salary, 0)}`);
      const pr = all("SELECT u.name, d.price_theory, d.price_practical, d.price_revision, d.capacity FROM doctors d JOIN users u ON u.id=d.user_id WHERE u.active=1"); if (pr.length) out.push('أسعار الدكاترة (نظري/عملي/مراجعة · الريت اليومي): ' + pr.map(d => `${d.name} ${d.price_theory ?? '-'}/${d.price_practical ?? '-'}/${d.price_revision ?? '-'} · ${d.capacity ?? '-'}`).join(' · '));
      const tr = tryq(() => all('SELECT * FROM transfer_msgs WHERE created_at ' + inW, ...W)); if (tr.length) out.push(`تحويلات اتبعتت: ${tr.length} · اتأكد استلامها ${tr.filter(t => t.confirmed_at).length} · فيها مشكلة ${tr.filter(t => t.problem).length}`);
    }

    /* ---------- الاشتراكات ---------- */
    if (P.subs) {
      out.push('[الاشتراكات] الدفعة | الجامعة | المتوقع | أول قراءة في الفترة | آخر قراءة | الفرق | آخر تحديث');
      try { const nx = all("SELECT b.code, m.name, s.subs, s.paid, s.free, s.new_y, s.overdue, s.error, s.at FROM module_subs s JOIN modules m ON m.id=s.module_id JOIN batches b ON b.id=m.batch_id WHERE b.active=1 AND m.nerdio_ok=1 AND s.course_id=m.nerdio_course_id ORDER BY b.code, m.ord"); // v2.46.12 from Nerdio, every day
        if (nx.length) { out.push('[مشتركين نيرديو لكل موديول، بيتحدث كل يوم] الدفعة | الموديول | مشتركين | مدفوع | مجاني | جداد امبارح | قسط متأخر'); for (const x of nx) out.push(x.error ? `${x.code} | ${x.name} | ⚠️ ${x.error}` : `${x.code} | ${x.name} | ${x.subs} | ${x.paid} | ${x.free} | ${x.new_y} | ${x.overdue}${!x.subs ? ' ⚠️ ولا طالب: راجع ربط الكورس' : ''}`); } } catch { /* */ }
      for (const b of Object.values(batches).filter(b => b.active)) {
        const r = all('SELECT * FROM subs WHERE batch_id=? AND day BETWEEN ? AND ? ORDER BY day, id', b.id, L.dayStr(w.from), L.dayStr(w.to - 1)), lastAll = one('SELECT * FROM subs WHERE batch_id=? ORDER BY day DESC, id DESC', b.id);
        out.push(`${b.code} | ${b.uni} ${b.year} | ${b.expected_subs || '—'} | ${r[0] ? r[0].count + ' (' + r[0].day + ')' : '—'} | ${r.length ? r[r.length - 1].count + ' (' + r[r.length - 1].day + ')' : lastAll ? lastAll.count + ' (' + lastAll.day + ')' : '—'} | ${r.length > 1 ? r[r.length - 1].count - r[0].count : '—'} | ${lastAll ? lastAll.day + ' ' + nm(lastAll.by) : 'عمره ما اتسجل'}`);
      }
    }

    /* ---------- الميتنجات ---------- */
    if (P.meetings) tryq(() => { require('./meetings').ensure();
      const occ = all('SELECT o.*, m.title, m.kind FROM meeting_occ o JOIN meetings m ON m.id=o.meeting_id WHERE o.start_at ' + inW + ' ORDER BY o.start_at', ...W);
      out.push(`[الميتنجات: ${occ.length}] الميعاد | الميتنج | اللينك اتبعت | المدعوين | حضروا | مين ماحضرش`);
      for (const o of occ) { const at = all('SELECT * FROM meeting_att WHERE occ_id=?', o.id), inv = tryq(() => require('./meetings').invitees(one('SELECT * FROM meetings WHERE id=?', o.meeting_id)), []);
        const came = new Set(at.filter(x => x.joined_at || x.opened_at).map(x => x.user_id));
        out.push(`${fmt(o.start_at)} | ${o.title} | ${o.cancelled ? 'اتلغى' : o.link ? 'آه' : 'لأ'} | ${inv.length || '—'} | ${came.size} | ${inv.filter(i => !came.has(i)).map(nm).join('، ') || '—'}`); }
    });

    /* ---------- الإعدادات ---------- */
    if (P.settings) {
      const keep = ['brand', 'report_time', 'backup_time', 'score_level', 'deadline_hours', 'timing', 'timing_users', 'score_weights', 'auto_pen', 'cs_remind_hours', 'cs_autoclose_hours', 'remind_before_hours', 'upload_alert_minutes', 'send_alert_minutes'];
      out.push('[الإعدادات المهمة]');
      for (const r of all('SELECT key, value FROM settings')) if (keep.includes(r.key)) out.push(`${r.key}: ${cut(r.value, 600)}`);
    }

    /* ---------- سجل النشاط ---------- */
    if (P.audit) {
      const au = all('SELECT user_id, action, COUNT(*) n FROM audit WHERE at ' + inW + ' GROUP BY user_id, action', ...W), by = {};
      for (const r of au) (by[r.user_id] ||= []).push(r);
      out.push('[سجل النشاط: مين عمل إيه في الفترة] الاسم | عدد الحركات | أكتر حاجات عملها');
      for (const [uid, rs] of Object.entries(by).sort((a, b) => b[1].reduce((s, x) => s + x.n, 0) - a[1].reduce((s, x) => s + x.n, 0))) out.push(`${nm(Number(uid))} (${ROLE[(users[uid] || {}).role] || ''}) | ${rs.reduce((s, x) => s + x.n, 0)} | ${rs.sort((a, b) => b.n - a.n).slice(0, 6).map(x => `${x.action} ${x.n}`).join('، ')}`);
      const days = all("SELECT user_id, COUNT(DISTINCT date(at/1000,'unixepoch')) d FROM audit WHERE action='login' AND at " + inW + ' GROUP BY user_id', ...W);
      if (days.length) out.push('أيام دخول اللوحة: ' + days.map(x => `${nm(x.user_id)} ${x.d}`).join(' · '));
    }
  });
  return out;
}
module.exports = { sections, noPhones };
