// Vacances, fêtes et événements : node tests/evenements.mjs
import assert from 'node:assert/strict';
globalThis.location = { origin: '' };
const E = await import('../js/evenements.js');
const ok = (n, f) => { f(); console.log('OK  ' + n); }, noms = d => E.autour(d, 'lyon').jour.map(x => x.nom);
ok('Vacances de Lyon (zone A), premier et dernier jour', () => {
  assert.equal(E.autour('2027-02-12', 'lyon').vacances, null); assert.equal(E.autour('2027-02-13', 'lyon').vacances.nom, 'Vacances d\'hiver'); assert.equal(E.autour('2027-02-28', 'lyon').vacances.nom, 'Vacances d\'hiver'); assert.equal(E.autour('2027-03-01', 'lyon').vacances, null);
  assert.deepEqual(['2026-12-24', '2027-04-12', '2027-07-20', '2027-10-25'].map(d => E.autour(d, 'lyon').vacances.nom), ['Vacances de Noël', 'Vacances de printemps', 'Vacances d\'été', 'Vacances de la Toussaint']);
});
ok('Vacances des autres zones, pour les touristes', () => { assert.deepEqual(E.autour('2027-02-10', 'lyon').ailleurs, ['C']); assert.deepEqual(E.autour('2027-02-21', 'lyon').ailleurs, ['B', 'C']); });
ok('Fêtes qui changent de date (vérifiées sur un calendrier)', () => {
  const f = (an, n) => E.fetes(an).find(x => x.nom === n).debut;
  assert.equal(f(2027, 'Pâques'), '2027-03-28'); assert.equal(f(2027, 'Fête des mères'), '2027-05-30'); assert.equal(f(2027, 'Fête des pères'), '2027-06-20'); assert.equal(f(2027, 'Beaujolais nouveau'), '2027-11-18');
  assert.equal(f(2026, 'Fête des mères'), '2026-05-31'); assert.equal(f(2028, 'Fête des mères'), '2028-05-28'); assert.equal(f(2027, 'Mardi gras'), '2027-02-09'); assert.equal(f(2026, 'Journées du patrimoine'), '2026-09-19');
  assert.equal(f(2023, 'Fête des mères'), '2023-06-04');   // Pentecôte le 28 mai : reportée
});
ok('Ponts : Ascension, et 8 mai un samedi sans pont', () => { assert.ok(noms('2027-05-07').some(n => /Pont possible \(Ascension\)/.test(n))); assert.ok(!E.ponts(2027).some(x => x.nom === '8 mai')); });
ok('Événements de Lyon', () => { assert.ok(noms('2027-01-23').includes('Sirha')); assert.ok(noms('2027-06-21').includes('Fête de la musique')); assert.ok(!noms('2027-01-26').includes('Sirha')); });
ok('Autre ville : pas d\'événement de Lyon ni de zone', () => { const x = E.autour('2027-01-23', ''); assert.equal(x.vacances, null); assert.deepEqual(x.jour, []); });
ok('Liste à venir : chaque événement une fois, dans l\'ordre', () => { const L = E.aVenir('2027-01-10', 60, 'lyon'); assert.equal(L.filter(x => x.nom === 'Sirha').length, 1); assert.deepEqual([...L].sort((a, b) => a.debut.localeCompare(b.debut)), L); });
ok('Dates bien rangées', () => { for (const v of [...E.VACANCES.map(v => [v[2], v[3]]), ...E.LIEUX.lyon.grands.map(g => [g[1], g[2]])]) assert.ok(v[0] <= v[1] && /^\d{4}-\d\d-\d\d$/.test(v[0]), v.join()); });
ok('GPS : poids des jours', () => { const F = E.facteurs('2027-01-01', 'lyon', 365); assert.equal(F['2027-01-23'], 1.15); assert.equal(F['2027-02-16'], .92); assert.equal(F['2027-02-14'], 1.06); assert.equal(F['2027-03-10'], undefined); assert.ok(Object.values(F).every(x => x >= .7 && x <= 1.3)); assert.deepEqual(Object.keys(E.facteurs('2027-01-22', '', 5)), []); assert.match(E.pourquoi('2027-02-14', 'lyon'), /Saint-Valentin.*Vacances/); });
console.log('=== ÉVÉNEMENTS PASSÉS ===');
