import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { listCityClimbingPlans } from "../api/climbingPlans";
import { gymPath } from "../utils/seoPaths";

interface Props {
  city: string;
}

export function CityClimbingPlansSummary({ city }: Props) {
  const data = useQuery({
    queryKey: ["city-climbing-plans", city],
    queryFn: () => listCityClimbingPlans(city),
  });

  if (!data.data?.items.length) return null;

  return (
    <section className="mt-6 rounded-2xl border border-ink-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-ink-900">{city} · 近期约爬</h2>
      <p className="mt-0.5 text-xs text-ink-500">未来 7 天各岩馆攀爬计划概览</p>
      <ul className="mt-3 space-y-2">
        {data.data.items.map((item) => (
          <li key={item.gym.id} className="flex items-center justify-between text-sm">
            <Link to={gymPath(item.gym)} className="font-medium text-ink-900 hover:underline">
              {item.gym.name}
            </Link>
            <span className="text-xs text-ink-500">
              {item.plan_count} 人 · {item.group_count} 个时段
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
