/** 浏览器 `<img>` 普遍无法解码 HEIC；在此识别需转码的文件 */
export function isLikelyHeic(file: File): boolean {
  const t = (file.type || "").toLowerCase();
  if (t === "image/heic" || t === "image/heif") return true;
  return /\.(heic|heif)$/i.test(file.name || "");
}

/**
 * 将 HEIC/HEIF 转为 JPEG，便于 `<img>` / Canvas / react-easy-crop 使用。
 * 非 HEIC 文件原样返回。按需动态加载 `heic2any`，避免拖慢首屏。
 */
export async function ensureWallImageDisplayable(file: File): Promise<File> {
  if (!isLikelyHeic(file)) return file;
  const { default: heic2any } = await import("heic2any");
  const converted = await heic2any({
    blob: file,
    toType: "image/jpeg",
    quality: 0.92,
  });
  const blob = Array.isArray(converted) ? converted[0] : converted;
  const stem = file.name.replace(/\.[^.]+$/i, "") || "wall";
  return new File([blob], `${stem}.jpg`, { type: "image/jpeg" });
}
