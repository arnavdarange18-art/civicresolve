import { useEffect, useState } from "react";
import { api, localDirectory, type SlaInfo } from "../lib/api";
import OfficerAssignment from "../components/OfficerAssignment";
import { Skeleton } from "../components/ui";

export default function Admin() {
  const [sla, setSla] = useState<SlaInfo | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [depts, setDepts] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [role, setRole] = useState({ email: "", role: "staff" as "citizen" | "staff" | "admin", department: "" });

  const load = () => api.sla().then((s) => { setSla(s); setDraft(Object.fromEntries(Object.entries(s.effective).map(([k, v]) => [k, String(v)]))); }).catch((e: Error) => setMsg({ ok: false, text: e.message }));
  useEffect(() => {
    load();
    if (!localDirectory) api.departments().then(d => { setDepts(d); setRole(r => ({...r, department: d[0] ?? ""})); })
      .catch((e: Error) => setMsg({ok: false, text: e.message}));
  }, []);

  async function saveSla() {
    if (!sla) return;
    const changed: Record<string, number> = {};
    for (const [k, v] of Object.entries(draft)) { const n = Number(v); if (n !== sla.effective[k]) changed[k] = n; }
    if (!Object.keys(changed).length) return setMsg({ ok: true, text: "Nothing changed." });
    try { await api.saveSla(changed); await load(); setMsg({ ok: true, text: "Saved. New complaints use these deadlines." }); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  }
  async function saveRole() {
    try { await api.setRole({ email: role.email, role: role.role, department: role.role === "staff" ? role.department : undefined }); setMsg({ ok: true, text: `${role.email} is now ${role.role}. They must sign out and in again.` }); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  }

  return (
    <main style={{ padding: "28px 32px 56px", maxWidth: 960 }}>
      <h1 className="dsp" style={{ fontSize: 40 }}>Admin</h1>
      <OfficerAssignment />
      {msg && <div role={msg.ok ? "status" : "alert"} className={`banner ${msg.ok ? "c-g" : "c-r"}`} style={{ marginTop: 16 }}>{msg.text}</div>}

      <section className="card" style={{ padding: 24, marginTop: 20 }}>
        <h2 className="h3">Response deadlines</h2>
        <p className="mute" style={{ margin: "6px 0 16px", fontSize: 14 }}>Hours before an unresolved complaint escalates. Safety risks always get {sla?.safety_hours ?? 2} h. Changes apply to complaints filed from now on.</p>
        {!sla ? <Skeleton rows={4} /> : (
          <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))" }}>
            {Object.keys(sla.defaults).map((k) => (
              <div key={k}>
                <label className="lbl" htmlFor={`sla-${k}`}>{k} <span className="mute">(default {sla.defaults[k]})</span></label>
                <input id={`sla-${k}`} className="inp" type="number" min={1} max={720} value={draft[k] ?? ""} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
              </div>
            ))}
          </div>
        )}
        <button className="btn btn-p" style={{ marginTop: 18 }} onClick={saveSla} disabled={!sla}>Save deadlines</button>
      </section>

      {(import.meta.env.VITE_FIREBASE_API_KEY && !import.meta.env.VITE_LOCAL_DATA) && <section className="card" style={{ padding: 24, marginTop: 18 }}>
        <h2 className="h3">Give someone a role</h2>
        <p className="mute" style={{ margin: "6px 0 16px", fontSize: 14 }}>The person must have signed in once with Google. Roles are stored on their account, not in the database.</p>
        <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          <div><label className="lbl" htmlFor="re">Email</label><input id="re" className="inp" type="email" value={role.email} onChange={(e) => setRole({ ...role, email: e.target.value })} placeholder="officer@example.com" /></div>
          <div><label className="lbl" htmlFor="rr">Role</label><select id="rr" className="inp" value={role.role} onChange={(e) => setRole({ ...role, role: e.target.value as typeof role.role })}><option value="staff">Officer (staff)</option><option value="admin">Admin</option><option value="citizen">Citizen</option></select></div>
          {role.role === "staff" && <div><label className="lbl" htmlFor="rd">Department</label><select id="rd" className="inp" value={role.department} onChange={(e) => setRole({ ...role, department: e.target.value })}>{depts.map((d) => <option key={d}>{d}</option>)}</select></div>}
        </div>
        <button className="btn btn-p" style={{ marginTop: 18 }} onClick={saveRole} disabled={!role.email.includes("@")}>Save role</button>
      </section>}
    </main>
  );
}
