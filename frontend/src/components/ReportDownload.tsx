import { useState } from "react";
import { useT } from "../lib/i18n";
import type { ReportSource } from "../lib/reportPdf";

export function ReportDownload({ source }: { source: ReportSource }) {
  const { lang } = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function download() {
    setBusy(true);
    setFailed(false);
    try {
      const { downloadReport } = await import("../lib/reportPdf");
      await downloadReport(source, lang);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const buttonLabel = source.kind === "allClusters"
    ? (lang === "hi" ? "सभी हॉटस्पॉट की PDF डाउनलोड करें" : "Download all hotspots as PDF")
    : (lang === "hi" ? "रिपोर्ट PDF डाउनलोड करें" : "Download report PDF");
  return <div style={{ marginTop: 12 }}>
    <button className="btn btn-s" type="button" disabled={busy} onClick={download}>
      {busy ? (lang === "hi" ? "PDF बन रही है…" : "Preparing PDF…") : buttonLabel}
    </button>
    {failed && <p role="alert">{lang === "hi" ? "रिपोर्ट डाउनलोड नहीं हुई। पेज रीफ़्रेश करके फिर से कोशिश करें।" : "Could not download this report. Refresh the page and try again."}</p>}
  </div>;
}
