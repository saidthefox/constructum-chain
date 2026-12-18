# Update this digest deliberately, together with a complete archive rehearsal.
FROM node:24-slim@sha256:2fe369e969550cde8e867afc3fe370b260140cab4a23d467074295b42163d553
ARG SYSTEMA_VCS_REF
RUN printf '%s\n' "$SYSTEMA_VCS_REF" | grep -Eq '^[0-9a-f]{40}$'
LABEL org.opencontainers.image.revision="$SYSTEMA_VCS_REF" \
      org.systema.first-party-license.expression="MIT" \
      org.systema.first-party-license.scope="/app/LICENSE"
WORKDIR /app
COPY .npmrc package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
 && node -e 'require("express"); const Database=require("better-sqlite3"); const db=new Database(":memory:"); db.close()' \
 && rm -rf /root/.npm /tmp/node-compile-cache
COPY server.js ./
COPY LICENSE ./LICENSE
RUN mkdir -p /data && chown node:node /data
ENV DB_PATH=/data/chain.db PORT=4000
EXPOSE 4000
USER node
CMD ["node", "server.js"]
