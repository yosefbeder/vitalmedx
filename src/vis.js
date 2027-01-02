'use strict';
// v2.40 what the supervisors and the batch followers see: the owner/admin chooses, per role, which pages and tabs show
// (so nobody spends time on something he doesn't need, e.g. making summaries), and which settings a supervisor may change himself.
// Hidden = gone from the menu AND refused by the server.
const D = require('./db');
const CATALOG = [
  { key: 'nav_customers', group: 'الصفحات', label: '👥 العملاء', roles: ['supervisor'] }, // v2.47
  { key: 'nav_plans', group: 'الصفحات', label: '📅 جداول المذاكرة', roles: ['supervisor', 'coordinator'] },
  { key: 'nav_leaders', group: 'الصفحات', label: '📥 الليدرز والملفات', roles: ['supervisor', 'coordinator'] },
  { key: 'nav_exams', group: 'الصفحات', label: '📅 الامتحانات', roles: ['supervisor', 'coordinator'] },
  { key: 'nav_checklist', group: 'الصفحات', label: '✅ مهام اليوم', roles: ['supervisor', 'coordinator'] },
  { key: 'nav_files', group: 'الصفحات', label: '📁 الملفات المرسلة', roles: ['supervisor'] },
  { key: 'ac_decide', group: 'فريق المتابعة', label: 'القرارات', roles: ['supervisor'] },
  { key: 'ac_setup', group: 'فريق المتابعة', label: 'الدفعات والدكاترة', roles: ['supervisor'] },
  { key: 'ac_pub', group: 'فريق المتابعة', label: '📢 القناة العامة', roles: ['supervisor'] },
  { key: 'ac_nerdio', group: 'فريق المتابعة', label: '🔗 نيرديو', roles: ['supervisor'] },
  { key: 'ac_subs', group: 'فريق المتابعة', label: 'الاشتراكات', roles: ['supervisor'] },
  { key: 'svc_gaps', group: 'خدمات الطلبة', label: '📋 جدول المحاضرات والناقص', roles: ['supervisor', 'coordinator'] },
  { key: 'svc_sum', group: 'خدمات الطلبة', label: '📘 دليل المحاضرة', roles: ['supervisor', 'coordinator'] },
  { key: 'svc_qb', group: 'خدمات الطلبة', label: '🧠 بنك الأسئلة', roles: ['supervisor', 'coordinator'] },
  { key: 'svc_bank', group: 'خدمات الطلبة', label: '📚 التجميعات والملفات', roles: ['supervisor', 'coordinator'] },
  { key: 'svc_old', group: 'خدمات الطلبة', label: '🗃 السنة اللي فاتت', roles: ['supervisor', 'coordinator'] },
  { key: 'svc_plan', group: 'خدمات الطلبة', label: '📅 جداول مذاكرة', roles: ['supervisor', 'coordinator'] },
];
// settings a supervisor may be allowed to change himself (shown inside the page they belong to)
const GRANTS = [{ key: 'set_work', label: '⚙️ إعدادات المراجعة (المراجعة الأولية، ومين يراجع الدليل قبل الدكتور)', roles: ['supervisor'] }];
const ROLES = ['supervisor', 'coordinator'];
const J = s => { try { return JSON.parse(s || '{}') || {}; } catch { return {}; } };
const read = () => J(D.setting('vis')), readG = () => J(D.setting('vis_grant'));
const hidden = (u, key) => !!(u && ROLES.includes(u.role) && (read()[u.role] || []).includes(key));
const hideList = u => (u && ROLES.includes(u.role) ? read()[u.role] || [] : []);
const grants = u => (u && u.role === 'admin' ? ('owner_id' in u && !u.owner_id ? [] /* v2.51 an academy's admin: the settings are the owner's */ : GRANTS.map(g => g.key)) : u && ROLES.includes(u.role) ? readG()[u.role] || [] : []);
const can = (u, key) => grants(u).includes(key);
function view() { return { catalog: CATALOG, grants_catalog: GRANTS, roles: { supervisor: 'المشرفين', coordinator: 'متابعين الدفعات' }, hidden: read(), grants: readG(), sup_subs: D.setting('sup_subs') !== '0' /* v2.53 */ }; }
function save(b) {
  const h = {}, g = {};
  for (const r of ROLES) { h[r] = (Array.isArray((b.hidden || {})[r]) ? b.hidden[r] : []).filter(k => CATALOG.some(c => c.key === k && c.roles.includes(r))); g[r] = (Array.isArray((b.grants || {})[r]) ? b.grants[r] : []).filter(k => GRANTS.some(c => c.key === k && c.roles.includes(r))); }
  D.run("INSERT INTO settings(key,value) VALUES('vis',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(h));
  D.run("INSERT INTO settings(key,value) VALUES('vis_grant',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(g));
  if (b.sup_subs !== undefined) D.run("INSERT INTO settings(key,value) VALUES('sup_subs',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", b.sup_subs ? '1' : '0'); // v2.53 the supervisors see the subscriber numbers
  return view();
}
// API paths behind each switch (refused for a role that has it hidden)
const PATHS = [
  [/^\/api\/ac\/guides|^\/api\/ac\/guide-fixes|^\/api\/ac\/lectures\/\d+\/summary/, 'svc_sum'], [/^\/api\/ac\/qbank/, 'svc_qb'], [/^\/api\/ac\/(bank|collections)/, 'svc_bank'],
  [/^\/api\/oldyear/, 'svc_old'], [/^\/api\/ac\/(plans|study-plan)/, 'svc_plan'], [/^\/api\/ac\/(lec-plan|gaps)/, 'svc_gaps'],
  [/^\/api\/ac\/pub/, 'ac_pub'], [/^\/api\/nerdio\/(modules|suggest|sheet)/, 'ac_nerdio'], [/^\/api\/customers/, 'nav_customers'], // v2.47
];
function guard(u, pathname) { if (!u || !ROLES.includes(u.role)) return null; for (const [re, k] of PATHS) if (re.test(pathname) && hidden(u, k)) return k; return null; }
module.exports = { CATALOG, GRANTS, hidden, hideList, grants, can, view, save, guard };
