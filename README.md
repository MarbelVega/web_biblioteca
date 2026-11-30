# 📚 Biblioteca Web — frontend + proxy de autenticación

Frontend que **solo consume** `api_biblioteca`. La API gestiona SSO, JWT y base de datos; este repositorio
entrega la interfaz web y un **proxy en el mismo origen** (Nginx) que:

- reenvía `/api/*` a la API;
- convierte la **cookie HttpOnly** de sesión en `Authorization: Bearer <jwt>`, así **nadie pega tokens a mano** y la API sigue validando Bearer como hoy;
- endurece las cookies (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/api/`), bloquea CSRF y añade cabeceras de seguridad.

```mermaid
flowchart LR
  B[Navegador] -->|cookie HttpOnly| P[Nginx<br/>web + /api]
  P -->|Bearer JWT| A[api_biblioteca<br/>SSO · JWT · BD]
  A <--> I[IdP]
```

## Qué se eliminó respecto a la versión anterior

| Eliminado | Motivo |
|---|---|
| Campo "Authorization / Bearer" en ⚙️ | El token ya no pasa por el navegador |
| URL base editable / CORS | Siempre `/api` en el mismo origen |
| MySQL, Dockerfile del backend y `docker-compose` del stack | La API y la BD ya existen y se gestionan aparte |
| Workflow de GitHub Pages | Pages no permite el proxy en el mismo origen |

## Estructura

```text
├── index.html, css/, js/          # SPA (config.js, api.js, auth.js, app.js, env.js)
├── docker/nginx.conf.template     # Proxy + cookie→Bearer + anti-CSRF
├── docker/40-env.sh               # Genera js/env.js (solo rutas, sin secretos)
├── Dockerfile, docker-compose.yml # Solo frontend/proxy
├── docker-compose.mock.yml        # Demo con API simulada
├── dev/dev-server.js              # Proxy equivalente en Node para desarrollo
├── mock/server.js                 # API simulada con SSO, JWT, refresh y logout
├── scripts/smoke-test.sh          # Pruebas a través del proxy
└── docs/                          # Guías detalladas
```

## Inicio rápido

```bash
# Demo sin tu API (SSO simulado)
node mock/server.js &
API_UPSTREAM=http://localhost:3000 node dev/dev-server.js     # http://localhost:8080
MOCK_LOGIN=1 ./scripts/smoke-test.sh http://localhost:8080

# Con tu API
cp .env.example .env      # API_UPSTREAM=https://tu-api ; rutas AUTH_* ; AUTH_COOKIE_NAME
docker compose up -d --build
```

## ⚠️ Requisito en la API

La API debe dejar el JWT en una **cookie HttpOnly** al terminar el SSO (en lugar de devolverlo en JSON o en la URL) y exponer `/auth/me` y `/auth/logout`. Los pasos, el código NestJS de referencia y los cambios en el IdP y la infraestructura están en **[docs/CAMBIOS_EN_API.md](docs/CAMBIOS_EN_API.md)**.

## Variables (.env)

| Variable | Por defecto | Descripción |
|---|---|---|
| `API_UPSTREAM` | `http://host.docker.internal:3000` | URL de la API (sin barra final) |
| `AUTH_COOKIE_NAME` | `access_token` | Cookie donde la API deja el JWT |
| `COOKIE_FLAGS` | `httponly secure samesite=lax` | Flags forzados por el proxy |
| `AUTH_LOGIN_PATH` | `/auth/login` | Inicio del SSO (redirección) |
| `AUTH_CALLBACK_PATH` | `/auth/callback` | Callback del IdP (excluido del control CSRF) |
| `AUTH_ME_PATH` | `/auth/me` | Usuario actual |
| `AUTH_REFRESH_PATH` | `/auth/refresh` | Vacío si la API no tiene refresh |
| `AUTH_LOGOUT_PATH` / `AUTH_LOGOUT_METHOD` | `/auth/logout` / `POST` | Cierre de sesión |
| `AUTH_RETURN_PARAM` | `returnTo` | Parámetro para volver a la pantalla original |
| `AUTH_AUTO_REDIRECT` | `false` | `true` = ir al SSO sin mostrar la pantalla de login |
| `UPDATE_METHOD` | `PATCH` | `PATCH` o `PUT` |

## Documentación

| Documento | Contenido |
|---|---|
| [CAMBIOS_EN_API.md](docs/CAMBIOS_EN_API.md) | Cambios por instancia: API, IdP, proxy, infraestructura |
| [ARQUITECTURA.md](docs/ARQUITECTURA.md) | Componentes y secuencias de login, refresh y logout |
| [FLUJO_DE_TRABAJO.md](docs/FLUJO_DE_TRABAJO.md) | Puesta en marcha, desarrollo local, uso diario, CI |
| [DESPLIEGUE.md](docs/DESPLIEGUE.md) | Docker, producción y hosting |
| [SEGURIDAD.md](docs/SEGURIDAD.md) | Controles y checklist |
| [TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Errores frecuentes |

## Verificado

Con `dev-server` + `mock`: el login SSO devuelve al usuario a la ruta original, la cookie queda `HttpOnly` e invisible para JavaScript, el CRUD funciona, el token vencido se refresca solo, el logout borra las cookies, el CSRF responde 403 y un XSS guardado no se ejecuta. El workflow de CI ejecuta además el mismo smoke test contra la imagen Nginx real (en este entorno no había Docker para correrlo).
