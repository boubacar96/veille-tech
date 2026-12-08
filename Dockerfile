# Veille tech v3: the Expo website is built first, then served by the Python server.

FROM node:22-slim AS web
WORKDIR /build/app
COPY app/package.json app/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY app/ ./
RUN npx expo export -p web --output-dir dist

FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DATA_DIR=/data \
    WEB_DIR=/srv/web \
    PORT=8000
WORKDIR /srv/app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY veille/ veille/
COPY config/ config/
COPY --from=web /build/app/dist /srv/web
# Not root; the only folder it may write to is /data
RUN useradd --system --uid 10001 --no-create-home veille \
    && mkdir -p /data && chown veille:veille /data
USER veille
VOLUME /data
EXPOSE 8000
HEALTHCHECK --interval=60s --timeout=5s --start-period=90s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:%s/healthz' % os.environ.get('PORT', '8000'), timeout=4)"
CMD ["python", "-m", "veille.server"]
