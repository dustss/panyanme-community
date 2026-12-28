import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { LegalAgreementCheckbox } from "../components/LegalAgreementCheckbox";
import { useAuth } from "../auth/AuthContext";
import {
  evaluatePasswordStrength,
  isPasswordStrongEnough,
  validateSignupPassword,
} from "../lib/passwordRules";

function safeInternalRedirect(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/";
  return value;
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

export function Signup() {
  const { signup } = useAuth();
  const nav = useNavigate();
  const [searchParams] = useSearchParams();
  const redirect = safeInternalRedirect(searchParams.get("redirect"));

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

  const submit = async (e: React.FormEvent) => {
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
      nav(redirect === "/" ? "/my?onboarding=1" : redirect, { replace: true });
    } catch (e: any) {
      setError(e?.detail || "注册失败");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-md flex-1 px-4 pt-8 pb-16">
        <div className="rounded-2xl border border-ink-200 bg-white p-6 shadow-sm">
          <h1 className="text-xl font-semibold">注册</h1>
          <p className="mt-1 text-xs text-ink-500">
            注册后可浏览线路、记录完攀、收藏 Beta，也可以投稿岩馆与线路；为保证内容质量，普通账号每日投稿有上限。
            已有账号？
            <Link
              to={redirect !== "/" ? `/login?redirect=${encodeURIComponent(redirect)}` : "/login"}
              className="ml-1 text-ink-900 underline"
            >
              去登录
            </Link>
          </p>

          <form onSubmit={submit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="signup-username" className="label">
                用户名（仅字母/数字/-/_，3-64 位）
              </label>
              <input
                id="signup-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="input"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                pattern="[a-zA-Z0-9_-]{3,64}"
                required
              />
            </div>
            <div>
              <label htmlFor="signup-nickname" className="label">
                昵称（可选；缺省同用户名）
              </label>
              <input
                id="signup-nickname"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                className="input"
              />
            </div>
            <PasswordField
              id="signup-password"
              label="密码"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
              show={showPassword}
              onToggleShow={() => setShowPassword((v) => !v)}
            />
            <div className="rounded-lg border border-ink-200 bg-ink-50 px-3 py-2.5 text-xs">
              <p className="font-medium text-ink-700">密码需满足：</p>
              <ul className="mt-2 space-y-1.5">
                <li
                  className={
                    strength.lengthOk ? "font-medium text-emerald-700" : "text-ink-500"
                  }
                >
                  {strength.lengthOk ? "✓" : "·"} 至少 8 位
                </li>
                <li
                  className={
                    strength.hasLetter ? "font-medium text-emerald-700" : "text-ink-500"
                  }
                >
                  {strength.hasLetter ? "✓" : "·"} 至少包含一个字母
                </li>
                <li
                  className={
                    strength.hasDigit ? "font-medium text-emerald-700" : "text-ink-500"
                  }
                >
                  {strength.hasDigit ? "✓" : "·"} 至少包含一个数字
                </li>
              </ul>
              {strengthOk ? (
                <p className="mt-2 font-medium text-emerald-700">已满足要求，可继续填写确认密码</p>
              ) : (
                <p className="mt-2 text-ink-500">全部打勾后即可提交注册</p>
              )}
            </div>
            <PasswordField
              id="signup-password-confirm"
              label="确认密码"
              value={passwordConfirm}
              onChange={setPasswordConfirm}
              autoComplete="new-password"
              show={showPasswordConfirm}
              onToggleShow={() => setShowPasswordConfirm((v) => !v)}
            />
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                {error}
              </div>
            )}
            <LegalAgreementCheckbox
              id="signup-agreement"
              checked={agreedToTerms}
              onChange={setAgreedToTerms}
            />
            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary w-full"
            >
              {loading ? "提交中…" : "注册"}
            </button>
          </form>
        </div>
      </main>
      <Footer />
    </div>
  );
}
