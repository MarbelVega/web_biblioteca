#!/usr/bin/env bash
# Prueba de humo A TRAVÉS DEL PROXY (frontend). Verifica:
#   1) frontend y env.js disponibles
#   2) sin sesión la API responde 401 (el proxy no inventa credenciales)
#   3) CSRF: escritura sin X-Requested-With -> 403
#   4) con sesión: lecturas 200 (cookie -> Bearer funcionando)
#
# Uso:
#   ./scripts/smoke-test.sh http://localhost:8080                 # pasos 1-3
#   SESSION_COOKIE='access_token=eyJ...' ./scripts/smoke-test.sh http://localhost:8080 libros autores
#   MOCK_LOGIN=1 ./scripts/smoke-test.sh http://localhost:8080    # login automático contra el mock
set -u
BASE="${1:-http://localhost:8080}"; [ $# -gt 0 ] && shift
if [ $# -gt 0 ]; then RES=("$@"); else RES=(libros autores categorias usuarios prestamos); fi
JAR=$(mktemp); trap 'rm -f "$JAR"' EXIT
pass=0; fail=0
check() { if [[ "$3" =~ $2 ]]; then echo "  ✅ $1 ($3)"; pass=$((pass+1)); else echo "  ❌ $1 (esperado $2, obtenido $3)"; fail=$((fail+1)); fi; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

echo "== Frontend $BASE"
check "GET /" '^200$' "$(code "$BASE/")"
check "GET /js/env.js" '^200$' "$(code "$BASE/js/env.js")"
echo "== Sin sesión"
check "GET /api/${RES[0]} sin cookie -> 401" '^401$' "$(code "$BASE/api/${RES[0]}")"
check "POST sin X-Requested-With -> 403 (CSRF)" '^403$' "$(code -X POST "$BASE/api/${RES[0]}" -H 'Content-Type: application/json' -d '{}')"

if [ "${MOCK_LOGIN:-0}" = "1" ]; then
  echo "== Login SSO simulado (mock)"
  loc=$(curl -s -c "$JAR" -o /dev/null -w '%{redirect_url}' "$BASE/api/auth/login?returnTo=/")
  check "login redirige al IdP" 'auth/idp' "$loc"
  check "callback fija cookie" '^302$' "$(code -c "$JAR" -b "$JAR" -X POST "$BASE/api/auth/callback" -d 'user=ci&state=/')"
  grep -q access_token "$JAR" && echo "  ✅ cookie HttpOnly guardada (Path=/api)" || { echo "  ❌ sin cookie"; fail=$((fail+1)); }
  CURL_SESSION=(-b "$JAR")
elif [ -n "${SESSION_COOKIE:-}" ]; then
  CURL_SESSION=(-H "Cookie: $SESSION_COOKIE")
fi

if [ -n "${CURL_SESSION:-}" ]; then
  echo "== Con sesión"
  check "GET /api/auth/me" '^200$' "$(code "${CURL_SESSION[@]}" "$BASE/api/auth/me")"
  for r in "${RES[@]}"; do check "GET /api/$r" '^200$' "$(code "${CURL_SESSION[@]}" "$BASE/api/$r")"; done
  check "POST con X-Requested-With pasa el proxy" '^(20[01]|400|422)$' "$(code "${CURL_SESSION[@]}" -X POST "$BASE/api/${RES[0]}" -H 'X-Requested-With: XMLHttpRequest' -H 'Content-Type: application/json' -d '{"titulo":"smoke"}')"
else
  echo "== (Omitido) pruebas con sesión: define SESSION_COOKIE o MOCK_LOGIN=1"
fi
echo "== Resultado: $pass OK, $fail fallidas"; [ "$fail" -eq 0 ]
