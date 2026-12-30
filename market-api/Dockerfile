# The digest pins the image that was reviewed; the tag is only a label. To update, copy the first Digest of:
#   docker buildx imagetools inspect node:24-alpine
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
WORKDIR /app
COPY package.json *.ts ./
ENV MARKET_HOST=0.0.0.0
USER node
EXPOSE 33342
CMD ["node", "server.ts"]
