FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .

# ensure jobs folder exists inside image
RUN mkdir -p /app/jobs

EXPOSE 3000 9100 8631

CMD ["node", "server.js"]