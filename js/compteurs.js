// Compteurs légaux par salarié : heures sup et contingent, repas, jours fériés, heures de nuit, absences.
import { addDays, mondayOf, fromISO, toISO, shiftSpan, shiftMinutes, tMin } from './dates.js';
import { CONFIG } from './config.js';
import { semaineSalarie } from './cout.js';

// Jour ouvrable : du lundi au samedi, hors 1er mai (comme le compteur de congés payés)
export const ouvrable = d => fromISO(d).getDay() !== 0 && d.slice(5) !== '05-01';
// Un repas fourni en HCR = 1 minimum garanti (décret n° 2026-1082 du 25 novembre 2026 : 4,39 € depuis le 1er décembre 2026). À compléter à chaque hausse.
const MINIMUM_GARANTI = [['2026-12-01', 4.39], ['2026-06-01', 4.35], ['2026-01-01', 4.25], ['0000', 4.22]];
// Valeur saisie dans les Réglages, sauf si c'est une ancienne valeur légale : on prend alors celle du mois
export function valeurRepas(reglage, jour) {
  const x = Number(reglage), legal = MINIMUM_GARANTI.find(([d]) => jour >= d)[1];
  return !x || MINIMUM_GARANTI.some(([, v]) => v === x) ? legal : x;
}

export const CONTINGENT_HCR = 360 * 60; // heures sup par an et par salarié (établissement permanent)

// ---------------------------------------------------------------- Jours fériés (France métropolitaine)
export function paques(an) {
  const a = an % 19, b = Math.floor(an / 100), c = an % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mois = Math.floor((h + l - 7 * m + 114) / 31), jour = ((h + l - 7 * m + 114) % 31) + 1;
  return toISO(new Date(an, mois - 1, jour));
}

export function joursFeries(an) {
  const p = paques(an);
  return [
    { d: `${an}-01-01`, nom: 'Jour de l\'an' }, { d: addDays(p, 1), nom: 'Lundi de Pâques' },
    { d: `${an}-05-01`, nom: '1er mai' }, { d: `${an}-05-08`, nom: '8 mai' },
    { d: addDays(p, 39), nom: 'Ascension' }, { d: addDays(p, 50), nom: 'Lundi de Pentecôte' },
    { d: `${an}-07-14`, nom: '14 juillet' }, { d: `${an}-08-15`, nom: 'Assomption' },
    { d: `${an}-11-01`, nom: 'Toussaint' }, { d: `${an}-11-11`, nom: '11 novembre' }, { d: `${an}-12-25`, nom: 'Noël' },
  ].sort((a, b) => a.d.localeCompare(b.d));
}

// ---------------------------------------------------------------- Intervalles travaillés d'une journée
// Pointages réels quand il y en a pour le jour, sinon les créneaux prévus (jours passés uniquement)
// Jour d'absence accordée sans pointage : zéro heure, même si un créneau est resté au planning
const absent = (empId, day, absences) => absences.some(a => (!a.employee_id || a.employee_id === empId) && a.type !== 'soiree' && day >= a.date_from && day <= a.date_to);
// Minutes « d'horloge » d'un pointage depuis minuit : exact aussi les jours de changement d'heure
const horloge = (iso, day) => { const t = new Date(iso), m = fromISO(day); return m.getTime() / 60000 + Math.round((t - m) / 60000) - (t.getTimezoneOffset() - m.getTimezoneOffset()); };
// Heures d'un jour pour la paie : pointées s'il y en a, sinon prévues (jours à venir compris), zéro si absent
export function minutesJour(empId, day, shifts, pointages, absences = []) {
  const p = pointages.filter(x => x.employee_id === empId && x.day === day && x.end_at);
  if (p.length) return p.reduce((t, x) => t + Math.max(0, (new Date(x.end_at) - new Date(x.start_at)) / 60000 - (x.pause || 0)), 0);
  return absent(empId, day, absences) ? 0 : shifts.filter(s => s.employee_id === empId && s.day === day).reduce((t, s) => t + shiftMinutes(s), 0);
}

export function intervallesJour(empId, day, shifts, pointages, jusquA, absences = []) {
  if (day > jusquA) return [];
  const pts = pointages.filter(p => p.employee_id === empId && p.day === day && p.end_at);
  if (pts.length) return pts.map(p => ({ start: horloge(p.start_at, day), end: horloge(p.end_at, day), pause: p.pause || 0 }));
  if (absent(empId, day, absences)) return [];
  return shifts.filter(s => s.employee_id === empId && s.day === day).map(s => ({ ...shiftSpan(s), pause: Number(s.pause) || 0 }));
}

// ---------------------------------------------------------------- Retards
// Chaque arrivée pointée est rattachée au créneau prévu le plus proche du jour (2 créneaux en cas de coupure),
// seule la première arrivée d'un créneau compte. Retard = arrivée plus de `seuil` minutes après le début prévu.
export function retardsJour(empId, day, shifts, pointages, seuil = 15) {
  const prevus = shifts.filter(s => s.employee_id === empId && s.day === day).map(s => shiftSpan(s).start);
  if (!prevus.length) return [];
  const premiers = new Map();
  for (const p of pointages.filter(p => p.employee_id === empId && p.day === day)) {
    const arrivee = Math.round(horloge(p.start_at, day));
    let k = 0;
    prevus.forEach((d, i) => { if (Math.abs(arrivee - d) < Math.abs(arrivee - prevus[k])) k = i; });
    if (!premiers.has(k) || arrivee < premiers.get(k).arrivee) premiers.set(k, { arrivee, pointage: p });
  }
  return [...premiers].map(([k, { arrivee, pointage }]) => ({ day, pointage, minutes: arrivee - prevus[k] }))
    .filter(r => r.minutes > seuil);
}

const debutJour = iso => fromISO(iso).getTime() / 60000;
const chevauche = (iv, a, b) => Math.max(0, Math.min(iv.end, b) - Math.max(iv.start, a));

// ---------------------------------------------------------------- Calcul complet pour une période
export function compteurs(e, { from, to, shifts, pointages, absences, valeurRepas = 4.39, aujourdhui, seuilRetard = 15 }) {
  const jusquA = aujourdhui < to ? aujourdhui : to;
  const res = { minutes: 0, hs: 0, hs10: 0, hs20: 0, hs50: 0, compl: 0, nuit: 0, repasMidi: 0, repasSoir: 0, feries: [], absences: {}, retards: [], minutesRetard: 0 };

  // Semaines entières (rattachées à la période par leur jeudi)
  const contrat = Math.round((Number(e.weekly_hours) || 0) * 60);
  for (let w = mondayOf(from); w <= to; w = addDays(w, 7)) {
    const jeudi = addDays(w, 3);
    if (jeudi < from || jeudi > to) continue;
    let sem = 0; const jours = [], parJour = {};
    for (let i = 0; i < 7; i++) {
      const d = addDays(w, i); jours.push(d);
      parJour[d] = d > jusquA ? 0 : minutesJour(e.id, d, shifts, pointages, absences);
      sem += parJour[d];
    }
    res.minutes += sem;
    sem += semaineSalarie(e, jours, parJour, absences).minutesCp;   // les congés payés comptent pour déclencher les heures sup
    if (e.contract === 'extra' || !contrat) continue;
    if (contrat >= 35 * 60) {
      const h10 = Math.min(Math.max(sem - 35 * 60, 0), 240), h20 = Math.min(Math.max(sem - 39 * 60, 0), 240), h50 = Math.max(sem - 43 * 60, 0);
      res.hs10 += h10; res.hs20 += h20; res.hs50 += h50; res.hs += h10 + h20 + h50;
    } else res.compl += Math.max(sem - contrat, 0);
  }

  // Jour par jour : repas, nuit, fériés
  const feries = new Map();
  for (let an = Number(from.slice(0, 4)); an <= Number(to.slice(0, 4)); an++) joursFeries(an).forEach(f => feries.set(f.d, f.nom));
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const ivs = intervallesJour(e.id, d, shifts, pointages, jusquA, absences);
    const j0 = debutJour(d);
    // Repas pris sur place : salarié présent pendant le repas du personnel (déjeuner 11h–11h30, dîner 18h–18h30)
    const [midi, soir] = CONFIG.pausesStaff.map(p => [tMin(p.start), tMin(p.end)]);
    if (midi && ivs.some(iv => chevauche(iv, j0 + midi[0], j0 + midi[1]) >= (midi[1] - midi[0]))) res.repasMidi++;
    if (soir && ivs.some(iv => chevauche(iv, j0 + soir[0], j0 + soir[1]) >= (soir[1] - soir[0]))) res.repasSoir++;
    // Heures entre 22 h et 7 h
    res.nuit += ivs.reduce((t, iv) => t + chevauche(iv, j0 - 2 * 60, j0 + 7 * 60) + chevauche(iv, j0 + 22 * 60, j0 + 31 * 60), 0);
    if (d <= jusquA) res.retards.push(...retardsJour(e.id, d, shifts, pointages, seuilRetard));
    if (feries.has(d) && d <= jusquA) {
      const abs = absences.find(a => d >= a.date_from && d <= a.date_to);
      res.feries.push({ d, nom: feries.get(d), travaille: ivs.length > 0, absence: abs?.type || null });
    }
  }
  res.nbRetards = res.retards.length;
  res.minutesRetard = res.retards.reduce((t, r) => t + r.minutes, 0);
  const repas = res.repasMidi + res.repasSoir;
  res.repas = repas;
  res.valeurRepas = repas * valeurRepas * (e.contract === 'apprenti' ? 0.75 : 1);

  // Jours d'absence par type sur la période
  for (const a of absences) {
    for (let d = a.date_from > from ? a.date_from : from; d <= a.date_to && d <= to; d = addDays(d, 1)) {
      if (a.type !== 'conges' || ouvrable(d)) res.absences[a.type] = (res.absences[a.type] || 0) + 1;
    }
  }
  res.injustifiees = absences.filter(a => a.justifiee === false || a.type === 'injustifiee')
    .reduce((n, a) => n + Math.max(0, Math.round((fromISO(a.date_to < to ? a.date_to : to) - fromISO(a.date_from > from ? a.date_from : from)) / 86400000) + 1), 0);
  return res;
}

export function ancienneteMois(e, aujourdhui) {
  if (!e.date_entree) return null;
  const a = fromISO(e.date_entree), b = fromISO(aujourdhui);
  return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()) - (b.getDate() < a.getDate() ? 1 : 0);
}

export { shiftMinutes };
