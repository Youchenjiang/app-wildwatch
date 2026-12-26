import { beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "../src/i18n";
import { Challenge, DIFFICULTIES, POWERS, SEASON_TICKS, type DifficultyId } from "../src/sim/challenge";
import { SCENE_TUNING, STORM_WARNING } from "../src/sim/challenge-scenes";
import { advise } from "../src/challenge/advice";
import type { SpeciesKind } from "../src/sim/types";

const living = (game: Challenge, kind: SpeciesKind) =>
    game.world.entities.filter((e) => e.alive && e.species.kind === kind);

function stepUntil(game: Challenge, done: () => boolean): void {
    for (let i = 0; i < SEASON_TICKS && game.phase === "playing" && !done(); i++) game.step();
}

beforeAll(() => setLanguage("zh-Hant"));

describe("challenge scenes", () => {
    it("gives each scene one rule, and the grassland none", () => {
        const rules = (id: DifficultyId) => {
            const game = new Challenge({ seed: 1, difficulty: id });
            return [game.blizzards !== null, game.springs !== null];
        };
        expect(rules("grassland")).toEqual([false, false]);
        expect(rules("ice")).toEqual([true, false]);
        expect(rules("desert")).toEqual([false, true]);
    });
});

describe("ice age blizzard", () => {
    it("warns first, crosses the whole map, and is gone before the season ends", () => {
        const game = new Challenge({ seed: 21, difficulty: "ice" });
        stepUntil(game, () => game.blizzards?.storm !== null);
        const { storm } = game.blizzards ?? {};
        expect(storm?.warning).toBe(STORM_WARNING - 1);
        expect(advise(game).text).toBe("暴風雪 7 秒後到，用保護圈罩住草食");
        const spots = [2, 40, 78].map((at) => ({ x: at, y: at }));
        const hit = new Set<number>();
        stepUntil(game, () => {
            spots.forEach((spot, i) => game.blizzards?.covers(spot, 80) && hit.add(i));
            return game.blizzards?.storm === null;
        });
        expect(hit.size).toBe(3);
        expect(game.phase).toBe("playing");
        expect(game.drainCues().map((cue) => cue.kind)).toEqual(expect.arrayContaining(["stormSoon", "storm", "stormOver"]));
    });

    it("spares grazers in a sanctuary and kills most of those outside", () => {
        const outcome = (sheltered: boolean): number => {
            const game = new Challenge({ seed: 22, difficulty: "ice" });
            game.season = 1;
            (game as unknown as { omens: string[][] }).omens[1] = ["calm"];
            stepUntil(game, () => game.blizzards?.storm?.warning === 1);
            if (sheltered) game.zones.push({ x: 40, y: 40, radius: 80, ticksLeft: 999, ticksTotal: 999 });
            const herd = living(game, "herbivore");
            stepUntil(game, () => game.blizzards?.storm === null);
            if (sheltered) expect(game.blizzards?.shielded.size).toBeGreaterThan(herd.length / 2);
            return (game.world.deathCauses.herbivore["blizzard"] ?? 0) / herd.length;
        };
        expect(outcome(true)).toBe(0);
        expect(outcome(false)).toBeGreaterThan(0.4);
    });
});

describe("desert springs", () => {
    it("keeps growing grass where it rained, then leaves the ground cracked", () => {
        const game = new Challenge({ seed: 23, difficulty: "desert" });
        game.cast("rain", 40, 40);
        expect(game.springs?.wet).toHaveLength(1);
        for (let i = 0; i < SCENE_TUNING.springTicks; i++) game.step();
        expect(game.springs?.wet).toHaveLength(0);
        expect(game.springs?.isCracked({ x: 40, y: 40 })).toBe(true);
        expect(game.springs?.isCracked({ x: 40 + POWERS.rain.radius + 2, y: 40 })).toBe(false);
    });

    it("grows nothing on cracked ground, but does right beside it", () => {
        const game = new Challenge({ seed: 24, difficulty: "desert" });
        game.springs?.cracked.push({ x: 30, y: 40, radius: 14, ticksLeft: 99, ticksTotal: 99 });
        game.mana = 10;
        const grownBy = (x: number): number => {
            const before = game.world.plants.length;
            game.cast("rain", x, 40);
            return game.world.plants.length - before;
        };
        expect(grownBy(30)).toBe(0);
        expect(grownBy(60)).toBeGreaterThan(10);
    });

    it("says so when no spring is left", () => {
        const game = new Challenge({ seed: 25, difficulty: "desert" });
        expect(advise(game).text).toContain("沒有水窪");
        game.cast("rain", 40, 40);
        expect(advise(game).text).not.toContain("水窪");
    });

    it("has almost no grass of its own", () => {
        const growth = (id: DifficultyId): number => DIFFICULTIES[id].era.plants.regrowPerTick ?? 0;
        expect(growth("desert")).toBeLessThan(growth("grassland") / 5);
    });
});
