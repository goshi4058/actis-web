# ACTIS Discord bot
#   docker build -t actis-bot bot/
#   docker run -d --restart unless-stopped --env-file bot/.env --name actis-bot actis-bot
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY scripts ./scripts
USER node
CMD ["node", "src/index.js"]
