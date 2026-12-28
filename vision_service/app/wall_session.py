"""整图上传会话：异步整图 CLIP → 提交归一化裁切框 →（按规则）裁切图 CLIP → SAM 预热。

规格：与主站 RockSam 编辑器约定一致（归一化框、8s 等待整图 CLIP、30min 未裁切清理、
裁切面积 <50% 时整图通过后仍做二次 CLIP）。"""
from __future__ import annotations

import json
import os
import shutil
import threading
import time
import uuid
from io import BytesIO
from pathlib import Path
from typing import Any, Callable, Literal

import numpy as np
from fastapi import HTTPException, UploadFile
from PIL import Image, ImageOps
from pydantic import BaseModel, Field, model_validator

from app.concurrency_gate import acquire_heavy_slot

REPO = Path(__file__).resolve().parent.parent
WALL_SESSIONS_DIR = REPO / "data" / "wall_sessions"

WALL_SESSION_TTL_SEC = max(60, int(os.getenv("VISION_WALL_SESSION_TTL_SEC", "1800")))
WALL_CLIP_WAIT_SEC = max(1.0, float(os.getenv("VISION_WALL_CLIP_WAIT_SEC", "8")))
WALL_CROP_AREA_SECOND_CLIP = float(os.getenv("VISION_WALL_CROP_AREA_SECOND_CLIP", "0.5"))
WALL_SESSION_MAX_BYTES = max(
    1_000_000, int(os.getenv("VISION_WALL_SESSION_MAX_BYTES", str(8 * 1024 * 1024)))
)
WALL_THUMB_MAX = max(256, int(os.getenv("VISION_WALL_THUMB_MAX", "720")))
WALL_THUMB_QUALITY = int(os.getenv("VISION_WALL_THUMB_QUALITY", "80"))

# finalize 后的"已校验上传凭证"窗口：
# 主站 backend 在 /uploads/image 收到前端透传的 session_id 时，会调
# /wall_session/{id}/verify-finalized 检查"该 session 是否最近完成过完整 CLIP
# 校验"。验证通过即可跳过重复 CLIP，直接落盘。
# - VERIFY_TTL：finalize 后的可消费窗口，超过即拒绝（默认 5 分钟，覆盖用户从
#   点确认裁切到点确认主图的间隔）。
# - VERIFY_MAX：单 session 最多被消费的次数；当前 onConfirmMain 上传 2 张图
#   （source + highlight）刚好 2 次，留 1 次余量给重试。
WALL_SESSION_VERIFY_TTL_SEC = max(
    30, int(os.getenv("VISION_WALL_SESSION_VERIFY_TTL_SEC", "300"))
)
WALL_SESSION_VERIFY_MAX = max(
    1, int(os.getenv("VISION_WALL_SESSION_VERIFY_MAX", "3"))
)

GUARD_MODE = os.getenv("VISION_WALL_SESSION_GUARD", "on").lower() not in {
    "0",
    "false",
    "no",
    "off",
}

_GUARD_HEADER = "x-image-guard-enabled"


def resolve_guard_enabled(override: bool | None) -> bool:
    """Env master switch AND optional per-request override from main site proxy."""
    if not GUARD_MODE:
        return False
    if override is None:
        return True
    return override


def guard_enabled_from_header(raw: str | None) -> bool | None:
    v = (raw or "").strip().lower()
    if v in {"0", "false", "no", "off"}:
        return False
    if v in {"1", "true", "yes", "on"}:
        return True
    return None

_ALLOWED_SUFFIX = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}

_MSG_LOW_SCORE = (
    "检测到图片不太像攀岩岩壁主体（可能只是风景、人像或远景）。"
    "请换一张更清晰、主体为岩壁的线路照片。"
)
_MSG_CLIP_UNAVAILABLE = "暂时无法校验图片内容（视觉服务繁忙或不可用），请稍后重试。"
_MSG_FULL_CLIP_TIMEOUT = "整图识别仍在进行或已超时，请稍后重试。"
_MSG_SESSION_EXPIRED = "会话已过期，请重新上传图片。"

FinalizeFn = Callable[[np.ndarray, str], dict]

_finalize_fn: FinalizeFn | None = None


def register_wall_session_finalize(fn: FinalizeFn) -> None:
    global _finalize_fn
    _finalize_fn = fn


def _env_float(name: str, default: float) -> float:
    raw = (os.getenv(name) or "").strip()
    if not raw:
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def approve_threshold() -> float:
    v = _env_float("VISION_WALL_APPROVE_THRESHOLD", -1.0)
    if v >= 0.0:
        return v
    from rocksam.vision_clip import classifier as _vision_clip

    return float(_vision_clip.threshold)


def _to_image_rgb(img: Image.Image, max_side: int | None) -> np.ndarray:
    if img.mode != "RGB":
        img = img.convert("RGB")
    if max_side is not None:
        w, h = img.size
        m = max(w, h)
        if m > max_side:
            scale = max_side / m
            img = img.resize((int(w * scale), int(h * scale)), Image.LANCZOS)
    return np.asarray(img, dtype=np.uint8)


def _thumb_webp_bytes(pil: Image.Image) -> bytes:
    t = pil.copy()
    t.thumbnail((WALL_THUMB_MAX, WALL_THUMB_MAX))
    buf = BytesIO()
    t.save(buf, format="WEBP", quality=WALL_THUMB_QUALITY)
    return buf.getvalue()


class PixelRectIn(BaseModel):
    x: float
    y: float
    width: float
    height: float


class ClientMediaIn(BaseModel):
    w: int = Field(..., ge=1, le=65536)
    h: int = Field(..., ge=1, le=65536)


class WallSessionCropIn(BaseModel):
    """归一化裁切框 [0,1]；可选 `crop_area_ratio`（与 react-easy-crop 百分比一致，含缩放）与像素对齐。"""

    x1: float
    y1: float
    x2: float
    y2: float
    crop_area_ratio: float | None = Field(
        default=None,
        description="取景框占整图面积比 (0,1]，来自 (width_pct/100)*(height_pct/100)",
    )
    pixel_crop: PixelRectIn | None = None
    client_media: ClientMediaIn | None = None

    @model_validator(mode="after")
    def _validate_box(self) -> WallSessionCropIn:
        for name, v in (
            ("x1", self.x1),
            ("y1", self.y1),
            ("x2", self.x2),
            ("y2", self.y2),
        ):
            if v != v or v < 0.0 or v > 1.0:  # NaN
                raise ValueError(f"{name} must be in [0,1]")
        if self.x2 <= self.x1 or self.y2 <= self.y1:
            raise ValueError("norm crop must have x1<x2 and y1<y2")
        if self.crop_area_ratio is not None:
            r = float(self.crop_area_ratio)
            if r != r or r <= 0.0 or r > 1.0:
                raise ValueError("crop_area_ratio must be in (0,1]")
        if (self.pixel_crop is None) ^ (self.client_media is None):
            raise ValueError("pixel_crop and client_media must be both set or both omitted")
        return self


# 兼容旧名
NormCropIn = WallSessionCropIn


FullState = Literal["pending", "passed", "rejected", "service_error"]


class WallSession:
    __slots__ = (
        "session_id",
        "created_at",
        "dir",
        "canonical_path",
        "width",
        "height",
        "guard_enabled",
        "lock",
        "full_state",
        "full_score",
        "full_elapsed_ms",
        "full_error",
        "full_done",
        "finalized_at",
        "verify_count",
    )

    def __init__(
        self,
        session_id: str,
        created_at: float,
        dir: Path,
        canonical_path: Path,
        width: int,
        height: int,
        *,
        guard_enabled: bool,
    ) -> None:
        self.session_id = session_id
        self.created_at = created_at
        self.dir = dir
        self.canonical_path = canonical_path
        self.width = width
        self.height = height
        self.guard_enabled = guard_enabled
        self.lock = threading.Lock()
        self.full_state: FullState = "pending"
        self.full_score: float | None = None
        self.full_elapsed_ms: int | None = None
        self.full_error: str | None = None
        self.full_done = threading.Event()
        # apply_wall_session_crop 成功后会被设置；表示该 session 通过了完整 CLIP
        # 校验流程，可在 VERIFY_TTL 窗口内最多被消费 VERIFY_MAX 次。
        self.finalized_at: float | None = None
        self.verify_count: int = 0

    def set_full_result(
        self,
        state: FullState,
        score: float | None,
        elapsed_ms: int | None,
        err: str | None,
    ) -> None:
        with self.lock:
            self.full_state = state
            self.full_score = score
            self.full_elapsed_ms = elapsed_ms
            self.full_error = err
        self.full_done.set()


_sessions: dict[str, WallSession] = {}
_sessions_lock = threading.Lock()


def _rmtree_quiet(path: Path) -> None:
    try:
        if path.exists():
            shutil.rmtree(path, ignore_errors=True)
    except OSError:
        pass


def _is_session_dead(sess: WallSession, now: float) -> bool:
    """两套 TTL：未 finalize 的按 `WALL_SESSION_TTL_SEC`；finalize 后按更短的
    `WALL_SESSION_VERIFY_TTL_SEC`，避免长期保留可被消费的"已校验"凭证。"""
    finalized_at = sess.finalized_at
    if finalized_at is None:
        return now - sess.created_at > WALL_SESSION_TTL_SEC
    return now - finalized_at > WALL_SESSION_VERIFY_TTL_SEC


def sweep_expired_wall_sessions() -> int:
    """删除超时未消费（未成功完成裁切落盘）/超过 verify 窗口的会话目录与内存项。"""
    now = time.time()
    removed = 0
    with _sessions_lock:
        dead: list[str] = []
        for sid, sess in list(_sessions.items()):
            if not _is_session_dead(sess, now):
                continue
            dead.append(sid)
        for sid in dead:
            sess = _sessions.pop(sid, None)
            if sess:
                _rmtree_quiet(sess.dir)
            removed += 1
    # 孤儿目录（进程重启后）。重启后内存里没有任何 finalized 状态，磁盘元数据
    # 也不再恢复（finalized 凭证短窗口，进程崩溃后就当作过期）。
    try:
        WALL_SESSIONS_DIR.mkdir(parents=True, exist_ok=True)
        for child in WALL_SESSIONS_DIR.iterdir():
            if not child.is_dir():
                continue
            meta = child / "meta.json"
            if not meta.exists():
                continue
            try:
                data = json.loads(meta.read_text(encoding="utf-8"))
                created = float(data.get("created_at", 0))
            except (OSError, ValueError, TypeError):
                continue
            if now - created <= WALL_SESSION_TTL_SEC:
                continue
            if child.name in _sessions:
                continue
            _rmtree_quiet(child)
            removed += 1
    except OSError:
        pass
    return removed


def verify_and_consume_finalized(session_id: str) -> dict[str, Any]:
    """供主站 backend 调用：原子地校验 session 是否已 finalize 且仍在可消费窗口内，
    并把 verify_count +1（达到上限或过期则立即从内存中清理）。

    返回 ``{"verified": True}`` 表示该 session 之前已通过完整 CLIP 校验流程，
    主站可放心跳过 /uploads/image 中的重复 CLIP；否则返回 ``{"verified": False, "reason": ...}``。
    """
    now = time.time()
    with _sessions_lock:
        sess = _sessions.get(session_id)
        if sess is None:
            return {"verified": False, "reason": "unknown_or_expired"}
        if sess.finalized_at is None:
            return {"verified": False, "reason": "not_finalized"}
        if now - sess.finalized_at > WALL_SESSION_VERIFY_TTL_SEC:
            popped = _sessions.pop(session_id, None)
            if popped is not None:
                _rmtree_quiet(popped.dir)
            return {"verified": False, "reason": "verify_window_expired"}
        if sess.verify_count >= WALL_SESSION_VERIFY_MAX:
            popped = _sessions.pop(session_id, None)
            if popped is not None:
                _rmtree_quiet(popped.dir)
            return {"verified": False, "reason": "verify_quota_exhausted"}
        sess.verify_count += 1
        used = sess.verify_count
        remaining = max(0, WALL_SESSION_VERIFY_MAX - used)
        # 达上限即立即回收，避免被反复嗅探/复用
        if remaining == 0:
            popped = _sessions.pop(session_id, None)
            if popped is not None:
                _rmtree_quiet(popped.dir)
    return {
        "verified": True,
        "verify_count": used,
        "verify_max": WALL_SESSION_VERIFY_MAX,
        "verify_remaining": remaining,
        "verify_window_sec": WALL_SESSION_VERIFY_TTL_SEC,
    }


def _full_clip_worker(session_id: str) -> None:
    from rocksam.vision_clip import classifier as _vision_clip

    with _sessions_lock:
        sess = _sessions.get(session_id)
    if sess is None:
        return
    if not sess.guard_enabled:
        sess.set_full_result("passed", None, None, None)
        return
    try:
        with Image.open(sess.canonical_path) as img0:
            img0.load()
            pil = ImageOps.exif_transpose(img0).convert("RGB")
        thumb_bytes = _thumb_webp_bytes(pil)
        t0 = time.monotonic()
        with acquire_heavy_slot("wall_session_full_clip"):
            result = _vision_clip.score(thumb_bytes)
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        thr = approve_threshold()
        passed = bool(result.score >= thr)
        sess.set_full_result(
            "passed" if passed else "rejected",
            float(result.score),
            elapsed_ms,
            None,
        )
    except HTTPException as exc:
        sess.set_full_result("service_error", None, None, str(exc.detail))
    except RuntimeError as exc:
        sess.set_full_result("service_error", None, None, str(exc))
    except Exception as exc:  # noqa: BLE001
        sess.set_full_result("service_error", None, None, repr(exc))


def start_wall_session(
    file: UploadFile,
    raw: bytes,
    *,
    guard_override: bool | None = None,
) -> dict[str, Any]:
    if len(raw) > WALL_SESSION_MAX_BYTES:
        raise HTTPException(413, "file too large")
    if not raw:
        raise HTTPException(400, "empty file")
    suffix = Path(file.filename or "upload").suffix.lower()
    if suffix not in _ALLOWED_SUFFIX:
        suffix = ".jpg"
    session_id = uuid.uuid4().hex
    created = time.time()
    WALL_SESSIONS_DIR.mkdir(parents=True, exist_ok=True)
    sdir = WALL_SESSIONS_DIR / session_id
    sdir.mkdir(parents=False, exist_ok=False)
    canonical = sdir / "full.webp"
    try:
        img = Image.open(BytesIO(raw))
        img.load()
        pil = ImageOps.exif_transpose(img).convert("RGB")
        w, h = pil.size
        pil.save(canonical, format="WEBP", quality=92)
        (sdir / "meta.json").write_text(
            json.dumps({"created_at": created, "width": w, "height": h}),
            encoding="utf-8",
        )
    except Exception as exc:  # noqa: BLE001
        _rmtree_quiet(sdir)
        raise HTTPException(400, f"invalid image: {exc!r}") from exc

    guard_enabled = resolve_guard_enabled(guard_override)
    sess = WallSession(
        session_id, created, sdir, canonical, w, h, guard_enabled=guard_enabled
    )
    with _sessions_lock:
        _sessions[session_id] = sess
    if guard_enabled:
        threading.Thread(
            target=_full_clip_worker,
            args=(session_id,),
            name=f"wall-clip-{session_id[:8]}",
            daemon=True,
        ).start()
    else:
        sess.set_full_result("passed", None, None, None)
    return {
        "session_id": session_id,
        "width": w,
        "height": h,
        "guard_enabled": guard_enabled,
        "full_clip": "pending" if guard_enabled else "passed",
    }


def wall_session_status(session_id: str) -> dict[str, Any]:
    with _sessions_lock:
        sess = _sessions.get(session_id)
    if sess is None:
        raise HTTPException(404, "unknown session")
    if time.time() - sess.created_at > WALL_SESSION_TTL_SEC:
        raise HTTPException(410, _MSG_SESSION_EXPIRED)
    with sess.lock:
        return {
            "session_id": session_id,
            "width": sess.width,
            "height": sess.height,
            "guard_enabled": sess.guard_enabled,
            "full_clip": sess.full_state,
            "score": sess.full_score,
            "elapsed_ms": sess.full_elapsed_ms,
            "error": sess.full_error,
        }


def _wait_full_clip(sess: WallSession, deadline: float) -> None:
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise HTTPException(503, _MSG_FULL_CLIP_TIMEOUT)
    if not sess.full_done.wait(timeout=remaining):
        raise HTTPException(503, _MSG_FULL_CLIP_TIMEOUT)


def _clip_crop_thumb(pil_crop: Image.Image) -> tuple[float, int]:
    from rocksam.vision_clip import classifier as _vision_clip

    thumb_bytes = _thumb_webp_bytes(pil_crop)
    t0 = time.monotonic()
    with acquire_heavy_slot("wall_session_crop_clip"):
        result = _vision_clip.score(thumb_bytes)
    elapsed_ms = int((time.monotonic() - t0) * 1000)
    return float(result.score), elapsed_ms


def _crop_pixels_from_norm(x1n: float, y1n: float, x2n: float, y2n: float, W: int, H: int) -> tuple[int, int, int, int]:
    x1 = max(0, min(W - 1, int(round(x1n * W))))
    y1 = max(0, min(H - 1, int(round(y1n * H))))
    x2 = max(x1 + 1, min(W, int(round(x2n * W))))
    y2 = max(y1 + 1, min(H, int(round(y2n * H))))
    return x1, y1, x2, y2


def _crop_pixels_from_body(body: WallSessionCropIn, W: int, H: int) -> tuple[int, int, int, int]:
    """优先用客户端像素框按比例映射到 canonical 尺寸（缓解解码/舍入与缩放语义差异）。"""
    if body.pixel_crop is not None and body.client_media is not None:
        cw = float(body.client_media.w)
        ch = float(body.client_media.h)
        pr = body.pixel_crop
        if cw > 0 and ch > 0 and pr.width > 0 and pr.height > 0:
            x1 = int(round(float(pr.x) * W / cw))
            y1 = int(round(float(pr.y) * H / ch))
            x2 = int(round((float(pr.x) + float(pr.width)) * W / cw))
            y2 = int(round((float(pr.y) + float(pr.height)) * H / ch))
            x1 = max(0, min(W - 1, x1))
            y1 = max(0, min(H - 1, y1))
            x2 = max(x1 + 1, min(W, x2))
            y2 = max(y1 + 1, min(H, y2))
            if x2 - x1 >= 4 and y2 - y1 >= 4:
                return x1, y1, x2, y2
    return _crop_pixels_from_norm(body.x1, body.y1, body.x2, body.y2, W, H)


def _geometric_area_ratio(x1: int, y1: int, x2: int, y2: int, W: int, H: int) -> float:
    return max(0.0, float(x2 - x1) / float(W)) * max(0.0, float(y2 - y1) / float(H))


def apply_wall_session_crop(
    session_id: str,
    body: WallSessionCropIn,
    url_base: str,
    max_side: int,
) -> dict[str, Any]:
    global _finalize_fn
    if _finalize_fn is None:
        raise HTTPException(500, "wall session finalize not registered")

    deadline = time.monotonic() + WALL_CLIP_WAIT_SEC
    with _sessions_lock:
        sess = _sessions.get(session_id)
    if sess is None:
        raise HTTPException(404, "unknown session")
    if time.time() - sess.created_at > WALL_SESSION_TTL_SEC:
        with _sessions_lock:
            _sessions.pop(session_id, None)
        _rmtree_quiet(sess.dir)
        raise HTTPException(410, _MSG_SESSION_EXPIRED)

    _wait_full_clip(sess, deadline)

    with sess.lock:
        full_state = sess.full_state
        full_score = sess.full_score

    if full_state == "service_error":
        raise HTTPException(503, _MSG_CLIP_UNAVAILABLE)

    thr = approve_threshold()

    with Image.open(sess.canonical_path) as img0:
        img0.load()
        pil = ImageOps.exif_transpose(img0).convert("RGB")
        W, H = pil.size
        if W != sess.width or H != sess.height:
            raise HTTPException(500, "session image dimension mismatch")

        x1, y1, x2, y2 = _crop_pixels_from_body(body, W, H)
        if x2 - x1 < 4 or y2 - y1 < 4:
            raise HTTPException(400, "crop too small")
        cropped = pil.crop((x1, y1, x2, y2))

    geom_area = _geometric_area_ratio(x1, y1, x2, y2, W, H)
    if body.crop_area_ratio is not None:
        lib_area = max(0.0, min(1.0, float(body.crop_area_ratio)))
        # 与「缩放后取景」一致用库侧面积比；与几何裁切取 min，避免漏判小取景
        area_for_second_clip = min(lib_area, geom_area)
    else:
        lib_area = None
        area_for_second_clip = geom_area

    need_second_clip = False
    if not sess.guard_enabled:
        need_second_clip = False
    elif full_state == "rejected":
        need_second_clip = True
    elif full_state == "passed":
        need_second_clip = area_for_second_clip < WALL_CROP_AREA_SECOND_CLIP
    elif full_state == "pending":
        raise HTTPException(503, _MSG_FULL_CLIP_TIMEOUT)
    else:
        raise HTTPException(503, _MSG_CLIP_UNAVAILABLE)

    if need_second_clip:
        try:
            score, _elapsed = _clip_crop_thumb(cropped)
        except RuntimeError:
            raise HTTPException(503, _MSG_CLIP_UNAVAILABLE) from None
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(503, _MSG_CLIP_UNAVAILABLE) from exc
        if score < thr:
            raise HTTPException(422, _MSG_LOW_SCORE)

    image = _to_image_rgb(cropped, max_side)
    out = _finalize_fn(image, url_base)
    # 不再立即删除 session：保留一个 finalize 标记，让主站 backend 在用户随后点
    # 「确认岩点选择（上传主图）」时，能用 session_id 验证该 wall_session 之前
    # 已通过完整 CLIP 校验，从而跳过 /uploads/image 中重复的 CLIP 评分。
    # 磁盘上的整图原本就只用于 wall_session 自身的 CLIP，验证不再需要它，先回收。
    _rmtree_quiet(sess.dir)
    finalized_at = time.time()
    with sess.lock:
        sess.finalized_at = finalized_at

    out["wall_session"] = {
        "full_clip_passed": full_state == "passed",
        "full_score": full_score,
        "second_clip_ran": need_second_clip,
        "crop_area_ratio": round(geom_area, 6),
        "crop_area_ratio_lib": None if lib_area is None else round(lib_area, 6),
        "crop_area_ratio_gate": round(area_for_second_clip, 6),
        "verify_window_sec": WALL_SESSION_VERIFY_TTL_SEC,
        "verify_max": WALL_SESSION_VERIFY_MAX,
    }
    return out
