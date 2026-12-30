/** The Mods API in the browser: every state of the prototype, nothing downloaded. */
import {
  ApiError,
  type AddError,
  type Blocker,
  type HardBlockKind,
  type ModDetails,
  type ModsApi,
  type ModSummary,
  type Operation,
  type Overview,
} from "../api.ts";
import { isHard, steps } from "../flow.ts";
import { parseRepoLink } from "../repo-link.ts";
import { mods } from "./data.ts";
import { glyphs } from "./glyphs.ts";
import { scene } from "./scenes.ts";

export type ModKey = keyof typeof mods;
type Fault =
  | "attMissing"
  | "attInvalid"
  | "mismatch"
  | "replaced"
  | "vt"
  | "vtMany"
  | "noscan"
  | "later"
  | "download"
  | "interrupted"
  | "changedFiles";

export type MockState = {
  repos: string[];
  gone: string[];
  inst: Partial<Record<ModKey, string>>;
  broken: Partial<Record<ModKey, boolean>>;
  gameChanged: Partial<Record<ModKey, boolean>>;
  blocked: Partial<Record<ModKey, Fault>>;
  fault: Partial<Record<ModKey, Fault>>;
  accepted: Record<string, boolean>;
  game: boolean;
  unknownBuild: boolean;
  offline: boolean;
  loader: boolean;
  noticeAccepted: boolean;
  /** The launcher hasn't answered yet: the list shows its skeleton. */
  loading: boolean;
  /** Keeps "Looking for mods in…" on screen. */
  slowAdd: boolean;
  checkedMinutesAgo: number;
};

const companion = "rafal-zelek/motortown-companion";
const repositories: Record<string, { name: string; mods: ModKey[] }> = {
  [companion]: { name: "MotorTown Companion", mods: ["gps"] },
  "example-garage/motortown-mods": {
    name: "Night Shift Mods",
    mods: ["dimmer", "cargo"],
  },
  "example-rally/co-driver": { name: "Co-Driver", mods: ["pace"] },
  // The longest names the catalog format allows.
  "example-longhaul-logistics-collective/motortown-quality-of-life-mods": {
    name: "Long-Haul Logistics Collective: Quality of Life Mods (Beta)",
    mods: ["long", "eight"],
  },
};
const replies: Record<string, AddError> = {
  "example-studio/deleted-repo": "notFound",
  "example-studio/private-mods": "notFound",
  "example-studio/textures": "notFound",
  "example-studio/server-tools": "serverOnly",
  "example-studio/broken-catalog": "badCatalog",
  "example-studio/future-catalog": "newerCatalog",
};
const hardKinds: Partial<Record<Fault, HardBlockKind>> = {
  attMissing: "attestationMissing",
  attInvalid: "attestationInvalid",
  mismatch: "catalogMismatch",
  replaced: "releaseReplaced",
};
const detections = [
  ["ExampleAV", "Trojan.Generic"],
  ["SampleScan", "Suspicious.Packed"],
  ["DemoSec", "Riskware.Hook"],
  ["MockShield", "Malware.Heuristic"],
  ["TestGuard", "PUA.Injector"],
  ["FakeSoft", "Trojan.Agent"],
  ["NullScan", "Suspicious.Loader"],
  ["DummyAV", "Riskware.Tool"],
  ["StubDefender", "Generic.Dll"],
];
const build = "0.7.21-B1194";
const testedBuilds = [build, "0.7.20-B1171"];

const hex = (seed: string, length = 64) => {
  let h = 2166136261,
    out = "";
  while (out.length < length) {
    for (const c of seed + out.length)
      h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    out += h.toString(16).padStart(8, "0");
  }
  return out.slice(0, length);
};
const svgUrl = (svg: string) =>
  "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
const imagePath = (name: string) => "/api/mods/images/" + name;
const releaseUrl = (key: ModKey) =>
  `https://github.com/${mods[key].repo}/releases/tag/v${mods[key].version}`;
const digest = (key: ModKey) => hex(mods[key].name + mods[key].version);
const reportUrl = (key: ModKey) =>
  "https://www.virustotal.com/gui/file/" + digest(key);

type Run = {
  op: Operation;
  step: number;
  generation: number;
  buildAccepted: boolean;
};

export function createMockApi(
  initial: Partial<MockState> = {},
  { speed = 1 } = {},
) {
  const s: MockState = {
    repos: [companion],
    gone: [],
    inst: {},
    broken: {},
    gameChanged: {},
    blocked: {},
    fault: {},
    accepted: {},
    game: false,
    unknownBuild: false,
    offline: false,
    loader: false,
    noticeAccepted: true,
    slowAdd: false,
    loading: false,
    checkedMinutesAgo: 5,
    ...initial,
  };
  const runs = new Map<string, Run>();
  let checkedAt = Date.now() - s.checkedMinutesAgo * 60_000;
  let nextId = 0;
  let note = (_: string) => {};
  const sleep = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms * speed));
  const copy = <T>(value: T): T => structuredClone(value);

  const keyOf = (id: string) => {
    const key = (Object.keys(mods) as ModKey[]).find((k) => idOf(k) === id);
    if (!key) throw new ApiError(404, "notFound");
    return key;
  };
  const idOf = (key: ModKey) => `${mods[key].repo.split("/")[0]}.${key}`;

  function summary(key: ModKey): ModSummary {
    const m = mods[key];
    const installed = s.inst[key];
    const block = s.blocked[key];
    const listed = s.repos.includes(m.repo) && !s.gone.includes(m.repo);
    const state = s.broken[key]
      ? "needsRepair"
      : installed
        ? installed !== m.version && listed && !block
          ? "updateAvailable"
          : "installed"
        : block
          ? "blocked"
          : "notInstalled";
    return {
      id: idOf(key),
      repo: m.repo,
      name: m.name,
      summary: { ...m.summary },
      icon: imagePath("icon-" + key),
      cover: m.shots.length ? imagePath("shot-" + m.shots[0].image) : null,
      state,
      version: m.version,
      installedVersion: installed,
      gameChanged: !!(installed && s.gameChanged[key] && !s.broken[key]),
      block: block && {
        kind: hardKinds[block]!,
        version: m.version,
        releaseUrl: releaseUrl(key),
      },
    };
  }

  function overview(): Overview {
    return {
      game: { running: s.game, build: s.unknownBuild ? "0.7.22-B1201" : build },
      repositories: s.repos.map((repo) => ({
        repo,
        name: repositories[repo].name,
        gone: s.gone.includes(repo),
        mods: repositories[repo].mods
          .filter((k) => !s.gone.includes(repo) || s.inst[k])
          .map(summary),
      })),
      orphans: (Object.keys(s.inst) as ModKey[])
        .filter((k) => !s.repos.includes(mods[k].repo))
        .map(summary),
      checkedAt: new Date(checkedAt).toISOString(),
      checking: false,
      offline: s.offline,
      noticeAccepted: s.noticeAccepted,
      gpsModId: idOf("gps"),
      operationId: null,
    };
  }

  function details(key: ModKey): ModDetails {
    const m = mods[key];
    const fault = s.fault[key];
    const unchecked = s.offline || fault === "later";
    const flagged = fault === "vt" ? 3 : fault === "vtMany" ? 9 : m.vt[0];
    return {
      ...summary(key),
      homepage: m.homepage,
      description: { ...m.description },
      changes: copy(m.changes) as unknown as ModDetails["changes"],
      screenshots: m.shots.map((shot) => ({
        image: imagePath("shot-" + shot.image),
        caption: { ...shot.caption },
      })),
      versions: copy(m.versions) as unknown as ModDetails["versions"],
      testedBuilds,
      nativeCode: m.native,
      provenance: {
        status: unchecked
          ? s.offline
            ? "offline"
            : "notChecked"
          : fault === "attMissing" || fault === "attInvalid"
            ? "rejected"
            : "verified",
        accepted: !!s.accepted[key + m.version],
        ...(!unchecked && {
          virusTotal:
            fault === "noscan"
              ? { status: "none", flagged: 0, total: 0 }
              : {
                  status: flagged ? "flagged" : "clean",
                  flagged,
                  total: m.vt[1],
                  date: m.vt[2],
                  url: reportUrl(key),
                },
          technical: {
            id: idOf(key),
            tag: "v" + m.version,
            sha256: digest(key),
            commit: hex(m.repo, 40),
          },
        }),
      },
    };
  }

  function block(run: Run, blocker: Blocker) {
    run.op.state = "blocked";
    run.op.blocker = blocker;
    run.op.cancellable = true;
    delete run.op.progress;
    if (isHard(blocker.kind))
      for (const mod of run.op.mods) {
        const key = keyOf(mod.id);
        s.blocked[key] = s.fault[key];
      }
  }

  /** Runs from the current step until the end or the next blocker. */
  async function advance(run: Run) {
    const generation = ++run.generation;
    const alive = () => run.generation === generation;
    const wait = async (ms: number) => {
      await sleep(ms);
      return alive();
    };
    const { op } = run;
    const keys = op.mods.map((m) => keyOf(m.id));
    const key = keys[0];
    const m = mods[key];
    const all = steps[op.action];
    op.state = "running";
    delete op.blocker;
    while (run.step < all.length) {
      const step = all[run.step];
      const fault = s.fault[key];
      op.step = step;
      op.cancellable = !["install", "remove", "repair"].includes(step);
      const downloads = op.action === "install" || op.action === "update";
      if (step === "check") {
        if (!(await wait(800))) return;
        if (s.game) return block(run, { kind: "gameRunning", running: true });
        if (downloads && s.loader)
          return block(run, {
            kind: "foreignLoader",
            paths: [
              "…\\Motor Town\\MotorTown\\Binaries\\Win64\\dwmapi.dll",
              "…\\Motor Town\\MotorTown\\Binaries\\Win64\\ue4ss\\",
            ],
          });
        if (downloads && s.unknownBuild && !run.buildAccepted)
          return block(run, {
            kind: "unknownBuild",
            build: "0.7.22-B1201",
            testedBuilds: [build],
            digest: digest(key),
          });
      }
      if (step === "download") {
        if (s.offline) {
          if (!(await wait(900))) return;
          return block(run, { kind: "offline" });
        }
        const total = Math.round(m.mb * 1048576);
        for (let pct = 0; pct <= 100; pct += 4) {
          op.progress = { received: (total * pct) / 100, total };
          if (fault === "download" && pct >= 60) {
            delete s.fault[key];
            return block(run, { kind: "downloadFailed" });
          }
          if (!(await wait(55))) return;
        }
        delete op.progress;
      }
      if (step === "verify") {
        if (!(await wait(1100))) return;
        const hardKind = hardKinds[fault!];
        if (hardKind)
          return block(run, { kind: hardKind, releaseUrl: releaseUrl(key) });
        if (!s.accepted[key + m.version]) {
          if (fault === "vt" || fault === "vtMany") {
            const found = detections.slice(0, fault === "vt" ? 3 : 9);
            return block(run, {
              kind: "flagged",
              digest: digest(key),
              flagged: found.length,
              total: m.vt[1],
              detections: found.map(([engine, name]) => ({ engine, name })),
              reportUrl: reportUrl(key),
            });
          }
          if (fault === "noscan")
            return block(run, { kind: "unscanned", digest: digest(key) });
        }
      }
      if (step === "install") {
        if (s.game) {
          run.step = 0;
          return block(run, { kind: "gameRunning", running: true });
        }
        if (!(await wait(1300))) return;
        s.inst[key] = m.version;
        if (fault === "interrupted") {
          delete s.fault[key];
          s.broken[key] = true;
          return block(run, { kind: "interrupted", modId: idOf(key) });
        }
        delete s.broken[key];
        delete s.blocked[key];
        if (fault === "later") delete s.fault[key];
      }
      if (step === "remove") {
        if (!(await wait(1000))) return;
        for (const k of keys) {
          delete s.inst[k];
          delete s.broken[k];
        }
        if (op.repo) s.repos = s.repos.filter((r) => r !== op.repo);
      }
      if (step === "repair") {
        if (!(await wait(1500))) return;
        if (fault === "changedFiles") {
          op.state = "failed";
          op.cancellable = true;
          op.error = {
            reason: "modifiedFiles",
            paths: [
              "…\\Motor Town\\MotorTown\\Binaries\\Win64\\ue4ss\\Mods\\MTGPS\\Scripts\\main.lua",
            ],
          };
          return;
        }
        delete s.broken[key];
      }
      run.step++;
    }
    op.state = "done";
    op.cancellable = true;
  }

  const found = (id: string) => {
    const run = runs.get(id);
    if (!run) throw new ApiError(404, "notFound");
    return run;
  };

  const api: ModsApi = {
    overview: async () => {
      if (s.loading) await new Promise(() => {});
      return overview();
    },
    check: async (force) => {
      if (s.loading) await new Promise(() => {});
      if (force) {
        await sleep(1000);
        if (!s.offline) checkedAt = Date.now();
      }
      return overview();
    },
    async addRepository(url, signal) {
      const repo = parseRepoLink(url);
      const refuse = (code: AddError) => {
        throw new ApiError(422, code);
      };
      if (!repo) refuse("invalid");
      if (s.repos.includes(repo)) refuse("duplicate");
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, s.slowAdd ? 1e9 : 1200 * speed);
        signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(signal.reason);
        });
      });
      if (s.offline) refuse("offline");
      if (replies[repo]) refuse(replies[repo]);
      if (!repositories[repo]) refuse("notFound");
      s.repos.push(repo);
      return { repo, name: repositories[repo].name };
    },
    removeRepository: async (repo) => {
      s.repos = s.repos.filter((r) => r !== repo);
      return overview();
    },
    mod: async (id) => details(keyOf(id)),
    async image(path) {
      const name = path.slice(path.lastIndexOf("/") + 1);
      if (name.startsWith("shot-")) return svgUrl(scene(name.slice(5)));
      const m = mods[name.slice(5) as ModKey];
      return svgUrl(
        `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 52 52"><defs><linearGradient id="g" x1="0" y1="0" x2=".6" y2="1"><stop stop-color="${m.colors[0]}"/><stop offset="1" stop-color="${m.colors[1]}"/></linearGradient></defs><rect width="52" height="52" fill="url(#g)"/><g transform="translate(12.5 12.5) scale(1.125)" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${glyphs[m.glyph]}</g></svg>`,
      );
    },
    acceptNotice: async () => {
      s.noticeAccepted = true;
    },
    async startOperation({ action, modIds, removeRepository }) {
      const keys = modIds.map(keyOf);
      const id = "mock-" + ++nextId;
      const run: Run = {
        step: 0,
        generation: 0,
        buildAccepted: false,
        op: {
          id,
          action,
          repo: removeRepository,
          mods: keys.map((k) => summary(k)),
          state: "running",
          step: "check",
          cancellable: true,
        },
      };
      runs.set(id, run);
      void advance(run);
      return copy(run.op);
    },
    async operation(id) {
      const run = found(id);
      if (run.op.blocker?.kind === "gameRunning")
        run.op.blocker.running = s.game;
      return copy(run.op);
    },
    async answerOperation(id, reply) {
      const run = found(id);
      const { op } = run;
      if (reply.answer === "cancel") {
        if (!op.cancellable) throw new ApiError(409, "notCancellable");
        run.generation++;
        op.state = "cancelled";
        delete op.blocker;
      } else if (reply.answer === "accept") {
        const kind = op.blocker?.kind;
        // Consent is for the file that was shown, nothing else.
        if (
          !op.blocker ||
          !("digest" in op.blocker) ||
          op.blocker.digest !== reply.digest
        )
          throw new ApiError(409, "notAcceptable");
        if (kind === "unknownBuild") run.buildAccepted = true;
        else if (kind === "flagged" || kind === "unscanned") {
          const key = keyOf(op.mods[0].id);
          s.accepted[key + mods[key].version] = true;
        }
        void advance(run);
      } else void advance(run);
      return copy(op);
    },
    openLink: async (url) => note("Would open in your browser: " + url),
    openFolder: async () => note("Would open the game folder in Explorer."),
  };

  return Object.assign(api, {
    state: s,
    idOf,
    /** Where the mock says what a real launcher would do outside the window. */
    onNote(listener: (text: string) => void) {
      note = listener;
    },
  });
}
export type MockApi = ReturnType<typeof createMockApi>;
