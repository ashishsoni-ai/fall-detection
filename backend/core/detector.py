"""
Fall Detection Core — Multi-Person
===================================
Each tracked person gets their own FallState instance keyed by track ID.
Detection logic improvements over v1:
  • Sitting check via knee-bend angle
  • Always-updated hip baseline (fixes movement false-positives)
  • 2-of-3 voting for horizontal posture (bbox ratio, body angle, head-hip proximity)
  • Sudden drop only triggers when orientation is also horizontal
  • Per-person cooldown so one confirmed fall doesn't repeat-alert
"""
from __future__ import annotations

import time
from collections import deque
from dataclasses import dataclass, field
from typing import Dict, Optional, Tuple

import cv2
import numpy as np
from ultralytics import YOLO
from loguru import logger

from backend.config import get_settings

# COCO keypoint indices
KP = {
    'nose': 0,
    'left_eye': 1, 'right_eye': 2,
    'left_ear': 3, 'right_ear': 4,
    'left_shoulder': 5, 'right_shoulder': 6,
    'left_elbow': 7, 'right_elbow': 8,
    'left_wrist': 9, 'right_wrist': 10,
    'left_hip': 11, 'right_hip': 12,
    'left_knee': 13, 'right_knee': 14,
    'left_ankle': 15, 'right_ankle': 16,
}


@dataclass
class FallState:
    """Per-person tracking state."""
    track_id: int
    orientation_history: deque = field(default_factory=lambda: deque(maxlen=15))
    lying_down_start: Optional[float] = None
    fall_confirmed: bool = False
    last_alert_time: float = 0.0
    prev_hip_y: Optional[float] = None
    prev_frame_time: Optional[float] = None
    last_seen: float = field(default_factory=time.time)

    # For API / frontend
    status: str = "normal"           # normal | monitoring | fallen
    monitoring_elapsed: float = 0.0


@dataclass
class PersonResult:
    track_id: int
    bbox: Tuple[int, int, int, int]   # x1,y1,x2,y2
    keypoints: np.ndarray
    status: str                        # normal | monitoring | fallen
    monitoring_elapsed: float
    fall_just_confirmed: bool          # True on the frame the fall is first confirmed


class MultiPersonFallDetector:
    """
    Runs YOLOv8-Pose with ByteTrack for multi-person tracking.
    Returns per-person results each frame.
    """

    def __init__(self):
        cfg = get_settings()
        logger.info(f"Loading model: {cfg.model_path}")
        self.model = YOLO(cfg.model_path)
        logger.info("Model ready.")

        self.cfg = cfg
        self._states: Dict[int, FallState] = {}
        self._stale_timeout = 3.0   # seconds before removing unseen track

    # ── Geometry helpers ──────────────────────────────────────────────────────

    @staticmethod
    def _kp(keypoints: np.ndarray, name: str) -> Optional[np.ndarray]:
        idx = KP.get(name)
        if idx is None or idx >= len(keypoints):
            return None
        pt = keypoints[idx]
        return pt if pt[0] > 0 and pt[1] > 0 else None

    @staticmethod
    def _knee_angle(hip, knee, ankle) -> Optional[float]:
        if hip is None or knee is None or ankle is None:
            return None
        v1, v2 = hip - knee, ankle - knee
        cos_a = np.dot(v1, v2) / (np.linalg.norm(v1) * np.linalg.norm(v2) + 1e-6)
        return float(np.degrees(np.arccos(np.clip(cos_a, -1, 1))))

    def _body_angle(self, kp: np.ndarray) -> Optional[float]:
        ls, rs = self._kp(kp, 'left_shoulder'), self._kp(kp, 'right_shoulder')
        lh, rh = self._kp(kp, 'left_hip'), self._kp(kp, 'right_hip')
        if ls is None or rs is None or lh is None or rh is None:
            return None
        s_mid = (ls + rs) / 2
        h_mid = (lh + rh) / 2
        dx, dy = h_mid[0] - s_mid[0], h_mid[1] - s_mid[1]
        return 90.0 if dy == 0 else float(np.degrees(np.arctan(abs(dx) / abs(dy))))

    def _bbox_ratio(self, kp: np.ndarray) -> Optional[float]:
        valid = kp[(kp[:, 0] > 0) & (kp[:, 1] > 0)]
        if len(valid) < 4:
            return None
        w = valid[:, 0].max() - valid[:, 0].min()
        h = valid[:, 1].max() - valid[:, 1].min()
        return float('inf') if h == 0 else float(w / h)

    def _body_height(self, kp: np.ndarray) -> Optional[float]:
        nose = self._kp(kp, 'nose')
        la, ra = self._kp(kp, 'left_ankle'), self._kp(kp, 'right_ankle')
        if nose is None:
            return None
        if la is not None and ra is not None:
            ankle_y = (la[1] + ra[1]) / 2
        elif la is not None:
            ankle_y = la[1]
        elif ra is not None:
            ankle_y = ra[1]
        else:
            return None
        return float(abs(ankle_y - nose[1]))

    def _hip_y(self, kp: np.ndarray) -> Optional[float]:
        lh, rh = self._kp(kp, 'left_hip'), self._kp(kp, 'right_hip')
        if lh is not None and rh is not None:
            return float((lh[1] + rh[1]) / 2)
        if lh is not None:
            return float(lh[1])
        if rh is not None:
            return float(rh[1])
        return None

    # ── Posture classification ────────────────────────────────────────────────

    def _is_sitting(self, kp: np.ndarray) -> bool:
        """True when knees are clearly bent AND torso is not horizontal."""
        for side in (('left_hip', 'left_knee', 'left_ankle'),
                     ('right_hip', 'right_knee', 'right_ankle')):
            h, k, a = (self._kp(kp, s) for s in side)
            angle = self._knee_angle(h, k, a)
            if angle is not None and angle < 70:
                ba = self._body_angle(kp)
                if ba is None or ba < 50:
                    return True
        return False

    def _is_horizontal(self, kp: np.ndarray) -> bool:
        if self._is_sitting(kp):
            return False

        cfg = self.cfg
        ratio = self._bbox_ratio(kp)
        ratio_ok = ratio is not None and ratio > cfg.bbox_ratio_threshold

        angle = self._body_angle(kp)
        angle_ok = angle is not None and angle > cfg.body_angle_threshold

        nose = self._kp(kp, 'nose')
        lh, rh = self._kp(kp, 'left_hip'), self._kp(kp, 'right_hip')
        head_hip_ok = False
        if nose is not None and lh is not None and rh is not None:
            hip_mid_y = (lh[1] + rh[1]) / 2
            diff = abs(nose[1] - hip_mid_y)
            bh = self._body_height(kp)
            if bh and bh > 0:
                head_hip_ok = (diff / bh) < 0.25

        return (int(ratio_ok) + int(angle_ok) + int(head_hip_ok)) >= 2

    # ── Per-person update ─────────────────────────────────────────────────────

    def _update_state(self, state: FallState, kp: np.ndarray) -> PersonResult:
        cfg = self.cfg
        now = time.time()
        state.last_seen = now

        # Hip drop
        hip_y = self._hip_y(kp)
        sudden_drop = False
        if (hip_y is not None
                and state.prev_hip_y is not None
                and state.prev_frame_time is not None):
            drop = hip_y - state.prev_hip_y
            if drop > cfg.hip_drop_threshold:
                sudden_drop = True
        # Always update baseline
        state.prev_hip_y = hip_y
        state.prev_frame_time = now

        # Horizontal detection
        is_horiz = self._is_horizontal(kp)
        state.orientation_history.append(is_horiz)

        # Smoothed vote
        if len(state.orientation_history) >= 5:
            vote = sum(state.orientation_history) / len(state.orientation_history)
            is_horiz_smooth = vote >= 0.70
        else:
            is_horiz_smooth = is_horiz

        trigger = is_horiz_smooth or (sudden_drop and is_horiz)

        # fall_just_confirmed stays True on EVERY frame while status=="fallen"
        # and the alert has not been dispatched yet (alert_dispatched flag gates it)
        fall_just_confirmed = False

        if trigger:
            if state.lying_down_start is None:
                state.lying_down_start = now
                state.status = "monitoring"
                state.alert_dispatched = False   # reset dispatch flag
            else:
                elapsed = now - state.lying_down_start
                state.monitoring_elapsed = elapsed
                if elapsed >= cfg.fall_confirm_seconds:
                    state.fall_confirmed = True
                    state.status = "fallen"
                    # Keep signalling until the server actually dispatches the alert
                    if not getattr(state, 'alert_dispatched', False):
                        fall_just_confirmed = True
                else:
                    state.status = "monitoring"
        else:
            state.lying_down_start = None
            state.fall_confirmed = False
            state.monitoring_elapsed = 0.0
            state.status = "normal"
            state.alert_dispatched = False

        return PersonResult(
            track_id=state.track_id,
            bbox=(0, 0, 0, 0),    # filled by caller
            keypoints=kp,
            status=state.status,
            monitoring_elapsed=state.monitoring_elapsed,
            fall_just_confirmed=fall_just_confirmed,
        )

    # ── Public API ────────────────────────────────────────────────────────────

    def should_alert(self, track_id: int) -> bool:
        """
        Returns True if the alert for this track should be dispatched.
        Marks alert_dispatched=True so fall_just_confirmed stops firing
        and enforces the cooldown to prevent repeat alerts.
        """
        state = self._states.get(track_id)
        if state is None:
            return False
        now = time.time()
        if now - state.last_alert_time >= self.cfg.alert_cooldown_seconds:
            state.last_alert_time = now
            state.alert_dispatched = True   # stop fall_just_confirmed from re-firing
            logger.warning(f"FALL CONFIRMED — dispatching alert for track {track_id}")
            return True
        return False

    def process_frame(self, frame: np.ndarray):
        """
        Run detection + tracking on one frame.
        Returns (annotated_frame, list[PersonResult])
        """
        cfg = self.cfg

        # ByteTrack requires persist=True across calls
        results = self.model.track(
            frame,
            persist=True,
            verbose=False,
            conf=cfg.confidence_threshold,
        )

        annotated = results[0].plot()
        person_results: list[PersonResult] = []

        result = results[0]

        # Guard: need both keypoints and tracking IDs
        if (result.keypoints is None
                or result.boxes is None
                or result.boxes.id is None):
            self._purge_stale()
            return annotated, person_results

        kp_data = result.keypoints.xy.cpu().numpy()    # (N, 17, 2)
        boxes = result.boxes.xyxy.cpu().numpy()          # (N, 4)
        track_ids = result.boxes.id.cpu().numpy().astype(int)

        seen_ids = set()

        for i, tid in enumerate(track_ids):
            seen_ids.add(tid)
            if len(kp_data[i]) != 17:
                continue

            kp = kp_data[i]

            if tid not in self._states:
                self._states[tid] = FallState(track_id=tid)

            pr = self._update_state(self._states[tid], kp)
            x1, y1, x2, y2 = boxes[i].astype(int)
            pr.bbox = (x1, y1, x2, y2)
            person_results.append(pr)

            # Overlay per-person status badge
            self._draw_badge(annotated, pr)

        self._purge_stale(seen_ids)
        return annotated, person_results

    def _purge_stale(self, seen_ids: set = None):
        now = time.time()
        stale = [tid for tid, st in self._states.items()
                 if (seen_ids is None or tid not in seen_ids)
                 and now - st.last_seen > self._stale_timeout]
        for tid in stale:
            del self._states[tid]

    @staticmethod
    def _draw_badge(frame: np.ndarray, pr: PersonResult):
        x1, y1, x2, y2 = pr.bbox
        if pr.status == "fallen":
            color, label = (0, 0, 220), f"ID{pr.track_id} FALLEN!"
        elif pr.status == "monitoring":
            color, label = (0, 140, 255), f"ID{pr.track_id} Down {pr.monitoring_elapsed:.1f}s"
        else:
            color, label = (0, 200, 80), f"ID{pr.track_id} OK"

        cv2.rectangle(frame, (x1, y1 - 28), (x1 + 200, y1), color, -1)
        cv2.putText(frame, label, (x1 + 4, y1 - 8),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 2)
        cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
