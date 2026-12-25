// Démarrage : connexion, première connexion des salariés, puis espace gérant ou salarié.
import { CONFIG } from './config.js';
import { db } from './data.js';
import { $, $$, toast, modal, boutonsMotDePasse } from './ui.js';
import { arreterAlertes, oublierAppareil } from './alertes.js';
import { ouvrirMenuApplis } from './applis.js';

let espace = null;

$('#etab').textContent = CONFIG.etablissement;
$('#login-etab').textContent = CONFIG.commercial ? 'Planning, pointeuse et équipe pour les restaurants' : CONFIG.etablissement;
// Version commerciale : création de compte en ligne et liens légaux de Schedule sur l'écran de connexion
if (CONFIG.commercial) {
  $('#bloc-inscription').hidden = false;
  $('#essai-texte').textContent = `Essai gratuit de ${CONFIG.produit.essaiJours} jours, sans carte bancaire.`;
  $('.login-card').insertAdjacentHTML('beforeend', `<p class="liens-legaux"><a href="decouvrir.html">Découvrir Schedule</a>·<a href="legal.html#mentions">Mentions légales</a>·<a href="legal.html#conditions">CGU / CGV</a>·<a href="legal.html#confidentialite">Confidentialité</a></p>`);
}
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
  $('#form-inscription').hidden = true;
  $('#login-erreur').textContent = '';
  $('#activation-erreur').textContent = '';
}
function montrerInscription(on) {
  $('#form-login').hidden = on;
  $('#form-activation').hidden = true;
  $('#form-inscription').hidden = !on;
  $('#inscription-erreur').textContent = '';
}
$('#btn-vers-inscription').addEventListener('click', () => montrerInscription(true));
$('#btn-inscription-retour').addEventListener('click', () => montrerInscription(false));
if (CONFIG.commercial && params.has('inscription')) montrerInscription(true);

// Inscription d'un nouvel établissement (version commerciale)
$('#form-inscription').addEventListener('submit', async ev => {
  ev.preventDefault();
  const f = ev.target, btn = $('button[type=submit]', f), err = m => { $('#inscription-erreur').textContent = m; };
  if (!f.nom.value.trim()) return err('Indique le nom de ton établissement.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.value.trim())) return err('Adresse e-mail incomplète.');
  if (f.password.value.length < 8) return err('Mot de passe trop court (8 caractères minimum).');
  if (f.password.value !== f.password2.value) return err('Les deux mots de passe ne sont pas identiques.');
  if (!f.cgu.checked || !f.dpa.checked) return err('Pour créer le compte, accepte les conditions générales et l\'accord de traitement des données.');
  btn.disabled = true; err('');
  try {
    const r = await db.inscription({ nom: f.nom.value, email: f.email.value, password: f.password.value, communications: f.communications.checked });
    if (r.confirmer) {
      f.innerHTML = `<p class="ok-msg">✉️ Presque fini ! Un e-mail vient d'être envoyé à <strong>${f.email.value.replace(/[<>&"]/g, '')}</strong>.</p>
        <p class="small">Clique sur le lien qu'il contient pour activer le compte : ton établissement s'ouvrira directement. Pense à regarder dans les indésirables.</p>`;
      return;
    }
    await demarrer();
  } catch (e) { err(e.message); }
  finally { btn.disabled = false; }
});

// Gérant : nouveau mot de passe par e-mail (les salariés, eux, reçoivent un code de leur responsable)
$('#btn-mdp-gerant').addEventListener('click', async () => {
  const deja = $('#form-login').identifiant.value.trim();
  const { action, form } = await modal({
    titre: 'Mot de passe oublié (gérant)',
    corps: `<p class="small">Indique l'e-mail du compte gérant : tu recevras un lien pour choisir un nouveau mot de passe. Salarié : demande un nouveau code à ton responsable.</p>
      <label>E-mail<input type="email" name="email" required value="${deja.includes('@') ? deja.replace(/[<>&"]/g, '') : ''}"></label>`,
    actions: [{ label: 'Annuler', value: 'cancel', submit: false }, { spacer: true }, { label: 'Recevoir le lien', value: 'ok', cls: 'primary' }],
  });
  if (action !== 'ok') return;
  try { await db.motDePasseOublie(form.email.value); toast('E-mail envoyé : clique sur le lien pour choisir un nouveau mot de passe.'); }
  catch (e) { toast(e.message); }
});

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
  // Établissement : création à la première connexion (version commerciale), puis nom, créneaux et pauses propres à l'établissement
  let abo = await db.abonnement();
  if (abo?.statut === 'a_creer' && profil.role === 'gerant' && CONFIG.commercial) {
    const meta = session.user?.user_metadata?.inscription;
    try {
      if (meta?.nom && meta.cgu && meta.dpa) await db.creerEtablissement(meta.nom, meta.communications, meta.cgu, meta.dpa);
      else await creerEtablissementManuel();
      abo = await db.abonnement();
      if (abo?.statut === 'essai') setTimeout(() => toast(`Bienvenue ! Ton essai gratuit de ${CONFIG.produit.essaiJours} jours commence.`), 600);
    } catch (e) { toast(e.message); await db.signOut(); return afficher(false); }
  }
  appliquerEtablissement(abo);
  afficher(true);
  S_profil = profil; S_user = session.user;
  const gestionnaire = profil.role === 'gerant' || ['manager', 'admin'].includes(profil.niveau);
  const choix = sessionStorage.getItem('schedule-espace');
  await ouvrirEspace(gestionnaire && choix !== 'perso' ? 'gestion' : 'perso');
}

let S_profil = null, S_user = null, S_abo = null;
export const abonnementActuel = () => S_abo;

// Nom, créneaux rapides et pauses repas de l'établissement (Réglages › Mon établissement), sinon ceux par défaut
export function appliquerEtablissement(abo) {
  S_abo = abo || S_abo;
  if (abo?.nom) CONFIG.etablissement = abo.nom;
  if (Array.isArray(abo?.creneaux) && abo.creneaux.length) CONFIG.creneaux = abo.creneaux;
  if (Array.isArray(abo?.pauses_staff) && abo.pauses_staff.length) CONFIG.pausesStaff = abo.pauses_staff;
  $('#etab').textContent = CONFIG.etablissement;
}

// Compte gérant sans établissement (inscription interrompue) : nom et acceptations demandés ici
async function creerEtablissementManuel() {
  const { action, form } = await modal({
    titre: 'Créer ton établissement',
    corps: `<label>Nom de l'établissement<input name="nom" maxlength="80" required></label>
      <label class="check long"><input type="checkbox" name="cgu" required> <span>J'accepte les <a href="legal.html#conditions" target="_blank" rel="noopener">conditions générales d'utilisation et de vente</a>.</span></label>
      <label class="check long"><input type="checkbox" name="dpa" required> <span>J'accepte l'<a href="legal.html#traitement" target="_blank" rel="noopener">accord de traitement des données</a> (RGPD).</span></label>
      <label class="check long"><input type="checkbox" name="communications"> <span>J'accepte de recevoir des nouvelles de Schedule (facultatif).</span></label>`,
    actions: [{ label: 'Se déconnecter', value: 'cancel', submit: false }, { spacer: true }, { label: 'Créer', value: 'ok', cls: 'primary' }],
    onOpen: f => { f.valider = () => (!f.nom.value.trim() ? 'Indique le nom.' : !f.cgu.checked || !f.dpa.checked ? 'Accepte les conditions générales et l\'accord de traitement.' : ''); },
  });
  if (action !== 'ok') throw new Error('Établissement non créé.');
  await db.creerEtablissement(form.nom.value, form.communications.checked);
}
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

// Harmonisé avec toutes les applis du Bistrot : le logo « S » ouvre le menu commun des applis (ouvrirMenuApplis),
// et les actions de Schedule (changer d'espace, réglages, déconnexion…) passent dans le bouton ☰ en haut à droite.
// Version commerciale : pas d'applis du Bistrot, le logo ouvre directement le menu de Schedule.
export function menuLogo(items) {
  const brand = $('.topbar .brand');
  let bouton = $('#btn-menu');
  if (!bouton) {
    bouton = document.createElement('button');
    bouton.id = 'btn-menu'; bouton.type = 'button'; bouton.className = 'btn-cloche btn-menu';
    bouton.setAttribute('aria-label', 'Menu de Schedule'); bouton.textContent = '☰';
    $('.topbar').appendChild(bouton);
  }
  const ouvrirMenuSchedule = ev => {
    ev.stopPropagation();
    const ancien = $('#menu-logo');
    if (ancien) { ancien.remove(); return; }
    const m = document.createElement('div');
    m.id = 'menu-logo';
    m.innerHTML = items.map((it, i) => it.separateur ? '<hr>' : `<button data-i="${i}" class="${it.danger ? 'danger' : ''}"><span>${it.icone || ''}</span>${it.label}</button>`).join('');
    document.body.appendChild(m);
    const r = bouton.getBoundingClientRect();
    m.style.left = 'auto'; m.style.right = Math.max(8, Math.round(innerWidth - r.right)) + 'px';
    $$('#menu-logo button').forEach(b => b.addEventListener('click', () => { m.remove(); items[b.dataset.i].action(); }));
    setTimeout(() => document.addEventListener('click', function fermer(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('click', fermer); } }), 0);
  };
  bouton.onclick = ouvrirMenuSchedule;
  brand.classList.add('cliquable');
  brand.setAttribute('role', 'button');
  brand.setAttribute('tabindex', '0');
  brand.setAttribute('aria-label', CONFIG.commercial && !CONFIG.suite ? 'Menu' : 'Changer d\'appli');
  brand.onclick = ev => {
    if (CONFIG.commercial && !CONFIG.suite) return ouvrirMenuSchedule(ev);   // suite vendue : menu commun des modules
    ev.preventDefault(); ev.stopPropagation(); $('#menu-logo')?.remove();
    ouvrirMenuApplis('schedule', brand, []);
  };
  brand.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') brand.onclick(e); };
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

// Déconnexion déclenchée ailleurs (autre onglet, session révoquée) ; lien « nouveau mot de passe » reçu par e-mail
db.onAuth(async (s, evenement) => {
  if (!s && espace) { espace = null; afficher(false); }
  if (evenement === 'PASSWORD_RECOVERY') {
    const { action, form } = await modal({
      titre: 'Choisis ton nouveau mot de passe',
      corps: '<label>Nouveau mot de passe<input type="password" name="p1" minlength="8" required autocomplete="new-password"></label><label>Confirmation<input type="password" name="p2" minlength="8" required autocomplete="new-password"></label>',
      actions: [{ spacer: true }, { label: 'Enregistrer', value: 'ok', cls: 'primary' }],
      onOpen: f => { f.valider = () => (f.p1.value !== f.p2.value ? 'Les deux mots de passe sont différents.' : ''); },
    });
    if (action === 'ok') { try { await db.changerMotDePasse(form.p1.value); toast('Mot de passe modifié.'); demarrer(); } catch (e) { toast(e.message); } }
  }
});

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
