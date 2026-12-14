# v2.40 the academy's own Telegram account (channels per module + talking to students), used by the team server only
FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1
RUN pip install --no-cache-dir --upgrade "telethon>=1.36,<2" "aiohttp>=3.9,<4" cryptg || pip install --no-cache-dir "telethon>=1.36,<2" "aiohttp>=3.9,<4"
WORKDIR /srv
COPY app.py .
EXPOSE 8790
CMD ["python", "app.py"]
