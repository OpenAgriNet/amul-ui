# Staff portal (platform.amulai.in): static files served by nginx as a non-root user on :8080.
# Build context is this directory: docker build -t amul-platform platform/
# The tile list is served filtered by role (njs/tiles.js) from /etc/amul-platform/apps.json, outside the
# web root. apps.json here is only the image default; prod mounts its own list over that directory.
FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY nginx-main.conf /etc/nginx/nginx.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY njs/tiles.js /etc/nginx/njs/tiles.js
COPY apps.json /etc/amul-platform/apps.json
COPY index.html app.js style.css amul-logo.svg amul-ai-wordmark.svg /usr/share/nginx/html/
COPY fonts /usr/share/nginx/html/fonts
COPY thumbs /usr/share/nginx/html/thumbs
EXPOSE 8080
