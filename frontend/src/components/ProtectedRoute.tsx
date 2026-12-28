import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { Loading } from "./Loading";
import type { ReactNode } from "react";
import type { UserRole } from "../types";

interface Props {
  children: ReactNode;
  roles?: UserRole[]; // 默认仅要求登录
}

export function ProtectedRoute({ children, roles }: Props) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading />;
  if (!user) {
    const redirect = `${loc.pathname}${loc.search}`;
    return <Navigate to={`/login?redirect=${encodeURIComponent(redirect)}`} replace />;
  }
  if (roles && !roles.includes(user.role)) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12 text-center">
        <h1 className="text-xl font-semibold">权限不足</h1>
        <p className="mt-2 text-sm text-ink-500">
          当前角色为 <code className="rounded bg-ink-100 px-1 text-ink-900">{user.role}</code>，
          需要 {roles.join(" / ")} 才能访问此页面。
        </p>
      </div>
    );
  }
  return <>{children}</>;
}
