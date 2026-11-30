import pdfMake from "pdfmake/build/pdfmake";
import type { Content } from "pdfmake/interfaces";
import regular from "@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf?url";
import bold from "@expo-google-fonts/noto-sans-devanagari/700Bold/NotoSansDevanagari_700Bold.ttf?url";
import { api, type Cluster, type PublicSpot } from "./api";
import type { Lang } from "./i18n";

export type ReportSource =
  | { kind: "complaint"; id: string; privateView: boolean }
  | { kind: "allClusters" }
  | { kind: "cluster"; id: string; updatedAt: string }
  | { kind: "publicSpot"; spot: PublicSpot };

const fontUrl = (path: string) => new URL(path, window.location.origin).href;
pdfMake.addFonts({ Noto: { normal: fontUrl(regular), bold: fontUrl(bold) } });

export async function downloadReport(source: ReportSource, lang: Lang) {
  const label = (en: string, hi: string) => lang === "hi" ? hi : en;
  const date = (iso: string) => new Intl.DateTimeFormat(lang === "hi" ? "hi-IN" : "en-IN", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
  }).format(new Date(iso)) + " IST";
  const title = source.kind === "complaint" ? label("Complaint report", "शिकायत रिपोर्ट") : label("Hotspot report", "हॉटस्पॉट रिपोर्ट");
  const content: Content[] = [
    { text: "CivicResolve", color: "#116953", bold: true },
    { text: title, fontSize: 24, bold: true },
    { text: date(new Date().toISOString()), color: "#52665f", margin: [0, 0, 0, 18] },
  ];
  function field(name: string, value: string | number) {
    content.push({ text: [{ text: name + "   ", bold: true }, String(value)], margin: [0, 2] });
  }
  function writeSpot(spot: PublicSpot, cluster?: Cluster) {
    field(label("Category", "श्रेणी"), spot.category);
    field(label("Complaints", "शिकायतें"), spot.count);
    field(label("Radius", "दायरा"), spot.radius_m + " m");
    field(label("Approximate centre", "अनुमानित केंद्र"), spot.lat + ", " + spot.lng);
    if (cluster) {
      field("Cluster ID", cluster.id);
      field("Updated", date(cluster.updated_at));
      field("Reports", cluster.reports);
      field("Average priority", cluster.avg_priority);
      field("Complaint IDs", cluster.complaint_ids.join(", "));
    }
  }
  let filename: string;
  if (source.kind === "complaint") {
    const c = await (source.privateView ? api.mine(source.id) : api.track(source.id));
    filename = c.id;
    field(label("Tracking ID", "शिकायत आईडी"), c.id);
    field(label("Issue", "समस्या"), c.subcategory + " · " + c.category);
    field(label("Department", "विभाग"), c.department);
    field(label("Status", "स्थिति"), c.status.replace(/_/g, " "));
    field(label("Priority", "प्राथमिकता"), c.priority.label);
    field(label("Reported", "दर्ज"), date(c.created_at));
    field(label("Due", "समय सीमा"), date(c.due_at));
    if (c.text) field(label("Description", "विवरण"), c.text);
    content.push({ text: label("Timeline", "घटनाक्रम"), fontSize: 15, bold: true, margin: [0, 16, 0, 6] });
    for (const event of c.timeline) {
      field(date(event.at), event.status.replace(/_/g, " "));
      if (event.note) content.push({ text: event.note, margin: [0, 0, 0, 5] });
    }
  } else if (source.kind === "allClusters") {
    const clusters = (await api.clusters()).sort((a, b) => b.avg_priority - a.avg_priority);
    if (!clusters.length) throw new Error("No hotspots available");
    filename = "All-Hotspots-" + new Date().toISOString().slice(0, 10);
    clusters.forEach((cluster, index) => {
      content.push({
        text: label("Hotspot", "हॉटस्पॉट") + " " + (index + 1) + " / " + clusters.length,
        fontSize: 16, bold: true, margin: [0, 0, 0, 8], pageBreak: index ? "before" : undefined,
      });
      writeSpot(cluster, cluster);
    });
  } else {
    const cluster = source.kind === "cluster"
      ? (await api.clusters()).find(c => c.id === source.id && c.updated_at === source.updatedAt)
      : undefined;
    const spot = source.kind === "publicSpot" ? source.spot : cluster;
    if (!spot) throw new Error("Hotspot unavailable");
    filename = cluster?.id ?? "public-hotspot";
    writeSpot(spot, cluster);
  }
  await pdfMake.createPdf({
    info: { title, author: "CivicResolve" }, pageSize: "A4", pageMargins: [44, 48, 44, 52],
    defaultStyle: { font: "Noto", fontSize: 10, color: "#162c24" }, content,
    footer: (page, total) => ({ text: page + " / " + total, alignment: "right", margin: [0, 8, 44, 0], color: "#52665f" }),
  }).download("CivicResolve-" + filename + ".pdf");
}
