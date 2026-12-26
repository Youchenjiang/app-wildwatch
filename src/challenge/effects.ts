import * as THREE from "three";
import type { Challenge, Cue } from "../sim/challenge";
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
};

export interface DrawnAnimal {
    kind: SpeciesKind;
    x: number;
    y: number;
}

interface Burst {
    group: THREE.Group;
    startedAt: number;
    kind: Cue["kind"];
}

function flatMaterial(color: number, opacity: number): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false,
    });
}

/** A unit-radius outline or disc lying on the ground; scale it to size. */
function flat(geometry: THREE.BufferGeometry, color: number, opacity: number, height: number): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, flatMaterial(color, opacity));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = height;
    return mesh;
}

const RING = new THREE.RingGeometry(0.93, 1, 48);
const DISC = new THREE.CircleGeometry(1, 40);
const STREAK = new THREE.CylinderGeometry(0.09, 0.09, 4, 4);
const BOLT = new THREE.CylinderGeometry(0.5, 0.9, 46, 5);
const FLAME = new THREE.ConeGeometry(0.9, 2.8, 5);
const FLAMES_PER_FIRE = 12;

function opacityOf(mesh: THREE.Object3D, opacity: number): void {
    ((mesh as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = opacity;
}

export class ChallengeEffects {
    private readonly scene: THREE.Scene;
    private readonly bursts: Burst[] = [];
    private readonly zones: THREE.Group[] = [];
    private readonly fires: THREE.Group[] = [];
    private readonly markers: THREE.Mesh[] = [];
    private readonly aim = new THREE.Group();

    constructor(scene: THREE.Scene) {
        this.scene = scene;
        this.aim.add(flat(RING, 0xffffff, 0.95, 0.12), flat(DISC, 0xffffff, 0.16, 0.1));
        this.aim.visible = false;
        scene.add(this.aim);
    }

    showAim(x: number, y: number, radius: number, color: number): void {
        this.aim.visible = true;
        this.aim.position.set(x, 0, y);
        this.aim.scale.set(radius, 1, radius);
        for (const child of this.aim.children) {
            ((child as THREE.Mesh).material as THREE.MeshBasicMaterial).color.setHex(color);
        }
    }

    hideAim(): void {
        this.aim.visible = false;
    }

    play(cue: Cue, now: number): void {
        const group = new THREE.Group();
        const color = COLORS[cue.kind];
        const ring = flat(RING, color, 1, 0.14);
        const disc = flat(DISC, color, 0.4, 0.12);
        ring.scale.setScalar(cue.radius);
        disc.scale.setScalar(cue.radius);
        group.add(ring, disc);
        if (cue.kind === "rain" || cue.kind === "fireOut") {
            for (let i = 0; i < 26; i++) {
                const streak = new THREE.Mesh(STREAK, flatMaterial(color, 0.8));
                const angle = i * 2.4;
                const reach = Math.sqrt((i + 0.5) / 26) * cue.radius;
                streak.position.set(Math.cos(angle) * reach, 16 + (i % 5) * 4, Math.sin(angle) * reach);
                streak.userData["fall"] = streak.position.y;
                group.add(streak);
            }
        } else if (cue.kind === "lightning") {
            const bolt = new THREE.Mesh(BOLT, flatMaterial(color, 1));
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
        this.syncMarkers(animals, now);
    }

    reset(): void {
        for (const burst of this.bursts.splice(0)) this.discard(burst.group);
        for (const group of [...this.zones.splice(0), ...this.fires.splice(0)]) this.discard(group);
        for (const marker of this.markers) marker.visible = false;
        this.hideAim();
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
            const group = new THREE.Group();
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
            const group = new THREE.Group();
            group.add(flat(DISC, 0xff5a1f, 0.4, 0.09));
            for (let i = 0; i < FLAMES_PER_FIRE; i++) group.add(new THREE.Mesh(FLAME, flatMaterial(0xffa23a, 0.9)));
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
                (marker.material as THREE.MeshBasicMaterial).color.setHex(kind === "herbivore" ? 0xf1ff9a : 0xff8f80);
                used++;
            }
        }
        for (let i = used; i < this.markers.length; i++) this.markers[i].visible = false;
    }

    private resize(groups: THREE.Group[], count: number, build: () => THREE.Group): void {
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
    private discard(group: THREE.Group): void {
        this.scene.remove(group);
        for (const child of group.children) ((child as THREE.Mesh).material as THREE.Material).dispose();
    }
}

export const AIM_COLORS = COLORS;
