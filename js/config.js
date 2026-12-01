// Paramètres de l'appli. Si supabaseUrl est vide, l'appli tourne en « mode essai »
// (données gardées sur l'appareil uniquement).
export const CONFIG = {
  etablissement: 'Les Petits Potins',
  supabaseUrl: 'https://hgxpvmviywaudtrhosdl.supabase.co',
  // Clé publique (anon / publishable) : elle est faite pour être dans le navigateur,
  // la sécurité est assurée par les règles RLS de la base.
  supabaseKey: 'sb_publishable_sA5e3dexYC4CpD461MWGPQ_NGA6YTee',
  // Créneaux rapides proposés dans le formulaire
  creneaux: [
    { label: 'Ouverture', start: '07:30', end: '15:00', pause: 30 },
    { label: 'Midi', start: '10:30', end: '15:30', pause: 0 },
    { label: 'Journée', start: '09:00', end: '17:30', pause: 30 },
    { label: 'Soir', start: '17:00', end: '00:30', pause: 30 },
  ],
};
