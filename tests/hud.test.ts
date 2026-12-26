import { beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "../src/i18n";
import { depthScale, gameOverVeil, kinStatText, rescueText, socialText, updateStateBanner } from "../src/ui/hud";
import { World, type TurnRecord } from "../src/sim/world";
import { makeSeeding } from "../src/sim/seeding";

beforeAll(() => setLanguage("zh-Hant"));

const depthRecord = (livingMaxDepth: number): TurnRecord => ({ livingMaxDepth }) as TurnRecord;

describe("lineage chart scale", () => {
    it("spans the deepest reading in the window", () => {
        // Both depth lines share this, so the mean reads against the deepest
        // rather than each filling the chart on its own.
        expect(depthScale([depthRecord(3), depthRecord(41), depthRecord(12)])).toBe(41);
    });

    it("never returns zero, which would divide the chart by nothing", () => {
        expect(depthScale([])).toBe(1);
        expect(depthScale([depthRecord(0), depthRecord(0)])).toBe(1);
    });
});

describe("game-over veil", () => {
    it("stays hidden while the run is alive", () => {
        // The regression this guards: the veil used to be shown when a run
        // ended and never taken down, so pressing R to start over left the old
        // run's numbers covering the middle of the screen for good.
        const veil = gameOverVeil(null, 92981);
        expect(veil.hidden).toBe(true);
        expect(veil.title).toBe("");
        expect(veil.sub).toBe("");
    });

    it("names the species that died out and the run it ended", () => {
        const herb = gameOverVeil("herbivore", 92981);
        expect(herb.hidden).toBe(false);
        expect(herb.title).toBe("草食死光了");
        expect(herb.sub).toContain("92,981 步");

        expect(gameOverVeil("carnivore", 340).title).toBe("肉食死光了");
    });

    it("distinguishes intervened runs in the game-over veil", () => {
        const natural = gameOverVeil("herbivore", 5000, false);
        expect(natural.sub).not.toContain("動手改過");

        const intervened = gameOverVeil("herbivore", 5000, true);
        expect(intervened.sub).toContain("動手改過");
    });

    it("updates and clears DOM elements on state transitions and restarts", () => {
        const stateEl = { textContent: "", className: "" } as unknown as Element;
        const overEl = { hidden: false, style: { display: "" } } as unknown as HTMLElement;
        const overTitleEl = { textContent: "" } as unknown as Element;
        const overSubEl = { innerHTML: "" } as unknown as Element;

        // 1. Live run
        updateStateBanner({ gameOver: null, tick: 500 }, false, stateEl, overEl, overTitleEl, overSubEl);
        expect(overEl.hidden).toBe(true);
        expect(overEl.style.display).toBe("none");
        expect(stateEl.textContent).toBe("進行中");

        // 2. Extinction (Game over)
        updateStateBanner({ gameOver: "herbivore", tick: 800 }, false, stateEl, overEl, overTitleEl, overSubEl);
        expect(overEl.hidden).toBe(false);
        expect(overEl.style.display).toBe("");
        expect(stateEl.textContent).toBe("已結束");
        expect(overTitleEl.textContent).toBe("草食死光了");
        expect(overSubEl.innerHTML).toContain("800 步");

        // 3. Restart (World is reseeded)
        updateStateBanner({ gameOver: null, tick: 0 }, false, stateEl, overEl, overTitleEl, overSubEl);
        expect(overEl.hidden).toBe(true);
        expect(overEl.style.display).toBe("none");
        expect(overTitleEl.textContent).toBe("");
        expect(overSubEl.innerHTML).toBe("");
        expect(stateEl.textContent).toBe("進行中");
    });
});

describe("kin feeding stat", () => {
    it("says so before any corpse has been eaten", () => {
        expect(kinStatText(0, 0)).toBe("還沒有肉食吃過屍體");
    });

    it("reports kin as a share of all corpse meals", () => {
        expect(kinStatText(4, 1)).toBe("吃到親人屍體 1 次（占 25%）");
        expect(kinStatText(3, 0)).toBe("吃到親人屍體 0 次（占 0%）");
        expect(kinStatText(3, 3)).toBe("吃到親人屍體 3 次（占 100%）");
    });

    it("names the direction only when the split accounts for the total", () => {
        // Both sides given and they add up: say which way it ran.
        expect(kinStatText(4, 1, 1, 0)).toBe("吃到親人屍體 1 次（占 25%，長輩 1、晚輩 0）");
        expect(kinStatText(8, 3, 1, 2)).toBe("吃到親人屍體 3 次（占 38%，長輩 1、晚輩 2）");
        // A split that does not add up is not a breakdown of anything, so the
        // stat stays silent about direction rather than guessing.
        expect(kinStatText(4, 3, 1, 0)).toBe("吃到親人屍體 3 次（占 75%）");
        // ...and the same when there are no kin meals to break down at all.
        expect(kinStatText(3, 0, 0, 0)).toBe("吃到親人屍體 0 次（占 0%）");
    });
});

describe("hud god agent integration", () => {
    it("renders god agent info and responds to social mode", () => {
        const world = new World({
            ...makeSeeding(20260907),
            enableGodAgent: true,
            socialMode: "pack",
            socialCohesion: 0.8,
        });

        // The rescues are shown, so a run they kept alive cannot pass for one
        // the animals managed by themselves.
        expect(rescueText(world)).toBe("電腦幫忙 0 次");
        expect(socialText(world)).toBe("成群行動 80%");

        // Test solitary mode
        world.setSocialMode("solitary");
        expect(socialText(world)).toContain("各走各的");

        // Test disabled god agent
        const legacyWorld = new World(makeSeeding(20260907));
        expect(rescueText(legacyWorld)).toBe("電腦不會幫忙");
    });
});
