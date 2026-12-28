import type { ViewportLayout } from "../hooks/useViewportLayout";

/**
 * 布局切换时，把 Tab 级入口映射到对端等价路径。
 * 详情页、管理页等共用路径返回 null（不跳转）。
 */
export function mapPathForLayout(pathname: string, target: ViewportLayout): string | null {
  if (target === "desktop") {
    if (pathname === "/gyms") return "/nearby-gyms";
    if (pathname.startsWith("/feed/beta-square")) return "/feed/beta-square";
    if (pathname === "/routes" || pathname === "/feed") return "/";
    if (pathname === "/plans") return "/my/climbing-plans";
    return null;
  }

  // 手机端 Beta 广场暂时下线
  if (pathname.startsWith("/feed/beta-square")) return "/feed";
  if (pathname === "/nearby-gyms") return "/gyms";
  if (pathname === "/my/climbing-plans") return "/plans";
  if (pathname === "/") return null;
  return null;
}
