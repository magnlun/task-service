FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 DJANGO_SETTINGS_MODULE=config.settings.prod
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
# The database lives in /data (a volume), owned by an ordinary user
RUN useradd --create-home app && mkdir /data && chown app /data
USER app
EXPOSE 8000
# One process only: the in-memory channel layer does not work across several
CMD ["sh", "-c", "python manage.py migrate --noinput && daphne --proxy-headers -b 0.0.0.0 -p 8000 config.asgi:application"]
