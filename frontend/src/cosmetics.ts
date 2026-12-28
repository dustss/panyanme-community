/** 与后端 `app/xp_config.py` 的装扮 key 对齐（展示文案 + 相框样式） */

export const FRAME_LABELS: Record<string, string> = {
  frame_chalk: "灵粉启蒙框",
  frame_bronze: "青铜法阵框",
  frame_copper: "赤焰灵纹框",
  frame_jade: "碧玉护心框",
  frame_coral: "赤霞珊瑚框",
  frame_sapphire: "沧海星砂框",
  frame_silver: "月华银轮框",
  frame_amethyst: "紫府灵晶框",
  frame_ruby: "朱雀焰羽框",
  frame_emerald: "青木长生框",
  frame_gold: "金阙天光框",
  frame_aurora: "极光流云框",
  frame_glacier: "玄冰琉璃框",
  frame_volcano: "熔岩业火框",
  frame_nebula: "星河秘境框",
  frame_solar: "曜日神冕框",
  frame_mythic: "太古神纹框",
  frame_celestial: "九霄天门框",
  frame_legend: "飞升仙尊框",
};

export const PREFIX_LABELS: Record<string, string> = {
  prefix_rookie: "叩仙门",
  prefix_wallflower: "引气入体",
  prefix_hold_spotter: "炼气期",
  prefix_climber: "筑基期",
  prefix_beta_reader: "开光期",
  prefix_dyno: "辟谷期",
  prefix_crimp: "心动期",
  prefix_sloper: "灵寂期",
  prefix_crusher: "金丹期",
  prefix_redpoint: "元婴期",
  prefix_flash: "出窍期",
  prefix_onsight: "分神期",
  prefix_setter_friend: "化神期",
  prefix_veteran: "炼虚期",
  prefix_summit: "合体期",
  prefix_crag_rat: "大乘期",
  prefix_send_machine: "渡劫期",
  prefix_legend: "真仙境",
  prefix_goat: "逍遥仙尊",
};

export type FrameVariant = "plain" | "ring" | "gradient";

export interface FrameStyle {
  variant: FrameVariant;
  /** 最外层 */
  outer: string;
  /** variant=gradient 时中间渐变描边 */
  border?: string;
  /** variant=ring 时绝对定位环 */
  ring?: string;
  /** 额外光晕层 */
  aura?: string;
  accent?: string;
}

const FRAME_STYLES: Record<string, FrameStyle> = {
  frame_chalk: {
    variant: "ring",
    outer: "p-0.5",
    ring: "absolute inset-0 rounded-full border-2 border-dashed border-slate-300/90 shadow-sm shadow-slate-200",
    aura: "absolute -inset-1 rounded-full bg-slate-200/25 blur-sm",
  },
  frame_bronze: {
    variant: "gradient",
    outer:
      "rounded-full p-[2px] bg-[conic-gradient(from_20deg,#78350f,#f59e0b,#92400e,#fde68a,#78350f)] shadow-md shadow-amber-300/40",
    border: "rounded-full bg-white p-[1px]",
    aura: "absolute -inset-1 rounded-full bg-amber-300/20 blur-md",
  },
  frame_copper: {
    variant: "ring",
    outer: "p-0.5",
    ring: "absolute inset-0 rounded-full ring-2 ring-orange-500 ring-offset-2 ring-offset-white shadow-[0_0_10px_rgba(249,115,22,0.55)]",
    accent: "absolute -right-0.5 top-1 h-1.5 w-1.5 rounded-full bg-orange-200 shadow-[0_0_8px_rgba(251,146,60,0.85)]",
  },
  frame_jade: {
    variant: "ring",
    outer: "p-0.5",
    ring: "absolute inset-0 rounded-full ring-2 ring-emerald-400 ring-offset-2 ring-offset-white shadow-[0_0_10px_rgba(52,211,153,0.5)]",
    aura: "absolute -inset-1 rounded-full bg-emerald-300/20 blur-md",
    accent: "absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-emerald-200 shadow-[0_0_8px_rgba(110,231,183,0.9)]",
  },
  frame_coral: {
    variant: "ring",
    outer: "p-0.5",
    ring: "absolute inset-0 rounded-full ring-2 ring-rose-400 ring-offset-2 ring-offset-white shadow-[0_0_10px_rgba(251,113,133,0.5)]",
    accent: "absolute bottom-0 right-0 h-1.5 w-1.5 rounded-full bg-pink-200 shadow-[0_0_8px_rgba(251,113,133,0.8)]",
  },
  frame_sapphire: {
    variant: "ring",
    outer: "p-0.5",
    ring: "absolute inset-0 rounded-full ring-2 ring-blue-500 ring-offset-2 ring-offset-white shadow-[0_0_11px_rgba(59,130,246,0.55)]",
    aura: "absolute -inset-1 rounded-full bg-blue-300/20 blur-md",
  },
  frame_silver: {
    variant: "gradient",
    outer:
      "rounded-full p-[2px] bg-[conic-gradient(from_120deg,#94a3b8,#ffffff,#cbd5e1,#64748b,#f8fafc,#94a3b8)] shadow-md shadow-slate-300/60",
    border: "rounded-full bg-white p-[1px]",
    aura: "absolute -inset-1 rounded-full bg-slate-200/40 blur-md",
  },
  frame_amethyst: {
    variant: "ring",
    outer: "p-0.5",
    ring: "absolute inset-0 rounded-full ring-2 ring-violet-500 ring-offset-2 ring-offset-white shadow-[0_0_12px_rgba(139,92,246,0.6)]",
    aura: "absolute -inset-1 rounded-full bg-violet-400/20 blur-md",
    accent: "absolute -left-0.5 -bottom-0.5 h-1.5 w-1.5 rounded-full bg-violet-200 shadow-[0_0_8px_rgba(196,181,253,0.95)]",
  },
  frame_ruby: {
    variant: "ring",
    outer: "p-0.5",
    ring: "absolute inset-0 rounded-full ring-2 ring-red-500 ring-offset-2 ring-offset-white shadow-[0_0_12px_rgba(239,68,68,0.6)]",
    accent: "absolute left-0 top-0 h-1.5 w-1.5 rounded-full bg-red-200 shadow-[0_0_9px_rgba(248,113,113,0.9)]",
  },
  frame_emerald: {
    variant: "ring",
    outer: "p-0.5",
    ring: "absolute inset-0 rounded-full ring-2 ring-green-500 ring-offset-2 ring-offset-white shadow-[0_0_12px_rgba(34,197,94,0.58)]",
    aura: "absolute -inset-1 rounded-full bg-lime-300/20 blur-md",
  },
  frame_gold: {
    variant: "gradient",
    outer:
      "rounded-full p-[2px] bg-[conic-gradient(from_45deg,#f59e0b,#fef3c7,#fbbf24,#b45309,#fde68a,#f59e0b)] shadow-lg shadow-amber-300/60 motion-safe:animate-pulse",
    border: "rounded-full bg-white p-[1px]",
    aura: "absolute -inset-1.5 rounded-full bg-amber-300/30 blur-md",
  },
  frame_aurora: {
    variant: "gradient",
    outer:
      "rounded-full p-[2px] bg-gradient-to-r from-cyan-300 via-fuchsia-400 to-emerald-300 shadow-lg shadow-cyan-300/40 motion-safe:animate-pulse",
    border: "rounded-full bg-white p-[1px]",
    aura: "absolute -inset-1.5 rounded-full bg-gradient-to-r from-cyan-300/25 via-fuchsia-300/25 to-emerald-300/25 blur-md",
  },
  frame_glacier: {
    variant: "ring",
    outer: "p-0.5",
    ring: "absolute inset-0 rounded-full border border-white ring-2 ring-sky-300 ring-offset-2 ring-offset-white shadow-[0_0_14px_rgba(125,211,252,0.75)]",
    aura: "absolute -inset-1.5 rounded-full bg-sky-200/30 blur-md",
  },
  frame_volcano: {
    variant: "gradient",
    outer:
      "rounded-full p-[2px] bg-[conic-gradient(from_180deg,#7f1d1d,#ef4444,#fb923c,#facc15,#991b1b,#7f1d1d)] shadow-lg shadow-orange-400/50",
    border: "rounded-full bg-white p-[1px]",
    aura: "absolute -inset-1.5 rounded-full bg-orange-400/30 blur-md",
  },
  frame_nebula: {
    variant: "gradient",
    outer:
      "rounded-full p-[2px] bg-[conic-gradient(from_70deg,#312e81,#7c3aed,#db2777,#22d3ee,#312e81)] shadow-lg shadow-purple-400/50",
    border: "rounded-full bg-white p-[1px]",
    aura: "absolute -inset-1.5 rounded-full bg-purple-400/30 blur-md",
    accent: "absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-cyan-200 shadow-[0_0_9px_rgba(103,232,249,0.9)]",
  },
  frame_solar: {
    variant: "ring",
    outer: "p-1",
    ring: "absolute inset-0 rounded-full ring-2 ring-amber-300 ring-offset-2 ring-offset-white shadow-[0_0_18px_rgba(251,191,36,0.75)]",
    aura: "absolute -inset-2 rounded-full bg-yellow-300/25 blur-md motion-safe:animate-pulse",
    accent: "absolute left-1 top-1 h-1.5 w-1.5 rounded-full bg-yellow-100 shadow-[0_0_10px_rgba(254,240,138,1)]",
  },
  frame_mythic: {
    variant: "gradient",
    outer:
      "rounded-full p-[2px] bg-[conic-gradient(from_110deg,#6d28d9,#ec4899,#f59e0b,#22c55e,#6d28d9)] shadow-xl shadow-violet-400/50 motion-safe:animate-pulse",
    border: "rounded-full bg-white p-[1px]",
    aura: "absolute -inset-2 rounded-full bg-fuchsia-400/25 blur-lg",
  },
  frame_celestial: {
    variant: "ring",
    outer: "p-1",
    ring: "absolute inset-0 rounded-full ring-2 ring-indigo-300 ring-offset-2 ring-offset-white shadow-[0_0_20px_rgba(129,140,248,0.75)]",
    aura: "absolute -inset-2 rounded-full bg-indigo-400/25 blur-lg motion-safe:animate-pulse",
    accent: "absolute inset-1 rounded-full border border-indigo-100/80 shadow-inner",
  },
  frame_legend: {
    variant: "gradient",
    outer:
      "rounded-full p-[3px] bg-[conic-gradient(from_90deg,#fef3c7,#f59e0b,#ec4899,#8b5cf6,#22d3ee,#fef3c7)] shadow-xl shadow-fuchsia-400/60 motion-safe:animate-pulse",
    border: "rounded-full bg-white p-[1px]",
    aura: "absolute -inset-2 rounded-full bg-gradient-to-r from-amber-300/30 via-fuchsia-300/30 to-cyan-300/30 blur-lg",
    accent: "absolute -right-1 -top-1 h-2 w-2 rounded-full bg-white shadow-[0_0_12px_rgba(255,255,255,1)]",
  },
};

export function getFrameStyle(key: string | null | undefined): FrameStyle | null {
  if (!key) return null;
  return FRAME_STYLES[key] ?? null;
}

/** @deprecated */
export function frameRingClass(key: string | null | undefined): string {
  const s = getFrameStyle(key);
  if (!s) return "";
  return s.outer;
}

export function cosmeticLabel(key: string, kind: "frame" | "prefix"): string {
  if (kind === "frame") return FRAME_LABELS[key] ?? key;
  return PREFIX_LABELS[key] ?? key;
}

export function formatUnlockedCosmetics(keys: string[]): string {
  return keys
    .map((k) => {
      if (k.startsWith("frame_")) return cosmeticLabel(k, "frame");
      if (k.startsWith("prefix_")) return cosmeticLabel(k, "prefix");
      return k;
    })
    .join("、");
}
