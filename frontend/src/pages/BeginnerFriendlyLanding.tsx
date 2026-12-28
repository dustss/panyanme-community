import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { searchRoutes } from "../api/routes";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { Loading } from "../components/Loading";
import { RouteCard } from "../components/RouteCard";
import { applySeo, breadcrumbJsonLd } from "../utils/seo";
import { beginnerFriendlyPath, difficultyPath } from "../utils/seoPaths";

export function BeginnerFriendlyLanding() {
  const routes = useQuery({
    queryKey: ["seo-beginner-friendly"],
    queryFn: () =>
      searchRoutes({
        is_beginner_friendly: true,
        status: "active",
        sort: "heat",
        page: 1,
        page_size: 18,
      }),
    staleTime: 60_000,
  });

  useEffect(() => {
    return applySeo({
      title: "新手友好抱石线路",
      description: "汇总当前公开的新手友好抱石线路，适合第一次去馆或正在从 V0-V2 建立基础动作的人快速筛选。",
      path: beginnerFriendlyPath(),
      jsonLd: [
        breadcrumbJsonLd([
          { name: "首页", path: "/" },
          { name: "新手友好线路", path: beginnerFriendlyPath() },
        ]),
        {
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: "新手友好抱石线路",
          description: "汇总当前公开的新手友好抱石线路。",
        },
      ],
    });
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 md:py-6">
        <nav className="text-xs text-ink-500">
          <Link to="/" className="hover:text-ink-900">
            首页
          </Link>
          <span className="mx-2 text-ink-300">/</span>
          <span>新手友好线路</span>
        </nav>

        <section className="mt-4 rounded-3xl border border-ink-200 bg-white p-5 md:p-6">
          <h1 className="text-2xl font-semibold text-ink-900">新手友好抱石线路</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-ink-700">
            如果你刚开始接触室内攀岩，可以先从这里浏览起。这里汇总了当前公开的新手友好线路，
            更适合练习起步、脚法、身体重心和基本解题节奏。
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to={difficultyPath("V0")} className="chip px-3 py-1 text-xs">
              V0
            </Link>
            <Link to={difficultyPath("V1")} className="chip px-3 py-1 text-xs">
              V1
            </Link>
            <Link to={difficultyPath("V2")} className="chip px-3 py-1 text-xs">
              V2
            </Link>
          </div>
        </section>

        {routes.isLoading && <Loading />}
        {routes.data && (
          <section className="mt-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-ink-900">热门新手友好线路</h2>
              <span className="text-sm text-ink-500">共 {routes.data.total} 条</span>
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
