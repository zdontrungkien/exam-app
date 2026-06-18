FROM node:20-alpine

WORKDIR /app

COPY exam-app/package.json ./
RUN npm install --production

COPY exam-app/server.js ./
COPY exam-app/public ./public

RUN mkdir -p /app/data

EXPOSE 3000

CMD ["node", "server.js"]
