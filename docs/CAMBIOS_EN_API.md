# Cambios necesarios en api_biblioteca (y demás instancias)

El frontend **no maneja tokens**. Para que funcione sin pegar el Bearer a mano, la API debe
entregar el JWT en una **cookie HttpOnly** al terminar el SSO. El proxy (Nginx) toma esa cookie y
la reenvía a la API como `Authorization: Bearer <jwt>`, así que **tu validación JWT actual no cambia**.

## Resumen por instancia

| Instancia | ¿Qué cambia? | Obligatorio |
|---|---|---|
| **Frontend** (este repo) | Ya hecho: sin campo de token, `credentials: same-origin`, login/logout por redirección, refresh automático en 401 | — |
| **Proxy Nginx** (este repo) | Solo variables en `.env`: `API_UPSTREAM`, `AUTH_COOKIE_NAME`, rutas `AUTH_*` | Sí |
| **API – callback SSO** | Guardar el JWT en cookie HttpOnly y redirigir a `returnTo` en vez de devolverlo en JSON/URL | **Sí** |
| **API – endpoints de sesión** | Exponer `GET /auth/me` y `POST /auth/logout` (y opcional `POST /auth/refresh`) | **Sí** (`refresh` opcional) |
| **API – URL pública** | Construir `redirect_uri` con la URL del **frontend** (`https://web/api/auth/callback`) | **Sí** |
| **API – Express** | `trust proxy` para respetar `X-Forwarded-Proto/Host` | Recomendado |
| **API – JwtStrategy** | Nada (el proxy envía Bearer). Opcional: aceptar también la cookie | No |
| **API – CORS** | Ya no se necesita (mismo origen). Deshabilitar o limitar | Recomendado |
| **IdP (Entra ID / Keycloak / ADFS…)** | Registrar redirect URI `https://<frontend>/api/auth/callback` y la URL post-logout | **Sí** |
| **Red / Infra** | La API solo debe ser accesible desde el proxy (firewall / red interna); TLS en el frontend | Recomendado |

## Contrato que espera el frontend

| Ruta (vista por la API) | Método | Comportamiento esperado |
|---|---|---|
| `/auth/login?returnTo=/ruta` | GET | `302` al IdP. Guardar `returnTo` (en `state` o cookie temporal) |
| `/auth/callback` | GET o POST | Valida respuesta del IdP, emite JWT, `Set-Cookie: access_token=…; HttpOnly; Secure; SameSite=Lax; Path=/` y `302` a `returnTo` |
| `/auth/me` | GET | `200 { name/nombre/email/... }` con Bearer válido; `401` si no |
| `/auth/refresh` | POST | Opcional. Renueva la cookie `access_token`; `401` si no se puede |
| `/auth/logout` | POST | Borra cookies. Opcional: `200 { "logoutUrl": "https://idp/.../logout?..." }` para single logout |
| Recursos (`/libros`, …) | CRUD | Igual que hoy, protegidos con el guard JWT |

Si tus rutas tienen otros nombres, no toques la API: cambia `AUTH_LOGIN_PATH`, `AUTH_ME_PATH`, etc. en `.env`.

## Código de referencia (NestJS)

> Adáptalo a tu estrategia SSO actual (passport-azure-ad, openid-client, passport-saml, etc.).
> Lo importante es **dónde** queda el token, no cómo se obtiene.

### 1. `main.ts`

```ts
const app = await NestFactory.create<NestExpressApplication>(AppModule);
app.set('trust proxy', 1);                 // respeta X-Forwarded-* del proxy
app.use(cookieParser());                   // npm i cookie-parser (para leer refresh/state)
// app.enableCors(...)  -> ya no es necesario: el navegador habla solo con el proxy
app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
```

### 2. Controlador de autenticación

```ts
const COOKIE = process.env.AUTH_COOKIE_NAME ?? 'access_token';
const PUBLIC_URL = process.env.PUBLIC_URL!;   // https://biblioteca.midominio.com  (URL del FRONTEND)
const cookieOpts = { httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/' };

// Solo rutas internas: evita open redirect
const safeReturn = (r?: string) => (r && r.startsWith('/') && !r.startsWith('//') ? r : '/');

@Controller('auth')
export class AuthController {
  constructor(private readonly jwt: JwtService, private readonly sso: SsoService) {}

  @Get('login')
  login(@Query('returnTo') returnTo: string, @Res() res: Response) {
    const state = this.sso.createState(safeReturn(returnTo));          // firmado / con nonce
    const redirectUri = `${PUBLIC_URL}/api/auth/callback`;             // <- URL del frontend
    return res.redirect(this.sso.authorizeUrl({ state, redirectUri }));
  }

  // GET (query) o POST (form_post), según tu IdP
  @All('callback')
  async callback(@Req() req: Request, @Res() res: Response) {
    const { user, returnTo } = await this.sso.handleCallback(req, `${PUBLIC_URL}/api/auth/callback`);
    const token = this.jwt.sign({ sub: user.id, name: user.name, email: user.email, roles: user.roles });
    res.cookie(COOKIE, token, { ...cookieOpts, maxAge: 15 * 60 * 1000 });
    // Opcional: refresh token de larga duración, solo para /auth/refresh
    // res.cookie('refresh_token', refresh, { ...cookieOpts, path: '/auth/refresh', maxAge: 8 * 3600e3 });
    return res.redirect(safeReturn(returnTo));          // ANTES: res.json({ access_token }) o ?token=...
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@Req() req) { return req.user; }

  @Post('logout')
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(COOKIE, cookieOpts);
    res.clearCookie('refresh_token', { ...cookieOpts, path: '/auth/refresh' });
    return { logoutUrl: this.sso.endSessionUrl(`${PUBLIC_URL}/`) };   // o {} si no hay single logout
  }
}
```

### 3. `JwtStrategy` — sin cambios obligatorios

El proxy ya envía `Authorization: Bearer`. Si además quieres que la API funcione sin proxy (por ejemplo, para pruebas directas), acepta ambos orígenes:

```ts
super({
  jwtFromRequest: ExtractJwt.fromExtractors([
    ExtractJwt.fromAuthHeaderAsBearerToken(),
    (req: Request) => req?.cookies?.[process.env.AUTH_COOKIE_NAME ?? 'access_token'] ?? null,
  ]),
  secretOrKey: process.env.JWT_SECRET,   // o JWKS si validas tokens del IdP
});
```

### 4. Variables nuevas en la API

| Variable | Ejemplo | Uso |
|---|---|---|
| `PUBLIC_URL` | `https://biblioteca.midominio.com` | Construir `redirect_uri` y URL post-logout |
| `AUTH_COOKIE_NAME` | `access_token` | Debe coincidir con el `.env` del frontend |

## Notas sobre la cookie

- **Path**: la API puede usar `Path=/`; el proxy la reescribe a `/api/` para que solo viaje en llamadas a la API.
- **Domain**: no hace falta definirlo; el proxy lo ajusta al dominio del frontend.
- **SameSite=Lax**: necesario para que el redirect del IdP deje la sesión activa. `Strict` puede romper el regreso desde el SSO.
- **Secure**: obligatorio en producción (HTTPS). En `localhost` los navegadores lo aceptan.
- **Duración**: access token corto (5–15 min) y refresh opcional; el frontend refresca solo al recibir 401.

## ¿Y si la API hoy devuelve el token en JSON y no puedo modificarla?

Necesitarías un BFF con lógica propia (por ejemplo Node/Express o `oauth2-proxy`) que intercepte esa respuesta y la convierta en cookie. Nginx por sí solo no puede leer el JSON de respuesta para crear la cookie. El cambio en el callback (sección 2) es mucho más simple y es lo recomendado.

## Cuidado con `form_post`

Si el IdP vuelve al callback con un **POST** (response_mode `form_post`, típico de Entra ID y SAML), es un POST entre sitios. Por eso el navegador **no envía cookies `SameSite=Lax`** en esa petición. Si tu API guarda `state`/`nonce` en una cookie temporal, esa cookie debe ser `SameSite=None; Secure`, o el `state` debe viajar firmado en el propio parámetro. La cookie de sesión final sí puede ser `Lax`. El proxy deja pasar el callback sin `X-Requested-With`.
