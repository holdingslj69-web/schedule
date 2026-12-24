// Petits « ? » : un encadré simple qui dit à quoi correspond un chiffre et comment il est calculé. Même fichier dans les deux dépôts (caisse et schedule).
// memo('prime_cost') se pose à côté du chiffre. Un nouveau calcul important = une nouvelle ligne ici, et le mémo change en même temps que le calcul.
// [titre, à quoi ça correspond, comment c'est calculé (facultatif)]
export const MEMOS = {
  // ---- GPS
  gps: ['Le GPS du restaurant', 'Il compare ce que tu as vendu à ce qu\'il fallait vendre depuis le début de l\'année. 🟢 sur la route : à l\'objectif ou au-dessus. 🟠 en retard : entre le point mort et l\'objectif. 🔴 danger : sous le point mort.', 'Ventes hors taxes des jours saisis, comparées à l\'objectif de ces mêmes jours. Un jour sans ventes saisies ne compte pas.'],
  gps_jour: ['Ce qu\'il faut vendre ce jour-là', 'Ta part de l\'objectif de l\'année pour ce jour, plus le rattrapage si tu es en retard.', 'Objectif de l\'année × saison du mois × jour de la semaine × vacances et événements. Le retard est réparti jusqu\'à la fin du mois, ou sur 30 jours s\'il reste peu de jours ouverts. L\'effet des vacances et des événements est une hypothèse de départ.'],
  gps_arrivee: ['Arrivée prévue', 'Tes ventes de l\'année si tu continues au même rythme.', 'Déjà vendu + objectif des jours qui restent × (vendu ÷ attendu à ce jour). Affiché à partir de 14 jours de ventes.'],
  gps_effet: ['Pourquoi vendre plus que la dépense ?', 'Sur 100 € vendus, une partie part tout de suite en produits et en frais de carte. Il faut donc vendre plus que la dépense pour la couvrir.', 'Dépense de l\'année ÷ ce qui te reste sur 1 € vendu. Exemple avec 0,67 € : 1 000 € de dépense demandent environ 1 490 € de ventes hors taxes.'],
  point_mort: ['Le point mort', 'Les ventes qu\'il faut faire pour ne rien perdre. En dessous, tu perds de l\'argent. Au-dessus, tu en gagnes.', 'Toutes tes charges ÷ ce qui te reste sur 1 € vendu, une fois les produits et les frais de carte payés.'],
  objectif: ['L\'objectif de l\'année', 'Les ventes que tu veux faire dans l\'année. L\'écart avec le point mort, c\'est ta marge de sécurité.', 'Ton objectif de départ, plus ou moins l\'effet de ce que tu as signalé (embauche, investissement, coup dur…).'],
  ht_ttc: ['Hors taxes ou TTC ?', 'TTC : ce que paie le client, comme sur la caisse. Hors taxes (HT) : ce qui est vraiment pour toi, une fois la TVA retirée.', 'TTC = HT × (1 + TVA moyenne). La TVA moyenne vient de tes ventes des 90 derniers jours quand elles sont connues.'],
  // ---- Copilote
  reste: ['Il te reste', 'Ce que la journée te laisse une fois tout payé, avant impôt.', 'Ventes hors taxes − produits − frais de carte − équipe − loyer − autres frais − ta rémunération − prêts. Les frais du mois sont divisés par le nombre de jours ouverts.'],
  part_equipe: ['Le poids de l\'équipe', 'Sur 100 € vendus hors taxes, combien paient l\'équipe. Plus c\'est bas, plus il te reste.', 'Salaires et charges de l\'employeur ÷ ventes hors taxes. Un jour à venir est comparé à ton objectif. Le repère se règle dans Chiffres › Réglages.'],
  part_produits: ['Le poids des produits', 'Sur 100 € vendus hors taxes, combien paient la nourriture et les boissons.', 'Ventes de chaque plat × coût de sa fiche technique ÷ ventes hors taxes. Sans fiches, c\'est ton estimation.'],
  prevision: ['Les ventes prévues', 'Une estimation, pas une promesse.', 'Mêmes jours des dernières semaines et de l\'année précédente, corrigés par la météo. Sans historique, c\'est ton objectif.'],
  comparer: ['Comparer deux années', 'Chaque jour est comparé au même jour de la semaine, 52 semaines plus tôt : un samedi avec un samedi.', 'Écart = ventes de cette année ÷ ventes de l\'an dernier − 1, seulement sur les jours présents les deux années.'],
  fin_mois: ['La fin du mois', 'Où tu arrives si le reste du mois se passe comme prévu.', 'Ventes déjà saisies + prévision des jours qui restent.'],
  // ---- Équipe
  masse_salariale: ['Masse salariale', 'Ce que l\'équipe te coûte vraiment : salaires bruts et charges de l\'employeur.', 'Heures prévues ou pointées × salaire horaire, heures sup majorées, plus les charges. Estimation : ton cabinet de paie donne le chiffre exact.'],
  heures_conseillees: ['Heures conseillées', 'Le nombre d\'heures d\'équipe que tes ventes prévues peuvent payer.', 'Ventes visées × ton repère d\'équipe ÷ coût moyen d\'une heure. Jamais moins que les contrats et que ton minimum par jour.'],
  cagnotte: ['La cagnotte de primes', 'Elle se remplit quand les ventes du trimestre dépassent l\'objectif, et redescend en cas de retard. Sous l\'objectif, aucune prime.', 'Marge gagnée au-dessus de l\'objectif × part de l\'équipe, charges de l\'employeur déduites.'],
  ma_part: ['Ma part', 'Une estimation brute de ta prime, à ce jour. Elle est due seulement si l\'objectif du trimestre est dépassé.', 'Selon tes heures au contrat et ta ponctualité, plus les objectifs gagnés. Le détail est juste en dessous.'],
  // ---- Brigade
  prime_cost: ['Le prime cost', 'Tes deux plus grosses dépenses réunies : les produits et l\'équipe. Repère courant en restauration : sous 60 à 65 %.', '(Coût des produits + coût de l\'équipe) ÷ ventes hors taxes.'],
  food_cost: ['Coût matière', 'Sur 100 € vendus hors taxes, combien partent en nourriture et en boissons.', 'Quantités vendues × coût des fiches techniques ÷ ventes hors taxes. Le vrai coût se confirme à l\'inventaire.'],
  marge_brute: ['La marge brute', 'Ce qu\'il reste sur le prix d\'un plat une fois les produits payés. Tu vises 68 % en cuisine, 75 % au bar et en vin.', '(Prix hors taxes − coût des produits) ÷ prix hors taxes.'],
  cout_portion: ['Coût d\'une portion', 'Ce que te coûtent les produits d\'une seule assiette ou d\'un seul verre.', 'Quantité de chaque ingrédient × dernier prix payé, divisée par le nombre de portions.'],
  prix_propose: ['Prix proposé', 'Le prix à afficher pour atteindre ta marge. Tu restes libre d\'en choisir un autre.', 'Coût d\'une portion ÷ (1 − marge visée), plus la TVA.'],
  couverture: ['Ventes couvertes par des fiches', 'La part de tes ventes dont l\'appli connaît le coût. Plus elle est haute, plus le coût matière est fiable.', 'Ventes des plats qui ont une fiche complète ÷ ventes totales.'],
  // ---- Caisse
  ca_ttc: ['Chiffre d\'affaires TTC', 'Tout ce que les clients ont payé, TVA comprise, annulations déduites.', 'Somme des tickets − avoirs, sur la journée comptable. Les pourboires ne comptent pas.'],
  ca_ht: ['Chiffre d\'affaires hors taxes', 'Ce qui est vraiment pour le restaurant, une fois la TVA retirée. C\'est lui qui sert à calculer tes marges.', 'Ventes TTC − TVA de chaque taux.'],
  ticket_moyen: ['Ticket moyen', 'Ce que rapporte une note en moyenne.', 'Ventes TTC ÷ nombre de tickets payés. Une vente annulée ne compte pas.'],
  couverts: ['Couverts', 'Le nombre de personnes servies, tel qu\'il est noté à l\'ouverture des tables.'],
  avoirs: ['Avoirs', 'Les ventes annulées après encaissement. Un ticket ne s\'efface jamais : un avoir vient l\'annuler, et les deux restent dans le journal.'],
  en_cours: ['En cours', 'Les notes ouvertes, pas encore payées. Elles ne sont pas dans le chiffre d\'affaires.'],
  journee_comptable: ['Journée comptable', 'Une vente faite après minuit compte pour la soirée d\'avant, jusqu\'à l\'heure de bascule réglée dans la caisse.'],
  // ---- Documents
  echeance: ['Date limite de paiement', 'Le dernier jour pour payer la facture.', 'Dans l\'ordre : la date que tu as fixée, le délai réglé sur la fiche du fournisseur, la date lue sur la facture, sinon 30 jours.'],
  // ---- Hygiène
  dlc: ['Date limite', 'Après cette date, le produit ne doit plus être servi. Un produit ouvert ou décongelé ne dépasse jamais la date écrite sur son emballage.'],
  temp_reception: ['Température à la livraison', 'Au-dessus de la limite, refuse le produit : le froid a été coupé pendant le transport.', 'Un seul produit de chaque type suffit. L\'appli ouvre un écart toute seule si c\'est trop chaud.'],
  ecart: ['Un écart', 'Quelque chose d\'anormal en hygiène : trop chaud, produit abîmé, panne… Il se ferme en disant ce que tu as fait. L\'inspecteur regarde surtout ça.'],
};
export const memo = id => (MEMOS[id] ? `<span class="memo" role="button" tabindex="0" data-memo="${id}" aria-label="C'est quoi ? ${MEMOS[id][0].replace(/"/g, '')}">?</span>` : '');

const fermer = () => { const b = document.getElementById('memo-boite'); if (!b) return false; b.remove(); return true; };
export function montrerMemo(ancre) {
  const m = MEMOS[ancre.dataset.memo], deja = document.getElementById('memo-boite'); if (!m) return;
  const meme = deja?._ancre === ancre; fermer(); if (meme) return;
  const b = document.createElement('div'); b.id = 'memo-boite'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-label', m[0]); b._ancre = ancre; b.tabIndex = -1;
  b.innerHTML = `<strong></strong><p></p>${m[2] ? '<p class="memo-calcul"><b>Le calcul :</b> <span></span></p>' : ''}<button type="button">Compris</button>`;
  b.querySelector('strong').textContent = m[0]; b.querySelector('p').textContent = m[1]; if (m[2]) b.querySelector('span').textContent = m[2];
  (ancre.closest('dialog[open]') || document.body).appendChild(b);                 // au-dessus d'une fenêtre ouverte
  const r = ancre.getBoundingClientRect(), L = Math.min(330, innerWidth - 24); b.style.width = L + 'px';
  b.style.left = Math.max(12, Math.min(innerWidth - L - 12, r.left + r.width / 2 - L / 2)) + 'px';
  const h = b.offsetHeight; b.style.top = Math.max(12, r.bottom + 8 + h > innerHeight - 12 && r.top - h - 8 > 12 ? r.top - h - 8 : Math.min(r.bottom + 8, innerHeight - h - 12)) + 'px';
  b.querySelector('button').onclick = () => { fermer(); ancre.focus?.(); }; b.focus({ preventScroll: true });
}
if (typeof document !== 'undefined' && !window.__memos) {
  window.__memos = true;
  document.addEventListener('click', e => {
    const a = e.target.closest?.('[data-memo]');
    if (a) { e.preventDefault(); e.stopPropagation(); montrerMemo(a); return; }        // posé dans un lien ou un bouton : il ne l'ouvre pas
    if (!e.target.closest?.('#memo-boite')) fermer();
  }, true);
  document.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-memo]')) { e.preventDefault(); e.stopPropagation(); montrerMemo(e.target); }
    if (e.key === 'Escape' && fermer()) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  addEventListener('scroll', e => { const b = document.getElementById('memo-boite'); if (b && !b.contains(e.target)) fermer(); }, true);
}
