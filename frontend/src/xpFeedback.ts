import type { XpAwardOut } from "./types";
import { formatUnlockedCosmetics } from "./cosmetics";
import { emitCosmeticUnlock } from "./xpCelebration";
import { emitXpToast } from "./xpToast";

export function formatXpAwardMessage(x: XpAwardOut): string {
  const parts: string[] = [];
  if (x.granted && x.delta > 0) parts.push(`+${x.delta} 经验`);
  if (x.leveled_up) parts.push(`升级至 Lv.${x.new_level}`);
  if (x.new_cosmetic_keys?.length) {
    parts.push(`解锁：${formatUnlockedCosmetics(x.new_cosmetic_keys)}`);
  }
  return parts.join(" · ") || "已获得奖励";
}

export async function notifyXpAward(
  x: XpAwardOut | null | undefined,
  refreshMe?: () => Promise<void>
): Promise<void> {
  if (!x?.granted && !x?.leveled_up) return;
  await refreshMe?.();
  if (x.new_cosmetic_keys?.length) {
    emitCosmeticUnlock(x);
    return;
  }
  emitXpToast(formatXpAwardMessage(x));
}
