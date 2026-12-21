#!/bin/bash
# Admin : reparation de la sauvegarde d un utilisateur (variable code fantome) + detection des mises a jour refusees (SW v145)
set -e
cd ~/planb-tools
BRANCHE=$(git branch --show-current)
echo "Branche active : $BRANCHE"
git status --short admin/index.html sw.js docs/MEMOIRE-DECISIONS.md scripts/admin-sauvegarde-utilisateur.sh
echo "Commit et push sur $BRANCHE ? (o/n)"
read -r REPLY
if [ "$REPLY" != "o" ]; then echo "Annule."; exit 0; fi
git add admin/index.html sw.js docs/MEMOIRE-DECISIONS.md scripts/admin-sauvegarde-utilisateur.sh
git commit -m "Admin : la sauvegarde d un utilisateur (role, equipe, etablissement) ne fonctionnait plus depuis la migration des PIN haches (variable code fantome dans la validation), reparee ; mises a jour refusees par la base signalees au lieu d un faux message de succes + bump SW v145

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
git push origin "$BRANCHE"
echo "Pousse. Publication GitHub Pages en cours (1 a 2 minutes)."
