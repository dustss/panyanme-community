import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { adminListFeedback, adminUpdateFeedbackStatus, type AdminFeedbackItem } from "../api/admin";
import { ErrorBlock, Loading } from "../components/Loading";

type Tab = "all" | "open" | "resolved";

export function AdminFeedback() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("open");
  const [page, setPage] = useState(1);

  const list = useQuery({
    queryKey: ["admin-feedback", tab, page],
    queryFn: () =>
      adminListFeedback(tab === "all" ? undefined : tab, page, 20),
  });

  const patch = useMutation({
    mutationFn: (p: { id: string; status: "open" | "resolved" }) =>
      adminUpdateFeedbackStatus(p.id, p.status),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-feedback"] });
    },
  });

  const totalPages = useMemo(() => {
    if (!list.data) return 1;
    return Math.max(1, Math.ceil(list.data.total / list.data.page_size));
  }, [list.data]);

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 md:py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">用户反馈（Admin）</h1>
            <p className="mt-1 text-xs text-ink-500">查看站内提交的问题与建议，处理后可标记为已解决。</p>
          </div>
          <Link to="/" className="btn text-xs">
            返回浏览
          </Link>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {(["open", "all", "resolved"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setTab(t);
                setPage(1);
              }}
              className={`chip text-xs ${tab === t ? "chip-active" : ""}`}
            >
              {t === "open" ? "待处理" : t === "resolved" ? "已解决" : "全部"}
            </button>
          ))}
        </div>

        <section className="mt-4 space-y-3">
          {list.isLoading && <Loading />}
          {list.isError && <ErrorBlock message="加载反馈列表失败" />}
          {list.data && list.data.items.length === 0 && (
            <div className="rounded-2xl border border-dashed border-ink-300 bg-white py-12 text-center text-sm text-ink-500">
              暂无记录。
            </div>
          )}
          {list.data?.items.map((row: AdminFeedbackItem) => (
            <div key={row.id} className="rounded-xl border border-ink-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-ink-900">{row.subject}</div>
                  <div className="mt-1 text-[11px] text-ink-500">
                    {row.created_by.nickname}（@{row.created_by.username}）
                    {" · "}
                    {new Date(row.created_at).toLocaleString()}
                    {row.category ? ` · ${row.category}` : ""}
                    {" · "}
                    <span className={row.status === "open" ? "text-amber-700" : "text-emerald-700"}>
                      {row.status === "open" ? "待处理" : "已解决"}
                    </span>
                  </div>
                </div>
                <div className="flex shrink-0 gap-1">
                  {row.status === "open" ? (
                    <button
                      type="button"
                      disabled={patch.isPending}
                      onClick={() => patch.mutate({ id: row.id, status: "resolved" })}
                      className="btn btn-primary text-xs"
                    >
                      标为已解决
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={patch.isPending}
                      onClick={() => patch.mutate({ id: row.id, status: "open" })}
                      className="btn text-xs"
                    >
                      重新打开
                    </button>
                  )}
                </div>
              </div>
              <pre className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-ink-50 p-3 font-sans text-xs text-ink-800">
                {row.body}
              </pre>
            </div>
          ))}
        </section>

        {list.data && totalPages > 1 && (
          <div className="mt-6 flex justify-center gap-2">
            <button
              type="button"
              className="btn text-xs"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              上一页
            </button>
            <span className="grid place-items-center px-2 text-xs text-ink-500">
              {page} / {totalPages}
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
      </main>
      <Footer />
    </div>
  );
}
