import clsx from "clsx";
import { IconClickHint } from "./IconClickHint";

interface Props {
  completed: boolean;
  tryCount: number;
  comment: string | null | undefined;
}

function IconCheckCircle({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className={className} aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
      />
    </svg>
  );
}

function IconHeart({ filled, className }: { filled: boolean; className?: string }) {
  if (filled) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
        <path d="M11.645 20.91l-.007-.003-.022-.012a15.247 15.247 0 01-.383-.218 25.18 25.18 0 01-4.244-3.17C4.688 15.36 2.25 12.174 2.25 8.25 2.25 5.322 4.714 3 7.688 3A5.5 5.5 0 0112 5.052 5.5 5.5 0 0116.313 3c2.973 0 5.437 2.322 5.437 5.25 0 3.925-2.438 7.111-4.739 9.256a25.175 25.175 0 01-4.244 3.17l-.022.012-.007.003-.002.001h-.002z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className={className} aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z"
      />
    </svg>
  );
}

function IconChat({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className={className} aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337L5.05 21l1.395-3.72C5.512 15.042 5 13.574 5 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z"
      />
    </svg>
  );
}

function IconClock({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className={className} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}

const HINT_ROW_COMPLETED =
  "这条线路是否已标记为「攀爬完成」。绿色表示已完成，灰色表示尚未标记。";
const HINT_ROW_TRIED = "这条线路的尝试次数。实心红心表示已 Try 过，空心表示尚未尝试。";
const HINT_ROW_COMMENT =
  "是否在这条线路下发表过 Beta / 评论。有文字时右侧为你的内容摘要；仅图标表示暂无内容。";
const HINT_UPDATED_AT = "本条互动记录（完成 / Try / Beta / 评论）最后一次更新的时间。";

/** 互动记录卡片底部：完成 / Try / Beta；点击图标查看含义（在卡片链接内需阻止冒泡） */
export function InteractionStatusBadges({ completed, tryCount, comment }: Props) {
  const trimmed = comment?.trim();
  const tried = tryCount > 0;

  const iconBtn =
    "rounded-md p-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-ink-400 hover:bg-ink-100";

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-3">
      <IconClickHint
        label="完成状态"
        ariaLabel={`完成状态：${completed ? "已标记完成" : "尚未标记"}。点击可查看说明`}
        hint={HINT_ROW_COMPLETED}
        buttonClassName={clsx(iconBtn, completed ? "text-emerald-700" : "text-ink-400")}
      >
        <IconCheckCircle className="h-4 w-4 shrink-0" />
      </IconClickHint>

      <IconClickHint
        label="尝试状态"
        ariaLabel={`尝试状态：${tried ? `已尝试 ${tryCount} 次` : "尚未尝试"}。点击可查看说明`}
        hint={HINT_ROW_TRIED}
        buttonClassName={clsx(iconBtn, tried ? "text-rose-600" : "text-ink-400")}
      >
        <IconHeart filled={tried} className="h-4 w-4 shrink-0" />
      </IconClickHint>

      {trimmed ? (
        <span className="inline-flex min-w-0 max-w-full items-center gap-1 text-ink-700">
          <IconClickHint
            label="Beta / 评论"
            ariaLabel="已发布 Beta / 评论。点击图标可查看含义说明"
            hint={HINT_ROW_COMMENT}
            buttonClassName={clsx(iconBtn, "text-ink-500")}
          >
            <IconChat className="h-4 w-4 shrink-0" />
          </IconClickHint>
          <span className="truncate text-xs">{trimmed}</span>
        </span>
      ) : (
        <IconClickHint
          label="Beta / 评论"
          ariaLabel="暂无 Beta / 评论。点击可查看说明"
          hint={HINT_ROW_COMMENT}
          buttonClassName={clsx(iconBtn, "text-ink-400")}
        >
          <IconChat className="h-4 w-4 shrink-0" />
        </IconClickHint>
      )}
    </div>
  );
}

/** 更新时间：时钟图标可点击查看说明 */
export function InteractionUpdatedRow({ iso }: { iso: string }) {
  const text = new Date(iso).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  return (
    <div className="mt-2 flex items-center gap-1 text-[11px] font-medium text-ink-600">
      <IconClickHint
        label="记录时间"
        ariaLabel={`记录时间：${text}。点击可查看说明`}
        hint={HINT_UPDATED_AT}
        placement="top"
        buttonClassName="rounded-md p-0.5 text-ink-400 hover:bg-ink-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ink-400"
      >
        <IconClock className="h-3.5 w-3.5 shrink-0" />
      </IconClickHint>
      <time dateTime={iso} title={text}>
        {text}
      </time>
    </div>
  );
}
