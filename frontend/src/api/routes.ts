import { api } from "./client";
import type {
  Difficulty,
  HoldsColor,
  RouteDetail,
  RouteListQuery,
  RouteListResponse,
  RouteStatus,
} from "../types";

/**
 * 浏览器端走 POST /routes/search：
 * - 筛选 / 搜索词放在 JSON body 里，URL 上不再泄漏「q=…&city=…&difficulty=V3&…」；
 * - 每次只取 1 页（page_size 默认 9，与后端默认值一致），不会预先拉大集合；
 * - 服务端用同一段 SQLAlchemy 绑定参数做查询，与 GET 端点行为完全一致。
 */
export async function searchRoutes(q: RouteListQuery): Promise<RouteListResponse> {
  const r = await api.post<RouteListResponse>("/routes/search", {
    q: q.q ?? null,
    city: q.city ?? null,
    gym_id: q.gym_id ?? null,
    created_by_me: q.created_by_me ?? false,
    my_manage_scope: q.my_manage_scope ?? false,
    is_beginner_friendly: q.is_beginner_friendly ?? null,
    difficulty: q.difficulty ?? null,
    holds_color: q.holds_color ?? null,
    status: q.status ?? null,
    completion: q.completion ?? null,
    tried: q.tried ?? null,
    sort: q.sort ?? "latest",
    user_latitude: q.user_latitude ?? null,
    user_longitude: q.user_longitude ?? null,
    user_coord_type: q.user_coord_type ?? "wgs84",
    page: q.page ?? 1,
    page_size: q.page_size ?? 9,
    guest_color_showcase: q.guest_color_showcase ?? false,
  });
  return r.data;
}

/** 兼容旧调用（smoke / 第三方），仍然走 GET 形式。新代码优先用 searchRoutes。 */
export async function listRoutes(q: RouteListQuery): Promise<RouteListResponse> {
  const r = await api.get<RouteListResponse>("/routes", {
    params: q,
    paramsSerializer: { indexes: null },
  });
  return r.data;
}

export async function getRoute(id: string): Promise<RouteDetail> {
  const r = await api.get<RouteDetail>(`/routes/${id}`);
  return r.data;
}

export type RouteHoldInput = {
  ordinal: number;
  polygon: number[][];
  cx: number;
  cy: number;
  bbox_x: number;
  bbox_y: number;
  bbox_w: number;
  bbox_h: number;
  area_frac: number;
  role: "normal" | "start" | "finish";
  rle?: unknown;
};

export interface RouteInput {
  gym_id?: string | null;
  title?: string | null;
  description?: string | null;
  difficulty: Difficulty;
  setter_name?: string | null;
  holds_color?: HoldsColor | null;
  status?: RouteStatus;
  image_url: string;
  image_thumb_url?: string | null;
  source_image_url?: string | null;
  source_image_thumb_url?: string | null;
  holds?: RouteHoldInput[];
  puzzle_submission?: boolean;
}

export async function createRoute(input: RouteInput): Promise<RouteDetail> {
  const r = await api.post<RouteDetail>("/routes", input);
  return r.data;
}

export async function updateRoute(id: string, input: Partial<RouteInput>): Promise<RouteDetail> {
  const r = await api.patch<RouteDetail>(`/routes/${id}`, input);
  return r.data;
}

export async function deleteRoute(id: string): Promise<void> {
  await api.delete(`/routes/${id}`);
}

export interface BatchStatusInput {
  gym_id: string;
  target_status: RouteStatus;
  from_status?: RouteStatus;
  uploaded_before?: string;
}

export interface BatchStatusResult {
  updated_count: number;
  gym_id: string;
  target_status: RouteStatus;
  from_status: RouteStatus | null;
  uploaded_before: string | null;
}

export async function batchUpdateRouteStatus(input: BatchStatusInput): Promise<BatchStatusResult> {
  const r = await api.post<BatchStatusResult>("/routes/batch-status", input);
  return r.data;
}
