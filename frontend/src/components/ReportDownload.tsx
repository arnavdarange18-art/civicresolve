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
  return <div style={{ marginTop: 12 }}>
    <button className="btn btn-s" type="button" disabled={busy} onClick={download}>
      {lang === "hi" ? (busy ? "PDF बन रही है…" : "रिपोर्ट PDF डाउनलोड करें") : (busy ? "Preparing PDF…" : "Download report PDF")}
    </button>
    {failed && <p role="alert">{lang === "hi" ? "रिपोर्ट डाउनलोड नहीं हुई। पेज रीफ़्रेश करके फिर से कोशिश करें।" : "Could not download this report. Refresh the page and try again."}</p>}
  </div>;
}
