// Espace salarié : mon planning, pointer, mes demandes, mon compte.
import { CONFIG } from './config.js';
import { db } from './data.js';
import { onglets, badge, deconnexion, changerMdp, menuLogo, ouvrirEspace, aideInstallation } from './app.js';
import { $, $$, esc, toast, modal, confirmer, POSTES, TYPES_DEMANDE, STATUTS, EVENEMENTS_FAMILIAUX } from './ui.js';
import { joursFeries } from './compteurs.js';
import { textePauses } from './pauses.js';
import { vueCoffreSalarie } from './coffre.js';
import { vuePrimesSalarie } from './primes.js';
import { etatPush, activerPush } from './alertes.js';
import { JOURS, addDays, mondayOf, today, weekDays, fmtDay, fmtDayLong, fmtWeek, fmtH, fmtHeure, shiftMinutes, shiftSpan, fromISO } from './dates.js';

const S = { moi: null, week: mondayOf(today()), equipe: false, vue: 'planning', affichage: lireAffichage() };

// Affichage du planning choisi par le salarié : 'liste' (par jour) ou 'tableau' (noms à gauche, jours en haut)
function lireAffichage() { try { return localStorage.getItem('schedule-affichage') === 'tableau' ? 'tableau' : 'liste'; } catch { return 'liste'; } }
function garderAffichage(a) { try { localStorage.setItem('schedule-affichage', a); } catch { /* sans stockage : choix gardé pour la session */ } }

export async function lancer(employe, niveau = 'employe') {
  S.moi = employe;
  // Onglet « Ma prime » seulement quand une cagnotte est ouverte (et que la base est à jour)
  const prime = await Promise.race([db.mesPrimes().catch(() => null), new Promise(r => setTimeout(r, 4000))]);
  $('#titre-app').textContent = `Bonjour ${employe.prenom}`;
  const aller = onglets([
    { id: 'planning', icone: '📅', label: 'Planning' },
    { id: 'demandes', icone: '📨', label: 'Demandes' },
    { id: 'releves', icone: '✍️', label: 'Relevés' },
    ...(prime ? [{ id: 'prime', icone: '🏆', label: 'Ma prime' }] : []),
    { id: 'paie', icone: '🔒', label: 'Fiches de paie' },
    { id: 'compte', icone: '👤', label: 'Compte' },
  ], vue => { S.vue = vue; rendre(); });
  menuLogo([
    { icone: '📅', label: 'Mon planning de la semaine', action: () => { S.week = mondayOf(today()); S.equipe = false; aller('planning'); } },
    { icone: '👥', label: 'Planning de l\'équipe', action: () => { S.equipe = true; aller('planning'); } },
    { icone: '🌴', label: 'Demander un congé ou une absence', action: () => { aller('demandes'); setTimeout(nouvelleDemande, 300); } },
    { icone: '📨', label: 'Mes demandes', action: () => aller('demandes') },
    { icone: '✍️', label: 'Mes relevés d\'heures à signer', action: () => aller('releves') },
    ...(prime ? [{ icone: '🏆', label: 'Ma prime', action: () => aller('prime') }] : []),
    { icone: '🔒', label: 'Mes fiches de paie', action: () => aller('paie') },
    { icone: '🔢', label: 'Mon code pointeuse', action: () => { aller('compte'); setTimeout(definirPin, 300); } },
    { separateur: true },
    ...(niveau === 'manager' || niveau === 'admin' ? [{ icone: '🗂️', label: 'Passer à la gestion de l\'équipe', action: () => ouvrirEspace('gestion') }] : []),
    { icone: '🔑', label: 'Changer mon mot de passe', action: changerMdp },
    { icone: '📲', label: 'Installer l\'appli sur mon téléphone', action: aideInstallation },
    { icone: '🚪', label: 'Se déconnecter', action: deconnexion, danger: true },
  ]);
  compterReleves();
  // Ouverture depuis la notification du lundi (lien direct) ou quand l'appli est déjà ouverte
  const vueInit = sessionStorage.getItem('schedule-vue-init');
  if (vueInit === 'releves') { sessionStorage.removeItem('schedule-vue-init'); setTimeout(() => aller('releves'), 200); }
  navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.type === 'alerte' && e.data.vue === 'releves') aller('releves'); });
}

async function rendre() {
  const v = $('#vue');
  try {
    if (S.vue === 'planning') await vuePlanning(v);
    if (S.vue === 'demandes') await vueDemandes(v);
    if (S.vue === 'releves') await vueReleves(v);
    if (S.vue === 'prime') await vuePrimesSalarie(v);
    if (S.vue === 'compte') await vueCompte(v);
    if (S.vue === 'paie') await vueCoffreSalarie(v, S.moi.prenom);
  } catch (e) { v.innerHTML = `<p class="erreur">${esc(e.message)}</p>`; }
}

// ================================================================ PLANNING
async function vuePlanning(v) {
  const jours = weekDays(S.week), auj = today();
  const [d, infos] = await Promise.all([db.planningEquipe(S.week, jours[6]), db.infosJours(S.week, jours[6])]);
  // Horaires du restaurant et infos du jour (semaines publiées)
  const info = Object.fromEntries(infos.map(x => [x.day, x]));
  d.infos = info;
  const chomes = {};
  for (const an of new Set([S.week.slice(0, 4), jours[6].slice(0, 4)])) {
    const f = await db.feriesPublies(Number(an)).catch(() => null);
    const noms = Object.fromEntries(joursFeries(Number(an)).map(x => [x.d, x.nom]));
    for (const j of f?.chomes || []) chomes[j] = noms[j] || 'Férié';
  }
  S.dernier = d;
  const publiee = d.semaines.some(w => w.week_start === S.week);
  const miens = d.shifts.filter(s => s.moi);
  const total = miens.reduce((t, s) => t + shiftMinutes(s), 0);
  const absDu = (day, moi) => d.absences.filter(a => a.moi === moi && day >= a.date_from && day <= a.date_to);
  v.innerHTML = `
    <div class="weekbar">
      <button class="icon-btn" data-nav="-7" aria-label="Semaine précédente">‹</button>
      <div class="weektitle"><strong>Semaine ${fmtWeek(S.week)}</strong><span class="statut ${publiee ? 'publie' : 'brouillon'}">${publiee ? `${fmtH(total)} de travail` : 'Planning pas encore publié'}</span></div>
      <button class="icon-btn" data-nav="7" aria-label="Semaine suivante">›</button>
    </div>
    <div class="toggle-row">
      <div class="seg-ctrl" aria-label="Affichage"><button class="${S.affichage === 'liste' ? 'on' : ''}" data-aff="liste">☰ Liste</button><button class="${S.affichage === 'tableau' ? 'on' : ''}" data-aff="tableau">▦ Tableau</button></div>
      ${S.affichage === 'liste' ? `<div class="seg-ctrl"><button class="${S.equipe ? '' : 'on'}" data-eq="0">Mes horaires</button><button class="${S.equipe ? 'on' : ''}" data-eq="1">Toute l'équipe</button></div>` : ''}
      ${miens.length ? '<button class="btn" id="btn-ics">📆 Ajouter à mon agenda</button>' : ''}
    </div>
    ${S.affichage === 'tableau' ? tableauEquipe(d, jours, chomes, auj, publiee) : `<div class="jours">${jours.map((day, i) => {
      const mes = miens.filter(s => s.day === day).sort((a, b) => shiftSpan(a).start - shiftSpan(b).start);
      const mesAbs = absDu(day, true);
      const autres = d.shifts.filter(s => !s.moi && s.day === day).sort((a, b) => shiftSpan(a).start - shiftSpan(b).start);
      const absAutres = absDu(day, false);
      return `<div class="jour ${day === auj ? 'auj' : ''}">
        <div class="date">${JOURS[i].slice(0, 3)}.<small>${fmtDay(day)}</small></div>
        <div class="creneaux">
          ${chomes[day] ? `<div class="abs-ligne">🎉 ${esc(chomes[day])} · établissement fermé</div>` : ''}
          ${info[day]?.horaires && !chomes[day] ? `<div class="info-resto">🕐 ${esc(info[day].horaires)}</div>` : ''}
          ${info[day]?.commentaire ? `<div class="info-com">📝 ${esc(info[day].commentaire)}</div>` : ''}
          ${mesAbs.map(a => `<div class="abs-ligne">${TYPES_DEMANDE[a.type].icone} ${TYPES_DEMANDE[a.type].label}</div>`).join('')}
          ${mes.length ? mes.map(s => `<div class="moi">${fmtHeure(s.start)} – ${fmtHeure(s.end)}${s.pause ? ` <span class="muted small">(☕ pause ${textePauses(s)})</span>` : ''}${s.note ? ` <span class="muted small">· ${esc(s.note)}</span>` : ''}</div>`).join('') + (mes.length > 1 ? '<span class="coupure-tag">coupure</span>' : '') : (mesAbs.length ? '' : `<div class="repos">${publiee ? 'Repos' : '—'}</div>`)}
          ${S.equipe && (autres.length || absAutres.length) ? `<div class="equipe">${autres.map(s => `<span><i class="pastille" style="background:${esc(s.couleur)}"></i>${esc(s.prenom)} ${fmtHeure(s.start)}–${fmtHeure(s.end)}</span>`).join('')}${absAutres.map(a => `<span class="muted">${esc(a.prenom)} absent(e)</span>`).join('')}</div>` : ''}
        </div></div>`;
    }).join('')}</div>`}
    <p class="muted small">Seules les semaines publiées par ton responsable apparaissent. En cas de changement, il te préviendra.</p>`;
  $$('[data-nav]', v).forEach(b => b.addEventListener('click', () => { S.week = addDays(S.week, Number(b.dataset.nav)); rendre(); }));
  $$('[data-eq]', v).forEach(b => b.addEventListener('click', () => { S.equipe = b.dataset.eq === '1'; vuePlanning(v); }));
  $$('[data-aff]', v).forEach(b => b.addEventListener('click', () => { S.affichage = b.dataset.aff; garderAffichage(S.affichage); vuePlanning(v); }));
  $('#btn-ics', v)?.addEventListener('click', () => exporterICS(miens));
}

// Lignes du haut du tableau : horaires du restaurant et infos du jour
function lignesInfosSalarie(info, jours, chomes, auj) {
  const avecH = jours.some(j => info[j]?.horaires || chomes[j]), avecC = jours.some(j => info[j]?.commentaire);
  if (!avecH && !avecC) return '';
  return `<tbody class="infos-jours">
    ${avecH ? `<tr class="ligne-horaires"><th class="emp"><div class="emp-nom">🕐 Restaurant</div></th>${jours.map(j => `<td class="info-jour ${j === auj ? 'today' : ''}">${chomes[j] ? 'Fermé' : esc(info[j]?.horaires || '')}</td>`).join('')}<td></td></tr>` : ''}
    ${avecC ? `<tr class="ligne-commentaire"><th class="emp"><div class="emp-nom">📝 Infos du jour</div></th>${jours.map(j => `<td class="info-jour ${j === auj ? 'today' : ''}">${esc(info[j]?.commentaire || '')}</td>`).join('')}<td></td></tr>` : ''}
  </tbody>`;
}

// Planning de l'équipe façon tableur : une ligne par personne, une colonne par jour, groupé salle / cuisine
const GROUPES = { direction: { label: 'Direction', icone: '🧭', ordre: 0 }, salle: { label: 'Salle', icone: '🍽️', ordre: 1 }, cuisine: { label: 'Cuisine', icone: '👨‍🍳', ordre: 2 }, autre: { label: 'Autres', icone: '•', ordre: 3 } };
function tableauEquipe(d, jours, chomes, auj, publiee) {
  if (!publiee) return '<div class="vide">Le planning de cette semaine n\'est pas encore publié.</div>';
  const cle = x => x.eid || x.prenom;
  // Liste de l'équipe (nouvelle base) ou reconstituée à partir des horaires (ancienne)
  let equipe = (d.equipe || []).map(e => ({ ...e }));
  if (!equipe.length) {
    const vus = new Map();
    for (const s of d.shifts) if (!vus.has(cle(s))) vus.set(cle(s), { eid: s.eid, prenom: s.prenom, poste: s.poste, couleur: s.couleur, moi: s.moi });
    equipe = [...vus.values()];
  }
  const nb = {};
  for (const e of equipe) nb[e.prenom] = (nb[e.prenom] || 0) + 1;
  const nom = e => `${e.prenom}${nb[e.prenom] > 1 && e.initiale ? ` ${e.initiale}.` : ''}`;
  const ordre = (a, b) => (GROUPES[a.poste]?.ordre ?? 9) - (GROUPES[b.poste]?.ordre ?? 9) || a.prenom.localeCompare(b.prenom);
  // Moi en premier, puis l'équipe groupée par poste ; on masque ceux qui ne travaillent pas de la semaine
  const actifs = equipe.filter(e => e.moi || d.shifts.some(s => cle(s) === cle(e)) || d.absences.some(a => cle(a) === cle(e)));
  const moi = actifs.filter(e => e.moi), autres = actifs.filter(e => !e.moi).sort(ordre);
  const ligne = e => {
    let total = 0;
    const cellules = jours.map(day => {
      const sh = d.shifts.filter(s => cle(s) === cle(e) && s.day === day).sort((a, b) => shiftSpan(a).start - shiftSpan(b).start);
      total += sh.reduce((t, s) => t + shiftMinutes(s), 0);
      const abs = d.absences.find(a => cle(a) === cle(e) && day >= a.date_from && day <= a.date_to);
      const contenu = sh.map(s => `<span class="chip" style="background:${esc(s.couleur || e.couleur)}">${fmtHeure(s.start)}–${fmtHeure(s.end)}${s.pause ? `<small>☕ ${textePauses(s)}</small>` : ''}</span>`).join('')
        + (abs ? `<span class="abs-mini">${abs.type === 'absent' ? 'Absent(e)' : esc(TYPES_DEMANDE[abs.type]?.label || 'Absent(e)')}</span>` : '')
        + (!sh.length && !abs ? `<span class="repos-mini">${chomes[day] ? 'Fermé' : 'Repos'}</span>` : '');
      return `<td class="cell lecture ${day === auj ? 'auj' : ''}">${contenu}</td>`;
    }).join('');
    return `<tr class="g-${esc(e.poste || 'autre')} ${e.moi ? 'moi-ligne' : ''}"><th class="emp"><div class="emp-nom"><i class="pastille" style="background:${esc(e.couleur)}"></i>${esc(nom(e))}${e.moi ? ' <span class="moi-tag">moi</span>' : ''}</div></th>${cellules}<td class="total"><strong>${fmtH(total)}</strong></td></tr>`;
  };
  let corps = moi.map(ligne).join(''), groupe = null;
  for (const e of autres) {
    const g = GROUPES[e.poste] ? e.poste : 'autre';
    if (g !== groupe) { groupe = g; corps += `<tr class="groupe g-${g}"><th colspan="9">${GROUPES[g].icone} ${GROUPES[g].label}</th></tr>`; }
    corps += ligne(e);
  }
  return `<div class="grid-wrap"><table class="grid grid-salarie">
    <thead><tr><th class="emp">Équipe</th>${jours.map((day, i) => `<th class="${day === auj ? 'today' : ''} ${chomes[day] ? 'ferie' : ''}">${JOURS[i].slice(0, 3)}.<br><span>${fmtDay(day)}</span>${chomes[day] ? '<br><em>fermé</em>' : ''}</th>`).join('')}<th>Total</th></tr></thead>
    ${lignesInfosSalarie(d.infos || {}, jours, chomes, auj)}
    <tbody>${corps || '<tr><td colspan="9" class="vide">Personne au planning cette semaine.</td></tr>'}</tbody>
  </table></div>`;
}

function exporterICS(shifts) {
  const p = n => String(n).padStart(2, '0');
  const fmt = (iso, min) => { const d = fromISO(iso); d.setMinutes(min); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`; };
  const toMin = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const now = new Date();
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Schedule//FR', 'CALSCALE:GREGORIAN'];
  for (const s of shifts) {
    const a = toMin(s.start); let b = toMin(s.end); if (b <= a) b += 1440;
    L.push('BEGIN:VEVENT', `UID:${s.day}-${s.start.replace(':', '')}-${S.moi.id.slice(0, 8)}@schedule`,
      `DTSTAMP:${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}T${p(now.getUTCHours())}${p(now.getUTCMinutes())}00Z`,
      `DTSTART;TZID=Europe/Paris:${fmt(s.day, a)}`, `DTEND;TZID=Europe/Paris:${fmt(s.day, b)}`,
      `SUMMARY:Travail · ${CONFIG.etablissement}`, 'END:VEVENT');
  }
  L.push('END:VCALENDAR');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([L.join('\r\n')], { type: 'text/calendar' }));
  a.download = `horaires-${S.week}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ================================================================ DEMANDES
const TYPES_SALARIE = [
  { groupe: 'Congés et repos', types: ['conges', 'repos', 'soiree', 'recuperation', 'sans_solde', 'indispo', 'formation'] },
  { groupe: 'Santé', types: ['maladie', 'at', 'enfant_malade'] },
  { groupe: 'Famille', types: ['familial', 'maternite', 'paternite', 'naissance', 'naissance_supp', 'parental'] },
  { groupe: 'Autre', types: ['autre'] },
];

async function vueDemandes(v) {
  const liste = await db.mesDemandes();
  badge('demandes', 0);
  const cp = S.moi.cp || {};
  v.innerHTML = `
    <div class="vue-head"><h2>Mes demandes</h2><button class="btn primary" id="btn-new">+ Nouvelle demande</button></div>
    <p class="muted small">Congés payés : <strong>${Number(cp.solde ?? S.moi.conges_solde ?? 0)} jour(s)</strong> disponibles</p>
    <ul class="liste">${liste.length ? liste.map(r => {
      const t = TYPES_DEMANDE[r.type] || TYPES_DEMANDE.autre;
      const evt = EVENEMENTS_FAMILIAUX.find(x => x.id === r.sous_type);
      return `<li class="demande ${r.status}">
        <div class="info"><strong>${t.icone} ${t.label}</strong>
          ${evt ? `<span class="small">${esc(evt.label)}</span>` : ''}
          <span>${r.date_from === r.date_to ? fmtDayLong(r.date_from) : `Du ${fmtDayLong(r.date_from)} au ${fmtDayLong(r.date_to)}`}</span>
          ${r.motif ? `<span class="muted small">« ${esc(r.motif)} »</span>` : ''}
          <span class="pill ${r.status === 'acceptee' ? 'ok' : r.status === 'attente' ? 'attente' : r.status === 'refusee' ? 'refus' : ''}">${t.droit && r.status === 'acceptee' ? 'Enregistrée' : STATUTS[r.status]}</span>
          ${r.reponse ? `<span class="small">Réponse : ${esc(r.reponse)}</span>` : ''}
          <span class="small">${r.justificatif ? '📎 Justificatif envoyé' : t.justif && r.status !== 'annulee' && r.status !== 'refusee' ? '<span class="alerte-txt">Justificatif à envoyer</span>' : ''}</span>
        </div>
        <div class="boutons">
          ${(t.justif || r.type === 'autre') && (r.status === 'attente' || r.status === 'acceptee') ? `<button class="btn" data-justif="${r.id}">${r.justificatif ? 'Remplacer le justificatif' : '📎 Envoyer un justificatif'}</button>` : ''}
          ${r.status === 'attente' ? `<button class="btn" data-annuler="${r.id}">Annuler</button>` : ''}
        </div>
      </li>`;
    }).join('') : '<li class="vide">Aucune demande pour l\'instant.</li>'}</ul>`;
  $('#btn-new', v).addEventListener('click', nouvelleDemande);
  $$('[data-annuler]', v).forEach(b => b.addEventListener('click', async () => {
    if (!await confirmer('Annuler la demande ?', 'Ta demande sera retirée.', 'Annuler la demande', true)) return;
    try { await db.annulerDemande(b.dataset.annuler); rendre(); } catch (e) { toast(e.message); }
  }));
  $$('[data-justif]', v).forEach(b => b.addEventListener('click', () => envoyerJustif(b.dataset.justif)));
}

async function envoyerJustif(id) {
  const { action, form } = await modal({
    titre: 'Envoyer un justificatif',
    corps: `<label>Fichier (PDF ou photo, 5 Mo maximum)<input type="file" name="fichier" accept="application/pdf,image/*" required></label>
      <p class="muted small">Seuls ton responsable et toi pouvez le consulter. Pour un arrêt de travail, envoie uniquement le volet destiné à l'employeur : il ne contient pas le motif médical.</p>`,
    actions: [{ label: 'Annuler', value: 'cancel', submit: false }, { spacer: true }, { label: 'Envoyer', value: 'ok', cls: 'primary' }],
  });
  if (action !== 'ok' || !form.fichier.files[0]) return;
  try {
    const chemin = await db.envoyerJustificatif(id, form.fichier.files[0]);
    await db.joindreJustificatif(id, chemin);
    toast('Justificatif envoyé.');
    rendre();
  } catch (e) { toast(e.message); }
}

async function nouvelleDemande() {
  const demain = addDays(today(), 1);
  const autorises = await db.typesAutorises().catch(() => null);
  const ouvert = t => TYPES_DEMANDE[t].droit || t === 'parental' || !autorises || autorises.includes(t);
  const aides = {
    conges: 'Congés payés : indique le premier et le dernier jour d\'absence. Ton responsable doit les accepter.',
    repos: 'Jour off : une journée sans travail.',
    soiree: 'Soirée off : tu peux travailler en journée, mais pas après 18 h.',
    recuperation: 'Récupération : repos pris en compensation d\'heures supplémentaires.',
    sans_solde: 'Congé sans solde : absence non rémunérée, à accepter par ton responsable.',
    indispo: 'Indisponibilité : un empêchement (rendez-vous, cours…) à prendre en compte dans le planning.',
    formation: 'Formation : précise l\'organisme ou l\'intitulé dans le message.',
    maladie: 'Arrêt maladie : préviens au plus vite et envoie le volet employeur de ton arrêt (sans motif médical) sous 48 h.',
    at: 'Accident du travail ou maladie professionnelle : préviens ton responsable dans les 24 h.',
    enfant_malade: 'Enfant malade : joins le certificat médical.',
    familial: 'Événement familial : choisis l\'événement. Ces jours sont payés et ne sont pas pris sur tes congés payés.',
    maternite: 'Congé maternité : 16 semaines pour un 1er ou 2e enfant (6 avant, 10 après la naissance), davantage dans certains cas.',
    paternite: 'Congé paternité et d\'accueil de l\'enfant : 25 jours calendaires (32 pour des naissances multiples), dont 4 jours obligatoires juste après le congé de naissance.',
    naissance: 'Congé de naissance : 3 jours, à prendre à partir de la naissance.',
    naissance_supp: 'Congé supplémentaire de naissance : 1 ou 2 mois, après les congés maternité, paternité ou d\'adoption. Préviens ton responsable à l\'avance.',
    parental: 'Congé parental d\'éducation : à demander par écrit au moins un mois avant le début.',
    autre: 'Autre absence : précise le motif dans le message.',
  };
  const { action, form } = await modal({
    titre: 'Nouvelle demande',
    corps: `
      <label>Type<select name="type">${TYPES_SALARIE.map(g => ({ ...g, types: g.types.filter(ouvert) })).filter(g => g.types.length).map(g => `<optgroup label="${g.groupe}">${g.types.map(t => `<option value="${t}">${TYPES_DEMANDE[t].icone} ${TYPES_DEMANDE[t].label}</option>`).join('')}</optgroup>`).join('')}</select></label>
      <label id="lbl-evt" hidden>Événement<select name="sous_type">${EVENEMENTS_FAMILIAUX.map(x => `<option value="${x.id}">${x.label} (${x.jours} j minimum)</option>`).join('')}</select></label>
      <div class="row"><label>Du<input type="date" name="from" required value="${demain}"></label><label id="lbl-to">Au<input type="date" name="to" required value="${demain}"></label></div>
      <p class="muted small" id="aide-type"></p>
      <label id="lbl-fichier">Justificatif (PDF ou photo, facultatif maintenant)<input type="file" name="fichier" accept="application/pdf,image/*"></label>
      <label>Message pour ton responsable (facultatif)<input name="motif" maxlength="300"></label>`,
    actions: [{ label: 'Annuler', value: 'cancel', submit: false }, { spacer: true }, { label: 'Envoyer', value: 'ok', cls: 'primary' }],
    onOpen: f => {
      const maj = () => {
        const t = f.type.value;
        const unJour = t === 'repos' || t === 'soiree';
        $('#lbl-to', f).hidden = unJour;
        $('#lbl-evt', f).hidden = t !== 'familial';
        $('#lbl-fichier', f).hidden = !TYPES_DEMANDE[t].justif;
        const passe = ['maladie', 'at', 'familial', 'enfant_malade'].includes(t);
        f.from.min = passe ? addDays(today(), -60) : today();
        if (t === 'familial') {
          const evt = EVENEMENTS_FAMILIAUX.find(x => x.id === f.sous_type.value);
          if (evt && f.to.value === f.from.value) f.to.value = addDays(f.from.value, evt.jours - 1);
        }
        if (unJour || f.to.value < f.from.value) f.to.value = f.from.value;
        $('#aide-type', f).textContent = aides[t] || '';
      };
      f.addEventListener('change', maj); f.from.addEventListener('input', maj); maj();
      f.valider = () => (f.to.value < f.from.value ? 'La date de fin est avant la date de début.' : '');
    },
  });
  if (action !== 'ok') return;
  try {
    const t = form.type.value;
    const r = await db.creerDemande(t, form.from.value, form.to.value, form.motif.value.trim(), t === 'familial' ? form.sous_type.value : '');
    if (form.fichier.files[0] && TYPES_DEMANDE[t].justif) {
      const chemin = await db.envoyerJustificatif(r.id, form.fichier.files[0]);
      await db.joindreJustificatif(r.id, chemin);
    }
    toast(r.status === 'acceptee' ? 'Absence enregistrée : ton responsable est prévenu.' : 'Demande envoyée à ton responsable.');
    rendre();
  } catch (e) { toast(e.message); }
}

// ================================================================ COMPTE
async function carteFeries() {
  const an = Number(today().slice(0, 4));
  let html = '';
  for (const a of [an, an + 1]) {
    const f = await db.feriesPublies(a).catch(() => null);
    if (!f) continue;
    const liste = joursFeries(a).filter(x => x.d >= today());
    if (!liste.length) continue;
    const jour = d => new Date(d).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long' });
    html += `<div class="card"><h3>🎉 Jours fériés ${a}</h3>
      <table class="table-mini"><tbody>${liste.map(x => `<tr><td>${esc(x.nom)} · ${jour(x.d)}</td><td>${(f.chomes || []).includes(x.d) ? '<strong>Fermé</strong>' : 'Ouvert'}</td></tr>`).join('')}</tbody></table>
      <p class="muted small">Si tu travailles un jour férié, tu as droit à une compensation selon la convention collective HCR.</p></div>`;
  }
  return html;
}

async function vueCompte(v) {
  const m = S.moi;
  const lundi = mondayOf(today());
  const pts = await db.mesPointages(lundi, addDays(lundi, 6)).catch(() => []);
  const heure = iso => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const duree = p => (p.end_at ? Math.max(0, (new Date(p.end_at) - new Date(p.start_at)) / 60000 - (p.pause || 0)) : 0);
  v.innerHTML = `
    <h2>Mon compte</h2>
    <div class="card"><p><strong>${esc(m.prenom)} ${esc(m.nom || '')}</strong><br><span class="muted">${esc(m.intitule || POSTES[m.poste] || '')} · ${esc(m.contrat)}${m.contrat !== 'extra' ? ` · ${Number(m.heures)} h/semaine` : ''}</span></p>
      <p class="small">Identifiant : <strong>${esc(m.login)}</strong></p>
      <div class="compteurs"><div class="compteur"><strong>${Number(m.cp?.solde ?? 0)} j</strong><span>Congés payés disponibles</span></div>
        <div class="compteur"><strong>${Number(m.cp?.acquis ?? 0)} j</strong><span>Acquis depuis le ${m.cp?.reference ? new Date(m.cp.reference).toLocaleDateString('fr-FR') : '—'}</span></div>
        <div class="compteur"><strong>${Number(m.cp?.pris ?? 0)} j</strong><span>Pris depuis cette date</span></div></div>
      <p class="muted small">Tu acquiers 2,5 jours ouvrables de congés payés par mois travaillé.</p>
      <div class="boutons"><button class="btn" id="btn-mdp">Changer mon mot de passe</button><button class="btn" id="btn-logout">Se déconnecter</button></div></div>
    ${await carteFeries()}
    <div class="card"><h3>Mon code pointeuse</h3>
      <p class="small">Le pointage se fait uniquement sur la tablette de l'établissement, avec ton code personnel à 4 chiffres. Ne le donne à personne.</p>
      <p>${m.code_pointeuse ? '<span class="pill ok">Code défini</span>' : '<span class="pill attente">Pas encore de code : crée-le pour pouvoir pointer</span>'}</p>
      <button class="btn ${m.code_pointeuse ? '' : 'primary'}" id="btn-pin">${m.code_pointeuse ? 'Changer mon code' : 'Créer mon code'}</button></div>
    <div class="card"><h3>Mes heures pointées cette semaine · ${fmtH(pts.reduce((t, p) => t + duree(p), 0))}</h3>
      <ul class="pt-liste">${pts.length ? pts.map(p => `<li><span>${fmtDayLong(p.day)}</span><span>${heure(p.start_at)} – ${p.end_at ? heure(p.end_at) : 'en cours'}</span><strong>${p.end_at ? fmtH(duree(p)) : ''}</strong></li>`).join('') : '<li class="muted">Aucun pointage cette semaine.</li>'}</ul>
      <p class="muted small">Une erreur ? Signale-la à ton responsable, il peut corriger.</p></div>
    <div class="card"><h3>Installer l'appli</h3><p class="small">Sur iPhone : ouvre ${esc(CONFIG.appUrl)} dans Safari, puis Partager → « Sur l'écran d'accueil ». Sur Android : menu de Chrome → « Installer l'application ». Connecte-toi une fois dans l'appli installée : tu resteras connecté.</p></div>
    <div class="card"><h3>Tes données</h3><p class="small">${esc(CONFIG.etablissement)} utilise Schedule pour organiser les plannings, suivre le temps de travail et préparer la paie. Sont enregistrés : ton identité, ton poste, ton contrat, tes horaires prévus et pointés, tes demandes d'absence et leurs justificatifs (visibles uniquement par toi et ton responsable), et le calcul de ta prime (ta part et tes retards, visibles par toi et le gérant). Le pointage se fait sur la tablette de l'établissement, sans géolocalisation ni photo. Ton code pointeuse est enregistré sous forme chiffrée. Données hébergées en France. Tu peux demander à ton employeur l'accès à tes données ou leur rectification.</p></div>`;
  $('#btn-mdp', v).addEventListener('click', changerMdp);
  $('#btn-logout', v).addEventListener('click', deconnexion);
  $('#btn-pin', v).addEventListener('click', definirPin);
}

async function definirPin() {
  const { action, form } = await modal({
    titre: 'Mon code pointeuse',
    corps: `<p class="small">4 chiffres, que toi seul connais. Évite les codes trop simples (1234, 0000…) et ta date de naissance.</p>
      <label>Code<input type="password" name="p1" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="off"></label>
      <label>Confirme le code<input type="password" name="p2" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="off"></label>`,
    actions: [{ label: 'Annuler', value: 'cancel', submit: false }, { spacer: true }, { label: 'Enregistrer', value: 'ok', cls: 'primary' }],
    onOpen: f => { f.valider = () => (!/^\d{4}$/.test(f.p1.value) ? 'Le code doit faire 4 chiffres.' : f.p1.value !== f.p2.value ? 'Les deux codes sont différents.' : ''); },
  });
  if (action !== 'ok') return;
  try { await db.definirCodePointeuse(form.p1.value); S.moi.code_pointeuse = true; toast('Code pointeuse enregistré.'); rendre(); }
  catch (e) { toast(e.message); }
}

// ================================================================ MES RELEVÉS D'HEURES (signature électronique)
const fmtMinS = m => `${Math.floor((m || 0) / 60)} h ${String((m || 0) % 60).padStart(2, '0')}`;
const STATUT_REL = { a_signer: ['À signer', 'attente'], signe: ['Signé ✓', 'ok'], conteste: ['Contesté', 'err'], remplace: ['Remplacé', ''] };
async function compterReleves() {
  try { const l = await db.mesReleves(); badge('releves', l.filter(r => r.statut === 'a_signer').length); } catch { /* base pas encore à jour */ }
}
async function vueReleves(v) {
  let liste;
  try { liste = await db.mesReleves(); } catch (e) {
    v.innerHTML = `<h2>Mes relevés d'heures</h2><p class="muted">${esc(/mes_releves/.test(e.message) ? 'Bientôt disponible.' : e.message)}</p>`; return;
  }
  db.marquerRelevesLus().catch(() => {});
  badge('releves', liste.filter(r => r.statut === 'a_signer').length);
  const push = await etatPush().catch(() => 'non');
  const actuels = liste.filter(r => r.statut !== 'remplace');
  v.innerHTML = `<h2>Mes relevés d'heures</h2>
    <p class="muted small">Chaque lundi, le relevé de tes heures de la semaine passée (pris sur la pointeuse) arrive ici. Vérifie-le et signe-le : c'est obligatoire chaque semaine (convention HCR).</p>
    ${push !== 'actif' ? `<div class="card note-push"><b>🔔 Être prévenu chaque lundi</b>
      <p class="small">${push === 'ios' ? 'Sur iPhone : installe d\'abord Schedule sur l\'écran d\'accueil (Safari › Partager › « Sur l\'écran d\'accueil »), ouvre-la depuis son icône, puis reviens ici.' : push === 'refuse' ? 'Les notifications sont bloquées : autorise-les dans les réglages du téléphone (Notifications › Schedule).' : 'Active les notifications sur ce téléphone : tu recevras un lien direct pour signer.'}</p>
      ${['inactif', 'non'].includes(push) && push !== 'non' ? '<button class="btn primary" data-act="push">Activer les notifications</button>' : ''}</div>` : ''}
    ${actuels.length ? `<div class="liste-releves">${actuels.map(r => `<button class="card releve-l ${r.statut}" data-rel="${r.id}">
        <span><b>Semaine ${fmtWeek(r.semaine)}</b><small>${fmtMinS(r.contenu.total_reel)} pointées${r.version > 1 ? ` · version ${r.version}` : ''}</small></span>
        <span class="statut-rel ${STATUT_REL[r.statut][1]}">${STATUT_REL[r.statut][0]}</span></button>`).join('')}</div>`
      : '<p class="muted">Aucun relevé pour l\'instant : le premier arrivera le lundi qui suit ta première semaine pointée.</p>'}`;
  $('[data-act=push]', v)?.addEventListener('click', async ev => {
    ev.target.disabled = true;
    try { await activerPush(); toast('Notifications activées ✓'); rendre(); } catch (e) { toast(e.message); ev.target.disabled = false; }
  });
  $$('[data-rel]', v).forEach(b => b.addEventListener('click', () => ouvrirReleveSalarie(liste.find(r => r.id === b.dataset.rel), liste)));
  const aOuvrir = sessionStorage.getItem('schedule-releve');
  if (aOuvrir) { sessionStorage.removeItem('schedule-releve'); const r = liste.find(x => x.id === aOuvrir); if (r) ouvrirReleveSalarie(r, liste); }
}

async function ouvrirReleveSalarie(r, liste) {
  const c = r.contenu, jours = weekDays(r.semaine);
  const anciennes = liste.filter(x => x.semaine === r.semaine && x.statut === 'remplace');
  const signable = r.statut === 'a_signer';
  await modal({
    titre: `Relevé · semaine ${fmtWeek(r.semaine)}`, large: true,
    corps: `<table class="tab-rel releve-sal"><thead><tr><th>Jour</th><th>Pointages</th><th>Heures</th></tr></thead><tbody>
      ${c.jours.map((j, i) => `<tr><td>${JOURS[i].slice(0, 3)} ${fmtDay(jours[i])}</td>
        <td>${j.pointages.map(p => `${p.debut} – ${p.fin || 'en cours'}${p.pause ? `<br><small>pause ${p.pause} min</small>` : ''}${p.corrige ? ' ✎' : ''}`).join('<br>') || esc(j.absence || '—')}${j.pointages.length && j.absence ? `<br><small>${esc(j.absence)}</small>` : ''}</td>
        <td><b>${j.reel ? fmtMinS(j.reel) : '—'}</b></td></tr>`).join('')}
      <tr class="tot"><td>Total</td><td></td><td><b>${fmtMinS(c.total_reel)}</b></td></tr></tbody></table>
      <p class="small muted">Prévu au planning : ${fmtMinS(c.total_prevu)}. ✎ = pointage corrigé par un responsable.</p>
      ${signable ? `<div class="signature-bloc">
        <label class="check"><input type="checkbox" name="certifie"> Je certifie que ce relevé correspond aux heures que j'ai réellement effectuées.</label>
        <label>Ton code pointeuse (pour signer)<input type="password" name="pin" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off"></label>
        <div class="row-btns"><button type="button" class="btn primary" data-signer>✍️ Signer</button><button type="button" class="btn" data-pas-accord>Je ne suis pas d'accord</button></div>
        <div data-contest hidden><label>Qu'est-ce qui ne va pas ?<textarea name="commentaire" rows="3" maxlength="1000" placeholder="Ex. : mardi je suis parti à 23 h 30, pas à 23 h"></textarea></label>
          <button type="button" class="btn danger" data-contester>Envoyer ma contestation</button></div>
        <p class="small muted">Ta signature électronique a la même valeur qu'une signature sur papier (articles 1366 et 1367 du Code civil) : ton compte personnel et ton code pointeuse t'identifient, et le relevé est scellé, il ne peut plus être modifié. Ne signe que si les heures sont exactes ; sinon, dis ce qui ne va pas : ton responsable est prévenu.</p>
      </div>` : `<p class="${r.statut === 'signe' ? 'ok-rel' : 'err-rel'}">${r.statut === 'signe' ? '✓ Signé' : r.statut === 'conteste' ? '⚠️ Contesté' : 'Remplacé par une version plus récente'}${r.signe_le ? ` le ${new Date(r.signe_le).toLocaleString('fr-FR')}` : ''}${r.commentaire ? ` : « ${esc(r.commentaire)} »` : ''}${r.contresigne_le ? `<br>Contresigné par ${esc(r.contresigne_nom)} le ${new Date(r.contresigne_le).toLocaleString('fr-FR')}` : ''}</p>`}
      ${anciennes.length ? `<p class="small muted">${anciennes.length} ancienne(s) version(s) gardée(s) (heures corrigées après signature).</p>` : ''}`,
    actions: [{ label: 'Fermer', value: 'cancel', submit: false }],
    onOpen: (form, d) => {
      if (!signable) return;
      const appareil = `${/iPhone|iPad/.test(navigator.userAgent) ? 'iPhone/iPad' : /Android/.test(navigator.userAgent) ? 'Android' : 'Ordinateur'} · ${new Date().toLocaleString('fr-FR')}`;
      const envoyer = async (accord, bouton) => {
        form.erreur('');
        if (!/^\d{4}$/.test(form.pin.value)) return form.erreur('Tape ton code pointeuse (4 chiffres).');
        if (accord && !form.certifie.checked) return form.erreur('Coche la case « Je certifie… » pour signer.');
        if (!accord && form.commentaire.value.trim().length < 3) return form.erreur('Explique ce qui ne va pas.');
        bouton.disabled = true;
        try {
          await db.releveSigner(r.id, accord, r.empreinte, form.pin.value, accord ? '' : form.commentaire.value.trim(), appareil);
          toast(accord ? 'Relevé signé ✓' : 'Contestation envoyée à ton responsable');
          d.close(); d.remove(); rendre();
        } catch (e) { form.erreur(e.message); bouton.disabled = false; if (/mis à jour|a changé/.test(e.message)) setTimeout(() => { d.close(); d.remove(); rendre(); }, 2500); }
      };
      $('[data-signer]', form).addEventListener('click', ev => envoyer(true, ev.target));
      $('[data-pas-accord]', form).addEventListener('click', () => { $('[data-contest]', form).hidden = false; form.commentaire.focus(); });
      $('[data-contester]', form).addEventListener('click', ev => envoyer(false, ev.target));
    },
  });
}
