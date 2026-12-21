# Notable in ONE container: the web app (public, on $PORT) and the API (private, on
# 127.0.0.1:8000). Made for free hosts that allow a single service, such as Render.
# Build from the project root:  docker build -f deploy/render.Dockerfile -t notable .
# (docker-compose.yml runs the two as separate containers instead.)

FROM node:22-slim AS node

FROM node AS web-build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM python:3.13-slim
# Node from the official image, so the web app runs next to Python.
COPY --from=node /usr/local/bin/node /usr/local/bin/node
ENV NODE_ENV=production \
    PYTHONUNBUFFERED=1 \
    MEDIA_DIR=/data/media \
    BACKEND_URL=http://127.0.0.1:8000
WORKDIR /app

COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend/ backend/

COPY package.json ./
COPY --from=web-build /app/node_modules node_modules
COPY --from=web-build /app/build build
COPY server.mjs server.mjs
COPY public public
COPY deploy/start.sh start.sh

RUN useradd --create-home notable && mkdir -p /data/media && chown notable /data/media
USER notable
EXPOSE 10000
CMD ["bash", "start.sh"]
