/*
 * Contenu HTML des gabarits navette/dossard/ticket, partagé par print.html (génération/impression)
 * et preview.html (aperçu live dans l'onglet Configuration) : avant cette factorisation, le même
 * HTML était dupliqué à l'identique dans les deux pages, au risque de diverger silencieusement.
 * Seul ce contenu interne est commun ; les wrappers (id, classes "hidden-for-print"...) restent
 * propres à chaque page et doivent déjà être présents dans le document avant que ce script ne
 * s'exécute (placer <script src="js/print-templates.js"> après eux, avant print.js/preview.js).
 */
(function () {
    const TEMPLATES = {
        'template-page-navette': `
            <div class="navette-card">
                <table class="navette-header">
                    <tbody>
                        <tr class="h150">
                            <td class="bordered" colspan="2">
                                <span class="categ f-special f-bold f-upper f-color-categ">[CAT]</span>
                            </td>
                            <td colspan="7" class="navette-title">
                                <span class="event-name f-upper f-bold">Contest Tour Isère 2024-2025</span>
                                <br><span class="event-lieu">❖ Échirolles ❖</span>
                            </td>
                            <td class="bordered" colspan="3" rowspan="2">
                                <span class="dossard f-special f-bold f-upper f-color-categ">[N°]</span>
                            </td>
                        </tr>
                        <tr class="h500">
                            <td colspan="9" class="sponsor">
                                <div class="sponsor-logo">
                                </div>
                            </td>
                        </tr>
                        <tr class="h050">
                            <td colspan="12"></td>
                        </tr>
                        <tr>
                            <td colspan="2" class="bordered">
                                <span class="prenom f-special f-capital">[prénom]</span>
                            </td>
                            <td colspan="4" class="bordered">
                                <span class="nom f-special f-upper">[nom de famille]</span>
                            </td>
                            <td></td>
                            <td colspan="5" class="bordered">
                                <span class="club f-special f-upper">[club]</span>
                            </td>
                        </tr>
                    </tbody>
                </table>
                <div class="navette-body">
                    <div class="navette-voies-wrap"></div>
                    <div class="club-logo"></div>
                </div>
                <div class="resultat-info"></div>
            </div>
        `,
        'template-page-dossard': `
            <div class="page-dossard f-special">
                <div class="prenom-nom">
                    <span class="prenom f-capital">[prénom]</span> &nbsp; <span class="nom f-upper">[nom de famille]</span>
                </div>
                <div class="dossard f-bold">999</div>
                <div class="club f-upper">[nom du club]</div>
                <div class="club-logo"></div>
            </div>
        `,
        'template-page-ticket': `
            <div class="page-ticket f-special">
                <div class="prenom-nom">
                    <span class="prenom f-capital">[prénom]</span> &nbsp; <span class="nom f-upper">[nom de famille]</span>
                </div>
                <div class="club f-upper">[nom du club]</div>
                <div class="dossard f-bold">999</div>
            </div>
        `,
    };

    Object.entries(TEMPLATES).forEach(([id, html]) => {
        const el = document.getElementById(id);
        if (el) {
            el.innerHTML = html;
        }
    });
})();
