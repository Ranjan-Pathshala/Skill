FROM node:22-slim

# Install Ghostscript + Liberation/DejaVu fonts for fast, reliable 400 MB top-of-page PDF watermarking
RUN apt-get update && apt-get install -y --no-install-recommends \
    ghostscript \
    fonts-liberation \
    fonts-dejavu-core \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock*.json ./
RUN if [ -f package-lock.json ]; then npm ci --legacy-peer-deps; else npm install --legacy-peer-deps; fi

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

CMD ["npx", "tsx", "server.ts"]
