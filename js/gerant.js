// Espace gérant : planning, demandes, équipe, heures, réglages.
import { CONFIG } from './config.js';
import { db } from './data.js';
import { controlerSemaine, niveauMax, LIBELLE_ABS } from './rules.js';
import { onglets, badge, deconnexion, changerMdp, menuLogo, ouvrirEspace, aideInstallation, abonnementActuel, appliquerEtablissement } from './app.js';
import { aVerifier, $, $$, esc, toast, modal, confirmer, POSTES, CONTRATS, TYPES_DEMANDE, STATUTS, EVENEMENTS_FAMILIAUX, INTITULES, libellePoste, NIVEAUX } from './ui.js';
import {
  JOURS, JOURS_COURTS, addDays, mondayOf, today, weekDays, fmtDay, fmtDayLong, fmtWeek,
  fmtH, fmtHeure, shiftMinutes, shiftSpan, fromISO, toISO,
} from './dates.js';
import { tauxHoraire, semaineSalarie, joursPresents, repartir, nonPayee, coutEmployeur, euros } from './cout.js';
import { compteurs, retardsJour, minutesJour, ouvrable, valeurRepas, CONTINGENT_HCR, ancienneteMois, joursFeries } from './compteurs.js';

const seuilRetard = () => Number(S.reglages?.seuil_retard) || 15;
import { pauseAuto, textePauses } from './pauses.js';
import { vueRegistre, ouvrirFicheAdmin } from './registre.js';
import { conseillerPlanning } from './copilote-conseils.js';
import { preparer, prevoir, attendu, ventesPeriode, repartirObjectif, joursOuverts, temps, TEMPS } from './copilote-calculs.js';
import { autour, aVenir, CONNU_JUSQUAU } from './evenements.js';
import { bandeauGps, couleurJour } from './gps.js';
import { memo } from './memo.js';
import { apercuImpression } from './miseEnPage.js';
import { imagePlanning } from './planningImage.js';
import { ouvrirDossier } from './dossier.js';
import { REGLES_VERIFIEES, MINIMA_DATE, repereDe, tauxMinimum, libelleQualif } from './hcr.js';
import { BASES_HORAIRES, detailSalaire, tauxDepuisBrut, contingent, tableauSalaire, euros as eur, cotisationMutuelle, paieMois } from './salaire.js';
import { carteMutuelle } from './mutuelle.js';
import { coffreAdmin, coffreEmploye, assistantTese, imprimerTese } from './coffre.js';
import { initAlertes, allerVers, carteAlertes, ouvrirAlertes } from './alertes.js';

const S = {
  user: null,
  week: mondayOf(today()),
  employees: [],
  shifts: [],
  published: null,
  absences: [],    // demandes acceptées qui touchent la période chargée
  enAttente: [],
  vue: 'planning',
  reglages: { taux_charges: 30 },
};

export async function lancer(user, profil) {
  S.user = user;
  S.niveau = profil?.niveau || 'proprietaire';
  S.admin = S.niveau === 'proprietaire' || S.niveau === 'admin';
  S.moiId = profil?.employe?.id || null;
  $('#titre-app').textContent = S.admin ? 'Schedule' : 'Schedule · Manager';
  const tabs = [
    { id: 'planning', icone: '📅', label: 'Planning' },
    { id: 'demandes', icone: '📨', label: 'Demandes' },
    { id: 'equipe', icone: '👥', label: 'Équipe' },
    { id: 'heures', icone: '⏱️', label: 'Heures' },
    ...(S.admin ? [{ id: 'registre', icone: '📒', label: 'Registre' }, { id: 'reglages', icone: '⚙️', label: 'Réglages' }] : []),
  ];
  const aller = onglets(tabs, vue => { S.vue = vue; rendre(); });
  menuLogo([
    { icone: '📅', label: 'Planning de cette semaine', action: () => { S.week = mondayOf(today()); aller('planning'); } },
    { icone: '📤', label: 'Envoyer le planning à l\'équipe', action: async () => { if (S.vue !== 'planning') { aller('planning'); await new Promise(r => setTimeout(r, 400)); } envoyerPlanning(); } },
    { icone: '🖨️', label: 'Imprimer le planning (affichage)', action: async () => { if (S.vue !== 'planning') { aller('planning'); await new Promise(r => setTimeout(r, 400)); } imprimer(); } },
    { icone: '✍️', label: 'Relevés d\'heures (imprimer, faire signer)', action: () => ouvrirReleves() },
    { separateur: true },
    { icone: '🔔', label: 'Alertes', action: ouvrirAlertes },
    { icone: '📨', label: 'Demandes à traiter', action: () => aller('demandes') },
    { icone: '⏱️', label: 'Pointages et heures', action: () => aller('heures') },
    { icone: '👥', label: 'Équipe', action: () => aller('equipe') },
    ...(S.admin ? [{ icone: '🎉', label: 'Jours fériés chômés', action: async () => {
      const an = Number(today().slice(0, 4));
      const encours = await db.feries(an).catch(() => null);
      ouvrirFeries(!encours ? an : (rappelFeriesAnnee() || an));
    } }] : []),
    ...(S.admin ? [{ icone: '🏆', label: 'Primes de l\'équipe', action: () => { location.href = 'primes.html'; } }] : []),
    ...(S.admin ? [{ icone: '📒', label: 'Registre du personnel et DPAE', action: () => aller('registre') }] : []),
    ...(S.admin ? [{ icone: '🔒', label: 'Coffre-fort des fiches de paie', action: async () => { S.employees = await db.employees(); coffreAdmin(S.employees); } }] : []),
    ...(S.admin ? [{ icone: '⚙️', label: 'Réglages', action: () => aller('reglages') }] : []),
    { separateur: true },
    ...(profil?.employe ? [{ icone: '👤', label: 'Mon espace salarié', action: () => ouvrirEspace('perso') }] : []),
    { icone: '🔑', label: 'Changer mon mot de passe', action: changerMdp },
    { icone: '📲', label: 'Installer l\'appli sur mon téléphone', action: aideInstallation },
    { icone: '🚪', label: 'Se déconnecter', action: deconnexion, danger: true },
  ]);
  rafraichirBadge();
  bandeauAbonnement();
  S.reglagesPrets = db.reglages().then(r => { S.reglages = r; }).catch(() => {});   // attendus avant tout calcul du planning
  initAlertes({ admin: S.admin, aller });
  // Ouverture depuis une notification : aller directement à la bonne vue
  const vueInit = sessionStorage.getItem('schedule-vue-init');
  if (vueInit) { sessionStorage.removeItem('schedule-vue-init'); setTimeout(() => allerVers(vueInit), 300); }
  if (S.admin) verifierRappelFeries();
  // Mise à jour des demandes quand on revient sur l'appli
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') rafraichirBadge(); });
}

async function rafraichirBadge() {
  try { S.enAttente = await db.requestsATraiter(); badge('demandes', S.enAttente.length); } catch { /* hors ligne */ }
}

async function rendre() {
  const v = $('#vue');
  try {
    if (S.vue === 'planning') { await chargerPlanning(); vuePlanning(v); }
    if (S.vue === 'demandes') await vueDemandes(v);
    if (S.vue === 'equipe') { S.employees = await db.employees(); vueEquipe(v); }
    if (S.vue === 'heures') await vueHeures(v);
    if (S.vue === 'reglages') vueReglages(v);
    if (S.vue === 'registre') { S.employees = await db.employees(); await vueRegistre(v, S.employees); }
  } catch (e) { v.innerHTML = `<p class="erreur">Erreur : ${esc(e.message)}</p>`; }
}

const actifs = () => S.employees.filter(e => e.active);
const nomCourt = e => `${e.first_name}${e.last_name ? ` ${e.last_name[0]}.` : ''}`;
const empById = id => S.employees.find(e => e.id === id);

// ================================================================ PLANNING
async function chargerPlanning() {
  const from = addDays(S.week, -84), to = addDays(S.week, 13);
  const [emps, shifts, pubs, abs] = await Promise.all([
    db.employees(), db.shifts(from, to), db.published(S.week, S.week), db.requests(addDays(S.week, -7), addDays(S.week, 13)),
  ]);
  S.employees = emps; S.shifts = shifts; S.published = pubs[0] || null;
  S.absences = abs.filter(r => r.status === 'acceptee');
  S.feriesChomes = await chargerChomes([S.week.slice(0, 4), addDays(S.week, 6).slice(0, 4)]);
  S.demandesSemaine = abs.filter(r => r.status === 'attente');
  await S.reglagesPrets;
  S.registre = S.admin ? await db.presences().catch(() => []) : [];
  await chargerCopilote();
  S.meteo = await db.copiloteMeteoJours(S.week, addDays(S.week, 6)).catch(() => null);   // null : script v27 pas encore lancé
  [S.horairesTypes, S.joursInfos] = await Promise.all([db.horairesRestaurant().catch(() => null), db.planningJours(S.week, addDays(S.week, 6)).catch(() => null)]);
}

// ================================================================ Horaires du restaurant et commentaires du jour (lignes du haut du planning)
const jourSemaine = d => { const n = new Date(d + 'T12:00').getDay(); return n === 0 ? 7 : n; };
const NOMS_JOURS_PLURIEL = { 1: 'lundis', 2: 'mardis', 3: 'mercredis', 4: 'jeudis', 5: 'vendredis', 6: 'samedis', 7: 'dimanches' };
const infosActives = () => S.horairesTypes != null && S.joursInfos != null;
// Horaires affichés pour un jour : ceux du jour s'ils ont été changés, sinon les horaires habituels ; « Fermé » un férié chômé
function horairesDu(d) {
  const propre = S.joursInfos?.[d]?.horaires || '';
  if (propre) return { texte: propre, change: true };
  if (S.feriesChomes?.[d]) return { texte: 'Fermé', change: false };
  return { texte: S.horairesTypes?.[jourSemaine(d)] || '', change: false };
}
const commentaireDu = d => S.joursInfos?.[d]?.commentaire || '';

function lignesInfos(jours, auj) {
  if (!infosActives()) return `<tbody class="infos-jours">${lignesAutour(jours)}${ligneMeteo(jours, auj)}</tbody>`;
  const cell = (d, contenu, champ) => `<td class="info-jour info-${champ} ${d === auj ? 'today' : ''}" data-day="${d}">${contenu}</td>`;
  return `<tbody class="infos-jours">
    <tr class="ligne-horaires"><th class="emp"><div class="emp-nom">🕐 Restaurant</div><div class="emp-meta">Horaires d'ouverture</div></th>${jours.map(d => {
      const h = horairesDu(d);
      return cell(d, h.texte ? `<span class="${h.change ? 'change' : ''}" title="${h.change ? 'Horaires changés pour ce jour' : 'Horaires habituels'}">${esc(h.texte)}</span>` : '<span class="ajout-info">+ horaires</span>', 'horaires');
    }).join('')}<td></td></tr>
    <tr class="ligne-commentaire"><th class="emp"><div class="emp-nom">📝 Infos du jour</div><div class="emp-meta">Événements, fêtes, groupes</div></th>${jours.map(d => {
      const c = commentaireDu(d);
      return cell(d, c ? `<span>${esc(c)}</span>` : '<span class="ajout-info">+</span>', 'commentaire');
    }).join('')}<td></td></tr>
    ${lignesAutour(jours)}${ligneMeteo(jours, auj)}
  </tbody>`;
}

async function ouvrirInfoJour(d) {
  const n = jourSemaine(d), type = S.horairesTypes?.[n] || '', propre = S.joursInfos?.[d]?.horaires || '';
  const { action, form } = await modal({
    titre: fmtDayLong(d),
    sousTitre: 'Lignes du haut du planning, visibles par l\'équipe quand la semaine est publiée.',
    corps: `<label>🕐 Horaires du restaurant ce jour-là
        <input name="horaires" maxlength="80" value="${esc(propre || type)}" placeholder="ex. 12h–14h30 · 19h–22h30, ou Fermé"></label>
      <label class="check"><input type="checkbox" name="habituel" ${!propre ? 'checked' : ''}> Ce sont les horaires habituels de tous les ${NOMS_JOURS_PLURIEL[n]}</label>
      <p class="muted small">${type ? `Horaires habituels des ${NOMS_JOURS_PLURIEL[n]} : ${esc(type)}.` : `Pas encore d'horaires habituels pour les ${NOMS_JOURS_PLURIEL[n]}.`} Décoche la case pour changer seulement ce jour (fermeture exceptionnelle, ouverture en continu…).</p>
      <label>📝 Infos du jour (événement, fête, groupe…)
        <textarea name="commentaire" maxlength="300" rows="3" placeholder="ex. Groupe de 25 à 20h · Fête de la musique · Match au bar">${esc(commentaireDu(d))}</textarea></label>
      <p class="muted small">Évite d'écrire le nom des clients : « Groupe de 12, anniversaire » suffit.</p>`,
    actions: [{ label: 'Annuler', value: 'cancel', submit: false }, { label: 'Enregistrer', value: 'ok', cls: 'primary' }],
  });
  if (action !== 'ok') return;
  const horaires = form.horaires.value.trim(), commentaire = form.commentaire.value.trim();
  try {
    let propreNouveau = horaires;
    if (form.habituel.checked) { if (horaires !== type) { await db.saveHoraireType(n, horaires); S.horairesTypes[n] = horaires; } propreNouveau = ''; }
    else if (horaires === type) propreNouveau = '';
    const r = await db.savePlanningJour(d, propreNouveau, commentaire);
    if (r) S.joursInfos[d] = r; else delete S.joursInfos[d];
    toast('Enregistré');
    rendre();
  } catch (e) { toast('Erreur : ' + e.message); }
}

function analyser() {
  const res = {};
  for (const e of S.employees) {
    res[e.id] = controlerSemaine(e, S.shifts.filter(s => s.employee_id === e.id), S.week, S.absences.filter(a => a.employee_id === e.id));
    for (const sh of S.shifts.filter(x => x.employee_id === e.id && S.feriesChomes?.[x.day] && x.day >= S.week && x.day <= addDays(S.week, 6))) {
      if (!res[e.id].issues.some(i => i.day === sh.day && i.ferie)) res[e.id].issues.push({ level: 'warn', day: sh.day, ferie: true, msg: `${fmtDayLong(sh.day)} : ${S.feriesChomes[sh.day]}, jour férié chômé (établissement fermé).` });
    }
  }
  return res;
}

function vuePlanning(v) {
  const jours = weekDays(S.week), fin = jours[6], auj = today();
  const emps = trierParGroupe(S.employees.filter(e => e.active || S.shifts.some(s => s.employee_id === e.id && s.day >= S.week && s.day <= fin)));
  const analyse = analyser();
  const pub = S.published;
  const conseil = conseilSemaine(emps, jours);
  v.innerHTML = `
    <div class="weekbar">
      <button class="icon-btn" data-nav="-7" aria-label="Semaine précédente">‹</button>
      <div class="weektitle"><strong>Semaine ${fmtWeek(S.week)}</strong>
        <span class="statut ${pub ? 'publie' : 'brouillon'}">${pub ? `Publiée le ${new Date(pub.published_at).toLocaleDateString('fr-FR')} à ${new Date(pub.published_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : 'Brouillon : pas encore visible par l\'équipe'}</span></div>
      <button class="icon-btn" data-nav="7" aria-label="Semaine suivante">›</button>
    </div>
    <div class="actions">
      <button class="btn" data-act="auj">Cette semaine</button>
      <button class="btn" data-act="copier">Copier la semaine précédente</button>
      <button class="btn" data-act="imprimer">Imprimer / affichage</button>
      <button class="btn" data-act="envoyer">Envoyer à l'équipe</button>
      <button class="btn primary" data-act="publier">${pub ? 'Republier' : 'Publier'}</button>
    </div>
    ${S.admin ? bandeauGps(S.gps, Number(charges().tva) || 0) : ''}
    ${pub ? '<div class="note">Semaine publiée : tes modifications sont visibles tout de suite par l\'équipe. Préviens les salariés concernés de tout changement et respecte les délais de prévenance (7 jours ouvrés pour un temps partiel, sauf accord prévoyant moins).</div>' : ''}
    ${S.rappelFeries ? `<div class="note">🎉 Choisis les jours fériés chômés de ${S.rappelFeries} et préviens l'équipe (à faire au plus tard le 15 décembre). <a href="#" data-act="feries">Les choisir</a></div>` : ''}
    ${feriesSansChoix(jours).length ? `<div class="note">🎉 ${feriesSansChoix(jours).map(x => `${esc(x.nom)} (${fmtDayLong(x.d)})`).join(', ')} : les jours fériés chômés de ${[...new Set(feriesSansChoix(jours).map(x => x.d.slice(0, 4)))].join(' et ')} ne sont pas encore choisis, ce jour apparaît donc comme un jour normal. ${S.admin ? '<a href="#" data-act="feries-semaine">Les choisir</a>' : 'Demande à un administrateur de les choisir.'}</div>` : ''}
    ${S.demandesSemaine?.length ? `<div class="note info-note">📨 ${S.demandesSemaine.length} demande(s) en attente sur cette période, <a href="#" data-act="voir-demandes">les traiter</a>.</div>` : ''}
    ${emps.length ? noteCopilote(conseil) : ''}
    ${prochainsAutour()}
    <div class="grid-wrap"><table class="grid">${emps.length ? grille(emps, jours, analyse, auj, conseil) : '<tbody><tr><td class="vide">Commence par ajouter ton équipe dans l\'onglet <strong>Équipe</strong>.</td></tr></tbody>'}</table></div>
    ${!infosActives() && S.admin ? '<div class="note">🕐 Pour afficher les horaires du restaurant et les infos du jour en haut du planning, exécute une fois <code>supabase/v17.sql</code> dans Supabase › SQL Editor.</div>' : ''}
    <p class="muted small aide">Touche une case pour ajouter un créneau ou une coupure, ou poser une absence. Touche les lignes du haut pour les horaires du restaurant et les infos du jour.</p>
    <div class="controles">${controles(emps, analyse)}</div>`;

  $$('[data-nav]', v).forEach(b => b.addEventListener('click', () => { S.week = addDays(S.week, Number(b.dataset.nav)); rendre(); }));
  $('[data-act=auj]', v).addEventListener('click', () => { S.week = mondayOf(today()); rendre(); });
  $('[data-act=copier]', v).addEventListener('click', copierSemaine);
  $('[data-act=imprimer]', v).addEventListener('click', () => imprimer());
  $('[data-act=envoyer]', v).addEventListener('click', envoyerPlanning);
  $('[data-act=publier]', v).addEventListener('click', publier);
  $('[data-act=feries]', v)?.addEventListener('click', ev => { ev.preventDefault(); ouvrirFeries(S.rappelFeries); });
  $('[data-act=feries-semaine]', v)?.addEventListener('click', ev => { ev.preventDefault(); ouvrirFeries(Number(feriesSansChoix(jours)[0].d.slice(0, 4))); });
  $('[data-act=voir-demandes]', v)?.addEventListener('click', ev => { ev.preventDefault(); $('#tabs button[data-vue=demandes]').click(); });
  $$('td.info-jour', v).forEach(td => td.addEventListener('click', () => ouvrirInfoJour(td.dataset.day)));
  $$('td.cell', v).forEach(td => td.addEventListener('click', ev => {
    const chip = ev.target.closest('.chip');
    if (chip) return ouvrirShift(S.shifts.find(s => s.id === chip.dataset.shift));
    const abs = ev.target.closest('.abs');
    if (abs) return ouvrirAbsenceExistante(abs.dataset.req);
    ouvrirShift({ employee_id: td.dataset.emp, day: td.dataset.day });
  }));
}

// ---------------------------------------------------------------- Conseils du Copilote (gérant et administrateurs)
// Facultatif : sans le script v27, sans ventes ou sans réponse rapide, le planning s'affiche comme avant.
async function chargerCopilote(jusqua = null) {
  const fin = jusqua || toISO(new Date(fromISO(addDays(S.week, 6)).getFullYear(), fromISO(addDays(S.week, 6)).getMonth() + 1, 0));   // mois entier : les charges sont réparties sur ses jours ouverts
  if (!S.admin || (S.copilote && S.copilote.jusqua >= fin && Date.now() - S.copilote.le < 600000)) return;
  let tard = false;
  const lire = db.copiloteDonnees(addDays(fin, -850), fin).then(d => ({ le: Date.now(), jusqua: fin, regle: d.reglages?.valide === true, jours: d.jours, tva: d.tva, R: { seuil_equipe: 35, heures_min: 16, ...(d.reglages?.valide ? d.reglages : {}) }, P: preparer(d.jours, today()) })).catch(() => null);
  db.gpsEtat().then(g => { const neuf = !S.gps; S.gps = g; if (neuf && g?.annee && S.vue === 'planning' && !document.querySelector('dialog[open], .modal')) vuePlanning($('#vue')); }).catch(() => { /* script v29 pas encore lancé : planning comme avant */ });
  S.copilote = await Promise.race([lire, new Promise(r => setTimeout(() => { tard = true; r(null); }, 5000))]);
  // Réponse lente : on redessine à l'arrivée, sans laisser de chiffres calculés sans elle
  if (tard) lire.then(r => { if (r) { S.copilote = r; if (S.vue === 'planning' && !document.querySelector('dialog[open], .modal')) vuePlanning($('#vue')); } });
}
const jourFerme = d => !!S.feriesChomes?.[d] || S.copilote?.P.J.get(d)?.ferme === true;
// Charges et taux : une seule source, les Réglages du Copilote dès qu'ils sont enregistrés, sinon ceux de Schedule
function charges() {
  const r = S.reglages, c = S.copilote, tva = c?.tva?.taux != null ? { tva: Number(c.tva.taux), tvaSource: c.tva.source } : { tva: Number(r.tva_moyenne) || 0, tvaSource: 'Schedule › Réglages' };
  return c?.regle ? { ...tva, fixes: ['loyer', 'fonctionnement', 'remuneration', 'prets'].reduce((t, k) => t + Number(c.R[k] || 0), 0), variables: Number(c.R.cout_matiere) + Number(c.R.frais_carte), source: 'Copilote › Réglages', copilote: true }
    : { ...tva, fixes: Number(r.charges_fixes) || 0, variables: (Number(r.taux_matiere) || 0) + (Number(r.taux_variables) || 0), source: 'Schedule › Réglages' };
}
const absencesDe = id => S.absences.filter(a => a.employee_id === id);
// Coût prévu de chaque salarié sur la semaine affichée, et sa répartition par jour (heures du planning)
function coutsPlanning(emps, jours) {
  const min = Object.fromEntries(emps.map(e => [e.id, Object.fromEntries(jours.map(d => [d, S.shifts.filter(s => s.employee_id === e.id && s.day === d).reduce((t, s) => t + shiftMinutes(s), 0)]))]));
  const travail = jours.filter(d => emps.some(e => min[e.id][d] > 0)), C = { par: {}, jours: Object.fromEntries(jours.map(d => [d, 0])), total: 0 };
  for (const e of emps) {
    if (!tauxHoraire(e)) continue;
    const cout = coutEmployeur(semaineSalarie(e, jours, min[e.id], absencesDe(e.id), S.registre).brut, S.reglages.taux_charges);
    C.par[e.id] = cout; C.total += cout;
    for (const [d, x] of Object.entries(repartir(cout, jours, min[e.id], travail))) C.jours[d] += x;
  }
  return C;
}
function conseilSemaine(emps, jours) {
  if (!S.admin || !S.copilote || jours[6] < today()) return null;
  const eq = emps.filter(e => e.role !== 'direction'), min = (d, l = eq) => S.shifts.filter(s => s.day === d && l.some(e => e.id === s.employee_id)).reduce((t, s) => t + shiftMinutes(s), 0) / 60;
  let cout = 0, h = 0, contrats = 0;
  for (const e of eq.filter(x => x.active && x.contract !== 'extra' && Number(x.weekly_hours) > 0)) {
    const w = Number(e.weekly_hours), abs = jours.filter(d => absencesDu(e.id, d).some(a => !['soiree', 'indispo', 'repos'].includes(a.type))).length, la = joursPresents(e, jours, 0, S.registre) / 7;
    if (!la) continue;
    contrats += w * la * Math.max(0, 1 - abs / 5);
    if (tauxHoraire(e)) { cout += coutEmployeur((Number(e.salaire_brut) || 0) * 12 / 52, S.reglages.taux_charges); h += w; }
  }
  const vises = repartirObjectif(S.copilote.P, jours);   // total calé sur l'objectif de l'année, répartition selon les habitudes et la météo
  const lignes = jours.map((d, i) => { const p = prevoir(S.copilote.P, d), x = S.copilote.P.J.get(d); return { d, prev: vises[i], reel: x?.v != null, p, m: x?.m, ferme: p.methode === 'ferme' || jourFerme(d), heures: min(d), salle: min(d, eq.filter(e => e.role === 'salle')), cuisine: min(d, eq.filter(e => e.role === 'cuisine')) }; });
  return conseillerPlanning({ jours: lignes, coutHeure: h ? cout / h : 0, contrats, seuil: Number(S.copilote.R.seuil_equipe), minimum: Number(S.copilote.R.heures_min) });
}
// Une ligne de montants : TTC en grand (comme sur la caisse), HT dessous. Les totaux sont la somme des jours affichés.
function ligneTtcHt(cls, titre, aide, jours, ht, tva, vide, marque = () => '') {
  const H = jours.map(d => (ht[d] > 0 ? Math.round(ht[d]) : null)), T = H.map(x => (x == null ? null : Math.round(x * (1 + tva / 100)))), som = l => l.reduce((a, x) => a + (x || 0), 0);
  const cell = (t, h) => `<strong>${euros(t)}</strong> <small>TTC</small><div class="ht">${euros(h)} HT</div>`;
  return `<tr class="${cls}"><th class="emp">${titre}<div class="emp-meta">${aide}</div></th>${jours.map((d, i) => `<td>${H[i] == null ? `<span class="muted">${vide(d)}</span>` : `${marque(d)} ${cell(T[i], H[i])}`}</td>`).join('')}<td>${som(H) ? cell(som(T), som(H)) : '—'}</td></tr>`;
}
function ligneCopilote(c) {
  return `<tr class="ligne-copilote"><th class="emp">◎ Heures conseillées${memo('heures_conseillees')}<div class="emp-meta">selon les ventes ci-dessus, hors direction</div></th>${c.jours.map(j => {
    if (j.ferme) return `<td><span class="muted">fermé</span>${j.heures ? '<div class="cp-plus">équipe prévue</div>' : ''}</td>`;
    if (j.conseil == null) return '<td><span class="muted">—</span></td>';
    return `<td><strong>${j.conseil} h</strong>${!j.heures ? '' : j.ecart ? `<div class="${j.ecart > 0 ? 'cp-plus' : 'cp-moins'}">${j.ecart > 0 ? `${j.ecart} h en trop` : `${-j.ecart} h en moins`}</div>` : '<div class="cp-ok">✓ bien</div>'}</td>`;
  }).join('')}<td><strong>${c.total} h</strong></td></tr>`;
}
// Météo du jour, tout en haut du planning
// Vacances, fêtes et grands événements : les jours qui se suivent avec le même contenu sont réunis
const LIEU = CONFIG.commercial ? '' : 'lyon';
function lignesAutour(jours) {
  const A = jours.map(d => autour(d, LIEU));
  const ligne = (cls, titre, aide, textes) => {
    if (!textes.some(Boolean)) return '';
    let h = '', i = 0;
    while (i < textes.length) { let n = 1; while (i + n < textes.length && textes[i + n] === textes[i]) n++; h += `<td colspan="${n}">${textes[i] ? `<div class="au-seg">${textes[i]}</div>` : ''}</td>`; i += n; }
    return `<tr class="ligne-autour ${cls}"><th class="emp"><div class="emp-nom">${titre}</div><div class="emp-meta">${aide}</div></th>${h}<td></td></tr>`;
  };
  return ligne('au-vac', '🏖️ Vacances', 'Zone A, et autres zones', A.map(a => [a.vacances ? `<strong>${esc(a.vacances.nom)}</strong>` : '', a.ailleurs.length ? `<small>${a.vacances ? 'aussi ' : ''}zone${a.ailleurs.length > 1 ? 's' : ''} ${a.ailleurs.join(' et ')}</small>` : ''].filter(Boolean).join(' ')))
    + ligne('au-fete', '🎉 Autour de toi', 'Fêtes et événements', A.map(a => a.jour.map(x => `<span class="au-ev ${x.fort ? 'fort' : ''}" title="${esc([x.lieu, x.note].filter(Boolean).join(' · '))}">${x.icone} ${esc(x.nom)}</span>`).join('')));
}
function prochainsAutour() {
  const L = aVenir(today(), 60, LIEU), j = d => fromISO(d).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  if (!L.length) return '';
  return `<details class="note au-liste"><summary>📆 Les 2 prochains mois autour de toi <b>${L.length}</b></summary><ul>${L.map(x => `<li><span>${x.debut === x.fin ? j(x.debut) : `${j(x.debut)} au ${j(x.fin)}`}</span><strong>${x.icone} ${esc(x.nom)}</strong>${x.fort ? ' <em>souvent plus de monde</em>' : ''}${x.lieu || x.note ? `<small>${esc([x.lieu, x.note].filter(Boolean).join(' · '))}</small>` : ''}</li>`).join('')}</ul>
    <p class="small muted">Vacances : calendrier officiel, connu jusqu'à l'été ${CONNU_JUSQUAU.slice(0, 4)}. Événements : agenda de l'office du tourisme et des salles, relevé en décembre 2026 ; vérifie les dates avant d'organiser ton équipe. Pour en ajouter un, touche « Infos du jour ».</p></details>`;
}
function ligneMeteo(jours, auj) {
  if (!S.meteo || (!S.meteo.active && !S.admin)) return '';
  const J = S.meteo.jours || {};
  if (!S.meteo.active) return `<tr class="ligne-meteo"><th class="emp"><div class="emp-nom">🌤️ Météo</div></th><td colspan="${jours.length + 1}"><a href="copilote.html">Activer la météo dans le Copilote</a> (gratuit)</td></tr>`;
  return `<tr class="ligne-meteo"><th class="emp"><div class="emp-nom">🌤️ Météo</div><div class="emp-meta">Prévue de 7 h à 22 h</div></th>${jours.map(d => {
    const m = J[d], T = m && TEMPS[temps(m)];
    return `<td class="${d === auj ? 'today' : ''}">${T ? `<span class="mt-i" title="${T.nom}">${T.icone}</span> <strong>${Math.round(m.t)}°</strong><div class="small">${m.p >= .5 ? `${Number(m.p).toLocaleString('fr-FR', { maximumFractionDigits: 0 })} mm de pluie` : 'sec'}</div>` : `<span class="muted small">${d > auj ? 'trop tôt' : '—'}</span>`}</td>`;
  }).join('')}<td></td></tr>`;
}
function noteCopilote(c) {
  if (!c) return '';
  const j = d => new Date(`${d}T12:00`).toLocaleDateString('fr-FR', { weekday: 'long' });
  const T = c.messages.map(m => ({
    deplacer: () => `Déplace environ ${m.heures} h de ${j(m.de)} vers ${j(m.vers)}.`,
    vide: () => `Personne au planning ${m.jours.map(j).join(', ')}. Si tu es fermé, décoche ce jour dans Copilote › Réglages.`,
    manque: () => `${j(m.d).replace(/^./, x => x.toUpperCase())} : personne en ${m.poste}.`,
    trop: () => `Environ ${m.heures} h de trop sur la semaine : réduis d'abord les extras.`,
    contrats: () => `Tes contrats dépassent de ${m.heures} h ce que ces ventes permettent. N'ajoute pas d'extra ; c'est une bonne semaine pour des congés demandés.`,
    extras: () => `Ces ventes permettent jusqu'à ${m.heures} h de plus que tes contrats.`,
  }[m.type]())).slice(0, 4);
  return `<div class="note note-copilote"><strong>◎ Copilote</strong>${T.length ? `<ul>${T.map(t => `<li>${t}</li>`).join('')}</ul>` : ' Ce planning colle bien aux ventes attendues.'}<span class="small">Un conseil, tu décides. Les règles de repos et de durée restent vérifiées en bas de page.</span></div>`;
}

function absencesDu(empId, day) {
  return S.absences.filter(a => a.employee_id === empId && day >= a.date_from && day <= a.date_to);
}

function grille(emps, jours, analyse, auj, conseil = null) {
  const couts = coutsPlanning(emps, jours);
  let h = '<thead><tr><th class="emp">Équipe</th>';
  jours.forEach((d, i) => { const f = S.feriesChomes?.[d]; h += `<th class="${d === auj ? 'today' : ''} ${f ? 'ferie' : ''}">${JOURS_COURTS[i]}<br>${fmtDay(d)}${f ? `<br><span class="ferie-tag">🎉 ${esc(f)} · fermé</span>` : ''}</th>`; });
  h += '<th>Total</th></tr></thead>' + lignesInfos(jours, auj) + '<tbody>';
  let groupe = null;
  for (const e of emps) {
    const a = analyse[e.id];
    if (e.role !== groupe) {
      groupe = e.role;
      const n = emps.filter(x => x.role === groupe).length;
      h += `<tr class="groupe g-${groupe}"><th colspan="${jours.length + 2}">${GROUPES[groupe]?.icone || ''} ${GROUPES[groupe]?.label || POSTES[groupe]} <span>${n} personne${n > 1 ? 's' : ''}</span></th></tr>`;
    }
    h += `<tr class="g-${e.role}"><th class="emp"><div class="emp-nom"><span class="pastille" style="background:${esc(e.color)}"></span>${esc(nomCourt(e))}</div><div class="emp-meta">${esc(libellePoste(e))} · ${CONTRATS[e.contract] || e.contract}${e.contract !== 'extra' && e.weekly_hours ? ` ${Number(e.weekly_hours)}h` : ''}${e.is_minor ? ' · mineur' : ''}</div></th>`;
    for (const d of jours) {
      const sh = S.shifts.filter(s => s.employee_id === e.id && s.day === d).sort((x, y) => shiftSpan(x).start - shiftSpan(y).start);
      const abs = absencesDu(e.id, d);
      const attente = (S.demandesSemaine || []).filter(r => r.employee_id === e.id && d >= r.date_from && d <= r.date_to);
      const niv = niveauMax(a.issues.filter(i => i.day === d));
      h += `<td class="cell ${niv === 'error' ? 'err' : niv === 'warn' ? 'warn' : ''} ${abs.some(x => x.type !== 'soiree') ? 'absent' : ''}" data-emp="${e.id}" data-day="${d}">`;
      for (const x of abs) h += `<span class="abs" data-req="${x.id}">${TYPES_DEMANDE[x.type].icone} ${TYPES_DEMANDE[x.type].court}</span>`;
      for (const x of attente) h += `<span class="abs attente" title="Demande en attente">⏳ ${TYPES_DEMANDE[x.type].court} ?</span>`;
      for (const s of sh) {
        h += `<span class="chip" data-shift="${s.id}" style="background:${esc(e.color)}">${fmtHeure(s.start)}–${fmtHeure(s.end)}<small>${fmtH(shiftMinutes(s))}${s.note ? ` · ${esc(s.note)}` : ''}</small>${s.pause ? `<small class="pause">☕ ${textePauses(s)}</small>` : ''}</span>`;
      }
      if (sh.length > 1) h += '<span class="coupure-tag">coupure</span>';
      h += `<div class="add ${sh.length || abs.length ? 'petit' : ''}" aria-label="Ajouter">+</div></td>`;
    }
    const niv = niveauMax(a.issues);
    let detail = '';
    if (e.contract !== 'extra' && a.hs.contrat) {
      const hs = [a.hs.sup10 && `${fmtH(a.hs.sup10)} à 10 %`, a.hs.sup20 && `${fmtH(a.hs.sup20)} à 20 %`, a.hs.sup50 && `${fmtH(a.hs.sup50)} à 50 %`].filter(Boolean);
      if (hs.length) detail = `<div class="muted">HS : ${hs.join(', ')}</div>`;
      else if (a.hs.complementaires) detail = `<div class="muted">${fmtH(a.hs.complementaires)} compl.</div>`;
    }
    const cout = couts.par[e.id] || 0;
    h += `<td class="total"><span class="etat ${niv}"></span><strong>${fmtH(a.total)}</strong>${e.contract !== 'extra' && a.hs.contrat ? ` / ${fmtH(a.hs.contrat)}` : ''}${detail}${cout ? `<div class="cout">≈ ${euros(cout)}</div>` : ''}</td></tr>`;
  }
  h += '</tbody><tfoot><tr><th class="emp">Présents</th>';
  for (const d of jours) {
    const parPoste = {};
    for (const s of S.shifts.filter(x => x.day === d)) {
      const e = empById(s.employee_id);
      if (e) (parPoste[e.role] = parPoste[e.role] || new Set()).add(e.id);
    }
    h += `<td>${Object.entries(parPoste).map(([r, set]) => `${POSTES[r]} ${set.size}`).join('<br>') || '—'}</td>`;
  }
  const totalSem = S.shifts.filter(s => s.day >= S.week && s.day <= jours[6]).reduce((t, s) => t + shiftMinutes(s), 0);
  const manquants = emps.filter(e => e.active && e.role !== 'direction' && !tauxHoraire(e)).length;
  h += `<td><strong>${fmtH(totalSem)}</strong></td></tr>`;
  if (S.admin) h += lignesArgent(emps, jours, couts, conseil, manquants);
  return h + '</tfoot>';
}

// Regroupement des lignes par équipe (salle, cuisine…)
const GROUPES = { direction: { label: 'Direction', icone: '🧭', ordre: 0 }, salle: { label: 'Salle', icone: '🍽️', ordre: 1 }, cuisine: { label: 'Cuisine', icone: '👨‍🍳', ordre: 2 }, autre: { label: 'Autres', icone: '•', ordre: 3 } };
function trierParGroupe(liste) {
  return liste.slice().sort((a, b) => (GROUPES[a.role]?.ordre ?? 9) - (GROUPES[b.role]?.ordre ?? 9) || a.first_name.localeCompare(b.first_name));
}

// Bas du planning (gérant et administrateurs) : ventes prévues, coût de l'équipe, point mort
function lignesArgent(emps, jours, couts, conseil, manquants) {
  const ch = charges(), P = S.copilote?.P, ferme = d => (jourFerme(d) ? 'fermé' : '—');
  const ventes = Object.fromEntries(jours.map(d => { return [d, P ? attendu(P, d).v : null]; })), taux = Number(ch.tva).toLocaleString('fr-FR');
  let h = '';
  // GPS : ce qu'il faut vendre (rattrapage compris), et la couleur des jours déjà vendus
  const G = S.gps?.annee ? new Map(S.gps.jours.map(x => [x.j, x])) : null, gps = d => { const x = G?.get(d); return x && (x.v ?? x.f ?? x.o); };
  if (G && jours.some(d => gps(d) > 0)) h += ligneTtcHt('ligne-ventes', `🧭 À vendre${memo('gps_jour')}`, 'ton GPS, rattrapage compris ; déjà vendu : 🟢 🟠 🔴', jours, Object.fromEntries(jours.map(d => [d, gps(d)])), ch.tva, ferme, d => couleurJour(G.get(d)));
  else if (jours.some(d => ventes[d] > 0)) {
    const noms = { vendu: 'déjà vendu', objectif: 'objectif de l\'année', prevision: 'prévision' }, sources = new Set(jours.filter(d => ventes[d] > 0).map(d => noms[attendu(P, d).source]));
    h += ligneTtcHt('ligne-ventes', sources.has(noms.objectif) ? 'Objectif de ventes' : sources.has(noms.prevision) ? 'Ventes prévues' : 'Ventes', `d'après : ${[...sources].join(', ')}`, jours, ventes, ch.tva, ferme);
  }
  if (conseil) h += ligneCopilote(conseil);
  const E = jours.map(d => Math.round(couts.jours[d])), tot = E.reduce((a, x) => a + x, 0);
  const seuil = Number(S.copilote?.R.seuil_equipe) || 35;
  const part = (c, v) => (v > 0 && c > 0 ? `<div class="taux ${etatTaux(c / v * 100, seuil)}">${pourcent(c / v * 100)}</div>` : '');
  // Le pourcentage de la semaine n'a de sens que si chaque jour où l'équipe travaille a des ventes prévues
  const complet = jours.every((d, i) => !E[i] || ventes[d] > 0);
  if (tot) h += `<tr class="ligne-cout"><th class="emp">Masse salariale${memo('masse_salariale')}<div class="emp-meta">salaires et charges, en % des ventes HT, repère ${seuil} %</div></th>${jours.map((d, i) => `<td>${E[i] ? `<strong>${euros(E[i])}</strong>${part(couts.jours[d], ventes[d])}` : '—'}</td>`).join('')}<td><strong>${euros(tot)}</strong>${complet ? part(couts.total, jours.reduce((a, d) => a + (ventes[d] || 0), 0)) : ''}</td></tr>`;
  const notes = [];
  if (manquants) notes.push(`⚠️ ${manquants} salaire${manquants > 1 ? 's' : ''} non renseigné${manquants > 1 ? 's' : ''} : le coût de l'équipe et le point mort sont trop bas.`);
  if (P) {
    const reste = jours.filter(d => attendu(P, d).source === 'objectif'), som = f => reste.reduce((t, d) => t + (f(d) || 0), 0), o = som(d => P.J.get(d).o), cap = som(d => P.J.get(d).cap ?? P.J.get(d).o);
    if (!reste.length && jours.some(d => attendu(P, d).source !== 'vendu' && !jourFerme(d))) notes.push('⚠️ Pas d\'objectif pour cette semaine : trace ta route dans <a href="copilote.html">Chiffres › GPS</a>. Les ventes et la masse salariale le suivront.');
    if (!G && cap > o * 1.02) notes.push(`Pour rattraper le retard du trimestre, il faudrait ${euros(cap)} HT sur ces jours au lieu de ${euros(o)}.`);
    const sur = reste.filter(d => ['deux', 'annee', 'recent'].includes(prevoir(P, d).methode)), pv = sur.reduce((t, d) => t + prevoir(P, d).v, 0), ov = sur.reduce((t, d) => t + P.J.get(d).o, 0), cv = sur.reduce((t, d) => t + couts.jours[d], 0);
    if (sur.length && pv > 0 && cv > 0 && pv < ov * .95) notes.push(`⚠️ À ton rythme actuel, ces jours feraient plutôt ${euros(pv)} HT au lieu de ${euros(ov)} : la masse salariale serait de ${pourcent(cv / pv * 100)}.`);
  }
  if (!ch.fixes) notes.push('⚠️ Point mort non affiché : renseigne d\'abord ton loyer et tes autres charges dans Copilote › Réglages.');
  else if (tot) {
    h += ligneTtcHt('point-mort', `Point mort${memo('point_mort')}`, 'ventes à faire pour ne rien perdre', jours, pointMort(jours, couts, ch), ch.tva, ferme);
    if (ch.copilote && Number(S.copilote.R.remuneration) > 0 && emps.some(e => e.role === 'direction' && couts.par[e.id])) notes.push('⚠️ Ta rémunération est peut-être comptée deux fois : dans Copilote › Réglages et dans une fiche salarié « Direction ».');
  }
  if (h) h += `<tr class="ligne-notes"><td colspan="${jours.length + 2}">${notes.map(n => `<div class="alerte-txt">${n}</div>`).join('')}TVA moyenne : ${taux} % (${esc(ch.tvaSource)}). Charges : ${ch.source}. Les salaires n'ont pas de TVA. Estimations, à faire valider par ton comptable.${S.meteo?.active ? ' Météo : <a href="https://api.met.no/" target="_blank" rel="noopener">MET Norway</a>, <a href="https://creativecommons.org/licenses/by/4.0/deed.fr" target="_blank" rel="noopener">CC BY 4.0</a>, résumée par jour.' : ''}</td></tr>`;
  return h;
}
// Même repère et mêmes couleurs que le Copilote
const etatTaux = (p, seuil) => (p <= seuil ? 'ok' : p <= seuil + 5 ? 'att' : 'ko');
const pourcent = p => `${(Math.round(p * 10) / 10).toLocaleString('fr-FR')} %`;
// Point mort HT d'un jour = (coût de l'équipe + charges fixes du jour) ÷ (1 − coût des produits − frais variables).
// Même calcul que le Copilote : les charges du mois sont réparties sur les jours ouverts du mois.
function pointMort(jours, couts, ch) {
  const marge = Math.max(.05, 1 - ch.variables / 100), ouverts = jours.filter(d => !jourFerme(d) && (S.copilote || couts.jours[d] > 0));
  const fixes = d => (S.copilote ? ch.fixes / Math.max(1, joursOuverts(S.copilote.jours, d.slice(0, 7))) : ch.fixes * 12 / 52 / (ouverts.length || 1));
  return Object.fromEntries(jours.map(d => [d, ouverts.includes(d) || couts.jours[d] > 0 ? (couts.jours[d] + (ouverts.includes(d) ? fixes(d) : 0)) / marge : 0]));
}

function controles(emps, analyse) {
  const blocs = emps.map(e => {
    const a = analyse[e.id];
    if (!a.issues.length) return '';
    return `<div class="ctrl-card"><h4><span class="etat ${niveauMax(a.issues)}"></span>${esc(e.first_name)} ${esc(e.last_name || '')}</h4><ul>${a.issues.map(i => `<li class="${i.level}">${esc(i.msg)}</li>`).join('')}</ul></div>`;
  }).join('');
  return blocs || (emps.length ? '<p class="ctrl-ok">✓ Aucun problème détecté sur cette semaine (durées, repos, pauses, coupures, absences).</p>' : '');
}

// ---------------------------------------------------------------- Créneau (avec coupure)
async function ouvrirShift(clic) {
  // Une journée en coupure s'édite en entier : service 1 = premier créneau, service 2 = le suivant
  let s = clic, autre = null;
  if (clic.id) {
    const duJour = S.shifts.filter(x => x.employee_id === clic.employee_id && x.day === clic.day).sort((a, b) => shiftSpan(a).start - shiftSpan(b).start);
    if (duJour.length >= 2) { s = duJour[0]; autre = duJour.find(x => x.id !== s.id && (x.id === clic.id || duJour.indexOf(x) === 1)); }
  }
  const e = empById(s.employee_id);
  const abs = absencesDu(s.employee_id, s.day);
  const dernier = JSON.parse(sessionStorage.getItem('dernier-creneau') || 'null');
  const base = s.id ? s : (dernier || CONFIG.creneaux[0]);
  const autresJours = weekDays(S.week).map((d, i) => d === s.day ? '' : `<label><input type="checkbox" name="rep" value="${d}">${JOURS_COURTS[i]}</label>`).join('');
  const { action, form } = await modal({
    titre: s.id ? 'Modifier le créneau' : 'Nouveau créneau',
    sousTitre: `${esc(e?.first_name || '')} · ${fmtDayLong(s.day)}`,
    corps: `
      ${abs.length ? `<div class="note">${abs.map(a => `${TYPES_DEMANDE[a.type].icone} ${TYPES_DEMANDE[a.type].label} accordé(e) ce jour-là.`).join('<br>')}</div>` : ''}
      <div class="presets">${CONFIG.creneaux.map((c, i) => `<button type="button" class="preset" data-i="${i}">${esc(c.label)}</button>`).join('')}</div>
      <fieldset class="seg"><legend>Horaires${autre ? ' · service 1' : ''}</legend>
        <div class="row">
          <label>Début<input type="time" name="start" required step="300" value="${base.start}"></label>
          <label>Fin<input type="time" name="end" required step="300" value="${base.end}"></label>
          <label>Pause (min)<input type="number" name="pause" min="0" max="240" step="5" value="${base.pause || 0}"></label>
        </div>
      </fieldset>
      <label class="check"><input type="checkbox" name="coupure" ${autre ? 'checked' : ''}> Horaire en coupure (2 services dans la journée)</label>
      <fieldset class="seg" id="seg2" ${autre ? '' : 'hidden'}><legend>Horaires · service 2</legend>
        <div class="row">
          <label>Début<input type="time" name="start2" step="300" value="${autre ? autre.start : '18:00'}"></label>
          <label>Fin<input type="time" name="end2" step="300" value="${autre ? autre.end : '23:00'}"></label>
          <label>Pause (min)<input type="number" name="pause2" min="0" max="240" step="5" value="${autre ? autre.pause || 0 : 0}"></label>
        </div>
      </fieldset>
      <label>Note<input type="text" name="note" maxlength="80" placeholder="ex. livraison, inventaire…" value="${esc(s.note || '')}"></label>
      <p class="small" id="pauses-info"></p>
      <p class="muted small" id="duree"></p>
      ${s.id ? '' : `<label class="check"><input type="checkbox" name="repeter"> Répéter les autres jours de la semaine</label><div class="jours-repeat" id="jours-rep" hidden>${autresJours}</div>`}`,
    actions: [
      ...(s.id ? [{ label: 'Supprimer', value: 'delete', cls: 'danger', submit: false }] : [{ label: 'Poser une absence', value: 'absence', cls: 'ghost', submit: false }]),
      { spacer: true },
      { label: 'Annuler', value: 'cancel', submit: false },
      { label: 'Enregistrer', value: 'ok', cls: 'primary' },
    ],
    onOpen: f => {
      const maj = () => {
        const seg = (a, b, p) => (a && b ? shiftMinutes({ day: s.day, start: a, end: b, pause: Number(p) || 0 }) : 0);
        const t1 = seg(f.start.value, f.end.value, f.pause.value);
        const t2 = f.coupure?.checked ? seg(f.start2.value, f.end2.value, f.pause2.value) : 0;
        $('#duree', f).textContent = `Temps de travail : ${fmtH(t1 + t2)}${f.end.value <= f.start.value ? ' · finit après minuit' : ''}`;
      };
      // Pause staff automatique (déjeuner 11h–11h30, dîner 18h–18h30) tant qu'elle n'est pas modifiée à la main
      let pauseManuelle = !!s.id, pause2Manuelle = !!autre;
      f.pause.addEventListener('input', () => { pauseManuelle = true; });
      f.pause2.addEventListener('input', () => { pause2Manuelle = true; });
      const auto = () => {
        if (!pauseManuelle && f.start.value && f.end.value) f.pause.value = pauseAuto(f.start.value, f.end.value);
        if (!pause2Manuelle && f.start2.value && f.end2.value) f.pause2.value = pauseAuto(f.start2.value, f.end2.value);
        const pa = textePauses({ start: f.start.value, end: f.end.value, pause: f.pause.value }, true);
        const pb = f.coupure.checked ? textePauses({ start: f.start2.value, end: f.end2.value, pause: f.pause2.value }, true) : '';
        $('#pauses-info', f).textContent = [pa, pb].filter(Boolean).length ? `Pause : ${[pa, pb].filter(Boolean).join(' · ')}` : '';
      };
      // Si on change les horaires, la pause staff est recalculée
      ['start', 'end'].forEach(n => f[n].addEventListener('input', () => { pauseManuelle = false; auto(); }));
      ['start2', 'end2'].forEach(n => f[n].addEventListener('input', () => { pause2Manuelle = false; auto(); }));
      f.addEventListener('input', auto); f.coupure.addEventListener('change', auto);
      f.addEventListener('input', maj);
      f.coupure?.addEventListener('change', () => { $('#seg2', f).hidden = !f.coupure.checked; maj(); });
      f.repeter?.addEventListener('change', () => { $('#jours-rep', f).hidden = !f.repeter.checked; });
      $$('.preset', f).forEach(b => b.addEventListener('click', () => {
        const c = CONFIG.creneaux[b.dataset.i];
        f.start.value = c.start; f.end.value = c.end; f.pause.value = pauseAuto(c.start, c.end);
        if (f.coupure) {
          f.coupure.checked = !!c.start2; $('#seg2', f).hidden = !c.start2;
          if (c.start2) { f.start2.value = c.start2; f.end2.value = c.end2; f.pause2.value = pauseAuto(c.start2, c.end2); }
        }
        pauseManuelle = false; pause2Manuelle = false;
        auto(); maj();
      }));
      f.valider = act => {
        if (act !== 'ok') return '';
        if (f.start.value === f.end.value) return 'Le début et la fin sont identiques.';
        if (f.coupure?.checked) {
          if (!f.start2.value || !f.end2.value) return 'Indique les horaires du 2e service.';
          const a = shiftSpan({ day: s.day, start: f.start.value, end: f.end.value });
          const b = shiftSpan({ day: s.day, start: f.start2.value, end: f.end2.value });
          if (b.start < a.end) return 'Le 2e service doit commencer après la fin du 1er.';
        }
        return '';
      };
      auto(); maj();
    },
  });

  try {
    if (action === 'absence') return poserAbsence(s.employee_id, s.day);
    if (action === 'delete') {
      for (const x of [s, autre].filter(Boolean)) await db.deleteShift(x.id);
      S.shifts = S.shifts.filter(x => x.id !== s.id && x.id !== autre?.id);
      return vuePlanning($('#vue'));
    }
    if (action !== 'ok') return;
    const f = form;
    const seg1 = { start: f.start.value, end: f.end.value, pause: Number(f.pause.value) || 0, note: f.note.value.trim() };
    sessionStorage.setItem('dernier-creneau', JSON.stringify(seg1));
    const saved = await db.saveShift({ ...s, ...seg1 });
    const i = S.shifts.findIndex(x => x.id === saved.id);
    if (i >= 0) S.shifts[i] = saved; else S.shifts.push(saved);
    const nouveaux = [];
    const seg2 = f.coupure?.checked ? { start: f.start2.value, end: f.end2.value, pause: Number(f.pause2.value) || 0, note: '' } : null;
    if (seg2 && autre) {
      const maj = await db.saveShift({ ...autre, ...seg2, note: autre.note || '' });
      S.shifts[S.shifts.findIndex(x => x.id === maj.id)] = maj;
    } else if (seg2) nouveaux.push({ employee_id: s.employee_id, day: s.day, ...seg2 });
    else if (autre) { await db.deleteShift(autre.id); S.shifts = S.shifts.filter(x => x.id !== autre.id); }
    if (f.repeter?.checked) {
      for (const day of $$('input[name=rep]:checked', f).map(x => x.value)) {
        nouveaux.push({ employee_id: s.employee_id, day, ...seg1 });
        if (seg2) nouveaux.push({ employee_id: s.employee_id, day, ...seg2 });
      }
    }
    S.shifts.push(...await db.insertShifts(nouveaux));
    vuePlanning($('#vue'));
  } catch (err) { toast(err.message); }
}

// ---------------------------------------------------------------- Absences posées par le gérant
const TYPES_GERANT = ['conges', 'sans_solde', 'repos', 'soiree', 'recuperation', 'indispo', 'maladie', 'at', 'maternite', 'paternite',
  'naissance', 'naissance_supp', 'parental', 'familial', 'enfant_malade', 'formation', 'injustifiee', 'autre'];

function optionsEvenements(sel) {
  return EVENEMENTS_FAMILIAUX.map(x => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${x.label} (${x.jours} j minimum)</option>`).join('');
}

async function poserAbsence(employeeId, jour, typeDefaut = 'conges') {
  const emps = actifs();
  const { action, form } = await modal({
    titre: 'Poser une absence',
    corps: `
      <label>Salarié<select name="emp">${emps.map(e => `<option value="${e.id}" ${e.id === employeeId ? 'selected' : ''}>${esc(e.first_name)} ${esc(e.last_name || '')}</option>`).join('')}</select></label>
      <label>Type<select name="type">${TYPES_GERANT.map(t => `<option value="${t}" ${t === typeDefaut ? 'selected' : ''}>${TYPES_DEMANDE[t].icone} ${TYPES_DEMANDE[t].label}</option>`).join('')}</select></label>
      <label id="lbl-evt" hidden>Événement<select name="sous_type">${optionsEvenements()}</select></label>
      <div class="row"><label>Du<input type="date" name="from" required value="${jour || today()}"></label><label>Au<input type="date" name="to" required value="${jour || today()}"></label></div>
      <div class="row">
        <label>Absence<select name="justifiee"><option value="">Non concerné</option><option value="true">Justifiée</option><option value="false">Injustifiée</option></select></label>
        <label id="lbl-jours">Jours de CP décomptés<input type="number" name="jours" min="0" max="62" step="0.5" value="0"></label>
      </div>
      <label>Justificatif (PDF ou photo, 5 Mo max., facultatif)<input type="file" name="fichier" accept="application/pdf,image/*"></label>
      <label>Commentaire<input name="motif" maxlength="300"></label>
      <p class="muted small" id="aide-abs"></p>`,
    actions: [{ label: 'Annuler', value: 'cancel', submit: false }, { spacer: true }, { label: 'Enregistrer', value: 'ok', cls: 'primary' }],
    onOpen: f => {
      const maj = () => {
        const t = f.type.value, def = TYPES_DEMANDE[t];
        $('#lbl-evt', f).hidden = t !== 'familial';
        $('#lbl-jours', f).hidden = t !== 'conges';
        if (t === 'conges') f.jours.value = joursOuvrables(f.from.value, f.to.value);
        if (t === 'injustifiee') f.justifiee.value = 'false';
        else if (def.justif && f.justifiee.value === '') f.justifiee.value = 'true';
        $('#aide-abs', f).textContent = t === 'familial' ? 'Durée minimale légale indiquée en jours ouvrables : ta convention collective peut prévoir davantage.'
          : t === 'maladie' || t === 'at' ? 'Pour un arrêt de travail, ne garde que le volet destiné à l\'employeur (sans motif médical).' : '';
      };
      f.addEventListener('change', maj); maj();
      f.valider = () => (f.to.value < f.from.value ? 'La date de fin est avant la date de début.' : '');
    },
  });
  if (action !== 'ok') return;
  try {
    const r = await db.createRequestGerant({
      employee_id: form.emp.value, type: form.type.value, date_from: form.from.value, date_to: form.to.value, motif: form.motif.value,
      sous_type: form.type.value === 'familial' ? form.sous_type.value : '',
      justifiee: form.justifiee.value === '' ? null : form.justifiee.value === 'true',
      jours_decomptes: form.type.value === 'conges' ? Number(form.jours.value) || 0 : 0,
    });
    if (form.fichier.files[0]) {
      const chemin = await db.envoyerJustificatif(r.id, form.fichier.files[0]);
      await db.majDemande(r.id, { justificatif: chemin });
    }
    toast('Absence enregistrée.');
    rendre();
  } catch (e) { toast(e.message); }
}

// Détail d'une absence : justificatif, justifiée ou non, annulation
async function ouvrirAbsenceExistante(id, liste = S.absences) {
  const a = liste.find(x => x.id === id);
  if (!a) return;
  const e = empById(a.employee_id);
  const evt = EVENEMENTS_FAMILIAUX.find(x => x.id === a.sous_type);
  const { action, form } = await modal({
    titre: `${TYPES_DEMANDE[a.type].icone} ${TYPES_DEMANDE[a.type].label}`,
    sousTitre: `${esc(e?.first_name || '')} · ${a.date_from === a.date_to ? fmtDayLong(a.date_from) : `du ${fmtDayLong(a.date_from)} au ${fmtDayLong(a.date_to)}`}`,
    corps: `${evt ? `<p class="small">${esc(evt.label)} · ${evt.jours} jour(s) ouvrable(s) minimum</p>` : ''}
      ${a.motif ? `<p class="small">Motif : ${esc(a.motif)}</p>` : ''}
      ${a.jours_decomptes ? `<p class="small">${a.jours_decomptes} jour(s) de congés payés décompté(s).</p>` : ''}
      <label>Absence<select name="justifiee"><option value="" ${a.justifiee == null ? 'selected' : ''}>Non concerné</option><option value="true" ${a.justifiee === true ? 'selected' : ''}>Justifiée</option><option value="false" ${a.justifiee === false ? 'selected' : ''}>Injustifiée</option></select></label>
      <p class="small">Justificatif : ${a.justificatif ? '<button type="button" class="btn" id="voir-justif">📎 Ouvrir</button>' : '<span class="muted">aucun</span>'}</p>
      <label>${a.justificatif ? 'Remplacer le justificatif' : 'Ajouter un justificatif'}<input type="file" name="fichier" accept="application/pdf,image/*"></label>`,
    actions: [{ label: 'Annuler l\'absence', value: 'delete', cls: 'danger', submit: false }, { spacer: true }, { label: 'Fermer', value: 'cancel', submit: false }, { label: 'Enregistrer', value: 'ok', cls: 'primary' }],
    onOpen: f => $('#voir-justif', f)?.addEventListener('click', () => ouvrirJustificatif(a.justificatif)),
  });
  try {
    if (action === 'delete') {
      if (!await confirmer('Annuler cette absence ?', `Elle disparaîtra du planning et des compteurs.${a.jours_decomptes ? ' Les jours de congés payés seront recrédités.' : ''} Pense à prévenir ${esc(e?.first_name || 'le salarié')}.`, 'Annuler l\'absence', true)) return;
      await db.decider(a.id, 'annulee', 'Annulée par le gérant', 0);
      toast('Absence annulée.');
      return rendre();
    }
    if (action !== 'ok') return;
    const champs = { justifiee: form.justifiee.value === '' ? null : form.justifiee.value === 'true', vu: true };
    if (form.fichier.files[0]) champs.justificatif = await db.envoyerJustificatif(a.id, form.fichier.files[0]);
    await db.majDemande(a.id, champs);
    toast('Absence mise à jour.');
    rendre();
  } catch (err) { toast(err.message); }
}

export async function ouvrirJustificatif(chemin) {
  const fen = window.open('', '_blank');
  try { const url = await db.lienJustificatif(chemin); if (fen) fen.location = url; else location.href = url; }
  catch (e) { fen?.close(); toast(e.message); }
}

// Jours ouvrables (lundi à samedi) entre deux dates, hors 1er mai
function joursOuvrables(from, to) {
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (ouvrable(d)) n++;
  }
  return n;
}

async function copierSemaine() {
  const prev = addDays(S.week, -7), fin = addDays(S.week, 6);
  const source = S.shifts.filter(s => s.day >= prev && s.day < S.week && empById(s.employee_id)?.active);
  if (!source.length) return toast('La semaine précédente est vide.');
  const existants = S.shifts.filter(s => s.day >= S.week && s.day <= fin);
  if (existants.length && !await confirmer('Remplacer la semaine ?', `Cette semaine contient déjà ${existants.length} créneau(x). Les remplacer par ceux de la semaine précédente ?`, 'Remplacer', true)) return;
  try {
    if (existants.length) { await db.deleteShiftsRange(S.week, fin); S.shifts = S.shifts.filter(s => s.day < S.week || s.day > fin); }
    const copies = await db.insertShifts(source.map(s => ({ employee_id: s.employee_id, day: addDays(s.day, 7), start: s.start, end: s.end, pause: s.pause, note: s.note })));
    S.shifts.push(...copies);
    vuePlanning($('#vue'));
    toast(`${copies.length} créneaux copiés. Vérifie les jours fériés et les absences.`);
  } catch (e) { toast(e.message); }
}

async function publier() {
  const analyse = analyser();
  const erreurs = actifs().reduce((n, e) => n + analyse[e.id].issues.filter(i => i.level === 'error').length, 0);
  if (erreurs && !await confirmer('Points bloquants', `${erreurs} point(s) bloquant(s) au regard du droit du travail sur cette semaine. Publier quand même ?`, 'Publier quand même', true)) return;
  try {
    S.published = await db.publish(S.week);
    vuePlanning($('#vue'));
    toast('Semaine publiée : l\'équipe la voit dans son espace.');
  } catch (e) { toast(e.message); }
}

// ================================================================ DEMANDES
async function vueDemandes(v) {
  const [emps, aTraiter, recentes, cp] = await Promise.all([db.employees(), db.requestsATraiter(), db.requests(addDays(today(), -90), addDays(today(), 400)), db.compteursCp().catch(() => ({}))]);
  S.employees = emps; S.enAttente = aTraiter; badge('demandes', aTraiter.length);
  const attente = aTraiter.filter(r => r.status === 'attente');
  const declarations = aTraiter.filter(r => r.status === 'acceptee');
  const traitees = recentes.filter(r => r.status !== 'attente' && !declarations.some(d => d.id === r.id))
    .sort((a, b) => (b.decided_at || '').localeCompare(a.decided_at || '')).slice(0, 40);
  S.demandesListe = [...aTraiter, ...traitees];
  // Créneaux déjà prévus sur les périodes demandées (pour comparer avant de valider)
  let conflits = [];
  if (aTraiter.length) {
    const from = aTraiter.reduce((m, r) => (r.date_from < m ? r.date_from : m), aTraiter[0].date_from);
    const to = aTraiter.reduce((m, r) => (r.date_to > m ? r.date_to : m), aTraiter[0].date_to);
    conflits = await db.shifts(from, to > addDays(from, 62) ? addDays(from, 62) : to);
  }
  const carte = (r, mode) => {
    const e = empById(r.employee_id);
    const t = TYPES_DEMANDE[r.type] || TYPES_DEMANDE.autre;
    const nb = conflits.filter(s => s.employee_id === r.employee_id && s.day >= r.date_from && s.day <= r.date_to).length;
    const jo = joursOuvrables(r.date_from, r.date_to);
    const evt = EVENEMENTS_FAMILIAUX.find(x => x.id === r.sous_type);
    const soldeCp = cp[r.employee_id]?.solde;
    return `<li class="demande ${r.status}">
      <div class="info"><strong>${t.icone} ${esc(e ? `${e.first_name} ${e.last_name || ''}` : '?')} · ${t.label}</strong>
        ${evt ? `<span class="small">${esc(evt.label)} (${evt.jours} j ouvrables minimum)</span>` : ''}
        <span>${r.date_from === r.date_to ? fmtDayLong(r.date_from) : `Du ${fmtDayLong(r.date_from)} au ${fmtDayLong(r.date_to)}`}${r.type === 'conges' ? ` · ${jo} jour(s) ouvrable(s)` : ''}</span>
        ${r.motif ? `<span class="muted">« ${esc(r.motif)} »</span>` : ''}
        ${mode !== 'hist' && r.type === 'conges' && soldeCp != null ? `<span class="muted small">Solde de CP : ${Number(soldeCp)} jour(s)</span>` : ''}
        ${mode !== 'hist' && nb ? `<span class="alerte-txt">⚠️ ${nb} créneau(x) déjà prévu(s) sur cette période</span>` : ''}
        <span class="small">${r.justificatif ? `<a href="#" data-justif="${esc(r.justificatif)}">📎 Justificatif</a>` : (t.justif ? '<span class="muted">Pas encore de justificatif</span>' : '')}
          ${r.justifiee === true ? ' · <span class="pill ok">Justifiée</span>' : r.justifiee === false ? ' · <span class="pill refus">Injustifiée</span>' : ''}</span>
        ${mode === 'hist' ? `<span class="muted small">${STATUTS[r.status]}${r.reponse ? ` · ${esc(r.reponse)}` : ''}</span>` : ''}
      </div>
      <div class="boutons">
        ${mode === 'attente' ? `<button class="btn danger" data-refuser="${r.id}">Refuser</button><button class="btn primary" data-accepter="${r.id}">Accepter</button>` : ''}
        ${mode === 'declaration' ? `<button class="btn" data-detail="${r.id}">Détails</button><button class="btn primary" data-vu="${r.id}">Pris en compte</button>` : ''}
        ${mode === 'hist' && r.status === 'acceptee' ? `<button class="btn" data-detail="${r.id}">Détails</button>` : ''}
      </div>
    </li>`;
  };
  v.innerHTML = `
    <div class="vue-head"><h2>Demandes et absences</h2><button class="btn" id="btn-poser">+ Poser une absence</button></div>
    <h3>Demandes à valider</h3>
    <ul class="liste">${attente.length ? attente.map(r => carte(r, 'attente')).join('') : '<li class="vide">Aucune demande en attente.</li>'}</ul>
    ${declarations.length ? `<h3>Absences déclarées (droits du salarié)</h3>
      <p class="muted small">Arrêts maladie, congés maternité, paternité, de naissance, événements familiaux, enfant malade : ce sont des droits, ils ne se refusent pas. Vérifie le justificatif et adapte le planning.</p>
      <ul class="liste">${declarations.map(r => carte(r, 'declaration')).join('')}</ul>` : ''}
    <h3>Historique récent</h3>
    <ul class="liste">${traitees.length ? traitees.map(r => carte(r, 'hist')).join('') : '<li class="vide">Rien pour l\'instant.</li>'}</ul>`;
  $('#btn-poser', v).addEventListener('click', () => poserAbsence(actifs()[0]?.id, today()));
  $$('[data-accepter]', v).forEach(b => b.addEventListener('click', () => decider(attente.find(r => r.id === b.dataset.accepter), 'acceptee')));
  $$('[data-refuser]', v).forEach(b => b.addEventListener('click', () => decider(attente.find(r => r.id === b.dataset.refuser), 'refusee')));
  $$('[data-vu]', v).forEach(b => b.addEventListener('click', async () => { try { await db.majDemande(b.dataset.vu, { vu: true }); rendre(); } catch (e) { toast(e.message); } }));
  $$('[data-detail]', v).forEach(b => b.addEventListener('click', () => ouvrirAbsenceExistante(b.dataset.detail, S.demandesListe)));
  $$('[data-justif]', v).forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); ouvrirJustificatif(a.dataset.justif); }));
}

async function decider(r, status) {
  const e = empById(r.employee_id);
  const conges = r.type === 'conges' && status === 'acceptee';
  const jo = joursOuvrables(r.date_from, r.date_to);
  const { action, form } = await modal({
    titre: status === 'acceptee' ? 'Accepter la demande' : 'Refuser la demande',
    sousTitre: `${esc(e?.first_name || '')} · ${TYPES_DEMANDE[r.type].label}`,
    corps: `<label>Message pour ${esc(e?.first_name || 'le salarié')} (facultatif)<input name="reponse" maxlength="300" placeholder="${status === 'refusee' ? 'ex. trop de monde absent ce week-end' : 'ex. bon repos !'}"></label>
      ${conges ? `<label>Jours de congés payés décomptés<input type="number" name="jours" min="0" max="62" step="0.5" value="${jo}"></label><p class="muted small">Calculé en jours ouvrables (lundi au samedi, hors 1er mai). Le compteur de CP se met à jour automatiquement.</p>` : ''}
      ${status === 'acceptee' ? '<p class="muted small">Les créneaux déjà prévus sur la période ne sont pas supprimés : le planning t\'alertera pour que tu les retires.</p>' : ''}`,
    actions: [{ label: 'Annuler', value: 'cancel', submit: false }, { spacer: true }, { label: status === 'acceptee' ? 'Accepter' : 'Refuser', value: 'ok', cls: status === 'acceptee' ? 'primary' : 'danger-plein' }],
  });
  if (action !== 'ok') return;
  try {
    await db.decider(r.id, status, form.reponse.value.trim(), conges ? Number(form.jours.value) || 0 : 0);
    toast(status === 'acceptee' ? 'Demande acceptée.' : 'Demande refusée.');
    rendre();
  } catch (err) { toast(err.message); }
}

// ================================================================ ÉQUIPE
function statutCompte(e) {
  if (e.user_id) return '<span class="pill ok">Compte actif</span>';
  if (e.code_expires && new Date(e.code_expires) > new Date()) return `<span class="pill attente">Code envoyé, valable jusqu'au ${new Date(e.code_expires).toLocaleDateString('fr-FR')}</span>`;
  return '<span class="pill">Pas encore d\'accès</span>';
}

function vueEquipe(v) {
  v.innerHTML = `
    <div class="vue-head"><h2>Équipe</h2>${S.admin ? '<button class="btn primary" id="btn-add">+ Ajouter</button>' : ''}</div>
    <ul class="liste">${S.employees.length ? S.employees.map(e => `
      <li class="${e.active ? '' : 'inactif'}">
        <div class="info"><strong><span class="pastille" style="background:${esc(e.color)}"></span>${esc(e.first_name)} ${esc(e.last_name || '')}</strong>
          <span class="muted small">${esc(libellePoste(e))} · ${CONTRATS[e.contract] || e.contract}${e.contract !== 'extra' ? ` · ${Number(e.weekly_hours)} h/sem.` : ''}${e.is_minor ? ' · mineur' : ''}${e.active ? '' : ' · inactif'}</span>
          <span class="muted small">Identifiant : <strong>${esc(e.login || '—')}</strong> · Code pointeuse : ${e.pin_defini ? 'oui' : 'non'}${e.date_entree ? ` · Entré(e) le ${new Date(e.date_entree).toLocaleDateString('fr-FR')}` : ''}</span>
          <span>${statutCompte(e)} ${e.access_level && e.access_level !== 'employe' ? `<span class="pill niveau">${NIVEAUX[e.access_level]}</span>` : ''}</span>
        </div>
        <div class="boutons">
          ${S.admin && e.active ? `<button class="btn" data-code="${e.id}">${e.user_id ? 'Réinitialiser le mot de passe' : 'Donner l\'accès'}</button>` : ''}
          <button class="btn primary" data-cpt="${e.id}">📊 Compteurs</button>
          ${e.pin_defini ? `<button class="btn" data-pin="${e.id}">Effacer le code pointeuse</button>` : ''}
          ${S.admin ? `<button class="btn" data-dossier="${e.id}">📂 Documents</button><button class="btn" data-admin="${e.id}">📒 Registre / DPAE</button><button class="btn" data-coffre="${e.id}">🔒 Fiches de paie</button><button class="btn" data-edit="${e.id}">Modifier</button>` : ''}
        </div>
      </li>`).join('') : '<li class="vide">Aucun salarié pour l\'instant.</li>'}</ul>
    <p class="muted small">L'identifiant de chaque salarié est créé automatiquement (prénom.nom). Tu lui donnes ensuite un code (valable 7 jours). À sa première connexion, il choisit lui-même son mot de passe : tu ne le connais jamais. Si un salarié oublie son mot de passe, donne-lui un nouveau code.</p>`;
  $('#btn-add', v)?.addEventListener('click', () => ouvrirEmp(null));
  $$('[data-edit]', v).forEach(b => b.addEventListener('click', () => ouvrirEmp(empById(b.dataset.edit))));
  $$('[data-code]', v).forEach(b => b.addEventListener('click', () => donnerAcces(empById(b.dataset.code))));
  $$('[data-cpt]', v).forEach(b => b.addEventListener('click', () => ouvrirCompteurs(empById(b.dataset.cpt))));
  $$('[data-admin]', v).forEach(b => b.addEventListener('click', () => ouvrirFicheAdmin(empById(b.dataset.admin))));
  $$('[data-dossier]', v).forEach(b => b.addEventListener('click', () => ouvrirDossier(empById(b.dataset.dossier), { onChange: rendre })));
  $$('[data-coffre]', v).forEach(b => b.addEventListener('click', () => coffreEmploye(empById(b.dataset.coffre))));
  $$('[data-pin]', v).forEach(b => b.addEventListener('click', async () => {
    const e = empById(b.dataset.pin);
    if (!await confirmer('Effacer le code pointeuse ?', `${esc(e.first_name)} devra en créer un nouveau dans son espace (onglet Compte) avant de pouvoir pointer.`, 'Effacer')) return;
    try { await db.effacerCodePointeuse(e.id); toast('Code effacé.'); rendre(); } catch (err) { toast(err.message); }
  }));
}

const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
// prénom.nom en minuscules sans accents ni espaces (ex. « Léa Martin-Diaz » → lea.martindiaz), numéroté si déjà pris
function loginPropose(prenom, nom, id) {
  let base = [slug(prenom), slug(nom || '')].filter(Boolean).join('.').slice(0, 28);
  if (base.length < 3) base = (base + 'xxx').slice(0, 3);
  let l = base, n = 2;
  while (S.employees.some(e => e.login === l && e.id !== id)) l = `${base}${n++}`;
  return l;
}

// Palette prédéfinie : couleurs bien lisibles avec un texte blanc
const PALETTE = [
  { hex: '#2f6f4f', nom: 'Vert sapin' }, { hex: '#c4622d', nom: 'Terracotta' }, { hex: '#3b6ea8', nom: 'Bleu' },
  { hex: '#8a4f9e', nom: 'Violet' }, { hex: '#b7791f', nom: 'Moutarde' }, { hex: '#2a8a8a', nom: 'Turquoise' },
  { hex: '#a33b5c', nom: 'Framboise' }, { hex: '#5a6b2f', nom: 'Olive' }, { hex: '#1f4e79', nom: 'Bleu nuit' },
  { hex: '#c0392b', nom: 'Rouge' }, { hex: '#6d4c41', nom: 'Chocolat' }, { hex: '#546e7a', nom: 'Ardoise' },
];

function couleurLibre() {
  const libre = PALETTE.find(c => !S.employees.some(e => (e.color || '').toLowerCase() === c.hex));
  return (libre || PALETTE[S.employees.length % PALETTE.length]).hex;
}

async function ouvrirEmp(e) {
  const [mutuelle, mutSal] = S.admin ? await Promise.all([db.mutuelle(), db.mutuelleSalaries()]) : [null, []];
  const v = e || { role: 'salle', contract: 'CDI', weekly_hours: 39, active: true, color: couleurLibre(), conges_solde: 0 };
  const { action, form } = await modal({
    titre: e ? `Modifier ${e.first_name}` : 'Nouveau salarié',
    corps: `
      <div class="row"><label>Prénom<input name="first_name" required maxlength="40" value="${esc(v.first_name || '')}"></label>
        <label>Nom<input name="last_name" maxlength="60" value="${esc(v.last_name || '')}"></label></div>
      <label>Identifiant de connexion (créé automatiquement)<input name="login" readonly tabindex="-1" class="lecture" value="${esc(v.login || '')}" placeholder="prenom.nom"></label>
      <div class="row">
        <label>Poste<select name="intitule">
          ${INTITULES.map(g => `<optgroup label="${POSTES[g.cat]}">${g.postes.map(p => `<option value="${esc(p)}" data-cat="${g.cat}" ${v.poste === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</optgroup>`).join('')}
          <option value="__autre" ${v.poste && !INTITULES.some(g => g.postes.includes(v.poste)) ? 'selected' : ''}>Autre (je précise)…</option>
        </select></label>
      </div>
      <div class="row" id="bloc-autre" hidden>
        <label>Intitulé du poste<input name="poste_libre" maxlength="40" value="${esc(v.poste && !INTITULES.some(g => g.postes.includes(v.poste)) ? v.poste : '')}" placeholder="ex. Hôte d'accueil"></label>
        <label>Catégorie (règles HCR)<select name="role">${Object.entries(POSTES).map(([k, l]) => `<option value="${k}" ${v.role === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <div class="row">
        <label>Contrat<select name="contract">${Object.entries(CONTRATS).map(([k, l]) => `<option value="${k}" ${v.contract === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Heures / sem.<input type="number" name="weekly_hours" min="0" max="48" step="0.5" value="${Number(v.weekly_hours) || 0}"></label>
      </div>
      <div class="bases-horaires" id="bloc-bases"><span class="lbl">Base horaire du contrat</span>
        ${BASES_HORAIRES.map(b => `<button type="button" class="btn petit" data-base="${b}">${b} h</button>`).join('')}
        <span class="muted small">ou un autre nombre d'heures (temps partiel)</span></div>
      <div class="row">
        <label id="lbl-taux">Taux horaire brut de base (€)<input type="number" name="taux_horaire" min="0" max="200" step="0.01" value="${Number(v.taux_horaire) || (v.contract !== 'extra' && Number(v.salaire_brut) ? tauxDepuisBrut(v.weekly_hours, v.salaire_brut) : '') || ''}" placeholder="ex. 12,50"></label>
        <label id="lbl-brut">Salaire brut mensuel (€)<input type="number" name="salaire_brut" min="0" max="20000" step="0.01" value="${Number(v.salaire_brut) || ''}" placeholder="calculé"></label>
      </div>
      <p class="muted small" id="info-taux"></p>
      <div id="detail-salaire"></div>
      <div class="row">
        <label>Date d'entrée<input type="date" name="date_entree" value="${esc(v.date_entree || today())}"></label>
      </div>
      <div class="row">
        <label>Solde de congés payés (jours ouvrables)<input type="number" name="conges_solde" min="-30" max="99" step="0.5" value="${Number(v.conges_solde) || 0}"></label>
        <label>… à la date du<input type="date" name="cp_reference" value="${esc(v.cp_reference || today())}"></label>
      </div>
      <p class="muted small">Ensuite, le compteur ajoute 2,5 jours par mois (2 jours pour un mois entier d'arrêt maladie) et retire les congés accordés.</p>
      <div class="row">
        <label>Téléphone (facultatif)<input type="tel" name="phone" maxlength="20" value="${esc(v.phone || '')}"></label>
      </div>
      <div class="row">
        <label class="check"><input type="checkbox" name="is_minor" ${v.is_minor ? 'checked' : ''}> Moins de 18 ans</label>
        <label class="check"><input type="checkbox" name="active" ${v.active !== false ? 'checked' : ''}> Actif</label>
      </div>
      <div class="palette-bloc"><span class="lbl">Couleur sur le planning</span>
        <div class="palette">${[...PALETTE, ...(v.color && !PALETTE.some(c => c.hex === v.color.toLowerCase()) ? [{ hex: v.color.toLowerCase(), nom: 'Couleur actuelle' }] : [])].map(c => `<label title="${c.nom}"><input type="radio" name="color" value="${c.hex}" ${(v.color || '').toLowerCase() === c.hex ? 'checked' : ''}><span style="background:${c.hex}"></span></label>`).join('')}</div>
      </div>
      ${e?.id && e.id === S.moiId ? '' : `<label>Niveau d'accès<select name="access_level">${Object.entries(NIVEAUX).map(([k, l]) => `<option value="${k}" ${(v.access_level || 'employe') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <p class="muted small"><strong>Employé</strong> : son planning, ses demandes, son compte. <strong>Manager</strong> : en plus, fait et publie les plannings, valide les demandes et corrige les pointages (sans voir les salaires). <strong>Administrateur</strong> : tous les droits, salaires et réglages compris.</p>`}
      <p class="muted small">Un salarié inactif ne peut plus se connecter mais son historique est conservé (les décomptes d'heures sont à garder 1 an).</p>`,
    actions: [
      ...(e ? [{ label: 'Supprimer', value: 'delete', cls: 'danger', submit: false }] : []),
      { spacer: true }, { label: 'Annuler', value: 'cancel', submit: false }, { label: 'Enregistrer', value: 'ok', cls: 'primary' },
    ],
    onOpen: f => {
      const majPoste = () => {
        const autre = f.intitule.value === '__autre';
        $('#bloc-autre', f).hidden = !autre;
        if (!autre) f.role.value = f.intitule.selectedOptions[0]?.dataset.cat || 'autre';
      };
      if (!v.poste) { const def = INTITULES.find(g => g.cat === (v.role || 'salle')); if (def) f.intitule.value = def.postes[0]; }
      f.intitule.addEventListener('change', majPoste); majPoste();
      // Identifiant généré à partir du prénom et du nom (il ne change plus une fois le compte activé)
      const prop = () => { if (!e?.user_id) f.login.value = f.first_name.value ? loginPropose(f.first_name.value, f.last_name.value, e?.id) : ''; };
      f.first_name.addEventListener('input', prop); f.last_name.addEventListener('input', prop);
      if (!v.login) prop();
      // Salaire : taux horaire de base × base horaire (35, 39, 42, 43 h ou temps partiel), heures sup majorées HCR
      const majPaie = (source) => {
        const extra = f.contract.value === 'extra', h = Number(f.weekly_hours.value) || 0;
        $('#lbl-brut', f).hidden = extra; $('#bloc-bases', f).hidden = extra;
        $$('[data-base]', f).forEach(b => b.classList.toggle('primary', Number(b.dataset.base) === h));
        if (!extra && source === 'brut') f.taux_horaire.value = tauxDepuisBrut(h, f.salaire_brut.value) || '';
        const t = Number(f.taux_horaire.value) || 0;
        const d = extra ? null : detailSalaire(h, t);
        if (!extra && source !== 'brut' && t && h) f.salaire_brut.value = d.total.toFixed(2);
        const rep = repereDe(f.intitule.value === '__autre' ? f.poste_libre.value : f.intitule.value);
        const min = tauxMinimum(rep?.min || 'I-1');
        const bas = t && t + 0.005 < min;
        $('#info-taux', f).innerHTML = !t ? '' : `${extra ? 'Plus 10 % d\'indemnité de congés payés à chaque mission. ' : ''}${bas
          ? `<span class="erreur">Taux sous le minimum de la convention HCR : ${eur(min)} de l'heure au moins (${rep ? `${esc(rep.nom)}, ` : ''}${libelleQualif(rep?.min || 'I-1')}, minima au ${MINIMA_DATE}).</span>`
          : `Minimum de la convention pour ce poste : ${eur(min)} de l'heure (${libelleQualif(rep?.min || 'I-1')}) ✓`}`;
        const c = contingent(h);
        $('#detail-salaire', f).innerHTML = extra || !d.lignes.length ? '' : `${aVerifier('paie')}${tableauSalaire(d, t, esc, { net: true, mut: cotisationMutuelle(mutuelle, mutSal.find(x => x.employee_id === e?.id) || { statut: 'isole' }) })}
          ${h > 35 ? `<p class="muted small">Les ${h - 35} heures supplémentaires par semaine sont écrites dans le contrat (forfait en heures), avec leur majoration : environ ${Math.round(c.annuel)} heures par an.</p>` : ''}
          ${c.depasse > 0 ? `<p class="alerte small">Au-delà de ${360} heures supplémentaires par an (contingent HCR) : environ ${Math.round(c.depasse)} h de dépassement, qui donnent droit en plus à un repos obligatoire (50 % de ces heures jusqu'à 20 salariés, soit environ ${Math.round(c.cor)} h de repos par an). Une base de 42 h ou moins reste sous le contingent.</p>` : ''}`;
      };
      $$('[data-base]', f).forEach(b => b.addEventListener('click', () => { f.weekly_hours.value = b.dataset.base; majPaie('heures'); }));
      f.salaire_brut.addEventListener('input', () => majPaie('brut'));
      f.salaire_brut.addEventListener('change', () => majPaie('heures'));   // arrondi : le brut suit le taux retenu
      ['taux_horaire', 'weekly_hours'].forEach(n => f[n].addEventListener('input', () => majPaie('heures')));
      f.contract.addEventListener('change', () => majPaie()); f.intitule.addEventListener('change', () => majPaie());
      majPaie(Number(v.taux_horaire) ? 'heures' : 'brut');
    },
  });
  try {
    if (action === 'delete') {
      if (!await confirmer('Supprimer ce salarié ?', `${esc(e.first_name)} et tout son historique (horaires, demandes, pointages) seront supprimés définitivement, ainsi que son compte. Sa fiche au registre du personnel est conservée (obligation légale de 5 ans après le départ).<br><br>Pour un salarié qui part, passe-le plutôt en <strong>inactif</strong> afin de garder ses décomptes d'heures.`, 'Supprimer définitivement', true)) return;
      await db.deleteEmployee(e.id);
      toast('Salarié supprimé.');
      return rendre();
    }
    if (action !== 'ok') return;
    const f = form;
    const donnees = {
      ...(e || {}), first_name: f.first_name.value.trim(), last_name: f.last_name.value.trim(), login: f.login.value.trim(),
      role: f.role.value, poste: f.intitule.value === '__autre' ? f.poste_libre.value.trim() : f.intitule.value,
      access_level: f.access_level ? f.access_level.value : (e?.access_level || 'employe'), contract: f.contract.value, weekly_hours: Number(f.weekly_hours.value) || 0, conges_solde: Number(f.conges_solde.value) || 0,
      phone: f.phone.value.trim(), is_minor: f.is_minor.checked, active: f.active.checked, color: f.color.value,
      salaire_brut: Number(f.salaire_brut.value) || 0, taux_horaire: Number(f.taux_horaire.value) || 0,
      date_entree: f.date_entree.value || null, cp_reference: f.cp_reference.value || today(),
    };
    let saved;
    try { saved = await db.saveEmployee(donnees, true); }
    catch (err) {
      // Identifiant déjà pris (par exemple par un ancien salarié supprimé d'un autre espace) : on ajoute un numéro
      if (!/déjà pris/.test(err.message)) throw err;
      saved = await db.saveEmployee({ ...donnees, login: `${donnees.login}${Math.floor(Math.random() * 90 + 10)}` }, true);
    }
    const i = S.employees.findIndex(x => x.id === saved.id);
    if (i >= 0) S.employees[i] = saved; else S.employees.push(saved);
    vueEquipe($('#vue'));
    if (!e) {
      // Nouvelle embauche : registre du personnel + DPAE pré-remplis, puis accès à l'appli
      await ouvrirFicheAdmin(saved, { nouveau: true });
      if (saved.active) donnerAcces(saved);
    }
  } catch (err) { toast(err.message); }
}

async function donnerAcces(e) {
  if (!e.login) return toast('Ajoute d\'abord un identifiant à ce salarié.');
  if (e.user_id && !await confirmer('Nouveau mot de passe', `${esc(e.first_name)} recevra un code pour choisir un nouveau mot de passe. Son mot de passe actuel restera valable tant qu'il n'a pas utilisé le code.`, 'Créer un code')) return;
  try {
    const code = await db.genererCode(e.id);
    const lien = `${CONFIG.appUrl}?activer=${encodeURIComponent(e.login)}`;
    const texte = `Bonjour ${e.first_name}, voici ton accès à Schedule (${CONFIG.etablissement}) pour consulter tes horaires et faire tes demandes.\nLien : ${lien}\nIdentifiant : ${e.login}\nCode : ${code} (valable 7 jours)\nTu choisiras ton mot de passe à la première connexion.`;
    await modal({
      titre: `Accès de ${e.first_name}`,
      corps: `<div class="code-box"><div><span class="muted small">Identifiant</span><strong>${esc(e.login)}</strong></div><div><span class="muted small">Code</span><strong class="code">${code}</strong></div></div>
        <p class="small">Valable 7 jours, une seule utilisation. Transmets-le en main propre ou par SMS. Il ne sera plus affiché ensuite.</p>
        <div class="boutons-col">
          ${e.phone ? `<a class="btn primary" href="sms:${esc(e.phone)}?&body=${encodeURIComponent(texte)}">Envoyer par SMS</a>` : ''}
          <button type="button" class="btn" id="copier-acces">Copier le message</button>
        </div>`,
      actions: [{ spacer: true }, { label: 'Fermer', value: 'ok', cls: e.phone ? '' : 'primary' }],
      onOpen: f => $('#copier-acces', f).addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(texte); toast('Message copié.'); } catch { toast('Copie impossible : recopie le code à la main.'); }
      }),
    });
    S.employees = await db.employees();
    if (S.vue === 'equipe') vueEquipe($('#vue'));
  } catch (err) { toast(err.message); }
}


// ---------------------------------------------------------------- Jours fériés chômés
// Renvoie { 'AAAA-MM-JJ': 'Nom du férié' } pour les jours fériés chômés validés des années demandées
async function chargerChomes(annees) {
  const res = {};
  S.feriesNonChoisis = [];
  for (const an of [...new Set(annees.map(Number))]) {
    try {
      const f = await db.feries(an);
      if (!f) { S.feriesNonChoisis.push(an); continue; }
      const noms = Object.fromEntries(joursFeries(an).map(x => [x.d, x.nom]));
      for (const d of f.chomes || []) res[d] = noms[d] || 'Férié';
    } catch { /* pas encore de calendrier */ }
  }
  return res;
}

// Jours fériés de la semaine dont l'année n'a pas encore de calendrier « chômé / travaillé »
function feriesSansChoix(jours) {
  const ans = S.feriesNonChoisis || [];
  return [...new Set(jours.map(d => Number(d.slice(0, 4))))].filter(an => ans.includes(an))
    .flatMap(an => joursFeries(an)).filter(x => jours.includes(x.d) && !x.d.endsWith('-05-01'));
}

// Rappel : à partir du 15 novembre, choisir les fériés chômés de l'année suivante (au plus tard le 15 décembre)
function rappelFeriesAnnee() {
  const auj = today(), an = Number(auj.slice(0, 4));
  return auj.slice(5) >= '11-15' ? an + 1 : null;
}

async function verifierRappelFeries() {
  const an = rappelFeriesAnnee();
  if (!an) return;
  try {
    const f = await db.feries(an);
    if (f?.valide_le) return;
    S.rappelFeries = an;
    const retard = today().slice(5) > '12-15';
    toast(retard ? `Les jours fériés chômés de ${an} ne sont pas encore choisis : la date du 15 décembre est passée.` : `Pense à choisir les jours fériés chômés de ${an} avant le 15 décembre.`);
    if (S.vue === 'planning') rendre();
  } catch { /* hors ligne */ }
}

export async function ouvrirFeries(an) {
  let f = null;
  try { f = await db.feries(an); } catch (e) { return toast(e.message); }
  const chomes = new Set(f?.chomes || []);
  const liste = joursFeries(an);
  const jour = d => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const anActuel = Number(today().slice(0, 4));
  let autreAn = null;
  const { action, form } = await modal({
    titre: `Jours fériés chômés ${an}`,
    onOpen: (f, d) => $$('[data-an]', f).forEach(b => b.addEventListener('click', () => { autreAn = Number(b.dataset.an); d.dispatchEvent(new Event('cancel')); })),
    sousTitre: f?.valide_le ? `Validé le ${new Date(f.valide_le).toLocaleDateString('fr-FR')}${f.memo_envoye_le ? ` · mémo envoyé le ${new Date(f.memo_envoye_le).toLocaleDateString('fr-FR')}` : ''}` : 'À choisir au plus tard le 15 décembre de l\'année précédente',
    corps: `<div class="annees">${[anActuel, anActuel + 1].map(a => `<button type="button" class="btn ${a === an ? 'primary' : ''}" data-an="${a}" ${a === an ? 'disabled' : ''}>${a}${a === anActuel ? ' (cette année)' : ' (l\'an prochain)'}</button>`).join('')}</div>
      ${!f ? `<p class="alerte">Rien n'est encore choisi pour ${an} : tous les jours fériés de ${an} apparaissent pour l'instant comme des jours normaux.</p>` : ''}
      <p class="small">Coche les jours où l'établissement est <strong>fermé</strong> (férié chômé) <strong>en ${an}</strong>. Les autres seront travaillés.</p>
      <div class="feries-liste">${liste.map(x => {
        const mai = x.d.endsWith('-05-01');
        return `<label class="check"><input type="checkbox" name="ch" value="${x.d}" ${chomes.has(x.d) || mai ? 'checked' : ''} ${mai ? 'disabled' : ''}> <span><strong>${esc(x.nom)}</strong> · ${jour(x.d)}${mai ? ' <span class="muted">(obligatoirement chômé)</span>' : ''}</span></label>`;
      }).join('')}</div>
      <p class="muted small">Rappels : le 1er mai est le seul férié obligatoirement chômé (s'il est travaillé, il est payé double). En HCR, chaque salarié ayant 1 an d'ancienneté a droit à 10 jours fériés par an, dont 6 garantis, en plus du 1er mai : un férié garanti travaillé est compensé en repos ou payé. S'il existe un CSE, consulte-le avant de fixer ces jours.</p>`,
    large: true,
    actions: [{ label: 'Annuler', value: 'cancel', submit: false }, { spacer: true }, { label: 'Enregistrer sans envoyer', value: 'brouillon' }, { label: 'Valider et prévenir l\'équipe', value: 'ok', cls: 'primary' }],
  });
  if (autreAn) return ouvrirFeries(autreAn);
  if (action !== 'ok' && action !== 'brouillon') return;
  const choix = [...$$('input[name=ch]:checked', form).map(i => i.value), `${an}-05-01`];
  const unique = [...new Set(choix)].sort();
  try {
    await db.saveFeries(an, unique, action === 'ok' ? { valide_le: new Date().toISOString() } : {});
    if (an === Number(S.week.slice(0, 4)) || S.rappelFeries === an) { S.rappelFeries = action === 'ok' && S.rappelFeries === an ? null : S.rappelFeries; }
    if (action === 'ok') { await envoyerMemoFeries(an, unique); } else toast('Enregistré. Pense à valider pour prévenir l\'équipe.');
    if (S.vue === 'planning') rendre();
  } catch (e) { toast(e.message); }
}

async function envoyerMemoFeries(an, chomes) {
  const liste = joursFeries(an);
  const jour = d => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const ferme = liste.filter(x => chomes.includes(x.d)), ouvert = liste.filter(x => !chomes.includes(x.d));
  const texte = `Mémo jours fériés ${an} · ${CONFIG.etablissement}\n\nÉtablissement FERMÉ (fériés chômés) :\n${ferme.map(x => `• ${x.nom} : ${jour(x.d)}`).join('\n') || '• aucun'}\n\nÉtablissement OUVERT (fériés travaillés) :\n${ouvert.map(x => `• ${x.nom} : ${jour(x.d)}`).join('\n') || '• aucun'}\n\nLes fériés travaillés ouvrent droit à compensation selon la convention collective HCR. Détail dans l'appli : ${CONFIG.appUrl}`;
  const emps = (S.employees.length ? S.employees : await db.employees()).filter(e => e.active);
  const tels = [...new Set(emps.filter(e => e.phone).map(e => e.phone.replace(/[^0-9+]/g, '')))].filter(Boolean);
  const sujet = `Jours fériés ${an} · ${CONFIG.etablissement}`;
  const marquer = () => db.saveFeries(an, chomes, { memo_envoye_le: new Date().toISOString() }).catch(() => {});
  await modal({
    titre: 'Prévenir l\'équipe',
    sousTitre: 'Le mémo est déjà visible par chaque salarié dans son espace Schedule.',
    corps: `<textarea class="apercu" readonly rows="12">${esc(texte)}</textarea>
      <div class="boutons-col">
        ${navigator.share ? '<button type="button" class="btn primary" id="m-partager">Partager (WhatsApp, SMS, e-mail…)</button>' : ''}
        <a class="btn ${navigator.share ? '' : 'primary'}" id="m-sms" href="sms:${tels.join(',')}?&body=${encodeURIComponent(texte)}">Envoyer par SMS${tels.length ? ` (${tels.length} numéro${tels.length > 1 ? 's' : ''})` : ''}</a>
        <a class="btn" id="m-mail" href="mailto:?subject=${encodeURIComponent(sujet)}&body=${encodeURIComponent(texte)}">Envoyer par e-mail</a>
        <button type="button" class="btn" id="m-imprimer">Imprimer pour l'affichage</button>
      </div>`,
    actions: [{ spacer: true }, { label: 'Fermer', value: 'ok' }],
    onOpen: f => {
      $('#m-partager', f)?.addEventListener('click', () => navigator.share({ title: sujet, text: texte }).then(marquer).catch(() => {}));
      $('#m-sms', f).addEventListener('click', marquer);
      $('#m-mail', f).addEventListener('click', marquer);
      $('#m-imprimer', f).addEventListener('click', () => {
        $('#print').innerHTML = `<h1>${esc(sujet)}</h1><p>Établissement fermé (fériés chômés) :</p><ul>${ferme.map(x => `<li>${esc(x.nom)} : ${jour(x.d)}</li>`).join('') || '<li>aucun</li>'}</ul><p>Établissement ouvert (fériés travaillés) :</p><ul>${ouvert.map(x => `<li>${esc(x.nom)} : ${jour(x.d)}</li>`).join('') || '<li>aucun</li>'}</ul><p>Les fériés travaillés ouvrent droit à compensation selon la convention collective HCR.</p>`;
        marquer(); window.print();
      });
    },
  });
}

// ---------------------------------------------------------------- Compteurs d'un salarié
async function ouvrirCompteurs(e) {
  const auj = today(), an = auj.slice(0, 4);
  const debut = `${an}-01-01`, fin = `${an}-12-31`, debutMois = `${auj.slice(0, 7)}-01`;
  let html = '<p class="muted">Calcul…</p>';
  try {
    const [shs, pts, reqs, cp] = await Promise.all([db.shifts(debut, fin), db.pointages(debut, fin), db.requests(debut, fin), db.compteursCp()]);
    const sh = shs.filter(s => s.employee_id === e.id), pt = pts.filter(p => p.employee_id === e.id);
    const abs = reqs.filter(r => r.employee_id === e.id && r.status === 'acceptee');
    const opt = { shifts: sh, pointages: pt, absences: abs, valeurRepas: valeurRepas(S.reglages.valeur_repas, debutMois), aujourdhui: auj, seuilRetard: seuilRetard() };
    const a = compteurs(e, { ...opt, from: debut, to: fin });
    const m = compteurs(e, { ...opt, from: debutMois, to: auj });
    const c = cp[e.id] || {};
    const anc = ancienneteMois(e, auj);
    const pctHs = Math.min(100, Math.round(a.hs / CONTINGENT_HCR * 100));
    const tuile = (val, label, extra = '', alerte = false) => `<div class="compteur ${alerte ? 'alerte' : ''}"><strong>${val}</strong><span>${label}</span>${extra}</div>`;
    const feriesTrav = a.feries.filter(f => f.travaille), feriesChom = a.feries.filter(f => !f.travaille && !f.absence);
    const absLignes = Object.entries(a.absences).filter(([t]) => t !== 'repos' && t !== 'soiree')
      .map(([t, n]) => `<tr><td>${TYPES_DEMANDE[t]?.icone || ''} ${TYPES_DEMANDE[t]?.label || t}</td><td>${n} jour(s)</td></tr>`).join('');
    html = `
      <h4>Congés payés</h4>
      <div class="compteurs">
        ${tuile(`${Number(c.solde ?? 0)} j`, 'Solde disponible', '', Number(c.solde) < 0)}
        ${tuile(`${Number(c.acquis ?? 0)} j`, `Acquis depuis le ${c.reference ? new Date(c.reference).toLocaleDateString('fr-FR') : '—'}`)}
        ${tuile(`${Number(c.pris ?? 0)} j`, 'Pris depuis cette date')}
        ${tuile(`${Number(c.initial ?? 0)} j`, 'Solde de départ saisi')}
      </div>
      <p class="muted small">2,5 jours ouvrables par mois (30 par an), 2 jours par mois entier d'arrêt maladie non professionnel. Congé principal à poser entre le 1er mai et le 31 octobre (HCR).</p>
      <h4>Absences et retards ${an}</h4>
      <table class="table-mini"><tbody>${absLignes || '<tr><td class="muted">Aucune absence.</td></tr>'}</tbody></table>
      ${a.injustifiees ? `<p class="alerte-txt small">${a.injustifiees} jour(s) d'absence injustifiée.</p>` : ''}
      <h5>Retards</h5>
      <div class="compteurs">
        ${tuile(m.nbRetards, 'retard(s) ce mois-ci', `<span>${fmtH(m.minutesRetard)} au total</span>`, m.nbRetards >= 3)}
        ${tuile(a.nbRetards, `retard(s) en ${an}`, `<span>${fmtH(a.minutesRetard)} au total</span>`)}
        ${tuile(a.nbRetards ? fmtH(a.minutesRetard / a.nbRetards) : '—', 'retard moyen')}
      </div>
      ${a.nbRetards ? `<table class="table-mini"><tbody>${a.retards.slice(-10).reverse().map(r => `<tr><td>${fmtDayLong(r.day)}</td><td>${fmtH(r.minutes)}${r.pointage.modifie_par_gerant ? ' · pointage corrigé ✎' : ''}</td></tr>`).join('')}</tbody></table>` : ''}
      <p class="muted small">Arrivées pointées plus de ${seuilRetard()} min après le début prévu (seuil réglable dans Réglages › Alertes)${a.nbRetards > 10 ? ' ; les 10 derniers sont listés' : ''}. Avant toute sanction, échange avec le salarié : la retenue sur salaire ne peut porter que sur le temps non travaillé.</p>
      <h4>Heures supplémentaires ${an}</h4>
      <div class="compteurs">
        ${e.contract !== 'extra' && Number(e.weekly_hours) >= 35
          ? tuile(fmtH(a.hs), `sur ${fmtH(CONTINGENT_HCR)} de contingent annuel HCR`, `<div class="jauge"><i style="width:${pctHs}%"></i></div>`, a.hs > 300 * 60)
          : tuile(fmtH(a.compl), e.contract === 'extra' ? 'Extra : pas de contingent' : 'Heures complémentaires (temps partiel)')}
        ${tuile(a.hs10 ? fmtH(a.hs10) : '—', 'à +10 %')}${tuile(a.hs20 ? fmtH(a.hs20) : '—', 'à +20 %')}${tuile(a.hs50 ? fmtH(a.hs50) : '—', 'à +50 %')}
        ${tuile(fmtH(m.hs || m.compl), 'ce mois-ci')}
      </div>
      ${a.hs > 300 * 60 ? '<p class="alerte-txt small">Le contingent de 360 h approche : au-delà, chaque heure sup ouvre droit à une contrepartie obligatoire en repos.</p>' : ''}
      <h4>Repas et temps de travail</h4>
      <div class="compteurs">
        ${tuile(m.repas, 'repas pris ce mois-ci', `<span>${m.repasMidi} midi · ${m.repasSoir} soir</span>`)}
        ${tuile(a.repas, `repas pris en ${an}`)}
        ${tuile(euros(m.valeurRepas), 'avantage en nature du mois', `<span>${valeurRepas(S.reglages.valeur_repas, debutMois).toFixed(2).replace('.', ',')} € par repas${e.contract === 'apprenti' ? ' × 75 %' : ''}</span>`)}
        ${tuile(fmtH(a.minutes), `travaillées en ${an}`)}
      </div>
      <p class="muted small">Repas comptés quand le salarié est présent pendant le déjeuner staff (11h–11h30) ou le dîner staff (18h–18h30), d'après les pointages, sinon le planning. Corrige si besoin avant la paie.</p>
      <h4>Jours fériés ${an}</h4>
      <p class="small">${anc != null && anc < 12 ? `Ancienneté de ${anc} mois : les jours fériés HCR (10 par an dont 6 garantis, en plus du 1er mai) s'ouvrent après 1 an.` : 'Droit HCR : 10 jours fériés par an dont 6 garantis, en plus du 1er mai. Un férié garanti travaillé est compensé en repos ou payé ; le 1er mai travaillé est payé double.'}</p>
      <table class="table-mini"><tbody>${a.feries.map(f => `<tr><td>${new Date(f.d).toLocaleDateString('fr-FR')} · ${f.nom}</td><td>${f.travaille ? `<strong>Travaillé</strong>${f.d.endsWith('05-01') ? ' · payé double' : ' · à compenser ou payer'}` : f.absence ? esc(TYPES_DEMANDE[f.absence]?.label || 'Absent') : 'Chômé'}</td></tr>`).join('') || '<tr><td class="muted">Aucun férié passé cette année.</td></tr>'}</tbody></table>
      <p class="muted small">${feriesTrav.length} travaillé(s), ${feriesChom.length} chômé(s) à ce jour.</p>
      <p class="muted small">Compteurs indicatifs calculés à partir du planning, des pointages et des absences : à rapprocher de tes bulletins de paie.</p>`;
  } catch (err) { html = `<p class="erreur">${esc(err.message)}</p>`; }
  await modal({ titre: `Compteurs · ${esc(e.first_name)} ${esc(e.last_name || '')}`, corps: html, large: true, actions: [{ spacer: true }, { label: 'Fermer', value: 'ok', cls: 'primary' }] });
}

// ================================================================ HEURES (pointages + récap paie)
async function vueHeures(v) {
  S.moisHeures = S.moisHeures || today().slice(0, 7);
  S.semHeures = S.semHeures || mondayOf(today());
  const jours = weekDays(S.semHeures);
  const [emps, pts, shs, reqs] = await Promise.all([db.employees(), db.pointages(S.semHeures, jours[6]), db.shifts(S.semHeures, jours[6]), db.requests(S.semHeures, jours[6])]);
  S.employees = emps;
  const absSem = reqs.filter(r => r.status === 'acceptee');
  S.absHeures = absSem;
  const auj = today();
  let nonPointes = 0, nbRetards = 0;
  const empsVus = emps.filter(e => e.active || pts.some(p => p.employee_id === e.id));
  const heure = iso => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const duree = p => (p.end_at ? Math.max(0, (new Date(p.end_at) - new Date(p.start_at)) / 60000 - (p.pause || 0)) : 0);
  let lignes = '';
  for (const e of empsVus) {
    lignes += `<tr><th class="emp"><div class="emp-nom"><span class="pastille" style="background:${esc(e.color)}"></span>${esc(nomCourt(e))}</div></th>`;
    let totP = 0, totR = 0;
    for (const d of jours) {
      const prevu = shs.filter(s => s.employee_id === e.id && s.day === d);
      const reels = pts.filter(p => p.employee_id === e.id && p.day === d);
      const mP = prevu.reduce((t, s) => t + shiftMinutes(s), 0), mR = reels.reduce((t, p) => t + duree(p), 0);
      totP += mP; totR += mR;
      const ecart = reels.length && mP ? mR - mP : 0;
      const abs = absSem.filter(a => a.employee_id === e.id && d >= a.date_from && d <= a.date_to);
      const manque = prevu.length && !reels.length && !abs.some(a => a.type !== 'soiree') && d < auj;
      if (manque) nonPointes++;
      const retards = retardsJour(e.id, d, shs, pts, seuilRetard());
      nbRetards += retards.length;
      lignes += `<td class="cell pt ${manque ? 'err non-pointe' : ''}" data-emp="${e.id}" data-day="${d}">
        ${abs.map(a => `<span class="abs ${a.justifiee === false || a.type === 'injustifiee' ? 'injust' : ''}" data-abs="${a.id}">${TYPES_DEMANDE[a.type].icone} ${TYPES_DEMANDE[a.type].court}${a.justifiee === false ? ' · injustifiée' : ''}${a.justificatif ? ' 📎' : ''}</span>`).join('')}
        ${prevu.length ? `<div class="muted small">Prévu ${prevu.map(s => `${fmtHeure(s.start)}–${fmtHeure(s.end)}`).join(' / ')}</div>` : ''}
        ${manque ? '<div class="small alerte-txt">⚠️ Non pointé</div>' : ''}
        ${reels.map(p => `<span class="chip pointe ${p.end_at ? '' : 'encours'}" data-pt="${p.id}">${heure(p.start_at)}–${p.end_at ? heure(p.end_at) : 'en cours'}${p.modifie_par_gerant ? ' ✎' : ''}</span>`).join('')}
        ${retards.map(r => `<div class="small alerte-txt">🐢 ${fmtH(r.minutes)} de retard</div>`).join('')}
        ${Math.abs(ecart) >= 15 ? `<div class="small ${ecart > 0 ? 'plus' : 'moins'}">${ecart > 0 ? '+' : ''}${fmtH(ecart)}</div>` : ''}
        <div class="add petit">+</div></td>`;
    }
    lignes += `<td class="total"><strong>${fmtH(totR)}</strong> réel<div class="muted">${fmtH(totP)} prévu</div></td></tr>`;
  }
  v.innerHTML = `
    <div class="vue-head"><h2>Heures</h2><button class="btn" data-act="releves">✍️ Relevés d'heures à signer</button></div>${aVerifier('heures')}
    <div class="weekbar"><button class="icon-btn" data-sem="-7">‹</button><div class="weektitle"><strong>Pointages · semaine ${fmtWeek(S.semHeures)}</strong></div><button class="icon-btn" data-sem="7">›</button></div>
    <div class="grid-wrap"><table class="grid"><thead><tr><th class="emp">Équipe</th>${jours.map((d, i) => `<th>${JOURS_COURTS[i]}<br>${fmtDay(d)}</th>`).join('')}<th>Total</th></tr></thead><tbody>${lignes || '<tr><td class="vide">Aucun salarié.</td></tr>'}</tbody></table></div>
    ${nonPointes ? `<div class="note">⚠️ ${nonPointes} journée(s) prévue(s) sans pointage cette semaine : touche la case pour indiquer un oubli de pointage, une absence justifiée ou injustifiée.</div>` : ''}
    ${nbRetards ? `<div class="note">🐢 ${nbRetards} retard(s) cette semaine (arrivée plus de ${seuilRetard()} min après l'heure prévue, seuil réglable dans Réglages › Alertes).</div>` : ''}
    <p class="muted small aide">Les salariés pointent sur la tablette pointeuse de l'établissement (à installer dans Réglages). Touche une case pour corriger un pointage (marqué ✎) ou déclarer une absence.</p>
    <div class="card">
      <div class="vue-head"><h3>Récap du mois pour la paie</h3><input type="month" id="mois" value="${S.moisHeures}"></div>${S.admin ? aVerifier('paie') : ''}
      <div id="recap" class="muted">Calcul…</div>
    </div>`;
  $$('[data-sem]', v).forEach(b => b.addEventListener('click', () => { S.semHeures = addDays(S.semHeures, Number(b.dataset.sem)); rendre(); }));
  $('[data-act=releves]', v)?.addEventListener('click', () => ouvrirReleves(S.semHeures < mondayOf(today()) ? S.semHeures : undefined));
  $$('td.pt', v).forEach(td => td.addEventListener('click', ev => {
    const c = ev.target.closest('[data-pt]');
    if (c) return ouvrirPointage(pts.find(p => p.id === c.dataset.pt));
    const ab = ev.target.closest('[data-abs]');
    if (ab) return ouvrirAbsenceExistante(ab.dataset.abs, S.absHeures);
    if (td.classList.contains('non-pointe')) return controlerJour(td.dataset.emp, td.dataset.day);
    ouvrirPointage({ employee_id: td.dataset.emp, day: td.dataset.day });
  }));
  $('#mois', v).addEventListener('change', ev => { S.moisHeures = ev.target.value; recapMois(); });
  recapMois();
}

// Journée prévue sans pointage : oubli, absence justifiée ou injustifiée
async function controlerJour(empId, day) {
  const e = empById(empId);
  const { action } = await modal({
    titre: 'Journée sans pointage',
    sousTitre: `${esc(e?.first_name || '')} · ${fmtDayLong(day)}`,
    corps: '<p>Que s\'est-il passé ?</p>',
    actions: [
      { label: 'Oubli de pointage : saisir les heures', value: 'oubli', cls: 'primary', submit: false },
      { label: 'Absence justifiée…', value: 'justifiee', submit: false },
      { label: 'Absence injustifiée', value: 'injustifiee', cls: 'danger', submit: false },
      { label: 'Annuler', value: 'cancel', submit: false },
    ],
    onOpen: f => $('.dlg-actions', f).classList.add('colonne'),
  });
  if (action === 'oubli') return ouvrirPointage({ employee_id: empId, day });
  if (action === 'justifiee') return poserAbsence(empId, day, 'maladie');
  if (action === 'injustifiee') {
    try { await db.createRequestGerant({ employee_id: empId, type: 'injustifiee', date_from: day, date_to: day, justifiee: false, motif: '' }); toast('Absence injustifiée enregistrée.'); rendre(); }
    catch (err) { toast(err.message); }
  }
}

async function ouvrirPointage(p) {
  const e = empById(p.employee_id);
  const hm = iso => (iso ? new Date(iso).toTimeString().slice(0, 5) : '');
  const { action, form } = await modal({
    titre: p.id ? 'Corriger le pointage' : 'Ajouter un pointage',
    sousTitre: `${esc(e?.first_name || '')} · ${fmtDayLong(p.day)}`,
    corps: `<div class="row"><label>Arrivée<input type="time" name="start" required value="${hm(p.start_at)}"></label>
      <label>Départ<input type="time" name="end" value="${hm(p.end_at)}"></label>
      <label>Pause (min)<input type="number" name="pause" min="0" max="240" step="5" value="${p.pause || 0}"></label></div>
      <p class="muted small">Un départ plus tôt que l'arrivée compte pour le lendemain (service de nuit).</p>`,
    actions: [...(p.id ? [{ label: 'Supprimer', value: 'delete', cls: 'danger', submit: false }] : []), { spacer: true }, { label: 'Annuler', value: 'cancel', submit: false }, { label: 'Enregistrer', value: 'ok', cls: 'primary' }],
  });
  try {
    if (action === 'delete') { await db.deletePointage(p.id); return rendre(); }
    if (action !== 'ok') return;
    const debut = new Date(`${p.day}T${form.start.value}:00`);
    let fin = form.end.value ? new Date(`${p.day}T${form.end.value}:00`) : null;
    if (fin && fin <= debut) fin = new Date(fin.getTime() + 86400000);
    await db.savePointage({ id: p.id, employee_id: p.employee_id, day: p.day, start_at: debut.toISOString(), end_at: fin ? fin.toISOString() : null, pause: form.pause.value });
    rendre();
  } catch (err) { toast(err.message); }
}

// Récap mensuel : heures prévues, réelles, heures sup par semaine (rattachées au mois du jeudi), absences
async function recapMois() {
  const zone = $('#recap');
  const [y, m] = S.moisHeures.split('-').map(Number);
  const debutMois = `${S.moisHeures}-01`, finMois = toISO(new Date(y, m, 0));
  const vRepas = valeurRepas(S.reglages.valeur_repas, debutMois), joursMois = []; for (let d = debutMois; d <= finMois; d = addDays(d, 1)) joursMois.push(d);
  const semaines = [];
  for (let w = mondayOf(debutMois); w <= finMois; w = addDays(w, 7)) { const jeudi = addDays(w, 3); if (jeudi >= debutMois && jeudi <= finMois) semaines.push(w); }
  const from = semaines[0] || debutMois, to = semaines.length ? addDays(semaines[semaines.length - 1], 6) : finMois;
  try {
    const [shs, pts, reqs, mutuelle, mutSal, releves, registre] = await Promise.all([db.shifts(addDays(from, -77), to), db.pointages(from < debutMois ? from : debutMois, to > finMois ? to : finMois), db.requests(from < debutMois ? from : debutMois, to > finMois ? to : finMois),
      S.admin ? db.mutuelle() : null, S.admin ? db.mutuelleSalaries() : [], db.relevesMois(from, to), S.admin ? db.presences().catch(() => []) : []]);
    const duree = p => (p.end_at ? Math.max(0, (new Date(p.end_at) - new Date(p.start_at)) / 60000 - (p.pause || 0)) : 0);
    const lignes = S.employees.filter(e => e.active || shs.some(s => s.employee_id === e.id && s.day >= from)).map(e => {
      let prevu = 0, reel = 0, h10 = 0, h20 = 0, h50 = 0, compl = 0, variable = 0;
      const abs = reqs.filter(r => r.employee_id === e.id && r.status === 'acceptee');
      for (const w of semaines) {
        const fin = addDays(w, 6), js = weekDays(w);
        const sw = shs.filter(s => s.employee_id === e.id && s.day >= w && s.day <= fin);
        const pw = pts.filter(p => p.employee_id === e.id && p.day >= w && p.day <= fin);
        const mPrevu = sw.reduce((t, s) => t + shiftMinutes(s), 0), mReel = pw.reduce((t, p) => t + duree(p), 0);
        prevu += mPrevu; reel += mReel;
        // Jour par jour : les heures pointées, sinon les heures prévues, zéro un jour d'absence. Les congés payés comptent pour déclencher les heures sup.
        const sem = semaineSalarie(e, js, Object.fromEntries(js.map(d => [d, minutesJour(e.id, d, shs, pts, abs)])), abs, registre), retenu = sem.minutes + sem.minutesCp;
        variable += sem.variable;
        const c = Math.round((Number(e.weekly_hours) || 0) * 60);
        if (e.contract !== 'extra' && c >= 35 * 60) {
          // Seulement les heures en plus du contrat : celles d'un contrat à 39, 42 ou 43 h sont déjà dans le salaire mensuel
          const base = Math.max(c, 35 * 60);
          h10 += Math.max(0, Math.min(retenu, 39 * 60) - base); h20 += Math.max(0, Math.min(retenu, 43 * 60) - Math.max(base, 39 * 60)); h50 += Math.max(0, retenu - Math.max(base, 43 * 60));
        } else if (e.contract !== 'extra' && c) compl += Math.max(retenu - c, 0);
      }
      const compte = t => abs.filter(a => a.type === t).reduce((n, a) => {
        let k = 0; for (let d = a.date_from; d <= a.date_to; d = addDays(d, 1)) if (d >= debutMois && d <= finMois && (t !== 'conges' || ouvrable(d))) k++; return n + k;
      }, 0);
      // Masse salariale : salaire mensuel + heures en plus semaine par semaine (sur le réel si pointé)
      // Entrée ou sortie en cours de mois : salaire au prorata des jours du mois
      const vus = joursMois.reduce((t, d) => t + minutesJour(e.id, d, shs, pts, abs), 0), la = joursPresents(e, joursMois, vus, registre) / joursMois.length;
      const fixe = e.contract === 'extra' ? 0 : Math.round((Number(e.salaire_brut) || 0) * la * 100) / 100, brut = fixe + variable;
      const renseigne = !!tauxHoraire(e);
      // Préparation de la paie : repas (avantage en nature), absences non payées, mutuelle, net estimé
      const repas = compteurs(e, { from: debutMois, to: finMois, shifts: shs, pointages: pts, absences: abs, valeurRepas: vRepas, aujourdhui: today(), seuilRetard: seuilRetard() });
      // Jours non payés : 5 par semaine au plus (une semaine entière d'absence = 5 jours de salaire)
      const parSemaine = {}; joursMois.filter(d => abs.some(a => nonPayee(a) && d >= a.date_from && d <= a.date_to)).forEach(d => { const w = mondayOf(d); parSemaine[w] = Math.min(5, (parSemaine[w] || 0) + 1); });
      const joursNonPayes = Object.values(parSemaine).reduce((t, x) => t + x, 0);
      const retenue = Math.min(fixe, Math.round((e.contract === 'extra' ? 0 : Number(e.salaire_brut) || 0) * 12 / 260 * joursNonPayes * 100) / 100);
      const dFixe = detailSalaire(e.weekly_hours, tauxHoraire(e));
      const mutBrut = cotisationMutuelle(mutuelle, mutSal.find(x => x.employee_id === e.id));
      const mut = fixe || brut ? mutBrut : { ...mutBrut, total: 0, salarie: 0, employeur: 0, versement: 0 };   // pas de paie ce mois-ci : rien
      const paie = paieMois({ fixe, hsFixe: e.contract === 'extra' ? 0 : la * dFixe.lignes.filter(x => x.coef > 1).reduce((t, x) => t + x.montant, 0),
        hsVariable: e.contract === 'extra' ? 0 : brut - fixe, variable: e.contract === 'extra' ? brut : 0, an: repas.valeurRepas, retenue, mut });
      const semRel = releves.filter(r => r.employee_id === e.id);
      const signes = semaines.filter(w => semRel.some(r => r.semaine === w && r.statut === 'signe')).length;
      const conteste = semRel.some(r => r.statut === 'conteste');
      return { e, prevu, reel, h10, h20, h50, compl, cp: compte('conges'), maladie: compte('maladie') + compte('at'), sansSolde: compte('sans_solde'),
        injust: abs.filter(a => a.type === 'injustifiee' || a.justifiee === false).reduce((n, a) => { let k = 0; for (let d = a.date_from; d <= a.date_to; d = addDays(d, 1)) if (d >= debutMois && d <= finMois) k++; return n + k; }, 0),
        autres: ['maternite', 'paternite', 'naissance', 'naissance_supp', 'parental', 'familial', 'enfant_malade', 'formation', 'recuperation', 'autre'].reduce((n, t) => n + compte(t), 0),
        repas, retenue, joursNonPayes, mut, paie: renseigne ? paie : null, releves: { signes, total: semaines.length, conteste },
        brut: renseigne ? brut - retenue : 0, cout: renseigne ? coutEmployeur(brut - retenue, S.reglages.taux_charges) + mut.employeur + mut.versement : 0, renseigne };
    });
    S.recap = { lignes, mois: S.moisHeures };
    const moisDemande = S.moisHeures;
    if (S.admin) { await chargerCopilote(finMois); if (S.moisHeures !== moisDemande) return; }
    zone.innerHTML = `<div class="grid-wrap"><table class="grid recap"><thead><tr><th class="emp">Salarié</th><th>Prévu</th><th>Réel pointé</th><th title="Heures sup en plus de celles du contrat">HS 10 %</th><th>HS 20 %</th><th>HS 50 %</th><th>H. compl.</th><th>CP (j)</th><th>Maladie / AT (j)</th><th>Sans solde (j)</th><th>Injustifiées (j)</th><th>Autres abs. (j)</th><th>Retards</th><th>Repas</th><th>Relevés signés</th>${S.admin ? '<th>Brut estimé</th><th>Mutuelle (salarié)</th><th>Net estimé</th><th>Coût employeur</th><th>Paie</th>' : ''}</tr></thead><tbody>
      ${lignes.map((l, i) => `<tr><th class="emp">${esc(l.e.first_name)} ${esc(l.e.last_name || '')}</th><td>${fmtH(l.prevu)}</td><td>${l.reel ? fmtH(l.reel) : '—'}</td><td>${l.h10 ? fmtH(l.h10) : '—'}</td><td>${l.h20 ? fmtH(l.h20) : '—'}</td><td>${l.h50 ? fmtH(l.h50) : '—'}</td><td>${l.compl ? fmtH(l.compl) : '—'}</td><td>${l.cp || '—'}</td><td>${l.maladie || '—'}</td><td>${l.sansSolde || '—'}</td><td>${l.injust ? `<span class="alerte-txt">${l.injust}</span>` : '—'}</td><td>${l.autres || '—'}</td><td>${l.repas.nbRetards ? `<span class="alerte-txt">${l.repas.nbRetards}</span><div class="muted small">${fmtH(l.repas.minutesRetard)}</div>` : '—'}</td><td>${l.repas.repas ? `${l.repas.repas}<div class="muted small">${euros(l.repas.valeurRepas)}</div>` : '—'}</td><td>${l.releves.total ? `<span class="${l.releves.conteste ? 'alerte-txt' : l.releves.signes < l.releves.total ? 'muted' : ''}">${l.releves.signes}/${l.releves.total}${l.releves.conteste ? ' ⚠️' : l.releves.signes === l.releves.total ? ' ✓' : ''}</span>` : '—'}</td>${S.admin ? `<td>${l.renseigne ? `${euros(l.paie.brut)}${l.retenue ? `<div class="muted small">absences −${euros(l.retenue)}</div>` : ''}` : '<span class="muted">salaire ?</span>'}</td><td>${l.mut.salarie ? euros(l.mut.salarie) : l.mut.versement ? `+${euros(l.mut.versement)}` : l.mut.renseignee ? '—' : '<span class="muted">?</span>'}</td><td>${l.renseigne ? `≈ ${euros(l.paie.net)}${l.maladie ? '<div class="muted small">hors maladie</div>' : ''}` : '—'}</td><td>${l.renseigne ? `<strong>${euros(l.cout)}</strong>` : '—'}</td><td class="paie-actions"><button class="btn petit" data-tese="${i}">TESE</button><button class="btn petit" data-depot="${l.e.id}" title="Déposer la fiche de paie">🔒</button></td>` : ''}</tr>`).join('')}
      </tbody>${S.admin ? `<tfoot><tr><th class="emp">Masse salariale</th><td colspan="14"></td><td><strong>${euros(lignes.reduce((t, l) => t + (l.paie?.brut || 0), 0))}</strong></td><td></td><td></td><td><strong>${euros(lignes.reduce((t, l) => t + l.cout, 0))}</strong></td><td></td></tr></tfoot>` : ''}</table></div>
      ${S.admin ? tauxMois(lignes, joursMois) : ''}
      ${S.admin ? `<p class="muted small">Masse salariale estimée : salaire brut mensuel + heures sup ou complémentaires majorées (+ heures des extras avec 10 % d'indemnité de congés payés), charges patronales estimées à ${Number(S.reglages.taux_charges)} % (modifiable dans Réglages). Hors primes, avantages en nature repas et aides : à faire valider par ton cabinet de paie.</p>` : ''}
      ${S.admin ? `<p class="muted small"><strong>Préparation de la paie</strong>, calculée automatiquement : les <strong>repas</strong> sont comptés jour par jour d'après les heures pointées (et signées dans les relevés) quand le salarié est présent pendant le repas du personnel, valorisés à ${vRepas.toFixed(2).replace('.', ',')} € (avantage en nature HCR, ajouté au brut puis retiré du net) ; les <strong>absences</strong> sans solde ou injustifiées retirent chacune 1/5 du salaire de la semaine, 5 jours par semaine au plus ; une entrée ou une sortie en cours de mois réduit le salaire au prorata des jours ; la <strong>mutuelle</strong> suit Réglages › Mutuelle ; le <strong>net</strong> est une estimation (cotisations salariales d'environ 21,5 %, réduites sur les heures sup). Arrêt maladie, primes et congés : le cabinet de paie ou le TESE les calcule. Relevés signés : semaines du mois signées par le salarié.</p>` : ''}
      <p class="muted small">Retards : arrivées pointées plus de ${seuilRetard()} min après le début prévu du créneau (seuil réglable dans Réglages › Alertes), avec le total des minutes. Les heures réellement travaillées sont déjà comptées dans le réel pointé : un retard ne justifie pas à lui seul une retenue supplémentaire sur salaire (sanction pécuniaire interdite).</p>
      <p class="muted small">Colonnes HS : seulement les heures sup <strong>en plus du contrat</strong> (pour un contrat à 39 h, les 4 heures sup de chaque semaine sont déjà payées dans le salaire mensuel). Heures sup calculées semaine par semaine (une semaine compte dans le mois où tombe son jeudi), jour par jour sur les heures pointées, sinon sur le prévu, et zéro un jour d'absence. Les congés payés comptent pour déclencher les heures sup (Cour de cassation, 10 septembre 2025). À faire valider par ton cabinet de paie.</p>
      ${S.admin ? '<p class="muted small">Colonne <strong>Paie</strong> : « TESE » prépare la saisie de la fiche sur le service gratuit de l\'Urssaf à partir de ces chiffres ; 🔒 dépose la fiche de paie (PDF) dans le coffre-fort du salarié.</p>' : ''}
      <div class="boutons">${S.admin ? '<button class="btn primary" id="btn-tese-print">🖨️ Imprimer les fiches de saisie TESE du mois</button>' : ''}<button class="btn" id="btn-csv">Télécharger pour le comptable (CSV)</button></div>
      ${S.admin ? aVerifier('paie') : ''}`;
    $('#btn-csv').addEventListener('click', exporterCSV);
    $('#btn-tese-print')?.addEventListener('click', () => imprimerTese(lignes, S.moisHeures, vRepas));
    $$('[data-tese]', zone).forEach(b => b.addEventListener('click', () => assistantTese(lignes[Number(b.dataset.tese)], S.moisHeures, vRepas)));
    $$('[data-depot]', zone).forEach(b => b.addEventListener('click', () => coffreEmploye(empById(b.dataset.depot), { periode: S.moisHeures })));
  } catch (err) { zone.textContent = err.message; }
}

// Masse salariale du mois ÷ ventes hors taxes du mois (vendu, puis objectif de l'année pour les jours restants)
function tauxMois(lignes, joursMois) {
  const cout = lignes.reduce((t, l) => t + l.cout, 0), P = S.copilote?.P;
  if (!P || !cout) return '';
  const v = ventesPeriode(P, joursMois, d => !jourFerme(d)), seuil = Number(S.copilote.R.seuil_equipe) || 35;
  if (!(v.ventes > 0)) return '<p class="note">Taux de masse salariale non affiché : il manque des ventes ce mois-ci. Trace ta route dans <a href="copilote.html">Chiffres › GPS</a> ou saisis les ventes.</p>';
  const p = cout / v.ventes * 100, oublis = joursMois.filter(d => d < today() && !['vendu', 'ferme'].includes(attendu(P, d).source) && !jourFerme(d)).length, sans = lignes.filter(l => !l.renseigne).length;
  return `<div class="note taux-mois"><strong>Masse salariale : <span class="taux ${etatTaux(p, seuil)}">${pourcent(p)}</span> des ventes HT</strong><span class="small">${euros(cout)} pour ${euros(v.ventes)} de ventes : ${euros(v.vendu)} déjà vendus${v.vise ? ` et ${euros(v.vise)} ${joursMois.some(d => attendu(P, d).source === 'objectif') ? 'd\'objectif' : 'prévus'}` : ''}. Repère : ${seuil} %.</span>${oublis ? `<span class="small">⚠️ ${oublis} jour${oublis > 1 ? 's' : ''} passé${oublis > 1 ? 's' : ''} sans ventes saisies, compté${oublis > 1 ? 's' : ''} à l'objectif ou à la prévision.</span>` : ''}${sans ? `<span class="small">⚠️ ${sans} salaire${sans > 1 ? 's' : ''} non renseigné${sans > 1 ? 's' : ''} : le taux est trop bas.</span>` : ''}</div>`;
}

function exporterCSV() {
  const h = m => (m / 60).toFixed(2).replace('.', ',');
  const lignes = [['Salarié', 'Contrat', 'Heures contrat/sem', 'Prévu (h)', 'Réel pointé (h)', 'HS 10% (h)', 'HS 20% (h)', 'HS 50% (h)', 'Heures compl. (h)', 'Congés payés (j)', 'Maladie / AT (j)', 'Sans solde (j)', 'Absences injustifiées (j)', 'Autres absences (j)', 'Retards (nb)', 'Retards (h)', 'Repas pris', 'Avantage nourriture (€)', 'Relevés signés', 'Retenue absences (€)', 'Mutuelle part salarié (€)', 'Mutuelle part employeur (€)', 'Versement santé (€)', 'Brut estimé (€)', 'Net estimé avant impôt (€)', 'Coût employeur estimé (€)']];
  if (!S.admin) lignes[0].splice(-7);
  const eu = x => (Number(x) || 0).toFixed(2).replace('.', ',');
  for (const l of S.recap.lignes) lignes.push([`${l.e.first_name} ${l.e.last_name || ''}`.trim(), l.e.contract, String(l.e.weekly_hours).replace('.', ','), h(l.prevu), h(l.reel), h(l.h10), h(l.h20), h(l.h50), h(l.compl), l.cp, l.maladie, l.sansSolde, l.injust, l.autres, l.repas.nbRetards, h(l.repas.minutesRetard), l.repas.repas, eu(l.repas.valeurRepas), `${l.releves.signes}/${l.releves.total}`, ...(S.admin ? [eu(l.retenue), eu(l.mut.salarie), eu(l.mut.employeur), eu(l.mut.versement), eu(l.paie?.brut), eu(l.paie?.net), eu(l.cout)] : [])]);
  const csv = '﻿' + lignes.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `heures-${S.recap.mois}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ================================================================ RÉGLAGES
function vueReglages(v) {
  v.innerHTML = `
    <h2>Réglages</h2>
    <div class="card" id="carte-etab"></div>
    <div class="card" id="carte-abo" hidden></div>
    <div class="card" id="carte-aide" hidden></div>
    <div class="card"><h3>Compte gérant</h3><p class="muted">${esc(S.user.email)}</p>
      <div class="boutons"><button class="btn" id="btn-mdp">Changer mon mot de passe</button><button class="btn" id="btn-logout">Se déconnecter</button></div></div>
    <div class="card" id="carte-alertes"></div>
    <div class="card"><h3>✅ Règles légales</h3>
      <p class="small">Code du travail, convention collective HCR, minima conventionnels (au ${MINIMA_DATE}) et RGPD : vérifiés le <strong>${new Date(`${REGLES_VERIFIEES}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}</strong>. Une vérification est faite chaque mois et l'appli est mise à jour en cas de changement.</p></div>
    <div class="card"><h3>Masse salariale</h3>
      <label>Taux de charges patronales estimé (%)<input type="number" id="taux-charges" min="0" max="80" step="0.5" value="${Number(S.reglages.taux_charges)}"></label>
      <p class="muted small">Sert à estimer le coût employeur (salaire brut + charges). Avec la réduction générale de cotisations, il est plus faible près du SMIC et plus élevé au-dessus : demande le taux réel moyen à ton cabinet de paie. Les salaires ne sont visibles que par toi, jamais par l'équipe.</p>
      <label>Valeur d'un repas (avantage en nature HCR, €)<input type="number" id="valeur-repas" min="0" max="20" step="0.01" value="${valeurRepas(S.reglages.valeur_repas, today())}"></label>
      <p class="muted small">En HCR, un repas fourni est évalué à 1 minimum garanti (4,35 € depuis le 1er juin 2026, 4,25 € avant). La valeur légale du mois est appliquée toute seule. Apprentis : 75 %.</p>
      <h3 style="margin-top:1rem">Point mort (CA à réaliser)</h3>
      ${S.copilote?.regle ? '<p class="note">Tes charges sont réglées dans le <a href="copilote.html">Copilote › Réglages</a> : le planning utilise les mêmes chiffres.</p>' : ''}
      <div ${S.copilote?.regle ? 'hidden' : ''}>      <div class="row">
        <label>Autres charges fixes par mois (€)<input type="number" id="charges-fixes" min="0" step="10" value="${Number(S.reglages.charges_fixes || 0)}" placeholder="loyer, énergie, assurances, emprunts…"></label>
        <label>Coût matière (% du CA HT)<input type="number" id="taux-matiere" min="0" max="90" step="0.5" value="${Number(S.reglages.taux_matiere ?? 30)}"></label>
      </div>
      <div class="row">
        <label>Autres frais variables (% du CA HT)<input type="number" id="taux-variables" min="0" max="50" step="0.5" value="${Number(S.reglages.taux_variables ?? 5)}"></label>
        <label>TVA moyenne (%)<input type="number" id="tva-moyenne" min="0" max="20" step="0.5" value="${Number(S.reglages.tva_moyenne ?? 10)}"></label>
      </div>
      <p class="muted small">Point mort = (masse salariale chargée + charges fixes hors personnel) ÷ (1 − coût matière − frais variables). Les charges fixes comprennent tout ce qui ne dépend pas du CA : loyer, énergie, assurances, abonnements, comptable, remboursements d'emprunt, etc. Les charges salariales sont déjà dans le brut ; on y ajoute les charges patronales. Affiché en bas du planning, par jour et pour la semaine.</p>
      </div>
      <button class="btn" id="btn-taux">Enregistrer</button></div>
    <div class="card" id="carte-mutuelle"><h3>🩺 Mutuelle d'entreprise</h3><p class="muted small">Chargement…</p></div>
    <div class="card"><h3>Demandes possibles pour les salariés</h3>
      <p class="small">Choisis ce que tes salariés peuvent demander depuis leur espace. Le reste, c'est toi qui le poses (bouton « Poser une absence »).</p>
      <div class="feries-liste" id="types-salaries">${['conges', 'repos', 'soiree', 'recuperation', 'indispo', 'sans_solde', 'formation', 'autre'].map(t => `<label class="check"><input type="checkbox" value="${t}" ${(S.reglages.types_salaries || []).includes(t) ? 'checked' : ''}> <span>${TYPES_DEMANDE[t].icone} ${TYPES_DEMANDE[t].label}</span></label>`).join('')}</div>
      <p class="muted small">Toujours possibles, car ce sont des droits : arrêt maladie, accident du travail, maternité, paternité, naissance, événement familial, enfant malade, congé parental. Le salarié les déclare et tu en prends acte.</p>
      <button class="btn" id="btn-types">Enregistrer</button></div>
    <div class="card"><h3>Jours fériés chômés</h3>
      <p class="small">Choisis chaque année les jours fériés où l'établissement est fermé, puis préviens l'équipe. Un rappel s'affiche à partir du 15 novembre pour l'année suivante.</p>
      <div class="boutons"><button class="btn" data-feries="${Number(today().slice(0, 4))}">${Number(today().slice(0, 4))}</button><button class="btn primary" data-feries="${Number(today().slice(0, 4)) + 1}">${Number(today().slice(0, 4)) + 1}</button></div></div>
    <div class="card"><h3>Pointeuse (tablette de l'établissement)</h3>
      <p class="small">Les salariés pointent uniquement sur une tablette fixe, dans l'établissement, avec leur code personnel à 4 chiffres. Pour installer la pointeuse : sur la tablette, ouvre Schedule, connecte-toi avec ton compte gérant, puis touche le bouton ci-dessous. La tablette se déconnecte de ton compte et reste en mode pointeuse.</p>
      <ul class="liste" id="liste-pointeuses"><li class="muted">Chargement…</li></ul>
      ${localStorage.getItem('schedule-pointeuse')
        ? '<p class="small"><strong>Cet appareil est une pointeuse.</strong></p><div class="boutons"><button class="btn primary" id="btn-retour-pointeuse">Revenir à la pointeuse</button><button class="btn" id="btn-stop-pointeuse">Arrêter le mode pointeuse ici</button></div>'
        : '<button class="btn primary" id="btn-pointeuse">Faire de cet appareil la pointeuse</button>'}</div>
    <div class="card"><h3>Installer l'appli</h3><p class="small">Sur iPhone : ouvre ${esc(CONFIG.appUrl)} dans Safari, puis Partager → « Sur l'écran d'accueil ». Sur Android : menu de Chrome → « Installer l'application ». Une fois connecté dans l'appli installée, tu restes connecté.</p></div>
    <div class="card"><h3>Sauvegarde</h3><p class="muted small">Télécharge toutes tes données (équipe, plannings, demandes, pointages).</p><button class="btn" id="btn-export">Exporter mes données</button></div>
    <div class="card"><h3>Règles contrôlées</h3><ul class="small regles">
      <li>Durée maximale par jour : 11 h en cuisine, 11 h 30 pour les autres postes (HCR).</li>
      <li>Amplitude de 13 h maximum en cas de coupure (11 h de repos entre deux journées).</li>
      <li>48 h maximum par semaine, 46 h en moyenne sur 12 semaines.</li>
      <li>35 h de repos d'affilée une fois par semaine, 2 jours de repos par semaine (1,5 jour garanti).</li>
      <li>Pause de 20 min dès 6 h de travail.</li>
      <li>Heures sup HCR : +10 % de la 36e à la 39e heure, +20 % de la 40e à la 43e, +50 % au-delà.</li>
      <li>Mineurs : 8 h par jour, 35 h par semaine, 12 h de repos, pas de travail entre 22 h et 6 h.</li>
      <li>Pas de créneau sur une absence accordée, ni après 18 h sur une soirée off.</li></ul>
      <p class="muted small">Ces contrôles t'alertent, ils ne remplacent pas ton cabinet social. Fais signer chaque semaine le décompte des heures (feuille imprimable depuis le planning).</p></div>
    <div class="card"><h3>Données personnelles (RGPD)</h3><p class="small">Schedule ne garde que le nécessaire : identité, poste, contrat, heures prévues et pointées, demandes d'absence, téléphone facultatif. Données hébergées en France (Paris). Le pointage n'utilise ni géolocalisation ni photo. Les alertes (retards, pointages manquants, demandes) ne sont envoyées qu'aux responsables qui les ont choisies, sans jamais indiquer le motif médical ou familial d'une absence, et sont effacées au bout de 90 jours. Informe ton équipe de l'utilisation de l'outil et de ses finalités (planning, suivi du temps de travail, paie, alertes de retard aux responsables) par une note ou le règlement intérieur. Chacun peut demander l'accès à ses données ou leur rectification. Conserve les décomptes d'heures au moins 1 an, puis supprime les salariés partis.</p></div>`;
  $('#btn-logout', v).addEventListener('click', deconnexion);
  $('#btn-export', v).addEventListener('click', exporter);
  carteEtablissement($('#carte-etab', v));
  carteAbonnement($('#carte-abo', v));
  if (CONFIG.commercial) import('./aide-client.js').then(m => m.carteAide($('#carte-aide', v), { niveau: S.niveau })).catch(() => {});
  $('#btn-mdp', v).addEventListener('click', changerMdp);
  chargerPointeuses();
  carteMutuelle($('#carte-mutuelle', v), S.employees).catch(err => { $('#carte-mutuelle', v).textContent = err.message; });
  carteAlertes($('#carte-alertes', v), {
    admin: true, reglages: S.reglages,
    onSeuil: async n => { S.reglages = await db.saveReglages({ seuil_retard: n }); },
  });
  $('#btn-types', v).addEventListener('click', async () => {
    try { S.reglages = await db.saveReglages({ types_salaries: $$('#types-salaries input:checked', v).map(i => i.value) }); toast('Demandes possibles enregistrées.'); } catch (e) { toast(e.message); }
  });
  $$('[data-feries]', v).forEach(b => b.addEventListener('click', () => ouvrirFeries(Number(b.dataset.feries))));
  $('#btn-pointeuse', v)?.addEventListener('click', installerPointeuse);
  $('#btn-retour-pointeuse', v)?.addEventListener('click', async () => { await db.signOut(); location.href = 'pointeuse.html'; });
  $('#btn-stop-pointeuse', v)?.addEventListener('click', () => { localStorage.removeItem('schedule-pointeuse'); toast('Cet appareil n\'est plus une pointeuse. Pense à la retirer de la liste.'); rendre(); });
  $('#btn-taux', v).addEventListener('click', async () => {
    try {
      S.reglages = await db.saveReglages({
        taux_charges: Number($('#taux-charges', v).value) || 0, valeur_repas: Number($('#valeur-repas', v).value) || 0,
        charges_fixes: Number($('#charges-fixes', v).value) || 0, taux_matiere: Number($('#taux-matiere', v).value) || 0,
        taux_variables: Number($('#taux-variables', v).value) || 0, tva_moyenne: Number($('#tva-moyenne', v).value) || 0,
      });
      toast('Réglages enregistrés.');
    } catch (e) { toast(e.message); }
  });
}

async function exporter() {
  // Export complet de l'établissement (v21) ; sinon l'export d'origine
  try {
    const x = await db.exportComplet();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(x, null, 2)], { type: 'application/json' }));
    a.download = `schedule-export-complet-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    return toast('Export complet téléchargé : garde-le en lieu sûr.');
  } catch { /* base pas encore en v21 */ }
  try {
    const [emps, shifts, reqs, pts] = await Promise.all([db.employees(), db.shifts('2000-01-01', '2100-12-31'), db.requests('2000-01-01', '2100-12-31'), db.pointages('2000-01-01', '2100-12-31')]);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ exporte_le: new Date().toISOString(), etablissement: CONFIG.etablissement, employes: emps, creneaux: shifts, demandes: reqs, pointages: pts }, null, 2)], { type: 'application/json' }));
    a.download = `schedule-sauvegarde-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch (e) { toast(e.message); }
}

// ---------------------------------------------------------------- Pointeuses
async function chargerPointeuses() {
  const ul = $('#liste-pointeuses');
  try {
    const liste = await db.pointeuses();
    ul.innerHTML = liste.length ? liste.map(p => `<li><div class="info"><strong>📟 ${esc(p.nom)}</strong><span class="muted small">Installée le ${new Date(p.created_at).toLocaleDateString('fr-FR')}${p.derniere_utilisation ? ` · dernier pointage le ${new Date(p.derniere_utilisation).toLocaleDateString('fr-FR')}` : ''}</span></div><div class="boutons"><button class="btn danger" data-retirer="${p.id}">Retirer</button></div></li>`).join('') : '<li class="muted">Aucune pointeuse installée.</li>';
    $$('[data-retirer]', ul).forEach(b => b.addEventListener('click', async () => {
      if (!await confirmer('Retirer cette pointeuse ?', 'La tablette ne pourra plus enregistrer de pointage. Les pointages déjà faits sont conservés.', 'Retirer', true)) return;
      try { await db.retirerPointeuse(b.dataset.retirer); chargerPointeuses(); } catch (e) { toast(e.message); }
    }));
  } catch (e) { ul.innerHTML = `<li class="erreur">${esc(e.message)}</li>`; }
}

async function installerPointeuse() {
  const { action, form } = await modal({
    titre: 'Faire de cet appareil la pointeuse',
    corps: `<p class="small">À faire uniquement sur la tablette qui restera dans l'établissement. Ton compte gérant sera déconnecté de cet appareil : il n'affichera plus que la pointeuse.</p>
      <label>Nom de la tablette<input name="nom" maxlength="40" value="Tablette comptoir" required></label>`,
    actions: [{ label: 'Annuler', value: 'cancel', submit: false }, { spacer: true }, { label: 'Installer la pointeuse', value: 'ok', cls: 'primary' }],
  });
  if (action !== 'ok') return;
  try {
    const jeton = await db.creerPointeuse(form.nom.value.trim());
    localStorage.setItem('schedule-pointeuse', jeton);
    await db.signOut();
    location.href = 'pointeuse.html';
  } catch (e) { toast(e.message); }
}

// ================================================================ IMPRESSION ET ENVOI (planning de l'équipe uniquement)
// Sur l'affichage et les messages, les absences restent discrètes : on n'indique jamais le motif (maladie, famille…)
function libellePublic(type) {
  return { conges: 'Congés', repos: 'Repos', soiree: 'Soirée off', recuperation: 'Repos' }[type] || 'Absent';
}

function lignesPlanning() {
  const jours = weekDays(S.week), fin = jours[6];
  const emps = trierParGroupe(S.employees.filter(e => S.shifts.some(s => s.employee_id === e.id && s.day >= S.week && s.day <= fin) || (e.active && S.absences.some(a => a.employee_id === e.id && a.date_to >= S.week && a.date_from <= fin))));
  const ligne = (e, d) => S.shifts.filter(s => s.employee_id === e.id && s.day === d).sort((a, b) => shiftSpan(a).start - shiftSpan(b).start);
  const cellule = (e, d) => {
    const abs = absencesDu(e.id, d).map(a => libellePublic(a.type));
    const sh = ligne(e, d).map(s => `${fmtHeure(s.start)}–${fmtHeure(s.end)}${s.pause ? ` (pause ${textePauses(s)})` : ''}`);
    return [...new Set(abs), ...sh];
  };
  return { jours, emps, ligne, cellule };
}

async function imprimer(decompte = false) {
  const { jours, emps, ligne, cellule } = lignesPlanning();
  if (!emps.length) return toast('Rien à imprimer cette semaine.');
  // Feuille de décompte : heures réelles reprises des pointages de la semaine (pause déduite)
  let pts = [];
  if (decompte) {
    try { pts = await db.pointages(jours[0], jours[6]); }
    catch { toast('Pointages illisibles (connexion ?) : la colonne « réel » reste à remplir à la main.'); }
  }
  const reel = (empId, d) => {
    const l = pts.filter(p => p.employee_id === empId && p.day === d);
    if (!l.length) return null;
    if (l.some(p => !p.end_at)) return { encours: true, m: 0 };
    return { m: l.reduce((t, p) => t + Math.max(0, Math.round((new Date(p.end_at) - new Date(p.start_at)) / 60000) - (Number(p.pause) || 0)), 0) };
  };
  let h;
  if (!decompte) {
    // Même présentation que le tableau en ligne : groupes salle / cuisine, créneaux colorés, pauses staff, total d'heures
    h = `<div class="pp-entete"><div class="pp-logo">S</div><div><div class="pp-titre">${esc(CONFIG.etablissement)} · Planning de l'équipe</div><div class="pp-sous">Semaine ${fmtWeek(S.week)}</div></div></div>
      <table class="pp"><thead><tr><th class="pp-nom">Équipe</th>${jours.map((d, i) => `<th class="${S.feriesChomes?.[d] ? 'pp-ferie' : ''}">${JOURS[i]}<br><span>${fmtDay(d)}</span>${S.feriesChomes?.[d] ? `<br><em>${esc(S.feriesChomes[d])} · fermé</em>` : ''}</th>`).join('')}<th class="pp-total">Total</th></tr></thead><tbody>`;
    if (infosActives()) {
      h += `<tr class="pp-infos"><td class="pp-nom">🕐 <strong>Restaurant</strong></td>${jours.map(d => `<td>${esc(horairesDu(d).texte)}</td>`).join('')}<td></td></tr>`;
      if (jours.some(commentaireDu)) h += `<tr class="pp-infos pp-com"><td class="pp-nom">📝 <strong>Infos du jour</strong></td>${jours.map(d => `<td>${esc(commentaireDu(d))}</td>`).join('')}<td></td></tr>`;
    }
    let groupe = null;
    for (const e of emps) {
      const total = jours.reduce((t, d) => t + ligne(e, d).reduce((u, s) => u + shiftMinutes(s), 0), 0);
      if (e.role !== groupe) {
        groupe = e.role;
        h += `<tr class="pp-groupe g-${groupe}"><td colspan="${jours.length + 2}">${GROUPES[groupe]?.icone || ''} ${GROUPES[groupe]?.label || POSTES[groupe]}</td></tr>`;
      }
      h += `<tr class="g-${e.role}"><td class="pp-nom"><span class="pp-pastille" style="background:${esc(e.color)}"></span><strong>${esc(e.first_name)} ${esc(e.last_name || '')}</strong></td>`;
      for (const d of jours) {
        const abs = [...new Set(absencesDu(e.id, d).map(a => libellePublic(a.type)))];
        const sh = ligne(e, d);
        h += `<td>${abs.map(a => `<div class="pp-abs">${a}</div>`).join('')}${sh.map(x => `<div class="pp-chip" style="background:${esc(e.color)}">${fmtHeure(x.start)} – ${fmtHeure(x.end)}${x.pause ? `<small>☕ ${textePauses(x)}</small>` : ''}</div>`).join('')}${!abs.length && !sh.length ? '<span class="pp-repos">Repos</span>' : ''}</td>`;
      }
      h += `<td class="pp-total"><strong>${fmtH(total)}</strong></td></tr>`;
    }
    h += `</tbody></table>
      <p class="pp-legende">☕ Pauses repas : ${CONFIG.pausesStaff.map(p => `${p.label} ${fmtHeure(p.start)}–${fmtHeure(p.end)}`).join(' · ')}${S.published ? ` · Publié le ${new Date(S.published.published_at).toLocaleDateString('fr-FR')}` : ''}</p>`;
    // Aperçu : tient sur une page A4 paysage (ou taille, marges et place choisies à la main)
    return apercuImpression(h, { titre: `Imprimer le planning · semaine ${fmtWeek(S.week)}` });
  } else {
    // Feuille de décompte hebdomadaire à émarger (HCR)
    const analyse = analyser();
    h = `<h1>Décompte hebdomadaire de la durée du travail, semaine ${fmtWeek(S.week)}</h1>
      <p>${esc(CONFIG.etablissement)} · Heures réelles reprises de la pointeuse (pauses déduites) ; un jour sans pointage reste à compléter à la main. À vérifier et faire signer par chaque salarié (convention collective HCR). À conserver au moins 1 an.</p>
      <table><thead><tr><th>Salarié</th>${jours.map((d, i) => `<th>${JOURS_COURTS[i]} ${fmtDay(d)}<br>prévu / réel</th>`).join('')}<th>Total prévu</th><th>Total réel</th><th class="sign">Signature</th></tr></thead><tbody>`;
    for (const e of emps) {
      h += `<tr><td>${esc(e.first_name)} ${esc(e.last_name || '')}</td>`;
      let totalReel = 0, complet = true;
      for (const d of jours) {
        const m = ligne(e, d).reduce((t, s) => t + shiftMinutes(s), 0), r = reel(e.id, d);
        if (r && !r.encours) totalReel += r.m;
        if ((!r && m) || r?.encours) complet = false;
        h += `<td>${m ? fmtH(m) : '—'} / ${r ? (r.encours ? 'en cours' : fmtH(r.m)) : (m ? '______' : '—')}</td>`;
      }
      h += `<td>${fmtH(analyse[e.id].total)}</td><td>${totalReel || complet ? fmtH(totalReel) + (complet ? '' : ' + ____') : ''}</td><td class="sign"></td></tr>`;
    }
    h += '</tbody></table>';
  }
  $('#print').innerHTML = h;
  window.print();
}

// Texte du planning de l'équipe (sans coûts, heures sup ni alertes)
function textePlanning() {
  const { jours, emps, cellule } = lignesPlanning();
  let t = `Planning ${CONFIG.etablissement} · semaine ${fmtWeek(S.week)}\n`;
  jours.forEach((d, i) => {
    const qui = emps.map(e => { const c = cellule(e, d); return c.length ? `${e.first_name} ${c.join(' / ')}` : ''; }).filter(Boolean);
    t += `\n${JOURS[i]} ${fmtDay(d)} : ${qui.length ? qui.join(' · ') : 'fermé / personne'}`;
    if (infosActives()) {
      const h = horairesDu(d).texte, c = commentaireDu(d);
      if (h || c) t += `\n   ${[h && `🕐 ${h}`, c && `📝 ${c}`].filter(Boolean).join(' · ')}`;
    }
  });
  const { ligne } = lignesPlanning();
  t += '\n\nTotal de la semaine :';
  for (const e of emps) t += `\n${e.first_name} : ${fmtH(jours.reduce((s, d) => s + ligne(e, d).reduce((u, x) => u + shiftMinutes(x), 0), 0))}`;
  t += `\n\nTon planning à jour dans l'appli : ${CONFIG.appUrl}`;
  return { texte: t, emps };
}

// Données du planning pour l'image envoyée à l'équipe
const COULEURS_GROUPE = { salle: ['#dde9f5', '#24476b', '#f1f6fb'], cuisine: ['#f6e1d0', '#7a3d14', '#fbf3ec'], direction: ['#e6e2f1', '#4b3d72', '#f3f1f8'] };
function donneesPlanning() {
  const { jours, emps, ligne } = lignesPlanning();
  const infos = [];
  if (infosActives()) {
    infos.push({ label: '🕐 Restaurant', valeurs: jours.map(d => horairesDu(d).texte || '') });
    if (jours.some(commentaireDu)) infos.push({ label: '📝 Infos du jour', valeurs: jours.map(d => commentaireDu(d) || '') });
  }
  const lignesImg = [];
  let groupe = null;
  for (const e of emps) {
    const [fond, texte, fondLigne] = COULEURS_GROUPE[e.role] || ['#ece8dc', '#1d1d1b', '#fff'];
    if (e.role !== groupe) { groupe = e.role; lignesImg.push({ groupe: `${GROUPES[groupe]?.icone || ''} ${GROUPES[groupe]?.label || POSTES[groupe] || ''}`.trim(), fond, texte }); }
    const total = jours.reduce((t, d) => t + ligne(e, d).reduce((u, s) => u + shiftMinutes(s), 0), 0);
    lignesImg.push({
      nom: `${e.first_name} ${e.last_name ? e.last_name[0] + '.' : ''}`.trim(), couleur: e.color || '#2f6b4f', fond: fondLigne, total: fmtH(total),
      cellules: jours.map(d => ({
        abs: [...new Set(absencesDu(e.id, d).map(a => libellePublic(a.type)))],
        creneaux: ligne(e, d).map(x => ({ h: `${fmtHeure(x.start)} – ${fmtHeure(x.end)}`, pause: x.pause ? textePauses(x) : '' })),
      })),
    });
  }
  return {
    emps,
    image: {
      etablissement: CONFIG.etablissement, semaine: fmtWeek(S.week),
      jours: jours.map((d, i) => ({ nom: JOURS[i], date: fmtDay(d), ferie: S.feriesChomes?.[d] || '' })),
      infos, lignes: lignesImg,
      legende: `☕ Pauses repas : ${CONFIG.pausesStaff.map(p => `${p.label} ${fmtHeure(p.start)}–${fmtHeure(p.end)}`).join(' · ')}`,
      pied: `Ton planning à jour dans l'appli : ${CONFIG.appUrl} · envoyé le ${new Date().toLocaleDateString('fr-FR')}`,
    },
  };
}

async function envoyerPlanning() {
  const { emps, image } = donneesPlanning();
  if (!emps.length) return toast('Rien à envoyer cette semaine.');
  const { texte } = textePlanning();
  const tels = [...new Set(emps.filter(e => e.active && e.phone).map(e => e.phone.replace(/[^0-9+]/g, '')))].filter(Boolean);
  const sujet = `Planning ${CONFIG.etablissement} · semaine ${fmtWeek(S.week)}`;
  const nomFichier = `Planning ${fmtWeek(S.week)}.png`.replace(/[^\p{L}\p{N} ._-]/gu, '-');
  let img;
  try { img = await imagePlanning(image); } catch { img = null; }
  const fichier = img?.blob ? new File([img.blob], nomFichier, { type: 'image/png' }) : null;
  const peutPartager = !!(fichier && navigator.canShare?.({ files: [fichier] }));
  const message = `${sujet}. Ton planning à jour dans l'appli : ${CONFIG.appUrl}`;
  await modal({
    titre: 'Envoyer le planning à l\'équipe',
    sousTitre: S.published ? '' : '⚠️ Cette semaine n\'est pas encore publiée dans l\'appli.',
    large: true,
    corps: `<p class="small">Le planning part en <strong>image</strong>, comme sur l'écran. Seul le planning de l'équipe y figure : pas de coûts, d'heures sup ni d'alertes, et les absences sont sans motif.</p>
      ${img ? `<div class="img-planning"><img src="${img.url}" alt="Image du planning de la semaine"></div>` : '<p class="erreur">L\'image n\'a pas pu être préparée sur cet appareil : utilise l\'envoi en texte ci-dessous.</p>'}
      <div class="boutons-col">
        ${peutPartager ? '<button type="button" class="btn primary" id="env-partager">📤 Envoyer l\'image (WhatsApp, SMS, e-mail…)</button>' : ''}
        ${img ? `<a class="btn ${peutPartager ? '' : 'primary'}" id="env-telecharger" href="${img.url}" download="${esc(nomFichier)}">⬇️ Enregistrer l'image</a>` : ''}
        ${img && window.ClipboardItem ? '<button type="button" class="btn" id="env-copier-img">📋 Copier l\'image (à coller dans un groupe)</button>' : ''}
      </div>
      ${peutPartager ? '' : img ? '<p class="muted small">Sur ordinateur : enregistre l\'image puis joins-la à ton message (WhatsApp Web, e-mail…), ou copie-la et colle-la directement dans la conversation.</p>' : ''}
      <details class="env-texte"><summary>Envoyer plutôt en texte</summary>
        <textarea class="apercu" readonly rows="8">${esc(texte)}</textarea>
        <div class="boutons-col">
          <a class="btn" href="sms:${tels.join(',')}?&body=${encodeURIComponent(texte)}">Envoyer par SMS${tels.length ? ` (${tels.length} numéro${tels.length > 1 ? 's' : ''})` : ''}</a>
          <a class="btn" href="mailto:?subject=${encodeURIComponent(sujet)}&body=${encodeURIComponent(texte)}">Envoyer par e-mail</a>
          <button type="button" class="btn" id="env-copier">Copier le texte</button>
        </div>
      </details>`,
    actions: [{ spacer: true }, { label: 'Fermer', value: 'ok' }],
    onOpen: f => {
      $('#env-partager', f)?.addEventListener('click', () => navigator.share({ files: [fichier], title: sujet, text: message }).catch(err => { if (err?.name !== 'AbortError') toast('Envoi impossible : enregistre l\'image puis joins-la à ton message.'); }));
      $('#env-copier-img', f)?.addEventListener('click', async () => {
        try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': img.blob })]); toast('Image copiée : colle-la dans la conversation.'); }
        catch { toast('Copie impossible sur cet appareil : enregistre l\'image.'); }
      });
      $('#env-copier', f).addEventListener('click', async () => { try { await navigator.clipboard.writeText(texte); toast('Planning copié.'); } catch { toast('Copie impossible.'); } });
    },
  });
}

// ================================================================ RELEVÉS D'HEURES (décompte hebdomadaire signé)
// Calculés en direct depuis la pointeuse (ils se remplissent au fil de la semaine). Chaque lundi matin, le relevé de la
// semaine précédente part à chaque salarié pour signature électronique ; l'employeur contresigne. Rien ne s'efface.
const fmtMin = m => `${Math.floor((m || 0) / 60)} h ${String((m || 0) % 60).padStart(2, '0')}`;
const dateHeureFr = iso => new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const memeContenu = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);

function etatReleve(x) {
  const r = x.releve;
  const aJour = r && memeContenu(r.contenu, x.direct);
  if (!x.compte) return { cl: 'papier', t: 'Pas de compte Schedule : signature sur papier' };
  if (!r) return { cl: '', t: 'Pas encore envoyé' };
  if (r.statut === 'signe') return aJour ? { cl: 'ok', t: `✓ Signé le ${dateHeureFr(r.signe_le)}` } : { cl: 'warn', t: 'Heures modifiées après signature : à renvoyer' };
  if (r.statut === 'conteste') return { cl: 'err', t: `⚠️ Contesté le ${dateHeureFr(r.signe_le)} : « ${esc(r.commentaire)} »` };
  if (!aJour) return { cl: 'warn', t: 'Heures mises à jour depuis l\'envoi : à renvoyer' };
  return { cl: 'attente', t: r.envoye_le ? `Envoyé le ${dateHeureFr(r.envoye_le)} · en attente de signature` : 'Prêt, pas encore envoyé' };
}

async function ouvrirReleves(semaine) {
  const lundi = mondayOf(today());
  let sem = semaine || addDays(lundi, -7);
  const semaines = Array.from({ length: 27 }, (_, i) => addDays(lundi, -7 * i));
  let liste = [];
  await modal({
    titre: '✍️ Relevés d\'heures',
    sousTitre: 'Les heures pointées de chacun, semaine par semaine. Chaque lundi matin, le relevé de la semaine passée part à chaque salarié pour qu\'il le signe sur son téléphone. Tu peux aussi l\'imprimer et le faire signer à la main.',
    large: true,
    corps: `<label>Semaine <select data-semaine>${semaines.map(s => `<option value="${s}" ${s === sem ? 'selected' : ''}>${s === lundi ? 'Cette semaine (en cours) · ' : ''}${fmtWeek(s)}</option>`).join('')}</select></label>
      <div class="releves-actions"><button type="button" class="btn primary" data-r="imprimer">🖨 Imprimer la feuille</button>
        <button type="button" class="btn" data-r="envoyer">✉️ Envoyer pour signature maintenant</button>
        <button type="button" class="btn" data-r="contresigner">✍️ Contresigner les relevés signés</button></div>
      <div data-releves class="releves-liste"><p class="muted">Chargement…</p></div>
      <p class="muted small">Signature électronique simple (art. 1366 et 1367 du Code civil) : le salarié signe avec son compte personnel et son code pointeuse, le contenu est scellé (empreinte) et ne peut plus être modifié. Une heure corrigée après signature crée une nouvelle version à signer ; l'ancienne reste en archive. À garder au moins 1 an (inspection du travail).</p>`,
    actions: [{ label: 'Fermer', value: 'cancel', submit: false }],
    onOpen: form => {
      const zone = $('[data-releves]', form);
      const rendreListe = async () => {
        zone.innerHTML = '<p class="muted">Chargement…</p>';
        try { liste = await db.relevesSemaine(sem); } catch (e) {
          zone.innerHTML = `<p class="erreur">${esc(/releves_semaine/.test(e.message) ? 'Mise à jour de la base à faire : exécuter supabase/v18.sql.' : e.message)}</p>`; return;
        }
        $('[data-r=envoyer]', form).disabled = sem >= lundi;
        $('[data-r=envoyer]', form).title = sem >= lundi ? 'La semaine n\'est pas finie : elle partira lundi prochain' : '';
        zone.innerHTML = liste.length ? `<table class="tab-rel releves"><thead><tr><th>Salarié</th><th>Heures pointées</th><th>Prévu</th><th>Signature</th><th>Employeur</th></tr></thead><tbody>
          ${liste.map(x => { const e = etatReleve(x), r = x.releve;
            return `<tr><td>${esc(x.nom)}</td><td><b>${fmtMin(x.direct?.total_reel)}</b>${x.direct?.en_cours ? ' <small>(en cours)</small>' : ''}</td><td>${fmtMin(x.direct?.total_prevu)}</td>
              <td class="etat-releve ${e.cl}">${e.t}${x.versions > 1 ? ` <small>(version ${r.version})</small>` : ''}</td>
              <td>${r?.contresigne_le ? `✓ ${esc(r.contresigne_nom)}<br><small>${dateHeureFr(r.contresigne_le)}</small>` : (r && ['signe', 'conteste'].includes(r.statut) ? `<button type="button" class="btn small" data-contre="${r.id}">Contresigner</button>` : '—')}</td></tr>`; }).join('')}
          </tbody></table>` : '<p class="muted">Personne n\'a travaillé cette semaine-là.</p>';
        $$('[data-contre]', zone).forEach(b => b.addEventListener('click', async () => {
          try { await db.releveContresigner(b.dataset.contre); toast('Contresigné ✓'); rendreListe(); } catch (e) { form.erreur(e.message); }
        }));
      };
      $('[data-semaine]', form).addEventListener('change', ev => { sem = ev.target.value; form.erreur(''); rendreListe(); });
      $('[data-r=imprimer]', form).addEventListener('click', () => imprimerReleves(sem, liste));
      $('[data-r=envoyer]', form).addEventListener('click', async ev => {
        ev.target.disabled = true;
        try { const n = await db.relevesEnvoyer(sem); toast(n ? `${n} relevé(s) envoyé(s) pour signature` : 'Rien de nouveau à envoyer'); await rendreListe(); }
        catch (e) { form.erreur(e.message); ev.target.disabled = false; }
      });
      $('[data-r=contresigner]', form).addEventListener('click', async () => {
        const a = liste.filter(x => x.releve && ['signe', 'conteste'].includes(x.releve.statut) && !x.releve.contresigne_le);
        if (!a.length) return toast('Aucun relevé signé à contresigner.');
        if (!await confirmer('Contresigner les relevés ?', `${a.length} relevé(s) signé(s) par les salariés. Ta signature d'employeur sera ajoutée (date et nom).`, 'Contresigner')) return;
        try { for (const x of a) await db.releveContresigner(x.releve.id); toast('Relevés contresignés ✓'); rendreListe(); } catch (e) { form.erreur(e.message); }
      });
      rendreListe();
    },
  });
}

// Feuille imprimable : une fiche par salarié (heures de la pointeuse, signatures électroniques ou cases à signer)
function imprimerReleves(sem, liste) {
  if (!liste.length) return toast('Rien à imprimer pour cette semaine.');
  const jours = weekDays(sem);
  const bloc = x => {
    const c = x.direct || x.releve?.contenu, r = x.releve, aJour = r && memeContenu(r.contenu, x.direct);
    const signeSal = r && aJour && ['signe', 'conteste'].includes(r.statut)
      ? `${r.statut === 'signe' ? 'Signé' : 'Contesté'} électroniquement le ${dateHeureFr(r.signe_le)} (compte et code personnels)${r.statut === 'conteste' ? ` : « ${esc(r.commentaire)} »` : ''}<br><small>Empreinte ${r.empreinte.slice(0, 16)}…</small>`
      : '<span class="ligne-sign"></span>';
    const signeEmp = r && aJour && r.contresigne_le ? `Contresigné électroniquement le ${dateHeureFr(r.contresigne_le)} par ${esc(r.contresigne_nom)}` : '<span class="ligne-sign"></span>';
    return `<section class="rel">
      <h2>${esc(c.salarie)}${c.poste ? ` <small>· ${esc(POSTES[c.poste] || c.poste)}</small>` : ''}</h2>
      <table><thead><tr><th>Jour</th><th>Arrivée – départ (pointeuse)</th><th>Pause</th><th>Heures</th><th>Prévu</th><th>Absence</th></tr></thead><tbody>
      ${c.jours.map((j, i) => `<tr><td>${JOURS_COURTS[i]} ${fmtDay(jours[i])}</td>
        <td>${j.pointages.length ? j.pointages.map(p => `${p.debut} – ${p.fin || 'en cours'}${p.corrige ? ' ✎' : ''}`).join('<br>') : (j.prevu && !j.absence ? '______' : '—')}</td>
        <td>${j.pointages.reduce((t, p) => t + (p.pause || 0), 0) ? fmtMin(j.pointages.reduce((t, p) => t + (p.pause || 0), 0)) : ''}</td>
        <td><b>${j.reel ? fmtMin(j.reel) : (j.pointages.length || !j.prevu ? '—' : '______')}</b></td><td>${j.prevu ? fmtMin(j.prevu) : '—'}</td><td>${esc(j.absence || '')}</td></tr>`).join('')}
      <tr class="tot"><td>Total</td><td></td><td></td><td><b>${fmtMin(c.total_reel)}</b>${c.en_cours ? ' (en cours)' : ''}</td><td>${fmtMin(c.total_prevu)}</td><td></td></tr></tbody></table>
      <div class="signes"><div><b>Signature du salarié</b><br>${signeSal}</div><div><b>Signature de l'employeur</b><br>${signeEmp}</div></div>
    </section>`;
  };
  $('#print').innerHTML = `<style>
      #print .rel { break-inside: avoid; page-break-inside: avoid; margin: 0 0 7mm; }
      #print h1 { font-size: 15pt; margin: 0 0 2mm; } #print h2 { font-size: 12pt; margin: 4mm 0 1.5mm; }
      #print table { width: 100%; border-collapse: collapse; font-size: 9.5pt; } #print th, #print td { border: 1px solid #999; padding: 1.2mm 2mm; text-align: left; vertical-align: top; }
      #print tr.tot td { background: #f1f1f1; } #print .signes { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; margin-top: 2mm; font-size: 9pt; }
      #print .ligne-sign { display: block; height: 12mm; border-bottom: 1px solid #333; }
    </style>
    <h1>Décompte hebdomadaire de la durée du travail · semaine ${fmtWeek(sem)}</h1>
    <p>${esc(CONFIG.etablissement)} · Heures réellement effectuées, reprises de la pointeuse (pauses déduites ; ✎ = pointage corrigé par un responsable). Émargé par le salarié et l'employeur (convention HCR), tenu à la disposition de l'inspection du travail, à conserver au moins 1 an.</p>
    ${liste.map(bloc).join('')}`;
  window.print();
}


// ================================================================ VERSION COMMERCIALE : établissement et abonnement
const jourFr = d => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
const STATUTS_ABO = { interne: 'Établissement interne (sans abonnement)', essai: 'Essai gratuit', actif: 'Abonnement actif', suspendu: 'Suspendu', resilie: 'Résilié' };

function lienPaiement() {
  if (!CONFIG.produit.lienPaiement) return '';
  const u = new URL(CONFIG.produit.lienPaiement);
  if (S.user?.id) u.searchParams.set('client_reference_id', S.user.id);
  if (S.user?.email) u.searchParams.set('prefilled_email', S.user.email);
  return u.toString();
}
// Paiement automatique : choix mois ou année, page sécurisée de Stripe, accès ouvert tout seul au retour
async function abonnerEnLigne() {
  const { action } = await modal({
    titre: 'S\'abonner à Schedule',
    corps: `<p>Choisis ton rythme. Le paiement se fait sur la page sécurisée de Stripe et ton abonnement s'ouvre tout seul.</p>
      <p class="muted small">Prix hors taxes, la TVA s'ajoute. Renouvellement automatique, arrêt quand tu veux dans Réglages › Abonnement. Tes données restent exportables, abonné ou non.</p>`,
    actions: [{ label: 'Fermer', value: 'cancel', submit: false }, { spacer: true }, { label: `Au mois · ${CONFIG.produit.prixMensuel}`, value: 'mois' }, { label: `À l'année · ${CONFIG.produit.prixAnnuel}`, value: 'an', cls: 'primary' }],
  });
  if (action !== 'mois' && action !== 'an') return;
  try { location.href = (await db.abonnementStripe({ action: 'payer', modules: ['schedule'], rythme: action, retour: CONFIG.appUrl })).url; } catch (e) { toast(e.message); }
}
async function sAbonner() {
  if (CONFIG.produit.paiementAuto) return abonnerEnLigne();
  const lien = lienPaiement();
  const { action } = await modal({
    titre: 'S\'abonner à Schedule',
    corps: `${CONFIG.produit.prix ? `<p><strong>${esc(CONFIG.produit.prix)}</strong></p>` : ''}
      ${lien ? '<p class="small">Le paiement se fait sur la page sécurisée de notre prestataire de paiement. Ton abonnement est activé dès réception du paiement (au plus tard le jour ouvré suivant).</p>'
        : `<p class="small">Pour t'abonner, écris-nous${CONFIG.produit.support ? ` à <a href="mailto:${esc(CONFIG.produit.support)}">${esc(CONFIG.produit.support)}</a>` : ''} : nous t'envoyons le lien de paiement.</p>`}
      <p class="muted small">Tes données restent consultables et exportables à tout moment, abonné ou non.</p>`,
    actions: [{ label: 'Fermer', value: 'cancel', submit: false }, { spacer: true }, ...(lien ? [{ label: 'Payer en ligne', value: 'ok', cls: 'primary', submit: false }] : [])],
  });
  if (action === 'ok' && lien) window.open(lien, '_blank', 'noopener');
}

// Bandeau au-dessus des écrans : jours d'essai restants, fin d'essai, abonnement bientôt à renouveler
function bandeauAbonnement() {
  const a = abonnementActuel();
  let b = $('#bandeau-abo');
  if (!b) { b = document.createElement('div'); b.id = 'bandeau-abo'; $('#vue').before(b); }
  b.className = ''; b.innerHTML = '';
  if (!a || ['interne', 'aucun', 'a_creer'].includes(a.statut) || !S.admin) return;
  const j = a.jours_restants;
  let texte = '', fin = !a.ok;
  if (!a.ok) texte = a.statut === 'essai' ? 'Ton essai gratuit est terminé : le planning et l\'équipe ne peuvent plus être modifiés. La pointeuse, les relevés et l\'export restent disponibles.'
    : 'Ton abonnement n\'est plus actif : le planning et l\'équipe ne peuvent plus être modifiés. La pointeuse, les relevés et l\'export restent disponibles.';
  else if (a.statut === 'essai') texte = j > 0 ? `Essai gratuit : encore ${j} jour${j > 1 ? 's' : ''} (jusqu'au ${jourFr(a.fin)}).` : `Essai gratuit terminé : encore quelques jours de grâce pour t'abonner.`;
  else if (a.statut === 'actif' && j != null && j <= 15) texte = j >= 0 ? `Ton abonnement se termine le ${jourFr(a.fin)}.` : 'Ton abonnement est arrivé à échéance : renouvelle-le pour continuer.';
  if (!texte) return;
  b.className = `bandeau-abo${fin ? ' fin' : ''}`;
  b.innerHTML = `<span>${esc(texte)}</span><button class="btn ${fin ? 'primary' : ''}" type="button">S'abonner</button>`;
  b.querySelector('button').addEventListener('click', sAbonner);
}

// Réglages › Mon établissement : nom, créneaux rapides et pauses repas du personnel
function carteEtablissement(el) {
  const creneaux = CONFIG.creneaux, pauses = CONFIG.pausesStaff;
  const ligneCreneau = (c = {}) => `<div class="row creneau-ligne">
      <label>Nom<input data-k="label" maxlength="20" value="${esc(c.label || '')}" placeholder="ex. Soir"></label>
      <label>Début<input type="time" data-k="start" value="${esc(c.start || '')}"></label><label>Fin<input type="time" data-k="end" value="${esc(c.end || '')}"></label>
      <label>Pause (min)<input type="number" data-k="pause" min="0" max="120" step="5" value="${Number(c.pause) || 0}"></label>
      <label>Coupure : reprise<input type="time" data-k="start2" value="${esc(c.start2 || '')}"></label><label>Fin<input type="time" data-k="end2" value="${esc(c.end2 || '')}"></label>
      <button type="button" class="btn petit" data-suppr title="Retirer">✕</button></div>`;
  el.innerHTML = `<h3>🏠 Mon établissement</h3>
    <label>Nom affiché dans l'appli et sur les plannings<input id="nom-etab" maxlength="80" value="${esc(CONFIG.etablissement)}"></label>
    <h4 class="sous-titre">Créneaux rapides (planning)</h4><div id="liste-creneaux">${creneaux.map(ligneCreneau).join('')}</div>
    <button type="button" class="btn petit" id="ajout-creneau">＋ Ajouter un créneau</button>
    <h4 class="sous-titre">Pauses repas du personnel</h4>
    <p class="muted small">Retirées automatiquement des heures quand un créneau couvre ces horaires.</p>
    <div id="liste-pauses">${[0, 1].map(i => `<div class="row pause-ligne"><label>Nom<input data-k="label" maxlength="30" value="${esc(pauses[i]?.label || '')}"></label>
      <label>Début<input type="time" data-k="start" value="${esc(pauses[i]?.start || '')}"></label><label>Fin<input type="time" data-k="end" value="${esc(pauses[i]?.end || '')}"></label></div>`).join('')}</div>
    <button class="btn" id="btn-etab">Enregistrer</button>`;
  el.querySelector('#ajout-creneau').addEventListener('click', () => { if ($$('.creneau-ligne', el).length < 10) el.querySelector('#liste-creneaux').insertAdjacentHTML('beforeend', ligneCreneau()); });
  el.addEventListener('click', e => { if (e.target.closest('[data-suppr]')) e.target.closest('.creneau-ligne').remove(); });
  el.querySelector('#btn-etab').addEventListener('click', async () => {
    const lire = sel => $$(sel, el).map(l => Object.fromEntries($$('[data-k]', l).map(i => [i.dataset.k, i.type === 'number' ? Number(i.value) || 0 : i.value.trim()])));
    const cr = lire('.creneau-ligne').filter(c => c.label && c.start && c.end).map(c => (c.start2 && c.end2 ? c : (({ start2, end2, ...x }) => x)(c)));
    const pa = lire('.pause-ligne').filter(p => p.label && p.start && p.end);
    const nom = $('#nom-etab', el).value.trim();
    if (!nom) return toast('Indique le nom de l\'établissement.');
    if (!cr.length) return toast('Garde au moins un créneau (nom, début et fin).');
    try {
      S.reglages = await db.saveReglages({ nom_etablissement: nom, creneaux: cr, pauses_staff: pa });
      appliquerEtablissement({ ...(abonnementActuel() || {}), nom, creneaux: cr, pauses_staff: pa });
      toast('Établissement enregistré.');
    } catch (e) { toast(/nom_etablissement|creneaux/.test(e.message) ? 'Mise à jour de la base à faire : exécuter supabase/v21.sql.' : e.message); }
  });
}

// Réglages › Abonnement (version commerciale) : état, paiement, conditions acceptées, communications, résiliation
function carteAbonnement(el) {
  const a = abonnementActuel();
  if (!a || (!CONFIG.commercial && ['interne', 'aucun', 'a_creer'].includes(a.statut)) || a.statut === 'aucun') return;
  el.hidden = false;
  const docsAJour = a.cgu_version === CONFIG.documents.cgu && a.dpa_version === CONFIG.documents.dpa;
  el.innerHTML = `<h3>💳 Abonnement</h3>
    <p><strong>${esc(STATUTS_ABO[a.statut] || a.statut)}</strong>${a.fin ? ` · jusqu'au ${jourFr(a.fin)}` : ''}${a.ok ? '' : ' · <span class="erreur">modifications bloquées</span>'}</p>
    ${CONFIG.produit.prix ? `<p class="small">Tarif : ${esc(CONFIG.produit.prix)}</p>` : ''}
    ${a.statut !== 'interne' ? '<div class="boutons"><button class="btn primary" id="btn-abonner">S\'abonner / renouveler</button></div>' : ''}
    ${a.statut !== 'interne' && S.niveau === 'proprietaire' ? `
      <h4 class="sous-titre">Conditions acceptées</h4>
      <p class="small">Conditions générales : version du ${esc(jourFr(a.cgu_version) || '—')} · Accord de traitement des données : version du ${esc(jourFr(a.dpa_version) || '—')}
        · <a href="legal.html#conditions" target="_blank" rel="noopener">lire</a></p>
      ${docsAJour ? '' : `<p class="alerte small">Une nouvelle version des conditions est en vigueur (${esc(jourFr(CONFIG.documents.cgu))}).</p><button class="btn" id="btn-docs">Lire et accepter la nouvelle version</button>`}
      <label class="check long"><input type="checkbox" id="chk-comm" ${a.communications ? 'checked' : ''}> <span>Recevoir des nouvelles de Schedule (facultatif)</span></label>
      <h4 class="sous-titre">Résiliation</h4>
      ${a.resiliation_demandee_le ? `<p class="small">Résiliation demandée le ${esc(new Date(a.resiliation_demandee_le).toLocaleDateString('fr-FR'))} : elle prend effet à la fin de la période en cours. Pense à exporter tes données.</p><button class="btn" id="btn-resil-non">Annuler la résiliation</button>`
        : '<p class="muted small">Sans engagement : la résiliation prend effet à la fin de la période en cours. Avant, exporte toutes tes données (bouton « Exporter mes données » plus bas). Elles sont ensuite conservées 3 mois puis supprimées.</p><button class="btn danger" id="btn-resil">Résilier l\'abonnement</button>'}` : ''}
    ${CONFIG.produit.support ? `<p class="muted small">Une question ? <a href="mailto:${esc(CONFIG.produit.support)}">${esc(CONFIG.produit.support)}</a></p>` : ''}`;
  el.querySelector('#btn-abonner')?.addEventListener('click', sAbonner);
  el.querySelector('#btn-docs')?.addEventListener('click', async () => {
    if (!await confirmer('Nouvelle version des conditions', 'J\'ai lu et j\'accepte les conditions générales d\'utilisation et de vente et l\'accord de traitement des données en vigueur (lien « lire » ci-dessus).', 'J\'accepte')) return;
    try { await db.accepterDocuments(); appliquerEtablissement(await db.abonnement()); toast('Conditions acceptées.'); carteAbonnement(el); } catch (e) { toast(e.message); }
  });
  el.querySelector('#chk-comm')?.addEventListener('change', async e => { try { await db.communications(e.target.checked); toast('Choix enregistré.'); } catch (err) { toast(err.message); } });
  el.querySelector('#btn-resil')?.addEventListener('click', async () => {
    if (!await confirmer('Résilier l\'abonnement ?', 'La résiliation prend effet à la fin de la période en cours. Exporte d\'abord toutes tes données : elles seront supprimées 3 mois après la fin de l\'abonnement.', 'Résilier', true)) return;
    try { if (CONFIG.produit.paiementAuto) await db.abonnementStripe({ action: 'arreter', oui: true });   // plus aucun prélèvement
      appliquerEtablissement(await db.resiliation(true)); toast('Résiliation enregistrée.'); carteAbonnement(el); } catch (e) { toast(e.message); }
  });
  el.querySelector('#btn-resil-non')?.addEventListener('click', async () => {
    try { if (CONFIG.produit.paiementAuto) await db.abonnementStripe({ action: 'arreter', oui: false });
      appliquerEtablissement(await db.resiliation(false)); toast('Résiliation annulée.'); carteAbonnement(el); } catch (e) { toast(e.message); }
  });
}
