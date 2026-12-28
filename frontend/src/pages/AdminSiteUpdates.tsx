import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { ErrorBlock, Loading } from "../components/Loading";
import { adminListSiteUpdates, adminPublishSiteUpdate } from "../api/siteUpdates";
import { describeApiFailure } from "../api/client";
import { useViewportLayout } from "../hooks/useViewportLayout";
import { siteUpdatesFeedPath } from "../utils/siteUpdatesFeedPath";

export function AdminSiteUpdates() {
  const layout = useViewportLayout();
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [versionLabel, setVersionLabel] = useState("");
  const [page, setPage] = useState(1);
  const [lastResult, setLastResult] = useState<string | null>(null);

  const history = useQuery({
    queryKey: ["admin-site-updates", page],
    queryFn: () => adminListSiteUpdates(page, 10),
  });

  const publish = useMutation({
    mutationFn: () =>
      adminPublishSiteUpdate({
        title: title.trim(),
        body: body.trim(),
        version_label: versionLabel.trim() || undefined,
      }),
    onSuccess: (data) => {
      setLastResult(`已推送给 ${data.recipient_count} 位用户`);
      setTitle("");
      setBody("");
      setVersionLabel("");
      qc.invalidateQueries({ queryKey: ["admin-site-updates"] });
      qc.invalidateQueries({ queryKey: ["site-updates"] });
    },
  });

  const submit = () => {
    if (!title.trim() || !body.trim()) {
      window.alert("请填写标题与更新说明");
      return;
    }
    if (
      !window.confirm(
        "将向所有开启「站点更新」通知的用户推送站内消息，确定发布吗？"
      )
    ) {
      return;
    }
    publish.mutate();
  };

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-ink-900">发布站点更新（Admin）</h1>
            <p className="mt-1 text-xs text-ink-500">
              创建更新公告并全员推送站内通知；用户可在{" "}
              <Link to={siteUpdatesFeedPath(layout)} className="underline">
                动态 · 站点更新
              </Link>{" "}
              查看完整记录。
            </p>
          </div>
          <Link to="/" className="btn text-xs">
            返回浏览
          </Link>
        </div>

        <section className="mt-4 space-y-3 rounded-2xl border border-ink-200 bg-white p-4">
          <label className="block text-sm">
            <span className="font-medium text-ink-900">标题</span>
            <input
              className="input mt-1 w-full"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：Beta 支持上传短视频"
              maxLength={200}
            />
          </label>
          <label className="block text-sm">
            <span className="font-medium text-ink-900">版本标签（可选）</span>
            <input
              className="input mt-1 w-full"
              value={versionLabel}
              onChange={(e) => setVersionLabel(e.target.value)}
              placeholder="git 短 SHA 或日期，如 9032cab"
              maxLength={64}
            />
          </label>
          <label className="block text-sm">
            <span className="font-medium text-ink-900">更新说明</span>
            <textarea
              className="input mt-1 w-full resize-y font-mono text-xs"
              rows={8}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={"- 新增 …\n- 修复 …\n- 优化 …"}
              maxLength={8000}
            />
          </label>
          {publish.isError && (
            <ErrorBlock
              message={describeApiFailure(publish.error, "发布失败")}
            />
          )}
          {lastResult && (
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              {lastResult}
            </p>
          )}
          <button
            type="button"
            className="btn btn-primary text-sm"
            disabled={publish.isPending}
            onClick={submit}
          >
            {publish.isPending ? "发布中…" : "发布并全员推送"}
          </button>
        </section>

        <section className="mt-8">
          <h2 className="text-sm font-semibold text-ink-900">历史发布</h2>
          {history.isLoading && <Loading />}
          {history.isError && (
            <ErrorBlock message={describeApiFailure(history.error, "加载历史失败")} />
          )}
          {history.data && (
            <ul className="mt-3 space-y-2">
              {history.data.items.map((item) => (
                <li
                  key={item.id}
                  className="rounded-xl border border-ink-200 bg-white p-3 text-sm"
                >
                  <div className="font-medium text-ink-900">{item.title}</div>
                  <div className="mt-1 text-[11px] text-ink-500">
                    {new Date(item.published_at).toLocaleString("zh-CN")}
                    {item.version_label ? ` · ${item.version_label}` : ""}
                    {` · 推送 ${item.recipient_count} 人`}
                  </div>
                  <Link
                    to={siteUpdatesFeedPath(layout, item.id)}
                    className="mt-2 inline-block text-xs text-sky-700 underline"
                  >
                    查看详情
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {history.data && history.data.total > history.data.page_size && (
            <div className="mt-3 flex justify-center gap-2">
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
                disabled={page * history.data.page_size >= history.data.total}
                onClick={() => setPage((p) => p + 1)}
              >
                下一页
              </button>
            </div>
          )}
        </section>
      </main>
      <Footer />
    </div>
  );
}
