# Schedule

Planning du personnel des Petits Potins : appli web installable (PWA), gratuite.

- **Gérant** (`index.html`) : équipe, planning de la semaine, contrôles Code du travail et convention HCR, publication, impression des horaires à afficher et de la feuille de décompte à émarger, export des données.
- **Salarié** (`voir.html?t=…`) : lien personnel, sans compte, pour voir ses horaires publiés (et ceux de l'équipe), et les ajouter à son agenda.

## Hébergement (gratuit)
- Fichiers statiques : GitHub Pages.
- Données : Supabase (offre gratuite, région Paris). Schéma : `supabase/schema.sql`.
- Paramètres : `js/config.js` (nom de l'établissement, URL et clé publique Supabase, créneaux rapides).

Sans configuration Supabase, l'appli tourne en « mode essai » : les données restent dans le navigateur.

## Bon à savoir
- L'offre gratuite de Supabase met le projet en pause après 7 jours sans aucune utilisation : il suffit de le relancer depuis le tableau de bord.
- Après la création du compte gérant, désactiver les inscriptions dans Supabase (Authentication > Sign In / Providers > « Allow new users to sign up ») pour que personne d'autre ne puisse créer de compte.
