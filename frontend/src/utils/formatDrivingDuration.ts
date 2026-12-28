/** 展示驾车耗时（秒）；优先使用百度返回的文案。 */
export function formatDrivingDuration(
  seconds: number | null | undefined,
  text?: string | null
): string {
  const trimmed = (text || "").trim();
  if (trimmed) return trimmed;
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return "";
  const s = Math.round(seconds);
  if (s < 60) return "1 分钟内";
  const mins = Math.floor(s / 60);
  if (mins < 60) return `${mins} 分钟`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hours} 小时 ${rem} 分钟` : `${hours} 小时`;
}
