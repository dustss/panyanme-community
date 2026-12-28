import { useState } from "react";
import type { BetaMediaOut } from "../types";
import { publicPath } from "../config/site";

export interface BetaMediaShareContext {
  routePath: string;
  routeTitle: string;
  gymName: string;
  difficulty: string;
  betaAuthor: string;
  betaUserId: string;
}

function mediaSrc(url: string) {
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("/")) {
    return url;
  }
  return url;
}

function buildBetaSharePayload(share: BetaMediaShareContext) {
  const titlePart = share.routeTitle.trim() || "未命名线路";
  const routeLabel = `${share.difficulty} · ${share.gymName} · ${titlePart}`;
  const authorLine = `@${share.betaAuthor} 的 Beta 视频`;
  const hash = `beta-${share.betaUserId}`;
  const url = publicPath(`${share.routePath}#${hash}`);
  const clipboardText = `【线路 Beta】${routeLabel}\n${authorLine}\n${url}`;
  return { routeLabel, authorLine, url, clipboardText, hash };
}

function BetaVideoPlayer({
  vid,
  share,
}: {
  vid: BetaMediaOut;
  share?: BetaMediaShareContext;
}) {
  const [shareDone, setShareDone] = useState(false);

  const handleShare = async () => {
    if (!share) return;
    const payload = buildBetaSharePayload(share);
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({
          title: payload.routeLabel,
          text: payload.authorLine,
          url: payload.url,
        });
        return;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(payload.clipboardText);
      setShareDone(true);
      window.setTimeout(() => setShareDone(false), 2000);
    } catch {
      window.prompt("请手动复制分享内容：", payload.clipboardText);
    }
  };

  const [loadError, setLoadError] = useState(false);

  return (
    <div className="overflow-hidden rounded-xl border border-ink-200 bg-ink-900">
      {loadError ? (
        <p className="aspect-video flex items-center justify-center px-4 text-center text-xs text-white/80">
          视频加载失败，请检查网络或稍后重试
        </p>
      ) : (
        <video
          src={mediaSrc(vid.public_url)}
          poster={vid.thumb_url ? mediaSrc(vid.thumb_url) : undefined}
          controls
          controlsList="nodownload noremoteplayback"
          disablePictureInPicture
          playsInline
          preload="metadata"
          className="aspect-video w-full"
          onError={() => setLoadError(true)}
        />
      )}
      {share && (
        <div className="flex items-center justify-between gap-2 border-t border-white/10 px-3 py-2">
          <p className="min-w-0 truncate text-[11px] text-white/70">
            {share.difficulty} · {share.gymName}
          </p>
          <button
            type="button"
            onClick={() => void handleShare()}
            className="shrink-0 rounded-md bg-white/10 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/20"
          >
            {shareDone ? "已复制" : "分享 Beta"}
          </button>
        </div>
      )}
    </div>
  );
}

export function betaCommentAnchorId(userId: string) {
  return `beta-${userId}`;
}

export function BetaMediaGallery({
  media,
  share,
}: {
  media: BetaMediaOut[];
  share?: BetaMediaShareContext;
}) {
  if (!media.length) return null;

  const images = media.filter((m) => m.kind === "image");
  const videos = media.filter((m) => m.kind === "video");

  return (
    <div className="mt-2 space-y-2">
      {images.length > 0 && (
        <div
          className={images.length === 1 ? "grid grid-cols-1" : "grid grid-cols-2 gap-2"}
        >
          {images.map((img) => (
            <a
              key={img.id}
              href={mediaSrc(img.public_url)}
              target="_blank"
              rel="noreferrer"
              className="block overflow-hidden rounded-lg border border-ink-200 bg-ink-50"
            >
              <img
                src={mediaSrc(img.thumb_url || img.public_url)}
                alt=""
                className="aspect-[4/3] w-full object-cover"
                loading="lazy"
              />
            </a>
          ))}
        </div>
      )}
      {videos.map((vid) => (
        <BetaVideoPlayer key={vid.id} vid={vid} share={share} />
      ))}
    </div>
  );
}
