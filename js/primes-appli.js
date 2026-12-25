// Module Primes : même compte que Schedule. Gérant et administrateurs : tout régler. Les autres : leur prime.
import { db } from './data.js';
import { brancherMenuApplis } from './applis.js';
import { CONFIG } from './config.js';
import { $, $$, esc } from './ui.js';
import { vuePrimesGerant, vuePrimesSalarie, allerOnglet, ONGLETS_GERANT } from './primes.js';

const v = $('#vue');
if (!CONFIG.commercial || CONFIG.suite) brancherMenuApplis('.brand', 'primes');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

async function demarrer() {
  try {
    const profil = await db.session() ? await db.profil() : null;
    if (!profil || profil.role === 'inactif') {
      v.innerHTML = '<div class="card"><h2>Primes</h2><p>Connecte-toi d\'abord à Schedule, puis reviens ici.</p><a class="btn primary" href="./">Me connecter</a></div>'; return;
    }
    if (profil.role !== 'gerant' && profil.niveau !== 'admin') return await vuePrimesSalarie(v);
    $('#tabs').innerHTML = ONGLETS_GERANT.map((o, i) => `<button data-vue="${o.id}" class="${i ? '' : 'active'}"><span>${o.icone}</span>${o.label}</button>`).join('');
    $$('#tabs button').forEach(b => b.addEventListener('click', () => {
      $$('#tabs button').forEach(x => x.classList.toggle('active', x === b)); window.scrollTo(0, 0); allerOnglet(v, b.dataset.vue);
    }));
    await vuePrimesGerant(v);
  } catch (e) { v.innerHTML = `<p class="erreur">${esc(/primes_moi/.test(e.message) ? 'Les primes ne sont pas encore activées.' : e.message)}</p>`; }
}
demarrer();
