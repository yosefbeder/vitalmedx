'use strict';
// v2.51 «مالك المنصة» vs «أدمن الأكاديمية» (the manager the owner gives an academy to: role admin, no owner_id).
// His words: «اي حاجه بعيدا عن سير الشغل التقليدي ليا انا بس». The academy's admin runs the usual work like a supervisor over every batch
// of his academy (lectures, doctors, batches, files, exams, questions, leaves, penalties, his team, meetings, chats); the rest is the
// owner's only — gone from his menu AND refused here: every setting, the money, the ranking, the operations log, the customers'
// system (customers, campaigns, subscriptions), the doctor teams, the platform's own pages.
// The customers' system for the rest of an academy's team (supervisors, customer service…): on in the owner's own academy (Med-x, as
// before), off in any academy he gives to someone — he turns it on per academy («own_feats»).
const D = require('./db');
const isOwner = u => !!(u && u.owner_id);
const acad = u => !!(u && u.role === 'admin' && !u.owner_id);
const feats = () => { const v = D.setting('own_feats'); return v == null || v === '' ? D.aid() === 1 : v === '1'; };
const W = /^(POST|PUT|PATCH|DELETE)$/;
// [method (null = all), path] refused for an academy's admin
const ADMIN_OFF = [
  [null, /^\/api\/settings(\/|$)/], [null, /^\/api\/(work-hub|visibility|bots|backup|sandbox|reset|server|slow|audit|claude|prompt|impersonate|tgu|tgfolder|tg-account|weekly-summary|daily-report|mcp|overseer|academies|unibank|ncare|teams)(\/|$)/],
  [null, /^\/api\/ai\/(config|test|log|waiting|spend|prices|guide-costs)(\/|$)/], [W, /^\/api\/ai(\/|$)/],
  // v2.52 the doctors' and the team's money (accounts, settlements, transfers, bonuses, extra, the monthly sheet) is the academy's admin's too: he pays them
  [null, /^\/api\/(money-month|rankings|score-extra|uni-rank|coord-points|price-issues)(\/|$)/],
  [W, /^\/api\/(perf-bonus|work-settings|fb-settings|ld-settings|task-defs\/seed|prompt)(\/|$)/],
  [null, /^\/api\/ac\/config$/], [W, /^\/api\/nerdio$/], [null, /^\/api\/nerdio\/(test|test-upload|oauth\/start|disconnect|subjects)$/],
  [null, /^\/api\/csbot(\/|$)/], [null, /^\/api\/bank(\/|$)/],
];
// the customers' system: refused for an academy's admin always, for the rest of the team where it's off
const FEAT_OFF = [
  [null, /^\/api\/(customers|outreach|outreach-report|outreach-noreply|subs|tg-inbox|students-free|nerdio-log|money-month)(\/|$)/],
  [null, /^\/api\/ac\/retention(\/|$)/], [null, /^\/api\/nerdio\/log(\/|$)/], [null, /^\/api\/csbot(\/|$)/],
];
const hit = (list, method, path) => list.some(([m, re]) => (!m || m.test(method)) && re.test(path));
function guard(u, method, path) {
  if (!u || isOwner(u)) return null;
  if (acad(u) && hit(ADMIN_OFF, method, path)) return 'لمالك المنصة بس';
  if ((acad(u) || !feats()) && hit(FEAT_OFF, method, path)) return 'لمالك المنصة بس';
  return null;
}
// what the dashboard hides (its menu tabs / page parts) for this person
const ACAD_TABS = ['cmpwait', 'ranking', 'prices', 'customers', 'studmsg', 'nxlog', 'subs', 'retention', 'insights', 'work', 'auto', 'rules', 'general', 'perm', 'guide', 'bots', 'ldset', 'ai', 'system', 'audit', 'ncare', 'overseer', 'claude', 'unibank', 'bank', 'academies', 'teams'];
const FEAT_TABS = ['customers', 'studmsg', 'nxlog', 'subs', 'retention'];
function tabsOff(u) { if (!u || isOwner(u)) return []; if (acad(u)) return ACAD_TABS; return feats() ? [] : FEAT_TABS; }
// the «فريق المتابعة» parts and pages hidden the old way (ME.hide)
function hideMore(u) { if (!u || isOwner(u)) return []; const off = acad(u) ? ['ac_subs', 'ac_rules', 'ac_wset', 'nav_customers', 'nav_studmsg', 'nav_nxlog', 'nav_subs', 'nav_insights', 'nav_ranking', 'nav_audit', 'nav_workhub']
  : !feats() ? ['ac_subs', 'nav_customers', 'nav_studmsg', 'nav_nxlog', 'nav_subs'] : []; return off; }
module.exports = { isOwner, acad, feats, guard, tabsOff, hideMore, ADMIN_OFF, FEAT_OFF };
