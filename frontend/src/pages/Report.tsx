import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ApiError, api, type Preview } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fmtHours } from "../components/ui";
import { shrinkPhoto } from "../lib/image";
import { VideoInput } from "../components/ComplaintVideo";
import { useT } from "../lib/i18n";

const DRAFT = "cr_report_draft";
const DEFAULT_POINT = { lat: 28.6139, lng: 77.209 };   // New Delhi, used when location is not shared
const SAMPLES: ["rep.sEn" | "rep.sHinglish" | "rep.sHi" | "rep.sVague", string][] = [
  ["rep.sEn", "Water supply has stopped in our lane since yesterday morning. About 20 houses are affected."],
  ["rep.sHinglish", "road pe bada gaddha hai school ke paas, 3 din se aise hi hai, bachche gir rahe hain"],
  ["rep.sHi", "बिजली का तार सड़क पर गिरा है, बच्चे खेल रहे हैं"],
  ["rep.sVague", "kuch problem hai yahan"],
];

interface Draft { text?: string; label?: string; point?: typeof DEFAULT_POINT; located?: boolean; photo?: string | null; chosen?: string | null; join?: string | null }
function loadDraft(): Draft {
  try {
    const raw = localStorage.getItem(DRAFT) ?? "";
    try {
      const saved = JSON.parse(raw);
      if (saved?.version === 1) return saved;
    } catch { /* Older drafts contain plain text. */ }
    return { text: raw };
  } catch { return {}; }
}

type SR = { lang: string; interimResults: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: (() => void) | null; onend: (() => void) | null; start: () => void };
const SpeechCtor = (typeof window !== "undefined" ? (window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }) : {}) as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
const Recognition = SpeechCtor.SpeechRecognition ?? SpeechCtor.webkitSpeechRecognition;

export default function Report() {
  const { t, cat, dept, lang } = useT();
  const [categoryOptions, setCategoryOptions] = useState<Record<string, string>>({});
  useEffect(() => { api.categories().then(setCategoryOptions).catch(() => undefined); }, []);
  const [listening, setListening] = useState(false);
  function speak() {
    if (!Recognition) return;
    const r = new Recognition(); r.lang = lang === "hi" ? "hi-IN" : "en-IN"; r.interimResults = false;
    r.onresult = (e) => { const said = Array.from(e.results).map((x) => x[0].transcript).join(" "); setText((prev) => ((prev ? prev + " " : "") + said).slice(0, 2000)); setChosen(null); setJoin(null); };
    r.onerror = () => { setErr(t("rep.speechFail")); setListening(false); };
    r.onend = () => setListening(false);
    setListening(true); r.start();
  }
  const [draft] = useState(loadDraft);
  const [photo, setPhoto] = useState<string | null>(draft.photo ?? null);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [photoErr, setPhotoErr] = useState<string | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [videoBusy, setVideoBusy] = useState(false);
  const { user } = useAuth();
  const nav = useNavigate();
  const [text, setText] = useState(draft.text ?? "");
  const [point, setPoint] = useState(draft.point ?? DEFAULT_POINT);
  const [located, setLocated] = useState(draft.located ?? false);
  const locationRequest = useRef(0);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<"rep.noLoc" | "rep.locDenied" | null>(null);
  useEffect(() => () => { locationRequest.current++; }, []);
  const [editingPin, setEditingPin] = useState(false);
  const [coords, setCoords] = useState({ lat: String(point.lat), lng: String(point.lng) });
  const [label, setLabel] = useState(draft.label ?? "");
  const [ai, setAi] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(draft.chosen ?? null);
  const [join, setJoin] = useState<string | null>(draft.join ?? null);
  const draftSent = useRef(false);
  useEffect(() => {
    if (draftSent.current) return;
    try { localStorage.setItem(DRAFT, JSON.stringify({ version: 1, text, label, point, located, photo, chosen, join })); }
    catch { /* Storage may be unavailable in a private session. */ }
  }, [text, label, point, located, photo, chosen, join]);

  useEffect(() => {
    setAi(null);
    if (text.trim().length < 8) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await api.preview({ text, ...point, category: chosen ?? undefined }, controller.signal);
        if (!controller.signal.aborted) {
          setAi(result); setErr(null);
          setJoin(id => result.duplicates.some(d => d.id === id) ? id : null);
        }
      } catch (e) { if (!controller.signal.aborted) setErr((e as Error).message); }
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [text, point, chosen]);

  function changeText(value: string) {
    setText(value); setChosen(null); setJoin(null);
  }
  function applyPoint(lat: number, lng: number) {
    locationRequest.current++; setLocating(false); setLocationError(null);
    setPoint({lat, lng}); setLocated(true); setEditingPin(false); setJoin(null); setErr(null);
  }
  function locate() {
    const request = ++locationRequest.current;
    setLocationError(null);
    function fail(denied: boolean) {
      setLocating(false); setEditingPin(true);
      setLocationError(denied ? "rep.locDenied" : "rep.noLoc");
    }
    if (!navigator.geolocation) { fail(false); return; }
    setLocating(true);
    function read(highAccuracy: boolean) {
      navigator.geolocation.getCurrentPosition(position => {
        if (request === locationRequest.current) applyPoint(position.coords.latitude, position.coords.longitude);
      }, error => {
        if (request !== locationRequest.current) return;
        if (highAccuracy && (error.code === 2 || error.code === 3)) read(false);
        else fail(error.code === 1);
      }, { enableHighAccuracy: highAccuracy, timeout: highAccuracy ? 8000 : 12000, maximumAge: 0 });
    }
    read(true);
  }
  function useCoordinates() {
    const lat = Number(coords.lat), lng = Number(coords.lng);
    if (!coords.lat.trim() || !coords.lng.trim() || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      setErr(t("rep.invalidPin")); return;
    }
    applyPoint(lat, lng);
  }

  async function submit() {
    if (!user) { nav("/login", { state: { from: "/app/report" } }); return; }
    setBusy(true); setErr(null);
    try {
      const r = await api.create({ text, ...point, label: label || undefined, join_id: join ?? undefined, category: chosen ?? undefined, photo: photo ?? undefined }, video);
      draftSent.current = true;
      try { localStorage.removeItem(DRAFT); } catch { /* ignore */ }
      nav(`/track/${r.id}`, { state: { justCreated: true, joined: r.joined } });
    } catch (e) {
      setErr(e instanceof ApiError && e.status === 0 ? e.message : t("rep.sendFail", { msg: (e as Error).message }));
    } finally { setBusy(false); }
  }

  const p = ai?.priority;
  return (
    <main className="container" style={{ padding: "36px 24px 64px" }}>
      <div className="row wrap" style={{ gap: 28, alignItems: "flex-start" }}>
        <section style={{ flex: "3 1 520px", minWidth: 0 }}>
          <h1 className="dsp" style={{ fontSize: "clamp(34px, 5vw, 46px)" }}>{t("rep.h1")}</h1>
          <p className="p" style={{ marginTop: 10 }}>{t("rep.lead")}</p>

          <div className="row wrap" style={{ gap: 8, margin: "20px 0 12px" }} role="group" aria-label={t("rep.samples")}>
            {SAMPLES.map(([l, tx]) => <button key={l} className="btn btn-s" onClick={() => changeText(tx)}>{t(l)}</button>)}
          </div>

          <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
            <label className="lbl" htmlFor="text" style={{ margin: 0 }}>{t("rep.label")}</label>
            {Recognition && <button className="btn btn-s" type="button" onClick={speak} disabled={listening} aria-live="polite">{listening ? t("rep.listening") : t("rep.speak")}</button>}
          </div>
          <textarea id="text" className="inp" value={text} onChange={(e) => changeText(e.target.value)} placeholder={t("rep.ph")} maxLength={2000} />

          <div className="card" style={{ padding: 18, marginTop: 16 }}>
            <div className="row wrap" style={{ justifyContent: "space-between", gap: 8 }}>
              <span className="lbl" style={{ margin: 0 }}>{t("rep.where")}</span>
              <button className="btn btn-s" disabled={locating} onClick={locate}>{t(locating ? "rep.locating" : "rep.useLoc")}</button>
            </div>
            <div className="row wrap" style={{gap: 12, marginTop: 10}}>
              <span className="mute">{located ? point.lat.toFixed(4) + ", " + point.lng.toFixed(4) : import.meta.env.VITE_FIREBASE_API_KEY ? t("rep.editPin") : t("rep.demoPin")}</span>
              <button className="btn btn-s" aria-expanded={editingPin} onClick={() => { locationRequest.current++; setLocating(false); setLocationError(null); setCoords({lat: String(point.lat), lng: String(point.lng)}); setEditingPin(!editingPin); }}>{t("rep.editPin")}</button>
            </div>
            {locationError && <p className="banner c-r" role="alert">{t(locationError)}</p>}
            {editingPin && <div className="row wrap" style={{gap: 10, marginTop: 12}}>
              {(["lat","lng"] as const).map(k => <label key={k} className="lbl" style={{flex:"1 1 100px"}}>{t(k === "lat" ? "rep.latitude" : "rep.longitude")}
                <input type="number" step="any" className="inp" value={coords[k]} onChange={e => setCoords({...coords,[k]:e.target.value})} />
              </label>)}<button className="btn btn-s" onClick={useCoordinates}>{t("rep.applyPin")}</button>
            </div>}
            <input className="inp" maxLength={200} style={{ marginTop: 10 }} value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t("rep.streetPh")} aria-label={t("rep.street")} />
            <div style={{ marginTop: 14 }}>
              <label className="lbl" htmlFor="photo">{t("rep.photo")}</label>
              {photo ? (
                <div className="row" style={{ gap: 12 }}>
                  <img src={photo} alt={t("rep.photoAlt")} style={{ width: 96, height: 96, objectFit: "cover", borderRadius: 12 }} />
                  <button className="btn btn-s" onClick={() => setPhoto(null)}>{t("rep.photoRemove")}</button>
                </div>
              ) : (
                <input id="photo" type="file" accept="image/*" capture="environment" className="inp" style={{ padding: 10 }}
                  onChange={async (e) => {
                    const f = e.target.files?.[0]; if (!f) return;
                    setPhotoErr(null); setProcessingPhoto(true);
                    try { setPhoto(await shrinkPhoto(f)); } catch (x) { setPhotoErr((x as Error).message); }
                    setProcessingPhoto(false); e.target.value = "";
                  }} />
              )}
              {photoErr && <div role="alert" className="banner c-r" style={{ marginTop: 8 }}>{photoErr}</div>}
              <p className="mute" style={{ fontSize: 13, margin: "8px 0 0" }}>{t("rep.photoNote")}</p>
            </div>
            {user ? <VideoInput file={video} onChange={setVideo} onBusy={setVideoBusy} disabled={busy} />
              : <p className="video-note"><Link to="/login" state={{ from: "/app/report" }}>{t("vid.signIn")}</Link></p>}
          </div>
        </section>

        <aside style={{ flex: "2 1 380px", minWidth: 0 }}>
          <div data-theme="dark" className="card" style={{ padding: 24, background: "#0F2420", borderColor: "#1E332E", color: "#EAF2EE" }}>
            <div className="row" style={{ justifyContent: "space-between" }}><span className="eyebrow">{t("rep.preview")}</span><span className="mono mute" style={{ fontSize: 12 }}>{ai?.model_version ?? t("rep.waiting")}</span></div>

            {!ai && <p className="mute" style={{ marginTop: 16 }}>{t("rep.startTyping")}</p>}
            {ai && p && (
              <>
                {p.safety && <div className="banner c-r" style={{ marginTop: 16 }}><b>{t("rep.safetyT")}</b> {t("rep.safetyB")}</div>}
                {ai.needs_review && (
                  <div style={{ marginTop: 16 }}>
                    <div className="banner c-a"><b>{t("rep.unsureT")}</b> {t("rep.unsureB")}</div>
                    <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
                      {ai.top3.map((c) => (
                        <button key={c.category} aria-pressed={chosen === c.category} onClick={() => setChosen(c.category)} className="btn" style={{ justifyContent: "space-between", borderColor: chosen === c.category ? "var(--acc)" : "#4A635C" }}>
                          {cat(c.category)}<span className="mono mute" style={{ fontSize: 12 }}>{Math.round(c.p * 100)}%</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <dl style={{ margin: "18px 0 0", display: "grid", gap: 16 }}>
                  <div><dt className="mute" style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: ".08em" }}>{t("rep.category")}</dt>
                    <dd style={{ margin: "6px 0 0", gap: 6 }} className="row wrap"><span className="chip c-b" style={{ height: 32, fontSize: 14 }}>{cat(chosen ?? ai.category)}</span>{!chosen && <span className="chip" style={{ height: 32 }}>{ai.subcategory}</span>}<span className="chip">{ai.language}</span></dd>
                    {Object.keys(categoryOptions).length > 0 && <select className="inp" aria-label={t("rep.category")} value={chosen ?? ai.category} style={{marginTop:10}} onChange={e => { setJoin(null); setChosen(e.target.value); }}>
                      {Object.keys(categoryOptions).map(k => <option key={k} value={k}>{cat(k)}</option>)}
                    </select>}</div>
                  <div><dt className="mute" style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: ".08em" }}>{t("rep.goesTo")}</dt><dd style={{ margin: "6px 0 0", fontWeight: 600 }}>{dept(ai.department)}</dd></div>
                  <div><dt className="row mute" style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: ".08em", justifyContent: "space-between" }}>{t("rep.conf")}<span className="mono">{ai.confidence.toFixed(2)}</span></dt>
                    <dd style={{ margin: "8px 0 0" }}><div className="meter"><i style={{ width: `${ai.confidence * 100}%`, background: ai.needs_review ? "#FFC878" : "#34D399" }} /></div></dd></div>
                </dl>
                  <div className="row wrap" style={{ gap: 12, marginTop: 16 }}>
                    <div style={{ flex: "1 1 130px", padding: 14, borderRadius: 14, background: "#162925" }}><div className="mute" style={{ fontSize: 12 }}>{t("rep.priority")}</div><div className="dsp" style={{ fontSize: 36 }}>{p.score}</div><span className={`chip ${p.label === "Critical" ? "c-r" : p.label === "High" ? "c-a" : "c-b"}`}>{t(`priority.${p.label}` as "priority.High")}</span></div>
                    <div style={{ flex: "1 1 130px", padding: 14, borderRadius: 14, background: "#162925" }}><div className="mute" style={{ fontSize: 12 }}>{t("rep.due")}</div><div className="dsp" style={{ fontSize: 36 }}>{fmtHours(ai.sla_hours)}</div><div className="mute" style={{ fontSize: 12.5 }}>{t("rep.thenEsc")}</div></div>
                  </div>

                <details className="priority-factors"><summary>{t("rep.factors")}</summary>
                  <dl>{(["severity", "affected", "duration", "frequency", "context"] as const).map(k => <div key={k}><dt>{t(`rep.factor.${k}`)}</dt><dd>{p.parts[k]} / 100</dd></div>)}</dl>
                </details>
                {ai.duplicates.length > 0 && (
                  <div style={{ marginTop: 18, padding: 16, borderRadius: 14, border: "1.5px dashed #FF8A3D" }}>
                    <b>{t("rep.dupN", { n: ai.duplicates.length })}</b>
                    <p className="mute" style={{ fontSize: 13.5, margin: "6px 0 10px" }}>{t("rep.dupB", { sub: ai.duplicates[0].subcategory })}</p>
                    <div className="row wrap" style={{ gap: 8 }}>
                      <button className={`btn btn-s ${join ? "btn-p" : ""}`} aria-pressed={!!join} onClick={() => setJoin(join ? null : ai.duplicates[0].id)}>{join ? t("rep.dupJoined") : t("rep.dupJoin")}</button>
                    </div>
                  </div>
                )}
              </>
            )}

            {err && <div role="alert" className="banner c-r" style={{ marginTop: 16 }}>{err}</div>}
            <button className="btn btn-p btn-block" style={{ marginTop: 20, minHeight: 54, fontSize: 16 }} disabled={busy || locating || processingPhoto || videoBusy || !ai || editingPin || (Boolean(import.meta.env.VITE_FIREBASE_API_KEY) && !located)} onClick={submit}>
              {busy ? t("rep.sending") : join ? t("rep.join") : user ? t("rep.submit") : t("rep.signToSubmit")}
            </button>
            <p className="mute" style={{ margin: "12px 0 0", fontSize: 12.5, textAlign: "center" }}>{t("rep.privacy")} <Link to="/open-data" style={{ color: "var(--acc-t)" }}>{t("rep.seePublic")}</Link></p>
          </div>
        </aside>
      </div>
    </main>
  );
}
