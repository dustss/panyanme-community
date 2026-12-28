import { Link } from "react-router-dom";

export function BetaSquareEntryCard() {
  return (
    <Link
      to="/feed/beta-square"
      className="mb-3 block overflow-hidden rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-500 via-indigo-500 to-violet-600 p-4 text-white shadow-sm transition active:scale-[0.99]"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-white/80">Beta 广场</p>
          <p className="mt-1 text-base font-semibold leading-snug">刷一刷岩友的 Beta 视频</p>
          <p className="mt-1 text-xs text-white/80">近一周全站更新 · 上滑随机发现</p>
        </div>
        <span
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/15 text-2xl"
          aria-hidden
        >
          ▶
        </span>
      </div>
    </Link>
  );
}
