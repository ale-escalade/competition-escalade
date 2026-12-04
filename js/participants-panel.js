class ParticipantsPanel {
    constructor(competition, persist, onChange, onSelectionChange) {
        this.competition = competition;
        this.persist = persist;
        this.onChange = onChange || function () {};
        this.onSelectionChange = onSelectionChange || function () {};
        this.editingId = null;
        this.filters = { search: '', categories: new Set() };
        this.sort = { column: 'categorie', direction: 'asc' };
        this.selectedIds = new Set();

        this.#initImport();
        this.#initExport();
        this.#initAddButton();
        this.#initModal();
        this.#initTableActions();
        this.#initFilters();
        this.#initSortableHeaders();
        this.#initSelection();
        this.#initHorsClassementToggle();

        this.render();
    }

    /* Ids des participants actuellement sélectionnés, utilisé par l'onglet Génération pour ne créer
     * les fiches navettes / dossards / tickets que pour une sélection. */
    getSelectedIds() {
        return Array.from(this.selectedIds);
    }

    render() {
        this.#pruneSelection();
        this.#renderSummary();
        this.#renderTable();
        this.#updateSortIndicators();
    }

    #pruneSelection() {
        const validIds = new Set((this.competition.participants || []).map((p) => p.id));
        let changed = false;
        Array.from(this.selectedIds).forEach((id) => {
            if (!validIds.has(id)) {
                this.selectedIds.delete(id);
                changed = true;
            }
        });
        if (changed) {
            this.onSelectionChange(this.selectedIds.size);
        }
    }

    /* Résumé : total de participants + chips cliquables par catégorie/sous-catégorie, qui servent
     * aussi de filtre (remplace l'ancienne liste déroulante). Les compteurs affichés restent ceux de
     * la compétition entière, pas de la liste filtrée par la recherche. */
    #renderSummary() {
        const list = this.competition.participants || [];
        const total = document.getElementById('participants-total');
        const chipsContainer = document.getElementById('category-chips');

        if (list.length === 0) {
            total.textContent = 'Aucun participant pour le moment.';
            chipsContainer.innerHTML = '';
            return;
        }

        total.textContent = list.length + ' participant' + (list.length > 1 ? 's' : '');

        const grouped = groupByCategories(list);
        const validKeys = new Set();
        const chips = [];
        Object.entries(grouped).forEach(([cat, subCats]) => {
            Object.entries(subCats).forEach(([sub, arr]) => {
                const key = cat + '|' + sub;
                validKeys.add(key);
                chips.push({ key: key, label: cat.toUpperCase() + sub.toUpperCase(), count: arr.length });
            });
        });

        /* Oublie les filtres actifs qui ne correspondent plus à aucune catégorie existante. */
        Array.from(this.filters.categories).forEach((key) => {
            if (!validKeys.has(key)) {
                this.filters.categories.delete(key);
            }
        });

        chipsContainer.innerHTML = chips.map((c) => {
            const active = this.filters.categories.has(c.key);
            return '<button type="button" class="category-chip' + (active ? ' active' : '') + '" data-key="'
                + escapeHtml(c.key) + '">' + escapeHtml(c.label) + ' · ' + c.count + '</button>';
        }).join('');
    }

    #renderTable() {
        const all = this.competition.participants || [];
        const list = this.#getFilteredSortedList();

        const tbody = document.getElementById('participants-tbody');
        tbody.innerHTML = '';

        if (list.length === 0) {
            const message = all.length === 0
                ? 'Importez un fichier ou ajoutez un participant pour commencer.'
                : 'Aucun participant ne correspond à la recherche / au filtre.';
            tbody.innerHTML = '<tr><td colspan="13" class="hint">' + message + '</td></tr>';
            this.#updateSelectAllCheckbox([]);
            return;
        }

        list.forEach((p) => {
            const tr = document.createElement('tr');
            const originLabel = p.source === 'manual' ? 'Manuel' : 'Import';
            const originBadge = `<span class="origin-badge origin-${p.source === 'manual' ? 'manual' : 'import'}">${originLabel}</span>`
                + (p.manuallyEdited ? ' <span class="edited-badge" title="Modifié manuellement">✎</span>' : '');
            const checked = this.selectedIds.has(p.id) ? 'checked' : '';
            tr.innerHTML = `
                <td class="col-select"><input type="checkbox" class="row-select" data-id="${p.id}" ${checked}></td>
                <td>${p.dossard != null ? p.dossard : ''}</td>
                <td>${escapeHtml(p.nom)}</td>
                <td>${escapeHtml(p.prenom)}</td>
                <td>${escapeHtml(genreLabel(p.subCategorie))}</td>
                <td>${escapeHtml(p.categorie)}${escapeHtml(p.subCategorie)}</td>
                <td class="col-club">${escapeHtml(p.club)}</td>
                <td>${escapeHtml(p.licence)}</td>
                <td>${escapeHtml(p.neLe)}</td>
                <td>${escapeHtml(p.remarque)}</td>
                <td class="col-hc"><input type="checkbox" class="hc-toggle" data-id="${p.id}" title="Hors classement" ${p.horsClassement ? 'checked' : ''}></td>
                <td>${originBadge}</td>
                <td>
                    <button class="btn btn-sm btn-icon" data-action="edit" data-id="${p.id}" title="Éditer">✎</button>
                    <button class="btn btn-sm btn-icon" data-action="delete" data-id="${p.id}" title="Supprimer">🗑</button>
                </td>
            `;
            tbody.appendChild(tr);
        });

        this.#updateSelectAllCheckbox(list);
    }

    #initTableActions() {
        document.getElementById('participants-tbody').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-action]');
            if (!btn) {
                return;
            }
            const id = btn.dataset.id;

            if (btn.dataset.action === 'edit') {
                this.#openModal(id);
            } else if (btn.dataset.action === 'delete') {
                const p = (this.competition.participants || []).find((x) => x.id === id);
                if (window.confirm('Supprimer ' + (p ? p.prenom + ' ' + p.nom : 'ce participant') + ' ?')) {
                    removeParticipant(this.competition, id);
                    this.selectedIds.delete(id);
                    this.#afterChange();
                }
            }
        });
    }

    /* Case "Hors classement" par ligne : le participant reste dans la liste et sa saisie de résultats
     * normalement, mais apparaît avec "HC" au lieu d'un rang dans le classement (voir
     * classerParPoints() dans js/scoring.js), sans décaler le rang des autres compétiteurs. */
    #initHorsClassementToggle() {
        document.getElementById('participants-tbody').addEventListener('change', (e) => {
            if (!e.target.matches('.hc-toggle')) {
                return;
            }
            const p = (this.competition.participants || []).find((x) => x.id === e.target.dataset.id);
            if (!p) {
                return;
            }
            p.horsClassement = e.target.checked;
            this.persist();
            this.onChange();
        });
    }

    /* Sélection de participants (checkbox par ligne + case "tout sélectionner" dans l'en-tête, qui
     * ne porte que sur les lignes actuellement visibles/filtrées). Utilisée par l'onglet Génération
     * pour ne créer les fiches navettes / dossards / tickets que pour une sélection. */
    #initSelection() {
        document.getElementById('participants-tbody').addEventListener('change', (e) => {
            if (!e.target.matches('.row-select')) {
                return;
            }
            const id = e.target.dataset.id;
            if (e.target.checked) {
                this.selectedIds.add(id);
            } else {
                this.selectedIds.delete(id);
            }
            this.#updateSelectAllCheckbox(this.#getFilteredSortedList());
            this.onSelectionChange(this.selectedIds.size);
        });

        document.getElementById('participants-select-all').addEventListener('change', (e) => {
            const visible = this.#getFilteredSortedList();
            visible.forEach((p) => {
                if (e.target.checked) {
                    this.selectedIds.add(p.id);
                } else {
                    this.selectedIds.delete(p.id);
                }
            });
            this.#renderTable();
            this.onSelectionChange(this.selectedIds.size);
        });
    }

    #updateSelectAllCheckbox(visibleList) {
        const selectAll = document.getElementById('participants-select-all');
        if (visibleList.length === 0) {
            selectAll.checked = false;
            selectAll.indeterminate = false;
            return;
        }
        const selectedCount = visibleList.filter((p) => this.selectedIds.has(p.id)).length;
        selectAll.checked = selectedCount === visibleList.length;
        selectAll.indeterminate = selectedCount > 0 && selectedCount < visibleList.length;
    }

    #getFilteredSortedList() {
        const term = removeAccents((this.filters.search || '').trim().toLowerCase());
        const activeCategories = this.filters.categories;

        const filtered = (this.competition.participants || []).filter((p) => {
            if (activeCategories.size > 0 && !activeCategories.has(p.categorie + '|' + p.subCategorie)) {
                return false;
            }
            if (!term) {
                return true;
            }
            const haystack = removeAccents([p.nom, p.prenom, p.licence].join(' ').toLowerCase());
            return haystack.includes(term);
        });

        const { column, direction } = this.sort;
        const dir = direction === 'desc' ? -1 : 1;

        filtered.sort((a, b) => {
            let result;
            if (column === 'dossard') {
                result = (a.dossard != null ? a.dossard : -1) - (b.dossard != null ? b.dossard : -1);
            } else if (column === 'categorie') {
                result = (a.categorie + a.subCategorie).localeCompare(b.categorie + b.subCategorie);
            } else {
                result = (a[column] || '').toString().localeCompare((b[column] || '').toString());
            }

            if (result === 0) {
                result = a.nom.localeCompare(b.nom) || a.prenom.localeCompare(b.prenom);
            }

            return result * dir;
        });

        return filtered;
    }

    #initFilters() {
        const searchInput = document.getElementById('participants-search');
        searchInput.addEventListener('input', () => {
            this.filters.search = searchInput.value;
            this.#renderTable();
        });

        document.getElementById('category-chips').addEventListener('click', (e) => {
            const btn = e.target.closest('.category-chip');
            if (!btn) {
                return;
            }
            const key = btn.dataset.key;
            if (this.filters.categories.has(key)) {
                this.filters.categories.delete(key);
            } else {
                this.filters.categories.add(key);
            }
            this.#renderSummary();
            this.#renderTable();
        });
    }

    #initSortableHeaders() {
        document.querySelectorAll('th.sortable').forEach((th) => {
            th.addEventListener('click', () => {
                const column = th.dataset.sort;
                if (this.sort.column === column) {
                    this.sort.direction = this.sort.direction === 'asc' ? 'desc' : 'asc';
                } else {
                    this.sort.column = column;
                    this.sort.direction = 'asc';
                }
                this.#renderTable();
                this.#updateSortIndicators();
            });
        });
    }

    #updateSortIndicators() {
        document.querySelectorAll('th.sortable').forEach((th) => {
            th.classList.remove('sort-asc', 'sort-desc');
            if (th.dataset.sort === this.sort.column) {
                th.classList.add(this.sort.direction === 'desc' ? 'sort-desc' : 'sort-asc');
            }
        });
    }

    #initAddButton() {
        document.getElementById('btn-add-participant').addEventListener('click', () => this.#openModal(null));
    }

    #initModal() {
        const backdrop = document.getElementById('modal-participant');

        document.getElementById('btn-cancel-participant').addEventListener('click', () => this.#closeModal());
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) {
                this.#closeModal();
            }
        });

        document.getElementById('btn-save-participant').addEventListener('click', () => this.#saveModal());
    }

    #openModal(id) {
        this.editingId = id;
        const backdrop = document.getElementById('modal-participant');
        const title = document.getElementById('modal-participant-title');
        const hint = document.getElementById('modal-dossard-hint');

        const fields = ['nom', 'prenom', 'genre', 'categorie', 'club', 'licence', 'nele', 'remarque'];

        if (id) {
            const p = (this.competition.participants || []).find((x) => x.id === id);
            title.textContent = 'Éditer un participant';
            document.getElementById('p-nom').value = p.nom || '';
            document.getElementById('p-prenom').value = p.prenom || '';
            document.getElementById('p-genre').value = p.subCategorie || 'M';
            document.getElementById('p-categorie').value = p.categorie || '';
            document.getElementById('p-club').value = p.club || '';
            document.getElementById('p-licence').value = p.licence || '';
            document.getElementById('p-nele').value = p.neLe || '';
            document.getElementById('p-remarque').value = p.remarque || '';
            hint.textContent = 'Dossard actuel : ' + (p.dossard != null ? p.dossard : '—') + '. Il sera recalculé automatiquement si le genre ou la catégorie change.';
        } else {
            title.textContent = 'Ajouter un participant';
            fields.forEach((f) => {
                const el = document.getElementById('p-' + f);
                if (el) {
                    el.value = '';
                }
            });
            document.getElementById('p-genre').value = 'M';
            hint.textContent = 'Le dossard sera attribué automatiquement selon la catégorie et le genre.';
        }

        backdrop.classList.remove('hidden');
        document.getElementById('p-nom').focus();
    }

    #closeModal() {
        document.getElementById('modal-participant').classList.add('hidden');
        this.editingId = null;
    }

    #saveModal() {
        const data = {
            nom: document.getElementById('p-nom').value.trim(),
            prenom: document.getElementById('p-prenom').value.trim(),
            genre: document.getElementById('p-genre').value,
            categorie: document.getElementById('p-categorie').value.trim(),
            club: document.getElementById('p-club').value.trim(),
            licence: document.getElementById('p-licence').value.trim(),
            neLe: document.getElementById('p-nele').value.trim(),
            remarque: document.getElementById('p-remarque').value.trim(),
        };

        if (!data.nom || !data.prenom || !data.categorie) {
            window.alert('Nom, prénom et catégorie sont obligatoires.');
            return;
        }

        if (this.editingId) {
            updateManualParticipant(this.competition, this.editingId, data);
        } else {
            addManualParticipant(this.competition, data);
        }

        this.#closeModal();
        this.#afterChange();
    }

    #afterChange() {
        this.persist();
        this.render();
        this.onChange();
    }

    #initImport() {
        const fileInput = document.getElementById('import-file-input');
        document.getElementById('btn-import-participants').addEventListener('click', () => fileInput.click());

        fileInput.addEventListener('change', () => {
            const feedback = document.getElementById('import-feedback');
            feedback.innerHTML = '';

            const file = fileInput.files[0];
            if (!file) {
                return;
            }

            const reader = new FileReader();
            reader.onload = () => {
                const arrayBuffer = reader.result;
                const array = new Uint8Array(arrayBuffer);
                const binaryString = String.fromCharCode.apply(null, array);
                const workbook = XLSX.read(binaryString, { type: 'binary' });
                const firstSheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[firstSheetName];
                const rows = XLSX.utils.sheet_to_json(worksheet, { raw: true });

                if (!rows.length) {
                    feedback.innerHTML = '<div class="alert alert-error">Le fichier semble vide.</div>';
                    fileInput.value = '';
                    return;
                }

                const sampleKeys = new Set(
                    Object.keys(rows[0]).map((k) => normalizeHeaderKey(k)).filter(Boolean)
                );
                const required = [
                    ['nom', 'Nom'],
                    ['prenom', 'Prénom'],
                    ['club', 'Club'],
                    ['genre', 'Genre'],
                    ['categorie', 'Catégorie'],
                ];
                const missing = required.filter(([key]) => !sampleKeys.has(key));
                if (missing.length) {
                    feedback.innerHTML = '<div class="alert alert-error">Il manque l\'entête : '
                        + missing.map(([, label]) => label).join(', ') + '</div>';
                    fileInput.value = '';
                    return;
                }

                const { toAdd, conflicts, unchanged } = prepareImport(this.competition, rows);
                const added = applyImportAdditions(this.competition, toAdd);
                fileInput.value = '';

                if (conflicts.length === 0) {
                    feedback.innerHTML = '<div class="alert alert-success">Import terminé : '
                        + added + ' ajouté(s), ' + unchanged + ' inchangé(s).</div>';
                    this.#afterChange();
                    return;
                }

                this.#afterChange();
                this.#resolveConflicts(conflicts, added, unchanged);
            };
            reader.readAsArrayBuffer(file);
        });
    }

    /*
     * Fait défiler les conflits d'import un par un dans une modale dédiée : l'utilisateur choisit,
     * pour chaque participant dont les infos diffèrent entre le fichier et l'existant, de garder la
     * version du fichier, la version locale, ou les deux (uniquement si la correspondance n'est pas
     * garantie par une licence identique, c'est-à-dire un doublon détecté sur nom+prenom+genre+né le).
     */
    #resolveConflicts(conflicts, added, unchanged) {
        let index = 0;
        const resolvedCounts = { fichier: 0, local: 0, both: 0 };

        const backdrop = document.getElementById('modal-import-conflict');
        const counter = document.getElementById('conflict-counter');
        const identity = document.getElementById('conflict-identity');
        const diffBody = document.getElementById('conflict-diff-body');
        const btnFichier = document.getElementById('btn-conflict-fichier');
        const btnLocal = document.getElementById('btn-conflict-local');
        const btnBoth = document.getElementById('btn-conflict-both');

        const showCurrent = () => {
            const conflict = conflicts[index];
            counter.textContent = 'Conflit ' + (index + 1) + ' / ' + conflicts.length;
            btnBoth.classList.toggle('hidden', conflict.matchType !== 'composite');

            identity.textContent = conflict.existing.nom + ' ' + conflict.existing.prenom
                + (conflict.matchType === 'licence'
                    ? ' (même licence : ' + conflict.existing.licence + ')'
                    : ' (nom + prénom + genre + né le identiques, licence différente)');

            diffBody.innerHTML = conflict.diff.map(([key, label]) => {
                const localVal = key === 'genre'
                    ? genreLabel(conflict.existing.subCategorie)
                    : (conflict.existing[key] || '—');
                const incomingSub = conflict.incoming.subCategorie || genreToSubCategorie(conflict.incoming.genre);
                const fileVal = key === 'genre'
                    ? genreLabel(incomingSub)
                    : (conflict.incoming[key] || '—');
                return '<tr><td>' + escapeHtml(label) + '</td><td>' + escapeHtml(String(localVal))
                    + '</td><td>' + escapeHtml(String(fileVal)) + '</td></tr>';
            }).join('');
        };

        const finish = () => {
            backdrop.classList.add('hidden');
            this.#afterChange();
            const feedback = document.getElementById('import-feedback');
            feedback.innerHTML = '<div class="alert alert-success">Import terminé : ' + added + ' ajouté(s), '
                + unchanged + ' inchangé(s), ' + conflicts.length + ' conflit(s) résolu(s) ('
                + resolvedCounts.fichier + ' version fichier, ' + resolvedCounts.local + ' version locale, '
                + resolvedCounts.both + ' conservé(s) en double).</div>';
        };

        const resolve = (decision) => {
            resolveImportConflict(this.competition, conflicts[index], decision);
            resolvedCounts[decision] += 1;
            index += 1;

            if (index >= conflicts.length) {
                finish();
            } else {
                showCurrent();
            }
        };

        btnFichier.onclick = () => resolve('fichier');
        btnLocal.onclick = () => resolve('local');
        btnBoth.onclick = () => resolve('both');

        backdrop.classList.remove('hidden');
        showCurrent();
    }

    #initExport() {
        document.getElementById('btn-export-xlsx').addEventListener('click', () => {
            const list = this.competition.participants || [];
            if (!list.length) {
                window.alert('Aucun participant à exporter.');
                return;
            }

            const allowedKeys = ['nom', 'prenom', 'dossard', 'club', 'categorie', 'genre', 'subCategorie', 'remarque', 'licence', 'neLe'];
            const preparedKeys = ['nom', 'prenom', 'genre', 'dossard', 'club'];

            const workbook = XLSX.utils.book_new();
            const fullSheet = XLSX.utils.json_to_sheet(list, { header: allowedKeys });
            XLSX.utils.book_append_sheet(workbook, fullSheet, 'Participants complet');

            const grouped = groupByCategories(list);
            Object.entries(grouped).forEach(([cat, subCats]) => {
                Object.entries(subCats).forEach(([sub, parts]) => {
                    const catFull = cat.toUpperCase() + sub.toUpperCase();
                    const prepared = parts.map((p) => ({
                        nom: p.nom,
                        prenom: p.prenom,
                        genre: p.subCategorie,
                        dossard: p.dossard,
                        club: p.club,
                    }));
                    const sheet = XLSX.utils.json_to_sheet(prepared, { header: preparedKeys });
                    XLSX.utils.book_append_sheet(workbook, sheet, 'Participants ' + catFull.substring(0, 25));
                });
            });

            XLSX.writeFile(workbook, 'Liste_Participants.xlsx', { compression: true });
        });
    }
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str == null ? '' : String(str);
    return div.innerHTML;
}
