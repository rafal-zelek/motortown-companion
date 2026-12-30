import type { ModSummary } from "./api.ts";
import type { ModsStore } from "./store.ts";

/** The small line under a mod's name. */
export function versionLine(store: ModsStore, mod: ModSummary): string {
  const { installedVersion: old, version } = mod;
  if (mod.block && old)
    return store.t("mod.updateBlocked", { v: mod.block.version, old });
  if (mod.state === "updateAvailable" && old)
    return store.t("mod.vchange", { a: old, b: version });
  return store.t("mod.version", { v: old ?? version });
}
