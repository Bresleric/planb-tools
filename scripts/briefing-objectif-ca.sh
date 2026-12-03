#!/bin/bash
# Briefing et Rapport : objectif de CA depuis la base unique Ventes > Objectifs (SW v142)
set -e
cd ~/planb-tools
BRANCHE=$(git branch --show-current)
echo "Branche active : $BRANCHE"
git status --short js/objectifs.js briefing/index.html rapport/index.html ventes/index.html sw.js docs/MEMOIRE-DECISIONS.md scripts/briefing-objectif-ca.sh
echo "Commit et push sur $BRANCHE ? (o/n)"
read -r REPLY
if [ "$REPLY" != "o" ]; then echo "Annule."; exit 0; fi
git add js/objectifs.js briefing/index.html rapport/index.html ventes/index.html sw.js docs/MEMOIRE-DECISIONS.md scripts/briefing-objectif-ca.sh
git commit -m "Briefing et Rapport : objectif de CA lu dans objectifs_ventes (base unique Ventes > Objectifs, N-1 aligne meme jour de semaine, fichier partage js/objectifs.js), ligne de tendance 4 semaines, formulaire Previsions remplace par un renvoi vers Ventes > Objectifs, fin de la lecture de briefing_previsions decalee d un jour + bump SW v142

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
git push origin "$BRANCHE"
echo "Pousse. Publication GitHub Pages en cours (1 a 2 minutes)."
