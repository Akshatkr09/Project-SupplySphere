FROM python:3.11-slim
WORKDIR /app
COPY services/planning/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY services/planning .
ENV PYTHONUNBUFFERED=1
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]
