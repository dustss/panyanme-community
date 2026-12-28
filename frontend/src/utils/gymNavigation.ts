import type { GymMapPin, GymOut } from "../types";
import { parseGymCoordinates, type UserPositionForApi } from "./geo";
import { isWechatMiniProgram, navigateInMiniProgram } from "./wechatEnv";

type NavigableGym = Pick<
  GymOut,
  "name" | "city" | "address" | "latitude" | "longitude"
>;

export function gymMapPinToNavigable(pin: Pick<GymMapPin, "name" | "latitude" | "longitude">): NavigableGym {
  return {
    name: pin.name,
    city: "",
    address: null,
    latitude: String(pin.latitude),
    longitude: String(pin.longitude),
  };
}

export function getGymAddressLabel(gym: NavigableGym): string {
  const address = gym.address?.trim();
  if (address) return address;
  return gym.city;
}

export function hasPreciseGymLocation(gym: NavigableGym): boolean {
  return parseGymCoordinates(gym.latitude, gym.longitude) != null;
}

export function buildGymNavigationUrl(
  gym: NavigableGym,
  origin?: UserPositionForApi | null
): string {
  const coords = parseGymCoordinates(gym.latitude, gym.longitude);
  const name = gym.name.trim() || "岩馆";
  const region = gym.city.trim() || "全国";
  const destination = coords
    ? `latlng:${coords.latitude.toFixed(6)},${coords.longitude.toFixed(6)}|name:${name}`
    : gym.address?.trim() || `${region} ${name}`;
  const params = new URLSearchParams({
    destination,
    mode: "driving",
    region,
    output: "html",
    src: "indoorclimbing-web",
  });
  if (origin) {
    params.set(
      "origin",
      `latlng:${origin.latitude.toFixed(6)},${origin.longitude.toFixed(6)}|name:我的位置`
    );
  }
  if (coords || origin) {
    params.set(
      "coord_type",
      coords || origin?.coordType === "bd09ll" ? "bd09ll" : "wgs84"
    );
  }
  return `https://api.map.baidu.com/direction?${params.toString()}`;
}

function buildMiniProgramLocationUrl(gym: NavigableGym): string {
  const coords = parseGymCoordinates(gym.latitude, gym.longitude);
  const name = gym.name.trim() || "岩馆";
  const address = getGymAddressLabel(gym);

  if (coords) {
    const q = new URLSearchParams({
      lat: String(coords.latitude),
      lng: String(coords.longitude),
      coordType: "bd09ll",
      name,
      address,
    });
    return `/pages/location/open?${q.toString()}`;
  }

  const q = new URLSearchParams({
    mode: "copy",
    name,
    address,
  });
  return `/pages/location/open?${q.toString()}`;
}

/** 打开岩馆导航：浏览器走百度驾车页；小程序 web-view 走壳页面 wx.openLocation */
export function openGymNavigation(
  gym: NavigableGym,
  origin?: UserPositionForApi | null
): void {
  if (isWechatMiniProgram()) {
    if (navigateInMiniProgram(buildMiniProgramLocationUrl(gym))) {
      return;
    }
  }
  window.open(buildGymNavigationUrl(gym, origin), "_blank", "noopener,noreferrer");
}
