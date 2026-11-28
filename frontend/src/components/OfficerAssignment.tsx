import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError, canConnectLocalDirectory, type OfficerCandidate } from "../lib/api";

export default function OfficerAssignment() {
  const [users, setUsers] = useState<OfficerCandidate[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [uid, setUid] = useState("");
  const [department, setDepartment] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const access = useRef<string>();
  const [needsConnection, setNeedsConnection] = useState(false);
  const handleError = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 428 && canConnectLocalDirectory) {
      access.current = undefined;
      setNeedsConnection(true);
    }
    setError(e instanceof Error ? e.message : "Could not reach the user directory.");
  }, []);
  const selected = users.find(u => u.uid === uid);
  const load = useCallback(async () => {
    setLoading(true); setError(""); setNotice("");
    try {
      const [people, units] = await Promise.all([api.officerCandidates(access.current), api.departments()]);
      setUsers(people); setDepartments(units); setUid(""); setDepartment("");
      setNeedsConnection(false);
    } catch (e) { handleError(e); }
    finally { setLoading(false); }
  }, [handleError]);
  useEffect(() => { void load(); }, [load]);

  async function connect() {
    setLoading(true);
    try {
      access.current = await (await import("../lib/firebase")).authorizeOfficerDirectory();
      await load();
    } catch (e) { handleError(e); }
    finally { setLoading(false); }
  }

  async function assign(event: FormEvent) {
    event.preventDefault();
    if (!selected || !department || saving) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const result = await api.assignOfficer(uid, department, access.current);
      setUsers(prev => prev.map(u => u.uid === result.uid ? {...u, department: result.department} : u));
      setNotice(`${selected.email || selected.uid} is now an officer in ${result.department}. They can refresh CivicResolve to see their officer access.`);
    } catch (e) { handleError(e); }
    finally { setSaving(false); }
  }

  return <section className="card" style={{padding: 24, marginTop: 20}}>
    <h2 className="h3">Assign an officer</h2>
    <p className="mute">Choose a user by verified email or account ID, then select the department whose complaints they will handle. Users can find their account ID in Settings.</p>
    <form onSubmit={assign}>
      <div style={{display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", gap: 14}}>
        <div><label className="lbl" htmlFor="officer-user">User</label>
          <select className="inp" id="officer-user" required disabled={loading || saving} value={uid}
            onChange={e => { const id = e.target.value; setUid(id); setDepartment(users.find(u => u.uid === id)?.department ?? ""); setNotice(""); setError(""); }}>
            <option value="">{loading ? "Loading users…" : "Choose a user"}</option>
            {users.map(u => <option key={u.uid} value={u.uid}>{u.email || u.uid}{u.department ? " · " + u.department : ""}</option>)}
          </select></div>
        <div><label className="lbl" htmlFor="officer-department">Department</label>
          <select className="inp" id="officer-department" required disabled={loading || saving} value={department}
            onChange={e => { setDepartment(e.target.value); setNotice(""); setError(""); }}>
            <option value="">Choose a department</option>
            {departments.map(d => <option key={d}>{d}</option>)}
          </select></div>
      </div>
      {!loading && !users.length && !error && <p className="mute">No eligible users yet. Ask the user to open CivicResolve while signed in, then refresh this list.</p>}
      <div className="row wrap" style={{gap: 12, marginTop: 16}}>
        {needsConnection && <button className="btn btn-s" type="button" onClick={connect} disabled={loading || saving}>Connect Firebase directory</button>}
        <button className="btn btn-p" disabled={loading || saving || !selected || !department || selected.department === department}>{saving ? "Saving…" : "Assign officer"}</button>
        <button type="button" className="btn btn-s" disabled={loading || saving} onClick={load}>Refresh users</button>
      </div>
      {notice && <p role="status" className="banner c-g">{notice}</p>}
      {error && <p role="alert" className="banner c-r">{error}</p>}
    </form>
  </section>;
}
