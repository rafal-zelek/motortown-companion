/**
 * The launcher's "Mods" HTTP API. The contract is described in docs/mods-api.md;
 * the Go side implements it, the mock in ./mock stands in until then.
 */

/** Catalog text: `en` is the author's base text, `pl` the translation if any. */
export type Localized<T = string> = { en: T; pl?: T };

export type ModState =
  | "notInstalled"
  | "installed"
  | "updateAvailable"
  | "needsRepair"
  | "blocked";

export type HardBlockKind =
  | "attestationMissing"
  | "attestationInvalid"
  | "catalogMismatch"
  | "releaseReplaced";

/** A release that can never be installed. */
export type Block = {
  kind: HardBlockKind;
  version: string;
  releaseUrl: string;
};

export type ModSummary = {
  id: string;
  /** "owner/repo", lower case. */
  repo: string;
  name: string;
  summary: Localized;
  /** Image path served by the launcher, or null for the default icon. */
  icon: string | null;
  cover: string | null;
  state: ModState;
  /** Latest version the catalog offers. */
  version: string;
  installedVersion?: string;
  /** The game was updated after this mod was installed. A hint, not a blocker. */
  gameChanged?: boolean;
  /** Set when `version` can't be installed, also while an older one is installed. */
  block?: Block;
};

export type Repository = {
  repo: string;
  name: string;
  /** The repository can no longer be opened; `mods` then holds installed ones only. */
  gone: boolean;
  mods: ModSummary[];
};

export type Overview = {
  game: { running: boolean; build: string };
  repositories: Repository[];
  /** Installed mods whose repository was removed from the list. */
  orphans: ModSummary[];
  /** When the newest catalogs were fetched, ISO 8601. */
  checkedAt: string | null;
  checking: boolean;
  offline: boolean;
  noticeAccepted: boolean;
  /** The mod that puts Companion's route on the in-game GPS. */
  gpsModId: string;
  /** An operation that is still open, so a reloaded window can show it again. */
  operationId: string | null;
};

export type Provenance = {
  /** "notChecked": the release was not downloaded yet. */
  status: "verified" | "rejected" | "notChecked" | "offline";
  virusTotal?: {
    status: "clean" | "flagged" | "none";
    flagged: number;
    total: number;
    date?: string;
    url?: string;
  };
  /** The player already accepted the scan result of this file. */
  accepted: boolean;
  technical?: { id: string; tag: string; sha256: string; commit: string };
};

export type ModDetails = ModSummary & {
  /** From the catalog; shown only when it is on the same owner's github.com. */
  homepage?: string;
  description: Localized;
  changes: Localized<string[]>;
  screenshots: { image: string; caption: Localized }[];
  /** Newest first. Notes are in the author's language. */
  versions: { version: string; date?: string; notes: string[] }[];
  /** Federation build strings, e.g. "0.7.21-B1194". */
  testedBuilds: string[];
  /** null until the package was inspected. */
  nativeCode: boolean | null;
  provenance: Provenance;
};

export type OperationAction = "install" | "update" | "remove" | "repair";
export type Step =
  | "check"
  | "download"
  | "verify"
  | "install"
  | "remove"
  | "repair";

export type Blocker =
  | { kind: "gameRunning"; running: boolean }
  | { kind: "foreignLoader"; paths: string[] }
  | {
      kind: "unknownBuild";
      build: string;
      testedBuilds: string[];
      digest: string;
    }
  | { kind: "offline" }
  | { kind: "downloadFailed" }
  | { kind: HardBlockKind; releaseUrl: string }
  | {
      kind: "flagged";
      digest: string;
      flagged: number;
      total: number;
      detections: { engine: string; name: string }[];
      reportUrl: string;
    }
  | { kind: "unscanned"; digest: string }
  | { kind: "interrupted"; modId: string };

export type BlockerKind = Blocker["kind"];

export type OperationMod = {
  id: string;
  repo: string;
  name: string;
  icon: string | null;
  version: string;
  installedVersion?: string;
};

export type Operation = {
  id: string;
  action: OperationAction;
  mods: OperationMod[];
  /** Repository that is removed from the list once the mods are removed. */
  repo?: string;
  state: "running" | "blocked" | "done" | "failed" | "cancelled";
  step: Step;
  /** false while files are being written. */
  cancellable: boolean;
  /** Bytes, during "download". */
  progress?: { received: number; total: number };
  blocker?: Blocker;
  error?: {
    reason: "modifiedFiles" | "other";
    message?: string;
    paths: string[];
  };
};

export type OperationRequest = {
  action: OperationAction;
  modIds: string[];
  removeRepository?: string;
};

export type OperationAnswer =
  | { answer: "continue" }
  | { answer: "accept"; digest: string }
  | { answer: "cancel" };

export type AddError =
  | "invalid"
  /** No such repository, a private one, or one without a mod catalog. */
  | "notFound"
  | "serverOnly"
  | "badCatalog"
  | "newerCatalog"
  | "duplicate"
  | "offline";

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message = code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface ModsApi {
  overview(): Promise<Overview>;
  /** `force: false` lets the launcher skip a check made within the last hour. */
  check(force: boolean): Promise<Overview>;
  addRepository(
    url: string,
    signal?: AbortSignal,
  ): Promise<{ repo: string; name: string }>;
  /** Removes the list entry only; installed mods become orphans. */
  removeRepository(repo: string): Promise<Overview>;
  mod(id: string): Promise<ModDetails>;
  /** Turns an image path into something an <img> can show. */
  image(path: string): Promise<string>;
  acceptNotice(): Promise<void>;
  startOperation(request: OperationRequest): Promise<Operation>;
  operation(id: string): Promise<Operation>;
  answerOperation(id: string, answer: OperationAnswer): Promise<Operation>;
  /** Opens a GitHub or VirusTotal page in the player's browser. */
  openLink(url: string): Promise<void>;
  /** Opens the folder of the files an operation reported. */
  openFolder(operationId: string): Promise<void>;
}

export type ApiConfig = {
  /**
   * Origin of the loopback-only listener that serves /api/mods, e.g.
   * "http://127.0.0.1:41234". Empty means the page's own origin (dev proxy).
   */
  baseUrl: string;
  /** The launcher token, sent as X-Launcher. */
  token: string;
};

/**
 * The launcher injects the address as `window.mtModsApi` or `?modsApi=`.
 * Only a loopback address is taken, so the token can't be sent elsewhere.
 */
export function modsBaseUrl(search: string, injected?: string): string {
  const value = injected ?? new URLSearchParams(search).get("modsApi") ?? "";
  return /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/.test(value)
    ? value
    : "";
}

export function httpApi(
  { baseUrl, token }: ApiConfig,
  request: typeof fetch = (...args) => fetch(...args),
): ModsApi {
  const images = new Map<string, Promise<string>>();
  async function call(path: string, init: RequestInit = {}) {
    const response = await request(baseUrl + "/api/mods" + path, {
      ...init,
      headers: {
        "X-Launcher": token,
        ...(init.method === "POST"
          ? { "Content-Type": "application/json" }
          : {}),
      },
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new ApiError(
        response.status,
        body.error ?? "failed",
        body.message ?? body.error,
      );
    }
    return response;
  }
  const json = async <T>(path: string, init?: RequestInit) =>
    (await call(path, init)).json() as Promise<T>;
  const post = (body: unknown = {}, signal?: AbortSignal): RequestInit => ({
    method: "POST",
    body: JSON.stringify(body),
    signal,
  });
  const id = encodeURIComponent;
  const dataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  return {
    overview: () => json(""),
    check: (force) => json("/check", post({ force })),
    addRepository: (url, signal) => json("/repos", post({ url }, signal)),
    removeRepository: (repo) =>
      json("/repos/" + repo.split("/").map(id).join("/"), { method: "DELETE" }),
    mod: (mod) => json("/items/" + id(mod)),
    image(path) {
      // <img> cannot send the token header, so images are fetched and inlined.
      let url = images.get(path);
      if (!url) {
        url = path.startsWith("/api/mods/images/")
          ? call(path.slice("/api/mods".length))
              .then((r) => r.blob())
              .then(dataUrl)
          : Promise.reject(new ApiError(400, "badImagePath"));
        url.catch(() => images.delete(path));
        images.set(path, url);
      }
      return url;
    },
    acceptNotice: async () => void (await call("/notice", post())),
    startOperation: (body) => json("/operations", post(body)),
    operation: (op) => json("/operations/" + id(op)),
    answerOperation: (op, answer) =>
      json(`/operations/${id(op)}/answer`, post(answer)),
    openLink: async (url) => void (await call("/open", post({ url }))),
    openFolder: async (operationId) =>
      void (await call("/open", post({ operationId }))),
  };
}
