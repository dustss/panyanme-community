import { useEffect, useId, useRef, useState, type ReactNode } from "react";

interface IconClickHintProps {
  /** 气泡内完整说明文案 */
  hint: string;
  /** 用于默认 aria-label：「{label}，点击查看说明」 */
  label: string;
  /** 若提供则覆盖默认 aria-label（读屏用完整状态） */
  ariaLabel?: string;
  children: ReactNode;
  /** 传给外层 button，便于与周围配色一致 */
  buttonClassName?: string;
  /** 气泡在图标上方或下方 */
  placement?: "top" | "bottom";
}

/**
 * 点击图标弹出说明气泡（移动端友好）；再次点击图标或点页面其它处、按 Esc 关闭。
 * 若放在 `<Link>` 内，会自动阻止事件冒泡，避免误触跳转。
 */
export function IconClickHint({
  hint,
  label,
  ariaLabel,
  children,
  buttonClassName,
  placement = "bottom",
}: IconClickHintProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const tipId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const bubbleBase =
    "absolute left-1/2 z-[80] w-max max-w-[min(18rem,calc(100vw-1.5rem))] -translate-x-1/2 rounded-lg border border-ink-200 bg-white px-2.5 py-2 text-left text-xs leading-snug text-ink-800 shadow-lg";

  return (
    <div ref={wrapRef} className="relative inline-flex">
      <button
        type="button"
        className={
          buttonClassName ??
          "rounded-md p-0.5 text-current hover:bg-ink-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ink-400"
        }
        aria-expanded={open}
        aria-label={ariaLabel ?? `${label}，点击查看说明`}
        aria-describedby={open ? tipId : undefined}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        {children}
      </button>
      {open && (
        <div
          id={tipId}
          role="tooltip"
          className={
            placement === "bottom"
              ? `${bubbleBase} top-full mt-1.5`
              : `${bubbleBase} bottom-full mb-1.5`
          }
        >
          {hint}
        </div>
      )}
    </div>
  );
}
