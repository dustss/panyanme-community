import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthContext";
import { AvatarWithFrame } from "./AvatarWithFrame";
import { UserDisplayName } from "./UserDisplayName";
import { FRAME_LABELS, PREFIX_LABELS } from "../cosmetics";
import type { GymBrief, UserOut, UserProfile } from "../types";
import { syncOnboardingAfterAction } from "../utils/onboardingSync";

const BIO_MAX = 140;

interface Props {
  publicProfile?: UserProfile | null;
  showAdministeredGymTags?: boolean;
}

function XpProgress({ user }: { user: UserOut }) {
  const need = user.xp_needed_to_next_level;
  const pct =
    need != null && need > 0
      ? Math.min(100, Math.round((user.xp_in_current_level / need) * 100))
      : 100;
  const remain =
    need != null && need > 0 ? Math.max(0, need - user.xp_in_current_level) : null;

  return (
    <div className="border-t border-ink-100 pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <span className="text-xs font-semibold text-ink-800">
          Lv.{user.level ?? 1}
        </span>
        <span className="text-xs text-ink-500">
          累计 {user.xp_total ?? 0} XP
          {remain != null ? ` · 距下一级约 ${remain} XP` : " · 已满级"}
        </span>
      </div>
      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-ink-100">
        <div
          className="h-full rounded-full bg-amber-500 transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function MyProfileHero({ publicProfile, showAdministeredGymTags = true }: Props) {
  const { user, uploadAvatar, updateProfile, refreshMe } = useAuth();
  const qc = useQueryClient();
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [editing, setEditing] = useState(false);
  const [nickname, setNickname] = useState("");
  const [bio, setBio] = useState("");
  const [frame, setFrame] = useState("");
  const [prefix, setPrefix] = useState("");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [nicknameModalOpen, setNicknameModalOpen] = useState(false);
  const [nicknameDraft, setNicknameDraft] = useState("");
  const [nicknameSaving, setNicknameSaving] = useState(false);
  const [nicknameError, setNicknameError] = useState<string | null>(null);

  const administeredGyms = publicProfile?.administered_gyms ?? [];

  const resetEditDraft = () => {
    if (!user) return;
    setNickname(user.nickname);
    setBio(user.bio ?? "");
    setFrame(user.equipped_avatar_frame_key ?? "");
    setPrefix(user.equipped_title_prefix_key ?? "");
    setError(null);
    setOkMsg(null);
    setAvatarError(null);
  };

  useEffect(() => {
    resetEditDraft();
  }, [user]);

  if (!user) return null;

  const unlocked = user.unlocked_cosmetic_keys ?? [];
  const frames = unlocked.filter((k) => k.startsWith("frame_"));
  const prefixes = unlocked.filter((k) => k.startsWith("prefix_"));

  const afterProfileMutation = async (updated: UserOut) => {
    await syncOnboardingAfterAction(qc, refreshMe, updated.xp_award ?? null);
  };

  const openEdit = () => {
    resetEditDraft();
    setEditing(true);
  };

  const cancelEdit = () => {
    resetEditDraft();
    setEditing(false);
  };

  const openNicknameModal = () => {
    setNicknameDraft(user.nickname);
    setNicknameError(null);
    setNicknameModalOpen(true);
  };

  const closeNicknameModal = () => {
    setNicknameModalOpen(false);
    setNicknameError(null);
  };

  const handleAvatarChange = async (file: File) => {
    setAvatarError(null);
    setAvatarUploading(true);
    try {
      const updated = await uploadAvatar(file);
      setOkMsg("头像已更新。");
      await afterProfileMutation(updated);
    } catch (err: unknown) {
      const detail =
        err && typeof err === "object" && "detail" in err
          ? String((err as { detail: unknown }).detail)
          : "头像上传失败";
      setAvatarError(detail);
    } finally {
      setAvatarUploading(false);
    }
  };

  const saveNicknameOnly = async (e: React.FormEvent) => {
    e.preventDefault();
    setNicknameError(null);
    const n = nicknameDraft.trim();
    if (!n) {
      setNicknameError("昵称不能为空");
      return;
    }
    if (n.length > 32) {
      setNicknameError("昵称最多 32 个字符");
      return;
    }
    setNicknameSaving(true);
    try {
      const updated = await updateProfile({ nickname: n });
      setOkMsg("昵称已更新。");
      closeNicknameModal();
      await afterProfileMutation(updated);
    } catch (err: unknown) {
      const detail =
        err && typeof err === "object" && "detail" in err
          ? String((err as { detail: unknown }).detail)
          : "保存失败";
      setNicknameError(detail);
    } finally {
      setNicknameSaving(false);
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setOkMsg(null);
    const n = nickname.trim();
    if (!n) {
      setError("昵称不能为空");
      return;
    }
    if (n.length > 32) {
      setError("昵称最多 32 个字符");
      return;
    }
    if (bio.length > BIO_MAX) {
      setError(`个人简介最多 ${BIO_MAX} 字`);
      return;
    }
    setSaving(true);
    try {
      const updated = await updateProfile({
        nickname: n,
        bio: bio.trim() || null,
        equipped_avatar_frame_key: frame || null,
        equipped_title_prefix_key: prefix || null,
      });
      setOkMsg("资料已保存。");
      setEditing(false);
      await afterProfileMutation(updated);
    } catch (err: unknown) {
      const detail =
        err && typeof err === "object" && "detail" in err
          ? String((err as { detail: unknown }).detail)
          : "保存失败";
      setError(detail);
    } finally {
      setSaving(false);
    }
  };

  const renderAdminTags = (gyms: GymBrief[]) =>
    showAdministeredGymTags &&
    gyms.map((g) => (
      <Link
        key={g.id}
        to={`/gyms/${g.id}`}
        className="inline-flex max-w-full shrink-0 items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-900 hover:border-emerald-400"
      >
        <span className="truncate">
          {g.name}（{g.city}）岩馆管理员
        </span>
      </Link>
    ));

  return (
    <section className="rounded-2xl border border-ink-200 bg-white p-4 sm:p-5">
      <input
        ref={avatarInputRef}
        type="file"
        hidden
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void handleAvatarChange(f);
        }}
      />

      {nicknameModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="nickname-modal-title"
        >
          <form
            onSubmit={saveNicknameOnly}
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="nickname-modal-title" className="text-base font-semibold text-ink-900">
              修改昵称
            </h2>
            <p className="mt-1 text-xs text-ink-500">
              登录名 <span className="font-mono">@{user.username}</span> 不可修改
            </p>
            <div className="mt-4">
              <label className="label text-xs">昵称</label>
              <input
                className="input mt-1 text-sm"
                value={nicknameDraft}
                onChange={(e) => setNicknameDraft(e.target.value)}
                maxLength={32}
                autoFocus
                required
              />
            </div>
            {nicknameError && (
              <p className="mt-2 text-xs text-red-600">{nicknameError}</p>
            )}
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                className="btn flex-1 text-xs"
                onClick={closeNicknameModal}
                disabled={nicknameSaving}
              >
                取消
              </button>
              <button
                type="submit"
                className="btn btn-primary flex-1 text-xs"
                disabled={nicknameSaving}
              >
                {nicknameSaving ? "保存中…" : "保存"}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="flex shrink-0 flex-col items-center sm:items-start">
          <button
            type="button"
            className="group relative rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            onClick={() => avatarInputRef.current?.click()}
            disabled={avatarUploading}
            title="点击上传头像"
            aria-label="点击上传头像"
          >
            <AvatarWithFrame
              src={user.avatar_url}
              alt={`${user.nickname} 头像`}
              fallbackLetter={user.nickname}
              frameKey={editing ? frame || null : user.equipped_avatar_frame_key}
              sizeClass="h-20 w-20 sm:h-24 sm:w-24"
            />
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-full bg-black/0 text-[10px] font-medium text-white opacity-0 transition group-hover:bg-black/35 group-hover:opacity-100">
              {avatarUploading ? "上传中" : "换头像"}
            </span>
          </button>
          {editing && (
            <button
              type="button"
              className="btn mt-2 text-xs"
              onClick={() => avatarInputRef.current?.click()}
              disabled={avatarUploading}
            >
              {avatarUploading ? "上传中…" : "更换头像"}
            </button>
          )}
          {avatarError && (
            <p className="mt-1 max-w-[8rem] text-center text-[11px] text-red-600 sm:text-left">
              {avatarError}
            </p>
          )}
        </div>

        <div className="min-w-0 flex-1 text-center sm:text-left">
          {!editing ? (
            <>
              <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-2 sm:justify-start">
                <button
                  type="button"
                  className="text-xl font-semibold text-ink-900 hover:text-emerald-800 focus:outline-none focus-visible:underline"
                  onClick={openNicknameModal}
                  title="点击修改昵称"
                >
                  <UserDisplayName user={user} />
                </button>
                {renderAdminTags(administeredGyms)}
              </div>
              <p className="mt-1 text-xs text-ink-500">@{user.username}</p>
              {(user.check_in_streak_days ?? 0) > 0 && (
                <p className="mt-2 inline-flex rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-950">
                  连续打卡 {user.check_in_streak_days} 天
                </p>
              )}
              <div className="mt-3 text-sm leading-relaxed whitespace-pre-wrap break-words text-ink-800">
                {user.bio?.trim() ? (
                  user.bio.trim()
                ) : (
                  <span className="text-ink-400">点击「编辑资料」添加个人简介</span>
                )}
              </div>
            </>
          ) : (
            <form id="my-profile-edit-form" onSubmit={saveProfile} className="space-y-3 text-left">
              <div>
                <label className="label text-xs">昵称</label>
                <input
                  className="input text-sm"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  maxLength={32}
                  required
                />
              </div>
              <div>
                <label className="label text-xs">个人简介</label>
                <textarea
                  className="input min-h-[88px] text-sm"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  maxLength={BIO_MAX}
                />
                <div className="mt-1 text-right text-[11px] text-ink-400">
                  {bio.length}/{BIO_MAX}
                </div>
              </div>
              <p className="text-[11px] text-ink-500">
                登录名 <span className="font-mono text-ink-700">@{user.username}</span> 不可修改
              </p>
              <div className="border-t border-ink-100 pt-3">
                <h3 className="text-xs font-semibold text-ink-700">装扮</h3>
                <p className="mt-1 text-[11px] text-ink-500">
                  升级解锁灵纹头像框与修仙称号；Lv5/10/15 另有每日投稿额度加成。
                </p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label text-xs">灵纹头像框</label>
                    <select
                      className="input mt-1 w-full text-sm"
                      value={frame}
                      onChange={(e) => setFrame(e.target.value)}
                    >
                      <option value="">（不装备）</option>
                      {frames.map((k) => (
                        <option key={k} value={k}>
                          {FRAME_LABELS[k] ?? k}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label text-xs">修仙称号</label>
                    <select
                      className="input mt-1 w-full text-sm"
                      value={prefix}
                      onChange={(e) => setPrefix(e.target.value)}
                    >
                      <option value="">（不装备）</option>
                      {prefixes.map((k) => (
                        <option key={k} value={k}>
                          {PREFIX_LABELS[k] ?? k}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {unlocked.length === 0 && (
                  <p className="mt-2 text-xs text-ink-400">暂未解锁装扮，多在站内互动即可。</p>
                )}
              </div>
              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                  {error}
                </div>
              )}
              {okMsg && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700">
                  {okMsg}
                </div>
              )}
            </form>
          )}

          {!editing && okMsg && (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700">
              {okMsg}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            <Link
              to={`/u/${encodeURIComponent(user.username)}`}
              className="btn border border-ink-200 bg-white text-xs text-ink-800 hover:bg-ink-50"
            >
              查看公开主页
            </Link>
            {!editing ? (
              <button type="button" className="btn btn-primary text-xs" onClick={openEdit}>
                编辑资料
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn text-xs"
                  onClick={cancelEdit}
                  disabled={saving}
                >
                  取消
                </button>
                <button
                  type="submit"
                  form="my-profile-edit-form"
                  className="btn btn-primary text-xs"
                  disabled={saving}
                >
                  {saving ? "保存中…" : "保存资料"}
                </button>
              </>
            )}
            <Link
              to="/my/settings"
              className="btn border border-ink-200 bg-white text-xs text-ink-800 hover:bg-ink-50"
            >
              账号设置
            </Link>
          </div>
        </div>
      </div>

      {!editing && <XpProgress user={user} />}
    </section>
  );
}
