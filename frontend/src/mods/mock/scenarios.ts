/** The prototype's scenario panel as data: the state to start from and what to click. */
import type { OperationAction } from "../api.ts";
import type { ModsStore } from "../store.ts";
import {
  createMockApi,
  type MockApi,
  type MockState,
  type ModKey,
} from "./mock.ts";

type Scenario = {
  state?: Partial<MockState>;
  open?: (store: ModsStore, mock: MockApi) => unknown;
};

const companion = "rafal-zelek/motortown-companion";
const night = "example-garage/motortown-mods";
const both = [companion, night];
const haul =
  "example-longhaul-logistics-collective/motortown-quality-of-life-mods";
const mixed: Partial<MockState> = {
  repos: both,
  inst: { gps: "1.1.0", dimmer: "1.4.0" },
};

const list = (store: ModsStore) => store.openMods();
const add = (url: string) => (store: ModsStore) => {
  store.openMods();
  store.openAdd();
  if (!url || store.state.dialog?.type !== "add") return;
  store.state.dialog.url = url;
  void store.add();
};
const page = (key: ModKey) => (store: ModsStore, mock: MockApi) =>
  store.openPage(mock.idOf(key));
const flow =
  (key: ModKey, action: OperationAction = "install") =>
  (store: ModsStore, mock: MockApi) => {
    store.openMods();
    store.run(action, mock.idOf(key));
  };
const install = (key: ModKey, state: Partial<MockState> = {}): Scenario => ({
  state: { repos: both, ...state },
  open: flow(key),
});
const adding = (url: string, state: Partial<MockState> = {}): Scenario => ({
  state: { ...mixed, ...state },
  open: add(url),
});

export const scenarios = {
  // Launcher home
  homeUpdate: { state: mixed },
  homeNew: { state: { noticeAccepted: false } },
  homeBroken: { state: { inst: { gps: "1.2.0" }, broken: { gps: true } } },
  // Mods list
  mixed: { state: mixed, open: list },
  first: { state: { noticeAccepted: false }, open: list },
  empty: { state: { repos: [], noticeAccepted: false }, open: list },
  offlineList: { state: { ...mixed, offline: true }, open: list },
  goneRepo: { state: { ...mixed, gone: [night] }, open: list },
  blockedList: {
    state: {
      repos: both,
      inst: { gps: "1.2.0" },
      blocked: { cargo: "attMissing" },
      fault: { cargo: "attMissing" },
    },
    open: list,
  },
  orphans: {
    state: { repos: [companion], inst: { gps: "1.2.0", dimmer: "1.4.0" } },
    open: list,
  },
  brokenList: {
    state: {
      repos: both,
      inst: { gps: "1.2.0", dimmer: "1.4.0" },
      broken: { dimmer: true },
    },
    open: list,
  },
  gameChanged: {
    state: { ...mixed, gameChanged: { dimmer: true } },
    open: list,
  },
  homeGameChanged: {
    state: {
      repos: both,
      inst: { gps: "1.2.0", dimmer: "1.4.0" },
      gameChanged: { dimmer: true },
    },
  },
  loading: { state: { repos: both, loading: true }, open: list },
  stress: {
    state: { repos: [haul, companion], inst: { eight: "3.0.0" } },
    open: list,
  },
  homeGameChangedMany: {
    state: { ...mixed, gameChanged: { gps: true, dimmer: true } },
  },
  // Add repository
  addOpen: adding(""),
  addLoading: adding("https://github.com/example-rally/co-driver", {
    slowAdd: true,
  }),
  addInvalid: adding("https://example.com/cool-mods"),
  addMissing: adding("github.com/example-studio/deleted-repo"),
  addPrivate: adding("github.com/example-studio/private-mods"),
  addNoCatalog: adding("github.com/example-studio/textures"),
  addServerOnly: adding("github.com/example-studio/server-tools"),
  addBadCatalog: adding("github.com/example-studio/broken-catalog"),
  addNewerCatalog: adding("github.com/example-studio/future-catalog"),
  addDuplicate: adding("github.com/" + night),
  addOffline: adding("github.com/example-rally/co-driver", { offline: true }),
  // Mod page
  page: { state: { repos: both }, open: page("dimmer") },
  pageUpdate: {
    state: { repos: both, inst: { gps: "1.1.0" } },
    open: page("gps"),
  },
  pageFlagged: {
    state: { repos: both, fault: { cargo: "vt" } },
    open: page("cargo"),
  },
  pageUnscanned: {
    state: { repos: both, fault: { cargo: "noscan" } },
    open: page("cargo"),
  },
  pageAccepted: {
    state: {
      repos: both,
      inst: { cargo: "0.9.2" },
      fault: { cargo: "vt" },
      accepted: { "cargo0.9.2": true },
    },
    open: page("cargo"),
  },
  pageNotChecked: {
    state: { repos: both, fault: { dimmer: "later" } },
    open: page("dimmer"),
  },
  pageOffline: {
    state: { repos: both, offline: true },
    open: page("dimmer"),
  },
  pageRejected: {
    state: {
      repos: both,
      fault: { cargo: "attInvalid" },
      blocked: { cargo: "attInvalid" },
    },
    open: page("cargo"),
  },
  pageUnknownBuild: {
    state: { repos: both, unknownBuild: true },
    open: page("dimmer"),
  },
  pageNoShots: { state: { repos: [haul, companion] }, open: page("long") },
  pageEight: {
    state: { repos: [haul, companion], inst: { eight: "3.0.0" } },
    open: page("eight"),
  },
  pageMismatch: {
    state: {
      repos: both,
      fault: { cargo: "mismatch" },
      blocked: { cargo: "mismatch" },
    },
    open: page("cargo"),
  },
  pageGameChanged: {
    state: { ...mixed, gameChanged: { dimmer: true } },
    open: page("dimmer"),
  },
  zoom: {
    state: { repos: both },
    open: (store, mock) => {
      store.openPage(mock.idOf("dimmer"));
      store.state.dialog = { type: "zoom" };
    },
  },
  // Install
  notice: install("dimmer", { noticeAccepted: false }),
  noticeAbout: {
    state: mixed,
    open: (store) => {
      store.openMods();
      store.state.dialog = { type: "notice" };
    },
  },
  installOk: install("dimmer"),
  gameRunning: install("dimmer", { game: true }),
  unknownBuild: install("dimmer", { unknownBuild: true }),
  foreignLoader: install("dimmer", { loader: true }),
  offline: install("dimmer", { offline: true }),
  downloadFailed: install("dimmer", { fault: { dimmer: "download" } }),
  flagged: install("cargo", { fault: { cargo: "vt" } }),
  unscanned: install("cargo", { fault: { cargo: "noscan" } }),
  attestationMissing: install("cargo", { fault: { cargo: "attMissing" } }),
  attestationInvalid: install("cargo", { fault: { cargo: "attInvalid" } }),
  catalogMismatch: install("cargo", { fault: { cargo: "mismatch" } }),
  flaggedMany: install("cargo", { fault: { cargo: "vtMany" } }),
  releaseReplaced: install("cargo", { fault: { cargo: "replaced" } }),
  seeWhy: {
    state: {
      repos: both,
      blocked: { cargo: "attMissing" },
      fault: { cargo: "attMissing" },
    },
    open: (store, mock) => {
      store.openMods();
      const mod = store.find(mock.idOf("cargo"));
      if (mod) store.why(mod);
    },
  },
  // Update, repair, remove
  update: {
    state: { repos: both, inst: { gps: "1.1.0" } },
    open: flow("gps", "update"),
  },
  updateBlocked: {
    state: {
      repos: both,
      inst: { dimmer: "1.3.1" },
      fault: { dimmer: "attInvalid" },
    },
    open: flow("dimmer", "update"),
  },
  interrupted: install("dimmer", { fault: { dimmer: "interrupted" } }),
  repair: {
    state: {
      repos: both,
      inst: { gps: "1.2.0", dimmer: "1.4.0" },
      broken: { dimmer: true },
    },
    open: flow("dimmer", "repair"),
  },
  repairChangedFiles: {
    state: {
      repos: both,
      inst: { gps: "1.2.0" },
      broken: { gps: true },
      fault: { gps: "changedFiles" },
    },
    open: flow("gps", "repair"),
  },
  removeMod: {
    state: mixed,
    open: (store, mock) => {
      store.openMods();
      const mod = store.find(mock.idOf("dimmer"));
      if (mod) store.state.dialog = { type: "removeMod", mod };
    },
  },
  removeRepository: {
    state: mixed,
    open: (store) => {
      store.openMods();
      const repo = store.state.overview?.repositories.find(
        (r) => r.repo === night,
      );
      if (repo) store.state.dialog = { type: "removeRepo", repo, also: false };
    },
  },
} satisfies Record<string, Scenario>;

export type ScenarioName = keyof typeof scenarios;

export function scenarioMock(name: string, options?: { speed?: number }) {
  const scenario: Scenario =
    scenarios[name as ScenarioName] ?? scenarios.homeUpdate;
  const mock = createMockApi(structuredClone(scenario.state ?? {}), options);
  return {
    mock,
    /** Call once, with a store built on `mock`. */
    async play(store: ModsStore) {
      mock.onNote(store.toast);
      const first = store.refresh();
      // The loading scenario's first answer never comes.
      if (!scenario.state?.loading) await first;
      await scenario.open?.(store, mock);
    },
  };
}
