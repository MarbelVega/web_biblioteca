#!/bin/sh
# Genera js/env.js con la configuración NO sensible del frontend (rutas de auth, etc.).
# Nunca se escriben tokens ni secretos aquí.
set -e
esc() { printf '%s' "$1" | sed 's/[^A-Za-z0-9_./?=&:-]//g'; }   # lista blanca de caracteres
cat > /usr/share/nginx/html/js/env.js <<JS
window.ENV = {
  API_BASE_PATH: "/api",
  AUTH_LOGIN_PATH: "$(esc "${AUTH_LOGIN_PATH:-/auth/login}")",
  AUTH_LOGOUT_PATH: "$(esc "${AUTH_LOGOUT_PATH:-/auth/logout}")",
  AUTH_LOGOUT_METHOD: "$(esc "${AUTH_LOGOUT_METHOD:-POST}")",
  AUTH_ME_PATH: "$(esc "${AUTH_ME_PATH:-/auth/me}")",
  AUTH_REFRESH_PATH: "$(esc "${AUTH_REFRESH_PATH-/auth/refresh}")",
  AUTH_RETURN_PARAM: "$(esc "${AUTH_RETURN_PARAM:-returnTo}")",
  AUTH_AUTO_REDIRECT: "$(esc "${AUTH_AUTO_REDIRECT:-false}")",
  UPDATE_METHOD: "$(esc "${UPDATE_METHOD:-PATCH}")"
};
JS
echo "[env] js/env.js generado (API_UPSTREAM=${API_UPSTREAM})"
