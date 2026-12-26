import { LANGUAGES, named, onLanguageChange, setLanguage, words } from ".";

/** A language menu, as markup. The names are each language's own. */
export function languageMenu(): string {
    const options = LANGUAGES.map((language) => `<option value="${language.code}">${language.languageName}</option>`);
    return `
        <label class="language-menu">
            <span aria-hidden="true">🌐</span>
            <select data-language ${named("language")}>${options.join("")}</select>
        </label>`;
}

/** Make every language menu under `root` work, and follow each other. */
export function wireLanguageMenus(root: ParentNode): () => void {
    const menus = [...root.querySelectorAll<HTMLSelectElement>("[data-language]")];
    const follow = (): void => {
        for (const menu of menus) menu.value = words().code;
    };
    for (const menu of menus) {
        menu.addEventListener("change", () => setLanguage(menu.value));
        // The game and the picker listen for keys; a letter typed to choose a
        // language must not restart a run.
        menu.addEventListener("keydown", (event) => event.stopPropagation());
    }
    follow();
    return onLanguageChange(follow);
}
