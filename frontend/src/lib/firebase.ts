// Email/password and Google share one Firebase session and one backend identity.
import { initializeApp } from "@firebase/app";
import { GoogleAuthProvider, connectAuthEmulator, createUserWithEmailAndPassword, getAuth, onIdTokenChanged, reauthenticateWithPopup, signInWithEmailAndPassword, signInWithPopup, signOut, updateProfile, type User as FirebaseUser } from "@firebase/auth";
import type { User } from "./auth";

const app = initializeApp({
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
});
const auth = getAuth(app);
if (import.meta.env.DEV && import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_HOST && app.options.projectId?.startsWith("demo-")) {
  connectAuthEmulator(auth, "http://" + import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_HOST);
}
const google = new GoogleAuthProvider();
google.setCustomParameters({ prompt: "select_account" });

async function profile(fb: FirebaseUser): Promise<User> {
  const { claims } = await fb.getIdTokenResult();
  return { uid: fb.uid, name: fb.displayName ?? fb.email ?? "Citizen",
    role: (claims.role as User["role"]) ?? "citizen", department: claims.department as string | undefined };
}

export function watchAuth(cb: (u: User | null) => void) {
  let refreshed: FirebaseUser | null = null;
  return onIdTokenChanged(auth, async fb => {
    try {
      if (fb !== refreshed) {
        refreshed = fb;
        if (fb) await fb.getIdToken(true);
      }
      const next = fb ? await profile(fb) : null;
      if (auth.currentUser === fb) cb(next);
    } catch {
      if (auth.currentUser === fb) cb(null);
    }
  });
}
export async function authorizeOfficerDirectory() {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in as the project administrator first.");
  const provider = new GoogleAuthProvider().addScope("https://www.googleapis.com/auth/identitytoolkit");
  const result = await reauthenticateWithPopup(user, provider);
  const token = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
  if (!token) throw new Error("Google did not authorize the Firebase user directory.");
  return token;
}
export const getToken = async () => auth.currentUser?.getIdToken() ?? null;
export const emailSignIn = async (email: string, password: string) =>
  profile((await signInWithEmailAndPassword(auth, email, password)).user);
export async function register(name: string, email: string, password: string) {
  const { user } = await createUserWithEmailAndPassword(auth, email, password);
  await updateProfile(user, { displayName: name });
  return profile(user);
}
export const googleSignIn = async () => profile((await signInWithPopup(auth, google)).user);
export const signOutUser = () => signOut(auth);
