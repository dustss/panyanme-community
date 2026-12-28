/** Marker block written into Beta comment after a 4-minute route challenge. */

export const CHALLENGE_DURATION_MS = 4 * 60 * 1000;

export type ChallengeEndReason = "timeout" | "top" | "exit";

export interface ChallengeSessionSummary {
  startedAt: Date;
  tryCount: number;
  topped: boolean;
  endReason: ChallengeEndReason;
}

const CHALLENGE_BLOCK_RE = /【4分钟挑战】[\s\S]*?(?=\n【|$)/;

export function formatChallengeBetaSummary(session: ChallengeSessionSummary): string {
  const time = session.startedAt.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  return [
    "【4分钟挑战】",
    `初次挑战时间：${time}`,
    `4分钟内尝试：${session.tryCount} 次`,
    `结果：${session.topped ? "已完成线路（Top）" : "未完成"}`,
  ].join("\n");
}

/** Replace an existing challenge block, or append one after other Beta text. */
export function mergeChallengeBetaComment(
  existing: string | null | undefined,
  summary: string,
): string {
  const base = (existing || "").trim();
  if (!base) return summary;
  if (CHALLENGE_BLOCK_RE.test(base)) {
    return base.replace(CHALLENGE_BLOCK_RE, summary).trim();
  }
  return `${base}\n\n${summary}`;
}

/** Skip auto-Beta when the user opens then immediately exits with no action. */
export function shouldPublishChallengeBeta(session: ChallengeSessionSummary): boolean {
  if (session.topped || session.tryCount > 0) return true;
  return session.endReason === "timeout";
}

export function formatChallengeClock(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}
