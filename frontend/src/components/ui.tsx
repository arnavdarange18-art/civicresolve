import { useEffect, useState, type ReactNode } from "react";
import { Landmark } from "lucide-react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { wakeListeners, type Priority } from "../lib/api";
import { useAuth } from "../lib/auth";
import { LangSwitch, useT } from "../lib/i18n";

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <span className="row" style={{ gap: 10 }}>
      <span className="brand-mark" style={{ width: size, height: size }}><Landmark size={size * .68} strokeWidth={1.8} aria-hidden="true" /></span>
      <span className="dsp" style={{ fontSize: size * 0.7 }}>CivicResolve</span>
    </span>
  );
}

const STATUS_CLS: Record<string, string> = { received: "c-b", assigned: "c-p", in_progress: "c-a", resolved: "c-g" };
export function StatusChip({ status, level = 0 }: { status: string; level?: number }) {
  const { t } = useT();
  if (level > 0 && status !== "resolved") return <span className="chip c-r"><span className="dot" />{t("status.escalated")}</span>;
  const label = status in STATUS_CLS ? t(`status.${status}` as "status.received") : status;
  return <span className={`chip ${STATUS_CLS[status] ?? ""}`}><span className="dot" />{label}</span>;
}

export function PriorityChip({ score, label }: { score: number; label: Priority["label"] }) {
  const { t } = useT();
  const cls = label === "Critical" ? "c-r" : label === "High" ? "c-a" : label === "Medium" ? "c-b" : "";
  return <span className={`chip ${cls}`}>{score} · {t(`priority.${label}` as "priority.High")}</span>;
}

export const fmtHours = (h: number) => (Math.abs(h) < 1 ? `${Math.round(Math.abs(h) * 60)} m` : Math.abs(h) < 48 ? `${Math.abs(h).toFixed(0)} h` : `${(Math.abs(h) / 24).toFixed(0)} d`);
export const fmtTime = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Shown when the free server is asleep and the first request is retrying (about a minute). */
export function WakingBanner() {
  const { t } = useT();
  const [waking, setWaking] = useState(false);
  useEffect(() => { wakeListeners.add(setWaking); return () => { wakeListeners.delete(setWaking); }; }, []);
  if (!waking) return null;
  return (
    <div role="status" className="banner" style={{ background: "var(--a-bg)", color: "var(--a-fg)", textAlign: "center" }}>
      <b>{t("waking.title")}</b> {t("waking.body")}
    </div>
  );
}

/** Shown when the phone has no connection. The app shell and pages already opened still work from the cache. */
export function OfflineBanner() {
  const { t } = useT();
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  if (online) return null;
  return <div role="status" className="banner" style={{ background: "var(--a-bg)", color: "var(--a-fg)", textAlign: "center", borderRadius: 0 }}>{t("offline.banner")}</div>;
}

export function CitizenShell() {
  const { user, signOut } = useAuth();
  const { t } = useT();
  const nav = useNavigate();
  return (
    <div>
      <a className="skip" href="#main">{t("skip")}</a>
      <OfflineBanner />
      <WakingBanner />
      <header style={{ background: "var(--card)", borderBottom: "1px solid var(--line)" }}>
        <div className="container row wrap" style={{ padding: "14px 24px", gap: 16, justifyContent: "space-between" }}>
          <Link to="/" style={{ textDecoration: "none" }}><Logo /></Link>
          <nav className="nav row wrap" style={{ gap: 4 }} aria-label={t("nav.main")}>
            <NavLink to="/app" end>{t("nav.home")}</NavLink><NavLink to="/app/report">{t("nav.report")}</NavLink><NavLink to="/track">{t("nav.track")}</NavLink><NavLink to="/hotspots">{t("nav.hotspots")}</NavLink><NavLink to="/open-data">{t("nav.openData")}</NavLink><NavLink to="/settings">{t("nav.settings")}</NavLink>
            {user && user.role !== "citizen" && <NavLink to="/staff">{t("nav.officer")}</NavLink>}
          </nav>
          <div className="row wrap" style={{ gap: 10 }}>
            <LangSwitch />
            {user ? (<><span className="mute" style={{ fontSize: 14 }}>{user.name}</span><button className="btn btn-s" onClick={async () => { await signOut(); nav("/"); }}>{t("nav.signOut")}</button></>)
              : <Link className="btn btn-s btn-p" to="/login">{t("nav.signIn")}</Link>}
          </div>
        </div>
      </header>
      <div id="main" tabIndex={-1}><Outlet /></div>
    </div>
  );
}

export function StaffShell() {
  const { user, signOut } = useAuth();
  const nav = useNavigate();
  return (
    <div data-theme="dark" style={{ background: "var(--paper)", color: "var(--ink)", minHeight: "100vh" }}>
      <a className="skip" href="#main">Skip to main content</a>
      <OfflineBanner />
      <WakingBanner />
      <header style={{ background: "#07100E", borderBottom: "1px solid var(--line)" }}>
        <div className="row wrap" style={{ padding: "14px 32px", gap: 16, justifyContent: "space-between" }}>
          <Link to="/staff" style={{ textDecoration: "none" }}><Logo /></Link>
          <nav className="nav row wrap" style={{ gap: 4 }} aria-label="Officer"><NavLink to="/staff" end>Priority queue</NavLink><NavLink to="/staff/hotspots">Hotspots</NavLink><NavLink to="/staff/analytics">Analytics</NavLink><NavLink to="/staff/field">Field</NavLink>{user?.role === "admin" && <NavLink to="/staff/admin">Admin</NavLink>}<NavLink to="/staff/settings">Settings</NavLink><NavLink to="/open-data">Open data</NavLink></nav>
          <div className="row" style={{ gap: 10 }}>
            <span className="mute" style={{ fontSize: 14 }}>{user?.name} · {user?.role}</span>
            <button className="btn btn-s" onClick={async () => { await signOut(); nav("/"); }}>Sign out</button>
          </div>
        </div>
      </header>
      <div id="main" tabIndex={-1}><Outlet /></div>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card" style={{ padding: 32, textAlign: "center" }}>
      <h2 className="h3">{title}</h2>
      <div className="p" style={{ marginTop: 8 }}>{children}</div>
    </div>
  );
}

export const Skeleton = ({ rows = 3 }: { rows?: number }) => (
  <div style={{ display: "grid", gap: 12 }} aria-label="Loading" role="status">
    {Array.from({ length: rows }, (_, i) => <div key={i} className="skel" style={{ height: 64 }} />)}
  </div>
);
