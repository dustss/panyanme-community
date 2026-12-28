import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { ErrorBlock } from "../components/Loading";
import { useAuth } from "../auth/AuthContext";
import { describeApiFailure } from "../api/client";
import { fetchPuzzle } from "../api/brainClimbing";
import { deleteRoute, getRoute } from "../api/routes";
import { createBetaPost, incrementRouteTry, upsertInteraction } from "../api/interactions";
import { BetaMediaEditor, type BetaMediaMode } from "../components/BetaMediaEditor";
import { AvatarWithFrame } from "../components/AvatarWithFrame";
import { UserDisplayName } from "../components/UserDisplayName";
import { BrainClimbWall } from "../components/BrainClimbWall";
import { BrainSolutionComparePanel } from "../components/BrainSolutionComparePanel";
import { HeroBrainReplay } from "../components/BrainSolutionReplay";
import { RouteChallengeMode } from "../components/RouteChallengeMode";
import { RouteBetaTimeline } from "../components/RouteBetaTimeline";
import { routeDetailPlaceholder } from "../lib/routeQueryCache";
import { scrollPageToTop } from "../utils/scrollPageToTop";
import { useMpSharePage } from "../hooks/useMpSharePage";
import { syncOnboardingAfterAction } from "../utils/onboardingSync";
import { applySeo, breadcrumbJsonLd } from "../utils/seo";
import { cityPath, extractUuidPrefix, gymPath, routePath } from "../utils/seoPaths";
import type { BetaMediaOut, BrainSolution } from "../types";
import { isBetaVideoAwaitingServer } from "../utils/betaVideoUpload";
import { type ChallengeSessionSummary } from "../utils/routeChallengeBeta";
import { EMPTY_BODY, diffSolutions } from "../utils/brainClimbing";

function videoOnlyFromMedia(media: BetaMediaOut[]): BetaMediaOut[] {
  return media.filter((m) => m.kind === "video");
}

export function RouteDetail({ shell = false }: { shell?: boolean }) {
  const { routeRef } = useParams<{ routeRef: string }>();
  const nav = useNavigate();
  const loc = useLocation();
  const backTarget =
    (loc.state as { backTarget?: string } | null)?.backTarget ?? (shell ? "/routes" : "/");
  const qc = useQueryClient();
  const { user, refreshMe } = useAuth();
  const routeId = extractUuidPrefix(routeRef);

  const route = useQuery({
    queryKey: ["route", routeId],
    queryFn: () => getRoute(routeId!),
    enabled: !!routeId,
    placeholderData: () => (routeId ? routeDetailPlaceholder(qc, routeId) : undefined),
    staleTime: 30_000,
  });

  const upsert = useMutation({
    mutationFn: (input: Parameters<typeof upsertInteraction>[1]) =>
      upsertInteraction(routeId!, input),
    onMutate: () => setUploadError(null),
    onSuccess: async (data) => {
      qc.invalidateQueries({ queryKey: ["route", routeId] });
      qc.invalidateQueries({ queryKey: ["routes"] });
      await syncOnboardingAfterAction(qc, refreshMe, data.xp_award);
    },
    onError: (err) => setUploadError(describeApiFailure(err, "保存失败")),
  });

  const createPost = useMutation({
    mutationFn: (input: Parameters<typeof createBetaPost>[1]) =>
      createBetaPost(routeId!, input),
    onMutate: () => setUploadError(null),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["route", routeId] });
      qc.invalidateQueries({ queryKey: ["route", routeId, "beta-posts"] });
      qc.invalidateQueries({ queryKey: ["routes"] });
    },
    onError: (err) => setUploadError(describeApiFailure(err, "发布 Beta 失败")),
  });

  const tryRoute = useMutation({
    mutationFn: () => incrementRouteTry(routeId!),
    onSuccess: async (data) => {
      qc.setQueryData(["route", routeId], (old: typeof route.data) => {
        if (!old) return old;
        return {
          ...old,
          try_count: data.route_try_count,
          my_try_count: data.my_try_count,
          my_interaction: {
            completed: data.completed,
            try_count: data.try_count,
            comment: data.comment,
            updated_at: data.updated_at,
            xp_award: data.xp_award,
            media: data.media,
          },
        };
      });
      qc.invalidateQueries({ queryKey: ["routes"] });
      await syncOnboardingAfterAction(qc, refreshMe, data.xp_award);
    },
  });

  const removeRoute = useMutation({
    mutationFn: () => deleteRoute(routeId!),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["routes"] });
      nav(backTarget);
    },
  });

  const [challengeOpen, setChallengeOpen] = useState(false);
  const [draftMedia, setDraftMedia] = useState<BetaMediaOut[] | null>(null);
  const [mediaMode, setMediaMode] = useState<BetaMediaMode>("none");
  const [betaMediaUploading, setBetaMediaUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadHint, setUploadHint] = useState<string | null>(null);
  const [activeBrainReplay, setActiveBrainReplay] = useState<BrainSolution | null>(null);
  const [brainCompare, setBrainCompare] = useState<{
    a: BrainSolution;
    b: BrainSolution;
  } | null>(null);

  const brainCompareDiff = useMemo(
    () => (brainCompare ? diffSolutions(brainCompare.a.moves, brainCompare.b.moves) : null),
    [brainCompare],
  );

  const detail = route.data;
  const puzzle = useQuery({
    queryKey: ["puzzle", routeId],
    queryFn: () => fetchPuzzle(routeId!),
    enabled: !!routeId && !!detail?.has_brain_puzzle,
    staleTime: 60_000,
  });

  useEffect(() => {
    setActiveBrainReplay(null);
    setBrainCompare(null);
  }, [routeId]);
  useMpSharePage(
    detail
      ? {
          path: routePath(detail),
          title: detail.title?.trim()
            ? `${detail.title.trim()} · ${detail.difficulty} · 攀岩么`
            : `${detail.difficulty} · ${detail.gym.name} · 攀岩么`,
        }
      : null,
  );
  const isPreview = route.isPlaceholderData;
  const showSkeleton = route.isLoading && !detail;
  const heroImageSrc = detail?.image_url || detail?.image_thumb_url || undefined;
  // 每次上传都是新帖：编辑器不回填历史媒体，避免「发过一次就永远占着槽」
  const editingMedia = draftMedia ?? [];
  const mediaDirty = editingMedia.length > 0;
  const loginTo = `/login?redirect=${encodeURIComponent(loc.pathname + loc.search)}`;

  useEffect(() => {
    if (betaMediaUploading) return;
    setDraftMedia(null);
    setMediaMode("none");
  }, [routeId]);

  useEffect(() => {
    const hash = loc.hash.replace(/^#/, "");
    if (hash.startsWith("beta-")) return;
    scrollPageToTop();
  }, [routeId]);

  useEffect(() => {
    const hash = loc.hash.replace(/^#/, "");
    if (!hash.startsWith("beta-")) return;
    const timer = window.setTimeout(() => {
      document.getElementById(hash)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loc.hash, detail?.id]);

  useEffect(() => {
    if (!detail) return;
    const canonicalPath = routePath(detail);
    if (window.location.pathname !== canonicalPath) {
      nav(canonicalPath, { replace: true });
    }
  }, [detail, nav]);

  useEffect(() => {
    if (!detail) return;
    applySeo({
      title: detail.title?.trim()
        ? `${detail.title.trim()} · ${detail.difficulty}`
        : `${detail.difficulty} · ${detail.gym.name}`,
      description: `${detail.gym.city} · ${detail.gym.name} · ${detail.difficulty}`,
      path: routePath(detail),
      image: detail.image_url || detail.image_thumb_url || undefined,
      jsonLd: [
        breadcrumbJsonLd([
          { name: "城市", path: cityPath(detail.gym.city) },
          { name: detail.gym.name, path: gymPath(detail.gym) },
          { name: detail.title?.trim() || detail.difficulty, path: routePath(detail) },
        ]),
      ],
    });
  }, [detail]);

  const canEdit =
    !isPreview &&
    !!user &&
    (user.role === "admin" ||
      (detail ? detail.created_by.id === user.id : false) ||
      !!(detail?.viewer_is_gym_admin ?? false));

  const saveVideo = async () => {
    if (draftMedia === null || draftMedia.length === 0) return;
    const mediaBeingSaved = draftMedia;
    const hasProcessingVideo = mediaBeingSaved.some(isBetaVideoAwaitingServer);
    await createPost.mutateAsync({
      media_asset_ids: draftMedia.map((m) => m.id),
      source: "video",
    });
    setDraftMedia(null);
    setMediaMode("none");
    setUploadHint(
      hasProcessingVideo
        ? "已发布。视频正在后台优化，通常 1–3 分钟后出现在下方时间线。"
        : "视频 Beta 已发布（可继续再发一条）。",
    );
  };

  const handleChallengeEnd = async (summary: ChallengeSessionSummary) => {
    setChallengeOpen(false);
    // 4 分钟挑战只记 Try（挑战过程里已打点）和完攀；不再生成文字 Beta
    if (summary.topped) {
      try {
        await upsert.mutateAsync({ completed: true });
      } catch {
        /* ignore */
      }
    }
  };

  const body = (
    <>
      <div className={shell ? "px-4 py-4" : "mx-auto w-full max-w-5xl flex-1 px-4 py-4 md:py-6"}>
        <button
          type="button"
          onClick={() => nav(backTarget)}
          className="text-xs text-ink-500 hover:text-ink-900"
        >
          {shell ? "← 返回线路列表" : "← 返回浏览"}
        </button>

        {route.isError && !detail && <ErrorBlock message="加载线路失败" />}
        {showSkeleton && <RouteDetailSkeleton />}

        {detail && (
          <>
            {route.isFetching && (
              <p className="mt-2 text-xs text-ink-400" aria-live="polite">
                {isPreview ? "正在加载完整线路信息…" : "正在同步最新数据…"}
              </p>
            )}
            <div className="mt-3 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-ink-900 px-2 py-0.5 text-xs font-bold text-white">
                    {detail.difficulty}
                  </span>
                  {detail.status === "retired" && (
                    <span className="rounded bg-ink-100 px-2 py-0.5 text-xs text-ink-600">
                      已下架
                    </span>
                  )}
                </div>
                {canEdit && (
                  <div className="flex items-center gap-2">
                    <Link to={`/routes/${detail.id}/edit`} className="btn text-xs">
                      编辑
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm("确定删除该线路？此操作不可撤销")) {
                          removeRoute.mutate();
                        }
                      }}
                      disabled={removeRoute.isPending}
                      className="btn text-xs text-red-700"
                    >
                      删除
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-ink-500">上传者</span>
                  <Link
                    to={`/u/${detail.created_by.username}`}
                    className="inline-flex items-center gap-1.5 text-ink-800 hover:underline"
                  >
                    <AvatarWithFrame
                      src={detail.created_by.avatar_url}
                      alt=""
                      fallbackLetter={detail.created_by.nickname}
                      frameKey={detail.created_by.equipped_avatar_frame_key}
                      sizeClass="h-6 w-6"
                    />
                    <UserDisplayName user={detail.created_by} />
                  </Link>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-ink-500">上传时间</span>
                  <time dateTime={detail.created_at} className="text-ink-700">
                    {new Date(detail.created_at).toLocaleString("zh-CN")}
                  </time>
                </div>
              </div>

              {brainCompare && brainCompareDiff && puzzle.data ? (
                <div className="space-y-3">
                  {activeBrainReplay ? (
                    <HeroBrainReplay
                      imageUrl={puzzle.data.image_url}
                      holds={puzzle.data.holds}
                      moves={activeBrainReplay.moves}
                      label={`${activeBrainReplay.author?.nickname || activeBrainReplay.author_username || "岩友"} · ${activeBrainReplay.move_count} 步`}
                      avatarUrl={
                        activeBrainReplay.author?.avatar_url ??
                        activeBrainReplay.author_avatar_url
                      }
                      onClose={() => setActiveBrainReplay(null)}
                    />
                  ) : (
                    <div className="overflow-hidden rounded-2xl border border-ink-200 bg-white">
                      <BrainClimbWall
                        imageUrl={puzzle.data.image_url}
                        holds={puzzle.data.holds}
                        body={EMPTY_BODY}
                        compareDiff={brainCompareDiff}
                        figureVisible={false}
                        disabled
                      />
                    </div>
                  )}
                  <BrainSolutionComparePanel
                    tone="light"
                    replaying={Boolean(activeBrainReplay)}
                    labelA={
                      brainCompare.a.author?.nickname ||
                      brainCompare.a.author_username ||
                      "解法 A"
                    }
                    labelB={
                      brainCompare.b.author?.nickname ||
                      brainCompare.b.author_username ||
                      "解法 B"
                    }
                    diff={brainCompareDiff}
                    onClose={() => {
                      setBrainCompare(null);
                      setActiveBrainReplay(null);
                    }}
                    onPlayA={() => {
                      setActiveBrainReplay(brainCompare.a);
                      scrollPageToTop();
                    }}
                    onPlayB={() => {
                      setActiveBrainReplay(brainCompare.b);
                      scrollPageToTop();
                    }}
                  />
                </div>
              ) : activeBrainReplay && puzzle.data ? (
                <HeroBrainReplay
                  imageUrl={puzzle.data.image_url}
                  holds={puzzle.data.holds}
                  moves={activeBrainReplay.moves}
                  label={`${activeBrainReplay.author?.nickname || activeBrainReplay.author_username || "岩友"} · ${activeBrainReplay.move_count} 步`}
                  avatarUrl={
                    activeBrainReplay.author?.avatar_url ??
                    activeBrainReplay.author_avatar_url
                  }
                  onClose={() => setActiveBrainReplay(null)}
                />
              ) : (
                <div className="overflow-hidden rounded-2xl border border-ink-200 bg-white">
                  {heroImageSrc ? (
                    <img
                      src={heroImageSrc}
                      alt={detail.title?.trim() || `${detail.difficulty} 线路`}
                      decoding="async"
                      className="block w-full"
                    />
                  ) : (
                    <div className="aspect-[4/3] animate-pulse bg-ink-100" />
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {user ? (
                  <button
                    type="button"
                    onClick={() => setChallengeOpen(true)}
                    disabled={isPreview || betaMediaUploading || challengeOpen}
                    className="btn"
                    title="开启 4 分钟挑战：倒计时攀爬，结束后自动生成 Beta 摘要"
                  >
                    4分钟挑战
                  </button>
                ) : (
                  <Link to={loginTo} className="btn">
                    登录后开启 4 分钟挑战
                  </Link>
                )}
                {detail.has_brain_puzzle && (
                  <Link
                    to={`/brain/${detail.id}`}
                    className="btn btn-primary"
                    title="用这条线的岩点做脑攀解题"
                  >
                    脑攀这道题
                  </Link>
                )}
              </div>

              <div className="rounded-2xl border border-ink-200 bg-white p-3">
                <h2 className="text-sm font-semibold text-ink-900">上传 Beta 视频</h2>
                {!user ? (
                  <p className="mt-2 text-sm text-ink-500">
                    <Link to={loginTo} className="underline">
                      登录
                    </Link>
                    后可上传 ≤30 秒的视频 Beta。
                  </p>
                ) : (
                  <>
                    <BetaMediaEditor
                      routeId={detail.id}
                      videoOnly
                      initialMedia={[]}
                      value={editingMedia}
                      mode={mediaMode === "images" ? "video" : mediaMode}
                      onModeChange={setMediaMode}
                      onChange={(next) => {
                        setDraftMedia(videoOnlyFromMedia(next));
                        if (next.some((m) => m.kind === "video")) setMediaMode("video");
                      }}
                      onUploadingChange={setBetaMediaUploading}
                      disabled={isPreview || createPost.isPending}
                    />
                    {(uploadError || uploadHint) && (
                      <p
                        className={`mt-2 text-xs ${
                          uploadError ? "text-red-700" : "text-ink-500"
                        }`}
                      >
                        {uploadError || uploadHint}
                      </p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="btn btn-primary text-xs"
                        disabled={
                          isPreview ||
                          createPost.isPending ||
                          betaMediaUploading ||
                          !mediaDirty
                        }
                        onClick={() => void saveVideo()}
                      >
                        发布视频
                      </button>
                      {mediaDirty && (
                        <button
                          type="button"
                          className="btn text-xs"
                          disabled={createPost.isPending || betaMediaUploading}
                          onClick={() => {
                            setDraftMedia(null);
                            setMediaMode("none");
                            setUploadHint(null);
                          }}
                        >
                          取消
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>

              {routeId && (
                <RouteBetaTimeline
                  routeId={routeId}
                  hasBrainPuzzle={!!detail.has_brain_puzzle}
                  puzzle={puzzle.data ?? null}
                  activeReplayId={activeBrainReplay?.id ?? null}
                  compareIds={
                    brainCompare
                      ? [brainCompare.a.id, brainCompare.b.id]
                      : []
                  }
                  onCompareChange={(pair) => {
                    setBrainCompare(pair);
                    setActiveBrainReplay(null);
                    if (pair) scrollPageToTop();
                  }}
                  onReplayBrain={(sol) => {
                    setActiveBrainReplay(sol);
                    scrollPageToTop();
                  }}
                  onStopReplay={() => setActiveBrainReplay(null)}
                  routePathForShare={routePath(detail)}
                  routeTitle={detail.title?.trim() || ""}
                  gymName={detail.gym.name}
                  difficulty={detail.difficulty}
                  loginTo={loginTo}
                />
              )}
            </div>
          </>
        )}
      </div>

      {detail && (
        <RouteChallengeMode
          open={challengeOpen}
          routeTitle={detail.title?.trim() || ""}
          difficulty={detail.difficulty}
          routeImageUrl={heroImageSrc}
          tryBusy={tryRoute.isPending}
          topBusy={upsert.isPending}
          onTry={async () => {
            await tryRoute.mutateAsync();
          }}
          onTop={async () => {}}
          onEnd={(summary) => {
            void handleChallengeEnd(summary);
          }}
        />
      )}
    </>
  );

  if (shell) return body;

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="flex-1">{body}</main>
      <Footer />
    </div>
  );
}

function RouteDetailSkeleton() {
  return (
    <div className="mt-3 space-y-4">
      <div className="flex items-center gap-2">
        <div className="h-5 w-12 animate-pulse rounded bg-ink-100" />
      </div>
      <div className="flex gap-3">
        <div className="h-4 w-16 animate-pulse rounded bg-ink-50" />
        <div className="h-4 w-28 animate-pulse rounded bg-ink-100" />
        <div className="h-4 w-16 animate-pulse rounded bg-ink-50" />
        <div className="h-4 w-36 animate-pulse rounded bg-ink-100" />
      </div>
      <div className="aspect-[4/3] animate-pulse rounded-2xl border border-ink-200 bg-ink-100" />
      <div className="flex gap-2">
        <div className="h-10 w-24 animate-pulse rounded-xl bg-ink-100" />
        <div className="h-10 w-24 animate-pulse rounded-xl bg-ink-100" />
      </div>
    </div>
  );
}
