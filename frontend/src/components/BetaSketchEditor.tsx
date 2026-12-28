import { useCallback, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import {
  BETA_SKETCH_BRUSH_SIZES,
  BETA_SKETCH_COLORS,
  type BetaSketchStroke,
  type BetaSketchTool,
  drawBetaSketchStrokes,
  exportBetaSketchImage,
  pointerToCanvasPoint,
} from "../utils/betaSketch";

interface Props {
  open: boolean;
  onClose: () => void;
  routeImageUrl: string;
  onExport: (file: File) => Promise<void>;
  disabled?: boolean;
}

export function BetaSketchEditor({
  open,
  onClose,
  routeImageUrl,
  onExport,
  disabled,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const strokesRef = useRef<BetaSketchStroke[]>([]);
  const activeStrokeRef = useRef<BetaSketchStroke | null>(null);
  const drawingRef = useRef(false);

  const [strokes, setStrokes] = useState<BetaSketchStroke[]>([]);
  const [color, setColor] = useState<string>(BETA_SKETCH_COLORS[0]!.value);
  const [brushSize, setBrushSize] = useState<number>(BETA_SKETCH_BRUSH_SIZES[1]!);
  const [tool, setTool] = useState<BetaSketchTool>("pen");
  const [imageSize, setImageSize] = useState<{ w: number; h: number } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imageSize) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawBetaSketchStrokes(ctx, strokesRef.current);
    const active = activeStrokeRef.current;
    if (active) {
      drawBetaSketchStrokes(ctx, [active]);
    }
  }, [imageSize]);

  const resetEditor = useCallback(() => {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    drawingRef.current = false;
    setStrokes([]);
    setExportError(null);
    redraw();
  }, [redraw]);

  useEffect(() => {
    strokesRef.current = strokes;
    redraw();
  }, [strokes, redraw]);

  useEffect(() => {
    if (!open) return;
    setLoadError(null);
    setExportError(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        setLoadError("线路图尺寸无效");
        return;
      }
      setImageSize({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.onerror = () => setLoadError("线路图加载失败，请稍后重试");
    img.src = routeImageUrl;
    return () => {
      img.onload = null;
      img.onerror = null;
    };
  }, [open, routeImageUrl]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !exporting) onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, exporting, onClose]);

  useEffect(() => {
    if (!open) {
      resetEditor();
      setImageSize(null);
    }
  }, [open, resetEditor]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imageSize) return;
    canvas.width = imageSize.w;
    canvas.height = imageSize.h;
    redraw();
  }, [imageSize, redraw]);

  const startStroke = (clientX: number, clientY: number) => {
    if (disabled || exporting || !imageSize) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const point = pointerToCanvasPoint(canvas, clientX, clientY);
    if (!point) return;
    drawingRef.current = true;
    activeStrokeRef.current = {
      tool,
      color,
      width: brushSize,
      points: [point],
    };
    redraw();
  };

  const extendStroke = (clientX: number, clientY: number) => {
    if (!drawingRef.current || !activeStrokeRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const point = pointerToCanvasPoint(canvas, clientX, clientY);
    if (!point) return;
    const pts = activeStrokeRef.current.points;
    const last = pts[pts.length - 1];
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < 1.5) return;
    pts.push(point);
    redraw();
  };

  const endStroke = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const stroke = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (stroke && stroke.points.length >= 2) {
      setStrokes((prev) => [...prev, stroke]);
    } else {
      redraw();
    }
  };

  const handleUndo = () => {
    if (disabled || exporting) return;
    setStrokes((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    if (disabled || exporting) return;
    resetEditor();
  };

  const handleExport = async () => {
    if (disabled || exporting || !imageSize || strokes.length === 0) return;
    setExportError(null);
    setExporting(true);
    try {
      const blob = await exportBetaSketchImage(
        routeImageUrl,
        strokes,
        imageSize.w,
        imageSize.h
      );
      const file = new File([blob], `beta-sketch-${Date.now()}.webp`, {
        type: "image/webp",
      });
      await onExport(file);
      onClose();
    } catch (e) {
      setExportError(e instanceof Error ? e.message : "导出失败");
    } finally {
      setExporting(false);
    }
  };

  if (!open) return null;

  const aspectRatio = imageSize ? `${imageSize.w} / ${imageSize.h}` : "4 / 3";

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-ink-900">
      <header className="relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-ink-200 bg-white px-3 py-2.5 shadow-sm safe-top">
        <button
          type="button"
          disabled={exporting}
          onClick={onClose}
          className="rounded-lg px-2 py-1 text-xs font-medium text-ink-600 hover:bg-ink-100 hover:text-ink-900"
        >
          取消
        </button>
        <span className="text-sm font-semibold text-ink-900">在线路图上画 Beta</span>
        <button
          type="button"
          disabled={disabled || exporting || strokes.length === 0}
          onClick={() => void handleExport()}
          className="btn btn-primary text-xs"
        >
          {exporting ? "生成中…" : "添加为 Beta 图"}
        </button>
      </header>

      <div className="relative z-0 flex min-h-0 flex-1 flex-col overflow-hidden bg-ink-800">
        {loadError ? (
          <p className="m-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {loadError}
          </p>
        ) : (
          <div className="flex min-h-0 flex-1 items-center justify-center p-3">
            <div
              className="relative max-h-full max-w-full overflow-hidden rounded-lg bg-ink-950 shadow-lg ring-1 ring-white/10"
              style={{
                aspectRatio,
                width: imageSize && imageSize.w >= imageSize.h ? "100%" : undefined,
                height: imageSize && imageSize.h > imageSize.w ? "100%" : undefined,
              }}
            >
              <img
                ref={imgRef}
                src={routeImageUrl}
                alt="线路图"
                crossOrigin="anonymous"
                className="absolute inset-0 h-full w-full object-contain"
                draggable={false}
              />
              <canvas
                ref={canvasRef}
                className="absolute inset-0 h-full w-full touch-none cursor-crosshair"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  startStroke(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => extendStroke(e.clientX, e.clientY)}
                onPointerUp={() => endStroke()}
                onPointerCancel={() => endStroke()}
                onPointerLeave={() => {
                  if (drawingRef.current) endStroke();
                }}
              />
            </div>
          </div>
        )}

        {exportError && (
          <p className="mx-3 mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            {exportError}
          </p>
        )}
      </div>

      <footer className="relative z-20 shrink-0 border-t border-ink-200 bg-white px-3 py-3 shadow-[0_-4px_24px_rgba(0,0,0,0.12)] safe-bottom">
        <div className="space-y-2.5">
          <div>
            <p className="mb-1.5 text-xs font-medium text-ink-700">画笔颜色</p>
            <div className="flex flex-wrap items-center gap-2">
              {BETA_SKETCH_COLORS.map((c) => {
                const selected = tool === "pen" && color === c.value;
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={disabled || exporting}
                    title={c.label}
                    aria-label={c.label}
                    onClick={() => {
                      setTool("pen");
                      setColor(c.value);
                    }}
                    className={clsx(
                      "h-9 w-9 rounded-full border-2 shadow-sm transition",
                      selected
                        ? "border-ink-900 ring-2 ring-ink-900/25 scale-105"
                        : "border-ink-300 hover:border-ink-500"
                    )}
                    style={{ backgroundColor: c.value }}
                  />
                );
              })}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium text-ink-700">粗细与工具</p>
            <div className="flex flex-wrap items-center gap-2">
              {BETA_SKETCH_BRUSH_SIZES.map((size) => (
                <button
                  key={size}
                  type="button"
                  disabled={disabled || exporting}
                  aria-label={`笔刷粗细 ${size}`}
                  onClick={() => setBrushSize(size)}
                  className={clsx(
                    "flex h-9 w-9 items-center justify-center rounded-lg border bg-ink-50",
                    brushSize === size
                      ? "border-ink-900 bg-ink-100"
                      : "border-ink-200 hover:border-ink-400"
                  )}
                >
                  <span
                    className="rounded-full bg-ink-900"
                    style={{ width: Math.min(size + 2, 14), height: Math.min(size + 2, 14) }}
                  />
                </button>
              ))}
              <button
                type="button"
                disabled={disabled || exporting}
                onClick={() => setTool("eraser")}
                className={clsx(
                  "rounded-lg border px-3 py-2 text-xs font-medium",
                  tool === "eraser"
                    ? "border-ink-900 bg-ink-900 text-white"
                    : "border-ink-200 bg-ink-50 text-ink-800 hover:border-ink-400"
                )}
              >
                橡皮
              </button>
              <button
                type="button"
                disabled={disabled || exporting || strokes.length === 0}
                onClick={handleUndo}
                className="rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-xs font-medium text-ink-800 hover:border-ink-400 disabled:opacity-40"
              >
                撤销
              </button>
              <button
                type="button"
                disabled={disabled || exporting || strokes.length === 0}
                onClick={handleClear}
                className="rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-xs font-medium text-ink-800 hover:border-ink-400 disabled:opacity-40"
              >
                清空
              </button>
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-ink-500">
            在上方线路图上标注起步、手点、脚点或攀爬路线；完成后点右上角「添加为 Beta 图」。
          </p>
        </div>
      </footer>
    </div>
  );
}
