import { Link } from "react-router-dom";
import { APP_ICON_PATH, SITE_NAME } from "../config/site";

interface Props {
  /** 是否显示站点名称文字 */
  showName?: boolean;
  className?: string;
  iconClassName?: string;
  nameClassName?: string;
}

export function SiteLogo({
  showName = true,
  className = "flex items-center gap-2 shrink-0",
  iconClassName = "h-8 w-8 rounded-lg object-cover",
  nameClassName = "hidden text-sm font-semibold sm:inline",
}: Props) {
  return (
    <Link to="/" className={className} aria-label={SITE_NAME}>
      <img src={APP_ICON_PATH} alt="" className={iconClassName} width={32} height={32} />
      {showName && <span className={nameClassName}>{SITE_NAME}</span>}
    </Link>
  );
}
