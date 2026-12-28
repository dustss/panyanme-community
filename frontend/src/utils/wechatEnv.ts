/** 检测是否运行在微信小程序 web-view 内 */

declare global {
  interface Window {
    __wxjs_environment?: string;
    wx?: {
      miniProgram?: {
        getEnv?: (cb: (res: { miniprogram?: boolean }) => void) => void;
        reLaunch?: (opts: { url: string }) => void;
        navigateTo?: (opts: { url: string }) => void;
        postMessage?: (opts: { data: Record<string, unknown> }) => void;
      };
    };
  }
}

/** 小程序壳通过 WebView URL 传入的能力版本（无参数视为 v1 旧壳） */
export const MP_SHELL_QUERY_KEY = "mp_shell";

let cachedIsMiniProgram: boolean | null = null;

/** 同步检测（web-view 注入后 __wxjs_environment 通常立即可用） */
export function isWechatMiniProgram(): boolean {
  if (typeof window === "undefined") return false;
  if (cachedIsMiniProgram !== null) return cachedIsMiniProgram;
  cachedIsMiniProgram = window.__wxjs_environment === "miniprogram";
  return cachedIsMiniProgram;
}

/** 异步确认（JSSDK 1.3.2+） */
export function detectWechatMiniProgram(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (isWechatMiniProgram()) return Promise.resolve(true);
  const getEnv = window.wx?.miniProgram?.getEnv;
  if (!getEnv) return Promise.resolve(false);
  return new Promise((resolve) => {
    getEnv((res) => {
      cachedIsMiniProgram = !!res.miniprogram;
      resolve(cachedIsMiniProgram);
    });
  });
}

/** 当前壳版本：旧壳无 mp_shell 参数时返回 1 */
export function getMiniProgramShellVersion(): number {
  if (!isWechatMiniProgram()) return 0;
  try {
    const raw = new URLSearchParams(window.location.search).get(MP_SHELL_QUERY_KEY);
    if (!raw) return 1;
    const v = parseInt(raw, 10);
    return Number.isFinite(v) && v > 0 ? v : 1;
  } catch {
    return 1;
  }
}

export function supportsMiniProgramShellV2(): boolean {
  return getMiniProgramShellVersion() >= 2;
}

export function hasMpProfileHint(): boolean {
  try {
    return new URLSearchParams(window.location.search).get("mp_profile") === "1";
  } catch {
    return false;
  }
}

/** 跳转小程序原生页（web-view 内 H5 调 wx.openLocation 等能力需经壳页面） */
export function navigateInMiniProgram(url: string): boolean {
  const navigateTo = window.wx?.miniProgram?.navigateTo;
  if (!navigateTo) return false;
  navigateTo({ url });
  return true;
}

/** 跳转小程序绑定老账号页 */
export function navigateToMiniProgramBind(): boolean {
  if (supportsMiniProgramShellV2()) {
    const resume = window.location.pathname + window.location.search;
    return navigateInMiniProgram(
      `/pages/bootstrap/bootstrap?mode=bind&from=webview&resume=${encodeURIComponent(resume)}`,
    );
  }
  return navigateInMiniProgram("/pages/bootstrap/bootstrap?mode=bind");
}

/**
 * 在 WebView 内请求登录：v2 壳 navigateTo 并带回 resume；v1 壳 reLaunch（与旧版一致）。
 */
export function requestMiniProgramLogin(opts?: { auto?: boolean; step?: "profile" }): boolean {
  if (supportsMiniProgramShellV2()) {
    const resume = window.location.pathname + window.location.search;
    const params = new URLSearchParams();
    params.set("from", "webview");
    params.set("resume", resume);
    if (opts?.auto) params.set("auto", "1");
    if (opts?.step === "profile") params.set("step", "profile");
    if (navigateInMiniProgram(`/pages/bootstrap/bootstrap?${params.toString()}`)) {
      return true;
    }
  }
  relaunchMiniProgramLogin(opts);
  return false;
}

/** 触发小程序壳重新 wx.login（v1 壳及 v2 降级路径） */
export function relaunchMiniProgramLogin(opts?: { auto?: boolean; step?: "profile" }): void {
  let url = "/pages/bootstrap/bootstrap";
  const params = new URLSearchParams();
  if (opts?.auto) params.set("auto", "1");
  if (opts?.step === "profile") params.set("step", "profile");
  const qs = params.toString();
  if (qs) url += `?${qs}`;

  const reLaunch = window.wx?.miniProgram?.reLaunch;
  if (reLaunch) {
    reLaunch({ url });
    return;
  }
  window.location.href = "/mp-bootstrap?relogin=1";
}

/** 打开小程序内资料补全/编辑页 */
export function navigateToMiniProgramProfile(opts?: {
  focus?: "avatar" | "nickname";
  /** 已登录用户从「我的」页编辑（非首次引导） */
  edit?: boolean;
}): boolean {
  const params = new URLSearchParams();
  params.set("step", "profile");
  if (opts?.focus) params.set("focus", opts.focus);
  if (opts?.edit) params.set("edit", "1");

  if (supportsMiniProgramShellV2()) {
    const resume = window.location.pathname + window.location.search;
    params.set("from", "webview");
    params.set("resume", resume);
    return navigateInMiniProgram(`/pages/bootstrap/bootstrap?${params.toString()}`);
  }
  return navigateInMiniProgram(`/pages/bootstrap/bootstrap?${params.toString()}`);
}
