# Despliegue

Solo se despliega **el frontend con su proxy** (una imagen Nginx). La API y la BD siguen donde ya están.

## 1. Docker Compose

```bash
cp .env.example .env      # API_UPSTREAM y rutas AUTH_*
docker compose up -d --build
docker compose logs -f frontend
curl -s http://localhost:8080/healthz
./scripts/smoke-test.sh http://localhost:8080
```

## 2. Docker sin compose

```bash
docker build -t biblioteca-web .
docker run -d -p 8080:80 \
  -e API_UPSTREAM=https://api-biblioteca.interno.banco \
  -e AUTH_COOKIE_NAME=access_token \
  -e AUTH_LOGIN_PATH=/auth/login -e AUTH_ME_PATH=/auth/me \
  -e AUTH_LOGOUT_PATH=/auth/logout -e AUTH_REFRESH_PATH=/auth/refresh \
  biblioteca-web
```

## 3. Producción (requisitos)

| Requisito | Detalle |
|---|---|
| HTTPS | Terminar TLS en el balanceador/ingress delante del contenedor (la cookie es `Secure`) |
| Un solo dominio | `https://biblioteca.midominio.com` sirve la web **y** `/api` |
| Redirect URI en el IdP | `https://biblioteca.midominio.com/api/auth/callback` |
| `PUBLIC_URL` en la API | `https://biblioteca.midominio.com` |
| API no expuesta | Solo accesible desde el contenedor proxy (red interna, security group, NSG) |
| `X-Forwarded-Proto` | Si hay otro balanceador delante, debe enviar `https` (o ajustar `$scheme` en la plantilla) |

## 4. Opciones de hosting del contenedor

Cualquier plataforma que ejecute un contenedor: Kubernetes/OpenShift, Azure Container Apps, AWS ECS/App Runner, Google Cloud Run, Render, Fly.io o una VM con Docker.

> **GitHub Pages / hosting estático puro no sirve**: no puede hacer de proxy en el mismo origen, y sin eso la cookie HttpOnly no llega a la API como Bearer.

## 5. Publicar la imagen (opcional)

```bash
docker tag biblioteca-web <usuario>/biblioteca-web:1.0.0
docker push <usuario>/biblioteca-web:1.0.0
```
