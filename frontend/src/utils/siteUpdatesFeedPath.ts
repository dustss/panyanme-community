import type { ViewportLayout } from "../hooks/useViewportLayout";

/** 动态页内「站点更新」板块：移动端 /feed，桌面端首页 Tab。 */
export function siteUpdatesFeedPath(
  layout: ViewportLayout = "desktop",
  announcementId?: string,
): string {
  const base = layout === "mobile" ? "/feed?view=updates" : "/?view=updates";
  if (!announcementId) return base;
  return `${base}#${encodeURIComponent(announcementId)}`;
}
