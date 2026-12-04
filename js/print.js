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

    const listByCategories = groupByCategories(participantsForGeneration);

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

    /* Libellés des colonnes "essai" de la fiche navette, dérivés de la config de la compétition
     * (onglet Configuration) : un seul essai -> une seule colonne "1er essai", "Illimité" (-1) ->
     * une seule colonne "Illimité" (pas de liste sans fin sur une fiche papier), sinon une colonne
     * par essai jusqu'au maximum configuré. */
    function buildNavetteEssaisLabels(nbEssaisMax) {
        if (nbEssaisMax === -1) {
            return ['Illimité'];
        }
        if (!(nbEssaisMax > 1)) {
            return ['1er essai'];
        }
        const labels = ['1er essai'];
        for (let n = 2; n <= nbEssaisMax; n++) {
            labels.push(n + 'ème essai');
        }
        return labels;
    }

    /* Reconstruit les cellules des 4 lignes d'un groupe de voies (en-tête "Voie N", en-tête
     * "essai", "Résultat", "Signature") pour le nombre de colonnes essai actuellement configuré.
     * trailingClubLogoHtml n'est fourni que pour le groupe Voie 4/5, qui se termine par la cellule
     * du logo du club (rowspan sur les 4 lignes du groupe). */
    function buildNavetteVoieGroupHtml(voieLabels, essaisLabels, trailingClubLogoHtml) {
        const spacer = '<td class="w125"></td>';
        const voieHeader = voieLabels
            .map((label) => `<td class="bordered voie cell-head" colspan="${essaisLabels.length}">${label}</td>`)
            .join(spacer);
        const essaiHeader = voieLabels
            .map(() => essaisLabels.map((label) => `<td class="bordered nb-essai cell-head">${label}</td>`).join(''))
            .join(spacer);
        const resultat = voieLabels
            .map(() => essaisLabels.map(() => '<td class="bordered resultat"></td>').join(''))
            .join(spacer);
        const signature = voieLabels
            .map(() => essaisLabels.map(() => '<td class="bordered"></td>').join(''))
            .join(spacer);

        return {
            voieHeader: '<td></td>' + voieHeader + (trailingClubLogoHtml ? spacer + trailingClubLogoHtml : ''),
            essaiHeader: '<td></td>' + essaiHeader,
            resultat: '<td class="bordered cell-head">Résultat</td>' + resultat,
            signature: '<td class="bordered cell-head">Signature</td>' + signature,
        };
    }

    function updateNavetteEssaisColumns() {
        const essaisLabels = buildNavetteEssaisLabels(competition.nbEssaisMax);
        const clubLogoHtml = '<td colspan="3" rowspan="4"><div class="club-logo"></div></td>';

        const group1 = buildNavetteVoieGroupHtml(['Voie 1', 'Voie 2', 'Voie 3'], essaisLabels, null);
        document.getElementById('navette-voie-row-1').innerHTML = group1.voieHeader;
        document.getElementById('navette-essai-row-1').innerHTML = group1.essaiHeader;
        document.getElementById('navette-resultat-row-1').innerHTML = group1.resultat;
        document.getElementById('navette-signature-row-1').innerHTML = group1.signature;

        const group2 = buildNavetteVoieGroupHtml(['Voie 4', 'Voie 5'], essaisLabels, clubLogoHtml);
        document.getElementById('navette-voie-row-2').innerHTML = group2.voieHeader;
        document.getElementById('navette-essai-row-2').innerHTML = group2.essaiHeader;
        document.getElementById('navette-resultat-row-2').innerHTML = group2.resultat;
        document.getElementById('navette-signature-row-2').innerHTML = group2.signature;
    }

    function generateNavette() {
        setPageSizeA4();
        updateNavetteEssaisColumns();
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

    function generateJuge() {
        setPageSizeA3();
        const subCateglineClone = document.getElementById('juge-sub-categ-template').cloneNode(true);
        subCateglineClone.removeAttribute('id');
        subCateglineClone.classList.remove('hidden');

        const lineClone = document.getElementById('juge-line-template').cloneNode(true);
        lineClone.removeAttribute('id');
        lineClone.classList.remove('hidden');

        Object.entries(listByCategories).forEach(([cat, subCats]) => {
            for (let voie = 1; voie <= 5; voie++) {
                const clone = cloneTemplate(templateJuge);
                clone.querySelector('.page-juge').classList.add(cat.toLowerCase());
                clone.querySelector('.juge-title').innerText = cat.toUpperCase();
                clone.querySelector('.juge-voie').innerText = 'Voie ' + voie;

                const tbody = clone.querySelector('tbody');
                Object.entries(subCats).forEach(([subCat, parts]) => {
                    const trSubCat = subCateglineClone.cloneNode(true);
                    trSubCat.querySelector('.juge-sub-categ').innerText = cat + subCat;
                    tbody.appendChild(trSubCat);

                    parts.forEach((p) => {
                        const tr = lineClone.cloneNode(true);
                        tr.querySelector('.nom').innerText = p.nom;
                        tr.querySelector('.prenom').innerText = p.prenom;
                        tr.querySelector('.dossard').innerText = p.dossard;
                        tbody.appendChild(tr);
                    });
                });

                document.body.appendChild(clone);
            }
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
