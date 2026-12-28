/** BD09 / GCJ02 / WGS84 互转（纯算法，无百度 API，供离线地图使用）。 */

const PI = Math.PI;
const A = 6378245.0;
const EE = 0.006693421622965943;

function outOfChina(lat: number, lon: number): boolean {
  return lon < 72.004 || lon > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x: number, y: number): number {
  let ret =
    -100.0 +
    2.0 * x +
    3.0 * y +
    0.2 * y * y +
    0.1 * x * y +
    0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLon(x: number, y: number): number {
  let ret =
    300.0 +
    x +
    2.0 * y +
    0.1 * x * x +
    0.1 * x * y +
    0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

export function wgs84ToGcj02(lat: number, lon: number): { latitude: number; longitude: number } {
  if (outOfChina(lat, lon)) return { latitude: lat, longitude: lon };
  let dLat = transformLat(lon - 105.0, lat - 35.0);
  let dLon = transformLon(lon - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLon = (dLon * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return { latitude: lat + dLat, longitude: lon + dLon };
}

export function gcj02ToWgs84(lat: number, lon: number): { latitude: number; longitude: number } {
  if (outOfChina(lat, lon)) return { latitude: lat, longitude: lon };
  const g = wgs84ToGcj02(lat, lon);
  return { latitude: lat * 2 - g.latitude, longitude: lon * 2 - g.longitude };
}

export function bd09llToGcj02(lat: number, lon: number): { latitude: number; longitude: number } {
  const x = lon - 0.0065;
  const y = lat - 0.006;
  const z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * PI * 3000.0 / 180.0);
  const theta = Math.atan2(y, x) - 0.000003 * Math.cos(x * PI * 3000.0 / 180.0);
  return { latitude: z * Math.sin(theta), longitude: z * Math.cos(theta) };
}

export function bd09llToWgs84(lat: number, lon: number): { latitude: number; longitude: number } {
  const gcj = bd09llToGcj02(lat, lon);
  return gcj02ToWgs84(gcj.latitude, gcj.longitude);
}

/** 统一为 WGS84，供离线 SVG 地图投影。 */
export function toWgs84ForMap(
  lat: number,
  lon: number,
  coordType: "wgs84" | "bd09ll"
): { latitude: number; longitude: number } {
  if (coordType === "wgs84") return { latitude: lat, longitude: lon };
  return bd09llToWgs84(lat, lon);
}
