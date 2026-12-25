// Cache de l'interface pour un chargement rapide ; les données passent toujours par le réseau.
const CACHE = 'schedule-v215';
const FICHIERS = ['./', 'index.html', 'pointeuse.html', 'css/pointeuse.css', 'js/pointeuse.js', 'js/primes.js', 'js/gps.js', 'js/memo.js', 'js/primes-appli.js', 'primes.html', 'copilote.html', 'js/copilote.js', 'js/copilote-calculs.js', 'js/copilote-conseils.js', 'js/evenements.js', 'js/copilote-primes.js', 'css/copilote.css', 'css/primes.css', 'css/app.css', 'css/bistrot.css', 'css/applis.css', 'js/applis.js', 'js/app.js', 'js/alertes.js', 'js/gerant.js', 'js/salarie.js', 'js/ui.js', 'js/cout.js', 'js/compteurs.js', 'js/pauses.js', 'js/registre.js', 'js/essai.js', 'js/contrats.js', 'js/dossier.js', 'js/miseEnPage.js', 'js/planningImage.js', 'js/salaire.js', 'js/mutuelle.js', 'js/hcr.js', 'js/coffre.js', 'js/zip.js', 'js/data.js', 'js/aide-client.js', 'js/dates.js', 'js/rules.js', 'js/config.js', 'legal.html', 'decouvrir.html', 'js/vendor/supabase.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // Réseau d'abord (pour avoir toujours la dernière version), cache en secours hors ligne
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const copie = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copie)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

// Notifications des responsables (alertes envoyées par la fonction serveur « notifier »)
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { corps: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    if (typeof d.n === 'number' && self.navigator.setAppBadge) await self.navigator.setAppBadge(d.n).catch(() => {});
    await self.registration.showNotification(d.titre || 'Schedule', {
      body: d.corps || '', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: d.tag || undefined, data: { vue: d.vue || '' },
    });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const vue = e.notification.data?.vue || '';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(fenetres => {
    const f = fenetres.find(x => x.url.startsWith(self.registration.scope) && !x.url.includes('pointeuse'));
    if (f) { f.postMessage({ type: 'alerte', vue }); return f.focus(); }
    if (vue === 'factures') return self.clients.openWindow(new URL('/caisse/documents/?vue=payer', self.registration.scope).href);
    if (vue === 'probleme') return self.clients.openWindow(new URL('/caisse/#problemes', self.registration.scope).href);
    return self.clients.openWindow(new URL(`./?vue=${encodeURIComponent(vue || 'alertes')}`, self.registration.scope).href);
  }));
});
