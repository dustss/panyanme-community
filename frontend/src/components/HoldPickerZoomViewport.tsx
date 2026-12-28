import { useCallback, useRef, useState } from "react";
import clsx from "clsx";
import {
  TransformComponent,
  TransformWrapper,
  type ReactZoomPanPinchRef,
} from "react-zoom-pan-pinch";

const MIN_SCALE = 1;
const MAX_SCALE = 8;
const ZOOM_STEP = 0.35;
const TAP_MOVE_THRESHOLD_PX = 10;

const HOLD_PICKER_ZOOM_HINT_KEY = "indoorclimbing.hold-picker-zoom-hint-seen";

type GestureState = {
  startX: number;
  startY: number;
  moved: boolean;
  pinching: boolean;
};

function readClientPoint(event: TouchEvent | MouseEvent): { x: number; y: number } | null {
  if (event instanceof MouseEvent) {
    return { x: event.clientX, y: event.clientY };
  }
  const touch = event.changedTouches[0] ?? event.touches[0];
  if (!touch) return null;
  return { x: touch.clientX, y: touch.clientY };
}

function resolveImgEl(ref: React.Ref<HTMLImageElement>): HTMLImageElement | null {
  if (!ref || typeof ref === "function") return null;
  return ref.current;
}

interface Props {
  src: string;
  alt: string;
  disabled?: boolean;
  busy?: boolean;
  imgRef: React.Ref<HTMLImageElement>;
  onImageLoad: () => void;
  onImageClick: (e: Pick<React.MouseEvent<HTMLImageElement>, "clientX" | "clientY">) => void;
  showMobileHint?: boolean;
  children?: React.ReactNode;
}

export function hasSeenHoldPickerZoomHint(): boolean {
  try {
    return localStorage.getItem(HOLD_PICKER_ZOOM_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

export function markHoldPickerZoomHintSeen(): void {
  try {
    localStorage.setItem(HOLD_PICKER_ZOOM_HINT_KEY, "1");
  } catch {
    /* ignore */
  }
}

export function HoldPickerZoomViewport({
  src,
  alt,
  disabled,
  busy,
  imgRef,
  onImageLoad,
  onImageClick,
  showMobileHint,
  children,
}: Props) {
  const transformRef = useRef<ReactZoomPanPinchRef | null>(null);
  const [scale, setScale] = useState(1);
  const [showHint, setShowHint] = useState(
    () => showMobileHint === true && !hasSeenHoldPickerZoomHint()
  );

  const gestureRef = useRef<GestureState>({
    startX: 0,
    startY: 0,
    moved: false,
    pinching: false,
  });
  /** 避免 touchend 已选点后，延迟合成的 click 再触发一次 */
  const lastTapEmittedAtRef = useRef(0);

  const dismissHint = useCallback(() => {
    setShowHint(false);
    markHoldPickerZoomHintSeen();
  }, []);

  const emitImageTap = useCallback(
    (clientX: number, clientY: number) => {
      if (disabled) return;
      const img = resolveImgEl(imgRef);
      if (!img) return;
      lastTapEmittedAtRef.current = Date.now();
      if (showHint) dismissHint();
      onImageClick({ clientX, clientY });
    },
    [disabled, dismissHint, imgRef, onImageClick, showHint]
  );

  const handlePanningStart = useCallback(
    (_ref: ReactZoomPanPinchRef, event: TouchEvent | MouseEvent) => {
      const pt = readClientPoint(event);
      if (!pt) return;
      gestureRef.current = {
        startX: pt.x,
        startY: pt.y,
        moved: false,
        pinching: gestureRef.current.pinching,
      };
    },
    []
  );

  const handlePanning = useCallback(() => {
    gestureRef.current.moved = true;
  }, []);

  const handlePanningStop = useCallback(
    (_ref: ReactZoomPanPinchRef, event: TouchEvent | MouseEvent) => {
      const g = gestureRef.current;
      if (g.pinching) {
        g.pinching = false;
        return;
      }
      const end = readClientPoint(event);
      if (!end) return;
      const dx = end.x - g.startX;
      const dy = end.y - g.startY;
      const isTap = Math.hypot(dx, dy) <= TAP_MOVE_THRESHOLD_PX;
      g.moved = false;
      if (isTap) {
        emitImageTap(end.x, end.y);
      }
    },
    [emitImageTap]
  );

  const handlePinchStart = useCallback(() => {
    gestureRef.current.pinching = true;
    gestureRef.current.moved = true;
  }, []);

  const handlePinchStop = useCallback(() => {
    gestureRef.current.pinching = false;
  }, []);

  /** 桌面端 scale=1 时库不会拦截 click，保留作兜底（与 panningStop 去重） */
  const handleImageClick = useCallback(
    (e: React.MouseEvent<HTMLImageElement>) => {
      if (disabled) return;
      // scale>1 时由 onPanningStop 的 emitImageTap 处理，避免双触发
      if (scale > 1.01) return;
      if (Date.now() - lastTapEmittedAtRef.current < 500) return;
      if (showHint) dismissHint();
      onImageClick(e);
    },
    [disabled, dismissHint, onImageClick, scale, showHint]
  );

  const zoomIn = useCallback(() => {
    transformRef.current?.zoomIn(ZOOM_STEP, 180);
  }, []);

  const zoomOut = useCallback(() => {
    transformRef.current?.zoomOut(ZOOM_STEP, 180);
  }, []);

  const resetView = useCallback(() => {
    transformRef.current?.resetTransform(180);
    setScale(1);
  }, []);

  return (
    <div className="relative bg-white">
      {(showHint || scale > 1.05) && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex justify-center px-2 pt-2">
          <p className="rounded-full bg-ink-900/75 px-3 py-1 text-[10px] text-white shadow-sm">
            双指缩放 · 单指拖动 · 单击选点
          </p>
        </div>
      )}

      <div className="absolute right-2 top-2 z-20 flex flex-col gap-1">
        <button
          type="button"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-ink-200 bg-white/95 text-sm font-semibold text-ink-800 shadow-sm backdrop-blur-sm disabled:opacity-50"
          aria-label="放大"
          disabled={disabled || scale >= MAX_SCALE - 0.01}
          onClick={zoomIn}
        >
          +
        </button>
        <button
          type="button"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-ink-200 bg-white/95 text-sm font-semibold text-ink-800 shadow-sm backdrop-blur-sm disabled:opacity-50"
          aria-label="缩小"
          disabled={disabled || scale <= MIN_SCALE + 0.01}
          onClick={zoomOut}
        >
          −
        </button>
        <button
          type="button"
          className="rounded-lg border border-ink-200 bg-white/95 px-2 py-1 text-[10px] font-medium text-ink-700 shadow-sm backdrop-blur-sm disabled:opacity-50"
          disabled={disabled || scale <= MIN_SCALE + 0.01}
          onClick={resetView}
        >
          重置
        </button>
      </div>

      <TransformWrapper
        ref={transformRef}
        initialScale={1}
        minScale={MIN_SCALE}
        maxScale={MAX_SCALE}
        centerOnInit
        limitToBounds
        doubleClick={{ disabled: true }}
        wheel={{ step: 0.12 }}
        panning={{
          velocityDisabled: true,
          // 始终允许左键走 panning 手势管线，在 onPanningStop 里区分「点击选点」与「拖动」。
          // 若 scale=1 时关掉 allowLeftClickPan，桌面浏览器只会走 img.onClick，
          // 在 TransformWrapper 内该路径不可靠（默认尺寸点不中；放大后走 panningStop 才正常）。
          allowLeftClickPan: true,
        }}
        pinch={{ step: 5 }}
        disabled={disabled}
        onPanningStart={handlePanningStart}
        onPanning={handlePanning}
        onPanningStop={handlePanningStop}
        onPinchStart={handlePinchStart}
        onPinchStop={handlePinchStop}
        onTransform={(_ref, state) => setScale(state.scale)}
      >
        <TransformComponent
          wrapperClass="!w-full touch-none"
          contentClass="!w-full"
          wrapperStyle={{ touchAction: "none", width: "100%", maxHeight: "min(55vh, 480px)" }}
          contentStyle={{ touchAction: "none", width: "100%" }}
        >
          <div className="relative w-full" data-ref-layout-root>
            {children}
            <img
              ref={imgRef}
              src={src}
              alt={alt}
              draggable={false}
              className={clsx(
                "relative z-0 mx-auto block max-h-[min(55vh,480px)] w-full cursor-crosshair object-contain select-none",
                busy && "opacity-90"
              )}
              onLoad={onImageLoad}
              onClick={handleImageClick}
            />
          </div>
        </TransformComponent>
      </TransformWrapper>

      {showHint && (
        <button
          type="button"
          className="absolute inset-x-3 bottom-3 z-20 rounded-lg border border-amber-300 bg-amber-50/95 px-3 py-2 text-left text-[11px] leading-relaxed text-amber-950 shadow-sm backdrop-blur-sm"
          onClick={dismissHint}
        >
          <span className="font-medium">小技巧：</span>
          双指捏合可放大岩点，放大后单指拖动画面，再单击目标岩点。点此处关闭提示。
        </button>
      )}
    </div>
  );
}
