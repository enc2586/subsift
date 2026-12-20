# The hosted server (cloud/) with the built app. See docs/HOSTING.md.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Build-time only: absolute link-preview URLs and the operator contact on the privacy screen.
ARG SUBSIFT_PUBLIC_ORIGIN=""
ARG VITE_CONTACT_URL=""
# The commit for Settings' "앱 버전" (there is no .git in the build context).
ARG SUBSIFT_COMMIT=""
RUN SUBSIFT_PUBLIC_ORIGIN="$SUBSIFT_PUBLIC_ORIGIN" VITE_CONTACT_URL="$VITE_CONTACT_URL" \
  SUBSIFT_COMMIT="$SUBSIFT_COMMIT" npm run build

FROM node:24-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 DATA_DIR=/data DIST_DIR=/app/dist
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
# Node runs the TypeScript directly; only the files the server imports are copied.
COPY cloud ./cloud
COPY src/lib/analysis.ts src/lib/cloud-api.ts ./src/lib/
COPY build/csp.ts build/security-headers.ts ./build/
COPY --from=build /app/dist ./dist
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/v1/health').then((r)=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "cloud/main.ts"]
