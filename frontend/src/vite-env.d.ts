/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_ROCKSAM_BASE_URL?: string;
  readonly VITE_ROCKSAM_API_KEY?: string;
  /** 分享链接、canonical 根；生产可设为 https://你的域名 */
  readonly VITE_PUBLIC_SITE_URL?: string;
  /** 百度地图开放平台「浏览器端」AK；用于岩馆表单的地点检索（需配置 Referer 白名单） */
  readonly VITE_BAIDU_MAP_AK?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
