# Aequitas 上線用的容器（Google Cloud Run）。
# 案件資料存在容器裡的 data/，容器重啟就回到 repo 裡的展示資料。
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app ./
EXPOSE 8080
CMD ["sh", "-c", "npx next start -p ${PORT:-8080}"]
