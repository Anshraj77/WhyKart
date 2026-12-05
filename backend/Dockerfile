FROM python:3.14.10-slim-trixie AS build
RUN python -m venv /opt/whykart
COPY backend/requirements.txt /tmp/whykart-requirements.txt
RUN /opt/whykart/bin/pip install --no-cache-dir -r /tmp/whykart-requirements.txt

FROM python:3.14.10-slim-trixie
ENV PATH=/opt/whykart/bin:$PATH PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
RUN groupadd --gid 10001 whykart && useradd --uid 10001 --gid 10001 --no-create-home whykart
COPY --from=build /opt/whykart /opt/whykart
COPY alembic.ini .
COPY backend ./backend
USER 10001:10001
EXPOSE 8000 9100
CMD ["gunicorn", "--bind=0.0.0.0:8000", "--workers=1", "--threads=8", "backend.app:create_app()"]
