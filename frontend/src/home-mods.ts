/** The "Mods" row of the home page: what it says about Federation's overview. */

/** The part of GET /mods/api/mods that the home page reads. */
export type ModsOverview = {
  game: { running: boolean };
  repositories: { mods: Mod[] }[];
};
type Mod = {
  id: string;
  name: string;
  state: string;
  installedVersion: string | null;
  gameChanged?: boolean;
};
export type Lang = "en" | "pl";

/** The mod that puts Companion's destination on the GPS in the game. */
export const gpsMod = "rafal.gps-integration";

export const texts = {
  en: {
    mods: "Mods",
    open: "Open mods",
    install: "Install",
    repair: "Repair",
    loading: "Loading mods…",
    loadError: "Could not load mods.",
    broken: "Needs repair",
    none: "No mods installed",
    brokenHint:
      "An install didn’t finish. Repair it before you start the game.",
    updateHint: "Nothing updates by itself. You choose when.",
    gpsMissing:
      "Install GPS Integration to send destinations from Companion to the in-game GPS.",
  },
  pl: {
    mods: "Mody",
    open: "Otwórz mody",
    install: "Zainstaluj",
    repair: "Napraw",
    loading: "Wczytuję mody…",
    loadError: "Nie udało się wczytać modów.",
    broken: "Wymaga naprawy",
    none: "Brak zainstalowanych modów",
    brokenHint:
      "Instalacja nie została dokończona. Napraw ją, zanim uruchomisz grę.",
    updateHint: "Nic nie aktualizuje się samo. Ty decydujesz kiedy.",
    gpsMissing:
      "Zainstaluj GPS Integration, aby wysyłać cele z Companion do GPS w grze.",
  },
};

type Forms = Partial<Record<Intl.LDMLPluralRule, string>>;
const counted: Record<
  "updates" | "installed" | "changed",
  Record<Lang, Forms>
> = {
  updates: {
    en: { one: "# update available", other: "# updates available" },
    pl: {
      one: "# aktualizacja",
      few: "# aktualizacje",
      other: "# aktualizacji",
    },
  },
  installed: {
    en: { one: "# mod installed", other: "# mods installed" },
    pl: {
      one: "# zainstalowany mod",
      few: "# zainstalowane mody",
      other: "# zainstalowanych modów",
    },
  },
  changed: {
    en: {
      other:
        "# mods were installed before the last game update. If the game misbehaves, remove them or wait for updates.",
    },
    pl: {
      few: "# mody zainstalowano przed ostatnią aktualizacją gry. Jeśli gra działa źle, usuń je albo poczekaj na aktualizacje.",
      other:
        "# modów zainstalowano przed ostatnią aktualizacją gry. Jeśli gra działa źle, usuń je albo poczekaj na aktualizacje.",
    },
  },
};
function count(lang: Lang, what: keyof typeof counted, n: number) {
  const forms = counted[what][lang];
  const form = forms[new Intl.PluralRules(lang).select(n)] ?? forms.other!;
  return form.replace("#", String(n));
}
const changedOne = {
  en: (name: string) =>
    `${name} was installed before the last game update. If the game misbehaves, remove it or wait for an update.`,
  pl: (name: string) =>
    `Mod ${name} zainstalowano przed ostatnią aktualizacją gry. Jeśli gra działa źle, usuń go albo poczekaj na aktualizację.`,
};

/** Like Federation's page: Polish when the browser prefers it, else English. */
export const detectLang = (languages: readonly string[]): Lang =>
  languages[0]?.toLowerCase().split("-")[0] === "pl" ? "pl" : "en";

/** The status, one line under it, and the button for the most urgent thing. */
export function homeRow(lang: Lang, overview?: ModsOverview, failed = false) {
  const t = texts[lang];
  if (!overview)
    return { status: failed ? t.loadError : t.loading, tone: "", hint: "" };
  const mods = overview.repositories.flatMap((r) => r.mods);
  const broken = mods.find((m) => m.state === "needsRepair");
  if (broken)
    return {
      status: t.broken,
      tone: "warn",
      hint: t.brokenHint,
      action: { do: "repair" as const, id: broken.id, name: broken.name },
    };
  const installed = mods.filter((m) => m.installedVersion).length;
  const updates = mods.filter((m) => m.state === "updateAvailable").length;
  const changed = mods.filter((m) => m.gameChanged);
  const gps = mods.find((m) => m.id === gpsMod);
  return {
    status: updates
      ? count(lang, "updates", updates)
      : installed
        ? count(lang, "installed", installed)
        : t.none,
    tone: updates ? "new" : installed ? "ok" : "",
    hint:
      changed.length > 1
        ? count(lang, "changed", changed.length)
        : changed.length
          ? changedOne[lang](changed[0].name)
          : gps?.installedVersion
            ? t.updateHint
            : t.gpsMissing,
    warn: changed.length > 0,
    action:
      gps?.state === "notInstalled" && !installed
        ? { do: "install" as const, id: gps.id, name: gps.name }
        : undefined,
  };
}
