import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { BetaSketchEditor } from "./BetaSketchEditor";
import { describeApiFailure } from "../api/client";
import {
  deleteBetaMediaAsset,
  fetchBetaMediaSessionStatus,
  kickoffBetaVideoProcessing,
  readVideoDurationMs,
  uploadBetaMediaFile,
} from "../api/betaMedia";
import type { BetaMediaOut } from "../types";
import {
  isBetaVideoAwaitingServer,
  validateBetaVideoBeforeUpload,
  willCompressBetaVideoLocally,
} from "../utils/betaVideoUpload";

const MAX_IMAGES = 4;
const MAX_VIDEO_MS = 30_000;

export type BetaMediaMode = "none" | "images" | "video";

function modeFromValue(media: BetaMediaOut[]): BetaMediaMode {
  if (!media.length) return "none";
  return media[0]?.kind === "video" ? "video" : "images";
}

/** 本地压缩约占进度条前 35%，实际上传占后 65% */
function mergeUploadProgress(localPhase: "compress" | "upload", pct: number): number {
  if (localPhase === "compress") {
    return Math.min(35, Math.round(pct * 0.35));
  }
  return 35 + Math.round(pct * 0.65);
}

interface Props {
  routeId: string;
  /** 线路主图，用于「在线路图上画 Beta」底图 */
  routeImageUrl?: string;
  initialMedia?: BetaMediaOut[];
  value: BetaMediaOut[];
  mode: BetaMediaMode;
  onModeChange: (mode: BetaMediaMode) => void;
  onChange: (media: BetaMediaOut[]) => void;
  onUploadingChange?: (uploading: boolean) => void;
  disabled?: boolean;
  /** 线路详情精简态：只允许上传视频 */
  videoOnly?: boolean;
}

export function BetaMediaEditor({
  routeId,
  routeImageUrl,
  initialMedia = [],
  value,
  mode,
  onModeChange,
  onChange,
  onUploadingChange,
  disabled,
  videoOnly = false,
}: Props) {
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const inFlightAssetIdRef = useRef<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryAssetId, setRetryAssetId] = useState<string | null>(null);
  const [localVideoPreview, setLocalVideoPreview] = useState<string | null>(null);
  const [sketchOpen, setSketchOpen] = useState(false);

  const setUploadingState = (next: boolean) => {
    setUploading(next);
    onUploadingChange?.(next);
  };

  const clearLocalVideoPreview = () => {
    setLocalVideoPreview((url) => {
      if (url) URL.revokeObjectURL(url);
      return null;
    });
  };

  useEffect(() => () => clearLocalVideoPreview(), []);

  useEffect(() => {
    const pending = value.find(isBetaVideoAwaitingServer);
    if (!pending || uploading) return;

    let cancelled = false;
    const tick = async () => {
      try {
        const data = await fetchBetaMediaSessionStatus(pending.id);
        if (cancelled) return;
        if (data.status === "ready" && data.asset) {
          onChange([data.asset]);
          clearLocalVideoPreview();
          setRetryAssetId(null);
          return;
        }
        if (data.status === "failed") {
          setError(data.detail || "视频处理失败，可移除后重新上传");
          setRetryAssetId(pending.id);
        }
      } catch {
        /* 后台轮询，忽略瞬时网络错误 */
      }
    };

    void tick();
    const timer = window.setInterval(() => void tick(), 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [value, uploading, onChange]);

  const setMode = (next: BetaMediaMode) => {
    if (disabled || uploading) return;
    if (next === mode) return;
    onModeChange(next);
    if (next === "none") {
      void clearAll();
    }
  };

  const clearAll = async () => {
    const toDelete = value.filter((m) => !initialMedia.some((i) => i.id === m.id));
    for (const asset of toDelete) {
      try {
        await deleteBetaMediaAsset(asset.id);
      } catch {
        /* best effort */
      }
    }
    clearLocalVideoPreview();
    onChange([]);
  };

  const removeAsset = async (asset: BetaMediaOut) => {
    if (disabled || uploading) return;
    const isNew = !initialMedia.some((i) => i.id === asset.id);
    if (isNew) {
      try {
        await deleteBetaMediaAsset(asset.id);
      } catch {
        /* ignore */
      }
    }
    if (asset.kind === "video") {
      clearLocalVideoPreview();
    }
    const next = value.filter((m) => m.id !== asset.id);
    onChange(next);
    if (next.length === 0) {
      onModeChange("none");
    }
  };

  const uploadImageFiles = async (files: File[]) => {
    if (!files.length || disabled || uploading) return;
    setError(null);
    const list = files.slice(0, MAX_IMAGES - value.length);
    if (list.length === 0) {
      setError(`最多 ${MAX_IMAGES} 张图片`);
      return;
    }
    onModeChange("images");
    setUploadingState(true);
    const next = [...value];
    try {
      for (let i = 0; i < list.length; i++) {
        const file = list[i]!;
        setProgress(0);
        const asset = await uploadBetaMediaFile(routeId, "image", file, {
          sortOrder: next.length,
          onProgress: (pct) => setProgress(mergeUploadProgress("upload", pct)),
        });
        next.push(asset);
        onChange([...next]);
      }
    } catch (e) {
      setError(describeApiFailure(e, "图片上传失败"));
    } finally {
      setUploadingState(false);
      setProgress(null);
      if (imageInputRef.current) imageInputRef.current.value = "";
    }
  };

  const handleImages = async (files: FileList | null) => {
    if (!files?.length) return;
    await uploadImageFiles(Array.from(files));
  };

  const handleRetryProcessing = async () => {
    if (!retryAssetId || disabled || uploading) return;
    setError(null);
    try {
      await kickoffBetaVideoProcessing(retryAssetId);
      setRetryAssetId(null);
    } catch (e) {
      setError(describeApiFailure(e, "无法重新提交视频处理"));
    }
  };

  const handleVideo = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file || disabled || uploading) return;
    const previousMode = mode;
    setError(null);
    setRetryAssetId(null);
    clearLocalVideoPreview();
    onModeChange("video");
    setUploadingState(true);
    const willCompress = willCompressBetaVideoLocally(file);
    setProgress(0);
    try {
      const precheckError = await validateBetaVideoBeforeUpload(file);
      if (precheckError) {
        setError(precheckError);
        onModeChange(previousMode === "video" ? "none" : previousMode);
        return;
      }
      const durationMs = await readVideoDurationMs(file);
      if (durationMs > MAX_VIDEO_MS) {
        setError("视频时长不能超过 30 秒");
        onModeChange(previousMode === "video" ? "none" : previousMode);
        return;
      }
      for (const old of value) {
        if (inFlightAssetIdRef.current && old.id === inFlightAssetIdRef.current) {
          continue;
        }
        if (!initialMedia.some((i) => i.id === old.id)) {
          await deleteBetaMediaAsset(old.id).catch(() => undefined);
        }
      }
      const { compressBetaVideoForUpload } = await import("../utils/betaVideoCompress");
      const { file: uploadFile } = await compressBetaVideoForUpload(file, {
        onProgress: (pct) => {
          if (willCompress) setProgress(mergeUploadProgress("compress", pct));
        },
      });
      const asset = await uploadBetaMediaFile(routeId, "video", uploadFile, {
        durationMs,
        onSession: (assetId) => {
          inFlightAssetIdRef.current = assetId;
        },
        onProgress: (pct) => setProgress(mergeUploadProgress("upload", pct)),
      });
      setLocalVideoPreview(URL.createObjectURL(uploadFile));
      onChange([asset]);
    } catch (e) {
      const msg =
        e instanceof Error && e.message && typeof (e as { status?: number }).status !== "number"
          ? e.message
          : describeApiFailure(e, "视频上传失败");
      setError(msg);
      if (inFlightAssetIdRef.current) {
        setRetryAssetId(inFlightAssetIdRef.current);
      }
      onModeChange(previousMode === "video" ? modeFromValue(value) : previousMode);
    } finally {
      inFlightAssetIdRef.current = null;
      setUploadingState(false);
      setProgress(null);
      if (videoInputRef.current) videoInputRef.current.value = "";
    }
  };

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-2">
        {!videoOnly && (
          <button
            type="button"
            disabled={disabled || uploading || mode === "video"}
            onClick={() => {
              if (mode === "images") {
                imageInputRef.current?.click();
              } else {
                setMode("images");
                setTimeout(() => imageInputRef.current?.click(), 0);
              }
            }}
            className={clsx(
              "btn text-xs",
              mode === "images" && "btn-primary",
              mode === "video" && "opacity-40"
            )}
          >
            添加图片（最多 {MAX_IMAGES} 张）
          </button>
        )}
        {!videoOnly && routeImageUrl && (
          <button
            type="button"
            disabled={
              disabled ||
              uploading ||
              mode === "video" ||
              value.length >= MAX_IMAGES
            }
            onClick={() => {
              if (mode !== "images") setMode("images");
              setSketchOpen(true);
            }}
            className={clsx(
              "btn text-xs",
              mode === "video" && "opacity-40"
            )}
          >
            在线路图上画
          </button>
        )}
        <button
          type="button"
          disabled={disabled || uploading || (!videoOnly && mode === "images")}
          onClick={() => {
            if (mode === "video") {
              videoInputRef.current?.click();
            } else {
              setMode("video");
              setTimeout(() => videoInputRef.current?.click(), 0);
            }
          }}
          className={clsx(
            "btn text-xs",
            mode === "video" && "btn-primary",
            !videoOnly && mode === "images" && "opacity-40"
          )}
        >
          {videoOnly ? "上传 Beta 视频（≤30 秒）" : "添加视频（≤30 秒）"}
        </button>
        {value.length > 0 && (
          <button
            type="button"
            disabled={disabled || uploading}
            onClick={() => {
              onModeChange("none");
              void clearAll();
            }}
            className="btn text-xs text-red-700"
          >
            移除媒体
          </button>
        )}
      </div>
      <p className="text-[11px] leading-relaxed text-ink-500">
        {videoOnly
          ? "上传完成后请点「保存视频」；视频画质优化在服务端后台进行，通常 1–3 分钟后出现在下方时间线。"
          : `图片与视频二选一；可在线路图上画简笔画标注 Beta，或上传本地图片（最多 ${MAX_IMAGES} 张）/ 短视频（≤30 秒）。上传完成后请保存 Beta；视频画质优化在服务端后台进行。`}
      </p>
      <input
        ref={imageInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        multiple
        className="hidden"
        onChange={(e) => void handleImages(e.target.files)}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm"
        className="hidden"
        onChange={(e) => void handleVideo(e.target.files)}
      />
      {uploading && (
        <div className="text-xs text-ink-600">
          正在上传
          {progress !== null ? `… ${progress}%` : "…"}
        </div>
      )}
      {error && (
        <div className="space-y-1">
          <p className="rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-800">
            {error}
          </p>
          {retryAssetId && (
            <button
              type="button"
              disabled={disabled || uploading}
              onClick={() => void handleRetryProcessing()}
              className="btn text-xs"
            >
              重试视频处理
            </button>
          )}
        </div>
      )}
      {routeImageUrl && (
        <BetaSketchEditor
          open={sketchOpen}
          onClose={() => setSketchOpen(false)}
          routeImageUrl={routeImageUrl}
          disabled={disabled || uploading}
          onExport={async (file) => uploadImageFiles([file])}
        />
      )}
      {value.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {value.map((m) => (
            <div
              key={m.id}
              className="relative overflow-hidden rounded-lg border border-ink-200 bg-ink-50"
            >
              {m.kind === "image" ? (
                <img
                  src={m.thumb_url || m.public_url}
                  alt=""
                  className="aspect-[4/3] w-full object-cover"
                />
              ) : isBetaVideoAwaitingServer(m) && localVideoPreview ? (
                <video
                  src={localVideoPreview}
                  className="aspect-video w-full object-cover"
                  muted
                  playsInline
                />
              ) : m.public_url ? (
                <video
                  src={m.public_url}
                  poster={m.thumb_url || undefined}
                  className="aspect-video w-full object-cover"
                  muted
                  playsInline
                />
              ) : (
                <div className="flex aspect-video w-full items-center justify-center bg-ink-100 px-2 text-center text-[11px] text-ink-500">
                  视频已上传，后台优化中
                </div>
              )}
              {isBetaVideoAwaitingServer(m) && (
                <span className="absolute bottom-1 left-1 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-white">
                  优化中
                </span>
              )}
              <button
                type="button"
                disabled={disabled || uploading}
                onClick={() => void removeAsset(m)}
                className="absolute right-1 top-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white"
              >
                移除
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
