/** State and actions of the Mods screens, shared by the home row, the screens and the dialogs. */
import { computed, reactive } from "vue";
import {
  ApiError,
  type AddError,
  type HardBlockKind,
  type ModDetails,
  type ModsApi,
  type ModSummary,
  type Operation,
  type OperationAction,
  type OperationAnswer,
  type OperationRequest,
  type Overview,
  type Repository,
} from "./api";
import { isLive, needsConsent } from "./flow";
import { translate, type Key, type Lang, type Params } from "./i18n";
import { parseRepoLink } from "./repo-link";

const companionRepo = "rafal-zelek/motortown-companion";

export type Dialog =
  | { type: "notice"; next?: OperationRequest }
  | {
      type: "add";
      url: string;
      busy: boolean;
      slug: string;
      error?: AddError;
    }
  | { type: "removeMod"; mod: ModSummary }
  | { type: "removeRepo"; repo: Repository; also: boolean }
  | { type: "zoom" }
  | {
      type: "operation";
      op: Operation;
      consent: boolean;
      sending: boolean;
      /** Name of the repository being removed, for the closing message. */
      repoName?: string;
    };

export function createModsStore(
  api: ModsApi,
  lang: Lang,
  { pollMs = 300 } = {},
) {
  const state = reactive({
    screen: "home" as "home" | "mods" | "page",
    overview: null as Overview | null,
    loadError: false,
    checking: false,
    pageId: "",
    details: null as ModDetails | null,
    shot: 0,
    dialog: null as Dialog | null,
    toast: "",
    /** Repository that was just added, for the highlight. */
    fresh: "",
  });
  const t = (key: Key, params?: Params) => translate(lang, key, params);

  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let adding: AbortController | undefined;
  let sequence = 0;
  let attached = false;
  let disposed = false;

  function toast(text: string) {
    state.toast = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (state.toast = ""), 4200);
  }
  const fail = () => toast(t("err.generic"));

  const allMods = computed(() => [
    ...(state.overview?.repositories.flatMap((r) => r.mods) ?? []),
    ...(state.overview?.orphans ?? []),
  ]);
  const find = (id: string) => allMods.value.find((m) => m.id === id);

  let shown = "";
  async function loadDetails() {
    const id = state.pageId;
    try {
      const details = await api.mod(id);
      if (state.pageId === id) state.details = details;
    } catch {
      if (state.pageId === id) {
        fail();
        openMods();
      }
    }
  }
  function use(overview: Overview) {
    state.overview = overview;
    state.loadError = false;
    if (state.screen === "page") {
      const mod = find(state.pageId);
      // The page belongs to a listed repository; leave it when that is gone.
      if (!overview.repositories.some((r) => r.repo === mod?.repo))
        state.screen = "mods";
      else if (JSON.stringify(mod) !== shown) {
        shown = JSON.stringify(mod);
        void loadDetails();
      }
    }
    if (!attached) {
      attached = true;
      if (overview.operationId && !state.dialog)
        void attach(overview.operationId);
    }
  }
  async function refresh(request = () => api.overview()) {
    const mine = ++sequence;
    try {
      const overview = await request();
      if (mine === sequence && !disposed) use(overview);
      return overview;
    } catch {
      if (mine === sequence) state.loadError = true;
    }
  }

  function openHome() {
    state.screen = "home";
  }
  function openMods() {
    state.screen = "mods";
    state.pageId = "";
    void refresh(() => api.check(false));
  }
  function openPage(id: string) {
    state.screen = "page";
    state.pageId = id;
    state.shot = 0;
    state.details = null;
    shown = JSON.stringify(find(id));
    void loadDetails();
  }
  async function check() {
    if (state.checking) return;
    state.checking = true;
    const overview = await refresh(() => api.check(true));
    state.checking = false;
    if (!overview) fail();
    else if (overview.offline) toast(t("add.e.offline"));
  }

  // ----- operations -----
  const current = () =>
    state.dialog?.type === "operation" ? state.dialog : undefined;

  function apply(op: Operation) {
    const dialog = current();
    if (!dialog || dialog.op.id !== op.id) return;
    const before = dialog.op;
    if (before.blocker?.kind !== op.blocker?.kind) dialog.consent = false;
    dialog.op = op;
    if (op.state === "cancelled") return dismiss();
    if (op.state === "done" && dialog.repoName) {
      toast(t("rm.repo.ok", { name: dialog.repoName }));
      return dismiss();
    }
    if (op.state !== before.state || op.blocker?.kind !== before.blocker?.kind)
      void refresh();
    schedule();
  }
  function schedule() {
    clearTimeout(pollTimer);
    const dialog = current();
    if (disposed || !dialog?.op.id || !isLive(dialog.op)) return;
    const { id } = dialog.op;
    pollTimer = setTimeout(async () => {
      try {
        const op = await api.operation(id);
        if (!current()?.sending) apply(op);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          fail();
          dismiss();
        } else schedule();
      }
    }, pollMs);
  }
  async function attach(id: string) {
    try {
      const op = await api.operation(id);
      if (state.dialog || op.state === "done" || op.state === "cancelled")
        return;
      state.dialog = { type: "operation", op, consent: false, sending: false };
      schedule();
    } catch {
      /* it finished in the meantime */
    }
  }
  async function start(request: OperationRequest, repoName?: string) {
    const provisional: Operation = {
      id: "",
      action: request.action,
      mods: request.modIds.flatMap((id) => find(id) ?? []),
      repo: request.removeRepository,
      state: "running",
      step: "check",
      cancellable: true,
    };
    state.dialog = {
      type: "operation",
      op: provisional,
      consent: false,
      sending: false,
      repoName,
    };
    const dialog = state.dialog;
    try {
      const op = await api.startOperation(request);
      if (state.dialog !== dialog) {
        // Closed before the launcher answered.
        await api.answerOperation(op.id, { answer: "cancel" });
        return;
      }
      dialog.op = { ...provisional, id: op.id };
      apply(op);
    } catch {
      if (state.dialog === dialog) dismiss();
      fail();
    }
  }
  /** Install, Update, Remove or Repair; the first install shows the notice once. */
  function run(action: OperationAction, modId: string) {
    const request = { action, modIds: [modId] };
    const downloads = action === "install" || action === "update";
    if (downloads && state.overview && !state.overview.noticeAccepted)
      state.dialog = { type: "notice", next: request };
    else void start(request);
  }
  async function acceptNotice() {
    if (state.dialog?.type !== "notice" || !state.dialog.next) return;
    const next = state.dialog.next;
    try {
      await api.acceptNotice();
    } catch {
      return fail();
    }
    if (state.overview) state.overview.noticeAccepted = true;
    void start(next);
  }
  async function answer(reply: OperationAnswer) {
    const dialog = current();
    if (!dialog || dialog.sending) return;
    dialog.sending = true;
    try {
      const op = await api.answerOperation(dialog.op.id, reply);
      dialog.sending = false;
      apply(op);
    } catch {
      dialog.sending = false;
      fail();
      schedule();
    }
  }
  const resume = () => answer({ answer: "continue" });
  function acceptRisk() {
    const dialog = current();
    const blocker = dialog?.op.blocker;
    if (!dialog || !blocker || !("digest" in blocker)) return;
    if (needsConsent(blocker.kind) && !dialog.consent) return;
    void answer({ answer: "accept", digest: blocker.digest });
  }
  /** "See why": the blocked release explains itself without starting anything. */
  function why(mod: ModSummary) {
    if (!mod.block) return;
    const { kind, releaseUrl, version } = mod.block;
    state.dialog = {
      type: "operation",
      consent: false,
      sending: false,
      op: {
        id: "",
        action: mod.installedVersion ? "update" : "install",
        mods: [{ ...mod, version }],
        state: "blocked",
        step: "verify",
        cancellable: true,
        blocker: { kind: kind as HardBlockKind, releaseUrl },
      },
    };
  }

  // ----- dialogs -----
  function dismiss() {
    clearTimeout(pollTimer);
    adding?.abort();
    state.dialog = null;
    void refresh();
  }
  /** Esc, Cancel and Close. Writing files can't be interrupted. */
  function close() {
    const dialog = current();
    if (dialog) {
      const { op } = dialog;
      if (op.state === "running" && !op.cancellable) return;
      if (op.id && (op.state === "running" || op.state === "blocked"))
        void api
          .answerOperation(op.id, { answer: "cancel" })
          .then(() => refresh())
          .catch(() => {});
    }
    dismiss();
  }

  /** Previous or next screenshot, wrapping around. */
  function step(by: number) {
    const count = state.details?.screenshots.length;
    if (count) state.shot = (state.shot + by + count) % count;
  }
  function openAdd() {
    state.dialog = { type: "add", url: "", busy: false, slug: "" };
  }
  function added(repo: string, name: string) {
    state.screen = "mods";
    state.fresh = repo;
    toast(t("add.ok", { name }));
  }
  async function add() {
    const dialog = state.dialog;
    if (dialog?.type !== "add" || dialog.busy) return;
    dialog.slug = parseRepoLink(dialog.url);
    dialog.error = !dialog.slug
      ? "invalid"
      : state.overview?.repositories.some((r) => r.repo === dialog.slug)
        ? "duplicate"
        : undefined;
    if (dialog.error) return;
    dialog.busy = true;
    adding = new AbortController();
    const { signal } = adding;
    try {
      const { repo, name } = await api.addRepository(dialog.url, signal);
      if (signal.aborted) return;
      await refresh();
      state.dialog = null;
      added(repo, name);
    } catch (error) {
      if (signal.aborted) return;
      dialog.busy = false;
      if (error instanceof ApiError && error.code !== "failed")
        dialog.error = error.code as AddError;
      else fail();
    }
  }
  async function restore() {
    try {
      const { repo, name } = await api.addRepository(
        "github.com/" + companionRepo,
      );
      await refresh();
      added(repo, name);
    } catch (error) {
      toast(
        error instanceof ApiError && error.code === "offline"
          ? t("add.e.offline")
          : t("err.generic"),
      );
    }
  }
  async function removeRepository() {
    const dialog = state.dialog;
    if (dialog?.type !== "removeRepo") return;
    const { repo, name, mods } = dialog.repo;
    const installed = mods.filter((m) => m.installedVersion).map((m) => m.id);
    if (dialog.also && installed.length)
      return start(
        { action: "remove", modIds: installed, removeRepository: repo },
        name,
      );
    state.dialog = null;
    const done = await refresh(() => api.removeRepository(repo));
    if (done) toast(t("rm.repo.ok", { name }));
    else fail();
  }

  return {
    api,
    lang,
    t,
    state,
    allMods,
    find,
    toast,
    refresh,
    openHome,
    openMods,
    openPage,
    check,
    run,
    start,
    acceptNotice,
    resume,
    acceptRisk,
    why,
    close,
    step,
    openAdd,
    add,
    restore,
    removeRepository,
    openLink: (url: string) => void api.openLink(url).catch(fail),
    openFolder: (id: string) => void api.openFolder(id).catch(fail),
    dispose() {
      disposed = true;
      clearTimeout(pollTimer);
      clearTimeout(toastTimer);
      adding?.abort();
    },
  };
}

export type ModsStore = ReturnType<typeof createModsStore>;
