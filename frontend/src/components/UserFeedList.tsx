import { Link } from "react-router-dom";
import { ColorBadge } from "./ColorBadge";
import { InteractionUpdatedRow } from "./InteractionStatusBadges";
import { BetaMediaPreview, FeedActionBadge } from "./BetaMediaPreview";
import type { InteractionOut, MyFeedItem, RouteMini } from "../types";
import { gymPath, routePath } from "../utils/seoPaths";

interface Props {
  items: MyFeedItem[];
  /** 公开主页优先使用缩略图 */
  preferThumb?: boolean;
}

function routeImageSrc(route: RouteMini, preferThumb: boolean) {
  if (preferThumb) return route.image_thumb_url || route.image_url;
  return route.image_url;
}

function describeInteractionAction(interaction: InteractionOut): {
  primary: string;
  tone: "default" | "beta" | "upload";
} {
  const hasBeta =
    Boolean(interaction.comment?.trim()) || (interaction.media?.length ?? 0) > 0;
  if (hasBeta) return { primary: "分享了 Beta", tone: "beta" };
  if (interaction.completed) return { primary: "完成了线路", tone: "default" };
  if ((interaction.try_count ?? 0) > 0) return { primary: "尝试了线路", tone: "default" };
  return { primary: "互动记录", tone: "default" };
}

function RouteFeedCard({
  route,
  occurredAt,
  action,
  interaction,
  preferThumb,
}: {
  route: RouteMini;
  occurredAt: string;
  action: { primary: string; tone: "default" | "beta" | "upload" };
  interaction?: InteractionOut;
  preferThumb: boolean;
}) {
  const imageSrc = routeImageSrc(route, preferThumb);
  const hasBeta =
    interaction &&
    (Boolean(interaction.comment?.trim()) || (interaction.media?.length ?? 0) > 0);

  return (
    <Link
      to={routePath(route)}
      className="block rounded-xl border border-ink-200 p-3 hover:border-ink-900"
    >
      <div className="flex flex-wrap items-center gap-2">
        <FeedActionBadge label={action.primary} tone={action.tone} />
        {interaction?.completed && (
          <span className="text-[10px] font-medium text-emerald-700">已完攀</span>
        )}
        {(interaction?.try_count ?? 0) > 0 && (
          <span className="text-[10px] font-medium text-rose-600">
            Try ×{interaction?.try_count}
          </span>
        )}
      </div>
      <div className="mt-2 flex items-start gap-3">
        <img
          src={imageSrc}
          alt={route.title || "线路"}
          className="h-16 w-24 shrink-0 rounded-lg object-cover bg-ink-100"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded bg-ink-900 px-1.5 py-0.5 text-white">
              {route.difficulty}
            </span>
            {route.holds_color && <ColorBadge color={route.holds_color} />}
          </div>
          <div className="mt-1 truncate text-sm font-semibold text-ink-900">
            {route.title || "（未命名线路）"}
          </div>
          <div className="mt-0.5 text-xs text-ink-500">
            {route.gym.name} · {route.gym.city}
          </div>
        </div>
      </div>
      {hasBeta && interaction && (
        <div className="mt-2 rounded-lg bg-ink-50 px-3 py-2">
          {interaction.comment?.trim() ? (
            <p className="whitespace-pre-wrap text-xs text-ink-800 line-clamp-4">
              {interaction.comment.trim()}
            </p>
          ) : null}
          <BetaMediaPreview media={interaction.media ?? []} />
        </div>
      )}
      <InteractionUpdatedRow iso={occurredAt} />
    </Link>
  );
}

export function UserFeedList({ items, preferThumb = false }: Props) {
  return (
    <div className="space-y-3">
      {items.map((item) => {
        if (item.kind === "gym_check_in") {
          const { gym } = item.gym_check_in;
          return (
            <Link
              to={gymPath(gym)}
              key={`check-in-${gym.id}-${item.occurred_at}`}
              className="block rounded-xl border border-ink-200 p-3 hover:border-ink-900"
            >
              <FeedActionBadge label="岩馆打卡" tone="checkin" />
              <div className="mt-2 flex items-start gap-3">
                <div className="flex h-16 w-24 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-800">
                  <span className="text-3xl" aria-hidden>
                    📍
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-ink-900">
                    在「{gym.name}」打卡
                  </div>
                  <div className="mt-0.5 text-xs text-ink-500">{gym.city}</div>
                  <InteractionUpdatedRow iso={item.occurred_at} />
                </div>
              </div>
            </Link>
          );
        }

        if (item.kind === "route_created") {
          return (
            <RouteFeedCard
              key={`created-${item.route_created.id}-${item.occurred_at}`}
              route={item.route_created}
              occurredAt={item.occurred_at}
              action={{ primary: "上传了线路", tone: "upload" }}
              preferThumb={preferThumb}
            />
          );
        }

        const row = item.route_interaction;
        const action = describeInteractionAction(row.interaction);
        return (
          <RouteFeedCard
            key={`${row.route.id}-${row.interaction.updated_at}`}
            route={row.route}
            occurredAt={item.occurred_at}
            action={action}
            interaction={row.interaction}
            preferThumb={preferThumb}
          />
        );
      })}
    </div>
  );
}
