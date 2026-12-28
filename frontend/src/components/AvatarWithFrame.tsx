import clsx from "clsx";
import { getFrameStyle } from "../cosmetics";

interface Props {
  src: string | null | undefined;
  alt: string;
  fallbackLetter: string;
  frameKey?: string | null;
  sizeClass?: string;
}

function AvatarCore({
  src,
  alt,
  fallbackLetter,
  sizeClass,
}: Pick<Props, "src" | "alt" | "fallbackLetter" | "sizeClass">) {
  if (src) {
    return (
      <img
        src={src}
        alt={alt}
        className={clsx(sizeClass, "aspect-square shrink-0 max-w-none rounded-full object-cover")}
      />
    );
  }
  return (
    <span
      className={clsx(
        "grid aspect-square shrink-0 place-items-center rounded-full bg-ink-100 text-xs font-semibold text-ink-600",
        sizeClass
      )}
    >
      {fallbackLetter.slice(0, 1)}
    </span>
  );
}

/** sizeClass 示例：`h-8 w-8` */
export function AvatarWithFrame({
  src,
  alt,
  fallbackLetter,
  frameKey,
  sizeClass = "h-8 w-8",
}: Props) {
  const style = getFrameStyle(frameKey);
  const core = (
    <AvatarCore
      src={src}
      alt={alt}
      fallbackLetter={fallbackLetter}
      sizeClass={sizeClass}
    />
  );

  if (!style) {
    return <span className="inline-flex aspect-square shrink-0">{core}</span>;
  }

  if (style.variant === "gradient") {
    return (
      <span className={clsx("relative inline-flex aspect-square shrink-0", style.outer)}>
        {style.aura && (
          <span className={clsx(style.aura, "pointer-events-none")} aria-hidden />
        )}
        {style.accent && (
          <span className={clsx(style.accent, "pointer-events-none z-20")} aria-hidden />
        )}
        <span className={clsx(style.border, "relative z-10")}>{core}</span>
      </span>
    );
  }

  return (
    <span
      className={clsx(
        "relative inline-flex aspect-square shrink-0 items-center justify-center",
        style.outer
      )}
    >
      {style.aura && (
        <span className={clsx(style.aura, "pointer-events-none")} aria-hidden />
      )}
      {style.ring && (
        <span className={clsx(style.ring, "pointer-events-none")} aria-hidden />
      )}
      {style.accent && (
        <span className={clsx(style.accent, "pointer-events-none z-20")} aria-hidden />
      )}
      <span className="relative z-10">{core}</span>
    </span>
  );
}
