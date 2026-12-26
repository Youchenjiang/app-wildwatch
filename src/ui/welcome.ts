/**
 * Welcome screen: the one place a run's seeding is chosen.
 *
 * It is not a first-load splash but a picker that can be reopened. `重新投放`
 * (R) re-drops the animals with the settings already in force, and this screen
 * is how those settings change, so a run is never stuck with the era or the
 * reproduction mode it happened to start with.
 *
 * That is why the component returns a handle rather than hiding itself once:
 * the picker used to be shown at load, hidden on start and never seen again,
 * which left the mode frozen for the life of the page even though the overlay
 * was still sitting in the DOM with a mode card highlighted.
 */
import { localize, onLanguageChange, says, titled, words, type Messages } from "../i18n";
import { languageMenu, wireLanguageMenus } from "../i18n/language-menu";
import type { EraConfig } from "../sim/era";
import type { ReproductionMode } from "../sim/world";

/** The modes on offer; what each is called and means is in src/i18n. */
export const REPRODUCTION_MODES: readonly ReproductionMode[] = ["asexual", "sexual"];

export interface PickerSelection {
    era: EraConfig | undefined;
    mode: ReproductionMode;
}

/** What the picker should open on, given what is (or was last) running. */
export interface WelcomeCurrent {
    era?: EraConfig;
    reproduction?: ReproductionMode;
}

/**
 * Resolve the current run's settings into cards the picker can actually show.
 *
 * Both fall back rather than demand: a run seeded with no era has no card to
 * preselect, and a mode that a later change removed from the list (the mixed
 * mode was one) must not leave the picker with nothing selected. Matching the
 * era by name keeps this working across the config objects a restart makes.
 */
export function preselect(
    eras: ReadonlyArray<EraConfig>,
    current: WelcomeCurrent = {},
): PickerSelection {
    const era = eras.find((eraItem) => eraItem.name === current.era?.name) ?? eras[0];
    const mode = REPRODUCTION_MODES.find((known) => known === current.reproduction);
    return { era, mode: mode ?? REPRODUCTION_MODES[0] };
}

export interface Welcome {
    /** Open the picker, preselecting what is currently running. */
    show(current?: WelcomeCurrent): void;
    /** Close the picker without starting a new run. */
    close(): void;
    /** True while the picker is open and therefore owns the keyboard. */
    isOpen(): boolean;
}

export function createWelcome(
    container: HTMLElement,
    onStart: (era: EraConfig | undefined, reproduction: ReproductionMode) => void,
    eras: ReadonlyArray<EraConfig>,
    onChallenge?: () => void,
): Welcome {
    const el = document.createElement("div");
    el.id = "welcome";
    const modeCards = REPRODUCTION_MODES.map(
        (mode) => `
            <button class="mode-card" data-mode="${mode}" ${says(`welcome.reproduction.${mode}.label`)}></button>
        `,
    ).join("");
    const eraCards = eras
        .map(
            (eraItem) => `
            <button class="era-card" data-era="${eraItem.name}">
                <span class="era-swatch" style="background:#${eraItem.groundColor.toString(16).padStart(6, "0")}"></span>
                <span class="era-name" data-scene-name="${eraItem.name}"></span>
                <span class="era-desc" data-scene-desc="${eraItem.name}"></span>
            </button>
        `,
        )
        .join("");
    el.innerHTML = `
        <button type="button" id="welcome-close" class="welcome-close" ${titled("welcome.closeTitle")} hidden>✕</button>
        ${languageMenu()}
        <div class="welcome-icon">🧬</div>
        <div class="welcome-title" ${says("title")}></div>
        <button type="button" id="welcome-challenge"><span ${says("welcome.challenge")}></span><small ${says("welcome.challengeNote")}></small></button>
        <button type="button" id="welcome-observe" aria-expanded="false" ${says("welcome.observe")}></button>
        <div class="welcome-panel">
        <div class="welcome-sub" ${says("welcome.intro")}></div>
        <div class="era-picker">
            <div class="era-picker-label" ${says("welcome.sceneLabel")}></div>
            <div class="era-cards">${eraCards}</div>
        </div>
        <div class="era-picker">
            <div class="era-picker-label" ${says("welcome.reproductionLabel")}></div>
            <div class="mode-cards">${modeCards}</div>
            <div class="mode-desc" id="mode-desc"></div>
        </div>
        <div class="welcome-actions">
            <button type="button" id="welcome-cancel" class="welcome-cancel" ${says("welcome.cancel")} hidden></button>
            <button type="button" id="welcome-start" ${says("welcome.start")}></button>
        </div>
        <div class="welcome-keys" ${says("welcome.keys")}></div>
        </div>
    `;
    container.appendChild(el);

    let selectedEra: EraConfig | undefined = eras[0];
    let selectedMode: ReproductionMode = REPRODUCTION_MODES[0];
    let open = false;
    const modeDescEl = el.querySelector<HTMLElement>("#mode-desc");
    const modeButtons = el.querySelectorAll<HTMLButtonElement>(".mode-card");
    const cards = el.querySelectorAll<HTMLButtonElement>(".era-card");

    const showModeDesc = (): void => {
        if (!modeDescEl) return;
        modeDescEl.textContent = words().welcome.reproduction[selectedMode].desc;
    };
    /** Everything `localize` cannot reach by a path. */
    const translate = (): void => {
        for (const name of el.querySelectorAll<HTMLElement>("[data-scene-name]")) {
            name.textContent = sceneText(name.dataset["sceneName"]).name;
        }
        for (const desc of el.querySelectorAll<HTMLElement>("[data-scene-desc]")) {
            desc.textContent = sceneText(desc.dataset["sceneDesc"]).desc;
        }
        showModeDesc();
    };
    localize(el);
    translate();
    wireLanguageMenus(el);
    onLanguageChange(translate);
    /** Repaint both groups from the selection, so state and screen agree. */
    const render = (): void => {
        for (const button of modeButtons) {
            button.classList.toggle("on", button.dataset["mode"] === selectedMode);
        }
        for (const card of cards) {
            card.classList.toggle("era-selected", card.dataset["era"] === selectedEra?.name);
        }
        showModeDesc();
    };

    for (const button of modeButtons) {
        button.addEventListener("click", () => {
            const mode = button.dataset["mode"];
            if (mode) {
                selectedMode = mode as ReproductionMode;
                render();
            }
        });
    }
    for (const card of cards) {
        card.addEventListener("click", () => {
            const eraName = card.dataset["era"];
            if (eraName) {
                selectedEra = eras.find((eraItem) => eraItem.name === eraName) ?? eras[0];
                render();
            }
        });
    }

    /**
     * Enter or Space starts with the current selection. Registered only while
     * the picker is open: it used to be attached at construction and removed
     * only by dismissing itself, so clicking 開始觀察 left it listening, and the
     * next Space press — meant to pause the run — re-seeded the world instead.
     */
    let canDismiss = false;

    const dismiss = (event: KeyboardEvent): void => {
        if (event.key === "Escape") {
            if (canDismiss) {
                event.preventDefault();
                close();
            }
        } else if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            start();
        }
    };

    function start(): void {
        const era = selectedEra;
        const mode = selectedMode;
        close();
        onStart(era, mode);
    }

    function close(): void {
        el.hidden = true;
        open = false;
        window.removeEventListener("keydown", dismiss);
    }

    const startButton = el.querySelector<HTMLButtonElement>("#welcome-start");
    if (startButton) {
        startButton.addEventListener("click", () => start());
    }

    const challengeButton = el.querySelector<HTMLButtonElement>("#welcome-challenge");
    if (challengeButton) {
        challengeButton.hidden = onChallenge === undefined;
        challengeButton.addEventListener("click", () => {
            close();
            onChallenge?.();
        });
    }

    /**
     * On a phone the observer's choices are folded away, so the game is what
     * the first screen offers. On a wide screen both fit and CSS ignores this.
     */
    const observeButton = el.querySelector<HTMLButtonElement>("#welcome-observe");
    const setObserving = (observing: boolean): void => {
        el.classList.toggle("observing", observing);
        observeButton?.setAttribute?.("aria-expanded", String(observing));
    };
    observeButton?.addEventListener("click", () => setObserving(!el.classList.contains("observing")));

    const closeButton = el.querySelector<HTMLButtonElement>("#welcome-close");
    if (closeButton) {
        closeButton.addEventListener("click", () => close());
    }

    const cancelButton = el.querySelector<HTMLButtonElement>("#welcome-cancel");
    if (cancelButton) {
        cancelButton.addEventListener("click", () => close());
    }

    return {
        show(current: WelcomeCurrent = {}): void {
            const pick = preselect(eras, current);
            selectedEra = pick.era;
            selectedMode = pick.mode;
            render();
            canDismiss = current.era !== undefined || current.reproduction !== undefined;
            if (closeButton) closeButton.hidden = !canDismiss;
            if (cancelButton) cancelButton.hidden = !canDismiss;
            // Reopened from a run, the settings are what the player came for.
            setObserving(canDismiss);
            el.hidden = false;
            open = true;
            // Remove first so a second show() cannot stack listeners.
            window.removeEventListener("keydown", dismiss);
            window.addEventListener("keydown", dismiss);
        },
        close(): void {
            close();
        },
        isOpen(): boolean {
            return open;
        },
    };
}

/** Eras are named in English in the code; a new one shows that until it has words. */
function sceneText(era = ""): Messages["welcome"]["scenes"][string] {
    return words().welcome.scenes[era] ?? { name: era, desc: "" };
}
