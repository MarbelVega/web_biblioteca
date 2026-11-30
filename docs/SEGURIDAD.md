# Seguridad

| Control | Dónde | Detalle |
|---|---|---|
| Token fuera del alcance de JS | API + proxy | Cookie `HttpOnly`; `document.cookie` no la ve; no hay localStorage con tokens |
| Cookie endurecida | Proxy | `proxy_cookie_flags`: `httponly secure samesite=lax`; `Path=/api/`; dominio del frontend |
| Anti-CSRF | Proxy + SPA | `SameSite=Lax` y `X-Requested-With` obligatorio en POST/PUT/PATCH/DELETE (403 si falta), salvo el callback SSO |
| Anti open redirect | SPA + API | `returnTo` solo admite rutas internas (`/…`, nunca `//…` ni absolutas) |
| Anti-XSS | SPA | Render con `textContent`; CSP `script-src 'self'`, `connect-src 'self'` |
| Sin CORS | Arquitectura | Mismo origen; la API puede desactivar CORS |
| Cabeceras | Proxy | `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `server_tokens off` |
| Sin caché de datos | Proxy | `Cache-Control: no-store` en `/api` |
| Bitácora mínima | SPA | Solo método, URL, estado y tiempo; sin cuerpos ni cabeceras |
| Configuración no sensible | `env.js` | Solo rutas; valores filtrados con lista blanca de caracteres |

## Checklist antes de producción

- [ ] HTTPS en el dominio del frontend
- [ ] API accesible solo desde el proxy
- [ ] Redirect URI y URL post-logout exactas en el IdP
- [ ] Access token corto (5–15 min) y refresh con rotación
- [ ] `returnTo` validado también en la API
- [ ] Logout invalida el refresh token en el servidor
- [ ] Logs de la API y del proxy enviados al SIEM (Google SecOps)
- [ ] Escaneo DAST del dominio completo (web + `/api`)
