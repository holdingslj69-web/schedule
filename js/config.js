// Paramètres de l'appli Schedule.
export const CONFIG = {
  etablissement: 'Les Petits Potins',
  appUrl: 'https://holdingslj69-web.github.io/schedule/',
  supabaseUrl: 'https://hgxpvmviywaudtrhosdl.supabase.co',
  // Clé publique : faite pour être dans le navigateur, la sécurité est assurée par les règles de la base.
  supabaseKey: 'sb_publishable_sA5e3dexYC4CpD461MWGPQ_NGA6YTee',
  // Adresse technique des comptes salariés (aucun e-mail n'y est envoyé)
  domaineSalaries: 'salaries.schedule.invalid',
  // Créneaux rapides proposés dans le formulaire
  creneaux: [
    { label: 'Ouverture', start: '07:30', end: '15:00', pause: 30 },
    { label: 'Midi', start: '10:30', end: '15:30', pause: 0 },
    { label: 'Journée', start: '09:00', end: '17:30', pause: 30 },
    { label: 'Soir', start: '17:00', end: '00:30', pause: 30 },
    { label: 'Coupure', start: '10:30', end: '15:00', pause: 0, start2: '18:30', end2: '23:30' },
  ],
};
