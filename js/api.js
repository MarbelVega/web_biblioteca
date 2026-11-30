/**
 * Cliente HTTP. Sin tokens en JavaScript:
 *  - credentials: "same-origin" => el navegador envía la cookie HttpOnly de sesión.
 *  - X-Requested-With => cabecera anti-CSRF que la API/proxy puede exigir.
 *  - Ante 401 intenta UNA vez el refresh (si está configurado) y reintenta; si falla,
 *    emite el evento "auth:expired" para que la UI muestre el login.
 */
(function () {
  const LOG_MAX = 200;
  const log = [];
  let refreshing = null; // promesa compartida para no lanzar varios refresh a la vez

  const join = (base, path) => String(base || "").replace(/\/+$/, "") + "/" + String(path || "").replace(/^\/+/, "");

  function normalizeList(p) {
    if (Array.isArray(p)) return p;
    if (p && typeof p === "object") for (const k of ["data", "items", "results", "content", "rows", "records"]) if (Array.isArray(p[k])) return p[k];
    return p == null ? [] : [p];
  }

  function extractError(status, body) {
    if (body && typeof body === "object") {
      const msg = Array.isArray(body.message) ? body.message.join(" · ") : body.message;
      return `${status} ${body.error || ""} ${msg || ""}`.replace(/\s+/g, " ").trim();
    }
    return `${status} ${typeof body === "string" ? body.slice(0, 200) : ""}`.trim();
  }

  class HttpError extends Error { constructor(msg, status) { super(msg); this.status = status; } }

  async function raw(cfg, method, path, body) {
    const url = join(cfg.apiBase, path);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), cfg.timeoutMs || 10000);
    const headers = { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const entry = { time: new Date().toISOString(), method, url, status: null, ms: 0, error: null };
    const t0 = performance.now();
    try {
      const res = await fetch(url, {
        method, headers, signal: ctrl.signal, credentials: "same-origin", redirect: "manual",
        body: body !== undefined ? JSON.stringify(body) : undefined
      });
      // redirect:"manual" => una redirección a SSO llega como opaqueredirect (sesión vencida)
      if (res.type === "opaqueredirect") { entry.status = 401; entry.error = "Redirección a SSO (sesión requerida)"; throw new HttpError(entry.error, 401); }
      entry.status = res.status;
      const text = await res.text();
      let data = text;
      try { data = text ? JSON.parse(text) : null; } catch (_) {}
      if (!res.ok) { entry.error = extractError(res.status, data); throw new HttpError(entry.error, res.status); }
      return data;
    } catch (e) {
      if (e instanceof HttpError) throw e;
      entry.error = e.name === "AbortError" ? `Timeout (${cfg.timeoutMs} ms)` : "Error de red: " + e.message;
      throw new HttpError(entry.error, 0);
    } finally {
      clearTimeout(timer);
      entry.ms = Math.round(performance.now() - t0);
      log.unshift(entry); if (log.length > LOG_MAX) log.pop();
    }
  }

  async function tryRefresh(cfg) {
    if (!cfg.auth.refreshPath) return false;
    refreshing = refreshing || raw(cfg, "POST", cfg.auth.refreshPath).then(() => true, () => false).finally(() => setTimeout(() => (refreshing = null), 0));
    return refreshing;
  }

  async function request(cfg, method, path, body) {
    try { return await raw(cfg, method, path, body); }
    catch (e) {
      if (e.status !== 401) throw e;
      if (await tryRefresh(cfg)) return raw(cfg, method, path, body).catch((e2) => { if (e2.status === 401) expired(); throw e2; });
      expired(); throw e;
    }
  }
  const expired = () => window.dispatchEvent(new CustomEvent("auth:expired"));

  window.Api = {
    log, join, normalizeList, raw, HttpError,
    list:   (cfg, r)           => request(cfg, "GET", r.path).then(normalizeList),
    create: (cfg, r, d)        => request(cfg, "POST", r.path, d),
    update: (cfg, r, id, d)    => request(cfg, cfg.updateMethod || "PATCH", `${r.path}/${encodeURIComponent(id)}`, d),
    remove: (cfg, r, id)       => request(cfg, "DELETE", `${r.path}/${encodeURIComponent(id)}`)
  };
})();
