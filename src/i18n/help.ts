import { onLanguageChange, words, type HelpId } from ".";

const SHOWN_MS = 9000;
const EDGE = 12;

/**
 * Tap a label marked with `explains` and a bubble says what it means. One
 * listener serves the whole page, so a panel drawn later needs no wiring.
 */
export function attachHelp(container: HTMLElement): void {
    const bubble = document.createElement("div");
    bubble.id = "help-bubble";
    bubble.setAttribute("role", "status");
    bubble.hidden = true;
    container.appendChild(bubble);
    let shown: HelpId | null = null;
    let timer = 0;

    const hide = (): void => {
        bubble.hidden = true;
        shown = null;
        window.clearTimeout(timer);
    };
    const show = (id: HelpId, label: Element): void => {
        shown = id;
        bubble.textContent = words().help[id];
        bubble.hidden = false;
        // Under the label where there is room, otherwise above it.
        const box = label.getBoundingClientRect();
        const below = box.bottom + 8;
        const fits = below + bubble.offsetHeight + EDGE < window.innerHeight;
        bubble.style.top = `${Math.max(EDGE, fits ? below : box.top - bubble.offsetHeight - 8)}px`;
        window.clearTimeout(timer);
        timer = window.setTimeout(hide, SHOWN_MS);
    };
    const labelOf = (event: Event): HTMLElement | null =>
        event.target instanceof Element ? event.target.closest<HTMLElement>("[data-help]") : null;

    container.addEventListener("click", (event) => {
        const label = labelOf(event);
        const id = label?.dataset["help"] as HelpId | undefined;
        if (label && id && id !== shown) show(id, label);
        else hide();
    });
    container.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || !labelOf(event)) return;
        labelOf(event)?.click();
    });
    onLanguageChange(hide);
}
