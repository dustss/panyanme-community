/**
 * 墙图本地处理工具：拆成两条相互独立的策略。
 *
 * - `compressForVisionUpload(file)`：**发往 vision_service 整图 CLIP 评分接口**前的
 *   小图副本。原图 10–15MB（HEIC 转 JPEG 之后常见）会撞 Caddy `request_body max_size`
 *   触发 413；vision 内部 `VISION_MAX_SIDE=1536` 本就会再缩，所以这里把长边压到
 *   1920 / JPEG q=0.85 即可，**与最终主图无关**。小图直接放行不重编码。
 *
 * - `prepareWallSourceForLocalUse(file)`：**本地 precrop 源 / 最终合成主图源**。原则是
 *   **尽量保留用户原始像素**，仅当长边超过 `LOCAL_SOURCE_HARD_MAX_SIDE`（2400）时才
 *   轻度缩放到该上限（避免 canvas OOM 与撑爆后端 `MAIN_TARGET_BYTES`）。返回与上传
 *   vision 的副本是**两个独立 File**——`onPrecropConfirm` 中 `client_media/pixel_crop`
 *   按本地源坐标系给出，`apply_wall_session_crop` 已经能按 `W/cw` 比例正确映射，
 *   两侧分辨率不一致并不影响裁切对齐。
 */

const VISION_TARGET_MAX_SIDE = 1920;
const VISION_TARGET_QUALITY = 0.85;
const VISION_SKIP_IF_SIZE_BELOW = 4 * 1024 * 1024;
const VISION_SKIP_IF_LONGEST_SIDE_BELOW = 2400;

/** 与后端 `MAIN_MAX_DIM` 对齐：超过这个长边就不再值得保留，且会被 backend 二次缩放 */
const LOCAL_SOURCE_HARD_MAX_SIDE = 2400;
/** 本地源压缩到 LOCAL_SOURCE_HARD_MAX_SIDE 时使用的 JPEG 质量。
 * 选 0.95：仅作为浏览器内的中转源，不上传，体积代价可忽略；高 q 抑制高对比白边的 ringing。 */
const LOCAL_SOURCE_DOWNSCALE_QUALITY = 0.95;

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve(image));
    image.addEventListener("error", () => reject(new Error("图片加载失败")));
    image.decoding = "async";
    image.src = src;
  });
}

/** 整图 CLIP 评分用：大图压到 1920 JPEG q0.85；小图直接放行。失败兜底返回原文件。 */
export async function compressForVisionUpload(file: File): Promise<File> {
  if (file.size <= VISION_SKIP_IF_SIZE_BELOW) return file;
  const url = URL.createObjectURL(file);
  try {
    const img = await loadHtmlImage(url);
    const longest = Math.max(img.naturalWidth, img.naturalHeight);
    if (
      longest <= VISION_SKIP_IF_LONGEST_SIDE_BELOW &&
      file.size <= VISION_SKIP_IF_SIZE_BELOW
    ) {
      return file;
    }
    const scale =
      longest > VISION_TARGET_MAX_SIDE ? VISION_TARGET_MAX_SIDE / longest : 1;
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob(res, "image/jpeg", VISION_TARGET_QUALITY)
    );
    if (!blob || blob.size >= file.size) return file;
    const stem = file.name.replace(/\.[^.]+$/i, "") || "wall";
    return new File([blob], `${stem}.jpg`, {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * 本地 precrop / 合成源用：长边 ≤ 2400 → 原文件直返；否则轻缩到 2400 长边、JPEG q0.92。
 *
 * 这里**不做任何「按体积阈值跳过」判定**：用户那张 600KB 但 4032×3024 的小体积大尺寸
 * 照片，先缩到 2400 长边可以省后端转码一次有损（同时减少 canvas 内存）。
 */
export async function prepareWallSourceForLocalUse(file: File): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadHtmlImage(url);
    const longest = Math.max(img.naturalWidth, img.naturalHeight);
    if (longest <= LOCAL_SOURCE_HARD_MAX_SIDE) return file;
    const scale = LOCAL_SOURCE_HARD_MAX_SIDE / longest;
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob(res, "image/jpeg", LOCAL_SOURCE_DOWNSCALE_QUALITY)
    );
    if (!blob) return file;
    const stem = file.name.replace(/\.[^.]+$/i, "") || "wall";
    return new File([blob], `${stem}.jpg`, {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * @deprecated 老入口。仍然导出以兼容外部调用者；新代码请使用
 * `compressForVisionUpload`（vision 副本）+ `prepareWallSourceForLocalUse`（本地源）。
 */
export async function compressWallImageForUpload(file: File): Promise<File> {
  return compressForVisionUpload(file);
}
