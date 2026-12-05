FROM node:24.22.3-alpine AS build
WORKDIR /site
COPY package.json package-lock.json ./
RUN npm ci --no-fund
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.31.3-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /site/dist /usr/share/nginx/html
USER 101:101
EXPOSE 8080
