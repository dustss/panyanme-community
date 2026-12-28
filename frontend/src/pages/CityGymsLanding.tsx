import { useEffect, useMemo } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { listCities, listGyms } from "../api/gyms";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { ErrorBlock, Loading } from "../components/Loading";
import { applySeo, breadcrumbJsonLd } from "../utils/seo";
import { cityFromSlug, cityGymsPath, cityPath, gymPath } from "../utils/seoPaths";

export function CityGymsLanding() {
  const { citySlug } = useParams<{ citySlug: string }>();
  const navigate = useNavigate();
  const cities = useQuery({ queryKey: ["cities"], queryFn: listCities, staleTime: 5 * 60_000 });
  const city = useMemo(
    () => cityFromSlug(cities.data ?? [], citySlug),
    [cities.data, citySlug],
  );

  const gyms = useQuery({
    queryKey: ["seo-city-all-gyms", city, "heat"],
    queryFn: () => listGyms(city || undefined, { sort: "heat" }),
    enabled: !!city,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!city) return;
    const canonicalPath = cityGymsPath(city);
    if (window.location.pathname !== canonicalPath) {
      navigate(canonicalPath, { replace: true });
    }
  }, [city, navigate]);

  useEffect(() => {
    if (!city) return;
    return applySeo({
      title: `${city}攀岩馆列表`,
      description: `查看 ${city} 已收录的室内攀岩馆，比较地址、简介与馆内线路，快速找到适合自己的抱石馆。`,
      path: cityGymsPath(city),
      jsonLd: [
        breadcrumbJsonLd([
          { name: "首页", path: "/" },
          { name: `${city}攀岩`, path: cityPath(city) },
          { name: `${city}岩馆列表`, path: cityGymsPath(city) },
        ]),
        {
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: `${city}攀岩馆列表`,
          description: `查看 ${city} 已收录的室内攀岩馆。`,
        },
      ],
    });
  }, [city]);

  if (cities.isLoading) return <Loading />;
  if (cities.isError || !city) {
    return (
      <div className="flex min-h-screen flex-col bg-ink-50">
        <Header />
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
          <ErrorBlock message="城市岩馆列表不存在或暂时无法加载。" />
        </main>
        <Footer />
      </div>
    );
  }

  const currentCity = city!;
  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-4 md:py-6">
        <nav className="text-xs text-ink-500">
          <Link to="/" className="hover:text-ink-900">
            首页
          </Link>
          <span className="mx-2 text-ink-300">/</span>
          <Link to={cityPath(currentCity)} className="hover:text-ink-900">
            {currentCity}
          </Link>
          <span className="mx-2 text-ink-300">/</span>
          <span>岩馆列表</span>
        </nav>

        <section className="mt-4 rounded-3xl border border-ink-200 bg-white p-5 md:p-6">
          <h1 className="text-2xl font-semibold text-ink-900">{currentCity}攀岩馆列表</h1>
          <p className="mt-3 text-sm leading-6 text-ink-700">
            这里汇总 {currentCity} 已公开收录的室内攀岩馆。除了位置和简介，你还可以继续进入馆页查看馆内线路、
            难度分布、公开互动和近期 Beta 内容。
          </p>
        </section>

        {gyms.isLoading && <Loading />}
        {gyms.data && (
          <section className="mt-6 space-y-3">
            {gyms.data.map((gym) => (
              <Link
                key={gym.id}
                to={gymPath(gym)}
                className="block rounded-2xl border border-ink-200 bg-white p-4 transition hover:border-ink-400"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold text-ink-900">{gym.name}</h2>
                  <span className="rounded-full bg-ink-100 px-2.5 py-0.5 text-xs text-ink-600">
                    {gym.follower_count} 位关注
                  </span>
                </div>
                <p className="mt-1 text-sm text-ink-500">{gym.address || `${gym.city} 室内攀岩馆`}</p>
                <p className="mt-3 line-clamp-3 text-sm leading-6 text-ink-700">
                  {gym.description || `${gym.city} 攀岩馆，支持查看馆内线路与公开 Beta。`}
                </p>
              </Link>
            ))}
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}
