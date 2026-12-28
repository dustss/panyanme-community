import { Navigate, Route } from "react-router-dom";
import { MobileAppLayout } from "../layouts/MobileAppLayout";
import { ProtectedRoute } from "../components/ProtectedRoute";
import { lazyPage } from "./lazyPage";

const SmartHomeRedirect = lazyPage(() =>
  import("../pages/SmartHomeRedirect").then((m) => ({ default: m.SmartHomeRedirect })),
);
const GymsTab = lazyPage(() => import("../pages/tabs/GymsTab").then((m) => ({ default: m.GymsTab })));
const RoutesTab = lazyPage(() =>
  import("../pages/tabs/RoutesTab").then((m) => ({ default: m.RoutesTab })),
);
const FeedTab = lazyPage(() => import("../pages/tabs/FeedTab").then((m) => ({ default: m.FeedTab })));
const MessagesTab = lazyPage(() =>
  import("../pages/tabs/MessagesTab").then((m) => ({ default: m.MessagesTab })),
);
const BrainClimbLibrary = lazyPage(() =>
  import("../pages/BrainClimbLibrary").then((m) => ({ default: m.BrainClimbLibrary })),
);
const BrainClimbPuzzle = lazyPage(() =>
  import("../pages/BrainClimbPuzzle").then((m) => ({ default: m.BrainClimbPuzzle })),
);
const NewPuzzle = lazyPage(() => import("../pages/NewPuzzle").then((m) => ({ default: m.NewPuzzle })));
const PlansTab = lazyPage(() => import("../pages/tabs/PlansTab").then((m) => ({ default: m.PlansTab })));
const MyTab = lazyPage(() => import("../pages/tabs/MyTab").then((m) => ({ default: m.MyTab })));
const NotificationCenter = lazyPage(() =>
  import("../pages/NotificationCenter").then((m) => ({ default: m.NotificationCenter })),
);
const MySettings = lazyPage(() => import("../pages/MySettings").then((m) => ({ default: m.MySettings })));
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

/** 小屏（<1024px）五 Tab 移动端路由（Fragment 常量，供 Routes 直接子节点使用） */
export const mobileAppRoutes = (
  <>
      <Route element={<MobileAppLayout />}>
        <Route index element={<SmartHomeRedirect />} />
        <Route path="gyms" element={<GymsTab />} />
        <Route path="routes" element={<RoutesTab />} />
        <Route path="feed" element={<FeedTab />} />
        <Route path="feed/beta-square" element={<Navigate to="/feed" replace />} />
        <Route path="messages" element={<MessagesTab />} />
        <Route path="brain" element={<BrainClimbLibrary />} />
        <Route
          path="brain/submit"
          element={
            <ProtectedRoute>
              <NewPuzzle />
            </ProtectedRoute>
          }
        />
        <Route path="brain/:routeId" element={<BrainClimbPuzzle />} />
        <Route path="plans" element={<PlansTab />} />
        <Route path="my" element={<MyTab />} />
        <Route
          path="my/notifications"
          element={
            <ProtectedRoute>
              <NotificationCenter />
            </ProtectedRoute>
          }
        />
        <Route
          path="my/settings"
          element={
            <ProtectedRoute>
              <MySettings />
            </ProtectedRoute>
          }
        />
        <Route
          path="routes/manage"
          element={
            <ProtectedRoute>
              <RouteManagement />
            </ProtectedRoute>
          }
        />
        <Route
          path="routes/new"
          element={
            <ProtectedRoute>
              <NewRoute />
            </ProtectedRoute>
          }
        />
        <Route
          path="routes/:id/edit"
          element={
            <ProtectedRoute>
              <EditRoute />
            </ProtectedRoute>
          }
        />
        <Route path="routes/:routeRef" element={<RouteDetail shell />} />
        <Route
          path="gyms/new"
          element={
            <ProtectedRoute>
              <GymManagement shell createOnly />
            </ProtectedRoute>
          }
        />
        <Route
          path="gyms/:id/edit"
          element={
            <ProtectedRoute>
              <EditGym />
            </ProtectedRoute>
          }
        />
        <Route path="gyms/:gymRef" element={<GymDetail shell />} />
        <Route path="plans/t/:token" element={<ClimbingPlanDetail />} />
        <Route path="plans/:planId" element={<ClimbingPlanDetail />} />
      </Route>

      <Route path="/nearby-gyms" element={<Navigate to="/gyms" replace />} />
      <Route path="/my/climbing-plans" element={<Navigate to="/plans" replace />} />
    </>
);
