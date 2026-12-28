import { Navigate, useLocation } from "react-router-dom";
import { useViewportLayout } from "../hooks/useViewportLayout";
import { siteUpdatesFeedPath } from "../utils/siteUpdatesFeedPath";

/** 旧 /updates 链接重定向到动态 · 站点更新。 */
export function SiteUpdatesRedirect() {
  const layout = useViewportLayout();
  const { hash } = useLocation();
  return <Navigate to={`${siteUpdatesFeedPath(layout)}${hash}`} replace />;
}
