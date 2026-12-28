import { useCallback, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import {
  rocksamClick,
  rocksamFetchImageObjectUrl,
  rocksamFetchSelectionHolds,
  rocksamConfigured,
  rocksamImageUrl,
  rocksamResetSelection,
  rocksamWaitPrepared,
  rocksamWallSessionApplyCrop,
  rocksamWallSessionStart,
  type RocksamHoldGeometry,
  type RocksamUploadResponse,
  type RocksamWallSessionCropResponse,
  type WallSessionCropPayload,
} from "../api/rocksam";
import { uploadImage } from "../api/uploads";
import { ensureWallImageDisplayable, isLikelyHeic } from "../utils/heicCompat";
import { compressForVisionUpload } from "../utils/wallImageCompress";
import {
  type DecodedMask,
  type PixelCropRect,
  compositeDecodedMaskToBlob,
  compositeDecodedMaskToObjectUrl,
  computeSelectionCropRect,
  cropImageByMaskRectToBlob,
  decodeRocksamRle,
  loadAnonymousImageCached,
  maskArea,
  maskContainsPoint,
  wallImageToGrayPreviewObjectUrl,
} from "../utils/rocksamHighlightComposite";
import type { HoldsColor } from "../types";
import {
  sampleHoldRgbFromRefImage,
  type HoldColorSampleOp,
} from "../utils/holdsColorFromImage";
import { HoldPickerZoomViewport } from "./HoldPickerZoomViewport";
import { useViewportLayout } from "../hooks/useViewportLayout";
import {
  MIN_ROUTE_HOLDS_FOR_MAIN_IMAGE,
  WALL_IMAGE_ACCEPT,
} from "../constants/wallImage";

type ClickMode = "positive" | "negative";

type WallCheck =
  | { phase: "idle" }
  | { phase: "checking" }
  | {
      phase: "passed";
      score: number | null;
      elapsedMs: number;
      guardEnabled: boolean;
    }
  | { phase: "rejected"; message: string }
  | { phase: "error"; message: string };

type TapMark = { id: number; leftPct: number; topPct: number };

/** 正样本点击落点（前端暂存），与累计 mask 同步后用于在左侧原图上标号提示 */
type PositivePin = { x: number; y: number };

function isWallImageFile(file: File): boolean {
  const t = (file.type || "").toLowerCase();
  const name = file.name || "";
  if (
    t === "image/png" ||
    t === "image/jpeg" ||
    t === "image/webp" ||
    t === "image/bmp" ||
    t === "image/heic" ||
    t === "image/heif"
  ) {
    return true;
  }
  if (
    t === "application/octet-stream" &&
    /\.(jpe?g|png|webp|bmp|heic|heif)$/i.test(name)
  ) {
    return true;
  }
  if (t) return false;
  return /\.(jpe?g|png|webp|bmp|heic|heif)$/i.test(name);
}

function explainVisionBusy(raw: string): string {
  const msg = raw.trim();
  if (
    msg.includes("视觉识别服务繁忙") ||
    msg.includes("正在排队") ||
    msg.includes("too frequent") ||
    msg.includes("503") ||
    msg.includes("429") ||
    msg.includes("Failed to fetch")
  ) {
    return "视觉识别服务正在处理其他图片，请停留在当前页面，等待 5-10 秒后再重试。";
  }
  return msg;
}

/** 与本地高亮合成 effect 一致：仅 mask 几何变化才视为「选区变了」 */
function buildMaskGeomKey(
  sessionName: string,
  wallCropPreviewUrl: string | null,
  mask: DecodedMask
): string {
  return `${sessionName}|${wallCropPreviewUrl ?? ""}|${mask.width}x${mask.height}|${mask.bbox.join(",")}|${maskArea(mask)}`;
}

type ImageClientPoint = Pick<React.MouseEvent<HTMLImageElement>, "clientX" | "clientY">;

function imageClickToPixel(
  point: ImageClientPoint,
  img: HTMLImageElement,
  targetW: number,
  targetH: number
): { x: number; y: number } | null {
  const rect = img.getBoundingClientRect();
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  if (!nw || !nh) return null;
  const scale = Math.min(rect.width / nw, rect.height / nh);
  const dispW = nw * scale;
  const dispH = nh * scale;
  const ox = rect.left + (rect.width - dispW) / 2;
  const oy = rect.top + (rect.height - dispH) / 2;
  const lx = point.clientX - ox;
  const ly = point.clientY - oy;
  if (lx < 0 || ly < 0 || lx > dispW || ly > dispH) return null;
  const x = Math.floor((lx / dispW) * targetW);
  const y = Math.floor((ly / dispH) * targetH);
  return {
    x: Math.max(0, Math.min(targetW - 1, x)),
    y: Math.max(0, Math.min(targetH - 1, y)),
  };
}

/** 将墙图像素坐标（与分割服务一致）映射到当前 img 元素上的百分比定位（与 object-contain 一致） */
/** 缩放视口内 overlay 定位：用 layout 尺寸，避免 transform 后 getBoundingClientRect 漂移 */
function pixelToMarkPercentLayout(
  img: HTMLImageElement,
  x: number,
  y: number,
  targetW: number,
  targetH: number
): { leftPct: number; topPct: number } | null {
  const layoutW = img.offsetWidth;
  const layoutH = img.offsetHeight;
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  if (!layoutW || !layoutH || !nw || !nh || targetW <= 0 || targetH <= 0) return null;
  const scale = Math.min(layoutW / nw, layoutH / nh);
  const dispW = nw * scale;
  const dispH = nh * scale;
  const ox = (layoutW - dispW) / 2;
  const oy = (layoutH - dispH) / 2;
  const lx = (x / targetW) * dispW;
  const ly = (y / targetH) * dispH;
  if (lx < 0 || ly < 0 || lx > dispW || ly > dispH) return null;
  const leftPct = ((ox + lx) / layoutW) * 100;
  const topPct = ((oy + ly) / layoutH) * 100;
  return { leftPct, topPct };
}

export interface RockSamRouteImageUrls {
  imageUrl: string;
  imageThumbUrl: string;
  sourceImageUrl: string;
  sourceImageThumbUrl: string;
  /** SAM 逐岩点几何，随线路创建写入 route_holds */
  holds?: RocksamHoldGeometry[];
}

function pickHighestHold(holds: RocksamHoldGeometry[]): RocksamHoldGeometry | null {
  if (!holds.length) return null;
  return [...holds].sort((a, b) => {
    if (a.cy !== b.cy) return a.cy - b.cy;
    return b.ordinal - a.ordinal;
  })[0] ?? null;
}

function pickLowestHold(holds: RocksamHoldGeometry[]): RocksamHoldGeometry | null {
  if (!holds.length) return null;
  return [...holds].sort((a, b) => {
    if (a.cy !== b.cy) return b.cy - a.cy;
    return a.ordinal - b.ordinal;
  })[0] ?? null;
}

/** 脑攀所需角色在后台自动生成，不让上传用户额外选择。 */
function applyAutomaticHoldRoles(holds: RocksamHoldGeometry[]): RocksamHoldGeometry[] {
  const start = pickLowestHold(holds);
  const finish =
    pickHighestHold(holds.filter((hold) => hold.ordinal !== start?.ordinal)) ??
    pickHighestHold(holds);
  return holds.map((hold) => ({
    ...hold,
    role:
      hold.ordinal === start?.ordinal
        ? "start"
        : hold.ordinal === finish?.ordinal
        ? "finish"
        : "normal",
  }));
}

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function roundGeometry(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/** 把整图归一化岩点几何同步映射到自动裁切后的图片坐标。 */
function transformHoldsForCrop(
  holds: RocksamHoldGeometry[],
  cropRect: PixelCropRect,
  sourceW: number,
  sourceH: number
): RocksamHoldGeometry[] {
  const cropX = cropRect.x / sourceW;
  const cropY = cropRect.y / sourceH;
  const cropW = cropRect.width / sourceW;
  const cropH = cropRect.height / sourceH;
  const mapX = (x: number) => roundGeometry(clampUnit((x - cropX) / cropW));
  const mapY = (y: number) => roundGeometry(clampUnit((y - cropY) / cropH));

  return holds.map((hold) => {
    const bboxX1 = mapX(hold.bbox_x);
    const bboxY1 = mapY(hold.bbox_y);
    const bboxX2 = mapX(hold.bbox_x + hold.bbox_w);
    const bboxY2 = mapY(hold.bbox_y + hold.bbox_h);
    return {
      ...hold,
      polygon: hold.polygon.map(([x, y]) => [mapX(x), mapY(y)]),
      cx: mapX(hold.cx),
      cy: mapY(hold.cy),
      bbox_x: bboxX1,
      bbox_y: bboxY1,
      bbox_w: roundGeometry(Math.max(0, bboxX2 - bboxX1)),
      bbox_h: roundGeometry(Math.max(0, bboxY2 - bboxY1)),
      area_frac: roundGeometry(
        clampUnit(hold.area_frac / Math.max(Number.EPSILON, cropW * cropH))
      ),
      // 脑攀运行时不读取 RLE；旧 RLE 仍绑定整图像素坐标，裁切后必须丢弃。
      rle: null,
    };
  });
}

interface Props {
  /** 用户确认岩点后：上传自动裁切的岩壁参考图 + 高亮主图 */
  onRockSamMainImageUploaded?: (urls: RockSamRouteImageUrls) => void;
  /** 颜色样本与当前已选岩点列表对齐：`append` 仅在 SAM 采纳新增岩点时；`removeAt` 与后端弹出的下标一致；`reset` 清空。 */
  onHoldColorSample?: (op: HoldColorSampleOp) => void;
  /** 与下方线路表单「岩点颜色」同步；选黑色时主图选区外缘加白色描边 */
  holdsColor?: HoldsColor | null;
  /** 今日无法再新建线路：禁止选择新的岩壁图（避免做完标注却无法提交） */
  wallImagePickerBlocked?: boolean;
  wallImagePickerBlockedReason?: string | null;
  /** 保存当前线路后，清空本次高亮选择但保留同一张墙图，便于继续创建下一条线路 */
  resetSelectionSignal?: number;
  /** 从「新建线路」入口已选中的墙图，进入页面后直接开始上传与识别 */
  initialWallFile?: File | null;
}

export function RockSamImageEditor({
  onRockSamMainImageUploaded,
  onHoldColorSample,
  holdsColor,
  wallImagePickerBlocked,
  wallImagePickerBlockedReason,
  resetSelectionSignal,
  initialWallFile,
}: Props) {
  const layout = useViewportLayout();
  const refImgRef = useRef<HTMLImageElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const mutexRef = useRef(Promise.resolve());
  const tapIdRef = useRef(0);
  const localHighlightObjectUrlRef = useRef<string | null>(null);
  /** 选点使用的整图预览；优先替换为 vision 落盘图，确保与 SAM 坐标一致 */
  const wallCropObjectUrlRef = useRef<string | null>(null);
  const wallSessionIdRef = useRef<string | null>(null);
  const wallSessionGuardRef = useRef(true);
  const pickGenerationRef = useRef(0);
  /** 选图后至开始上传前（HEIC 转码等） */
  const [wallPickPreparing, setWallPickPreparing] = useState(false);
  const [wallPickPreparingHint, setWallPickPreparingHint] = useState<string | null>(null);

  const [session, setSession] = useState<RocksamUploadResponse | null>(null);
  const [prepared, setPrepared] = useState(false);
  const [highlightRev, setHighlightRev] = useState(0);
  const [clickMode, setClickMode] = useState<ClickMode>("positive");
  const [uploadBusy, setUploadBusy] = useState(false);
  const [interactionBusy, setInteractionBusy] = useState(false);
  const [confirmMainBusy, setConfirmMainBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [infoTip, setInfoTip] = useState<string | null>(null);
  /**
   * 当前累计高亮 mask（已被服务器合并为 union 后下发）。
   * 与原 rock_sam 网页一致：客户端不再做累积/去重，直接信任服务器返回的 selected_mask_rle。
   */
  const [currentMask, setCurrentMask] = useState<DecodedMask | null>(null);
  /** 服务器报告的已选岩点数量（toggle/erase 后由后端权威给出）。 */
  const [selectedCount, setSelectedCount] = useState(0);
  /** 最近一次 click/selection 返回的逐岩点；起步与结束角色在确认时自动生成。 */
  const [previewHolds, setPreviewHolds] = useState<RocksamHoldGeometry[]>([]);
  const [wallCheck, setWallCheck] = useState<WallCheck>({ phase: "idle" });
  const [tapMarks, setTapMarks] = useState<TapMark[]>([]);
  /** 最近一次成功上传主图时对应的选区几何（与 highlightRev 解耦，避免合成竞态误报） */
  const [confirmedMainStamp, setConfirmedMainStamp] = useState<{
    count: number;
    geomKey: string;
  } | null>(null);
  const [localHighlightSrc, setLocalHighlightSrc] = useState<string | null>(null);
  /** 整张岩壁图的 blob: URL，用于双栏原图与本地叠图；缺省时回退 rocksam 服务端 URL */
  const [wallCropPreviewUrl, setWallCropPreviewUrl] = useState<string | null>(null);
  const [wallDropActive, setWallDropActive] = useState(false);
  const wallDropDepthRef = useRef(0);
  /** 右侧「无高亮 / 合成中」灰底预览 */
  const [grayPreviewSrc, setGrayPreviewSrc] = useState<string | null>(null);
  /** 左侧已采纳的正样本落点，用于编号标记（与 mask 同步） */
  const [positivePins, setPositivePins] = useState<PositivePin[]>([]);
  /** 原图加载或尺寸变化后重算标记位置 */
  const [refImgLayout, setRefImgLayout] = useState(0);
  const compositeReqRef = useRef(0);
  /** 与 holdsColor 等样式无关；仅墙图/mask 几何变化时才 bump highlightRev，避免换色误判「高亮已变化」 */
  const lastCompositeGeomKeyRef = useRef<string>("");
  /** 上一帧是否启用黑色白色描边合成；用于黑/非黑切换时自动重新上传主图 */
  const blackStrokeAutoUploadPrevRef = useRef<boolean | null>(null);
  const onConfirmMainRef = useRef<() => Promise<void>>(async () => {});
  const grayReqRef = useRef(0);
  const grayPreviewObjectUrlRef = useRef<string | null>(null);

  const configured = rocksamConfigured();
  const minHolds = MIN_ROUTE_HOLDS_FOR_MAIN_IMAGE;

  useEffect(() => {
    onHoldColorSample?.({ kind: "reset" });
    blackStrokeAutoUploadPrevRef.current = null;
  }, [session?.name, onHoldColorSample]);

  useEffect(() => {
    if (!currentMask) blackStrokeAutoUploadPrevRef.current = null;
  }, [currentMask]);

  const revokeWallCropPreview = useCallback(() => {
    if (wallCropObjectUrlRef.current) {
      URL.revokeObjectURL(wallCropObjectUrlRef.current);
      wallCropObjectUrlRef.current = null;
    }
    setWallCropPreviewUrl(null);
  }, []);

  const bumpHighlight = useCallback(() => {
    setHighlightRev((n) => n + 1);
  }, []);

  const replaceLocalHighlight = useCallback((next: string | null) => {
    if (localHighlightObjectUrlRef.current) {
      URL.revokeObjectURL(localHighlightObjectUrlRef.current);
      localHighlightObjectUrlRef.current = null;
    }
    if (next) localHighlightObjectUrlRef.current = next;
    setLocalHighlightSrc(next);
  }, []);

  const replaceGrayPreview = useCallback((next: string | null) => {
    if (grayPreviewObjectUrlRef.current) {
      URL.revokeObjectURL(grayPreviewObjectUrlRef.current);
      grayPreviewObjectUrlRef.current = null;
    }
    if (next) grayPreviewObjectUrlRef.current = next;
    setGrayPreviewSrc(next);
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (grayPreviewObjectUrlRef.current) {
        URL.revokeObjectURL(grayPreviewObjectUrlRef.current);
        grayPreviewObjectUrlRef.current = null;
      }
      if (localHighlightObjectUrlRef.current) {
        URL.revokeObjectURL(localHighlightObjectUrlRef.current);
        localHighlightObjectUrlRef.current = null;
      }
      if (wallCropObjectUrlRef.current) {
        URL.revokeObjectURL(wallCropObjectUrlRef.current);
        wallCropObjectUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!infoTip) return;
    const t = window.setTimeout(() => setInfoTip(null), 4000);
    return () => clearTimeout(t);
  }, [infoTip]);

  useEffect(() => {
    const onResize = () => setRefImgLayout((n) => n + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (uploadBusy) {
      wallDropDepthRef.current = 0;
      setWallDropActive(false);
    }
  }, [uploadBusy]);

  useEffect(() => {
    if (!session || !prepared || selectedCount < minHolds) {
      setConfirmedMainStamp(null);
    }
  }, [session, prepared, selectedCount, minHolds]);

  /**
   * 服务器累计 mask 变化时，异步重新合成本地高亮预览。
   * 完全沿用原 rock_sam `app/static/index.html` 中 `renderSelectedMaskLocally` 的做法：
   * - 没有 mask 时，结果面板由单独的灰底预览（见下方 effect）承担，不再直接贴彩色大原图。
   * - 有 mask 时，把已解码的 union mask 与原图叠图为 ObjectURL。
   */
  useEffect(() => {
    if (!session || !prepared) return;
    const myReq = ++compositeReqRef.current;
    const ac = new AbortController();
    if (!currentMask) {
      lastCompositeGeomKeyRef.current = "";
      replaceLocalHighlight(null);
      bumpHighlight();
      return () => ac.abort();
    }
    const geomKey = buildMaskGeomKey(session.name, wallCropPreviewUrl, currentMask);
    void compositeDecodedMaskToObjectUrl(
      wallCropPreviewUrl || rocksamImageUrl(session.name),
      currentMask,
      ac.signal,
      { holdsColor }
    )
      .then((url) => {
        if (myReq !== compositeReqRef.current) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        replaceLocalHighlight(url);
        const geomChanged = geomKey !== lastCompositeGeomKeyRef.current;
        lastCompositeGeomKeyRef.current = geomKey;
        if (geomChanged) bumpHighlight();
      })
      .catch((e: unknown) => {
        if ((e as Error)?.name === 'AbortError') return;
      });
    return () => {
      ac.abort();
    };
  }, [
    currentMask,
    session,
    prepared,
    replaceLocalHighlight,
    bumpHighlight,
    wallCropPreviewUrl,
    holdsColor,
  ]);

  /** 无选区时生成右侧灰底预览；有选区时保留上一份灰底直到高亮合成完成，避免闪回彩色原图 */
  useEffect(() => {
    if (!session || !prepared) {
      replaceGrayPreview(null);
      return;
    }
    const wallSrc = wallCropPreviewUrl || rocksamImageUrl(session.name);
    if (currentMask) return;
    const my = ++grayReqRef.current;
    const ac = new AbortController();
    void wallImageToGrayPreviewObjectUrl(wallSrc, ac.signal)
      .then((url) => {
        if (my !== grayReqRef.current) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        replaceGrayPreview(url);
      })
      .catch(() => {});
    return () => {
      ac.abort();
    };
  }, [session, prepared, currentMask, wallCropPreviewUrl, session?.name, replaceGrayPreview]);

  /** 已有高亮合成图时释放灰底 ObjectURL，节省内存 */
  useEffect(() => {
    if (localHighlightSrc) replaceGrayPreview(null);
  }, [localHighlightSrc, replaceGrayPreview]);

  /** 上传完成后预热源图缓存，让第一次合成不再付 18s 冷启动 */
  useEffect(() => {
    if (!session || !prepared) return;
    void loadAnonymousImageCached(wallCropPreviewUrl || rocksamImageUrl(session.name)).catch(() => {});
  }, [session, prepared, wallCropPreviewUrl]);

  const enqueueInteraction = useCallback((fn: () => Promise<void>) => {
    mutexRef.current = mutexRef.current.then(async () => {
      setInteractionBusy(true);
      try {
        await fn();
      } catch (e: unknown) {
        if ((e as Error).name !== "AbortError") {
          setErr(explainVisionBusy((e as Error).message || "") || "操作失败");
        }
      } finally {
        setInteractionBusy(false);
      }
    });
  }, []);

  const pushTapMark = useCallback(
    (img: HTMLImageElement, x: number, y: number, targetW: number, targetH: number) => {
      const pct = pixelToMarkPercentLayout(img, x, y, targetW, targetH);
      if (!pct) return;
      const id = ++tapIdRef.current;
      const mark: TapMark = { id, leftPct: pct.leftPct, topPct: pct.topPct };
      setTapMarks((prev) => [...prev, mark]);
      window.setTimeout(() => {
        setTapMarks((prev) => prev.filter((m) => m.id !== id));
      }, 700);
    },
    []
  );

  const runWallCropPipeline = async (
    payload: WallSessionCropPayload,
    ac: AbortController,
    /** 校验未通过等导致无法进入标注阶段时释放本地预览 URL */
    onAbortBeforeSession?: () => void,
    /** `performance.now()`：图片已就绪，自此至 SAM prepared 为对用户可见的等待时间 */
    samWaitStartedAt?: number
  ) => {
    const signal = ac.signal;
    const sid = wallSessionIdRef.current;
    if (!sid) {
      throw new Error("图片上传尚未完成，请稍后重试");
    }

    let up: RocksamWallSessionCropResponse;
    try {
      up = await rocksamWallSessionApplyCrop(sid, payload, signal);
    } catch (e: unknown) {
      const msg = explainVisionBusy((e as Error).message || "");
      if (
        msg.includes("不像攀岩") ||
        msg.includes("岩壁主体") ||
        msg.includes("攀岩岩壁")
      ) {
        setWallCheck({
          phase: "rejected",
          message: msg || "图片不是有效的岩壁照片，请更换图片后再试。",
        });
        onAbortBeforeSession?.();
        return;
      }
      setWallCheck({
        phase: "error",
        message: msg || "识别或分割服务暂时不可用，请稍后重试。",
      });
      onAbortBeforeSession?.();
      return;
    }

    const ws = up.wall_session;
    setWallCheck({
      phase: "passed",
      score: ws?.full_score ?? null,
      elapsedMs: 0,
      guardEnabled: wallSessionGuardRef.current,
    });

    setSession(up);
    if (!up.prepared) {
      await rocksamWaitPrepared(up.name, signal);
    }
    if (up.prepare_error) throw new Error(up.prepare_error);
    // 标注坐标系以 vision 落盘图为准；本地 blob 预览可能与 SAM 分辨率略有偏差。
    try {
      const serverPreviewUrl = await rocksamFetchImageObjectUrl(up.name, signal);
      if (!signal.aborted) {
        const prev = wallCropObjectUrlRef.current;
        wallCropObjectUrlRef.current = serverPreviewUrl;
        setWallCropPreviewUrl(serverPreviewUrl);
        if (prev) URL.revokeObjectURL(prev);
      } else {
        URL.revokeObjectURL(serverPreviewUrl);
      }
    } catch {
      /* 保留本地整图预览作为回退 */
    }
    setPrepared(true);
    setCurrentMask(null);
    setSelectedCount(0);
    setPreviewHolds([]);
    setPositivePins([]);
    bumpHighlight();
    if (typeof samWaitStartedAt === "number") {
      const elapsed = Math.max(0, Math.round(performance.now() - samWaitStartedAt));
      setWallCheck((prev) =>
        prev.phase === "passed" ? { ...prev, elapsedMs: elapsed } : prev
      );
    }
  };

  const wallPickDisabled =
    uploadBusy || confirmMainBusy || wallPickPreparing || !!wallImagePickerBlocked;

  const onWallImageChosen = (file: File | undefined | null, bypassBlock = false) => {
    if (wallImagePickerBlocked && !bypassBlock) return;
    if (!file || !isWallImageFile(file)) {
      setErr("请选择 PNG / JPEG / WebP / BMP / HEIC 格式的图片");
      return;
    }
    void onPickFile(file);
  };

  const initialWallFileAppliedRef = useRef(false);
  useEffect(() => {
    if (!initialWallFile || initialWallFileAppliedRef.current) return;
    initialWallFileAppliedRef.current = true;
    onWallImageChosen(initialWallFile, true);
  }, [initialWallFile]); // eslint-disable-line react-hooks/exhaustive-deps

  /** 选择原始文件后直接上传整图、校验并预热，完成后进入选点 */
  const onPickFile = async (file: File) => {
    const gen = ++pickGenerationRef.current;
    const isStale = () => gen !== pickGenerationRef.current;

    setErr(null);
    setInfoTip(null);
    abortRef.current?.abort();
    abortRef.current = null;
    setSession(null);
    setPrepared(false);
    setCurrentMask(null);
    setSelectedCount(0);
    setPreviewHolds([]);
    setConfirmedMainStamp(null);
    replaceLocalHighlight(null);
    replaceGrayPreview(null);
    setPositivePins([]);
    revokeWallCropPreview();
    setWallCheck({ phase: "idle" });
    wallSessionGuardRef.current = true;
    wallSessionIdRef.current = null;

    setWallPickPreparing(true);
    setWallPickPreparingHint(
      isLikelyHeic(file) ? "正在转换 HEIC 格式…" : "正在加载图片…"
    );

    try {
      let displayFile = file;
      try {
        displayFile = await ensureWallImageDisplayable(file);
      } catch {
        if (isStale()) return;
        setWallPickPreparing(false);
        setWallPickPreparingHint(null);
        setErr("HEIC 图片无法在本地预览（转换失败），请在相册中导出为 JPEG 后再上传");
        return;
      }
      if (isStale()) return;

      const localPreviewUrl = URL.createObjectURL(displayFile);
      wallCropObjectUrlRef.current = localPreviewUrl;
      setWallCropPreviewUrl(localPreviewUrl);
      setWallPickPreparing(false);
      setWallPickPreparingHint(null);

      const ac = new AbortController();
      abortRef.current = ac;
      setUploadBusy(true);
      setWallCheck({ phase: "checking" });
      const samWaitStartedAt = performance.now();
      const visionUploadFile = await compressForVisionUpload(displayFile);
      if (isStale() || ac.signal.aborted) return;
      const wallSession = await rocksamWallSessionStart(visionUploadFile, ac.signal);
      if (isStale() || ac.signal.aborted) return;
      wallSessionIdRef.current = wallSession.session_id;
      wallSessionGuardRef.current = !!wallSession.guard_enabled;

      await runWallCropPipeline(
        {
          x1: 0,
          y1: 0,
          x2: 1,
          y2: 1,
          crop_area_ratio: 1,
        },
        ac,
        revokeWallCropPreview,
        samWaitStartedAt
      );
    } catch (e: unknown) {
      if (isStale()) return;
      if ((e as Error).name === "AbortError") return;
      revokeWallCropPreview();
      setWallPickPreparing(false);
      setWallPickPreparingHint(null);
      const message = explainVisionBusy((e as Error).message || "") || "图片上传或识别失败";
      setErr(message);
      setWallCheck({ phase: "error", message });
    } finally {
      if (!isStale()) {
        setWallPickPreparing(false);
        setWallPickPreparingHint(null);
        setUploadBusy(false);
      }
    }
  };

  const onRefImgClick = async (e: ImageClientPoint) => {
    if (!session || !prepared || uploadBusy || confirmMainBusy) return;
    const img = refImgRef.current;
    if (!img) return;
    const pt = imageClickToPixel(e, img, session.width, session.height);
    if (!pt) return;
    pushTapMark(img, pt.x, pt.y, session.width, session.height);
    enqueueInteraction(async () => {
      setErr(null);
      try {
        const acSig = abortRef.current?.signal;
        const res = await rocksamClick(
          { name: session.name, x: pt.x, y: pt.y, mode: clickMode },
          acSig
        );

        // 与原 rock_sam `app/static/index.html` 中 `processClick` 完全一致：
        // 服务器在 _click_handler 内部已经维护 _selected_masks[name] 并完成 toggle/erase，
        // 直接把返回的 selected_mask_rle（已合并 union）解码并刷新本地累计高亮即可，
        // 客户端不再做累积/去重判断。
        const decoded = decodeRocksamRle(res.selected_mask_rle);
        setCurrentMask(decoded);
        setSelectedCount(typeof res.selected_count === "number" ? res.selected_count : 0);
        if (Array.isArray(res.selected_holds)) {
          setPreviewHolds(res.selected_holds);
        }

        const action = res.action ?? "none";
        const imgForColor = refImgRef.current;
        if (imgForColor && session && clickMode === "positive") {
          if (res.accepted && action === "added") {
            const rgb = sampleHoldRgbFromRefImage(
              imgForColor,
              pt.x,
              pt.y,
              session.width,
              session.height
            );
            if (rgb) onHoldColorSample?.({ kind: "append", rgb });
          } else if (action === "removed" && typeof res.removed_index === "number") {
            onHoldColorSample?.({ kind: "removeAt", index: res.removed_index });
          }
        }
        if (action === "erased") {
          onHoldColorSample?.({ kind: "reset" });
        }
        setPositivePins((prev) => {
          let next = prev;
          if (res.accepted && clickMode === "positive" && action === "added") {
            next = [...prev, { x: pt.x, y: pt.y }];
          }
          if (decoded) {
            return next.filter((p) => maskContainsPoint(decoded, p.x, p.y));
          }
          return [];
        });

        if (!res.accepted && action === "none") {
          setInfoTip("该次点击未被采纳（位置不稳定），可微调位置后再试。");
        } else if (clickMode === "negative" && action === "none") {
          setInfoTip("负点未命中可擦除区域，请换个位置再试。");
        } else {
          setInfoTip(null);
        }
      } catch (errUnknown: unknown) {
        const msg = (errUnknown as Error).message || "";
        if (msg.includes("425") || msg.includes("预热")) {
          throw new Error("模型仍在预热，请稍后再试点击");
        }
        throw errUnknown;
      }
    });
  };

  const onUndoLastPositive = () => {
    if (
      !session ||
      !prepared ||
      uploadBusy ||
      confirmMainBusy ||
      positivePins.length === 0
    ) {
      return;
    }
    const last = positivePins[positivePins.length - 1];
    const img = refImgRef.current;
    if (!img) return;
    pushTapMark(img, last.x, last.y, session.width, session.height);
    enqueueInteraction(async () => {
      setErr(null);
      try {
        const acSig = abortRef.current?.signal;
        const res = await rocksamClick(
          { name: session.name, x: last.x, y: last.y, mode: "positive" },
          acSig
        );
        const decoded = decodeRocksamRle(res.selected_mask_rle);
        setCurrentMask(decoded);
        setSelectedCount(typeof res.selected_count === "number" ? res.selected_count : 0);
        if (Array.isArray(res.selected_holds)) {
          setPreviewHolds(res.selected_holds);
        }
        const action = res.action ?? "none";
        if (action === "removed" && typeof res.removed_index === "number") {
          onHoldColorSample?.({ kind: "removeAt", index: res.removed_index });
        }
        setPositivePins((prev) => {
          let next = prev.slice(0, -1);
          if (decoded) {
            next = next.filter((p) => maskContainsPoint(decoded, p.x, p.y));
          }
          return next;
        });
        setInfoTip(null);
      } catch (errUnknown: unknown) {
        const msg = (errUnknown as Error).message || "";
        if (msg.includes("425") || msg.includes("预热")) {
          throw new Error("模型仍在预热，请稍后再试");
        }
        throw errUnknown;
      }
    });
  };

  const onReset = () => {
    if (confirmMainBusy) return;
    blackStrokeAutoUploadPrevRef.current = null;
    setCurrentMask(null);
    setSelectedCount(0);
    setPreviewHolds([]);
    setPositivePins([]);
    setConfirmedMainStamp(null);
    setInfoTip(null);
    setErr(null);
    if (!session) return;
    enqueueInteraction(async () => {
      setErr(null);
      await rocksamResetSelection(session.name, abortRef.current?.signal);
      onHoldColorSample?.({ kind: "reset" });
    });
  };

  const lastResetSelectionSignalRef = useRef(resetSelectionSignal);

  useEffect(() => {
    if (resetSelectionSignal === undefined) return;
    if (resetSelectionSignal === lastResetSelectionSignalRef.current) return;
    lastResetSelectionSignalRef.current = resetSelectionSignal;
    onReset();
  }, [resetSelectionSignal]);

  const restartFromNewPhoto = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    onHoldColorSample?.({ kind: "reset" });
    setSession(null);
    setPrepared(false);
    setCurrentMask(null);
    setSelectedCount(0);
    setPreviewHolds([]);
    setConfirmedMainStamp(null);
    replaceLocalHighlight(null);
    replaceGrayPreview(null);
    setPositivePins([]);
    revokeWallCropPreview();
    setWallCheck({ phase: "idle" });
    wallSessionGuardRef.current = true;
    wallSessionIdRef.current = null;
    pickGenerationRef.current += 1;
    setWallPickPreparing(false);
    setWallPickPreparingHint(null);
    setErr(null);
    setUploadBusy(false);
  };

  const onConfirmMain = async () => {
    if (!session || !prepared || selectedCount < minHolds || confirmMainBusy) return;
    if (!wallCropPreviewUrl) {
      setErr("缺少岩壁参考图，请重新上传");
      return;
    }
    setErr(null);
    setConfirmMainBusy(true);
    try {
      if (!currentMask) throw new Error("当前没有任何累计高亮 mask");
      const signal = abortRef.current?.signal;
      const cropRect = computeSelectionCropRect(currentMask);
      const sourceBlob = await cropImageByMaskRectToBlob(
        wallCropPreviewUrl,
        currentMask,
        cropRect,
        signal
      );
      if (!sourceBlob) throw new Error("线路原图自动裁切失败");
      const sourceFile = new File([sourceBlob], "route_source_wall_cropped.webp", {
        type: "image/webp",
      });
      const highlightBlob = await compositeDecodedMaskToBlob(
        wallCropPreviewUrl,
        currentMask,
        signal,
        { holdsColor, cropRect }
      );
      if (!highlightBlob) throw new Error("高亮主图合成失败（可能跨域读图被拒）");
      // 合成出口为 WebP q=0.92；后端在 `MAIN_TARGET_BYTES` 与长边 `MAIN_MAX_DIM` 范围内
      // 走 passthrough 直接落盘，避免再被 WebP q=85 二次有损。
      const highlightFile = new File([highlightBlob], `route_cover_cropped.webp`, {
        type: "image/webp",
      });
      // 把当前 wall_session_id 透传给主站 backend：vision_service 在 wall_session
      // 完成整图落盘时已把该 session 标记为 finalized，主站会原子地"消费"一次
      // 验证 token，验证通过即跳过 /uploads/image 中的重复 CLIP 评分。
      // - 节省 ~300-800ms × 2 张图远端调用，并避开 vision 的并发限流
      // - session_id 仅本人浏览器持有，且服务端窗口内有限次消费；后端校验失败时
      //   自动 fallback 到原 CLIP 路径（fallback 时再串行以避开限流）
      const wallSid = wallSessionIdRef.current ?? undefined;
      const sourceUpload = await uploadImage(sourceFile, { wallSessionId: wallSid });
      const highlightUpload = await uploadImage(highlightFile, { wallSessionId: wallSid });
      // 优先用选点阶段已带回的几何；不足时再问 vision。selection_holds 404/旧版
      // 绝不能阻断主图上传——否则整条新建线路链路断掉。
      let holds = applyAutomaticHoldRoles(previewHolds);
      if (holds.length < Math.min(selectedCount, MIN_ROUTE_HOLDS_FOR_MAIN_IMAGE)) {
        try {
          const fetched = await rocksamFetchSelectionHolds(session.name, undefined, signal);
          if (fetched.length > holds.length) holds = applyAutomaticHoldRoles(fetched);
        } catch {
          /* keep local holds (可能为空) */
        }
      }
      holds = transformHoldsForCrop(
        holds,
        cropRect,
        currentMask.width,
        currentMask.height
      );
      onRockSamMainImageUploaded?.({
        imageUrl: highlightUpload.url,
        imageThumbUrl: highlightUpload.thumb_url || highlightUpload.url,
        sourceImageUrl: sourceUpload.url,
        sourceImageThumbUrl: sourceUpload.thumb_url || sourceUpload.url,
        holds,
      });
      lastCompositeGeomKeyRef.current = buildMaskGeomKey(
        session.name,
        wallCropPreviewUrl,
        currentMask
      );
      setConfirmedMainStamp({
        count: selectedCount,
        geomKey: lastCompositeGeomKeyRef.current,
      });
      setInfoTip(null);
    } catch (e: unknown) {
      if ((e as Error).name !== "AbortError") {
        const detail =
          typeof (e as { detail?: string }).detail === "string"
            ? (e as { detail: string }).detail
            : "";
        setErr(detail || (e as Error).message || "主图上传失败");
      }
    } finally {
      setConfirmMainBusy(false);
    }
  };

  onConfirmMainRef.current = onConfirmMain;

  useEffect(() => {
    if (!session || !prepared || !currentMask || selectedCount < minHolds || confirmMainBusy) return;
    const wantsBlackStroke = holdsColor === "black";
    const prev = blackStrokeAutoUploadPrevRef.current;
    if (prev === null) {
      blackStrokeAutoUploadPrevRef.current = wantsBlackStroke;
      return;
    }
    if (prev === wantsBlackStroke) return;
    blackStrokeAutoUploadPrevRef.current = wantsBlackStroke;
    void onConfirmMainRef.current();
  }, [
    session,
    prepared,
    currentMask,
    selectedCount,
    minHolds,
    holdsColor,
    confirmMainBusy,
  ]);

  const currentGeomKey =
    session && currentMask
      ? buildMaskGeomKey(session.name, wallCropPreviewUrl, currentMask)
      : "";
  const confirmRevMatches =
    confirmedMainStamp !== null &&
    confirmedMainStamp.count === selectedCount &&
    confirmedMainStamp.geomKey === currentGeomKey;

  const refSrc =
    session && prepared
      ? wallCropPreviewUrl || rocksamImageUrl(session.name)
      : "";
  const rightPanelNeedsGrayPlaceholder =
    !!session && prepared && !localHighlightSrc;
  const resultPanelSrc = localHighlightSrc ?? grayPreviewSrc ?? refSrc;

  const controlsDisabledBase = !session || !prepared || uploadBusy || confirmMainBusy;
  const annotatingBusy = interactionBusy;

  return (
    <section className="rounded-2xl border border-ink-200 bg-white p-4 md:p-5">
      <h2 className="text-sm font-semibold text-ink-900">上传线路图片</h2>
      <p className="mt-1 text-xs text-ink-500">
        选择岩壁图，然后点击至少 {minHolds} 个线路岩点。
      </p>

      {!configured && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          未配置岩点分割服务。请确认仓库 <code className="rounded bg-white px-1">vision_service</code> 已启动（端口 8010），
          登录后通过主站 API 代理访问岩点分割（<code className="rounded bg-white px-1">/api/rocksam-proxy</code>）。
        </p>
      )}

      {configured && wallImagePickerBlocked && (
        <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
          {wallImagePickerBlockedReason?.trim() ||
            "今日新建线路额度已用完，无法上传新的岩壁图。"}
        </p>
      )}

      {configured && (
        <>
          {!wallCropPreviewUrl && !session && (
            <div className="mt-4 w-full">
              <div
                className={clsx(
                  "relative flex min-h-[120px] w-full flex-col items-stretch justify-center gap-3 rounded-2xl border-2 border-dashed px-4 py-5 transition-colors md:min-h-[140px]",
                  wallPickDisabled && "pointer-events-none opacity-60",
                  wallDropActive
                    ? "border-ink-900 bg-ink-100"
                    : "border-ink-200 bg-ink-50/80 hover:border-ink-300"
                )}
                onDragEnter={(ev) => {
                  ev.preventDefault();
                  if (wallPickDisabled) return;
                  wallDropDepthRef.current += 1;
                  setWallDropActive(true);
                }}
                onDragLeave={(ev) => {
                  ev.preventDefault();
                  wallDropDepthRef.current -= 1;
                  if (wallDropDepthRef.current <= 0) {
                    wallDropDepthRef.current = 0;
                    setWallDropActive(false);
                  }
                }}
                onDragOver={(ev) => {
                  ev.preventDefault();
                  if (!wallPickDisabled) ev.dataTransfer.dropEffect = "copy";
                }}
                onDrop={(ev) => {
                  ev.preventDefault();
                  wallDropDepthRef.current = 0;
                  setWallDropActive(false);
                  if (wallPickDisabled) return;
                  const f = ev.dataTransfer.files?.[0];
                  onWallImageChosen(f ?? null);
                }}
              >
                <label
                  className={clsx(
                    "btn btn-primary w-full cursor-pointer px-5 py-4 text-center text-base font-semibold md:py-5 md:text-lg",
                    wallPickDisabled && "cursor-not-allowed"
                  )}
                >
                  {wallPickPreparing
                    ? wallPickPreparingHint || "正在加载图片…"
                    : wallImagePickerBlocked
                    ? "今日无法再选墙图"
                    : "选择岩壁图"}
                  <input
                    type="file"
                    accept={WALL_IMAGE_ACCEPT}
                    hidden
                    disabled={wallPickDisabled}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      onWallImageChosen(f ?? null);
                    }}
                  />
                </label>
                <p className="text-center text-xs text-ink-600 md:text-sm">也可将图片拖放到这里</p>
              </div>
            </div>
          )}

          {wallPickPreparing && (
            <div className="mt-3 rounded-lg border border-ink-200 bg-ink-50 p-3 text-xs text-ink-700">
              <div className="flex items-center gap-2">
                <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-ink-700" />
                <span>{wallPickPreparingHint || "正在加载图片…"}</span>
              </div>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {(session || wallCropPreviewUrl) && (
              <button
                type="button"
                className="btn text-xs"
                disabled={wallPickDisabled}
                onClick={restartFromNewPhoto}
              >
                重新选择照片
              </button>
            )}
            {session && prepared && (
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  className={clsx("chip text-xs", clickMode === "positive" && "chip-active")}
                  disabled={controlsDisabledBase || annotatingBusy}
                  onClick={() => setClickMode("positive")}
                >
                  选择岩点
                </button>
                <button
                  type="button"
                  className={clsx("chip text-xs", clickMode === "negative" && "chip-active")}
                  disabled={controlsDisabledBase || annotatingBusy}
                  onClick={() => setClickMode("negative")}
                >
                  擦除误选
                </button>
              </div>
            )}
          </div>

          {uploadBusy && wallCheck.phase === "checking" && (
            <div className="mt-3 rounded-lg border border-ink-200 bg-ink-50 p-3 text-xs text-ink-700">
              <div className="flex items-center gap-2">
                <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-ink-700" />
                <div>
                  <div className="font-medium text-ink-800">图片上传 · 分割预热</div>
                  <p className="mt-0.5 text-ink-600">正在校验整张图片并完成分割模型预热，请稍候。</p>
                </div>
              </div>
            </div>
          )}

          {uploadBusy && wallCheck.phase === "passed" && !prepared && (
            <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
              <div className="flex items-center gap-2">
                <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-blue-700" />
                已通过图片校验；分割模型预热中…
              </div>
            </div>
          )}

          {!uploadBusy && wallCheck.phase === "rejected" && (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              <div className="font-semibold">未通过岩壁图校验</div>
              <p className="mt-1">{wallCheck.message}</p>
              <p className="mt-1 text-red-600/80">
                请重新选择一张清晰完整的岩壁图。
              </p>
            </div>
          )}

          {!uploadBusy && wallCheck.phase === "error" && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              <div className="font-semibold">校验或上传异常</div>
              <p className="mt-1">{wallCheck.message}</p>
            </div>
          )}

          {session && prepared && (
            <p className="mt-2 text-xs text-ink-600">
              已选岩点：<span className="font-semibold text-ink-900">{selectedCount}</span> / 至少 {minHolds}
              {interactionBusy && <span className="ml-2 text-ink-500">（处理点击队列中…）</span>}
            </p>
          )}

          {infoTip && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              {infoTip}
            </div>
          )}

          {err && (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {err}
            </div>
          )}

          {session && prepared && (
            <div
              className={clsx(
                "mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2",
                layout === "mobile" && "-mx-4 md:mx-0"
              )}
            >
              <div
                className={clsx(
                  "overflow-hidden border border-ink-200 bg-ink-50",
                  layout === "mobile"
                    ? "rounded-none border-x-0"
                    : "rounded-xl"
                )}
              >
                <div className="border-b border-ink-200 bg-white px-3 py-2 text-xs font-medium text-ink-800">
                  点击线路岩点
                </div>
                <p className="px-3 py-1.5 text-[11px] leading-relaxed text-ink-600">
                  点击岩点进行选择，再次点击同一岩点可取消。
                  {layout === "mobile" && (
                    <>
                      <br />
                      <span className="text-ink-500">可双指缩放后点选细小岩点。</span>
                    </>
                  )}
                </p>
                <div data-ref-layout={refImgLayout}>
                  <HoldPickerZoomViewport
                    src={refSrc}
                    alt="原图参考"
                    disabled={controlsDisabledBase || annotatingBusy}
                    busy={annotatingBusy}
                    imgRef={refImgRef}
                    showMobileHint={layout === "mobile"}
                    onImageLoad={() => setRefImgLayout((n) => n + 1)}
                    onImageClick={(e) => void onRefImgClick(e)}
                  >
                    {tapMarks.map((m) => (
                      <span
                        key={m.id}
                        className="pointer-events-none absolute z-10 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-amber-400 bg-amber-300/40 shadow-sm animate-pulse"
                        style={{ left: `${m.leftPct}%`, top: `${m.topPct}%` }}
                      />
                    ))}
                    {positivePins.map((pin, idx) => {
                      const imgEl = refImgRef.current;
                      if (!imgEl || !session) return null;
                      const pct = pixelToMarkPercentLayout(
                        imgEl,
                        pin.x,
                        pin.y,
                        session.width,
                        session.height
                      );
                      if (!pct) return null;
                      return (
                        <span
                          key={`pin-${idx}-${pin.x}-${pin.y}`}
                          className="pointer-events-none absolute z-[11] h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-amber-400 bg-amber-300/40 shadow-sm"
                          style={{ left: `${pct.leftPct}%`, top: `${pct.topPct}%` }}
                        />
                      );
                    })}
                  </HoldPickerZoomViewport>
                </div>
                <div className="flex flex-wrap gap-2 border-t border-ink-200 bg-white px-3 py-2">
                  <button
                    type="button"
                    className="btn text-xs"
                    disabled={
                      controlsDisabledBase || annotatingBusy || positivePins.length === 0
                    }
                    onClick={onUndoLastPositive}
                  >
                    撤销上一个
                  </button>
                </div>
              </div>
              <div
                className={clsx(
                  "overflow-hidden border border-ink-200 bg-ink-50",
                  layout === "mobile"
                    ? "rounded-none border-x-0"
                    : "rounded-xl"
                )}
              >
                <div className="border-b border-ink-200 bg-white px-3 py-2 text-xs font-medium text-ink-800">
                  线路预览
                </div>
                <img
                  src={resultPanelSrc}
                  alt="高亮结果"
                  className={clsx(
                    "mx-auto block max-h-[min(55vh,480px)] w-full object-contain bg-ink-100 px-0",
                    annotatingBusy && "opacity-90",
                    rightPanelNeedsGrayPlaceholder &&
                      !grayPreviewSrc &&
                      resultPanelSrc === refSrc &&
                      "grayscale brightness-[0.55] contrast-95"
                  )}
                />
                <div className="flex flex-wrap items-center gap-2 border-t border-ink-200 bg-white px-3 py-2">
                  <button
                    type="button"
                    className="btn btn-primary text-xs"
                    disabled={
                      controlsDisabledBase ||
                      annotatingBusy ||
                      confirmMainBusy ||
                      selectedCount < minHolds ||
                      confirmRevMatches
                    }
                    onClick={() => void onConfirmMain()}
                  >
                    {confirmMainBusy
                      ? "上传主图中…"
                      : confirmRevMatches
                      ? "已确认为主图 ✓"
                      : selectedCount < minHolds
                      ? `还需选择 ${minHolds - selectedCount} 个岩点`
                      : "确认线路图片"}
                  </button>
                  <button
                    type="button"
                    className="btn text-xs"
                    disabled={controlsDisabledBase || annotatingBusy}
                    onClick={onReset}
                  >
                    清空选择
                  </button>
                  {confirmedMainStamp !== null && !confirmRevMatches && (
                    <span className="text-[11px] text-amber-700">
                      岩点已变更，请重新确认。
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
