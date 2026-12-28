import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { listMyActivities, listUserActivities } from "../api/activities";
import { Loading, ErrorBlock } from "./Loading";
import type { ActivityEventOut } from "../types";

interface Props {
  username?: string;
  pageSize?: number;
}

function formatActivityText(event: ActivityEventOut): { text: string; href?: string } {
  const p = event.payload ?? {};
  const gymName = typeof p.gym_name === "string" ? p.gym_name : "岩馆";
  const routeTitle =
    typeof p.route_title === "string" && p.route_title.trim()
      ? p.route_title
      : "（未命名线路）";
  const gymId = typeof p.gym_id === "string" ? p.gym_id : undefined;
  const routeId = typeof p.route_id === "string" ? p.route_id : undefined;

  switch (event.kind) {
    case "gym_check_in":
      return {
        text: `在「${gymName}」打卡`,
        href: gymId ? `/gyms/${gymId}` : undefined,
      };
    case "route_completed":
      return {
        text: `完成了「${routeTitle}」`,
        href: routeId ? `/routes/${routeId}` : undefined,
      };
    case "route_tried":
      return {
        text: `尝试了「${routeTitle}」`,
        href: routeId ? `/routes/${routeId}` : undefined,
      };
    case "route_beta":
      return {
        text: `分享了 Beta：「${routeTitle}」`,
        href: routeId ? `/routes/${routeId}` : undefined,
      };
    case "gym_created":
      return {
        text: `创建了岩馆「${gymName}」`,
        href: gymId ? `/gyms/${gymId}` : undefined,
      };
    case "route_created":
      return {
        text: `上传了线路「${routeTitle}」`,
        href: routeId ? `/routes/${routeId}` : undefined,
      };
    default:
      return { text: event.kind };
  }
}

function formatWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString("zh-CN", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function UserActivityTimeline({ username, pageSize = 12 }: Props) {
  const [page, setPage] = useState(1);
  const activities = useQuery({
    queryKey: ["user-activities", username ?? "me", page],
    queryFn: () =>
      username
        ? listUserActivities(username, page, pageSize)
        : listMyActivities(page, pageSize),
  });

  const totalPages = useMemo(() => {
    if (!activities.data) return 1;
    return Math.max(1, Math.ceil(activities.data.total / activities.data.page_size));
  }, [activities.data]);

  return (
    <section className="rounded-2xl border border-ink-200 bg-white p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink-900">活动时间轴</h2>
        <span className="text-xs text-ink-500">按时间倒序</span>
      </div>
      {activities.isLoading && <Loading />}
      {activities.isError && <ErrorBlock message="加载动态失败" />}
      {activities.data && activities.data.items.length === 0 && (
        <p className="text-sm text-ink-500">暂无动态。</p>
      )}
      <ul className="space-y-3">
        {activities.data?.items.map((event) => {
          const { text, href } = formatActivityText(event);
          const inner = (
            <>
              <p className="text-sm text-ink-900">{text}</p>
              <p className="mt-0.5 text-xs text-ink-500">{formatWhen(event.occurred_at)}</p>
            </>
          );
          return (
            <li key={event.id}>
              {href ? (
                <Link
                  to={href}
                  className="block rounded-xl border border-ink-200 p-3 hover:border-ink-900"
                >
                  {inner}
                </Link>
              ) : (
                <div className="rounded-xl border border-ink-200 p-3">{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
      {activities.data && totalPages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3 text-sm">
          <button
            type="button"
            className="btn"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            上一页
          </button>
          <span className="text-ink-500">
            第 {page}/{totalPages} 页
          </span>
          <button
            type="button"
            className="btn"
            disabled={page >= totalPages}
            onClick={() => setPage(page + 1)}
          >
            下一页
          </button>
        </div>
      )}
    </section>
  );
}
