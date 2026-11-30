# Flujo de trabajo

## 1. Puesta en marcha

```mermaid
flowchart TD
  A[Aplicar cambios en la API<br/>CAMBIOS_EN_API.md] --> B[Registrar redirect URI en el IdP<br/>https://web/api/auth/callback]
  B --> C[cp .env.example .env<br/>API_UPSTREAM, AUTH_*]
  C --> D[docker compose up -d --build]
  D --> E[smoke-test.sh sin sesión]
  E --> F[Login SSO en el navegador]
  F --> G{¿Dashboard con conteos?}
  G -- No --> H[🧾 Bitácora + TROUBLESHOOTING.md] --> C
  G -- Sí --> I[Ajustar recursos en ⚙️ y versionar en js/config.js]
```

## 2. Desarrollo local

### Con la API real corriendo en tu máquina
```bash
# Terminal 1: tu API (con PUBLIC_URL=http://localhost:8080)
cd api_biblioteca && npm run start:dev
# Terminal 2: frontend + proxy
cd biblioteca-web
API_UPSTREAM=http://localhost:3000 node dev/dev-server.js
# http://localhost:8080
```
Registra también `http://localhost:8080/api/auth/callback` como redirect URI de desarrollo en el IdP.

### Sin API (mock con SSO simulado)
```bash
node mock/server.js                                   # :3000
API_UPSTREAM=http://localhost:3000 node dev/dev-server.js   # :8080
# TOKEN_TTL=30 node mock/server.js  -> para ver el refresh automático
```

## 3. Uso diario

| Paso | Acción | Qué pasa por debajo |
|---|---|---|
| 1 | Abrir la web | `GET /api/auth/me` → si es 401, se muestra la pantalla de login |
| 2 | "Iniciar sesión con SSO" | Redirección a `/api/auth/login?returnTo=<ruta actual>` → IdP → callback |
| 3 | Volver a la app | Cookie HttpOnly creada; se regresa a la misma pantalla en la que estabas |
| 4 | Consultar / crear / editar / eliminar | `GET/POST/PATCH/DELETE /api/<recurso>`; el proxy agrega el Bearer |
| 5 | Sesión vence | Refresh automático y transparente; si no se puede, vuelve el login |
| 6 | Cerrar sesión | `POST /api/auth/logout` → cookies borradas (y logout en el IdP si la API devuelve `logoutUrl`) |

## 4. Agregar un recurso

1. Crear el controlador en la API (protegido con el guard JWT).
2. Agregarlo en `js/config.js` (o en ⚙️ para probar):
   ```json
   { "key": "reservas", "label": "Reservas", "icon": "📅", "path": "/reservas", "idField": "id", "fields": [] }
   ```
3. No hay que tocar nada de autenticación.

## 5. Ciclo Git / CI

1. Rama `feature/*`.
2. Prueba local con `dev-server` + `mock` y `MOCK_LOGIN=1 ./scripts/smoke-test.sh`.
3. PR → `ci.yml`: sintaxis, smoke test con dev-server y smoke test con la **imagen Nginx real**.
4. Merge → build y despliegue de la imagen (ver DESPLIEGUE.md).
