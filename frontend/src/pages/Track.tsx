import { ReportDownload } from "../components/ReportDownload";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ApiError, api, type Detail } from "../lib/api";
import { useT } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { markSeen } from "../lib/seen";
import { ComplaintVideos } from "../components/ComplaintVideo";
import { Empty, PriorityChip, Skeleton, StatusChip, fmtHours, fmtTime } from "../components/ui";


/** /track and /track/:id. No sign-in needed; the public view never includes the complaint text or any user id. */
const TL = { "timeline.confirmed": 1, "timeline.reopened": 1, "timeline.received": 1, "timeline.classified": 1, "timeline.joined": 1, "timeline.assigned": 1, "timeline.in_progress": 1, "timeline.resolved": 1, "timeline.escalated": 1, "timeline.reassigned": 1 } as Record<string, number>;

export default function Track() {
  const { t, lang, cat, dept } = useT();
  const { id } = useParams();
  const { user, loading } = useAuth();
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const nav = useNavigate();
  const { state } = useLocation() as { state: { justCreated?: boolean; joined?: boolean } | null };
  const [c, setC] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    if (!id || loading) return;
    let active = true;
    setC(null); setErr(null);
    let pending = false;
    async function load() {
      if (pending || !id) return;
      pending = true;
      try {
        const d = user ? await api.mine(id).catch((e: ApiError) => {
          if ([0, 401, 403].includes(e.status)) return api.track(id);
          throw e;
        }) : await api.track(id);
        if (active) { setC(d); setErr(null); markSeen(d.id, d.status, d.escalation_level); }
      } catch (e) {
        if (active) setErr(e instanceof ApiError && e.status === 404 ? t("trk.notFound", { id }) : (e as Error).message);
      } finally { pending = false; }
    }
    load();
    const whenVisible = () => { if (document.visibilityState === "visible") load(); };
    const timer = window.setInterval(whenVisible, 30000);
    document.addEventListener("visibilitychange", whenVisible);
    return () => { active = false; clearInterval(timer); document.removeEventListener("visibilitychange", whenVisible); };
  }, [id, t, loading, user, refresh]);

  async function review(action: "confirm" | "reopen") {
    if (!id) return;
    setSaving(true);
    try { await api.review(id, action); setRefresh(n => n + 1); }
    catch (e) { setErr((e as Error).message); }
    finally { setSaving(false); }
  }

  const search = (e: FormEvent) => { e.preventDefault(); if (q.trim()) nav(`/track/${q.trim().toUpperCase()}`); };

  if (!id) return (
    <main className="container" style={{ padding: "48px 24px", maxWidth: 640 }}>
      <h1 className="dsp" style={{ fontSize: 44 }}>{t("trk.h1")}</h1>
      <p className="p" style={{ marginTop: 10 }}>{t("trk.lead")}</p>
      <form onSubmit={search} className="row" style={{ gap: 10, marginTop: 22 }}>
        <input className="inp" value={q} onChange={(e) => setQ(e.target.value)} placeholder="CR-2026-000123" aria-label={t("trk.idLabel")} />
        <button className="btn btn-p" type="submit">{t("trk.btn")}</button>
      </form>
    </main>
  );

  return (
    <main className="container" style={{ padding: "32px 24px 64px" }}>
      <Link to="/app" style={{ fontSize: 14, color: "var(--mute)", textDecoration: "none" }}>{t("common.allComplaints")}</Link>
      {state?.justCreated && <div className="banner c-g" role="status" style={{ marginTop: 14 }}><b>{state.joined ? t("trk.joinedMsg") : t("trk.submitted")}</b> {t("trk.saveId")} <span className="mono">{id}</span>. {t("trk.anytime")}</div>}
      {err && <div style={{ marginTop: 20 }}><Empty title={t("common.notFound")}>{err}</Empty></div>}
      {!c && !err && <div style={{ marginTop: 24 }}><Skeleton rows={4} /></div>}
      {c && (
        <>
          <div className="row wrap" style={{ gap: 10, marginTop: 16 }}><span className="mono" style={{ fontWeight: 600 }}>{c.id}</span><StatusChip status={c.status} level={c.escalation_level} /><PriorityChip {...c.priority} /></div>
          <h1 className="dsp" style={{ fontSize: "clamp(30px, 4vw, 44px)", marginTop: 12 }}>{c.subcategory} · {cat(c.category)}</h1>
          <ReportDownload source={{ kind: "complaint", id: c.id, privateView: c.text !== undefined }} />
          <div className="row wrap" style={{ gap: 24, marginTop: 28, alignItems: "flex-start" }}>
            <section className="card" style={{ flex: "3 1 480px", padding: 28, minWidth: 0 }}>
              {c.can_review && <div className="banner c-g" style={{ marginBottom: 24 }}>
                <strong>{t("trk.review")}</strong><div className="row wrap" style={{ gap: 10, marginTop: 10 }}>
                  <button className="btn btn-s btn-p" disabled={saving} onClick={() => review("confirm")}>{t("trk.confirm")}</button>
                  <button className="btn btn-s" disabled={saving} onClick={() => review("reopen")}>{t("trk.reopen")}</button>
                </div>
              </div>}
              <h2 className="h3">{t("trk.timeline")}</h2>
              <ol style={{ listStyle: "none", margin: "22px 0 0", padding: 0 }}>
                {c.timeline.map((e, i) => (
                  <li key={i} className="row" style={{ gap: 16, alignItems: "flex-start", paddingBottom: 20 }}>
                    <span style={{ width: 24, height: 24, borderRadius: "50%", flex: "none", background: e.status === "escalated" ? "var(--r-fg)" : "var(--green)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13 }} aria-hidden="true">✓</span>
                    <div><b>{(`timeline.${e.status}` as string) in TL ? t(`timeline.${e.status}` as "timeline.received") : e.status}</b><span className="mute" style={{ fontSize: 13, marginLeft: 8 }}>{fmtTime(e.at)}</span>
                      {e.note && !(lang === "hi" && e.by === "system") && <p className="p" style={{ fontSize: 14.5, marginTop: 4 }}>{e.note}</p>}</div>
                  </li>
                ))}
                {c.status !== "resolved" && <li className="row mute" style={{ gap: 16 }}><span style={{ width: 24, height: 24, borderRadius: "50%", border: "2px dashed var(--line2)" }} aria-hidden="true" />{t("trk.fixedThen")}</li>}
              </ol>
            </section>
            <aside style={{ flex: "2 1 320px", display: "grid", gap: 16, minWidth: 0 }}>
              <ComplaintVideos cid={c.id} ids={c.videos} />
              <div className="card" style={{ padding: 22 }}>
                <span className="eyebrow">{t("trk.clock")}</span>
                {c.status === "resolved" ? <p className="p" style={{ marginTop: 10 }}>{t("trk.closed")}</p> : (
                  <>
                    <div className="dsp" style={{ fontSize: 44, marginTop: 10 }}>{fmtHours((new Date(c.due_at).getTime() - Date.now()) / 3.6e6)}{new Date(c.due_at).getTime() < Date.now() ? ` ${t("trk.late")}` : ""}</div>
                    <p className="mute" style={{ fontSize: 13, margin: "6px 0 0" }}>{t("trk.ifMissed")}</p>
                  </>
                )}
              </div>
              <div className="card" style={{ padding: 22 }}>
                <h2 className="h3" style={{ fontSize: 18 }}>{t("trk.details")}</h2>
                <dl style={{ margin: "14px 0 0", display: "grid", gap: 10, fontSize: 14.5 }}>
                  <div className="row" style={{ justifyContent: "space-between", gap: 12 }}><dt className="mute">{t("trk.dept")}</dt><dd style={{ margin: 0, fontWeight: 600, textAlign: "right" }}>{dept(c.department)}</dd></div>
                  <div className="row" style={{ justifyContent: "space-between" }}><dt className="mute">{t("trk.joined")}</dt><dd style={{ margin: 0, fontWeight: 600 }}>{c.reports}</dd></div>
                  {c.text && <div className="row" style={{ justifyContent: "space-between" }}><dt className="mute">{t("trk.handledBy")}</dt><dd style={{ margin: 0, fontWeight: 600 }}>{c.assignee ?? t("trk.notAssigned")}</dd></div>}
                </dl>
              </div>
              <div className="card" style={{ padding: 22 }}>
                <h2 className="h3" style={{ fontSize: 18 }}>{t("trk.chainT")}</h2>
                <ol style={{ margin: "12px 0 0", paddingLeft: 0, listStyle: "none", display: "grid", gap: 8, fontSize: 14 }}>
                  {c.escalation_chain.map((s, i) => <li key={s} className="row" style={{ gap: 10 }}><span className={`chip ${i < c.escalation_level ? "c-r" : i === c.escalation_level ? "c-g" : ""}`}>{i === 0 ? t("trk.now") : t("trk.level", { n: i })}</span>{i < 4 ? t(`chain.${i}` as "chain.0") : s}</li>)}
                </ol>
              </div>
            </aside>
          </div>
        </>
      )}
    </main>
  );
}
