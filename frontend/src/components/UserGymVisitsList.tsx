import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { getUserGymVisits } from "../api/checkins";
import { Loading, ErrorBlock } from "./Loading";
import { gymPath } from "../utils/seoPaths";

interface Props {
  username: string;
}

export function UserGymVisitsList({ username }: Props) {
  const visits = useQuery({
    queryKey: ["user-gym-visits", username],
    queryFn: () => getUserGymVisits(username),
  });

  if (visits.isLoading) return <Loading />;
  if (visits.isError) return <ErrorBlock message="加载打卡记录失败" />;
  if (!visits.data || visits.data.items.length === 0) {
    return <p className="text-sm text-ink-500">暂无岩馆打卡记录。</p>;
  }

  return (
    <section className="rounded-2xl border border-ink-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-ink-900">去过的岩馆</h2>
      <p className="mt-1 text-xs text-ink-500">
        累计打卡 {visits.data.total_check_ins} 次 · {visits.data.unique_gyms_visited} 家岩馆
      </p>
      <ul className="mt-3 space-y-2">
        {visits.data.items.map((row) => (
          <li key={row.gym.id}>
            <Link
              to={gymPath(row.gym)}
              className="flex items-center justify-between rounded-xl border border-ink-200 px-3 py-2 hover:border-ink-900"
            >
              <span className="text-sm font-medium text-ink-900">
                {row.gym.name}
                <span className="ml-1 font-normal text-ink-500">· {row.gym.city}</span>
              </span>
              <span className="text-xs text-ink-500">
                {row.visit_count} 次 ·{" "}
                {new Date(row.last_checked_in_at).toLocaleDateString("zh-CN")}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
