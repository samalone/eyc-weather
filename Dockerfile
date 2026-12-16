FROM node:26-alpine

WORKDIR /app

COPY package.json package-lock.json ./
# The app runs with `node server.js` and never needs a package manager, so
# delete npm, corepack and yarn once the dependencies are installed. Their
# bundled packages (tar, cross-spawn, sigstore, pacote, ...) were most of the
# image's scanner findings, and the official node images often ship
# vulnerable ones. (Node 25+ no longer bundles corepack; rm -f ignores it.)
RUN npm ci --omit=dev \
    && npm cache clean --force \
    && rm -rf /usr/local/lib/node_modules /opt/yarn-* \
        /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
        /usr/local/bin/yarn /usr/local/bin/yarnpkg /root/.npm

COPY server.js ./
COPY src/ ./src/
COPY public/ ./public/

EXPOSE 3000

USER node

CMD ["node", "server.js"]
