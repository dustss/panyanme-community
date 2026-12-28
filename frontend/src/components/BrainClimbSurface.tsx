import type { ReactNode } from "react";

/**
 * 脑攀是站内唯一的深色区域，而移动端外壳 main 是浅色且限宽 max-w-lg。
 * 用 fixed 铺满视口的底板，才能在任意外壳宽度下都盖住浅色背景；内容层
 * 加 relative 以压在底板之上（Header 的 z-30 / 底 Tab 的 z-40 仍在最上）。
 */
export function BrainClimbSurface({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className="min-h-[100dvh]">
      <div className="fixed inset-0 bg-slate-950" aria-hidden />
      <div className={`relative ${className}`}>{children}</div>
    </div>
  );
}
