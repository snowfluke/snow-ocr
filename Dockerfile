# syntax=docker/dockerfile:1
# snow-ocr REST server (serve/server.ts) on the CPU, for linux/amd64 and linux/arm64.
# Build from the repository root: docker build -t snow-ocr .
# The image holds the model files, so the container downloads nothing at start.
# The Indra weights in it are Datalab's, under a modified OpenRAIL-M license (README, "License").

FROM oven/bun:1.4.2 AS deps
WORKDIR /app
COPY package.json bun.lock ./
# No install scripts: the only one, onnxruntime-node's, downloads the CUDA provider, which this CPU image does not use.
RUN bun install --production --frozen-lockfile --ignore-scripts

FROM oven/bun:1.4.2-slim AS runtime
LABEL org.opencontainers.image.title="snow-ocr" \
      org.opencontainers.image.description="Images and PDFs to Markdown: ppu-paddle-ocr and ppu-indra-ocr fused per line. REST server on Bun." \
      org.opencontainers.image.source="https://github.com/snowfluke/snow-ocr" \
      org.opencontainers.image.licenses="Apache-2.0"
ENV NODE_ENV=production PORT=8080 SNOW_OCR_GPU=0
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY src ./src
COPY serve ./serve
COPY assets/sample-page.png ./assets/
USER bun
# Reads the sample page once: downloads every model into /home/bun/.cache and checks that the image reads.
RUN bun -e "import { SnowOcrService } from './src/index.ts'; const s = new SnowOcrService({ gpu: false }); await s.initialize(); const [p] = await s.read('assets/sample-page.png'); await s.destroy(); if (!p.markdown.includes('Thin Rod')) throw new Error('sample page not read');"
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:' + (process.env.PORT ?? 8080) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["bun", "serve/server.ts"]
