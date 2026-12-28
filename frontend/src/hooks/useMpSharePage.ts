import { useEffect } from "react";
import { setMpShareMeta } from "../utils/mpShareMeta";

/** 在微信小程序 WebView 内同步当前页的分享标题与路径 */
export function useMpSharePage(meta: { path: string; title: string } | null | undefined) {
  useEffect(() => {
    if (!meta?.path || !meta.title) {
      setMpShareMeta(null);
      return;
    }
    setMpShareMeta(meta);
    return () => setMpShareMeta(null);
  }, [meta?.path, meta?.title]);
}
