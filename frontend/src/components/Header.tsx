import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthContext";
import { useViewportLayout } from "../hooks/useViewportLayout";
import { listNotifications } from "../api/notifications";
import { AvatarWithFrame } from "./AvatarWithFrame";
import { NewRouteEntryLink } from "./NewRouteEntryLink";
import { SiteLogo } from "./SiteLogo";
import { UserDisplayName } from "./UserDisplayName";

interface Props {
  /** 全局搜索受控值。如果为 undefined，则隐藏搜索框（如登录页） */
  searchValue?: string;
  onSearchChange?: (v: string) => void;
  onSearchSubmit?: (v: string) => void;
}

export function Header({ searchValue, onSearchChange, onSearchSubmit }: Props) {
  const layout = useViewportLayout();
  const { user, hasRole, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const nav = useNavigate();
  const loc = useLocation();
  const unreadQ = useQuery({
    queryKey: ["notifications-unread"],
    queryFn: async () => {
      const d = await listNotifications(1, 1);
      return d.unread_count;
    },
    enabled: !!user,
    staleTime: 30_000,
  });
  const unread = unreadQ.data ?? 0;

  const showSearch = typeof searchValue === "string";
  /** 登录即可新建线路/岩馆（具体日配额由后端按角色限制） */
  const canCreate = !!user;
  const currentPath = `${loc.pathname}${loc.search}`;
  const loginTo =
    currentPath === "/login"
      ? "/login"
      : `/login?redirect=${encodeURIComponent(currentPath)}`;

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  if (layout === "mobile") return null;

  return (
    <header className="sticky top-0 z-30 border-b border-ink-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-2 sm:gap-3 py-3 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
        <SiteLogo />

        {/* 桌面端：搜索条占主轴；移动端：首行用占位撑开，否则「新建线路+头像」会贴左且下拉向左溢出视口 */}
        {showSearch && (
          <>
            <div className="min-w-0 flex-1 md:hidden" aria-hidden />
            <form
              className="hidden min-w-0 flex-1 md:block"
              onSubmit={(e) => {
                e.preventDefault();
                onSearchSubmit?.(searchValue || "");
              }}
            >
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400">
                  ⌕
                </span>
                <input
                  value={searchValue}
                  onChange={(e) => onSearchChange?.(e.target.value)}
                  className="input pl-8"
                  placeholder="线路名、简介、难度、岩馆/城市/地址、定线员、颜色（红 / pink）、上传者"
                />
              </div>
            </form>
          </>
        )}
        {!showSearch && <div className="flex-1" />}

        <div className="flex shrink-0 items-center gap-2">
          <NavLink
            to="/brain"
            className="whitespace-nowrap text-xs text-ink-600 hover:text-ink-900 sm:text-sm"
          >
            脑攀
          </NavLink>
          <NavLink
            to="/messages"
            className="whitespace-nowrap text-xs text-ink-600 hover:text-ink-900 sm:text-sm"
          >
            留言
          </NavLink>
          <NavLink
            to="/nearby-gyms"
            className="whitespace-nowrap text-xs text-ink-600 hover:text-ink-900 sm:text-sm"
          >
            附近岩馆
          </NavLink>
          {canCreate && (
            <NewRouteEntryLink to="/routes/new" className="btn btn-primary inline-flex">
              新建线路
            </NewRouteEntryLink>
          )}
          {user ? (
            <div ref={menuRef} className="relative">
              <button
                onClick={() => setMenuOpen((v) => !v)}
                className="relative inline-flex shrink-0 items-center justify-center rounded-full border border-ink-200 bg-white text-xs font-semibold text-ink-700 hover:border-ink-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900"
                aria-label="账户菜单"
              >
                <AvatarWithFrame
                  src={user.avatar_url}
                  alt={`${user.nickname} 头像`}
                  fallbackLetter={user.nickname}
                  frameKey={user.equipped_avatar_frame_key}
                  sizeClass="h-8 w-8"
                />
                {unread > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white" />
                )}
              </button>
              {menuOpen && (
                <div className="absolute right-0 top-10 z-50 max-h-[min(70vh,calc(100dvh-5rem))] w-48 overflow-y-auto overflow-x-hidden rounded-xl border border-ink-200 bg-white p-1 shadow-lg">
                  <div className="px-3 py-2 text-xs">
                    <div className="font-semibold text-ink-900">
                      <UserDisplayName user={user} />
                    </div>
                    <div className="text-ink-500">
                      @{user.username} · Lv.{user.level ?? 1}
                    </div>
                  </div>
                  <Link
                    to="/my"
                    className="block rounded px-3 py-2 text-sm hover:bg-ink-50"
                    onClick={() => setMenuOpen(false)}
                  >
                    我的页面
                  </Link>
                  <Link
                    to="/my/climbing-plans"
                    className="block rounded px-3 py-2 text-sm hover:bg-ink-50"
                    onClick={() => setMenuOpen(false)}
                  >
                    攀岩计划
                  </Link>
                  <Link
                    to="/feed?view=inbox"
                    className="flex items-center justify-between rounded px-3 py-2 text-sm hover:bg-ink-50"
                    onClick={() => setMenuOpen(false)}
                  >
                    <span>收件箱</span>
                    {unread > 0 && (
                      <span className="rounded-full bg-red-500 px-1.5 text-[10px] font-semibold text-white">
                        {unread > 99 ? "99+" : unread}
                      </span>
                    )}
                  </Link>
                  <Link
                    to="/my/settings#notifications"
                    className="block rounded px-3 py-2 text-sm hover:bg-ink-50"
                    onClick={() => setMenuOpen(false)}
                  >
                    通知管理
                  </Link>
                  {canCreate && (
                    <>
                      <Link
                        to="/routes/manage"
                        className="block rounded px-3 py-2 text-sm hover:bg-ink-50"
                        onClick={() => setMenuOpen(false)}
                      >
                        线路管理
                      </Link>
                      <Link
                        to="/gyms/new"
                        className="block rounded px-3 py-2 text-sm hover:bg-ink-50"
                        onClick={() => setMenuOpen(false)}
                      >
                        岩馆管理
                      </Link>
                    </>
                  )}
                  {hasRole("admin") && (
                    <>
                      <Link
                        to="/admin/users"
                        className="block rounded px-3 py-2 text-sm hover:bg-ink-50"
                        onClick={() => setMenuOpen(false)}
                      >
                        用户管理
                      </Link>
                      <Link
                        to="/admin/feedback"
                        className="block rounded px-3 py-2 text-sm hover:bg-ink-50"
                        onClick={() => setMenuOpen(false)}
                      >
                        用户反馈
                      </Link>
                      <Link
                        to="/admin/site-updates"
                        className="block rounded px-3 py-2 text-sm hover:bg-ink-50"
                        onClick={() => setMenuOpen(false)}
                      >
                        发布站点更新
                      </Link>
                      <Link
                        to="/admin/vision-guard"
                        className="block rounded px-3 py-2 text-sm hover:bg-ink-50"
                        onClick={() => setMenuOpen(false)}
                      >
                        岩壁识别开关
                      </Link>
                      <Link
                        to="/admin/comments"
                        className="block rounded px-3 py-2 text-sm hover:bg-ink-50"
                        onClick={() => setMenuOpen(false)}
                      >
                        Beta 治理
                      </Link>
                    </>
                  )}
                  <button
                    onClick={async () => {
                      await logout();
                      setMenuOpen(false);
                      nav("/");
                    }}
                    className="block w-full rounded px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50"
                  >
                    退出登录
                  </button>
                </div>
              )}
            </div>
          ) : (
            <NavLink to={loginTo} className="btn">
              登录
            </NavLink>
          )}
        </div>
      </div>

      {/* 移动端：搜索条独立一行 */}
      {showSearch && (
        <form
          className="pb-3 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] md:hidden"
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit?.(searchValue || "");
          }}
        >
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400">
              ⌕
            </span>
            <input
              value={searchValue}
              onChange={(e) => onSearchChange?.(e.target.value)}
              className="input pl-8"
              placeholder="线路、简介、难度、岩馆、颜色、上传者…"
            />
          </div>
        </form>
      )}
    </header>
  );
}
