import type { BrainSolutionEval } from "../utils/brainSolutionEval";

function Meter({
  label,
  value,
  hint,
  invert,
}: {
  label: string;
  value: number;
  hint: string;
  /** true = 越高越「重」，用偏暖色强调负荷 */
  invert?: boolean;
}) {
  const good = invert ? value < 45 : value >= 70;
  const mid = invert ? value < 70 : value >= 45;
  const bar =
    good ? "bg-emerald-400" : mid ? "bg-amber-300" : "bg-rose-400";
  const text =
    good ? "text-emerald-300" : mid ? "text-amber-200" : "text-rose-300";

  return (
    <div className="rounded-lg bg-slate-900/60 px-2.5 py-2">
      <div className="flex items-baseline justify-between gap-2">
        <dt className="text-[11px] text-slate-400">{label}</dt>
        <dd className={`text-lg font-bold tabular-nums ${text}`}>{value}</dd>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-800">
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${value}%` }} />
      </div>
      <p className="mt-1 text-[10px] leading-snug text-slate-500">{hint}</p>
    </div>
  );
}

export function BrainSolutionEvalCard({ eval: result }: { eval: BrainSolutionEval }) {
  return (
    <div className="rounded-xl bg-slate-800/60 p-3 ring-1 ring-slate-700">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-bold text-slate-100">解法估算</h2>
          <p className="mt-0.5 text-[11px] text-slate-500">{result.disclaimer}</p>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Meter
          label="可行性"
          value={result.feasibility}
          hint="越高越容易够着、完成"
        />
        <Meter
          label="稳定性"
          value={result.stability}
          hint="越高越容易稳住重心"
        />
        <Meter
          label="累计强度"
          value={result.intensity}
          hint="越高越耗体力"
          invert
        />
      </dl>
      {result.notes.length > 0 && (
        <ul className="mt-3 space-y-1 text-xs text-slate-300">
          {result.notes.map((note) => (
            <li key={note} className="flex gap-1.5">
              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-slate-500" />
              <span>{note}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
