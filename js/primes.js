// Cagnotte de primes au trimestre. Tout le calcul est dans la base (supabase/v25.sql) : ici, seulement l'affichage et la saisie.
import { db } from './data.js';
import { $, $$, esc, toast, confirmer } from './ui.js';
import { today, addDays } from './dates.js';
import { memo } from './memo.js';
import { avisCopilote } from './copilote-primes.js';

const nf = (x, d = 0) => Number(x || 0).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const eur = (x, d = 0) => `${nf(x, d)} €`;
const jourFr = (iso, o = { day: 'numeric', month: 'long' }) => new Date(`${iso}T12:00`).toLocaleDateString('fr-FR', o);
const PERIODES = { j: 'Par jour', s: 'Par semaine', m: 'Par mois', t: 'Par trimestre' };
const ENCOURS = { j: 'aujourd\'hui', s: 'cette semaine', m: 'ce mois-ci', t: 'ce trimestre' };
const POUR = { tous: 'toute l\'équipe', salle: 'la salle', cuisine: 'la cuisine', employe: 'personnel' };
const GROUPES = [
  ['tous', 'Objectifs pour toute l\'équipe', 'Exemples : planches vendues, desserts, avis clients.'],
  ['cuisine', 'Objectifs de la cuisine', 'Exemples : coût des produits (30 au plus, « Dernier chiffre »), plats renvoyés (5 au plus par mois).'],
  ['salle', 'Objectifs de la salle', 'Exemples : formules complètes, cafés gourmands.'],
  ['employe', 'Objectifs par employé', 'Seul l\'employé concerné voit le sien. Exemples : avis qui citent son prénom, desserts vendus.'],
];
const JOURS = ['Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.'];
const ALCOOL = /(^|[^a-zà-ÿ])(vins?|bi[èe]res?|cocktails?|spritz|champagne|alcools?|digestifs?|pastis|whisky|rhum)(?![a-zà-ÿ])/i;
const moisPlus = (iso, n) => { const [a, m] = iso.split('-').map(Number); const t = a * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}-01`; };
const nomMois = iso => jourFr(iso, { month: 'long' });
const finDe = debut => addDays(moisPlus(debut, 3), -1);
const libelle = t => `${nomMois(t.debut)} à ${jourFr(moisPlus(t.debut, 2), { month: 'long', year: 'numeric' })}`;

// Le bocal : niveau de 0 (vide) à 1 (objectif dépassé de 10 % sur le trimestre)
export function bocal(niveau) {
  const q = Math.max(0, Math.min(1, Number(niveau) || 0)), y = 196 - 150 * q;
  return `<svg class="pr-bocal" viewBox="0 0 160 210" role="img" aria-label="Cagnotte remplie à ${nf(q * 100)} %"><defs><clipPath id="pr-clip"><path d="M22 46Q22 34 38 32H122Q138 34 138 46V180Q138 198 120 198H40Q22 198 22 180Z"/></clipPath></defs>
    <g clip-path="url(#pr-clip)"><rect x="22" y="32" width="116" height="166" fill="#2f3d35"/>${q ? `<rect x="22" y="${y}" width="116" height="170" fill="#c8a45c"/><ellipse cx="80" cy="${y}" rx="58" ry="6" fill="#e6cb91"/>` : ''}</g>
    <path d="M22 46Q22 34 38 32H122Q138 34 138 46V180Q138 198 120 198H40Q22 198 22 180Z" fill="none" stroke="#f5efe4" stroke-width="3"/><rect x="30" y="12" width="100" height="20" rx="6" fill="#f5efe4"/></svg>`;
}

// Où en est l'équipe, en une phrase
export function phraseEtat(c) {
  if (!c.dernier) return 'Le trimestre commence : la cagnotte est à remplir !';
  const p = Number(c.avance_pct ?? 0), feu = Number(c.avance ?? c.avance_pct) >= 0 ? '🟢' : p > -2 ? '🟠' : '🔴';   // la même route que le GPS, sans jamais montrer le point mort
  const enEuros = c.avance != null, a = Number(enEuros ? c.avance : c.avance_pct), reste = Number(c.jours_restants);
  const val = enEuros ? eur(Math.abs(a)) : `${nf(Math.abs(a), 1)} %`;
  if (a > 0) return `${feu} <strong>${val} d'avance</strong> sur l'objectif. ${reste ? 'Plus on vend, plus la cagnotte se remplit.' : 'Objectif dépassé, bravo à tous !'}`;
  if (a < 0) return `${feu} <strong>${val} de retard.</strong> ${!reste ? 'Objectif non atteint : pas de prime ce trimestre.'
    : enEuros ? (c.ajuste ? 'L\'objectif des prochains jours est déjà ajusté pour rattraper.' : `Avec ${eur(Math.ceil(-a / reste))} de plus que l'objectif chaque jour, on rattrape et la cagnotte se remplit de nouveau.`) : 'On rattrape, et la cagnotte se remplit de nouveau.'}`;
  return 'Pile à l\'objectif : chaque vente en plus remplit la cagnotte.';
}

export function listeDefis(defis, f = null) {
  return defis.map(d => {
    const fait = Number(d.fait || 0), ok = d.gagne, max = d.sens === 'max', part = d.cible > 0 ? Math.min(100, fait / d.cible * 100) : fait > 0 ? 100 : 0;
    const chiffre = x => nf(x, Number.isInteger(Number(x)) ? 0 : 1);
    return `<div class="pr-defi"><span><strong>${esc(d.nom)}</strong> ${ENCOURS[d.periode]}${f != null ? ` · ${eur(d.montant * f, 2)}` : ''}</span><span>${ok ? 'Gagné !' : d.fait == null ? 'à relever' : max ? `${chiffre(fait)}, maximum ${chiffre(d.cible)}` : `${chiffre(fait)} sur ${chiffre(d.cible)}`}${f != null && d.gagnes ? ` · déjà ${d.gagnes} fois` : ''}</span>
      <div class="pr-barre ${max && fait > d.cible ? 'trop' : ''}"><i style="width:${part}%"></i></div></div>`;
  }).join('');
}

// Tablette, après le pointage d'arrivée : l'équipe seulement, jamais la part personnelle
export function ecranPointeuse(d) {
  const c = { ...d.cagnotte, ajuste: d.objectif_jour != null };
  return `<div class="pr-heros"><div class="pr-pot">${bocal(c.niveau)}<div>
      ${Number(d.objectif_jour) > 0 ? `<p>Objectif du jour, toute l'équipe</p><div class="pr-gros">${eur(Math.ceil(d.objectif_jour / 10) * 10)}</div>` : ''}
      <p>Cagnotte de l'équipe</p><div class="pr-gros">${eur(c.brut)}</div>
      ${d.evolution != null ? `<p>${jourFr(c.dernier, { weekday: 'long' })} : <strong>${d.evolution >= 0 ? '+' : '−'}${eur(Math.abs(d.evolution))}</strong></p>` : ''}</div></div>
    <p class="pr-etat">${phraseEtat(c)}</p>${listeDefis(d.defis)}<p class="pr-doux">Ta part est dans ton espace Schedule. Montants bruts, provisoires.</p></div>`;
}

// ================================================================ ESPACE SALARIÉ
export async function vuePrimesSalarie(v) {
  const d = await db.mesPrimes();
  if (!d) { v.innerHTML = '<h2>Ma prime</h2><p class="vide">Pas de cagnotte en ce moment.</p>'; return; }
  const c = { ...d.cagnotte, ajuste: d.objectif_jour != null }, m = d.moi, r = d.regles, H = d.historique, mx = Math.max(1, ...H.map(h => Number(h.brut)));
  const f = Math.min(m.heures / 39, 1), jours = [0, 1, 2].map(k => moisPlus(r.debut, k));
  v.innerHTML = `<h2>Ma prime</h2>
    <div class="pr-heros"><div class="pr-pot">${bocal(c.niveau)}<div><p>Ma part, ${d.cloture ? 'validée' : 'à ce jour'}${memo('ma_part')}</p><div class="pr-gros">${eur(m.total, 2)}</div><p>Cagnotte de l'équipe${memo('cagnotte')} : <strong>${eur(c.brut)}</strong></p></div></div>
      <p class="pr-etat">${phraseEtat(c)}</p>${Number(d.objectif_jour) > 0 ? `<p>Objectif du jour, toute l'équipe : <strong>${eur(Math.ceil(d.objectif_jour / 10) * 10)}</strong></p>` : ''}
      <p class="pr-doux">${d.cloture ? 'Montant brut définitif, versé avec la paie.' : `Estimation brute. La prime est due seulement si l'objectif est dépassé le ${jourFr(r.fin)}.`}${c.dernier ? ` Ventes saisies jusqu'au ${jourFr(c.dernier)}.` : ''}</p></div>
    ${H.length > 1 ? `<div class="card"><h3>Les derniers jours</h3><div class="pr-jours">${H.map((h, i) => `<div title="${jourFr(h.jour)} : ${eur(h.brut)}"><i class="${i && Number(h.brut) < Number(H[i - 1].brut) ? 'baisse' : ''}" style="height:${Math.max(1, h.brut / mx * 100)}%"></i><span>${Number(h.jour.slice(8))}</span></div>`).join('')}</div><p class="muted small">En rouge, les jours où la cagnotte a baissé.</p></div>` : ''}
    <div class="card"><h3>D'où vient ma part</h3><table class="table-mini"><tbody>
      <tr><td>Part de l'équipe, pour ${nf(m.heures, m.heures % 1 ? 1 : 0)} h par semaine</td><td class="pr-d">${eur(m.equipe, 2)}</td></tr>
      <tr><td>Ponctualité<br><span class="muted small">${jours.map((j, k) => `${nomMois(j)} : ${j > d.jour ? 'à venir' : m.mois_ok[k] ? 'gagné' : 'non gagné'}`).join(', ')}</span></td><td class="pr-d">${eur(m.ponctualite, 2)}</td></tr>
      <tr><td>Objectifs</td><td class="pr-d">${eur(m.defis, 2)}</td></tr></tbody></table>
      ${d.retards.length ? `<p class="muted small">Retards : ${d.retards.map(x => `${jourFr(x.jour)}, ${x.minutes} min${x.justifie ? ' (justifié)' : ''}`).join(' ; ')}. Une erreur ? Signale-la à ton responsable.</p>` : ''}
      ${d.defis.length ? `<h3 style="margin-top:1rem">Mes objectifs</h3>${listeDefis(d.defis, f)}` : ''}</div>
    <div class="card"><details><summary>Lire le règlement de prime</summary><pre class="pr-regl">${esc(reglement(r))}</pre></details></div>`;
}

// ================================================================ GÉRANT
let choisi = null, jourSaisie = null, onglet = 'jour';
// Onglets du module Primes : Aujourd'hui, Objectifs, Règles, Équipe
export const ONGLETS_GERANT = [{ id: 'jour', icone: '🏆', label: 'Aujourd\'hui' }, { id: 'objectifs', icone: '🎯', label: 'Objectifs' }, { id: 'regles', icone: '⚖️', label: 'Règles' }, { id: 'equipe', icone: '👥', label: 'Équipe' }];
export function allerOnglet(v, id) { onglet = id; $$('[data-ong]', v).forEach(x => { x.hidden = x.dataset.ong !== id; }); }

export async function vuePrimesGerant(v) {
  let liste;
  try { liste = await db.primesTrimestres(); } catch (e) {
    if (!/primes_trimestres/.test(e.message)) throw e;
    v.innerHTML = '<h2>Primes</h2><div class="card"><p>Il reste une étape : lancer le script <strong>v25.sql</strong> dans Supabase (SQL Editor, puis Run). Cette page s\'ouvrira ensuite.</p></div>'; return;
  }
  const auj = today();
  const annees = await db.primesAnnees().catch(() => null);   // null : script v26 pas encore lancé
  let t = liste.find(x => x.id === choisi) || liste.find(x => x.debut <= auj && finDe(x.debut) >= auj) || liste.filter(x => x.debut > auj).at(-1) || liste[0];
  if (choisi === 'nouveau' || !t) return nouveau(v, liste, annees);
  choisi = t.id;
  if (onglet === 'annee') onglet = 'jour';
  // L'année qui contient ce trimestre, sinon la dernière créée
  const an = annees?.find(x => x.debut <= t.debut && moisPlus(x.debut, 12) > t.debut) || annees?.[0] || null;
  const [d, defis] = await Promise.all([db.primesGerant(t.id), db.primesDefis(t.id)]);
  const c = { ...d.cagnotte, ajuste: !!annees }, clos = !!t.cloture_le, fin = finDe(t.debut), debute = t.debut <= auj, dis = clos ? 'disabled' : '';
  const brut = d.parts.reduce((a, p) => a + Number(p.total), 0), cout = brut * t.charge;
  const manque = d.jours.filter(j => j.ouvert && j.ventes == null && j.jour < auj);
  if (!jourSaisie || jourSaisie < t.debut || jourSaisie > fin) jourSaisie = auj < t.debut ? t.debut : auj > fin ? fin : auj;
  const js = d.jours.find(j => j.jour === jourSaisie), actifs = defis.filter(x => x.actif);
  const garde = 100 - Math.max(t.maximum, t.part), obj = t.objectifs.reduce((a, b) => a + Number(b), 0);
  const num = (n, l, val, o = '') => `<label>${l}<input type="number" step="any" min="0" name="${n}" value="${val ?? ''}" ${o} ${dis}></label>`;
  const nomDe = id => d.equipe.find(x => x.id === id)?.nom || 'ancien salarié';
  const avis = debute && t.publie && !clos ? '<p class="note">Le trimestre a commencé : un changement défavorable à l\'équipe ne peut s\'appliquer qu\'au trimestre suivant, après information écrite.</p>' : '';
  // Un règlement ne montre jamais les objectifs personnels d'un collègue
  const texteRegl = id => reglement({ ...d.regles, defis: d.regles.defis.filter(x => !x.employe_id || x.employe_id === id) }, id ? nomDe(id) : '');
  const pret = !clos && auj > fin && !d.jours.some(j => j.ouvert && j.ventes == null) && t.cout_reel != null;
  v.innerHTML = `
    <div class="vue-head"><h2>Primes</h2><label class="pr-choix"><span class="sr">Trimestre</span><select id="pr-trim">${liste.map(x => `<option value="${x.id}" ${x.id === t.id ? 'selected' : ''}>${esc(libelle(x))}</option>`).join('')}<option value="nouveau">+ Nouveau trimestre</option></select></label></div>
    ${garde <= 0 ? '<p class="note">Tu donnes toute la marge en plus : il ne te reste rien.</p>' : ''}
    <div data-ong="jour">
    <div class="pr-heros"><div class="pr-pot">${bocal(c.niveau)}<div><p>Cagnotte à verser, brute${memo('cagnotte')}</p><div class="pr-gros">${eur(c.brut)}</div><p>Coût pour toi, charges comprises : <strong>${eur(cout)}</strong><br>Marge en plus qui te reste : <strong>${eur(c.marge - cout)}</strong></p></div></div>
      <p class="pr-etat">${phraseEtat(c)}</p></div>
    <form class="card" id="f-jour"><h3>Saisie du soir</h3>
      ${manque.length ? `<p class="note">Ventes à saisir : ${manque.slice(0, 6).map(j => `<button type="button" class="btn petit" data-jour="${j.jour}">${jourFr(j.jour)}</button>`).join(' ')}${manque.length > 6 ? ` et ${manque.length - 6} autres jours` : ''}</p>` : ''}
      <div class="row"><label>Jour<input type="date" name="jour" min="${t.debut}" max="${fin}" value="${jourSaisie}"></label>
      ${num('ventes', 'Ventes hors taxes, €', js?.ventes)}</div>
      ${GROUPES.map(([g, titre]) => { const l = actifs.filter(x => x.pour === g); return l.length ? `<p class="small pr-titre"><strong>${titre}</strong></p><div class="row">${l.map(x => num(`q_${x.id}`, `${esc(x.nom)}${g === 'employe' ? ` · ${esc(nomDe(x.employe_id))}` : ''}${x.mode === 'releve' ? ' (si relevé)' : ''}`, js?.quantites?.[x.id])).join('')}</div>` : ''; }).join('')}
      <p class="muted small">À recopier du ticket de fermeture. ${js?.ouvert ? `Objectif de ce jour : ${eur(js.cap ?? js.objectif)} hors taxes.` : 'Jour fermé : pas d\'objectif.'}</p>
      <button class="btn primary" ${dis}>Enregistrer la journée</button></form>
    <div class="card"><h3>Retards du pointage</h3>${d.retards.length ? d.retards.map(r => `<label class="check pr-ret"><input type="checkbox" data-ret="${r.pointage_id}" ${r.justifie ? 'checked' : ''} ${dis}> <span>${esc(r.nom)}, ${jourFr(r.jour)}, ${r.minutes} min · justifié</span></label>`).join('') : `<p class="muted small">Aucun retard de plus de ${t.tolerance} minutes.</p>`}</div></div>
    <div data-ong="objectifs">
    ${annees && !clos && !t.publie && !defis.length && liste.some(x => x.debut < t.debut) ? '<button class="btn" id="pr-reprendre">Reprendre les règles et objectifs du trimestre d\'avant</button>' : ''}
    <form class="card" id="f-obj"><h3>Objectif général : les ventes</h3>
      ${avis}
      <p class="small">Objectif du trimestre : <strong>${eur(obj)}</strong> hors taxes. C'est la somme qu'il te faut : rien n'est versé en dessous.</p>
      ${an && !t.publie && t.debut > auj ? '<p class="note">Ces montants suivent ton GPS et se recalculent tout seuls. Pour les changer : <a href="copilote.html">Chiffres › GPS</a>.</p>' : ''}
      <div class="row">${[0, 1, 2].map(k => num(`o${k}`, `${nomMois(moisPlus(t.debut, k))}, €`, t.objectifs[k])).join('')}</div>
      <p class="small pr-titre">Force de chaque jour : 100 pour un jour normal, 0 si tu es fermé.</p>
      <div class="pr-sept">${JOURS.map((j, k) => num(`p${k}`, j, t.poids[k])).join('')}</div>
      <button class="btn primary" ${dis}>Enregistrer l'objectif</button></form>
    ${clos ? '' : '<div class="card co-avis" id="pr-avis"><h3>◎ L\'avis du Copilote</h3><p class="small">Il regarde tes vraies ventes et te propose des objectifs réalisables, financés par ce qu\'ils te rapportent.</p><button class="btn primary" id="pr-demander">Demander son avis</button></div>'}
    <p class="small">Les objectifs ci-dessous ajoutent une prime à la cagnotte. Ils sont payés seulement si l'objectif des ventes est dépassé, et jamais au-delà de ton maximum.</p>
    ${GROUPES.map(([g, titre, aide]) => `<div class="card"><h3>${titre}</h3><p class="muted small">${aide}</p>
      ${defis.filter(x => x.pour === g).map(x => formDefi(x, dis, num, d.equipe)).join('')}
      ${clos ? '' : g === 'employe' && !d.equipe.length ? '<p class="muted small">Ajoute d\'abord tes salariés dans Schedule › Équipe.</p>' : `<button class="btn" data-ajout="${g}">+ Ajouter un objectif</button>`}</div>`).join('')}
    <p class="muted small">📌 Un objectif personnel doit être mesurable, réalisable et lié au travail. Il est réduit tout seul quand la personne est absente.</p>
    </div>
    <div data-ong="regles"><form class="card" id="f-regles"><h3>Règles de la cagnotte</h3>${avis}
      <p class="small pr-titre">La cagnotte prend une part de la marge gagnée au-dessus de l'objectif, charges comprises.</p>
      <div class="row">${num('part', 'Part pour l\'équipe, %', t.part, 'max="100"')}${num('maximum', 'Maximum avec les objectifs, %', t.maximum, 'max="100"')}${num('charge', 'Coût pour 1 € de prime brute', t.charge, 'max="3"')}${num('cout_prevu', 'Coût des produits prévu, %', t.cout_prevu, 'max="95"')}${num('ponctualite', 'Dont ponctualité, %', t.ponctualite, 'max="100"')}${num('tolerance', 'Retard toléré, minutes', t.tolerance)}${num('retards_acceptes', 'Retards acceptés par mois', t.retards_acceptes)}</div>
      <p class="small">Tu gardes toujours au moins <strong>${nf(Math.max(0, garde))} %</strong> de la marge en plus.</p>
      <div class="table-scroll"><table class="table-mini"><thead><tr><th>Ventes</th><th>Prime brute pour 39 h</th><th>Coût pour toi</th><th>Il te reste</th></tr></thead><tbody>${[0, 2, 5, 10].map(x => { const m = obj * x / 100 * (99 - t.cout_prevu) / 100, b = m * t.part / 100 / t.charge; return `<tr><td>${x ? `+${x} %` : 'Objectif pile'}</td><td>${eur(d.etp > 0 ? b / d.etp : 0)}</td><td>${eur(b * t.charge)}</td><td>${eur(m - b * t.charge)}</td></tr>`; }).join('')}</tbody></table></div>
      <p class="muted small">Sans les objectifs supplémentaires. Le coût pour 1 € brut est une estimation, à confirmer par ton cabinet de paie.</p>
      <label class="check"><input type="checkbox" name="montrer_ca" ${t.montrer_ca ? 'checked' : ''} ${dis}> <span>Montrer les ventes en euros à l'équipe</span></label>
      <button class="btn primary" ${dis}>Enregistrer les règles</button></form>
    </div>
    <div data-ong="equipe">
    <div class="card"><h3>Montrer à l'équipe</h3>
      <p class="small">Remets d'abord le règlement écrit à chacun, avant le début du trimestre. Ensuite, chaque salarié suit sa part dans son espace et la cagnotte s'affiche après le pointage d'arrivée.</p>
      <details><summary>Règlement à remettre</summary><label>Pour qui<select id="pr-qui"><option value="">Règles communes</option>${d.equipe.map(x => `<option value="${x.id}">${esc(x.nom)}, avec ses objectifs personnels</option>`).join('')}</select></label><pre class="pr-regl" id="pr-texte">${esc(texteRegl(''))}</pre><button class="btn" id="pr-copie">Copier le règlement</button></details>
      <p class="muted small">📌 Modèle à faire relire par ton cabinet de paie ou ton avocat.</p>
      <button class="btn ${t.publie ? '' : 'primary'}" id="pr-publier" ${dis}>${t.publie ? 'Cacher à l\'équipe' : 'Montrer à l\'équipe'}</button></div>
    <div class="card"><h3>Fin du trimestre</h3>
      <div class="table-scroll"><table class="table-mini"><thead><tr><th>Employé</th><th>Équipe</th><th>Ponctualité</th><th>Objectifs</th><th>Prime brute</th></tr></thead><tbody>${d.parts.map(p => `<tr><td>${esc(p.nom)}</td><td>${eur(p.equipe)}</td><td>${eur(p.ponctualite)}</td><td>${eur(p.defis)}</td><td><strong>${eur(p.total, 2)}</strong></td></tr>`).join('') || '<tr><td colspan="5">Aucun salarié en salle ou en cuisine.</td></tr>'}</tbody></table></div>
      <form id="f-cout" class="pr-ligne">${num('cout_reel', 'Coût des produits constaté à l\'inventaire, %', t.cout_reel, 'max="100"')}<button class="btn" ${dis}>Enregistrer</button></form>
      <p class="muted small">S'il est plus élevé que prévu, la cagnotte baisse d'autant.</p>
      <div class="boutons">${clos ? '<button class="btn" id="pr-rouvrir">Rouvrir</button>' : `<button class="btn primary" id="pr-clore" ${pret ? '' : 'disabled'}>${brut > 0 ? 'Valider les primes' : 'Clôturer sans prime'}</button>`}<button class="btn" id="pr-paie">Copier pour la paie</button></div>
      ${clos ? `<p class="small">Validé le ${jourFr(t.cloture_le.slice(0, 10))}.</p>` : pret ? '' : `<p class="muted small">Possible après le ${jourFr(fin)}, une fois toutes les ventes et le coût des produits saisis.</p>`}</div>
    ${clos || (debute && t.publie) ? '' : '<button class="btn danger" id="pr-suppr">Supprimer ce trimestre</button>'}</div>`;

  const faire = async (action, msg) => { try { await action(); if (msg) toast(msg); await vuePrimesGerant(v); } catch (e) { toast(e.message); } };
  const garderPlace = fn => async (...a) => { const y = window.scrollY; await fn(...a); window.scrollTo(0, y); };
  const agir = garderPlace(faire);
  allerOnglet(v, onglet);
  $('#pr-demander', v)?.addEventListener('click', () => avisCopilote($('#pr-avis', v), { t, d, defis, ajouter: async r => { if (await sur()) agir(() => db.primesDefi({ trimestre_id: t.id, employe_id: null, actif: true, ...r }), 'Objectif ajouté.'); } }));
  $('#pr-reprendre', v)?.addEventListener('click', () => agir(() => db.primesReprendre(t.id), 'Règles et objectifs repris.'));
  const val = (f, n) => (f[n].value === '' ? null : Number(f[n].value));
  $('#pr-trim', v).addEventListener('change', e => { choisi = e.target.value; jourSaisie = null; faire(async () => {}); });
  const fj = $('#f-jour', v);
  fj.jour.addEventListener('change', () => { if (fj.jour.value) { jourSaisie = fj.jour.value; agir(async () => {}); } });
  $$('[data-jour]', v).forEach(b => b.addEventListener('click', () => { jourSaisie = b.dataset.jour; agir(async () => {}); }));
  fj.addEventListener('submit', e => {
    e.preventDefault();
    const q = { ...(js?.quantites || {}) };
    actifs.forEach(x => { const n = val(fj, `q_${x.id}`); if (n == null) delete q[x.id]; else q[x.id] = n; });
    agir(async () => { await db.primesJour({ trimestre_id: t.id, jour: jourSaisie, ventes: val(fj, 'ventes'), quantites: q }); if (an) await db.primesAnneeAppliquer(an.id); }, an ? 'Journée enregistrée, objectifs ajustés.' : 'Journée enregistrée.');
  });
  // Règles déjà remises à l'équipe : on demande confirmation avant tout changement
  const sur = async () => !(debute && t.publie) || confirmer('Changer les règles en cours de trimestre ?', 'L\'équipe a déjà reçu le règlement. Un changement qui lui est défavorable ne peut s\'appliquer qu\'au trimestre suivant.', 'Changer quand même');
  $('#f-obj', v).addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target;
    const r = { objectifs: [0, 1, 2].map(k => val(f, `o${k}`) || 0), poids: JOURS.map((_, k) => val(f, `p${k}`) || 0) };
    if (r.poids.every(x => !x)) return toast('Il faut au moins un jour ouvert par semaine.');
    if (JSON.stringify(r.poids) !== JSON.stringify(t.poids.map(Number)) && t.jours) r.jours = null;   // jours réglés à la main : ils remplacent ceux du GPS
    if (await sur()) agir(() => db.primesMaj(t.id, r), 'Objectif enregistré.');
  });
  $('#f-regles', v).addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target, r = { montrer_ca: f.montrer_ca.checked };
    for (const n of ['part', 'maximum', 'charge', 'cout_prevu', 'ponctualite', 'tolerance', 'retards_acceptes']) { r[n] = val(f, n); if (r[n] == null) return toast('Remplis toutes les cases des règles.'); }
    if (await sur()) agir(() => db.primesMaj(t.id, r), 'Règles enregistrées.');
  });
  $$('.pr-form-defi', v).forEach(f => {
    f.addEventListener('submit', async e => {
      e.preventDefault();
      if (f.sens.value === 'min' && !(val(f, 'quantite') > 0)) return toast('Indique combien : plus que 0.');
      if (await sur()) agir(() => db.primesDefi({ id: f.dataset.id, trimestre_id: t.id, nom: f.nom.value.trim(), periode: f.periode.value, quantite: val(f, 'quantite'), montant: val(f, 'montant'), pour: f.dataset.pour, employe_id: f.employe_id?.value || null, sens: f.sens.value, mode: f.mode.value, actif: f.actif.checked }), 'Objectif enregistré.');
    });
    $('[data-suppr]', f)?.addEventListener('click', async () => { if (await confirmer('Supprimer cet objectif ?', 'Les chiffres déjà saisis pour cet objectif ne compteront plus.', 'Supprimer', true)) agir(() => db.primesDefiSuppr(f.dataset.id), 'Objectif supprimé.'); });
  });
  $$('[data-ajout]', v).forEach(b => b.addEventListener('click', () => agir(() => db.primesDefi({ trimestre_id: t.id, nom: 'Nouvel objectif', periode: 'm', quantite: 20, montant: 10, pour: b.dataset.ajout, employe_id: b.dataset.ajout === 'employe' ? d.equipe[0].id : null, actif: false }), 'Objectif ajouté : règle-le, puis coche « Actif ».')));
  $$('[data-ret]', v).forEach(i => i.addEventListener('change', () => agir(() => db.primesJustifier(i.dataset.ret, i.checked))));
  $('#f-cout', v).addEventListener('submit', e => { e.preventDefault(); agir(() => db.primesMaj(t.id, { cout_reel: val(e.target, 'cout_reel') }), 'Coût des produits enregistré.'); });
  $('#pr-publier', v).addEventListener('click', async () => {
    if (!t.publie && !await confirmer('Montrer la cagnotte à l\'équipe ?', 'As-tu remis le règlement écrit à chaque salarié ?', 'Oui, montrer')) return;
    agir(() => db.primesMaj(t.id, { publie: !t.publie }), t.publie ? 'Cagnotte cachée.' : 'Cagnotte visible par l\'équipe.');
  });
  const copier = async (txt, ok) => { try { await navigator.clipboard.writeText(txt); toast(ok); } catch { toast('Copie impossible sur cet appareil.'); } };
  $('#pr-qui', v).addEventListener('change', e => { $('#pr-texte', v).textContent = texteRegl(e.target.value); });
  $('#pr-copie', v).addEventListener('click', () => copier($('#pr-texte', v).textContent, 'Règlement copié.'));
  $('#pr-paie', v).addEventListener('click', () => copier(`Primes ${libelle(t)}, montants bruts${clos ? '' : ' provisoires'}\n${d.parts.map(p => `${p.nom} : ${eur(p.total, 2)}`).join('\n')}`, 'Montants copiés.'));
  $('#pr-clore', v)?.addEventListener('click', async () => { if (await confirmer('Clôturer le trimestre ?', `Total : ${eur(brut, 2)} bruts, environ ${eur(cout)} charges comprises. Les montants ne bougeront plus.`, 'Valider')) agir(() => db.primesCloturer(t.id, true), 'Trimestre clôturé.'); });
  $('#pr-rouvrir', v)?.addEventListener('click', async () => { if (await confirmer('Rouvrir le trimestre ?', 'Les montants redeviennent provisoires.', 'Rouvrir')) agir(() => db.primesCloturer(t.id, false), 'Trimestre rouvert.'); });
  $('#pr-suppr', v)?.addEventListener('click', async () => { if (await confirmer('Supprimer ce trimestre ?', 'Ses règles, ses objectifs et ses ventes saisies seront effacés.', 'Supprimer', true)) { choisi = null; faire(() => db.primesSuppr(t.id), 'Trimestre supprimé.'); } });
}

function formDefi(x, dis, num, equipe) {
  const sel = (n, l, o, a) => `<label>${l}<select name="${n}" ${dis}>${Object.entries(o).map(([k, b]) => `<option value="${k}" ${k === a ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>`;
  const noms = Object.fromEntries(equipe.map(e => [e.id, e.nom]));
  if (x.employe_id && !noms[x.employe_id]) noms[x.employe_id] = 'Ancien salarié';
  return `<form class="pr-form-defi" data-id="${x.id}" data-pour="${x.pour}"><div class="row">${x.pour === 'employe' ? sel('employe_id', 'Qui', noms, x.employe_id) : ''}<label>Quoi<input name="nom" maxlength="60" required value="${esc(x.nom)}" ${dis}></label>${sel('sens', 'But', { min: 'Au moins', max: 'Au plus' }, x.sens)}${num('quantite', 'Combien', x.quantite, 'required')}${sel('periode', 'Durée', PERIODES, x.periode)}${num('montant', x.pour === 'employe' ? 'Prime brute, €' : 'Prime brute par personne, €', x.montant, 'required')}${sel('mode', 'Comment compter', { cumul: 'Additionner', releve: 'Dernier chiffre' }, x.mode)}</div>
    ${ALCOOL.test(x.nom) && x.sens === 'min' ? '<p class="note">Je te déconseille un objectif sur l\'alcool : pousser à la vente se retourne contre toi si un client est servi ivre. Vise plutôt la nourriture ou le sans alcool.</p>' : ''}
    <div class="pr-ligne"><label class="check"><input type="checkbox" name="actif" ${x.actif ? 'checked' : ''} ${dis}> <span>Actif</span></label>${dis ? '' : '<button class="btn">Enregistrer</button><button type="button" class="btn ghost" data-suppr>Supprimer</button>'}</div></form>`;
}

function nouveau(v, liste, annees) {
  const p = liste[0], auj = today();   // liste[0] = le plus récent : on repart de ses règles
  const debut = p ? moisPlus(p.debut, 3) : moisPlus(auj, 1);
  v.innerHTML = `<div class="vue-head"><h2>${annees && !annees.length ? 'Tes objectifs' : 'Nouveau trimestre'}</h2>${liste.length ? '<button class="btn" id="pr-retour">Retour</button>' : ''}</div>
    ${annees && !annees.length ? '<div class="card"><h3>Le plus simple</h3><p>Donne ton point mort et ton objectif de l\'année : les trimestres se créent tout seuls.</p><a class="btn primary" href="copilote.html">Ouvrir le GPS</a></div><h3 class="pr-titre">Ou un seul trimestre</h3>' : ''}
    <form class="card" id="f-nouv"><p class="small">La cagnotte se remplit quand les ventes dépassent l'objectif, et redescend en cas de retard. Sous l'objectif, aucune prime.</p>
      <label>Premier mois<input type="month" name="mois" value="${debut.slice(0, 7)}" required></label>
      <div class="row">${[0, 1, 2].map(k => `<label>Ventes visées, mois ${k + 1}, € hors taxes<input type="number" name="o${k}" min="1" step="any" required value="${p?.objectifs[k] ?? ''}"></label>`).join('')}</div>
      <p class="muted small">${p ? 'Les autres règles sont reprises du trimestre précédent.' : 'Tu régleras les objectifs et la part de l\'équipe juste après.'} Rien n'est montré à l'équipe tant que tu ne le décides pas.</p>
      <button class="btn primary">Créer le trimestre</button></form>`;
  $('#pr-retour', v)?.addEventListener('click', () => { choisi = null; vuePrimesGerant(v); });
  $('#f-nouv', v).addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target;
    const r = { debut: `${f.mois.value}-01`, objectifs: [0, 1, 2].map(k => Number(f[`o${k}`].value)) };
    if (p) for (const n of ['poids', 'cout_prevu', 'part', 'maximum', 'charge', 'ponctualite', 'tolerance', 'retards_acceptes', 'montrer_ca']) r[n] = p[n];
    try { choisi = (await db.primesCreer(r)).id; jourSaisie = null; toast('Trimestre créé.'); await vuePrimesGerant(v); } catch (err) { toast(err.message); }
  });
}

// ================================================================ RÈGLEMENT (écrit depuis les réglages)
export function reglement(r, nom = '') {
  return `RÈGLEMENT DE PRIME TRIMESTRIELLE${nom ? `, ${nom}` : ''}
Période : ${jourFr(r.debut)} au ${jourFr(r.fin, { day: 'numeric', month: 'long', year: 'numeric' })}

1. Condition
La prime est due seulement si les ventes hors taxes du trimestre dépassent l'objectif de ${eur(r.objectif)}. En dessous, aucune prime n'est due, objectifs supplémentaires compris. Elle concerne les salariés de salle, de cuisine et des autres postes, hors direction.

2. Cagnotte
Marge en plus : ventes × (99 % − coût des produits constaté), moins objectif × ${nf(99 - r.cout_prevu, 1)} %. Si le résultat est négatif, la cagnotte est à zéro. Le 1 % retiré couvre les frais de carte bancaire.
Cagnotte brute : ${nf(r.part, 1)} % de cette marge, divisés par ${nf(r.charge, 2)} pour tenir compte des cotisations de l'employeur.
Le coût des produits est mesuré à l'inventaire de fin de période.

3. Partage
Selon les heures du contrat, sur la base de 39 h. Dont ${nf(r.ponctualite)} % pour la ponctualité : un tiers par mois comptant au plus ${r.retards_acceptes} retard(s) non justifié(s) de plus de ${r.tolerance} minutes.

4. Objectifs supplémentaires
${r.defis.map(x => `- ${x.nom} : ${x.sens === 'max' ? 'au plus' : 'au moins'} ${nf(x.quantite, Number.isInteger(Number(x.quantite)) ? 0 : 1)} ${PERIODES[x.periode].toLowerCase()}${x.mode === 'releve' ? ' (dernier chiffre relevé)' : ''}, ${eur(x.montant, 2)} bruts${x.pour === 'employe' ? ' (objectif personnel)' : ` par personne (${POUR[x.pour]})`}`).join('\n') || '- aucun'}
Au prorata des heures du contrat. La cible d'une semaine est réduite en proportion des jours fermés ou hors trimestre, et celle d'un objectif personnel en proportion des absences du salarié. Un objectif « au plus » se gagne en fin de période, si tous les chiffres ont été notés. Cagnotte et objectifs réunis ne dépassent pas ${nf(r.maximum)} % de la marge en plus ; au-delà, les primes d'objectifs sont réduites dans la même proportion pour tous.

5. Suivi et versement
Les ventes sont saisies chaque soir depuis le ticket de fermeture, que le salarié peut demander à consulter. Le montant affiché est une estimation : il monte ou descend chaque jour. Il devient définitif à la clôture, puis est versé avec la paie du mois suivant, soumis à cotisations.

6. Garanties
Arrivée ou départ en cours de trimestre : si l'objectif est dépassé, prime au prorata du temps de présence au contrat.
Une absence pour maladie, accident, congés, maternité, paternité, grève ou mandat ne réduit pas la part du salarié et ne compte jamais comme un retard.
Un retard n'entraîne aucune retenue sur le salaire.
Les règles ne changent pas au détriment du salarié pendant la période.
Chaque salarié voit sa part, jamais celle de ses collègues, et peut demander la correction de ses données.
Ce règlement vaut pour cette période. Un nouveau est remis pour chaque trimestre.

Remis le :                    Signatures :`;
}
