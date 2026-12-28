import { Link } from "react-router-dom";
import type { GymBrief, NearbyGymItem } from "../types";
import { gymPath } from "../utils/seoPaths";
import { formatDrivingDuration } from "../utils/formatDrivingDuration";
import { GymListRowActions } from "./GymListRowActions";

interface Props {
  gym: GymBrief;
  isFollowing: boolean;
  checkedInToday?: boolean;
  checkedInStatusKnown?: boolean;
  nearbyMeta?: Pick<
    NearbyGymItem,
    | "distance_m"
    | "driving_duration_s"
    | "driving_duration_text"
    | "within_im_here_range"
  >;
  showActions?: boolean;
  /** 附近列表驾车算路未完成时，勿带坐标请求 check-in-status */
  deferDrivingProximity?: boolean;
  /** 列表里只有最近的一个岩馆允许展示「我在这儿」动作 */
  allowImHereAction?: boolean;
}

export function GymNearbyListItem({
  gym,
  isFollowing,
  checkedInToday,
  checkedInStatusKnown,
  nearbyMeta,
  showActions = true,
  deferDrivingProximity = false,
  allowImHereAction = true,
}: Props) {
  const resolvedCheckedInToday = checkedInToday ?? false;
  const resolvedCheckedInStatusKnown = checkedInStatusKnown ?? checkedInToday != null;

  return (
    <li>
      <div className="flex items-start gap-3 rounded-xl border border-ink-200 bg-white px-4 py-3">
        <Link to={gymPath(gym)} className="min-w-0 flex-1 hover:opacity-90">
          <div className="font-medium text-ink-900">{gym.name}</div>
          <div className="text-xs text-ink-500">{gym.city}</div>
          {nearbyMeta && (
            <div className="mt-1 text-xs text-ink-600">
              {nearbyMeta.driving_duration_s != null ? (
                <>
                  驾车{" "}
                  {formatDrivingDuration(
                    nearbyMeta.driving_duration_s,
                    nearbyMeta.driving_duration_text,
                  )}
                </>
              ) : (
                <>约 {Math.round(nearbyMeta.distance_m)} m</>
              )}
            </div>
          )}
          {resolvedCheckedInToday && (
            <div className="mt-0.5 text-xs text-ink-500">今日已打卡</div>
          )}
        </Link>
        {showActions && (
          <GymListRowActions
            gymId={gym.id}
            checkedInToday={resolvedCheckedInToday}
            checkedInStatusKnown={resolvedCheckedInStatusKnown}
            isFollowing={isFollowing}
            distanceM={nearbyMeta?.distance_m}
            drivingDurationS={nearbyMeta?.driving_duration_s}
            withinImHereRangeHint={nearbyMeta?.within_im_here_range}
            deferDrivingProximity={deferDrivingProximity}
            allowImHereAction={allowImHereAction}
          />
        )}
      </div>
    </li>
  );
}
