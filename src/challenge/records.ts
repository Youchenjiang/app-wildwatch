/** Best results per difficulty, kept in this browser only. */
import { DIFFICULTIES, type DifficultyId } from "../sim/challenge";

export interface BestRun {
    score: number;
    stars: number;
}

const STORAGE_KEY = "wildwatch.challenge.best";
const MOST_STARS = 3;

/** What was stored for one scene, if it is a result this game can have had. */
function asBestRun(stored: unknown): BestRun | null {
    if (typeof stored !== "object" || stored === null) return null;
    const { score, stars } = stored as Partial<Record<keyof BestRun, unknown>>;
    if (typeof score !== "number" || typeof stars !== "number") return null;
    if (!Number.isInteger(score) || !Number.isInteger(stars) || stars < 0 || stars > MOST_STARS) return null;
    return { score, stars };
}

/** Anything can end up in a browser's storage, so only real results come out. */
export function loadBest(): Partial<Record<DifficultyId, BestRun>> {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
        const best: Partial<Record<DifficultyId, BestRun>> = {};
        for (const id of Object.keys(DIFFICULTIES) as DifficultyId[]) {
            const run = asBestRun((parsed as Record<string, unknown> | null)?.[id]);
            if (run) best[id] = run;
        }
        return best;
    } catch {
        // Storage can be missing, blocked or hold something else entirely.
        return {};
    }
}

/** Keep the run if it beats the stored one. Returns whether it did. */
export function saveBest(difficulty: DifficultyId, run: BestRun): boolean {
    const best = loadBest();
    const previous = best[difficulty];
    const better = !previous || run.stars > previous.stars || (run.stars === previous.stars && run.score > previous.score);
    if (!better) return false;
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...best, [difficulty]: run }));
    } catch {
        // Not being able to keep a record is no reason to stop the game.
    }
    return true;
}
