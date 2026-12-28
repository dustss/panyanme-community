import axios from "axios";

export const api = axios.create({
  baseURL: "/api",
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

export interface ApiError {
  status: number;
  detail: string;
  retryAfterSec?: number;
}

function parseRetryAfterHeader(headers: Record<string, unknown>): number | undefined {
  const raw = headers["retry-after"] ?? headers["Retry-After"];
  if (raw == null) return undefined;
  const n = Number(String(raw).trim());
  return Number.isFinite(n) && n > 0 ? Math.ceil(n) : undefined;
}

function parseResponseErrorDetail(data: unknown, statusText: string): string {
  if (!data || typeof data !== "object") return statusText;
  const body = data as Record<string, unknown>;
  if (typeof body.detail === "string") return body.detail;
  if (Array.isArray(body.detail)) {
    const messages = body.detail
      .map((item) => {
        if (!item || typeof item !== "object") return "";
        const detail = item as Record<string, unknown>;
        if (typeof detail.msg !== "string") return "";
        return detail.msg.replace(/^Value error,\s*/i, "").trim();
      })
      .filter(Boolean);
    if (messages.length > 0) return [...new Set(messages)].join("；");
  }
  // FastAPI HTTPException(detail={...}) — keep JSON so callers can parse structured codes
  // (e.g. brain climb slots_full).
  if (body.detail && typeof body.detail === "object") {
    try {
      return JSON.stringify(body.detail);
    } catch {
      /* fall through */
    }
  }
  if (typeof body.message === "string") return body.message;
  if (typeof body.error === "string") return body.error;
  return statusText;
}

export function isApiUnauthorized(err: unknown): boolean {
  const e = err as Partial<ApiError> | null;
  return e?.status === 401;
}

type UnauthorizedHandler = () => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

/** Register a global handler for 401 responses (except auth bootstrap endpoints). */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

function shouldTriggerUnauthorized(url: string | undefined): boolean {
  if (!url) return true;
  const path = url.split("?")[0] ?? url;
  return (
    !path.endsWith("/auth/me") &&
    !path.endsWith("/auth/login") &&
    !path.endsWith("/auth/mp/exchange") &&
    !path.endsWith("/auth/wechat/miniprogram/login") &&
    !path.endsWith("/auth/wechat/miniprogram/bind")
  );
}

/** 把 TanStack Query / axios 链上的错误转成可读中文（尤其区分「后端未启动」） */
export function describeApiFailure(err: unknown, title: string): string {
  const e = err as Partial<ApiError> | null;
  const status = typeof e?.status === "number" ? e.status : -1;
  const detail = typeof e?.detail === "string" ? e.detail : "";
  const isProd = import.meta.env.PROD;
  if (status === 0) {
    if (isProd) {
      return `${title}：暂时无法连接服务，请稍后重试。`;
    }
    return `${title}：无法连接后端 API。请先在本机启动室内攀岩后端（默认监听 127.0.0.1:8000，与 Vite 的 /api 代理一致），详见仓库 README「本地启动」一节。`;
  }
  if (status === 502 || status === 503 || status === 504) {
    if (isProd) {
      if (detail.trim()) {
        return `${title}（HTTP ${status}）：${detail}`;
      }
      return `${title}（HTTP ${status}）：服务暂时不可用，请稍后重试。`;
    }
    return `${title}（HTTP ${status}）：网关或后端不可用。本地开发请先启动后端（uvicorn，默认 127.0.0.1:8000），详见 README「本地启动」。`;
  }
  if (status === 429) {
    const retrySec =
      typeof (e as ApiError).retryAfterSec === "number"
        ? (e as ApiError).retryAfterSec
        : undefined;
    if (retrySec != null && retrySec > 0) {
      return `${title}：请 ${retrySec} 秒后再试`;
    }
    const stripped = detail.replace(/^Rate limit exceeded:\s*/i, "").trim();
    if (stripped && stripped !== detail) {
      return `${title}：${stripped}`;
    }
    return `${title}：请求过于频繁，请稍后再试`;
  }
  if (status === 500) {
    const generic =
      !detail.trim() ||
      detail.trim().toLowerCase() === "internal server error";
    if (generic) {
      if (isProd) {
        return `${title}（HTTP 500）：服务端暂时无法完成请求，请稍后重试。`;
      }
      return `${title}（HTTP 500）：服务端返回通用错误。本地开发多为后端未启动导致 Vite 代理 /api 失败：请先启动 uvicorn（127.0.0.1:8000）；若后端已在运行，请在其终端查看报错堆栈。`;
    }
    return `${title}（HTTP 500）：${detail}`;
  }
  if (status > 0 && detail) {
    // Structured FastAPI detail JSON — prefer .message for readable toast text
    if (detail.trim().startsWith("{")) {
      try {
        const parsed = JSON.parse(detail) as { message?: unknown };
        if (typeof parsed.message === "string" && parsed.message.trim()) {
          return `${title}（HTTP ${status}）：${parsed.message}`;
        }
      } catch {
        /* keep raw detail */
      }
    }
    return `${title}（HTTP ${status}）：${detail}`;
  }
  if (detail) {
    return `${title}：${detail}`;
  }
  return `${title}，请稍后重试`;
}

api.interceptors.response.use(
  (resp) => resp,
  (err) => {
    if (err.response) {
      const headers = err.response.headers as Record<string, unknown>;
      const detail = parseResponseErrorDetail(err.response.data, err.response.statusText);
      const retryAfterSec =
        err.response.status === 429 ? parseRetryAfterHeader(headers) : undefined;
      if (err.response.status === 401) {
        const reqUrl = typeof err.config?.url === "string" ? err.config.url : undefined;
        if (shouldTriggerUnauthorized(reqUrl)) {
          unauthorizedHandler?.();
        }
      }
      return Promise.reject<ApiError>({
        status: err.response.status,
        detail: typeof detail === "string" ? detail : JSON.stringify(detail),
        retryAfterSec,
      });
    }
    return Promise.reject<ApiError>({ status: 0, detail: err.message || "Network error" });
  }
);
