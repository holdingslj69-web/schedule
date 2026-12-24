// Petits outils d'interface partagés par l'espace gérant et l'espace salarié.

export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const POSTES = { cuisine: 'Cuisine', salle: 'Salle', direction: 'Direction', autre: 'Autre' };
// Intitulés de poste courants, rangés par catégorie (la catégorie sert aux règles HCR : 11 h max en cuisine)
export const INTITULES = [
  { cat: 'salle', postes: ['Serveur / Serveuse', 'Chef de rang', 'Commis de salle', 'Runner', 'Barman / Barmaid', 'Responsable de salle', 'Maître d\'hôtel', 'Sommelier / Sommelière'] },
  { cat: 'cuisine', postes: ['Chef de cuisine', 'Second de cuisine', 'Chef de partie', 'Cuisinier / Cuisinière', 'Commis de cuisine', 'Pâtissier / Pâtissière', 'Plongeur / Plongeuse'] },
  { cat: 'direction', postes: ['Directeur / Directrice', 'Manager', 'Gérant / Gérante'] },
];
export const libellePoste = e => (e?.poste || e?.intitule || POSTES[e?.role] || '');
export const NIVEAUX = { employe: 'Employé', manager: 'Manager', admin: 'Administrateur' };
export const CONTRATS = { CDI: 'CDI', CDD: 'CDD', extra: 'Extra', apprenti: 'Apprenti' };
// Types d'absence. droit = droit du salarié (déclaré, pas soumis à accord) ; justif = justificatif attendu ; cp = décompté des congés payés
export const TYPES_DEMANDE = {
  conges: { label: 'Congés payés', court: 'CP', icone: '🌴', cp: true },
  sans_solde: { label: 'Congé sans solde', court: 'Sans solde', icone: '💤' },
  repos: { label: 'Jour off', court: 'Off', icone: '🛌' },
  soiree: { label: 'Soirée off', court: 'Soir off', icone: '🌙' },
  recuperation: { label: 'Récupération (heures sup)', court: 'Récup', icone: '⏪' },
  indispo: { label: 'Indisponibilité', court: 'Indispo', icone: '⛔' },
  maladie: { label: 'Arrêt maladie', court: 'Maladie', icone: '🤒', droit: true, justif: true },
  at: { label: 'Accident du travail / maladie pro', court: 'AT', icone: '🩹', droit: true, justif: true },
  maternite: { label: 'Congé maternité', court: 'Maternité', icone: '🤰', droit: true, justif: true },
  paternite: { label: 'Congé paternité et d\'accueil de l\'enfant', court: 'Paternité', icone: '👶', droit: true, justif: true },
  naissance: { label: 'Congé de naissance (3 jours)', court: 'Naissance', icone: '🍼', droit: true, justif: true },
  naissance_supp: { label: 'Congé supplémentaire de naissance', court: 'Cgé naissance', icone: '🍼', droit: true, justif: true },
  parental: { label: 'Congé parental d\'éducation', court: 'Parental', icone: '🧸', justif: true },
  familial: { label: 'Événement familial', court: 'Évén. familial', icone: '💍', droit: true, justif: true },
  enfant_malade: { label: 'Enfant malade', court: 'Enfant malade', icone: '🧒', droit: true, justif: true },
  formation: { label: 'Formation', court: 'Formation', icone: '🎓' },
  injustifiee: { label: 'Absence injustifiée', court: 'Injustifiée', icone: '❗', gerant: true },
  autre: { label: 'Autre absence', court: 'Absent', icone: '📝' },
  absent: { label: 'Absent', court: 'Absent', icone: '•' },
};

// Événements familiaux : durées minimales du Code du travail (jours ouvrables, art. L3142-4).
// La convention collective ou un accord peut prévoir mieux : à vérifier.
export const EVENEMENTS_FAMILIAUX = [
  { id: 'mariage', label: 'Mariage ou PACS du salarié', jours: 4 },
  { id: 'mariage_enfant', label: 'Mariage d\'un enfant', jours: 1 },
  { id: 'naissance_adoption', label: 'Naissance ou adoption', jours: 3 },
  { id: 'deces_enfant', label: 'Décès d\'un enfant', jours: 12 },
  { id: 'deces_conjoint', label: 'Décès du conjoint, partenaire de PACS ou concubin', jours: 3 },
  { id: 'deces_parent', label: 'Décès du père, de la mère, d\'un beau-parent, d\'un frère ou d\'une sœur', jours: 3 },
  { id: 'handicap_enfant', label: 'Annonce d\'un handicap, d\'une pathologie chronique ou d\'un cancer chez un enfant', jours: 5 },
];
export const STATUTS = { attente: 'En attente', acceptee: 'Acceptée', refusee: 'Refusée', annulee: 'Annulée' };

// Note « à faire vérifier » : l'appli prépare et calcule, un professionnel valide (contrats, paie, heures, essai, mutuelle)
const A_VERIFIER = {
  contrat: 'Ce contrat est une <strong>base</strong> : fais-le contrôler par ton expert-comptable ou un juriste en droit social avant de le faire signer.',
  courrier: 'Ce courrier est un <strong>modèle</strong> : fais-le relire par ton expert-comptable ou un juriste avant de l\'envoyer.',
  essai: 'Durées, dates de fin d\'essai et délais de prévenance sont calculés <strong>à titre indicatif</strong> : fais-les vérifier par ton expert-comptable ou un juriste (contrat, convention, accords).',
  heures: 'Heures, heures supplémentaires, repos et compteurs sont calculés <strong>à titre indicatif</strong> : fais-les vérifier par ton expert-comptable ou ton cabinet de paie.',
  paie: 'Salaire, net, repas et retenues sont des <strong>estimations</strong> pour préparer la paie, pas un bulletin : fais-les vérifier par ton expert-comptable ou ton cabinet de paie.',
  mutuelle: 'Les règles de mutuelle sont données <strong>à titre indicatif</strong> : fais-les vérifier par ton expert-comptable ou ton assureur.',
  dpae: 'Les informations de la DPAE et du registre sont à <strong>vérifier</strong> avant envoi : en cas de doute, demande à ton expert-comptable.',
};
export function aVerifier(sujet) {
  return `<div class="a-verifier" role="note"><span aria-hidden="true">📌</span><p>${A_VERIFIER[sujet] || A_VERIFIER.heures}</p></div>`;
}

export function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 3500);
}

// Fenêtre modale générique. Renvoie une promesse { action, form } quand on clique sur un bouton.
export function modal({ titre, sousTitre = '', corps = '', actions = [{ label: 'OK', value: 'ok', cls: 'primary' }], onOpen, large = false, haut = false }) {   // haut : boutons en haut, toujours visibles quand on fait défiler
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    if (large) d.classList.add('large');
    const boutons = `<div class="dlg-actions">${actions.map(a => a.spacer ? '<span class="spacer"></span>' : `<button type="${a.submit === false ? 'button' : 'submit'}" class="btn ${a.cls || ''}" value="${a.value}" ${a.danger ? 'data-danger' : ''}>${esc(a.label)}</button>`).join('')}</div>`;
    d.innerHTML = `<form method="dialog" novalidate>
      ${haut ? `<div class="dlg-haut"><h3>${esc(titre)}</h3>${boutons}</div>` : `<h3>${esc(titre)}</h3>`}${sousTitre ? `<p class="muted">${sousTitre}</p>` : ''}
      <div class="dlg-corps">${corps}</div>
      <p class="erreur" role="alert"></p>
      ${haut ? '' : boutons}
    </form>`;
    document.body.appendChild(d);
    const form = $('form', d);
    let fini = false;
    const terminer = (action) => { if (fini) return; fini = true; d.close(); d.remove(); resolve({ action, form }); };
    form.erreur = msg => { $('.erreur', form).textContent = msg || ''; };
    form.addEventListener('submit', ev => {
      ev.preventDefault();
      const action = ev.submitter?.value || 'ok';
      if (action !== 'cancel' && action !== 'delete' && !form.checkValidity()) { form.reportValidity(); return; }
      if (form.valider && action !== 'cancel') {
        const err = form.valider(action);
        if (err) { form.erreur(err); return; }
      }
      terminer(action);
    });
    $$('.dlg-actions button[type=button]', form).forEach(b => b.addEventListener('click', () => terminer(b.value)));
    d.addEventListener('cancel', ev => { ev.preventDefault(); terminer('cancel'); });
    d.showModal();
    if (onOpen) onOpen(form, d);
  });
}

export async function confirmer(titre, texte, labelOk = 'Confirmer', danger = false) {
  const { action } = await modal({
    titre, corps: `<p>${texte}</p>`,
    actions: [{ label: 'Annuler', value: 'cancel', submit: false }, { spacer: true }, { label: labelOk, value: 'ok', cls: danger ? 'danger-plein' : 'primary' }],
  });
  return action === 'ok';
}

export function chargement(el, on) { el.classList.toggle('chargement', on); }

// Petit bouton « œil » pour afficher / masquer un mot de passe ou un code en cours de saisie
const OEIL = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const OEIL_BARRE = OEIL.replace('</svg>', '<path d="M3 3l18 18" stroke="currentColor" stroke-width="2"/></svg>');
export function boutonsMotDePasse(racine = document) {
  racine.querySelectorAll('input[type=password]:not([data-oeil])').forEach(inp => {
    inp.dataset.oeil = '1';
    const boite = document.createElement('span');
    boite.className = 'mdp-boite';
    inp.replaceWith(boite);
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'mdp-oeil'; b.innerHTML = OEIL;
    b.setAttribute('aria-label', 'Afficher le mot de passe');
    b.addEventListener('click', () => {
      const visible = inp.type === 'password';
      inp.type = visible ? 'text' : 'password';
      b.innerHTML = visible ? OEIL_BARRE : OEIL;
      b.setAttribute('aria-label', visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
      inp.focus();
    });
    boite.append(inp, b);
  });
}
