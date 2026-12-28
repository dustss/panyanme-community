import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { adminClearComment, adminListComments } from "../api/interactions";
import { ErrorBlock, Loading } from "../components/Loading";
import { ColorBadge } from "../components/ColorBadge";

export function AdminComments() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);

  const comments = useQuery({
    queryKey: ["admin-comments", keyword, page],
    queryFn: () => adminListComments(keyword, page, 20),
  });
  const clear = useMutation({
    mutationFn: (p: { routeId: string; userId: string }) =>
      adminClearComment(p.routeId, p.userId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-comments"] });
    },
  });

  const totalPages = useMemo(() => {
    if (!comments.data) return 1;
    return Math.max(1, Math.ceil(comments.data.total / comments.data.page_size));
  }, [comments.data]);

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 md:py-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Beta / 评论治理（Admin）</h1>
            <p className="mt-1 text-xs text-ink-500">全站最新 Beta 与评论，支持搜索和一键清空内容。</p>
          </div>
          <Link to="/" className="btn text-xs">
            返回浏览
          </Link>
        </div>

        <form
          className="mt-4 rounded-2xl border border-ink-200 bg-white p-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setKeyword(q.trim());
          }}
        >
          <input
            className="input"
            placeholder="搜索：Beta 内容 / 用户名 / 线路名 / 岩馆名"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button className="btn btn-primary" type="submit">
            搜索
          </button>
        </form>

        <section className="mt-4">
          {comments.isLoading && <Loading />}
          {comments.isError && <ErrorBlock message="加载 Beta 治理列表失败" />}
          {comments.data && comments.data.items.length === 0 && (
            <div className="rounded-2xl border border-dashed border-ink-300 bg-white py-12 text-center text-sm text-ink-500">
              没有匹配内容。
            </div>
          )}
          <div className="space-y-3">
            {comments.data?.items.map((row) => (
              <div key={`${row.route.id}-${row.user.id}-${row.updated_at}`} className="rounded-xl border border-ink-200 bg-white p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link to={`/routes/${row.route.id}`} className="truncate text-sm font-semibold hover:underline">
                      {row.route.title || "（未命名线路）"}
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-500">
                      <span>{row.route.gym.name} · {row.route.gym.city}</span>
                      <span>{row.route.difficulty}</span>
                      {row.route.holds_color && <ColorBadge color={row.route.holds_color} />}
                    </div>
                  </div>
                  <button
                    className="btn btn-danger text-xs shrink-0"
                    onClick={() => {
                      if (
                        window.confirm(
                          `确定清空 @${row.user.username} 在该线路下的 Beta / 评论？`
                        )
                      ) {
                        clear.mutate({ routeId: row.route.id, userId: row.user.id });
                      }
                    }}
                  >
                    清空内容
                  </button>
                </div>
                <div className="mt-2 text-xs text-ink-500">
                  @{row.user.username} · {row.user.nickname} ·{" "}
                  {new Date(row.updated_at).toLocaleString("zh-CN")}
                </div>
                <div className="mt-2">
                  <span className="rounded-full bg-ink-100 px-2 py-0.5 text-xs text-ink-600">
                    {row.completed ? "已完成后分享" : "未标记完成"}
                  </span>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm text-ink-800">{row.comment}</p>
              </div>
            ))}
          </div>
        </section>

        {comments.data && totalPages > 1 && (
          <div className="mt-5 flex items-center justify-center gap-3 text-sm">
            <button className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              上一页
            </button>
            <span className="text-ink-500">
              第 {page}/{totalPages} 页
            </span>
            <button
              className="btn"
              disabled={page >= totalPages}
              onClick={() => setPage(page + 1)}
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
