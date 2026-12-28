import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { listCities, listGyms } from "../../api/gyms";
import { createRoute, deleteRoute, updateRoute, type RouteInput } from "../../api/routes";
import { uploadImage } from "../../api/uploads";
import { useAuth } from "../../auth/AuthContext";
import { syncOnboardingAfterAction } from "../../utils/onboardingSync";
import { ColorChips } from "../ColorChips";
import { DifficultyChips } from "../DifficultyChips";
import { MIN_ROUTE_HOLDS_FOR_MAIN_IMAGE } from "../../constants/wallImage";
import {
  classifyHoldColorFromRgbSamples,
  guessHoldsColorFromImageUrl,
} from "../../utils/holdsColorFromImage";
import {
  type Difficulty,
  type HoldsColor,
  type RouteDetail,
  type RouteStatus,
} from "../../types";

const DESCRIPTION_TEMPLATE =
  "线路介绍：\n\n难点提示：\n\nBeta 参考：";

/** 新建线路页：记住上次选择的城市与岩馆（与历史向导共用同一 key，兼容已存数据） */
const NEW_ROUTE_LOCATION_KEY = "indoorclimbing.newRoute.defaultLocation";

function readSavedNewRouteLocation(): { city: string; gymId: string } | null {
  try {
    const raw = localStorage.getItem(NEW_ROUTE_LOCATION_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as unknown;
    if (
      o &&
      typeof o === "object" &&
      "city" in o &&
      "gymId" in o &&
      typeof (o as { city: unknown }).city === "string" &&
      typeof (o as { gymId: unknown }).gymId === "string"
    ) {
      return { city: (o as { city: string }).city, gymId: (o as { gymId: string }).gymId };
    }
  } catch {
    /* ignore */
  }
  return null;
}

interface Props {
  initial?: RouteDetail;
  /** 仅新建：成功后调用且不跳转详情页（用于线路管理页留在当前页） */
  onCreated?: (route: RouteDetail) => void;
  /** 仅新建：成功后保留当前页，继续创建下一条线路（用于同一张墙图连续建线） */
  onCreateAnother?: (route: RouteDetail) => void;
  /** 新建线路成功、且即将跳转或交给 `onCreated` 之前调用（例如刷新今日配额） */
  onPostRouteCreate?: () => void;
  /** 新建：当前选中的岩馆 id 变化时通知父组件（用于按馆拉取配额） */
  onGymIdChange?: (gymId: string) => void;
  /** 今日新建线路配额已满：禁用提交 */
  routeCreateQuotaBlocked?: boolean;
  /** 由父组件写入主图 + 岩壁参考图 URL（Rock-SAM 确认岩点后上传） */
  prefillImages?: {
    imageUrl: string;
    imageThumbUrl: string;
    sourceImageUrl: string;
    sourceImageThumbUrl: string;
    holds?: import("../../api/routes").RouteHoldInput[];
  } | null;
  /** 纯题目投稿：不绑真实岩馆，写入脑攀投稿馆 */
  puzzleSubmission?: boolean;
  /** 新建线路页：主图仅来自 Rock-SAM（上方确认岩点后自动上传），隐藏本地上传按钮 */
  hideMainImageUpload?: boolean;
  /** 首次正样本点击从墙图采样的 RGB（优先于主图推断岩点颜色） */
  /** 多次正样本点击的邻域 RGB，用于表单内岩点色综合推断（空则退回主图采样） */
  holdColorRgbSamples?: [number, number, number][] | null;
  /** 从 URL 等处指定的预设岩馆（如新路由页 ?gym=） */
  prefillLocation?: { city: string; gymId: string } | null;
  /** 与「岩点高亮」区同步当前岩点色（如黑色主图白色描边） */
  onHoldsColorChange?: (color: HoldsColor | null) => void;
  /** 取消时跳转（默认 history -1） */
  cancelTo?: string;
}

export function RouteForm({
  initial,
  onCreated,
  onCreateAnother,
  onPostRouteCreate,
  onGymIdChange,
  routeCreateQuotaBlocked,
  prefillImages,
  hideMainImageUpload,
  holdColorRgbSamples,
  prefillLocation,
  onHoldsColorChange,
  cancelTo,
  puzzleSubmission = false,
}: Props) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { refreshMe } = useAuth();
  const isEdit = !!initial;
  const canCreateAnother = !isEdit && !!onCreateAnother;
  const submitModeRef = useRef<"view" | "continue">("view");

  const savedLoc = !initial ? readSavedNewRouteLocation() : null;
  const [city, setCity] = useState<string>(initial?.gym.city || savedLoc?.city || "");
  const [gymId, setGymId] = useState<string>(initial?.gym.id || savedLoc?.gymId || "");
  const [title, setTitle] = useState(initial?.title || "");
  const [difficulty, setDifficulty] = useState<Difficulty | null>(
    initial?.difficulty || null
  );
  const [setter, setSetter] = useState(initial?.setter_name || "");
  const [color, setColor] = useState<HoldsColor | null>(initial?.holds_color || null);
  const [status, setStatus] = useState<RouteStatus>(initial?.status || "active");
  const [description, setDescription] = useState(initial?.description || "");
  const [imageUrl, setImageUrl] = useState<string>(initial?.image_url || "");
  const [imageThumbUrl, setImageThumbUrl] = useState<string>(
    initial?.image_thumb_url || initial?.image_url || ""
  );
  const [sourceImageUrl, setSourceImageUrl] = useState<string>(
    initial?.source_image_url || ""
  );
  const [sourceImageThumbUrl, setSourceImageThumbUrl] = useState<string>(
    initial?.source_image_thumb_url || initial?.source_image_url || ""
  );
  const [uploading, setUploading] = useState(false);
  /** 最近一次上传已通过岩壁图校验时可展示分值（服务端未启用校验时为 false） */
  const [wallCheckPassed, setWallCheckPassed] = useState(false);
  const [reviewScore, setReviewScore] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  /** 用户手动改过岩点颜色后，不再被主图自动推断覆盖 */
  const colorUserAdjustedRef = useRef(false);

  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => setSuccess(null), 4000);
    return () => window.clearTimeout(timer);
  }, [success]);

  useEffect(() => {
    if (initial) return;
    if (!prefillLocation) return;
    setCity(prefillLocation.city);
    setGymId(prefillLocation.gymId);
  }, [initial, prefillLocation]);

  useEffect(() => {
    if (initial) return;
    onGymIdChange?.(gymId);
  }, [gymId, initial, onGymIdChange]);

  const cities = useQuery({ queryKey: ["cities"], queryFn: listCities });
  const gyms = useQuery({
    queryKey: ["gyms", city],
    queryFn: () => listGyms(city || undefined),
  });

  // 新建线路：选定城市与岩馆后写入本地，下次打开默认选中
  useEffect(() => {
    if (isEdit) return;
    if (!city.trim() || !gymId) return;
    try {
      localStorage.setItem(
        NEW_ROUTE_LOCATION_KEY,
        JSON.stringify({ city, gymId })
      );
    } catch {
      /* 隐私模式等 */
    }
  }, [city, gymId, isEdit]);

  // 切换城市后，若当前 gymId 不再属于这个城市，清空之
  useEffect(() => {
    if (!gymId) return;
    const stillValid = gyms.data?.some((g) => g.id === gymId);
    if (gyms.data && !stillValid) setGymId("");
  }, [city, gyms.data, gymId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (isEdit || !prefillImages?.imageUrl) return;
    setImageUrl(prefillImages.imageUrl);
    setImageThumbUrl(prefillImages.imageThumbUrl || prefillImages.imageUrl);
    setSourceImageUrl(prefillImages.sourceImageUrl);
    setSourceImageThumbUrl(
      prefillImages.sourceImageThumbUrl || prefillImages.sourceImageUrl
    );
  }, [
    isEdit,
    prefillImages?.imageUrl,
    prefillImages?.imageThumbUrl,
    prefillImages?.sourceImageUrl,
    prefillImages?.sourceImageThumbUrl,
  ]);

  // 主图 URL 会因黑/非黑白色描边自动重传而变：勿随 URL 重置 colorUserAdjustedRef，否则会覆盖手动选色。

  // 标注阶段即可从正样本 RGB 推断岩点色，供高亮合成（黑岩白色描边）与确认主图时一致
  useEffect(() => {
    if (isEdit || colorUserAdjustedRef.current) return;
    if (!holdColorRgbSamples?.length) return;
    setColor(classifyHoldColorFromRgbSamples(holdColorRgbSamples));
  }, [isEdit, holdColorRgbSamples]);

  useEffect(() => {
    if (isEdit || !hideMainImageUpload || !prefillImages?.imageUrl) return;
    if (colorUserAdjustedRef.current) return;
    let cancelled = false;
    guessHoldsColorFromImageUrl(prefillImages.imageUrl, holdColorRgbSamples ?? null)
      .then((c) => {
        if (!cancelled && !colorUserAdjustedRef.current) setColor(c);
      })
      .catch(() => {
        /* 跨域或解码失败时跳过自动推断 */
      });
    return () => {
      cancelled = true;
    };
  }, [isEdit, hideMainImageUpload, prefillImages?.imageUrl, holdColorRgbSamples]);

  useEffect(() => {
    onHoldsColorChange?.(color);
  }, [color, onHoldsColorChange]);

  const setColorFromUser = (next: HoldsColor | null) => {
    colorUserAdjustedRef.current = true;
    setColor(next);
  };

  const resetForNextRoute = () => {
    colorUserAdjustedRef.current = false;
    setTitle("");
    setDifficulty(null);
    setSetter("");
    setColor(null);
    setStatus("active");
    setDescription("");
    setImageUrl("");
    setImageThumbUrl("");
    setSourceImageUrl("");
    setSourceImageThumbUrl("");
    setUploading(false);
    setWallCheckPassed(false);
    setReviewScore(null);
    setError(null);
  };

  const save = useMutation({
    mutationFn: async (_submitMode: "view" | "continue") => {
      const payload: RouteInput = {
        gym_id: gymId,
        title: title.trim() || null,
        description: description.trim() || null,
        difficulty: difficulty!,
        setter_name: setter.trim() || null,
        holds_color: color,
        status: puzzleSubmission ? "retired" : status,
        image_url: imageUrl,
        image_thumb_url: imageThumbUrl || imageUrl,
        source_image_url: sourceImageUrl || null,
        source_image_thumb_url: sourceImageThumbUrl || sourceImageUrl || null,
        holds: !isEdit && prefillImages?.holds?.length ? prefillImages.holds : undefined,
        puzzle_submission: puzzleSubmission || undefined,
      };
      if (isEdit && initial) {
        const editablePayload: Partial<RouteInput> = { ...payload };
        delete editablePayload.image_url;
        delete editablePayload.image_thumb_url;
        delete editablePayload.holds;
        delete editablePayload.puzzle_submission;
        return updateRoute(initial.id, editablePayload);
      }
      return createRoute(payload);
    },
    onSuccess: async (route, submitMode) => {
      qc.invalidateQueries({ queryKey: ["routes"] });
      qc.invalidateQueries({ queryKey: ["route", route.id] });
      qc.invalidateQueries({ queryKey: ["my-routes"] });
      await syncOnboardingAfterAction(qc, refreshMe, route.xp_award);
      if (!isEdit) {
        onPostRouteCreate?.();
      }
      if (!isEdit && submitMode === "continue") {
        resetForNextRoute();
        onCreateAnother?.(route);
        setSuccess(`已保存「${route.title || "未命名线路"}」，可继续创建下一条线路。`);
        submitModeRef.current = "view";
        return;
      }
      if (!isEdit && onCreated) {
        onCreated(route);
        return;
      }
      submitModeRef.current = "view";
      nav(`/routes/${route.id}`);
    },
    onError: (e: any) => {
      submitModeRef.current = "view";
      setError(e?.detail || "提交失败");
    },
  });

  const remove = useMutation({
    mutationFn: () => deleteRoute(initial!.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["routes"] });
      qc.invalidateQueries({ queryKey: ["my-routes"] });
      qc.invalidateQueries({ queryKey: ["manage-routes"] });
      nav("/");
    },
    onError: (e: any) => setError(e?.detail || "删除失败"),
  });

  const onPickImage = async (file: File) => {
    setError(null);
    setWallCheckPassed(false);
    setReviewScore(null);
    setUploading(true);
    try {
      const r = await uploadImage(file);
      setImageUrl(r.url);
      setImageThumbUrl(r.thumb_url || r.url);
      setWallCheckPassed(!!r.review_passed);
      setReviewScore(typeof r.review_score === "number" ? r.review_score : null);
    } catch (e: any) {
      setError(e?.detail || "图片上传失败");
    } finally {
      setUploading(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (!isEdit && !puzzleSubmission && routeCreateQuotaBlocked) {
      return setError("今日新建线路额度已用完，无法提交。请明日再试或联系管理员。");
    }
    if (!gymId) return setError("请选择城市和岩馆");
    if (!difficulty) return setError("请选择难度");
    if (!color) return setError("请选择岩点颜色");
    if (!imageUrl) {
      return setError(
        hideMainImageUpload
          ? `请先在上方选择至少 ${MIN_ROUTE_HOLDS_FOR_MAIN_IMAGE} 个岩点并确认线路图片`
          : "请上传线路主图"
      );
    }
    if (hideMainImageUpload && !sourceImageUrl) {
      return setError("请先在上方选择岩点并确认线路图片");
    }
    if (!isEdit && puzzleSubmission && !(prefillImages?.holds?.length && prefillImages.holds.length >= 3)) {
      return setError("题目投稿需要至少 3 个已确认的岩点几何，请重新确认岩点选择");
    }
    save.mutate(submitModeRef.current);
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      {/* 主图：新建时设置；编辑时只读，换图请重新创建线路 */}
      <div>
        <label className="label">线路主图 *</label>
        {isEdit ? (
          <>
            <p className="text-xs text-ink-500">
              线路主图创建后不可修改。如需更换主图，请重新创建线路。
            </p>
            {imageUrl && (
              <div className="mt-2 inline-block max-w-full overflow-hidden rounded-xl border border-ink-200 bg-ink-100">
                <img
                  src={imageUrl}
                  alt="当前线路主图"
                  className="block h-auto w-auto max-h-[60vh] max-w-full"
                />
              </div>
            )}
          </>
        ) : hideMainImageUpload ? (
          <>
            {imageUrl ? (
              <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-3 text-xs text-emerald-800">
                线路图片已就绪。
              </div>
            ) : (
              <p className="mt-2 rounded-lg border border-dashed border-ink-300 bg-ink-50 px-3 py-4 text-center text-xs text-ink-500">
                请先在上方选择岩点并确认线路图片。
              </p>
            )}
          </>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <label className="btn cursor-pointer">
                {uploading ? "上传中…" : imageUrl ? "重新选择" : "选择图片"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/heic,image/heif"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onPickImage(f);
                  }}
                />
              </label>
              {imageUrl && <span className="text-xs text-ink-500">已就绪 ✓</span>}
            </div>
            {imageUrl && (
              <div className="mt-2 inline-block max-w-full overflow-hidden rounded-xl border border-ink-200 bg-ink-100">
                <img
                  src={imageUrl}
                  alt="主图预览"
                  className="block h-auto w-auto max-h-[60vh] max-w-full"
                />
              </div>
            )}
            {wallCheckPassed && imageUrl && reviewScore != null && (
              <p className="mt-2 text-xs text-emerald-800">
                已通过岩壁图校验（置信度约 {(reviewScore * 100).toFixed(0)}%）。
              </p>
            )}
          </>
        )}
      </div>

      {/* 城市 + 岩馆（题目投稿也要归属真实岩馆） */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {puzzleSubmission && (
          <p className="text-xs text-ink-600 md:col-span-2 -mb-1">
            投稿题目须选择城市与岩馆，题进入脑攀题库后可按场馆浏览。
          </p>
        )}
        {!isEdit && !puzzleSubmission && (
          <p className="text-xs text-ink-500 md:col-span-2 -mb-1">
            会记住你上次选择的城市与岩馆，下次打开此页将默认选中。
          </p>
        )}
        <div>
          <label className="label">城市 *</label>
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="input"
            required
          >
            <option value="">— 选择城市 —</option>
            {cities.data?.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">
            岩馆 *{" "}
            <Link to="/gyms/new" className="ml-2 text-ink-700 underline">
              + 岩馆管理
            </Link>
          </label>
          <select
            value={gymId}
            onChange={(e) => setGymId(e.target.value)}
            className="input"
            required
            disabled={!gyms.data || gyms.data.length === 0}
          >
            <option value="">
              {city ? "— 选择本市岩馆 —" : "— 先选城市 —"}
            </option>
            {gyms.data?.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {!hideMainImageUpload && (
        <div>
          <label className="label">线路标题（可选）</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="input"
            maxLength={128}
          />
        </div>
      )}

      {/* 难度 9 档 chip 单选 */}
      <div>
        <label className="label">难度 *</label>
        <DifficultyChips
          value={difficulty ? [difficulty] : []}
          onChange={(d) => setDifficulty(d.length ? d[d.length - 1] : null)}
          multiple={false}
        />
      </div>

      {!hideMainImageUpload && (
        <div>
          <label className="label">定线员（可选）</label>
          <input
            value={setter}
            onChange={(e) => setSetter(e.target.value)}
            className="input"
            maxLength={64}
            placeholder="自由文本，可填非站内用户名字"
          />
        </div>
      )}

      {/* 岩点颜色 10 色 chip */}
      <div>
        <label className="label">
          岩点颜色{hideMainImageUpload && !isEdit ? " *" : "（可选）"}
        </label>
        <ColorChips value={color} onChange={setColorFromUser} />
      </div>

      {/* 状态（编辑时可切换；新建固定为 active，不展示选项） */}
      {isEdit && (
        <div>
          <label className="label">状态</label>
          <div className="flex gap-2">
            {(["active", "retired"] as RouteStatus[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatus(s)}
                className={clsx("chip", status === s && "chip-active")}
              >
                {s === "active" ? "当前可攀" : "已下架 / 历史"}
              </button>
            ))}
          </div>
        </div>
      )}

      {!hideMainImageUpload && (
        <div>
          <label className="label">描述（可选；使用模板能让信息更清晰）</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="input min-h-[160px] font-mono text-sm"
            placeholder={DESCRIPTION_TEMPLATE}
            maxLength={4000}
          />
          {!description && (
            <button
              type="button"
              onClick={() => setDescription(DESCRIPTION_TEMPLATE)}
              className="mt-2 text-xs text-ink-500 underline hover:text-ink-900"
            >
              插入「介绍 / 难点 / Beta」模板
            </button>
          )}
        </div>
      )}

      {!isEdit && routeCreateQuotaBlocked && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
          今日新建线路额度已用完，无法提交新线路。
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {success && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700">
          {success}
        </div>
      )}

      {/* 底部操作栏（移动端 sticky） */}
      <div className="sticky bottom-0 -mx-4 flex items-center justify-between gap-2 border-t border-ink-200 bg-white px-4 py-3 safe-bottom md:static md:mx-0 md:border-0 md:bg-transparent md:px-0">
        <div>
          {isEdit && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm("确定删除此线路？此操作不可撤销")) remove.mutate();
              }}
              className="btn btn-danger"
            >
              删除线路
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => (cancelTo ? nav(cancelTo) : nav(-1))}
            className="btn"
          >
            取消
          </button>
          {canCreateAnother && (
            <button
              type="submit"
              onClick={() => {
                submitModeRef.current = "continue";
              }}
              disabled={
                save.isPending ||
                (!hideMainImageUpload && uploading) ||
                (!!routeCreateQuotaBlocked && !isEdit)
              }
              className="btn"
            >
              {save.isPending && submitModeRef.current === "continue" ? "保存中…" : "再传一条线"}
            </button>
          )}
          <button
            type="submit"
            onClick={() => {
              submitModeRef.current = "view";
            }}
            disabled={
              save.isPending ||
              (!hideMainImageUpload && uploading) ||
              (!!routeCreateQuotaBlocked && !isEdit)
            }
            className="btn btn-primary"
          >
            {save.isPending ? "提交中…" : isEdit ? "保存修改" : "创建线路"}
          </button>
        </div>
      </div>
    </form>
  );
}
