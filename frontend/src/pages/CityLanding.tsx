import { useEffect, useMemo } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { listCities, listGyms } from "../api/gyms";
import { searchRoutes } from "../api/routes";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { ErrorBlock, Loading } from "../components/Loading";
import { RouteCard } from "../components/RouteCard";
import { CityClimbingPlansSummary } from "../components/CityClimbingPlansSummary";
import { DIFFICULTIES } from "../types";
import { applySeo, breadcrumbJsonLd } from "../utils/seo";
import {
  beginnerFriendlyPath,
  cityFromSlug,
  cityGymsPath,
  cityPath,
  difficultyPath,
  gymPath,
} from "../utils/seoPaths";

export function CityLanding() {
  const { citySlug } = useParams<{ citySlug: string }>();
  const navigate = useNavigate();
  const cities = useQuery({ queryKey: ["cities"], queryFn: listCities, staleTime: 5 * 60_000 });
  const city = useMemo(
    () => cityFromSlug(cities.data ?? [], citySlug),
    [cities.data, citySlug],
  );

  const gyms = useQuery({
    queryKey: ["seo-city-gyms", city, "heat"],
    queryFn: () => listGyms(city || undefined, { sort: "heat" }),
    enabled: !!city,
    staleTime: 60_000,
  });
  const hotRoutes = useQuery({
    queryKey: ["seo-city-routes", city],
    queryFn: () =>
      searchRoutes({
        city: city || undefined,
        status: "active",
        sort: "heat",
        page: 1,
        page_size: 12,
      }),
    enabled: !!city,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!city) return;
    const canonicalPath = cityPath(city);
    if (window.location.pathname !== canonicalPath) {
      navigate(canonicalPath, { replace: true });
    }
  }, [city, navigate]);

  useEffect(() => {
    if (!city) return;
    return applySeo({
      title: `${city}室内攀岩馆与抱石线路`,
      description: `浏览 ${city} 室内攀岩馆、热门抱石线路与新手友好路线，快速找到适合你的岩馆和练习入口。`,
      path: cityPath(city),
      jsonLd: [
        breadcrumbJsonLd([
          { name: "首页", path: "/" },
          { name: `${city}攀岩`, path: cityPath(city) },
        ]),
        {
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: `${city}室内攀岩馆与抱石线路`,
          description: `浏览 ${city} 岩馆、热门线路与新手友好线路。`,
        },
      ],
    });
  }, [city]);

  if (cities.isLoading) {
    return <Loading />;
  }

  if (cities.isError || (!city && !cities.isLoading)) {
    return (
      <div className="flex min-h-screen flex-col bg-ink-50">
        <Header />
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
          <ErrorBlock message="城市页面不存在或暂时无法加载。" />
        </main>
        <Footer />
      </div>
    );
  }

  const currentCity = city!;
  const gymCount = gyms.data?.length ?? 0;
  const routeCount = hotRoutes.data?.total ?? 0;

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 md:py-6">
        <nav className="text-xs text-ink-500">
          <Link to="/" className="hover:text-ink-900">
            首页
          </Link>
          <span className="mx-2 text-ink-300">/</span>
          <span>{city}</span>
        </nav>

        <section className="mt-4 rounded-3xl border border-ink-200 bg-white p-5 md:p-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">城市聚合页</p>
          <h1 className="mt-2 text-2xl font-semibold text-ink-900">{city}室内攀岩馆与抱石线路</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-ink-700">
            这里收集了 {city} 已公开的室内攀岩馆与抱石线路。你可以先看热门线路，再根据难度和是否新手友好继续筛选，
            也可以直接进入岩馆页查看地址、馆内路线和近期讨论内容。
          </p>
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-ink-100 px-3 py-1 text-ink-700">已收录岩馆 {gymCount} 家</span>
            <span className="rounded-full bg-ink-100 px-3 py-1 text-ink-700">热门线路 {routeCount} 条</span>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link to={cityGymsPath(currentCity)} className="btn btn-primary text-xs">
              查看 {currentCity} 全部岩馆
            </Link>
            <Link to={beginnerFriendlyPath()} className="btn text-xs">
              新手友好线路
            </Link>
          </div>
        </section>

        <section className="mt-6 rounded-3xl border border-ink-200 bg-white p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-ink-900">{currentCity} 热门岩馆</h2>
            <Link to={cityGymsPath(currentCity)} className="text-sm text-ink-600 hover:text-ink-900">
              查看全部
            </Link>
          </div>
          {gyms.isLoading && <Loading />}
          {gyms.data && (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {gyms.data.slice(0, 6).map((gym) => (
                <Link
                  key={gym.id}
                  to={gymPath(gym)}
                  className="rounded-2xl border border-ink-200 bg-ink-50 p-4 transition hover:border-ink-400 hover:bg-white"
                >
                  <h3 className="text-base font-semibold text-ink-900">{gym.name}</h3>
                  <p className="mt-1 text-sm text-ink-500">{gym.address || `${gym.city} 室内攀岩馆`}</p>
                  <p className="mt-2 line-clamp-3 text-sm leading-6 text-ink-700">
                    {gym.description || `${gym.city} 室内攀岩馆，支持查看馆内线路、互动和公开 Beta。`}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </section>

        {city && <CityClimbingPlansSummary city={city} />}

        <section className="mt-6 rounded-3xl border border-ink-200 bg-white p-5">
          <h2 className="text-lg font-semibold text-ink-900">{city} 热门线路</h2>
          <p className="mt-2 text-sm text-ink-600">
            优先展示当前可攀、互动较多的线路，适合作为第一次来馆前的参考。
          </p>
          {hotRoutes.isLoading && <Loading />}
          {hotRoutes.data && (
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {hotRoutes.data.items.map((route) => (
                <RouteCard key={route.id} route={route} />
              ))}
            </div>
          )}
        </section>

        <section className="mt-6 rounded-3xl border border-ink-200 bg-white p-5">
          <h2 className="text-lg font-semibold text-ink-900">{city} 常见难度入口</h2>
          <div className="mt-4 flex flex-wrap gap-2">
            {DIFFICULTIES.map((difficulty) => (
              <Link key={difficulty} to={difficultyPath(difficulty)} className="chip px-3 py-1 text-xs">
                {difficulty} 线路
              </Link>
            ))}
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
