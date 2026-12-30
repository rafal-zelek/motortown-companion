import { onMounted, onUnmounted, shallowRef } from "vue";

export type View = "jobs" | "sites" | "drivers";
export type OpenKind = "job" | "site" | "driver";
export interface Route {
  view: View;
  open?: { kind: OpenKind; id: string };
}
const homes: Record<OpenKind, View> = { job: "jobs", site: "sites", driver: "drivers" };
const write = (r: Route) => "#" + r.view + (r.open ? "/" + r.open.kind + "/" + encodeURIComponent(r.open.id) : "");
export function parseRoute(hash: string): Route {
  const [view, kind, id] = hash.replace(/^#/, "").split("/");
  const known = view === "sites" || view === "drivers" ? view : "jobs";
  return kind in homes && id ? { view: known, open: { kind: kind as OpenKind, id: decodeURIComponent(id) } } : { view: known };
}

/** What the panel shows. It lives in the address, so Back works and a page can be shared. */
export function useRoute(fixed?: string) {
  const route = shallowRef(parseRoute(fixed ?? location.hash));
  let depth = 0;
  function go(next: Route) {
    if (write(next) === write(route.value)) return;
    if (fixed === undefined) history.pushState({ marketDepth: ++depth }, "", write(next));
    route.value = next;
  }
  const open = (kind: OpenKind, id: string) => go({ view: route.value.open ? route.value.view : homes[kind], open: { kind, id } });
  const show = (view: View) => go({ view });
  /** To the previous page, or to the list when there is none. */
  function back() {
    if (fixed === undefined && depth > 0) history.back();
    else if (route.value.open) {
      if (fixed === undefined) history.replaceState({ marketDepth: 0 }, "", write({ view: route.value.view }));
      route.value = { view: route.value.view };
    }
  }
  const sync = () => {
    depth = history.state?.marketDepth ?? 0;
    route.value = parseRoute(location.hash);
  };
  onMounted(() => { if (fixed === undefined) { depth = history.state?.marketDepth ?? 0; window.addEventListener("popstate", sync); } });
  onUnmounted(() => window.removeEventListener("popstate", sync));
  return { route, open, show, back };
}
