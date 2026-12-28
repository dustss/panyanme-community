import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { AvatarWithFrame } from "./AvatarWithFrame";
import { BottomSheet } from "./BottomSheet";
import { UserDisplayName } from "./UserDisplayName";
import { cosmeticLabel, formatUnlockedCosmetics } from "../cosmetics";
import type { XpAwardOut } from "../types";
import {
  COSMETIC_UNLOCK_EVENT,
  pickNewFrameKey,
  pickNewPrefixKey,
} from "../xpCelebration";
import { emitXpToast } from "../xpToast";
import { formatXpAwardMessage } from "../xpFeedback";

export function CosmeticUnlockHost() {
  const { user, updateProfile } = useAuth();
  const [award, setAward] = useState<XpAwardOut | null>(null);
  const [equipping, setEquipping] = useState(false);

  useEffect(() => {
    const onEv = (e: Event) => {
      const ce = e as CustomEvent<{ award: XpAwardOut }>;
      const next = ce.detail?.award;
      if (!next?.new_cosmetic_keys?.length) return;
      setAward(next);
    };
    window.addEventListener(COSMETIC_UNLOCK_EVENT, onEv);
    return () => window.removeEventListener(COSMETIC_UNLOCK_EVENT, onEv);
  }, []);

  const close = useCallback(() => setAward(null), []);

  const keys = award?.new_cosmetic_keys ?? [];
  const previewFrame = pickNewFrameKey(keys);
  const previewPrefix = pickNewPrefixKey(keys);

  const previewUser =
    user && (previewFrame || previewPrefix)
      ? {
          ...user,
          equipped_avatar_frame_key: previewFrame ?? user.equipped_avatar_frame_key,
          equipped_title_prefix_key: previewPrefix ?? user.equipped_title_prefix_key,
        }
      : user;

  const equipNow = async () => {
    if (!award) return;
    const frame = pickNewFrameKey(keys);
    const prefix = pickNewPrefixKey(keys);
    if (!frame && !prefix) {
      close();
      return;
    }
    setEquipping(true);
    try {
      await updateProfile({
        ...(frame ? { equipped_avatar_frame_key: frame } : {}),
        ...(prefix ? { equipped_title_prefix_key: prefix } : {}),
      });
      emitXpToast("已换上新装扮 ✨");
      close();
    } catch {
      emitXpToast("装备失败，可在「我的 → 编辑资料」中手动更换");
      close();
    } finally {
      setEquipping(false);
    }
  };

  const dismiss = () => {
    if (award) emitXpToast(formatXpAwardMessage(award));
    close();
  };

  const title = award?.leveled_up
    ? `恭喜升级至 Lv.${award.new_level}`
    : "解锁新装扮";

  return (
    <BottomSheet open={!!award && !!user} onClose={dismiss} title={title}>
      {award && previewUser && (
        <div className="space-y-4">
          {award.granted && award.delta > 0 && (
            <p className="text-center text-sm font-medium text-amber-800">
              +{award.delta} 经验
            </p>
          )}

          <div className="flex flex-col items-center gap-3 rounded-2xl border border-amber-100 bg-gradient-to-b from-amber-50/80 to-white px-4 py-5">
            <AvatarWithFrame
              src={previewUser.avatar_url}
              alt={`${previewUser.nickname} 头像`}
              fallbackLetter={previewUser.nickname}
              frameKey={previewUser.equipped_avatar_frame_key}
              sizeClass="h-20 w-20"
            />
            <p className="text-base font-semibold text-ink-900">
              <UserDisplayName user={previewUser} />
            </p>
            <p className="text-center text-xs text-ink-500">预览效果 · 换上后全站可见</p>
          </div>

          <ul className="space-y-2 text-sm text-ink-800">
            {keys.map((k) => (
              <li
                key={k}
                className="flex items-center gap-2 rounded-xl border border-ink-100 bg-ink-50/50 px-3 py-2"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold text-white">
                  ✓
                </span>
                <span>
                  {k.startsWith("frame_") && "头像框："}
                  {k.startsWith("prefix_") && "称号："}
                  {cosmeticLabel(k, k.startsWith("frame_") ? "frame" : "prefix")}
                </span>
              </li>
            ))}
          </ul>

          <p className="text-center text-xs text-ink-500">
            解锁 {formatUnlockedCosmetics(keys)}，继续互动还能获得更多装扮
          </p>

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              className="btn btn-primary w-full bg-amber-600 hover:bg-amber-700"
              disabled={equipping}
              onClick={() => void equipNow()}
            >
              {equipping ? "换上中…" : "立即换上"}
            </button>
            <button
              type="button"
              className="btn w-full border border-ink-200 bg-white text-ink-700"
              disabled={equipping}
              onClick={dismiss}
            >
              稍后再说
            </button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
