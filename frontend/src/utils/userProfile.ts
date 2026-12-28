import type { UserBrief, UserOut } from "../types";

/** 与后端 user_needs_profile 规则保持一致 */
export function userNeedsMpProfile(user: UserBrief | UserOut | null | undefined): boolean {
  if (!user) return false;
  if (user.avatar_url) return false;
  return user.nickname === user.username && user.username.startsWith("wx_");
}
