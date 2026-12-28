/** 中国范围经纬度 → SVG 平面坐标（离线矢量底图）。 */

export const CHINA_MAP_WIDTH = 1100;
export const CHINA_MAP_HEIGHT = 900;

const MIN_LON = 73;
const MAX_LON = 136;
const MIN_LAT = 17;
const MAX_LAT = 54;

export function projectWgs84ToSvg(
  longitude: number,
  latitude: number,
  width = CHINA_MAP_WIDTH,
  height = CHINA_MAP_HEIGHT
): { x: number; y: number } {
  const x = ((longitude - MIN_LON) / (MAX_LON - MIN_LON)) * width;
  const y = ((MAX_LAT - latitude) / (MAX_LAT - MIN_LAT)) * height;
  return { x, y };
}

/** 全国投影约 0.21 SVG 地图像素 / 地面公里（与岩馆地图标注经验值一致）。 */
export const CHINA_MAP_SVG_PX_PER_KM = 0.21;

export function screenPixelsPerKm(mapScale: number): number {
  return CHINA_MAP_SVG_PX_PER_KM * Math.max(0.6, mapScale);
}

const NICE_SCALE_DISTANCES_KM = [
  0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500,
  1000,
] as const;

function formatScaleDistanceLabel(distanceKm: number): string {
  if (distanceKm >= 1) {
    const rounded = Number.isInteger(distanceKm)
      ? distanceKm
      : Number(distanceKm.toFixed(1));
    return `${rounded} km`;
  }
  const meters = Math.round(distanceKm * 1000);
  return `${meters} m`;
}

/** 根据当前缩放计算比例尺线段宽度（屏像素）与标注文案。 */
export function computeMapScaleBar(
  mapScale: number,
  targetBarPx = 96
): { barPx: number; label: string } {
  const pxPerKm = screenPixelsPerKm(mapScale);
  if (pxPerKm <= 0) {
    return { barPx: 48, label: "1 km" };
  }
  const rawKm = targetBarPx / pxPerKm;
  const distanceKm =
    NICE_SCALE_DISTANCES_KM.find((d) => d >= rawKm * 0.85) ??
    NICE_SCALE_DISTANCES_KM[NICE_SCALE_DISTANCES_KM.length - 1];
  return {
    barPx: distanceKm * pxPerKm,
    label: formatScaleDistanceLabel(distanceKm),
  };
}

/** 使比例尺标注约为 distanceKm（如 10 → 「10 km」）时所需的地图 scale。 */
export function mapScaleForDistanceBarKm(
  distanceKm: number,
  targetBarPx = 96
): number {
  if (distanceKm <= 0) return 1.15;
  return targetBarPx / (distanceKm * CHINA_MAP_SVG_PX_PER_KM);
}

export function provinceFillColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  const hue = hash % 360;
  return `hsl(${hue} 42% 88%)`;
}
