class ConfigPanel {
    constructor(competition, persist) {
        this.competition = competition;
        this.persist = persist;
        this.onChange = null;

        this.#initEvent();
        this.#initClubLogo();
        this.#initSponsorLogos();
        this.#initNbZones();
        this.#initNbEssais();
        this.#initNbQualifies();
        this.renderCategColors();
    }

    #initEvent() {
        const competition = this.competition;
        const persist = this.persist;
        const nameInput = document.getElementById('cfg-event-name');
        const lieuInput = document.getElementById('cfg-event-lieu');

        nameInput.value = competition.event.name;
        lieuInput.value = competition.event.lieu;

        nameInput.addEventListener('change', () => {
            competition.event.name = nameInput.value.trim() || competition.event.name;
            persist();
        });
        lieuInput.addEventListener('change', () => {
            competition.event.lieu = lieuInput.value.trim();
            persist();
        });
    }

    #renderClubLogo() {
        const competition = this.competition;
        const gallery = document.getElementById('club-logo-gallery');
        gallery.innerHTML = `<div class="logo-chip"><img src="${competition.club.logo}"></div>`;
    }

    #initClubLogo() {
        const competition = this.competition;
        const persist = this.persist;
        this.#renderClubLogo();

        const fileInput = document.getElementById('club-logo-file');
        document.getElementById('btn-add-club-logo').addEventListener('click', () => fileInput.click());

        fileInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) {
                return;
            }
            const reader = new FileReader();
            reader.onload = () => {
                competition.club.logo = reader.result;
                persist();
                this.#renderClubLogo();
            };
            reader.readAsDataURL(file);
        });
    }

    #renderSponsorLogos() {
        const competition = this.competition;
        const gallery = document.getElementById('sponsor-logo-gallery');
        gallery.innerHTML = '';
        competition.sponsors.logos.forEach((url, index) => {
            const chip = document.createElement('div');
            chip.className = 'logo-chip';
            chip.innerHTML = `<img src="${url}"><button class="del" data-index="${index}" title="Supprimer">X</button>`;
            gallery.appendChild(chip);
        });

        gallery.querySelectorAll('.del').forEach((btn) => {
            btn.addEventListener('click', () => {
                competition.sponsors.logos.splice(Number(btn.dataset.index), 1);
                this.persist();
                this.#renderSponsorLogos();
            });
        });
    }

    #initSponsorLogos() {
        const competition = this.competition;
        const persist = this.persist;
        this.#renderSponsorLogos();

        const fileInput = document.getElementById('sponsor-logo-files');
        document.getElementById('btn-add-sponsor-logo').addEventListener('click', () => fileInput.click());

        fileInput.addEventListener('change', (e) => {
            const files = e.target.files;
            for (let i = 0; i < files.length; i++) {
                const reader = new FileReader();
                reader.onload = () => {
                    competition.sponsors.logos.push(reader.result);
                    persist();
                    this.#renderSponsorLogos();
                };
                reader.readAsDataURL(files[i]);
            }
        });
    }

    #initNbZones() {
        const competition = this.competition;
        const persist = this.persist;
        const radio = document.getElementById('cfg-nb-zone-' + competition.nbZones);
        if (radio) {
            radio.checked = true;
        }

        document.querySelectorAll('input[name="cfg-nb-zone"]').forEach((r) => {
            r.addEventListener('change', () => {
                competition.nbZones = Number(document.querySelector('input[name="cfg-nb-zone"]:checked').value);
                persist();
                if (this.onChange) {
                    this.onChange();
                }
            });
        });
    }

    #initNbEssais() {
        const competition = this.competition;
        const persist = this.persist;
        const radio = document.getElementById('cfg-nb-essais-' + competition.nbEssaisMax);
        if (radio) {
            radio.checked = true;
        }

        document.querySelectorAll('input[name="cfg-nb-essais"]').forEach((r) => {
            r.addEventListener('change', () => {
                competition.nbEssaisMax = Number(document.querySelector('input[name="cfg-nb-essais"]:checked').value);
                persist();
                if (this.onChange) {
                    this.onChange();
                }
            });
        });
    }

    #initNbQualifies() {
        const competition = this.competition;
        const persist = this.persist;
        const input = document.getElementById('cfg-nb-qualifies');
        input.value = competition.nbQualifies || 0;

        input.addEventListener('change', () => {
            competition.nbQualifies = Math.max(0, Number(input.value) || 0);
            input.value = competition.nbQualifies;
            persist();
            if (this.onChange) {
                this.onChange();
            }
        });
    }

    renderCategColors() {
        const competition = this.competition;
        const persist = this.persist;
        const list = document.getElementById('categ-colors-list');
        const emptyHint = document.getElementById('categ-colors-empty-hint');
        const categories = distinctCategories(competition.participants || []);

        emptyHint.classList.toggle('hidden', categories.length > 0);
        list.innerHTML = '';

        categories.forEach((cat) => {
            if (!competition.colorsCateg[cat]) {
                competition.colorsCateg[cat] = '#3a5bf0';
            }
            const item = document.createElement('div');
            item.className = 'categ-color-item';
            item.innerHTML = `
                <input type="color" value="${competition.colorsCateg[cat]}" data-cat="${cat}">
                <span class="categ-badge" data-badge="${cat}">${cat.toUpperCase()}</span>
            `;
            list.appendChild(item);
        });

        list.querySelectorAll('input[type="color"]').forEach((input) => {
            input.addEventListener('input', () => {
                competition.colorsCateg[input.dataset.cat] = input.value;
                persist();
                this.#applyCategStyle();
            });
        });

        this.#applyCategStyle();
    }

    #applyCategStyle() {
        const competition = this.competition;
        const styleElement = document.getElementById('style-categ-badges');
        let css = '';
        Object.entries(competition.colorsCateg).forEach(([cat, color]) => {
            const inverse = brightnessByColor(color) < 128 ? '#fff' : '#000';
            css += `.categ-badge[data-badge="${cat}"], .categ-badge-${cat} { background:${color}; color:${inverse}; }\n`;
        });
        styleElement.innerHTML = css;
    }
}
