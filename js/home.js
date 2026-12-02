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

    render();
})();
