"""
FastAPI Backend — Email-only build
===================================
WebSocket routes:
  WS  /ws/stream    → MJPEG frames (binary) for the live video feed
  WS  /ws/events    → JSON event stream (fall alerts, acks, history)

REST routes:
  GET   /api/status           → system health, FPS, person count
  GET   /api/alerts           → alert history (last 200)
  POST  /api/alerts/{id}/ack  → acknowledge a fall alert
  GET   /api/settings         → current detection thresholds
  PATCH /api/settings         → live-update thresholds without restart
"""
from __future__ import annotations

import asyncio
import time
from collections import deque
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any, Dict, List, Optional

import cv2
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from loguru import logger
from pydantic import BaseModel

from backend.config import get_settings
from backend.core.detector import MultiPersonFallDetector
from backend.notifications.alert_manager import dispatch_alert

# ── Shared state ──────────────────────────────────────────────────────────────

detector: Optional[MultiPersonFallDetector] = None
cap: Optional[cv2.VideoCapture] = None

alert_history: deque = deque(maxlen=200)
stream_clients: List[WebSocket] = []
event_clients: List[WebSocket] = []

system_stats: Dict[str, Any] = {
    "started_at": None,
    "frames_processed": 0,
    "persons_tracked": 0,
    "alerts_total": 0,
    "fps": 0.0,
}


# ── Lifespan ──────────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    global detector, cap
    cfg = get_settings()

    logger.info(f"Loading model: {cfg.model_path}")
    detector = MultiPersonFallDetector()

    src = int(cfg.camera_index) if cfg.camera_index.isdigit() else cfg.camera_index
    cap = cv2.VideoCapture(src)
    if not cap.isOpened():
        logger.error(f"Cannot open camera source: {src!r}")
    else:
        logger.info(f"Camera opened: {src}")

    system_stats["started_at"] = datetime.now().isoformat()
    asyncio.create_task(_capture_loop())
    yield

    if cap:
        cap.release()
    logger.info("Server shut down cleanly.")


# ── App ───────────────────────────────────────────────────────────────────────

app = FastAPI(title="Fall Detection API", version="2.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

try:
    app.mount("/assets", StaticFiles(directory="frontend/dist/assets"), name="assets")
except Exception:
    pass


# ── Capture + detection loop ──────────────────────────────────────────────────

async def _capture_loop():
    fps_count = 0
    fps_t = time.time()

    while True:
        if cap is None or not cap.isOpened():
            await asyncio.sleep(0.5)
            continue

        try:
            ret, frame = await asyncio.to_thread(cap.read)
            if not ret:
                await asyncio.sleep(0.05)
                continue

            annotated, person_results = await asyncio.to_thread(
                detector.process_frame, frame
            )

            system_stats["frames_processed"] += 1
            system_stats["persons_tracked"] = len(person_results)
            fps_count += 1
            now = time.time()
            if now - fps_t >= 2.0:
                system_stats["fps"] = round(fps_count / (now - fps_t), 1)
                fps_count = 0
                fps_t = now

            # Encode frame as JPEG for streaming
            _, jpg = cv2.imencode(".jpg", annotated, [cv2.IMWRITE_JPEG_QUALITY, 75])
            jpg_bytes = jpg.tobytes()

            # Handle confirmed falls
            for pr in person_results:
                if pr.fall_just_confirmed and detector.should_alert(pr.track_id):
                    system_stats["alerts_total"] += 1

                    _, snap = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 85])
                    snap_bytes = snap.tobytes()

                    alert = {
                        "id": f"{pr.track_id}-{int(time.time())}",
                        "track_id": pr.track_id,
                        "timestamp": datetime.now().isoformat(),
                        "elapsed": round(pr.monitoring_elapsed, 1),
                        "acknowledged": False,
                    }
                    alert_history.appendleft(alert)
                    logger.warning(f"Fall alert queued for track {pr.track_id}, broadcasting to {len(event_clients)} clients")

                    asyncio.create_task(
                        dispatch_alert(pr.track_id, pr.monitoring_elapsed, snap_bytes)
                    )
                    asyncio.create_task(_broadcast_event({"type": "fall", "alert": alert}))

            # Stream frame to all connected dashboard clients
            if stream_clients and jpg_bytes:
                asyncio.create_task(_broadcast_frame(jpg_bytes))

        except Exception as exc:
            logger.error(f"Capture loop error (continuing): {exc}")

        await asyncio.sleep(0.033)   # ~30 fps cap


async def _broadcast_event(data: dict):
    dead = []
    for ws in event_clients:
        try:
            await ws.send_json(data)
        except Exception:
            dead.append(ws)
    for ws in dead:
        event_clients.remove(ws)


async def _broadcast_frame(jpg: bytes):
    dead = []
    for ws in stream_clients:
        try:
            await ws.send_bytes(jpg)
        except Exception:
            dead.append(ws)
    for ws in dead:
        stream_clients.remove(ws)


# ── REST endpoints ────────────────────────────────────────────────────────────

@app.get("/api/status")
async def get_status():
    return {
        **system_stats,
        "camera_ok": cap is not None and cap.isOpened(),
        "detector_ready": detector is not None,
    }


@app.get("/api/alerts")
async def get_alerts():
    return list(alert_history)


@app.post("/api/alerts/{alert_id}/ack")
async def acknowledge_alert(alert_id: str):
    for alert in alert_history:
        if alert["id"] == alert_id:
            alert["acknowledged"] = True
            await _broadcast_event({"type": "ack", "alert_id": alert_id})
            return {"ok": True}
    raise HTTPException(status_code=404, detail="Alert not found")


class ThresholdUpdate(BaseModel):
    fall_confirm_seconds: Optional[float] = None
    hip_drop_threshold: Optional[float] = None
    bbox_ratio_threshold: Optional[float] = None
    body_angle_threshold: Optional[float] = None
    alert_cooldown_seconds: Optional[float] = None


@app.get("/api/settings")
async def get_cfg():
    cfg = get_settings()
    return {
        "fall_confirm_seconds":    cfg.fall_confirm_seconds,
        "hip_drop_threshold":      cfg.hip_drop_threshold,
        "bbox_ratio_threshold":    cfg.bbox_ratio_threshold,
        "body_angle_threshold":    cfg.body_angle_threshold,
        "alert_cooldown_seconds":  cfg.alert_cooldown_seconds,
        "smtp_enabled":            cfg.smtp_enabled,
        "alert_email_to":          cfg.alert_email_to,
    }


@app.patch("/api/settings")
async def update_cfg(body: ThresholdUpdate):
    if detector is None:
        raise HTTPException(status_code=503, detail="Detector not ready")
    if body.fall_confirm_seconds is not None:
        detector.cfg.fall_confirm_seconds = body.fall_confirm_seconds
    if body.hip_drop_threshold is not None:
        detector.cfg.hip_drop_threshold = body.hip_drop_threshold
    if body.bbox_ratio_threshold is not None:
        detector.cfg.bbox_ratio_threshold = body.bbox_ratio_threshold
    if body.body_angle_threshold is not None:
        detector.cfg.body_angle_threshold = body.body_angle_threshold
    if body.alert_cooldown_seconds is not None:
        detector.cfg.alert_cooldown_seconds = body.alert_cooldown_seconds
    return {"ok": True}


# ── WebSocket endpoints ───────────────────────────────────────────────────────

@app.websocket("/ws/stream")
async def ws_video_stream(ws: WebSocket):
    await ws.accept()
    stream_clients.append(ws)
    logger.info(f"Stream client connected ({len(stream_clients)} total)")
    try:
        while True:
            await ws.receive_text()   # keep-alive pings
    except WebSocketDisconnect:
        pass
    finally:
        if ws in stream_clients:
            stream_clients.remove(ws)
        logger.info(f"Stream client disconnected ({len(stream_clients)} remaining)")


@app.websocket("/ws/events")
async def ws_events(ws: WebSocket):
    await ws.accept()
    event_clients.append(ws)
    logger.info(f"Event client connected ({len(event_clients)} total)")
    # Send existing alert history immediately on connect
    await ws.send_json({"type": "history", "alerts": list(alert_history)})
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        if ws in event_clients:
            event_clients.remove(ws)


# ── SPA catch-all ─────────────────────────────────────────────────────────────

@app.get("/{full_path:path}")
async def serve_spa(full_path: str):
    try:
        return FileResponse("frontend/dist/index.html")
    except Exception:
        return {"detail": "Frontend not built yet. Run: cd frontend && npm run build"}