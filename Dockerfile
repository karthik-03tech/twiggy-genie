FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci && mkdir /data && chown node:node /data
COPY --chown=node:node . .
USER node
ENV PORT=3000 DB_FILE=/data/twiggy.sqlite
EXPOSE 3000
CMD ["node","local.js"]
