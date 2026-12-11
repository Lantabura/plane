# lantabura: thin proxy image: the official Plane proxy with only the Caddyfile replaced.
# Build context is apps/proxy (see lantabura/scripts/build-images.sh):
#   docker build -f lantabura/docker/proxy.Dockerfile apps/proxy
ARG PLANE_VERSION=v1.5.1
FROM makeplane/plane-proxy:${PLANE_VERSION}

COPY Caddyfile.ce /etc/caddy/Caddyfile

# Fail the build, not the deployment, if the Caddyfile does not load. The values are
# placeholders for this check only; the compose file sets the real ones at runtime.
RUN SITE_ADDRESS=:80 FILE_SIZE_LIMIT=5242880 BUCKET_NAME=uploads \
    caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
