import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Header } from "../components/Header";
import { NewRouteEntryLink } from "../components/NewRouteEntryLink";
import { Footer } from "../components/Footer";
import { Loading, ErrorBlock } from "../components/Loading";
import { ColorBadge } from "../components/ColorBadge";
import { listCities, listGyms } from "../api/gyms";
import { batchUpdateRouteStatus, deleteRoute, searchRoutes } from "../api/routes";
import { useAuth } from "../auth/AuthContext";
import type { RouteListItem, UserOut } from "../types";

function canManageRoute(
  user: UserOut | null,
  row: RouteListItem,
  managedGymIds: Set<string>
): boolean {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (row.created_by.id === user.id) return true;
  return managedGymIds.has(row.gym.id);
}

const STATUS_OPTIONS: { value: "all" | "active" | "retired"; label: string }[] = [
  { value: "all", label: "全部状态" },
  { value: "active", label: "当前可攀" },
  { value: "retired", label: "已下架" },
];

type FilterStatus = "all" | "active" | "retired";

export function RouteManagement() {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const isAdmin = hasRole("admin");
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<"all" | "active" | "retired">("all");
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [batchCity, setBatchCity] = useState("");
  const [gymId, setGymId] = useState("");
  const [fromStatus, setFromStatus] = useState<FilterStatus>("active");
  const [targetStatus, setTargetStatus] = useState<"active" | "retired">("retired");
  const [uploadedBeforeLocal, setUploadedBeforeLocal] = useState("");
  const [batchError, setBatchError] = useState<string | null>(null);
  const [batchResult, setBatchResult] = useState("");

  const managedGyms = useQuery({
    queryKey: ["manage-gyms-admin"],
    queryFn: () => listGyms(undefined, { managed_by_me: true }),
    enabled: !!user && !isAdmin,
  });
  const managedGymIds = useMemo(
    () => new Set((managedGyms.data ?? []).map((g) => g.id)),
    [managedGyms.data]
  );

  const list = useQuery({
    queryKey: ["manage-routes", isAdmin, page, status, search],
    queryFn: () =>
      searchRoutes({
        q: search.trim() || undefined,
        created_by_me: false,
        my_manage_scope: !isAdmin,
        status,
        sort: "latest",
        page,
        page_size: 12,
      }),
  });

  const totalPages = useMemo(() => {
    if (!list.data) return 1;
    return Math.max(1, Math.ceil(list.data.total / list.data.page_size));
  }, [list.data]);

  const del = useMutation({
    mutationFn: (id: string) => deleteRoute(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["manage-routes"] });
      qc.invalidateQueries({ queryKey: ["routes"] });
      qc.invalidateQueries({ queryKey: ["my-routes"] });
    },
    onError: (e: { detail?: string }) => {
      window.alert(e?.detail || "删除失败");
    },
  });

  const cities = useQuery({
    queryKey: ["cities"],
    queryFn: listCities,
    enabled: isAdmin,
  });
  const managedGymsForBatch = useQuery({
    queryKey: ["batch-status-gyms-mine"],
    queryFn: () => listGyms(undefined, { managed_by_me: true }),
    enabled: !!user && !isAdmin,
  });
  const batchCities = useMemo(() => {
    if (isAdmin) return cities.data ?? [];
    if (!managedGymsForBatch.data) return [];
    const unique = new Set(managedGymsForBatch.data.map((g) => g.city));
    return [...unique].sort((a, b) => a.localeCompare(b, "zh-CN"));
  }, [isAdmin, cities.data, managedGymsForBatch.data]);

  const gyms = useQuery({
    queryKey: ["batch-status-gyms", batchCity, isAdmin ? "all" : "mine"],
    queryFn: () =>
      listGyms(batchCity, isAdmin ? undefined : { managed_by_me: true }),
    enabled: !!batchCity,
  });

  useEffect(() => {
    if (!gymId) return;
    const stillValid = gyms.data?.some((g) => g.id === gymId);
    if (gyms.data && !stillValid) setGymId("");
  }, [batchCity, gyms.data, gymId]);

  const selectedGym = useMemo(
    () => gyms.data?.find((g) => g.id === gymId),
    [gyms.data, gymId]
  );

  const batchSubmit = useMutation({
    mutationFn: () =>
      batchUpdateRouteStatus({
        gym_id: gymId,
        target_status: targetStatus,
        from_status: fromStatus === "all" ? undefined : fromStatus,
        uploaded_before: uploadedBeforeLocal
          ? new Date(uploadedBeforeLocal).toISOString()
          : undefined,
      }),
    onSuccess: (r) => {
      setBatchError(null);
      const cutoffText = r.uploaded_before
        ? `，上传时间早于 ${new Date(r.uploaded_before).toLocaleString("zh-CN")}`
        : "";
      setBatchResult(
        `已更新 ${r.updated_count} 条线路（目标状态：${
          r.target_status === "active" ? "当前可攀" : "已下架"
        }${cutoffText}）`
      );
      qc.invalidateQueries({ queryKey: ["routes"] });
      qc.invalidateQueries({ queryKey: ["my-routes"] });
      qc.invalidateQueries({ queryKey: ["manage-routes"] });
    },
    onError: (e: { detail?: string }) => {
      setBatchError(e?.detail || "批量更新失败");
    },
  });

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-4 md:py-6">
        <Link to="/" className="text-xs text-ink-500 hover:text-ink-900">
          ← 返回浏览
        </Link>
        <h1 className="mt-3 text-xl font-semibold">线路管理</h1>
        {isAdmin && (
          <p className="mt-1 text-xs text-ink-500">管理员可查看、编辑、删除全部线路。</p>
        )}

        <div className="mt-4">
          <NewRouteEntryLink
            to="/routes/new"
            className="inline-flex items-center justify-center rounded-xl bg-ink-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-ink-800"
          >
            新建线路
          </NewRouteEntryLink>
        </div>

        <section className="mt-6 rounded-2xl border border-ink-200 bg-white p-4 md:p-5">
          <h2 className="text-sm font-semibold text-ink-900">批量状态变更</h2>
          {isAdmin && (
            <p className="mt-1 text-xs text-ink-500">管理员可按岩馆批量上架/下架线路。</p>
          )}

          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label">城市 *</label>
                <select
                  value={batchCity}
                  onChange={(e) => {
                    setBatchCity(e.target.value);
                    setGymId("");
                  }}
                  className="input"
                >
                  <option value="">— 选择城市 —</option>
                  {batchCities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">目标岩馆 *</label>
                <select
                  value={gymId}
                  onChange={(e) => setGymId(e.target.value)}
                  className="input"
                  disabled={!batchCity || !gyms.data?.length}
                >
                  <option value="">
                    {batchCity ? "— 选择本市岩馆 —" : "— 先选城市 —"}
                  </option>
                  {gyms.data?.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="label">筛选要变更的当前状态</label>
              <div className="flex flex-wrap gap-2">
                {[
                  { id: "all", label: "全部状态" },
                  { id: "active", label: "仅当前可攀" },
                  { id: "retired", label: "仅已下架" },
                ].map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={clsx("chip", fromStatus === o.id && "chip-active")}
                    onClick={() => setFromStatus(o.id as FilterStatus)}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="label">目标状态</label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={clsx("chip", targetStatus === "active" && "chip-active")}
                  onClick={() => setTargetStatus("active")}
                >
                  设为当前可攀
                </button>
                <button
                  type="button"
                  className={clsx("chip", targetStatus === "retired" && "chip-active")}
                  onClick={() => setTargetStatus("retired")}
                >
                  设为已下架
                </button>
              </div>
            </div>

            <div>
              <label className="label">仅处理早于该上传时间的线路</label>
              <input
                type="datetime-local"
                className="input"
                value={uploadedBeforeLocal}
                onChange={(e) => setUploadedBeforeLocal(e.target.value)}
              />
              <p className="mt-1 text-xs text-ink-500">
                留空表示不限制上传时间；填写后会批量处理该岩馆中此时间之前上传的线路。
              </p>
            </div>

            {selectedGym && (
              <div className="rounded-lg bg-ink-50 p-3 text-xs text-ink-600">
                将对 <span className="font-semibold text-ink-900">{selectedGym.name}</span>（
                {selectedGym.city}）执行批量操作
                {uploadedBeforeLocal
                  ? `，仅处理 ${new Date(uploadedBeforeLocal).toLocaleString("zh-CN")} 之前上传的线路。`
                  : "。"}
              </div>
            )}

            {batchError && <ErrorBlock message={batchError} />}
            {batchResult && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
                {batchResult}
              </div>
            )}

            <div className="flex justify-end">
              <button
                className="btn btn-primary"
                disabled={!gymId || batchSubmit.isPending}
                onClick={() => {
                  const cutoffHint = uploadedBeforeLocal
                    ? `，仅处理 ${new Date(uploadedBeforeLocal).toLocaleString("zh-CN")} 之前上传的线路`
                    : "";
                  const actionLabel = targetStatus === "active" ? "上架" : "下架";
                  if (!window.confirm(`确定批量${actionLabel}该岩馆符合条件的线路吗${cutoffHint}？`)) {
                    return;
                  }
                  setBatchResult("");
                  setBatchError(null);
                  batchSubmit.mutate();
                }}
              >
                {batchSubmit.isPending ? "提交中..." : "执行批量变更"}
              </button>
            </div>
          </div>
        </section>

        <section className="mt-6 rounded-2xl border border-ink-200 bg-white p-4 md:p-5">
          <h2 className="text-sm font-semibold text-ink-900">线路列表</h2>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
            <form
              className="flex min-w-0 flex-1 gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                setSearch(searchDraft);
                setPage(1);
              }}
            >
              <input
                className="input min-w-0 flex-1 text-sm"
                placeholder="线路名、简介、难度、岩馆、定线员、颜色、上传者…"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                maxLength={64}
              />
              <button type="submit" className="btn shrink-0 text-xs">
                搜索
              </button>
            </form>
            <div className="flex flex-wrap gap-2">
              {STATUS_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  className={clsx("chip text-xs", status === o.value && "chip-active")}
                  onClick={() => {
                    setStatus(o.value);
                    setPage(1);
                  }}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {list.isLoading && <Loading />}
          {list.isError && <ErrorBlock message="加载线路列表失败" />}
          {list.data && list.data.items.length === 0 && (
            <p className="mt-4 text-sm text-ink-500">没有符合条件的线路。</p>
          )}
          <ul className="mt-4 space-y-2">
            {list.data?.items.map((r) => {
              const can = canManageRoute(user, r, managedGymIds);
              return (
                <li
                  key={r.id}
                  className="flex flex-col gap-2 rounded-xl border border-ink-200 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 flex-1 gap-3">
                    <img
                      src={r.image_thumb_url || r.image_url}
                      alt=""
                      className="h-16 w-24 shrink-0 rounded-lg object-cover bg-ink-100"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-ink-900 px-1.5 py-0.5 text-[11px] text-white">
                          {r.difficulty}
                        </span>
                        {r.holds_color && <ColorBadge color={r.holds_color} />}
                        <span className="text-[11px] text-ink-500">
                          {r.status === "active" ? "当前可攀" : "已下架"}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-sm font-semibold">
                        {r.title || "（未命名线路）"}
                      </div>
                      <div className="text-xs text-ink-500">
                        {r.gym.name} · {r.gym.city}
                        {isAdmin && (
                          <span className="text-ink-400">
                            {" "}
                            · 上传 @{r.created_by.username}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                    <Link to={`/routes/${r.id}`} className="btn text-xs">
                      详情
                    </Link>
                    {can && (
                      <>
                        <Link to={`/routes/${r.id}/edit`} className="btn text-xs">
                          编辑
                        </Link>
                        <button
                          type="button"
                          className="btn btn-danger text-xs"
                          disabled={del.isPending}
                          onClick={() => {
                            if (window.confirm("确定删除此线路？此操作不可撤销。")) {
                              del.mutate(r.id);
                            }
                          }}
                        >
                          删除
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {list.data && totalPages > 1 && (
            <div className="mt-4 flex items-center justify-center gap-3 text-sm">
              <button className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                上一页
              </button>
              <span className="text-ink-500">
                第 {page}/{totalPages} 页（共 {list.data.total} 条）
              </span>
              <button
                className="btn"
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
              >
                下一页
              </button>
            </div>
          )}
        </section>
      </main>
      <Footer />
    </div>
  );
}
