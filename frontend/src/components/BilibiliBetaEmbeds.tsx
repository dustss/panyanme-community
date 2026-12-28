interface BilibiliVideo {
  originalUrl: string;
  embedUrl: string | null;
  label: string;
}

const URL_PATTERN = /https?:\/\/[^\s<>"']+/gi;

function trimTrailingPunctuation(url: string) {
  return url.replace(/[),.;!?]+$/g, "");
}

function positivePage(raw: string | null) {
  if (!raw) return null;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? String(value) : null;
}

function toBilibiliVideo(rawUrl: string): BilibiliVideo | null {
  const originalUrl = trimTrailingPunctuation(rawUrl);

  try {
    const url = new URL(originalUrl);
    const hostname = url.hostname.toLowerCase();

    if (hostname === "b23.tv") {
      return {
        originalUrl,
        embedUrl: null,
        label: "B站短链",
      };
    }

    if (hostname !== "bilibili.com" && !hostname.endsWith(".bilibili.com")) {
      return null;
    }

    const videoId = url.pathname
      .split("/")
      .filter(Boolean)
      .find((segment) => /^BV[0-9A-Za-z]+$|^av\d+$/i.test(segment));

    if (!videoId) return null;

    const params = new URLSearchParams({ autoplay: "0" });
    if (/^BV/i.test(videoId)) {
      params.set("bvid", videoId);
    } else {
      params.set("aid", videoId.replace(/^av/i, ""));
    }

    const page = positivePage(url.searchParams.get("p"));
    if (page) params.set("page", page);

    return {
      originalUrl,
      embedUrl: `https://player.bilibili.com/player.html?${params.toString()}`,
      label: videoId,
    };
  } catch {
    return null;
  }
}

function extractBilibiliVideos(text: string) {
  const seen = new Set<string>();
  const videos: BilibiliVideo[] = [];

  for (const match of text.matchAll(URL_PATTERN)) {
    const video = toBilibiliVideo(match[0]);
    if (!video || seen.has(video.originalUrl)) continue;
    seen.add(video.originalUrl);
    videos.push(video);
  }

  return videos;
}

export function BilibiliBetaEmbeds({ text }: { text: string }) {
  const videos = extractBilibiliVideos(text);
  if (videos.length === 0) return null;

  return (
    <div className="mt-3 space-y-3">
      {videos.map((video) => (
        <div
          key={video.originalUrl}
          className="overflow-hidden rounded-xl border border-ink-200 bg-ink-50"
        >
          {video.embedUrl ? (
            <iframe
              src={video.embedUrl}
              title={`B站 Beta 视频：${video.label}`}
              className="aspect-video w-full"
              loading="lazy"
              allow="fullscreen; picture-in-picture"
              allowFullScreen
              referrerPolicy="no-referrer"
            />
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
            <span className="font-medium text-ink-700">B站 Beta 视频</span>
            <a
              href={video.originalUrl}
              target="_blank"
              rel="noreferrer"
              className="text-ink-600 underline-offset-2 hover:text-ink-900 hover:underline"
            >
              打开原链接
            </a>
          </div>
        </div>
      ))}
    </div>
  );
}
