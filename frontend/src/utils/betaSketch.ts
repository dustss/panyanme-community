export const BETA_SKETCH_COLORS = [
  { id: "red", value: "#ef4444", label: "红" },
  { id: "yellow", value: "#facc15", label: "黄" },
  { id: "green", value: "#22c55e", label: "绿" },
  { id: "blue", value: "#3b82f6", label: "蓝" },
  { id: "white", value: "#ffffff", label: "白" },
  { id: "black", value: "#171717", label: "黑" },
] as const;

export const BETA_SKETCH_BRUSH_SIZES = [4, 8, 14] as const;

export type BetaSketchColorId = (typeof BETA_SKETCH_COLORS)[number]["id"];
export type BetaSketchTool = "pen" | "eraser";

export interface BetaSketchPoint {
  x: number;
  y: number;
}

export interface BetaSketchStroke {
  tool: BetaSketchTool;
  color: string;
  width: number;
  points: BetaSketchPoint[];
}

const EXPORT_MAX_LONG_EDGE = 2400;

export function pointerToCanvasPoint(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number
): BetaSketchPoint | null {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height || !canvas.width || !canvas.height) return null;
  const x = ((clientX - rect.left) / rect.width) * canvas.width;
  const y = ((clientY - rect.top) / rect.height) * canvas.height;
  if (x < 0 || y < 0 || x > canvas.width || y > canvas.height) return null;
  return { x, y };
}

export function drawBetaSketchStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: BetaSketchStroke[]
): void {
  for (const stroke of strokes) {
    if (stroke.points.length < 2) continue;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = stroke.width;
    if (stroke.tool === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.strokeStyle = "rgba(0,0,0,1)";
    } else {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = stroke.color;
    }
    ctx.beginPath();
    ctx.moveTo(stroke.points[0]!.x, stroke.points[0]!.y);
    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i]!.x, stroke.points[i]!.y);
    }
    ctx.stroke();
    ctx.restore();
  }
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.addEventListener("load", () => resolve(image));
    image.addEventListener("error", () => reject(new Error("线路图加载失败")));
    image.decoding = "async";
    image.src = src;
  });
}

function exportDimensions(nw: number, nh: number): { w: number; h: number } {
  const long = Math.max(nw, nh);
  if (long <= EXPORT_MAX_LONG_EDGE) return { w: nw, h: nh };
  const scale = EXPORT_MAX_LONG_EDGE / long;
  return {
    w: Math.max(1, Math.round(nw * scale)),
    h: Math.max(1, Math.round(nh * scale)),
  };
}

/** 将线路底图与笔画合成并导出为 WebP Blob */
export async function exportBetaSketchImage(
  routeImageUrl: string,
  strokes: BetaSketchStroke[],
  naturalWidth: number,
  naturalHeight: number
): Promise<Blob> {
  const image = await loadHtmlImage(routeImageUrl);
  const { w, h } = exportDimensions(naturalWidth, naturalHeight);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建画布");

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, w, h);

  const scaleX = w / naturalWidth;
  const scaleY = h / naturalHeight;
  const scaledStrokes: BetaSketchStroke[] = strokes.map((stroke) => ({
    ...stroke,
    width: stroke.width * Math.max(scaleX, scaleY),
    points: stroke.points.map((p) => ({ x: p.x * scaleX, y: p.y * scaleY })),
  }));
  drawBetaSketchStrokes(ctx, scaledStrokes);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("导出图片失败"))),
      "image/webp",
      0.92
    );
  });
}
