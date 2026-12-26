import { localize, says, titled, words } from "../i18n";
import type { ReproductionMode, World } from "../sim/world";

const BURST_TUFTS = 15;

export interface SandboxPanelCallbacks {
    onIntervention?(): void;
}

export interface SandboxPanel {
    show(): void;
    hide(): void;
    toggle(): void;
    isOpen(): boolean;
    update(): void;
}

/** World records changes as codes, e.g. "plantRegrow:1.00->1.50". */
export function describeChange(action: string): string {
    const { sandbox, welcome } = words();
    const [what, detail = ""] = action.split(":");
    const after = detail.split("->").pop() ?? "";
    switch (what) {
        case "reproduction":
            return sandbox.changedReproduction(welcome.reproduction[after as ReproductionMode]?.label ?? after);
        case "plantRegrow":
            return sandbox.changedGrowth(after);
        case "plantBurst":
            return sandbox.changedBurst(detail.replace("+", ""));
        default:
            return action;
    }
}

export function createSandboxPanel(
    container: HTMLElement,
    getWorld: () => World,
    callbacks?: SandboxPanelCallbacks,
): SandboxPanel {
    const panel = document.createElement("div");
    panel.id = "sandbox-panel";
    panel.className = "sandbox-panel";
    panel.hidden = true;
    panel.innerHTML = `
        <div class="sb-head">
            <span class="sb-title" ${says("sandbox.title")}></span>
            <button type="button" class="sb-close" id="sb-close" ${titled("close")}>✕</button>
        </div>
        <div class="sb-notice">⚠️ <span ${says("sandbox.notice")}></span></div>

        <div class="sb-section">
            <div class="sb-label" ${says("sandbox.reproductionLabel")}></div>
            <div class="sb-btn-row">
                <button type="button" id="sb-mode-asexual" class="sb-mode-btn">🌱 <span ${says("welcome.reproduction.asexual.label")}></span></button>
                <button type="button" id="sb-mode-sexual" class="sb-mode-btn">❤️ <span ${says("welcome.reproduction.sexual.label")}></span></button>
            </div>
            <div class="sb-mode-desc" id="sb-mode-desc"></div>
        </div>

        <div class="sb-section">
            <div class="sb-label"><span ${says("sandbox.growth")}></span><b id="sb-regrow-label">1.00</b></div>
            <div class="sb-slider-row">
                <input type="range" id="sb-regrow-slider" min="0.1" max="4.0" step="0.1" value="1.0" />
            </div>
        </div>

        <div class="sb-section">
            <div class="sb-label" ${says("sandbox.addLabel")}></div>
            <button type="button" id="sb-burst-btn" class="sb-action-btn"></button>
        </div>

        <div class="sb-section sb-log-section">
            <div class="sb-label"><span ${says("sandbox.log")}></span><span id="sb-log-count"></span></div>
            <div class="sb-logs" id="sb-logs"></div>
        </div>
    `;
    container.appendChild(panel);

    const findEl = <T extends HTMLElement>(sel: string): T => {
        const el = panel.querySelector<T>(sel);
        if (!el) throw new Error(`Missing sandbox element: ${sel}`);
        return el;
    };

    const closeBtn = findEl<HTMLButtonElement>("#sb-close");
    const asexualBtn = findEl<HTMLButtonElement>("#sb-mode-asexual");
    const sexualBtn = findEl<HTMLButtonElement>("#sb-mode-sexual");
    const modeDescEl = findEl<HTMLElement>("#sb-mode-desc");
    const regrowSlider = findEl<HTMLInputElement>("#sb-regrow-slider");
    const regrowValLabel = findEl<HTMLElement>("#sb-regrow-label");
    const burstBtn = findEl<HTMLButtonElement>("#sb-burst-btn");
    const logCountEl = findEl<HTMLElement>("#sb-log-count");
    const logsEl = findEl<HTMLElement>("#sb-logs");

    localize(panel);

    const refresh = (): void => {
        const world = getWorld();
        const { sandbox, welcome } = words();
        const mode = world.config.reproduction ?? "asexual";
        asexualBtn.classList.toggle("active", mode === "asexual");
        sexualBtn.classList.toggle("active", mode === "sexual");
        modeDescEl.textContent = sandbox.now(welcome.reproduction[mode].desc);
        burstBtn.textContent = sandbox.burst(BURST_TUFTS);

        const regrow = world.config.plantRegrowPerTick;
        regrowSlider.value = regrow.toFixed(1);
        regrowValLabel.textContent = regrow.toFixed(2);

        logCountEl.textContent = sandbox.logCount(world.interventions.length);
        if (world.interventions.length === 0) {
            logsEl.textContent = sandbox.logNone;
        } else {
            logsEl.innerHTML = world.interventions
                .slice(-5)
                .map((ev) => `<div class="sb-log-item">${sandbox.logItem(ev.tick, describeChange(ev.action))}</div>`)
                .join("");
        }
    };

    closeBtn.addEventListener("click", () => {
        panel.hidden = true;
    });

    asexualBtn.addEventListener("click", () => {
        const world = getWorld();
        world.setReproductionMode("asexual");
        refresh();
        callbacks?.onIntervention?.();
    });

    sexualBtn.addEventListener("click", () => {
        const world = getWorld();
        world.setReproductionMode("sexual");
        refresh();
        callbacks?.onIntervention?.();
    });

    regrowSlider.addEventListener("input", () => {
        const world = getWorld();
        const val = Number.parseFloat(regrowSlider.value);
        world.setPlantRegrowRate(val);
        refresh();
        callbacks?.onIntervention?.();
    });

    burstBtn.addEventListener("click", () => {
        const world = getWorld();
        world.spawnPlantBurst(BURST_TUFTS);
        refresh();
        callbacks?.onIntervention?.();
    });

    return {
        show(): void {
            panel.hidden = false;
            refresh();
        },
        hide(): void {
            panel.hidden = true;
        },
        toggle(): void {
            panel.hidden = !panel.hidden;
            if (!panel.hidden) {
                refresh();
            }
        },
        isOpen(): boolean {
            return !panel.hidden;
        },
        update(): void {
            if (!panel.hidden) {
                refresh();
            }
        },
    };
}
