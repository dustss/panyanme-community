/** 移动端五 Tab 壳内、底栏可见的一级路径（未登录也应可自由切换） */
const MOBILE_TAB_PATHS = new Set(["/gyms", "/routes", "/feed", "/messages", "/my"]);

export function isMobileTabPath(pathname: string): boolean {
  return MOBILE_TAB_PATHS.has(pathname);
}

/** 游客可浏览的详情页（401 时不整页跳转登录） */
function isGuestBrowsableDetail(pathname: string): boolean {
  if (/^\/gyms\/[^/]+$/.test(pathname) && pathname !== "/gyms/new") return true;
  if (/^\/routes\/[^/]+$/.test(pathname)) return true;
  if (/^\/brain\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(pathname)) {
    return true;
  }
  return false;
}

/** 401 时不跳转独立登录页：留在当前页展示游客态 */
export function shouldStayOnPageWhenUnauthorized(pathname: string): boolean {
  return isMobileTabPath(pathname) || isGuestBrowsableDetail(pathname);
}
