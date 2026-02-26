"""
Alert Manager — Email (SMTP) only
===================================
Sends a rich HTML email with an embedded JPEG snapshot whenever a fall
is confirmed.  Uses aiosmtplib for async delivery so it never blocks the
detection loop.
"""
from __future__ import annotations

import base64
from datetime import datetime
from email.mime.image import MIMEImage
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Optional

import aiosmtplib
from loguru import logger

from backend.config import get_settings


async def dispatch_alert(
    track_id: int,
    elapsed: float,
    snapshot_bytes: Optional[bytes] = None,
) -> None:
    """
    Send a fall-alert email.

    Args:
        track_id:       ByteTrack person ID
        elapsed:        seconds the person was on the floor before confirmation
        snapshot_bytes: raw JPEG bytes of the frame at detection time (or None)
    """
    cfg = get_settings()

    if not cfg.smtp_enabled:
        logger.debug("SMTP disabled — skipping email alert.")
        return

    if not cfg.alert_email_to:
        logger.warning("ALERT_EMAIL_TO not set — skipping email alert.")
        return

    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    subject = f"🚨 Fall Detected — Person ID {track_id} — {ts}"

    # ── Build message ─────────────────────────────────────────────────────────
    msg = MIMEMultipart("related")
    msg["Subject"] = subject
    msg["From"]    = cfg.smtp_from or cfg.smtp_username
    msg["To"]      = cfg.alert_email_to

    snapshot_tag = (
        "<br><img src='cid:snapshot' style='max-width:640px;border-radius:8px;"
        "margin-top:16px;border:2px solid #ff3b3b'/>"
        if snapshot_bytes else
        "<p style='color:#888'>No snapshot available.</p>"
    )

    html = f"""
    <html>
    <body style="font-family:'Segoe UI',Arial,sans-serif;background:#0d0f14;
                 color:#e8eaf0;padding:32px;margin:0">
      <table width="600" cellpadding="0" cellspacing="0"
             style="background:#12151c;border-radius:12px;
                    border:1px solid rgba(255,59,59,0.4);
                    overflow:hidden;margin:auto">
        <!-- Header -->
        <tr>
          <td style="background:#ff3b3b;padding:20px 28px">
            <h1 style="margin:0;font-size:22px;font-weight:700;
                       letter-spacing:-0.5px;color:#fff">
              🚨 Fall Detected
            </h1>
          </td>
        </tr>
        <!-- Body -->
        <tr>
          <td style="padding:28px">
            <table cellpadding="0" cellspacing="0" width="100%">
              <tr>
                <td style="padding:10px 0;border-bottom:1px solid #1e2333;
                            color:#888;font-size:13px;width:140px">Person ID</td>
                <td style="padding:10px 0;border-bottom:1px solid #1e2333;
                            font-weight:600;font-size:13px">{track_id}</td>
              </tr>
              <tr>
                <td style="padding:10px 0;border-bottom:1px solid #1e2333;
                            color:#888;font-size:13px">Timestamp</td>
                <td style="padding:10px 0;border-bottom:1px solid #1e2333;
                            font-size:13px">{ts}</td>
              </tr>
              <tr>
                <td style="padding:10px 0;border-bottom:1px solid #1e2333;
                            color:#888;font-size:13px">On floor for</td>
                <td style="padding:10px 0;border-bottom:1px solid #1e2333;
                            font-size:13px;color:#ff8c00;font-weight:600">
                  {elapsed:.1f} seconds
                </td>
              </tr>
            </table>

            <p style="margin:20px 0 8px;color:#888;font-size:12px">
              SNAPSHOT AT TIME OF DETECTION
            </p>
            {snapshot_tag}

            <p style="margin-top:28px;font-size:11px;color:#4a5568;
                       border-top:1px solid #1e2333;padding-top:16px">
              Sent automatically by Fall Detection System &nbsp;·&nbsp;
              Open your dashboard to acknowledge this alert.
            </p>
          </td>
        </tr>
      </table>
    </body>
    </html>
    """

    msg.attach(MIMEText(html, "html"))

    if snapshot_bytes:
        img = MIMEImage(snapshot_bytes, name="snapshot.jpg")
        img.add_header("Content-ID", "<snapshot>")
        img.add_header("Content-Disposition", "inline", filename="snapshot.jpg")
        msg.attach(img)

    # ── Send ──────────────────────────────────────────────────────────────────
    try:
        await aiosmtplib.send(
            msg,
            hostname=cfg.smtp_host,
            port=cfg.smtp_port,
            username=cfg.smtp_username,
            password=cfg.smtp_password,
            start_tls=True,
        )
        logger.success(f"Email alert sent to {cfg.alert_email_to} (person {track_id})")
    except aiosmtplib.SMTPException as exc:
        logger.error(f"SMTP error: {exc}")
    except Exception as exc:
        logger.error(f"Unexpected email error: {exc}")
