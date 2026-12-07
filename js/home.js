(function () {
    const grid = document.getElementById('competitions-grid');
    const emptyState = document.getElementById('empty-state');
    const modal = document.getElementById('modal-new-competition');
    const inputName = document.getElementById('new-competition-name');
    const inputLieu = document.getElementById('new-competition-lieu');

    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str == null ? '' : str;
        return div.innerHTML;
    }

    function formatDate(iso) {
        if (!iso) {
            return '';
        }
        const d = new Date(iso);
        return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    }

    function render() {
        const competitions = CompetitionStore.listCompetitions()
            .slice()
            .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

        grid.innerHTML = '';

        if (competitions.length === 0) {
            emptyState.classList.remove('hidden');
            return;
        }
        emptyState.classList.add('hidden');

        competitions.forEach((comp) => {
            const nbParticipants = CompetitionStore.participantCount(comp.id);
            const card = document.createElement('div');
            card.className = 'competition-card';
            card.innerHTML = `
                <h3>${escapeHtml(comp.name)}</h3>
                <div class="meta">${escapeHtml(comp.lieu)}</div>
                <div class="meta">${nbParticipants} participant${nbParticipants > 1 ? 's' : ''} · maj ${formatDate(comp.updatedAt)}</div>
                <div class="actions">
                    <button class="btn btn-sm btn-danger" data-action="delete" data-id="${comp.id}">Supprimer</button>
                    <button class="btn btn-sm btn-primary" data-action="edit" data-id="${comp.id}">Éditer</button>
                </div>
            `;
            card.addEventListener('click', (e) => {
                if (e.target.closest('[data-action]')) {
                    return;
                }
                window.location.href = 'edit.html?id=' + encodeURIComponent(comp.id);
            });
            grid.appendChild(card);
        });

        grid.querySelectorAll('[data-action="edit"]').forEach((btn) => {
            btn.addEventListener('click', () => {
                window.location.href = 'edit.html?id=' + encodeURIComponent(btn.dataset.id);
            });
        });

        grid.querySelectorAll('[data-action="delete"]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.id;
                const comp = competitions.find((c) => c.id === id);
                if (window.confirm('Supprimer définitivement la compétition "' + (comp ? comp.name : '') + '" et tous ses participants ?')) {
                    CompetitionStore.remove(id);
                    render();
                }
            });
        });
    }

    function openModal() {
        inputName.value = '';
        inputLieu.value = '';
        modal.classList.remove('hidden');
        inputName.focus();
    }

    function closeModal() {
        modal.classList.add('hidden');
    }

    document.getElementById('btn-new-competition').addEventListener('click', openModal);
    document.getElementById('btn-new-competition-empty').addEventListener('click', openModal);
    document.getElementById('btn-cancel-new-competition').addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeModal();
        }
    });

    document.getElementById('btn-confirm-new-competition').addEventListener('click', () => {
        const name = inputName.value.trim() || 'Nouvelle compétition';
        const lieu = inputLieu.value.trim() || '';
        const id = CompetitionStore.create(name, lieu);
        window.location.href = 'edit.html?id=' + encodeURIComponent(id);
    });

    /*
     * Export/import de sauvegarde (JSON) : permet de récupérer toutes les compétitions d'un
     * ordinateur à l'autre (ou de les mettre à l'abri), puisque tout est stocké en localStorage.
     */
    document.getElementById('btn-export-all').addEventListener('click', () => {
        const payload = CompetitionStore.exportAll();
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        const date = new Date().toISOString().slice(0, 10);
        link.href = url;
        link.download = 'sauvegarde-competitions-' + date + '.json';
        link.click();
        URL.revokeObjectURL(url);
    });

    const importFileInput = document.getElementById('import-all-file-input');
    const importFeedback = document.getElementById('import-all-feedback');

    document.getElementById('btn-import-all').addEventListener('click', () => importFileInput.click());

    importFileInput.addEventListener('change', () => {
        importFeedback.innerHTML = '';
        const file = importFileInput.files[0];
        if (!file) {
            return;
        }

        const reader = new FileReader();
        reader.onload = () => {
            importFileInput.value = '';

            let payload;
            try {
                payload = JSON.parse(reader.result);
            } catch (e) {
                importFeedback.innerHTML = '<div class="alert alert-error">Ce fichier n\'est pas un JSON valide.</div>';
                return;
            }

            if (!payload || typeof payload.competitions !== 'object') {
                importFeedback.innerHTML = '<div class="alert alert-error">Ce fichier ne ressemble pas à une sauvegarde de cette application.</div>';
                return;
            }

            let overwriteExisting = false;
            if (CompetitionStore.hasConflicts(payload)) {
                overwriteExisting = window.confirm(
                    'Certaines compétitions de ce fichier existent déjà ici. '
                    + 'Les remplacer par la version du fichier ? '
                    + '(Annuler conserve la version locale et n\'importe que les compétitions nouvelles.)'
                );
            }

            const result = CompetitionStore.importAll(payload, overwriteExisting);
            importFeedback.innerHTML = '<div class="alert alert-success">Import terminé : '
                + result.added + ' ajoutée(s), ' + result.replaced + ' remplacée(s), '
                + result.skipped + ' ignorée(s).</div>';
            render();
        };
        reader.readAsText(file);
    });

    /*
     * Synchronisation en direct (Firebase) : réglage global à toute l'application (un seul projet
     * Firebase sert pour toutes les compétitions du club, voir js/results-sync.js), donc configuré
     * ici depuis l'accueil plutôt que dans l'onglet Résultats de chaque compétition.
     */
    (function initSyncUi() {
        const statusText = document.getElementById('sync-status-text');
        const btnConfigure = document.getElementById('btn-configure-sync');
        const syncModal = document.getElementById('modal-sync-config');
        const textarea = document.getElementById('sync-config-json');
        const error = document.getElementById('sync-config-error');
        const bulkActions = document.getElementById('sync-bulk-actions');
        const bulkFeedback = document.getElementById('sync-bulk-feedback');
        const btnShare = document.getElementById('btn-share-app');
        const shareModal = document.getElementById('modal-share-app');
        const shareLinkInput = document.getElementById('share-app-link');
        const shareFeedback = document.getElementById('share-app-feedback');

        /* Pousse chaque compétition locale (configuration complète + résultats de qualif et de
         * finale) sur Firebase, pour la partager avec les autres appareils : sa seule existence
         * locale, pas seulement sa saisie en cours. Aussi appelé une fois à l'activation de la
         * synchro, pour ne pas qu'un abonnement aux résultats écrase une compétition avec un
         * document encore vide. */
        function pushAllCompetitions() {
            return Promise.all(CompetitionStore.listCompetitions().map((comp) => {
                const data = CompetitionStore.load(comp.id);
                if (!data) {
                    return Promise.resolve();
                }
                return Promise.all([
                    ResultsSync.pushCompetitionConfig(comp.id, data),
                    ResultsSync.pushAll(comp.id, 'qualif', data.results.qualif),
                    ResultsSync.pushAll(comp.id, 'finale', data.results.finale),
                ]);
            }));
        }

        /* Rapatrie depuis Firebase la configuration complète et les résultats de qualif et de
         * finale de toutes les compétitions connues du projet Firebase, y compris celles qui
         * n'existent pas encore en local (créées sur un autre appareil) : elles sont alors ajoutées
         * à l'index local. */
        function pullAllCompetitions() {
            return ResultsSync.listRemoteCompetitions().then((remoteCompetitions) => Promise.all(
                remoteCompetitions.map(({ id, config }) => Promise.all([
                    ResultsSync.pullOnce(id, 'qualif'),
                    ResultsSync.pullOnce(id, 'finale'),
                ]).then(([remoteQualif, remoteFinale]) => {
                    const data = normalizeCompetitionData({
                        ...config,
                        results: {
                            qualif: remoteQualif || {},
                            finale: remoteFinale || {},
                        },
                    });
                    CompetitionStore.save(id, data);

                    const index = CompetitionStore.listCompetitions();
                    if (!index.some((c) => c.id === id)) {
                        index.push({
                            id,
                            name: data.event.name,
                            lieu: data.event.lieu,
                            createdAt: new Date().toISOString(),
                            updatedAt: new Date().toISOString(),
                        });
                        CompetitionStore.saveIndex(index);
                    }
                }))
            ));
        }

        /*
         * Partage de l'app avec la config Firebase déjà intégrée (lien "prêt à l'emploi" pour les
         * autres membres de la table de marque, qui n'ont ainsi ni le lien ni la config à saisir à
         * la main). La config n'est pas plus secrète qu'en saisie manuelle (voir la note de la
         * modale "Configurer Firebase") : ce sont les règles de sécurité Firestore qui protègent
         * les données, pas ces identifiants.
         */
        function buildShareUrl(config) {
            const url = new URL(window.location.href);
            url.hash = '';
            url.search = '';
            url.searchParams.set('syncConfig', btoa(JSON.stringify(config)));
            return url.toString();
        }

        /* Si l'URL contient une config Firebase partagée (voir buildShareUrl), l'enregistre et
         * rapatrie aussitôt les compétitions existantes — comme à l'activation manuelle de la
         * synchro, mais avec un pull plutôt qu'un push puisqu'un appareil qui reçoit ce lien n'a en
         * général encore aucune compétition en local. Nettoie l'URL dans tous les cas (avant même de
         * savoir si le décodage réussit), pour ne jamais laisser la config dans l'historique. */
        function applyIncomingShareLink() {
            const params = new URLSearchParams(window.location.search);
            const encoded = params.get('syncConfig');
            if (!encoded) {
                return;
            }

            params.delete('syncConfig');
            const query = params.toString();
            window.history.replaceState(null, '', window.location.pathname + (query ? '?' + query : '') + window.location.hash);

            let config;
            try {
                config = JSON.parse(atob(encoded));
            } catch (e) {
                return;
            }
            if (!config || !config.apiKey || !config.projectId) {
                return;
            }

            ResultsSync.saveConfig(config);
            refreshStatus();
            bulkFeedback.textContent = '🔄 Récupération des compétitions depuis Firebase…';
            pullAllCompetitions()
                .then(() => {
                    bulkFeedback.textContent = '✅ Compétitions récupérées depuis Firebase.';
                    render();
                })
                .catch((err) => {
                    console.error('Échec de la récupération depuis Firebase :', err);
                    bulkFeedback.textContent = '⚠️ Échec de la récupération' + (err && err.message ? ' : ' + err.message : '.');
                });
        }

        function refreshStatus() {
            if (ResultsSync.isConfigured()) {
                statusText.textContent = 'Synchronisation Firebase active : les résultats saisis sont partagés en direct entre les appareils.';
                btnConfigure.textContent = 'Modifier la configuration';
                btnShare.classList.remove('hidden');
                bulkActions.classList.remove('hidden');
            } else {
                statusText.textContent = 'Non configurée — la saisie reste locale à cet ordinateur.';
                btnConfigure.textContent = 'Configurer Firebase';
                btnShare.classList.add('hidden');
                bulkActions.classList.add('hidden');
            }
        }
        refreshStatus();
        applyIncomingShareLink();

        btnShare.addEventListener('click', () => {
            const config = ResultsSync.getConfig();
            if (!config) {
                window.alert('Configure d\'abord Firebase avant de partager l\'app.');
                return;
            }
            shareLinkInput.value = buildShareUrl(config);
            shareFeedback.textContent = '';
            shareModal.classList.remove('hidden');
        });

        document.getElementById('btn-close-share-app').addEventListener('click', () => shareModal.classList.add('hidden'));
        shareModal.addEventListener('click', (e) => {
            if (e.target === shareModal) {
                shareModal.classList.add('hidden');
            }
        });

        document.getElementById('btn-copy-share-link').addEventListener('click', () => {
            shareLinkInput.select();
            shareLinkInput.setSelectionRange(0, shareLinkInput.value.length);

            const fallbackCopy = () => {
                try {
                    return document.execCommand('copy') ? Promise.resolve() : Promise.reject(new Error('Échec de la copie'));
                } catch (e) {
                    return Promise.reject(e);
                }
            };

            const copyPromise = navigator.clipboard && navigator.clipboard.writeText
                ? navigator.clipboard.writeText(shareLinkInput.value).catch(fallbackCopy)
                : fallbackCopy();

            copyPromise
                .then(() => { shareFeedback.textContent = '✅ Lien copié dans le presse-papiers.'; })
                .catch(() => { shareFeedback.textContent = '⚠️ Impossible de copier automatiquement : sélectionne et copie le lien manuellement.'; });
        });

        document.getElementById('btn-force-push-sync').addEventListener('click', () => {
            bulkFeedback.textContent = '🔄 Envoi en cours…';
            pushAllCompetitions()
                .then(() => { bulkFeedback.textContent = '✅ Toutes les compétitions ont été envoyées sur Firebase.'; })
                .catch((err) => {
                    console.error('Échec de l\'envoi vers Firebase :', err);
                    bulkFeedback.textContent = '⚠️ Échec de l\'envoi' + (err && err.message ? ' : ' + err.message : '.');
                });
        });

        document.getElementById('btn-pull-sync').addEventListener('click', () => {
            if (!window.confirm('Remplacer la configuration et les résultats (qualification et finale) locaux de toutes les compétitions par ceux de Firebase (et ajouter celles créées sur un autre appareil) ? Les saisies locales non envoyées seront perdues.')) {
                return;
            }
            bulkFeedback.textContent = '🔄 Récupération en cours…';
            pullAllCompetitions()
                .then(() => {
                    bulkFeedback.textContent = '✅ Toutes les compétitions ont été mises à jour depuis Firebase.';
                    render();
                })
                .catch((err) => {
                    console.error('Échec de la récupération depuis Firebase :', err);
                    bulkFeedback.textContent = '⚠️ Échec de la récupération' + (err && err.message ? ' : ' + err.message : '.');
                });
        });

        btnConfigure.addEventListener('click', () => {
            const config = ResultsSync.getConfig();
            textarea.value = config ? JSON.stringify(config, null, 2) : '';
            error.textContent = '';
            syncModal.classList.remove('hidden');
        });

        document.getElementById('btn-cancel-sync-config').addEventListener('click', () => syncModal.classList.add('hidden'));
        syncModal.addEventListener('click', (e) => {
            if (e.target === syncModal) {
                syncModal.classList.add('hidden');
            }
        });

        document.getElementById('btn-disable-sync').addEventListener('click', () => {
            ResultsSync.disable();
            refreshStatus();
            syncModal.classList.add('hidden');
        });

        document.getElementById('btn-save-sync-config').addEventListener('click', () => {
            let config;
            try {
                config = JSON.parse(textarea.value);
            } catch (e) {
                error.textContent = 'JSON invalide.';
                return;
            }
            if (!config.apiKey || !config.projectId) {
                error.textContent = 'La configuration doit au moins contenir "apiKey" et "projectId".';
                return;
            }
            ResultsSync.saveConfig(config);
            pushAllCompetitions().catch((err) => console.error('Échec de l\'envoi initial vers Firebase :', err));
            refreshStatus();
            syncModal.classList.add('hidden');
        });
    })();

    render();
})();
