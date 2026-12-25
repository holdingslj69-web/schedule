// Paramètres de l'appli Schedule.
export const CONFIG = {
  // Version vendue à d'autres établissements : true = inscription en ligne, essai gratuit, abonnement, pages légales de Schedule,
  // sans les liens vers les applis du Bistrot. Le Bistrot garde false (son établissement est « interne », illimité).
  // Une version commerciale tourne sur son propre projet Supabase (voir README › Version commerciale).
  commercial: false,
  produit: {
    nom: 'Schedule',
    essaiJours: 30,                // doit être égal à abonnement_jours_essai() dans supabase/v21.sql
    prixMensuel: '24,99 € HT par mois',
    prixAnnuel: '249,90 € HT par an (2 mois offerts)',
    prix: '24,99 € HT par mois, ou 249,90 € HT par an (2 mois offerts), par établissement, salariés illimités',  // texte complet (CGV, abonnement)
    paiementAuto: false,           // true quand la fonction serveur « abonnement-stripe » est branchée : activation toute seule après le paiement
    lienPaiement: '',              // lien de paiement Stripe (Payment Link) créé par l'éditeur dans son tableau de bord Stripe
    support: '',                   // e-mail de support affiché aux clients
  },
  // Éditeur (société qui vend Schedule) : affiché dans les mentions légales, les CGU/CGV et l'accord de traitement
  editeur: {
    raison: '', forme: '', capital: '', siege: '', rcs: '', tva: '', directeur: '', email: '', telephone: '',
  },
  // Versions des documents acceptés à l'inscription (date de la version en vigueur de legal.html)
  documents: { cgu: '2026-12-15', dpa: '2026-12-15' },
  etablissement: 'Le Bistrot',   // nom par défaut ; chaque établissement règle le sien (Réglages › Mon établissement)
  version: '1.66',   // affichée dans le pied de page (avec CACHE de sw.js)
  appUrl: location.origin + '/schedule/',   // même site que la caisse (Cloudflare, ou GitHub en secours)
  supabaseUrl: 'https://hgxpvmviywaudtrhosdl.supabase.co',
  // Clé publique : faite pour être dans le navigateur, la sécurité est assurée par les règles de la base.
  supabaseKey: 'sb_publishable_sA5e3dexYC4CpD461MWGPQ_NGA6YTee',
  // Pauses repas du personnel : appliquées automatiquement quand un créneau couvre ces horaires
  pausesStaff: [
    { label: 'Déjeuner staff', start: '11:00', end: '11:30' },
    { label: 'Dîner staff', start: '18:00', end: '18:30' },
  ],
  // Créneaux rapides proposés dans le formulaire
  creneaux: [
    { label: 'Ouverture', start: '07:30', end: '15:00', pause: 30 },
    { label: 'Midi', start: '10:30', end: '15:30', pause: 0 },
    { label: 'Journée', start: '09:00', end: '17:30', pause: 30 },
    { label: 'Soir', start: '17:00', end: '00:30', pause: 30 },
    { label: 'Coupure', start: '10:00', end: '15:00', pause: 0, start2: '18:00', end2: '23:00' },
  ],
};
