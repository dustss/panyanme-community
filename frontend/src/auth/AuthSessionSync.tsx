import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { setUnauthorizedHandler } from "../api/client";
import { useAuth } from "./AuthContext";
import { buildLoginHref } from "../hooks/useRequireAuth";
import { isWechatMiniProgram, requestMiniProgramLogin } from "../utils/wechatEnv";
import { shouldStayOnPageWhenUnauthorized } from "../utils/mobileShellRoutes";

/** Wire axios 401 → clear session + redirect to login (inside Router). */
export function AuthSessionSync() {
  const { user, clearLocalSession, isRecentAuthSuccess } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    setUnauthorizedHandler(() => {
      // 只清本地态，不要 POST /auth/logout。
      // App WebView 里登录刚写上的 cookie 可能还没跟上后续请求，
      // 误触发的 401 若再 logout 会把新会话直接删掉，表现为「登录不上」。
      if (isRecentAuthSuccess()) {
        return;
      }
      clearLocalSession();
      const redirect = location.pathname + location.search;
      if (shouldStayOnPageWhenUnauthorized(location.pathname)) {
        return;
      }
      if (isWechatMiniProgram()) {
        requestMiniProgramLogin({ auto: true });
        return;
      }
      navigate(buildLoginHref(redirect), { replace: true });
    });
    return () => setUnauthorizedHandler(null);
  }, [clearLocalSession, isRecentAuthSuccess, navigate, location.pathname, location.search]);

  void user;

  return null;
}
