/*
 * Synchronisation en direct (optionnelle) de la saisie des résultats entre plusieurs appareils,
 * via Firebase Firestore (plan gratuit "Spark"). Totalement optionnel : tant qu'aucune
 * configuration Firebase n'est enregistrée, tout fonctionne en local uniquement (localStorage),
 * exactement comme le reste de l'App.
 *
 * Trois types de données distincts, chacun dans sa propre partie du document Firestore de la
 * compétition (voir _mancheRef / _competitionRef) :
 * - les résultats de qualif (performance/essais) et de finale (points/temps), chacun dans son
 *   propre document ("manche" 'qualif' ou 'finale'), synchronisés en direct pendant la saisie ;
 * - la configuration complète de la compétition (événement, participants, voies...), synchronisée
 *   ponctuellement via les boutons "Forcer la synchro" / "Récupérer" de l'accueil (js/home.js).
 *
 * Le SDK Firebase (bundles "compat", pas de modules ES, pour rester compatible file://) n'est
 * chargé depuis le CDN qu'au moment où une configuration est effectivement présente.
 *
 * La configuration Firebase (apiKey, projectId...) n'est pas un secret : elle identifie le projet
 * mais c'est la configuration des règles de sécurité Firestore qui protège les données, pas cette
 * clé. Elle est stockée globalement (pas par compétition) car un seul projet Firebase sert pour
 * toutes les compétitions du club.
 */
const ResultsSync = {
    CONFIG_KEY: STORAGE_PREFIX + 'syncConfig',
    _app: null,
    _db: null,
    _sdkPromise: null,

    getConfig() {
        const raw = localStorage.getItem(this.CONFIG_KEY);
        if (!raw) {
            return null;
        }
        try {
            return JSON.parse(raw);
        } catch (e) {
            return null;
        }
    },

    isConfigured() {
        return !!this.getConfig();
    },

    saveConfig(config) {
        localStorage.setItem(this.CONFIG_KEY, JSON.stringify(config));
        this._app = null;
        this._db = null;
    },

    disable() {
        localStorage.removeItem(this.CONFIG_KEY);
        this._app = null;
        this._db = null;
    },

    _loadSdk() {
        if (this._sdkPromise) {
            return this._sdkPromise;
        }
        this._sdkPromise = new Promise((resolve, reject) => {
            if (typeof firebase !== 'undefined') {
                resolve();
                return;
            }
            const appScript = document.createElement('script');
            appScript.src = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js';
            appScript.onload = () => {
                const firestoreScript = document.createElement('script');
                firestoreScript.src = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore-compat.js';
                firestoreScript.onload = () => resolve();
                firestoreScript.onerror = () => reject(new Error('Impossible de charger le SDK Firestore.'));
                document.head.appendChild(firestoreScript);
            };
            appScript.onerror = () => reject(new Error('Impossible de charger le SDK Firebase.'));
            document.head.appendChild(appScript);
        });
        return this._sdkPromise;
    },

    async _getDb() {
        const config = this.getConfig();
        if (!config) {
            return null;
        }
        await this._loadSdk();
        if (!this._db) {
            this._app = firebase.apps && firebase.apps.length ? firebase.app() : firebase.initializeApp(config);
            this._db = firebase.firestore();
        }
        return this._db;
    },

    /* manche : 'qualif' ou 'finale', chacune dans son propre document de la sous-collection
     * "resultats" de la compétition. */
    _mancheRef(db, competitionId, manche) {
        return db.collection('competitions').doc(competitionId).collection('resultats').doc(manche);
    },

    _competitionRef(db, competitionId) {
        return db.collection('competitions').doc(competitionId);
    },

    /* Écoute les changements distants d'une manche ('qualif' ou 'finale'). onUpdate(data) est
     * appelé à chaque mise à jour (données déjà au format competition.results.qualif ou .finale).
     * Retourne une fonction de désinscription (no-op si la synchro n'est pas configurée).
     * onError(err) est appelé en cas d'échec de connexion. */
    async subscribe(competitionId, manche, onUpdate, onError) {
        try {
            const db = await this._getDb();
            if (!db) {
                return () => {};
            }
            return this._mancheRef(db, competitionId, manche).onSnapshot(
                (snap) => onUpdate(snap.exists ? (snap.data() || {}) : {}),
                (err) => { if (onError) onError(err); }
            );
        } catch (err) {
            if (onError) onError(err);
            return () => {};
        }
    },

    /* Pousse le résultat (performance + essais) d'un participant sur une voie de qualif, sans
     * écraser les autres participants/voies déjà enregistrés par d'autres appareils : set(...,
     * {merge:true}) fait une fusion récursive des objets imbriqués, donc passer un objet réellement
     * imbriqué {participantId: {voieId: data}} ne touche que ce champ précis. Une clé à points
     * plate ("participantId.voieId") NE marche PAS ici (contrairement à update()) : set() la
     * traiterait comme un unique nom de champ littéral contenant un point, pas comme un chemin
     * imbriqué. */
    async pushResult(competitionId, participantId, voieId, data) {
        const db = await this._getDb();
        if (!db) {
            return;
        }
        await this._mancheRef(db, competitionId, 'qualif').set({ [participantId]: { [voieId]: data } }, { merge: true });
    },

    /* Pousse le résultat (points + temps) d'un participant en finale. Contrairement à la qualif,
     * les résultats de finale ne sont pas imbriqués par voie : un seul objet {points, temps} par
     * participant, remplacé en bloc (merge:true ne touche donc que ce participant). */
    async pushFinaleResult(competitionId, participantId, data) {
        const db = await this._getDb();
        if (!db) {
            return;
        }
        await this._mancheRef(db, competitionId, 'finale').set({ [participantId]: data }, { merge: true });
    },

    /* Pousse l'intégralité des résultats locaux d'une manche (utilisé une fois, à l'activation de
     * la synchro, pour partager ce qui a déjà été saisi en local avant de connecter cet appareil,
     * ou à la demande via le bouton "Forcer la synchro vers Firebase"). */
    async pushAll(competitionId, manche, resultats) {
        const db = await this._getDb();
        if (!db) {
            return;
        }
        await this._mancheRef(db, competitionId, manche).set(resultats || {}, { merge: true });
    },

    /* Supprime les résultats distants (qualif ou finale) des participants donnés (bouton
     * "Réinitialiser la saisie"). FieldValue.delete() est nécessaire ici : un simple merge avec un
     * objet vide ou absent ne supprime rien côté serveur, il faut explicitement marquer chaque
     * champ participant à supprimer. */
    async deleteResults(competitionId, manche, participantIds) {
        const db = await this._getDb();
        if (!db || !participantIds.length) {
            return;
        }
        const updates = {};
        participantIds.forEach((participantId) => {
            updates[participantId] = firebase.firestore.FieldValue.delete();
        });
        await this._mancheRef(db, competitionId, manche).set(updates, { merge: true });
    },

    /* Lecture ponctuelle (pas d'abonnement) des résultats distants d'une manche, utilisée par le
     * bouton "Récupérer depuis Firebase" pour rapatrier manuellement ce que d'autres appareils ont
     * saisi. */
    async pullOnce(competitionId, manche) {
        const db = await this._getDb();
        if (!db) {
            return {};
        }
        const snap = await this._mancheRef(db, competitionId, manche).get();
        return snap.exists ? (snap.data() || {}) : {};
    },

    /*
     * Configuration complète d'une compétition (tout sauf les résultats de qualif, qui ont leur
     * propre synchro ci-dessus, dans une sous-collection distincte) : événement, club, sponsors,
     * participants, voies, liens... Permet de partager une compétition créée sur un appareil (son
     * existence même, pas seulement ses résultats) avec les autres via les boutons "Forcer la
     * synchro" / "Récupérer" de l'accueil.
     */
    async pushCompetitionConfig(competitionId, data) {
        const db = await this._getDb();
        if (!db) {
            return;
        }
        const { results, ...config } = data;
        await this._competitionRef(db, competitionId).set(config);
    },

    /* Liste toutes les compétitions connues de Firebase (id + configuration), pour rapatrier sur un
     * nouvel appareil des compétitions qui n'existent pas encore en local. */
    async listRemoteCompetitions() {
        const db = await this._getDb();
        if (!db) {
            return [];
        }
        const snap = await db.collection('competitions').get();
        return snap.docs.map((doc) => ({ id: doc.id, config: doc.data() || {} }));
    },
};
