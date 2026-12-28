import {
  HOLDS_COLORS,
  type HoldsColor,
} from "../types";

/** 与当前分割会话中选中的岩点列表对齐的颜色采样队列（追加 / 按下标移除 / 清空）。 */
export type HoldColorSampleOp =
  | { kind: "reset" }
  | { kind: "append"; rgb: [number, number, number] }
  | { kind: "removeAt"; index: number };

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

const BLACK_REF_RGB = hexToRgb("#0f172a");

/** sRGB 0–255 → H°∈[0,360), S∈[0,1], V∈[0,1] */
export function rgbToHsv(
  r: number,
  g: number,
  b: number
): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 1e-8) {
    if (max === rn) {
      h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    } else if (max === gn) {
      h = ((bn - rn) / d + 2) * 60;
    } else {
      h = ((rn - gn) / d + 4) * 60;
    }
  }
  if (h < 0) h += 360;
  if (h >= 360) h %= 360;
  const s = max <= 1e-8 ? 0 : d / max;
  return { h, s, v: max };
}

/** 圆周色相差（度），取值 [0, 180] */
export function circularHueDistanceDeg(a: number, b: number): number {
  let d = Math.abs(a - b) % 360;
  if (d > 180) d = 360 - d;
  return d;
}

/**
 * 离散角度的圆上中位数：在样本角度中取使「到各点的圆周距离之和」最小的角度。
 * （候选仅为样本值，O(n²)，n 为点击次数量级足够小。）
 */
export function circularMedianHueDeg(hues: number[]): number {
  if (hues.length === 0) return 0;
  if (hues.length === 1) return hues[0]!;
  const candidates = [...hues];
  let bestH = candidates[0]!;
  let bestSum = Infinity;
  for (const c of candidates) {
    let sum = 0;
    for (const hi of hues) {
      sum += circularHueDistanceDeg(c, hi);
    }
    if (sum < bestSum - 1e-9) {
      bestSum = sum;
      bestH = c;
    } else if (Math.abs(sum - bestSum) <= 1e-9) {
      if (c < bestH) bestH = c;
    }
  }
  return bestH;
}

function median1(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function linearRgbLum01(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/** 低饱和：黑 / 白 / 灰（与艳色分路） */
function classifyAchromaticFromMedians(medV: number, medLum: number): HoldsColor {
  if (medV < 0.2 || medLum < 0.13) return "black";
  if (medV > 0.9 && medLum > 0.9) return "white";
  return "gray";
}

/** 中高饱和：色相中心（度）。绿区收窄；原大段蓝拆为浅蓝 / 深蓝（「蓝」枚举仍保留供手选与旧数据，自动推断不占中心）。 */
const CHROMATIC_HUE_CENTERS: { color: HoldsColor; centerDeg: number }[] = [
  { color: "red", centerDeg: 0 },
  { color: "orange", centerDeg: 28 },
  { color: "yellow", centerDeg: 52 },
  { color: "green", centerDeg: 102 },
  { color: "light_blue", centerDeg: 168 },
  { color: "dark_blue", centerDeg: 225 },
  { color: "purple", centerDeg: 278 },
  { color: "pink", centerDeg: 330 },
];

function nearestChromaticByHueDeg(hDeg: number): HoldsColor {
  let best: HoldsColor = "red";
  let bestD = Infinity;
  for (const { color, centerDeg } of CHROMATIC_HUE_CENTERS) {
    const d = circularHueDistanceDeg(hDeg, centerDeg);
    if (d < bestD - 1e-9) {
      bestD = d;
      best = color;
    } else if (Math.abs(d - bestD) <= 1e-9) {
      const ord = HOLDS_COLORS.indexOf(color);
      const bo = HOLDS_COLORS.indexOf(best);
      if (ord < bo) best = color;
    }
  }
  return best;
}

type PerSample = {
  rgb: [number, number, number];
  h: number;
  s: number;
  v: number;
  lum01: number;
};

function perSampleStats(rgb: [number, number, number]): PerSample {
  const { h, s, v } = rgbToHsv(rgb[0], rgb[1], rgb[2]);
  return {
    rgb,
    h,
    s,
    v,
    lum01: linearRgbLum01(rgb[0], rgb[1], rgb[2]),
  };
}

/**
 * 综合多次点击采样 RGB：低饱和走黑白灰；否则对可靠样本的 H 做圆中位数，再按色相圆周距离归类艳色。
 */
export function classifyHoldColorFromRgbSamples(
  samples: [number, number, number][]
): HoldsColor {
  if (samples.length === 0) return HOLDS_COLORS[0];
  const stats = samples.map(perSampleStats);
  const sMed = median1(stats.map((t) => t.s));
  const vMed = median1(stats.map((t) => t.v));
  const lumMed = median1(stats.map((t) => t.lum01));

  const S_STRONG = 0.09;
  const huesStrong = stats.filter((t) => t.s >= S_STRONG).map((t) => t.h);
  const half = Math.ceil(samples.length / 2);
  const strongEnough =
    huesStrong.length >= Math.max(2, half) ||
    (samples.length === 1 && huesStrong.length >= 1);
  const useChromatic = sMed >= 0.14 || strongEnough;

  if (!useChromatic) {
    return classifyAchromaticFromMedians(vMed, lumMed);
  }

  const hPool =
    huesStrong.length > 0 ? huesStrong : stats.map((t) => t.h);
  const hStar = circularMedianHueDeg(hPool);
  return nearestChromaticByHueDeg(hStar);
}

/** 与调色板逻辑一致：单点 RGB 等价于单样本综合判定 */
export function nearestHoldsColor(rgb: [number, number, number]): HoldsColor {
  return classifyHoldColorFromRgbSamples([rgb]);
}

/**
 * 高亮合成图常见：大面积黑化背景 + 少量彩色岩点/描边。
 * 判定为背景黑（需排除后再统计岩点色）。
 */
export function isBlackishBackgroundPixel(r: number, g: number, b: number): boolean {
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  const maxc = Math.max(r, g, b);
  const minc = Math.min(r, g, b);
  const chroma = maxc - minc;
  if (lum <= 40) return true;
  if (maxc <= 52 && lum <= 72) return true;
  if (chroma < 22 && lum <= 58) return true;
  return false;
}

/** 多像素 RGB 的中位数（逐通道），抗单点噪点、接缝上的异常暗点 */
function medianRgb(samples: [number, number, number][]): [number, number, number] {
  return [
    median1(samples.map((p) => p[0])),
    median1(samples.map((p) => p[1])),
    median1(samples.map((p) => p[2])),
  ];
}

function meanRgb(samples: [number, number, number][]): [number, number, number] {
  if (samples.length === 0) return [0, 0, 0];
  let r = 0;
  let g = 0;
  let b = 0;
  for (const p of samples) {
    r += p[0];
    g += p[1];
    b += p[2];
  }
  const n = samples.length;
  return [r / n, g / n, b / n];
}

/**
 * 在参考墙图 `<img>` 上按与分割会话一致的逻辑坐标采样 RGB（首次点击岩点时用）。
 * logic 坐标系为 session.width × session.height，与 `imageClickToPixel` 输出一致。
 *
 * 以点击为中心取一小块邻域（尺寸随图自适应），优先排除“黑化背景/缝隙”像素后取中位数；
 * 若邻域整体被判为背景色（如深色岩点），则退回对整块邻域取中位数，避免误当成纯黑。
 */
export function sampleHoldRgbFromRefImage(
  img: HTMLImageElement,
  logicX: number,
  logicY: number,
  logicW: number,
  logicH: number
): [number, number, number] | null {
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  if (!nw || !nh || logicW < 1 || logicH < 1) return null;
  const cx = Math.max(
    0,
    Math.min(nw - 1, Math.floor(((logicX + 0.5) * nw) / logicW))
  );
  const cy = Math.max(
    0,
    Math.min(nh - 1, Math.floor(((logicY + 0.5) * nh) / logicH))
  );

  const radius = Math.max(3, Math.min(14, Math.round(Math.min(nw, nh) * 0.018)));
  const sx = Math.max(0, cx - radius);
  const sy = Math.max(0, cy - radius);
  const ex = Math.min(nw - 1, cx + radius);
  const ey = Math.min(nh - 1, cy + radius);
  const sw = ex - sx + 1;
  const sh = ey - sy + 1;

  const canvas = document.createElement("canvas");
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  try {
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  } catch {
    return null;
  }
  const data = ctx.getImageData(0, 0, sw, sh).data;
  const all: [number, number, number][] = [];
  const nonBlackish: [number, number, number][] = [];
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const p: [number, number, number] = [r, g, b];
    all.push(p);
    if (!isBlackishBackgroundPixel(r, g, b)) nonBlackish.push(p);
  }

  const minColored = Math.max(4, Math.ceil(all.length * 0.12));
  if (nonBlackish.length >= minColored) {
    return medianRgb(nonBlackish);
  }
  if (nonBlackish.length >= 2) {
    return medianRgb(nonBlackish);
  }
  if (nonBlackish.length === 1) {
    return nonBlackish[0]!;
  }
  if (all.length >= 3) {
    return medianRgb(all);
  }
  return all.length > 0 ? meanRgb(all) : null;
}

/**
 * 从最终主图采样：忽略黑化背景像素；若无足够非黑像素则视为黑色岩点。
 */
export async function averageRgbFromHighlightImagePreferNonBlack(
  url: string
): Promise<[number, number, number]> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const nw = img.naturalWidth;
      const nh = img.naturalHeight;
      if (!nw || !nh) {
        reject(new Error("无效图片尺寸"));
        return;
      }
      const maxW = 220;
      const w = Math.min(maxW, nw);
      const h = Math.floor((nh * w) / nw);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("canvas"));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let nNonBlack = 0;
      let nOpaque = 0;
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        if (a < 24) continue;
        nOpaque++;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        if (isBlackishBackgroundPixel(r, g, b)) continue;
        sumR += r;
        sumG += g;
        sumB += b;
        nNonBlack++;
      }
      const minPixels = Math.max(8, Math.ceil(nOpaque * 0.002));
      if (nNonBlack < minPixels || nNonBlack === 0) {
        resolve(BLACK_REF_RGB);
        return;
      }
      resolve([sumR / nNonBlack, sumG / nNonBlack, sumB / nNonBlack]);
    };
    img.onerror = () => reject(new Error("图片加载失败"));
    img.src = url;
  });
}

/** 保留旧名：整图平均（易被黑底拉偏，仅备用） */
export async function averageRgbFromImageUrl(
  url: string
): Promise<[number, number, number]> {
  return averageRgbFromHighlightImagePreferNonBlack(url);
}

/**
 * 推断岩点颜色：优先使用多次正样本点击的邻域 RGB 综合判定；否则从主图推断（排除黑底）。
 */
export async function guessHoldsColorFromImageUrl(
  url: string,
  clickRgbSamples?: [number, number, number][] | null
): Promise<HoldsColor> {
  if (clickRgbSamples && clickRgbSamples.length > 0) {
    const cleaned = clickRgbSamples.filter(
      (tri) =>
        tri.length === 3 &&
        tri.every((x) => typeof x === "number" && !Number.isNaN(x))
    ) as [number, number, number][];
    if (cleaned.length > 0) {
      return classifyHoldColorFromRgbSamples(cleaned);
    }
  }
  const rgb = await averageRgbFromHighlightImagePreferNonBlack(url);
  return classifyHoldColorFromRgbSamples([rgb]);
}
