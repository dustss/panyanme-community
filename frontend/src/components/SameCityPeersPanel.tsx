import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { getDefaultCityByIp } from "../api/geo";
import { listCityActiveUsers, reportCityPresence } from "../api/cityPresence";
import { describeApiFailure } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { readBrowseLastLocation } from "../utils/browseLocation";
import { AvatarWithFrame } from "./AvatarWithFrame";
import { Loading } from "./Loading";
import type { UserBrief } from "../types";

const PREVIEW_LIMIT = 24;

function AvatarStack({
  users,
  total,
  selfId,
}: {
  users: UserBrief[];
  total: number;
  selfId?: string | null;
}) {
  const shown = users.slice(0, PREVIEW_LIMIT);
  const extra = Math.max(0, total - shown.length);

  return (
    <div className="flex flex-wrap items-center gap-y-2 pl-1">
      {shown.map((u, idx) => (
        <Link
          key={u.id}
          to={`/u/${u.username}`}
          title={
            selfId && u.id === selfId
              ? `我 · ${u.nickname}`
              : `${u.nickname} (@${u.username})`
          }
          className="relative -ml-1 first:ml-0 transition hover:z-10 hover:scale-105"
          style={{ zIndex: shown.length - idx }}
        >
          <span className="inline-flex rounded-full ring-2 ring-white">
            <AvatarWithFrame
              src={u.avatar_url}
              alt={u.nickname}
              fallbackLetter={u.nickname}
              frameKey={u.equipped_avatar_frame_key}
              sizeClass="h-9 w-9"
            />
          </span>
        </Link>
      ))}
      {extra > 0 && (
        <span className="relative -ml-1 inline-flex h-9 min-w-9 items-center justify-center rounded-full bg-ink-100 px-2 text-[11px] font-medium text-ink-600 ring-2 ring-white">
          +{extra}
        </span>
      )}
    </div>
  );
}

export function SameCityPeersPanel() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [reportedOk, setReportedOk] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  const browseCity = useMemo(() => {
    const last = readBrowseLastLocation();
    const c = last?.city?.trim();
    return c || null;
  }, []);

  const ipCity = useQuery({
    queryKey: ["default-city-ip"],
    queryFn: getDefaultCityByIp,
    staleTime: 10 * 60 * 1000,
    enabled: !browseCity,
  });

  const city = browseCity || ipCity.data?.city || null;

  useEffect(() => {
    if (!user || !city) return;
    let cancelled = false;
    setReportError(null);
    void reportCityPresence(city)
      .then(() => {
        if (cancelled) return;
        setReportedOk(true);
        void qc.invalidateQueries({ queryKey: ["city-active-users", city] });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setReportedOk(false);
        setReportError(describeApiFailure(err, "上报城市失败"));
      });
    return () => {
      cancelled = true;
    };
  }, [user, city, qc]);

  const peers = useQuery({
    queryKey: ["city-active-users", city],
    queryFn: () => listCityActiveUsers(city!),
    enabled: !!city,
    staleTime: 60 * 1000,
    refetchInterval: 60 * 1000,
  });

  if (!city && (ipCity.isLoading || (!browseCity && ipCity.isFetching))) {
    return (
      <section className="rounded-2xl border border-ink-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-ink-900">同城攀友</h2>
        <div className="mt-3">
          <Loading />
        </div>
      </section>
    );
  }

  if (!city) {
    return (
      <section className="rounded-2xl border border-ink-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-ink-900">同城攀友</h2>
        <p className="mt-2 text-xs text-ink-500">
          暂时无法识别当前城市。可先在线路页选一个城市，再回到约爬。
        </p>
      </section>
    );
  }

  const items = peers.data?.items ?? [];
  const total = peers.data?.total ?? 0;

  return (
    <section className="rounded-2xl border border-ink-200 bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-ink-900">同城攀友 · {city}</h2>
          <p className="mt-0.5 text-xs text-ink-500">
            近一周在这座城市打开过约爬的人；点头像看主页并关注
          </p>
        </div>
        {total > 0 && (
          <span className="text-[11px] text-ink-500">{total} 人</span>
        )}
      </div>

      <div className="mt-3">
        {peers.isLoading && <Loading />}
        {peers.isError && (
          <p className="text-xs text-ink-500">暂时加载不出同城攀友</p>
        )}
        {reportError && (
          <p className="mb-2 text-xs text-amber-700">{reportError}</p>
        )}
        {!peers.isLoading && !peers.isError && total === 0 && (
          <p className="rounded-lg border border-dashed border-ink-200 py-5 text-center text-xs text-ink-500">
            {!user
              ? "登录后会出现在同城头像墙，方便别人找到你"
              : reportedOk
                ? "你已出现在本城；等待其他同城岩友打开约爬"
                : "正在写入你的同城出现…若一直为空，请先在线路页选好城市"}
          </p>
        )}
        {!peers.isLoading && !peers.isError && total > 0 && (
          <AvatarStack users={items} total={total} selfId={user?.id} />
        )}
      </div>
    </section>
  );
}
