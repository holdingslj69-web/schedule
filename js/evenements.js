// Ce qui peut changer la fréquentation autour du restaurant : vacances scolaires, fêtes, grands événements. Calculs seuls (tests/evenements.mjs).
// Rien n'est demandé à un service extérieur : les dates sont écrites ici et relues à la main.
import { addDays } from './dates.js';
import { joursFeries, paques } from './compteurs.js';

// Vacances : service-public.gouv.fr, fiche F31952 (vérifiée le 2 septembre 2026). [zones, nom, premier jour, dernier jour]
export const VACANCES = [
  ['ABC', 'Toussaint', '2026-10-17', '2026-11-01'], ['ABC', 'Noël', '2026-12-19', '2027-01-03'],
  ['C', 'Hiver', '2027-02-06', '2027-02-21'], ['A', 'Hiver', '2027-02-13', '2027-02-28'], ['B', 'Hiver', '2027-02-20', '2027-03-07'],
  ['C', 'Printemps', '2027-04-03', '2027-04-18'], ['A', 'Printemps', '2027-04-10', '2027-04-25'], ['B', 'Printemps', '2027-04-17', '2027-05-02'],
  ['ABC', 'Été', '2027-07-03', '2027-09-01'], ['ABC', 'Toussaint', '2027-10-23', '2027-11-07'], ['ABC', 'Noël', '2027-12-18', '2028-01-02'],
  ['B', 'Hiver', '2028-02-05', '2028-02-20'], ['C', 'Hiver', '2028-02-12', '2028-02-27'], ['A', 'Hiver', '2028-02-19', '2028-03-05'],
  ['B', 'Printemps', '2028-04-08', '2028-04-23'], ['C', 'Printemps', '2028-04-15', '2028-05-01'], ['A', 'Printemps', '2028-04-22', '2028-05-08'],
  ['ABC', 'Été', '2028-07-04', '2028-08-31'],
];
const NOMS = { Toussaint: 'Vacances de la Toussaint', Noël: 'Vacances de Noël', Hiver: 'Vacances d\'hiver', Printemps: 'Vacances de printemps', Été: 'Vacances d\'été' };
export const CONNU_JUSQUAU = '2028-08-31';

// Lyon : agenda de l'office du tourisme (visiterlyon.com), puis calendriers des salles. Relevé le 24/12/2026, à relire chaque trimestre.
// [nom, début, fin, icône, lieu, fort (peut remplir le quartier : une hypothèse), note]
const LYON = [
  ['Marché de Noël', '2026-11-20', '2026-12-24', '🎄', 'Place Carnot'], ['Muse', '2027-01-16', '2027-01-17', '🎵', 'LDLC Arena'],
  ['Sirha', '2027-01-21', '2027-01-25', '🍽️', 'Eurexpo', 1], ['Global Industrie', '2027-03-15', '2027-03-18', '🏢', 'Eurexpo'], ['Foire de Lyon', '2027-03-27', '2027-04-05', '🎪', 'Eurexpo'],
  ['Quais du Polar', '2027-04-02', '2027-04-04', '📚', 'Presqu\'île', 1], ['Vianney', '2027-04-16', '2027-04-17', '🎵', 'LDLC Arena'], ['Tayc', '2027-04-23', '2027-04-23', '🎵', 'LDLC Arena'],
  ['Nuits sonores', '2027-05-05', '2027-05-09', '🎵', 'La Mulatière et toute la ville', 1], ['Finales européennes de rugby', '2027-05-21', '2027-05-22', '🏉', 'Groupama Stadium', 1],
  ['Nuits de Fourvière', '2027-06-01', '2027-07-31', '🎭', 'Théâtres romains'], ['Lyon Street Food Festival', '2027-06-10', '2027-06-13', '🍔', 'Les Grandes Locos', 1], ['Jenifer', '2027-06-11', '2027-06-11', '🎵', 'LDLC Arena'],
  ['Lyon BD Festival', '2027-06-12', '2027-06-12', '📚', 'Centre-ville', 0, 'commence ce jour'], ['Soprano', '2027-07-10', '2027-07-10', '🎵', 'Groupama Stadium'], ['Jean-Michel Jarre', '2027-07-15', '2027-07-16', '🎵', 'Fourvière'], ['Karol G', '2027-07-21', '2027-07-21', '🎵', 'Groupama Stadium'],
  ['Biennale de la Danse', '2027-09-03', '2027-09-30', '💃', 'Toute la ville', 0, 'dates à confirmer'], ['Run in Lyon', '2027-10-03', '2027-10-03', '🏃', 'Centre-ville', 1, 'rues fermées possibles'], ['Pollutec', '2027-10-12', '2027-10-15', '🏢', 'Eurexpo'],
  ['Equita Lyon', '2027-10-27', '2027-10-31', '🐎', 'Eurexpo'], ['Angèle', '2027-11-03', '2027-11-04', '🎵', 'LDLC Arena'], ['Laura Pausini', '2027-11-12', '2027-11-12', '🎵', 'LDLC Arena'], ['Solutrans', '2027-11-16', '2027-11-20', '🏢', 'Eurexpo'],
  ['Gaël Faye', '2027-11-27', '2027-11-27', '🎵', 'Halle Tony Garnier'], ['Fête des Lumières', '2027-12-05', '2027-12-08', '✨', 'Toute la ville', 1, 'dates à confirmer'],
];
export const LIEUX = { lyon: { nom: 'Lyon', zone: 'A', grands: LYON } };

const jour = d => new Date(`${d}T12:00Z`).getUTCDay();   // 0 = dimanche
const nieme = (an, mois, j, n) => { const p = `${an}-${String(mois).padStart(2, '0')}-01`; return addDays(p, (j - jour(p) + 7) % 7 + 7 * (n - 1)); };
export function fetes(an) {
  const p = paques(an), pent = addDays(p, 49); let meres = nieme(an, 5, 0, 5); if (meres.slice(5, 7) !== '05') meres = nieme(an, 5, 0, 4);
  if (meres === pent) meres = nieme(an, 6, 0, 1);
  const f = (nom, d, icone, fort) => ({ nom, debut: d, fin: d, icone, fort: !!fort });
  return [f('Épiphanie', `${an}-01-06`, '👑'), f('Chandeleur', `${an}-02-02`, '🥞'), f('Saint-Valentin', `${an}-02-14`, '❤️', 1), f('Mardi gras', addDays(p, -47), '🎭'), f('Fête des grands-mères', nieme(an, 3, 0, 1), '💐'),
    f('Saint-Patrick', `${an}-03-17`, '☘️', 1), f('Pâques', p, '🐣', 1), f('Pentecôte', pent, '🕊️'), f('Fête des mères', meres, '💐', 1), f('Fête des pères', nieme(an, 6, 0, 3), '👔', 1), f('Fête de la musique', `${an}-06-21`, '🎶', 1),
    { ...f('Journées du patrimoine', nieme(an, 9, 6, 3), '🏛️'), fin: addDays(nieme(an, 9, 6, 3), 1) }, f('Halloween', `${an}-10-31`, '🎃'), f('Beaujolais nouveau', nieme(an, 11, 4, 3), '🍷', 1), f('Réveillon de Noël', `${an}-12-24`, '🎄', 1), f('Saint-Sylvestre', `${an}-12-31`, '🥂', 1)];
}
// Pont : férié un mardi ou un jeudi
export const ponts = an => joursFeries(an).flatMap(x => (jour(x.d) === 4 ? [{ d: addDays(x.d, 1), nom: x.nom }] : jour(x.d) === 2 ? [{ d: addDays(x.d, -1), nom: x.nom }] : []));

// Tout ce qui touche un jour. lieu : clé de LIEUX, ou vide (fêtes et fériés seulement)
export function autour(d, lieu) {
  const L = LIEUX[lieu], an = Number(d.slice(0, 4)), dans = x => d >= x.debut && d <= x.fin;
  const V = L ? VACANCES.filter(([, , a, b]) => d >= a && d <= b) : [], ici = V.find(v => v[0].includes(L.zone)), ailleurs = V.filter(v => v !== ici).map(v => v[0]).join('').split('').sort();
  const grands = L ? L.grands.map(([nom, debut, fin, icone, ou, fort, note]) => ({ nom, debut, fin, icone, lieu: ou, fort: !!fort, note })) : [];
  const ferie = joursFeries(an).find(x => x.d === d), pont = ponts(an).find(x => x.d === d);
  return {
    vacances: ici ? { nom: NOMS[ici[1]], fin: ici[3] } : null, ailleurs,
    jour: [...(ferie ? [{ nom: ferie.nom, icone: '🇫🇷', ferie: true, debut: d, fin: d }] : []), ...(pont && !ferie ? [{ nom: `Pont possible (${pont.nom})`, icone: '🌉', debut: d, fin: d }] : []), ...fetes(an).filter(dans).filter(x => !ferie || x.nom !== ferie.nom), ...grands.filter(dans)],
  };
}
// Les prochains rendez-vous, un seul par événement
export function aVenir(auj, jours, lieu) {
  const M = new Map(), Z = LIEUX[lieu]?.zone;
  if (Z) for (const [z, nom, a, b] of VACANCES) if (z.includes(Z) && b >= auj && a <= addDays(auj, jours)) M.set('v' + a, { nom: autour(a > auj ? a : auj, lieu).vacances.nom, icone: '🏖️', debut: a, fin: b });
  for (let k = 0; k <= jours; k++) for (const x of autour(addDays(auj, k), lieu).jour) if (!M.has(x.nom + x.debut)) M.set(x.nom + x.debut, x);
  return [...M.values()].sort((a, b) => a.debut.localeCompare(b.debut));
}

// Poids des jours pour le GPS (supabase/v29.sql) : vacances de la zone, événements qui remplissent, fériés travaillés et ponts.
// Hypothèses de départ, prudentes : elles déplacent les ventes d'un jour à l'autre, jamais le total du mois.
export const EFFETS = { vacances: .92, fort: 1.15, ferie: .85, pont: .85 };
export function facteurs(debut, lieu, n = 366) {
  const F = {};
  for (let k = 0; k < n; k++) {
    const d = addDays(debut, k), a = autour(d, lieu); let f = 1;
    if (a.vacances) f *= EFFETS.vacances;
    if (a.jour.some(x => x.fort)) f *= EFFETS.fort; else if (a.jour.some(x => x.ferie)) f *= EFFETS.ferie; else if (a.jour.some(x => x.nom.startsWith('Pont possible'))) f *= EFFETS.pont;
    if (f !== 1) F[d] = Math.round(f * 100) / 100;
  }
  return F;
}
// Pourquoi ce jour est plus fort ou plus calme, en quelques mots
export function pourquoi(d, lieu) { const a = autour(d, lieu); return [...a.jour.filter(x => x.fort || x.ferie || x.nom.startsWith('Pont')).map(x => `${x.icone} ${x.nom}`), ...(a.vacances ? [`🏖️ ${a.vacances.nom}`] : [])].slice(0, 2).join(' · '); }
