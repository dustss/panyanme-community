"""indoorclimbing_web 自带的本地视觉服务（FastAPI）。

本服务把原 rock_sam 项目的两个能力直接落到主站仓库内，部署时与主站后端独立成一个进程：

* ``POST /api/v1/wall_session`` + ``GET .../wall_session/{id}/status`` + ``POST .../wall_session/{id}/crop``
  → 整图上传会话（整图 CLIP + 归一化裁切 + SAM）；前端 ``frontend/src/api/rocksam.ts`` 与 ``RockSamImageEditor`` 消费。

* ``POST /api/v1/upload`` + ``POST /api/v1/click`` + ``POST /api/v1/reset_selection``
  + ``GET /api/v1/image/{name}`` + ``GET /api/v1/highlight/{name}``
  + ``GET /api/v1/prepare_status/{name}`` + ``POST /api/v1/prepare``
  → 与原 rock_sam ``/api/v1/*`` 协议**完全一致**（直传裁切图时的兼容路径）。

* ``POST /api/v1/vision/climbing-wall-score``
  → CLIP zero-shot 「是否岩壁」评分；主站 ``backend/app/vision_client.py`` 直接消费。

* ``GET /api/health``
  → 运维健康检查；返回 SAM/CLIP 加载状态、模型版本、缓存与限流配置等。

启动方式（本地）::

    cd vision_service
    python -m venv .venv && source .venv/bin/activate
    pip install -r requirements.txt
    bash scripts/download_models.sh           # 下载 mobile_sam.pt 到 ./models
    uvicorn app.server:app --host 127.0.0.1 --port 8010 --reload

设计取舍：

- **不**包含原 rock_sam 的对外网页（首页、教学示例、admin 后台、合作方密钥管理 UI）；
  本服务定位为主站的内部视觉后端，只暴露 API。
- **保留** partner key 鉴权能力；本地默认无 key，等同放行；如未来反代到公网或多租户需要，
  设环境变量 ``VISION_API_KEYS_JSON``（同 rock_sam 的 ROCKSAM_PARTNER_KEYS_JSON 格式）即可启用。
- 默认 SAM 模型为 ``vit_t`` (Mobile-SAM)：~40MB / CPU ~0.3s，适合主站 e2-medium 同机共存；
  可通过 ``VISION_MODEL_TYPE`` 切回 ``vit_b``/``vit_h``（需自备权重）。
"""
from __future__ import annotations

import io
import json
import logging
import os
import re
import sys
import threading
import time
import traceback
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import quote

import numpy as np
from fastapi import APIRouter, Depends, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from PIL import Image
from pydantic import BaseModel

# ---------------------------------------------------------------------------
# 路径与导入：使本目录可独立运行（无需 PYTHONPATH 配置）
# ---------------------------------------------------------------------------
REPO = Path(__file__).resolve().parent.parent
if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))

from rocksam.io import load_image_rgb  # noqa: E402
from rocksam.segment import SAM_CHECKPOINTS, SamConfig, SamInteractiveSegmenter  # noqa: E402
from rocksam.vision_clip import classifier as _vision_clip  # noqa: E402

from app import wall_session  # noqa: E402
from app.concurrency_gate import acquire_heavy_slot, heavy_gate_status  # noqa: E402

log = logging.getLogger("vision_service")

# ---------------------------------------------------------------------------
# 配置（环境变量；本服务专属前缀 VISION_*；保留对原 ROCKSAM_* 的兼容回退）
# ---------------------------------------------------------------------------

def _env(name: str, *fallbacks: str, default: str = "") -> str:
    """读取环境变量；按 name 后跟 fallbacks 依次取首个非空值。"""
    for k in (name, *fallbacks):
        v = os.getenv(k)
        if v is not None and v.strip():
            return v.strip()
    return default


def _env_int(name: str, *fallbacks: str, default: int) -> int:
    raw = _env(name, *fallbacks, default="")
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _env_float(name: str, *fallbacks: str, default: float) -> float:
    raw = _env(name, *fallbacks, default="")
    if not raw:
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def _env_bool(name: str, *fallbacks: str, default: bool) -> bool:
    raw = _env(name, *fallbacks, default="").lower()
    if not raw:
        return default
    return raw not in {"0", "false", "no", "off"}


IMAGES_DIR = REPO / "data" / "images"
MAX_SIDE = _env_int("VISION_MAX_SIDE", "ROCKSAM_MAX_SIDE", default=1536)
PRELOAD_MODEL = _env_bool("VISION_PRELOAD_SAM", "ROCKSAM_PRELOAD_MODEL", default=True)
VISION_PRELOAD = _env_bool("VISION_PRELOAD_CLIP", "ROCKSAM_VISION_PRELOAD", default=True)
CLICK_PREPARE_WAIT_MS = max(
    0, _env_int("VISION_CLICK_PREPARE_WAIT_MS", "ROCKSAM_CLICK_PREPARE_WAIT_MS", default=6000)
)
UPLOAD_RATE_LIMIT_SEC = _env_float("VISION_UPLOAD_RATE_LIMIT_SEC", default=0.0)
UPLOAD_IMAGE_TTL_SEC = max(
    0,
    _env_int(
        "VISION_UPLOAD_IMAGE_TTL_SEC",
        "ROCKSAM_UPLOAD_IMAGE_TTL_SEC",
        default=6 * 60 * 60,
    ),
)
MASK_CACHE_TTL_SEC = max(
    0,
    _env_int(
        "VISION_MASK_CACHE_TTL_SEC", "ROCKSAM_MASK_CACHE_TTL_SEC", default=24 * 60 * 60
    ),
)
CLEANUP_INTERVAL_SEC = max(
    60,
    _env_int(
        "VISION_CLEANUP_INTERVAL_SEC", "ROCKSAM_CLEANUP_INTERVAL_SEC", default=1800
    ),
)
MAX_CACHED_IMAGES = max(
    1, _env_int("VISION_MAX_CACHED_IMAGES", "ROCKSAM_MAX_CACHED_IMAGES", default=3)
)
VISION_MAX_BYTES = max(
    256 * 1024,
    _env_int(
        "VISION_CLIP_MAX_BYTES", "ROCKSAM_VISION_MAX_BYTES", default=4 * 1024 * 1024
    ),
)
VISION_RATE_LIMIT_SEC = max(
    0.0,
    _env_float(
        "VISION_CLIP_RATE_LIMIT_SEC", "ROCKSAM_VISION_RATE_LIMIT_SEC", default=0.0
    ),
)

# CORS：逗号分隔；"*" 表示放行任意来源（不发 cookie）
CORS_ORIGINS = _env("VISION_CORS_ORIGINS", "ROCKSAM_CORS_ORIGINS", default="")

# OpenAPI 开关
ENABLE_DOCS = _env_bool("VISION_ENABLE_DOCS", "ROCKSAM_ENABLE_DOCS", default=True)

# Partner Key 鉴权（与原 rock_sam 一致；缺省不启用）
_PARTNER_KEYS_JSON = _env("VISION_API_KEYS_JSON", "ROCKSAM_PARTNER_KEYS_JSON")
_LEGACY_API_KEY = _env("VISION_API_KEY", "ROCKSAM_API_KEY")

_PARTNER_ID_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$")


def _parse_partner_dict(item: Any, index: int | str) -> dict[str, Any]:
    if not isinstance(item, dict):
        raise RuntimeError(f"partner key item [{index}] must be a JSON object")
    key = str(item.get("key") or "").strip()
    partner_id = str(item.get("partner_id") or "").strip().lower()
    name = str(item.get("name") or "").strip()
    if not key:
        raise RuntimeError(f"partner key item [{index}].key is required")
    if not partner_id or not _PARTNER_ID_RE.match(partner_id):
        raise RuntimeError(
            f"partner key item [{index}].partner_id must be a lowercase slug [a-z0-9-]"
        )
    if not name:
        raise RuntimeError(f"partner key item [{index}].name is required")
    origins_raw = item.get("allowed_origins")
    allowed_origins: list[str] = []
    if origins_raw is not None:
        if not isinstance(origins_raw, list):
            raise RuntimeError(
                f"partner key item [{index}].allowed_origins must be an array"
            )
        allowed_origins = [
            str(o).strip().rstrip("/") for o in origins_raw if str(o).strip()
        ]
    return {
        "id": str(uuid.uuid4()),
        "key": key,
        "partner_id": partner_id,
        "name": name,
        "allowed_origins": allowed_origins,
    }


def _load_partner_keys() -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    if _PARTNER_KEYS_JSON:
        try:
            data = json.loads(_PARTNER_KEYS_JSON)
        except json.JSONDecodeError as exc:
            raise RuntimeError(
                f"VISION_API_KEYS_JSON is not valid JSON: {exc}"
            ) from exc
        if not isinstance(data, list):
            raise RuntimeError("VISION_API_KEYS_JSON must be a JSON array")
        for i, item in enumerate(data):
            rec = _parse_partner_dict(item, i)
            out[rec["key"]] = rec
    if _LEGACY_API_KEY:
        if _LEGACY_API_KEY in out:
            raise RuntimeError(
                "VISION_API_KEY duplicates a key already listed in VISION_API_KEYS_JSON"
            )
        out[_LEGACY_API_KEY] = {
            "id": str(uuid.uuid4()),
            "key": _LEGACY_API_KEY,
            "partner_id": "default",
            "name": "legacy VISION_API_KEY",
            "allowed_origins": [],
        }
    return out


PARTNER_BY_SECRET: dict[str, dict[str, Any]] = _load_partner_keys()
_ALLOWED_IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}


# ---------------------------------------------------------------------------
# SAM 配置 / 单例
# ---------------------------------------------------------------------------

def _resolve_model_type() -> str:
    requested = _env("VISION_MODEL_TYPE", "ROCKSAM_MODEL_TYPE")
    if requested:
        return requested
    for candidate in ("vit_t", "vit_b", "vit_l", "vit_h"):
        ckpt = REPO / "models" / SAM_CHECKPOINTS[candidate]
        if ckpt.exists():
            return candidate
    return "vit_t"


_sam_config = SamConfig(
    model_type=_resolve_model_type(),
    checkpoint_dir=REPO / "models",
    cache_dir=REPO / "outputs" / "masks_cache",
)
_segmenter = SamInteractiveSegmenter(
    _sam_config,
    min_area_px=120,
    max_area_frac=0.22,
    max_cached_predictors=MAX_CACHED_IMAGES,
)
_lock = threading.Lock()  # SAM predictor 非线程安全：所有推理串行
_state_lock = threading.Lock()
_model_ready = threading.Event()
_model_error: str | None = None

_image_cache: dict[str, np.ndarray] = {}
_prepared: set[str] = set()
_prepare_events: dict[str, threading.Event] = {}
_prepare_errors: dict[str, str] = {}
_selected_masks: dict[str, list[np.ndarray]] = {}
_upload_limit_lock = threading.Lock()
_last_upload_ts_by_client: dict[str, float] = {}
_vision_limit_lock = threading.Lock()
_last_vision_ts_by_partner: dict[str, float] = {}


# ---------------------------------------------------------------------------
# 工具：客户端识别 / 限流
# ---------------------------------------------------------------------------

def _client_identity(request: Request) -> str:
    forwarded = (request.headers.get("x-forwarded-for") or "").strip()
    if forwarded:
        return forwarded.split(",")[0].strip() or "unknown"
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def _enforce_upload_rate_limit(request: Request) -> None:
    if UPLOAD_RATE_LIMIT_SEC <= 0:
        return
    client = _client_identity(request)
    now = time.monotonic()
    with _upload_limit_lock:
        cutoff = now - 300.0
        for k in [k for k, ts in _last_upload_ts_by_client.items() if ts < cutoff]:
            _last_upload_ts_by_client.pop(k, None)
        last = _last_upload_ts_by_client.get(client)
        if last is not None and now - last < UPLOAD_RATE_LIMIT_SEC:
            retry_after = UPLOAD_RATE_LIMIT_SEC - (now - last)
            raise HTTPException(
                429,
                f"视觉识别服务正在处理上一张图片，请 {retry_after:.1f} 秒后重试。",
                headers={"Retry-After": f"{max(1, int(retry_after + 0.999))}"},
            )
        _last_upload_ts_by_client[client] = now


def _enforce_vision_rate_limit(request: Request) -> None:
    if VISION_RATE_LIMIT_SEC <= 0:
        return
    partner = getattr(request.state, "partner_id", "anon")
    client = _client_identity(request)
    bucket = f"{partner}:{client}"
    now = time.monotonic()
    with _vision_limit_lock:
        cutoff = now - 300.0
        for k in [k for k, ts in _last_vision_ts_by_partner.items() if ts < cutoff]:
            _last_vision_ts_by_partner.pop(k, None)
        last = _last_vision_ts_by_partner.get(bucket)
        if last is not None and now - last < VISION_RATE_LIMIT_SEC:
            retry_after = VISION_RATE_LIMIT_SEC - (now - last)
            raise HTTPException(
                429,
                f"视觉识别服务正在排队，请 {retry_after:.1f} 秒后重试。",
                headers={"Retry-After": f"{max(1, int(retry_after + 0.999))}"},
            )
        _last_vision_ts_by_partner[bucket] = now


# ---------------------------------------------------------------------------
# 图像缓存 / 准备 / 清理
# ---------------------------------------------------------------------------

def _drop_image_state(name: str) -> None:
    with _state_lock:
        _image_cache.pop(name, None)
        _prepared.discard(name)
        _prepare_events.pop(name, None)
        _prepare_errors.pop(name, None)
        _selected_masks.pop(name, None)


def _expired(path: Path, now: float, ttl_sec: int) -> bool:
    if ttl_sec <= 0:
        return False
    try:
        return now - path.stat().st_mtime > ttl_sec
    except OSError:
        return False


def _put_image(name: str, image: np.ndarray) -> None:
    with _state_lock:
        if name in _image_cache:
            del _image_cache[name]
        _image_cache[name] = image
        while len(_image_cache) > MAX_CACHED_IMAGES:
            oldest = next(iter(_image_cache))
            del _image_cache[oldest]
            _prepared.discard(oldest)
            _prepare_events.pop(oldest, None)
            _prepare_errors.pop(oldest, None)
            _selected_masks.pop(oldest, None)


def _get_cached_image(name: str) -> np.ndarray | None:
    with _state_lock:
        return _image_cache.get(name)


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


def _prepare_status(name: str) -> tuple[bool, bool, str | None]:
    with _state_lock:
        prepared = name in _prepared
        evt = _prepare_events.get(name)
        preparing = bool(evt is not None and not evt.is_set() and not prepared)
        err = _prepare_errors.get(name)
    return prepared, preparing, err


def _prepare_worker(name: str, image: np.ndarray, evt: threading.Event) -> None:
    try:
        with acquire_heavy_slot("sam_prepare"):
            with _lock:
                _segmenter.warm_image(image, image_key=name)
        with _state_lock:
            if name in _image_cache:
                _prepared.add(name)
                _prepare_errors.pop(name, None)
            else:
                _prepared.discard(name)
    except Exception as exc:  # noqa: BLE001
        traceback.print_exc()
        with _state_lock:
            _prepared.discard(name)
            if isinstance(exc, HTTPException):
                _prepare_errors[name] = str(exc.detail)
            else:
                _prepare_errors[name] = repr(exc)
    finally:
        evt.set()


def _start_prepare(name: str, image: np.ndarray) -> threading.Event:
    with _state_lock:
        if name in _prepared:
            done_evt = _prepare_events.get(name)
            if done_evt is None:
                done_evt = threading.Event()
                done_evt.set()
                _prepare_events[name] = done_evt
            return done_evt
        evt = _prepare_events.get(name)
        if evt is not None and not evt.is_set():
            return evt
        evt = threading.Event()
        _prepare_events[name] = evt
        _prepare_errors.pop(name, None)
    worker = threading.Thread(target=_prepare_worker, args=(name, image, evt), daemon=True)
    worker.start()
    return evt


def _preload_model_worker() -> None:
    global _model_error
    try:
        _segmenter.warm_model()
        _model_error = None
    except Exception as exc:  # noqa: BLE001
        traceback.print_exc()
        _model_error = repr(exc)
    finally:
        _model_ready.set()


def _preload_models_serial_worker() -> None:
    """SAM 与 CLIP 串行预加载（同一线程内顺序执行）。

    背景：早期版本在 startup 钩子里并发起了两个线程分别 warm SAM 与 CLIP，
    它们都会触发 ``import torchvision.*``，并发 import 时会撞 Python 的
    ``_ModuleLock`` 死锁（``_DeadlockError("deadlock detected by _ModuleLock(...)`")``），
    导致 ``model_ready`` 与 ``vision.loaded`` 永远停在 ``False``、容器 healthcheck
    一直 ``unhealthy``。串行化到一个线程后，所有重型 import 都只发生在该线程，
    不会再产生跨线程 import 竞态。
    """
    if PRELOAD_MODEL:
        _preload_model_worker()
    if VISION_PRELOAD:
        try:
            _vision_clip.warm()
        except Exception:  # noqa: BLE001
            traceback.print_exc()


def _allocate_upload_name(stem: str, suffix: str) -> str:
    safe_stem = re.sub(r"[^0-9A-Za-z_-]+", "_", stem).strip("_") or "upload"
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    base = f"upload_{safe_stem}_{stamp}"
    candidate = f"{base}{suffix}"
    i = 1
    while (IMAGES_DIR / candidate).exists():
        candidate = f"{base}_{i}{suffix}"
        i += 1
    return candidate


def _cleanup_runtime_files_once() -> dict[str, int]:
    now = time.time()
    removed_images = 0
    removed_caches = 0

    if IMAGES_DIR.exists():
        for path in sorted(IMAGES_DIR.iterdir()):
            if not path.is_file() or path.suffix.lower() not in _ALLOWED_IMAGE_SUFFIXES:
                continue
            if not _expired(path, now, UPLOAD_IMAGE_TTL_SEC):
                continue
            try:
                path.unlink()
                _drop_image_state(path.name)
                removed_images += 1
            except OSError:
                pass

    cache_dir = _sam_config.cache_dir
    if cache_dir.exists():
        for path in cache_dir.iterdir():
            if not path.is_file() or path.suffix.lower() not in {".pkl", ".npz"}:
                continue
            if not _expired(path, now, MASK_CACHE_TTL_SEC):
                continue
            try:
                path.unlink()
                removed_caches += 1
            except OSError:
                pass

    removed_wall_sessions = 0
    try:
        removed_wall_sessions = wall_session.sweep_expired_wall_sessions()
    except Exception:  # noqa: BLE001
        traceback.print_exc()
    return {
        "images": removed_images,
        "mask_caches": removed_caches,
        "wall_sessions": removed_wall_sessions,
    }


def _cleanup_runtime_files_worker() -> None:
    while True:
        try:
            _cleanup_runtime_files_once()
        except Exception:  # noqa: BLE001
            traceback.print_exc()
        time.sleep(CLEANUP_INTERVAL_SEC)


# ---------------------------------------------------------------------------
# Mask 编码 + 高亮合成
# ---------------------------------------------------------------------------

def _mask_iou(a: np.ndarray, b: np.ndarray) -> float:
    inter = np.logical_and(a, b).sum()
    if inter == 0:
        return 0.0
    union = np.logical_or(a, b).sum()
    return float(inter) / float(union)


def _encode_mask_rle(mask: np.ndarray) -> dict | None:
    """裁剪 bbox 后按行优先扫描得到游程编码（与 rock_sam / 主站前端对齐）。"""
    ys, xs = np.where(mask)
    if ys.size == 0:
        return None
    y0, y1 = int(ys.min()), int(ys.max())
    x0, x1 = int(xs.min()), int(xs.max())
    crop = mask[y0 : y1 + 1, x0 : x1 + 1].astype(bool).ravel(order="C")
    counts: list[int] = []
    current = False
    run = 0
    for value in crop:
        bit = bool(value)
        if bit == current:
            run += 1
        else:
            counts.append(run)
            current = bit
            run = 1
    counts.append(run)
    return {
        "width": int(mask.shape[1]),
        "height": int(mask.shape[0]),
        "bbox": [x0, y0, x1 - x0 + 1, y1 - y0 + 1],
        "counts": counts,
    }


def _selected_union_rle(selected_masks: list[np.ndarray]) -> dict | None:
    if not selected_masks:
        return None
    union = np.zeros(selected_masks[0].shape, dtype=bool)
    for selected in selected_masks:
        union |= selected
    return _encode_mask_rle(union)


def _mask_to_hold_geometry(mask: np.ndarray) -> dict | None:
    """单岩点掩码 → 归一化 polygon / 质心 / bbox / area_frac + 原始 RLE。

    供主站创建线路时写入 ``route_holds``，避免只落联合高亮图而丢掉逐点几何。
    """
    m = np.asarray(mask).astype(bool)
    if m.ndim != 2 or not m.any():
        return None
    h, w = int(m.shape[0]), int(m.shape[1])
    if h <= 0 or w <= 0:
        return None
    rle = _encode_mask_rle(m)
    if rle is None:
        return None

    ys, xs = np.where(m)
    area = int(ys.size)
    cx = float(xs.mean() / w)
    cy = float(ys.mean() / h)
    x0, x1 = int(xs.min()), int(xs.max())
    y0, y1 = int(ys.min()), int(ys.max())
    bbox_x = x0 / w
    bbox_y = y0 / h
    bbox_w = (x1 - x0 + 1) / w
    bbox_h = (y1 - y0 + 1) / h

    polygon: list[list[float]] | None = None
    try:
        import cv2  # type: ignore

        u8 = (m.astype(np.uint8) * 255)
        contours, _ = cv2.findContours(u8, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if contours:
            c = max(contours, key=cv2.contourArea)
            eps = 0.005 * cv2.arcLength(c, True)
            approx = cv2.approxPolyDP(c, eps, True)
            if len(approx) >= 3:
                polygon = [
                    [round(float(p[0][0]) / w, 5), round(float(p[0][1]) / h, 5)]
                    for p in approx
                ]
    except Exception:  # noqa: BLE001
        polygon = None

    if not polygon:
        # OpenCV 不可用或轮廓退化时退化为 bbox 四角，仍可做命中测试
        polygon = [
            [round(bbox_x, 5), round(bbox_y, 5)],
            [round(bbox_x + bbox_w, 5), round(bbox_y, 5)],
            [round(bbox_x + bbox_w, 5), round(bbox_y + bbox_h, 5)],
            [round(bbox_x, 5), round(bbox_y + bbox_h, 5)],
        ]

    return {
        "polygon": polygon,
        "cx": round(cx, 5),
        "cy": round(cy, 5),
        "bbox_x": round(bbox_x, 5),
        "bbox_y": round(bbox_y, 5),
        "bbox_w": round(bbox_w, 5),
        "bbox_h": round(bbox_h, 5),
        "area_frac": round(area / float(h * w), 6),
        "rle": rle,
    }


def _selected_holds_payload(selected_masks: list[np.ndarray]) -> list[dict]:
    """自下而上编号；最低点起步、最高点结束（与历史反推一致，编辑器可再改）。"""
    holds: list[dict] = []
    for mask in selected_masks:
        geom = _mask_to_hold_geometry(mask)
        if geom is not None:
            holds.append(geom)
    holds.sort(key=lambda d: d["cy"], reverse=True)
    for idx, hold in enumerate(holds, 1):
        hold["ordinal"] = idx
        hold["role"] = "normal"
    if holds:
        holds[0]["role"] = "start"
        holds[-1]["role"] = "finish"
    return holds


def _decode_cropped_rle(rle: dict) -> np.ndarray | None:
    try:
        width = int(rle["width"])
        height = int(rle["height"])
        bbox = rle["bbox"]
        x0, y0, bw, bh = int(bbox[0]), int(bbox[1]), int(bbox[2]), int(bbox[3])
        counts = rle["counts"]
    except (KeyError, TypeError, ValueError, IndexError):
        return None
    if width <= 0 or height <= 0 or bw <= 0 or bh <= 0:
        return None
    mask = np.zeros((height, width), dtype=bool)
    bit = False
    crop_index = 0
    for raw_run in counts:
        run = int(raw_run)
        if bit:
            for j in range(run):
                p = crop_index + j
                x = x0 + (p % bw)
                y = y0 + (p // bw)
                if 0 <= x < width and 0 <= y < height:
                    mask[y, x] = True
        crop_index += run
        bit = not bit
    return mask


def _compose_highlight_png(image: np.ndarray, rle: dict | None) -> np.ndarray:
    """非选中区域压暗，与原 rock_sam 网页预览观感一致。"""
    img_u8 = np.asarray(image, dtype=np.uint8)
    if rle is None:
        return img_u8.copy()
    mask = _decode_cropped_rle(rle)
    if mask is None or not np.any(mask):
        return img_u8.copy()

    h, w = img_u8.shape[:2]
    feather_px = max(1, int(round(max(w, h) / 480)))
    alpha = mask.astype(np.float32)
    k = max(3, int(feather_px) * 2 + 1)
    sigma = float(feather_px)
    try:
        import cv2

        alpha = cv2.GaussianBlur(alpha, (k, k), sigma)
    except Exception:
        from scipy.ndimage import gaussian_filter

        alpha = gaussian_filter(alpha, sigma=sigma, mode="nearest")
    alpha = np.clip(alpha[..., None], 0.0, 1.0)

    img = img_u8.astype(np.float32)
    luma = 0.2989 * img[..., 0] + 0.5870 * img[..., 1] + 0.1140 * img[..., 2]
    darken = 0.55
    bg = np.repeat((luma * (1.0 - darken))[..., None], 3, axis=-1)
    out = alpha * img + (1.0 - alpha) * bg
    return np.clip(out, 0, 255).astype(np.uint8)


def _png_response(rgb: np.ndarray) -> Response:
    if rgb.dtype != np.uint8:
        rgb = (np.clip(rgb, 0, 1) * 255).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(rgb).save(buf, format="PNG")
    return Response(buf.getvalue(), media_type="image/png")


def _media_urls(name: str, url_base: str) -> dict[str, str]:
    q = quote(name)
    return {
        "url": f"{url_base}/image/{q}",
        "highlight_url": f"{url_base}/highlight/{q}",
    }


def _highlight_png_response(name: str) -> Response:
    path = IMAGES_DIR / name
    if not path.exists():
        raise HTTPException(404, f"image {name!r} not found")
    image = _get_cached_image(name)
    if image is None:
        image = load_image_rgb(path, max_side=MAX_SIDE)
        _put_image(name, image)
    selected = _selected_masks.get(name) or []
    rle = _selected_union_rle(selected)
    return _png_response(_compose_highlight_png(image, rle))


# ---------------------------------------------------------------------------
# Partner Key 鉴权（缺省关闭；与 rock_sam /api/v1 协议一致）
# ---------------------------------------------------------------------------

def verify_partner_key(request: Request) -> None:
    if not PARTNER_BY_SECRET:
        return
    provided = (request.headers.get("x-rocksam-api-key") or "").strip()
    if not provided:
        auth = (request.headers.get("authorization") or "").strip()
        if auth.lower().startswith("bearer "):
            provided = auth[7:].strip()
    if not provided:
        raise HTTPException(status_code=401, detail="missing API key")
    meta = PARTNER_BY_SECRET.get(provided)
    if meta is None:
        raise HTTPException(status_code=401, detail="invalid API key")
    allowed = meta.get("allowed_origins") or []
    if allowed:
        origin = (request.headers.get("origin") or "").strip().rstrip("/")
        if origin and origin not in allowed:
            raise HTTPException(
                status_code=403, detail="origin not allowed for this API key"
            )
    request.state.partner_id = meta["partner_id"]
    request.state.partner_name = meta["name"]


# ---------------------------------------------------------------------------
# FastAPI 应用
# ---------------------------------------------------------------------------

app = FastAPI(
    title="indoorclimbing 视觉服务",
    version="1.0.0",
    description=(
        "indoorclimbing_web 自带的本地视觉后端：SAM 交互式岩点分割 + CLIP 岩壁识别。"
        " 协议与原 rock_sam ``/api/v1/*`` 保持一致；主站前后端通过同源反代或环境变量切换调用。"
    ),
    docs_url="/docs" if ENABLE_DOCS else None,
    redoc_url="/redoc" if ENABLE_DOCS else None,
    openapi_url="/openapi.json" if ENABLE_DOCS else None,
)


@app.middleware("http")
async def _security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault(
        "Permissions-Policy",
        "geolocation=(), microphone=(), camera=(), payment=(), usb=()",
    )
    return response


if CORS_ORIGINS:
    _cors_list = (
        ["*"]
        if CORS_ORIGINS.strip() == "*"
        else [o.strip() for o in CORS_ORIGINS.split(",") if o.strip()]
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_cors_list,
        allow_credentials=False if "*" in _cors_list else True,
        allow_methods=["*"],
        allow_headers=["*"],
    )


partner_router = APIRouter(
    prefix="/api/v1",
    tags=["vision-api"],
    dependencies=[Depends(verify_partner_key)],
)


# ---------------------------------------------------------------------------
# 启动钩子：预热 SAM / CLIP；起后台清理线程
# ---------------------------------------------------------------------------

@app.on_event("startup")
def _startup() -> None:
    IMAGES_DIR.mkdir(parents=True, exist_ok=True)
    _sam_config.cache_dir.mkdir(parents=True, exist_ok=True)

    # 在主线程内提前完成所有重型 import，把 Python 的模块 import lock
    # 限制在单线程内，避免后台线程并发 import torchvision 触发 _ModuleLock
    # 死锁（_DeadlockError("deadlock detected by _ModuleLock(...)"））。
    if PRELOAD_MODEL or VISION_PRELOAD:
        try:
            import torch  # noqa: F401
            import torchvision  # noqa: F401
            import torchvision.ops  # noqa: F401
        except Exception:  # noqa: BLE001
            traceback.print_exc()

    if PRELOAD_MODEL or VISION_PRELOAD:
        threading.Thread(
            target=_preload_models_serial_worker,
            name="models-warm",
            daemon=True,
        ).start()
    threading.Thread(
        target=_cleanup_runtime_files_worker, name="cleanup", daemon=True
    ).start()


# ---------------------------------------------------------------------------
# 请求模型
# ---------------------------------------------------------------------------

class PrepareRequest(BaseModel):
    name: str


class ClickRequest(BaseModel):
    name: str
    x: int
    y: int
    mode: str = "positive"  # positive / negative


class ResetSelectionRequest(BaseModel):
    name: str


# ---------------------------------------------------------------------------
# /api/health （无鉴权）
# ---------------------------------------------------------------------------

@app.get("/api/health")
def health():
    with _state_lock:
        prepared_n = len(_prepared)
        preparing_n = sum(1 for e in _prepare_events.values() if not e.is_set())
    return {
        "ok": True,
        "service": "vision_service",
        "model_type": _sam_config.model_type,
        "device": _segmenter.device,
        "max_side": MAX_SIDE,
        "model_preload_enabled": PRELOAD_MODEL,
        "model_ready": _model_ready.is_set() and _model_error is None,
        "model_error": _model_error,
        "prepared_images": prepared_n,
        "preparing_images": preparing_n,
        "wall_session_ttl_sec": wall_session.WALL_SESSION_TTL_SEC,
        "wall_session_clip_wait_sec": wall_session.WALL_CLIP_WAIT_SEC,
        "max_cached_images": MAX_CACHED_IMAGES,
        "upload_image_ttl_sec": UPLOAD_IMAGE_TTL_SEC,
        "mask_cache_ttl_sec": MASK_CACHE_TTL_SEC,
        "cleanup_interval_sec": CLEANUP_INTERVAL_SEC,
        "partner_api_key_required": bool(PARTNER_BY_SECRET),
        "partner_key_slots": len(PARTNER_BY_SECRET),
        "openapi_enabled": ENABLE_DOCS,
        "cors_enabled": bool(CORS_ORIGINS),
        "heavy_gate": heavy_gate_status(),
        "vision": {
            "loaded": _vision_clip.loaded,
            "model_version": _vision_clip.model_version,
            "preload_enabled": VISION_PRELOAD,
            "load_error": _vision_clip.load_error,
            "threshold_hint": _vision_clip.threshold,
        },
    }


# ---------------------------------------------------------------------------
# 业务路由
# ---------------------------------------------------------------------------

async def _handle_upload(request: Request, file: UploadFile, url_base: str) -> dict:
    _enforce_upload_rate_limit(request)
    if not file.filename:
        raise HTTPException(400, "missing filename")
    payload = await file.read()
    if not payload:
        raise HTTPException(400, "empty file")

    suffix = Path(file.filename).suffix.lower()
    if suffix not in _ALLOWED_IMAGE_SUFFIXES:
        suffix = ".png"
    name = _allocate_upload_name(Path(file.filename).stem, suffix)
    path = IMAGES_DIR / name
    IMAGES_DIR.mkdir(parents=True, exist_ok=True)

    try:
        img = Image.open(io.BytesIO(payload)).convert("RGB")
        image = _to_image_rgb(img, max_side=MAX_SIDE)
        if suffix in {".jpg", ".jpeg"}:
            img.save(path, format="JPEG", quality=95)
        elif suffix == ".webp":
            img.save(path, format="WEBP", quality=95)
        elif suffix == ".bmp":
            img.save(path, format="BMP")
        else:
            img.save(path, format="PNG")

        _put_image(name, image)
        _start_prepare(name, image)
        _selected_masks.pop(name, None)
    except Exception as exc:  # noqa: BLE001
        traceback.print_exc()
        if path.exists():
            path.unlink(missing_ok=True)
        raise HTTPException(400, f"invalid image: {exc!r}") from exc

    prepared, preparing, err = _prepare_status(name)
    return {
        "name": name,
        "width": int(image.shape[1]),
        "height": int(image.shape[0]),
        "prepared": prepared,
        "preparing": preparing,
        "prepare_error": err,
        **_media_urls(name, url_base),
    }


def _finalize_sam_from_cropped_rgb(image: np.ndarray, url_base: str) -> dict:
    """将已裁切且缩放到 MAX_SIDE 内的 RGB 数组注册为 rocksam 会话（落盘 + SAM 预热）。"""
    suffix = ".webp"
    name = _allocate_upload_name("wall_crop", suffix)
    path = IMAGES_DIR / name
    IMAGES_DIR.mkdir(parents=True, exist_ok=True)
    try:
        Image.fromarray(image).save(path, format="WEBP", quality=95)
        _put_image(name, image)
        _start_prepare(name, image)
        _selected_masks.pop(name, None)
    except Exception as exc:  # noqa: BLE001
        traceback.print_exc()
        if path.exists():
            path.unlink(missing_ok=True)
        raise HTTPException(400, f"invalid image: {exc!r}") from exc
    prepared, preparing, err = _prepare_status(name)
    return {
        "name": name,
        "width": int(image.shape[1]),
        "height": int(image.shape[0]),
        "prepared": prepared,
        "preparing": preparing,
        "prepare_error": err,
        **_media_urls(name, url_base),
    }


wall_session.register_wall_session_finalize(_finalize_sam_from_cropped_rgb)


def _click_handler(req: ClickRequest) -> dict:
    path = IMAGES_DIR / req.name
    if not path.exists():
        raise HTTPException(404, f"image {req.name!r} not found")

    image = _get_cached_image(req.name)
    if image is None:
        image = load_image_rgb(path, max_side=MAX_SIDE)
        _put_image(req.name, image)

    prepared, _, err = _prepare_status(req.name)
    if err:
        if "繁忙" in err or "busy" in err.lower():
            raise HTTPException(503, err, headers={"Retry-After": "2"})
        raise HTTPException(500, f"prepare failed: {err}")
    if not prepared:
        evt = _start_prepare(req.name, image)
        if CLICK_PREPARE_WAIT_MS > 0:
            evt.wait(CLICK_PREPARE_WAIT_MS / 1000.0)
        prepared, _, err = _prepare_status(req.name)
        if err:
            if "繁忙" in err or "busy" in err.lower():
                raise HTTPException(503, err, headers={"Retry-After": "2"})
            raise HTTPException(500, f"prepare failed: {err}")
        if not prepared:
            raise HTTPException(425, "image is still preparing, please retry in a moment")

    try:
        with acquire_heavy_slot("sam_click"):
            with _lock:
                result = _segmenter.predict_from_point(
                    image,
                    (int(req.x), int(req.y)),
                    image_key=req.name,
                )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        traceback.print_exc()
        raise HTTPException(500, f"interactive segmentation failed: {exc!r}") from exc

    selected = _selected_masks.setdefault(req.name, [])
    x, y = int(req.x), int(req.y)
    mode = (req.mode or "positive").strip().lower()
    if mode not in {"positive", "negative"}:
        raise HTTPException(400, "invalid mode, expected 'positive' or 'negative'")

    action = "none"
    mask = result["mask"]
    removed_iou = None
    removed_index: int | None = None
    if mode == "positive":
        # Toggle 1：直接命中已选岩点 → 移除
        hit_idx = None
        hit_area = None
        for i, m in enumerate(selected):
            if bool(m[y, x]):
                area = int(m.sum())
                if hit_idx is None or area < hit_area:
                    hit_idx = i
                    hit_area = area
        if hit_idx is not None:
            selected.pop(hit_idx)
            action = "removed"
            removed_index = int(hit_idx)
        elif bool(result["accepted"]):
            # Toggle 2：新预测与已选高 IoU 重合 → 视为同一颗岩点，移除
            best_i = None
            best_iou = 0.0
            for i, m in enumerate(selected):
                iou = _mask_iou(mask, m)
                if iou > best_iou:
                    best_iou = iou
                    best_i = i
            if best_i is not None and best_iou >= 0.65:
                selected.pop(best_i)
                action = "removed"
                removed_iou = float(best_iou)
                removed_index = int(best_i)
            else:
                selected.append(mask)
                action = "added"
    else:
        # negative：从所有已选区域里擦除与新预测的交集
        if bool(result["accepted"]) and selected:
            next_selected: list[np.ndarray] = []
            removed_area = 0
            for m in selected:
                kept = np.logical_and(m, np.logical_not(mask))
                removed_area += int(m.sum()) - int(kept.sum())
                if int(kept.sum()) >= max(32, int(_segmenter.min_area_px * 0.25)):
                    next_selected.append(kept)
            selected[:] = next_selected
            if removed_area > 0:
                action = "erased"

    ys, xs = np.where(mask)
    clicked_bbox_xywh = None
    if ys.size > 0:
        y0, y1 = int(ys.min()), int(ys.max())
        x0, x1 = int(xs.min()), int(xs.max())
        clicked_bbox_xywh = [x0, y0, x1 - x0 + 1, y1 - y0 + 1]

    return {
        "action": action,
        "mode": mode,
        "selected_count": len(selected),
        "accepted": bool(result["accepted"]),
        "score": float(result["score"]),
        "area": int(result["area"]),
        "area_fraction": float(result["area_fraction"]),
        "clicked_bbox_xywh": clicked_bbox_xywh,
        "removed_iou": removed_iou,
        "removed_index": removed_index,
        "selected_mask_rle": _selected_union_rle(selected),
        # 逐岩点几何：主站创建线路时写入 route_holds（不再只存联合高亮图）
        "selected_holds": _selected_holds_payload(selected),
    }


@partner_router.post("/wall_session")
async def partner_wall_session_start(request: Request, file: UploadFile = File(...)):
    """整图上传：立即落盘并异步整图 CLIP；裁切阶段仅提交归一化框到 ``/wall_session/{id}/crop``。"""
    _enforce_upload_rate_limit(request)
    raw = await file.read(wall_session.WALL_SESSION_MAX_BYTES + 1)
    if len(raw) > wall_session.WALL_SESSION_MAX_BYTES:
        raise HTTPException(413, "file too large")
    guard_override = wall_session.guard_enabled_from_header(
        request.headers.get(wall_session._GUARD_HEADER)
    )
    return wall_session.start_wall_session(file, raw, guard_override=guard_override)


@partner_router.get("/wall_session/{session_id}/status")
def partner_wall_session_status(session_id: str):
    return wall_session.wall_session_status(session_id)


@partner_router.post("/wall_session/{session_id}/crop")
def partner_wall_session_crop(session_id: str, body: wall_session.NormCropIn):
    return wall_session.apply_wall_session_crop(session_id, body, "/api/v1", MAX_SIDE)


@partner_router.post("/wall_session/{session_id}/verify-finalized")
def partner_wall_session_verify_finalized(session_id: str):
    """主站 backend 在 /uploads/image 中调用：原子地校验该 wall_session 已通过
    完整 CLIP 校验流程且仍在可消费窗口内，并把消费计数 +1。验证通过表示主站
    可放心跳过该次上传的 CLIP 重复评分（节省 ~300-800ms × 2 张图）。

    可消费窗口与次数见 ``wall_session.WALL_SESSION_VERIFY_TTL_SEC`` /
    ``WALL_SESSION_VERIFY_MAX``。
    """
    return wall_session.verify_and_consume_finalized(session_id)


@partner_router.post("/upload")
async def partner_upload(request: Request, file: UploadFile = File(...)):
    return await _handle_upload(request, file, "/api/v1")


@partner_router.get("/prepare_status/{name}")
def partner_prepare_status(name: str):
    path = IMAGES_DIR / name
    if not path.exists():
        raise HTTPException(404, f"image {name!r} not found")
    prepared, preparing, err = _prepare_status(name)
    if not prepared and not preparing:
        image = _get_cached_image(name)
        if image is None:
            image = load_image_rgb(path, max_side=MAX_SIDE)
            _put_image(name, image)
        _start_prepare(name, image)
        prepared, preparing, err = _prepare_status(name)
    return {"name": name, "prepared": prepared, "preparing": preparing, "error": err}


@partner_router.post("/prepare")
def partner_prepare(req: PrepareRequest):
    path = IMAGES_DIR / req.name
    if not path.exists():
        raise HTTPException(404, f"image {req.name!r} not found")
    try:
        image = _get_cached_image(req.name)
        if image is None:
            image = load_image_rgb(path, max_side=MAX_SIDE)
            _put_image(req.name, image)
        _start_prepare(req.name, image)
    except Exception as exc:  # noqa: BLE001
        traceback.print_exc()
        raise HTTPException(500, f"prepare failed: {exc!r}") from exc
    prepared, preparing, err = _prepare_status(req.name)
    if err:
        raise HTTPException(500, f"prepare failed: {err}")
    return {
        "name": req.name,
        "width": int(image.shape[1]),
        "height": int(image.shape[0]),
        "prepared": prepared,
        "preparing": preparing,
        "cached": prepared,
    }


@partner_router.post("/click")
def partner_click(req: ClickRequest):
    return _click_handler(req)


@partner_router.post("/reset_selection")
def partner_reset_selection(req: ResetSelectionRequest):
    _selected_masks.pop(req.name, None)
    return {"ok": True, "name": req.name, "selected_count": 0}


class SelectionHoldsRequest(BaseModel):
    name: str
    """可选：按 ordinal 覆盖 role（start/finish/normal）。未传则按 cy 自动推断。"""
    roles: dict[int, str] | None = None


@partner_router.get("/selection/{name}")
def partner_get_selection(name: str):
    """确认岩点时拉取当前会话的逐岩点几何（含 polygon / RLE）。"""
    path = IMAGES_DIR / name
    if not path.exists():
        raise HTTPException(404, f"image {name!r} not found")
    selected = _selected_masks.get(name) or []
    holds = _selected_holds_payload(selected)
    return {
        "name": name,
        "selected_count": len(selected),
        "selected_mask_rle": _selected_union_rle(selected),
        "selected_holds": holds,
    }


@partner_router.post("/selection_holds")
def partner_selection_holds(req: SelectionHoldsRequest):
    """拉取逐岩点几何，并可覆盖起步/结束角色。"""
    path = IMAGES_DIR / req.name
    if not path.exists():
        raise HTTPException(404, f"image {req.name!r} not found")
    selected = _selected_masks.get(req.name) or []
    holds = _selected_holds_payload(selected)
    if req.roles:
        for hold in holds:
            role = req.roles.get(int(hold["ordinal"]))
            if role in {"normal", "start", "finish"}:
                hold["role"] = role
        # 保证至多一个 start / finish
        starts = [h for h in holds if h["role"] == "start"]
        finishes = [h for h in holds if h["role"] == "finish"]
        if len(starts) > 1:
            for h in starts[1:]:
                h["role"] = "normal"
        if len(finishes) > 1:
            for h in finishes[:-1]:
                h["role"] = "normal"
    return {
        "name": req.name,
        "selected_count": len(selected),
        "selected_holds": holds,
    }


@partner_router.get("/image/{name}")
def partner_get_image(name: str):
    path = IMAGES_DIR / name
    if not path.exists():
        raise HTTPException(404, f"image {name!r} not found")
    image = _get_cached_image(name)
    if image is None:
        image = load_image_rgb(path, max_side=MAX_SIDE)
        _put_image(name, image)
    return _png_response(image)


@partner_router.get("/highlight/{name}")
def partner_get_highlight(name: str):
    return _highlight_png_response(name)


@partner_router.post("/vision/climbing-wall-score")
async def partner_vision_climbing_wall_score(
    request: Request,
    file: UploadFile = File(...),
):
    _enforce_vision_rate_limit(request)
    if not file.filename:
        raise HTTPException(400, "missing filename")
    payload = await file.read(VISION_MAX_BYTES + 1)
    if not payload:
        raise HTTPException(400, "empty file")
    if len(payload) > VISION_MAX_BYTES:
        raise HTTPException(
            413,
            f"file exceeds {VISION_MAX_BYTES // 1024} KiB; please send a thumbnail (<=4MB)",
        )

    try:
        from anyio import to_thread

        def _score_with_gate():
            with acquire_heavy_slot("clip_score"):
                return _vision_clip.score(payload)

        result = await to_thread.run_sync(_score_with_gate)
    except HTTPException:
        raise
    except RuntimeError as exc:
        raise HTTPException(500, f"vision model unavailable: {exc!s}") from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(400, f"image decode failed: {exc!s}") from exc

    return {
        "score": result.score,
        "model_version": result.model_version,
        "elapsed_ms": result.elapsed_ms,
        "is_climbing_wall": result.is_climbing_wall,
        "threshold_hint": result.threshold_hint,
    }


# 默认路径返回简单引导，避免误访问页面 404
@app.get("/")
def root():
    return JSONResponse(
        {
            "service": "indoorclimbing vision_service",
            "endpoints": [
                "GET  /api/health",
                "POST /api/v1/wall_session",
                "GET  /api/v1/wall_session/{session_id}/status",
                "POST /api/v1/wall_session/{session_id}/crop",
                "POST /api/v1/wall_session/{session_id}/verify-finalized",
                "POST /api/v1/upload",
                "POST /api/v1/click",
                "POST /api/v1/reset_selection",
                "POST /api/v1/prepare",
                "GET  /api/v1/prepare_status/{name}",
                "GET  /api/v1/selection/{name}",
                "POST /api/v1/selection_holds",
                "GET  /api/v1/image/{name}",
                "GET  /api/v1/highlight/{name}",
                "POST /api/v1/vision/climbing-wall-score",
            ],
            "docs_url": "/docs" if ENABLE_DOCS else None,
        }
    )


app.include_router(partner_router)
