# Schedule

Planning du personnel du Bistrot : appli web installable (PWA), 100 % gratuite.

**Espace gérant** : planning de la semaine (coupures, créneaux rapides, copie de semaine), contrôles Code du travail + convention HCR, publication, demandes d'absence à valider, équipe et accès des salariés, pointages, comptage des retards (semaine, mois, année) et récap mensuel pour la paie (export CSV), impression des horaires et de la feuille de décompte.

**Espace salarié** : planning publié (le sien et celui de l'équipe), ajout à l'agenda, demandes ouvertes par l'administrateur + absences de droit, justificatifs, compteurs (CP…), code PIN de pointage, changement de mot de passe.

**Alertes** (gérant, managers, administrateurs) : cloche 🔔 en haut de l'écran et notifications sur le téléphone (appli installée). Demandes à valider, absences déclarées, justificatifs, salarié pas arrivé ou en retard (seuil réglable, 15 min par défaut), départ non pointé, durée maximale dépassée, code pointeuse bloqué, planning de la semaine suivante pas publié, titre de travail qui expire, fin de CDD. Chacun choisit les siennes dans Réglages (ou depuis la cloche).

**Pointeuse** (`pointeuse.html`) : le pointage se fait uniquement sur la tablette de l'établissement, avec le code PIN du salarié.

## Comptes
Le gérant crée un identifiant pour chaque salarié et génère un code (valable 7 jours). Le salarié choisit son mot de passe à la première connexion. Mot de passe oublié : nouveau code.

## Hébergement (gratuit)
- Fichiers : GitHub Pages.
- Données : Supabase (offre gratuite, région Paris). `supabase/schema.sql` puis `supabase/v2.sql` à `v15.sql`, dans l'ordre.
- Fonction serveur `supabase/functions/compte-salarie` (activation des comptes) : à déployer avec « Verify JWT » désactivé.
- Fonction serveur `supabase/functions/notifier` (envoi des notifications) : à déployer avec « Verify JWT » désactivé. Les clés de notification se créent toutes seules au premier appel.
- Paramètres : `js/config.js`.

L'offre gratuite de Supabase met le projet en pause après 7 jours sans utilisation : le relancer depuis le tableau de bord.
