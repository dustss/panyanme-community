import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { listMyInteractions } from "../api/interactions";
import { listUserInteractions } from "../api/users";
import { UserFeedList } from "./UserFeedList";
import { Loading, ErrorBlock } from "./Loading";

interface Props {
  username?: string;
  pageSize?: number;
}

export function MyActivityFeed({ username, pageSize = 15 }: Props) {
  const [page, setPage] = useState(1);
  const feed = useQuery({
    queryKey: ["my-activity-feed", username ?? "me", page],
    queryFn: () =>
      username
        ? listUserInteractions(username, page, pageSize)
        : listMyInteractions(page, pageSize),
  });

  const totalPages = useMemo(() => {
    if (!feed.data) return 1;
    return Math.max(1, Math.ceil(feed.data.total / feed.data.page_size));
  }, [feed.data]);

  return (
    <section className="rounded-2xl border border-ink-200 bg-white p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink-900">
          {username ? "Ta 的动态" : "我的动态"}
        </h2>
        <span className="text-xs text-ink-500">按时间倒序</span>
      </div>
      {feed.isLoading && <Loading />}
      {feed.isError && <ErrorBlock message="加载动态失败" />}
      {feed.data && feed.data.items.length === 0 && (
        <p className="text-sm text-ink-500">
          暂无动态。上传线路、完攀打卡、分享 Beta 或岩馆打卡后会出现在这里。
        </p>
      )}
      {feed.data && feed.data.items.length > 0 && (
        <UserFeedList items={feed.data.items} preferThumb />
      )}
      {feed.data && totalPages > 1 && (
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
