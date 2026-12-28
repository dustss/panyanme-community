import { useState } from "react";
import { publicPath } from "../config/site";

interface Props {
  /** 站内路径，如 `/routes/xxx` */
  path: string;
  label?: string;
  className?: string;
  /** 与链接一并复制到剪贴板的文案（可选） */
  shareText?: string;
}

/**
 * 将可分享 URL 写入剪贴板（与 OG 使用相同 canonical 根：VITE_PUBLIC_SITE_URL 或当前 origin）。
 */
export function ShareLinkButton({
  path,
  label = "复制链接",
  className,
  shareText,
}: Props) {
  const [done, setDone] = useState(false);
  const url = publicPath(path);

  return (
    <button
      type="button"
      className={className ?? "btn text-xs"}
      onClick={async () => {
        try {
          const text = shareText ? `${shareText}\n${url}` : url;
          await navigator.clipboard.writeText(text);
          setDone(true);
          window.setTimeout(() => setDone(false), 2000);
        } catch {
          window.prompt("请手动复制链接：", url);
        }
      }}
    >
      {done ? "已复制" : label}
    </button>
  );
}
