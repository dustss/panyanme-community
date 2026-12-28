import { useEffect } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { searchRoutes } from "../api/routes";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { ErrorBlock, Loading } from "../components/Loading";
import { RouteCard } from "../components/RouteCard";
import type { Difficulty } from "../types";
import { applySeo, breadcrumbJsonLd } from "../utils/seo";
import { beginnerFriendlyPath, difficultyPath, parseDifficultySlug } from "../utils/seoPaths";

export function DifficultyLanding() {
  const { difficultySlug } = useParams<{ difficultySlug: string }>();
  const navigate = useNavigate();
  const difficulty = parseDifficultySlug(difficultySlug);

  const routes = useQuery({
    queryKey: ["seo-difficulty-routes", difficulty],
    queryFn: () =>
      searchRoutes({
        difficulty: difficulty ? [difficulty] : undefined,
        status: "active",
        sort: "heat",
        page: 1,
        page_size: 18,
      }),
    enabled: !!difficulty,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!difficulty) return;
    const canonicalPath = difficultyPath(difficulty);
    if (window.location.pathname !== canonicalPath) {
      navigate(canonicalPath, { replace: true });
    }
  }, [difficulty, navigate]);

  useEffect(() => {
    if (!difficulty) return;
    return applySeo({
      title: `${difficulty} 抱石线路与室内攀岩参考`,
      description: `浏览 ${difficulty} 抱石线路，查看对应岩馆、热门路线和公开 Beta，快速判断这个等级在不同岩馆的训练入口。`,
      path: difficultyPath(difficulty),
      jsonLd: [
        breadcrumbJsonLd([
          { name: "首页", path: "/" },
          { name: `${difficulty} 难度页`, path: difficultyPath(difficulty) },
        ]),
        {
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: `${difficulty} 抱石线路与室内攀岩参考`,
          description: `浏览 ${difficulty} 抱石线路和相关岩馆。`,
        },
      ],
    });
  }, [difficulty]);

  if (!difficulty) {
    return (
      <div className="flex min-h-screen flex-col bg-ink-50">
        <Header />
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
          <ErrorBlock message="难度页面不存在。" />
        </main>
        <Footer />
      </div>
    );
  }

  const currentDifficulty = difficulty;
  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 md:py-6">
        <nav className="text-xs text-ink-500">
          <Link to="/" className="hover:text-ink-900">
            首页
          </Link>
          <span className="mx-2 text-ink-300">/</span>
          <span>{currentDifficulty}</span>
        </nav>

        <section className="mt-4 rounded-3xl border border-ink-200 bg-white p-5 md:p-6">
          <h1 className="text-2xl font-semibold text-ink-900">{currentDifficulty} 抱石线路与训练入口</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-ink-700">
            这个页面收集当前公开的 {currentDifficulty} 线路，适合在去馆前快速看同等级的热门路线、所在岩馆与公开 Beta。
            V 级并不是跨馆完全统一的考试分数，但它是你筛选合适训练入口的最好起点之一。
          </p>
          {(currentDifficulty === "V0" || currentDifficulty === "V1" || currentDifficulty === "V2") && (
            <div className="mt-4">
              <Link to={beginnerFriendlyPath()} className="btn text-xs">
                看新手友好线路
              </Link>
            </div>
          )}
        </section>

        {routes.isLoading && <Loading />}
        {routes.data && (
          <section className="mt-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-ink-900">{currentDifficulty} 热门线路</h2>
              <span className="text-sm text-ink-500">共 {routes.data.total} 条公开线路</span>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {routes.data.items.map((route) => (
                <RouteCard key={route.id} route={route} />
              ))}
            </div>
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}
