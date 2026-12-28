import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import { useMutation } from "@tanstack/react-query";
import { upsertBetaVote } from "../api/interactions";
import { describeApiFailure, isApiUnauthorized } from "../api/client";
import { useRequireAuth } from "../hooks/useRequireAuth";
import { FollowButton } from "./FollowButton";
import { AvatarWithFrame } from "./AvatarWithFrame";
import { UserDisplayName } from "./UserDisplayName";
import { betaCommentAnchorId } from "./BetaMediaGallery";
import type { BetaSquareItem, BetaVoteChoice } from "../types";
import { useAuth } from "../auth/AuthContext";

function IconThumbUp({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M12.993 2.308a1.25 1.25 0 0 0-2.086.128L7.32 7.002H4.75A2.25 2.25 0 0 0 2.5 9.252v6.5A2.25 2.25 0 0 0 4.75 18h9.573a2.25 2.25 0 0 0 2.205-1.79l1.204-6.02A2.25 2.25 0 0 0 17.58 7.5H14.5l-.507-3.192Z" />
    </svg>
  );
}

function IconThumbDown({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M11.007 21.692a1.25 1.25 0 0 0 2.086-.128l2.587-4.566H18.25A2.25 2.25 0 0 0 20.5 13.758v-6.5A2.25 2.25 0 0 0 18.25 4H8.677a2.25 2.25 0 0 0-2.205 1.79l-1.204 6.02A2.25 2.25 0 0 0 5.42 10.5H8.5l.507 3.192Z" />
    </svg>
  );
}

function nextVote(
  current: BetaVoteChoice | null | undefined,
  target: BetaVoteChoice,
): BetaVoteChoice | null {
  return current === target ? null : target;
}

interface Props {
  item: BetaSquareItem;
  isActive: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onVoteChange: (patch: {
    like_count: number;
    dislike_count: number;
    viewer_vote: BetaVoteChoice | null;
  }) => void;
  onFollowingChange: (isFollowing: boolean) => void;
}

export function BetaSquareSlide({
  item,
  isActive,
  muted,
  onToggleMute,
  onVoteChange,
  onFollowingChange,
}: Props) {
  const { user } = useAuth();
  const { redirectIfUnauthorized } = useRequireAuth();
  const slideRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [loadError, setLoadError] = useState(false);
  const [following, setFollowing] = useState(item.viewer_is_following === true);

  useEffect(() => {
    setFollowing(item.viewer_is_following === true);
  }, [item.viewer_is_following]);

  const voteMut = useMutation({
    mutationFn: (vote: BetaVoteChoice | null) =>
      upsertBetaVote(item.route_id, item.beta_author.id, vote),
    onSuccess: (data) => {
      onVoteChange({
        like_count: data.like_count,
        dislike_count: data.dislike_count,
        viewer_vote: data.viewer_vote ?? null,
      });
    },
    onError: (err) => {
      redirectIfUnauthorized(err);
    },
  });
  const voteError =
    voteMut.isError && voteMut.error && !isApiUnauthorized(voteMut.error)
      ? describeApiFailure(voteMut.error, "投票失败")
      : null;

  const isOwnBeta = user?.id === item.beta_author.id;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (isActive) {
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [isActive]);

  useEffect(() => {
    const video = videoRef.current;
    if (video) video.muted = muted;
  }, [muted]);

  const handleVote = useCallback(
    (target: BetaVoteChoice) => {
      if (!user || isOwnBeta || voteMut.isPending) return;
      voteMut.mutate(nextVote(item.viewer_vote, target));
    },
    [user, isOwnBeta, voteMut, item.viewer_vote],
  );

  const routeLabel =
    item.route_title.trim() ||
    `${item.route_difficulty} · ${item.gym_name}`;
  const routeHref = `/routes/${item.route_id}#${betaCommentAnchorId(item.beta_author.id)}`;

  return (
    <div
      ref={slideRef}
      className="relative h-[100dvh] w-full shrink-0 snap-start snap-always bg-black"
    >
      {loadError ? (
        <div className="flex h-full items-center justify-center px-6 text-center text-sm text-white/70">
          视频加载失败，上滑看下一条
        </div>
      ) : (
        <button
          type="button"
          className="absolute inset-0 z-0"
          aria-label={muted ? "取消静音" : "静音"}
          onClick={onToggleMute}
        >
          <video
            ref={videoRef}
            src={item.video.public_url}
            poster={item.video.thumb_url ?? undefined}
            playsInline
            loop
            muted={muted}
            preload={isActive ? "auto" : "metadata"}
            className="h-full w-full object-contain"
            onError={() => setLoadError(true)}
          />
        </button>
      )}

      {muted && !loadError && (
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/50 px-3 py-1.5 text-xs text-white">
          点击取消静音
        </div>
      )}

      {/* 右侧互动栏 */}
      <div className="absolute bottom-28 right-3 z-20 flex flex-col items-center gap-4">
        <Link
          to={`/u/${encodeURIComponent(item.beta_author.username)}`}
          className="flex flex-col items-center gap-1"
        >
          <AvatarWithFrame
            src={item.beta_author.avatar_url}
            alt=""
            fallbackLetter={item.beta_author.username.slice(0, 1).toUpperCase()}
            frameKey={item.beta_author.equipped_avatar_frame_key}
            sizeClass="h-11 w-11 border-2 border-white"
          />
        </Link>

        {!isOwnBeta && (
          <>
            <button
              type="button"
              className={clsx(
                "flex flex-col items-center gap-0.5 text-white",
                item.viewer_vote === "like" && "text-emerald-300",
              )}
              disabled={!user || voteMut.isPending}
              aria-label={`点赞 ${item.like_count}`}
              onClick={() => handleVote("like")}
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/40 backdrop-blur-sm">
                <IconThumbUp className="h-6 w-6" />
              </span>
              <span className="text-xs tabular-nums">{item.like_count}</span>
            </button>
            <button
              type="button"
              className={clsx(
                "flex flex-col items-center gap-0.5 text-white",
                item.viewer_vote === "dislike" && "text-rose-300",
              )}
              disabled={!user || voteMut.isPending}
              aria-label={`点踩 ${item.dislike_count}`}
              onClick={() => handleVote("dislike")}
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/40 backdrop-blur-sm">
                <IconThumbDown className="h-6 w-6" />
              </span>
              <span className="text-xs tabular-nums">{item.dislike_count}</span>
            </button>
          </>
        )}

        {isOwnBeta && (
          <div className="text-center text-[10px] text-white/60">
            <p>赞 {item.like_count}</p>
            <p>踩 {item.dislike_count}</p>
          </div>
        )}
        {voteError ? (
          <p className="max-w-[4.5rem] text-center text-[10px] text-rose-200">{voteError}</p>
        ) : null}
      </div>

      {/* 左下信息 */}
      <div className="absolute bottom-0 left-0 right-16 z-20 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-4 pb-8 pt-16">
        <div className="flex items-center gap-2">
          <Link to={`/u/${encodeURIComponent(item.beta_author.username)}`} className="min-w-0 truncate">
            <UserDisplayName user={item.beta_author} className="text-sm font-semibold text-white" />
          </Link>
          {user && !isOwnBeta && (
            <FollowButton
              username={item.beta_author.username}
              isFollowing={following}
              confirmUnfollow={false}
              onFollowingChange={(next) => {
                setFollowing(next);
                onFollowingChange(next);
              }}
            />
          )}
          {!user && (
            <Link
              to={`/login?redirect=${encodeURIComponent("/feed/beta-square")}`}
              className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs text-white"
            >
              登录互动
            </Link>
          )}
        </div>
        <Link to={routeHref} className="mt-2 block text-sm text-white/90 hover:underline">
          {item.route_difficulty} · {item.gym_name}
          {item.route_title.trim() ? ` · ${item.route_title}` : ""}
        </Link>
        {item.comment ? (
          <p className="mt-2 line-clamp-3 text-sm text-white/80">{item.comment}</p>
        ) : (
          <p className="mt-2 text-sm text-white/50">{routeLabel}</p>
        )}
      </div>
    </div>
  );
}
