FROM node:20-alpine
WORKDIR /app
COPY package.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm install --include=dev
COPY . .
RUN npm run db:generate && npm run build:api
EXPOSE 4000
CMD ["sh", "-c", "npm run db:migrate && npm run db:seed && npm run start:api"]
