// Registre unique du personnel (C. trav. L1221-13, D1221-23 à D1221-27) et aide à la DPAE (R1221-1).
// Réservé aux administrateurs : les règles de la base refusent tout autre accès.
import { db } from './data.js';
import { aVerifier, $, $$, esc, toast, modal } from './ui.js';
import { today } from './dates.js';
import { essaiLegal, finDuree, lireDuree, texteDuree, dateLongue } from './essai.js';
import { ouvrirContrats, rappelEssai } from './contrats.js';
import { POSITIONS, libelleQualif, positionDe, tauxMinimum, NIVEAUX_HCR, ECHELONS, DIPLOMES, MINIMA_DATE, repereDe, dansFourchette, euroH, EMPLOIS_REPERES, SMIC_HORAIRE, SMIC_DATE } from './hcr.js';

export const CONTRATS_REG = {
  CDI: 'CDI', CDD: 'CDD', CDD_usage: 'CDD d\'usage (extra)', apprentissage: 'Contrat d\'apprentissage',
  professionnalisation: 'Contrat de professionnalisation', stage: 'Stage',
};
const DEPUIS_FICHE = { CDI: 'CDI', CDD: 'CDD', extra: 'CDD_usage', apprenti: 'apprentissage' };
const NATIONALITES = ['Française', 'Algérienne', 'Allemande', 'Belge', 'Brésilienne', 'Britannique', 'Camerounaise', 'Chinoise', 'Espagnole', 'Ivoirienne',
  'Italienne', 'Malienne', 'Marocaine', 'Philippine', 'Polonaise', 'Portugaise', 'Roumaine', 'Sénégalaise', 'Sri-lankaise', 'Suisse', 'Tunisienne', 'Turque', 'Ukrainienne'];

// Liste des 15 positions HCR, groupées par niveau, avec le minimum horaire ; « conseillé » = dans la fourchette du poste
function optionsQualif(val, emploi) {
  const rep = repereDe(emploi), cur = positionDe(val);
  const libre = val && !cur ? `<option value="${esc(val)}" selected>${esc(val)}</option>` : '';
  const groupes = ['I', 'II', 'III', 'IV', 'V'].map(n => `<optgroup label="Niveau ${n} · ${NIVEAUX_HCR[n].cat}">${POSITIONS.filter(p => p.split('-')[0] === n).map(p =>
    `<option value="${libelleQualif(p)}" ${cur === p ? 'selected' : ''}>${libelleQualif(p)} · min. ${euroH(tauxMinimum(p))}${rep && dansFourchette(rep, p) ? ' ★' : ''}</option>`).join('')}</optgroup>`).join('');
  return `<option value="">— Choisir —</option>${libre}${groupes}`;
}
// Aide au classement : fourchette du poste, définition du niveau choisi, rappels
function aideQualif(emploi, val) {
  const rep = repereDe(emploi), p = positionDe(val), n = p?.split('-')[0];
  const fourchette = rep
    ? `<p><strong>${esc(rep.nom)}</strong> : la convention HCR prévoit de <strong>${libelleQualif(rep.min)}</strong> (${euroH(tauxMinimum(rep.min))}) à <strong>${libelleQualif(rep.max)}</strong> (${euroH(tauxMinimum(rep.max))}). Débutant dans le poste : bas de la fourchette ; expérimenté ou avec des responsabilités : plus haut. Les positions conseillées sont marquées ★.</p>
       ${!p ? `<button type="button" class="btn petit" data-qualif="${libelleQualif(rep.min)}">Mettre le minimum du poste (${libelleQualif(rep.min)})</button>` : ''}`
    : `<p>${emploi ? 'Ce poste n\'a pas de fourchette dans la convention' : 'Indique d\'abord l\'emploi'} : choisis le niveau d'après les missions réellement exercées (définitions ci-dessous).</p>`;
  const choix = p ? `<p class="${rep && !dansFourchette(rep, p) ? 'alerte' : ''}"><strong>${libelleQualif(p)} · ${NIVEAUX_HCR[n].cat}</strong> : ${NIVEAUX_HCR[n].def} Minimum : ${euroH(tauxMinimum(p))} brut.${rep && !dansFourchette(rep, p) ? ' Attention : en dehors de la fourchette prévue pour ce poste, vérifie que les missions réelles le justifient.' : ''}</p>` : '';
  return `${fourchette}${choix}
    <details><summary>Comment choisir ?</summary>
      <ul>${Object.entries(NIVEAUX_HCR).map(([k, x]) => `<li><strong>Niveau ${k} (${x.cat})</strong> : ${x.def}</li>`).join('')}</ul>
      <p>${ECHELONS}</p><p>${DIPLOMES}</p>
      <p>Le classement dépend des missions réellement exercées, pas de l'intitulé. Minima de la convention au ${MINIMA_DATE} ; le salaire ne peut jamais être inférieur au SMIC (${euroH(SMIC_HORAIRE)} depuis le ${SMIC_DATE}) : le niveau I de la grille étant plus bas, le minimum affiché est le SMIC.</p>
    </details>`;
}
// Cas de recours au CDD (art. L1242-2) : le motif doit ensuite être précisé
const MOTIFS_CDD = ['Remplacement d\'un salarié absent', 'Accroissement temporaire d\'activité', 'Emploi à caractère saisonnier', 'Emploi d\'extra (usage constant en restauration)'];
// Formulaire DPAE de l'Urssaf choisi par l'établissement
export const NET_ENTREPRISES_DPAE = 'https://www.due.urssaf.fr/declarant/index.jsf';

const dateFr = d => d ? new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR') : '';
const nomComplet = r => `${r.nom.toUpperCase()}${r.nom_usage ? ` (usage : ${r.nom_usage})` : ''} ${r.prenoms}`;

// Numéro de sécurité sociale : 13 chiffres + clé (97 − numéro modulo 97 ; Corse : 2A → 19, 2B → 18)
export function nirValide(nir) {
  if (!nir) return true;
  if (!/^[1-8][0-9]{4}([0-9]{2}|2A|2B)[0-9]{6}[0-9]{2}$/.test(nir)) return false;
  const corps = nir.slice(0, 13).replace('2A', '19').replace('2B', '18');
  return 97n - (BigInt(corps) % 97n) === BigInt(nir.slice(13));
}
const nettoyerNir = s => s.toUpperCase().replace(/[^0-9AB]/g, '');
const formaterNir = n => n ? `${n[0]} ${n.slice(1, 3)} ${n.slice(3, 5)} ${n.slice(5, 7)} ${n.slice(7, 10)} ${n.slice(10, 13)} ${n.slice(13)}` : '';

// Mentions spéciales imposées par D1221-23 (9° à 13°)
export function mentions(r) {
  const m = [];
  if (r.type_contrat === 'CDD' || r.type_contrat === 'CDD_usage') m.push('Contrat à durée déterminée');
  if (r.temps_partiel) m.push('Salarié à temps partiel');
  if (r.type_contrat === 'apprentissage') m.push('Apprenti');
  if (r.type_contrat === 'professionnalisation') m.push('Contrat de professionnalisation');
  return m;
}

// Mentions obligatoires du registre encore vides
export function manquantsRegistre(r) {
  const m = [];
  if (r.categorie === 'stagiaire') {
    if (!r.date_fin_prevue) m.push('date de fin du stage');
    if (!r.tuteur) m.push('tuteur');
    if (!r.lieu_presence) m.push('lieu de présence');
    return m;
  }
  for (const [k, l] of [['nationalite', 'nationalité'], ['date_naissance', 'date de naissance'], ['sexe', 'sexe'], ['emploi', 'emploi'], ['qualification', 'qualification']]) if (!r[k]) m.push(l);
  if (r.titre_type && !r.titre_numero) m.push('n° du titre de travail');
  return m;
}

// Informations de la DPAE encore vides (employeur + salarié + embauche + contrat)
export function manquantsDpae(r, emp) {
  const m = [];
  for (const [k, l] of [['raison_sociale', 'raison sociale'], ['siret', 'SIRET'], ['code_ape', 'code APE'], ['adresse', 'adresse de l\'établissement'], ['sante_travail', 'service de santé au travail']]) if (!emp?.[k]) m.push(l);
  for (const [k, l] of [['sexe', 'sexe'], ['date_naissance', 'date de naissance'], ['commune_naissance', 'lieu de naissance'], ['heure_embauche', 'heure d\'embauche']]) if (!r[k]) m.push(l);
  if ((r.type_contrat === 'CDD' || r.type_contrat === 'CDD_usage') && !r.date_fin_prevue) m.push('date de fin du CDD');
  return m;
}

// Fiche du registre pré-remplie depuis la fiche salarié du planning
function depuisEmploye(e) {
  return {
    employee_id: e.id, categorie: 'salarie', nom: e.last_name || '', prenoms: e.first_name || '', emploi: e.poste || '',
    type_contrat: DEPUIS_FICHE[e.contract] || 'CDI', temps_partiel: e.contract !== 'extra' && Number(e.weekly_hours) > 0 && Number(e.weekly_hours) < 35,
    date_entree: e.date_entree || today(), pays_naissance: 'France', nationalite: '', sexe: '',
  };
}

// ---------------------------------------------------------------- Fiche administrative (registre + DPAE)
// Ouvre la dernière embauche du salarié, ou en crée une pré-remplie. Renvoie la ligne enregistrée (ou null).
export async function ouvrirFicheAdmin(e, { nouveau = false } = {}) {
  let lignes = [];
  try { lignes = (await db.registre()).filter(r => r.employee_id === e.id); } catch (err) { toast(err.message); return null; }
  const r = lignes.sort((a, b) => (b.date_entree + b.created_at).localeCompare(a.date_entree + a.created_at))[0] || depuisEmploye(e);
  return ouvrirFicheRegistre(r, { titre: `Fiche administrative · ${e.first_name}`, nouveau });
}

export async function ouvrirFicheRegistre(r, { titre, nouveau = false } = {}) {
  const stage = r.categorie === 'stagiaire';
  const opt = (obj, val) => Object.entries(obj).map(([k, l]) => `<option value="${k}" ${val === k ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const { action, form } = await modal({
    titre: titre || (r.id ? `Registre · ${r.prenoms}` : (stage ? 'Nouveau stagiaire' : 'Nouvelle embauche')),
    sousTitre: nouveau ? 'Complète ces informations pour le registre du personnel et la déclaration d\'embauche (DPAE).' : '',
    large: true,
    corps: `
      <h4 class="sous-titre">Identité</h4>
      <div class="row"><label>Nom de naissance *<input name="nom" required maxlength="80" value="${esc(r.nom)}"></label>
        <label>Nom d'usage<input name="nom_usage" maxlength="80" value="${esc(r.nom_usage)}"></label></div>
      <div class="row"><label>Prénoms *<input name="prenoms" required maxlength="120" value="${esc(r.prenoms)}" placeholder="dans l'ordre de l'état civil"></label>
        <label>Sexe<select name="sexe"><option value="">—</option><option value="F" ${r.sexe === 'F' ? 'selected' : ''}>Femme</option><option value="M" ${r.sexe === 'M' ? 'selected' : ''}>Homme</option></select></label></div>
      ${stage ? '' : `
      <div class="row"><label>Date de naissance<input type="date" name="date_naissance" value="${esc(r.date_naissance || '')}"></label>
        <label>Nationalité<input name="nationalite" list="dl-nat" maxlength="60" value="${esc(r.nationalite)}"></label></div>
      <datalist id="dl-nat">${NATIONALITES.map(n => `<option value="${n}">`).join('')}</datalist>
      <div class="row"><label>Commune de naissance<input name="commune_naissance" maxlength="80" value="${esc(r.commune_naissance)}"></label>
        <label>Département<input name="dep_naissance" maxlength="3" value="${esc(r.dep_naissance)}" placeholder="69, 2A, 99 si étranger"></label>
        <label>Pays<input name="pays_naissance" maxlength="60" value="${esc(r.pays_naissance || 'France')}"></label></div>
      <label>Adresse du salarié (pour le contrat et les courriers)<input name="adresse" maxlength="200" autocomplete="off" value="${esc(r.adresse)}" placeholder="n°, rue, code postal, ville"></label>
      <label>N° de sécurité sociale (si déjà immatriculé)<input name="nir" inputmode="text" autocomplete="off" maxlength="21" value="${esc(formaterNir(r.nir))}" placeholder="1 85 05 69 123 456 78"></label>
      <p class="muted small" id="nir-info"></p>
      <label class="check"><input type="checkbox" name="etranger" ${r.titre_type ? 'checked' : ''}> Ressortissant hors Union européenne, EEE et Suisse (titre de travail obligatoire)</label>
      <div class="row" id="bloc-titre" hidden>
        <label>Type de titre<input name="titre_type" maxlength="80" value="${esc(r.titre_type)}" placeholder="ex. Carte de séjour salarié"></label>
        <label>N° du titre<input name="titre_numero" maxlength="40" value="${esc(r.titre_numero)}"></label>
        <label>Valable jusqu'au<input type="date" name="titre_expiration" value="${esc(r.titre_expiration || '')}"></label>
      </div>
      <p class="muted small" id="info-titre" hidden>Vérifie l'authenticité du titre auprès de la préfecture au moins 2 jours ouvrables avant l'embauche, et garde une copie.</p>`}

      <h4 class="sous-titre">${stage ? 'Stage' : 'Emploi et contrat'}</h4>
      ${stage ? `
      <div class="row"><label>Début du stage *<input type="date" name="date_entree" required value="${esc(r.date_entree || today())}"></label>
        <label>Fin du stage<input type="date" name="date_fin_prevue" value="${esc(r.date_fin_prevue || '')}"></label></div>
      <div class="row"><label>Tuteur<input name="tuteur" maxlength="120" value="${esc(r.tuteur)}"></label>
        <label>Lieu de présence<input name="lieu_presence" maxlength="120" value="${esc(r.lieu_presence)}"></label></div>` : `
      <div class="row"><label>Emploi<input name="emploi" list="dl-emplois" maxlength="80" value="${esc(r.emploi)}" placeholder="ex. Serveur"></label>
        <label>Qualification (grille HCR)<select name="qualification">${optionsQualif(r.qualification, r.emploi)}</select></label></div>
      <div class="aide-hcr" id="aide-hcr"></div>
      <datalist id="dl-emplois">${EMPLOIS_REPERES.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <div class="row"><label>Contrat<select name="type_contrat">${opt(Object.fromEntries(Object.entries(CONTRATS_REG).filter(([k]) => k !== 'stage')), r.type_contrat)}</select></label>
        <label class="check"><input type="checkbox" name="temps_partiel" ${r.temps_partiel ? 'checked' : ''}> Temps partiel</label></div>
      <div class="row"><label>Date d'entrée *<input type="date" name="date_entree" required value="${esc(r.date_entree || today())}"></label>
        <label>Heure d'embauche<input type="time" name="heure_embauche" value="${esc((r.heure_embauche || '').slice(0, 5))}"></label>
        <label id="lbl-fin">Fin du contrat<input type="date" name="date_fin_prevue" value="${esc(r.date_fin_prevue || '')}"></label></div>
      <div id="bloc-cdd">
        <label>Motif précis du CDD (obligatoire)<textarea name="motif_cdd" rows="2" maxlength="300" placeholder="ex. Accroissement temporaire d'activité lié à la saison des terrasses">${esc(r.motif_cdd)}</textarea></label>
        <div class="puces" id="puces-motif">${MOTIFS_CDD.map(m => `<button type="button" class="btn petit" data-motif="${esc(m)}">${esc(m)}</button>`).join('')}</div>
        <label id="lbl-remplace">Personne remplacée : nom et qualification<input name="remplace" maxlength="160" value="${esc(r.remplace)}" placeholder="ex. Julie MARTIN, serveuse niveau I échelon 3"></label>
      </div>
      <label id="lbl-repartition">Répartition des heures (temps partiel, obligatoire au contrat)<textarea name="repartition_horaires" rows="2" maxlength="500" placeholder="ex. mardi, jeudi et samedi de 18 h à 23 h">${esc(r.repartition_horaires)}</textarea></label>
      <label>Autorisation d'embauche (si requise)<input type="date" name="autorisation_date" value="${esc(r.autorisation_date || '')}"></label>

      <h4 class="sous-titre">Période d'essai</h4>${aVerifier('essai')}
      <p class="muted small" id="essai-regle"></p>
      <div class="row"><label>Durée prévue au contrat<input name="periode_essai" maxlength="60" value="${esc(r.periode_essai)}" placeholder="ex. 2 mois"></label>
        <label>Fin de l'essai<input type="date" name="essai_fin" value="${esc(r.essai_fin || '')}"></label>
        <button type="button" class="btn petit" id="btn-essai">Calculer la fin</button></div>
      <label class="check" id="lbl-renouv"><input type="checkbox" name="essai_renouvelable" ${r.essai_renouvelable ? 'checked' : ''}> Renouvellement prévu au contrat (CDI : une fois, avec l'accord écrit du salarié)</label>
      <div class="row"><label id="lbl-renouv-date">Renouvelée jusqu'au<input type="date" name="essai_renouvele_jusqu" value="${esc(r.essai_renouvele_jusqu || '')}"></label>
        <label>Issue<select name="essai_issue"><option value="">En cours</option><option value="concluante" ${r.essai_issue === 'concluante' ? 'selected' : ''}>Concluante</option><option value="rompue" ${r.essai_issue === 'rompue' ? 'selected' : ''}>Rompue</option></select></label>
        <label>Le<input type="date" name="essai_issue_date" value="${esc(r.essai_issue_date || '')}"></label></div>
      <p class="small" id="essai-info"></p>
      <p class="muted small">Une absence pendant l'essai (maladie, congés…) le prolonge d'autant : reporte alors la date de fin. Tu reçois une alerte 1 semaine avant la fin.</p>`}
      <label>Date de sortie${stage ? '' : ' de l\'établissement'}<input type="date" name="date_sortie" value="${esc(r.date_sortie || '')}"></label>

      ${stage ? '' : `
      <h4 class="sous-titre">Déclaration préalable à l'embauche (DPAE)</h4>
      <div class="row"><label>Envoyée le<input type="date" name="dpae_date" value="${esc(r.dpae_date || '')}"></label>
        <label>N° d'accusé de réception<input name="dpae_reference" maxlength="60" value="${esc(r.dpae_reference)}"></label></div>
      ${r.dpae_fichier ? '<button type="button" class="btn" id="btn-accuse">📄 Télécharger l\'accusé de réception</button>' : ''}
      ${CHAMP_FICHIER.replace('Accusé de réception', r.dpae_fichier ? 'Remplacer l\'accusé de réception' : 'Accusé de réception')}`}
      <p class="muted small">Les mentions du registre ne s'effacent jamais : toute modification est conservée dans l'historique, comme l'exige le Code du travail. Ces informations sont visibles des seuls administrateurs.</p>`,
    actions: [
      { spacer: true }, { label: 'Annuler', value: 'cancel', submit: false },
      { label: 'Enregistrer', value: 'ok', cls: stage ? 'primary' : '' },
      ...(stage ? [] : [{ label: '📄 Contrats et courriers', value: 'contrats' }, { label: 'Enregistrer et préparer la DPAE', value: 'dpae', cls: 'primary' }]),
    ],
    onOpen: f => {
      if (stage) return;
      $('#btn-accuse', f)?.addEventListener('click', () => telechargerAccuse(r));
      // Aide au classement HCR, mise à jour quand l'emploi ou la qualification change
      const aide = $('#aide-hcr', f);
      const majAide = () => {
        aide.innerHTML = aideQualif(f.emploi.value, f.qualification.value);
        $('[data-qualif]', aide)?.addEventListener('click', ev => { f.qualification.value = ev.target.dataset.qualif; majAide(); });
      };
      f.emploi.addEventListener('change', () => { const v = f.qualification.value; f.qualification.innerHTML = optionsQualif(v, f.emploi.value); majAide(); });
      f.qualification.addEventListener('change', majAide);
      majAide();
      const majTitre = () => { const on = f.etranger.checked; $('#bloc-titre', f).hidden = !on; $('#info-titre', f).hidden = !on; };
      f.etranger.addEventListener('change', majTitre); majTitre();
      const majFin = () => {
        const t = f.type_contrat.value;
        $('#lbl-fin', f).hidden = !['CDD', 'CDD_usage', 'apprentissage', 'professionnalisation'].includes(t);
        $('#bloc-cdd', f).hidden = !['CDD', 'CDD_usage'].includes(t);
        $('#lbl-remplace', f).hidden = !/remplacement/i.test(f.motif_cdd.value);
        $('#lbl-repartition', f).hidden = !f.temps_partiel.checked;
        $('#lbl-renouv', f).hidden = t !== 'CDI';
        $('#lbl-renouv-date', f).hidden = t !== 'CDI';
        majEssai();
      };
      // Période d'essai : règle applicable, calcul de la fin, contrôles
      const lire = () => ({ date_entree: f.date_entree.value, type_contrat: f.type_contrat.value, qualification: f.qualification.value, date_fin_prevue: f.date_fin_prevue.value || null });
      const majEssai = () => {
        const x = lire(), legal = essaiLegal(x), d = lireDuree(f.periode_essai.value), msg = [];
        $('#essai-regle', f).textContent = legal ? `Maximum légal · ${legal.texte}` : '';
        if (legal?.fin && d && x.date_entree && finDuree(x.date_entree, d) > legal.fin) msg.push(`Durée trop longue : au plus ${texteDuree(legal.max)} (fin au plus tard le ${dateLongue(legal.fin)}).`);
        if (legal?.fin && f.essai_fin.value && f.essai_fin.value > legal.fin && !d) msg.push(`Fin de l'essai après le maximum légal (${dateLongue(legal.fin)}), sauf absences à rattraper.`);
        if (f.essai_renouvelable.checked && x.type_contrat === 'CDI' && legal?.interdit) msg.push(legal.interdit);
        if (f.essai_renouvelable.checked && x.type_contrat === 'CDI' && legal?.attention) msg.push(legal.attention);
        const info = $('#essai-info', f);
        info.textContent = msg.join(' ');
        info.className = `small ${msg.length ? 'erreur' : 'muted'}`;
        info.hidden = !msg.length;
      };
      $('#btn-essai', f).addEventListener('click', () => {
        const x = lire(), legal = essaiLegal(x);
        if (!x.date_entree) return toast('Indique d\'abord la date d\'entrée.');
        let d = lireDuree(f.periode_essai.value);
        if (!d && legal?.max) { d = legal.max; f.periode_essai.value = texteDuree(d); }
        if (!d) return toast(legal?.texte || 'Indique la durée de l\'essai (ex. 2 mois).');
        f.essai_fin.value = finDuree(x.date_entree, d);
        majEssai();
      });
      $$('[data-motif]', f).forEach(b => b.addEventListener('click', () => { f.motif_cdd.value = `${b.dataset.motif} : `; f.motif_cdd.focus(); majFin(); }));
      ['type_contrat', 'date_entree', 'date_fin_prevue', 'qualification', 'periode_essai', 'essai_fin', 'motif_cdd', 'temps_partiel', 'essai_renouvelable'].forEach(n => f[n].addEventListener('change', majFin));
      f.motif_cdd.addEventListener('input', majFin);
      f.valider = () => {
        if (f.essai_fin.value && f.essai_fin.value < f.date_entree.value) return 'La fin de l\'essai est avant la date d\'entrée.';
        if (f.essai_renouvele_jusqu.value && (!f.essai_fin.value || f.essai_renouvele_jusqu.value <= f.essai_fin.value)) return 'Le renouvellement doit finir après la fin de l\'essai initial.';
        return '';
      };
      majFin();
      const majNir = () => {
        const n = nettoyerNir(f.nir.value);
        const info = $('#nir-info', f);
        info.textContent = !n ? '' : nirValide(n) ? '✓ Numéro valide' : 'Numéro incomplet ou clé incorrecte : vérifie-le sur la carte Vitale.';
        info.className = `small ${n && !nirValide(n) ? 'erreur' : 'muted'}`;
      };
      f.nir.addEventListener('input', majNir); majNir();
    },
  });
  if (!['ok', 'dpae', 'contrats'].includes(action)) return null;
  if (action === 'dpae') ouvrirNetEntreprises();
  const f = form, val = n => (f[n]?.value ?? '').trim();
  const nir = stage ? '' : nettoyerNir(val('nir'));
  if (!nirValide(nir)) { toast('Numéro de sécurité sociale incorrect : fiche non enregistrée.'); return ouvrirFicheRegistre({ ...r, ...lireForm() }, { titre, nouveau }); }
  function lireForm() {
    const x = {
      nom: val('nom'), nom_usage: val('nom_usage'), prenoms: val('prenoms'), sexe: val('sexe'),
      date_entree: val('date_entree'), date_fin_prevue: val('date_fin_prevue') || null, date_sortie: val('date_sortie') || null,
    };
    if (stage) return { ...x, tuteur: val('tuteur'), lieu_presence: val('lieu_presence') };
    const etranger = f.etranger.checked;
    return {
      ...x, date_naissance: val('date_naissance') || null, nationalite: val('nationalite'), commune_naissance: val('commune_naissance'),
      dep_naissance: val('dep_naissance').toUpperCase(), pays_naissance: val('pays_naissance') || 'France', nir: nettoyerNir(val('nir')),
      titre_type: etranger ? val('titre_type') : '', titre_numero: etranger ? val('titre_numero') : '', titre_expiration: etranger ? (val('titre_expiration') || null) : null,
      emploi: val('emploi'), qualification: val('qualification'), type_contrat: val('type_contrat'), temps_partiel: f.temps_partiel.checked,
      heure_embauche: val('heure_embauche') || null, periode_essai: val('periode_essai'), autorisation_date: val('autorisation_date') || null,
      adresse: val('adresse'), motif_cdd: ['CDD', 'CDD_usage'].includes(val('type_contrat')) ? val('motif_cdd') : '',
      remplace: /remplacement/i.test(val('motif_cdd')) ? val('remplace') : '', repartition_horaires: f.temps_partiel.checked ? val('repartition_horaires') : '',
      essai_fin: val('essai_fin') || null, essai_renouvelable: val('type_contrat') === 'CDI' && f.essai_renouvelable.checked,
      essai_renouvele_jusqu: val('type_contrat') === 'CDI' ? (val('essai_renouvele_jusqu') || null) : null,
      essai_issue: val('essai_issue'), essai_issue_date: val('essai_issue') ? (val('essai_issue_date') || today()) : null,
      dpae_date: val('dpae_date') || null, dpae_reference: val('dpae_reference'),
    };
  }
  let saved;
  try { saved = await db.saveRegistre({ ...r, ...lireForm() }); }
  catch (err) { toast(err.message); return null; }
  try { saved = await joindreAccuse(saved, f); }
  catch (err) { toast(`Fiche enregistrée, mais l'accusé n'a pas pu être envoyé : ${err.message}`); return saved; }
  toast('Fiche du registre enregistrée.');
  if (action === 'dpae') return (await assistantDpae(saved, { dejaOuvert: true })) || saved;
  if (action === 'contrats') return (await ouvrirContrats(saved)) || saved;
  return saved;
}

// Télécharge l'accusé de réception de la DPAE enregistré dans la base
export async function telechargerAccuse(r) {
  if (!r?.dpae_fichier) return toast('Aucun accusé de réception enregistré.');
  // Onglet ouvert tout de suite (pendant le clic) pour ne pas être bloqué, puis dirigé vers le lien sécurisé
  const onglet = window.open('', '_blank');
  try {
    const ext = r.dpae_fichier.split('.').pop();
    const nom = `DPAE-${r.nom}-${r.prenoms}-${r.date_entree}.${ext}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9.-]+/g, '_');
    const lien = await db.lienAccuseDpae(r.dpae_fichier, nom);
    if (onglet) onglet.location.href = lien; else location.assign(lien);
  } catch (err) { onglet?.close(); toast(err.message); }
}
const CHAMP_FICHIER = '<label>Accusé de réception (PDF ou photo, 5 Mo max.)<input type="file" name="dpae_doc" accept="application/pdf,image/*"></label>';
async function joindreAccuse(r, f) {
  const fichier = f.dpae_doc?.files?.[0];
  if (!fichier || !r.id) return r;
  const chemin = await db.envoyerAccuseDpae(r.id, fichier);
  return db.saveRegistre({ ...r, dpae_fichier: chemin });
}

// ---------------------------------------------------------------- Assistant DPAE
// Il n'existe pas de lien officiel qui pré-remplit la DPAE : on prépare chaque information avec un bouton « copier »,
// on ouvre le formulaire DPAE de l'Urssaf, puis on note la date et le n° d'accusé de réception.
// Ouvre le formulaire officiel dans un nouvel onglet (à appeler pendant le clic de l'utilisateur)
export function ouvrirNetEntreprises() { window.open(NET_ENTREPRISES_DPAE, '_blank', 'noopener'); }

export async function assistantDpae(r, { dejaOuvert = false } = {}) {
  let emp = {};
  try { emp = await db.employeur(); } catch { /* employeur pas encore renseigné */ }
  const lignes = [
    ['Employeur', [
      ['Raison sociale', emp.raison_sociale], ['SIRET', emp.siret], ['Code APE', emp.code_ape], ['Adresse', emp.adresse], ['Service de santé au travail', emp.sante_travail]]],
    ['Salarié', [
      ['Nom de naissance', r.nom?.toUpperCase()], ['Nom d\'usage', r.nom_usage, 'S\'il est différent', true], ['Prénoms', r.prenoms], ['Sexe', { F: 'Féminin', M: 'Masculin' }[r.sexe]],
      ['Date de naissance', dateFr(r.date_naissance)], ['Commune de naissance', r.commune_naissance], ['Département de naissance', r.dep_naissance, '99 si né à l\'étranger', true], ['Pays de naissance', r.pays_naissance],
      ['N° de sécurité sociale', r.nir, 'Laisse vide s\'il n\'est pas encore immatriculé', true]]],
    ['Embauche et contrat', [
      ['Date d\'embauche', dateFr(r.date_entree)], ['Heure d\'embauche', (r.heure_embauche || '').slice(0, 5)],
      ['Nature du contrat', CONTRATS_REG[r.type_contrat]], ...(r.date_fin_prevue ? [['Fin du contrat', dateFr(r.date_fin_prevue)]] : []),
      ['Période d\'essai', r.periode_essai, 'Seulement pour un CDI ou un CDD de plus de 6 mois', true]]],
  ];
  const manque = manquantsDpae(r, emp);
  const { action, form } = await modal({
    titre: `DPAE · ${r.prenoms} ${r.nom.toUpperCase()}`,
    sousTitre: 'À faire au plus tôt 8 jours avant l\'embauche, et toujours avant la prise de poste.',
    large: true,
    corps: `${aVerifier('dpae')}
      ${manque.length ? `<div class="alerte">À compléter avant de déclarer : ${esc(manque.join(', '))}.${manque.some(m => ['raison sociale', 'SIRET', 'code APE', 'adresse de l\'établissement', 'service de santé au travail'].includes(m)) ? ' Les infos employeur se remplissent une fois pour toutes dans l\'onglet Registre (bouton « Employeur »).' : ''}</div>` : ''}
      ${dejaOuvert ? '<p class="ok-msg small">↗ Le formulaire DPAE de l\'Urssaf s\'est ouvert dans un nouvel onglet : connecte-toi, puis reviens ici pour copier les informations.</p>' : ''}
      <ol class="etapes">
        <li>Ouvre le formulaire de déclaration de l'Urssaf et connecte-toi.</li>
        <li>Recopie chaque information avec son bouton « Copier ».</li>
        <li>Envoie la déclaration, puis note ci-dessous la date et le n° d'accusé de réception.</li>
        <li>Remets une copie de l'accusé de réception au salarié (ou indique l'Urssaf destinataire dans son contrat écrit).</li>
      </ol>
      <a class="btn primary" href="${NET_ENTREPRISES_DPAE}" target="_blank" rel="noopener">Ouvrir le formulaire DPAE de l'Urssaf ↗</a>
      ${lignes.map(([g, champs]) => `<h4 class="sous-titre">${g}</h4><div class="copie-liste">${champs.map(([l, v, aide, facultatif]) => `
        <div class="copie-ligne"><span class="muted small">${esc(l)}${aide ? ` <em>· ${esc(aide)}</em>` : ''}</span>
          <strong class="${v ? '' : facultatif ? 'muted' : 'vide-champ'}">${v ? esc(v) : facultatif ? '—' : 'à compléter'}</strong>
          ${v ? `<button type="button" class="btn petit" data-copie="${esc(v)}">Copier</button>` : '<span></span>'}</div>`).join('')}</div>`).join('')}
      <h4 class="sous-titre">Après l'envoi</h4>
      <div class="row"><label>Envoyée le<input type="date" name="dpae_date" value="${esc(r.dpae_date || today())}"></label>
        <label>N° d'accusé de réception<input name="dpae_reference" maxlength="60" value="${esc(r.dpae_reference)}"></label></div>
      ${CHAMP_FICHIER}
      <p class="muted small">Enregistre l'accusé de réception (PDF) reçu de l'Urssaf : il reste dans l'appli, prêt à être téléchargé en cas de contrôle.</p>
      <p class="muted small">Un extra embauché plusieurs fois doit être déclaré à chaque embauche. Une DPAE oubliée expose à une pénalité et peut être qualifiée de travail dissimulé.</p>`,
    actions: [{ spacer: true }, { label: 'Plus tard', value: 'cancel', submit: false }, { label: 'DPAE envoyée', value: 'ok', cls: 'primary' }],
    onOpen: f => $$('[data-copie]', f).forEach(b => b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.dataset.copie); b.textContent = 'Copié ✓'; setTimeout(() => { b.textContent = 'Copier'; }, 1500); }
      catch { toast('Copie impossible : recopie l\'information à la main.'); }
    })),
  });
  if (action !== 'ok') return null;
  try {
    let saved = await db.saveRegistre({ ...r, dpae_date: form.dpae_date.value || today(), dpae_reference: form.dpae_reference.value.trim() });
    saved = await joindreAccuse(saved, form);
    toast(saved.dpae_fichier ? 'DPAE et accusé de réception enregistrés.' : 'DPAE notée dans le registre.');
    return saved;
  } catch (err) { toast(err.message); return null; }
}

// ---------------------------------------------------------------- Infos employeur
export async function ouvrirEmployeur() {
  let e = {};
  try { e = await db.employeur(); } catch (err) { return toast(err.message); }
  const { action, form } = await modal({
    titre: 'Employeur',
    sousTitre: 'Ces informations figurent sur le registre imprimé, la DPAE, les contrats de travail et les courriers.',
    corps: `
      <label>Raison sociale<input name="raison_sociale" maxlength="120" value="${esc(e.raison_sociale || '')}" placeholder="ex. SAS Le Bistrot"></label>
      <div class="row"><label>SIRET de l'établissement<input name="siret" inputmode="numeric" maxlength="17" value="${esc(e.siret || '')}" placeholder="14 chiffres"></label>
        <label>Code APE<input name="code_ape" maxlength="6" value="${esc(e.code_ape || '')}" placeholder="ex. 5610A"></label></div>
      <label>Adresse de l'établissement<input name="adresse" maxlength="200" value="${esc(e.adresse || '')}" placeholder="10 rue de Sèze, 69006 Lyon"></label>
      <label>Service de santé au travail<input name="sante_travail" maxlength="160" value="${esc(e.sante_travail || '')}" placeholder="nom du service auquel tu adhères"></label>
      <h4 class="sous-titre">Pour les contrats et courriers</h4>
      <div class="row"><label>Signataire<input name="representant" maxlength="120" value="${esc(e.representant || '')}" placeholder="Prénom NOM"></label>
        <label>Qualité<input name="representant_qualite" maxlength="60" value="${esc(e.representant_qualite || '')}" placeholder="ex. Président, Gérant"></label></div>
      <div class="row"><label>Ville (« Fait à … »)<input name="ville" maxlength="80" value="${esc(e.ville || '')}" placeholder="Lyon"></label>
        <label>Urssaf destinataire de la DPAE<input name="urssaf" maxlength="120" value="${esc(e.urssaf || '')}" placeholder="ex. Urssaf Rhône-Alpes"></label></div>
      <label>Caisse de retraite complémentaire (nom et adresse)<input name="retraite_complementaire" maxlength="200" value="${esc(e.retraite_complementaire || '')}"></label>
      <label>Prévoyance (nom et adresse de l'organisme)<input name="prevoyance" maxlength="200" value="${esc(e.prevoyance || '')}"></label>
      <label>Mutuelle obligatoire (organisme)<input name="mutuelle" maxlength="200" value="${esc(e.mutuelle || '')}"></label>
      <p class="muted small">Ces organismes figurent sur tes bulletins de paie ou ton contrat d'adhésion ; ton expert-comptable les connaît.</p>`,
    actions: [{ spacer: true }, { label: 'Annuler', value: 'cancel', submit: false }, { label: 'Enregistrer', value: 'ok', cls: 'primary' }],
  });
  if (action !== 'ok') return false;
  const siret = form.siret.value.replace(/\s/g, '');
  if (siret && !/^[0-9]{14}$/.test(siret)) { toast('Le SIRET doit faire 14 chiffres.'); return false; }
  try {
    await db.saveEmployeur({ ...e, raison_sociale: form.raison_sociale.value.trim(), siret, code_ape: form.code_ape.value.trim().toUpperCase(), adresse: form.adresse.value.trim(), sante_travail: form.sante_travail.value.trim(),
      ...Object.fromEntries(['representant', 'representant_qualite', 'ville', 'urssaf', 'retraite_complementaire', 'prevoyance', 'mutuelle'].map(k => [k, form[k].value.trim()])) });
    toast('Infos employeur enregistrées.');
    return true;
  } catch (err) { toast(err.message); return false; }
}

// ---------------------------------------------------------------- Onglet Registre
export async function vueRegistre(v, employes) {
  const [lignes, emp] = await Promise.all([db.registre(), db.employeur().catch(() => ({}))]);
  const salaries = lignes.filter(r => r.categorie !== 'stagiaire'), stagiaires = lignes.filter(r => r.categorie === 'stagiaire');
  const auj = today(), dans60 = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);
  const alertes = [];
  if (!emp.raison_sociale || !emp.siret) alertes.push('Renseigne les infos employeur (raison sociale, SIRET…) avec le bouton « Employeur ».');
  for (const e of employes.filter(x => x.active && !lignes.some(r => r.employee_id === x.id))) alertes.push(`<strong>${esc(e.first_name)} ${esc(e.last_name || '')}</strong> n'est pas inscrit(e) au registre. <button class="btn petit" data-inscrire="${e.id}">Inscrire</button>`);
  for (const r of lignes) {
    const m = manquantsRegistre(r);
    if (m.length) alertes.push(`${esc(r.prenoms)} ${esc(r.nom.toUpperCase())} : il manque ${esc(m.join(', '))}.`);
    if (r.categorie !== 'stagiaire' && !r.dpae_date && !r.date_sortie) alertes.push(`${esc(r.prenoms)} ${esc(r.nom.toUpperCase())} : DPAE non notée. <button class="btn petit" data-dpae="${r.id}">Préparer la DPAE</button>`);
    if (r.categorie !== 'stagiaire' && r.dpae_date && !r.dpae_fichier && !r.date_sortie) alertes.push(`${esc(r.prenoms)} ${esc(r.nom.toUpperCase())} : DPAE faite, accusé de réception non joint. <button class="btn petit" data-joindre="${r.id}">Joindre</button>`);
    if (r.titre_expiration && !r.date_sortie && r.titre_expiration <= dans60) alertes.push(`${esc(r.prenoms)} ${esc(r.nom.toUpperCase())} : titre de travail ${r.titre_expiration < auj ? '<strong>expiré</strong>' : 'qui expire'} le ${dateFr(r.titre_expiration)}.`);
    const re = rappelEssai(r, auj);
    if (re) alertes.push(`${esc(r.prenoms)} ${esc(r.nom.toUpperCase())} : <strong>période d'essai jusqu'au ${dateFr(re.fin)}</strong>${re.renouv ? ' · renouvellement à faire signer avant cette date, ou' : ' ·'} ${re.limite >= auj ? `lettre de fin à remettre au plus tard le ${dateFr(re.limite)}` : 'pour y mettre fin, lettre à remettre au plus vite (le délai de prévenance dépassera la fin de l\'essai : le reste sera payé)'}. <button class="btn petit" data-contrats="${r.id}">📄 Courriers</button>`);
    if (r.categorie !== 'stagiaire' && !r.date_sortie && !r.essai_issue && r.periode_essai && !r.essai_fin) alertes.push(`${esc(r.prenoms)} ${esc(r.nom.toUpperCase())} : date de fin de la période d'essai à renseigner (pour l'alerte).`);
    const e = r.employee_id && employes.find(x => x.id === r.employee_id);
    if (e && !e.active && !r.date_sortie) alertes.push(`${esc(r.prenoms)} ${esc(r.nom.toUpperCase())} est inactif : indique sa date de sortie.`);
  }
  const ligneSal = (r, i) => `<tr data-ligne="${r.id}" class="${r.date_sortie && r.date_sortie < auj ? 'sorti' : ''}">
      <td>${i + 1}</td><td><strong>${esc(nomComplet(r))}</strong></td><td>${esc(r.nationalite)}</td><td>${dateFr(r.date_naissance)}</td><td>${esc(r.sexe)}</td>
      <td>${esc(r.emploi)}<br><span class="muted small">${esc(r.qualification)}</span></td><td>${dateFr(r.date_entree)}</td><td>${dateFr(r.date_sortie)}</td>
      <td class="small">${mentions(r).map(esc).join('<br>')}</td>
      <td class="small">${r.titre_type ? `${esc(r.titre_type)}<br>n° ${esc(r.titre_numero)}` : ''}</td>
      <td class="small">${r.dpae_date ? `✓ ${dateFr(r.dpae_date)}${r.dpae_fichier ? `<br><button class="btn petit" data-accuse="${r.id}">📄 Accusé</button>` : ''}` : '<span class="erreur">à faire</span>'}</td>
      <td><button class="btn petit" data-contrats="${r.id}" title="Contrat de travail, avenant, lettres de période d'essai">📄 Contrats</button></td></tr>`;
  v.innerHTML = `
    <div class="vue-head"><h2>Registre du personnel</h2>
      <div class="boutons"><button class="btn" id="btn-employeur">🏢 Employeur</button><button class="btn" id="btn-stagiaire">+ Stagiaire</button>
        <button class="btn" id="btn-csv">⬇️ CSV</button><button class="btn primary" id="btn-imprimer">🖨️ Imprimer / PDF</button></div></div>
    ${alertes.length ? `<div class="card controles-reg"><h3>À compléter (${alertes.length})</h3><ul>${alertes.map(a => `<li>${a}</li>`).join('')}</ul></div>` : '<p class="ok-msg">✓ Registre complet.</p>'}
    <div class="grid-wrap"><table class="grid recap registre-table">
      <thead><tr><th>N°</th><th>Nom et prénoms</th><th>Nationalité</th><th>Naissance</th><th>Sexe</th><th>Emploi / qualification</th><th>Entrée</th><th>Sortie</th><th>Mentions</th><th>Titre de travail</th><th>DPAE</th><th>Contrats</th></tr></thead>
      <tbody>${salaries.map(ligneSal).join('') || '<tr><td colspan="12" class="vide">Aucune inscription.</td></tr>'}</tbody></table></div>
    ${stagiaires.length ? `<h3>Stagiaires</h3><div class="grid-wrap"><table class="grid recap registre-table"><thead><tr><th>N°</th><th>Nom et prénoms</th><th>Début</th><th>Fin</th><th>Tuteur</th><th>Lieu de présence</th></tr></thead>
      <tbody>${stagiaires.map((r, i) => `<tr data-ligne="${r.id}"><td>${i + 1}</td><td><strong>${esc(nomComplet(r))}</strong></td><td>${dateFr(r.date_entree)}</td><td>${dateFr(r.date_fin_prevue)}</td><td>${esc(r.tuteur)}</td><td>${esc(r.lieu_presence)}</td></tr>`).join('')}</tbody></table></div>` : ''}
    <p class="muted small">Inscriptions par ordre d'embauche, jamais effacées. Les mentions sont conservées 5 ans après le départ (art. R1221-26). Le registre doit pouvoir être présenté à l'inspection du travail et aux représentants du personnel. Touche une ligne pour la compléter ou la corriger : l'ancienne version reste dans l'historique imprimé en annexe. Le n° de sécurité sociale n'apparaît jamais sur l'impression.</p>`;

  const recharger = () => vueRegistre(v, employes);
  $$('[data-accuse]', v).forEach(b => b.addEventListener('click', ev => { ev.stopPropagation(); telechargerAccuse(lignes.find(r => r.id === b.dataset.accuse)); }));
  $$('[data-contrats]', v).forEach(b => b.addEventListener('click', async ev => { ev.stopPropagation(); await ouvrirContrats(lignes.find(r => r.id === b.dataset.contrats), employes); recharger(); }));
  $$('[data-joindre]', v).forEach(b => b.addEventListener('click', async () => { if (await assistantDpae(lignes.find(r => r.id === b.dataset.joindre))) recharger(); }));
  $$('[data-ligne]', v).forEach(tr => tr.addEventListener('click', async () => { if (await ouvrirFicheRegistre(lignes.find(r => r.id === tr.dataset.ligne))) recharger(); }));
  $$('[data-inscrire]', v).forEach(b => b.addEventListener('click', async () => { if (await ouvrirFicheAdmin(employes.find(e => e.id === b.dataset.inscrire), { nouveau: true })) recharger(); }));
  $$('[data-dpae]', v).forEach(b => b.addEventListener('click', async () => { ouvrirNetEntreprises(); if (await assistantDpae(lignes.find(r => r.id === b.dataset.dpae), { dejaOuvert: true })) recharger(); }));
  $('#btn-employeur', v).addEventListener('click', async () => { if (await ouvrirEmployeur()) recharger(); });
  $('#btn-stagiaire', v).addEventListener('click', async () => { if (await ouvrirFicheRegistre({ categorie: 'stagiaire', type_contrat: 'stage', nom: '', prenoms: '', date_entree: today() })) recharger(); });
  $('#btn-csv', v).addEventListener('click', () => exporterCsv(lignes));
  $('#btn-imprimer', v).addEventListener('click', () => imprimerRegistre(lignes, emp));
}

function exporterCsv(lignes) {
  const cols = [['N°', (r, i) => i + 1], ['Catégorie', r => r.categorie === 'stagiaire' ? 'Stagiaire' : 'Salarié'], ['Nom', r => r.nom], ['Nom d\'usage', r => r.nom_usage], ['Prénoms', r => r.prenoms],
    ['Nationalité', r => r.nationalite], ['Date de naissance', r => dateFr(r.date_naissance)], ['Sexe', r => r.sexe], ['Emploi', r => r.emploi], ['Qualification', r => r.qualification],
    ['Contrat', r => CONTRATS_REG[r.type_contrat]], ['Mentions', r => mentions(r).join(' / ')], ['Entrée', r => dateFr(r.date_entree)], ['Fin prévue', r => dateFr(r.date_fin_prevue)], ['Sortie', r => dateFr(r.date_sortie)],
    ['Titre de travail', r => r.titre_type], ['N° du titre', r => r.titre_numero], ['Autorisation', r => dateFr(r.autorisation_date)], ['Tuteur', r => r.tuteur], ['Lieu de présence', r => r.lieu_presence],
    ['DPAE envoyée le', r => dateFr(r.dpae_date)], ['N° accusé DPAE', r => r.dpae_reference], ['Accusé DPAE joint', r => r.dpae_fichier ? 'oui' : 'non']];
  const q = x => `"${String(x ?? '').replace(/"/g, '""')}"`;
  const parCat = c => lignes.filter(r => (r.categorie === 'stagiaire') === c);
  const rows = [...parCat(false), ...parCat(true)].map(r => cols.map(([, f]) => q(f(r, (r.categorie === 'stagiaire' ? parCat(true) : parCat(false)).indexOf(r)))).join(';'));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + [cols.map(([l]) => q(l)).join(';'), ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = `registre-du-personnel-${today()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function imprimerRegistre(lignes, emp) {
  let hist = [];
  try { hist = await db.historiqueRegistre(); } catch { /* pas d'historique */ }
  const salaries = lignes.filter(r => r.categorie !== 'stagiaire'), stagiaires = lignes.filter(r => r.categorie === 'stagiaire');
  const nomDe = id => { const r = lignes.find(x => x.id === id); return r ? `${r.prenoms} ${r.nom.toUpperCase()}` : '—'; };
  const LIB = { nom: 'Nom', nom_usage: 'Nom d\'usage', prenoms: 'Prénoms', sexe: 'Sexe', date_naissance: 'Date de naissance', nationalite: 'Nationalité', emploi: 'Emploi', qualification: 'Qualification',
    type_contrat: 'Contrat', temps_partiel: 'Temps partiel', date_entree: 'Entrée', date_sortie: 'Sortie', date_fin_prevue: 'Fin prévue', titre_type: 'Titre de travail', titre_numero: 'N° du titre',
    autorisation_date: 'Autorisation', tuteur: 'Tuteur', lieu_presence: 'Lieu de présence' };
  const fmtVal = (k, x) => x == null || x === '' ? '(vide)' : typeof x === 'boolean' ? (x ? 'oui' : 'non') : /^\d{4}-\d{2}-\d{2}$/.test(x) ? dateFr(x) : k === 'type_contrat' ? CONTRATS_REG[x] : String(x);
  const rectifs = hist.flatMap(h => Object.keys(h.avant).filter(k => LIB[k]).map(k => ({ le: h.modifie_le, qui: nomDe(h.registre_id), champ: LIB[k], avant: fmtVal(k, h.avant[k]), apres: fmtVal(k, h.apres[k]) })));
  $('#print').innerHTML = `
    <h1>Registre unique du personnel</h1>
    <p>${esc(emp.raison_sociale || '[raison sociale]')} · SIRET ${esc(emp.siret || '—')} · ${esc(emp.adresse || '')}<br>Édité le ${dateFr(today())} · Art. L1221-13 et D1221-23 du Code du travail</p>
    <table><thead><tr><th>N°</th><th>Nom et prénoms</th><th>Nationalité</th><th>Date de naissance</th><th>Sexe</th><th>Emploi</th><th>Qualification</th><th>Entrée</th><th>Sortie</th><th>Mentions</th><th>Titre de travail (type, n°)</th><th>Autorisation</th></tr></thead>
    <tbody>${salaries.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(nomComplet(r))}</td><td>${esc(r.nationalite)}</td><td>${dateFr(r.date_naissance)}</td><td>${esc(r.sexe)}</td><td>${esc(r.emploi)}</td><td>${esc(r.qualification)}</td>
      <td>${dateFr(r.date_entree)}</td><td>${dateFr(r.date_sortie)}</td><td>${mentions(r).map(esc).join('<br>')}</td><td>${r.titre_type ? `${esc(r.titre_type)} n° ${esc(r.titre_numero)}` : ''}</td><td>${dateFr(r.autorisation_date)}</td></tr>`).join('') || '<tr><td colspan="12">Aucune inscription</td></tr>'}</tbody></table>
    ${stagiaires.length ? `<h1>Stagiaires</h1><table><thead><tr><th>N°</th><th>Nom et prénoms</th><th>Début</th><th>Fin</th><th>Tuteur</th><th>Lieu de présence</th></tr></thead>
      <tbody>${stagiaires.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(nomComplet(r))}</td><td>${dateFr(r.date_entree)}</td><td>${dateFr(r.date_fin_prevue)}</td><td>${esc(r.tuteur)}</td><td>${esc(r.lieu_presence)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${rectifs.length ? `<h1 class="saut">Annexe · mentions rectifiées</h1><table><thead><tr><th>Date</th><th>Personne</th><th>Mention</th><th>Avant</th><th>Après</th></tr></thead>
      <tbody>${rectifs.map(x => `<tr><td>${new Date(x.le).toLocaleString('fr-FR')}</td><td>${esc(x.qui)}</td><td>${esc(x.champ)}</td><td>${esc(x.avant)}</td><td>${esc(x.apres)}</td></tr>`).join('')}</tbody></table>` : ''}`;
  window.print();
}
