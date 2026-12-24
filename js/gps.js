// GPS du restaurant : deux chiffres par an, une route jour par jour, et « Il se passe quelque chose ». Calculs dans la base (supabase/v29.sql).
import { db } from './data.js';
import { $, $$, esc, toast, confirmer, modal } from './ui.js';
import { today, addDays } from './dates.js';
import { CONFIG } from './config.js';
import { facteurs, pourquoi } from './evenements.js';
import { memo } from './memo.js';

const LIEU = CONFIG.commercial ? '' : 'lyon';
const eur = x => `${Math.round(Number(x || 0)).toLocaleString('fr-FR')} €`;
const signe = x => `${x >= 0 ? '+' : '−'} ${eur(Math.abs(x))}`;
const dateFr = (iso, o = { day: 'numeric', month: 'long' }) => new Date(`${iso}T12:00`).toLocaleDateString('fr-FR', o);
const MOIS = ['Janv.', 'Févr.', 'Mars', 'Avril', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'], JOURS = ['Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.'];
// Force des mois tirée du business plan (ventes mensuelles, fermetures d'août et de fin décembre comprises) : 100 = mois moyen
const SAISONS = { demarrage: ['Première année', [98, 96, 108, 96, 122, 127, 131, 78, 96, 85, 85, 78]], normale: ['Année normale', [98, 90, 101, 91, 116, 120, 124, 73, 120, 100, 92, 75]] };
const POIDS = [100, 100, 100, 100, 100, 56, 56];
export const ETATS = { vert: ['🟢', 'Tu es sur la route'], orange: ['🟠', 'Tu es en retard'], rouge: ['🔴', 'Attention, danger'], depart: ['🧭', 'La route est tracée'], avant: ['🧭', 'La route est tracée'] };

// La phrase du GPS : où j'en suis, et quoi faire
export function phraseGps(g) {
  const e = g.vendu - g.attendu, r = g.plus_par_jour > 0 ? ` Il faut <strong>${eur(g.plus_par_jour)} de plus par jour</strong> jusqu'au ${dateFr(g.rattrape_le)} pour rattraper.` : '';
  if (g.etat === 'avant') return `Le départ est le ${dateFr(g.annee.debut, { day: 'numeric', month: 'long', year: 'numeric' })}.`;
  if (g.etat === 'depart') return 'Saisis tes ventes chaque soir : le GPS te dira où tu en es.';
  if (g.etat === 'vert') return e > 0 ? `Tu as <strong>${eur(e)} d'avance</strong> sur l'objectif.` : 'Tu es pile sur l\'objectif.';
  if (g.etat === 'orange') return `Tu as <strong>${eur(-e)} de retard</strong> sur l'objectif, mais tu couvres tes charges.${r}`;
  return `Il te manque <strong>${eur(g.mort - g.vendu)}</strong> pour couvrir tes charges, et ${eur(-e)} pour ton objectif.${r}`;
}
// Couleur d'un jour déjà vendu
export const couleurJour = x => (x?.v == null || !x.o ? '' : x.v >= x.o * .995 ? '🟢' : x.v >= x.p ? '🟠' : '🔴');

// Bandeau en haut du planning (gérant et administrateurs)
export function bandeauGps(g, tva) {
  if (!g?.annee) return '';
  const j = g.jours.find(x => x.j === today()), [ic, titre] = ETATS[g.etat];
  return `<a class="gps-bandeau ${g.etat}" href="copilote.html"><span class="gps-ic">${ic}</span><span><b>${titre}${memo('gps')}</b><small>${phraseGps(g)}</small></span>${j?.f ? `<span class="gps-auj"><small>À vendre aujourd'hui</small><b>${eur(j.f * (1 + tva / 100))} TTC</b></span>` : ''}</a>`;
}

const formDepart = a => {
  const s = a?.saison || SAISONS.demarrage[1], p = a?.poids || POIDS, m = today().slice(0, 7);
  return `<form id="f-gps"><div class="row"><label>Mon point mort, €<input type="number" name="point_mort" min="1" step="any" required inputmode="decimal" value="${a ? Math.round(a.point_mort) : ''}" placeholder="530000"></label>
      <label>Mon objectif, €<input type="number" name="objectif" min="1" step="any" required inputmode="decimal" value="${a ? Math.round(a.objectif) : ''}" placeholder="580000"></label></div>
    <div class="row"><label>Ces montants sont<select name="ttc"><option value="0">hors taxes</option><option value="1">TTC</option></select></label>
      <label>Premier mois<input type="month" name="mois" required value="${a ? a.debut.slice(0, 7) : m > '2027-03' ? m : '2027-03'}" ${a ? 'disabled' : ''}></label></div>
    <p class="note" data-dire aria-live="polite" hidden></p>
    <details><summary>Affiner les mois et les jours (déjà réglés d'après ton business plan)</summary>
      <p class="small">Force de chaque mois : 100 pour un mois moyen, 0 si tu es fermé.</p><div class="boutons">${Object.entries(SAISONS).map(([k, [n]]) => `<button type="button" class="btn petit" data-saison="${k}">${n}</button>`).join('')}</div>
      <div class="pr-sept">${MOIS.map((x, i) => `<label>${x}<input type="number" min="0" step="any" name="s${i}" value="${s[i]}"></label>`).join('')}</div>
      <p class="small">Force de chaque jour : 100 pour un jour normal, 0 si tu es fermé.</p><div class="pr-sept">${JOURS.map((x, i) => `<label>${x}<input type="number" min="0" step="any" name="j${i}" value="${p[i]}"></label>`).join('')}</div>
      <label>TVA moyenne, %<input type="number" name="tva" min="0" max="20" step="0.1" value="${a?.tva ?? 11.7}"></label></details>
    <button class="btn primary">${a ? 'Recalculer la route' : 'Tracer ma route'}</button></form>`;
};

export function vueGps(g, ctx) {
  if (!g) return `<h2>GPS</h2><div class="card"><p>${ctx.manque ? 'Il reste une étape : lancer le script <strong>v29.sql</strong> dans Supabase (SQL Editor, puis Run). Le GPS s\'ouvrira ensuite.' : 'Le GPS n\'a pas pu être chargé. Vérifie la connexion, puis recharge la page.'}</p></div>`;
  if (!g.annee) return `<h2>Où veux-tu aller ?</h2><div class="card"><p>Donne deux chiffres. L'appli calcule ce qu'il faut vendre chaque jour, avec la saison, les vacances et les événements.</p>${formDepart(null)}</div>`;
  const tva = ctx.tva, ttc = x => eur(x * (1 + tva / 100)), [ic, titre] = ETATS[g.etat], auj = today(), T = g.total, max = Math.max(T.objectif, g.vendu, 1), J = new Map(g.jours.map(x => [x.j, x]));
  const j = J.get(auj), debut = auj < g.annee.debut ? g.annee.debut : auj, suite = g.jours.filter(x => x.j >= debut).slice(0, 8), hier = g.jours.filter(x => x.v != null).slice(-1)[0];
  const mois = ctx.mois || [];
  return `<div class="gps-tete ${g.etat}"><p class="gps-etat">${ic} ${titre}${memo('gps')}</p><p>${phraseGps(g)}</p>
      ${j?.f ? `<p class="gps-lab">À vendre aujourd'hui${memo('gps_jour')}</p><div class="gps-gros">${ttc(j.f)} <small>TTC</small></div><p class="gps-doux">soit ${eur(j.f)} hors taxes${pourquoi(auj, LIEU) ? ` · ${esc(pourquoi(auj, LIEU))}` : ''}</p>` : j?.v != null ? `<p class="gps-lab">Vendu aujourd'hui</p><div class="gps-gros">${ttc(j.v)} <small>TTC</small></div><p class="gps-doux">${couleurJour(j)} pour un objectif de ${ttc(j.o)}</p>` : g.etat === 'avant' ? '' : '<p class="gps-doux">Fermé aujourd\'hui.</p>'}
      <div class="gps-route" role="img" aria-label="Vendu ${eur(g.vendu)} sur ${eur(T.objectif)}"><i style="width:${Math.min(100, g.vendu / max * 100)}%"></i>${g.attendu ? `<u style="left:${Math.min(100, g.attendu / max * 100)}%" title="Où tu devrais être"></u>` : ''}<s style="left:${Math.min(100, T.point_mort / max * 100)}%"></s></div>
      <div class="gps-reperes"><span>Vendu <b>${eur(g.vendu)}</b></span><span>Point mort${memo('point_mort')} <b>${eur(T.point_mort)}</b></span><span>Objectif${memo('objectif')} <b>${eur(T.objectif)}</b></span></div>
      ${g.arrivee ? `<p>À ce rythme, tu finis l'année à <strong>${eur(g.arrivee)}</strong>${memo('gps_arrivee')}</p>` : ''}<p class="gps-doux">Montants de l'année hors taxes${memo('ht_ttc')}</p></div>
    ${g.oublis ? `<p class="note">${g.oublis} jour${g.oublis > 1 ? 's' : ''} sans ventes saisies : ${g.oublis > 1 ? 'ils ne comptent' : 'il ne compte'} pas. <a href="primes.html">Saisir les ventes</a></p>` : ''}
    <button class="btn primary gps-evt" data-evt>Il se passe quelque chose</button>
    <div class="card"><h3>Les prochains jours${memo('gps_jour')}</h3><div class="gps-jours">${suite.map(x => `<div class="${x.o ? '' : 'ferme'}"><span><b>${dateFr(x.j, { weekday: 'long', day: 'numeric' })}</b><small>${esc(pourquoi(x.j, LIEU))}</small></span><span>${x.v != null ? `${couleurJour(x)} ${ttc(x.v)} <small>vendu</small>` : x.o ? `<b>${ttc(x.f ?? x.o)}</b> <small>TTC</small>` : 'Fermé'}</span></div>`).join('')}</div></div>
    ${g.decisions.length ? `<div class="card"><h3>Ce que tu as signalé</h3><div class="gps-dec">${g.decisions.map(d => `<div><span><b>${esc(d.nom || QUOI[d.type][0])}</b><small>${d.type === 'fermeture' ? `fermé du ${dateFr(d.debut)} au ${dateFr(d.fin || d.debut)}` : `${eur(d.montant)} ${d.par === 'fois' ? 'en une fois' : 'par mois'} dès le ${dateFr(d.debut)} · ${signe(d.effet)} de ventes cette année`}</small></span><button class="btn petit" data-annuler="${d.id}">Annuler</button></div>`).join('')}</div></div>` : ''}
    ${mois.length ? `<details class="card"><summary>Mois par mois</summary><div class="table-scroll"><table class="table-mini pr-plan"><thead><tr><th>Mois</th><th>Objectif</th><th>Vendu</th></tr></thead><tbody>${mois.map(m => `<tr><td>${dateFr(m.mois, { month: 'long', year: 'numeric' })}</td><td>${eur(m.o)}</td><td>${m.v ? `${eur(m.v)} ${m.v >= m.oj * .995 ? '🟢' : m.v >= m.pj ? '🟠' : '🔴'}` : '–'}</td></tr>`).join('')}</tbody></table></div><p class="muted small">Hors taxes. La couleur compare les jours déjà vendus à leur objectif.</p></details>` : ''}
    <details class="card"><summary>Changer mon point mort ou mon objectif de départ</summary><p class="small">Pour une embauche ou une dépense, utilise plutôt « Il se passe quelque chose » : les jours passés ne bougent pas.</p>${formDepart(ctx.annee)}</details>
    <p class="muted small">Prévisions à faire valider par ton comptable. L'équipe voit la cagnotte et l'objectif du jour, jamais ton point mort.</p>`;
}
export const moisGps = g => { const M = new Map(); for (const x of g?.jours || []) { const k = `${x.j.slice(0, 7)}-01`, m = M.get(k) || { mois: k, o: 0, v: 0, oj: 0, pj: 0 }; m.o += x.o; if (x.v != null) { m.v += x.v; m.oj += x.o; m.pj += x.p; } M.set(k, m); } return [...M.values()]; };

// ---------------------------------------------------------------- « Il se passe quelque chose »
const QUOI = {
  embauche: ['J\'embauche', '👤', 'Coût par mois, charges comprises, €', 'Ex. : cuisinier'], investissement: ['J\'investis', '🛠️', 'Montant, €', 'Ex. : four mixte'], coup_dur: ['Coup dur', '⚠️', 'Ce que ça me coûte, €', 'Ex. : lave-vaisselle en panne'],
  fermeture: ['Je ferme', '🔒', '', 'Ex. : travaux, congés'], economie: ['Une charge en moins', '💡', 'Économie, €', 'Ex. : départ, contrat renégocié'],
};
export async function ilSePasse(g, apres) {
  const auj = today() < g.annee.debut ? g.annee.debut : today(); let type = null, essai = null, tour = 0;
  await modal({
    titre: 'Il se passe quelque chose', corps: `<div class="gps-quoi">${Object.entries(QUOI).map(([k, [n, i]]) => `<button type="button" data-type="${k}"><i>${i}</i>${n}</button>`).join('')}</div><div data-suite></div>`,
    actions: [{ label: 'Fermer', value: 'cancel', submit: false }, { spacer: true }, { label: 'Accepter', value: 'ok', cls: 'primary' }],
    onOpen: d => {
      const f = d.matches('form') ? d : $('form', d), z = $('[data-suite]', d), ok = $('button[value="ok"]', d); ok.disabled = true;
      const lire = () => ({ type, nom: f.nom?.value.trim() || '', montant: Number(f.montant?.value || 0), par: f.par?.value || 'mois', debut: f.debut?.value || auj, fin: f.fin?.value || '' });
      const calculer = async () => {
        const r = lire(), res = $('[data-res]', d), t = ++tour; ok.disabled = true; essai = null; if (type !== 'fermeture' && !(r.montant > 0)) { res.innerHTML = ''; return; }
        try {
          const x = await db.gpsEssayer(g.annee.id, r); if (t !== tour) return; essai = r;
          const A = x.avant, B = x.apres, de = (n, k, m) => `<tr><td>${n}${memo(m)}</td><td>${eur(A[k])}</td><td><b>${eur(B[k])}</b></td></tr>`;
          res.innerHTML = `<table class="table-mini gps-avap"><thead><tr><th></th><th>Avant</th><th>Après</th></tr></thead><tbody>${de('Point mort', 'point_mort', 'point_mort')}${de('Objectif', 'objectif', 'objectif')}${de('Par jour ouvert', 'par_jour', 'gps_jour')}</tbody></table>
            <p>${type === 'fermeture' ? 'L\'objectif de l\'année ne change pas : les ventes de ces jours sont réparties sur les autres.' : `${B.objectif >= A.objectif ? `Il faudra vendre <b>${eur(B.objectif - A.objectif)} de plus</b> cette année` : `Il faudra vendre <b>${eur(A.objectif - B.objectif)} de moins</b> cette année`}.${memo('gps_effet')}`}${x.annee_pleine ? ` Sur une année entière : ${eur(x.annee_pleine)}.` : ''}</p>
            <p class="muted small">Hors taxes. Calculé avec ${eur(x.marge.taux * 100)} qui restent sur 100 € vendus (d'après ${esc(x.marge.source)}). ${!x.trimestre_libre ? 'Tous les trimestres de primes sont déjà annoncés : l\'objectif des primes ne bougera pas cette année.' : `Primes : le trimestre annoncé ne change pas, la suite compte à partir du ${dateFr(x.prochain, { day: 'numeric', month: 'long', year: 'numeric' })}.`}</p>`;
          ok.disabled = false;
        } catch (e) { if (t === tour) res.innerHTML = `<p class="erreur">${esc(e.message)}</p>`; }
      };
      $$('[data-type]', d).forEach(b => b.addEventListener('click', () => {
        type = b.dataset.type; $$('[data-type]', d).forEach(x => x.classList.toggle('actif', x === b)); const q = QUOI[type], ferme = type === 'fermeture', fois = ['investissement', 'coup_dur'].includes(type);
        z.innerHTML = `<div class="row">${ferme ? '' : `<label>${q[2]}<input type="number" name="montant" min="0" step="any" inputmode="decimal"></label>`}${fois || type === 'economie' ? `<label>Je paie<select name="par"><option value="fois" ${type === 'coup_dur' ? 'selected' : ''}>en une fois</option><option value="mois" ${type === 'coup_dur' ? '' : 'selected'}>${type === 'investissement' ? 'par mois (crédit, location)' : 'chaque mois'}</option></select></label>` : ''}</div>
          <div class="row"><label>${ferme ? 'Premier jour fermé' : 'À partir du'}<input type="date" name="debut" value="${auj}" min="${g.annee.debut}" max="${g.annee.fin}"></label><label>${ferme ? 'Dernier jour fermé' : 'Jusqu\'au (facultatif)'}<input type="date" name="fin" ${ferme ? `value="${addDays(auj, 4)}"` : ''} min="${g.annee.debut}"></label></div>
          <label>Un nom pour t'y retrouver<input name="nom" maxlength="80" placeholder="${q[3]}"></label><div data-res aria-live="polite"></div>`;
        if (type === 'economie') z.querySelector('label:has([name=par])').firstChild.textContent = 'J\'économise';
        let att; z.oninput = e => { if (e.target.name === 'nom') { if (essai) essai.nom = e.target.value.trim(); return; } clearTimeout(att); ok.disabled = true; att = setTimeout(calculer, 350); }; calculer(); (z.querySelector('[name=montant]') || z.querySelector('input')).focus();
      }));
    },
  }).then(async r => { if (r.action !== 'ok' || !essai) return; try { await db.gpsDecider(g.annee.id, essai); toast('Route recalculée.'); await apres(); } catch (e) { toast(e.message); } });
}

export function brancherGps(v, g, ctx, apres) {
  $('[data-evt]', v)?.addEventListener('click', () => ilSePasse(g, apres));
  $$('[data-annuler]', v).forEach(b => b.addEventListener('click', async () => { if (!await confirmer('Annuler ce changement ?', 'Le point mort et l\'objectif reviennent comme avant.', 'Oui, annuler')) return; try { await db.gpsAnnuler(b.dataset.annuler); toast('Annulé.'); await apres(); } catch (e) { toast(e.message); } }));
  const f = $('#f-gps', v); if (!f) return; const n = k => Number(f[k].value || 0), ht = k => Math.round(n(k) / (f.ttc.value === '1' ? 1 + n('tva') / 100 : 1)), dire = $('[data-dire]', f), a = ctx.annee;
  f.addEventListener('input', () => { const o = ht('objectif'), p = ht('point_mort'); dire.hidden = !(o && p); dire.textContent = o < p ? 'Ton objectif est sous ton point mort : à ce niveau, tu perds de l\'argent.' : `${f.ttc.value === '1' ? `Soit ${eur(p)} et ${eur(o)} hors taxes. ` : ''}Tu te donnes ${eur(o - p)} de marge au-dessus du point mort.`; });
  $$('[data-saison]', f).forEach(b => b.addEventListener('click', () => SAISONS[b.dataset.saison][1].forEach((x, i) => { f[`s${i}`].value = x; })));
  f.addEventListener('submit', async e => {
    e.preventDefault(); const r = { objectif: ht('objectif'), point_mort: ht('point_mort'), tva: n('tva'), saison: MOIS.map((_, i) => n(`s${i}`)), poids: JOURS.map((_, i) => n(`j${i}`)) };
    if (r.objectif < r.point_mort) return toast('L\'objectif doit être au-dessus du point mort.'); if (!r.saison.some(Boolean) || !r.poids.some(Boolean)) return toast('Il faut au moins un mois et un jour ouverts.');
    if (a && !await confirmer('Recalculer toute la route ?', 'Les jours passés sont recalculés aussi. Les trimestres déjà montrés à l\'équipe ne changent pas.', 'Recalculer')) return;
    const debut = a ? a.debut : `${f.mois.value}-01`; r.facteurs = facteurs(debut, LIEU);
    try {
      const id = a ? a.id : (await db.primesAnneeCreer({ ...r, debut })).id; if (a) await db.primesAnneeMaj(id, r);
      try { await db.primesAnneeAppliquer(id, true); } catch (x) { if (!a) await db.primesAnneeSuppr(id); throw x; }
      toast('Ta route est tracée.'); await apres();
    } catch (x) { toast(x.message); }
  });
}
