import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { LangSwitch, useT } from "../lib/i18n";
import { loadPrefs, savePrefs, type Prefs } from "../lib/prefs";

export default function Settings() {
  const { user, signOut } = useAuth();
  const { t } = useT();
  const [p, setP] = useState<Prefs>(loadPrefs);
  const [cleared, setCleared] = useState(false);
  const set = (patch: Partial<Prefs>) => { const n = { ...p, ...patch }; setP(n); savePrefs(n); };
  const seg = (on: boolean) => `btn btn-s ${on ? "btn-p" : ""}`;
  return (
    <main className="container" style={{ padding: "32px 24px 64px", maxWidth: 760 }}>
      <h1 className="dsp" style={{ fontSize: 40 }}>{t("set.h1")}</h1>
      <section className="card" style={{ padding: 22, marginTop: 20 }}>
        <h2 className="h3">{t("set.account")}</h2>
        {user ? <p className="p" style={{ margin: "8px 0 14px" }}>{user.name} · {user.role}{user.department ? ` · ${user.department}` : ""}</p> : <p className="p" style={{ margin: "8px 0 14px" }}><Link to="/login">{t("nav.signIn")}</Link> {t("set.signInTo")}</p>}
        {user && <p className="mute" style={{overflowWrap: "anywhere"}}>{t("set.accountId")} <code>{user.uid}</code></p>}
        {user && <button className="btn btn-s" onClick={() => signOut()}>{t("nav.signOut")}</button>}
      </section>
      <section className="card" style={{ padding: 22, marginTop: 16 }}>
        <h2 className="h3">{t("set.display")}</h2>
        <div className="lbl" style={{ marginTop: 14 }}>{t("set.lang")}</div>
        <LangSwitch />
        <div className="lbl" style={{ marginTop: 16 }} id="ts">{t("set.textSize")}</div>
        <div className="row wrap" style={{ gap: 8 }} role="group" aria-labelledby="ts">
          {([["normal", "set.normal"], ["large", "set.large"], ["xlarge", "set.xlarge"]] as const).map(([v, l]) => <button key={v} className={seg(p.textSize === v)} aria-pressed={p.textSize === v} onClick={() => set({ textSize: v })}>{t(l)}</button>)}
        </div>
        <div className="lbl" style={{ marginTop: 16 }} id="th">{t("set.theme")}</div>
        <div className="row wrap" style={{ gap: 8 }} role="group" aria-labelledby="th">
          {([["light", "set.light"], ["dark", "set.dark"]] as const).map(([v, l]) => <button key={v} className={seg(p.theme === v)} aria-pressed={p.theme === v} onClick={() => set({ theme: v })}>{t(l)}</button>)}
        </div>
        <p className="mute" style={{ fontSize: 13, margin: "12px 0 0" }}>{t("set.saved")}</p>
      </section>
      <section className="card" style={{ padding: 22, marginTop: 16 }}>
        <h2 className="h3">{t("set.data")}</h2>
        <p className="p" style={{ margin: "8px 0 14px" }}>{t("set.dataB")}</p>
        <button className="btn btn-s" onClick={() => { try { localStorage.removeItem("cr_report_draft"); } catch { /* ignore */ } setCleared(true); }}>{t("set.clear")}</button>
        {cleared && <span role="status" className="mute" style={{ marginLeft: 12, fontSize: 14 }}>{t("set.cleared")}</span>}
      </section>
    </main>
  );
}
