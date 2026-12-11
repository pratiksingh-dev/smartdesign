# SmartDesign: one container serves the API and the dashboard.
# Data (built-in database and uploaded screens) lives in /data: mount a persistent volume there.
FROM node:22-slim
WORKDIR /app
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/dashboard/package.json apps/dashboard/
COPY apps/demo-shop/package.json apps/demo-shop/
COPY packages/event-schema/package.json packages/event-schema/
COPY packages/sdk/package.json packages/sdk/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build
ENV NODE_ENV=production PORT=8787 COOKIE_SECURE=1 PGLITE_DIR=/data/pg UPLOAD_DIR=/data/uploads
VOLUME /data
EXPOSE 8787
CMD ["node", "node_modules/tsx/dist/cli.mjs", "apps/api/src/server.ts"]
