import { ProfileStatsPanel } from "./ProfileStatsPanel";

const SAMPLE_STATS = {
  totalCheckIns: 8,
  completed: 24,
  tried: 15,
  routesUploaded: 3,
  betaShares: 5,
} as const;

function GuestOverlay({ label }: { label: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-2xl bg-white/70 backdrop-blur-[1px]">
      <span className="rounded-full border border-ink-200 bg-white px-3 py-1 text-xs text-ink-600">{label}</span>
    </div>
  );
}

export function GuestProfileSections() {
  return (
    <>
      <div className="relative">
        <div className="opacity-50 saturate-50">
          <ProfileStatsPanel stats={SAMPLE_STATS} />
        </div>
        <GuestOverlay label="登录后生成你的攀爬统计" />
      </div>

      <section className="relative rounded-2xl border border-dashed border-ink-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-ink-900">攀爬活跃度</h2>
        <p className="mt-1 text-xs text-ink-500">每次标记完攀后，半年热力图会自动点亮</p>
        <div className="mt-4 grid grid-cols-12 gap-1 rounded-xl bg-ink-50 p-3">
          {Array.from({ length: 48 }).map((_, i) => (
            <span
              key={i}
              className={
                i % 11 === 0 || i % 17 === 0
                  ? "h-2 rounded-sm bg-emerald-500"
                  : i % 7 === 0
                    ? "h-2 rounded-sm bg-emerald-200"
                    : "h-2 rounded-sm bg-ink-100"
              }
            />
          ))}
        </div>
        <GuestOverlay label="登录后记录攀爬历史" />
      </section>

      <section className="relative rounded-2xl border border-dashed border-ink-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-ink-900">去过的岩馆</h2>
        <p className="mt-1 text-xs text-ink-500">打卡过的岩馆与到访次数将显示在这里</p>
        <ul className="mt-3 space-y-2">
          {["常去岩馆 · 3 次 · 最近本周", "第一次挑战的馆 · 1 次 · 上月"].map((text) => (
            <li key={text} className="rounded-xl border border-ink-100 bg-ink-50/80 px-3 py-2 text-xs text-ink-500">
              {text}
            </li>
          ))}
        </ul>
        <GuestOverlay label="登录后同步打卡记录" />
      </section>
    </>
  );
}
