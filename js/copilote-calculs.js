// Copilote : prévisions et résultat du jour. Calculs seuls, sans écran ni base (testés par tests/copilote.mjs).
export const plus = (iso, n) => { const d = new Date(`${iso}T12:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const somme = l => l.reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------- Météo
// Effets de départ : des hypothèses, remplacées peu à peu par ce qui est vraiment observé au restaurant
export const TEMPS = {
  beau: { nom: 'Beau temps', icone: '☀️', effet: .10 }, neutre: { nom: 'Temps normal', icone: '⛅', effet: 0 }, froid: { nom: 'Grand froid', icone: '🥶', effet: -.05 },
  chaleur: { nom: 'Canicule', icone: '🥵', effet: -.08 }, pluie: { nom: 'Pluie', icone: '🌧️', effet: -.12 }, forte: { nom: 'Forte pluie', icone: '⛈️', effet: -.20 }, neige: { nom: 'Neige', icone: '❄️', effet: -.25 },
};
export function temps(m) {
  if (!m) return null;
  if (/snow|sleet/.test(m.s || '')) return 'neige';
  if (m.p >= 8) return 'forte';
  if (m.p >= 2) return 'pluie';
  if (m.t >= 33) return 'chaleur';
  if (m.t >= 18 && (m.p || 0) < 1) return 'beau';
  if (m.t <= 3) return 'froid';
  return 'neutre';
}
const vendu = x => x && x.v > 0;

// Compare chaque jour passé aux mêmes jours de semaine autour (4 semaines avant et après) : l'écart moyen par temps
export function apprendreMeteo(jours, auj) {
  const J = new Map(jours.map(x => [x.j, x])), g = {};
  for (const x of jours) {
    const t = temps(x.m); if (!t || x.j >= auj || !vendu(x)) continue;
    const voisins = [-28, -21, -14, -7, 7, 14, 21, 28].map(n => J.get(plus(x.j, n))).filter(y => vendu(y) && y.j < auj).map(y => y.v);
    if (voisins.length < 3) continue;
    (g[t] ||= []).push(x.v / (somme(voisins) / voisins.length) - 1);
  }
  return Object.fromEntries(Object.entries(TEMPS).map(([k, d]) => {
    const l = g[k] || [], n = l.length, obs = n ? somme(l) / n : 0;
    // 8 jours observés pèsent autant que l'hypothèse de départ ; effet borné à ±40 %
    return [k, { effet: k === 'neutre' ? 0 : Math.max(-.4, Math.min(.4, (n * obs + 8 * d.effet) / (n + 8))), n, depart: d.effet }];
  }));
}

// ---------------------------------------------------------------- Prévision d'un jour
// Même jour de semaine l'an dernier (364 jours) × évolution récente, et derniers mêmes jours de cette année ; sinon l'objectif. Puis la météo.
export function preparer(jours, auj) {
  const J = new Map(jours.map(x => [x.j, x])), effets = apprendreMeteo(jours, auj);
  const sec = x => x.v / (1 + (effets[temps(x.m)]?.effet || 0));   // ventes ramenées à un temps normal
  let a = 0, b = 0, n = 0;
  for (let k = 1; k <= 35; k++) { const x = J.get(plus(auj, -k)), y = J.get(plus(auj, -k - 364)); if (vendu(x) && vendu(y)) { a += x.v; b += y.v; n++; } }
  return { J, effets, sec, auj, evolution: n >= 7 ? Math.max(.6, Math.min(1.6, a / b)) : null };
}
export function prevoir(P, d) {
  const x = P.J.get(d);
  if (x?.ferme) return { v: 0, methode: 'ferme' };
  const l = [[-371, .25], [-364, .5], [-357, .25]].map(([n, p]) => [P.J.get(plus(d, n)), p]).filter(([y]) => vendu(y));
  const an = l.length && (l.length > 1 || l[0][1] === .5) ? somme(l.map(([y, p]) => P.sec(y) * p)) / somme(l.map(([, p]) => p)) * (P.evolution || 1) : null;
  const r = []; for (let k = 1; k <= 10 && r.length < 6; k++) { const jour = plus(d, -7 * k), y = P.J.get(jour); if (jour < P.auj && vendu(y)) r.push(y); }
  let rec = null;
  if (r.length >= 2) {
    const poids = r.map((_, i) => r.length - i); rec = somme(r.map((y, i) => P.sec(y) * poids[i])) / somme(poids);
    const o = r.filter(y => y.o > 0).map(y => y.o);   // la saison : rapport entre les objectifs
    if (x?.o > 0 && o.length === r.length) rec *= Math.max(.5, Math.min(2, x.o / (somme(o) / o.length)));
  }
  const base = an != null && rec != null ? (an + rec) / 2 : an ?? rec ?? (x?.o > 0 ? x.o : null);
  if (base == null) return { v: null, methode: 'rien' };
  const t = temps(x?.m), effet = t ? P.effets[t].effet : 0;
  return { v: Math.round(base * (1 + effet)), base: Math.round(base), temps: t, effet, methode: an != null && rec != null ? 'deux' : an != null ? 'annee' : rec != null ? 'recent' : 'objectif', nb: r.length };
}

// Ventes de référence d'un jour, pour le poids de l'équipe : vendu, sinon l'objectif de l'année réparti par jour, sinon la prévision.
// L'objectif de départ, pas l'ajusté : un retard à rattraper ferait croire que l'équipe pèse moins lourd.
export function attendu(P, d) {
  const x = P.J.get(d);
  if (x?.v != null) return { v: x.v, source: 'vendu' };
  if (x?.ferme) return { v: 0, source: 'ferme' };
  if (x?.o > 0) return { v: x.o, source: 'objectif' };
  const p = prevoir(P, d);
  return { v: p.v, source: p.v == null ? 'rien' : 'prevision' };
}
// Poids de l'équipe sur une période. ventes = null s'il manque des ventes un jour ouvert : pas de taux faux.
export function ventesPeriode(P, jours, compte = () => true) {
  let ventes = 0, vendu = 0, vise = 0, manque = 0;
  for (const d of jours) {
    const r = attendu(P, d);
    if (r.source === 'rien') { if (compte(d)) manque++; continue; }
    ventes += r.v; if (r.source === 'vendu') vendu += r.v; else vise += r.v;
  }
  return { ventes: manque ? null : ventes, vendu, vise, manque };
}
// Ventes par jour pour répartir les heures : le total suit l'objectif, la répartition suit la prévision (habitudes, météo)
export function repartirObjectif(P, jours) {
  const L = jours.map(d => ({ d, r: attendu(P, d), p: prevoir(P, d) })), O = L.filter(x => x.r.source === 'objectif' && x.p.v > 0);
  const k = O.length ? somme(O.map(x => x.r.v)) / somme(O.map(x => x.p.v)) : 1;
  return L.map(x => (O.includes(x) ? x.p.v * k : x.r.v));
}

// ---------------------------------------------------------------- Résultat d'un jour
export function resultat(x, ventes, equipe, R, joursOuverts) {
  const n = Math.max(1, joursOuverts), taux = R.cout_matiere / 100, cb = R.frais_carte / 100;
  const matiere = x?.mat != null && x.v != null && ventes === x.v ? x.mat : ventes * taux;
  const L = { ventes, matiere, carte: ventes * cb, equipe: equipe || 0, loyer: R.loyer / n, fonctionnement: R.fonctionnement / n, remuneration: R.remuneration / n, prets: R.prets / n };
  L.reste = ventes - L.matiere - L.carte - L.equipe - L.loyer - L.fonctionnement - L.remuneration - L.prets;
  const tm = ventes > 0 ? L.matiere / ventes : taux;
  L.seuil = (L.equipe + L.loyer + L.fonctionnement + L.remuneration + L.prets) / Math.max(.05, 1 - tm - cb);   // ventes à faire pour ne rien perdre
  return L;
}
export const joursOuverts = (jours, mois) => jours.filter(x => x.j.startsWith(mois) && !x.ferme).length;

// Fin de mois : ce qui est vendu + ce qui est prévu. Les jours passés non saisis sont signalés, jamais inventés.
export function finDeMois(P, jours, mois) {
  let fait = 0, prevu = 0, objectif = 0, oublis = 0;
  for (const x of jours) {
    if (!x.j.startsWith(mois)) continue;
    objectif += x.o || 0;
    if (x.v != null) fait += x.v; else if (x.j >= P.auj) prevu += prevoir(P, x.j).v || 0; else if (!x.ferme) oublis++;
  }
  return { fait, prevu, total: fait + prevu, objectif, oublis };
}

// Année précédente : pour chaque jour vendu, le même jour de semaine 364 jours avant
// Assez de jours pour comparer deux années : au moins 28 jours vendus qui ont leur équivalent 52 semaines plus tôt
export const JOURS_POUR_COMPARER = 28;
export function joursComparables(jours) { const v = new Map(jours.map(x => [x.j, x.v])); return jours.filter(x => x.v > 0 && v.get(plus(x.j, -364)) > 0).length; }
export function comparer(jours, debut, fin) {
  const J = new Map(jours.map(x => [x.j, x])); let a = 0, b = 0, n = 0, sans = 0;
  for (const x of jours) {
    if (x.j < debut || x.j > fin || x.v == null) continue;
    const y = J.get(plus(x.j, -364)); if (y?.v == null) { sans++; continue; }
    a += x.v; b += y.v; n++;
  }
  return { cette: a, avant: b, n, sans, ecart: b > 0 ? a / b - 1 : null };
}

// Planning du jour : « vide » (personne de prévu) ou « partiel » (semaine à moitié remplie : les salaires pèsent sur trop peu d'heures)
export function planning(e, tous) {
  if (!(e?.minutes > 0) || !(e.cout > 0)) return 'vide';
  const h = tous.filter(x => x.minutes > 0 && x.cout > 0).map(x => x.cout / x.minutes).sort((a, b) => a - b);
  return h.length >= 5 && e.cout / e.minutes > 1.5 * h[Math.floor(h.length / 2)] ? 'partiel' : 'ok';
}

// Trop de monde au planning ? Heures à déplacer pour revenir au repère
export function equipeTrop(prev, cout, minutes, seuil) {
  if (!(prev > 0) || !(cout > 0) || !(minutes > 0)) return null;
  const part = cout / prev * 100;
  return { part, heures: part > seuil ? Math.round((cout - prev * seuil / 100) / (cout / (minutes / 60))) : 0 };
}

// Lignes « date ; montant » d'un export ou d'un tableur
export function lireVentes(texte, tva = null) {
  const V = new Map(); let refus = 0;
  for (const brut of String(texte).split(/\r?\n/)) {
    const l = brut.trim(); if (!l) continue;
    const m = l.match(/^"?(?:(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2}))"?[\s;,\t]+"?(.+?)"?[;,\s]*$/);
    let mt = m ? m[7].split(/[;\t]/)[0].replace(/[€\s"\u00a0\u202f]/g, '') : '';
    if (/,\d{1,2}$/.test(mt)) mt = mt.replace(/\./g, '').replace(',', '.'); else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(mt)) mt = mt.replace(/,/g, '');
    const iso = m && (m[1] ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : `${m[6].length === 2 ? '20' : ''}${m[6]}-${m[5].padStart(2, '0')}-${m[4].padStart(2, '0')}`);
    const d = iso && new Date(`${iso}T12:00Z`);
    if (!/^\d+(\.\d+)?$/.test(mt) || isNaN(d) || d.toISOString().slice(0, 10) !== iso) { refus++; continue; }
    V.set(iso, (V.get(iso) || 0) + Number(mt));
  }
  return { jours: [...V].sort().map(([jour, v]) => ({ jour, ventes: Math.round(v / (tva != null ? 1 + tva / 100 : 1) * 100) / 100 })), refus };
}
