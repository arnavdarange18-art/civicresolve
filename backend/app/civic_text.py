"""Text helpers shared by training (train.py) and inference (ml.py)."""
import re

URL = re.compile(r"https?://\S+|www\.\S+")
REPEAT = re.compile(r"(.)\1{2,}")
SPACES = re.compile(r"\s+")
DEVANAGARI = re.compile(r"[ऀ-ॿ]")

# very common romanised-Hindi words, used only to flag "Hinglish" for display and routing statistics
HINGLISH_WORDS = {
    "hai", "hain", "nahi", "nahin", "pe", "par", "ke", "ki", "ka", "ko", "me", "mein", "bohot", "bahut",
    "kaafi", "gaya", "gayi", "raha", "rahi", "rahe", "paani", "sadak", "gali", "kachra", "bijli", "badbu",
    "gandha", "band", "kharab", "gadha", "gaddha", "din", "hafte", "mahine", "jaldi", "karo", "kar",
    "aur", "se", "tak", "ho", "hua", "hui", "wala", "wali", "bhi", "koi", "kuch", "saaf", "naali",
}


def clean(text: str) -> str:
    """Light normalisation. Keeps Devanagari and Latin text, removes urls, squeezes repeated letters."""
    t = URL.sub(" ", str(text).lower())
    t = REPEAT.sub(r"\1\1", t)
    return SPACES.sub(" ", t).strip()


def detect_language(text: str) -> str:
    """'hindi' (Devanagari), 'hinglish' (romanised Hindi words) or 'english'. A heuristic, not a model."""
    if DEVANAGARI.search(text):
        return "hindi"
    words = re.findall(r"[a-z]+", text.lower())
    hits = sum(w in HINGLISH_WORDS for w in words)
    return "hinglish" if words and hits / len(words) >= 0.15 else "english"


DURATION = re.compile(r"(\d+)\s*(day|days|din|hafte|hafta|week|weeks|mahine|mahina|month|months|ghante|hours?)", re.I)


def duration_days(text: str) -> int:
    """Rough 'how long has this been going on' in days, 0 if not stated."""
    m = DURATION.search(text)
    if not m:
        return 0
    n, unit = int(m.group(1)), m.group(2).lower()
    if unit.startswith(("week", "hafte", "hafta")):
        return n * 7
    if unit.startswith(("month", "mahine", "mahina")):
        return n * 30
    if unit.startswith(("ghante", "hour")):
        return 0
    return n
