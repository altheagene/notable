# The Notable API (FastAPI). Build from the backend folder:
#   docker build -t notable-api backend
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    MEDIA_DIR=/data/media

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Run as a normal user; uploaded images go to a volume at /data/media.
RUN useradd --create-home notable && mkdir -p /data/media && chown -R notable /data
USER notable

EXPOSE 8000
# Hosts like Railway and Render set PORT; locally it defaults to 8000.
CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
