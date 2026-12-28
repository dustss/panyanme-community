import type { UserBrief } from "../types";
import { PREFIX_LABELS } from "../cosmetics";

interface Props {
  user: UserBrief;
  className?: string;
}

export function UserDisplayName({ user, className }: Props) {
  const p = user.equipped_title_prefix_key
    ? PREFIX_LABELS[user.equipped_title_prefix_key] ?? user.equipped_title_prefix_key
    : null;
  return (
    <span className={className}>
      {p && (
        <span className="mr-1 rounded-md border border-amber-200 bg-gradient-to-r from-amber-100 via-violet-100 to-sky-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-950 shadow-sm shadow-amber-100">
          {p}
        </span>
      )}
      {user.nickname}
    </span>
  );
}
