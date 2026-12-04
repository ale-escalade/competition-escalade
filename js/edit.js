(function () {
    const params = new URLSearchParams(window.location.search);
    const competitionId = params.get('id');

    if (!competitionId) {
        window.location.href = 'index.html';
        return;
    }

    let competition = CompetitionStore.load(competitionId);
    if (!competition) {
        window.location.href = 'index.html';
        return;
    }

    function persist() {
        CompetitionStore.save(competitionId, competition);
        refreshHeader();
        refreshPreview();
    }

    function refreshHeader() {
        document.getElementById('topbar-competition-name').textContent = competition.event.name;
        document.getElementById('competition-title').textContent = competition.event.name;
    }
    refreshHeader();

    /* Aperçu live des gabarits d'impression : isolé dans une iframe (preview.html) pour ne pas
     * mélanger le design moderne de l'App et le design d'impression d'origine. Rechargée à chaque
     * sauvegarde pour refléter les derniers réglages (logos, couleurs, zones, évènement). */
    function refreshPreview() {
        const frame = document.getElementById('config-preview-frame');
        if (frame) {
            frame.src = 'preview.html?id=' + encodeURIComponent(competitionId) + '&t=' + Date.now();
        }
    }
    refreshPreview();

    /* Tabs */
    document.querySelectorAll('.tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
            document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
            btn.classList.add('active');
            document.getElementById(btn.dataset.tab).classList.add('active');
            /* L'onglet Résultats a besoin d'un maximum de largeur pour afficher les voies sans
             * scroll : il passe l'app en pleine largeur, les autres onglets restent centrés. */
            document.querySelector('.app-main').classList.toggle('app-main-wide', btn.dataset.tab === 'tab-resultats');
        });
    });

    const configPanel = new ConfigPanel(competition, persist);
    const linksPanel = new LinksPanel(competition, persist);
    const voiesPanel = new VoiesPanel(competition, persist);
    const resultsPanel = new ResultsPanel(competitionId, competition, persist);
    voiesPanel.onChange = () => resultsPanel.render();
    configPanel.onChange = () => resultsPanel.render();
    const participantsPanel = new ParticipantsPanel(
        competition,
        persist,
        () => {
            configPanel.renderCategColors();
            voiesPanel.render();
            resultsPanel.render();
        },
        (selectedCount) => updateSplitButtons(selectedCount)
    );

    /*
     * Boutons de génération "Fiches navettes" / "Dossards" / "Tickets" : bouton principal (tous les
     * participants) + menu déroulant "Sélection uniquement" qui n'apparaît que si des participants
     * sont sélectionnés dans l'onglet Participants. Accueil/Juge restent des boutons simples : ce
     * sont des listes de catégorie, pas des documents par participant.
     */
    function updateSplitButtons(selectedCount) {
        document.querySelectorAll('.split-btn').forEach((wrap) => {
            const toggle = wrap.querySelector('.split-btn-toggle');
            const menu = wrap.querySelector('.split-btn-menu');
            const hasSelection = selectedCount > 0;
            toggle.classList.toggle('hidden', !hasSelection);
            wrap.classList.toggle('split-btn--no-toggle', !hasSelection);
            if (!hasSelection) {
                menu.classList.add('hidden');
            }
        });
    }
    updateSplitButtons(0);

    document.querySelectorAll('.split-btn-toggle').forEach((toggle) => {
        toggle.addEventListener('click', (e) => {
            e.stopPropagation();
            const menu = toggle.closest('.split-btn').querySelector('.split-btn-menu');
            const wasHidden = menu.classList.contains('hidden');
            document.querySelectorAll('.split-btn-menu').forEach((m) => m.classList.add('hidden'));
            menu.classList.toggle('hidden', !wasHidden);
        });
    });

    document.addEventListener('click', (e) => {
        if (!e.target.closest('.split-btn')) {
            document.querySelectorAll('.split-btn-menu').forEach((m) => m.classList.add('hidden'));
        }
    });

    /* Génération : ouvre print.html dans un nouvel onglet */
    document.querySelectorAll('[data-doc]').forEach((btn) => {
        btn.addEventListener('click', () => {
            let url = 'print.html?id=' + encodeURIComponent(competitionId) + '&doc=' + btn.dataset.doc;
            if (btn.dataset.doc === 'dossard' && document.getElementById('cfg-dossard-portrait').checked) {
                url += '&portrait=1';
            }
            if (btn.dataset.selectionOnly === 'true') {
                const ids = participantsPanel.getSelectedIds();
                url += '&ids=' + encodeURIComponent(ids.join(','));
                document.querySelectorAll('.split-btn-menu').forEach((m) => m.classList.add('hidden'));
            }
            window.open(url, '_blank');
        });
    });
})();
