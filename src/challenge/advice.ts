/**
 * What the challenge screen says while playing: the one most pressing thing,
 * and why a run was lost. No page needed, so it can be tested without one.
 */
import { BALANCE_BAND, CHALLENGE_TICKS_PER_SECOND, ENDANGERED, SEASON_TICKS, type Challenge } from "../sim/challenge";
import { words } from "../i18n";

/** Below this many tufts the grazers are about to go hungry. */
const BARE_GROUND = 14;

export interface Advice {
    text: string;
    urgent: boolean;
}

/** The most pressing thing to know right now; danger first, then the omen. */
export function advise(challenge: Challenge): Advice {
    const { advice: say, omens: tips } = words().challenge;
    const herbivores = challenge.population("herbivore");
    const carnivores = challenge.population("carnivore");
    if (challenge.fires.length > 0) return { text: say.fire, urgent: true };
    const storm = stormAdvice(challenge);
    if (storm) return storm;
    if (carnivores <= ENDANGERED.carnivore) return { text: say.fewCarnivores(carnivores), urgent: true };
    if (herbivores <= ENDANGERED.herbivore) return { text: say.fewHerbivores(herbivores), urgent: true };
    if (carnivores > BALANCE_BAND.carnivore[1]) return { text: say.manyCarnivores, urgent: false };
    if (herbivores > BALANCE_BAND.herbivore[1]) return { text: say.manyHerbivores, urgent: false };
    if (challenge.world.plants.length < BARE_GROUND) return { text: say.bareGround, urgent: false };
    const spring = springAdvice(challenge);
    if (spring) return spring;
    if (challenge.season === 0 && challenge.seasonTick < SEASON_TICKS / 2) {
        return { text: say.first, urgent: false };
    }
    return { text: challenge.currentOmens.map((omen) => tips[omen.id].tip).join(say.tipJoin), urgent: false };
}

/** Ice age: the countdown to the storm, then where a sanctuary still helps. */
function stormAdvice(challenge: Challenge): Advice | null {
    const storm = challenge.blizzards?.storm;
    if (!storm) return null;
    if (storm.warning > 0) {
        const seconds = Math.ceil(storm.warning / CHALLENGE_TICKS_PER_SECOND);
        return { text: words().challenge.advice.stormSoon(seconds), urgent: true };
    }
    return { text: words().challenge.advice.storm, urgent: true };
}

/** Desert: without a spring there will be no grass at all. */
function springAdvice(challenge: Challenge): Advice | null {
    const { springs } = challenge;
    if (!springs) return null;
    const { advice: say } = words().challenge;
    const lasting = springs.wet.filter((ground) => ground.ticksLeft > ground.ticksTotal / 4);
    if (lasting.length > 0) return null;
    const text = springs.wet.length > 0 ? say.springFading : say.noSpring;
    return { text, urgent: springs.wet.length === 0 };
}

/** The two causes that took the most of a species, e.g. "餓死 21 隻、老死 4 隻". */
export function causeSummary(causes: Record<string, number>): string {
    const { deaths, challenge } = words();
    return Object.entries(causes)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([cause, count]) => challenge.result.cause(deaths[cause] ?? cause, count))
        .join(challenge.result.causeJoin);
}
