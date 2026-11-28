import { useEffect, useRef, useState } from "react";
import { Camera, Upload } from "lucide-react";
import { api } from "../lib/api";
import { useT } from "../lib/i18n";

const MAX_SIZE = 8 * 1024 * 1024;
const formats = "video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov";

function useVideoUrl(blob: Blob | null) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!blob) { setUrl(""); return; }
    const src = URL.createObjectURL(blob);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [blob]);
  return url;
}

export function VideoInput({ file, onChange, onBusy, disabled }: {
  file: File | null; onChange: (f: File | null) => void; onBusy: (v: boolean) => void; disabled: boolean;
}) {
  const { t } = useT();
  const [phase, setPhase] = useState<"idle" | "requesting" | "recording">("idle");
  const [seconds, setSeconds] = useState(0);
  const [sound, setSound] = useState(false);
  const [error, setError] = useState("");
  const live = useRef<HTMLVideoElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const capture = useRef<HTMLInputElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const generation = useRef(0);
  const timer = useRef<number>();
  const preview = useVideoUrl(file);

  function release() {
    clearInterval(timer.current);
    if (recorder.current?.state === "recording") recorder.current.stop();
    recorder.current = null;
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
    if (live.current) live.current.srcObject = null;
  }
  useEffect(() => () => { generation.current++; release(); onBusy(false); }, [onBusy]);

  function select(clip?: File) {
    if (!clip) return;
    setError("");
    if (!clip.size || clip.size > MAX_SIZE) { setError(t("vid.size")); return; }
    if (!/\.(mp4|mov|webm)$/i.test(clip.name) && !["video/mp4", "video/quicktime", "video/webm"].includes(clip.type)) {
      setError(t("vid.format")); return;
    }
    onChange(clip);
  }

  function cancel() {
    generation.current++;
    release(); setPhase("idle"); onBusy(false);
  }

  async function record() {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { capture.current?.click(); return; }
    const attempt = ++generation.current;
    onBusy(true); setPhase("requesting"); setSeconds(0);
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: sound,
      });
      if (attempt !== generation.current) { media.getTracks().forEach(track => track.stop()); return; }
      stream.current = media;
      if (live.current) live.current.srcObject = media;
      const mimeType = ["video/webm;codecs=vp8", "video/mp4", "video/webm"].find(type => MediaRecorder.isTypeSupported(type));
      if (!mimeType) { cancel(); capture.current?.click(); return; }
      const rec = new MediaRecorder(media, { mimeType, videoBitsPerSecond: 1_200_000 });
      recorder.current = rec;
      const parts: Blob[] = [];
      let bytes = 0;
      rec.ondataavailable = e => {
        if (!e.data.size || attempt !== generation.current) return;
        parts.push(e.data); bytes += e.data.size;
        if (bytes >= MAX_SIZE - 384_000 && rec.state === "recording") rec.stop();
      };
      rec.onerror = () => { if (attempt === generation.current) { cancel(); setError(t("vid.recordError")); } };
      rec.onstop = () => {
        if (attempt !== generation.current) return;
        const type = rec.mimeType.split(";")[0];
        select(new File(parts, "issue." + (type === "video/mp4" ? "mp4" : "webm"), { type }));
        release(); setPhase("idle"); onBusy(false);
      };
      rec.start(250);
      setPhase("recording");
      const started = Date.now();
      timer.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - started) / 1000);
        setSeconds(elapsed);
        if (elapsed >= 30 && rec.state === "recording") rec.stop();
      }, 200);
    } catch {
      if (attempt === generation.current) { cancel(); setError(t("vid.recordError")); }
    }
  }

  return <section className="complaint-video" aria-label={t("vid.title")}>
    <h3 className="lbl">{t("vid.title")}</h3>
    <p className="mute video-note">{t("vid.note")}</p>
    <input hidden ref={upload} type="file" accept={formats} aria-label={t("vid.upload")} onChange={e => { select(e.target.files?.[0]); e.target.value = ""; }} />
    <input hidden ref={capture} type="file" accept="video/*" capture="environment" aria-label={t("vid.record")} onChange={e => { select(e.target.files?.[0]); e.target.value = ""; }} />
    <video hidden={phase !== "recording"} ref={live} autoPlay muted playsInline aria-label={t("vid.live")} />
    {file && preview && <video src={preview} controls playsInline preload="metadata" aria-label={t("vid.preview")} />}
    {file && <p className="video-note">{file.name} · {(file.size / 1048576).toFixed(1)} MiB</p>}
    <div className="row wrap" style={{ gap: 10 }}>
      {file ? <button className="btn btn-s" disabled={disabled} onClick={() => { onChange(null); setError(""); }}>{t("vid.remove")}</button>
        : phase === "idle" ? <>
          <button className="btn btn-s" disabled={disabled} onClick={record}><Camera size={16} /> {t("vid.record")}</button>
          <button className="btn btn-s" disabled={disabled} onClick={() => upload.current?.click()}><Upload size={16} /> {t("vid.upload")}</button>
          <label><input type="checkbox" disabled={disabled} checked={sound} onChange={e => setSound(e.target.checked)} /> {t("vid.sound")}</label>
        </> : <>
          {phase === "recording" && <button className="btn btn-p" onClick={() => { if (recorder.current?.state === "recording") recorder.current.stop(); }}>{t("vid.stop")} · {seconds}s</button>}
          {phase === "requesting" && <span role="status">{t("vid.wait")}</span>}
          <button className="btn btn-s" onClick={cancel}>{t("vid.cancel")}</button>
        </>}
    </div>
    {error && <p className="banner c-r" role="alert">{error}</p>}
  </section>;
}

function PrivateClip({ cid, id }: { cid: string; id: string }) {
  const { t } = useT();
  const [blob, setBlob] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const request = useRef<AbortController>();
  const url = useVideoUrl(blob);
  useEffect(() => () => request.current?.abort(), []);
  async function load() {
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError(false);
    try { setBlob(await api.video(cid, id, controller.signal)); }
    catch { if (!controller.signal.aborted) setError(true); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <div>{url
    ? <><video src={url} controls playsInline aria-label={t("vid.attached")} /><a href={url} download={"issue." + (blob?.type === "video/webm" ? "webm" : blob?.type === "video/quicktime" ? "mov" : "mp4")}>{t("vid.download")}</a></>
    : <button className="btn btn-s" onClick={load} disabled={busy}>{t(busy ? "vid.loading" : "vid.view")}</button>}
    {error && <p role="alert">{t("vid.playError")}</p>}
  </div>;
}

export function ComplaintVideos({ cid, ids }: { cid: string; ids?: string[] }) {
  const { t } = useT();
  if (!ids?.length) return null;
  return <section className="card complaint-video" style={{ padding: 22 }}>
    <h2 className="h3">{t("vid.attached")}</h2>
    {ids.map(id => <PrivateClip key={cid + id} cid={cid} id={id} />)}
  </section>;
}
