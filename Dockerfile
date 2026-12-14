# Ultimate Drive headless server: web app (PWA) + WebDAV + optional FUSE mount.
FROM node:22-bookworm-slim
ARG RCLONE_VERSION=v1.69.1
ARG TARGETARCH
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl unzip fuse3 tini \
 && ARCH=$([ "$TARGETARCH" = "arm64" ] && echo arm64 || echo amd64) \
 && curl -fsSL -o /tmp/rclone.zip "https://github.com/rclone/rclone/releases/download/${RCLONE_VERSION}/rclone-${RCLONE_VERSION}-linux-${ARCH}.zip" \
 && unzip -q /tmp/rclone.zip -d /tmp && mv /tmp/rclone-*/rclone /usr/local/bin/rclone && chmod 755 /usr/local/bin/rclone \
 && rm -rf /tmp/rclone* && apt-get purge -y curl unzip && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY server.js ./
COPY src ./src
COPY renderer ./renderer
COPY assets ./assets
ENV UD_DATA=/data UD_HOST=0.0.0.0 UD_PORT=8090 UD_DAV_PORT=8091 NODE_ENV=production
VOLUME ["/data"]
EXPOSE 8090 8091
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server.js"]
