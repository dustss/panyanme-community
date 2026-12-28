import { AvatarWithFrame } from "./AvatarWithFrame";

interface Props {
  authOpen: boolean;
  onToggleAuth: () => void;
}

export function GuestProfileHero({ authOpen, onToggleAuth }: Props) {
  return (
    <section className="rounded-2xl border border-ink-200 bg-white p-4">
      <div className="flex items-start gap-3">
        <AvatarWithFrame
          src={null}
          alt=""
          fallbackLetter="?"
          frameKey={null}
          sizeClass="h-14 w-14"
        />
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold text-ink-900">未登录</p>
          <p className="mt-0.5 text-xs text-ink-500">登录后可同步攀爬记录、成就与岩馆打卡历史</p>
          <button
            type="button"
            className="btn btn-primary mt-3 text-xs"
            onClick={onToggleAuth}
            aria-expanded={authOpen}
          >
            {authOpen ? "收起" : "登录 / 注册"}
          </button>
        </div>
      </div>
    </section>
  );
}
