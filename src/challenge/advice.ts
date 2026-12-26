/**
 * What the challenge screen says in words: one line of advice while playing,
 * and why a run was lost. Pure functions, so they can be tested without a page.
 */
import { BALANCE_BAND, CHALLENGE_TICKS_PER_SECOND, ENDANGERED, SEASON_TICKS, type Challenge } from "../sim/challenge";
import type { SpeciesKind } from "../sim/types";

export const KIND_NAMES: Record<SpeciesKind, string> = { herbivore: "草食", carnivore: "肉食" };

/** Below this many tufts the grazers are about to go hungry. */
const BARE_GROUND = 14;

export interface Advice {
    text: string;
    urgent: boolean;
}

/** The most pressing thing to know right now; danger first, then the omen. */
export function advise(challenge: Challenge): Advice {
    const herbivores = challenge.population("herbivore");
    const carnivores = challenge.population("carnivore");
    if (challenge.fires.length > 0) return { text: "野火正在蔓延，把甘霖下在火上", urgent: true };
    const storm = stormAdvice(challenge);
    if (storm) return storm;
    if (carnivores <= ENDANGERED.carnivore) return { text: `肉食只剩 ${carnivores} 隻，把祭肉丟到牠們旁邊`, urgent: true };
    if (herbivores <= ENDANGERED.herbivore) return { text: `草食只剩 ${herbivores} 隻，用聖域護住牠們`, urgent: true };
    if (carnivores > BALANCE_BAND.carnivore[1]) return { text: "肉食太多，草食快被吃光了，考慮天雷", urgent: false };
    if (herbivores > BALANCE_BAND.herbivore[1]) return { text: "草食太多，草會被吃光，考慮天雷", urgent: false };
    if (challenge.world.plants.length < BARE_GROUND) return { text: "草快被吃光了，在草食附近下甘霖", urgent: false };
    const spring = springAdvice(challenge);
    if (spring) return spring;
    if (challenge.season === 0 && challenge.seasonTick < SEASON_TICKS / 2) {
        return { text: "選一種神力，再點地圖施放", urgent: false };
    }
    return { text: challenge.currentOmens.map((omen) => omen.tip).join("；"), urgent: false };
}

/** Ice age: the countdown to the storm, then where a sanctuary still helps. */
function stormAdvice(challenge: Challenge): Advice | null {
    const storm = challenge.blizzards?.storm;
    if (!storm) return null;
    if (storm.warning > 0) {
        const seconds = Math.ceil(storm.warning / CHALLENGE_TICKS_PER_SECOND);
        return { text: `暴風雪 ${seconds} 秒後到，用聖域罩住草食`, urgent: true };
    }
    return { text: "暴風雪來了，護住還沒被掃到的草食", urgent: true };
}

/** Desert: without a spring there will be no grass at all. */
function springAdvice(challenge: Challenge): Advice | null {
    const { springs } = challenge;
    if (!springs) return null;
    const lasting = springs.wet.filter((ground) => ground.ticksLeft > ground.ticksTotal / 4);
    if (lasting.length > 0) return null;
    const text = springs.wet.length > 0 ? "水窪快乾了，在旁邊的新地方下甘霖" : "沒有水窪就長不出草，在草食旁邊下甘霖";
    return { text, urgent: springs.wet.length === 0 };
}

const CAUSE_NAMES: Record<string, string> = {
    starvation: "餓死",
    "old age": "老死",
    preyed: "被獵食",
    lightning: "被天雷擊中",
    plague: "病死",
    wildfire: "被野火燒死",
    blizzard: "被暴風雪凍死",
};

/** The two causes that took the most of a species, e.g. "餓死 21 隻、老死 4 隻". */
export function causeSummary(causes: Record<string, number>): string {
    return Object.entries(causes)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([cause, count]) => `${CAUSE_NAMES[cause] ?? cause} ${count} 隻`)
        .join("、");
}
