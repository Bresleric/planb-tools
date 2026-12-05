#!/bin/bash
# L Addition : reconnexion automatique avec identifiant et mot de passe (Admin > L Addition) (SW v143)
set -e
cd ~/planb-tools
BRANCHE=$(git branch --show-current)
echo "Branche active : $BRANCHE"
git status --short admin/index.html sw.js supabase/functions/laddition-live/index.ts supabase/functions/telegram-notif/index.ts scripts/migration-laddition-identifiants.sql docs/MEMOIRE-DECISIONS.md scripts/laddition-reconnexion-auto.sh
echo "Commit et push sur $BRANCHE ? (o/n)"
read -r REPLY
if [ "$REPLY" != "o" ]; then echo "Annule."; exit 0; fi
git add admin/index.html sw.js supabase/functions/laddition-live/index.ts supabase/functions/telegram-notif/index.ts scripts/migration-laddition-identifiants.sql docs/MEMOIRE-DECISIONS.md scripts/laddition-reconnexion-auto.sh
git commit -m "L Addition : reconnexion automatique avec les identifiants du compte (ranges dans pbt_private.config via RPC admin, jamais affiches), la synchro se reconnecte seule quand le jeton est refuse, bloc Connexion automatique dans Admin > L Addition, rappel Telegram du jeton desactive quand les identifiants existent + bump SW v143

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
git push origin "$BRANCHE"
echo "Pousse. Publication GitHub Pages en cours (1 a 2 minutes)."
