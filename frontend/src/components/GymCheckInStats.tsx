import { useQuery } from "@tanstack/react-query";
import { getGymCheckInStats } from "../api/checkins";

interface Props {
  gymId: string;
}

function StatCell({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="text-lg font-semibold tabular-nums text-ink-900">{value}</div>
      <div className="mt-0.5 text-[11px] text-ink-500">{label}</div>
    </div>
  );
}

export function GymCheckInStats({ gymId }: Props) {
  const stats = useQuery({
    queryKey: ["gym-check-in-stats", gymId],
    queryFn: () => getGymCheckInStats(gymId),
  });

  if (stats.isLoading) {
    return <p className="text-xs text-ink-500">加载打卡热度…</p>;
  }
  if (stats.isError || !stats.data) {
    return null;
  }

  const { total_check_ins, unique_visitors, check_ins_last_7d } = stats.data;
  return (
    <div>
      <h2 className="text-sm font-semibold text-ink-900">打卡热度</h2>
      <div className="mt-2 grid grid-cols-3 gap-2 rounded-xl border border-ink-200 bg-ink-50/80 p-3 text-center">
        <StatCell label="累计打卡" value={total_check_ins} />
        <StatCell label="打卡用户" value={unique_visitors} />
        <StatCell label="近 7 日" value={check_ins_last_7d} />
      </div>
    </div>
  );
}
