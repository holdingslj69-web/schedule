// Menu commun à toutes les applis du Bistrot (comme le menu du logo de Schedule) :
// toucher le logo ouvre la liste des applis pour passer de l'une à l'autre.
// Schedule et la caisse sont sur le même site (le-bistrot.pages.dev, ou holdingslj69-web.github.io en secours) : liens depuis la racine.
// Même fichier dans les deux dépôts.
import { CONFIG } from './config.js';   // js/config.js du dépôt (caisse ou Schedule) : sa version s'affiche en bas des pages
const CAISSE = '/caisse/';
// Version commerciale de Schedule (CONFIG.commercial) : ses propres pages légales, sans les applis du Bistrot
// Suite vendue (CONFIG.suite, construite par vente/construire.py) : tous les modules sur un même site, chacun ouvert s'il est payé
const SUITE = !!CONFIG?.suite, NOM_SUITE = SUITE ? CONFIG.suite.nom : 'Le Bistrot';
export const PAGE_LEGALE = SUITE ? '/schedule/legal.html' : CONFIG?.commercial ? 'legal.html' : CAISSE + 'legal.html';
// ------------------------------------------------------------------ Mode kiosque (tablette fixe du Bistrot)
// Activé par le gérant sur l'appareil (Espace gérant › Appareils) : seules Pointeuse, Caisse et Écran cuisine s'ouvrent,
// toute session personnelle restée sur l'appareil est fermée, on change de personne avec son code (caisse, pointeuse),
// et on n'en sort qu'avec le mot de passe du gérant (kiosque.html). La vraie protection reste la base :
// le jeton de l'appareil ne donne accès qu'à la caisse et à l'écran cuisine.
const CLE_KIOSQUE = 'bistrot-kiosque';
export const PAGE_KIOSQUE = CAISSE + 'kiosque.html';
export function estKiosque() { try { return !!JSON.parse(localStorage.getItem(CLE_KIOSQUE) || 'null')?.actif; } catch { return false; } }
export function activerKiosque(nom) { localStorage.setItem(CLE_KIOSQUE, JSON.stringify({ actif: true, nom: nom || 'Tablette du Bistrot', depuis: new Date().toISOString() })); fermerSessionsPerso(); }
export function quitterKiosque() { localStorage.removeItem(CLE_KIOSQUE); }
function fermerSessionsPerso() {
  for (const k of ['caisse-gerant', 'schedule-session', ...Object.keys(localStorage).filter(x => /^sb-.*-auth-token$/.test(x))]) localStorage.removeItem(k);
}
const PAGES_KIOSQUE = [PAGE_KIOSQUE, CAISSE + 'caisse.html', CAISSE + 'cuisine.html', '/schedule/pointeuse.html', CAISSE + 'legal.html', CAISSE + 'aide/'];
export const APPLIS_KIOSQUE = [
  { id: 'kiosque', lettre: '⌂', nom: 'Accueil de la tablette', sous: 'Pointeuse, caisse, écran cuisine', href: PAGE_KIOSQUE },
  { id: 'pointeuse', lettre: 'P', nom: 'Pointeuse', sous: 'Arrivée, pause, départ (avec son code)', href: '/schedule/pointeuse.html' },
  { id: 'caisse', lettre: 'C', nom: 'Caisse', sous: 'Prise de commande et encaissement', href: CAISSE + 'caisse.html' },
  { id: 'cuisine', lettre: 'K', nom: 'Écran cuisine', sous: 'Bons à préparer', href: CAISSE + 'cuisine.html' },
];
if (typeof window !== 'undefined' && !CONFIG?.commercial && estKiosque()) {
  fermerSessionsPerso();
  const p = location.pathname.replace(/index\.html$/, '');
  if (!PAGES_KIOSQUE.some(x => p === x || (x.endsWith('/') && p.startsWith(x)))) location.replace(PAGE_KIOSQUE);
  // La pointeuse n'a pas de menu par le logo : bouton de retour à l'accueil de la tablette
  else if (p.endsWith('/pointeuse.html')) addEventListener('DOMContentLoaded', () => {
    const a = document.createElement('a');
    a.href = PAGE_KIOSQUE; a.className = 'kiosque-retour'; a.textContent = '⌂ Tablette';
    a.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:50;min-height:44px;display:inline-flex;align-items:center;padding:0 16px;border-radius:999px;background:#1f2a24;color:#f5efe4;text-decoration:none;font:600 15px system-ui;box-shadow:0 4px 14px rgba(0,0,0,.25)';
    document.body.appendChild(a);
  });
}

export const APPLIS = [
  { id: 'schedule', lettre: 'S', nom: 'Schedule', sous: 'Planning, pointeuse, équipe', href: '/schedule/' },
  { id: 'copilote', lettre: '◎', nom: 'Chiffres · Copilote', sous: 'Résultat du jour, prévisions, météo', href: '/schedule/copilote.html' },
  { id: 'primes', lettre: '€', nom: 'Primes', sous: 'Cagnotte, objectifs de l\'équipe', href: '/schedule/primes.html' },
  { id: 'gestion', lettre: 'C', nom: 'Espace gérant', sous: 'Carte, plan de salle, ventes, réglages', href: CAISSE },
  { id: 'caisse', lettre: 'C', nom: 'Caisse', sous: 'Prise de commande et encaissement', href: CAISSE + 'caisse.html' },
  { id: 'cuisine', lettre: 'K', nom: 'Écran cuisine', sous: 'Bons à préparer en cuisine et au bar', href: CAISSE + 'cuisine.html' },
  { id: 'brigade', lettre: 'B', nom: 'Brigade', sous: 'Factures, prix, inventaire, food cost', href: CAISSE + 'brigade/' },
  { id: 'documents', lettre: 'D', nom: 'Documents', sous: 'Factures et documents, rangés et retrouvés', href: CAISSE + 'documents/' },
  { id: 'carte', lettre: 'L', nom: 'La Carte', sous: 'Carte des clients : QR code et papier', href: CAISSE + 'carte/' },
  { id: 'hygiene', lettre: 'H', nom: 'Hygiène', sous: 'Températures, nettoyage, traçabilité, registre', href: CAISSE + 'hygiene/' },
  { id: 'macom', lettre: 'M', nom: 'Ma Com\'', sous: 'Réseaux sociaux, avis clients, idées', href: CAISSE + 'macom/' },
  { id: 'verbatim', lettre: 'V', nom: 'Verbatim', sous: 'Comptes rendus de réunion', href: CAISSE + 'verbatim/' },
  { id: 'site', lettre: 'W', nom: 'Mon site', sous: 'Site internet, réservations, boutique', href: CAISSE + 'site/admin.html' },
  { id: 'fideles', lettre: 'F', nom: 'Les Fidèles du Bistrot', sous: 'Fidélité et abonnement café', href: 'https://fideles-du-seze.pages.dev/' },
  { id: 'aide', lettre: '?', nom: 'Mode d\'emploi', sous: 'Pose ta question, signale un problème', href: CAISSE + 'aide/' },
];

// Journal des erreurs techniques, sur cet appareil seulement : joint aux problèmes signalés depuis le mode d'emploi
// pour trouver la cause. 20 au plus, gardées 3 jours ; e-mails et numéros retirés des messages.
if (typeof window !== 'undefined' && !window.__bistrotErreurs) {
  window.__bistrotErreurs = true;
  const noter = (message, ou = '') => {
    try {
      const m = String(message || 'Erreur inconnue').replace(/[^\s@]+@[^\s@]+/g, '[e-mail]').replace(/\+?\d[\d .-]{7,}\d/g, '[numéro]').slice(0, 300);
      const l = JSON.parse(localStorage.getItem('bistrot-erreurs') || '[]').filter(x => Date.now() - x.t < 3 * 864e5);
      if (l.length && l[l.length - 1].m === m) return;
      l.push({ t: Date.now(), p: location.pathname, m, s: String(ou).slice(0, 120) });
      localStorage.setItem('bistrot-erreurs', JSON.stringify(l.slice(-20)));
    } catch { /* stockage indisponible */ }
  };
  window.addEventListener('error', e => noter(e.message, e.filename ? `${e.filename.split('/').pop()}:${e.lineno}` : ''));
  window.addEventListener('unhandledrejection', e => noter(e.reason?.message || e.reason));
}
// Sur le site Cloudflare, la page d'accueil réunit toutes les applis
if (typeof location !== 'undefined' && !location.hostname.endsWith('github.io') && !CONFIG?.commercial) {
  APPLIS.unshift({ id: 'accueil', lettre: '⌂', nom: 'Toutes les applis', sous: 'Page d\'accueil du Bistrot', href: '/' },
    { id: 'tableau', lettre: '◎', nom: 'Chiffres', sous: 'Où j\'en suis aujourd\'hui', href: CAISSE + 'tableau/' });
}
if (SUITE) {
  Object.assign(APPLIS.find(a => a.id === 'brigade'), { lettre: 'A', nom: 'Achats & Marges', href: CAISSE + 'achats/' });
  const garder = ['schedule', 'copilote', 'primes', 'brigade', 'documents', 'carte', 'hygiene', 'macom', 'aide'];
  for (let i = APPLIS.length - 1; i >= 0; i--) if (!garder.includes(APPLIS[i].id)) APPLIS.splice(i, 1);
  APPLIS.unshift({ id: 'accueil', lettre: '⌂', nom: 'Accueil', sous: 'Tous mes modules', href: '/' });
  APPLIS.push({ id: 'modules', lettre: '⚙︎', nom: 'Réglages', sous: 'Restaurant, modules, accès de l\'équipe', href: '/suite/' });
}
// ------------------------------------------------------------------ Les portes (24/12/2026) : le service, puis cinq portes au lieu d'une liste de 17 applis
// Une porte s'ouvre si l'on a accès à au moins une de ses applis (et si elle n'est pas masquée) ; elle mène à la première.
const SERVICE = SUITE ? ['hygiene'] : ['caisse', 'cuisine', 'hygiene'];
export const PORTES = [
  { id: 'chiffres', lettre: '◎', nom: 'Chiffres', sous: 'Où j\'en suis, prévisions', ids: ['tableau', 'copilote'] },
  { id: 'achats', lettre: 'B', nom: 'Achats', sous: 'Factures, prix, fiches techniques, inventaire', ids: ['brigade', 'documents'] },
  { id: 'equipe', lettre: 'S', nom: 'Équipe', sous: 'Planning, heures, primes', ids: ['schedule', 'primes'] },
  { id: 'clients', lettre: 'L', nom: 'Clients', sous: 'Carte, réseaux, site et boutique, fidélité', ids: ['carte', 'macom', 'site', 'fideles'], groupe: true },
  { id: 'reglages', lettre: '⚙︎', nom: 'Réglages', sous: 'Espace gérant : carte de la caisse, ventes, accès', ids: ['gestion'] },
];
if (SUITE) Object.assign(PORTES.at(-1), { nom: 'Réglages', sous: 'Restaurant, modules, accès de l\'équipe', ids: ['modules'] });
// Ce que la personne voit : null tant qu'on ne la connaît pas (tout est montré, chaque appli contrôle son accès)
const estResponsable = x => !x || ['proprietaire', 'admin', 'manager'].includes(x.niveau);
// Suite vendue : le module de chaque appli (l'équipe sert à tous, elle reste toujours accessible)
const MODULE = { copilote: 'schedule', primes: 'schedule', brigade: 'brigade', documents: 'documents', carte: 'carte', hygiene: 'hygiene', macom: 'macom' };
export const modulePaye = (id, x = infosAccueil()) => !SUITE || !MODULE[id] || !Array.isArray(x?.modules) || x.modules.some(m => m.ouvert && (m.code === MODULE[id] || (id === 'documents' && m.code === 'brigade')));
function appliOuverte(id, x) {
  if (SUITE && (!APPLIS.some(a => a.id === id) || !modulePaye(id, x))) return false;
  if (!x) return true;
  if (id === 'modules') return ['proprietaire', 'admin'].includes(x.niveau);
  if (id === 'schedule') return true;
  if (['copilote', 'primes'].includes(id)) return ['proprietaire', 'admin'].includes(x.niveau);
  if (id === 'fideles') return estResponsable(x);
  return x.acces?.[id] !== undefined ? x.acces[id] !== false : estResponsable(x);
}
function portesVisibles(masquees = new Set()) {
  const x = infosAccueil();
  return PORTES.map(p => {
    const ids = p.ids.filter(id => !masquees.has(id) && appliOuverte(id, x)); if (!ids.length) return null;
    const admin = ['proprietaire', 'admin'].includes(x?.niveau), but = p.id === 'chiffres' && admin && ids.includes('copilote') ? 'copilote' : ids[0];
    return { ...p, ids, href: APPLIS.find(a => a.id === but)?.href || APPLIS.find(a => a.id === ids[0])?.href, n: ids.reduce((s, id) => s + pastille(id), 0), ...(p.id === 'equipe' && !estResponsable(x) ? { nom: 'Mon planning', sous: 'Horaires, demandes, heures' } : {}) };
  }).filter(p => p?.href);
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ------------------------------------------------------------------ Applis affichées (Espace gérant › Applis affichées, supabase/applis_v1.sql)
// Le gérant masque des applis de l'accueil et du menu ; elles restent accessibles (« Afficher les applis masquées »).
// Réglage de l'établissement, gardé aussi sur l'appareil pour s'afficher tout de suite (même sans connexion).
const CLE_MASQUEES = 'bistrot-applis-masquees';
export function applisMasquees() { try { return JSON.parse(localStorage.getItem(CLE_MASQUEES) || '[]'); } catch { return []; } }
export function definirMasquees(liste) {
  try { localStorage.setItem(CLE_MASQUEES, JSON.stringify(liste || [])); } catch { /* stockage indisponible */ }
  appliquerAccueil();
}
// Lecture du réglage dans la base avec la session déjà ouverte sur l'appareil (applis de la caisse ou Schedule)
async function actualiserMasquees() {
  if (typeof localStorage === 'undefined' || (CONFIG?.commercial && !SUITE) || !CONFIG?.supabaseUrl) return;
  let jeton = null;
  for (const k of ['caisse-gerant', 'schedule-session', ...Object.keys(localStorage).filter(x => /^sb-.*-auth-token$/.test(x))]) {
    try { const v = JSON.parse(localStorage.getItem(k) || 'null'); if (v?.access_token && (!v.expires_at || v.expires_at * 1000 > Date.now())) { jeton = v.access_token; break; } } catch { /* clé illisible */ }
  }
  if (!jeton) return;
  try {
    const h = { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: CONFIG.supabaseKey, Authorization: `Bearer ${jeton}` }, body: '{}' };
    const [r, r2, r3] = await Promise.all(['applis_masquees', 'accueil_moi', ...(SUITE ? ['mes_modules'] : [])].map(f => fetch(`${CONFIG.supabaseUrl}/rest/v1/rpc/${f}`, h)));
    if (r.ok) definirMasquees(await r.json());
    if (r2.ok) { const moi = await r2.json(); if (moi) { if (r3?.ok) moi.modules = await r3.json(); localStorage.setItem(CLE_ACCUEIL, JSON.stringify({ ...moi, le: Date.now() })); appliquerAccueil(); } }
  } catch { /* hors ligne : on garde le réglage de l'appareil */ }
}
// ------------------------------------------------------------------ Accueil par rôle et pastilles (supabase/badges_v1.sql)
// accueil_moi() : niveau, poste, accès et nombre de choses à faire par appli ; gardé sur l'appareil (que des nombres).
const CLE_ACCUEIL = 'bistrot-accueil';
export function infosAccueil() {
  try { const x = JSON.parse(localStorage.getItem(CLE_ACCUEIL) || 'null'); return x && Date.now() - (x.le || 0) < 12 * 3600e3 ? x : null; } catch { return null; }
}
export const pastille = id => Number(infosAccueil()?.badges?.[id]) || 0;
// Page d'accueil (scripts/accueil/index.html) : #service (cartes data-appli) puis #portes, dessinées ici selon l'accès de chacun
let toutAfficher = false;
const badge = n => (n ? `<em class="pastille" title="${n} chose${n > 1 ? 's' : ''} à faire">${n > 99 ? '99+' : n}</em>` : '');
function appliquerAccueil() {
  if (typeof document === 'undefined') return;
  const zone = document.getElementById('portes'); if (!zone) return;
  const moi = infosAccueil(), masquees = applisMasquees(), m = new Set(toutAfficher ? [] : masquees);
  const titre = document.getElementById('bonjour'); if (titre && moi?.prenom) titre.textContent = `Bonjour ${moi.prenom}`;
  document.querySelectorAll('#service a.appli').forEach(a => {
    const id = a.dataset.appli; a.hidden = m.has(id) || !appliOuverte(id === 'pointeuse' ? 'schedule' : id, moi);
    a.querySelector('.pastille')?.remove(); a.insertAdjacentHTML('beforeend', badge(pastille(id)));
  });
  const ouverte = !!zone.querySelector('[aria-expanded="true"]'), carte = a => `<a class="appli petite" data-appli="${a.id}" href="${a.href}"><i>${a.lettre}</i><div><b>${esc(a.nom)}</b><span>${esc(a.sous)}</span></div>${badge(pastille(a.id))}</a>`;
  const dedans = p => `<i>${p.lettre}</i><div><b>${esc(p.nom)}</b><span>${esc(p.sous)}</span></div>${badge(p.n)}`;
  zone.innerHTML = portesVisibles(m).map(p => (p.groupe && p.ids.length > 1
    ? `<button type="button" class="appli porte" aria-expanded="${ouverte}">${dedans(p)}</button><div class="sous-portes"${ouverte ? '' : ' hidden'}>${p.ids.map(id => carte(APPLIS.find(a => a.id === id))).join('')}</div>`
    : `<a class="appli" data-porte="${p.id}" href="${p.href}">${dedans(p)}</a>`)).join('')
    + (!m.has('verbatim') && moi && appliOuverte('verbatim', moi) ? carte(APPLIS.find(a => a.id === 'verbatim')) : '');
  zone.querySelectorAll('button.porte').forEach(b => { b.onclick = () => { const o = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', o); b.nextElementSibling.hidden = !o; }; });
  document.querySelectorAll('#service, #portes').forEach(g => { const vide = ![...g.children].some(a => !a.hidden); g.hidden = vide; if (g.previousElementSibling?.tagName === 'H2') g.previousElementSibling.hidden = vide; });
  const noms = masquees.filter(id => APPLIS.some(a => a.id === id) || id === 'pointeuse');
  let lien = document.getElementById('voir-masquees');
  if (!noms.length || !estResponsable(moi)) { lien?.remove(); return; }
  if (!lien) {
    lien = document.createElement('button'); lien.id = 'voir-masquees'; lien.type = 'button'; lien.className = 'voir-masquees';
    lien.onclick = () => { toutAfficher = !toutAfficher; appliquerAccueil(); };
    document.querySelector('main')?.appendChild(lien);
  }
  lien.textContent = toutAfficher ? 'Masquer à nouveau' : `Afficher ce qui est masqué (${noms.length})`;
}
// Suite vendue : page d'un module qui n'est pas (ou plus) dans l'abonnement → un bandeau le dit ; lire et exporter restent possibles
function bandeauModule() {
  const id = Object.keys(MODULE).find(k => !['copilote', 'primes'].includes(k) && location.pathname.startsWith(CAISSE + (k === 'brigade' ? 'achats' : k) + '/'));
  document.getElementById('bandeau-module')?.remove();
  if (!SUITE || !id || location.pathname.endsWith('/voir.html') || modulePaye(id)) return;
  const b = document.createElement('p'); b.id = 'bandeau-module'; b.setAttribute('role', 'status');
  b.style.cssText = 'margin:0;padding:12px 16px;background:#f3e8cf;color:#1f2a24;font:15px/1.4 system-ui;text-align:center';
  b.innerHTML = 'Ce module n\'est pas dans ton abonnement : tu peux lire et exporter, pas ajouter. <a href="/suite/#modules" style="color:inherit;font-weight:700">Voir mes modules</a>';
  document.body.prepend(b);
}
if (typeof window !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', appliquerAccueil); else appliquerAccueil();
  actualiserMasquees().then(() => { if (SUITE) bandeauModule(); });
  if (SUITE) import('/suite/ouverture.js').then(m => { moduleTuto = m.moduleIci; revoirTuto = m.revoirTuto; m.ouverture(CONFIG); }).catch(() => {});   // formulaire de départ et mini-tuto
}

let moduleTuto = null, revoirTuto = null;      // suite vendue : mini-tuto du module ouvert
export function ouvrirMenuApplis(actuelle, ancre, extras = []) {
  if (moduleTuto && revoirTuto) extras = [...extras, { icone: '▷', label: 'Revoir le mini-tuto', action: () => revoirTuto(infosAccueil()?.niveau) }];
  const ancien = document.getElementById('menu-applis');
  if (ancien) { ancien.remove(); return; }
  const m = document.createElement('div');
  m.setAttribute('role', 'navigation');
  m.id = 'menu-applis';
  m.setAttribute('aria-label', SUITE ? 'Mes modules' : 'Applis du Bistrot');
  const r = ancre?.getBoundingClientRect();
  if (r) { m.style.top = Math.round(r.bottom + 8) + 'px'; m.style.left = Math.max(8, Math.round(r.left)) + 'px'; }
  const kiosque = estKiosque();
  const m0 = new Set(applisMasquees()), tout = !!ouvrirMenuApplis.tout; ouvrirMenuApplis.tout = false;
  const masquees = new Set(tout ? [] : [...m0].filter(id => id !== actuelle)), moi = infosAccueil();
  const cachees = kiosque || !estResponsable(moi) ? [] : APPLIS.filter(a => m0.has(a.id) && a.id !== actuelle);
  const rouge = n => (n ? `<em class="pastille">${n > 99 ? '99+' : n}</em>` : '');
  const ligne = (a, { ici = a.id === actuelle, cls = '', n = pastille(a.id) } = {}) => (ici
    ? `<span class="ma-ligne ici ${cls}" aria-current="page"><i>${a.lettre}</i><span><b>${esc(a.nom)}</b><small>Tu es ici</small></span></span>`
    : `<a class="ma-ligne ${cls}" href="${a.href}"><i>${a.lettre}</i><span><b>${esc(a.nom)}</b>${cls ? '' : `<small>${esc(a.sous)}</small>`}</span>${rouge(n)}</a>`);
  const une = id => { const a = APPLIS.find(x => x.id === id); return !a ? '' : id === 'hygiene' ? ligne({ ...a, lettre: '✓', nom: 'À faire', sous: 'Livraison, températures, nettoyage' }) : ligne(a); };
  const corps = kiosque ? APPLIS_KIOSQUE.map(a => ligne(a)).join('')
    : une('accueil') + SERVICE.filter(id => !masquees.has(id) && appliOuverte(id, moi)).map(une).join('')
      + portesVisibles(masquees).map(p => (p.groupe && p.ids.length > 1
        ? `<p class="ma-titre">${esc(p.nom)}</p>` + p.ids.map(id => ligne(APPLIS.find(a => a.id === id), { cls: 'ma-sous' })).join('') + '<hr>'
        : ligne(p, { ici: p.ids.includes(actuelle) && p.href === APPLIS.find(a => a.id === actuelle)?.href, n: p.n }))).join('')
      + (masquees.has('verbatim') || !appliOuverte('verbatim', moi) ? '' : une('verbatim')) + une('aide');
  m.innerHTML = `<p class="ma-titre">${esc(NOM_SUITE)}</p>` + corps
    + (cachees.length && !tout ? `<button class="ma-ligne ma-plus" data-tout><i>＋</i><span><b>Masqué (${cachees.length})</b><small>${esc(cachees.map(a => a.nom).join(', '))}</small></span></button>` : '')
    + (extras.length ? '<hr>' + extras.map((x, i) => `<button class="ma-ligne ${x.danger ? 'danger' : ''}" data-x="${i}"><i>${x.icone || '•'}</i><span><b>${esc(x.label)}</b></span></button>`).join('') : '');
  document.body.appendChild(m);
  m.querySelector('[data-tout]')?.addEventListener('click', e => { e.stopPropagation(); m.remove(); ouvrirMenuApplis.tout = true; ouvrirMenuApplis(actuelle, ancre, extras); });
  m.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', () => { m.remove(); extras[b.dataset.x].action(); }));
  setTimeout(() => document.addEventListener('click', function fermer(e) {
    if (!m.contains(e.target)) { m.remove(); document.removeEventListener('click', fermer, true); }
  }, true), 0);
}

// Le gérant n'a pas de fiche salarié : s'il n'a pas encore donné son prénom, un bandeau le lui demande une fois
// (enregistré dans son compte, repris par toutes les applis). enregistrer(prenom) appelle la fonction prenom_definir.
export function proposerPrenom(prenom, enregistrer) {
  if (prenom || typeof document === 'undefined' || document.getElementById('bandeau-prenom')) return;
  try { if (sessionStorage.getItem('bistrot-prenom-plus-tard')) return; } catch { /* stockage indisponible */ }
  const b = document.createElement('form');
  b.id = 'bandeau-prenom';
  b.innerHTML = '<span>Comment t\'appelles-tu ? Les applis te diront bonjour par ton prénom.</span>'
    + '<input name="p" maxlength="40" placeholder="Ton prénom" autocomplete="given-name" required>'
    + '<button>OK</button><button type="button" data-plus-tard>Plus tard</button>';
  document.body.appendChild(b);
  b.querySelector('[data-plus-tard]').onclick = () => { try { sessionStorage.setItem('bistrot-prenom-plus-tard', '1'); } catch { /* rien */ } b.remove(); };
  b.onsubmit = async e => {
    e.preventDefault();
    try { await enregistrer(b.p.value.trim()); location.reload(); }
    catch (x) { b.querySelector('span').textContent = x?.message || 'Prénom refusé.'; }
  };
}

// Rend le logo (ou la marque) cliquable : il ouvre le menu des applis.
export function brancherMenuApplis(cible, actuelle, extras) {
  const el = typeof cible === 'string' ? document.querySelector(cible) : cible;
  if (!el || el.dataset.menuApplis) return;
  el.dataset.menuApplis = '1';
  el.classList.add('cliquable');
  el.setAttribute('role', 'button');
  el.setAttribute('tabindex', '0');
  el.setAttribute('aria-label', 'Changer d\'appli');
  const ouvrir = ev => { ev.preventDefault(); ev.stopPropagation(); ouvrirMenuApplis(actuelle, el, typeof extras === 'function' ? extras() : extras || []); };
  el.addEventListener('click', ouvrir);
  el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') ouvrir(e); });
}

// Variante pour les écrans redessinés souvent (caisse, cuisine) : un seul écouteur sur la page,
// tout élément correspondant au sélecteur ouvre le menu des applis.
export function menuParLogo(selecteur, actuelle, extras) {
  const viser = e => e.target.closest?.(selecteur);
  document.addEventListener('click', e => {
    const el = viser(e); if (!el) return;
    e.preventDefault(); e.stopPropagation();
    ouvrirMenuApplis(actuelle, el, typeof extras === 'function' ? extras() : extras || []);
  }, true);
  document.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && viser(e)) { e.preventDefault(); ouvrirMenuApplis(actuelle, viser(e), []); }
  });
}

// ------------------------------------------------------------------ Pied de page commun (toutes les applis)
// Nom de l'appli, numéro de version, puis À propos · Mentions légales · CGV · Confidentialité (page unique legal.html).
// Une page pose <footer class="pied-bistrot" data-appli="…"></footer> : il est rempli tout seul.
// Les écrans redessinés par le code (caisse, cuisine) appellent piedDePage('caisse').
const NOMS_PIED = { kiosque: 'Tablette du Bistrot', pointeuse: 'Pointeuse', points: 'Mes points', note: 'Ma note', voir: 'La carte', accueil: NOM_SUITE };
export const VERSION = CONFIG?.version || '';
export function piedDePage(appli, { version = VERSION, court = false } = {}) {
  const nom = NOMS_PIED[appli] || APPLIS.find(a => a.id === appli)?.nom || NOM_SUITE;
  const q = `?app=${encodeURIComponent(appli)}${version ? '&v=' + encodeURIComponent(version) : ''}`;
  const lien = (ancre, texte) => `<a href="${PAGE_LEGALE}${q}#${ancre}">${texte}</a>`;
  // court : pour un coin d'écran (caisse) : version et un seul lien vers la page des informations légales
  if (court) return `<span class="pb-version">v${esc(version)}</span>${lien('apropos', 'Infos légales')}`;
  return `<span class="pb-appli">${esc(nom)}${version ? ` <span class="pb-version">v${esc(version)}</span>` : ''}</span>`
    + `<nav class="pb-liens" aria-label="Informations légales">${lien('apropos', 'À propos')}${lien('mentions', 'Mentions légales')}${lien('conditions', 'CGV')}${lien('confidentialite', 'Confidentialité')}</nav>`;
}
export function remplirPieds(racine = document) {
  racine.querySelectorAll?.('.pied-bistrot[data-appli]').forEach(f => { if (!f.dataset.rempli) { f.innerHTML = piedDePage(f.dataset.appli); f.dataset.rempli = '1'; } });
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => remplirPieds()); else remplirPieds();
}
