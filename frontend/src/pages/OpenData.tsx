import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type PublicStats } from "../lib/api";
import { useT } from "../lib/i18n";
import { Empty, Skeleton } from "../components/ui";

export default function OpenData() {
  const { t, dept } = useT();
  const [s, setS] = useState<PublicStats | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.publicStats().then(setS).catch((e: Error) => setErr(e.message)); }, []);
  const rate = (r: number | null) => (r === null ? t("od.na") : `${r}%`);

  return (
    <main className="container" style={{ padding: "32px 24px 72px" }}>
      <Link to="/" style={{ fontSize: 14, color: "var(--mute)", textDecoration: "none" }}>{t("common.back")}</Link>
      <span className="eyebrow" style={{ display: "block", marginTop: 18 }}>{t("od.eyebrow")}</span>
      <h1 className="dsp" style={{ fontSize: "clamp(38px, 6vw, 60px)", marginTop: 14 }}>{t("od.h1")}</h1>
      <p className="p" style={{ marginTop: 14, maxWidth: 700, fontSize: 18 }}>{t("od.lead")}</p>
      <p style={{ marginTop: 10 }}><Link to="/hotspots" style={{ color: "var(--acc-t)", fontWeight: 600 }}>{t("od.hotLink")} →</Link></p>
      {err && <div className="banner c-r" role="alert" style={{ marginTop: 20 }}>{err}</div>}
      {!s && !err && <div style={{ marginTop: 24 }}><Skeleton rows={3} /></div>}
      {s && s.totals.total === 0 && <div style={{ marginTop: 24 }}><Empty title={t("od.emptyT")}>{t("od.emptyB")}</Empty></div>}
      {s && s.totals.total > 0 && (
        <>
          <div className="row wrap" style={{ gap: 14, marginTop: 26 }}>
            {([["od.received", s.totals.total], ["od.resolved", s.totals.resolved], ["od.onTime", rate(s.totals.on_time_rate)], ["od.overdue", s.totals.overdue]] as const).map(([l, v]) => (
              <div key={l} className="card" style={{ flex: "1 1 200px", padding: 22 }}><div className="mute" style={{ fontSize: 13.5 }}>{t(l)}</div><div className="dsp" style={{ fontSize: 48, marginTop: 6 }}>{v}</div></div>
            ))}
          </div>
          <section className="card" style={{ marginTop: 18, padding: 24 }}>
            <h2 className="h3">{t("od.byDept")}</h2>
            <div style={{ display: "grid", gap: 16, marginTop: 18 }}>
              {s.departments.map((d) => (
                <div key={d.department}>
                  <div className="row wrap" style={{ justifyContent: "space-between", fontSize: 14.5, marginBottom: 6, gap: 8 }}><span>{dept(d.department)}</span><span className="mono mute">{t("od.dRow", { t: d.total, o: d.open, r: d.on_time_rate === null ? t("od.noFix") : t("od.pctOn", { p: d.on_time_rate }) })}</span></div>
                  <div className="meter" role="img" aria-label={`${dept(d.department)}: ${rate(d.on_time_rate)}`}><i style={{ width: `${d.on_time_rate ?? 0}%`, background: (d.on_time_rate ?? 0) >= 65 ? "var(--green)" : "var(--acc)" }} /></div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </main>
  );
}
