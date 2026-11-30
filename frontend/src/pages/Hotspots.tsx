import { ReportDownload } from "../components/ReportDownload";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, type Cluster } from "../lib/api";
import { Empty, Skeleton } from "../components/ui";
import { HotspotMap } from "../components/HotspotMap";

const colour = (p: number) => (p >= 75 ? "#dc2626" : p >= 55 ? "#ea580c" : p >= 35 ? "#ca8a04" : "#16a34a");

export default function Hotspots() {
  const [rows, setRows] = useState<Cluster[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => { api.clusters().then((r) => setRows([...r].sort((a, b) => b.avg_priority - a.avg_priority))).catch((e: Error) => setErr(e.message)); }, []);
  const spots = useMemo(() => (rows ?? []).map((c) => ({ id: c.id, lat: c.lat, lng: c.lng, radius_m: c.radius_m, colour: colour(c.avg_priority), tip: `${c.category}: ${c.count} complaints` })), [rows]);
  const onSelect = useCallback((id: string) => setSel(id), []);

  return (
    <main className="container" style={{ padding: "24px 24px 64px" }}>
      <h1 className="dsp" style={{ fontSize: 34 }}>Hotspots</h1>
      <p className="p mute" style={{ marginTop: 8 }}>Four or more open complaints of the same type within 150 m. Refreshed hourly.</p>
      {rows && rows.length > 0 && <ReportDownload source={{ kind: "allClusters" }} />}
      {err && <div className="banner c-r" role="alert" style={{ marginTop: 16 }}>{err}</div>}
      {!rows && !err && <div style={{ marginTop: 20 }}><Skeleton rows={3} /></div>}
      {rows && rows.length === 0 && <div style={{ marginTop: 20 }}><Empty title="No hotspots yet">Clusters appear after the hourly job finds repeated complaints in one place.</Empty></div>}
      {rows && rows.length > 0 && (
        <div className="row wrap" style={{ gap: 18, marginTop: 20, alignItems: "flex-start" }}>
          <HotspotMap spots={spots} selected={sel} onSelect={onSelect} label="Map of complaint hotspots" />
          <ul style={{ flex: "1 1 280px", listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 10, minWidth: 0 }}>
            {rows.map((c) => (
              <li key={c.id}>
                <button className="card" onClick={() => setSel(c.id)} aria-pressed={sel === c.id}
                  style={{ width: "100%", textAlign: "left", padding: 14, cursor: "pointer", color: "inherit", font: "inherit", borderLeft: `5px solid ${colour(c.avg_priority)}` }}>
                  <strong>{c.category}</strong>
                  <div className="mute" style={{ fontSize: 13.5, marginTop: 4 }}>{c.count} complaints · {c.reports} reports · {c.radius_m} m wide · priority {c.avg_priority}</div>
                </button>
                {sel === c.id && <ReportDownload source={{ kind: "cluster", id: c.id, updatedAt: c.updated_at }} />}
                {sel === c.id && <div style={{ fontSize: 13.5, padding: "6px 4px" }}>{c.complaint_ids.map((id) => <Link key={id} to={`/staff/cases/${id}`} style={{ marginRight: 10 }}>{id}</Link>)}</div>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </main>
  );
}
