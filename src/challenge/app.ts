/**
 * Runs challenge mode on screen: its own canvas, camera, loop and controls,
 * laid over the observer app and torn down again on the way out.
 */
import {
    Plane,
    Raycaster,
    Vector2,
    Vector3,
} from "three";
import "./challenge.css";
import { MeshPool } from "../render/meshes";
import { atmosphereColorsForEra, createRenderContext } from "../render/scene";
import { advanceTicks } from "../observe/pacing";
import {
    CHALLENGE_SIZE,
    CHALLENGE_TICKS_PER_SECOND,
    Challenge,
    ENDANGERED,
    POWERS,
    type Cue,
    type DifficultyId,
    type PowerId,
} from "../sim/challenge";
import type { Entity } from "../sim/entity";
import type { World } from "../sim/world";
import { AIM_COLORS, ChallengeEffects } from "./effects";
import { words } from "../i18n";
import { saveBest } from "./records";
import { createSoundBoard } from "./sound";
import { createChallengeUi } from "./ui";

/** Animals are drawn larger than life so a phone-sized map stays readable. */
const ANIMAL_SCALE = 1.55;
/** Grass is what the player spends power on, so it has to be easy to see. */
const PLANT_SCALE = 2.6;
/** Straight-on and steep, so the square world fills a portrait screen. */
const CAMERA_OFFSET = new Vector3(0, 118, 42);
const MAP_MARGIN = 1.05;

export interface ChallengeApp {
    dispose(): void;
}

function newSeed(): number {
    return Math.floor(Math.random() * 0x7fffffff) + 1;
}

export function openChallenge(container: HTMLElement, onExit: () => void): ChallengeApp {
    let difficulty: DifficultyId = "grassland";
    let challenge = new Challenge({ seed: newSeed(), difficulty });
    let armed: PowerId = "rain";
    let started = false;
    let paused = false;
    let fast = false;
    let carry = 0;
    let lastFrame = performance.now();
    let frameId = 0;
    let sheetPhase: "menu" | "none" | "options" | "pick" | "result" = "menu";
    let warnedOmen = false;
    /** Whether a species was already nearly gone, so the alarm sounds once. */
    let alarmed = false;
    const sounds = createSoundBoard();
    const startedAt = performance.now();
    /** Where each animal stood a tick ago; the screen draws the way between. */
    const previous = new Map<number, { x: number; y: number }>();

    const ui = createChallengeUi(container, {
        onStart: (id) => begin(id),
        onBoon: (id) => {
            if (!challenge.chooseBoon(id)) return;
            ui.hideSheet();
            sheetPhase = "none";
            warnedOmen = false;
            sounds.play("boon");
        },
        onPower: (id) => {
            armed = id;
            sounds.play("select");
            const { toast, powers } = words().challenge;
            ui.toast(toast.power(powers[id].name, powers[id].hint));
        },
        onPauseToggle: () => {
            paused = !paused;
        },
        onSpeedToggle: () => {
            fast = !fast;
        },
        onSoundToggle: () => {
            sounds.setMuted(!sounds.muted);
            sounds.play("select");
            ui.toast(sounds.muted ? words().challenge.toast.soundOff : words().challenge.toast.soundOn);
        },
        onOptions: () => openOptions(),
        onResume: () => {
            sheetPhase = "none";
            ui.hideSheet();
        },
        onMenu: () => openMenu(),
        onExit: () => {
            dispose();
            onExit();
        },
    });
    const stage = document.createElement("div");
    stage.className = "ch-stage";
    ui.root.prepend(stage);
    const ctx = createRenderContext(stage, CHALLENGE_SIZE, CHALLENGE_SIZE, atmosphereColorsForEra(challenge.difficulty.era));
    const canvas = ctx.renderer.domElement;
    const pool = new MeshPool(ctx.scene, challenge.difficulty.era);
    pool.animalScale = ANIMAL_SCALE;
    pool.plantScale = PLANT_SCALE;
    const effects = new ChallengeEffects(ctx.scene);
    const center = new Vector3(CHALLENGE_SIZE / 2, 0, CHALLENGE_SIZE / 2);
    ctx.camera.position.copy(center).add(CAMERA_OFFSET);
    ctx.camera.lookAt(center);

    function begin(id: DifficultyId): void {
        difficulty = id;
        challenge = new Challenge({ seed: newSeed(), difficulty });
        ctx.atmosphere.setColors(atmosphereColorsForEra(challenge.difficulty.era));
        pool.setEra(challenge.difficulty.era);
        pool.reset();
        effects.reset();
        previous.clear();
        started = true;
        paused = false;
        carry = 0;
        armed = "rain";
        sheetPhase = "none";
        warnedOmen = false;
        alarmed = false;
        ui.hideSheet();
        sounds.play("season");
        fit();
    }

    function openMenu(): void {
        started = false;
        sheetPhase = "menu";
        ui.showMenu(difficulty);
    }

    /** The height of the top bar the map was last fitted under. */
    let fittedTop = 0;

    /** Fit the whole map into the space the two bars leave free. */
    function fit(): void {
        const width = Math.max(1, stage.clientWidth);
        const height = Math.max(1, stage.clientHeight);
        const { top, bottom } = ui.insets();
        const free = Math.max(80, height - top - bottom);
        // The map is seen at a slant, so its depth is foreshortened.
        const slant = CAMERA_OFFSET.y / CAMERA_OFFSET.length();
        const depth = CHALLENGE_SIZE * slant;
        const perPixel = Math.max((CHALLENGE_SIZE * MAP_MARGIN) / width, (depth * MAP_MARGIN) / free);
        const middle = top + free / 2;
        ctx.camera.left = (-width / 2) * perPixel;
        ctx.camera.right = (width / 2) * perPixel;
        ctx.camera.top = middle * perPixel;
        ctx.camera.bottom = -(height - middle) * perPixel;
        ctx.camera.updateProjectionMatrix();
        ctx.renderer.setSize(width, height);
        fittedTop = top;
    }

    /** The world spot under a screen point, held inside the map. */
    function spotAt(event: PointerEvent): { x: number; y: number } | null {
        const rect = canvas.getBoundingClientRect();
        const pointer = new Vector2(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            1 - ((event.clientY - rect.top) / rect.height) * 2,
        );
        const ray = new Raycaster();
        ctx.camera.updateMatrixWorld();
        ray.setFromCamera(pointer, ctx.camera);
        const hit = ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), 0), new Vector3());
        if (!hit) return null;
        const slack = 6;
        if (hit.x < -slack || hit.z < -slack || hit.x > CHALLENGE_SIZE + slack || hit.z > CHALLENGE_SIZE + slack) return null;
        return {
            x: Math.min(CHALLENGE_SIZE, Math.max(0, hit.x)),
            y: Math.min(CHALLENGE_SIZE, Math.max(0, hit.z)),
        };
    }

    // Press to aim, slide to adjust, lift to cast: on a phone the finger hides
    // the target, so the ring has to be up before the power is spent.
    let aiming = false;
    const aimAt = (event: PointerEvent): void => {
        const spot = spotAt(event);
        if (spot) effects.showAim(spot.x, spot.y, POWERS[armed].radius, AIM_COLORS[armed]);
        else effects.hideAim();
    };
    canvas.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || !started || challenge.phase !== "playing") return;
        aiming = true;
        canvas.setPointerCapture(event.pointerId);
        aimAt(event);
    });
    canvas.addEventListener("pointermove", (event) => {
        if (aiming || (event.pointerType === "mouse" && started)) aimAt(event);
    });
    canvas.addEventListener("pointerup", (event) => {
        if (!aiming) return;
        aiming = false;
        const spot = spotAt(event);
        if (event.pointerType !== "mouse") effects.hideAim();
        if (!spot) return;
        if (challenge.cast(armed, spot.x, spot.y) === "noMana") {
            ui.refuse(armed);
            sounds.play("refuse");
            const { toast, powers } = words().challenge;
            ui.toast(toast.tooPoor(powers[armed].name, challenge.costOf(armed)));
        }
    });
    canvas.addEventListener("pointercancel", () => {
        aiming = false;
        effects.hideAim();
    });
    canvas.addEventListener("pointerleave", () => {
        if (!aiming) effects.hideAim();
    });

    /** Stop for a moment, dropping a power that was still being aimed. */
    function openOptions(): void {
        if (sheetPhase !== "none") return;
        sheetPhase = "options";
        aiming = false;
        effects.hideAim();
        ui.showOptions();
    }

    const onKey = (event: KeyboardEvent): void => {
        if (!started || event.ctrlKey || event.metaKey || event.altKey) return;
        const index = ["1", "2", "3", "4"].indexOf(event.key);
        if (index >= 0) {
            armed = (Object.keys(POWERS) as PowerId[])[index];
        } else if (event.code === "Space") {
            event.preventDefault();
            paused = !paused;
        } else if (event.code === "KeyM") {
            sounds.setMuted(!sounds.muted);
        }
    };
    const onHide = (): void => {
        if (!document.hidden) return;
        // Coming back to a phone that rang should not mean a dead ecosystem.
        if (started) paused = true;
        sounds.suspend();
    };
    // Every touch, not just the first: a phone can take audio away again after
    // a call, and only the next touch may bring it back.
    for (const type of ["pointerdown", "click"]) ui.root.addEventListener(type, sounds.unlock, { capture: true });
    window.addEventListener("keydown", sounds.unlock);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", fit);
    document.addEventListener("visibilitychange", onHide);

    function tick(now: number): void {
        const elapsed = (now - lastFrame) / 1000;
        lastFrame = now;
        if (!started || paused || sheetPhase === "options" || challenge.phase !== "playing") return;
        const rate = CHALLENGE_TICKS_PER_SECOND * (fast ? 2 : 1);
        // A slow phone drops time instead of freezing to catch up with it.
        const advance = advanceTicks(carry, rate, Math.min(elapsed, 0.25));
        carry = advance.carry;
        for (let i = 0; i < advance.ticks && challenge.phase === "playing"; i++) {
            previous.clear();
            for (const entity of challenge.world.entities) previous.set(entity.id, { x: entity.pos.x, y: entity.pos.y });
            challenge.step();
        }
        if (!warnedOmen && challenge.seasonTick > 0) {
            warnedOmen = true;
            const { toast, omens } = words().challenge;
            ui.toast(
                challenge.currentOmens
                    .map(({ id, icon }) => `${icon} ${toast.omen(omens[id].name, omens[id].desc)}`)
                    .join("　"),
            );
        }
    }

    /** Say what a cue means where the picture alone would not tell. */
    function announce(cue: Cue): void {
        const { toast } = words().challenge;
        sounds.play(cue.kind);
        if (cue.kind === "stormSoon") ui.toast(`❄️ ${toast.stormSoon}`);
        else if (cue.kind === "stormOver") {
            ui.toast(toast.stormOver(challenge.blizzards?.shielded.size ?? 0));
        } else if (cue.kind === "springDry") ui.toast(toast.springDry);
    }

    function sayDanger(): void {
        const within = (slack: number): boolean =>
            (["herbivore", "carnivore"] as const).some((kind) => challenge.population(kind) <= ENDANGERED[kind] + slack);
        if (within(0) && !alarmed) {
            alarmed = true;
            sounds.play("danger");
        } else if (!within(2)) {
            // Only once clear of the line, or one birth and one death around
            // it would ring the alarm over and over.
            alarmed = false;
        }
    }

    function react(): void {
        if (started && challenge.phase === "playing") sayDanger();
        if (challenge.phase === "choosing" && sheetPhase === "none") {
            sheetPhase = "pick";
            sounds.play("season");
            aiming = false;
            effects.hideAim();
            ui.showPick(challenge);
        } else if ((challenge.phase === "won" || challenge.phase === "lost") && sheetPhase === "none") {
            sheetPhase = "result";
            sounds.play(challenge.phase === "won" ? "win" : "lose");
            const isBest =
                challenge.phase === "won" &&
                saveBest(challenge.difficulty.id, { score: challenge.score, stars: challenge.stars });
            ui.showResult(challenge, isBest);
        }
    }

    function draw(now: number): void {
        const seconds = (now - startedAt) / 1000;
        const share = Math.min(1, carry);
        // The pool only reads these fields, so a moved copy of each animal is
        // enough to draw it part-way through its step.
        const drawn = challenge.world.entities
            .filter((entity) => entity.alive)
            .map((entity) => {
                const from = previous.get(entity.id) ?? entity.pos;
                return {
                    id: entity.id,
                    alive: true,
                    species: entity.species,
                    energy: entity.energy,
                    angle: entity.angle,
                    pos: {
                        x: from.x + (entity.pos.x - from.x) * share,
                        y: from.y + (entity.pos.y - from.y) * share,
                    },
                };
            });
        const { world } = challenge;
        const view = {
            config: world.config,
            plantParams: world.plantParams,
            seasonAbundance: world.seasonAbundance,
            entities: drawn as unknown as Entity[],
            plants: world.plants,
            carrions: world.carrions,
        };
        pool.sync(view as unknown as World, null, seconds);
        for (const cue of challenge.drainCues()) {
            effects.play(cue, seconds);
            announce(cue);
        }
        effects.sync(
            challenge,
            drawn.map((animal) => ({ kind: animal.species.kind, x: animal.pos.x, y: animal.pos.y })),
            seconds,
        );
        ctx.atmosphere.syncSeason(world.seasonAbundance);
        ctx.renderer.render(ctx.scene, ctx.camera);
        ui.update(challenge, { armed, paused, fast, muted: sounds.muted });
        // A season with two events, or a longer language, makes the top bar
        // taller. The line of advice below changes too often to follow.
        if (ui.insets().top !== fittedTop) fit();
    }

    function frame(now: number): void {
        frameId = requestAnimationFrame(frame);
        tick(now);
        react();
        draw(now);
    }

    function dispose(): void {
        cancelAnimationFrame(frameId);
        window.removeEventListener("keydown", onKey);
        window.removeEventListener("resize", fit);
        document.removeEventListener("visibilitychange", onHide);
        window.removeEventListener("keydown", sounds.unlock);
        sounds.dispose();
        effects.reset();
        pool.reset();
        ctx.renderer.dispose();
        ui.dispose();
        ui.root.remove();
    }

    ui.showMenu(difficulty);
    ui.update(challenge, { armed, paused, fast, muted: sounds.muted });
    fit();
    frameId = requestAnimationFrame(frame);
    // For the console and outside drivers, like window.__obs in main.ts.
    (window as unknown as { __challenge?: unknown }).__challenge = {
        current: () => challenge,
        begin,
        screenPoint: (x: number, y: number) => {
            const at = new Vector3(x, 0, y).project(ctx.camera);
            return { x: ((at.x + 1) / 2) * stage.clientWidth, y: ((1 - at.y) / 2) * stage.clientHeight };
        },
    };
    return { dispose };
}
