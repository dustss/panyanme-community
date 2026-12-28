import { useState } from "react";
import clsx from "clsx";
import type { BetaMediaOut } from "../types";

function mediaSrc(url: string) {
  return url;
}

function BetaPreviewVideo({ vid }: { vid: BetaMediaOut }) {
  const [loadError, setLoadError] = useState(false);
  return (
    <div className="overflow-hidden rounded-lg border border-ink-200 bg-ink-900">
      {loadError ? (
        <p className="flex aspect-video max-h-48 items-center justify-center px-3 text-center text-[11px] text-white/80">
          视频加载失败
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
          className="aspect-video w-full max-h-48"
          onError={() => setLoadError(true)}
        />
      )}
    </div>
  );
}

export function BetaMediaPreview({ media }: { media: BetaMediaOut[] }) {
  if (media.length === 0) return null;

  const images = media.filter((m) => m.kind === "image");
  const videos = media.filter((m) => m.kind === "video");

  return (
    <div className="mt-2 space-y-2">
      {images.length > 0 && (
        <div className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {images.map((img) => (
            <img
              key={img.id}
              src={mediaSrc(img.thumb_url || img.public_url)}
              alt=""
              className="h-20 w-28 shrink-0 rounded-lg border border-ink-200 object-cover bg-ink-100"
            />
          ))}
        </div>
      )}
      {videos.map((vid) => (
        <BetaPreviewVideo key={vid.id} vid={vid} />
      ))}
    </div>
  );
}

export function FeedActionBadge({
  label,
  tone = "default",
}: {
  label: string;
  tone?: "default" | "beta" | "upload" | "checkin";
}) {
  return (
    <span
      className={clsx(
        "inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium",
        tone === "beta" && "bg-sky-50 text-sky-800",
        tone === "upload" && "bg-violet-50 text-violet-800",
        tone === "checkin" && "bg-emerald-50 text-emerald-800",
        tone === "default" && "bg-ink-100 text-ink-700",
      )}
    >
      {label}
    </span>
  );
}
