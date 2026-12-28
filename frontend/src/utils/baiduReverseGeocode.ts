import { loadBaiduMap } from "./loadBaiduMap";
import { wgs84ToBd09ll } from "./baiduCoordConvert";
import type { ApiCoordType } from "./geo";

export interface ResolvedPlaceLabel {
  /** 填入搜索框的短地名 */
  keyword: string;
  /** 与手动选点一致的完整展示文案 */
  label: string;
}

/** GPS 坐标 → 百度逆地理，得到可读地名。bd09ll 时跳过二次 Convertor。 */
export async function resolvePlaceLabelFromGps(
  ak: string,
  latitude: number,
  longitude: number,
  coordType: ApiCoordType = "wgs84"
): Promise<ResolvedPlaceLabel | null> {
  if (!ak.trim()) return null;
  await loadBaiduMap(ak.trim());
  const BMap = window.BMap;
  if (!BMap?.Point) return null;

  if (coordType === "bd09ll") {
    return reverseGeocodeBd09Point({ lng: longitude, lat: latitude });
  }

  const bd09 = await wgs84ToBd09ll(ak, latitude, longitude);
  if (!bd09) return null;

  return reverseGeocodeBd09Point({
    lng: bd09.longitude,
    lat: bd09.latitude,
  });
}

interface GeocoderResult {
  address?: string;
  surroundingPois?: Array<{ title?: string; address?: string }>;
  addressComponents?: {
    province?: string;
    city?: string;
    district?: string;
    street?: string;
    streetNumber?: string;
  };
}

function reverseGeocodeBd09Point(point: {
  lng: number;
  lat: number;
}): Promise<ResolvedPlaceLabel | null> {
  const BMap = window.BMap;
  const Geocoder = (BMap as { Geocoder?: new () => BMapGeocoder }).Geocoder;
  if (!Geocoder || !BMap?.Point) return Promise.resolve(null);

  return new Promise((resolve) => {
    const geocoder = new Geocoder();
    geocoder.getLocation(
      new BMap.Point(point.lng, point.lat),
      (rs) => {
        if (!rs) {
          resolve(null);
          return;
        }
        const parsed = formatGeocoderResult(rs);
        resolve(parsed);
      },
      { poiRadius: 200, numPois: 1 }
    );
  });
}

interface BMapGeocoder {
  getLocation: (
    point: { lng: number; lat: number },
    callback: (result: GeocoderResult | null) => void,
    options?: { poiRadius?: number; numPois?: number }
  ) => void;
}

function formatGeocoderResult(rs: GeocoderResult): ResolvedPlaceLabel | null {
  const poi = rs.surroundingPois?.[0];
  const title =
    (poi?.title || "").trim() ||
    [rs.addressComponents?.street, rs.addressComponents?.streetNumber]
      .filter(Boolean)
      .join("") ||
    rs.addressComponents?.district ||
    "";
  const address =
    (rs.address || "").trim() ||
    [
      rs.addressComponents?.city,
      rs.addressComponents?.district,
      rs.addressComponents?.street,
      rs.addressComponents?.streetNumber,
    ]
      .filter(Boolean)
      .join("");

  const keyword = title || address;
  if (!keyword) return null;

  const label = address && title && address !== title ? `${title} · ${address}` : keyword;
  return { keyword, label };
}
