FROM node:24-slim
WORKDIR /app
COPY package.json server.js ./
COPY lib lib
COPY public public
COPY data data
COPY scripts scripts
CMD ["node", "server.js"]
