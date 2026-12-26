import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
    BOONS,
    Challenge,
    DIFFICULTIES,
    POWERS,
    SEASON_COUNT,
    SEASON_TICKS,
    type BoonId,
    type DifficultyId,
    type OmenId,
    type PowerId,
} from "../src/sim/challenge";
import { SPECIES } from "../src/sim/species";
import { setLanguage } from "../src/i18n";
import { advise, causeSummary } from "../src/challenge/advice";
import { loadBest, saveBest } from "../src/challenge/records";
import type { SpeciesKind } from "../src/sim/types";

const living = (game: Challenge, kind: SpeciesKind) =>
    game.world.entities.filter((e) => e.alive && e.species.kind === kind);

/** Play on until the phase changes, then report it. */
function finishPhase(game: Challenge): string {
    for (let i = 0; i <= SEASON_TICKS && game.phase === "playing"; i++) game.step();
    return game.phase;
}

/** Swap the dealt omens for known ones, so a test is about one disaster. */
function deal(game: Challenge, ...omens: OmenId[]): void {
    const dealt = (game as unknown as { omens: OmenId[][] }).omens;
    dealt[game.season] = omens;
}

/** Offer a known boon at the end of a season and take it. */
function takeBoon(game: Challenge, id: BoonId): void {
    game.phase = "choosing";
    game.offers = [BOONS[id]];
    expect(game.chooseBoon(id)).toBe(true);
}

describe("challenge setup", () => {
    it("is marked as intervened from the first tick and has no GodAgent helping", () => {
        const game = new Challenge({ seed: 1 });
        expect(game.world.intervened).toBe(true);
        expect(game.world.godAgent).toBeUndefined();
    });

    it("deals a calm start, every disaster once, and two at once to finish", () => {
        const game = new Challenge({ seed: 5 });
        const seasons = Array.from({ length: SEASON_COUNT }, (_, i) => game.omensOf(i).map((omen) => omen.id));
        expect(seasons[0]).toEqual(["calm"]);
        expect(new Set(seasons.slice(1, 7).flat()).size).toBe(6);
        expect(seasons[7]).toHaveLength(2);
    });

    it("deals the same game for the same seed however it is played", () => {
        const quiet = new Challenge({ seed: 9 });
        const busy = new Challenge({ seed: 9 });
        busy.cast("rain", 40, 40);
        busy.cast("sanctuary", 20, 20);
        expect(finishPhase(quiet)).toBe("choosing");
        expect(finishPhase(busy)).toBe("choosing");
        expect(busy.offers.map((boon) => boon.id)).toEqual(quiet.offers.map((boon) => boon.id));
        expect(busy.omensOf(3)).toEqual(quiet.omensOf(3));
    });
});

describe("challenge powers", () => {
    it("charges for a cast and refuses one that cannot be paid for", () => {
        const game = new Challenge({ seed: 2 });
        game.mana = 4;
        expect(game.cast("rain", 40, 40)).toBe("ok");
        expect(game.mana).toBe(1);
        expect(game.cast("rain", 40, 40)).toBe("noMana");
        expect(game.cast("rain", -5, 40)).toBe("outside");
        expect(game.mana).toBe(1);
    });

    it("grows grass where the rain falls and puts out a fire there", () => {
        const game = new Challenge({ seed: 2 });
        game.fires.push({ x: 40, y: 40, radius: 5, ticksLeft: 100 });
        const before = game.world.plants.length;
        game.cast("rain", 42, 40);
        const grown = game.world.plants.slice(before);
        expect(grown.length).toBeGreaterThan(5);
        for (const plant of grown) expect(Math.hypot(plant.x - 42, plant.y - 40)).toBeLessThanOrEqual(POWERS.rain.radius + 1);
        expect(game.fires).toHaveLength(0);
    });

    it("walks predators out of a sanctuary until none can reach inside", () => {
        const game = new Challenge({ seed: 3 });
        const hunter = living(game, "carnivore")[0];
        hunter.pos.x = 41;
        hunter.pos.y = 40;
        hunter.energy = 90;
        game.cast("sanctuary", 40, 40);
        for (let i = 0; i < 20; i++) game.step();
        for (const carnivore of living(game, "carnivore")) {
            expect(Math.hypot(carnivore.pos.x - 40, carnivore.pos.y - 40)).toBeGreaterThan(POWERS.sanctuary.radius);
        }
    });

    it("strikes both species with lightning, and only inside the circle", () => {
        const game = new Challenge({ seed: 4 });
        const [grazer] = living(game, "herbivore");
        const [hunter, far] = living(game, "carnivore");
        Object.assign(grazer.pos, { x: 40, y: 40 });
        Object.assign(hunter.pos, { x: 42, y: 40 });
        Object.assign(far.pos, { x: 70, y: 70 });
        game.cast("lightning", 40, 40);
        expect([grazer.alive, hunter.alive, far.alive]).toEqual([false, false, true]);
        expect(game.world.deathCauses.carnivore["lightning"]).toBeGreaterThanOrEqual(1);
    });

    it("feeds a starving predator standing by an offering", () => {
        const game = new Challenge({ seed: 6 });
        const [hunter] = living(game, "carnivore");
        Object.assign(hunter.pos, { x: 44, y: 40 });
        hunter.energy = 10;
        game.cast("offering", 40, 40);
        for (let i = 0; i < 3; i++) game.step();
        expect(hunter.energy).toBeGreaterThan(40);
    });
});

describe("challenge disasters", () => {
    it("lets plague take a crowd, but not one under a sanctuary", () => {
        const outcome = (sheltered: boolean): number => {
            const game = new Challenge({ seed: 7 });
            deal(game, "plague");
            const herd = living(game, "herbivore");
            if (sheltered) game.zones.push({ x: 40, y: 40, radius: 30, ticksLeft: 999, ticksTotal: 999 });
            for (let i = 0; i < 50; i++) {
                for (const grazer of herd) Object.assign(grazer.pos, { x: 40, y: 40 });
                game.step();
            }
            return game.world.deathCauses.herbivore["plague"] ?? 0;
        };
        expect(outcome(false)).toBeGreaterThan(5);
        expect(outcome(true)).toBe(0);
    });

    it("slows grass down in a drought and brings predators in an invasion", () => {
        const game = new Challenge({ seed: 8 });
        deal(game, "drought", "invasion");
        const base = DIFFICULTIES.grassland.era.plants.regrowPerTick ?? 0;
        game.step();
        expect(game.world.plantParams.regrowPerTick).toBeLessThan(base * 0.3);
        while (game.seasonTick < 40) game.step();
        const before = living(game, "carnivore").length;
        game.step();
        expect(living(game, "carnivore").length).toBeGreaterThan(before + 3);
    });
});

describe("challenge seasons and boons", () => {
    it("stops for a choice of three after a season, then starts the next", () => {
        const game = new Challenge({ seed: 10 });
        expect(finishPhase(game)).toBe("choosing");
        expect(game.offers).toHaveLength(3);
        const frozen = game.world.tick;
        game.step();
        expect(game.world.tick).toBe(frozen);
        const notOffered = (Object.keys(BOONS) as BoonId[]).find((id) => !game.offers.some((boon) => boon.id === id));
        expect(notOffered && game.chooseBoon(notOffered)).toBe(false);
        expect(game.chooseBoon(game.offers[0].id)).toBe(true);
        expect([game.phase, game.season, game.seasonTick]).toEqual(["playing", 1, 0]);
    });

    it("puts a way back on the table when a species is nearly gone", () => {
        const game = new Challenge({ seed: 11 });
        for (const hunter of living(game, "carnivore").slice(2)) game.world.cullEntity(hunter, "test");
        const rolled = (game as unknown as { rollOffers(): { id: BoonId }[] }).rollOffers();
        expect(rolled.map((boon) => boon.id)).toContain("newPack");
    });

    it("changes this run's animals and nothing beyond it", () => {
        const before = SPECIES.herbivore.moveCost;
        const game = new Challenge({ seed: 12 });
        const cost = game.world.herbSpecies.moveCost;
        takeBoon(game, "thickCoat");
        for (const grazer of living(game, "herbivore")) expect(grazer.species.moveCost).toBeCloseTo(cost * 0.75);
        expect(SPECIES.herbivore.moveCost).toBe(before);
        expect(new Challenge({ seed: 12 }).world.herbSpecies.moveCost).toBe(cost);
    });

    it("teaches a species its best forager's brain", () => {
        const game = new Challenge({ seed: 13 });
        const herd = living(game, "herbivore");
        for (const grazer of herd) grazer.age = 200;
        herd[3].fitness = 9999;
        takeBoon(game, "sageHerbivore");
        const sage = Array.from(herd[3].brain.w1);
        for (const grazer of herd) expect(Array.from(grazer.brain.w1)).toEqual(sage);
        // Copies, not one shared brain: later learning stays each animal's own.
        expect(herd[0].brain).not.toBe(herd[1].brain);
    });

    it("is lost the moment either species is gone", () => {
        for (const kind of ["herbivore", "carnivore"] as const) {
            const game = new Challenge({ seed: 14 });
            for (const animal of living(game, kind)) game.world.cullEntity(animal, "test");
            game.step();
            expect(game.phase).toBe("lost");
            expect(game.extinctSpecies()).toBe(kind);
            expect(game.stars).toBe(0);
        }
    });

    it("is won by living through the last season", () => {
        const game = new Challenge({ seed: 15 });
        game.season = SEASON_COUNT - 1;
        deal(game, "calm");
        expect(finishPhase(game)).toBe("won");
        expect(game.stars).toBeGreaterThanOrEqual(1);
        expect(game.score).toBeGreaterThanOrEqual(100);
    });
});

describe("challenge difficulty", () => {
    /** Reacts to the advice line a few times a season, like a careful player. */
    function play(seed: number, careful: boolean, difficulty: DifficultyId = "grassland", without?: PowerId): Challenge {
        const game = new Challenge({ seed, difficulty });
        const cast = game.cast.bind(game);
        game.cast = (power, x, y) => (power === without ? "noMana" : cast(power, x, y));
        while (game.phase === "playing" || game.phase === "choosing") {
            if (game.phase === "choosing") {
                const rescue = game.offers.find((boon) => boon.id === "newPack" || boon.id === "newHerd");
                game.chooseBoon(careful && rescue ? rescue.id : game.offers[0].id);
                continue;
            }
            if (careful && game.seasonTick % 14 === 0) act(game);
            game.step();
        }
        return game;
    }

    function act(game: Challenge): void {
        const hunters = living(game, "carnivore");
        const herd = living(game, "herbivore");
        const [fire] = game.fires;
        const storm = game.blizzards?.storm;
        const open = herd.filter((grazer) => !game.zones.some((zone) => near(grazer, zone.x, zone.y, zone.radius)));
        const [x, y] = crowd(open.length > 0 ? open : herd);
        if (storm && storm.warning > 0 && storm.warning <= 70 && open.length > 0) {
            game.cast("sanctuary", x, y);
            return;
        }
        // Between storms, power is saved up for the next one.
        if (game.blizzards && game.season > 0 && game.seasonTick > 60 && game.seasonTick < 250 && game.mana < 7) return;
        if (game.springs && game.springs.wet.length < 2) {
            game.cast("rain", ...freshGround(game, x, y));
        } else if (fire) {
            game.cast("rain", fire.x, fire.y);
        } else if (hunters.length <= 6) {
            const hungriest = hunters.reduce((a, b) => (a.energy <= b.energy ? a : b));
            if (hungriest.energy < 30) game.cast("offering", hungriest.pos.x, hungriest.pos.y);
        } else if (herd.length <= 28) {
            game.cast(hunters.length > 8 ? "sanctuary" : "rain", herd[0].pos.x, herd[0].pos.y);
        } else if (hunters.length >= 20) {
            game.cast("lightning", hunters[0].pos.x, hunters[0].pos.y);
        }
    }

    function near(animal: { pos: { x: number; y: number } }, x: number, y: number, radius: number): boolean {
        return Math.hypot(animal.pos.x - x, animal.pos.y - y) <= radius;
    }

    /** The animal with the most company, i.e. the middle of the herd. */
    function crowd(animals: ReturnType<typeof living>): [number, number] {
        const company = (x: number, y: number): number => animals.filter((animal) => near(animal, x, y, 12)).length;
        const [first] = animals;
        const middle = animals.reduce((a, b) => (company(a.pos.x, a.pos.y) >= company(b.pos.x, b.pos.y) ? a : b), first);
        return [middle.pos.x, middle.pos.y];
    }

    /** The nearest spot to rain on that is neither wet nor cracked already. */
    function freshGround(game: Challenge, x: number, y: number): [number, number] {
        const used = [...(game.springs?.wet ?? []), ...(game.springs?.cracked ?? [])];
        for (let reach = 0; reach < 40; reach += 4) {
            for (let turn = 0; turn < 8; turn++) {
                const spot = { x: x + Math.cos(turn * 0.785) * reach, y: y + Math.sin(turn * 0.785) * reach };
                if (spot.x < 8 || spot.y < 8 || spot.x > 72 || spot.y > 72) continue;
                if (used.every((ground) => Math.hypot(ground.x - spot.x, ground.y - spot.y) > 15)) return [spot.x, spot.y];
            }
        }
        return [x, y];
    }

    it.each([
        ["ice", "sanctuary"],
        ["desert", "rain"],
    ] as const)("makes %s about its own power: without %s it is nearly hopeless", (difficulty, power) => {
        const seeds = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => n * 6151);
        const wins = (without?: PowerId): number =>
            seeds.filter((seed) => play(seed, true, difficulty, without).phase === "won").length;
        const without = wins(power);
        expect(without).toBeLessThanOrEqual(2);
        expect(wins()).toBeGreaterThanOrEqual(without + 3);
    }, 240_000);

    it("rewards playing: a careful player wins far more often than an idle one", () => {
        const seeds = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => n * 7919);
        const wins = (careful: boolean): number => seeds.filter((seed) => play(seed, careful).phase === "won").length;
        const idle = wins(false);
        const careful = wins(true);
        expect(idle).toBeLessThanOrEqual(4);
        expect(careful).toBeGreaterThanOrEqual(idle + 3);
    }, 240_000);
});

describe("challenge words and records", () => {
    beforeAll(() => setLanguage("zh-Hant"));
    afterEach(() => vi.unstubAllGlobals());

    it("puts danger before anything else in the advice", () => {
        const game = new Challenge({ seed: 16 });
        for (const hunter of living(game, "carnivore").slice(2)) game.world.cullEntity(hunter, "test");
        expect(advise(game)).toEqual({ text: "肉食只剩 2 隻，把肉丟到牠們旁邊", urgent: true });
        game.fires.push({ x: 1, y: 1, radius: 3, ticksLeft: 9 });
        expect(advise(game).text).toContain("起火");
    });

    it("names the two worst causes of death", () => {
        expect(causeSummary({ "old age": 2, starvation: 9, preyed: 4 })).toBe("餓死 9 隻、被吃掉 4 隻");
    });

    it("keeps only a better result, and survives having no storage", () => {
        const store = new Map<string, string>();
        vi.stubGlobal("localStorage", {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => store.set(key, value),
        });
        expect(saveBest("ice", { score: 900, stars: 2 })).toBe(true);
        expect(saveBest("ice", { score: 1500, stars: 1 })).toBe(false);
        expect(loadBest().ice).toEqual({ score: 900, stars: 2 });
        vi.stubGlobal("localStorage", null);
        expect(loadBest()).toEqual({});
        expect(() => saveBest("ice", { score: 1, stars: 1 })).not.toThrow();
    });

    it("takes nothing from storage but results the game can have had", () => {
        const stored = {
            grassland: { score: 1200, stars: 3 },
            ice: { score: "<img src=x onerror=alert(1)>", stars: 1 },
            desert: { score: 10, stars: 99 },
            elsewhere: { score: 1, stars: 1 },
        };
        vi.stubGlobal("localStorage", { getItem: () => JSON.stringify(stored) });
        expect(loadBest()).toEqual({ grassland: { score: 1200, stars: 3 } });
        vi.stubGlobal("localStorage", { getItem: () => "null" });
        expect(loadBest()).toEqual({});
    });
});
