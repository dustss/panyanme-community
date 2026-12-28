import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  adminGetVisionGuardSettings,
  adminUpdateVisionGuardSettings,
} from "../api/admin";
import { describeApiFailure } from "../api/client";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { ErrorBlock, Loading } from "../components/Loading";

export function AdminVisionGuard() {
  const qc = useQueryClient();

  const settings = useQuery({
    queryKey: ["admin-vision-guard"],
    queryFn: adminGetVisionGuardSettings,
  });

  const toggle = useMutation({
    mutationFn: (enabled: boolean) => adminUpdateVisionGuardSettings(enabled),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-vision-guard"] });
      qc.invalidateQueries({ queryKey: ["public-runtime-settings"] });
    },
  });

  const data = settings.data;
  const busy = settings.isLoading || toggle.isPending;

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-ink-900">岩壁识别开关（Admin）</h1>
            <p className="mt-1 text-xs text-ink-500">
              仅控制「是否岩壁」的 CLIP 判别。关闭后跳过岩壁识别以加快上传；
              <strong className="font-medium text-ink-700">岩点分割（SAM）照常可用</strong>，不受影响。
            </p>
          </div>
          <Link to="/" className="btn text-xs">
            返回浏览
          </Link>
        </div>

        {settings.isError && (
          <ErrorBlock
            message={describeApiFailure(settings.error, "加载视觉判别设置失败")}
          />
        )}

        {settings.isLoading && (
          <div className="mt-8">
            <Loading />
          </div>
        )}

        {data && (
          <section className="mt-4 space-y-4 rounded-2xl border border-ink-200 bg-white p-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-sm font-medium text-ink-900">岩壁 CLIP 识别</h2>
                <p className="mt-1 text-xs text-ink-500">
                  当前状态：
                  <span
                    className={
                      data.enabled
                        ? "ml-1 font-medium text-emerald-700"
                        : "ml-1 font-medium text-amber-700"
                    }
                  >
                    {data.enabled ? "已启用" : "已关闭（跳过判别）"}
                  </span>
                </p>
              </div>
              <button
                type="button"
                className={`btn shrink-0 text-xs ${data.admin_enabled ? "btn-primary" : ""}`}
                disabled={busy || !data.env_capable}
                onClick={() => {
                  const next = !data.admin_enabled;
                  const label = next ? "启用" : "关闭";
                  if (
                    !window.confirm(
                      next
                        ? "确定启用岩壁判别？上传非岩壁图将被拒绝。"
                        : "确定关闭岩壁判别？上传将跳过 CLIP 校验并更快完成。"
                    )
                  ) {
                    return;
                  }
                  toggle.mutate(next);
                }}
              >
                {data.admin_enabled ? "关闭判别" : "启用判别"}
              </button>
            </div>

            {!data.env_capable && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                环境变量 <code className="text-[11px]">IMAGE_GUARD_MODE={data.env_mode}</code>
                ，本机未部署或未开启视觉服务，网页开关不可用。需在运维配置中设为{" "}
                <code className="text-[11px]">on</code> 并确保 vision 容器运行后再切换。
              </p>
            )}

            {toggle.isError && (
              <p className="text-xs text-red-600">
                {describeApiFailure(toggle.error, "切换失败")}
              </p>
            )}

            <ul className="list-disc space-y-1 pl-4 text-xs text-ink-500">
              <li>
                <strong className="font-medium text-ink-700">启用</strong>
                ：图片上传后、主图生成前做岩壁 CLIP 评分，非岩壁图将被拒绝。
              </li>
              <li>
                <strong className="font-medium text-ink-700">关闭</strong>
                ：仅跳过岩壁 CLIP 识别；SAM 岩点分割、高亮合成与上传落盘流程不变。
              </li>
              <li>切换立即生效；进行中的会话仍按创建时的设置处理。</li>
            </ul>
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}
