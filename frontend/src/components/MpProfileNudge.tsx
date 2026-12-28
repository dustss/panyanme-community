import { useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { userNeedsMpProfile } from "../utils/userProfile";
import { navigateToMiniProgramProfile, hasMpProfileHint, isWechatMiniProgram, supportsMiniProgramShellV2 } from "../utils/wechatEnv";

const DISMISS_KEY = "icw_mp_profile_nudge_dismissed";

export function MpProfileNudge() {
  const { user } = useAuth();
  const inMp = isWechatMiniProgram();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      return false;
    }
  });

  if (!inMp || !user || !userNeedsMpProfile(user) || dismissed) return null;
  if (!supportsMiniProgramShellV2() && !hasMpProfileHint()) return null;

  return (
    <div className="border-b border-amber-200 bg-amber-50 px-3 py-2.5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-amber-950">完善头像与昵称</p>
          <p className="mt-0.5 text-[11px] leading-snug text-amber-900/80">
            可用微信头像/昵称，或从相册选图并自填昵称；也可稍后再说先逛逛。
          </p>
        </div>
        <button
          type="button"
          className="shrink-0 rounded-lg bg-amber-700 px-2.5 py-1 text-[11px] font-medium text-white"
          onClick={() => navigateToMiniProgramProfile()}
        >
          去设置
        </button>
        <button
          type="button"
          className="shrink-0 px-1 text-[11px] text-amber-800/70"
          aria-label="关闭"
          onClick={() => {
            try {
              sessionStorage.setItem(DISMISS_KEY, "1");
            } catch {
              /* ignore */
            }
            setDismissed(true);
          }}
        >
          ✕
        </button>
      </div>
    </div>
  );
}
