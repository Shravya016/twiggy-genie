FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm install
COPY data ./data
COPY apps/api ./apps/api
RUN npm run db:generate && npm run build --workspace=apps/api
ENV API_HOST=0.0.0.0
ENV API_PORT=43124
EXPOSE 43124
CMD ["sh", "-c", "npm run db:migrate && npm run db:seed && npm run start --workspace=apps/api"]
