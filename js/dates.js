// Outils de dates — tout est en heure locale, format "AAAA-MM-JJ".

export const JOURS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
export const JOURS_COURTS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

export function toISO(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const j = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${j}`;
}

export function fromISO(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso, n) {
  const d = fromISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

// Lundi de la semaine contenant la date
export function mondayOf(iso) {
  const d = fromISO(iso);
  const wd = (d.getDay() + 6) % 7; // 0 = lundi
  d.setDate(d.getDate() - wd);
  return toISO(d);
}

export function today() {
  return toISO(new Date());
}

export function weekDays(monday) {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export function dayIndex(iso) {
  return (fromISO(iso).getDay() + 6) % 7;
}

export function fmtDay(iso) {
  const d = fromISO(iso);
  return `${d.getDate()} ${MOIS[d.getMonth()]}`;
}

export function fmtDayLong(iso) {
  return `${JOURS[dayIndex(iso)]} ${fmtDay(iso)}`;
}

export function fmtWeek(monday) {
  const fin = addDays(monday, 6);
  const a = fromISO(monday), b = fromISO(fin);
  if (a.getMonth() === b.getMonth()) return `du ${a.getDate()} au ${b.getDate()} ${MOIS[b.getMonth()]} ${b.getFullYear()}`;
  return `du ${fmtDay(monday)} au ${fmtDay(fin)} ${b.getFullYear()}`;
}

// "HH:MM" -> minutes depuis minuit
export function tMin(hhmm) {
  const [h, m] = String(hhmm).slice(0, 5).split(':').map(Number);
  return h * 60 + m;
}

export function minToHHMM(min) {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// Durée en heures lisible : 7.5 -> "7h30"
export function fmtH(minutes) {
  const neg = minutes < 0;
  const a = Math.abs(Math.round(minutes));
  const h = Math.floor(a / 60), m = a % 60;
  return `${neg ? '−' : ''}${h}h${m ? String(m).padStart(2, '0') : ''}`;
}

export function fmtHeure(hhmm) {
  const [h, m] = String(hhmm).slice(0, 5).split(':');
  return m === '00' ? `${Number(h)}h` : `${Number(h)}h${m}`;
}

// Début/fin absolus d'un créneau (en minutes depuis l'epoch locale du jour 0),
// une fin inférieure ou égale au début signifie « après minuit ».
export function shiftSpan(s) {
  const base = Math.round(fromISO(s.day).getTime() / 60000);
  const start = base + tMin(s.start);
  let end = base + tMin(s.end);
  if (end <= start) end += 24 * 60;
  return { start, end };
}

export function shiftMinutes(s) {
  const { start, end } = shiftSpan(s);
  return Math.max(0, end - start - (Number(s.pause) || 0));
}
