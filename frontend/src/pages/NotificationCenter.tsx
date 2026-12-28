import { Navigate, useSearchParams } from "react-router-dom";
import { useViewportLayout } from "../hooks/useViewportLayout";

/** 旧入口重定向：收件箱 → 动态 Tab；通知设置 → 账号设置 */
export function NotificationCenter() {
  const layout = useViewportLayout();
  const [searchParams] = useSearchParams();
  const tab = searchParams.get("tab");

  if (tab === "prefs") {
    return <Navigate to="/my/settings#notifications" replace />;
  }
  if (layout === "mobile") {
    return <Navigate to="/feed?view=inbox" replace />;
  }
  return <Navigate to="/?view=inbox" replace />;
}
