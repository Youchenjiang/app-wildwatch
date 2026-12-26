/**
 * Challenge mode's sounds, computed sample by sample instead of loaded: there
 * is nothing to download, nothing to license, and a test can look at every
 * sample. Pure functions; `sound.ts` is what talks to the browser.
 *
 * Phone speakers give almost nothing below about 250 Hz, so even the heavy
 * sounds (thunder, a landing offering) carry something above it.
 */
import type { Cue } from "../sim/challenge";
import { mulberry32, type RNG } from "../sim/rng";

/** Plenty for these sounds, and half the work of CD rate. */
export const SAMPLE_RATE = 22050;

export type SoundId = Cue["kind"] | "select" | "refuse" | "danger" | "season" | "boon" | "win" | "lose";

interface Tone {
    at?: number;
    length: number;
    from: number;
    to?: number;
    gain?: number;
    /** Seconds to full volume; short is a strike, long is a swell. */
    attack?: number;
    /** 0 is a pure sine; higher adds overtones and an edge. */
    edge?: number;
    /** Vibrato, in cycles a second. */
    wobble?: number;
}

interface Hiss {
    at?: number;
    length: number;
    /** Low-pass corner in Hz, gliding from one to the other. */
    from: number;
    to?: number;
    gain?: number;
    attack?: number;
    /** Slow swelling, in cycles a second: gusts of wind. */
    gust?: number;
}

class Tape {
    readonly samples: Float32Array;
    private readonly rng: RNG;

    constructor(seconds: number, seed: number) {
        this.samples = new Float32Array(Math.ceil(seconds * SAMPLE_RATE));
        this.rng = mulberry32(seed);
    }

    /** A random number between two others, the same on every run. */
    between(low: number, high: number): number {
        return low + (high - low) * this.rng();
    }

    tone({ at = 0, length, from, to = from, gain = 1, attack = 0.006, edge = 0, wobble = 0 }: Tone): this {
        let phase = 0;
        this.fill(at, length, attack, (share, time) => {
            const bend = wobble > 0 ? 1 + 0.03 * Math.sin(time * wobble * Math.PI * 2) : 1;
            phase += (from * (to / from) ** share * bend * Math.PI * 2) / SAMPLE_RATE;
            const overtones = edge > 0 ? edge * (Math.sin(phase * 2) / 2 + Math.sin(phase * 3) / 3) : 0;
            return gain * (Math.sin(phase) + overtones);
        });
        return this;
    }

    hiss({ at = 0, length, from, to = from, gain = 1, attack = 0.006, gust = 0 }: Hiss): this {
        let low = 0;
        this.fill(at, length, attack, (share, time) => {
            const corner = from * (to / from) ** share;
            low += (1 - Math.exp((-2 * Math.PI * corner) / SAMPLE_RATE)) * (this.rng() * 2 - 1 - low);
            const swell = gust > 0 ? 0.65 + 0.35 * Math.sin(time * gust * Math.PI * 2) : 1;
            return gain * low * swell;
        });
        return this;
    }

    /** Scale the loudest sample to `peak`, so no sound can clip. */
    level(peak: number): Float32Array {
        let loudest = 0;
        for (const sample of this.samples) loudest = Math.max(loudest, Math.abs(sample));
        if (loudest > 0) for (let i = 0; i < this.samples.length; i++) this.samples[i] *= peak / loudest;
        return this.samples;
    }

    private fill(at: number, length: number, attack: number, sampleAt: (share: number, time: number) => number): void {
        const start = Math.round(at * SAMPLE_RATE);
        const count = Math.round(length * SAMPLE_RATE);
        for (let i = 0; i < count && start + i < this.samples.length; i++) {
            const share = i / count;
            const time = i / SAMPLE_RATE;
            // Up over the attack, then dying away to exactly nothing at the end.
            const envelope = Math.min(1, time / attack) * (1 - share) ** 2;
            this.samples[start + i] += envelope * sampleAt(share, time);
        }
    }
}

/** Equal-tempered notes used below, in Hz. */
const G3 = 196;
const C4 = 261.6;
const EB4 = 311.1;
const G4 = 392;
const C5 = 523.3;
const E5 = 659.3;
const G5 = 784;
const C6 = 1046.5;

function run(tape: Tape, notes: readonly number[], step: number, length: number, edge = 0.25): Tape {
    notes.forEach((from, i) => tape.tone({ at: i * step, length, from, edge, gain: 0.8 }));
    return tape;
}

const RECIPES: Record<SoundId, () => Float32Array> = {
    select: () => new Tape(0.09, 1).tone({ length: 0.09, from: 620, to: 880, edge: 0.2 }).level(0.3),
    refuse: () =>
        new Tape(0.24, 2)
            .tone({ length: 0.1, from: 300, edge: 0.9 })
            .tone({ at: 0.12, length: 0.12, from: 240, edge: 0.9 })
            .level(0.4),
    rain: () => {
        const tape = new Tape(1.1, 3).hiss({ length: 1.1, from: 5200, to: 2200, gain: 0.7, attack: 0.08 });
        for (let i = 0; i < 16; i++) {
            const from = tape.between(1100, 2600);
            tape.tone({ at: tape.between(0.02, 0.85), length: 0.06, from, to: from * 1.3, gain: 0.35 });
        }
        return tape.level(0.5);
    },
    sanctuary: () => {
        const tape = new Tape(1.3, 4);
        for (const from of [G4, C5, G5]) tape.tone({ length: 1.3, from, attack: 0.09, edge: 0.12, gain: 0.7 });
        return tape.tone({ at: 0.05, length: 0.9, from: C6 * 2, attack: 0.05, gain: 0.15 }).level(0.5);
    },
    offering: () =>
        new Tape(0.5, 5)
            .tone({ length: 0.3, from: 260, to: 90, edge: 0.5 })
            .hiss({ length: 0.12, from: 1800, gain: 0.8 })
            .tone({ at: 0.16, length: 0.32, from: G4, edge: 0.3, gain: 0.35 })
            .level(0.6),
    lightning: () =>
        new Tape(1.4, 6)
            .hiss({ length: 0.22, from: 9000, to: 2500, gain: 1.6, attack: 0.001 })
            .hiss({ at: 0.06, length: 1.3, from: 900, to: 260, gain: 2.4, gust: 7 })
            .tone({ length: 0.8, from: 150, to: 55, edge: 0.8, gain: 0.5 })
            .level(0.75),
    plague: () =>
        new Tape(0.9, 7)
            .tone({ length: 0.9, from: EB4, to: 208, edge: 0.4, wobble: 7, attack: 0.04 })
            .tone({ length: 0.9, from: EB4 * 1.06, to: 215, edge: 0.4, wobble: 6, attack: 0.04, gain: 0.7 })
            .level(0.45),
    fireStart: () => {
        const tape = new Tape(1.2, 8).hiss({ length: 1.2, from: 500, to: 1500, gain: 1.4, attack: 0.3 });
        for (let i = 0; i < 22; i++) {
            tape.hiss({ at: tape.between(0, 1.1), length: 0.03, from: 6000, gain: tape.between(0.3, 1), attack: 0.001 });
        }
        return tape.level(0.55);
    },
    fireOut: () => new Tape(0.9, 9).hiss({ length: 0.9, from: 8000, to: 900, attack: 0.02 }).level(0.45),
    arrival: () =>
        new Tape(1.5, 10)
            .tone({ length: 0.8, from: 300, to: 520, edge: 0.35, attack: 0.18, wobble: 5 })
            .tone({ at: 0.55, length: 0.95, from: 540, to: 290, edge: 0.35, attack: 0.12, wobble: 5, gain: 0.8 })
            .level(0.42),
    stormSoon: () =>
        new Tape(1.6, 11)
            .hiss({ length: 1.6, from: 400, to: 1600, gain: 1.2, attack: 0.7, gust: 1.5 })
            .tone({ length: 0.5, from: G5, edge: 0.2, gain: 0.35 })
            .tone({ at: 0.32, length: 0.7, from: EB4 * 2, edge: 0.2, gain: 0.35 })
            .level(0.55),
    storm: () =>
        new Tape(4.6, 12)
            .hiss({ length: 4.6, from: 700, to: 1500, gain: 1.4, attack: 0.9, gust: 0.9 })
            .tone({ length: 4.2, from: 420, to: 610, attack: 1.2, wobble: 1.3, gain: 0.07 })
            .level(0.55),
    stormOver: () => run(new Tape(0.8, 13), [C5, G5], 0.16, 0.6, 0.1).level(0.35),
    springDry: () => {
        const tape = new Tape(0.6, 14).tone({ length: 0.3, from: 900, to: 420, gain: 0.7 });
        for (let i = 0; i < 9; i++) tape.hiss({ at: 0.15 + i * 0.045, length: 0.025, from: 3000, gain: 0.9, attack: 0.001 });
        return tape.level(0.35);
    },
    danger: () => run(new Tape(0.75, 15), [G5, EB4 * 2, G5, EB4 * 2], 0.15, 0.2, 0.6).level(0.5),
    season: () => run(new Tape(0.95, 16), [C5, E5, G5], 0.14, 0.6).level(0.45),
    boon: () => run(new Tape(0.8, 17), [G4, C5, E5, G5, C6], 0.07, 0.45, 0.15).level(0.45),
    win: () => {
        const tape = run(new Tape(2.1, 18), [C5, E5, G5, C6], 0.16, 0.5);
        for (const from of [C5, E5, G5, C6]) tape.tone({ at: 0.7, length: 1.4, from, edge: 0.2, gain: 0.6, attack: 0.02 });
        return tape.level(0.6);
    },
    lose: () => run(new Tape(1.7, 19), [G4, EB4, C4, G3 * 1.5], 0.3, 0.8, 0.3).level(0.5),
};

export const SOUND_IDS = Object.keys(RECIPES) as SoundId[];

export function synthesize(id: SoundId): Float32Array {
    return RECIPES[id]();
}
