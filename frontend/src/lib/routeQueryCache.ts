import type { QueryClient } from "@tanstack/react-query";
import { getRoute } from "../api/routes";
import type { RouteDetail, RouteListItem, RouteListResponse } from "../types";

const LIST_QUERY_ROOTS = new Set([
  "routes",
  "gym-routes",
  "related-routes",
  "my-routes",
  "manage-routes",
]);

/** 从浏览/岩馆/同馆列表等 query 缓存里找一条线路摘要 */
export function findRouteListItemInCache(
  qc: QueryClient,
  routeId: string
): RouteListItem | undefined {
  const entries = qc.getQueriesData<RouteListResponse>({
    predicate: (q) => {
      const root = q.queryKey[0];
      return typeof root === "string" && LIST_QUERY_ROOTS.has(root);
    },
  });
  for (const [, data] of entries) {
    const hit = data?.items.find((r) => String(r.id) === String(routeId));
    if (hit) return hit;
  }
  return undefined;
}

/** 列表项 → 详情占位（缺字段在完整 GET 返回后覆盖） */
export function listItemToRouteDetailPlaceholder(item: RouteListItem): RouteDetail {
  return {
    ...item,
    description: null,
    updated_at: item.created_at,
    my_interaction:
      item.my_completed == null && item.my_try_count == null
        ? null
        : {
            completed: item.my_completed === true,
            try_count: item.my_try_count ?? 0,
            comment: null,
            updated_at: item.created_at,
          },
    viewer_is_gym_admin: false,
    is_beginner_friendly: false,
    extra_image_urls: [],
  };
}

export function routeDetailPlaceholder(qc: QueryClient, routeId: string): RouteDetail | undefined {
  const cached = qc.getQueryData<RouteDetail>(["route", routeId]);
  if (cached) return cached;
  const fromList = findRouteListItemInCache(qc, routeId);
  return fromList ? listItemToRouteDetailPlaceholder(fromList) : undefined;
}

export function prefetchRouteDetail(qc: QueryClient, routeId: string) {
  if (!routeId) return;
  void qc.prefetchQuery({
    queryKey: ["route", routeId],
    queryFn: () => getRoute(routeId),
    staleTime: 30_000,
  });
}

export type RouteListCacheSnapshot = {
  queryKey: readonly unknown[];
  previous: RouteListResponse | undefined;
};

function patchRouteListItem(
  item: RouteListItem,
  patch: { completed?: boolean; tryIncrement?: boolean }
): RouteListItem {
  const next = { ...item };
  if (patch.completed !== undefined) {
    const was = item.my_completed === true;
    const now = patch.completed;
    if (was !== now) {
      next.my_completed = now;
      next.completed_count = Math.max(0, (item.completed_count ?? 0) + (now ? 1 : -1));
    }
  }
  if (patch.tryIncrement) {
    next.my_try_count = (item.my_try_count ?? 0) + 1;
    next.try_count = (item.try_count ?? 0) + 1;
  }
  return next;
}

function patchItemsInList(
  items: RouteListItem[],
  routeId: string,
  patch: { completed?: boolean; tryIncrement?: boolean }
): RouteListItem[] | null {
  const idx = items.findIndex((r) => String(r.id) === String(routeId));
  if (idx < 0) return null;
  const nextItems = [...items];
  nextItems[idx] = patchRouteListItem(items[idx], patch);
  return nextItems;
}

/** 乐观更新各线路列表缓存中的完成 / Try 状态，避免整表 refetch 导致列表闪屏与滚动跳动 */
export function patchRouteInteractionInListCaches(
  qc: QueryClient,
  routeId: string,
  patch: { completed?: boolean; tryIncrement?: boolean }
): RouteListCacheSnapshot[] {
  const snapshots: RouteListCacheSnapshot[] = [];
  const entries = qc.getQueriesData<RouteListResponse>({
    predicate: (q) => {
      const root = q.queryKey[0];
      return typeof root === "string" && LIST_QUERY_ROOTS.has(root);
    },
  });

  for (const [queryKey, data] of entries) {
    if (!data) continue;
    const nextItems = patchItemsInList(data.items, routeId, patch);
    const nextFallback =
      data.fallback_items != null
        ? patchItemsInList(data.fallback_items, routeId, patch)
        : null;
    if (!nextItems && !nextFallback) continue;

    snapshots.push({ queryKey, previous: data });
    qc.setQueryData<RouteListResponse>(queryKey, {
      ...data,
      ...(nextItems ? { items: nextItems } : null),
      ...(nextFallback ? { fallback_items: nextFallback } : null),
    });
  }

  return snapshots;
}

export function restoreRouteListCacheSnapshots(
  qc: QueryClient,
  snapshots: RouteListCacheSnapshot[] | undefined
): void {
  if (!snapshots?.length) return;
  for (const { queryKey, previous } of snapshots) {
    qc.setQueryData(queryKey, previous);
  }
}
