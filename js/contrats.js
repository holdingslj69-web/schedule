// Contrats de travail et courriers de période d'essai, pré-remplis depuis la fiche salarié, le registre et l'employeur.
// Réservé aux administrateurs (les données viennent du registre). Rien n'est envoyé : le document s'imprime
// (ou s'enregistre en PDF) pour être signé sur papier.
//
// Textes de référence : C. trav. L1221-19 à L1221-26 (essai), L1242-1 à L1243-13 (CDD), D1242-1 (usage en restauration),
// L3123-6 et suivants (temps partiel), R1221-34 et suivants (informations à remettre, décret 2023-1004),
// R1221-9 (mention de la DPAE), convention collective HCR du 30 avril 1997 (IDCC 1979).
import { db } from './data.js';
import { aVerifier, $, $$, esc, toast, modal } from './ui.js';
import { today, addDays } from './dates.js';
import { positionDe, tauxMinimum, NIVEAUX_HCR, euroH } from './hcr.js';
import { tauxHoraire } from './cout.js';
import { detailSalaire, tauxDepuisBrut, contingent, tableauSalaire, euros, heuresTxt } from './salaire.js';
import { CONTRATS_REG, ouvrirFicheRegistre, ouvrirEmployeur } from './registre.js';
import { essaiLegal, finEssai, prevenanceContrat, dernierJourPrevenir, dateLongue, joursEntre, finMois, lireDuree, texteDuree, finDuree } from './essai.js';

const nb = (x, d = 2) => Number(x).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const villeDe = emp => emp.ville || (/\d{5}\s+([^,]+)$/.exec(emp.adresse || '')?.[1] || '').trim();
const civilite = r => r.sexe === 'F' ? 'Madame' : r.sexe === 'M' ? 'Monsieur' : 'Madame, Monsieur';
const accord = (r, m, f) => r.sexe === 'F' ? f : r.sexe === 'M' ? m : `${m}(e)`;
const prenom = r => (r.prenoms || '').split(' ')[0];
const DOCS = {
  cdi: 'Contrat de travail à durée indéterminée',
  cdd: 'Contrat de travail à durée déterminée',
  extra: 'Contrat d\'extra (CDD d\'usage)',
  avenant_cdd: 'Avenant de renouvellement du CDD',
  essai_renouv: 'Lettre de renouvellement de la période d\'essai',
  essai_fin: 'Lettre de fin de période d\'essai',
  essai_ok: 'Lettre de confirmation après l\'essai',
};

// Documents proposés pour cette embauche
export function documentsPossibles(r) {
  const l = [];
  if (r.type_contrat === 'CDI') l.push('cdi');
  if (r.type_contrat === 'CDD') l.push('cdd', 'avenant_cdd');
  if (r.type_contrat === 'CDD_usage') l.push('extra');
  if (r.type_contrat === 'CDI' && r.essai_renouvelable && !r.essai_renouvele_jusqu) l.push('essai_renouv');
  if (finEssai(r)) l.push('essai_fin', 'essai_ok');
  return l;
}

// Informations manquantes pour un document (le document s'imprime quand même, avec des blancs à remplir à la main)
export function manquantsDoc(type, r, e, emp) {
  const m = [];
  const req = (ok, l) => { if (!ok) m.push(l); };
  req(emp.raison_sociale, 'raison sociale (Employeur)'); req(emp.adresse, 'adresse de l\'établissement (Employeur)');
  req(emp.representant, 'nom du signataire (Employeur)'); req(r.adresse, 'adresse du salarié');
  if (['cdi', 'cdd', 'extra', 'avenant_cdd'].includes(type)) {
    req(emp.siret, 'SIRET (Employeur)'); req(r.date_naissance, 'date de naissance'); req(r.nationalite, 'nationalité');
    req(r.emploi, 'emploi'); req(positionDe(r.qualification), 'qualification HCR');
  }
  if (['cdi', 'cdd', 'extra'].includes(type)) {
    req(emp.urssaf, 'Urssaf destinataire de la DPAE (Employeur)'); req(emp.retraite_complementaire, 'caisse de retraite complémentaire (Employeur)');
    req(emp.prevoyance, 'organisme de prévoyance (Employeur)'); req(emp.mutuelle, 'organisme de mutuelle (Employeur)');
    req(r.periode_essai || type === 'extra', 'durée de la période d\'essai');
    if (type === 'extra') req(Number(e?.taux_horaire) > 0, 'taux horaire (fiche salarié)');
    else { req(Number(e?.weekly_hours) > 0, 'heures par semaine (fiche salarié)'); req(salaireContrat(e).t > 0, 'taux horaire ou salaire brut (fiche salarié)'); }
    if (e?.is_minor) m.push('nom du représentant légal (salarié mineur : à écrire à la main)');
    if (r.temps_partiel) req(r.repartition_horaires, 'répartition des heures (temps partiel)');
  }
  if (['cdd', 'extra', 'avenant_cdd'].includes(type)) { req(r.motif_cdd, 'motif précis du CDD'); req(r.date_fin_prevue, 'fin du contrat'); }
  if (type === 'cdd' && /remplacement/i.test(r.motif_cdd) && !r.remplace) m.push('nom et qualification de la personne remplacée');
  if (type.startsWith('essai')) { req(r.periode_essai, 'durée de la période d\'essai'); req(finEssai(r), 'date de fin de l\'essai'); }
  return m;
}

// Taux horaire de base et détail du salaire mensuel (fiche salarié)
export function salaireContrat(e) {
  const h = Number(e?.weekly_hours) || 0;
  const t = Number(e?.taux_horaire) || (Number(e?.salaire_brut) ? tauxDepuisBrut(h, e.salaire_brut) : 0);
  return { h, t, d: detailSalaire(h, t) };
}
// Valeur, ou blanc à remplir à la main
const v = (x, label) => x ? esc(x) : `<span class="a-remplir">${esc(label)}</span>`;

// ---------------------------------------------------------------- Fenêtre « Contrats et courriers »
export async function ouvrirContrats(r, employes = null) {
  let emp = {}, e = null;
  try {
    emp = await db.employeur();
    const liste = employes || await db.employees();
    e = liste.find(x => x.id === r.employee_id) || null;
  } catch (err) { return toast(err.message); }
  const docs = documentsPossibles(r);
  const legal = essaiLegal(r);
  const fin = finEssai(r);
  const auj = today();
  const limite = dernierJourPrevenir(r);
  const etatEssai = !fin ? '<p class="alerte">Fin de la période d\'essai non renseignée : complète la fiche pour recevoir l\'alerte et préparer les courriers.</p>'
    : r.essai_issue === 'concluante' ? `<p class="ok-msg">✓ Essai terminé : embauche confirmée${r.essai_issue_date ? ` le ${dateLongue(r.essai_issue_date)}` : ''}.</p>`
    : r.essai_issue === 'rompue' ? `<p class="muted">Essai rompu${r.essai_issue_date ? ` le ${dateLongue(r.essai_issue_date)}` : ''}.</p>`
    : fin < auj ? `<p class="ok-msg">Essai terminé le ${dateLongue(fin)} : l'embauche est confirmée (plus de rupture d'essai possible).</p>`
    : `<p class="${joursEntre(auj, fin) <= 7 ? 'alerte' : 'muted'}">Essai jusqu'au <strong>${dateLongue(fin)}</strong>${r.essai_renouvele_jusqu ? ' (renouvelé)' : ''}.
       ${limite && limite >= auj ? `Pour y mettre fin en respectant le délai de prévenance : prévenir au plus tard le <strong>${dateLongue(limite)}</strong>.` : 'Le délai de prévenance ne peut plus être respecté en entier : une rupture reste possible jusqu\'à la fin de l\'essai, avec une indemnité pour la partie du délai non effectuée.'}
       ${docs.includes('essai_renouv') ? `Renouvellement : accord écrit du salarié avant le ${dateLongue(fin)}.` : ''}</p>`;
  const cerfa = ['apprentissage', 'professionnalisation'].includes(r.type_contrat)
    ? `<div class="alerte">Le contrat ${r.type_contrat === 'apprentissage' ? 'd\'apprentissage se fait sur le formulaire officiel Cerfa n° 10103 (FA13)' : 'de professionnalisation se fait sur le formulaire officiel Cerfa n° 12434 (EJ20)'}, transmis à l'opérateur de compétences (pour l'hôtellerie-restauration : AKTO). L'appli ne le remplace pas ; les courriers d'essai ci-dessous restent utilisables.</div>` : '';
  const { action, form } = await modal({
    titre: `Contrats et courriers · ${prenom(r)} ${(r.nom || '').toUpperCase()}`,
    sousTitre: `${esc(CONTRATS_REG[r.type_contrat] || '')}${r.temps_partiel ? ' à temps partiel' : ''} · entrée le ${dateLongue(r.date_entree)}`,
    large: true,
    corps: `${aVerifier('contrat')}${cerfa}${alerteSalaire(r, e)}
      <h4 class="sous-titre">Période d'essai</h4>${aVerifier('essai')}${etatEssai}
      ${legal ? `<p class="muted small">${esc(legal.texte)}</p>` : ''}
      <h4 class="sous-titre">Documents</h4>
      ${docs.length ? `<div class="docs-liste">${docs.map(d => {
        const m = manquantsDoc(d, r, e, emp);
        return `<div class="doc-ligne"><div><strong>${esc(DOCS[d])}</strong>${m.length ? `<br><span class="small erreur">À compléter : ${esc(m.join(', '))}</span>` : '<br><span class="small ok-msg">✓ Toutes les informations sont là</span>'}</div>
          <button type="button" class="btn ${m.length ? '' : 'primary'}" data-doc="${d}">Préparer</button></div>`;
      }).join('')}</div>` : '<p class="muted">Aucun document pour ce contrat.</p>'}
      <p class="muted small">Les informations viennent de la fiche du salarié (heures, salaire), du registre (identité, emploi, contrat, essai) et des infos Employeur. Ce qui manque reste en blanc pour être écrit à la main. Fais relire tes premiers modèles par ton expert-comptable ou l'UMIH / le GHR : la loi peut changer.</p>`,
    actions: [{ label: 'Compléter la fiche', value: 'fiche', submit: false }, { label: '🏢 Employeur', value: 'employeur', submit: false }, { spacer: true }, { label: 'Fermer', value: 'cancel', submit: false }],
    onOpen: f => $$('[data-doc]', f).forEach(b => b.addEventListener('click', () => { f.dataset.doc = b.dataset.doc; $('.dlg-actions button[value=cancel]', f).click(); })),
  });
  if (form.dataset.doc) { const s = await preparer(form.dataset.doc, r, e, emp); return ouvrirContrats(s || r, employes); }

  if (action === 'fiche') { const s = await ouvrirFicheRegistre(r); return ouvrirContrats(s || r, employes); }
  if (action === 'employeur') { await ouvrirEmployeur(); return ouvrirContrats(r, employes); }
  return null;
}

// Paramètres propres au document, puis impression. Renvoie la ligne du registre mise à jour (ou null).
async function preparer(type, r, e, emp) {
  const auj = today(), fin = finEssai(r), legal = essaiLegal(r);
  let corps = '', valider = null, apres = null;
  const ligneDate = (nom, label, val, aide = '') => `<label>${label}<input type="date" name="${nom}" required value="${val || ''}"></label>${aide ? `<p class="muted small">${aide}</p>` : ''}`;
  if (['cdi', 'cdd', 'extra'].includes(type)) {
    corps = `${ligneDate('signature', 'Date de signature', r.date_entree && r.date_entree > auj ? auj : (r.date_entree || auj))}
      ${type === 'cdi' ? '' : '<p class="muted small">Le contrat écrit doit être remis au salarié au plus tard dans les 2 jours ouvrables qui suivent l\'embauche (art. L1242-13). Sans écrit, il est réputé être un CDI.</p>'}
      ${type === 'extra' ? `<label>Horaires de la mission<input name="horaires" maxlength="200" placeholder="ex. samedi 18 h – minuit" value="${esc(r.repartition_horaires || '')}"></label>` : ''}`;
  } else if (type === 'avenant_cdd') {
    const max = finMois(r.date_entree, 18);
    corps = `${ligneDate('nouvelle_fin', 'Nouvelle date de fin du contrat', '', `Durée totale, renouvellements compris : 18 mois au plus (jusqu'au ${dateLongue(max)}). Deux renouvellements au maximum. L'avenant doit être signé avant le ${dateLongue(r.date_fin_prevue)}.`)}
      <label>N° du renouvellement<select name="numero"><option value="1">1er renouvellement</option><option value="2">2e renouvellement</option></select></label>
      ${ligneDate('signature', 'Date de signature', auj)}
      <label class="check"><input type="checkbox" name="maj" checked> Mettre la nouvelle date de fin dans le registre</label>`;
    valider = f => {
      if (!f.nouvelle_fin.value || f.nouvelle_fin.value <= (r.date_fin_prevue || '')) return 'La nouvelle date doit être après la fin actuelle du contrat.';
      if (f.nouvelle_fin.value > max) return `Durée totale de plus de 18 mois : impossible (fin au plus tard le ${dateLongue(max)}).`;
      if (r.date_fin_prevue && f.signature.value > r.date_fin_prevue) return 'L\'avenant doit être signé avant la fin du contrat : après, le CDD devient un CDI.';
      return '';
    };
    apres = f => f.maj.checked ? { date_fin_prevue: f.nouvelle_fin.value } : null;
  } else if (type === 'essai_renouv') {
    const init = lireDuree(r.periode_essai);
    const totalMax = legal?.totalMax ? finDuree(r.date_entree, legal.totalMax) : null;
    let prop = init ? finDuree(addDays(r.essai_fin, 1), init) : null;
    if (prop && totalMax && prop > totalMax) prop = totalMax;
    const plafond = prop;   // le contrat limite le renouvellement à la durée initiale
    corps = `${legal?.interdit ? `<div class="alerte">${esc(legal.interdit)}</div>` : ''}${legal?.attention ? `<div class="alerte">${esc(legal.attention)}</div>` : ''}
      ${ligneDate('nouvelle_fin', 'Renouvelée jusqu\'au', prop, `Au plus tard le ${dateLongue(prop || totalMax)} : le renouvellement dure au plus autant que l'essai initial, et l'essai ne peut pas dépasser ${texteDuree(legal?.totalMax)} au total (art. L1221-21). Le renouvellement doit être prévu au contrat de travail.`)}
      ${ligneDate('signature', 'Date de la lettre', auj, `À faire signer par le salarié AVANT le ${dateLongue(r.essai_fin)}, avec la mention écrite de sa main : une simple signature ne suffit pas.`)}
      <label>Raison (facultatif)<input name="raison" maxlength="200" placeholder="ex. pour apprécier vos compétences sur le service du soir"></label>
      <label class="check"><input type="checkbox" name="maj" checked> Noter le renouvellement dans le registre (à décocher s'il refuse)</label>`;
    valider = f => {
      if (legal?.interdit) return legal.interdit;
      if (!f.nouvelle_fin.value || f.nouvelle_fin.value <= r.essai_fin) return 'La nouvelle date doit être après la fin de l\'essai initial.';
      if (plafond && f.nouvelle_fin.value > plafond) return `Trop long : le renouvellement ne peut pas dépasser la durée de l'essai initial ni ${texteDuree(legal?.totalMax)} au total (fin au plus tard le ${dateLongue(plafond)}).`;
      if (f.signature.value > r.essai_fin) return 'Trop tard : le renouvellement doit être accepté avant la fin de l\'essai initial. L\'embauche est confirmée.';
      return '';
    };
    apres = f => f.maj.checked ? { essai_renouvele_jusqu: f.nouvelle_fin.value } : null;
  } else if (type === 'essai_fin') {
    corps = `${ligneDate('remise', 'Date de remise de la lettre', auj < (fin || auj) ? auj : fin, 'Remise en main propre contre signature (le plus sûr), ou envoi en recommandé avec accusé de réception le même jour.')}
      <label>Mode de remise<select name="mode"><option value="main">En main propre contre décharge</option><option value="lrar">Recommandé avec accusé de réception</option></select></label>
      <label class="check"><input type="checkbox" name="dispense"> Dispenser le salarié d'effectuer le délai de prévenance (il est quand même payé)</label>
      <p class="muted small" id="info-prev"></p>
      <p class="muted small">Pas besoin de motif. Mais la rupture ne doit jamais être liée à une faute (sinon procédure disciplinaire obligatoire), à la santé, à une grossesse ou à toute autre discrimination. Un salarié protégé ou en arrêt pour accident du travail demande des précautions : renseigne-toi avant.</p>
      <label class="check"><input type="checkbox" name="maj" checked> Noter « essai rompu » dans le registre</label>`;
    valider = f => !f.remise.value ? 'Indique la date de remise.' : fin && f.remise.value > fin ? `Trop tard : l'essai s'est terminé le ${dateLongue(fin)}. Une rupture maintenant serait un licenciement (procédure de licenciement obligatoire).` : f.remise.value < r.date_entree ? 'Date avant l\'embauche.' : '';
    apres = f => f.maj.checked ? { essai_issue: 'rompue', essai_issue_date: f.remise.value } : null;
  } else if (type === 'essai_ok') {
    corps = `${ligneDate('signature', 'Date de la lettre', fin && fin > auj ? fin : auj)}
      <p class="muted small">Courrier facultatif : sans rupture avant la fin de l'essai, l'embauche est de toute façon confirmée.</p>
      <label class="check"><input type="checkbox" name="maj" checked> Noter « essai concluant » dans le registre</label>`;
    apres = f => f.maj.checked ? { essai_issue: 'concluante', essai_issue_date: fin && fin < f.signature.value ? fin : f.signature.value } : null;
  }
  const estContrat = ['cdi', 'cdd', 'extra', 'avenant_cdd'].includes(type);
  corps = `${aVerifier(estContrat ? 'contrat' : 'courrier')}${corps}
    <label class="check"><input type="checkbox" name="note_modele" checked> Imprimer la mention « modèle à faire contrôler » en haut du document (décoche-la pour la version définitive, une fois le document vérifié)</label>`;
  const { action, form } = await modal({
    titre: DOCS[type], sousTitre: `${esc(prenom(r))} ${esc((r.nom || '').toUpperCase())}`, corps,
    actions: [{ spacer: true }, { label: 'Annuler', value: 'cancel', submit: false }, { label: '🖨️ Imprimer / PDF', value: 'ok', cls: 'primary' }],
    onOpen: f => {
      if (valider) f.valider = () => valider(f);
      const info = $('#info-prev', f);
      if (info) {
        const maj = () => {
          const p = f.remise.value && prevenanceContrat(r, f.remise.value);
          info.textContent = !f.remise.value ? '' : !p ? 'Pas de délai de prévenance pour ce contrat : il s\'arrête le jour de la remise.'
            : p.fin > fin ? `Délai de prévenance : ${p.libelle}. Il dépasse la fin de l'essai : le contrat s'arrêtera le ${dateLongue(fin)} et le reste du délai sera payé (indemnité compensatrice).`
            : `Délai de prévenance : ${p.libelle}. Le contrat s'arrêtera le ${dateLongue(p.fin)}.`;
        };
        f.remise.addEventListener('input', maj); maj();
      }
    },
  });
  if (action !== 'ok') return null;
  const p = Object.fromEntries([...new FormData(form)].map(([k, x]) => [k, x]));
  p.dispense = form.dispense?.checked; p.mode = form.mode?.value;
  p.note_modele = form.note_modele?.checked;
  imprimer(type, r, e, emp, p);
  const champs = apres?.(form);
  if (!champs) return null;
  try { const s = await db.saveRegistre({ ...r, ...champs }); toast('Registre mis à jour.'); return s; }
  catch (err) { toast(err.message); return null; }
}

// ---------------------------------------------------------------- Mise en page
function imprimer(type, r, e, emp, p) {
  const html = { cdi: contrat, cdd: contrat, extra: contrat, avenant_cdd: avenantCdd, essai_renouv: lettreRenouvellement, essai_fin: lettreRupture, essai_ok: lettreConfirmation }[type](type, r, e, emp, p);
  const zone = $('#print');
  const note = p?.note_modele ? `<p class="note-modele"><strong>Modèle préparé avec Schedule, à faire contrôler</strong> par l'expert-comptable ou un juriste en droit social avant signature. Une fois vérifié, réimprime le document sans cette mention.</p>` : '';
  zone.innerHTML = `<div class="doc-contrat">${note}${html}</div>`;
  // Les courriers s'impriment en A4 portrait (le planning, lui, est en paysage)
  const page = document.createElement('style');
  page.textContent = '@media print { @page { size: A4 portrait; margin: 18mm 18mm 16mm; } }';
  document.head.appendChild(page);
  const fini = () => { page.remove(); window.removeEventListener('afterprint', fini); };
  window.addEventListener('afterprint', fini);
  window.print();
}

const qualifTexte = r => {
  const pos = positionDe(r.qualification);
  return pos ? `${esc(r.qualification)} (${NIVEAUX_HCR[pos.split('-')[0]].cat.toLowerCase()})` : v('', 'niveau et échelon HCR');
};
const employeurBloc = emp => `<p><strong>${v(emp.raison_sociale, 'raison sociale')}</strong>, dont l'établissement est situé ${v(emp.adresse, 'adresse')},
  SIRET ${v(emp.siret, 'n° SIRET')}, code APE ${v(emp.code_ape, 'code APE')}, représenté(e) par ${v(emp.representant, 'nom du signataire')}${emp.representant_qualite ? `, ${esc(emp.representant_qualite)}` : ''},
  ci-après « l'employeur »,</p>`;
const salarieBloc = r => `<p><strong>${civilite(r)} ${esc(r.prenoms)} ${esc((r.nom || '').toUpperCase())}</strong>${r.nom_usage ? ` (nom d'usage : ${esc(r.nom_usage)})` : ''},
  ${accord(r, 'né', 'née')} le ${v(dateLongue(r.date_naissance), 'date de naissance')} à ${v(r.commune_naissance, 'lieu de naissance')}${r.pays_naissance && r.pays_naissance !== 'France' ? ` (${esc(r.pays_naissance)})` : ''},
  de nationalité ${v(r.nationalite?.toLowerCase(), 'nationalité')}, demeurant ${v(r.adresse, 'adresse du salarié')},
  ci-après « le salarié »,</p>`;
const enTeteLettre = (r, emp, date) => `<div class="lettre-tete">
    <div><strong>${v(emp.raison_sociale, 'raison sociale')}</strong><br>${v(emp.adresse, 'adresse')}${emp.siret ? `<br>SIRET ${esc(emp.siret)}` : ''}</div>
    <div class="dest">${civilite(r)} ${esc(r.prenoms)} ${esc((r.nom || '').toUpperCase())}<br>${v(r.adresse, 'adresse du salarié')}</div></div>
  <p class="droite">${v(villeDe(emp), 'ville')}, le ${v(dateLongue(date), 'date')}</p>`;
const signatures = (emp, ville, date, salarieTexte = 'Le salarié') => `<p>Fait à ${v(ville, 'ville')}, le ${v(dateLongue(date), 'date')}, en deux exemplaires originaux, dont un remis au salarié.</p>
  <div class="signatures"><div>Pour l'employeur<br>${v(emp.representant, 'nom')}${emp.representant_qualite ? `, ${esc(emp.representant_qualite)}` : ''}<br><span class="petit">Signature</span></div>
    <div>${salarieTexte}<br><span class="petit">Mention manuscrite « Lu et approuvé », date et signature</span></div></div>`;
const formuleFin = r => `<p>Nous vous prions d'agréer, ${civilite(r)}, l'expression de nos salutations distinguées.</p>`;
const signatureEmployeur = emp => `<div class="signatures"><div></div><div>${v(emp.representant, 'nom du signataire')}${emp.representant_qualite ? `<br>${esc(emp.representant_qualite)}` : ''}<br><span class="petit">Signature</span></div></div>`;

// Durée et salaire
function remuneration(type, r, e) {
  const repas = '<p>Le salarié bénéficie des avantages en nature nourriture prévus par la convention collective HCR : repas pris dans l\'établissement lorsqu\'il est fourni, ou indemnité compensatrice. Ils figurent sur le bulletin de paie.</p>';
  if (type === 'extra') {
    const t = Number(e?.taux_horaire) || 0;
    return `<p>Le salarié percevra un salaire horaire brut de ${t ? euros(t) : v('', 'taux horaire')} pour chaque heure de travail effectuée, auquel s'ajoute une indemnité compensatrice de congés payés égale à 10 % de la rémunération totale brute (art. L1242-16), versée à la fin de la mission avec le salaire. Les heures au-delà de 35 heures dans la semaine sont majorées comme prévu par la convention collective HCR.</p>${repas}`;
  }
  const { h, t, d } = salaireContrat(e);
  if (!t || !h) return `<p>En contrepartie de son travail, le salarié percevra un salaire horaire brut de base de ${v('', 'taux horaire')}, soit une rémunération mensuelle brute de ${v('', 'salaire brut mensuel')} pour ${v('', 'heures par mois')} heures par mois.</p>${repas}`;
  return `<p>En contrepartie de son travail, le salarié percevra un salaire horaire brut de base de <strong>${euros(t)}</strong>. Sa rémunération est mensualisée (art. L3242-1 du Code du travail : ${h} heures × 52 semaines ÷ 12 mois) et se décompose ainsi :</p>
    ${tableauSalaire(d, t, esc)}
    <p>soit une rémunération mensuelle brute de <strong>${euros(d.total)}</strong> pour ${heuresTxt(d.heuresMois).replace(' h', ' heures')} de travail par mois${h > 35 ? ', heures supplémentaires prévues à l\'article Durée du travail et leurs majorations comprises' : ''}.
    Elle est versée chaque mois, au plus tard le dernier jour du mois, avec un bulletin de paie. Les heures ${r.temps_partiel ? 'complémentaires' : 'supplémentaires'} effectuées en plus à la demande de l'employeur sont payées avec le salaire du mois où elles sont effectuées, avec les majorations prévues à l'article Durée du travail. Les absences non rémunérées sont déduites selon le nombre d'heures réellement non travaillées dans le mois.</p>${repas}`;
}
function dureeTravail(type, r, e, p) {
  const h = Number(e?.weekly_hours) || 0;
  if (type === 'extra') return `<p>La mission est effectuée ${p.horaires ? `selon les horaires suivants : ${esc(p.horaires)}` : v('', 'jours et horaires de la mission')}. Les heures réellement effectuées sont enregistrées chaque jour par la pointeuse de l'établissement.</p>`;
  if (r.temps_partiel) {
    return `<p>Le salarié est engagé à temps partiel pour une durée de travail de ${h ? `${nb(h, h % 1 ? 2 : 0)} heures par semaine` : v('', 'heures par semaine')} (soit ${h ? `${nb(h * 52 / 12)} heures par mois` : v('', 'heures par mois')}).</p>
      <p><strong>Répartition</strong> de cette durée entre les jours de la semaine : ${v(r.repartition_horaires, 'jours et heures de travail')}.</p>
      <p>Cette répartition peut être modifiée en cas de surcroît d'activité, d'absence d'un salarié, de travaux à accomplir dans un délai déterminé ou de réorganisation des horaires d'ouverture ; la modification est notifiée au salarié au moins 7 jours ouvrés à l'avance (art. L3123-31). Les horaires de chaque journée travaillée sont communiqués par écrit au salarié par le planning publié dans l'application de l'établissement, au moins 7 jours ouvrés à l'avance.</p>
      <p>Le salarié peut être amené à effectuer des heures complémentaires dans la limite d'un dixième de la durée prévue au contrat (art. L3123-28), en étant prévenu au moins 3 jours à l'avance ; chacune est majorée de 10 % (art. L3123-29). Elles ne peuvent pas porter la durée du travail au niveau de la durée légale (35 heures). Le refus d'effectuer des heures complémentaires au-delà de ces limites, ou demandées moins de 3 jours à l'avance, n'est pas une faute.</p>
      <p>Sauf disposition conventionnelle contraire, une journée de travail ne comporte pas plus d'une interruption, d'une durée de 2 heures au plus (art. L3123-30). Le salarié à temps partiel bénéficie des mêmes droits que les salariés à temps complet, au prorata de son temps de travail pour la rémunération.</p>
      ${h && h < 24 ? `<p>La durée de travail est inférieure à 24 heures par semaine à la demande écrite et motivée du salarié (contraintes personnelles ou cumul d'activités), jointe au présent contrat (art. L3123-7). Ses horaires sont regroupés sur des journées ou demi-journées régulières ou complètes.</p>` : ''}`;
  }
  const hs = h - 35, c = contingent(h);
  return `<p>Le salarié est engagé à temps complet pour une durée de travail de ${h ? `${nb(h, h % 1 ? 2 : 0)} heures par semaine` : v('', 'heures par semaine')}.
    Les horaires sont fixés par le planning publié dans l'application de l'établissement et affiché ; ils peuvent varier selon les besoins du service, dans le respect des durées maximales et des repos prévus par la loi et la convention collective. Compte tenu de l'activité de restauration, le salarié peut être amené à travailler en soirée, le week-end, le dimanche et les jours fériés, dans les conditions prévues par la convention collective HCR. Il bénéficie de deux jours de repos par semaine.</p>
    ${hs > 0 ? `<p><strong>Heures supplémentaires prévues au contrat.</strong> Le salarié accepte expressément d'effectuer chaque semaine ${nb(hs, hs % 1 ? 2 : 0)} heures supplémentaires au-delà de la durée légale de 35 heures (convention individuelle de forfait en heures sur la semaine, art. L3121-55 et L3121-56 du Code du travail), soit ${heuresTxt(detailSalaire(h, 1).heuresMois - 151.67).replace(' h', ' heures')} par mois, payées chaque mois avec leur majoration comme indiqué à l'article Rémunération.</p>` : ''}
    <p>Les heures effectuées au-delà de 35 heures par semaine sont des heures supplémentaires, majorées de 10 % de la 36e à la 39e heure, de 20 % de la 40e à la 43e heure et de 50 % à partir de la 44e heure (convention HCR). Elles s'imputent sur le contingent annuel de 360 heures prévu par la convention collective ; celles qui le dépassent ouvrent droit, en plus, à une contrepartie obligatoire en repos (art. L3121-30).${c.depasse > 0 ? ` Avec la durée prévue au présent contrat, le contingent peut être dépassé d'environ ${Math.round(c.depasse)} heures par an : le salarié en est informé et le repos correspondant figure sur un document joint à son bulletin de paie.` : ''}</p>`;
}
function articleEssai(type, r) {
  if (type === 'extra' && !r.periode_essai) return '<p>Le présent contrat ne comporte pas de période d\'essai.</p>';
  const legal = essaiLegal(r);
  const fin = r.essai_fin;
  let t = `<p>Le présent contrat ne deviendra définitif qu'à l'issue d'une période d'essai de ${v(r.periode_essai, 'durée')}${fin ? `, soit jusqu'au ${dateLongue(fin)} inclus` : ''}.
    La période d'essai s'apprécie en travail effectif : en cas d'absence du salarié pendant cette période (maladie, congés…), l'essai est prolongé d'une durée égale à celle de l'absence.</p>`;
  if (type === 'cdi' && r.essai_renouvelable && legal?.renouvelable) {
    t += `<p>La période d'essai pourra être renouvelée une fois, pour une durée au plus égale à la période initiale, sans que la durée totale, renouvellement compris, dépasse ${texteDuree(legal.totalMax)} (art. L1221-21 du Code du travail et article 13 de la convention HCR). Le renouvellement nécessite l'accord exprès et écrit du salarié, donné avant la fin de la période initiale.</p>`;
  } else if (type === 'cdi') t += '<p>Cette période d\'essai ne sera pas renouvelée.</p>';
  t += `<p>Pendant la période d'essai, chaque partie peut rompre le contrat sans indemnité, en respectant un délai de prévenance : pour l'employeur${type === 'cdi' ? '' : ' (si l\'essai dure au moins une semaine)'}, 24 heures en deçà de 8 jours de présence, 48 heures entre 8 jours et 1 mois de présence, 2 semaines après 1 mois de présence et 1 mois après 3 mois de présence (art. L1221-25) ; pour le salarié, 48 heures, ramenées à 24 heures si sa présence est inférieure à 8 jours (art. L1221-26). Le délai de prévenance ne peut pas prolonger la période d'essai.</p>`;
  return t;
}

function contrat(type, r, e, emp, p) {
  const cdd = type !== 'cdi';
  const ville = villeDe(emp);
  const titre = type === 'cdi' ? `Contrat de travail à durée indéterminée${r.temps_partiel ? ' à temps partiel' : ''}`
    : type === 'extra' ? 'Contrat de travail à durée déterminée d\'usage (extra)' : `Contrat de travail à durée déterminée${r.temps_partiel ? ' à temps partiel' : ''}`;
  let n = 0; const art = t => `<h2>Article ${++n} · ${t}</h2>`;
  const remplace = /remplacement/i.test(r.motif_cdd || '');
  return `<h1>${titre}</h1>
    <p class="centre petit">Convention collective nationale des hôtels, cafés, restaurants (HCR) du 30 avril 1997 · IDCC 1979</p>
    <p>Entre les soussignés :</p>${employeurBloc(emp)}<p>et</p>${salarieBloc(r)}<p>il a été convenu ce qui suit.</p>

    ${art('Engagement')}
    <p>Le salarié est engagé ${cdd ? 'pour une durée déterminée' : 'pour une durée indéterminée'} à compter du ${v(dateLongue(r.date_entree), 'date d\'entrée')}${r.heure_embauche ? ` à ${esc(r.heure_embauche.slice(0, 5).replace(':', ' h '))}` : ''}.
      La déclaration préalable à l'embauche a été effectuée auprès de l'${v(emp.urssaf, 'Urssaf destinataire')} (art. R1221-9 du Code du travail).
      Le salarié déclare n'être lié à aucune autre entreprise par une clause qui l'empêcherait de conclure ce contrat${r.temps_partiel || type === 'extra' ? ', et s\'engage à informer l\'employeur de tout autre emploi afin de respecter les durées maximales de travail' : ''}.</p>

    ${cdd ? `${art('Motif et durée du contrat')}
    <p>Le présent contrat est conclu pour le motif suivant${type === 'extra' ? ', dans un secteur où il est d\'usage constant de ne pas recourir au CDI pour cet emploi par nature temporaire (hôtellerie et restauration, art. L1242-2 3° et D1242-1 du Code du travail)' : ''} :
      <strong>${v(r.motif_cdd, 'motif précis')}</strong>.</p>
    ${remplace ? `<p>Personne remplacée : ${v(r.remplace, 'nom et qualification du salarié remplacé')}.</p>` : ''}
    <p>Il prend effet le ${v(dateLongue(r.date_entree), 'date')} et prend fin le ${v(dateLongue(r.date_fin_prevue), 'date de fin')} au soir.
      ${type === 'cdd' ? 'Il pourra être renouvelé deux fois au plus, par avenant proposé au salarié avant son terme, sans que la durée totale, renouvellements compris, dépasse 18 mois (art. L1242-8-1 et L1243-13).' : ''}
      Il ne peut être rompu avant son terme que dans les cas prévus par la loi : accord des deux parties, faute grave, force majeure, inaptitude constatée par le médecin du travail, ou embauche du salarié en CDI ailleurs (art. L1243-1 et L1243-2).</p>` : ''}

    ${art('Emploi et qualification')}
    <p>Le salarié est engagé en qualité de <strong>${v(r.emploi, 'emploi')}</strong>, ${qualifTexte(r)} de la grille de classification de la convention collective HCR.
      Il exercera les tâches correspondant à cet emploi et toute tâche connexe que l'employeur pourra lui confier dans le cadre de sa qualification.</p>

    ${art('Période d\'essai')}${articleEssai(type, r)}

    ${art('Lieu de travail')}
    <p>Le salarié exercera ses fonctions dans l'établissement situé ${v(emp.adresse, 'adresse')}.</p>

    ${art('Durée du travail')}${dureeTravail(type, r, e, p)}

    ${art('Rémunération')}${remuneration(type, r, e)}
    ${cdd && type === 'cdd' && !/saisonn/i.test(r.motif_cdd || '') ? `<p>À la fin du contrat, sauf dans les cas prévus par la loi (embauche en CDI à la suite, refus d'un CDI équivalent, rupture anticipée à l'initiative du salarié ou pour faute grave…), le salarié percevra une indemnité de fin de contrat égale à 10 % de la rémunération totale brute perçue (art. L1243-8), ainsi qu'une indemnité compensatrice des congés payés non pris.</p>` : ''}
    ${type === 'extra' ? '<p>L\'indemnité de fin de contrat (prime de précarité) n\'est pas due pour un contrat d\'usage (art. L1243-10).</p>' : ''}

    ${art('Congés payés et repos')}
    <p>Le salarié a droit à 2,5 jours ouvrables de congés payés par mois de travail effectif (art. L3141-3), soit 30 jours ouvrables pour une année complète. Les dates de congés sont fixées par l'employeur selon les règles du Code du travail et de la convention collective. ${type === 'extra' ? 'Les congés non pris donnent lieu à l\'indemnité compensatrice prévue à l\'article Rémunération.' : 'Le salarié bénéficie en outre des jours fériés prévus par la convention collective HCR.'}</p>

    ${art('Protection sociale')}
    <p>Le salarié est affilié dès son embauche aux régimes obligatoires de sécurité sociale (cotisations versées à l'${v(emp.urssaf, 'Urssaf')}), à la caisse de retraite complémentaire ${v(emp.retraite_complementaire, 'nom et adresse de la caisse de retraite complémentaire')},
      au régime de prévoyance ${v(emp.prevoyance, 'nom et adresse de l\'organisme de prévoyance')} et au régime de frais de santé (mutuelle) ${v(emp.mutuelle, 'organisme de complémentaire santé')}, prévus par la convention collective HCR.</p>

    ${art('Santé au travail et formation')}
    <p>Le salarié bénéficie d'une visite d'information et de prévention auprès du service de prévention et de santé au travail ${v(emp.sante_travail, 'nom du service')}. Il s'engage à respecter les règles d'hygiène et de sécurité alimentaire (méthode HACCP) et le port de la tenue de travail fournie.
      Il bénéficie des actions de formation organisées par l'employeur pour l'adaptation à son poste et le maintien de sa capacité à occuper un emploi, de son compte personnel de formation (CPF)${type === 'cdi' ? ' et d\'un entretien professionnel tous les deux ans' : ''}.</p>

    ${art('Fin du contrat')}
    <p>${cdd ? 'À son terme, le contrat prend fin de plein droit.' : 'Après la période d\'essai, le contrat peut être rompu par démission, licenciement, rupture conventionnelle ou départ / mise à la retraite, selon les règles et procédures du Code du travail (entretien préalable et lettre de licenciement motivée pour l\'employeur, notamment) et en respectant le préavis prévu par la loi et l\'article 30 de la convention collective HCR, sauf faute grave ou lourde.'}
      À la fin du contrat, l'employeur remet au salarié un certificat de travail, une attestation destinée à France Travail et un reçu pour solde de tout compte.</p>

    ${art('Convention collective et données personnelles')}
    <p>Le contrat est régi par la convention collective nationale des hôtels, cafés, restaurants (HCR) du 30 avril 1997 (IDCC 1979), consultable sur legifrance.gouv.fr et tenue à disposition dans l'établissement, et par le règlement intérieur s'il existe.
      Les informations personnelles du salarié sont utilisées uniquement pour la gestion du personnel et de la paie et ne sont communiquées qu'aux organismes qui y ont droit ; le salarié peut y accéder et les faire rectifier auprès de l'employeur. Le salarié s'engage à signaler tout changement de sa situation (adresse, titre de travail…).</p>

    ${signatures(emp, ville, p.signature)}
    ${e?.is_minor ? `<div class="signatures"><div></div><div>Le représentant légal du salarié mineur<br>Nom : ……………………………<br><span class="petit">Mention « Lu et approuvé, bon pour autorisation », date et signature</span></div></div>` : ''}`;
}

function avenantCdd(type, r, e, emp, p) {
  return `<h1>Avenant n° ${esc(p.numero || '1')} au contrat de travail à durée déterminée</h1>
    <p class="centre petit">Renouvellement · art. L1243-13 du Code du travail</p>
    <p>Entre les soussignés :</p>${employeurBloc(emp)}<p>et</p>${salarieBloc(r)}
    <h2>Article 1 · Renouvellement</h2>
    <p>Le contrat de travail à durée déterminée conclu le ${v(dateLongue(r.date_entree), 'date')} pour le motif suivant : <strong>${v(r.motif_cdd, 'motif')}</strong>${r.remplace ? ` (personne remplacée : ${esc(r.remplace)})` : ''},
      en qualité de ${v(r.emploi, 'emploi')}, et dont le terme était fixé au ${v(dateLongue(r.date_fin_prevue), 'date de fin initiale')}, est renouvelé jusqu'au <strong>${v(dateLongue(p.nouvelle_fin), 'nouvelle date de fin')}</strong> au soir.</p>
    <p>La durée totale du contrat, renouvellement compris, est de ${p.nouvelle_fin ? `${joursEntre(r.date_entree, p.nouvelle_fin) + 1} jours` : v('', 'durée')}, dans la limite de 18 mois fixée par la loi.</p>
    <h2>Article 2 · Autres clauses</h2>
    <p>Toutes les autres clauses du contrat initial restent inchangées.</p>
    <h2>Article 3 · Remise</h2>
    <p>Le présent avenant a été proposé au salarié avant le terme initialement prévu du contrat.</p>
    ${signatures(emp, villeDe(emp), p.signature)}`;
}

function lettreRenouvellement(type, r, e, emp, p) {
  const init = lireDuree(r.periode_essai);
  const duree = p.nouvelle_fin ? `${joursEntre(r.essai_fin, p.nouvelle_fin)} jours` : '';
  return `${enTeteLettre(r, emp, p.signature)}
    <p class="petit">Remise en main propre contre décharge</p>
    <p><strong>Objet : proposition de renouvellement de votre période d'essai</strong></p>
    <p>${civilite(r)},</p>
    <p>Vous avez été ${accord(r, 'engagé', 'engagée')} le ${v(dateLongue(r.date_entree), 'date d\'entrée')} en qualité de ${v(r.emploi, 'emploi')}, par contrat de travail à durée indéterminée. Ce contrat prévoit une période d'essai de ${v(r.periode_essai, 'durée')}, qui se termine le ${v(dateLongue(r.essai_fin), 'date')}, et la possibilité de la renouveler une fois.</p>
    <p>Nous vous proposons de renouveler votre période d'essai pour une durée de ${init && p.nouvelle_fin === finDuree(addDays(r.essai_fin, 1), init) ? texteDuree(init) : esc(duree)}, soit jusqu'au <strong>${v(dateLongue(p.nouvelle_fin), 'date')}</strong> inclus${p.raison ? `, ${esc(p.raison)}` : ''}.</p>
    <p>Ce renouvellement n'est possible qu'avec votre accord. Si vous l'acceptez, nous vous remercions de nous remettre un exemplaire de cette lettre <strong>avant le ${v(dateLongue(r.essai_fin), 'date')}</strong>, en écrivant de votre main la mention ci-dessous, suivie de la date et de votre signature. Si vous le refusez, votre période d'essai prendra fin à sa date initiale.</p>
    ${formuleFin(r)}${signatureEmployeur(emp)}
    <div class="cadre-salarie"><p><strong>Réponse du salarié</strong> (à écrire à la main) :</p>
      <p class="modele">« Bon pour accord pour le renouvellement de ma période d'essai jusqu'au ${p.nouvelle_fin ? dateLongue(p.nouvelle_fin) : '……………'} »</p>
      <div class="lignes"><span></span><span></span></div>
      <p>Fait à ……………………………, le ……………………………  Signature :</p></div>`;
}

function lettreRupture(type, r, e, emp, p) {
  const fin = finEssai(r);
  const prev = prevenanceContrat(r, p.remise);
  const finContrat = !prev ? p.remise : prev.fin > fin ? fin : prev.fin;
  const appr = r.type_contrat === 'apprentissage';
  let corps;
  if (appr) {
    corps = `<p>Vous avez été ${accord(r, 'engagé', 'engagée')} le ${v(dateLongue(r.date_entree), 'date')} par contrat d'apprentissage. Conformément à l'article L6222-18 du Code du travail, nous vous informons que nous mettons fin à ce contrat, pendant les quarante-cinq premiers jours de formation pratique en entreprise.</p>
      <p>Votre contrat prendra fin le ${v(dateLongue(finContrat), 'date')} au soir. Une copie de cette lettre est adressée à votre centre de formation (CFA), et la rupture sera déclarée à l'opérateur de compétences.</p>`;
  } else {
    corps = `<p>Vous avez été ${accord(r, 'engagé', 'engagée')} le ${v(dateLongue(r.date_entree), 'date')} en qualité de ${v(r.emploi, 'emploi')}, par ${r.type_contrat === 'CDI' ? 'contrat de travail à durée indéterminée' : 'contrat de travail à durée déterminée'} comportant une période d'essai${r.essai_renouvele_jusqu ? ' renouvelée' : ''} qui se termine le ${v(dateLongue(fin), 'date')}.</p>
      <p>Nous vous informons que nous mettons fin à votre période d'essai.</p>
      ${!prev ? `<p>Votre contrat prendra fin le ${v(dateLongue(finContrat), 'date')} au soir.</p>`
        : prev.fin > fin ? `<p>Compte tenu de votre temps de présence, le délai de prévenance prévu par l'article L1221-25 du Code du travail est de ${prev.libelle}. La période d'essai ne pouvant pas être prolongée par ce délai, votre contrat prendra fin le <strong>${dateLongue(fin)}</strong> au soir. Vous percevrez une indemnité compensatrice égale aux salaires et avantages que vous auriez perçus jusqu'au ${dateLongue(prev.fin)}, terme du délai de prévenance, indemnité compensatrice de congés payés comprise.</p>`
        : `<p>Compte tenu de votre temps de présence, vous bénéficiez d'un délai de prévenance de ${prev.libelle} (article L1221-25 du Code du travail). Votre contrat prendra donc fin le <strong>${dateLongue(finContrat)}</strong> au soir.${p.dispense ? ' Nous vous dispensons d\'effectuer ce délai de prévenance, qui vous sera néanmoins payé comme si vous aviez travaillé.' : ''}</p>`}`;
  }
  return `${enTeteLettre(r, emp, p.remise)}
    <p class="petit">${p.mode === 'lrar' ? 'Lettre recommandée avec accusé de réception' : 'Remise en main propre contre décharge'}</p>
    <p><strong>Objet : ${appr ? 'rupture de votre contrat d\'apprentissage' : 'fin de votre période d\'essai'}</strong></p>
    <p>${civilite(r)},</p>${corps}
    <p>À cette date, nous vous remettrons votre certificat de travail, votre attestation destinée à France Travail et votre reçu pour solde de tout compte, avec les salaires et l'indemnité compensatrice de congés payés qui vous restent dus.</p>
    ${formuleFin(r)}${signatureEmployeur(emp)}
    ${p.mode === 'lrar' ? '' : `<div class="cadre-salarie"><p><strong>Décharge du salarié</strong></p><p>Reçu en main propre le ……………………………  Signature :</p></div>`}`;
}

function lettreConfirmation(type, r, e, emp, p) {
  return `${enTeteLettre(r, emp, p.signature)}
    <p><strong>Objet : confirmation de votre embauche</strong></p>
    <p>${civilite(r)},</p>
    <p>Votre période d'essai${r.essai_renouvele_jusqu ? ', renouvelée,' : ''} a pris fin le ${v(dateLongue(finEssai(r)), 'date')}. Nous avons le plaisir de vous confirmer votre engagement définitif en qualité de ${v(r.emploi, 'emploi')}${r.type_contrat === 'CDI' ? '' : ` jusqu'au terme de votre contrat, le ${v(dateLongue(r.date_fin_prevue), 'date')}`}, aux conditions prévues par votre contrat de travail.</p>
    <p>Nous vous remercions pour votre engagement et nous réjouissons de poursuivre notre collaboration.</p>
    ${formuleFin(r)}${signatureEmployeur(emp)}`;
}

// Utilisé par le registre pour signaler les essais qui se terminent bientôt
export function rappelEssai(r, auj = today()) {
  const fin = finEssai(r);
  if (!fin || r.essai_issue || r.date_sortie || r.categorie === 'stagiaire' || fin < auj || joursEntre(auj, fin) > 15) return null;
  const limite = dernierJourPrevenir(r);
  return { fin, limite, renouv: r.type_contrat === 'CDI' && r.essai_renouvelable && !r.essai_renouvele_jusqu };
}

// Salaire sous le minimum de la convention pour la qualification choisie
function alerteSalaire(r, e) {
  const pos = positionDe(r.qualification), min = pos && tauxMinimum(pos), t = e && tauxHoraire(e);
  const c = e && e.contract !== 'extra' ? contingent(e.weekly_hours) : null;
  const cont = c?.depasse > 0 ? `<div class="alerte">Base de ${e.weekly_hours} h : environ ${Math.round(c.annuel)} heures supplémentaires par an, au-delà du contingent HCR de 360 h. Les heures au-delà donnent droit à un repos obligatoire (environ ${Math.round(c.cor)} h par an jusqu'à 20 salariés) à suivre sur les bulletins de paie.</div>` : '';
  return cont + (min && t && t + 0.005 < min ? `<div class="alerte">Salaire trop bas : ${euroH(t)} pour ${esc(r.qualification)}, alors que le minimum de la convention HCR est de ${euroH(min)}. Corrige la fiche du salarié avant de faire signer.</div>` : '');
}
