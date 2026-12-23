// Copilote : conseils pour le planning et les objectifs de primes. Calculs seuls (testés par tests/copilote.mjs).
import { prevoir } from './copilote-calculs.js';
const somme = l => l.reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------- Planning
// jours : [{ d, prev, ferme, heures, salle, cuisine }] (hors direction). contrats : heures dues par contrat cette semaine.
// Les heures des contrats sont payées de toute façon : on les répartit selon les ventes prévues. Des extras seulement si les ventes le permettent.
export function conseillerPlanning({ jours, coutHeure, contrats, seuil, minimum }) {
  const O = jours.filter(j => !j.ferme && j.prev > 0);
  if (!O.length || !(coutHeure > 0)) return null;
  const ventes = somme(O.map(j => j.prev)), budget = ventes * seuil / 100 / coutHeure;
  const total = Math.max(contrats, budget, minimum * O.length);
  let a = 0, b = total / Math.min(...O.map(j => j.prev));   // heures = k × ventes, jamais sous le minimum : on cherche k
  for (let i = 0; i < 60; i++) { const k = (a + b) / 2; if (somme(O.map(j => Math.max(minimum, k * j.prev))) > total) b = k; else a = k; }
  const R = jours.map(j => {
    if (j.ferme) return { ...j, conseil: 0, ecart: j.heures };
    if (!(j.prev > 0)) return { ...j, conseil: null, ecart: 0 };
    const conseil = Math.round(Math.max(minimum, a * j.prev)), e = Math.round(j.heures - conseil);
    return { ...j, conseil, ecart: Math.abs(e) >= Math.max(3, conseil * .12) ? e : 0 };
  });
  const prevues = somme(jours.map(j => j.heures)), messages = [];
  if (prevues > 0) {   // semaine vide : la ligne suffit pour commencer
    const vides = R.filter(j => !j.ferme && j.conseil && !j.heures).map(j => j.d);
    if (vides.length) messages.push({ type: 'vide', jours: vides });
    const sur = R.filter(j => j.ecart > 0).sort((x, y) => y.ecart - x.ecart).map(j => ({ ...j })), sous = R.filter(j => j.ecart < 0).sort((x, y) => x.ecart - y.ecart).map(j => ({ ...j }));
    for (const s of sur) { const c = sous.find(x => x.ecart <= -2); if (!c || messages.filter(m => m.type === 'deplacer').length >= 2) break; const h = Math.min(s.ecart, -c.ecart); messages.push({ type: 'deplacer', de: s.d, vers: c.d, heures: h }); s.ecart -= h; c.ecart += h; }
    for (const j of R) if (!j.ferme && j.heures > 0) for (const p of ['salle', 'cuisine']) if (!(j[p] > 0)) messages.push({ type: 'manque', d: j.d, poste: p });
    if (prevues > total * 1.08 && prevues - total >= 4) messages.push({ type: 'trop', heures: Math.round(prevues - total) });
  }
  if (contrats > budget * 1.05) messages.push({ type: 'contrats', heures: Math.round(contrats - budget) });
  else if (budget - contrats >= 5) messages.push({ type: 'extras', heures: Math.round(budget - contrats) });
  return { jours: R, ventes, budget, total: Math.round(total), prevues, messages, part: prevues * coutHeure / ventes * 100 };
}

// ---------------------------------------------------------------- Objectif de ventes : est-il réaliste ?
// On ne juge que sur des ventes réelles : les jours prévus d'après l'objectif lui-même ne comptent pas.
export function jugerVentes(P, jours) {
  let prevu = 0, objectif = 0, n = 0, ouverts = 0;
  for (const x of jours) {
    if (x.ferme || !(x.o > 0)) continue; ouverts++;
    const p = x.v != null ? { v: x.v, methode: 'reel' } : prevoir(P, x.j);
    if (p.v == null || p.methode === 'objectif' || p.methode === 'ferme') continue;
    prevu += p.v; objectif += x.o; n++;
  }
  if (!ouverts || n < 10 || n / ouverts < .4) return { avis: 'inconnu' };
  const ratio = objectif / prevu;
  return { ratio, part: n / ouverts, prevu, objectif, avis: ratio < .98 ? 'facile' : ratio <= 1.05 ? 'realiste' : ratio <= 1.12 ? 'ambitieux' : 'haut' };
}

// ---------------------------------------------------------------- Objectifs à proposer
const ALCOOL = /(^|[^a-zà-ÿ])(vins?|rouges?|blancs?|ros[ée]s?|bouteilles?|pichets?|verres?|bi[èe]res?|pressions?|cocktails?|spritz|champagnes?|proseccos?|alcools?|digestifs?|ap[ée]ritifs?|pastis|ricard|whisky|rhum|gin|vodka|kir)(?![a-zà-ÿ])/i;
const demi = x => Math.floor(x * 2) / 2;

// semaines : [{ s: lundi, p: produit, c: famille, q, ht }], semaines complètes seulement
export function proposerProduits({ semaines, cout, charge, effectif }) {
  const S = [...new Set(semaines.map(x => x.s))].sort().slice(-12), M = new Map();
  if (S.length < 6) return { liste: [], semaines: S.length };
  for (const x of semaines) { if (!S.includes(x.s) || ALCOOL.test(`${x.p} ${x.c || ''}`)) continue; const o = M.get(x.p) || { p: x.p, q: {}, ht: 0 }; o.q[x.s] = (o.q[x.s] || 0) + x.q; o.ht += x.ht; M.set(x.p, o); }
  const L = [];
  for (const o of M.values()) {
    const q = S.map(s => o.q[s] || 0), n = somme(q), moy = n / S.length;
    if (moy < 5 || !(o.ht > 0) || q.filter(x => x > 0).length < S.length - 1) continue;
    // Cible : atteinte environ 3 semaines sur 10, au moins 8 % au-dessus de la moyenne, jamais plus que le record
    const tri = [...q].sort((a, b) => a - b), cible = Math.min(tri.at(-1), Math.max(Math.ceil(moy * 1.08), tri[Math.ceil(.7 * q.length) - 1]));
    const reussies = q.filter(x => x >= cible).length, gain = (cible - moy) * (o.ht / n) * (99 - cout) / 100, montant = demi(gain * .4 / charge / Math.max(1, effectif));
    if (cible <= moy || montant < 1) continue;   // une prime de moins de 1 € ne motive personne
    L.push({ nom: o.p.slice(0, 60), cible, moyenne: Math.round(moy), reussies, sur: S.length, gain, montant, periode: 's', sens: 'min', mode: 'cumul' });
  }
  return { liste: L.sort((a, b) => b.gain - a.gain).slice(0, 3), semaines: S.length };
}

// Coût des produits : un point de mieux que la réalité ; déjà sous le prévu, on demande seulement de tenir
export function proposerCuisine({ reel, prevu, ventesMois, charge, effectif }) {
  const cible = Math.round((reel == null ? prevu : reel <= prevu ? reel : Math.max(prevu, reel - 1)) * 2) / 2;
  const gain = ventesMois * (reel == null ? .01 : reel <= prevu ? .005 : Math.max(.005, (reel - cible) / 100)), montant = Math.floor(gain * .4 / charge / Math.max(1, effectif) / 5) * 5;
  if (!(ventesMois > 0) || !effectif) return null;
  return { nom: 'Coût des produits, %', cible, reel, gain, montant: Math.max(5, montant), periode: 'm', sens: 'max', mode: 'releve' };
}
