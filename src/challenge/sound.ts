/**
 * Plays challenge mode's sounds. Sound is an extra here: a browser that has no
 * audio, blocks it, or takes it away mid-game must never stop or slow the game,
 * so every step is allowed to fail and the worst outcome is silence.
 */
import { SAMPLE_RATE, synthesize, type SoundId } from "./synth";

const STORAGE_KEY = "wildwatch.challenge.muted";
/** The same sound again within this long would only be a louder blur. */
const REPEAT_MS = 120;
/** A sound asked for this long before audio came up is too late to play. */
const LATE_MS = 400;
const VOLUME = 0.8;

export interface SoundBoard {
    readonly muted: boolean;
    setMuted(muted: boolean): void;
    play(id: SoundId): void;
    /** Call from a touch, click or key: browsers only allow audio after one. */
    unlock(): void;
    /** Quiet while the page is out of sight. */
    suspend(): void;
    dispose(): void;
}

function loadMuted(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEY) === "1";
    } catch {
        return false;
    }
}

function saveMuted(muted: boolean): void {
    try {
        localStorage.setItem(STORAGE_KEY, muted ? "1" : "0");
    } catch {
        // Kept for this visit only.
    }
}

function ignore(): void {
    // Being refused audio is a normal answer, not an error.
}

export function createSoundBoard(): SoundBoard {
    let muted = loadMuted();
    let context: AudioContext | null = null;
    let output: AudioNode | null = null;
    let broken = false;
    let waiting: { id: SoundId; at: number } | null = null;
    const buffers = new Map<SoundId, AudioBuffer>();
    const lastPlayed = new Map<SoundId, number>();

    const open = (): void => {
        if (context || broken) return;
        try {
            context = new AudioContext();
            // Several sounds at once can add up past full volume; this folds
            // the top down instead of letting it crackle.
            const limiter = context.createDynamicsCompressor();
            const volume = context.createGain();
            volume.gain.value = VOLUME;
            limiter.connect(volume);
            volume.connect(context.destination);
            output = limiter;
        } catch {
            broken = true;
            context = null;
        }
    };

    const start = (id: SoundId): void => {
        if (!context || !output) return;
        try {
            let buffer = buffers.get(id);
            if (!buffer) {
                const samples = synthesize(id);
                buffer = context.createBuffer(1, samples.length, SAMPLE_RATE);
                buffer.getChannelData(0).set(samples);
                buffers.set(id, buffer);
            }
            const source = context.createBufferSource();
            source.buffer = buffer;
            source.connect(output);
            source.start();
        } catch {
            broken = true;
        }
    };

    const wake = (): void => {
        if (!context || context.state === "running") return;
        context.resume().then(() => {
            const late = waiting;
            waiting = null;
            if (late && !muted && performance.now() - late.at < LATE_MS) start(late.id);
        }, ignore);
    };

    return {
        get muted() {
            return muted;
        },
        setMuted(next) {
            muted = next;
            saveMuted(next);
            if (muted) context?.suspend().catch(ignore);
            else {
                open();
                wake();
            }
        },
        play(id) {
            if (muted || broken || !context) return;
            const now = performance.now();
            if (now - (lastPlayed.get(id) ?? Number.NEGATIVE_INFINITY) < REPEAT_MS) return;
            lastPlayed.set(id, now);
            if (context.state === "running") start(id);
            else waiting = { id, at: now };
        },
        unlock() {
            if (muted) return;
            open();
            wake();
        },
        suspend() {
            context?.suspend().catch(ignore);
        },
        dispose() {
            context?.close().catch(ignore);
            context = null;
            broken = true;
        },
    };
}
