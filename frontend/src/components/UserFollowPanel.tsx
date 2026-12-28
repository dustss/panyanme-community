import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { listFollowers, listFollowing } from "../api/follows";
import { Loading } from "./Loading";
import { AvatarWithFrame } from "./AvatarWithFrame";
import { UserDisplayName } from "./UserDisplayName";

interface Props {
  username: string;
  followerCount: number;
  followingCount: number;
}

type Tab = "followers" | "following";

export function UserFollowPanel({ username, followerCount, followingCount }: Props) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("followers");

  const list = useQuery({
    queryKey: ["follow-list", username, tab],
    queryFn: () =>
      tab === "followers" ? listFollowers(username) : listFollowing(username),
    enabled: open,
  });

  return (
    <div>
      <p className="text-xs text-ink-500">
        <button
          type="button"
          className="underline hover:text-ink-900"
          onClick={() => {
            setTab("followers");
            setOpen(true);
          }}
        >
          {followerCount} 粉丝
        </button>
        <span className="mx-1">·</span>
        <button
          type="button"
          className="underline hover:text-ink-900"
          onClick={() => {
            setTab("following");
            setOpen(true);
          }}
        >
          {followingCount} 关注
        </button>
      </p>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
          role="dialog"
          aria-modal
          onClick={() => setOpen(false)}
        >
          <div
            className="max-h-[70vh] w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex border-b border-ink-200">
              <button
                type="button"
                className={`flex-1 py-3 text-sm ${
                  tab === "followers" ? "font-semibold text-ink-900" : "text-ink-500"
                }`}
                onClick={() => setTab("followers")}
              >
                粉丝
              </button>
              <button
                type="button"
                className={`flex-1 py-3 text-sm ${
                  tab === "following" ? "font-semibold text-ink-900" : "text-ink-500"
                }`}
                onClick={() => setTab("following")}
              >
                关注
              </button>
            </div>
            <div className="max-h-64 overflow-y-auto p-3">
              {list.isLoading && <Loading />}
              {list.data?.items.length === 0 && (
                <p className="py-6 text-center text-sm text-ink-500">暂无用户</p>
              )}
              <ul className="space-y-2">
                {list.data?.items.map((row) => (
                  <li key={row.user.id}>
                    <Link
                      to={`/u/${encodeURIComponent(row.user.username)}`}
                      className="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-ink-50"
                      onClick={() => setOpen(false)}
                    >
                      <AvatarWithFrame
                        src={row.user.avatar_url}
                        alt=""
                        fallbackLetter={row.user.nickname}
                        frameKey={row.user.equipped_avatar_frame_key}
                        sizeClass="h-8 w-8"
                      />
                      <span className="min-w-0 text-sm font-medium text-ink-900">
                        <UserDisplayName user={row.user} />
                      </span>
                      <span className="text-xs text-ink-500">@{row.user.username}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <div className="border-t border-ink-200 p-3">
              <button type="button" className="btn w-full text-xs" onClick={() => setOpen(false)}>
                关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
