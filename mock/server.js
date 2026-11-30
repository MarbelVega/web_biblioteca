/**
 * Mock de api_biblioteca con SSO + JWT simulados (Node puro). SOLO PARA PRUEBAS.
 * Reproduce el contrato que el frontend/proxy espera de la API real:
 *   GET  /auth/login?returnTo=/ruta   -> 302 a la "pantalla del IdP"
 *   GET  /auth/idp                    -> pantalla de login simulada (IdP)
 *   POST /auth/callback               -> (form_post del IdP) fija cookies HttpOnly y 302 a returnTo
 *   GET  /auth/me                     -> usuario (requiere Authorization: Bearer)
 *   POST /auth/refresh                -> renueva access_token usando la cookie refresh_token
 *   POST /auth/logout                 -> borra cookies
 *   CRUD /libros /autores /categorias /usuarios /prestamos (requieren Bearer)
 * IMPORTANTE: los recursos SOLO aceptan la cabecera Authorization (no leen cookies)
 * para demostrar que el proxy traduce la cookie a Bearer.
 */
const http = require("http"), crypto = require("crypto");
const PORT = Number(process.env.PORT || 3000);
const TTL = Number(process.env.TOKEN_TTL || 900);          // segundos
const SECRET = crypto.randomBytes(32);
const COOKIE = process.env.AUTH_COOKIE_NAME || "access_token";

const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const sign = (d) => crypto.createHmac("sha256", SECRET).update(d).digest("base64url");
function jwt(payload) { const h = b64u({ alg: "HS256", typ: "JWT" }), p = b64u({ ...payload, iat: Math.floor(Date.now() / 1000) }); return `${h}.${p}.${sign(h + "." + p)}`; }
function verify(t) {
  const [h, p, s] = String(t || "").split(".");
  if (!s || sign(h + "." + p) !== s) return null;
  const c = JSON.parse(Buffer.from(p, "base64url")); return c.exp > Date.now() / 1000 ? c : null;
}
const cookies = (h = "") => Object.fromEntries(h.split(";").map((c) => c.trim().split("=")).filter((x) => x[0]).map(([k, ...v]) => [k, v.join("=")]));
const safeReturn = (r) => (typeof r === "string" && r.startsWith("/") && !r.startsWith("//") ? r : "/");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const db = {
  autores:    [{ id: 1, nombre: "Gabriel García Márquez", nacionalidad: "Colombiana" }, { id: 2, nombre: "Isabel Allende", nacionalidad: "Chilena" }],
  categorias: [{ id: 1, nombre: "Novela" }, { id: 2, nombre: "Ensayo" }],
  libros:     [{ id: 1, titulo: "Cien años de soledad", isbn: "9780307474728", anio: 1967, autorId: 1, categoriaId: 1, stock: 3 },
               { id: 2, titulo: "La casa de los espíritus", isbn: "9788401242267", anio: 1982, autorId: 2, categoriaId: 1, stock: 2 }],
  usuarios:   [{ id: 1, nombre: "Ana Quispe", email: "ana@example.com", activo: true }],
  prestamos:  [{ id: 1, libroId: 1, usuarioId: 1, fechaPrestamo: "2026-11-20", fechaDevolucion: "2026-11-27", estado: "ACTIVO" }]
};
const seq = Object.fromEntries(Object.keys(db).map((k) => [k, db[k].length + 1]));

function send(res, status, body, extra = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...extra });
  res.end(body === undefined ? "" : JSON.stringify(body));
}
// URL pública que ve el navegador (detrás del proxy)
const pub = (req, p) => (req.headers["x-forwarded-prefix"] || "") + p;

function issue(user) {
  const now = Math.floor(Date.now() / 1000);
  return [
    `${COOKIE}=${jwt({ sub: user.sub, name: user.name, email: user.email, exp: now + TTL })}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${TTL}`,
    `refresh_token=${jwt({ sub: user.sub, name: user.name, email: user.email, typ: "refresh", exp: now + 8 * 3600 })}; Path=/auth/refresh; HttpOnly; SameSite=Lax; Max-Age=28800`
  ];
}

http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const p = url.pathname.replace(/\/+$/, "") || "/";
  let raw = "";
  req.on("data", (c) => { raw += c; if (raw.length > 1e6) req.destroy(); });
  req.on("end", () => {
    // ---------- SSO ----------
    if (p === "/auth/login" && req.method === "GET") {
      const rt = safeReturn(url.searchParams.get("returnTo"));
      res.writeHead(302, { Location: pub(req, "/auth/idp?returnTo=" + encodeURIComponent(rt)) }); return res.end();
    }
    if (p === "/auth/idp" && req.method === "GET") {
      const rt = safeReturn(url.searchParams.get("returnTo"));
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(`<!doctype html><meta charset="utf-8"><title>Mock IdP</title><body style="font-family:sans-serif;max-width:360px;margin:4rem auto">
<h2>🔐 Mock IdP (SSO simulado)</h2><form method="post" action="${esc(pub(req, "/auth/callback"))}">
<input type="hidden" name="state" value="${esc(rt)}"><label>Usuario<br><input name="user" value="cvega" required></label><br><br>
<button type="submit" id="idpLogin">Autenticar</button></form></body>`);
    }
    if (p === "/auth/callback" && req.method === "POST") {
      const form = new URLSearchParams(raw);
      const u = (form.get("user") || "usuario").replace(/[^\w.-]/g, "").slice(0, 32) || "usuario";
      res.writeHead(302, { Location: safeReturn(form.get("state")), "Set-Cookie": issue({ sub: u, name: u.toUpperCase(), email: `${u}@example.com` }) });
      return res.end();
    }
    if (p === "/auth/refresh" && req.method === "POST") {
      const c = verify(cookies(req.headers.cookie).refresh_token);
      if (!c || c.typ !== "refresh") return send(res, 401, { statusCode: 401, error: "Unauthorized", message: "Refresh inválido" });
      return send(res, 200, { ok: true }, { "Set-Cookie": issue(c) });
    }
    if (p === "/auth/logout" && req.method === "POST") {
      return send(res, 200, { ok: true }, { "Set-Cookie": [`${COOKIE}=; Path=/; HttpOnly; Max-Age=0`, "refresh_token=; Path=/auth/refresh; HttpOnly; Max-Age=0"] });
    }

    // ---------- Todo lo demás exige Bearer ----------
    const auth = req.headers.authorization || "";
    const claims = auth.startsWith("Bearer ") ? verify(auth.slice(7)) : null;
    if (!claims) return send(res, 401, { statusCode: 401, error: "Unauthorized", message: "Token ausente o vencido" });

    if (p === "/auth/me") return send(res, 200, { sub: claims.sub, name: claims.name, email: claims.email });
    if (p === "/") return send(res, 200, { status: "ok" });

    const [, name, id] = p.split("/");
    const table = db[name];
    if (!table) return send(res, 404, { statusCode: 404, error: "Not Found", message: `Cannot ${req.method} ${p}` });
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { return send(res, 400, { statusCode: 400, error: "Bad Request", message: "JSON inválido" }); }
    const i = id ? table.findIndex((r) => String(r.id) === id) : -1;
    if (id && i < 0) return send(res, 404, { statusCode: 404, error: "Not Found", message: "No encontrado" });
    switch (req.method) {
      case "GET": return send(res, 200, id ? table[i] : table);
      case "POST": { if (id) break; const it = { ...body, id: seq[name]++ }; table.push(it); return send(res, 201, it); }
      case "PATCH": case "PUT": if (!id) break; table[i] = req.method === "PUT" ? { ...body, id: table[i].id } : { ...table[i], ...body, id: table[i].id }; return send(res, 200, table[i]);
      case "DELETE": if (!id) break; return send(res, 200, table.splice(i, 1)[0]);
    }
    send(res, 405, { statusCode: 405, error: "Method Not Allowed" });
  });
}).listen(PORT, () => console.log(`Mock api_biblioteca (SSO simulado) en http://localhost:${PORT}`));
