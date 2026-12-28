"""Image upload endpoints.

提供两个端点：
- `POST /uploads/check-wall`：**仅做岩壁判别**，不落盘；用于前端在岩点标注前先卡一道。
- `POST /uploads/image`：图像主体保存接口（同时做岩壁判别，通过后才落盘）。

主图采用「按体积分流」：
- 浏览器原生可显示的 JPEG/PNG/WebP，且体积 ≤ `MAIN_TARGET_BYTES`、长边 ≤ `MAIN_MAX_DIM`、
  EXIF orientation 为 1 时，**原字节 passthrough 落盘**，不解码、不重编码。
- 其他情况（HEIC/HEIF、超体积、超长边、orientation ≠ 1）→ 解码、按需缩长边、迭代质量
  编码到目标体积，统一输出 WebP。

缩略图始终另行生成 720 WebP q80（列表加速）；视觉服务用同一份 720 缩略图喂 CLIP。

`IMAGE_GUARD_MODE=off`：跳过 CLIP 评分（仅本地调试）。
"""
import asyncio
from io import BytesIO
from typing import Optional, Tuple

import anyio
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy.orm import Session

from app import image_webp, vision_client
from app.config import settings
from app.db import get_db
from app.deps import get_current_user
from app.models import User
from app.ratelimit import limiter, user_or_ip
from app.services.site_runtime_settings import effective_image_guard_enabled
from app.storage import LocalDiskStorage, make_default_storage

router = APIRouter()

_MAX_BYTES = 8 * 1024 * 1024  # 上传请求体硬上限
_THUMB_DIM = 720
_THUMB_QUALITY = 80

# 主图按体积分流的参数：
# - passthrough 与压缩共享同一目标体积，确保「直通」与「压缩到目标」结果落在同一档；
# - 阶梯质量在不动尺寸的前提下尝试，仍超目标再把长边按 SIZE_STEP 缩放重试。
MAIN_MAX_DIM = 2400
MAIN_TARGET_BYTES = 1_500_000
MAIN_QUALITY_STEPS: Tuple[int, ...] = (90, 88, 85, 82, 78)
MAIN_SIZE_RETRIES = 2
MAIN_SIZE_STEP = 0.9

_PASSTHROUGH_CONTENT_TYPES = {"image/jpeg", "image/png", "image/webp"}
_SUFFIX_BY_CONTENT_TYPE = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}
_PIL_FORMAT_TO_MIME = {
    "JPEG": "image/jpeg",
    "PNG": "image/png",
    "WEBP": "image/webp",
}

_MSG_LOW_SCORE = (
    "检测到图片不太像攀岩岩壁主体（可能只是风景、人像或远景）。请换一张更清晰、主体为岩壁的线路照片。"
)
_MSG_GUARD_UNAVAILABLE = (
    "视觉识别服务正在处理其他图片，请稍后重试。你可以先停留在当前页面，约 5-10 秒后再次点击上传/识别。"
)


def _upload_content_type_ok(file: UploadFile) -> bool:
    allowed = {
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/heic",
        "image/heif",
    }
    ct = (file.content_type or "").strip().lower()
    if ct in allowed:
        return True
    fn = (file.filename or "").lower()
    if fn.endswith((".heic", ".heif")) and ct in (
        "application/octet-stream",
        "binary/octet-stream",
        "",
    ):
        return True
    return False


def _read_exif_orientation(img: Image.Image) -> int:
    """读取 EXIF orientation tag（缺省/不可读时返回 1）。

    须在 `ImageOps.exif_transpose` 之前调用：transpose 后的副本通常已剥离/重置该 tag。
    """
    try:
        exif = img.getexif()
        if not exif:
            return 1
        v = exif.get(0x0112)
        if v is None:
            return 1
        return int(v)
    except Exception:
        return 1


def _detect_image_mime(file: UploadFile, raw: bytes) -> str:
    """优先信任 PIL 探测出的真实格式，回退到 UploadFile.content_type。"""
    try:
        with Image.open(BytesIO(raw)) as im:
            fmt = (im.format or "").upper()
        mime = _PIL_FORMAT_TO_MIME.get(fmt)
        if mime:
            return mime
    except Exception:
        pass
    return (file.content_type or "").strip().lower()


def _passthrough_main_payload(
    file: UploadFile,
    raw: bytes,
    transposed: Image.Image,
    orientation: int,
) -> Optional[Tuple[bytes, str, str]]:
    """符合条件时返回 (原字节, 扩展名, content_type) 用于直通落盘，否则返回 None。

    判定（**全部**满足才直通）：
    - 浏览器原生支持的 JPEG/PNG/WebP；
    - 字节数 ≤ MAIN_TARGET_BYTES；
    - 长边（按显示方向）≤ MAIN_MAX_DIM；
    - EXIF orientation 为 1（避免依赖浏览器自动旋转的兼容边角）。
    """
    if len(raw) > MAIN_TARGET_BYTES:
        return None
    if max(transposed.size) > MAIN_MAX_DIM:
        return None
    if orientation != 1:
        return None
    mime = _detect_image_mime(file, raw)
    if mime not in _PASSTHROUGH_CONTENT_TYPES:
        return None
    suffix = _SUFFIX_BY_CONTENT_TYPE[mime]
    return raw, suffix, mime


def _encode_main_compressed(img: Image.Image) -> Tuple[bytes, str, str]:
    """转码到 WebP 并迭代命中 `MAIN_TARGET_BYTES`。"""
    main_img = img.copy()
    if max(main_img.size) > MAIN_MAX_DIM:
        main_img.thumbnail((MAIN_MAX_DIM, MAIN_MAX_DIM))
    data = image_webp.encode_to_target(
        main_img,
        max_bytes=MAIN_TARGET_BYTES,
        qualities=MAIN_QUALITY_STEPS,
        max_side_retries=MAIN_SIZE_RETRIES,
        size_step=MAIN_SIZE_STEP,
    )
    return data, ".webp", "image/webp"


def _prepare_main_output(
    file: UploadFile,
    raw: bytes,
    transposed: Image.Image,
    orientation: int,
) -> Tuple[bytes, str, str]:
    """主图按体积分流：达标小图原字节直通，否则转码到 WebP 命中目标体积。"""
    pt = _passthrough_main_payload(file, raw, transposed, orientation)
    if pt is not None:
        return pt
    return _encode_main_compressed(transposed)


def _prepare_thumb_bytes(img: Image.Image) -> bytes:
    thumb_img = img.copy()
    thumb_img.thumbnail((_THUMB_DIM, _THUMB_DIM))
    thumb_bytes, _ext, _ct = image_webp.encode_webp(thumb_img, _THUMB_QUALITY)
    return thumb_bytes


def _save_blob(
    storage: LocalDiskStorage,
    blob: bytes,
    filename: str,
    content_type: str,
) -> str:
    return storage.save(BytesIO(blob), filename, content_type)


def _validate_image_payload(
    file: UploadFile, raw: bytes
) -> Tuple[Image.Image, int]:
    """验证并返回 (按显示方向摆正的图像, 原始 EXIF orientation)。"""
    if not _upload_content_type_ok(file):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Unsupported image type; allowed: JPEG, PNG, WebP, HEIC/HEIF",
        )
    if len(raw) > _MAX_BYTES:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            f"File exceeds {_MAX_BYTES // (1024*1024)} MB limit",
        )
    try:
        Image.open(BytesIO(raw)).verify()
        img = Image.open(BytesIO(raw))
        orientation = _read_exif_orientation(img)
        return ImageOps.exif_transpose(img), orientation
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Not a valid image: {e}")


async def _score_with_timeout(
    thumb_bytes: bytes,
) -> Optional[vision_client.ScoreResult]:
    """复用上传端的「shield + wait_for」语义，超时 → 503，结果 None → 503。"""
    score_future = asyncio.ensure_future(vision_client.score_image(thumb_bytes))
    try:
        result = await asyncio.wait_for(
            asyncio.shield(score_future),
            timeout=max(0.5, settings.image_guard_timeout_ms / 1000.0 + 0.5),
        )
    except asyncio.TimeoutError:
        score_future.add_done_callback(lambda _f: None)
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            _MSG_GUARD_UNAVAILABLE,
            headers={"Retry-After": "5"},
        )
    if result is None:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            _MSG_GUARD_UNAVAILABLE,
            headers={"Retry-After": "5"},
        )
    return result


@router.post("/check-wall", status_code=status.HTTP_200_OK)
@limiter.limit(lambda: settings.ratelimit_image_upload, key_func=user_or_ip)
async def check_wall_image(
    request: Request,
    file: UploadFile = File(...),
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """轻量校验：判定是否为攀岩岩壁主体图，不落盘。

    环境 `IMAGE_GUARD_MODE=off` 或 admin 关闭运行时开关时直接放行。
    """
    raw = await file.read(_MAX_BYTES + 1)
    img, _orient = _validate_image_payload(file, raw)
    thumb_bytes = await anyio.to_thread.run_sync(_prepare_thumb_bytes, img)

    if not effective_image_guard_enabled(db):
        return {
            "passed": True,
            "guard_enabled": False,
            "score": None,
            "model_version": None,
            "threshold": settings.image_guard_approve_threshold,
            "elapsed_ms": 0,
        }

    result = await _score_with_timeout(thumb_bytes)
    assert result is not None
    if result.score < settings.image_guard_approve_threshold:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            _MSG_LOW_SCORE,
        )
    return {
        "passed": True,
        "guard_enabled": True,
        "score": round(result.score, 4),
        "model_version": result.model_version,
        "threshold": settings.image_guard_approve_threshold,
        "elapsed_ms": result.elapsed_ms,
    }


@router.post("/image", status_code=status.HTTP_201_CREATED)
@limiter.limit(lambda: settings.ratelimit_image_upload, key_func=user_or_ip)
async def upload_image(
    request: Request,
    file: UploadFile = File(...),
    wall_session_id: Optional[str] = Form(
        default=None,
        description=(
            "可选：来自 vision_service `/wall_session/{id}/crop` 的 session_id。"
            "前端在 RockSam 流程中已经做过完整 CLIP 校验时透传，主站会向 vision_service"
            " 验证消费一次（短窗口 + 限次），通过即跳过这里的重复 CLIP。"
        ),
    ),
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    raw = await file.read(_MAX_BYTES + 1)
    img, orientation = _validate_image_payload(file, raw)
    guard_active = effective_image_guard_enabled(db)

    # `wall_session_id` 已验证 → 跳过 /uploads/image 里的重复 CLIP。
    # 这条凭证来自 vision_service 在 wall_session crop 成功后短窗口内的"已校验"
    # 标记，由 vision_client.verify_wall_session_finalized 原子消费一次。
    # 节省 ~300-800ms / 张远端调用，并避免主站 backend 并发上传两张图时撞 vision
    # 限流（rate-limit bucket=partner_id:client_ip，同容器视为同一桶）。
    skip_guard_via_wall_session = False
    sid = (wall_session_id or "").strip()
    if (
        guard_active
        and sid
        and await vision_client.verify_wall_session_finalized(sid)
    ):
        skip_guard_via_wall_session = True

    thumb_bytes = await anyio.to_thread.run_sync(_prepare_thumb_bytes, img)

    score_result: Optional[vision_client.ScoreResult] = None
    if guard_active and not skip_guard_via_wall_session:
        score_result = await _score_with_timeout(thumb_bytes)
        assert score_result is not None
        if score_result.score < settings.image_guard_approve_threshold:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                _MSG_LOW_SCORE,
            )

    storage = make_default_storage()

    async def _do_main_encode_and_save() -> str:
        main_bytes, main_ext, main_ctype = await anyio.to_thread.run_sync(
            _prepare_main_output, file, raw, img, orientation
        )
        return await anyio.to_thread.run_sync(
            _save_blob, storage, main_bytes, f"upload{main_ext}", main_ctype
        )

    async def _do_thumb_save() -> str:
        return await anyio.to_thread.run_sync(
            _save_blob, storage, thumb_bytes, "thumb.webp", "image/webp"
        )

    main_url, thumb_url = await asyncio.gather(
        _do_main_encode_and_save(), _do_thumb_save()
    )

    if not guard_active:
        review_via = "off"
    elif skip_guard_via_wall_session:
        review_via = "wall_session"
    else:
        review_via = "clip"
    return {
        "url": main_url,
        "thumb_url": thumb_url,
        "review_passed": guard_active,
        "review_via": review_via,
        "review_score": (
            None
            if score_result is None
            else round(score_result.score, 4)
        ),
        "model_version": (
            None if score_result is None else score_result.model_version
        ),
    }
