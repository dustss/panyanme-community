import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { detectWechatMiniProgram, isWechatMiniProgram, requestMiniProgramLogin } from "../utils/wechatEnv";
import { userNeedsMpProfile } from "../utils/userProfile";

function isExchangeTokenError(message: string): boolean {
  return /凭证|过期|exchange/i.test(message);
}

function safeInternalRedirect(value: string | null | undefined, fallback: string): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return fallback;
  return value;
}

function appendProfileHint(path: string): string {
  if (!path.includes("?")) return `${path}?mp_profile=1`;
  if (path.includes("mp_profile=")) return path;
  return `${path}&mp_profile=1`;
}

export function MpBootstrap() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { bootstrapFromMpExchange, markAuthReady } = useAuth();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function run() {
      const exchange = searchParams.get("exchange")?.trim();
      if (!exchange) {
        markAuthReady();
        if (!cancelled) setError("缺少登录凭证，请重新打开小程序");
        return;
      }

      try {
        const loggedInUser = await bootstrapFromMpExchange(exchange);
        if (cancelled) return;
        const isMp = await detectWechatMiniProgram();
        const fallback = isMp ? "/gyms?view=map" : "/";
        let next = safeInternalRedirect(searchParams.get("next"), fallback);
        if (userNeedsMpProfile(loggedInUser)) {
          next = appendProfileHint(next);
        }
        navigate(next, { replace: true });
      } catch (e: unknown) {
        if (cancelled) return;
        markAuthReady();
        const detail =
          e && typeof e === "object" && "detail" in e && typeof (e as { detail: unknown }).detail === "string"
            ? (e as { detail: string }).detail
            : e instanceof Error
              ? e.message
              : "登录失败，请重新打开小程序";
        if (isWechatMiniProgram() && isExchangeTokenError(detail) && requestMiniProgramLogin({ auto: true })) {
          return;
        }
        setError(detail);
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [bootstrapFromMpExchange, markAuthReady, navigate, searchParams]);

  return (
    <div className="mx-auto flex min-h-[100dvh] w-full max-w-lg flex-col items-center justify-center bg-ink-50 px-4 py-16 text-center">
      {error ? (
        <>
          <p className="text-sm text-red-700">{error}</p>
          <p className="mt-3 text-xs text-ink-500">请关闭后重新进入小程序</p>
        </>
      ) : (
        <>
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-ink-200 border-t-ink-900" />
          <p className="mt-4 text-sm text-ink-500">正在完成登录…</p>
        </>
      )}
    </div>
  );
}
