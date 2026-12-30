/** Starts the launcher view: security policy, the Mods API and its store. */
import { createApp } from "vue";
import Launcher from "../Launcher.vue";
import { httpApi, modsBaseUrl } from "./api";
import { applyContentSecurityPolicy } from "./csp";
import { detectLang } from "./i18n";
import { createModsStore } from "./store";

export async function startLauncher() {
  const query = new URLSearchParams(location.search);
  const injected = (window as Window & { mtModsApi?: string }).mtModsApi;
  const baseUrl = modsBaseUrl(location.search, injected);
  applyContentSecurityPolicy(baseUrl);
  // The mock is left out of release builds: `?mock=<scenario>` in `npm run dev`,
  // or VITE_MODS_MOCK=1 to bake it into a build.
  const scenario =
    import.meta.env.VITE_MODS_MOCK === "1" ||
    (import.meta.env.DEV && query.has("mock"))
      ? (await import("./mock/scenarios")).scenarioMock(query.get("mock") ?? "")
      : undefined;
  const lang = scenario && query.get("lang");
  const store = createModsStore(
    scenario?.mock ?? httpApi({ baseUrl, token: location.hash.slice(1) }),
    detectLang(lang ? [lang] : navigator.languages),
  );
  createApp(Launcher, { mods: store }).mount("#app");
  if (scenario) {
    Object.assign(window, { mtMock: scenario.mock });
    await scenario.play(store);
  }
}
