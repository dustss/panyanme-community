import clsx from "clsx";
import { Link } from "react-router-dom";
import type { BetaVoteChoice } from "../types";

function IconThumbUp({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className={className} aria-hidden>
      <path d="M10.993 2.308a1.25 1.25 0 0 0-2.086.128L6.32 7.002H3.75A2.25 2.25 0 0 0 1.5 9.252v6.5A2.25 2.25 0 0 0 3.75 18h9.573a2.25 2.25 0 0 0 2.205-1.79l1.204-6.02A2.25 2.25 0 0 0 15.58 7.5H12.5l-.507-3.192Z" />
    </svg>
  );
}

function IconThumbDown({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className={className} aria-hidden>
      <path d="M9.007 17.692a1.25 1.25 0 0 0 2.086-.128l2.587-4.566H16.25A2.25 2.25 0 0 0 18.5 10.758v-6.5A2.25 2.25 0 0 0 16.25 2H6.677a2.25 2.25 0 0 0-2.205 1.79l-1.204 6.02A2.25 2.25 0 0 0 4.42 12.5H7.5l.507 3.192Z" />
    </svg>
  );
}

function nextVote(
  current: BetaVoteChoice | null | undefined,
  target: BetaVoteChoice
): BetaVoteChoice | null {
  return current === target ? null : target;
}

export function BetaVoteBar({
  likeCount,
  dislikeCount,
  viewerVote,
  disabled,
  isOwnBeta,
  loginTo,
  isLoggedIn,
  onVote,
}: {
  likeCount: number;
  dislikeCount: number;
  viewerVote?: BetaVoteChoice | null;
  disabled?: boolean;
  isOwnBeta?: boolean;
  loginTo: string;
  isLoggedIn: boolean;
  onVote: (vote: BetaVoteChoice | null) => void;
}) {
  const score = likeCount - dislikeCount;

  if (isOwnBeta) {
    return (
      <div
        className="flex flex-wrap items-center gap-2 text-xs text-ink-500"
        title="自己的 Beta 不能投票"
      >
        <span className="inline-flex items-center gap-1 rounded-full bg-ink-50 px-2 py-0.5 tabular-nums">
          <IconThumbUp className="h-3.5 w-3.5 text-emerald-600" />
          {likeCount}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-ink-50 px-2 py-0.5 tabular-nums">
          <IconThumbDown className="h-3.5 w-3.5 text-rose-500" />
          {dislikeCount}
        </span>
        {score !== 0 && (
          <span className="text-[11px] text-ink-400">净赞 {score > 0 ? `+${score}` : score}</span>
        )}
      </div>
    );
  }

  const voteButtonClass = (active: boolean, tone: "up" | "down") =>
    clsx(
      "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums transition",
      disabled && "opacity-60",
      active
        ? tone === "up"
          ? "border-emerald-300 bg-emerald-50 text-emerald-800"
          : "border-rose-300 bg-rose-50 text-rose-800"
        : "border-ink-200 bg-white text-ink-600 hover:border-ink-300 hover:bg-ink-50"
    );

  const handleClick = (target: BetaVoteChoice) => {
    if (!isLoggedIn) return;
    if (disabled) return;
    onVote(nextVote(viewerVote, target));
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {!isLoggedIn ? (
        <Link to={loginTo} className="text-xs text-brand-700 hover:underline">
          登录后可赞踩
        </Link>
      ) : null}
      <button
        type="button"
        className={voteButtonClass(viewerVote === "like", "up")}
        disabled={disabled || !isLoggedIn}
        aria-pressed={viewerVote === "like"}
        aria-label={`点赞，当前 ${likeCount} 赞`}
        onClick={() => handleClick("like")}
      >
        <IconThumbUp className="h-3.5 w-3.5" />
        {likeCount}
      </button>
      <button
        type="button"
        className={voteButtonClass(viewerVote === "dislike", "down")}
        disabled={disabled || !isLoggedIn}
        aria-pressed={viewerVote === "dislike"}
        aria-label={`点踩，当前 ${dislikeCount} 踩`}
        onClick={() => handleClick("dislike")}
      >
        <IconThumbDown className="h-3.5 w-3.5" />
        {dislikeCount}
      </button>
    </div>
  );
}
