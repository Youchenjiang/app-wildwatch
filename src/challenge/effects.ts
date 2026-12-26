import {
    BufferGeometry,
    CircleGeometry,
    ConeGeometry,
    CylinderGeometry,
    DoubleSide,
    Group,
    Material,
    Mesh,
    MeshBasicMaterial,
    Object3D,
    PlaneGeometry,
    RingGeometry,
    Scene,
} from "three";
import { CHALLENGE_SIZE, type Challenge, type Cue } from "../sim/challenge";
import { STORM_DEPTH, STORM_WARNING, type Ground } from "../sim/challenge-scenes";
import type { SpeciesKind } from "../sim/types";

/**
 * Everything challenge mode draws on top of the animals: the aiming ring,
 * standing sanctuaries and fires, one-shot bursts for each power and disaster,
 * and a ring under every animal of a species that is nearly gone.
 */

const BURST_SECONDS = 0.9;
const COLORS: Record<Cue["kind"], number> = {
    rain: 0x6fc7ff,
    sanctuary: 0xbff3ff,
    offering: 0xffa65c,
    lightning: 0xfff2a0,
    plague: 0xc07be8,
    fireStart: 0xff6a2b,
    fireOut: 0xd6e6ee,
    arrival: 0xff5a5a,
    stormSoon: 0xcfe9ff,
    storm: 0xcfe9ff,
    stormOver: 0xcfe9ff,
    springDry: 0xb8793e,
};

export interface DrawnAnimal {
    kind: SpeciesKind;
    x: number;
    y: number;
}

interface Burst {
    group: Group;
    startedAt: number;
    kind: Cue["kind"];
}

function flatMaterial(color: number, opacity: number): MeshBasicMaterial {
    return new MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        side: DoubleSide,
        depthWrite: false,
        fog: false,
    });
}

/** A unit-radius outline or disc lying on the ground; scale it to size. */
function flat(geometry: BufferGeometry, color: number, opacity: number, height: number): Mesh {
    const mesh = new Mesh(geometry, flatMaterial(color, opacity));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = height;
    return mesh;
}

const RING = new RingGeometry(0.93, 1, 48);
const DISC = new CircleGeometry(1, 40);
const STREAK = new CylinderGeometry(0.09, 0.09, 4, 4);
const BOLT = new CylinderGeometry(0.5, 0.9, 46, 5);
const FLAME = new ConeGeometry(0.9, 2.8, 5);
const FLAMES_PER_FIRE = 12;
const SHEET = new PlaneGeometry(1, 1);
const FLAKE = new CircleGeometry(0.55, 5);
const FLAKES = 90;
/** Drawn by `sync` for as long as they last, so they need no burst as well. */
const DRAWN_ELSEWHERE: ReadonlySet<Cue["kind"]> = new Set(["stormSoon", "storm", "stormOver"]);

function opacityOf(mesh: Object3D, opacity: number): void {
    ((mesh as Mesh).material as MeshBasicMaterial).opacity = opacity;
}

export class ChallengeEffects {
    private readonly scene: Scene;
    private readonly bursts: Burst[] = [];
    private readonly zones: Group[] = [];
    private readonly fires: Group[] = [];
    private readonly markers: Mesh[] = [];
    private readonly wet: Group[] = [];
    private readonly cracked: Group[] = [];
    private readonly snow = new Group();
    private readonly aim = new Group();

    constructor(scene: Scene) {
        this.scene = scene;
        this.aim.add(flat(RING, 0xffffff, 0.95, 0.12), flat(DISC, 0xffffff, 0.16, 0.1));
        this.aim.visible = false;
        scene.add(this.aim);
        this.snow.add(flat(SHEET, 0xe8f5ff, 0.6, 0.2), flat(SHEET, 0xffffff, 0.95, 0.22));
        for (let i = 0; i < FLAKES; i++) this.snow.add(flat(FLAKE, 0xffffff, 0.9, 5));
        this.snow.visible = false;
        scene.add(this.snow);
    }

    showAim(x: number, y: number, radius: number, color: number): void {
        this.aim.visible = true;
        this.aim.position.set(x, 0, y);
        this.aim.scale.set(radius, 1, radius);
        for (const child of this.aim.children) {
            ((child as Mesh).material as MeshBasicMaterial).color.setHex(color);
        }
    }

    hideAim(): void {
        this.aim.visible = false;
    }

    play(cue: Cue, now: number): void {
        if (DRAWN_ELSEWHERE.has(cue.kind)) return;
        const group = new Group();
        const color = COLORS[cue.kind];
        const ring = flat(RING, color, 1, 0.14);
        const disc = flat(DISC, color, 0.4, 0.12);
        ring.scale.setScalar(cue.radius);
        disc.scale.setScalar(cue.radius);
        group.add(ring, disc);
        if (cue.kind === "rain" || cue.kind === "fireOut") {
            for (let i = 0; i < 26; i++) {
                const streak = new Mesh(STREAK, flatMaterial(color, 0.8));
                const angle = i * 2.4;
                const reach = Math.sqrt((i + 0.5) / 26) * cue.radius;
                streak.position.set(Math.cos(angle) * reach, 16 + (i % 5) * 4, Math.sin(angle) * reach);
                streak.userData["fall"] = streak.position.y;
                group.add(streak);
            }
        } else if (cue.kind === "lightning") {
            const bolt = new Mesh(BOLT, flatMaterial(color, 1));
            bolt.position.y = 23;
            bolt.userData["bolt"] = true;
            group.add(bolt);
        }
        group.position.set(cue.x, 0, cue.y);
        this.scene.add(group);
        this.bursts.push({ group, startedAt: now, kind: cue.kind });
    }

    /** `animals` are the drawn (interpolated) ones, so markers sit under them. */
    sync(challenge: Challenge, animals: readonly DrawnAnimal[], now: number): void {
        this.syncBursts(now);
        this.syncZones(challenge, now);
        this.syncFires(challenge, now);
        this.syncStorm(challenge, now);
        this.syncGround(this.wet, challenge.springs?.wet ?? [], 0x3fb6c9, 0x2f9fb5, now);
        this.syncGround(this.cracked, challenge.springs?.cracked ?? [], 0x8a5a30, 0x6b4526, now);
        this.syncMarkers(animals, now);
    }

    reset(): void {
        for (const burst of this.bursts.splice(0)) this.discard(burst.group);
        for (const group of [...this.zones.splice(0), ...this.fires.splice(0), ...this.wet.splice(0), ...this.cracked.splice(0)]) this.discard(group);
        for (const marker of this.markers) marker.visible = false;
        this.snow.visible = false;
        this.hideAim();
    }

    /**
     * The storm is a wall of snow crossing the map. While it is only a warning
     * the edge it will come from glows, and grows with the time left, so the
     * player can read both where from and how soon.
     */
    private syncStorm(challenge: Challenge, now: number): void {
        const storm = challenge.blizzards?.storm ?? null;
        this.snow.visible = storm !== null;
        if (!storm) return;
        const size = CHALLENGE_SIZE;
        const waiting = storm.warning > 0;
        const near = waiting ? 0 : Math.max(0, storm.front - STORM_DEPTH);
        const far = waiting ? 2 + 5 * (1 - storm.warning / STORM_WARNING) : Math.min(size, storm.front);
        const place = (mesh: Object3D, from: number, to: number): void => {
            const middle = (from + to) / 2;
            const along = storm.forward ? middle : size - middle;
            const depth = Math.max(0.01, to - from);
            mesh.position.x = storm.axis === "x" ? along : size / 2;
            mesh.position.z = storm.axis === "x" ? size / 2 : along;
            // The sheet lies flat, so its local y is the world's z.
            mesh.scale.set(storm.axis === "x" ? depth : size, storm.axis === "x" ? size : depth, 1);
        };
        const [sheet, edge, ...flakes] = this.snow.children;
        place(sheet, near, far);
        place(edge, Math.max(0, far - 1.4), far);
        opacityOf(sheet, waiting ? 0.45 + 0.35 * Math.sin(now * 8) : 0.42);
        flakes.forEach((flake, i) => {
            flake.visible = !waiting;
            // Streams across the wall; each flake keeps its own lane and pace.
            const across = (i * 37.7) % size;
            const depth = (i * 11.3 + now * (18 + (i % 5) * 6)) % STORM_DEPTH;
            const travelled = storm.front - depth;
            if (travelled < 0 || travelled > size) flake.visible = false;
            const along = storm.forward ? travelled : size - travelled;
            flake.position.x = storm.axis === "x" ? along : across;
            flake.position.z = storm.axis === "x" ? across : along;
        });
    }

    /** Wet or cracked ground: a stain that fades as its time runs out. */
    private syncGround(groups: Group[], grounds: readonly Ground[], fill: number, rim: number, now: number): void {
        this.resize(groups, grounds.length, () => {
            const group = new Group();
            group.add(flat(DISC, fill, 0.5, 0.05), flat(RING, rim, 0.8, 0.06));
            return group;
        });
        grounds.forEach((ground, index) => {
            const group = groups[index];
            const left = ground.ticksLeft / ground.ticksTotal;
            const strength = left > 0.25 ? 1 : 0.6 + 0.4 * Math.sin(now * 6);
            group.position.set(ground.x, 0, ground.y);
            group.scale.set(ground.radius, 1, ground.radius);
            opacityOf(group.children[0], 0.5 * strength);
            opacityOf(group.children[1], 0.8 * strength);
        });
    }

    private syncBursts(now: number): void {
        for (let i = this.bursts.length - 1; i >= 0; i--) {
            const burst = this.bursts[i];
            const progress = (now - burst.startedAt) / BURST_SECONDS;
            if (progress >= 1) {
                this.discard(burst.group);
                this.bursts.splice(i, 1);
                continue;
            }
            const fade = 1 - progress;
            const [ring, disc, ...extras] = burst.group.children;
            opacityOf(ring, fade);
            opacityOf(disc, 0.4 * fade * fade);
            for (const extra of extras) {
                const fall = extra.userData["fall"] as number | undefined;
                if (fall !== undefined) {
                    extra.position.y = Math.max(1, fall - progress * 42);
                    opacityOf(extra, 0.8 * fade);
                } else {
                    // A bolt is there and gone; the ring carries the rest.
                    opacityOf(extra, progress < 0.25 ? 1 - progress * 3 : 0);
                }
            }
        }
    }

    private syncZones(challenge: Challenge, now: number): void {
        this.resize(this.zones, challenge.zones.length, () => {
            const group = new Group();
            group.add(flat(RING, 0xbff3ff, 0.9, 0.1), flat(DISC, 0x9fe8ff, 0.2, 0.08));
            return group;
        });
        challenge.zones.forEach((zone, index) => {
            const group = this.zones[index];
            // Blinks through its last moments, so its end is not a surprise.
            const left = zone.ticksLeft / zone.ticksTotal;
            const strength = left > 0.25 ? 1 : 0.55 + 0.45 * Math.sin(now * 12);
            group.position.set(zone.x, 0, zone.y);
            group.scale.set(zone.radius, 1, zone.radius);
            opacityOf(group.children[0], 0.9 * strength);
            opacityOf(group.children[1], 0.2 * strength);
        });
    }

    private syncFires(challenge: Challenge, now: number): void {
        this.resize(this.fires, challenge.fires.length, () => {
            const group = new Group();
            group.add(flat(DISC, 0xff5a1f, 0.4, 0.09));
            for (let i = 0; i < FLAMES_PER_FIRE; i++) group.add(new Mesh(FLAME, flatMaterial(0xffa23a, 0.9)));
            return group;
        });
        challenge.fires.forEach((fire, index) => {
            const group = this.fires[index];
            group.position.set(fire.x, 0, fire.y);
            const [disc, ...flames] = group.children;
            disc.scale.setScalar(fire.radius);
            opacityOf(disc, 0.34 + 0.08 * Math.sin(now * 9));
            flames.forEach((flame, i) => {
                const angle = i * 2.4;
                const reach = Math.sqrt((i + 0.5) / FLAMES_PER_FIRE) * fire.radius * 0.92;
                const flicker = 0.8 + 0.35 * Math.sin(now * 13 + i * 1.9);
                flame.scale.set(1, flicker, 1);
                flame.position.set(Math.cos(angle) * reach, 1.4 * flicker, Math.sin(angle) * reach);
            });
        });
    }

    /** With a handful of animals left, finding them is half the job. */
    private syncMarkers(animals: readonly DrawnAnimal[], now: number): void {
        let used = 0;
        for (const kind of ["herbivore", "carnivore"] as const) {
            const living = animals.filter((animal) => animal.kind === kind);
            if (living.length > (kind === "herbivore" ? 12 : 4)) continue;
            for (const animal of living) {
                let marker = this.markers[used];
                if (!marker) {
                    marker = flat(RING, 0xffffff, 0.9, 0.16);
                    this.scene.add(marker);
                    this.markers.push(marker);
                }
                marker.visible = true;
                marker.position.set(animal.x, 0.16, animal.y);
                marker.scale.setScalar(3 + 0.7 * Math.sin(now * 6));
                (marker.material as MeshBasicMaterial).color.setHex(kind === "herbivore" ? 0xf1ff9a : 0xff8f80);
                used++;
            }
        }
        for (let i = used; i < this.markers.length; i++) this.markers[i].visible = false;
    }

    private resize(groups: Group[], count: number, build: () => Group): void {
        while (groups.length < count) {
            const group = build();
            this.scene.add(group);
            groups.push(group);
        }
        while (groups.length > count) {
            const group = groups.pop();
            if (group) this.discard(group);
        }
    }

    /** Geometry is shared by every effect, so only the materials are freed. */
    private discard(group: Group): void {
        this.scene.remove(group);
        for (const child of group.children) ((child as Mesh).material as Material).dispose();
    }
}

export const AIM_COLORS = COLORS;
