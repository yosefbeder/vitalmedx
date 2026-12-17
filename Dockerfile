FROM node:22-alpine
ENV NODE_ENV=production TZ=Africa/Cairo DATA_DIR=/app/data
# chromium + Arabic fonts: professional branded PDFs (summaries, collections) with proper Arabic
RUN apk add --no-cache tzdata poppler-utils chromium font-noto font-noto-arabic font-dejavu
ENV CHROME_BIN=/usr/bin/chromium-browser
# v2.39 PowerPoint/Word lectures → slide pictures for «دليل المحاضرة» (optional: if it can't be installed, those files get a text-only guide)
RUN apk add --no-cache libreoffice-impress libreoffice-writer || apk add --no-cache libreoffice || true
# v2.42 pictures inside lecture files are read on the server (OCR, English + Arabic) so they are compared by content too (free, no AI);
# LibreOffice Draw turns a picture into a PDF page
RUN apk add --no-cache tesseract-ocr tesseract-ocr-data-eng tesseract-ocr-data-ara || apk add --no-cache tesseract-ocr || true
RUN apk add --no-cache libreoffice-draw || true
# v2.46.19 the platform copy of «Lecture + Questions»: the logo + the Telegram contact laid on every page of the doctor's file
RUN apk add --no-cache qpdf || true
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
COPY scripts ./scripts
COPY assets ./assets
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1
CMD ["node", "--no-warnings", "src/server.js"]
