FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY collector.py .

ENV FB_COLLECTOR_STATE_FILE=/state/facebook_state.json
RUN mkdir -p /state

EXPOSE 8091

CMD ["python", "-u", "/app/collector.py", "--serve", "--host", "0.0.0.0", "--port", "8091"]
