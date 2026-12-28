/** Canvas 裁剪：用于本地 blob/ObjectURL，无跨域污点问题 */
export async function blobFromCroppedCanvas(
  imageSrc: string,
  pixelCrop: { x: number; y: number; width: number; height: number },
  mime: string = "image/webp",
  quality = 0.94
): Promise<Blob> {
  const image = await loadHtmlImage(imageSrc);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(pixelCrop.width));
  canvas.height = Math.max(1, Math.round(pixelCrop.height));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建画布上下文");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    image,
    pixelCrop.x,
    pixelCrop.y,
    pixelCrop.width,
    pixelCrop.height,
    0,
    0,
    canvas.width,
    canvas.height
  );
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("导出图片失败"))), mime, quality);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve(image));
    image.addEventListener("error", () => reject(new Error("图片加载失败")));
    image.decoding = "async";
    image.src = src;
  });
}
