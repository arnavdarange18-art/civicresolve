import { useEffect, useState } from "react";
import { api, type Analytics as A } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Empty, Skeleton } from "../components/ui";

const PRI_COLOUR: Record<string, string> = { Critical: "var(--r-fg)", High: "#ea580c", Medium: "#ca8a04", Low: "var(--g-fg)" };

function Daily({ rows }: { rows: A["daily"] }) {
  const max = Math.max(1, ...rows.flatMap((r) => [r.received, r.resolved]));
  const W = 640, H = 180, pad = 24, bw = (W - pad * 2) / rows.length;
  return (
    <figure style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${W} ${H + 28}`} role="img" aria-label={`Complaints received and resolved per day, last ${rows.length} days`} style={{ width: "100%", height: "auto" }}>
        {[0, 0.5, 1].map((t) => <line key={t} x1={pad} x2={W - pad} y1={H - t * (H - 10)} y2={H - t * (H - 10)} stroke="var(--line)" />)}
        {rows.map((r, i) => {
          const x = pad + i * bw, h1 = (r.received / max) * (H - 10), h2 = (r.resolved / max) * (H - 10);
          return (
            <g key={r.date}>
              <title>{`${r.date}: ${r.received} received, ${r.resolved} resolved`}</title>
              <rect x={x + bw * 0.12} y={H - h1} width={bw * 0.36} height={h1} rx={3} fill="var(--acc)" />
              <rect x={x + bw * 0.52} y={H - h2} width={bw * 0.36} height={h2} rx={3} fill="var(--g-fg)" />
              {i % 2 === 0 && <text x={x + bw / 2} y={H + 18} textAnchor="middle" fontSize="10" fill="var(--mute)">{r.date.slice(8)}</text>}
            </g>
          );
        })}
        <text x={pad} y={10} fontSize="10" fill="var(--mute)">{max}</text>
      </svg>
      <figcaption className="row" style={{ gap: 16, fontSize: 13, marginTop: 6 }}>
        <span><i style={{ display: "inline-block", width: 10, height: 10, borderRadius: 3, background: "var(--acc)", marginRight: 6 }} />Received</span>
        <span><i style={{ display: "inline-block", width: 10, height: 10, borderRadius: 3, background: "var(--g-fg)", marginRight: 6 }} />Resolved</span>
        <span className="mute">Day of month, last 14 days</span>
      </figcaption>
    </figure>
  );
}

export default function Analytics() {
  const { user } = useAuth();
  const [depts, setDepts] = useState<string[]>([]);
  const [dept, setDept] = useState("");
  const [a, setA] = useState<A | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (user?.role === "admin") api.departments().then(setDepts).catch(() => undefined); }, [user]);
  useEffect(() => { setA(null); setErr(null); api.analytics(dept || undefined).then(setA).catch((e: Error) => setErr(e.message)); }, [dept]);

  const tiles = a ? [["Total", a.total], ["Open", a.open], ["Resolved", a.resolved], ["Escalated", a.escalated], ["Safety risks open", a.safety],
    ["Avg. fix time", a.avg_resolution_hours === null ? "n/a" : `${a.avg_resolution_hours} h`]] : [];
  return (
    <main style={{ padding: "28px 32px 56px" }}>
      <div className="row wrap" style={{ justifyContent: "space-between", gap: 12 }}>
        <div><h1 className="dsp" style={{ fontSize: 40 }}>Analytics</h1><p className="mute" style={{ margin: "6px 0 0" }}>{user?.role === "admin" ? (dept || "All departments") : user?.department}</p></div>
        {user?.role === "admin" && (
          <div style={{ minWidth: 240 }}>
            <label className="lbl" htmlFor="dp">Department</label>
            <select id="dp" className="inp" value={dept} onChange={(e) => setDept(e.target.value)}><option value="">All departments</option>{depts.map((d) => <option key={d}>{d}</option>)}</select>
          </div>
        )}
      </div>
      {err && <div className="banner c-r" role="alert" style={{ marginTop: 18 }}>{err}</div>}
      {!a && !err && <div style={{ marginTop: 20 }}><Skeleton rows={4} /></div>}
      {a && a.total === 0 && <div style={{ marginTop: 20 }}><Empty title="No data yet">Charts appear once complaints arrive.</Empty></div>}
      {a && a.total > 0 && (
        <>
          <div className="row wrap" style={{ gap: 14, marginTop: 22 }}>
            {tiles.map(([l, v]) => <div key={l as string} className="card" style={{ flex: "1 1 150px", padding: 18 }}><div className="mute" style={{ fontSize: 13 }}>{l}</div><div className="dsp" style={{ fontSize: 38, marginTop: 6 }}>{v}</div></div>)}
          </div>
          <div className="row wrap" style={{ gap: 18, marginTop: 18, alignItems: "stretch" }}>
            <section className="card" style={{ flex: "2 1 460px", padding: 22, minWidth: 0 }}><h2 className="h3" style={{ marginBottom: 12 }}>Last 14 days</h2><Daily rows={a.daily} /></section>
            <section className="card" style={{ flex: "1 1 280px", padding: 22, minWidth: 0 }}>
              <h2 className="h3">By priority</h2>
              <div style={{ display: "grid", gap: 14, marginTop: 16 }}>
                {Object.entries(a.by_priority).map(([k, v]) => (
                  <div key={k}><div className="row" style={{ justifyContent: "space-between", fontSize: 14, marginBottom: 6 }}><span>{k}</span><b className="mono">{v}</b></div>
                    <div className="meter"><i style={{ width: `${(100 * v) / a.total}%`, background: PRI_COLOUR[k] }} /></div></div>
                ))}
              </div>
              <p className="mute" style={{ fontSize: 13, marginTop: 16 }}>{a.needs_review} open complaint{a.needs_review === 1 ? "" : "s"} still need a human to confirm the category.</p>
            </section>
          </div>
          <section className="card" style={{ marginTop: 18, padding: 22, overflowX: "auto" }}>
            <h2 className="h3">By category</h2>
            <table className="tbl" style={{ marginTop: 10, minWidth: 560 }}>
              <thead><tr><th>Category</th><th>Total</th><th>Open</th><th>Resolved</th><th>Past deadline</th><th style={{ width: "28%" }}>Share resolved</th></tr></thead>
              <tbody>
                {a.by_category.map((c) => (
                  <tr key={c.category}><td>{c.category}</td><td className="mono">{c.total}</td><td className="mono">{c.open}</td><td className="mono">{c.resolved}</td>
                    <td className="mono" style={{ color: c.overdue ? "var(--r-fg)" : undefined }}>{c.overdue}</td>
                    <td><div className="meter"><i style={{ width: `${(100 * c.resolved) / c.total}%`, background: "var(--g-fg)" }} /></div></td></tr>
                ))}
              </tbody>
            </table>
          </section>
          <p className="mute" style={{ fontSize: 13, marginTop: 14 }}>Languages: {Object.entries(a.by_language).map(([k, v]) => `${k} ${v}`).join(" · ")}</p>
        </>
      )}
    </main>
  );
}
