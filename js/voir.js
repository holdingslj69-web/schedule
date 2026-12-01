import { CONFIG } from './config.js';
import { db } from './data.js';
import { JOURS, addDays, mondayOf, today, weekDays, fmtDay, fmtWeek, fmtH, fmtHeure, shiftMinutes, shiftSpan, fromISO } from './dates.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ROLES = { cuisine: 'Cuisine', salle: 'Salle', direction: 'Direction', autre: 'Autre' };

const token = new URLSearchParams(location.search).get('t');
let data = null;
$('#etab').textContent = CONFIG.etablissement;

(async () => {
  if (!token || !/^[0-9a-f-]{36}$/i.test(token)) return erreur('Lien incomplet. Demande à ton responsable de te le renvoyer.');
  try {
    const from = mondayOf(addDays(today(), -7)), to = addDays(from, 34);
    data = await db.publicSchedule(token, from, to);
    if (!data) return erreur('Ce lien n\'est plus valable. Demande à ton responsable de t\'envoyer le nouveau.');
    $('#titre').textContent = `Bonjour ${data.employe.prenom}`;
    $('#etat').hidden = true;
    $('#contenu').hidden = false;
    $('#voir-equipe').addEventListener('change', rendre);
    $('#btn-ics').addEventListener('click', exporterICS);
    rendre();
  } catch (e) { erreur(`Impossible de charger le planning (${e.message}).`); }
})();

function erreur(msg) { $('#etat').textContent = msg; }

function rendre() {
  const equipe = $('#voir-equipe').checked;
  const semaines = [...new Set(data.shifts.map(s => mondayOf(s.day)))].sort();
  const auj = today();
  if (!semaines.length) { $('#semaines').innerHTML = '<p class="muted">Aucun planning publié pour le moment.</p>'; return; }
  $('#semaines').innerHTML = semaines.map(lundi => {
    const jours = weekDays(lundi);
    const mesMin = data.shifts.filter(s => s.moi && s.day >= lundi && s.day <= jours[6]).reduce((t, s) => t + shiftMinutes(s), 0);
    return `<div class="sem-head"><h3>Semaine ${fmtWeek(lundi)}</h3><span class="muted">${fmtH(mesMin)}</span></div>` + jours.map((d, i) => {
      const duJour = data.shifts.filter(s => s.day === d).sort((a, b) => shiftSpan(a).start - shiftSpan(b).start);
      const miens = duJour.filter(s => s.moi);
      const autres = duJour.filter(s => !s.moi);
      return `<div class="jour ${d === auj ? 'auj' : ''}"><div class="date">${JOURS[i].slice(0, 3)}.<small>${fmtDay(d)}</small></div><div class="creneaux">
        ${miens.length ? miens.map(s => `<div class="moi">${fmtHeure(s.start)} – ${fmtHeure(s.end)}${s.pause ? ` <span class="muted small">(pause ${s.pause} min)</span>` : ''}</div>`).join('') : '<div class="repos">Repos</div>'}
        ${equipe && autres.length ? `<div class="equipe">${autres.map(s => `${esc(s.prenom)} (${ROLES[s.role] || ''}) ${fmtHeure(s.start)}–${fmtHeure(s.end)}`).join(' · ')}</div>` : ''}
      </div></div>`;
    }).join('');
  }).join('');
}

function icsDate(iso, minutesDepuisMinuit) {
  const d = fromISO(iso);
  d.setMinutes(minutesDepuisMinuit);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`;
}

function exporterICS() {
  const miens = data.shifts.filter(s => s.moi);
  if (!miens.length) return;
  const toMin = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const lignes = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Schedule//FR', 'CALSCALE:GREGORIAN'];
  for (const s of miens) {
    const debut = toMin(s.start); let fin = toMin(s.end); if (fin <= debut) fin += 1440;
    lignes.push('BEGIN:VEVENT',
      `UID:${s.day}-${s.start}-${token.slice(0, 8)}@schedule`,
      `DTSTAMP:${icsDate(today(), new Date().getHours() * 60 + new Date().getMinutes())}`,
      `DTSTART;TZID=Europe/Paris:${icsDate(s.day, debut)}`,
      `DTEND;TZID=Europe/Paris:${icsDate(s.day, fin)}`,
      `SUMMARY:Travail · ${CONFIG.etablissement}`,
      'END:VEVENT');
  }
  lignes.push('END:VCALENDAR');
  const blob = new Blob([lignes.join('\r\n')], { type: 'text/calendar' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'mes-horaires.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
