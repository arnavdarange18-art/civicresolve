import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ArrowUpRight, Building2, CheckCheck, CircleCheck, ClipboardList, FilePenLine, Landmark, Languages, MapPin, MapPinned, MessageSquareText, Search, TicketCheck } from "lucide-react";
import { api, type PublicStats } from "../lib/api";
import { Logo, OfflineBanner } from "../components/ui";
import { LangSwitch, useT } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import "../styles/landing.css";

const services = [
  { icon: FilePenLine, title: "common.reportIssue", body: "portal.reportBody", to: "/app/report", tone: "orange" },
  { icon: Search, title: "nav.track", body: "portal.trackBody", to: "/track", tone: "green" },
  { icon: MapPinned, title: "portal.map", body: "portal.mapBody", to: "/hotspots", tone: "blue" },
] as const;

export default function Landing() {
  const { t } = useT();
  const { user } = useAuth();
  const [stats, setStats] = useState<PublicStats | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    api.publicStats().then(s => { if (active) setStats(s); }).catch(() => { if (active) setUnavailable(true); });
    return () => { active = false; };
  }, []);
  const metrics = [
    [ClipboardList, stats?.totals.total, "od.received"],
    [CircleCheck, stats?.totals.resolved, "od.resolved"],
    [Building2, stats?.departments.length, "portal.departments"],
  ] as const;

  return <div className="portal">
    <a className="skip" href="#main">{t("skip")}</a><OfflineBanner />
    <header className="portal-header"><div className="portal-width portal-bar">
      <Link to="/" className="brand-link"><Logo size={36} /></Link>
      <nav className="portal-nav" aria-label={t("nav.main")}>
        <a href="#services">{t("portal.services")}</a><a href="#how">{t("nav.howItWorks")}</a><Link to="/open-data">{t("nav.openData")}</Link>
      </nav>
      <div className="portal-controls"><LangSwitch /><Link to={user ? user.role === "citizen" ? "/app" : "/staff" : "/login"} className="btn btn-p">{user ? user.name : t("nav.signIn")}<ArrowRight size={16} /></Link></div>
    </div></header>

    <main id="main">
      <section className="portal-width hero">
        <div className="hero-copy">
          <div className="portal-kicker"><span />{t("portal.kicker")}</div>
          <h1>{t("portal.title1")}<br /><em>{t("portal.title2")}</em></h1>
          <p>{t("portal.intro")}</p>
          <div className="hero-actions"><Link className="btn btn-p" to="/app/report"><FilePenLine size={18} />{t("common.reportIssue")}</Link><Link className="btn" to="/track"><Search size={18} />{t("nav.track")}</Link></div>
          <div className="hero-languages"><Languages size={16} />English <i /> हिन्दी <i /> Hinglish</div>
        </div>
        <figure className="city-print">
          <img src="/delhi-streetscape.webp" width="1536" height="1024" alt={t("portal.alt")} fetchPriority="high" />
          <figcaption><span><MapPin size={13} />{t("portal.place")}</span><span>28.613° N &nbsp; 77.229° E</span></figcaption>
        </figure>
      </section>

      <section className="portal-width" aria-label={t("portal.activity")}>
        <div className="city-stats">
          <div className="stats-label"><span className="status-light" />{t("portal.activity")}<small>{t((import.meta.env.VITE_FIREBASE_API_KEY && !import.meta.env.VITE_LOCAL_DATA) ? "portal.snapshot" : "portal.demo")}</small></div>
          {metrics.map(([Icon, value, label]) => <div className="stat" key={label}><Icon size={23} /><div><strong>{value?.toLocaleString() ?? "—"}</strong><span>{t(label)}</span></div></div>)}
          <Link to="/open-data" aria-label={t("nav.openData")} className="stats-link"><ArrowUpRight size={22} /></Link>
        </div>
        {unavailable && <p role="status" className="mute">{t("portal.unavailable")}</p>}
      </section>

      <section id="services" className="portal-width services">
        <div className="section-head"><h2>{t("portal.services")}</h2><span className="section-rule" /><Landmark size={20} /></div>
        <div className="service-grid">{services.map(({icon: Icon, title, body, to, tone}) =>
          <Link to={to} className={'service-card ' + tone} key={to}>
            <div className="service-top"><span className="icon-tile"><Icon size={23} /></span><ArrowUpRight size={19} /></div>
            <h3>{t(title)}</h3><p>{t(body)}</p>
          </Link>)}</div>
      </section>

      <section id="how" className="how-section"><div className="portal-width">
        <h2>{t("nav.howItWorks")}</h2>
        <div className="how-grid">{([MessageSquareText, CheckCheck, Search, TicketCheck] as const).map((Icon,i) => <article key={i}>
          <Icon size={22} /><h3>{t(`land.s${i+1}t` as "land.s1t")}</h3><p>{t(`land.s${i+1}d` as "land.s1d")}</p></article>)}</div>
      </div></section>
      <section className="portal-width faq"><h2>{t("land.faq")}</h2><div>{([1,2,3,4] as const).map(n => <details key={n}><summary>{t(`land.q${n}` as "land.q1")}</summary><p>{t(`land.a${n}` as "land.a1")}</p></details>)}</div></section>
    </main>
    <footer className="portal-width portal-footer"><Link className="brand-link" to="/"><Logo size={26} /></Link><Link to="/staff">{t("nav.officer")} ↗</Link></footer>
  </div>;
}
