import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import {
  CHALLENGE_DURATION_MS,
  formatChallengeClock,
  type ChallengeEndReason,
  type ChallengeSessionSummary,
} from "../utils/routeChallengeBeta";

interface Props {
  open: boolean;
  routeTitle: string;
  difficulty: string;
  routeImageUrl?: string;
  tryBusy?: boolean;
  topBusy?: boolean;
  onTry: () => Promise<void> | void;
  onTop: () => Promise<void> | void;
  onEnd: (summary: ChallengeSessionSummary) => void;
}

export function RouteChallengeMode({
  open,
  routeTitle,
  difficulty,
  routeImageUrl,
  tryBusy,
  topBusy,
  onTry,
  onTop,
  onEnd,
}: Props) {
  const [startedAt, setStartedAt] = useState<Date | null>(null);
  const [remainingMs, setRemainingMs] = useState(CHALLENGE_DURATION_MS);
  const [sessionTries, setSessionTries] = useState(0);
  const [topped, setTopped] = useState(false);
  const [tryFloats, setTryFloats] = useState<{ id: number }[]>([]);
  const endingRef = useRef(false);
  const sessionRef = useRef({ tryCount: 0, topped: false, startedAt: null as Date | null });
  const onEndRef = useRef(onEnd);
  const onTryRef = useRef(onTry);
  const onTopRef = useRef(onTop);
  onEndRef.current = onEnd;
  onTryRef.current = onTry;
  onTopRef.current = onTop;

  const finish = (reason: ChallengeEndReason) => {
    if (endingRef.current) return;
    endingRef.current = true;
    const start = sessionRef.current.startedAt ?? new Date();
    onEndRef.current({
      startedAt: start,
      tryCount: sessionRef.current.tryCount,
      topped: sessionRef.current.topped || reason === "top",
      endReason: reason,
    });
  };

  useEffect(() => {
    if (!open) {
      endingRef.current = false;
      setStartedAt(null);
      setRemainingMs(CHALLENGE_DURATION_MS);
      setSessionTries(0);
      setTopped(false);
      setTryFloats([]);
      sessionRef.current = { tryCount: 0, topped: false, startedAt: null };
      return;
    }
    endingRef.current = false;
    const start = new Date();
    setStartedAt(start);
    setRemainingMs(CHALLENGE_DURATION_MS);
    setSessionTries(0);
    setTopped(false);
    sessionRef.current = { tryCount: 0, topped: false, startedAt: start };
  }, [open]);

  useEffect(() => {
    if (!open || !startedAt) return;
    const tick = () => {
      const left = Math.max(0, CHALLENGE_DURATION_MS - (Date.now() - startedAt.getTime()));
      setRemainingMs(left);
      if (left <= 0) finish("timeout");
    };
    tick();
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
    // finish reads refs; intentionally omit from deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, startedAt]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open || !startedAt) return null;

  const urgent = remainingMs <= 30_000;
  const clock = formatChallengeClock(remainingMs);
  const title = routeTitle.trim() || difficulty;

  const handleTry = async () => {
    if (endingRef.current || tryBusy) return;
    const id = Date.now() + Math.random();
    setTryFloats((prev) => [...prev, { id }]);
    window.setTimeout(() => {
      setTryFloats((prev) => prev.filter((f) => f.id !== id));
    }, 700);
    setSessionTries((n) => {
      const next = n + 1;
      sessionRef.current.tryCount = next;
      return next;
    });
    try {
      await onTryRef.current();
    } catch {
      // Parent surfaces API errors; keep optimistic session count for the summary.
    }
  };

  const handleTop = async () => {
    if (endingRef.current || topBusy || topped) return;
    setTopped(true);
    sessionRef.current.topped = true;
    try {
      await onTopRef.current();
    } catch {
      setTopped(false);
      sessionRef.current.topped = false;
      return;
    }
    finish("top");
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col bg-ink-950 text-white"
      role="dialog"
      aria-modal="true"
      aria-label="4分钟挑战"
    >
      {routeImageUrl && (
        <div
          className="pointer-events-none absolute inset-0 opacity-25"
          aria-hidden
          style={{
            backgroundImage: `url(${routeImageUrl})`,
            backgroundSize: "cover",
            backgroundPosition: "center",
            filter: "blur(8px) saturate(0.7)",
          }}
        />
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-ink-950/80 via-ink-950/90 to-ink-950" />

      <header className="relative z-10 flex items-center justify-between gap-3 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-amber-300/90">
            4分钟挑战
          </p>
          <p className="truncate text-sm font-semibold text-white/90">{title}</p>
        </div>
        <button
          type="button"
          onClick={() => finish("exit")}
          className="shrink-0 rounded-lg border border-white/20 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/85 hover:bg-white/10"
        >
          退出挑战
        </button>
      </header>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center px-6">
        <p
          className={clsx(
            "font-mono text-[clamp(4.5rem,22vw,8rem)] font-bold leading-none tracking-tight tabular-nums",
            urgent ? "text-rose-400 animate-pulse" : "text-white",
          )}
          aria-live="polite"
        >
          {clock}
        </p>
        <p className="mt-4 text-sm text-white/55">倒计时中 · 不可暂停</p>
        <p className="mt-6 text-base text-white/80">
          本局尝试{" "}
          <span className="font-semibold tabular-nums text-amber-300">{sessionTries}</span> 次
        </p>
      </div>

      <footer className="relative z-10 shrink-0 border-t border-white/10 bg-ink-950/80 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 backdrop-blur-sm">
        <div className="mx-auto flex w-full max-w-md gap-3">
          <span className="relative flex-1">
            <button
              type="button"
              onClick={() => void handleTry()}
              disabled={!!tryBusy || endingRef.current}
              className="flex h-14 w-full items-center justify-center rounded-2xl border border-white/25 bg-white/10 text-lg font-semibold tracking-wide text-white hover:bg-white/15 disabled:opacity-50"
            >
              Try
            </button>
            {tryFloats.map((f) => (
              <span
                key={f.id}
                className="pointer-events-none absolute left-1/2 top-0 z-10 -translate-x-1/2 animate-try-plus text-sm font-bold text-rose-400"
                aria-hidden
              >
                +1
              </span>
            ))}
          </span>
          <button
            type="button"
            onClick={() => void handleTop()}
            disabled={!!topBusy || topped || endingRef.current}
            className={clsx(
              "flex h-14 flex-1 items-center justify-center rounded-2xl text-lg font-semibold tracking-wide disabled:opacity-50",
              topped
                ? "border border-emerald-400/40 bg-emerald-500/20 text-emerald-200"
                : "border border-amber-400/50 bg-amber-400 text-ink-950 hover:bg-amber-300",
            )}
          >
            {topped ? "Top ✓" : "Top"}
          </button>
        </div>
        <p className="mx-auto mt-3 max-w-md text-center text-[11px] leading-relaxed text-white/45">
          Try 计入尝试；Top 表示完攀并结束挑战。结束后将自动生成一条 Beta 摘要。
        </p>
      </footer>
    </div>
  );
}
