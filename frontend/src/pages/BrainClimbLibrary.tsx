import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  fetchDailyPuzzle,
  fetchMyContributions,
  fetchPuzzles,
  type ContributorStats,
} from "../api/brainClimbing";
import { BrainClimbSurface } from "../components/BrainClimbSurface";
import { useAuth } from "../auth/AuthContext";
import { HOLDS_COLOR_HEX, HOLDS_COLOR_LABELS } from "../types";
import type { PuzzleBrief, PuzzleDetail } from "../types";
import { trackSurfaceVisit } from "../utils/abMeasure";

const DIFFICULTIES = ["V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7", "V8+"];

export function BrainClimbLibrary() {
  const { user } = useAuth();
  const [items, setItems] = useState<PuzzleBrief[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [difficulty, setDifficulty] = useState<string>("");
  const [unsolvedOnly, setUnsolvedOnly] = useState(false);
  const [museumOnly, setMuseumOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [daily, setDaily] = useState<PuzzleDetail | null>(null);
  const [contrib, setContrib] = useState<ContributorStats | null>(null);

  useEffect(() => {
    trackSurfaceVisit("brain");
  }, []);

  useEffect(() => {
    let alive = true;
    fetchDailyPuzzle()
      .then((p) => alive && setDaily(p))
      .catch(() => alive && setDaily(null));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setContrib(null);
      return;
    }
    let alive = true;
    fetchMyContributions()
      .then((c) => alive && setContrib(c))
      .catch(() => alive && setContrib(null));
    return () => {
      alive = false;
    };
  }, [user]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchPuzzles({
      page,
      pageSize: 24,
      difficulty,
      unsolvedOnly,
      retiredOnly: museumOnly,
    })
      .then((res) => {
        if (!alive) return;
        setItems(res.items);
        setTotal(res.total);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [page, difficulty, unsolvedOnly, museumOnly]);

  const totalPages = Math.max(1, Math.ceil(total / 24));

  return (
    <BrainClimbSurface className="mx-auto max-w-5xl px-3 py-4">
      <header className="mb-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-sky-400/90">
              往期线路博物馆 · 脑攀题库
            </p>
            <h1 className="mt-0.5 text-xl font-bold text-slate-100">墙上拆了，题还在</h1>
            <p className="mt-1 max-w-xl text-sm text-slate-400">
              用真实岩点照片在脑子里排手脚序列。默认展示在架与已下架的全部题库，可勾选「只看归档」筛选博物馆题。
            </p>
          </div>
          <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
            <Link
              to="/brain/submit"
              className="rounded-lg bg-sky-500 px-3 py-2 text-center text-sm font-bold text-slate-950"
            >
              投稿题目
            </Link>
            {daily && (
              <Link
                to={`/brain/${daily.route_id}?mode=timed`}
                className="rounded-lg bg-amber-400/90 px-3 py-2 text-center text-xs font-bold text-slate-950"
              >
                每日一题 · 限时读线
              </Link>
            )}
          </div>
        </div>
      </header>

      {daily && (
        <Link
          to={`/brain/${daily.route_id}`}
          className="mb-4 flex gap-3 overflow-hidden rounded-xl bg-slate-800/70 ring-1 ring-sky-500/40"
        >
          <img
            src={daily.image_thumb_url || daily.image_url}
            alt=""
            className="h-24 w-20 object-cover sm:h-28 sm:w-24"
          />
          <div className="flex flex-1 flex-col justify-center py-2 pr-3">
            <div className="text-[11px] font-medium text-sky-300">今日一题</div>
            <div className="text-base font-bold text-slate-100">
              {daily.difficulty}
              {daily.title ? ` · ${daily.title}` : ""}
            </div>
            <div className="text-xs text-slate-400">
              {daily.gym_city} · {daily.gym_name} · {daily.hold_count} 点
            </div>
          </div>
        </Link>
      )}

      {contrib && contrib.puzzle_count > 0 && (
        <div className="mb-4 rounded-xl bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200 ring-1 ring-emerald-500/30">
          你贡献了 <strong>{contrib.puzzle_count}</strong> 道题，已被他人解过{" "}
          <strong>{contrib.solved_by_others_count}</strong> 次
          {contrib.top_puzzles[0] && (
            <>
              {" "}
              · 最受欢迎：
              <Link
                to={`/brain/${contrib.top_puzzles[0].route_id}`}
                className="underline"
              >
                {contrib.top_puzzles[0].difficulty}
                {contrib.top_puzzles[0].title ? ` ${contrib.top_puzzles[0].title}` : ""}
              </Link>
            </>
          )}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        <button
          onClick={() => {
            setDifficulty("");
            setPage(1);
          }}
          className={`rounded px-2.5 py-1 text-xs ring-1 ${
            difficulty === ""
              ? "bg-slate-100 text-slate-900 ring-slate-100"
              : "bg-slate-900 text-slate-300 ring-slate-700"
          }`}
        >
          全部
        </button>
        {DIFFICULTIES.map((d) => (
          <button
            key={d}
            onClick={() => {
              setDifficulty(d);
              setPage(1);
            }}
            className={`rounded px-2.5 py-1 text-xs ring-1 ${
              difficulty === d
                ? "bg-slate-100 text-slate-900 ring-slate-100"
                : "bg-slate-900 text-slate-300 ring-slate-700"
            }`}
          >
            {d}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-slate-400">
          <input
            type="checkbox"
            checked={museumOnly}
            onChange={(e) => {
              setMuseumOnly(e.target.checked);
              setPage(1);
            }}
            className="rounded"
          />
          只看归档/博物馆
        </label>
        <label className="flex items-center gap-1.5 text-xs text-slate-400">
          <input
            type="checkbox"
            checked={unsolvedOnly}
            onChange={(e) => {
              setUnsolvedOnly(e.target.checked);
              setPage(1);
            }}
            className="rounded"
          />
          只看没解过的
        </label>
      </div>

      {loading ? (
        <div className="py-12 text-center text-slate-400">加载中…</div>
      ) : items.length === 0 ? (
        <div className="py-12 text-center text-slate-400">这个筛选下还没有题目</div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((p) => (
            <Link
              key={p.route_id}
              to={`/brain/${p.route_id}`}
              className="group overflow-hidden rounded-xl bg-slate-800/60 ring-1 ring-slate-700 transition hover:ring-sky-500"
            >
              <div className="relative aspect-[3/4] overflow-hidden bg-slate-900">
                <img
                  src={p.image_thumb_url || p.image_url}
                  alt=""
                  loading="lazy"
                  className="h-full w-full object-cover transition group-hover:scale-105"
                />
                {p.solved_by_me && (
                  <span className="absolute right-1.5 top-1.5 rounded bg-emerald-500 px-1.5 py-0.5 text-[10px] font-bold text-slate-900">
                    已解
                  </span>
                )}
                {p.is_retired && (
                  <span className="absolute left-1.5 top-1.5 rounded bg-slate-950/70 px-1.5 py-0.5 text-[10px] text-slate-200">
                    博物馆
                  </span>
                )}
              </div>
              <div className="p-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-sm font-bold text-slate-100">{p.difficulty}</span>
                  {p.holds_color && (
                    <span className="flex items-center gap-1 text-[10px] text-slate-400">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-full ring-1 ring-white/30"
                        style={{
                          background:
                            HOLDS_COLOR_HEX[p.holds_color as keyof typeof HOLDS_COLOR_HEX] ||
                            "#999",
                        }}
                      />
                      {HOLDS_COLOR_LABELS[p.holds_color as keyof typeof HOLDS_COLOR_LABELS] ||
                        p.holds_color}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 truncate text-[11px] text-slate-400">
                  {p.gym_name}
                </div>
                <div className="mt-0.5 text-[10px] text-slate-500">
                  {p.hold_count} 点 · {p.solution_count} 解
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3 text-sm text-slate-300">
          <button
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="disabled:opacity-40"
          >
            上一页
          </button>
          <span>
            {page} / {totalPages}
          </span>
          <button
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="disabled:opacity-40"
          >
            下一页
          </button>
        </div>
      )}
    </BrainClimbSurface>
  );
}
