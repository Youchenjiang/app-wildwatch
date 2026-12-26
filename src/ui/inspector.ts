import { words } from "../i18n";
import type { Entity } from "../sim/entity";
import { cosineSimilarity } from "../sim/memory";
import type { Meal } from "../sim/meals";
import type { Carrion, Plant, World } from "../sim/world";

const MEMORY_ROWS = 8;
const MEAL_ROWS = 6;

interface MemoryRow {
    similarity: number;
    actionHint: number;
    reward: number;
    ago: number;
}

/**
 * Selected-subject inspector card. Reads a live entity each frame; during
 * replay it shows the last live snapshot (frozen) and says so. The memory
 * panel lists the entity's most recent episodic traces with their similarity
 * to the current senses, so you can watch lifelong learning as it happens; the
 * meal panel lists what it has actually eaten, so you can see whether that
 * learning is producing a grazer, a hunter or a scavenger.
 *
 * A tuft can be selected the same way (the sim gives animals and plants one id
 * space), and its card answers what a tuft is in this model: how many bites it
 * has left, what one bite is worth, how long it has stood, and how it got here.
 */
export interface EntityInspector {
    show(id: number): void;
    hide(): void;
    /** Refresh against the live world; pass null during replay to freeze. */
    update(world: World | null): void;
    selectedId(): number | null;
}

export function createInspector(container: HTMLElement): EntityInspector {
    const card = document.createElement("div");
    card.id = "inspector";
    card.hidden = true;
    container.appendChild(card);
    // The card is redrawn every frame, so the close button a finger pressed is
    // gone by the time it lifts and no click ever happens. The card itself
    // stays, and hears the press.
    card.addEventListener("pointerdown", (event) => {
        if (!(event.target instanceof Element)) return;
        if (event.target.closest("#insp-close")) cardOwner().hide();
        else if (event.target.closest("#insp-more")) card.classList.toggle("open");
    });

    let current: number | null = null;
    let cached: Entity | null = null;
    let cachedRows: MemoryRow[] = [];
    let cachedMeals: Meal[] = [];
    let cachedPlant: Plant | null = null;

    function memoryRows(e: Entity, world: World): MemoryRow[] {
        const inputs = world.inputsFor(e);
        return e.memory.recent(MEMORY_ROWS).map((ep) => ({
            similarity: cosineSimilarity(inputs, ep.feature),
            actionHint: ep.actionHint,
            reward: ep.reward,
            ago: e.age - ep.age,
        }));
    }

    function createInspectorHead(e: Entity, kindName: string, onClose: () => void): HTMLElement {
        const head = document.createElement("div");
        head.className = "insp-head";
        const dot = document.createElement("span");
        dot.className = `dot ${e.species.kind === "herbivore" ? "herb" : "carn"}`;
        const titleSpan = document.createElement("span");
        titleSpan.textContent = `${kindName} #${e.id}`;
        const closeBtn = document.createElement("button");
        closeBtn.id = "insp-close";
        closeBtn.title = words().close;
        closeBtn.textContent = "✕";
        closeBtn.addEventListener("click", onClose);
        // On a phone the card opens with the vital signs; the rest is one tap away.
        const moreBtn = document.createElement("button");
        moreBtn.id = "insp-more";
        moreBtn.textContent = card.classList.contains("open") ? words().hud.fold : words().hud.open;
        head.append(dot, titleSpan, moreBtn, closeBtn);
        return head;
    }

    function createInspectorRows(e: Entity, frozenNow: boolean): HTMLElement {
        const s = e.species;
        const say = words().inspector;
        const rowsEl = document.createElement("div");
        rowsEl.className = "insp-rows";
        const addRow = (label: string, val: string, className = "") => {
            const rowDiv = document.createElement("div");
            rowDiv.className = className;
            const lblSpan = document.createElement("span");
            lblSpan.textContent = label;
            const valB = document.createElement("b");
            valB.textContent = val;
            rowDiv.append(lblSpan, valB);
            rowsEl.appendChild(rowDiv);
        };
        addRow(say.energy, `${Math.round(e.energy)} / ${s.maxEnergy}`);
        addRow(say.age, say.ofSteps(e.age, s.maxAge));
        addRow(say.meals, `${e.foodEaten}`);
        addRow(say.cooldown, say.steps(e.reproduceCooldown));
        addRow(say.generation, `${e.generation}`, "insp-extra");
        addRow(say.fitness, `${e.fitness.toFixed(0)}`, "insp-extra");
        addRow(say.speed, `${s.speed}`, "insp-extra");
        addRow(say.sight, `${s.senseRange}`, "insp-extra");
        addRow(say.memories, `${e.memory.size()}`, "insp-extra");
        if (e.isJuvenile) {
            const juvDiv = document.createElement("div");
            const lblSpan = document.createElement("span");
            lblSpan.textContent = say.state;
            const juvB = document.createElement("b");
            juvB.style.color = "#64b5f6";
            juvB.textContent = say.young(e.motherId ?? "?");
            juvDiv.append(lblSpan, juvB);
            rowsEl.appendChild(juvDiv);
        }
        if (frozenNow) {
            const frozenDiv = document.createElement("div");
            frozenDiv.className = "insp-frozen";
            frozenDiv.textContent = say.gone;
            rowsEl.appendChild(frozenDiv);
        }
        return rowsEl;
    }

    function createMemorySection(rows: MemoryRow[]): HTMLElement[] {
        const say = words().inspector;
        const memTitle = document.createElement("div");
        memTitle.className = "insp-mem-title";
        memTitle.textContent = say.memoryTitle(rows.length);

        if (rows.length === 0) {
            const emptyEl = document.createElement("div");
            emptyEl.className = "insp-mem-empty";
            emptyEl.textContent = say.memoryNone;
            return [memTitle, emptyEl];
        }

        const memEl = document.createElement("div");
        memEl.className = "insp-mem";
        const memHead = document.createElement("div");
        memHead.className = "insp-mem-head";
        say.memoryHead.forEach((text) => {
            const sp = document.createElement("span");
            sp.textContent = text;
            memHead.appendChild(sp);
        });
        memEl.appendChild(memHead);
        for (const r of rows) {
            const memRow = document.createElement("div");
            memRow.className = "insp-mem-row";
            const simI = document.createElement("i");
            simI.style.color = simColor(r.similarity);
            simI.textContent = `${Math.round(Math.max(0, r.similarity) * 100)}%`;
            const steerSpan = document.createElement("span");
            steerSpan.textContent = formatSteer(r.actionHint);
            const rewB = document.createElement("b");
            rewB.textContent = `+${r.reward.toFixed(0)}`;
            const agoEm = document.createElement("em");
            agoEm.textContent = say.ago(r.ago);
            memRow.append(simI, steerSpan, rewB, agoEm);
            memEl.appendChild(memRow);
        }
        return [memTitle, memEl];
    }

    function createMealsSection(
        e: Entity,
        meals: Meal[],
        counts: { plant: number; prey: number; carrion: number },
        kin: number,
    ): HTMLElement[] {
        const say = words().inspector;
        const mealTitle = document.createElement("div");
        mealTitle.className = "insp-mem-title";
        mealTitle.textContent = say.mealTitle(meals.length);
        const mealSum = document.createElement("span");
        mealSum.className = "insp-meal-sum";
        mealSum.textContent = say.mealSum(counts.plant, counts.prey, counts.carrion);
        if (kin > 0) {
            const kinB = document.createElement("b");
            kinB.className = "meal-kin";
            kinB.textContent = say.mealKin(kin);
            mealSum.append(" · ", kinB);
        }
        mealTitle.appendChild(mealSum);

        if (meals.length === 0) {
            const emptyEl = document.createElement("div");
            emptyEl.className = "insp-mem-empty";
            emptyEl.textContent = say.mealNone;
            return [mealTitle, emptyEl];
        }

        const mealsEl = document.createElement("div");
        mealsEl.className = "insp-mem insp-meals";
        const mealsHead = document.createElement("div");
        mealsHead.className = "insp-mem-head";
        say.mealHead.forEach((text) => {
            const sp = document.createElement("span");
            sp.textContent = text;
            mealsHead.appendChild(sp);
        });
        mealsEl.appendChild(mealsHead);
        for (const mealItem of meals) {
            const mealRow = document.createElement("div");
            mealRow.className = `insp-mem-row${mealItem.kin ? " kin" : ""}`;
            if (mealItem.kin) {
                mealRow.title = say.kinMealTitle(mealItem.kinGeneration ?? 1);
            }
            const srcI = document.createElement("i");
            srcI.className = `meal-src ${mealItem.source}`;
            srcI.textContent = mealItem.kin
                ? say.kinNames[mealItem.kinRelation ?? "ancestor"]
                : say.mealNames[mealItem.source];
            const engB = document.createElement("b");
            engB.textContent = `+${mealItem.energy.toFixed(0)}`;
            const genSpan = document.createElement("span");
            genSpan.textContent =
                mealItem.victimGeneration === undefined ? "—" : String(mealItem.victimGeneration);
            const agoEm = document.createElement("em");
            agoEm.textContent = say.ago(e.age - mealItem.age);
            mealRow.append(srcI, engB, genSpan, agoEm);
            mealsEl.appendChild(mealRow);
        }
        return [mealTitle, mealsEl];
    }

    function render(e: Entity, frozenNow: boolean, rows: MemoryRow[], meals: Meal[]): void {
        const kindName = words().inspector.animals[e.species.kind];
        const counts = e.meals.counts();
        const kin = e.meals.kinCount();

        card.textContent = "";
        const history = document.createElement("div");
        history.className = "insp-extra";
        history.append(...createMemorySection(rows), ...createMealsSection(e, meals, counts, kin));
        card.append(
            createInspectorHead(e, kindName, () => cardOwner().hide()),
            createInspectorRows(e, frozenNow),
            history,
        );
    }

    /**
     * The corpse card. Shows when and how the animal died.
     */
    function renderCorpse(corpse: Carrion, world: World): void {
        const ageAtDeath = world.tick - corpse.deathTick;
        const { inspector: say, deaths, close } = words();
        const deathReasonLabel = deaths[corpse.deathReason] ?? corpse.deathReason;
        card.innerHTML = `
            <div class="insp-head">
                <span class="dot carn"></span>
                <span>${say.corpse(corpse.id)}</span>
                <button id="insp-close" title="${close}">✕</button>
            </div>
            <div class="insp-rows">
                <div><span>${say.corpseWho}</span><b>${say.corpseWhoValue(corpse.fromId, corpse.fromGeneration)}</b></div>
                <div><span>${say.corpseWhy}</span><b>${deathReasonLabel}</b></div>
                <div><span>${say.corpseWhen}</span><b>${say.ago(ageAtDeath)}</b></div>
                <div><span>${say.corpseEnergy}</span><b>${Math.round(corpse.energy)}</b></div>
            </div>
        `;
        card.querySelector("#insp-close")?.addEventListener("click", () => cardOwner().hide());
    }

    /**
     * The tuft card. `bites` is the sim's own countdown, so "how many bites
     * left" is read rather than recomputed from a remainder.
     */
    function renderPlant(plant: Plant, world: World, frozenNow: boolean): void {
        const params = world.plantParams;
        const { inspector: say, close } = words();
        const route = plant.route === "sprout" ? say.originSprout : say.originSeed;
        const energy = say.plantEnergyValue(plant.energy.toFixed(0), params.energy, params.biteEnergy.toFixed(0));
        card.innerHTML = `
            <div class="insp-head">
                <span class="dot plant"></span>
                <span>${say.plant(plant.id)}</span>
                <button id="insp-close" title="${close}">✕</button>
            </div>
            <div class="insp-rows">
                <div><span>${say.bites}</span><b>${plant.bites} / ${params.bites}</b></div>
                <div><span>${say.plantEnergy}</span><b>${energy}</b></div>
                <div><span>${say.age}</span><b>${say.steps(world.tick - plant.bornTick)}</b></div>
                <div><span>${say.fertile}</span><b>${say.fertileValue}</b></div>
                <div><span>${say.origin}</span><b>${route}</b></div>
                ${frozenNow ? `<div class="insp-frozen">${say.plantGone}</div>` : ""}
            </div>
        `;
        card.querySelector("#insp-close")?.addEventListener("click", () => cardOwner().hide());
    }

    // Slight indirection so the close button can call hide() before assignment completes.
    let selfRef: EntityInspector | null = null;
    function cardOwner(): EntityInspector {
        if (!selfRef) throw new Error("Inspector not initialized");
        return selfRef;
    }

    const inspector: EntityInspector = {
        show(id: number): void {
            current = id;
            cached = null;
            cachedRows = [];
            cachedMeals = [];
            cachedPlant = null;
            card.hidden = false;
        },
        hide(): void {
            current = null;
            cached = null;
            cachedRows = [];
            cachedMeals = [];
            cachedPlant = null;
            card.hidden = true;
        },
        update(world: World | null): void {
            if (current === null) return;
            if (world === null) {
                return;
            }
            const targetEntity = world.entities.find((candidate) => candidate.id === current && candidate.alive);
            if (!targetEntity) {
                // A selected id that is not an animal may be a tuft: plants and
                // animals share the sim's id space, so the click needs no kind.
                const targetPlant = world.plants.find((candidate) => candidate.id === current && candidate.alive);
                if (targetPlant) {
                    cachedPlant = targetPlant;
                    renderPlant(targetPlant, world, false);
                    return;
                }
                // Check if it's a corpse
                const targetCorpse = world.carrions.find((carrion) => carrion.id === current && carrion.alive);
                if (targetCorpse) {
                    renderCorpse(targetCorpse, world);
                    return;
                }
                // The subject left the world (eaten, killed, or we are in
                // replay): keep the last live snapshot visible as a frozen card
                // until the user closes it.
                if (cached) render(cached, true, cachedRows, cachedMeals);
                else if (cachedPlant) renderPlant(cachedPlant, world, true);
                return;
            }
            cachedPlant = null;
            cached = targetEntity;
            cachedRows = memoryRows(targetEntity, world);
            cachedMeals = [...targetEntity.meals.recent(MEAL_ROWS)];
            render(targetEntity, false, cachedRows, cachedMeals);
        },
        selectedId(): number | null {
            return current;
        },
    };
    selfRef = inspector;
    return inspector;
}

/** A memory's steering, in words: below a tenth of a turn is straight on. */
function formatSteer(amount: number): string {
    const { turns } = words().inspector;
    if (Math.abs(amount) < 0.1) return turns.straight;
    return amount > 0 ? turns.right : turns.left;
}

function simColor(s: number): string {
    if (s >= 0.6) return "#8fdc6f";
    if (s >= 0.2) return "#e6cf7a";
    return "#8ba595";
}