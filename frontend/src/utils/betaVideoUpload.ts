import type { BetaMediaOut } from "../types";

/** Beta 视频上传前是否需浏览器 WASM 转码 */

export const BETA_VIDEO_MAX_DURATION_SEC = 30;
export const BETA_VIDEO_MAX_LONG_EDGE = 1920;
/** 与后端 settings.beta_media_max_video_bytes 默认一致（100MB） */
export const BETA_VIDEO_MAX_BYTES = 100 * 1024 * 1024;
/** 平均码率上限（5 Mbps + 10% 余量） */
const MAX_AVG_BITRATE_BPS = 5_000_000 * 1.1;
/** 手机端超过此体积则尝试本地 WASM（小文件直传更快） */
export const BETA_VIDEO_MOBILE_COMPRESS_MIN_BYTES = 12 * 1024 * 1024;
/**
 * 手机端超过此体积不再用 WASM（整文件进 MEMFS 易 OOM/卡在加载 1%），改服务端转码上传。
 */
export const BETA_VIDEO_MOBILE_WASM_MAX_BYTES = 40 * 1024 * 1024;

const VIDEO_METADATA_TIMEOUT_MS = 12_000;

function readVideoMetadata(
  file: File
): Promise<{ durationSec: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    const timer = window.setTimeout(() => {
      URL.revokeObjectURL(url);
      reject(new Error("读取视频信息超时"));
    }, VIDEO_METADATA_TIMEOUT_MS);
    const finish = (fn: () => void) => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
      fn();
    };
    video.onloadedmetadata = () => {
      finish(() =>
        resolve({
          durationSec: Math.max(0.1, video.duration),
          width: video.videoWidth,
          height: video.videoHeight,
        })
      );
    };
    video.onerror = () => {
      finish(() => reject(new Error("无法读取视频信息")));
    };
    video.src = url;
  });
}

export function isInAppWebView(): boolean {
  const ua = navigator.userAgent;
  return /MicroMessenger|QQ\//i.test(ua);
}

export function isMobileUserAgent(): boolean {
  return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
}

/** 容器格式走服务端转码（MOV/WebM 等）。 */
export function isServerTranscodeContainer(file: File): boolean {
  const name = file.name.toLowerCase();
  return name.endsWith(".mov") || name.endsWith(".webm");
}

/** 手机端是否应直接上传原片并由服务端转码（跳过 WASM）。 */
export function shouldServerTranscodeOnMobile(file: File): boolean {
  if (!isMobileUserAgent() || isInAppWebView()) return false;
  return file.size > BETA_VIDEO_MOBILE_WASM_MAX_BYTES;
}

/**
 * 是否可在浏览器用 ffmpeg.wasm（仅桌面端可能启用；手机一律服务端转码）。
 */
export function canUseBetaVideoWasm(file?: File): boolean {
  if (typeof Worker === "undefined") return false;
  if (isInAppWebView()) return false;
  if (isMobileUserAgent()) return false;
  if (!file) return true;
  if (file.size > BETA_VIDEO_MAX_BYTES) return false;
  return true;
}

function formatMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

/** 选片后立刻校验，避免创建会话时才 413。 */
export async function validateBetaVideoBeforeUpload(file: File): Promise<string | null> {
  if (file.size <= 0) return "无法读取视频文件";

  if (file.size > BETA_VIDEO_MAX_BYTES) {
    return `视频约 ${formatMb(file.size)} MB，超过 ${formatMb(BETA_VIDEO_MAX_BYTES)} MB 上限。请缩短至 ${BETA_VIDEO_MAX_DURATION_SEC} 秒内或降低画质后再试。`;
  }

  if (isInAppWebView() && file.size > BETA_VIDEO_MOBILE_WASM_MAX_BYTES) {
    return `视频约 ${formatMb(file.size)} MB。微信内上传大文件易失败，请用 Chrome/Safari 打开本站，或先在相册中裁剪后再试。`;
  }

  try {
    const { durationSec } = await readVideoMetadata(file);
    if (durationSec > BETA_VIDEO_MAX_DURATION_SEC) {
      return `视频时长不能超过 ${BETA_VIDEO_MAX_DURATION_SEC} 秒`;
    }
  } catch {
    /* 压缩/上传阶段会再校验时长 */
  }

  return null;
}

/** 上传前再次检查体积（压缩失败兜底时）。 */
export function assertBetaVideoUploadSize(file: File): void {
  if (file.size <= BETA_VIDEO_MAX_BYTES) return;
  throw new Error(
    `压缩后仍约 ${formatMb(file.size)} MB，超过 ${formatMb(BETA_VIDEO_MAX_BYTES)} MB 上限。请换更短的视频或降低画质后重试。`
  );
}

/**
 * 仅当 MP4/M4V、时长/分辨率/码率/体积达标时跳过 WASM。
 * HEVC-in-MP4 无法从 metadata 区分，会尝试压缩或由服务端 complete 转码。
 */
/**
 * 是否跳过浏览器 WASM，原片上传并由服务端 ffmpeg 转 H.264。
 * 手机（含 Android 12–40MB 高码率/HEVC）：避免 WASM OOM 与长时间卡在 1%。
 */
export function shouldPreferServerTranscode(file: File): boolean {
  if (isMobileUserAgent() && !isInAppWebView()) return true;
  if (isServerTranscodeContainer(file)) return true;
  return false;
}

export async function shouldCompressBetaVideo(file: File): Promise<boolean> {
  if (!canUseBetaVideoWasm(file)) return false;
  if (shouldPreferServerTranscode(file)) return false;

  const name = file.name.toLowerCase();
  if (!name.endsWith(".mp4") && !name.endsWith(".m4v")) {
    return true;
  }
  if (file.size > BETA_VIDEO_MAX_BYTES) {
    return true;
  }
  try {
    const { durationSec, width, height } = await readVideoMetadata(file);
    if (durationSec > BETA_VIDEO_MAX_DURATION_SEC) {
      return true;
    }
    if (
      Math.max(width, height) > BETA_VIDEO_MAX_LONG_EDGE ||
      width <= 0 ||
      height <= 0
    ) {
      return true;
    }
    const avgBitrate = (file.size * 8) / durationSec;
    if (avgBitrate > MAX_AVG_BITRATE_BPS) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

/** 是否会显示「正在优化视频」阶段 */
/** 已上传但服务端尚未转码完成（列表暂不展示）。 */
export function isBetaVideoAwaitingServer(m: BetaMediaOut): boolean {
  return m.kind === "video" && !m.public_url?.trim();
}

/** 是否显示「本地优化」进度（仅桌面端 WASM 重编码时）。 */
export function willCompressBetaVideoLocally(file: File): boolean {
  if (shouldPreferServerTranscode(file)) return false;
  if (!canUseBetaVideoWasm(file)) return false;
  const name = file.name.toLowerCase();
  if (!name.endsWith(".mp4") && !name.endsWith(".m4v")) return true;
  return true;
}
