FROM node:22-alpine
RUN apk add --no-cache tzdata
WORKDIR /app
COPY package.json server.js trailers.js stats.js spotlight.js history-cache.js artwork.js artwork-cache.js tmdb.js sources.js silo.js silo-login.js watchpath.js watchpath-store.js lifetime.js library-access.js library-readers.js session-store.js playback-store.js retrospective.js recommendations.js ./
COPY public ./public
RUN mkdir -p /app/data && chown node:node /app/data
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
USER node
CMD ["node", "server.js"]
