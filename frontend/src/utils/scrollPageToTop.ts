/** 进入新页面时滚到顶部（兼容 window 与可滚动 main 容器） */
export function scrollPageToTop(): void {
  if (typeof window === "undefined") return;
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
  document.querySelector("main")?.scrollTo?.(0, 0);
}
