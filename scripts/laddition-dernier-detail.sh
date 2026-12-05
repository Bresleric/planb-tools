#!/bin/bash
# L Addition Live : garder le dernier detail connu quand la caisse n envoie que les totaux, mention dans Pilotage (SW v144)
set -e
cd ~/planb-tools
BRANCHE=$(git branch --show-current)
echo "Branche active : $BRANCHE"
git status --short pilotage/index.html sw.js supabase/functions/laddition-live/index.ts scripts/migration-laddition-detail.sql docs/MEMOIRE-DECISIONS.md scripts/laddition-dernier-detail.sh
echo "Commit et push sur $BRANCHE ? (o/n)"
read -r REPLY
if [ "$REPLY" != "o" ]; then echo "Annule."; exit 0; fi
git add pilotage/index.html sw.js supabase/functions/laddition-live/index.ts scripts/migration-laddition-detail.sql docs/MEMOIRE-DECISIONS.md scripts/laddition-dernier-detail.sh
git commit -m "L Addition Live : la synchro garde le dernier detail connu du service (serveurs, salles, produits, stock) quand la caisse n envoie que les totaux, colonne detail_le, Pilotage affiche Detail arrete a HH:MM + bump SW v144

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
git push origin "$BRANCHE"
echo "Pousse. Publication GitHub Pages en cours (1 a 2 minutes)."
