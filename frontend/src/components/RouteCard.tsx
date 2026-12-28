import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { ROUTE_LIST_COVER_ASPECT } from "../constants/routeCover";
import { prefetchRouteDetail } from "../lib/routeQueryCache";
import { ColorBadge } from "./ColorBadge";
import { HOLDS_COLOR_HEX, type HoldsColor } from "../types";
import type { RouteListItem } from "../types";
import { gymPath, routePath } from "../utils/seoPaths";

interface Props {
  route: RouteListItem;
  eager?: boolean;
  /** 紧凑双列布局：隐藏岩馆/城市，难度与岩点颜色合并为彩色标签 */
  variant?: "default" | "compact";
  showCompleteToggle?: boolean;
  completePending?: boolean;
  onToggleComplete?: (routeId: string, nextCompleted: boolean) => void;
  showTryButton?: boolean;
  tryPending?: boolean;
  onTry?: (routeId: string) => void;
}

/** 完攀 redpoint 主色 */
const REDPOINT = "#E11D48";

const COMPACT_COVER_ASPECT = 5 / 4;

function isLightHex(hex: string): boolean {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.58;
}

function DifficultyColorBadge({
  difficulty,
  holdsColor,
  compact,
}: {
  difficulty: string;
  holdsColor?: HoldsColor | null;
  compact?: boolean;
}) {
  const bg = holdsColor ? HOLDS_COLOR_HEX[holdsColor] : "#0f172a";
  const light = isLightHex(bg);
  return (
    <span
      className={clsx(
        "inline-flex shrink-0 items-center rounded-full font-bold leading-none",
        compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-xs",
        holdsColor === "white" && "ring-1 ring-ink-200",
      )}
      style={{ backgroundColor: bg, color: light ? "#0f172a" : "#ffffff" }}
    >
      {difficulty}
    </span>
  );
}

function IconPerson({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
    </svg>
  );
}

function IconHeart({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
    </svg>
  );
}

function RouteCardStat({
  icon,
  value,
  label,
  compact,
}: {
  icon: ReactNode;
  value: number;
  label: string;
  compact?: boolean;
}) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-0.5 font-medium tabular-nums text-ink-500",
        compact ? "text-[10px]" : "text-[11px]",
      )}
      title={label}
    >
      <span className="text-ink-400">{icon}</span>
      {value}
    </span>
  );
}

function RouteCardStats({
  route,
  className,
  compact,
}: {
  route: RouteListItem;
  className?: string;
  compact?: boolean;
}) {
  const iconClass = compact ? "h-3 w-3" : "h-3.5 w-3.5";
  return (
    <div className={clsx("flex min-w-0 flex-1 items-center", compact ? "gap-1" : "gap-2", className)}>
      <RouteCardStat
        icon={<IconPerson className={iconClass} />}
        value={route.completed_count ?? 0}
        label="过线人数"
        compact={compact}
      />
      <RouteCardStat
        icon={<IconHeart className={iconClass} />}
        value={route.try_count}
        label="尝试次数"
        compact={compact}
      />
      <RouteCardStat
        icon={
          <span
            className={clsx(
              "inline-flex items-center justify-center font-bold leading-none",
              compact ? "h-3 w-3 text-[10px]" : "h-3.5 w-3.5 text-[11px]",
            )}
          >
            β
          </span>
        }
        value={route.comment_count}
        label="Beta 条数"
        compact={compact}
      />
    </div>
  );
}

function TryButton({
  tryCount,
  tryPending,
  onClick,
  compact,
}: {
  tryCount: number;
  tryPending: boolean;
  onClick: () => void;
  compact?: boolean;
}) {
  const [floats, setFloats] = useState<{ id: number }[]>([]);
  const size = compact ? "h-7 min-w-[2.5rem] px-1.5" : "h-8 min-w-[2.75rem] px-2";
  const text = compact ? "text-[10px]" : "text-[11px]";

  const handleClick = () => {
    const id = Date.now() + Math.random();
    setFloats((prev) => [...prev, { id }]);
    window.setTimeout(() => {
      setFloats((prev) => prev.filter((f) => f.id !== id));
    }, 700);
    onClick();
  };

  return (
    <span className="relative inline-flex shrink-0">
      <button
        type="button"
        disabled={tryPending}
        aria-label={`尝试 +1，已尝试 ${tryCount} 次`}
        title="Try +1"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          handleClick();
        }}
        className={clsx(
          "relative flex items-center justify-center gap-0.5 rounded-full border-2 font-semibold transition",
          size,
          text,
          "disabled:cursor-not-allowed disabled:opacity-60",
          tryCount > 0
            ? "border-transparent bg-rose-500 text-white shadow-sm hover:brightness-110"
            : "border-ink-200 bg-white text-ink-500 hover:border-rose-300 hover:text-rose-600",
        )}
      >
        <span>Try</span>
        {tryCount > 0 && (
          <span className="tabular-nums opacity-90">{tryCount}</span>
        )}
      </button>
      {floats.map((f) => (
        <span
          key={f.id}
          className="pointer-events-none absolute left-1/2 top-0 z-10 -translate-x-1/2 animate-try-plus text-xs font-bold text-rose-500"
          aria-hidden
        >
          +1
        </span>
      ))}
    </span>
  );
}

function CompleteToggleButton({
  completed,
  completePending,
  onClick,
  compact,
}: {
  completed: boolean;
  completePending: boolean;
  onClick: () => void;
  compact?: boolean;
}) {
  const size = compact ? "h-6 w-6" : "h-7 w-7";
  const icon = compact ? "h-3 w-3" : "h-3.5 w-3.5";
  return (
    <button
      type="button"
      disabled={completePending}
      aria-label={completed ? "取消完攀标记" : "标记 redpoint 完攀"}
      title={completed ? "取消完攀" : "标记完攀"}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
      className={clsx(
        "flex shrink-0 items-center justify-center rounded-full border-2 transition",
        size,
        "disabled:cursor-not-allowed disabled:opacity-60",
        completed
          ? "border-transparent text-white shadow-sm hover:brightness-110"
          : "border-ink-200 bg-white text-ink-300 hover:border-[#E11D48]/40 hover:text-[#E11D48]",
      )}
      style={completed ? { backgroundColor: REDPOINT } : undefined}
    >
      {completed ? (
        <svg
          viewBox="0 0 24 24"
          className={icon}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          aria-hidden
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
      ) : (
        <span className={clsx("rounded-full bg-ink-200", compact ? "h-1.5 w-1.5" : "h-2 w-2")} aria-hidden />
      )}
    </button>
  );
}

export function RouteCard({
  route,
  eager = false,
  variant = "default",
  showCompleteToggle = false,
  completePending = false,
  onToggleComplete,
  showTryButton = false,
  tryPending = false,
  onTry,
}: Props) {
  const qc = useQueryClient();
  const [loaded, setLoaded] = useState(false);
  const compact = variant === "compact";
  const completed = route.my_completed === true;
  const myTryCount = route.my_try_count ?? 0;
  const src = route.image_thumb_url || route.image_url;
  const warmRouteDetail = () => prefetchRouteDetail(qc, route.id);
  const routeHref = routePath(route);
  const gymHref = gymPath(route.gym);

  if (compact) {
    return (
      <div className="group overflow-hidden rounded-xl border border-ink-200 bg-white transition hover:border-ink-900 hover:shadow-sm">
        <Link
          to={routeHref}
          className="relative block"
          onMouseEnter={warmRouteDetail}
          onFocus={warmRouteDetail}
        >
          <div
            className="relative w-full overflow-hidden bg-ink-100"
            style={{ aspectRatio: COMPACT_COVER_ASPECT }}
          >
            {!loaded && (
              <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-ink-100 via-ink-50 to-ink-100" />
            )}
            <img
              src={src}
              alt={route.title || "线路主图"}
              loading={eager ? "eager" : "lazy"}
              decoding="async"
              // @ts-expect-error -- fetchPriority 是较新 HTML 属性
              fetchpriority={eager ? "high" : "low"}
              onLoad={() => setLoaded(true)}
              onError={() => setLoaded(true)}
              className={clsx(
                "h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]",
                loaded ? "opacity-100" : "opacity-0",
              )}
            />
            <div className="absolute left-1 top-1 flex max-w-[calc(100%-0.5rem)] flex-wrap items-center gap-0.5">
              <DifficultyColorBadge
                difficulty={route.difficulty}
                holdsColor={route.holds_color}
                compact
              />
              {route.status === "retired" && (
                <span className="rounded-full bg-black/55 px-1 py-px text-[9px] font-medium leading-none text-white backdrop-blur-sm">
                  下架
                </span>
              )}
            </div>
          </div>
        </Link>

        <div className="flex items-center gap-1 px-1.5 py-1">
          <Link
            to={routeHref}
            className="flex min-w-0 flex-1 items-center"
            onMouseEnter={warmRouteDetail}
            onFocus={warmRouteDetail}
          >
            <RouteCardStats route={route} compact />
          </Link>
          {showTryButton && onTry && (
            <TryButton
              tryCount={myTryCount}
              tryPending={tryPending}
              compact
              onClick={() => onTry(route.id)}
            />
          )}
          {showCompleteToggle && onToggleComplete && (
            <CompleteToggleButton
              completed={completed}
              completePending={completePending}
              compact
              onClick={() => onToggleComplete(route.id, !completed)}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="group overflow-hidden rounded-2xl border border-ink-200 bg-white transition hover:border-ink-900 hover:shadow-sm">
      <Link
        to={routeHref}
        className="block"
        onMouseEnter={warmRouteDetail}
        onFocus={warmRouteDetail}
      >
        <div
          className="relative w-full overflow-hidden bg-ink-100"
          style={{ aspectRatio: ROUTE_LIST_COVER_ASPECT }}
        >
          {!loaded && (
            <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-ink-100 via-ink-50 to-ink-100" />
          )}
          <img
            src={src}
            alt={route.title || "线路主图"}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            // @ts-expect-error -- fetchPriority 是较新 HTML 属性
            fetchpriority={eager ? "high" : "low"}
            onLoad={() => setLoaded(true)}
            onError={() => setLoaded(true)}
            className={clsx(
              "h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]",
              loaded ? "opacity-100" : "opacity-0",
            )}
          />
        </div>
      </Link>

      <div className="px-2.5 pb-2.5 pt-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Link
            to={routeHref}
            className="shrink-0 rounded-full bg-ink-900 px-2 py-0.5 text-xs font-bold leading-none text-white hover:bg-ink-800"
            onMouseEnter={warmRouteDetail}
            onFocus={warmRouteDetail}
          >
            {route.difficulty}
          </Link>
          {route.status === "retired" && (
            <span className="shrink-0 rounded-full bg-ink-100 px-1.5 py-0.5 text-[10px] font-medium text-ink-500">
              已下架
            </span>
          )}
          <p className="min-w-0 flex-1 truncate text-sm font-medium leading-snug text-ink-800">
            <Link
              to={gymHref}
              className="hover:text-ink-900 hover:underline"
            >
              {route.gym.name}
            </Link>
            <span className="font-normal text-ink-400"> · </span>
            <Link
              to={routeHref}
              className="font-normal text-ink-500 hover:text-ink-800 hover:underline"
              onMouseEnter={warmRouteDetail}
              onFocus={warmRouteDetail}
            >
              {route.gym.city}
            </Link>
          </p>
        </div>

        <div className="mt-1.5 flex min-h-[1.75rem] items-center gap-2">
          <Link
            to={routeHref}
            className="flex min-w-0 flex-1 items-center gap-2"
            onMouseEnter={warmRouteDetail}
            onFocus={warmRouteDetail}
          >
            {route.holds_color ? (
              <ColorBadge color={route.holds_color} size="sm" />
            ) : (
              <span className="shrink-0" aria-hidden />
            )}
            <RouteCardStats route={route} className="ml-auto" />
          </Link>
          {showTryButton && onTry && (
            <TryButton
              tryCount={myTryCount}
              tryPending={tryPending}
              onClick={() => onTry(route.id)}
            />
          )}
          {showCompleteToggle && onToggleComplete && (
            <CompleteToggleButton
              completed={completed}
              completePending={completePending}
              onClick={() => onToggleComplete(route.id, !completed)}
            />
          )}
        </div>
      </div>
    </div>
  );
}
