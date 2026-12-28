import { Route } from "react-router-dom";
import { ProtectedRoute } from "../components/ProtectedRoute";
import { lazyPage } from "./lazyPage";

const Browse = lazyPage(() => import("../pages/Browse").then((m) => ({ default: m.Browse })));
const BrainClimbLibrary = lazyPage(() =>
  import("../pages/BrainClimbLibrary").then((m) => ({ default: m.BrainClimbLibrary })),
);
const BrainClimbPuzzle = lazyPage(() =>
  import("../pages/BrainClimbPuzzle").then((m) => ({ default: m.BrainClimbPuzzle })),
);
const NewPuzzle = lazyPage(() => import("../pages/NewPuzzle").then((m) => ({ default: m.NewPuzzle })));
const NearbyGyms = lazyPage(() => import("../pages/NearbyGyms").then((m) => ({ default: m.NearbyGyms })));
const MyPage = lazyPage(() => import("../pages/MyPage").then((m) => ({ default: m.MyPage })));
const MySettings = lazyPage(() => import("../pages/MySettings").then((m) => ({ default: m.MySettings })));
const NotificationCenter = lazyPage(() =>
  import("../pages/NotificationCenter").then((m) => ({ default: m.NotificationCenter })),
);
const ClimbingPlansPage = lazyPage(() =>
  import("../pages/ClimbingPlansPage").then((m) => ({ default: m.ClimbingPlansPage })),
);
const RouteManagement = lazyPage(() =>
  import("../pages/RouteManagement").then((m) => ({ default: m.RouteManagement })),
);
const NewRoute = lazyPage(() => import("../pages/NewRoute").then((m) => ({ default: m.NewRoute })));
const EditRoute = lazyPage(() => import("../pages/EditRoute").then((m) => ({ default: m.EditRoute })));
const GymManagement = lazyPage(() =>
  import("../pages/GymManagement").then((m) => ({ default: m.GymManagement })),
);
const EditGym = lazyPage(() => import("../pages/EditGym").then((m) => ({ default: m.EditGym })));
const RouteDetail = lazyPage(() => import("../pages/RouteDetail").then((m) => ({ default: m.RouteDetail })));
const GymDetail = lazyPage(() => import("../pages/GymDetail").then((m) => ({ default: m.GymDetail })));
const ClimbingPlanDetail = lazyPage(() =>
  import("../pages/ClimbingPlanDetail").then((m) => ({ default: m.ClimbingPlanDetail })),
);
const BetaSquarePage = lazyPage(() =>
  import("../pages/BetaSquarePage").then((m) => ({ default: m.BetaSquarePage })),
);
const MessagesPage = lazyPage(() =>
  import("../pages/MessagesPage").then((m) => ({ default: m.MessagesPage })),
);

/** 大屏（≥1024px）桌面端路由（Fragment 常量，供 Routes 直接子节点使用） */
export const desktopAppRoutes = (
  <>
      <Route path="/" element={<Browse />} />
      <Route path="/messages" element={<MessagesPage />} />
      <Route path="/feed/beta-square" element={<BetaSquarePage />} />
      <Route path="/brain" element={<BrainClimbLibrary />} />
      <Route
        path="/brain/submit"
        element={
          <ProtectedRoute>
            <NewPuzzle />
          </ProtectedRoute>
        }
      />
      <Route path="/brain/:routeId" element={<BrainClimbPuzzle />} />
      <Route path="/nearby-gyms" element={<NearbyGyms />} />
      <Route
        path="/my/notifications"
        element={
          <ProtectedRoute>
            <NotificationCenter />
          </ProtectedRoute>
        }
      />
      <Route path="/my/climbing-plans" element={<ClimbingPlansPage />} />
      <Route
        path="/my/settings"
        element={
          <ProtectedRoute>
            <MySettings />
          </ProtectedRoute>
        }
      />
      <Route path="/my" element={<MyPage />} />
      <Route
        path="/routes/manage"
        element={
          <ProtectedRoute>
            <RouteManagement />
          </ProtectedRoute>
        }
      />
      <Route
        path="/routes/new"
        element={
          <ProtectedRoute>
            <NewRoute />
          </ProtectedRoute>
        }
      />
      <Route
        path="/routes/:id/edit"
        element={
          <ProtectedRoute>
            <EditRoute />
          </ProtectedRoute>
        }
      />
      <Route path="/routes/:routeRef" element={<RouteDetail />} />
      <Route
        path="/gyms/new"
        element={
          <ProtectedRoute>
            <GymManagement />
          </ProtectedRoute>
        }
      />
      <Route
        path="/gyms/:id/edit"
        element={
          <ProtectedRoute>
            <EditGym />
          </ProtectedRoute>
        }
      />
      <Route path="/gyms/:gymRef" element={<GymDetail />} />
      <Route path="/plans/t/:token" element={<ClimbingPlanDetail />} />
      <Route path="/plans/:planId" element={<ClimbingPlanDetail />} />
    </>
);
