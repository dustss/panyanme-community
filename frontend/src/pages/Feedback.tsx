import { Navigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

const SETTINGS_FEEDBACK = "/my/settings#feedback";

/** 旧入口重定向到账号设置中的问题反馈 */
export function FeedbackPage() {
  const { user } = useAuth();

  if (!user) {
    return (
      <Navigate
        to={`/login?redirect=${encodeURIComponent(SETTINGS_FEEDBACK)}`}
        replace
      />
    );
  }

  return <Navigate to={SETTINGS_FEEDBACK} replace />;
}
