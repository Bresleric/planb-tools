// ============================================================================
// PlanB Tools — Objectifs de CA partages (03/12/2026)
//
// UNE SEULE base pour le "CA attendu" d une journee : la table objectifs_ventes,
// alimentee depuis Ventes > Objectifs (bouton "generer le mois", retouche
// manuelle avec commentaire). Le Dashboard l affiche dans Evolution mensuelle.
// Ce fichier est utilise par le Briefing (redaction) et le Rapport journalier,
// pour que tout le monde lise le meme chiffre, a la meme date.
//
// Quand aucun objectif n a ete genere pour le jour (mois pas encore seme), on
// retombe sur le calcul auto IDENTIQUE a celui du Dashboard et de Ventes :
//   CA N-1 aligne sur le meme jour de semaine x multiplicateur (1,02 / 1,05),
//   estimation pour les jours nouvellement ouverts (lundi/mardi Liesel).
// Dashboard et Ventes gardent pour l instant leur copie de ces reglages
// (PBT_OBJECTIFS ci-dessous doit rester identique a leurs constantes).
//
// Vanilla JS, fonctions globales, aucun module. Charger apres supabase-js.
// ============================================================================

const PBT_OBJECTIFS = {
    freddy: { multVsN1: 1.02, label: '+2% vs N-1', newOpenDow: [], newOpenFactor: 0 },
    liesel: { multVsN1: 1.05, label: '+5% vs N-1', newOpenDow: [1, 2], newOpenFactor: 0.5 } // lundi=1, mardi=2
};

// 'YYYY-MM-DD' en heure locale (pas toISOString : decale d un jour le soir)
function objDateStr(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// Meme jour de semaine en N-1, methode du Dashboard : on cale le 1er du mois
// courant sur le meme jour de semaine en N-1, puis on avance d autant de jours.
function objAlignedPrevYearDate(currentDate) {
    const y = currentDate.getFullYear();
    const m = currentDate.getMonth();
    const firstCurrent = new Date(y, m, 1);
    const firstPrev = new Date(y - 1, m, 1);
    let offset = firstCurrent.getDay() - firstPrev.getDay();
    if (offset < 0) offset += 7;
    return new Date(y - 1, m, 1 + offset + (currentDate.getDate() - 1));
}

// Objectif auto (copie de computeDailyObjective du Dashboard / computeAutoObj de Ventes).
// moyenneN1 : CA moyen d un jour ouvert en N-1 (pour les jours nouvellement ouverts).
function objComputeAuto(etab, caN1, dowCur, moyenneN1) {
    const cfg = PBT_OBJECTIFS[etab];
    if (!cfg) return caN1 * 1.02;
    if (caN1 > 0) return caN1 * cfg.multVsN1;
    if (cfg.newOpenDow.includes(dowCur) && cfg.newOpenFactor > 0 && moyenneN1 > 0) {
        return moyenneN1 * cfg.newOpenFactor * cfg.multVsN1;
    }
    return 0;
}

// Charge tout ce qu il faut pour une journee :
//  - objectif du jour (objectifs_ventes, sinon calcul auto)
//  - CA / couverts N-1 alignes (ventes_journalieres)
//  - couverts attendus = couverts N-1 x multiplicateur
//  - tendance des 4 dernieres semaines (memes jours de semaine vs leur N-1)
// sb = client supabase. Ne jette pas : en cas d erreur, renvoie ce qui a pu etre lu.
async function objChargerJour(sb, etab, dateStr) {
    const cfg = PBT_OBJECTIFS[etab] || { multVsN1: 1.02 };
    const res = {
        etablissement: etab, date: dateStr, mult: cfg.multVsN1,
        objectif: null, objectif_source: null, commentaire: null,
        date_n1: null, ca_n1: 0, couverts_n1: 0, ticket_moyen_n1: 0,
        couverts_attendus: null, tendance: null, erreur: null
    };
    try {
        const cur = new Date(dateStr + 'T12:00:00');
        const dateN1 = objDateStr(objAlignedPrevYearDate(cur));
        res.date_n1 = dateN1;

        // 4 derniers memes jours de semaine + leurs N-1 alignes
        const semaines = [];
        for (let k = 1; k <= 4; k++) {
            const d = new Date(cur); d.setDate(d.getDate() - 7 * k);
            semaines.push({ reel: objDateStr(d), n1: objDateStr(objAlignedPrevYearDate(d)) });
        }
        const dates = [dateN1, ...semaines.flatMap(s => [s.reel, s.n1])];

        const [objRes, vjRes] = await Promise.all([
            sb.from('objectifs_ventes').select('ca_ttc_objectif, ca_ttc_n1_aligne, source, commentaire').eq('etablissement', etab).eq('date', dateStr).maybeSingle(),
            sb.from('ventes_journalieres').select('date, ca_ttc, couverts').eq('etablissement', etab).in('date', dates)
        ]);
        if (vjRes.error) throw vjRes.error;

        const parDate = {};
        (vjRes.data || []).forEach(v => {
            const x = parDate[v.date] = parDate[v.date] || { ca: 0, couv: 0 };
            x.ca += Number(v.ca_ttc) || 0;
            x.couv += Number(v.couverts) || 0;
        });
        const n1 = parDate[dateN1] || { ca: 0, couv: 0 };
        res.ca_n1 = Math.round(n1.ca * 100) / 100;
        res.couverts_n1 = n1.couv;
        res.ticket_moyen_n1 = n1.couv > 0 ? Math.round(n1.ca / n1.couv * 100) / 100 : 0;
        if (n1.couv > 0) res.couverts_attendus = Math.round(n1.couv * cfg.multVsN1);

        // Objectif : table d abord, sinon calcul auto
        const row = objRes && !objRes.error ? objRes.data : null;
        if (row && Number(row.ca_ttc_objectif) > 0) {
            res.objectif = Math.round(Number(row.ca_ttc_objectif) * 100) / 100;
            res.objectif_source = row.source === 'manuel' ? 'manuel' : 'objectifs_ventes';
            res.commentaire = row.commentaire || null;
        } else {
            let moyenneN1 = 0;
            if (!(n1.ca > 0) && (cfg.newOpenDow || []).includes(cur.getDay())) {
                const an = cur.getFullYear() - 1;
                const { data } = await sb.from('ventes_journalieres').select('ca_ttc').eq('etablissement', etab)
                    .gte('date', an + '-01-01').lte('date', an + '-12-31').gt('ca_ttc', 0);
                const l = data || [];
                if (l.length) moyenneN1 = l.reduce((s, r) => s + (Number(r.ca_ttc) || 0), 0) / l.length;
            }
            const auto = objComputeAuto(etab, n1.ca, cur.getDay(), moyenneN1);
            res.objectif = auto > 0 ? Math.round(auto * 100) / 100 : null;
            res.objectif_source = auto > 0 ? 'auto' : null;
        }

        // Tendance : somme des reels / somme des N-1 sur les paires completes
        let sReel = 0, sN1 = 0, nb = 0;
        semaines.forEach(s => {
            const r = parDate[s.reel], p = parDate[s.n1];
            if (r && r.ca > 0 && p && p.ca > 0) { sReel += r.ca; sN1 += p.ca; nb++; }
        });
        if (nb >= 2 && sN1 > 0) {
            const coef = sReel / sN1;
            res.tendance = {
                nb, coef: Math.round(coef * 100) / 100,
                pct: Math.round((coef - 1) * 100),
                rythme: n1.ca > 0 ? Math.round(n1.ca * coef) : null
            };
        }
    } catch (e) {
        res.erreur = (e && e.message) || String(e);
        console.warn('objChargerJour', res.erreur);
    }
    return res;
}

// Phrase d explication de la tendance (vide si pas assez de donnees)
function objTexteTendance(o) {
    if (!o || !o.tendance) return '';
    const t = o.tendance;
    const signe = t.pct > 0 ? '+' : '';
    const eur = v => Math.round(v).toLocaleString('fr-FR') + ' €';
    let s = `Tendance ${t.nb} dernières semaines : ${signe}${t.pct} % vs N-1`;
    if (t.rythme) s += ` → rythme actuel ≈ ${eur(t.rythme)}`;
    return s;
}

// Phrase d origine de l objectif
function objTexteSource(o) {
    if (!o || !o.objectif) return 'Aucun objectif : générer le mois dans Ventes › Objectifs';
    if (o.objectif_source === 'manuel') return 'Objectif saisi à la main dans Ventes › Objectifs' + (o.commentaire ? ' : ' + o.commentaire : '');
    if (o.objectif_source === 'objectifs_ventes') return `Objectif Ventes › Objectifs (N-1 aligné × ${o.mult})`;
    return `Calcul auto (N-1 aligné × ${o.mult}), mois non généré dans Ventes › Objectifs`;
}
