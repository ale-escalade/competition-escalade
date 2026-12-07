(function () {
    const params = new URLSearchParams(window.location.search);
    const competitionId = params.get('id');
    const doc = params.get('doc');

    if (!competitionId || !doc) {
        document.body.innerHTML = '<p style="padding:40px;font-family:sans-serif;">Paramètres manquants.</p>';
        return;
    }

    const competition = CompetitionStore.load(competitionId);
    if (!competition) {
        document.body.innerHTML = '<p style="padding:40px;font-family:sans-serif;">Compétition introuvable.</p>';
        return;
    }

    /* Cette page s'ouvre toujours dans un nouvel onglet (window.open depuis edit.js) : naviguer
     * vers edit.html dans ce même onglet ne "revient" pas sur l'onglet d'origine et perturbe
     * l'utilisateur. On ferme donc l'onglet plutôt que d'y naviguer. */
    document.getElementById('back-link').addEventListener('click', () => window.close());

    /*
     * Génération filtrée à une sélection de participants (depuis l'onglet Participants) : ne
     * s'applique qu'aux documents par participant (navette/dossard/ticket), jamais aux listes de
     * catégorie (accueil/juge) qui doivent toujours couvrir tout le monde.
     */
    const idsParam = params.get('ids');
    let participantsForGeneration = competition.participants || [];
    if (idsParam && ['navette', 'dossard', 'ticket'].includes(doc)) {
        const selectedIds = new Set(idsParam.split(',').filter(Boolean));
        participantsForGeneration = participantsForGeneration.filter((p) => selectedIds.has(p.id));
    }

    if (idsParam && ['navette', 'dossard', 'ticket'].includes(doc)) {
        const notice = document.createElement('p');
        notice.className = 'selection-notice';
        notice.textContent = 'Sélection : ' + participantsForGeneration.length + ' participant(s).';
        document.querySelector('.zone-action-btns').insertBefore(notice, document.getElementById('print-button'));
    }

    /* Les fiches de suivi juge sont triées par dossard (plus simple à retrouver pour les juges, qui
     * n'ont que le dossard sous les yeux), les autres documents restent triés nom + prénom. */
    const listByCategories = groupByCategories(participantsForGeneration, doc === 'juge' ? 'dossard' : 'nom');

    /*
     * Templates
     */
    const templateNavette = document.getElementById('template-page-navette');
    const templateDossard = document.getElementById('template-page-dossard');
    const templateTicket = document.getElementById('template-page-ticket');
    const templateAccueil = document.getElementById('template-page-accueil');
    const templateJuge = document.getElementById('template-page-juge');

    function setPageSizeA4() {
        document.getElementById('style-media-page').innerHTML = '@page {size: A4 landscape; margin: 0;}';
    }
    function setPageSizeA4Portrait() {
        document.getElementById('style-media-page').innerHTML = '@page {size: A4 portrait; margin: 0;}';
    }
    function setPageSizeA3() {
        document.getElementById('style-media-page').innerHTML = '@page {size: A3 portrait; margin: 0;}';
    }

    function cloneTemplate(template) {
        const clone = template.cloneNode(true);
        clone.removeAttribute('id');
        clone.classList.remove('hidden');
        clone.classList.remove('hidden-for-print');
        clone.classList.add('generated-page');

        return clone;
    }

    /* Prépare les templates (logos, event, couleurs, zones) avant tout clonage */
    applyCompetitionDisplay(competition);

    /*
     * Masque les templates bruts (non remplis) : seuls les clones générés (.generated-page)
     * doivent rester visibles à l'écran. navette/dossard/ticket n'ont que "hidden-for-print"
     * dans leur markup (repris à l'identique de l'ancien projet) ; accueil/juge ont déjà "hidden".
     */
    templateNavette.classList.add('hidden');
    templateDossard.classList.add('hidden');
    templateTicket.classList.add('hidden');

    function generateNavette() {
        setPageSizeA4();
        const choicePagesNavette = document.getElementById('choice-pages-navette');

        Object.entries(listByCategories).forEach(([cat, subCats]) => {
            Object.entries(subCats).forEach(([subCat, parts]) => {
                const catLower = cat.toLowerCase();
                const catFull = catLower + subCat.toLowerCase();

                const label = document.createElement('label');
                label.innerText = catFull;
                const chk = document.createElement('input');
                chk.type = 'checkbox';
                chk.checked = true;
                chk.dataset.catFull = catFull;
                chk.addEventListener('change', (event) => {
                    const pages = document.querySelectorAll('.page-navette.' + event.target.dataset.catFull);
                    pages.forEach((page) => page.classList.toggle('hidden', !event.target.checked));
                });
                label.appendChild(chk);
                choicePagesNavette.appendChild(label);

                parts.forEach((p) => {
                    const clone = cloneTemplate(templateNavette);
                    clone.classList.add(catLower, catFull);
                    clone.querySelector('.nom').textContent = p.nom;
                    clone.querySelector('.prenom').textContent = p.prenom;
                    clone.querySelector('.club').textContent = p.club;
                    clone.querySelector('.categ').textContent = catFull;
                    clone.querySelector('.dossard').textContent = p.dossard;
                    renderNavetteVoies(clone.querySelector('.navette-voies-wrap'), competition, catLower);
                    document.body.appendChild(clone);
                });
            });
        });
    }

    function applyDossardPortrait(checked) {
        if (checked) {
            setPageSizeA4Portrait();
            document.querySelectorAll('.generated-page').forEach((page) => page.classList.add('page-a4-portrait'));
        } else {
            setPageSizeA4();
            document.querySelectorAll('.generated-page').forEach((page) => page.classList.remove('page-a4-portrait'));
        }
    }

    function generateDossard() {
        setPageSizeA4();
        document.getElementById('choice-page-format-dossard').classList.remove('hidden');
        const chkPortrait = document.getElementById('chk-page-format-dossard');
        chkPortrait.checked = params.get('portrait') === '1';

        let dossardInPage = 0;
        let clone;

        Object.values(listByCategories).forEach((subCats) => {
            Object.values(subCats).forEach((parts) => {
                parts.forEach((p) => {
                    if (dossardInPage === 0) {
                        clone = cloneTemplate(templateDossard);
                        clone.innerHTML = '';
                    }
                    dossardInPage++;

                    const dossTpl = cloneTemplate(templateDossard.querySelector('.page-dossard'));
                    dossTpl.querySelector('.nom').textContent = p.nom;
                    dossTpl.querySelector('.prenom').textContent = p.prenom;
                    dossTpl.querySelector('.dossard').textContent = p.dossard;
                    dossTpl.querySelector('.club').textContent = p.club;
                    clone.appendChild(dossTpl);

                    if (dossardInPage === 4) {
                        document.body.appendChild(clone);
                        dossardInPage = 0;
                    }
                });
            });
        });
        if (dossardInPage > 0) {
            document.body.appendChild(clone);
        }

        applyDossardPortrait(chkPortrait.checked);
        chkPortrait.addEventListener('change', () => applyDossardPortrait(chkPortrait.checked));
    }

    function generateTicket() {
        setPageSizeA4();
        let ticketInPage = 0;
        let clone;

        function emptyTicket() {
            const tpl = cloneTemplate(templateTicket.querySelector('.page-ticket'));
            tpl.querySelector('.nom').textContent = '';
            tpl.querySelector('.prenom').textContent = '';
            tpl.querySelector('.dossard').textContent = '';
            tpl.querySelector('.club').textContent = '';
            return tpl;
        }

        Object.values(listByCategories).forEach((subCats) => {
            Object.values(subCats).forEach((parts) => {
                parts.forEach((p) => {
                    if (ticketInPage === 0) {
                        clone = cloneTemplate(templateTicket);
                        clone.innerHTML = '';
                    }
                    ticketInPage++;

                    const ticketTpl = cloneTemplate(templateTicket.querySelector('.page-ticket'));
                    ticketTpl.querySelector('.nom').textContent = p.nom;
                    ticketTpl.querySelector('.prenom').textContent = p.prenom;
                    ticketTpl.querySelector('.dossard').textContent = p.dossard;
                    ticketTpl.querySelector('.club').textContent = p.club;
                    clone.appendChild(ticketTpl);

                    if (ticketInPage === 20) {
                        document.body.appendChild(clone);
                        ticketInPage = 0;
                    }
                });
            });
        });

        if (ticketInPage > 0) {
            while (ticketInPage < 20) {
                ticketInPage++;
                clone.appendChild(emptyTicket());
            }
            document.body.appendChild(clone);
        }
    }

    function generateAccueil() {
        setPageSizeA3();
        const subCateglineClone = document.getElementById('accueil-sub-categ-template').cloneNode(true);
        subCateglineClone.removeAttribute('id');
        subCateglineClone.classList.remove('hidden');

        const headClone = document.getElementById('accueil-head-template').cloneNode(true);
        headClone.removeAttribute('id');
        headClone.classList.remove('hidden');

        const lineClone = document.getElementById('accueil-line-template').cloneNode(true);
        lineClone.removeAttribute('id');
        lineClone.classList.remove('hidden');

        Object.entries(listByCategories).forEach(([cat, subCats]) => {
            const clone = cloneTemplate(templateAccueil);
            clone.querySelector('.page-accueil').classList.add(cat.toLowerCase());
            clone.querySelector('.accueil-categ').innerText = cat.toUpperCase();

            const tbody = clone.querySelector('tbody');
            Object.entries(subCats).forEach(([subCat, parts]) => {
                const trEmpty = document.createElement('tr');
                const tdEmpty = document.createElement('td');
                tdEmpty.setAttribute('colspan', '7');
                tdEmpty.innerHTML = '&nbsp;';
                trEmpty.appendChild(tdEmpty);
                tbody.appendChild(trEmpty);

                const trSubCat = subCateglineClone.cloneNode(true);
                trSubCat.querySelector('.accueil-sub-categ').innerText = cat + subCat;
                tbody.appendChild(trSubCat);

                const trHead = headClone.cloneNode(true);
                tbody.appendChild(trHead);

                parts.forEach((p) => {
                    const tr = lineClone.cloneNode(true);
                    tr.querySelector('.nom').innerText = p.nom;
                    tr.querySelector('.prenom').innerText = p.prenom;
                    tr.querySelector('.dossard').innerText = p.dossard;
                    tr.querySelector('.categ').innerText = p.categorie + p.subCategorie;
                    tr.querySelector('.club').innerText = p.club;
                    tr.querySelector('.licence').innerText = p.licence;
                    tr.querySelector('.remarque').textContent = p.remarque || '';
                    tbody.appendChild(tr);
                });
            });

            document.body.appendChild(clone);
        });
    }

    /* Libellé "1er essai"/"2ème essai"/... d'une colonne d'essai de la fiche juge (avec exposant,
     * repris à l'identique de l'ancien markup statique). */
    function jugeEssaiLabelHTML(index) {
        const n = index + 1;
        return n + '<sup>' + (n === 1 ? 'er' : 'eme') + '</sup> essai';
    }

    function appendJugeEssaiHeaderCells(row, nbEssaisMax) {
        for (let e = 0; e < nbEssaisMax; e++) {
            const td = document.createElement('td');
            td.className = 'bordered juge-essai cell-head';
            td.innerHTML = jugeEssaiLabelHTML(e);
            row.appendChild(td);
        }
    }

    function appendJugeEssaiResultCells(row, nbEssaisMax, nbZones) {
        for (let e = 0; e < nbEssaisMax; e++) {
            const td = document.createElement('td');
            td.className = 'bordered resultat essai';
            td.appendChild(buildVoieResultatContent(nbZones || 3));
            row.appendChild(td);
        }
    }

    /* Nombre total de lignes (participants + lignes vides) visé par catégorie, tous genres
     * confondus : garantit des fiches juge à la même hauteur quel que soit le nombre de
     * participants réellement inscrits dans la catégorie. */
    const JUGE_TOTAL_LIGNES = 52;

    /* Nombre de lignes vides à ajouter à la fin de chaque groupe genre (F/M) d'une catégorie pour
     * que leur total (participants + vides) atteigne JUGE_TOTAL_LIGNES, réparties moitié-moitié
     * entre les groupes présents (le reste impair va au(x) premier(s) groupe(s), F avant M). */
    function repartirLignesVides(subCatEntries) {
        const totalReel = subCatEntries.reduce((sum, [, parts]) => sum + parts.length, 0);
        const totalAAjouter = Math.max(0, JUGE_TOTAL_LIGNES - totalReel);
        const nbGroupes = subCatEntries.length || 1;
        const base = Math.floor(totalAAjouter / nbGroupes);
        const reste = totalAAjouter % nbGroupes;
        return subCatEntries.map((_, index) => base + (index < reste ? 1 : 0));
    }

    /* Une page par voie réellement configurée pour la catégorie (plus de pages "Voie 4"/"Voie 5"
     * fictives si seules 3 voies sont configurées), avec le nombre d'essais (colonnes) et le nombre
     * de zones + top (grille de chaque cellule résultat) de la compétition / de la voie. */
    function generateJuge() {
        setPageSizeA3();
        const nbEssaisMax = competition.nbEssaisMax || 4;
        const subCateglineClone = document.getElementById('juge-sub-categ-template').cloneNode(true);
        subCateglineClone.removeAttribute('id');
        subCateglineClone.classList.remove('hidden');

        const lineClone = document.getElementById('juge-line-template').cloneNode(true);
        lineClone.removeAttribute('id');
        lineClone.classList.remove('hidden');

        Object.entries(listByCategories).forEach(([cat, subCats]) => {
            const voies = competition.voiesByCategory[cat.toLowerCase()] || [];
            const subCatEntries = Object.entries(subCats);
            const nbLignesVides = repartirLignesVides(subCatEntries);

            voies.forEach((voie, voieIndex) => {
                const clone = cloneTemplate(templateJuge);
                clone.querySelector('.page-juge').classList.add(cat.toLowerCase());
                clone.querySelector('.juge-title').innerText = cat.toUpperCase();
                const voieHead = clone.querySelector('.juge-voie');
                voieHead.innerText = 'Voie ' + (voieIndex + 1);
                voieHead.setAttribute('colspan', nbEssaisMax);

                const tbody = clone.querySelector('tbody');
                subCatEntries.forEach(([subCat, parts], index) => {
                    const trSubCat = subCateglineClone.cloneNode(true);
                    trSubCat.querySelector('.juge-sub-categ').innerText = cat + subCat;
                    appendJugeEssaiHeaderCells(trSubCat, nbEssaisMax);
                    tbody.appendChild(trSubCat);

                    parts.forEach((p) => {
                        const tr = lineClone.cloneNode(true);
                        tr.querySelector('.nom').innerText = p.nom;
                        tr.querySelector('.prenom').innerText = p.prenom;
                        tr.querySelector('.dossard').innerText = p.dossard;
                        appendJugeEssaiResultCells(tr, nbEssaisMax, voie.nbZones);
                        tbody.appendChild(tr);
                    });

                    for (let i = 0; i < nbLignesVides[index]; i++) {
                        const trEmpty = lineClone.cloneNode(true);
                        appendJugeEssaiResultCells(trEmpty, nbEssaisMax, voie.nbZones);
                        tbody.appendChild(trEmpty);
                    }
                });

                document.body.appendChild(clone);
            });
        });
    }

    const generators = {
        navette: generateNavette,
        dossard: generateDossard,
        ticket: generateTicket,
        accueil: generateAccueil,
        juge: generateJuge,
    };

    if (generators[doc]) {
        document.title = document.title + ' — ' + doc;
        generators[doc]();
    } else {
        document.body.innerHTML = '<p style="padding:40px;font-family:sans-serif;">Type de document inconnu : ' + doc + '</p>';
    }
})();
