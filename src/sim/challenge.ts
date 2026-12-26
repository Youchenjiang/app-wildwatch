/**
 * Challenge mode: the player is 老天爺 with a limited supply of power, and the
 * goal is to bring both species through eight seasons alive.
 *
 * The rules live in docs/game-rules.md 〈挑戰模式〉. This is the deliberate
 * exception to rule 2, so it is kept apart from the observed run in every way
 * that matters: it owns its own World, seeds it as intervened from tick 0, and
 * never enables the GodAgent — in an observed run that agent quietly rescues
 * endangered predators, and here rescuing them is the player's job.
 *
 * Everything in this file is pure simulation with no rendering, so a scripted
 * player can run whole games headlessly. That is how the difficulty was set;
 * see tests/challenge.test.ts.
 */
import type { Brain } from "./brain";
import type { Entity } from "./entity";
import { desertEra, grasslandEra, iceAgeEra, overlaySpecies, type EraConfig } from "./era";
import { Blizzards, Springs, type SceneHost, type SceneRuleId } from "./challenge-scenes";
import { mulberry32, pick, randInt, randRange, type RNG } from "./rng";
import { DEFAULT_BRAIN_SPEC, World, seasonalRegrowMultiplier } from "./world";
import type { SpeciesKind } from "./types";

/** Side of the square world. Smaller than an observed run so it fits a phone. */
export const CHALLENGE_SIZE = 80;
/** Ticks in one season; at CHALLENGE_TICKS_PER_SECOND a season is ~30 s. */
export const SEASON_TICKS = 420;
export const SEASON_COUNT = 8;
export const CHALLENGE_TICKS_PER_SECOND = 14;
/** A year starts in autumn because that is where the plant cycle starts: down
 * into the winter trough first, then up through spring. */
export const SEASON_NAMES = ["秋", "冬", "春", "夏"] as const;

/** Populations that count as "in balance": power refills faster inside them. */
export const BALANCE_BAND: Record<SpeciesKind, readonly [number, number]> = {
    herbivore: [25, 90],
    carnivore: [5, 22],
};
/** At or below this a species is flagged as endangered. */
export const ENDANGERED: Record<SpeciesKind, number> = { herbivore: 12, carnivore: 3 };

// ---------------------------------------------------------------------------
// Powers
// ---------------------------------------------------------------------------

export type PowerId = "rain" | "sanctuary" | "offering" | "lightning";

export interface Power {
    id: PowerId;
    name: string;
    icon: string;
    cost: number;
    radius: number;
    hint: string;
}

export const POWERS: Record<PowerId, Power> = {
    rain: { id: "rain", name: "甘霖", icon: "🌧️", cost: 3, radius: 11, hint: "圈內長出青草，也能澆熄野火" },
    sanctuary: { id: "sanctuary", name: "聖域", icon: "🛡️", cost: 3, radius: 13, hint: "肉食進不來，圈內不受災害" },
    offering: { id: "offering", name: "祭肉", icon: "🍖", cost: 3, radius: 9, hint: "落下鮮肉，餵飽附近的肉食" },
    lightning: { id: "lightning", name: "天雷", icon: "⚡", cost: 4, radius: 7, hint: "擊倒圈內所有動物，不分敵我" },
};
export const POWER_IDS = Object.keys(POWERS) as PowerId[];

const RAIN_TUFTS = 14;
const SANCTUARY_TICKS = 170;
const OFFERING_PIECES = 3;
const OFFERING_ENERGY = 55;

// ---------------------------------------------------------------------------
// Omens (what the next season brings)
// ---------------------------------------------------------------------------

export type OmenId = "calm" | "drought" | "plague" | "wildfire" | "cold" | "invasion" | "bounty";

export interface Omen {
    id: OmenId;
    name: string;
    icon: string;
    desc: string;
    /** What a player who has never met it could do about it. */
    tip: string;
}

export const OMENS: Record<OmenId, Omen> = {
    calm: { id: "calm", name: "風調雨順", icon: "🌤️", desc: "沒有災害", tip: "趁現在觀察牠們聚在哪裡" },
    drought: { id: "drought", name: "大旱", icon: "🏜️", desc: "青草幾乎停止生長", tip: "留神力給甘霖" },
    plague: { id: "plague", name: "瘟疫", icon: "🦠", desc: "草食擠在一起就會染病倒下", tip: "用聖域罩住最擠的那群" },
    wildfire: { id: "wildfire", name: "野火", icon: "🔥", desc: "火圈擴大，燒光青草與動物", tip: "把甘霖下在火上" },
    cold: { id: "cold", name: "寒流", icon: "❄️", desc: "所有動物加倍消耗體力", tip: "草食靠甘霖，肉食靠祭肉" },
    invasion: { id: "invasion", name: "獸潮", icon: "🐺", desc: "一群飢餓的外來肉食闖入", tip: "天雷打散牠們，或用聖域護住草食" },
    bounty: { id: "bounty", name: "豐年", icon: "🌾", desc: "青草瘋長，草食會暴增", tip: "小心草食太多，之後把草吃光" },
};

const DISASTERS: readonly OmenId[] = ["drought", "plague", "wildfire", "cold", "invasion", "bounty"];

// ---------------------------------------------------------------------------
// Oracles (an optional goal each season)
// ---------------------------------------------------------------------------

export interface Oracle {
    text: string;
    /** Checked once, when the season ends. */
    met(challenge: Challenge): boolean;
    /** Live progress, e.g. "42 / 50". */
    progress(challenge: Challenge): string;
}

function atLeast(what: string, target: number, read: (challenge: Challenge) => number): Oracle {
    return {
        text: `季末${what}至少 ${target}`,
        met: (challenge) => read(challenge) >= target,
        progress: (challenge) => `${Math.floor(read(challenge))} / ${target}`,
    };
}

function atMost(what: string, target: number, read: (challenge: Challenge) => number): Oracle {
    return {
        text: `季末${what}不超過 ${target}`,
        met: (challenge) => read(challenge) <= target,
        progress: (challenge) => `${Math.floor(read(challenge))} / ${target}`,
    };
}

const herbivores = (challenge: Challenge): number => challenge.population("herbivore");
const carnivores = (challenge: Challenge): number => challenge.population("carnivore");
const balance = (challenge: Challenge): number => challenge.seasonBalance * 100;

const ORACLES: ReadonlyArray<(goals: OracleGoals) => Oracle> = [
    (goals) => atLeast("草食", goals.herdAtLeast, herbivores),
    () => atLeast("肉食", 10, carnivores),
    () => atMost("肉食", 12, carnivores),
    (goals) => atMost("草食", goals.herdAtMost, herbivores),
    (goals) => atLeast("青草", goals.grassAtLeast, (challenge) => challenge.world.plants.length),
    () => atLeast("神力", 6, (challenge) => challenge.mana),
    () => ({
        text: "本季平衡達 70%",
        met: (challenge) => balance(challenge) >= 70,
        progress: (challenge) => `${Math.floor(balance(challenge))}% / 70%`,
    }),
];

// ---------------------------------------------------------------------------
// Boons (pick one of three between seasons)
// ---------------------------------------------------------------------------

export type BoonId =
    | "heavyRain"
    | "longSanctuary"
    | "feast"
    | "thriftyBolt"
    | "wellspring"
    | "vessel"
    | "fertile"
    | "newHerd"
    | "newPack"
    | "thickCoat"
    | "leanHunter"
    | "sageHerbivore"
    | "sageCarnivore";

export interface Boon {
    id: BoonId;
    name: string;
    icon: string;
    desc: string;
    /** Whether it can be offered again after being taken. */
    repeatable: boolean;
}

export const BOONS: Record<BoonId, Boon> = {
    heavyRain: { id: "heavyRain", name: "豪雨", icon: "🌧️", desc: "甘霖多長 8 叢草", repeatable: true },
    longSanctuary: { id: "longSanctuary", name: "長明聖域", icon: "🛡️", desc: "聖域延長 60%", repeatable: false },
    feast: { id: "feast", name: "盛宴", icon: "🍖", desc: "祭肉多落下 2 塊", repeatable: true },
    thriftyBolt: { id: "thriftyBolt", name: "順手天雷", icon: "⚡", desc: "天雷只要 2 點神力", repeatable: false },
    wellspring: { id: "wellspring", name: "神泉", icon: "💧", desc: "神力恢復加快 25%", repeatable: true },
    vessel: { id: "vessel", name: "神器", icon: "🏺", desc: "神力上限 +4，並立刻補滿", repeatable: true },
    fertile: { id: "fertile", name: "沃土", icon: "🌱", desc: "青草生長永久加快 20%", repeatable: true },
    newHerd: { id: "newHerd", name: "遠方獸群", icon: "🦌", desc: "立刻加入 14 隻草食", repeatable: true },
    newPack: { id: "newPack", name: "流浪掠食者", icon: "🐾", desc: "立刻加入 4 隻肉食", repeatable: true },
    thickCoat: { id: "thickCoat", name: "耐寒厚毛", icon: "🧶", desc: "草食體力消耗減少 25%", repeatable: false },
    leanHunter: { id: "leanHunter", name: "精瘦獵手", icon: "🏃", desc: "肉食體力消耗減少 20%", repeatable: false },
    sageHerbivore: {
        id: "sageHerbivore",
        name: "智者傳承・草食",
        icon: "🧠",
        desc: "最會覓食的草食，把腦教給所有同伴",
        repeatable: false,
    },
    sageCarnivore: {
        id: "sageCarnivore",
        name: "智者傳承・肉食",
        icon: "🧠",
        desc: "最會狩獵的肉食，把腦教給所有同伴",
        repeatable: false,
    },
};

// ---------------------------------------------------------------------------
// Difficulty
// ---------------------------------------------------------------------------

export type DifficultyId = "grassland" | "ice" | "desert";

/** Oracle targets that depend on how much the scene can feed. */
export interface OracleGoals {
    herdAtLeast: number;
    herdAtMost: number;
    grassAtLeast: number;
}

export interface Difficulty {
    id: DifficultyId;
    name: string;
    label: string;
    /** What this scene asks of the player, in one line for the menu. */
    asks: string;
    rule: SceneRuleId;
    era: EraConfig;
    herbivoreCount: number;
    carnivoreCount: number;
    /** Multiplies how hard disasters hit. */
    severity: number;
    /** See WorldConfig.preyRefugeFloor. */
    refugeFloor: number;
    /** Ticks for one point of power outside the balance band. */
    manaTicks: number;
    goals: OracleGoals;
}

/**
 * The observed eras are tuned to run undisturbed for 30,000 ticks, which is
 * exactly wrong for a four-minute game: nothing would need saving. Here
 * predators breed sooner and burn energy faster, so the two populations chase
 * each other up and down within a couple of seasons and both ends are risky.
 */
function volatile(era: EraConfig, regrowPerTick: number): EraConfig {
    return {
        ...era,
        // Brighter than the observed eras: grass is a resource to manage here.
        plantPeakColor: 0x86e36f,
        plantTroughColor: 0xd8bf62,
        herbivore: overlaySpecies(era.herbivore, { maxAge: 1300 }),
        carnivore: overlaySpecies(era.carnivore, {
            reproduceEnergy: 95,
            reproduceCost: 70,
            moveCost: 0.3,
            eatRadius: 4,
            maxAge: 1100,
        }),
        plants: {
            regrowPerTick,
            energy: 18,
            maxPlants: 220,
            seasonLength: SEASON_TICKS * SEASON_NAMES.length,
            seasonDepth: 0.6,
        },
    };
}

export const DIFFICULTIES: Record<DifficultyId, Difficulty> = {
    grassland: {
        id: "grassland",
        name: "草原",
        label: "入門",
        asks: "控制數量：兩種動物都要剛好",
        rule: "balance",
        era: volatile(grasslandEra, 0.6),
        herbivoreCount: 40,
        carnivoreCount: 7,
        severity: 1.6,
        refugeFloor: 0.25,
        manaTicks: 28,
        goals: { herdAtLeast: 55, herdAtMost: 60, grassAtLeast: 45 },
    },
    ice: {
        id: "ice",
        name: "冰河",
        label: "進階",
        asks: "算時間：每季一場暴風雪，只有聖域擋得住",
        rule: "blizzard",
        era: volatile(iceAgeEra, 0.62),
        herbivoreCount: 40,
        carnivoreCount: 7,
        severity: 1.3,
        refugeFloor: 0.15,
        manaTicks: 20,
        goals: { herdAtLeast: 40, herdAtMost: 40, grassAtLeast: 45 },
    },
    desert: {
        id: "desert",
        name: "沙漠",
        label: "困難",
        asks: "選地方：草只長在下過雨的地方，用過的地會乾裂",
        rule: "springs",
        era: volatile(desertEra, 0.06),
        herbivoreCount: 34,
        carnivoreCount: 6,
        severity: 1.6,
        refugeFloor: 0.25,
        manaTicks: 30,
        goals: { herdAtLeast: 40, herdAtMost: 40, grassAtLeast: 30 },
    },
};

// ---------------------------------------------------------------------------
// Run state
// ---------------------------------------------------------------------------

export type ChallengePhase = "playing" | "choosing" | "won" | "lost";

export interface Zone {
    x: number;
    y: number;
    radius: number;
    ticksLeft: number;
    ticksTotal: number;
}

export interface Fire {
    x: number;
    y: number;
    radius: number;
    ticksLeft: number;
}

/** Something the screen should show once. Drained by the renderer. */
export interface Cue {
    kind:
        | PowerId
        | "plague"
        | "fireStart"
        | "fireOut"
        | "arrival"
        | "stormSoon"
        | "storm"
        | "stormOver"
        | "springDry";
    x: number;
    y: number;
    radius: number;
}

export interface SeasonResult {
    season: number;
    oracleMet: boolean;
    oracleText: string;
    /** Share of the season both species spent in the balance band, 0..1. */
    balance: number;
    score: number;
}

export type CastResult = "ok" | "noMana" | "notPlaying" | "outside";

export interface ChallengeOptions {
    seed: number;
    difficulty?: DifficultyId;
    founderGenomes?: { herbivore?: Brain; carnivore?: Brain };
}

const START_MANA = 6;
const BASE_MAX_MANA = 10;
/** Power refills this much faster while both species are in the band. */
const BALANCE_MANA_BONUS = 1.6;
const ORACLE_MANA = 3;
const FIRE_MAX_RADIUS = 17;
const FIRE_TICKS = 260;
const PLAGUE_INTERVAL = 42;
const PLAGUE_REACH = 8;

function inside(at: { x: number; y: number }, zone: { x: number; y: number; radius: number }): boolean {
    return Math.hypot(at.x - zone.x, at.y - zone.y) <= zone.radius;
}

export class Challenge {
    readonly world: World;
    readonly difficulty: Difficulty;
    readonly seed: number;
    phase: ChallengePhase = "playing";
    /** 0-based season in progress. */
    season = 0;
    seasonTick = 0;
    mana = START_MANA;
    maxMana = BASE_MAX_MANA;
    oracle: Oracle;
    offers: Boon[] = [];
    zones: Zone[] = [];
    fires: Fire[] = [];
    readonly taken: BoonId[] = [];
    readonly results: SeasonResult[] = [];
    readonly cues: Cue[] = [];
    /** The scene's own rule: at most one of these is set. */
    readonly blizzards: Blizzards | null;
    readonly springs: Springs | null;

    /** Omens for every season, rolled at the start so they can be foretold. */
    private readonly omens: OmenId[][];
    private readonly deck: RNG;
    private readonly rng: RNG;
    private readonly sceneHost: SceneHost;
    private readonly baseRegrow: number;
    private balancedTicks = 0;
    private lastOracle = -1;
    /** Multipliers the boons move. */
    private manaRate = 1;
    private regrowRate = 1;
    private rainTufts = RAIN_TUFTS;
    private sanctuaryTicks = SANCTUARY_TICKS;
    private offeringPieces = OFFERING_PIECES;
    private lightningCost = POWERS.lightning.cost;

    constructor(options: ChallengeOptions) {
        this.seed = options.seed;
        this.difficulty = DIFFICULTIES[options.difficulty ?? "grassland"];
        // Two streams of its own, so where the player casts rain never shifts
        // which omens, oracles and boons a seed deals.
        this.deck = mulberry32((options.seed ^ 0x5eed) >>> 0);
        this.rng = mulberry32((options.seed ^ 0xd1ce) >>> 0);
        const { era, herbivoreCount, carnivoreCount } = this.difficulty;
        this.baseRegrow = era.plants.regrowPerTick ?? 0.6;
        this.world = new World({
            width: CHALLENGE_SIZE,
            height: CHALLENGE_SIZE,
            seed: options.seed,
            herbivoreCount,
            carnivoreCount,
            plantCount: 110,
            plantRegrowPerTick: this.baseRegrow,
            plantEnergy: era.plants.energy ?? 18,
            plantBites: 3,
            maxPlants: era.plants.maxPlants ?? 220,
            turnLength: 100,
            populationCap: 170,
            preyRefugeFloor: this.difficulty.refugeFloor,
            mateRange: 3,
            mutationRate: 0.06,
            mutationSigma: 0.35,
            brainSpec: DEFAULT_BRAIN_SPEC,
            plantSeasonLength: era.plants.seasonLength,
            plantSeasonDepth: era.plants.seasonDepth,
            plantSpread: 4,
            plantSpacing: 2,
            plantColoniseChance: 0.05,
            era,
            founderGenomes: options.founderGenomes,
            enableGodAgent: false,
            socialMode: "pack",
            socialCohesion: 0.6,
            juvenileDuration: 120,
        });
        this.world.recordIntervention("challenge");
        const { rule } = this.difficulty;
        this.blizzards = rule === "blizzard" ? new Blizzards() : null;
        this.springs = rule === "springs" ? new Springs() : null;
        this.sceneHost = this.hostScene();
        this.omens = this.rollOmens();
        this.oracle = this.rollOracle();
    }

    // ---- reading ----------------------------------------------------------

    population(kind: SpeciesKind): number {
        return this.world.populationOf(kind);
    }

    /** Omens in force this season (two of them in the last one). */
    get currentOmens(): Omen[] {
        return this.omensOf(this.season);
    }

    omensOf(season: number): Omen[] {
        return (this.omens[season] ?? []).map((id) => OMENS[id]);
    }

    seasonName(season = this.season): string {
        const year = Math.floor(season / SEASON_NAMES.length) === 0 ? "第一年" : "第二年";
        return `${year}・${SEASON_NAMES[season % SEASON_NAMES.length]}`;
    }

    costOf(power: PowerId): number {
        return power === "lightning" ? this.lightningCost : POWERS[power].cost;
    }

    isBalanced(kind: SpeciesKind): boolean {
        const [low, high] = BALANCE_BAND[kind];
        const count = this.population(kind);
        return count >= low && count <= high;
    }

    get seasonBalance(): number {
        return this.seasonTick > 0 ? this.balancedTicks / this.seasonTick : 0;
    }

    get score(): number {
        return this.results.reduce((sum, result) => sum + result.score, 0);
    }

    get oraclesMet(): number {
        return this.results.filter((result) => result.oracleMet).length;
    }

    get averageBalance(): number {
        if (this.results.length === 0) return 0;
        return this.results.reduce((sum, result) => sum + result.balance, 0) / this.results.length;
    }

    /** One star for winning, one for the oracles, one for keeping balance. */
    get stars(): number {
        if (this.phase !== "won") return 0;
        return 1 + (this.oraclesMet >= 5 ? 1 : 0) + (this.averageBalance >= 0.65 ? 1 : 0);
    }

    // ---- playing ----------------------------------------------------------

    /** Advance one tick. Does nothing unless a season is in progress. */
    step(): void {
        if (this.phase !== "playing") return;
        this.applyOmensBeforeTick();
        this.world.tickStep();
        this.applyOmensAfterTick();
        this.blizzards?.tick(this.sceneHost, this.season, this.seasonTick);
        this.springs?.tick(this.sceneHost);
        this.tickZones();
        this.tickFires();

        this.seasonTick++;
        const balanced = this.isBalanced("herbivore") && this.isBalanced("carnivore");
        if (balanced) this.balancedTicks++;
        const refill = (this.manaRate * (balanced ? BALANCE_MANA_BONUS : 1)) / this.difficulty.manaTicks;
        this.mana = Math.min(this.maxMana, this.mana + refill);

        // Rule 4 still holds: either species gone ends the run. Checked here
        // as well because a power or a disaster can take the last animal after
        // the world has already done its own check for the tick.
        if (this.extinctSpecies() !== null) {
            this.phase = "lost";
            return;
        }
        if (this.seasonTick >= SEASON_TICKS) this.finishSeason();
    }

    extinctSpecies(): SpeciesKind | null {
        if (this.population("herbivore") === 0) return "herbivore";
        if (this.population("carnivore") === 0) return "carnivore";
        return null;
    }

    /** Spend power on a spot of the map. */
    cast(power: PowerId, x: number, y: number): CastResult {
        if (this.phase !== "playing") return "notPlaying";
        if (x < 0 || y < 0 || x > CHALLENGE_SIZE || y > CHALLENGE_SIZE) return "outside";
        const cost = this.costOf(power);
        if (this.mana < cost) return "noMana";
        this.mana -= cost;
        const { radius } = POWERS[power];
        switch (power) {
            case "rain":
                this.castRain(x, y, radius);
                break;
            case "sanctuary":
                this.zones.push({ x, y, radius, ticksLeft: this.sanctuaryTicks, ticksTotal: this.sanctuaryTicks });
                break;
            case "offering":
                this.castOffering(x, y, radius);
                break;
            case "lightning":
                for (const entity of this.animalsWithin(x, y, radius)) this.world.cullEntity(entity, "lightning");
                break;
            default:
                return unhandled(power);
        }
        this.cues.push({ kind: power, x, y, radius });
        this.world.recordIntervention(`cast:${power}`);
        return "ok";
    }

    /** Take one of the three offers and start the next season. */
    chooseBoon(id: BoonId): boolean {
        if (this.phase !== "choosing" || !this.offers.some((boon) => boon.id === id)) return false;
        this.applyBoon(id);
        this.taken.push(id);
        this.world.recordIntervention(`boon:${id}`);
        this.offers = [];
        this.season++;
        this.seasonTick = 0;
        this.balancedTicks = 0;
        this.fires = [];
        this.oracle = this.rollOracle();
        this.phase = "playing";
        return true;
    }

    /** Hand over everything that happened since the last call. */
    drainCues(): Cue[] {
        return this.cues.splice(0);
    }

    // ---- seasons ----------------------------------------------------------

    private finishSeason(): void {
        const oracleMet = this.oracle.met(this);
        const balanceShare = this.seasonBalance;
        this.results.push({
            season: this.season,
            oracleMet,
            oracleText: this.oracle.text,
            balance: balanceShare,
            score: 100 + Math.round(balanceShare * 100) + (oracleMet ? 100 : 0),
        });
        if (oracleMet) this.mana = Math.min(this.maxMana, this.mana + ORACLE_MANA);
        if (this.season + 1 >= SEASON_COUNT) {
            this.phase = "won";
            return;
        }
        this.offers = this.rollOffers();
        this.phase = "choosing";
    }

    /** The first season is calm, then every disaster once before any repeats,
     * and two at once to finish on. */
    private rollOmens(): OmenId[][] {
        const seasons: OmenId[][] = [["calm"]];
        for (const omen of this.shuffled(DISASTERS)) seasons.push([omen]);
        seasons.push(this.shuffled(DISASTERS.filter((id) => id !== "bounty")).slice(0, 2));
        return seasons;
    }

    private rollOracle(): Oracle {
        let index = randInt(this.deck, 0, ORACLES.length);
        if (index === this.lastOracle) index = (index + 1) % ORACLES.length;
        this.lastOracle = index;
        return ORACLES[index](this.difficulty.goals);
    }

    private rollOffers(): Boon[] {
        const pool = Object.values(BOONS).filter((boon) => boon.repeatable || !this.taken.includes(boon.id));
        const offers = this.shuffled(pool).slice(0, 3);
        // A species on the edge always gets a way back on the table, so a bad
        // season is a problem to solve and not a coin toss already lost.
        const rescue = this.rescueBoon();
        if (rescue && !offers.some((boon) => boon.id === rescue)) offers[0] = BOONS[rescue];
        return offers;
    }

    private rescueBoon(): BoonId | null {
        if (this.population("carnivore") <= ENDANGERED.carnivore) return "newPack";
        if (this.population("herbivore") <= ENDANGERED.herbivore) return "newHerd";
        return null;
    }

    private shuffled<T>(items: readonly T[]): T[] {
        const cards = [...items];
        for (let i = cards.length - 1; i > 0; i--) {
            const j = randInt(this.deck, 0, i + 1);
            [cards[i], cards[j]] = [cards[j], cards[i]];
        }
        return cards;
    }

    // ---- boons ------------------------------------------------------------

    private applyBoon(id: BoonId): void {
        switch (id) {
            case "heavyRain":
                this.rainTufts += 8;
                break;
            case "longSanctuary":
                this.sanctuaryTicks = Math.round(this.sanctuaryTicks * 1.6);
                break;
            case "feast":
                this.offeringPieces += 2;
                break;
            case "thriftyBolt":
                this.lightningCost = 2;
                break;
            case "wellspring":
                this.manaRate *= 1.25;
                break;
            case "vessel":
                this.maxMana += 4;
                this.mana = this.maxMana;
                break;
            case "fertile":
                this.regrowRate *= 1.2;
                break;
            case "newHerd":
                this.arrive("herbivore", 14);
                break;
            case "newPack":
                this.arrive("carnivore", 4);
                break;
            case "thickCoat":
                this.scaleMoveCost("herbivore", 0.75);
                break;
            case "leanHunter":
                this.scaleMoveCost("carnivore", 0.8);
                break;
            case "sageHerbivore":
                this.teach("herbivore");
                break;
            case "sageCarnivore":
                this.teach("carnivore");
                break;
            default:
                unhandled(id);
        }
    }

    /**
     * A run seeded from an era gets its own copy of the species numbers, and
     * every animal in it points at that copy — so one edit reaches the living
     * and everything born later, without leaking into the next run.
     */
    private scaleMoveCost(kind: SpeciesKind, factor: number): void {
        const species = kind === "herbivore" ? this.world.herbSpecies : this.world.carnSpecies;
        species.moveCost *= factor;
    }

    /** Copy the best forager's brain to its whole species. Judged by food per
     * tick lived, so a long life is not mistaken for a skilled one. */
    private teach(kind: SpeciesKind): void {
        const living = this.world.entities.filter((e) => e.alive && e.species.kind === kind);
        const seasoned = living.filter((e) => e.age >= 120);
        const pool = seasoned.length > 0 ? seasoned : living;
        if (pool.length === 0) return;
        const skill = (e: Entity): number => e.fitness / Math.max(1, e.age);
        const sage = pool.reduce((best, e) => (skill(e) > skill(best) ? e : best), pool[0]);
        for (const entity of living) {
            if (entity !== sage) entity.brain = sage.brain.clone();
        }
    }

    /** A group walks in together from somewhere along the edge. */
    private arrive(kind: SpeciesKind, count: number): void {
        const along = randRange(this.rng, 12, CHALLENGE_SIZE - 12);
        const near = this.rng() < 0.5 ? 5 : CHALLENGE_SIZE - 5;
        const at = this.rng() < 0.5 ? { x: along, y: near } : { x: near, y: along };
        const living = this.world.entities.filter((e) => e.alive && e.species.kind === kind);
        for (let i = 0; i < count; i++) {
            const brain = living.length > 0 ? pick(this.rng, living).brain : undefined;
            this.world.spawnDivineEntity(
                kind,
                { x: at.x + randRange(this.rng, -5, 5), y: at.y + randRange(this.rng, -5, 5) },
                brain,
                60,
            );
        }
        this.cues.push({ kind: "arrival", ...at, radius: 9 });
    }

    // ---- powers -----------------------------------------------------------

    private castRain(x: number, y: number, radius: number): void {
        for (let i = 0; i < this.rainTufts; i++) {
            const angle = randRange(this.rng, 0, Math.PI * 2);
            const reach = Math.sqrt(this.rng()) * radius;
            const spot = { x: x + Math.cos(angle) * reach, y: y + Math.sin(angle) * reach };
            if (!this.springs?.isCracked(spot)) this.world.spawnPlantAt(spot.x, spot.y);
        }
        this.springs?.open(x, y, radius);
        const doused = this.fires.filter((fire) => Math.hypot(fire.x - x, fire.y - y) <= radius + fire.radius * 0.5);
        for (const fire of doused) this.cues.push({ kind: "fireOut", x: fire.x, y: fire.y, radius: fire.radius });
        this.fires = this.fires.filter((fire) => !doused.includes(fire));
    }

    private castOffering(x: number, y: number, radius: number): void {
        for (let i = 0; i < this.offeringPieces; i++) {
            const angle = (i / this.offeringPieces) * Math.PI * 2;
            const reach = radius * 0.5;
            this.world.spawnCarrionAt(
                x + Math.cos(angle) * reach,
                y + Math.sin(angle) * reach,
                OFFERING_ENERGY,
                -1,
                0,
                "offering",
            );
        }
    }

    private animalsWithin(x: number, y: number, radius: number): Entity[] {
        return this.world.entities.filter((e) => e.alive && Math.hypot(e.pos.x - x, e.pos.y - y) <= radius);
    }

    private sheltered(at: { x: number; y: number }): boolean {
        return this.zones.some((zone) => inside(at, zone));
    }

    /** Push predators out to where they cannot reach anything in the circle. */
    private tickZones(): void {
        for (const zone of this.zones) {
            zone.ticksLeft--;
            for (const entity of this.world.entities) {
                if (!entity.alive || entity.species.kind !== "carnivore") continue;
                const dx = entity.pos.x - zone.x;
                const dy = entity.pos.y - zone.y;
                const distance = Math.hypot(dx, dy);
                const keepOut = zone.radius + entity.species.eatRadius;
                if (distance >= keepOut) continue;
                const angle = distance > 0.001 ? Math.atan2(dy, dx) : entity.angle;
                // Walked out rather than teleported: a few units a tick.
                const next = Math.min(keepOut, distance + entity.species.speed * 2);
                entity.pos.x = clampToWorld(zone.x + Math.cos(angle) * next);
                entity.pos.y = clampToWorld(zone.y + Math.sin(angle) * next);
                entity.angle = angle;
            }
        }
        this.zones = this.zones.filter((zone) => zone.ticksLeft > 0);
    }

    // ---- omens ------------------------------------------------------------

    private has(omen: OmenId): boolean {
        return this.omens[this.season]?.includes(omen) ?? false;
    }

    /** Year two hits harder than year one. */
    private get severity(): number {
        return this.difficulty.severity * (this.season >= SEASON_NAMES.length ? 1.25 : 1);
    }

    /** What the scene rules may see of this run, always as it is right now. */
    private hostScene(): SceneHost {
        const severity = (): number => this.severity;
        const growth = (): number => this.growth * this.seasonGrowth;
        return {
            world: this.world,
            rng: this.rng,
            size: CHALLENGE_SIZE,
            get severity() {
                return severity();
            },
            get growth() {
                return growth();
            },
            sheltered: (at) => this.sheltered(at),
            announce: (kind, x, y, radius) => this.cues.push({ kind, x, y, radius }),
        };
    }

    /** How fast grass grows against the scene's normal: boons, then the omen. */
    private get growth(): number {
        let growth = this.regrowRate;
        if (this.has("drought")) growth *= 0.25 / this.severity;
        if (this.has("bounty")) growth *= 2;
        return growth;
    }

    /** The plant cycle's own multiplier, the one World applies to its grass. */
    private get seasonGrowth(): number {
        const { seasonLength = 0, seasonDepth = 0.5 } = this.difficulty.era.plants;
        return seasonalRegrowMultiplier(this.world.tick, seasonLength, seasonDepth);
    }

    private applyOmensBeforeTick(): void {
        this.world.plantParams.regrowPerTick = this.baseRegrow * this.growth;
    }

    private applyOmensAfterTick(): void {
        if (this.has("cold")) this.applyCold();
        if (this.has("plague") && this.seasonTick > 0 && this.seasonTick % PLAGUE_INTERVAL === 0) this.applyPlague();
        if (this.has("invasion") && this.seasonTick === 40) {
            this.arrive("carnivore", Math.round(5 * this.severity));
        }
        if (this.has("wildfire") && (this.seasonTick === 40 || this.seasonTick === 210)) this.startFire();
    }

    private applyCold(): void {
        for (const entity of this.world.entities) {
            if (!entity.alive || this.sheltered(entity.pos)) continue;
            const drain = entity.species.kind === "herbivore" ? 0.12 : 0.1;
            entity.energy = Math.max(0, entity.energy - drain * this.severity);
        }
    }

    /** Sickness breaks out where herbivores are packed the tightest. */
    private applyPlague(): void {
        const herd = this.world.entities.filter(
            (e) => e.alive && e.species.kind === "herbivore" && !this.sheltered(e.pos),
        );
        let worst: Entity | null = null;
        let crowd: Entity[] = [];
        for (const entity of herd) {
            const near = herd.filter((other) => Math.hypot(other.pos.x - entity.pos.x, other.pos.y - entity.pos.y) <= PLAGUE_REACH);
            if (near.length > crowd.length) {
                worst = entity;
                crowd = near;
            }
        }
        if (!worst || crowd.length < 4) return;
        const toll = Math.min(crowd.length, Math.ceil(crowd.length * 0.4 * this.severity));
        for (const entity of crowd.slice(0, toll)) this.world.cullEntity(entity, "plague");
        this.cues.push({ kind: "plague", x: worst.pos.x, y: worst.pos.y, radius: PLAGUE_REACH });
    }

    /** Fire starts on grass, because that is what burns. */
    private startFire(): void {
        const plants = this.world.plants.filter(
            (p) => p.alive && p.x > 12 && p.y > 12 && p.x < CHALLENGE_SIZE - 12 && p.y < CHALLENGE_SIZE - 12,
        );
        const at = plants.length > 0 ? pick(this.rng, plants) : { x: CHALLENGE_SIZE / 2, y: CHALLENGE_SIZE / 2 };
        this.fires.push({ x: at.x, y: at.y, radius: 3, ticksLeft: FIRE_TICKS });
        this.cues.push({ kind: "fireStart", x: at.x, y: at.y, radius: 6 });
    }

    private tickFires(): void {
        for (const fire of this.fires) {
            fire.ticksLeft--;
            fire.radius = Math.min(FIRE_MAX_RADIUS, fire.radius + 0.075 * this.severity);
            for (const plant of this.world.plants) {
                if (plant.alive && inside(plant, fire) && !this.sheltered(plant) && this.rng() < 0.08) plant.alive = false;
            }
            for (const entity of this.world.entities) {
                if (!entity.alive || !inside(entity.pos, fire) || this.sheltered(entity.pos)) continue;
                entity.energy = Math.max(0, entity.energy - 1.1 * this.severity);
                if (entity.energy <= 0) this.world.cullEntity(entity, "wildfire");
            }
        }
        this.fires = this.fires.filter((fire) => fire.ticksLeft > 0);
    }
}

/** Reaching this is a compile error: every case of the union has its own. */
function unhandled(value: never): never {
    throw new Error(`Unhandled challenge case: ${String(value)}`);
}

function clampToWorld(value: number): number {
    return Math.min(CHALLENGE_SIZE - 0.5, Math.max(0.5, value));
}
