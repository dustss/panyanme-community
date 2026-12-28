import { Suspense } from "react";
import { Link, Route, Routes } from "react-router-dom";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { Header } from "./components/Header";
import { Footer } from "./components/Footer";
import { Loading } from "./components/Loading";
import { useViewportLayout } from "./hooks/useViewportLayout";
import { useLayoutPathSync } from "./hooks/useLayoutPathSync";
import { lazyPage } from "./routes/lazyPage";
import { SiteUpdatesRedirect } from "./pages/SiteUpdatesRedirect";
import { mobileAppRoutes } from "./routes/MobileRouteTree";
import { desktopAppRoutes } from "./routes/DesktopRouteTree";

const Login = lazyPage(() => import("./pages/Login").then((m) => ({ default: m.Login })));
const MpBootstrap = lazyPage(() =>
  import("./pages/MpBootstrap").then((m) => ({ default: m.MpBootstrap })),
);
const Signup = lazyPage(() => import("./pages/Signup").then((m) => ({ default: m.Signup })));
const PrivacyPolicy = lazyPage(() =>
  import("./pages/PrivacyPolicy").then((m) => ({ default: m.PrivacyPolicy })),
);
const UserAgreement = lazyPage(() =>
  import("./pages/UserAgreement").then((m) => ({ default: m.UserAgreement })),
);
const FeedbackPage = lazyPage(() => import("./pages/Feedback").then((m) => ({ default: m.FeedbackPage })));
const CityLanding = lazyPage(() => import("./pages/CityLanding").then((m) => ({ default: m.CityLanding })));
const CityGymsLanding = lazyPage(() =>
  import("./pages/CityGymsLanding").then((m) => ({ default: m.CityGymsLanding })),
);
const DifficultyLanding = lazyPage(() =>
  import("./pages/DifficultyLanding").then((m) => ({ default: m.DifficultyLanding })),
);
const BeginnerFriendlyLanding = lazyPage(() =>
  import("./pages/BeginnerFriendlyLanding").then((m) => ({ default: m.BeginnerFriendlyLanding })),
);
const GuidesIndex = lazyPage(() => import("./pages/GuidesIndex").then((m) => ({ default: m.GuidesIndex })));
const GuideDetail = lazyPage(() => import("./pages/GuideDetail").then((m) => ({ default: m.GuideDetail })));
const UserProfile = lazyPage(() => import("./pages/UserProfile").then((m) => ({ default: m.UserProfile })));
const AdminComments = lazyPage(() =>
  import("./pages/AdminComments").then((m) => ({ default: m.AdminComments })),
);
const AdminUsers = lazyPage(() => import("./pages/AdminUsers").then((m) => ({ default: m.AdminUsers })));
const AdminSiteUpdates = lazyPage(() =>
  import("./pages/AdminSiteUpdates").then((m) => ({ default: m.AdminSiteUpdates })),
);
const AdminFeedback = lazyPage(() =>
  import("./pages/AdminFeedback").then((m) => ({ default: m.AdminFeedback })),
);
const AdminVisionGuard = lazyPage(() =>
  import("./pages/AdminVisionGuard").then((m) => ({ default: m.AdminVisionGuard })),
);

function PageFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <Loading />
    </div>
  );
}

function DesktopNotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold">页面不存在</h1>
        <p className="mt-2 text-sm text-ink-500">链接可能已失效，或线路/岩馆已下架。</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <RouteLink to="/" label="回到首页" primary />
          <RouteLink to="/guides" label="查看攀岩指南" />
        </div>
      </main>
      <Footer />
    </div>
  );
}

function MobileNotFound() {
  return (
    <div className="mx-auto flex min-h-[100dvh] w-full max-w-lg flex-col items-center justify-center bg-ink-50 px-4 py-16 text-center">
      <h1 className="text-2xl font-semibold">页面不存在</h1>
      <p className="mt-2 text-sm text-ink-500">链接可能已失效，或线路/岩馆已下架。</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <RouteLink to="/" label="回到首页" primary />
        <RouteLink to="/guides" label="查看攀岩指南" />
      </div>
    </div>
  );
}

function RouteLink({ to, label, primary = false }: { to: string; label: string; primary?: boolean }) {
  return (
    <Link to={to} className={primary ? "btn btn-primary" : "btn"}>
      {label}
    </Link>
  );
}

export default function App() {
  const layout = useViewportLayout();
  useLayoutPathSync(layout);

  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/mp-bootstrap" element={<MpBootstrap />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/updates" element={<SiteUpdatesRedirect />} />
        <Route path="/privacy" element={<PrivacyPolicy />} />
        <Route path="/terms" element={<UserAgreement />} />
        <Route path="/feedback" element={<FeedbackPage />} />
        <Route path="/city/:citySlug" element={<CityLanding />} />
        <Route path="/city/:citySlug/gyms" element={<CityGymsLanding />} />
        <Route path="/difficulty/:difficultySlug" element={<DifficultyLanding />} />
        <Route path="/beginner-friendly" element={<BeginnerFriendlyLanding />} />
        <Route path="/guides" element={<GuidesIndex />} />
        <Route path="/guides/:guideSlug" element={<GuideDetail />} />
        <Route path="/u/:username" element={<UserProfile />} />
        <Route
          path="/admin/comments"
          element={
            <ProtectedRoute roles={["admin"]}>
              <AdminComments />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/users"
          element={
            <ProtectedRoute roles={["admin"]}>
              <AdminUsers />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/site-updates"
          element={
            <ProtectedRoute roles={["admin"]}>
              <AdminSiteUpdates />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/feedback"
          element={
            <ProtectedRoute roles={["admin"]}>
              <AdminFeedback />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/vision-guard"
          element={
            <ProtectedRoute roles={["admin"]}>
              <AdminVisionGuard />
            </ProtectedRoute>
          }
        />

        {layout === "mobile" ? mobileAppRoutes : desktopAppRoutes}

        <Route path="*" element={layout === "mobile" ? <MobileNotFound /> : <DesktopNotFound />} />
      </Routes>
    </Suspense>
  );
}
