import { api, type ApiError } from "./client";
import type { BetaMediaOut } from "../types";
import { inferBetaMediaContentType } from "../utils/betaMediaMime";

/** 大视频上传经后端透传，需放宽超时 */
const BETA_UPLOAD_TIMEOUT_MS = 5 * 60 * 1000;
const BETA_COMPLETE_POST_TIMEOUT_MS = 60 * 1000;
const BETA_POLL_INTERVAL_MS = 2000;
const BETA_POLL_MAX_ATTEMPTS = 150;

export type BetaMediaUploadPhase = "uploading";

interface BetaMediaCompleteResponse {
  status: "ready" | "processing";
  asset?: BetaMediaOut | null;
  detail?: string | null;
}

export interface BetaMediaSessionStatusResponse {
  status: "pending" | "processing" | "ready" | "failed";
  asset?: BetaMediaOut | null;
  detail?: string | null;
}

export interface BetaMediaSessionCreate {
  route_id: string;
  kind: "image" | "video";
  filename: string;
  content_type: string;
  byte_size: number;
  duration_ms?: number;
  sort_order?: number;
}

export interface BetaMediaSessionOut {
  asset_id: string;
  upload_url: string;
  upload_headers: Record<string, string>;
  expires_in: number;
  uses_local_upload: boolean;
  uses_server_upload?: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export async function createBetaMediaSession(
  payload: BetaMediaSessionCreate
): Promise<BetaMediaSessionOut> {
  const { data } = await api.post<BetaMediaSessionOut>("/beta-media/sessions", payload);
  return data;
}

export function buildVideoUploadPlaceholder(
  assetId: string,
  file: File,
  durationMs?: number
): BetaMediaOut {
  return {
    id: assetId,
    kind: "video",
    public_url: "",
    thumb_url: null,
    mime_type: inferBetaMediaContentType(file, "video"),
    byte_size: file.size,
    duration_ms: durationMs ?? null,
    sort_order: 0,
  };
}

/** 上传字节完成后触发服务端处理（不等待转码结束）。 */
export async function kickoffBetaVideoProcessing(
  assetId: string
): Promise<BetaMediaCompleteResponse> {
  const { data } = await api.post<BetaMediaCompleteResponse>(
    `/beta-media/sessions/${assetId}/complete`,
    undefined,
    { timeout: BETA_COMPLETE_POST_TIMEOUT_MS }
  );
  return data;
}

export async function fetchBetaMediaSessionStatus(
  assetId: string
): Promise<BetaMediaSessionStatusResponse> {
  const { data } = await api.get<BetaMediaSessionStatusResponse>(
    `/beta-media/sessions/${assetId}/status`
  );
  return data;
}

async function retryVideoComplete(assetId: string): Promise<void> {
  try {
    await kickoffBetaVideoProcessing(assetId);
  } catch {
    /* 可能已在 processing 或已失败 */
  }
}

/** 可选：显式等待转码完成（重试按钮等场景）。 */
export async function waitForBetaMediaReady(assetId: string): Promise<BetaMediaOut> {
  let pendingStreak = 0;
  for (let attempt = 0; attempt < BETA_POLL_MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      await sleep(BETA_POLL_INTERVAL_MS);
    }
    const data = await fetchBetaMediaSessionStatus(assetId);
    if (data.status === "ready" && data.asset) {
      return data.asset;
    }
    if (data.status === "failed") {
      throw {
        status: 422,
        detail: data.detail || "视频处理失败，请换一段更短或更常见的格式",
      } satisfies ApiError;
    }
    if (data.status === "pending") {
      pendingStreak += 1;
      if (pendingStreak > 0 && pendingStreak % 15 === 0) {
        await retryVideoComplete(assetId);
      }
    } else {
      pendingStreak = 0;
    }
  }
  throw {
    status: 504,
    detail: "视频处理超时，请换一段更短或更常见的格式后重试",
  } satisfies ApiError;
}

/** 视频处理失败后，可再次触发 complete（需已上传成功） */
export async function retryBetaMediaVideoProcessing(assetId: string): Promise<BetaMediaOut> {
  await kickoffBetaVideoProcessing(assetId);
  return waitForBetaMediaReady(assetId);
}

export async function completeBetaMediaSession(
  assetId: string,
  kind: "image" | "video"
): Promise<BetaMediaOut> {
  const data = await kickoffBetaVideoProcessing(assetId);
  if (data.status === "ready" && data.asset) {
    return data.asset;
  }
  if (kind === "video" && data.status === "processing") {
    return waitForBetaMediaReady(assetId);
  }
  if (data.asset) {
    return data.asset;
  }
  throw { status: 500, detail: data.detail || "视频处理失败" } satisfies ApiError;
}

export async function deleteBetaMediaAsset(assetId: string): Promise<void> {
  await api.delete(`/beta-media/${assetId}`);
}

function isDirectObjectUpload(session: BetaMediaSessionOut): boolean {
  if (session.uses_local_upload) return false;
  const url = session.upload_url.trim();
  return url.startsWith("http://") || url.startsWith("https://");
}

function uploadViaDirectPut(
  session: BetaMediaSessionOut,
  file: File,
  onProgress?: (pct: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", session.upload_url, true);
    const headers = session.upload_headers ?? {};
    for (const [key, value] of Object.entries(headers)) {
      if (value) xhr.setRequestHeader(key, value);
    }
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
        return;
      }
      reject(new Error(`直传失败 (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("直传网络错误"));
    xhr.onabort = () => reject(new DOMException("上传已取消", "AbortError"));
    xhr.send(file);
  });
}

async function uploadViaServerProxy(
  assetId: string,
  file: File,
  onProgress?: (pct: number) => void
) {
  const form = new FormData();
  form.append("file", file);
  await api.post(`/beta-media/sessions/${assetId}/upload-local`, form, {
    headers: { "Content-Type": "multipart/form-data" },
    timeout: BETA_UPLOAD_TIMEOUT_MS,
    onUploadProgress: (ev) => {
      if (ev.total && onProgress) {
        onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    },
  });
}

async function uploadSessionFile(
  session: BetaMediaSessionOut,
  file: File,
  onProgress?: (pct: number) => void
) {
  if (isDirectObjectUpload(session)) {
    await uploadViaDirectPut(session, file, onProgress);
    return;
  }
  await uploadViaServerProxy(session.asset_id, file, onProgress);
}

export async function uploadBetaMediaFile(
  routeId: string,
  kind: "image" | "video",
  file: File,
  options?: {
    sortOrder?: number;
    durationMs?: number;
    onProgress?: (pct: number) => void;
    onSession?: (assetId: string) => void;
  }
): Promise<BetaMediaOut> {
  const session = await createBetaMediaSession({
    route_id: routeId,
    kind,
    filename: file.name,
    content_type: inferBetaMediaContentType(file, kind),
    byte_size: file.size,
    duration_ms: options?.durationMs,
    sort_order: options?.sortOrder ?? 0,
  });
  options?.onSession?.(session.asset_id);

  await uploadSessionFile(session, file, options?.onProgress);

  if (kind === "video") {
    const complete = await kickoffBetaVideoProcessing(session.asset_id);
    if (complete.status === "ready" && complete.asset) {
      return complete.asset;
    }
    return buildVideoUploadPlaceholder(session.asset_id, file, options?.durationMs);
  }

  return completeBetaMediaSession(session.asset_id, "image");
}

const VIDEO_METADATA_TIMEOUT_MS = 12_000;

export function readVideoDurationMs(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    const timer = window.setTimeout(() => {
      URL.revokeObjectURL(url);
      reject(new Error("读取视频信息超时，请换一段更短的视频或稍后重试"));
    }, VIDEO_METADATA_TIMEOUT_MS);
    const finish = (fn: () => void) => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
      fn();
    };
    video.onloadedmetadata = () => {
      finish(() => resolve(Math.round(video.duration * 1000)));
    };
    video.onerror = () => {
      finish(() => reject(new Error("无法读取视频时长")));
    };
    video.src = url;
  });
}
