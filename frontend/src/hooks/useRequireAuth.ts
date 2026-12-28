import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { isApiUnauthorized } from "../api/client";
import { useAuth } from "../auth/AuthContext";

export function buildLoginHref(redirect?: string): string {
  const target =
    redirect ??
    (typeof window !== "undefined"
      ? window.location.pathname + window.location.search
      : "/");
  return `/login?redirect=${encodeURIComponent(target)}`;
}

/** 未登录时跳转登录页（保留 redirect，登录页可再注册）；已登录返回 true */
export function useRequireAuth() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const requireAuth = useCallback(
    (redirect?: string) => {
      if (user) return true;
      navigate(buildLoginHref(redirect ?? location.pathname + location.search));
      return false;
    },
    [user, navigate, location.pathname, location.search],
  );

  const redirectIfUnauthorized = useCallback(
    (err: unknown, redirect?: string) => {
      if (!isApiUnauthorized(err)) return false;
      navigate(buildLoginHref(redirect ?? location.pathname + location.search));
      return true;
    },
    [navigate, location.pathname, location.search],
  );

  return { user, requireAuth, redirectIfUnauthorized };
}
