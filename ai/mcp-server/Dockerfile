FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY index.js ./
COPY src ./src
EXPOSE 3333
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -q -O- http://localhost:3333/health || exit 1
CMD ["node", "index.js"]
