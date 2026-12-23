// Tests des calculs du Copilote : node tests/copilote.mjs
import assert from 'node:assert/strict';
import * as C from '../js/copilote-calculs.js';
const ok = (n, f) => { f(); console.log('OK  ' + n); };
const pres = (a, b, e) => assert.ok(Math.abs(a - b) <= e, `${a} au lieu de ${b}`);
const auj = '2028-10-16', mk = (de, a, f) => { const l = []; for (let d = de; d <= a; d = C.plus(d, 1)) l.push({ j: d, ...f(d) }); return l; };
const dow = d => new Date(d + 'T12:00Z').getUTCDay(), base = d => ([0, 6].includes(dow(d)) ? 1000 : 2000);

ok('Sans historique : la prévision est l\'objectif', () => assert.equal(C.prevoir(C.preparer(mk(auj, C.plus(auj, 5), () => ({ o: 1500 })), auj), auj).v, 1500));
ok('Sans rien : pas de chiffre inventé', () => assert.equal(C.prevoir(C.preparer([{ j: auj }], auj), auj).v, null));
ok('Jour fermé : zéro', () => assert.equal(C.prevoir(C.preparer([{ j: auj, ferme: true, o: 900 }], auj), auj).v, 0));
ok('Année précédente : même jour de semaine × évolution', () => {
  const l = mk('2027-08-01', C.plus(auj, 10), d => ({ v: d < '2027-12-01' ? base(d) : d < auj && d > '2028-09-01' ? base(d) * 1.1 : undefined }));
  const P = C.preparer(l, auj); pres(P.evolution, 1.1, .001);
  const p = C.prevoir(P, '2028-10-18'); assert.equal(p.methode, 'deux'); pres(p.v, 2200, 5);
  pres(C.prevoir(P, '2028-10-21').v, 1100, 5);
  const c = C.comparer(l, '2028-10-01', '2028-10-15'); pres(c.ecart, .1, .001); assert.equal(c.n, 15);
});
ok('Météo : la pluie baisse la prévision, le beau temps la monte', () => {
  const l = m => mk('2028-08-01', C.plus(auj, 3), d => ({ v: d < auj ? base(d) : undefined, m: d === C.plus(auj, 1) ? m : undefined }));
  const p = m => C.prevoir(C.preparer(l(m), auj), C.plus(auj, 1)).v;
  assert.equal(p(undefined), 2000); assert.equal(p({ t: 14, p: 4 }), 1760); assert.equal(p({ t: 22, p: 0 }), 2200); assert.equal(p({ t: 1, p: 3, s: 'snow' }), 1500);
});
ok('Météo : l\'effet réel remplace peu à peu l\'hypothèse', () => {
  // la pluie coûte vraiment 30 % ici ; il pleut un jour sur neuf
  let i = 0; const l = mk('2028-01-01', C.plus(auj, -1), d => { const pl = i++ % 9 === 0; return { v: base(d) * (pl ? .7 : 1), m: { t: 12, p: pl ? 4 : 0 } }; });
  const e = C.apprendreMeteo(l, auj).pluie; assert.ok(e.n > 25); assert.ok(e.effet < -.22 && e.effet > -.31, String(e.effet));
});
ok('Saison : les derniers jours suivent le rapport des objectifs', () => {
  const l = mk('2028-08-20', C.plus(auj, 3), d => ({ v: d < auj ? 1000 : undefined, o: d < auj ? 1000 : 500 }));
  assert.equal(C.prevoir(C.preparer(l, auj), auj).v, 500);
});
const R = { loyer: 1750, fonctionnement: 4950, remuneration: 1617, prets: 2158, cout_matiere: 32, frais_carte: 1 };
ok('Résultat du jour : les lignes font le total', () => {
  const r = C.resultat({}, 1531, 529, R, 28);
  pres(r.ventes - r.matiere - r.carte - r.equipe - r.loyer - r.fonctionnement - r.remuneration - r.prets, r.reste, .001); pres(r.reste, 122.6, 1);
  const s = C.resultat({}, r.seuil, 529, R, 28); pres(s.reste, 0, .01);
});
ok('Résultat : le coût réel de Brigade remplace le taux', () => assert.equal(C.resultat({ v: 1000, mat: 400 }, 1000, 0, R, 28).matiere, 400));
ok('Fin de mois : vendu + prévu, oublis signalés', () => {
  const f = C.finDeMois(C.preparer(mk('2028-10-01', '2028-10-31', d => ({ o: 100, v: d < auj && d !== '2028-10-05' ? 200 : undefined })), auj), mk('2028-10-01', '2028-10-31', d => ({ o: 100, v: d < auj && d !== '2028-10-05' ? 200 : undefined })), '2028-10');
  assert.equal(f.fait, 2800); assert.equal(f.oublis, 1); assert.ok(f.prevu > 1600 && f.prevu <= 3200); assert.equal(f.objectif, 3100);
});
ok('Équipe : heures à déplacer', () => { assert.equal(C.equipeTrop(1000, 500, 1500, 35).heures, 8); assert.equal(C.equipeTrop(2000, 500, 1500, 35).heures, 0); assert.equal(C.equipeTrop(0, 500, 1500, 35), null); });
ok('Planning : vide, partiel ou complet', () => { const t = Array.from({ length: 9 }, () => ({ minutes: 600, cout: 200 })); assert.equal(C.planning({ minutes: 0, cout: 50 }, t), 'vide'); assert.equal(C.planning({ minutes: 600, cout: 700 }, t), 'partiel'); assert.equal(C.planning({ minutes: 900, cout: 310 }, t), 'ok'); });
ok('Import : formats français, TTC, lignes refusées', () => {
  const r = C.lireVentes('Date;Ventes\n01/09/2027;1 234,50 €\n2027-09-02;1500.25\n3/9/27\t2.100,00\n31/02/2027;10\n01/09/2027;65,50');
  assert.deepEqual(r.jours, [{ jour: '2027-09-01', ventes: 1300 }, { jour: '2027-09-02', ventes: 1500.25 }, { jour: '2027-09-03', ventes: 2100 }]); assert.equal(r.refus, 2);
  assert.equal(C.lireVentes('01/09/2027;1100', 10).jours[0].ventes, 1000);
});
console.log('=== CALCULS DU COPILOTE PASSÉS ===');
