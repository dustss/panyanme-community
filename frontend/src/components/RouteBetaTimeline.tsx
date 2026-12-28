import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchPuzzleSolutions, upsertBrainSolutionVote } from "../api/brainClimbing";
import { listBetaPosts, upsertBetaPostVote } from "../api/interactions";
import { useAuth } from "../auth/AuthContext";
import { describeApiFailure } from "../api/client";
import { AvatarWithFrame } from "./AvatarWithFrame";
import { FollowButton } from "./FollowButton";
import { UserDisplayName } from "./UserDisplayName";
import { BetaMediaGallery, betaCommentAnchorId } from "./BetaMediaGallery";
import { BetaVoteBar } from "./BetaVoteBar";
import { stepChipColor } from "./BrainSolutionReplay";
import type {
  BetaPostListResponse,
  BetaPostOut,
  BetaVoteChoice,
  BrainSolution,
  BrainSolutionListResponse,
  PuzzleDetail,
  PuzzleHold,
  UserBrief,
} from "../types";
import { isBrainChord } from "../types";
import { stepLabel, stepMoves, stepUniqueAgainstBaseline } from "../utils/brainClimbing";

function brainAuthorBrief(s: BrainSolution): UserBrief | null {
  if (s.author) return s.author;
  if (!s.author_username) return null;
  return {
    id: s.author_user_id || "",
    username: s.author_username,
    nickname: s.author_username,
    avatar_url: s.author_avatar_url,
  };
}

type TimelinePost = {
  type: "post";
  at: number;
  post: BetaPostOut;
};

type TimelineBrain = {
  type: "brain";
  at: number;
  solution: BrainSolution;
};

type TimelineItem = TimelinePost | TimelineBrain;

function sourceLabel(source: string) {
  if (source === "video") return "视频";
  if (source === "challenge") return "挑战";
  return "文字";
}

function BrainMoveChips({
  moves,
  baseline,
}: {
  moves: BrainSolution["moves"];
  baseline?: BrainSolution["moves"] | null;
}) {
  return (
    <div className="mt-2 flex flex-wrap gap-1">
      {moves.map((step, j) => {
        const vsBaseline =
          baseline &&
          baseline !== moves &&
          stepUniqueAgainstBaseline(step, baseline);
        return (
          <span
            key={j}
            className={`rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-900 ${
              vsBaseline ? "ring-2 ring-ink-400" : ""
            }`}
            style={{
              background: stepChipColor(step),
              opacity: baseline && baseline !== moves && !vsBaseline ? 0.4 : 1,
            }}
            title={
              vsBaseline
                ? `相对主流不同 · ${stepLabel(step)}`
                : stepLabel(step)
            }
          >
            {isBrainChord(step)
              ? `同时×${stepMoves(step).length}`
              : stepLabel(step)}
          </span>
        );
      })}
    </div>
  );
}

function BrainScoreChips({ sol }: { sol: BrainSolution }) {
  if (
    sol.feasibility_score == null &&
    sol.stability_score == null &&
    sol.intensity_score == null
  ) {
    return null;
  }
  return (
    <div className="mt-1.5 flex flex-wrap gap-1 text-[10px]">
      {sol.feasibility_score != null && (
        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-800">
          可行 {sol.feasibility_score}
        </span>
      )}
      {sol.stability_score != null && (
        <span className="rounded bg-sky-50 px-1.5 py-0.5 text-sky-800">
          稳定 {sol.stability_score}
        </span>
      )}
      {sol.intensity_score != null && (
        <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-900">
          强度 {sol.intensity_score}
        </span>
      )}
    </div>
  );
}

export function RouteBetaTimeline({
  routeId,
  hasBrainPuzzle,
  puzzle,
  activeReplayId,
  compareIds = [],
  onCompareChange,
  onReplayBrain,
  onStopReplay,
  routePathForShare,
  routeTitle,
  gymName,
  difficulty,
  loginTo,
}: {
  routeId: string;
  hasBrainPuzzle: boolean;
  /** 详情页已预取的岩点题；避免时间线重复请求 */
  puzzle?: PuzzleDetail | null;
  activeReplayId?: string | null;
  compareIds?: string[];
  onCompareChange?: (pair: { a: BrainSolution; b: BrainSolution } | null) => void;
  onReplayBrain?: (solution: BrainSolution) => void;
  onStopReplay?: () => void;
  routePathForShare: string;
  routeTitle: string;
  gymName: string;
  difficulty: string;
  loginTo: string;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [voteError, setVoteError] = useState<string | null>(null);
  const selectedCompareIds = compareIds;

  const posts = useQuery({
    queryKey: ["route", routeId, "beta-posts"],
    queryFn: () => listBetaPosts(routeId, 1, 40),
  });

  const solutions = useQuery({
    queryKey: ["route", routeId, "brain-solutions"],
    queryFn: () => fetchPuzzleSolutions(routeId, 1, 40),
    enabled: hasBrainPuzzle,
  });

  const postVote = useMutation({
    mutationFn: (input: { postId: string; value: BetaVoteChoice | null }) =>
      upsertBetaPostVote(routeId, input.postId, input.value),
    onMutate: () => setVoteError(null),
    onSuccess: (data, vars) => {
      qc.setQueryData<BetaPostListResponse>(["route", routeId, "beta-posts"], (old) => {
        if (!old) return old;
        return {
          ...old,
          items: old.items.map((p) =>
            p.id === vars.postId
              ? {
                  ...p,
                  like_count: data.like_count,
                  dislike_count: data.dislike_count,
                  viewer_vote: data.viewer_vote,
                }
              : p,
          ),
        };
      });
    },
    onError: (err) => setVoteError(describeApiFailure(err, "投票失败")),
  });

  const brainVote = useMutation({
    mutationFn: (input: { solutionId: string; value: BetaVoteChoice | null }) =>
      upsertBrainSolutionVote(routeId, input.solutionId, input.value),
    onMutate: () => setVoteError(null),
    onSuccess: (data, vars) => {
      qc.setQueryData<BrainSolutionListResponse>(
        ["route", routeId, "brain-solutions"],
        (old) => {
          if (!old) return old;
          return {
            ...old,
            items: old.items.map((s) =>
              s.id === vars.solutionId
                ? {
                    ...s,
                    like_count: data.like_count,
                    dislike_count: data.dislike_count,
                    viewer_vote: data.viewer_vote,
                  }
                : s,
            ),
          };
        },
      );
    },
    onError: (err) => setVoteError(describeApiFailure(err, "投票失败")),
  });

  const items = useMemo(() => {
    const out: TimelineItem[] = [];
    for (const p of posts.data?.items ?? []) {
      // 时间线只展示带视频的 Beta
      const hasVideo = (p.media ?? []).some((m) => m.kind === "video" && !!m.public_url);
      if (!hasVideo) continue;
      out.push({ type: "post", at: Date.parse(p.created_at), post: p });
    }
    for (const s of solutions.data?.items ?? []) {
      out.push({ type: "brain", at: Date.parse(s.created_at), solution: s });
    }
    out.sort((a, b) => b.at - a.at);
    return out;
  }, [posts.data, solutions.data]);

  const holds: PuzzleHold[] = puzzle?.holds ?? [];
  const canReplay = !!puzzle?.image_url && holds.length > 0;
  const loading =
    posts.isLoading || (hasBrainPuzzle && solutions.isLoading);

  const brainById = useMemo(() => {
    const map = new Map<string, BrainSolution>();
    for (const s of solutions.data?.items ?? []) map.set(s.id, s);
    return map;
  }, [solutions.data]);

  const baselineMoves = useMemo(() => {
    const list = solutions.data?.items ?? [];
    if (list.length === 0) return null;
    const best = [...list].sort(
      (a, b) => (b.like_count ?? 0) - (a.like_count ?? 0),
    )[0];
    return best?.moves ?? null;
  }, [solutions.data]);

  const [pickIds, setPickIds] = useState<string[]>([]);

  useEffect(() => {
    if (!onCompareChange) return;
    if (selectedCompareIds.length === 0) {
      setPickIds((prev) => (prev.length ? [] : prev));
      return;
    }
    if (selectedCompareIds.length === 2) {
      setPickIds(selectedCompareIds);
    }
  }, [onCompareChange, selectedCompareIds]);

  const displayPickIds =
    onCompareChange && selectedCompareIds.length === 2
      ? selectedCompareIds
      : pickIds;

  const toggleCompare = (id: string) => {
    const current = displayPickIds;
    const next = current.includes(id)
      ? current.filter((x) => x !== id)
      : current.length >= 2
        ? [current[1], id]
        : [...current, id];
    setPickIds(next);
    if (!onCompareChange) return;
    if (next.length === 2) {
      const a = brainById.get(next[0]);
      const b = brainById.get(next[1]);
      if (a && b) onCompareChange({ a, b });
      else onCompareChange(null);
    } else {
      onCompareChange(null);
    }
  };

  return (
    <section className="mt-6">
      <h2 className="text-sm font-semibold text-ink-900">
        Beta 时间线
        {!loading && (
          <span className="ml-1 font-normal text-ink-500">（{items.length}）</span>
        )}
      </h2>
      <p className="mt-1 text-xs text-ink-500">
        视频 Beta 与脑攀解法按时间混排；点「回放」看动作，勾选两套脑攀可对比差异。
      </p>
      {hasBrainPuzzle && onCompareChange && (
        <div
          className={`mt-2 rounded-lg px-2.5 py-2 text-[11px] ${
            displayPickIds.length === 2
              ? "bg-sky-50 text-sky-900 ring-1 ring-sky-200"
              : "bg-ink-50 text-ink-600"
          }`}
        >
          {displayPickIds.length === 2
            ? "已选 2 套 · 上方显示共有 / 仅 A / 仅 B"
            : displayPickIds.length === 1
              ? "再选一套脑攀解法开始对比"
              : "在脑攀条目左侧勾选两套即可对比"}
          {displayPickIds.length > 0 && (
            <button
              type="button"
              className="ml-2 underline"
              onClick={() => {
                setPickIds([]);
                onCompareChange(null);
              }}
            >
              清除
            </button>
          )}
        </div>
      )}
      {voteError && (
        <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          {voteError}
        </p>
      )}

      <div className="mt-3 space-y-3">
        {loading && (
          <div className="space-y-3">
            {[0, 1].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-2xl bg-ink-100" />
            ))}
          </div>
        )}

        {!loading && items.length === 0 && (
          <div className="rounded-2xl border border-dashed border-ink-300 bg-white px-4 py-8 text-center text-sm text-ink-500">
            还没有 Beta。
            {hasBrainPuzzle && (
              <>
                {" "}
                <Link to={`/brain/${routeId}`} className="text-ink-800 underline">
                  去脑攀
                </Link>
                ，或上传视频 / 完成 4 分钟挑战。
              </>
            )}
            {!hasBrainPuzzle && "上传视频或完成 4 分钟挑战来分享。"}
          </div>
        )}

        {!loading &&
          items.map((item) => {
            if (item.type === "post") {
              const p = item.post;
              const media = p.media ?? [];
              const videos = media.filter((m) => m.kind === "video" && !!m.public_url);
              const isOwn = user?.id === p.user.id;
              const text = (p.body_text || "").trim();
              return (
                <article
                  key={`post-${p.id}`}
                  id={betaCommentAnchorId(p.user.id)}
                  className="rounded-2xl border border-ink-200 bg-white p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link
                      to={`/u/${p.user.username}`}
                      className="inline-flex items-center gap-2 text-sm text-ink-800 hover:underline"
                    >
                      <AvatarWithFrame
                        src={p.user.avatar_url}
                        alt=""
                        fallbackLetter={p.user.nickname}
                        frameKey={p.user.equipped_avatar_frame_key}
                        sizeClass="h-7 w-7"
                      />
                      <UserDisplayName user={p.user} />
                      <span className="rounded bg-ink-50 px-1.5 py-0.5 text-[10px] font-medium text-ink-600">
                        {sourceLabel(p.source)}
                      </span>
                    </Link>
                    <time className="text-[11px] text-ink-400" dateTime={p.created_at}>
                      {new Date(p.created_at).toLocaleString("zh-CN")}
                    </time>
                  </div>
                  {text && (
                    <p className="mt-2 whitespace-pre-wrap text-sm text-ink-800">{text}</p>
                  )}
                  {videos.length > 0 && (
                    <div className="mt-2">
                      <BetaMediaGallery
                        media={videos}
                        share={{
                          routePath: routePathForShare,
                          routeTitle,
                          gymName,
                          difficulty,
                          betaAuthor: p.user.nickname || p.user.username,
                          betaUserId: p.user.id,
                        }}
                      />
                    </div>
                  )}
                  <div className="mt-2">
                    <BetaVoteBar
                      likeCount={p.like_count ?? 0}
                      dislikeCount={p.dislike_count ?? 0}
                      viewerVote={p.viewer_vote}
                      isOwnBeta={isOwn}
                      loginTo={loginTo}
                      isLoggedIn={!!user}
                      disabled={postVote.isPending}
                      onVote={(value) => postVote.mutate({ postId: p.id, value })}
                    />
                  </div>
                </article>
              );
            }

            const s = item.solution;
            const playing = activeReplayId === s.id;
            const author = brainAuthorBrief(s);
            const isOwn = !!user?.id && !!s.author_user_id && user.id === s.author_user_id;
            const compareSlot =
              displayPickIds[0] === s.id
                ? "A"
                : displayPickIds[1] === s.id
                  ? "B"
                  : null;
            return (
              <article
                key={`brain-${s.id}`}
                className={`rounded-2xl border bg-white p-3 ${
                  compareSlot === "A"
                    ? "border-cyan-400 ring-2 ring-cyan-200"
                    : compareSlot === "B"
                      ? "border-amber-400 ring-2 ring-amber-200"
                      : playing
                        ? "border-sky-400 ring-2 ring-sky-200"
                        : "border-ink-200"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex min-w-0 flex-wrap items-center gap-2 text-sm text-ink-800">
                    {onCompareChange && (
                      <button
                        type="button"
                        onClick={() => toggleCompare(s.id)}
                        aria-pressed={compareSlot != null}
                        className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                          compareSlot === "A"
                            ? "bg-cyan-500 text-white"
                            : compareSlot === "B"
                              ? "bg-amber-400 text-ink-950"
                              : "bg-ink-100 text-ink-700"
                        }`}
                      >
                        {compareSlot ?? "对比"}
                      </button>
                    )}
                    {author ? (
                      <Link
                        to={`/u/${encodeURIComponent(author.username)}`}
                        className="inline-flex min-w-0 items-center gap-2 hover:underline"
                      >
                        <AvatarWithFrame
                          src={author.avatar_url}
                          alt=""
                          fallbackLetter={author.nickname}
                          frameKey={author.equipped_avatar_frame_key}
                          sizeClass="h-7 w-7"
                        />
                        <UserDisplayName user={author} />
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-2">
                        <AvatarWithFrame
                          src={s.author_avatar_url}
                          alt=""
                          fallbackLetter="岩"
                          sizeClass="h-7 w-7"
                        />
                        <span className="font-medium">岩友</span>
                      </span>
                    )}
                    <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-800">
                      脑攀
                    </span>
                    {user && author && !isOwn && (
                      <FollowButton
                        username={author.username}
                        isFollowing={s.viewer_is_following === true}
                        confirmUnfollow={false}
                        onFollowingChange={(next) => {
                          qc.setQueryData<BrainSolutionListResponse>(
                            ["route", routeId, "brain-solutions"],
                            (old) => {
                              if (!old) return old;
                              return {
                                ...old,
                                items: old.items.map((item) =>
                                  item.author_user_id === s.author_user_id
                                    ? { ...item, viewer_is_following: next }
                                    : item,
                                ),
                              };
                            },
                          );
                        }}
                      />
                    )}
                  </div>
                  <time className="text-[11px] text-ink-400" dateTime={s.created_at}>
                    {new Date(s.created_at).toLocaleString("zh-CN")}
                  </time>
                </div>
                <p className="mt-2 text-sm text-ink-700">
                  {s.move_count} 步解法
                  {s.from_completer ? " · 完攀者" : ""}
                </p>
                <BrainScoreChips sol={s} />
                <BrainMoveChips
                  moves={s.moves}
                  baseline={
                    baselineMoves && s.moves !== baselineMoves ? baselineMoves : null
                  }
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-primary text-xs"
                    disabled={!canReplay || !onReplayBrain}
                    onClick={() => {
                      if (playing) onStopReplay?.();
                      else onReplayBrain?.(s);
                    }}
                  >
                    {playing ? "收起回放" : "回放"}
                  </button>
                  <Link to={`/brain/${routeId}`} className="btn text-xs">
                    自己脑攀
                  </Link>
                </div>
                <div className="mt-2">
                  <BetaVoteBar
                    likeCount={s.like_count ?? 0}
                    dislikeCount={s.dislike_count ?? 0}
                    viewerVote={s.viewer_vote}
                    isOwnBeta={isOwn}
                    loginTo={loginTo}
                    isLoggedIn={!!user}
                    disabled={brainVote.isPending}
                    onVote={(value) =>
                      brainVote.mutate({ solutionId: s.id, value })
                    }
                  />
                </div>
              </article>
            );
          })}
      </div>
    </section>
  );
}
