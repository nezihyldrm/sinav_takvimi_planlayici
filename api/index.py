"""
Vercel Python Serverless Function giriş noktası.
Yerel geliştirmedeki backend/ klasörünü sys.path'e ekleyip FastAPI `app` nesnesini dışa aktarır.
"""

import sys
from pathlib import Path

BACKEND_KLASORU = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_KLASORU) not in sys.path:
    sys.path.insert(0, str(BACKEND_KLASORU))

from main import app  # noqa: E402, F401
