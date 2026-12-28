/**
 * 与 rock_sam 仓库 `app/static/index.html` 中 `renderSelectedMaskLocally` 一致的高亮叠图逻辑：
 * 同源或 CORS 允许的墙图 URL 上解码 RLE mask，在客户端生成与首页演示相同的 PNG（ObjectURL）。
 */

import type { HoldsColor } from "../types";

export type RocksamMaskRle = {
  width: number;
  height: number;
  bbox: [number, number, number, number];
  counts: number[];
};

export type DecodedMask = {
  mask: Uint8Array;
  width: number;
  height: number;
  bbox: [number, number, number, number];
};

export type PixelCropRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/**
 * 根据全部已选岩点的 union bbox 生成自动裁切框。
 * padding 使用 SAM 工作图像素，默认每边保留 96px；靠近图片边缘时自动收紧。
 */
export function computeSelectionCropRect(
  decoded: DecodedMask,
  paddingPx = 96
): PixelCropRect {
  const [bx, by, bw, bh] = decoded.bbox;
  const pad = Math.max(0, Math.round(paddingPx));
  const x1 = Math.max(0, Math.floor(bx - pad));
  const y1 = Math.max(0, Math.floor(by - pad));
  const x2 = Math.min(decoded.width, Math.ceil(bx + bw + pad));
  const y2 = Math.min(decoded.height, Math.ceil(by + bh + pad));
  return {
    x: x1,
    y: y1,
    width: Math.max(1, x2 - x1),
    height: Math.max(1, y2 - y1),
  };
}

export function decodeRocksamRle(rle: RocksamMaskRle | null | undefined): DecodedMask | null {
  if (!rle || !rle.bbox || !Array.isArray(rle.counts)) return null;
  const width = Number(rle.width) || 0;
  const height = Number(rle.height) || 0;
  const [x0, y0, bw, bh] = rle.bbox.map((v) => Number(v) || 0);
  if (width <= 0 || height <= 0 || bw <= 0 || bh <= 0) return null;

  const mask = new Uint8Array(width * height);
  let bit = 0;
  let cropIndex = 0;
  for (const rawRun of rle.counts) {
    const run = Number(rawRun) || 0;
    if (bit) {
      for (let j = 0; j < run; j++) {
        const p = cropIndex + j;
        const x = x0 + (p % bw);
        const y = y0 + Math.floor(p / bw);
        if (x >= 0 && y >= 0 && x < width && y < height) {
          mask[y * width + x] = 1;
        }
      }
    }
    cropIndex += run;
    bit = bit ? 0 : 1;
  }
  return { mask, width, height, bbox: [x0, y0, bw, bh] };
}

/** 兼容老导入 */
function decodeCroppedRle(rle: RocksamMaskRle | null | undefined): DecodedMask | null {
  return decodeRocksamRle(rle);
}

/** 求并：对相同尺寸的多份 mask 做 OR；若尺寸不一致则按 max(w,h) 容纳 */
export function unionMasks(masks: DecodedMask[]): DecodedMask | null {
  if (masks.length === 0) return null;
  const w = masks.reduce((a, m) => Math.max(a, m.width), 0);
  const h = masks.reduce((a, m) => Math.max(a, m.height), 0);
  if (w <= 0 || h <= 0) return null;
  const out = new Uint8Array(w * h);
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let hasAny = false;
  for (const m of masks) {
    if (m.width !== w || m.height !== h) {
      for (let y = 0; y < m.height; y++) {
        for (let x = 0; x < m.width; x++) {
          if (m.mask[y * m.width + x]) {
            out[y * w + x] = 1;
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
            hasAny = true;
          }
        }
      }
    } else {
      for (let i = 0; i < out.length; i++) {
        if (m.mask[i]) {
          out[i] = 1;
          const x = i % w;
          const y = (i - x) / w;
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
          hasAny = true;
        }
      }
    }
  }
  if (!hasAny) return null;
  return { mask: out, width: w, height: h, bbox: [minX, minY, maxX - minX + 1, maxY - minY + 1] };
}

/** mask 中已点亮的像素数 */
export function maskArea(m: DecodedMask): number {
  let n = 0;
  for (let i = 0; i < m.mask.length; i++) if (m.mask[i]) n++;
  return n;
}

/** 新 mask 相对 union 是否带来明显新增像素（用于过滤 SAM 把同一岩点反复返回的情况） */
export function newPixelsAgainst(newM: DecodedMask, existing: DecodedMask | null): number {
  if (!existing) return maskArea(newM);
  const w = Math.min(newM.width, existing.width);
  const h = Math.min(newM.height, existing.height);
  let added = 0;
  for (let y = 0; y < h; y++) {
    const rowN = y * newM.width;
    const rowE = y * existing.width;
    for (let x = 0; x < w; x++) {
      if (newM.mask[rowN + x] && !existing.mask[rowE + x]) added++;
    }
  }
  return added;
}

/** 像素点是否落在 mask 内（容差为 0） */
export function maskContainsPoint(m: DecodedMask, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= m.width || y >= m.height) return false;
  return !!m.mask[y * m.width + x];
}

function boxBlurAlpha(src: Uint8Array, w: number, h: number, radius: number): Float32Array {
  const total = w * h;
  let buf = new Float32Array(total);
  for (let i = 0; i < total; i++) buf[i] = src[i];
  let tmp = new Float32Array(total);
  const r = Math.max(1, radius | 0);
  const win = 2 * r + 1;
  const inv = 1 / win;
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0;
      for (let x = -r; x <= r; x++) {
        const cx = x < 0 ? 0 : x >= w ? w - 1 : x;
        sum += buf[row + cx];
      }
      for (let x = 0; x < w; x++) {
        tmp[row + x] = sum * inv;
        const xs = x - r >= 0 ? x - r : 0;
        const xe = x + r + 1 < w ? x + r + 1 : w - 1;
        sum -= buf[row + xs];
        sum += buf[row + xe];
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let y = -r; y <= r; y++) {
        const cy = y < 0 ? 0 : y >= h ? h - 1 : y;
        sum += tmp[cy * w + x];
      }
      for (let y = 0; y < h; y++) {
        buf[y * w + x] = sum * inv;
        const ys = y - r >= 0 ? y - r : 0;
        const ye = y + r + 1 < h ? y + r + 1 : h - 1;
        sum -= tmp[ys * w + x];
        sum += tmp[ye * w + x];
      }
    }
  }
  return buf;
}

/** Chebyshev 半径 1 的二值膨胀（3×3 方邻域 OR） */
function dilateBinaryChebyshev1(inside: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (!inside[i]) continue;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        const r0 = ny * w;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          out[r0 + nx] = 1;
        }
      }
    }
  }
  return out;
}

function dilateBinaryChebyshevR(inside: Uint8Array, w: number, h: number, iterations: number): Uint8Array {
  const n = Math.max(0, iterations | 0);
  let cur = inside;
  for (let k = 0; k < n; k++) {
    cur = dilateBinaryChebyshev1(cur, w, h);
  }
  return cur;
}

/**
 * 黑色线路：在选区外缘画纯白描边（`dilated \ inside`），不改动选区内像素。
 * `iterations` 为 Chebyshev 1 膨胀次数，约等于外扩像素厚度。
 */
function paintBlackHoldWhiteStroke(
  pixels: Uint8ClampedArray,
  w: number,
  h: number,
  alphaComp: Float32Array,
  iterations: number
): void {
  const total = w * h;
  const inside = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    inside[i] = alphaComp[i] > 0.5 ? 1 : 0;
  }
  const dilated = dilateBinaryChebyshevR(inside, w, h, iterations);
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    if (dilated[i] && !inside[i]) {
      pixels[p] = 255;
      pixels[p + 1] = 255;
      pixels[p + 2] = 255;
      pixels[p + 3] = 255;
    }
  }
}

export type CompositeMaskOptions = {
  /** 与线路表单岩点色一致；`black` 时在选区外缘叠纯白描边 */
  holdsColor?: HoldsColor | null;
  /** 只输出选区周围的自动裁切区域；坐标相对 decoded mask。 */
  cropRect?: PixelCropRect | null;
};

function scaleCropRectToOutput(
  cropRect: PixelCropRect,
  sourceW: number,
  sourceH: number,
  outW: number,
  outH: number
): PixelCropRect {
  const x1 = Math.max(0, Math.min(outW - 1, Math.floor((cropRect.x / sourceW) * outW)));
  const y1 = Math.max(0, Math.min(outH - 1, Math.floor((cropRect.y / sourceH) * outH)));
  const x2 = Math.max(
    x1 + 1,
    Math.min(outW, Math.ceil(((cropRect.x + cropRect.width) / sourceW) * outW))
  );
  const y2 = Math.max(
    y1 + 1,
    Math.min(outH, Math.ceil(((cropRect.y + cropRect.height) / sourceH) * outH))
  );
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

function cropCanvas(
  source: HTMLCanvasElement,
  decoded: DecodedMask,
  cropRect: PixelCropRect
): HTMLCanvasElement | null {
  const scaled = scaleCropRectToOutput(
    cropRect,
    decoded.width,
    decoded.height,
    source.width,
    source.height
  );
  const cropped = document.createElement("canvas");
  cropped.width = scaled.width;
  cropped.height = scaled.height;
  const ctx = cropped.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(
    source,
    scaled.x,
    scaled.y,
    scaled.width,
    scaled.height,
    0,
    0,
    scaled.width,
    scaled.height
  );
  return cropped;
}

/**
 * 把低分辨率 mask（来自 SAM 会话，通常 ≤ 1536 长边）升采样到 `outW × outH`，
 * 并在升采样后的画布上做 `blur(featherPx)` 羽化，返回 `outW × outH` 的 RGBA alpha。
 *
 * - 升采样走浏览器 canvas 原生 bilinear，省去大型 typed array；
 * - `ctx.filter` 不可用时降级：先在 mask 分辨率上 boxBlur，再 drawImage 升采样
 *   （边缘略软但不会撑爆内存）。
 */
function buildFeatheredAlpha(
  maskFlat: Uint8Array,
  maskW: number,
  maskH: number,
  outW: number,
  outH: number,
  featherPx: number
): Uint8ClampedArray {
  const r = Math.max(1, Math.round(featherPx));
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = maskW;
  maskCanvas.height = maskH;
  const mctx = maskCanvas.getContext("2d");
  if (!mctx) {
    return new Uint8ClampedArray(outW * outH * 4);
  }
  const maskImage = mctx.createImageData(maskW, maskH);
  const md = maskImage.data;
  for (let i = 0, p = 0; i < maskFlat.length; i++, p += 4) {
    if (maskFlat[i]) {
      md[p] = 255;
      md[p + 1] = 255;
      md[p + 2] = 255;
      md[p + 3] = 255;
    } else {
      md[p + 3] = 0;
    }
  }
  mctx.putImageData(maskImage, 0, 0);

  const featherCanvas = document.createElement("canvas");
  featherCanvas.width = outW;
  featherCanvas.height = outH;
  const fctx = featherCanvas.getContext("2d");
  if (!fctx) {
    return new Uint8ClampedArray(outW * outH * 4);
  }
  fctx.imageSmoothingEnabled = true;
  fctx.imageSmoothingQuality = "high";

  if (typeof fctx.filter === "string") {
    fctx.filter = `blur(${r}px)`;
    fctx.drawImage(maskCanvas, 0, 0, outW, outH);
    fctx.filter = "none";
    return fctx.getImageData(0, 0, outW, outH).data;
  }

  const blurred = boxBlurAlpha(maskFlat, maskW, maskH, r);
  const lowAlpha = mctx.createImageData(maskW, maskH);
  const ld = lowAlpha.data;
  for (let i = 0, p = 0; i < blurred.length; i++, p += 4) {
    ld[p + 3] = Math.max(0, Math.min(255, Math.round(blurred[i] * 255)));
  }
  mctx.putImageData(lowAlpha, 0, 0);
  fctx.drawImage(maskCanvas, 0, 0, outW, outH);
  return fctx.getImageData(0, 0, outW, outH).data;
}

function loadImageAnonymous(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.addEventListener("load", () => resolve(image));
    image.addEventListener("error", () => reject(new Error("图片加载失败")));
    image.src = src;
  });
}

const __sourceCache = new Map<string, Promise<HTMLImageElement>>();
/** 同一 URL 的 anonymous 源图整页只解码一次，避免每次合成都付一次 18s 冷启动 */
export function loadAnonymousImageCached(src: string): Promise<HTMLImageElement> {
  let p = __sourceCache.get(src);
  if (!p) {
    p = loadImageAnonymous(src).catch((e) => {
      __sourceCache.delete(src);
      throw e;
    });
    __sourceCache.set(src, p);
  }
  return p;
}

/** 按 mask 坐标系中的裁切框导出无高亮原图。 */
export async function cropImageByMaskRectToBlob(
  wallImageSrc: string,
  decoded: DecodedMask,
  cropRect: PixelCropRect,
  signal?: AbortSignal
): Promise<Blob | null> {
  signal?.throwIfAborted();
  const source = await loadAnonymousImageCached(wallImageSrc);
  if (!source.naturalWidth || !source.naturalHeight) return null;
  signal?.throwIfAborted();

  const scaled = scaleCropRectToOutput(
    cropRect,
    decoded.width,
    decoded.height,
    source.naturalWidth,
    source.naturalHeight
  );
  const canvas = document.createElement("canvas");
  canvas.width = scaled.width;
  canvas.height = scaled.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    source,
    scaled.x,
    scaled.y,
    scaled.width,
    scaled.height,
    0,
    0,
    scaled.width,
    scaled.height
  );
  signal?.throwIfAborted();

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/webp", 0.92);
  });
}

/**
 * 把源图按其**原分辨率**铺到画布上，并把 SAM 返回的低分辨率 mask 升采样后羽化、
 * 与未选区暗化背景做混合。
 *
 * 旧实现里画布尺寸 = mask 尺寸（≤ SAM 1536），高分辨率源图会被强缩到这一档，
 * 是「主图糊」的根因。这里改为画布 = `source.naturalWidth/Height`，mask 由
 * `buildFeatheredAlpha` 走 canvas 原生 bilinear 升采样到同尺寸再羽化。
 */
function compositeDecodedToCanvas(
  source: HTMLImageElement,
  decoded: DecodedMask,
  opts?: CompositeMaskOptions | null
): HTMLCanvasElement | null {
  const outW = source.naturalWidth;
  const outH = source.naturalHeight;
  if (outW < 1 || outH < 1) return null;
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, outW, outH);
  const frame = ctx.getImageData(0, 0, outW, outH);
  const pixels = frame.data;
  const original = new Uint8ClampedArray(pixels);
  const darken = 0.55;
  // 羽化半径按源图长边算。原值 /480 在 2400 长边下是 5 px，叠加 mask 升采样后总过渡
  // 带 5–7 源像素，白色/浅色岩点的「亮→暗」落差很大（白色 255→bg 115，差 140），
  // 视觉上呈现成显著的软边光晕。这里收紧到 /720 ≈ 3 px，与下方 smoothstep 联动后
  // 总过渡带约 1.5–2 像素，既保住抗锯齿又消除「糊」感。
  const featherPx = Math.max(1, Math.round(Math.max(outW, outH) / 720));
  const featheredAlpha = buildFeatheredAlpha(
    decoded.mask,
    decoded.width,
    decoded.height,
    outW,
    outH,
    featherPx
  );

  // smoothstep(0.3, 0.7) 锐化 alpha 过渡：把 5–7 像素的渐变带压到 ~2 像素，
  // 同时仍保留亚像素 S 曲线，不会退化为台阶。
  const SMOOTH_LO = 0.3;
  const SMOOTH_HI = 0.7;
  const SMOOTH_INV = 1 / (SMOOTH_HI - SMOOTH_LO);

  const needBlackStroke = opts?.holdsColor === "black";
  const alphaComp = needBlackStroke ? new Float32Array(outW * outH) : null;

  for (let i = 0, p = 0; i < outW * outH; i++, p += 4) {
    const aRaw = featheredAlpha[p + 3] / 255;
    let a: number;
    if (aRaw <= SMOOTH_LO) {
      a = 0;
    } else if (aRaw >= SMOOTH_HI) {
      a = 1;
    } else {
      const t = (aRaw - SMOOTH_LO) * SMOOTH_INV;
      a = t * t * (3 - 2 * t);
    }
    if (alphaComp) alphaComp[i] = a;
    if (a >= 0.998) {
      pixels[p] = original[p];
      pixels[p + 1] = original[p + 1];
      pixels[p + 2] = original[p + 2];
      pixels[p + 3] = 255;
      continue;
    }
    if (a <= 0.002) {
      const luma = 0.2989 * original[p] + 0.587 * original[p + 1] + 0.114 * original[p + 2];
      const bgVal = luma * (1 - darken);
      pixels[p] = bgVal;
      pixels[p + 1] = bgVal;
      pixels[p + 2] = bgVal;
      pixels[p + 3] = 255;
      continue;
    }
    const luma = 0.2989 * original[p] + 0.587 * original[p + 1] + 0.114 * original[p + 2];
    const bgVal = luma * (1 - darken);
    pixels[p] = a * original[p] + (1 - a) * bgVal;
    pixels[p + 1] = a * original[p + 1] + (1 - a) * bgVal;
    pixels[p + 2] = a * original[p + 2] + (1 - a) * bgVal;
    pixels[p + 3] = 255;
  }

  if (needBlackStroke && alphaComp) {
    const long = Math.max(outW, outH);
    /** 描边厚度 ≈ Chebyshev 膨胀次数；2–4 在常见墙图分辨率下较清晰且不过粗 */
    const strokeIt = Math.max(2, Math.min(4, Math.round(long / 480)));
    paintBlackHoldWhiteStroke(pixels, outW, outH, alphaComp, strokeIt);
  }

  ctx.putImageData(frame, 0, 0);
  return opts?.cropRect ? cropCanvas(canvas, decoded, opts.cropRect) : canvas;
}

/**
 * 将墙图整体压暗为灰阶预览（与高亮合成里「未选中区域」观感一致），
 * 用于右侧「尚无选区」时的引导：与左侧彩色原图形成对比。
 */
export async function wallImageToGrayPreviewObjectUrl(
  wallImageSrc: string,
  signal?: AbortSignal
): Promise<string | null> {
  signal?.throwIfAborted();
  let source: HTMLImageElement;
  try {
    source = await loadAnonymousImageCached(wallImageSrc);
  } catch {
    return null;
  }
  if (!source.naturalWidth) return null;
  signal?.throwIfAborted();

  const w = source.naturalWidth;
  const h = source.naturalHeight;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, w, h);
  const frame = ctx.getImageData(0, 0, w, h);
  const pixels = frame.data;
  const darken = 0.55;
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    const luma = 0.2989 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2];
    const bgVal = luma * (1 - darken);
    pixels[p] = bgVal;
    pixels[p + 1] = bgVal;
    pixels[p + 2] = bgVal;
    pixels[p + 3] = 255;
  }
  ctx.putImageData(frame, 0, 0);
  signal?.throwIfAborted();

  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        resolve(null);
        return;
      }
      resolve(URL.createObjectURL(blob));
    }, "image/png");
  });
}

/** 把已解码的 union mask 与源图合成成 ObjectURL；失败返回 null */
export async function compositeDecodedMaskToObjectUrl(
  wallImageSrc: string,
  decoded: DecodedMask | null,
  signal?: AbortSignal,
  opts?: CompositeMaskOptions
): Promise<string | null> {
  if (!decoded) return null;
  signal?.throwIfAborted();

  let source: HTMLImageElement;
  try {
    source = await loadAnonymousImageCached(wallImageSrc);
  } catch {
    return null;
  }
  if (!source.naturalWidth) return null;
  signal?.throwIfAborted();

  const canvas = compositeDecodedToCanvas(source, decoded, opts);
  if (!canvas) return null;
  signal?.throwIfAborted();

  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        resolve(null);
        return;
      }
      resolve(URL.createObjectURL(blob));
    }, "image/png");
  });
}

/**
 * 同上，但产出 Blob，用于直接上传成线路主图（避免再访问服务端 /highlight）。
 *
 * 输出 WebP q=0.92：合成画布已是源图原分辨率（≤ 后端 MAIN_MAX_DIM = 2400），
 * 体积通常 ≤ 后端 MAIN_TARGET_BYTES = 1.5MB，落地后会走 backend 的「同质 WebP
 * passthrough」分支，避免再被 q=85 二次有损。
 */
export async function compositeDecodedMaskToBlob(
  wallImageSrc: string,
  decoded: DecodedMask | null,
  signal?: AbortSignal,
  opts?: CompositeMaskOptions
): Promise<Blob | null> {
  if (!decoded) return null;
  signal?.throwIfAborted();

  const source = await loadAnonymousImageCached(wallImageSrc);
  if (!source.naturalWidth) return null;
  signal?.throwIfAborted();

  const canvas = compositeDecodedToCanvas(source, decoded, opts);
  if (!canvas) return null;
  signal?.throwIfAborted();

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/webp", 0.92);
  });
}

/** 将选区 RLE 与墙图叠加为 PNG ObjectURL；失败（如跨域导致 canvas 污点）返回 null */
export async function compositeRleHighlightToObjectUrl(
  wallImageSrc: string,
  rle: RocksamMaskRle | null | undefined,
  signal?: AbortSignal,
  opts?: CompositeMaskOptions
): Promise<string | null> {
  const decoded = decodeCroppedRle(rle ?? null);
  return compositeDecodedMaskToObjectUrl(wallImageSrc, decoded, signal, opts);
}
