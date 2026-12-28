/** 对外品牌名（与 Android 应用「攀岩么」一致） */
export const SITE_NAME = "攀岩么";
export const SITE_DESCRIPTION =
  "按城市、岩馆、难度浏览室内抱石线路；完攀、Try 尝试与评论。";
export const APP_ICON_PATH = "/app-icon.png";
export const OG_IMAGE_PATH = "/og-default.png";

/**
 * 公开站点根 URL，用于「复制分享链接」与 canonical。
 * 生产可设 VITE_PUBLIC_SITE_URL=https://climbing.example.org，缺省为当前 window.location.origin。
 */
export function getPublicSiteUrl(): string {
  const v = (import.meta.env.VITE_PUBLIC_SITE_URL ?? "").trim();
  if (v) return v.replace(/\/+$/, "");
  if (typeof window !== "undefined") return window.location.origin;
  return "";
}

export function publicPath(path: string): string {
  const p = path.startsWith("/") ? path : `/${path}`;
  const base = getPublicSiteUrl();
  if (!base) return p;
  return `${base}${p}`;
}
