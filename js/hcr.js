// Classification de la convention collective HCR (IDCC 1979).
// Grille : avenant n° 30 du 31 mai 2022 (5 niveaux × 3 échelons, fourchettes par emploi repère, annexe 2).
// Minima horaires bruts : avenant n° 36 du 4 juin 2026, étendu, applicable au 1er novembre 2026.
// À mettre à jour à chaque nouvel avenant « salaires ».

export const MINIMA_DATE = '1er novembre 2026';
// Date de la dernière vérification des règles (loi, convention HCR, minima, SMIC, avantage repas) : mise à jour chaque mois
export const REGLES_VERIFIEES = '2027-01-01';
// SMIC horaire brut (décret n° 2026-1082 du 25 novembre 2026, depuis le 1er décembre 2026 ; pas de hausse au 1er janvier 2027).
// Le niveau I de la grille (12,31 à 12,47 €) est sous le SMIC : le minimum à payer est alors le SMIC.
export const SMIC_HORAIRE = 12.51;
export const SMIC_DATE = '1er décembre 2026';
const TAUX = {
  'I-1': 12.31, 'I-2': 12.37, 'I-3': 12.47, 'II-1': 12.58, 'II-2': 12.80, 'II-3': 13.43,
  'III-1': 13.59, 'III-2': 13.81, 'III-3': 14.28, 'IV-1': 14.69, 'IV-2': 15.07, 'IV-3': 15.71,
  'V-1': 18.80, 'V-2': 22.22, 'V-3': 28.68,
};
export const POSITIONS = Object.keys(TAUX);
export const libelleQualif = p => { const [n, e] = p.split('-'); return `Niveau ${n} échelon ${e}`; };
export const positionDe = texte => {
  const m = /niveau\s+(I{1,3}|IV|V)\s*(?:,|-)?\s*(?:échelon|ech\.?|éch\.?)?\s*([123])/i.exec(texte || '');
  return m ? `${m[1].toUpperCase()}-${m[2]}` : null;
};
export const tauxMinimum = p => TAUX[p] == null ? null : Math.max(TAUX[p], SMIC_HORAIRE);
export const sousSmic = p => TAUX[p] != null && TAUX[p] < SMIC_HORAIRE;

// Ce que recouvre chaque niveau (critères de l'avenant n° 30, résumés)
export const NIVEAUX_HCR = {
  I: { cat: 'Employé', def: 'Travaux de simple exécution, sous contrôle permanent, avec des consignes précises. Pas de qualification exigée.' },
  II: { cat: 'Employé', def: 'Tâches variées demandant un savoir-faire, sous contrôle régulier. Peut montrer les gestes à un collègue, sans encadrer.' },
  III: { cat: 'Employé qualifié', def: 'Bonne maîtrise du métier, prend des initiatives dans un cadre limité. Peut coordonner une petite équipe sous contrôle.' },
  IV: { cat: 'Agent de maîtrise', def: 'Maîtrise plusieurs techniques, organise et fait tourner un service (cuisine, salle, bar).' },
  V: { cat: 'Cadre', def: 'Dirige : pouvoir de décision, gestion, encadrement, recrutement et évaluation du personnel.' },
};
export const ECHELONS = 'L\'échelon reflète l\'expérience et la maîtrise dans le poste : 1 = débutant, 2 = confirmé, 3 = expérimenté.';
export const DIPLOMES = 'Diplôme minimum : un CAP (niveau 3) donne au moins le niveau II échelon 1, un bac pro ou BP (niveau 4) au moins le niveau II échelon 3, un BTS (niveau 5) au moins le niveau III échelon 2.';

// Fourchettes des emplois repères « café, bar, brasserie, restaurant » (annexe 2 de l'avenant n° 30).
// L'ordre compte : les intitulés les plus précis d'abord.
const REPERES = [
  { mots: ['demi-chef de partie', 'demi chef de partie'], nom: 'Demi-chef de partie', min: 'II-1', max: 'II-3' },
  { mots: ['chef de partie'], nom: 'Chef de partie', min: 'II-3', max: 'V-1' },
  { mots: ['chef de cuisine', 'chef cuisinier'], nom: 'Chef de cuisine', min: 'IV-2', max: 'V-3' },
  { mots: ['commis de cuisine', 'aide de cuisine', 'commis cuisine'], nom: 'Commis de cuisine', min: 'I-1', max: 'II-3' },
  { mots: ['plongeur', 'plongeuse'], nom: 'Plongeur', min: 'I-1', max: 'II-1' },
  { mots: ['cuisinier', 'cuisiniere'], nom: 'Cuisinier', min: 'II-1', max: 'IV-2' },
  { mots: ['assistant maitre d\'hotel', 'assistant maitre dhotel'], nom: 'Assistant maître d\'hôtel', min: 'III-2', max: 'IV-2' },
  { mots: ['maitre d\'hotel', 'maitre dhotel'], nom: 'Maître d\'hôtel', min: 'IV-1', max: 'V-1' },
  { mots: ['responsable de salle', 'chef de salle'], nom: 'Responsable de salle', min: 'IV-1', max: 'V-1' },
  { mots: ['demi-chef de rang', 'demi chef de rang'], nom: 'Demi-chef de rang', min: 'II-1', max: 'II-3' },
  { mots: ['chef de rang'], nom: 'Chef de rang', min: 'II-3', max: 'IV-1' },
  { mots: ['commis de salle', 'runner', 'commis de rang'], nom: 'Commis de salle', min: 'I-1', max: 'II-3' },
  { mots: ['barman', 'barmaid', 'barista'], nom: 'Barman', min: 'II-3', max: 'III-3' },
  { mots: ['serveur', 'serveuse', 'hote de table', 'hotesse de table'], nom: 'Serveur / hôte de table', min: 'I-1', max: 'III-3' },
  { mots: ['directeur', 'directrice'], nom: 'Directeur de restaurant', min: 'V-1', max: 'V-3' },
];
const norm = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’`]/g, '\'');
export function repereDe(emploi) {
  const e = norm(emploi);
  return e ? REPERES.find(r => r.mots.some(m => e.includes(m))) || null : null;
}
export const dansFourchette = (rep, p) => rep && p ? POSITIONS.indexOf(p) >= POSITIONS.indexOf(rep.min) && POSITIONS.indexOf(p) <= POSITIONS.indexOf(rep.max) : true;
export const euroH = x => `${x.toFixed(2).replace('.', ',')} €/h`;

export const EMPLOIS_REPERES = REPERES.map(r => r.nom);
