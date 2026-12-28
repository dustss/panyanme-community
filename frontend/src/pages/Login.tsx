import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { LegalAgreementCheckbox } from "../components/LegalAgreementCheckbox";
import { useAuth } from "../auth/AuthContext";
import { useViewportLayout } from "../hooks/useViewportLayout";
import { isWechatMiniProgram, requestMiniProgramLogin } from "../utils/wechatEnv";

function safeInternalRedirect(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/";
  return value;
}

export function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const layout = useViewportLayout();
  const loc = useLocation();
  const [searchParams] = useSearchParams();
  const inMiniProgram = isWechatMiniProgram();
  const stateFrom =
    typeof (loc.state as { from?: unknown } | null)?.from === "string"
      ? ((loc.state as { from: string }).from)
      : null;
  const from = safeInternalRedirect(searchParams.get("redirect") || stateFrom);

  useEffect(() => {
    if (layout !== "mobile") return;
    const qs = new URLSearchParams({ auth: "1" });
    if (from !== "/") qs.set("redirect", from);
    nav(`/my?${qs.toString()}`, { replace: true });
  }, [from, layout, nav]);

  useEffect(() => {
    if (inMiniProgram) {
      requestMiniProgramLogin({ auto: true });
    }
  }, [inMiniProgram]);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agreedToTerms) {
      setError("请先阅读并同意《隐私政策》和《用户协议》");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await login(username.trim(), password);
      nav(from, { replace: true });
    } catch (e: any) {
      setError(e?.detail || "登录失败");
    } finally {
      setLoading(false);
    }
  };

  if (layout === "mobile") {
    return null;
  }

  if (inMiniProgram) {
    return (
      <div className="mx-auto flex min-h-[100dvh] w-full max-w-lg flex-col items-center justify-center bg-ink-50 px-4 py-16">
        <p className="rounded-2xl border border-ink-200 bg-white p-4 text-center text-xs text-ink-500">
          正在打开微信登录…
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-md flex-1 px-4 pt-8 pb-16">
        <div className="rounded-2xl border border-ink-200 bg-white p-6 shadow-sm">
          <h1 className="text-xl font-semibold">登录</h1>
          <p className="mt-1 text-xs text-ink-500">
            没有账号？
            <Link
              to={from !== "/" ? `/signup?redirect=${encodeURIComponent(from)}` : "/signup"}
              className="ml-1 text-ink-900 underline"
            >
              立即注册
            </Link>
          </p>

          <form onSubmit={submit} className="mt-5 space-y-4">
            <div>
              <label className="label">用户名</label>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="input"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
              />
            </div>
            <div>
              <label className="label">密码</label>
              <input
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input"
                type="password"
                autoComplete="current-password"
                required
              />
            </div>
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                {error}
              </div>
            )}
            <LegalAgreementCheckbox
              id="login-agreement"
              checked={agreedToTerms}
              onChange={setAgreedToTerms}
            />
            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary w-full"
            >
              {loading ? "登录中…" : "登录"}
            </button>
          </form>
        </div>
      </main>
      <Footer />
    </div>
  );
}
