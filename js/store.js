/*
 * Gestion de la persistance localStorage pour plusieurs compétitions.
 * Toutes les clés sont préfixées pour ne jamais entrer en collision avec
 * les clés (non préfixées) utilisées par l'application historique à la racine du projet.
 */

const STORAGE_PREFIX = 'ficheNavetteApp:';
const INDEX_KEY = STORAGE_PREFIX + 'index';

const SPONSOR_DEFAULT_LOGO = 'assets/images/ffme-logo.jpg';
const CLUB_DEFAULT_LOGO = 'assets/images/club-logo-default.jpg';

/*
 * Les compétitions créées avant le passage des chemins de logos par défaut de '../assets/images/...'
 * à 'assets/images/...' (fix des 404 sur GitHub Pages, où '../' remonte hors du repo) ont ce chemin
 * obsolète figé dans leurs données stockées. On le corrige à la volée au chargement : les logos
 * personnalisés sont des data URLs (voir ConfigPanel), donc seuls ces deux défauts peuvent matcher.
 */
function normalizeLegacyAssetPath(value) {
    return typeof value === 'string' && value.startsWith('../assets/images/') ? value.slice(3) : value;
}

/* Normalise les chemins de logo hérités et complète les champs absents des compétitions créées
 * avant leur introduction (ex. 'links', ajouté après coup), pour rester compatible avec les
 * données déjà stockées en localStorage ou dans une sauvegarde JSON plus ancienne. */
function normalizeCompetitionData(data) {
    if (data && data.club) {
        data.club.logo = normalizeLegacyAssetPath(data.club.logo);
    }
    if (data && data.sponsors && Array.isArray(data.sponsors.logos)) {
        data.sponsors.logos = data.sponsors.logos.map(normalizeLegacyAssetPath);
    }
    if (data && !Array.isArray(data.links)) {
        data.links = [];
    }
    if (data && !data.voiesByCategory) {
        data.voiesByCategory = {};
    }
    /* Le nombre de zones+top était autrefois unique pour toute la compétition (data.nbZones) ;
     * il se règle maintenant voie par voie. On reporte l'ancienne valeur globale sur chaque voie qui
     * n'a pas encore la sienne, pour les compétitions créées avant ce changement. */
    if (data && data.voiesByCategory) {
        const legacyNbZones = Number(data.nbZones) || 3;
        Object.values(data.voiesByCategory).forEach((voies) => {
            (voies || []).forEach((voie) => {
                if (!voie.nbZones) {
                    voie.nbZones = legacyNbZones;
                }
            });
        });
    }
    if (data && !data.results) {
        data.results = { qualif: {} };
    }
    if (data && !data.results.qualif) {
        data.results.qualif = {};
    }
    if (data && !data.results.finale) {
        data.results.finale = {};
    }
    if (data && !data.nbEssaisMax) {
        data.nbEssaisMax = 4;
    }
    if (data && data.nbQualifies === undefined) {
        data.nbQualifies = 0;
    }
    return data;
}

function defaultCompetitionData(name, lieu) {
    return {
        event: {
            name: name || '-- Nom de l\'événement --',
            lieu: lieu || '❖ Lieu de l\'événement ❖',
        },
        club: {
            logo: CLUB_DEFAULT_LOGO,
        },
        sponsors: {
            logos: [SPONSOR_DEFAULT_LOGO],
        },
        nbEssaisMax: 4,
        nbQualifies: 0,
        colorsCateg: {},
        participants: [],
        dossardBlocks: {},
        nextBlockBase: 100,
        links: [],
        voiesByCategory: {},
        results: { qualif: {}, finale: {} },
    };
}

const CompetitionStore = {
    listCompetitions() {
        const raw = localStorage.getItem(INDEX_KEY);
        if (!raw) {
            return [];
        }
        try {
            return JSON.parse(raw);
        } catch (e) {
            return [];
        }
    },

    saveIndex(index) {
        localStorage.setItem(INDEX_KEY, JSON.stringify(index));
    },

    create(name, lieu) {
        const id = uuid();
        const data = defaultCompetitionData(name, lieu);
        this.save(id, data);

        const index = this.listCompetitions();
        index.push({
            id,
            name: data.event.name,
            lieu: data.event.lieu,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
        });
        this.saveIndex(index);

        return id;
    },

    load(id) {
        const raw = localStorage.getItem(STORAGE_PREFIX + 'comp:' + id);
        if (!raw) {
            return null;
        }
        try {
            return normalizeCompetitionData(JSON.parse(raw));
        } catch (e) {
            return null;
        }
    },

    save(id, data) {
        localStorage.setItem(STORAGE_PREFIX + 'comp:' + id, JSON.stringify(data));

        const index = this.listCompetitions();
        const entry = index.find((c) => c.id === id);
        if (entry) {
            entry.name = data.event.name;
            entry.lieu = data.event.lieu;
            entry.updatedAt = new Date().toISOString();
            this.saveIndex(index);
        }
    },

    remove(id) {
        localStorage.removeItem(STORAGE_PREFIX + 'comp:' + id);
        const index = this.listCompetitions().filter((c) => c.id !== id);
        this.saveIndex(index);
    },

    participantCount(id) {
        const data = this.load(id);
        return data && data.participants ? data.participants.length : 0;
    },

    /* Sauvegarde complète de toutes les compétitions (config + participants), pour export JSON. */
    exportAll() {
        const index = this.listCompetitions();
        const competitions = {};
        index.forEach((entry) => {
            const data = this.load(entry.id);
            if (data) {
                competitions[entry.id] = data;
            }
        });

        return {
            app: 'ficheNavetteApp',
            version: 1,
            exportedAt: new Date().toISOString(),
            index: index,
            competitions: competitions,
        };
    },

    /* Est-ce qu'au moins une compétition du fichier de sauvegarde existe déjà localement (même id) ? */
    hasConflicts(payload) {
        const existingIds = new Set(this.listCompetitions().map((c) => c.id));
        return Object.keys(payload.competitions || {}).some((id) => existingIds.has(id));
    },

    /*
     * Importe une sauvegarde produite par exportAll(). overwriteExisting décide du comportement pour
     * les compétitions dont l'id existe déjà localement : true les remplace par la version du
     * fichier, false les ignore (seules les compétitions nouvelles sont ajoutées).
     * Retourne un résumé { added, replaced, skipped }.
     */
    importAll(payload, overwriteExisting) {
        const index = this.listCompetitions();
        const existingIds = new Set(index.map((c) => c.id));
        const fileIndexById = new Map((payload.index || []).map((entry) => [entry.id, entry]));

        let added = 0;
        let replaced = 0;
        let skipped = 0;

        Object.entries(payload.competitions || {}).forEach(([id, rawData]) => {
            const isExisting = existingIds.has(id);

            if (isExisting && !overwriteExisting) {
                skipped += 1;
                return;
            }

            const data = normalizeCompetitionData(rawData);
            localStorage.setItem(STORAGE_PREFIX + 'comp:' + id, JSON.stringify(data));

            if (isExisting) {
                const entry = index.find((c) => c.id === id);
                entry.name = data.event.name;
                entry.lieu = data.event.lieu;
                entry.updatedAt = new Date().toISOString();
                replaced += 1;
            } else {
                const fileEntry = fileIndexById.get(id);
                index.push({
                    id: id,
                    name: data.event.name,
                    lieu: data.event.lieu,
                    createdAt: (fileEntry && fileEntry.createdAt) || new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                });
                existingIds.add(id);
                added += 1;
            }
        });

        this.saveIndex(index);
        return { added: added, replaced: replaced, skipped: skipped };
    },
};
