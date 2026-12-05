// VitalMedX: find a subject from whatever the person types (Arabic sound-alike, Arabic name, typos).
// Used by the dashboard (window.subjMatch) and the bot (require).
(function (root) {
  'use strict';
  const AR = { 'ا': 'a', 'أ': 'a', 'إ': 'e', 'آ': 'a', 'ب': 'b', 'ت': 't', 'ث': 'th', 'ج': 'g', 'ح': 'h', 'خ': 'kh', 'د': 'd', 'ذ': 'z', 'ر': 'r', 'ز': 'z', 'س': 's', 'ش': 'sh', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'ع': 'a', 'غ': 'gh', 'ف': 'f', 'ق': 'k', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h', 'و': 'o', 'ي': 'i', 'ى': 'a', 'ة': 'a', 'ء': '', 'ئ': 'i', 'ؤ': 'o', 'پ': 'b', 'ڤ': 'v', 'گ': 'g' };
  // Arabic names people use → words found in the English subject names
  const SYN = [
    [/تشريح/, 'anatomy'], [/انسج|هستو/, 'histology'], [/اجن/, 'embryology'], [/فسيو|وظائف/, 'physiology'], [/كيميا|بيوكم/, 'biochemistry'],
    [/باثو|امراض/, 'pathology'], [/ادوي|فارم|عقاقير/, 'pharmacology'], [/ميكرو|احيا دقيق|بكتير/, 'microbiology'], [/مناع/, 'immunology'],
    [/طفيل|بارا/, 'parasitology'], [/وراث|جينات/, 'genetics'], [/احصا/, 'statistics'], [/مجتمع|صحه عام/, 'community public health'],
    [/شرعي|سموم/, 'forensic toxicology'], [/اخلاق/, 'ethics'], [/سلوك|نفس(ي|يه)? (سلوك|علم)/, 'behavioral psychology'],
    [/باطن/, 'internal medicine'], [/جراح/, 'surgery'], [/اطفال/, 'pediatrics'], [/نسا|ولاد/, 'obstetrics gynecology'], [/عيون|رمد/, 'ophthalmology'],
    [/انف|اذن|حنجر/, 'ent otorhinolaryngology'], [/جلد/, 'dermatology skin'], [/نفسي/, 'psychiatry'], [/اعصاب|مخ/, 'neurology nervous cns'],
    [/عظام/, 'orthopedics musculoskeletal'], [/مسالك/, 'urology'], [/قلب/, 'cardiology cardiovascular cvs heart'], [/طوارئ/, 'emergency'],
    [/تخدير/, 'anesthesia'], [/اشع/, 'radiology'], [/اسر/, 'family'], [/صدر|تنفس/, 'respiratory chest'], [/هضم/, 'gastrointestinal git'],
    [/كلي|بول/, 'renal urinary kidney'], [/غدد/, 'endocrine'], [/تناسل/, 'reproductive'], [/دم/, 'hematology blood'], [/حواس/, 'special senses']
  ];
  const arNorm = s => s.replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  const isAr = s => /[؀-ۿ]/.test(s);
  const latin = s => String(s || '').toLowerCase().replace(/[؀-ۿ]/g, c => AR[c] ?? '').replace(/ph/g, 'f').replace(/p/g, 'b').replace(/c(?=[eiy])/g, 's').replace(/[cq]/g, 'k').replace(/x/g, 'ks').replace(/y/g, 'i').replace(/w/g, 'o').replace(/u/g, 'o').replace(/e/g, 'i').replace(/v/g, 'f').replace(/j/g, 'g').replace(/[^a-z ]/g, '');
  const skel = s => s.replace(/[aio ]/g, '').replace(/(.)\1+/g, '$1');
  function lev(a, b) { if (!a) return b.length; if (!b) return a.length; let p = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[b.length]; }
  function score(q, name) {
    const n = name.toLowerCase(), raw = q.trim().toLowerCase(); if (!raw) return 0;
    if (n.startsWith(raw)) return 100; if (n.includes(raw)) return 92;
    let best = 0;
    if (isAr(raw)) { const a = arNorm(raw); for (const [re, words] of SYN) if (re.test(a) && words.split(' ').some(w => n.includes(w))) best = Math.max(best, 95); }
    const ql = latin(raw).replace(/ /g, ''), qs = skel(ql);
    for (const w of [n, ...n.split(/[^a-z]+/)].filter(x => x.length > 1)) {
      const wl = latin(w).replace(/ /g, ''), ws = skel(wl); if (!wl || ql.length < 2) continue;
      if (wl.startsWith(ql)) best = Math.max(best, 88);
      if (qs.length >= 2 && ws.startsWith(qs)) best = Math.max(best, 84);
      const part = wl.slice(0, Math.max(ql.length, 3)), d = lev(ql, part), r = 1 - d / Math.max(ql.length, part.length);
      if (r >= 0.6) best = Math.max(best, Math.round(55 + r * 30));
      const sd = qs.length >= 4 ? lev(qs, ws.slice(0, qs.length)) : 9; if (sd <= 1) best = Math.max(best, 70);
    }
    return best;
  }
  // subjects: [{id, name}] → best matches first
  function subjMatch(q, subjects, limit = 6) {
    return subjects.map(s => ({ ...s, score: score(q, s.name) })).filter(s => s.score >= 60).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit);
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { subjMatch, score };
  else root.subjMatch = subjMatch;
})(this);
