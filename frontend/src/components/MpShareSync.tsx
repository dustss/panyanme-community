import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { syncMiniProgramShare } from "../utils/mpBridge";
import { isWechatMiniProgram } from "../utils/wechatEnv";

/** 路由变化时向小程序壳同步分享落地路径与标题 */
export function MpShareSync() {
  const { pathname, search } = useLocation();

  useEffect(() => {
    if (!isWechatMiniProgram()) return;
    syncMiniProgramShare(pathname, search);
  }, [pathname, search]);

  useEffect(() => {
    if (!isWechatMiniProgram()) return;
    const onHide = () => syncMiniProgramShare(pathname, search);
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [pathname, search]);

  return null;
}
