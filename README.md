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
- Données : Supabase (offre gratuite, région Paris). `supabase/schema.sql` puis `supabase/v2.sql` à `v18.sql`, dans l'ordre.
- Fonction serveur `supabase/functions/compte-salarie` (activation des comptes) : à déployer avec « Verify JWT » désactivé.
- Fonction serveur `supabase/functions/notifier` (envoi des notifications) : à déployer avec « Verify JWT » désactivé. Les clés de notification se créent toutes seules au premier appel.
- Paramètres : `js/config.js`.

L'offre gratuite de Supabase met le projet en pause après 7 jours sans utilisation : le relancer depuis le tableau de bord.

## Qui voit quoi (v16)
- **Salarié** : son planning et le planning publié de l'équipe (prénom, initiale, horaires, « absent » sans motif), ses demandes et justificatifs, ses pointages, son solde de CP, ses fiches de paie, son code pointeuse. Pointage uniquement sur la tablette.
- **Manager** : planning, pointages, demandes, compteurs et alertes de l'équipe, sauf ses propres pointages et demandes. Pas de salaires, registre, fiches de paie, réglages ni comptes.
- **Administrateur** : tout, sauf ses propres pointages, demandes, salaire et niveau d'accès.
- **Gérant propriétaire** : tout.

Depuis v16, les nouvelles fonctions SQL ne sont plus exécutables par défaut : chaque fonction doit donner ses droits (`grant execute … to authenticated`).

## Relevés d'heures signés (v18)
- **Décompte hebdomadaire** (convention HCR, art. D3171-8 du Code du travail) calculé en direct depuis la pointeuse : arrivées/départs, pauses, heures, prévu, absences. Gérant : Heures › « ✍️ Relevés d'heures à signer » (ou menu du logo) : choix de la semaine (26 semaines), état des signatures, impression (signatures électroniques imprimées, ou cases à signer à la main), envoi pour signature, contresignature de l'employeur.
- **Chaque lundi à 8 h** (heure de Paris, tâche `schedule-releves`) : le relevé de la semaine précédente part à chaque salarié qui a un compte (alerte `releve`, notification avec lien direct `?vue=releves`).
- **Signature électronique simple** (art. 1366 et 1367 du Code civil) : compte personnel + code pointeuse + case « Je certifie… », sur le contenu affiché (empreinte SHA-256 vérifiée côté base). Contestation possible avec explication (alerte `releve_conteste` aux responsables).
- **Trace** : table `releves`, jamais supprimable ; un relevé signé n'est plus modifiable ; une heure corrigée après signature crée une nouvelle version (l'ancienne reste, statut « remplacé »). À conserver au moins 1 an.
- Notifications ouvertes aux salariés (`push_abonner`), clé publique lue par la base (`push_cle`).
