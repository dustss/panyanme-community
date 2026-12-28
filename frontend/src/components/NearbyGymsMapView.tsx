import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { TransformComponent, TransformWrapper, type ReactZoomPanPinchRef } from "react-zoom-pan-pinch";
import { getUserGymVisits } from "../api/checkins";
import { listAllGymMapPins } from "../api/gyms";
import { listFavoriteGyms } from "../api/growth";
import { useAuth } from "../auth/AuthContext";
import { GymMapPinActionSheet } from "./GymMapPinActionSheet";
import { GymViewModeToggle, type GymViewMode } from "./GymViewModeToggle";
import { useChinaMapDetailLayers } from "../hooks/useChinaMapDetailLayers";
import {
  bboxIntersects,
  expandViewport,
  loadChinaProvinceFeatures,
  regionFillColor,
  regionLabelText,
  TAIWAN_PROVINCE_ADCODE,
  type MapBBox,
  type MapRegionFeature,
} from "../utils/chinaMapGeo";
import {
  CHINA_MAP_HEIGHT,
  CHINA_MAP_WIDTH,
  mapScaleForDistanceBarKm,
  projectWgs84ToSvg,
} from "../utils/chinaMapProjection";
import {
  ensureCachedUserPositionForApi,
  readCachedUserPosition,
  readCachedUserPositionForApi,
  requestUserPositionForApi,
} from "../utils/geo";
import { gymMapPinToNavigable, openGymNavigation } from "../utils/gymNavigation";
import { resolveBaiduMapAk } from "../utils/resolveBaiduMapAk";
import { toWgs84ForMap } from "../utils/geoCoordConvert";
import {
  clearGymsMapViewport,
  writeGymsMapViewport,
} from "../utils/gymsMapViewport";
import type { GymMapPin } from "../types";

const USER_OPEN_SCALE_BAR_KM = 10;
const USER_FOCUS_SCALE = mapScaleForDistanceBarKm(USER_OPEN_SCALE_BAR_KM);
/** 全国投影约 0.21 SVG px/km；scale≈70 时 1km 间距约 15 屏像素，可分清相邻岩馆 */
const MAX_MAP_SCALE = 240;
const CLUSTER_MAX_SCALE = 5.2;
const LABEL_MIN_SCALE = 12;
const REGION_LABEL_MIN_GAP_PX = 42;
const REGION_OUTLINE_STROKE = 0.35;
const REGION_FILL_STROKE = 0.25;
/** react-zoom-pan-pinch 默认参考 step=5；此前 0.35 仅约 7% 灵敏度 */
const MAP_PINCH_STEP = 10;
const MAP_WHEEL_STEP = 0.4;
const MAP_BUTTON_ZOOM_STEP = 1.4;

export interface GymMapUserPlace {
  lat: number;
  lon: number;
  coordType: "wgs84" | "bd09ll";
}

interface Props {
  ak?: string;
  shell?: boolean;
  viewMode: GymViewMode;
  onViewModeChange: (mode: GymViewMode) => void;
  userPlace: GymMapUserPlace | null;
  onRecenter: () => void;
  locating?: boolean;
  locError?: string | null;
  isLoggedIn: boolean;
  loginHref: string;
}

const GYM_MAP_PIN_COLOR_DEFAULT = "#c2410c";
const GYM_MAP_PIN_COLOR_DEFAULT_SELECTED = "#9a3412";
const GYM_MAP_PIN_COLOR_CHECKED_IN = "#eab308";
const GYM_MAP_PIN_COLOR_CHECKED_IN_SELECTED = "#ca8a04";
const GYM_MAP_PIN_COLOR_FOLLOWED = "#ec4899";
const GYM_MAP_PIN_COLOR_FOLLOWED_SELECTED = "#db2777";

const GYM_MAP_NAME_STRIP_RE = /攀岩俱乐部|攀岩馆|攀岩/g;

function resolveGymMapPinColor(
  gymId: string,
  isSelected: boolean,
  followedGymIds: Set<string>,
  checkedInGymIds: Set<string>
): string {
  if (followedGymIds.has(gymId)) {
    return isSelected ? GYM_MAP_PIN_COLOR_FOLLOWED_SELECTED : GYM_MAP_PIN_COLOR_FOLLOWED;
  }
  if (checkedInGymIds.has(gymId)) {
    return isSelected ? GYM_MAP_PIN_COLOR_CHECKED_IN_SELECTED : GYM_MAP_PIN_COLOR_CHECKED_IN;
  }
  return isSelected ? GYM_MAP_PIN_COLOR_DEFAULT_SELECTED : GYM_MAP_PIN_COLOR_DEFAULT;
}

/** 地图标签：去掉冗余「攀岩*」字样，保留馆名有效信息 */
function gymMapDisplayName(name: string): string {
  let s = name.trim().replace(GYM_MAP_NAME_STRIP_RE, "");
  s = s
    .replace(/[（(]\s*[）)]/g, "")
    .replace(/[（(]\s*$/g, "")
    .replace(/^\s*[）)]/g, "")
    .replace(/[·•|｜、，,]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  return s || name.trim();
}

function gymMapLabelText(name: string): string {
  const trimmed = gymMapDisplayName(name);
  if (trimmed.length <= 16) return trimmed;
  return `${trimmed.slice(0, 15)}…`;
}

interface GymLabelPlacement {
  labelX: number;
  labelY: number;
  textAnchor: "start" | "end" | "middle";
}

interface LabelSlot {
  ox: number;
  oy: number;
  textAnchor: "start" | "end" | "middle";
}

const GYM_LABEL_SLOTS: LabelSlot[] = [
  { ox: 1.15, oy: -0.35, textAnchor: "start" },
  { ox: -1.15, oy: -0.35, textAnchor: "end" },
  { ox: 0.12, oy: 1.15, textAnchor: "start" },
  { ox: 0.12, oy: -1.45, textAnchor: "start" },
  { ox: 1.15, oy: 1.05, textAnchor: "start" },
  { ox: -1.15, oy: 1.05, textAnchor: "end" },
];

function estimateLabelWidthPx(text: string, fontSizePx: number): number {
  return Math.min(132, Math.max(20, text.length * fontSizePx * 0.92));
}

function labelRectFromAnchor(
  anchorX: number,
  anchorY: number,
  width: number,
  textAnchor: GymLabelPlacement["textAnchor"]
): ScreenRect {
  const left =
    textAnchor === "end"
      ? anchorX - width
      : textAnchor === "middle"
        ? anchorX - width / 2
        : anchorX;
  return {
    left,
    top: anchorY - 13,
    right: left + width,
    bottom: anchorY + 4,
  };
}

function circleOverlapsRect(cx: number, cy: number, r: number, rect: ScreenRect): boolean {
  const closestX = clamp(cx, rect.left, rect.right);
  const closestY = clamp(cy, rect.top, rect.bottom);
  const dx = cx - closestX;
  const dy = cy - closestY;
  return dx * dx + dy * dy < r * r;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** 标记尺寸：随地图缩放变大/变小（地图坐标），并限制在合理屏像素范围 */
function scaledMarkerRadii(mapScale: number) {
  const scale = Math.max(0.6, mapScale);
  const toMap = (screenPx: number) => screenPx / scale;

  const bodyScreen = clamp(5, 22, 5 + mapScale * 0.075);
  const ringScreen = clamp(8, 32, 7 + mapScale * 0.11);
  const crossScreen = clamp(6, 20, 5 + mapScale * 0.055);
  const centerScreen = clamp(2.5, 5, 2 + mapScale * 0.012);

  return {
    body: toMap(bodyScreen),
    ring: toMap(ringScreen),
    cross: toMap(crossScreen),
    center: toMap(centerScreen),
    stroke: toMap(1.25),
    labelFont: toMap(clamp(9, 13, 9 + mapScale * 0.012)),
  };
}

function renderMapPinMarker(
  x: number,
  y: number,
  color: string,
  mapScale: number,
  opts?: { emphasis?: boolean }
) {
  const m = scaledMarkerRadii(mapScale);
  const crossOpacity = opts?.emphasis ? 0.7 : 0.5;
  const ringOpacity = opts?.emphasis ? 0.45 : 0.32;
  return (
    <>
      <line
        x1={x - m.cross}
        y1={y}
        x2={x + m.cross}
        y2={y}
        stroke={color}
        strokeWidth={m.stroke}
        strokeLinecap="round"
        opacity={crossOpacity}
      />
      <line
        x1={x}
        y1={y - m.cross}
        x2={x}
        y2={y + m.cross}
        stroke={color}
        strokeWidth={m.stroke}
        strokeLinecap="round"
        opacity={crossOpacity}
      />
      <circle
        cx={x}
        cy={y}
        r={m.ring}
        fill="none"
        stroke={color}
        strokeWidth={m.stroke}
        opacity={ringOpacity}
      />
      <circle
        cx={x}
        cy={y}
        r={m.body}
        fill={color}
        fillOpacity={0.92}
        stroke="#fff"
        strokeWidth={m.stroke}
      />
      <circle
        cx={x}
        cy={y}
        r={m.center}
        fill="#fff"
        stroke={color}
        strokeWidth={m.stroke * 0.85}
      />
      <circle cx={x} cy={y} r={m.center * 0.42} fill={color} />
    </>
  );
}

interface ProjectedGym extends GymMapPin {
  x: number;
  y: number;
}

interface GymCluster {
  key: string;
  name: string;
  count: number;
  badgeX: number;
  badgeY: number;
}

interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function pointInBbox(x: number, y: number, bbox: MapBBox): boolean {
  return x >= bbox.minX && x <= bbox.maxX && y >= bbox.minY && y <= bbox.maxY;
}

function bboxArea(bbox: MapBBox): number {
  return Math.max(0, bbox.maxX - bbox.minX) * Math.max(0, bbox.maxY - bbox.minY);
}

function findClusterRegion(
  x: number,
  y: number,
  regions: MapRegionFeature[]
): MapRegionFeature | undefined {
  let best: MapRegionFeature | undefined;
  let bestArea = Infinity;
  for (const region of regions) {
    if (!pointInBbox(x, y, region.bbox)) continue;
    const area = bboxArea(region.bbox);
    if (area < bestArea) {
      bestArea = area;
      best = region;
    }
  }
  return best;
}

/** 数量徽章放在地名右下方，避免压住省/市名称 */
function clusterBadgeOffset(mapScale: number): { dx: number; dy: number } {
  const gap = 18 / Math.max(0.6, mapScale);
  return { dx: gap * 0.7, dy: gap * 1.25 };
}

function screenX(x: number, scale: number, transformX: number): number {
  return x * scale + transformX;
}

function screenY(y: number, scale: number, transformY: number): number {
  return y * scale + transformY;
}

function transformCenteringPoint(
  x: number,
  y: number,
  scale: number,
  wrapperW: number,
  wrapperH: number
): { scale: number; positionX: number; positionY: number } {
  return {
    scale,
    positionX: -x * scale + wrapperW / 2,
    positionY: -y * scale + wrapperH / 2,
  };
}

function rectsOverlap(a: ScreenRect, b: ScreenRect): boolean {
  return !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
}

function isFarEnough(
  x: number,
  y: number,
  accepted: { x: number; y: number }[],
  minGapPx: number
): boolean {
  for (const item of accepted) {
    const dx = x - item.x;
    const dy = y - item.y;
    if (Math.sqrt(dx * dx + dy * dy) < minGapPx) return false;
  }
  return true;
}

function shouldRegionLabelBeVisible(region: MapRegionFeature, scale: number): boolean {
  if (scale < 2.2) return region.level === "province";
  if (scale < 4.8) {
    return region.level === "city" || region.level === "county";
  }
  return (
    region.level === "district" ||
    region.level === "county" ||
    region.parentAdcode === TAIWAN_PROVINCE_ADCODE
  );
}

export function NearbyGymsMapView({
  shell = false,
  viewMode,
  onViewModeChange,
  userPlace,
  onRecenter,
  locating = false,
  locError = null,
  isLoggedIn,
  loginHref,
}: Props) {
  const { user } = useAuth();
  const baiduAk = useMemo(() => resolveBaiduMapAk(), []);
  const transformRef = useRef<ReactZoomPanPinchRef>(null);
  const focusedUserPlaceRef = useRef<GymMapUserPlace | null | undefined>(undefined);
  const saveViewportTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [wrapperSize, setWrapperSize] = useState({ w: 360, h: 640 });
  const [mapReady, setMapReady] = useState(false);
  const [selectedGymId, setSelectedGymId] = useState<string | null>(null);

  const userWgs84 = useMemo(() => {
    if (!userPlace) {
      const cached = readCachedUserPosition();
      return cached ? { latitude: cached.latitude, longitude: cached.longitude } : null;
    }
    return toWgs84ForMap(userPlace.lat, userPlace.lon, userPlace.coordType);
  }, [userPlace]);

  const userPoint = useMemo(() => {
    if (!userWgs84) return null;
    return projectWgs84ToSvg(userWgs84.longitude, userWgs84.latitude);
  }, [userWgs84]);

  const initialOpenTransform = useMemo(() => {
    if (!userPoint) {
      return { scale: 1.15, positionX: 0, positionY: 0 };
    }
    return transformCenteringPoint(
      userPoint.x,
      userPoint.y,
      USER_FOCUS_SCALE,
      wrapperSize.w,
      wrapperSize.h
    );
  }, [userPoint, wrapperSize.h, wrapperSize.w]);

  const [mapScale, setMapScale] = useState(initialOpenTransform.scale);
  const [mapTransform, setMapTransform] = useState({
    x: initialOpenTransform.positionX,
    y: initialOpenTransform.positionY,
  });

  const provincesQuery = useQuery({
    queryKey: ["china-map-geo"],
    queryFn: loadChinaProvinceFeatures,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
  });

  const allGymsQuery = useQuery({
    queryKey: ["gyms-map-all-pins"],
    queryFn: listAllGymMapPins,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  const favoriteGymsQuery = useQuery({
    queryKey: ["favorite-gyms"],
    queryFn: listFavoriteGyms,
    enabled: isLoggedIn,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const gymVisitsQuery = useQuery({
    queryKey: ["user-gym-visits", user?.username],
    queryFn: () => getUserGymVisits(user!.username),
    enabled: isLoggedIn && !!user?.username,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const followedGymIds = useMemo(() => {
    return new Set((favoriteGymsQuery.data ?? []).map((g) => g.id));
  }, [favoriteGymsQuery.data]);

  const checkedInGymIds = useMemo(() => {
    return new Set((gymVisitsQuery.data?.items ?? []).map((row) => row.gym.id));
  }, [gymVisitsQuery.data]);

  const viewport = useMemo((): MapBBox | null => {
    if (mapScale <= 0) return null;
    return {
      minX: -mapTransform.x / mapScale,
      minY: -mapTransform.y / mapScale,
      maxX: (wrapperSize.w - mapTransform.x) / mapScale,
      maxY: (wrapperSize.h - mapTransform.y) / mapScale,
    };
  }, [mapScale, mapTransform, wrapperSize]);

  const {
    displayRegions,
    clusterRegions,
    clusterLevel,
    isLoading: detailLoading,
    labelLevel,
    showProvinceOutlines,
  } = useChinaMapDetailLayers(mapScale, viewport, provincesQuery.data);

  const projectedGyms = useMemo((): ProjectedGym[] => {
    return (allGymsQuery.data ?? []).map((gym) => {
      const wgs = toWgs84ForMap(gym.latitude, gym.longitude, "bd09ll");
      const { x, y } = projectWgs84ToSvg(wgs.longitude, wgs.latitude);
      return { ...gym, x, y };
    });
  }, [allGymsQuery.data]);

  const visibleGyms = useMemo(() => {
    if (!viewport || mapScale < 2.5) return projectedGyms;
    const expanded = expandViewport(viewport, 0.1);
    return projectedGyms.filter((g) =>
      bboxIntersects(expanded, {
        minX: g.x,
        minY: g.y,
        maxX: g.x,
        maxY: g.y,
      })
    );
  }, [projectedGyms, viewport, mapScale]);

  const gymClusters = useMemo((): GymCluster[] => {
    if (mapScale >= CLUSTER_MAX_SCALE || !viewport || clusterRegions.length === 0) return [];
    const expanded = expandViewport(viewport, 0.18);
    const regions = clusterRegions.filter((region) => bboxIntersects(region.bbox, expanded));
    const clusters = new Map<string, GymCluster>();
    const fallbackClusters = new Map<string, ProjectedGym[]>();
    const badgeShift = clusterBadgeOffset(mapScale);

    for (const gym of visibleGyms) {
      const region = findClusterRegion(gym.x, gym.y, regions);
      if (region) {
        const key = `${region.level}-${region.adcode || region.name}`;
        const existing = clusters.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          clusters.set(key, {
            key,
            name: region.name,
            count: 1,
            badgeX: region.labelX + badgeShift.dx,
            badgeY: region.labelY + badgeShift.dy,
          });
        }
        continue;
      }

      // 没有匹配到行政区时，按粗网格兜底，避免岩馆从聚合层消失。
      const gridSize = 70;
      const key = `grid-${Math.floor(gym.x / gridSize)}-${Math.floor(gym.y / gridSize)}`;
      const list = fallbackClusters.get(key) ?? [];
      list.push(gym);
      fallbackClusters.set(key, list);
    }

    for (const [key, gyms] of fallbackClusters) {
      const x = gyms.reduce((sum, gym) => sum + gym.x, 0) / gyms.length;
      const y = gyms.reduce((sum, gym) => sum + gym.y, 0) / gyms.length;
      clusters.set(key, {
        key,
        name: "岩馆",
        count: gyms.length,
        badgeX: x,
        badgeY: y,
      });
    }

    return [...clusters.values()].sort((a, b) => b.count - a.count);
  }, [clusterRegions, mapScale, visibleGyms, viewport]);

  const regionLabelSource = useMemo(() => {
    if (mapScale < CLUSTER_MAX_SCALE) return clusterRegions;
    return displayRegions.filter((region) => shouldRegionLabelBeVisible(region, mapScale));
  }, [clusterRegions, displayRegions, mapScale]);

  const regionLabels = useMemo(() => {
    const accepted: { x: number; y: number }[] = [];
    const badgeShift = clusterBadgeOffset(mapScale);
    const badgeScreenR = clamp(10, 34, (10 + Math.sqrt(8) * 4) * (0.75 + mapScale * 0.028));

    return regionLabelSource.filter((region) => {
      const x = screenX(region.labelX, mapScale, mapTransform.x);
      const y = screenY(region.labelY, mapScale, mapTransform.y);
      if (x < -60 || x > wrapperSize.w + 60 || y < -40 || y > wrapperSize.h + 40) {
        return false;
      }

      // 聚合模式下为数量徽章预留空间，减少与地名重叠
      if (mapScale < CLUSTER_MAX_SCALE) {
        const badgeX = screenX(region.labelX + badgeShift.dx, mapScale, mapTransform.x);
        const badgeY = screenY(region.labelY + badgeShift.dy, mapScale, mapTransform.y);
        accepted.push({ x: badgeX, y: badgeY });
        if (!isFarEnough(x, y, accepted, badgeScreenR + REGION_LABEL_MIN_GAP_PX * 0.55)) {
          return false;
        }
      }

      if (!isFarEnough(x, y, accepted, REGION_LABEL_MIN_GAP_PX)) return false;
      accepted.push({ x, y });
      return true;
    });
  }, [mapScale, mapTransform, regionLabelSource, wrapperSize]);

  const markerRadii = useMemo(() => scaledMarkerRadii(mapScale), [mapScale]);

  const selectedGym = useMemo(() => {
    if (!selectedGymId) return null;
    return projectedGyms.find((g) => g.id === selectedGymId) ?? null;
  }, [projectedGyms, selectedGymId]);

  const selectedGymAnchor = useMemo(() => {
    if (!selectedGym) return null;
    return {
      x: screenX(selectedGym.x, mapScale, mapTransform.x),
      y: screenY(selectedGym.y, mapScale, mapTransform.y),
    };
  }, [selectedGym, mapScale, mapTransform.x, mapTransform.y]);

  const gymLabelPlacements = useMemo(() => {
    const placements = new Map<string, GymLabelPlacement>();
    if (mapScale < LABEL_MIN_SCALE) return placements;

    const labelFontScreen = clamp(9, 13, 9 + mapScale * 0.012);
    const regionFontScreen =
      mapScale < CLUSTER_MAX_SCALE
        ? clusterLevel === "city"
          ? 12
          : 14
        : labelLevel === "district"
          ? 11
          : labelLevel === "city"
            ? 12
            : 14;
    const markerScreenR = clamp(5, 22, 5 + mapScale * 0.075) + 4;
    const acceptedRects: ScreenRect[] = [];
    const markerHits: { cx: number; cy: number; r: number }[] = [];

    for (const region of regionLabels) {
      const level =
        mapScale < CLUSTER_MAX_SCALE
          ? clusterLevel === "city"
            ? "city"
            : "province"
          : region.level;
      const text = regionLabelText(region.name, level);
      const x = screenX(region.labelX, mapScale, mapTransform.x);
      const y = screenY(region.labelY, mapScale, mapTransform.y);
      const w = estimateLabelWidthPx(text, regionFontScreen);
      acceptedRects.push(labelRectFromAnchor(x, y, w, "middle"));
    }

    for (const gym of visibleGyms) {
      markerHits.push({
        cx: screenX(gym.x, mapScale, mapTransform.x),
        cy: screenY(gym.y, mapScale, mapTransform.y),
        r: markerScreenR,
      });
    }

    const neighborRadiusScreen = markerScreenR * 2.8;
    const sorted = [...visibleGyms].sort((a, b) => {
      const ax = screenX(a.x, mapScale, mapTransform.x);
      const ay = screenY(a.y, mapScale, mapTransform.y);
      const bx = screenX(b.x, mapScale, mapTransform.x);
      const by = screenY(b.y, mapScale, mapTransform.y);
      const aNeighbors = visibleGyms.filter((g) => {
        if (g.id === a.id) return false;
        const gx = screenX(g.x, mapScale, mapTransform.x);
        const gy = screenY(g.y, mapScale, mapTransform.y);
        return Math.hypot(gx - ax, gy - ay) < neighborRadiusScreen;
      }).length;
      const bNeighbors = visibleGyms.filter((g) => {
        if (g.id === b.id) return false;
        const gx = screenX(g.x, mapScale, mapTransform.x);
        const gy = screenY(g.y, mapScale, mapTransform.y);
        return Math.hypot(gx - bx, gy - by) < neighborRadiusScreen;
      }).length;
      if (aNeighbors !== bNeighbors) return aNeighbors - bNeighbors;
      return gymMapLabelText(a.name).length - gymMapLabelText(b.name).length;
    });

    const bodyPad = markerRadii.body + markerRadii.stroke * 2;

    for (const gym of sorted) {
      const label = gymMapLabelText(gym.name);
      const width = estimateLabelWidthPx(label, labelFontScreen);
      const gymScreenX = screenX(gym.x, mapScale, mapTransform.x);
      const gymScreenY = screenY(gym.y, mapScale, mapTransform.y);

      for (const slot of GYM_LABEL_SLOTS) {
        const anchorX = screenX(gym.x + bodyPad * slot.ox, mapScale, mapTransform.x);
        const anchorY = screenY(gym.y + bodyPad * slot.oy, mapScale, mapTransform.y);
        if (
          anchorX < -140 ||
          anchorX > wrapperSize.w + 140 ||
          anchorY < -48 ||
          anchorY > wrapperSize.h + 48
        ) {
          continue;
        }

        const rect = labelRectFromAnchor(anchorX, anchorY, width, slot.textAnchor);
        if (acceptedRects.some((item) => rectsOverlap(rect, item))) continue;

        const overlapsMarker = markerHits.some((hit) => {
          if (Math.hypot(hit.cx - gymScreenX, hit.cy - gymScreenY) < 1) return false;
          return circleOverlapsRect(hit.cx, hit.cy, hit.r, rect);
        });
        if (overlapsMarker) continue;

        acceptedRects.push(rect);
        placements.set(gym.id, {
          labelX: gym.x + bodyPad * slot.ox,
          labelY: gym.y + bodyPad * slot.oy,
          textAnchor: slot.textAnchor,
        });
        break;
      }
    }

    return placements;
  }, [
    clusterLevel,
    labelLevel,
    mapScale,
    mapTransform,
    markerRadii,
    regionLabels,
    visibleGyms,
    wrapperSize,
  ]);

  const syncWrapperSize = useCallback(() => {
    const wrapper = transformRef.current?.instance.wrapperComponent;
    if (!wrapper) return;
    setWrapperSize({ w: wrapper.clientWidth, h: wrapper.clientHeight });
  }, []);

  const persistViewport = useCallback((scale: number, positionX: number, positionY: number) => {
    if (saveViewportTimerRef.current) clearTimeout(saveViewportTimerRef.current);
    saveViewportTimerRef.current = setTimeout(() => {
      writeGymsMapViewport({ scale, positionX, positionY });
    }, 200);
  }, []);

  const persistViewportNow = useCallback(() => {
    if (saveViewportTimerRef.current) clearTimeout(saveViewportTimerRef.current);
    const api = transformRef.current;
    if (!api) return;
    const { scale, positionX, positionY } = api.state;
    writeGymsMapViewport({ scale, positionX, positionY });
  }, []);

  const focusOnPoint = useCallback((x: number, y: number, scale = USER_FOCUS_SCALE) => {
    const api = transformRef.current;
    if (!api) return;
    const wrapper = api.instance.wrapperComponent;
    const ww = wrapper?.clientWidth ?? wrapperSize.w;
    const wh = wrapper?.clientHeight ?? wrapperSize.h;
    const positionX = -x * scale + ww / 2;
    const positionY = -y * scale + wh / 2;
    api.setTransform(positionX, positionY, scale, 200);
    writeGymsMapViewport({ scale, positionX, positionY });
  }, [wrapperSize.h, wrapperSize.w]);

  useEffect(() => {
    clearGymsMapViewport();
  }, []);

  useEffect(() => {
    if (!mapReady || locating || !provincesQuery.data || !userPoint) return;
    if (focusedUserPlaceRef.current === userPlace) return;
    focusOnPoint(userPoint.x, userPoint.y, USER_FOCUS_SCALE);
    focusedUserPlaceRef.current = userPlace;
  }, [mapReady, locating, userPlace, userPoint, provincesQuery.data, focusOnPoint]);

  useEffect(() => {
    return () => {
      if (saveViewportTimerRef.current) clearTimeout(saveViewportTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (provincesQuery.isError) {
      setLoadErr("离线地图数据加载失败");
    } else if (provincesQuery.isSuccess) {
      setLoadErr(null);
    }
  }, [provincesQuery.isError, provincesQuery.isSuccess]);

  useEffect(() => {
    syncWrapperSize();
    window.addEventListener("resize", syncWrapperSize);
    return () => window.removeEventListener("resize", syncWrapperSize);
  }, [syncWrapperSize]);

  const zoomIn = useCallback(() => {
    transformRef.current?.zoomIn(MAP_BUTTON_ZOOM_STEP, 160);
  }, []);

  const zoomOut = useCallback(() => {
    transformRef.current?.zoomOut(MAP_BUTTON_ZOOM_STEP, 160);
  }, []);

  const openGymNavigationFromMapPin = useCallback(
    async (gym: ProjectedGym) => {
      let origin = readCachedUserPositionForApi();
      if (!origin) {
        origin = await ensureCachedUserPositionForApi(baiduAk);
      }
      if (!origin) {
        try {
          origin = await requestUserPositionForApi({ baiduAk, userInitiated: true });
        } catch {
          origin = null;
        }
      }
      openGymNavigation(gymMapPinToNavigable(gym), origin);
    },
    [baiduAk]
  );

  const handleNavigateFromSheet = useCallback(
    (gym: GymMapPin) => {
      void openGymNavigationFromMapPin(gym as ProjectedGym);
    },
    [openGymNavigationFromMapPin]
  );

  const selectGym = useCallback(
    (gym: ProjectedGym) => {
      persistViewportNow();
      setSelectedGymId((current) => (current === gym.id ? null : gym.id));
    },
    [persistViewportNow]
  );

  const mapLoading =
    provincesQuery.isLoading || allGymsQuery.isLoading || detailLoading;

  const regionLabelFontSize =
    (mapScale < CLUSTER_MAX_SCALE
      ? clusterLevel === "city"
        ? 12
        : 14
      : labelLevel === "district"
        ? 11
        : labelLevel === "city"
          ? 12
          : 14) / Math.max(1, mapScale);

  const renderRegionPaths = (
    region: MapRegionFeature,
    opts: { outline?: boolean; keyPrefix?: string } = {}
  ) => {
    const outline = opts.outline === true;
    const key = `${opts.keyPrefix ?? ""}${region.adcode}-${region.name}`;
    return (
      <g key={key}>
        {region.paths.map((d, idx) => (
          <path
            key={`${key}-${idx}`}
            d={d}
            fill={outline ? "none" : regionFillColor(region)}
            fillOpacity={outline ? 0 : 1}
            stroke={outline ? "#e3dfd9" : "#ebe7e1"}
            strokeWidth={outline ? REGION_OUTLINE_STROKE : REGION_FILL_STROKE}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </g>
    );
  };

  const renderRegionLabel = (region: MapRegionFeature) => {
    const key = `label-${region.adcode}-${region.name}`;
    const level =
      mapScale < CLUSTER_MAX_SCALE
        ? clusterLevel === "city"
          ? "city"
          : "province"
        : region.level;
    return (
      <text
        key={key}
        x={region.labelX}
        y={region.labelY}
        textAnchor="middle"
        dominantBaseline="middle"
        fill={level === "district" ? "#988f84" : "#8a8278"}
        fontSize={regionLabelFontSize}
        fontWeight={500}
        pointerEvents="none"
      >
        {regionLabelText(region.name, level)}
      </text>
    );
  };

  const renderGym = (gym: ProjectedGym) => {
    const placement = gymLabelPlacements.get(gym.id);
    const m = markerRadii;
    const hitRadiusScreen = Math.max(28, m.ring * mapScale + m.stroke * mapScale);
    const hitR = hitRadiusScreen / Math.max(0.6, mapScale);
    const isSelected = selectedGymId === gym.id;
    const pinColor = resolveGymMapPinColor(
      gym.id,
      isSelected,
      followedGymIds,
      checkedInGymIds
    );

    return (
      <g key={gym.id}>
        <circle
          cx={gym.x}
          cy={gym.y}
          r={hitR}
          fill="transparent"
          className="gym-map-hit cursor-pointer touch-manipulation"
          aria-label={gym.name}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            selectGym(gym);
          }}
        />
        <g pointerEvents="none">
          {renderMapPinMarker(gym.x, gym.y, pinColor, mapScale, {
            emphasis: isSelected,
          })}
          {placement && (
            <text
              x={placement.labelX}
              y={placement.labelY}
              textAnchor={placement.textAnchor}
              fill="#1e3a5f"
              fontSize={m.labelFont}
              fontWeight={500}
            >
              {gymMapLabelText(gym.name)}
            </text>
          )}
        </g>
      </g>
    );
  };

  const renderCluster = (cluster: GymCluster) => {
    const baseScreen = Math.min(22, 10 + Math.sqrt(cluster.count) * 4);
    const screenR = clamp(10, 34, baseScreen * (0.75 + mapScale * 0.028));
    const r = screenR / Math.max(0.6, mapScale);
    const stroke = 1.5 / Math.max(0.6, mapScale);
    const countFont = clamp(10, 15, screenR * 0.62) / Math.max(0.6, mapScale);
    return (
      <g key={cluster.key} pointerEvents="none">
        <circle
          cx={cluster.badgeX}
          cy={cluster.badgeY}
          r={r}
          fill="#c2410c"
          fillOpacity={0.88}
          stroke="#fff"
          strokeWidth={stroke}
        />
        <text
          x={cluster.badgeX}
          y={cluster.badgeY + 0.5}
          textAnchor="middle"
          dominantBaseline="middle"
          fill="#fff"
          fontSize={countFont}
          fontWeight={700}
          stroke="#9a3412"
          strokeWidth={stroke * 0.35}
          paintOrder="stroke fill"
        >
          {cluster.count}
        </text>
      </g>
    );
  };

  return (
    <div
      className={clsx(
        "w-full touch-none overflow-hidden bg-[#faf7f2]",
        shell
          ? "fixed inset-x-0 z-0 mx-auto max-w-lg top-[max(0.5rem,env(safe-area-inset-top))] bottom-[calc(3.5rem+env(safe-area-inset-bottom))]"
          : "relative min-h-[70vh] rounded-xl border border-ink-200"
      )}
      style={{ touchAction: "none" }}
    >
      <TransformWrapper
        ref={transformRef}
        initialScale={initialOpenTransform.scale}
        initialPositionX={initialOpenTransform.positionX}
        initialPositionY={initialOpenTransform.positionY}
        minScale={0.6}
        maxScale={MAX_MAP_SCALE}
        centerOnInit={!userPoint}
        limitToBounds={false}
        wheel={{ step: MAP_WHEEL_STEP }}
        pinch={{ step: MAP_PINCH_STEP }}
        panning={{ velocityDisabled: true, excluded: ["gym-map-hit"] }}
        doubleClick={{ disabled: false, step: 2.5 }}
        onTransform={(ref) => {
          const state = ref.state;
          setMapScale(state.scale);
          setMapTransform({ x: state.positionX, y: state.positionY });
          persistViewport(state.scale, state.positionX, state.positionY);
        }}
        onInit={(ref) => {
          syncWrapperSize();
          setMapReady(true);
          const state = ref.state;
          setMapScale(state.scale);
          setMapTransform({ x: state.positionX, y: state.positionY });
        }}
      >
        <TransformComponent
          wrapperClass="!h-full !w-full touch-none"
          contentClass="max-w-none touch-none"
          wrapperStyle={{ touchAction: "none" }}
          contentStyle={{ touchAction: "none" }}
        >
          <svg
            viewBox={`0 0 ${CHINA_MAP_WIDTH} ${CHINA_MAP_HEIGHT}`}
            width={CHINA_MAP_WIDTH}
            height={CHINA_MAP_HEIGHT}
            className="block max-w-none bg-[#faf7f2]"
            aria-label="岩馆离线地图"
            role="img"
            onClick={() => setSelectedGymId(null)}
          >
            {showProvinceOutlines &&
              (provincesQuery.data ?? []).map((p) =>
                renderRegionPaths(p, { outline: true, keyPrefix: "outline-" })
              )}
            {displayRegions.map((r) => renderRegionPaths(r))}
            {mapScale < CLUSTER_MAX_SCALE
              ? gymClusters.map(renderCluster)
              : visibleGyms.map(renderGym)}
            {userPoint && (
              <g pointerEvents="none" aria-label="我的位置">
                {renderMapPinMarker(userPoint.x, userPoint.y, "#2563eb", mapScale, {
                  emphasis: true,
                })}
              </g>
            )}
            <g pointerEvents="none">
              {regionLabels.map((region) => renderRegionLabel(region))}
            </g>
          </svg>
        </TransformComponent>
      </TransformWrapper>

      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-2 p-3">
        <div className="pointer-events-auto flex min-w-0 flex-1 flex-col items-start gap-2">
          <GymViewModeToggle mode={viewMode} onChange={onViewModeChange} floating />
        </div>
        <div className="pointer-events-auto">
          {isLoggedIn ? (
            <Link
              to="/gyms/new"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-ink-900 text-xl leading-none text-white shadow-lg"
              aria-label="新建岩馆"
            >
              +
            </Link>
          ) : (
            <Link
              to={loginHref}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-ink-900 text-xl leading-none text-white shadow-lg"
              aria-label="登录后新建岩馆"
            >
              +
            </Link>
          )}
        </div>
      </div>

      <div className="absolute bottom-20 right-3 z-10 flex flex-col overflow-hidden rounded-full border border-ink-200/80 bg-white/85 shadow-sm backdrop-blur-sm">
        <button
          type="button"
          className="flex h-9 w-9 items-center justify-center text-lg font-semibold text-ink-800"
          aria-label="放大地图"
          onClick={zoomIn}
        >
          +
        </button>
        <div className="h-px bg-ink-200/80" />
        <button
          type="button"
          className="flex h-9 w-9 items-center justify-center text-xl font-semibold text-ink-800"
          aria-label="缩小地图"
          onClick={zoomOut}
        >
          -
        </button>
      </div>

      {mapLoading && (
        <div className="pointer-events-none absolute bottom-20 right-3 z-10 rounded-full bg-white/80 px-2 py-1 text-[10px] text-ink-500 shadow-sm">
          加载地图…
        </div>
      )}

      {loadErr && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-ink-50/95 p-6 text-center text-sm text-ink-600">
          {loadErr}
        </div>
      )}

      {(locating || locError) && (
        <p
          role={locError ? "alert" : "status"}
          className="absolute bottom-4 left-3 right-16 z-10 rounded-xl bg-white/95 px-3 py-2 text-sm text-ink-700 shadow-sm"
        >
          {locating ? "正在获取当前位置…" : locError}
        </p>
      )}

      <div className="absolute bottom-4 right-3 z-10">
        <button
          type="button"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-ink-200/80 bg-white/85 text-ink-700 shadow-lg backdrop-blur-sm disabled:opacity-50"
          aria-label="定位到我的位置"
          disabled={locating}
          onClick={onRecenter}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2}>
            <circle cx="12" cy="12" r="3" />
            <path d="M12 2v3M12 19v3M2 12h3M19 12h3" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <GymMapPinActionSheet
        open={selectedGym != null && selectedGymAnchor != null}
        gym={selectedGym}
        anchorX={selectedGymAnchor?.x ?? 0}
        anchorY={selectedGymAnchor?.y ?? 0}
        containerWidth={wrapperSize.w}
        containerHeight={wrapperSize.h}
        isFollowing={selectedGym != null && followedGymIds.has(selectedGym.id)}
        onClose={() => setSelectedGymId(null)}
        onNavigate={handleNavigateFromSheet}
      />
    </div>
  );
}
