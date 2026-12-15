// Dossier du salarié : la liste des documents à imprimer, faire signer et ranger, à l'embauche puis au départ.
// Chaque document passe de « à faire » à « imprimé » puis « signé / remis » (avec la date) ; le scan signé peut être joint
// (stockage privé, gérant et administrateurs seulement). Quand tout est en ordre, on valide le dossier ;
// valider le départ archive le salarié (il disparaît du planning, ses documents sont conservés).
//
// Textes : C. trav. R1221-34 et R1221-35 (informations à remettre, décret 2023-1004, modèles de l'arrêté du 3 juin 2024),
// L1221-10 et R1221-9 (DPAE), L1242-12 et L1242-13 (CDD écrit, remis sous 2 jours ouvrables), L3123-6 (temps partiel écrit),
// L1221-13 (registre du personnel), R4624-10 (visite d'information et de prévention), L5221-8 et R5221-41 (titre de travail),
// RGPD art. 13 (information du salarié), L911-7 CSS et D911-2 (mutuelle et dispenses), D1234-6 (certificat de travail),
// L1234-20 (solde de tout compte), R1234-9 (attestation France Travail), L911-8 CSS (portabilité), L3341-7 (épargne salariale).
import { db } from './data.js';
import { aVerifier, $, $$, esc, toast, modal, confirmer } from './ui.js';
import { today } from './dates.js';
import { CONFIG } from './config.js';
import { dateLongue, categorie } from './essai.js';
import { CONTRATS_REG, ouvrirFicheRegistre, ouvrirFicheAdmin, assistantDpae, manquantsRegistre } from './registre.js';
import { ouvrirContrats, salaireContrat } from './contrats.js';
import { libelleQualif, positionDe } from './hcr.js';
import { CONTINGENT_HCR } from './compteurs.js';

const STATUTS = { a_faire: 'À faire', imprime: 'Imprimé, à faire signer', signe: 'Signé / remis', non_concerne: 'Non concerné', auto: 'Fait' };
const nb = (x, d = 2) => Number(x || 0).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const v = (x, label) => x ? esc(x) : `<span class="a-remplir">${esc(label)}</span>`;
const nomComplet = (r, e) => [r?.prenoms || e.first_name, r?.nom || e.last_name].filter(Boolean).join(' ');
const estStage = r => r?.categorie === 'stagiaire' || r?.type_contrat === 'stage';

// ---------------------------------------------------------------- Liste des documents
// cond : le document concerne-t-il ce salarié ? auto : fait tout seul (d'après le registre) ; facultatif : « Non concerné » possible
export const DOCUMENTS = [
  // Embauche
  { code: 'dpae', phase: 'embauche', titre: 'Déclaration préalable à l\'embauche (DPAE)', quand: 'Avant la prise de poste (au plus tôt 8 jours avant)',
    pourquoi: 'Déclaration à l\'URSSAF. Remets au salarié une copie de l\'accusé de réception, sauf si son contrat écrit mentionne la DPAE.',
    cond: r => !estStage(r), auto: r => r?.dpae_date ? `Déclarée le ${dateLongue(r.dpae_date)}` : '', action: 'dpae', label: 'Ouvrir l\'aide DPAE' },
  { code: 'contrat', phase: 'embauche', titre: 'Contrat de travail signé (2 exemplaires)', quand: 'À l\'embauche ; un CDD est remis au plus tard dans les 2 jours ouvrables',
    pourquoi: 'Écrit obligatoire pour un CDD, un temps partiel, un apprentissage. La convention HCR demande aussi une lettre d\'engagement ou un contrat pour un CDI.',
    cond: r => !estStage(r), action: 'contrat', label: 'Préparer le contrat' },
  { code: 'convention_stage', phase: 'embauche', titre: 'Convention de stage signée (école, stagiaire, entreprise)', quand: 'Avant le début du stage',
    pourquoi: 'Fournie par l\'école. Le stagiaire est inscrit au registre du personnel.', cond: r => estStage(r) },
  { code: 'informations', phase: 'embauche', titre: 'Document d\'information sur la relation de travail', quand: 'Sous 7 jours pour l\'essentiel (identité, poste, date, durée, essai, salaire, horaires), sous 1 mois pour le reste',
    pourquoi: 'Les 14 informations de l\'article R1221-34. Inutile si le contrat signé les contient déjà toutes : coche alors « Non concerné ».',
    cond: r => !estStage(r), facultatif: true, action: 'imprimer', label: 'Imprimer le document', sujet: 'contrat' },
  { code: 'rgpd', phase: 'embauche', titre: 'Note d\'information sur ses données personnelles', quand: 'À l\'embauche',
    pourquoi: 'RGPD (art. 13) : à quoi servent ses données, qui les reçoit, combien de temps elles sont gardées, et ses droits.',
    action: 'imprimer', label: 'Imprimer la note' },
  { code: 'mutuelle', phase: 'embauche', titre: 'Mutuelle : notice remise et choix du salarié (adhésion ou dispense)', quand: 'À l\'embauche',
    pourquoi: 'La mutuelle d\'entreprise est obligatoire ; une dispense doit être demandée par écrit par le salarié, avec un justificatif.',
    cond: r => !estStage(r), action: 'imprimer', label: 'Imprimer le formulaire', sujet: 'mutuelle' },
  { code: 'titre', phase: 'embauche', titre: 'Copie du titre de séjour autorisant à travailler', quand: 'Avant l\'embauche : vérification auprès de la préfecture 2 jours ouvrables avant (sauf inscrit à France Travail)',
    pourquoi: 'Obligatoire pour un salarié hors Union européenne, EEE et Suisse. Garde la copie pendant toute la durée du contrat.',
    cond: r => !!r?.titre_type, action: 'registre', label: 'Voir la fiche du registre' },
  { code: 'visite', phase: 'embauche', titre: 'Visite d\'information et de prévention (santé au travail)', quand: 'Dans les 3 mois après la prise de poste ; avant pour un mineur ou un travailleur de nuit',
    pourquoi: 'À demander à ton service de santé au travail. Coche « Signé / remis » à la date de la visite (attestation reçue).', cond: r => !estStage(r) },
  { code: 'pieces', phase: 'embauche', titre: 'Pièces pour la paie : pièce d\'identité, n° de sécurité sociale, RIB', quand: 'À l\'embauche',
    pourquoi: 'Nécessaires à la DPAE et au bulletin de paie. Ne garde que ce qui est utile.', facultatif: true },
  { code: 'registre', phase: 'embauche', titre: 'Inscription au registre unique du personnel', quand: 'Dès l\'embauche',
    pourquoi: 'Rempli dans Schedule (fiche administrative). À conserver 5 ans après le départ.',
    auto: r => r && !manquantsRegistre(r).length ? 'Fiche complète' : '', action: 'registre', label: 'Compléter la fiche' },
  // Départ
  { code: 'certificat', phase: 'depart', titre: 'Certificat de travail', quand: 'Le dernier jour de travail',
    pourquoi: 'Dates d\'entrée et de sortie, emploi(s) occupé(s), maintien de la mutuelle et de la prévoyance (portabilité).',
    action: 'imprimer', label: 'Imprimer le certificat', sujet: 'courrier' },
  { code: 'solde', phase: 'depart', titre: 'Reçu pour solde de tout compte (2 exemplaires)', quand: 'Avec la dernière paie',
    pourquoi: 'Détail des sommes versées à la fin du contrat. Le salarié peut le contester pendant 6 mois après l\'avoir signé.',
    cond: r => !estStage(r), action: 'imprimer', label: 'Imprimer le reçu', sujet: 'paie' },
  { code: 'bulletin_fin', phase: 'depart', titre: 'Dernier bulletin de paie (indemnités de fin de contrat)', quand: 'Avec le solde de tout compte',
    pourquoi: 'Congés payés non pris, indemnité de fin de CDD (10 %) s\'il y a lieu, préavis, indemnité de rupture : à faire calculer par l\'expert-comptable.',
    cond: r => !estStage(r) },
  { code: 'france_travail', phase: 'depart', titre: 'Attestation employeur pour France Travail', quand: 'À la fin du contrat',
    pourquoi: 'Faite en ligne (déclaration sociale nominative ou site de France Travail), puis remise au salarié.', cond: r => !estStage(r) },
  { code: 'attestation_stage', phase: 'depart', titre: 'Attestation de fin de stage', quand: 'À la fin du stage',
    pourquoi: 'Durée du stage et, s\'il y a lieu, montant de la gratification versée.', cond: r => estStage(r) },
  { code: 'epargne', phase: 'depart', titre: 'État récapitulatif de l\'épargne salariale', quand: 'Au départ',
    pourquoi: 'Seulement si l\'entreprise a un plan d\'épargne salariale (intéressement, participation, PEE). Sinon : « Non concerné ».',
    cond: r => !estStage(r), facultatif: true },
  { code: 'registre_sortie', phase: 'depart', titre: 'Date de sortie inscrite au registre du personnel', quand: 'Au départ',
    pourquoi: 'Le registre et le dossier sont conservés 5 ans après le départ.', auto: r => r?.date_sortie ? `Sortie le ${dateLongue(r.date_sortie)}` : '', action: 'registre', label: 'Inscrire la date de sortie' },
];

const etatDoc = (doc, r, ligne) => {
  const auto = doc.auto?.(r);
  if (ligne?.statut && ligne.statut !== 'a_faire') return ligne.statut;
  return auto ? 'auto' : 'a_faire';
};
export const documentsDe = (phase, r) => DOCUMENTS.filter(d => d.phase === phase && (!d.cond || d.cond(r)));
const fait = s => s === 'signe' || s === 'non_concerne' || s === 'auto';

// Résumé pour le bouton de la fiche : « 4/9 »
export function avancement(phase, r, lignes) {
  const docs = documentsDe(phase, r);
  return { faits: docs.filter(d => fait(etatDoc(d, r, lignes.find(l => l.code === d.code)))).length, total: docs.length };
}

// ---------------------------------------------------------------- Fenêtre « Documents »
export async function ouvrirDossier(e, { onChange } = {}) {
  let r, dossier, employeur = {};
  const charger = async () => {
    const [reg, dos, emp] = await Promise.all([db.registre(), db.dossier(e.id), db.employeur().catch(() => ({}))]);
    r = reg.filter(x => x.employee_id === e.id).sort((a, b) => (b.date_entree + b.created_at).localeCompare(a.date_entree + a.created_at))[0] || null;
    dossier = dos; employeur = emp;
  };
  try { await charger(); } catch (err) { return toast(err.message); }
  let phase = r?.date_sortie || !e.active ? 'depart' : 'embauche';
  let change = false;

  const ligneDe = code => dossier.docs.find(l => l.code === code);
  const carte = doc => {
    const l = ligneDe(doc.code), st = etatDoc(doc, r, l), auto = doc.auto?.(r);
    return `<li class="dos-ligne st-${st}" data-code="${doc.code}">
      <div class="dos-tete"><span class="dos-coche" aria-hidden="true">${fait(st) ? '✅' : st === 'imprime' ? '🖨️' : '⬜'}</span>
        <div><strong>${esc(doc.titre)}</strong><div class="small muted">⏱ ${esc(doc.quand)}</div></div></div>
      <p class="small">${esc(doc.pourquoi)}</p>
      <p class="small dos-etat"><span class="pastille-st">${STATUTS[st]}</span>
        ${st === 'signe' && l?.signe_le ? ` le ${dateLongue(l.signe_le)}` : ''}${st === 'auto' && auto ? ` · ${esc(auto)}` : ''}
        ${l?.maj_par && st !== 'auto' && st !== 'a_faire' ? ` <span class="muted">(${esc(l.maj_par)})</span>` : ''}
        ${l?.fichier ? ` · <a href="#" data-voir="${doc.code}">📎 ${esc(l.fichier_nom || 'document signé')}</a>` : ''}</p>
      <div class="dos-actions">
        ${doc.action ? `<button type="button" class="btn petit ${st === 'a_faire' ? 'primary' : ''}" data-faire="${doc.code}">${doc.action === 'imprimer' ? '🖨️ ' : ''}${esc(doc.label)}</button>` : ''}
        ${st !== 'signe' ? `<button type="button" class="btn petit" data-signe="${doc.code}">✓ Signé / remis</button>` : `<button type="button" class="btn petit" data-annuler="${doc.code}">Annuler</button>`}
        <label class="btn petit dos-scan">📎 Joindre le scan<input type="file" accept="application/pdf,image/*" data-scan="${doc.code}" hidden></label>
        ${doc.facultatif && st !== 'non_concerne' ? `<button type="button" class="btn petit ghost" data-nc="${doc.code}">Non concerné</button>` : ''}
        ${st === 'non_concerne' ? `<button type="button" class="btn petit ghost" data-annuler="${doc.code}">Annuler « non concerné »</button>` : ''}
      </div></li>`;
  };
  const corps = () => {
    const docs = documentsDe(phase, r), a = avancement(phase, r, dossier.docs), complet = a.faits === a.total;
    const valide = phase === 'embauche' ? dossier.etat.embauche_valide_le : dossier.etat.depart_valide_le;
    const qui = phase === 'embauche' ? dossier.etat.embauche_valide_par : dossier.etat.depart_valide_par;
    return `<div class="seg-ctrl dos-onglets" role="tablist">
        <button type="button" role="tab" class="${phase === 'embauche' ? 'on' : ''}" data-phase="embauche">📥 Embauche ${badgeAv(avancement('embauche', r, dossier.docs))}</button>
        <button type="button" role="tab" class="${phase === 'depart' ? 'on' : ''}" data-phase="depart">📤 Départ ${badgeAv(avancement('depart', r, dossier.docs))}</button>
      </div>
      ${!r ? `<p class="dos-alerte">La fiche administrative (registre du personnel) n'est pas encore remplie : les documents seront pré-remplis avec ses informations. <button type="button" class="btn petit" data-fiche>Remplir la fiche</button></p>` : ''}
      ${aVerifier(phase === 'embauche' ? 'contrat' : 'courrier')}
      <div class="dos-progression"><div style="width:${a.total ? Math.round(100 * a.faits / a.total) : 0}%"></div></div>
      <p class="small"><strong>${a.faits} sur ${a.total}</strong> en ordre. Imprime, fais signer, puis coche « Signé / remis ». Tu peux joindre le scan ou la photo du document signé : il est rangé dans le dossier, visible seulement par toi et les administrateurs.</p>
      <ul class="dos-liste">${docs.map(carte).join('')}</ul>
      <div class="dos-valider">
        ${valide ? `<p>✅ <strong>Dossier ${phase === 'embauche' ? 'd\'embauche' : 'de départ'} validé</strong> le ${new Date(valide).toLocaleDateString('fr-FR')}${qui ? ` par ${esc(qui)}` : ''}${phase === 'depart' ? ' · salarié archivé' : ''}.</p>
          <button type="button" class="btn petit ghost" data-devalider>Rouvrir le dossier</button>`
        : `<button type="button" class="btn ${complet ? 'primary' : ''}" data-valider ${complet ? '' : 'disabled'}>${phase === 'embauche' ? '✅ Valider le dossier d\'embauche' : '📦 Valider le départ et archiver le salarié'}</button>
          ${complet ? '' : `<p class="small muted">Possible quand tous les documents sont signés / remis (ou « non concernés »).</p>`}`}
      </div>
      <p class="muted small">À conserver : le dossier, les contrats et le registre 5 ans après le départ ; les bulletins de paie 5 ans. Les documents de Schedule sont des modèles à faire contrôler.</p>`;
  };
  const badgeAv = a => `<span class="dos-badge ${a.faits === a.total ? 'ok' : ''}">${a.faits}/${a.total}</span>`;

  await modal({
    titre: `📂 Documents · ${e.first_name} ${e.last_name || ''}`,
    sousTitre: `${r ? `${esc(CONTRATS_REG[r.type_contrat] || r.type_contrat || '')}${r.date_entree ? ` · entré(e) le ${dateLongue(r.date_entree)}` : ''}${r.date_sortie ? ` · sortie le ${dateLongue(r.date_sortie)}` : ''}` : ''}${e.active ? '' : ' · <strong>archivé(e)</strong>'}`,
    large: true,
    corps: '<div id="dossier-corps"></div>',
    actions: [{ spacer: true }, { label: 'Fermer', value: 'ok' }],
    onOpen: f => {
      const zone = $('#dossier-corps', f);
      const dessiner = () => { zone.innerHTML = corps(); brancher(); };
      const recharger = async () => { try { await charger(); } catch (err) { toast(err.message); } dessiner(); };
      const maj = async (code, champs) => {
        const doc = DOCUMENTS.find(d => d.code === code);
        try { await db.dossierMaj(e.id, code, doc.phase, champs); change = true; await recharger(); } catch (err) { toast(err.message); }
      };
      const brancher = () => {
        $$('[data-phase]', zone).forEach(b => b.addEventListener('click', () => { phase = b.dataset.phase; dessiner(); }));
        $('[data-fiche]', zone)?.addEventListener('click', async () => { await ouvrirFicheAdmin(e); await recharger(); });
        $$('[data-faire]', zone).forEach(b => b.addEventListener('click', async () => {
          const doc = DOCUMENTS.find(d => d.code === b.dataset.faire);
          if (doc.action === 'imprimer') {
            imprimerDocument(doc.code, r, e, employeur);
            if (etatDoc(doc, r, ligneDe(doc.code)) === 'a_faire') await maj(doc.code, { statut: 'imprime', imprime_le: new Date().toISOString() });
          } else if (doc.action === 'contrat') {
            if (!r) return toast('Remplis d\'abord la fiche administrative.');
            await ouvrirContrats(r);
          } else if (doc.action === 'dpae') {
            if (!r) return toast('Remplis d\'abord la fiche administrative.');
            await assistantDpae(r); await recharger();
          } else if (doc.action === 'registre') {
            if (r) await ouvrirFicheRegistre(r, { titre: `Fiche administrative · ${e.first_name}` }); else await ouvrirFicheAdmin(e);
            await recharger();
          }
        }));
        $$('[data-signe]', zone).forEach(b => b.addEventListener('click', async () => {
          const { action, form } = await modal({
            titre: 'Document signé / remis',
            corps: `<p>${esc(DOCUMENTS.find(d => d.code === b.dataset.signe).titre)}</p><label>Date de signature ou de remise<input type="date" name="date" value="${today()}" max="${today()}" required></label>`,
            actions: [{ label: 'Annuler', value: 'cancel', submit: false }, { spacer: true }, { label: 'Enregistrer', value: 'ok', cls: 'primary' }],
          });
          if (action === 'ok') await maj(b.dataset.signe, { statut: 'signe', signe_le: form.date.value });
        }));
        $$('[data-annuler]', zone).forEach(b => b.addEventListener('click', () => maj(b.dataset.annuler, { statut: 'a_faire', signe_le: null })));
        $$('[data-nc]', zone).forEach(b => b.addEventListener('click', () => maj(b.dataset.nc, { statut: 'non_concerne' })));
        $$('[data-scan]', zone).forEach(i => i.addEventListener('change', async () => {
          const fichier = i.files?.[0]; if (!fichier) return;
          const doc = DOCUMENTS.find(d => d.code === i.dataset.scan);
          try {
            await db.dossierDeposer(e.id, doc.code, doc.phase, fichier);
            change = true; toast('Document rangé dans le dossier.');
            await recharger();
          } catch (err) { toast(err.message); }
        }));
        $$('[data-voir]', zone).forEach(a => a.addEventListener('click', async ev => {
          ev.preventDefault();
          const l = ligneDe(a.dataset.voir);
          try { window.open(await db.dossierLien(l.fichier, l.fichier_nom), '_blank', 'noopener'); } catch (err) { toast(err.message); }
        }));
        $('[data-valider]', zone)?.addEventListener('click', async () => {
          if (phase === 'depart' && !await confirmer(`Archiver ${esc(e.first_name)} ?`,
            'Le salarié n\'apparaîtra plus dans le planning ni à la pointeuse et ne pourra plus se connecter. Son dossier, ses documents et le registre sont conservés (5 ans après le départ).', 'Valider et archiver')) return;
          try { await db.dossierValider(e.id, phase, true); change = true; if (phase === 'depart') e.active = false; toast(phase === 'depart' ? 'Départ validé : salarié archivé.' : 'Dossier d\'embauche validé.'); await recharger(); }
          catch (err) { toast(err.message); }
        });
        $('[data-devalider]', zone)?.addEventListener('click', async () => {
          try { await db.dossierValider(e.id, phase, false); change = true; await recharger(); } catch (err) { toast(err.message); }
        });
      };
      dessiner();
    },
  });
  if (change) onChange?.();
}

// ---------------------------------------------------------------- Documents imprimés (modèles pré-remplis)
function imprimerDocument(code, r, e, emp) {
  const html = { informations: ficheInformations, rgpd: noteRgpd, mutuelle: formulaireMutuelle, certificat: certificatTravail, solde: soldeToutCompte }[code](r || {}, e, emp || {});
  $('#print').innerHTML = `<div class="doc-contrat"><p class="note-modele"><strong>Modèle préparé avec Schedule, à faire contrôler</strong> par l'expert-comptable ou un juriste en droit social avant remise. Une fois vérifié, tu peux le réimprimer sans cette mention en le recopiant sur ton papier à en-tête.</p>${html}</div>`;
  const page = document.createElement('style');
  page.textContent = '@media print { @page { size: A4 portrait; margin: 18mm 18mm 16mm; } }';
  document.head.appendChild(page);
  const fini = () => { page.remove(); window.removeEventListener('afterprint', fini); };
  window.addEventListener('afterprint', fini);
  window.print();
}

const enTete = emp => `<p class="petit">${v(emp.raison_sociale || CONFIG.etablissement, 'raison sociale')}<br>${v(emp.adresse, 'adresse de l\'établissement')}${emp.siret ? `<br>SIRET ${esc(emp.siret)}` : ''}${emp.code_ape ? ` · APE ${esc(emp.code_ape)}` : ''}</p>`;
const signatures = (gauche = 'L\'employeur', droite = 'Le salarié (date et signature)') => `<div class="signatures"><div>${gauche}</div><div>${droite}</div></div>`;
const faitA = emp => `<p>Fait à ${v(emp.ville, 'ville')}, le ${dateLongue(today())}.</p>`;

function ficheInformations(r, e, emp) {
  const { h, t, d } = salaireContrat(e);
  const pos = positionDe(r.qualification);
  const cat = { employe: 'employé', maitrise: 'agent de maîtrise', cadre: 'cadre' }[categorie(r.qualification)] || '';
  const cdd = ['CDD', 'CDD_usage'].includes(r.type_contrat);
  return `<h1>Informations sur la relation de travail</h1>
    <p class="centre">Article R1221-34 du Code du travail</p>
    ${enTete(emp)}
    <h2>1. Les parties</h2>
    <p>Employeur : ${v(emp.raison_sociale || CONFIG.etablissement, 'raison sociale')}, ${v(emp.adresse, 'adresse')}, représenté par ${v(emp.representant, 'nom du représentant')}${emp.representant_qualite ? `, ${esc(emp.representant_qualite)}` : ''}.<br>
    Salarié(e) : ${v(nomComplet(r, e), 'nom et prénoms')}, demeurant ${v(r.adresse, 'adresse')}.</p>
    <h2>2. Lieu de travail</h2><p>${v(emp.adresse, 'adresse de l\'établissement')}${r.lieu_presence ? ` (${esc(r.lieu_presence)})` : ''}.</p>
    <h2>3. Emploi</h2><p>${v(r.emploi, 'intitulé du poste')}${pos ? ` · ${esc(libelleQualif(pos))}` : ''}${cat ? ` · catégorie ${cat}` : ''}.</p>
    <h2>4. Date d'embauche</h2><p>${r.date_entree ? dateLongue(r.date_entree) : v('', 'date')}.</p>
    <h2>5. Durée du contrat</h2><p>${esc(CONTRATS_REG[r.type_contrat] || r.type_contrat || 'Contrat à durée indéterminée')}${cdd ? ` jusqu'au ${r.date_fin_prevue ? dateLongue(r.date_fin_prevue) : v('', 'date de fin')}${r.motif_cdd ? ` (motif : ${esc(r.motif_cdd)})` : ''}` : ''}.</p>
    <h2>6. Travail temporaire</h2><p>Non concerné (salarié embauché directement par l'entreprise).</p>
    <h2>7. Période d'essai</h2><p>${r.periode_essai ? `${esc(r.periode_essai)}${r.essai_fin ? `, jusqu'au ${dateLongue(r.essai_fin)}` : ''}${r.essai_renouvelable ? ', renouvelable une fois par écrit avec l\'accord du salarié' : ''}` : 'Aucune.'}</p>
    <h2>8. Formation</h2><p>Le salarié bénéficie de la formation assurée par l'employeur pour l'adaptation à son poste et le maintien de sa capacité à occuper un emploi (art. L6321-1), et de son compte personnel de formation (moncompteformation.gouv.fr).</p>
    <h2>9. Congés payés</h2><p>2,5 jours ouvrables par mois de travail effectif, soit 30 jours ouvrables (5 semaines) par an (art. L3141-3), selon les règles de la convention collective HCR.</p>
    <h2>10. Fin du contrat</h2><p>En cas de rupture, l'employeur et le salarié respectent les procédures prévues par la loi (démission, licenciement avec entretien préalable et lettre motivée, rupture conventionnelle, fin de CDD) et les préavis de la convention collective HCR. Un licenciement peut être contesté dans un délai de 12 mois (art. L1471-1).</p>
    <h2>11. Rémunération</h2><p>${t ? `Salaire de base brut : ${nb(t)} € de l'heure${d?.brut ? `, soit ${nb(d.brut)} € brut par mois` : ''}` : v('', 'salaire brut')}. Heures supplémentaires majorées selon la convention HCR : 10 % de la 36<sup>e</sup> à la 39<sup>e</sup> heure, 20 % de la 40<sup>e</sup> à la 43<sup>e</sup>, 50 % au-delà. Avantage nourriture (repas) ou indemnité compensatrice selon la convention. Paiement mensuel, par virement, à la fin de chaque mois, avec un bulletin de paie.</p>
    <h2>12. Durée du travail</h2><p>${h ? `${nb(h, h % 1 ? 2 : 0)} heures par semaine` : v('', 'heures par semaine')}${r.temps_partiel ? ' (temps partiel)' : ''}${r.repartition_horaires ? ` · Répartition : ${esc(r.repartition_horaires)}` : ''}. Horaires communiqués par le planning. Heures supplémentaires (ou complémentaires à temps partiel) à la demande de l'employeur, dans la limite du contingent annuel de ${CONTINGENT_HCR / 60} heures prévu par la convention HCR.</p>
    <h2>13. Convention collective</h2><p>Convention collective nationale des hôtels, cafés, restaurants (HCR) du 30 avril 1997, IDCC 1979, et ses avenants.</p>
    <h2>14. Protection sociale</h2><p>Cotisations sociales versées à l'URSSAF ${v(emp.urssaf, 'URSSAF')}. Retraite complémentaire : ${v(emp.retraite_complementaire, 'caisse de retraite')}. Prévoyance : ${v(emp.prevoyance, 'organisme de prévoyance')}. Mutuelle (frais de santé) : ${v(emp.mutuelle, 'organisme de mutuelle')}. Sans condition d'ancienneté, sauf mention contraire des contrats.</p>
    <p class="petit">Les informations 8 à 10, 12 (en partie) et 14 peuvent renvoyer aux textes applicables (art. R1221-35). Remis le ____________ au salarié, qui en reçoit un exemplaire.</p>
    ${faitA(emp)}${signatures()}`;
}

function noteRgpd(r, e, emp) {
  return `<h1>Vos données personnelles</h1>
    <p class="centre">Note d'information du salarié (règlement européen RGPD, article 13)</p>
    ${enTete(emp)}
    <p>${v(nomComplet(r, e), 'nom du salarié')}, votre employeur ${v(emp.raison_sociale || CONFIG.etablissement, 'raison sociale')} (responsable du traitement) utilise vos données personnelles pour les raisons suivantes.</p>
    <h2>À quoi servent vos données</h2>
    <p>Gestion de votre contrat et de votre paie ; déclarations obligatoires (DPAE, déclaration sociale nominative, registre du personnel) ; planning, pointage et décompte du temps de travail (application Schedule : pointage sans géolocalisation ni photo) ; santé au travail ; mutuelle et prévoyance.</p>
    <h2>Sur quelle base</h2><p>L'exécution de votre contrat de travail et les obligations légales de l'employeur (Code du travail, Code de la sécurité sociale).</p>
    <h2>Qui les reçoit</h2><p>Les personnes chargées du personnel dans l'établissement ; l'expert-comptable (paie) ; l'URSSAF et les organismes sociaux ; la mutuelle et la prévoyance ; le service de santé au travail ; le prestataire qui héberge l'application (serveurs dans l'Union européenne). Vos données ne sont ni vendues ni utilisées pour de la publicité.</p>
    <h2>Combien de temps</h2><p>Dossier du personnel, registre et bulletins de paie : 5 ans après votre départ. Décomptes des heures : au moins 1 an. Pièces justificatives de la paie : selon les durées fixées par la loi.</p>
    <h2>Vos droits</h2><p>Vous pouvez demander à voir vos données, les faire corriger, en demander l'effacement ou la limitation quand la loi le permet, vous opposer à certains usages, et obtenir une copie de celles que vous avez fournies. Contact : ${v(emp.representant, 'nom du responsable')}${emp.adresse ? `, ${esc(emp.adresse)}` : ''}. Vous pouvez aussi saisir la CNIL (www.cnil.fr).</p>
    <p>Je reconnais avoir reçu cette note d'information.</p>
    ${faitA(emp)}${signatures('L\'employeur', 'Le salarié (date et signature)')}`;
}

function formulaireMutuelle(r, e, emp) {
  const coche = t => `<p class="case">☐ ${t}</p>`;
  return `<h1>Mutuelle d'entreprise</h1>
    <p class="centre">Remise de la notice et choix du salarié</p>
    ${enTete(emp)}
    <p>Je soussigné(e) ${v(nomComplet(r, e), 'nom et prénoms')} reconnais avoir reçu la notice d'information du contrat collectif de frais de santé souscrit auprès de ${v(emp.mutuelle, 'organisme')}.</p>
    ${coche('<strong>J\'adhère</strong> au contrat collectif obligatoire de l\'entreprise.')}
    ${coche('<strong>Je demande à être dispensé(e)</strong> d\'adhésion pour le motif suivant (je joins le justificatif et je préviendrai l\'employeur si ma situation change) :')}
    <div class="retrait">
      ${coche('CDD ou contrat de mission de moins de 12 mois.')}
      ${coche('CDD ou contrat de mission d\'au moins 12 mois, avec une couverture individuelle (justificatif).')}
      ${coche('Temps partiel ou apprentissage : ma part de cotisation atteint au moins 10 % de mon salaire brut.')}
      ${coche('Bénéficiaire de la complémentaire santé solidaire (C2S).')}
      ${coche('Couvert(e) par une assurance individuelle frais de santé au moment de l\'embauche, jusqu\'à son échéance.')}
      ${coche('Couvert(e) par un autre contrat collectif obligatoire, y compris comme ayant droit (conjoint, parent) : attestation jointe.')}
      ${coche('Plusieurs employeurs : déjà couvert(e) par le contrat d\'un autre employeur.')}
      ${coche('Contrat de 3 mois au plus : je demande le « versement santé » à la place de l\'adhésion.')}
    </div>
    <p class="petit">La dispense est à l'initiative du salarié et ne vaut que si elle correspond à un cas prévu par la loi (art. L911-7 et D911-2 du Code de la sécurité sociale) ou par l'acte qui a mis en place la mutuelle. Sans demande écrite et justificatif, l'adhésion est obligatoire.</p>
    ${faitA(emp)}${signatures('L\'employeur (remise de la notice)', 'Le salarié (date et signature)')}`;
}

function certificatTravail(r, e, emp) {
  const sexeF = r.sexe === 'F';
  return `<h1>Certificat de travail</h1>
    ${enTete(emp)}
    <p>Je soussigné(e) ${v(emp.representant, 'nom du représentant')}${emp.representant_qualite ? `, ${esc(emp.representant_qualite)}` : ''}, agissant pour ${v(emp.raison_sociale || CONFIG.etablissement, 'raison sociale')}, certifie que :</p>
    <p class="centre"><strong>${v(nomComplet(r, e), 'nom et prénoms')}</strong>${r.adresse ? `<br>demeurant ${esc(r.adresse)}` : ''}</p>
    <p>a été ${sexeF ? 'employée' : r.sexe === 'M' ? 'employé' : 'employé(e)'} dans notre entreprise du <strong>${r.date_entree ? dateLongue(r.date_entree) : v('', 'date d\'entrée')}</strong> au <strong>${r.date_sortie ? dateLongue(r.date_sortie) : v('', 'date de sortie')}</strong> inclus,
    en qualité de <strong>${v(r.emploi, 'emploi occupé')}</strong>${positionDe(r.qualification) ? ` (${esc(libelleQualif(positionDe(r.qualification)))})` : ''}.</p>
    <p class="petit">Si plusieurs emplois ont été occupés, indiquer chacun avec ses dates : ____________________________________________</p>
    <h2>Maintien de la mutuelle et de la prévoyance (portabilité)</h2>
    <p>${sexeF ? 'L\'intéressée' : 'L\'intéressé(e)'} peut bénéficier gratuitement du maintien des garanties frais de santé (${v(emp.mutuelle, 'organisme')}) et prévoyance (${v(emp.prevoyance, 'organisme')}) pendant une durée égale à celle de son dernier contrat, dans la limite de 12 mois, dès lors qu'${sexeF ? 'elle' : 'il'} est pris(e) en charge par l'assurance chômage (art. L911-8 du Code de la sécurité sociale).</p>
    <p>Le présent certificat est délivré pour servir et valoir ce que de droit.</p>
    ${faitA(emp)}${signatures('L\'employeur (signature et cachet)', '')}`;
}

function soldeToutCompte(r, e, emp) {
  const ligne = l => `<tr><td>${l}</td><td class="montant">__________ €</td></tr>`;
  return `<h1>Reçu pour solde de tout compte</h1>
    ${enTete(emp)}
    <p>Je soussigné(e) <strong>${v(nomComplet(r, e), 'nom et prénoms')}</strong>, ${v(r.emploi, 'emploi')}, salarié(e) de ${v(emp.raison_sociale || CONFIG.etablissement, 'raison sociale')} du ${r.date_entree ? dateLongue(r.date_entree) : v('', 'date d\'entrée')} au ${r.date_sortie ? dateLongue(r.date_sortie) : v('', 'date de sortie')},
    reconnais avoir reçu la somme totale de <strong>__________ €</strong> (net), versée par ${v('', 'virement / chèque n°')}, pour solde de tout compte, en paiement des sommes suivantes :</p>
    <table class="tableau">${ligne('Salaire du dernier mois')}${ligne('Indemnité compensatrice de congés payés')}${ligne('Indemnité de fin de contrat (CDD, 10 %)')}${ligne('Indemnité compensatrice de préavis')}${ligne('Indemnité de licenciement ou de rupture conventionnelle')}${ligne('Autres (heures supplémentaires, primes, avantages nourriture…)')}<tr><th>Total net</th><th class="montant">__________ €</th></tr></table>
    <p class="petit">Les montants sont ceux du dernier bulletin de paie établi par l'expert-comptable. Ce reçu est établi en deux exemplaires, dont un est remis au salarié. Il peut être dénoncé dans les six mois qui suivent sa signature, délai au-delà duquel il devient libératoire pour l'employeur pour les sommes qui y sont mentionnées (art. L1234-20 du Code du travail).</p>
    ${faitA(emp)}${signatures('L\'employeur', 'Le salarié : « Pour solde de tout compte », date et signature')}`;
}
