// Contrôles légaux (Code du travail + convention collective HCR, IDCC 1979).
// Ce sont des alertes d'aide à la décision, pas un avis juridique.
import { addDays, shiftSpan, shiftMinutes, fmtH, fmtDayLong, fromISO, weekDays } from './dates.js';

export const REGLES = {
  maxJourCuisine: 11 * 60,      // HCR : cuisiniers 11 h / jour
  maxJourAutres: 11 * 60 + 30,  // HCR : autres personnels 11 h 30 / jour
  maxSemaine: 48 * 60,          // maximum absolu 48 h
  moyenne12: 46 * 60,           // 46 h en moyenne sur 12 semaines
  reposQuotidien: 11 * 60,      // 11 h consécutives entre deux journées
  reposHebdo: 35 * 60,          // 24 h + 11 h
  pauseApres: 6 * 60,           // 20 min dès 6 h de travail
  pauseMin: 20,
  mineur: { maxJour: 8 * 60, maxSemaine: 35 * 60, repos: 12 * 60, pauseApres: 4 * 60 + 30, pauseMin: 30 },
};

const DAY = 24 * 60;
export const LIBELLE_ABS = {
  conges: 'congé payé', sans_solde: 'congé sans solde', repos: 'jour off', soiree: 'soirée off', recuperation: 'récupération',
  indispo: 'indisponibilité', maladie: 'arrêt maladie', at: 'accident du travail', maternite: 'congé maternité',
  paternite: 'congé paternité', naissance: 'congé de naissance', naissance_supp: 'congé supplémentaire de naissance',
  parental: 'congé parental', familial: 'événement familial', enfant_malade: 'absence enfant malade', formation: 'formation',
  injustifiee: 'absence injustifiée', autre: 'absence',
};

function dayStartAbs(iso) {
  return Math.round(fromISO(iso).getTime() / 60000);
}

// shiftsEmp : tous les créneaux chargés de ce salarié (plusieurs semaines possibles)
export function controlerSemaine(emp, shiftsEmp, monday, absences = []) {
  const issues = [];
  const mineur = !!emp.is_minor;
  const jours = weekDays(monday);
  const fin = addDays(monday, 6);
  const semaine = shiftsEmp.filter(s => s.day >= monday && s.day <= fin)
    .sort((a, b) => shiftSpan(a).start - shiftSpan(b).start);
  const add = (level, msg, day) => issues.push({ level, msg, day });

  // --- Par jour
  const parJour = {};
  for (const s of semaine) parJour[s.day] = (parJour[s.day] || 0) + shiftMinutes(s);
  const maxJour = mineur ? REGLES.mineur.maxJour : (emp.role === 'cuisine' ? REGLES.maxJourCuisine : REGLES.maxJourAutres);
  for (const [day, min] of Object.entries(parJour)) {
    if (min > maxJour) add('error', `${fmtDayLong(day)} : ${fmtH(min)} de travail, maximum ${fmtH(maxJour)} par jour${mineur ? ' pour un mineur' : ''}.`, day);
  }

  // --- Amplitude (coupures) : 13 h maximum entre le début et la fin de la journée (11 h de repos obligatoires)
  for (const day of Object.keys(parJour)) {
    const duJour = semaine.filter(s => s.day === day).map(shiftSpan);
    const amp = Math.max(...duJour.map(x => x.end)) - Math.min(...duJour.map(x => x.start));
    const ampMax = mineur ? 12 * 60 : 13 * 60;
    if (duJour.length > 1 && amp > ampMax) add('error', `${fmtDayLong(day)} : amplitude de ${fmtH(amp)} entre le début et la fin de la journée (maximum ${fmtH(ampMax)}).`, day);
  }

  // --- Absences validées
  const aujourdhui = new Date().toISOString().slice(0, 10);
  for (const a of absences) {
    if (a.type === 'injustifiee') continue;
    for (const s of semaine) {
      if (s.day < a.date_from || s.day > a.date_to || s.day < aujourdhui) continue;
      if (a.type === 'soiree') {
        const { end } = shiftSpan(s);
        if (end > dayStartAbs(s.day) + 18 * 60) add('error', `${fmtDayLong(s.day)} : soirée off accordée, le créneau finit après 18 h.`, s.day);
      } else {
        add('error', `${fmtDayLong(s.day)} : ${LIBELLE_ABS[a.type] || 'absence'} accordé(e), aucun créneau ne devrait être prévu.`, s.day);
      }
    }
  }

  // --- Pauses
  const pauseApres = mineur ? REGLES.mineur.pauseApres : REGLES.pauseApres;
  const pauseMin = mineur ? REGLES.mineur.pauseMin : REGLES.pauseMin;
  for (const s of semaine) {
    const { start, end } = shiftSpan(s);
    if (end - start > pauseApres && (Number(s.pause) || 0) < pauseMin) {
      add('warn', `${fmtDayLong(s.day)} : créneau de plus de ${fmtH(pauseApres)}, prévoir une pause d'au moins ${pauseMin} min.`, s.day);
    }
  }

  // --- Travail de nuit des mineurs (22 h – 6 h)
  if (mineur) {
    for (const s of semaine) {
      const { start, end } = shiftSpan(s);
      const d0 = dayStartAbs(s.day);
      const nuits = [[d0 - 2 * 60, d0 + 6 * 60], [d0 + 22 * 60, d0 + DAY + 6 * 60]];
      if (nuits.some(([a, b]) => start < b && end > a)) {
        add('error', `${fmtDayLong(s.day)} : un mineur ne peut pas travailler entre 22 h et 6 h.`, s.day);
      }
    }
  }

  // --- Repos quotidien (entre deux journées) : on regarde aussi la veille du lundi
  const tous = shiftsEmp.slice().sort((a, b) => shiftSpan(a).start - shiftSpan(b).start);
  const reposMin = mineur ? REGLES.mineur.repos : REGLES.reposQuotidien;
  for (let i = 1; i < tous.length; i++) {
    const prev = tous[i - 1], cur = tous[i];
    if (cur.day < monday || cur.day > fin) continue;
    if (prev.day === cur.day) continue; // coupure dans la même journée
    const gap = shiftSpan(cur).start - shiftSpan(prev).end;
    if (gap < 0) add('error', `${fmtDayLong(cur.day)} : ce créneau chevauche le précédent.`, cur.day);
    else if (gap < reposMin) add('error', `${fmtDayLong(cur.day)} : seulement ${fmtH(gap)} de repos depuis le créneau précédent (minimum ${fmtH(reposMin)}).`, cur.day);
  }
  for (const d of jours) {
    const duJour = semaine.filter(s => s.day === d);
    for (let i = 1; i < duJour.length; i++) {
      if (shiftSpan(duJour[i]).start < shiftSpan(duJour[i - 1]).end) add('error', `${fmtDayLong(d)} : deux créneaux se chevauchent.`, d);
    }
  }

  // --- Total semaine
  const total = semaine.reduce((t, s) => t + shiftMinutes(s), 0);
  const maxSem = mineur ? REGLES.mineur.maxSemaine : REGLES.maxSemaine;
  if (total > maxSem) add('error', `${fmtH(total)} sur la semaine, maximum ${fmtH(maxSem)}${mineur ? ' pour un mineur' : ''}.`);

  // --- Repos hebdomadaire
  if (semaine.length) {
    const joursTravailles = new Set(semaine.map(s => s.day)).size;
    const off = 7 - joursTravailles;
    if (off < 1) add('error', `Aucun jour de repos dans la semaine (6 jours travaillés au maximum).`);
    else if (off < 2) add('warn', `Un seul jour de repos : la convention HCR prévoit 2 jours par semaine (1,5 jour garanti, la demi-journée restante peut être reportée, 2 jours par mois au plus).`);
    if (mineur) {
      const libres = jours.map(d => !semaine.some(s => s.day === d));
      const consecutifs = libres.some((l, i) => l && libres[i + 1]);
      if (!consecutifs) add('warn', `Un mineur doit avoir 2 jours de repos consécutifs.`);
    }
    // Plus longue plage de repos touchant la semaine
    const wStart = dayStartAbs(monday), wEnd = wStart + 7 * DAY;
    const avant = tous.filter(s => shiftSpan(s).end <= wStart).pop();
    const apres = tous.find(s => shiftSpan(s).start >= wEnd);
    const points = [avant ? shiftSpan(avant).end : wStart - DAY];
    const bornes = semaine.map(shiftSpan);
    let plusLong = 0, cursor = points[0];
    for (const b of bornes) { plusLong = Math.max(plusLong, b.start - cursor); cursor = Math.max(cursor, b.end); }
    plusLong = Math.max(plusLong, (apres ? shiftSpan(apres).start : wEnd + DAY) - cursor);
    if (plusLong < REGLES.reposHebdo) add('error', `Pas de repos de 35 h d'affilée (24 h + 11 h) sur la semaine : le plus long est de ${fmtH(plusLong)}.`);
  }

  // --- Moyenne sur 12 semaines
  if (!mineur) {
    const debut12 = addDays(monday, -77);
    const totaux = {};
    for (const s of shiftsEmp) {
      if (s.day < debut12 || s.day > fin) continue;
      const lundi = addDays(s.day, -((fromISO(s.day).getDay() + 6) % 7));
      totaux[lundi] = (totaux[lundi] || 0) + shiftMinutes(s);
    }
    const semaines = Object.values(totaux);
    if (semaines.length >= 4) {
      const moy = semaines.reduce((a, b) => a + b, 0) / semaines.length;
      if (moy > REGLES.moyenne12) add('warn', `Moyenne de ${fmtH(moy)} par semaine sur les ${semaines.length} dernières semaines planifiées (maximum 46 h sur 12 semaines).`);
    }
  }

  // --- Heures sup / complémentaires
  const contrat = Math.round((Number(emp.weekly_hours) || 0) * 60);
  const hs = { contrat, total, ecart: total - contrat, sup10: 0, sup20: 0, sup50: 0, complementaires: 0 };
  if (emp.contract !== 'extra' && contrat > 0 && semaine.length) {
    if (contrat >= 35 * 60) {
      // HCR : 36e à 39e heure +10 %, 40e à 43e +20 %, à partir de la 44e +50 %
      hs.sup10 = clamp(total - 35 * 60, 0, 4 * 60);
      hs.sup20 = clamp(total - 39 * 60, 0, 4 * 60);
      hs.sup50 = Math.max(0, total - 43 * 60);
    } else {
      hs.complementaires = Math.max(0, total - contrat);
      if (total >= 35 * 60) add('error', `Temps partiel : les heures complémentaires ne peuvent pas porter la durée à 35 h ou plus.`);
      else if (hs.complementaires > contrat / 10) add('warn', `${fmtH(hs.complementaires)} d'heures complémentaires, au-delà de 10 % du contrat : vérifier ce que permet l'avenant au contrat.`);
    }
    if (total < contrat - 30) add('info', `${fmtH(contrat - total)} de moins que le contrat (${fmtH(contrat)}).`);
  }

  return { total, issues, hs };
}

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

export function niveauMax(issues) {
  if (issues.some(i => i.level === 'error')) return 'error';
  if (issues.some(i => i.level === 'warn')) return 'warn';
  return 'ok';
}
