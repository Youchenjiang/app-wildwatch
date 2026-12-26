import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSoundBoard } from "../src/challenge/sound";
import { SAMPLE_RATE, SOUND_IDS, synthesize } from "../src/challenge/synth";

/** Share of a sound's energy above a frequency, by a one-pole high-pass. */
function shareAbove(samples: Float32Array, hertz: number): number {
    const keep = Math.exp((-2 * Math.PI * hertz) / SAMPLE_RATE);
    let low = 0;
    let high = 0;
    let total = 0;
    for (const sample of samples) {
        low = keep * low + (1 - keep) * sample;
        high += (sample - low) ** 2;
        total += sample ** 2;
    }
    return high / total;
}

describe("challenge sounds", () => {
    it.each(SOUND_IDS)("%s is audible, never clips, and ends in silence", (id) => {
        const samples = synthesize(id);
        const peak = samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
        expect(peak).toBeGreaterThan(0.25);
        expect(peak).toBeLessThanOrEqual(0.8);
        expect(samples.length / SAMPLE_RATE).toBeLessThan(5);
        expect(Math.abs(samples[0])).toBeLessThan(0.05);
        expect(Math.abs(samples[samples.length - 1])).toBeLessThan(0.01);
        // A phone speaker has to have something it can actually play.
        expect(shareAbove(samples, 250)).toBeGreaterThan(0.3);
    });

    it("computes the same sound every time", () => {
        expect(synthesize("rain")).toEqual(synthesize("rain"));
    });
});

describe("challenge sound board", () => {
    let started: number;
    let state: "suspended" | "running";
    let clock: number;
    let allow: boolean;

    /** Just enough of an AudioContext to count what gets played. */
    function fakeAudio() {
        return {
            destination: {},
            get state() {
                return state;
            },
            createDynamicsCompressor: () => ({ connect: vi.fn() }),
            createGain: () => ({ gain: { value: 1 }, connect: vi.fn() }),
            createBuffer: (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
            createBufferSource: () => ({ buffer: null, connect: vi.fn(), start: () => started++ }),
            resume(): Promise<void> {
                if (!allow) return Promise.reject(new Error("NotAllowedError"));
                state = "running";
                return Promise.resolve();
            },
            suspend(): Promise<void> {
                state = "suspended";
                return Promise.resolve();
            },
            close: () => Promise.resolve(),
        };
    }

    beforeEach(() => {
        started = 0;
        state = "suspended";
        clock = 1000;
        allow = true;
        const store = new Map<string, string>();
        vi.stubGlobal("AudioContext", vi.fn(fakeAudio));
        vi.stubGlobal("performance", { now: () => clock });
        vi.stubGlobal("localStorage", {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => store.set(key, value),
        });
    });
    afterEach(() => vi.unstubAllGlobals());

    it("stays silent until a touch, then plays that touch's own sound", async () => {
        const board = createSoundBoard();
        board.play("select");
        expect(started).toBe(0);
        board.unlock();
        board.play("select");
        await Promise.resolve();
        expect(started).toBe(1);
        clock += 1000;
        board.play("rain");
        expect(started).toBe(2);
    });

    it("does not pile the same sound on top of itself", async () => {
        const board = createSoundBoard();
        board.unlock();
        await Promise.resolve();
        for (let i = 0; i < 5; i++) board.play("arrival");
        expect(started).toBe(1);
    });

    it("remembers being muted, and comes back when asked", async () => {
        createSoundBoard().setMuted(true);
        const board = createSoundBoard();
        expect(board.muted).toBe(true);
        board.unlock();
        board.play("rain");
        await Promise.resolve();
        expect(started).toBe(0);
        board.setMuted(false);
        board.play("rain");
        await Promise.resolve();
        expect(started).toBe(1);
        expect(createSoundBoard().muted).toBe(false);
    });

    it("carries on in silence when audio is refused, missing or has no storage", async () => {
        allow = false;
        const refused = createSoundBoard();
        refused.unlock();
        refused.play("win");
        await Promise.resolve();
        // Node has no AudioContext of its own, like a browser without audio.
        vi.unstubAllGlobals();
        expect("AudioContext" in globalThis).toBe(false);
        vi.stubGlobal("localStorage", null);
        const missing = createSoundBoard();
        expect(() => {
            missing.unlock();
            missing.play("win");
            missing.setMuted(true);
            missing.setMuted(false);
            missing.suspend();
            missing.dispose();
        }).not.toThrow();
        expect(started).toBe(0);
    });
});
