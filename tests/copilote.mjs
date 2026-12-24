// Tests des calculs du Copilote : node tests/copilote.mjs
import assert from 'node:assert/strict';
import * as C from '../js/copilote-calculs.js';
import * as K from '../js/copilote-conseils.js';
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
ok('Comparer : seulement avec 28 jours qui ont leur équivalent', () => {
  const l = mk('2027-09-01', auj, d => ({ v: d < '2027-10-01' || d >= '2028-09-10' ? base(d) : undefined }));
  const n = C.joursComparables(l); assert.ok(n > 10 && n < 28, String(n)); assert.ok(C.joursComparables(mk('2027-01-01', auj, d => ({ v: base(d) }))) > 200); assert.equal(C.joursComparables([]), 0);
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
ok('Objectif de l\'année : vendu, sinon objectif, jamais la prévision ni l\'ajusté', () => {
  // les ventes récentes (1 000 €) sont sous l'objectif (1 500 €) ; retard : l'ajusté monte à 3 000 €
  const l = mk('2028-08-20', C.plus(auj, 13), d => ({ v: d < auj ? 1000 : undefined, o: 1500, cap: d < auj ? 1500 : 3000, ferme: d === C.plus(auj, 2) || undefined })), P = C.preparer(l, auj), s = Array.from({ length: 7 }, (_, i) => C.plus(auj, i - 1));
  assert.deepEqual(C.attendu(P, s[0]), { v: 1000, source: 'vendu' }); assert.deepEqual(C.attendu(P, s[1]), { v: 1500, source: 'objectif' }); assert.equal(C.attendu(P, s[3]).v, 0);
  assert.deepEqual(C.ventesPeriode(P, s), { ventes: 8500, vendu: 1000, vise: 7500, manque: 0 });
  pres(C.repartirObjectif(P, s).reduce((a, b) => a + b, 0), 8500, .01);
});
ok('Objectif : la météo déplace les heures, le total de la semaine reste l\'objectif', () => {
  const l = mk(auj, C.plus(auj, 6), d => ({ o: 1000, m: d === auj ? { t: 14, p: 4 } : { t: 12, p: 0 } })), P = C.preparer(l, auj), r = C.repartirObjectif(P, l.map(x => x.j));
  pres(r.reduce((a, b) => a + b, 0), 7000, .01); assert.ok(r[0] < r[1] * .9);
});
ok('Sans ventes ni objectif un jour ouvert : pas de taux', () => assert.equal(C.ventesPeriode(C.preparer([{ j: auj, o: 900 }], auj), [auj, C.plus(auj, 1)]).ventes, null));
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
const sem = (h, prev = [1700, 1700, 1700, 1700, 1700, 1000, 1000]) => prev.map((p, i) => ({ d: 'j' + i, prev: p, ferme: false, heures: h[i], salle: 1, cuisine: 1 }));
ok('Planning : les heures suivent les ventes et le total est respecté', () => {
  const r = K.conseillerPlanning({ jours: sem([0, 0, 0, 0, 0, 0, 0]), coutHeure: 18, contrats: 200, seuil: 35, minimum: 16 });
  pres(r.jours.reduce((t, j) => t + j.conseil, 0), 204, 4); assert.ok(r.jours[0].conseil > r.jours[5].conseil); assert.ok(!r.messages.some(m => m.type === 'deplacer'));
});
ok('Planning : jamais sous le minimum, jour fermé à zéro', () => {
  const j = sem([20, 20, 20, 20, 20, 20, 20], [3000, 3000, 3000, 3000, 3000, 200, 0]); j[6].ferme = true;
  const r = K.conseillerPlanning({ jours: j, coutHeure: 18, contrats: 100, seuil: 35, minimum: 16 }); assert.equal(r.jours[5].conseil, 16); assert.equal(r.jours[6].conseil, 0); assert.equal(r.jours[6].ecart, 20);
});
ok('Planning : propose de déplacer du jour trop chargé vers le jour trop léger', () => {
  const r = K.conseillerPlanning({ jours: sem([20, 33, 33, 33, 33, 32, 20]), coutHeure: 18, contrats: 204, seuil: 35, minimum: 16 });
  assert.deepEqual(r.messages.find(m => m.type === 'deplacer') && [r.messages[0].de, r.messages[0].vers], ['j5', 'j0']);
});
ok('Planning : contrats au-dessus du budget, poste manquant signalé', () => {
  const j = sem([30, 30, 30, 30, 30, 20, 20], [900, 900, 900, 900, 900, 500, 500]); j[2].cuisine = 0;
  const r = K.conseillerPlanning({ jours: j, coutHeure: 18, contrats: 190, seuil: 35, minimum: 16 }); assert.ok(r.messages.some(m => m.type === 'contrats')); assert.ok(r.messages.some(m => m.type === 'manque' && m.d === 'j2' && m.poste === 'cuisine')); assert.ok(!r.messages.some(m => m.type === 'extras'));
});
ok('Objectif de ventes : jugé sur les vraies ventes, jamais sur lui-même', () => {
  const l = f => mk('2028-08-01', '2028-11-30', d => ({ v: d < auj ? 1000 : undefined, o: d < auj ? 1000 : 1000 * f }));
  const nu = mk(auj, '2028-11-30', () => ({ o: 5000 })); assert.equal(K.jugerVentes(C.preparer(nu, auj), nu).avis, 'inconnu');
  const juge = o => { const j = mk('2028-08-01', '2028-11-30', d => ({ v: d < auj ? 1000 : undefined, o: d >= '2028-10-01' ? o : undefined })); return K.jugerVentes(C.preparer(j, auj), j.filter(x => x.j >= '2028-10-01')).avis; };
  assert.equal(juge(900), 'facile'); assert.equal(juge(1030), 'realiste'); assert.equal(juge(1100), 'ambitieux'); assert.equal(juge(1300), 'haut');
});
ok('Produits : cible déjà atteinte de temps en temps, prime financée par la vente, pas d\'alcool', () => {
  const Q = [40, 44, 38, 50, 42, 52, 41, 39, 48, 43], s = []; Q.forEach((q, i) => { const w = C.plus('2028-07-03', 7 * i); s.push({ s: w, p: 'Café gourmand', c: 'Desserts', q, ht: q * 8.6 }, { s: w, p: 'Verre de rouge', c: 'Vins', q: q * 3, ht: q * 15 }, { s: w, p: 'Sirop', c: '', q: 6, ht: 12 }); });
  const r = K.proposerProduits({ semaines: s, cout: 32, charge: 1.5, effectif: 3 }); assert.equal(r.liste.length, 1); const x = r.liste[0];
  assert.equal(x.nom, 'Café gourmand'); assert.ok(x.cible > x.moyenne && x.cible <= 52 && x.reussies >= 1 && x.reussies <= 4); assert.ok(x.montant * 3 * 1.5 <= x.gain * .41);
  assert.equal(K.proposerProduits({ semaines: s.filter(y => y.s < '2028-08-01'), cout: 32, charge: 1.5, effectif: 3 }).liste.length, 0);
});
ok('Cuisine : un point de mieux que la réalité', () => { assert.equal(K.proposerCuisine({ reel: 35.2, prevu: 32, ventesMois: 40000, charge: 1.5, effectif: 2 }).cible, 34); assert.equal(K.proposerCuisine({ reel: null, prevu: 32, ventesMois: 40000, charge: 1.5, effectif: 2 }).cible, 32); assert.equal(K.proposerCuisine({ reel: 30, prevu: 32, ventesMois: 40000, charge: 1.5, effectif: 2 }).cible, 30); });
ok('Planning : jour ouvert sans personne signalé', () => { const r = K.conseillerPlanning({ jours: sem([0, 33, 33, 33, 33, 20, 20]), coutHeure: 18, contrats: 170, seuil: 35, minimum: 16 }); assert.deepEqual(r.messages[0], { type: 'vide', jours: ['j0'] }); });
console.log('=== CALCULS DU COPILOTE PASSÉS ===');
