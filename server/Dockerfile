FROM python:3.14-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 DJANGO_SETTINGS_MODULE=config.settings.prod
ENV UV_PYTHON_DOWNLOADS=never UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy
WORKDIR /app
COPY --from=ghcr.io/astral-sh/uv:0.13.16 /uv /bin/uv
COPY pyproject.toml uv.lock ./

ENV UV_PROJECT_ENVIRONMENT=/opt/venv
ENV PATH="/opt/venv/bin:$PATH"
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project --no-cache

COPY . .
# The database lives in /data (a volume), owned by an ordinary user
RUN useradd --create-home app && mkdir /data && chown app /data
USER app
EXPOSE 8000
# One process only: the in-memory channel layer does not work across several
CMD ["sh", "-c", "python manage.py migrate --noinput && daphne --proxy-headers -b 0.0.0.0 -p 8000 config.asgi:application"]
