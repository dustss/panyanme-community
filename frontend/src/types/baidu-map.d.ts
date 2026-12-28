/* eslint-disable @typescript-eslint/no-explicit-any */
/** 百度地图 JS API v3 最小类型声明（运行时由脚本注入）。 */

interface BMapPoint {
  lng: number;
  lat: number;
}

interface LocalResultPoi {
  title: string;
  address?: string;
  city?: string;
  point: BMapPoint;
}

interface LocalSearchResult {
  getNumPois?: () => number;
  getCurrentNumPois?: () => number;
  getPoi: (i: number) => LocalResultPoi;
}

interface BMapLocalSearchInstance {
  getStatus: () => number;
  search: (keyword: string) => void;
}

interface BMapBounds {
  getSouthWest: () => BMapPoint;
  getNorthEast: () => BMapPoint;
}

interface BMapMapInstance {
  centerAndZoom: (point: BMapPoint, zoom: number) => void;
  enableScrollWheelZoom: (enable: boolean) => void;
  getBounds: () => BMapBounds;
  getZoom: () => number;
  panTo: (point: BMapPoint) => void;
  addOverlay: (overlay: unknown) => void;
  removeOverlay: (overlay: unknown) => void;
  addEventListener: (event: string, handler: () => void) => void;
  removeEventListener: (event: string, handler: () => void) => void;
  setMapStyle?: (opts: { styleJson: Record<string, unknown>[] }) => void;
}

interface BMapMarkerInstance {
  addEventListener: (event: string, handler: () => void) => void;
}

interface BMapLabelInstance {
  addEventListener: (event: string, handler: () => void) => void;
  setStyle: (style: Record<string, string | number>) => void;
}

interface BMapLabelOptions {
  position?: BMapPoint;
  offset?: BMapIconSize;
}

interface BMapIconSize {
  width: number;
  height: number;
}

interface BMapConstructor {
  Map: new (el: HTMLElement) => BMapMapInstance;
  Point: new (lng: number, lat: number) => BMapPoint;
  Marker: new (point: BMapPoint, opts?: { icon?: unknown }) => BMapMarkerInstance;
  Label: new (content: string, opts?: BMapLabelOptions) => BMapLabelInstance;
  Icon: new (url: string, size: unknown, opts?: { anchor?: unknown }) => unknown;
  Size: new (width: number, height: number) => BMapIconSize;
  LocalSearch: new (
    map: BMapMapInstance,
    opts: {
      renderOptions?: { map: BMapMapInstance; autoViewport?: boolean; selectFirstResult?: boolean };
      onSearchComplete?: (results: LocalSearchResult) => void;
    },
  ) => BMapLocalSearchInstance;
}

export interface BaiduMapGlobal {
  Map: BMapConstructor["Map"];
  Point: BMapConstructor["Point"];
  Marker: BMapConstructor["Marker"];
  Label: BMapConstructor["Label"];
  Icon: BMapConstructor["Icon"];
  Size: BMapConstructor["Size"];
  LocalSearch: BMapConstructor["LocalSearch"];
}

declare global {
  interface Window {
    BMap?: BaiduMapGlobal;
    BMAP_STATUS_SUCCESS?: number;
  }
}

export {};
