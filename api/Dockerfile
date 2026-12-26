FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY api/package.json ./api/
COPY web/package.json ./web/

RUN npm ci --workspace=@sheetagent/shared --workspace=@sheetagent/api --include-workspace-root

COPY shared ./shared
COPY api ./api

RUN npm run build --workspace=@sheetagent/shared && npm run build --workspace=@sheetagent/api

# Install Chromium for Playwright HTML -> PDF export
RUN npx --workspace=@sheetagent/api playwright install chromium && npx --workspace=@sheetagent/api playwright install-deps chromium

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

CMD ["npm", "run", "start", "--workspace=@sheetagent/api"]
