/** Remembers the last status a citizen looked at, so Home can say "Updated" when it has moved on. Device-local. */
const KEY = "cr_seen";
type Seen = Record<string, string>;
const sig = (status: string, level: number) => `${status}:${level}`;

function read(): Seen { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { return {}; } }
function write(s: Seen) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage blocked */ } }

export function markSeen(id: string, status: string, level: number) { const s = read(); s[id] = sig(status, level); write(s); }

/** Returns the ids that changed since they were last viewed. First sight of an id counts as seen. */
export function changedSince(rows: { id: string; status: string; escalation_level: number }[]): Set<string> {
  const s = read(), out = new Set<string>();
  for (const r of rows) {
    if (s[r.id] === undefined) s[r.id] = sig(r.status, r.escalation_level);
    else if (s[r.id] !== sig(r.status, r.escalation_level)) out.add(r.id);
  }
  write(s);
  return out;
}
