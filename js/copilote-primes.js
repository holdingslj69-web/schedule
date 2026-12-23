// Primes › Objectifs : l'avis du Copilote. Il juge l'objectif de ventes et propose des objectifs réalisables ; le gérant décide.
import { db } from './data.js';
import { $, $$, esc, toast } from './ui.js';
import { today, addDays, mondayOf } from './dates.js';
import { preparer } from './copilote-calculs.js';
import { jugerVentes, proposerProduits, proposerCuisine } from './copilote-conseils.js';

const eur = (x, d = 0) => `${Number(x || 0).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d })} €`;
const nb = x => Number(x).toLocaleString('fr-FR', { maximumFractionDigits: 1 });
const VERDICTS = {
  facile: ['att', 'Trop facile', 'Ton équipe y arrive déjà sans effort : tu verserais des primes sans gagner plus.'],
  realiste: ['ok', 'Réaliste', 'L\'équipe peut y arriver, avec un effort.'],
  ambitieux: ['att', 'Ambitieux', 'C\'est possible, mais il faudra une très bonne période.'],
  haut: ['ko', 'Trop haut', 'L\'équipe risque de se décourager.'],
};

export async function avisCopilote(boite, { t, d, defis, ajouter }) {
  const b = $('#pr-demander', boite); b.disabled = true; b.textContent = 'Il regarde tes chiffres…';
  try {
    const auj = today(), lundi = mondayOf(auj), debut = d.jours[0].jour, fin = d.jours.at(-1).jour, bas = addDays(auj, -450), haut = fin > auj ? fin : auj;
    const [C, produits] = await Promise.all([db.copiloteDonnees(debut < bas ? debut : bas, haut), db.copiloteProduits(addDays(lundi, -84), addDays(lundi, -1)).catch(() => [])]);
    const P = preparer(C.jours, auj), J = C.jours.filter(x => x.j >= debut && x.j <= fin), v = jugerVentes(P, J);
    const obj = t.objectifs.reduce((a, x) => a + Number(x), 0), eq = p => d.equipe.filter(e => !p || e.poste === p).length;
    // Coût réel des produits : les 8 dernières semaines connues de Brigade
    const m = C.jours.filter(x => x.j >= addDays(auj, -56) && x.j < auj && x.v > 0 && x.mat != null), reel = m.length >= 12 ? m.reduce((a, x) => a + x.mat, 0) / m.reduce((a, x) => a + x.v, 0) * 100 : null;
    const pr = proposerProduits({ semaines: produits, cout: Number(t.cout_prevu), charge: Number(t.charge), effectif: eq('salle') || eq() });
    const cu = proposerCuisine({ reel, prevu: Number(t.cout_prevu), ventesMois: obj / 3, charge: Number(t.charge), effectif: eq('cuisine') });
    const pris = new Set(defis.map(x => x.nom.toLowerCase())), L = [];
    if (cu) L.push({ ...cu, pour: 'cuisine', pourquoi: cu.reel == null ? `Il reprend le coût prévu dans tes règles. Un point gagné vaut environ ${eur(cu.gain)} par mois.` : `Tu es à ${nb(cu.reel)} % depuis 8 semaines. ${cu.reel <= Number(t.cout_prevu) ? 'C\'est déjà bien : il s\'agit de tenir.' : `Y arriver te rapporte environ ${eur(cu.gain)} par mois.`} À surveiller : les portions et la qualité ne doivent pas baisser.` });
    pr.liste.forEach(x => L.push({ ...x, pour: 'salle', pourquoi: `En moyenne ${x.moyenne} par semaine. Ce niveau a déjà été atteint ${x.reussies} semaine${x.reussies > 1 ? 's' : ''} sur ${x.sur}. Une semaine réussie te rapporte environ ${eur(x.gain)} de marge en plus, avant la prime.` }));
    const V = VERDICTS[v.avis];
    boite.innerHTML = `<h3>◎ L'avis du Copilote</h3>
      ${V ? `<div class="co-feu ${V[0]}"><strong>Objectif de ventes : ${V[1].toLowerCase()}</strong><span>${V[2]} Au rythme actuel, tu ferais environ ${eur(obj / v.ratio)} sur le trimestre, pour ${eur(obj)} visés.${v.avis === 'facile' || v.avis === 'haut' ? ` Je viserais plutôt ${eur(Math.round(obj / v.ratio * 1.03 / 500) * 500)}, tant que cela reste au-dessus de ton point mort.` : ''}</span></div>`
        : '<p class="note">Je ne peux pas encore juger ton objectif de ventes : il me faut quelques semaines de vraies ventes, ou celles de l\'année précédente (Copilote › Réglages).</p>'}
      ${L.map((x, i) => `<div class="co-prop"><div><strong>${x.pour === 'cuisine' ? 'Cuisine' : 'Salle'} : ${esc(x.nom)}</strong><p>${x.sens === 'max' ? 'Au plus' : 'Au moins'} ${nb(x.cible)} ${x.periode === 's' ? 'par semaine' : 'par mois'}, prime de ${eur(x.montant, 2)} bruts par personne.</p><p class="muted small">${x.pourquoi}</p></div>
        ${pris.has(x.nom.toLowerCase()) ? '<span class="muted small">Déjà ajouté</span>' : `<button class="btn" data-prop="${i}">Ajouter</button>`}</div>`).join('')}
      ${pr.liste.length ? '' : `<p class="muted small">Pour la salle : ${pr.semaines < 6 ? 'il me faut au moins 6 semaines de ventes par produit dans Brigade' : 'aucun produit ne rapporte assez pour financer une prime pour l\'instant'}.</p>`}
      <p class="muted small">Par employé : je n'ai pas de chiffres individuels, donc je ne propose rien. Fixe-le avec la personne, sur quelque chose de mesurable. Je ne propose jamais d'objectif sur l'alcool.</p>`;
    $$('[data-prop]', boite).forEach(x => x.addEventListener('click', () => { const o = L[x.dataset.prop]; ajouter({ nom: o.nom, periode: o.periode, quantite: o.cible, montant: o.montant, pour: o.pour, sens: o.sens, mode: o.mode }); }));
  } catch (e) {
    b.disabled = false; b.textContent = 'Demander son avis';
    toast(/copilote_/.test(e.message) ? 'Lance d\'abord le script v27.sql dans Supabase.' : e.message);
  }
}
