// Réglages › Aide (version vendue) : demandes au support et accès de dépannage, ouvert et retiré par le client.
import { CONFIG } from './config.js';
import { db } from './data.js';
import { $, $$, esc, toast, modal } from './ui.js';

export const ETATS = { nouveau: 'Reçue', en_cours: 'En cours', attente_client: 'Réponse reçue', regle: 'Réglée' };
const quand = d => new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

export async function carteAide(el, { niveau }) {
  let d;
  try { d = await db.aideDemandes(); } catch { el.hidden = true; return; }   // base pas encore en v30
  el.hidden = false;
  el.innerHTML = `<h3>🛟 Aide</h3>
    <div class="boutons"><button class="btn primary" data-a="ouvrir">Demander de l'aide</button></div>
    ${d.demandes.map(t => `<details class="aide-demande"><summary><strong>${esc(t.sujet)}</strong> · ${esc(ETATS[t.statut] || t.statut)}</summary>
      ${t.messages.map(m => `<p class="small"><strong>${m.auteur === 'client' ? 'Toi' : 'Support'}</strong> · ${esc(quand(m.le))}<br>${esc(m.texte).replace(/\n/g, '<br>')}</p>`).join('')}
      <button class="btn" data-rep="${esc(t.id)}">Répondre</button></details>`).join('')}
    <h4 class="sous-titre">Autoriser le dépannage</h4>
    ${d.acces ? `<p class="small">Autorisé jusqu'au ${esc(quand(d.acces.expire_le))}.</p><button class="btn danger" data-a="retirer">Retirer l'accès</button>`
      : `<p class="muted small">Le support peut alors voir ton planning et tes réglages pendant 24 heures, sans rien modifier. Jamais les salaires, les contrats, les bulletins ni les codes.</p>
        ${niveau === 'proprietaire' ? '<button class="btn" data-a="autoriser">Autoriser pendant 24 heures</button>' : '<p class="muted small">Seul le gérant titulaire du compte peut l\'autoriser.</p>'}`}
    ${d.passages.length ? `<details><summary class="small">Passages du support (${d.passages.length})</summary>${d.passages.map(p => `<p class="small">${esc(quand(p.le))}</p>`).join('')}</details>` : ''}`;
  const refaire = () => carteAide(el, { niveau });
  const faire = async (f, ok) => { try { await f(); toast(ok); await refaire(); } catch (e) { toast(e.message); } };
  $('[data-a="ouvrir"]', el).addEventListener('click', async () => {
    const { action, form } = await modal({
      titre: 'Demander de l\'aide',
      corps: `<label>Que se passe-t-il ?<input name="sujet" minlength="3" maxlength="140" required placeholder="Ex. : le planning ne s'imprime pas"></label>
        <label>Explique en quelques mots<textarea name="message" rows="4" maxlength="5000" required></textarea></label>
        <label class="check long"><input type="checkbox" name="bloquant"> <span>Je ne peux plus travailler</span></label>
        <p class="muted small">N'écris pas de mot de passe, de salaire ni d'information de santé.</p>`,
      actions: [{ label: 'Annuler', value: 'cancel', submit: false }, { spacer: true }, { label: 'Envoyer', value: 'ok', cls: 'primary' }],
    });
    if (action !== 'ok') return;
    const data = Object.fromEntries(new FormData(form));
    await faire(() => db.aideOuvrir({ sujet: data.sujet, message: data.message, bloquant: !!data.bloquant,
      technique: { version: CONFIG.version, appareil: navigator.userAgent.slice(0, 200), ecran: `${innerWidth}×${innerHeight}` } }), 'Demande envoyée.');
  });
  $$('[data-rep]', el).forEach(b => b.addEventListener('click', async () => {
    const { action, form } = await modal({ titre: 'Répondre', corps: '<label>Ton message<textarea name="message" rows="4" maxlength="5000" required></textarea></label>',
      actions: [{ label: 'Annuler', value: 'cancel', submit: false }, { spacer: true }, { label: 'Envoyer', value: 'ok', cls: 'primary' }] });
    if (action === 'ok') await faire(() => db.aideRepondre(b.dataset.rep, new FormData(form).get('message')), 'Message envoyé.');
  }));
  $('[data-a="autoriser"]', el)?.addEventListener('click', () => faire(() => db.aideAcces(24), 'Accès ouvert pendant 24 heures.'));
  $('[data-a="retirer"]', el)?.addEventListener('click', () => faire(() => db.aideAcces(0), 'Accès retiré.'));
}
