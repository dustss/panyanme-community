import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

// 前端 dev：5173；本站 API 默认 8000。岩点分割经 /api/rocksam-proxy 走 backend 代理。
export default defineConfig(({ mode }) => {
  const rootDir = __dirname;
  const env = loadEnv(mode, rootDir, "");
  const siteUrl =
    (env.VITE_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "") ||
    "http://127.0.0.1:5173";
  const siteVerificationTags = [
    env.VITE_GOOGLE_SITE_VERIFICATION
      ? `<meta name="google-site-verification" content="${env.VITE_GOOGLE_SITE_VERIFICATION}" />`
      : "",
    env.VITE_BING_SITE_VERIFICATION
      ? `<meta name="msvalidate.01" content="${env.VITE_BING_SITE_VERIFICATION}" />`
      : "",
    env.VITE_BAIDU_SITE_VERIFICATION
      ? `<meta name="baidu-site-verification" content="${env.VITE_BAIDU_SITE_VERIFICATION}" />`
      : "",
  ]
    .filter(Boolean)
    .join("\n    ");

  return {
    optimizeDeps: {
      exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/util"],
    },
    plugins: [
      react(),
      {
        name: "inject-public-site-url",
        transformIndexHtml(html: string) {
          return html
            .replaceAll("__ICW_PUBLIC_SITE_URL__", siteUrl)
            .replace("__ICW_SITE_VERIFICATION_TAGS__", siteVerificationTags);
        },
      },
    ],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "src"),
      },
    },
    server: {
      port: 5173,
      proxy: {
        "/api": {
          target: "http://127.0.0.1:8000",
          changeOrigin: false,
        },
        "/uploads": {
          target: "http://127.0.0.1:8000",
          changeOrigin: false,
        },
        "/robots.txt": {
          target: "http://127.0.0.1:8000",
          changeOrigin: false,
        },
        "/sitemap.xml": {
          target: "http://127.0.0.1:8000",
          changeOrigin: false,
        },
      },
    },
  };
});
