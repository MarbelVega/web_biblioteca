# Arquitectura

## 1. Vista general

```mermaid
flowchart LR
  U[👤 Navegador] -->|HTTPS mismo origen| N[Biblioteca Web<br/>Nginx: estáticos + proxy /api]
  N -->|"Authorization: Bearer (desde cookie)"| A[api_biblioteca<br/>SSO · JWT · BD]
  A <-->|OIDC / SAML| I[IdP corporativo]
  A --> D[(Base de datos)]
  style N fill:#2453c7,color:#fff
```

| Capa | Responsabilidad | Qué NO hace |
|---|---|---|
| Navegador (SPA) | UI, CRUD, redirigir a login/logout, reaccionar a 401 | No ve, guarda ni envía tokens |
| Proxy (Nginx de este repo) | Servir la web, reenviar `/api/*`, convertir la cookie a Bearer, endurecer cookies, anti-CSRF | No valida JWT ni habla con el IdP |
| API (existente) | SSO con el IdP, emisión/validación de JWT, reglas de negocio, BD | — |

## 2. Inicio de sesión SSO

```mermaid
sequenceDiagram
  actor U as Usuario
  participant B as Navegador (SPA)
  participant P as Proxy /api
  participant A as API
  participant I as IdP
  B->>P: GET /api/auth/me
  P->>A: GET /auth/me (sin Authorization)
  A-->>B: 401
  B->>B: Pantalla "Iniciar sesión con SSO"
  U->>B: Clic
  B->>P: GET /api/auth/login?returnTo=/#/r/libros (navegación)
  P->>A: GET /auth/login
  A-->>B: 302 → IdP (redirect_uri = https://web/api/auth/callback)
  B->>I: Autenticación corporativa (MFA, etc.)
  I-->>B: 302 / form_post → /api/auth/callback
  B->>P: /api/auth/callback
  P->>A: /auth/callback
  A-->>P: 302 returnTo + Set-Cookie access_token (HttpOnly)
  P-->>B: Cookie reescrita (Path=/api, HttpOnly, Secure, SameSite=Lax)
  B->>P: GET /api/libros + cookie
  P->>A: GET /libros + Authorization: Bearer <jwt>
  A-->>B: 200 [...]
```

## 3. Sesión vencida y refresh

```mermaid
sequenceDiagram
  participant B as SPA (api.js)
  participant P as Proxy
  participant A as API
  B->>P: GET /api/libros
  P->>A: Bearer (vencido)
  A-->>B: 401
  B->>P: POST /api/auth/refresh (cookie refresh_token)
  alt refresh OK
    A-->>B: 200 + Set-Cookie access_token nuevo
    B->>P: Reintento GET /api/libros
    A-->>B: 200
  else refresh falla o no existe
    B->>B: evento auth:expired → pantalla de login
  end
```

Si hay varias peticiones que fallan con 401 a la vez, se hace **un solo** refresh y todas lo esperan.

## 4. Componentes del repositorio

| Archivo | Rol |
|---|---|
| `js/config.js` | Rutas de auth y recursos (leídas de `window.ENV`) |
| `js/api.js` | `fetch` con `credentials: same-origin`, `X-Requested-With`, timeout, refresh en 401, bitácora |
| `js/auth.js` | `me()`, `login()` (redirección con `returnTo` validado), `logout()` (incluye single logout) |
| `js/app.js` | Router, pantalla de login, dashboard, CRUD genérico, configuración, bitácora |
| `docker/nginx.conf.template` | Proxy, cookie→Bearer, reescritura de cookies/Location, anti-CSRF, cabeceras |
| `docker/40-env.sh` | Genera `js/env.js` (solo rutas, nunca secretos) |
| `dev/dev-server.js` | Equivalente en Node del Nginx para desarrollo local |
| `mock/server.js` | API de prueba con SSO, JWT, refresh y logout simulados |

## 5. Por qué un proxy en el mismo origen

- Con la cookie `HttpOnly`, un XSS no puede robar el token.
- No se necesita CORS ni cookies de terceros, que los navegadores bloquean cada vez más.
- La API puede quedar en red interna, sin exposición pública.
- La API sigue recibiendo Bearer, así que su guard JWT no cambia.

> Por la misma razón, **GitHub Pages ya no sirve** como hosting: no permite un proxy en el mismo origen.
