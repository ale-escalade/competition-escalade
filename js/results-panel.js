/*
 * Onglet "Résultats" : saisie des performances/essais par voie pour une catégorie, et classement
 * en direct par sous-catégorie (genre). Calcul des points via js/scoring.js (formules du classeur
 * Google Sheets historique). Synchronisation optionnelle multi-appareils via js/results-sync.js.
 */
class ResultsPanel {
    constructor(competitionId, competition, persist) {
        this.competitionId = competitionId;
        this.competition = competition;
        this.persist = persist;
        this.currentCategorie = null;
        this.currentManche = 'qualif';
        this.currentView = 'saisie';
        this.unsub = null;
        this.unsubFinale = null;
        /* Résultats (participant+voie) en cours d'envoi vers Firebase : tant qu'une entrée est ici,
         * un snapshot distant reçu entre-temps ne doit pas écraser la saisie locale avec une valeur
         * encore ancienne (la confirmation du push n'a pas forcément fini de faire l'aller-retour),
         * voir #subscribeSync() et #applyResultatChange(). */
        this._pendingEdits = new Map();
        /* Équivalent pour les résultats de finale (points+temps), pas imbriqués par voie : un seul
         * participantId par entrée. Voir #subscribeSync() et #initFinaleSaisieEvents(). */
        this._pendingFinaleEdits = new Set();
        /* Participants dont la suppression (bouton "Réinitialiser la saisie") est en cours d'envoi
         * vers Firebase : même logique que _pendingEdits, pour qu'un snapshot distant pas encore à
         * jour ne fasse pas réapparaître des résultats qu'on vient d'effacer localement. Commun aux
         * deux manches puisque la réinitialisation efface qualif ET finale pour ces participants. */
        this._pendingDeletes = new Set();
        /* Participant de la ligne mise en évidence par un clic dans le tableau de saisie (qualif ou
         * finale) : mémorisé pour rester visible après un re-rendu du tableau (déclenché par la
         * saisie d'un résultat dans la même ligne). */
        this._selectedSaisieParticipant = null;
        this._selectedFinaleSaisieParticipant = null;

        this.#initCategorieSelect();
        this.#initMancheToggle();
        this.#initViewToggle();
        this.#initSaisieEvents();
        this.#initResultatModal();
        this.#initPrintButton();
        this.#initFinaleSaisieEvents();
        this.#initPrintOrdrePassageButton();
        this.#initPrintClassementFinaleButton();
        this.#initResetButton();
        this.#initExportButton();
        this.render();
        this.#subscribeSync();
    }

    #initPrintButton() {
        document.getElementById('btn-print-classement').addEventListener('click', () => {
            if (!this.currentCategorie) {
                return;
            }
            const url = 'print-classement.html?id=' + encodeURIComponent(this.competitionId)
                + '&cat=' + encodeURIComponent(this.currentCategorie);
            window.open(url, '_blank');
        });
    }

    #initPrintOrdrePassageButton() {
        document.getElementById('btn-print-ordre-passage').addEventListener('click', () => {
            if (!this.currentCategorie) {
                return;
            }
            const url = 'print-ordre-passage.html?id=' + encodeURIComponent(this.competitionId)
                + '&cat=' + encodeURIComponent(this.currentCategorie);
            window.open(url, '_blank');
        });
    }

    #initPrintClassementFinaleButton() {
        document.getElementById('btn-print-classement-finale').addEventListener('click', () => {
            if (!this.currentCategorie) {
                return;
            }
            const url = 'print-classement-finale.html?id=' + encodeURIComponent(this.competitionId)
                + '&cat=' + encodeURIComponent(this.currentCategorie);
            window.open(url, '_blank');
        });
    }

    /* Réinitialise toute la saisie (qualif ET finale) des participants de la catégorie affichée,
     * avec confirmation (irréversible). Répercute aussi la suppression sur Firebase si la synchro
     * est active : un simple reset local serait sinon réécrasé par le prochain snapshot distant,
     * qui contient encore les anciennes valeurs tant qu'on ne les a pas explicitement supprimées
     * côté serveur (voir ResultsSync.deleteResults). */
    #initResetButton() {
        document.getElementById('btn-reset-saisie').addEventListener('click', () => {
            const cat = this.currentCategorie;
            if (!cat) {
                return;
            }
            const participants = this.#getParticipantsForCategory(cat);
            if (participants.length === 0) {
                return;
            }
            if (!window.confirm(
                `Réinitialiser toute la saisie (qualifications et finale) des ${participants.length} participant(s) de la catégorie ${cat.toUpperCase()} ? Cette action est irréversible.`
            )) {
                return;
            }

            const competition = this.competition;
            const participantIds = participants.map((p) => p.id);
            participantIds.forEach((id) => {
                delete competition.results.qualif[id];
                delete competition.results.finale[id];
            });
            this.persist();
            this.render();

            if (ResultsSync.isConfigured()) {
                participantIds.forEach((id) => this._pendingDeletes.add(id));
                Promise.all([
                    ResultsSync.deleteResults(this.competitionId, 'qualif', participantIds),
                    ResultsSync.deleteResults(this.competitionId, 'finale', participantIds),
                ])
                    .catch((err) => {
                        console.error('Échec de la suppression des résultats sur Firebase :', err);
                        document.getElementById('resultats-sync-indicator').textContent =
                            '⚠️ Échec de la réinitialisation sur Firebase' + (err && err.message ? ' : ' + err.message : '');
                    })
                    .finally(() => {
                        participantIds.forEach((id) => this._pendingDeletes.delete(id));
                    });
            }
        });
    }

    /* Libellé court texte brut de la performance sur une voie pour l'export xlsx (équivalent de
     * formatPerfClassement() dans js/scoring.js, mais sans le HTML <sup>, qu'un tableur n'affiche
     * pas). */
    #formatPerfForExport(performance, essais, nbZones) {
        if (!(performance > 0)) {
            return '-';
        }
        const label = performance === nbZones ? 'T' : 'Z' + performance;
        return label + ' (' + (essais || 0) + ')';
    }

    #initExportButton() {
        document.getElementById('btn-export-resultats-xlsx').addEventListener('click', () => {
            this.#exportResultatsXlsx();
        });
    }

    /* Export de la catégorie actuellement sélectionnée (comme le reste de l'onglet Résultats :
     * saisie, classement, impression...) en un classeur xlsx à 4 onglets : saisie et classement de
     * qualif, saisie et classement de finale. */
    #exportResultatsXlsx() {
        const competition = this.competition;
        const cat = this.currentCategorie;
        if (!cat) {
            window.alert('Choisis d\'abord une catégorie à exporter.');
            return;
        }

        const voies = competition.voiesByCategory[cat] || [];
        const participants = this.#getParticipantsForCategory(cat);
        const resultatsQualif = competition.results.qualif;
        const resultatsFinale = competition.results.finale;

        const qualifRows = participants.map((p) => {
            const resultatsParticipant = resultatsQualif[p.id] || {};
            const row = {
                'Genre': genreLabel(p.subCategorie),
                'Dossard': p.dossard || '',
                'Nom': p.nom,
                'Prénom': p.prenom,
                'Club': p.club || '',
            };
            voies.forEach((voie, idx) => {
                const r = resultatsParticipant[voie.id] || {};
                row['V' + (idx + 1) + ' Perf'] = r.performance || 0;
                row['V' + (idx + 1) + ' Essais'] = r.essais || 0;
            });
            return row;
        });

        const classementQualifRows = [];
        const finaleRows = [];
        const classementFinaleRows = [];

        const classementParGenre = this.#getQualifClassementParGenre(cat);
        const finalistesParGenre = this.#getFinalistesParGenre(cat);

        ['F', 'M'].forEach((sub) => {
            classementParGenre[sub].forEach((entry) => {
                const resultatsParticipant = resultatsQualif[entry.participant.id] || {};
                const row = {
                    'Genre': genreLabel(sub),
                    'Rang': entry.rang,
                    'Dossard': entry.participant.dossard || '',
                    'Nom': entry.participant.nom,
                    'Prénom': entry.participant.prenom,
                    'Club': entry.participant.club || '',
                };
                voies.forEach((voie, idx) => {
                    const r = resultatsParticipant[voie.id] || {};
                    row['V' + (idx + 1)] = this.#formatPerfForExport(r.performance || 0, r.essais || 0, voie.nbZones);
                });
                row['Points'] = Number(entry.total.toFixed(2));
                classementQualifRows.push(row);
            });

            finalistesParGenre[sub].forEach((entry) => {
                const r = resultatsFinale[entry.participant.id] || {};
                finaleRows.push({
                    'Genre': genreLabel(sub),
                    'Rang qualif': entry.rang,
                    'Dossard': entry.participant.dossard || '',
                    'Nom': entry.participant.nom,
                    'Prénom': entry.participant.prenom,
                    'Club': entry.participant.club || '',
                    'Points': r.points != null ? r.points : '',
                    'Temps': r.temps || '',
                });
            });

            classerFinale(finalistesParGenre[sub], resultatsFinale).forEach((entry) => {
                classementFinaleRows.push({
                    'Genre': genreLabel(sub),
                    'Rang': entry.rang,
                    'Dossard': entry.participant.dossard || '',
                    'Nom': entry.participant.nom,
                    'Prénom': entry.participant.prenom,
                    'Club': entry.participant.club || '',
                    'Points': entry.points,
                    'Position qualif': entry.qualifRang,
                    'Temps': entry.temps || '',
                });
            });
        });

        if (qualifRows.length === 0) {
            window.alert('Aucun participant dans cette catégorie à exporter.');
            return;
        }

        const voieHeaderPairs = voies.map((voie, idx) => ['V' + (idx + 1) + ' Perf', 'V' + (idx + 1) + ' Essais']).flat();
        const voieHeaderSingle = voies.map((voie, idx) => 'V' + (idx + 1));

        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(
            workbook,
            XLSX.utils.json_to_sheet(qualifRows, { header: ['Genre', 'Dossard', 'Nom', 'Prénom', 'Club', ...voieHeaderPairs] }),
            'Qualif'
        );
        XLSX.utils.book_append_sheet(
            workbook,
            XLSX.utils.json_to_sheet(classementQualifRows, { header: ['Genre', 'Rang', 'Dossard', 'Nom', 'Prénom', 'Club', ...voieHeaderSingle, 'Points'] }),
            'Classement qualif'
        );
        XLSX.utils.book_append_sheet(
            workbook,
            XLSX.utils.json_to_sheet(finaleRows, { header: ['Genre', 'Rang qualif', 'Dossard', 'Nom', 'Prénom', 'Club', 'Points', 'Temps'] }),
            'Finale'
        );
        XLSX.utils.book_append_sheet(
            workbook,
            XLSX.utils.json_to_sheet(classementFinaleRows, { header: ['Genre', 'Rang', 'Dossard', 'Nom', 'Prénom', 'Club', 'Points', 'Position qualif', 'Temps'] }),
            'Classement final'
        );

        const fileSuffix = (competition.event.name || 'competition').replace(/[^a-z0-9]+/gi, '_');
        XLSX.writeFile(workbook, 'Resultats_' + fileSuffix + '_' + cat.toUpperCase() + '.xlsx', { compression: true });
    }

    render() {
        this.#renderCategorieOptions();
        this.#renderSaisie();
        this.#renderClassement();
        this.#renderFinaleSaisie();
        this.#renderFinaleClassement();
        this.#refreshOpenModal();
    }

    #refreshOpenModal() {
        const modal = document.getElementById('modal-resultat-participant');
        if (!modal.classList.contains('hidden') && modal.dataset.participant) {
            this.#renderResultatModal(modal.dataset.participant);
        }
    }

    #getCategories() {
        return distinctCategories(this.competition.participants || []);
    }

    #getParticipantsForCategory(cat) {
        return (this.competition.participants || [])
            .filter((p) => (p.categorie || '').toLowerCase() === cat)
            .slice()
            .sort((a, b) => a.subCategorie.localeCompare(b.subCategorie) || a.nom.localeCompare(b.nom) || a.prenom.localeCompare(b.prenom));
    }

    /* Rappel visuel, en grand à côté des actions de la toolbar, de la catégorie actuellement
     * sélectionnée : évite de saisir des résultats dans la mauvaise catégorie par inattention. */
    #renderCategBadge() {
        const badge = document.getElementById('resultats-categ-badge');
        if (!this.currentCategorie) {
            badge.textContent = '';
            badge.classList.add('hidden');
            return;
        }
        badge.textContent = this.currentCategorie.toUpperCase();
        badge.dataset.badge = this.currentCategorie;
        badge.classList.remove('hidden');
    }

    #renderCategorieOptions() {
        const select = document.getElementById('resultats-categorie');
        const categories = this.#getCategories();
        const previous = this.currentCategorie;

        if (categories.length === 0) {
            select.innerHTML = '';
            this.currentCategorie = null;
            this.#renderCategBadge();
            return;
        }

        select.innerHTML = categories.map((c) => `<option value="${c}">${c.toUpperCase()}</option>`).join('');
        this.currentCategorie = categories.includes(previous) ? previous : categories[0];
        select.value = this.currentCategorie;
        this.#renderCategBadge();
    }

    #initCategorieSelect() {
        document.getElementById('resultats-categorie').addEventListener('change', (e) => {
            this.currentCategorie = e.target.value;
            this.#renderCategBadge();
            this.#closeResultatModal();
            this.#renderSaisie();
            this.#renderClassement();
            this.#renderFinaleSaisie();
            this.#renderFinaleClassement();
        });
    }

    #initMancheToggle() {
        document.querySelectorAll('[data-resultats-manche]').forEach((btn) => {
            btn.addEventListener('click', () => {
                this.currentManche = btn.dataset.resultatsManche;
                document.querySelectorAll('[data-resultats-manche]').forEach((b) => b.classList.toggle('active', b === btn));
                this.#closeResultatModal();
                this.#applyRoundAndViewVisibility();
            });
        });
    }

    #initViewToggle() {
        document.querySelectorAll('[data-resultats-view]').forEach((btn) => {
            btn.addEventListener('click', () => {
                this.currentView = btn.dataset.resultatsView;
                document.querySelectorAll('[data-resultats-view]').forEach((b) => b.classList.toggle('active', b === btn));
                this.#applyRoundAndViewVisibility();
            });
        });
    }

    /* Combine les deux bascules indépendantes (manche qualif/finale, vue saisie/classement) pour
     * afficher le seul des 4 blocs qui correspond à l'état courant. Les deux vues "saisie" gèrent
     * elles-mêmes leur propre visibilité (et celle de leurs indices sœurs - hint "pas de voies"
     * configurées, "pas de finaliste"...) via #renderSaisie()/#renderFinaleSaisie(), car elles sont
     * aussi cachées quand les voies/finalistes ne sont pas encore configurés, indépendamment de la
     * vue active ; les vues "classement" n'ont pas ce cas particulier. */
    #applyRoundAndViewVisibility() {
        const isFinale = this.currentManche === 'finale';
        document.getElementById('resultats-qualif-content').classList.toggle('hidden', isFinale);
        document.getElementById('resultats-finale-content').classList.toggle('hidden', !isFinale);

        document.getElementById('resultats-classement-view').classList.toggle('hidden', isFinale || this.currentView !== 'classement');
        document.getElementById('finale-classement-view').classList.toggle('hidden', !isFinale || this.currentView !== 'classement');

        this.#renderSaisie();
        this.#renderFinaleSaisie();
    }

    #perfLabel(level, nbZones) {
        if (level === 0) {
            return '0';
        }
        return level === nbZones ? 'TOP' : 'Z' + level;
    }

    #perfOptions(nbZones, selected) {
        let opts = '';
        for (let level = 0; level <= nbZones; level++) {
            opts += `<option value="${level}"${level === selected ? ' selected' : ''}>${this.#perfLabel(level, nbZones)}</option>`;
        }
        return opts;
    }

    #essaisOptions(nbEssaisMax, selected) {
        let opts = '';
        for (let n = 0; n <= nbEssaisMax; n++) {
            opts += `<option value="${n}"${n === selected ? ' selected' : ''}>${n}</option>`;
        }
        return opts;
    }

    /* Vrai quand la vue "Saisie qualifications" est la vue actuellement affichée (manche + bascule
     * saisie/classement) : utilisé pour que #renderSaisie() n'affiche sa table ou son hint "pas de
     * voies" que si c'est bien ce qui est à l'écran, même quand il est appelé en dehors d'un clic
     * sur la bascule (changement de catégorie, synchro distante...). */
    #isQualifSaisieViewActive() {
        return this.currentManche === 'qualif' && this.currentView === 'saisie';
    }

    #renderSaisie() {
        const competition = this.competition;
        const cat = this.currentCategorie;
        const isActive = this.#isQualifSaisieViewActive();
        const wrap = document.getElementById('resultats-saisie-view');
        const noVoiesHint = document.getElementById('resultats-no-voies-hint');
        const dblclickHint = document.getElementById('resultats-dblclick-hint');
        const table = document.getElementById('resultats-saisie-table');

        if (!cat) {
            wrap.classList.add('hidden');
            noVoiesHint.classList.add('hidden');
            dblclickHint.classList.add('hidden');
            table.querySelector('thead').innerHTML = '';
            table.querySelector('tbody').innerHTML = '';
            return;
        }

        const voies = competition.voiesByCategory[cat] || [];
        if (voies.length === 0) {
            wrap.classList.add('hidden');
            noVoiesHint.classList.toggle('hidden', !isActive);
            dblclickHint.classList.add('hidden');
            return;
        }
        noVoiesHint.classList.add('hidden');
        dblclickHint.classList.toggle('hidden', !isActive);
        wrap.classList.toggle('hidden', !isActive);

        const nbEssaisMax = competition.nbEssaisMax;
        /* Triée par dossard (plus simple à suivre pendant la saisie) plutôt que par nom/prénom comme
         * #getParticipantsForCategory() : l'ordre n'a pas d'incidence sur les totaux calculés par
         * calculResultatsCategorie(), qui ne dépendent que de l'ensemble des participants. */
        const participants = this.#getParticipantsForCategory(cat)
            .slice()
            .sort((a, b) => (Number(a.dossard) || 0) - (Number(b.dossard) || 0));
        const resultatsQualif = competition.results.qualif;
        const { totauxParParticipant } = calculResultatsCategorie(participants, voies, resultatsQualif);

        table.querySelector('thead').innerHTML = `
            <tr>
                <th rowspan="2" class="col-dossard">Dossard</th>
                <th rowspan="2" class="col-nom">Nom</th>
                <th rowspan="2" class="col-prenom">Prénom</th>
                <th rowspan="2" class="col-genre">Genre</th>
                <th rowspan="2" class="col-total">Total</th>
                ${voies.map((voie, idx) => `<th colspan="3" class="voie-group voie-group-${idx % 2}">Voie ${idx + 1} <span class="hint">(${voie.valeur} pts)</span></th>`).join('')}
            </tr>
            <tr>${voies.map((voie, idx) => `
                <th class="voie-group voie-group-${idx % 2} col-perf">Perf.</th>
                <th class="voie-group voie-group-${idx % 2} col-essais">Essais</th>
                <th class="voie-group voie-group-${idx % 2} col-points">Points</th>
            `).join('')}</tr>
        `;

        table.querySelector('tbody').innerHTML = participants.length === 0
            ? `<tr><td colspan="${5 + voies.length * 3}" class="hint">Aucun participant dans cette catégorie.</td></tr>`
            : participants.map((p) => {
                const resultatsParticipant = resultatsQualif[p.id] || {};
                const { total, pointsParVoie } = totauxParParticipant.get(p.id);
                const voieCells = voies.map((voie, idx) => {
                    const r = resultatsParticipant[voie.id] || {};
                    const groupClass = `voie-group-${idx % 2}`;
                    return `
                        <td class="${groupClass} col-perf"><select class="resultat-perf" data-participant="${p.id}" data-voie="${voie.id}">${this.#perfOptions(voie.nbZones, r.performance || 0)}</select></td>
                        <td class="${groupClass} col-essais"><select class="resultat-essais" data-participant="${p.id}" data-voie="${voie.id}">${this.#essaisOptions(nbEssaisMax, r.essais || 0)}</select></td>
                        <td class="resultat-points ${groupClass} col-points">${pointsParVoie[idx].toFixed(2)}</td>
                    `;
                }).join('');

                const genreClass = p.subCategorie === 'F' ? 'genre-f' : 'genre-m';
                const selectedClass = p.id === this._selectedSaisieParticipant ? ' row-selected' : '';
                return `
                    <tr class="${genreClass}${selectedClass}" data-participant="${p.id}">
                        <td class="col-dossard">${p.dossard || ''}</td>
                        <td class="col-nom">${this.#escapeHtml(p.nom)}</td>
                        <td class="col-prenom">${this.#escapeHtml(p.prenom)}</td>
                        <td class="col-genre">${genreLabel(p.subCategorie)}</td>
                        <td class="resultat-total col-total">${total.toFixed(2)}</td>
                        ${voieCells}
                    </tr>
                `;
            }).join('');
    }

    /* Partagé par le clic et la navigation clavier (Tab) : la ligne mise en surbrillance doit
     * suivre le focus, pas seulement la souris. */
    #selectRow(table, tr, selectedProp) {
        this[selectedProp] = tr.dataset.participant;
        table.querySelectorAll('tbody tr.row-selected').forEach((row) => row.classList.remove('row-selected'));
        tr.classList.add('row-selected');
    }

    #initSaisieEvents() {
        const table = document.getElementById('resultats-saisie-table');
        table.addEventListener('change', (e) => {
            const select = e.target.closest('select[data-participant]');
            if (select) {
                this.#applyResultatChange(select);
            }
        });
        table.addEventListener('dblclick', (e) => {
            const tr = e.target.closest('tr[data-participant]');
            if (tr) {
                this.#openResultatModal(tr.dataset.participant);
            }
        });
        table.addEventListener('click', (e) => {
            const tr = e.target.closest('tr[data-participant]');
            if (tr) {
                this.#selectRow(table, tr, '_selectedSaisieParticipant');
            }
        });
        table.addEventListener('focusin', (e) => {
            const tr = e.target.closest('tr[data-participant]');
            if (tr) {
                this.#selectRow(table, tr, '_selectedSaisieParticipant');
            }
        });
    }

    /* Appliquée à la fois par la saisie directe dans le tableau et par la modale de saisie par
     * participant (double-clic sur une ligne) : les deux partagent exactement la même logique de
     * mise à jour / persistance / rendu, pour ne jamais diverger. */
    #applyResultatChange(select) {
        const competition = this.competition;
        const participantId = select.dataset.participant;
        const voieId = select.dataset.voie;
        const selector = select.classList.contains('resultat-perf') ? 'resultat-perf' : 'resultat-essais';
        const inModal = Boolean(select.closest('#modal-resultat-table'));

        competition.results.qualif[participantId] = competition.results.qualif[participantId] || {};
        const entry = Object.assign({ performance: 0, essais: 0 }, competition.results.qualif[participantId][voieId]);
        if (selector === 'resultat-perf') {
            entry.performance = Number(select.value);
        } else {
            entry.essais = Number(select.value);
        }
        competition.results.qualif[participantId][voieId] = entry;

        this.persist();
        this.#renderSaisie();
        this.#renderClassement();
        if (this.#isModalOpenFor(participantId)) {
            this.#renderResultatModal(participantId);
        }

        /* Le re-rendu remplace tout le tbody concerné (pour afficher les points à jour), ce qui
         * détruit le <select> actif et fait perdre le focus clavier. On le replace sur son
         * équivalent dans la table re-rendue (tableau principal ou modale, selon l'origine), pour
         * que l'utilisateur puisse continuer à la souris comme au clavier sans repartir du début. */
        this.#restoreFocusedSelect({
            ownerSelector: inModal ? '#modal-resultat-table' : '#resultats-saisie-table',
            selectorClass: selector,
            participantId,
            voieId,
        });

        if (ResultsSync.isConfigured()) {
            const pendingKey = participantId + '\u0000' + voieId;
            this._pendingEdits.set(pendingKey, { participantId, voieId });
            ResultsSync.pushResult(this.competitionId, participantId, voieId, entry)
                .catch((err) => {
                    console.error('Échec de l\'envoi du résultat vers Firebase :', err);
                    document.getElementById('resultats-sync-indicator').textContent =
                        '⚠️ Erreur de synchronisation' + (err && err.message ? ' : ' + err.message : '');
                })
                .finally(() => {
                    this._pendingEdits.delete(pendingKey);
                });
        }
    }

    /* Capture le <select> perf/essais actuellement focus (saisie directe ou modale), pour pouvoir
     * le refocaliser après un re-rendu déclenché ailleurs (ex. réception d'un snapshot Firebase
     * pendant que l'utilisateur saisit encore), qui sinon détruit le <select> actif et renvoie le
     * focus clavier au tout début de la page. */
    #captureFocusedSelect() {
        const active = document.activeElement;
        if (!active || active.tagName !== 'SELECT' || !active.dataset.participant) {
            return null;
        }
        return {
            ownerSelector: active.closest('#modal-resultat-table') ? '#modal-resultat-table' : '#resultats-saisie-table',
            selectorClass: active.classList.contains('resultat-perf') ? 'resultat-perf' : 'resultat-essais',
            participantId: active.dataset.participant,
            voieId: active.dataset.voie,
        };
    }

    #restoreFocusedSelect(info) {
        if (!info) {
            return;
        }
        const select = document.querySelector(
            `${info.ownerSelector} select.${info.selectorClass}[data-participant="${info.participantId}"][data-voie="${info.voieId}"]`
        );
        if (select) {
            select.focus();
        }
    }

    #isModalOpenFor(participantId) {
        const modal = document.getElementById('modal-resultat-participant');
        return !modal.classList.contains('hidden') && modal.dataset.participant === participantId;
    }

    #openResultatModal(participantId) {
        const modal = document.getElementById('modal-resultat-participant');
        modal.dataset.participant = participantId;
        this.#renderResultatModal(participantId);
        modal.classList.remove('hidden');

        const firstSelect = document.querySelector('#modal-resultat-table select');
        if (firstSelect) {
            firstSelect.focus();
        }
    }

    #closeResultatModal() {
        const modal = document.getElementById('modal-resultat-participant');
        modal.classList.add('hidden');
        delete modal.dataset.participant;
    }

    #renderResultatModal(participantId) {
        const competition = this.competition;
        const cat = this.currentCategorie;
        const voies = competition.voiesByCategory[cat] || [];
        const participant = this.#getParticipantsForCategory(cat).find((p) => p.id === participantId);
        if (!participant) {
            this.#closeResultatModal();
            return;
        }

        const nbEssaisMax = competition.nbEssaisMax;
        const participants = this.#getParticipantsForCategory(cat);
        const resultatsQualif = competition.results.qualif;
        const { totauxParParticipant } = calculResultatsCategorie(participants, voies, resultatsQualif);
        const { total, pointsParVoie } = totauxParParticipant.get(participantId);
        const resultatsParticipant = resultatsQualif[participantId] || {};

        document.getElementById('modal-resultat-title').textContent = `${participant.nom} ${participant.prenom}`;
        document.getElementById('modal-resultat-subtitle').textContent =
            `Dossard ${participant.dossard || '—'} · ${genreLabel(participant.subCategorie)}` +
            (participant.club ? ` · ${participant.club}` : '');

        document.getElementById('modal-resultat-tbody').innerHTML = voies.map((voie, idx) => {
            const r = resultatsParticipant[voie.id] || {};
            return `
                <tr>
                    <td>Voie ${idx + 1} <span class="hint">(${voie.valeur} pts)</span></td>
                    <td><select class="resultat-perf" data-participant="${participant.id}" data-voie="${voie.id}">${this.#perfOptions(voie.nbZones, r.performance || 0)}</select></td>
                    <td><select class="resultat-essais" data-participant="${participant.id}" data-voie="${voie.id}">${this.#essaisOptions(nbEssaisMax, r.essais || 0)}</select></td>
                    <td class="resultat-points">${pointsParVoie[idx].toFixed(2)}</td>
                </tr>
            `;
        }).join('');

        document.getElementById('modal-resultat-total').textContent = total.toFixed(2);
    }

    #initResultatModal() {
        const modal = document.getElementById('modal-resultat-participant');
        const table = document.getElementById('modal-resultat-table');

        table.addEventListener('change', (e) => {
            const select = e.target.closest('select[data-participant]');
            if (select) {
                this.#applyResultatChange(select);
            }
        });

        document.getElementById('btn-close-resultat-modal').addEventListener('click', () => this.#closeResultatModal());
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                this.#closeResultatModal();
            }
        });
    }

    /* Classement de qualif par sous-catégorie (genre), réutilisé par #renderClassement() (qualif),
     * et par les finalistes/ordre de passage de la finale qui partent tous les deux du rang qualif. */
    #getQualifClassementParGenre(cat) {
        const competition = this.competition;
        const voies = cat ? (competition.voiesByCategory[cat] || []) : [];
        const participants = cat ? this.#getParticipantsForCategory(cat) : [];
        const totauxParParticipant = voies.length
            ? calculResultatsCategorie(participants, voies, competition.results.qualif).totauxParParticipant
            : new Map();

        const result = {};
        ['F', 'M'].forEach((sub) => {
            const subParticipants = participants.filter((p) => p.subCategorie === sub);
            result[sub] = classerParPoints(subParticipants, totauxParParticipant);
        });
        return result;
    }

    /* Finalistes par genre : les qualifiés de qualif (rang <= nombre de qualifiés configuré),
     * ex-aequo au-delà du seuil inclus (même rang = toujours qualifié). Ordre ascendant par rang
     * qualif (meilleur en premier), comme retourné par classerParPoints.
     * Avec l'option "Prendre en compte les hors classement en finale", un HC n'est ajouté que s'il
     * aurait lui-même été parmi les qualifiés (rangComplet <= nombre de qualifiés), c'est-à-dire sa
     * place dans l'ordre des points en comptant tout le monde normalement, HC inclus. */
    #getFinalistesParGenre(cat) {
        const nbQualifies = Number(this.competition.nbQualifies) || 0;
        const inclureHc = Boolean(this.competition.inclureHorsClassementFinale);
        const classementParGenre = cat ? this.#getQualifClassementParGenre(cat) : { F: [], M: [] };
        const result = {};
        ['F', 'M'].forEach((sub) => {
            result[sub] = classementParGenre[sub].filter((entry) => entry.participant.horsClassement
                ? inclureHc && nbQualifies > 0 && entry.rangComplet <= nbQualifies
                : nbQualifies > 0 && entry.rang <= nbQualifies);
        });
        return result;
    }

    #renderClassement() {
        const competition = this.competition;
        const cat = this.currentCategorie;
        const nbQualifies = Number(competition.nbQualifies) || 0;
        const voies = cat ? (competition.voiesByCategory[cat] || []) : [];
        const resultatsQualif = competition.results.qualif;
        const classementParGenre = cat ? this.#getQualifClassementParGenre(cat) : { F: [], M: [] };
        const nbCols = 5 + voies.length;

        ['F', 'M'].forEach((sub) => {
            const thead = document.getElementById('classement-' + sub.toLowerCase() + '-thead');
            const tbody = document.getElementById('classement-' + sub.toLowerCase() + '-tbody');
            if (!tbody || !thead) {
                return;
            }
            thead.innerHTML = `
                <tr>
                    <th>#</th><th>Nom</th><th>Prénom</th><th>Doss.</th><th>Club</th>
                    ${voies.map((voie, idx) => `<th>V${idx + 1}</th>`).join('')}
                    <th>Points</th>
                </tr>
            `;
            const classement = classementParGenre[sub];
            tbody.innerHTML = classement.length === 0
                ? `<tr><td colspan="${nbCols}" class="hint">Aucun participant.</td></tr>`
                : classement.map((entry) => {
                    const resultatsParticipant = resultatsQualif[entry.participant.id] || {};
                    const voieCells = voies.map((voie) => {
                        const r = resultatsParticipant[voie.id] || {};
                        return `<td>${formatPerfClassement(r.performance || 0, r.essais || 0, voie.nbZones)}</td>`;
                    }).join('');
                    return `
                        <tr class="${nbQualifies > 0 && entry.rang <= nbQualifies ? 'row-qualifie' : ''}">
                            <td>${entry.rang}</td>
                            <td>${this.#escapeHtml(entry.participant.nom)}</td>
                            <td>${this.#escapeHtml(entry.participant.prenom)}</td>
                            <td>${entry.participant.dossard || ''}</td>
                            <td class="col-club-classement">${this.#escapeHtml(entry.participant.club || '')}</td>
                            ${voieCells}
                            <td>${entry.total.toFixed(2)}</td>
                        </tr>
                    `;
                }).join('');
        });
    }

    #isFinaleSaisieViewActive() {
        return this.currentManche === 'finale' && this.currentView === 'saisie';
    }

    /* Saisie de finale : un point et un temps saisis directement (pas de voies/zones comme en
     * qualif), uniquement pour les finalistes (qualifiés de qualif, rang <= nombre de qualifiés
     * configuré). Dans l'ordre de passage (calculOrdrePassageFinale(), voir aussi "Imprimer l'ordre
     * de passage"), pour suivre l'ordre réel des athlètes à la table de marque pendant la finale. */
    #renderFinaleSaisie() {
        const cat = this.currentCategorie;
        const isActive = this.#isFinaleSaisieViewActive();
        const wrap = document.getElementById('finale-saisie-view');
        const noFinalistesHint = document.getElementById('finale-no-finalistes-hint');
        const table = document.getElementById('finale-saisie-table');

        if (!cat) {
            wrap.classList.add('hidden');
            noFinalistesHint.classList.add('hidden');
            table.querySelector('thead').innerHTML = '';
            table.querySelector('tbody').innerHTML = '';
            return;
        }

        const finalistesParGenre = this.#getFinalistesParGenre(cat);
        const finalistes = calculOrdrePassageFinale(finalistesParGenre.M, finalistesParGenre.F);

        if (finalistes.length === 0) {
            wrap.classList.add('hidden');
            noFinalistesHint.classList.toggle('hidden', !isActive);
            return;
        }
        noFinalistesHint.classList.add('hidden');
        wrap.classList.toggle('hidden', !isActive);

        const resultatsFinale = this.competition.results.finale;

        table.querySelector('thead').innerHTML = `
            <tr>
                <th>Dossard</th><th>Nom</th><th>Prénom</th><th>Genre</th><th>Rang qualif</th><th>Points</th><th>Temps</th>
            </tr>
        `;

        table.querySelector('tbody').innerHTML = finalistes.map((entry) => {
            const p = entry.participant;
            const r = resultatsFinale[p.id] || {};
            const genreClass = p.subCategorie === 'F' ? 'genre-f' : 'genre-m';
            const selectedClass = p.id === this._selectedFinaleSaisieParticipant ? ' row-selected' : '';
            return `
                <tr class="${genreClass}${selectedClass}" data-participant="${p.id}">
                    <td>${p.dossard || ''}</td>
                    <td>${this.#escapeHtml(p.nom)}</td>
                    <td>${this.#escapeHtml(p.prenom)}</td>
                    <td>${genreLabel(p.subCategorie)}</td>
                    <td>${entry.rang}</td>
                    <td><input type="number" class="finale-points" data-participant="${p.id}" value="${r.points != null ? r.points : ''}"></td>
                    <td><input type="text" class="finale-temps" data-participant="${p.id}" placeholder="mm:ss" value="${this.#escapeHtml(r.temps || '')}"></td>
                </tr>
            `;
        }).join('');
    }

    #initFinaleSaisieEvents() {
        const table = document.getElementById('finale-saisie-table');
        table.addEventListener('click', (e) => {
            const tr = e.target.closest('tr[data-participant]');
            if (tr) {
                this.#selectRow(table, tr, '_selectedFinaleSaisieParticipant');
            }
        });
        table.addEventListener('focusin', (e) => {
            const tr = e.target.closest('tr[data-participant]');
            if (tr) {
                this.#selectRow(table, tr, '_selectedFinaleSaisieParticipant');
            }
        });
        table.addEventListener('change', (e) => {
            const input = e.target.closest('input[data-participant]');
            if (!input) {
                return;
            }
            const competition = this.competition;
            const participantId = input.dataset.participant;
            competition.results.finale[participantId] = competition.results.finale[participantId] || {};

            if (input.classList.contains('finale-points')) {
                competition.results.finale[participantId].points = Number(input.value) || 0;
            } else {
                competition.results.finale[participantId].temps = input.value.trim();
            }

            this.persist();
            this.#renderFinaleClassement();

            if (ResultsSync.isConfigured()) {
                this._pendingFinaleEdits.add(participantId);
                ResultsSync.pushFinaleResult(this.competitionId, participantId, competition.results.finale[participantId])
                    .catch((err) => {
                        console.error('Échec de l\'envoi du résultat de finale vers Firebase :', err);
                        document.getElementById('resultats-sync-indicator').textContent =
                            '⚠️ Erreur de synchronisation' + (err && err.message ? ' : ' + err.message : '');
                    })
                    .finally(() => {
                        this._pendingFinaleEdits.delete(participantId);
                    });
            }
        });
    }

    /* Classement de finale par genre : points de finale, puis ex-aequo -> rang qualif, puis
     * ex-aequo -> temps de finale (voir classerFinale() dans js/scoring.js). */
    #renderFinaleClassement() {
        const cat = this.currentCategorie;
        const finalistesParGenre = cat ? this.#getFinalistesParGenre(cat) : { F: [], M: [] };
        const resultatsFinale = this.competition.results.finale;

        ['F', 'M'].forEach((sub) => {
            const tbody = document.getElementById('finale-classement-' + sub.toLowerCase() + '-tbody');
            if (!tbody) {
                return;
            }
            const classement = classerFinale(finalistesParGenre[sub], resultatsFinale);
            tbody.innerHTML = classement.length === 0
                ? '<tr><td colspan="8" class="hint">Aucun finaliste.</td></tr>'
                : classement.map((entry) => `
                    <tr class="${entry.rang <= 3 ? 'row-podium' : ''}">
                        <td>${entry.rang}</td>
                        <td>${this.#escapeHtml(entry.participant.nom)}</td>
                        <td>${this.#escapeHtml(entry.participant.prenom)}</td>
                        <td>${entry.participant.dossard || ''}</td>
                        <td class="col-club-classement">${this.#escapeHtml(entry.participant.club || '')}</td>
                        <td>${entry.points}</td>
                        <td>${entry.qualifRang}</td>
                        <td>${this.#escapeHtml(entry.temps || '')}</td>
                    </tr>
                `).join('');
        });
    }

    /* Un résultat qu'on vient de modifier localement et dont l'envoi n'est pas encore confirmé ne
     * doit pas être écrasé par un snapshot distant reçu entre-temps : tant qu'il peut encore
     * refléter l'état d'avant notre propre écriture (aller-retour réseau en cours), on garde la
     * valeur locale, qui sera de toute façon confirmée par un prochain snapshot une fois l'envoi
     * terminé (voir _pendingEdits dans #applyResultatChange). */
    _mergeRemoteQualif(remote) {
        const merged = remote || {};
        this._pendingDeletes.forEach((participantId) => {
            delete merged[participantId];
        });
        this._pendingEdits.forEach(({ participantId, voieId }) => {
            if (this._pendingDeletes.has(participantId)) {
                return;
            }
            const localEntry = (this.competition.results.qualif[participantId] || {})[voieId];
            if (localEntry) {
                merged[participantId] = merged[participantId] || {};
                merged[participantId][voieId] = localEntry;
            }
        });
        return merged;
    }

    /* Équivalent de _mergeRemoteQualif() pour la finale : pas d'imbrication par voie, une seule
     * entrée {points, temps} par participant. */
    _mergeRemoteFinale(remote) {
        const merged = remote || {};
        this._pendingDeletes.forEach((participantId) => {
            delete merged[participantId];
        });
        this._pendingFinaleEdits.forEach((participantId) => {
            if (this._pendingDeletes.has(participantId)) {
                return;
            }
            const localEntry = this.competition.results.finale[participantId];
            if (localEntry) {
                merged[participantId] = localEntry;
            }
        });
        return merged;
    }

    /* Équivalent de #captureFocusedSelect()/#restoreFocusedSelect() pour les champs <input> de
     * saisie de la finale (points/temps), afin qu'un snapshot distant reçu pendant la frappe ne
     * fasse pas perdre le focus clavier. */
    #captureFocusedFinaleInput() {
        const active = document.activeElement;
        if (!active || active.tagName !== 'INPUT' || !active.dataset.participant) {
            return null;
        }
        return {
            selectorClass: active.classList.contains('finale-points') ? 'finale-points' : 'finale-temps',
            participantId: active.dataset.participant,
        };
    }

    #restoreFocusedFinaleInput(info) {
        if (!info) {
            return;
        }
        const input = document.querySelector(
            `#finale-saisie-table input.${info.selectorClass}[data-participant="${info.participantId}"]`
        );
        if (input) {
            input.focus();
        }
    }

    #subscribeSync() {
        if (this.unsub) {
            this.unsub();
            this.unsub = null;
        }
        if (this.unsubFinale) {
            this.unsubFinale();
            this.unsubFinale = null;
        }
        if (!ResultsSync.isConfigured()) {
            return;
        }
        const indicator = document.getElementById('resultats-sync-indicator');
        indicator.textContent = '🔄 Connexion…';
        ResultsSync.subscribe(this.competitionId, 'qualif', (remote) => {
            const focusInfo = this.#captureFocusedSelect();
            this.competition.results.qualif = this._mergeRemoteQualif(remote);
            this.persist();
            this.#renderSaisie();
            this.#renderClassement();
            this.#refreshOpenModal();
            this.#restoreFocusedSelect(focusInfo);
            indicator.textContent = '✅ Synchronisé';
        }, () => {
            indicator.textContent = '⚠️ Erreur de connexion';
        }).then((unsub) => {
            this.unsub = unsub;
        });

        ResultsSync.subscribe(this.competitionId, 'finale', (remote) => {
            const focusInfo = this.#captureFocusedFinaleInput();
            this.competition.results.finale = this._mergeRemoteFinale(remote);
            this.persist();
            this.#renderFinaleSaisie();
            this.#renderFinaleClassement();
            this.#restoreFocusedFinaleInput(focusInfo);
            indicator.textContent = '✅ Synchronisé';
        }, () => {
            indicator.textContent = '⚠️ Erreur de connexion';
        }).then((unsub) => {
            this.unsubFinale = unsub;
        });
    }

    #escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str == null ? '' : str;
        return div.innerHTML;
    }
}
