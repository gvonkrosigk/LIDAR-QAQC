FROM node:22-alpine3.23 AS build
WORKDIR /app
COPY package.json package-lock.json angular.json tsconfig*.json ./
RUN npm ci
COPY src ./src
RUN npm run build

FROM nginx:1.30.2-alpine3.23
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/lidar-qaqc-angular /usr/share/nginx/html
EXPOSE 80
