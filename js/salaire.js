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
// Sur les heures supplémentaires, réduction de cotisations salariales de 11,31 % (art. L241-17 CSS) : ≈ 10,7 %.
// Indicatif : hors avantage en nature repas, part réelle de mutuelle et prévoyance, absences.
export const TAUX_SALARIAL = 0.22;
export const TAUX_SALARIAL_HS = 0.22 - 0.1131;
export function netEstime(d) {
  const r = l => l.coef > 1 ? TAUX_SALARIAL_HS : TAUX_SALARIAL;
  return r2(d.lignes.reduce((s, l) => s + l.montant * (1 - r(l)), 0));
}

export const euros = x => `${Number(x).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
export const heuresTxt = x => `${Number(x).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} h`;

// Tableau du détail (fiche salarié et contrat)
export function tableauSalaire(d, taux, esc = s => s, { net = false } = {}) {
  if (!d.lignes.length) return '';
  return `<table class="detail-salaire"><thead><tr><th>Élément</th><th>Heures / mois</th><th>Taux</th><th>Montant brut</th></tr></thead><tbody>
    ${d.lignes.map(l => `<tr><td>${esc(l.label)}</td><td>${heuresTxt(l.heures)}</td><td>${euros(taux * l.coef)}</td><td>${euros(l.montant)}</td></tr>`).join('')}
    <tr class="total"><td>Salaire mensuel brut</td><td>${heuresTxt(d.heuresMois)}</td><td></td><td>${euros(d.total)}</td></tr>
    ${net ? `<tr class="net"><td>Net estimé avant impôt <small>(environ)</small></td><td></td><td></td><td>≈ ${euros(netEstime(d))}</td></tr>` : ''}</tbody></table>
    ${net ? `<p class="muted small">Estimation : environ 22 % de cotisations salariales, 10,7 % seulement sur les heures supplémentaires (réduction de cotisations). Le net exact dépend de la mutuelle, de la prévoyance, des repas et des absences : seul le bulletin de paie fait foi. Le contrat, lui, n'indique que le brut.</p>` : ''}`;
}
