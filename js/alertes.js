// Alertes des responsables (gérant, managers, administrateurs) : cloche en haut de l'écran,
// choix des alertes et notifications sur le téléphone.
import { db } from './data.js';
import { $, $$, esc, toast, modal } from './ui.js';

// Doit correspondre aux types et aux réglages par défaut de supabase/v15.sql (alerte_defaut, alerte_admin_seul)
export const TYPES_ALERTES = [
  { groupe: 'Demandes d\'absence', types: [
    { id: 'demande', icone: '📨', label: 'Nouvelle demande à valider', aide: 'Congés, jour off, soirée off, récupération…', defaut: true },
    { id: 'absence', icone: '📝', label: 'Absence déclarée par un salarié', aide: 'Arrêt maladie, accident du travail, événement familial, enfant malade… Le motif n\'apparaît jamais dans la notification (écran verrouillé) : il se lit dans l\'appli.', defaut: true },
    { id: 'justificatif', icone: '📎', label: 'Justificatif reçu', defaut: true },
    { id: 'annulation', icone: '↩️', label: 'Demande annulée par le salarié', defaut: false },
  ] },
  { groupe: 'Pointage', types: [
    { id: 'non_pointe', icone: '⏰', label: 'Salarié pas arrivé', aide: '{seuil} min après l\'heure prévue, sans pointage ni absence posée (semaines publiées).', defaut: true },
    { id: 'retard', icone: '🐢', label: 'Arrivée en retard', aide: 'Pointage d\'arrivée plus de {seuil} min après l\'heure prévue.', defaut: true },
    { id: 'oubli_depart', icone: '🚪', label: 'Départ non pointé', aide: 'Toujours « en service » 1 h après la fin prévue (10 h après l\'arrivée s\'il n\'y avait pas de créneau).', defaut: true },
    { id: 'depassement', icone: '⚠️', label: 'Durée maximale de travail dépassée', aide: 'Journée pointée au-delà de 11 h en cuisine, 11 h 30 pour les autres postes, 8 h pour un mineur, ou mineur pointé entre 22 h et 6 h.', defaut: true },
    { id: 'code_bloque', icone: '🔐', label: 'Code pointeuse bloqué', aide: '5 codes faux d\'affilée sur la tablette.', defaut: true },
    { id: 'depart_anticipe', icone: '🏃', label: 'Départ en avance', aide: 'Départ pointé plus de {seuil} min avant la fin prévue.', defaut: false },
    { id: 'hors_planning', icone: '❔', label: 'Pointage sans créneau prévu', defaut: false },
  ] },
  { groupe: 'Planning et administratif', types: [
    { id: 'publication', icone: '📅', label: 'Planning de la semaine suivante pas publié', aide: 'Rappel le jeudi à 10 h, puis chaque jour jusqu\'à la publication.', defaut: true },
    { id: 'titre_sejour', icone: '🪪', label: 'Titre de travail qui expire', aide: '60, 30 et 7 jours avant, puis à l\'expiration (registre du personnel).', defaut: true, admin: true },
    { id: 'fin_contrat', icone: '📄', label: 'Fin de CDD, d\'apprentissage ou de stage', aide: '15 jours avant la date de fin prévue au registre.', defaut: true, admin: true },
    { id: 'periode_essai', icone: '🤝', label: 'Fin ou renouvellement de période d\'essai', aide: '1 semaine avant la fin de l\'essai (et plus tôt si le délai pour prévenir le salarié est long) : renouvellement à faire signer ou lettre de fin.', defaut: true, admin: true },
  ] },
  { groupe: 'Factures', types: [
    { id: 'facture_payer', icone: '💶', label: 'Facture à payer', aide: 'Quelques jours avant la date limite, le jour même, puis chaque semaine de retard. Délais réglés dans Documents › Fournisseurs.', defaut: true, admin: true },
  ] },
  { groupe: 'Relevés d\'heures', types: [
    { id: 'releve_conteste', icone: '⚠️', label: 'Relevé d\'heures contesté par un salarié', aide: 'Le salarié n\'est pas d\'accord avec ses heures de la semaine : son explication est dans l\'alerte.', defaut: true },
  ] },
  { groupe: 'Mode d\'emploi', types: [
    { id: 'probleme', icone: '🛟', label: 'Problème signalé dans le mode d\'emploi', aide: 'Avec la solution proposée par l\'assistant : à régler dans l\'espace gérant › Problèmes.', defaut: true },
  ] },
];
const TOUS = TYPES_ALERTES.flatMap(g => g.types);
const icone = t => TOUS.find(x => x.id === t)?.icone || '🔔';

const A = { admin: false, aller: null, minuterie: null, ecoute: false, init: false };

// ---------------------------------------------------------------- Cloche
export function initAlertes({ admin, aller }) {
  A.admin = admin; A.aller = aller;
  const b = $('#btn-alertes');
  b.hidden = false;
  b.onclick = ouvrirAlertes;
  rafraichir();
  clearInterval(A.minuterie);
  A.minuterie = setInterval(() => { if (document.visibilityState === 'visible') rafraichir(); }, 120000);
  if (!A.ecoute) {
    A.ecoute = true;
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !$('#btn-alertes').hidden) rafraichir(); });
    // Notification touchée alors que l'appli était déjà ouverte
    navigator.serviceWorker?.addEventListener('message', ev => {
      if (ev.data?.type !== 'alerte' || $('#btn-alertes').hidden) return;
      rafraichir();
      allerVers(ev.data.vue);
    });
  }
  // Téléphone déjà autorisé : on le rattache au compte connecté (utile après une reconnexion)
  rattacherAppareil();
}

export function arreterAlertes() {
  clearInterval(A.minuterie);
  const b = $('#btn-alertes');
  if (b) b.hidden = true;
}

// Vue à ouvrir : un onglet de l'espace, sinon la liste des alertes
export function allerVers(vue) {
  if (vue === 'probleme') { location.href = '/caisse/#problemes'; return; }   // problèmes du mode d'emploi : espace gérant
  if (vue === 'factures') { location.href = '/caisse/documents/?vue=payer'; return; }
  if (vue === 'releves') {   // mon propre relevé à signer : dans mon espace salarié
    sessionStorage.setItem('schedule-vue-init', 'releves');
    import('./app.js').then(m => m.ouvrirEspace('perso'));
    return;
  }
  if (vue && $(`#tabs button[data-vue="${vue}"]`)) A.aller?.(vue);
  else ouvrirAlertes();
}

async function rafraichir() {
  try {
    const n = await db.nbAlertesNonLues();
    const p = $('#btn-alertes .badge');
    p.hidden = !n; p.textContent = n > 9 ? '9+' : n;
    if ('setAppBadge' in navigator) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
  } catch { /* hors ligne ou base pas encore à jour */ }
}

function quand(iso) {
  const d = new Date(iso), min = Math.round((Date.now() - d) / 60000);
  if (min < 1) return 'à l\'instant';
  if (min < 60) return `il y a ${min} min`;
  const h = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', 'h');
  const jour = x => x.toDateString();
  if (jour(d) === jour(new Date())) return `aujourd'hui à ${h}`;
  if (jour(d) === jour(new Date(Date.now() - 864e5))) return `hier à ${h}`;
  return `${d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })} à ${h}`;
}

export async function ouvrirAlertes() {
  let liste = [];
  try { liste = await db.alertes(); } catch (e) { return toast(e.message); }
  // Les nouvelles en haut, ouvertes ; les anciennes dans une liste déroulante fermée par sujet
  const T = liste.map((a, i) => ({ a, i })), L = T.filter(x => x.a.lu_le), connus = new Set(TOUS.map(t => t.id));
  const groupes = [['Nouvelles', T.filter(x => !x.a.lu_le)], ...TYPES_ALERTES.map(g => [g.groupe, L.filter(x => g.types.some(t => t.id === x.a.type))]), ['Autres', L.filter(x => !connus.has(x.a.type))]].filter(([, l]) => l.length);
  const ligne = ({ a, i }) => `<li class="${a.lu_le ? '' : 'non-lue'}" data-i="${i}" tabindex="0" role="button">
          <span class="alerte-icone">${icone(a.type)}</span>
          <div class="info"><strong>${esc(a.titre)}</strong>${a.corps ? `<span class="small">${esc(a.corps)}</span>` : ''}<span class="muted small">${quand(a.created_at)}</span></div></li>`;
  const promesse = modal({
    titre: '🔔 Alertes',
    large: true, haut: true,
    corps: liste.length
      ? `${groupes.map(([nom, l]) => { const neuf = nom === 'Nouvelles'; return `<details class="alertes-deroule" ${neuf ? 'open' : ''}><summary><span>${esc(nom)}</span><span class="${neuf ? 'nouv' : 'nb'}" aria-label="${l.length} alerte${l.length > 1 ? 's' : ''}">${l.length}</span></summary><ul class="liste alertes-liste">${l.map(ligne).join('')}</ul></details>`; }).join('')}
         <p class="muted small">Les alertes sont gardées 90 jours.</p>`
      : '<p class="muted">Aucune alerte pour le moment.</p><p class="muted small">Tu choisis ce que tu veux recevoir avec « Choisir mes alertes ».</p>',
    actions: [{ label: 'Choisir mes alertes', value: 'regler', submit: false }, { spacer: true }, { label: 'Fermer', value: 'ok', cls: 'primary' }],
    onOpen: (f, d) => {
      $$('.alertes-liste li', f).forEach(li => {
        const ouvrir = () => {
          const a = liste[Number(li.dataset.i)];
          d.querySelector('button[value=ok]').click();
          if (['probleme', 'releves', 'factures'].includes(a.vue)) setTimeout(() => allerVers(a.vue), 50);
          else if (a.vue && $(`#tabs button[data-vue="${a.vue}"]`)) setTimeout(() => A.aller?.(a.vue), 50);
        };
        li.addEventListener('click', ouvrir);
        li.addEventListener('keydown', ev => { if (ev.key === 'Enter') ouvrir(); });
      });
    },
  });
  if (liste.some(a => !a.lu_le)) db.marquerAlertesLues().then(rafraichir).catch(() => {});
  const { action } = await promesse;
  if (action === 'regler') reglerAlertes();
}

// Fenêtre de réglage (managers, ou depuis la cloche)
export async function reglerAlertes() {
  await modal({
    titre: 'Mes alertes et notifications',
    large: true, haut: true,
    corps: '<div id="dlg-alertes"></div>',
    actions: [{ spacer: true }, { label: 'Fermer', value: 'ok', cls: 'primary' }],
    onOpen: f => carteAlertes($('#dlg-alertes', f), { admin: A.admin }),
  });
}

// ---------------------------------------------------------------- Notifications sur le téléphone
const estIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const estInstallee = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushPossible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function nomAppareil() {
  const ua = navigator.userAgent;
  const os = /iphone/i.test(ua) ? 'iPhone' : /ipad/i.test(ua) ? 'iPad' : /android/i.test(ua) ? 'Android' : /mac/i.test(ua) ? 'Mac' : /windows/i.test(ua) ? 'Windows' : 'Appareil';
  const nav = /edg\//i.test(ua) ? 'Edge' : /firefox/i.test(ua) ? 'Firefox' : /chrome|crios/i.test(ua) ? 'Chrome' : /safari/i.test(ua) ? 'Safari' : '';
  return `${os}${nav ? ` · ${nav}` : ''}${estInstallee() ? ' (appli)' : ''}`;
}

function octets(b64) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - b64.length % 4) % 4));
  return Uint8Array.from(s, c => c.charCodeAt(0));
}

async function abonnementActuel() {
  if (!pushPossible()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

export async function etatPush() {
  if (!pushPossible()) return estIos() && !estInstallee() ? 'ios' : 'non';
  if (Notification.permission === 'denied') return 'refuse';
  return Notification.permission === 'granted' && await abonnementActuel() ? 'actif' : 'inactif';
}

export async function activerPush() {
  if (!pushPossible()) throw new Error(estIos() ? 'Sur iPhone, installe d\'abord Schedule sur l\'écran d\'accueil (Safari → Partager → « Sur l\'écran d\'accueil »), puis ouvre-la depuis son icône.' : 'Ce navigateur ne gère pas les notifications : utilise Chrome, Safari ou Edge.');
  // La demande d'autorisation doit partir directement du geste (iPhone)
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications refusées : autorise-les dans les réglages du téléphone (Notifications → Schedule), puis réessaie.');
  const reg = await navigator.serviceWorker.ready;
  const cle = await db.clePush();
  let abo = await reg.pushManager.getSubscription();
  const memeCle = abo?.options?.applicationServerKey
    && btoa(String.fromCharCode(...new Uint8Array(abo.options.applicationServerKey))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === cle;
  if (abo && !memeCle) { await abo.unsubscribe().catch(() => {}); abo = null; }
  abo = abo || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: octets(cle) });
  await db.abonnerPush(abo, nomAppareil());
}

async function desactiverPush() {
  const abo = await abonnementActuel();
  if (!abo) return;
  await db.desabonnerPush(abo.endpoint).catch(() => {});
  await abo.unsubscribe().catch(() => {});
}

async function rattacherAppareil() {
  try {
    if (!pushPossible() || Notification.permission !== 'granted') return;
    const abo = await abonnementActuel();
    if (abo) await db.abonnerPush(abo, nomAppareil());
  } catch { /* sans gravité */ }
}

// À la déconnexion : cet appareil ne reçoit plus les alertes du compte
export async function oublierAppareil() {
  try { const abo = await abonnementActuel(); if (abo) await db.desabonnerPush(abo.endpoint); } catch { /* hors ligne */ }
}

// ---------------------------------------------------------------- Carte de réglage
// admin : voit les alertes du registre et règle le seuil de retard (réglage de l'établissement)
export async function carteAlertes(el, { admin, reglages = null, onSeuil = null }) {
  el.innerHTML = '<p class="muted">Chargement…</p>';
  let prefs;
  try { prefs = await db.prefsAlertes(); } catch (e) { el.innerHTML = `<p class="erreur">${esc(e.message)}${/alertes_prefs/.test(e.message) ? ' (lance supabase/v15.sql dans Supabase)' : ''}</p>`; return; }
  const seuil = Number(reglages?.seuil_retard) || 15;
  const coche = t => (prefs[t.id] ?? t.defaut);
  const aide = t => (t.aide || '').replace('{seuil}', `<span class="seuil-txt">${seuil}</span>`);

  const dessinerPush = async () => {
    const zone = $('.push-zone', el);
    const etat = await etatPush();
    const txt = {
      actif: '<p class="small ok-msg">✓ Activées sur cet appareil.</p>',
      inactif: '<p class="small">Reçois tes alertes même quand l\'appli est fermée.</p>',
      refuse: '<p class="small alerte-txt">Notifications bloquées sur cet appareil : autorise-les dans les réglages du téléphone (Notifications → Schedule), puis reviens ici.</p>',
      ios: '<p class="small alerte-txt">Sur iPhone, les notifications ne marchent qu\'avec l\'appli installée : Safari → Partager → « Sur l\'écran d\'accueil », puis ouvre Schedule depuis son icône et reviens ici.</p>',
      non: '<p class="small alerte-txt">Ce navigateur ne gère pas les notifications : utilise Chrome, Safari ou Edge. Les alertes restent visibles dans la cloche 🔔.</p>',
    }[etat];
    zone.innerHTML = `${txt}<div class="boutons">${etat === 'actif'
      ? '<button class="btn" type="button" data-push="test">Envoyer un test</button><button class="btn" type="button" data-push="off">Désactiver sur cet appareil</button>'
      : etat === 'inactif' ? '<button class="btn primary" type="button" data-push="on">Activer sur cet appareil</button>' : ''}</div>`;
    $$('[data-push]', zone).forEach(b => b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        if (b.dataset.push === 'on') { await activerPush(); toast('Notifications activées sur cet appareil.'); }
        if (b.dataset.push === 'off') { await desactiverPush(); toast('Notifications désactivées sur cet appareil.'); }
        if (b.dataset.push === 'test') { await db.testPush(); toast('Notification d\'essai envoyée.'); }
      } catch (e) { toast(e.message); }
      b.disabled = false;
      dessinerPush();
    }));
  };

  el.innerHTML = `
    <h3>🔔 Alertes et notifications</h3>
    <p class="small">Tu reçois les alertes cochées dans la cloche 🔔 en haut de l'écran et, si tu les actives, en notification sur ce téléphone. Chaque responsable (gérant, managers, administrateurs) fait ses propres choix ; on ne reçoit jamais d'alerte sur soi-même.</p>
    <div class="push-zone"><p class="muted small">…</p></div>
    ${admin && onSeuil ? `<label class="seuil-label">Retard toléré avant alerte (minutes)<input type="number" class="seuil-retard" min="5" max="120" step="5" value="${seuil}"></label>` : ''}
    ${TYPES_ALERTES.map(g => {
      const types = g.types.filter(t => admin || !t.admin);
      return types.length ? `<details class="alertes-deroule"><summary><span>${esc(g.groupe)}</span><span class="nb" data-nb></span></summary><div class="alertes-choix">${types.map(t => `<label class="check"><input type="checkbox" value="${t.id}" ${coche(t) ? 'checked' : ''}> <span>${t.icone} ${esc(t.label)}${t.aide ? `<small class="muted">${aide(t)}</small>` : ''}</span></label>`).join('')}</div></details>` : '';
    }).join('')}
    <div class="boutons"><button class="btn primary" type="button" data-enregistrer>Enregistrer mes alertes</button></div>
    <p class="muted small">Données personnelles : les alertes ne sont visibles que par toi, ne contiennent que le prénom, l'initiale du nom et les horaires, et sont effacées au bout de 90 jours. Pense à informer l'équipe que les retards et absences de pointage sont signalés aux responsables.</p>`;
  dessinerPush();
  const compter = () => $$('.alertes-deroule', el).forEach(d => { const c = $$('input', d); $('[data-nb]', d).textContent = `${c.filter(i => i.checked).length} sur ${c.length}`; });
  compter(); $$('.alertes-choix input', el).forEach(i => i.addEventListener('change', compter));

  $('.seuil-retard', el)?.addEventListener('input', ev => $$('.seuil-txt', el).forEach(s => { s.textContent = ev.target.value || '15'; }));
  $('[data-enregistrer]', el).addEventListener('click', async ev => {
    const b = ev.currentTarget;
    b.disabled = true;
    try {
      const choix = {};
      $$('.alertes-choix input', el).forEach(i => { choix[i.value] = i.checked; });
      await db.savePrefsAlertes({ ...prefs, ...choix });
      prefs = { ...prefs, ...choix };
      const s = $('.seuil-retard', el);
      if (s && onSeuil) {
        const n = Math.min(120, Math.max(5, Math.round(Number(s.value) || 15)));
        s.value = n;
        if (n !== seuil) await onSeuil(n);
      }
      toast('Alertes enregistrées.');
    } catch (e) { toast(e.message); }
    b.disabled = false;
  });
}
