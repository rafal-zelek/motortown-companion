import { ref, shallowRef, onUnmounted } from "vue";
import type { Packet } from "../navigation";
export interface Frame extends Packet {
  target: number[] | null;
  sender: string;
  revision: number;
  meters?: number;
  minutes?: number;
  unreachable?: boolean;
}
export async function post(url: string, body: unknown) {
  const r = await fetch("/api/" + url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw Error(await r.text());
}
export function useConnection() {
  const frame = shallowRef<Frame>(),
    error = ref("");
  let socket: WebSocket | undefined,
    dead = false;
  async function connect() {
    if (location.hash) {
      const r = await fetch("/api/session", {
        method: "POST",
        headers: { Authorization: "Bearer " + location.hash.slice(1) },
      });
      history.replaceState(null, "", location.pathname);
      if (!r.ok) error.value = "Session expired. Open the new link.";
    }
    if (dead) return;
    socket = new WebSocket(
      location.origin.replace(/^http/, "ws") + "/api/live",
    );
    socket.onmessage = (e) => {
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
    socket.onclose = () => {
      frame.value = undefined;
      if (!dead) setTimeout(connect, 1500);
    };
  }
  onUnmounted(() => {
    dead = true;
    socket?.close();
  });
  return { connect, frame, error };
}
