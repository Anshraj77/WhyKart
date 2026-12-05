FROM node:24.22.3-alpine AS build
WORKDIR /site
COPY package.json package-lock.json ./
RUN npm ci --no-fund
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
ARG WHYKART_HOSTED=0
# Vite can emit imported photos even when the hosted build omits their UI.
RUN VITE_WHYKART_HOSTED=$WHYKART_HOSTED npm run build && \
    if [ "$WHYKART_HOSTED" = 1 ]; then \
      rm -f dist/assets/iphone-17*-*.jpg dist/assets/mac-mini-m4-*.jpg \
        dist/assets/macbook-air-m5-*.jpg dist/assets/everyday-tech-*.jpg; \
    fi

FROM nginxinc/nginx-unprivileged:1.31.3-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /site/dist /usr/share/nginx/html
USER 101:101
EXPOSE 8080
