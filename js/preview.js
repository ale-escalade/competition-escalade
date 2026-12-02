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
})();
