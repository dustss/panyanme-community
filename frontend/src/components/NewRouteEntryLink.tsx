import { useRef, type ComponentProps, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { WALL_IMAGE_ACCEPT } from "../constants/wallImage";
import { setPendingWallImage } from "../utils/pendingWallImage";

type Props = ComponentProps<typeof Link> & {
  /** 为 false 时与普通 Link 相同（如未登录跳转登录页） */
  pickWallFirst?: boolean;
};

export function NewRouteEntryLink({
  pickWallFirst = true,
  onClick,
  to,
  children,
  ...rest
}: Props) {
  const nav = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);

  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || !pickWallFirst) return;
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    inputRef.current?.click();
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setPendingWallImage(f);
    const dest = typeof to === "string" ? to : "/routes/new";
    nav(dest);
  };

  return (
    <>
      <Link to={to} onClick={handleClick} {...rest}>
        {children}
      </Link>
      {pickWallFirst && (
        <input
          ref={inputRef}
          type="file"
          accept={WALL_IMAGE_ACCEPT}
          hidden
          aria-hidden
          tabIndex={-1}
          onChange={handleFile}
        />
      )}
    </>
  );
}
