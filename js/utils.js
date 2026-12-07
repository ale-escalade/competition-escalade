/*
 * Fonctions utilitaires partagées par toutes les pages de l'App.
 * Script classique (pas de module ES) pour rester compatible file://.
 */

function uuid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        return window.crypto.randomUUID();
    }
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function removeAccents(str) {
    return String(str).normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function capitalize(str) {
    return String(str).replace(/(^\w{1})|(\s+\w{1})/g, (letter) => letter.toUpperCase());
}

function brightnessByColor(color) {
    const m = color.substr(1).match(color.length === 7 ? /(\S{2})/g : /(\S{1})/g);
    if (!m) {
        return false;
    }
    const r = parseInt(m[0], 16), g = parseInt(m[1], 16), b = parseInt(m[2], 16);

    return ((r * 299) + (g * 587) + (b * 114)) / 1000;
}

/*
 * Alias d'entêtes de fichier import -> clé normalisée interne.
 * La clé de recherche est l'entête sans accents/minuscule/sans ponctuation.
 */
const HEADER_ALIASES = {
    nom: 'nom',
    prenom: 'prenom',
    dossard: 'dossard',
    club: 'club',
    categorie: 'categorie',
    genre: 'genre',
    sexe: 'genre',
    remarque: 'remarque',
    licence: 'licence',
    numerolicence: 'licence',
    nlicence: 'licence',
    nele: 'neLe',
    neele: 'neLe',
    datedenaissance: 'neLe',
    ddn: 'neLe',
    naissance: 'neLe',
};

function normalizeHeaderKey(key) {
    const k = removeAccents(String(key)).toLowerCase().replace(/[^a-z0-9]/g, '');
    return HEADER_ALIASES[k] || null;
}

function genreToSubCategorie(genre) {
    const g = removeAccents(String(genre || '')).toLowerCase();
    if (g === 'femme' || g === 'f') {
        return 'F';
    }
    return 'M';
}

/* Libellé affiché pour le genre : toujours dérivé de subCategorie (canonique) pour éviter les
 * incohérences entre un fichier importé ("FEMME", "F", "Fille"...) et la saisie manuelle ("F"/"M"). */
function genreLabel(subCategorie) {
    return subCategorie === 'F' ? 'Féminin' : 'Masculin';
}

/*
 * Normalise une ligne brute (objet issu de XLSX.utils.sheet_to_json) vers
 * un participant partiel { nom, prenom, club, categorie, genre, subCategorie, licence, neLe, remarque, dossard }.
 */
function normalizeImportRow(rawRow) {
    const result = {};

    Object.entries(rawRow).forEach(([key, value]) => {
        const normalizedKey = normalizeHeaderKey(key);
        if (!normalizedKey) {
            return;
        }

        let normalizedValue = value;
        if (typeof value === 'string') {
            normalizedValue = value.trim().toUpperCase();
            if (normalizedKey === 'prenom') {
                normalizedValue = capitalize(value.trim());
            }
        }

        result[normalizedKey] = normalizedValue;
    });

    if (typeof result.genre !== 'undefined') {
        result.subCategorie = genreToSubCategorie(result.genre);
    }

    if (typeof result.licence === 'undefined' || result.licence === '') {
        result.licence = '';
    }

    if (typeof result.neLe === 'undefined') {
        result.neLe = '';
    } else if (typeof result.neLe === 'string') {
        result.neLe = result.neLe.trim();
    }

    if (typeof result.dossard !== 'undefined') {
        const n = Number(result.dossard);
        result.dossard = Number.isInteger(n) ? n : null;
    } else {
        result.dossard = null;
    }

    return result;
}

/*
 * Clé de dédoublonnage par licence. Retourne null si absente : une licence vide ne doit jamais
 * matcher une autre licence vide (sinon tous les participants sans licence seraient fusionnés).
 */
function licenceKey(licence) {
    const v = (licence || '').toString().trim().toUpperCase();
    return v ? 'licence_' + v : null;
}

/*
 * Clé de dédoublonnage composite nom+prenom+genre+né le. Utilise subCategorie (canonique F/M)
 * plutôt que le texte brut du genre, qui varie selon les fichiers ("F", "FEMME", "Fille"...).
 */
function compositeKey(nom, prenom, subCategorie, neLe) {
    return 'composite_' + [nom, prenom, subCategorie, neLe]
        .map((v) => (v || '').toString().trim().toUpperCase())
        .join('_');
}

function blockKey(categorie, subCategorie) {
    return (categorie || '').toString().toUpperCase() + '_' + (subCategorie || '').toString().toUpperCase();
}

function ensureDossardBlock(competition, categorie, subCategorie) {
    if (!competition.dossardBlocks) {
        competition.dossardBlocks = {};
    }
    if (!competition.nextBlockBase) {
        competition.nextBlockBase = 100;
    }

    const key = blockKey(categorie, subCategorie);
    if (!competition.dossardBlocks[key]) {
        competition.dossardBlocks[key] = { last: competition.nextBlockBase };
        competition.nextBlockBase += 50;
    }

    return competition.dossardBlocks[key];
}

/* Attribue le prochain dossard disponible pour une catégorie/sous-catégorie et avance le compteur. */
function assignDossard(competition, categorie, subCategorie) {
    const block = ensureDossardBlock(competition, categorie, subCategorie);
    block.last += 1;

    return block.last;
}

/* Enregistre un dossard déjà attribué (venant d'un import) pour que les futures auto-attributions ne le réutilisent pas. */
function registerExplicitDossard(competition, categorie, subCategorie, dossardValue) {
    const block = ensureDossardBlock(competition, categorie, subCategorie);
    if (dossardValue > block.last) {
        block.last = dossardValue;
    }
}

/*
 * Compare un participant existant à une ligne importée (déjà normalisée) et retourne la liste des
 * champs qui diffèrent, sous la forme [clé, libellé]. Le genre est comparé via subCategorie
 * (canonique) plutôt que le texte brut, pour ne pas signaler un faux conflit entre "F" et "FEMME".
 */
function diffParticipantFields(existing, incoming) {
    const fields = [
        ['nom', 'Nom'],
        ['prenom', 'Prénom'],
        ['club', 'Club'],
        ['categorie', 'Catégorie'],
        ['licence', 'Licence'],
        ['neLe', 'Né le'],
        ['remarque', 'Remarque'],
    ];

    const diff = fields.filter(([key]) => (existing[key] || '') !== (incoming[key] || ''));

    const incomingSubCategorie = incoming.subCategorie || genreToSubCategorie(incoming.genre);
    if (existing.subCategorie !== incomingSubCategorie) {
        diff.push(['genre', 'Genre']);
    }

    return diff;
}

function buildParticipantFromRow(row, source) {
    return {
        id: uuid(),
        nom: row.nom || '',
        prenom: row.prenom || '',
        club: row.club || '',
        categorie: row.categorie || '',
        genre: row.genre || '',
        subCategorie: row.subCategorie || genreToSubCategorie(row.genre),
        licence: row.licence || '',
        neLe: row.neLe || '',
        remarque: row.remarque || '',
        dossard: null,
        source: source,
        manuallyEdited: false,
    };
}

/*
 * Première passe d'un import : sépare les lignes du fichier en 3 catégories sans rien modifier
 * dans la compétition :
 *  - toAdd : aucune correspondance trouvée (nouveau participant).
 *  - conflicts : une correspondance existe (par licence et/ou par nom+prenom+genre+né le) mais au
 *    moins un champ diffère -> nécessite un arbitrage utilisateur (fichier / local / les deux).
 *  - unchanged (compteur) : correspondance trouvée et toutes les infos sont identiques -> rien à faire.
 * On contrôle toujours les 2 critères de correspondance (licence ET composite), car une licence
 * "découverte" saisie localement ne figurera pas forcément dans un réimport ultérieur.
 */
function prepareImport(competition, rawRows) {
    const existingList = competition.participants || [];
    const byLicence = new Map();
    const byComposite = new Map();

    existingList.forEach((p) => {
        const lk = licenceKey(p.licence);
        if (lk) {
            byLicence.set(lk, p);
        }
        byComposite.set(compositeKey(p.nom, p.prenom, p.subCategorie, p.neLe), p);
    });

    const incoming = rawRows
        .map(normalizeImportRow)
        .filter((r) => r.nom && r.prenom);

    const toAdd = [];
    const conflicts = [];
    let unchanged = 0;

    incoming.forEach((row) => {
        const subCategorie = row.subCategorie || genreToSubCategorie(row.genre);
        const lk = licenceKey(row.licence);
        const ck = compositeKey(row.nom, row.prenom, subCategorie, row.neLe);

        const licenceMatch = lk ? byLicence.get(lk) : null;
        const compositeMatch = byComposite.get(ck);
        const existingMatch = licenceMatch || compositeMatch;

        if (!existingMatch) {
            toAdd.push(row);
            return;
        }

        const diff = diffParticipantFields(existingMatch, row);
        if (diff.length === 0) {
            unchanged += 1;
            return;
        }

        conflicts.push({
            existing: existingMatch,
            incoming: row,
            matchType: licenceMatch ? 'licence' : 'composite',
            diff: diff,
        });
    });

    return { toAdd, conflicts, unchanged };
}

/* Ajoute en bloc des lignes importées (sans correspondance) comme nouveaux participants. */
function applyImportAdditions(competition, rows) {
    if (!competition.participants) {
        competition.participants = [];
    }

    let added = 0;
    rows.forEach((row) => {
        const participant = buildParticipantFromRow(row, 'import');

        if (Number.isInteger(row.dossard)) {
            participant.dossard = row.dossard;
            registerExplicitDossard(competition, participant.categorie, participant.subCategorie, row.dossard);
        } else {
            participant.dossard = assignDossard(competition, participant.categorie, participant.subCategorie);
        }

        competition.participants.push(participant);
        added += 1;
    });

    return added;
}

/*
 * Applique la décision de l'utilisateur pour un conflit d'import détecté par prepareImport().
 * decision : 'fichier' (écrase le participant local avec les infos du fichier), 'local' (ne change
 * rien), 'both' (conserve les deux : ajoute la ligne du fichier comme nouveau participant distinct ;
 * n'a de sens que pour un conflit détecté uniquement par composite, jamais par licence).
 */
function resolveImportConflict(competition, conflict, decision) {
    if (decision === 'local') {
        return;
    }

    if (decision === 'both') {
        applyImportAdditions(competition, [conflict.incoming]);
        return;
    }

    const existing = conflict.existing;
    const row = conflict.incoming;
    const newSubCategorie = row.subCategorie || genreToSubCategorie(row.genre);
    const categorieChanged = existing.categorie !== (row.categorie || existing.categorie)
        || existing.subCategorie !== newSubCategorie;

    existing.nom = row.nom || existing.nom;
    existing.prenom = row.prenom || existing.prenom;
    existing.club = row.club || existing.club;
    existing.categorie = row.categorie || existing.categorie;
    existing.genre = row.genre || existing.genre;
    existing.subCategorie = newSubCategorie;
    existing.licence = row.licence || existing.licence;
    existing.neLe = row.neLe || existing.neLe;
    existing.remarque = row.remarque || existing.remarque;

    if (categorieChanged) {
        existing.dossard = assignDossard(competition, existing.categorie, existing.subCategorie);
    }
}

/* Ajoute un participant saisi manuellement ; le dossard est toujours calculé automatiquement. */
function addManualParticipant(competition, data) {
    if (!competition.participants) {
        competition.participants = [];
    }

    const participant = {
        id: uuid(),
        nom: (data.nom || '').toUpperCase(),
        prenom: capitalize(data.prenom || ''),
        club: (data.club || '').toUpperCase(),
        categorie: (data.categorie || '').toUpperCase(),
        genre: data.genre || '',
        subCategorie: genreToSubCategorie(data.genre),
        licence: data.licence || '',
        neLe: data.neLe || '',
        remarque: data.remarque || '',
        dossard: null,
        source: 'manual',
        manuallyEdited: false,
    };
    participant.dossard = assignDossard(competition, participant.categorie, participant.subCategorie);
    competition.participants.push(participant);

    return participant;
}

/*
 * Met à jour un participant existant. Si le changement implique un recalcul (genre/catégorie),
 * un nouveau dossard est attribué automatiquement.
 */
function updateManualParticipant(competition, id, data) {
    const participant = (competition.participants || []).find((p) => p.id === id);
    if (!participant) {
        return null;
    }

    const newCategorie = (data.categorie || '').toUpperCase();
    const newSubCategorie = genreToSubCategorie(data.genre);
    const categorieChanged = participant.categorie !== newCategorie || participant.subCategorie !== newSubCategorie;

    participant.nom = (data.nom || '').toUpperCase();
    participant.prenom = capitalize(data.prenom || '');
    participant.club = (data.club || '').toUpperCase();
    participant.categorie = newCategorie;
    participant.genre = data.genre || '';
    participant.subCategorie = newSubCategorie;
    participant.licence = data.licence || '';
    participant.neLe = data.neLe || '';
    participant.remarque = data.remarque || '';
    participant.manuallyEdited = true;

    if (categorieChanged) {
        participant.dossard = assignDossard(competition, participant.categorie, participant.subCategorie);
    }

    return participant;
}

function removeParticipant(competition, id) {
    competition.participants = (competition.participants || []).filter((p) => p.id !== id);
}

/* Regroupe la liste plate de participants par catégorie puis sous-catégorie, triés nom puis
 * prénom (sortBy par défaut, ou non précisé), ou par numéro de dossard (sortBy 'dossard') — plus
 * simple à retrouver pour les juges, qui n'ont que le dossard sous les yeux pendant la saisie. */
function groupByCategories(list, sortBy) {
    const grouped = {};

    list.forEach((p) => {
        const cat = p.categorie || '';
        const sub = p.subCategorie || '';
        if (!grouped[cat]) {
            grouped[cat] = {};
        }
        if (!grouped[cat][sub]) {
            grouped[cat][sub] = [];
        }
        grouped[cat][sub].push(p);
    });

    const result = {};
    Object.keys(grouped).sort().forEach((cat) => {
        result[cat] = {};
        Object.keys(grouped[cat]).sort().forEach((sub) => {
            result[cat][sub] = grouped[cat][sub].slice().sort((a, b) => {
                if (sortBy === 'dossard') {
                    return (Number(a.dossard) || 0) - (Number(b.dossard) || 0);
                }
                return a.nom.localeCompare(b.nom) || a.prenom.localeCompare(b.prenom);
            });
        });
    });

    return result;
}

function distinctCategories(list) {
    const cats = new Set();
    list.forEach((p) => {
        if (p.categorie) {
            cats.add(p.categorie.toLowerCase());
        }
    });

    return Array.from(cats).sort();
}

const DEFAULT_COLOR_CATEG = {};

function applyCategStyleToElement(styleElement, colorsCateg) {
    let newStyles = '';
    Object.entries(colorsCateg).forEach(([category, color]) => {
        const inversColor = brightnessByColor(color) < 128 ? '#fff' : '#000';
        newStyles += `
            .${category} .f-color-categ { color: ${color}; }
            .${category} .bg-color-categ { background-color: ${color}; color: ${inversColor}; }
        `;
    });
    styleElement.innerHTML = newStyles;
}

/*
 * Injection des réglages d'une compétition (logos, évènement, couleurs, zones) dans les gabarits
 * d'impression présents dans le document courant. Partagé par print.html (génération) et
 * preview.html (aperçu live dans l'onglet Configuration) : ne clone ni ne génère rien, se contente
 * de remplir les éléments .club-logo / .sponsor-logo / .event-name / .event-lieu / .resultat déjà
 * présents dans le document.
 */
function displayClubLogo(competition) {
    document.querySelectorAll('.club-logo').forEach((el) => {
        const img = document.createElement('img');
        img.src = competition.club.logo;
        el.appendChild(img);
    });
}

function displaySponsorLogos(competition) {
    /* La CSS d'impression cible .sponsor-logo > div > img pour la taille : chaque logo doit être enveloppé dans un div. */
    const wrap = document.createElement('div');
    (competition.sponsors.logos || []).forEach((url) => {
        const div = document.createElement('div');
        const img = document.createElement('img');
        img.src = url;
        div.appendChild(img);
        wrap.appendChild(div);
    });

    document.querySelectorAll('.sponsor-logo').forEach((el) => {
        el.innerHTML = wrap.innerHTML;
    });
}

function displayEventInfo(competition) {
    document.querySelectorAll('.event-name').forEach((el) => { el.innerHTML = competition.event.name; });
    document.querySelectorAll('.event-lieu').forEach((el) => { el.innerHTML = competition.event.lieu; });
}

/* Le nombre de zones+top n'est plus unique pour toute la compétition (voir js/scoring.js) : la
 * légende de la fiche navette affiche le maximum configuré sur les voies, pour couvrir toutes les
 * performances possibles même si certaines voies ont moins de zones. */
function maxNbZones(competition) {
    let max = 3;
    Object.values(competition.voiesByCategory || {}).forEach((voies) => {
        (voies || []).forEach((voie) => {
            if (voie.nbZones > max) {
                max = voie.nbZones;
            }
        });
    });
    return max;
}

function displayNbZones(competition) {
    const nb = maxNbZones(competition);
    const resultTable = document.createElement('table');
    resultTable.classList.add('nowrap');
    const resultTableTr = resultTable.insertRow();

    const resultTableInfo = document.createElement('table');
    resultTableInfo.classList.add('nowrap');
    const resultTableInfoTr = resultTableInfo.insertRow();

    for (let i = 0; i < nb; i++) {
        resultTableTr.insertCell().innerText = i;

        let htmlContent = '<strong>' + i + '</strong> = a atteint Z' + i;
        if (i === 0) {
            htmlContent = '<strong>' + i + '</strong> = n\'a pas atteint Z1';
        }
        resultTableInfoTr.insertCell().innerHTML = htmlContent;
    }

    resultTableTr.insertCell().innerText = 'T';
    resultTableInfoTr.insertCell().innerHTML = '<strong>T</strong> = a topé la voie';

    document.querySelectorAll('.resultat').forEach((zone) => {
        zone.innerHTML = '';
        zone.appendChild(resultTable.cloneNode(true));
    });

    document.querySelectorAll('.resultat-info').forEach((zone) => {
        zone.innerHTML = '';
        zone.appendChild(resultTableInfo.cloneNode(true));
    });
}

const ESSAI_LABELS = ['1er essai', '2ème essai', '3ème essai', '4ème essai', '5ème essai'];

/* Mini grille "0 1 2 ... T" d'une cellule du tableau de voies de la fiche navette, propre à la
 * voie (son propre nbZones), contrairement à la légende (.resultat-info) qui reste basée sur le
 * maximum de la compétition (voir maxNbZones) pour rester lisible même si la voie change de ligne. */
function buildVoieResultatContent(nbZones) {
    const table = document.createElement('table');
    table.className = 'nowrap';
    const tr = table.insertRow();
    for (let i = 0; i < nbZones; i++) {
        tr.insertCell().textContent = i;
    }
    tr.insertCell().textContent = 'T';
    return table;
}

/* Tableau de voies de la fiche navette : une ligne par voie configurée pour la catégorie, une
 * colonne par essai configuré pour la compétition (voir js/print-templates.js pour l'emplacement
 * dans le gabarit, partagé par print.html et preview.html). */
function buildNavetteVoiesTable(voies, nbEssaisMax) {
    const table = document.createElement('table');
    table.className = 'navette-voies-table';

    const headRow = table.createTHead().insertRow();
    const corner = document.createElement('th');
    corner.className = 'bordered cell-head navette-voies-corner';
    headRow.appendChild(corner);
    for (let e = 0; e < nbEssaisMax; e++) {
        const th = document.createElement('th');
        th.className = 'bordered cell-head';
        th.textContent = ESSAI_LABELS[e] || (e + 1) + 'ème essai';
        headRow.appendChild(th);
    }

    const tbody = table.createTBody();
    (voies.length ? voies : [{ nbZones: 3 }, { nbZones: 3 }, { nbZones: 3 }]).forEach((voie, index) => {
        const row = tbody.insertRow();
        const label = row.insertCell();
        label.className = 'bordered voie cell-head';
        label.textContent = 'Voie ' + (index + 1);
        for (let e = 0; e < nbEssaisMax; e++) {
            const cell = row.insertCell();
            cell.className = 'bordered navette-resultat';
            cell.appendChild(buildVoieResultatContent(voie.nbZones || 3));
        }
    });

    return table;
}

/* Remplit le conteneur .navette-voies-wrap du gabarit navette (cat = catégorie en minuscules,
 * clé de competition.voiesByCategory). */
function renderNavetteVoies(container, competition, cat) {
    if (!container) {
        return;
    }
    const voies = (competition.voiesByCategory || {})[cat] || [];
    container.innerHTML = '';
    container.appendChild(buildNavetteVoiesTable(voies, competition.nbEssaisMax || 4));
}

function applyCompetitionDisplay(competition) {
    displayClubLogo(competition);
    displaySponsorLogos(competition);
    displayEventInfo(competition);
    const styleCateg = document.getElementById('style-categ');
    if (styleCateg) {
        applyCategStyleToElement(styleCateg, competition.colorsCateg || {});
    }
    displayNbZones(competition);
}
