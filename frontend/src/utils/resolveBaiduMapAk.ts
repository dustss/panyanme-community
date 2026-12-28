/** 自托管实例使用自己的浏览器端 AK。未配置时关闭百度地图选点。 */
export function resolveBaiduMapAk(): string {
  return (import.meta.env.VITE_BAIDU_MAP_AK as string | undefined)?.trim() ?? "";
}
