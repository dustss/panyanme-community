import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { fetchBetaSquareFeed } from "../api/betaSquare";
import { BetaSquareSlide } from "../components/BetaSquareSlide";
import { ErrorBlock, Loading } from "../components/Loading";
import { describeApiFailure } from "../api/client";
import type { BetaSquareItem, BetaVoteChoice } from "../types";

const SEEN_KEYS_STORAGE = "indoorclimbing.betaSquare.seenKeys";
const MAX_SEEN_KEYS = 80;
const BATCH_SIZE = 5;
const PREFETCH_THRESHOLD = 2;

function itemKey(item: BetaSquareItem): string {
  return `${item.route_id}:${item.beta_author.id}`;
}

function loadSeenKeys(): string[] {
  try {
    const raw = sessionStorage.getItem(SEEN_KEYS_STORAGE);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((k) => typeof k === "string") : [];
  } catch {
    return [];
  }
}

function saveSeenKeys(keys: string[]) {
  try {
    sessionStorage.setItem(SEEN_KEYS_STORAGE, JSON.stringify(keys.slice(-MAX_SEEN_KEYS)));
  } catch {
    /* ignore quota */
  }
}

function appendSeenKeys(keys: string[], additions: string[]): string[] {
  const set = new Set(keys);
  for (const k of additions) set.add(k);
  return Array.from(set).slice(-MAX_SEEN_KEYS);
}

export function BetaSquarePage() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [items, setItems] = useState<BetaSquareItem[]>([]);
  const [seenKeys, setSeenKeys] = useState<string[]>(() => loadSeenKeys());
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [fetchingMore, setFetchingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exhausted, setExhausted] = useState(false);
  const [muted, setMuted] = useState(true);
  const [moreError, setMoreError] = useState<string | null>(null);
  const fetchingRef = useRef(false);

  const loadBatch = useCallback(async (exclude: string[], append: boolean) => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    if (append) setFetchingMore(true);
    else setLoading(true);
    if (!append) setError(null);
    if (append) setMoreError(null);
    try {
      const data = await fetchBetaSquareFeed(BATCH_SIZE, exclude);
      const incoming = data.items;
      if (incoming.length === 0) {
        setExhausted(true);
      } else {
        const newKeys = incoming.map(itemKey);
        setSeenKeys((prev) => {
          const merged = appendSeenKeys(prev, newKeys);
          saveSeenKeys(merged);
          return merged;
        });
        setItems((prev) => (append ? [...prev, ...incoming] : incoming));
        if (incoming.length < BATCH_SIZE) {
          setExhausted(true);
        }
      }
    } catch (err) {
      const msg = describeApiFailure(err, "加载失败");
      if (append) setMoreError(msg);
      else setError(msg);
    } finally {
      fetchingRef.current = false;
      setLoading(false);
      setFetchingMore(false);
    }
  }, []);

  useEffect(() => {
    void loadBatch(seenKeys, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅首屏
  }, []);

  useEffect(() => {
    const remaining = items.length - activeIndex - 1;
    if (exhausted || fetchingMore || loading || remaining > PREFETCH_THRESHOLD) return;
    void loadBatch(seenKeys, true);
  }, [activeIndex, items.length, exhausted, fetchingMore, loading, seenKeys, loadBatch]);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;

    const slides = root.querySelectorAll("[data-beta-slide]");
    if (slides.length === 0) return;

    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting || entry.intersectionRatio < 0.55) return;
          const idx = Number((entry.target as HTMLElement).dataset.betaSlide);
          if (!Number.isNaN(idx)) setActiveIndex(idx);
        });
      },
      { root, threshold: [0.55] },
    );

    slides.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [items.length]);

  const patchItem = useCallback(
    (index: number, patch: Partial<BetaSquareItem>) => {
      setItems((prev) =>
        prev.map((it, i) => (i === index ? { ...it, ...patch } : it)),
      );
    },
    [],
  );

  if (loading && items.length === 0) {
    return (
      <div className="fixed inset-0 z-40 flex items-center justify-center bg-black">
        <Loading label="加载 Beta 广场…" />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-40 bg-black">
      <header className="pointer-events-none absolute left-0 right-0 top-0 z-30 flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <Link
          to="/feed"
          className="pointer-events-auto rounded-full bg-black/40 px-3 py-1.5 text-sm text-white backdrop-blur-sm"
        >
          ← 返回
        </Link>
        <span className="rounded-full bg-black/40 px-3 py-1.5 text-xs text-white/90 backdrop-blur-sm">
          Beta 广场
        </span>
      </header>

      {error && items.length === 0 ? (
        <div className="flex h-full flex-col items-center justify-center gap-4 px-4">
          <ErrorBlock message={error} />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void loadBatch(seenKeys, false)}
          >
            重试
          </button>
        </div>
      ) : (
        <div
          ref={scrollRef}
          className="h-[100dvh] overflow-y-auto snap-y snap-mandatory [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {items.map((item, index) => (
            <div key={itemKey(item)} data-beta-slide={index}>
              <BetaSquareSlide
                item={item}
                isActive={index === activeIndex}
                muted={muted}
                onToggleMute={() => setMuted((m) => !m)}
                onVoteChange={(votePatch) =>
                  patchItem(index, {
                    like_count: votePatch.like_count,
                    dislike_count: votePatch.dislike_count,
                    viewer_vote: votePatch.viewer_vote as BetaVoteChoice | null,
                  })
                }
                onFollowingChange={(next) =>
                  patchItem(index, { viewer_is_following: next })
                }
              />
            </div>
          ))}

          {exhausted && items.length === 0 && (
            <div className="flex h-[100dvh] snap-start flex-col items-center justify-center gap-4 px-6 text-center text-white">
              <p className="text-lg font-semibold">本周还没有视频 Beta</p>
              <p className="text-sm text-white/70">去线路详情分享你的 Beta 吧</p>
              <Link to="/feed" className="btn btn-primary">
                返回动态
              </Link>
            </div>
          )}

          {exhausted && items.length > 0 && (
            <div className="flex h-[100dvh] snap-start flex-col items-center justify-center gap-4 px-6 text-center text-white">
              <p className="text-lg font-semibold">本周视频已刷完</p>
              <p className="text-sm text-white/70">明天再来看看新的 Beta 吧</p>
              <Link to="/feed" className="btn btn-primary">
                返回动态
              </Link>
            </div>
          )}

          {fetchingMore && (
            <div className="flex h-24 items-center justify-center text-xs text-white/60">
              加载更多…
            </div>
          )}
          {moreError && !fetchingMore && (
            <div className="flex h-32 flex-col items-center justify-center gap-2 px-4 text-center">
              <p className="text-xs text-rose-200">{moreError}</p>
              <button
                type="button"
                className="rounded-full bg-white/15 px-3 py-1 text-xs text-white"
                onClick={() => void loadBatch(seenKeys, true)}
              >
                重试
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
