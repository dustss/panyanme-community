import type { GymViewMode } from "../components/GymViewModeToggle";

const STORAGE_KEY = "icw_gyms_view_mode";

export function readGymsViewMode(): GymViewMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === "list") return "list";
    return "map";
  } catch {
    return "map";
  }
}

/** URL ?view=map|list 优先（小程序默认入口带 view=map） */
export function readInitialGymsViewMode(search?: string): GymViewMode {
  try {
    const raw = new URLSearchParams(search ?? window.location.search).get("view");
    if (raw === "list") return "list";
    if (raw === "map") return "map";
  } catch {
    /* 无 window */
  }
  return readGymsViewMode();
}

export function writeGymsViewMode(mode: GymViewMode): void {
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    /* 隐私模式等 */
  }
}
