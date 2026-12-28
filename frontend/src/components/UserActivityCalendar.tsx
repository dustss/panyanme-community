import { useMemo } from "react";
import clsx from "clsx";
import type { UserCompletionActivityOut } from "../types";

const LEVEL_CLASSES = [
  "bg-ink-100",
  "bg-emerald-100",
  "bg-emerald-300",
  "bg-emerald-500",
  "bg-emerald-700",
] as const;

const WEEKDAY_LABELS = ["日", "一", "二", "三", "四", "五", "六"];
const CALENDAR_WEEKS = 24;
const CELLS_PER_WEEK = 7;

function countLevel(count: number): number {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  if (count === 3) return 3;
  return 4;
}

interface HeatCell {
  date: string;
  count: number;
  inRange: boolean;
}

function parseDate(iso: string): Date {
  return new Date(`${iso}T12:00:00+08:00`);
}

function formatDate(iso: string): string {
  return parseDate(iso).toLocaleDateString("zh-CN", {
    month: "short",
    day: "numeric",
    timeZone: "Asia/Shanghai",
  });
}

function buildWeekColumns(
  days: UserCompletionActivityOut["days"],
  toDate: string,
): HeatCell[][] {
  if (days.length === 0) return [];

  const todayEnd = parseDate(toDate);
  todayEnd.setHours(23, 59, 59, 999);
  const expectedCells = CALENDAR_WEEKS * CELLS_PER_WEEK;
  const gridDays = days.slice(0, expectedCells);

  const columns: HeatCell[][] = [];
  for (let w = 0; w < CALENDAR_WEEKS; w++) {
    const week: HeatCell[] = [];
    for (let dow = 0; dow < CELLS_PER_WEEK; dow++) {
      const day = gridDays[w * CELLS_PER_WEEK + dow];
      if (!day) break;
      const cellDate = parseDate(day.date);
      const inRange = cellDate <= todayEnd;
      week.push({
        date: day.date,
        count: inRange ? day.count : 0,
        inRange,
      });
    }
    if (week.length > 0) columns.push(week);
  }

  return columns;
}

export function UserActivityCalendar({
  activity,
}: {
  activity: UserCompletionActivityOut;
}) {
  const columns = useMemo(
    () => buildWeekColumns(activity.days, activity.to_date),
    [activity.days, activity.to_date],
  );
  const activeDays = useMemo(
    () => activity.days.filter((d) => d.count > 0).length,
    [activity.days],
  );

  if (columns.length === 0) {
    return null;
  }

  return (
    <section className="rounded-2xl border border-ink-200 bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink-900">攀爬活跃度</h2>
        <p className="text-xs text-ink-500">
          最近半年完攀 {activity.total_completions} 条 · 尝试 {activity.total_tries} 次 · 活跃 {activeDays} 天
        </p>
      </div>
      <p className="mt-0.5 text-xs text-ink-500">
        {parseDate(activity.from_date).toLocaleDateString("zh-CN", {
          year: "numeric",
          month: "short",
          timeZone: "Asia/Shanghai",
        })}
        {" – "}
        {parseDate(activity.to_date).toLocaleDateString("zh-CN", {
          year: "numeric",
          month: "short",
          timeZone: "Asia/Shanghai",
        })}
        · 按完攀与尝试次数着色
      </p>

      <div className="mt-3 overflow-x-auto pb-1">
        <div className="min-w-max">
          <div className="flex gap-[3px]">
            <div className="flex w-7 shrink-0 flex-col gap-[3px] pt-0.5 text-[10px] leading-none text-ink-400">
              {WEEKDAY_LABELS.map((label, idx) => (
                <div
                  key={label}
                  className={clsx(
                    "flex h-[11px] items-center",
                    idx % 2 === 0 ? "opacity-100" : "opacity-0 sm:opacity-100",
                  )}
                >
                  {idx % 2 === 0 ? label : ""}
                </div>
              ))}
            </div>

            <div className="flex gap-[3px]">
              {columns.map((week, weekIdx) => (
                <div key={weekIdx} className="flex flex-col gap-[3px]">
                  {week.map((cell) => {
                    const level = cell.inRange ? countLevel(cell.count) : 0;
                    return (
                      <div
                        key={cell.date}
                        title={
                          cell.inRange
                            ? `${formatDate(cell.date)}：完攀 ${cell.count} 条`
                            : undefined
                        }
                        className={clsx(
                          "h-[11px] w-[11px] rounded-sm",
                          cell.inRange ? LEVEL_CLASSES[level] : "bg-transparent",
                        )}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-end gap-1 text-[10px] text-ink-500">
        <span>少</span>
        {LEVEL_CLASSES.map((cls, idx) => (
          <div key={cls} className={clsx("h-[11px] w-[11px] rounded-sm", cls)} title={`等级 ${idx}`} />
        ))}
        <span>多</span>
      </div>
    </section>
  );
}
