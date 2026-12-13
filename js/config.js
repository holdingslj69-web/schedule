// Paramètres de l'appli Schedule.
export const CONFIG = {
  version: '20.1',   // 20 = dernier script de la base (supabase/v20.sql), .x = évolutions de l'appli ; affichée en bas des pages
  etablissement: 'Le Bistrot',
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
