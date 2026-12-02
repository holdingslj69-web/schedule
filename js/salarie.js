// Espace salarié : mon planning, pointer, mes demandes, mon compte.
import { CONFIG } from './config.js';
import { db } from './data.js';
import { onglets, badge, deconnexion, changerMdp } from './app.js';
import { $, $$, esc, toast, modal, confirmer, POSTES, TYPES_DEMANDE, STATUTS } from './ui.js';
import { JOURS, addDays, mondayOf, today, weekDays, fmtDay, fmtDayLong, fmtWeek, fmtH, fmtHeure, shiftMinutes, shiftSpan, fromISO } from './dates.js';

const S = { moi: null, week: mondayOf(today()), equipe: false, vue: 'planning' };

export function lancer(employe) {
  S.moi = employe;
  $('#titre-app').textContent = `Bonjour ${employe.prenom}`;
  onglets([
    { id: 'planning', icone: '📅', label: 'Planning' },
    { id: 'demandes', icone: '📨', label: 'Demandes' },
    { id: 'compte', icone: '👤', label: 'Compte' },
  ], vue => { S.vue = vue; rendre(); });
}

async function rendre() {
  const v = $('#vue');
  try {
    if (S.vue === 'planning') await vuePlanning(v);
    if (S.vue === 'demandes') await vueDemandes(v);
    if (S.vue === 'compte') await vueCompte(v);
  } catch (e) { v.innerHTML = `<p class="erreur">${esc(e.message)}</p>`; }
}

// ================================================================ PLANNING
async function vuePlanning(v) {
  const jours = weekDays(S.week), auj = today();
  const d = await db.planningEquipe(S.week, jours[6]);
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
      <div class="seg-ctrl"><button class="${S.equipe ? '' : 'on'}" data-eq="0">Mes horaires</button><button class="${S.equipe ? 'on' : ''}" data-eq="1">Toute l'équipe</button></div>
      ${miens.length ? '<button class="btn" id="btn-ics">📆 Ajouter à mon agenda</button>' : ''}
    </div>
    <div class="jours">${jours.map((day, i) => {
      const mes = miens.filter(s => s.day === day).sort((a, b) => shiftSpan(a).start - shiftSpan(b).start);
      const mesAbs = absDu(day, true);
      const autres = d.shifts.filter(s => !s.moi && s.day === day).sort((a, b) => shiftSpan(a).start - shiftSpan(b).start);
      const absAutres = absDu(day, false);
      return `<div class="jour ${day === auj ? 'auj' : ''}">
        <div class="date">${JOURS[i].slice(0, 3)}.<small>${fmtDay(day)}</small></div>
        <div class="creneaux">
          ${mesAbs.map(a => `<div class="abs-ligne">${TYPES_DEMANDE[a.type].icone} ${TYPES_DEMANDE[a.type].label}</div>`).join('')}
          ${mes.length ? mes.map(s => `<div class="moi">${fmtHeure(s.start)} – ${fmtHeure(s.end)}${s.pause ? ` <span class="muted small">(pause ${s.pause} min)</span>` : ''}${s.note ? ` <span class="muted small">· ${esc(s.note)}</span>` : ''}</div>`).join('') + (mes.length > 1 ? '<span class="coupure-tag">coupure</span>' : '') : (mesAbs.length ? '' : `<div class="repos">${publiee ? 'Repos' : '—'}</div>`)}
          ${S.equipe && (autres.length || absAutres.length) ? `<div class="equipe">${autres.map(s => `<span><i class="pastille" style="background:${esc(s.couleur)}"></i>${esc(s.prenom)} ${fmtHeure(s.start)}–${fmtHeure(s.end)}</span>`).join('')}${absAutres.map(a => `<span class="muted">${esc(a.prenom)} absent(e)</span>`).join('')}</div>` : ''}
        </div></div>`;
    }).join('')}</div>
    <p class="muted small">Seules les semaines publiées par ton responsable apparaissent. En cas de changement, il te préviendra.</p>`;
  $$('[data-nav]', v).forEach(b => b.addEventListener('click', () => { S.week = addDays(S.week, Number(b.dataset.nav)); rendre(); }));
  $$('[data-eq]', v).forEach(b => b.addEventListener('click', () => { S.equipe = b.dataset.eq === '1'; vuePlanning(v); }));
  $('#btn-ics', v)?.addEventListener('click', () => exporterICS(miens));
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
async function vueDemandes(v) {
  const liste = await db.mesDemandes();
  badge('demandes', 0);
  v.innerHTML = `
    <div class="vue-head"><h2>Mes demandes</h2><button class="btn primary" id="btn-new">+ Nouvelle demande</button></div>
    <p class="muted small">Solde de congés payés : <strong>${Number(S.moi.conges_solde)} jour(s)</strong></p>
    <ul class="liste">${liste.length ? liste.map(r => `
      <li class="demande ${r.status}">
        <div class="info"><strong>${TYPES_DEMANDE[r.type].icone} ${TYPES_DEMANDE[r.type].label}</strong>
          <span>${r.date_from === r.date_to ? fmtDayLong(r.date_from) : `Du ${fmtDayLong(r.date_from)} au ${fmtDayLong(r.date_to)}`}</span>
          ${r.motif ? `<span class="muted small">« ${esc(r.motif)} »</span>` : ''}
          <span class="pill ${r.status === 'acceptee' ? 'ok' : r.status === 'attente' ? 'attente' : r.status === 'refusee' ? 'refus' : ''}">${STATUTS[r.status]}</span>
          ${r.reponse ? `<span class="small">Réponse : ${esc(r.reponse)}</span>` : ''}
        </div>
        ${r.status === 'attente' ? `<div class="boutons"><button class="btn" data-annuler="${r.id}">Annuler</button></div>` : ''}
      </li>`).join('') : '<li class="vide">Aucune demande pour l\'instant.</li>'}</ul>`;
  $('#btn-new', v).addEventListener('click', nouvelleDemande);
  $$('[data-annuler]', v).forEach(b => b.addEventListener('click', async () => {
    if (!await confirmer('Annuler la demande ?', 'Ta demande sera retirée.', 'Annuler la demande', true)) return;
    try { await db.annulerDemande(b.dataset.annuler); rendre(); } catch (e) { toast(e.message); }
  }));
}

async function nouvelleDemande() {
  const demain = addDays(today(), 1);
  const { action, form } = await modal({
    titre: 'Nouvelle demande',
    corps: `
      <div class="types">${['conges', 'repos', 'soiree', 'indispo', 'autre'].map((t, i) => `<label class="type-choix"><input type="radio" name="type" value="${t}" ${i === 0 ? 'checked' : ''}><span>${TYPES_DEMANDE[t].icone}<br>${TYPES_DEMANDE[t].label}</span></label>`).join('')}</div>
      <div class="row"><label>Du<input type="date" name="from" required min="${today()}" value="${demain}"></label><label id="lbl-to">Au<input type="date" name="to" required min="${today()}" value="${demain}"></label></div>
      <p class="muted small" id="aide-type"></p>
      <label>Message pour ton responsable (facultatif)<input name="motif" maxlength="300"></label>`,
    actions: [{ label: 'Annuler', value: 'cancel', submit: false }, { spacer: true }, { label: 'Envoyer la demande', value: 'ok', cls: 'primary' }],
    onOpen: f => {
      const aides = {
        conges: 'Congés payés : indique le premier et le dernier jour d\'absence.',
        repos: 'Jour off : une journée sans travail.',
        soiree: 'Soirée off : tu peux travailler en journée, mais pas après 18 h.',
        indispo: 'Indisponibilité : un empêchement (rendez-vous, cours…) à prendre en compte dans le planning.',
        autre: 'Autre absence : précise le motif dans le message.',
      };
      const maj = () => {
        const t = f.type.value;
        const unJour = t === 'repos' || t === 'soiree';
        $('#lbl-to', f).hidden = unJour;
        if (unJour || f.to.value < f.from.value) f.to.value = f.from.value;
        $('#aide-type', f).textContent = aides[t];
      };
      f.addEventListener('change', maj); f.from.addEventListener('input', maj); maj();
      f.valider = () => (f.to.value < f.from.value ? 'La date de fin est avant la date de début.' : '');
    },
  });
  if (action !== 'ok') return;
  try {
    await db.creerDemande(form.type.value, form.from.value, form.to.value, form.motif.value.trim());
    toast('Demande envoyée à ton responsable.');
    rendre();
  } catch (e) { toast(e.message); }
}

// ================================================================ COMPTE
async function vueCompte(v) {
  const m = S.moi;
  const lundi = mondayOf(today());
  const pts = await db.mesPointages(lundi, addDays(lundi, 6)).catch(() => []);
  const heure = iso => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const duree = p => (p.end_at ? Math.max(0, (new Date(p.end_at) - new Date(p.start_at)) / 60000 - (p.pause || 0)) : 0);
  v.innerHTML = `
    <h2>Mon compte</h2>
    <div class="card"><p><strong>${esc(m.prenom)} ${esc(m.nom || '')}</strong><br><span class="muted">${POSTES[m.poste] || ''} · ${esc(m.contrat)}${m.contrat !== 'extra' ? ` · ${Number(m.heures)} h/semaine` : ''}</span></p>
      <p class="small">Identifiant : <strong>${esc(m.login)}</strong><br>Solde de congés payés : <strong>${Number(m.conges_solde)} jour(s)</strong></p>
      <div class="boutons"><button class="btn" id="btn-mdp">Changer mon mot de passe</button><button class="btn" id="btn-logout">Se déconnecter</button></div></div>
    <div class="card"><h3>Mon code pointeuse</h3>
      <p class="small">Le pointage se fait uniquement sur la tablette de l'établissement, avec ton code personnel à 4 chiffres. Ne le donne à personne.</p>
      <p>${m.code_pointeuse ? '<span class="pill ok">Code défini</span>' : '<span class="pill attente">Pas encore de code : crée-le pour pouvoir pointer</span>'}</p>
      <button class="btn ${m.code_pointeuse ? '' : 'primary'}" id="btn-pin">${m.code_pointeuse ? 'Changer mon code' : 'Créer mon code'}</button></div>
    <div class="card"><h3>Mes heures pointées cette semaine · ${fmtH(pts.reduce((t, p) => t + duree(p), 0))}</h3>
      <ul class="pt-liste">${pts.length ? pts.map(p => `<li><span>${fmtDayLong(p.day)}</span><span>${heure(p.start_at)} – ${p.end_at ? heure(p.end_at) : 'en cours'}</span><strong>${p.end_at ? fmtH(duree(p)) : ''}</strong></li>`).join('') : '<li class="muted">Aucun pointage cette semaine.</li>'}</ul>
      <p class="muted small">Une erreur ? Signale-la à ton responsable, il peut corriger.</p></div>
    <div class="card"><h3>Installer l'appli</h3><p class="small">Sur iPhone : ouvre ${esc(CONFIG.appUrl)} dans Safari, puis Partager → « Sur l'écran d'accueil ». Sur Android : menu de Chrome → « Installer l'application ». Connecte-toi une fois dans l'appli installée : tu resteras connecté.</p></div>
    <div class="card"><h3>Tes données</h3><p class="small">${esc(CONFIG.etablissement)} utilise Schedule pour organiser les plannings, suivre le temps de travail et préparer la paie. Sont enregistrés : ton identité, ton poste, ton contrat, tes horaires prévus et pointés, tes demandes d'absence. Le pointage se fait sur la tablette de l'établissement, sans géolocalisation ni photo. Ton code pointeuse est enregistré sous forme chiffrée. Données hébergées en France. Tu peux demander à ton employeur l'accès à tes données ou leur rectification.</p></div>`;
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
