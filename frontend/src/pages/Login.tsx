import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, ChevronDown, Eye, EyeOff, HardHat, KeyRound, Mail, MapPin, Search, SlidersHorizontal, UserRound } from "lucide-react";
import { Logo } from "../components/ui";
import { useAuth, type User } from "../lib/auth";
import { LangSwitch, useT } from "../lib/i18n";
import type { Key } from "../i18n/en";
import "../styles/account.css";

const personas = [
  { id: "priya", label: "login.p1", icon: UserRound },
  { id: "khan", label: "login.p2", icon: HardHat },
  { id: "admin", label: "login.p3", icon: SlidersHorizontal },
] as const;

function errorLabel(error: unknown): Key {
  const e = error as { code?: string; message?: string };
  switch (e.code ?? e.message) {
    case "email_in_use": case "auth/email-already-in-use": return "account.duplicate";
    case "invalid_credentials": case "auth/invalid-credential": case "auth/user-not-found": case "auth/wrong-password": return "account.invalid";
    case "auth/weak-password": case "auth/password-does-not-meet-requirements": return "account.weak";
    case "auth/invalid-email": case "invalid_registration": return "account.check";
    case "auth/too-many-requests": return "account.wait";
    case "auth/operation-not-allowed": return "account.provider";
    case "auth/popup-blocked": return "account.popupBlocked";
    case "auth/unauthorized-domain": return "account.domain";
    case "auth/account-exists-with-different-credential": return "account.otherMethod";
    case "auth/popup-closed-by-user": return "account.cancelled";
    default: return "account.unavailable";
  }
}

export default function Login({ registering = false }: { registering?: boolean }) {
  const { t } = useT();
  const { emailSignIn, register, demoSignIn, googleSignIn, firebaseOn } = useAuth();
  const { state } = useLocation();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Key | null>(null);

  async function enter(action: () => Promise<User>) {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const user = await action();
      const from = state?.from;
      const permitted = typeof from === "string" && /^\/(app|track|settings|staff)(\/|$)/.test(from)
        && (!from.startsWith("/staff") || user.role !== "citizen")
        && (from !== "/staff/admin" || user.role === "admin");
      nav(permitted ? from : user.role === "citizen" ? "/app" : "/staff", { replace: true });
    } catch (e) { setError(errorLabel(e)); }
    finally { setBusy(false); }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (registering && !name.trim()) { setError("account.check"); return; }
    void enter(() => registering ? register(name.trim(), email.trim(), password) : emailSignIn(email.trim(), password));
  }

  return <div className="account-page">
    <a className="skip" href="#account-main">{t("skip")}</a>
    <header className="account-header"><div className="account-frame">
      <Link to="/" className="brand-link"><Logo size={36} /></Link>
      <div className="account-header-actions"><Link to="/" className="return-link"><ArrowLeft size={15}/>{t("account.home")}</Link><LangSwitch /></div>
    </div></header>
    <main className="account-frame account-layout" id="account-main">
      <figure className="account-print">
        <div className="print-heading"><span className="print-rule"/>{t("portal.kicker")}</div>
        <div className="print-title">{t("portal.title1")} <em>{t("portal.title2")}</em></div>
        <img src="/delhi-streetscape.webp" alt={t("portal.alt")} width="1536" height="1024" />
        <figcaption><span><MapPin size={14}/>{t("portal.place")}</span><span>28.613° N · 77.229° E</span></figcaption>
      </figure>

      <section className="account-panel" aria-labelledby="account-title">
        <nav className="account-tabs" aria-label={t("account.access")}>
          <Link to="/login" state={state} aria-current={!registering ? "page" : undefined}>{t("nav.signIn")}</Link>
          <Link to="/register" state={state} aria-current={registering ? "page" : undefined}>{t("account.register")}</Link>
        </nav>
        <h1 id="account-title">{t(registering ? "account.newTitle" : "login.h1")}</h1>
        <p className="account-intro">{t(registering ? "account.newLead" : "account.signLead")}</p>
        <form className="account-form" onSubmit={submit}>
          {registering && <div><label htmlFor="account-name">{t("account.name")}</label>
            <div className="account-field"><UserRound/><input id="account-name" name="name" autoComplete="name" required maxLength={100} value={name} onChange={e => setName(e.target.value)}/></div></div>}
          <div><label htmlFor="account-email">{t("account.email")}</label>
            <div className="account-field"><Mail/><input id="account-email" type="email" name="email" autoComplete={registering ? "email" : "username"} autoCapitalize="none" spellCheck={false} placeholder="you@example.com" maxLength={254} required value={email} onChange={e => setEmail(e.target.value)}/></div></div>
          <div><label htmlFor="account-password">{t("account.password")}</label>
            <div className="account-field"><KeyRound/><input id="account-password" type={visible ? "text" : "password"} name="password" autoComplete={registering ? "new-password" : "current-password"} minLength={registering ? 8 : 1} maxLength={128} required value={password} onChange={e => setPassword(e.target.value)} aria-describedby={registering ? "password-help" : undefined}/>
              <button type="button" className="eye-button" aria-label={t(visible ? "account.hide" : "account.show")} onClick={() => setVisible(v => !v)}>{visible ? <EyeOff/> : <Eye/>}</button></div>
            {registering && <small className="password-help" id="password-help">{t("account.hint")}</small>}</div>
          {error && <div role="alert" className="banner c-r">{t(error)}</div>}
          <button className="btn btn-p account-submit" type="submit" disabled={busy}>{t(busy ? "account.pending" : registering ? "account.register" : "nav.signIn")}<ArrowRight size={17}/></button>
        </form>
        {firebaseOn ? <button className="btn account-google" disabled={busy} onClick={() => enter(googleSignIn)}>{t("login.google")}</button> :
          <details className="demo-access"><summary><span>{t("account.demoAccess")}</span><ChevronDown size={16}/></summary>
            <div>{personas.map(({id, label, icon: Icon}) => <button key={id} disabled={busy} onClick={() => enter(() => demoSignIn(id))}><Icon size={17}/><span>{t(label)}</span><ArrowRight size={14}/></button>)}</div>
          </details>}
        <Link to="/track" className="account-track"><Search size={15}/>{t("login.trackNoSign")}<ArrowRight size={14}/></Link>
      </section>
    </main>
  </div>;
}
