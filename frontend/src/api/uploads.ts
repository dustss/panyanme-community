import { api } from "./client";

export interface UploadImageResult {
  url: string;
  /** 列表页缩略图（≤720px JPEG）。后端通过岩壁校验后返回；低分或未通过校验不会落盘。 */
  thumb_url?: string;
  /** `IMAGE_GUARD_MODE=on` 且服务端校验成功时为 true；`off` 时为 false（仅跳过校验）。 */
  review_passed?: boolean;
  /** 主图本次的"校验来源"：`clip` 调了视觉模型；`wall_session` 凭裁切阶段已校验凭证跳过；`off` 服务端关闭校验 */
  review_via?: "clip" | "wall_session" | "off";
  /** 视觉评分（0–1）；未启用或未返回时为 null */
  review_score?: number | null;
  model_version?: string | null;
}

export interface UploadImageOptions {
  /**
   * 来自 vision_service `/wall_session/{id}/crop` 的 session_id。
   * 主站 backend 会向 vision_service 验证该 session 是否已通过完整 CLIP 校验
   * 且在可消费窗口/次数内，验证通过即跳过 /uploads/image 的重复 CLIP，
   * 显著缩短"确认岩点选择（上传主图）"按钮的耗时与命中限流风险。
   */
  wallSessionId?: string | null;
}

export interface CheckWallImageResult {
  passed: boolean;
  /** 服务端是否启用了岩壁校验；`off` 时为 false，前端直接放行 */
  guard_enabled: boolean;
  /** 评分 0–1；未启用时为 null */
  score: number | null;
  model_version: string | null;
  threshold: number;
  /** 评分耗时（ms）；未启用时为 0 */
  elapsed_ms: number;
}

/**
 * 仅做岩壁判别，不落盘。前端在「岩壁图」上传后立即调用，
 * 校验通过才允许进入岩点高亮编辑。
 */
export async function checkWallImage(file: File): Promise<CheckWallImageResult> {
  const fd = new FormData();
  fd.append("file", file);
  const r = await api.post<CheckWallImageResult>("/uploads/check-wall", fd, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return r.data;
}

export async function uploadImage(
  file: File,
  options?: UploadImageOptions
): Promise<UploadImageResult> {
  const fd = new FormData();
  fd.append("file", file);
  const sid = options?.wallSessionId?.trim();
  if (sid) fd.append("wall_session_id", sid);
  const r = await api.post<UploadImageResult>("/uploads/image", fd, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return r.data;
}
