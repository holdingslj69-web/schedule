// Démarrage : connexion, première connexion des salariés, puis espace gérant ou salarié.
import { CONFIG } from './config.js';
import { db } from './data.js';
import { $, $$, toast, modal, boutonsMotDePasse } from './ui.js';
import { arreterAlertes, oublierAppareil } from './alertes.js';
import { APPLIS } from './applis.js';

let espace = null;

$('#etab').textContent = CONFIG.etablissement;
$('#login-etab').textContent = CONFIG.etablissement;
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// Lien d'invitation envoyé au salarié : ?activer=identifiant&code=CODE
const params = new URLSearchParams(location.search);
// Ouverture depuis une notification : ?vue=demandes (ou heures, planning…)
if (params.get('vue')) {
  sessionStorage.setItem('schedule-vue-init', params.get('vue').replace(/[^a-z_]/g, ''));
  sessionStorage.removeItem('schedule-espace');
  if (!params.has('activer')) history.replaceState(null, '', location.pathname);
}
const invitation = params.get('activer');
if (invitation) {
  const f = $('#form-activation');
  montrerActivation(true);
  f.login.value = invitation;
  f.login.readOnly = true;
  if (params.get('code')) { f.code.value = params.get('code'); $('#bloc-code').hidden = true; }
  $('#activation-intro').innerHTML = `Bienvenue ! Ton identifiant est <strong>${invitation.replace(/[^a-z0-9.-]/g, '')}</strong> : note-le, il te servira pour te connecter.<br>Choisis maintenant ton mot de passe.`;
  history.replaceState(null, '', location.pathname);
}

$('#btn-vers-activation').addEventListener('click', () => montrerActivation(true));
$('#btn-vers-login').addEventListener('click', () => montrerActivation(false));

function montrerActivation(on) {
  $('#form-login').hidden = on;
  $('#form-activation').hidden = !on;
  $('#login-erreur').textContent = '';
  $('#activation-erreur').textContent = '';
}

$('#form-login').addEventListener('submit', async ev => {
  ev.preventDefault();
  const f = ev.target, btn = $('button[type=submit]', f);
  $('#login-erreur').textContent = '';
  btn.disabled = true;
  try { await db.signIn(f.identifiant.value, f.password.value); f.reset(); await demarrer(); }
  catch (e) { $('#login-erreur').textContent = e.message; }
  finally { btn.disabled = false; }
});

$('#form-activation').addEventListener('submit', async ev => {
  ev.preventDefault();
  const f = ev.target, btn = $('button[type=submit]', f);
  const err = m => { $('#activation-erreur').textContent = m; };
  if (f.password.value !== f.password2.value) return err('Les deux mots de passe ne sont pas identiques.');
  if (f.password.value.length < 8) return err('Mot de passe trop court (8 caractères minimum).');
  btn.disabled = true; err('');
  try {
    await db.activer(f.login.value.trim().toLowerCase(), f.code.value.trim().toUpperCase(), f.password.value);
    f.reset(); f.login.readOnly = false; $('#bloc-code').hidden = false; montrerActivation(false);
    await demarrer();
    toast('Bienvenue ! Ton compte est prêt.');
  } catch (e) { err(e.message); }
  finally { btn.disabled = false; }
});

async function demarrer() {
  const session = await db.session().catch(() => null);
  // Tablette installée comme pointeuse : on affiche directement la pointeuse
  if (!session && localStorage.getItem('schedule-pointeuse') && !params.has('admin')) { location.replace('pointeuse.html'); return; }
  if (!session) return afficher(false);
  let profil;
  try { profil = await db.profil(); }
  catch (e) { toast(e.message); return afficher(false); }
  if (!profil || profil.role === 'inactif') {
    await db.signOut();
    $('#login-erreur').textContent = profil ? 'Ce compte est désactivé. Rapproche-toi de ton responsable.' : '';
    return afficher(false);
  }
  afficher(true);
  S_profil = profil; S_user = session.user;
  const gestionnaire = profil.role === 'gerant' || ['manager', 'admin'].includes(profil.niveau);
  const choix = sessionStorage.getItem('schedule-espace');
  await ouvrirEspace(gestionnaire && choix !== 'perso' ? 'gestion' : 'perso');
}

let S_profil = null, S_user = null;
// Bascule entre l'espace de gestion (gérant, manager, administrateur) et l'espace salarié
export async function ouvrirEspace(nom) {
  sessionStorage.setItem('schedule-espace', nom);
  arreterAlertes();
  window.scrollTo(0, 0);
  if (nom === 'gestion') {
    const m = await import('./gerant.js');
    espace = m; m.lancer(S_user, S_profil);
  } else {
    const m = await import('./salarie.js');
    espace = m; m.lancer(S_profil.employe, S_profil.niveau);
  }
}

// Menu ouvert en touchant le logo « S » : actions de Schedule, puis les autres applis du Bistrot
export function menuLogo(items) {
  items = [...items, { separateur: true }, ...APPLIS.filter(a => a.id !== 'schedule').map(a => ({ icone: a.lettre, label: a.nom, action: () => { location.href = a.href; } }))];
  const brand = $('.topbar .brand');
  brand.classList.add('cliquable');
  brand.setAttribute('role', 'button');
  brand.setAttribute('aria-label', 'Menu');
  brand.onclick = ev => {
    ev.stopPropagation();
    const ancien = $('#menu-logo');
    if (ancien) { ancien.remove(); return; }
    const m = document.createElement('div');
    m.id = 'menu-logo';
    m.innerHTML = items.map((it, i) => it.separateur ? '<hr>' : `<button data-i="${i}" class="${it.danger ? 'danger' : ''}"><span>${it.icone || ''}</span>${it.label}</button>`).join('');
    document.body.appendChild(m);
    $$('#menu-logo button').forEach(b => b.addEventListener('click', () => { m.remove(); items[b.dataset.i].action(); }));
    setTimeout(() => document.addEventListener('click', function fermer(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('click', fermer); } }), 0);
  };
}

export function aideInstallation() {
  modal({
    titre: 'Installer Schedule sur ton téléphone',
    corps: `<p class="small"><strong>iPhone :</strong> ouvre ${CONFIG.appUrl} dans Safari, touche Partager puis « Sur l'écran d'accueil ».</p>
      <p class="small"><strong>Android :</strong> ouvre l'adresse dans Chrome, menu ⋮ puis « Installer l'application ».</p>
      <p class="small">Connecte-toi une fois dans l'appli installée : tu resteras connecté.</p>`,
    actions: [{ spacer: true }, { label: 'OK', value: 'ok', cls: 'primary' }],
  });
}

function afficher(connecte) {
  $('#ecran-login').hidden = connecte;
  $('#ecran-app').hidden = !connecte;
  if (!connecte) { $('#vue').innerHTML = ''; $('#tabs').innerHTML = ''; arreterAlertes(); }
}

// Déconnexion déclenchée ailleurs (autre onglet, session révoquée)
db.onAuth(s => { if (!s && espace) { espace = null; afficher(false); } });

// Construit la barre d'onglets et gère la navigation entre vues
export function onglets(liste, rendre) {
  const nav = $('#tabs');
  nav.innerHTML = liste.map(o => `<button data-vue="${o.id}"><span>${o.icone}</span>${o.label}<b class="badge" hidden></b></button>`).join('');
  const aller = id => {
    $$('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.vue === id));
    window.scrollTo(0, 0);
    rendre(id);
  };
  $$('#tabs button').forEach(b => b.addEventListener('click', () => aller(b.dataset.vue)));
  aller(liste[0].id);
  return aller;
}

export function badge(id, n) {
  const b = $(`#tabs button[data-vue="${id}"] .badge`);
  if (!b) return;
  b.hidden = !n; b.textContent = n > 9 ? '9+' : n;
}

export async function deconnexion() {
  sessionStorage.removeItem('schedule-espace');
  await oublierAppareil();
  await db.signOut();
  espace = null;
  afficher(false);
}

export async function changerMdp() {
  const { action, form } = await modal({
    titre: 'Changer mon mot de passe',
    corps: '<label>Nouveau mot de passe<input type="password" name="p1" minlength="8" required autocomplete="new-password"></label><label>Confirmation<input type="password" name="p2" minlength="8" required autocomplete="new-password"></label>',
    actions: [{ label: 'Annuler', value: 'cancel', submit: false }, { spacer: true }, { label: 'Enregistrer', value: 'ok', cls: 'primary' }],
    onOpen: f => { f.valider = () => (f.p1.value !== f.p2.value ? 'Les deux mots de passe sont différents.' : ''); },
  });
  if (action !== 'ok') return;
  try { await db.changerMotDePasse(form.p1.value); toast('Mot de passe modifié.'); } catch (e) { toast(e.message); }
}


// Un lien d'invitation ouvert sur un appareil déjà connecté affiche d'abord l'écran d'activation
if (invitation) afficher(false); else demarrer();

// Bouton « œil » sur tous les champs mot de passe, y compris ceux des fenêtres ouvertes plus tard
boutonsMotDePasse();
new MutationObserver(() => boutonsMotDePasse()).observe(document.body, { childList: true, subtree: true });
