# Mémoire des décisions — PlanB-Tools

> **À quoi sert ce fichier ?** C'est la mémoire des décisions fonctionnelles importantes :
> ce qui a été mis en place, quand, et surtout **pourquoi**. À lire avant de modifier ou
> retirer un comportement qui semble « bizarre » — il a souvent une raison précise.
> (Les chantiers abandonnés, eux, vivent dans `CHANTIERS-ARCHIVES.md`.)

---

## 💶 Caisse : verrou « Contrôle CA » (v107, déployé le 10/10/2026)

- **Quoi** : dans le module Caisse, les blocs **Mouvements**, **Clôture**, l'onglet
  **Comptage** et le bouton **Terminer la clôture** sont bloqués tant que le
  **Contrôle CA n'est pas à zéro** (tolérance 1 centime). Le bouton Enregistrer
  n'est jamais bloqué : on peut toujours sauvegarder une saisie en cours.
- **Pourquoi** : le 08/10/2026 chez Freddy, une clôture a été validée avec
  **870 € d'écart** au Contrôle CA. Le verrou force à corriger la saisie
  (CA, règlements) avant de pouvoir clôturer.
- **Où** : `caisse/index.html` — `isCaBloque()`, `isChampVerrouille()`,
  `toastCaBloque()`, classe CSS `body.ca-bloque`. Freddy et Liesel.
- **Ne pas retirer** sans décision explicite d'Eric.

## 💶 Caisse : CA pré-rempli et verrouillé depuis L'Addition (étape 1, v131, déployé le 01/11/2026)

- **Caisse : CA pré-rempli et verrouillé depuis L'Addition (étape 1), saisie
  manuelle de secours si la synchro est en panne ; étape 2 à venir = moyens de
  paiement.**
- **Pourquoi** : sur 35 journées comparées (analyse du 01/11), 29 identiques au
  centime, 4 fautes de frappe de l'équipe chez Freddy (0,01 à 0,23 €), et le
  20/10 faux côté L'Addition (jeton expiré à 18h30, CA de l'après-midi seulement).
  D'où la règle : **jamais de pré-remplissage à l'aveugle**.
- **Règle de fraîcheur** : service encore ouvert pour ce jour (`laddition_live`)
  → pris si pas d'erreur et synchro < 1 h ; jour passé (`laddition_ventes_jour`)
  → pris seulement si la dernière synchro est **après minuit** (L'Addition garde
  le service ouvert jusqu'à l'ouverture du lendemain ; le 20/10 est refusé).
  Sinon : saisie manuelle du ticket Z, avertissement orange.
- **Jour déjà enregistré avec un autre CA** : on garde l'enregistré, on affiche
  les deux et on propose « Prendre le CA L'Addition » (jamais d'écrasement
  silencieux). Lien « Saisir à la main » réservé à l'admin.
- **Traçabilité** : `caisse_controle.ca_source` ('laddition' | 'manuel') et
  `ca_laddition_le`. Les jours antérieurs au 01/11 sont à NULL.
- **Bouton « Actualiser depuis L'Addition »** : appelle l'edge function
  `laddition-live` depuis l'iPad (CORS ajouté) ; **anti-rafale 2 min** côté
  serveur car la clé publique suffit pour l'appeler (protège le compte d'Eric).
- **Inchangé** : verrou Contrôle CA (v107), paiements, CB par terminal,
  mouvements, comptage (toujours saisis à la main). Freddy et Liesel.
- **Où** : `caisse/index.html` (`chargerCaLaddition`, `appliquerCaLaddition`),
  `supabase/functions/laddition-live/index.ts`, `scripts/migration-caisse-ca-laddition.sql`.

## 🛠 Admin : sauvegarde d'un utilisateur cassée depuis octobre (v145, 21/12/2026)

- **Symptôme (Eric, 21/12)** : impossible de modifier les droits et attributions
  de Jinna (collaboratrice créée le 9/12, équipe « autre » alors qu'elle est en
  cuisine → pas de case à cocher sur les TAF de production des collègues).
  Jinna passée en équipe **cuisine** par SQL le 21/12.
- **Cause** : dans `saveUser()` du module Admin, la validation testait encore
  `!code`, variable du champ PIN supprimé lors de la migration des PIN hachés
  (08-09/10/2026). Erreur JavaScript silencieuse au clic sur Enregistrer :
  **aucune création ni modification d'utilisateur par la modale n'a pu aboutir
  depuis octobre** (Nikola créé par le veilleur Combo, autres cas faits en SQL).
  L'onglet Droits (cases par module) fonctionnait, lui.
- **Correctif** : validation sur nom, initiales, rôle, établissement ; de plus,
  les mises à jour `users` (modale et onglet Droits) lisent la ligne renvoyée :
  0 ligne (RLS : session expirée, non admin) → message d'erreur explicite au
  lieu d'un faux « Utilisateur modifié ».
- **À retenir** : après une migration qui supprime un champ, chercher ses
  usages dans TOUS les modules (`grep -n "\bcode\b"`), pas seulement le HTML.

## 📋 L'Addition Live : dernier détail connu quand la caisse n'envoie que les totaux (v144, 05/12/2026)

- **Constat (Eric, 5/12)** : Pilotage › CA live sans détail pour Freddy, détail OK
  pour Liesel. Cause côté caisse : depuis le 4/12 midi, l'iPad caisse de Freddy
  (appareil AAEJK, app 5.10.1 contre 5.11.0 à Liesel) n'envoie qu'**une photo par
  jour** et **sans bloc détail** (`data` nul) ; seuls total et couverts arrivent.
  L'Addition ne conserve le bloc détail que sur la photo la plus récente.
  Vérifications demandées à Eric : mise à jour de l'app, réglage Live, Wi-Fi,
  changement d'iPad maître ; l'app L'Addition Live officielle doit montrer le
  même trou, sinon c'est PBT.
- **Correctif PBT** : `laddition-live` prend la dernière photo du jour qui
  contient un détail ; sinon il **garde le dernier détail connu du même service**
  (ligne précédente de `laddition_live`) au lieu d'écraser avec du vide, et date ce
  détail dans la nouvelle colonne `detail_le`. Les totaux (CA, couverts, encaissé,
  courbe) restent ceux de la dernière photo. Pilotage : bandeau « Détail arrêté à
  HH:MM » si le détail a plus de 45 min de retard sur la caisse, ou « la caisse
  n'envoie que les totaux » si aucun détail n'a été reçu du service.
- **Où** : `supabase/functions/laddition-live/index.ts` (v11),
  `scripts/migration-laddition-detail.sql`, `pilotage/index.html`.
- **Vraie cause, trouvée le soir même** (Eric : l'app L'Addition Live affiche bien
  le détail de Freddy) : Freddy a **trois iPads** (AAEJK, AOS5W, JHNC0) qui
  envoient chacun leurs photos (57 par jour contre 12 à Liesel). Le serveur ne
  garde le bloc détail que sur la photo la plus récente toutes caisses
  confondues, et `/api/data` ne renvoie qu'**une** photo par établissement, pas
  forcément celle-là. L'appli Live lit `/api/data/establishment?email=…`, qui
  renvoie **toutes les photos du jour** (+ `service.stats` par serveur, +
  `forecast` = prévision du jour calculée par L'Addition, + `bookings`).
  `laddition-live` v12 lit ce point d'entrée pour chaque établissement (repli
  sur la photo unique si indisponible) : dernière photo = totaux, dernière photo
  avec détail = détail. Le « dernier détail connu » reste en filet de sécurité.
- **Au passage** : les photos portent `goal` (objectif saisi dans la caisse) et
  `version_app` ; `forecast` (prévision L'Addition, fourchette basse/haute)
  pourrait nourrir l'objectif du briefing un jour. Non exploités.

## 🔐 L'Addition : reconnexion automatique avec les identifiants du compte (v143, 05/12/2026)

- **Pourquoi** : coupures de plus en plus fréquentes. Le refreshToken expire à
  18-19 jours **et** tourne à chaque connexion du même compte depuis un
  navigateur : consulter le live sur Mac ou iPhone invalide le jeton détenu par
  PBT. Le collage manuel (impossible depuis un iPhone seul) ne suffisait plus.
- **Mécanisme relevé** (code de l'écran de connexion, sans se connecter) :
  `POST https://auth.laddition.com/v2/api/auth` avec `identifier`, `password`,
  `scope: "live-laddition"` → `{ success, refreshToken, back }`. Le reste de la
  chaîne (refreshToken → accessToken → /api/data) existait déjà.
- **Décision Eric** : utiliser son compte principal (un sous-utilisateur dédié
  L'Addition reste possible plus tard : la plateforme en gère).
- **Où** : identifiant et mot de passe dans `pbt_private.config`
  (`laddition_identifiant`, `laddition_mot_de_passe`, `laddition_identifiants_le`),
  écrits par `pbt_admin_laddition_identifiants` (admin seul, jamais renvoyés ;
  les deux vides = suppression). Mot de passe **en clair** dans cette zone, par
  nécessité (il faut l'envoyer à L'Addition) : même protection que le jeton.
  `laddition-live` : si le jeton est refusé et que des identifiants existent →
  reconnexion, nouveau jeton stocké, `laddition_jeton_colle_le` remis à jour,
  rappel à zéro ; alerte Telegram seulement si la reconnexion échoue aussi
  (« identifiants refusés »). `telegram-notif` : rappel du 15e jour désactivé tant
  que des identifiants existent. Admin › L'Addition : bloc « Connexion
  automatique » (tuile Active/Non configurée, identifiant masqué `er***@…`),
  collage du jeton conservé en secours.
- **Hôtes réseau du bac à sable** : `live.laddition.com` et `auth.laddition.com`
  ajoutés à l'environnement cloud NuagEB pour relever le mécanisme.
- **Non garanti** : un éventuel code de vérification (e-mail/SMS) à la première
  connexion automatique ; le message du serveur s'affiche dans Admin.

## 🎯 Objectif de CA : base unique Ventes › Objectifs pour Briefing et Rapport (v142, 03/12/2026)

- **Constat (Eric, 3/12)** : le « CA prévu » de la rédaction du briefing venait de
  `briefing_previsions`, un import figé du 29/03/2026 (chiffres 2025, jusqu'en
  mars 2027), jamais recalculé : Liesel −16 % sous le réel, Freddy faux jour par
  jour. L'import rangeait les données 2025 à la même date calendaire (un jour de
  semaine trop tard) : la Rédaction compensait en lisant la ligne du lendemain,
  le Rapport journalier non (son « prévu » était d'un jour de semaine plus tôt),
  et le formulaire Prévisions écrivait à la date exacte. Trois logiques.
- **Décision** : une seule base, `objectifs_ventes` (Ventes › Objectifs, « générer
  le mois », retouche manuelle avec commentaire), déjà affichée par le Dashboard.
  Formule : CA N-1 **aligné sur le même jour de semaine** (méthode du Dashboard :
  le 1er du mois calé sur le même jour de semaine en N-1) × 1,02 Freddy / 1,05
  Liesel, lundi/mardi Liesel = 50 % de la moyenne N-1. C'est un **objectif**, pas
  une prévision (nov. 2026 : Freddy 16 % sous l'objectif, Liesel 18 % au-dessus).
- **Où** : `js/objectifs.js` (constantes `PBT_OBJECTIFS`, alignement N-1,
  `objChargerJour(sb, etab, date)` → objectif + source, N-1, couverts attendus =
  couverts N-1 × mult, tendance 4 semaines). Briefing : case « Objectif CA »
  (clé `chiffres.ca_prevu` conservée), ligne « 🎯 source » et « 📈 tendance 4
  dernières semaines : ±x % vs N-1 → rythme ≈ … » (info seulement, rien de
  stocké à part le texte dans `chiffres`). Rapport : lit `objectifs_ventes`,
  libellés « objectif ». Onglet Prévisions du Briefing : renvoi vers Ventes ›
  Objectifs (`planb_initial_tab = objectifs`), code du formulaire supprimé.
- **Sans objectif généré** (mois non semé) : calcul auto identique, mais sans
  retouche manuelle possible → penser à générer le mois suivant dans Ventes ›
  Objectifs avant le 1er (seuls nov. et déc. 2026 existent au 3/12).
- **À faire plus tard** : faire lire `js/objectifs.js` par Dashboard et Ventes
  (ils gardent leur copie des multiplicateurs : si on change 1,05, changer les
  trois). `briefing_previsions` reste en base, plus lue par personne.

## 🔑 Jeton L'Addition : renouvellement depuis Admin + rappel Telegram (v141, déployé le 26/11/2026)

- **Pourquoi** : le refreshToken L'Addition vit **18 à 19 jours, durée fixe, sans
  prolongation** (expirations constatées : 31/10, 19/11 vers 16h30, puis panne du
  24/11 9h au 26/11 17h50). L'Addition ne garde que la veille : chaque panne non vue
  à temps perd des journées dans `laddition_ventes_jour` (20-22/11 et 24-26/11
  perdues, caisse de ces jours en saisie manuelle). Le collage dans le SQL Editor
  était le seul moyen de réparer : supprimé.
- **Quoi** : onglet « L'Addition » du module Admin (admin seul). Tuiles : dernier
  jeton (date, âge), expiration estimée (+18 j, orange dès 15 j, rouge dès 18 j),
  synchro Freddy/Liesel (OK + CA du jour, ou en échec + erreur). Champ masqué +
  « Enregistrer et tester » : RPC `pbt_admin_laddition_jeton` (SECURITY DEFINER,
  refuse si `pbt_role()` ≠ admin, nettoie espaces/guillemets, vide le jeton
  d'accès, horodate `laddition_jeton_colle_le`, **ne renvoie jamais la valeur**),
  puis relance de `laddition-live` avec `force: true` : la fonction rejoue le
  jeton de session de l'appelant sur `pbt_role()` et ne contourne l'anti-rafale
  2 min que pour un admin. Résultat affiché (CA du jour ou erreur), champ vidé
  dans tous les cas, rien en localStorage ni console.
- **Rappel Telegram** : cron `laddition-jeton-rappel` (8h UTC = 9h Paris en hiver)
  → `telegram-notif` action `jeton_laddition` : à partir du 15e jour, un message
  par jour (clé `laddition_rappel_jeton_le`), « probablement expiré » dès 18 j,
  pas de rappel un jour où l'alerte d'échec (`laddition_alerte_le`) est déjà
  partie. Le collage d'un nouveau jeton remet le compteur à zéro. L'alerte
  d'échec renvoie désormais vers Admin › L'Addition au lieu du SQL.
- **Vérifié le 26/11** : jeton collé depuis l'iPad, synchro rétablie à 17h51
  (CA Freddy 1 583 € / Liesel 1 471 €), alertes remises à zéro.
- **Où** : `admin/index.html` (onglet laddition), `scripts/migration-laddition-jeton-admin.sql`,
  `supabase/functions/laddition-live/index.ts` (v9), `supabase/functions/telegram-notif/index.ts` (v8).
- **Reste à surveiller** : si un jeton frais tient moins de 18 jours, suspecter la
  rotation du cookie `refreshToken` renvoyé par L'Addition (stockée ligne
  `nouveau !== refresh` dans `nouveauAccessToken`).

## 💶 L'Addition Live : CA et stock en direct dans Pilotage (v113, déployé le 12/10/2026)

- **Quoi** : onglets « CA live » et « Stock » du module Pilotage, alimentés toutes les
  30 min (pg_cron `laddition-live-30min`, 8h-23h30 UTC) par l'edge function
  `laddition-live` qui lit live.laddition.com. Tables : `laddition_live` (état
  courant), `laddition_ventes_jour` (historique), `laddition_ruptures` (horodatées).
- **Authentification fragile par nature** : pas d'API officielle — on utilise le
  refreshToken du compte d'Eric, collé dans `pbt_private.config`
  (`laddition_refresh_token`) via `pbt_service_config_set`. **Jamais en clair** :
  ni repo, ni logs, ni affichage. Si L'Addition casse la synchro (rotation,
  changement d'API), l'erreur s'affiche dans Pilotage et il faut recoller un
  jeton frais depuis le navigateur.
- **Durée de vie du jeton** : ~8 jours constatés en octobre (12/10 → 20/10), puis
  18-19 jours fixes (voir l'entrée « Jeton L'Addition » ci-dessus, 26/11/2026).
- **Alerte Telegram (21/10/2026)** : au 1er échec de synchro, Eric reçoit sur
  Telegram l'erreur + les 2 lignes SQL de réparation ; rappel toutes les 6 h
  maximum tant que ça dure ; message « rétablie » au retour. État dans
  `pbt_private.config` (`laddition_alerte_debut`, `laddition_alerte_le`).
- **Pièges gérés** : articles en double dans le stock caisse (clé « nom #2 »,
  exclus des ruptures) ; compteurs ≥ 1000 = non suivis ; chaque photo contient
  le total du restaurant (prendre la plus récente, même avec 3 iPads).
- **Où** : `supabase/functions/laddition-live/index.ts`,
  `scripts/migration-laddition-live.sql`, `pilotage/index.html`.
- **Au passage** : le sw.js v113 embarque le correctif chemins relatifs et le
  ré-abonnement du chantier « notifications push » (autre conversation) ; la
  fonction `notif-push` qu'il référence restait à déployer au 12/10.

## 📦 Stock matières premières : chantier « contrôle permanent » (démarré le 02/11/2026)

- **Diagnostic** (02/11) : le stock affiché était faux. Entrées : depuis juillet,
  ~900 étiquettes/mois scannées chez Freddy mais **non rattachées à un article**
  (0 rattachement en juil./août/sept., 72 en oct.) → jamais entrées en stock.
  Sorties : seulement le scan FEFO des productions (~150/mois pour 1 100
  productions), rien pour la consommation en service. Liesel ne scanne pas
  (1-2 étiquettes/semaine) mais fait des inventaires journaliers.
- **Assainissement** (02/11, validé par Eric) : 483 lots ramenés à zéro par des
  mouvements `AJUSTEMENT` (`source_table = 'assainissement'`, réversibles) —
  371 à DLC dépassée, 63 sans DLC lisible scannés il y a > 45 j, 49 en négatif.
  Liste : `docs/ASSAINISSEMENT-STOCK-2026-11.md`.
- **Deux bugs à corriger avant toute consommation théorique** : (1) les produits
  intermédiaires entrés en stock par Production (depuis le 10/10) n'ont **aucune
  sortie** → fantômes chaque semaine ; (2) les sorties de production ont une
  **erreur d'unité** (grammes de recette comptés en kilos : −13 t d'épaule d'agneau).
- **Priorités d'Eric** : (A) savoir ce qu'il y a pour commander juste, puis (C)
  traçabilité HACCP, puis (B) pertes/écarts. Périmètre : viandes, BOF, épicerie et
  gros volumes (farine, vins de cuisine…). Les deux maisons ; Eric relance Liesel
  sur l'usage de l'app.
- **Plan** : étape 1 = réparer la porte d'entrée (rattachement express des
  étiquettes, mémorisé) ; étape 2 = sorties réalistes (consommation théorique par
  recettes + comptage périodique, PI compris) ; étape 3 = tableau de bord et alertes.

## 🍴 TheFork : réservations Freddy dans le Briefing (v108, déployé le 10/10/2026)

- **Quoi** : table `reservations_thefork` alimentée toutes les heures (pg_cron
  `thefork-sync-horaire`, minute 7) par l'edge function `thefork-sync`.
  Le Briefing Freddy affiche une section « Réservations TheFork » et remplit les
  compteurs Réserv. / Couv. attendus **uniquement s'ils sont vides** (une saisie
  manuelle n'est jamais écrasée).
- **Contraintes TheFork à respecter** : jeton OAuth mis en cache dans
  `pbt_private.config` (expire ~8600 s, ne JAMAIS redemander un jeton valide) ;
  limites 200 req/min et 10 000 req/jour ; **pas de webhooks** dans leur API,
  d'où la synchro horaire. Secrets `THEFORK_CLIENT_ID/SECRET` : jamais dans le
  front, le repo ou les logs.
- **Données clients minimales** : nom + allergies + commentaire. Ni téléphone ni
  email (choix délibéré, minimisation RGPD).
- **Où** : `supabase/functions/thefork-sync/index.ts`, `scripts/migration-thefork.sql`,
  `briefing/index.html` (`fetchReservationsTheFork`). Liesel : ajouter son UUID
  TheFork dans le tableau `RESTAURANTS` de la fonction le jour venu.
