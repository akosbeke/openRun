# Build from the repository root: docker build -f packages/server/Dockerfile .
FROM node:24-slim AS build
WORKDIR /app
# npm ci checks every workspace's package.json against the lock file
COPY package.json package-lock.json ./
COPY packages/app/package.json packages/app/
COPY packages/capacitor-watch/package.json packages/capacitor-watch/
COPY packages/coach/package.json packages/coach/
COPY packages/engine/package.json packages/engine/
COPY packages/training/package.json packages/training/
COPY packages/server/package.json packages/server/
COPY packages/text/package.json packages/text/
RUN npm ci --ignore-scripts -w @openrun/engine -w @openrun/training -w @openrun/text -w @openrun/coach -w @openrun/server
COPY packages/engine packages/engine
COPY packages/training packages/training
COPY packages/text packages/text
COPY packages/coach packages/coach
COPY packages/server packages/server
RUN npm run build -w @openrun/server

FROM node:24-slim
ENV NODE_ENV=production DATA_DIR=/data PORT=8080
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/app/package.json packages/app/
COPY packages/capacitor-watch/package.json packages/capacitor-watch/
COPY packages/coach/package.json packages/coach/
COPY packages/engine/package.json packages/engine/
COPY packages/training/package.json packages/training/
COPY packages/server/package.json packages/server/
COPY packages/text/package.json packages/text/
RUN npm ci --ignore-scripts --omit=dev -w @openrun/server && npm cache clean --force
COPY --from=build /app/packages/engine/dist packages/engine/dist
COPY --from=build /app/packages/training/dist packages/training/dist
COPY --from=build /app/packages/text/dist packages/text/dist
COPY --from=build /app/packages/coach/dist packages/coach/dist
COPY --from=build /app/packages/server/dist packages/server/dist
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
CMD ["node", "packages/server/dist/src/main.js"]
