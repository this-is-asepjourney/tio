FROM python:3.12-slim

WORKDIR /app

RUN pip install --no-cache-dir uv

COPY backend/pyproject.toml /app/backend/pyproject.toml
COPY backend/alembic.ini /app/backend/alembic.ini
COPY backend/alembic /app/backend/alembic
COPY backend/tio /app/backend/tio
COPY config /app/config

WORKDIR /app/backend
RUN uv pip install --system --no-cache .

EXPOSE 8000
CMD ["uvicorn", "tio.api.main:app", "--host", "0.0.0.0", "--port", "8000"]
