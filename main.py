"""
Entry point — run with:
  python main.py
  or
  uvicorn main:app --host 0.0.0.0 --port 8000 --reload
"""
import uvicorn
from backend.api.server import app
from backend.config import get_settings

if __name__ == "__main__":
    cfg = get_settings()
    uvicorn.run(
        "backend.api.server:app",
        host=cfg.host,
        port=cfg.port,
        reload=False,
        log_level="info",
    )
