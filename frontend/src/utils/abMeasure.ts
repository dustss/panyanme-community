/**
 * 轻量埋点：对比题库 vs 线路库回访。
 * 登录用户写入活动流（kind 为字符串）；匿名仅记 localStorage 便于本机验收。
 */
import { api } from "../api/client";

const KEY = "ic.ab.visits.v1";

type Bucket = "brain" | "browse";

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function readLocal(): Record<string, Partial<Record<Bucket, number>>> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}") as Record<
      string,
      Partial<Record<Bucket, number>>
    >;
  } catch {
    return {};
  }
}

export function trackSurfaceVisit(bucket: Bucket): void {
  const day = todayKey();
  const all = readLocal();
  const row = { ...(all[day] || {}) };
  row[bucket] = (row[bucket] || 0) + 1;
  all[day] = row;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* quota */
  }
  // 尽力上报；失败静默（不挡页面）
  void api
    .post("/analytics/events", {
      kind: bucket === "brain" ? "brain_page_view" : "browse_page_view",
      path: bucket === "brain" ? "/brain" : "/",
      day,
    })
    .catch(() => undefined);
}

/** 最近 7 天本地计数，便于人工看 AB */
export function recentVisitSummary(): { brain: number; browse: number; days: number } {
  const all = readLocal();
  const days = Object.keys(all)
    .sort()
    .slice(-7);
  let brain = 0;
  let browse = 0;
  for (const d of days) {
    brain += all[d]?.brain || 0;
    browse += all[d]?.browse || 0;
  }
  return { brain, browse, days: days.length };
}
