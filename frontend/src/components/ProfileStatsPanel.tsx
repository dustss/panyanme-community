import type { ReactNode } from "react";
import { IconClickHint } from "./IconClickHint";

export interface ProfileStatsData {
  totalCheckIns: number;
  completed: number;
  tried: number;
  routesUploaded: number;
  betaShares: number;
}

function IconCheckCircle({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className={className} aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
      />
    </svg>
  );
}

function IconHeartFilled({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M11.645 20.91l-.007-.003-.022-.012a15.247 15.247 0 01-.383-.218 25.18 25.18 0 01-4.244-3.17C4.688 15.36 2.25 12.174 2.25 8.25 2.25 5.322 4.714 3 7.688 3A5.5 5.5 0 0112 5.052 5.5 5.5 0 0116.313 3c2.973 0 5.437 2.322 5.437 5.25 0 3.925-2.438 7.111-4.739 9.256a25.175 25.175 0 01-4.244 3.17l-.022.012-.007.003-.002.001h-.002z" />
    </svg>
  );
}

function IconMapPin({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className={className} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z"
      />
    </svg>
  );
}

function IconUpload({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className={className} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
    </svg>
  );
}

function IconBeta({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className={className} aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M7.5 8.25h9m-9 3H12m-9.75 1.51c0 1.6 1.123 2.994 2.707 3.227 1.129.166 2.27.293 3.423.379.35.026.67.21.865.501L12 21l2.755-4.133a1.14 1.14 0 01.865-.501 48.172 48.172 0 003.423-.379c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0012 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018z"
      />
    </svg>
  );
}

function StatCell({
  value,
  icon,
  label,
  hint,
  ariaLabel,
}: {
  value: number;
  icon: ReactNode;
  label: string;
  hint: string;
  ariaLabel: string;
}) {
  return (
    <div
      role="listitem"
      className="relative flex min-w-0 flex-col items-center justify-center gap-1 overflow-visible border-r border-ink-100 px-2 py-3 last:border-r-0 sm:px-3 sm:py-4"
    >
      <IconClickHint
        label={label}
        hint={hint}
        ariaLabel={ariaLabel}
        buttonClassName="rounded-lg p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-ink-400"
      >
        {icon}
      </IconClickHint>
      <span className="text-lg font-semibold tabular-nums text-ink-900 sm:text-xl">{value}</span>
      <span className="text-center text-[11px] text-ink-500 sm:text-xs">{label}</span>
    </div>
  );
}

/** 我的 / 公开主页统一的攀爬与社区贡献统计 */
export function ProfileStatsPanel({ stats }: { stats: ProfileStatsData }) {
  return (
    <div className="space-y-3">
      <div
        className="grid grid-cols-3 overflow-visible rounded-2xl border border-ink-200 bg-white"
        role="list"
        aria-label="攀爬统计"
      >
        <StatCell
          value={stats.totalCheckIns}
          label="累计打卡"
          hint="在各岩馆成功打卡的累计次数（同一馆多日分别计数）。"
          ariaLabel={`累计打卡：${stats.totalCheckIns} 次`}
          icon={<IconMapPin className="mx-auto h-5 w-5" />}
        />
        <StatCell
          value={stats.completed}
          label="已完成"
          hint="曾标记为「已完成」的线路条数。"
          ariaLabel={`已完成线路：${stats.completed} 条`}
          icon={<IconCheckCircle className="mx-auto h-5 w-5" />}
        />
        <StatCell
          value={stats.tried}
          label="已尝试"
          hint="点过 Try 的线路条数（同一线路只计一次）。"
          ariaLabel={`尝试过的线路：${stats.tried} 条`}
          icon={<IconHeartFilled className="mx-auto h-5 w-5" />}
        />
      </div>

      <div>
        <h2 className="mb-2 text-xs font-semibold text-ink-700">社区贡献</h2>
        <div
          className="grid grid-cols-2 overflow-visible rounded-2xl border border-ink-200 bg-white"
          role="list"
          aria-label="社区贡献统计"
        >
          <StatCell
            value={stats.routesUploaded}
            label="上传线路"
            hint="你创建并上架的线路总数。"
            ariaLabel={`上传线路：${stats.routesUploaded} 条`}
            icon={<IconUpload className="mx-auto h-5 w-5" />}
          />
          <StatCell
            value={stats.betaShares}
            label="Beta 分享"
            hint="发布过文字 Beta 或 Beta 图片/视频的线路数（同一线路计 1 次）。"
            ariaLabel={`Beta 分享：${stats.betaShares} 条线路`}
            icon={<IconBeta className="mx-auto h-5 w-5" />}
          />
        </div>
      </div>
    </div>
  );
}
