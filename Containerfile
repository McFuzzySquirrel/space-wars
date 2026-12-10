FROM node:22-bookworm-slim

WORKDIR /app
COPY package.json npm-shrinkwrap.json ./
RUN npm ci --omit=dev && mkdir -p /home/node/.space-wars/saves && chown -R node:node /home/node/.space-wars
COPY public ./public
COPY src ./src
USER node
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "--import", "tsx", "src/server.ts"]
