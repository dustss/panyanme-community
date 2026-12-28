/** 墙图上传 accept：独立模块，避免 Header / 入口链接静态打进岩点编辑器。 */
export const WALL_IMAGE_ACCEPT =
  "image/png,image/jpeg,image/webp,image/bmp,image/heic,image/heif" as const;

/** 确认线路主图前，至少需要选中的岩点数。 */
export const MIN_ROUTE_HOLDS_FOR_MAIN_IMAGE = 5;
