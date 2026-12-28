import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { useViewportLayout } from "../hooks/useViewportLayout";
import { ChangePasswordPanel } from "../components/ChangePasswordPanel";
import { NotificationPreferencesPanel } from "../components/NotificationPreferencesPanel";
import { FeedbackPanel } from "../components/FeedbackPanel";
import { deleteMyAccount } from "../api/auth";
import { useAuth } from "../auth/AuthContext";

export function MySettings() {
  const layout = useViewportLayout();
  const { user, logout, refreshMe } = useAuth();
  const navigate = useNavigate();
  const [logoutPending, setLogoutPending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const hash = window.location.hash;
    if (hash === "#notifications" || hash === "#feedback") {
      const id = hash.slice(1);
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, []);

  const resetConfirm = () => {
    setConfirmOpen(false);
    setPassword("");
    setError(null);
  };

  const submitDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError("请输入当前密码以确认注销");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await deleteMyAccount(password);
      await logout();
      navigate("/", { replace: true });
    } catch (err: unknown) {
      const detail =
        err && typeof err === "object" && "detail" in err
          ? String((err as { detail: unknown }).detail)
          : "注销失败，请稍后重试";
      setError(detail);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    setLogoutPending(true);
    try {
      await logout();
      navigate("/", { replace: true });
    } finally {
      setLogoutPending(false);
    }
  };

  const main = (
      <main className="mx-auto w-full max-w-3xl flex-1 space-y-4 px-4 py-4 md:space-y-5 md:py-6">
        <div className="flex items-center gap-3">
          <Link to="/my" className="text-xs text-ink-500 hover:text-ink-900">
            ← 返回我的
          </Link>
        </div>

        <h1 className="text-lg font-semibold text-ink-900">账号设置</h1>

        {user && (
          <>
            <section className="rounded-2xl border border-ink-200 bg-white p-4 sm:p-5">
              <h2 className="text-sm font-semibold text-ink-900">账号信息</h2>
              <dl className="mt-3 space-y-2 text-sm">
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-ink-500">登录名</dt>
                  <dd className="font-mono text-ink-900">@{user.username}</dd>
                </div>
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-ink-500">昵称</dt>
                  <dd className="text-ink-900">{user.nickname}</dd>
                </div>
              </dl>
              <p className="mt-4 text-xs text-ink-500">
                修改昵称、头像请回到
                <Link to="/my" className="mx-1 underline text-ink-800">
                  我的页面
                </Link>
                操作。
              </p>
              <button
                type="button"
                className="btn mt-4 w-full text-xs text-red-700 sm:w-auto"
                disabled={logoutPending}
                onClick={() => void handleLogout()}
              >
                {logoutPending ? "退出中…" : "退出登录"}
              </button>
            </section>

            <section
              id="notifications"
              className="rounded-2xl border border-ink-200 bg-white p-4 sm:p-5 scroll-mt-4"
            >
              <h2 className="text-sm font-semibold text-ink-900">通知管理</h2>
              <p className="mt-1 text-xs text-ink-500">
                按类型开关站内通知；收件箱请在
                <Link to="/feed?view=inbox" className="mx-1 underline text-ink-800">
                  动态
                </Link>
                Tab 的「收件箱」查看。
              </p>
              <div className="mt-4 rounded-xl border border-ink-100 bg-ink-50/50 p-4">
                <NotificationPreferencesPanel />
              </div>
            </section>

            <section
              id="feedback"
              className="rounded-2xl border border-ink-200 bg-white p-4 sm:p-5 scroll-mt-4"
            >
              <h2 className="text-sm font-semibold text-ink-900">问题反馈</h2>
              <p className="mt-1 text-xs text-ink-500">
                遇到 Bug、功能建议或对线路 / 岩馆数据有疑问，可在此提交；我们会结合你的账号信息必要时联系你。
              </p>
              <div className="mt-4 rounded-xl border border-ink-100 bg-ink-50/50 p-4">
                <FeedbackPanel />
              </div>
            </section>

            <section className="rounded-2xl border border-ink-200 bg-white p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-ink-900">
                  {(user.has_password ?? true) ? "更改密码" : "新增密码"}
                </h2>
                <span className="text-[11px] text-ink-500">至少 8 位，含字母与数字</span>
              </div>
              <ChangePasswordPanel
                hasPassword={user.has_password ?? true}
                username={user.username}
                onPasswordSet={() => void refreshMe()}
              />
            </section>

            <section className="rounded-2xl border border-red-200 bg-white p-4 sm:p-5">
              <h2 className="text-sm font-semibold text-red-800">注销账号</h2>
              <p className="mt-2 text-sm leading-relaxed text-ink-700">
                注销后你的账号将被永久删除，互动记录、打卡、关注关系等个人数据会一并清除，且无法恢复。
              </p>
              {user.role === "admin" ? (
                <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                  管理员账号不可自助注销，请联系站点维护者处理。
                </p>
              ) : !(user.has_password ?? true) ? (
                <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                  你尚未设置密码。请先在上方「新增密码」中设置密码，再执行注销。
                </p>
              ) : (
                <>
                  <p className="mt-2 text-xs text-ink-500">
                    若你名下仍有创建的岩馆或线路，需先转交或删除后再注销。
                  </p>
                  {!confirmOpen ? (
                    <button
                      type="button"
                      className="btn btn-danger mt-4 text-xs"
                      onClick={() => setConfirmOpen(true)}
                    >
                      注销账号
                    </button>
                  ) : (
                    <form onSubmit={submitDelete} className="mt-4 space-y-3">
                      <p className="text-xs font-medium text-red-800">
                        此操作不可撤销。请输入当前密码确认注销 @{user.username}。
                      </p>
                      <div>
                        <label className="label text-xs">当前密码</label>
                        <input
                          type="password"
                          className="input text-sm"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          autoComplete="current-password"
                          required
                        />
                      </div>
                      {error && (
                        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                          {error}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="btn text-xs"
                          onClick={resetConfirm}
                          disabled={submitting}
                        >
                          取消
                        </button>
                        <button
                          type="submit"
                          className="btn btn-danger text-xs"
                          disabled={submitting}
                        >
                          {submitting ? "注销中…" : "确认永久注销"}
                        </button>
                      </div>
                    </form>
                  )}
                </>
              )}
            </section>
          </>
        )}
      </main>
  );

  if (layout === "mobile") {
    return <div className="flex min-h-full flex-col bg-ink-50">{main}</div>;
  }

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      {main}
      <Footer />
    </div>
  );
}
