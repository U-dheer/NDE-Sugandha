FROM node:20-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    fonts-liberation \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

WORKDIR /app

COPY package*.json ./

RUN npm ci --omit=dev && npm install -g pm2

COPY . .

EXPOSE 5000

CMD ["sh", "-c", "node src/scripts/wait-for-db.js && node src/scripts/migrate.js && pm2-runtime ecosystem.config.js"]
