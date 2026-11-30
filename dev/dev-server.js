/**
 * Servidor de DESARROLLO (Node puro, sin dependencias) que replica docker/nginx.conf.template:
 *   - sirve el frontend estático
 *   - genera /js/env.js desde variables de entorno
 *   - proxy /api/* -> API_UPSTREAM con cookie HttpOnly -> Authorization: Bearer
 *   - reescribe Set-Cookie (Domain/Path/flags) y Location
 *   - control anti-CSRF (X-Requested-With en escrituras, salvo callback SSO)
 *
 * Uso:  API_UPSTREAM=http://localhost:3000 node dev/dev-server.js   -> http://localhost:8080
 * No usar en producción: para eso está la imagen Nginx.
 */
const http = require("http"), https = require("https"), fs = require("fs"), path = require("path");

const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.env.PORT || 8080);
const UPSTREAM = new URL(process.env.API_UPSTREAM || "http://localhost:3000");
const COOKIE = process.env.AUTH_COOKIE_NAME || "access_token";
const CALLBACK = process.env.AUTH_CALLBACK_PATH || "/auth/callback";
const ENV_KEYS = ["AUTH_LOGIN_PATH", "AUTH_LOGOUT_PATH", "AUTH_LOGOUT_METHOD", "AUTH_ME_PATH", "AUTH_REFRESH_PATH", "AUTH_RETURN_PARAM", "AUTH_AUTO_REDIRECT", "UPDATE_METHOD"];
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };
const SEC = { "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "strict-origin-when-cross-origin" };

const parseCookies = (h = "") => Object.fromEntries(h.split(";").map((c) => c.trim().split("=")).filter((p) => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join("="))]));

function rewriteSetCookie(c) {
  let parts = c.split(";").map((s) => s.trim()).filter((p) => !/^domain=/i.test(p));   // dominio = frontend
  parts = parts.map((p) => /^path=/i.test(p) ? "Path=/api" + (p.slice(5).replace(/^\/?/, "/")) : p);
  if (!parts.some((p) => /^path=/i.test(p))) parts.push("Path=/api/");
  if (!parts.some((p) => /^httponly$/i.test(p))) parts.push("HttpOnly");
  if (!parts.some((p) => /^samesite=/i.test(p))) parts.push("SameSite=Lax");
  return parts.join("; ");
}

function proxy(req, res) {
  const isWrite = /^(POST|PUT|PATCH|DELETE)$/.test(req.method);
  const urlPath = req.url.replace(/^\/api/, "") || "/";
  if (isWrite && !req.headers["x-requested-with"] && urlPath.split("?")[0] !== CALLBACK) {
    res.writeHead(403, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ statusCode: 403, error: "Forbidden", message: "CSRF: falta X-Requested-With" }));
  }
  const headers = { ...req.headers, host: UPSTREAM.host, "x-forwarded-host": req.headers.host, "x-forwarded-proto": "http", "x-forwarded-prefix": "/api" };
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) headers.authorization = "Bearer " + token;   // <- clave: el navegador nunca ve el token

  const basePath = UPSTREAM.pathname.replace(/\/$/, "");
  const lib = UPSTREAM.protocol === "https:" ? https : http;
  const up = lib.request({ protocol: UPSTREAM.protocol, hostname: UPSTREAM.hostname, port: UPSTREAM.port, method: req.method, path: basePath + urlPath, headers }, (ur) => {
    const h = { ...ur.headers, "cache-control": "no-store" };
    if (h["set-cookie"]) h["set-cookie"] = h["set-cookie"].map(rewriteSetCookie);
    if (h.location && h.location.startsWith(UPSTREAM.origin + basePath)) h.location = "/api" + h.location.slice((UPSTREAM.origin + basePath).length);
    res.writeHead(ur.statusCode, h); ur.pipe(res);
  });
  up.on("error", (e) => { res.writeHead(502, { "Content-Type": "application/json" }); res.end(JSON.stringify({ statusCode: 502, error: "Bad Gateway", message: e.message })); });
  req.pipe(up);
}

function serveStatic(req, res) {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p === "/healthz") { res.writeHead(200); return res.end("ok\n"); }
  if (p === "/js/env.js") {
    const env = { API_BASE_PATH: "/api" };
    for (const k of ENV_KEYS) if (process.env[k] !== undefined) env[k] = process.env[k];
    res.writeHead(200, { "Content-Type": MIME[".js"], "Cache-Control": "no-store", ...SEC });
    return res.end("window.ENV = " + JSON.stringify(env).replace(/</g, "\\u003c") + ";\n");
  }
  let file = path.join(ROOT, path.normalize(p));
  if (!file.startsWith(ROOT) || /[\\/](\.|mock|dev|docker|scripts|docs)/.test(file.slice(ROOT.length))) file = path.join(ROOT, "index.html");
  fs.stat(file, (err, st) => {
    if (err || st.isDirectory()) file = path.join(ROOT, "index.html");
    fs.readFile(file, (e, data) => {
      if (e) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", ...SEC }); res.end(data);
    });
  });
}

http.createServer((req, res) => (req.url === "/api" || req.url.startsWith("/api/") ? proxy(req, res) : serveStatic(req, res)))
  .listen(PORT, () => console.log(`Frontend+proxy en http://localhost:${PORT}  ->  ${UPSTREAM.href}`));
