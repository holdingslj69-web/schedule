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
- Données : Supabase (offre gratuite, région Paris). `supabase/schema.sql` puis `supabase/v2.sql` à `v20.sql`, dans l'ordre.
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

## Mutuelle et préparation de la paie (v20)
- **Réglages › 🩺 Mutuelle d'entreprise** (`js/mutuelle.js`, tables `mutuelle` et `mutuelle_salaries`, administrateurs) : organisme, cotisation (€ ou % du PMSS), part employeur (50 % minimum, L911-7), option famille ; situation de chaque salarié (affilié seul / famille, dispensé avec motif légal, demande écrite et justificatif, versement santé pour un contrat court) ; points à régler signalés.
- **Heures › Récap du mois** : repas comptés automatiquement depuis les heures pointées (celles des relevés signés) et valorisés (avantage en nature HCR), retenue estimée des absences sans solde ou injustifiées, part salariale de mutuelle, brut et net estimés, relevés signés de la semaine. Colonnes HS : seulement les heures en plus du contrat. Repris dans l'assistant TESE et le CSV.
- **Fiche salarié** : net estimé avant impôt sous le brut, avec la mutuelle réelle (`js/salaire.js`, `paieMois`).

## Période d'essai, contrats et courriers (v19)
- **Alerte `periode_essai`** (administrateurs, tâche `schedule-essais` toutes les heures à partir de 9 h) : 1 semaine avant la fin de l'essai (renouvellement à faire signer ou lettre de fin), et 1 semaine avant le dernier jour pour prévenir quand le délai de prévenance est de 2 semaines ou 1 mois (L1221-25). Rappel aussi dans Registre › « À compléter ».
- **Fiche du registre** : durée de l'essai avec calcul de la fin et contrôle du maximum légal (`js/essai.js` : CDI 2/3/4 mois selon niveau HCR, CDD 1 jour par semaine plafonné, apprentissage 45 jours ; pas de renouvellement en niveau I échelon 1), clause de renouvellement, renouvellement, issue ; adresse du salarié, motif du CDD, personne remplacée, répartition des heures (temps partiel).
- **Salaire** (`js/salaire.js`) : fiche salarié avec base horaire 35 / 39 / 42 / 43 h (ou temps partiel) et taux horaire de base ; salaire mensuel calculé (mensualisation 52/12, heures sup HCR +10 % / +20 % / +50 %), contrôle du minimum conventionnel et du contingent de 360 h. Le contrat reprend ce détail et la clause de forfait en heures.
- **Registre › 📄 Contrats** (`js/contrats.js`) : CDI, CDD, contrat d'extra (CDD d'usage), avenant de renouvellement de CDD, lettre de renouvellement d'essai (avec mention manuscrite du salarié), lettre de fin d'essai (délai de prévenance calculé), lettre de confirmation. Pré-remplis depuis la fiche salarié (heures, salaire), le registre et les infos Employeur (signataire, Urssaf, retraite complémentaire, prévoyance, mutuelle) ; ce qui manque reste en blanc. Impression A4 portrait. Apprentissage et professionnalisation : Cerfa officiels.

## Relevés d'heures signés (v18)
- **Décompte hebdomadaire** (convention HCR, art. D3171-8 du Code du travail) calculé en direct depuis la pointeuse : arrivées/départs, pauses, heures, prévu, absences. Gérant : Heures › « ✍️ Relevés d'heures à signer » (ou menu du logo) : choix de la semaine (26 semaines), état des signatures, impression (signatures électroniques imprimées, ou cases à signer à la main), envoi pour signature, contresignature de l'employeur.
- **Chaque lundi à 8 h** (heure de Paris, tâche `schedule-releves`) : le relevé de la semaine précédente part à chaque salarié qui a un compte (alerte `releve`, notification avec lien direct `?vue=releves`).
- **Signature électronique simple** (art. 1366 et 1367 du Code civil) : compte personnel + code pointeuse + case « Je certifie… », sur le contenu affiché (empreinte SHA-256 vérifiée côté base). Contestation possible avec explication (alerte `releve_conteste` aux responsables).
- **Trace** : table `releves`, jamais supprimable ; un relevé signé n'est plus modifiable ; une heure corrigée après signature crée une nouvelle version (l'ancienne reste, statut « remplacé »). À conserver au moins 1 an.
- Notifications ouvertes aux salariés (`push_abonner`), clé publique lue par la base (`push_cle`).

## Version commerciale (v21, version 1.54)
Schedule peut être vendu à d'autres établissements. Le Bistrot n'est pas concerné : `commercial: false` dans `js/config.js`, et ses données sont marquées « interne » (illimité).

**Ce qui est prêt**
- **Inscription en ligne** (`index.html?inscription=1`) : nom de l'établissement, e-mail, mot de passe, acceptation **séparée** des CGU/CGV et de l'accord de traitement des données (RGPD art. 28), consentement **facultatif** aux communications (jamais pré-coché). Confirmation par e-mail, puis l'établissement se crée à la première connexion (`etablissement_creer`), avec preuve datée (`acceptations`).
- **Essai gratuit 30 jours**, bandeau des jours restants ; après l'essai + 7 jours de grâce, planning, équipe et publication **bloqués dans la base** (déclencheurs) ; pointeuse, relevés, demandes et export toujours possibles.
- **Prix** : 24,99 € HT par mois ou 249,90 € HT par an (2 mois offerts), par établissement, salariés illimités (`produit.prixMensuel`, `prixAnnuel`, `prix` dans js/config.js).
- **Abonnement** : bouton « S'abonner » → lien de paiement Stripe (`produit.lienPaiement`, avec l'identifiant du client) ; activation par l'éditeur dans le SQL Editor : `select editeur_activer('client@exemple.fr', '2027-12-31');`. Suivi : `select * from editeur_clients();`. Aussi `editeur_prolonger_essai`, `editeur_statut`.
- **Réglages › Mon établissement** : nom, créneaux rapides, pauses repas (propres à chaque établissement). **Réglages › Abonnement** : état, tarif, conditions acceptées (et nouvelle version à accepter), communications, résiliation (effet fin de période, données conservées 3 mois). **Export complet** (`etablissement_export`).
- **Pages** : `legal.html` (mentions, CGU/CGV, accord de traitement avec sous-traitants, confidentialité ; modèles à faire relire par un avocat) et `decouvrir.html` (présentation, tarif, FAQ).
- **Notes « à faire vérifier »** (📌) sur les contrats et courriers (écran + mention « modèle à faire contrôler » imprimée, décochable pour la version définitive), période d'essai, heures, préparation de la paie, mutuelle, DPAE.
- **Étanchéité entre établissements testée** : `tests/lancer.sh` (base PostgreSQL locale jetable, 21 contrôles), relancé par GitHub Actions.

**Pour lancer la vente (à faire par l'éditeur)**
1. Société d'édition, prix, assurance responsabilité civile professionnelle ; relecture de `legal.html` par un avocat.
2. Nouveau projet Supabase (région Paris, offre payante conseillée : pas de mise en pause, sauvegardes) : `schema.sql` puis `v2.sql` à `v30.sql` ; fonctions `compte-salarie`, `notifier` et `abonnement-stripe`.
   Authentication : inscriptions par e-mail activées, « Site URL » et « Redirect URLs » = adresse de l'appli, envoi des e-mails par un SMTP (ex. Brevo, gratuit jusqu'à 300 e-mails/jour) car l'envoi intégré de Supabase est très limité.
3. Nouveau site (ex. projet Cloudflare Pages à part, nom de domaine) avec `js/config.js` : `commercial: true`, `supabaseUrl`/`supabaseKey` du nouveau projet, `appUrl`, `produit` (prix, lien de paiement, support), `editeur`.
4. Lien de paiement Stripe (abonnement mensuel ou annuel) ; à chaque paiement, `editeur_activer(...)`.

## Documents du salarié, impression et envoi du planning (v22)
- **Équipe › 📂 Documents** : ce qu'il faut imprimer, faire signer et ranger à l'embauche (DPAE, contrat, informations R1221-34, note RGPD, mutuelle, titre de séjour, visite d'information, registre) et au départ (certificat de travail, solde de tout compte, attestation France Travail…). Valider le départ archive le salarié. Base : `supabase/v22.sql`.
- **Imprimer** : aperçu, tient sur une page A4 paysage, ou taille / marges / place au choix.
- **Envoyer** : le planning part en image (WhatsApp, SMS, e-mail).

## Coût du personnel par jour pour Brigade (v23)
- Fonction `cout_personnel_jours(début, fin)` (`supabase/v23.sql`), en lecture seule : coût de chaque jour, charges comprises, à partir des heures pointées (sinon prévues au planning). Même calcul que l'appli (`js/cout.js`) : salaire mensualisé, majorations HCR, heures complémentaires, extras + 10 % de congés payés.
- Sert au **point du soir** de Brigade (dépôt caisse) : coût matière + coût du personnel = prime cost.
- Réservée au gérant et aux administrateurs (elle contient les salaires) et limitée à son établissement. Tests `tests/30_cout_personnel.sql`.
- Estimation indicative, à faire valider par le cabinet de paie.

## Indicateurs de l'équipe pour le tableau de bord (v24)
- Fonction `tableau_equipe()` (`supabase/v24.sql`), en lecture seule : salariés prévus aujourd'hui, présents, partis, pas encore arrivés alors que leur service a commencé, demandes à valider, planning de la semaine prochaine publié ou non.
- Des nombres seulement (aucun nom ni salaire). Gérant, administrateurs et managers, limité à son établissement. Tests `tests/40_tableau_equipe.sql`.
- Affichés dans le tableau de bord commun (dépôt caisse, `/caisse/tableau/`).
