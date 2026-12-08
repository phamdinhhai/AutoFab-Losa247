FROM python:3.12-slim

WORKDIR /app

RUN groupadd --gid 10001 collector \
    && useradd --uid 10001 --gid 10001 --no-create-home --shell /sbin/nologin collector

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY collector.py .

ENV FB_COLLECTOR_STATE_DIR=/state \
    FB_COLLECTOR_MAX_CONCURRENCY=2 \
    PYTHONDONTWRITEBYTECODE=1

RUN mkdir -p /state && chown -R collector:collector /state /app && chmod 700 /state

USER collector

EXPOSE 8091

CMD ["python", "-u", "/app/collector.py", "--serve", "--host", "0.0.0.0", "--port", "8091"]
