FROM python:3.12-slim
WORKDIR /app
COPY backend/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt && useradd -m -u 10001 appuser
COPY --chown=appuser:appuser . /app
RUN mkdir -p /app-storage && chown appuser:appuser /app-storage
USER appuser
ENV CONSTRAINT_DEPLOYMENT=1 CONSTRAINT_STORAGE_DIR=/app-storage PORT=8000 PYTHONDONTWRITEBYTECODE=1
VOLUME ["/app-storage"]
EXPOSE 8000
CMD ["python", "run.py"]
