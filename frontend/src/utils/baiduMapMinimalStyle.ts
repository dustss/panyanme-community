/** 攀岩地图样式：保留道路/区县轮廓作背景，隐藏商铺等地名 POI。 */
export const BAIDU_GYM_MAP_STYLE: Record<string, unknown>[] = [
  {
    featureType: "poi",
    elementType: "labels",
    stylers: { visibility: "off" },
  },
  {
    featureType: "poi",
    elementType: "geometry",
    stylers: { visibility: "off" },
  },
  {
    featureType: "transit",
    elementType: "all",
    stylers: { visibility: "off" },
  },
  {
    featureType: "road",
    elementType: "labels",
    stylers: { visibility: "off" },
  },
  {
    featureType: "administrative",
    elementType: "labels",
    stylers: { visibility: "off" },
  },
  {
    featureType: "land",
    elementType: "geometry",
    stylers: { color: "#faf6f0ff" },
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: { color: "#d8e6f0ff" },
  },
  {
    featureType: "green",
    elementType: "geometry",
    stylers: { color: "#eef2e8ff" },
  },
  {
    featureType: "boundary",
    elementType: "geometry",
    stylers: { color: "#d0c8bcff", weight: 1 },
  },
  {
    featureType: "administrative",
    elementType: "geometry.stroke",
    stylers: { color: "#ddd5c8ff", weight: 0.9 },
  },
  {
    featureType: "administrative",
    elementType: "geometry.fill",
    stylers: { color: "#f7f2ebff", visibility: "on" },
  },
  {
    featureType: "highway",
    elementType: "geometry",
    stylers: { color: "#e8c9a8ff", weight: 1.4 },
  },
  {
    featureType: "arterial",
    elementType: "geometry",
    stylers: { color: "#f0dcc4ff", weight: 1 },
  },
  {
    featureType: "local",
    elementType: "geometry",
    stylers: { color: "#f5ebe0ff", weight: 0.6 },
  },
];

export function applyBaiduGymMapStyle(map: {
  setMapStyle?: (opts: { styleJson: Record<string, unknown>[] }) => void;
}): void {
  map.setMapStyle?.({ styleJson: BAIDU_GYM_MAP_STYLE });
}

/** @deprecated 使用 applyBaiduGymMapStyle */
export const BAIDU_MINIMAL_MAP_STYLE = BAIDU_GYM_MAP_STYLE;
export const applyBaiduMinimalMapStyle = applyBaiduGymMapStyle;
