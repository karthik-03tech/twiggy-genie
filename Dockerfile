FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --include=dev
COPY . .
RUN npm run build

FROM node:24-alpine
WORKDIR /app
RUN mkdir -p /data && chown node:node /data
COPY --from=build /app/package.json /app/local.js ./
COPY --from=build /app/dist/server ./dist/server
COPY --from=build /app/drizzle ./drizzle
ENV TWIGGY_PREBUILT=1 PORT=3000 DB_FILE=/data/twiggy.sqlite
USER node
EXPOSE 3000
CMD ["node", "local.js"]
