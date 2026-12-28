import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { ViewportLayout } from "./useViewportLayout";
import { mapPathForLayout } from "../utils/layoutNavigation";

/** 视口布局变化或直链打开「仅一端」入口时，同步到对端等价路径 */
export function useLayoutPathSync(layout: ViewportLayout): void {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const layoutRef = useRef(layout);

  useEffect(() => {
    const layoutChanged = layoutRef.current !== layout;
    layoutRef.current = layout;

    const mapped = mapPathForLayout(pathname, layout);
    if (!mapped || mapped === pathname) return;

    if (layoutChanged || isLayoutExclusivePath(pathname, layout)) {
      navigate(`${mapped}${search}`, { replace: true });
    }
  }, [layout, pathname, search, navigate]);
}

function isLayoutExclusivePath(pathname: string, layout: ViewportLayout): boolean {
  if (layout === "mobile") {
    return (
      pathname === "/nearby-gyms" ||
      pathname === "/my/climbing-plans" ||
      pathname.startsWith("/feed/beta-square")
    );
  }
  return (
    pathname === "/gyms" ||
    pathname === "/routes" ||
    pathname === "/feed" ||
    pathname === "/plans"
  );
}
