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
  gameWritable?: boolean;
  destination_kind?: number;
  destination_distance_m?: number;
}
// The launcher opens maps on the game PC with a grant to set in-game waypoints.
const grant = /^#waypoint=(\w+)$/.exec(location.hash)?.[1];
if (grant) {
  sessionStorage.setItem("waypoint", grant);
  history.replaceState(null, "", location.pathname + location.search);
}
export async function post(url: string, body: unknown) {
  const r = await fetch("/api/" + url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Waypoint": sessionStorage.getItem("waypoint") ?? "",
    },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw Error(await r.text());
}
export function useConnection() {
  const frame = shallowRef<Frame>(),
    error = ref("");
  let socket: WebSocket | undefined,
    dead = false;
  let retry = 0;
  async function connect() {
    clearTimeout(retry);
    if (socket) {
      socket.onclose = null;
      socket.close();
    }
    function reconnect() {
      if (!dead) retry = window.setTimeout(connect, 2500);
    }
    try {
      if (dead) return;
      error.value = "";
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
        reconnect();
      };
    } catch {
      error.value = "Reconnecting…";
      reconnect();
    }
  }

  onUnmounted(() => {
    dead = true;
    clearTimeout(retry);
    socket?.close();
  });
  return { connect, frame, error };
}
