// Estimation de la masse salariale (brut + charges patronales estimées).
// Règles : salaire mensualisé (52/12 semaines par mois), majorations HCR des heures sup
// (+10 % de la 36e à la 39e, +20 % de la 40e à la 43e, +50 % au-delà), heures complémentaires
// des temps partiels (+10 % jusqu'à 1/10 du contrat, +25 % au-delà), extras payés à l'heure
// avec l'indemnité de congés payés de 10 %. Les heures en dessous du contrat ne réduisent pas
// le salaire mensualisé. Estimation indicative, à faire valider par le cabinet de paie.

const SEM_PAR_MOIS = 52 / 12;

// Heures « pondérées » d'une semaine à temps plein (h en heures)
function pondere(h) {
  return Math.min(h, 35)
    + 1.1 * Math.max(0, Math.min(h, 39) - 35)
    + 1.2 * Math.max(0, Math.min(h, 43) - 39)
    + 1.5 * Math.max(0, h - 43);
}

// Taux horaire brut de base d'un salarié
export function tauxHoraire(e) {
  if (e.contract === 'extra') return Number(e.taux_horaire) || 0;
  if (Number(e.taux_horaire) > 0 && Number(e.weekly_hours) > 0) return Number(e.taux_horaire);   // taux choisi dans la fiche
  const brut = Number(e.salaire_brut) || 0, h = Number(e.weekly_hours) || 0;
  if (!brut || !h) return 0;
  return h >= 35 ? brut / (pondere(h) * SEM_PAR_MOIS) : brut / (h * SEM_PAR_MOIS);
}

// Coût brut en plus du salaire mensuel pour une semaine où le salarié a travaillé `minutes`
export function brutVariableSemaine(e, minutes) {
  const t = tauxHoraire(e);
  if (!t) return 0;
  const h = minutes / 60;
  if (e.contract === 'extra') return h * t * 1.1; // + 10 % d'indemnité de congés payés
  const c = Number(e.weekly_hours) || 0;
  if (h <= c) return 0;
  if (c >= 35) return t * (pondere(h) - pondere(c));
  const compl = h - c, palier = c / 10;
  return t * (1.1 * Math.min(compl, palier) + 1.25 * Math.max(0, compl - palier));
}

// Coût brut d'une semaine (part fixe mensualisée ramenée à la semaine + variable)
export function brutSemaine(e, minutes) {
  const fixe = e.contract === 'extra' ? 0 : (Number(e.salaire_brut) || 0) / SEM_PAR_MOIS;
  return fixe + brutVariableSemaine(e, minutes);
}

export const coutEmployeur = (brut, tauxCharges) => brut * (1 + (Number(tauxCharges) || 0) / 100);

export const euros = n => `${Math.round(n).toLocaleString('fr-FR')} €`;
