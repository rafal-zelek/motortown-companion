<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { QrcodeSvg } from "qrcode.vue";
import {
  Navigation,
  ArrowLeft,
  Map,
  Eye,
  EyeOff,
  Trash2,
  Puzzle,
  Settings,
  RefreshCw,
  ArrowDownToLine,
  Gamepad2,
  Radio,
  Route,
  ChevronRight,
} from "@lucide/vue";
import MarketProfiles from "./connection/MarketProfiles.vue";
import PhoneShortcuts from "./PhoneShortcuts.vue";
import ConnectionForm, {
  type Settings as ReceiverSettings,
} from "./connection/ConnectionForm.vue";
import { useConnection } from "./connection/live";
const { frame, connect } = useConnection();
const token = location.hash.slice(1);
const send = (command: string) =>
  (
    window as Window & {
      chrome?: { webview?: { postMessage: (s: string) => void } };
    }
  ).chrome?.webview?.postMessage(token + " " + command);
const tab = ref<"home" | "connection" | "market" | "shortcuts">("home");
const connection = ref<{
  udp: ReceiverSettings;
  gameAvailable: boolean;
  listening: boolean;
  links: string[];
}>();
const saving = ref(false),
  settingsError = ref("");
async function readSettings() {
  try {
    const r = await fetch("/api/settings", {
      headers: { "X-Launcher": token },
    });
    if (!r.ok) throw Error();
    const data = await r.json();
    connection.value = data;
    links.value = data.links.filter(
      (s: string) => !s.startsWith("http://127."),
    );
    if (!links.value.includes(share.value)) share.value = links.value[0] ?? "";
  } catch {
    settingsError.value = "Could not load receiver settings.";
  }
}
async function save(settings: ReceiverSettings) {
  if (saving.value) return;
  saving.value = true;
  settingsError.value = "";
  try {
    const r = await fetch("/api/settings", {
      method: "POST",
      headers: { "X-Launcher": token, "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });
    if (!r.ok) {
      settingsError.value = await r.text();
      return;
    }
    await readSettings();
    if (!settingsError.value) tab.value = "home";
  } catch {
    settingsError.value = "Could not save receiver settings.";
  } finally {
    saving.value = false;
  }
}
const mod = ref<{
  status: string;
  installed: boolean;
  pending: boolean;
  supported: boolean;
  unverified: boolean;
  update: boolean;
  removable: boolean;
  issue?: {path:string; advice:string};
  running: boolean;
}>();
const update = ref<{
  current: string;
  version?: string;
  message: string;
  busy: boolean;
  notes?: string;
}>({ current: "", message: "Checking for updates…", busy: true });
const links = ref<string[]>([]),
  share = ref(""),
  error = ref(""),
  busy = ref(false),
  confirm = ref(false),
  overlay = ref(true);
const live = computed(() => !!frame.value?.position_cm);
const rows = computed(() => [
  {
    icon: Gamepad2,
    label: "Motor Town",
    value: mod.value?.running ? "Running" : "Not running",
    on: mod.value?.running,
  },
  {
    icon: Radio,
    label: "Telemetry",
    value: live.value ? "Connected" : "No signal",
    on: live.value,
  },
  {
    icon: Route,
    label: "Navigation",
    value: frame.value?.gameRoute
      ? "Game GPS"
      : frame.value?.target
        ? "Local route"
        : frame.value?.gameGPS
          ? "Waiting for GPS"
          : "Local routing",
    on: !!frame.value?.target,
  },
]);
async function copyPath(path:string) {
  try { await navigator.clipboard.writeText(path); }
  catch { error.value="Select the path and copy it manually."; }
}
async function refresh() {
  try {
    const r = await fetch("/api/integration", {
      headers: { "X-Launcher": token },
    });
    if (r.ok) mod.value = await r.json();
  } catch {
    error.value = "Connection lost.";
  }
}
async function install(action: "experimental"|"install"|"uninstall"|"recheck"|"folder") {
  busy.value = true;
  error.value = "";
  try {
    const r = await fetch("/api/integration", {
      method: "POST",
      headers: { "X-Launcher": token, "Content-Type": "application/json" },
      body: JSON.stringify(action),
    });
    if (!r.ok) throw Error();
    await refresh();
  } catch {
    error.value = "Could not change game integration.";
  } finally {
    busy.value = false;
  }
}
onMounted(async () => {
  connect();
  Object.assign(window, {
    mtUpdate: (s: typeof update.value) => {
      update.value = s;
    },
    mtOverlay: (v: boolean) => (overlay.value = v),
  });
  send("ready");
  void refresh();
  setInterval(refresh, 2000);
  await readSettings();
});
</script>
<template>
  <main>
    <template v-if="tab !== 'home'">
      <header>
        <button :disabled="saving" @click="tab = 'home'">
          <ArrowLeft :size="16" />Back
        </button>
        <h1>Settings</h1>
      </header>
      <nav aria-label="Settings">
        <button
          :disabled="saving"
          :aria-pressed="tab === 'connection'"
          @click="tab = 'connection'"
        >
          <Radio :size="16" />Connection
        </button>
        <button
          :disabled="saving"
          :aria-pressed="tab === 'shortcuts'"
          @click="tab = 'shortcuts'"
        >
          <Gamepad2 :size="16" />Shortcuts
        </button>
        <button :disabled="saving" :aria-pressed="tab === 'market'" @click="tab = 'market'">Market</button>
      </nav>
      <MarketProfiles v-if="tab === 'market'" :token="token" />
      <PhoneShortcuts v-if="tab === 'shortcuts'" :send="send" />
      <section v-show="tab === 'connection'">
        <ConnectionForm
          v-if="connection"
          :value="connection.udp"
          :game-available="connection.gameAvailable"
          :sender="frame?.sender"
          :listening="connection.listening"
          :error="settingsError"
          :saving="saving"
          @save="save"
        />
        <small v-else>{{ settingsError || "Loading settings…" }}</small>
      </section>
    </template>
    <template v-else>
      <header>
        <span class="logo"><Navigation :size="24" fill="white" /></span>
        <div>
          <h1>MotorTown</h1>
          <small>Companion {{ update.current }}</small>
        </div>
        <button
          class="icon"
          aria-label="Settings"
          @click="
            tab = 'connection';
            settingsError = '';
            void readSettings();
          "
        >
          <Settings :size="17" /> Settings
        </button>
      </header>
      <div class="actions">
        <button class="primary" @click="send('map')">
          <Map :size="18" />Open map
        </button>
        <button @click="send('overlay')">
          <component :is="overlay ? EyeOff : Eye" :size="18" />{{
            overlay ? "Hide overlay" : "Show overlay"
          }}
        </button>
      </div>
      <section aria-label="Status">
        <h2 class="caption">Status</h2>
        <div v-for="r in rows" :key="r.label" class="row">
          <component :is="r.icon" :size="17" />{{ r.label }}
          <span class="status" :class="{ ok: r.on }">{{ r.value }}</span>
        </div>
        <div class="row">
          <Puzzle :size="17" />Game integration
          <span class="status" :class="{ ok: mod?.installed }">{{
            !mod
              ? "Checking…"
              : mod.pending
                ? "Pending"
                : mod.update ? "Update available" : mod.installed
                  ? "Installed"
                  : mod.unverified ? "Unverified build" : mod.supported
                    ? "Not installed"
                    : "Unavailable"
          }}</span>
        </div>
        <div class="integration">
          <small>{{
            error || mod?.issue?.advice ||
            (mod?.installed
              ? "UE4SS + MTGPS enables waypoint placement on your game GPS."
              : mod?.status) ||
            "Checking Steam…"
          }}</small>
          <small v-if="mod?.unverified" role="status">Untested game build. The map, local routes and compatible UDP telemetry remain available. Native GPS requires a recognized navigation profile. Experimental UE4SS integration may fail to load or crash the game.</small>
          <div v-if="mod && !mod.pending" class="integration-actions">
            <button v-if="mod.unverified && !mod.installed && !mod.issue" :disabled="busy" @click="install('experimental')">{{ mod.update ? "Update experimental integration" : "Install experimental integration" }}</button>
            <button v-if="mod.supported && !mod.installed" class="primary" :disabled="busy" @click="install('install')">
              <ArrowDownToLine :size="16"/>{{ mod.update ? "Update integration" : "Install" }}
            </button>
            <button v-if="mod.removable" class="danger" :disabled="busy" @click="install('uninstall')"><Trash2 :size="16"/>Uninstall</button>
            <div v-if="mod.issue" class="recovery">
              <code>{{ mod.issue.path }}</code>
              <button :disabled="busy" @click="install('folder')">Open folder</button>
              <button @click="copyPath(mod.issue.path)">Copy path</button>
            </div>
            <button v-if="!mod.supported || mod.issue" :disabled="busy" @click="install('recheck')">Recheck</button>
          </div>
        </div>
      </section>
      <section v-if="share" class="qr">
        <QrcodeSvg :value="share" :size="92" :margin="1" level="M" />
        <div>
          <h2>Open on your phone</h2>
          <small>Scan on the same Wi-Fi network.</small>
          <select
            v-if="links.length > 1"
            v-model="share"
            aria-label="Network address"
          >
            <option v-for="l in links" :key="l">{{ l }}</option></select
          ><b v-else>{{ share }}</b>
        </div>
      </section>
      <footer>
        <small>{{ update.message }}</small><button
          v-if="update.version && !update.busy"
          class="primary"
          @click="confirm = true"
        >
          Review update <ChevronRight :size="14" /></button
        ><button v-else :disabled="update.busy" @click="send('check')">
          <RefreshCw :size="14" />Check for updates
        </button>
      </footer>
      <div v-if="confirm" class="shade">
        <section role="dialog" aria-modal="true">
          <h2>Update to {{ update.version }}?</h2>
          <p>{{ update.notes }}</p>
          <small
            >Companion will verify the signed update and restart. Motor Town
            will stay open.</small
          >
          <div class="actions">
            <button @click="confirm = false">Later</button
            ><button
              class="primary"
              @click="
                confirm = false;
                send('update ' + update.version);
              "
            >
              <ArrowDownToLine :size="16" />Update
            </button>
          </div>
        </section>
      </div>
    </template>
  </main>
</template>
<style>
* {
  box-sizing: border-box;
}
body {
  margin: 0;
  background: #f1f4fb;
  color: #19243a;
  font:
    14px/1.35 "Segoe UI",
    system-ui,
    sans-serif;
}
main {
  max-width: 560px;
  margin: auto;
  padding: 16px;
  display: grid;
  gap: 12px;
  grid-template-columns: minmax(0, 1fr);
}
header,
.row,
.actions,
button,
footer,
.qr,
strong {
  display: flex;
  align-items: center;
  gap: 10px;
}
nav {
  display: flex;
  gap: 8px;
}
nav button {
  flex: 1;
}
nav button[aria-pressed="true"] {
  background: #e8e3ff;
  border-color: #6441da;
  color: #4d2ec5;
}
.logo {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  background: #6042de;
  color: white;
  border-radius: 14px;
}
h1,
h2 {
  margin: 0;
  letter-spacing: -0.4px;
}
h1 {
  font-size: 21px;
  line-height: 1.1;
}
h2 {
  font-size: 16px;
}
small {
  font-size: 12px;
  color: #58657a;
  display: block;
  margin-top: 3px;
}
section {
  background: white;
  border: 1px solid #dfe4f0;
  border-radius: 18px;
  padding: 15px;
  box-shadow: 0 2px 6px #303f6805;
}
button,
select {
  cursor: pointer;
  border: 1px solid #aca4d7;
  border-radius: 10px;
  background: white;
  color: #49329f;
  font:
    650 13px "Segoe UI",
    system-ui;
  padding: 9px 12px;
  justify-content: center;
  gap: 7px;
  box-shadow: 0 2px 0 #45338622;
  transition:
    background 0.12s,
    transform 0.12s;
}
button:hover:enabled,
select:hover {
  background: #eeeaff;
  border-color: #694bce;
}
button:active:enabled {
  transform: translateY(2px);
  box-shadow: none;
}
button:focus-visible,
select:focus-visible {
  outline: 3px solid #967aff;
  outline-offset: 2px;
}
button:disabled {
  opacity: 0.55;
  cursor: default;
}
.icon {
  margin-left: auto;
}
.caption {
  font:
    700 11px "Segoe UI",
    system-ui;
  letter-spacing: 1.35px;
  text-transform: uppercase;
  color: #69748c;
  margin-bottom: 5px;
}
.row {
  padding: 7px 0;
  font-weight: 600;
}
.row svg {
  color: #75819a;
}
.status {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  font-weight: 500;
  color: #58657a;
}
.status::before {
  content: "";
  width: 8px;
  height: 8px;
  background: #a4aec1;
  border-radius: 50%;
}
.ok {
  color: #006950;
}
.ok::before {
  background: #0bab81;
}
.integration-actions,.recovery {display:flex; flex-wrap:wrap; gap:6px; min-width:0}
.recovery {flex-basis:100%}
.recovery code {flex:1 0 100%; min-width:0; overflow-wrap:anywhere; user-select:all; font-size:12px}
.integration small {overflow-wrap:anywhere}
.integration {
  display: grid;
  grid-template-columns:minmax(0,1fr);
  gap: 8px;
  border-top: 1px solid #e6e9f2;
  margin-top: 6px;
  padding-top: 12px;
  justify-content: space-between;
}
.integration small,
footer small {
  margin: 0;
}
.danger {
  color: #ad3344;
  border-color: #da9ea9;
  box-shadow: 0 2px 0 #ad334415;
}
.danger:hover:enabled {
  background: #fff0f3;
  border-color: #b6334a;
}
.actions button {
  flex: 1;
  min-height: 44px;
  font-size: 14px;
}
.primary {
  color: white;
  background: #6140d5;
  border-color: #5736c6;
}
.primary:hover:enabled {
  background: #4a2bb5;
}
.qr {
  gap: 16px;
  padding: 12px 15px;
}
.qr svg {
  flex: none;
}
.qr div {
  min-width: 0;
}
.qr b,
select {
  display: block;
  font-size: 12px;
  margin-top: 6px;
  max-width: 100%;
}
.qr b {
  font-weight: 500;
  color: #364363;
  overflow-wrap: anywhere;
}
select {
  padding: 5px 8px;
}
footer {
  justify-content: space-between;
}
footer button,
.integration button {
  flex: none;
}
.shade .actions {
  margin-top: 14px;
}
@media (max-width: 375px) {
  main {
    padding: 10px;
    gap: 10px;
  }
  .actions button,
  button {
    padding: 8px;
    font-size: 12px;
  }
  .row {
    font-size: 13px;
  }
  .qr {
    gap: 10px;
  }
  .integration {
    flex-wrap: wrap;
  }
}
.shade {
  position: fixed;
  inset: 0;
  background: #15133370;
  display: grid;
  place-items: center;
  padding: 18px;
}
.shade section {
  width: 100%;
}
p {
  white-space: pre-wrap;
  overflow: auto;
  max-height: 40vh;
  overflow-wrap: anywhere;
}
</style>
