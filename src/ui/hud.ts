import { explains, localize, onLanguageChange, says, titled, words } from "../i18n";
import type { ReplayFrame } from "../observe/replay";
import { seasonAbundanceAt } from "../sim/world";
import type { World, TurnRecord } from "../sim/world";
import type { SpeciesKind } from "../sim/types";

export interface Hud {
    /** Pass a replay frame while scrubbing so the HUD follows the historical tick. */
    update(world: World, paused: boolean, replay?: ReplayFrame): void;
}

const CHART_WIDTH = 180;
const CHART_HEIGHT = 40;
const CHART_SPAN = 80; // how many recent turns the chart shows

const HERB_COLOR = "#d7f05a";
const CARN_COLOR = "#ff7b6b";
const PLANT_COLOR = "#57c26e";
const SEASON_COLOR = "#e6b45a";
const DEPTH_COLOR = "#8fd6ff";
const DEEPEST_COLOR = "#5c9fd6";
const KIN_COLOR = "#e08fb0";

/**
 * Population stat for kin feeding: of all the corpses carnivores have eaten,
 * how many were blood kin of the eater. Kin can only ever arrive as carrion —
 * a carnivore's relatives are carnivores too, and it only hunts herbivores —
 * so this is the rate at which a lineage recycles its own dead.
 *
 * The two directions are named because they come out very lopsided: a dead
 * parent is lying where its offspring still stands, while a dead offspring has
 * usually wandered off, so in practice the forebear side carries almost all of
 * it. Showing one blended number would hide that.
 */
function formatKinSides(
    kinMeals: number,
    kinAncestorMeals: number,
    kinDescendantMeals: number,
): string {
    if (kinMeals <= 0 || kinAncestorMeals + kinDescendantMeals !== kinMeals) {
        return "";
    }
    return words().hud.kinSides(kinAncestorMeals, kinDescendantMeals);
}

export function kinStatText(
    carrionMeals: number,
    kinMeals: number,
    kinAncestorMeals = 0,
    kinDescendantMeals = 0,
): string {
    if (carrionMeals <= 0) return words().hud.kinNone;
    const pct = Math.round((kinMeals / carrionMeals) * 100);
    // Only break the total down when the two sides actually account for it.
    // A caller that passes no split (both zero with meals on the books) gets
    // no claim rather than an invented "all forebears".
    const sides = formatKinSides(kinMeals, kinAncestorMeals, kinDescendantMeals);
    return words().hud.kin(kinMeals, pct, sides);
}

/** What the game-over veil says, and whether it belongs on screen at all. */
export interface GameOverVeil {
    hidden: boolean;
    /** Which species died out. Empty while hidden. */
    title: string;
    sub: string;
}

/**
 * Derive the game-over veil from the run's state.
 *
 * Deliberately derived rather than toggled on the way up: `hidden` comes back
 * true for a live run, so a finished run's veil cannot survive into the next
 * one. It used to be shown when a run ended and never taken down again, which
 * meant pressing R to start over left the previous run's numbers covering the
 * middle of the screen for good.
 */
export function gameOverVeil(
    over: SpeciesKind | null,
    tick: number,
    intervened = false,
): GameOverVeil {
    if (over === null) return { hidden: true, title: "", sub: "" };
    const { hud, kinds } = words();
    return {
        hidden: false,
        title: hud.overTitle(kinds[over]),
        sub: hud.overSub(tick.toLocaleString("en-US"), intervened),
    };
}

/**
 * The scale the two ancestry-depth lines share: the deepest reading in the
 * window. Sharing it is the point — each line scaled to its own maximum would
 * render the mean and the deepest on top of each other, and the gap between
 * them (how much of the population sits near the deep end versus the tail) is
 * the thing worth seeing. Never zero, so the division is always safe.
 */
export function depthScale(records: TurnRecord[]): number {
    let max = 0;
    for (const r of records.slice(-CHART_SPAN)) max = Math.max(max, r.livingMaxDepth);
    return Math.max(1, max);
}

/**
 * SVG polyline points for a series of the last N records, scaled to 0..max.
 * Pass `fixedMax` to pin the scale instead of scaling to the series' own max
 * (used by the season curve, whose 0..1 range should fill the chart).
 */
function seriesPoints(
    records: TurnRecord[],
    pick: (r: TurnRecord) => number,
    fixedMax?: number,
): string {
    const recent = records.slice(-CHART_SPAN);
    if (recent.length === 0) return "";
    let max = fixedMax ?? 1;
    if (fixedMax === undefined) {
        for (const record of recent) max = Math.max(max, pick(record));
    }
    const step = CHART_WIDTH / (CHART_SPAN - 1);
    const base = recent.length < CHART_SPAN ? CHART_SPAN - recent.length : 0;
    return recent
        .map((record, index) => {
            const x = (base + index) * step;
            const y = CHART_HEIGHT - (pick(record) / max) * (CHART_HEIGHT - 4) - 2;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(" ");
}
interface HudCounts {
    turn: number;
    tick: number;
    herb: number;
    carn: number;
    plantCount: number;
    abundance: number | null;
}

function resolveHudCounts(world: World, replay?: ReplayFrame): HudCounts {
    if (replay) {
        return {
            turn: replay.turn,
            tick: replay.tick,
            herb: replay.populations.herbivore,
            carn: replay.populations.carnivore,
            plantCount: replay.populations.plants,
            abundance: replay.seasonAbundance,
        };
    }
    const seasonLen = world.config.plantSeasonLength ?? 0;
    const livingPlants = world.plants.filter((plantItem) => plantItem.alive).length;
    return {
        turn: world.turn,
        tick: world.tick,
        herb: world.populationOf("herbivore"),
        carn: world.populationOf("carnivore"),
        plantCount: livingPlants,
        abundance: seasonLen > 0 ? world.seasonAbundance : null,
    };
}

/** How grass is growing right now, in one word instead of a percentage. */
function paceText(abundance: number | null): string {
    if (abundance === null) return "";
    const { paces } = words().hud;
    if (abundance >= 2 / 3) return paces.fast;
    return abundance >= 1 / 3 ? paces.normal : paces.slow;
}

interface LineageLegendElements {
    depth: Element;
    deepest: Element;
    kin: Element;
    near: Element;
}

function speciesMeta(record: TurnRecord, kind: SpeciesKind): string {
    const energy = Math.round(record.avgEnergy[kind]);
    const generation = Math.round(record.avgGeneration[kind]);
    return words().hud.speciesMeta(energy, generation, record.births[kind], record.deaths[kind]);
}

function updateMetrics(
    record: TurnRecord | undefined,
    barHerbEl: HTMLElement,
    barCarnEl: HTMLElement,
    metaHerbEl: Element,
    metaCarnEl: Element,
    kinEl: Element,
    lineageLeg: LineageLegendElements,
): void {
    if (!record) return;
    barHerbEl.style.width = `${Math.min(100, record.avgEnergy.herbivore).toFixed(0)}%`;
    barCarnEl.style.width = `${Math.min(100, record.avgEnergy.carnivore).toFixed(0)}%`;
    metaHerbEl.textContent = speciesMeta(record, "herbivore");
    metaCarnEl.textContent = speciesMeta(record, "carnivore");
    kinEl.textContent = kinStatText(
        record.carrionMeals,
        record.kinMeals,
        record.kinAncestorMeals,
        record.kinDescendantMeals,
    );
    lineageLeg.depth.textContent = String(Math.round(record.livingMeanDepth));
    lineageLeg.deepest.textContent = String(Math.round(record.livingMaxDepth));
    lineageLeg.kin.textContent = `${Math.round(record.kinDensity * 100)}%`;
    lineageLeg.near.textContent = words().hud.kinNearest(record.meanNearestKin.toFixed(1));
}

export function updateStateBanner(
    world: { gameOver: SpeciesKind | null; tick: number; intervened?: boolean },
    paused: boolean,
    stateEl: Element,
    overEl: HTMLElement,
    overTitleEl: Element,
    overSubEl: Element,
): void {
    const veil = gameOverVeil(world.gameOver, world.tick, world.intervened);
    overEl.hidden = veil.hidden;
    overEl.style.display = veil.hidden ? "none" : "";
    if (!veil.hidden) {
        stateEl.textContent = words().hud.ended;
        stateEl.className = "hud-state dead";
        overTitleEl.textContent = veil.title;
        overSubEl.innerHTML = veil.sub;
        return;
    }
    overTitleEl.textContent = "";
    overSubEl.innerHTML = "";
    if (paused) {
        stateEl.textContent = words().hud.paused;
        stateEl.className = "hud-state paused";
    } else {
        stateEl.textContent = words().hud.running;
        stateEl.className = "hud-state live";
    }
}

interface SparklineElements {
    herb: Element;
    carn: Element;
    plant: Element;
    season: Element;
    depth: Element;
    deepest: Element;
    kin: Element;
}

function updateSparklines(
    records: TurnRecord[],
    seasonLen: number,
    seasonDepth: number,
    lines: SparklineElements,
): void {
    if (records.length <= 1) return;
    lines.herb.setAttribute("points", seriesPoints(records, (rec) => rec.populations.herbivore));
    lines.carn.setAttribute("points", seriesPoints(records, (rec) => rec.populations.carnivore));
    lines.plant.setAttribute("points", seriesPoints(records, (rec) => rec.plantCount));
    if (seasonLen > 0) {
        lines.season.setAttribute(
            "points",
            seriesPoints(records, (rec) => seasonAbundanceAt(rec.tick, seasonLen, seasonDepth), 1),
        );
    } else {
        lines.season.setAttribute("points", "");
    }
    const depth = depthScale(records);
    lines.depth.setAttribute("points", seriesPoints(records, (rec) => rec.livingMeanDepth, depth));
    lines.deepest.setAttribute("points", seriesPoints(records, (rec) => rec.livingMaxDepth, depth));
    lines.kin.setAttribute("points", seriesPoints(records, (rec) => rec.kinDensity, 1));
}

/** `onRestart` drives the button on the game-over veil: a phone has no R key. */
export function createHud(container: HTMLElement, onRestart?: () => void): Hud {
    const el = document.createElement("div");
    el.id = "hud";
    el.innerHTML = `
        <div class="hud-head">
            <span class="hud-title" ${says("title")}></span>
            <div class="hud-badges">
                <span class="hud-badge natural" id="hud-mode-badge"></span>
                <span class="hud-state" id="hud-state"></span>
            </div>
        </div>
        <div class="hud-turn" id="hud-turn" ${explains("clock")}></div>

        <div class="hud-species">
            <div class="hud-card" id="card-herb">
                <div class="hud-card-head">
                    <span class="dot herb"></span><span ${says("kinds.herbivore")}></span>
                    <span class="hud-pop-num" id="pop-herb">0</span>
                </div>
                <div class="bar"><i id="bar-herb"></i></div>
                <div class="hud-meta" id="meta-herb" ${explains("species")}>—</div>
            </div>
            <div class="hud-card" id="card-carn">
                <div class="hud-card-head">
                    <span class="dot carn"></span><span ${says("kinds.carnivore")}></span>
                    <span class="hud-pop-num" id="pop-carn">0</span>
                </div>
                <div class="bar"><i id="bar-carn"></i></div>
                <div class="hud-meta" id="meta-carn" ${explains("species")}>—</div>
            </div>
        </div>

        <div class="hud-stat" id="hud-god">
            <span id="god-rescues" ${explains("rescue")}></span>
            <button type="button" id="god-info" ${titled("hud.socialTitle")}></button>
            <button type="button" id="god-export-btn" ${titled("hud.downloadTitle")} ${says("hud.download")}></button>
        </div>

        <div class="hud-chart">
            <div class="hud-chart-tabs">
                <button type="button" id="tab-pop" class="on" ${says("hud.tabCounts")}></button>
                <button type="button" id="tab-lineage" ${says("hud.tabFamily")}></button>
            </div>
            <div class="hud-chart-legend" id="legend-pop">
                <span class="key"><i style="background:${HERB_COLOR}"></i><span ${says("kinds.herbivore")}></span></span>
                <span class="key"><i style="background:${CARN_COLOR}"></i><span ${says("kinds.carnivore")}></span></span>
                <span class="key"><i style="background:${PLANT_COLOR}"></i><span ${says("hud.grass")}></span></span>
                <span class="key"><i style="background:${SEASON_COLOR}"></i><span ${says("hud.season")}></span></span>
            </div>
            <div class="hud-chart-legend" id="legend-lineage" ${explains("family")}>
                <span class="key"><i style="background:${DEPTH_COLOR}"></i><span ${says("hud.depthMean")}></span> <b id="leg-depth">0</b></span>
                <span class="key"><i style="background:${DEEPEST_COLOR}"></i><span ${says("hud.depthMost")}></span> <b id="leg-deepest">0</b></span>
                <span class="key"><i style="background:${KIN_COLOR}"></i><span ${says("hud.kinAlive")}></span> <b id="leg-kin">0%</b></span>
                <span class="key" id="leg-near"></span>
            </div>
            <div class="hud-stat" id="hud-kin" ${explains("kin")}>—</div>
            <svg viewBox="0 0 ${CHART_WIDTH} ${CHART_HEIGHT}" preserveAspectRatio="none">
                <g id="group-pop">
                    <polyline id="line-season" fill="none" stroke="${SEASON_COLOR}" stroke-width="1" stroke-dasharray="4 3" opacity="0.5" points=""/>
                    <polyline id="line-plant" fill="none" stroke="${PLANT_COLOR}" stroke-width="1" opacity="0.55" points=""/>
                    <polyline id="line-herb" fill="none" stroke="${HERB_COLOR}" stroke-width="1.5" points=""/>
                    <polyline id="line-carn" fill="none" stroke="${CARN_COLOR}" stroke-width="1.5" points=""/>
                </g>
                <g id="group-lineage">
                    <polyline id="line-kin" fill="none" stroke="${KIN_COLOR}" stroke-width="1" stroke-dasharray="4 3" opacity="0.8" points=""/>
                    <polyline id="line-deepest" fill="none" stroke="${DEEPEST_COLOR}" stroke-width="1" opacity="0.7" points=""/>
                    <polyline id="line-depth" fill="none" stroke="${DEPTH_COLOR}" stroke-width="1.5" points=""/>
                </g>
            </svg>
        </div>
        <button type="button" id="hud-toggle" aria-expanded="false"></button>
        <div class="hud-help" ${says("hud.keys")}></div>
    `;
    container.appendChild(el);

    const overEl = document.createElement("div");
    overEl.id = "hud-over";
    overEl.hidden = true;
    overEl.style.display = "none";
    overEl.innerHTML = `
        <div class="over-title" id="over-title"></div>
        <div class="over-sub" id="over-sub"></div>
        <button type="button" id="over-restart" ${says("hud.overRestart")}></button>
    `;
    container.appendChild(overEl);

    const queryHud = <T extends Element>(sel: string): T => {
        const found = el.querySelector<T>(sel);
        if (!found) throw new Error(`Missing HUD element: ${sel}`);
        return found;
    };
    // The game-over veil is a sibling of the HUD, so its own children are
    // queried within overEl — querying the HUD would return null and crash
    // the frame loop the moment a run ends.
    const queryOver = <T extends Element>(sel: string): T => {
        const found = overEl.querySelector<T>(sel);
        if (!found) throw new Error(`Missing HUD element: ${sel}`);
        return found;
    };
    const stateEl = queryHud("#hud-state");
    const modeBadgeEl = queryHud<HTMLElement>("#hud-mode-badge");
    const turnEl = queryHud("#hud-turn");
    const popHerbEl = queryHud("#pop-herb");
    const popCarnEl = queryHud("#pop-carn");
    const barHerbEl = queryHud<HTMLElement>("#bar-herb");
    const barCarnEl = queryHud<HTMLElement>("#bar-carn");
    const metaHerbEl = queryHud("#meta-herb");
    const metaCarnEl = queryHud("#meta-carn");
    const kinEl = queryHud<HTMLElement>("#hud-kin");
    const rescuesEl = queryHud("#god-rescues");
    const godInfoEl = queryHud("#god-info");
    const godExportBtn = queryHud<HTMLButtonElement>("#god-export-btn");
    const tabPopEl = queryHud<HTMLElement>("#tab-pop");
    const tabLineageEl = queryHud<HTMLElement>("#tab-lineage");
    const legendPopEl = queryHud<HTMLElement>("#legend-pop");
    const legendLineageEl = queryHud<HTMLElement>("#legend-lineage");
    const groupPopEl = queryHud<SVGGElement>("#group-pop");
    const groupLineageEl = queryHud<SVGGElement>("#group-lineage");
    const legDepthEl = queryHud("#leg-depth");
    const legDeepestEl = queryHud("#leg-deepest");
    const legKinEl = queryHud("#leg-kin");
    const legNearEl = queryHud("#leg-near");
    const lineDepthEl = queryHud("#line-depth");
    const lineDeepestEl = queryHud("#line-deepest");
    const lineKinEl = queryHud("#line-kin");
    const lineHerbEl = queryHud("#line-herb");
    const lineCarnEl = queryHud("#line-carn");
    const linePlantEl = queryHud("#line-plant");
    const lineSeasonEl = queryHud("#line-season");
    const overTitleEl = queryOver("#over-title");
    const overSubEl = queryOver("#over-sub");

    let activeWorld: World | null = null;
    localize(el);
    localize(overEl);

    queryOver<HTMLButtonElement>("#over-restart").addEventListener("click", () => onRestart?.());

    // On a phone the panel starts as one line of counts and opens on request;
    // on a wide screen everything is always out and CSS hides this button.
    const toggleEl = queryHud<HTMLButtonElement>("#hud-toggle");
    const labelToggle = (): void => {
        const open = el.classList.contains("open");
        toggleEl.textContent = open ? words().hud.fold : words().hud.open;
        toggleEl.setAttribute("aria-expanded", String(open));
    };
    toggleEl.addEventListener("click", () => {
        el.classList.toggle("open");
        labelToggle();
    });
    labelToggle();
    onLanguageChange(labelToggle);

    godInfoEl.addEventListener("click", () => {
        if (!activeWorld) return;
        const currentMode = activeWorld.config.socialMode ?? "solitary";
        const nextMode = currentMode === "pack" ? "solitary" : "pack";
        activeWorld.setSocialMode(nextMode);
    });

    godExportBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (!activeWorld?.godAgent) return;
        const mem = activeWorld.godAgent.exportMemory();
        const blob = new Blob([JSON.stringify(mem, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `god-memory-${Date.now()}.json`;
        anchor.click();
        URL.revokeObjectURL(url);
    });

    // Two views rather than more lines on one chart: ancestry depth is a
    // different scale from population, and six series in a 180-pixel box would
    // be unreadable. SVG groups need style.display, since `hidden` is an HTML
    // attribute and does nothing to a <g>.
    let lineageView = false;
    const applyView = (): void => {
        // style.display rather than the `hidden` attribute: `hidden` is only a
        // UA-stylesheet `display: none` and loses to `#hud .hud-chart-legend`,
        // so both legends stayed on screen in either view.
        legendPopEl.style.display = lineageView ? "none" : "";
        legendLineageEl.style.display = lineageView ? "" : "none";
        kinEl.style.display = lineageView ? "" : "none";
        groupPopEl.style.display = lineageView ? "none" : "";
        groupLineageEl.style.display = lineageView ? "" : "none";
        tabPopEl.classList.toggle("on", !lineageView);
        tabLineageEl.classList.toggle("on", lineageView);
    };
    tabPopEl.addEventListener("click", () => {
        lineageView = false;
        applyView();
    });
    tabLineageEl.addEventListener("click", () => {
        lineageView = true;
        applyView();
    });
    applyView();

    return {
        update(world: World, paused: boolean, replay?: ReplayFrame): void {
            const records = replay
                ? world.records.filter((recordItem) => recordItem.tick <= replay.tick)
                : world.records;
            const counts = resolveHudCounts(world, replay);
            const step = counts.tick.toLocaleString("en-US");
            turnEl.textContent = words().hud.clock(step, counts.plantCount, paceText(counts.abundance));
            popHerbEl.textContent = String(counts.herb);
            popCarnEl.textContent = String(counts.carn);

            updateMetrics(records.at(-1), barHerbEl, barCarnEl, metaHerbEl, metaCarnEl, kinEl, {
                depth: legDepthEl,
                deepest: legDeepestEl,
                kin: legKinEl,
                near: legNearEl,
            });
            activeWorld = world;
            rescuesEl.textContent = rescueText(world);
            godInfoEl.textContent = socialText(world);
            modeBadgeEl.textContent = world.intervened
                ? words().hud.changed(world.interventions.length)
                : words().hud.natural;
            modeBadgeEl.className = `hud-badge ${world.intervened ? "intervened" : "natural"}`;
            updateStateBanner(world, paused, stateEl, overEl, overTitleEl, overSubEl);

            const seasonLen = world.config.plantSeasonLength ?? 0;
            const seasonDepth = world.config.plantSeasonDepth ?? 0.5;
            updateSparklines(records, seasonLen, seasonDepth, {
                herb: lineHerbEl,
                carn: lineCarnEl,
                plant: linePlantEl,
                season: lineSeasonEl,
                depth: lineDepthEl,
                deepest: lineDeepestEl,
                kin: lineKinEl,
            });
        },
    };
}

/** The GodAgent steps in by itself; this line is where the player can see it. */
export function rescueText(world: World): string {
    return world.godAgent ? words().hud.rescues(world.godAgent.history.length) : words().hud.noRescues;
}

export function socialText(world: World): string {
    const pack = world.config.socialMode === "pack";
    const percent = Math.round((world.config.socialCohesion ?? (pack ? 1 : 0)) * 100);
    return pack ? words().hud.pack(percent) : words().hud.solitary(percent);
}
