// Thin client for the FastAPI backend. The free host sleeps after 15 idle minutes, so calls retry and report "waking up".
export const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:8000";
export const localDirectory = Boolean(import.meta.env.VITE_LOCAL_DATA) || !import.meta.env.VITE_FIREBASE_API_KEY;
export interface OfficerCandidate { uid: string; email: string | null; department: string | null }

export async function portalAccess(token: string): Promise<{role: "citizen" | "staff" | "admin"; department?: string}> {
  const res = await fetch(API_URL + "/me/access", {headers: {Authorization: "Bearer " + token}, cache: "no-store"});
  if (!res.ok) throw new Error("Could not load your account access.");
  return res.json();
}

export interface Top3 { category: string; p: number }
export interface Priority { score: number; label: "Critical" | "High" | "Medium" | "Low"; safety: boolean; parts: Record<string, number> }
export interface Duplicate { id: string; distance_m: number; similarity: number; subcategory: string; reports: number; status: string }
export interface Preview {
  language: string; category: string; subcategory: string; department: string; confidence: number; needs_review: boolean;
  top3: Top3[]; priority: Priority; sla_hours: number; duplicates: Duplicate[]; model_version: string;
}
export interface TimelineEvent { status: string; at: string; by: string; note: string | null }
export interface Summary {
  id: string; category: string; subcategory: string; department: string; priority: { score: number; label: Priority["label"] };
  status: string; escalation_level: number; due_at: string; created_at: string; reports: number; needs_review: boolean;
  assignee: string | null; hours_left?: number; location?: { lat: number; lng: number; label?: string | null };
}
export interface Detail extends Summary { can_review?: boolean; timeline: TimelineEvent[]; location: { lat: number; lng: number }; escalation_chain: string[]; text?: string; language?: string; confidence?: number; photo?: string | null; videos?: string[] }
export interface DeptStat { department: string; total: number; resolved: number; on_time: number; open: number; overdue: number; on_time_rate: number | null }
export interface PublicStats { totals: Omit<DeptStat, "department">; departments: DeptStat[] }

export interface Cluster { id: string; category: string; lat: number; lng: number; count: number; reports: number; radius_m: number; avg_priority: number; complaint_ids: string[]; updated_at: string }

export interface PublicSpot { category: string; lat: number; lng: number; count: number; radius_m: number }
export interface Analytics {
  total: number; open: number; resolved: number; escalated: number; needs_review: number; safety: number; avg_resolution_hours: number | null;
  by_status: Record<string, number>; by_priority: Record<string, number>; by_language: Record<string, number>;
  by_category: { category: string; total: number; open: number; resolved: number; overdue: number }[];
  daily: { date: string; received: number; resolved: number }[];
}
export interface SlaInfo { defaults: Record<string, number>; effective: Record<string, number>; safety_hours: number }

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

let tokenProvider: () => Promise<string | null> = async () => null;
let invalidSession: (token: string) => void = () => {};
export const setTokenProvider = (f: () => Promise<string | null>, expired: (token: string) => void) => {
  tokenProvider = f; invalidSession = expired;
};

export const wakeListeners = new Set<(waking: boolean) => void>();
const announce = (w: boolean) => wakeListeners.forEach((f) => f(w));

async function call<T>(path: string, init: RequestInit = {}, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
  if (typeof init.body === "string") headers["Content-Type"] = "application/json";
  const token = await tokenProvider();
  if (token) headers.Authorization = `Bearer ${token}`;
  let waking = false;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(`${API_URL}${path}`, { ...init, headers, signal });
      if (waking) announce(false);
      if (!res.ok) {
        if (res.status === 401 && token?.startsWith("local.")) invalidSession(token);
        const body = await res.json().catch(() => ({}));
        const detail = typeof body.detail === "string" ? body.detail : res.statusText;
        throw new ApiError(res.status, detail);
      }
      return (await res.json()) as T;
    } catch (e) {
      if (e instanceof ApiError || (e as Error).name === "AbortError") throw e;
      // network error or a sleeping server: tell the UI and retry
      const replayable = !init.method || path === "/complaints/preview";
      if (!replayable) throw new ApiError(0, "Connection interrupted. Check the current case status before trying again.");
      if (attempt === 3) break;
      waking = true; announce(true);
      await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
    }
  }
  announce(false);
  throw new ApiError(0, "Could not reach CivicResolve. Check your connection and try again.");
}

const J = (b: unknown) => JSON.stringify(b);
export const canConnectLocalDirectory = Boolean(import.meta.env.VITE_FIREBASE_API_KEY) &&
  (location.protocol === "https:" && new URL(API_URL, location.href).origin === location.origin ||
   [location.hostname, new URL(API_URL, location.href).hostname].every(host => ["127.0.0.1", "localhost", "[::1]"].includes(host)));
function directoryHeaders(access?: string): Record<string, string> {
  if (!access) return {};
  if (!canConnectLocalDirectory) throw new Error("Google directory access requires a trusted same-origin API.");
  return {"X-Directory-Access": access};
}
export const api = {
  health: () => call<{ ok: boolean; model: string; dev: boolean }>("/health"),
  officerCandidates: (access?: string) => call<OfficerCandidate[]>("/admin/officers/candidates", {headers: directoryHeaders(access)}),
  assignOfficer: (uid: string, department: string, access?: string) =>
    call<{uid: string; department: string}>("/admin/officers", {method: "PUT", headers: directoryHeaders(access), body: J({uid, department})}),
  preview: (b: { text: string; lat: number; lng: number; category?: string }, signal?: AbortSignal) => call<Preview>("/complaints/preview", { method: "POST", body: J(b) }, signal),
  create: async (b: { text: string; lat: number; lng: number; label?: string; join_id?: string; category?: string; photo?: string }, video?: File | null) => {
    if (video && import.meta.env.VITE_CHUNKED_VIDEO === "1") {
      const upload = "/video-uploads/" + crypto.randomUUID();
      const chunk = 2 * 1024 * 1024;
      const count = Math.ceil(video.size / chunk);
      if (!count || count > 4) throw new ApiError(422, "Choose a video up to 8 MiB.");
      for (let part = 0; part < count; part++) {
        await call(upload + "/" + part, {method: "PUT", body: video.slice(part * chunk, (part + 1) * chunk)});
      }
      return call<{id: string; joined: boolean; priority?: string; due_at?: string}>(
        upload + "/submit?parts=" + count, {method: "POST", body: J(b)});
    }
    const form = new FormData();
    if (video) { form.append("report", J(b)); form.append("video", video); }
    return call<{ id: string; joined: boolean; priority?: string; due_at?: string }>(
      video ? "/complaints/with-video" : "/complaints", { method: "POST", body: video ? form : J(b) });
  },
  video: async (cid: string, id: string, signal: AbortSignal) => {
    const token = await tokenProvider();
    if (!token) throw new ApiError(401, "Sign in to view this video.");
    const url = API_URL + "/complaints/" + encodeURIComponent(cid) + "/videos/" + encodeURIComponent(id);
    const chunked = import.meta.env.VITE_CHUNKED_VIDEO === "1";
    const blobs: Blob[] = [];
    let count = 1;
    for (let i = 0; i < count; i++) {
      const res = await fetch(url + (chunked ? "?part=" + i : ""), {
        headers: {Authorization: "Bearer " + token}, signal, cache: "no-store"
      });
      if (!res.ok) throw new ApiError(res.status, "Video unavailable.");
      if (chunked) count = Math.ceil(Number(res.headers.get("X-Video-Size")) / (2 * 1024 * 1024));
      blobs.push(await res.blob());
    }
    return new Blob(blobs, {type: blobs[0].type});
  },
  review: (id: string, action: "confirm" | "reopen") => call<Summary>(`/complaints/${encodeURIComponent(id)}/review`, { method: "POST", body: J({ action }) }),
  track: (id: string) => call<Detail>(`/track/${encodeURIComponent(id)}`),
  mine: (id: string) => call<Detail>(`/complaints/${encodeURIComponent(id)}`),
  myComplaints: () => call<Summary[]>("/me/complaints"),
  queue: (department?: string) => call<Summary[]>(`/staff/queue${department ? `?department=${encodeURIComponent(department)}` : ""}`),
  setStatus: (id: string, b: { status: "assigned" | "in_progress" | "resolved"; note?: string; assignee?: string }) =>
    call<Summary>(`/staff/complaints/${encodeURIComponent(id)}/status`, { method: "PATCH", body: J(b) }),
  clusters: () => call<Cluster[]>("/staff/clusters"),
  analytics: (department?: string) => call<Analytics>(`/staff/analytics${department ? `?department=${encodeURIComponent(department)}` : ""}`),
  departments: () => call<string[]>("/departments"),
  sla: () => call<SlaInfo>("/admin/sla"),
  saveSla: (hours: Record<string, number>) => call<{ effective: Record<string, number> }>("/admin/sla", { method: "PUT", body: J({ hours }) }),
  setRole: (b: { email: string; role: "citizen" | "staff" | "admin"; department?: string }) => {
    const send = (access?: string) => call<{ok: boolean}>("/admin/roles", {method: "POST", headers: directoryHeaders(access), body: J(b)});
    return send().catch(async (err: unknown) => {
      if (!(err instanceof ApiError) || err.status !== 428 || !canConnectLocalDirectory) throw err;
      const {authorizeOfficerDirectory} = await import("./firebase");
      return send(await authorizeOfficerDirectory());
    });
  },
  categories: () => call<Record<string, string>>("/categories"),
  publicHotspots: () => call<PublicSpot[]>("/public/hotspots"),
  reassign: (id: string, b: { category: string; note?: string }) => call<Summary>(`/staff/complaints/${encodeURIComponent(id)}/reassign`, { method: "PATCH", body: J(b) }),
  publicStats: () => call<PublicStats>("/public/stats"),
};
