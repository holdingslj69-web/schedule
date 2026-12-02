// Petits outils d'interface partagés par l'espace gérant et l'espace salarié.

export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const POSTES = { cuisine: 'Cuisine', salle: 'Salle', direction: 'Direction', autre: 'Autre' };
export const CONTRATS = { CDI: 'CDI', CDD: 'CDD', extra: 'Extra', apprenti: 'Apprenti' };
export const TYPES_DEMANDE = {
  conges: { label: 'Congés payés', court: 'Congé', icone: '🌴' },
  repos: { label: 'Jour off', court: 'Off', icone: '🛌' },
  soiree: { label: 'Soirée off', court: 'Soir off', icone: '🌙' },
  indispo: { label: 'Indisponibilité', court: 'Indispo', icone: '⛔' },
  autre: { label: 'Autre absence', court: 'Absent', icone: '📝' },
  absent: { label: 'Absent', court: 'Absent', icone: '•' },
};
export const STATUTS = { attente: 'En attente', acceptee: 'Acceptée', refusee: 'Refusée', annulee: 'Annulée' };

export function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 3500);
}

// Fenêtre modale générique. Renvoie une promesse { action, form } quand on clique sur un bouton.
export function modal({ titre, sousTitre = '', corps = '', actions = [{ label: 'OK', value: 'ok', cls: 'primary' }], onOpen }) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.innerHTML = `<form method="dialog" novalidate>
      <h3>${esc(titre)}</h3>${sousTitre ? `<p class="muted">${sousTitre}</p>` : ''}
      <div class="dlg-corps">${corps}</div>
      <p class="erreur" role="alert"></p>
      <div class="dlg-actions">${actions.map(a => a.spacer ? '<span class="spacer"></span>' : `<button type="${a.submit === false ? 'button' : 'submit'}" class="btn ${a.cls || ''}" value="${a.value}" ${a.danger ? 'data-danger' : ''}>${esc(a.label)}</button>`).join('')}</div>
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
