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
    POWERS,
    POWER_IDS,
    SEASON_COUNT,
    SEASON_TICKS,
    type BoonId,
    type Challenge,
    type DifficultyId,
    type PowerId,
} from "../sim/challenge";
import type { SpeciesKind } from "../sim/types";
import { KIND_NAMES, advise, causeSummary } from "./advice";
import { loadBest } from "./records";

export interface ChallengeUiCallbacks {
    onStart(difficulty: DifficultyId): void;
    onBoon(id: BoonId): void;
    onPower(id: PowerId): void;
    onPauseToggle(): void;
    onSpeedToggle(): void;
    onSoundToggle(): void;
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
    showPick(challenge: Challenge): void;
    showResult(challenge: Challenge, isBest: boolean): void;
    hideSheet(): void;
    /** A short message over the map; the newest one wins. */
    toast(text: string): void;
    /** Shake a power that cannot be paid for. */
    refuse(power: PowerId): void;
}

/** Counts at the right end of each population gauge. */
const GAUGE_MAX: Record<SpeciesKind, number> = { herbivore: 130, carnivore: 36 };
const TOAST_MS = 1800;

function gauge(kind: SpeciesKind): string {
    const [low, high] = BALANCE_BAND[kind];
    const max = GAUGE_MAX[kind];
    return `
        <div class="ch-species" id="ch-${kind}">
            <span class="ch-kind">${KIND_NAMES[kind]}</span>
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
        <button type="button" class="ch-power" id="ch-power-${id}" title="${power.hint}">
            <span class="ch-power-icon">${power.icon}</span>
            <span class="ch-power-name">${power.name}</span>
            <span class="ch-power-cost" id="ch-cost-${id}">${power.cost}</span>
        </button>`;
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
                    <span class="ch-omen" id="ch-omen"></span>
                </div>
                <span class="ch-buttons">
                    <button type="button" id="ch-sound" aria-label="音效">🔊</button>
                    <button type="button" id="ch-speed" aria-label="切換速度">1×</button>
                    <button type="button" id="ch-pause" aria-label="暫停或繼續">⏸\uFE0E</button>
                    <button type="button" id="ch-exit" aria-label="離開挑戰">✕</button>
                </span>
            </div>
            <div class="ch-progress"><i id="ch-progress"></i></div>
            <div class="ch-row ch-populations">${gauge("herbivore")}${gauge("carnivore")}</div>
            <div class="ch-oracle">神諭：<span id="ch-oracle"></span> <b id="ch-oracle-now"></b></div>
        </header>
        <div class="ch-toast" id="ch-toast" role="status" hidden></div>
        <footer class="ch-bottom" id="ch-bottom">
            <div class="ch-advice" id="ch-advice"></div>
            <div class="ch-mana"><i id="ch-mana"></i><span id="ch-mana-text"></span></div>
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
    find("ch-exit").addEventListener("click", () => callbacks.onMenu());

    const openSheet = (html: string): void => {
        card.innerHTML = html;
        sheet.hidden = false;
        card.scrollTop = 0;
    };
    /** Wire every button in the open sheet that carries `data-<name>`. */
    const onEach = (name: string, run: (value: string) => void): void => {
        for (const button of card.querySelectorAll<HTMLButtonElement>(`[data-${name}]`)) {
            button.addEventListener("click", () => run(button.dataset[name] ?? ""));
        }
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

        update(challenge, { armed, paused, fast, muted }) {
            seasonEl.textContent = `${challenge.seasonName()} ${challenge.season + 1}/${SEASON_COUNT}`;
            omenEl.textContent = challenge.currentOmens.map((omen) => `${omen.icon}${omen.name}`).join(" ");
            progressEl.style.width = `${(challenge.seasonTick / SEASON_TICKS) * 100}%`;
            updateSpecies(challenge, "herbivore");
            updateSpecies(challenge, "carnivore");
            oracleEl.textContent = challenge.oracle.text;
            oracleNowEl.textContent = challenge.oracle.progress(challenge);
            oracleNowEl.classList.toggle("met", challenge.oracle.met(challenge));

            const advice = advise(challenge);
            adviceEl.textContent = advice.text;
            adviceEl.classList.toggle("urgent", advice.urgent);

            manaEl.style.width = `${(challenge.mana / challenge.maxMana) * 100}%`;
            const boosted = challenge.isBalanced("herbivore") && challenge.isBalanced("carnivore");
            manaTextEl.textContent = `神力 ${Math.floor(challenge.mana)} / ${challenge.maxMana}${boosted ? "・平衡加速中" : ""}`;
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
            soundEl.textContent = muted ? "🔇" : "🔊";
            soundEl.setAttribute("aria-pressed", String(!muted));
        },

        showMenu(selected) {
            const best = loadBest();
            const choices = Object.values(DIFFICULTIES)
                .map((difficulty) => {
                    const record = best[difficulty.id];
                    const swatch = difficulty.era.groundColor.toString(16).padStart(6, "0");
                    return `
                        <button type="button" class="ch-choice${difficulty.id === selected ? " last" : ""}" data-difficulty="${difficulty.id}">
                            <span class="ch-choice-icon" style="background:#${swatch}"></span>
                            <span><b>${difficulty.name}・${difficulty.label}</b>
                            <small>${difficulty.asks}</small>
                            <small class="ch-record">${record ? `最佳 ${starText(record.stars)} ${record.score} 分` : "還沒通關"}</small></span>
                            <span class="ch-go">開始</span>
                        </button>`;
                })
                .join("");
            openSheet(`
                <h2>你是老天爺</h2>
                <p>讓<em>草食</em>和<strong>肉食</strong>都活過 8 季。任何一種滅絕，這局就輸了。</p>
                <ul class="ch-how">
                    <li><b>施法：</b>選一種神力，點地圖上的位置</li>
                    <li><b>平衡：</b>兩種數量都在綠色區間，神力恢復更快</li>
                    <li><b>季末：</b>先看下一季的天象，再從三種祝福選一種</li>
                </ul>
                ${choices}
                <button type="button" class="ch-link" data-exit="1">回到觀察模式</button>
            `);
            onEach("difficulty", (id) => callbacks.onStart(id as DifficultyId));
            onEach("exit", () => callbacks.onExit());
        },

        showPick(challenge) {
            const last = challenge.results[challenge.results.length - 1];
            const omens = challenge.omensOf(challenge.season + 1);
            const offers = challenge.offers
                .map(
                    (boon) => `
                        <button type="button" class="ch-choice" data-boon="${boon.id}">
                            <span class="ch-choice-icon">${boon.icon}</span>
                            <span><b>${boon.name}</b><small>${boon.desc}</small></span>
                        </button>`,
                )
                .join("");
            openSheet(`
                <h2>${challenge.seasonName()}平安度過</h2>
                <p class="ch-tally">
                    <span class="${last.oracleMet ? "met" : "missed"}">${last.oracleMet ? "✓ 神諭達成，神力 +3" : "✗ 神諭未達成"}</span>
                    <span>平衡 ${Math.round(last.balance * 100)}%</span>
                    <span>+${last.score} 分</span>
                </p>
                <div class="ch-forecast">
                    <small>下一季 ${challenge.seasonName(challenge.season + 1)}</small>
                    ${omens.map((omen) => `<p><b>${omen.icon} ${omen.name}</b> ${omen.desc}。${omen.tip}。</p>`).join("")}
                </div>
                <h3>選一種祝福</h3>
                ${offers}
            `);
            onEach("boon", (id) => callbacks.onBoon(id as BoonId));
        },

        showResult(challenge, isBest) {
            const extinct = challenge.extinctSpecies();
            const won = challenge.phase === "won";
            const headline = won ? "生態撐過兩年" : `${extinct ? KIND_NAMES[extinct] : ""}滅絕了`;
            const why = extinct
                ? `撐到${challenge.seasonName()}（第 ${challenge.season + 1} 季）。牠們大多是${causeSummary(challenge.world.deathCauses[extinct])}。`
                : `草食 ${challenge.population("herbivore")} 隻、肉食 ${challenge.population("carnivore")} 隻活了下來。`;
            const goals = won
                ? `<ul class="ch-goals">
                    <li class="met">★ 兩種動物都活過 8 季</li>
                    <li class="${challenge.oraclesMet >= 5 ? "met" : "missed"}">★ 達成 5 個神諭（${challenge.oraclesMet}）</li>
                    <li class="${challenge.averageBalance >= 0.65 ? "met" : "missed"}">★ 平均平衡 65%（${Math.round(challenge.averageBalance * 100)}%）</li>
                </ul>`
                : "";
            openSheet(`
                <h2>${headline}</h2>
                ${won ? `<div class="ch-stars">${starText(challenge.stars)}</div>` : ""}
                <p>${why}</p>
                ${goals}
                <p class="ch-score"><b>${challenge.score}</b> 分${isBest ? "・新紀錄" : ""}</p>
                <button type="button" class="ch-primary" data-again="1">再玩一局</button>
                <button type="button" class="ch-link" data-menu="1">換難度</button>
            `);
            onEach("again", () => callbacks.onStart(challenge.difficulty.id));
            onEach("menu", () => callbacks.onMenu());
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
    };
}
