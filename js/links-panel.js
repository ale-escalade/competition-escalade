/*
 * Onglet "Liens" : raccourcis nommés (Google Sheets de saisie des résultats, classements...)
 * stockés sur la compétition (competition.links = [{ id, label, url }]).
 */
class LinksPanel {
    constructor(competition, persist) {
        this.competition = competition;
        this.persist = persist;
        this.editingId = null;

        this.modal = document.getElementById('modal-link');
        this.inputLabel = document.getElementById('link-label');
        this.inputUrl = document.getElementById('link-url');
        this.error = document.getElementById('modal-link-error');

        this.#initList();
        this.#initModal();
        this.render();
    }

    render() {
        const links = this.competition.links || [];
        const list = document.getElementById('links-list');
        const emptyHint = document.getElementById('links-empty-hint');

        emptyHint.classList.toggle('hidden', links.length > 0);
        list.innerHTML = links.map((link) => `
            <div class="link-item" data-id="${link.id}">
                <a class="link-label" href="${this.#escapeHtml(link.url)}" target="_blank" rel="noopener">${this.#escapeHtml(link.label)}</a>
                <span class="link-url">${this.#escapeHtml(link.url)}</span>
                <div class="actions">
                    <button class="btn btn-sm" data-action="edit" data-id="${link.id}">Éditer</button>
                    <button class="btn btn-sm btn-danger" data-action="delete" data-id="${link.id}">Supprimer</button>
                </div>
            </div>
        `).join('');
    }

    #initList() {
        document.getElementById('links-list').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-action]');
            if (!btn) {
                return;
            }
            const link = (this.competition.links || []).find((l) => l.id === btn.dataset.id);
            if (!link) {
                return;
            }
            if (btn.dataset.action === 'edit') {
                this.#openModal(link);
            } else if (btn.dataset.action === 'delete') {
                if (window.confirm('Supprimer le lien "' + link.label + '" ?')) {
                    this.competition.links = this.competition.links.filter((l) => l.id !== link.id);
                    this.persist();
                    this.render();
                }
            }
        });
    }

    #openModal(link) {
        this.editingId = link ? link.id : null;
        document.getElementById('modal-link-title').textContent = link ? 'Éditer le lien' : 'Ajouter un lien';
        this.inputLabel.value = link ? link.label : '';
        this.inputUrl.value = link ? link.url : '';
        this.error.textContent = '';
        this.modal.classList.remove('hidden');
        this.inputLabel.focus();
    }

    #closeModal() {
        this.modal.classList.add('hidden');
    }

    #normalizeUrl(rawUrl) {
        const trimmed = rawUrl.trim();
        if (!trimmed) {
            return '';
        }
        return /^https?:\/\//i.test(trimmed) ? trimmed : 'https://' + trimmed;
    }

    #initModal() {
        document.getElementById('btn-add-link').addEventListener('click', () => this.#openModal(null));
        document.getElementById('btn-cancel-link').addEventListener('click', () => this.#closeModal());
        this.modal.addEventListener('click', (e) => {
            if (e.target === this.modal) {
                this.#closeModal();
            }
        });

        document.getElementById('btn-save-link').addEventListener('click', () => {
            const label = this.inputLabel.value.trim();
            const url = this.#normalizeUrl(this.inputUrl.value);

            if (!label || !url) {
                this.error.textContent = 'Le nom et l\'URL sont obligatoires.';
                return;
            }

            this.competition.links = this.competition.links || [];
            if (this.editingId) {
                const link = this.competition.links.find((l) => l.id === this.editingId);
                link.label = label;
                link.url = url;
            } else {
                this.competition.links.push({ id: uuid(), label, url });
            }

            this.persist();
            this.render();
            this.#closeModal();
        });
    }

    #escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str == null ? '' : str;
        return div.innerHTML;
    }
}
