import { ReportDownload } from "../components/ReportDownload";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, type Detail, type Summary } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ComplaintVideos } from "../components/ComplaintVideo";
import { Empty, PriorityChip, Skeleton, StatusChip, fmtHours, fmtTime } from "../components/ui";

export function Queue() {
  const { user } = useAuth();
  const [rows, setRows] = useState<Summary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api.queue().then(setRows).catch((e: Error) => setErr(e.message)), []);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);

  const [query, setQuery] = useState("");
  const [priority, setPriority] = useState("");
  const [limit, setLimit] = useState(30);
  const filtered = rows?.filter(r => (!priority || r.priority.label === priority) &&
    [r.id, r.category, r.subcategory, r.department, r.assignee ?? ""].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const late = rows?.filter((r) => (r.hours_left ?? 0) < 0).length ?? 0;
  const critical = rows?.filter((r) => r.priority.label === "Critical").length ?? 0;
  return (
    <main style={{ padding: "28px 32px 56px" }}>
      <h1 className="dsp" style={{ fontSize: 40 }}>Priority queue</h1>
      <p className="mute" style={{ margin: "6px 0 0" }}>{user?.role === "admin" ? "All departments" : user?.department} · refreshes every 30 s</p>
      <div className="row wrap" style={{ gap: 14, marginTop: 22 }}>
        {[["Open", rows?.length ?? "…", ""], ["Critical", critical, "var(--r-fg)"], ["Past deadline", late, "var(--r-fg)"]].map(([l, v, c]) => (
          <div key={l as string} className="card" style={{ flex: "1 1 160px", padding: 18 }}><div className="mute" style={{ fontSize: 13 }}>{l}</div><div className="dsp" style={{ fontSize: 44, marginTop: 6, color: (c as string) || undefined }}>{v}</div></div>
        ))}
      </div>
      <section className="card" style={{ marginTop: 22, overflow: "hidden" }}>
        <div className="queue-tools"><input className="inp" type="search" aria-label="Search complaints" placeholder="Search by ID, issue or department" value={query} onChange={e => { setQuery(e.target.value); setLimit(30); }} />
          <select aria-label="Filter by priority" className="inp" value={priority} onChange={e => { setPriority(e.target.value); setLimit(30); }}>
            <option value="">All priorities</option>{["Critical","High","Medium","Low"].map(p => <option key={p}>{p}</option>)}
          </select>
        </div>
        {err && <div className="banner c-r" role="alert" style={{ margin: 16 }}>{err}</div>}
        {!rows && !err && <div style={{ padding: 16 }}><Skeleton rows={5} /></div>}
        {rows && rows.length === 0 && <div style={{ padding: 24 }}><Empty title="All clear.">No open complaints. New ones appear here as they arrive.</Empty></div>}
        {rows && rows.length > 0 && filtered?.length === 0 && <div style={{padding:20}}>No matching complaints.</div>}
        {filtered && filtered.length > 0 && (
          <div style={{ overflowX: "auto" }}>
            <table className="tbl tbl-cards" style={{ minWidth: 760 }}>
              <thead><tr><th>ID</th><th>Issue</th><th>Priority</th><th>Time left</th><th>Status</th><th>Owner</th></tr></thead>
              <tbody>
                {filtered.slice(0, limit).map((r) => (
                  <tr key={r.id}>
                    <td data-l="ID" className="mono" style={{ fontSize: 12.5 }}><Link to={`/staff/cases/${r.id}`} style={{ color: "var(--acc-t)" }}>{r.id.slice(-6)}</Link></td>
                    <td data-l="Issue"><b>{r.subcategory}</b><div className="mute" style={{ fontSize: 12.5 }}>{r.category}{r.reports > 1 ? ` · ${r.reports} reports` : ""}{r.needs_review ? " · needs review" : ""}</div></td>
                    <td data-l="Priority"><PriorityChip {...r.priority} /></td>
                    <td data-l="Time left" style={{ fontWeight: 700, color: (r.hours_left ?? 1) < 0 ? "var(--r-fg)" : undefined }}>{(r.hours_left ?? 0) < 0 ? "−" : ""}{fmtHours(r.hours_left ?? 0)}</td>
                    <td data-l="Status"><StatusChip status={r.status} level={r.escalation_level} /></td>
                    <td data-l="Owner" className="mute">{r.assignee ?? "Unassigned"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {filtered && filtered.length > limit && <button className="btn btn-s" style={{margin:16}} onClick={() => setLimit(n => n + 30)}>Show more complaints</button>}
      </section>
    </main>
  );
}

export function Case() {
  const { id = "" } = useParams();
  const [c, setC] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [status, setStatus] = useState<"assigned" | "in_progress" | "resolved">("in_progress");
  const [note, setNote] = useState("");
  const [assignee, setAssignee] = useState("");
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  const [cats, setCats] = useState<Record<string, string>>({});
  const [target, setTarget] = useState("");
  const [why, setWhy] = useState("");
  useEffect(() => { api.categories().then(setCats).catch(() => undefined); }, []);

  async function reassign() {
    setBusy(true); setErr(null);
    try { await api.reassign(id, { category: target, note: why || undefined }); nav("/staff"); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }

  const load = useCallback(() => api.mine(id).then(setC).catch((e: Error) => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);

  async function save() {
    setBusy(true); setErr(null);
    try { await api.setStatus(id, { status, note: note || undefined, assignee: assignee || undefined }); setNote(""); await load(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  if (err && !c) return <main style={{ padding: 32 }}><Empty title="Could not open this case">{err}</Empty></main>;
  if (!c) return <main style={{ padding: 32 }}><Skeleton rows={4} /></main>;
  return (
    <main style={{ padding: "28px 32px 56px", maxWidth: 1200 }}>
      <Link to="/staff" className="btn btn-s">← Queue</Link>
      <div className="row wrap" style={{ gap: 8, marginTop: 18 }}><StatusChip status={c.status} level={c.escalation_level} /><PriorityChip {...c.priority} /><span className="chip c-p">{c.reports} report{c.reports > 1 ? "s" : ""}</span></div>
      <h1 className="dsp" style={{ fontSize: 38, marginTop: 14 }}>{c.subcategory} · {c.category}</h1>
      <ReportDownload source={{ kind: "complaint", id: c.id, privateView: true }} />
      <div className="row wrap" style={{ gap: 20, marginTop: 24, alignItems: "flex-start" }}>
        <div style={{ flex: "3 1 520px", display: "grid", gap: 16, minWidth: 0 }}>
          <section className="card" style={{ padding: 24 }}>
            <span className="eyebrow">What the citizen wrote</span>
            <p style={{ margin: "14px 0 0", fontSize: 22, fontWeight: 500, lineHeight: 1.45 }}>{c.text}</p>
            <p className="mute" style={{ fontSize: 13.5, marginTop: 10 }}>Language: {c.language} · AI confidence {c.confidence?.toFixed(2)} · {c.department}</p>
          </section>
          <ComplaintVideos cid={c.id} ids={c.videos} />
          {c.photo && (
            <section className="card" style={{ padding: 24 }}>
              <span className="eyebrow">Photo from the citizen</span>
              <img src={c.photo} alt="Photo attached to the complaint" style={{ display: "block", marginTop: 14, maxWidth: "100%", maxHeight: 420, borderRadius: 12 }} />
            </section>
          )}
          <section className="card" style={{ padding: 24 }}>
            <span className="eyebrow">Activity</span>
            <ul style={{ listStyle: "none", margin: "14px 0 0", padding: 0, display: "grid", gap: 10, fontSize: 14 }}>
              {[...c.timeline].reverse().map((e, i) => <li key={i}><b>{e.by}</b> · {e.status}{e.note ? `: ${e.note}` : ""} <span className="mute">· {fmtTime(e.at)}</span></li>)}
            </ul>
          </section>
        </div>
        <aside style={{ flex: "1 1 320px", display: "grid", gap: 16, minWidth: 0 }}>
          <section className="card" style={{ padding: 22 }}>
            <span className="eyebrow">Service-level clock</span>
            <div className="dsp" style={{ fontSize: 44, marginTop: 10, color: new Date(c.due_at).getTime() < Date.now() ? "var(--r-fg)" : undefined }}>{fmtHours((new Date(c.due_at).getTime() - Date.now()) / 3.6e6)}{new Date(c.due_at).getTime() < Date.now() ? " late" : ""}</div>
          </section>
          <section className="card" style={{ padding: 22 }}>
            <span className="eyebrow">Escalation</span>
            <ol style={{ listStyle: "none", margin: "14px 0 0", padding: 0, display: "grid", gap: 8, fontSize: 14 }} aria-label="Escalation chain">
              {c.escalation_chain.map((s, i) => (
                <li key={s} className="row" style={{ gap: 10 }} aria-current={i === c.escalation_level ? "step" : undefined}>
                  <span className={`chip ${i < c.escalation_level ? "c-r" : i === c.escalation_level ? "c-g" : ""}`}>{i < c.escalation_level ? "Passed" : i === c.escalation_level ? "Now with" : "Next"}</span>{s}
                </li>
              ))}
            </ol>
          </section>
          {c.status !== "resolved" && <><section className="card" style={{ padding: 22 }}>
            <span className="eyebrow">Wrong department?</span>
            <p className="mute" style={{ fontSize: 13.5, margin: "10px 0 0" }}>Moves it to the right team and restarts the clock. It leaves your queue.</p>
            <label className="lbl" htmlFor="rc" style={{ marginTop: 12 }}>Correct category</label>
            <select id="rc" className="inp" value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">Choose…</option>
              {Object.entries(cats).filter(([k]) => k !== c.category).map(([k, d]) => <option key={k} value={k}>{k} → {d}</option>)}
            </select>
            <label className="lbl" htmlFor="rw" style={{ marginTop: 12 }}>Why (optional)</label>
            <input id="rw" className="inp" value={why} onChange={(e) => setWhy(e.target.value)} placeholder="It is a drain, not a road" />
            <button className="btn btn-block" style={{ marginTop: 14 }} disabled={busy || !target} onClick={reassign}>Move complaint</button>
          </section>
          <section className="card" style={{ padding: 22 }}>
            <span className="eyebrow">Update this case</span>
            <label className="lbl" htmlFor="st" style={{ marginTop: 14 }}>Status</label>
            <select id="st" className="inp" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}><option value="assigned">Assigned</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option></select>
            <label className="lbl" htmlFor="as" style={{ marginTop: 12 }}>Assign to</label>
            <input id="as" className="inp" value={assignee} onChange={(e) => setAssignee(e.target.value)} placeholder="e.g. R. Verma" />
            <label className="lbl" htmlFor="nt" style={{ marginTop: 12 }}>Note to citizen {status === "resolved" && "(required)"}</label>
            <input id="nt" className="inp" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Site visited, crew booked…" />
            {err && <div role="alert" className="banner c-r" style={{ marginTop: 12 }}>{err}</div>}
            <button className="btn btn-p btn-block" style={{ marginTop: 14 }} disabled={busy || (status === "resolved" && !note.trim())} onClick={save}>{busy ? "Saving…" : "Save"}</button>
          </section></>}
        </aside>
      </div>
    </main>
  );
}
