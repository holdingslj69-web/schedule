// Menu commun à toutes les applis du Bistrot (comme le menu du logo de Schedule) :
// toucher le logo ouvre la liste des applis pour passer de l'une à l'autre.
// Schedule et la caisse sont sur le même site (le-bistrot.pages.dev, ou holdingslj69-web.github.io en secours) : liens depuis la racine.
// Même fichier dans les deux dépôts.
const CAISSE = '/caisse/';
export const APPLIS = [
  { id: 'schedule', lettre: 'S', nom: 'Schedule', sous: 'Planning, pointeuse, équipe', href: '/schedule/' },
  { id: 'gestion', lettre: 'C', nom: 'Caisse · Gestion', sous: 'Carte, plan de salle, ventes, réglages', href: CAISSE },
  { id: 'caisse', lettre: 'C', nom: 'Caisse', sous: 'Prise de commande et encaissement', href: CAISSE + 'caisse.html' },
  { id: 'cuisine', lettre: 'K', nom: 'Écran cuisine', sous: 'Bons à préparer en cuisine et au bar', href: CAISSE + 'cuisine.html' },
  { id: 'brigade', lettre: 'B', nom: 'Brigade', sous: 'Factures, prix, inventaire, food cost', href: CAISSE + 'brigade/' },
  { id: 'carte', lettre: 'L', nom: 'La Carte', sous: 'Carte des clients : QR code et papier', href: CAISSE + 'carte/' },
  { id: 'macom', lettre: 'M', nom: 'Ma Com\'', sous: 'Réseaux sociaux, avis clients, idées', href: CAISSE + 'macom/' },
  { id: 'fideles', lettre: 'F', nom: 'Les Fidèles du Bistrot', sous: 'Fidélité et abonnement café', href: 'https://fideles-du-seze.pages.dev/' },
];
// Sur le site Cloudflare, la page d'accueil réunit toutes les applis
if (typeof location !== 'undefined' && !location.hostname.endsWith('github.io')) {
  APPLIS.unshift({ id: 'accueil', lettre: '⌂', nom: 'Toutes les applis', sous: 'Page d\'accueil du Bistrot', href: '/' });
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function ouvrirMenuApplis(actuelle, ancre, extras = []) {
  const ancien = document.getElementById('menu-applis');
  if (ancien) { ancien.remove(); return; }
  const m = document.createElement('div');
  m.setAttribute('role', 'navigation');
  m.id = 'menu-applis';
  m.setAttribute('aria-label', 'Applis du Bistrot');
  const r = ancre?.getBoundingClientRect();
  if (r) { m.style.top = Math.round(r.bottom + 8) + 'px'; m.style.left = Math.max(8, Math.round(r.left)) + 'px'; }
  m.innerHTML = '<p class="ma-titre">Applis</p>' + APPLIS.map(a => a.id === actuelle
    ? `<span class="ma-ligne ici" aria-current="page"><i>${a.lettre}</i><span><b>${esc(a.nom)}</b><small>Tu es ici</small></span></span>`
    : `<a class="ma-ligne" href="${a.href}"><i>${a.lettre}</i><span><b>${esc(a.nom)}</b><small>${esc(a.sous)}</small></span></a>`).join('')
    + (extras.length ? '<hr>' + extras.map((x, i) => `<button class="ma-ligne ${x.danger ? 'danger' : ''}" data-x="${i}"><i>${x.icone || '•'}</i><span><b>${esc(x.label)}</b></span></button>`).join('') : '');
  document.body.appendChild(m);
  m.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', () => { m.remove(); extras[b.dataset.x].action(); }));
  setTimeout(() => document.addEventListener('click', function fermer(e) {
    if (!m.contains(e.target)) { m.remove(); document.removeEventListener('click', fermer, true); }
  }, true), 0);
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
