// Coffre-fort des fiches de paie et assistant de saisie TESE.
// - Administrateur : dépose la fiche PDF de chaque salarié, suit qui l'a consultée, remet toutes les fiches au départ.
// - Salarié : consulte et télécharge ses fiches ; peut demander le papier (art. L3243-2 C. trav.).
// Les fiches ne sont jamais supprimées : disponibilité garantie 50 ans ou jusqu'aux 75 ans du salarié (art. D3243-8).
import { db } from './data.js';
import { $, $$, esc, toast, modal } from './ui.js';
import { fmtH } from './dates.js';
import { creerZip } from './zip.js';

export const TESE_URL = 'https://www.letese.urssaf.fr';
const moisFr = p => new Date(`${p}-15T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
const dateFr = d => d ? new Date(d).toLocaleDateString('fr-FR') : '';
export const moisPrecedent = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const propre = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9.-]+/g, '_');
const nomFiche = (nom, periode) => propre(`Fiche-de-paie_${nom}_${periode}.pdf`);

// Ouvre un onglet tout de suite (pendant le clic) puis y charge le lien sécurisé, pour ne pas être bloqué
function ouvrirLien(promesse) {
  const o = window.open('', '_blank');
  promesse.then(u => { if (o) o.location.href = u; else location.assign(u); }).catch(err => { o?.close(); toast(err.message); });
}
function copier(f) {
  $$('[data-copie]', f).forEach(b => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.dataset.copie); b.textContent = 'Copié ✓'; setTimeout(() => { b.textContent = 'Copier'; }, 1500); }
    catch { toast('Copie impossible : recopie l\'information à la main.'); }
  }));
}

// Fiches dans une archive .zip (un dossier par salarié si plusieurs), puis partage (mail, WhatsApp…) ou téléchargement.
// partager = false : simple téléchargement (sauvegarde) ; true : propose le partage au salarié sur téléphone.
async function archiver(fiches, nomZip, { partager = true, nomDe = f => f.salarie_nom } = {}) {
  if (!fiches.length) { toast('Aucune fiche de paie.'); return false; }
  toast('Préparation de l\'archive…');
  const plusieurs = new Set(fiches.map(nomDe)).size > 1;
  const vus = {}, fichiers = [];
  for (const f of [...fiches].sort((a, b) => nomDe(a).localeCompare(nomDe(b)) || a.periode.localeCompare(b.periode))) {
    const nom = nomDe(f), cle = `${nom}|${f.periode}`;
    vus[cle] = (vus[cle] || 0) + 1;
    const n = nomFiche(nom, f.periode).replace('.pdf', vus[cle] > 1 ? `_v${vus[cle]}.pdf` : '.pdf');
    fichiers.push({ nom: plusieurs ? `${propre(nom)}/${n}` : n, blob: await db.fichierBulletin(f.chemin) });
  }
  const zip = await creerZip(fichiers);
  nomZip = propre(nomZip);
  const fichier = new File([zip], nomZip, { type: 'application/zip' });
  if (partager && navigator.canShare?.({ files: [fichier] })) {
    try { await navigator.share({ files: [fichier], title: `Fiches de paie · ${nom}` }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(zip); a.download = nomZip; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return true;
}

// ---------------------------------------------------------------- Administrateur : fiches d'un salarié
// e : fiche salarié du planning, ou { id: null, nom } pour un salarié supprimé du planning
export async function coffreEmploye(e, { periode } = {}) {
  const nom = e.id ? `${e.first_name} ${e.last_name || ''}`.trim() : e.nom;
  let fiches = [], suivi = {};
  try {
    const [toutes, s] = await Promise.all([db.bulletinsAdmin(), db.suiviBulletins()]);
    fiches = toutes.filter(b => e.id ? b.employee_id === e.id : !b.employee_id && b.salarie_nom === nom);
    suivi = s.find(x => x.id === e.id) || {};
  } catch (err) { return toast(err.message); }
  const { action, form } = await modal({
    titre: `🔒 Fiches de paie · ${nom}`,
    large: true,
    corps: `
      ${suivi.bulletin_papier ? `<p class="alerte">${esc(e.first_name || nom)} a demandé ses fiches de paie <strong>sur papier</strong> (le ${dateFr(suivi.bulletin_papier_le)}) : remets-lui aussi la version imprimée chaque mois.</p>` : ''}
      ${e.id ? `<h4 class="sous-titre">Déposer une fiche</h4>
      <div class="row"><label>Mois<input type="month" name="periode" value="${esc(periode || moisPrecedent())}" required></label>
        <label>Fiche de paie (PDF)<input type="file" name="fichier" accept="application/pdf"></label></div>
      <p class="muted small">${esc(e.first_name)} la retrouve aussitôt dans son espace (onglet « Fiches de paie »). Une fiche déposée par erreur ne peut pas être effacée : dépose simplement la bonne, elle s'affichera en premier.</p>` : ''}
      <div class="vue-head"><h4 class="sous-titre">Fiches déposées (${fiches.length})</h4>${fiches.length ? '<button type="button" class="btn petit" id="btn-dl-tout">⬇️ Tout télécharger</button>' : ''}</div>
      ${fiches.length ? `<div class="grid-wrap"><table class="grid recap"><thead><tr><th>Mois</th><th>Déposée le</th><th>Consultée</th><th></th></tr></thead><tbody>
        ${fiches.map(f => `<tr><td>${esc(moisFr(f.periode))}</td><td>${dateFr(f.depose_le)}</td><td>${f.vu_le ? `✓ ${dateFr(f.vu_le)}` : '<span class="muted">pas encore</span>'}</td>
          <td><button type="button" class="btn petit" data-dl="${f.id}">Télécharger</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Aucune fiche pour l\'instant.</p>'}
      <h4 class="sous-titre">Départ du salarié</h4>
      <p class="small">Au départ, remets-lui toutes ses fiches d'un coup (archive .zip à envoyer par mail ou messagerie), puis passe sa fiche en <strong>inactif</strong> : son compte est fermé. Les copies restent ici, dans ton coffre, et ne sont jamais effacées : tu dois pouvoir les lui renvoyer s'il les redemande, jusqu'à 50 ans après leur émission (ou ses 75 ans).</p>
      ${suivi.bulletins_remis_le ? `<p class="ok-msg small">✓ Toutes les fiches remises le ${dateFr(suivi.bulletins_remis_le)}</p>` : ''}
      <button type="button" class="btn" id="btn-zip" ${fiches.length ? '' : 'disabled'}>📦 Remettre toutes ses fiches au départ (zip)</button>`,
    actions: [{ spacer: true }, { label: 'Fermer', value: 'cancel', submit: false }, ...(e.id ? [{ label: 'Déposer la fiche', value: 'ok', cls: 'primary' }] : [])],
    onOpen: f => {
      $$('[data-dl]', f).forEach(b => b.addEventListener('click', () => { const x = fiches.find(y => y.id === b.dataset.dl); ouvrirLien(db.lienBulletin(x.chemin, nomFiche(nom, x.periode))); }));
      $('#btn-dl-tout', f)?.addEventListener('click', async () => {
        try { await archiver(fiches, `Fiches-de-paie_${nom}.zip`, { partager: false, nomDe: () => nom }); } catch (err) { toast(err.message); }
      });
      $('#btn-zip', f)?.addEventListener('click', async () => {
        try {
          if (await archiver(fiches, `Fiches-de-paie_${nom}.zip`, { nomDe: () => nom }) && e.id) { await db.marquerBulletinsRemis(e.id); toast('Fiches remises : date enregistrée.'); }
        } catch (err) { toast(err.message); }
      });
    },
  });
  if (action !== 'ok') return;
  const fichier = form.fichier.files[0];
  if (!fichier) { toast('Choisis le PDF de la fiche de paie.'); return coffreEmploye(e, { periode: form.periode.value }); }
  try {
    await db.deposerBulletin(e, form.periode.value, fichier);
    toast(`Fiche de ${moisFr(form.periode.value)} déposée dans le coffre de ${e.first_name}.`);
  } catch (err) { toast(err.message); }
  return coffreEmploye(e);
}

// ---------------------------------------------------------------- Administrateur : vue d'ensemble du coffre
export async function coffreAdmin(employes) {
  let fiches = [], suivi = [];
  try { [fiches, suivi] = await Promise.all([db.bulletinsAdmin(), db.suiviBulletins()]); } catch (err) { return toast(err.message); }
  const anciens = [...new Set(fiches.filter(b => !b.employee_id).map(b => b.salarie_nom))];
  const ligne = (id, nom, actif, liste, s) => `<tr><td><strong>${esc(nom)}</strong>${actif ? '' : ' <span class="muted small">· parti(e)</span>'}${s?.bulletin_papier ? ' <span class="pill">papier</span>' : ''}</td>
      <td>${liste.length}</td><td>${liste[0] ? esc(moisFr(liste[0].periode)) : '—'}</td><td>${liste.length && liste[0].vu_le ? '✓' : liste.length ? '<span class="muted">non</span>' : ''}</td>
      <td>${s?.bulletins_remis_le ? `✓ ${dateFr(s.bulletins_remis_le)}` : ''}</td>
      <td><button type="button" class="btn petit" data-ouvrir="${esc(id || nom)}">Ouvrir</button></td></tr>`;
  const { action, form } = await modal({
    titre: '🔒 Coffre-fort des fiches de paie',
    sousTitre: 'Visible par les administrateurs uniquement. Chaque salarié ne voit que ses propres fiches.',
    large: true,
    corps: `<div class="grid-wrap"><table class="grid recap"><thead><tr><th>Salarié</th><th>Fiches</th><th>Dernière</th><th>Vue</th><th>Remises au départ</th><th></th></tr></thead><tbody>
      ${employes.map(e => ligne(e.id, `${e.first_name} ${e.last_name || ''}`.trim(), e.active, fiches.filter(b => b.employee_id === e.id), suivi.find(s => s.id === e.id))).join('')}
      ${anciens.map(n => ligne(null, n, false, fiches.filter(b => !b.employee_id && b.salarie_nom === n))).join('')}
      </tbody></table></div>
      <button type="button" class="btn" id="btn-sauvegarde" ${fiches.length ? '' : 'disabled'}>⬇️ Télécharger tout le coffre (${fiches.length} fiche${fiches.length > 1 ? 's' : ''}, un dossier par salarié)</button>
      <p class="muted small">Conservation : jamais d'effacement. La loi impose de garder un double 5 ans et, pour les fiches remises en version électronique, de pouvoir les remettre au salarié pendant 50 ans ou jusqu'à ses 75 ans. Télécharge tout le coffre une fois par an et confie la copie à ton expert-comptable.</p>`,
    actions: [{ spacer: true }, { label: 'Fermer', value: 'cancel', submit: false }],
    onOpen: (f, d) => {
      $$('[data-ouvrir]', f).forEach(b => b.addEventListener('click', () => { f.dataset.choix = b.dataset.ouvrir; d.dispatchEvent(new Event('cancel')); }));
      $('#btn-sauvegarde', f)?.addEventListener('click', async () => {
        try { await archiver(fiches, `Coffre-fiches-de-paie_${new Date().toISOString().slice(0, 10)}.zip`, { partager: false }); } catch (err) { toast(err.message); }
      });
    },
  });
  const choix = form?.dataset.choix;
  if (!choix) return action;
  const e = employes.find(x => x.id === choix);
  await coffreEmploye(e || { id: null, nom: choix });
  return coffreAdmin(employes);
}

// ---------------------------------------------------------------- Assistant de saisie TESE (à partir du récap du mois)
// l : ligne du récap mensuel (mêmes calculs, rien n'est recalculé ici)
// Champs à saisir dans le TESE, groupés dans l'ordre de la saisie (servent à l'écran et à l'impression)
export function champsTese(l, mois, valeurRepas) {
  const e = l.e, extra = e.contract === 'extra';
  const dec = m => (m / 60).toFixed(2).replace('.', ',');
  const h = m => m ? [`${fmtH(m)} (${dec(m)} h)`, dec(m)] : '';
  const nb = x => x ? String(x) : '';
  const mensuel = !extra && Number(e.weekly_hours) ? h(Math.round(Number(e.weekly_hours) * 52 / 12 * 60)) : '';
  const repas = l.repas?.repas || 0;
  const eu = x => x ? `${Number(x).toFixed(2).replace('.', ',')} €` : '';
  const groupes = [
    ['Salarié', [['Nom', `${e.last_name || ''} ${e.first_name}`.trim()], ['Période', moisFr(mois)], ['Contrat', { CDI: 'CDI', CDD: 'CDD', extra: 'Extra (CDD d\'usage)', apprenti: 'Apprentissage' }[e.contract] || e.contract],
      ...(extra ? [] : [['Heures mensuelles du contrat', mensuel], ['Salaire mensuel brut du contrat', Number(e.salaire_brut) ? `${Number(e.salaire_brut).toFixed(2).replace('.', ',')} €` : '']])]],
    ['Heures', [[extra ? 'Heures travaillées' : 'Heures réellement travaillées', h(l.reel || l.prevu)], ...(extra && Number(e.taux_horaire) ? [['Taux horaire brut', `${Number(e.taux_horaire).toFixed(2).replace('.', ',')} €`]] : []),
      ...(!extra && Number(e.weekly_hours) > 35 ? [['Heures sup prévues au contrat (déjà dans le salaire de base)', h(Math.round((Number(e.weekly_hours) - 35) * 52 / 12 * 60))]] : []),
      ['Heures sup en plus, majorées à 10 %', h(l.h10)], ['Heures sup en plus, majorées à 20 %', h(l.h20)], ['Heures sup en plus, majorées à 50 %', h(l.h50)], ['Heures complémentaires', h(l.compl)]]],
    ['Absences du mois', [['Congés payés (jours)', nb(l.cp)], ['Maladie / accident du travail (jours)', nb(l.maladie)], ['Congé sans solde (jours)', nb(l.sansSolde)], ['Absences injustifiées (jours)', nb(l.injust)], ['Autres absences (jours)', nb(l.autres)], ['Jours fériés travaillés', nb((l.repas?.feries || []).filter(f => f.travaille).length)]]],
    ['Avantage nourriture', [['Repas fournis', nb(repas)], ['Valeur d\'un repas', `${Number(valeurRepas).toFixed(2).replace('.', ',')} €`], ['Total avantage en nature', l.repas?.valeurRepas ? `${l.repas.valeurRepas.toFixed(2).replace('.', ',')} €` : '']]],
    ['Retenue pour absence (estimation)', [['Jours non payés (sans solde, injustifiés)', nb(l.joursNonPayes)], ['Retenue estimée', eu(l.retenue)]]],
    ['Mutuelle', [['Part salarié', eu(l.mut?.salarie)], ['Part employeur', eu(l.mut?.employeur)], ['Versement santé (contrat court)', eu(l.mut?.versement)]]],
    ['Estimation (à comparer à la fiche du TESE)', [['Salaire brut du mois', eu(l.paie?.brut)], ['Net avant impôt', eu(l.paie?.net)], ['Relevés d\'heures signés', l.releves ? `${l.releves.signes} semaine(s) sur ${l.releves.total}` : '']]],
  ];
  return groupes;
}

// Impression : une page par salarié, à garder à côté de l'ordinateur pendant la saisie dans le TESE
export function imprimerTese(lignes, mois, valeurRepas) {
  const pages = lignes.filter(l => l.reel || l.prevu || l.cp || l.maladie || l.sansSolde || l.autres).map((l, i) => {
    const groupes = champsTese(l, mois, valeurRepas);
    return `<section class="${i ? 'saut' : ''}">
      <h1>Saisie TESE · ${esc(l.e.first_name)} ${esc(l.e.last_name || '')} · ${esc(moisFr(mois))}</h1>
      <p>À recopier sur letese.urssaf.fr. Coche chaque ligne une fois saisie. Les cases vides n'ont rien à déclarer ce mois-ci.</p>
      ${groupes.map(([g, champs]) => `<table><thead><tr><th colspan="2">${esc(g)}</th><th class="coche">Saisi</th></tr></thead><tbody>
        ${champs.map(([lib, val]) => { const v = Array.isArray(val) ? val[0] : val; return `<tr><td>${esc(lib)}</td><td><strong>${v ? esc(v) : '—'}</strong></td><td class="coche">${v ? '☐' : ''}</td></tr>`; }).join('')}
      </tbody></table>`).join('')}
      <p>Estimations préparées par Schedule pour faciliter la saisie : seule la fiche de paie éditée par le TESE fait foi. En cas de doute, demande à ton expert-comptable. Une fois la fiche éditée, dépose-la dans le coffre-fort du salarié (colonne Paie, 🔒).</p>
    </section>`;
  });
  if (!pages.length) return toast('Aucun salarié n\'a d\'heures ou d\'absences ce mois-ci.');
  $('#print').innerHTML = `<style>#print .coche { width: 14mm; text-align: center; } #print td:nth-child(2) { width: 55mm; }</style>${pages.join('')}`;
  window.print();
}

export async function assistantTese(l, mois, valeurRepas) {
  const e = l.e;
  const groupes = champsTese(l, mois, valeurRepas);
  const { action } = await modal({
    titre: `Saisie TESE · ${e.first_name} · ${moisFr(mois)}`,
    sousTitre: 'Les chiffres viennent du récap du mois. Vérifie-les avant de les saisir.',
    large: true,
    corps: `
      <a class="btn primary" href="${TESE_URL}" target="_blank" rel="noopener">Ouvrir le TESE (Urssaf) ↗</a>
      ${groupes.map(([g, champs]) => `<h4 class="sous-titre">${g}</h4><div class="copie-liste">${champs.map(([lib, val]) => { const [v, c] = Array.isArray(val) ? val : [val, val]; return `
        <div class="copie-ligne"><span class="muted small">${esc(lib)}</span><strong class="${v ? '' : 'muted'}">${v ? esc(v) : '—'}</strong>
          ${v ? `<button type="button" class="btn petit" data-copie="${esc(c)}">Copier</button>` : '<span></span>'}</div>`; }).join('')}</div>`).join('')}
      <p class="muted small">Heures sup : la convention HCR les majore de 10 % (36e à 39e heure), 20 % (40e à 43e) et 50 % (au-delà). Vérifie la façon dont le TESE te les demande. Une fois la fiche éditée par le TESE, dépose-la dans le coffre-fort : ${esc(e.first_name)} la recevra dans son espace.</p>`,
    actions: [{ spacer: true }, { label: 'Fermer', value: 'cancel', submit: false }, { label: 'Déposer la fiche de paie →', value: 'depot', cls: 'primary', submit: false }],
    onOpen: copier,
  });
  if (action === 'depot') return coffreEmploye(e, { periode: mois });
}

// ---------------------------------------------------------------- Espace salarié : mes fiches de paie
export async function vueCoffreSalarie(v, prenom) {
  const d = await db.mesBulletins();
  const fiches = d.fiches || [];
  v.innerHTML = `
    <div class="vue-head"><h2>🔒 Mes fiches de paie</h2>${fiches.length ? '<button class="btn" id="btn-tout">📦 Tout télécharger</button>' : ''}</div>
    <ul class="liste">${fiches.length ? fiches.map(f => `<li><div class="info"><strong>${esc(moisFr(f.periode))}</strong><span class="muted small">Déposée le ${dateFr(f.depose_le)}${f.vu_le ? '' : ' · <strong>nouvelle</strong>'}</span></div>
      <div class="boutons"><button class="btn primary" data-voir="${f.id}">Télécharger</button></div></li>`).join('') : '<li class="vide">Aucune fiche de paie pour l\'instant. Elles arrivent ici chaque mois.</li>'}</ul>
    <div class="card"><h3>Bon à savoir</h3>
      <p class="small">Garde tes fiches de paie toute ta vie : elles servent notamment pour ta retraite. Seuls toi et la direction y avez accès. Quand tu quittes l'entreprise, la direction te remet toutes tes fiches et en garde une copie.</p>
      <label class="check"><input type="checkbox" id="papier" ${d.papier ? 'checked' : ''}> Je préfère recevoir mes fiches de paie sur papier</label>
      <p class="muted small">${d.papier ? `Demande enregistrée le ${dateFr(d.papier_le)} : tu recevras aussi la version papier.` : 'Tu peux changer d\'avis à tout moment.'}</p></div>`;
  $$('[data-voir]', v).forEach(b => b.addEventListener('click', () => {
    const f = fiches.find(x => x.id === b.dataset.voir);
    ouvrirLien(db.lienBulletin(f.chemin, nomFiche(prenom, f.periode)));
    if (!f.vu_le) db.bulletinVu(f.id).catch(() => {});
  }));
  $('#btn-tout', v)?.addEventListener('click', async () => {
    try { await archiver(fiches, `Mes-fiches-de-paie_${prenom}.zip`, { nomDe: () => prenom }); for (const f of fiches.filter(x => !x.vu_le)) db.bulletinVu(f.id).catch(() => {}); }
    catch (err) { toast(err.message); }
  });
  $('#papier', v).addEventListener('change', async ev => {
    try { await db.choixBulletinPapier(ev.target.checked); toast(ev.target.checked ? 'Demande envoyée : tu recevras tes fiches sur papier.' : 'C\'est noté : fiches en version électronique.'); vueCoffreSalarie(v, prenom); }
    catch (err) { toast(err.message); ev.target.checked = !ev.target.checked; }
  });
}
