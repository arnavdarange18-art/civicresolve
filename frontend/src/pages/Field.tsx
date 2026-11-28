import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, type Summary } from "../lib/api";
import { Empty, PriorityChip, Skeleton, fmtHours } from "../components/ui";

const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const R = 6371, rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/** One-hand view for officers on site: nearest first, open in maps, start and resolve in two taps. */
export default function Field() {
  const [rows, setRows] = useState<Summary[] | null>(null);
  const [me, setMe] = useState<{ lat: number; lng: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [resolving, setResolving] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.queue().then(setRows).catch((e: Error) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { navigator.geolocation?.getCurrentPosition((p) => setMe({ lat: p.coords.latitude, lng: p.coords.longitude }), () => undefined, { timeout: 8000 }); }, []);

  const sorted = useMemo(() => {
    if (!rows) return null;
    const r = rows.map((c) => ({ c, d: me && c.location ? km(me, c.location) : null }));
    return me ? r.sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9)) : r;
  }, [rows, me]);

  async function act(id: string, status: "in_progress" | "resolved") {
    setBusy(true); setErr(null);
    try { await api.setStatus(id, { status, note: status === "resolved" ? note : undefined }); setResolving(null); setNote(""); await load(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <main style={{ padding: "18px 16px 48px", maxWidth: 560, margin: "0 auto" }}>
      <h1 className="dsp" style={{ fontSize: 30 }}>Field view</h1>
      <p className="mute" style={{ margin: "4px 0 14px", fontSize: 14 }}>{me ? "Nearest first." : "Allow location to sort by distance. Showing by priority."}</p>
      {err && <div role="alert" className="banner c-r" style={{ marginBottom: 12 }}>{err}</div>}
      {!sorted && !err && <Skeleton rows={3} />}
      {sorted && sorted.length === 0 && <Empty title="Nothing to visit.">No open complaints for your department.</Empty>}
      <div style={{ display: "grid", gap: 12 }}>
        {sorted?.map(({ c, d }) => (
          <article key={c.id} className="card" style={{ padding: 16 }}>
            <div className="row" style={{ justifyContent: "space-between", gap: 8 }}><PriorityChip {...c.priority} /><span className="mono mute" style={{ fontSize: 12.5 }}>{d !== null ? `${d < 1 ? Math.round(d * 1000) + " m" : d.toFixed(1) + " km"} · ` : ""}{(c.hours_left ?? 0) < 0 ? "late " : ""}{fmtHours(Math.abs(c.hours_left ?? 0))}</span></div>
            <h2 className="h3" style={{ marginTop: 10, fontSize: 19 }}>{c.subcategory}</h2>
            <p className="mute" style={{ margin: "4px 0 0", fontSize: 13.5 }}>{c.location?.label || c.category} · {c.status.replace("_", " ")}</p>
            <div className="row wrap" style={{ gap: 8, marginTop: 14 }}>
              {c.location && <a className="btn btn-s" style={{ minHeight: 44 }} target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${c.location.lat},${c.location.lng}`}>Directions</a>}
              {c.status !== "in_progress" && <button className="btn btn-s" style={{ minHeight: 44 }} disabled={busy} onClick={() => act(c.id, "in_progress")}>Start work</button>}
              <button className="btn btn-s btn-p" style={{ minHeight: 44 }} onClick={() => setResolving(resolving === c.id ? null : c.id)}>Resolve</button>
              <Link className="btn btn-s" style={{ minHeight: 44 }} to={`/staff/cases/${c.id}`}>Details</Link>
            </div>
            {resolving === c.id && (
              <div style={{ marginTop: 12 }}>
                <label className="lbl" htmlFor={`n-${c.id}`}>What was done? (shown to the citizen)</label>
                <input id={`n-${c.id}`} className="inp" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Pothole filled, site cleared" />
                <button className="btn btn-p btn-block" style={{ marginTop: 10, minHeight: 46 }} disabled={busy || !note.trim()} onClick={() => act(c.id, "resolved")}>{busy ? "Saving…" : "Mark resolved"}</button>
              </div>
            )}
          </article>
        ))}
      </div>
    </main>
  );
}
