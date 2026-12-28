import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { Loading, ErrorBlock } from "../components/Loading";
import { GymForm } from "../components/forms/GymForm";
import { getGym } from "../api/gyms";

export function EditGym() {
  const { id } = useParams<{ id: string }>();
  const gym = useQuery({
    queryKey: ["gym", id],
    queryFn: () => getGym(id!),
    enabled: !!id,
  });

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-4 md:py-6">
        <Link to="/" className="text-xs text-ink-500 hover:text-ink-900">
          ← 返回浏览
        </Link>
        <h1 className="mt-3 text-xl font-semibold">编辑岩馆</h1>
        <div className="mt-4 rounded-2xl border border-ink-200 bg-white p-4 md:p-6">
          {gym.isLoading && <Loading />}
          {gym.isError && <ErrorBlock message="加载岩馆失败" />}
          {gym.data && <GymForm initial={gym.data} />}
        </div>
      </main>
      <Footer />
    </div>
  );
}
