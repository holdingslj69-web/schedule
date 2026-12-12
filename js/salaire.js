// Salaire mensuel brut selon la base horaire du contrat (convention HCR, IDCC 1979).
// · Mensualisation (art. L3242-1) : heures par semaine × 52 / 12, arrondies au centième comme sur les bulletins
//   (35 h → 151,67 h ; 39 h → 169 h ; 42 h → 182 h ; 43 h → 186,33 h).
// · Heures supplémentaires HCR (avenant n° 2 du 5 février 2007) : +10 % de la 36e à la 39e heure,
//   +20 % de la 40e à la 43e, +50 % à partir de la 44e.
// · Contingent annuel HCR : 360 heures (établissement permanent) ; au-delà, contrepartie obligatoire en repos
//   de 50 % (20 salariés au plus) ou 100 % (plus de 20), art. L3121-30 et L3121-38.
// Ces heures supplémentaires « structurelles » doivent être prévues par écrit au contrat (convention de forfait
// hebdomadaire en heures, art. L3121-55 et L3121-57) avec le nombre d'heures et leur paiement.

export const BASES_HORAIRES = [35, 39, 42, 43];
export const CONTINGENT_HCR = 360;
export const SEMAINES_TRAVAILLEES = 47;   // 52 semaines − 5 semaines de congés payés (estimation, hors jours fériés)

const r2 = x => Math.round(x * 100) / 100;
const mensuel = h => r2(h * 52 / 12);
export const heuresMois = h => mensuel(Number(h) || 0);

// Détail du salaire mensuel brut à partir du taux horaire brut de base
export function detailSalaire(heures, taux) {
  const h = Number(heures) || 0, t = Number(taux) || 0;
  if (!h || !t) return { lignes: [], total: 0, heuresMois: heuresMois(h), hsSemaine: 0 };
  if (h <= 35) {
    const hm = heuresMois(h);
    return { lignes: [{ label: h < 35 ? 'Salaire de base (temps partiel)' : 'Salaire de base', heures: hm, coef: 1, montant: r2(hm * t) }], total: r2(hm * t), heuresMois: hm, hsSemaine: 0 };
  }
  const tranches = [
    { label: 'Salaire de base (35 h par semaine)', sem: 35, coef: 1 },
    { label: 'Heures sup. de la 36e à la 39e heure, majorées de 10 %', sem: Math.min(h, 39) - 35, coef: 1.1 },
    { label: 'Heures sup. de la 40e à la 43e heure, majorées de 20 %', sem: Math.max(0, Math.min(h, 43) - 39), coef: 1.2 },
    { label: 'Heures sup. à partir de la 44e heure, majorées de 50 %', sem: Math.max(0, h - 43), coef: 1.5 },
  ].filter(x => x.sem > 0);
  const lignes = tranches.map(x => { const hm = mensuel(x.sem); return { label: x.label, heuresSemaine: x.sem, heures: hm, coef: x.coef, montant: r2(hm * t * x.coef) }; });
  return { lignes, total: r2(lignes.reduce((s, l) => s + l.montant, 0)), heuresMois: r2(lignes.reduce((s, l) => s + l.heures, 0)), hsSemaine: h - 35 };
}

// Taux horaire de base qui donne ce salaire mensuel (arrondi au centime)
export function tauxDepuisBrut(heures, brut) {
  const d = detailSalaire(heures, 1);
  return d.total ? r2((Number(brut) || 0) / d.total) : 0;
}

// Heures supplémentaires sur l'année et dépassement du contingent
export function contingent(heures, effectif = 20) {
  const hs = Math.max(0, (Number(heures) || 0) - 35) * SEMAINES_TRAVAILLEES;
  const depasse = Math.max(0, hs - CONTINGENT_HCR);
  return { annuel: hs, depasse, cor: r2(depasse * (effectif > 20 ? 1 : 0.5)) };
}

// Estimation du net avant impôt (salarié non cadre, 2026) : cotisations salariales d'environ 22 % du brut
// (vieillesse 7,30 %, retraite complémentaire 4,01 %, CSG-CRDS 9,58 %, mutuelle et prévoyance ≈ 1 %).
// Quand la mutuelle est renseignée : 21,5 % (prévoyance comprise) + part salariale réelle de la mutuelle
// + CSG-CRDS (9,7 %) sur la part payée par l'employeur.
// Sur les heures supplémentaires et complémentaires, réduction de cotisations salariales de 11,31 % (art. L241-17 CSS).
// Avantage en nature repas : ajouté au brut (cotisations), puis retiré du net (le repas a été fourni).
// Indicatif : la paie réelle (maintien de salaire en maladie, primes, plafonds) peut différer.
export const TAUX_SALARIAL = 0.22;
export const TAUX_SALARIAL_HORS_MUTUELLE = 0.215;
export const REDUCTION_HS = 0.1131;
export const TAUX_CSG_CRDS = 0.097;
export const TAUX_SALARIAL_HS = TAUX_SALARIAL - REDUCTION_HS;

// Paie d'un mois : brut, cotisations salariales estimées, net avant impôt
// fixe : salaire mensuel du contrat ; hsFixe : sa part d'heures sup structurelles ; hsVariable : heures sup / compl. majorées du mois ;
// variable : autre paie à l'heure (extras) ; an : avantage repas ; retenue : absences non payées ; mut : cotisationMutuelle()
export function paieMois({ fixe = 0, hsFixe = 0, hsVariable = 0, variable = 0, an = 0, retenue = 0, mut = null }) {
  const brut = r2(Math.max(0, fixe - retenue) + hsVariable + variable + an + (mut?.versement || 0));
  const partHS = Math.min(brut, hsFixe + hsVariable);
  const taux = mut?.renseignee ? TAUX_SALARIAL_HORS_MUTUELLE : TAUX_SALARIAL;
  const cot = r2((brut - partHS - (mut?.versement || 0)) * taux + partHS * (taux - REDUCTION_HS)
    + (mut?.renseignee ? mut.salarie + (mut.employeur + (mut.versement || 0)) * TAUX_CSG_CRDS : 0));
  return { brut, cotisations: cot, net: r2(brut - cot - an) };
}
// Net du salaire mensuel du contrat (fiche salarié)
export function netEstime(d, mut = null) {
  const hsFixe = d.lignes.filter(l => l.coef > 1).reduce((s, l) => s + l.montant, 0);
  return paieMois({ fixe: d.total, hsFixe, mut }).net;
}

// ---------------------------------------------------------------- Mutuelle d'entreprise
export const STATUTS_MUTUELLE = { a_definir: 'À définir', isole: 'Affilié (seul)', famille: 'Affilié (famille)', dispense: 'Dispensé', versement_sante: 'Versement santé (contrat court)' };
export const MOTIFS_DISPENSE = {
  cdd_court: 'CDD ou mission de moins de 3 mois, déjà couvert par une mutuelle responsable',
  cdd_long_individuel: 'CDD d\'au moins 12 mois, couvert par une mutuelle individuelle',
  temps_partiel_10: 'Temps partiel ou apprenti : sa part dépasserait 10 % de son salaire brut',
  c2s: 'Bénéficiaire de la Complémentaire santé solidaire (C2S)',
  contrat_individuel: 'Déjà couvert par une mutuelle individuelle à l\'embauche (jusqu\'à son échéance)',
  ayant_droit: 'Couvert par la mutuelle obligatoire de son conjoint ou d\'un parent',
  autre_employeur: 'Couvert par la mutuelle obligatoire d\'un autre employeur',
  presence_avant_mise_en_place: 'Déjà salarié quand la mutuelle a été mise en place par décision de l\'employeur',
};
// Justificatif à redemander chaque année (couverture par ailleurs)
export const JUSTIF_ANNUEL = ['ayant_droit', 'autre_employeur', 'cdd_long_individuel', 'c2s'];
export const mutuelleRenseignee = m => !!(m && Number(m.cotisation_isole) > 0);

// Cotisation mensuelle d'un salarié : totale, part salariale, part employeur (et versement santé pour un contrat court)
export function cotisationMutuelle(m, ms) {
  const vide = { total: 0, salarie: 0, employeur: 0, versement: 0, renseignee: mutuelleRenseignee(m), statut: ms?.statut || 'a_definir' };
  if (!mutuelleRenseignee(m)) return vide;
  const montant = x => m.mode === 'pmss' ? r2(Number(x) / 100 * Number(m.pmss)) : r2(Number(x));
  const isole = montant(m.cotisation_isole), part = Number(m.part_employeur) / 100;
  if (ms?.statut === 'versement_sante') return { ...vide, versement: r2(isole * part * 1.25) };   // D911-8 : 125 % pour un CDD
  if (!['isole', 'famille'].includes(ms?.statut)) return vide;
  const total = ms.statut === 'famille' ? Math.max(isole, montant(m.cotisation_famille)) : isole;
  const employeur = r2(isole * part + (ms.statut === 'famille' && m.employeur_famille ? (total - isole) * part : 0));
  return { ...vide, total, employeur, salarie: r2(total - employeur) };
}

export const euros = x => `${Number(x).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
export const heuresTxt = x => `${Number(x).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} h`;

// Tableau du détail (fiche salarié et contrat)
export function tableauSalaire(d, taux, esc = s => s, { net = false, mut = null } = {}) {
  if (!d.lignes.length) return '';
  return `<table class="detail-salaire"><thead><tr><th>Élément</th><th>Heures / mois</th><th>Taux</th><th>Montant brut</th></tr></thead><tbody>
    ${d.lignes.map(l => `<tr><td>${esc(l.label)}</td><td>${heuresTxt(l.heures)}</td><td>${euros(taux * l.coef)}</td><td>${euros(l.montant)}</td></tr>`).join('')}
    <tr class="total"><td>Salaire mensuel brut</td><td>${heuresTxt(d.heuresMois)}</td><td></td><td>${euros(d.total)}</td></tr>
    ${net ? `<tr class="net"><td>Net estimé avant impôt <small>(environ)</small></td><td></td><td></td><td>≈ ${euros(netEstime(d, mut))}</td></tr>` : ''}</tbody></table>
    ${net ? `<p class="muted small">Estimation : environ ${mut?.renseignee ? `21,5 % de cotisations salariales et ${euros(mut.salarie)} de mutuelle` : '22 % de cotisations salariales'}, moins sur les heures supplémentaires (réduction de cotisations). Le net exact dépend aussi de la prévoyance, des repas et des absences du mois : seul le bulletin de paie fait foi. Le contrat, lui, n'indique que le brut.</p>` : ''}`;
}
