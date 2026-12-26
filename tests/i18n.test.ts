import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LANGUAGES, onLanguageChange, pickLanguage, setLanguage, words } from "../src/i18n";
import { zhHant, type Messages } from "../src/i18n/languages/zh-Hant";
import { BALANCE_BAND, ORACLE_MANA } from "../src/sim/challenge";

/** Every text in a language by its path; a function is called with samples. */
function texts(node: unknown, path = ""): Map<string, unknown> {
    if (typeof node === "function") {
        // Numbers do for every argument: each ends up inside a template.
        const samples = Array.from({ length: Math.max(1, node.length) }, (_, index) => index + 11);
        return new Map([[path, (node as (...args: unknown[]) => unknown)(...samples)]]);
    }
    if (typeof node !== "object" || node === null) return new Map([[path, node]]);
    return new Map(Object.entries(node).flatMap(([key, value]) => [...texts(value, path ? `${path}.${key}` : key)]));
}

const pick = (...wanted: string[]): string => pickLanguage(wanted).code;

describe.each(LANGUAGES.map((language) => [language.code, language] as const))("language %s", (_code, language) => {
    const all = texts(language);

    it("has every text the source has, and no other", () => {
        expect([...all.keys()].sort()).toEqual([...texts(zhHant).keys()].sort());
    });

    it("leaves nothing empty or unfinished", () => {
        for (const [path, text] of all) {
            expect(typeof text, path).toBe("string");
            expect(String(text).trim(), path).not.toBe("");
            expect(String(text), path).not.toMatch(/undefined|NaN|\[object/u);
        }
    });

    it("explains the green ranges and the reward the game really uses", () => {
        for (const kind of ["herbivore", "carnivore"] as const) {
            for (const edge of BALANCE_BAND[kind]) expect(language.help[kind]).toContain(String(edge));
        }
        expect(language.help.goal).toContain(`+${ORACLE_MANA}`);
    });

    it("keeps what goes on a tile or a button short enough for a phone", () => {
        // A wide character takes the room of two narrow ones.
        const width = (text: string): number => [...text].reduce((sum, char) => sum + (char > "\u2e7f" ? 2 : 1), 0);
        const { powers, scenes, boons, options, guide } = language.challenge;
        for (const { name, hint } of Object.values(powers)) {
            expect(width(name), name).toBeLessThanOrEqual(9);
            expect(width(hint), hint).toBeLessThanOrEqual(28);
        }
        for (const { asks } of Object.values(scenes)) expect(width(asks), asks).toBeLessThanOrEqual(44);
        for (const { desc } of Object.values(boons)) expect(width(desc), desc).toBeLessThanOrEqual(40);
        for (const text of [options.heading, guide.heading]) expect(width(text), text).toBeLessThanOrEqual(20);
    });

    it("uses only characters that a phone has a glyph for", () => {
        // CJK outside the basic plane shows as an empty box on many phones.
        expect([...all.values()].join("")).not.toMatch(/[\u{20000}-\u{3FFFF}]/u);
    });
});

describe("a text differs between languages", () => {
    const names = (read: (language: Messages) => string): Set<string> => new Set(LANGUAGES.map(read));

    it("in its own name and in how it greets the player", () => {
        expect(names((language) => language.languageName).size).toBe(LANGUAGES.length);
        expect(names((language) => language.challenge.menu.intro).size).toBe(LANGUAGES.length);
    });
});

describe("choosing a language for a device", () => {
    it("takes the first one it can read", () => {
        expect(pick("ja-JP", "en-US")).toBe("ja");
        expect(pick("fr-FR", "ja")).toBe("ja");
        expect(pick("en-GB")).toBe("en");
    });

    it("tells the two Chinese scripts apart by script or region", () => {
        expect(pick("zh-TW")).toBe("zh-Hant");
        expect(pick("zh-Hant-HK")).toBe("zh-Hant");
        expect(pick("zh-CN")).toBe("zh-Hans");
        expect(pick("zh-Hans-TW")).toBe("zh-Hans");
        expect(pick("zh")).toBe("zh-Hans");
    });

    it("knows Taiwanese by its codes", () => {
        expect(pick("nan-TW")).toBe("nan-Hant-TW");
        expect(pick("nan-Hant-TW")).toBe("nan-Hant-TW");
        expect(pick("zh-min-nan")).toBe("nan-Hant-TW");
    });

    it("falls back to English for a device in none of them", () => {
        expect(pick("fr-FR", "de")).toBe("en");
    });

    it("opens in the first language when the device says nothing", () => {
        expect(pick()).toBe(LANGUAGES[0].code);
    });
});

describe("changing the language", () => {
    const store = new Map<string, string>();
    const before = words().code;

    beforeEach(() => {
        store.clear();
        vi.stubGlobal("localStorage", {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => store.set(key, value),
        });
    });
    afterEach(() => {
        setLanguage(before);
        vi.unstubAllGlobals();
    });

    it("changes what is said, tells whoever listens, and is remembered", () => {
        const heard = vi.fn();
        const stop = onLanguageChange(heard);
        setLanguage("ja");
        expect(words().code).toBe("ja");
        expect(heard).toHaveBeenCalledTimes(1);
        expect([...store.values()]).toEqual(["ja"]);
        stop();
        setLanguage("en");
        expect(heard).toHaveBeenCalledTimes(1);
    });

    it("ignores a language it does not have", () => {
        setLanguage("xx");
        expect(words().code).toBe(before);
        expect(store.size).toBe(0);
    });

    it("still changes where nothing can be stored", () => {
        vi.stubGlobal("localStorage", {
            setItem: () => {
                throw new Error("blocked");
            },
        });
        setLanguage("en");
        expect(words().code).toBe("en");
    });
});
