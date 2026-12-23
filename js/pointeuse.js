import './applis.js';   // pied de page légal (version, mentions)
// Mode pointeuse : tablette fixe dans l'établissement. Chaque salarié pointe avec son code personnel.
import { CONFIG } from './config.js';
import { sb } from './data.js';
import { $, $$, esc } from './ui.js';
import { ecranPointeuse } from './primes.js';

const jeton = localStorage.getItem('schedule-pointeuse');
let equipe = [], choisi = null, code = '', minuterie = null;

$('#k-etab').textContent = CONFIG.etablissement;
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
// Garde l'écran allumé quand c'est possible
const garderEcran = () => navigator.wakeLock?.request('screen').catch(() => {});
garderEcran();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { garderEcran(); charger(); } });

const hhmm = iso => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const fmtHeure = t => { const [h, m] = String(t).slice(0, 5).split(':'); return m === '00' ? `${Number(h)}h` : `${Number(h)}h${m}`; };

function horloge() {
  const n = new Date();
  $('#k-horloge').textContent = n.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  $('#k-date').textContent = n.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}
horloge(); setInterval(horloge, 5000);

function message(txt) { const m = $('#k-message'); m.hidden = !txt; m.innerHTML = txt || ''; }

async function charger() {
  if (!jeton) {
    $('#k-equipe').innerHTML = '';
    return message('Cette tablette n\'est pas encore une pointeuse.<br>Le gérant doit se connecter à Schedule sur cette tablette, puis aller dans <strong>Réglages → Faire de cet appareil la pointeuse</strong>.');
  }
  try {
    const { data, error } = await sb.rpc('pointeuse_equipe', { p_token: jeton });
    if (error) throw error;
    if (!data) return message('Cette tablette n\'est plus autorisée à pointer. Le gérant peut la réinstaller depuis Réglages.');
    $('#k-nom').textContent = data.nom;
    equipe = data.employes || [];
    message(equipe.length ? '' : 'Aucun salarié actif pour le moment.');
    afficher();
  } catch {
    message('Pas de connexion internet : vérifie le wifi de la tablette.');
  }
}

function afficher() {
  $('#k-equipe').innerHTML = equipe.map(e => {
    const prevu = (e.prevu || []).map(p => `${fmtHeure(p.start)}–${fmtHeure(p.end)}`).join(' / ');
    return `<button class="k-tuile ${e.en_cours ? 'en-service' : ''}" data-id="${e.id}" style="--c:${esc(e.couleur)}">
      <span class="k-avatar">${esc(e.prenom[0] || '?')}</span>
      <strong>${esc(e.prenom)} ${esc(e.initiale ? `${e.initiale}.` : '')}</strong>
      <small>${e.en_cours ? `En service depuis ${hhmm(e.en_cours)}` : prevu ? `Prévu ${prevu}` : 'Pas de créneau prévu'}</small>
    </button>`;
  }).join('');
  $$('.k-tuile').forEach(b => b.addEventListener('click', () => ouvrir(equipe.find(e => e.id === b.dataset.id))));
}

function ouvrir(e) {
  choisi = e; code = '';
  $('#k-qui').textContent = `${e.prenom} ${e.initiale ? `${e.initiale}.` : ''}`;
  $('#k-action').textContent = e.code_defini ? (e.en_cours ? 'Tape ton code pour pointer ton DÉPART' : 'Tape ton code pour pointer ton ARRIVÉE')
    : 'Tu n\'as pas encore de code : crée-le dans ton espace Schedule (onglet Compte).';
  $('#k-erreur').textContent = '';
  points();
  $('#k-pin').hidden = false;
  relancerMinuterie();
}

function fermer() { $('#k-pin').hidden = true; choisi = null; code = ''; clearTimeout(minuterie); }
function relancerMinuterie() { clearTimeout(minuterie); minuterie = setTimeout(fermer, 20000); }
function points() { $$('#k-points i').forEach((p, i) => p.classList.toggle('plein', i < code.length)); }

$$('.k-pave button').forEach(b => b.addEventListener('click', async () => {
  relancerMinuterie();
  const c = b.dataset.c;
  if (c === 'annuler') return fermer();
  if (c === 'effacer') { code = code.slice(0, -1); return points(); }
  if (!choisi?.code_defini || code.length >= 4) return;
  code += c; points();
  if (code.length === 4) await valider();
}));

async function valider() {
  const e = choisi;
  $('#k-erreur').textContent = '';
  try {
    const { data, error } = await sb.rpc('pointeuse_pointer', { p_token: jeton, p_employee: e.id, p_pin: code });
    if (error) throw error;
    if (!data.ok) { code = ''; points(); $('#k-erreur').textContent = data.message; return; }
    fermer(); passage++;
    const arrivee = data.action === 'arrivee';
    $('#k-ok-icone').textContent = arrivee ? '👋' : '✓';
    $('#k-ok-titre').textContent = arrivee ? `Bonjour ${data.prenom} !` : `Merci ${data.prenom}, à bientôt !`;
    $('#k-ok-texte').textContent = arrivee ? `Arrivée enregistrée à ${hhmm(data.heure)}. Bon service !`
      : `Départ enregistré à ${hhmm(data.heure)}${data.duree_min ? ` · ${Math.floor(data.duree_min / 60)}h${String(data.duree_min % 60).padStart(2, '0')} de présence` : ''}.`;
    $('#k-ok-primes').innerHTML = ''; $('#k-ok-carte').classList.remove('k-primes'); $('#k-ok-fermer').hidden = true;
    $('#k-ok').hidden = false;
    clearTimeout(minuterieOk);
    minuterieOk = setTimeout(fermerOk, 3500);
    if (arrivee) montrerCagnotte(e.id);
    charger();
  } catch {
    code = ''; points();
    $('#k-erreur').textContent = 'Pas de connexion internet : réessaie dans un instant.';
  }
}

// Après une arrivée : la cagnotte de l'équipe, 15 secondes. Facultatif : une panne ici ne gêne jamais le pointage.
let minuterieOk = null, passage = 0;
function fermerOk() { passage++; $('#k-ok').hidden = true; clearTimeout(minuterieOk); }
$('#k-ok-fermer').addEventListener('click', fermerOk);
async function montrerCagnotte(id) {
  const moi = ++passage;
  try {
    const { data, error } = await sb.rpc('primes_pointeuse', { p_token: jeton, p_employee: id });
    if (error || !data || moi !== passage) return;   // écran déjà refermé, ou quelqu'un d'autre a pointé
    $('#k-ok-primes').innerHTML = ecranPointeuse(data);
    $('#k-ok-carte').classList.add('k-primes'); $('#k-ok-fermer').hidden = false;
    clearTimeout(minuterieOk); minuterieOk = setTimeout(fermerOk, 15000);
  } catch { /* pas de cagnotte : le message d'arrivée suffit */ }
}

charger();
setInterval(charger, 60000);
