'use strict';
// v2.51 «👥 تيمات الدكاترة» (the owner only — planning, it changes nothing else): a team has a name, its doctors (each with the subjects he
// explains in it), and the universities / batches it covers — to see where things stand before entering more universities.
// Each doctor shows his «ريت» (lectures a day), his price and the supervisors' rating (this month), and a team its lectures a day in all.
const D = require('./db'), { one, all, run } = D, L = require('./logic');
const err = (m, s = 400) => Object.assign(new Error(m), { status: s });
const ensure = () => D.cur().exec(`CREATE TABLE IF NOT EXISTS doc_teams(id INTEGER PRIMARY KEY, name TEXT NOT NULL, note TEXT, created_at INTEGER NOT NULL, updated_at INTEGER);
  CREATE TABLE IF NOT EXISTS doc_team_members(team_id INTEGER NOT NULL, doctor_id INTEGER NOT NULL, subjects TEXT, PRIMARY KEY(team_id, doctor_id));
  CREATE TABLE IF NOT EXISTS doc_team_cover(team_id INTEGER NOT NULL, kind TEXT NOT NULL, ref_id INTEGER NOT NULL, PRIMARY KEY(team_id, kind, ref_id));`);
const own = u => { if (!u || !u.owner_id) throw err('لمالك المنصة بس', 403); };
const J = (s, d) => { try { return JSON.parse(s || '') ?? d; } catch { return d; } };
function doctors() {
  return all("SELECT u.id, u.name, d.capacity, d.price_theory, d.price_practical, d.price_revision FROM users u JOIN doctors d ON d.user_id=u.id WHERE u.role='doctor' AND u.active=1 ORDER BY u.name").map(x => {
    let st = {}; try { st = L.doctorStats(x.id) || {}; } catch { /* */ }
    const subs = all("SELECT s.id, s.name FROM doctor_subjects ds JOIN subjects s ON s.id=ds.subject_id WHERE ds.doctor_id=? AND ds.status='approved' ORDER BY s.name", x.id);
    return { id: x.id, name: x.name, rate: x.capacity || 3, price: x.price_theory || 0, price_practical: x.price_practical || 0, price_revision: x.price_revision || 0, score: st.score != null ? Math.round(st.score) : null, rated: st.rated || 0, subjects: subs };
  });
}
// v2.53 the 12 core subjects a team should have (sub-subjects don't count): 8 basics + 4 clinical. Micro+Para and Community+Research are one each.
const CORE = [['Anatomy', ['anatomy']], ['Physiology', ['physiology']], ['Histology', ['histology']], ['Biochemistry', ['biochemistry', 'bio']], ['Micro + Para', ['microbiology', 'parasitology'], /\bpara\b|بارا|طفيليات/],
  ['Pharma', ['pharmacology']], ['Pathology', ['pathology', 'clinical_pathology']], ['Community + Research', ['community', 'public_health', 'statistics'], /research|epidem|ريسيرش|بحث|كوميونيتي|كميونتي|مجتمع|وبائيات|احصاء|إحصاء/],
  ['Surgery', ['surgery']], ['Medicine', ['internal_medicine']], ['Pediatrics', ['pediatrics']], ['OB/GYN', ['obstetrics', 'gynecology']]];
function coreMissing(names) {
  const SD = require('./subjdict'), got = new Set(), low = names.map(n => String(n || '').toLowerCase());
  for (const n of names) for (const k of SD.parse(n).subjects) got.add(k);
  return CORE.filter(([, ks, re]) => !ks.some(k => got.has(k)) && !(re && low.some(n => re.test(n)))).map(([label]) => label);
}
function list(u) {
  own(u); ensure(); const ds = doctors(), byId = new Map(ds.map(d => [d.id, d])), subj = new Map(all('SELECT id, name FROM subjects').map(s => [s.id, s.name]));
  const unis = all('SELECT id, name FROM universities ORDER BY name'), bs = all('SELECT b.id, b.code, b.university_id uni FROM batches b WHERE b.active=1 ORDER BY b.code');
  const teams = all('SELECT * FROM doc_teams ORDER BY name').map(t => {
    const ms = all('SELECT * FROM doc_team_members WHERE team_id=?', t.id).map(m => { const d = byId.get(m.doctor_id); if (!d) return null; const sids = J(m.subjects, []);
      return { doctor_id: d.id, name: d.name, rate: d.rate, price: d.price, score: d.score, rated: d.rated, subjects: sids.map(id => ({ id, name: subj.get(id) || '#' + id })) }; }).filter(Boolean);
    const cv = all('SELECT kind, ref_id FROM doc_team_cover WHERE team_id=?', t.id);
    const covU = cv.filter(c => c.kind === 'uni').map(c => unis.find(x => x.id === c.ref_id)).filter(Boolean), covB = cv.filter(c => c.kind === 'batch').map(c => bs.find(x => x.id === c.ref_id)).filter(Boolean);
    const sset = new Map(); for (const m of ms) for (const s of m.subjects) { const x = sset.get(s.id) || { id: s.id, name: s.name, n: 0, rate: 0, docs: [] }; x.n++; x.rate += m.rate; x.docs.push(m.name); sset.set(s.id, x); }
    const subjects = [...sset.values()].sort((a, b) => a.name.localeCompare(b.name));
    return { id: t.id, name: t.name, note: t.note || '', members: ms, unis: covU, batches: covB.map(b => ({ id: b.id, code: b.code })), rate: ms.reduce((a, m) => a + m.rate, 0), subjects, core_missing: coreMissing(subjects.map(x => x.name)), single: subjects.filter(x => x.n === 1).map(x => ({ id: x.id, name: x.name, doctor: x.docs[0] })) }; // v2.53 a subject only one doctor explains: nobody to cover him
  });
  const inTeam = new Set(teams.flatMap(t => t.members.map(m => m.doctor_id)));
  return { teams, doctors: ds, free: ds.filter(d => !inTeam.has(d.id)).map(d => ({ id: d.id, name: d.name, rate: d.rate })), subjects: all('SELECT id, name FROM subjects WHERE COALESCE(active,1)=1 ORDER BY name'), universities: unis, batches: bs };
}
function create(u, b = {}) { own(u); ensure(); const name = String(b.name || '').trim().slice(0, 80); if (name.length < 2) throw err('اكتب اسم التيم');
  if (one('SELECT 1 x FROM doc_teams WHERE name=? COLLATE NOCASE', name)) throw err('فيه تيم بالاسم ده');
  const id = Number(run('INSERT INTO doc_teams(name,note,created_at) VALUES(?,?,?)', name, String(b.note || '').slice(0, 500), Date.now()).lastInsertRowid); return { id }; }
function save(u, id, b = {}) {
  own(u); ensure(); const t = one('SELECT * FROM doc_teams WHERE id=?', Number(id)); if (!t) throw err('مش موجود', 404);
  const T = Date.now(); D.tx(() => {
    if (b.name !== undefined) { const n = String(b.name || '').trim().slice(0, 80); if (n.length < 2) throw err('اكتب اسم التيم'); if (one('SELECT 1 x FROM doc_teams WHERE name=? COLLATE NOCASE AND id<>?', n, t.id)) throw err('فيه تيم بالاسم ده'); run('UPDATE doc_teams SET name=? WHERE id=?', n, t.id); }
    if (b.note !== undefined) run('UPDATE doc_teams SET note=? WHERE id=?', String(b.note || '').slice(0, 500), t.id);
    if (Array.isArray(b.members)) { run('DELETE FROM doc_team_members WHERE team_id=?', t.id);
      for (const m of b.members.slice(0, 200)) { const did = Number(m.doctor_id); if (!one("SELECT 1 x FROM users WHERE id=? AND role='doctor'", did)) continue;
        const sids = [...new Set((Array.isArray(m.subjects) ? m.subjects : []).map(Number).filter(x => x > 0 && one('SELECT 1 x FROM subjects WHERE id=?', x)))].slice(0, 60);
        run('INSERT OR REPLACE INTO doc_team_members(team_id,doctor_id,subjects) VALUES(?,?,?)', t.id, did, JSON.stringify(sids)); } }
    if (b.cover && typeof b.cover === 'object') { run('DELETE FROM doc_team_cover WHERE team_id=?', t.id);
      for (const x of (b.cover.unis || []).slice(0, 100)) if (one('SELECT 1 x FROM universities WHERE id=?', Number(x))) run('INSERT OR IGNORE INTO doc_team_cover(team_id,kind,ref_id) VALUES(?,?,?)', t.id, 'uni', Number(x));
      for (const x of (b.cover.batches || []).slice(0, 200)) if (one('SELECT 1 x FROM batches WHERE id=?', Number(x))) run('INSERT OR IGNORE INTO doc_team_cover(team_id,kind,ref_id) VALUES(?,?,?)', t.id, 'batch', Number(x)); }
    run('UPDATE doc_teams SET updated_at=? WHERE id=?', T, t.id); });
  return { ok: true };
}
function remove(u, id) { own(u); ensure(); const t = one('SELECT id FROM doc_teams WHERE id=?', Number(id)); if (!t) throw err('مش موجود', 404);
  D.tx(() => { run('DELETE FROM doc_team_members WHERE team_id=?', t.id); run('DELETE FROM doc_team_cover WHERE team_id=?', t.id); run('DELETE FROM doc_teams WHERE id=?', t.id); }); return { ok: true }; }
module.exports = { coreMissing, CORE, ensure, list, create, save, remove };
