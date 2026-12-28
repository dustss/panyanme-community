import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { Loading, ErrorBlock } from "../components/Loading";
import { RouteForm } from "../components/forms/RouteForm";
import { getRoute } from "../api/routes";

export function EditRoute() {
  const { id } = useParams<{ id: string }>();
  const route = useQuery({
    queryKey: ["route", id],
    queryFn: () => getRoute(id!),
    enabled: !!id,
  });

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-4 md:py-6">
        <Link to={`/routes/${id}`} className="text-xs text-ink-500 hover:text-ink-900">
          ← 返回线路详情
        </Link>
        <h1 className="mt-3 text-xl font-semibold">编辑线路</h1>
        <div className="mt-4 rounded-2xl border border-ink-200 bg-white p-4 md:p-6">
          {route.isLoading && <Loading />}
          {route.isError && <ErrorBlock message="加载线路失败" />}
          {route.data && <RouteForm initial={route.data} />}
        </div>
      </main>
      <Footer />
    </div>
  );
}
