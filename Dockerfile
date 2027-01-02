# syntax=docker/dockerfile:1

# ---- Build stage: install all workspaces and compile shared, server and web ----
FROM node:24-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci --ignore-scripts

COPY . .
RUN npm run build

# ---- Server runtime ----
FROM node:24-slim AS server
ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/server/prompt-templates apps/server/prompt-templates
COPY --from=build /app/apps/server/swagger.json apps/server/swagger.json
COPY --from=build /app/apps/server/data apps/server/data

WORKDIR /app/apps/server
EXPOSE 3001
CMD ["node", "dist/server.js"]

# ---- Web runtime: nginx serves the built SPA and proxies /api to the server ----
FROM nginx:1.27-alpine AS web
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
