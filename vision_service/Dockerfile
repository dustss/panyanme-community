FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

ARG USE_APT_MIRROR=0
ARG USE_CPU_TORCH=0
# full = 含 Meta segment-anything（vit_b/vit_h）；mobile_only = 仅 vit_t（prod 默认，构建更快）
ARG VISION_SAM_BACKEND=full
ARG PIP_INDEX_URL=https://pypi.org/simple
ARG TORCH_INDEX_URL=https://download.pytorch.org/whl/cpu
RUN if [ "$USE_APT_MIRROR" = "1" ]; then \
      sed -i 's|deb.debian.org|mirrors.aliyun.com|g; s|security.debian.org|mirrors.aliyun.com/debian-security|g' /etc/apt/sources.list.d/debian.sources; \
    fi \
    && apt-get update \
    && apt-get install -y --no-install-recommends \
        curl \
        git \
        libgl1 \
        libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt requirements.docker.txt /app/
RUN pip install --upgrade pip -i "${PIP_INDEX_URL}" \
    && if [ "$USE_CPU_TORCH" = "1" ]; then \
         pip install torch torchvision --index-url "${TORCH_INDEX_URL}"; \
       fi \
    && if [ "$USE_CPU_TORCH" = "1" ] && [ "$VISION_SAM_BACKEND" = "mobile_only" ]; then \
         pip install -r /app/requirements.docker.txt -i "${PIP_INDEX_URL}"; \
       else \
         pip install -r /app/requirements.txt -i "${PIP_INDEX_URL}"; \
       fi

COPY app /app/app
COPY rocksam /app/rocksam
COPY scripts /app/scripts

# 把 ~/.cache 落到 /app/.cache，便于挂载持久化（CLIP ~350MB / mobile_sam ~40MB 经 torch.hub）。
# open_clip 优先看 HF_HOME（HuggingFace Hub 拉权重）+ CLIP_CACHE_DIR；torch 走 TORCH_HOME。
ENV HOME=/app \
    HF_HOME=/app/.cache/huggingface \
    TRANSFORMERS_CACHE=/app/.cache/huggingface \
    CLIP_CACHE_DIR=/app/.cache/clip \
    TORCH_HOME=/app/.cache/torch \
    XDG_CACHE_HOME=/app/.cache

# 运行时挂载（推荐用 docker volume / bind mount）：
#   - /app/models  :  SAM 权重（mobile_sam.pt 等；首次启动若不存在自动下载）
#   - /app/data    :  上传图片缓存（TTL 自动清理）
#   - /app/outputs :  SAM mask 缓存（TTL 自动清理）
#   - /app/.cache  :  CLIP / HuggingFace / torch 模型缓存（持久化避免每次重建容器都重下 350MB+）
RUN mkdir -p /app/models /app/data/images /app/outputs/masks_cache /app/.cache

EXPOSE 8010

# 启动顺序：若 ./models/mobile_sam.pt 缺失则下载（vit_t 默认）；再起 uvicorn。
# `--workers 1` 是因为 SAM/CLIP 模型大、单进程已可挂主站全部流量；多 worker 内存翻倍不划算。
CMD ["sh", "-c", "bash /app/scripts/download_models.sh && exec uvicorn app.server:app --host 0.0.0.0 --port 8010 --workers 1"]
