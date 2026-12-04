/*
 * Configuration des voies de résultat par catégorie (onglet Configuration) : nombre de voies et
 * valeur de chacune, nécessaires pour activer la saisie des résultats (onglet Résultats).
 */
/* Nombre de zones intermédiaires + top disponibles par voie (valeur = nombre total de niveaux de
 * performance, TOP inclus : voir js/scoring.js). */
const NB_ZONES_OPTIONS = [
    { value: 3, label: '2 zones + top' },
    { value: 4, label: '3 zones + top' },
    { value: 5, label: '4 zones + top' },
];
const NB_ZONES_DEFAULT = 3;

class VoiesPanel {
    constructor(competition, persist) {
        this.competition = competition;
        this.persist = persist;
        this.onChange = null;

        this.#initList();
        this.render();
    }

    render() {
        const competition = this.competition;
        const list = document.getElementById('voies-categ-list');
        const emptyHint = document.getElementById('voies-empty-hint');
        const categories = distinctCategories(competition.participants || []);

        emptyHint.classList.toggle('hidden', categories.length > 0);

        list.innerHTML = categories.map((cat) => {
            const voies = competition.voiesByCategory[cat] || [];
            const rows = voies.map((voie, index) => `
                <div class="voie-row" data-cat="${cat}" data-voie-id="${voie.id}">
                    <span class="voie-label">Voie ${index + 1}</span>
                    <input type="number" class="voie-valeur" min="0" step="50" value="${voie.valeur}" data-cat="${cat}" data-voie-id="${voie.id}">
                    <select class="voie-nb-zones" data-cat="${cat}" data-voie-id="${voie.id}">
                        ${NB_ZONES_OPTIONS.map((opt) => `<option value="${opt.value}"${opt.value === voie.nbZones ? ' selected' : ''}>${opt.label}</option>`).join('')}
                    </select>
                    <button type="button" class="btn btn-sm btn-danger" data-action="del-voie" data-cat="${cat}" data-voie-id="${voie.id}">Supprimer</button>
                </div>
            `).join('');

            return `
                <div class="voies-categ-block">
                    <div class="voies-categ-header">
                        <span class="categ-badge" data-badge="${cat}">${cat.toUpperCase()}</span>
                        <button type="button" class="btn btn-sm" data-action="add-voie" data-cat="${cat}">+ Ajouter une voie</button>
                    </div>
                    <div class="voies-list">${rows || '<p class="hint">Aucune voie configurée.</p>'}</div>
                </div>
            `;
        }).join('');
    }

    #initList() {
        const competition = this.competition;
        const persist = this.persist;
        const list = document.getElementById('voies-categ-list');

        list.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-action]');
            if (!btn) {
                return;
            }
            const cat = btn.dataset.cat;
            competition.voiesByCategory[cat] = competition.voiesByCategory[cat] || [];

            if (btn.dataset.action === 'add-voie') {
                const voies = competition.voiesByCategory[cat];
                const nbZones = voies.length ? voies[voies.length - 1].nbZones : NB_ZONES_DEFAULT;
                voies.push({ id: uuid(), valeur: 1200, nbZones });
                persist();
                this.render();
                if (this.onChange) {
                    this.onChange();
                }
            } else if (btn.dataset.action === 'del-voie') {
                competition.voiesByCategory[cat] = competition.voiesByCategory[cat].filter((v) => v.id !== btn.dataset.voieId);
                persist();
                this.render();
                if (this.onChange) {
                    this.onChange();
                }
            }
        });

        list.addEventListener('change', (e) => {
            const valeurInput = e.target.closest('.voie-valeur');
            const nbZonesSelect = e.target.closest('.voie-nb-zones');
            const input = valeurInput || nbZonesSelect;
            if (!input) {
                return;
            }
            const voies = competition.voiesByCategory[input.dataset.cat] || [];
            const voie = voies.find((v) => v.id === input.dataset.voieId);
            if (!voie) {
                return;
            }
            if (valeurInput) {
                voie.valeur = Number(valeurInput.value) || 0;
            } else {
                voie.nbZones = Number(nbZonesSelect.value) || NB_ZONES_DEFAULT;
            }
            persist();
            if (this.onChange) {
                this.onChange();
            }
        });
    }
}
