// Console de l'éditeur : demandes d'aide, clients, dépannage autorisé. Fermée sans mot de passe ET code du téléphone (contrôlé par la base).
import { createClient } from './vendor/supabase.js';
import { CONFIG } from './config.js';
import './applis.js';
import { $, $$, esc, toast, confirmer } from './ui.js';

// Session à part : elle n'est pas gardée après la fermeture de l'onglet
const sb = createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, { auth: { storageKey: 'console-session', storage: sessionStorage, persistSession: true, autoRefreshToken: true } });
const vue = $('#vue');
const lire = async (f, args) => { const { data, error } = await sb.rpc(f, args); if (error) throw new Error(error.message); return data; };
const jour = d => (d ? new Date(String(d).length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const heure = d => new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const ETATS = { nouveau: 'À traiter', en_cours: 'En cours', attente_client: 'Attente du client', regle: 'Réglée' };
const COMPTES = { essai: 'Essai', actif: 'Abonné', suspendu: 'Suspendu', resilie: 'Résilié' };
$('#sortir').addEventListener('click', async () => { await sb.auth.signOut(); location.reload(); });

function formulaire(html, action) {
  vue.innerHTML = `<form class="card c-porte">${html}<p class="erreur small" role="alert"></p></form>`;
  const f = $('form', vue);
  f.addEventListener('submit', async e => {
    e.preventDefault(); const b = $('button', f); b.disabled = true; $('.erreur', f).textContent = '';
    try { await action(new FormData(f)); } catch (err) { $('.erreur', f).textContent = err.message; b.disabled = false; }
  });
  $('input', f)?.focus();
}
const saisieCode = '<label>Code à 6 chiffres<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label><button class="btn primary">Continuer</button>';

async function entrer() {
  const { data: { session } } = await sb.auth.getSession();
  $('#sortir').hidden = !session;
  if (!session) {
    return formulaire('<h2>Connexion</h2><label>E-mail<input type="email" name="email" autocomplete="username" required></label><label>Mot de passe<input type="password" name="mdp" autocomplete="current-password" required></label><button class="btn primary">Se connecter</button>', async d => {
      const { error } = await sb.auth.signInWithPassword({ email: d.get('email'), password: d.get('mdp') });
      if (error) throw new Error('E-mail ou mot de passe incorrect.');
      await entrer();
    });
  }
  const moi = await lire('console_moi');
  if (!moi.editeur) { vue.innerHTML = '<div class="card c-porte"><h2>Accès réservé</h2><p>Ce compte n\'ouvre pas la console.</p></div>'; return; }
  if (moi.double) return tableau();
  const { data: fa } = await sb.auth.mfa.listFactors();
  const pret = fa?.totp?.find(x => x.status === 'verified') || fa?.totp?.[0];
  const verifier = id => async d => {
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: id, code: d.get('code') });
    if (error) throw new Error('Code incorrect ou expiré.');
    await tableau();
  };
  if (pret) return formulaire(`<h2>Code du téléphone</h2><p class="small">Ouvre ton appli de codes et recopie le code.</p>${saisieCode}`, verifier(pret.id));
  for (const x of (fa?.all || []).filter(y => y.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: x.id });   // essai précédent non terminé
  const { data: n, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Console' });
  if (error) throw new Error(error.message);
  formulaire(`<h2>Protège la console</h2><p class="small">Une seule fois : scanne ce code avec une appli de codes (Mots de passe sur iPhone, Google Authenticator…), puis recopie le code affiché.</p>
    <img class="c-qr" alt="QR code à scanner" src="${esc(n.totp.qr_code)}"><p class="small">Sans caméra, saisis : <code style="overflow-wrap:anywhere">${esc(n.totp.secret)}</code></p>${saisieCode}`, verifier(n.id));
}

function demande(t) {
  const b = t.messages.filter(m => m.auteur === 'brouillon').at(-1);
  return `<details class="c-ligne ${t.urgence === 'bloquant' && t.statut !== 'regle' ? 'c-bloquant' : ''}" data-t="${esc(t.id)}">
    <summary><strong>${esc(t.sujet)}</strong><br><span class="small muted">n° ${t.numero} · ${esc(t.nom)} · ${esc(ETATS[t.statut])}${t.urgence === 'bloquant' ? ' · <span class="erreur">bloquant</span>' : ''} · ${esc(heure(t.maj_le))}</span></summary>
    ${t.messages.filter(m => m.auteur !== 'brouillon').map(m => `<p class="c-msg small"><strong>${m.auteur === 'client' ? 'Client' : 'Support'}</strong> · ${esc(heure(m.le))}\n${esc(m.texte)}</p>`).join('')}
    ${b ? '<p class="c-brouillon small">Réponse préparée par l\'IA : relis-la avant de l\'envoyer.</p>' : ''}
    <label>Réponse<textarea rows="4" maxlength="5000">${esc(b?.texte || '')}</textarea></label>
    <div class="boutons"><button class="btn primary" data-s="attente_client">Envoyer</button><button class="btn" data-s="regle">Envoyer et clore</button><button class="btn" data-diag="${esc(t.client)}">Dépanner</button></div><div class="c-diag"></div></details>`;
}
function client(c) {
  return `<details class="c-ligne"><summary><strong>${esc(c.nom)}</strong><br><span class="small muted">${esc(COMPTES[c.statut] || c.statut)}${c.fin ? ` jusqu'au ${esc(jour(c.fin))}` : ''}${c.modules.length ? ` · ${c.modules.map(esc).join(', ')}` : ''}${c.resiliation ? ' · résiliation demandée' : ''}${c.acces ? ' · dépannage autorisé' : ''}</span></summary>
    <p class="small">${esc(c.email)} · client depuis le ${esc(jour(c.cree_le))}</p>
    <div class="boutons" data-c="${esc(c.id)}" data-nom="${esc(c.nom)}"><button class="btn" data-diag="${esc(c.id)}">Dépanner</button>
      ${c.statut === 'essai' ? '<button class="btn" data-abo="prolonger_essai">Prolonger l\'essai de 15 jours</button>' : ''}
      ${['suspendu', 'resilie'].includes(c.statut) ? '<button class="btn" data-abo="reactiver">Rouvrir</button>' : '<button class="btn danger" data-abo="suspendre">Suspendre</button>'}</div><div class="c-diag"></div></details>`;
}
function diagnostic(d) {
  return `<div class="card small"><p><strong>${esc(d.reglages?.nom || '')}</strong> · ${d.equipe.filter(e => e.actif).length} salariés actifs, ${d.equipe.filter(e => e.actif && !e.compte).length} sans compte, ${d.equipe.filter(e => e.actif && !e.code_pointeuse).length} sans code de pointeuse</p>
    <p>${d.pointages_7j} pointages en 7 jours, ${d.pointages_sans_fin} sans heure de départ · ${d.demandes_en_attente} demandes d'absence en attente</p>
    <details><summary>Planning (${d.semaine.length} créneaux)</summary>${d.semaine.map(s => `<div>${esc(jour(s.jour))} · ${esc(s.prenom)} · ${esc(s.debut.slice(0, 5))}–${esc(s.fin.slice(0, 5))}</div>`).join('') || 'Aucun créneau.'}</details>
    <p class="muted">Lecture seule. Ce passage est inscrit et visible par le client.</p></div>`;
}

async function tableau() {
  $('#sortir').hidden = false;
  const d = await lire('console_tableau');
  const ouverts = d.tickets.filter(t => t.statut !== 'regle'), n = s => d.clients.filter(c => c.statut === s).length;
  vue.innerHTML = `<div class="c-chiffres"><div><b>${ouverts.filter(t => t.statut !== 'attente_client').length}</b>demandes à traiter</div><div><b>${n('actif')}</b>abonnés</div><div><b>${n('essai')}</b>essais</div></div>
    <h2>Demandes</h2>${ouverts.map(demande).join('') || '<p class="muted">Aucune demande en cours.</p>'}
    ${d.tickets.length > ouverts.length ? `<details><summary>Réglées depuis 30 jours (${d.tickets.length - ouverts.length})</summary>${d.tickets.filter(t => t.statut === 'regle').map(demande).join('')}</details>` : ''}
    <h2>Clients</h2>${d.clients.map(client).join('') || '<p class="muted">Pas encore de client.</p>'}`;
  const faire = async (b, f, ok) => { b.disabled = true; try { await f(); toast(ok); await tableau(); } catch (e) { toast(e.message); b.disabled = false; } };
  $$('[data-s]', vue).forEach(b => b.addEventListener('click', () => {
    const l = b.closest('[data-t]'), texte = $('textarea', l).value.trim();
    if (!texte) return toast('Écris d\'abord la réponse.');
    faire(b, () => lire('console_repondre', { p_ticket: l.dataset.t, p_message: texte, p_statut: b.dataset.s }), 'Réponse envoyée.');
  }));
  $$('[data-diag]', vue).forEach(b => b.addEventListener('click', async () => {
    const z = $('.c-diag', b.closest('details'));
    try { z.innerHTML = diagnostic(await lire('console_diagnostic', { p_client: b.dataset.diag })); } catch (e) { z.innerHTML = `<p class="small erreur">${esc(e.message)}</p>`; }
  }));
  $$('[data-abo]', vue).forEach(b => b.addEventListener('click', async () => {
    const l = b.closest('[data-c]'), a = b.dataset.abo;
    if (a === 'suspendre' && !await confirmer('Suspendre ce client ?', `${esc(l.dataset.nom)} ne pourra plus modifier son planning. La pointeuse et l'export restent ouverts. Le prélèvement Stripe, lui, s'arrête dans Stripe.`, 'Suspendre', true)) return;
    faire(b, () => lire('console_abonnement', { p_client: l.dataset.c, p_action: a, p_valeur: a === 'prolonger_essai' ? '15' : '' }), 'C\'est fait.');
  }));
}
entrer().catch(e => { vue.innerHTML = `<div class="card c-porte"><p>${esc(e.message)}</p></div>`; });
