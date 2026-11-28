import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { API_URL, portalAccess, setTokenProvider } from "./api";

export type Role = "citizen" | "staff" | "admin";
export interface User { uid: string; name: string; role: Role; department?: string }
interface Session { token: string; user: User }
const FIREBASE_ON = Boolean(import.meta.env.VITE_FIREBASE_API_KEY);
const KEY = "cr_local_session";

interface Ctx {
  user: User | null; loading: boolean; firebaseOn: boolean;
  emailSignIn: (email: string, password: string) => Promise<User>;
  register: (name: string, email: string, password: string) => Promise<User>;
  demoSignIn: (persona: string) => Promise<User>;
  googleSignIn: () => Promise<User>;
  signOut: () => Promise<void>;
}
const AuthCtx = createContext<Ctx>(null as unknown as Ctx);
export const useAuth = () => useContext(AuthCtx);

async function request<T>(path: string, method: "GET" | "POST", body?: object, token?: string): Promise<T> {
  const headers: Record<string, string> = {};
  if (body) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = "Bearer " + token;
  const response = await fetch(API_URL + "/auth/" + path, {
    method, headers, body: body ? JSON.stringify(body) : undefined, cache: "no-store",
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(typeof data.detail === "string" ? data.detail : "invalid_registration");
  }
  return response.json() as Promise<T>;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const token = useRef<string | null>(null);
  const save = useCallback((session: Session | null) => {
    token.current = session?.token ?? null;
    try {
      if (session) localStorage.setItem(KEY, session.token);
      else localStorage.removeItem(KEY);
    } catch { /* The current tab can still use the session. */ }
    setUser(session?.user ?? null);
  }, []);

  useMemo(() => setTokenProvider(
    async () => FIREBASE_ON ? (await import("./firebase")).getToken() : token.current,
    expired => { if (token.current === expired) save(null); }
  ), [save]);

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    if (FIREBASE_ON) {
      import("./firebase").then(({ watchAuth }) => {
        if (active) unsubscribe = watchAuth(u => { if (active) { setUser(u); setLoading(false); } });
      }).catch(() => { if (active) setLoading(false); });
    } else {
      async function restore() {
        let saved: string | null = null;
        try { saved = localStorage.getItem(KEY); } catch { /* Storage unavailable. */ }
        token.current = saved;
        try {
          const profile = saved ? {...await request<User>("session", "GET", undefined, saved), ...await portalAccess(saved)} : null;
          if (active && token.current === saved) setUser(profile);
        } catch (e) {
          if (active && token.current === saved) {
            if ((e as Error).message === "invalid_session") save(null);
            else setUser(null);
          }
        } finally { if (active) setLoading(false); }
      }
      const sync = (e: StorageEvent) => { if (e.key === KEY || e.key === null) void restore(); };
      window.addEventListener("storage", sync);
      unsubscribe = () => window.removeEventListener("storage", sync);
      void restore();
    }
    return () => { active = false; unsubscribe(); };
  }, [save]);

  const value = useMemo<Ctx>(() => {
    async function localSignIn(path: string, body?: object) {
      const session = await request<Session>(path, "POST", body);
      session.user = {...session.user, ...await portalAccess(session.token)};
      save(session);
      return session.user;
    }
    return {
      user, loading, firebaseOn: FIREBASE_ON,
      emailSignIn: async (email, password) => {
        if (!FIREBASE_ON) return localSignIn("login", { email, password });
        const profile = await (await import("./firebase")).emailSignIn(email, password);
        setUser(profile); return profile;
      },
      register: async (name, email, password) => {
        if (!FIREBASE_ON) return localSignIn("register", { name, email, password });
        const profile = await (await import("./firebase")).register(name, email, password);
        setUser(profile); return profile;
      },
      demoSignIn: persona => localSignIn("demo/" + encodeURIComponent(persona)),
      googleSignIn: async () => {
        const profile = await (await import("./firebase")).googleSignIn();
        setUser(profile); return profile;
      },
      signOut: async () => {
        if (FIREBASE_ON) await (await import("./firebase")).signOutUser();
        else if (token.current) {
          try { await request("logout", "POST", undefined, token.current); }
          finally { save(null); }
        }
        setUser(null);
      },
    };
  }, [user, loading, save]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
