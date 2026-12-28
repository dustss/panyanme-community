import { Navigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useGymContext } from "../context/GymContext";
import { Loading } from "../components/Loading";
import { useViewportLayout } from "../hooks/useViewportLayout";
import { isFirstAppOpenToday } from "../utils/dailyVisit";

/** 智能默认 Tab：当日首次打开→岩馆；未登录→岩馆；已登录有当前馆→线路；否则→岩馆 */
export function SmartHomeRedirect() {
  const { user, loading: authLoading } = useAuth();
  const { currentGymId, resolving } = useGymContext();
  const layout = useViewportLayout();

  if (authLoading || resolving) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Loading />
      </div>
    );
  }

  if (layout === "mobile" && isFirstAppOpenToday()) {
    return <Navigate to="/gyms" replace />;
  }

  if (!user) {
    return <Navigate to="/gyms" replace />;
  }
  if (currentGymId) {
    return <Navigate to="/routes" replace />;
  }
  return <Navigate to="/gyms" replace />;
}
