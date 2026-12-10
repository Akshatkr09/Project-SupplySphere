FROM node:20-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm install --include=dev
COPY . .
RUN npm run build:web

FROM nginx:1.27-alpine
COPY --from=build /app/apps/web/out /usr/share/nginx/html
EXPOSE 80
