import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { en, type Key } from "../i18n/en";
import { hi, hiCategory, hiDept } from "../i18n/hi";

export type Lang = "en" | "hi";
const KEY = "cr_lang";

function initial(): Lang {
  try { const s = localStorage.getItem(KEY); if (s === "en" || s === "hi") return s; } catch { /* storage blocked */ }
  return typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("hi") ? "hi" : "en";
}

interface Ctx { lang: Lang; setLang: (l: Lang) => void; t: (k: Key, vars?: Record<string, string | number>) => string; cat: (c: string) => string; dept: (d: string) => string }
const I18n = createContext<Ctx>(null as unknown as Ctx);
export const useT = () => useContext(I18n);

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initial);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const value = useMemo<Ctx>(() => {
    const dict: Record<Key, string> = lang === "hi" ? hi : en;
    return {
      lang,
      setLang: (l) => { try { localStorage.setItem(KEY, l); } catch { /* ignore */ } setLangState(l); },
      t: (k, vars) => Object.entries(vars ?? {}).reduce((s, [n, v]) => s.split(`{${n}}`).join(String(v)), dict[k] ?? en[k]),
      cat: (c) => (lang === "hi" ? hiCategory[c] ?? c : c),
      dept: (d) => (lang === "hi" ? hiDept[d] ?? d : d),
    };
  }, [lang]);
  return <I18n.Provider value={value}>{children}</I18n.Provider>;
}

/** Compact EN | हिं switch. */
export function LangSwitch() {
  const { lang, setLang, t } = useT();
  return (
    <div className="lang-switch" role="group" aria-label={t("nav.language")}>
      {([["en", "EN"], ["hi", "हिं"]] as const).map(([l, label]) => (
        <button key={l} className="lang-option" aria-pressed={lang === l} lang={l} onClick={() => setLang(l)}>{label}</button>
      ))}
    </div>
  );
}
