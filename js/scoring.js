/*
 * Moteur de calcul des points de la saisie des résultats, calqué sur les formules du classeur
 * Google Sheets historique du club (fonction nommée CALCUL_POINTS_ZONE + formule de la colonne
 * "points"), vérifiées directement dans ce classeur :
 *
 *   valeur_zone(N) = valeur_voie / nb_zones * (0.2 + 0.8 * (1 - taux_reussite(N))^1.5)
 *   taux_reussite(N) = (nb de participants de la catégorie ayant atteint >= zone N) / nb_participants
 *   points(voie) = SI(performance>0 ET essais>0, SOMME(valeur_zone(1..performance)) - 5*MAX(0, essais-1), 0)
 *
 * Différences volontaires avec le classeur :
 * - nb_participants est calculé à partir de la vraie liste de participants de la catégorie (toutes
 *   sous-catégories confondues, comme dans le classeur), au lieu d'un nombre saisi à la main — ça
 *   reste à jour automatiquement.
 * - les points cumulent la valeur de chaque zone intermédiaire jusqu'à la performance atteinte
 *   (le classeur ne retient que la valeur de la zone atteinte seule).
 */

function calculPointsZone(valeurVoie, nbZones, tauxReussite) {
    if (!nbZones) {
        return 0;
    }
    return (valeurVoie / nbZones) * (0.2 + 0.8 * Math.pow(1 - tauxReussite, 1.5));
}

/* perfValues : performance (0..nbZones) de chaque participant de la catégorie pour cette voie. */
function calculTauxReussite(perfValues, zoneLevel, nbParticipants) {
    const reached = perfValues.filter((v) => v > zoneLevel - 1).length;
    return reached / Math.max(nbParticipants, 1);
}

/* Retourne un tableau de longueur nbZones : valeurZones[0] = valeur de la zone 1, ...,
 * valeurZones[nbZones-1] = valeur du TOP. */
function calculValeursZones(valeurVoie, nbZones, perfValues, nbParticipants) {
    const valeurs = [];
    for (let zone = 1; zone <= nbZones; zone++) {
        const taux = calculTauxReussite(perfValues, zone, nbParticipants);
        valeurs.push(calculPointsZone(valeurVoie, nbZones, taux));
    }
    return valeurs;
}

function calculPointsVoie(performance, essais, valeursZones) {
    if (!(performance > 0) || !(essais > 0)) {
        return 0;
    }
    const pointsCumules = valeursZones.slice(0, performance).reduce((sum, v) => sum + v, 0);
    return pointsCumules - 5 * Math.max(0, essais - 1);
}

/*
 * Calcule, pour une catégorie entière (participants des deux sous-catégories confondues, comme
 * dans le classeur), les valeurs de zone de chaque voie puis le total de points de chaque
 * participant. Retourne { valeursZonesParVoie, totauxParParticipant } où totauxParParticipant est
 * une Map(participantId -> { total, pointsParVoie }).
 */
function calculResultatsCategorie(participants, voies, resultatsParParticipant) {
    const nbParticipants = participants.length;

    const valeursZonesParVoie = voies.map((voie) => {
        const perfValues = participants.map((p) => {
            const r = (resultatsParParticipant[p.id] || {})[voie.id];
            return (r && r.performance) || 0;
        });
        return calculValeursZones(voie.valeur, voie.nbZones, perfValues, nbParticipants);
    });

    const totauxParParticipant = new Map();
    participants.forEach((p) => {
        const resultatsParticipant = resultatsParParticipant[p.id] || {};
        const pointsParVoie = voies.map((voie, idx) => {
            const r = resultatsParticipant[voie.id] || {};
            return calculPointsVoie(r.performance || 0, r.essais || 0, valeursZonesParVoie[idx]);
        });
        const total = pointsParVoie.reduce((sum, pts) => sum + pts, 0);
        totauxParParticipant.set(p.id, { total, pointsParVoie });
    });

    return { valeursZonesParVoie, totauxParParticipant };
}

/* Classement descendant par points, rang "sportif" (ex-aequo gardent le même rang, le suivant
 * saute). Les participants "hors classement" gardent leur place dans l'ordre des points (ils ne
 * sont pas retirés de la liste) mais reçoivent le rang "HC" au lieu d'un numéro, et ne comptent pas
 * dans la numérotation : le rang des autres compétiteurs reste celui qu'ils auraient sans eux.
 *
 * rangComplet : rang "sportif" hypothétique de CHAQUE participant (HC inclus) comme si personne
 * n'était hors classement, c'est-à-dire la place qu'un HC aurait occupée s'il avait été classé
 * normalement. Sert uniquement à déterminer, avec l'option "Prendre en compte les hors classement
 * en finale", lesquels des HC auraient été parmi les qualifiés (rangComplet <= nombre de
 * qualifiés) : voir #getFinalistesParGenre() dans js/results-panel.js. */
function classerParPoints(participants, totauxParParticipant) {
    const classes = participants
        .map((p) => ({ participant: p, total: (totauxParParticipant.get(p.id) || {}).total || 0 }))
        .sort((a, b) => b.total - a.total);

    let rang = 0;
    let dernierTotal = null;
    let nbClasses = 0;
    let rangComplet = 0;
    let dernierTotalComplet = null;
    return classes.map((entry, index) => {
        if (entry.total !== dernierTotalComplet) {
            rangComplet = index + 1;
            dernierTotalComplet = entry.total;
        }

        if (entry.participant.horsClassement) {
            return { rang: 'HC', rangComplet, participant: entry.participant, total: entry.total };
        }
        if (entry.total !== dernierTotal) {
            rang = nbClasses + 1;
            dernierTotal = entry.total;
        }
        nbClasses++;
        return { rang, rangComplet, participant: entry.participant, total: entry.total };
    });
}

/*
 * Finale : convertit un temps "mm:ss" (saisie libre) en secondes pour le tri. Un temps absent ou
 * invalide vaut +Infini, pour toujours finir en dernier au tri croissant (le plus rapide gagne).
 */
function parseTempsFinale(temps) {
    const m = /^(\d+):([0-5]?\d(?:[.,]\d+)?)$/.exec(String(temps || '').trim());
    if (!m) {
        return Infinity;
    }
    return Number(m[1]) * 60 + Number(m[2].replace(',', '.'));
}

/*
 * Classement de finale (une seule sous-catégorie à la fois, comme pour les qualifs) :
 *   1. Nombre de points de finale (décroissant)
 *   2. Ex-aequo -> rang de qualification (croissant, meilleur rang d'abord)
 *   3. Ex-aequo -> temps de finale (croissant, le plus rapide d'abord)
 * Rang "sportif" comme classerParPoints (ex-aequo stricts sur les 3 critères gardent le même rang).
 * Comme en qualif, les "hors classement" (voir classerParPoints) gardent leur place dans l'ordre
 * mais reçoivent le rang "HC" sans décaler le rang des autres finalistes.
 */
function classerFinale(finalistes, resultatsFinale) {
    const classes = finalistes.map((f) => {
        const r = resultatsFinale[f.participant.id] || {};
        return {
            participant: f.participant,
            qualifRang: f.rang,
            /* Rang qualif numérique pour le tri/l'ex-aequo uniquement : "HC" n'a pas d'ordre
             * numérique, on le traite comme le plus défavorable (Infinity) pour le départage. */
            qualifRangTri: typeof f.rang === 'number' ? f.rang : Infinity,
            points: Number(r.points) || 0,
            temps: r.temps || '',
            tempsSecondes: parseTempsFinale(r.temps),
        };
    });

    classes.sort((a, b) => {
        if (b.points !== a.points) {
            return b.points - a.points;
        }
        if (a.qualifRangTri !== b.qualifRangTri) {
            return a.qualifRangTri - b.qualifRangTri;
        }
        return a.tempsSecondes - b.tempsSecondes;
    });

    let rang = 0;
    let dernierKey = null;
    let nbClasses = 0;
    return classes.map((entry) => {
        if (entry.participant.horsClassement) {
            return {
                rang: 'HC',
                participant: entry.participant,
                points: entry.points,
                temps: entry.temps,
                qualifRang: entry.qualifRang,
            };
        }
        const key = entry.points + '|' + entry.qualifRangTri + '|' + entry.tempsSecondes;
        if (key !== dernierKey) {
            rang = nbClasses + 1;
            dernierKey = key;
        }
        nbClasses++;
        return {
            rang,
            participant: entry.participant,
            points: entry.points,
            temps: entry.temps,
            qualifRang: entry.qualifRang,
        };
    });
}

/*
 * Ordre de passage des finalistes pour les juges : alterne M et F dans l'ordre des qualifs (du
 * meilleur au moins bon), puis inverse la liste pour que les plus forts passent en dernier. Les
 * qualifiés surnuméraires dus à des ex-aequo (listes de longueurs différentes) sont ajoutés en fin
 * de liste avant l'inversion : ils se retrouvent donc en tête de l'ordre de passage (premiers à
 * passer), ce qui préserve l'alternance F/M pour les derniers passages (les plus importants).
 * finalistesM / finalistesF : classements de qualif déjà filtrés aux qualifiés (rang croissant,
 * meilleur en premier), au format retourné par classerParPoints.
 */
function calculOrdrePassageFinale(finalistesM, finalistesF) {
    const ordre = [];
    const maxLen = Math.max(finalistesM.length, finalistesF.length);
    for (let i = 0; i < maxLen; i++) {
        if (finalistesM[i]) {
            ordre.push(finalistesM[i]);
        }
        if (finalistesF[i]) {
            ordre.push(finalistesF[i]);
        }
    }
    return ordre.reverse();
}

/*
 * Libellé court de la performance sur une voie pour le classement qualif ("Z2" pour la zone 2,
 * "T" pour le TOP), avec le nombre d'essais en exposant (ex. Z2 en 2 essais -> "Z2<sup>(2)</sup>",
 * TOP en 1 essai -> "T<sup>(1)</sup>"). "-" si aucune zone atteinte (performance 0).
 */
function formatPerfClassement(performance, essais, nbZones) {
    if (!(performance > 0)) {
        return '-';
    }
    const label = performance === nbZones ? 'T' : 'Z' + performance;
    return label + '<sup>(' + (essais || 0) + ')</sup>';
}
