import { ReportDownload } from "../components/ReportDownload";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, type PublicSpot } from "../lib/api";
import { useT } from "../lib/i18n";
import { Empty, Skeleton } from "../components/ui";
import { HotspotMap } from "../components/HotspotMap";

const colour = (n: number) => (n >= 10 ? "#dc2626" : n >= 6 ? "#ea580c" : "#ca8a04");

/** For everyone, no sign-in. Rounded locations, counts only. */
export default function PublicHotspots() {
  const { t, cat } = useT();
  const [rows, setRows] = useState<PublicSpot[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => { api.publicHotspots().then((r) => setRows([...r].sort((a, b) => b.count - a.count))).catch((e: Error) => setErr(e.message)); }, []);
  const spots = useMemo(() => (rows ?? []).map((c, i) => ({ id: String(i), lat: c.lat, lng: c.lng, radius_m: c.radius_m, colour: colour(c.count), tip: `${cat(c.category)}: ${c.count}` })), [rows, cat]);
  const onSelect = useCallback((id: string) => setSel(id), []);

  return (
    <main className="container" style={{ padding: "32px 24px 72px" }}>
      <Link to="/" style={{ fontSize: 14, color: "var(--mute)", textDecoration: "none" }}>{t("common.back")}</Link>
      <span className="eyebrow" style={{ display: "block", marginTop: 18 }}>{t("nav.hotspots")}</span>
      <h1 className="dsp" style={{ fontSize: "clamp(34px, 6vw, 56px)", marginTop: 14 }}>{t("hot.h1")}</h1>
      <p className="p" style={{ marginTop: 14, maxWidth: 700, fontSize: 18 }}>{t("hot.lead")}</p>
      {err && <div className="banner c-r" role="alert" style={{ marginTop: 20 }}>{err}</div>}
      {!rows && !err && <div style={{ marginTop: 24 }}><Skeleton rows={3} /></div>}
      {rows && rows.length === 0 && <div style={{ marginTop: 24 }}><Empty title={t("hot.emptyT")}>{t("hot.emptyB")}</Empty></div>}
      {rows && rows.length > 0 && (
        <div className="row wrap" style={{ gap: 18, marginTop: 24, alignItems: "flex-start" }}>
          <HotspotMap spots={spots} selected={sel} onSelect={onSelect} label={t("hot.map")} />
          <ul style={{ flex: "1 1 280px", listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 10, minWidth: 0 }}>
            {rows.map((c, i) => (
              <li key={i}>
                <button className="card" onClick={() => setSel(String(i))} aria-pressed={sel === String(i)}
                  style={{ width: "100%", textAlign: "left", padding: 14, cursor: "pointer", color: "inherit", font: "inherit", borderLeft: `5px solid ${colour(c.count)}` }}>
                  <strong>{cat(c.category)}</strong>
                  <div className="mute" style={{ fontSize: 13.5, marginTop: 4 }}>{t("hot.row", { n: c.count, r: c.radius_m })}</div>
                </button>
                {sel === String(i) && <ReportDownload source={{ kind: "publicSpot", spot: c }} />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </main>
  );
}
