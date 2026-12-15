// Mutuelle d'entreprise (complémentaire santé collective obligatoire) : contrat de l'établissement
// et situation de chaque salarié (affilié seul ou en famille, dispensé, versement santé).
// Administrateurs uniquement. Textes : C. sécu. soc. L911-7, L911-7-1, D911-2 à D911-8 ; régime frais de santé HCR.
import { db } from './data.js';
import { aVerifier, $, $$, esc, toast, modal } from './ui.js';
import { today } from './dates.js';
import { STATUTS_MUTUELLE, MOTIFS_DISPENSE, JUSTIF_ANNUEL, cotisationMutuelle, mutuelleRenseignee, euros } from './salaire.js';

const nom = e => `${e.first_name} ${e.last_name || ''}`.trim();
const dateFr = d => d ? new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR') : '';
const unAn = d => { const x = new Date(`${d}T12:00:00`); x.setFullYear(x.getFullYear() + 1); return x.toISOString().slice(0, 10); };

// Points à régler pour un salarié (affichés dans la carte et la fenêtre)
export function pointsMutuelle(e, ms, m) {
  const p = [];
  const s = ms?.statut || 'a_definir';
  if (s === 'a_definir') p.push('situation à définir (affilié ou dispensé)');
  if (s === 'dispense') {
    if (!ms.motif) p.push('motif de dispense manquant');
    if (!ms.demande_le) p.push('demande écrite de dispense à obtenir');
    if (!ms.justificatif_le && ms.motif !== 'presence_avant_mise_en_place') p.push('justificatif manquant');
    else if (JUSTIF_ANNUEL.includes(ms.motif) && ms.justificatif_le && unAn(ms.justificatif_le) < today()) p.push('justificatif à redemander (plus d\'un an)');
    if (ms.fin && ms.fin < today()) p.push(`dispense terminée le ${dateFr(ms.fin)} : à affilier`);
    if (ms.motif === 'temps_partiel_10' && mutuelleRenseignee(m)) {
      const c = cotisationMutuelle(m, { statut: 'isole' }), brut = Number(e.salaire_brut) || 0;
      if (brut && c.salarie < brut * 0.1) p.push(`sa part (${euros(c.salarie)}) ne dépasse pas 10 % de son salaire : dispense non valable`);
    }
  }
  if (s === 'versement_sante' && !['CDD', 'extra'].includes(e.contract)) p.push('versement santé réservé aux CDD et contrats courts');
  return p;
}

// Carte « Mutuelle » des Réglages
export async function carteMutuelle(el, employes) {
  const [m, liste] = await Promise.all([db.mutuelle(), db.mutuelleSalaries()]);
  if (m === null) {
    el.innerHTML = '<h3>🩺 Mutuelle d\'entreprise</h3><p class="small alerte">Pour utiliser cette partie, exécute d\'abord le script <strong>supabase/v20.sql</strong> dans Supabase (SQL Editor).</p>';
    return;
  }
  const actifs = employes.filter(e => e.active);
  const msDe = e => liste.find(x => x.employee_id === e.id);
  const compte = st => actifs.filter(e => (msDe(e)?.statut || 'a_definir') === st).length;
  const aRegler = actifs.filter(e => pointsMutuelle(e, msDe(e), m).length);
  const c = cotisationMutuelle(m, { statut: 'isole' });
  el.innerHTML = `<h3>🩺 Mutuelle d'entreprise</h3>${aVerifier('mutuelle')}
    ${mutuelleRenseignee(m)
      ? `<p class="small"><strong>${esc(m.organisme || 'Organisme non indiqué')}</strong>${m.contrat ? ` · contrat ${esc(m.contrat)}` : ''} · ${euros(c.total)} par mois et par salarié, dont ${euros(c.employeur)} payés par l'employeur (${Number(m.part_employeur)} %) et ${euros(c.salarie)} par le salarié.</p>
         <p class="small">${compte('isole') + compte('famille')} affilié(s) · ${compte('dispense')} dispensé(s) · ${compte('versement_sante')} versement(s) santé${compte('a_definir') ? ` · <strong>${compte('a_definir')} à définir</strong>` : ''}</p>
         ${aRegler.length ? `<p class="small alerte">À régler : ${aRegler.map(e => `<strong>${esc(nom(e))}</strong> (${esc(pointsMutuelle(e, msDe(e), m).join(', '))})`).join(' · ')}</p>` : '<p class="small ok-msg">✓ Tout le monde est en règle.</p>'}`
      : '<p class="small">Obligatoire pour tous les salariés depuis 2016 : l\'employeur en paie au moins la moitié. Renseigne ton contrat pour que les fiches de paie préparées en tiennent compte.</p>'}
    <button class="btn primary" id="btn-mutuelle">${mutuelleRenseignee(m) ? 'Gérer la mutuelle' : 'Renseigner la mutuelle'}</button>`;
  $('#btn-mutuelle', el).addEventListener('click', async () => { if (await ouvrirMutuelle(employes, m, liste)) carteMutuelle(el, employes); });
}

// Fenêtre : contrat + situation de chaque salarié
export async function ouvrirMutuelle(employes, m, liste) {
  const actifs = employes.filter(e => e.active);
  const msDe = e => liste.find(x => x.employee_id === e.id) || { employee_id: e.id, statut: 'a_definir', motif: '' };
  const opt = (obj, val, vide) => `${vide ? `<option value="">${vide}</option>` : ''}${Object.entries(obj).map(([k, l]) => `<option value="${k}" ${val === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}`;
  const ligne = e => { const ms = msDe(e); return `<div class="mut-salarie" data-emp="${e.id}">
      <div class="mut-tete"><strong>${esc(nom(e))}</strong> <span class="muted small">${esc(e.contract)}${Number(e.weekly_hours) ? ` · ${Number(e.weekly_hours)} h` : ''}</span></div>
      <div class="row"><label>Situation<select name="statut-${e.id}">${opt(STATUTS_MUTUELLE, ms.statut)}</select></label>
        <label class="mut-disp">Motif de dispense<select name="motif-${e.id}">${opt(MOTIFS_DISPENSE, ms.motif, '— Choisir —')}</select></label></div>
      <div class="row mut-disp"><label>Demande écrite reçue le<input type="date" name="demande-${e.id}" value="${ms.demande_le || ''}"></label>
        <label>Justificatif reçu le<input type="date" name="justif-${e.id}" value="${ms.justificatif_le || ''}"></label>
        <label>Fin de la dispense<input type="date" name="fin-${e.id}" value="${ms.fin || ''}"></label></div>
      <p class="small mut-info"></p></div>`; };
  const { action, form } = await modal({
    titre: 'Mutuelle d\'entreprise',
    sousTitre: 'Complémentaire santé collective et obligatoire (régime frais de santé de la convention HCR).',
    large: true,
    corps: `
      <h4 class="sous-titre">Contrat de l'établissement</h4>
      <div class="row"><label>Organisme<input name="organisme" maxlength="120" value="${esc(m.organisme || '')}" placeholder="ex. Malakoff Humanis, Klesia…"></label>
        <label>N° de contrat<input name="contrat" maxlength="80" value="${esc(m.contrat || '')}"></label></div>
      <div class="row"><label>Cotisation exprimée<select name="mode"><option value="euros" ${m.mode !== 'pmss' ? 'selected' : ''}>en euros par mois</option><option value="pmss" ${m.mode === 'pmss' ? 'selected' : ''}>en % du plafond de la Sécurité sociale (PMSS)</option></select></label>
        <label id="lbl-pmss">Plafond mensuel de la Sécurité sociale (€)<input type="number" name="pmss" min="0" max="20000" step="0.01" value="${Number(m.pmss ?? 4005)}"></label></div>
      <div class="row"><label><span id="lib-isole">Cotisation salarié seul</span><input type="number" name="cotisation_isole" min="0" max="2000" step="0.001" value="${Number(m.cotisation_isole) || ''}"></label>
        <label><span id="lib-famille">Cotisation avec la famille (total)</span><input type="number" name="cotisation_famille" min="0" max="2000" step="0.001" value="${Number(m.cotisation_famille) || ''}"></label>
        <label>Part payée par l'employeur (%)<input type="number" name="part_employeur" min="50" max="100" step="1" value="${Number(m.part_employeur ?? 50)}"></label></div>
      <label class="check"><input type="checkbox" name="employeur_famille" ${m.employeur_famille ? 'checked' : ''}> L'employeur paie aussi sa part sur l'option famille</label>
      <p class="small" id="mut-resume"></p>
      <p class="muted small">Les montants sont sur ton contrat ou ton appel de cotisation. L'employeur doit payer au moins 50 % de la cotisation du salarié seul (art. L911-7). Plafond de la Sécurité sociale 2026 : 4 005 € par mois (vérifie chaque 1er janvier).</p>
      <h4 class="sous-titre">Salariés</h4>
      ${actifs.map(ligne).join('') || '<p class="muted">Aucun salarié actif.</p>'}
      <details class="small"><summary>Les règles des dispenses</summary>
        <ul><li>Chaque salarié est affilié dès son embauche, sauf s'il demande <strong>par écrit</strong> à être dispensé, pour un des motifs prévus par la loi ou le régime HCR, et fournit un justificatif.</li>
          <li>Sans demande écrite, la dispense n'est pas valable : en cas de contrôle Urssaf, la part employeur peut être réintégrée dans les cotisations.</li>
          <li>Couverture par le conjoint, un autre employeur, un CDD long ou la C2S : redemande le justificatif chaque année.</li>
          <li>Contrat court (CDD ou mission de 3 mois au plus) déjà couvert par une mutuelle responsable : il peut demander le « versement santé » à la place (part employeur × 125 %, versée avec le salaire).</li>
          <li>L'employeur doit remettre à chaque salarié la notice du contrat de l'organisme.</li></ul></details>`,
    actions: [{ spacer: true }, { label: 'Annuler', value: 'cancel', submit: false }, { label: 'Enregistrer', value: 'ok', cls: 'primary' }],
    onOpen: f => {
      const lire = () => ({ mode: f.mode.value, pmss: f.pmss.value, cotisation_isole: f.cotisation_isole.value, cotisation_famille: f.cotisation_famille.value, part_employeur: f.part_employeur.value, employeur_famille: f.employeur_famille.checked });
      const maj = () => {
        const pm = f.mode.value === 'pmss', mm = lire();
        $('#lbl-pmss', f).hidden = !pm;
        $('#lib-isole', f).textContent = pm ? 'Salarié seul (% du PMSS)' : 'Cotisation salarié seul (€ / mois)';
        $('#lib-famille', f).textContent = pm ? 'Avec la famille (% du PMSS)' : 'Avec la famille, total (€ / mois)';
        const c = cotisationMutuelle(mm, { statut: 'isole' }), cf = cotisationMutuelle(mm, { statut: 'famille' });
        $('#mut-resume', f).innerHTML = c.total ? `Salarié seul : ${euros(c.total)} par mois → employeur ${euros(c.employeur)}, salarié ${euros(c.salarie)}.${cf.total > c.total ? ` Famille : ${euros(cf.total)} → employeur ${euros(cf.employeur)}, salarié ${euros(cf.salarie)}.` : ''}` : '';
        for (const bloc of $$('.mut-salarie', f)) {
          const id = bloc.dataset.emp, e = actifs.find(x => x.id === id), st = f[`statut-${id}`].value;
          $$('.mut-disp', bloc).forEach(x => { x.hidden = st !== 'dispense'; });
          const ms = { statut: st, motif: f[`motif-${id}`].value, demande_le: f[`demande-${id}`].value, justificatif_le: f[`justif-${id}`].value, fin: f[`fin-${id}`].value };
          const pts = pointsMutuelle(e, ms, mm), cs = cotisationMutuelle(mm, ms);
          const info = $('.mut-info', bloc);
          info.className = `small mut-info ${pts.length ? 'erreur' : 'muted'}`;
          info.textContent = pts.length ? `À régler : ${pts.join(', ')}.` : cs.versement ? `Versement santé : ${euros(cs.versement)} par mois avec le salaire.` : cs.total ? `Retenue sur son salaire : ${euros(cs.salarie)} par mois (employeur : ${euros(cs.employeur)}).` : '';
        }
      };
      f.addEventListener('input', maj); f.addEventListener('change', maj); maj();
      f.valider = () => {
        if (Number(f.part_employeur.value) < 50) return 'L\'employeur doit payer au moins 50 % (art. L911-7 du Code de la sécurité sociale).';
        for (const e of actifs) if (f[`statut-${e.id}`].value === 'dispense' && !f[`motif-${e.id}`].value) return `Indique le motif de dispense de ${nom(e)}.`;
        return '';
      };
    },
  });
  if (action !== 'ok') return false;
  const f = form, n = k => Number(f[k].value) || 0;
  try {
    await db.saveMutuelle({ ...m, organisme: f.organisme.value.trim(), contrat: f.contrat.value.trim(), mode: f.mode.value, pmss: n('pmss'),
      cotisation_isole: n('cotisation_isole'), cotisation_famille: n('cotisation_famille'), part_employeur: Math.max(50, n('part_employeur')), employeur_famille: f.employeur_famille.checked });
    for (const e of actifs) {
      const st = f[`statut-${e.id}`].value, disp = st === 'dispense';
      const x = { employee_id: e.id, statut: st, motif: disp ? f[`motif-${e.id}`].value : '', demande_le: disp ? (f[`demande-${e.id}`].value || null) : null,
        justificatif_le: disp ? (f[`justif-${e.id}`].value || null) : null, fin: disp ? (f[`fin-${e.id}`].value || null) : null };
      const avant = msDe(e);
      if (['statut', 'motif', 'demande_le', 'justificatif_le', 'fin'].some(k => (avant[k] || '') !== (x[k] || ''))) await db.saveMutuelleSalarie(x);
    }
    toast('Mutuelle enregistrée.');
    return true;
  } catch (err) { toast(err.message); return false; }
}
