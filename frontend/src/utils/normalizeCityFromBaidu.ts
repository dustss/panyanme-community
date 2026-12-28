/** 将百度 LocalSearch 返回的城市/地址规范为常用简称（如「北京市」→「北京」）。 */
export function normalizeCityFromBaidu(baiduCity: string, address?: string): string {
  const stripSuffix = (s: string): string => {
    if (!s) return s;
    if (s.endsWith("市") || s.endsWith("县")) return s.slice(0, -1);
    if (s.endsWith("州") && s.length > 1) return s.slice(0, -1);
    return s;
  };

  const raw = (baiduCity || "").trim();
  if (raw) return stripSuffix(raw);

  const addr = (address || "").trim();
  const m = addr.match(/([\u4e00-\u9fa5]{2,}?)[市县]/);
  if (m?.[1]) return stripSuffix(m[1]);

  return "";
}
