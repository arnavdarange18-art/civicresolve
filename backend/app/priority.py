"""Priority score and service-level deadlines.

score = 0.35 S + 0.20 A + 0.15 D + 0.15 F + 0.15 C   (each part 0-100)
  S severity (category base)   A people affected   D how long it has been open
  F number of similar reports  C context (school, hospital, ...)
Safety words force the score to at least 90 (Critical).
Deadlines are editable defaults: confirm real ones with the municipal body.
"""
import re

SAFETY = [
    "live wire", "open manhole", "gas leak", "electric shock", "short circuit", "sparking", "collapsed", "building collapse",
    "fire", "flood", "drowning",
    "बिजली का तार", "तार गिरा", "करंट", "खुला मैनहोल", "गैस लीक", "आग", "बाढ़",
    "bijli ka tar", "tar gira", "khula manhole", "gas leak", "current lag",
]
CONTEXT = ["school", "hospital", "clinic", "college", "स्कूल", "अस्पताल", "bachche", "bachhe", "children", "बच्चे", "बच्चों"]

# hours to resolve, by category (editable in the admin screen)
SLA_HOURS = {
    "Electricity & Power": 4, "Water Supply": 24, "Sanitation & Sewage": 24, "Waste Management": 24,
    "Roads & Footpaths": 48, "Traffic & Mobility": 48, "Streetlights": 72, "Public Safety & Nuisance": 4,
    "Parks & Public Spaces": 120, "Other / General": 72,
}
SAFETY_SLA_HOURS = 2

AFFECTED = re.compile(r"(\d+)\s*(houses|homes|families|ghar|log|people|logon)", re.I)


def has_safety_risk(text: str) -> bool:
    t = text.lower()
    return any(k in t for k in SAFETY)


def affected_estimate(text: str, reports: int) -> int:
    m = AFFECTED.search(text)
    n = int(m.group(1)) if m else 0
    return min(100, max(n * 4, 20 + 15 * (reports - 1)))


def compute(text: str, severity: int, duration_days: int, reports: int) -> dict:
    t = text.lower()
    context = 100 if any(k in t for k in CONTEXT) else 0
    parts = {
        "severity": severity,
        "affected": affected_estimate(text, reports),
        "duration": min(100, duration_days * 20),
        "frequency": min(100, 25 * reports),
        "context": context,
    }
    score = 0.35 * parts["severity"] + 0.20 * parts["affected"] + 0.15 * parts["duration"] + 0.15 * parts["frequency"] + 0.15 * parts["context"]
    safety = has_safety_risk(text)
    if safety:
        score = max(score, 90)
    score = int(round(score))
    label = "Critical" if score >= 85 else "High" if score >= 65 else "Medium" if score >= 40 else "Low"
    return {"score": score, "label": label, "parts": parts, "safety": safety}


_overrides: dict[str, int] = {}


def set_overrides(o: dict[str, int]) -> None:
    """Admin-edited SLA hours; they win over the defaults above."""
    _overrides.clear()
    _overrides.update({k: int(v) for k, v in o.items()})


def effective_sla() -> dict[str, int]:
    return {**SLA_HOURS, **_overrides}


def sla_hours(category: str, safety: bool) -> int:
    return SAFETY_SLA_HOURS if safety else effective_sla().get(category, 72)
