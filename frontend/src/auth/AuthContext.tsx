import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import * as authApi from "../api/auth";
import type { UserOut, UserRole } from "../types";
import type { UpdateMeInput } from "../api/auth";
import { clearMiniProgramSession } from "../utils/mpBridge";
import { isWechatMiniProgram } from "../utils/wechatEnv";

interface AuthContextValue {
  user: UserOut | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  signup: (username: string, password: string, nickname?: string) => Promise<void>;
  logout: () => Promise<void>;
  uploadAvatar: (file: File) => Promise<UserOut>;
  updateProfile: (input: UpdateMeInput) => Promise<UserOut>;
  refreshMe: () => Promise<void>;
  /** 小程序 WebView：exchange_token 换 Cookie 并拉取当前用户 */
  bootstrapFromMpExchange: (exchangeToken: string) => Promise<UserOut>;
  /** mp-bootstrap 失败时结束 loading，避免整站卡在鉴权中 */
  markAuthReady: () => void;
  /** 仅清本地会话，不请求 /auth/logout（避免 401 竞态把刚写入的 cookie 删掉） */
  clearLocalSession: () => void;
  /** 刚登录/注册成功后的短暂窗口，忽略过期请求的 401 */
  isRecentAuthSuccess: () => boolean;
  hasRole: (...roles: UserRole[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function isMpBootstrapWithExchange(): boolean {
  if (typeof window === "undefined") return false;
  if (!window.location.pathname.startsWith("/mp-bootstrap")) return false;
  return new URLSearchParams(window.location.search).has("exchange");
}

async function fetchMeWithRetry(): Promise<UserOut | null> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const user = await authApi.fetchMe();
    if (user) return user;
    await new Promise((resolve) => setTimeout(resolve, 80 * (attempt + 1)));
  }
  return null;
}

const AUTH_SUCCESS_GRACE_MS = 4000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserOut | null>(null);
  const [loading, setLoading] = useState(true);
  const lastAuthSuccessAt = useRef(0);

  const markAuthReady = useCallback(() => {
    setLoading(false);
  }, []);

  const isRecentAuthSuccess = useCallback(() => {
    return Date.now() - lastAuthSuccessAt.current < AUTH_SUCCESS_GRACE_MS;
  }, []);

  const clearLocalSession = useCallback(() => {
    if (Date.now() - lastAuthSuccessAt.current < AUTH_SUCCESS_GRACE_MS) {
      return;
    }
    setUser(null);
  }, []);

  useEffect(() => {
    if (isMpBootstrapWithExchange()) {
      return;
    }
    authApi
      .fetchMe()
      .then((u) => setUser(u))
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const issued = await authApi.login(username, password);
    lastAuthSuccessAt.current = Date.now();
    const confirmed = await fetchMeWithRetry();
    setUser(confirmed ?? issued);
    if (!confirmed) {
      throw { status: 0, detail: "登录成功但未能保持会话，请重试" };
    }
  }, []);

  const signup = useCallback(
    async (username: string, password: string, nickname?: string) => {
      const issued = await authApi.signup(username, password, nickname);
      lastAuthSuccessAt.current = Date.now();
      const confirmed = await fetchMeWithRetry();
      setUser(confirmed ?? issued);
      if (!confirmed) {
        throw { status: 0, detail: "注册成功但未能保持会话，请重试" };
      }
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setUser(null);
      if (isWechatMiniProgram()) {
        clearMiniProgramSession();
      }
    }
  }, []);

  const uploadAvatar = useCallback(async (file: File) => {
    const u = await authApi.uploadMyAvatar(file);
    setUser(u);
    return u;
  }, []);

  const updateProfile = useCallback(async (input: UpdateMeInput) => {
    const u = await authApi.updateMe(input);
    setUser(u);
    return u;
  }, []);

  const refreshMe = useCallback(async () => {
    const u = await authApi.fetchMe();
    setUser(u);
  }, []);

  const bootstrapFromMpExchange = useCallback(async (exchangeToken: string) => {
    await authApi.exchangeMpToken(exchangeToken);
    const u = await fetchMeWithRetry();
    setUser(u);
    setLoading(false);
    if (!u) {
      throw new Error("登录后会话未建立，请重新打开小程序");
    }
    return u;
  }, []);

  const hasRole = useCallback(
    (...roles: UserRole[]) => !!user && roles.includes(user.role),
    [user]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        signup,
        logout,
        uploadAvatar,
        updateProfile,
        refreshMe,
        bootstrapFromMpExchange,
        markAuthReady,
        clearLocalSession,
        isRecentAuthSuccess,
        hasRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}
