/** 动态加载百度地图 JavaScript API v3（全局 `window.BMap`）。同一页面只加载一次。 */

let loadPromise: Promise<unknown> | null = null;

export function loadBaiduMap(ak: string): Promise<unknown> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("no window"));
  }
  const w = window as Window & { BMap?: unknown; __icBaiduMapCallback?: () => void };
  if (w.BMap) {
    return Promise.resolve(w.BMap);
  }
  if (loadPromise) {
    return loadPromise;
  }
  loadPromise = new Promise((resolve, reject) => {
    w.__icBaiduMapCallback = () => {
      if (w.BMap) {
        resolve(w.BMap);
      } else {
        reject(new Error("BMap missing after load"));
      }
      try {
        delete w.__icBaiduMapCallback;
      } catch {
        w.__icBaiduMapCallback = undefined;
      }
    };
    const s = document.createElement("script");
    s.async = true;
    s.src = `https://api.map.baidu.com/api?v=3.0&ak=${encodeURIComponent(ak)}&callback=__icBaiduMapCallback`;
    s.onerror = () => {
      loadPromise = null;
      reject(new Error("script error"));
    };
    document.head.appendChild(s);
  });
  return loadPromise;
}
