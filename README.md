# 🛡️ Deepfake Detection — Minor Project

An AI/ML-based web application to detect face-swap deepfakes in images and videos using a HuggingFace transformer model.

---

## 🔍 What It Does

Users upload an image or video through a modern web UI, and the application:

1. **Detects faces** in each frame using OpenCV's Haar Cascade classifier
2. **Classifies each face** as REAL or FAKE using a pretrained HuggingFace model ([`Hemg/Deepfake-Detection`](https://huggingface.co/Hemg/Deepfake-Detection))
3. **Aggregates results** and displays a verdict with confidence scores

For videos, the app uses advanced techniques:
- **Frame sampling** — analyzes every N-th frame (configurable)
- **EMA smoothing** — exponential moving average across frames for temporal consistency
- **Face-area weighting** — larger, more reliable faces get more influence
- **Multi-criteria verdict** — catches deepfakes via mean score, percentage of suspicious frames, or single high-confidence detections

---

## 🏗️ Architecture

```
User uploads image/video
    ↓
Flask server receives file
    ↓
┌─────────────────────────────────────────────────────┐
│  IMAGE PIPELINE                                      │
│  PIL opens image → Haar Cascade detects face         │
│  → Crop with 20% padding (fallback: full image)      │
│  → HuggingFace model predicts REAL/FAKE              │
│  → Return verdict + confidence score                 │
└─────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────┐
│  VIDEO PIPELINE                                      │
│  OpenCV reads video → Sample every N-th frame        │
│  → Strict face detection (skip faceless frames)      │
│  → Per-frame model prediction                        │
│  → EMA smoothing + face-area weighting               │
│  → Confidence filtering (skip low-confidence)        │
│  → Aggregate: mean, median, max, percent_above       │
│  → Multi-criteria verdict → Return results           │
└─────────────────────────────────────────────────────┘
    ↓
Frontend displays verdict with animated confidence bars
```

---

## 📁 Project Structure

```
deepfake_project/
├── README.md                    # This file
├── requirements.txt             # Python dependencies
├── .gitignore                   # Git ignore rules
└── hf_deepfake/
    ├── app.py                   # Main Flask application
    ├── haarcascade_frontalface_default.xml  # OpenCV face detection model
    ├── models/
    │   └── haarcascade_frontalface_default.xml  # Fallback copy
    ├── static/
    │   ├── styles.css           # Dark glassmorphism UI theme
    │   ├── script.js            # Frontend logic (drag-drop, API calls, results)
    │   └── uploads/             # Temporary upload storage
    └── templates/
        ├── index.html           # Main upload page
        └── result.html          # Results display (legacy)
```

---

## 🚀 Setup & Installation

### Prerequisites
- Python 3.10+
- pip
- (Optional) NVIDIA GPU with CUDA for faster inference

### Installation

```bash
# Clone the repository
git clone https://github.com/archeshshrivas2206/Minor-Project-Deepfake-Detection-.git
cd Minor-Project-Deepfake-Detection-

# Create a virtual environment (recommended)
python -m venv venv
source venv/bin/activate        # Linux/Mac
# venv\Scripts\activate         # Windows

# Install dependencies
pip install -r requirements.txt

# Run the application
cd hf_deepfake
python app.py
```

The app will start on `http://localhost:5000`. The HuggingFace model will be downloaded automatically on the first run.

---

## 📡 API Endpoints

### `GET /`
Serves the web UI for uploading and analyzing media.

### `GET /health`
Health check endpoint.

**Response:**
```json
{
  "status": "ok",
  "model": "Hemg/Deepfake-Detection",
  "device": "cuda"
}
```

### `POST /predict_image`
Analyze a single image for deepfake content.

**Request:** `multipart/form-data` with a `file` field containing the image.

**Response:**
```json
{
  "verdict": "FAKE",
  "fake_score": 0.87,
  "top_results": {"Fake": 0.87, "Real": 0.13}
}
```

### `POST /predict_video`
Analyze a video for deepfake content.

**Request:** `multipart/form-data` with:
- `file` — the video file
- `sample_every_n` (optional, default: 15) — analyze every N-th frame
- `max_samples` (optional, default: 30) — maximum frames to analyze
- `threshold` (optional, default: 0.5) — detection threshold

**Response:**
```json
{
  "verdict": "FAKE",
  "mean_raw": 0.72,
  "median_raw": 0.71,
  "max_raw": 0.95,
  "mean_smoothed": 0.74,
  "weighted_mean": 0.73,
  "percent_above": 0.85,
  "frames_analyzed": 28,
  "frame_details": [...]
}
```

---

## 🧠 Tech Stack

| Technology | Purpose |
|---|---|
| **Python / Flask** | Web server and API routing |
| **PyTorch** | Deep learning inference engine |
| **HuggingFace Transformers** | Pretrained deepfake detection model |
| **OpenCV** | Video frame extraction + Haar Cascade face detection |
| **Pillow** | Image processing and format conversion |
| **NumPy** | Numerical operations |
| **HTML/CSS/JS** | Frontend with glassmorphism dark theme |

---

## ⚙️ Configuration

The app can be configured via environment variables:

| Variable | Default | Description |
|---|---|---|
| `HF_MODEL_ID` | `Hemg/Deepfake-Detection` | HuggingFace model to use |
| `SMOOTH_ALPHA` | `0.6` | EMA smoothing weight (0-1) |
| `MAX_CONTENT_LENGTH` | `268435456` (256MB) | Maximum upload file size in bytes |

---

## 📄 License

This project was created as an academic minor project.
