import { strings } from "./strings.ts";

export type Lang = "en" | "pl";
export type Key = keyof typeof strings;
export type Params = Record<string, string | number>;

/** The launcher has no language setting, so the browser decides; English otherwise. */
export function detectLang(languages: readonly string[]): Lang {
  return languages[0]?.toLowerCase().split("-")[0] === "pl" ? "pl" : "en";
}

export function pluralForm(
  lang: Lang,
  n: number,
  forms: Partial<Record<Intl.LDMLPluralRule, string>>,
): string {
  return forms[new Intl.PluralRules(lang).select(n)] ?? forms.other ?? "";
}

export function translate(lang: Lang, key: Key, params: Params = {}): string {
  const entry = strings[key][lang];
  const text =
    typeof entry === "string"
      ? entry
      : pluralForm(lang, Number(params.n), entry);
  return text.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ""));
}

/** Catalog text in the player's language, or the author's base text. */
export function localized<T>(lang: Lang, text: { en: T; pl?: T }): T {
  return (lang === "pl" ? text.pl : undefined) ?? text.en;
}

/** "0.7.21-B1194" as the game writes it. */
export const formatBuild = (build: string) =>
  build.replace(/-(B\d+)$/, " ($1)");

/** "just now", "5 minutes ago", "3 hours ago" … */
export function ago(lang: Lang, iso: string, now = Date.now()): string {
  const seconds = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (!(seconds >= 60)) return translate(lang, "mods.justnow");
  const [size, unit] =
    seconds < 3600
      ? ([60, "minute"] as const)
      : seconds < 86400
        ? ([3600, "hour"] as const)
        : ([86400, "day"] as const);
  return new Intl.RelativeTimeFormat(lang, { numeric: "always" }).format(
    -Math.floor(seconds / size),
    unit,
  );
}

export function megabytes(lang: Lang, bytes: number): string {
  return new Intl.NumberFormat(lang, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(bytes / 1048576);
}
