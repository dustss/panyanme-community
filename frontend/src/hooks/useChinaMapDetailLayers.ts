import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import {
  bboxIntersects,
  expandViewport,
  loadRegionFeatures,
  PROVINCE_DIRECT_DISTRICT_ADCODES,
  TAIWAN_PROVINCE_ADCODE,
  type MapBBox,
  type MapRegionFeature,
} from "../utils/chinaMapGeo";

export const MAP_PROVINCE_DETAIL_SCALE = 1.45;
export const MAP_MUNICIPALITY_DISTRICT_SCALE = 2.8;
export const MAP_CITY_DETAIL_SCALE = 4.2;

const PROVINCE_DETAIL_SCALE = MAP_PROVINCE_DETAIL_SCALE;
const MUNICIPALITY_DISTRICT_SCALE = MAP_MUNICIPALITY_DISTRICT_SCALE;
const CITY_DETAIL_SCALE = MAP_CITY_DETAIL_SCALE;

function isDirectDistrictChild(
  provinceAdcode: number,
  child: MapRegionFeature
): boolean {
  if (child.parentAdcode !== provinceAdcode) return false;
  if (child.level === "district") return true;
  if (provinceAdcode === TAIWAN_PROVINCE_ADCODE && child.level === "county") {
    return true;
  }
  return false;
}

function collectDirectDistrictChildren(
  visibleProvinces: MapRegionFeature[],
  provinceChildren: MapRegionFeature[],
  inView: (f: MapRegionFeature) => boolean
): MapRegionFeature[] {
  const out: MapRegionFeature[] = [];
  for (const province of visibleProvinces) {
    if (!PROVINCE_DIRECT_DISTRICT_ADCODES.has(province.adcode)) continue;
    out.push(
      ...provinceChildren.filter((child) =>
        isDirectDistrictChild(province.adcode, child) && inView(child)
      )
    );
  }
  return out;
}

export function useChinaMapDetailLayers(
  scale: number,
  viewport: MapBBox | null,
  provinces: MapRegionFeature[] | undefined
) {
  const expandedViewport = useMemo(() => {
    if (!viewport) return null;
    return expandViewport(viewport, 0.15);
  }, [viewport]);

  const visibleProvinces = useMemo(() => {
    if (!expandedViewport || !provinces) return [];
    return provinces.filter((p) => bboxIntersects(p.bbox, expandedViewport));
  }, [expandedViewport, provinces]);

  const provinceAdcodes = useMemo(() => {
    if (!expandedViewport || scale < PROVINCE_DETAIL_SCALE) return [];
    return visibleProvinces.map((p) => p.adcode);
  }, [expandedViewport, scale, visibleProvinces]);

  const provinceQueries = useQueries({
    queries: provinceAdcodes.map((adcode) => ({
      queryKey: ["map-region", "v2", adcode],
      queryFn: () => loadRegionFeatures(adcode),
      staleTime: Infinity,
      gcTime: Infinity,
      refetchOnWindowFocus: false,
    })),
  });

  const provinceChildren = useMemo(() => {
    const out: MapRegionFeature[] = [];
    for (const q of provinceQueries) {
      if (q.data) out.push(...q.data);
    }
    return out;
  }, [provinceQueries]);

  const cityAdcodes = useMemo(() => {
    if (!expandedViewport || scale < CITY_DETAIL_SCALE) return [];
    const adcodes = new Set<number>();
    for (const child of provinceChildren) {
      if (child.level !== "city") continue;
      if (!bboxIntersects(child.bbox, expandedViewport)) continue;
      adcodes.add(child.adcode);
    }
    return [...adcodes];
  }, [expandedViewport, scale, provinceChildren]);

  const cityQueries = useQueries({
    queries: cityAdcodes.map((adcode) => ({
      queryKey: ["map-region", "v2", adcode],
      queryFn: () => loadRegionFeatures(adcode),
      staleTime: Infinity,
      gcTime: Infinity,
      refetchOnWindowFocus: false,
    })),
  });

  const cityChildren = useMemo(() => {
    const out: MapRegionFeature[] = [];
    for (const q of cityQueries) {
      if (q.data) out.push(...q.data);
    }
    return out;
  }, [cityQueries]);

  const displayRegions = useMemo((): MapRegionFeature[] => {
    if (!expandedViewport || !provinces) return provinces ?? [];
    if (scale < PROVINCE_DETAIL_SCALE) {
      return provinces;
    }

    const inView = (f: MapRegionFeature) => bboxIntersects(f.bbox, expandedViewport);
    const districts: MapRegionFeature[] = [];

    if (scale >= CITY_DETAIL_SCALE) {
      districts.push(...cityChildren.filter(inView));
    }

    if (scale >= MUNICIPALITY_DISTRICT_SCALE) {
      districts.push(
        ...collectDirectDistrictChildren(visibleProvinces, provinceChildren, inView)
      );
    } else if (scale >= PROVINCE_DETAIL_SCALE) {
      // 港澳/台湾：尽早展示下级区划（省级块在 SVG 上只有几像素宽）
      districts.push(
        ...collectDirectDistrictChildren(
          visibleProvinces.filter(
            (p) =>
              p.adcode === TAIWAN_PROVINCE_ADCODE ||
              p.adcode === 810000 ||
              p.adcode === 820000
          ),
          provinceChildren,
          inView
        )
      );
    }

    if (districts.length > 0) {
      return districts;
    }

    if (scale >= PROVINCE_DETAIL_SCALE) {
      const cities = provinceChildren.filter(
        (c) => c.level === "city" && inView(c)
      );
      if (cities.length > 0) return cities;
    }

    return visibleProvinces;
  }, [
    expandedViewport,
    provinces,
    scale,
    visibleProvinces,
    provinceChildren,
    cityChildren,
  ]);

  const isLoading =
    provinceQueries.some((q) => q.isLoading) || cityQueries.some((q) => q.isLoading);

  const labelLevel: "province" | "city" | "district" = useMemo(() => {
    if (scale >= CITY_DETAIL_SCALE) return "district";
    if (scale >= PROVINCE_DETAIL_SCALE) return "city";
    return "province";
  }, [scale]);

  const clusterRegions = useMemo((): MapRegionFeature[] => {
    if (!expandedViewport || !provinces) return [];
    const inView = (f: MapRegionFeature) => bboxIntersects(f.bbox, expandedViewport);

    if (scale < PROVINCE_DETAIL_SCALE) {
      return provinces.filter(inView);
    }

    const directDistricts = collectDirectDistrictChildren(
      visibleProvinces,
      provinceChildren,
      inView
    );
    const municipalitiesDistricts =
      scale >= MUNICIPALITY_DISTRICT_SCALE ? directDistricts : [];
    const earlySarDistricts =
      scale >= PROVINCE_DETAIL_SCALE && scale < MUNICIPALITY_DISTRICT_SCALE
        ? collectDirectDistrictChildren(
            visibleProvinces.filter(
              (p) =>
                p.adcode === TAIWAN_PROVINCE_ADCODE ||
                p.adcode === 810000 ||
                p.adcode === 820000
            ),
            provinceChildren,
            inView
          )
        : [];

    const cities = provinceChildren.filter((c) => c.level === "city" && inView(c));
    const cityLevel = [...cities, ...municipalitiesDistricts, ...earlySarDistricts];
    if (cityLevel.length > 0) return cityLevel;

    return visibleProvinces;
  }, [expandedViewport, provinces, scale, visibleProvinces, provinceChildren]);

  const clusterLevel = useMemo((): "province" | "city" => {
    if (scale < PROVINCE_DETAIL_SCALE) return "province";
    return "city";
  }, [scale]);

  return {
    displayRegions,
    clusterRegions,
    clusterLevel,
    isLoading,
    labelLevel,
    // 市/区层级已有细边界，不再叠省界，避免线条过粗
    showProvinceOutlines:
      scale >= PROVINCE_DETAIL_SCALE && scale < CITY_DETAIL_SCALE,
  };
}
