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

# Install Chromium for Playwright HTML -> PDF export (shared browsers path so
# the runtime can execute as the unprivileged node user)
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npx --workspace=@sheetagent/api playwright install chromium \
    && npx --workspace=@sheetagent/api playwright install-deps chromium \
    && chmod -R a+rX /ms-playwright

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

HEALTHCHECK --interval=10s --timeout=5s --retries=5 --start-period=15s \
  CMD node -e "fetch('http://localhost:4000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

USER node
CMD ["npm", "run", "start", "--workspace=@sheetagent/api"]
