import { useState } from "react";
import clsx from "clsx";
import { LegalAgreementCheckbox } from "./LegalAgreementCheckbox";
import { useAuth } from "../auth/AuthContext";
import {
  evaluatePasswordStrength,
  isPasswordStrongEnough,
  validateSignupPassword,
} from "../lib/passwordRules";
import {
  isWechatMiniProgram,
  navigateToMiniProgramBind,
  requestMiniProgramLogin,
} from "../utils/wechatEnv";

type Mode = "login" | "signup";

interface Props {
  className?: string;
  /** 登录/注册成功后回调（如收起面板） */
  onSuccess?: () => void;
  defaultMode?: Mode;
}

function PasswordField(props: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  show: boolean;
  onToggleShow: () => void;
}) {
  const { id, label, value, onChange, autoComplete, show, onToggleShow } = props;
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="input pr-[4.25rem]"
          type={show ? "text" : "password"}
          autoComplete={autoComplete}
          minLength={8}
          maxLength={128}
          required
        />
        <button
          type="button"
          className="absolute right-1 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs font-medium text-ink-600 hover:bg-ink-100"
          onClick={onToggleShow}
          aria-label={show ? "隐藏密码" : "显示密码"}
        >
          {show ? "隐藏" : "显示"}
        </button>
      </div>
    </div>
  );
}

export function InlineAuthPanel({ className, onSuccess, defaultMode = "login" }: Props) {
  const { login, signup } = useAuth();
  const inMiniProgram = isWechatMiniProgram();
  const [mode, setMode] = useState<Mode>(defaultMode);

  const [username, setUsername] = useState("");
  const [nickname, setNickname] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showPasswordConfirm, setShowPasswordConfirm] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const strength = evaluatePasswordStrength(password);
  const strengthOk = isPasswordStrongEnough(strength);

  const submitLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agreedToTerms) {
      setError("请先阅读并同意《隐私政策》和《用户协议》");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await login(username.trim(), password);
      onSuccess?.();
    } catch (err: unknown) {
      const detail =
        err && typeof err === "object" && "detail" in err && typeof (err as { detail: unknown }).detail === "string"
          ? (err as { detail: string }).detail
          : "登录失败";
      setError(detail);
    } finally {
      setLoading(false);
    }
  };

  const submitSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!agreedToTerms) {
      setError("请先阅读并同意《隐私政策》和《用户协议》");
      return;
    }
    const pwErr = validateSignupPassword(password);
    if (pwErr) {
      setError(pwErr);
      return;
    }
    if (password !== passwordConfirm) {
      setError("两次输入的密码不一致");
      return;
    }
    setLoading(true);
    try {
      await signup(username.trim(), password, nickname.trim() || undefined);
      onSuccess?.();
    } catch (err: unknown) {
      const detail =
        err && typeof err === "object" && "detail" in err && typeof (err as { detail: unknown }).detail === "string"
          ? (err as { detail: string }).detail
          : "注册失败";
      setError(detail);
    } finally {
      setLoading(false);
    }
  };

  if (inMiniProgram) {
    return (
      <section className={clsx("rounded-2xl border border-ink-200 bg-white p-4 text-center", className)}>
        <p className="text-sm font-medium text-ink-900">登录后可收藏岩馆、打卡与发布</p>
        <p className="mt-1 text-xs text-ink-500">微信一键登录，无需记密码</p>
        <button
          type="button"
          className="btn btn-primary mt-4 w-full"
          onClick={() => requestMiniProgramLogin({ auto: true })}
        >
          微信一键登录
        </button>
        <button
          type="button"
          className="mt-2 w-full text-xs text-ink-500 underline"
          onClick={() => navigateToMiniProgramBind()}
        >
          绑定已有网站账号
        </button>
      </section>
    );
  }

  return (
    <section className={clsx("rounded-2xl border border-ink-200 bg-white p-4", className)}>
      <div className="flex gap-2 border-b border-ink-100 pb-3">
        <button
          type="button"
          className={clsx(
            "flex-1 rounded-lg py-1.5 text-xs font-medium",
            mode === "login" ? "bg-ink-900 text-white" : "text-ink-600 hover:bg-ink-50",
          )}
          onClick={() => {
            setMode("login");
            setError(null);
            setAgreedToTerms(false);
          }}
        >
          登录
        </button>
        <button
          type="button"
          className={clsx(
            "flex-1 rounded-lg py-1.5 text-xs font-medium",
            mode === "signup" ? "bg-ink-900 text-white" : "text-ink-600 hover:bg-ink-50",
          )}
          onClick={() => {
            setMode("signup");
            setError(null);
            setAgreedToTerms(false);
          }}
        >
          注册
        </button>
      </div>

      {mode === "login" ? (
        <form onSubmit={submitLogin} className="mt-4 space-y-3">
          <div>
            <label className="label">用户名</label>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="input"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
            />
          </div>
          <div>
            <label className="label">密码</label>
            <input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="input"
              type="password"
              autoComplete="current-password"
              required
            />
          </div>
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>
          )}
          <LegalAgreementCheckbox
            id="inline-login-agreement"
            checked={agreedToTerms}
            onChange={setAgreedToTerms}
          />
          <button type="submit" disabled={loading} className="btn btn-primary w-full">
            {loading ? "登录中…" : "登录"}
          </button>
        </form>
      ) : (
        <form onSubmit={submitSignup} className="mt-4 space-y-3">
          <div>
            <label className="label">用户名</label>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="input"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
            />
          </div>
          <div>
            <label className="label">昵称（可选）</label>
            <input
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              className="input"
              autoComplete="nickname"
            />
          </div>
          <PasswordField
            id="inline-signup-password"
            label="密码"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            show={showPassword}
            onToggleShow={() => setShowPassword((v) => !v)}
          />
          {password.length > 0 && (
            <ul className="space-y-1 text-xs">
              <li className={strength.lengthOk ? "text-emerald-700" : "text-ink-500"}>
                {strength.lengthOk ? "✓" : "·"} 至少 8 位
              </li>
              <li className={strength.hasLetter ? "text-emerald-700" : "text-ink-500"}>
                {strength.hasLetter ? "✓" : "·"} 包含字母
              </li>
              <li className={strength.hasDigit ? "text-emerald-700" : "text-ink-500"}>
                {strength.hasDigit ? "✓" : "·"} 包含数字
              </li>
            </ul>
          )}
          <PasswordField
            id="inline-signup-password-confirm"
            label="确认密码"
            value={passwordConfirm}
            onChange={setPasswordConfirm}
            autoComplete="new-password"
            show={showPasswordConfirm}
            onToggleShow={() => setShowPasswordConfirm((v) => !v)}
          />
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>
          )}
          <LegalAgreementCheckbox
            id="inline-signup-agreement"
            checked={agreedToTerms}
            onChange={setAgreedToTerms}
          />
          <button
            type="submit"
            disabled={loading || !strengthOk}
            className="btn btn-primary w-full"
          >
            {loading ? "注册中…" : "注册"}
          </button>
        </form>
      )}
    </section>
  );
}
