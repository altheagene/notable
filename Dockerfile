# The Notable web app (React Router server). The API has its own image in backend/.
#   docker build -t notable-web .
# React Router 8 needs Node 22.22 or newer.
FROM node:22-alpine AS development-dependencies-env
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS production-dependencies-env
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:22-alpine AS build-env
WORKDIR /app
COPY . .
COPY --from=development-dependencies-env /app/node_modules /app/node_modules
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY --from=production-dependencies-env /app/node_modules /app/node_modules
COPY --from=build-env /app/build /app/build
COPY server.mjs ./
COPY public ./public
USER node
EXPOSE 3000
# react-router-serve listens on PORT (3000 unless the host sets another).
CMD ["npm", "run", "start"]
