FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json ./

RUN npm install --production --legacy-peer-deps

COPY shared ./shared
COPY src ./src

RUN npm run build

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

HEALTHCHECK --interval=10s --timeout=5s --retries=5 --start-period=15s \
  CMD node -e "fetch('http://localhost:4000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

USER node
CMD ["node", "dist/index.js"]
