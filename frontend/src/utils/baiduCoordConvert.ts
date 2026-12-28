import { loadBaiduMap } from "./loadBaiduMap";

export interface Bd09Point {
  latitude: number;
  longitude: number;
}

/** 浏览器 GPS (WGS84) → 百度 BD09LL（客户端 Convertor，不占服务端 geoconv 配额）。 */
export async function wgs84ToBd09ll(
  ak: string,
  latitude: number,
  longitude: number
): Promise<Bd09Point | null> {
  if (!ak.trim()) return null;
  await loadBaiduMap(ak.trim());
  const BMap = window.BMap;
  if (!BMap?.Point) return null;

  const wgsPoint = new BMap.Point(longitude, latitude);
  const bd09 = await translateWgs84ToBd09(wgsPoint);
  if (!bd09) return null;

  return { latitude: bd09.lat, longitude: bd09.lng };
}

function translateWgs84ToBd09(
  point: { lng: number; lat: number }
): Promise<{ lng: number; lat: number } | null> {
  const BMap = window.BMap;
  const Convertor = (BMap as { Convertor?: new () => BMapConvertor }).Convertor;
  if (!Convertor) return Promise.resolve(null);

  return new Promise((resolve) => {
    const convertor = new Convertor();
    convertor.translate([point], 1, 5, (data) => {
      if (data.status !== 0 || !data.points?.length) {
        resolve(null);
        return;
      }
      const p = data.points[0];
      resolve({ lng: p.lng, lat: p.lat });
    });
  });
}

interface BMapConvertor {
  translate: (
    points: { lng: number; lat: number }[],
    from: number,
    to: number,
    callback: (data: { status: number; points: { lng: number; lat: number }[] }) => void
  ) => void;
}
