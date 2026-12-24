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

// ---------------------------------------------------------------- Une semaine complète (même règle dans supabase/v28.sql)
export const NON_PAYEES = ['sans_solde', 'injustifiee', 'parental'];
export const nonPayee = a => NON_PAYEES.includes(a.type) || a.justifiee === false;
// Entrée et sortie : le registre du personnel, sinon la date d'entrée de la fiche
export function periodeDe(e, registre = []) {
  const l = registre.filter(r => r.employee_id === e.id && r.categorie !== 'stagiaire');
  if (!l.length) return { entree: e.date_entree || null, sortie: null };
  return { entree: l.map(r => r.date_entree).sort()[0], sortie: l.some(r => !r.date_sortie) ? null : l.map(r => r.date_sortie).sort().at(-1) };
}
// jours : dates de la période ; minutes : ce qui y a été travaillé. Un salarié sorti (inactif) sans date de sortie ne compte que s'il a travaillé.
export function joursPresents(e, jours, minutes, registre) {
  const { entree, sortie } = periodeDe(e, registre);
  if (e.active === false && !sortie) return minutes > 0 ? jours.length : 0;
  const n = jours.filter(d => (!entree || d >= entree) && (!sortie || d <= sortie)).length;
  return n || (minutes > 0 ? jours.length : 0);
}
// parJour : { date: minutes }. absences : demandes acceptées de ce salarié.
//  - salaire mensuel ramené à la semaine, au prorata des jours de présence dans l'entreprise, moins les jours non payés (5 par semaine au plus) ;
//  - congés payés comptés pour déclencher les heures sup (Cass. soc., 10 septembre 2025, n° 23-14.455), 5 jours par semaine au plus avec les jours travaillés.
export function semaineSalarie(e, jours, parJour, absences = [], registre = []) {
  const minutes = jours.reduce((t, d) => t + (parJour[d] || 0), 0), le = d => absences.filter(a => d >= a.date_from && d <= a.date_to);
  const presents = joursPresents(e, jours, minutes, registre), travailles = jours.filter(d => parJour[d] > 0).length;
  const nonPayes = Math.min(5, jours.filter(d => le(d).some(nonPayee)).length);
  const cp = Math.min(jours.filter(d => !(parJour[d] > 0) && le(d).some(a => a.type === 'conges')).length, Math.max(0, 5 - travailles));
  const minutesCp = e.contract === 'extra' ? 0 : Math.round(cp * (Number(e.weekly_hours) || 0) / 5 * 60);
  const fixe = e.contract === 'extra' ? 0 : (Number(e.salaire_brut) || 0) / SEM_PAR_MOIS * presents / jours.length * (1 - nonPayes / 5);
  const variable = brutVariableSemaine(e, minutes + minutesCp);
  return { minutes, minutesCp, presents, nonPayes, fixe, variable, brut: fixe + variable };
}
// Coût d'une semaine réparti par jour : selon ses heures ; sans heure cette semaine, sur les jours où l'équipe travaille
export function repartir(cout, jours, parJour, ouverts) {
  const total = jours.reduce((t, d) => t + (parJour[d] || 0), 0), base = ouverts.length ? ouverts : jours;
  return Object.fromEntries(jours.map(d => [d, total > 0 ? cout * (parJour[d] || 0) / total : base.includes(d) ? cout / base.length : 0]));
}

export const coutEmployeur = (brut, tauxCharges) => brut * (1 + (Number(tauxCharges) || 0) / 100);

export const euros = n => `${Math.round(n).toLocaleString('fr-FR')} €`;
