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
- Après une modification : incrémenter `CACHE` dans `sw.js` (et `version` dans `js/config.js` si l'interface change).
- Pied de page commun sur chaque page (version + À propos · Mentions légales · CGV · Confidentialité) : `<footer class="pied-bistrot" data-appli="schedule">`, rempli par `js/applis.js` ; la page légale est celle de la caisse (`/caisse/legal.html`).
