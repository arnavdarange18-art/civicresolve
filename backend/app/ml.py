"""Inference module for the FastAPI backend (drop into backend/app/ml.py, models into backend/models/).

    from .ml import analyze, cosine
    ai = analyze("road pe bada gaddha hai near school")
"""
import json
import sys
from pathlib import Path

import joblib
import numpy as np
from sklearn.preprocessing import normalize

from . import civic_text as _civic_text
from .civic_text import clean, detect_language, duration_days

# The saved models were pickled with the text helper imported as a top-level module named civic_text.
sys.modules.setdefault("civic_text", _civic_text)

MODELS = Path(__file__).resolve().parent / "models"
_cat = joblib.load(MODELS / "category_clf.joblib")
_sub = joblib.load(MODELS / "subcategory_clf.joblib")
_emb = joblib.load(MODELS / "embedder.joblib")
META = json.load(open(MODELS / "meta.json", encoding="utf-8"))

# base severity per category (0-100) used by the priority rules until a severity model exists
BASE_SEVERITY = {"Electricity & Power": 60, "Water Supply": 55, "Public Safety & Nuisance": 55, "Sanitation & Sewage": 50,
                 "Roads & Footpaths": 45, "Traffic & Mobility": 40, "Waste Management": 40, "Streetlights": 35,
                 "Parks & Public Spaces": 25, "Other / General": 10}


def embed(text: str):
    v = normalize(_emb["svd"].transform(_cat.named_steps["tfidf"].transform([text])))[0]
    return v.astype(float).tolist()


def cosine(a, b) -> float:
    return float(np.dot(a, b))              # embeddings have length 1


def analyze(text: str) -> dict:
    txt = clean(text)
    p = _cat.predict_proba([text])[0]
    i = int(p.argmax())
    category = str(_cat.classes_[i])
    # only allow subcategories that belong to the predicted category
    ps = _sub.predict_proba([text])[0]
    allowed = set(META["subcategories"][category])
    best = max((j for j, c in enumerate(_sub.classes_) if c in allowed), key=lambda j: ps[j])
    days = duration_days(text)
    return {
        "language": detect_language(text),
        "normalized_text": txt,
        "category": category,
        "subcategory": str(_sub.classes_[best]),
        "department": META["department_by_category"][category],
        "confidence": float(p[i]),
        "needs_review": bool(p[i] < META["confidence_threshold"]),
        "top3": [{"category": str(_cat.classes_[j]), "p": round(float(p[j]), 3)} for j in np.argsort(-p)[:3]],
        "severity": BASE_SEVERITY[category],
        "duration_days": days,
        "entities": {"duration_days": days},
        "embedding": embed(text),
        "model_version": META["version"],
    }


if __name__ == "__main__":
    import sys
    for t in sys.argv[1:] or ["road pe bada gaddha hai school ke paas", "बिजली का तार सड़क पर गिरा है"]:
        r = analyze(t)
        print(t, "->", r["category"], "/", r["subcategory"], round(r["confidence"], 2), r["language"], r["department"])
