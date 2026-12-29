FROM node:24-alpine
WORKDIR /app
COPY package.json *.ts ./
ENV MARKET_HOST=0.0.0.0
USER node
EXPOSE 33342
CMD ["node", "server.ts"]
