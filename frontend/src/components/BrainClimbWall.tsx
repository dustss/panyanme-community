import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { BrainHoldStat, BrainWallStat, Limb, PuzzleHold } from "../types";
import {
  LIMBS,
  LIMB_LABELS,
  WALL_GRID_COLS,
  WALL_GRID_ROWS,
  applyMove,
  contactKey,
  hitTest,
  limbsOn,
  type BodyState,
  type Contact,
  type SolutionDiff,
} from "../utils/brainClimbing";
import {
  anchorOf,
  buildFigure,
  easeInOutCubic,
  lerpFigure,
  reachRadius,
  stretchRatio,
  toIso,
  unitsPerMeter,
  type Figure,
  type FigureLimb,
  type Pt,
} from "../utils/brainFigure";

export const LIMB_COLORS: Record<Limb, string> = {
  LH: "#38bdf8",
  RH: "#fb923c",
  LF: "#34d399",
  RF: "#f472b6",
};

/** 竖构图是攀岩照片的常态，图片没加载完前先按 3:4 排版，避免首帧跳动 */
const DEFAULT_ASPECT = 3 / 4;

/** 一步移动的补间时长。回放每步间隔 950ms，留足停顿才看得清落在哪 */
const TWEEN_MS = 380;

/** 骨骼描边宽度（等比空间单位）。上段比下段粗，看起来才有上臂/前臂之分 */
const UPPER_W = 0.021;
const LOWER_W = 0.015;
/** 肢体的深色描边，压在彩色骨骼下面当轮廓，免得贴在花墙上糊成一片 */
const OUTLINE_EXTRA = 0.009;
const OUTLINE = "rgba(15,23,42,0.6)";

const SKIN = "rgba(226,232,240,0.94)";

/** 把手相对接触点的像素偏移：错开一点，接触点本身还能被点到 */
const HANDLE_OFFSET: Record<Limb, [number, number]> = {
  LH: [-16, -14],
  RH: [16, -14],
  LF: [-16, 14],
  RF: [16, 14],
};

type Drag = {
  limb: Limb;
  pointer: Pt;
  /** 指针当前解析出的接触：岩点 / 墙面 / 拖出画面即松开 */
  target: Contact | null;
};

type Props = {
  imageUrl: string;
  imageAlt?: string;
  /** 默认面朝墙；背对墙时按正面视角交换左右肢体的根部与自然站位 */
  facingAway?: boolean;
  holds: PuzzleHold[];
  body: BodyState;
  /** 点岩点：由系统推断该动哪只肢体 */
  onPickHold?: (hold: PuzzleHold) => void;
  /** 拖动某只肢体到某处：肢体与接触类型都是玩家明确指定的 */
  onPlaceContact?: (limb: Limb, contact: Contact) => void;
  /** 揭晓模式：按使用热度给岩点上色，并关闭交互 */
  heatmap?: BrainHoldStat[] | null;
  /** 墙面（无岩点）落点的网格热度 */
  wallHeatmap?: BrainWallStat[] | null;
  /** 高亮当前步落在哪些岩点（组合步可多个） */
  spotlightOrdinals?: number[] | null;
  /** 当前步落在墙面时的高亮位置（组合步可多个） */
  spotlightWalls?: { x: number; y: number }[] | null;
  /** 当前步动的肢体，回放时呼吸高亮 */
  spotlightLimbs?: Limb[] | null;
  /** 假人的头用谁的头像 */
  avatarUrl?: string | null;
  /** 强制显示/隐藏假人。回放别人的解法时揭晓模式也要有人 */
  figureVisible?: boolean;
  /** 两套解法对比：岩点/墙面标成共有、仅 A、仅 B */
  compareDiff?: SolutionDiff | null;
  disabled?: boolean;
};

function polygonPoints(hold: PuzzleHold): string {
  return hold.polygon.map(([x, y]) => `${x},${y}`).join(" ");
}

function contactLabel(contact: Contact | null): string {
  if (!contact) return "";
  if (contact.kind === "hold") return `#${contact.hold}`;
  if (contact.kind === "wall") return "墙面（无点）";
  return "松开悬空";
}

/** 躯干：肩线到髋线的梯形，腰部略微收进去，比直角四边形像人得多 */
function torsoPath(f: Figure): string {
  const c = (a: Pt, b: Pt, t: number): Pt => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  });
  const midL = c(f.shoulderL, f.hipL, 0.55);
  const midR = c(f.shoulderR, f.hipR, 0.55);
  const spine = c(midL, midR, 0.5);
  // 控制点朝中轴收一收才有腰线；落在直线上的话曲线和直边没区别
  const waistL = c(midL, spine, 0.22);
  const waistR = c(midR, spine, 0.22);
  return [
    `M ${f.shoulderL.x} ${f.shoulderL.y}`,
    `L ${f.shoulderR.x} ${f.shoulderR.y}`,
    `Q ${waistR.x} ${waistR.y} ${f.hipR.x} ${f.hipR.y}`,
    `L ${f.hipL.x} ${f.hipL.y}`,
    `Q ${waistL.x} ${waistL.y} ${f.shoulderL.x} ${f.shoulderL.y}`,
    "Z",
  ].join(" ");
}

/** 手掌 / 脚掌：手是小圆，脚是顺着小腿方向压扁的椭圆 */
function EndEffector({ limb, joint, to, color }: {
  limb: Limb;
  joint: Pt;
  to: Pt;
  color: string;
}) {
  if (limb === "LH" || limb === "RH") {
    return (
      <circle cx={to.x} cy={to.y} r={0.017} fill={color} stroke={OUTLINE} strokeWidth={0.004} />
    );
  }
  const angle = (Math.atan2(to.y - joint.y, to.x - joint.x) * 180) / Math.PI;
  return (
    <ellipse
      cx={to.x}
      cy={to.y}
      rx={0.026}
      ry={0.013}
      transform={`rotate(${angle + 90} ${to.x} ${to.y})`}
      fill={color}
      stroke={OUTLINE}
      strokeWidth={0.004}
    />
  );
}

function LimbBones({
  fl,
  color,
  tip,
  joint,
  opacity,
  overreach,
  highlight,
}: {
  fl: FigureLimb;
  color: string;
  tip: Pt;
  joint: Pt;
  opacity: number;
  overreach: boolean;
  highlight: boolean;
}) {
  const upperD = `M ${fl.from.x} ${fl.from.y} L ${joint.x} ${joint.y}`;
  const lowerD = `M ${joint.x} ${joint.y} L ${tip.x} ${tip.y}`;
  const stroke = overreach ? "#f87171" : color;
  return (
    <g opacity={opacity}>
      {highlight && (
        <path
          d={`${upperD} ${lowerD}`}
          fill="none"
          stroke={color}
          strokeWidth={UPPER_W + 0.024}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.3}
        >
          <animate
            attributeName="opacity"
            values="0.12;0.5;0.12"
            dur="1.1s"
            repeatCount="indefinite"
          />
        </path>
      )}
      <path
        d={upperD}
        fill="none"
        stroke={OUTLINE}
        strokeWidth={UPPER_W + OUTLINE_EXTRA}
        strokeLinecap="round"
      />
      <path
        d={lowerD}
        fill="none"
        stroke={OUTLINE}
        strokeWidth={LOWER_W + OUTLINE_EXTRA}
        strokeLinecap="round"
      />
      <path
        d={upperD}
        fill="none"
        stroke={stroke}
        strokeWidth={UPPER_W}
        strokeLinecap="round"
        strokeDasharray={overreach ? "0.024 0.016" : undefined}
      />
      <path
        d={lowerD}
        fill="none"
        stroke={stroke}
        strokeWidth={LOWER_W}
        strokeLinecap="round"
        strokeDasharray={overreach ? "0.024 0.016" : undefined}
      />
      {/* 肘 / 膝 */}
      <circle cx={joint.x} cy={joint.y} r={0.0105} fill={stroke} stroke={OUTLINE} strokeWidth={0.004} />
      <EndEffector limb={fl.limb} joint={joint} to={tip} color={stroke} />
    </g>
  );
}

export const COMPARE_COLORS = {
  shared: "#94a3b8",
  onlyA: "#22d3ee",
  onlyB: "#fbbf24",
} as const;

export function BrainClimbWall({
  imageUrl,
  imageAlt = "脑攀线路岩壁",
  facingAway = false,
  holds,
  body,
  onPickHold,
  onPlaceContact,
  heatmap,
  wallHeatmap,
  spotlightOrdinals,
  spotlightWalls,
  spotlightLimbs,
  avatarUrl,
  figureVisible,
  compareDiff = null,
  disabled,
}: Props) {
  const spotlightOrdSet = useMemo(
    () => new Set(spotlightOrdinals ?? []),
    [spotlightOrdinals],
  );
  const spotlightLimbSet = useMemo(
    () => new Set(spotlightLimbs ?? []),
    [spotlightLimbs],
  );
  const boxRef = useRef<HTMLDivElement | null>(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [aspect, setAspect] = useState(DEFAULT_ASPECT);
  const [drag, setDrag] = useState<Drag | null>(null);

  const interactive = !disabled && (!!onPickHold || !!onPlaceContact);
  const upm = useMemo(() => unitsPerMeter(holds), [holds]);
  const map = useMemo(() => new Map(holds.map((h) => [h.ordinal, h])), [holds]);

  const compareHoldRole = useMemo(() => {
    if (!compareDiff) return null;
    const map = new Map<number, "shared" | "onlyA" | "onlyB">();
    for (const o of compareDiff.sharedHolds) map.set(o, "shared");
    for (const o of compareDiff.onlyAHolds) map.set(o, "onlyA");
    for (const o of compareDiff.onlyBHolds) map.set(o, "onlyB");
    return map;
  }, [compareDiff]);

  const heatByOrdinal = useMemo(() => {
    if (compareDiff || !heatmap?.length) return null;
    const max = Math.max(...heatmap.map((h) => h.use_count), 1);
    return new Map(heatmap.map((h) => [h.ordinal, { ...h, ratio: h.use_count / max }]));
  }, [compareDiff, heatmap]);

  const wallCells = useMemo(() => {
    if (compareDiff || !wallHeatmap?.length) return null;
    const max = Math.max(...wallHeatmap.map((c) => c.use_count), 1);
    return wallHeatmap.map((c) => ({ ...c, ratio: c.use_count / max }));
  }, [compareDiff, wallHeatmap]);

  /** 悬停到落点时整个身体就跟着动，松手前就能看出这一步够不够得着 */
  const previewBody = useMemo(
    () => (drag?.target ? applyMove(body, drag.limb, drag.target) : body),
    [body, drag],
  );
  // 身体状态一变就补一段过渡，否则回放解法时四肢是一帧一帧瞬移的。
  // 拖动过程中不补间——那时要实时跟手。
  const bodyKey = LIMBS.map((l) => contactKey(previewBody[l])).join(",");
  const shownBodyRef = useRef<BodyState>(previewBody);
  const tweenFromRef = useRef<BodyState>(previewBody);
  const [tween, setTween] = useState(1);
  const dragging = drag != null;

  useEffect(() => {
    const from = shownBodyRef.current;
    shownBodyRef.current = previewBody;
    if (dragging) {
      setTween(1);
      return;
    }
    tweenFromRef.current = from;
    setTween(0);
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / TWEEN_MS);
      setTween(p);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // previewBody 是每次渲染新建的对象，用它当依赖会每帧重启动画，只能盯 bodyKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bodyKey]);

  const figure = useMemo(() => {
    const target = buildFigure(previewBody, map, aspect, upm, facingAway);
    if (tween >= 1) return target;
    const from = buildFigure(tweenFromRef.current, map, aspect, upm, facingAway);
    return lerpFigure(from, target, easeInOutCubic(tween));
  }, [previewBody, map, aspect, upm, tween, facingAway]);

  // 揭晓模式只看热力图，不该有个假人杵在墙下；回放解法时例外，得有人在爬
  const showFigure = figureVisible ?? !disabled;
  const dragAnchor = drag ? anchorOf(figure, drag.limb) : null;
  const dragReach = drag ? reachRadius(drag.limb, upm) : 0;
  // 吸附到岩点时末端跳到岩点质心，其余情况实时跟手
  const dragTip: Pt | null = useMemo(() => {
    if (!drag) return null;
    if (drag.target?.kind === "hold") {
      const h = map.get(drag.target.hold);
      if (h) return toIso(h.cx, h.cy, aspect);
    }
    return drag.pointer;
  }, [aspect, drag, map]);
  const dragStretch =
    dragAnchor && dragTip && drag ? stretchRatio(dragAnchor, dragTip, drag.limb, upm) : 0;

  const normFromEvent = useCallback((clientX: number, clientY: number) => {
    const box = boxRef.current?.getBoundingClientRect();
    if (!box || box.width === 0 || box.height === 0) return null;
    return { x: (clientX - box.left) / box.width, y: (clientY - box.top) / box.height };
  }, []);

  /**
   * 指针位置 → 接触。拖出画面就是松开悬空：画面内不留放置区，
   * 否则顶部的结束点、底部的低脚点会跟「松手区」抢地方。
   */
  const resolveContact = useCallback(
    (n: { x: number; y: number }): Contact => {
      if (n.x < 0 || n.x > 1 || n.y < 0 || n.y > 1) return { kind: "free" };
      const hit = hitTest(holds, n.x, n.y, aspect);
      if (hit) return { kind: "hold", hold: hit.ordinal };
      return { kind: "wall", x: Math.round(n.x * 1e4) / 1e4, y: Math.round(n.y * 1e4) / 1e4 };
    },
    [aspect, holds],
  );

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (disabled || !onPickHold) return;
      const n = normFromEvent(e.clientX, e.clientY);
      if (!n) return;
      const hit = hitTest(holds, n.x, n.y, aspect);
      if (hit) onPickHold(hit);
    },
    [aspect, disabled, holds, normFromEvent, onPickHold],
  );

  const startDrag = useCallback(
    (limb: Limb) => (e: React.PointerEvent<HTMLDivElement>) => {
      if (disabled || !onPlaceContact) return;
      e.stopPropagation();
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const n = normFromEvent(e.clientX, e.clientY);
      setDrag({
        limb,
        pointer: n ? toIso(n.x, n.y, aspect) : { x: 0, y: 0 },
        target: null,
      });
    },
    [aspect, disabled, normFromEvent, onPlaceContact],
  );

  const moveDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!drag) return;
      e.stopPropagation();
      const n = normFromEvent(e.clientX, e.clientY);
      if (!n) return;
      setDrag({
        limb: drag.limb,
        pointer: toIso(n.x, n.y, aspect),
        target: resolveContact(n),
      });
    },
    [aspect, drag, normFromEvent, resolveContact],
  );

  const endDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!drag) return;
      e.stopPropagation();
      const n = normFromEvent(e.clientX, e.clientY);
      const target = n ? resolveContact(n) : drag.target;
      const { limb } = drag;
      setDrag(null);
      if (!target || !onPlaceContact) return;
      // 原地松手不该白记一步
      if (contactKey(body[limb]) === contactKey(target)) return;
      onPlaceContact(limb, target);
    },
    [body, drag, normFromEvent, onPlaceContact, resolveContact],
  );

  const cancelDrag = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    setDrag(null);
  }, []);

  return (
    <div
      ref={boxRef}
      onClick={handleClick}
      className={`relative w-full select-none overflow-hidden rounded-xl bg-slate-900 ${
        interactive && onPickHold ? "cursor-pointer" : ""
      }`}
    >
      <img
        src={imageUrl}
        alt={imageAlt}
        className="block w-full"
        draggable={false}
        onLoad={(e) => {
          const el = e.currentTarget;
          if (el.naturalWidth > 0 && el.naturalHeight > 0) {
            setAspect(el.naturalWidth / el.naturalHeight);
          }
        }}
      />

      <svg
        className="pointer-events-none absolute inset-0 h-full w-full"
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
      >
        {/* 墙面热力：大家在哪片光墙上蹭脚。画在岩点之下，不抢岩点的可读性 */}
        {wallCells?.map((c) => {
          const handRatio = c.hand_count / Math.max(1, c.hand_count + c.foot_count);
          const hue = handRatio > 0.5 ? 25 : 150;
          return (
            <rect
              key={`wc-${c.gx}-${c.gy}`}
              x={c.cx - 0.5 / WALL_GRID_COLS}
              y={c.cy - 0.5 / WALL_GRID_ROWS}
              width={1 / WALL_GRID_COLS}
              height={1 / WALL_GRID_ROWS}
              fill={`hsla(${hue}, 85%, 55%, ${0.1 + c.ratio * 0.4})`}
              stroke={`hsla(${hue}, 85%, 70%, 0.45)`}
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          );
        })}

        {compareDiff &&
          (
            [
              ["shared", compareDiff.sharedWalls, COMPARE_COLORS.shared],
              ["onlyA", compareDiff.onlyAWalls, COMPARE_COLORS.onlyA],
              ["onlyB", compareDiff.onlyBWalls, COMPARE_COLORS.onlyB],
            ] as const
          ).map(([role, cells, color]) =>
            cells.map((c) => (
              <rect
                key={`cdw-${role}-${c.gx}-${c.gy}`}
                x={c.cx - 0.5 / WALL_GRID_COLS}
                y={c.cy - 0.5 / WALL_GRID_ROWS}
                width={1 / WALL_GRID_COLS}
                height={1 / WALL_GRID_ROWS}
                fill={`${color}33`}
                stroke={color}
                strokeWidth={role === "shared" ? 1 : 2}
                vectorEffect="non-scaling-stroke"
              />
            )),
          )}

        {holds.map((hold) => {
          const occupants = limbsOn(previewBody, hold.ordinal);
          const heat = heatByOrdinal?.get(hold.ordinal);
          const isSpotlight = spotlightOrdSet.has(hold.ordinal);
          const compareRole = compareHoldRole?.get(hold.ordinal);

          let fill = "rgba(255,255,255,0.06)";
          let stroke = "rgba(255,255,255,0.55)";
          let strokeWidth = 1.5;

          if (compareRole) {
            const color = COMPARE_COLORS[compareRole];
            fill = `${color}${compareRole === "shared" ? "33" : "55"}`;
            stroke = color;
            strokeWidth = compareRole === "shared" ? 2 : 3;
          } else if (heat) {
            // 用手多的偏暖、用脚多的偏冷，浓度表示被使用的频次
            const handRatio = heat.hand_count / Math.max(1, heat.hand_count + heat.foot_count);
            const hue = handRatio > 0.5 ? 25 : 150;
            fill = `hsla(${hue}, 90%, 55%, ${0.15 + heat.ratio * 0.6})`;
            stroke = `hsla(${hue}, 90%, 65%, 0.9)`;
          } else if (occupants.length > 0) {
            fill = `${LIMB_COLORS[occupants[0]]}66`;
            stroke = LIMB_COLORS[occupants[0]];
            strokeWidth = 2.5;
          } else if (hold.role === "start") {
            stroke = "#22d3ee";
            strokeWidth = 2;
          } else if (hold.role === "finish") {
            stroke = "#e879f9";
            strokeWidth = 2;
          }

          // 拖动中：够得舒服的点亮起来，够不着的压暗——提示而不拦截
          if (drag && dragAnchor) {
            const p = toIso(hold.cx, hold.cy, aspect);
            const within = Math.hypot(p.x - dragAnchor.x, p.y - dragAnchor.y) <= dragReach;
            if (drag.target?.kind === "hold" && drag.target.hold === hold.ordinal) {
              stroke = "#fde047";
              strokeWidth = 3.5;
              fill = "rgba(253,224,71,0.28)";
            } else if (within) {
              stroke = "rgba(255,255,255,0.9)";
              strokeWidth = 2;
            } else {
              stroke = "rgba(255,255,255,0.25)";
              strokeWidth = 1;
            }
          }

          if (isSpotlight && !compareRole) {
            stroke = "#fde047";
            strokeWidth = 3.5;
          }

          return (
            <polygon
              key={hold.ordinal}
              points={polygonPoints(hold)}
              fill={fill}
              stroke={stroke}
              strokeWidth={strokeWidth}
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
              opacity={compareHoldRole && !compareRole ? 0.28 : 1}
            />
          );
        })}

      </svg>

      {/* 假人画在等比 viewBox 里：cx/cy 是各轴独立归一化的，直接用会把人拉扁 */}
      {showFigure && (
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full"
          viewBox={`0 0 ${aspect} 1`}
          preserveAspectRatio="none"
        >
          <defs>
            <clipPath id={`head-${uid}`}>
              <circle cx={figure.head.x} cy={figure.head.y} r={figure.headRadius * 0.94} />
            </clipPath>
          </defs>

          {drag && dragAnchor && (
            <circle
              cx={dragAnchor.x}
              cy={dragAnchor.y}
              r={dragReach}
              fill="rgba(255,255,255,0.05)"
              stroke="rgba(255,255,255,0.35)"
              strokeWidth={0.003}
              strokeDasharray="0.012 0.012"
            />
          )}

          {/* 回放走到墙面步时，光墙上没有岩点轮廓可高亮，只能自己画一圈 */}
          {(spotlightWalls ?? []).map((w, i) => (
            <circle
              key={`sw-${i}`}
              cx={w.x * aspect}
              cy={w.y}
              r={0.042}
              fill="none"
              stroke="#fde047"
              strokeWidth={0.006}
              strokeDasharray="0.016 0.012"
            />
          ))}

          {/* 墙面接触：没有岩点托着，用虚线圈表示是蹭在光墙上 */}
          {figure.limbs.map((fl) =>
            fl.contact?.kind === "wall" && drag?.limb !== fl.limb ? (
              <circle
                key={`wall-${fl.limb}`}
                cx={fl.to.x}
                cy={fl.to.y}
                r={0.032}
                fill="none"
                stroke={LIMB_COLORS[fl.limb]}
                strokeWidth={0.004}
                strokeDasharray="0.014 0.012"
                opacity={0.75}
              />
            ) : null,
          )}

          {figure.limbs.map((fl) => {
            const isDragging = drag?.limb === fl.limb;
            const tip = isDragging && dragTip ? dragTip : fl.to;
            // 拖动中末端实时跟手，关节也得跟着重解，否则小臂会脱节
            const joint = isDragging
              ? jointToward(fl, tip)
              : fl.joint;
            const overreach = isDragging && dragStretch > 1;
            return (
              <LimbBones
                key={fl.limb}
                fl={fl}
                color={LIMB_COLORS[fl.limb]}
                tip={tip}
                joint={joint}
                opacity={isDragging ? 0.95 : fl.placed ? 1 : 0.45}
                overreach={overreach}
                highlight={!isDragging && spotlightLimbSet.has(fl.limb)}
              />
            );
          })}

          <path
            d={torsoPath(figure)}
            fill={SKIN}
            stroke={OUTLINE}
            strokeWidth={0.005}
            strokeLinejoin="round"
          />
          {/* 脖子：躯干和头之间不留缝 */}
          <line
            x1={figure.neck.x}
            y1={figure.neck.y}
            x2={figure.head.x}
            y2={figure.head.y}
            stroke={SKIN}
            strokeWidth={figure.headRadius * 0.62}
            strokeLinecap="round"
          />

          <circle
            cx={figure.head.x}
            cy={figure.head.y}
            r={figure.headRadius}
            fill={SKIN}
            stroke={OUTLINE}
            strokeWidth={0.005}
          />
          {avatarUrl && (
            <image
              href={avatarUrl}
              x={figure.head.x - figure.headRadius * 0.94}
              y={figure.head.y - figure.headRadius * 0.94}
              width={figure.headRadius * 1.88}
              height={figure.headRadius * 1.88}
              preserveAspectRatio="xMidYMid slice"
              clipPath={`url(#head-${uid})`}
            />
          )}
        </svg>
      )}

      {/* 肢体把手与徽标用 HTML 叠加：viewBox 是非等比的，文字画进去会被拉伸 */}
      <div className="pointer-events-none absolute inset-0">
        {/* 岩点编号：解法是「左手→#5」这种写法，墙上不标号就完全读不懂。
            贴在外接框右上角而不是质心，免得被肢体把手压住 */}
        {holds.map((hold) => (
          <div
            key={`ord-${hold.ordinal}`}
            className={`absolute -translate-y-1/2 translate-x-0.5 rounded px-1 text-[9px] font-bold leading-tight ${
              spotlightOrdSet.has(hold.ordinal)
                ? "bg-amber-300 text-slate-900 ring-1 ring-amber-100"
                : "bg-slate-950/70 text-slate-200"
            }`}
            style={{
              left: `${(hold.bbox_x + hold.bbox_w) * 100}%`,
              top: `${hold.bbox_y * 100}%`,
            }}
          >
            {hold.ordinal}
          </div>
        ))}

        {/* 把手按肢体渲染而不是挂在岩点下：拖动中 previewBody 会把肢体挪到目标点，
            挂在岩点下的把手会被卸载，指针捕获随之断掉，拖到一半就松手了。
            没上墙的肢体也给把手，开局才有东西可拖。 */}
        {showFigure &&
          !!onPlaceContact &&
          !disabled &&
          figure.limbs.map(({ limb, to, placed }) => {
            const draggable = !!onPlaceContact && !disabled;
            const isDragging = drag?.limb === limb;
            const at = isDragging && drag ? drag.pointer : to;
            // 拖动时其余把手让开，免得指针滑过它们抢走事件
            const [ox, oy] = isDragging ? [0, 0] : HANDLE_OFFSET[limb];

            return (
              <div
                key={limb}
                role={draggable ? "button" : undefined}
                aria-label={draggable ? `拖动${LIMB_LABELS[limb]}` : undefined}
                onPointerDown={draggable ? startDrag(limb) : undefined}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={cancelDrag}
                onClick={(e) => e.stopPropagation()}
                className={`absolute flex h-11 w-11 items-center justify-center rounded-full ${
                  draggable && (!drag || isDragging)
                    ? "pointer-events-auto cursor-grab touch-none active:cursor-grabbing"
                    : ""
                }`}
                style={{
                  left: `${(at.x / aspect) * 100}%`,
                  top: `${at.y * 100}%`,
                  transform: `translate(calc(-50% + ${ox}px), calc(-50% + ${oy}px))`,
                }}
              >
                <span
                  aria-hidden="true"
                  className={`block h-7 w-7 rounded-full shadow-lg ${
                    isDragging
                      ? "scale-125 ring-4 ring-amber-300"
                      : placed
                        ? "ring-2 ring-white/80"
                        : "ring-2 ring-dashed ring-white/50"
                  }`}
                  style={{
                    background: `${LIMB_COLORS[limb]}${isDragging ? "d9" : "80"}`,
                  }}
                />
              </div>
            );
          })}

        {holds.map((hold) => {
          const heat = heatByOrdinal?.get(hold.ordinal);
          if (limbsOn(body, hold.ordinal).length > 0) return null;

          if (heat?.first_move_count) {
            return (
              <div
                key={hold.ordinal}
                className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-300 px-1.5 py-0.5 text-[10px] font-bold text-slate-900 shadow"
                style={{ left: `${hold.cx * 100}%`, top: `${hold.cy * 100}%` }}
              >
                起手 {heat.first_move_count}
              </div>
            );
          }

          return null;
        })}
      </div>

      {/* 拖出画面边界即松开，所以拖动时给画面描个虚边当提示 */}
      {drag && (
        <div
          className={`pointer-events-none absolute inset-0 rounded-xl border-2 border-dashed transition-colors ${
            drag.target?.kind === "free" ? "border-rose-400/90" : "border-white/20"
          }`}
        />
      )}

      {drag && (
        <div className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 rounded-full bg-slate-950/85 px-3 py-1 text-xs text-slate-200 shadow">
          {/* 手指会整个盖住小岩点，所以把目标也报出来 */}
          {drag.target
            ? drag.target.kind === "free"
              ? `松开${LIMB_LABELS[drag.limb]}，让它悬空`
              : dragStretch > 1
                ? `${LIMB_LABELS[drag.limb]} → ${contactLabel(drag.target)}，这一步够得很勉强`
                : `${LIMB_LABELS[drag.limb]} → ${contactLabel(drag.target)}`
            : `拖到岩点或墙面上；拖出画面 = 松开悬空`}
        </div>
      )}
    </div>
  );
}

/**
 * 拖动中末端实时跟手，关节要跟着重解。这里只按当前末端方向近似：
 * 沿 from→tip 走 upper，再朝原关节那侧偏出，够用且比重跑一遍 IK 便宜。
 */
function jointToward(fl: FigureLimb, tip: Pt): Pt {
  const dx = tip.x - fl.from.x;
  const dy = tip.y - fl.from.y;
  const d = Math.max(1e-5, Math.hypot(dx, dy));
  const ux = dx / d;
  const uy = dy / d;
  const total = fl.upper + fl.lower;
  const reach = Math.min(Math.max(d, Math.abs(fl.upper - fl.lower) + 1e-5), total);
  const a = (fl.upper * fl.upper - fl.lower * fl.lower + reach * reach) / (2 * reach);
  const h = Math.sqrt(Math.max(0, fl.upper * fl.upper - a * a));
  // 保持原来的弯曲侧，拖动时肘不会突然翻面
  const prevSide =
    (fl.joint.x - fl.from.x) * -uy + (fl.joint.y - fl.from.y) * ux >= 0 ? 1 : -1;
  return {
    x: fl.from.x + ux * a - uy * h * prevSide,
    y: fl.from.y + uy * a + ux * h * prevSide,
  };
}
