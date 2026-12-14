FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY server/ server/
COPY src/ src/
COPY execution/*.ts execution/
RUN npm run build:server && npm prune --omit=dev --no-audit --no-fund

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules/ node_modules/
COPY --from=build /app/dist-server/ dist-server/
USER node
EXPOSE 3001
CMD ["node", "dist-server/index.js"]
