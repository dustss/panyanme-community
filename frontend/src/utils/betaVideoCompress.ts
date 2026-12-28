/**
 * Beta 视频上传前处理：手机原片上传 + 服务端 ffmpeg；桌面在需重编码时用 @ffmpeg/ffmpeg（WASM）。
 * 全仓库仅此功能依赖 ffmpeg.wasm。
 */
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile } from "@ffmpeg/util";
import coreURL from "@ffmpeg/core?url";
import wasmURL from "@ffmpeg/core/wasm?url";
import workerURL from "@ffmpeg/ffmpeg/worker?url";
import {
  assertBetaVideoUploadSize,
  BETA_VIDEO_MAX_BYTES,
  BETA_VIDEO_MAX_DURATION_SEC,
  canUseBetaVideoWasm,
  isMobileUserAgent,
  shouldCompressBetaVideo,
  shouldPreferServerTranscode,
} from "./betaVideoUpload";

const OUTPUT_NAME = "beta_out.mp4";
const WASM_LOAD_TIMEOUT_MS = 25_000;
const WASM_LOAD_TIMEOUT_MOBILE_MS = 45_000;
const WASM_ENCODE_TIMEOUT_MS = 4 * 60 * 1000;
const WASM_ENCODE_TIMEOUT_MOBILE_MS = 3 * 60 * 1000;

/** 桌面目标码率 */
const DESKTOP_VIDEO_BITRATE = "5M";
const DESKTOP_MAXRATE = "5M";
const DESKTOP_BUFSIZE = "10M";

/** 手机更快编码、更小体积 */
const MOBILE_VIDEO_BITRATE = "3M";
const MOBILE_MAXRATE = "3M";
const MOBILE_BUFSIZE = "6M";

export type BetaVideoCompressCodec = "h264" | "original";

export interface BetaVideoCompressResult {
  file: File;
  codec: BetaVideoCompressCodec;
  /** 是否经过重新编码（false 表示直通原文件或依赖服务端转码） */
  reencoded: boolean;
  /** 浏览器 WASM 转码失败时，由服务端 ffmpeg 兜底 */
  relyOnServerTranscode?: boolean;
}

export interface BetaVideoCompressOptions {
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoadPromise: Promise<FFmpeg> | null = null;

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException("视频处理已取消", "AbortError");
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      }
    );
  });
}

function mustAllowServerFallback(file: File): boolean {
  return file.size <= BETA_VIDEO_MAX_BYTES;
}

function serverTranscodeFallback(
  file: File,
  onProgress?: (percent: number) => void
): BetaVideoCompressResult {
  assertBetaVideoUploadSize(file);
  onProgress?.(100);
  return { file, codec: "original", reencoded: false, relyOnServerTranscode: true };
}

async function loadFfmpeg(
  onProgress?: (percent: number) => void,
  mobile = false
): Promise<FFmpeg> {
  if (ffmpegInstance?.loaded) {
    return ffmpegInstance;
  }
  const loadTimeout = mobile ? WASM_LOAD_TIMEOUT_MOBILE_MS : WASM_LOAD_TIMEOUT_MS;
  if (!ffmpegLoadPromise) {
    ffmpegLoadPromise = (async () => {
      onProgress?.(1);
      const ffmpeg = new FFmpeg();
      await withTimeout(
        ffmpeg.load({
          coreURL,
          wasmURL,
          classWorkerURL: workerURL,
        }),
        loadTimeout,
        "ffmpeg 加载超时，请检查网络后重试"
      );
      ffmpegInstance = ffmpeg;
      onProgress?.(5);
      return ffmpeg;
    })().catch((err) => {
      ffmpegLoadPromise = null;
      ffmpegInstance?.terminate();
      ffmpegInstance = null;
      throw err;
    });
  }
  return ffmpegLoadPromise;
}

function extFromFilename(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".mov")) return ".mov";
  if (lower.endsWith(".m4v")) return ".m4v";
  if (lower.endsWith(".webm")) return ".webm";
  return ".mp4";
}

function readVideoDurationSec(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve(Math.max(0.1, video.duration));
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("无法读取视频时长"));
    };
    video.src = url;
  });
}

function buildEncodeArgs(inputName: string, mobile: boolean): string[] {
  const vf = mobile
    ? "scale=1280:720:force_original_aspect_ratio=decrease"
    : "scale=1920:1080:force_original_aspect_ratio=decrease";
  return [
    "-i",
    inputName,
    "-t",
    String(BETA_VIDEO_MAX_DURATION_SEC),
    "-vf",
    vf,
    "-c:v",
    "libx264",
    "-profile:v",
    mobile ? "main" : "high",
    "-level",
    mobile ? "3.1" : "4.1",
    "-b:v",
    mobile ? MOBILE_VIDEO_BITRATE : DESKTOP_VIDEO_BITRATE,
    "-maxrate",
    mobile ? MOBILE_MAXRATE : DESKTOP_MAXRATE,
    "-bufsize",
    mobile ? MOBILE_BUFSIZE : DESKTOP_BUFSIZE,
    "-preset",
    mobile ? "ultrafast" : "fast",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    mobile ? "96k" : "128k",
    "-movflags",
    "+faststart",
    "-y",
    OUTPUT_NAME,
  ];
}

async function runEncode(
  ffmpeg: FFmpeg,
  inputName: string,
  durationSec: number,
  mobile: boolean,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal
): Promise<void> {
  const args = buildEncodeArgs(inputName, mobile);
  const encodeTimeout = mobile ? WASM_ENCODE_TIMEOUT_MOBILE_MS : WASM_ENCODE_TIMEOUT_MS;
  const progressHandler = ({ progress }: { progress: number }) => {
    if (durationSec <= 0 || !Number.isFinite(progress)) return;
    const ratio = Math.min(1, Math.max(0, progress));
    const pct = 5 + Math.round(ratio * 90);
    onProgress?.(Math.min(95, pct));
  };
  ffmpeg.on("progress", progressHandler);
  try {
    throwIfAborted(signal);
    const code = await withTimeout(
      ffmpeg.exec(args, -1, { signal }),
      encodeTimeout,
      "视频优化超时，请换更短的视频或稍后在 Wi‑Fi 下重试"
    );
    if (code !== 0) {
      throw new Error(`ffmpeg 退出码 ${code}`);
    }
  } finally {
    ffmpeg.off("progress", progressHandler);
  }
}

async function readOutputFile(
  ffmpeg: FFmpeg,
  originalName: string,
  mobile: boolean
): Promise<File> {
  const data = await ffmpeg.readFile(OUTPUT_NAME);
  const raw =
    data instanceof Uint8Array ? data : new TextEncoder().encode(String(data));
  const bytes = new Uint8Array(raw);
  const base = originalName.replace(/\.[^.]+$/, "") || "beta-video";
  const suffix = mobile ? "720p" : "1080p";
  return new File([bytes], `${base}-${suffix}.mp4`, { type: "video/mp4" });
}

async function cleanupFfmpegFs(ffmpeg: FFmpeg, inputName: string) {
  await Promise.allSettled([
    ffmpeg.deleteFile(inputName),
    ffmpeg.deleteFile(OUTPUT_NAME),
  ]);
}

/**
 * 将用户选中的 Beta 视频转码为 H.264 MP4；达标小 MP4 可直通；
 * 转码失败时小文件可由服务端 complete 兜底，超大文件禁止直传（避免 413）。
 */
export async function compressBetaVideoForUpload(
  file: File,
  options?: BetaVideoCompressOptions
): Promise<BetaVideoCompressResult> {
  const { onProgress, signal } = options ?? {};
  throwIfAborted(signal);

  const mobile = isMobileUserAgent();
  const wasmAllowed = canUseBetaVideoWasm(file);

  if (!wasmAllowed) {
    return serverTranscodeFallback(file, onProgress);
  }

  if (shouldPreferServerTranscode(file)) {
    return serverTranscodeFallback(file, onProgress);
  }

  const needsCompress = await shouldCompressBetaVideo(file);
  if (!needsCompress) {
    assertBetaVideoUploadSize(file);
    onProgress?.(100);
    return { file, codec: "original", reencoded: false };
  }

  let durationSec = BETA_VIDEO_MAX_DURATION_SEC;
  try {
    durationSec = await readVideoDurationSec(file);
  } catch {
    /* 用默认时长估算进度 */
  }

  const inputExt = extFromFilename(file.name);
  const inputName = `beta_in${inputExt}`;

  try {
    onProgress?.(0);
    const ffmpeg = await loadFfmpeg(onProgress, mobile);
    throwIfAborted(signal);

    await ffmpeg.writeFile(inputName, await fetchFile(file));
    throwIfAborted(signal);

    await runEncode(ffmpeg, inputName, durationSec, mobile, onProgress, signal);

    throwIfAborted(signal);
    const outFile = await readOutputFile(ffmpeg, file.name, mobile);
    await cleanupFfmpegFs(ffmpeg, inputName);
    onProgress?.(100);

    if (outFile.size === 0) {
      throw new Error("转码输出为空");
    }

    assertBetaVideoUploadSize(outFile);
    return { file: outFile, codec: "h264", reencoded: true };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    if (err instanceof Error && err.message.includes("超过")) {
      throw err;
    }
    console.warn("[betaVideoCompress] 浏览器转码失败，改由服务端优化", err);
    if (!mustAllowServerFallback(file)) {
      throw new Error(
        `视频约 ${(file.size / (1024 * 1024)).toFixed(1)} MB，超过上传上限。请缩短至 30 秒内或降低画质后重试。`
      );
    }
    onProgress?.(100);
    return serverTranscodeFallback(file, onProgress);
  }
}

/** 释放 ffmpeg 实例（例如用户离开页面时可选调用） */
export function disposeBetaVideoCompressor() {
  ffmpegInstance?.terminate();
  ffmpegInstance = null;
  ffmpegLoadPromise = null;
}
