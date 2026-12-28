/** 与 backend/app/beta_media_storage.normalize_beta_media_content_type 对齐 */
export function inferBetaMediaContentType(
  file: File,
  kind: "image" | "video"
): string {
  const raw = (file.type || "").trim().toLowerCase();
  if (raw && raw !== "application/octet-stream" && raw !== "binary/octet-stream") {
    return raw;
  }
  const name = file.name.toLowerCase();
  if (kind === "video") {
    if (name.endsWith(".mov")) return "video/quicktime";
    if (name.endsWith(".mp4") || name.endsWith(".m4v")) return "video/mp4";
    if (name.endsWith(".webm")) return "video/webm";
  } else {
    if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
    if (name.endsWith(".png")) return "image/png";
    if (name.endsWith(".webp")) return "image/webp";
    if (name.endsWith(".heic")) return "image/heic";
    if (name.endsWith(".heif")) return "image/heif";
  }
  return raw || "application/octet-stream";
}
