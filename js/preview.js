(function () {
    const params = new URLSearchParams(window.location.search);
    const competitionId = params.get('id');
    if (!competitionId) {
        return;
    }

    const competition = CompetitionStore.load(competitionId);
    if (!competition) {
        return;
    }

    applyCompetitionDisplay(competition);

    /* Aperçu générique (hors contexte participant) : illustre le tableau de voies avec la première
     * catégorie ayant des voies configurées, pour rester représentatif même si les catégories ont
     * des nombres de voies différents. */
    const previewCat = Object.keys(competition.voiesByCategory || {})
        .sort()
        .find((cat) => (competition.voiesByCategory[cat] || []).length > 0);
    renderNavetteVoies(document.querySelector('#template-page-navette .navette-voies-wrap'), competition, previewCat);
})();
