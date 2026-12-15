'use strict';
// v2.46.12 a dictionary of medical subjects: what a subject name means, whatever way it was written.
// A name is read in three parts: the subject(s) (Pathology / باثو / Patholgy / Path → pathology),
// its kind (theory · practical · revision · OSCE · OSPE) and its part (CNS · PNS).
// Two subjects are «the same» only when all three parts are equal: «Pathology revision» = «مراجعة باثو»,
// but «Pathology» ≠ «Pathology revision», «Anatomy (CNS)» ≠ «Anatomy (PNS)», «Cardiology» ≠ «Radiology».

// canonical → every way it is written (English, short forms, Arabic). Typos one letter off are caught by fuzzy().
const SUBJ = {
  anatomy: ['anatomy', 'anat', 'anato', 'anatomie', 'تشريح', 'اناتومي', 'اناتومى', 'اناتومى'],
  physiology: ['physiology', 'physio', 'phsl', 'phys', 'phsio', 'فسيو', 'فسيولوجي', 'فسيولوجى', 'فيزيولوجي', 'وظائف', 'فسيولوجيا'],
  histology: ['histology', 'histo', 'هستو', 'هيستو', 'هستولوجي', 'انسجه'],
  pathology: ['pathology', 'path', 'patho', 'باثو', 'باثولوجي', 'باثولوجى', 'امراض'],
  pharmacology: ['pharmacology', 'pharma', 'pharm', 'pharmaco', 'فارما', 'فارماكولوجي', 'ادويه'],
  microbiology: ['microbiology', 'micro', 'ميكرو', 'ميكروبيولوجي', 'ميكروبيولوجى', 'مايكرو'],
  embryology: ['embryology', 'embryo', 'امبريو', 'امبريولوجي', 'اجنه'],
  biochemistry: ['biochemistry', 'biochem', 'بايوكيمستري', 'كيمياء حيويه'],
  bio: ['bio', 'biology', 'بايو', 'احياء'],
  genetics: ['genetics', 'genetic', 'جينتكس', 'جينيتكس', 'وراثه', 'جينيتك', 'جينتك'],
  immunology: ['immunology', 'immunity', 'immuno', 'مناعه'],
  parasitology: ['parasitology', 'para', 'طفيليات'],
  terminology: ['terminology', 'term', 'تيرمنولوجي', 'مصطلحات', 'ترمنولوجي'],
  statistics: ['statistics', 'biostatistics', 'biostat', 'stat', 'احصاء'],
  ethics: ['ethics', 'medical ethics', 'اخلاقيات'],
  forensic: ['forensic', 'forensic medicine', 'طب شرعي'],
  community: ['community', 'community medicine', 'مجتمع'],
  public_health: ['public health', 'صحه عامه'],
  global_health: ['global health'],
  internal_medicine: ['internal medicine', 'internal', 'medicine', 'باطنه', 'باطنيه'],
  surgery: ['surgery', 'general surgery', 'surg', 'جراحه', 'سيرجري'],
  obstetrics: ['obstetrics', 'obs', 'obst', 'توليد'],
  gynecology: ['gynecology', 'gynaecology', 'gyn', 'gyna', 'gynae', 'gyne', 'نسا', 'نساء'],
  pediatrics: ['pediatrics', 'paediatrics', 'peds', 'paeds', 'pedia', 'اطفال', 'بيدياتريك'],
  cardiology: ['cardiology', 'cardio', 'قلب', 'كارديو'],
  pulmonology: ['pulmonology', 'pulmonary', 'pulmo', 'chest', 'صدر', 'صدريه'],
  nephrology: ['nephrology', 'nephro', 'كلي'],
  urology: ['urology', 'uro', 'مسالك'],
  gastroenterology: ['gastroenterology', 'gastro', 'هضمي'],
  endocrine: ['endocrine', 'endocrinology', 'endo', 'غدد', 'اندو', 'اندوكراين'],
  hematology: ['hematology', 'haematology', 'hema', 'hem', 'heme', 'haem', 'هيم', 'هيما', 'دم', 'هيماتو', 'هيماتولوجي'],
  oncology: ['oncology', 'onco', 'اورام', 'اونكو'],
  neurology: ['neurology', 'neuro', 'اعصاب', 'نيورو'],
  neurosurgery: ['neurosurgery', 'جراحه مخ'],
  neuropathology: ['neuropathology'],
  psychiatry: ['psychiatry', 'psych', 'نفسيه'],
  psychology: ['psychology', 'علم نفس'],
  dermatology: ['dermatology', 'derma', 'جلديه', 'جلد'],
  ophthalmology: ['ophthalmology', 'ophtha', 'ophthal', 'عيون', 'رمد'],
  ent: ['ent', 'انف واذن', 'انف واذن وحنجره'],
  orthopedics: ['orthopedics', 'orthopedic', 'orthopaedics', 'ortho', 'عظام'],
  rheumatology: ['rheumatology', 'rheuma', 'روماتيزم'],
  radiology: ['radiology', 'imaging', 'radio', 'اشعه', 'راديولوجي'],
  anesthesia: ['anesthesia', 'anaesthesia', 'تخدير'],
  emergency: ['emergency', 'er', 'طوارئ'],
  infectious: ['infectious', 'infectious diseases', 'infection', 'عدوي'],
  clinical_pathology: ['clinical pathology'],
  pathophysiology: ['pathophysiology'],
  oncogenetics: ['oncogenetics'],
  oncopathology: ['oncopathology'],
  // body systems (modules) — kept apart from the specialty with a similar name
  cvs: ['cvs', 'cardiovascular', 'circulation', 'circulatory', 'heart', 'سي في اس'],
  resp: ['resp', 'respiratory', 'breathing', 'ريسب', 'ريسبي', 'تنفسي'],
  git: ['git', 'gi', 'gastrointestinal', 'digestive', 'جي اي تي'],
  msk: ['msk', 'musculoskeletal', 'locomotor', 'movement', 'ام اس كي'],
  renal: ['renal', 'urinary', 'kidney', 'رينال'],
  nervous: ['nervous', 'nbs'],
  reproductive: ['reproductive', 'reproduction'],
  nutrition: ['nutrition', 'metabolism'],
  collections: ['تجميعات', 'collections'],
  skills: ['skill lab', 'skills lab', 'skill lap', 'skills'],
  academic_skills: ['academic skills'],
  problem_solving: ['problem solving', 'pbl']
};
// related families: used to place an exam or a lecture in a module (a «باطنة» exam belongs to Internal Medicine, a «CVS» one to Cardio…). Never used to call two subjects the same.
const FAMILY = [['cvs', 'cardiology'], ['resp', 'pulmonology'], ['renal', 'nephrology', 'urology'], ['git', 'gastroenterology', 'nutrition'], ['msk', 'orthopedics', 'rheumatology'],
  ['nervous', 'neurology', 'neurosurgery', 'psychiatry', 'psychology'], ['hematology', 'oncology'], ['obstetrics', 'gynecology', 'reproductive'], ['endocrine', 'reproductive'], ['biochemistry', 'bio', 'genetics', 'nutrition'], ['immunology', 'microbiology', 'infectious']];
const KIND = { revision: ['revision', 'rev', 'review', 'مراجعه', 'مراجعات'], practical: ['practical', 'عملي', 'عملى', 'lab', 'labs'], osce: ['osce', 'اوسكي', 'اوسكى'], ospe: ['ospe', 'اوسبي'], theory: ['theory', 'theoretical', 'نظري', 'النظري', 'نظرى'] };
const PART = { cns: ['cns'], pns: ['pns'] };
const NOISE = new Set(['and', 'of', 'the', 'in', 'for', 'with', 'و', 'قسم', 'القسم', 'lec', 'lecs', 'lecture', 'lectures', 'module', 'block', 'part', 'محاضرات', 'محاضره', 'الداتا', 'final', 'mid', 'midterm', 'quiz', 'exam', 'cases', 'case', 'hospital', 'امتحان', 'فاينل', 'الفاينل', 'ميد', 'ميدتيرم', 'كويز', 'كيسز', 'كيس', 'مستشفي', 'اختبار']); // exam words: they say when, not what

const arN = s => s.replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
const norm = s => arN(String(s || '').toLowerCase()).replace(/(.)\1{2,}/g, '$1') // «Laaaaast» → «last», «التجميعاااات» → «التجميعات»
  .replace(/&/g, ' and ').replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim();
const deAl = w => (/^ال[؀-ۿ]{3,}$/.test(w) ? w.slice(2) : w);
function lev(a, b) { if (a === b) return 0; const m = a.length, n = b.length; if (Math.abs(m - n) > 2) return 9; const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]); for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) { d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); }
  return d[m][n]; }
// lookup tables
const PHRASE = [], WORD = new Map(), KINDW = new Map(), PARTW = new Map();
for (const [k, al] of Object.entries(SUBJ)) for (const a of al) { const n = norm(a); if (n.includes(' ')) PHRASE.push([n, k]); else WORD.set(n, k); }
PHRASE.sort((a, b) => b[0].length - a[0].length);
for (const [k, al] of Object.entries(KIND)) for (const a of al) KINDW.set(arN(a), k);
for (const [k, al] of Object.entries(PART)) for (const a of al) PARTW.set(a, k);
const VOCAB = [...new Set([...WORD.keys(), ...PHRASE.flatMap(([p]) => p.split(' '))])].filter(w => w.length >= 5);
// a word one letter off a known word (Patholgy, Genitics, Phamacology, Histololgy, Emberyology, Gynacology, Nedicine)
function fuzzy(w) { if (w.length < 5 || WORD.has(w) || KINDW.has(w)) return w; let best = null; for (const v of VOCAB) { if (Math.abs(v.length - w.length) > 1 || v[0] !== w[0] && v.slice(-3) !== w.slice(-3)) continue; if (lev(w, v) <= 1) { if (best && best !== v && (WORD.get(best) || best) !== (WORD.get(v) || v)) return w; best = best || v; } } return best || w; } // two near words of different subjects → leave it

function parse(name) {
  let words = norm(name).split(' ').filter(Boolean).map(deAl).map(fuzzy), s = ' ' + words.join(' ') + ' ';
  const subj = new Set(); let kind = '', part = '';
  for (const [p, k] of PHRASE) if (s.includes(' ' + p + ' ')) { subj.add(k); s = s.replace(' ' + p + ' ', ' '); }
  const rest = [];
  for (const w of s.split(' ').filter(Boolean)) {
    if (KINDW.has(w)) { const k = KINDW.get(w); if (k !== 'theory') kind = kind && kind !== k ? kind + '+' + k : k; continue; }
    if (PARTW.has(w)) { part = PARTW.get(w); continue; }
    if (WORD.has(w)) { subj.add(WORD.get(w)); continue; }
    if (NOISE.has(w)) continue; rest.push(w); }
  const subjects = [...subj].sort();
  return { subjects, kind, part, rest, key: `${subjects.join('+')}|${kind}|${part}|${rest.join(' ')}`, known: subjects.length > 0 && !rest.length };
}
const same = (a, b) => { const x = parse(a), y = parse(b); return x.subjects.length > 0 && x.key === y.key; };
// how well a free text (an exam title, a lecture subject) fits a module name: 2 = the same subject, 1 = the same family, 0 = nothing
function fit(text, moduleName) { const t = parse(text).subjects, m = parse(moduleName).subjects; if (!t.length || !m.length) return 0; if (t.some(x => m.includes(x))) return 2;
  return FAMILY.some(f => t.some(x => f.includes(x)) && m.some(x => f.includes(x))) ? 1 : 0; }
const label = k => (SUBJ[k] ? SUBJ[k][0].replace(/\b\w/g, c => c.toUpperCase()) : k);
module.exports = { parse, same, fit, norm, label, SUBJ, FAMILY };
