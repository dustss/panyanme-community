import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { listSiteUpdates } from "../api/siteUpdates";
import { describeApiFailure } from "../api/client";
import { ErrorBlock, Loading } from "./Loading";

const PAGE_SIZE = 10;

/** 动态页「站点更新」专版：直接读公开 changelog，不写入/复制收件箱通知。 */
export function SiteUpdatesFeedPanel() {
  const { hash } = useLocation();
  const [page, setPage] = useState(1);

  const updates = useQuery({
    queryKey: ["site-updates", page, PAGE_SIZE],
    queryFn: () => listSiteUpdates(page, PAGE_SIZE),
    staleTime: 60_000,
  });

  const totalPages = updates.data
    ? Math.max(1, Math.ceil(updates.data.total / updates.data.page_size))
    : 1;

  useEffect(() => {
    const id = hash.replace(/^#/, "");
    if (!id || !updates.data) return;
    const timer = window.setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 100);
    return () => window.clearTimeout(timer);
  }, [hash, updates.data]);

  return (
    <section className="space-y-3">
      <div className="rounded-2xl border border-ink-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-ink-900">站点更新</h2>
        <p className="mt-1 text-xs leading-relaxed text-ink-500">
          功能上线与体验改进记录；与收件箱推送分开存放，历史更新在此统一浏览。
        </p>
      </div>

      {updates.isLoading && <Loading />}
      {updates.isError && (
        <ErrorBlock message={describeApiFailure(updates.error, "加载更新记录失败")} />
      )}

      {updates.data && (
        <>
          {updates.data.items.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-ink-200 bg-white py-10 text-center text-sm text-ink-500">
              暂无更新记录
            </p>
          ) : (
            <ul className="space-y-3">
              {updates.data.items.map((item) => (
                <li key={item.id}>
                  <article
                    id={item.id}
                    className="scroll-mt-24 rounded-2xl border border-ink-200 bg-white p-4"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-ink-900">{item.title}</h3>
                      {item.version_label && (
                        <span className="rounded bg-ink-100 px-2 py-0.5 text-[10px] font-medium text-ink-600">
                          {item.version_label}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-ink-400">
                      {new Date(item.published_at).toLocaleString("zh-CN")}
                      {item.published_by_username ? ` · @${item.published_by_username}` : ""}
                    </p>
                    <div className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-ink-700">
                      {item.body}
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          )}

          {updates.data.total > PAGE_SIZE && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                className="btn text-xs"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                上一页
              </button>
              <span className="text-xs text-ink-500">
                第 {page}/{totalPages} 页 · 共 {updates.data.total} 条
              </span>
              <button
                type="button"
                className="btn text-xs"
                disabled={page >= totalPages}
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
