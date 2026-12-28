/** 与后端 `SignupRequest` / `ChangePasswordRequest` 规则对齐 */

export type PasswordStrength = {
  lengthOk: boolean;
  hasLetter: boolean;
  hasDigit: boolean;
};

export function evaluatePasswordStrength(password: string): PasswordStrength {
  return {
    lengthOk: password.length >= 8,
    hasLetter: /[a-zA-Z]/.test(password),
    hasDigit: /\d/.test(password),
  };
}

export function isPasswordStrongEnough(s: PasswordStrength): boolean {
  return s.lengthOk && s.hasLetter && s.hasDigit;
}

/** 若不符合规则返回中文提示，否则 null */
export function validateSignupPassword(password: string): string | null {
  if (password.length < 8) return "密码至少 8 位";
  const strength = evaluatePasswordStrength(password);
  if (!strength.hasLetter || !strength.hasDigit) {
    return "密码必须同时包含字母和数字";
  }
  return null;
}
