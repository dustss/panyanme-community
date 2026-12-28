import { getMpShareMeta } from "./mpShareMeta";
import { isWechatMiniProgram, supportsMiniProgramShellV2 } from "./wechatEnv";

export type MpBridgeMessage =
  | { type: "sharePath"; path: string }
  | { type: "shareTitle"; title: string }
  | { type: "sessionClear" };

/** 向小程序壳同步状态（仅 v2 壳消费；在分享、页面卸载等时机由微信投递） */
export function postToMiniProgram(data: MpBridgeMessage): void {
  if (!isWechatMiniProgram() || !supportsMiniProgramShellV2()) return;
  window.wx?.miniProgram?.postMessage?.({ data });
}

/** H5 退出登录时通知壳层清除本地 exchange_token，避免复用已失效凭证 */
export function clearMiniProgramSession(): void {
  postToMiniProgram({ type: "sessionClear" });
}

export function syncMiniProgramShare(pathname: string, search: string): void {
  if (!isWechatMiniProgram() || !supportsMiniProgramShellV2()) return;
  const path = `${pathname}${search}` || "/gyms?view=map";
  const meta = getMpShareMeta();
  const sharePath = meta?.path || path;
  const shareTitle = meta?.title;
  postToMiniProgram({ type: "sharePath", path: sharePath });
  if (shareTitle) {
    postToMiniProgram({ type: "shareTitle", title: shareTitle });
  }
}
