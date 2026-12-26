/**
 * The challenge screen's DOM: status on top, powers at the bottom, and one
 * sheet that serves the start, the pick between seasons and the result.
 *
 * Built for a thumb on a phone first: every control is at least 44 px, nothing
 * depends on hover, and the map between the bars is left completely free.
 */
import {
    BALANCE_BAND,
    DIFFICULTIES,
    ENDANGERED,
    ORACLE_MANA,
    POWERS,
    POWER_IDS,
    SEASONS_IN_YEAR,
    SEASON_COUNT,
    SEASON_TICKS,
    STAR_BALANCE,
    STAR_ORACLES,
    type BoonId,
    type Challenge,
    type DifficultyId,
    type PowerId,
} from "../sim/challenge";
import type { SpeciesKind } from "../sim/types";
import { explains, localize, named, onLanguageChange, says, titled, words } from "../i18n";
import { languageMenu, wireLanguageMenus } from "../i18n/language-menu";
import { advise, causeSummary } from "./advice";
import { loadBest } from "./records";

export interface ChallengeUiCallbacks {
    onStart(difficulty: DifficultyId): void;
    onBoon(id: BoonId): void;
    onPower(id: PowerId): void;
    onPauseToggle(): void;
    onSpeedToggle(): void;
    onSoundToggle(): void;
    /** The menu button: stop for a moment and offer the choices. */
    onOptions(): void;
    onResume(): void;
    onMenu(): void;
    onExit(): void;
}

export interface ChallengeUiState {
    armed: PowerId;
    paused: boolean;
    fast: boolean;
    muted: boolean;
}

export interface ChallengeUi {
    root: HTMLElement;
    /** Pixels the bars cover, so the camera can fit the map between them. */
    insets(): { top: number; bottom: number };
    update(challenge: Challenge, state: ChallengeUiState): void;
    showMenu(selected: DifficultyId): void;
    showOptions(): void;
    showPick(challenge: Challenge): void;
    showResult(challenge: Challenge, isBest: boolean): void;
    hideSheet(): void;
    /** A short message over the map; the newest one wins. */
    toast(text: string): void;
    /** Shake a power that cannot be paid for. */
    refuse(power: PowerId): void;
    dispose(): void;
}

/** Counts at the right end of each population gauge. */
const GAUGE_MAX: Record<SpeciesKind, number> = { herbivore: 130, carnivore: 36 };
const TOAST_MS = 1800;

function gauge(kind: SpeciesKind): string {
    const [low, high] = BALANCE_BAND[kind];
    const max = GAUGE_MAX[kind];
    return `
        <div class="ch-species" id="ch-${kind}" ${explains(kind)}>
            <span class="ch-kind" ${says(`kinds.${kind}`)}></span>
            <b class="ch-count" id="ch-${kind}-count">0</b>
            <span class="ch-gauge">
                <i class="ch-band" style="left:${(low / max) * 100}%;width:${((high - low) / max) * 100}%"></i>
                <i class="ch-needle" id="ch-${kind}-needle"></i>
            </span>
        </div>`;
}

function powerButton(id: PowerId): string {
    const power = POWERS[id];
    return `
        <button type="button" class="ch-power" id="ch-power-${id}" ${titled(`challenge.powers.${id}.hint`)}>
            <span class="ch-power-icon">${power.icon}</span>
            <span class="ch-power-name" ${says(`challenge.powers.${id}.name`)}></span>
            <span class="ch-power-cost" id="ch-cost-${id}">${power.cost}</span>
        </button>`;
}

function seasonText(season: number): string {
    const { season: format, seasonNames } = words().challenge;
    return format(season + 1, SEASON_COUNT, seasonNames[season % SEASONS_IN_YEAR]);
}

function starText(stars: number): string {
    return "★".repeat(stars) + "☆".repeat(3 - stars);
}

export function createChallengeUi(container: HTMLElement, callbacks: ChallengeUiCallbacks): ChallengeUi {
    const root = document.createElement("div");
    root.id = "challenge";
    root.innerHTML = `
        <header class="ch-top" id="ch-top">
            <div class="ch-row">
                <div class="ch-when">
                    <b class="ch-season" id="ch-season"></b>
                    <span class="ch-omen" ${explains("omen")}><span id="ch-omen"></span></span>
                </div>
                <span class="ch-buttons">
                    <button type="button" id="ch-sound" ${named("challenge.buttons.sound")}>🔊</button>
                    <button type="button" id="ch-speed" ${named("challenge.buttons.speed")}>1×</button>
                    <button type="button" id="ch-pause" ${named("challenge.buttons.pause")}>⏸\uFE0E</button>
                    <button type="button" id="ch-menu" ${named("challenge.buttons.menu")}>☰</button>
                </span>
            </div>
            <div class="ch-progress"><i id="ch-progress"></i></div>
            <div class="ch-row ch-populations">${gauge("herbivore")}${gauge("carnivore")}</div>
            <div class="ch-oracle" ${explains("goal")}>
                <span><span ${says("challenge.goalLabel")}></span><span id="ch-oracle"></span></span>
                <b id="ch-oracle-now"></b>
            </div>
        </header>
        <div class="ch-toast" id="ch-toast" role="status" hidden></div>
        <footer class="ch-bottom" id="ch-bottom">
            <div class="ch-advice" id="ch-advice"></div>
            <div class="ch-mana" ${explains("mana")}><i id="ch-mana"></i><span id="ch-mana-text"></span></div>
            <div class="ch-powers">${POWER_IDS.map(powerButton).join("")}</div>
        </footer>
        <div class="ch-sheet" id="ch-sheet" hidden><div class="ch-card" id="ch-card"></div></div>
    `;
    container.appendChild(root);

    const find = <T extends HTMLElement = HTMLElement>(id: string): T => {
        const element = root.querySelector<T>(`#${id}`);
        if (!element) throw new Error(`Missing challenge element: ${id}`);
        return element;
    };
    const top = find("ch-top");
    const bottom = find("ch-bottom");
    const seasonEl = find("ch-season");
    const omenEl = find("ch-omen");
    const progressEl = find("ch-progress");
    const oracleEl = find("ch-oracle");
    const oracleNowEl = find("ch-oracle-now");
    const adviceEl = find("ch-advice");
    const manaEl = find("ch-mana");
    const manaTextEl = find("ch-mana-text");
    const manaBoxEl = manaEl.parentElement;
    const toastEl = find("ch-toast");
    const sheet = find("ch-sheet");
    const card = find("ch-card");
    const pauseEl = find<HTMLButtonElement>("ch-pause");
    const speedEl = find<HTMLButtonElement>("ch-speed");
    const soundEl = find<HTMLButtonElement>("ch-sound");
    const powerEls = new Map(POWER_IDS.map((id) => [id, find<HTMLButtonElement>(`ch-power-${id}`)]));
    let toastTimer = 0;

    for (const [id, button] of powerEls) button.addEventListener("click", () => callbacks.onPower(id));
    pauseEl.addEventListener("click", () => callbacks.onPauseToggle());
    speedEl.addEventListener("click", () => callbacks.onSpeedToggle());
    soundEl.addEventListener("click", () => callbacks.onSoundToggle());
    find("ch-menu").addEventListener("click", () => callbacks.onOptions());

    /** Draws the open sheet; run again when the language changes. */
    let drawSheet: (() => void) | null = null;
    let unwire = (): void => undefined;
    /** The heading stays put; only what is under it scrolls on a short screen. */
    const openSheet = (heading: string, body: string): void => {
        unwire();
        card.innerHTML = `<div class="ch-title">${heading}</div><div class="ch-body">${body}</div>`;
        localize(card);
        unwire = wireLanguageMenus(card);
        sheet.hidden = false;
    };
    const present = (draw: () => void): void => {
        drawSheet = draw;
        draw();
    };
    localize(root);
    const stopFollowing = onLanguageChange(() => {
        toastEl.hidden = true;
        if (!sheet.hidden) drawSheet?.();
    });
    /** Wire every button in the open sheet that carries `data-<name>`. */
    const onEach = (name: string, run: (value: string) => void): void => {
        for (const button of card.querySelectorAll<HTMLButtonElement>(`[data-${name}]`)) {
            button.addEventListener("click", () => run(button.dataset[name] ?? ""));
        }
    };

    /** One unbroken piece each, so two of them wrap between and not inside. */
    const showOmens = (omens: string[]): void => {
        const text = omens.join(" ");
        if (omenEl.textContent === text) return;
        omenEl.textContent = "";
        for (const [index, omen] of omens.entries()) {
            const piece = document.createElement("span");
            piece.textContent = omen;
            if (index > 0) omenEl.append(" ");
            omenEl.append(piece);
        }
    };

    let muted = false;
    const soundText = (): string => {
        const { soundOn, soundOff } = words().challenge.toast;
        return muted ? `🔇 ${soundOff}` : `🔊 ${soundOn}`;
    };

    /** How to play, over whichever sheet asked for it. */
    const showGuide = (): void => {
        const back = drawSheet;
        present(() => {
            const { guide, powers } = words().challenge;
            const tiles = POWER_IDS.map(
                (id) => `
                <li><span class="ch-power-icon">${POWERS[id].icon}</span><b>${powers[id].name}</b><small>${powers[id].hint}</small></li>`,
            );
            openSheet(
                `<h2>${guide.heading}</h2>`,
                `<p>${guide.powers}</p>
                <ul class="ch-tiles">${tiles.join("")}</ul>
                <p class="ch-rule"><i class="ch-swatch"></i>${guide.green}</p>
                <p class="ch-rule"><i>✓</i>${guide.goal}</p>
                <button type="button" class="ch-primary" data-back="1">${guide.back}</button>`,
            );
            onEach("back", () => {
                if (back) present(back);
            });
        });
    };

    const updateSpecies = (challenge: Challenge, kind: SpeciesKind): void => {
        const count = challenge.population(kind);
        find(`ch-${kind}-count`).textContent = String(count);
        find(`ch-${kind}-needle`).style.left = `${Math.min(100, (count / GAUGE_MAX[kind]) * 100)}%`;
        const box = find(`ch-${kind}`);
        box.classList.toggle("danger", count <= ENDANGERED[kind]);
        box.classList.toggle("balanced", challenge.isBalanced(kind));
    };

    return {
        root,
        insets: () => ({ top: top.offsetHeight, bottom: bottom.offsetHeight }),

        update(challenge, { armed, paused, fast, muted: silent }) {
            const say = words().challenge;
            seasonEl.textContent = seasonText(challenge.season);
            showOmens(challenge.currentOmens.map((omen) => `${omen.icon}${say.omens[omen.id].name}`));
            progressEl.style.width = `${(challenge.seasonTick / SEASON_TICKS) * 100}%`;
            updateSpecies(challenge, "herbivore");
            updateSpecies(challenge, "carnivore");
            const { id: goal, target } = challenge.oracle;
            const unit = goal === "balanceAtLeast" ? "%" : "";
            oracleEl.textContent = say.goals[goal](target);
            oracleNowEl.textContent = `${Math.floor(challenge.oracle.value(challenge))}${unit} / ${target}${unit}`;
            oracleNowEl.classList.toggle("met", challenge.oracle.met(challenge));

            const advice = advise(challenge);
            adviceEl.textContent = advice.text;
            adviceEl.classList.toggle("urgent", advice.urgent);

            manaEl.style.width = `${(challenge.mana / challenge.maxMana) * 100}%`;
            const boosted = challenge.isBalanced("herbivore") && challenge.isBalanced("carnivore");
            manaTextEl.textContent = say.mana(Math.floor(challenge.mana), challenge.maxMana, boosted);
            manaBoxEl?.classList.toggle("boosted", boosted);
            for (const [id, button] of powerEls) {
                const cost = challenge.costOf(id);
                button.classList.toggle("armed", id === armed);
                button.classList.toggle("poor", challenge.mana < cost);
                button.setAttribute("aria-pressed", String(id === armed));
                find(`ch-cost-${id}`).textContent = String(cost);
            }
            pauseEl.textContent = paused ? "▶\uFE0E" : "⏸\uFE0E";
            speedEl.textContent = fast ? "2×" : "1×";
            soundEl.textContent = silent ? "🔇" : "🔊";
            soundEl.setAttribute("aria-pressed", String(!silent));
            if (muted !== silent) {
                muted = silent;
                for (const button of card.querySelectorAll("[data-sound]")) button.textContent = soundText();
            }
        },

        showMenu(selected) {
            present(() => {
                const { menu, scenes, guide } = words().challenge;
                const best = loadBest();
                const choices = Object.values(DIFFICULTIES)
                    .map(({ id, era }) => {
                        const swatch = era.groundColor.toString(16).padStart(6, "0");
                        return `
                        <button type="button" class="ch-choice${id === selected ? " last" : ""}" data-difficulty="${id}">
                            <span class="ch-choice-icon" style="background:#${swatch}"></span>
                            <span><b>${scenes[id].name}・${scenes[id].level}</b>
                            <small>${scenes[id].asks}</small>
                            <small class="ch-record" data-record="${id}" hidden></small></span>
                            <span class="ch-go">${menu.start}</span>
                        </button>`;
                    })
                    .join("");
                openSheet(
                    `<h2>${menu.heading}</h2>${languageMenu()}`,
                    `<p>${menu.intro}</p>
                    ${choices}
                    <div class="ch-pair">
                        <button type="button" class="ch-link" data-guide="1">${guide.heading}</button>
                        <button type="button" class="ch-link" data-exit="1">${menu.exit}</button>
                    </div>`,
                );
                // A saved score comes from the browser's storage, so it goes in as
                // text and never as markup.
                for (const line of card.querySelectorAll<HTMLElement>("[data-record]")) {
                    const record = best[line.dataset["record"] as DifficultyId];
                    if (!record) continue;
                    line.textContent = menu.best(starText(record.stars), record.score);
                    line.hidden = false;
                }
                onEach("difficulty", (id) => callbacks.onStart(id as DifficultyId));
                onEach("guide", () => showGuide());
                onEach("exit", () => callbacks.onExit());
            });
        },

        showOptions() {
            present(() => {
                const { options, guide } = words().challenge;
                openSheet(
                    `<h2>${options.heading}</h2>`,
                    `<button type="button" class="ch-primary" data-resume="1">${options.resume}</button>
                    <div class="ch-pair">
                        <button type="button" class="ch-secondary" data-sound="1">${soundText()}</button>
                        ${languageMenu()}
                    </div>
                    <button type="button" class="ch-secondary" data-guide="1">${guide.heading}</button>
                    <button type="button" class="ch-link" data-menu="1">${options.quit}</button>`,
                );
                onEach("resume", () => callbacks.onResume());
                onEach("sound", () => callbacks.onSoundToggle());
                onEach("guide", () => showGuide());
                onEach("menu", () => callbacks.onMenu());
            });
        },

        showPick(challenge) {
            present(() => {
                const { pick, omens: omenText, boons, seasonNames } = words().challenge;
                const last = challenge.results[challenge.results.length - 1];
                const next = challenge.season + 1;
                const omens = challenge
                    .omensOf(next)
                    .map(({ id, icon }) => {
                        const { name, tip } = omenText[id];
                        const omen = pick.omen(`${icon} ${name}`, tip);
                        return `<p>${omen}</p>`;
                    })
                    .join("");
                const offers = challenge.offers
                    .map(
                        ({ id, icon }) => `
                        <button type="button" class="ch-choice" data-boon="${id}">
                            <span class="ch-choice-icon">${icon}</span>
                            <span><b>${boons[id].name}</b><small>${boons[id].desc}</small></span>
                        </button>`,
                    )
                    .join("");
                openSheet(
                    `<h2>${pick.heading(challenge.season + 1)}</h2>`,
                    `<p class="ch-tally">
                        <span class="${last.oracleMet ? "met" : "missed"}">${last.oracleMet ? pick.goalMet(ORACLE_MANA) : pick.goalMissed}</span>
                        <span>${pick.score(last.score)}</span>
                    </p>
                    <div class="ch-forecast">
                        <small>${pick.next(seasonNames[next % SEASONS_IN_YEAR])}</small>
                        ${omens}
                    </div>
                    <h3>${pick.choose}</h3>
                    ${offers}`,
                );
                onEach("boon", (id) => callbacks.onBoon(id as BoonId));
            });
        },

        showResult(challenge, isBest) {
            present(() => {
                const { challenge: say, kinds } = words();
                const { result } = say;
                const extinct = challenge.extinctSpecies();
                const won = challenge.phase === "won";
                const headline = extinct ? result.lost(kinds[extinct]) : result.won;
                const why = extinct
                    ? `<p>${result.why(challenge.season + 1, causeSummary(challenge.world.deathCauses[extinct]))}</p>`
                    : "";
                const share = Math.round(challenge.averageBalance * 100);
                const goals = [
                    [true, result.starWin],
                    [challenge.oraclesMet >= STAR_ORACLES, result.starGoals(STAR_ORACLES, challenge.oraclesMet)],
                    [challenge.averageBalance >= STAR_BALANCE, result.starBalance(STAR_BALANCE * 100, share)],
                ].map(([met, line]) => `<li class="${met ? "met" : "missed"}">★ ${line}</li>`);
                const stars = won ? `<div class="ch-stars">${starText(challenge.stars)}</div>` : "";
                const goalList = won ? `<ul class="ch-goals">${goals.join("")}</ul>` : "";
                openSheet(
                    `<h2>${headline}</h2>`,
                    `${stars}
                    ${why}
                    ${goalList}
                    <p class="ch-score"><b>${challenge.score}</b> ${result.score}${isBest ? result.newBest : ""}</p>
                    <button type="button" class="ch-primary" data-again="1">${result.again}</button>
                    <button type="button" class="ch-link" data-menu="1">${result.menu}</button>`,
                );
                onEach("again", () => callbacks.onStart(challenge.difficulty.id));
                onEach("menu", () => callbacks.onMenu());
            });
        },

        hideSheet() {
            sheet.hidden = true;
        },

        toast(text) {
            toastEl.textContent = text;
            toastEl.style.top = `${top.offsetHeight + 8}px`;
            toastEl.hidden = false;
            window.clearTimeout(toastTimer);
            toastTimer = window.setTimeout(() => {
                toastEl.hidden = true;
            }, TOAST_MS);
        },

        refuse(power) {
            const button = powerEls.get(power);
            button?.classList.remove("shake");
            // Measuring the button restarts the animation on a repeat tap.
            button?.getBoundingClientRect();
            button?.classList.add("shake");
        },

        dispose() {
            stopFollowing();
            unwire();
        },
    };
}
