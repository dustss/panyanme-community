import { useState } from "react";
import { changePassword, setPassword } from "../api/auth";

type Props = {
  hasPassword: boolean;
  username: string;
  onPasswordSet?: () => void;
  onClose?: () => void;
};

export function ChangePasswordPanel({
  hasPassword,
  username,
  onPasswordSet,
  onClose,
}: Props) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const validate = (): string | null => {
    if (hasPassword) {
      if (!current) return "请输入当前密码";
      if (next === current) return "新密码不能与当前密码相同";
    }
    if (next.length < 8) return "密码至少 8 位";
    const hasAlpha = /[a-zA-Z]/.test(next);
    const hasDigit = /\d/.test(next);
    if (!hasAlpha || !hasDigit) return "密码必须同时包含字母和数字";
    if (next !== confirm) return "两次输入的密码不一致";
    return null;
  };

  const resetFields = () => {
    setCurrent("");
    setNext("");
    setConfirm("");
    setError(null);
    setOkMsg(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setOkMsg(null);
    const v = validate();
    if (v) {
      setError(v);
      return;
    }
    setSubmitting(true);
    try {
      if (hasPassword) {
        await changePassword(current, next);
        setOkMsg("密码已更新，下次登录请使用新密码。");
      } else {
        await setPassword(next);
        setOkMsg(`密码已设置。可使用登录名 @${username} 与本密码在网页或 App 端登录。`);
        onPasswordSet?.();
      }
      resetFields();
    } catch (err: unknown) {
      const detail =
        err && typeof err === "object" && "detail" in err
          ? String((err as { detail: unknown }).detail)
          : hasPassword
            ? "修改密码失败"
            : "设置密码失败";
      setError(detail);
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    resetFields();
    onClose?.();
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      {!hasPassword && (
        <p className="text-xs leading-relaxed text-ink-600">
          你当前通过微信登录，尚未设置密码。设置后可使用登录名{" "}
          <span className="font-mono text-ink-800">@{username}</span> 与密码在网页或 App
          端登录。
        </p>
      )}
      <div
        className={`grid grid-cols-1 gap-3 ${hasPassword ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}
      >
        {hasPassword && (
          <div>
            <label className="label text-xs">当前密码</label>
            <input
              type="password"
              className="input text-sm"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>
        )}
        <div>
          <label className="label text-xs">{hasPassword ? "新密码" : "密码"}</label>
          <input
            type="password"
            className="input text-sm"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            autoComplete="new-password"
            minLength={8}
            required
          />
        </div>
        <div>
          <label className="label text-xs">{hasPassword ? "确认新密码" : "确认密码"}</label>
          <input
            type="password"
            className="input text-sm"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            minLength={8}
            required
          />
        </div>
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
      <div className="flex flex-wrap justify-end gap-2">
        {onClose && (
          <button type="button" className="btn text-xs" onClick={handleClose}>
            取消
          </button>
        )}
        <button type="submit" disabled={submitting} className="btn btn-primary text-xs">
          {submitting ? "提交中…" : hasPassword ? "更新密码" : "设置密码"}
        </button>
      </div>
    </form>
  );
}
