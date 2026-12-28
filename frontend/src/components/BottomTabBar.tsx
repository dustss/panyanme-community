import { NavLink, useLocation } from "react-router-dom";
import clsx from "clsx";

const TABS = [
  {
    to: "/gyms",
    label: "岩馆",
    icon: (active: boolean) => (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={active ? 2 : 1.5} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 21h18M5 21V9l7-5 7 5v12" />
      </svg>
    ),
  },
  {
    to: "/routes",
    label: "线路",
    icon: (active: boolean) => (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={active ? 2 : 1.5} aria-hidden>
        <circle cx="8" cy="8" r="2.5" />
        <circle cx="16" cy="14" r="2.5" />
        <path strokeLinecap="round" d="M10 9.5l4 3" />
      </svg>
    ),
  },
  {
    to: "/messages",
    label: "留言",
    icon: (active: boolean) => (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={active ? 2 : 1.5} aria-hidden>
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M8 10h.01M12 10h.01M16 10h.01M21 12c0 4.418-4.03 8-9 8a9.86 9.86 0 01-4.255-.747L3 20.25 4.395 17A7.3 7.3 0 013 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
        />
      </svg>
    ),
  },
  {
    to: "/feed",
    label: "动态",
    icon: (active: boolean) => (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={active ? 2 : 1.5} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M7 8h10M7 12h6m-4 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-2l-4 4z" />
      </svg>
    ),
  },
  {
    to: "/my",
    label: "我的",
    icon: (active: boolean) => (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={active ? 2 : 1.5} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
      </svg>
    ),
  },
] as const;

function isTabActive(pathname: string, tabPath: string): boolean {
  if (tabPath === "/gyms") {
    return pathname === "/gyms" || pathname.startsWith("/gyms/") && pathname !== "/gyms/new";
  }
  if (tabPath === "/routes") {
    return pathname === "/routes";
  }
  return pathname === tabPath || pathname.startsWith(`${tabPath}/`);
}

export function BottomTabBar() {
  const { pathname } = useLocation();

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-ink-200 bg-white/95 backdrop-blur safe-bottom"
      aria-label="主导航"
    >
      <div className="mx-auto flex max-w-lg items-stretch justify-around px-1 pt-1">
        {TABS.map((tab) => {
          const active = isTabActive(pathname, tab.to);
          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={clsx(
                "flex min-w-0 flex-1 flex-col items-center gap-0.5 px-1 py-2 text-[10px] font-medium transition",
                active ? "text-ink-900" : "text-ink-500",
              )}
              aria-current={active ? "page" : undefined}
            >
              {tab.icon(active)}
              <span>{tab.label}</span>
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}
