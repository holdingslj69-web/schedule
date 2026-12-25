# Le Bistrot — dépôt « schedule » (Schedule : planning, pointeuse, équipe)

Appli maison de Yannis Vacherie pour l'équipe de son bistrot **Les Petits Potins** (« Le Bistrot », Lyon 6e). Concurrent maison de Skello.
Toujours **répondre en français**, simplement. Yannis n'est pas développeur : il veut le résultat, pas la technique.

## Règles permanentes
- **Droit du travail** : convention collective HCR, compteurs légaux (heures sup, CP, repos, repas), registre du personnel, absences légales.
- **RGPD** : chaque salarié ne voit et ne modifie que ce qui le concerne ; données minimales ; pointage sans géolocalisation ni photo.
- **Toujours des outils gratuits.** Ne jamais saisir de mot de passe, clé ou code à la place de Yannis.

## Où tourne l'appli
- **Site unique Cloudflare Pages** (projet `le-bistrot`, construit depuis le dépôt `caisse`) : `/schedule/`. Chaque push ici est repris automatiquement (synchro toutes les 30 min, ou relance manuelle du workflow « Synchro Schedule » dans le dépôt caisse).
- **GitHub Pages** en secours : https://holdingslj69-web.github.io/schedule/
- **Base** : Supabase projet `schedule` (hgxpvmviywaudtrhosdl), partagé avec la caisse et Brigade. Scripts SQL dans `supabase/`.
- Pointeuse : `pointeuse.html`, uniquement sur la tablette fixe du Bistrot.
- Relevés d'heures signés (v18) : table `releves` (scellée, jamais supprimée), signature salarié (compte + code pointeuse) et contresignature employeur, envoi automatique le lundi 8 h (pg_cron `schedule-releves`). Ne jamais permettre de modifier un relevé signé.

## Organisation du code
- Vanilla JS (modules ES), sans étape de construction : `js/app.js`, `js/gerant.js`, `js/salarie.js`, `js/pointeuse.js`…
- Thème commun « Fidèles » : `css/bistrot.css` et `css/applis.css`, **mêmes fichiers que dans le dépôt caisse** ; menu des applis : `js/applis.js` (même fichier).
- Après une modification : incrémenter `CACHE` dans `sw.js`.

## Version commerciale (v21)
- `CONFIG.commercial` (js/config.js) : false pour le Bistrot ; true pour la version vendue (inscription, essai, abonnement, `legal.html`, `decouvrir.html`, pas de liens vers les applis du Bistrot). `js/applis.js` en tient compte (même fichier dans le dépôt caisse).
- Base : `supabase/v21.sql` (tables `etablissements`, `acceptations` ; blocage après essai par déclencheurs sur shifts/employees/published_weeks, sauf codes et pointeuse ; fonctions `editeur_*` réservées au SQL Editor).
- Tests : `bash tests/lancer.sh` (Postgres local jetable, socle `tests/00_socle.sql`, étanchéité entre établissements) ; tout nouveau script doit passer ces tests.
- Contrats, courriers, essai, heures, paie, mutuelle, DPAE : toujours la note 📌 `aVerifier('…')` (js/ui.js) — ce sont des modèles et des calculs indicatifs à faire vérifier par l'expert-comptable ou un juriste.

## Planning imprimé, image, dossier du salarié (v22, version 1.56)
- Impression : `js/miseEnPage.js` (aperçu A4 paysage, « Ajuster à une page », taille, marges, place ; réglages gardés sur l'appareil). Les styles `#print .pp-*` valent aussi pour `.pp-zone`.
- Envoi à l'équipe : `js/planningImage.js` dessine le planning en PNG (canvas) ; partage de fichier (navigator.share), enregistrement ou copie ; le texte reste en secours.
- Dossier du salarié : `js/dossier.js` (liste des documents d'embauche et de départ, modèles imprimables, statuts, scans), base `supabase/v22.sql` (tables `dossier_documents`, `dossier_salaries`, stockage privé `dossiers`, `dossier_valider` qui archive au départ). Tests `tests/20_dossier_salarie.sql`. Toujours la note 📌 sur les modèles.

## Coût du personnel pour Brigade (v23)
- `supabase/v23.sql` : `cout_personnel_jours(début, fin)` (lecture seule, `est_admin()`), utilisé par le point du soir de Brigade (prime cost). Même règles que `js/cout.js` : toute évolution du calcul doit être faite aux deux endroits. Tests `tests/30_cout_personnel.sql`.

## Tableau de bord commun (v24)
- `supabase/v24.sql` : `tableau_equipe()` (lecture seule, `peut_gerer()`, nombres seulement), utilisé par le tableau de bord du dépôt caisse (`/caisse/tableau/`). Tests `tests/40_tableau_equipe.sql`.
- `js/applis.js` (même fichier que la caisse) contient l'entrée « Tableau de bord » du menu des applis.

## Cagnotte de primes (v25, version 1.57)
- Décision de Yannis (23/12/2026) : pas de paliers, une cagnotte qui se remplit et redescend ; **aucune prime si l'objectif du trimestre n'est pas dépassé** (défis compris) ; sans lien avec la caisse (ventes recopiées chaque soir).
- `supabase/v25.sql` : tables `primes_*` (gérant et administrateurs), calcul uniquement dans la base (`primes_cagnotte`, `primes_parts`). `primes_moi()` = salarié (sa part seulement), `primes_pointeuse()` = tablette (jamais de part personnelle), `primes_cloturer()` fige les montants. Tests `tests/50_primes.sql`.
- **Module à part** `primes.html` + `js/primes-appli.js` (carte « Primes » de l'accueil et du menu des applis) : gérant et administrateurs = Aujourd'hui, Objectifs, Règles, Équipe ; les autres = leur prime. Objectifs (`primes_defis`) : général (ventes), toute l'équipe, cuisine, salle, par employé (`pour = 'employe'`, jamais montré aux collègues ni sur la tablette) ; `sens` min/max, `mode` cumul/releve.
- `js/primes.js` + `css/primes.css` : écrans communs ; dans Schedule, onglet Ma prime (salarié) et écran après le pointage d'arrivée. Tout marche sans la v25 (onglet salarié caché, pointeuse inchangée). Règlement = modèle 📌 à faire relire.

## Objectif de l'année (v26, version 1.58)
- `supabase/v26.sql` : table `primes_annees` (objectif HT, point mort, saison des 12 mois, force des jours ; gérant et administrateurs). `primes_annee_appliquer()` crée et recalcule les trimestres encore libres (ni commencés, ni montrés, ni clôturés) après chaque saisie, jamais sous le point mort. `primes_caps()` = objectif du jour ajusté (repère) ; la cagnotte reste calculée sur l'objectif fixe du trimestre. Tests `tests/60_objectif_annuel.sql`.
- Écran de saisie : remplacé par le GPS (v29, `js/gps.js`).

## Copilote (v27, version 1.59)
- Module `copilote.html` (gérant et administrateurs) : Aujourd'hui (résultat du jour en euros, point mort, alertes, fin de mois), Prévisions (14 jours), Comparer (année précédente, même jour de semaine = 364 jours), Réglages (charges, import CSV).
- `supabase/v27.sql` : `copilote_donnees()` rassemble ventes (Brigade > Primes > Copilote), coût matière et factures de Brigade, objectifs, réservations ; chaque source est facultative. Météo MET Norway par `pg_net` + `pg_cron` (toutes les 3 h, respecte `Expires`, jamais appelée par l'appareil), activée par le gérant qui accepte les conditions. Open-Meteo gratuit est interdit en usage commercial : ne pas l'utiliser.
- `js/copilote-calculs.js` : calculs purs, tests `node tests/copilote.mjs`. Les effets météo de départ sont des hypothèses, remplacées par l'observé.
- **Conseils** (`js/copilote-conseils.js`, testés par `tests/copilote.mjs`) : planning (ligne « ◎ Copilote » et note au-dessus de la grille : heures réparties selon les ventes prévues, contrats toujours comptés, minimum par jour `heures_min`) ; primes (`js/copilote-primes.js`, bouton « Demander son avis » : réalisme de l'objectif jugé seulement sur de vraies ventes, objectifs produits déjà atteints environ 3 semaines sur 10, prime = 40 % de la marge gagnée charges comprises, jamais d'alcool, rien par employé sans chiffres individuels).

## Contrôle des calculs (v28, version 1.60)
- **Une seule règle par calcul.** Coût d'une semaine : `semaineSalarie` / `repartir` (`js/cout.js`) = `cout_personnel_jours` (`supabase/v28.sql`), toujours modifiés ensemble : entrée et sortie (registre), jours non payés, absences, congés payés comptés pour les heures sup. Heures d'un jour pour la paie : `minutesJour` (`js/compteurs.js`) : pointées, sinon prévues, zéro si absent.
- Bas du planning (`lignesArgent`, `js/gerant.js`) : ventes prévues et point mort en TTC et HT, coût de l'équipe sans TVA. Charges : Copilote › Réglages dès qu'ils sont enregistrés (`copilote_reglages.valide`), sinon Schedule › Réglages. TVA moyenne : ventes réelles des 90 derniers jours, sinon objectif de l'année, sinon Réglages. Un chiffre qui ne peut pas être juste n'est pas affiché.
- Météo dans la grille : `copilote_meteo_jours()` (gérant et responsables).
- Repas : `valeurRepas()` applique le minimum garanti du mois (tableau à compléter à chaque hausse).
- Tests à la main : `tests/80_controle_calculs.sql`, `tests/cout.mjs`.

## Objectif de l'année partout, cloche (version 1.61)
- Décision de Yannis (24/12/2026) : **pas de réglage en plus** ; les chiffres suivent l'objectif de l'année. Poids de l'équipe (planning, Heures du mois, Copilote) = coût ÷ `attendu()` (`js/copilote-calculs.js`) : vendu, sinon objectif du jour **de départ** (l'ajusté est affiché à part : un retard ferait baisser le taux à tort), sinon prévision. Repère = `seuil_equipe` du Copilote. S'il manque des ventes un jour ouvert, aucun taux sur la période.
- Heures conseillées : total calé sur l'objectif, répartition selon la prévision (`repartirObjectif`).
- Cloche : nouvelles en haut, anciennes repliées par sujet ; `modal({ haut: true })` met les boutons en haut, toujours visibles.

## Autour de toi (version 1.63)
- `js/evenements.js` (tests `node tests/evenements.mjs`) : vacances (service-public.gouv.fr, connues jusqu'à l'été 2028), fêtes calculées, ponts, grands événements de Lyon écrits à la main (**à relire chaque trimestre**, sources en tête du tableau). Aucun service extérieur appelé. Rien pour la version commerciale hors fêtes et fériés, tant que la ville du client n'est pas connue. Affichage seulement : n'influence pas encore les prévisions du Copilote.

## Un seul endroit pour les chiffres (version 1.64)
- `copilote.html` s'appelle « Chiffres » (gérant et administrateurs), avec l'essentiel de l'ancien tableau de bord (`tableau_equipe`). L'onglet « Comparer » n'apparaît qu'avec `JOURS_POUR_COMPARER` jours vendus ayant leur équivalent 52 semaines plus tôt. Primes s'ouvre par le menu de Schedule.

## GPS du restaurant (v29, version 1.65)
- Décision de Yannis (24/12/2026, « B, oui ») : deux chiffres par an (point mort, objectif), couleur 🟢 🟠 🔴, bouton « Il se passe quelque chose » (`gps_decisions` : embauche, investissement, coup dur, fermeture, charge en moins). Point mort **et** objectif bougent du même montant ; les jours passés ne bougent jamais ; un trimestre annoncé ou commencé garde son objectif de prime.
- Tout le calcul est dans `supabase/v29.sql` : `gps_route` (jour par jour : saison × jour × `facteurs` des vacances et événements, puis décisions dans l'ordre), `gps_etat`, `gps_essayer` (rien d'enregistré), `gps_decider`, `gps_annuler`. Les trimestres de primes en découlent (`primes_annee_mois`, poids figés dans `primes_trimestres.jours`). Effet d'une dépense = coût de l'année ÷ `gps_marge`. Tests `tests/90_gps.sql`.
- Écrans : `js/gps.js` (onglet GPS de `copilote.html`, bandeau et ligne « À vendre » du planning). L'onglet Année des Primes a disparu. L'équipe ne voit jamais le point mort : sa couleur vient de l'avance du trimestre (`phraseEtat`).
- `EFFETS` de `js/evenements.js` = hypothèses de départ, à remplacer par l'observé quand il y aura assez de ventes.

## Petits « ? » (`js/memo.js`, même fichier dans les deux dépôts)
- `memo('id')` à côté de chaque chiffre important ; textes dans `MEMOS`. **Un calcul qui change = son mémo change aussi.** Tout nouveau chiffre important a son « ? ».

## Suite vendue : modules, paiement, console (v30, version 1.66)
- Demande de Yannis (25/12/2026) : une suite complète, même base pour tous les modules, Les Fidèles compris ; Schedule vendue en premier. La caisse n'est pas au catalogue (certificat ou attestation à régler).
- `supabase/v30.sql` : `suite_modules` (prix, en vente ou non), `suite_abonnements`, `module_ok(restaurant, module)` = **seule règle** d'accès à un module payé (à appeler par chaque module avant sa mise en vente ; « interne » = tout ouvert). Tests `tests/95_suite.sql`.
- Paiement : fonction serveur `supabase/functions/abonnement-stripe` (sans « Verify JWT », secrets saisis par Yannis), activée par `CONFIG.produit.paiementAuto`. Test `tests/abonnement-stripe.mjs` (Stripe imité).
- Aide : `js/aide-client.js` (Réglages, version vendue). Console : `console.html` + `js/console.js`, compte ajouté par `select editeur_ajouter('…')` dans le SQL Editor, double authentification contrôlée par la base.
- Dépannage : ouvert par le client (72 h au plus), lecture seule, tracé et visible par lui ; jamais salaires, contrats, bulletins ni codes. Ne jamais contourner. Une réponse préparée par l'IA est un `brouillon`, invisible du client tant que Yannis ne l'envoie pas.
- Reste à faire : passer Les Fidèles (projet Supabase à part, un seul restaurant, code hors dépôt) sur cette base ; brancher `module_ok` dans les modules du dépôt caisse ; retirer le nom du Bistrot de leurs écrans.
