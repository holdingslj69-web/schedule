// Module Copilote : même compte que Schedule, réservé au gérant et aux administrateurs.
import { db } from './data.js';
import { brancherMenuApplis } from './applis.js';
import { CONFIG } from './config.js';
import { $, $$, esc, toast, confirmer } from './ui.js';
import { today } from './dates.js';
import * as C from './copilote-calculs.js';
import { vueGps, brancherGps, moisGps } from './gps.js';
import { memo } from './memo.js';

const v = $('#vue');
const eur = x => `${x < -.5 ? '−' : ''}${Math.abs(Math.round(x || 0)).toLocaleString('fr-FR')} €`;
const ttc = x => eur(x * (1 + S.tva / 100));   // affichage seulement : tous les calculs sont faits hors taxes
const pc = (x, d = 0) => `${(x * 100).toLocaleString('fr-FR', { maximumFractionDigits: d })} %`;
const ecart = x => `${x >= 0 ? '+' : '−'}${pc(Math.abs(x), 1)}`;
const jourFr = (iso, o = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(`${iso}T12:00`).toLocaleDateString('fr-FR', o);
const ONGLETS = [['gps', '🧭', 'GPS'], ['jour', '💶', 'Aujourd\'hui'], ['prevision', '🌤️', 'Prévisions'], ['comparer', '📊', 'Comparer'], ['reglages', '⚙️', 'Réglages']];
const JOURS = ['Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.'];
// Départ : business plan, année 1, par mois
const DEPART = { loyer: 1750, fonctionnement: 4950, remuneration: 1617, prets: 2158, cout_matiere: 32, frais_carte: 1, seuil_equipe: 35, heures_min: 16, ouverts: [true, true, true, true, true, true, true], meteo: false };
const SOURCES = { brigade: 'Brigade', primes: 'Primes', copilote: 'saisie du Copilote' };
let S = null, onglet = 'gps', choisi = null;
if (!CONFIG.commercial || CONFIG.suite) brancherMenuApplis('.brand', 'copilote');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

async function charger() {
  // Jusqu'à la fin d'un mois entier : les charges du mois sont réparties sur TOUS ses jours ouverts
  const auj = today(), fin = C.plus(`${C.plus(`${C.plus(auj, 45).slice(0, 7)}-28`, 4).slice(0, 7)}-01`, -1), debutPerso = `${C.plus(`${auj.slice(0, 7)}-01`, -1).slice(0, 7)}-01`;
  const [d, perso, monde, gps, annees] = await Promise.all([db.copiloteDonnees(`${C.plus(auj, -790).slice(0, 7)}-01`, fin), db.coutPersonnel(debutPerso, fin).catch(() => null), db.tableauEquipe().catch(() => null), db.gpsEtat().catch(e => ({ erreur: e.message })), db.primesAnnees().catch(() => [])]);
  S = { auj, d, monde, gps: gps?.erreur ? null : gps, gpsManque: /gps_etat/.test(gps?.erreur || ''), annee: annees?.find(a => a.id === gps?.annee?.id) || null, compare: C.joursComparables(d.jours), jours: d.jours, R: { ...DEPART, ...(d.reglages?.valide ? d.reglages : {}), meteo: d.reglages?.meteo === true }, neuf: !d.reglages?.valide, tva: Number(d.tva?.taux ?? 10), tvaSource: d.tva?.source || 'taux par défaut', perso, equipe: new Map((perso?.jours || []).map(x => [x.d, x])) };
  S.P = C.preparer(S.jours, auj);
}
const jourDe = j => S.P.J.get(j) || { j };
function bilan(j) {
  const x = jourDe(j), p = C.prevoir(S.P, j), reel = x.v != null, ventes = reel ? x.v : p.v;
  const e = S.equipe.get(j), plan = C.planning(e, [...S.equipe.values()]);
  return { x, p, reel, ventes, vise: C.attendu(S.P, j), e, plan, r: ventes == null ? null : C.resultat(x, ventes, e?.cout, S.R, C.joursOuverts(S.jours, j.slice(0, 7))) };
}
const METHODES = { deux: 'année précédente et dernières semaines', annee: 'année précédente', recent: 'dernières semaines', objectif: 'ton objectif : pas encore assez de ventes pour prévoir', ferme: 'jour fermé', rien: 'aucune donnée' };

// ---------------------------------------------------------------- Aujourd'hui
function vueJour() {
  const j = choisi || S.auj, { x, p, reel, ventes, vise, e, plan, r } = bilan(j), mois = j.slice(0, 7), f = C.finDeMois(S.P, S.jours, mois);
  const m = x.m && C.TEMPS[C.temps(x.m)], achats = (S.d.achats || []).find(a => a.mois === mois);
  const an = jourDe(C.plus(j, -364));
  const ligne = (nom, val, d = '') => `<tr><td>${nom}${d ? `<br><span class="muted small">${d}</span>` : ''}</td><td>${val}</td></tr>`;
  const feu = (nom, etat, txt) => `<div class="co-feu ${etat}"><strong>${nom}${memo({ Équipe: 'part_equipe', Produits: 'part_produits', Ventes: 'objectif' }[nom])}</strong><span>${txt}</span></div>`;
  const partE = r && vise.v > 0 && plan === 'ok' ? r.equipe / vise.v * 100 : null, partM = r && ventes > 0 ? r.matiere / ventes * 100 : null;
  return `<div class="vue-head"><h2>Aujourd'hui</h2><label class="pr-choix"><span class="sr">Jour</span><input type="date" id="co-date" value="${j}" min="${S.jours[0].j}" max="${S.jours.at(-1).j}"></label></div>
    ${S.neuf ? '<p class="note">Les charges viennent de ton business plan. Vérifie-les dans Réglages, puis enregistre.</p>' : ''}
    ${x.ferme && !reel ? '<div class="card"><p>Jour fermé.</p></div>' : !r ? '<div class="card"><p>Pas encore de ventes, d\'objectif ni d\'historique pour ce jour. Trace ta route dans l\'onglet GPS, ou importe tes anciennes ventes dans Réglages.</p></div>' : `
    <div class="pr-heros"><p>${reel ? 'Il te reste' : 'Il devrait te rester'}, ${jourFr(j)}${memo('reste')}</p><div class="pr-gros ${r.reste < 0 ? 'co-moins' : ''}">${eur(r.reste)}</div>
      <p>${reel ? 'Ventes' : 'Ventes prévues'} : <strong>${ttc(ventes)} TTC</strong>, soit ${eur(ventes)} HT.<br>Pour ne rien perdre${memo('point_mort')} : <strong>${ttc(r.seuil)} TTC</strong>, soit ${eur(r.seuil)} HT.</p>
      <p class="pr-doux">${m ? `${m.icone} ${m.nom}, ${Math.round(x.m.t)}°. ` : ''}${x.resa ? `${x.resa} couverts réservés. ` : ''}${reel ? `Source : ${SOURCES[x.s]}.` : `Prévision d'après : ${METHODES[p.methode]}.`}${reel && an.v != null ? ` L'an dernier : ${eur(an.v)}.` : ''}</p></div>
    ${plan === 'ok' ? '' : `<p class="note">${plan === 'vide' ? 'L\'équipe n\'est pas comptée ou presque : remplis le planning et les salaires dans Schedule. Le vrai résultat sera plus bas.' : 'Le planning de cette semaine semble incomplet : le coût de l\'équipe est trop élevé pour l\'instant.'}</p>`}
    ${S.perso?.direction && Number(S.R.remuneration) > 0 ? '<p class="note">Ta rémunération est peut-être comptée deux fois : ici dans les Réglages, et dans une fiche salarié « Direction » de Schedule.</p>' : ''}${S.perso?.sans_salaire > 0 ? `<p class="note">${S.perso.sans_salaire} salarié(s) sans salaire renseigné dans Schedule : le coût de l'équipe est trop bas.</p>` : ''}
    <div class="co-feux">
      ${feu('Ventes', x.o ? ventes >= x.o ? 'ok' : ventes >= x.o * .9 ? 'att' : 'ko' : '', x.o ? `${eur(ventes)} sur ${eur(x.o)} visés` : 'Pas d\'objectif')}
      ${feu('Équipe', partE == null ? '' : partE <= S.R.seuil_equipe ? 'ok' : partE <= S.R.seuil_equipe + 5 ? 'att' : 'ko', partE == null ? plan === 'partiel' ? 'Planning de la semaine incomplet' : 'Remplis le planning et les salaires' : `${pc(partE / 100)} ${vise.source === 'objectif' ? `de l'objectif du jour (${eur(vise.v)})` : 'des ventes'}, repère ${S.R.seuil_equipe} %`)}
      ${feu('Produits', x.mat == null || !reel ? '' : partM <= S.R.cout_matiere + 1 ? 'ok' : partM <= S.R.cout_matiere + 3 ? 'att' : 'ko', x.mat == null || !reel ? `Estimés à ${S.R.cout_matiere} %` : `${pc(partM / 100, 1)} des ventes, prévu ${S.R.cout_matiere} %`)}</div>
    <div class="card"><h3>Où va l'argent</h3><table class="table-mini pr-plan"><tbody>
      ${ligne('Ventes hors taxes', eur(ventes))}${ligne('Produits', eur(-r.matiere), x.mat != null && reel ? 'Fiches techniques de Brigade' : `Estimation à ${S.R.cout_matiere} %`)}${ligne('Frais de carte', eur(-r.carte))}
      ${ligne('Équipe', eur(-r.equipe), e?.minutes ? `${Math.round(e.minutes / 60)} h, ${j <= S.auj ? 'pointées ou prévues' : 'au planning'}, charges comprises` : 'Planning ou salaires à remplir dans Schedule')}
      ${ligne('Loyer', eur(-r.loyer))}${ligne('Énergie, assurances, autres frais', eur(-r.fonctionnement))}${ligne('Ta rémunération', eur(-r.remuneration))}${ligne('Prêts', eur(-r.prets))}
      <tr class="pr-tot"><td>Il te reste</td><td>${eur(r.reste)}</td></tr></tbody></table><p class="muted small">Avant impôt. Montants hors taxes. Les frais du mois sont répartis sur les jours ouverts. TVA moyenne : ${S.tva.toLocaleString('fr-FR')} % (${esc(S.tvaSource)}). Estimation, à faire valider par ton comptable.</p></div>`}
    ${!reel && j <= S.auj && !x.ferme ? saisie(j, x) : ''}
    ${j === S.auj ? equipeDuJour() : ''}
    ${alertes().map(a => `<div class="card co-alerte"><strong>${a.titre}</strong><p>${a.texte}</p></div>`).join('')}
    <div class="card"><h3>Fin ${jourFr(`${mois}-01`, { month: 'long' }).replace(/^([aeiouyéâ])/, 'd\'$1').replace(/^(?!d')/, 'de ')}</h3>
      <p>À ce rythme : <strong>${ttc(f.total)} TTC</strong>, soit ${eur(f.total)} HT de ventes${f.objectif ? `, pour un objectif de ${eur(f.objectif)} HT (${ecart(f.total / f.objectif - 1)})` : ''}.${memo('fin_mois')}</p>
      <p class="small">Déjà vendu : ${eur(f.fait)} HT. Encore prévu : ${eur(f.prevu)} HT.</p>${f.oublis ? `<p class="note">${f.oublis} jour${f.oublis > 1 ? 's' : ''} ouvert${f.oublis > 1 ? 's' : ''} sans ventes saisies : le total est sous-estimé.</p>` : ''}
      ${achats ? `<p class="small">Factures reçues dans Brigade : ${achats.n}, pour ${eur(achats.total)} HT, avoirs déduits${f.fait ? `, soit ${pc(achats.total / f.fait)} des ventes` : ''}. Le stock n'est pas déduit : l'inventaire donne le vrai coût.</p>` : ''}</div>`;
}
// L'essentiel de l'ancien tableau de bord : qui est là, ce qui attend une réponse
function equipeDuJour() {
  const e = S.monde; if (!e) return '';
  const l = [`<li><a href="./"><strong>Équipe :</strong> ${Number(e.prevus) ? `${e.presents || 0} présent${e.presents > 1 ? 's' : ''} sur ${e.prevus} prévu${e.prevus > 1 ? 's' : ''}` : 'personne de prévu aujourd\'hui'}</a></li>`];
  if (Number(e.demandes)) l.push(`<li><a href="./"><strong>${e.demandes} demande${e.demandes > 1 ? 's' : ''}</strong> à valider</a></li>`);
  if (!e.semaine_suivante_publiee) l.push('<li><a href="./"><strong>Planning de la semaine prochaine</strong> à publier</a></li>');
  return `<div class="card"><h3>L'équipe</h3><ul class="co-liste">${l.join('')}</ul></div>`;
}
const saisie = (j, x) => (x.o != null ? `<div class="card"><p>Ventes de ce jour pas encore saisies. <a href="primes.html">Saisir dans Primes</a></p></div>`
  : `<form class="card pr-ligne" id="co-saisie"><label>Ventes du jour, € hors taxes<input type="number" name="ventes" min="0" step="any" required></label><button class="btn primary">Enregistrer</button></form>`);

// ---------------------------------------------------------------- Alertes : au plus trois, avec quoi faire
function alertes() {
  const A = [], nom = j => jourFr(j, { weekday: 'long', day: 'numeric' }).replace(/^./, c => c.toUpperCase());
  let pire = null;
  for (let k = 0; k <= 7; k++) {
    const j = C.plus(S.auj, k), b = bilan(j); if (b.reel || b.x.ferme || b.plan !== 'ok') continue;
    const t = C.equipeTrop(b.vise.v, b.e?.cout, b.e?.minutes, Number(S.R.seuil_equipe));
    if (t?.heures >= 3 && (!pire || t.heures > pire.t.heures)) pire = { j, t, b };
  }
  if (pire) A.push({ titre: `${nom(pire.j)} : trop de monde au planning`, texte: `L'équipe coûterait ${pc(pire.t.part / 100)} ${pire.b.vise.source === 'objectif' ? 'de l\'objectif du jour' : 'des ventes prévues'} (${eur(pire.b.vise.v)}). Environ ${pire.t.heures} h de trop : déplace-les vers un jour plus chargé, ou réduis les extras. Préviens les salariés dans le délai légal. <a href="./">Ouvrir le planning</a>` });
  const mois = S.jours.filter(x => x.j.startsWith(S.auj.slice(0, 7)) && x.v > 0 && x.mat != null), vt = mois.reduce((a, x) => a + x.v, 0), mt = mois.reduce((a, x) => a + x.mat, 0);
  if (mois.length >= 5 && mt / vt * 100 > Number(S.R.cout_matiere) + 2) A.push({ titre: `Produits : ${pc(mt / vt, 1)} des ventes ce mois-ci`, texte: `Tu avais prévu ${S.R.cout_matiere} %. L'écart te coûte environ ${eur((mt - vt * S.R.cout_matiere / 100) / mois.length)} par jour. Regarde dans Brigade les prix qui ont monté et les portions.` });
  const mt2 = [1, 2, 3, 4].map(k => C.plus(S.auj, k)).map(j => ({ j, p: C.prevoir(S.P, j) })).find(x => x.p.effet && Math.abs(x.p.effet) >= .07 && x.p.v);
  if (mt2) { const T = C.TEMPS[mt2.p.temps]; A.push({ titre: `${nom(mt2.j)} : ${T.icone} ${T.nom.toLowerCase()}`, texte: `Ventes prévues : ${eur(mt2.p.v)}, soit ${ecart(mt2.p.effet)} par rapport à un temps normal. ${mt2.p.effet < 0 ? 'Commande moins de produits frais.' : 'Prévois assez de stock et la terrasse.'}` }); }
  return A;
}

// ---------------------------------------------------------------- Prévisions
function vuePrevision() {
  const L = Array.from({ length: 14 }, (_, k) => C.plus(S.auj, k)).map(j => ({ j, ...bilan(j) })), avecMeteo = L.filter(b => b.x.m).length;
  const tot = L.reduce((a, b) => a + (b.ventes || 0), 0), anc = L.map(b => jourDe(C.plus(b.j, -364)).v), aAn = anc.some(x => x != null);
  const eff = Object.entries(S.P.effets).filter(([k]) => k !== 'neutre');
  return `<h2>Les 14 prochains jours</h2>
    <div class="pr-heros"><p>Ventes prévues${memo('prevision')}</p><div class="pr-gros">${ttc(tot)} TTC</div><p>soit <strong>${eur(tot)}</strong> hors taxes</p><p class="pr-doux">${S.P.evolution ? `Tes 5 dernières semaines font ${ecart(S.P.evolution - 1)} par rapport à l'année précédente.` : 'La prévision devient plus juste à chaque journée saisie.'}</p></div>
    ${S.R.meteo ? S.d.meteo?.erreur ? `<p class="note">Météo indisponible (${esc(S.d.meteo.erreur)}). Nouvel essai automatique dans quelques heures.</p>` : !avecMeteo ? '<p class="note">La météo arrive dans une minute ou deux.</p>' : ''
      : '<div class="card"><h3>Ajouter la météo</h3><p class="small">Gratuit, sans compte. Le service (institut météo norvégien) couvre environ 9 jours. Seule la position arrondie du restaurant lui est envoyée.</p><button class="btn primary" id="co-meteo">Activer la météo</button></div>'}
    <div class="card"><div class="co-jours">${L.map((b, i) => {
      const T = b.x.m && C.TEMPS[C.temps(b.x.m)], e = b.plan === 'ok' && b.vise.v > 0 ? b.e.cout / b.vise.v * 100 : null;
      return `<div class="co-j ${b.x.ferme && !b.reel ? 'ferme' : ''}"><div class="co-d"><strong>${jourFr(b.j, { weekday: 'short', day: 'numeric' })}</strong><span>${T ? `${T.icone} ${Math.round(b.x.m.t)}°${b.x.m.p >= 1 ? ` · ${Math.round(b.x.m.p)} mm` : ''}` : ''}</span></div>
        <div class="co-v">${b.x.ferme && !b.reel ? 'Fermé' : b.ventes == null ? 'Pas assez de données' : `<strong>${ttc(b.ventes)} TTC</strong> <span class="small" style="white-space:nowrap">${eur(b.ventes)} HT</span>${b.reel ? ' <span class="small">vendu</span>' : b.p.effet ? ` <span class="small ${b.p.effet < 0 ? 'co-ko' : 'co-ok'}">météo ${ecart(b.p.effet)}</span>` : ''}
          <span class="muted small">${[anc[i] != null ? `an dernier ${eur(anc[i])} HT` : '', b.x.cap != null ? `objectif ${eur(b.x.cap)} HT` : '', b.x.resa ? `${b.x.resa} couverts réservés` : ''].filter(Boolean).join(' · ')}</span>`}</div>
        <div class="co-e">${b.x.ferme && !b.reel ? '' : e == null ? `<span class="co-pastille">planning ${b.plan === 'partiel' ? 'incomplet' : 'à faire'}</span>` : `<span class="co-pastille ${e <= S.R.seuil_equipe ? 'ok' : 'ko'}">équipe ${Math.round(e)} %</span>`}</div></div>`;
    }).join('')}</div>
      <p class="muted small">Prévision d'après : ${METHODES[L.find(b => !b.reel && !b.x.ferme)?.p.methode || 'rien']}. C'est une aide, pas une certitude.${aAn ? '' : ' Importe tes ventes de l\'année précédente dans Réglages pour la comparer.'}</p>
      ${avecMeteo ? '<p class="muted small">Météo : <a href="https://api.met.no/" target="_blank" rel="noopener">MET Norway</a>, <a href="https://creativecommons.org/licenses/by/4.0/deed.fr" target="_blank" rel="noopener">CC BY 4.0</a>, résumée par jour.</p>' : ''}</div>
    <div class="card"><details><summary>L'effet de la météo sur tes ventes</summary><table class="table-mini pr-plan"><thead><tr><th>Temps</th><th>Effet</th><th>Jours observés</th></tr></thead><tbody>${eff.map(([k, e]) => `<tr><td>${C.TEMPS[k].icone} ${C.TEMPS[k].nom}</td><td>${ecart(e.effet)}</td><td>${e.n}</td></tr>`).join('')}</tbody></table>
      <p class="muted small">Au départ, ce sont mes hypothèses. Le Copilote les remplace peu à peu par ce qu'il observe chez toi.</p></details></div>`;
}

// ---------------------------------------------------------------- Comparer avec l'année précédente
function vueComparer() {
  const hier = C.plus(S.auj, -1), mois = S.auj.slice(0, 7), L = [];
  const carte = (t, c) => `<div class="card"><h3>${t}</h3>${c.n ? `<p class="pr-gros co-ecart ${c.ecart >= 0 ? 'co-ok' : 'co-ko'}">${ecart(c.ecart)}</p><p>${eur(c.cette)} contre ${eur(c.avant)} l'année précédente, sur ${c.n} jour${c.n > 1 ? 's' : ''}.</p>` : '<p class="muted">Pas encore de jours à comparer.</p>'}</div>`;
  for (let k = 0, m = mois; k < 12; k++, m = C.plus(`${m}-01`, -1).slice(0, 7)) {
    const c = C.comparer(S.jours, `${m}-01`, `${m}-31`), vendu = S.jours.filter(x => x.j.startsWith(m) && x.v != null).reduce((a, x) => a + x.v, 0);
    if (vendu) L.push([m, vendu, c]);
  }
  return `<h2>Année précédente${memo('comparer')}</h2><p class="muted small">Ventes hors taxes.</p><div class="co-cartes">${carte('Hier', C.comparer(S.jours, hier, hier))}${carte('7 derniers jours', C.comparer(S.jours, C.plus(S.auj, -7), hier))}${carte('Ce mois-ci', C.comparer(S.jours, `${mois}-01`, S.auj))}</div>
    <div class="card"><h3>Mois par mois</h3>${L.length ? `<div class="table-scroll"><table class="table-mini pr-plan"><thead><tr><th>Mois</th><th>Vendu</th><th>An dernier</th><th>Écart</th></tr></thead><tbody>${L.map(([m, x, c]) => `<tr><td>${jourFr(`${m}-01`, { month: 'short', year: '2-digit' })}</td><td>${eur(x)}</td><td>${c.n ? eur(c.avant) : '–'}</td><td>${c.n ? ecart(c.ecart) : '–'}${c.n && c.sans ? ' *' : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Aucune vente enregistrée pour l\'instant.</p>'}
      <p class="muted small">Chaque jour est comparé au même jour de la semaine, 52 semaines plus tôt.${L.some(l => l[2].n && l[2].sans) ? ' * Une partie des jours n\'a pas d\'équivalent : l\'écart porte seulement sur les autres.' : ''}</p></div>
    <div class="card"><p>Pas encore d'année précédente ? <button class="btn" id="co-vers-import">Importer d'anciennes ventes</button></p></div>`;
}

// ---------------------------------------------------------------- Réglages
function vueReglages() {
  const R = S.R, n = (k, l, o = '') => `<label>${l}<input type="number" step="any" min="0" name="${k}" value="${Number(R[k])}" required ${o}></label>`;
  const nb = S.jours.filter(x => x.s === 'copilote').length;
  return `<h2>Réglages</h2><form class="card" id="f-reg"><h3>Tes charges, par mois</h3><p class="small">Montants hors taxes. ${S.neuf ? 'Ce sont ceux de ton business plan, année 1 : vérifie-les, puis enregistre. Tant que ce n\'est pas fait, le planning ne les utilise pas.' : 'Le planning de Schedule utilise ces mêmes montants.'}</p>
      <div class="row">${n('loyer', 'Loyer et charges, €')}${n('fonctionnement', 'Énergie, assurances, autres, €')}${n('remuneration', 'Ta rémunération, cotisations comprises, €')}${n('prets', 'Remboursement des prêts, €')}</div>
      <h3 class="pr-titre">Tes repères</h3><div class="row">${n('cout_matiere', 'Coût des produits prévu, %', 'max="95"')}${n('frais_carte', 'Frais de carte, % des ventes HT', 'max="10"')}${n('seuil_equipe', 'Équipe, maximum en % des ventes', 'max="90"')}${n('heures_min', 'Équipe, minimum d\'heures par jour ouvert', 'max="200"')}</div>
      <p class="small pr-titre">Jours ouverts</p><div class="co-sem">${JOURS.map((j, i) => `<label class="check"><input type="checkbox" name="o${i}" ${R.ouverts[i] ? 'checked' : ''}> <span>${j}</span></label>`).join('')}</div>
      <button class="btn primary">Enregistrer</button></form>
    <form class="card" id="f-import"><h3>Ventes de l'année précédente</h3>${S.compare < C.JOURS_POUR_COMPARER ? `<p class="small">L'onglet « Comparer » apparaîtra tout seul dès ${C.JOURS_POUR_COMPARER} jours de vente avec leur équivalent l'an dernier (${S.compare} pour l'instant).</p>` : ''}<p class="small">Choisis un fichier CSV de ta caisse, ou colle deux colonnes : la date, puis les ventes du jour.</p>
      <label>Fichier<input type="file" id="co-fichier" accept=".csv,.txt,text/csv,text/plain"></label>
      <label>Ou colle ici<textarea name="texte" rows="5" placeholder="01/09/2027;1530&#10;02/09/2027;1720"></textarea></label>
      <div class="row"><label>Montants<select name="ttc"><option value="0">Hors taxes</option><option value="1">TTC</option></select></label><label>TVA moyenne, %<input type="number" name="tva" value="${S.tva}" min="0" max="20" step="0.1"></label></div>
      <p class="note">Tu peux utiliser les chiffres d'un ancien établissement comme point de départ, seulement si tu as encore le droit de t'en servir. Vérifie ton acte de vente.</p>
      <div class="boutons"><button class="btn primary">Importer</button>${nb ? `<button type="button" class="btn ghost" id="co-vider">Effacer les ${nb} jours importés</button>` : ''}</div></form>
    <div class="card"><h3>Météo</h3><p class="small">${R.meteo ? `Active.${S.d.meteo?.recu_le ? ` Dernière mise à jour : ${new Date(S.d.meteo.recu_le).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.` : ''}` : 'Désactivée.'}</p><button class="btn" id="co-meteo">${R.meteo ? 'Désactiver' : 'Activer la météo'}</button></div>`;
}

// ---------------------------------------------------------------- Affichage et actions
const ctxGps = () => ({ tva: S.tva, annee: S.annee, mois: moisGps(S.gps), manque: S.gpsManque });
const VUES = { gps: () => vueGps(S.gps, ctxGps()), jour: vueJour, prevision: vuePrevision, comparer: vueComparer, reglages: vueReglages };
function dessiner() {
  const visibles = ONGLETS.filter(([id]) => id !== 'comparer' || S.compare >= C.JOURS_POUR_COMPARER);   // « Comparer » arrive tout seul dès qu'il y a assez de ventes
  v.innerHTML = VUES[onglet]();
  $('#tabs').innerHTML = visibles.map(([id, i, l]) => `<button data-vue="${id}" class="${id === onglet ? 'active' : ''}"><span>${i}</span>${l}</button>`).join('');
  $$('#tabs button').forEach(b => b.addEventListener('click', () => { onglet = b.dataset.vue; window.scrollTo(0, 0); dessiner(); }));
  if (onglet === 'gps') brancherGps(v, S.gps, ctxGps(), async () => { await charger(); dessiner(); });
  $('#co-date')?.addEventListener('change', e => { if (e.target.value) { choisi = e.target.value; dessiner(); } });
  $('#co-vers-import')?.addEventListener('click', () => { onglet = 'reglages'; dessiner(); $('#f-import').scrollIntoView(); });
  $('#co-saisie')?.addEventListener('submit', e => { e.preventDefault(); agir(() => db.copiloteVentes([{ jour: choisi || S.auj, ventes: Number(e.target.ventes.value) }]), 'Ventes enregistrées.'); });
  $('#co-meteo')?.addEventListener('click', activerMeteo);
  $('#f-reg')?.addEventListener('submit', e => {
    e.preventDefault(); const f = e.target, r = { valide: true, ouverts: JOURS.map((_, i) => f[`o${i}`].checked) };
    for (const k of ['loyer', 'fonctionnement', 'remuneration', 'prets', 'cout_matiere', 'frais_carte', 'seuil_equipe', 'heures_min']) r[k] = Number(f[k].value);
    if (!r.ouverts.some(Boolean)) return toast('Il faut au moins un jour ouvert.');
    agir(() => db.copiloteReglages(r), 'Réglages enregistrés.');
  });
  $('#co-fichier')?.addEventListener('change', async e => { const x = e.target.files[0]; if (!x) return; if (x.size > 2e6) return toast('Fichier trop gros : 2 Mo au plus.'); $('#f-import').texte.value = await x.text(); });
  $('#f-import')?.addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target, r = C.lireVentes(f.texte.value, f.ttc.value === '1' ? Number(f.tva.value) : null), l = r.jours.filter(x => x.jour < S.auj);
    if (!l.length) return toast('Aucune ligne lisible : il faut une date, puis un montant.');
    const total = l.reduce((a, x) => a + x.ventes, 0);
    if (!await confirmer(`Importer ${l.length} jours ?`, `Du ${jourFr(l[0].jour, { day: 'numeric', month: 'long', year: 'numeric' })} au ${jourFr(l.at(-1).jour, { day: 'numeric', month: 'long', year: 'numeric' })}, total ${eur(total)} hors taxes.${r.refus ? ` ${r.refus} ligne(s) illisible(s) ignorée(s).` : ''}`, 'Importer')) return;
    agir(async () => { for (let i = 0; i < l.length; i += 400) await db.copiloteVentes(l.slice(i, i + 400)); }, `${l.length} jours importés.`);
  });
  $('#co-vider')?.addEventListener('click', async () => { if (await confirmer('Effacer ces ventes ?', 'Seulement celles importées ou saisies dans le Copilote. Brigade et Primes ne changent pas.', 'Effacer', true)) agir(() => db.copiloteVider(), 'Ventes effacées.'); });
}
async function agir(action, msg) { try { await action(); await charger(); if (msg) toast(msg); dessiner(); } catch (e) { toast(e.message); } }
async function activerMeteo() {
  if (S.R.meteo) return agir(() => db.copiloteMeteo(false), 'Météo désactivée.');
  if (!await confirmer('Activer la météo ?', 'Le service est celui de MET Norway. Lis ses conditions avant d\'accepter : docs.api.met.no/doc/TermsOfService', 'J\'ai lu et j\'accepte')) return;
  await agir(() => db.copiloteMeteo(true), 'Météo demandée.');
  for (let k = 0; k < 6 && S.d.meteo?.attente; k++) { await new Promise(r => setTimeout(r, 4000)); await charger().catch(() => {}); }
  dessiner();
}

async function demarrer() {
  try {
    const profil = await db.session() ? await db.profil() : null;
    if (!profil || profil.role === 'inactif') { v.innerHTML = '<div class="card"><h2>Copilote</h2><p>Connecte-toi d\'abord à Schedule, puis reviens ici.</p><a class="btn primary" href="./">Me connecter</a></div>'; return; }
    if (profil.role !== 'gerant' && profil.niveau !== 'admin') { v.innerHTML = '<div class="card"><h2>Copilote</h2><p>Cette page est réservée au gérant et aux administrateurs.</p></div>'; return; }
    await charger(); dessiner();
  } catch (e) { v.innerHTML = /copilote_donnees/.test(e.message) ? '<div class="card"><h2>Copilote</h2><p>Il reste une étape : lancer le script <strong>v27.sql</strong> dans Supabase (SQL Editor, puis Run). Cette page s\'ouvrira ensuite.</p></div>' : `<p class="erreur">${esc(e.message)}</p>`; }
}
demarrer();
// Page restée ouverte : on rafraîchit au retour, sans effacer une saisie en cours
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S && onglet !== 'reglages' && !document.querySelector('dialog[open]') && !v.contains(document.activeElement)) charger().then(dessiner).catch(() => {}); });
