import {
  CHINA_MAP_HEIGHT,
  CHINA_MAP_WIDTH,
  projectWgs84ToSvg,
  provinceFillColor,
} from "./chinaMapProjection";

export interface MapBBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface MapRegionFeature {
  name: string;
  adcode: number;
  level: string;
  parentAdcode?: number;
  paths: string[];
  labelX: number;
  labelY: number;
  bbox: MapBBox;
}

interface GeoJsonFeature {
  type: "Feature";
  properties: {
    name?: string;
    adcode?: number;
    level?: string;
    parent?: { adcode?: number };
    center?: [number, number];
    centroid?: [number, number];
  };
  geometry: {
    type: "Polygon" | "MultiPolygon";
    coordinates: number[][][] | number[][][][];
  };
}

interface GeoJsonRoot {
  features: GeoJsonFeature[];
}

const GEO_REGION_URL =
  "https://geo.datav.aliyun.com/areas_v3/bound";

/** 直辖市：省级 adcode 的 _full 直接含区县 */
export const MUNICIPALITY_ADCODES = new Set([110000, 120000, 310000, 500000]);

/** 省级 _full 直接含下级区县（直辖市 + 港澳 + 台湾），无中间「市」层级 */
export const PROVINCE_DIRECT_DISTRICT_ADCODES = new Set([
  ...MUNICIPALITY_ADCODES,
  710000, // 台湾省 → 县/市
  810000, // 香港 → 区
  820000, // 澳门 → 堂区
]);

/** 台湾下级的 level（县级市/县），与 mainland 的 city 区分，避免误触发市级的 _full 请求 */
export const TAIWAN_PROVINCE_ADCODE = 710000;

const regionCache = new Map<number, MapRegionFeature[]>();

function emptyBbox(): MapBBox {
  return {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  };
}

function expandBbox(bbox: MapBBox, x: number, y: number): void {
  bbox.minX = Math.min(bbox.minX, x);
  bbox.minY = Math.min(bbox.minY, y);
  bbox.maxX = Math.max(bbox.maxX, x);
  bbox.maxY = Math.max(bbox.maxY, y);
}

function ringToPath(ring: number[][], bbox: MapBBox): string {
  if (ring.length === 0) return "";
  const parts: string[] = [];
  for (let i = 0; i < ring.length; i++) {
    const lon = ring[i][0];
    const lat = ring[i][1];
    const { x, y } = projectWgs84ToSvg(lon, lat);
    expandBbox(bbox, x, y);
    parts.push(`${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return `${parts.join(" ")} Z`;
}

function geometryToPaths(
  geometry: GeoJsonFeature["geometry"],
  bbox: MapBBox
): string[] {
  if (geometry.type === "Polygon") {
    const rings = geometry.coordinates as number[][][];
    const d = rings.map((ring) => ringToPath(ring, bbox)).join(" ");
    return d ? [d] : [];
  }
  const polys = geometry.coordinates as number[][][][];
  const out: string[] = [];
  for (const poly of polys) {
    const d = poly.map((ring) => ringToPath(ring, bbox)).join(" ");
    if (d) out.push(d);
  }
  return out;
}

function featureToRegion(feature: GeoJsonFeature): MapRegionFeature | null {
  const name = feature.properties.name?.trim();
  if (!name) return null;
  const bbox = emptyBbox();
  const paths = geometryToPaths(feature.geometry, bbox);
  if (paths.length === 0 || !Number.isFinite(bbox.minX)) return null;
  const labelLonLat =
    feature.properties.centroid ?? feature.properties.center ?? null;
  const label = labelLonLat
    ? projectWgs84ToSvg(labelLonLat[0], labelLonLat[1])
    : {
        x: (bbox.minX + bbox.maxX) / 2,
        y: (bbox.minY + bbox.maxY) / 2,
      };
  return {
    name,
    adcode: feature.properties.adcode ?? 0,
    level: feature.properties.level ?? "unknown",
    parentAdcode: feature.properties.parent?.adcode,
    paths,
    labelX: label.x,
    labelY: label.y,
    bbox,
  };
}

function parseGeoJsonRoot(data: GeoJsonRoot): MapRegionFeature[] {
  const out: MapRegionFeature[] = [];
  for (const feature of data.features) {
    const region = featureToRegion(feature);
    if (region) out.push(region);
  }
  return out;
}

export function bboxIntersects(a: MapBBox, b: MapBBox): boolean {
  return !(
    a.maxX < b.minX ||
    a.minX > b.maxX ||
    a.maxY < b.minY ||
    a.minY > b.maxY
  );
}

export function expandViewport(viewport: MapBBox, ratio: number): MapBBox {
  const w = viewport.maxX - viewport.minX;
  const h = viewport.maxY - viewport.minY;
  const padX = w * ratio;
  const padY = h * ratio;
  return {
    minX: viewport.minX - padX,
    minY: viewport.minY - padY,
    maxX: viewport.maxX + padX,
    maxY: viewport.maxY + padY,
  };
}

export async function loadChinaProvinceFeatures(): Promise<MapRegionFeature[]> {
  const res = await fetch("/geo/china-provinces.json");
  const data = res.ok && res.headers.get("content-type")?.includes("json")
    ? (await res.json()) as GeoJsonRoot
    : (await loadRegionFeatures(100000));
  if (Array.isArray(data)) return data.filter((f) => f.adcode !== 100000);
  return parseGeoJsonRoot(data).filter((f) => f.adcode !== 100000);
}

export async function loadRegionFeatures(adcode: number): Promise<MapRegionFeature[]> {
  const cached = regionCache.get(adcode);
  if (cached) return cached;

  const localRes = await fetch(`/api/geo/regions/${adcode}`);
  if (localRes.ok) {
    const data = (await localRes.json()) as GeoJsonRoot;
    const parsed = parseGeoJsonRoot(data);
    regionCache.set(adcode, parsed);
    return parsed;
  }

  const remoteRes = await fetch(`${GEO_REGION_URL}/${adcode}_full.json`);
  if (!remoteRes.ok) {
    throw new Error(`无法加载区域 ${adcode}`);
  }
  const data = (await remoteRes.json()) as GeoJsonRoot;
  const parsed = parseGeoJsonRoot(data);
  regionCache.set(adcode, parsed);
  return parsed;
}

export function regionLabelText(name: string, level: string): string {
  if (level === "province") {
    return name.replace(/(省|市|自治区|特别行政区|壮族|回族|维吾尔)/g, "");
  }
  if (level === "city") {
    return name.replace(/市$/, "");
  }
  if (level === "county") {
    return name.replace(/(县|市)$/, "");
  }
  return name.replace(/(区|县|市)$/, "");
}

export function regionFillColor(feature: MapRegionFeature): string {
  if (feature.level === "province") return provinceFillColor(feature.name);
  let hash = 0;
  const key = `${feature.adcode}-${feature.name}`;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  const hue = hash % 360;
  const lightness = feature.level === "city" ? 84 : 87;
  return `hsl(${hue} 48% ${lightness}%)`;
}

export type { MapRegionFeature as ChinaProvinceFeature };
