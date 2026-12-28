import { Link } from "react-router-dom";
import { AvatarWithFrame } from "./AvatarWithFrame";
import { UserDisplayName } from "./UserDisplayName";
import { ShareLinkButton } from "./ShareLinkButton";
import { formatPlanGroupLabel } from "../api/climbingPlans";
import type { ClimbingPlanOut } from "../types";

interface Props {
  plan: ClimbingPlanOut;
  showShare?: boolean;
  showGym?: boolean;
  onJoinSameSlot?: (plan: ClimbingPlanOut) => void;
}

export function ClimbingPlanCard({
  plan,
  showShare = false,
  showGym = false,
  onJoinSameSlot,
}: Props) {
  const user = plan.user;
  const sharePath = plan.share_path ?? `/plans/${plan.id}`;
  const shareText = user
    ? `${user.nickname} 计划在 ${formatPlanGroupLabel(plan.plan_date, plan.time_slot)} 去 ${plan.gym?.name ?? "岩馆"}，一起来攀吗？`
    : undefined;

  return (
    <div className="flex items-start gap-3 rounded-lg border border-ink-100 bg-ink-50/50 px-3 py-2">
      {user && (
        <Link to={`/u/${user.username}`} className="shrink-0">
          <AvatarWithFrame
            src={user.avatar_url}
            alt=""
            fallbackLetter={user.nickname}
            frameKey={user.equipped_avatar_frame_key}
            sizeClass="h-9 w-9"
          />
        </Link>
      )}
      <div className="min-w-0 flex-1">
        {user && (
          <Link to={`/u/${user.username}`} className="text-sm font-medium text-ink-900 hover:underline">
            <UserDisplayName user={user} />
          </Link>
        )}
        {showGym && plan.gym && (
          <div className="text-xs text-ink-500">{plan.gym.name}</div>
        )}
        {plan.note && (
          <p className="mt-0.5 text-xs text-ink-600">「{plan.note}」</p>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {showShare && (
            <ShareLinkButton
              path={sharePath}
              label="分享"
              className="btn text-[11px] py-0.5 px-2"
              shareText={shareText}
            />
          )}
          {onJoinSameSlot && !plan.is_mine && (
            <button
              type="button"
              className="text-[11px] text-brand-700 underline"
              onClick={() => onJoinSameSlot(plan)}
            >
              +1 我也来
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
