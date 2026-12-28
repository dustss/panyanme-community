import type { XpAwardOut } from "./types";

export const COSMETIC_UNLOCK_EVENT = "indoorclimbing:cosmetic-unlock";

export function emitCosmeticUnlock(award: XpAwardOut): void {
  window.dispatchEvent(
    new CustomEvent(COSMETIC_UNLOCK_EVENT, { detail: { award } }),
  );
}

export function pickNewFrameKey(keys: string[]): string | null {
  return keys.find((k) => k.startsWith("frame_")) ?? null;
}

export function pickNewPrefixKey(keys: string[]): string | null {
  return keys.find((k) => k.startsWith("prefix_")) ?? null;
}
