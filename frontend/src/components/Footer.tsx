/**
 * 全站底部联系信息条。
 * 各页面在最外层使用 `flex flex-col min-h-screen` + `<main className="flex-1">`
 * 即可让 Footer 始终贴底；不强制 sticky，便于内容长时正常滚动。
 */
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useViewportLayout } from "../hooks/useViewportLayout";
import { SITE_NAME } from "../config/site";
import { beginnerFriendlyPath, difficultyPath, guidePath, guidesIndexPath } from "../utils/seoPaths";
import { siteUpdatesFeedPath } from "../utils/siteUpdatesFeedPath";

export function Footer() {
  const layout = useViewportLayout();
  const { hasRole } = useAuth();
  const hidePublicFeedbackLinks = hasRole("admin");

  if (layout === "mobile") return null;

  return (
    <footer className="mt-auto border-t border-ink-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-5 text-center text-xs text-ink-500 sm:flex-row sm:text-left">
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 sm:justify-start">
          <span>
            {SITE_NAME}
            <span className="mx-2 text-ink-300">|</span>
            浏览免登录，互动 / 上传请登录
          </span>
          <span className="text-ink-300 sm:inline">·</span>
          <Link to={beginnerFriendlyPath()} className="font-medium text-ink-800 hover:underline">
            新手友好线路
          </Link>
          <span className="text-ink-300 sm:inline">·</span>
          <Link to={difficultyPath("V0")} className="font-medium text-ink-800 hover:underline">
            V0 入门
          </Link>
          <span className="text-ink-300 sm:inline">·</span>
          <Link to={guidesIndexPath()} className="font-medium text-ink-800 hover:underline">
            攀岩指南
          </Link>
          <span className="text-ink-300 sm:inline">·</span>
          <Link
            to={guidePath("first-time-bouldering")}
            className="font-medium text-ink-800 hover:underline"
          >
            第一次去抱石馆
          </Link>
          <span className="text-ink-300 sm:inline">·</span>
          <Link to={siteUpdatesFeedPath(layout)} className="font-medium text-ink-800 hover:underline">
            站点更新
          </Link>
          <span className="text-ink-300 sm:inline">·</span>
          <a href="https://github.com/dustss/panyanme-community" className="font-medium text-ink-800 hover:underline">开源项目</a>
          {!hidePublicFeedbackLinks && (
            <>
              <span className="text-ink-300 sm:inline">·</span>
              <Link to="/my/settings#feedback" className="font-medium text-ink-800 hover:underline">
                问题反馈
              </Link>
            </>
          )}
        </div>
        <div className="flex flex-col items-center gap-1 sm:flex-row sm:items-center sm:gap-3">
          <Link to="/privacy" className="font-medium text-ink-800 hover:underline">
            隐私政策
          </Link>
          <span className="hidden text-ink-300 sm:inline">·</span>
          <Link to="/terms" className="font-medium text-ink-800 hover:underline">
            用户协议
          </Link>

        </div>
      </div>
    </footer>
  );
}
