import { nextTick, ref } from "vue";
import "./phone.css";
type Bridge = Window & {
  chrome?: { webview?: { postMessage: (s: string) => void } };
  mtPad?: (
    buttons: number,
    x: number,
    y: number,
    z: number,
    dt: number,
  ) => void;
  mtNotice?: (text: string) => void;
  mtFocus?: (on: boolean) => void;
};
const host = window as Bridge;
export const sendPhone = (s: string) => host.chrome?.webview?.postMessage(s);
export const phone = new URLSearchParams(location.search).has("phone");
export const focused = ref(false),
  notice = ref("");
export function setupPhone(app: {
  panel: () => string;
  back: () => boolean;
  drive: () => void;
  open: (name: "poi" | "search") => void;
  pick: () => void;
  pan: (x: number, y: number, z: number) => void;
}) {
  if (!phone) return;
  document.body.classList.add("phone");
  const send = sendPhone;
  let timeout = 0;
  host.mtNotice = (text) => {
    notice.value = text;
    clearTimeout(timeout);
    timeout = window.setTimeout(() => (notice.value = ""), 2400);
  };
  function clear() {
    document.querySelector(".pad-focus")?.classList.remove("pad-focus");
  }
  function visible(n: HTMLElement) {
    return (
      !n.closest("details:not([open]) > :not(summary)") &&
      !n.matches(":disabled") &&
      n.getClientRects().length > 0
    );
  }
  function move(step: number) {
    const root = app.panel()
      ? document.querySelector("aside,.popup")
      : document;
    if (!root) return;
    const list = Array.from(
      root.querySelectorAll<HTMLElement>(
        "button:not(:disabled),summary,select,input[type=checkbox]",
      ),
    ).filter(visible);
    const i = list.findIndex((n) => n.classList.contains("pad-focus"));
    const current = list[i];
    if (current instanceof HTMLSelectElement && Math.abs(step) == 2) {
      current.selectedIndex = Math.max(
        0,
        Math.min(current.length - 1, current.selectedIndex + Math.sign(step)),
      );
      current.dispatchEvent(new Event("change"));
      return;
    }
    const next =
      list[
        i < 0
          ? step < 0
            ? list.length - 1
            : 0
          : (i + Math.sign(step) + list.length) % list.length
      ];
    clear();
    if (next) {
      next.classList.add("pad-focus");
      next.scrollIntoView({ block: "nearest" });
    }
  }
  host.mtFocus = (on) => {
    focused.value = on;
    document.body.classList.toggle("editing", on);
    clear();
    app.back();
    app.drive();
    send("phone:focus=" + on);
  };
  host.mtPad = (b, x, y, z, dt) => {
    if (!focused.value) return;
    const marked = document.querySelector<HTMLElement>(".pad-focus");
    const current = marked && visible(marked) ? marked : null;
    if (marked && !current) clear();
    if (b & 0x2000) {
      if (app.back() || current) {
        clear();
        return;
      }
      send("back");
      return;
    }
    if (b & 0x8000) {
      clear();
      app.back();
      app.drive();
      return;
    }
    if (b & 0x4000 || b & 0x300) {
      clear();
      app.open(b & 0x4000 ? "search" : "poi");
      void nextTick(() => move(1));
      return;
    }
    if (b & 15) {
      move(b & 1 ? -1 : b & 2 ? 1 : b & 4 ? -2 : 2);
      return;
    }
    if (b & 0x1000) {
      if (current) {
        if (current instanceof HTMLSelectElement) {
          move(2);
          return;
        }
        current.click();
        if (
          !current.isConnected ||
          !current.closest("aside") ||
          !visible(current)
        )
          clear();
      } else if (!app.panel()) app.pick();
      else move(1);
      void nextTick(() => {
        const focus = document.querySelector<HTMLElement>(".pad-focus");
        if (focus && !visible(focus)) clear();
        if (app.panel() && !document.querySelector(".pad-focus")) move(1);
      });
      return;
    }
    if (!app.panel() && (x || y || z)) {
      clear();
      app.pan(x * dt * 510, -y * dt * 510, z * dt * 3);
    }
  };
  send("phone:ready " + innerWidth + "x" + innerHeight);
}
