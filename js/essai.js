// Période d'essai : durées maximales, date de fin, renouvellement et délais de prévenance.
// Sources : C. trav. L1221-19 à L1221-26 (CDI), L1242-10 (CDD), L6222-18 (apprentissage),
// convention HCR (IDCC 1979) art. 13 : renouvellement une fois (accord de branche étendu, art. L1221-21), sauf niveau I échelon 1 ;
// essai des cadres supérieurs fixé de gré à gré. Depuis 2009, les durées plus courtes de l'article 13 ne s'appliquent plus : durées légales.
import { addDays, fromISO, toISO } from './dates.js';
import { positionDe } from './hcr.js';

const MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const dateLongue = iso => { if (!iso) return ''; const d = fromISO(iso); return `${d.getDate() === 1 ? '1er' : d.getDate()} ${MOIS_LONG[d.getMonth()]} ${d.getFullYear()}`; };
export const joursEntre = (a, b) => Math.round((fromISO(b) - fromISO(a)) / 864e5);

// Date « même quantième » n mois plus tard (dernier jour du mois s'il n'existe pas)
function memeJour(iso, n) {
  const d = fromISO(iso), j = d.getDate();
  const x = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const der = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
  return { iso: toISO(new Date(x.getFullYear(), x.getMonth(), Math.min(j, der))), existe: j <= der };
}
// Fin d'une durée en mois commencée le jour « debut » inclus : la veille du même quantième
// (ex. 15 mars + 2 mois → 14 mai ; 1er mars + 1 mois → 31 mars ; 31 janvier + 1 mois → 28 ou 29 février)
export function finMois(debut, n) {
  const m = memeJour(debut, n);
  return m.existe ? addDays(m.iso, -1) : m.iso;
}
export const finDuree = (debut, d) => d.unite === 'mois' ? finMois(debut, d.n) : addDays(debut, d.n * (d.unite === 'semaines' ? 7 : 1) - 1);

// « 2 mois », « 15 jours », « 1 semaine », « 3 jours calendaires » → { n, unite }
export function lireDuree(txt) {
  const m = /(\d+(?:[.,]5)?)\s*(mois|semaines?|jours?)/i.exec(txt || '');
  if (!m) return null;
  const n = Number(m[1].replace(',', '.')), u = m[2].toLowerCase();
  if (u.startsWith('mois')) return Number.isInteger(n) ? { n, unite: 'mois' } : { n: Math.round(n * 30), unite: 'jours' };
  return { n: Math.round(n), unite: u.startsWith('sem') ? 'semaines' : 'jours' };
}
export const texteDuree = d => !d ? '' : d.unite === 'mois' ? `${d.n} mois` : d.unite === 'semaines' ? `${d.n} semaine${d.n > 1 ? 's' : ''}` : `${d.n} jour${d.n > 1 ? 's' : ''}`;
const enJours = (debut, d) => joursEntre(debut, finDuree(debut, d)) + 1;

// Catégorie d'après la qualification HCR : I à III employés, IV agents de maîtrise, V cadres
export function categorie(qualif) {
  const p = positionDe(qualif);
  if (!p) return null;
  const n = p.split('-')[0];
  return n === 'V' ? 'cadre' : n === 'IV' ? 'maitrise' : 'employe';
}
const MAX_CDI = { employe: 2, maitrise: 3, cadre: 4 };
const LIB_CAT = { employe: 'employé', maitrise: 'agent de maîtrise', cadre: 'cadre' };

// Règles applicables au contrat : durée maximale, fin conseillée, renouvellement
export function essaiLegal(r) {
  const debut = r.date_entree, t = r.type_contrat;
  if (!debut) return null;
  const facon = t === 'professionnalisation' ? (r.date_fin_prevue ? 'CDD' : 'CDI') : t;
  if (facon === 'CDI') {
    const cat = categorie(r.qualification);
    const n = MAX_CDI[cat || 'employe'];
    const p = positionDe(r.qualification);
    let interdit = '';
    if (p === 'I-1') interdit = 'La convention HCR interdit le renouvellement pour le niveau I échelon 1.';
    return {
      max: { n, unite: 'mois' }, fin: finMois(debut, n), cat,
      texte: `CDI ${cat ? LIB_CAT[cat] : '(qualification à préciser : employé par défaut)'} : ${n} mois au maximum (art. L1221-19).`,
      renouvelable: !interdit, interdit,
      attention: cat === 'cadre' ? 'Cadre supérieur : la convention HCR fixe son essai de gré à gré et ne prévoit pas son renouvellement ; ne le prévois que pour un cadre (niveau V) qui n\'est pas cadre supérieur.' : '',
      totalMax: { n: n * 2, unite: 'mois' },
    };
  }
  if (facon === 'CDD' || facon === 'CDD_usage') {
    if (!r.date_fin_prevue) return { max: null, fin: null, texte: 'CDD : 1 jour par semaine de contrat (2 semaines au plus jusqu\'à 6 mois, 1 mois au-delà). Indique d\'abord la fin du contrat.', renouvelable: false, interdit: 'Pas de renouvellement de l\'essai en CDD.' };
    const total = joursEntre(debut, r.date_fin_prevue) + 1;
    const long = r.date_fin_prevue > finMois(debut, 6);
    const plafond = long ? enJours(debut, { n: 1, unite: 'mois' }) : 14;
    const n = Math.max(1, Math.min(Math.floor(total / 7), plafond));
    return {
      max: { n, unite: 'jours' }, fin: addDays(debut, n - 1),
      texte: `CDD de ${total} jours : 1 jour par semaine, soit ${n} jour${n > 1 ? 's' : ''} calendaires au maximum (${long ? '1 mois' : '2 semaines'} au plus, art. L1242-10).`,
      renouvelable: false, interdit: 'Pas de renouvellement de l\'essai en CDD.',
    };
  }
  if (t === 'apprentissage') {
    return {
      max: { n: 45, unite: 'jours' }, fin: addDays(debut, 44),
      texte: 'Apprentissage : rupture libre pendant les 45 premiers jours, consécutifs ou non, de formation pratique en entreprise (art. L6222-18). Les jours au CFA ne comptent pas : décale la date d\'autant.',
      renouvelable: false, interdit: 'Pas de renouvellement en apprentissage.',
    };
  }
  return null;
}

// Date de fin de l'essai en cours (renouvellement compris)
export const finEssai = r => r.essai_renouvele_jusqu || r.essai_fin || null;

// Délai de prévenance de l'employeur selon la présence au jour où le salarié est prévenu (L1221-25)
export function prevenance(entree, jour) {
  if (jour < addDays(entree, 8)) return { libelle: '24 heures', fin: addDays(jour, 1) };
  if (jour <= addDays(finMois(entree, 1), 1)) return { libelle: '48 heures', fin: addDays(jour, 2) };
  if (jour <= addDays(finMois(entree, 3), 1)) return { libelle: '2 semaines', fin: addDays(jour, 14) };
  return { libelle: '1 mois', fin: memeJour(jour, 1).iso };
}
// Délai quand c'est le salarié qui part (L1221-26)
export const prevenanceSalarie = (entree, jour) => jour < addDays(entree, 8) ? '24 heures' : '48 heures';

// Délai de prévenance applicable à ce contrat (aucun en apprentissage ni pour un essai de CDD de moins d'une semaine)
export function prevenanceContrat(r, jour) {
  if (r.type_contrat === 'apprentissage') return null;
  if (['CDD', 'CDD_usage'].includes(r.type_contrat) && r.essai_fin && joursEntre(r.date_entree, r.essai_fin) + 1 < 7) return null;
  return prevenance(r.date_entree, jour);
}
// Dernier jour pour prévenir en respectant tout le délai sans dépasser la fin de l'essai
export function dernierJourPrevenir(r) {
  const fin = finEssai(r);
  if (!fin) return null;
  for (const j of [addDays(fin, -1), addDays(fin, -2), addDays(fin, -14), memeJour(fin, -1).iso]) {
    if (j < r.date_entree) continue;
    const p = prevenanceContrat(r, j);
    if (!p || p.fin <= fin) return j;
  }
  return r.date_entree;
}
