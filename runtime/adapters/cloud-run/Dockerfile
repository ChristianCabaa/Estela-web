FROM node:24-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY src ./src
COPY fixtures ./fixtures
COPY adapters/cloud-run ./adapters/cloud-run

ENV PORT=8080
EXPOSE 8080

CMD ["node", "adapters/cloud-run/server.js"]
