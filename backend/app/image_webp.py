"""HEIF/HEIC 解码注册与统一 WebP 输出。

上传入口在打开像素图之前须调用 `ensure_heif_opener_registered()`（main 模块导入时执行）。
"""
from __future__ import annotations

from io import BytesIO
from typing import Iterable, Tuple

from PIL import Image

_heif_registered = False


def ensure_heif_opener_registered() -> None:
    """注册 pillow_heif，使 Pillow 可解码 HEIC/HEIF。"""
    global _heif_registered
    if _heif_registered:
        return
    from pillow_heif import register_heif_opener

    register_heif_opener()
    _heif_registered = True


def _normalize_mode(img: Image.Image) -> Image.Image:
    if img.mode == "P":
        return img.convert("RGBA")
    if img.mode not in ("RGB", "RGBA"):
        return img.convert("RGB")
    return img


def encode_webp(img: Image.Image, quality: int) -> Tuple[bytes, str, str]:
    """将 Pillow 图像编码为 WebP；返回 (bytes, 扩展名含点, content-type)。"""
    out = BytesIO()
    im = _normalize_mode(img)
    im.save(out, format="WEBP", quality=quality, method=6)
    return out.getvalue(), ".webp", "image/webp"


def encode_to_target(
    img: Image.Image,
    *,
    max_bytes: int,
    qualities: Iterable[int] = (90, 88, 85, 82, 78),
    max_side_retries: int = 2,
    size_step: float = 0.9,
    min_side: int = 16,
) -> bytes:
    """迭代编码 WebP 命中 `max_bytes`：

    - 先按 ``qualities`` 序列逐档下调质量；
    - 任何一档命中 `max_bytes` 即返回；
    - 全部质量都超目标时，把长边 ``× size_step`` 后再走一遍 ``qualities``，
      最多重试 ``max_side_retries`` 次；
    - 仍超目标时返回过程中产出的最小字节数版本（best-effort，不抛错）。

    `qualities` 默认 ``(90, 88, 85, 82, 78)`` 表达「优先保画质，确实装不下再下探」。
    """
    cur = _normalize_mode(img)
    best: bytes | None = None
    q_list = [int(q) for q in qualities]
    if not q_list:
        raise ValueError("qualities must not be empty")
    for retry in range(max_side_retries + 1):
        for q in q_list:
            buf = BytesIO()
            cur.save(buf, format="WEBP", quality=q, method=6)
            data = buf.getvalue()
            if len(data) <= max_bytes:
                return data
            if best is None or len(data) < len(best):
                best = data
        if retry < max_side_retries:
            w, h = cur.size
            nw = max(min_side, int(round(w * size_step)))
            nh = max(min_side, int(round(h * size_step)))
            if nw == w and nh == h:
                break
            cur = cur.resize((nw, nh), Image.LANCZOS)
    assert best is not None
    return best
