import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { listUserClimbingPlans, formatPlanGroupLabel } from "../api/climbingPlans";
import { Loading } from "./Loading";
import { gymPath } from "../utils/seoPaths";

interface Props {
  username: string;
}

export function UserUpcomingPlans({ username }: Props) {
  const plans = useQuery({
    queryKey: ["user-climbing-plans", username],
    queryFn: () => listUserClimbingPlans(username),
  });

  if (plans.isLoading) return <Loading />;
  if (!plans.data?.length) return null;

  return (
    <section className="mt-4 rounded-2xl border border-ink-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-ink-900">即将攀爬</h2>
      <ul className="mt-3 space-y-2">
        {plans.data.map((plan) => (
          <li key={plan.id} className="text-sm">
            <Link to={`/plans/${plan.id}`} className="font-medium text-ink-900 hover:underline">
              {formatPlanGroupLabel(plan.plan_date, plan.time_slot)}
            </Link>
            {plan.gym && (
              <Link
                to={gymPath(plan.gym)}
                className="ml-2 text-xs text-ink-500 hover:underline"
              >
                {plan.gym.name}
              </Link>
            )}
            {plan.note && (
              <span className="mt-0.5 block text-xs text-ink-500">「{plan.note}」</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
