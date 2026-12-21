FROM python:3.12-slim

WORKDIR /app
COPY pyproject.toml README.md ./
COPY src ./src
RUN pip install --no-cache-dir -e ".[daemon]"

ENV FISHING_MATE_CONFIG_DIR=/data/local-config
ENV FISHING_MATE_HOST=0.0.0.0
ENV FISHING_MATE_PORT=8000
EXPOSE 8000

CMD ["python", "-m", "fishing_mate.daemon", "--mock", "--host", "0.0.0.0", "--port", "8000"]
