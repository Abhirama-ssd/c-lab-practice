FROM node:20-slim

# Install GCC and standard C library/math headers
RUN apt-get update \
    && apt-get install -y --no-install-recommends gcc libc6-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json server.js ./
COPY public ./public
COPY data ./data

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000

EXPOSE 3000

# Run as non-root user for safer container execution
RUN chown -R node:node /app
USER node

CMD ["node", "server.js"]
