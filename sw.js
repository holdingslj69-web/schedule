// Cache de l'interface pour un chargement rapide ; les données passent toujours par le réseau.
const CACHE = 'schedule-v28';
const FICHIERS = ['./', 'index.html', 'pointeuse.html', 'css/pointeuse.css', 'js/pointeuse.js', 'css/app.css', 'js/app.js', 'js/gerant.js', 'js/salarie.js', 'js/ui.js', 'js/cout.js', 'js/compteurs.js', 'js/pauses.js', 'js/registre.js', 'js/hcr.js', 'js/coffre.js', 'js/zip.js', 'js/data.js', 'js/dates.js', 'js/rules.js', 'js/config.js', 'js/vendor/supabase.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // Réseau d'abord (pour avoir toujours la dernière version), cache en secours hors ligne
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const copie = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copie)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
