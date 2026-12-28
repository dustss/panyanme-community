import { useCallback, useEffect, useState } from "react";
import {
  ensureCachedUserPositionForApi,
  readCachedUserPosition,
  readCachedUserPositionForApi,
  requestUserPositionForApi,
  type UserPositionForApi,
} from "../utils/geo";
import { resolveBaiduMapAk } from "../utils/resolveBaiduMapAk";

/** 浏览器 GPS 位置；API 调用优先 BD09（与站内岩馆坐标系一致）。 */
export function useUserPositionForApi(opts?: { auto?: boolean }) {
  const auto = opts?.auto ?? true;
  const baiduAk = resolveBaiduMapAk();
  const [position, setPosition] = useState<UserPositionForApi | null>(() =>
    readCachedUserPositionForApi()
  );
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);

  const refreshPosition = useCallback(
    async (force = false) => {
      if (!force && readCachedUserPosition()) {
        const cached = await ensureCachedUserPositionForApi(baiduAk);
        setPosition(cached);
        setLocError(null);
        return cached;
      }
      setLocating(true);
      setLocError(null);
      try {
        const pos = await requestUserPositionForApi({ force, baiduAk, userInitiated: true });
        setPosition(pos);
        return pos;
      } catch (e) {
        setLocError(e instanceof Error ? e.message : "定位失败");
        if (force) setPosition(null);
        return null;
      } finally {
        setLocating(false);
      }
    },
    [baiduAk]
  );

  useEffect(() => {
    if (!auto) return;
    if (readCachedUserPosition()) {
      void ensureCachedUserPositionForApi(baiduAk).then(setPosition);
      return;
    }
    // No cached position: wait for an explicit user action.
  }, [auto, baiduAk]);

  return { position, locating, locError, refreshPosition, baiduAk };
}
