/**
 * What makes each challenge scene its own game. The grassland has no rule of
 * its own: it is where the player learns to keep two numbers in balance. The
 * ice age is about time (a storm is announced, and only a sanctuary stops it),
 * the desert is about place (grass grows only where the player lets it rain,
 * and never twice in a row on the same ground).
 *
 * Both rules are pure simulation like the rest of challenge mode, and both act
 * on the challenge's own World only. See docs/game-rules.md 〈三個場景〉.
 */
import { randRange, type RNG } from "./rng";
import type { World } from "./world";

export type SceneRuleId = "balance" | "blizzard" | "springs";

/** How hard the scene rules bite; set with the scripted players. */
export const SCENE_TUNING = {
    /**
     * Energy a storm takes per tick from an animal caught in it. Grazers lose
     * nearly everything; predators barely feel it, because a sanctuary shuts
     * them out and a storm that killed them too would leave no right answer.
     */
    stormDrain: { herbivore: 5.5, carnivore: 0.2 },
    /** The first storm of a run, which is there to be learned from. */
    firstStorm: 0.55,
    /** Chance per tick that a tuft caught in it freezes. */
    stormGrassLoss: 0.02,
    /** Tufts a spring grows per tick, before the season and the omen. */
    springGrowth: 0.12,
    springTicks: 220,
    /** How long the ground stays cracked once its spring runs dry. */
    crackedTicks: 330,
};

interface Spot {
    x: number;
    y: number;
}

/** The part of a running challenge that a scene rule needs. */
export interface SceneHost {
    readonly world: World;
    readonly rng: RNG;
    /** Side of the square world. */
    readonly size: number;
    /** How hard disasters hit right now. */
    readonly severity: number;
    /** Grass growth against the scene's normal, e.g. 2 in a bounty season. */
    readonly growth: number;
    sheltered(at: Spot): boolean;
    announce(kind: "stormSoon" | "storm" | "stormOver" | "springDry", x: number, y: number, radius: number): void;
}

/** Ticks between the warning and the storm reaching the map (about 7 s). */
export const STORM_WARNING = 98;
/** How deep the moving wall of snow is, and how far it goes in a tick. */
export const STORM_DEPTH = 22;
export const STORM_SPEED = 1.4;
/** When in a season the warning is given. */
const STORM_AT = 150;

/** A wall of snow that crosses the whole map from one edge to the other. */
export interface Storm {
    /** The axis it travels along, and which way. */
    axis: "x" | "y";
    forward: boolean;
    /** Ticks until it reaches the map; 0 once it is on it. */
    warning: number;
    /** How far its leading edge has come. */
    front: number;
}

export class Blizzards {
    storm: Storm | null = null;
    /** Grazers the last storm passed over while they stood in a sanctuary. */
    readonly shielded = new Set<number>();

    tick(host: SceneHost, season: number, seasonTick: number): void {
        if (seasonTick === STORM_AT) {
            this.storm = { axis: host.rng() < 0.5 ? "x" : "y", forward: host.rng() < 0.5, warning: STORM_WARNING, front: 0 };
            this.shielded.clear();
            host.announce("stormSoon", host.size / 2, host.size / 2, host.size / 2);
        }
        const { storm } = this;
        if (!storm) return;
        if (storm.warning > 0) {
            storm.warning--;
            if (storm.warning === 0) host.announce("storm", host.size / 2, host.size / 2, host.size / 2);
            return;
        }
        storm.front += STORM_SPEED;
        this.blow(host, season === 0 ? SCENE_TUNING.firstStorm : 1);
        if (storm.front >= host.size + STORM_DEPTH) {
            this.storm = null;
            host.announce("stormOver", host.size / 2, host.size / 2, host.size / 2);
        }
    }

    /** Whether the snow is over this spot right now. */
    covers(at: Spot, size: number): boolean {
        const { storm } = this;
        if (!storm || storm.warning > 0) return false;
        const travelled = storm.forward ? at[storm.axis] : size - at[storm.axis];
        return travelled <= storm.front && travelled >= storm.front - STORM_DEPTH;
    }

    private blow(host: SceneHost, strength: number): void {
        const { stormDrain, stormGrassLoss } = SCENE_TUNING;
        for (const entity of host.world.entities) {
            if (!entity.alive || !this.covers(entity.pos, host.size)) continue;
            if (host.sheltered(entity.pos)) {
                if (entity.species.kind === "herbivore") this.shielded.add(entity.id);
                continue;
            }
            entity.energy = Math.max(0, entity.energy - stormDrain[entity.species.kind] * host.severity * strength);
            if (entity.energy <= 0) host.world.cullEntity(entity, "blizzard");
        }
        for (const plant of host.world.plants) {
            if (!plant.alive || !this.covers(plant, host.size) || host.sheltered(plant)) continue;
            if (host.rng() < stormGrassLoss) plant.alive = false;
        }
    }
}

export interface Ground extends Spot {
    radius: number;
    ticksLeft: number;
    ticksTotal: number;
}

export class Springs {
    /** Where it rained lately: grass keeps coming up here. */
    wet: Ground[] = [];
    /** Where a spring ran dry: nothing takes root here for a while. */
    cracked: Ground[] = [];
    private pending = 0;

    isCracked(at: Spot): boolean {
        return this.cracked.some((ground) => within(at, ground));
    }

    /** Rain fell: this ground is a spring from now on, or stays one longer. */
    open(x: number, y: number, radius: number): void {
        const ticks = SCENE_TUNING.springTicks;
        this.wet.push({ x, y, radius, ticksLeft: ticks, ticksTotal: ticks });
    }

    tick(host: SceneHost): void {
        this.pending += SCENE_TUNING.springGrowth * host.growth;
        while (this.pending >= 1) {
            this.pending--;
            for (const spring of this.wet) this.sprout(host, spring);
        }
        for (const ground of [...this.wet, ...this.cracked]) ground.ticksLeft--;
        for (const spring of this.wet) {
            if (spring.ticksLeft > 0) continue;
            const ticks = SCENE_TUNING.crackedTicks;
            this.cracked.push({ ...spring, ticksLeft: ticks, ticksTotal: ticks });
            host.announce("springDry", spring.x, spring.y, spring.radius);
        }
        this.wet = this.wet.filter((ground) => ground.ticksLeft > 0);
        this.cracked = this.cracked.filter((ground) => ground.ticksLeft > 0);
    }

    private sprout(host: SceneHost, spring: Ground): void {
        const angle = randRange(host.rng, 0, Math.PI * 2);
        const reach = Math.sqrt(host.rng()) * spring.radius;
        const spot = { x: spring.x + Math.cos(angle) * reach, y: spring.y + Math.sin(angle) * reach };
        if (!this.isCracked(spot)) host.world.spawnPlantAt(spot.x, spot.y);
    }
}

function within(at: Spot, ground: Ground): boolean {
    return Math.hypot(at.x - ground.x, at.y - ground.y) <= ground.radius;
}
