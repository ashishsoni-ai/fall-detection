"""
Settings — email-only notification build.
Loaded once at startup from config/.env
"""
from __future__ import annotations
from functools import lru_cache
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # Server
    host: str = "0.0.0.0"
    port: int = 8000

    # Model
    model_path: str = "yolov8n-pose.pt"
    confidence_threshold: float = 0.5
    camera_index: str = "0"

    # Fall detection
    fall_confirm_seconds: float = 5.0
    hip_drop_threshold: float = 50.0
    bbox_ratio_threshold: float = 1.5
    body_angle_threshold: float = 60.0
    alert_cooldown_seconds: float = 60.0

    # Email (only notification channel)
    smtp_enabled: bool = True
    smtp_host: str = "smtp.gmail.com"
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from: str = ""
    alert_email_to: str = ""

    class Config:
        env_file = "config/.env"
        env_file_encoding = "utf-8"
        extra = "ignore"


@lru_cache()
def get_settings() -> Settings:
    return Settings()
