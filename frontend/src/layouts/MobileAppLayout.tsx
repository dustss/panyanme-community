import { Outlet, useLocation } from "react-router-dom";
import { BottomTabBar } from "../components/BottomTabBar";
import { DailyVisitOrchestrator } from "../components/DailyVisitOrchestrator";
import { MpProfileNudge } from "../components/MpProfileNudge";
import { MpShareSync } from "../components/MpShareSync";

/** 全屏子页：隐藏底 Tab（线路/岩馆详情、设置、编辑等） */
function shouldHideTabBar(pathname: string): boolean {
  if (/^\/routes\/[^/]+$/.test(pathname)) return true;
  if (/^\/gyms\/[^/]+$/.test(pathname) && pathname !== "/gyms/new") return true;
  if (/^\/plans\/[^/]+$/.test(pathname)) return true;
  // 脑攀解题页自带 fixed 操作条，留着底 Tab 会盖住「撤销/重来/交卷」
  if (/^\/brain\/[^/]+$/.test(pathname)) return true;
  if (pathname === "/brain/submit") return true;
  if (pathname.startsWith("/my/notifications")) return true;
  if (pathname.startsWith("/my/settings")) return true;
  if (pathname === "/routes/manage" || pathname.startsWith("/routes/new") || pathname.includes("/edit"))
    return true;
  if (pathname.startsWith("/gyms/new") || (pathname.includes("/gyms/") && pathname.endsWith("/edit")))
    return true;
  return false;
}

export function MobileAppLayout() {
  const { pathname } = useLocation();
  const hideTab = shouldHideTabBar(pathname);

  return (
    <div className="flex min-h-[100dvh] flex-col bg-ink-50">
      <main
        className={[
          "mx-auto w-full max-w-lg flex-1",
          "pt-[max(0.5rem,env(safe-area-inset-top))]",
          hideTab ? "pb-[env(safe-area-inset-bottom)]" : "pb-[calc(3.5rem+env(safe-area-inset-bottom))]",
        ].join(" ")}
      >
        <MpShareSync />
        <MpProfileNudge />
        <Outlet />
      </main>
      <DailyVisitOrchestrator />
      {!hideTab && <BottomTabBar />}
    </div>
  );
}
