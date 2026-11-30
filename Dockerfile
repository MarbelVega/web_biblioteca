# Solo frontend + proxy. No contiene backend, BD ni secretos.
FROM nginx:1.27-alpine
ENV API_UPSTREAM=http://host.docker.internal:3000 \
    AUTH_COOKIE_NAME=access_token \
    AUTH_CALLBACK_PATH=/auth/callback \
    COOKIE_FLAGS="httponly secure samesite=lax" \
    NGINX_ENVSUBST_FILTER="^(API_UPSTREAM|AUTH_COOKIE_NAME|AUTH_CALLBACK_PATH|COOKIE_FLAGS)$"
COPY docker/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY docker/40-env.sh /docker-entrypoint.d/40-env.sh
RUN chmod +x /docker-entrypoint.d/40-env.sh
COPY index.html /usr/share/nginx/html/
COPY css /usr/share/nginx/html/css
COPY js  /usr/share/nginx/html/js
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/healthz || exit 1
