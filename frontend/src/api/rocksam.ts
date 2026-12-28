import type { RocksamMaskRle } from "../utils/rocksamHighlightComposite";

/**
 * 浏览器经主站后端鉴权代理访问 vision_service（/api/rocksam-proxy/*）。
 *
 * - dev/prod：请求 `/api/rocksam-proxy/api/v1/...`，需登录；后端注入 partner key，不暴露到 JS bundle。
 * - 公网 `/rocksam/*` 已在 Caddy 关闭，防止盗用 GPU 算力。
 *
 * 如需跨域直连第三方视觉服务，可显式设置 `VITE_ROCKSAM_BASE_URL`（逃生通道，不推荐生产使用）。
 */

function trimBase(url: string): string {
  return url.replace(/\/+$/, "");
}

const ROCKSAM_ENV_BASE = (import.meta.env.VITE_ROCKSAM_BASE_URL as string | undefined)?.trim();

/** 是否可调用分割 API（走同源 /api/rocksam-proxy，需登录）。 */
export function rocksamConfigured(): boolean {
  return true;
}

/** 用于界面展示的基址。 */
export function rocksamRequestBase(): string {
  if (ROCKSAM_ENV_BASE) return trimBase(ROCKSAM_ENV_BASE);
  return "/api/rocksam-proxy";
}

function rocksamPath(path: string): string {
  const p = path.startsWith("/") ? path : `/${path}`;
  if (ROCKSAM_ENV_BASE) return `${trimBase(ROCKSAM_ENV_BASE)}${p}`;
  return `/api/rocksam-proxy${p}`;
}

function rocksamHeaders(json = false): HeadersInit {
  const h: Record<string, string> = {};
  if (json) h["Content-Type"] = "application/json";
  return h;
}

function rocksamFetchInit(signal?: AbortSignal, json = false): RequestInit {
  return {
    credentials: "include",
    signal,
    headers: rocksamHeaders(json),
  };
}

export interface RocksamUploadResponse {
  name: string;
  width: number;
  height: number;
  prepared: boolean;
  preparing: boolean;
  prepare_error: string | null;
  url: string;
  highlight_url: string;
}

/** `POST /api/v1/wall_session/{id}/crop` 成功响应在分割字段上同 `RocksamUploadResponse`，并附带门禁摘要。 */
export interface RocksamWallSessionMeta {
  full_clip_passed: boolean;
  full_score: number | null;
  second_clip_ran: boolean;
  crop_area_ratio: number;
  crop_area_ratio_lib?: number | null;
  crop_area_ratio_gate?: number | null;
}

export type WallSessionCropPayload = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** 与 react-easy-crop 百分比一致：(widthPct/100)*(heightPct/100)，含缩放 */
  crop_area_ratio?: number;
  pixel_crop?: { x: number; y: number; width: number; height: number };
  /** 与 `pixel_crop` 同一坐标系：裁切 UI 所用整图的 natural 宽高 */
  client_media?: { w: number; h: number };
};

export type RocksamWallSessionCropResponse = RocksamUploadResponse & {
  wall_session?: RocksamWallSessionMeta;
};

export interface RocksamWallSessionStartResponse {
  session_id: string;
  width: number;
  height: number;
  guard_enabled: boolean;
  full_clip: string;
}

export interface RocksamWallSessionStatusResponse {
  session_id: string;
  width: number;
  height: number;
  guard_enabled: boolean;
  full_clip: string;
  score: number | null;
  elapsed_ms: number | null;
  error: string | null;
}

async function rocksamReadErrorBody(r: Response): Promise<string> {
  const t = await r.text();
  try {
    const j = JSON.parse(t) as { detail?: unknown };
    if (typeof j.detail === "string") return j.detail;
    if (Array.isArray(j.detail)) {
      const first = j.detail[0] as { msg?: string } | undefined;
      if (first && typeof first.msg === "string") return first.msg;
    }
  } catch {
    /* noop */
  }
  return t.trim() || `请求失败 (${r.status})`;
}

/** 整图上传：与本地裁切并行；服务端异步整图 CLIP。 */
export async function rocksamWallSessionStart(
  file: File,
  signal?: AbortSignal
): Promise<RocksamWallSessionStartResponse> {
  const fd = new FormData();
  fd.append("file", file);
  const r = await fetch(rocksamPath("/api/v1/wall_session"), {
    method: "POST",
    credentials: "include",
    body: fd,
    signal,
  });
  if (!r.ok) {
    throw new Error(await rocksamReadErrorBody(r));
  }
  return r.json() as Promise<RocksamWallSessionStartResponse>;
}

export async function rocksamWallSessionStatus(
  sessionId: string,
  signal?: AbortSignal
): Promise<RocksamWallSessionStatusResponse> {
  const r = await fetch(rocksamPath(`/api/v1/wall_session/${encodeURIComponent(sessionId)}/status`), {
    ...rocksamFetchInit(signal),
  });
  if (r.status === 410) {
    throw new Error(await rocksamReadErrorBody(r));
  }
  if (!r.ok) {
    throw new Error(await rocksamReadErrorBody(r));
  }
  return r.json() as Promise<RocksamWallSessionStatusResponse>;
}

/** 提交裁切：归一化框 + 可选库侧面积比与像素对齐（见 vision_service `WallSessionCropIn`）。 */
export async function rocksamWallSessionApplyCrop(
  sessionId: string,
  payload: WallSessionCropPayload,
  signal?: AbortSignal
): Promise<RocksamWallSessionCropResponse> {
  const r = await fetch(rocksamPath(`/api/v1/wall_session/${encodeURIComponent(sessionId)}/crop`), {
    method: "POST",
    ...rocksamFetchInit(signal, true),
    body: JSON.stringify(payload),
  });
  if (r.status === 422) {
    throw new Error(await rocksamReadErrorBody(r));
  }
  if (r.status === 410) {
    throw new Error(await rocksamReadErrorBody(r));
  }
  if (!r.ok) {
    throw new Error(await rocksamReadErrorBody(r));
  }
  return r.json() as Promise<RocksamWallSessionCropResponse>;
}

export interface RocksamPrepareStatus {
  name: string;
  prepared: boolean;
  preparing: boolean;
  error: string | null;
}

/**
 * 协议见 `vision_service/app/server.py::_click_handler`。
 * 服务器维护权威的累计 mask（toggle/erase 完成后），前端直接渲染 selected_mask_rle 即可，
 * 不应再在客户端做去重或擦除判断。
 */
export type RocksamHoldRole = "normal" | "start" | "finish";

/** 逐岩点几何（归一化 0–1），与后端 RouteHoldIn 对齐。 */
export interface RocksamHoldGeometry {
  ordinal: number;
  polygon: [number, number][];
  cx: number;
  cy: number;
  bbox_x: number;
  bbox_y: number;
  bbox_w: number;
  bbox_h: number;
  area_frac: number;
  role: RocksamHoldRole;
  rle?: RocksamMaskRle | null;
}

export interface RocksamClickResponse {
  /** "added" | "removed" | "erased" | "none" */
  action: "added" | "removed" | "erased" | "none" | (string & {});
  mode: string;
  /** 服务端权威的已选岩点数量。 */
  selected_count: number;
  /** 本次点击是否被 SAM 采纳（位置是否稳定）。 */
  accepted: boolean;
  /** `action === "removed"` 时从列表中弹出的岩点下标（与前端颜色样本队列对齐）。 */
  removed_index?: number | null;
  /** 与 vision_service 协议一致：所有已选岩点 union 后的累计高亮 RLE，用于浏览器端叠图。 */
  selected_mask_rle?: RocksamMaskRle | null;
  /** 逐岩点几何（若 vision 版本支持）。 */
  selected_holds?: RocksamHoldGeometry[];
}

export type { RocksamMaskRle };

export async function rocksamUpload(file: File, signal?: AbortSignal): Promise<RocksamUploadResponse> {
  const fd = new FormData();
  fd.append("file", file);
  const r = await fetch(rocksamPath("/api/v1/upload"), {
    method: "POST",
    credentials: "include",
    body: fd,
    signal,
  });
  if (!r.ok) {
    const t = await r.text();
    throw new Error(t || `上传失败 (${r.status})`);
  }
  return r.json() as Promise<RocksamUploadResponse>;
}

export async function rocksamPrepareStatus(
  name: string,
  signal?: AbortSignal
): Promise<RocksamPrepareStatus> {
  const enc = encodeURIComponent(name);
  const r = await fetch(rocksamPath(`/api/v1/prepare_status/${enc}`), rocksamFetchInit(signal));
  if (!r.ok) throw new Error(await r.text());
  return r.json() as Promise<RocksamPrepareStatus>;
}

export async function rocksamWaitPrepared(name: string, signal?: AbortSignal): Promise<void> {
  for (;;) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const s = await rocksamPrepareStatus(name, signal);
    if (s.error) throw new Error(s.error);
    if (s.prepared) return;
    await new Promise((res) => setTimeout(res, 400));
  }
}

export async function rocksamClick(
  body: { name: string; x: number; y: number; mode: "positive" | "negative" },
  signal?: AbortSignal
): Promise<RocksamClickResponse> {
  const r = await fetch(rocksamPath("/api/v1/click"), {
    method: "POST",
    ...rocksamFetchInit(signal, true),
    body: JSON.stringify(body),
  });
  if (r.status === 425) {
    throw new Error("模型仍在预热，请稍后重试点击");
  }
  if (!r.ok) throw new Error(await r.text());
  return r.json() as Promise<RocksamClickResponse>;
}

export async function rocksamResetSelection(
  name: string,
  signal?: AbortSignal
): Promise<{ selected_count: number }> {
  const r = await fetch(rocksamPath("/api/v1/reset_selection"), {
    method: "POST",
    ...rocksamFetchInit(signal, true),
    body: JSON.stringify({ name }),
  });
  if (!r.ok) throw new Error(await r.text());
  const data = (await r.json()) as { selected_count?: number };
  return { selected_count: typeof data.selected_count === "number" ? data.selected_count : 0 };
}

export async function rocksamFetchSelectionHolds(
  name: string,
  roles?: Record<number, RocksamHoldRole>,
  signal?: AbortSignal
): Promise<RocksamHoldGeometry[]> {
  const rolesPayload =
    roles && Object.keys(roles).length > 0
      ? Object.fromEntries(Object.entries(roles).map(([k, v]) => [Number(k), v]))
      : undefined;
  const r = await fetch(rocksamPath("/api/v1/selection_holds"), {
    method: "POST",
    ...rocksamFetchInit(signal, true),
    body: JSON.stringify({ name, roles: rolesPayload ?? null }),
  });
  if (!r.ok) throw new Error(await rocksamReadErrorBody(r));
  const data = (await r.json()) as { selected_holds?: RocksamHoldGeometry[] };
  return Array.isArray(data.selected_holds) ? data.selected_holds : [];
}

export function rocksamImageUrl(name: string): string {
  return rocksamPath(`/api/v1/image/${encodeURIComponent(name)}`);
}

/** 拉取 SAM 会话原图并转为 ObjectURL（带 cookie，供标注/合成与 mask 坐标对齐）。 */
export async function rocksamFetchImageObjectUrl(
  name: string,
  signal?: AbortSignal
): Promise<string> {
  const r = await fetch(rocksamImageUrl(name), rocksamFetchInit(signal));
  if (!r.ok) {
    throw new Error(await rocksamReadErrorBody(r));
  }
  const blob = await r.blob();
  return URL.createObjectURL(blob);
}

export function rocksamHighlightUrl(name: string): string {
  return rocksamPath(`/api/v1/highlight/${encodeURIComponent(name)}`);
}

export async function rocksamFetchHighlightBlob(name: string, signal?: AbortSignal): Promise<Blob> {
  const r = await fetch(rocksamHighlightUrl(name), rocksamFetchInit(signal));
  if (!r.ok) throw new Error(await r.text());
  return r.blob();
}
