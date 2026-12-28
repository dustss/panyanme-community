import type { QueryClient } from "@tanstack/react-query";
import { getOnboardingStatus } from "../api/growth";
import type { OnboardingStatus, XpAwardOut } from "../types";
import { notifyXpAward } from "../xpFeedback";

/** 合并同一操作内的多条经验反馈（如打卡 + 新手任务领取）。 */
export function mergeXpAwards(
  ...awards: Array<XpAwardOut | null | undefined>
): XpAwardOut | null {
  const granted = awards.filter((a): a is XpAwardOut => !!a?.granted || !!a?.leveled_up);
  if (!granted.length) return null;
  const delta = granted.reduce((sum, a) => sum + (a.granted ? a.delta : 0), 0);
  const first = granted[0]!;
  const last = granted[granted.length - 1]!;
  const new_cosmetic_keys = [
    ...new Set(granted.flatMap((a) => a.new_cosmetic_keys ?? [])),
  ];
  return {
    granted: delta > 0 || granted.some((a) => a.granted),
    delta,
    total: last.total,
    old_level: first.old_level,
    new_level: last.new_level,
    leveled_up: granted.some((a) => a.leveled_up),
    new_cosmetic_keys,
  };
}

type SyncOptions = {
  /** 若调用方已有最新状态（如领取奖励接口返回），优先写入缓存 */
  status?: OnboardingStatus;
};

/**
 * 操作完成后：立即拉取/写入最新新手任务状态，合并经验反馈并刷新用户资料。
 */
export async function syncOnboardingAfterAction(
  qc: QueryClient,
  refreshMe: () => Promise<void>,
  xpAward?: XpAwardOut | null,
  options?: SyncOptions,
): Promise<OnboardingStatus | null> {
  const fetched =
    options?.status ??
    (await qc.fetchQuery({
      queryKey: ["onboarding"],
      queryFn: getOnboardingStatus,
      staleTime: 0,
    }));
  if (!fetched) return null;
  qc.setQueryData<OnboardingStatus>(["onboarding"], fetched);

  const merged = mergeXpAwards(xpAward, fetched.xp_award);
  if (merged) {
    await notifyXpAward(merged, refreshMe);
  } else if (fetched.completed) {
    await refreshMe();
  }

  return fetched;
}
