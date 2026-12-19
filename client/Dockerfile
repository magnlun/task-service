FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# Local development only (deploy/local/docker-compose-dev.yml): the Vite dev server, with the source mounted
FROM deps AS dev
COPY . .
CMD ["npx", "vite", "--host", "0.0.0.0"]

FROM deps AS build
COPY . .
# Vite reads this at build time. Empty = no Microsoft button.
ARG VITE_MICROSOFT_CLIENT_ID=
ENV VITE_MICROSOFT_CLIENT_ID=$VITE_MICROSOFT_CLIENT_ID
# The same for Google. Empty = no Google button.
ARG VITE_GOOGLE_CLIENT_ID=
ENV VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID
RUN npm run build

FROM caddy:2-alpine
COPY --from=build /app/dist /srv
