import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { useAuth } from "../../auth/AuthContext";
import { FollowingFeedPanel } from "../../components/FollowingFeedPanel";
import { NotificationInboxPanel } from "../../components/NotificationInboxPanel";
import { SiteUpdatesFeedPanel } from "../../components/SiteUpdatesFeedPanel";
import { listNotifications } from "../../api/notifications";
import { Loading } from "../../components/Loading";

type FeedView = "feed" | "updates" | "inbox";

function parseFeedView(raw: string | null): FeedView {
  if (raw === "inbox") return "inbox";
  if (raw === "updates") return "updates";
  return "feed";
}

function GuestFeedPreview() {
  const samples = [
    {
      tag: "岩馆打卡",
      title: "在常去岩馆打卡",
      body: "朋友能看到你今天在哪家馆开爬，约爬更容易对上时间。",
    },
    {
      tag: "完攀记录",
      title: "完成 V3 蓝色线路",
      body: "线路、难度、颜色和时间会同步到我的动态与半年热力图。",
    },
    {
      tag: "Beta 分享",
      title: "分享起步和核心难点",
      body: "可文字、图片、短视频或在线路图上画 Beta，默认支持隐藏防剧透。",
    },
  ];

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-ink-200 bg-white px-4 py-5">
        <p className="text-sm font-semibold text-ink-900">这里会变成你的攀岩时间线</p>
        <p className="mt-1 text-xs leading-relaxed text-ink-500">
          登录后可以看关注岩友、关注岩馆和自己的打卡 / 完攀 / Beta / 约爬动态。
        </p>
        <Link to="/login" className="btn btn-primary mt-4 inline-flex text-xs">
          登录后查看真实动态
        </Link>
      </div>
      <div className="rounded-2xl border border-dashed border-ink-200 bg-ink-50/60 p-3">
        <p className="mb-2 text-xs font-medium text-ink-500">动态样例</p>
        <div className="space-y-2">
          {samples.map((item) => (
            <div key={item.tag} className="rounded-xl border border-ink-100 bg-white px-3 py-2.5">
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800">
                {item.tag}
              </span>
              <p className="mt-1 text-sm font-semibold text-ink-900">{item.title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-ink-500">{item.body}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function FeedViewTabs({
  view,
  unread,
  showInbox,
  onSelect,
}: {
  view: FeedView;
  unread: number;
  showInbox: boolean;
  onSelect: (next: FeedView) => void;
}) {
  return (
    <div className="mb-3 flex flex-wrap gap-2">
      <button
        type="button"
        className={clsx(
          "rounded-lg px-3 py-1.5 text-xs font-medium",
          view === "feed" ? "bg-ink-900 text-white" : "border border-ink-200 bg-white text-ink-700",
        )}
        onClick={() => onSelect("feed")}
      >
        动态
      </button>
      <button
        type="button"
        className={clsx(
          "rounded-lg px-3 py-1.5 text-xs font-medium",
          view === "updates" ? "bg-ink-900 text-white" : "border border-ink-200 bg-white text-ink-700",
        )}
        onClick={() => onSelect("updates")}
      >
        站点更新
      </button>
      {showInbox && (
        <button
          type="button"
          className={clsx(
            "rounded-lg px-3 py-1.5 text-xs font-medium",
            view === "inbox" ? "bg-ink-900 text-white" : "border border-ink-200 bg-white text-ink-700",
          )}
          onClick={() => onSelect("inbox")}
        >
          收件箱
          {unread > 0 ? (
            <span className="ml-1 rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          ) : null}
        </button>
      )}
    </div>
  );
}

export function FeedTab() {
  const { user, loading: authLoading } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [view, setView] = useState<FeedView>(() => parseFeedView(searchParams.get("view")));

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

  useEffect(() => {
    setView(parseFeedView(searchParams.get("view")));
  }, [searchParams]);

  const selectView = (next: FeedView) => {
    setView(next);
    const params = new URLSearchParams(searchParams);
    if (next === "feed") {
      params.delete("view");
    } else {
      params.set("view", next);
    }
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="px-4 py-4">
      {authLoading && <Loading />}

      {!authLoading && (
        <>
          <FeedViewTabs
            view={view}
            unread={unread}
            showInbox={!!user}
            onSelect={selectView}
          />

          {view === "feed" && (
            <>
              {!user && <GuestFeedPreview />}
              {user && <FollowingFeedPanel shell />}
            </>
          )}
          {view === "updates" && <SiteUpdatesFeedPanel />}
          {view === "inbox" && user && <NotificationInboxPanel />}
        </>
      )}
    </div>
  );
}
