'use strict';
// v2.45 everything that points to a Saudi university / college of medicine / hospital / authority, for «التنظيف».
//  names in English and Arabic + the usual abbreviations + a short description of the logo (the AI uses it to recognise logos on the slides).
//  Source: the universities' list (Ministry of Education / Wikipedia «List of universities and colleges in Saudi Arabia», checked Dec 2026)
//  + the medical colleges and university hospitals. Short abbreviations are matched as whole words and in CAPITALS only.
const U = (en, ar, abbr = [], logo = '') => ({ en, ar, abbr, logo });
const LIST = [
  // ---- government universities with a college of medicine ----
  U(['King Saud University', 'King Saud Univ', 'College of Medicine King Saud'], ['جامعة الملك سعود'], ['KSU', 'KSU-CoM'], 'round emblem, blue/green, the name in Arabic and English, a palm and an open book'),
  U(['King Abdulaziz University', 'King Abdul Aziz University', 'King Abdul-Aziz University'], ['جامعة الملك عبدالعزيز', 'جامعة الملك عبد العزيز'], ['KAU', 'KAUH'], 'green emblem with the name, a palm and a book'),
  U(['King Faisal University', 'King Faisal Univ'], ['جامعة الملك فيصل'], ['KFU', 'KFU-CoM', 'KFHU'], 'green and gold emblem, a palm tree, the name in Arabic and English'),
  U(['Umm Al-Qura University', 'Umm Al Qura University', 'Umm AlQura University', 'Umm Al-Qura'], ['جامعة أم القرى', 'جامعة ام القرى', 'أم القرى'], ['UQU'], 'emblem with the Kaaba / Makkah lines, green and gold, the name in Arabic and English'),
  U(['Imam Abdulrahman Bin Faisal University', 'Imam Abdulrahman bin Faisal', 'University of Dammam'], ['جامعة الإمام عبدالرحمن بن فيصل', 'جامعة الدمام'], ['IAU', 'IAUH', 'KFHU'], 'blue emblem with the name'),
  U(['Imam Mohammad Ibn Saud Islamic University', 'Imam Muhammad ibn Saud Islamic University', 'Al-Imam University'], ['جامعة الإمام محمد بن سعود الإسلامية', 'جامعة الإمام'], ['IMSIU', 'IMAMU'], 'green emblem with the name'),
  U(['King Saud bin Abdulaziz University for Health Sciences', 'King Saud Bin Abdulaziz University'], ['جامعة الملك سعود بن عبدالعزيز للعلوم الصحية', 'جامعة الحرس', 'جامعة الحرس الوطني'], ['KSAU-HS', 'KSAUHS', 'KSAU'], 'National Guard Health Affairs style emblem, green, the name'),
  U(['King Khalid University'], ['جامعة الملك خالد'], ['KKU'], 'blue/green emblem with the name'),
  U(['Princess Nourah bint Abdulrahman University', 'Princess Nourah University', 'Princess Nora University'], ['جامعة الأميرة نورة بنت عبدالرحمن', 'جامعة الأميرة نورة', 'جامعة الاميرة نورة'], ['PNU', 'PNUH'], 'purple emblem with the name'),
  U(['Qassim University', 'Al-Qassim University'], ['جامعة القصيم'], ['QU'], 'green emblem with the name'),
  U(['Taibah University'], ['جامعة طيبة'], [], 'emblem with the name, green and gold'),
  U(['Jazan University', 'Jizan University'], ['جامعة جازان', 'جامعة جيزان'], ['JazanU'], 'emblem with the name'),
  U(['Majmaah University', "Majma'ah University", 'Al Majmaah University'], ['جامعة المجمعة'], [], 'emblem with the name'),
  U(['Taif University'], ['جامعة الطائف'], [], 'emblem with the name'),
  U(['University of Hail', "Ha'il University", 'Hail University'], ['جامعة حائل'], ['UOH'], 'emblem with the name'),
  U(['Najran University'], ['جامعة نجران'], ['NU-KSA'], 'emblem with the name'),
  U(['Al Jouf University', 'Jouf University', 'Aljouf University'], ['جامعة الجوف'], ['JU-KSA'], 'emblem with the name'),
  U(['University of Tabuk', 'Tabuk University'], ['جامعة تبوك'], [], 'emblem with the name'),
  U(['Al-Baha University', 'Albaha University', 'Al Baha University'], ['جامعة الباحة'], ['BU-KSA'], 'emblem with the name'),
  U(['Northern Border University', 'Northern Borders University'], ['جامعة الحدود الشمالية'], ['NBU'], 'emblem with the name'),
  U(['Shaqra University'], ['جامعة شقراء'], [], 'emblem with the name'),
  U(['Prince Sattam bin Abdulaziz University', 'Prince Sattam University'], ['جامعة الأمير سطام بن عبدالعزيز', 'جامعة الأمير سطام'], ['PSAU'], 'emblem with the name'),
  U(['University of Jeddah'], ['جامعة جدة'], ['UJ-KSA'], 'emblem with the name'),
  U(['University of Bisha', 'Bisha University'], ['جامعة بيشة'], ['UB-KSA'], 'emblem with the name'),
  U(['University of Hafr Al Batin', 'University of Hafr Albatin'], ['جامعة حفر الباطن'], ['UHB'], 'emblem with the name'),
  U(['Islamic University of Madinah', 'Islamic University of Medina'], ['الجامعة الإسلامية بالمدينة المنورة'], ['IU-KSA'], 'emblem with the name'),
  U(['Saudi Electronic University'], ['الجامعة السعودية الإلكترونية'], ['SEU-KSA'], 'emblem with the name'),
  U(['Al-Qunfudhah University College', 'Qunfudhah College of Medicine', 'Al-Qunfudhah'], ['القنفذة', 'كلية الطب بالقنفذة'], [], ''),
  U(['Prince Sultan Military College of Health Sciences'], ['كلية الأمير سلطان العسكرية للعلوم الصحية'], ['PSMCHS'], 'military emblem with the name'),
  // ---- private universities / colleges with medicine ----
  U(['Alfaisal University', 'Al Faisal University'], ['جامعة الفيصل'], [], 'emblem with the name'),
  U(['AlMaarefa University', 'Al-Maarefa University', 'Almaarefa Colleges', 'Al Maarefa'], ['جامعة المعرفة', 'كليات المعرفة'], ['UM-KSA'], 'emblem with the name, blue'),
  U(['Batterjee Medical College', 'Batterjee'], ['كليات البترجي', 'كلية البترجي الطبية', 'جامعة البترجي'], [], 'emblem with the name'),
  U(['Ibn Sina National College for Medical Studies', 'Ibn Sina National College'], ['كلية ابن سينا الأهلية للدراسات الطبية', 'كلية ابن سينا الأهلية'], ['ISNC'], 'emblem with the name'),
  U(['Fakeeh College for Medical Sciences', 'Fakeeh College'], ['كلية فقيه للعلوم الطبية', 'كلية فقيه'], ['FCMS'], 'emblem with the name'),
  U(['Dar Al Uloom University', 'Dar Al-Uloom University'], ['جامعة دار العلوم'], ['DAU'], 'emblem with the name'),
  U(['Sulaiman Al Rajhi University', 'Sulaiman AlRajhi University', 'Sulaiman Al Rajhi Colleges'], ['جامعة سليمان الراجحي', 'كليات سليمان الراجحي'], ['SRU'], 'emblem with the name'),
  U(['Vision Colleges', 'Vision College'], ['كليات رؤية', 'كليات الرؤية'], [], 'emblem with the name'),
  U(['Riyadh Elm University', 'Riyadh Colleges of Dentistry and Pharmacy', 'Riyadh College of Dentistry'], ['جامعة رياض العلم', 'كليات الرياض لطب الأسنان والصيدلة'], ['REU'], 'emblem with the name'),
  U(['Arab East Colleges'], ['كليات الشرق العربي'], [], 'emblem with the name'),
  U(['Mohammed Almana College of Medical Sciences', 'Almana College'], ['كليات محمد المانع للعلوم الطبية', 'كلية المانع'], [], 'emblem with the name'),
  U(['Prince Mohammad bin Fahd University'], ['جامعة الأمير محمد بن فهد'], ['PMU'], 'emblem with the name'),
  U(['Al-Rayan Colleges', 'Alrayan Colleges'], ['كليات الريان'], [], 'emblem with the name'),
  U(['Prince Sultan University'], ['جامعة الأمير سلطان'], ['PSU-KSA'], 'emblem with the name'),
  U(['Effat University'], ['جامعة عفت'], [], ''), U(['Dar Al-Hekma University'], ['جامعة دار الحكمة'], [], ''),
  U(['Al Yamamah University'], ['جامعة اليمامة'], [], ''), U(['Fahd bin Sultan University'], ['جامعة فهد بن سلطان'], ['FBSU'], ''),
  U(['Al Farabi Colleges', 'Al-Farabi College of Dentistry and Nursing'], ['كليات الفارابي'], [], ''),
  // ---- hospitals / medical cities linked to the colleges ----
  U(['King Faisal Specialist Hospital and Research Centre', 'King Faisal Specialist Hospital'], ['مستشفى الملك فيصل التخصصي'], ['KFSH&RC', 'KFSHRC', 'KFSH'], ''),
  U(['King Fahad Medical City', 'King Fahd Medical City'], ['مدينة الملك فهد الطبية'], ['KFMC'], ''),
  U(['King Abdulaziz Medical City'], ['مدينة الملك عبدالعزيز الطبية'], ['KAMC'], ''),
  U(['King Khalid University Hospital'], ['مستشفى الملك خالد الجامعي'], ['KKUH'], ''),
  U(['King Abdulaziz University Hospital'], ['مستشفى جامعة الملك عبدالعزيز'], ['KAUH'], ''),
  U(['King Fahd Hospital of the University', 'King Fahd University Hospital'], ['مستشفى الملك فهد الجامعي'], ['KFHU'], ''),
  U(['Prince Sultan Military Medical City'], ['مدينة الأمير سلطان الطبية العسكرية'], ['PSMMC'], ''),
  U(['Ministry of National Guard Health Affairs', 'National Guard Health Affairs', 'National Guard Hospital'], ['الشؤون الصحية بالحرس الوطني', 'الحرس الوطني', 'مستشفى الحرس'], ['MNGHA', 'NGHA'], 'green emblem of the National Guard (palm and swords)'),
  U(['King Abdullah Medical City'], ['مدينة الملك عبدالله الطبية'], ['KAMC-MAKKAH'], ''),
  U(['King Fahad Hospital Hofuf', 'King Fahad Hospital'], ['مستشفى الملك فهد'], ['KFHH'], ''),
  // ---- the state, ministries, authorities ----
  U(['Kingdom of Saudi Arabia', 'Saudi Arabia', 'Saudi'], ['المملكة العربية السعودية', 'السعودية', 'السعوديه'], ['KSA'], 'the Saudi emblem: a palm tree over two crossed swords, green'),
  U(['Ministry of Education', 'Ministry of Higher Education'], ['وزارة التعليم', 'وزارة التعليم العالي'], ['MOE'], 'Ministry of Education logo: a stylised book/pen with the Arabic name, blue/green'),
  U(['Ministry of Health'], ['وزارة الصحة'], ['MOH'], 'Ministry of Health logo, green/blue, Arabic name'),
  U(['Saudi Commission for Health Specialties', 'Saudi Board'], ['الهيئة السعودية للتخصصات الصحية', 'البورد السعودي'], ['SCFHS'], 'SCFHS logo with the Arabic and English name'),
  U(['Saudi Medical Licensing Exam'], ['اختبار الرخصة الطبية السعودية'], ['SMLE'], ''),
  U(['Saudi Vision 2030', 'Vision 2030'], ['رؤية 2030', 'رؤية المملكة 2030'], [], 'Vision 2030 logo: the words «رؤية 2030 VISION» with a palm-like mark'),
  U(['National Center for Academic Accreditation and Evaluation', 'Education and Training Evaluation Commission'], ['المركز الوطني للتقويم والاعتماد الأكاديمي', 'هيئة تقويم التعليم والتدريب'], ['NCAAA', 'ETEC'], ''),
];
// names → one flat list; abbreviations kept apart (whole word, capitals)
const names = () => [...new Set(LIST.flatMap(u => [...u.en, ...u.ar]))];
const abbrs = () => [...new Set(LIST.flatMap(u => u.abbr))];
// the logo descriptions the AI gets when it looks at the slides
const logoText = () => LIST.filter(u => u.logo).map(u => `${u.en[0]} (${u.ar[0]}): ${u.logo}`).join('\n');
module.exports = { LIST, names, abbrs, logoText };
