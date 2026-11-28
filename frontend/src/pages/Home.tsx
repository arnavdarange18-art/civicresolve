import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type Summary } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useT } from "../lib/i18n";
import { changedSince } from "../lib/seen";
import { Empty, PriorityChip, Skeleton, StatusChip, fmtTime } from "../components/ui";

export default function Home() {
  const { user } = useAuth();
  const { t, cat, dept } = useT();
  const [rows, setRows] = useState<Summary[] | null>(null);
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { api.myComplaints().then((r) => { setChanged(changedSince(r)); setRows(r); }).catch((e: Error) => setErr(e.message)); }, []);
  const [filter, setFilter] = useState<"all" | "open" | "resolved">("all");
  const open = rows?.filter((r) => r.status !== "resolved").length ?? 0;

  return (
    <main className="container" style={{ padding: "40px 24px 64px" }}>
      <span className="eyebrow">{t("home.eyebrow")}</span>
      <h1 className="dsp" style={{ fontSize: "clamp(34px, 5vw, 52px)", marginTop: 12 }}>{t("home.hello", { name: user?.name ?? "" })}</h1>
      <p className="p" style={{ marginTop: 10 }}>{rows ? (open === 0 ? t("home.open0") : open === 1 ? t("home.open1") : t("home.openN", { n: open })) : t("common.loading")}</p>

      <section className="card" style={{ marginTop: 26, padding: 26, background: "#0F2420", color: "#F6F3EC", border: 0 }}>
        <div className="row wrap" style={{ gap: 20, justifyContent: "space-between" }}>
          <div><h2 className="h3" style={{ fontSize: 26, color: "#fff" }}>{t("home.cta")}</h2><p style={{ margin: "6px 0 0", color: "#C6D5CE" }}>{t("home.ctaSub")}</p></div>
          <Link to="/app/report" className="btn" style={{ background: "#FF7A1A", borderColor: "#FF7A1A", color: "#1A0B00", minHeight: 52 }}>{t("common.reportIssue")}</Link>
        </div>
      </section>

      <div className="row wrap" style={{ gap: 24, marginTop: 28, alignItems: "flex-start" }}>
      <div style={{ flex: "2 1 520px", minWidth: 0, display: "grid", gap: 14 }}>
        <div className="row wrap" style={{ gap: 8 }} role="group" aria-label={t("home.eyebrow")}>
          {([["all", "home.fAll"], ["open", "home.fOpen"], ["resolved", "home.fRes"]] as const).map(([v, k]) => (
            <button key={v} className={`btn btn-s ${filter === v ? "btn-p" : ""}`} aria-pressed={filter === v} onClick={() => setFilter(v)}>{t(k)}{rows ? ` ${v === "all" ? rows.length : v === "open" ? open : rows.length - open}` : ""}</button>
          ))}
        </div>
        {err && <div className="banner c-r" role="alert">{err}</div>}
        {!rows && !err && <Skeleton />}
        {rows && rows.length === 0 && <Empty title={t("home.emptyT")}>{t("home.emptyB")} <Link to="/app/report" style={{ color: "var(--acc-t)" }}>{t("home.emptyL")}</Link>.</Empty>}
        {rows?.filter((r) => filter === "all" || (filter === "open") === (r.status !== "resolved")).map((r) => (
          <Link key={r.id} to={`/track/${r.id}`} className="card" style={{ padding: 22, textDecoration: "none", borderColor: changed.has(r.id) ? "var(--acc)" : undefined }}>
            <div className="row wrap" style={{ justifyContent: "space-between", gap: 8 }}>
              <span className="mono mute" style={{ fontSize: 12.5 }}>{r.id} · {fmtTime(r.created_at)}</span>
              <span className="row" style={{ gap: 8 }}>{changed.has(r.id) && <span className="chip c-a">{t("home.updated")}</span>}<StatusChip status={r.status} level={r.escalation_level} /></span>
            </div>
            <h3 className="h3" style={{ fontSize: 20, marginTop: 10 }}>{r.subcategory}</h3>
            {r.escalation_level > 0 && r.status !== "resolved" && <div className="banner c-r" style={{ marginTop: 12 }}>{t("home.escAlert", { who: t(`chain.${Math.min(r.escalation_level, 3)}` as "chain.0") })}</div>}
            <div className="row wrap" style={{ gap: 8, marginTop: 10 }}><span className="chip c-b">{cat(r.category)}</span><PriorityChip {...r.priority} /><span className="chip">{dept(r.department)}</span>{r.reports > 1 && <span className="chip c-p">{t("home.reports", { n: r.reports })}</span>}</div>
          </Link>
        ))}
      </div>
      <aside style={{ flex: "1 1 280px", minWidth: 0 }}>
        <section className="card" style={{ padding: 22 }}>
          <h2 className="h3" style={{ fontSize: 18 }}>{t("home.updatesT")}</h2>
          {rows && changed.size === 0 && <p className="mute" style={{ fontSize: 14, margin: "10px 0 0" }}>{t("home.updatesNone")}</p>}
          <ul style={{ listStyle: "none", margin: "10px 0 0", padding: 0, display: "grid", gap: 10, fontSize: 14 }}>
            {rows?.filter((r) => changed.has(r.id)).map((r) => (
              <li key={r.id}><Link to={`/track/${r.id}`} style={{ color: "var(--acc-t)" }}>{t("home.nowIs", { id: r.id.slice(-6), status: r.escalation_level > 0 && r.status !== "resolved" ? t("status.escalated") : t(`status.${r.status}` as "status.received") })}</Link></li>
            ))}
          </ul>
        </section>
      </aside>
      </div>
    </main>
  );
}
