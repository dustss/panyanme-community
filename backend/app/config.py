"""Runtime configuration loaded from environment / .env file."""
from typing import List, Literal, Optional

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


_DEFAULT_DEV_JWT_SECRET = "dev-only-change-me"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ---------- 运行模式 ----------
    env: Literal["dev", "prod"] = Field(
        default="dev",
        description="运行模式；prod 会强制 JWT_SECRET / cookie_secure 等更严格的校验。",
    )

    # ---------- 数据库 ----------
    database_url: str = Field(
        default="postgresql+psycopg://indoorclimbing@127.0.0.1:5432/indoorclimbing",
        description="SQLAlchemy URL with psycopg3 driver.",
    )
    db_pool_size: int = Field(
        default=5,
        ge=1,
        le=50,
        description="SQLAlchemy QueuePool 常驻连接数；多 worker 时按总连接预算保守配置。",
    )
    db_max_overflow: int = Field(
        default=10,
        ge=0,
        le=100,
        description="SQLAlchemy QueuePool 临时溢出连接数。",
    )
    db_pool_timeout: int = Field(
        default=30,
        ge=1,
        le=120,
        description="连接池耗尽时等待连接的秒数。",
    )

    # ---------- JWT ----------
    jwt_secret: str = Field(
        default=_DEFAULT_DEV_JWT_SECRET,
        description="HMAC secret for signing JWTs. 生产必须覆盖为长度 >= 32 的强随机串。",
    )
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60 * 24 * 7  # 7 days

    # ---------- Cookie ----------
    cookie_secure: Optional[bool] = Field(
        default=None,
        description="是否给 access_token cookie 加 Secure 标记。dev 默认 False；prod 默认 True。",
    )
    cookie_samesite: Literal["lax", "strict", "none"] = "lax"

    @field_validator("cookie_secure", mode="before")
    @classmethod
    def _cookie_secure_empty_string(cls, v: object) -> object:
        """`.env` 里常见 `COOKIE_SECURE=` 表示「留空自动」；空串不能按 bool 解析。"""
        if isinstance(v, str) and not v.strip():
            return None
        return v

    # ---------- 文件存储 ----------
    storage_local_root: str = "./uploads"

    # ---------- CORS / Host ----------
    allowed_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    trusted_hosts: str = Field(
        default="*",
        description="逗号分隔，受信任 Host 头白名单；prod 必须显式配置真实域名。",
    )

    # ---------- 启动 seed ----------
    auto_seed: bool = Field(
        default=False,
        description="启动时自动 seed（含调试账号）。仅 dev 推荐 true，prod 必须 false。",
    )

    # ---------- 速率限制 ----------
    ratelimit_storage_uri: str = Field(
        default="memory://",
        description="slowapi 后端存储 URI。多实例部署时改为 redis://host:6379/0。",
    )
    ratelimit_signup: str = Field(default="5/hour", description="注册接口限速（按 IP）")
    ratelimit_login: str = Field(default="10/minute", description="登录接口限速（按 IP）")
    ratelimit_comment: str = Field(default="30/hour", description="评论 upsert 限速（按用户/IP）")
    ratelimit_route_try: str = Field(
        default="120/minute;30/10seconds",
        description="线路 Try（尝试次数 +1）限速（按用户/IP）",
    )
    ratelimit_beta_vote: str = Field(
        default="120/hour", description="Beta 赞踩投票限速（按用户/IP）"
    )
    ratelimit_brain_vote: str = Field(
        default="120/hour", description="脑攀解法赞踩投票限速（按用户/IP）"
    )
    ratelimit_avatar: str = Field(default="10/hour", description="头像上传限速")
    ratelimit_image_upload: str = Field(default="60/hour", description="主图上传限速")
    ratelimit_change_password: str = Field(
        default="10/hour", description="修改密码限速（按用户/IP）"
    )
    ratelimit_profile_update: str = Field(
        default="30/hour", description="更新昵称/个人简介限速（按用户/IP）"
    )
    # 浏览/搜索接口（POST /routes/search、GET /routes）：维度 = 已登录用户 OR 远端 IP
    # 双窗口策略：长窗口 120/分钟 给真实用户翻页/切筛选留足空间（≈ 2 req/s 平均），
    # 短窗口 20/5s 把脚本式高频遍历挡在 4 req/s 以下。命中即 429 + Retry-After。
    ratelimit_browse: str = Field(
        default="120/minute;20/5seconds",
        description="线路列表/搜索查询限速（按用户/IP；多窗口用分号叠加）",
    )
    # 轻读接口（cities / gyms list / route detail / comments）。这些查询便宜，
    # 但仍需要限流避免被脚本拖库式抓取。
    ratelimit_read: str = Field(
        default="240/minute",
        description="只读辅助接口限速（按用户/IP）",
    )
    ratelimit_beta_square: str = Field(
        default="240/minute",
        description="Beta 广场 feed 限速（按用户/IP）",
    )
    ratelimit_geo: str = Field(
        default="60/minute",
        description="IP 粗定位默认城市接口限速（按 IP）",
    )
    # 脑攀解法提交。允许同一用户反复推敲后重交，并在时间线保留每次记录。
    ratelimit_brain_solution: str = Field(
        default="120/hour",
        description="脑攀解法提交限速（按用户/IP）",
    )
    ratelimit_content_create: str = Field(
        default="30/hour",
        description="创建岩馆与线路接口限速（按用户/IP）",
    )
    ratelimit_feedback: str = Field(
        default="30/hour",
        description="站内问题反馈提交限速（按用户/IP）",
    )
    ratelimit_guestbook: str = Field(
        default="30/hour",
        description="全站留言墙发表/删除限速（按用户/IP）",
    )
    ratelimit_guestbook_like: str = Field(
        default="120/hour",
        description="全站留言墙点赞限速（按用户/IP）",
    )
    ratelimit_notification_write: str = Field(
        default="60/hour",
        description="站内通知已读标记与通知偏好更新限速（按用户/IP）",
    )
    ratelimit_gym_checkin: str = Field(
        default="30/minute",
        description="岩馆打卡与附近岩馆查询限速（按用户/IP）",
    )
    ratelimit_nearby_driving: str = Field(
        default="1/10second",
        description="附近岩馆驾车批量算路（百度 routematrix）限速（按用户/IP，仅实际调用百度时）",
    )
    baidu_map_global_qps: int = Field(
        default=25,
        ge=1,
        le=30,
        description="百度地图服务端全局限流 QPS（略低于账号 30/s 上限）",
    )
    baidu_map_daily_max_calls: int = Field(
        default=95_000,
        ge=1000,
        description="百度地图服务端日调用上限（略低于 10 万次/日）",
    )
    nearby_driving_cache_ttl_sec: int = Field(
        default=1800,
        ge=60,
        le=86400,
        description="驾车算路结果服务端网格缓存 TTL（秒）",
    )
    nearby_driving_cache_grid_decimals: int = Field(
        default=3,
        ge=2,
        le=4,
        description="算路缓存网格精度（小数位；3≈110m）",
    )
    ratelimit_beta_media: str = Field(
        default="20/hour",
        description="Beta 媒体上传会话限速（按用户/IP）",
    )
    ratelimit_climbing_plan_create: str = Field(
        default="30/hour",
        description="创建/编辑攀爬计划限速（按用户/IP）",
    )
    ratelimit_rocksam_proxy: str = Field(
        default="120/minute",
        description="浏览器岩点分割代理（/api/rocksam-proxy）限速（按用户/IP）",
    )

    # ---------- Beta 媒体（local | gcs | oss） ----------
    beta_media_storage: str = Field(
        default="local",
        description="Beta 媒体后端：local | gcs | oss",
    )
    beta_media_gcs_bucket: str = Field(default="", description="GCS bucket 名")
    beta_media_gcs_prefix: str = Field(
        default="dev",
        description="对象 key 前缀（gcs/oss），如 dev/ 或 prod/",
    )
    beta_media_public_base: str = Field(
        default="",
        description="公开读 URL 前缀（推荐 CDN 域名，非裸 OSS/GCS）",
    )
    beta_media_gcs_credentials_json: str = Field(
        default="",
        description="可选：GCS SA JSON 单行（否则用 GOOGLE_APPLICATION_CREDENTIALS）",
    )
    beta_media_oss_bucket: str = Field(default="", description="阿里云 OSS Bucket 名")
    beta_media_oss_endpoint: str = Field(
        default="",
        description="OSS Endpoint，如 oss-cn-hangzhou.aliyuncs.com",
    )
    beta_media_oss_prefix: str = Field(
        default="",
        description="OSS 对象前缀；空则沿用 BETA_MEDIA_GCS_PREFIX",
    )
    beta_media_oss_access_key_id: str = Field(default="", description="OSS AccessKey ID")
    beta_media_oss_access_key_secret: str = Field(
        default="",
        description="OSS AccessKey Secret",
    )
    beta_media_max_images: int = Field(default=4, ge=1, le=8)
    beta_media_max_video_seconds: int = Field(default=30, ge=1, le=120)
    beta_media_max_image_bytes: int = Field(default=8 * 1024 * 1024, ge=1)
    beta_media_max_video_bytes: int = Field(default=100 * 1024 * 1024, ge=1)
    beta_media_signed_url_ttl_sec: int = Field(default=900, ge=60, le=3600)

    # ---------- 投稿配额（0 = 不限制；admin 一律不计配额） ----------
    normal_daily_gym_quota: int = Field(
        default=1,
        ge=0,
        description="普通用户每日新建岩馆上限",
    )
    normal_daily_route_quota: int = Field(
        default=5,
        ge=0,
        description="普通用户每日新建线路上限",
    )
    uploader_daily_gym_quota: int = Field(
        default=3,
        ge=0,
        description="uploader 每日新建岩馆上限",
    )
    uploader_daily_route_quota: int = Field(
        default=30,
        ge=0,
        description="uploader 每日新建线路上限",
    )
    wechat_oauth_app_id: str = Field(
        default="",
        description="微信 OAuth AppId；留空则 /api/auth/oauth/wechat/start 返回 501",
    )
    wechat_miniprogram_app_id: str = Field(
        default="",
        description="微信小程序 AppId；留空则 /api/auth/wechat/miniprogram/login 返回 501",
    )
    wechat_miniprogram_app_secret: str = Field(
        default="",
        description="微信小程序 AppSecret",
    )
    mp_exchange_token_ttl_sec: int = Field(
        default=60,
        ge=15,
        le=300,
        description="小程序登录后注入 WebView Cookie 的一次性 exchange token 有效期（秒）",
    )

    gym_admin_monthly_route_quota: int = Field(
        default=40,
        ge=0,
        description=(
            "岩馆管理员在自己负责管理的岩馆内新建线路：每自然月（UTC）上限；"
            "此类创建不占 normal/uploader 的每日条数。0=不按此规则限制"
        ),
    )

    # ---------- 请求大小 ----------
    max_json_body_bytes: int = Field(
        default=1 * 1024 * 1024,
        description="非 multipart 请求体最大字节数（默认 1MB）。",
    )

    # ---------- 图片内容审核（调用同仓库 vision_service 视觉接口） ----------
    image_guard_mode: Literal["off", "on"] = Field(
        default="on",
        description=(
            "off=上传不调用视觉接口；"
            "on=必须先通过「是否岩壁」评分才落盘，低于阈值返回 422，服务不可用返回 503"
        ),
    )
    bouldering_api_base: str = Field(
        default="http://127.0.0.1:8010",
        description=(
            "视觉评分服务根地址；默认指向同仓库 vision_service（本地 8010 / 容器内 vision:8010）。"
            " 禁止使用已停用的 https://bouldering.dusts.me。"
        ),
    )
    bouldering_api_key: Optional[str] = Field(
        default=None,
        description=(
            "vision_service partner key（可选）；本服务默认未启用鉴权，仅在配置了"
            " VISION_API_KEYS_JSON 时才需填入。"
        ),
    )
    image_guard_approve_threshold: float = Field(
        default=0.55,
        ge=0.0,
        le=1.0,
        description="score >= 阈值才允许上传落盘；低于阈值返回 422",
    )
    image_guard_timeout_ms: int = Field(
        default=3000,
        ge=500,
        le=10000,
        description="单次调用 vision 评分接口的总超时（毫秒）；超时返回 503",
    )

    @field_validator("bouldering_api_base")
    @classmethod
    def _reject_deprecated_bouldering_host(cls, v: str) -> str:
        base = (v or "").strip()
        if "bouldering.dusts.me" in base.lower():
            raise ValueError(
                "BOULDERING_API_BASE 不得使用已弃用的 bouldering.dusts.me；"
                "请改为 http://vision:8010（docker compose 内网）或 http://127.0.0.1:8010（本机）"
            )
        return base
    image_guard_circuit_window_sec: int = Field(
        default=60,
        ge=10,
        le=600,
        description="熔断器滚动窗口长度",
    )
    image_guard_circuit_fail_rate: float = Field(
        default=0.5,
        gt=0.0,
        le=1.0,
        description="熔断器在窗口内失败率超过此值时跳过远端调用，直接走回退",
    )
    image_guard_circuit_min_samples: int = Field(
        default=5,
        ge=1,
        le=200,
        description="熔断器至少要观察到这么多次调用才可能熔断（避免冷启动误熔断）",
    )

    # ---------- IP 粗定位（用于首页默认城市，不使用浏览器定位权限） ----------
    ip_geo_enabled: bool = Field(
        default=True,
        description="是否启用请求 IP 粗略定位默认城市；关闭后接口返回空城市。",
    )
    ip_geo_url_template: str = Field(
        default="https://ipwho.is/{ip}",
        description="IP 粗定位服务 URL 模板；必须包含 {ip}。默认使用无密钥 HTTPS 服务。",
    )
    ip_geo_timeout_ms: int = Field(
        default=1200,
        ge=300,
        le=5000,
        description="IP 粗定位 HTTP 超时（毫秒）。",
    )
    ip_geo_provider: str = Field(
        default="auto",
        description=(
            "IP 定位来源：auto=已配置百度服务端 AK 时优先百度，否则 ip2region/HTTP；"
            "baidu / http / ip2region 可强制单一来源。"
        ),
    )
    ip2region_xdb_path: str = Field(
        default="",
        description="ip2region v4 xdb 文件路径；空则尝试 backend/data/ip2region_v4.xdb。",
    )
    baidu_map_server_ak: str = Field(
        default="",
        description="百度地图「服务端」AK，用于普通 IP 定位 API；勿与前端浏览器端 AK 混用。",
    )
    baidu_ip_geo_coor: str = Field(
        default="bd09ll",
        description="百度 IP 定位返回坐标类型：bd09ll（与站内百度地图选点一致）或 gcj02。",
    )

    # ---------- 公开站点 URL（OG / 分享卡片 canonical；应与浏览器访问域名一致，勿尾随斜杠）----------
    public_site_url: str = Field(
        default="http://127.0.0.1:5173",
        description="前端 canonical 根 URL；用于 og:url 与把 /uploads/* 拼成绝对 og:image。prod 须设为真实站点域名。",
    )
    google_site_verification: str = Field(
        default="",
        description="Google Search Console 验证 token（meta content）；为空则不输出。",
    )
    bing_site_verification: str = Field(
        default="",
        description="Bing Webmaster 验证 token（meta msvalidate.01）；为空则不输出。",
    )
    baidu_site_verification: str = Field(
        default="",
        description="百度站长验证 token（meta baidu-site-verification）；为空则不输出。",
    )

    @property
    def public_site_url_normalized(self) -> str:
        return self.public_site_url.strip().rstrip("/")

    @property
    def origins_list(self) -> List[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]

    @property
    def trusted_hosts_list(self) -> List[str]:
        return [h.strip() for h in self.trusted_hosts.split(",") if h.strip()]

    @property
    def effective_cookie_secure(self) -> bool:
        if self.cookie_secure is not None:
            return self.cookie_secure
        return self.env == "prod"

    @model_validator(mode="after")
    def _validate_prod(self) -> "Settings":
        if self.env != "prod":
            return self

        problems: List[str] = []
        if self.jwt_secret == _DEFAULT_DEV_JWT_SECRET or len(self.jwt_secret) < 32:
            problems.append(
                "JWT_SECRET 在 prod 下必须显式覆盖为 >= 32 字符的强随机串"
            )
        if self.auto_seed:
            problems.append(
                "AUTO_SEED 在 prod 下必须为 false，否则会写入公开的种子弱口令账号"
            )
        if "*" in self.trusted_hosts_list:
            problems.append(
                "TRUSTED_HOSTS 在 prod 下必须显式配置真实域名，禁止使用 *"
            )
        for origin in self.origins_list:
            if "localhost" in origin or "127.0.0.1" in origin:
                problems.append(f"ALLOWED_ORIGINS 在 prod 下不应包含开发地址：{origin}")
        if self.cookie_samesite == "none" and not self.effective_cookie_secure:
            problems.append("cookie_samesite=none 时 cookie_secure 必须为 true")
        if self.image_guard_mode == "on" and not self.bouldering_api_base.strip():
            problems.append(
                "image_guard_mode=on 时必须配置 BOULDERING_API_BASE（视觉评分服务地址，"
                "必须是同 docker 网络内的 http://vision:8010，不得使用 bouldering.dusts.me）"
            )
        if self.env == "prod" and self.image_guard_mode == "on":
            if not (self.bouldering_api_key or "").strip():
                problems.append(
                    "BOULDERING_API_KEY 在 prod 下必须配置（与 vision 容器 VISION_API_KEYS_JSON 中的 key 一致；"
                    "浏览器经 /api/rocksam-proxy 代理，公网 /rocksam 已关闭）"
                )
        if "bouldering.dusts.me" in self.bouldering_api_base.lower():
            problems.append(
                "BOULDERING_API_BASE 不得使用已弃用的 bouldering.dusts.me；"
                "请改为 http://vision:8010"
            )

        if problems:
            raise ValueError("生产配置不安全：\n - " + "\n - ".join(problems))
        return self


settings = Settings()
