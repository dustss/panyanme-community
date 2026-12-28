import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { getClimbingPlanSuggestions } from "../api/climbingPlans";
import { AvatarWithFrame } from "./AvatarWithFrame";
import { UserDisplayName } from "./UserDisplayName";
import { formatPlanGroupLabel } from "../api/climbingPlans";
import { gymPath } from "../utils/seoPaths";

export function ClimbingPlanSuggestionsBanner() {
  const suggestions = useQuery({
    queryKey: ["climbing-plan-suggestions"],
    queryFn: getClimbingPlanSuggestions,
  });

  if (!suggestions.data?.items.length) return null;

  return (
    <section className="rounded-2xl border border-brand-200 bg-brand-50/40 p-4">
      <h2 className="text-sm font-semibold text-ink-900">约爬推荐</h2>
      <p className="mt-0.5 text-xs text-ink-500">与你计划重叠的岩友</p>
      <ul className="mt-3 space-y-2">
        {suggestions.data.items.slice(0, 5).map((item) => (
          <li key={item.plan.id} className="flex items-start gap-2 text-sm">
            <AvatarWithFrame
              src={item.user.avatar_url}
              alt=""
              fallbackLetter={item.user.nickname}
              frameKey={item.user.equipped_avatar_frame_key}
              sizeClass="h-8 w-8 shrink-0"
            />
            <div className="min-w-0">
              <Link to={`/u/${item.user.username}`} className="font-medium hover:underline">
                <UserDisplayName user={item.user} />
              </Link>
              <span className="text-xs text-ink-500"> · {item.reason}</span>
              <div className="text-xs text-ink-600">
                {formatPlanGroupLabel(item.plan.plan_date, item.plan.time_slot)}
                {item.plan.gym && (
                  <>
                    {" "}
                    @{" "}
                    <Link to={gymPath(item.plan.gym)} className="underline">
                      {item.plan.gym.name}
                    </Link>
                  </>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
