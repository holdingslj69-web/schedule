# Schedule

Planning du personnel des Petits Potins : appli web installable (PWA), 100 % gratuite.

**Espace gérant** : planning de la semaine (coupures, créneaux rapides, copie de semaine), contrôles Code du travail + convention HCR, publication, demandes d'absence à valider, équipe et accès des salariés, pointages et récap mensuel pour la paie (export CSV), impression des horaires et de la feuille de décompte.

**Espace salarié** : planning publié (le sien et celui de l'équipe), ajout à l'agenda, pointage arrivée/départ, demandes (congés payés, jour off, soirée off, indisponibilité), solde de congés, changement de mot de passe.

## Comptes
Le gérant crée un identifiant pour chaque salarié et génère un code (valable 7 jours). Le salarié choisit son mot de passe à la première connexion. Mot de passe oublié : nouveau code.

## Hébergement (gratuit)
- Fichiers : GitHub Pages.
- Données : Supabase (offre gratuite, région Paris). `supabase/schema.sql` puis `supabase/v2.sql`.
- Fonction serveur `supabase/functions/compte-salarie` (activation des comptes) : à déployer avec « Verify JWT » désactivé.
- Paramètres : `js/config.js`.

L'offre gratuite de Supabase met le projet en pause après 7 jours sans utilisation : le relancer depuis le tableau de bord.
