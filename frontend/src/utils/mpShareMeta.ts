/** 小程序分享卡片元数据（由详情页写入，MpShareSync 读取） */

export interface MpShareMeta {
  path: string;
  title: string;
}

let current: MpShareMeta | null = null;

export function setMpShareMeta(meta: MpShareMeta | null): void {
  current = meta;
}

export function getMpShareMeta(): MpShareMeta | null {
  return current;
}
