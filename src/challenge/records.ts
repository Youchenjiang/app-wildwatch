/** Best results per difficulty, kept in this browser only. */
import type { DifficultyId } from "../sim/challenge";

export interface BestRun {
    score: number;
    stars: number;
}

const STORAGE_KEY = "wildwatch.challenge.best";

export function loadBest(): Partial<Record<DifficultyId, BestRun>> {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
        return parsed !== null && typeof parsed === "object" ? (parsed as Partial<Record<DifficultyId, BestRun>>) : {};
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
