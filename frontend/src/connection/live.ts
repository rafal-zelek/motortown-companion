import { ref, shallowRef, onUnmounted } from "vue";
import type { Packet } from "../navigation";
export interface Frame extends Packet {
  target: number[] | null;
  sender: string;
  revision: number;
  meters?: number;
  minutes?: number;
  unreachable?: boolean;
  arrived?: boolean;
  gameRoute?: boolean;
  routeSource?: "autopilot" | "minimap" | "job" | "manual" | "missions";
  routeSlot?: number;
  gameGPS?: boolean;
  destination_kind?: number;
  destination_distance_m?: number;
}
export async function post(url: string, body: unknown) {
  const r = await fetch("/api/" + url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok)
    throw Error(
      (await r.text()).trim() || "The request failed (" + r.status + ")",
    );
}
// The server sends its state ten times a second, so this much silence means the
// link is gone even if the socket has not noticed (phone left Wi-Fi, PC slept).
const silenceMs = 5000;

export function useConnection() {
  const frame = shallowRef<Frame>(),
    // undefined until the first attempt succeeds or fails.
    connected = ref<boolean>();
  let socket: WebSocket | undefined,
    dead = false;
  let retry = 0,
    silence = 0;
  function drop() {
    clearTimeout(silence);
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = null;
      socket.close();
      socket = undefined;
    }
  }
  function lost() {
    drop();
    connected.value = false;
    frame.value = undefined;
    if (!dead) retry = window.setTimeout(connect, 2500);
  }
  function listen() {
    clearTimeout(silence);
    silence = window.setTimeout(lost, silenceMs);
  }
  async function connect() {
    clearTimeout(retry);
    drop();
    if (dead) return;
    try {
      socket = new WebSocket(
        location.origin.replace(/^http/, "ws") + "/api/live",
      );
    } catch {
      lost();
      return;
    }
    listen();
    socket.onopen = () => {
      connected.value = true;
    };
    socket.onmessage = (e) => {
      listen();
      const next: Frame = JSON.parse(e.data);
      const old = frame.value;
      if (old && old.revision === next.revision && next.position_cm) {
        for (const key of [
          "points_cm",
          "node_ids",
          "meters",
          "minutes",
        ] as const)
          Object.assign(next, { [key]: old[key] });
      }
      frame.value = next;
    };
    socket.onclose = lost;
  }

  onUnmounted(() => {
    dead = true;
    clearTimeout(retry);
    drop();
  });
  return { connect, frame, connected };
}
