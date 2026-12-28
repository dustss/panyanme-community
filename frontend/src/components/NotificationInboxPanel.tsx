import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Loading, ErrorBlock } from "./Loading";
import {
  listNotifications,
  markAllNotificationsRead,
  patchNotificationRead,
  type NotificationItem,
  type NotificationKind,
} from "../api/notifications";
import { describeApiFailure } from "../api/client";
import { useViewportLayout } from "../hooks/useViewportLayout";
import { siteUpdatesFeedPath } from "../utils/siteUpdatesFeedPath";

const KIND_LABEL: Partial<Record<NotificationKind, string>> = {
  gym_admin_promoted: "馆务",
  route_tried: "尝试",
  route_new_beta: "Beta",
  gym_new_route: "新线",
  site_update: "更新",
  challenge_progress: "挑战",
  challenge_completed: "挑战",
  follow_activity: "动态",
  new_follower: "关注",
  achievement_earned: "成就",
};

function kindLabel(kind: NotificationKind): string {
  return KIND_LABEL[kind] ?? "通知";
}

function routeHref(n: NotificationItem): string | null {
  const id = n.payload?.route_id;
  return id ? `/routes/${encodeURIComponent(id)}` : null;
}

function gymHref(n: NotificationItem): string | null {
  const id = n.payload?.gym_id;
  return id ? `/gyms/${encodeURIComponent(id)}` : null;
}

function updateHref(n: NotificationItem, layout: ReturnType<typeof useViewportLayout>): string | null {
  const id = n.payload?.announcement_id;
  return id ? siteUpdatesFeedPath(layout, String(id)) : null;
}

export function NotificationInboxPanel() {
  const layout = useViewportLayout();
  const updatesFeedPath = siteUpdatesFeedPath(layout);
  const qc = useQueryClient();
  const [page, setPage] = useState(1);

  const inbox = useQuery({
    queryKey: ["notifications", page],
    queryFn: () => listNotifications(page, 20),
  });

  const markRead = useMutation({
    mutationFn: ({ id, read }: { id: string; read: boolean }) =>
      patchNotificationRead(id, read),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notifications"] });
      qc.invalidateQueries({ queryKey: ["notifications-unread"] });
    },
  });

  const markAll = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notifications"] });
      qc.invalidateQueries({ queryKey: ["notifications-unread"] });
    },
  });

  return (
    <section className="space-y-3">
      <p className="text-xs text-ink-500">
        馆务、线路与关注相关提醒。站点更新历史请在
        <Link to={updatesFeedPath} className="mx-1 underline text-ink-800">
          动态 · 站点更新
        </Link>
        查看；类型开关请在
        <Link to="/my/settings#notifications" className="mx-1 underline text-ink-800">
          账号设置
        </Link>
        中管理。
      </p>
      {inbox.isLoading && <Loading />}
      {inbox.isError && (
        <ErrorBlock message={describeApiFailure(inbox.error, "加载通知失败")} />
      )}
      {inbox.data && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn text-xs"
              disabled={markAll.isPending || inbox.data.unread_count === 0}
              onClick={() => markAll.mutate()}
            >
              全部标为已读
            </button>
            <span className="text-xs text-ink-500">
              共 {inbox.data.total} 条
              {inbox.data.unread_count > 0 ? ` · ${inbox.data.unread_count} 条未读` : ""}
            </span>
          </div>
          {inbox.data.items.length === 0 ? (
            <p className="rounded-xl border border-dashed border-ink-200 bg-white py-10 text-center text-sm text-ink-500">
              暂无通知
            </p>
          ) : (
            <ul className="space-y-2">
              {inbox.data.items.map((n) => (
                <li
                  key={n.id}
                  className={clsx(
                    "rounded-xl border bg-white p-3 text-sm shadow-sm",
                    n.read_at ? "border-ink-100" : "border-amber-200/80",
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-ink-100 px-1.5 py-0.5 text-[10px] font-medium text-ink-600">
                          {kindLabel(n.kind)}
                        </span>
                        <span className="font-medium text-ink-900">{n.title}</span>
                      </div>
                      {n.body && <p className="mt-1 text-ink-700">{n.body}</p>}
                      <div className="mt-2 flex flex-wrap gap-2 text-xs">
                        {updateHref(n, layout) && (
                          <Link to={updateHref(n, layout)!} className="text-sky-700 underline">
                            查看更新详情
                          </Link>
                        )}
                        {routeHref(n) && (
                          <Link to={routeHref(n)!} className="text-sky-700 underline">
                            查看线路
                          </Link>
                        )}
                        {gymHref(n) && (
                          <Link to={gymHref(n)!} className="text-sky-700 underline">
                            查看岩馆
                          </Link>
                        )}
                      </div>
                      <p className="mt-2 text-[11px] text-ink-400">
                        {new Date(n.created_at).toLocaleString("zh-CN")}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      {!n.read_at ? (
                        <button
                          type="button"
                          className="btn text-xs"
                          disabled={markRead.isPending}
                          onClick={() => markRead.mutate({ id: n.id, read: true })}
                        >
                          标为已读
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn text-xs text-ink-500"
                          disabled={markRead.isPending}
                          onClick={() => markRead.mutate({ id: n.id, read: false })}
                        >
                          标为未读
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {inbox.data.total > inbox.data.page_size && (
            <div className="flex justify-center gap-2 pt-2">
              <button
                type="button"
                className="btn text-xs"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                上一页
              </button>
              <button
                type="button"
                className="btn text-xs"
                disabled={page * inbox.data.page_size >= inbox.data.total}
                onClick={() => setPage((p) => p + 1)}
              >
                下一页
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
