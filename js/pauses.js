// Pauses repas du personnel (déjeuner et dîner staff) d'un créneau
import { CONFIG } from './config.js';
import { tMin, fmtHeure } from './dates.js';

// Pauses staff entièrement comprises dans le créneau
export function pausesCouvertes(start, end) {
  let a = tMin(start), b = tMin(end);
  if (b <= a) b += 1440;
  return CONFIG.pausesStaff.filter(p => tMin(p.start) >= a && tMin(p.end) <= b);
}

// Durée de pause automatique (en minutes) pour un créneau
export function pauseAuto(start, end) {
  return pausesCouvertes(start, end).reduce((t, p) => t + tMin(p.end) - tMin(p.start), 0);
}

// Texte des pauses d'un créneau : « 11h–11h30 » ou « 30 min » si la pause n'est pas une pause staff
export function textePauses(s, avecLibelle = false) {
  const pause = Number(s.pause) || 0;
  if (!pause) return '';
  const p = pausesCouvertes(s.start, s.end);
  const dureeStaff = p.reduce((t, x) => t + tMin(x.end) - tMin(x.start), 0);
  if (p.length && dureeStaff === pause) return p.map(x => `${avecLibelle ? `${x.label} ` : ''}${fmtHeure(x.start)}–${fmtHeure(x.end)}`).join(' · ');
  return `${pause} min`;
}
