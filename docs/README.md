# 🚨 Fall Detection System v2.0
### Email alerts · Multi-person · React dashboard · Local / LAN

---

## Folder Structure

```
fall-detection/
├── main.py                              ← Run this
├── config/
│   └── .env.example                     ← Copy to config/.env and fill in
├── backend/
│   ├── config.py                        ← All settings (pydantic-settings)
│   ├── requirements.txt
│   ├── core/
│   │   └── detector.py                  ← Multi-person YOLOv8 + ByteTrack engine
│   ├── api/
│   │   └── server.py                    ← FastAPI + WebSocket server
│   └── notifications/
│       └── alert_manager.py             ← SMTP email with JPEG snapshot
├── frontend/
│   ├── package.json
│   ├── vite.config.js
│   ├── tailwind.config.js
│   ├── index.html
│   ├── public/
│   │   └── manifest.json
│   └── src/
│       ├── main.jsx
│       ├── App.jsx                      ← Dark command-center dashboard
│       ├── index.css
│       └── hooks/
│           └── useApi.js                ← WS stream + event + settings hooks
└── docs/
    └── README.md
```

---

## Quick Start

### 1  Backend

```bash
cd fall-detection

# Create and activate virtual environment
python -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate

# Install dependencies
pip install -r backend/requirements.txt

# Configure
cp config/.env.example config/.env
# Open config/.env and fill in your Gmail details (see Email Setup below)

# Start
python main.py
# → API running at http://localhost:8000
```

### 2  Frontend

```bash
cd frontend
npm install

# Development (hot reload, auto-proxies to :8000)
npm run dev
# → Dashboard at http://localhost:5173

# Production build (served directly by FastAPI)
npm run build
# → Visit http://localhost:8000
```

---

## Email Setup (Gmail)

1. Enable **2-Step Verification** on your Google account.
2. Go to **Google Account → Security → App Passwords**.
3. Create an app password for "Mail".
4. Edit `config/.env`:

```env
SMTP_ENABLED=true
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USERNAME=your@gmail.com
SMTP_PASSWORD=abcd efgh ijkl mnop    # 16-char app password (spaces OK)
SMTP_FROM=your@gmail.com
ALERT_EMAIL_TO=caregiver@example.com
```

Each alert email contains:
- Person ID and timestamp
- Time the person was on the floor
- Embedded JPEG snapshot from the moment of detection

---

## What the Dashboard Shows

| Element | Description |
|---------|-------------|
| Live feed | Annotated camera stream; each person gets a coloured bounding box and ID |
| Alert log | Every confirmed fall, newest first; click **ACK** to acknowledge |
| Stats row | Live FPS, tracked-person count, total alerts, system uptime |
| Email chip | Header shows whether SMTP is on/off at a glance |
| Settings ⚙ | Sliders to tune all detection thresholds in real time |

---

## Detection Parameters

Adjustable live from the **Settings** panel (no restart needed):

| Parameter | Default | Notes |
|-----------|---------|-------|
| Fall Confirm Delay | **5 s** | How long the person must stay down before alert fires |
| Hip Drop Threshold | **50 px** | Pixel drop per frame to count as "sudden fall" |
| Bounding-box Ratio | **1.5** | Width ÷ height; lying is ~1.5+, seated ~0.8–1.2 |
| Body Angle | **60°** | Degrees from vertical; lying is ~70–90° |
| Alert Cooldown | **60 s** | Minimum gap between repeat alerts for the same person |

---

## False-Positive Fixes (vs v1)

| Situation | v1 | v2 |
|-----------|----|----|
| Sitting on a chair | ❌ triggered alert | ✅ knee-angle guard suppresses |
| Moving while seated | ❌ hip-baseline bug | ✅ baseline always reset each frame |
| Multiple people in frame | ❌ tracked only 1st person | ✅ ByteTrack, unlimited persons |
| Sitting on floor | ✅ 2-of-3 vote + knee check required | ✅ |

---

## Using an IP / RTSP Camera

```env
CAMERA_INDEX=rtsp://admin:password@192.168.1.100:554/stream
```

---

## API Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/status` | FPS, person count, camera health |
| GET | `/api/alerts` | Alert history (last 200) |
| POST | `/api/alerts/{id}/ack` | Acknowledge an alert |
| GET | `/api/settings` | Current thresholds + email status |
| PATCH | `/api/settings` | Live-update any threshold |
| WS | `/ws/stream` | Binary JPEG frames (video) |
| WS | `/ws/events` | JSON fall events + ack broadcasts |
