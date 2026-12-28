import { useEffect, useState } from "react";
import { isWechatMiniProgram } from "../utils/wechatEnv";

/** 与 Tailwind `lg` 一致：≥1024px 为桌面端布局 */
export const DESKTOP_LAYOUT_MIN_PX = 1024;

export type ViewportLayout = "mobile" | "desktop";

export function getViewportLayout(): ViewportLayout {
  if (typeof window === "undefined") return "desktop";
  return window.matchMedia(`(min-width: ${DESKTOP_LAYOUT_MIN_PX}px)`).matches
    ? "desktop"
    : "mobile";
}

export function getEffectiveViewportLayout(): ViewportLayout {
  if (isWechatMiniProgram()) return "mobile";
  return getViewportLayout();
}

/** 按视口宽度在移动端五 Tab 与桌面端原布局之间切换；小程序 WebView 内强制 mobile */
export function useViewportLayout(): ViewportLayout {
  const [layout, setLayout] = useState<ViewportLayout>(() => getEffectiveViewportLayout());

  useEffect(() => {
    if (isWechatMiniProgram()) {
      setLayout("mobile");
      return;
    }
    const mq = window.matchMedia(`(min-width: ${DESKTOP_LAYOUT_MIN_PX}px)`);
    const sync = () => setLayout(mq.matches ? "desktop" : "mobile");
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  return layout;
}
