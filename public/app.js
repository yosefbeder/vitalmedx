'use strict';
{
/* ================= helpers ================= */
const $ = s => document.querySelector(s);
// every number in English digits (typed or shown): ٠١٢٣ / ۰۱۲۳ → 0123
const toEn = s => String(s ?? '').replace(/[\u0660-\u0669]/g, d => d.charCodeAt(0) - 0x660).replace(/[\u06F0-\u06F9]/g, d => d.charCodeAt(0) - 0x6F0).replace(/\u066B/g, '.').replace(/\u066C/g, ',');
document.addEventListener('input', e => {
  const el = e.target; if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || el.type === 'password') return;
  const v = toEn(el.value); if (v === el.value) return; const p = el.selectionStart; el.value = v; try { el.setSelectionRange(p, p); } catch {}
}, true);
// number boxes accept Arabic digits too (a type=number box drops them), so they become text boxes with a number keyboard
const fixNum = root => root.querySelectorAll && root.querySelectorAll('input[type=number]').forEach(i => { i.type = 'text'; i.inputMode = i.step && !/\./.test(i.step) && i.step !== 'any' ? 'numeric' : 'decimal'; i.dir = 'ltr'; i.autocomplete = 'off'; });
new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => n.nodeType === 1 && fixNum(n.parentNode || n)))).observe(document.documentElement, { childList: true, subtree: true });
const esc = s => toEn(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const H = 36e5;
const fmt = t => { if (!t) return '—'; const d = new Date(t); return d.toLocaleString('en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }); };
const dur = ms => { if (ms == null || isNaN(ms)) return '—'; ms = Math.max(0, ms); const h = Math.floor(ms / H), m = Math.floor(ms % H / 6e4); return h >= 48 ? `${Math.floor(h / 24)} يوم ${h % 24}س` : h ? `${h}س ${m}د` : `${m}د`; };
const money = n => (Math.round((n || 0) * 100) / 100).toLocaleString('en-US');
const pct = x => Math.round((x || 0) * 100) + '%';
const confetti = () => { if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; const cs = getComputedStyle(document.body), c = ['--p', '--hi', '--side1', '--hero3', '--ok'].map(v => cs.getPropertyValue(v).trim() || '#d4a537');
  for (let i = 0; i < 40; i++) { const e = document.createElement('i'); e.className = 'confetti'; e.style.left = Math.random() * 100 + 'vw'; e.style.background = c[i % c.length]; e.style.animationDelay = Math.random() * .5 + 's'; document.body.appendChild(e); setTimeout(() => e.remove(), 2600); } };
const myWork = async () => { if (ME.owner) return ''; try { const r = await api('GET', '/api/my-work'); return `<details class="panel" ${r.text ? 'open' : ''}><summary><b>📋 شغلك دلوقتي</b>${r.text ? '' : ' <span class="mut">· مفيش حاجة مستنياك ✨</span>'}</summary>${r.text ? `<div style="line-height:1.85;margin-top:8px">${r.text.split('\n').slice(2, -2).map(l => l.trim() ? `<div style="white-space:pre-wrap">${esc(l)}</div>` : '<div style="height:8px"></div>').join('')}</div>` : ''}</details>`; } catch { return ''; } };
const hello = (sub = '', ring = null) => { const h = new Date().getHours(), [g, em] = h < 12 ? ['صباح الخير', '☀️'] : h < 18 ? ['يومك سعيد', '🌤️'] : ['مساء الخير', '🌙'];
  const C = 163.4, v = ring == null ? null : Math.max(0, Math.min(100, Math.round(ring.v)));
  const rg = v == null ? `<span class="em">${em}</span>` : `<div class="ringw" title="${esc(ring.l)}"><svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true"><circle cx="32" cy="32" r="26" class="rbg"/><circle cx="32" cy="32" r="26" class="ring${v < 70 ? ' low' : ''}" stroke-dasharray="${C}" stroke-dashoffset="${CALM() ? C * (1 - v / 100) : C}" data-to="${C * (1 - v / 100)}" transform="rotate(-90 32 32)"/></svg><b class="ringn">${v}%</b></div>`;
  return `<div class="hello">${rg}<div><b>${v != null ? em + ' ' : ''}${g} يا ${esc(/^د\.?$/.test((ME.name || '').split(' ')[0]) ? (ME.name || '').split(' ').slice(0, 2).join(' ') : (ME.name || '').split(' ')[0])}</b>${sub ? `<div class="mut">${sub}</div>` : ''}${v != null ? `<div class="mut" style="font-size:12px">${esc(ring.l)}</div>` : ''}</div></div>`; };
let lastToast = 0;
const toast = m => { lastToast = Date.now(); if (/اتسلم|^اتقفل|اتحل|الرد اتبعت|التقرير اترفع|كل المهام/.test(m)) confetti(); const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2800); };
const opts = (list, sel, all) => (all != null ? `<option value="">${esc(all)}</option>` : '') + list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(sel ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('');
/* ---------- v2.31 quick search ---------- */
(() => { let tm, seq = 0, items = [], sel = -1;
  const box = () => $('#qsres'), close = () => { if (box()) { box().hidden = true; sel = -1; } };
  const draw = () => { const b = box(); b.hidden = false; b.innerHTML = items.length ? items.map((x, i) => `<button type="button" data-qsi="${i}" class="${i === sel ? 'on' : ''}"><span class="qi">${x.icon}</span><span><b>${esc(x.title)}</b><small>${esc(x.sub || '')}</small></span></button>`).join('') : '<div class="qe">مفيش نتايج</div>'; };
  const pick = x => { close(); $('#qsin').value = ''; $('#qsin').blur(); if (x.kind === 'lec') openLecture(x.id); else if (x.kind === 'tk') openTicket(x.id); else if (x.kind === 'doc') openDoctor(x.id); else if (x.go) location.hash = x.go; };
  document.addEventListener('input', e => { if (e.target.id !== 'qsin') return; clearTimeout(tm); const v = e.target.value.trim(); if (v.length < 2 && !/^#?\d+$/.test(v)) return close();
    tm = setTimeout(async () => { const my = ++seq; try { const r = await api('GET', '/api/search?q=' + encodeURIComponent(v)); if (my !== seq) return; items = r; sel = r.length ? 0 : -1; draw(); } catch {} }, 220); });
  document.addEventListener('keydown', e => { if (e.target.id !== 'qsin' || !box() || box().hidden) return; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, Math.min(items.length - 1, sel + (e.key === 'ArrowDown' ? 1 : -1))); draw(); } else if (e.key === 'Enter' && items[sel]) { e.preventDefault(); pick(items[sel]); } else if (e.key === 'Escape') close(); });
  document.addEventListener('click', e => { const b = e.target.closest('[data-qsi]'); if (b) { pick(items[Number(b.dataset.qsi)]); return; } if (!e.target.closest('#qs')) close(); });
  document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && $('#qsin') && !$('#qs').hidden) { e.preventDefault(); $('#qsin').focus(); } });
})();
/* ---------- v2.31 every table → Excel ---------- */
const tableRows = t => [...t.querySelectorAll('tr')].filter(r => !r.closest('table') || r.closest('table') === t).map(r => [...r.children].filter(c => /^T[HD]$/.test(c.tagName)).map(c => { const x = c.cloneNode(true); x.querySelectorAll('button,select,input,textarea,.xl').forEach(e => e.remove()); return x.innerText.replace(/\s+/g, ' ').trim(); })).filter(r => r.some(Boolean));
async function exportTable(t, name) {
  const rows = tableRows(t); if (rows.length < 2) return toast('الجدول فاضي');
  const r = await fetch('/api/export/xlsx', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'vm' }, body: JSON.stringify({ name, rows }) });
  if (!r.ok) return toast('مقدرناش نعمل الملف');
  const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = `${name} ${new Date().toISOString().slice(0, 10)}.xlsx`; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); toast('ملف الإكسل نزل ✓');
}
const addXl = root => { (root || document).querySelectorAll('#main table:not([data-xl]), dialog table:not([data-xl])').forEach(t => { t.dataset.xl = '1'; if (t.querySelectorAll('tr').length < 3 || t.closest('.noxl')) return;
  const head = (t.closest('section,.panel,dialog')?.querySelector('h2,h3,b') || $('#crumb'))?.textContent?.trim().slice(0, 40) || 'جدول';
  const b = document.createElement('button'); b.type = 'button'; b.className = 'btn g sm xl'; b.textContent = '⬇️ Excel'; b.title = 'نزّل الجدول ده إكسل'; b.onclick = () => exportTable(t, head);
  const w = document.createElement('div'); w.className = 'row'; w.style.cssText = 'justify-content:flex-end;margin:4px 0'; w.append(b); t.before(w); }); };
new MutationObserver(() => { clearTimeout(addXl.h); addXl.h = setTimeout(() => addXl(), 120); }).observe(document.documentElement, { childList: true, subtree: true });
/* ---------- icons (inline, no libraries) ---------- */
const IP = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z', school: 'M2 9l10-5 10 5-10 5zM6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5', video: 'M3 6h12v12H3zM15 10l6-3v10l-6-3', help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01',
  stetho: 'M6 3v6a4 4 0 0 0 8 0V3M10 13v3a4 4 0 0 0 8 0v-2M18 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4', users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6', trophy: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H4v1a4 4 0 0 0 4 4M16 6h4v1a4 4 0 0 1-4 4M12 13v4M8 21h8M10 17h4v4h-4z',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2', scale: 'M12 3v18M7 21h10M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z', wallet: 'M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7l12-4v4M17 14h.01', userplus: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M19 8v6M16 11h6',
  list: 'M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01', gear: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4', chat: 'M4 5h16v11H9l-5 4z', user: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21v-1a8 8 0 0 1 16 0v1', building: 'M4 21V5l8-3 8 3v16M2 21h20M9 21v-5h6v5M8 8h.01M12 8h.01M16 8h.01M8 12h.01M12 12h.01M16 12h.01',
  book: 'M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z', calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  compass: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15.5 8.5l-2 5-5 2 2-5z', check: 'M4 12l5 5L20 6', clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2', send: 'M3 11l18-8-8 18-2-8z', upload: 'M12 16V4M7 9l5-5 5 5M4 20h16', alert: 'M12 3l10 18H2zM12 10v4M12 17h.01', star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-3-5.5 3 1-6.2L3 9.6l6.2-.9z', cash: 'M2 6h20v12H2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 12h.01M18 12h.01', file: 'M6 2h9l5 5v15H6zM14 2v6h6',
};
const ico = (k, cls = 'ic') => IP[k] ? `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${IP[k]}"/></svg>` : '';
const NAV_IC = { home: 'home', unis: 'school', lectures: 'video', tickets: 'help', doctors: 'stetho', team: 'users', ranking: 'trophy', reports: 'chart', penalties: 'scale', finance: 'wallet', subs: 'userplus', audit: 'list', settings: 'gear', chats: 'chat', account: 'user', academies: 'building', overseer: 'compass', subjects: 'book', mysubjects: 'book', leaves: 'calendar', meetings: 'calendar', checklist: 'check', myq: 'help' };
const KPI_IC = [[/متأخر|عدّت/, 'clock'], [/مشاكل|مشكلة/, 'alert'], [/فيديو/, 'video'], [/أسئلة|سؤال/, 'help'], [/اترفع|رفع/, 'upload'], [/اتبعت|المرسلة/, 'send'], [/تقييم|التزام/, 'star'], [/ج$|إجمالي|بونص|خصوم|مستحق|الأساسي|المحاضرات$|صافي|الصافي/, 'cash'], [/سلّم|اتسلم/, 'check'], [/محاضر/, 'file']];
const kpiIc = l => { const m = KPI_IC.find(([re]) => re.test(l)); return m ? ico(m[1], 'kic') : ''; };
/* ---------- motion ---------- */
const CALM = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function countUp(el) {
  const t = el.textContent.trim(), m = /^([^\d-]*)(-?[\d,]*\.?\d+)(.*)$/.exec(t); if (!m || el.dataset.cu) return; el.dataset.cu = 1;
  const target = Number(m[2].replace(/,/g, '')); if (!isFinite(target) || target === 0) return;
  const dec = (m[2].split('.')[1] || '').length, comma = m[2].includes(','), fmt = v => { const x = dec ? v.toFixed(dec) : String(Math.round(v)); return m[1] + (comma || Math.abs(target) >= 1000 ? Number(x).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : x) + m[3]; };
  const t0 = performance.now(), D = 900 + Math.min(500, Math.log10(Math.abs(target) + 1) * 150);
  el.textContent = fmt(0); (function f(now) { const p = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - p, 3); el.textContent = p < 1 ? fmt(target * e) : t; if (p < 1) requestAnimationFrame(f); })(t0);
}
function animateIn(root) {
  if (!root || CALM()) return;
  root.querySelectorAll('.kpi b, .hello .ringn, .row.sp > b').forEach(countUp);
  const r = root.querySelector('.hello .ring'); if (r) requestAnimationFrame(() => requestAnimationFrame(() => r.style.strokeDashoffset = r.dataset.to));
}
const skeleton = () => `<div class="sk" style="height:84px;margin-bottom:16px"></div><div class="kpis">${'<div class="sk" style="height:86px"></div>'.repeat(4)}</div><div class="grid2"><div class="sk" style="height:220px"></div><div class="sk" style="height:220px"></div></div>`;
const kpi = (n, l, bad, key) => `<div class="kpi${bad ? ' bad' : ''}${key ? ' click' : ''}"${key ? ` data-kk="${key}" role="button" tabindex="0" title="اضغط عشان تشوفهم"` : ''}>${kpiIc(l)}<b>${esc(n)}</b><span>${esc(l)}${key && Number(n) ? ' ‹' : ''}</span></div>`;
const ST_L = { late: ['متأخرة', 'bad'], progress: ['قيد التنفيذ', 'pd'], upload: ['مستنية رفع', 'warn'], review: ['مستنية اعتماد', 'rv'], done: ['خلصت', 'ok'] };
document.addEventListener('click', async e => { const k = e.target.closest('[data-kk]'); if (!k) return; const label = k.querySelector('span').textContent.replace(' ‹', ''), its = await api('GET', '/api/home/list?k=' + k.dataset.kk);
  modal(`<b>${esc(label)} (${its.length})</b>`, its.length ? `<table class="stack"><thead><tr><th>${its[0].type === 'lecture' ? 'المحاضرة' : 'السؤال / المشكلة'}</th><th>عند مين</th><th>الدفعة</th><th>${k.dataset.kk === 'lateNow' ? 'متأخرة' : its[0].type === 'lecture' ? 'اتبعتت' : 'من'}</th></tr></thead><tbody>${its.map(x => `<tr class="click" ${x.type === 'lecture' ? `data-lec="${x.id}"` : `data-tk="${x.id}"`}><td><b>${esc(x.title)}</b>${x.body ? `<div class="mut">${esc(x.body)}</div>` : ''}${x.state && ST_L[x.state] ? ' ' + pill(...ST_L[x.state]) : ''}</td><td>${esc(x.who)}${x.coord ? `<div class="mut">المسؤول: ${esc(x.coord)}</div>` : ''}</td><td dir="ltr">${esc(x.batch)}</td><td class="${x.late_ms ? 'red' : ''}">${x.late_ms ? dur(x.late_ms) : x.age_ms ? dur(x.age_ms) : fmt(x.at)}</td></tr>`).join('')}</tbody></table><p class="mut">اضغط على أي سطر عشان تفتحه.</p>` : empty('مفيش حاجة هنا ✓')); });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-kk]')) e.target.click(); });
const meter = (l, v, max, txt) => `<div class="meter"><span>${l}</span><div><i style="width:${max ? Math.max(0, Math.min(100, v / max * 100)) : 0}%"></i></div><b class="n">${esc(txt ?? v)}</b></div>`;
const pill = (t, c) => `<span class="p ${c}">${esc(t)}</span>`;
const empty = t => `<div class="empty">${esc(t)}</div>`;
/* v2.31 undo: deletes and status changes wait 5 seconds with «تراجع» before they reach the server */
const UNDO_MS = 5000;
function undoLabel(method, url, body) {
  if (body instanceof FormData || /\/api\/(login|logout|forgot|claude|export|search|threads|seen)/.test(url)) return null;
  if (method === 'DELETE') return 'هيتمسح';
  if (!body || typeof body !== 'object') return null;
  const a = String(body.action || '');
  if (/^(delete|remove|close|deliver|return|approve|reject|cancel|suspend|stop|archive|ban|done|dup|reused)$/.test(a)) return ({ delete: 'هيتمسح', remove: 'هيتشال', close: 'هيتقفل', deliver: 'هيتقفل (اتبعت للطالب)', return: 'هيرجع لخدمة العملاء', approve: 'هيتعتمد', reject: 'هيترفض', cancel: 'هيتلغي', suspend: 'هيتعلّق', stop: 'هيتوقف', archive: 'هيتأرشف', ban: 'هيتمنع', done: 'هيتعلّم خلص', dup: 'هيتعلّم متكرر', reused: 'هيتعلّم مش متغير' })[a];
  if (method === 'PATCH' && 'active' in body && !Number(body.active)) return 'الحساب هيتوقف';
  if ('status' in body && (method === 'PATCH' || /\/status$/.test(url))) return 'الحالة هتتغير';
  if ('suspended' in body && Number(body.suspended)) return 'هيتعلّق';
  return null;
}
let undoCur = null;
function waitUndo(label) {
  if (undoCur) undoCur.go(); // a second action: the first one is saved now
  return new Promise((resolve, reject) => {
    const el = document.createElement('div'); el.className = 'undo'; el.setAttribute('role', 'status');
    el.innerHTML = `<span>⏳ ${esc(label)} خلال 5 ثواني</span><button type="button">↩️ تراجع</button><i class="ub"></i>`;
    (document.querySelector('dialog[open]') || document.body).append(el);
    const done = () => { clearTimeout(t); el.remove(); if (undoCur === me) undoCur = null; };
    const me = { go: () => { done(); resolve(); } };
    const t = setTimeout(me.go, UNDO_MS);
    el.querySelector('button').onclick = () => { done(); toast('اتراجعنا ✓ محصلش أي تغيير'); reject(Object.assign(new Error('undone'), { undone: true, status: 0 })); };
    undoCur = me;
  });
}
addEventListener('pagehide', () => { if (undoCur) undoCur.go(); });
window.VM = { api: (...a) => api(...a) }; // for testing in the browser
addEventListener('unhandledrejection', e => { if (e.reason && e.reason.undone) e.preventDefault(); });
async function api(method, url, body) {
  const lbl = undoLabel(method, url, body); if (lbl) await waitUndo(lbl);
  const o = { method, headers: { 'x-requested-with': 'vm' } }; if (lbl && !(body && JSON.stringify(body).length > 60000)) o.keepalive = true;
  if (body instanceof FormData) o.body = body; else if (body) { o.headers['content-type'] = 'application/json'; o.body = JSON.stringify(body); }
  const r = await fetch(url, o); let j = {}; try { j = await r.json(); } catch {}
  if (r.status === 401 && url !== '/api/login') { showLogin(); throw new Error(j.error || 'سجل دخول'); }
  if (!r.ok) { if (r.status !== 409) toast(j.error || 'حصل خطأ'); throw Object.assign(new Error(j.error || 'error'), { status: r.status }); }
  if (method !== 'GET' && !/\/(seen|login|logout)$|\/api\/threads\//.test(url)) afterSave();
  return j;
}
// professional saving: a form submitted in a window → once saved the window closes, «اتحفظ ✓», the page and counters refresh
let saveForm = null, saveTimer = null;
document.addEventListener('submit', e => { const f = e.target; saveForm = f.closest('#dlg') && !f.hasAttribute('data-keep') ? f : null; }, true);
function afterSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const f = saveForm; saveForm = null;
    if (f && dlg.open && document.contains(f)) { dlg.close(); if (Date.now() - lastToast > 1500) toast('اتحفظ ✓'); if (ME) render(); }
    if (ME) { refreshThreads(); refreshBell(); }
  }, 250);
}
const dlg = $('#dlg');
const modal = (title, body) => { $('#dlgc').innerHTML = `<div class="dh"><div>${title}</div><button class="btn g sm" data-close>إغلاق</button></div><div class="db">${body}</div>`; if (!dlg.open) dlg.showModal(); };
dlg.addEventListener('click', e => { if (e.target.closest('[data-close]') || e.target === dlg) dlg.close(); });
new MutationObserver(() => { for (const c of document.querySelectorAll('.stack td:not([data-l])')) { let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan; c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || ''; } }).observe(document, { childList: true, subtree: true });

/* ================= state ================= */
let ME = null, view = 'home', cache = {};
const ROLE = { admin: 'مدير الأكاديمية', supervisor: 'مشرف', coordinator: 'مسؤول دفعة', cs: 'خدمة عملاء', doctor: 'دكتور' };
const NAV = {
  admin: [['home', 'لوحة التحكم'], ['auto', 'فريق المتابعة'], ['plans', '📅 جداول المذاكرة'], ['unis', 'الجامعات'], ['lectures', 'المحاضرات'], ['files', 'الملفات المرسلة'], ['checklist', 'سجل المهام'], ['leaders', 'الليدرز والملفات'], ['exams', 'الامتحانات'], ['tickets', 'الأسئلة والمشاكل'], ['doctors', 'الدكاترة'], ['subjects', 'المواد'], ['leaves', 'الإجازات'], ['team', 'الفريق'], ['ranking', 'الترتيب'], ['reports', 'التقارير'], ['penalties', 'العقوبات'], ['finance', 'الحسابات'], ['subs', 'الاشتراكات'], ['audit', 'سجل العمليات'], ['settings', 'الإعدادات'], ['meetings', 'الميتنجات'], ['chats', 'المحادثات'], ['account', 'حسابي']],
  supervisor: [['home', 'لوحة التحكم'], ['auto', 'فريق المتابعة'], ['plans', '📅 جداول المذاكرة'], ['checklist', 'مهام اليوم'], ['unis', 'دفعاتي'], ['lectures', 'المحاضرات'], ['files', 'الملفات المرسلة'], ['leaders', 'الليدرز والملفات'], ['exams', 'الامتحانات'], ['tickets', 'الأسئلة والمشاكل'], ['doctors', 'الدكاترة'], ['subjects', 'المواد'], ['leaves', 'الإجازات'], ['team', 'التيم'], ['reports', 'التقرير اليومي'], ['penalties', 'العقوبات'], ['meetings', 'الميتنجات'], ['chats', 'المحادثات'], ['account', 'حسابي']],
  coordinator: [['home', 'لوحة التحكم'], ['auto', 'خدمات الطلبة'], ['plans', '📅 جداول المذاكرة'], ['checklist', 'مهام اليوم'], ['leaders', 'ملفات الليدرز'], ['lectures', 'المحاضرات'], ['exams', 'الامتحانات'], ['tickets', 'الأسئلة والمشاكل'], ['unis', 'دفعاتي'], ['doctors', 'الدكاترة'], ['penalties', 'العقوبات'], ['meetings', 'الميتنجات'], ['chats', 'المحادثات'], ['account', 'حسابي']],
  cs: [['tickets', 'التذاكر'], ['leaders', 'المحاضرات والليدرز'], ['subs', 'الاشتراكات'], ['meetings', 'الميتنجات'], ['chats', 'المحادثات'], ['account', 'حسابي']],
  doctor: [['home', 'مهامي'], ['myq', 'الأسئلة'], ['mysubjects', 'موادي'], ['leaves', 'الإجازات'], ['penalties', 'القرارات'], ['meetings', 'الميتنجات'], ['chats', 'المحادثات'], ['account', 'حسابي']],
};
// light / dark mode (button ☀️/🌙; until pressed it follows the phone)
const isDark = () => document.body.classList.contains('dark');
const paintMode = () => { const b = $('#modebtn'); if (b) { b.textContent = isDark() ? '☀️' : '🌙'; b.title = isDark() ? 'الوضع الفاتح' : 'الوضع الغامق'; }
  const tc = document.querySelector('meta[name=theme-color]'); if (tc) tc.content = isDark() ? '#0b0f17' : (getComputedStyle(document.body).getPropertyValue('--side1').trim() || '#1a3363'); };
$('#modebtn').onclick = () => { const d = !isDark(); document.body.classList.toggle('dark', d); try { localStorage.setItem('vm-mode', d ? 'dark' : 'light'); } catch {} paintMode(); };
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => { let m = null; try { m = localStorage.getItem('vm-mode'); } catch {} if (!m) { document.body.classList.toggle('dark', e.matches); paintMode(); } });
paintMode();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
const NAV_EM = { auto: '🗂', leaders: '📥', exams: '📅', files: '📁', fb: '📣', bank: '🏦', claude: '🤖', unibank: '🎓', meetings: '📅', home: '🏠', checklist: '✅', lectures: '🎬', tickets: '❓', myq: '❓', unis: '🎓', doctors: '🩺', subjects: '📚', mysubjects: '📚', leaves: '🗓️', team: '👥', ranking: '🏆', reports: '📊', penalties: '⚖️', finance: '💰', subs: '🧾', chats: '💬', account: '👤', audit: '📜', settings: '⚙️', overseer: '🧭', academies: '🏢' };
const NAV_GR = [['📋 الشغل', ['home', 'auto', 'plans', 'checklist', 'leaders', 'lectures', 'files', 'exams', 'tickets', 'fb', 'myq', 'unis']], ['👥 الفريق', ['doctors', 'bank', 'subjects', 'mysubjects', 'leaves', 'team', 'ranking']], ['💰 المتابعة والحسابات', ['reports', 'penalties', 'finance', 'subs']], ['⚙ عام', ['meetings', 'chats', 'account', 'audit', 'settings']], ['🏢 المنصة', ['claude', 'unibank', 'overseer', 'academies']]];
const navHtml = () => { const items = nav(); return NAV_GR.map(([g, keys]) => { const it = items.filter(([k]) => keys.includes(k)); return it.length ? `<small>${g}</small>` + it.map(([k, l]) => `<a href="#${k}" class="${k === view ? 'on' : ''}"><span class="em">${NAV_EM[k] || '•'}</span><span>${l}</span></a>`).join('') : ''; }).join('') + items.filter(([k]) => !NAV_GR.some(([, ks]) => ks.includes(k))).map(([k, l]) => `<a href="#${k}" class="${k === view ? 'on' : ''}"><span class="em">•</span><span>${l}</span></a>`).join(''); };
const openNav = () => document.body.classList.add('nav-open'), closeNav = () => document.body.classList.remove('nav-open');
$('#menubtn').onclick = openNav; $('#backdrop').onclick = closeNav; addEventListener('keydown', e => { if (e.key === 'Escape') closeNav(); });
$('#nav').addEventListener('click', e => { if (e.target.closest('a')) closeNav(); });
const nav = () => ME.role === 'bankonly' ? [['bank', 'بنك الدكاترة']] : [...NAV[ME.role], ...(ME.owner ? [['overseer', 'المشرف العام'], ['claude', 'Claude'], ['unibank', 'بنك الجامعات'], ['academies', 'الأكاديميات']] : []), ...(ME.bank ? [['bank', 'بنك الدكاترة']] : []), ...(ME.fb ? [['fb', 'الفيدباك']] : [])];
const initials = n => { const w = String(n || '').trim().split(/\s+/), caps = (w[0] || '').replace(/[^A-Z]/g, ''); return w[0] && w[0].length <= 4 ? w[0] : w.length === 1 && caps.length >= 2 ? caps.slice(0, 3) : w.map(x => x[0]).join('').slice(0, 3).toUpperCase(); };
const TY = () => ME.types;
const PRI = { 0: ['غير مهم', 'pd'], 1: ['عادي', 'rv'], 2: ['مهم', 'warn'], 3: ['مهم جداً', 'bad'] };
const ORD = ['', 'الأول', 'التاني', 'التالت', 'الرابع', 'الخامس', 'السادس', 'السابع', 'التامن', 'التاسع', 'العاشر'];
async function rankCard() { try { const r = await api('GET', '/api/myrank'); if (!r.rank) return ''; return `<div class="panel" style="display:flex;gap:14px;align-items:center"><b style="font-size:34px;line-height:1">${r.rank}</b><div><b>إنت ${r.rank <= 10 ? 'في المركز ' + ORD[r.rank] : 'في المركز رقم ' + r.rank}</b><div class="mut">من ${r.of} في نفس دورك · ترتيب شهر ${esc(r.month)}</div></div></div>`; } catch { return ''; } }
const LS = { late: ['متأخرة', 'bad'], progress: ['قيد التنفيذ', 'pd'], review: ['تحت المراجعة', 'rv'], upload: ['مستنية رفع', 'warn'], done: ['مكتملة', 'ok'] };
const FS = { pending: ['قيد التنفيذ', 'pd'], overdue: ['متأخر – لم يُسلَّم', 'bad'], review: ['تحت المراجعة', 'rv'], approved: ['معتمد', 'ok'] };
function fcell(l, k) {
  const st = l[k + '_state'], at = k === 'v' ? l.video_at : l.q_at; let sub;
  if (st === 'na') return pill('معفي', 'pd') + '<div class="mut">إعفاء ملف الأسئلة</div>';
  if (st === 'pending') sub = 'باقي ' + dur(l.deadline_at - Date.now());
  else if (st === 'overdue') sub = `<span class="red">متأخر ${dur(Date.now() - l.deadline_at)}</span>`;
  else sub = (l[k + '_late'] ? '<span class="red">اتسلم متأخر</span>' : 'في الموعد') + ' · ' + dur(at - l.sent_at);
  return pill(...FS[st]) + `<div class="mut">${sub}</div>`;
}

/* ================= boot ================= */
// v2.18 one login for someone who works in several academies → pick where to work
const ROLE_AR = { admin: 'أدمن', supervisor: 'مشرف', coordinator: 'ماسك دفعات', cs: 'خدمة عملاء', doctor: 'دكتور' };
const PAL = { navy: '#1d3a72', green: '#1a5e4a', sky: '#2a80d4', grape: '#4b38a0', rose: '#8f2a4b' };
function pickAcademy(list) {
  const box = $('#lf'); box.hidden = true; let p = $('#lpick'); if (!p) { p = document.createElement('div'); p.id = 'lpick'; box.after(p); }
  p.innerHTML = `<h3 style="text-align:center">إنت شغال في أكتر من أكاديمية 👋<br><span class="mut" style="font-size:14px">اختار هتشتغل في أنهي واحدة دلوقتي</span></h3>${list.map(a => `<button class="card" data-pa="${a.aid}" style="width:100%;text-align:start;margin-bottom:8px;border-inline-start:6px solid ${PAL[a.theme] || PAL.navy}"><b style="font-size:18px">${esc(a.academy)}</b><div class="mut">${ROLE_AR[a.role] || ''}</div></button>`).join('')}<button class="btn g sm" id="lpback">رجوع</button>`;
  p.querySelectorAll('[data-pa]').forEach(b => (b.onclick = async () => { await api('POST', '/api/login/academy', { aid: Number(b.dataset.pa) }); p.remove(); box.hidden = false; boot(); }));
  $('#lpback').onclick = () => { p.remove(); box.hidden = false; };
}
async function switchAcademy() {
  modal('<b>🔄 تبديل الأكاديمية</b>', `${ME.accounts.map(a => `<button class="card" data-sw="${a.aid}" style="width:100%;text-align:start;margin-bottom:6px;border-inline-start:6px solid ${PAL[a.theme] || PAL.navy}" ${a.academy === ME.brand ? 'disabled' : ''}><b>${esc(a.academy)}</b><div class="mut">${ROLE_AR[a.role] || ''}${a.academy === ME.brand ? ' · إنت فيها دلوقتي' : ''}</div></button>`).join('')}`);
  document.querySelectorAll('[data-sw]').forEach(b => (b.onclick = async () => { await api('POST', '/api/login/academy', { aid: Number(b.dataset.sw) }); location.hash = ''; location.reload(); }));
}
document.addEventListener('click', e => { if (e.target.closest('[data-swa]')) switchAcademy(); });
function showLogin() { ME = null; $('#app').hidden = true; $('#login').hidden = false; }
$('#lf').addEventListener('submit', async e => {
  e.preventDefault(); const f = new FormData(e.target); $('#lerr').textContent = '';
  try { const r = await api('POST', '/api/login', { email: f.get('email'), pass: f.get('pass') }); if (r && r.choose) return pickAcademy(r.choose); await boot(); } catch (err) { $('#lerr').textContent = err.message; }
});
$('#forgot').onclick = e => { e.preventDefault(); $('#lf').hidden = true; $('#ff').hidden = false; $('#ff').email.value = $('#lf').email.value; };
$('#fback').onclick = e => { e.preventDefault(); $('#ff').hidden = true; $('#lf').hidden = false; $('#fstep2').hidden = true; $('#fbtn').textContent = 'ابعتلي الكود'; };
$('#ff').addEventListener('submit', async e => {
  e.preventDefault(); const f = new FormData(e.target); $('#ferr').textContent = '';
  try {
    if ($('#fstep2').hidden) { const r = await api('POST', '/api/forgot', { email: f.get('email') }); $('#fmsg').textContent = r.message; $('#fstep2').hidden = false; $('#fbtn').textContent = 'غيّر كلمة السر'; return; }
    await api('POST', '/api/forgot/reset', { email: f.get('email'), code: f.get('code'), pass: f.get('pass') });
    $('#ff').hidden = true; $('#lf').hidden = false; $('#lf').email.value = f.get('email'); $('#lerr').textContent = ''; toast('كلمة السر اتغيرت ✓ ادخل بيها دلوقتي');
  } catch (err) { $('#ferr').textContent = err.message; }
});
$('#logout').onclick = async () => { await api('POST', '/api/logout'); showLogin(); };
$('#bell').onclick = () => openAlerts();
async function boot() {
  const raw = async u => { const r = await fetch(u, { headers: { 'x-requested-with': 'vm' } }); return r.ok ? r.json() : null; };
  ME = await raw('/api/me').catch(() => null);
  if (!ME) { const b = await raw('/api/bank/me').catch(() => null); if (!b) return showLogin(); ME = { ...b, role: 'bankonly', brand: 'بنك الدكاترة', theme: 'navy' }; }
  document.querySelectorAll('#app .brandname').forEach(b => (b.textContent = ME.brand)); document.querySelectorAll('#app .mark').forEach(m => (m.textContent = initials(ME.brand))); document.title = ME.brand;
  document.body.dataset.theme = ME.theme || 'navy'; paintMode(); if (ME.role !== 'bankonly') dhikrLoop();
  let sw = document.getElementById('acsw'); if (sw) sw.remove();
  if (ME.owner && (ME.academies || []).length > 1) { sw = document.createElement('select'); sw.id = 'acsw'; sw.title = 'الأكاديمية'; sw.innerHTML = ME.academies.map(a => `<option value="${a.id}" ${a.id === ME.academy.id ? 'selected' : ''}>🏫 ${esc(a.name)}</option>`).join('');
    sw.onchange = async () => { await api('POST', `/api/academies/${sw.value}/switch`); location.hash = ''; boot(); }; $('#mebox').before(sw); }
  $('#login').hidden = true; $('#app').hidden = false;
  if (location.hash.startsWith('#nerdio=')) { const m = decodeURIComponent(location.hash.slice(8)); ACT = 'nerdio'; location.hash = 'auto'; setTimeout(() => toast(m === 'ok' ? 'نيرديو اتربط ✓' : 'الربط مكملش: ' + m), 600); }
  if (!ME.owner) hideAI();
  const h = location.hash.slice(1); view = nav().some(n => n[0] === h) ? h : nav()[0][0];
  let ib = document.getElementById('impbar'); if (ib) ib.remove();
  if (ME.impersonated_by) { ib = document.createElement('div'); ib.id = 'impbar'; ib.style.cssText = 'z-index:20;background:#9a6408;color:#fff;padding:8px 14px;display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap'; ib.innerHTML = `<span>إنت داخل على حساب <b>${esc(ME.name)}</b> (${ROLE[ME.role]}) بصلاحياته. أي حاجة تعملها هتتسجل باسمه.</span><button class="btn sm" style="background:#fff;color:#000;border-color:#fff" id="impstop">رجوع لحسابي</button>`; document.querySelector('.content').prepend(ib); $('#impstop').onclick = async () => { await api('POST', '/api/impersonate-stop'); location.hash = 'settings'; await boot(); }; }
  $('#mebox').innerHTML = `<b>${esc(ME.name)}</b><small>${ME.role === 'bankonly' ? 'بنك الدكاترة' : ROLE[ME.role]} · إصدار 2.39.0</small>${ME.accounts ? `<button class="btn g sm" data-swa style="margin-top:6px">🔄 تبديل الأكاديمية</button>` : ''}`; $('#upill').innerHTML = `<i>${esc((ME.name.replace(/^د\.?\s*/, '')[0] || '?'))}</i><b>${esc(ME.name)}</b>`;
  render();
}
addEventListener('hashchange', () => { if (!ME) return; const h = location.hash.slice(1); if (nav().some(n => n[0] === h)) { view = h; render(); } });
async function render() {
  $('#nav').innerHTML = navHtml(); $('#today').textContent = new Date().toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#crumb').textContent = nav().find(n => n[0] === view)[1];
  if ($('#qs')) $('#qs').hidden = !ME || ['doctor', 'bankonly'].includes(ME.role);
  const M = $('#main'); M.innerHTML = skeleton();
  try { await V[view](); if (ME.role === 'cs' && view === 'tickets') M.insertAdjacentHTML('afterbegin', await myWork()); animateIn(M); } catch (e) { if (ME) $('#main').innerHTML = empty('حصل خطأ: ' + e.message); }
  refreshBell(); refreshThreads();
}
// open questions / problems / chats (same list the bot shows under the chat)
async function refreshThreads() {
  if (ME && ME.role === 'bankonly') { $('#threads').hidden = true; return; }
  let its = []; try { its = await api('GET', '/api/threads'); } catch { return; }
  const box = $('#threads'); box.hidden = !its.length;
  box.innerHTML = its.length ? `<small>📥 مفتوح عندك (${its.length})</small>` + its.slice(0, 8).map(x => `<button class="${x.unread ? 'u' : ''}" data-th="${x.key}" title="${esc(x.label)}">${esc(x.label)}</button>`).join('') + (its.length > 8 ? `<button data-thall="1">… و${its.length - 8} كمان</button>` : '') : '';
  box.querySelectorAll('[data-th]').forEach(b => (b.onclick = async () => {
    const k = b.dataset.th; closeNav(); api('POST', `/api/threads/${k}/seen`).catch(() => null);
    if (k[0] === 't') await openTicket(Number(k.slice(1)));
    else { const r = await api('GET', '/api/chats'), p = r.contacts.find(c => c.id === Number(k.slice(1))); if (p) await openChat(ME.id, p.id, p); }
    setTimeout(refreshThreads, 400);
  }));
  const all_ = box.querySelector('[data-thall]'); if (all_) all_.onclick = () => modal('<b>📥 كل المفتوح عندك</b>', its.map(x => `<button class="card" style="margin-bottom:6px" data-th2="${x.key}">${esc(x.label)}</button>`).join(''));
}
document.addEventListener('click', e => { const b = e.target.closest('[data-th2]'); if (!b) return; const k = b.dataset.th2; dlg.close(); api('POST', `/api/threads/${k}/seen`).catch(() => null); if (k[0] === 't') openTicket(Number(k.slice(1))); else api('GET', '/api/chats').then(r => { const p = r.contacts.find(c => c.id === Number(k.slice(1))); if (p) openChat(ME.id, p.id, p); }); });
async function refreshBell() { if (ME.role === 'cs' || ME.role === 'bankonly') { $('#bell').hidden = true; return; } try { const h = await api('GET', '/api/home'); cache.alerts = h.alerts; $('#bell').innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>' + (h.alerts.length ? `<span>${h.alerts.length}</span>` : ''); } catch {} }
function alertRows(list) {
  return list.length ? `<table class="stack"><tbody>${list.map(a => `<tr><td>${esc(a.text)}</td><td class="n">${a.lecture_id ? `<button class="btn g sm" data-lec="${a.lecture_id}">فتح</button>` : a.ticket_id ? `<button class="btn g sm" data-tk="${a.ticket_id}">فتح</button>` : a.type === 'exam' && a.batch_id ? '<a class="btn g sm" href="#lectures" data-close style="text-decoration:none">ابعت مراجعة</a>' : a.penalty_id ? '<a class="btn g sm" href="#penalties" data-close style="display:inline-flex;align-items:center;text-decoration:none">عرض</a>' : a.user_id ? `<button class="btn g sm" data-finu="${a.user_id}">عرض</button>` : ''}</td></tr>`).join('')}</tbody></table>` : empty('مفيش تنبيهات');
}
function openAlerts() { modal(`<b>التنبيهات (${(cache.alerts || []).length})</b>`, alertRows(cache.alerts || [])); }
document.addEventListener('click', e => {
  const l = e.target.closest('[data-lec]'); if (l) { openLecture(Number(l.dataset.lec)); return; }
  const t = e.target.closest('[data-tk]'); if (t) { openTicket(Number(t.dataset.tk)); return; }
  if (e.target.closest('[data-dord]')) OPEN_ORDER = true;
  const d = e.target.closest('[data-doc]'); if (d) { openDoctor(Number(d.dataset.doc)); return; }
  const im = e.target.closest('[data-imp2]'); if (im) { api('POST', '/api/impersonate/' + im.dataset.imp2).then(() => { dlg.close(); location.hash = ''; boot(); }); return; }
  const fu = e.target.closest('[data-finu]'); if (fu) openFinance(Number(fu.dataset.finu));
});

/* ================= views ================= */
const V = {};

V.home = async () => {
  const h = await api('GET', '/api/home');
  if (ME.role === 'doctor') return await doctorHome(h);
  const s = h.summary, late = s.lateNow;
  const dd = h.days || [], on = dd.reduce((a, d) => a + d.ontime, 0), lt = dd.reduce((a, d) => a + d.late, 0);
  const ring = on + lt ? { v: on / (on + lt) * 100, l: 'نسبة المحاضرات اللي اتسلمت في معادها آخر 14 يوم' } : h.mine && typeof h.mine.score === 'object' ? { v: h.mine.score.total, l: 'تقييمك الشهر ده' } : h.mine && typeof h.mine.score === 'number' ? { v: h.mine.score, l: 'تقييمك الشهر ده' } : null;
  const mw = await myWork();
  let html = `${hello(late ? 'فيه حاجات محتاجة متابعة، يلا بينا 💪' : 'كله ماشي تمام النهارده 🎉', ring)}<h2>${late ? `${late} محاضرة متأخرة دلوقتي محتاجة متابعة` : 'كل المحاضرات ماشية في مواعيدها'}</h2><p class="note">أرقام النهارده · ${esc(ME.today)}</p>
  ${mw}<div class="kpis">${kpi(s.sent, 'اتبعتت النهارده', 0, 'sent')}${kpi(s.videos, 'فيديوهات اتسلمت', 0, 'videos')}${kpi(s.qfiles, 'ملفات أسئلة اتسلمت', 0, 'qfiles')}${kpi(s.uploaded, 'اترفعت', 0, 'uploaded')}${kpi(late, 'متأخرة الآن', late, 'lateNow')}${kpi(s.toUpload, 'مستنية رفع', s.toUpload, 'toUpload')}${kpi(s.questions, 'أسئلة جديدة', 0, 'questions')}${kpi(s.ticketsLate, 'تذاكر عدّت المهلة', s.ticketsLate, 'ticketsLate')}${kpi(s.problemsOpen, 'مشاكل مفتوحة', s.problemsOpen, 'problemsOpen')}</div>`;
  if (ME.role !== 'admin') html += await rankCard();
  if (h.mine) html += myScore(h.mine);
  if (ME.role === 'coordinator') setTimeout(async () => { const b = await api('GET', '/api/perf-bonus').catch(() => null); if (b && !b.none && $('#pbx')) $('#pbx').innerHTML = `<p style="margin-top:10px">💰 لو الشهر خلص دلوقتي: تقييمك الشهر ده ${b.score}% ← ${b.amount > 0 ? `<b class="ok">بونص +${money(b.amount)}</b>` : b.amount < 0 ? `<b class="red">خصم ${money(-b.amount)}</b>` : 'مفيش بونص'} <span class="mut">(الأساسي عند ${b.cfg.base}%، وكل ${b.cfg.step}% = ${money(b.cfg.amount)})</span></p>`; }, 0);
  html += `<div class="grid2"><section class="panel"><h3>تنبيهات تحتاج متابعة</h3>${alertRows(h.alerts.slice(0, 15))}</section>`;
  if (h.days) { const mx = Math.max(1, ...h.days.map(d => d.sent));
    html += `<section class="panel"><h3>المحاضرات المرسلة آخر 14 يوم</h3><div class="bars">${h.days.map(d => `<div class="bar" title="${d.day}: ${d.sent}"><i class="a" style="height:${d.ontime / mx * 100}%"></i><i class="b" style="height:${d.late / mx * 100}%"></i><i class="c" style="height:${Math.max(0, d.sent - d.ontime - d.late) / mx * 100}%"></i></div>`).join('')}</div><div class="blab">${h.days.map((d, i) => `<span>${(h.days.length - 1 - i) % 2 ? '' : d.day.slice(8)}</span>`).join('')}</div><div class="legend"><span><i style="background:var(--accent)"></i>في الموعد</span><span><i style="background:var(--red)"></i>فيها تأخير</span><span><i style="background:var(--line)"></i>جارية</span></div></section>`;
  } else html += `<section class="panel"><h3>دفعاتي</h3>${batchTable(h.batches, true)}</section>`;
  html += '</div>';
  $('#main').innerHTML = html;
};
function myScore(m) {
  const s = m.score; if (typeof s === 'number') return `<div class="panel"><h3>تقييمك: ${s}%</h3><p class="mut">نسبة الردود اللي اتوصلت للطالب في مهلة النص ساعة آخر 30 يوم · اتعاملت مع ${m.handled} تذكرة</p></div>`;
  const CI = { org: 'تنظيم المحاضرات وملفات الليدرز', upload: 'رفع وترتيب الفيديو', rate: 'تقييم المحاضرات', reviews: 'تنظيم المراجعات', urge: 'استعجال الدكاترة والأسئلة', meet: 'الميتنج الأسبوعي', channels: 'القنوات العامة', checklist: 'مهام اليوم', subs: 'الاشتراكات' };
  const parts = ME.role === 'coordinator' ? Object.entries(CI).map(([k, l]) => [l, s[k] || 0, (s.max || {})[k] || 0]) : Object.entries({ team: 'أداء التيم', files: 'مراجعة الملفات المرسلة', dash: 'مراجعة الداشبورد', problems: 'المشاكل المفتوحة', reports: 'التقرير اليومي', meet: 'الميتنج' }).map(([k, l]) => [l, s[k] || 0, (s.max || {})[k] || 0]);
  return `<div class="panel"><div class="row sp"><h3>تقييمك الشهر ده (لحد النهارده)</h3><b style="font-size:28px">${s.total}<span class="mut"> / 100</span></b></div>${parts.map(([l, v, m]) => meter(l, v, m, `${Math.round(v)}/${m}`)).join('')}${['coordinator', 'supervisor'].includes(ME.role) ? `<button class="btn g sm" data-cpts="${ME.id}">📊 تفاصيل نقطي والتعديلات</button>` : ''}${ME.role === 'supervisor' ? '<div id="dashck" style="margin-top:10px"></div>' : ''}<div id="pbx"></div></div>`;
}
async function selfRevision() {
  const cs = await api('GET', '/api/my-revisions/coordinators');
  modal('<b>🔁 مراجعة من عندك</b>', `<form id="srf"><label>تبعتها لمسؤول الدفعة مين؟<select name="coordinator_id" required>${opts(cs.map(c => [c.id, c.name]))}</select></label><label>اسم المراجعة (اختياري)<input name="name" maxlength="200" placeholder="مراجعة القلب"></label><p class="mut">بعد ما تسجلها، ابعت فيديو المراجعة وملف الأسئلة على البوت واختار رقمها. مسؤول الدفعة هيعتمدها زي أي محاضرة.</p><button class="btn wide">سجّل المراجعة</button></form>`);
  $('#srf').onsubmit = async e => { e.preventDefault(); const r = await api('POST', '/api/my-revisions', Object.fromEntries(new FormData(e.target))); dlg.close(); toast(`المراجعة اتسجلت #${r.id} ووصلت لـ ${r.coordinator} ✓ ابعت الفيديو على البوت`); render(); };
}
async function doctorHome(h) {
  const s = h.stats, sc = s.score, rc = await rankCard();
  const mw = await myWork();
  $('#main').innerHTML = `${hello('شكرًا على مجهودك 💙', { v: (s.compliance || 0) * 100, l: 'التزامك بالمواعيد' })}${mw}<div class="row sp" style="margin-bottom:12px"><p class="note" style="margin:0">المحاضرات بتوصلك وبتسلّمها على البوت. هنا تقدر تتابع مهامك وتقييمك.</p><button class="btn a" id="selfrev">🔁 ابعت مراجعة من عندي</button></div>
  ${rc}<div class="kpis">${kpi(sc.total, 'تقييمك من 100', sc.total < 70)}${kpi(s.assigned, 'كل المحاضرات')}${kpi(s.delivered, 'سلّمتها')}${kpi(s.lateNow, 'متأخرة الآن', s.lateNow)}${kpi(pct(s.compliance), 'التزامك بالمواعيد')}${kpi(`${s.sentToday}/${s.capacity}`, 'المتفق عليه النهارده')}</div>
  <div class="grid2"><section class="panel"><h3>المحاضرات المفتوحة</h3><div id="dl"></div></section><section class="panel"><h3>تفاصيل التقييم</h3>${scoreMeters(sc)}<p class="mut">${ME.linked ? 'حسابك مربوط بالبوت ✓' : 'حسابك لسه مش مربوط بالبوت. ادخل "حسابي" وخد الكود.'}</p></section></div>
  <section class="panel"><h3>آخر المحاضرات</h3><div id="dall"></div></section>`;
  $('#selfrev').onclick = selfRevision;
  api('GET', '/api/lectures?limit=60').then(ls => {
    const open = ls.filter(l => !(l.video_at && l.q_at)).sort((a, b) => (a.queue_pos ?? 1e9) - (b.queue_pos ?? 1e9) || a.sent_at - b.sent_at);
    $('#dl').innerHTML = open.length ? `<table class="stack"><thead><tr><th>المحاضرة</th><th>الفيديو</th><th>الأسئلة</th></tr></thead><tbody>${open.map((l, i) => `<tr><td><b>${i + 1})</b> #${l.id} ${esc(l.name)}${l.deferred ? ` ${pill('⏸ مستنية محاضرات أهم · مش متحسبة تأخير', 'pd')}` : ''}<div class="mut">${l.follower ? `👤 متابع الدفعة: ${esc(l.follower)} · ` : ''}${TY()[l.type]} · ${money(l.price)}</div></td><td>${fcell(l, 'v')}</td><td>${fcell(l, 'q')}</td></tr>`).join('')}</tbody></table>` : empty('مفيش محاضرات مفتوحة ✓');
    $('#dall').innerHTML = `<table class="stack"><thead><tr><th>المحاضرة</th><th>النوع</th><th class="n">السعر</th><th>الحالة</th><th>اتبعتت</th></tr></thead><tbody>${ls.map(l => `<tr><td>#${l.id} ${esc(l.name)}</td><td>${TY()[l.type]}</td><td class="n">${money(l.price)}</td><td>${pill(...LS[l.state])}</td><td>${fmt(l.sent_at)}</td></tr>`).join('')}</tbody></table>`;
  });
}

/* ----- universities / batches ----- */
function batchTable(bs, compact) {
  if (!bs.length) return empty('مفيش دفعات');
  const canExam = ['admin', 'coordinator', 'supervisor'].includes(ME.role);
  return `<table class="stack"><thead><tr><th>الدفعة</th>${compact ? '' : '<th>المسؤول</th><th>المشرف</th>'}<th class="n">الاشتراكات</th><th class="n">متأخر</th><th class="n">مشاكل</th><th>أقرب امتحان</th><th class="n">محاضرات</th><th class="n">مراجعات</th><th class="n">ملفات أسئلة</th>${canExam ? '<th></th>' : ''}</tr></thead><tbody>${bs.map(b => {
    const trend = b.subs != null && b.subs_prev != null ? (b.subs > b.subs_prev ? ' <span class="ok">▲</span>' : b.subs < b.subs_prev ? ' <span class="red">▼</span>' : '') : '';
    return `<tr><td><b dir="ltr">${esc(b.code)}</b><div class="mut">${esc(b.uni)} · ${esc(b.year)}</div></td>${compact ? '' : `<td>${esc(b.coordinator || '—')}</td><td>${esc(b.supervisor || '—')}</td>`}<td class="n">${b.subs ?? '—'}${b.expected_subs ? ` / ${b.expected_subs}` : ''}${trend}</td><td class="n${b.lateNow ? ' red' : ''}">${b.lateNow}</td><td class="n${b.problems ? ' red' : ''}">${b.problems}</td><td>${b.exam_date ? `${esc(b.exam_date)}<div class="mut${b.exam_alert ? ' red' : ''}">${b.exam_days >= 0 ? `بعد ${b.exam_days} يوم` : 'عدّى'}${b.exam_alert ? ' · مفيش مراجعات' : ''}</div>` : '—'}</td><td class="n">${b.lectures}</td><td class="n">${b.revisions}</td><td class="n">${b.qfiles}</td>${canExam ? `<td><div class="row" style="gap:4px"><button class="btn g sm" data-mods="${b.id}">📚 الموديولات والامتحانات</button></div></td>` : ''}</tr>`;
  }).join('')}</tbody></table>`;
}
V.unis = async () => {
  const bs = await api('GET', '/api/batches'); cache.batches = bs;
  const unis = {}; for (const b of bs) (unis[b.ucode] ||= { code: b.ucode, name: b.uni, list: [] }).list.push(b);
  const sel = cache.uni && unis[cache.uni] ? cache.uni : null;
  if (sel) {
    const u = unis[sel];
    $('#main').innerHTML = `<div class="row"><button class="btn g sm" id="back">← كل الجامعات</button></div><h2 style="margin-top:12px">${esc(u.name)} <span class="mut" dir="ltr">(${esc(u.code)})</span></h2><p class="note">${u.list.length} دفعة</p><div class="panel">${batchTable(u.list)}</div>`;
    $('#back').onclick = () => { cache.uni = null; V.unis(); };
  } else {
    $('#main').innerHTML = `<h2>${ME.role === 'admin' ? 'الجامعات' : 'دفعاتي'}</h2><p class="note">اضغط على أي جامعة تشوف دفعاتها بالتفصيل.</p><div class="cards">${Object.values(unis).map(u => {
      const subs = u.list.reduce((s, b) => s + (b.subs || 0), 0), exp = u.list.reduce((s, b) => s + (b.expected_subs || 0), 0), pr = u.list.reduce((s, b) => s + b.problems, 0), lt = u.list.reduce((s, b) => s + b.lateNow, 0);
      const sup = [...new Set(u.list.map(b => b.supervisor).filter(Boolean))].join('، ');
      return `<button class="card" data-uni="${esc(u.code)}"><span class="sc" dir="ltr">${esc(u.code)}</span><b>${esc(u.name)}</b><div class="mut">${esc(sup || '—')}</div><div class="st"><span>${u.list.length} دفعة</span><span>اشتراكات ${subs}${exp ? '/' + exp : ''}</span><span${pr ? ' class="red"' : ''}>مشاكل ${pr}</span><span${lt ? ' class="red"' : ''}>متأخر ${lt}</span></div></button>`;
    }).join('')}</div>`;
    document.querySelectorAll('[data-uni]').forEach(c => (c.onclick = () => { cache.uni = c.dataset.uni; V.unis(); }));
  }
  bindExam();
  if (!sel) modulesPanel();
  if (!sel && ME.role === 'admin') uniRankPanel();
};
// v2.29 admin: which university comes first when two lectures are equally important
async function uniRankPanel() {
  const us = await api('GET', '/api/uni-rank'); if (view !== 'unis') return; let q = us.map(x => x.id);
  const el = document.createElement('section'); el.className = 'panel'; el.id = 'urp'; $('#main').appendChild(el);
  const draw = () => { el.innerHTML = `<h3>🏛 ترتيب أهمية الجامعات</h3><p class="mut">الأدمن بس بيشوف ده. لما يبقى عند الدكتور محاضرتين بنفس الأهمية، بيشرح الأول محاضرة الجامعة اللي فوق. الترتيب ده بيبان للدكتور كترتيب محاضرات بس، من غير أسماء جامعات.</p>
    ${q.map((id, i) => { const x = us.find(u => u.id === id); return `<div class="row sp" style="padding:6px 0;border-bottom:1px solid var(--line)"><span><b>${i + 1}.</b> ${esc(x.name)} <span class="mut" dir="ltr">${esc(x.code)}</span></span><span class="row" style="gap:4px"><button class="btn g sm" data-urt="${i}" ${i ? '' : 'disabled'}>⏫</button><button class="btn g sm" data-uru="${i}" ${i ? '' : 'disabled'}>▲</button><button class="btn g sm" data-urd="${i}" ${i < q.length - 1 ? '' : 'disabled'}>▼</button></span></div>`; }).join('')}
    <button class="btn sm" id="ursave" style="margin-top:10px">حفظ الترتيب</button>`;
    el.querySelectorAll('[data-urt]').forEach(b => (b.onclick = () => { const i = +b.dataset.urt; q.unshift(q.splice(i, 1)[0]); draw(); }));
    el.querySelectorAll('[data-uru]').forEach(b => (b.onclick = () => { const i = +b.dataset.uru; [q[i - 1], q[i]] = [q[i], q[i - 1]]; draw(); }));
    el.querySelectorAll('[data-urd]').forEach(b => (b.onclick = () => { const i = +b.dataset.urd; [q[i + 1], q[i]] = [q[i], q[i + 1]]; draw(); }));
    $('#ursave').onclick = async () => { await api('PUT', '/api/uni-rank', { order: q }); toast('ترتيب الجامعات اتحفظ ✓'); }; };
  draw();
}
function bindExam() {
  document.querySelectorAll('[data-exam]').forEach(b => (b.onclick = () => {
    const bt = cache.batches.find(x => x.id === Number(b.dataset.exam)), ex = bt.exams || [];
    modal(`<b>امتحانات ${esc(bt.code)}</b>`, `${ex.length ? `<table class="stack"><thead><tr><th>التاريخ</th><th>الامتحان</th><th></th></tr></thead><tbody>${ex.map((e, i) => `<tr><td dir="ltr">${esc(e.date)}${i === 0 ? ' <span class="p pd">الأقرب</span>' : ''}</td><td>${esc(e.name || '—')}</td><td><button class="btn g sm" data-exdel="${e.id}">مسح</button></td></tr>`).join('')}</tbody></table>` : '<p class="mut">مفيش امتحانات جاية متسجلة.</p>'}
    <form id="ef" class="panel" style="margin-top:10px"><h3>إضافة امتحان</h3><div class="two"><label>التاريخ<input type="date" name="date" required></label><label>اسم الامتحان أو المادة<input name="name" placeholder="مثلاً: باطنة ميدتيرم"></label></div><button class="btn a">إضافة</button></form>
    <p class="mut">تنبيه المراجعات بيشتغل على أقرب امتحان، والامتحان اللي فات بيختفي لوحده.</p>`);
    $('#ef').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target); await api('POST', `/api/batches/${bt.id}/exams`, { date: f.get('date'), name: f.get('name') }); dlg.close(); toast('الامتحان اتسجل ✓'); render(); };
    document.querySelectorAll('[data-exdel]').forEach(x => (x.onclick = async () => { await api('DELETE', '/api/exams/' + x.dataset.exdel); dlg.close(); toast('اتمسح'); render(); }));
  }));
}

/* ----- chats ----- */
V.chats = async () => {
  const boss = ['admin', 'supervisor'].includes(ME.role), r = await api('GET', '/api/chats' + (boss ? '?all=1' : ''));
  const row = c => `<button class="card" data-chat="${c.id}" style="text-align:right;width:100%;margin-bottom:8px"><div class="row sp"><b>${esc(c.name)}</b>${c.unread ? `<span class="p bad">${c.unread} جديدة</span>` : ''}</div><div class="mut">${ROLE[c.role]}${c.linked ? '' : ' · مش رابط البوت'}</div>${c.last ? `<div class="mut" style="margin-top:4px">${c.last.mine ? 'انت: ' : ''}${esc(c.last.body.slice(0, 70))} · ${fmt(c.last.at)}</div>` : ''}</button>`;
  $('#main').innerHTML = `<h2>المحادثات</h2><p class="note">ابعت رسالة لأي حد من هنا أو من البوت (/msg). الرسالة بتوصله على البوت، ولما يعمل Reply عليها ردّه بيرجعلك هنا وعلى البوت.</p>
  <div class="panel" style="padding:8px">${r.contacts.length ? r.contacts.map(row).join('') : empty('مفيش حد تقدر تكلمه')}</div>
  ${boss && r.others.length ? `<h3>محادثات الفريق</h3><div class="panel" style="padding:6px 10px"><table class="stack"><thead><tr><th>بين</th><th>آخر رسالة</th><th class="n">عدد</th></tr></thead><tbody>${r.others.map(o => `<tr class="click" data-pair="${o.a}:${o.b}"><td>${esc(o.a_name)} (${ROLE[o.a_role] || ''}) ↔ ${esc(o.b_name)} (${ROLE[o.b_role] || ''})</td><td>${fmt(o.at)}</td><td class="n">${o.n}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
  document.querySelectorAll('[data-chat]').forEach(b => (b.onclick = () => openChat(ME.id, Number(b.dataset.chat), r.contacts.find(c => c.id === Number(b.dataset.chat)))));
  document.querySelectorAll('[data-pair]').forEach(b => (b.onclick = () => { const [a, c] = b.dataset.pair.split(':').map(Number); const o = r.others.find(x => x.a === a && x.b === c); openChat(a, c, null, o); }));
};
async function openChat(a, b, peer, pairInfo) {
  const ms = await api('GET', `/api/chats/${a}/${b}`), mine = a === ME.id;
  const title = mine ? `${esc(peer.name)} · ${ROLE[peer.role]}` : `${esc(pairInfo.a_name)} ↔ ${esc(pairInfo.b_name)}`;
  const bubble = m => { const me = m.from_id === a; return `<div style="display:flex;justify-content:${me ? 'flex-start' : 'flex-end'};margin:6px 0"><div style="max-width:80%;padding:8px 10px;border-radius:12px;background:${me ? 'var(--accent-soft, #e3f3f1)' : 'var(--panel-2, #f1f0ec)'}"><div style="white-space:pre-wrap">${esc(m.body || '')}</div>${m.has_file ? media(`/api/messages/${m.id}/file`, m.mime || ({ voice: 'audio/ogg', photo: 'image/jpeg', video: 'video/mp4' }[m.file_kind] || ''), m.name) : ''}<div class="mut" style="font-size:11px;margin-top:2px">${mine ? (me ? 'انت' : esc(peer.name)) : (m.from_id === pairInfo.a ? esc(pairInfo.a_name) : esc(pairInfo.b_name))} · ${fmt(m.created_at)}</div></div></div>`; };
  modal(`<b>${title}</b>`, `<div id="cbox" style="max-height:55vh;overflow:auto">${ms.length ? ms.map(bubble).join('') : '<p class="mut">مفيش رسايل لسه.</p>'}</div>
    ${mine ? `<form id="cf2" data-keep style="margin-top:10px"><textarea name="body" placeholder="اكتب رسالتك" rows="2"></textarea><div class="row sp"><input type="file" name="file" style="max-width:60%"><button class="btn a">إرسال</button></div>${peer.linked ? '' : '<p class="mut">مش رابط البوت: هيشوف الرسالة في اللوحة بس.</p>'}</form>` : '<p class="mut">انت بتتابع المحادثة دي بس.</p>'}`);
  const box = $('#cbox'); box.scrollTop = box.scrollHeight;
  if (mine) $('#cf2').onsubmit = async e => { e.preventDefault(); const fd = new FormData(e.target); if (!String(fd.get('body')).trim() && !(fd.get('file') && fd.get('file').size)) return toast('اكتب الرسالة'); if (!(fd.get('file') && fd.get('file').size)) fd.delete('file');
    const btn = e.target.querySelector('.btn.a'); btn.disabled = true; try { const r = await api('POST', '/api/chats/' + b, fd); toast(r.delivered ? 'اتبعتت ✓' : 'اتسجلت (مش رابط البوت)'); openChat(a, b, peer); } catch { btn.disabled = false; } };
}

/* ----- lectures ----- */
const LF = { state: '', batch: '', doctor: '', type: '', q: '', priority: '', sort: '' };
V.lectures = async () => {
  const [bs, ds] = await Promise.all([api('GET', '/api/batches'), api('GET', '/api/doctors')]); cache.batches = bs; cache.doctors = ds;
  const canSend = ['admin', 'coordinator', 'supervisor'].includes(ME.role);
  $('#main').innerHTML = `<div class="row sp"><h2>المحاضرات</h2>${canSend ? '<button class="btn a" id="newlec">+ إرسال محاضرة</button>' : ''}</div>
  <p class="note">كل محاضرة ليها تايمر ${esc(ME.settings.deadline_hours)} ساعة للفيديو وتايمر منفصل لملف الأسئلة، والرفع خلال ${esc(ME.settings.upload_minutes)} دقيقة من الاعتماد.</p>
  <div class="filters"><input id="fq" placeholder="بحث بالاسم أو الرقم" value="${esc(LF.q)}"><select id="fs">${opts(Object.entries(LS).map(([k, v]) => [k, v[0]]), LF.state, 'كل الحالات')}</select><select id="fb">${opts(bs.map(b => [b.id, b.code + ' · ' + b.uni]), LF.batch, 'كل الدفعات')}</select><select id="fd">${opts(ds.map(d => [d.id, d.name]), LF.doctor, 'كل الدكاترة')}</select><select id="ft">${opts(Object.entries(TY()), LF.type, 'كل الأنواع')}</select><select id="fp">${opts(Object.entries(PRI).map(([k, v]) => [k, v[0]]).reverse(), LF.priority, 'كل الأولويات')}</select><select id="fo">${opts([['priority', 'الأهم أولاً']], LF.sort, 'الأحدث أولاً')}</select></div><div id="lt"></div>`;
  const load = async () => { const q = new URLSearchParams(Object.entries(LF).filter(([, v]) => v)); const ls = await api('GET', '/api/lectures?' + q); $('#lt').innerHTML = `<p class="mut">${ls.length} محاضرة</p><div class="panel" style="padding:6px 10px">${lecTable(ls)}</div>`; };
  const bind = (id, k, ev = 'change') => ($(id)['on' + ev] = () => { LF[k] = $(id).value; load(); });
  bind('#fs', 'state'); bind('#fb', 'batch'); bind('#fd', 'doctor'); bind('#ft', 'type'); bind('#fp', 'priority'); bind('#fo', 'sort');
  let tm; $('#fq').oninput = () => { clearTimeout(tm); tm = setTimeout(() => { LF.q = $('#fq').value; load(); }, 300); };
  if (canSend) $('#newlec').onclick = () => sendLectureForm();
  load();
};
function lecTable(ls) {
  if (!ls.length) return empty('مفيش محاضرات');
  return `<table class="stack"><thead><tr><th>#</th><th>المحاضرة</th><th>الدكتور</th><th>النوع</th><th>الفيديو</th><th>الأسئلة</th><th>الحالة</th><th></th></tr></thead><tbody>${ls.map(l => `<tr><td><b>${l.id}</b><div class="mut">${fmt(l.sent_at)}</div></td><td>${esc(l.name)}<div class="mut"><span dir="ltr">${esc(l.batch_code || '')}</span> · ${esc(l.coordinator || '')}</div></td><td>${esc(l.doctor)}</td><td>${esc(l.type_label || TY()[l.type])}<div class="mut">${money(l.price)}</div></td><td>${fcell(l, 'v')}</td><td>${fcell(l, 'q')}</td><td>${pill(...LS[l.state])}${l.deferred && l.state !== 'done' ? ' ' + pill('⏸ مستنية محاضرات أهم', 'pd') : ''}${l.priority != null && l.priority !== 1 ? `<div style="margin-top:4px">${pill(...PRI[l.priority])}</div>` : ''}${l.excused ? '<div class="mut amber">مستثناة من التأخير</div>' : ''}${l.upload_late ? '<div class="mut red">الرفع اتأخر</div>' : ''}</td><td><button class="btn g sm" data-lec="${l.id}">فتح</button></td></tr>`).join('')}</tbody></table>`;
}
function sendLectureForm() {
  const bs = cache.batches, ds = cache.doctors;
  modal('<b>إرسال محاضرة جديدة</b>', `<form id="sf"><div id="ssw" class="panel" style="padding:10px 14px;margin-bottom:10px" hidden><label style="margin:0">📚 المادة<input id="sq" placeholder="اكتب أي حروف: اناتومي، تشريح، فارما…" autocomplete="off" dir="auto"></label><div id="sqr" class="row" style="gap:6px;margin-top:6px"></div><select name="subject_id" id="ssub" hidden></select><div id="ssel" class="mut" style="margin-top:4px"></div></div><div class="two"><label>الدفعة<select name="batch_id" id="sb" required>${opts(bs.map(b => [b.id, b.code + ' · ' + b.uni + ' ' + b.year]), '', 'اختار الدفعة')}</select></label><label>الدكتور<select name="doctor_id" id="sd" required>${opts(ds.filter(d => !d.suspended).map(d => [d.id, d.name + (d.linked ? '' : ' (مش مربوط بالبوت)')]), '', 'اختار الدكتور')}</select></label></div>
  <div id="scand"></div>
  <p class="mut" id="cap"></p><label>الأولوية (مش بتظهر للدكتور)<select name="priority">${opts(Object.entries(PRI).map(([k, v]) => [k, v[0]]).reverse(), '1')}</select></label><div class="two"><label>نوع الشرح<select name="kind" id="sk">${opts(Object.entries(ME.kinds || { new: 'محاضرة جديدة', continue: 'استكمال شرح', repeat: 'معادة' }), 'new')}</select></label><label>النوع<select name="type" id="st">${opts(Object.entries(TY()), 'theory')}</select></label></div><label>السعر<input name="price" id="sp" type="number" step="0.01" min="0" required></label><p class="mut" id="sph"></p>
  <div id="scov" hidden class="panel" style="padding:8px 12px"><b>المراجعة على أنهي محاضرات؟</b><div id="scl" class="mut">اختار الدفعة الأول</div></div>
  <label>اسم المحاضرة<input name="name" required dir="auto" placeholder="Anatomy – Lec 12: Thorax"></label>
  <div class="two"><label>ملف المحاضرة PDF<input type="file" name="lec" accept="application/pdf,.pdf"></label><label>مرجع الأسئلة (اختياري)<input type="file" name="qsrc"></label></div>
  <div id="smod" hidden><label>📚 الموديول<select name="module_id" id="smodsel"></select></label><label class="chk"><input type="checkbox" name="show_module" value="1"> إظهار اسم الموديول للدكتور</label></div>
  <label class="chk"><input type="checkbox" name="no_q" value="1"> إعفاء ملف الأسئلة (المحاضرة دي مالهاش ملف أسئلة)</label><p class="mut">الدكتور هيشوف اسم المحاضرة ونوعها وسعرها والملفات بس، من غير اسم الجامعة أو الكود.</p><button class="btn a wide">إرسال للدكتور عبر البوت</button></form>`);
  const upd = () => {
    const d = ds.find(x => x.id === Number($('#sd').value)), t = $('#st').value, rep = $('#sk').value === 'repeat';
    $('#sph').textContent = rep ? 'المعادة: اكتب السعر بإيدك.' : '';
    if (rep) { if (!$('#sp').dataset.manual) $('#sp').value = ''; } else if (d) $('#sp').value = d['price_' + t] ?? 0;
    if (!d) { $('#cap').textContent = ''; return; }
    $('#cap').innerHTML = `باقي له ${d.left_today ?? '—'} النهارده${d.late_now ? ` · <span class="red">متأخر عنده ${d.late_now}</span>` : ' · مفيش متأخر'}`;
  };
  const covers = async () => { const rv = $('#st').value === 'revision'; $('#scov').hidden = !rv; if (!rv || !$('#sb').value) return;
    const ls = (await api('GET', '/api/lectures?limit=200&batch=' + $('#sb').value)).filter(l => l.type !== 'revision');
    $('#scl').innerHTML = ls.length ? ls.map(l => `<label class="chk" style="margin:4px 0"><input type="checkbox" data-cov="${l.id}"> ${esc(l.name)} <span class="mut">· ${esc(l.doctor)}</span></label>`).join('') : 'مفيش محاضرات في الدفعة دي لسه'; };
  const loadMods = async () => { const bid = $('#sb').value; if (!bid) { $('#smod').hidden = true; return; } try { const ms = await api('GET', `/api/batches/${bid}/open-modules`); $('#smod').hidden = !ms.length; $('#smodsel').innerHTML = opts(ms.map(m => [m.id, `${m.name}${m.code ? ' · ' + m.code : ''}`]), '', '— من غير موديول —'); } catch { $('#smod').hidden = true; } };
  $('#sb').addEventListener('change', loadMods); loadMods();
  $('#sb').onchange = covers; $('#st').addEventListener('change', covers);
  api('GET', '/api/subjects').then(r => {
    const ss = (r.subjects || []).filter(x => x.active); if (!ss.length) return; $('#ssw').hidden = false; $('#ssub').innerHTML = opts(ss.map(x => [x.id, x.name]), '', 'المادة'); $('#ssub').required = true;
    const pick = s => { $('#ssub').value = s.id; $('#ssel').innerHTML = `✓ <b>${esc(s.name)}</b>`; $('#sq').value = ''; $('#sqr').innerHTML = ''; $('#ssub').onchange(); };
    const show = q => { const hits = q.trim() ? window.subjMatch(q, ss, 6) : ss.slice(0, 12); $('#sqr').innerHTML = hits.length ? hits.map(s => `<button type="button" class="btn g sm" data-sp="${s.id}">${esc(s.name)}</button>`).join('') : '<span class="mut">مفيش مادة قريبة من كده</span>';
      $('#sqr').querySelectorAll('[data-sp]').forEach(b => (b.onclick = () => pick(ss.find(s => s.id === Number(b.dataset.sp))))); };
    $('#sq').oninput = () => show($('#sq').value); $('#sq').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); const f = $('#sqr [data-sp]'); if (f) f.click(); } }; show('');
    $('#sf').addEventListener('submit', e => { if (!$('#ssub').value) { e.preventDefault(); e.stopImmediatePropagation(); toast('اختار المادة الأول'); $('#sq').focus(); } }, true);
  });
  $('#ssub').onchange = async () => { const id = $('#ssub').value; if (!id) { $('#scand').innerHTML = ''; return; } const c = await api('GET', `/api/subjects/${id}/candidates`);
    $('#scand').innerHTML = c.doctors.length ? `<div class="panel" style="padding:8px 12px"><b>دكاترة المادة بالترتيب</b>${c.doctors.map((x, i) => `<div class="row sp" style="padding:4px 0;border-bottom:1px solid var(--line)"><span>${i + 1}) ${esc(x.name)} <span class="mut">· ${esc(LVL[x.level] || '')}</span>${x.id === c.suggested ? ' <span class="p ok">مقترح</span>' : ''}<br><small class="mut">${x.suspended ? '⛔ مش متاح في الوقت الحالي' : x.leave ? `🌴 إجازة لحد ${x.leave.to}` : !x.left ? `🟠 مش باقي له النهارده` : `✅ باقي له ${x.left} النهارده`}${x.late ? ` · ⏰ متأخر في ${x.late}` : ''}</small></span><button type="button" class="btn g sm" data-pick="${x.id}">اختار</button></div>`).join('')}</div>` : '<p class="mut">لسه مفيش دكاترة متوافق عليهم في المادة دي.</p>';
    document.querySelectorAll('[data-pick]').forEach(b => (b.onclick = () => { $('#sd').value = b.dataset.pick; $('#sd').dispatchEvent(new Event('change')); }));
    if (c.suggested && !$('#sd').value) { $('#sd').value = c.suggested; $('#sd').dispatchEvent(new Event('change')); } };
  $('#sd').onchange = upd; $('#st').onchange = upd; $('#sk').onchange = () => { $('#sp').dataset.manual = ''; upd(); }; $('#sp').oninput = () => { $('#sp').dataset.manual = $('#sk').value === 'repeat' ? '1' : ''; };
  $('#sf').onsubmit = async e => {
    e.preventDefault(); const btn = e.target.querySelector('button'); btn.disabled = true;
    const fd = new FormData(e.target); if ($('#st').value === 'revision') fd.set('covers', [...document.querySelectorAll('[data-cov]:checked')].map(x => x.dataset.cov).join(','));
    const go = () => api('POST', '/api/lectures', fd);
    try { let r; try { r = await go(); } catch (x) { if (x.status !== 409) throw x; if (!confirm('⚠️ ' + x.message)) { btn.disabled = false; return; } fd.set('force', '1'); r = await go(); } dlg.close(); toast(`اتبعتت · #${r.id}${r.delivered_to_bot ? '' : ' (الدكتور مش مربوط بالبوت، الملفات مااتبعتتش)'}${r.over_capacity ? ' · فوق العدد المتفق عليه في اليوم' : ''}`); render(); } catch { btn.disabled = false; }
  };
}
async function openLecture(id) {
  const l = await api('GET', '/api/lectures/' + id), coord = ['admin', 'coordinator', 'supervisor'].includes(ME.role), staff = coord, boss = ['admin', 'supervisor'].includes(ME.role), canPri = staff || ME.role === 'supervisor';
  const both = l.video_at && l.q_at, approved = l.video_ok_at && l.q_ok_at;
  const log = [[l.sent_at, 'اتبعتت للدكتور عبر البوت'], l.video_at && [l.video_at, 'الفيديو اتسلم' + (l.v_late ? ' (متأخر)' : '')], l.video_ok_at && [l.video_ok_at, 'الفيديو اتعتمد' + (l.ok_by_name ? ` (بواسطة ${l.ok_by_name})` : '')], l.q_at && [l.q_at, 'ملف الأسئلة اتسلم' + (l.q_late ? ' (متأخر)' : '')], l.q_ok_at && [l.q_ok_at, 'ملف الأسئلة اتعتمد' + (l.ok_by_name ? ` (بواسطة ${l.ok_by_name})` : '')], l.uploaded_at && [l.uploaded_at, 'اترفعت على Nerdio والقناة' + (l.uploaded_by_name ? ` (بواسطة ${l.uploaded_by_name})` : '') + (l.upload_late ? ` · متأخر على المسؤول ${l.coordinator || ''}${l.upload_both_late ? ' والمشرف' : ''}` : '')], ...(l.price_log || []).map(p => [p.at, `السعر اتغير من ${money(p.old)} لـ ${money(p.new)} (${p.by_name})`])].filter(Boolean).sort((a, b) => a[0] - b[0]);
  const ni = (n, lab, m) => `<label>${lab} (من ${m})<input type="number" name="${n}" min="0" max="${m}" value="${l[n] ?? ''}" ${approved ? '' : 'disabled'}></label>`;
  modal(`<b>#${l.id}</b> ${pill(...LS[l.state])}${l.deferred && l.state !== 'done' ? ' ' + pill('⏸ مستنية محاضرات أهم · مش متحسبة تأخير', 'pd') : ''}<div>${esc(l.name)}</div>`, `<p class="mut">${l.batch_code ? `<span dir="ltr">${esc(l.batch_code)}</span> · ${esc(l.university)} ${esc(l.batch_year)} · ` : ''}${esc(l.doctor)} · ${esc(l.type_label || TY()[l.type])}${l.covers_names && l.covers_names.length ? ` · على: ${esc(l.covers_names.join('، '))}` : ''} · السعر ${money(l.price)}${l.coordinator ? ' · ' + esc(l.coordinator) : ''}</p>
  ${l.has_lec_file ? `<div class="panel row sp" style="padding:12px 16px"><b>📎 ملف المحاضرة</b><div class="row"><a class="btn a sm" href="/api/lectures/${l.id}/file" target="_blank" rel="noopener">افتح الملف</a><button class="btn g sm" id="lftg">ابعتهولي على تليجرام</button></div></div>` : `<p class="mut">📎 المحاضرة دي اتبعتت من غير ملف.</p>`}
  <div class="two"><div class="panel"><h3>الفيديو</h3>${fcell(l, 'v')}</div><div class="panel"><h3>ملف الأسئلة</h3>${fcell(l, 'q')}</div></div>
  ${canPri ? `<div class="panel"><div class="two"><label>الأولوية (مش بتظهر للدكتور)<select id="lpri">${opts(Object.entries(PRI).map(([k, v]) => [k, v[0]]).reverse(), l.priority)}</select></label>${boss ? `<div>${l.excused ? `<p class="amber"><b>مستثناة من التأخير</b>${l.excuse_note ? '<br>' + esc(l.excuse_note) : ''}</p><button class="btn g sm" id="unex">إلغاء الاستثناء</button>` : `<p class="mut">لو قدّمت عليها محاضرات تانية فوق عدد المحاضرات المتفق عليه مع الدكتور في اليوم، استثنيها من التأخير.</p><button class="btn g sm" id="exl">استثناء من التأخير</button>`}</div>` : ''}</div></div>` : ''}
  <h3>سجل العمليات</h3><ul class="log">${log.map(([t, x]) => `<li><span class="mut">${fmt(t)}</span><br>${esc(x)}</li>`).join('')}</ul>
  ${staff ? `<div class="row" style="margin:14px 0">${(l.video_at || l.q_at) ? '<button class="btn g sm" id="fw">ابعتلي الملفات على تليجرام</button>' : ''}${coord && !l.settlement_id ? '<button class="btn g sm" id="pr">تعديل السعر</button>' : ''}${!l.q_at && !l.no_q ? '<button class="btn g sm" id="exq">إعفاء ملف الأسئلة</button>' : ''}${coord && l.no_q && !l.settlement_id ? '<button class="btn g sm" id="unexq">إلغاء إعفاء ملف الأسئلة</button>' : ''}${l.can_cancel ? '<button class="btn sm r" id="cx">مسح المحاضرة</button>' : ''}</div>
  <form id="af" class="panel"><h3>الاعتماد</h3>${l.video_at && !l.video_ok_at ? '<label class="chk"><input type="checkbox" name="video"> اعتماد الفيديو</label>' : ''}${l.q_at && !l.q_ok_at ? '<label class="chk"><input type="checkbox" name="q"> اعتماد ملف الأسئلة</label>' : ''}${!both ? '<p class="mut">المحاضرة مش هتتقفل غير لما الفيديو والأسئلة يوصلوا ويتعتمدوا.</p>' : ''}${(l.video_at && !l.video_ok_at) || (l.q_at && !l.q_ok_at) ? '<button class="btn sm">اعتماد</button>' : approved ? '<p class="ok">الاتنين معتمدين ✓</p>' : ''}</form>
  <form id="rf" class="panel"><h3>تقييم الجودة</h3><p class="mut">حرّك الشريط من 0 لـ 10. اللي ماتحركش يبقى "من غير تقييم" ومش بيتحسب صفر. ${l.video_at ? '' : 'التقييم بيتفتح لما الدكتور يسلّم.'}</p>
    ${qaRows(l)}${l.video_at ? '<button class="btn sm">حفظ التقييم</button>' : ''}${l.qa_at ? `<p class="mut" style="font-size:12px">آخر تقييم ${fmt(l.qa_at)}</p>` : ''}</form>
  ${approved ? `<div class="panel"><h3>الرفع</h3>${l.uploaded_at ? `<p class="ok">اترفعت ${fmt(l.uploaded_at)} ✓</p>` : `${ME.role === 'supervisor' && l.upload_late ? `<p class="red">المسؤول ${esc(l.coordinator || '')} اتأخر في الرفع. لو رفعتها انت، هتتسجل باسمك والتأخير هيفضل عليه.</p>` : ''}<p class="mut">ارفعها على Nerdio وقناة الدفعة وبعدين دوس هنا.</p><button class="btn a" id="up">تم الرفع</button>`}</div>` : ''}` : ''}`);
  const act = async (b, msg) => { await api('PATCH', '/api/lectures/' + id, b); toast(msg); openLecture(id); render(); };
  if ($('#lpri')) $('#lpri').onchange = () => act({ action: 'priority', priority: $('#lpri').value }, 'الأولوية اتغيرت');
  if ($('#unex')) $('#unex').onclick = () => act({ action: 'unexcuse' }, 'الاستثناء اتلغى');
  if ($('#exl')) $('#exl').onclick = () => { modal(`<b>استثناء #${l.id} من التأخير</b>`, '<form id="exf"><label>السبب<input name="note" placeholder="مثلاً: اتقدم عليها محاضرات مستعجلة"></label><button class="btn">استثناء</button></form>'); $('#exf').onsubmit = e => { e.preventDefault(); act({ action: 'excuse', note: new FormData(e.target).get('note') }, 'اتستثنت من التأخير'); }; };
  if (!staff) return;
  $('#af').onsubmit = e => { e.preventDefault(); const f = new FormData(e.target); act({ action: 'approve', video: !!f.get('video'), q: !!f.get('q') }, 'اتعتمد'); };
  bindQa(); $('#rf').onsubmit = e => { e.preventDefault(); const qa = {}; document.querySelectorAll('#rf [data-qa]').forEach(x => { qa[x.dataset.qa] = x.dataset.set === '1' ? Number(x.value) : null; }); act({ action: 'rate', qa }, 'التقييم اتحفظ'); };
  if ($('#up')) $('#up').onclick = () => { modal('<b>⬆️ اترفعت فين؟</b>', `<form id="upf"><label style="display:block"><input type="checkbox" name="dash" checked> على الداشبورد (Nerdio) مترتبة</label><label style="display:block"><input type="checkbox" name="chan" checked> على القناة الخاصة</label><p class="mut">لازم الاتنين عشان تاخد نقط «رفع وترتيب الفيديو».</p><button class="btn">تسجيل</button></form>`);
    $('#upf').onsubmit = async e => { e.preventDefault(); const f = e.target; if (!f.dash.checked && !f.chan.checked) return toast('علّم اترفعت فين'); dlg.close(); act({ action: 'uploaded', dash: f.dash.checked ? 1 : 0, chan: f.chan.checked ? 1 : 0 }, 'اتسجل الرفع'); }; };
  if ($('#exq')) $('#exq').onclick = () => act({ action: 'exempt_q' }, 'اتعفت من ملف الأسئلة');
  if ($('#unexq')) $('#unexq').onclick = () => act({ action: 'unexempt_q' }, 'الإعفاء اتلغى');
  if ($('#fw')) $('#fw').onclick = () => act({ action: 'forward' }, 'الملفات اتبعتتلك على تليجرام');
  if ($('#lftg')) $('#lftg').onclick = async () => { await api('POST', `/api/lectures/${l.id}/file/tg`); toast('الملف اتبعتلك على تليجرام ✓'); };
  if ($('#cx')) $('#cx').onclick = () => { modal(`<b>مسح المحاضرة #${l.id}</b>`, `<p>${esc(l.name)}</p><p class="red">المحاضرة هتتمسح نهائي بكل بياناتها وتقييمها، ومش هتتحسب في أي حساب. رسالتها هتتشال من عند الدكتور على البوت، ويوصله إنها اتلغت. متأكد؟</p><div class="row"><button class="btn r" id="cxy">أيوه، امسحها</button><button class="btn g" data-close>لا</button></div>`); $('#cxy').onclick = async () => { await api('PATCH', '/api/lectures/' + id, { action: 'cancel' }); dlg.close(); toast('اتمسحت'); render(); }; };
  if ($('#pr')) $('#pr').onclick = () => modal(`<b>تعديل سعر #${l.id}</b>`, `<form id="pf"><label>السعر الجديد<input type="number" step="0.01" min="0" name="price" value="${l.price}" required></label><p class="mut">التعديل بيتسجل باسمك والدكتور بيتبلّغ على البوت.</p><button class="btn">حفظ</button></form>`) || ($('#pf').onsubmit = async e => { e.preventDefault(); await api('PATCH', '/api/lectures/' + id, { action: 'price', price: new FormData(e.target).get('price') }); toast('السعر اتعدّل'); openLecture(id); render(); });
}

/* ----- tickets ----- */
const media = (src, mime, name) => { mime = mime || ''; if (/^audio|ogg|opus/.test(mime)) return `<div style="margin-top:10px"><audio controls preload="none" src="${esc(src)}" style="width:100%"></audio><a class="mut" href="${esc(src)}" target="_blank" rel="noopener">تحميل</a></div>`; if (mime.startsWith('image/')) return `<div style="margin-top:10px"><a href="${esc(src)}" target="_blank" rel="noopener"><img src="${esc(src)}" alt="" style="max-width:100%;border-radius:8px"></a></div>`; if (mime.startsWith('video/')) return `<div style="margin-top:10px"><video controls preload="none" src="${esc(src)}" style="width:100%;border-radius:8px"></video></div>`; return `<div style="margin-top:10px"><a class="btn g sm" href="${esc(src)}" target="_blank" rel="noopener">فتح ${esc(name || 'الملف')}</a></div>`; };
let TF = 'open';
const STG = { new: ['جديد · مستني يتبعت للدكتور', 'pd'], doctor: ['عند الدكتور', 'rv'], return: ['مستني يرجع لخدمة العملاء', 'warn'], deliver: ['مستني يتبعت للطالب', 'warn'], problem: ['مشكلة مفتوحة', 'bad'], closed: ['مقفولة', 'ok'] };
V.tickets = async () => {
  const [ts, bs] = await Promise.all([api('GET', '/api/tickets' + (TF === 'open' ? '?open=1' : '')), api('GET', '/api/batches')]); if (TF === 'closed') { const cl = ts.filter(t => t.closed_at); ts.length = 0; ts.push(...cl); } cache.batches = bs; cache.tickets = ts;
  const mineFirst = ME.role === 'cs' ? ['deliver'] : ME.role === 'coordinator' ? ['new', 'return', 'problem'] : [];
  ts.sort((a, b) => (mineFirst.includes(b.stage) - mineFirst.includes(a.stage)));
  const rcs = ME.role === 'cs' ? await rankCard() : '';
  $('#main').innerHTML = `${rcs}<div class="row sp"><h2>الأسئلة والمشاكل</h2>${['admin', 'cs', 'coordinator', 'supervisor'].includes(ME.role) ? `<div class="row" style="gap:6px;flex-wrap:wrap">${ts.some(t => !t.closed_at && t.sent_doctor_at && !t.reply_at) ? '<button class="btn g" id="rmd">🔔 ذكّر الدكاترة المتأخرين</button>' : ''}<button class="btn a" id="nt">+ تذكرة جديدة</button></div>` : ''}</div>
  <p class="note">مسؤول الدفعة معاه ${esc(ME.settings.coord_reply_minutes)} دقيقة يرجّع رد الدكتور، وخدمة العملاء معاها ${esc(ME.settings.cs_reply_minutes)} دقيقة توصّله للطالب.</p>
  <div class="tabs"><button data-tf="open" class="${TF === 'open' ? 'on' : ''}">المفتوحة</button><button data-tf="closed" class="${TF === 'closed' ? 'on' : ''}">المقفولة (تقدر تفتحها تاني)</button><button data-tf="all" class="${TF === 'all' ? 'on' : ''}">الكل</button></div>
  <div class="panel" style="padding:6px 10px">${ts.length ? `<table class="stack"><thead><tr><th>#</th><th>النوع</th><th>الدفعة</th><th>النص</th><th>المرحلة</th><th>الوقت</th><th></th></tr></thead><tbody>${ts.map(t => `<tr><td><b>${t.id}</b></td><td>${t.kind === 'question' ? 'سؤال' : 'مشكلة'}</td><td dir="ltr">${esc(t.batch_code)}</td><td>${esc(t.body.slice(0, 90))}${t.has_att ? ' <span class="p pd">مرفق</span>' : ''}${t.reply_file_id ? ' <span class="p rv">رد صوتي/ملف</span>' : ''}${t.student ? `<div class="mut">${esc(t.student)}</div>` : ''}${t.priority >= 2 ? ` <span class="p bad">${PRI[t.priority][0]}</span>` : ''}${t.direct ? ' <span class="p rv">سؤال لدكتور</span>' : ''}${t.to_sup ? ' <span class="p bad">📣 شكوى للمشرف</span>' : ''}${t.due_at && !t.closed_at ? `<div class="${t.due_late ? 'red' : 'mut'}">المهلة: ${fmt(t.due_at)}${t.due_late ? ' · عدّت' : ''}</div>` : ''}</td><td>${pill(...STG[t.stage])}${t.coord_late ? '<div class="mut red">المسؤول اتأخر</div>' : ''}${t.cs_late ? '<div class="mut red">خدمة العملاء اتأخرت</div>' : ''}</td><td>${fmt(t.created_at)}</td><td><button class="btn g sm" data-tk="${t.id}">فتح</button></td></tr>`).join('')}</tbody></table>` : empty('مفيش تذاكر')}</div>`;
  document.querySelectorAll('[data-tf]').forEach(b => (b.onclick = () => { TF = b.dataset.tf; V.tickets(); }));
  if ($('#nt')) $('#nt').onclick = newTicket;
  if ($('#rmd')) $('#rmd').onclick = async () => { $('#rmd').disabled = true; try { const r = await api('POST', '/api/tickets/remind-doctors'); toast(r.sent ? `اتبعت تذكير لـ ${r.sent} دكتور ✓` : 'مفيش دكاترة مربوطين مستنيين رد'); } catch (e) { toast(e.message); } $('#rmd').disabled = false; };
};
function newTicket() {
  modal('<b>تذكرة جديدة</b>', `<form id="tf"><div class="two"><label>النوع<select name="kind" id="tkind">${opts([['question', 'سؤال طالب'], ['problem', 'مشكلة']], 'question')}</select></label><label>الدفعة<select name="batch_id" id="tb" required>${opts(cache.batches.map(b => [b.id, b.code + ' · ' + b.uni]), '', 'اختار الدفعة')}</select></label></div>
  <label>المحاضرة (للأسئلة)<select name="lecture_id" id="tl"><option value="">—</option></select></label><label id="tto" hidden>يروح لمين؟<select name="to" id="ttos"></select></label><label id="tgd" hidden>الدكتور (السؤال هيروحله على طول)<select name="doctor_id" id="tdoc"><option value="">اختار الدكتور</option></select></label>
  <label>النص (لو السؤال ريكورد بس سيبه فاضي)<textarea name="body"></textarea></label><label>ريكورد أو صورة أو ملف السؤال (اختياري)<input type="file" name="att" accept="audio/*,image/*,video/*,.pdf,.ogg,.opus,.m4a,.mp3"></label><button class="btn a">فتح التذكرة</button></form>`);
  $('#tb').onchange = async () => { const ls = await api('GET', '/api/lectures?limit=200&batch=' + $('#tb').value); $('#tl').innerHTML = '<option value="">—</option><option value="doc">👨‍⚕️ سؤال لدكتور (من غير محاضرة)</option>' + ls.map(l => `<option value="${l.id}">#${l.id} ${esc(l.name)} · ${esc(l.doctor)}</option>`).join(''); };
  const toOpts = () => { const pb = $('#tkind').value === 'problem', g = $('#tl').value === 'doc';
    $('#ttos').innerHTML = pb ? opts([['coord', 'مسؤول الدفعة'], ['sup', '📣 مشرف الدفعة (شكوى، المسؤول مش هيشوفها)']], 'coord') : opts([['doctor', 'دكتور المحاضرة على طول'], ['coord', 'مسؤول الدفعة (يرد بنفسه أو يبعته)']], 'doctor');
    $('#tto').hidden = pb ? false : (!$('#tl').value || g); };
  toOpts(); $('#tkind').addEventListener('change', toOpts);
  $('#tl').onchange = async () => { const g = $('#tl').value === 'doc'; $('#tgd').hidden = !g; toOpts(); if (g && $('#tdoc').options.length < 2) { const ds = cache.doctors || (cache.doctors = await api('GET', '/api/doctors')); $('#tdoc').innerHTML += ds.map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join(''); } };
  $('#tf').onsubmit = async e => { e.preventDefault(); const fd = new FormData(e.target);
    if (fd.get('lecture_id') === 'doc') { if (!fd.get('doctor_id')) return toast('اختار الدكتور'); fd.set('lecture_id', ''); } else fd.delete('doctor_id');
    if (!String(fd.get('body')).trim() && !(fd.get('att') && fd.get('att').size)) return toast('اكتب السؤال أو ارفع الريكورد'); const btn = e.target.querySelector('button'); btn.disabled = true; try { const r = await api('POST', '/api/tickets', fd); dlg.close(); toast('التذكرة اتفتحت #' + r.id); render(); } catch { btn.disabled = false; } };
}
async function openTicket(id) {
  let t = (cache.tickets || []).find(x => x.id === id);
  if (!t) { const ts = await api('GET', '/api/tickets'); t = ts.find(x => x.id === id); if (!t) return toast('مش موجودة'); }
  t = { ...t, parts: t.parts_count ? await api('GET', `/api/tickets/${id}/parts`) : [] };
  const coord = ['admin', 'coordinator', 'supervisor'].includes(ME.role), cs = ['admin', 'cs'].includes(ME.role), byS = x => (x && x.role !== 'coordinator' ? ` · بواسطة ${x.name}${x.role === 'supervisor' ? ' (المشرف)' : ''}` : '');
  const log = [[t.created_at, `اتفتحت بواسطة ${t.created_by_name}`], t.sent_doctor_at && [t.sent_doctor_at, `اتبعتت لـ ${t.doctor}${t.direct ? ' مباشرة من خدمة العملاء' : byS(t.by.sent)}`], t.reply_at && [t.reply_at, `الدكتور رد (بعد ${dur(t.reply_at - t.sent_doctor_at)})`], t.returned_at && [t.returned_at, `رجعت لخدمة العملاء (بعد ${dur(t.returned_at - t.reply_at)})${t.coord_late ? ` · متأخر على المسؤول${t.both_late ? ' والمشرف' : ''}` : ''}${byS(t.by.returned)}`], t.delivered_at && [t.delivered_at, `اتبعتت للطالب (بعد ${dur(t.delivered_at - t.returned_at)})${t.cs_late ? ' · متأخر' : ''}`], t.kind === 'problem' && t.closed_at && [t.closed_at, 'اتحلت واتقفلت' + byS(t.by.closed)], t.due_at && [t.due_at, `المهلة المطلوبة${t.due_late ? ' (عدّت)' : ''}`]].filter(Boolean);
  let act = '';
  if ((coord || cs) && !t.closed_at) act += `<div class="panel"><div class="two"><label>الأولوية<select id="tpri">${opts(Object.entries(PRI).map(([k, v]) => [k, v[0]]).reverse(), t.priority)}</select></label><label>المهلة${t.due_at ? ` (دلوقتي ${fmt(t.due_at)})` : ''}<select id="tdu2">${opts([['', '— زي ما هي —'], ['0', 'شيل المهلة'], ['1', 'ساعة من دلوقتي'], ['3', '3 ساعات'], ['6', '6 ساعات'], ['12', '12 ساعة'], ['24', '24 ساعة']], '')}</select></label></div></div>`;
  if (ME.role === 'supervisor' && !t.closed_at && ['new', 'return', 'problem'].includes(t.stage)) act += `<p class="amber">انت المشرف: لو المسؤول اتأخر تقدر تعمل الخطوة دي بنفسك. هتتسجل باسمك، والتأخير هيفضل على المسؤول.</p>`;
  if (t.stage === 'new' && coord) act += `<form id="tsr" class="panel"><h3>✍️ هرد أنا</h3><p class="mut">لو عارف الإجابة اكتبها هنا، وهتروح لخدمة العملاء على طول.</p><textarea name="reply" required></textarea><button class="btn a sm">إرسال الرد لخدمة العملاء</button></form>`;
  if (t.stage === 'new' && coord) { const ds = cache.doctors || (cache.doctors = await api('GET', '/api/doctors')); act += `<form id="ta" class="panel"><h3>ابعت السؤال للدكتور</h3><label>الدكتور<select name="doctor_id" required>${opts(ds.map(d => [d.id, d.name]), t.doctor_id, 'اختار')}</select></label><button class="btn a">إرسال عبر البوت</button></form>`; }
  if (t.sent_doctor_at && !t.reply_at && !t.closed_at && (coord || cs)) act += `<div class="panel row sp" style="gap:8px;flex-wrap:wrap"><span>⏳ مستني رد ${esc(t.doctor || 'الدكتور')} من ${dur(Date.now() - t.sent_doctor_at)}</span><button class="btn g sm" id="tnud">🔔 ذكّر الدكتور دلوقتي</button></div>`;
  if (t.stage === 'doctor' && coord) act += `<form id="tr" class="panel"><h3>الدكتور لسه مارد</h3><p class="mut">لو رد عليك برة البوت اكتب الرد هنا.</p><textarea name="reply" required></textarea><button class="btn sm">تسجيل الرد</button></form>`;
  if (t.stage === 'return' && coord) act += `<div class="panel"><h3>رجّع الرد لخدمة العملاء</h3><button class="btn a" id="tret">تم، الرد رجع لخدمة العملاء</button></div>`;
  if (t.stage === 'deliver' && cs) act += `<div class="panel"><h3>ابعت الرد للطالب</h3><button class="btn a" id="tdel">تم، الرد اتبعت للطالب</button></div>`;
  if (t.stage === 'problem' && coord && !t.sent_doctor_at) { const ds = cache.doctors || (cache.doctors = await api('GET', '/api/doctors')); act += `<form id="ta" class="panel"><h3>ابعت المشكلة لدكتور (لو محتاجة رده)</h3><label>الدكتور<select name="doctor_id" required>${opts(ds.map(d => [d.id, d.name]), t.doctor_id, 'اختار')}</select></label><button class="btn g sm">إرسال للدكتور</button></form>`; }
  if (t.stage === 'problem' && (coord || cs)) act += `<form id="tc" class="panel"><h3>قفل المشكلة</h3><label>اتحلت إزاي<textarea name="resolution" required></textarea></label><button class="btn a">قفل</button></form>`;
  if (t.kind === 'question' && !t.closed_at && t.stage !== 'deliver' && (coord || cs)) act += `<details class="panel"><summary><b>🔒 قفل السؤال من غير ما يكمّل</b> <span class="mut">(الطالب اتحلت مشكلته أو السؤال اتكرر)</span></summary><form id="tc" style="margin-top:8px"><label>السبب<textarea name="resolution" required placeholder="مثلًا: الطالب لقى الإجابة / سؤال مكرر"></textarea></label><button class="btn sm">قفل السؤال</button></form></details>`;
  if (t.closed_at && (coord || cs)) act += `<div class="panel"><h3>🔓 افتحه تاني</h3><p class="mut">${t.kind === 'question' ? 'لو اتقفل بالغلط هيرجع عند «ابعت للطالب» بنفس الرد.' : 'لو اتقفلت بالغلط هترجع مفتوحة.'}</p><button class="btn a sm" id="tro">افتحه تاني زي ما كان</button>
    <form id="trb" style="margin-top:10px"><label>${t.kind === 'question' ? 'أو الطالب لسه مش فاهم؟ رجّعه للي رد بنفس الكود' : 'أو المشكلة لسه موجودة؟ رجّعها بنفس الكود'}<textarea name="note" required placeholder="${t.kind === 'question' ? 'الطالب لسه مش فاهم إيه بالظبط' : 'إيه اللي لسه حاصل'}"></textarea></label><button class="btn sm">رجّعه</button></form></div>`;
  if (ME.role === 'admin') act += `<div class="row" style="margin-top:12px"><button class="btn sm r" id="tdx">مسح التذكرة</button></div>`;
  modal(`<b>${t.kind === 'question' ? 'سؤال' : 'مشكلة'} #${t.id}</b> ${pill(...STG[t.stage])}`, `<p class="mut"><span dir="ltr">${esc(t.batch_code)}</span>${t.lecture ? ' · ' + esc(t.lecture) : ''}${t.student ? ' · الطالب: ' + esc(t.student) : ''}</p><div class="panel">${esc(t.body)}${t.has_att ? media(`/api/tickets/${t.id}/attachment`, t.att_mime, t.att_name) : ''}${partsHtml(t.parts)}</div>${(cs || coord) && !t.reply_at && !t.closed_at ? `<form id="tpart" class="panel"><b>➕ إضافة للسؤال</b> <span class="mut">(لو الطالب بعت حاجة زيادة)</span><textarea name="body" rows="2"></textarea><div class="row sp"><input type="file" name="file" style="max-width:60%"><button class="btn g sm">إضافة</button></div></form>` : ''}${t.reply ? `<div class="panel"><h3>رد الدكتور</h3>${esc(t.reply)}${t.has_reply_file ? media(`/api/tickets/${t.id}/reply-file`, t.reply_mime || { voice: 'audio/ogg', audio: 'audio/mpeg', photo: 'image/jpeg', video: 'video/mp4', video_note: 'video/mp4' }[t.reply_kind] || '', 'رد الدكتور') + '<div style="margin-top:8px"><button class="btn g sm" id="tfw">ابعتلي الرد على تليجرام</button> <span class="mut">لو الصوت مش بيشتغل عندك</span></div>' : ''}</div>` : ''}${t.resolution ? `<div class="panel"><h3>الحل</h3>${esc(t.resolution)}</div>` : ''}<h3>المراحل</h3><ul class="log">${log.map(([a, x]) => `<li><span class="mut">${fmt(a)}</span><br>${esc(x)}</li>`).join('')}</ul>${act}`);
  const go = async (b, m) => { await api('PATCH', '/api/tickets/' + id, b); dlg.close(); toast(m); render(); };
  if ($('#ta')) $('#ta').onsubmit = e => { e.preventDefault(); go({ action: 'send_doctor', doctor_id: new FormData(e.target).get('doctor_id') }, 'اتبعت للدكتور'); };
  if ($('#tr')) $('#tr').onsubmit = e => { e.preventDefault(); go({ action: 'set_reply', reply: new FormData(e.target).get('reply') }, 'الرد اتسجل'); };
  if ($('#tret')) $('#tret').onclick = () => go({ action: 'return' }, 'رجع لخدمة العملاء');
  if ($('#tdel')) $('#tdel').onclick = () => go({ action: 'deliver' }, 'التذكرة اتقفلت');
  if ($('#tnud')) $('#tnud').onclick = async () => { try { const r = await api('POST', `/api/tickets/${t.id}/nudge`); toast(`اتبعت تذكير لـ ${r.doctor} ✓`); } catch (e) { toast(e.message); } };
  if ($('#tro')) $('#tro').onclick = () => go({ action: 'reopen' }, 'اتفتحت تاني');
  if ($('#trb')) $('#trb').onsubmit = e => { e.preventDefault(); go({ action: 'reopen', mode: 'back', note: new FormData(e.target).get('note') }, 'رجعت للي رد بنفس الكود'); };
  if ($('#tpart')) $('#tpart').onsubmit = async e => { e.preventDefault(); const fd = new FormData(e.target); if (!(fd.get('file') && fd.get('file').size)) fd.delete('file'); await api('POST', `/api/tickets/${id}/parts`, fd); dlg.close(); toast('اتضافت للسؤال ✓'); render(); };
  if ($('#tsr')) $('#tsr').onsubmit = e => { e.preventDefault(); go({ action: 'self_reply', reply: new FormData(e.target).get('reply') }, 'ردك راح لخدمة العملاء'); };
  if ($('#tpri')) $('#tpri').onchange = async () => { await api('PATCH', '/api/tickets/' + id, { action: 'priority', priority: $('#tpri').value }); toast('الأولوية اتغيرت'); render(); };
  if ($('#tdu2')) $('#tdu2').onchange = async () => { if ($('#tdu2').value === '') return; await api('PATCH', '/api/tickets/' + id, { action: 'due', due_hours: $('#tdu2').value }); toast('المهلة اتغيرت'); dlg.close(); render(); };
  if ($('#tfw')) $('#tfw').onclick = async () => { await api('PATCH', '/api/tickets/' + id, { action: 'forward' }); toast('الرد اتبعتلك على تليجرام'); };
  if ($('#tdx')) $('#tdx').onclick = () => { if ($('#tdx').dataset.sure) return go({ action: 'delete' }, 'اتمسحت'); $('#tdx').dataset.sure = 1; $('#tdx').textContent = 'متأكد؟ دوس تاني للمسح'; };
  if ($('#tc')) $('#tc').onsubmit = e => { e.preventDefault(); go({ action: 'close', resolution: new FormData(e.target).get('resolution') }, t.kind === 'question' ? 'السؤال اتقفل' : 'المشكلة اتقفلت'); };
}

/* ----- doctor: questions sent to me ----- */
V.myq = async () => {
  const qs = await api('GET', '/api/my-questions'), open = qs.filter(q => !q.reply_at);
  const card = q => `<div class="panel"${q.urgent && !q.reply_at ? ' style="border-color:var(--red)"' : ''}><div class="row sp"><b>${q.kind === 'problem' ? 'مشكلة' : 'سؤال'} #${q.id}</b><span class="mut">${fmt(q.sent_doctor_at)}</span></div>
    ${q.urgent && !q.reply_at ? '<p class="red"><b>🔴 مستعجل – لازم يترد عليه على طول</b></p>' : ''}${q.lecture ? `<p class="mut">على محاضرة: ${esc(q.lecture)}</p>` : ''}${q.due_at && !q.reply_at ? `<p class="${Date.now() > q.due_at ? 'red' : 'mut'}">مطلوب الرد قبل: ${fmt(q.due_at)}</p>` : ''}
    <div style="white-space:pre-wrap">${esc(q.body)}</div>${q.has_att ? media(`/api/tickets/${q.id}/attachment`, q.att_mime) : ''}${partsHtml(q.parts)}
    ${q.reply_at ? `<div class="panel" style="margin-top:10px"><b>ردك</b> <span class="mut">${fmt(q.reply_at)}</span><div style="white-space:pre-wrap">${esc(q.reply)}</div>${q.has_reply_file ? media(`/api/tickets/${q.id}/reply-file`, q.reply_kind === 'voice' ? 'audio/ogg' : '') : ''}</div>`
    : `<form data-rq="${q.id}" style="margin-top:10px"><textarea name="reply" placeholder="اكتب ردك هنا"></textarea><div class="row"><button type="button" class="btn g sm" data-rec="${q.id}">🎙 سجّل ريكورد</button><span class="mut" id="rs${q.id}"></span></div><label>أو ارفع ملف (ريكورد، صورة، PDF)<input type="file" name="file" accept="audio/*,image/*,video/*,.pdf"></label><button class="btn a">إرسال الرد</button></form>`}</div>`;
  $('#main').innerHTML = `<h2>الأسئلة${open.length ? ` · ${open.length} مستنية ردك` : ''}</h2><p class="note">أسئلة الطلبة اللي اتبعتتلك. ترد من هنا أو من البوت (Reply على رسالة السؤال)، والرد بيروح لمسؤول الدفعة.</p>${qs.length ? qs.map(card).join('') : empty('مفيش أسئلة لسه')}`;
  const recs = {};
  document.querySelectorAll('[data-rec]').forEach(b => (b.onclick = async () => {
    const id = b.dataset.rec, st = $('#rs' + id);
    if (recs[id] && recs[id].state === 'recording') { recs[id].stop(); b.textContent = '🎙 سجّل تاني'; return; }
    try { const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); const mr = new MediaRecorder(stream), ch = []; recs[id] = mr;
      mr.ondataavailable = e => ch.push(e.data); mr.onstop = () => { stream.getTracks().forEach(t => t.stop()); recs[id].blob = new Blob(ch, { type: mr.mimeType || 'audio/webm' }); st.textContent = 'الريكورد جاهز ✓'; };
      mr.start(); b.textContent = '⏹ وقّف التسجيل'; st.textContent = 'بيسجّل…'; } catch { toast('المتصفح مش سامح بالمايك، ارفع ملف بدل كده'); }
  }));
  document.querySelectorAll('[data-rq]').forEach(f => (f.onsubmit = async e => {
    e.preventDefault(); const id = f.dataset.rq, r = recs[id], txt = f.querySelector('textarea').value.trim(), up = f.querySelector('input[type=file]').files[0];
    const file = r && r.blob ? new File([r.blob], 'reply.' + ((r.blob.type.split('/')[1] || 'webm').split(';')[0]), { type: r.blob.type }) : up || null;
    if (!txt && !file) return toast('اكتب ردك أو سجّل ريكورد');
    const body = new FormData(); body.set('reply', txt); if (file) body.set('file', file, file.name);
    const btn = f.querySelector('.btn.a'); btn.disabled = true;
    try { await api('POST', `/api/my-questions/${id}/reply`, body); toast('الرد اتبعت ✓'); V.myq(); } catch { btn.disabled = false; }
  }));
};

/* ----- checklist ----- */
// v2.29 the task list: coordinator (as before), supervisor (every item needs a written note), and the history for admin/supervisor
const CKH = { tab: '', user: '', from: '', to: '' };
async function ckHistory(el) {
  const ppl = await api('GET', '/api/checklist/people'); if (!CKH.user && ppl[0]) CKH.user = String(ppl[0].id);
  const td = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10), back = n => new Date(Date.now() + 2 * 3600e3 - n * 864e5).toISOString().slice(0, 10);
  if (!CKH.from) { CKH.from = back(6); CKH.to = td; }
  const r = CKH.user ? await api('GET', `/api/checklist/history?user=${CKH.user}&from=${CKH.from}&to=${CKH.to}`) : null;
  const tot = r ? r.days.reduce((a, d) => a + d.done, 0) : 0, all_ = r ? r.days.reduce((a, d) => a + d.total, 0) : 0;
  el.innerHTML = `<div class="panel row" style="flex-wrap:wrap;gap:6px;align-items:center"><select id="ckp" style="width:auto">${opts(ppl.map(p => [p.id, `${p.name} · ${p.role === 'supervisor' ? 'مشرف' : 'ماسك دفعات'}`]), CKH.user)}</select>
    ${[['إمبارح', 1, 1], ['آخر أسبوع', 6, 0], ['آخر أسبوعين', 13, 0], ['آخر شهر', 29, 0]].map(([l, a, b]) => `<button class="btn ${CKH.from === back(a) && CKH.to === (b ? back(1) : td) ? '' : 'g'} sm" data-ckr="${a}:${b}">${l}</button>`).join('')}
    <label>من <input type="date" id="ckf" value="${CKH.from}"></label><label>لحد <input type="date" id="ckt" value="${CKH.to}"></label></div>
    ${r ? `<div class="kpis">${kpi(`${tot}/${all_}`, 'مهام اتعملت ببيان')}${kpi(all_ ? Math.round(tot / all_ * 100) + '%' : '—', 'نسبة الالتزام', all_ && tot / all_ < 0.7)}${kpi(r.days.filter(d => !d.done).length, 'أيام ما اتعملش فيها حاجة', r.days.some(d => !d.done))}</div>
    ${r.person.role === 'supervisor' ? `<p class="mut">المهمة بتتحسب بس لو مكتوب تحتها بيان (${r.note_min} حروف على الأقل).</p>` : ''}
    ${r.days.map(d => `<details class="panel" ${d.done < d.total ? 'open' : ''}><summary><b>${d.day}</b> ${pill(`${d.done}/${d.total}`, d.done === d.total ? 'ok' : d.done ? 'warn' : 'bad')}</summary>
      ${d.items.map(it => `<div style="padding:6px 0;border-bottom:1px solid var(--line)"><div>${it.counted ? '✅' : it.done ? '⚠️' : '❌'} <b>${esc(it.label)}</b>${it.done_at ? ` <span class="mut">${new Date(it.done_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span>` : ''}${it.done && !it.counted ? ' <span class="red">علّم عليها من غير بيان</span>' : ''}</div>${it.note ? `<div class="mut" style="white-space:pre-wrap;margin-inline-start:24px">${esc(it.note)}</div>` : ''}</div>`).join('')}
      ${d.weekly.length ? `<div class="mut" style="margin-top:6px">الأسبوعية: ${d.weekly.map(w => `${w.done ? '✅' : '❌'} ${esc(w.label)}${w.note ? ` (${esc(w.note)})` : ''}`).join(' · ')}</div>` : ''}</details>`).join('')}` : '<p class="mut">مفيش حد تقدر تشوف مهامه.</p>'}`;
  const re = () => V.checklist(); $('#ckp').onchange = () => { CKH.user = $('#ckp').value; re(); };
  el.querySelectorAll('[data-ckr]').forEach(b => (b.onclick = () => { const [a, z] = b.dataset.ckr.split(':').map(Number); CKH.from = back(a); CKH.to = z ? back(1) : td; re(); }));
  const dt = () => { CKH.from = $('#ckf').value || CKH.from; CKH.to = $('#ckt').value || CKH.to; re(); }; $('#ckf').onchange = dt; $('#ckt').onchange = dt;
}
V.checklist = async () => {
  const me = ME.role, tabs = me === 'supervisor' ? [['today', 'مهامي النهارده'], ['hist', '📜 سجل المهام']] : [];
  if (me === 'admin') CKH.tab = 'hist'; else if (!CKH.tab || !tabs.length) CKH.tab = 'today';
  if (CKH.tab === 'hist') { $('#main').innerHTML = `${tabs.length ? `<div class="row" style="gap:6px;margin-bottom:10px">${tabs.map(([k, l]) => `<button class="btn ${CKH.tab === k ? '' : 'g'} sm" data-ckt="${k}">${l}</button>`).join('')}</div>` : ''}<h2>📜 سجل المهام</h2><p class="note">اختار الشخص والفترة وشوف كل يوم: عمل إيه وكتب إيه تحت كل مهمة، وإيه اللي ما اتعملش. مفيد للإشراف المفاجئ: افتح يوم معيّن وقارنه باللي حصل فعلًا في القنوات.</p><div id="ckh"></div>`;
    document.querySelectorAll('[data-ckt]').forEach(b => (b.onclick = () => { CKH.tab = b.dataset.ckt; V.checklist(); })); return ckHistory($('#ckh')); }
  if (me === 'supervisor') {
    const r = await api('GET', '/api/checklist'), h = r.hint || {}, done = r.items.filter(i => i.done && i.note.trim().length >= r.note_min).length;
    const hints = { problems: `${h.problems ? `<span class="red">${h.problems} مشكلة مفتوحة</span>` : 'مفيش مشاكل مفتوحة ✓'} · اتحل النهارده ${h.solved || 0}`, new_docs: h.newDocs ? `${h.newDocs} دكتور جديد آخر 30 يوم` : '', team: h.lfLate ? `<span class="red">${h.lfLate} ملف ليدرز متأخر</span>` : 'مفيش ملفات ليدرز متأخرة ✓', feedback: h.fbOpen ? `<span class="red">${h.fbOpen} فيدباك سيء/مشكلة مفتوح</span>` : 'مفيش فيدباك مفتوح ✓', old_doc: h.unrated ? `${h.unrated} محاضرة لسه ما اتقيمتش آخر أسبوعين` : '' };
    $('#main').innerHTML = `<div class="row" style="gap:6px;margin-bottom:10px">${tabs.map(([k, l]) => `<button class="btn ${CKH.tab === k ? '' : 'g'} sm" data-ckt="${k}">${l}</button>`).join('')}</div><h2>مهام النهارده · ${done}/${r.items.length}</h2>
    <p class="note">التقرير اليومي بتاعك. علّم على كل مهمة لما تخلصها واكتب تحتها البيان: عملت إيه بالظبط ولقيت إيه. <b>المهمة اللي من غير بيان ما بتتحسبش</b>، وده داخل في نقطك (بند «مراجعة الداشبورد ومهام اليوم»).</p>
    ${r.items.map(it => `<div class="panel" style="margin-bottom:10px"><label class="chk" style="margin:0"><input type="checkbox" data-item="${it.key}" ${it.done ? 'checked' : ''}> <span>${esc(it.label)}</span></label>${hints[it.key] ? `<div class="mut" style="margin:4px 30px 0 0">${hints[it.key]}</div>` : ''}<textarea data-note="${it.key}" placeholder="البيان: عملت إيه بالظبط؟" style="margin-top:8px;min-height:60px">${esc(it.note)}</textarea>${it.done && it.note.trim().length < r.note_min ? '<div class="red">⚠️ محتاجة بيان عشان تتحسب</div>' : ''}</div>`).join('')}`;
    document.querySelectorAll('[data-ckt]').forEach(b => (b.onclick = () => { CKH.tab = b.dataset.ckt; V.checklist(); }));
    const save = async key => { const c = document.querySelector(`[data-item="${key}"]`), n = document.querySelector(`[data-note="${key}"]`).value;
      if (c.checked && n.trim().length < r.note_min) { c.checked = false; toast('اكتب البيان الأول (عملت إيه بالظبط)، وبعدين علّم عليها'); return; }
      await api('PUT', '/api/checklist', { item: key, done: c.checked, note: n }); toast('اتحفظ ✓'); V.checklist(); };
    document.querySelectorAll('[data-item]').forEach(c => (c.onchange = () => save(c.dataset.item)));
    document.querySelectorAll('[data-note]').forEach(t => (t.onchange = () => { const c = document.querySelector(`[data-item="${t.dataset.note}"]`); if (c.checked || t.value.trim().length >= r.note_min) { c.checked = c.checked || false; save(t.dataset.note); } }));
    return;
  }
  const r = await api('GET', '/api/checklist'); const s = r.summary;
  const hints = { uploaded: s.toUpload ? `<span class="red">فيه ${s.toUpload} محاضرة مستنية رفع</span>` : 'مفيش محاضرات مستنية رفع ✓', remind: s.lateNow ? `<span class="red">${s.lateNow} محاضرة متأخرة</span> · البوت بيفكّر الدكاترة لوحده` : 'مفيش متأخر ✓', questions: s.ticketsLate ? `<span class="red">${s.ticketsLate} تذكرة عدّت المهلة</span>` : '' };
  const row = it => `<div class="panel" style="margin-bottom:10px"><label class="chk" style="margin:0"><input type="checkbox" data-item="${it.key}" ${it.done ? 'checked' : ''}> <span>${esc(it.label)}</span></label>${hints[it.key] ? `<div class="mut" style="margin:4px 30px 0 0">${hints[it.key]}</div>` : ''}<textarea data-note="${it.key}" placeholder="اكتب عملت إيه" style="margin-top:8px;min-height:56px">${esc(it.note)}</textarea></div>`;
  const done = r.items.filter(i => !i.weekly && i.done).length, tot = r.items.filter(i => !i.weekly).length;
  $('#main').innerHTML = `<h2>مهام النهارده · ${done}/${tot}</h2><p class="note">علّم على كل مهمة لما تخلصها واكتب تحتها عملت إيه. الليستة دي بتتجمع في تقرير يوصل لمشرفك آخر اليوم.</p>
  <h3>اليومية</h3>${r.items.filter(i => !i.weekly).map(row).join('')}<h3 style="margin-top:18px">الأسبوعية</h3>${r.items.filter(i => i.weekly).map(row).join('')}`;
  const save = async key => { await api('PUT', '/api/checklist', { item: key, done: document.querySelector(`[data-item="${key}"]`).checked, note: document.querySelector(`[data-note="${key}"]`).value }); toast('اتحفظ'); };
  document.querySelectorAll('[data-item]').forEach(c => (c.onchange = () => save(c.dataset.item)));
  document.querySelectorAll('[data-note]').forEach(t => (t.onchange = () => save(t.dataset.note)));
};

/* ----- reports ----- */
async function autoReport(day) {
  const r = await api('GET', '/api/daily-report?day=' + day), d = r.delivered, miss = r.team.filter(x => x.missing.length), O = r.outcome || { ok: [], late: [], open: [] };
  const tbl = (head, rows) => `<table class="stack"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
  const html = `<section class="panel" id="autorep"><div class="row sp"><h3 style="margin:0">التقرير التلقائي · ${esc(r.day)}</h3><span class="row"><button class="btn g sm" id="arcp">نسخ كنص</button><button class="btn g sm" id="artg">ابعتهولي على تليجرام</button></span></div>
  <p class="mut">بيتعمل لوحده من الداتا. ${day === ME.today ? 'الأرقام لحد دلوقتي.' : 'الأرقام زي ما كانت آخر اليوم ده.'}</p>
  <div class="kpis">${kpi(d.n, 'محاضرة اتشرحت')}${kpi(money(d.total), 'إجمالي سعرهم')}${kpi(r.late.length, 'محاضرة متأخرة', r.late.length)}${kpi(r.problems.length, 'مشكلة مفتوحة', r.problems.length)}${kpi(r.lateQ.length, 'سؤال متأخر', r.lateQ.length)}${kpi(miss.length, r.ck_due ? 'ناقصهم تاسكات' : 'ناقصهم تاسكات (لسه قدامهم وقت)', miss.length)}</div>
  ${Object.keys(d.byType).length ? `<p>${Object.entries(d.byType).map(([t, x]) => `${TY()[t]}: ${x.n} = ${money(x.sum)}`).join(' · ')}</p>` : ''}
  <h3>المحاضرات المتأخرة (${r.late.length})</h3>${r.late.length ? tbl(['المحاضرة', 'الدكتور', 'متأخرة من', 'ناقص', 'المسؤول', 'المشرف'], r.late.map(l => `<tr class="click" data-lec="${l.id}"><td><b>#${l.id} ${esc(l.name)}</b><div class="mut"><span dir="ltr">${esc(l.batch_code)}</span> · الديدلاين ${fmt(l.since)}${l.priority >= 2 ? ' · ' + PRI[l.priority][0] : ''}</div></td><td>${esc(l.doctor)}</td><td class="red">${dur(l.late_ms)}</td><td>${esc(l.missing.join(' و'))}</td><td>${esc(l.coordinator)}</td><td>${esc(l.supervisor)}</td></tr>`)) : '<p class="ok">مفيش محاضرات متأخرة ✓</p>'}
  <h3>المشاكل المفتوحة (${r.problems.length})</h3>${r.problems.length ? tbl(['#', 'الدفعة', 'المشكلة', 'مفتوحة من', 'المسؤول'], r.problems.map(x => `<tr class="click" data-tk="${x.id}"><td>${x.id}</td><td dir="ltr">${esc(x.batch_code)}</td><td>${esc(x.body)}${x.student ? `<div class="mut">${esc(x.student)}</div>` : ''}</td><td>${dur(x.age_ms)}</td><td>${esc(x.coordinator)}</td></tr>`)) : '<p class="ok">مفيش ✓</p>'}
  <h3>الأسئلة المتأخرة (${r.lateQ.length})</h3>${r.lateQ.length ? tbl(['#', 'الدفعة', 'فين واقف', 'متأخر', 'على مين'], r.lateQ.map(x => `<tr class="click" data-tk="${x.id}"><td>${x.id}</td><td dir="ltr">${esc(x.batch_code)}</td><td>${esc(x.stage)}${x.student ? `<div class="mut">${esc(x.student)}</div>` : ''}</td><td class="red">${dur(x.late_ms)}</td><td>${esc(x.owner)}</td></tr>`)) : '<p class="ok">مفيش ✓</p>'}
  ${r.waitingDoctor.length ? `<details><summary>أسئلة مستنية رد الدكتور (${r.waitingDoctor.length})</summary>${tbl(['#', 'الدفعة', 'الدكتور', 'مستني من'], r.waitingDoctor.map(x => `<tr class="click" data-tk="${x.id}"><td>${x.id}</td><td dir="ltr">${esc(x.batch_code)}</td><td>${esc(x.doctor || '—')}</td><td>${dur(x.age_ms)}</td></tr>`))}</details>` : ''}
  <h3>📋 مشاكل ${day === ME.today ? 'النهارده' : 'اليوم ده'} وحصلها إيه</h3>
  <div class="kpis">${kpi(O.ok.length, '✅ اتحلت في وقتها')}${kpi(O.late.length, '⏰ اتحلت متأخر', O.late.length)}${kpi(O.open.length, '🔴 لسه مفتوحة لحد دلوقتي', O.open.length)}</div>
  ${[['open', '🔴 لسه مفتوحة'], ['late', '⏰ اتحلت متأخر'], ['ok', '✅ اتحلت في وقتها']].map(([k, h]) => O[k].length ? `<details ${k === 'open' ? 'open' : ''} style="margin-bottom:8px"><summary><b>${h} (${O[k].length})</b></summary>${tbl(['الحاجة', 'الدفعة / المسؤول', k === 'open' ? 'مفتوحة من' : 'خدت', 'التأخير'], O[k].map(x => `<tr class="click" ${x.type === 'lecture' ? `data-lec="${x.id}"` : `data-tk="${x.id}"`}><td><b>${esc(x.title)}</b><div class="mut">${esc(x.body)}</div></td><td><span dir="ltr">${esc(x.batch_code || '')}</span><div class="mut">${esc(x.coordinator || '')}</div></td><td>${dur(x.took_ms)}</td><td class="${x.late_ms ? 'red' : 'ok'}">${x.late_ms ? dur(x.late_ms) : '—'}</td></tr>`))}</details>` : '').join('') || '<p class="mut">مكانش فيه مشاكل اليوم ده ✓</p>'}
  <h3>التاسكات ${day === ME.today ? 'النهارده' : 'اليوم ده'}${r.ck_due ? '' : ` <span class="mut">(بتتحسب بعد الساعة ${new Date(r.ck_deadline).toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' })})</span>`}</h3>${r.team.length ? tbl(['الشخص', 'خلّص', 'الناقص'], r.team.map(x => `<tr><td><b>${esc(x.name)}</b><div class="mut">${ROLE[x.role] || ''}</div></td><td class="n${x.missing.length ? ' red' : ''}">${x.done}/${x.total}</td><td>${x.missing.length ? x.missing.map(m => `<div>✗ ${esc(m)}</div>`).join('') : x.pending && x.pending.length ? `<span class="mut">⏳ لسه قدامه وقت (${x.pending.length} مهام)</span>` : '<span class="ok">كله تمام ✓</span>'}</td></tr>`)) : empty('مفيش تيم')}
  ${d.list.length ? `<details style="margin-top:10px"><summary>المحاضرات اللي اتشرحت (${d.n}) · ${money(d.total)}</summary>${tbl(['المحاضرة', 'الدكتور', 'النوع', 'السعر'], d.list.map(l => `<tr class="click" data-lec="${l.id}"><td>#${l.id} ${esc(l.name)}<div class="mut" dir="ltr">${esc(l.batch_code || '')}</div></td><td>${esc(l.doctor)}${l.late ? ' <span class="p bad">متأخر</span>' : ''}</td><td>${TY()[l.type]}</td><td class="n">${money(l.price)}</td></tr>`))}</details>` : ''}
  </section>`;
  return { html, text: r.text };
}
function bindAutoReport(rep, day) {
  $('#arcp').onclick = async () => { try { await navigator.clipboard.writeText(rep.text); toast('اتنسخ ✓'); } catch { toast('النسخ مش متاح'); } };
  $('#artg').onclick = async () => { await api('POST', '/api/daily-report/send', { day }); toast('اتبعت على تليجرام ✓'); };
}
V.reports = async () => {
  const day = cache.rday || ME.today; const [r, rep] = await Promise.all([api('GET', '/api/reports?day=' + day), autoReport(day)]);
  const shift = n => { const t = new Date(day + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }, y1 = (() => { const t = new Date(ME.today + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); })(), y2 = (() => { const t = new Date(ME.today + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - 2); return t.toISOString().slice(0, 10); })();
  const dayPick = `<span class="row" style="gap:6px"><button class="btn g sm" data-rd="${shift(-1)}" aria-label="اليوم اللي قبله">◀</button>${[[ME.today, 'النهارده'], [y1, 'امبارح'], [y2, 'أول امبارح']].map(([d0, l]) => `<button class="btn sm ${d0 === day ? '' : 'g'}" data-rd="${d0}">${l}</button>`).join('')}<input type="date" id="rday" value="${esc(day)}" max="${ME.today}" style="width:auto">${day < ME.today ? `<button class="btn g sm" data-rd="${shift(1)}" aria-label="اليوم اللي بعده">▶</button>` : ''}</span>`;
  if (ME.role === 'supervisor') {
    const s = r.draft, draft = r.mine?.body || `ملخص ${day}:\n- اتبعتت ${s.sent} محاضرة، واتسلم ${s.videos} فيديو و${s.qfiles} ملف أسئلة، واترفعت ${s.uploaded}.\n- متأخر دلوقتي ${s.lateNow}، ومشاكل مفتوحة ${s.problemsOpen}.\n- `;
    $('#main').innerHTML = `<div class="row sp"><h2>التقرير اليومي</h2>${dayPick}</div>${rep.html}
    <section class="panel"><h3>تقارير التيم</h3>${r.team.map(c => `<details class="panel" style="margin-bottom:8px"><summary><b>${esc(c.name)}</b> · ${c.report.items.filter(i => i.done && !i.weekly).length}/${c.report.items.filter(i => !i.weekly).length} مهام</summary>${c.report.items.map(i => `<p>${i.done ? '✓' : '✗'} ${esc(i.label)}${i.note ? `<br><span class="mut">${esc(i.note)}</span>` : ''}</p>`).join('')}</details>`).join('') || empty('مفيش مسؤولين')}</section>
    <form id="rf" class="panel"><h3>ملخص يومك ${r.mine ? '<span class="ok">(اترفع ✓)</span>' : ''}</h3><textarea name="body" rows="8" required>${esc(draft)}</textarea><button class="btn a">رفع التقرير للأدمن</button></form>`;
    $('#rf').onsubmit = async e => { e.preventDefault(); await api('PUT', '/api/reports', { body: new FormData(e.target).get('body') }); toast('التقرير اترفع'); V.reports(); };
  } else {
    $('#main').innerHTML = `<div class="row sp"><h2>تقارير ${esc(day)}</h2>${dayPick}</div>${rep.html}
    <section class="panel"><h3>تقارير المشرفين</h3>${r.supervisors.map(s => `<div class="panel"><b>${esc(s.name)}</b> ${s.body ? `<span class="mut">${fmt(s.created_at)}</span><p style="white-space:pre-wrap">${esc(s.body)}</p>` : '<p class="red">لسه مارفعش تقريره</p>'}</div>`).join('')}</section>
    <section class="panel"><div class="row sp"><h3>برومبت التحليل اليومي</h3><button class="btn a sm" id="cp">نسخ البرومبت</button></div><p class="mut">انسخه وحطه في أي ذكاء اصطناعي يحللك اليوم ويقولك تعمل إيه بكرة.</p><pre class="prompt" id="pt">بيحمّل…</pre></section>`;
    api('GET', '/api/prompt?day=' + day).then(p => { $('#pt').textContent = p.text; });
    $('#cp').onclick = async () => { try { await navigator.clipboard.writeText($('#pt').textContent); toast('اتنسخ'); } catch { toast('حدد النص وانسخه بإيدك'); } };
  }
  bindAutoReport(rep, day);
  $('#rday').onchange = () => { cache.rday = $('#rday').value; V.reports(); };
  document.querySelectorAll('[data-rd]').forEach(b => (b.onclick = () => { cache.rday = b.dataset.rd; V.reports(); }));
};

/* ----- doctors ----- */
V.doctors = async () => {
  const ds = await api('GET', '/api/doctors'); cache.doctors = ds;
  ds.sort((a, b) => a.stats.score.total - b.stats.score.total);
  $('#main').innerHTML = `<h2>الدكاترة</h2><p class="note">مرتبين من الأقل تقييمًا. التقييم من 100: الموعد 35، جودة الفيديو 40، جودة الأسئلة 10، التعليمات 10، التواصل 5.</p><div class="cards">${ds.map(d => { const s = d.stats; return `<button class="card" data-doc="${d.id}"><span class="sc${s.score.total < 70 ? ' red' : ''}">${s.score.total}</span><b>${esc(d.name)}${d.suspended ? ' <span class="p bad">⛔ متعلّق</span>' : ''}</b><div class="mut">${d.linked ? 'مربوط بالبوت ✓' : '<span class="red">مش مربوط بالبوت</span>'}</div>${['admin', 'supervisor'].includes(ME.role) && s.assigned - s.delivered > 1 ? `<div><span class="btn g sm" data-dord="${d.id}">🔢 رتّب محاضراته (${s.assigned - s.delivered} مفتوحة)</span></div>` : ''}<div class="st"><span>سلّم ${s.delivered}/${s.assigned}</span><span${s.lateNow ? ' class="red"' : ''}>متأخر ${s.lateNow}</span><span>الالتزام ${pct(s.compliance)}</span><span>${ME.owner && s.capacity != null ? `النهارده ${s.sentToday}/${s.capacity}` : `باقي له ${d.left_today ?? Math.max(0, (s.capacity || 0) - s.sentToday)} النهارده`}</span><span${s.shortDays ? ' class="red"' : ''}>أيام تقصير ${s.shortDays}</span></div></button>`; }).join('') || empty('مفيش دكاترة لسه. ضيفهم من الإعدادات.')}</div>`;
};
let OPEN_ORDER = false;
async function openDoctor(id) {
  const d = await api('GET', '/api/doctors/' + id), s = d.stats, sc = s.score, admin = ME.role === 'admin';
  modal(`<b>${esc(d.name)}</b><div class="mut">${esc(d.phone || '')} ${d.linked ? '· مربوط بالبوت ✓' : '· <span class="red">مش مربوط</span>'}</div>`, `<div class="kpis" style="margin-top:0">${kpi(sc.total, 'التقييم', sc.total < 70)}${kpi(s.assigned, 'مسندة')}${kpi(s.delivered, 'سلّمها')}${kpi(s.open, 'مفتوحة')}${kpi(s.lateNow, 'متأخرة الآن', s.lateNow)}${kpi(s.lateEver, 'اتأخر فيها قبل كده')}${kpi(`${s.today} / ${s.month}`, 'النهارده / آخر 30 يوم')}${kpi(s.shortDays, 'أيام تقصير في المتفق عليه', s.shortDays)}</div>
  <p class="mut">متوسط تسليم الفيديو ${dur(s.avgVideo)} · الأسئلة ${dur(s.avgQ)}${ME.owner ? ` · متفق على ${s.capacity} محاضرات في اليوم` : ''} · باقي له ${d.left_today ?? '—'} النهارده</p>
  ${scoreMeters(sc)}
  ${d.price_theory != null ? `<p>الأسعار: نظري ${money(d.price_theory)} · عملي ${money(d.price_practical)} · مراجعة ${money(d.price_revision)}</p>` : ''}
  ${['admin', 'supervisor'].includes(ME.role) ? `<div class="panel" style="${d.suspended ? 'border-color:var(--red)' : ''}">${d.suspended ? `<p class="red"><b>⛔ متعلّق مؤقتًا</b>${d.suspend_reason ? ` · ${esc(d.suspend_reason)}` : ''}<br><span class="mut">مش هيتبعتله محاضرات لحد ما ترجّعه.</span></p><button class="btn sm" id="dsus" data-on="0">▶️ رجّعه للشغل</button>` : `<button class="btn g sm" id="dsus" data-on="1">⏸️ تعليق مؤقت</button> <span class="mut">(مش شغالين معاه دلوقتي، ومحدش يقدر يبعتله محاضرات)</span>`}</div>` : ''}
  ${admin ? `<form id="cf" class="panel"><h3>التعاقد</h3><div class="four"><label>نظري<input type="number" step="0.01" name="price_theory" value="${d.price_theory}"></label><label>عملي<input type="number" step="0.01" name="price_practical" value="${d.price_practical}"></label><label>مراجعة<input type="number" step="0.01" name="price_revision" value="${d.price_revision}"></label>${ME.owner ? `<label>المحاضرات المتفق شرحها في اليوم<input type="number" name="capacity" value="${d.capacity}"></label>` : ''}</div><label>تعديل التقييم من الإدارة (+/−)<input type="number" name="adj" value="${d.adj || 0}" min="-30" max="30"></label>${!d.linked ? `<p>كود الربط: <code>${esc(d.link_code)}</code></p>` : ''}<button class="btn sm">حفظ</button></form>` : ''}
  ${['admin', 'supervisor'].includes(ME.role) ? '<div class="panel"><h3>ترتيب المحاضرات المفتوحة</h3><p class="mut">لو ما رتبتش، الترتيب بيتعمل لوحده: الأهمية (مهم جداً ← غير مهم)، وبعدها أهمية الجامعة، وبعدها الأقدم. رتّب المحاضرات بالأهمية عشان الدكتور يشرح الأهم فالمهم. هيشوفها بالترتيب ده في البوت واللوحة، ولما تحفظ بيوصله الترتيب الجديد على البوت.</p><div id="dq">بيحمّل…</div></div>' : ''}
  <h3>آخر المحاضرات</h3>${lecTable(d.lectures)}
  ${d.notes ? `<div class="panel"><h3>ملاحظات الفريق</h3><p class="mut">الدكتور مش بيشوف الملاحظات دي. بيشوفها الأدمن والمشرفين ومسؤولين الدفعات.</p><div id="nl">${d.notes.length ? notesHtml(d.notes) : '<p class="mut">مفيش ملاحظات لسه.</p>'}</div><form id="nf2" style="margin-top:8px"><textarea name="body" rows="2" required placeholder="مثلاً: شرحه سريع في الجزء العملي، أو: اتأخر بسبب سفر واتفقنا معاه"></textarea><button class="btn sm">إضافة ملاحظة</button></form></div>` : ''}
  <h3>العقوبات</h3>${d.penalties.length ? d.penalties.map(p => `<p>${pill(PST[p.status][0], PST[p.status][1])} ${esc(p.kind)}${p.amount ? ' · ' + money(p.amount) : ''} · ${esc(p.reason)} <span class="mut">${fmt(p.created_at)}</span></p>`).join('') : '<p class="mut">مفيش</p>'}`);
  if ($('#dsus')) $('#dsus').onclick = async () => { const on = $('#dsus').dataset.on === '1'; let reason = ''; if (on) { reason = prompt('سبب التعليق (اختياري):'); if (reason === null) return; } await api('POST', `/api/doctors/${id}/suspend`, { on: on ? 1 : 0, reason }); toast(on ? 'اتعلّق مؤقتًا' : 'رجع للشغل ✓'); openDoctor(id); };
  if ($('#cf')) $('#cf').onsubmit = async e => { e.preventDefault(); await api('PATCH', '/api/doctors/' + id, Object.fromEntries(new FormData(e.target))); toast('اتحفظ'); openDoctor(id); };
  if ($('#nf2')) { $('#nf2').onsubmit = async e => { e.preventDefault(); const ns = await api('POST', `/api/doctors/${id}/notes`, Object.fromEntries(new FormData(e.target))); e.target.reset(); $('#nl').innerHTML = notesHtml(ns); bindNoteDel(() => openDoctor(id)); toast('اتضافت ✓'); }; bindNoteDel(() => openDoctor(id)); }
  if ($('#dq')) {
    if (OPEN_ORDER) { OPEN_ORDER = false; setTimeout(() => $('#dq') && $('#dq').closest('.panel').scrollIntoView({ behavior: 'smooth' }), 250); }
    let q = (await api('GET', `/api/lectures?doctor=${id}&sort=queue&limit=300`)).filter(l => !(l.video_at && l.q_at));
    const draw = () => { $('#dq').innerHTML = q.length ? `<table class="stack"><tbody>${q.map((l, i) => `<tr><td><b>${i + 1}</b></td><td>#${l.id} ${esc(l.name)}<div class="mut"><span dir="ltr">${esc(l.batch_code || '')}</span> · ${fmt(l.sent_at)}${l.excused ? ' · مستثناة' : ''}</div></td><td>${pill(...PRI[l.priority ?? 1])} ${pill(...LS[l.state])}</td><td class="n"><button class="btn g sm" data-top="${i}" ${i ? '' : 'disabled'} title="خليها الأولى">⏫</button> <button class="btn g sm" data-up="${i}" ${i ? '' : 'disabled'}>▲</button> <button class="btn g sm" data-dn="${i}" ${i < q.length - 1 ? '' : 'disabled'}>▼</button></td></tr>`).join('')}</tbody></table><button class="btn a sm" id="qsave" style="margin-top:8px">حفظ الترتيب</button>` : empty('مفيش محاضرات مفتوحة');
      document.querySelectorAll('[data-top]').forEach(b => (b.onclick = () => { const i = +b.dataset.top; q.unshift(q.splice(i, 1)[0]); draw(); }));
      document.querySelectorAll('[data-up]').forEach(b => (b.onclick = () => { const i = +b.dataset.up; [q[i - 1], q[i]] = [q[i], q[i - 1]]; draw(); }));
      document.querySelectorAll('[data-dn]').forEach(b => (b.onclick = () => { const i = +b.dataset.dn; [q[i + 1], q[i]] = [q[i], q[i + 1]]; draw(); }));
      if ($('#qsave')) $('#qsave').onclick = async () => { const r = await api('POST', `/api/doctors/${id}/queue`, { order: q.map(l => l.id) }); toast(!r.changed ? 'الترتيب زي ما هو' : r.notified ? 'الترتيب اتحفظ ووصل للدكتور على البوت ✓' : 'الترتيب اتحفظ (الدكتور مش مربوط بالبوت)'); };
    };
    draw();
  }
}

/* ----- team ----- */
V.team = async () => {
  const t = await api('GET', '/api/team');
  const cRows = (t.coord_scores === false ? [] : t.coordinators || []).map(c => `<tr><td><b>${esc(c.name)}</b><div class="mut" dir="ltr">${esc(c.batches.join(' · '))}</div></td><td class="n"><b>${c.stats.score.total}</b></td><td class="n">${Math.round(c.stats.score.org)}/15</td><td class="n">${Math.round(c.stats.score.upload)}/15</td><td class="n">${Math.round(c.stats.score.rate)}/10</td><td class="n"><button class="btn g sm" data-cpts="${c.id}">📊 النقط</button></td><td class="n${c.stats.replyLate ? ' red' : ''}">${c.stats.replyLate}</td><td class="n${c.stats.uploadLate ? ' red' : ''}">${c.stats.uploadLate}</td><td class="n">${c.stats.openProblems}</td>${ME.role === 'supervisor' || ME.role === 'admin' ? `<td><button class="btn g sm" data-cl="${c.id}" data-n="${esc(c.name)}">مهام اليوم</button></td>` : ''}</tr>`).join('');
  let html = `<h2>${ME.role === 'admin' ? 'الفريق' : 'التيم'}</h2><p class="note">التقييمات محسوبة على الشهر الحالي من أوله لحد النهارده، ونفس الرقم بيظهر جوه «📊 النقط». ماسكين الدفعات بالنقط من 100 والأساسي 60. دوس «📊 النقط» عشان تشوف كل بند وتدي أو تخصم نقط.</p>${t.coord_scores === false ? '<section class="panel"><h3>مسؤولين الدفعات</h3><p class="mut">التقييم بتاعهم مقفول (طريقة الشغل الجديدة). تقدر ترجّعه من الإعدادات ← طريقة الشغل.</p></section>' : `<section class="panel"><h3>مسؤولين الدفعات</h3><table class="stack"><thead><tr><th>الاسم</th><th class="n">التقييم</th><th class="n">التنظيم</th><th class="n">الرفع</th><th class="n">التقييم</th><th class="n">كل البنود</th><th class="n">ردود اتأخرت</th><th class="n">رفع اتأخر</th><th class="n">مشاكل مفتوحة</th><th></th></tr></thead><tbody>${cRows}</tbody></table></section>`}`;
  if (t.supervisors) html += `<section class="panel"><h3>المشرفين</h3><table class="stack"><thead><tr><th>الاسم</th><th class="n">النقط</th><th class="n">متوسط التيم</th><th class="n">ملفات اتأخر في مراجعتها</th><th class="n">أيام راجع الداشبورد</th><th class="n">مشاكل مفتوحة</th><th></th></tr></thead><tbody>${t.supervisors.map(s => `<tr><td><b>${esc(s.name)}</b><div class="mut">${s.stats.batches} دفعة · ${s.stats.coordinators} ماسك دفعات</div></td><td class="n"><b>${s.stats.score.total}</b></td><td class="n">${s.stats.team_avg}</td><td class="n${s.stats.filesLate ? ' red' : ''}">${s.stats.filesLate}</td><td class="n">${s.stats.dashDays}</td><td class="n">${s.stats.openProblems}</td><td><button class="btn g sm" data-cpts="${s.id}">📊 النقط</button></td></tr>`).join('')}</tbody></table></section>`;
  $('#main').innerHTML = html;
  document.querySelectorAll('[data-cl]').forEach(b => (b.onclick = async () => { const r = await api('GET', '/api/checklist?user=' + b.dataset.cl); modal(`<b>${esc(b.dataset.n)} · ${esc(r.day)}</b>`, r.items.map(i => `<p>${i.done ? '✓' : '✗'} ${esc(i.label)}${i.note ? `<br><span class="mut">${esc(i.note)}</span>` : ''}</p>`).join('')); }));
  if (ME.role === 'admin') { const el = document.createElement('div'); el.id = 'tbcw'; $('#main').appendChild(el); bcPanel('team', el).catch(() => el.remove()); }
};

/* ----- penalties ----- */
const PST = { proposed: ['مقترح', 'pd'], approved: ['معتمد', 'ok'], rejected: ['مرفوض', 'rv'] };
V.penalties = async () => {
  const ps = await api('GET', '/api/penalties'), admin = ME.role === 'admin', canAdd = ['admin', 'supervisor', 'coordinator'].includes(ME.role);
  let targets = [];
  if (canAdd) { const ds = await api('GET', '/api/doctors'); targets = ds.map(d => [d.id, d.name + ' · دكتور']); if (admin) { const us = await api('GET', '/api/users'); targets = us.filter(u => u.role !== 'admin' && u.active).map(u => [u.id, u.name + ' · ' + ROLE[u.role]]); } else if (ME.role === 'supervisor') { const t = await api('GET', '/api/team'); targets = targets.concat(t.coordinators.map(c => [c.id, c.name + ' · مسؤول دفعة'])); } }
  $('#main').innerHTML = `<h2>${ME.role === 'doctor' || ME.role === 'cs' ? 'القرارات' : 'العقوبات والجزاءات'}</h2><p class="note">${admin ? 'إنت بتقرر كل حالة بنفسك. أي خصم معتمد بيتطرح تلقائي من حساب الشهر، وصاحبه بيتبلّغ على البوت.' : canAdd ? 'تقدر تقترح قرار، والأدمن هو اللي بيعتمده.' : 'لو عندك اعتراض على قرار اكتبه هنا والإدارة هترد.'}</p>
  ${canAdd ? `<details class="panel"><summary><b>${admin ? 'قرار جديد' : 'اقتراح قرار'}</b></summary><form id="nf" style="margin-top:10px"><label>الشخص<select name="user_id" required>${opts(targets, '', 'اختار')}</select></label><label>السبب<input name="reason" required></label><div class="two"><label>النوع<select name="kind">${opts(['إنذار شفهي', 'إنذار كتابي', 'خصم', 'إيقاف مؤقت', 'أخرى'].map(x => [x, x]), 'خصم')}</select></label><label>قيمة الخصم<input type="number" step="0.01" min="0" name="amount" value="0"></label></div><button class="btn">${admin ? 'اعتماد وتبليغ' : 'إرسال للأدمن'}</button></form></details>` : ''}
  <div class="panel" style="padding:6px 10px">${ps.length ? `<table class="stack"><thead><tr><th>الشخص</th><th>السبب</th><th>القرار</th><th>الحالة</th><th>الاعتراض</th><th></th></tr></thead><tbody>${ps.map(p => `<tr><td><b>${esc(p.target)}</b><div class="mut">${ROLE[p.target_role] || ''}</div></td><td>${esc(p.reason)}<div class="mut">${fmt(p.created_at)}${p.proposer ? ' · ' + esc(p.proposer) : ''}</div></td><td>${esc(p.kind)}${p.amount ? `<div class="mut">${money(p.amount)}</div>` : ''}</td><td>${pill(...PST[p.status])}</td><td>${p.objection ? esc(p.objection) + (p.reply ? `<div class="mut">الرد: ${esc(p.reply)}</div>` : '') : '—'}</td><td>${admin && p.status === 'proposed' ? `<button class="btn sm a" data-pa="${p.id}">اعتماد</button> <button class="btn sm g" data-pr="${p.id}">رفض</button>` : ''}${admin && p.objection && !p.reply ? `<button class="btn sm g" data-prep="${p.id}">رد</button>` : ''}${p.user_id === ME.id && p.status === 'approved' && !p.objection ? `<button class="btn sm g" data-po="${p.id}">اعتراض</button>` : ''}${admin && !p.settlement_id ? ` <button class="btn sm g" data-pdel="${p.id}">مسح</button>` : ''}</td></tr>`).join('')}</tbody></table>` : empty('مفيش قرارات')}</div>`;
  if ($('#nf')) $('#nf').onsubmit = async e => { e.preventDefault(); await api('POST', '/api/penalties', Object.fromEntries(new FormData(e.target))); toast('اتسجل'); V.penalties(); };
  const P = (id, b, m) => api('PATCH', '/api/penalties/' + id, b).then(() => { dlg.close(); toast(m); V.penalties(); });
  document.querySelectorAll('[data-pdel]').forEach(b => (b.onclick = async () => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'متأكد؟'; return; } await api('DELETE', '/api/penalties/' + b.dataset.pdel); toast('اتمسح'); V.penalties(); }));
  document.querySelectorAll('[data-pa]').forEach(b => (b.onclick = () => P(b.dataset.pa, { action: 'approve' }, 'اتعتمد واتبلّغ')));
  document.querySelectorAll('[data-pr]').forEach(b => (b.onclick = () => P(b.dataset.pr, { action: 'reject' }, 'اترفض')));
  document.querySelectorAll('[data-po]').forEach(b => (b.onclick = () => { modal('<b>اعتراض</b>', '<form id="of"><textarea name="t" required placeholder="اكتب سبب الاعتراض"></textarea><button class="btn">إرسال</button></form>'); $('#of').onsubmit = e => { e.preventDefault(); P(b.dataset.po, { action: 'object', text: new FormData(e.target).get('t') }, 'الاعتراض وصل'); }; }));
  document.querySelectorAll('[data-prep]').forEach(b => (b.onclick = () => { modal('<b>الرد على الاعتراض</b>', '<form id="of"><textarea name="t" required></textarea><label class="chk"><input type="checkbox" name="c"> إلغاء القرار</label><button class="btn">إرسال</button></form>'); $('#of').onsubmit = e => { e.preventDefault(); const f = new FormData(e.target); P(b.dataset.prep, { action: 'reply', text: f.get('t'), cancel: !!f.get('c') }, 'الرد اتبعت'); }; }));
};

/* ----- finance ----- */
V.finance = async () => {
  const cur = ME.today.slice(0, 7), month = cache.fmonth || cur, r = await api('GET', '/api/finance?month=' + month), rows = r.rows;
  const picker = `<label class="row" style="gap:6px;margin:0">الشهر <input type="month" id="fmon" value="${esc(month)}" max="${esc(cur)}" style="width:auto" dir="ltr"></label>`;
  const groups = [['doctor', 'الدكاترة'], ['coordinator', 'مسؤولين الدفعات'], ['supervisor', 'المشرفين'], ['cs', 'خدمة العملاء']];
  const tot = rows.reduce((s, x) => s + x.net, 0);
  if (!r.history) {
    $('#main').innerHTML = `<div class="row sp"><h2>الحسابات · المستحق دلوقتي ${money(tot)}</h2>${picker}</div><p class="note">ده الشهر الحالي. كل مجموعة مرتبة من أعلى مستحقات لأقل. الدكتور بيتحاسب على المحاضرات اللي سلّمها بس، واللي ماسلّمهاش بتترحّل للفترة اللي بعدها. اختار شهر قديم من فوق عشان تشوف حساباته.</p>
    ${groups.map(([role, title]) => { const rs = rows.filter(x => x.role === role); if (!rs.length) return ''; const sub = rs.reduce((a, x) => a + x.net, 0);
      return `<section class="panel" style="padding:10px 12px"><div class="row sp"><h3 style="margin:0">${title}</h3><b>${money(sub)}</b></div><table class="stack"><thead><tr><th class="n">#</th><th>الاسم</th><th class="n">الأساسي</th><th class="n">بونص</th><th class="n">خصومات</th><th class="n">الصافي</th>${role === 'doctor' ? '<th class="n">محاضرات</th>' : ''}<th>التحويل</th><th></th></tr></thead><tbody>${rs.map((x, i) => `<tr class="click" data-fin="${x.id}"><td class="n">${i + 1}</td><td><b>${esc(x.name)}</b></td><td class="n">${money(x.gross)}</td><td class="n">${money(x.bonus)}</td><td class="n${x.deductions ? ' red' : ''}">${money(x.deductions)}</td><td class="n"><b>${money(x.net)}</b></td>${role === 'doctor' ? `<td class="n">${x.lectures}${x.pending ? ` <span class="mut">(+${x.pending} مفتوحة)</span>` : ''}</td>` : ''}<td>${x.payout ? '<span class="ok">متسجلة ✓</span>' : '<span class="mut">مش متسجلة</span>'}</td><td><button class="btn g sm">فتح</button></td></tr>`).join('')}</tbody></table></section>`; }).join('')}`;
  } else {
    const paid = rows.filter(x => !x.unpaid).length;
    $('#main').innerHTML = `<div class="row sp"><h2>حسابات ${esc(month)} · ${money(tot)}</h2>${picker}</div><p class="note">ده هيستوري الشهر: اللي اتقفل حسابه فيه، واتدفع ولا لأ، وأكد الاستلام ولا لأ. اتدفع ${paid} من ${rows.length}.</p>
    ${rows.length ? groups.map(([role, title]) => { const rs = rows.filter(x => x.role === role); if (!rs.length) return ''; const sub = rs.reduce((a, x) => a + x.net, 0);
      return `<section class="panel" style="padding:10px 12px"><div class="row sp"><h3 style="margin:0">${title}</h3><b>${money(sub)}</b></div><table class="stack"><thead><tr><th class="n">#</th><th>الاسم</th><th class="n">الإجمالي</th><th class="n">بونص</th><th class="n">خصومات</th><th class="n">الصافي</th>${role === 'doctor' ? '<th class="n">محاضرات</th>' : ''}<th>الدفع</th><th>الاستلام</th><th></th></tr></thead><tbody>${rs.map((x, i) => `<tr class="click" data-fin="${x.id}"><td class="n">${i + 1}</td><td><b>${esc(x.name)}</b>${x.n > 1 ? `<div class="mut">${x.n} تقفيلات</div>` : ''}</td><td class="n">${money(x.gross)}</td><td class="n">${money(x.bonus)}</td><td class="n${x.deductions ? ' red' : ''}">${money(x.deductions)}</td><td class="n"><b>${money(x.net)}</b></td>${role === 'doctor' ? `<td class="n">${x.lectures}</td>` : ''}<td>${x.unpaid ? '<span class="red">لسه</span>' : `<span class="ok">اتدفع ✓</span><div class="mut">${fmt(x.paid_at)}</div>`}</td><td>${x.confirmed_at ? `<span class="ok">استلم ✓</span><div class="mut">${fmt(x.confirmed_at)}</div>` : x.problem ? '<span class="red">فيه مشكلة</span>' : x.sent ? '<span class="mut">مستني تأكيده</span>' : '<span class="mut">—</span>'}</td><td><a class="btn g sm" style="display:inline-flex;align-items:center;text-decoration:none" href="/api/settlements/${x.last_sid}/pdf" target="_blank" rel="noopener" data-stop>كشف PDF</a></td></tr>`).join('')}</tbody></table></section>`; }).join('') : empty('مفيش حسابات اتقفلت في الشهر ده')}
    ${r.open.length ? `<section class="panel"><h3>ماتقفلش حسابهم في ${esc(month)} (${r.open.length})</h3><p>${r.open.map(x => `<button class="btn g sm" data-finu="${x.id}" style="margin:2px">${esc(x.name)} · ${ROLE[x.role]}</button>`).join(' ')}</p></section>` : ''}`;
  }
  $('#fmon').onchange = () => { const v = $('#fmon').value; cache.fmonth = v && v <= cur ? v : cur; V.finance(); };
  document.querySelectorAll('[data-fin]').forEach(x => (x.onclick = e => { if (e.target.closest('[data-stop]')) return; openFinance(Number(x.dataset.fin)); }));
};
const PAYOUT = { vodafone: 'فودافون كاش', instapay: 'إنستاباي', bank: 'حساب بنكي' };
const cp = v => v ? `<span class="row" style="gap:6px;display:inline-flex"><b dir="ltr">${esc(v)}</b><button type="button" class="btn g sm" data-copy="${esc(v)}" style="min-height:28px;padding:0 8px">نسخ</button></span>` : '—';
function payoutHtml(list, mine) {
  if (!list.length) return `<p class="mut">${mine ? 'لسه ماضفتش طريقة تحويل.' : 'مفيش طريقة تحويل متسجلة. اطلب منه يضيفها من صفحة حسابي.'}</p>`;
  return list.map(p => { const all = p.kind === 'bank' ? `${p.name}\n${p.bank}\nIBAN: ${p.iban || ''}\nرقم الحساب: ${p.account || ''}` : `${PAYOUT[p.kind]}\n${p.number}\n${p.name}`;
    return `<div class="panel" style="margin-bottom:8px"><div class="row sp"><b>${PAYOUT[p.kind]}</b><span>${mine ? `<button class="btn g sm" data-pdel="${p.id}">مسح</button>` : `<button type="button" class="btn g sm" data-copy="${esc(all)}">نسخ الكل</button>`}</span></div>
    ${p.kind === 'bank' ? `<p>الاسم: ${cp(p.name)}</p><p>البنك: ${cp(p.bank)}</p><p>الأيبان: ${cp(p.iban)}</p><p>رقم الحساب: ${cp(p.account)}</p>` : `<p>الرقم: ${cp(p.number)}</p><p>الاسم: ${cp(p.name)}</p>`}</div>`; }).join('');
}
document.addEventListener('click', async e => { const b = e.target.closest('[data-copy]'); if (!b) return; e.stopPropagation(); try { await navigator.clipboard.writeText(b.dataset.copy.replace(/\\n/g, '\n')); toast('اتنسخ ✓'); } catch { toast('النسخ مش متاح، حدد النص وانسخه'); } }, true);
const waNum = n => { n = String(n || '').replace(/[^\d]/g, ''); if (/^0\d{10}$/.test(n)) n = '20' + n.slice(1); return n; };
function contactBtns(u) {
  const b = [];
  if (u.whatsapp) b.push(`<a class="btn g sm" style="display:inline-flex;align-items:center;text-decoration:none" href="https://wa.me/${waNum(u.whatsapp)}" target="_blank" rel="noopener">واتساب ${esc(u.whatsapp)}</a>`);
  if (u.tg_username) b.push(`<a class="btn g sm" style="display:inline-flex;align-items:center;text-decoration:none" href="https://t.me/${encodeURIComponent(u.tg_username)}" target="_blank" rel="noopener">تليجرام @${esc(u.tg_username)}</a>`);
  return b.length ? `<div class="row">${b.join('')}</div>` : '<p class="mut">مفيش بيانات تواصل متسجلة.</p>';
}
function bindNoteDel(after) { document.querySelectorAll('[data-ndel]').forEach(b => (b.onclick = async () => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'متأكد؟'; return; } await api('DELETE', '/api/notes/' + b.dataset.ndel); toast('اتمسحت'); after(); })); }
const apRow = (x = {}) => `<div class="row" data-aprow style="margin:6px 0;flex-wrap:nowrap"><span class="mut">بعد</span><input type="number" min="0" step="0.5" data-aph value="${x.h ?? ''}" placeholder="24" style="width:6em" dir="ltr"><span class="mut" style="white-space:nowrap">ساعة ←</span><input type="number" min="1" max="100" step="1" data-app value="${x.p ?? ''}" placeholder="10" style="width:5em" dir="ltr"><span class="mut">%</span><button type="button" class="btn g sm" data-aprm aria-label="امسح">✕</button></div>`;
V.academies = async () => {
  const rows = await api('GET', '/api/academies');
  const THEME = { navy: 'كحلي ودهبي', green: 'أخضر وأصفر', sky: 'أزرق ومرجاني', grape: 'بنفسجي وأصفر', rose: 'وردي غامق وأصفر' };
  $('#main').innerHTML = `<p class="mut">كل أكاديمية معزولة تمامًا: فريقها ودفعاتها ومحاضراتها وحساباتها وإعداداتها. مدير الأكاديمية بيشوف أكاديميته بس، وإنت (مالك المنصة) تقدر تدخل على أي واحدة.</p>
  <div class="grid2">${rows.map(a => `<section class="panel" style="${a.active ? '' : 'opacity:.6'}">
    <div class="row sp"><h3 style="margin:0">🏫 ${esc(a.name)}</h3>${a.current ? '<span class="p ok">إنت عليها دلوقتي</span>' : a.active ? '' : '<span class="p bad">موقوفة</span>'}</div>
    <p class="mut" style="margin:6px 0">${a.users} شخص · ${a.batches} دفعة · ${a.lectures} محاضرة · ${THEME[a.theme] || a.theme}</p>
    <p style="margin:4px 0">البوت: ${a.bot ? `<a href="https://t.me/${esc(a.bot)}" target="_blank" rel="noopener" dir="ltr">@${esc(a.bot)}</a> (بوت خاص)` : '<span class="mut">البوت الرئيسي المشترك</span>'} <button class="btn g sm" data-bot="${a.id}" data-has="${a.bot ? 1 : ''}">${a.bot ? 'تغيير' : 'اربط بوت خاص'}</button></p>
    <p style="margin:4px 0">المديرين: ${a.managers.length ? a.managers.map(m => `${esc(m.name)} <span class="mut" dir="ltr">${esc(m.email)}</span>`).join('، ') : '<span class="mut">مفيش، إنت اللي بتديرها</span>'} <button class="btn g sm" data-mgr="${a.id}" data-n="${esc(a.name)}">➕ مدير</button></p>
    <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px">${a.active && !a.current ? `<button class="btn sm" data-go="${a.id}">ادخل عليها</button>` : ''}
      <button class="btn g sm" data-ren="${a.id}" data-n="${esc(a.name)}">تغيير الاسم</button>
      <select data-th="${a.id}" style="width:auto">${opts(Object.entries(THEME), a.theme)}</select>
      ${a.id === 1 && a.active ? '' : `<button class="btn g sm" data-act="${a.id}" data-v="${a.active ? 0 : 1}">${a.active ? 'إيقاف' : 'تشغيل'}</button>`}</div></section>`).join('')}</div>
  <details class="panel" open><summary><b>➕ أكاديمية جديدة</b></summary><form id="acf" style="margin-top:10px">
    <div class="two"><label>اسم الأكاديمية<input name="name" required maxlength="60" placeholder="DRs Academy"></label><label>الألوان<select name="theme">${opts(Object.entries(THEME), 'navy')}</select></label></div>
    <p class="mut">مدير الأكاديمية (اختياري، تقدر تضيفه بعدين من صفحة الفريق جوه الأكاديمية):</p>
    <div class="two"><label>اسمه<input name="manager_name"></label><label>إيميله<input name="manager_email" type="email" dir="ltr"></label></div>
    <label>كلمة السر (8+)<input name="manager_password" minlength="8" dir="ltr"></label>
    <button class="btn a" style="margin-top:8px">اعمل الأكاديمية</button></form></details>`;
  const reboot = async () => { ME = await api('GET', '/api/me'); boot(); };
  document.querySelectorAll('[data-go]').forEach(b => (b.onclick = async () => { await api('POST', `/api/academies/${b.dataset.go}/switch`); location.hash = ''; boot(); }));
  document.querySelectorAll('[data-ren]').forEach(b => (b.onclick = async () => { const n = prompt('الاسم الجديد:', b.dataset.n); if (!n) return; await api('PATCH', '/api/academies/' + b.dataset.ren, { name: n }); toast('اتغيّر'); reboot(); }));
  document.querySelectorAll('[data-bot]').forEach(b => (b.onclick = async () => {
    const t = prompt(b.dataset.has ? 'حط توكن البوت الجديد من @BotFather، أو سيبها فاضية عشان ترجع للبوت الرئيسي:' : 'اعمل بوت جديد من @BotFather (أمر /newbot)، وانسخ التوكن هنا:');
    if (t === null) return; if (!t.trim() && !confirm('ترجّع الأكاديمية دي للبوت الرئيسي؟ الفريق هيحتاج يربط تاني هناك.')) return;
    await api('PATCH', '/api/academies/' + b.dataset.bot, { bot_token: t.trim() }); toast(t.trim() ? 'البوت اتربط ✓ الفريق يربط من صفحة حسابي' : 'رجعت للبوت الرئيسي'); reboot(); }));
  document.querySelectorAll('[data-th]').forEach(x => (x.onchange = async () => { await api('PATCH', '/api/academies/' + x.dataset.th, { theme: x.value }); toast('اتحفظ'); reboot(); }));
  document.querySelectorAll('[data-act]').forEach(b => (b.onclick = async () => { if (b.dataset.v === '0' && !confirm('توقف الأكاديمية دي؟ محدش من فريقها هيقدر يدخل لحد ما تشغّلها تاني.')) return; await api('PATCH', '/api/academies/' + b.dataset.act, { active: b.dataset.v }); reboot(); }));
  document.querySelectorAll('[data-mgr]').forEach(b => (b.onclick = () => {
    modal(`➕ مدير جديد لـ ${esc(b.dataset.n)}`, `<form id="mgf"><label>الاسم<input name="name" required></label><label>الإيميل<input name="email" type="email" dir="ltr" required></label><label>كلمة السر (8+)<input name="password" minlength="8" dir="ltr" required></label><p class="mut">بيدخل بحسابه هو، ويدير الأكاديمية دي بس، ومش بيشوف أي أكاديمية تانية.</p><button class="btn a">ضيف</button></form>`);
    $('#mgf').onsubmit = async e => { e.preventDefault(); const r = await api('POST', `/api/academies/${b.dataset.mgr}/managers`, Object.fromEntries(new FormData(e.target))); dlg.close(); alert(`اتضاف ✓\nكود ربط البوت بتاعه: ${r.link_code}\nابعتله الإيميل وكلمة السر والكود في الخاص.`); reboot(); }; }));
  $('#acf').onsubmit = async e => { e.preventDefault(); const x = Object.fromEntries(new FormData(e.target)); if (!x.manager_email) { delete x.manager_name; delete x.manager_password; }
    const r = await api('POST', '/api/academies', x); toast('الأكاديمية اتعملت 🎉'); if (r.manager_link_code) alert(`كود ربط البوت للمدير: ${r.manager_link_code}\nابعتهوله مع الإيميل وكلمة السر في الخاص.`); reboot(); };
};
// every problem has a way to look at it and fix it
function issueBtns(x) {
  const [k, id] = String(x.key || '').split(':');
  if (['lfsup', 'lfdoc', 'noleaders', 'needleaders', 'leaderidle'].includes(k)) return `<a class="btn g sm" href="#leaders" onclick="LDS.tab='${k.startsWith('lf') ? 'files' : 'leaders'}'">${k.startsWith('lf') ? '📥 عرض الملف' : '👥 الليدرز'}</a>`;
  if (['late', 'apr', 'upl', 'inact', 'price'].includes(k)) return `<button class="btn g sm" data-lec="${id}">عرض</button>`;
  if (['prob', 'dlv', 'drep', 'due', 'fwd'].includes(k)) return `<button class="btn g sm" data-tk="${id}">عرض</button>`;
  if (k === 'nocoord') return `<button class="btn a sm" data-asg="${id}:coordinator_id">👤 عيّن مسؤول دفعة</button>`;
  if (k === 'nosup') return `<button class="btn a sm" data-asg="${id}:supervisor_id">👤 عيّن مشرف</button>`;
  if (k === 'nobot') return `<button class="btn g sm" data-doc="${id}">عرض الدكتور</button>`;
  if (k === 'nomod') return `<button class="btn a sm" data-mods="${id}">📚 ضيف الموديولات</button>`;
  if (k === 'noexam' || k === 'exam') return x.batch_id ? `<button class="btn a sm" data-mods="${x.batch_id}">📚 الموديولات والامتحانات</button>` : '';
  if (k === 'nobotu') return `<a class="btn g sm" href="#team" style="text-decoration:none">عرض الفريق</a>`;
  return x.user_id ? `<button class="btn g sm" data-finu="${x.user_id}">عرض</button>` : '';
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-asg]'); if (!b) return; const [bid, field] = b.dataset.asg.split(':'), role = field === 'supervisor_id' ? 'supervisor' : 'coordinator';
  const us = (await api('GET', '/api/users')).filter(x => x.role === role && x.active), bt = (await api('GET', '/api/batches')).find(x => x.id === Number(bid)) || { code: '' };
  modal(`<b>${role === 'supervisor' ? 'مشرف' : 'مسؤول'} دفعة <span dir="ltr">${esc(bt.code)}</span></b>`, us.length ? `<form id="asgf"><label>${role === 'supervisor' ? 'المشرف' : 'مسؤول الدفعة'}<select name="v" required>${opts(us.map(x => [x.id, x.name]), '', 'اختار')}</select></label><button class="btn a wide">حفظ</button></form>` : `${empty('مفيش حد بالدور ده لسه.')}<a class="btn a wide" href="#team" data-close style="text-decoration:none">➕ ضيف شخص من صفحة الفريق</a>`);
  if ($('#asgf')) $('#asgf').onsubmit = async ev => { ev.preventDefault(); await api('PATCH', '/api/batches/' + bid, { [field]: Number(ev.target.v.value) }); toast('اتحفظ ✓'); };
});
V.overseer = async (rid) => {
  const o = await api('GET', '/api/overseer' + (rid ? `?report=${rid}` : '')), R = { doctor: 'دكتور', coordinator: 'مسؤول دفعة', cs: 'خدمة عملاء', supervisor: 'مشرف' };
  const ST = { pending: '<span class="p warn">مستني قرارك</span>', approved: '<span class="p bad">اتخصم</span>', warned: '<span class="p">اتحذر</span>', ignored: '<span class="p">اتجاهل</span>' };
  const pend = o.suggestions.filter(x => x.status === 'pending'), old = o.suggestions.filter(x => x.status !== 'pending');
  $('#main').innerHTML = `<p class="mut">بيراجع ${esc(ME.brand)} كل يوم ${esc(o.times.noon)} و${esc(o.times.night)}، والتقرير بيوصلك إنت بس على البوت. ${o.ai ? '🤖 التحليل الذكي شغال.' : 'التحليل الذكي مش شغال (محتاج مفتاح الـ AI على السيرفر (Claude أو ChatGPT)).'}</p>
  <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:12px"><button class="btn a" id="ovrun">شغّل المراجعة دلوقتي</button><a class="btn g" href="/api/overseer/weekly" style="text-decoration:none">📥 التقرير الأسبوعي الشامل</a>${o.reports.length ? `<select id="ovh" style="width:auto">${o.reports.map(r => `<option value="${r.id}" ${o.report && r.id === o.report.id ? 'selected' : ''}>${fmt(r.at)} · ${r.slot === 'noon' ? 'الضهر' : r.slot === 'night' ? 'بالليل' : 'يدوي'}${r.ai ? ' 🤖' : ''}</option>`).join('')}</select>` : ''}</div>
  ${o.ai ? `<form id="ovask" class="panel"><h3>🤖 اسأل عن الشغل</h3><div class="row" style="gap:8px"><input name="q" placeholder="مين أكتر دكتور اتأخر الشهر ده؟" style="flex:1"><button class="btn">اسأل</button></div><div id="ovans" style="white-space:pre-wrap;margin-top:8px"></div></form>` : ''}
  ${pend.length ? `<section class="panel"><h3>⚖️ مستني قرارك (${pend.length})</h3>${pend.map(x => `<div style="border-bottom:1px solid var(--line);padding:10px 0"><b>${x.kind === 'deduct' ? '💸 اقتراح خصم' : '⚠️ اقتراح تحذير'} · ${esc(R[x.role] || '')} ${esc(x.name)}</b><div style="white-space:pre-wrap;margin:6px 0" class="mut">${esc(x.reason.split('\n').slice(1).join('\n'))}</div>
    <div class="row" style="gap:6px;flex-wrap:wrap"><input type="number" min="0" step="1" data-amt="${x.id}" value="${x.amount ?? ''}" placeholder="مبلغ الخصم" style="width:9em" dir="ltr"><button class="btn sm r" data-ovs="${x.id}" data-a="a">اعتمد الخصم</button><button class="btn sm" data-ovs="${x.id}" data-a="w">ابعتله تحذير</button><button class="btn g sm" data-ovs="${x.id}" data-a="i">تجاهل</button></div></div>`).join('')}</section>` : ''}
  ${o.report ? `<section class="panel"><h3>التقرير</h3><div style="white-space:pre-wrap;line-height:1.9">${esc(o.report.text)}</div></section>` : `<div class="empty">لسه مفيش تقارير. دوس "شغّل المراجعة دلوقتي".</div>`}
  ${o.msgs.length ? `<section class="panel"><h3>✉️ رسايل المشرفين</h3>${o.msgs.map(m => `<details style="border-bottom:1px solid var(--line);padding:8px 0"><summary><b>${esc(m.sup_name)}</b> ${m.sent_at ? `<span class="p ok">اتبعتت ${fmt(m.sent_at)}</span>` : ''}</summary><div style="white-space:pre-wrap;margin:8px 0">${esc(m.text)}</div><div class="row" style="gap:6px">${m.sent_at ? '' : `<button class="btn sm" data-ovm="${m.id}">${m.linked ? 'ابعتها على البوت' : 'مش مربوط بالبوت'}</button>`}<button class="btn g sm" data-copy="${m.id}">انسخ</button></div></details>`).join('')}</section>` : ''}
  <section class="panel"><h3>📌 المشاكل المفتوحة دلوقتي (${o.open.length})</h3>${o.open.length ? o.open.map(x => `<div class="row sp" style="padding:8px 0;border-bottom:1px solid var(--line);gap:8px"><span style="flex:1;min-width:200px">${x.sev >= 3 ? '🔴' : x.sev === 2 ? '🟠' : '🟡'} ${esc(x.text)} <span class="mut" style="font-size:12px">· من ${dur(Date.now() - x.first_seen)}</span></span><span class="row" style="gap:6px">${issueBtns(x)}</span></div>`).join('') : empty('مفيش مشاكل مفتوحة ✓')}</section>
  ${old.length ? `<details class="panel"><summary><b>قرارات قبل كده (${old.length})</b></summary>${old.map(x => `<p>${ST[x.status] || ''} ${esc(x.name)} · ${x.kind === 'deduct' ? 'خصم' : 'تحذير'}${x.amount && x.status === 'approved' ? ` ${money(x.amount)}` : ''} · <span class="mut">${fmt(x.decided_at || x.created_at)}</span></p>`).join('')}</details>` : ''}
  <form id="ovd" class="panel"><h3>📋 رسايل الفريق ("شغلك دلوقتي")</h3><p class="mut">كل واحد بيوصله شغله هو بس على البوت في المواعيد دي. اللي ماعندوش حاجة مابيوصلوش رسالة.</p>
    <div class="two"><label>المواعيد<input name="times" dir="ltr" value="${esc(o.digest.times)}" placeholder="10:00,16:00,22:00,04:00"></label><label>منهم صامت (من غير صوت)<input name="silent" dir="ltr" value="${esc(o.digest.silent)}" placeholder="04:00"></label></div>
    <div class="row" style="gap:12px;flex-wrap:wrap;margin:8px 0">${[['doctor', 'الدكاترة'], ['coordinator', 'مسؤولين الدفعات'], ['supervisor', 'المشرفين'], ['cs', 'خدمة العملاء'], ['admin', 'مديرين الأكاديمية']].map(([k, l]) => `<label class="chk"><input type="checkbox" name="roles" value="${k}" ${o.digest.roles.includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}</div>
    <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn sm">حفظ</button><select id="dgu" style="width:auto"><option value="">شوف رسالة شخص دلوقتي…</option></select></div><div id="dgp" style="white-space:pre-wrap;margin-top:8px"></div></form>
  <form id="ovt" class="panel"><h3>مواعيد المراجعة</h3><div class="two"><label>الضهر<input name="noon" value="${esc(o.times.noon)}" dir="ltr" placeholder="11:00"></label><label>بالليل<input name="night" value="${esc(o.times.night)}" dir="ltr" placeholder="23:00"></label></div><p class="mut">اكتب off عشان توقف ميعاد.</p><button class="btn sm">حفظ</button></form>`;
  $('#ovrun').onclick = async e => { e.target.disabled = true; e.target.textContent = 'بيراجع…'; try { const r = await api('POST', '/api/overseer/run'); toast(`خلصت: ${r.open} مشكلة مفتوحة`); V.overseer(r.id); } finally { e.target.disabled = false; } };
  if ($('#ovh')) $('#ovh').onchange = e => V.overseer(e.target.value);
  if ($('#ovask')) $('#ovask').onsubmit = async e => { e.preventDefault(); const q = new FormData(e.target).get('q'); if (!q) return; $('#ovans').textContent = '🤔 بشوف البيانات…'; try { $('#ovans').textContent = (await api('POST', '/api/overseer/ask', { q })).answer; } catch (x) { $('#ovans').textContent = ''; } };
  document.querySelectorAll('[data-ovs]').forEach(b => (b.onclick = async () => { const amt = $(`[data-amt="${b.dataset.ovs}"]`).value; const r = await api('POST', `/api/overseer/suggestions/${b.dataset.ovs}`, { act: b.dataset.a, amount: amt }); toast(r.msg); V.overseer(o.report && o.report.id); }));
  document.querySelectorAll('[data-ovm]').forEach(b => (b.onclick = async () => { const r = await api('POST', `/api/overseer/msgs/${b.dataset.ovm}/send`); toast(r.msg); V.overseer(o.report && o.report.id); }));
  document.querySelectorAll('[data-copy]').forEach(b => (b.onclick = async () => { const m = o.msgs.find(x => String(x.id) === b.dataset.copy); try { await navigator.clipboard.writeText(m.text); toast('اتنسخت ✓'); } catch { toast('مقدرتش أنسخ، حدد الكلام وانسخه'); } }));
  $('#ovd').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target); await api('PUT', '/api/overseer/digest', { times: f.get('times'), silent: f.get('silent'), roles: f.getAll('roles') }); toast('اتحفظ'); };
  api('GET', '/api/users').then(us => { $('#dgu').innerHTML += us.filter(x => x.active).map(x => `<option value="${x.id}">${esc(x.name)} · ${ROLE[x.role]}</option>`).join(''); });
  $('#dgu').onchange = async e => { if (!e.target.value) return; $('#dgp').textContent = '…'; $('#dgp').textContent = (await api('GET', `/api/overseer/digest/preview?user=${e.target.value}`)).text; };
  $('#ovt').onsubmit = async e => { e.preventDefault(); await api('PUT', '/api/overseer/times', Object.fromEntries(new FormData(e.target))); toast('اتحفظ'); };
};
const qaRows = l => { let q = {}; try { q = JSON.parse(l.qa || '{}') || {}; } catch {} const G = { v: '🎬 الفيديو', i: '📋 التعليمات', q: '❓ الأسئلة', c: '🤝 التواصل' }; let last = '';
  return (ME.qa || []).map(([k, lab, g]) => { const on = q[k] != null, dis = g === 'q' ? !l.q_at && !l.no_q : !l.video_at; const head = g !== last ? `<div style="margin:10px 0 2px"><b>${G[g]}</b></div>` : ''; last = g;
    return `${head}<div class="qa ${on ? 'on' : ''}"><span>${lab}</span><input type="range" min="0" max="10" step="1" data-qa="${k}" data-set="${on ? 1 : 0}" value="${on ? q[k] : 5}" ${dis ? 'disabled' : ''}><b class="qv">${on ? q[k] : '—'}</b><button type="button" class="btn g sm" data-qx="${k}" title="امسح" ${on ? '' : 'hidden'}>✕</button></div>`; }).join(''); };
const bindQa = () => { document.querySelectorAll('#rf [data-qa]').forEach(x => { const row = x.closest('.qa'), on = () => { x.dataset.set = '1'; row.classList.add('on'); row.querySelector('.qv').textContent = x.value; row.querySelector('[data-qx]').hidden = false; }; x.addEventListener('input', on); x.addEventListener('pointerdown', on); });
  document.querySelectorAll('#rf [data-qx]').forEach(b => (b.onclick = () => { const row = b.closest('.qa'), x = row.querySelector('[data-qa]'); x.dataset.set = '0'; x.value = 5; row.classList.remove('on'); row.querySelector('.qv').textContent = '—'; b.hidden = true; })); };
const LVL = { excellent: 'ممتاز', very_good: 'جيد جدًا', good: 'جيد' };
const slSel = (sid, d) => `<label class="mut" style="display:inline-flex;gap:4px;align-items:center" title="تقييمنا إحنا، الدكتور مش بيشوفه">🔒 تقييمنا <select data-sl="${sid}:${d.doctor_id}" style="width:auto;padding:2px 6px">${opts([['', 'زي ما قال'], ...Object.entries(LVL)], d.staff_level || '')}</select></label>`;
V.subjects = async () => {
  const r = await api('GET', '/api/subjects'), docs = await api('GET', '/api/doctors').catch(() => []), ST = { approved: '', pending: '<span class="p warn">مستني موافقة</span>', rejected: '<span class="p bad">مرفوض</span>' };
  $('#main').innerHTML = `<p class="mut">قايمة المواد واحدة للأكاديمية. الدكتور بيختار منها المواد اللي بيشرحها ومستواه من وجهة نظره، وإنتوا توافقوا وتحطوا «🔒 تقييمنا» (الدكتور مش بيشوفه، وهو اللي بيتحسب في الترشيح والمخاطر)، وترتبوا الدكاترة في كل مادة حسب الأولوية. لما حد يبعت محاضرة ويختار المادة، المنصة بتقترح أعلى واحد فاضي في الترتيب.</p>
  ${r.can_edit ? `<form id="snf" class="row" style="gap:8px;margin-bottom:12px"><input name="name" placeholder="اسم مادة جديدة (Pathology)" required style="flex:1" dir="auto"><button class="btn">➕ ضيف مادة</button></form>` : ''}
  ${r.subjects.length ? r.subjects.map(x => { const ok = x.doctors.filter(d => d.status === 'approved'), pend = x.doctors.filter(d => d.status === 'pending');
    return `<section class="panel" style="${x.active ? '' : 'opacity:.55'}"><div class="row sp"><h3 style="margin:0">📘 ${esc(x.name)}</h3>${r.can_edit ? `<span class="row" style="gap:6px"><button class="btn g sm" data-sren="${x.id}" data-n="${esc(x.name)}">تغيير الاسم</button><button class="btn g sm" data-sact="${x.id}" data-v="${x.active ? 0 : 1}">${x.active ? 'إخفاء' : 'إظهار'}</button></span>` : ''}</div>
      ${pend.length ? `<div style="margin:8px 0">${pend.map(d => `<div class="row sp" style="padding:4px 0"><span>${esc(d.name)} · ${d.by_staff ? '' : `قال عن نفسه: ${esc(LVL[d.level])}`} ${ST.pending}${r.can_edit ? ` ${slSel(x.id, d)}` : ''}</span>${r.can_edit ? `<span class="row" style="gap:6px"><button class="btn sm" data-sd="${x.id}:${d.doctor_id}:approved">موافقة</button><button class="btn g sm" data-sd="${x.id}:${d.doctor_id}:rejected">رفض</button></span>` : ''}</div>`).join('')}</div>` : ''}
      <ol data-order="${x.id}" style="margin:8px 0;padding-inline-start:22px">${ok.map(d => `<li data-did="${d.doctor_id}" style="padding:4px 0"><span class="row sp"><span>${esc(d.name)} <span class="mut">· ${d.by_staff ? 'ضفناه إحنا' : `قال عن نفسه: ${esc(LVL[d.level])}`}</span>${r.can_edit ? ` ${slSel(x.id, d)}` : ` <b>${esc(LVL[d.eff])}</b>`}</span>${r.can_edit ? `<span class="row" style="gap:4px"><button class="btn g sm" data-up aria-label="لفوق">▲</button><button class="btn g sm" data-down aria-label="لتحت">▼</button><button class="btn g sm" data-sd="${x.id}:${d.doctor_id}:removed" aria-label="شيل">✕</button></span>` : ''}</span></li>`).join('') || '<p class="mut">مفيش دكاترة متوافق عليهم لسه.</p>'}</ol>
      ${r.can_edit ? `<div class="row" style="gap:6px"><select data-addd="${x.id}" style="width:auto">${opts(docs.filter(d => !x.doctors.some(y => y.doctor_id === d.id && y.status === 'approved')).map(d => [d.id, d.name]), '', 'ضيف دكتور للمادة…')}</select><select data-addl="${x.id}" style="width:auto" title="تقييمنا، الدكتور مش بيشوفه">${opts(Object.entries(LVL).map(([k, v]) => [k, '🔒 ' + v]), 'very_good')}</select></div>` : ''}</section>`; }).join('') : empty('لسه مفيش مواد. ضيف أول مادة.')}`;
  const re = () => V.subjects();
  if ($('#snf')) $('#snf').onsubmit = async e => { e.preventDefault(); await api('POST', '/api/subjects', Object.fromEntries(new FormData(e.target))); toast('اتضافت ✓'); re(); };
  document.querySelectorAll('[data-sren]').forEach(b => (b.onclick = async () => { const n = prompt('الاسم الجديد:', b.dataset.n); if (!n) return; await api('PATCH', '/api/subjects/' + b.dataset.sren, { name: n }); re(); }));
  document.querySelectorAll('[data-sact]').forEach(b => (b.onclick = async () => { await api('PATCH', '/api/subjects/' + b.dataset.sact, { active: b.dataset.v }); re(); }));
  document.querySelectorAll('[data-sd]').forEach(b => (b.onclick = async () => { const [sid, did, st] = b.dataset.sd.split(':'); await api('PUT', `/api/subjects/${sid}/doctors/${did}`, { status: st }); toast('اتحفظ'); re(); }));
  document.querySelectorAll('[data-addd]').forEach(x => (x.onchange = async () => { if (!x.value) return; await api('PUT', `/api/subjects/${x.dataset.addd}/doctors/${x.value}`, { status: 'approved', level: $(`[data-addl="${x.dataset.addd}"]`).value }); toast('اتضاف ✓'); re(); }));
  document.querySelectorAll('[data-sl]').forEach(x => (x.onchange = async () => { const [sid, did] = x.dataset.sl.split(':'); await api('PATCH', `/api/subjects/${sid}/doctors/${did}`, { staff_level: x.value }); toast('تقييمكم اتحفظ (الدكتور مش بيشوفه) ✓'); }));
  const save = async ol => api('PATCH', '/api/subjects/' + ol.dataset.order, { order: [...ol.querySelectorAll('li[data-did]')].map(li => li.dataset.did) });
  document.querySelectorAll('[data-up],[data-down]').forEach(b => (b.onclick = async () => { const li = b.closest('li'), ol = li.parentElement; if (b.hasAttribute('data-up') && li.previousElementSibling) ol.insertBefore(li, li.previousElementSibling); else if (b.hasAttribute('data-down') && li.nextElementSibling) ol.insertBefore(li.nextElementSibling, li); await save(ol); toast('الترتيب اتحفظ'); }));
};
V.mysubjects = async () => {
  const r = await api('GET', '/api/subjects'), ST = { approved: '<span class="p ok">متوافق عليها</span>', pending: '<span class="p warn">مستنية موافقة</span>', rejected: '<span class="p bad">مرفوضة</span>' };
  $('#main').innerHTML = `<p class="mut">علّم على المواد اللي بتشرحها واختار مستواك فيها. الإدارة بتوافق، وبعدها المحاضرات بتاعة المادة بتتعرض عليك.</p>${r.subjects.length > 6 ? `<input id="msq" placeholder="🔎 دوّر على المادة (اناتومي، تشريح، فارما…)" dir="auto" style="margin-bottom:10px">` : ''}${r.subjects.length ? `<section class="panel">${r.subjects.map(x => `<div class="row sp" data-srow="${x.id}" style="padding:8px 0;border-bottom:1px solid var(--line)"><span><b>${esc(x.name)}</b> ${x.mine ? ST[x.mine.status] || '' : ''}</span><span class="row" style="gap:6px"><select data-my="${x.id}" style="width:auto">${opts([['', x.mine && !x.mine.level ? 'اختار مستواك' : 'مش بشرحها'], ...Object.entries(LVL)], x.mine ? x.mine.level || '' : '')}</select></span></div>`).join('')}</section>` : empty('الإدارة لسه ماضافتش مواد.')}`;
  if ($('#msq')) $('#msq').oninput = () => { const q = $('#msq').value.trim(), ok = q ? new Set(window.subjMatch(q, r.subjects, 50).map(x => x.id)) : null; document.querySelectorAll('[data-srow]').forEach(rw => (rw.hidden = !!ok && !ok.has(Number(rw.dataset.srow)))); };
  document.querySelectorAll('[data-my]').forEach(x => (x.onchange = async () => { if (!x.value) await api('DELETE', '/api/my-subjects/' + x.dataset.my); else await api('POST', '/api/my-subjects', { subject_id: x.dataset.my, level: x.value }); toast(x.value ? 'اتبعت للموافقة ✓' : 'اتشالت'); V.mysubjects(); }));
};
V.leaves = async () => {
  const r = await api('GET', '/api/leaves'), ST = { pending: '<span class="p warn">مستني رد</span>', approved: '<span class="p ok">متوافق</span>', rejected: '<span class="p bad">مرفوض</span>', cancelled: '<span class="p">اتلغى</span>' };
  const txt = x => `${x.kind === 'leave' ? '🌴 إجازة' : `📉 ${x.cap} محاضرات في اليوم`} · ${x.from_day === x.to_day ? x.from_day : `${x.from_day} ← ${x.to_day}`}`;
  const me = ME.role === 'doctor';
  $('#main').innerHTML = `${me ? `<form id="lvf" class="panel"><h3>طلب جديد</h3><div class="two"><label>النوع<select name="kind" id="lvk">${opts([['leave', 'إجازة'], ['reduce', 'تقليل عدد المحاضرات في اليوم']], 'leave')}</select></label><label id="lvc" hidden>عدد المحاضرات في اليوم<input type="number" name="cap" min="0"></label></div><div class="two"><label>من<input type="date" name="from_day" required></label><label>لـ<input type="date" name="to_day"></label></div><label>السبب (اختياري)<input name="reason"></label><button class="btn a" style="margin-top:6px">ابعت للمشرفين</button></form>` : `<p class="mut">طلبات الإجازة وتقليل المحاضرات بتاعة الدكاترة. ${ME.role === 'supervisor' ? 'بيوصلك طلبات الدكاترة اللي بيشرحوا في دفعاتك.' : ''} تقدر توافق، أو ترفض، أو تعدّل وتوافق.</p>`}
  <section class="panel">${r.rows.length ? r.rows.map(x => `<div style="padding:10px 0;border-bottom:1px solid var(--line)"><div class="row sp"><span>${me ? '' : `<b>${esc(x.doctor)}</b> · `}${txt(x)} ${ST[x.status] || ''}</span>${me && x.status === 'pending' ? `<button class="btn g sm" data-lvx="${x.id}">إلغاء</button>` : ''}</div>${x.reason ? `<div class="mut">السبب: ${esc(x.reason)}</div>` : ''}${x.orig ? `<div class="mut">اتعدل من طلبه الأصلي</div>` : ''}${x.note ? `<div class="mut">ملاحظة: ${esc(x.note)}</div>` : ''}${x.decided_name ? `<div class="mut" style="font-size:12px">${esc(x.decided_name)} · ${fmt(x.decided_at)}</div>` : ''}
    ${x.can_decide ? `<form data-lvd="${x.id}" class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px"><input type="date" name="from_day" value="${x.from_day}" style="width:auto"><input type="date" name="to_day" value="${x.to_day}" style="width:auto">${x.kind === 'reduce' ? `<input type="number" name="cap" value="${x.cap}" min="0" style="width:6em" title="العدد في اليوم">` : ''}<input name="note" placeholder="ملاحظة (اختياري)" style="flex:1;min-width:120px"><button class="btn sm" data-a="approve">موافقة</button><button class="btn g sm" data-a="reject">رفض</button></form>` : ''}</div>`).join('') : empty('مفيش طلبات.')}</section>`;
  if ($('#lvk')) $('#lvk').onchange = () => ($('#lvc').hidden = $('#lvk').value !== 'reduce');
  if ($('#lvf')) $('#lvf').onsubmit = async e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); if (!f.to_day) f.to_day = f.from_day; await api('POST', '/api/leaves', f); toast('اتبعت للمشرفين ✓'); V.leaves(); };
  document.querySelectorAll('[data-lvx]').forEach(b => (b.onclick = async () => { await api('DELETE', '/api/leaves/' + b.dataset.lvx); V.leaves(); }));
  document.querySelectorAll('[data-lvd]').forEach(f => f.querySelectorAll('[data-a]').forEach(b => (b.onclick = async e => { e.preventDefault(); const x = Object.fromEntries(new FormData(f)); x.act = b.dataset.a; const res = await api('POST', '/api/leaves/' + f.dataset.lvd, x); toast(res.status === 'approved' ? 'اتوافق ✓' : 'اترفض'); V.leaves(); })));
};
/* ---------- gentle reminders ---------- */
const DHIKR = [
  ['سبحان الله وبحمده، سبحان الله العظيم', 'ذكر'], ['لا حول ولا قوة إلا بالله', 'ذكر'], ['اللهم صلِّ وسلم على نبينا محمد ﷺ', 'صلاة على النبي'],
  ['أستغفر الله العظيم وأتوب إليه', 'استغفار'], ['لا إله إلا أنت سبحانك إني كنت من الظالمين', 'دعاء ذي النون'], ['حسبي الله لا إله إلا هو، عليه توكلت', 'ذكر'],
  ['اللهم إني أسألك علمًا نافعًا ورزقًا طيبًا وعملًا متقبلًا', 'دعاء'], ['رب اشرح لي صدري ويسر لي أمري', 'سورة طه'],
  ['﴿وَقُل رَّبِّ زِدْنِي عِلْمًا﴾', 'سورة طه · 114'], ['﴿فَإِنَّ مَعَ الْعُسْرِ يُسْرًا﴾', 'سورة الشرح · 5'], ['﴿فَاذْكُرُونِي أَذْكُرْكُمْ﴾', 'سورة البقرة · 152'],
  ['﴿أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ﴾', 'سورة الرعد · 28'], ['﴿وَمَن يَتَّقِ اللَّهَ يَجْعَل لَّهُ مَخْرَجًا﴾', 'سورة الطلاق · 2'], ['﴿وَاسْتَعِينُوا بِالصَّبْرِ وَالصَّلَاةِ﴾', 'سورة البقرة · 45'],
  ['﴿إِنَّ اللَّهَ مَعَ الصَّابِرِينَ﴾', 'سورة البقرة · 153'], ['﴿وَأَحْسِنُوا إِنَّ اللَّهَ يُحِبُّ الْمُحْسِنِينَ﴾', 'سورة البقرة · 195'],
  ['الكلمة الطيبة صدقة', 'حديث شريف · متفق عليه'], ['تبسُّمك في وجه أخيك لك صدقة', 'حديث شريف · رواه الترمذي'], ['كلمتان خفيفتان على اللسان، ثقيلتان في الميزان: سبحان الله وبحمده، سبحان الله العظيم', 'حديث شريف · متفق عليه'],
  ['من سلك طريقًا يلتمس فيه علمًا سهّل الله له به طريقًا إلى الجنة', 'حديث شريف · رواه مسلم'],
];
function dhikrLoop() {
  clearTimeout(window.__dk); const mins = Number(ME && ME.dhikr); if (!mins) return;
  const due = () => { let last = 0; try { last = Number(localStorage.getItem('dk_last') || 0); } catch {} return Math.max(15e3, last + mins * 60e3 - Date.now()); };
  const show = () => {
    if (document.hidden || !ME) { window.__dk = setTimeout(show, 60e3); return; }
    let i = 0; try { i = (Number(localStorage.getItem('dk_i') || Math.floor(Math.random() * DHIKR.length)) + 1) % DHIKR.length; localStorage.setItem('dk_i', i); localStorage.setItem('dk_last', Date.now()); } catch { i = Math.floor(Math.random() * DHIKR.length); }
    const [t, src] = DHIKR[i]; document.querySelector('.dhikr')?.remove();
    const el = document.createElement('div'); el.className = 'dhikr'; el.setAttribute('role', 'status');
    el.innerHTML = `<button aria-label="إغلاق">✕</button><div class="dk-t">${esc(t)}</div><div class="dk-s">${esc(src)}</div>`;
    el.querySelector('button').onclick = () => el.classList.add('out'); document.body.appendChild(el);
    setTimeout(() => el.classList.add('out'), 14e3); setTimeout(() => el.remove(), 15e3);
    window.__dk = setTimeout(show, mins * 60e3);
  };
  window.__dk = setTimeout(show, due());
}
const SC_LBL = { dl: 'الالتزام بالموعد', video: 'جودة الفيديو', q: 'جودة الأسئلة', instr: 'التعليمات', comm: 'التواصل', vol: 'حجم الشغل', meet: 'الالتزام بالميتنج' };
const scoreMeters = sc => Object.entries(sc.max || { dl: 35, video: 40, q: 10, instr: 10, comm: 5 }).filter(([, w]) => w > 0).map(([k, w]) => meter(SC_LBL[k] || k, sc[k] ?? 0, w, sc[k] == null ? '—' : `${Math.round(sc[k])}/${w}`)).join('');
const partsHtml = ps => (ps && ps.length ? ps.map(p => `<div style="border-top:1px dashed var(--line);margin-top:8px;padding-top:8px"><span class="mut">تكملة · ${fmt(p.created_at)}</span>${p.body ? `<div style="white-space:pre-wrap">${esc(p.body)}</div>` : ''}${p.has_file ? media(`/api/ticket-parts/${p.id}/file`, p.mime || { voice: 'audio/ogg', audio: 'audio/mpeg', photo: 'image/jpeg', video: 'video/mp4', video_note: 'video/mp4' }[p.file_kind] || '', p.name) : ''}</div>`).join('') : '');
const trStatus = t => (!t.needs_confirm ? '' : t.confirmed_at ? `<span class="p ok">استلم ✓ ${fmt(t.confirmed_at)}</span>` : t.problem ? '<span class="p bad">فيه مشكلة</span>' : '<span class="p pd">مستني تأكيده</span>');
const notesHtml = ns => ns.map(n => `<div style="border-bottom:1px solid var(--line);padding:6px 0"><span class="mut">${fmt(n.created_at)} · ${esc(n.author || '—')} (${ROLE[n.author_role] || ''})</span>${n.mine ? ` <button class="btn g sm" data-ndel="${n.id}" style="min-height:26px;padding:0 8px">مسح</button>` : ''}<div style="white-space:pre-wrap">${esc(n.body)}</div></div>`).join('');
function finBody(f, admin) {
  return `<div class="kpis" style="margin-top:0">${kpi(money(f.gross), f.user.role === 'doctor' ? 'المحاضرات' : 'الأساسي')}${kpi(money(f.bonus), 'بونص')}${kpi(money(f.deductions), 'خصومات', f.deductions)}${kpi(money(f.net), 'الصافي')}</div>
  ${f.user.role === 'doctor' ? `<p>${Object.entries(f.byType).map(([t, x]) => `${TY()[t]}: ${x.n} محاضرة = ${money(x.sum)}`).join(' · ') || 'مفيش محاضرات مسلّمة لسه'}${f.pendingLecs ? ` <span class="mut">· ${f.pendingLecs} محاضرة لسه ماتسلمتش وهتتحسب لما تتسلم</span>` : ''}</p>` : `<p>المرتب: ${money(f.salary)}</p>`}
  ${f.extra.length ? `<p>مستحقات إضافية: ${f.extra.map(x => `${money(x.amount)} (${esc(x.note || '')})${admin ? ` <button class="btn sm g" data-del="extra/${x.id}">مسح</button>` : ''}`).join('، ')}</p>` : ''}${f.bons.length ? `<p>بونص: ${f.bons.map(x => `${money(x.amount)} (${esc(x.note || '')})${admin ? ` <button class="btn sm g" data-del="bonuses/${x.id}">مسح</button>` : ''}`).join('، ')}</p>` : ''}${f.pens.length ? `<p class="red">خصومات: ${f.pens.map(x => `${money(x.amount)} (${esc(x.reason)})`).join('، ')}</p>` : ''}
  ${f.lecs.length ? `<details><summary>تفاصيل المحاضرات (${f.lecs.length})</summary><table class="stack"><tbody>${f.lecs.map(l => `<tr><td>#${l.id} ${esc(l.name)}</td><td>${TY()[l.type]}</td><td class="n">${money(l.price)}</td><td>${fmt(l.delivered_at)}</td></tr>`).join('')}</tbody></table></details>` : ''}
  ${admin ? `<p><button type="button" class="btn g sm" data-imp2="${f.user.id}">ادخل على حسابه</button></p><h3 style="margin-top:16px">طريقة التحويل</h3>${payoutHtml(f.payout || [], false)}
  <h3 style="margin-top:16px">التواصل</h3>${contactBtns(f.user)}
  <form id="trf" class="panel" style="margin-top:10px"><h3>إرسال إيصال التحويل أو ملاحظة</h3><p class="mut">هيوصله على البوت مباشرة${f.user.linked ? '' : ' <span class="red">(مش رابط البوت، فمش هيوصله)</span>'}.</p><label>إيصال التحويل (صورة أو PDF)<input type="file" name="receipt" accept="image/*,.pdf"></label><label>ملاحظة (أو المشكلة في التحويل)<textarea name="note" placeholder="مثلاً: اتحوّل 2400 على فودافون كاش، أو: الرقم ده مش شغال ابعتلي رقم تاني"></textarea></label>${f.settlements.length ? `<label>ابعت معاه كشف الحساب<select name="settlement_id">${opts(f.settlements.map(s => [s.id, `${s.period} · ${money(s.net)}`]), f.settlements[0].id, 'من غير كشف')}</select></label>` : ''}<label class="chk"><input type="checkbox" name="confirm" value="1" checked> يأكد إنه استلم (هيظهرله زرار "استلمت ✓" و"فيه مشكلة")</label><button class="btn a">إرسال</button></form>
  ${(f.transfers || []).length ? `<h3>رسايل الحسابات اللي اتبعتت</h3>${f.transfers.map(t => `<div style="border-bottom:1px solid var(--line);padding:6px 0"><span class="mut">${fmt(t.created_at)}</span> ${t.delivered ? '<span class="ok">وصلت ✓</span>' : '<span class="red">ماوصلتش</span>'} ${trStatus(t)}${t.note ? `<div>${esc(t.note)}</div>` : ''}${t.problem ? `<div class="red">المشكلة: ${esc(t.problem)}</div>` : ''}${t.has_file ? `<a href="/api/transfers/${t.id}/file" target="_blank" rel="noopener">${esc(t.file_name || 'الإيصال')}</a>` : ''}</div>`).join('')}` : ''}` : ''}
  <h3 style="margin-top:16px">التقفيلات السابقة</h3>${f.settlements.length ? `<table class="stack"><thead><tr><th>الفترة</th><th>النوع</th><th class="n">الصافي</th><th>الدفع</th></tr></thead><tbody>${f.settlements.map(s => `<tr><td>${esc(s.period)}</td><td>${s.kind === 'early' ? 'معجّل' : 'شهري'}</td><td class="n">${money(s.net)}</td><td>${s.paid_at ? `<span class="ok">اتدفع ${fmt(s.paid_at)}</span>` : admin ? `<button class="btn sm g" data-paid="${s.id}">تم الدفع</button>` : 'لسه'} <a class="btn sm g" style="display:inline-flex;align-items:center;text-decoration:none" href="/api/settlements/${s.id}/pdf" target="_blank" rel="noopener">كشف PDF</a>${admin ? ` <button class="btn sm g" data-stsend="${s.id}">ابعته على البوت</button> <button class="btn sm g" data-del="settlements/${s.id}">إلغاء التقفيل</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="mut">مفيش</p>'}
  ${f.notes && f.notes.length ? `<h3 style="margin-top:16px">ملاحظات الفريق على الدكتور</h3>${notesHtml(f.notes)}` : ''}`;
}
async function openFinance(id, period) {
  const per = period || ME.today.slice(0, 7), f = await api('GET', `/api/finance/${id}?period=${per}`);
  modal(`<b>${esc(f.user.name)}</b> <span class="mut">${ROLE[f.user.role]}</span>`, finBody(f, true) + `<div class="panel" style="margin-top:14px"><h3>إضافة</h3><form id="bf" class="row"><select name="what" style="width:auto">${opts([['bonuses', 'بونص'], ['deduct', 'خصم'], ['extra', 'مستحق إضافي (زي مرتب متغير)']], 'bonuses')}</select><input name="amount" type="number" step="0.01" placeholder="المبلغ" required style="width:9em"><input name="note" placeholder="ملاحظة" style="flex:1"><button class="btn sm">إضافة</button></form></div>
  <div class="panel"><h3>التقفيل</h3><div class="row"><label class="row" style="gap:6px;margin:0">شهر <input type="month" id="per" value="${esc(per)}" max="${esc(ME.today.slice(0, 7))}" style="width:auto" dir="ltr"></label><button class="btn a" id="sm">تقفيل شهر ${esc(per)} (${money(f.net)})</button><button class="btn g" id="se">تقفيل معجّل</button></div><p class="mut">التقفيل الشهري بياخد المحاضرات اللي اتبعتت في الشهر ده واتسلمت، والمرتب والبونص والخصومات اللي فوق. اللي لسه ماتسلمش بيترحّل للشهر اللي بعده. لو غيّرت الشهر الأرقام فوق بتتحدث.</p></div>`);
  $('#per').onchange = () => openFinance(id, $('#per').value || undefined);
  document.querySelectorAll('[data-stsend]').forEach(b => (b.onclick = async () => { b.disabled = true; try { await api('POST', `/api/settlements/${b.dataset.stsend}/send`); toast('الكشف اتبعت على البوت ✓'); } catch { b.disabled = false; } }));
  bindNoteDel(() => openFinance(id, per));
  $('#trf').onsubmit = async e => { e.preventDefault(); const fd = new FormData(e.target); if (!fd.get('confirm')) fd.set('confirm', '0'); if (!String(fd.get('note')).trim() && !(fd.get('receipt') && fd.get('receipt').size)) return toast('اكتب ملاحظة أو ارفع الإيصال'); const btn = e.target.querySelector('button'); btn.disabled = true; try { const r = await api('POST', `/api/finance/${id}/message`, fd); toast(r.delivered ? 'اتبعت على البوت ✓' : 'اتسجلت بس ماوصلتش (مش رابط البوت)'); openFinance(id, per); } catch { btn.disabled = false; } };
  $('#bf').onsubmit = async e => { e.preventDefault(); const x = Object.fromEntries(new FormData(e.target)); if (x.what === 'deduct') { if (!x.note) return toast('اكتب سبب الخصم في الملاحظة'); await api('POST', '/api/penalties', { user_id: id, kind: 'خصم', amount: x.amount, reason: x.note }); } else await api('POST', '/api/' + x.what, { user_id: id, amount: x.amount, note: x.note }); toast('اتضاف'); openFinance(id, per); V.finance(); };
  const settle = async kind => { await api('POST', `/api/finance/${id}/settle`, { kind, period: $('#per').value }); toast('اتقفل'); openFinance(id, per); V.finance(); };
  $('#sm').onclick = () => settle('month'); $('#se').onclick = () => settle('early');
  document.querySelectorAll('[data-paid]').forEach(b => (b.onclick = async () => { await api('PATCH', '/api/settlements/' + b.dataset.paid); toast('اتسجل الدفع'); openFinance(id, per); }));
  document.querySelectorAll('[data-del]').forEach(b => (b.onclick = async () => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'متأكد؟'; return; } await api('DELETE', '/api/' + b.dataset.del); toast('اتمسح'); openFinance(id, per); V.finance(); }));
}

/* ----- subscriptions (cs/admin) ----- */
V.subs = async () => {
  const [bs, hist] = await Promise.all([api('GET', '/api/batches'), api('GET', '/api/subs')]);
  $('#main').innerHTML = `<h2>تسجيل الاشتراكات</h2><p class="note">كل 7 أيام سجّل عدد اشتراكات كل دفعة من Nerdio. الرقم بيتقارن بالعدد المتوقع للدفعة.</p>
  <form id="sf" class="panel"><label style="max-width:14em">التاريخ<input type="date" name="day" value="${esc(ME.today)}"></label><table class="stack"><thead><tr><th>الدفعة</th><th class="n">آخر رقم</th><th class="n">المتوقع</th><th>العدد الحالي</th></tr></thead><tbody>${bs.map(b => `<tr><td><b dir="ltr">${esc(b.code)}</b> <span class="mut">${esc(b.uni)} · ${esc(b.year)}</span></td><td class="n">${b.subs ?? '—'}</td><td class="n">${b.expected_subs || '—'}</td><td><input type="number" min="0" data-b="${b.id}" style="max-width:8em"></td></tr>`).join('')}</tbody></table><button class="btn a">حفظ الأرقام</button></form>
  <section class="panel"><h3>آخر التسجيلات</h3>${hist.length ? `<table class="stack"><tbody>${hist.slice(0, 60).map(h => `<tr><td dir="ltr">${esc(h.code)}</td><td>${esc(h.day)}</td><td class="n">${h.count}</td><td>${ME.role === 'admin' ? `<button class="btn sm g" data-sdel="${h.id}">مسح</button>` : ''}</td></tr>`).join('')}</tbody></table>` : empty('مفيش')}</section>`;
  document.querySelectorAll('[data-sdel]').forEach(b => (b.onclick = async () => { await api('DELETE', '/api/subs/' + b.dataset.sdel); toast('اتمسح'); V.subs(); }));
  $('#sf').onsubmit = async e => { e.preventDefault(); const rows = [...document.querySelectorAll('[data-b]')].filter(i => i.value !== '').map(i => ({ batch_id: i.dataset.b, count: i.value })); if (!rows.length) return toast('اكتب رقم واحد على الأقل'); await api('POST', '/api/subs', { day: new FormData(e.target).get('day'), rows }); toast('اتحفظ'); V.subs(); };
};
V.shift = async () => {
  const ns = await api('GET', '/api/shift');
  $('#main').innerHTML = `<h2>تسليم الشيفت</h2><p class="note">قبل ما تخلص شيفتك اكتب لزميلك إيه المفتوح وإيه محتاج متابعة.</p><form id="nf" class="panel"><textarea name="body" required rows="5"></textarea><button class="btn a">حفظ الملاحظة</button></form><section class="panel">${ns.map(n => `<div style="border-bottom:1px solid var(--line);padding:8px 0"><b>${esc(n.name)}</b> <span class="mut">${fmt(n.created_at)}</span><p style="white-space:pre-wrap;margin:4px 0">${esc(n.body)}</p></div>`).join('') || empty('مفيش')}</section>`;
  $('#nf').onsubmit = async e => { e.preventDefault(); await api('POST', '/api/shift', { body: new FormData(e.target).get('body') }); toast('اتحفظت'); V.shift(); };
};

/* ----- ranking (admin) ----- */
let RK = 'doctor';
V.ranking = async () => {
  const m = cache.rmonth || ME.today.slice(0, 7); const r = await api('GET', '/api/rankings?month=' + m); const list = r.lists[RK];
  $('#main').innerHTML = `<div class="row sp"><h2>ترتيب الشهر</h2><input type="month" id="rm" value="${esc(r.month)}" style="width:auto"></div><p class="note">الترتيب بيتحسب تلقائي من تقييم الشهر. تقدر تغيّر مركز أي حد بإيدك، والباقيين بيترتبوا حواليه. "الميتنج" نسبة حضوره للميتنجات الشهر ده، بتتحسب لوحدها من صفحة الميتنجات (— = مكانش عنده ميتنج)، ووزنها من الإعدادات ← أوزان التقييم. و"تعديل التقييم" نقط بتزودها أو تنقصها بإيدك. الشخص بيشوف التقييم النهائي بس.</p>
  <div class="tabs">${Object.entries(r.roles).map(([k, v]) => `<button data-rk="${k}" class="${k === RK ? 'on' : ''}">${v}${r.joint_on && r.joint_on[k] ? ' 🔗' : ''}</button>`).join('')}</div>
  ${ME.owner ? `<details class="panel" ${r.joint_on && r.joint_on[RK] ? 'open' : ''}><summary><b>🔗 الترتيب المشترك بين الأكاديميات</b> <span class="mut">(إنت بس اللي بتشوف ده)</span></summary>
    <p class="mut">لو فعّلته لوظيفة، كل اللي في الوظيفة دي في ${(r.academies || []).length} أكاديميات بيتنافسوا مع بعض. أدمن كل أكاديمية والشخص نفسه بيشوفوا المركز بس «X من N»، من غير أي بيانات عن الأكاديمية التانية.</p>
    <form id="jf"><table class="stack"><thead><tr><th>الوظيفة</th><th>مشترك</th><th>تأخير المركز اللي بيظهر</th><th>زوّد على العدد الحقيقي (وهمي)</th></tr></thead><tbody>${Object.entries(r.roles).map(([k, v]) => { const x = (r.joint_shift || {})[k] || {}; return `<tr><td><b>${v}</b></td><td><input type="checkbox" name="on_${k}" ${r.joint_on && r.joint_on[k] ? 'checked' : ''}></td><td><input type="number" name="sh_${k}" min="0" max="50" value="${x.shift || 0}" style="width:5em"> مركز</td><td><input type="number" name="ex_${k}" min="0" value="${x.extra ?? ''}" placeholder="0" style="width:6em"> زيادة</td></tr>`; }).join('')}</tbody></table><button class="btn sm" style="margin-top:8px">حفظ</button></form></details>` : ''}
  ${ME.owner && r.joint && r.joint[RK] ? `<div class="panel" style="padding:6px 10px"><h3>🔗 الترتيب المشترك · ${r.joint[RK].length} شخص</h3><table class="stack"><thead><tr><th class="n">المركز</th><th>الاسم</th><th>الأكاديمية</th><th class="n">التقييم</th><th class="n">مركزه جوه أكاديميته</th><th>تفاصيل الشهر</th></tr></thead><tbody>${r.joint[RK].map(x => `<tr><td class="n"><b style="font-size:20px">${x.rank}</b></td><td><b>${esc(x.name)}</b></td><td>${esc(x.academy)}</td><td class="n">${x.score ?? '—'}</td><td class="n">${x.local_rank}</td><td class="mut">${esc(x.detail)}</td></tr>`).join('')}</tbody></table></div><h3>ترتيب ${esc(ME.academy.name)} لوحدها</h3>` : ''}
  <div class="panel" style="padding:6px 10px">${list.length ? `<table class="stack"><thead><tr><th class="n">المركز</th>${r.joint_on && r.joint_on[RK] ? '<th class="n">في المشترك</th>' : ''}<th>الاسم</th><th class="n">التقييم</th><th>تفاصيل الشهر</th><th class="n">الميتنج</th><th>تعديل التقييم ±</th><th>تغيير المركز</th></tr></thead><tbody>${list.map(x => `<tr><td class="n"><b style="font-size:20px">${x.rank}</b>${x.manual ? `<div class="mut amber">يدوي (تلقائي: ${x.auto})</div>` : ''}</td>${r.joint_on && r.joint_on[RK] ? `<td class="n"><b>${x.joint_rank ?? '—'}</b> <span class="mut">من ${x.joint_of}</span></td>` : ''}<td><b>${esc(x.name)}</b></td><td class="n">${x.score ?? '—'}</td><td class="mut">${esc(x.detail)}</td><td class="n">${x.meet_auto == null ? '—' : Math.round(x.meet_auto * 100) + '%'}</td><td><input type="number" min="-100" max="100" step="1" data-adj="${x.id}" value="${x.adj ?? ''}" placeholder="0" style="width:5em" dir="ltr"><input data-adjr="${x.id}" value="${esc(x.adj_reason || '')}" placeholder="السبب (ليك بس)" style="margin-top:4px"></td><td><select data-rpos="${x.id}" style="max-width:9em">${opts([['', 'تلقائي'], ...list.map((_, i) => [i + 1, 'المركز ' + (i + 1)])], x.manual ? x.rank : '')}</select></td></tr>`).join('')}</tbody></table>` : empty('مفيش حد')}</div>`;
  if ($('#jf')) $('#jf').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target), on = {}, shift = {}; for (const k of Object.keys(r.roles)) { on[k] = f.get('on_' + k) === 'on'; shift[k] = { shift: f.get('sh_' + k), extra: f.get('ex_' + k) }; } await api('PUT', '/api/rankings/joint', { on, shift }); toast('اتحفظ ✓'); V.ranking(); };
  $('#rm').onchange = () => { cache.rmonth = $('#rm').value; V.ranking(); 
  const save = async (id, patch) => { await api('PUT', '/api/score-extra', { month: r.month, user_id: id, ...patch }); toast('اتحفظ ✓'); V.ranking(); };
  document.querySelectorAll('[data-adj]').forEach(x => (x.onchange = () => save(x.dataset.adj, { adj: x.value, reason: $(`[data-adjr="${x.dataset.adj}"]`).value })));
  document.querySelectorAll('[data-adjr]').forEach(x => (x.onchange = () => save(x.dataset.adjr, { reason: x.value })));
};
  document.querySelectorAll('[data-rk]').forEach(b => (b.onclick = () => { RK = b.dataset.rk; V.ranking(); }));
  document.querySelectorAll('[data-rpos]').forEach(sl => (sl.onchange = async () => { await api('PUT', '/api/rankings', { month: r.month, role: RK, user_id: sl.dataset.rpos, position: sl.value || null }); toast('الترتيب اتعدّل'); V.ranking(); }));
};

/* ----- account ----- */
/* v2.31 web push */
const PUSH = {
  ok: () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && location.protocol === 'https:',
  ios: () => /iPhone|iPad|iPod/.test(navigator.userAgent), standalone: () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
  key: s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...b].map(c => c.charCodeAt(0))); },
  async sub() { const reg = await navigator.serviceWorker.ready; return reg.pushManager.getSubscription(); },
  async on() { const perm = await Notification.requestPermission(); if (perm !== 'granted') { toast('لازم توافق على الإشعارات من المتصفح'); return false; }
    const { key } = await api('GET', '/api/push/key'), reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: PUSH.key(key) });
    await api('POST', '/api/push/subscribe', { sub: sub.toJSON() }); return true; },
  async off() { const sub = await PUSH.sub(); if (sub) { await api('POST', '/api/push/unsubscribe', { endpoint: sub.endpoint }); await sub.unsubscribe(); } },
  async render() { const el = $('#pushb'); if (!el) return;
    if (!PUSH.ok()) { el.innerHTML = PUSH.ios() && !PUSH.standalone() ? '<p>على الآيفون: من Safari دوس زرار المشاركة ⬆️ ← «إضافة للشاشة الرئيسية»، وافتح المنصة من الأيقونة اللي على الشاشة، وارجع هنا فعّل الإشعارات.</p>' : '<p class="mut">المتصفح ده مش بيدعم الإشعارات. جرّب Chrome على أندرويد، أو Safari على الآيفون بعد ما تضيف المنصة للشاشة الرئيسية.</p>'; return; }
    const sub = await PUSH.sub().catch(() => null), denied = Notification.permission === 'denied';
    el.innerHTML = denied ? '<p class="red">الإشعارات مقفولة من إعدادات المتصفح للموقع ده. افتحها من إعدادات المتصفح وارجع هنا.</p>' : sub ? '<p class="ok">✓ الإشعارات شغالة على الجهاز ده</p><div class="row" style="gap:6px"><button class="btn g sm" id="pusht">ابعت إشعار تجربة</button><button class="btn g sm" id="pushoff">وقّفها على الجهاز ده</button></div>' : '<button class="btn a" id="pushon">🔔 شغّل الإشعارات على الجهاز ده</button>';
    if ($('#pushon')) $('#pushon').onclick = async () => { try { if (await PUSH.on()) toast('الإشعارات اشتغلت ✓'); } catch (e) { toast('مقدرناش نشغلها: ' + (e.message || '')); } PUSH.render(); };
    if ($('#pushoff')) $('#pushoff').onclick = async () => { await PUSH.off(); toast('اتوقفت على الجهاز ده'); PUSH.render(); };
    if ($('#pusht')) $('#pusht').onclick = async () => { const r = await api('POST', '/api/push/test'); toast(r.sent ? 'اتبعت ✓ هيظهر خلال ثواني' : 'مااتبعتش، جرّب توقفها وتشغلها تاني'); }; },
};
/* v2.37 staff and supervisors never see that the work is done by AI: role names only (the main owner sees everything) */
const AI_WORDS = [[/المنسق الذكي/g, 'فريق المتابعة'], [/(?:Claude|كلود)(?:\s+API)?/g, 'مسؤول المراجعة'], [/الذكاء الاصطناعي/g, 'فريق المتابعة'], [/التحليل الذكي/g, 'التحليل'], [/بحث ذكي/g, 'بحث بالمعنى'], [/🤖/g, '🗂'], [/\bAI\b/g, 'الفريق']];
const unAI = t => AI_WORDS.reduce((x, [re, to]) => x.replace(re, to), t);
let hidAI = false;
function hideAI() {
  if (hidAI) return; hidAI = true; const fix = root => { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const v = n.nodeValue; if (v && /Claude|كلود|🤖|الذكاء الاصطناعي|المنسق الذكي|التحليل الذكي|بحث ذكي|\bAI\b/.test(v)) n.nodeValue = unAI(v); }
    (root.querySelectorAll ? root.querySelectorAll('[placeholder],[title]') : []).forEach(e => { for (const a of ['placeholder', 'title']) { const v = e.getAttribute(a); if (v && /Claude|كلود|🤖/.test(v)) e.setAttribute(a, unAI(v)); } }); };
  fix(document.body); new MutationObserver(ms => { for (const m of ms) { if (m.type === 'characterData' && m.target.nodeValue && /Claude|كلود|🤖|الذكاء الاصطناعي|المنسق الذكي/.test(m.target.nodeValue)) m.target.nodeValue = unAI(m.target.nodeValue); m.addedNodes.forEach(x => { if (x.nodeType === 1) fix(x); else if (x.nodeType === 3 && /Claude|كلود|🤖|الذكاء الاصطناعي|المنسق الذكي/.test(x.nodeValue)) x.nodeValue = unAI(x.nodeValue); }); } }).observe(document.body, { childList: true, subtree: true, characterData: true });
  const t0 = document.title; if (/Claude|🤖/.test(t0)) document.title = unAI(t0);
}
/* ================= v2.32 فريق المتابعة ================= */
let ACT = 'decide', ACB = null, ACM = null, ACS = 'gaps';
const AC_KIND = { gbig: '📘 محاضرة كبيرة: توافق على تكلفة الدليل؟', clean: '🧽 ملف اتنضّف ومستني موافقتك', match: '♻️ شبه محاضرة قديمة', assign: '👨‍⚕️ اختيار دكتور', qreview: '📝 مراجعة ملف أسئلة', rev: '🔁 مراجعة دورية', gap: '🔎 محاضرة ناقصة', subs: '📉 الاشتراكات' };
V.plans = () => { ACT = 'services'; ACS = 'plan'; return V.auto(); }; // v2.39 study plans get their own place in the menu
V.auto = async () => {
  const o = await api('GET', '/api/ac/overview'); const boss = o.can_decide, isAdmin = ME.role === 'admin';
  if (!boss) ACT = 'services';
  const tabs = { ...(boss ? { decide: `القرارات${o.pending.length ? ` (${o.pending.length})` : ''}`, setup: 'الدفعات والدكاترة' } : {}), services: 'خدمات الطلبة', ...(boss ? { pub: '📢 القناة العامة', nerdio: '🔗 نيرديو', subs: 'الاشتراكات' } : {}), ...(isAdmin ? { rules: 'قواعد المراجعة' } : {}) };
  if (!tabs[ACT]) ACT = Object.keys(tabs)[0];
  if (!ACB || !o.batches.some(b => b.id === ACB)) ACB = (o.batches[0] || {}).id || null;
  const bOpts = sel => o.batches.map(b => `<option value="${b.id}" ${b.id === sel ? 'selected' : ''}>${esc(b.code)} · ${esc(b.uni)} ${esc(b.year)}${b.auto ? ' · ⚙️' : ''}</option>`).join('');
  const dn = id => (o.doctors.find(d => d.id === id) || {}).name || '#' + id;
  let body = '';
  if (ACT === 'decide') {
    body = `${o.ai ? '' : '<div class="panel" style="border-color:var(--warn,#d6a737)">⚠️ ' + (ME.owner ? 'مفتاح الـ AI (Claude أو ChatGPT) مش متظبط على السيرفر' : 'مسؤول المراجعة مش متاح دلوقتي') + '، فمراجعة ملفات الأسئلة والملخصات مش هتشتغل. الباقي شغال.</div>'}
    ${o.pending.length ? o.pending.map(j => { const d = j.data || {};
      const what = j.kind === 'gbig' ? `«${esc(j.file ? j.file.title : '')}» · ${esc((d.est || {}).slides)} سلايد · التكلفة ≈ ${esc((d.est || {}).usd)}$ (≈ ${esc((d.est || {}).egp)} جنيه)` : j.kind === 'clean' ? `«${esc(d.title || (j.file ? j.file.title : ''))}»<ul style="margin:6px 0">${(d.report || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul><div class="row" style="gap:6px;flex-wrap:wrap">${d.changed ? `<a class="btn g sm" href="/api/ac/jobs/${j.id}/file?which=clean">⬇️ النسخة النضيفة</a>` : ''}<a class="btn g sm" href="/api/ac/jobs/${j.id}/file?which=orig">⬇️ الأصلي</a><label class="btn g sm" style="cursor:pointer">⬆️ ارفع نسخة متعدلة<input type="file" data-acup="${j.id}" hidden></label></div>`
        : j.kind === 'match' ? `«${esc(j.file ? j.file.title : '')}» شبه: ${(d.cand || []).map(c => `«${esc(c.title)}» (${esc(c.status)} · ${c.same_file ? 'نفس الملف' : c.score + '%'})`).join('، ')}`
        : j.kind === 'assign' ? `«${esc(j.file ? j.file.title : '')}» · ${esc(d.why || '')}${d.alt ? ` · اقتراح: د. ${esc(dn(d.alt))}` : ''}`
        : j.kind === 'qreview' ? `#${j.lecture ? j.lecture.id : ''} «${esc(j.lecture ? j.lecture.name : '')}»<ul style="margin:6px 0">${(d.issues || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>`
        : j.kind === 'rev' ? `${esc(d.name || '')}${d.doctor_id ? ` · اقتراح: د. ${esc(dn(d.doctor_id))}` : ''}`
        : esc(d.text || (j.kind === 'subs' ? `الاشتراكات ${d.now} · الأسبوع ${d.week ?? '—'} · الشهر ${d.month ?? '—'}` : ''));
      const btns = j.kind === 'gbig' ? `<button class="btn a sm" data-acj="${j.id}" data-a="build">✅ اعمل الدليل (≈ ${esc((d.est || {}).usd)}$)</button><button class="btn g sm" data-acj="${j.id}" data-a="skip">📄 من غير دليل</button>`
        : j.kind === 'clean' ? `<button class="btn a sm" data-acj="${j.id}" data-a="ok">✅ تمام، ابعت${d.guide_id ? ' الدليل' : 'ها'} للدكتور</button>${d.guide_id ? `<a class="btn g sm" href="/api/ac/jobs/${j.id}/file?which=guide" target="_blank" rel="noopener">📘 الدليل (نسخة الدكتور)</a><button class="btn g sm" data-acj="${j.id}" data-a="noguide">📄 من غير دليل</button>` : ''}${d.changed ? `<button class="btn g sm" data-acj="${j.id}" data-a="orig">📄 ابعت الأصلي</button>` : ''}<button class="btn g sm" data-acj="${j.id}" data-a="skip">✋ هتعامل بنفسي</button>`
        : j.kind === 'match' ? `<button class="btn a sm" data-acj="${j.id}" data-a="same">♻️ نفس القديمة، اقفلها</button><button class="btn g sm" data-acj="${j.id}" data-a="new">🆕 جديدة، ابعتها</button>`
        : j.kind === 'assign' ? `${d.alt ? `<button class="btn a sm" data-acj="${j.id}" data-a="pick" data-d="${d.alt}">✅ ابعتها لـ ${esc(dn(d.alt))}</button>` : ''}${d.main ? `<button class="btn g sm" data-acj="${j.id}" data-a="pick" data-d="${d.main}">⏳ خليها لـ ${esc(dn(d.main))}</button>` : ''}<button class="btn g sm" data-acpick="${j.id}" data-b="${j.batch_id}">👨‍⚕️ دكتور تاني</button>`
        : j.kind === 'qreview' ? `<button class="btn a sm" data-acj="${j.id}" data-a="ok">✅ اعتمده</button><button class="btn g sm" data-acj="${j.id}" data-a="back">↩️ رجّعه للدكتور</button>`
        : j.kind === 'rev' ? `${d.doctor_id ? `<button class="btn a sm" data-acj="${j.id}" data-a="send">✅ ابعت المراجعة</button>` : ''}<button class="btn g sm" data-acj="${j.id}" data-a="skip">⏭ مش دلوقتي</button>`
        : `<button class="btn g sm" data-acj="${j.id}" data-a="skip">✓ تمام</button>`;
      return `<div class="panel"><div class="row sp" style="gap:8px;flex-wrap:wrap"><b>${AC_KIND[j.kind] || j.kind}</b><span class="mut">${esc(j.code || '')} · ${fmt(j.created_at)}</span></div><div style="margin:8px 0">${what}</div><div class="row" style="gap:6px;flex-wrap:wrap">${btns}</div></div>`; }).join('') : empty('مفيش قرارات مستنياك ✓ فريق المتابعة ماشي في الشغل')}
    ${o.history.length ? `<details class="panel"><summary><b>آخر القرارات</b></summary><table class="stack"><thead><tr><th>الوقت</th><th>الدفعة</th><th>النوع</th><th>النتيجة</th><th>مين</th></tr></thead>${o.history.map(h => `<tr><td>${fmt(h.decided_at)}</td><td>${esc(h.code || '')}</td><td>${AC_KIND[h.kind] || h.kind}</td><td>${esc(h.result || h.status)}</td><td>${esc(h.by)}</td></tr>`).join('')}</table></details>` : ''}`;
  } else if (ACT === 'setup') {
    const b = o.batches.find(x => x.id === ACB);
    body = !b ? empty('مفيش دفعات') : `<div class="panel"><label>الدفعة<select id="acb">${bOpts(ACB)}</select></label>
      <div class="row" style="gap:10px;flex-wrap:wrap;align-items:center;margin-top:10px"><label class="row" style="gap:8px;align-items:center"><input type="checkbox" id="acauto" ${b.auto ? 'checked' : ''} style="width:auto"> <b>⚙️ المتابعة الكاملة للدفعة دي</b></label><span class="mut">الملفات الجديدة تتوزع لوحدها، وملفات الأسئلة يراجعها مسؤول مراجعة الأسئلة، والقرارات توصلك على البوت.</span></div>
</div>
      <div class="panel"><h3>📺 القنوات</h3><p class="mut">ضيف بوت الفريق أدمن في كل قناة. القناة الخاصة بتاعة كل موديول بيتنشر فيها: الفيديو، وملف الأسئلة، والملخص PDF، والتجميعات. لو الموديول مالوش قناة، بيستخدم قناة الدفعة.</p>
      ${[['pub', '📢 القناة العامة للدفعة (بوستات بموافقة المشرف)', b.pub_chan_id], ['priv', '🔒 القناة الخاصة للدفعة (احتياطي لو الموديول مالوش قناة)', b.chan_id], ...o.modules.filter(m => m.batch_id === b.id).map(m => ['m' + m.id, `🔒 قناة موديول ${m.name}${m.status === 'open' ? '' : ' (مقفول)'}`, m.chan_id])].map(([k, lbl, v]) => `<div class="row" style="gap:6px;flex-wrap:wrap;align-items:flex-end;margin-top:8px"><label style="flex:1;min-width:220px">${esc(lbl)}<input data-chv="${k}" value="${esc(v || '')}" placeholder="-1001234567890 أو @channel" dir="ltr"></label><button class="btn g sm" data-chs="${k}">حفظ</button><button class="btn g sm" data-cht="${k}">🧪</button></div>`).join('')}</div>
      <div class="panel"><h3>👨‍⚕️ دكاترة كل مادة في الدفعة</h3><p class="mut">أول دكتور هو الأساسي. اللي بعده احتياطي بالترتيب. لو الأساسي مش متاح، المنسق بيقترح الاحتياطي ويستنى موافقتك.</p>
      <table class="stack noxl"><thead><tr><th>المادة</th><th>الدكاترة بالترتيب</th><th></th></tr></thead>${(() => { const sids = [...new Set([...b.subjects, ...b.mapping.map(m => m.subject_id)])]; return (sids.length ? sids : []).map(sid => { const ms = b.mapping.filter(m => m.subject_id === sid); return `<tr><td>${esc((o.subjects.find(x => x.id === sid) || {}).name || '#' + sid)}</td><td>${ms.length ? ms.map((m, i) => `${i ? '' : '⭐ '}${esc(m.doctor)}`).join(' ← ') : '<span class="red">مفيش دكتور محدد</span>'}</td><td><button class="btn g sm" data-acmap="${sid}">تعديل</button></td></tr>`; }).join(''); })()}</table>
      <div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap"><select id="acnews"><option value="">➕ مادة تانية…</option>${o.subjects.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div></div>`;
  } else if (ACT === 'services') {
    const mods = o.modules.filter(m => m.batch_id === ACB); if (ACM && !mods.some(m => m.id === ACM)) ACM = null;
    const st = { gaps: '📋 جدول المحاضرات والناقص', sum: '📘 دليل المحاضرة', qb: '🧠 بنك الأسئلة', bank: '📚 التجميعات والملفات', plan: '📅 جداول مذاكرة' };
    body = `<div class="panel row" style="gap:8px;flex-wrap:wrap"><label style="flex:1;min-width:200px">الدفعة<select id="acb">${bOpts(ACB)}</select></label><label style="flex:1;min-width:200px">الموديول<select id="acm"><option value="">كل الموديولات</option>${mods.map(m => `<option value="${m.id}" ${m.id === ACM ? 'selected' : ''}>${esc(m.name)}${m.status === 'open' ? '' : ' (مقفول)'}</option>`).join('')}</select></label></div>
      <div class="tabs">${Object.entries(st).map(([k, v]) => `<button data-acs="${k}" class="${k === ACS ? 'on' : ''}">${v}</button>`).join('')}</div><div id="acsv">${empty('بيحمّل…')}</div>`;
  } else if (ACT === 'nerdio') {
    body = `<div class="panel row" style="gap:8px;flex-wrap:wrap;align-items:flex-end"><label style="flex:1;min-width:200px">الدفعة<select id="acb">${bOpts(ACB)}</select></label></div><div id="acner">${empty('بيحمّل…')}</div>`;
  } else if (ACT === 'pub') {
    body = `<div class="panel row" style="gap:8px;flex-wrap:wrap;align-items:flex-end"><label style="flex:1;min-width:200px">الدفعة<select id="acb">${bOpts(ACB)}</select></label></div><div id="acpub">${empty('بيحمّل…')}</div>`;
  } else if (ACT === 'subs') {
    body = `<div id="acret">${empty('بيحمّل…')}</div>`;
  } else if (ACT === 'rules') {
    body = `<form class="panel" id="acrules"><h3>📝 قواعد مراجعة ملفات الأسئلة</h3><p class="mut">مسؤول مراجعة الأسئلة بيراجع كل ملف أسئلة على القواعد دي. سطر لكل قاعدة.</p><textarea name="rules" rows="8">${esc(o.cfg.rules)}</textarea>
      <h3 style="margin-top:14px">🧽 كلمات تتشال من الملفات</h3><p class="mut">أسماء الجامعات اللي عندك واختصاراتها والسعودية بتتشال تلقائي. ضيف هنا أي كلمة زيادة (سطر لكل كلمة)، زي اسم دكتور الجامعة أو كود المقرر.</p><textarea name="clean_terms" rows="4" dir="auto">${esc(o.cfg.clean_terms || '')}</textarea>
      <label class="row" style="gap:8px;align-items:center;margin-top:10px"><input type="checkbox" name="video_auto" ${o.cfg.video_auto ? 'checked' : ''} style="width:auto"> اعتماد الفيديو تلقائي في الدفعات الآلية <span class="mut">(من غير مراجعة بشرية للفيديو)</span></label>
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:10px"><label>مراجعة دورية كل (يوم)<input name="rev_days" type="number" min="1" max="60" value="${o.cfg.rev_days}"></label><label>مراجعة قبل الامتحان بـ (يوم)<input name="rev_before" type="number" min="1" max="60" value="${o.cfg.rev_before}"></label><label>مادة واقفة بعد (يوم)<input name="gap_days" type="number" min="1" max="60" value="${o.cfg.gap_days}"></label></div>
      <button class="btn" style="margin-top:12px">حفظ</button></form>`;
  }
  $('#main').innerHTML = `<h2>🗂 ${boss ? 'فريق المتابعة' : 'خدمات الطلبة'}</h2><p class="mut">${boss ? 'بيعمل شغل ماسك الدفعة: يستلم الملفات ويقارنها، يبعتها للدكتور المناسب، يراجع ملفات الأسئلة، ويرفع المحاضرات. أي حاجة مش متأكد منها بتيجي هنا وعلى البوت.' : 'بنك الأسئلة والتجميعات والملخصات وجدول المذاكرة لدفعاتك.'}</p>
    <div class="tabs">${Object.entries(tabs).map(([k, v]) => `<button data-act="${k}" class="${k === ACT ? 'on' : ''}">${v}</button>`).join('')}</div>${body}`;
  document.querySelectorAll('[data-act]').forEach(b => (b.onclick = () => { ACT = b.dataset.act; V.auto(); }));
  if ($('#acb')) $('#acb').onchange = e => { ACB = Number(e.target.value); ACM = null; V.auto(); };
  if ($('#acm')) $('#acm').onchange = e => { ACM = Number(e.target.value) || null; acServ(); };
  document.querySelectorAll('[data-acs]').forEach(b => (b.onclick = () => { ACS = b.dataset.acs; document.querySelectorAll('[data-acs]').forEach(x => x.classList.toggle('on', x === b)); acServ(); }));
  document.querySelectorAll('[data-acj]').forEach(b => (b.onclick = async () => { b.disabled = true; try { const r = await api('POST', '/api/ac/jobs/' + b.dataset.acj, { action: b.dataset.a, doctor_id: b.dataset.d ? Number(b.dataset.d) : undefined }); toast(r.msg || 'تم ✓'); V.auto(); } catch (e) { b.disabled = false; if (!e.undone) toast(e.message); } }));
  document.querySelectorAll('[data-acup]').forEach(inp => (inp.onchange = async () => { const fd = new FormData(); fd.append('file', inp.files[0]); try { await api('POST', `/api/ac/jobs/${inp.dataset.acup}/file`, fd); toast('النسخة بتاعتك اتحفظت ✓ دوس «ابعتها» لما تبقى جاهز'); V.auto(); } catch (e) { toast(e.message); } }));
  document.querySelectorAll('[data-acpick]').forEach(b => (b.onclick = async () => {
    const j = o.pending.find(x => x.id === Number(b.dataset.acpick)), ds = await api('GET', `/api/ac/candidates?batch_id=${b.dataset.b}&subject_id=${(j.file && j.file.subject_id) || ''}`);
    modal('<b>اختار الدكتور</b>', ds.map(d => `<button class="card" data-pk="${d.id}" style="margin-bottom:6px"><b>${esc(d.name)}</b>${d.main ? ' ⭐' : ''} <span class="mut">· ${d.ok ? `متاح (${d.today}/${d.cap} النهارده · ${d.open} مفتوحة)` : `مش متاح: ${d.why}`}</span></button>`).join('') || empty('مفيش دكاترة'));
    document.querySelectorAll('[data-pk]').forEach(x => (x.onclick = async () => { try { const r = await api('POST', '/api/ac/jobs/' + j.id, { action: 'pick', doctor_id: Number(x.dataset.pk) }); closeDlg && closeDlg(); toast(r.msg); V.auto(); } catch (e) { if (!e.undone) toast(e.message); } })); }));
  if ($('#acauto')) $('#acauto').onchange = async e => { await api('PATCH', '/api/ac/batches/' + ACB, { auto: e.target.checked }); toast(e.target.checked ? 'المتابعة الكاملة اشتغلت للدفعة دي ✓' : 'الوضع الآلي اتقفل'); V.auto(); };
  const chVal = k => (document.querySelector(`[data-chv="${k}"]`) || {}).value || '';
  document.querySelectorAll('[data-chs]').forEach(bt => (bt.onclick = async () => { const k = bt.dataset.chs, v = chVal(k); try { if (k === 'pub') await api('PATCH', `/api/ac/batches/${ACB}/pub`, { pub_chan_id: v }); else if (k === 'priv') await api('PATCH', '/api/ac/batches/' + ACB, { chan_id: v }); else await api('PATCH', `/api/ac/modules/${k.slice(1)}/chan`, { chan_id: v }); toast('اتحفظ ✓'); } catch (e) { toast(e.message); } }));
  document.querySelectorAll('[data-cht]').forEach(bt => (bt.onclick = async () => { try { await api('POST', '/api/ac/test-chan', { chan_id: chVal(bt.dataset.cht) }); toast('وصلت رسالة تجربة ✓'); } catch (e) { toast(e.message); } }));
  const mapEdit = sid => { const b = o.batches.find(x => x.id === ACB), cur = b.mapping.filter(m => m.subject_id === sid).map(m => m.doctor_id), nm = (o.subjects.find(x => x.id === sid) || {}).name;
    modal(`<b>دكاترة ${esc(nm)} · ${esc(b.code)}</b>`, `<p class="mut">اختار بالترتيب: الأول أساسي والباقي احتياطي.</p>${[0, 1, 2].map(i => `<label>${i ? `احتياطي ${i}` : '⭐ الأساسي'}<select data-mi="${i}"><option value="">—</option>${o.doctors.map(d => `<option value="${d.id}" ${cur[i] === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>`).join('')}<button class="btn" id="mapsv" style="margin-top:10px">حفظ</button>`);
    $('#mapsv').onclick = async () => { const docs = [...document.querySelectorAll('[data-mi]')].map(x => Number(x.value)).filter(Boolean); await api('PUT', `/api/ac/batches/${ACB}/map`, { subject_id: sid, doctors: [...new Set(docs)] }); closeDlg && closeDlg(); toast('اتحفظ ✓'); V.auto(); }; };
  document.querySelectorAll('[data-acmap]').forEach(b => (b.onclick = () => mapEdit(Number(b.dataset.acmap))));
  if ($('#acnews')) $('#acnews').onchange = e => { if (e.target.value) mapEdit(Number(e.target.value)); };
  if ($('#acrules')) $('#acrules').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target); await api('PUT', '/api/ac/config', { clean_terms: f.get('clean_terms'), rules: f.get('rules'), video_auto: !!f.get('video_auto'), rev_days: Number(f.get('rev_days')), rev_before: Number(f.get('rev_before')), gap_days: Number(f.get('gap_days')) }); toast('اتحفظ ✓'); };
  if ($('#acsv')) acServ();
  if ($('#acret')) acRet();
  if ($('#acpub')) acPub(o);
  if ($('#acner')) acNer(o);
};
const closeDlg = () => { const d = document.getElementById('dlg'); if (d && d.open) d.close(); };
async function acServ() {
  const box = $('#acsv'); if (!box || !ACB) return; const qs = `batch_id=${ACB}${ACM ? `&module_id=${ACM}` : ''}`, boss = ['admin', 'supervisor'].includes(ME.role);
  const sendBtns = what => `<button class="btn g sm" data-bks="${what}" data-to="me">📤 ابعتهولي على تليجرام</button>${boss ? `<button class="btn g sm" data-bks="${what}" data-to="chan">📢 انشرها في قناة الدفعة</button>` : ''}`;
  try {
    if (ACS === 'bank') { const r = await api('GET', '/api/ac/bank?' + qs), nq = r.subjects.reduce((s, x) => s + x.lectures.filter(l => l.q).length, 0);
      box.innerHTML = `<div class="panel"><div class="row sp" style="flex-wrap:wrap;gap:8px"><div><b>📝 بنك الأسئلة</b> <span class="mut">${nq} ملف أسئلة</span></div><div class="row" style="gap:6px;flex-wrap:wrap">${sendBtns('q')}</div></div>
        <div class="row sp" style="flex-wrap:wrap;gap:8px;margin-top:10px"><div><b>📚 التجميعة الكاملة</b> <span class="mut">كل الفيديوهات + الأسئلة + التجميعات بالترتيب</span></div><div class="row" style="gap:6px;flex-wrap:wrap">${sendBtns('all')}</div></div></div>
        <div class="panel" id="colp">بيحمّل التجميعات…</div>
        ${r.subjects.map(s => `<div class="panel"><h3>${esc(s.subject)} <span class="mut">(${s.lectures.length})</span></h3><table class="stack"><thead><tr><th>المحاضرة</th><th>النوع</th><th>الأسئلة</th><th>الفيديو</th><th>الدكتور</th></tr></thead>${s.lectures.map(l => `<tr><td>#${l.id} ${esc(l.name)}</td><td>${esc((TY() || {})[l.type] || l.type)}</td><td>${l.q ? (l.q_ok ? pill('معتمد', 'ok') : pill('وصل', 'rv')) : pill('لسه', 'pd')}</td><td>${l.video ? '✓' : '—'}</td><td>${esc(l.doctor || '')}</td></tr>`).join('')}</table></div>`).join('') || empty('مفيش محاضرات لسه')}`;
      acCols();
      box.querySelectorAll('[data-bks]').forEach(b => (b.onclick = async () => { b.disabled = true; try { const x = await api('POST', '/api/ac/bank/send', { batch_id: ACB, module_id: ACM, what: b.dataset.bks, to: b.dataset.to }); toast(`اتبعت ${x.sent} ملف ✓`); } catch (e) { toast(e.message); } b.disabled = false; })); }
    else if (ACS === 'sum') { // v2.39 «دليل المحاضرة»: slides + explanation + questions, doctor copy (clean) and platform copy
      const r = await api('GET', '/api/ac/bank?' + qs), ls = r.subjects.flatMap(s => s.lectures.map(l => ({ ...l, subject: s.subject })));
      box.innerHTML = `<div class="panel"><p class="mut" style="margin:0">لكل محاضرة ملف واحد: السلايدات على الشمال وشرحها قصادها، وفي الآخر أسئلة MCQ وكيسز بالإجابات. فيه نسختين: <b>نسخة الدكتور</b> نضيفة خالص، و<b>نسخة المنصة</b> بالاسم واللوجو والتواصل. المحاضرات الجديدة بيتعملها الدليل لوحدها قبل ما توصل للدكتور.</p></div>
        ${ls.length ? `<div class="panel"><table class="stack"><thead><tr><th>المحاضرة</th><th>المادة</th><th>الدليل</th></tr></thead>${ls.map(l => `<tr><td>#${l.id} ${esc(l.name)}</td><td>${esc(l.subject)}</td><td>${l.summary ? pill('جاهز', 'ok') + ' ' : ''}<button class="btn g sm" data-gd="${l.id}">${l.summary ? '📘 افتح' : '✨ اعمل الدليل'}</button></td></tr>`).join('')}</table></div>` : empty('مفيش محاضرات لسه')}`;
      const open = async id => { const g = await api('GET', '/api/ac/guides/' + id), x = g.guide, e = g.estimate;
        const fixes = g.fixes.length ? `<div class="panel" style="border-right:4px solid #c9867a"><b>🧾 غلطات مستنية تصليح (${g.fixes.length})</b> <span class="mut">النسخة مش هتتنشر للطلبة لحد ما تتقفل</span>${g.fixes.map(f => `<div class="row sp" style="gap:6px;margin-top:6px"><span>${esc(f.by_name || '')}: ${esc(f.note)}</span>${boss ? `<button class="btn g sm" data-gfc="${f.id}">✓ اتصلحت</button>` : ''}</div>`).join('')}</div>` : '';
        modal(`<b>📘 ${esc(g.lecture.name)}</b>`, `${fixes}${g.working ? '<p>⏳ الدليل بيتعمل دلوقتي (بياخد من دقيقة لـ ١٠ دقايق حسب حجم المحاضرة). افتحه كمان شوية.</p>' : ''}${g.error ? `<p class="err">⚠️ آخر محاولة ماكملتش: ${esc(g.error)}</p>` : ''}
          ${x ? `<p>${x.slides || 0} سلايد · ${x.mcq} MCQ · ${x.cases} كيس${x.reused ? ' · نفس ملف قديم (من غير تكلفة)' : x.cost != null ? ` · التكلفة ≈ ${Math.round(x.cost * 100) / 100}$` : ''}</p>
            <div class="row" style="gap:6px;flex-wrap:wrap"><a class="btn a sm" href="/api/ac/guides/${id}/pdf" target="_blank" rel="noopener">📄 نسخة المنصة</a><a class="btn g sm" href="/api/ac/guides/${id}/pdf?copy=doctor" target="_blank" rel="noopener">🧑‍⚕️ نسخة الدكتور (نضيفة)</a>
            <button class="btn g sm" data-gs="me">📤 ابعتهولي</button><button class="btn g sm" data-gs="doctor">🧑‍⚕️ ابعته للدكتور</button>${boss ? '<button class="btn g sm" data-gs="chan">📢 قناة الموديول</button>' : ''}</div>
            <details style="margin-top:10px"><summary>🧾 فيه غلطة؟</summary><textarea id="gfn" rows="3" placeholder="رقم السلايد أو السؤال وإيه الصح"></textarea><button class="btn g sm" id="gfs">ابعت للمشرف</button></details>`
          : g.working ? '' : `<p>${e ? `المحاضرة ${e.slides} سلايد. التكلفة المتوقعة ≈ <b>${e.usd}$</b> (≈ ${e.egp} جنيه).` : 'التكلفة بتتحسب حسب عدد السلايدات.'}</p>${g.big ? `<p class="err">الملف كبير ومستني موافقة الأدمن على التكلفة.</p>` : ''}`}
          ${!g.working ? `<div class="row" style="gap:6px;margin-top:10px"><button class="btn${x ? ' g' : ''} sm" id="gbd">${x ? '🔄 اعمله من جديد' : '✨ اعمل الدليل'}</button></div>` : ''}`);
        document.querySelectorAll('[data-gs]').forEach(b => (b.onclick = async () => { try { await api('POST', `/api/ac/guides/${id}/send`, { to: b.dataset.gs }); toast('اتبعت ✓'); } catch (e2) { toast(e2.message); } }));
        document.querySelectorAll('[data-gfc]').forEach(b => (b.onclick = async () => { await api('POST', `/api/ac/guide-fixes/${b.dataset.gfc}/close`); toast('اتقفلت ✓'); open(id); }));
        if ($('#gfs')) $('#gfs').onclick = async () => { try { await api('POST', `/api/ac/guides/${id}/fix`, { note: $('#gfn').value }); toast('وصلت للمشرف ✓'); open(id); } catch (e2) { toast(e2.message); } };
        if ($('#gbd')) $('#gbd').onclick = async () => { if (x && !confirm('هيتعمل دليل جديد ويتحسب تكلفته من تاني. متأكد؟')) return; const big = (g.big || (e && e.slides > 70)) && ME.role === 'admin' ? confirm(`الملف كبير (${e ? e.slides : ''} سلايد ≈ ${e ? e.usd : ''}$). توافق على التكلفة؟`) : false;
          try { await api('POST', `/api/ac/guides/${id}/build`, { fresh: !!x, big }); toast('⏳ الدليل بيتعمل، افتحه كمان شوية'); closeDlg(); } catch (e2) { toast(e2.message); } }; };
      box.querySelectorAll('[data-gd]').forEach(b => (b.onclick = () => open(Number(b.dataset.gd)))); }
    else if (ACS === 'qb') { // v2.39 question bank from all the guides
      const r = await api('GET', '/api/ac/qbank?' + qs), tot = r.lectures.reduce((a, l) => a + l.mcq, 0), totc = r.lectures.reduce((a, l) => a + l.cases, 0);
      box.innerHTML = `<div class="panel"><p class="mut" style="margin:0">كل أسئلة أدلة المحاضرات بتتجمع هنا لوحدها. اختار محاضرات معينة أو سيبها فاضية عشان ${ACM ? 'الموديول كله' : 'كل الدفعة'}، وهيطلع ملف واحد مترتب بالمادة والإجابات في آخر كل مادة.</p>
        <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px;align-items:center"><b>${tot} MCQ · ${totc} كيس</b><label class="row" style="gap:5px;display:inline-flex;align-items:center"><input type="checkbox" id="qbc" checked style="width:auto"> معاهم الكيسز</label>
        <button class="btn sm" id="qbpdf">📄 اعمل الملف</button><button class="btn g sm" data-qbs="me">📤 ابعتهولي</button>${boss ? `<button class="btn g sm" data-qbs="chan">📢 القناة الخاصة</button>${ACM ? '<button class="btn g sm" data-qbs="nerdio">⬆️ ارفعه على نيرديو</button>' : ''}` : ''}</div></div>
        <div class="panel">${r.lectures.length ? `<table class="stack"><thead><tr><th><input type="checkbox" id="qball" style="width:auto"></th><th>المحاضرة</th><th>المادة</th><th class="n">MCQ</th><th class="n">كيس</th></tr></thead>${r.lectures.map(l => `<tr><td><input type="checkbox" data-qbl="${l.id}" style="width:auto" ${l.mcq + l.cases ? '' : 'disabled'}></td><td>#${l.id} ${esc(l.name)}</td><td>${esc(l.subject || '')}</td><td class="n">${l.mcq || '—'}</td><td class="n">${l.cases || '—'}</td></tr>`).join('')}</table>` : empty('مفيش محاضرات')}</div>`;
      const sel = () => [...box.querySelectorAll('[data-qbl]:checked')].map(c => c.dataset.qbl).join(','), args = () => ({ batch_id: ACB, module_id: ACM || '', lectures: sel(), cases: $('#qbc').checked ? '1' : '0' });
      if ($('#qball')) $('#qball').onchange = e => box.querySelectorAll('[data-qbl]:not(:disabled)').forEach(c => (c.checked = e.target.checked));
      $('#qbpdf').onclick = () => window.open('/api/ac/qbank/pdf?' + new URLSearchParams(args()), '_blank');
      box.querySelectorAll('[data-qbs]').forEach(b => (b.onclick = async () => { b.disabled = true; try { const x = await api('POST', '/api/ac/qbank/send', { ...args(), to: b.dataset.qbs }); toast(b.dataset.qbs === 'nerdio' ? `اترفع على نيرديو ✓${x.downloadable ? '' : ' (من غير تنزيل)'}` : `اتبعت ✓ ${x.count || ''} سؤال`); } catch (e2) { toast(e2.message); } b.disabled = false; })); }
    else if (ACS === 'plan') { // v2.38 «جداول مذاكرة»
      const [lst, lecs] = await Promise.all([api('GET', '/api/ac/plans?batch_id=' + ACB), api('GET', '/api/ac/plan-lectures?' + qs)]), subs = [...new Set(lecs.map(l => l.subject))].sort(), today = new Date().toISOString().slice(0, 10), DN = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
      box.innerHTML = `<div class="panel"><h3>📅 جدول مذاكرة جديد</h3><p class="mut">اختار الفترة والجزء من المنهج. كل محاضرة بتيجي مرة واحدة بالظبط، ومسؤول المتابعة بيرتّبها ترتيب منطقي ويكتب نصيحة لكل يوم. والجدول بيطلع PDF بتصميم الأكاديمية.</p>
        <div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end"><label>المدة<select id="spper"><option value="week">أسبوع</option><option value="month">شهر</option><option value="custom">من تاريخ لتاريخ</option></select></label><label>من<input type="date" id="spst" value="${today}"></label><label id="spenl" hidden>لحد<input type="date" id="spen"></label><label style="flex:1;min-width:180px">العنوان (اختياري)<input id="spti" placeholder="مثلًا: جدول أسبوع الـ CVS"></label></div>
        <h4 style="margin:12px 0 4px">على أنهي جزء من المنهج؟ <span class="mut" style="font-weight:400">${ACM ? 'الموديول اللي فوق' : 'كل موديولات الدفعة'} · ${lecs.length} محاضرة وصلت</span></h4>
        ${subs.length ? `<div class="row" style="gap:6px;flex-wrap:wrap">${subs.map(x => `<label class="chip" style="display:inline-flex;gap:4px;align-items:center;border:1px solid var(--line);border-radius:20px;padding:3px 10px"><input type="checkbox" data-sps="${esc(x)}" style="width:auto"> ${esc(x)}</label>`).join('')}</div><p class="mut" style="margin:4px 0">لو مختارتش مواد، كل المواد هتدخل.</p>` : ''}
        <details><summary>اختار محاضرات معيّنة</summary><div style="max-height:260px;overflow:auto;margin-top:6px">${lecs.map(l => `<label style="display:flex;gap:6px;align-items:center;margin:3px 0"><input type="checkbox" data-spl="${l.id}" style="width:auto"> <span class="mut">${esc(l.subject)}</span> · <span dir="ltr">${esc(l.name)}</span></label>`).join('') || empty('مفيش محاضرات')}</div></details>
        <details><summary>المحاضرات اللي وصلت في فترة معيّنة</summary><div class="row" style="gap:8px;flex-wrap:wrap;margin-top:6px"><label>من<input type="date" id="sprf"></label><label>لحد<input type="date" id="sprt"></label></div></details>
        <details><summary>أيام الإجازة والمراجعة</summary><div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px">${DN.map((d, k) => `<label style="display:inline-flex;gap:4px;align-items:center"><input type="checkbox" data-spo="${k}" style="width:auto" ${k === 5 ? 'checked' : ''}> ${d}</label>`).join('')}</div><div class="row" style="gap:8px;flex-wrap:wrap;margin-top:6px"><label>يوم مراجعة كل<select id="spre"><option value="0">من غير</option><option value="4">4 أيام</option><option value="5">5 أيام</option><option value="6" selected>6 أيام</option><option value="7">أسبوع</option></select></label><label>مراجعة نهائية في الآخر<select id="spfr"><option value="0">من غير</option><option value="1" selected>يوم</option><option value="2">يومين</option><option value="3">3 أيام</option></select></label><label style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" id="sprv" style="width:auto"> ضيف محاضرات المراجعة كمان</label></div></details>
        <label style="display:inline-flex;gap:6px;align-items:center;margin-top:8px"><input type="checkbox" id="spsm" style="width:auto" checked> ترتيب ذكي + نصيحة لكل يوم</label>
        <div style="margin-top:10px"><button class="btn a" id="spgo">📅 اعمل الجدول</button></div></div>
        <div class="panel"><h3>الجداول اللي اتعملت</h3>${lst.length ? `<table class="stack"><thead><tr><th>الجدول</th><th>الفترة</th><th></th></tr></thead>${lst.map(p => `<tr><td><b>${esc(p.title)}</b><div class="mut">${esc(p.scope)} · ${p.lectures} محاضرة</div></td><td dir="ltr">${esc(p.from)} → ${esc(p.to)}</td><td><div class="row" style="gap:4px;flex-wrap:wrap"><button class="btn g sm" data-spv="${p.id}">👁</button><a class="btn g sm" href="/api/ac/plans/${p.id}/pdf" target="_blank" rel="noopener">📄 PDF</a>${boss ? `<button class="btn g sm" data-spd="${p.id}">🗑</button>` : ''}</div></td></tr>`).join('')}</table>` : empty('لسه مفيش جداول')}</div>`;
      $('#spper').onchange = () => ($('#spenl').hidden = $('#spper').value !== 'custom');
      const show = async id => { const p = await api('GET', '/api/ac/plans/' + id); modal(`<b>📅 ${esc(p.title)}</b>`, `<div style="white-space:pre-wrap;line-height:1.9">${esc(p.text)}</div><div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap"><a class="btn a sm" href="/api/ac/plans/${p.id}/pdf" target="_blank" rel="noopener">📄 PDF</a><button class="btn g sm" data-sps2="me">📤 ابعتهولي</button>${boss ? '<button class="btn g sm" data-sps2="chan">🔒 القناة الخاصة</button><button class="btn g sm" data-sps2="pub">📢 القناة العامة</button>' : ''}<button class="btn g sm" id="spcp">📋 نسخ</button></div>`);
        $('#spcp').onclick = () => navigator.clipboard.writeText(p.text).then(() => toast('اتنسخ ✓'));
        document.querySelectorAll('[data-sps2]').forEach(b => (b.onclick = async () => { try { await api('POST', `/api/ac/plans/${p.id}/send`, { to: b.dataset.sps2 }); toast('اتبعت ✓'); } catch (e) { toast(e.message); } })); };
      $('#spgo').onclick = async () => { const b = $('#spgo'); b.disabled = true; b.textContent = '⏳ بيتعمل…'; const pick = sel => [...document.querySelectorAll(sel)].filter(x => x.checked);
        try { const p = await api('POST', '/api/ac/plans', { batch_id: ACB, module_id: ACM || '', period: $('#spper').value, start: $('#spst').value, end: $('#spen').value, title: $('#spti').value, subjects: pick('[data-sps]').map(x => x.dataset.sps), lecture_ids: pick('[data-spl]').map(x => x.dataset.spl), received_from: $('#sprf').value, received_to: $('#sprt').value, off_days: pick('[data-spo]').map(x => x.dataset.spo), rev_every: $('#spre').value, final_rev: $('#spfr').value, include_revision: $('#sprv').checked, smart: $('#spsm').checked }); toast('الجدول جاهز ✓'); await acServ(); show(p.id); } catch (e) { toast(e.message); b.disabled = false; b.textContent = '📅 اعمل الجدول'; } };
      box.querySelectorAll('[data-spv]').forEach(b => (b.onclick = () => show(b.dataset.spv)));
      box.querySelectorAll('[data-spd]').forEach(b => (b.onclick = async () => { await api('DELETE', '/api/ac/plans/' + b.dataset.spd); acServ(); })); }
    else if (ACS === 'gaps') { const [pl, gp] = await Promise.all([api('GET', '/api/ac/lec-plan?' + qs), api('GET', '/api/ac/gaps?' + qs)]);
      const SP = { done: ['خلصت', 'ok'], arrived: ['وصلت', 'rv'], missing: ['ناقصة', 'bad'], upcoming: ['لسه ميعادها', 'pd'] }, cnt = k => pl.filter(x => x.status === k).length;
      box.innerHTML = `<div class="panel"><h3>📤 جدول المحاضرات الرسمي</h3><p class="mut">ارفع جدول الموديول أو قايمة أسماء المحاضرات (PDF أو صورة أو Word). مسؤول المتابعة بيطلّع منه كل المحاضرات بأسمائها ومواعيدها، والسيستم بيقارنها باللي وصل ويعرف الناقص بالاسم، ويسأل الليدرز عليه لوحده.</p>
        <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center"><label class="btn a" style="cursor:pointer">📤 ارفع الجدول<input type="file" id="plf" accept=".pdf,image/*,.docx" hidden></label><span class="mut">${ACM ? 'هيتحفظ للموديول اللي فوق' : 'اختار الموديول من فوق الأول (أو هيتحفظ للدفعة كلها)'}</span></div>
        <details style="margin-top:10px"><summary>✍️ أو اكتبها بإيدك</summary><p class="mut">سطر لكل محاضرة: <span dir="ltr">Physiology | Lec 3 Cardiac cycle | 2026-12-14</span> (المادة والتاريخ اختياري)</p><textarea id="plt" rows="5" dir="ltr"></textarea><button class="btn g sm" id="pladd">➕ ضيفهم</button></details></div>
        ${pl.length ? `<div class="panel"><div class="row" style="gap:8px;flex-wrap:wrap">${['done', 'arrived', 'missing', 'upcoming'].map(k => `${pill(`${SP[k][0]} ${cnt(k)}`, SP[k][1])}`).join(' ')}</div>
          <table class="stack" style="margin-top:10px"><thead><tr><th>الحالة</th><th>المادة</th><th>المحاضرة</th><th>الميعاد</th><th>اللي وصل</th><th></th></tr></thead>${pl.map(x => `<tr><td>${pill(...SP[x.status])}</td><td>${esc(x.subject || '—')}</td><td dir="auto">${esc(x.title)}</td><td>${esc(x.date || '—')}</td><td dir="auto">${x.got ? `${x.got.kind === 'lecture' ? '#' + x.got.id + ' ' : ''}${esc(x.got.title)}` : '—'}</td><td><button class="btn g sm" data-pld="${x.id}" title="امسح">🗑</button></td></tr>`).join('')}</table></div>`
        : `<div class="panel"><p class="mut">مفيش جدول مرفوع للموديول ده لسه، فالسيستم بيكتشف الناقص من أرقام المحاضرات بس:</p>${gp.length ? `<ul>${gp.map(g => `<li>${g.kind === 'missing' ? '🔎' : '⏸'} ${esc(g.text)}</li>`).join('')}</ul>` : '<p class="ok">✓ مفيش ناقص بالأرقام</p>'}</div>`}`;
      $('#plf').onchange = async e => { const f = e.target.files[0]; if (!f) return; const fd = new FormData(); fd.append('file', f); fd.append('batch_id', ACB); if (ACM) fd.append('module_id', ACM); fd.append('replace', '1'); box.querySelector('.panel').insertAdjacentHTML('beforeend', '<p class="mut" id="plw">⏳ بيتقرا الجدول…</p>');
        try { const r = await api('POST', '/api/ac/lec-plan/upload', fd); toast(`اتقرا ${r.added} محاضرة ✓`); } catch (er) { toast(er.message); } acServ(); };
      $('#pladd').onclick = async () => { try { const r = await api('POST', '/api/ac/lec-plan', { batch_id: ACB, module_id: ACM, text: $('#plt').value }); toast(`اتضاف ${r.added} ✓`); acServ(); } catch (er) { toast(er.message); } };
      box.querySelectorAll('[data-pld]').forEach(b => (b.onclick = async () => { try { await api('DELETE', '/api/ac/lec-plan/' + b.dataset.pld); acServ(); } catch (er) { if (!er.undone) toast(er.message); } })); }
  } catch (e) { box.innerHTML = empty(e.message); }
}
async function acNer(o) {
  const box = $('#acner'), r = await api('GET', '/api/nerdio'), admin = ME.role === 'admin', mods = r.modules.filter(m => m.batch_id === ACB);
  const ST = { pending: ['في الطابور', 'pd'], working: ['⏳ بيترفع', 'rv'], sent: ['اترفع ✓', 'ok'], error: ['فيه مشكلة', 'bad'] }, PART = { theory: 'نظري', practical: 'عملي' }, KIND = { main: 'أساسي', review: 'مراجعة' };
  const jobs = r.jobs.filter(j => j.batch_id === ACB); let courses = null;
  if (r.mcp) { try { courses = (await api('GET', '/api/nerdio/courses')).courses; } catch (e) { courses = null; } }
  box.innerHTML = `<div class="panel"><h3>🔗 الرفع التلقائي على نيرديو</h3><p class="mut">المحاضرة أول ما تتعتمد (مسؤول المراجعة + المشرف) بتترفع على نيرديو لوحدها من السيرفر: الكورس ← القسم النظري أو العملي أو المراجعة ← المادة. بيترفع الفيديو، وملف الـ MCQ، والملخص (Notes)، ومنشورين للطلبة مش مخفيين. كل ده من غير ما الملف ينزل على موبايل حد.</p>
    <div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end"><label style="flex:1;min-width:240px">لينك الـ MCP بتاع نيرديو<input id="nxu" value="${esc(r.mcp_url || '')}" dir="ltr" placeholder="https://…/mcp" ${admin ? '' : 'disabled'}></label>
    ${admin ? `<button class="btn g sm" id="nxus">حفظ اللينك</button><button class="btn a sm" id="nxgo">${r.mcp ? '🔄 اربط تاني' : '🔐 ربط نيرديو'}</button>${r.mcp ? '<button class="btn g sm" id="nxoff">فك الربط</button>' : ''}` : ''}</div>
    <p style="margin:8px 0 0">${r.mcp ? `${pill('مربوط', 'ok')} ${r.account ? `بحساب <b>${esc(r.account.name || '')}</b>` : ''}` : pill('مش مربوط', 'pd')}
    ${admin ? `<label class="row" style="gap:6px;align-items:center;display:inline-flex;margin-inline-start:12px"><input type="checkbox" id="nxon" ${r.on ? 'checked' : ''} style="width:auto"> الرفع التلقائي شغّال</label>` : r.on ? ' · ' + pill('الرفع شغّال', 'ok') : ''}</p>
    ${admin ? `<div class="row" style="gap:14px;flex-wrap:wrap;margin:6px 0"><button class="btn g sm" id="nxsh" type="button">🔄 اسحب شيت الكورسات لتقرير Claude</button> ⬇️ متاح للطلبة ينزّلوه من نيرديو:${[['lectures', 'ملفات المحاضرات (الدليل)'], ['collections', 'التجميعات'], ['bank', 'بنك الأسئلة']].map(([k, n]) => `<label class="row" style="gap:5px;align-items:center;display:inline-flex"><input type="checkbox" data-nxdl="${k}" ${(r.dl || {})[k] ? 'checked' : ''} style="width:auto"> ${n}</label>`).join('')}</div>` : ''}
    ${r.accounts ? `<div style="margin-top:10px"><b>كل أكاديمية وحسابها على نيرديو</b> <span class="mut">(كل أكاديمية بتتربط لوحدها بحسابها، والملفات مابتتخلطش)</span><table class="stack" style="margin-top:6px"><thead><tr><th>الأكاديمية</th><th>حساب نيرديو</th></tr></thead>${r.accounts.map(a => `<tr><td>${esc(a.academy)}${a.current ? ' <span class="mut">(اللي انت فيها دلوقتي)</span>' : ''}</td><td>${a.connected ? `${pill('مربوط', 'ok')} ${esc(a.account || '')}` : pill('مش مربوط', 'pd')}</td></tr>`).join('')}</table><p class="mut">عشان تربط أكاديمية تانية: بدّل للأكاديمية دي من فوق، وادخل نيرديو بحسابها، ودوس «ربط نيرديو».</p></div>` : ''}
    <p style="margin:8px 0 0">${r.big_files ? `${pill('الفيديوهات الكبيرة شغالة', 'ok')} <span class="mut">بوتات الفريق شغالة على سيرفر تليجرام الخاص، فالفيديو بيترفع بأي حجم.</span>` : `${pill('الفيديوهات لحد 20 ميجا بس', 'warn')} <span class="mut">الملفات بتترفع عادي. الفيديو الأكبر من كده بيترفع لما المبرمج يشغّل سيرفر تليجرام الخاص (TG_API)، والمتأجل بيترفع لوحده ساعتها.</span>`}</p>
    <details style="margin-top:8px"><summary class="mut">طريقة تانية: قناة استلام لبوت نيرديو</summary><div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end;margin-top:6px"><label style="flex:1;min-width:200px">رقم القناة<input id="nxc" value="${esc(r.chan || '')}" dir="ltr" placeholder="-1001234567890" ${admin ? '' : 'disabled'}></label>${admin ? '<button class="btn g sm" id="nxs">حفظ</button>' : ''}<button class="btn g sm" id="nxt">🧪 تجربة</button></div></details></div>
    ${r.mcp && admin && courses ? `<div class="panel"><h3>🧪 جرّب الرفع على كورس</h3><p class="mut">اختار محاضرة وكورس (مثلًا «اختبار الداشبورد»)، والسيرفر يرفعها دلوقتي في القسم والمادة بتوعها. ده مش بيغيّر ربط الموديولات.</p>
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end"><label style="flex:2;min-width:240px">المحاضرة<select id="nxtl">${r.recent.filter(l => l.batch_id === ACB).map(l => `<option value="${l.id}">${esc(l.name)} · ${esc(l.doctor || '')}${l.subject ? ' · ' + esc(l.subject) : ''}${l.video_ok_at ? '' : ' (لسه متعتمدتش)'}</option>`).join('')}</select></label>
      <label style="flex:1;min-width:180px">الكورس على نيرديو<select id="nxtc">${courses.map(c => `<option value="${esc(c.id)}" ${/اختبار/.test(c.title) ? 'selected' : ''}>${esc(c.title)}</option>`).join('')}</select></label><label style="flex:1;min-width:150px">المادة على نيرديو (اختياري)<input id="nxts" placeholder="زي Anatomy" dir="ltr"></label><button class="btn a sm" id="nxtgo">⬆️ ارفع دلوقتي</button></div><div id="nxtout" class="mut" style="margin-top:6px"></div></div>` : ''}
    <div class="panel"><h3>🗂 ربط موديولات الدفعة بنيرديو</h3><p class="mut">لكل موديول: افتح الكورس بتاعه على نيرديو ← مشاركة ← انسخ اللينك والزقه هنا. ولو السيستم لقى كورس شبهه هيسألك «تقصد ده؟». مفيش أي ملف بيترفع لموديول مش مربوط بموافقتك. وبعد الربط المواد بتتزامن في الاتجاهين كل نص ساعة: أي مادة تضيفها هنا تتعمل هناك، وأي مادة تضيفها هناك تظهر هنا.</p><div id="nxlinks">${r.mcp ? empty('بيدوّر على الكورسات…') : empty('اربط حساب نيرديو الأول من فوق')}</div></div>
    <div class="panel"><h3>📤 اللي اترفع</h3>${jobs.length ? `<table class="stack"><thead><tr><th>المحاضرة</th><th>المكان على نيرديو</th><th>الحالة</th><th></th></tr></thead>${jobs.map(j => `<tr><td>${esc(j.lecture)}</td><td>${j.payload ? `${esc(j.payload.module || '—')} ← ${esc(j.payload.subject || '—')}<div class="mut">${esc(j.payload.doctor || '')} · ${PART[j.payload.part]} · ${KIND[j.payload.kind]}</div>` : '—'}</td><td>${pill(...(ST[j.status] || [j.status, 'pd']))}${j.error ? `<div class="red">${esc(j.error)}</div>` : ''}${j.sent_at ? `<div class="mut">${fmt(j.sent_at)}</div>` : ''}</td><td>${j.status !== 'sent' && j.status !== 'working' ? `<button class="btn g sm" data-nxr="${j.id}">🔄 تاني</button>` : ''}</td></tr>`).join('')}</table>` : empty('لسه مفيش محاضرات اترفعت')}</div>`;
  const err = e => toast(e.message);
  const links = async () => { const bx = $('#nxlinks'); if (!bx || !r.mcp) return; let x; try { x = await api('GET', '/api/nerdio/suggest?batch_id=' + ACB); } catch (e) { bx.innerHTML = `<p class="red">${esc(e.message)}</p>`; return; }
    bx.innerHTML = x.modules.map(m => `<div style="border-top:1px solid var(--line);padding:10px 0"><div class="row sp" style="gap:6px;flex-wrap:wrap"><b>📚 ${esc(m.name)}</b>${m.linked ? pill('مربوط', 'ok') : pill('مش مربوط', 'pd')}</div>
      ${m.linked ? `<p style="margin:6px 0">✅ على نيرديو: <b>${esc(m.linked.title)}</b>${m.note ? `<span class="mut"> · ${esc(m.note)}</span>` : ''}</p><div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn g sm" data-nxsy="${m.id}">🔄 زامن المواد دلوقتي</button><button class="btn g sm" data-nxun="${m.id}">✏️ غيّر الكورس</button></div>`
      : `${m.suggest ? `<div class="row" style="gap:6px;flex-wrap:wrap;align-items:center;margin:6px 0;background:var(--panel2,rgba(127,127,127,.08));padding:8px;border-radius:10px"><span>تقصد <b>«${esc(m.suggest.title)}»</b>؟</span><button class="btn a sm" data-nxok="${m.id}">✅ أيوه</button><button class="btn g sm" data-nxno="${m.id}">❌ لأ</button></div>` : ''}
        <div class="row" style="gap:6px;flex-wrap:wrap;align-items:flex-end"><label style="flex:1;min-width:220px">لينك الموديول على نيرديو<input data-nxl="${m.id}" placeholder="الزق لينك المشاركة هنا" dir="ltr"></label><button class="btn a sm" data-nxls="${m.id}">🔗 اربط</button></div>`}</div>`).join('') || empty('مفيش موديولات للدفعة دي. ضيفها من صفحة الجامعات');
    const after = (msg, y) => { toast(msg + (y && y.sync && !y.sync.error ? ` · ${[(y.sync.added_here || []).length ? `اتضاف هنا ${y.sync.added_here.length} مادة` : '', (y.sync.added_there || []).length ? `واتضاف على نيرديو ${y.sync.added_there.length}` : ''].filter(Boolean).join(' ') || 'المواد متطابقة'}` : y && y.sync && y.sync.error ? ' · المزامنة: ' + y.sync.error : '')); links(); };
    bx.querySelectorAll('[data-nxok]').forEach(b => (b.onclick = async () => { b.disabled = true; try { after('اتربط ✓', await api('POST', `/api/nerdio/modules/${b.dataset.nxok}/link`, { accept: true })); } catch (e) { err(e); b.disabled = false; } }));
    bx.querySelectorAll('[data-nxno]').forEach(b => (b.onclick = async () => { await api('POST', `/api/nerdio/modules/${b.dataset.nxno}/reject`); links(); }));
    bx.querySelectorAll('[data-nxls]').forEach(b => (b.onclick = async () => { const v = document.querySelector(`[data-nxl="${b.dataset.nxls}"]`).value.trim(); if (!v) return toast('الزق اللينك الأول'); b.disabled = true; try { after('اتربط ✓', await api('POST', `/api/nerdio/modules/${b.dataset.nxls}/link`, { link: v })); } catch (e) { err(e); b.disabled = false; } }));
    bx.querySelectorAll('[data-nxsy]').forEach(b => (b.onclick = async () => { b.disabled = true; try { const y = await api('POST', `/api/nerdio/modules/${b.dataset.nxsy}/sync`); after('اتزامن ✓', { sync: y }); } catch (e) { err(e); b.disabled = false; } }));
    bx.querySelectorAll('[data-nxun]').forEach(b => (b.onclick = async () => { await api('POST', `/api/nerdio/modules/${b.dataset.nxun}/unlink`); links(); }));
  };
  links();
  const T = r.test, showT = t => { if (!$('#nxtout') || !t) return; $('#nxtout').innerHTML = t.status === 'working' ? `⏳ بيرفع «${esc(t.lecture || '')}»… الفيديو ممكن ياخد دقايق، الصفحة هتتحدّث لوحدها.` : t.status === 'done' ? `✅ «${esc(t.lecture || '')}» اترفعت في: ${esc(t.payload.part === 'practical' ? 'القسم العملي' : t.payload.kind === 'review' ? 'قسم المراجعه' : 'القسم النظري')} ← ${esc(t.payload.subject)}: ${[t.done && t.done.video && t.done.video !== 'exists' ? '🎬 الفيديو' : '', t.done && t.done.questions ? '📝 MCQ' : '', t.done && t.done.summary ? '📒 Notes' : ''].filter(Boolean).join(' + ') || 'كانت موجودة قبل كده'}.${t.done && t.done.video_skipped ? `<div class="amber">⚠️ ${esc(t.done.video_skipped)}</div>` : ''} افتح نيرديو وبص عليها.` : `<span class="red">❌ «${esc(t.lecture || '')}»: ${esc(t.error || '')}</span>`; };
  showT(T); if (T && T.status === 'working') setTimeout(() => { if ($('#acner')) acNer(o); }, 6000);
  if ($('#nxtgo')) $('#nxtgo').onclick = async () => { try { await api('POST', '/api/nerdio/test-upload', { lecture_id: $('#nxtl').value, course_id: $('#nxtc').value, subject: $('#nxts').value }); acNer(o); } catch (e) { toast(e.message); } };
  if ($('#nxus')) $('#nxus').onclick = async () => { try { await api('PATCH', '/api/nerdio', { mcp_url: $('#nxu').value }); toast('اتحفظ ✓ دوس «ربط نيرديو»'); acNer(o); } catch (e) { err(e); } };
  if ($('#nxgo')) $('#nxgo').onclick = async () => { try { if ($('#nxu').value !== (r.mcp_url || '')) await api('PATCH', '/api/nerdio', { mcp_url: $('#nxu').value }); const x = await api('POST', '/api/nerdio/oauth/start'); location.href = x.url; } catch (e) { err(e); } };
  if ($('#nxoff')) $('#nxoff').onclick = async () => { await api('POST', '/api/nerdio/disconnect'); acNer(o); };
  if ($('#nxsh')) $('#nxsh').onclick = async () => { $('#nxsh').disabled = true; try { const x = await api('POST', '/api/nerdio/sheet'); toast(`اتسحب ✓ ${x.courses} كورس · ${x.students} مشترك — هيظهر في تقرير Claude`); } catch (e) { toast(e.message); } $('#nxsh').disabled = false; };
  document.querySelectorAll('[data-nxdl]').forEach(c => (c.onchange = async () => { try { await api('PATCH', '/api/nerdio', { dl: { [c.dataset.nxdl]: c.checked } }); toast(c.checked ? 'الطلبة هيقدروا ينزّلوه ✓ (للملفات اللي هتترفع من دلوقتي)' : 'هيتذاكر على نيرديو بس من غير تنزيل ✓'); } catch (e) { err(e); } }));
  if ($('#nxon')) $('#nxon').onchange = async () => { try { await api('PATCH', '/api/nerdio', { on: $('#nxon').checked }); toast($('#nxon').checked ? 'الرفع التلقائي اشتغل ✓ (للمحاضرات اللي هتتعتمد من دلوقتي)' : 'اتقفل'); } catch (e) { err(e); } };
  if ($('#nxs')) $('#nxs').onclick = async () => { try { await api('PATCH', '/api/nerdio', { chan: $('#nxc').value }); toast('اتحفظ ✓'); } catch (e) { err(e); } };
  $('#nxt').onclick = async () => { try { await api('POST', '/api/nerdio/test'); toast('وصلت رسالة تجربة ✓'); } catch (e) { err(e); } };
  box.querySelectorAll('[data-nxms]').forEach(b => (b.onclick = async () => { const id = b.dataset.nxms, sel = document.querySelector(`[data-nxcs="${id}"]`), inp = document.querySelector(`[data-nxm="${id}"]`); try { await api('PATCH', '/api/nerdio/modules/' + id, sel ? { nerdio_course_id: sel.value, nerdio_module: sel.value ? sel.selectedOptions[0].textContent : '' } : { nerdio_module: inp.value }); toast('اتحفظ ✓'); } catch (e) { err(e); } }));
  box.querySelectorAll('[data-nxss]').forEach(b => (b.onclick = async () => { const [mid, sid] = b.dataset.nxss.split(':'); await api('PATCH', '/api/nerdio/subjects', { module_id: mid, subject_id: sid, nerdio_subject: document.querySelector(`[data-nxs="${b.dataset.nxss}"]`).value }); toast('اتحفظ ✓'); }));
  box.querySelectorAll('[data-nxr]').forEach(b => (b.onclick = async () => { b.disabled = true; try { const x = await api('POST', `/api/nerdio/jobs/${b.dataset.nxr}/retry`); toast(x.ok ? 'اترفعت ✓' : 'لسه فيه مشكلة'); } catch (e) { err(e); } acNer(o); }));
}
async function acPub(o) {
  const box = $('#acpub'), r = await api('GET', '/api/ac/posts'), b = o.batches.find(x => x.id === ACB), ps = r.posts.filter(p => p.batch_id === ACB), ST = { pending: ['مستني موافقتك', 'warn'], posted: ['اتنشر', 'ok'], rejected: ['اترفض', 'pd'] };
  box.innerHTML = `${b && !b.pub_chan_id ? '<div class="panel" style="border-color:var(--warn,#d6a737)">⚠️ اكتب رقم القناة العامة للدفعة دي من «الدفعات والدكاترة» ← القنوات، عشان البوستات تتنشر.</div>' : ''}
    <div class="panel"><h3>✨ بوست جديد</h3><p class="mut">مسؤول المحتوى بيقترح كل يوم رسالة دينية، ويومين في الأسبوع بوست لتنشيط الاشتراكات، وقبل الامتحانات بوست تشجيع. ومفيش أي بوست بيتنشر غير بموافقتك.</p>
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end"><label>النوع<select id="ppk">${Object.entries(r.kinds).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label><label style="flex:1;min-width:200px">الموضوع (اختياري)<input id="ppt" placeholder="مثلًا: تشجيع قبل امتحان الـ CVS"></label><button class="btn a" id="ppgo">✨ اقترح</button></div>
      <details style="margin-top:8px"><summary>✍️ أو اكتبه بنفسك</summary><textarea id="ppown" rows="4"></textarea><button class="btn g sm" id="ppadd">ضيفه للموافقة</button></details></div>
    ${ps.map(p => `<div class="panel"><div class="row sp" style="gap:8px;flex-wrap:wrap"><b>${esc(r.kinds[p.kind] || p.kind)}</b><span>${pill(...ST[p.status])} <span class="mut">${fmt(p.created_at)}${p.by_ai ? ' · مسؤول المحتوى' : ''}</span></span></div>
      ${p.status === 'pending' ? `<textarea data-ppx="${p.id}" rows="6" style="margin-top:8px">${esc(p.text)}</textarea>${p.image ? `<img src="/api/ac/posts/${p.id}/image?t=${Date.now()}" alt="" style="max-width:220px;border-radius:10px;margin-top:6px;display:block">` : ''}
        <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px"><button class="btn a sm" data-ppok="${p.id}">✅ احفظ وانشر</button><button class="btn g sm" data-ppsv="${p.id}">💾 احفظ التعديل</button><label class="btn g sm" style="cursor:pointer">🖼 ${p.image ? 'غيّر الصورة' : 'ضيف صورة'}<input type="file" accept="image/*" data-ppimg="${p.id}" hidden></label>${p.image ? `<button class="btn g sm" data-pprm="${p.id}">شيل الصورة</button>` : ''}<button class="btn r sm" data-ppno="${p.id}">❌ ارفض</button></div>`
      : `<div style="white-space:pre-wrap;margin-top:8px">${esc(p.text)}</div>`}</div>`).join('') || empty('مفيش بوستات لسه')}`;
  const save = async (id, extra) => { const fd = new FormData(); fd.append('text', (document.querySelector(`[data-ppx="${id}"]`) || {}).value || ''); for (const [k, v] of Object.entries(extra || {})) fd.append(k, v); return api('PATCH', '/api/ac/posts/' + id, fd); };
  $('#ppgo').onclick = async () => { $('#ppgo').disabled = true; $('#ppgo').textContent = '⏳ بيكتب…'; try { await api('POST', '/api/ac/posts/suggest', { batch_id: ACB, kind: $('#ppk').value, topic: $('#ppt').value }); toast('البوست جاهز للمراجعة ✓'); acPub(o); } catch (e) { toast(e.message); $('#ppgo').disabled = false; $('#ppgo').textContent = '✨ اقترح'; } };
  $('#ppadd').onclick = async () => { try { await api('POST', '/api/ac/posts', { batch_id: ACB, kind: 'custom', text: $('#ppown').value }); acPub(o); } catch (e) { toast(e.message); } };
  box.querySelectorAll('[data-ppsv]').forEach(bt => (bt.onclick = async () => { await save(bt.dataset.ppsv); toast('اتحفظ ✓'); }));
  box.querySelectorAll('[data-ppok]').forEach(bt => (bt.onclick = async () => { bt.disabled = true; try { await save(bt.dataset.ppok); await api('POST', `/api/ac/posts/${bt.dataset.ppok}/publish`); toast('اتنشر في القناة العامة ✓'); acPub(o); } catch (e) { toast(e.message); bt.disabled = false; } }));
  box.querySelectorAll('[data-ppno]').forEach(bt => (bt.onclick = async () => { try { await api('POST', `/api/ac/posts/${bt.dataset.ppno}/reject`, {}); acPub(o); } catch (e) { if (!e.undone) toast(e.message); } }));
  box.querySelectorAll('[data-ppimg]').forEach(inp => (inp.onchange = async () => { try { await save(inp.dataset.ppimg, { image: inp.files[0] }); acPub(o); } catch (e) { toast(e.message); } }));
  box.querySelectorAll('[data-pprm]').forEach(bt => (bt.onclick = async () => { await save(bt.dataset.pprm, { remove_image: '1' }); acPub(o); }));
}
async function acCols() {
  const box = $('#colp'); if (!box) return; const sets = await api('GET', `/api/ac/collections?batch_id=${ACB}`), boss = ['admin', 'supervisor'].includes(ME.role), SS = { new: ['في الطابور', 'pd'], working: ['⏳ بيتنسق', 'rv'], review: ['محتاجة حلك', 'warn'], ready: ['جاهزة', 'ok'], error: ['فيه مشكلة', 'bad'] };
  box.innerHTML = `<h3>📚 التجميعات (أسئلة السنين اللي فاتت)</h3><p class="mut">تقدر ترفع أكتر من ملف مرة واحدة ويطلعوا تجميعة واحدة من غير تكرار. مسؤول التجميعات بينسّقها ويقسّمها على المواد، ويكمّل الاختيارات والإجابات الناقصة. أي إجابة مش متأكد منها، أو اختلفت فيها مراجعتين منفصلتين، بتفضل ⭐ من غير حل لحد ما المشرف يحلها. ومفيش تجميعة بتتنشر وفيها نجمة.</p>
    <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center"><label class="btn a" style="cursor:pointer">📤 ارفع تجميعة (ملف أو أكتر)<input type="file" id="colf" accept=".pdf,image/*,.docx" multiple hidden></label><span class="mut">أو الليدرز يبعتوها من بوتهم بنوع «تجميعات»</span></div>
    ${sets.length ? `<table class="stack" style="margin-top:10px"><thead><tr><th>التجميعة</th><th>الحالة</th><th>الأسئلة</th><th>⭐ محتاجة حل</th><th></th></tr></thead>${sets.map(c => `<tr><td>${esc(c.title)}${c.module ? ` <span class="mut">· ${esc(c.module)}</span>` : ''}${c.error ? `<div class="red">${esc(c.error)}</div>` : ''}</td><td>${pill(...(SS[c.status] || [c.status, 'pd']))}</td><td>${c.total} · ${c.subjects} مادة</td><td>${c.star ? `<b class="red">${c.star}</b>` : '✓ 0'}</td><td><div class="row" style="gap:4px;flex-wrap:wrap">${c.total ? `<button class="btn g sm" data-colr="${c.id}">${c.star && boss ? '⭐ حل الناقص' : '👁 اعرض'}</button><button class="btn g sm" data-colpdf="${c.id}">📄 PDF</button>${c.star ? `<a class="btn g sm" href="/api/ac/collections/${c.id}/doubtful.pdf" target="_blank" rel="noopener" title="ابعته للدكاترة يأكدوا الإجابات">⭐ المشكوك فيها</a>` : ''}` : ''}${boss && c.total && !c.star ? `<button class="btn a sm" data-colpub="${c.id}">📢 انشرها في القناة</button>${c.module_id ? `<button class="btn g sm" data-colner="${c.id}">⬆️ نيرديو</button>` : ''}` : ''}${boss && ['error', 'review', 'ready'].includes(c.status) ? `<button class="btn g sm" data-colredo="${c.id}" title="نسّقها من الأول">🔄</button>` : ''}</div></td></tr>`).join('')}</table>` : ''}`;
  $('#colf').onchange = async e => { const fs_ = [...e.target.files]; if (!fs_.length) return; const fd = new FormData(); fs_.forEach((f, i) => fd.append('file' + String(i).padStart(2, '0'), f)); fd.append('batch_id', ACB); if (ACM) fd.append('module_id', ACM); try { await api('POST', '/api/ac/collections', fd); toast(fs_.length > 1 ? `${fs_.length} ملفات بيتجمعوا في تجميعة واحدة… هيوصلك على البوت لما تخلص` : 'التجميعة بتتنسق… هيوصلك على البوت لما تخلص'); } catch (er) { toast(er.message); } acCols(); };
  box.querySelectorAll('[data-colner]').forEach(b => (b.onclick = async () => { b.disabled = true; try { const x = await api('POST', `/api/ac/collections/${b.dataset.colner}/nerdio`); toast(`اترفعت على نيرديو ✓${x.downloadable ? '' : ' (من غير تنزيل)'}`); } catch (e) { toast(e.message); } b.disabled = false; }));
  box.querySelectorAll('[data-colpub]').forEach(b => (b.onclick = async () => { try { await api('POST', `/api/ac/collections/${b.dataset.colpub}/publish`); toast('اتنشرت في القناة ✓'); acCols(); } catch (e) { toast(e.message); } }));
  box.querySelectorAll('[data-colredo]').forEach(b => (b.onclick = async () => { await api('POST', `/api/ac/collections/${b.dataset.colredo}/redo`); toast('بتتنسق من الأول…'); acCols(); }));
  box.querySelectorAll('[data-colr]').forEach(b => (b.onclick = () => colReview(Number(b.dataset.colr))));
  box.querySelectorAll('[data-colpdf]').forEach(b => (b.onclick = async () => { const id = b.dataset.colpdf, f = await api('GET', `/api/ac/collections/${id}/filters`);
    modal('<b>📄 ملف التجميعة</b>', `<p class="mut">سيبها فاضية عشان الملف كله، أو اختار المواد أو المحاضرات أو فترة.</p><h4>المواد</h4><div class="row" style="gap:6px;flex-wrap:wrap">${f.subjects.map(x => `<label style="display:inline-flex;gap:4px;align-items:center;border:1px solid var(--line);border-radius:20px;padding:3px 10px"><input type="checkbox" data-cfs="${esc(x.subject)}" style="width:auto"> ${esc(x.subject)} <span class="mut">(${x.n})</span></label>`).join('')}</div>
      ${f.lectures.length ? `<details style="margin-top:8px"><summary>محاضرات معيّنة</summary><div style="max-height:220px;overflow:auto">${f.lectures.map(l => `<label style="display:flex;gap:6px;align-items:center;margin:3px 0"><input type="checkbox" data-cfl="${l.id}" style="width:auto"> <span dir="ltr">${esc(l.name)}</span> <span class="mut">(${l.n})</span></label>`).join('')}</div></details><details><summary>محاضرات وصلت في فترة</summary><div class="row" style="gap:8px;flex-wrap:wrap"><label>من<input type="date" id="cff"></label><label>لحد<input type="date" id="cft"></label></div></details>` : '<p class="mut">الأسئلة لسه مش متربطة بمحاضرات الدفعة (بتتربط لما المحاضرات تكون موجودة على السيستم).</p>'}
      <div style="margin-top:10px"><button class="btn a" id="cfgo">📄 افتح الـ PDF</button></div>`);
    $('#cfgo').onclick = () => { const pick = sel => [...document.querySelectorAll(sel)].filter(x => x.checked); const q = new URLSearchParams({ subjects: pick('[data-cfs]').map(x => x.dataset.cfs).join(','), lectures: pick('[data-cfl]').map(x => x.dataset.cfl).join(','), from: ($('#cff') || {}).value || '', to: ($('#cft') || {}).value || '' }); window.open(`/api/ac/collections/${id}/pdf?${q}`, '_blank'); }; }));
  if (sets.some(c => ['new', 'working'].includes(c.status))) setTimeout(() => { if ($('#colp')) acCols(); }, 8000);
}
async function colReview(id) {
  const its = await api('GET', `/api/ac/collections/${id}/items`), boss = ['admin', 'supervisor'].includes(ME.role), L8 = 'ABCDEFGH';
  modal(`<b>📚 أسئلة التجميعة</b> <span class="mut">${its.filter(x => x.star).length} ⭐ محتاجين حل</span>`, its.map(x => `<div class="panel" style="${x.star ? 'border-color:var(--warn,#d6a737)' : ''}"><div class="row sp" style="gap:6px"><span class="mut">${esc(x.subject || '')}</span>${x.star ? '<b class="amber">⭐ محتاج حلك</b>' : '<span class="ok">✓</span>'}</div>
    <p dir="ltr" style="text-align:left;font-weight:600;margin:6px 0">${esc(x.q)}</p>
    ${x.options.length ? `<div dir="ltr" style="text-align:left">${x.options.map((o, i) => `<label class="row" style="gap:6px;align-items:flex-start;margin:3px 0"><input type="radio" name="ca${x.id}" value="${L8[i]}" ${x.answer === L8[i] ? 'checked' : ''} ${boss ? '' : 'disabled'} style="width:auto;margin-top:4px"> <span>${L8[i]}. ${esc(o)}</span></label>`).join('')}</div>` : `<label>الإجابة<input data-cat="${x.id}" value="${esc(x.answer || '')}" dir="auto" ${boss ? '' : 'disabled'}></label>`}
    ${x.note ? `<p class="mut" style="margin:6px 0">${esc(x.note)}</p>` : ''}${x.options_added ? '<p class="mut">الاختيارات دي اتضافت (السؤال كان من غير اختيارات)</p>' : ''}
    ${boss ? `<button class="btn ${x.star ? 'a' : 'g'} sm" data-cas="${x.id}">${x.star ? '✅ ده الحل الصح' : '💾 تعديل'}</button>` : ''}</div>`).join('') || empty('مفيش أسئلة'));
  document.querySelectorAll('[data-cas]').forEach(b => (b.onclick = async () => { const id2 = b.dataset.cas, r = document.querySelector(`[name="ca${id2}"]:checked`), t = document.querySelector(`[data-cat="${id2}"]`); try { const x = await api('PATCH', '/api/ac/collection-items/' + id2, { answer: r ? r.value : t ? t.value : '' }); toast(x.star ? `اتحفظ ✓ فاضل ${x.star}` : 'كل الأسئلة اتحلت ✓ تقدر تنشرها'); b.closest('.panel').style.borderColor = ''; b.textContent = '✓ اتحفظ'; acCols(); } catch (e) { toast(e.message); } }));
}
async function acRet() {
  const box = $('#acret'); const r = await api('GET', '/api/ac/retention'), RK = { high: ['خطر', 'bad'], mid: ['محتاجة متابعة', 'warn'], low: ['كويسة', 'ok'], unknown: ['مش متسجلة', 'pd'] };
  const sg = v => v == null ? '—' : `<span class="${v < 0 ? 'red' : v > 0 ? 'ok' : ''}">${v > 0 ? '+' : ''}${v}</span>`;
  box.innerHTML = `<div class="panel"><p class="mut">الحفاظ على الاشتراكات: الأرقام من الاشتراكات المسجلة + التأخير والمشاكل والفيدباك السلبي آخر 30 يوم. الدفعات اللي في خطر بيوصل تنبيهها على البوت.</p>
    <table class="stack"><thead><tr><th>الدفعة</th><th>الحالة</th><th>الاشتراكات</th><th>الأسبوع</th><th>الشهر</th><th>المتوقع</th><th>متأخرة</th><th>مشاكل</th><th>فيدباك سلبي</th><th></th></tr></thead>${r.map(x => `<tr><td>${esc(x.code)}</td><td>${pill(...RK[x.risk])}</td><td>${x.now ?? '—'}</td><td>${sg(x.week)}</td><td>${sg(x.month)}</td><td>${x.expected || '—'}</td><td>${x.late ?? '—'}${x.lectures ? `/${x.lectures}` : ''}</td><td>${x.problems ?? '—'}</td><td>${x.negative ?? '—'}</td><td><button class="btn g sm" data-idea="${x.batch_id}">💡 اقتراحات</button></td></tr>`).join('')}</table></div>`;
  box.querySelectorAll('[data-idea]').forEach(b => (b.onclick = async () => { b.disabled = true; b.textContent = '⏳'; try { const t = await api('POST', `/api/ac/retention/${b.dataset.idea}/ideas`); modal('<b>💡 إزاي نحافظ على الدفعة دي</b>', `<div style="white-space:pre-wrap;line-height:1.9">${esc(t.text)}</div>`); } catch (e) { toast(e.message); } b.disabled = false; b.textContent = '💡 اقتراحات'; }));
}
V.account = async () => {
  ME = await api('GET', '/api/me');
  let fin = '';
  if (ME.role !== 'admin') { const f = await api('GET', '/api/finance/' + ME.id); fin = `<section class="panel"><h3>حسابي المالي (الفترة الحالية)</h3>${finBody(f, false)}</section>`; }
  const rc = ME.role !== 'admin' ? await rankCard() : '';
  $('#main').innerHTML = `<h2>${esc(ME.name)}</h2><p class="note">${esc(ME.email)} · ${ROLE[ME.role]}</p>${rc}${ME.role !== 'admin' ? `<p><a class="btn g sm" href="/api/monthly-report/${ME.id}" target="_blank" rel="noopener" style="text-decoration:none">📄 تقريري الشهري</a></p>` : ''}
  <section class="panel"><h3>بوت تليجرام</h3>${ME.linked ? '<p class="ok">حسابك مربوط بالبوت ✓</p>' : `<p>افتح ${ME.bot ? `البوت <a href="https://t.me/${esc(ME.bot)}" target="_blank" rel="noopener" dir="ltr">@${esc(ME.bot)}</a>` : `بوت ${esc(ME.brand)}`} على تليجرام، ودوس Start، وابعت الكود ده:</p><p style="font-size:22px"><code>${esc(ME.link_code || '')}</code></p>`}</section>
  <section class="panel" id="pushp"><h3>🔔 إشعارات على الموبايل</h3><p class="mut">نفس رسايل البوت بتوصلك كإشعار على الموبايل أو الكمبيوتر، حتى لو تليجرام مقفول.</p><div id="pushb"></div></section>
  ${fin}
  ${ME.role !== 'admin' ? `<form id="ctf" class="panel"><h3>بيانات التواصل</h3><p class="mut">الإدارة هتكلمك عليها لو فيه أي حاجة في التحويل.</p><div class="two"><label>يوزر التليجرام<input name="tg_username" dir="ltr" placeholder="@username" value="${esc(ME.tg_username ? '@' + ME.tg_username : '')}"></label><label>رقم الواتساب<input name="whatsapp" dir="ltr" inputmode="tel" placeholder="01xxxxxxxxx" value="${esc(ME.whatsapp || '')}"></label></div><button class="btn sm">حفظ</button></form>
  <section class="panel" id="trl" hidden><h3>رسايل الحسابات</h3><div id="trc"></div></section>` : ''}
  ${ME.role !== 'admin' ? `<section class="panel"><h3>طرق استلام الفلوس</h3><p class="mut">الإدارة هتحوّلك على الطريقة اللي هتكتبها هنا. تقدر تضيف أكتر من طريقة.</p><div id="pyl"></div>
  <details><summary><b>+ إضافة طريقة تحويل</b></summary><form id="pyf" style="margin-top:10px"><label>الطريقة<select name="kind" id="pyk">${opts(Object.entries(PAYOUT), 'vodafone')}</select></label>
  <label>الاسم (زي ما هو في الحساب)<input name="name" required></label><div id="pyn"><label>الرقم<input name="number" dir="ltr" inputmode="tel"></label></div>
  <div id="pyb" hidden><label>اسم البنك<input name="bank"></label><label>الأيبان (IBAN)<input name="iban" dir="ltr"></label><label>رقم الحساب<input name="account" dir="ltr"></label></div><button class="btn a">حفظ</button></form></details></section>` : ''}
  <form id="pw" class="panel"><h3>تغيير كلمة المرور</h3><div class="two"><label>الحالية<input type="password" name="old" required></label><label>الجديدة (8 حروف على الأقل)<input type="password" name="new" minlength="8" required></label></div><button class="btn sm">تغيير</button></form>`;
  $('#pw').onsubmit = async e => { e.preventDefault(); await api('POST', '/api/me/password', Object.fromEntries(new FormData(e.target))); e.target.reset(); toast('اتغيرت'); };
  if ($('#ctf')) { $('#ctf').onsubmit = async e => { e.preventDefault(); await api('PUT', '/api/me/contact', Object.fromEntries(new FormData(e.target))); toast('اتحفظت ✓'); ME = await api('GET', '/api/me'); };
    const loadTr = () => api('GET', '/api/me/transfers').then(ts => { if (!ts.length) return; $('#trl').hidden = false;
      $('#trc').innerHTML = ts.map(t => `<div style="border-bottom:1px solid var(--line);padding:8px 0"><span class="mut">${fmt(t.created_at)}</span> ${trStatus(t)}${t.note ? `<div>${esc(t.note)}</div>` : ''}${t.has_file ? `<a href="/api/transfers/${t.id}/file" target="_blank" rel="noopener">${esc(t.file_name || 'الإيصال')}</a>` : ''}${t.settlement_id ? `${t.has_file ? ' · ' : ''}<a href="/api/settlements/${t.settlement_id}/pdf" target="_blank" rel="noopener">كشف الحساب PDF</a>` : ''}${t.problem ? `<div class="red">المشكلة اللي بلّغت عنها: ${esc(t.problem)}</div>` : ''}
        ${t.needs_confirm && !t.confirmed_at && !t.problem ? `<div class="row" style="margin-top:6px"><button class="btn a sm" data-trc="${t.id}">استلمت ✓</button><button class="btn g sm" data-trx="${t.id}">فيه مشكلة</button></div>` : ''}</div>`).join('');
      document.querySelectorAll('[data-trc]').forEach(b => (b.onclick = async () => { await api('POST', `/api/me/transfers/${b.dataset.trc}/confirm`); toast('اتسجل إنك استلمت ✓'); loadTr(); }));
      document.querySelectorAll('[data-trx]').forEach(b => (b.onclick = () => { modal('<b>مشكلة في التحويل</b>', '<form id="txf"><textarea name="text" required placeholder="مثلاً: التحويل ماوصلش، أو المبلغ ناقص"></textarea><button class="btn a">إرسال للإدارة</button></form>'); $('#txf').onsubmit = async e => { e.preventDefault(); await api('POST', `/api/me/transfers/${b.dataset.trx}/problem`, { text: new FormData(e.target).get('text') }); dlg.close(); toast('وصلت للإدارة ✓'); loadTr(); }; }));
    });
    loadTr(); }
  if ($('#pyf')) {
    const loadPy = async () => { $('#pyl').innerHTML = payoutHtml(await api('GET', '/api/me/payout'), true); document.querySelectorAll('[data-pdel]').forEach(b => (b.onclick = async () => { await api('DELETE', '/api/me/payout/' + b.dataset.pdel); toast('اتمسحت'); loadPy(); })); };
    const tog = () => { const bank = $('#pyk').value === 'bank'; $('#pyb').hidden = !bank; $('#pyn').hidden = bank; };
    $('#pyk').onchange = tog; tog(); loadPy();
    $('#pyf').onsubmit = async e => { e.preventDefault(); await api('POST', '/api/me/payout', Object.fromEntries(new FormData(e.target))); e.target.reset(); tog(); toast('اتحفظت ✓'); loadPy(); };
  }
  PUSH.render();
};

/* ----- audit log (admin) ----- */
V.audit = async () => {
  const f = cache.audit || {}, qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const r = await api('GET', '/api/audit?' + qs);
  const row = a => `<tr><td class="mut" style="white-space:nowrap">${fmt(a.at)}</td><td><b>${esc(a.name)}</b><div class="mut">${ROLE[a.role] || ''}${a.admin_name ? ` · <span class="red">الأدمن ${esc(a.admin_name)} وهو داخل على حسابه</span>` : ''}</div></td><td>${esc(a.what)}${a.target ? `<div><b>${esc(a.target)}</b></div>` : ''}${a.extra ? `<div class="mut">${esc(a.extra)}</div>` : ''}</td></tr>`;
  $('#main').innerHTML = `<h2>سجل العمليات</h2><p class="note">كل حاجة اتعملت في اللوحة والبوت: مين عمل إيه وإمتى. الأحدث فوق.</p>
  <div class="panel row"><select id="auu" style="width:auto">${opts(r.users.map(x => [x.id, `${x.name} · ${ROLE[x.role]}`]), f.user, 'كل الناس')}</select><input type="date" id="aud" value="${esc(f.day || '')}" style="width:auto"><button class="btn g sm" id="aur">مسح الفلتر</button></div>
  <div class="panel" style="padding:6px 10px">${r.rows.length ? `<table class="stack"><thead><tr><th>الوقت</th><th>مين</th><th>عمل إيه</th></tr></thead><tbody id="aub">${r.rows.map(row).join('')}</tbody></table>` : empty('مفيش عمليات')}${r.more ? '<button class="btn g sm" id="aum" style="margin-top:8px">أقدم</button>' : ''}</div>`;
  const set = () => { cache.audit = { user: $('#auu').value, day: $('#aud').value }; V.audit(); };
  $('#auu').onchange = set; $('#aud').onchange = set; $('#aur').onclick = () => { cache.audit = {}; V.audit(); };
  let more = r.more;
  if ($('#aum')) $('#aum').onclick = async () => { const x = await api('GET', '/api/audit?' + new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), before: more })); $('#aub').insertAdjacentHTML('beforeend', x.rows.map(row).join('')); more = x.more; if (!more) $('#aum').remove(); };
};

/* ----- settings (admin) ----- */
let ST = 'users';
V.settings = async () => {
  const tabs = { users: 'المستخدمين', batches: 'الجامعات والدفعات', general: 'إعدادات عامة' };
  let body = '';
  if (ST === 'users') {
    const us = await api('GET', '/api/users');
    body = `<details class="panel"><summary><b>إضافة مستخدم</b></summary><form id="uf" style="margin-top:10px"><div class="two"><label>الاسم<input name="name" required></label><label>الإيميل<input name="email" type="email" dir="ltr" required></label></div><div class="two"><label>الصلاحية<select name="role" id="ur">${opts(Object.entries(ROLE).filter(([k]) => k !== 'admin' || ME.owner), 'doctor')}</select></label><label>كلمة المرور (8+)<input name="password" minlength="8" required dir="ltr"></label></div><div class="two"><label>الموبايل<input name="phone" dir="ltr"></label><label id="sal">المرتب الشهري<input name="salary" type="number" step="0.01" value="0"></label></div>
    <div id="dcf" class="four"><label>سعر النظري<input type="number" step="0.01" name="price_theory" value="0"></label><label>سعر العملي<input type="number" step="0.01" name="price_practical" value="0"></label><label>سعر المراجعة<input type="number" step="0.01" name="price_revision" value="0"></label>${ME.owner ? '<label>المحاضرات المتفق شرحها في اليوم<input type="number" name="capacity" value="3"></label>' : ''}</div><button class="btn a">إضافة</button></form></details>
    <div class="panel" style="padding:6px 10px"><table class="stack"><thead><tr><th>الاسم</th><th>الدور</th><th>الإيميل</th><th>البوت</th><th></th></tr></thead><tbody>${us.map(u => `<tr${u.active ? '' : ' style="opacity:.5"'}><td><b>${esc(u.name)}</b>${u.role !== 'doctor' && u.role !== 'admin' ? `<div class="mut">مرتب ${money(u.salary)}</div>` : ''}</td><td>${ROLE[u.role]}</td><td dir="ltr">${esc(u.email)}</td><td>${u.linked ? '<span class="ok">مربوط ✓</span>' : `<code>${esc(u.link_code)}</code>`}</td><td>${u.locked ? `<button class="btn r sm" data-unl="${u.id}" title="اتقفل بعد 5 محاولات دخول غلط">🔒 مقفول · افتحه</button> ` : ''}<button class="btn g sm" data-ue="${u.id}">تعديل</button>${u.role !== 'admin' && u.active ? ` <button class="btn g sm" data-imp="${u.id}">ادخل كـ ${esc(u.name.split(' ').slice(0, 2).join(' '))}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
    cache.users = us;
  } else if (ST === 'batches') {
    const [unis, bs, us] = await Promise.all([api('GET', '/api/universities'), api('GET', '/api/batches'), api('GET', '/api/users')]);
    const sups = us.filter(u => u.role === 'supervisor' && u.active).map(u => [u.id, u.name]), cos = us.filter(u => u.role === 'coordinator' && u.active).map(u => [u.id, u.name]);
    cache.sel = { sups, cos };
    body = `<div class="grid2"><details class="panel"><summary><b>إضافة جامعة</b></summary><form id="unf" style="margin-top:10px"><div class="two"><label>الكود<input name="code" required dir="ltr" placeholder="6"></label><label>الاسم<input name="name" required></label></div><button class="btn sm">إضافة</button></form></details>
    <details class="panel"><summary><b>إضافة دفعة</b></summary><form id="bnf" style="margin-top:10px"><div class="two"><label>الجامعة<select name="university_id" required>${opts(unis.map(u => [u.id, u.code + ' · ' + u.name]), '', 'اختار')}</select></label><label>السنة<input name="year" required placeholder="سنة أولى"></label></div><div class="two"><label>رقم السنة في الكود<input name="year_no" required dir="ltr" placeholder="1"></label><label>العدد المتوقع للاشتراكات<input name="expected_subs" type="number" value="0"></label></div><div class="two"><label>المشرف<select name="supervisor_id">${opts(sups, '', '—')}</select></label><label>مسؤول الدفعة<select name="coordinator_id">${opts(cos, '', '—')}</select></label></div><button class="btn sm">إضافة</button></form></details></div>
    <div class="panel" style="padding:6px 10px"><table class="stack"><thead><tr><th>الكود</th><th>الجامعة</th><th>السنة</th><th>المشرف</th><th>المسؤول</th><th class="n">المتوقع</th><th></th></tr></thead><tbody>${bs.map(b => `<tr><td dir="ltr"><b>${esc(b.code)}</b></td><td>${esc(b.uni)}</td><td>${esc(b.year)}</td><td>${esc(b.supervisor || '—')}</td><td>${esc(b.coordinator || '—')}</td><td class="n">${b.expected_subs || '—'}</td><td><button class="btn g sm" data-be="${b.id}">تعديل</button></td></tr>`).join('')}</tbody></table></div>`;
    cache.batches = bs;
  } else {
    const s = await api('GET', '/api/settings'), staff = (await api('GET', '/api/users')).filter(x => x.active && ['coordinator', 'supervisor', 'cs'].includes(x.role));
    const TM = ME.timing || {}, TU = ME.timing_users || {}, hrs = m => (m == null || m === '' ? '' : Math.round(m / 60 * 100) / 100);
    const TR = [['coordinator', 'ماسك الدفعة', 'من ساعة ما السؤال أو المشكلة توصله لحد ما يرجّع الرد لخدمة العملاء (وقت الدكتور مش محسوب)', 'من ساعة ما الدكتور يسلّم الفيديو والأسئلة لحد ما يرفعهم'], ['supervisor', 'المشرف', 'الأسئلة والمشاكل اللي بتروح له، أو لو ماسك الدفعة اتأخر', 'لو ماسك الدفعة اتأخر في الرفع، يرفع هو'], ['cs', 'خدمة العملاء', 'من ساعة ما الرد يرجعلها لحد ما توصّله للطالب', '']];
    const tmRow = (key, v, name, h1, h2, del) => `<tr ${del ? `data-tu="${key}"` : ''}><td><b>${name}</b></td><td><input type="time" data-tm="${key}:start" value="${esc(v.start || '')}"></td><td><input type="time" data-tm="${key}:end" value="${esc(v.end === '24:00' ? '23:59' : v.end || '')}"></td>
      <td><input type="number" step="0.25" min="0.25" data-tm="${key}:q" value="${hrs(v.q)}" style="width:5em"> ساعة${h1 ? `<div class="mut">${h1}</div>` : ''}</td><td>${h2 !== '' ? `<input type="number" step="0.25" min="0.25" data-tm="${key}:file" value="${hrs(v.file)}" style="width:5em"> ساعة${h2 ? `<div class="mut">${h2}</div>` : ''}` : '—'}</td>
      <td>${key === 'supervisor' || del ? `<input type="number" step="0.25" min="0.25" data-tm="${key}:review" value="${hrs(v.review)}" style="width:5em"> ساعة` : '—'}</td>${del ? `<td><button type="button" class="btn g sm" data-tudel="${key}">حذف</button></td>` : '<td></td>'}</tr>`;
    const timingHtml = `<h3>⏱️ مواعيد العمل والمهلات</h3><p class="mut">التأخير بيتحسب جوه مواعيد الشغل بس. يعني سؤال يوصل الساعة 11:30 بالليل والشغل بيخلص 12، الساعة بتقف ونكمل العدّ من بداية الشغل اليوم اللي بعده. المهلات بالساعات (نص ساعة = 0.5).</p>
      <table class="stack"><thead><tr><th>الوظيفة</th><th>الشغل بيبدأ</th><th>الشغل بيخلص</th><th>مهلة الأسئلة والمشاكل</th><th>مهلة رفع الملفات</th><th>مراجعة ملفات المحاضرات</th><th></th></tr></thead><tbody>
      ${TR.map(([k, n, h1, h2]) => tmRow(k, TM[k] || {}, n, h1, h2)).join('')}</tbody></table>
      <h4 style="margin-top:10px">استثناءات لأشخاص</h4><p class="mut">لو حد معين مواعيده أو مهلاته مختلفة عن باقي وظيفته. اكتب بس الخانات اللي مختلفة، والباقي بياخده من وظيفته.</p>
      <table class="stack"><tbody id="tuRows">${Object.entries(TU).map(([uid, v]) => { const p = staff.find(x => String(x.id) === uid); return p ? tmRow(uid, v, esc(p.name), '', '', true) : ''; }).join('') || ''}</tbody></table>
      <div class="row" style="gap:6px;margin-top:6px"><select id="tuAdd">${opts(staff.filter(x => !TU[x.id]).map(x => [x.id, `${x.name} · ${ROLE[x.role]}`]), '', 'اختار الشخص')}</select><button type="button" class="btn g sm" id="tuAddB">+ استثناء</button></div>`;
    const f = (k, l, t = 'number') => `<label>${l}<input name="${k}" type="${t}" value="${esc(s[k])}" ${t === 'number' ? 'step="any"' : ''}></label>`;
    const fl = (k, l, h) => `<label>${l}<input name="${k}" dir="ltr" inputmode="decimal" value="${esc(s[k] === '0' ? '' : s[k] || '')}" placeholder="مقفول"><small class="mut">${h}</small></label>`;
    body = `<form id="gf" class="panel">${timingHtml}<h3 style="margin-top:16px">🎚️ صعوبة التقييم</h3>
    <p class="mut">التقييم بيتحسب على <b>الشهر الحالي من أوله لحد النهارده</b>، والرقم ده هو هو في كل مكان (برة وجوه). كل بند بياخد <b>متوسط</b> اللي حصل فيه لحد دلوقتي، يعني نسبة اللي اتعمل في وقته من كل اللي كان مطلوب، مش مجموع بيكبر ويصغر.</p>
    <p class="mut">• البند اللي مفيهوش أي حاجة تتحسب لسه بياخد <b>60%</b> (مستوى المرتب).<br>• البند اللي فيه حاجات قليلة (أول كام يوم في الشهر مثلًا) بيقرب من 60%، ويبعد عنها بالتدريج كل ما الحاجات تزيد. كده غلطة واحدة في أول الشهر ما توديهوش صفر، وحاجة واحدة صح ما تديهوش 100%.<br>• الصعوبة بتحدد النسبة بتتحول لدرجة إزاي في البنود اللي بتتحسب لوحدها لماسكين الدفعات والمشرفين:</p>
    <div class="row" style="gap:8px;flex-wrap:wrap">${[['very_easy', 'سهل جدًا'], ['easy', 'سهل'], ['medium', 'متوسط'], ['hard', 'صعب'], ['very_hard', 'صعب جدًا']].map(([k, l]) => `<label class="chk"><input type="radio" name="score_level" value="${k}" ${(ME.score_level || 'medium') === k ? 'checked' : ''}> ${l}</label>`).join('')}</div>
    ${(() => { const LV = { very_easy: [85, 65, 45], easy: [90, 75, 60], medium: [95, 85, 70], hard: [98, 90, 80], very_hard: [99, 95, 88] }, nm = { very_easy: 'سهل جدًا', easy: 'سهل', medium: 'متوسط', hard: 'صعب', very_hard: 'صعب جدًا' };
      const sc = ([f, h, z], p) => Math.round(100 * (p >= f ? 1 : p >= h ? 0.5 + 0.5 * (p - h) / (f - h) : p > z ? 0.5 * (p - z) / (h - z) : 0));
      return `<table class="stack" style="margin-top:8px"><thead><tr><th>المستوى</th><th>الدرجة كاملة من</th><th>نص الدرجة عند</th><th>صفر عند</th>${[100, 95, 90, 80, 70].map(p => `<th class="n">لو التزم ${p}%</th>`).join('')}</tr></thead><tbody>${Object.entries(LV).map(([k, v]) => `<tr ${(ME.score_level || 'medium') === k ? 'style="background:var(--soft,#eef3ff)"' : ''}><td><b>${nm[k]}</b></td><td>${v[0]}%</td><td>${v[1]}%</td><td>${v[2]}% أو أقل</td>${[100, 95, 90, 80, 70].map(p => `<td class="n">${sc(v, p)}%</td>`).join('')}</tr>`).join('')}</tbody></table><p class="mut">مثال: في «متوسط»، ماسك دفعة رد على 90% من الأسئلة في وقتها بياخد 75% من بند الردود. لو البند 15 نقطة يبقى 11.25 نقطة.</p>`; })()}
    <h3 style="margin-top:16px">⚙️ عام</h3><div class="two">${f('brand', 'الاسم', 'text')}${f('deadline_hours', 'مهلة الدكتور في تسليم المحاضرة (ساعات)')}${f('exam_alert_days', 'تنبيه الامتحان قبلها بـ (أيام)')}${f('report_time', 'ميعاد التقرير اليومي', 'time')}${f('backup_time', 'ميعاد الباك أب', 'time')}</div>
    <h3 style="margin-top:16px">💰 بونص التقييم لمسؤولين الدفعات</h3><p class="mut">بيتحسب لوحده أول كل شهر على الشهر اللي فات: عند الأساسي بياخد مرتبه، وكل خطوة زيادة بياخد المبلغ ده، وتحت الأساسي كل خطوة أو جزء منها بيتخصم نفس المبلغ.</p>
    <div class="four"><label>على المشرفين كمان؟<select name="pb_sup">${opts([['0', 'لأ، ماسكين الدفعات بس'], ['1', 'أيوه']], ME.pb && ME.pb.sup ? '1' : '0')}</select></label><label>شغال؟<select name="pb_on">${opts([['1', 'أيوه'], ['0', 'لأ']], ME.pb && ME.pb.on ? '1' : '0')}</select></label><label>الأساسي عند (%)<input type="number" name="pb_base" min="0" max="100" value="${ME.pb ? ME.pb.base : 60}"></label><label>كل كام %<input type="number" name="pb_step" min="1" max="100" value="${ME.pb ? ME.pb.step : 10}"></label><label>المبلغ لكل خطوة<input type="number" name="pb_amount" min="0" value="${ME.pb ? ME.pb.amount : 1000}"></label></div>
    <h3 style="margin-top:16px">🏆 الترتيب اللي بيظهر للفريق</h3><p class="mut">بتأخّر المركز اللي كل واحد بيشوفه، وتزوّد عدد وهمي على العدد الحقيقي، عشان المنافسة. مثلًا 12 حقيقي + 30 وهمي = «من 42»، ولما حد جديد يدخل تبقى «من 43»، فما تبانش ثابتة. الترتيب الحقيقي بيفضل ظاهر عندك في صفحة «الترتيب» بس، والتقييم والنسب والبونص مش بيتأثروا.</p>
    ${[['doctor', 'الدكاترة'], ['supervisor', 'المشرفين'], ['coordinator', 'مسؤولين الدفعات']].map(([r, l]) => { const v = (() => { try { return JSON.parse(s.rank_shift || '{}')[r] || {}; } catch { return {}; } })(); return `<div class="two"><label>${l}: أخّرهم كام مركز؟<input type="number" min="0" max="500" data-rs="${r}" data-f="shift" value="${esc(v.shift ?? 0)}"></label><label>${l}: زوّد على العدد الحقيقي كام (وهمي)؟<input type="number" min="0" max="5000" data-rs="${r}" data-f="extra" value="${esc(v.extra ?? 0)}"></label></div>`; }).join('')}
    <h3 style="margin-top:16px">📋 مهام اليوم والأسئلة</h3><div class="two"><label>آخر معاد لمهام اليوم (قبله متتحسبش متأخرة)<input type="time" name="checklist_deadline" value="${esc(s.checklist_deadline || '22:00')}"></label><label>المشكلة/السؤال يتحسب متأخر بعد كام ساعة (لو مالوش مهلة)<input type="number" name="issue_sla_hours" min="1" max="168" value="${esc(s.issue_sla_hours ?? 24)}"></label></div><div class="two"><label>تذكير خدمة العملاء بالرد الجاهز بعد (ساعات)<input type="number" name="cs_remind_hours" min="1" max="48" value="${esc(s.cs_remind_hours ?? 3)}"></label><label>الرد يتقفل لوحده بعد (ساعات)<input type="number" name="cs_autoclose_hours" min="2" max="168" value="${esc(s.cs_autoclose_hours ?? 24)}"></label></div>
    <h3 style="margin-top:16px">📅 الميتنجات</h3><div class="two"><label>بعد البداية بكام دقيقة يتحسب متأخر؟<input type="number" name="meet_grace_minutes" min="0" max="60" value="${esc(s.meet_grace_minutes ?? 5)}"></label><label>تذكير يوم الميتنج الساعة كام؟<input type="time" name="meet_morning_time" value="${esc(s.meet_morning_time || '09:00')}"></label></div>
    <h3 style="margin-top:16px">🤲 رسايل دينية</h3><label>تظهر كل كام دقيقة لكل الفريق؟ (0 = مقفولة)<input type="number" name="dhikr_minutes" min="0" max="600" value="${ME.dhikr ?? 30}"></label>
    <h3 style="margin-top:16px">أوزان التقييم</h3><p class="mut">كل دور مجموعه لازم يبقى 100. خلي "الالتزام بالميتينج" 0 لو مش عايز تحسبه.</p>
    ${Object.entries(s.weights || {}).map(([role, w]) => `<div class="panel" style="padding:8px 12px"><b>${ROLE[role]}</b> <span class="mut" data-wsum="${role}"></span><div class="four">${Object.entries(w).map(([k, v]) => `<label>${esc((s.weight_labels || {})[k] || k)}<input type="number" min="0" max="100" step="1" data-w="${role}:${k}" value="${v}"></label>`).join('')}</div></div>`).join('')}
    <h3 style="margin-top:16px">الخصومات التلقائية على الدكاترة</h3><p class="mut">كل شريحة: "لو عدّى كذا ساعة" ← "يتخصم كذا % من سعر المحاضرة". الساعات بتتحسب من وقت ما المحاضرة أو السؤال وصل للدكتور، وبيتطبق أعلى شريحة وصلها بس. الخصم بيتسجل تلقائي في حساب الدكتور ويوصله على البوت، وتقدر تلغيه من صفحة العقوبات. المحاضرات اللي ليها عذر مش بتتخصم. (السؤال من غير محاضرة بيتحسب من سعر النظري بتاع الدكتور)</p>
    ${Object.entries(s.auto_pen_kinds || {}).map(([k, lbl]) => `<div class="panel" style="padding:8px 12px" data-apk="${k}"><div class="row sp"><b>${esc(lbl)}</b><button type="button" class="btn g sm" data-apadd="${k}">+ شريحة</button></div><div data-aprows="${k}">${((s.auto_pen || {})[k] || []).map(x => apRow(x)).join('') || '<p class="mut" data-apnone>مفيش خصم</p>'}</div></div>`).join('')}
    <details style="margin-top:16px"><summary><b>⚙️ متقدم: مواعيد التنبيهات</b> <span class="mut">(سيبها زي ما هي لو مش متأكد)</span></summary><p class="mut">اكتب الأوقات اللي عايز التنبيه يتبعت فيها، أرقام بينها فاصلة (زي <span dir="ltr">6, 3, 1</span>). سيبها فاضية عشان توقف التنبيه ده.</p>
    <div class="two">${fl('doctor_q_every_minutes', '🔔 تذكير الدكتور بالأسئلة المستنية كل (دقيقة)', 'رسالة واحدة فيها كل أسئلته المستنية، بتتكرر لحد ما يرد. فاضي = متوقف. الافتراضي 60')}${fl('doctor_q_escalate_hours', 'سؤال عدّى عليه (ساعات) يروح للمشرف', 'مرة واحدة لكل سؤال. الافتراضي 3')}</div>
    <div class="two">${fl('remind_before_hours', 'تذكير الدكتور قبل الديدلاين بـ (ساعات)', 'للدكتور. بعد الديدلاين: إنذار مرة كل يوم تأخير للدكتور والمسؤول والمشرف وليك')}${fl('upload_alert_minutes', 'ملفات اتعتمدت ومااترفعتش، بعد (دقايق)', 'للمسؤول، وبعد مهلة الرفع للمشرف كمان')}${fl('send_alert_minutes', 'سؤال مااتبعتش للدكتور، بعد (دقايق)', 'للمسؤول، وبعد مهلته للمشرف كمان')}${fl('return_alert_minutes', 'رد الدكتور مارجعش لخدمة العملاء، بعد (دقايق)', 'للمسؤول، وبعد مهلته للمشرف كمان')}${fl('deliver_alert_minutes', 'الرد ماوصلش للطالب، بعد (دقايق)', 'لخدمة العملاء، وبعد مهلتها ليك')}${fl('doctor_reply_alert_hours', 'الدكتور مارد على سؤال، بعد (ساعات)', 'للدكتور ولمسؤول الدفعة (لو السؤال مالوش مهلة)')}${fl('due_alert_minutes', 'قبل مهلة السؤال/المشكلة بـ (دقايق)', 'للي السؤال واقف عنده. ولو المهلة عدّت: للكل')}${f('sup_grace_minutes', 'مهلة المشرف بعد تأخير المسؤول (دقايق) — بعدها التأخير على الاتنين')}</div>
    </details><button class="btn a">حفظ</button></form><div class="panel"><h3>💾 النسخة الاحتياطية</h3><p class="mut">بتتعمل تلقائي كل يوم، وبتتضغط وتتبعت على تليجرام لمالك المنصة (أو قناة الباك أب لو متظبطة). كده لو السيرفر وقع، آخر نسخة معاك برة.</p><p id="bkst" class="mut"></p><div class="row" style="gap:6px"><button class="btn g" id="bk">اعمل باك أب دلوقتي</button><button class="btn g sm" id="wkn">📆 ابعتلي ملخص الأسبوع دلوقتي</button></div></div>${ME.owner ? '<div class="panel" id="fip"><h3>🎨 شكل الملفات اللي بتوصل للطلبة</h3><div id="fib" class="mut">بيحمّل…</div></div>' : ''}${ME.role === 'admin' ? '<div class="panel" id="hcp"><div class="row sp" style="flex-wrap:wrap;gap:6px"><h3 style="margin:0">🩺 فحص النظام</h3><button class="btn g sm" id="hcgo">افحص وصلّح دلوقتي</button></div><div id="hcb" class="mut" style="margin-top:6px">بيحمّل…</div></div>' : ''}${ME.owner ? '<div class="panel" id="wkp"><h3>🧩 طريقة الشغل</h3><div id="wkb" class="mut">بيحمّل…</div></div>' : ''}${ME.owner ? '<div class="panel" id="aip"><h3>🔑 مفتاح الـ AI للأكاديمية دي</h3><div id="aib" class="mut">بيحمّل…</div></div>' : ''}${ME.owner ? `<div class="panel" id="mcpp"><h3>🔌 ربط Claude باللوحة (MCP)</h3><p class="mut">مفتاح يخلّي Claude يقرا اللوحة ويشتغل عليها بصلاحياتك، في كل أكاديمياتك. كل حاجة يعملها بتتسجل في سجل النشاط. المفتاح زي كلمة السر: متبعتوش لحد.</p><div id="mcpl" class="mut">بيحمّل…</div>
  <form id="mcpf" class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end;margin-top:10px"><label style="flex:1;min-width:160px">اسم المفتاح<input name="name" value="Claude" maxlength="60"></label><label>الصلاحية<select name="mode"><option value="read">قراءة بس</option><option value="write">قراءة وتنفيذ</option></select></label><button class="btn a">➕ اعمل مفتاح</button></form></div>` : ''}<form id="rst" class="panel" style="border-color:var(--red)"><h3 class="red">مسح بيانات</h3><p>اختار اللي عايز تمسحه بس. <b>الفريق والدكاترة وحساباتهم وأكواد البوت والإعدادات عمرها ما بتتمسح</b>، فمش هتحتاج تضيف حد أو تبعتله تاني. وبيتعمل باك أب تلقائي قبل المسح.</p><div id="rstp" class="mut">بيحمّل…</div><div class="row" style="gap:8px;margin:6px 0"><button type="button" class="btn g sm" id="rsall">اختار الكل</button><button type="button" class="btn g sm" id="rsnone">شيل الاختيار</button></div><label>اكتب <b>امسح</b> للتأكيد<input name="confirm" autocomplete="off"></label><button class="btn r">مسح اللي اخترته</button></form>`;
  }
  $('#main').innerHTML = `<h2>الإعدادات</h2><div class="tabs">${Object.entries(tabs).map(([k, v]) => `<button data-st="${k}" class="${k === ST ? 'on' : ''}">${v}</button>`).join('')}</div>${body}`;
  document.querySelectorAll('[data-st]').forEach(b => (b.onclick = () => { ST = b.dataset.st; V.settings(); }));
  if ($('#uf')) { const tog = () => { const d = $('#ur').value === 'doctor'; $('#dcf').hidden = !d; $('#sal').hidden = d || $('#ur').value === 'admin'; }; $('#ur').onchange = tog; tog();
    $('#uf').onsubmit = async e => { e.preventDefault(); const r = await api('POST', '/api/users', Object.fromEntries(new FormData(e.target))); toast('اتضاف · كود البوت ' + r.link_code); V.settings(); }; }
  document.querySelectorAll('[data-imp]').forEach(b => (b.onclick = async () => { await api('POST', '/api/impersonate/' + b.dataset.imp); location.hash = ''; await boot(); }));
  document.querySelectorAll('[data-unl]').forEach(b => (b.onclick = async () => { await api('PATCH', '/api/users/' + b.dataset.unl, { unlock: 1 }); toast('الحساب اتفتح ✓'); V.settings(); }));
  document.querySelectorAll('[data-ue]').forEach(b => (b.onclick = () => {
    const u = cache.users.find(x => x.id === Number(b.dataset.ue));
    modal(`<b>${esc(u.name)}</b>`, `<form id="ef"><div class="two"><label>الاسم<input name="name" value="${esc(u.name)}"></label><label>الإيميل<input name="email" dir="ltr" value="${esc(u.email)}"></label></div><div class="two"><label>الموبايل<input name="phone" dir="ltr" value="${esc(u.phone || '')}"></label>${u.role !== 'doctor' ? `<label>المرتب<input name="salary" type="number" step="0.01" value="${u.salary}"></label>` : ''}</div><label>كلمة مرور جديدة (سيبها فاضية لو مش عايز تغيّر)<input name="password" dir="ltr" minlength="8"></label>${u.id === ME.id ? '' : `<label class="chk"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> الحساب شغال</label>`}<label class="chk"><input type="checkbox" name="new_code"> كود ربط جديد (بيفك ربط البوت الحالي)</label>${u.role !== 'admin' ? `<p><a href="/api/monthly-report/${u.id}" target="_blank" rel="noopener">📄 التقرير الشهري (الشهر اللي فات)</a></p>` : ''}<div class="row sp"><button class="btn">حفظ</button>${u.role === 'admin' || u.id === ME.id ? '<span class="mut">حساب المدير بيتوقف بس، مش بيتمسح</span>' : '<button type="button" class="btn r sm" id="udel">مسح المستخدم</button>'}</div></form>`);
    if ($('#udel')) $('#udel').onclick = async () => { if (!$('#udel').dataset.sure) { $('#udel').dataset.sure = 1; $('#udel').textContent = 'متأكد؟ دوس تاني'; return; } await api('DELETE', '/api/users/' + u.id); dlg.close(); toast('اتمسح'); V.settings(); };
    $('#ef').onsubmit = async e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); if (e.target.active) f.active = f.active ? 1 : 0; else delete f.active; f.new_code = !!f.new_code; if (!f.password) delete f.password; await api('PATCH', '/api/users/' + u.id, f); dlg.close(); toast('اتحفظ'); V.settings(); };
  }));
  if ($('#unf')) $('#unf').onsubmit = async e => { e.preventDefault(); await api('POST', '/api/universities', Object.fromEntries(new FormData(e.target))); toast('اتضافت'); V.settings(); };
  if ($('#bnf')) $('#bnf').onsubmit = async e => { e.preventDefault(); await api('POST', '/api/batches', Object.fromEntries(new FormData(e.target))); toast('اتضافت'); V.settings(); };
  document.querySelectorAll('[data-be]').forEach(b => (b.onclick = () => {
    const bt = cache.batches.find(x => x.id === Number(b.dataset.be)), { sups, cos } = cache.sel;
    modal(`<b dir="ltr">${esc(bt.code)}</b>`, `<form id="ef"><div class="two"><label>الكود<input name="code" dir="ltr" value="${esc(bt.code)}"></label><label>السنة<input name="year" value="${esc(bt.year)}"></label></div><div class="two"><label>المشرف<select name="supervisor_id">${opts(sups, bt.supervisor_id, '—')}</select></label><label>مسؤول الدفعة<select name="coordinator_id">${opts(cos, bt.coordinator_id, '—')}</select></label></div><label>العدد المتوقع للاشتراكات<input name="expected_subs" type="number" value="${bt.expected_subs}"></label><label class="chk"><input type="checkbox" name="active" checked> الدفعة شغالة</label><button class="btn">حفظ</button></form>`);
    $('#ef').onsubmit = async e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); if (e.target.active) f.active = f.active ? 1 : 0; else delete f.active; await api('PATCH', '/api/batches/' + bt.id, f); dlg.close(); toast('اتحفظ'); V.settings(); };
  }));
  const wsum = () => document.querySelectorAll('[data-wsum]').forEach(el => { const t = [...document.querySelectorAll(`[data-w^="${el.dataset.wsum}:"]`)].reduce((a, i) => a + Number(i.value || 0), 0); el.textContent = `المجموع ${t}${t === 100 ? ' ✓' : ' — لازم 100'}`; el.className = t === 100 ? 'ok' : 'red'; });
  document.querySelectorAll('[data-w]').forEach(i => (i.oninput = wsum)); wsum();
  const apBind = () => document.querySelectorAll('[data-aprm]').forEach(b => (b.onclick = () => b.closest('[data-aprow]').remove()));
  document.querySelectorAll('[data-apadd]').forEach(b => (b.onclick = () => { const box = $(`[data-aprows="${b.dataset.apadd}"]`); box.querySelector('[data-apnone]')?.remove(); box.insertAdjacentHTML('beforeend', apRow()); apBind(); })); apBind();
  if ($('#tuAddB')) $('#tuAddB').onclick = () => { const id = $('#tuAdd').value; if (!id) return; const p = $('#tuAdd').selectedOptions[0].textContent; $('#tuRows').insertAdjacentHTML('beforeend', `<tr data-tu="${id}"><td><b>${esc(p)}</b></td>${['start', 'end'].map(fl => `<td><input type="time" data-tm="${id}:${fl}"></td>`).join('')}${['q', 'file', 'review'].map(fl => `<td><input type="number" step="0.25" min="0.25" data-tm="${id}:${fl}" style="width:5em"> ساعة</td>`).join('')}<td><button type="button" class="btn g sm" data-tudel="${id}">حذف</button></td></tr>`); $('#tuAdd').selectedOptions[0].remove(); bindTu(); };
  const bindTu = () => document.querySelectorAll('[data-tudel]').forEach(b => (b.onclick = () => b.closest('tr').remove())); bindTu();
  if ($('#gf')) $('#gf').onsubmit = async e => { e.preventDefault(); const body = Object.fromEntries(new FormData(e.target)), w = {};
    document.querySelectorAll('[data-w]').forEach(i => { const [r, k] = i.dataset.w.split(':'); (w[r] ||= {})[k] = Number(i.value || 0); }); if (Object.keys(w).length) body.weights = w;
    const ap = {}; document.querySelectorAll('[data-apk]').forEach(g => (ap[g.dataset.apk] = [...g.querySelectorAll('[data-aprow]')].filter(r => r.querySelector('[data-aph]').value !== '' || r.querySelector('[data-app]').value !== '').map(r => ({ h: Number(r.querySelector('[data-aph]').value), p: Number(r.querySelector('[data-app]').value) })))); if (Object.keys(ap).length) body.auto_pen = ap;
    const rs = {}; document.querySelectorAll('[data-rs]').forEach(i => ((rs[i.dataset.rs] ||= {})[i.dataset.f] = Number(i.value || 0))); if (Object.keys(rs).length) body.rank_shift = rs;
    const tm = {}, tu = {}; document.querySelectorAll('[data-tm]').forEach(i => { const [k, fld] = i.dataset.tm.split(':'), v = i.value.trim(); if (v === '') return; const val = ['start', 'end'].includes(fld) ? (v === '23:59' ? '24:00' : v) : Math.round(Number(v) * 60); ((/^\d+$/.test(k) ? tu : tm)[k] ||= {})[fld] = val; });
    document.querySelectorAll('#tuRows [data-tu]').forEach(r => { tu[r.dataset.tu] ||= {}; }); body.timing = tm; body.timing_users = tu;
    for (const k of Object.keys(body)) if (k.includes(':')) delete body[k];
    await api('PUT', '/api/settings', body); toast('اتحفظ'); ME = await api('GET', '/api/me'); };
  if ($('#rst')) {
    api('GET', '/api/reset').then(ps => { $('#rstp').innerHTML = ps.map(x => `<label class="chk" style="display:block;margin:6px 0"><input type="checkbox" name="parts" value="${x.key}" data-needs="${x.needs.join(',')}"> <b>${esc(x.label)}</b> <span class="mut">(${x.count})</span>${x.note ? `<br><small class="mut" style="margin-right:24px">${esc(x.note)}</small>` : ''}</label>`).join('');
      document.querySelectorAll('[name=parts]').forEach(c => (c.onchange = () => { if (c.checked && c.dataset.needs) c.dataset.needs.split(',').forEach(n => { const d = $(`[name=parts][value="${n}"]`); if (d) d.checked = true; }); })); });
    $('#rsall').onclick = () => document.querySelectorAll('[name=parts]').forEach(c => (c.checked = true));
    $('#rsnone').onclick = () => document.querySelectorAll('[name=parts]').forEach(c => (c.checked = false));
    $('#rst').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target), parts = f.getAll('parts'); if (!parts.length) return toast('اختار حاجة الأول');
      if (!confirm('متأكد؟ اللي اخترته هيتمسح نهائي (فيه باك أب اتعمل قبلها).')) return;
      const r = await api('POST', '/api/reset', { confirm: f.get('confirm'), parts }); toast('اتمسح: ' + r.wiped.join('، ')); V.settings(); };
  }
  const bkTxt = o => !o ? 'لسه ماتبعتتش نسخة برة السيرفر.' : o.err ? `⚠️ آخر مرة (${fmt(o.at)}): ${o.err}. اربط حسابك بالبوت من «حسابي» عشان توصلك النسخة.` : `آخر نسخة برة السيرفر: ${fmt(o.at)} · وصلت ${o.ok} من ${o.to} · ${(o.size / 1048576).toFixed(1)} ميجا مضغوطة`;
  if ($('#bkst')) api('GET', '/api/backup/status').then(r => { $('#bkst').textContent = bkTxt(r.offsite); }).catch(() => {});
  if ($('#bk')) $('#bk').onclick = async () => { const r = await api('POST', '/api/backup'); toast(r.ok ? 'الباك أب اتعمل ✓' : 'حصلت مشكلة'); if ($('#bkst')) $('#bkst').textContent = bkTxt(r.offsite); };
  const fiLoad = async () => { const bx = $('#fib'); if (!bx) return; const c = await api('GET', '/api/file-identity'); const SN = { serene: '🔵 أزرق هادي (الأساسي)', paper: '📜 ورق', sage: '🌿 زيتوني', breeze: '🌿 نسمة', sunny: '☀️ مشمس', calm: 'هادي وراقي', minimal: 'بسيط وأنيق', playful: 'مبهج وفاني', classic: 'الكحلي الكلاسيك' };
    bx.innerHTML = `<p class="mut" style="margin-top:0">ده اللي بيظهر في الملخصات والأسئلة والتجميعات والجداول. الاسم هنا هو اللي الطلبة بيشوفوه بس. الموظفين بيشوفوا «${esc(c.internal || '')}» زي ما هو.</p>
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end"><label style="flex:1;min-width:200px">اسم الأكاديمية في الملفات<input id="fibr" value="${esc(c.brand)}" placeholder="الاسم الحقيقي اللي يظهر للطلبة"></label><label style="flex:1;min-width:200px">التواصل (يوزر التليجرام، ورقم لو حابب)<input id="fico" value="${esc(c.contact)}" placeholder="@username" dir="ltr"></label><label>الشكل<select id="fist">${c.styles.map(x => `<option value="${x}" ${x === c.style ? 'selected' : ''}>${SN[x] || x}</option>`).join('')}</select></label></div>
      <div class="row" style="gap:10px;flex-wrap:wrap;align-items:center;margin-top:10px">${c.logo ? `<img src="/api/file-identity/logo?t=${Date.now()}" alt="" style="height:54px;width:auto;border-radius:10px;border:1px solid var(--line);background:#fff;padding:4px">` : '<span class="mut">مفيش لوجو لسه</span>'}<label class="btn g sm" style="cursor:pointer">🖼 ${c.logo ? 'غيّر اللوجو' : 'ارفع اللوجو'}<input type="file" id="filo" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden></label>${c.logo ? '<button class="btn g sm" id="fild">شيل اللوجو</button>' : ''}</div>
      <div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap"><button class="btn a sm" id="fisv">حفظ</button><a class="btn g sm" href="/api/file-identity/preview" target="_blank" rel="noopener">👁 معاينة ملف</a></div>`;
    $('#fisv').onclick = async () => { try { await api('PUT', '/api/file-identity', { brand: $('#fibr').value, contact: $('#fico').value, style: $('#fist').value }); toast('اتحفظ ✓ كل الملفات الجاية هتطلع بالشكل ده'); } catch (e) { toast(e.message); } };
    $('#filo').onchange = async e => { const f = e.target.files[0]; if (!f) return; const fd = new FormData(); fd.append('logo', f); try { await api('POST', '/api/file-identity/logo', fd); toast('اللوجو اتحفظ ✓'); fiLoad(); } catch (er) { toast(er.message); } };
    if ($('#fild')) $('#fild').onclick = async () => { await api('DELETE', '/api/file-identity/logo'); fiLoad(); };
  };
  fiLoad();
  const wkLoad = async () => { const bx = $('#wkb'); if (!bx) return; const c = await api('GET', '/api/settings'), on = (k, d) => (c[k] ?? d) === '1';
    const tg = (k, d, label, hint) => `<label class="row" style="gap:8px;align-items:flex-start;margin:6px 0"><input type="checkbox" data-wk="${k}" ${on(k, d) ? 'checked' : ''} style="width:auto;margin-top:4px"><span><b>${label}</b><br><span class="mut">${hint}</span></span></label>`;
    bx.innerHTML = `${tg('guide_on', '1', '📘 دليل المحاضرة', 'كل محاضرة جديدة بيتعملها ملف: السلايدات على الشمال وشرحها قصادها والأسئلة في الآخر. الدكتور بياخد النسخة النضيفة، والطلبة بياخدوا نسخة المنصة.')}
      ${tg('q_required', '0', '📝 الدكتور يبعت ملف أسئلة', 'مقفول: الدكتور بيبعت الفيديو بس، والأسئلة بتيجي من دليل المحاضرة. لو فتحته، تقييم الأسئلة يرجع في تقييم الدكتور.')}
      ${tg('coord_scores', '0', '📊 تقييم متابعين الدفعات', 'مقفول: مفيش تقييم ولا ترتيب لمتابعين الدفعات، وشغلهم الأساسي فاضل زي ما هو.')}
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end;margin-top:6px"><label>سعر الدولار بالجنيه (للتكلفة المتوقعة)<input id="wkusd" type="number" step="0.1" value="${esc(c.usd_egp || '55')}" style="width:120px"></label><label>الملف الكبير من كام سلايد؟ (محتاج موافقتك)<input id="wkbig" type="number" value="${esc(c.guide_big || '70')}" style="width:120px"></label><button class="btn g sm" id="wksv">حفظ</button></div>`;
    bx.querySelectorAll('[data-wk]').forEach(x => (x.onchange = async () => { try { await api('PUT', '/api/settings', { [x.dataset.wk]: x.checked ? '1' : '0' }); toast('اتحفظ ✓'); } catch (e) { toast(e.message); x.checked = !x.checked; } }));
    $('#wksv').onclick = async () => { try { await api('PUT', '/api/settings', { usd_egp: $('#wkusd').value, guide_big: $('#wkbig').value }); toast('اتحفظ ✓'); } catch (e) { toast(e.message); } }; };
  wkLoad();
  const hcShow = r => { const bx = $('#hcb'); if (!bx) return; if (!r) { bx.textContent = 'لسه مفيش فحص. الفحص بيشتغل لوحده كل يوم الصبح.'; return; }
    bx.innerHTML = `<div class="mut">آخر فحص: ${esc(new Date(r.at).toLocaleString('ar-EG'))}</div>${r.fixed.length ? `<p><b>✅ اتصلّح لوحده (${r.fixed.length})</b><br>${r.fixed.map(esc).join('<br>')}</p>` : ''}${r.problems.length ? `<p><b>⚠️ محتاج منك (${r.problems.length})</b><br>${r.problems.map(esc).join('<br>')}</p>` : '<p>✓ كله تمام</p>'}${r.ok.length ? `<div class="mut">${r.ok.map(esc).join(' · ')}</div>` : ''}`; };
  if ($('#hcb')) { api('GET', '/api/health').then(x => hcShow(x.last)).catch(() => null); $('#hcgo').onclick = async () => { $('#hcgo').disabled = true; $('#hcb').textContent = 'بيفحص…'; try { hcShow(await api('POST', '/api/health/check')); } catch (e) { toast(e.message); } $('#hcgo').disabled = false; }; }
  const aiLoad = async () => { const bx = $('#aib'); if (!bx) return; let c; try { c = await api('GET', '/api/ai/config'); } catch (e) { bx.textContent = e.message; return; }
    const W = { clean: 'ملف مستني التنضيف', qreview: 'ملف أسئلة مستني المراجعة', upload: 'محاضرة مستنية الرفع', coll: 'تجميعة مستنية', nerdio: 'محاضرة مستنية نيرديو' }, wt = (c.waiting || []).reduce((a, x) => a + x.n, 0);
    bx.innerHTML = `${c.blocked ? `<div class="panel" style="border-color:var(--bad,#d44);margin:0 0 10px"><b class="red">⛔ الشغل واقف: ${esc(c.blocked.kind === 'budget' ? 'وصلنا الحد الشهري' : c.blocked.kind === 'key' ? 'المفتاح اترفض' : 'رصيد المفتاح خلص')}</b><div class="mut">${esc(c.blocked.msg || '')}</div>${wt ? `<div style="margin-top:6px">${c.waiting.map(x => `• ${x.n} ${esc(W[x.kind] || x.kind)}`).join('<br>')}</div>` : ''}<div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap"><button class="btn a sm" id="airetry">🔄 جرّب تاني</button><button class="btn g sm" id="aiman">🛠 كمّل اللي مستني يدوي</button></div></div>` : ''}
      <p class="mut" style="margin-top:0">كل أكاديمية ليها مفتاحها ورصيدها لوحدها. ولو الرصيد خلص أو وصلنا الحد، كل الشغل اللي محتاجه بيقف (مفيش ملف بيعدّي ناقص)، وبيوصلك تنبيه كل ساعتين لحد ما تحل المشكلة.</p>
      <p>الحالي: ${c.provider ? `${pill(c.provider === 'openai' ? 'ChatGPT' : 'Claude', 'ok')} موديل <b dir="ltr">${esc(c.model || '')}</b>${c.source === 'server' ? ' <span class="mut">(مفتاح السيرفر العام)</span>' : c.key4 ? ` <span class="mut">(المفتاح بينتهي بـ …${esc(c.key4)})</span>` : ''}` : pill('مفيش مفتاح', 'warn')}</p>
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end"><label style="flex:2;min-width:240px">المفتاح (ChatGPT أو Claude)<input id="aik" type="password" autocomplete="off" placeholder="${c.key_set ? 'محفوظ. اكتب مفتاح جديد عشان تغيّره' : 'sk-…'}" dir="ltr"></label>
      <label style="flex:1;min-width:150px">اسم الموديل<input id="aim" value="${esc(c.source === 'academy' || c.model ? c.model || '' : '')}" placeholder="زي gpt-5" dir="ltr"></label>
      <label style="flex:1;min-width:120px">الحد في الشهر ($)<input id="aibud" type="number" min="0" step="1" value="${c.budget || ''}" placeholder="من غير حد"></label></div>
      <details style="margin-top:6px"><summary class="mut">سعر الموديل (عشان حساب التكلفة)</summary><div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end"><label>$ لكل مليون توكن داخل<input id="aipi" type="number" min="0" step="0.01" value="${c.price_in}"></label><label>$ لكل مليون توكن خارج<input id="aipo" type="number" min="0" step="0.01" value="${c.price_out}"></label></div><p class="mut">بتلاقيه في صفحة الأسعار عند OpenAI أو Anthropic. التكلفة اللي تحت تقديرية، والفاتورة الحقيقية عندهم.</p></details>
      <div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap"><button class="btn a sm" id="aisv">حفظ</button><button class="btn g sm" id="aits">🧪 جرّب المفتاح</button>${c.key_set ? '<button class="btn g sm" id="aidel">شيل مفتاح الأكاديمية</button>' : ''}</div>
      <h4 style="margin:14px 0 6px">💵 الصرف الشهر ده</h4><p><b>${c.usage.month.cost}$</b>${c.budget ? ` من ${c.budget}$` : ''} · ${c.usage.month.calls} طلب · ${Math.round((c.usage.month.tin + c.usage.month.tout) / 1000)} ألف توكن</p>
      ${c.usage.days.length ? `<details><summary class="mut">يوم بيوم</summary><table class="stack"><thead><tr><th>اليوم</th><th>الطلبات</th><th>التكلفة</th></tr></thead>${c.usage.days.map(d => `<tr><td>${esc(d.day)}</td><td>${d.calls}</td><td>${d.cost}$</td></tr>`).join('')}</table></details>` : ''}`;
    const sv = async b => { try { await api('PUT', '/api/ai/config', b); toast('اتحفظ ✓'); aiLoad(); } catch (e) { toast(e.message); } };
    $('#aisv').onclick = () => { const b = { model: $('#aim').value, budget: $('#aibud').value || 0, price_in: $('#aipi').value, price_out: $('#aipo').value }; if ($('#aik').value.trim()) b.key = $('#aik').value.trim(); sv(b); };
    if ($('#aidel')) $('#aidel').onclick = () => sv({ key: '' });
    $('#aits').onclick = async () => { const b = $('#aits'); b.disabled = true; b.textContent = '⏳'; try { const r = await api('POST', '/api/ai/test'); toast(r.ok ? 'المفتاح شغال ✓' : 'المفتاح مش شغال: ' + ((r.blocked && r.blocked.msg) || 'اتأكد منه ومن اسم الموديل')); } catch (e) { toast(e.message); } aiLoad(); };
    if ($('#airetry')) $('#airetry').onclick = async () => { const r = await api('POST', '/api/ai/waiting/retry').catch(e => ({ msg: e.message })); toast(r.msg); aiLoad(); };
    if ($('#aiman')) $('#aiman').onclick = async () => { const r = await api('POST', '/api/ai/waiting/manual').catch(e => ({ msg: e.message })); toast(r.msg); aiLoad(); };
  };
  aiLoad();
  const mcpLoad = async () => { if (!$('#mcpl')) return; const r = await api('GET', '/api/mcp/keys'); $('#mcpl').innerHTML = r.keys.length ? `<table class="stack"><thead><tr><th>الاسم</th><th>الصلاحية</th><th>آخر استخدام</th><th>الطلبات</th><th></th></tr></thead>${r.keys.map(k => `<tr><td>${esc(k.name)} <span class="mut" dir="ltr">${esc(k.prefix)}…</span></td><td>${k.mode === 'write' ? 'قراءة وتنفيذ' : 'قراءة بس'}</td><td>${k.last_used ? fmt(k.last_used) : 'لسه'}</td><td>${k.calls}</td><td>${k.revoked_at ? '<span class="mut">اتلغى</span>' : `<button class="btn r sm" data-mcpx="${k.id}">إلغاء</button>`}</td></tr>`).join('')}</table>` : 'مفيش مفاتيح لسه.';
    document.querySelectorAll('[data-mcpx]').forEach(b => (b.onclick = async () => { await api('DELETE', '/api/mcp/keys/' + b.dataset.mcpx); toast('المفتاح اتلغى'); mcpLoad(); })); };
  mcpLoad();
  if ($('#mcpf')) $('#mcpf').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target), r = await api('POST', '/api/mcp/keys', { name: f.get('name'), mode: f.get('mode') }); const url = r.url || `${location.origin}/mcp/${r.key}`;
    modal('<b>🔌 مفتاح Claude الجديد</b>', `<p>انسخ اللينك ده دلوقتي، <b>مش هيظهر تاني</b>:</p><textarea readonly rows="3" dir="ltr" style="width:100%">${esc(url)}</textarea><button class="btn a sm" id="mcpcp" style="margin-top:6px">📋 نسخ</button>
      <ol style="margin-top:12px;line-height:1.9"><li>في claude.ai: الإعدادات ← Connectors ← «Add custom connector».</li><li>الاسم: VitalMedX، والرابط: اللينك اللي فوق.</li><li>احفظ، وفعّله في الشات من زرار الأدوات.</li></ol><p class="mut">لـ Claude Code: <span dir="ltr">claude mcp add --transport http vitalmedx ${esc(location.origin)}/mcp --header "Authorization: Bearer ${esc(r.key)}"</span></p>`);
    $('#mcpcp').onclick = () => navigator.clipboard.writeText(url).then(() => toast('اتنسخ ✓')); mcpLoad(); };
  if ($('#wkn')) $('#wkn').onclick = async () => { await api('POST', '/api/weekly-summary'); toast('الملخص اتبعتلك على البوت ✓'); };
};

/* ---------- meetings (v2.8) ---------- */
const MST = { ok: ['حضر في معاده', 'ok'], late: ['حضر متأخر', 'warn'], absent: ['غاب', 'bad'], soon: ['لسه', 'pd'], live: ['شغال دلوقتي', 'rv'], cancelled: ['اتلغى', 'pd'] };
const DOWS = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
V.meetings = async () => {
  const r = await api('GET', '/api/meetings'), now = Date.now(), O = r.org;
  const up = r.mine.filter(o => o.status === 'soon' || o.status === 'live'), past = r.mine.filter(o => !up.includes(o)).reverse();
  const myCard = o => `<div class="panel"><div class="row sp"><div><b>${esc(o.title)}</b><div class="mut">🕒 ${esc(o.when)}</div></div>${pill(...MST[o.status])}</div>
    ${o.open_url ? `<div class="row" style="margin-top:12px"><a class="btn a" href="${esc(o.open_url)}" target="_blank" rel="noopener" data-open="${o.id}">🔗 افتح الميتنج</a>${o.joined_at ? '' : `<button class="btn" data-join="${o.id}" ${o.can_join ? '' : 'disabled'}>✅ أنا دخلت</button>`}</div>
    <p class="mut" style="margin:8px 0 0">${o.joined_at ? 'أكدت إنك دخلت ✓' : o.can_join ? 'افتح الميتنج الأول، وبعد ما تدخل فعلاً دوس «أنا دخلت».' : 'زرار «أنا دخلت» بيشتغل لما الميتنج يبدأ.'}</p>` : `<p class="mut" style="margin:10px 0 0">${o.status === 'cancelled' ? '' : 'الرابط لسه موصلش، هيوصلك هنا وعلى البوت أول ما يتبعت.'}</p>`}</div>`;
  let h = `${hello('', r.pct == null ? null : { v: r.pct * 100, l: 'التزامك بالميتنجات الشهر ده' })}<h2>الميتنجات</h2><p class="note">الميتنج بيوصلك هنا وعلى البوت، ومعاه تذكير قبلها بيوم ويومها الصبح وقبلها بساعة. افتح الميتنج من زرار «افتح الميتنج»، وبعد ما تدخل فعلاً أكّد بـ«أنا دخلت». ${O ? `التأكيد بعد البداية بأكتر من ${O.grace} دقايق بيتحسب تأخير.` : ''}</p>`;
  if (O) h += `<div class="row" style="margin-bottom:14px"><button class="btn a" id="mnew">➕ ميتنج جديد</button></div>`;
  h += `<h3>${O ? 'ميتنجات ليك' : 'الميتنجات الجاية'}</h3>${up.length ? up.map(myCard).join('') : `<div class="panel">${empty('مفيش ميتنجات جاية ليك.')}</div>`}`;
  if (O) {
    const occUp = O.occs.filter(o => !o.past), occPast = O.occs.filter(o => o.past).reverse();
    h += `<h3 style="margin-top:20px">الميتنجات اللي عاملها</h3>${occUp.length ? occUp.map(o => `<div class="panel"><div class="row sp"><div><b>${esc(o.title)}</b><div class="mut">🕒 ${esc(o.when)} · ${o.n} شخص${o.started ? ` · دخل ${o.ok + o.late}` : ''}</div></div>${o.cancelled ? pill('اتلغى', 'pd') : o.started ? pill('شغال دلوقتي', 'rv') : ''}</div>
      ${o.cancelled ? '' : `<form class="row" data-link="${o.id}" style="margin-top:12px"><input name="link" type="url" dir="ltr" placeholder="https://meet.google.com/..." value="${esc(o.link || '')}" required style="flex:1;min-width:200px"><button class="btn">${o.link ? '🔁 ابعت الرابط تاني' : '🔗 ابعت الرابط للكل'}</button></form>
      <div class="row" style="margin-top:8px">${o.link ? '<span class="mut">الرابط اتبعت ✓ وهيختفي بعد بداية الميتنج بساعتين</span>' : '<span class="mut amber">لسه مبعتش الرابط</span>'}<button class="btn g sm" data-att="${o.id}">مين حضر</button><button class="btn r sm" data-cxo="${o.id}">إلغاء الميعاد ده</button></div>`}</div>`).join('') : `<div class="panel">${empty('مفيش ميتنجات جاية.')}</div>`}
      <h3 style="margin-top:20px">المواعيد الثابتة</h3><div class="panel">${O.meetings.length ? `<table class="stack"><thead><tr><th>الميتنج</th><th>المعاد</th><th>لمين</th><th class="n">عدد</th><th></th></tr></thead><tbody>${O.meetings.map(m => `<tr><td><b>${esc(m.title)}</b>${ME.role === 'admin' && m.by ? `<div class="mut">عمله: ${esc(m.by)}</div>` : ''}</td><td>${esc(m.schedule)}</td><td>${esc(m.who)}</td><td class="n">${m.invited}</td><td><button class="btn r sm" data-mstop="${m.id}">وقّفه</button></td></tr>`).join('')}</tbody></table>` : empty('مفيش.')}</div>
      <h3 style="margin-top:20px">اللي فات (آخر 30 يوم)</h3><div class="panel">${occPast.length ? `<table class="stack"><thead><tr><th>الميتنج</th><th>المعاد</th><th class="n">في معاده</th><th class="n">متأخر</th><th class="n">غاب</th><th></th></tr></thead><tbody>${occPast.map(o => `<tr><td><b>${esc(o.title)}</b>${o.cancelled ? ' ' + pill('اتلغى', 'pd') : ''}</td><td>${esc(o.when)}</td><td class="n ok">${o.ok}</td><td class="n amber">${o.late}</td><td class="n red">${o.absent}</td><td><button class="btn g sm" data-att="${o.id}">التفاصيل</button></td></tr>`).join('')}</tbody></table>` : empty('لسه مفيش.')}</div>`;
  }
  if (past.length) h += `<h3 style="margin-top:20px">حضوري (آخر 30 يوم)</h3><div class="panel"><table class="stack"><thead><tr><th>الميتنج</th><th>المعاد</th><th>الحالة</th></tr></thead><tbody>${past.map(o => `<tr><td>${esc(o.title)}</td><td>${esc(o.when)}</td><td>${pill(...MST[o.status])}</td></tr>`).join('')}</tbody></table></div>`;
  $('#main').innerHTML = h;
  document.querySelectorAll('[data-open]').forEach(a => a.addEventListener('click', () => setTimeout(V.meetings, 4000)));
  document.querySelectorAll('[data-join]').forEach(b => (b.onclick = async () => { const x = await api('POST', `/api/meeting-occ/${b.dataset.join}/join`); toast(x.already ? 'إنت أكدت قبل كده' : x.status === 'late' ? 'اتسجل إنك دخلت، بس متأخر ⏰' : 'اتسجل إنك دخلت ✓'); V.meetings(); }));
  if (!O) return;
  document.querySelectorAll('[data-link]').forEach(f => (f.onsubmit = async e => { e.preventDefault(); const x = await api('POST', `/api/meeting-occ/${f.dataset.link}/link`, { link: f.link.value }); toast(`الرابط اتبعت لـ ${x.sent} شخص على البوت ✓`); V.meetings(); }));
  document.querySelectorAll('[data-cxo]').forEach(b => (b.onclick = async () => { if (!confirm('تلغي الميعاد ده؟ هيوصلهم إنه اتلغى، ومش هيتحسب على حد.')) return; await api('POST', `/api/meeting-occ/${b.dataset.cxo}/cancel`); toast('اتلغى'); V.meetings(); }));
  document.querySelectorAll('[data-mstop]').forEach(b => (b.onclick = async () => { if (!confirm('توقف الميتنج ده خالص؟ المواعيد الجاية كلها هتتلغي.')) return; await api('DELETE', '/api/meetings/' + b.dataset.mstop); toast('اتوقف'); V.meetings(); }));
  document.querySelectorAll('[data-att]').forEach(b => (b.onclick = () => { const o = O.occs.find(x => x.id === Number(b.dataset.att)); modal(`<b>${esc(o.title)}</b><div class="mut">${esc(o.when)}</div>`, `<table class="stack"><thead><tr><th>الاسم</th><th>الوظيفة</th><th>الحالة</th><th>دخل الساعة</th></tr></thead><tbody>${o.att.map(a => `<tr><td>${esc(a.name)}</td><td>${ROLE[a.role] || ''}</td><td>${pill(...MST[a.status])}${a.status === 'live' || a.status === 'soon' ? (a.opened ? ' <span class="mut">فتح الرابط</span>' : '') : ''}</td><td>${a.joined_at ? fmt(a.joined_at) : '—'}</td></tr>`).join('')}</tbody></table>`); }));
  $('#mnew').onclick = () => {
    const byRole = Object.entries(O.roles).map(([k, l]) => [k, l, O.people.filter(p => p.role === k)]).filter(x => x[2].length);
    modal('<b>ميتنج جديد</b>', `<form id="mf"><label>اسم الميتنج<input name="title" required maxlength="120" placeholder="ميتنج خدمة العملاء الأسبوعي"></label>
      <label>النوع<select name="kind"><option value="weekly">دوري كل أسبوع</option><option value="monthly">دوري كل شهر</option><option value="once">لمرة واحدة</option></select></label>
      <div class="two"><label data-k="weekly">يوم الأسبوع<select name="dow">${DOWS.map((d, i) => `<option value="${i}">${d}</option>`).join('')}</select></label><label data-k="monthly" hidden>يوم في الشهر<input name="dom" type="number" min="1" max="28" value="1"></label><label data-k="once" hidden>اليوم<input name="date" type="date" value="${ME.today}"></label><label>الساعة<input name="hm" type="time" required value="20:00"></label></div>
      <b>الميتنج لمين؟</b><p class="mut" style="margin:2px 0 8px">اختار وظيفة كاملة، أو أشخاص بأساميهم، أو الاتنين.</p>
      ${byRole.map(([k, l, ps]) => `<div class="panel" style="padding:10px 12px;margin-bottom:8px"><label class="chk" style="margin:0"><input type="checkbox" name="roles" value="${k}"> <b>كل ${l}</b> (${ps.length})</label><details style="margin-top:6px"><summary class="mut">أو اختار أشخاص</summary><div class="cards" style="grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:4px;margin-top:6px">${ps.map(p => `<label class="chk" style="margin:0;font-weight:400"><input type="checkbox" name="users" value="${p.id}"> ${esc(p.name)}</label>`).join('')}</div></details></div>`).join('')}
      <p class="mut">الرابط بتبعته بعدين لكل ميعاد من هنا، وبيوصل للكل على البوت.</p><button class="btn wide">اعمل الميتنج</button></form>`);
    const f = $('#mf'), sync = () => f.querySelectorAll('[data-k]').forEach(x => (x.hidden = x.dataset.k !== f.kind.value)); f.kind.onchange = sync;
    f.onsubmit = async e => { e.preventDefault(); const fd = new FormData(f), b = Object.fromEntries(fd); b.roles = fd.getAll('roles'); b.users = fd.getAll('users'); const x = await api('POST', '/api/meetings', b); dlg.close(); toast(`الميتنج اتعمل ✓ لـ ${x.invited} شخص`); V.meetings(); };
  };
};

/* ================= v2.13 بنك الدكاترة ================= */
const BK = { tab: null, f: { sort: 'score' }, me: null, rv: null, sc: null, rng: null };
const BKT = { sup: '🧭 الإشراف العام', risk: '⚠️ مواد فيها خطر', bank: '🏦 البنك', msgs: '✉️ رسايل الدكاترة', bc: '📣 رسالة جماعية', review: '⭐ طابور التقييم', team: '👥 الفريق والصلاحيات', link: '🔗 ربط التليجرام', set: '⚙️ الإعدادات' };
const BST_C = { q1: 'warn', q2: 'warn', adm: 'rv', res: 'pd', work: 'ok', rej: 'bad', dec: 'pd', inc: 'pd', stop: 'bad' };
const bkTags = d => pill(d.status_label, BST_C[d.status] || 'pd') + (d.trt ? pill('الخونة 🐍', 'bad') : '') + (d.urg ? pill('مستعجل', 'warn') : '') + (d.ban ? pill('محظور', 'bad') : '') + (d.prev ? pill('قدّم قبل كده', 'pd') : '') + (d.gap ? pill('اختلاف بين المشرفين', 'bad') : '') + (d.new_sample ? pill('🔔 عينة جديدة', 'warn') : '');
const bkQs = o => Object.entries(o).filter(([, v]) => v !== '' && v != null && v !== 0).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
V.bank = async () => {
  BK.me = await api('GET', '/api/bank/me');
  if (!BK.me.tabs.includes(BK.tab)) BK.tab = BK.me.tabs[0];
  $('#main').innerHTML = `<div class="tabs" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px">${BK.me.tabs.map(t => `<button class="btn ${t === BK.tab ? '' : 'g'} sm" data-bkt="${t}">${BKT[t]}${t === 'msgs' && BK.me.unread ? ` <span class="badge">${BK.me.unread}</span>` : ''}</button>`).join('')}</div><div id="bkv">${skeleton()}</div>`;
  $('#main').querySelectorAll('[data-bkt]').forEach(b => (b.onclick = () => { BK.tab = b.dataset.bkt; V.bank(); }));
  await BKV[BK.tab]();
};
const BKV = {};
BKV.bank = async () => {
  const f = BK.f, me = BK.me, r = await api('GET', '/api/bank/doctors?' + bkQs(f)), el = $('#bkv');
  const cards = [['', 'كل البنك'], ['none', 'لسه ما اتقيّمش'], ['adm', 'مستني الأدمنز'], ['res', 'مقبول احتياطي'], ['work', 'شغال معانا'], ['rej', 'اترفض منّا'], ['out', 'رفض أو ما كملش'], ['trt', 'الخونة 🐍']];
  el.innerHTML = `<div class="kpis">${cards.map(([k, l]) => `<div class="kpi click${(f.st || '') === k ? ' on' : ''}" data-bst="${k}" role="button" tabindex="0" ${(f.st || '') === k ? 'style="outline:2px solid var(--p)"' : ''}><b>${r.counts[k]}</b><span>${l}</span></div>`).join('')}</div>
  <div class="panel row" style="flex-wrap:wrap;gap:8px">
    <input id="bq" placeholder="ابحث بالاسم أو الرقم" value="${esc(f.q || '')}" style="flex:1 1 160px">
    <select id="bsub" style="flex:1 1 140px">${opts(me.subjects.map(s => [s, s]), f.sub, 'كل المواد')}</select>
    <select id="bst" style="flex:1 1 140px">${opts([['none', 'لسه ما اتقيّمش'], ...Object.entries(me.ST), ['trt', 'الخونة 🐍'], ['ban', 'المحظورين'], ['out', 'رفض أو ما كملش']], f.st, 'كل الحالات')}</select>
    <select id="bmin" style="flex:1 1 110px">${opts([[60, '60% أو أكتر'], [75, '75% أو أكتر'], [85, '85% أو أكتر']], f.min, 'أي درجة')}</select>
    <select id="bag" style="flex:1 1 160px">${opts([...Object.entries(me.AG), ...me.OC.map(o => ['oc:' + o, 'عنده اعتراض على ' + o])], f.ag, 'الموافقة على الشروط: الكل')}</select>
    <select id="bsort" style="flex:1 1 120px">${opts([['score', 'الأعلى تقييمًا'], ['new', 'الأحدث تقديمًا']], f.sort)}</select>
  </div>
  <div class="row sp" style="margin:8px 0"><span class="mut">${r.list.length} دكتور بالفلاتر دي</span><button class="btn sm" id="brep">🤖 تقرير لـ Claude</button></div>
  ${r.unrated ? `<div class="panel row sp" style="border:1px solid var(--warn)"><span><b>${r.unrated}</b> دكتور بيشرحوا ${esc(f.sub)} لسه ما خلصوش تقييم</span><button class="btn sm" id="burg">⚡ استعجل تقييمهم</button></div>` : ''}
  ${r.list.length ? `<table class="stack"><thead><tr><th>الدكتور</th><th>المواد</th><th class="n">الدرجة</th><th>الحالة</th><th class="n">ريت يومي</th></tr></thead><tbody>${r.list.map(d => `<tr data-bdoc="${d.id}" style="cursor:pointer"><td><b>${esc(d.name || 'بدون اسم')}</b><div class="mut">${esc(d.study || '')}${d.academy ? ' · ' + esc(d.academy) : ''}${d.imported ? ' · مستورد' : ''}${d.step ? ' · وقف عند ' + esc(d.step) : ''}</div></td>
    <td>${d.subjects.map(s => `<span class="p pd">${esc(s)}</span>`).join(' ')}${f.sub && d.samples.some(x => x.subject === f.sub) ? `<div class="mut" style="color:var(--ok)">✓ عنده عينة في ${esc(f.sub)}</div>` : ''}</td>
    <td class="n"><b>${d.score == null ? '—' : d.score + '%'}</b></td><td>${bkTags(d)}${d.agree && d.agree !== 'yes' ? pill((d.agree === 'no' ? 'مش موافق' : 'ملاحظة') + (d.oc ? ': ' + d.oc : ''), d.agree === 'no' ? 'bad' : 'warn') : ''}</td><td class="n">${d.daily ? d.daily + ' محاضرات' : '—'}</td></tr>`).join('')}</tbody></table>` : empty('مفيش دكاترة بالفلاتر دي')}`;
  const re = () => BKV.bank();
  el.querySelectorAll('[data-bst]').forEach(c => (c.onclick = () => { f.st = c.dataset.bst; re(); }));
  let tq; $('#bq').oninput = e => { clearTimeout(tq); tq = setTimeout(() => { f.q = e.target.value; re().then(() => { const i = $('#bq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 350); };
  for (const [id, k] of [['bsub', 'sub'], ['bst', 'st'], ['bmin', 'min'], ['bag', 'ag'], ['bsort', 'sort']]) $('#' + id).onchange = e => { f[k] = e.target.value; re(); };
  $('#brep').onclick = async () => { const t = await api('GET', '/api/bank/report?' + bkQs(f)); modal('<b>🤖 تقرير جاهز تبعته لـ Claude</b>', `<p class="mut">انسخه والصقه في الشات واسأل اللي إنت عايزه. أرقام التواصل مش فيه.</p><textarea id="rtxt" readonly rows="14" style="width:100%;font-size:13px">${esc(t.text)}</textarea><button class="btn" id="rcopy" style="margin-top:8px">نسخ التقرير</button>`);
    $('#rcopy').onclick = () => navigator.clipboard.writeText($('#rtxt').value).then(() => toast('اتنسخ ✓ الصقه في Claude'), () => { $('#rtxt').select(); toast('اتعلّم النص، انسخه يدوي'); }); };
  if ($('#burg')) $('#burg').onclick = async () => { const x = await api('POST', '/api/bank/urgent', { sub: f.sub }); toast(`${x.n} دكتور طلعوا أول الطابور عند المشرفين`); re(); };
  el.querySelectorAll('[data-bdoc]').forEach(t => (t.onclick = () => bkDoctor(Number(t.dataset.bdoc))));
};
const bkCrit = (r, ttl) => `<div class="card"><div class="mut">${ttl} · ${esc(r.by || '')}</div><b style="font-size:26px">${r.final}%</b>${r.final !== r.suggested ? `<div class="mut" style="color:var(--warn)">المقترح كان ${r.suggested}% · المشرف عدّلها</div>${r.note ? `<div class="card" style="margin:6px 0">${esc(r.note)}</div>` : ''}` : ''}${BK.me.CRIT.map(([k, l]) => `<div class="row sp"><span>${l}</span><b>${r.scores[k]}/10</b></div><div class="bar"><i style="width:${r.scores[k] * 10}%"></i></div>`).join('')}</div>`;
async function bkDoctor(id) {
  const d = await api('GET', '/api/bank/doctors/' + id), me = BK.me, adm = me.owner || me.roles.includes('admin'), cs = me.roles.includes('cs');
  const acs = adm ? await bkAcademies() : [];
  modal(`<b>${esc(d.name || 'بدون اسم')}</b>`, `<div>${bkTags(d)}</div>
  <div class="grid2" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;margin:10px 0">
    <div class="card"><div class="mut">الدرجة النهائية</div><b style="font-size:30px">${d.score == null ? '—' : d.score + '%'}</b>${d.gap ? '<div class="mut red">الفرق كبير، فاتحسبت الدرجة الأعلى</div>' : d.reviews && d.reviews.length === 2 ? '<div class="mut">متوسط التقييمين</div>' : ''}</div>
    <div class="card"><div class="mut">التواصل</div>${me.perms.phones ? `واتساب: <b dir="ltr">${esc(d.wa || '—')}</b><br>تليفون: <b dir="ltr">${esc(d.phone || '—')}</b><br>تليجرام: <span dir="ltr">${esc(d.tg_user || '—')}</span>` : '<span class="mut">مش متاح لصلاحيتك</span>'}</div>
    <div class="card"><div class="mut">بيانات التقديم</div>${esc(d.study || '—')} · ${d.taught == null ? '' : d.taught ? 'شرح أونلاين قبل كده' : 'أول مرة يشرح أونلاين'}<br>ريت يومي: <b>${d.daily || '—'} محاضرات</b><br>اتقدم: ${fmt(d.created_at)}${d.step ? `<br><b style="color:var(--warn)">وقف عند ${esc(d.step)}</b>` : ''}</div>
    ${d.perf ? `<div class="card"><div class="mut">أداءه الفعلي معانا</div>${d.perf.n ?? '—'} محاضرة · تقييم ${d.perf.score ?? '—'}% · تأخير ${d.perf.late}%</div>` : ''}
    <div class="card"><div class="mut">المواد</div>${d.subjects.map(s => `<span class="p pd">${esc(s)}</span>`).join(' ') || '—'}</div>
  </div>
  ${d.agree ? `<div class="card" style="border-color:${d.agree === 'yes' ? 'var(--ok)' : d.agree === 'no' ? 'var(--bad)' : 'var(--warn)'}"><div class="mut">الموافقة على الشروط</div><b>${esc(me.AG[d.agree])}</b>${d.oc ? ` · الاعتراض على: <b>${esc(d.oc)}</b>` : ''}${d.objection ? `<br>${esc(d.objection)}` : ''}</div>` : ''}
  ${d.dec_cat ? `<div class="card" style="border-color:var(--bad);margin-top:8px"><div class="mut">سبب رفض الدكتور</div><b>${esc(d.dec_cat)}</b> · ${esc(d.dec_text || '')}</div>` : ''}
  ${d.new_sample && adm ? `<div class="panel row sp" style="border:1px solid var(--warn)"><span>🔔 بعت عينة جديدة</span><button class="btn g sm" id="bdis">تجاهل</button></div>` : ''}
  <h4>العينات</h4><div class="row" style="flex-wrap:wrap;gap:6px">${d.samples.map((s, i) => `<button class="btn sm" data-bsmp="${s.id}">▶️ عينة ${i + 1} · ${s.kind === 'link' ? 'لينك' : s.kind === 'video' ? 'فيديو' : 'ملف'}${s.subject ? ' · ' + esc(s.subject) : ''}</button>`).join('') || '<span class="mut">مبعتش عينات</span>'}${d.samples.length ? `<button class="btn a sm" data-bsall="${id}">📤 ابعتلي كل العينات على تليجرام</button>` : ''}</div>
  <h4>التقييمات</h4><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px">${(d.reviews || []).map(r => bkCrit(r, r.round === 1 ? 'التقييم الأول' : 'التقييم التاني')).join('') || '<span class="mut">لسه</span>'}</div>
  ${adm ? `<h4>قرار الأدمن</h4><div class="row" style="flex-wrap:wrap;gap:6px"><select id="bnst">${opts(Object.entries(me.ST), d.status)}</select><button class="btn sm" id="bsave">حفظ الحالة</button></div>
   <div id="bdecb" class="card" style="margin-top:6px;${d.status === 'dec' ? '' : 'display:none'}"><div class="mut">الدكتور رفض ليه؟ (مطلوب)</div><div class="row"><select id="bdecc">${opts(me.OC.map(o => [o, o]), d.dec_cat)}</select><input id="bdect" placeholder="اكتب السبب بالتفصيل" value="${esc(d.dec_text || '')}" style="flex:1"></div></div>
   <p class="mut">لما تحوّله لـ«مقبول احتياطي» أو «شغال معانا» أو «اترفض منّا»، البوت بيبعتله رسالة النتيجة أوتوماتيك.</p>
   <div class="row" style="gap:6px"><button class="btn g sm" id="btrt">${d.trt ? 'شيله من الخونة' : 'حطه في الخونة 🐍'}</button><button class="btn g sm" id="bban">${d.ban ? 'فك الحظر' : '⛔ حظر من البوت'}</button></div>
   ${me.owner ? `<h4>إضافة لأكاديمية</h4>${d.academy ? `<p class="mut">شغال في ${esc(d.academy)}</p>` : ''}<div>${acs.map(a => `<label class="chk" style="margin-inline-end:10px"><input type="checkbox" data-bac value="${a.id}"> ${esc(a.name)}</label>`).join('')}</div><div class="row" style="flex-wrap:wrap;gap:6px;margin-top:6px"><input id="bem" placeholder="إيميل الدكتور للدخول" dir="ltr" style="flex:1"><button class="btn sm" id="bsend">اعمل له حساب</button></div><p class="mut">لو اخترت الأكاديميتين، هيبقى ليه نفس الإيميل والباسورد، ويختار الأكاديمية وهو بيدخل. وكل بوت بيربطه من جوه أكاديميته بالكود بتاعها.</p>` : ''}` : ''}
  ${adm || cs ? `<div class="row" style="margin-top:10px"><button class="btn g sm" id="bchat">✉️ الرسايل مع الدكتور</button></div><h4>سجل المكالمات</h4>${(d.calls || []).map(c => `<div class="card" style="margin-bottom:4px"><span class="mut">${fmt(c.created_at)} · ${esc(c.member || '')}</span><br>${esc(c.text)}</div>`).join('') || '<p class="mut">لسه محدش كلمه</p>'}<div class="row"><input id="bcall" placeholder="اكتب نتيجة المكالمة" style="flex:1"><button class="btn sm" id="baddc">إضافة</button></div>` : ''}
  ${d.history && d.history.length ? `<details style="margin-top:10px"><summary class="mut">السجل</summary>${d.history.map(h => `<div class="mut">${fmt(h.at)} · ${esc(h.t)}</div>`).join('')}</details>` : ''}`);
  const again = () => bkDoctor(id);
  document.querySelectorAll('[data-bsmp]').forEach(b => (b.onclick = () => bkSample(id, Number(b.dataset.bsmp))));
  document.querySelectorAll('[data-bsall]').forEach(b => (b.onclick = () => bkSamplesAll(Number(b.dataset.bsall), b)));
  if (!adm && !cs) return;
  if ($('#bnst')) {
    $('#bnst').onchange = e => ($('#bdecb').style.display = e.target.value === 'dec' ? '' : 'none');
    $('#bsave').onclick = async () => { const st = $('#bnst').value; await api('PATCH', '/api/bank/doctors/' + id, { status: st, dec_cat: $('#bdecc').value, dec_text: $('#bdect').value }); toast({ res: 'اتحفظت · واتبعتله رسالة القائمة المميزة 💙', work: 'اتحفظت · واتبعتله رسالة «حابين نكمل» 🌟', rej: 'اتحفظت · واتبعتله رسالة الاعتذار 🌷' }[st] || 'اتحفظت الحالة ✓'); again(); };
    $('#btrt').onclick = async () => { await api('PATCH', '/api/bank/doctors/' + id, { trt: !d.trt }); again(); };
    $('#bban').onclick = async () => { await api('PATCH', '/api/bank/doctors/' + id, { ban: !d.ban }); toast(d.ban ? 'اتفك الحظر' : 'اتحظر ومش هيقدر يستخدم البوت'); again(); };
    if ($('#bdis')) $('#bdis').onclick = async () => { await api('PATCH', '/api/bank/doctors/' + id, { dismiss_sample: 1 }); again(); };
    if ($('#bsend')) $('#bsend').onclick = async () => { const aids = [...document.querySelectorAll('[data-bac]:checked')].map(x => Number(x.value)); if (!aids.length) return toast('اختار الأكاديمية'); const x = await api('POST', `/api/bank/doctors/${id}/send`, { aids, email: $('#bem').value });
      modal('<b>✅ اتعمل له حساب في ' + esc(x.academy) + '</b>', `<p>ابعت البيانات دي للدكتور <b>في رسالة خاصة</b>:</p><div class="card" dir="ltr">${esc(x.email)}<br>${esc(x.password)}</div>${x.academies.map(a => `<div class="card" style="margin-top:6px"><b>${esc(a.academy)}</b><br>ربط البوت: ${a.bot ? `<a href="https://t.me/${esc(a.bot)}?start=${esc(a.link_code)}" target="_blank" rel="noopener" dir="ltr">t.me/${esc(a.bot)}</a>` : 'البوت لسه مش متربط'} · الكود <b dir="ltr">${esc(a.link_code)}</b></div>`).join('')}<p class="mut">بعد ما يدخل يقدر يغيّر كلمة السر من «حسابي».</p>`); };
  }
  if ($('#bchat')) $('#bchat').onclick = () => bkChat(id);
  if ($('#baddc')) $('#baddc').onclick = async () => { const t = $('#bcall').value.trim(); if (!t) return; await api('POST', `/api/bank/doctors/${id}/calls`, { text: t }); again(); };
}
let bkAcs = null;
async function bkAcademies() { if (bkAcs) return bkAcs; try { const m = await api('GET', '/api/me'); bkAcs = m.academies || [m.academy]; } catch { bkAcs = []; } return bkAcs; }
async function bkSamplesAll(did, btn) {
  if (btn) { btn.disabled = true; btn.textContent = '⏳ بيتبعت…'; }
  try { const r = await api('POST', `/api/bank/doctors/${did}/samples/all`);
    if (r.need_link) { const dl = r.bot ? `https://t.me/${r.bot}?start=${r.link_code}` : null; modal('<b>⚠️ إنت مش رابط التليجرام ببوت متابعة الدكاترة</b>', `<p>اربط الأول عشان العينات توصلك.</p>${dl ? `<a class="btn" href="${dl}" target="_blank" rel="noopener">اربط دلوقتي</a>` : ''}`); return; }
    toast(`وصلك ${r.sent} من ${r.total} عينة على التليجرام ✓`); } finally { if (btn) { btn.disabled = false; btn.textContent = '📤 ابعتلي كل العينات على تليجرام'; } }
}
async function bkSample(did, sid) {
  const r = await api('POST', `/api/bank/doctors/${did}/sample/${sid}`);
  if (r.url) { window.open(r.url, '_blank', 'noopener'); return; }
  if (r.need_link) { const dl = r.bot ? `https://t.me/${r.bot}?start=${r.link_code}` : null;
    modal('<b>⚠️ إنت مش رابط التليجرام ببوت متابعة الدكاترة</b>', `<p>لازم تربط الأول عشان العينة توصلك على التليجرام.</p>${dl ? `<a class="btn" href="${dl}" target="_blank" rel="noopener">اربط دلوقتي</a>` : '<p class="mut">بوت متابعة الدكاترة لسه ما اتظبطش من الإعدادات.</p>'}`); return; }
  toast('العينة اتبعتت لك على التليجرام ✓');
}
BKV.msgs = async () => {
  const r = await api('GET', '/api/bank/msgs'), el = $('#bkv');
  el.innerHTML = `<h3>✉️ رسايل الدكاترة ${r.unread ? pill(r.unread + ' جديدة', 'bad') : ''}</h3><p class="mut">اللي الدكاترة بيبعتوه من بوت التقديم. دوس على أي واحد عشان تشوف المحادثة وترد عليه، وردك بيوصله على البوت.</p>
  ${r.list.map(x => `<button class="card" style="width:100%;text-align:start;margin-bottom:6px;${x.unread ? 'border-color:var(--bad)' : ''}" data-bmsg="${x.id}"><div class="row sp"><b>${esc(x.name || 'دكتور')}</b><span>${x.unread ? pill(x.unread + ' جديدة', 'bad') : ''} <span class="mut">${fmt(x.at)}</span></span></div><div class="mut">${esc(x.status_label || '')} · ${esc(String(x.last || '').slice(0, 120))}</div></button>`).join('') || empty('لسه مفيش رسايل')}`;
  el.querySelectorAll('[data-bmsg]').forEach(b => (b.onclick = () => bkChat(Number(b.dataset.bmsg))));
};
async function bkChat(id, name) {
  const L = await api('GET', `/api/bank/doctors/${id}/msgs`);
  modal(`<b>✉️ المحادثة</b> <button class="btn g sm" id="bchf">📂 ملف الدكتور</button>`, `<div id="bchl" style="max-height:55vh;overflow:auto">${L.map(m => `<div class="card" style="margin-bottom:6px;${m.dir === 'out' ? 'background:var(--soft,#eef3ff)' : ''}"><div class="mut">${m.dir === 'out' ? '🧑‍💼 ' + esc(m.by || 'إحنا') : '🩺 الدكتور' + (m.is_reply ? ' (رد)' : '')} · ${fmt(m.created_at)}</div><div style="white-space:pre-wrap">${esc(m.text || '')}</div>${m.kind ? `<button class="btn g sm" data-bmf="${m.id}">📎 ابعتلي الملف على التليجرام</button>` : ''}</div>`).join('') || '<p class="mut">مفيش رسايل</p>'}</div>
  <form id="bchs" data-keep class="row" style="gap:6px;margin-top:8px"><textarea name="t" rows="2" style="flex:1" placeholder="اكتب ردك…" required></textarea><button class="btn">إرسال</button></form>`);
  const box = $('#bchl'); box.scrollTop = 1e9;
  $('#bchf').onclick = () => bkDoctor(id);
  document.querySelectorAll('[data-bmf]').forEach(b => (b.onclick = async () => { await api('GET', `/api/bank/msgs/${b.dataset.bmf}/file`); toast('اتبعت لك على التليجرام ✓'); }));
  $('#bchs').onsubmit = async e => { e.preventDefault(); await api('POST', `/api/bank/doctors/${id}/msgs`, { text: e.target.t.value }); toast('اتبعتت ✓'); bkChat(id); };
}
// v2.21 queue views for admins/owner: admins · all supervisors · one supervisor (+ his reviews in any period)
function bkQBar(r) {
  const v = BK.qv || '', b = (k, l) => `<button class="btn ${v === k ? '' : 'g'} sm" data-bqv="${k}">${l}</button>`;
  return `<div class="panel row" style="flex-wrap:wrap;gap:6px;align-items:center">${r.mode === 'sup' || r.can_sup ? b('mine', '🙋 طابوري') : ''}${b('adm', '👑 طابور الأدمنز')}${b('sups', '👥 طابور المشرفين')}
   <label>مشرف معيّن <select id="bqsup"><option value="">— اختار —</option>${(r.sups || []).map(x => `<option value="${x.id}" ${v === 'sup:' + x.id ? 'selected' : ''}>${esc(x.name)}${x.active ? '' : ' (موقوف)'}${x.paused ? ' (إجازة)' : ''}</option>`).join('')}</select></label></div>`;
}
function bkQBind(el) {
  el.querySelectorAll('[data-bqv]').forEach(b => (b.onclick = () => { BK.qv = b.dataset.bqv; BKV.review(); }));
  const s = $('#bqsup'); if (s) s.onchange = () => { if (s.value) { BK.qv = 'sup:' + s.value; BKV.review(); } };
  el.querySelectorAll('[data-bdoc]').forEach(t => (t.onclick = e => { e.preventDefault(); bkDoctor(Number(t.dataset.bdoc)); }));
}
const bkWait = h => (h < 1 ? 'لسه واصل' : h < 24 ? `من ${h} ساعة` : `من ${Math.floor(h / 24)} يوم`);
const bkPend = (x, late) => `<button class="card" style="width:100%;text-align:start;margin-bottom:6px;${x.hours >= late ? 'border:1px solid var(--bad)' : ''}" data-bdoc="${x.id}"><div class="row sp"><b>${esc(x.name || 'بدون اسم')}</b>${pill(x.round === 1 ? 'تقييم أول' : 'تقييم تاني', 'rv')}</div><div class="mut">${x.subjects.join(' · ')} · مستني ${bkWait(x.hours)}${x.urg ? ' · ⚡ مستعجل' : ''}</div></button>`;
BKV.review = async () => {
  const me = BK.me, adminish = me.owner || me.roles.includes('admin');
  const R = BK.qrng || {}, qs = new URLSearchParams({ view: BK.qv || '', ...(R.from ? { from: R.from } : {}), ...(R.to ? { to: R.to } : {}) });
  const r = await api('GET', '/api/bank/queue?' + qs), el = $('#bkv'), bar = adminish ? bkQBar(r) : '';
  if (r.mode === 'sups') {
    el.innerHTML = `${bar}<h3>طابور المشرفين ${pill(r.groups.reduce((a, g) => a + g.list.length, 0), 'rv')}</h3><p class="mut">كل مشرف والدكاترة اللي مستنيين تقييمه. الأحمر عدّى عليه أكتر من ${r.stale_h} ساعة. دوس على اسم المشرف تشوف كل اللي قيّمه.</p>
    ${r.unassigned.length ? `<div class="panel" style="border:1px solid var(--warn)">⚠️ ${r.unassigned.length} طلب مش متوزع على حد: ${r.unassigned.map(x => `<a href="#" data-bdoc="${x.id}">${esc(x.name || '#' + x.id)}</a>`).join('، ')}</div>` : ''}
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px">${r.groups.map(g => `<div class="panel"><div class="row sp"><a href="#" data-bqs="${g.id}"><b>${esc(g.name)}</b></a><span>${g.paused ? pill('إجازة', 'warn') : ''} ${pill(`مستني ${g.list.length}`, g.list.length ? 'rv' : 'ok')}</span></div><div class="mut" style="margin:4px 0">قيّم النهارده ${g.today}</div>${g.list.map(x => bkPend(x, r.stale_h)).join('') || '<div class="mut">مفيش حاجة مستنياه ✓</div>'}</div>`).join('')}</div>`;
    bkQBind(el); el.querySelectorAll('[data-bqs]').forEach(a => (a.onclick = e => { e.preventDefault(); BK.qv = 'sup:' + a.dataset.bqs; BKV.review(); })); return;
  }
  if (r.mode === 'one') {
    const td = new Date().toLocaleDateString('en-CA'), back = n => new Date(Date.now() - n * 864e5).toLocaleDateString('en-CA'), isP = n => R.from === back(n) && R.to === td;
    el.innerHTML = `${bar}<h3>${esc(r.sup.name)} ${r.sup.paused ? pill('إجازة', 'warn') : ''}</h3>
    <div class="panel row" style="flex-wrap:wrap;gap:6px">${[['النهارده', 0], ['إمبارح', -1], ['آخر 7 أيام', 6], ['آخر 30 يوم', 29]].map(([l, n]) => `<button class="btn ${n < 0 ? (R.from === back(1) && R.to === back(1) ? '' : 'g') : isP(n) ? '' : 'g'} sm" data-bqr="${n}">${l}</button>`).join('')}<button class="btn ${!R.from && !R.to ? '' : 'g'} sm" data-bqr="all">كل التقييمات</button>
     <label>من <input type="date" id="bqf" value="${R.from || ''}"></label><label>لحد <input type="date" id="bqt" value="${R.to || ''}"></label></div>
    <div class="kpis">${kpi(r.count, r.from || r.to ? `قيّم ${r.from === r.to && r.from ? 'يوم ' + r.from : `من ${r.from || 'الأول'} لحد ${r.to || 'النهارده'}`}` : 'قيّم من الأول')}${kpi(r.r1, 'تقييم أول')}${kpi(r.r2, 'تقييم تاني')}${kpi(r.avg == null ? '—' : r.avg + '%', 'متوسط درجاته')}${kpi(r.overrides, 'عدّل الدرجة المقترحة')}${kpi(r.total, 'إجمالي من الأول')}${kpi(r.pending.length, 'لسه ما قيّمهمش', r.pending.length > 0)}</div>
    <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);gap:12px" class="bkrv">
     <div><h3>لسه ما قيّمهمش ${pill(r.pending.length, r.pending.length ? 'rv' : 'ok')}</h3>${r.pending.map(x => bkPend(x, me.stale || 48)).join('') || '<div class="mut">مفيش حاجة مستنياه ✓</div>'}
      ${r.per_day.length ? `<h3>كل يوم قيّم كام</h3><table><tbody>${r.per_day.map(d => `<tr><td>${d.day}</td><td class="n"><b>${d.n}</b></td><td>${d.n < (me.quota || 0) ? pill('تحت الحد', 'bad') : ''}</td></tr>`).join('')}</tbody></table>` : ''}</div>
     <div><h3>قيّم مين ${pill(r.count, 'ok')}</h3>${r.reviews.length ? `<table class="stack"><thead><tr><th>الدكتور</th><th>التقييم</th><th>اليوم</th><th class="n">المقترح ← النهائي</th><th>حالته دلوقتي</th></tr></thead><tbody>${r.reviews.map(x => `<tr><td><a href="#" data-bdoc="${x.doctor_id}"><b>${esc(x.name || '#' + x.doctor_id)}</b></a><div class="mut">${x.subjects.join(' · ')}</div>${x.note ? `<div class="mut">سبب التعديل: <i>${esc(x.note)}</i></div>` : ''}</td><td>${x.round === 1 ? 'أول' : 'تاني'}</td><td>${x.day} <span class="mut">${new Date(x.at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span></td><td class="n">${x.suggested}% ← <b ${x.final !== x.suggested ? 'style="color:var(--warn)"' : ''}>${x.final}%</b></td><td>${pill(x.status_label || x.status, 'pd')}</td></tr>`).join('')}</tbody></table>` : '<div class="mut">مقيّمش حد في الفترة دي.</div>'}</div></div>`;
    bkQBind(el);
    el.querySelectorAll('[data-bqr]').forEach(b => (b.onclick = () => { const n = b.dataset.bqr; BK.qrng = n === 'all' ? {} : n === '-1' ? { from: back(1), to: back(1) } : { from: back(Number(n)), to: td }; BKV.review(); }));
    const dt = () => { let a = $('#bqf').value, b = $('#bqt').value; if (a && b && a > b) [a, b] = [b, a]; BK.qrng = { from: a, to: b }; BKV.review(); }; $('#bqf').onchange = dt; $('#bqt').onchange = dt; return;
  }
  if (r.mode === 'adm') { el.innerHTML = `${bar}<h3>طابور الأدمنز ${pill(r.list.length, 'rv')}</h3><p class="mut">دول عدّوا ${me.t2}% بعد التقييمين، وإنت اللي تحسم.</p>${r.list.map(d => `<button class="card" style="width:100%;text-align:start;margin-bottom:6px" data-bdoc="${d.id}"><div class="row sp"><b>${esc(d.name)}</b><b>${d.score}%</b></div><div class="mut">${d.subjects.join(' · ')}</div>${d.urg ? pill('مستعجل', 'warn') : ''}</button>`).join('') || empty('الطابور فاضي 👌')}`;
    bkQBind(el); return; }
  if (!r.list.find(d => d.id === BK.rv)) { BK.rv = r.list[0] && r.list[0].id; BK.sc = null; }
  const d = r.list.find(x => x.id === BK.rv);
  el.innerHTML = `${bar}<h3>طابورك ${pill(r.list.length, 'rv')}</h3>${r.paused ? '<div class="panel" style="border:1px solid var(--warn)">إنت في إجازة من التقييم دلوقتي، والطلبات الجديدة بتروح لزمايلك.</div>' : ''}
  <p class="mut">التقييم الأول: أقل من ${me.t1}% يترفض ويفضل في البنك، و${me.t1}% أو أكتر يروح لمشرف تاني · التقييم التاني: مش هتشوف درجة زميلك، ولو المتوسط ${me.t2}% أو أكتر يطلع للأدمنز.</p>
  ${r.yesterday.low ? `<div class="panel" style="border:1px solid var(--warn)"><b>إمبارح قيّمت ${r.yesterday.n} بس، والحد الأدنى ${r.yesterday.quota} في اليوم.</b><div class="mut">اكتب السبب، وهيوصل للإشراف العام.</div><form id="blate" class="row" style="margin-top:6px"><input name="reason" required placeholder="سبب التأخير" style="flex:1"><button class="btn sm">إرسال</button></form></div>` : ''}
  <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:12px" class="bkrv"><div>${r.list.map(x => `<button class="card" style="width:100%;text-align:start;margin-bottom:6px;${x.id === BK.rv ? 'outline:2px solid var(--p)' : ''}" data-brv="${x.id}"><b>${esc(x.name || 'بدون اسم')}</b><div class="mut">${x.subjects.join(' · ')}</div>${pill(x.round === 1 ? 'تقييم أول' : 'تقييم تاني', 'pd')}${x.urg ? pill('مستعجل', 'warn') : ''}</button>`).join('') || empty('الطابور فاضي 👌')}</div>
  <div>${d ? bkRateForm(d) : ''}</div></div>`;
  el.querySelectorAll('[data-brv]').forEach(b => (b.onclick = () => { BK.rv = Number(b.dataset.brv); BK.sc = null; BKV.review(); }));
  if (adminish) { el.querySelectorAll('[data-bqv]').forEach(b => (b.onclick = () => { BK.qv = b.dataset.bqv; BKV.review(); })); const s = $('#bqsup'); if (s) s.onchange = () => { if (s.value) { BK.qv = 'sup:' + s.value; BKV.review(); } }; }
  if ($('#blate')) $('#blate').onsubmit = async e => { e.preventDefault(); await api('POST', '/api/bank/late', { reason: e.target.reason.value, day: r.yesterday.day }); toast('السبب وصل للإشراف العام ✓'); BKV.review(); };
  if (!d) return;
  const w = me.w, rs = n => (n >= 4 ? 10 : n === 3 ? 8 : n === 2 ? 6 : 4), calc = () => Math.round(me.CRIT.reduce((s, [k]) => s + w[k] * BK.sc[k] / 10, 0) + w.rate * rs(d.daily || 1) / 10);
  const upd = () => { const p = calc(); $('#blive').textContent = p + '%'; $('#bovr').placeholder = p; const o = $('#bovr').value.trim(); $('#bwhy').style.display = o !== '' && Number(o) !== p ? '' : 'none'; };
  el.querySelectorAll('[data-bc]').forEach(i => (i.oninput = () => { BK.sc[i.dataset.bc] = Number(i.value); $('#bv_' + i.dataset.bc).textContent = i.value + '/10'; upd(); }));
  $('#bovr').oninput = upd; upd();
  el.querySelectorAll('[data-bsmp]').forEach(b => (b.onclick = () => bkSample(d.id, Number(b.dataset.bsmp))));
  el.querySelectorAll('[data-bsall]').forEach(b => (b.onclick = () => bkSamplesAll(Number(b.dataset.bsall), b)));
  $('#bsubm').onclick = async () => { const o = $('#bovr').value.trim(), p = calc(); if (o !== '' && Number(o) !== p && !$('#bnote').value.trim()) { toast('اكتب سبب تعديل الدرجة الأول'); $('#bnote').focus(); return; }
    const x = await api('POST', `/api/bank/doctors/${d.id}/review`, { scores: BK.sc, final: o, note: $('#bnote').value });
    toast(x.status === 'q2' ? `${x.final}% · اتحوّل لمشرف تاني يقيّمه` : x.status === 'adm' ? `النهائي ${x.final}% · طلع للأدمنز` : `${x.final}% · اترفض واتحفظ في البنك، وهتتبعتله رسالة الاعتذار`); BK.sc = null; BKV.review(); };
};
function bkRateForm(d) {
  const me = BK.me; BK.sc ||= Object.fromEntries(me.CRIT.map(([k]) => [k, 7]));
  return `<div class="panel"><div class="row sp" style="flex-wrap:wrap"><b style="font-size:18px">${esc(d.name || '')}</b><div class="row" style="gap:4px;flex-wrap:wrap">${d.samples.length ? `<button class="btn a sm" data-bsall="${d.id}">📤 كل العينات على تليجرام</button>` : ''}${d.samples.map((s, i) => `<button class="btn g sm" data-bsmp="${s.id}">▶️ عينة ${i + 1}${s.subject ? ' · ' + esc(s.subject) : ''}</button>`).join('')}</div></div>
  ${me.CRIT.map(([k, l]) => `<label style="display:block;margin:10px 0"><div class="row sp"><span>${l} <span class="mut">(${me.w[k]}%)</span></span><b id="bv_${k}">${BK.sc[k]}/10</b></div><input type="range" min="1" max="10" value="${BK.sc[k]}" data-bc="${k}" style="width:100%"></label>`).join('')}
  <div class="row sp"><span>الريت اليومي <span class="mut">(${me.w.rate}%) · بيتحسب لوحده</span></span><b>${d.daily || 1} محاضرات</b></div>
  <div class="row" style="gap:12px;margin-top:10px;flex-wrap:wrap"><div><div class="mut">الدرجة المقترحة</div><b id="blive" style="font-size:36px"></b></div><label style="flex:1"><div class="mut">درجتك النهائية (عدّلها لو حابب)</div><input id="bovr" type="number" min="0" max="100" style="font-size:20px;font-weight:700;width:100%"></label></div>
  <div id="bwhy" style="display:none"><div class="mut">ليه عدّلت الدرجة؟ (مطلوب)</div><textarea id="bnote" rows="2" style="width:100%" placeholder="مثلًا: شرحه ممتاز والصوت بس محتاج يتظبط"></textarea></div>
  <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" id="bsubm">اعتمد التقييم</button></div></div>`;
}
function bkApps(a, R) {
  const f = BK.apf || '', per = R.from === R.to ? `يوم ${R.from}` : `من ${R.from} لحد ${R.to}`, L_ = a.labels, list = f ? a.list.filter(x => x.status === f) : a.list;
  const chips = (o, click) => Object.entries(o).sort((x, y) => y[1] - x[1]).map(([k, n]) => click ? `<button class="btn ${f === k ? '' : 'g'} sm" data-apf="${k}">${esc(L_[k] || k)} <b>${n}</b></button>` : pill(`${L_[k] || k}: ${n}`, BST_C[k] || 'pd')).join(' ') || '<span class="mut">—</span>';
  return `<h3>التقديمات ${per}</h3><div class="kpis">${kpi(a.applied, 'قدّموا')}${kpi(a.complete, 'كمّلوا التقديم')}${kpi(a.incomplete, 'ما كمّلوش', a.incomplete > 0)}${kpi(a.again, 'رجعوا قدّموا تاني')}${kpi(a.new_samples, 'بعتوا عينات جديدة')}${kpi(a.r1, 'اتقيّموا تقييم أول')}${kpi(a.r2, 'اتقيّموا تقييم تاني')}</div>
  <div class="panel"><div><b>اللي قدّموا في الفترة دي، حالتهم دلوقتي</b> <span class="mut">(دوس على حالة تفلتر القايمة)</span></div><div class="row" style="flex-wrap:wrap;gap:6px;margin:6px 0">${f ? '<button class="btn g sm" data-apf="">الكل</button>' : ''}${chips(a.now, true)}</div>
   <div style="margin-top:8px"><b>اتعمل إيه في الفترة دي</b> <span class="mut">(كل الدكاترة، حتى اللي قدّموا قبلها)</span></div><div style="margin:6px 0">${chips(a.moves)}</div>
   ${a.subjects.length ? `<div style="margin-top:8px"><b>المواد اللي اتقدّم عليها</b></div><div style="margin:6px 0">${a.subjects.map(x => pill(`${x.name}: ${x.n}`, 'rv')).join(' ')}</div>` : ''}
   ${a.per_day.length > 1 ? `<div style="margin-top:8px"><b>كل يوم</b></div><div style="margin:6px 0">${a.per_day.map(x => pill(`${x.day.slice(5)}: ${x.n}`, 'pd')).join(' ')}</div>` : ''}</div>
  ${list.length ? `<table class="stack"><thead><tr><th>الدكتور</th><th>المواد</th><th>قدّم</th><th>حالته دلوقتي</th></tr></thead><tbody>${list.map(x => `<tr><td><a href="#" data-bdoc="${x.id}"><b>${esc(x.name || 'بدون اسم')}</b></a></td><td>${esc(x.subjects.join('، ') || '—')}</td><td>${x.day} <span class="mut">${new Date(x.at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span></td><td>${pill(x.label, BST_C[x.status] || 'pd')}</td></tr>`).join('')}</tbody></table>` : '<p class="mut">محدش قدّم في الفترة دي.</p>'}`;
}
BKV.sup = async () => {
  const td = new Date().toLocaleDateString('en-CA'), R = BK.rng || { from: td, to: td }, r = await api('GET', `/api/bank/supervision?from=${R.from}&to=${R.to}`), el = $('#bkv');
  const back = n => new Date(Date.now() - n * 864e5).toLocaleDateString('en-CA');
  el.innerHTML = `<h3>ملخص النهارده</h3><div class="kpis">${kpi(r.today.applied, `قدّم النهارده (${r.today.incomplete} ما كملوش)`)}${kpi(r.today.r1, 'اتقيّموا تقييم أول')}${kpi(r.today.r2, 'اتقيّموا تقييم تاني')}${kpi(r.today.adm, 'طلعوا للأدمنز')}${kpi(r.today.pending, 'لسه مستني تقييم', r.today.pending > 0)}${kpi(r.today.new_samples, 'عينات جديدة من دكاترة قدامى')}</div>
  ${r.stale.length || r.unassigned ? `<div class="panel" style="border:1px solid var(--bad)">⚠️ ${r.stale.length ? `فيه ${r.stale.length} طلب عدّى عليهم أكتر من 48 ساعة من غير تقييم: ${r.stale.slice(0, 6).map(s => `<a href="#" data-bdoc="${s.id}">${esc(s.name || '#' + s.id)}</a> (عند ${esc(s.sup || '—')})`).join('، ')}` : ''}${r.unassigned ? `<div>فيه ${r.unassigned} طلب مش متوزع على مشرف. ضيف مشرفين أو رجّعهم من الإجازة.</div>` : ''}</div>` : ''}
  <h3>الفترة</h3><div class="panel row" style="flex-wrap:wrap;gap:6px">${[['النهارده', 0], ['إمبارح', -1], ['آخر 7 أيام', 6], ['آخر 30 يوم', 29]].map(([l, n]) => `<button class="btn ${(n < 0 ? R.from === back(1) && R.to === back(1) : R.from === back(n) && R.to === td) ? '' : 'g'} sm" data-brg="${n}">${l}</button>`).join('')}<label>من <input type="date" id="brf" value="${R.from}"></label><label>لحد <input type="date" id="brt" value="${R.to}"></label></div>
  ${bkApps(r.apps, R)}
  <h3>المشرفين: قيّم كام في الفترة ${pill(r.sups.reduce((a, x) => a + x.in_range, 0) + ' تقييم', 'ok')}</h3>
  <p class="mut">الحد الأدنى ${r.quota} تقييمات في اليوم لكل مشرف · اقتراح الخصم ${money(r.ded)} ج عن كل يوم تحت الحد (مجرد اقتراح، مش بيتطبق غير لما تعتمده)</p>
  <table class="stack"><thead><tr><th>المشرف</th><th class="n">قيّم في الفترة</th><th class="n">إجمالي</th><th class="n">مستني عنده</th><th class="n">متوسط درجاته</th><th class="n">عدّل المقترح</th><th>أيام تحت الحد</th><th>اقتراح خصم</th></tr></thead><tbody>
  ${r.sups.map(s => `<tr><td><a href="#" data-bsupv="${s.id}" title="شوف قيّم مين"><b>${esc(s.name)}</b></a>${s.paused ? pill('إجازة', 'pd') : ''}</td><td class="n">${s.in_range}</td><td class="n">${s.total}</td><td class="n">${s.pending}</td><td class="n" ${s.high ? 'style="color:var(--bad)"' : ''}>${s.avg == null ? '—' : s.avg + '%'}${s.high ? ' · أعلى من زمايله' : ''}</td><td class="n">${s.overrides}</td>
   <td>${s.low.length ? s.low.map(x => pill(`${x.day.slice(5)}: ${x.n}`, 'bad')).join(' ') : pill('ملتزم', 'ok')}</td>
   <td>${s.deduction ? (s.ded_status ? pill(s.ded_status === 'ok' ? `اتعتمد خصم ${money(s.deduction)} ج` : 'اتلغى', s.ded_status === 'ok' ? 'bad' : 'pd') : `<b class="red">${money(s.deduction)} ج</b><div class="row" style="gap:4px"><button class="btn sm" data-bded="${s.id}" data-v="ok">اعتمد</button><button class="btn g sm" data-bded="${s.id}" data-v="no">إلغاء</button></div>`) : '—'}</td></tr>`).join('') || `<tr><td colspan="8">${empty('مفيش مشرفين لسه. ضيفهم من «الفريق والصلاحيات».')}</td></tr>`}</tbody></table>
  <h3>المشاكل وأسباب التأخير</h3>${r.sups.filter(s => s.low.length || s.high || s.reasons.length).map(s => `<div class="card" style="margin-bottom:6px"><b>${esc(s.name)}</b> · ${s.low.length} يوم تحت الحد في الفترة دي${s.reasons.length ? s.reasons.map(x => `<div>السبب اللي كتبه (${x.day}): <i>${esc(x.reason)}</i></div>`).join('') : s.low.length ? '<div class="red">مكتبش سبب</div>' : ''}${s.high ? '<div>درجاته أعلى من زمايله بكتير، يستاهل تراجع عينة من تقييماته</div>' : ''}${s.overrides >= 10 ? `<div>عدّل الدرجة المقترحة ${s.overrides} مرة</div>` : ''}</div>`).join('') || '<p class="mut">مفيش مشاكل في الفترة دي 👌</p>'}`;
  el.querySelectorAll('[data-brg]').forEach(b => (b.onclick = () => { const n = Number(b.dataset.brg); BK.rng = n < 0 ? { from: back(1), to: back(1) } : { from: back(n), to: td }; BK.apf = ''; BKV.sup(); }));
  const dt = () => { let a = $('#brf').value, b = $('#brt').value; if (a > b) [a, b] = [b, a]; BK.rng = { from: a, to: b }; BKV.sup(); }; $('#brf').onchange = dt; $('#brt').onchange = dt;
  el.querySelectorAll('[data-bsupv]').forEach(a => (a.onclick = e => { e.preventDefault(); BK.qv = 'sup:' + a.dataset.bsupv; BK.qrng = { from: R.from, to: R.to }; BK.tab = 'review'; V.bank(); }));
  el.querySelectorAll('[data-bded]').forEach(b => (b.onclick = async () => { await api('POST', '/api/bank/ded', { member_id: Number(b.dataset.bded), status: b.dataset.v, from: R.from, to: R.to }); toast(b.dataset.v === 'ok' ? 'اتعتمد الخصم' : 'اتلغى الخصم'); BKV.sup(); }));
  el.querySelectorAll('[data-bdoc]').forEach(a => (a.onclick = e => { e.preventDefault(); bkDoctor(Number(a.dataset.bdoc)); }));
  el.querySelectorAll('[data-apf]').forEach(b => (b.onclick = () => { BK.apf = b.dataset.apf; BKV.sup(); }));
};
BKV.risk = async () => {
  const list = await api('GET', '/api/bank/risk'), el = $('#bkv'), L = { high: ['خطر عالي', 'bad'], mid: ['خطر متوسط', 'warn'], low: ['خطر بسيط', 'pd'] };
  el.innerHTML = `<h3>⚠️ مواد فيها خطر ${pill(list.length, list.length ? 'bad' : 'ok')}</h3><p class="mut">كل مادة لازم يبقى فيها ${BK.me.min_exc || 2} دكاترة «ممتاز» على الأقل. وبتتحسب كمان من كل الأكاديميات: عدد الدكاترة المعتمدين في المادة، ضغطهم الأسبوع ده مقارنة بطاقتهم، تأخير محاضرات المادة آخر 30 يوم، واللي في الاحتياطي.</p>
  ${list.map(x => `<div class="card" style="margin-bottom:8px;border-inline-start:4px solid var(--${L[x.level][1] === 'pd' ? 'mut' : L[x.level][1]})"><div class="row sp" style="flex-wrap:wrap"><b style="font-size:17px">${esc(x.subject)}</b>${pill(...L[x.level])}</div>
   <ul style="margin:6px 0;padding-inline-start:18px">${x.reasons.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
   <div class="mut">${x.exc} ممتاز من ${x.min_exc} مطلوبين · ${x.doctors} دكتور شغال · ضغط ${x.load}% · ${x.lectures} محاضرة آخر 30 يوم · ${x.reserve} في الاحتياطي · ${x.pending} مستنيين تقييم</div>
   <div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap">${BK.me.perms.search ? `<button class="btn g sm" data-rsk="${esc(x.subject)}" data-st="res">شوف الاحتياطي</button>` : ''}${x.pending && (BK.me.owner || BK.me.roles.includes('admin')) ? `<button class="btn sm" data-rurg="${esc(x.subject)}">⚡ استعجل تقييم اللي مقدّمين</button>` : ''}</div></div>`).join('') || empty('مفيش مواد فيها خطر دلوقتي 👌')}`;
  el.querySelectorAll('[data-rsk]').forEach(b => (b.onclick = () => { BK.f = { sort: 'score', sub: b.dataset.rsk, st: b.dataset.st }; BK.tab = 'bank'; V.bank(); }));
  el.querySelectorAll('[data-rurg]').forEach(b => (b.onclick = async () => { const x = await api('POST', '/api/bank/urgent', { sub: b.dataset.rurg }); toast(`${x.n} دكتور طلعوا أول الطابور`); BKV.risk(); }));
};
const BRN = { admin: 'أدمن متابعة الدكاترة', sup: 'مشرف تقييم', cs: 'خدمة عملاء متابعة الدكاترة' };
const BPN = { own: 'يشوف تقييمه هو بس', other: 'يشوف تقييم زميله لنفس الدكتور', admin: 'يشوف تقييم الأدمنز', status: 'يشوف الحالة النهائية', search: 'يبحث في البنك كله', phones: 'يشوف أرقام التواصل' };
BKV.team = async () => {
  const r = await api('GET', '/api/bank/team'), el = $('#bkv');
  el.innerHTML = `<h3>دايرة متابعة الدكاترة</h3><p class="mut">ملهاش علاقة بأدمنز الأكاديميات. الشخص الواحد ممكن يبقى له أكتر من دور، بس عمره ما يقيّم نفس الدكتور مرتين.</p><button class="btn" id="baddm">+ إضافة عضو</button>
  <table class="stack" style="margin-top:10px"><thead><tr><th>الاسم</th><th>الأدوار</th><th>المصدر</th><th>التليجرام</th><th></th></tr></thead><tbody>${r.team.map(m => `<tr style="${m.active ? '' : 'opacity:.5'}"><td><b>${esc(m.name)}</b>${m.paused ? pill('إجازة', 'warn') : ''}${m.active ? '' : pill('موقوف', 'bad')}${m.login ? `<div class="mut" dir="ltr">${esc(m.login)}</div>` : ''}</td>
   <td>${['admin', 'sup', 'cs'].map(x => `<label style="display:block;white-space:nowrap"><input type="checkbox" data-mr="${m.id}" value="${x}" ${m.roles.includes(x) ? 'checked' : ''}> ${BRN[x]}</label>`).join('')}</td><td class="mut">${esc(m.src)}</td><td>${m.linked ? pill('مربوط', 'ok') + ` <button class="btn g sm" data-munl="${m.id}">إلغاء ربطه</button>` : pill('مش مربوط', 'bad')}</td>
   <td><div class="row" style="gap:4px;flex-wrap:wrap">${m.roles.includes('sup') ? `<button class="btn g sm" data-mpause="${m.id}" data-v="${m.paused ? 0 : 1}">${m.paused ? 'رجّعه من الإجازة' : '🌴 إجازة'}</button>` : ''}<button class="btn g sm" data-mact="${m.id}" data-v="${m.active ? 0 : 1}">${m.active ? 'إيقاف' : 'تفعيل'}</button></div></td></tr>`).join('') || `<tr><td colspan="5">${empty('لسه مفيش أعضاء')}</td></tr>`}</tbody></table>
  <h3>صلاحيات كل دور</h3><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:8px">${['sup', 'cs', 'admin'].map(x => `<div class="card"><b>${BRN[x]}</b>${Object.entries(BPN).map(([k, l]) => `<label class="row sp" style="padding:6px 0;border-bottom:1px solid var(--line)"><span>${l}</span><input type="checkbox" data-pr="${x}" data-pk="${k}" ${r.perm[x][k] ? 'checked' : ''}></label>`).join('')}</div>`).join('')}</div>`;
  const P = (id, b) => api('PATCH', '/api/bank/team/' + id, b).then(() => BKV.team());
  el.querySelectorAll('[data-mr]').forEach(c => (c.onchange = () => { const id = c.dataset.mr, rl = [...el.querySelectorAll(`[data-mr="${id}"]:checked`)].map(x => x.value); if (!rl.length) { c.checked = true; toast('لازم دور واحد على الأقل'); return; } P(id, { roles: rl }).then(() => toast('اتحفظ ✓')); }));
  el.querySelectorAll('[data-mpause]').forEach(b => (b.onclick = () => P(b.dataset.mpause, { paused: b.dataset.v === '1' }).then(() => toast(b.dataset.v === '1' ? 'اتعمل إجازة، وطلباته اتوزعت على زمايله' : 'رجع من الإجازة'))));
  el.querySelectorAll('[data-mact]').forEach(b => (b.onclick = () => P(b.dataset.mact, { active: b.dataset.v === '1' })));
  el.querySelectorAll('[data-munl]').forEach(b => (b.onclick = () => { if (confirm('متأكد إنك عايز تلغي ربطه؟')) P(b.dataset.munl, { unlink: 1 }); }));
  el.querySelectorAll('[data-pr]').forEach(c => (c.onchange = async () => { const perm = {}; el.querySelectorAll('[data-pr]').forEach(x => { (perm[x.dataset.pr] ||= {})[x.dataset.pk] = x.checked; }); await api('PUT', '/api/bank/settings', { perm }); toast('اتحفظت الصلاحيات ✓'); }));
  $('#baddm').onclick = () => bkAddMember();
};
function bkAddMember() {
  const roleBox = `<div class="mut">الأدوار</div>${['sup', 'admin', 'cs'].map(x => `<label style="display:block"><input type="checkbox" name="roles" value="${x}" ${x === 'sup' ? 'checked' : ''}> ${BRN[x]}</label>`).join('')}`;
  modal('<b>إضافة عضو لمتابعة الدكاترة</b>', `<input id="bmq" placeholder="ابحث في موظفين الأكاديميات بالاسم" style="width:100%"><div id="bmr" style="margin:8px 0"><p class="mut">ابحث في كل الموظفين في الأكاديميات</p></div><button class="btn g" id="bmnew" style="width:100%">مش لاقيه؟ سجّله حساب جديد</button>`);
  let t; $('#bmq').oninput = e => { clearTimeout(t); t = setTimeout(async () => { const L = await api('GET', '/api/bank/staff?q=' + encodeURIComponent(e.target.value)); $('#bmr').innerHTML = L.map(x => `<button class="card" style="width:100%;text-align:start;margin-bottom:4px" data-bpick="${x.aid}:${x.uid}"><b>${esc(x.name)}</b><div class="mut">${esc(x.where)}</div></button>`).join('') || '<p class="mut">مفيش موظف بالاسم ده</p>';
    $('#bmr').querySelectorAll('[data-bpick]').forEach(b => (b.onclick = () => { const [aid, uid] = b.dataset.bpick.split(':'); modal('<b>إضافة ' + b.querySelector('b').textContent + '</b>', `<form id="bmf">${roleBox}<button class="btn" style="margin-top:8px">إضافة</button></form>`);
      $('#bmf').onsubmit = async e2 => { e2.preventDefault(); await api('POST', '/api/bank/team', { aid, uid, roles: [...e2.target.querySelectorAll('[name=roles]:checked')].map(x => x.value) }); dlg.close(); toast('اتضاف ✓ هيدخل بنفس حسابه وهيلاقي «بنك الدكاترة» في القايمة'); BKV.team(); }; })); }, 300); };
  $('#bmnew').onclick = () => { modal('<b>تسجيل حساب جديد</b>', `<form id="bmf2"><input name="name" required placeholder="الاسم" style="width:100%;margin-bottom:6px"><input name="phone" placeholder="رقم التليفون" dir="ltr" style="width:100%;margin-bottom:6px"><input name="login" required placeholder="اسم المستخدم أو الإيميل" dir="ltr" style="width:100%;margin-bottom:6px"><input name="password" type="password" required minlength="8" placeholder="كلمة السر (8 حروف على الأقل)" style="width:100%;margin-bottom:6px">${roleBox}<button class="btn" style="margin-top:8px">إضافة</button></form>`);
    $('#bmf2').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target); await api('POST', '/api/bank/team', { name: f.get('name'), phone: f.get('phone'), login: f.get('login'), password: f.get('password'), roles: f.getAll('roles') }); dlg.close(); toast('اتضاف ✓ ابعتله اسم المستخدم وكلمة السر في رسالة خاصة'); BKV.team(); }; };
}
BKV.link = async () => {
  const me = BK.me, el = $('#bkv'), dl = me.bot ? `https://t.me/${me.bot}?start=${me.link_code}` : null;
  el.innerHTML = `<h3>ربط التليجرام</h3><p class="mut">بيظهر لك بس البوتات بتاعة الأماكن اللي إنت شغال فيها.</p>
  <div class="card row sp" style="flex-wrap:wrap;gap:8px"><div><b>🏦 بوت متابعة الدكاترة</b><div class="mut">عشان توصلك العينات والتنبيهات</div></div><div class="row" style="gap:6px;flex-wrap:wrap">${me.linked ? `${pill('✅ مربوط', 'ok')}${dl ? `<a class="btn g sm" href="${dl}" target="_blank" rel="noopener">ربط من جديد</a>` : ''}<button class="btn g sm" id="bunl">إلغاء الربط</button>` : `${pill('❌ مش مربوط', 'bad')}${dl ? `<a class="btn sm" href="${dl}" target="_blank" rel="noopener">اربط دلوقتي</a>` : '<span class="mut">البوت لسه ما اتظبطش</span>'}`}</div></div>
  ${!me.linked && me.link_code ? `<p class="mut">أو ابعت الكود ده للبوت: <b dir="ltr">${esc(me.link_code)}</b></p>` : ''}
  ${me.external ? '' : '<p class="mut">بوت الأكاديمية بتاعك بتربطه من «حسابي» زي ما هو.</p>'}`;
  if ($('#bunl')) $('#bunl').onclick = async () => { if (!confirm('متأكد إنك عايز تلغي الربط؟ مش هيوصلك أي حاجة من البوت ده لحد ما تربط تاني.')) return; await api('POST', '/api/bank/link', { unlink: 1 }); toast('اتلغى الربط'); V.bank(); };
};
// v2.29 bulk message to a group of doctors
BKV.bc = async () => {
  const r = await api('GET', '/api/bank/broadcast'), el = $('#bkv'), sel = BK.bcs || 'step:رفع العينات';
  const tpl = { 'step:رفع العينات': 'يا دكتور {الاسم} 👋\nفاضل خطوة واحدة بس: ابعت عينة من شرحك (فيديو أو لينك يوتيوب أو فوروارد).\n🔒 العينة مش بتتستخدم في أي حاجة غير التقييم.\nمستنيينك 🙏 دوس الزرار تحت وكمّل من مكانك.', inc: 'يا دكتور {الاسم} 👋\nلاحظنا إن التقديم بتاعك لسه ما خلصش. كمّل من مكانك بدوسة واحدة، والرد بيكون خلال 3 لـ 4 أيام عمل 🙏', 'st:res': 'يا دكتور {الاسم} 🌟\nإنت معانا في القائمة المميزة، وقريب جدًا هيبقى فيه احتياج في موادك. لو عندك عينة جديدة ابعتها من الزرار تحت.' };
  el.innerHTML = `${!r.has_bot ? '<div class="panel" style="border:1px solid var(--warn)">⚠️ بوت التقديم مش متربط.</div>' : ''}
  <form id="bcf" class="panel"><h3>📣 رسالة جماعية على بوت التقديم</h3><p class="mut">اختار المجموعة واكتب الرسالة. اكتب {الاسم} وهيتغير لاسم كل دكتور. الرسالة بتتبعت واحدة واحدة بهدوء عشان تليجرام ما يوقفش البوت.</p>
   ${r.segments.some(x => x.n) ? '' : '<p class="mut">مفيش دكاترة على البوت لسه، فمفيش مجموعات تبعتلها.</p>'}<label>المجموعة<select name="seg" id="bcseg">${(r.segments.some(x => x.n) ? r.segments.filter(x => x.n) : r.segments.slice(0, 1)).map(x => `<option value="${esc(x.key)}" ${x.key === sel ? 'selected' : ''}>${esc(x.label)} (${x.n})</option>`).join('')}</select></label>
   <label>الرسالة<textarea name="text" id="bctext" rows="7" required>${esc(tpl[sel] || '')}</textarea></label>
   <label class="chk"><input type="checkbox" name="btn" checked> ضيف زرار تحت الرسالة (للي ما كمّلش: «كمّل التقديم من مكانك»، وللباقي: «ابعت عينة جديدة»)</label>
   <button class="btn">ابعت للمجموعة</button></form>
  <section class="panel"><h3>اللي اتبعت قبل كده</h3>${r.log.length ? `<table class="stack"><thead><tr><th>إمتى</th><th>المجموعة</th><th>الرسالة</th><th class="n">وصلت</th></tr></thead><tbody>${r.log.map(x => `<tr><td>${fmt(x.at)}<div class="mut">${esc(x.by_name || '')}</div></td><td>${esc(x.label)}</td><td style="white-space:pre-wrap">${esc(String(x.text).slice(0, 160))}</td><td class="n">${x.sent}/${x.total}${x.failed ? ` <span class="red">(${x.failed} فشلت)</span>` : ''}${x.done_at ? '' : ' ⏳'}</td></tr>`).join('')}</tbody></table>` : '<p class="mut">مفيش رسايل جماعية لسه.</p>'}</section>`;
  $('#bcseg').onchange = () => { BK.bcs = $('#bcseg').value; if (tpl[BK.bcs] && !BK.bcEdited) $('#bctext').value = tpl[BK.bcs]; }; $('#bctext').oninput = () => (BK.bcEdited = true);
  $('#bcf').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target), opt = $('#bcseg').selectedOptions[0];
    if (!confirm(`هتتبعت لـ ${opt ? opt.textContent : ''}. متأكد؟`)) return; const x = await api('POST', '/api/bank/broadcast', { seg: f.get('seg'), text: f.get('text'), btn: f.get('btn') === 'on' }); toast(`بدأ الإرسال لـ ${x.total} دكتور ✓`); BK.bcEdited = false; setTimeout(() => BKV.bc(), 1500); };
};
BKV.set = async () => {
  const c = await api('GET', '/api/bank/settings'), el = $('#bkv'), I = (k, v, w = 80) => `<input name="${k}" type="number" value="${v}" style="width:${w}px">`;
  el.innerHTML = `<form id="bsf">
  <h3>🤖 بوت التقديم</h3><div class="card"><p class="mut">بوت منفصل، من غير أي اسم أكاديمية. اعمله من @BotFather والصق التوكن هنا.</p>${c.has_bot ? `<p>${pill('✅ شغال', 'ok')} <b dir="ltr">@${esc(c.bot_username || '')}</b></p>` : ''}<div class="row" style="gap:6px"><input id="btok" placeholder="${c.has_bot ? 'توكن جديد (لو عايز تغيّره)' : 'توكن البوت'}" dir="ltr" style="flex:1" autocomplete="off"><button type="button" class="btn sm" id="bbot">ربط</button>${c.has_bot ? '<button type="button" class="btn g sm" id="bbotx">فصل</button>' : ''}</div>
   <label style="display:block;margin-top:8px">آي دي القناة الخاصة اللي بتتحفظ فيها العينات <input name="channel_id" value="${esc(c.channel_id || '')}" dir="ltr" placeholder="-100…" style="width:100%"></label><p class="mut">ضيف البوت أدمن في القناة ومعاه صلاحية «نشر الرسائل». الرقم بيبدأ بـ -100، أو الصق لينك أي رسالة من القناة. ولو سبتها فاضية، العينات بتفضل محفوظة وبتتبعت عادي.</p>
   <div class="row" style="gap:6px"><button type="button" class="btn g sm" id="bchtest">🧪 جرّب القناة</button><button type="button" class="btn g sm" id="bchback">📤 ابعت العينات القديمة للقناة</button></div></div>
  <h3>📚 نظام الشغل للي بيتقبل</h3><div class="card"><p class="mut">فيديو أو PDF بيتبعت أوتوماتيك لأي دكتور تحوّله «شغال معانا»، مع رسالة القبول. تليجرام بيقبل لحد 50 ميجا للملف.</p>
   ${(c.onboard || []).map((f, i) => `<div class="row sp" style="padding:4px 0"><span>${/^video/.test(f.mime) ? '🎬' : '📄'} ${esc(f.title || f.name)} <span class="mut">(${Math.round(f.size / 1048576 * 10) / 10} ميجا)</span></span><button type="button" class="btn g sm" data-bobd="${i}">حذف</button></div>`).join('') || '<p class="mut">لسه مفيش ملفات</p>'}
   <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px"><input type="file" id="bobf" accept="video/*,application/pdf"><input id="bobt" placeholder="عنوان (اختياري)" style="flex:1"><button type="button" class="btn sm" id="bobup">رفع</button>${(c.onboard || []).length ? '<button type="button" class="btn g sm" id="bobtest">ابعتهملي أجربهم</button>' : ''}</div></div>
  <h3>أوزان معايير التقييم</h3><div class="card">${[['exp', 'الشرح وتوصيل المعلومة'], ['del', 'الإلقاء'], ['pre', 'العرض والكتابة على الشاشة'], ['snd', 'الصوت'], ['rate', 'الريت اليومي (بيتحسب لوحده)']].map(([k, l]) => `<div class="row sp" style="padding:4px 0"><span>${l}</span><span><input name="w_${k}" type="number" value="${c.w[k]}" style="width:80px"> %</span></div>`).join('')}<p class="mut">المجموع لازم يبقى 100% · الريت: 4 محاضرات أو أكتر = 10 · 3 = 8 · 2 = 6 · 1 = 4</p></div>
  <h3>الحدود</h3><div class="card"><div class="row sp"><span>أقل من كده في التقييم الأول = رفض</span><span>${I('t1', c.t1)} %</span></div><div class="row sp"><span>من كده أو أكتر يطلع للأدمنز</span><span>${I('t2', c.t2)} %</span></div><div class="row sp"><span>فرق بين المشرفين يعتبر كبير (تتحسب الأعلى)</span><span>${I('gap', c.gap)} درجة</span></div><div class="row sp"><span>أقل عدد دكاترة «ممتاز» في كل مادة</span><span>${I('min_exc', c.min_exc)} دكتور</span></div><div class="row sp"><span>درجة البنك اللي تعتبر «ممتاز» للاحتياطي</span><span>${I('exc', c.exc)} %</span></div><div class="row sp"><span>تنبيه لو الطلب عدّى عليه من غير تقييم</span><span>${I('stale', c.stale)} ساعة</span></div></div>
  <h3>التزام المشرفين</h3><div class="card"><div class="row sp"><span>أقل عدد تقييمات في اليوم</span><span>${I('quota', c.quota)} دكتور</span></div><div class="row sp"><span>اقتراح الخصم عن كل يوم تحت الحد</span><span>${I('ded', c.ded, 100)} جنيه</span></div></div>
  <h3>رسايل البوت</h3><p class="mut">اكتب {الاسم} و{المدة} وهيتغيروا لوحدهم</p>${[['intro', 'رسالة التعريف: أول حاجة الدكتور بيشوفها لما يفتح البوت (إحنا مين)'], ['ok', 'لما نحب نكمل معاه (شغال معانا)'], ['wait', 'المقبول الاحتياطي'], ['rej', 'اللي اترفض منّا'], ['system', 'نظام الشغل اللي بيتعرض في التقديم']].map(([k, l]) => `<div class="card" style="margin-bottom:6px"><div class="mut">${l}</div><textarea name="m_${k}" rows="5" style="width:100%">${esc(c.msgs[k])}</textarea></div>`).join('')}
  <h3>التقديم من جديد والتفكير</h3><div class="card"><div class="row sp"><span>اللي اترفض منّا يقدّم تاني بعد</span><span>${I('reap', c.reap)} يوم</span></div><div class="row sp"><span>رسالة تفكير مرة واحدة لللي وقف في النص بعد</span><span>${I('rem', c.rem)} ساعة</span></div></div>
  <button class="btn" style="margin-top:12px">حفظ الإعدادات</button></form>`;
  $('#bsf').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target), g = k => f.get(k);
    await api('PUT', '/api/bank/settings', { w: Object.fromEntries(['exp', 'del', 'pre', 'snd', 'rate'].map(k => [k, Number(g('w_' + k))])), ...Object.fromEntries(['t1', 't2', 'gap', 'stale', 'quota', 'ded', 'reap', 'rem', 'min_exc', 'exc'].map(k => [k, g(k)])), msgs: Object.fromEntries(['intro', 'ok', 'wait', 'rej', 'system'].map(k => [k, g('m_' + k)])), channel_id: g('channel_id') }); toast('اتحفظ ✓'); };
  $('#bchtest').onclick = async () => { const r = await api('POST', '/api/bank/channel/test'); r.ok ? toast('القناة شغالة ✓ شوف رسالة التجربة') : modal('<b>⚠️ القناة مش شغالة</b>', `<p>${esc(r.error)}</p><p class="mut">لو غيّرت الرقم، دوس «حفظ الإعدادات» الأول وبعدين جرّب تاني.</p>`); };
  $('#bchback').onclick = async () => { const r = await api('POST', '/api/bank/channel/backfill'); toast(`اتبعت ${r.sent} عينة${r.failed ? ` · فشل ${r.failed}: ${r.error || ''}` : ''}`); };
  $('#bobup').onclick = async () => { const f = $('#bobf').files[0]; if (!f) return toast('اختار الملف'); const fd = new FormData(); fd.append('file', f); fd.append('title', $('#bobt').value); await api('POST', '/api/bank/onboard', fd); toast('اترفع ✓'); BKV.set(); };
  document.querySelectorAll('[data-bobd]').forEach(b => (b.onclick = async () => { if (!confirm('تحذف الملف ده؟')) return; await api('DELETE', '/api/bank/onboard/' + b.dataset.bobd); BKV.set(); }));
  if ($('#bobtest')) $('#bobtest').onclick = async () => { await api('POST', '/api/bank/onboard/test'); toast('اتبعتوا لك على بوت التقديم ✓'); };
  $('#bbot').onclick = async () => { const x = await api('POST', '/api/bank/bot', { token: $('#btok').value.trim() }); toast('البوت اتربط ✓ @' + x.username); BKV.set(); };
  if ($('#bbotx')) $('#bbotx').onclick = async () => { if (!confirm('تفصل بوت التقديم؟')) return; await api('POST', '/api/bank/bot', { token: '' }); toast('اتفصل'); BKV.set(); };
};

/* ================= v2.15 بنك الجامعات ================= */
const UB = { from: null, to: null };
const ubRange = () => `from=${UB.from || ''}&to=${UB.to || ''}`;
const ubPeriod = (onCh, extra = '') => { const td = new Date().toLocaleDateString('en-CA'), back = n => new Date(Date.now() - n * 864e5).toLocaleDateString('en-CA'), m0 = td.slice(0, 8) + '01';
  const q = [['من الأول', null, null], ['الشهر ده', m0, td], ['آخر 30 يوم', back(29), td], ['آخر 90 يوم', back(89), td]];
  const html = `<div class="panel row" style="flex-wrap:wrap;gap:6px;align-items:center">${q.map(([l, a, b], i) => `<button class="btn ${UB.from === a && UB.to === b ? '' : 'g'} sm" data-ubq="${i}">${l}</button>`).join('')}<label>من <input type="date" id="ubf" value="${UB.from || ''}"></label><label>لحد <input type="date" id="ubt" value="${UB.to || ''}"></label>${extra}</div>`;
  const bind = () => { document.querySelectorAll('[data-ubq]').forEach(b => (b.onclick = () => { const [, a, c] = q[Number(b.dataset.ubq)]; UB.from = a; UB.to = c; onCh(); }));
    const ch = () => { UB.from = $('#ubf').value || null; UB.to = $('#ubt').value || null; if (UB.from && UB.to && UB.from > UB.to) [UB.from, UB.to] = [UB.to, UB.from]; onCh(); }; $('#ubf').onchange = ch; $('#ubt').onchange = ch; };
  return { html, bind }; };
const RISK = { high: ['خطر عالي', 'bad'], mid: ['خطر متوسط', 'warn'], low: ['مستقرة', 'ok'] };
const cur = c => (c === 'SAR' ? 'ريال' : 'ج');
const n0 = x => Math.round(x || 0).toLocaleString('en-US');
V.unibank = async () => {
  const r = await api('GET', '/api/unibank?' + ubRange()), per = ubPeriod(V.unibank);
  $('#main').innerHTML = `<h2>🎓 بنك الجامعات</h2><p class="note">ارفع «تقرير الكورسات الشامل» من نيرديو لكل أكاديمية لوحدها، لأي فترة. كل طالب وكل قسط بيتحفظ بتاريخه، فمفيش حاجة بتتحسب مرتين لو التقارير داخلة في بعض. وإنت بتختار الفترة اللي تتحسب عليها الأرقام.</p>
  ${per.html}
  <form id="ubup" class="panel row" style="flex-wrap:wrap;gap:8px"><b>⬆️ رفع تقرير نيرديو</b><select name="aid">${opts(r.academies.map(a => [a.id, a.name]))}</select><input type="file" name="file" accept=".xlsx" required style="flex:1"><button class="btn sm">رفع</button></form>
  ${r.data.map(a => `<section class="panel"><div class="row sp" style="flex-wrap:wrap"><h3 style="margin:0">${esc(a.academy)}</h3><div class="row" style="gap:6px">${a.unmapped ? `<button class="btn sm" data-ubmap="${a.aid}">🔗 اربط ${a.unmapped} كورس بالجامعات</button>` : `<button class="btn g sm" data-ubmap="${a.aid}">🔗 ربط الكورسات</button>`}</div></div>
    <div class="kpis">${kpi(a.universities.length, 'جامعة')}${kpi(n0(a.totals.students), 'طالب')}${kpi(n0(a.totals.net_egp), 'الصافي (ج)')}${kpi(a.totals.high, 'جامعات خطر عالي', a.totals.high > 0)}</div>
    <p class="mut">${a.last_import ? `آخر رفع: ${fmt(a.last_import.at)} · ${esc(a.last_import.file || '')} · ${a.last_import.new_payments} قسط جديد` : 'لسه ما اترفعش تقرير للأكاديمية دي'}</p>
    ${a.universities.map(u => `<div class="card" style="margin-bottom:8px;border-inline-start:4px solid var(--${RISK[u.risk.level][1]})"><div class="row sp" style="flex-wrap:wrap"><b style="font-size:17px">${esc(u.name)} <span class="mut">(${u.currency === 'SAR' ? 'ريال' : 'جنيه'})</span></b><span>${pill(...RISK[u.risk.level])} ${pill('التوصية: ' + u.recommendation, 'pd')}</span></div>
      <div class="mut" style="margin:4px 0">${u.students} طالب · المدفوع ${n0(u.paid)} ${cur(u.currency)} · الصافي ${n0(u.net_egp)} ج · متبقي على الطلبة ${n0(u.remain)} ${cur(u.currency)} (${u.owing} طالب)${u.profit != null ? ` · <b style="color:var(--${u.profit < 0 ? 'bad' : 'ok'})">الربح ${n0(u.profit)} ج</b>` : ''} · ${u.batches.length} دفعة · مشاكل مفتوحة ${u.open_problems}</div>
      ${u.risk.reasons.length ? `<ul style="margin:4px 0;padding-inline-start:18px">${u.risk.reasons.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      <div class="row" style="gap:6px"><button class="btn g sm" data-ubd="${a.aid}:${u.id}">📊 الموديولات</button><button class="btn g sm" data-ubs="${a.aid}:${u.id}">⚙️ التكلفة والخطر</button></div></div>`).join('') || empty('لسه مفيش جامعات متربطة. ارفع التقرير واربط الكورسات.')}</section>`).join('')}
  ${r.imports.length ? `<details class="panel"><summary><b>سجل الرفع</b></summary><table class="stack"><tbody>${r.imports.map(i => `<tr><td>${fmt(i.at)}</td><td>${esc((r.academies.find(a => a.id === i.aid) || {}).name || '')}</td><td>${esc(i.file || '')}</td><td class="mut">${i.courses} كورس · ${i.students} طالب · ${i.new_payments} قسط جديد من ${i.payments}</td></tr>`).join('')}</tbody></table></details>` : ''}`;
  per.bind();
  $('#ubup').onsubmit = async e => { e.preventDefault(); const fd = new FormData(e.target); await ubUpload(fd); };
  document.querySelectorAll('[data-ubmap]').forEach(b => (b.onclick = () => ubMap(Number(b.dataset.ubmap))));
  const find = k => { const [aid, uid] = k.split(':').map(Number); return r.data.find(a => a.aid === aid).universities.find(u => u.id === uid); };
  document.querySelectorAll('[data-ubd]').forEach(b => (b.onclick = () => { const u = find(b.dataset.ubd);
    modal(`<b>${esc(u.name)} · الموديولات</b>`, `<table class="stack"><thead><tr><th>الموديول</th><th>الدفعة</th><th class="n">الطلبة</th><th class="n">كمّل من اللي قبله</th><th class="n">جديد في الفترة</th><th class="n">الصافي (ج)</th><th class="n">متبقي</th><th class="n">محاضرات</th><th class="n">ج للمحاضرة</th></tr></thead><tbody>${u.modules.map(m => `<tr><td><b>${esc(m.name)}</b></td><td>${esc(m.batch || '—')}</td><td class="n">${m.students}</td><td class="n">${m.kept_from_prev == null ? '—' : `${m.kept_from_prev} من ${m.prev_students}`}</td><td class="n">${m.new_in_period}</td><td class="n">${n0(m.net_egp)}</td><td class="n">${n0(m.remain)} (${m.owing})</td><td class="n">${m.lectures ?? '—'}</td><td class="n">${m.per_lecture ?? '—'}</td></tr>`).join('')}</tbody></table>
      <p class="mut">عدد المحاضرات بيدخّله ماسك الدفعة أو خدمة العملاء من صفحة «الجامعات/دفعاتي». الدفعات: ${u.batches.map(b => `${esc(b.code)} (متوقع ${b.expected || '—'} · آخر عدد ${b.subs_cs ?? '—'}${b.exam ? ' · امتحان ' + esc(b.exam) : ''})`).join('، ') || '—'}</p>`); }));
  document.querySelectorAll('[data-ubs]').forEach(b => (b.onclick = () => { const u = find(b.dataset.ubs), [aid] = b.dataset.ubs.split(':');
    modal(`<b>${esc(u.name)} · التكلفة والخطر</b>`, `<form id="ubmf"><label>التكلفة التقريبية في الشهر (${u.currency === 'SAR' ? 'بالريال' : 'بالجنيه'})<input name="cost" type="number" min="0" value="${u.cost ?? ''}" placeholder="دكاترة + موظفين + أي حاجة"></label>
      <label style="display:block;margin-top:8px"><input type="checkbox" name="risk_manual" ${u.risk.manual ? 'checked' : ''}> علّمها «خطر عالي» بإيدي</label><label>السبب<textarea name="risk_reason" rows="2" placeholder="مثلًا: الموديول اللي فات كان 80 والموديول ده 40 عشان المنافس نزّل السعر">${esc(u.risk.reason)}</textarea></label>
      <label>ملاحظة<textarea name="note" rows="2">${esc(u.note)}</textarea></label><button class="btn" style="margin-top:8px">حفظ</button></form>`);
    $('#ubmf').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target); await api('PUT', '/api/unibank/meta', { aid, university_id: u.id, cost: f.get('cost'), risk_manual: f.get('risk_manual') === 'on', risk_reason: f.get('risk_reason'), note: f.get('note') }); }; }));
};
async function ubUpload(fd) {
  const r = await api('POST', '/api/unibank/import', fd);
  if (r.need_account) {
    modal('<b>أنهي حساب في نيرديو بتاع الأكاديمية دي؟</b>', `<p class="mut">الملف فيه أكتر من حساب. اختار حساب الأكاديمية، والسيستم هيفتكره المرة الجاية.</p>${r.need_account.filter(a => a.account).map(a => `<button class="card" style="width:100%;text-align:start;margin-bottom:4px" data-ubacc="${esc(a.account)}" ${a.aid && a.aid !== Number(fd.get('aid')) ? 'disabled' : ''}><b dir="ltr">${esc(a.account)}</b><div class="mut">${a.courses} كورس · ${a.subs} اشتراك${a.academy ? ' · متربط بـ ' + esc(a.academy) : ''}</div></button>`).join('')}`);
    document.querySelectorAll('[data-ubacc]').forEach(b => (b.onclick = async () => { fd.set('account', b.dataset.ubacc); dlg.close(); await ubUpload(fd); }));
    return;
  }
  toast(`اترفع ✓ ${r.courses} كورس · ${r.new_payments} قسط جديد`); await V.unibank();
  if (r.unmapped) ubMap(Number(fd.get('aid')));
}
async function ubMap(aid) {
  const r = await api('GET', `/api/unibank/${aid}/courses`);
  const uo = v => opts(r.universities.map(u => [u.id, u.name]), v, '— اختار الجامعة —');
  const mo = (bid, v) => { const b = r.batches.find(x => x.id === Number(bid)); return opts((b ? b.modules : []).map(m => [m.id, `${m.name}${m.code ? ' · ' + m.code : ''}`]), v, b && b.modules.length ? '— اختار —' : '—'); };
  const bo = (uid, v) => opts(r.batches.filter(b => !uid || b.university_id === Number(uid)).map(b => [b.id, `${b.code} · ${b.year}`]), v, '— الدفعة (اختياري) —');
  modal('<b>🔗 ربط كورسات نيرديو بالجامعات</b>', `<p class="mut">مرة واحدة بس لكل كورس، والسيستم بيفتكرها. لما تدوس «حفظ الربط» كل الصفوف بتتحفظ زي ما هي، بما فيها الجامعات المقترحة. اللي مش تبع جامعة (تجربة، كورس عام) علّم عليه «تجاهل».</p>
  <form id="ubmapf" data-keep><table class="stack"><thead><tr><th>الكورس</th><th class="n">اشتراكات</th><th>الجامعة</th><th>الدفعة</th><th>موديول الأكاديمية</th><th>كود</th><th>تجاهل</th></tr></thead><tbody>${r.courses.map((c, i) => `<tr data-i="${i}"><td><b dir="ltr">${esc(c.name)}</b><div class="mut">${c.currency || ''}${c.auto && c.university_id ? ' · <span style="color:var(--warn)">جامعة مقترحة، راجعها</span>' : ''}</div></td><td class="n">${c.subs}</td><td><select data-f="university_id">${uo(c.university_id)}</select></td><td><select data-f="batch_id">${bo(c.university_id, c.batch_id)}</select></td><td><select data-f="module_id">${mo(c.batch_id, c.module_id)}</select></td><td><input data-f="module" value="${esc(c.module || '')}" style="width:6em" dir="ltr"></td><td><input type="checkbox" data-f="ignore" ${c.ignore ? 'checked' : ''}></td></tr>`).join('')}</tbody></table><button class="btn" style="margin-top:8px">حفظ الربط</button></form>`);
  document.querySelectorAll('#ubmapf [data-f="university_id"]').forEach(s => (s.onchange = () => { const tr = s.closest('tr'); tr.querySelector('[data-f="batch_id"]').innerHTML = bo(s.value, ''); }));
  document.querySelectorAll('#ubmapf [data-f="batch_id"]').forEach(s => (s.onchange = () => { s.closest('tr').querySelector('[data-f="module_id"]').innerHTML = mo(s.value, ''); }));
  $('#ubmapf').onsubmit = async e => { e.preventDefault(); const rows = [...document.querySelectorAll('#ubmapf tbody tr')].map(tr => { const c = r.courses[Number(tr.dataset.i)], g = f => tr.querySelector(`[data-f="${f}"]`); return { key: c.key, university_id: g('university_id').value || null, batch_id: g('batch_id').value || null, module_id: g('module_id').value || (g('batch_id').value && !c.module_id ? undefined : null), module: g('module').value, ignore: g('ignore').checked }; });
    await api('PUT', '/api/unibank/map', { rows }); dlg.close(); toast('اتحفظ الربط ✓'); V.unibank(); };
}
/* ----- عدد محاضرات الموديولات (للموظفين) ----- */
async function modulesPanel() {
  let L = []; try { L = await api('GET', '/api/modules'); } catch { return; }
  if (!L.length) return;
  const box = document.createElement('section'); box.className = 'panel';
  box.innerHTML = `<h3>📚 عدد محاضرات كل موديول</h3><p class="mut">اكتب كام محاضرة في كل موديول في دفعاتك. الإدارة بتحسب منه تكلفة ومكسب كل موديول.</p><table class="stack"><tbody>${L.map(m => `<tr><td><b dir="ltr">${esc(m.name)}</b><div class="mut">${esc(m.batch)}</div></td><td><input type="number" min="0" data-ml="${esc(m.key)}" value="${m.lectures ?? ''}" placeholder="عدد المحاضرات" style="width:9em"></td><td class="mut">${m.lectures_by ? 'آخر تعديل: ' + esc(m.lectures_by) : ''}</td></tr>`).join('')}</tbody></table>`;
  $('#main').append(box);
  box.querySelectorAll('[data-ml]').forEach(i => (i.onchange = async () => { await api('PUT', '/api/modules', { key: i.dataset.ml, lectures: i.value }); toast('اتحفظ ✓'); }));
}
/* ================= v2.15 خانة Claude ================= */
const CLS = { parts: null, thread: null };
V.claude = async () => {
  const m = await api('GET', '/api/claude/meta'), per = ubPeriod(V.claude);
  CLS.parts ||= Object.keys(m.parts);
  const qs = () => `${ubRange()}&parts=${CLS.parts.join(',')}`;
  $('#main').innerHTML = `<h2>🤖 Claude</h2><p class="note">تقرير شامل عن كل حاجة في الأكاديميات لأي فترة: تنسخه، أو تنزّله PDF، أو تسأل Claude هنا على طول وهو قدامه التقرير.</p>
  ${per.html}
  <div class="panel" style="border-color:var(--p)"><div class="row sp" style="flex-wrap:wrap;gap:8px"><div><b>⚡ التقرير الكامل بضغطة واحدة</b><div class="mut">كل صفحات اللوحة بالتفصيل (${Object.keys(m.parts).length} قسم) للفترة اللي فوق، جاهز تلصقه في Claude.</div></div><div class="row" style="gap:6px"><button class="btn a" id="clall">📋 انسخ التقرير الكامل</button><a class="btn g sm" href="/api/claude/report.pdf?${ubRange()}&parts=${Object.keys(m.parts).join(',')}" target="_blank" rel="noopener">📄 PDF</a><a class="btn g sm" href="/api/claude/report.txt?${ubRange()}&parts=${Object.keys(m.parts).join(',')}" download>⬇️ ملف</a></div></div></div>
  <details class="panel"><summary><b>أو اختار أقسام معينة</b></summary><div class="row" style="flex-wrap:wrap;gap:10px;margin-top:6px">${Object.entries(m.parts).map(([k, l]) => `<label><input type="checkbox" data-clp="${k}" ${CLS.parts.includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}</div>
   <div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap"><button class="btn sm" id="clcopy">📋 انسخ التقرير</button><a class="btn g sm" id="clpdf" href="/api/claude/report.pdf?${qs()}" target="_blank" rel="noopener">📄 نزّل PDF</a></div></details>
  <section class="panel"><div class="row sp"><h3 style="margin:0">💬 اسأل Claude</h3><button class="btn g sm" id="clnew">+ شات جديد</button></div>
   ${m.ai ? '' : '<p class="mut" style="color:var(--warn)">مفتاح الـ AI (Claude أو ChatGPT) مش متظبط على السيرفر، فالشات هنا مش هيرد. انسخ التقرير وابعته في شات Claude عادي، أو خلي المبرمج يحط ANTHROPIC_API_KEY في ملف .env.</p>'}
   <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2.4fr);gap:10px" class="clg"><div id="clth">${m.threads.map(t => `<button class="card" style="width:100%;text-align:start;margin-bottom:4px;${t.id === CLS.thread ? 'outline:2px solid var(--p)' : ''}" data-clt="${t.id}"><b>${esc(t.title)}</b><div class="mut">${esc(t.from_day || 'من الأول')} → ${esc(t.to_day || 'النهارده')}</div></button>`).join('') || '<p class="mut">لسه مفيش شاتات</p>'}</div>
   <div><div id="clmsgs" style="max-height:60vh;overflow:auto"></div><form id="clf" data-keep class="row" style="gap:6px;margin-top:8px"><textarea name="message" rows="2" style="flex:1" placeholder="مثلًا: الدنيا رايحة بيا على فين؟ أوقف في أنهي جامعات؟"></textarea><button class="btn">إرسال</button></form>
   <div class="row" style="gap:4px;flex-wrap:wrap;margin-top:6px">${['الدنيا رايحة بيا على فين؟', 'أنهي جامعات أكمّل فيها وأنهي أوقف؟', 'أنهي دكاترة أوقف معاهم؟', 'أنهي موظفين أوقف معاهم أو أكافئهم؟', 'خطة الأسبوعين الجايين'].map(t => `<button class="btn g sm" data-clq="${esc(t)}">${esc(t)}</button>`).join('')}</div></div></div></section>
  <section class="panel"><div class="row sp"><h3 style="margin:0">📅 الأكاديمية يوم بيوم</h3><button class="btn g sm" id="clbrief">اعمل ملخص النهارده دلوقتي</button></div><p class="mut">كل يوم الساعة 11 بالليل Claude بيكتب ملخص اليوم، ويوصلك على التليجرام.</p>${m.briefs.map(b => `<details class="card" style="margin-bottom:4px"><summary><b>${esc(b.day)}</b>${b.ai ? '' : ' <span class="mut">(من غير Claude)</span>'}</summary><div style="white-space:pre-wrap;margin-top:6px">${esc(b.text)}</div></details>`).join('') || '<p class="mut">لسه مفيش ملخصات</p>'}</section>`;
  per.bind();
  document.querySelectorAll('[data-clp]').forEach(c => (c.onchange = () => { CLS.parts = [...document.querySelectorAll('[data-clp]:checked')].map(x => x.dataset.clp); if (!CLS.parts.length) { c.checked = true; CLS.parts = [c.dataset.clp]; } $('#clpdf').href = '/api/claude/report.pdf?' + qs(); }));
  const copyText = async t => { try { await navigator.clipboard.writeText(t.text); toast(`اتنسخ ✓ (${Math.round(t.text.length / 1000)} ألف حرف) · الصقه في شات Claude`); } catch { modal('<b>التقرير</b>', `<textarea readonly rows="16" style="width:100%">${esc(t.text)}</textarea>`); } };
  $('#clall').onclick = async () => { $('#clall').disabled = true; $('#clall').textContent = '⏳ بيتجمع…'; try { await copyText(await api('GET', `/api/claude/report?${ubRange()}&parts=${Object.keys(m.parts).join(',')}`)); } finally { $('#clall').disabled = false; $('#clall').textContent = '📋 انسخ التقرير الكامل'; } };
  $('#clcopy').onclick = async () => { const t = await api('GET', '/api/claude/report?' + qs()); try { await navigator.clipboard.writeText(t.text); toast('اتنسخ ✓ الصقه في شات Claude'); } catch { modal('<b>التقرير</b>', `<textarea readonly rows="16" style="width:100%">${esc(t.text)}</textarea>`); } };
  const showMsgs = msgs => { $('#clmsgs').innerHTML = msgs.map(x => `<div class="card" style="margin-bottom:6px;${x.role === 'user' ? 'background:var(--soft,#eef3ff)' : ''}"><div class="mut">${x.role === 'user' ? 'إنت' : '🤖 Claude'}</div><div style="white-space:pre-wrap">${esc(x.content)}</div></div>`).join('') || '<p class="mut">اسأل أي حاجة عن الأكاديميات في الفترة اللي اخترتها.</p>'; $('#clmsgs').scrollTop = 1e9; };
  const openT = async id => { CLS.thread = id; const t = await api('GET', '/api/claude/threads/' + id); showMsgs(t.msgs); document.querySelectorAll('[data-clt]').forEach(b => (b.style.outline = Number(b.dataset.clt) === id ? '2px solid var(--p)' : '')); };
  if (CLS.thread && m.threads.some(t => t.id === CLS.thread)) await openT(CLS.thread); else { CLS.thread = null; showMsgs([]); }
  document.querySelectorAll('[data-clt]').forEach(b => (b.onclick = () => openT(Number(b.dataset.clt))));
  $('#clnew').onclick = () => { CLS.thread = null; showMsgs([]); document.querySelectorAll('[data-clt]').forEach(b => (b.style.outline = '')); };
  const send = async text => { if (!text.trim()) return; const prev = $('#clmsgs').innerHTML; $('#clmsgs').insertAdjacentHTML('beforeend', `<div class="card" style="margin-bottom:6px"><div class="mut">إنت</div><div style="white-space:pre-wrap">${esc(text)}</div></div><div class="card mut" id="clwait">🤖 Claude بيقرا التقرير ويفكر… (ممكن ياخد دقيقة)</div>`);
    try { const r = await api('POST', '/api/claude/chat', { thread_id: CLS.thread, message: text, from: UB.from, to: UB.to, parts: CLS.parts }); const was = CLS.thread; CLS.thread = r.thread_id; if (!was) return V.claude(); await openT(r.thread_id); } catch { $('#clmsgs').innerHTML = prev; } };
  $('#clf').onsubmit = e => { e.preventDefault(); const t = e.target.message.value; e.target.message.value = ''; send(t); };
  document.querySelectorAll('[data-clq]').forEach(b => (b.onclick = () => send(b.dataset.clq)));
  $('#clbrief').onclick = async () => { toast('بيتعمل…'); await api('POST', '/api/claude/brief'); V.claude(); };
};


/* ================= v2.16 الملفات المرسلة ================= */
const FR = { day: null };
// v2.30 bulk message panel (leaders bot / team bot)
async function bcPanel(kind, el) {
  const r = await api('GET', '/api/broadcast/' + kind), any = r.segments.some(x => x.n);
  const who = kind === 'leaders' ? 'الليدرز على بوت الليدرز' : 'الفريق على بوت الفريق';
  el.innerHTML = `<form id="bcf2" class="panel"><h3>📣 رسالة جماعية لـ${who}</h3><p class="mut">اختار المجموعة واكتب الرسالة. اكتب {الاسم} وهيتغير لاسم كل واحد. الرسايل بتتبعت واحدة واحدة بهدوء عشان تليجرام ما يوقفش البوت.</p>
    ${any ? '' : '<p class="mut">مفيش حد مربوط بالبوت لسه.</p>'}<label>المجموعة<select name="seg">${r.segments.map(x => `<option value="${esc(x.key)}" ${x.n ? '' : 'disabled'}>${esc(x.label)} (${x.n})</option>`).join('')}</select></label>
    <label>الرسالة<textarea name="text" rows="5" required placeholder="${kind === 'leaders' ? 'أهلًا يا {الاسم} 👋 …' : 'فريقنا الجميل…'}"></textarea></label><button class="btn" ${any ? '' : 'disabled'}>ابعت للمجموعة</button></form>
    <section class="panel"><h3>اللي اتبعت قبل كده</h3>${r.log.length ? `<table class="stack"><thead><tr><th>إمتى</th><th>المجموعة</th><th>الرسالة</th><th class="n">وصلت</th></tr></thead><tbody>${r.log.map(x => `<tr><td>${fmt(x.at)}<div class="mut">${esc(x.by_name || '')}</div></td><td>${esc(x.label)}</td><td style="white-space:pre-wrap">${esc(String(x.text).slice(0, 160))}</td><td class="n">${x.sent}/${x.total}${x.failed ? ` <span class="red">(${x.failed} ما وصلتش)</span>` : ''}${x.done_at ? '' : ' ⏳'}</td></tr>`).join('')}</tbody></table>` : '<p class="mut">مفيش رسايل جماعية لسه.</p>'}</section>`;
  $('#bcf2').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target), opt = e.target.seg.selectedOptions[0]; if (!confirm(`هتتبعت لـ ${opt ? opt.textContent : ''}. متأكد؟`)) return;
    const x = await api('POST', '/api/broadcast/' + kind, { seg: f.get('seg'), text: f.get('text') }); toast(`بدأ الإرسال لـ ${x.total} ✓`); setTimeout(() => bcPanel(kind, el), 1500); };
}
/* v2.27 الليدرز والملفات */
const LDS = { tab: '', st: 'open', bid: '', q: '', sb: '', sm: '', sq: '' };
const ldAgo = t => { if (!t) return ''; const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'دلوقتي' : m < 60 ? `من ${m} دقيقة` : m < 1440 ? `من ${Math.floor(m / 60)} ساعة` : `من ${Math.floor(m / 1440)} يوم`; };
const ldStC = { new: 'warn', sup: 'rv', doctor: 'pd', done: 'ok', dup: 'pd', cancel: 'bad', reused: 'ok' };
function ldStep(lbl, at, open, min, late, sla) { return `<div class="row" style="gap:6px;align-items:center;font-size:.92em">${at ? '✔️' : open ? '⏳' : '▫️'} <span>${lbl}</span> ${at ? `<span class="mut">${fmt(at)} · بعد ${min} د</span>` : open ? `<span class="${late ? 'red' : 'mut'}">بقاله ${min} د${late ? ` · متأخر (المفروض ${sla})` : ''}</span>` : ''}${at && late ? ' <span class="red">متأخر</span>' : ''}</div>`; }
function ldCard(f, r) {
  const can = r.can_act, c = r.cfg, nxt = [];
  if (can && f.status === 'new') nxt.push(`<button class="btn sm" data-lfa="sup:${f.id}">✏️ اتعدلت واتبعتت للمشرف</button>`);
  if (can && ['new', 'sup'].includes(f.status)) nxt.push(`<button class="btn g sm" data-lfa="reused:${f.id}" title="قارنتها بملف السنة اللي فاتت ولقيتها زي ما هي">♻️ مش متغيرة عن السنة اللي فاتت</button>`);
  if (can && ['new', 'sup'].includes(f.status)) nxt.push(`<button class="btn ${f.status === 'sup' ? '' : 'g'} sm" data-lfa="doctor:${f.id}">👨‍⚕️ اتبعتت للدكتور</button>`);
  if (can && ['new', 'sup', 'doctor'].includes(f.status)) nxt.push(`<button class="btn ${f.status === 'doctor' ? '' : 'g'} sm" data-lfa="done:${f.id}">✅ اتشرحت</button>`);
  if (can && ['new', 'sup'].includes(f.status)) nxt.push(`<button class="btn g sm" data-lfc="${f.id}" data-dup="1">🔁 اتبعتت قبل كده</button>`);
  return `<div class="card" style="margin-bottom:8px;${(f.sup_open && f.sup_late) || (f.doc_open && f.doc_late) ? 'border:1px solid var(--bad)' : ''}">
   <div class="row sp" style="gap:6px;flex-wrap:wrap"><b style="font-size:1.05em">${esc(f.title || f.file_name || '—')}</b><span>${pill(f.status_label, ldStC[f.status] || 'pd')}${f.score ? ` ${pill(Math.round(f.score * 100) + '%', 'pd')}` : ''}</span></div>
   <div class="mut" style="margin:3px 0">${esc(f.subject || '—')} · ${esc(f.type_label)} · دفعة ${esc(f.batch || '')}${f.module ? ` · مديول ${esc(f.module)}` : ''} · ${f.by_cs ? `🎧 من خدمة العملاء (${esc(f.by_cs)})` : `من الليدر ${esc(f.leader || '—')}`} · وصل ${fmt(f.received_at)} (${ldAgo(f.received_at)})</div>
   ${f.doc_open && f.esc_late ? '<div class="red">🚨 عدّت كمان مهلة المشرف</div>' : f.doc_open && f.doc_late ? '<div class="red">⏰ اتأخرت على ماسك الدفعة، المشرف لازم يعملها</div>' : ''}${f.by_sup ? '<div class="mut">المشرف هو اللي بعتها للدكتور</div>' : ''}${f.uploaded === true ? '<div style="color:var(--accent)">🟢 اترفعت على الداشبورد</div>' : f.uploaded === false ? '<div class="mut">⚪ لسه ما اترفعتش على الداشبورد</div>' : ''}${['dup', 'cancel', 'reused'].includes(f.status) ? '' : ldStep('اتعدلت واتبعتت للمشرف', f.sup_at, f.sup_open, f.sup_min, f.sup_late, c.sla_sup) + ldStep('اتبعتت للدكتور', f.doc_at, f.doc_open, f.doc_min, f.doc_late, c.sla_doc) + ldStep('اتشرحت', f.done_at, false)}
   ${f.lecture_id ? `<div class="mut">مربوطة بمحاضرة #${f.lecture_id}</div>` : ''}${f.note || f.note_kind ? `<div style="margin-top:4px">📝 <b>${esc(f.note_label || 'ملاحظة')}</b>${f.note ? `: ${esc(f.note)}` : ''} <span class="mut">— ${esc(f.note_by || '')}</span></div>` : ''}
   <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px">${nxt.join('')}<button class="btn g sm" data-lfc="${f.id}">🔍 قارن</button>${f.has_file ? `<a class="btn g sm" href="/api/lfiles/${f.id}/file" target="_blank">📥 الملف</a>` : ''}${f.link ? `<a class="btn g sm" href="${esc(f.link)}" target="_blank" rel="noopener">🔗 اللينك</a>` : ''}${can ? `<button class="btn g sm" data-lfn="${f.id}">📝 ملاحظة</button>${['sup', 'doctor', 'done', 'dup', 'cancel', 'reused'].includes(f.status) ? `<button class="btn g sm" data-lfa="undo:${f.id}" title="رجّع خطوة">↩️</button>` : ''}` : ''}</div></div>`;
}
async function ldCompare(id, dupMode) {
  const r = await api('GET', `/api/lfiles/${id}/similar`), f = r.file, can = ['admin', 'supervisor', 'coordinator'].includes(ME.role);
  const rowS = x => `<div class="card" style="margin-bottom:6px"><div class="row sp"><b>${esc(x.title)}</b>${pill(Math.round((x.score || 0) * 100) + '%', x.score >= 0.6 ? 'ok' : 'pd')}</div><div class="mut">${x.kind === 'file' ? 'ملف ليدر' : `محاضرة اتبعتت للدكتور${x.doctor ? ` (${esc(x.doctor)})` : ''}`} · ${esc(x.subject || '—')} · ${esc(({ theory: 'نظري', practical: 'عملي', revision: 'مراجعة' })[x.type] || x.type || '')} · ${pill(x.status_label, x.status === 'done' ? 'ok' : 'pd')} · ${fmt(x.at)}${x.same_file ? ' · <b class="red">نفس الملف بالظبط</b>' : ''}${x.ai_why ? `<div>🤖 ${esc(x.ai_why)}</div>` : ''}</div>
    <div class="row" style="gap:6px;margin-top:4px">${x.kind === 'file' ? `<a class="btn g sm" target="_blank" href="/api/lfiles/${x.id}/file">📥 افتح الملف</a>` : ''}${can && ['new', 'sup'].includes(f.status) ? `<button class="btn sm" data-ldup="${x.key}">🔁 دي نفسها: اتبعتت قبل كده</button>` : ''}</div></div>`;
  const draw = (list, ai) => { $('#ldcl').innerHTML = list.length ? list.map(rowS).join('') : `<p class="mut">${ai ? 'مسؤول المطابقة مش شايف محاضرة هي نفسها.' : 'مفيش محاضرة شبهها في الدفعة دي.'}</p>`;
    document.querySelectorAll('[data-ldup]').forEach(b => (b.onclick = async () => { const k = b.dataset.ldup; await api('POST', `/api/lfiles/${id}/act`, { act: 'dup', [k[0] === 'f' ? 'dup_of' : 'dup_lecture']: k.slice(1) }); toast('اتسجلت إنها اتبعتت قبل كده ✓'); dlg.close(); V.leaders(); })); };
  modal(dupMode ? '🔁 اتبعتت قبل كده؟ اختار هي نفس أنهي واحدة' : '🔍 مقارنة الملف', `<div class="panel"><b>${esc(f.title)}</b><div class="mut">${esc(f.subject || '—')} · ${esc(f.type_label)} · دفعة ${esc(f.batch)}</div>${f.has_file ? `<a class="btn g sm" target="_blank" href="/api/lfiles/${f.id}/file" style="margin-top:6px">📥 افتح الملف ده</a>` : ''}</div>
    <div class="row sp" style="margin:8px 0"><b>محاضرات شبهها في الدفعة</b><button class="btn a sm" id="ldai">🔎 قارن بالمعنى</button></div><div id="ldcl"></div><p class="mut">المقارنة بتفهم الاختصارات واختلاف الكتابة (Lec 3 = محاضرة 3، Cardio = Cardiovascular). لو الاسم عربي والتاني إنجليزي، المقارنة بتفهمه.</p>`);
  draw(r.similar);
  $('#ldai').onclick = async () => { $('#ldai').disabled = true; $('#ldai').textContent = '🔎 بيقارن…'; try { draw(await api('POST', `/api/lfiles/${id}/ai-compare`), true); } finally { const b = $('#ldai'); if (b) { b.disabled = false; b.textContent = '🔎 قارن بالمعنى'; } } };
}
function ldNote(id) {
  modal('📝 ملاحظة على الملف', `<form id="ldnf"><label>النوع<select name="note_kind">${opts([['other', 'ملاحظة'], ['cancelled', 'المحاضرة اتلغت'], ['not_ours', 'مش علينا نشرحها'], ['done_before', 'اتشرحت قبل كده']], 'other')}</select></label><label>التفاصيل<textarea name="note" placeholder="اكتب اللي حصل (بيوصل لخدمة العملاء)"></textarea></label>
    <div class="row" style="gap:6px"><button class="btn" name="a" value="note">حفظ الملاحظة</button><button class="btn r" name="a" value="cancel">اقفلها (مش هتتشرح)</button></div></form>`);
  $('#ldnf').onsubmit = async e => { e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)); await api('POST', `/api/lfiles/${id}/act`, { act: e.submitter.value, ...fd }); toast('اتحفظت ✓'); dlg.close(); V.leaders(); };
}
V.leaders = async () => {
  const my = LDS.seq = (LDS.seq || 0) + 1, stale = () => my !== LDS.seq || view !== 'leaders'; // a newer click wins
  const me = ME.role, staff = ['admin', 'supervisor', 'coordinator'].includes(me); LDS.tab ||= me === 'cs' ? 'search' : 'files';
  const tabs = [['files', '📥 الملفات'], ['search', '🔎 دوّر على محاضرة'], ...(staff || me === 'cs' ? [['leaders', '👥 الليدرز']] : []), ...(['admin', 'supervisor'].includes(me) ? [['msgs', '✉️ الرسايل والفيدباك'], ['bc', '📣 رسالة جماعية']] : []), ...(me === 'admin' ? [['set', '⚙️ الإعداد']] : [])];
  $('#main').innerHTML = `<div class="tabs row" style="gap:6px;flex-wrap:wrap;margin-bottom:10px">${tabs.map(([k, l]) => `<button class="btn ${LDS.tab === k ? '' : 'g'} sm" data-ldt="${k}">${l}</button>`).join('')}</div><div id="ldv"></div>`;
  document.querySelectorAll('[data-ldt]').forEach(b => (b.onclick = () => { LDS.tab = b.dataset.ldt; V.leaders(); }));
  const lv = await api('GET', '/api/leaders'); if (stale()) return; const el = $('#ldv'), bopts = lv.batches.map(b => [b.id, `${b.code} · ${b.uni || ''}`]);
  const bind = () => {
    el.querySelectorAll('[data-lfa]').forEach(b => (b.onclick = async () => { const [a, id] = b.dataset.lfa.split(':'); if (a === 'undo' && !confirm('ترجع الخطوة الأخيرة؟')) return; await api('POST', `/api/lfiles/${id}/act`, { act: a }); toast('اتسجل ✓'); V.leaders(); }));
    el.querySelectorAll('[data-lfc]').forEach(b => (b.onclick = () => ldCompare(b.dataset.lfc, !!b.dataset.dup))); el.querySelectorAll('[data-lfn]').forEach(b => (b.onclick = () => ldNote(b.dataset.lfn)));
  };
  if (LDS.tab === 'files') {
    const qs = new URLSearchParams({ status: LDS.st === 'all' ? '' : LDS.st, batch_id: LDS.bid, q: LDS.q }), r = await api('GET', '/api/lfiles?' + qs), st = staff && me !== 'coordinator' ? await api('GET', '/api/lfiles/stats').catch(() => []) : []; if (stale()) return;
    el.innerHTML = `${!lv.bot ? `<div class="panel" style="border:1px solid var(--warn)">⚠️ بوت الليدرز لسه مش متربط.${me === 'admin' ? ' اربطه من «⚙️ الإعداد».' : ' كلّم الأدمن يربطه.'}</div>` : ''}
    <p class="note">كل ملف الليدر بيبعته بيوصل لماسك الدفعة على البوت ومعاه الزراير. المفروض يتبعت للمشرف خلال ${r.cfg.sla_sup} دقيقة وللدكتور خلال ${r.cfg.sla_doc} دقيقة من وصوله (في مواعيد الشغل)، ولو ماسك الدفعة ما لحقش بتروح للمشرف يعملها خلال ${r.cfg.sla_esc} دقيقة زيادة. السرعة دي داخلة في النقط. ولما المحاضرة تتبعت للدكتور من المنصة باسم شبهه، بتتربط لوحدها، ولما الدكتور يسلّم الفيديو بتبقى «اتشرحت» لوحدها.</p>
    ${st.length ? `<div class="panel"><b>ماسكين الدفعات: آخر 30 يوم</b><table class="stack"><thead><tr><th>الاسم</th><th class="n">ملفات</th><th class="n">مستنية</th><th class="n">متوسط للمشرف</th><th class="n">متوسط للدكتور</th><th class="n">اتأخر للمشرف</th><th class="n">اتأخر للدكتور</th></tr></thead><tbody>${st.map(x => `<tr><td><b>${esc(x.name)}</b></td><td class="n">${x.files}</td><td class="n">${x.open}</td><td class="n">${x.sup_avg ?? '—'} د</td><td class="n">${x.doc_avg ?? '—'} د</td><td class="n ${x.sup_late ? 'red' : ''}">${x.sup_late}</td><td class="n ${x.doc_late ? 'red' : ''}">${x.doc_late}</td></tr>`).join('')}</tbody></table></div>` : ''}
    <div class="panel row" style="flex-wrap:wrap;gap:6px;align-items:center">${[['open', 'المفتوحة'], ['late', '⏰ المتأخرة'], ['new', 'مستنية تعديل'], ['sup', 'عند المشرف'], ['doctor', 'عند الدكتور'], ['done', 'اتشرحت'], ['reused', 'مش متغيرة'], ['dup', 'مكررة'], ['cancel', 'ملغية'], ['all', 'الكل']].map(([k, l]) => `<button class="btn ${LDS.st === k ? '' : 'g'} sm" data-lst="${k}">${l}</button>`).join('')}
     <select id="ldb" style="width:auto">${opts(bopts, LDS.bid, 'كل الدفعات')}</select><input id="ldq" value="${esc(LDS.q)}" placeholder="🔎 اسم المحاضرة" style="width:auto;min-width:180px" dir="auto"></div>
    <div class="kpis">${kpi(r.rows.length, 'ملف')}${kpi(r.rows.filter(x => (x.sup_open && x.sup_late) || (x.doc_open && x.doc_late)).length, 'متأخر دلوقتي', r.rows.some(x => (x.sup_open && x.sup_late) || (x.doc_open && x.doc_late)))}${kpi(r.rows.filter(x => x.status === 'new').length, 'مستني تعديل')}</div>
    ${r.rows.map(f => ldCard(f, r)).join('') || '<p class="mut">مفيش ملفات هنا.</p>'}`;
    el.querySelectorAll('[data-lst]').forEach(b => (b.onclick = () => { LDS.st = b.dataset.lst; V.leaders(); }));
    $('#ldb').onchange = () => { LDS.bid = $('#ldb').value; V.leaders(); }; $('#ldq').onchange = () => { LDS.q = $('#ldq').value.trim(); V.leaders(); }; bind(); return;
  }
  if (LDS.tab === 'search') {
    const b = lv.batches.find(x => String(x.id) === String(LDS.sb)), subs = await api('GET', '/api/subjects').catch(() => ({ subjects: [] })); if (stale()) return;
    el.innerHTML = `<p class="note">طالب بيسأل على محاضرة؟ اختار دفعته ومديوله واكتب اسم المحاضرة بأي شكل (الاسم مش لازم يبقى مظبوط). هتلاقي كل الملفات اللي الليدرز بعتوها والمحاضرات اللي اتبعتت للدكاترة، وكل واحدة فين دلوقتي.</p>
    <form id="lsf" class="panel row" style="flex-wrap:wrap;gap:6px"><select id="lsb" required style="width:auto">${opts(bopts, LDS.sb, 'اختار الدفعة…')}</select><select id="lsm" style="width:auto">${opts((b ? b.modules : []).map(m => [m.id, m.name]), LDS.sm, 'كل الموديولات')}</select>
     <input id="lsq" value="${esc(LDS.sq)}" placeholder="اسم المحاضرة" dir="auto" style="flex:1;min-width:180px"><button class="btn">🔎 دوّر</button><button type="button" class="btn a" id="lsai">🔎 بحث بالمعنى</button></form><div id="lsr"></div>
    <details class="panel" ${LDS.add ? 'open' : ''}><summary><b>➕ مش لاقيها؟ ابعتها لماسك الدفعة والمشرف</b></summary><form id="laf" style="margin-top:8px"><div class="two"><label>الدفعة<select name="batch_id" required>${opts(bopts, LDS.sb, 'اختار…')}</select></label><label>المديول<select name="module_id">${opts((b ? b.modules : []).map(m => [m.id, m.name]), LDS.sm, '—')}</select></label></div>
     <label>اسم المحاضرة<input name="title" required dir="auto"></label><div class="two"><label>المادة<select name="subject_id">${opts((subs.subjects || []).filter(x => x.active !== 0).map(x => [x.id, x.name]), '', 'اختار…')}</select></label><label>النوع<select name="type" required>${opts([['theory', 'نظري'], ['practical', 'عملي'], ['revision', 'مراجعة']], 'theory')}</select></label></div>
     <div class="two"><label>الملف (لو معاك)<input type="file" name="file"></label><label>أو اللينك<input name="link" placeholder="https://drive.google.com/…" dir="ltr"></label></div><button class="btn">ابعتها</button></form></details>`;
    const show = (list, ai) => { $('#lsr').innerHTML = list.length ? list.map(x => `<div class="card" style="margin-bottom:6px"><div class="row sp"><b>${esc(x.title)}</b>${pill(x.status_label, x.status === 'done' ? 'ok' : ['cancel'].includes(x.status) ? 'bad' : 'warn')}</div>
      <div class="mut">${x.kind === 'file' ? `ملف ليدر${x.leader ? ` (${esc(x.leader)})` : x.by_cs ? ` (🎧 ${esc(x.by_cs)})` : ''}` : `محاضرة اتبعتت للدكتور`} · ${esc(x.subject || '—')} · ${esc(({ theory: 'نظري', practical: 'عملي', revision: 'مراجعة' })[x.type] || '')} · وصلت ${fmt(x.at || x.received_at)}${x.doc_at ? ` · اتبعتت للدكتور ${fmt(x.doc_at)}` : ''}${x.done_at ? ` · اتشرحت ${fmt(x.done_at)}` : ''}${x.score ? ` · تطابق ${Math.round(x.score * 100)}%` : ''}</div>
      ${x.note ? `<div>📝 ${esc(x.note_label || '')}: ${esc(x.note)}</div>` : ''}${x.ai_why ? `<div>🔎 ${esc(x.ai_why)}</div>` : ''}</div>`).join('') : `<p class="mut">${ai ? 'مش لاقي محاضرة بالمعنى ده.' : 'مفيش حاجة بالاسم ده.'} لو متأكد إنها نزلت، ابعتها من تحت ⬇️</p>`; };
    $('#lsb').onchange = () => { LDS.sb = $('#lsb').value; LDS.sm = ''; V.leaders(); }; $('#lsm').onchange = () => { LDS.sm = $('#lsm').value; };
    $('#lsf').onsubmit = async e => { e.preventDefault(); LDS.sq = $('#lsq').value.trim(); if (!LDS.sb) return toast('اختار الدفعة'); show(await api('GET', '/api/lfiles/search?' + new URLSearchParams({ batch_id: LDS.sb, module_id: LDS.sm, q: LDS.sq }))); };
    $('#lsai').onclick = async () => { LDS.sq = $('#lsq').value.trim(); if (!LDS.sb || !LDS.sq) return toast('اختار الدفعة واكتب الاسم'); $('#lsai').disabled = true; try { show(await api('POST', '/api/lfiles/ai-search', { batch_id: LDS.sb, module_id: LDS.sm, q: LDS.sq }), true); } finally { $('#lsai').disabled = false; } };
    $('#laf').onsubmit = async e => { e.preventDefault(); const r = await api('POST', '/api/lfiles', new FormData(e.target)); toast('اتبعتت لماسك الدفعة والمشرف ✓'); if (r.similar && r.similar.length) toast(`خلي بالك: فيه محاضرة شبهها «${r.similar[0].title}» (${r.similar[0].status_label})`); e.target.reset(); };
    if (LDS.sb) $('#lsf').requestSubmit(); return;
  }
  if (LDS.tab === 'leaders') {
    const bs = LDS.bid ? lv.batches.filter(b => String(b.id) === String(LDS.bid)) : lv.batches, short = lv.batches.filter(b => b.short);
    const invite = l => `أهلًا يا ${l.name} 👋\nده بوت الأكاديمية اللي هتبعت عليه المحاضرات: https://t.me/${lv.bot || 'BOT'}\nادخل ودوس Start واكتب الكود ده: ${l.code}`;
    el.innerHTML = `${!lv.bot ? `<div class="panel" style="border:1px solid var(--warn)">⚠️ بوت الليدرز لسه مش متربط.${me === 'admin' ? ' اربطه من «⚙️ الإعداد».' : ''}</div>` : `<p class="note">بوت الليدرز: <b>@${esc(lv.bot)}</b>. ضيف الليدر هنا، وابعتله رسالة الدعوة (فيها اللينك والكود). أول ما يكتب الكود بيتربط على طول.${staff ? ' التقييم بيتحسب لوحده كل يوم: كل ليدر مقارنة بزمايله في نفس الدفعة (بعت كام، وكام يوم، وكام مرة كان أول واحد يبعت). ولو محاضرات كتير بتيجي من خدمة العملاء أو من برة الليدرز، الدفعة بتتعلّم «محتاجة ليدرز».' : ''}</p>`}
    ${short.length ? `<div class="panel" style="border:1px solid var(--bad)">⚠️ عجز ليدرز (المفروض 2 على الأقل في كل دفعة): ${short.map(b => `<b>${esc(b.code)}</b> (${b.leaders})`).join('، ')}</div>` : ''}
    <div class="panel row" style="gap:6px"><select id="llb" style="width:auto">${opts(bopts, LDS.bid, 'كل الدفعات')}</select></div>
    ${bs.map(b => { const ls = lv.leaders.filter(l => l.batch_id === b.id); return `<section class="panel"><div class="row sp" style="flex-wrap:wrap;gap:6px"><h3 style="margin:0">${esc(b.code)} <span class="mut">${esc(b.uni || '')}</span> ${pill(`${b.leaders} ليدر`, b.short ? 'bad' : 'ok')}${b.short ? ' ' + pill('عجز ليدر', 'bad') : ''}</h3>
      ${b.health ? `<div style="width:100%" class="${b.health.needs ? 'red' : 'mut'}">${b.health.needs ? `⚠️ <b>الدفعة محتاجة ليدرز:</b> ${esc(b.health.reasons.join('؛ '))}` : `آخر 30 يوم: ${b.health.from_leaders} ملف من الليدرز · ${b.health.from_cs} من خدمة العملاء · ${b.health.lecs} محاضرة اتبعتت للدكاترة${b.health.coverage != null ? ` · تغطية الليدرز ${Math.round(b.health.coverage * 100)}%` : ''}`}</div>` : ''}
      ${staff ? `<label class="mut">المديول الحالي للدفعة كلها <select data-lbm="${b.id}" style="width:auto">${opts(b.modules.map(m => [m.id, m.name]), '', 'اختار…')}</select></label>` : ''}</div>
      ${ls.length ? `<table class="stack"><thead><tr><th>الليدر</th><th>المديول</th><th>الكود</th><th>البوت</th>${staff ? '<th>التقييم</th>' : ''}<th class="n">ملفات 30 يوم</th><th>آخر ملف</th><th></th></tr></thead><tbody>${ls.map(l => `<tr style="${l.active ? '' : 'opacity:.5'}"><td><b>${esc(l.name)}</b>${l.phone ? `<div class="mut">${esc(l.phone)}</div>` : ''}</td>
       <td>${staff ? `<select data-lm="${l.id}" style="width:auto">${opts(b.modules.map(m => [m.id, m.name]), l.module_id || '', `تلقائي${l.cur_module ? ` (${l.cur_module})` : ''}`)}</select>` : esc(l.cur_module || '—')}</td><td><code>${esc(l.code)}</code></td><td>${l.linked ? pill('مربوط ✓', 'ok') : pill('لسه', 'warn')}</td>${staff ? `<td>${l.rating ? `${pill(l.rating.label, l.rating.tone)}${l.rating.replace ? ' ' + pill('مرشح يتبدل', 'bad') : ''}<div class="mut" style="font-size:.85em">${esc(l.rating.why.join('، '))}</div>` : ''}</td>` : ''}<td class="n">${l.files30}</td><td>${l.last_file ? ldAgo(l.last_file) : '—'}</td>
       <td>${staff ? `<div class="row" style="gap:4px;flex-wrap:wrap"><button class="btn g sm" data-linv="${l.id}">📋 رسالة الدعوة</button><button class="btn g sm" data-lnc="${l.id}">كود جديد</button><button class="btn g sm" data-lac="${l.id}" data-v="${l.active ? 0 : 1}">${l.active ? 'إيقاف' : 'تفعيل'}</button><button class="btn g sm" data-ldel="${l.id}">مسح</button></div>` : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="mut">مفيش ليدرز لسه.</p>'}
      ${staff ? `<form class="row" data-ladd="${b.id}" style="gap:6px;flex-wrap:wrap;margin-top:6px"><input name="name" placeholder="اسم الليدر" required style="width:auto"><input name="phone" placeholder="رقمه (اختياري)" style="width:auto"><select name="module_id" style="width:auto">${opts(b.modules.map(m => [m.id, m.name]), '', 'المديول: تلقائي')}</select><button class="btn sm">➕ ضيف ليدر</button></form>` : ''}</section>`; }).join('')}`;
    $('#llb').onchange = () => { LDS.bid = $('#llb').value; V.leaders(); };
    el.querySelectorAll('[data-ladd]').forEach(f => (f.onsubmit = async e => { e.preventDefault(); const r = await api('POST', '/api/leaders', { batch_id: f.dataset.ladd, ...Object.fromEntries(new FormData(f)) }); toast(`اتضاف ✓ الكود ${r.code}`); V.leaders(); }));
    el.querySelectorAll('[data-lm]').forEach(x => (x.onchange = async () => { await api('PATCH', '/api/leaders/' + x.dataset.lm, { module_id: x.value }); toast('اتغير ✓'); }));
    el.querySelectorAll('[data-lbm]').forEach(x => (x.onchange = async () => { if (!x.value) return; await api('PUT', '/api/leaders/module', { batch_id: x.dataset.lbm, module_id: x.value }); toast('كل ليدرز الدفعة بقوا على المديول ده ✓'); V.leaders(); }));
    el.querySelectorAll('[data-linv]').forEach(b => (b.onclick = async () => { const l = lv.leaders.find(x => x.id === Number(b.dataset.linv)), t = invite(l).replace(/\\n/g, '\n'); try { await navigator.clipboard.writeText(t); toast('رسالة الدعوة اتنسخت ✓ ابعتها لليدر'); } catch { prompt('انسخ الرسالة دي:', t); } }));
    el.querySelectorAll('[data-lnc]').forEach(b => (b.onclick = async () => { if (!confirm('كود جديد؟ الليدر هيتفك من البوت ولازم يكتب الكود الجديد.')) return; const r = await api('PATCH', '/api/leaders/' + b.dataset.lnc, { new_code: 1 }); toast('الكود الجديد ' + r.code); V.leaders(); }));
    el.querySelectorAll('[data-lac]').forEach(b => (b.onclick = async () => { await api('PATCH', '/api/leaders/' + b.dataset.lac, { active: b.dataset.v }); V.leaders(); }));
    el.querySelectorAll('[data-ldel]').forEach(b => (b.onclick = async () => { if (!confirm('تمسح الليدر؟')) return; await api('DELETE', '/api/leaders/' + b.dataset.ldel); V.leaders(); })); return;
  }
  if (LDS.tab === 'msgs') {
    const ms = await api('GET', '/api/leader-msgs'); if (stale()) return;
    el.innerHTML = ms.map(m => `<div class="card" style="margin-bottom:8px;${m.read_at ? '' : 'border:1px solid var(--warn)'}"><div class="row sp"><b>${m.kind === 'fb' ? '💬 فيدباك' : '✉️ رسالة'} من ${esc(m.name)} <span class="mut">· دفعة ${esc(m.batch || '')}</span></b><span class="mut">${fmt(m.at)}</span></div>
      <div style="white-space:pre-wrap;margin:6px 0">${esc(m.text || '')}${m.media ? ' <span class="mut">[فيه مرفق على البوت]</span>' : ''}</div>${m.reply ? `<div class="mut">↩️ ${esc(m.reply_by_name || '')}: ${esc(m.reply)}</div>` : ''}
      <form class="row" data-lrep="${m.id}" style="gap:6px"><input name="text" placeholder="${m.kind === 'fb' ? 'رد عليه (اختياري)' : 'اكتب الرد، هيوصله على البوت'}" style="flex:1"><button class="btn sm">رد</button>${m.read_at ? '' : `<button type="button" class="btn g sm" data-lread="${m.id}">اتقرت</button>`}</form></div>`).join('') || '<p class="mut">مفيش رسايل لسه.</p>';
    el.querySelectorAll('[data-lrep]').forEach(f => (f.onsubmit = async e => { e.preventDefault(); await api('POST', `/api/leader-msgs/${f.dataset.lrep}/reply`, Object.fromEntries(new FormData(f))); toast('الرد وصله ✓'); V.leaders(); }));
    el.querySelectorAll('[data-lread]').forEach(b => (b.onclick = async () => { await api('POST', `/api/leader-msgs/${b.dataset.lread}/read`); V.leaders(); })); return;
  }
  if (LDS.tab === 'bc') return bcPanel('leaders', el);
  if (LDS.tab === 'set') {
    const c = await api('GET', '/api/ld-settings'); if (stale()) return;
    el.innerHTML = `<form id="lsetf" class="panel"><h3>بوت الليدرز</h3><p class="mut">اعمل بوت جديد من @BotFather (غير بوت الفريق وبوت الفيدباك) وحط التوكن هنا.${c.bot ? ` البوت الحالي: <b>@${esc(c.bot)}</b>` : ''}</p><label>التوكن<input name="token" placeholder="${c.bot ? 'سيبه فاضي لو مش هتغيره' : '123456:ABC…'}" dir="ltr"></label>
      <div class="two"><label>يتبعت للمشرف خلال (دقيقة)<input type="number" name="sla_sup" value="${c.sla_sup}" min="5"></label><label>يتبعت للدكتور خلال (دقيقة)<input type="number" name="sla_doc" value="${c.sla_doc}" min="5"></label></div><label>لو ماسك الدفعة ما لحقش، المشرف يعملها خلال (دقيقة زيادة)<input type="number" name="sla_esc" value="${c.sla_esc}" min="5"></label><p class="mut">سرعة ملفات الليدرز داخلة في نقط ماسك الدفعة (بند «تنظيم المحاضرات وسرعة ملفات الليدرز»). ولو المشرف اضطر يعملها مكانه بتتحسب على ماسك الدفعة، ولو المشرف كمان اتأخر بتتحسب عليه في بند «مراجعة الملفات».</p>
      <div class="two"><label>تذكير الليدرز كل يوم الساعة (فاضي = مفيش)<input name="remind" value="${c.remind === 'off' ? '' : esc(c.remind)}" placeholder="12:30"></label><label class="row" style="gap:6px;align-items:center"><input type="checkbox" name="friday" ${c.friday ? 'checked' : ''} style="width:auto"> رسالة الجمعة وطلب الفيدباك الأسبوعي</label></div>
      <button class="btn">حفظ</button></form>`;
    $('#lsetf').onsubmit = async e => { e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)), body = { sla_sup: fd.sla_sup, sla_doc: fd.sla_doc, sla_esc: fd.sla_esc, remind: fd.remind, friday: !!fd.friday };
      await api('PUT', '/api/ld-settings', body); if (fd.token) { const r = await api('PUT', '/api/ld-settings', { token: fd.token }); toast('البوت اتربط ✓ @' + r.username); } else toast('اتحفظ ✓'); V.leaders(); }; return;
  }
};
V.files = async () => {
  const td = new Date().toLocaleDateString('en-CA'), back = n => new Date(Date.now() - n * 864e5).toLocaleDateString('en-CA'); FR.day ||= td;
  const r = await api('GET', '/api/files?day=' + FR.day), pend = r.list.filter(x => !x.checked_at);
  $('#main').innerHTML = `<h2>📁 الملفات المرسلة</h2><p class="note">كل ملف محاضرة اتبعت للدكتور بيوصل للمشرف عشان يراجع العنوان والمحتوى. لازم يدوس «اتأكدت» خلال ${fmtMin(r.review_minutes)} من وقت الشغل، وإلا بيتحسب عليه تأخير.</p>
  <div class="panel row" style="flex-wrap:wrap;gap:6px">${[['النهارده', 0], ['امبارح', 1], ['أول امبارح', 2]].map(([l, n]) => `<button class="btn ${FR.day === back(n) ? '' : 'g'} sm" data-frd="${back(n)}">${l}</button>`).join('')}<label>يوم <input type="date" id="frd" value="${FR.day}" max="${td}"></label></div>
  <div class="kpis">${kpi(r.list.length, 'ملف اتبعت')}${kpi(pend.length, 'لسه ما اتراجعش', pend.length > 0)}${kpi(r.list.filter(x => x.late).length, 'اتأخر في المراجعة', r.list.some(x => x.late))}${kpi(r.list.filter(x => x.checked_at && !x.ok).length, 'فيه غلط')}</div>
  <div class="panel" style="padding:6px 10px">${r.list.length ? `<table class="stack"><thead><tr><th>المحاضرة</th><th>الدفعة</th><th>بعته</th><th>الدكتور</th><th>الوقت</th><th>المراجعة</th><th></th></tr></thead><tbody>${r.list.map(x => `<tr><td><b>#${x.id} ${esc(x.name)}</b><div class="mut" dir="ltr">${esc(x.file_name || '')}</div></td><td>${esc(x.batch)} <span class="mut">${esc(x.uni)}</span></td><td>${esc(x.coord || '—')}</td><td>${esc(x.doctor || '—')}</td><td>${fmt(x.sent_at)}</td>
    <td>${x.checked_at ? (x.ok ? pill('✅ اتأكد', 'ok') : pill('⚠️ فيه غلط', 'bad') + `<div class="mut">${esc(x.note || '')}</div>`) + `<div class="mut">${esc(x.reviewer || '')} · ${fmt(x.checked_at)}${x.late ? ' · متأخر' : ''}</div>` : x.late ? pill('⏰ متأخر', 'bad') : pill('مستني', 'warn')}</td>
    <td><div class="row" style="gap:4px;flex-wrap:wrap"><a class="btn g sm" href="/api/lectures/${x.id}/file" target="_blank" rel="noopener">⬇️ الملف</a>${x.checked_at ? '' : `<button class="btn sm" data-frok="${x.id}">✅ اتأكدت</button><button class="btn g sm" data-frbad="${x.id}">⚠️ فيه غلط</button>`}</div></td></tr>`).join('')}</tbody></table>` : empty('مفيش ملفات اتبعتت في اليوم ده')}</div>`;
  document.querySelectorAll('[data-frd]').forEach(b => (b.onclick = () => { FR.day = b.dataset.frd; V.files(); }));
  $('#frd').onchange = e => { FR.day = e.target.value || td; V.files(); };
  document.querySelectorAll('[data-frok]').forEach(b => (b.onclick = async () => { await api('POST', `/api/files/${b.dataset.frok}/review`, { ok: true }); toast('اتسجل ✓'); V.files(); }));
  document.querySelectorAll('[data-frbad]').forEach(b => (b.onclick = () => { modal('<b>⚠️ إيه الغلط في الملف؟</b>', `<form id="frf"><textarea name="note" rows="3" required style="width:100%" placeholder="مثلًا: العنوان غلط، أو الملف مش بتاع المحاضرة دي"></textarea><p class="mut">هيوصل لماسك الدفعة على التليجرام.</p><button class="btn">إرسال</button></form>`);
    $('#frf').onsubmit = async e => { e.preventDefault(); await api('POST', `/api/files/${b.dataset.frbad}/review`, { ok: false, note: e.target.note.value }); dlg.close(); toast('وصل لماسك الدفعة ✓'); V.files(); }; }));
};
const fmtMin = m => (m % 60 ? (m >= 60 ? `${Math.floor(m / 60)} ساعة و${m % 60} دقيقة` : `${m} دقيقة`) : `${m / 60} ${m / 60 === 1 ? 'ساعة' : m / 60 === 2 ? 'ساعتين' : 'ساعات'}`);


/* ================= v2.16 الفيدباك ================= */
const FBS = { cat: '' };
V.fb = async () => {
  const r = await api('GET', '/api/fb' + (FBS.cat ? '?cat=' + FBS.cat : '')), C = r.cats, col = { star: 'ok', good: 'ok', ok: 'pd', bad: 'warn', problem: 'bad' };
  const item = (f, i) => i.kind === 'text' ? `<div style="white-space:pre-wrap">${esc(i.text)}</div>` : i.kind === 'photo' ? `<a href="/api/fb/${f.id}/file/${i.n}" target="_blank" rel="noopener"><img src="/api/fb/${f.id}/file/${i.n}" loading="lazy" style="max-width:220px;max-height:220px;border-radius:10px;margin:4px 0"></a>${i.text ? `<div>${esc(i.text)}</div>` : ''}` : i.kind === 'voice' ? `<audio controls preload="none" src="/api/fb/${f.id}/file/${i.n}"></audio>` : `<a class="btn g sm" href="/api/fb/${f.id}/file/${i.n}" target="_blank" rel="noopener">📎 ${esc(i.name || i.kind)}</a>${i.text ? ` ${esc(i.text)}` : ''}`;
  $('#main').innerHTML = `<h2>📣 الفيدباك</h2><p class="note">خدمة العملاء بتبعت الفيدباك لبوت الفيدباك${r.bot ? ` (<span dir="ltr">@${esc(r.bot)}</span>)` : ''}، وبتختار تصنيفه. السيء والمشكلة بيتفتحوا لحد ما الأدمن أو مسؤولين الفيدباك يقفلوهم ويكتبوا اتعمل إيه.</p>
  ${ME.role === 'admin' ? `<details class="panel"><summary><b>⚙️ إعدادات الفيدباك</b></summary><div id="fbset" class="mut">…</div></details>` : ''}
  <div class="kpis"><div class="kpi click${FBS.cat === '' ? ' on' : ''}" data-fbc="" role="button"><b>${Object.values(r.counts).reduce((a, b) => a + b, 0)}</b><span>الكل · ${r.open} مفتوح</span></div>${Object.entries(C).map(([k, l]) => `<div class="kpi click" data-fbc="${k}" role="button" ${FBS.cat === k ? 'style="outline:2px solid var(--p)"' : ''}><b>${r.counts[k]}</b><span>${l}</span></div>`).join('')}</div>
  ${r.list.map(f => `<div class="card" style="margin-bottom:8px;${f.status === 'open' ? 'border-inline-start:4px solid var(--bad)' : ''}"><div class="row sp" style="flex-wrap:wrap"><span><b>#${f.id}</b> ${pill(C[f.category], col[f.category])} ${f.status === 'open' ? pill('مفتوح', 'bad') : f.status === 'closed' ? pill('اتحل', 'ok') : ''}</span><span class="mut">${f.batch_code ? `دفعة ${esc(f.batch_code)}${f.to_coord ? ' · للمشرف وماسك الدفعة' : ' · للمشرف'} · ` : ''}${esc(f.by_name || '')} · ${fmt(f.created_at)}</span></div>
    <div style="margin:6px 0">${f.items.map(i => item(f, i)).join('')}</div>
    ${f.status === 'closed' ? `<div class="mut">✅ ${esc(f.closed_name || '')} · ${fmt(f.closed_at)}: ${esc(f.resolution || '')}</div>` : ''}
    <div class="row" style="gap:6px;flex-wrap:wrap"><select data-fbcat="${f.id}">${opts(Object.entries(C), f.category)}</select>${f.status === 'open' && r.can_close ? `<button class="btn sm" data-fbclose="${f.id}">✅ اتحلت</button>` : ''}${f.status === 'closed' && r.can_close ? `<button class="btn g sm" data-fbre="${f.id}">افتحها تاني</button>` : ''}</div></div>`).join('') || empty('لسه مفيش فيدباك هنا')}`;
  document.querySelectorAll('[data-fbc]').forEach(b => (b.onclick = () => { FBS.cat = b.dataset.fbc; V.fb(); }));
  document.querySelectorAll('[data-fbcat]').forEach(s => (s.onchange = async () => { await api('PATCH', '/api/fb/' + s.dataset.fbcat, { category: s.value }); toast('اتغير ✓'); V.fb(); }));
  document.querySelectorAll('[data-fbre]').forEach(b => (b.onclick = async () => { await api('PATCH', '/api/fb/' + b.dataset.fbre, { reopen: 1 }); V.fb(); }));
  document.querySelectorAll('[data-fbclose]').forEach(b => (b.onclick = () => { modal('<b>✅ الفيدباك ده اتحل إزاي؟</b>', `<form id="fbcf"><textarea name="r" rows="3" required style="width:100%" placeholder="اتعمل إيه؟ مثلًا: كلمنا الطالب واتغيّر الدكتور"></textarea><button class="btn" style="margin-top:6px">قفل</button></form>`);
    $('#fbcf').onsubmit = async e => { e.preventDefault(); await api('PATCH', '/api/fb/' + b.dataset.fbclose, { close: 1, resolution: e.target.r.value }); dlg.close(); toast('اتقفل ✓'); V.fb(); }; }));
  if ($('#fbset')) { const st = await api('GET', '/api/fb-settings'), us = (await api('GET', '/api/users')).filter(x => x.active && x.role !== 'doctor');
    $('#fbset').innerHTML = `<div class="mut" style="margin:6px 0">بوت الفيدباك: ${st.bot ? `${pill('✅ شغال', 'ok')} <b dir="ltr">@${esc(st.bot)}</b>` : 'لسه مش متربط'}. اعمل بوت جديد من @BotFather (مختلف عن بوت الفريق) والصق التوكن. أي حد من الفريق رابط حسابه ببوت الفريق يقدر يستخدمه على طول.</div>
      <div class="row" style="gap:6px"><input id="fbtok" placeholder="توكن بوت الفيدباك" dir="ltr" style="flex:1" autocomplete="off"><button class="btn sm" id="fbtokb">ربط</button>${st.bot ? '<button class="btn g sm" id="fbtokx">فصل</button>' : ''}</div>
      <h4>مسؤولين الفيدباك (غير الأدمن)</h4><p class="mut">بيوصلهم السيء والمشكلة على التليجرام على طول، وبيقدروا يقفلوهم.</p><div>${us.filter(x => x.role !== 'admin').map(x => `<label style="display:block"><input type="checkbox" data-fbh value="${x.id}" ${st.handlers.includes(x.id) ? 'checked' : ''}> ${esc(x.name)} <span class="mut">· ${ROLE[x.role]}</span></label>`).join('')}</div>
      <label>لو فضل مفتوح، يتبعت تذكير كل (ساعات)<input type="number" id="fbrh" min="0.5" step="0.5" value="${st.remind_hours}" style="width:6em"></label><button class="btn sm" id="fbsave" style="margin-top:6px">حفظ</button>`;
    $('#fbsave').onclick = async () => { await api('PUT', '/api/fb-settings', { handlers: [...document.querySelectorAll('[data-fbh]:checked')].map(x => Number(x.value)), remind_hours: $('#fbrh').value }); toast('اتحفظ ✓'); };
    $('#fbtokb').onclick = async () => { const x = await api('PUT', '/api/fb-settings', { token: $('#fbtok').value.trim() }); toast('اتربط ✓ @' + x.username); V.fb(); };
    if ($('#fbtokx')) $('#fbtokx').onclick = async () => { if (!confirm('تفصل بوت الفيدباك؟')) return; await api('PUT', '/api/fb-settings', { token: '' }); V.fb(); }; }
};


/* ===== v2.17 نقط ماسك الدفعة ===== */
document.addEventListener('click', e => { const b = e.target.closest('[data-cpts]'); if (b) coordPoints(Number(b.dataset.cpts)); });
// v2.19 مراجعة الداشبورد (supervisor, once a day)
async function dashCheck() { const box = $('#dashck'); if (!box) return; const c = await api('GET', '/api/sup-check');
  box.innerHTML = c.at ? `<div class="card">🖥️ راجعت الداشبورد النهارده ✅ <span class="mut">${fmt(c.at)}</span><div class="mut">${esc(c.note || '')}</div></div>` : `<form id="dcf2" class="card" data-keep><b>🖥️ راجعت الداشبورد النهارده؟</b><p class="mut">بص على المحتوى المرفوع في دفعاتك: اللي اترفع، واللي مفتوح، واللي ناقص. بتتحسب في نقطك كل يوم.</p><textarea name="note" rows="2" required style="width:100%" placeholder="لقيت إيه؟ مثلًا: كله مترتب، ناقص فيديو Neuro 3 في 1-2"></textarea><button class="btn sm">✅ راجعت</button></form>`;
  if ($('#dcf2')) $('#dcf2').onsubmit = async e => { e.preventDefault(); await api('POST', '/api/sup-check', { note: e.target.note.value }); toast('اتسجل ✓'); dashCheck(); }; }
new MutationObserver(() => { const b = $('#dashck'); if (b && !b.dataset.l) { b.dataset.l = 1; dashCheck(); } }).observe(document.body, { childList: true, subtree: true });
async function coordPoints(cid, month) {
  const r = await api('GET', `/api/coord-points/${cid}${month ? '?month=' + month : ''}`), m0 = new Date().toLocaleDateString('en-CA').slice(0, 7);
  const prev = (() => { const [y, m] = r.month.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; })();
  modal(`<b>📊 نقط ${esc(r.name)}${r.role === 'supervisor' ? ' (مشرف)' : ''} · شهر ${r.month}</b>`, `<div class="row sp"><span>${r.month !== prev ? `<button class="btn g sm" data-cpm="${prev}">◀ الشهر اللي فات</button>` : ''} ${r.month !== m0 ? `<button class="btn g sm" data-cpm="${m0}">الشهر ده</button>` : ''}</span><b style="font-size:28px">${r.total}<span class="mut"> / 100</span></b></div>
   <p class="mut">الأساسي 60. كل نقطة فوقه أو تحته = ${r.bonus != null ? '' : ''}100 جنيه.${r.bonus != null ? ` ده معناه <b style="color:var(--${r.bonus < 0 ? 'bad' : 'ok'})">${r.bonus >= 0 ? '+' : ''}${money(r.bonus)} ج</b> على المرتب.` : ''}</p>
   <table class="stack"><thead><tr><th>البند</th><th class="n">من</th><th class="n">تلقائي</th>${r.can_edit ? '<th>تعديل المشرف (+/−) والسبب</th>' : '<th class="n">تعديل</th>'}<th class="n">النهائي</th></tr></thead><tbody>${r.items.map(i => `<tr><td><b>${esc(i.label)}</b>${i.given ? '<div class="mut">المشرف بس هو اللي بيديها</div>' : i.key === 'channels' ? '<div class="mut">النص من مهام اليوم، والنص التاني بونص من المشرف</div>' : ''}${i.reason && !r.can_edit ? `<div class="mut">${esc(i.reason)}</div>` : ''}</td><td class="n">${i.max}</td><td class="n">${i.given ? '—' : i.auto}</td>
     ${r.can_edit ? `<td><div class="row" style="gap:4px"><input type="number" step="0.5" min="-${i.max}" max="${i.max}" data-cpd="${i.key}" value="${i.adj || ''}" placeholder="0" style="width:5em"><input data-cpr="${i.key}" value="${esc(i.reason)}" placeholder="السبب" style="flex:1"></div></td>` : `<td class="n">${i.adj ? (i.adj > 0 ? '+' : '') + i.adj : '—'}</td>`}<td class="n"><b>${i.final}</b></td></tr>`).join('')}</tbody></table>
   <p class="mut">${r.role === 'supervisor' ? `متوسط نقط التيم ${r.stats.team_avg} · ملفات اتأخر في مراجعتها ${r.stats.filesLate} · أيام راجع فيها الداشبورد ${r.stats.dashDays} · مشاكل مفتوحة ${r.stats.openProblems}` : `ردود اتأخرت ${r.stats.replyLate} · رفع ناقص أو متأخر ${r.stats.uploadLate} · محاضرات ما اتقيمتش ${r.stats.unrated} · ملفات فيها غلط ${r.stats.wrongFiles}`}</p>
   ${r.can_edit ? '<button class="btn" id="cpsave">حفظ التعديلات</button>' : ''}`);
  document.querySelectorAll('[data-cpm]').forEach(b => (b.onclick = () => coordPoints(cid, b.dataset.cpm)));
  if ($('#cpsave')) $('#cpsave').onclick = async () => { for (const i of r.items) { const d = Number($(`[data-cpd="${i.key}"]`).value || 0), rs = $(`[data-cpr="${i.key}"]`).value.trim(); if (d === (i.adj || 0) && rs === i.reason) continue; await api('PUT', `/api/coord-points/${cid}`, { month: r.month, item: i.key, delta: d, reason: rs }); } toast('اتحفظ ✓'); coordPoints(cid, r.month); };
}


/* ================= v2.18 الموديولات والامتحانات ================= */
const TRK = { human: 'بشري', nursing: 'تمريض' }, TRM = { first: 'ترم أول', second: 'ترم تاني', year: 'طول السنة' };
document.addEventListener('click', e => { const b = e.target.closest('[data-mods]'); if (b) modulesOf(Number(b.dataset.mods)); });
let SUBJ_ALL = [];
async function modulesOf(bid) {
  const r = await api('GET', `/api/batches/${bid}/modules`), b = (cache.batches || []).find(x => x.id === bid) || {};
  const exStat = x => x.sup_ok_at ? pill('✅ المراجعات اتأكدت', 'ok') : x.coord_done_at ? pill('مستني موافقة المشرف', 'warn') : x.date < new Date().toLocaleDateString('en-CA') ? pill('عدّى من غير مراجعات', 'bad') : pill('المراجعات لسه', 'pd');
  modal(`<b>📚 موديولات ${esc(b.code || '')} ${esc(b.uni || '')}</b>`, `${r.list.map(m => `<div class="card" style="margin-bottom:8px;${m.status === 'done' ? 'opacity:.65' : ''}"><div class="row sp" style="flex-wrap:wrap"><b>${m.ord}) ${esc(m.name)}${m.code ? ` <span class="mut" dir="ltr">${esc(m.code)}</span>` : ''}</b><span>${pill(m.track_label, 'pd')} ${pill(m.term_label, 'pd')} ${m.parallel ? pill('بالتوازي', 'rv') : ''} ${m.status === 'done' ? pill('انتهى', 'bad') : pill('شغال', 'ok')}</span></div>
     ${(m.subjects || []).length ? `<div class="mut">📚 ${m.subjects.map(x => esc(x.name)).join(' · ')}</div>` : ''}     <div class="mut">${m.start_date ? `من ${esc(m.start_date)}` : ''}${m.end_date ? ` لحد ${esc(m.end_date)}` : ''} · ${m.lectures} محاضرة</div>
     ${m.exams.length ? `<div style="margin-top:4px">${m.exams.map(x => `<div>📅 ${esc(x.date)}${x.title ? ' · ' + esc(x.title) : ''} ${exStat(x)}</div>`).join('')}</div>` : '<div class="mut">مفيش امتحانات متسجلة</div>'}
     ${r.can_edit ? `<div class="row" style="gap:4px;margin-top:6px;flex-wrap:wrap"><button class="btn g sm" data-mde="${m.id}">✏️ تعديل</button>${m.status === 'done' ? `<button class="btn g sm" data-mdo="${m.id}" data-v="0">↩️ إعادة فتح</button>` : `<button class="btn g sm" data-mdo="${m.id}" data-v="1">⏹ انتهى</button>`}${m.lectures ? '' : `<button class="btn g sm" data-mdx="${m.id}">حذف</button>`}</div>` : ''}</div>`).join('') || empty('لسه مفيش موديولات للدفعة دي')}
   ${r.can_edit ? '<button class="btn" id="mdadd">+ إضافة موديول</button>' : '<p class="mut">المشرف بتاع الدفعة هو اللي بيضيف الموديولات.</p>'}`);
  try { SUBJ_ALL = ((await api('GET', '/api/subjects')).subjects || []).filter(x => x.active !== 0); } catch { SUBJ_ALL = []; }
  const form = m => { m = m || { track: 'human', term: 'first', exams: [] };
    modal(`<b>${m.id ? 'تعديل' : 'إضافة'} موديول</b>`, `<form id="mdf"><div class="two"><label>اسم الموديول<input name="name" required value="${esc(m.name || '')}"></label><label>الكود<input name="code" dir="ltr" value="${esc(m.code || '')}"></label></div>
      <div class="two"><label>بشري ولا تمريض<select name="track">${opts(Object.entries(TRK), m.track)}</select></label><label>الترم<select name="term">${opts(Object.entries(TRM), m.term)}</select></label></div>
      <div class="two"><label>ترتيبه<input name="ord" type="number" min="1" required value="${m.ord || ''}"></label><label class="chk" style="align-self:end"><input type="checkbox" name="parallel" ${m.parallel ? 'checked' : ''}> بيمشي بالتوازي مع موديولات تانية</label></div>
      <p class="mut">لو «لوحده»، محدش تاني في نفس الدفعة ونفس الترم ياخد نفس ترتيبه. لو «بالتوازي»، ممكن أكتر من موديول بالتوازي ياخدوا نفس الترتيب.</p>
      <div class="two"><label>بداية الموديول<input type="date" name="start_date" value="${esc(m.start_date || '')}"></label><label>نهايته<input type="date" name="end_date" value="${esc(m.end_date || '')}"></label></div>
      <h4>مواد الموديول</h4><p class="mut">الليدرز بيشوفوا مواد الموديول ده أول حاجة وهما بيبعتوا. ولو الليدر ضاف مادة جديدة بتتضاف هنا لوحدها.</p><div id="mdsub" class="row" style="flex-wrap:wrap;gap:6px">${(SUBJ_ALL || []).map(x => `<label class="chk" style="margin:0;border:1px solid var(--line);border-radius:12px;padding:4px 8px"><input type="checkbox" data-msub="${x.id}" ${(m.subjects || []).some(y => y.id === x.id) ? 'checked' : ''}> ${esc(x.name)}</label>`).join('') || '<span class="mut">مفيش مواد لسه</span>'}</div>
      <label style="margin-top:6px">مواد جديدة مش في القايمة (افصل بينها بفاصلة)<input id="mdnew" placeholder="Physiology, Anatomy"></label>
      <h4>مواعيد الامتحانات</h4><div id="mdex">${(m.exams.length ? m.exams : [{}]).map(x => `<div class="row" style="gap:6px;margin-bottom:4px" data-exrow><input type="date" data-exd value="${esc(x.date || '')}"><input data-ext placeholder="اسم الامتحان (اختياري): ميدترم، فاينال…" value="${esc(x.title || '')}" style="flex:1"></div>`).join('')}</div>
      <button type="button" class="btn g sm" id="mdexadd">+ امتحان</button><div style="margin-top:10px"><button class="btn">حفظ</button></div></form>`);
    $('#mdexadd').onclick = () => $('#mdex').insertAdjacentHTML('beforeend', '<div class="row" style="gap:6px;margin-bottom:4px" data-exrow><input type="date" data-exd><input data-ext placeholder="اسم الامتحان (اختياري)" style="flex:1"></div>');
    $('#mdf').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target), exams = [...document.querySelectorAll('[data-exrow]')].map(r => ({ date: r.querySelector('[data-exd]').value, title: r.querySelector('[data-ext]').value })).filter(x => x.date);
      await api('POST', '/api/batch-modules', { subject_ids: [...document.querySelectorAll('[data-msub]:checked')].map(x => Number(x.dataset.msub)), new_subjects: ($('#mdnew').value || '').split(/[,،]/).map(x => x.trim()).filter(Boolean), id: m.id, batch_id: bid, name: f.get('name'), code: f.get('code'), track: f.get('track'), term: f.get('term'), ord: f.get('ord'), parallel: f.get('parallel') === 'on', start_date: f.get('start_date'), end_date: f.get('end_date'), exams }); toast('اتحفظ ✓'); modulesOf(bid); }; };
  if ($('#mdadd')) $('#mdadd').onclick = () => form();
  document.querySelectorAll('[data-mde]').forEach(x => (x.onclick = () => form(r.list.find(m => m.id === Number(x.dataset.mde)))));
  document.querySelectorAll('[data-mdo]').forEach(x => (x.onclick = async () => { await api('PATCH', '/api/batch-modules/' + x.dataset.mdo, { done: x.dataset.v === '1' }); toast(x.dataset.v === '1' ? 'الموديول انتهى ⏹' : 'اتفتح تاني ↩️'); modulesOf(bid); }));
  document.querySelectorAll('[data-mdx]').forEach(x => (x.onclick = async () => { if (!confirm('تمسح الموديول ده؟')) return; await api('DELETE', '/api/batch-modules/' + x.dataset.mdx); modulesOf(bid); }));
}
V.exams = async () => {
  const L_ = await api('GET', '/api/exams'), today = new Date().toLocaleDateString('en-CA');
  const row = x => `<tr><td><b>${esc(x.date)}</b><div class="mut">${x.days > 0 ? `بعد ${x.days} يوم` : x.days === 0 ? 'النهارده' : 'عدّى'}</div></td><td><b>${esc(x.module)}</b>${x.title ? `<div class="mut">${esc(x.title)}</div>` : ''}</td><td>${esc(x.batch)} <span class="mut">${esc(x.uni)}</span></td><td>${esc(x.coordinator || '—')}</td>
    <td>${x.sup_ok_at ? pill('✅ اتأكدت', 'ok') + `<div class="mut">${x.frac != null ? `نقط المراجعات: ${Math.round(x.frac * 100)}%` : ''}</div>` : x.coord_done_at ? pill('مستني المشرف', 'warn') + `<div class="mut">${esc(x.coord_name || '')} أكد ${fmt(x.coord_done_at)}</div>` : x.date < today ? pill('عدّى من غير مراجعات', 'bad') : pill('لسه', 'pd')}${x.sup_note && !x.coord_done_at ? `<div class="mut red">${esc(x.sup_note)}</div>` : ''}</td>
    <td><div class="row" style="gap:4px;flex-wrap:wrap">${!x.coord_done_at && (ME.role === 'admin' || ME.id === x.coordinator_id) ? `<button class="btn sm" data-exc="${x.id}">✅ المراجعات خلصت</button>` : ''}${x.coord_done_at && !x.sup_ok_at && (ME.role === 'admin' || ME.id === x.supervisor_id) ? `<button class="btn sm" data-exs="${x.id}">✅ موافق</button><button class="btn g sm" data-exn="${x.id}">↩️ لسه ناقصة</button>` : ''}</div></td></tr>`;
  $('#main').innerHTML = `<h2>📅 الامتحانات</h2><p class="note">من مواعيد امتحانات الموديولات. قبل كل امتحان بأسبوع بيوصل تنبيه لماسك الدفعة والمشرف. ماسك الدفعة يأكد إن مراجعات الموديول كله خلصت، والمشرف يوافق. لو اتأكدت قبل الامتحان بأسبوع أو أكتر، نقط «تنظيم المراجعات» كاملة، وكل يوم بعد كده بينقص منها، ويوم الامتحان نفسه = صفر.</p>
  <div class="panel" style="padding:6px 10px">${L_.length ? `<table class="stack"><thead><tr><th>الميعاد</th><th>الموديول</th><th>الدفعة</th><th>ماسك الدفعة</th><th>المراجعات</th><th></th></tr></thead><tbody>${L_.map(row).join('')}</tbody></table>` : empty('مفيش امتحانات متسجلة. المشرف بيضيفها من «📚 الموديولات» في صفحة الدفعات.')}</div>`;
  const go = async (id, kind, note) => { await api('POST', `/api/exams/${id}/confirm`, { kind, note }); toast('اتسجل ✓'); V.exams(); };
  document.querySelectorAll('[data-exc]').forEach(b => (b.onclick = () => go(b.dataset.exc, 'coord')));
  document.querySelectorAll('[data-exs]').forEach(b => (b.onclick = () => go(b.dataset.exs, 'sup')));
  document.querySelectorAll('[data-exn]').forEach(b => (b.onclick = () => { const n = prompt('إيه الناقص؟') || ''; go(b.dataset.exn, 'reject', n); }));
};

boot();
setInterval(() => { if (ME && document.visibilityState === 'visible') { refreshThreads(); refreshBell(); } }, 30000);
setInterval(() => { if (ME && !dlg.open && !document.activeElement?.matches('input,textarea,select') && ['home', 'lectures', 'tickets'].includes(view)) render(); }, 60000);
}
