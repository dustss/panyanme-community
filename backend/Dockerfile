FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# USE_APT_MIRROR=1：大陆构建机走阿里云 Debian 源（见 deploy/docker-compose.dev-aliyun.yml）
ARG USE_APT_MIRROR=0
ARG PIP_INDEX_URL=https://pypi.org/simple
RUN if [ "$USE_APT_MIRROR" = "1" ]; then \
      sed -i 's|deb.debian.org|mirrors.aliyun.com|g; s|security.debian.org|mirrors.aliyun.com/debian-security|g' /etc/apt/sources.list.d/debian.sources; \
    fi \
    && apt-get update \
    && apt-get install -y --no-install-recommends build-essential libpq-dev libheif1 ffmpeg \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN pip install --upgrade pip -i "${PIP_INDEX_URL}" \
    && pip install -r requirements.txt -i "${PIP_INDEX_URL}"

COPY . .

EXPOSE 8000

# 迁移在发版脚本中单独执行（旧 backend 仍在服务时跑 alembic），此处只启动 API，缩短容器切换后的就绪时间。
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers ${WEB_CONCURRENCY:-2}"]
