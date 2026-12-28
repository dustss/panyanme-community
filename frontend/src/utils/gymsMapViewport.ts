const STORAGE_KEY = "icw_gyms_map_viewport";

export interface GymsMapViewport {
  scale: number;
  positionX: number;
  positionY: number;
}

function isValidViewport(v: unknown): v is GymsMapViewport {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.scale === "number" &&
    Number.isFinite(o.scale) &&
    o.scale >= 0.5 &&
    o.scale <= 300 &&
    typeof o.positionX === "number" &&
    Number.isFinite(o.positionX) &&
    typeof o.positionY === "number" &&
    Number.isFinite(o.positionY)
  );
}

export function readGymsMapViewport(): GymsMapViewport | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidViewport(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeGymsMapViewport(viewport: GymsMapViewport): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(viewport));
  } catch {
    /* 隐私模式等 */
  }
}

export function clearGymsMapViewport(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
