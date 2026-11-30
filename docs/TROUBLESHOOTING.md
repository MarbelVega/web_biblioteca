# Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| Vuelve siempre a la pantalla de login | La API no crea la cookie, o usa otro nombre | Revisar `Set-Cookie` del callback (F12 → Network); igualar `AUTH_COOKIE_NAME` |
| Cookie creada pero la API responde 401 | La cookie no llega a `/api` | Verificar en F12 → Application → Cookies que `Path=/api/` y que el dominio sea el del frontend |
| `redirect_uri mismatch` en el IdP | La API construye la URL con su propio host | Definir `PUBLIC_URL` en la API; registrar `https://web/api/auth/callback` |
| Tras el IdP, error de `state` / `nonce` | `form_post` no envía cookies `Lax` | Cookie temporal `SameSite=None; Secure` o `state` firmado (CAMBIOS_EN_API.md) |
| 403 `CSRF: falta X-Requested-With` | Llamada de escritura que no viene de la SPA, o callback con otra ruta | Usar la SPA; ajustar `AUTH_CALLBACK_PATH` |
| Después del login aparece la URL de la API (`http://api:3000/...`) | La API redirige con su host absoluto | `proxy_redirect` cubre `API_UPSTREAM`; si usa otro host, devolver Location relativa |
| Cookie no se guarda en HTTP (no localhost) | Flag `Secure` | Usar HTTPS, o `COOKIE_FLAGS=httponly samesite=lax` solo en pruebas |
| 502 Bad Gateway | `API_UPSTREAM` inaccesible desde el contenedor | `docker exec <c> wget -qO- $API_UPSTREAM/auth/me`; revisar DNS/red |
| Logout no cierra la sesión del IdP | La API no devuelve `logoutUrl` | Devolver `{ logoutUrl }` o usar `AUTH_LOGOUT_METHOD=GET` con redirección de la API |
| 401 continuo tras varios minutos | Sin endpoint de refresh | Implementar `/auth/refresh` o aceptar el re-login (`AUTH_REFRESH_PATH=` vacío) |

## Diagnóstico rápido

```bash
./scripts/smoke-test.sh https://biblioteca.midominio.com
# Copia la cookie desde F12 → Application → Cookies (solo en tu equipo, no la compartas)
SESSION_COOKIE='access_token=eyJ...' ./scripts/smoke-test.sh https://biblioteca.midominio.com libros
docker compose logs -f frontend
```
