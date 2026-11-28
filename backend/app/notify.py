"""Email updates to citizens. Free: uses any SMTP account (a Gmail app password works).

Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM on the server to turn it on. Without them nothing is sent
(production) or messages are kept in `outbox` (DEV_MODE, used by tests). SMS and push are not free, so they are not built.
"""
import logging
import os
import smtplib
import ssl
import threading
from email.message import EmailMessage

from .config import DEV_MODE

log = logging.getLogger("civicresolve.notify")
SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASS = os.getenv("SMTP_PASS", "")
SMTP_FROM = os.getenv("SMTP_FROM", SMTP_USER)
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/")

outbox: list[dict] = []   # DEV_MODE only


def _smtp(msg: EmailMessage) -> None:
    try:
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=20) as s:
            s.starttls(context=ssl.create_default_context())
            if SMTP_USER:
                s.login(SMTP_USER, SMTP_PASS)
            s.send_message(msg)
    except Exception:   # an unreachable mail server must never break a status update
        log.exception("email send failed")


def send(to: str, subject: str, body: str) -> None:
    if DEV_MODE:
        outbox.append({"to": to, "subject": subject, "body": body})
        del outbox[:-200]
        return
    if not SMTP_HOST:
        return
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = SMTP_FROM, to, subject
    msg.set_content(body)
    threading.Thread(target=_smtp, args=(msg,), daemon=True).start()


STATUS_EN = {"received": "received", "assigned": "assigned to an officer", "in_progress": "being worked on", "resolved": "resolved",
             "escalated": "escalated to a senior officer", "reassigned": "moved to the right department"}
STATUS_HI = {"received": "प्राप्त हो गई", "assigned": "अधिकारी को सौंपी गई", "in_progress": "पर काम चल रहा है", "resolved": "हल हो गई",
             "escalated": "वरिष्ठ अधिकारी तक भेजी गई", "reassigned": "सही विभाग को भेजी गई"}


def compose(cid: str, event: str, note: str | None = None) -> tuple[str, str]:
    en, hi = STATUS_EN.get(event, event), STATUS_HI.get(event, event)
    link = f"{FRONTEND_URL}/track/{cid}"
    body = (f"Your complaint {cid} is {en}.\n" + (f"Note: {note}\n" if note else "") + f"Track it: {link}\n\n"
            f"आपकी शिकायत {cid} {hi}।\n" + (f"टिप्पणी: {note}\n" if note else "") + f"स्थिति देखें: {link}\n")
    return f"CivicResolve: complaint {cid} {en}", body
