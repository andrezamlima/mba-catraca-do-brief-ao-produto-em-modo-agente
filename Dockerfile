# syntax=docker/dockerfile:1

# Dependências completas (dev incluídas): base do build e do container de testes.
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# Container de testes (docker-compose.test.yml): código-fonte inteiro + devDeps.
FROM deps AS test
ENV TZ=America/Sao_Paulo
RUN apk add --no-cache tzdata
COPY . .
CMD ["sh", "-c", "npm run lint && npm run typecheck && npm test"]

# Compila TypeScript → dist/.
FROM deps AS build
COPY . .
RUN npm run build

# Runtime: só dependências de produção, dist, migrations e views.
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production TZ=America/Sao_Paulo
RUN apk add --no-cache tzdata
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY migrations ./migrations
COPY src/views ./src/views
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
