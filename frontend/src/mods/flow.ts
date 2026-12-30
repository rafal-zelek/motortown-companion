/** What the operation window shows: steps and, per blocker, its buttons. */
import type { BlockerKind, Operation, OperationAction, Step } from "./api.ts";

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

/** Blockers that need a ticked box before "Install anyway" works. */
export const needsConsent = (kind: BlockerKind) =>
  kind === "flagged" || kind === "unscanned";

/** Should the window keep asking the launcher what is going on? */
export const isLive = (op: Operation) =>
  op.state === "running" || op.blocker?.kind === "gameRunning";
