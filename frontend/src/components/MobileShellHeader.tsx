import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthContext";
import { useGymContext } from "../context/GymContext";
import { listNotifications } from "../api/notifications";
import { SITE_NAME, APP_ICON_PATH } from "../config/site";
import { AvatarWithFrame } from "./AvatarWithFrame";

interface Props {
  /** 是否显示当前岩馆芯片（线路 / 动态） */
  showGymChip?: boolean;
  title?: string;
}

export function MobileShellHeader({ showGymChip = false, title }: Props) {
  const { user } = useAuth();
  const { currentGym, openGymPicker } = useGymContext();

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

  return (
    <header className="sticky top-0 z-30 border-b border-ink-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-lg items-center gap-2 py-2.5 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]">
        {showGymChip ? (
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-1 rounded-lg border border-ink-200 bg-ink-50 px-2.5 py-1.5 text-left text-xs"
            onClick={openGymPicker}
          >
            <span className="shrink-0 text-ink-400" aria-hidden>
              📍
            </span>
            <span className="min-w-0 truncate font-medium text-ink-900">
              {currentGym ? `${currentGym.city} · ${currentGym.name}` : "全部岩馆"}
            </span>
            <span className="shrink-0 text-ink-400">▾</span>
          </button>
        ) : title ? (
          <h1 className="min-w-0 flex-1 truncate text-sm font-semibold text-ink-900">{title}</h1>
        ) : (
          <Link to="/" className="flex min-w-0 flex-1 items-center gap-2" aria-label={SITE_NAME}>
            <img src={APP_ICON_PATH} alt="" className="h-7 w-7 shrink-0 rounded-md object-cover" width={28} height={28} />
            <span className="truncate text-sm font-semibold text-ink-900">{SITE_NAME}</span>
          </Link>
        )}

        {user ? (
          <Link
            to="/feed?view=inbox"
            className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-ink-200 text-ink-600"
            aria-label={unread > 0 ? `通知，${unread} 条未读` : "通知"}
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden>
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0"
              />
            </svg>
            {unread > 0 && (
              <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white" />
            )}
          </Link>
        ) : (
          <Link to="/my?auth=1" className="btn shrink-0 px-2.5 py-1.5 text-xs">
            登录
          </Link>
        )}

        {user && (
          <Link to="/my" className="shrink-0" aria-label="我的">
            <AvatarWithFrame
              src={user.avatar_url}
              alt=""
              fallbackLetter={user.nickname}
              frameKey={user.equipped_avatar_frame_key}
              sizeClass="h-8 w-8"
            />
          </Link>
        )}
      </div>
    </header>
  );
}
