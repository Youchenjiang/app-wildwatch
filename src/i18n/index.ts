/**
 * Which language the page is in, and how the page follows it.
 *
 * To add one: write a file in `languages/` of the same shape as `zh-Hant.ts` (typed as
 * `Messages`) and list it in LANGUAGES. No game code holds player-facing text,
 * so nothing else has to change.
 *
 * Text that never changes while it is on screen is marked in the markup with
 * `says`, `titled` or `named`, and `localize` fills it in, again and again as
 * the language changes. Everything else asks `words()` each time it is drawn.
 */
import { en } from "./languages/en";
import { ja } from "./languages/ja";
import { nanHant } from "./languages/nan-Hant";
import { zhHans } from "./languages/zh-Hans";
import { zhHant, type HelpId, type Messages } from "./languages/zh-Hant";

export type { HelpId, Messages } from "./languages/zh-Hant";

/** In the order the language menu shows them. */
export const LANGUAGES: readonly Messages[] = [zhHant, nanHant, en, ja, zhHans];

const STORAGE_KEY = "wildwatch.language";
/** For a device in none of these languages, the likeliest one to be read. */
const FALLBACK = "en";

/** Every path to a plain string in the messages, e.g. "controls.restart". */
type PathsOf<T> = {
    [K in keyof T & string]: T[K] extends string
        ? K
        : T[K] extends readonly unknown[] | ((...args: never[]) => unknown)
          ? never
          : `${K}.${PathsOf<T[K]>}`;
}[keyof T & string];
export type TextPath = PathsOf<Messages>;

/** The scripts a Chinese device can mean, by region when it names no script. */
function chineseCode(code: string): string {
    if (/^(nan|zh-min-nan)\b/iu.test(code)) return "nan-hant-tw";
    if (!/^zh\b/iu.test(code)) return code.toLowerCase();
    if (/hans/iu.test(code)) return "zh-hans";
    return /hant|tw|hk|mo/iu.test(code) ? "zh-hant" : "zh-hans";
}

/**
 * The best language for a device that asks for these, most wanted first.
 * `en-GB` gets `en`. Asked for nothing at all, it is the first in the menu.
 */
export function pickLanguage(wanted: readonly string[], available: readonly Messages[] = LANGUAGES): Messages {
    const base = (code: string): string => code.split("-")[0];
    const find = (code: string): Messages | undefined =>
        available.find((language) => language.code.toLowerCase() === code) ??
        available.find((language) => !/^(zh|nan)\b/u.test(code) && base(language.code) === base(code));
    for (const code of wanted) {
        const match = find(chineseCode(code));
        if (match) return match;
    }
    return (wanted.length > 0 ? find(FALLBACK) : undefined) ?? available[0];
}

function saved(): string[] {
    try {
        const code = localStorage.getItem(STORAGE_KEY);
        return code && LANGUAGES.some((language) => language.code === code) ? [code] : [];
    } catch {
        return [];
    }
}

/** `?lang=en` in a link opens the page in that language, whoever follows it. */
function linked(): string[] {
    if (typeof location === "undefined") return [];
    const code = new URLSearchParams(location.search).get("lang");
    return code ? [code] : [];
}

function deviceLanguages(): readonly string[] {
    return typeof navigator === "undefined" ? [] : (navigator.languages ?? []);
}

let current = pickLanguage([...linked(), ...saved(), ...deviceLanguages()]);
const listeners = new Set<() => void>();

/** Everything the player can read, in the language now in use. */
export function words(): Messages {
    return current;
}

export function setLanguage(code: string): void {
    const next = LANGUAGES.find((language) => language.code === code);
    if (!next) return;
    try {
        localStorage.setItem(STORAGE_KEY, code);
    } catch {
        // Kept for this visit only.
    }
    if (next === current) return;
    current = next;
    localizePage();
    for (const listener of listeners) listener();
}

/** Run something after every change of language. Returns how to stop. */
export function onLanguageChange(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** Markup attributes: the element's content, its tooltip, its spoken name. */
export const says = (path: TextPath): string => `data-says="${path}"`;
export const titled = (path: TextPath): string => `data-titled="${path}"`;
export const named = (path: TextPath): string => `data-named="${path}"`;
/** Makes a label explain itself when tapped; see `help.ts`. */
export const explains = (id: HelpId): string => `data-help="${id}" role="button" tabindex="0"`;

function lookUp(path: string): string {
    let at: unknown = current;
    for (const key of path.split(".")) at = (at as Record<string, unknown>)[key];
    return typeof at === "string" ? at : path;
}

/** Fill in every marked element at or under `root`. */
export function localize(root: ParentNode): void {
    for (const element of root.querySelectorAll<HTMLElement>("[data-says]")) {
        // The messages are this project's own files, and a few hold emphasis.
        element.innerHTML = lookUp(element.dataset["says"] ?? "");
    }
    for (const element of root.querySelectorAll<HTMLElement>("[data-titled]")) {
        element.title = lookUp(element.dataset["titled"] ?? "");
    }
    for (const element of root.querySelectorAll<HTMLElement>("[data-named]")) {
        element.setAttribute("aria-label", lookUp(element.dataset["named"] ?? ""));
    }
}

/** The parts of the page that belong to no component. */
export function localizePage(): void {
    if (typeof document === "undefined") return;
    document.documentElement.lang = current.code;
    document.title = current.title;
    localize(document);
}
