FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY apps ./apps
COPY packages ./packages
COPY data ./data
COPY scripts ./scripts
RUN npm run build

FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3001
ENV TWIGGY_DEMO_DB=/data/twiggy.sqlite
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY apps/api ./apps/api
COPY packages ./packages
COPY data ./data
COPY scripts ./scripts
RUN mkdir -p /data
EXPOSE 3001
CMD ["npm", "start"]
