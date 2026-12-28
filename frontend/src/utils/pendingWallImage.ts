/** 从「新建线路」入口选图后、进入新建页前暂存墙图文件（保留用户手势链） */
let pending: File | null = null;

export function setPendingWallImage(file: File): void {
  pending = file;
}

export function consumePendingWallImage(): File | null {
  const f = pending;
  pending = null;
  return f;
}
