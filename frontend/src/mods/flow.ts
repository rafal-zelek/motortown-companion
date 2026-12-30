/** What the operation window shows: steps and, per blocker, its buttons. */
import type {
  Blocker,
  BlockerKind,
  Operation,
  OperationAction,
  Step,
} from "./api.ts";
import type { Key } from "./i18n.ts";

export const steps: Record<OperationAction, Step[]> = {
  install: ["check", "download", "verify", "install"],
  update: ["check", "download", "verify", "install"],
  remove: ["check", "remove"],
  repair: ["check", "repair"],
};

export type ButtonId =
  | "cancel"
  | "close"
  | "recheck"
  | "continue"
  | "folder"
  | "retry"
  | "anyway"
  | "github"
  | "repair"
  | "done";
export type Button = { id: ButtonId; primary?: true };

const hard: BlockerKind[] = [
  "attestationMissing",
  "attestationInvalid",
  "catalogMismatch",
  "releaseReplaced",
];
export const isHard = (kind: BlockerKind) => hard.includes(kind);

/** The last button is the highlighted one. */
export function blockerButtons(
  kind: BlockerKind,
  gameRunning = true,
): Button[] {
  switch (kind) {
    case "gameRunning":
      return [
        { id: "cancel" },
        { id: gameRunning ? "recheck" : "continue", primary: true },
      ];
    case "foreignLoader":
      return [
        { id: "cancel" },
        { id: "folder" },
        { id: "recheck", primary: true },
      ];
    case "unknownBuild":
    case "flagged":
    case "unscanned":
      return [{ id: "anyway" }, { id: "cancel", primary: true }];
    case "offline":
    case "downloadFailed":
      return [{ id: "cancel" }, { id: "retry", primary: true }];
    case "attestationMissing":
    case "attestationInvalid":
    case "catalogMismatch":
    case "releaseReplaced":
      return [{ id: "github" }, { id: "close", primary: true }];
    case "interrupted":
      return [{ id: "close" }, { id: "repair", primary: true }];
  }
}

/** The keys of the title and text that say what stopped the operation. */
export function blockerTextKeys(b: Blocker): [Key, Key] {
  const prefix = {
    gameRunning: "bl.game",
    foreignLoader: "bl.loader",
    unknownBuild: "bl.build",
    offline: "bl.offline",
    downloadFailed: "bl.download",
    attestationMissing: "bl.attMissing",
    attestationInvalid: "bl.attInvalid",
    catalogMismatch: "bl.mismatch",
    releaseReplaced: "bl.replaced",
    flagged: "bl.vt",
    unscanned: "bl.noscan",
    interrupted: "bl.interrupted",
  } as const;
  if (b.kind === "downloadFailed" && b.missing)
    return ["bl.missing.h", "bl.missing.p"];
  // Mods may name no tested versions of the game, only its programs.
  if (b.kind === "unknownBuild" && !b.testedBuilds.length)
    return ["bl.build.h", "bl.build.untested"];
  return [`${prefix[b.kind]}.h`, `${prefix[b.kind]}.p`];
}

/** Blockers that need a ticked box before "Install anyway" works. */
export const needsConsent = (kind: BlockerKind) =>
  kind === "flagged" || kind === "unscanned";

/** Should the window keep asking the launcher what is going on? */
export const isLive = (op: Operation) =>
  op.state === "running" || op.blocker?.kind === "gameRunning";
