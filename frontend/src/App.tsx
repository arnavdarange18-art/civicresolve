import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { CitizenShell, Skeleton, StaffShell } from "./components/ui";
import { useAuth, type Role } from "./lib/auth";
import Home from "./pages/Home";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import OpenData from "./pages/OpenData";
import Report from "./pages/Report";
import { Case, Queue } from "./pages/staff";
import Hotspots from "./pages/Hotspots";
import Analytics from "./pages/Analytics";
import Admin from "./pages/Admin";
import Field from "./pages/Field";
import Settings from "./pages/Settings";
import PublicHotspots from "./pages/PublicHotspots";
import Track from "./pages/Track";

/** Sends visitors to /login (and back afterwards) unless they hold one of the allowed roles. */
function Guard({ roles, children }: { roles: Role[]; children: JSX.Element }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <main className="container" style={{ padding: 32 }}><Skeleton /></main>;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (!roles.includes(user.role)) return <Navigate to="/app" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login key="login" />} />
      <Route path="/register" element={<Login key="register" registering />} />
      <Route element={<CitizenShell />}>
        <Route path="/app" element={<Guard roles={["citizen", "staff", "admin"]}><Home /></Guard>} />
        <Route path="/app/report" element={<Report />} />
        <Route path="/track" element={<Track />} />
        <Route path="/track/:id" element={<Track />} />
        <Route path="/open-data" element={<OpenData />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/hotspots" element={<PublicHotspots />} />
      </Route>
      <Route path="/staff" element={<Guard roles={["staff", "admin"]}><StaffShell /></Guard>}>
        <Route index element={<Queue />} />
        <Route path="hotspots" element={<Hotspots />} />
        <Route path="analytics" element={<Analytics />} />
        <Route path="field" element={<Field />} />
        <Route path="settings" element={<Settings />} />
        <Route path="admin" element={<Guard roles={["admin"]}><Admin /></Guard>} />
        <Route path="cases/:id" element={<Case />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
