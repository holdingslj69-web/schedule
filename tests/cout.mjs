// Mêmes cas que tests/80_controle_calculs.sql, dans l'appli : node tests/cout.mjs
import assert from 'node:assert/strict';
globalThis.location = { origin: '' };
const C = await import('../js/cout.js'), K = await import('../js/compteurs.js'), P = await import('../js/salaire.js');
const ok = (n, f) => { f(); console.log('OK  ' + n); }, pres = (a, b, e = .005) => assert.ok(Math.abs(a - b) <= e, `${a} au lieu de ${b}`);
const ana = { id: 'a', contract: 'CDI', weekly_hours: 39, salaire_brut: 2600, date_entree: '2026-01-01', active: true }, sem = l => Array.from({ length: 7 }, (_, i) => { const d = new Date(`${l}T12:00Z`); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); });
const brut = (l, min = {}, abs = [], reg = [], e = ana) => C.semaineSalarie(e, sem(l), min, abs, reg).brut;
ok('Semaine ordinaire, avant l\'embauche, embauche en cours de semaine', () => { pres(brut('2026-03-02'), 600); assert.equal(brut('2025-12-22'), 0); pres(brut('2025-12-29'), 600 * 4 / 7); });
ok('Deux jours sans solde, puis une semaine entière', () => { pres(brut('2026-03-09', {}, [{ type: 'sans_solde', date_from: '2026-03-09', date_to: '2026-03-10' }]), 360); pres(brut('2026-03-09', {}, [{ type: 'sans_solde', date_from: '2026-03-09', date_to: '2026-03-15' }]), 0); });
ok('Congé payé compté pour les heures sup', () => { const m = Object.fromEntries(sem('2026-03-23').slice(1, 5).map(d => [d, 540])); pres(brut('2026-03-23', m, [{ type: 'conges', date_from: '2026-03-23', date_to: '2026-03-23' }]), 600 + 600 / 39.4 * 6); });
ok('Heures sup HCR : 45 h pour un contrat de 35 h', () => { const e = { ...ana, weekly_hours: 35, salaire_brut: 1820 }, m = Object.fromEntries(sem('2026-03-02').slice(0, 5).map(d => [d, 540])); pres(brut('2026-03-02', m, [], [], e), 420 + 12 * (4 * 1.1 + 4 * 1.2 + 2 * 1.5)); });
ok('Extra : 10 h à 12 € + 10 % de congés payés', () => pres(brut('2026-03-02', { '2026-03-07': 600 }, [], [], { id: 'x', contract: 'extra', taux_horaire: 12, active: true }), 132));
ok('Répartition : la somme des jours fait la semaine', () => { const j = sem('2026-03-02'), r = C.repartir(600, j, {}, [j[1], j[2]]); pres(Object.values(r).reduce((a, b) => a + b), 600); assert.equal(r[j[1]], 300); });
ok('Absence : un créneau oublié ne compte pas d\'heures, un pointage si', () => {
  const s = [{ employee_id: 'a', day: '2026-03-17', start: '10:00', end: '18:00' }], a = [{ employee_id: 'a', type: 'maladie', date_from: '2026-03-16', date_to: '2026-03-22' }];
  assert.equal(K.minutesJour('a', '2026-03-17', s, [], a), 0); assert.equal(K.minutesJour('a', '2026-03-17', s, [], []), 480);
  assert.equal(K.minutesJour('a', '2026-03-17', s, [{ employee_id: 'a', day: '2026-03-17', start_at: '2026-03-17T10:00:00+01:00', end_at: '2026-03-17T12:00:00+01:00', pause: 0 }], a), 120);
});
ok('Changement d\'heure : pas de faux retard', () => {
  for (const [d, z] of [['2026-03-29', '+02:00'], ['2026-10-25', '+01:00']]) assert.deepEqual(K.retardsJour('a', d, [{ employee_id: 'a', day: d, start: '10:00', end: '15:00' }], [{ employee_id: 'a', day: d, start_at: `${d}T10:02:00${z}` }]), []);
  assert.equal(K.retardsJour('a', '2026-10-25', [{ employee_id: 'a', day: '2026-10-25', start: '10:00', end: '15:00' }], [{ employee_id: 'a', day: '2026-10-25', start_at: '2026-10-25T10:20:00+01:00' }])[0].minutes, 20);
});
ok('Repas : minimum garanti du mois', () => { assert.equal(K.valeurRepas(4.25, '2026-12-01'), 4.39); assert.equal(K.valeurRepas(4.25, '2026-11-01'), 4.35); assert.equal(K.valeurRepas(4.25, '2026-03-01'), 4.25); assert.equal(K.valeurRepas(5, '2026-12-01'), 5); });
ok('Salaire mensuel : 39 h à 13 €', () => pres(P.detailSalaire(39, 13).total, 151.67 * 13 + 17.33 * 13 * 1.1, .01));
console.log('=== CALCULS DU COÛT PASSÉS ===');
