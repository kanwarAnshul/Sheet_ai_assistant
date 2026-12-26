FROM node:22-bookworm-slim

WORKDIR /app

ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_API_URL

ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY web/package.json ./web/
COPY api/package.json ./api/

RUN npm ci --workspace=@sheetagent/shared --workspace=@sheetagent/web --include-workspace-root

COPY shared ./shared
COPY web ./web

RUN npm run build --workspace=@sheetagent/shared && npm run build --workspace=@sheetagent/web

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

CMD ["npm", "run", "start", "--workspace=@sheetagent/web"]
