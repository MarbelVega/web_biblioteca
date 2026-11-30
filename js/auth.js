/**
 * Sesión SSO gestionada por la API. El frontend solo:
 *  1) consulta GET {apiBase}{mePath} para saber si hay sesión (cookie HttpOnly);
 *  2) si no hay, redirige el NAVEGADOR a {apiBase}{loginPath}?returnTo=<ruta actual>;
 *  3) para salir llama a {apiBase}{logoutPath}.
 * Nunca lee, guarda ni envía tokens: eso lo hacen la cookie y el proxy.
 */
(function () {
  function displayName(u) {
    if (!u || typeof u !== "object") return "Usuario";
    const x = u.user || u.data || u;
    return x.name || x.nombre || x.displayName || x.preferred_username || x.username || x.email || x.upn || x.sub || "Usuario";
  }

  // Solo se permite volver a rutas internas (evita open redirect)
  function safeReturnTo() {
    const p = location.pathname + location.search + location.hash;
    return p.startsWith("/") && !p.startsWith("//") ? p : "/";
  }

  window.Auth = {
    async me(cfg) {
      try { return await Api.raw(cfg, "GET", cfg.auth.mePath); }
      catch (e) {
        if (e.status === 401 && cfg.auth.refreshPath) {
          try { await Api.raw(cfg, "POST", cfg.auth.refreshPath); return await Api.raw(cfg, "GET", cfg.auth.mePath); } catch (_) {}
        }
        if (e.status === 401 || e.status === 403) return null;
        throw e; // error de red / 5xx: no es "sin sesión"
      }
    },
    login(cfg) {
      const url = Api.join(cfg.apiBase, cfg.auth.loginPath);
      const sep = url.includes("?") ? "&" : "?";
      location.assign(`${url}${sep}${encodeURIComponent(cfg.auth.returnToParam)}=${encodeURIComponent(safeReturnTo())}`);
    },
    async logout(cfg) {
      const url = Api.join(cfg.apiBase, cfg.auth.logoutPath);
      if (String(cfg.auth.logoutMethod).toUpperCase() === "GET") { location.assign(url); return; }
      let res = null;
      try { res = await Api.raw(cfg, "POST", cfg.auth.logoutPath); } catch (_) {}
      // Si la API devuelve la URL de cierre de sesión del IdP (single logout), se sigue
      const next = res && (res.logoutUrl || res.redirectUrl || res.endSessionUrl);
      location.assign(typeof next === "string" && /^(https:\/\/|\/(?!\/))/.test(next) ? next : "/");
    },
    displayName
  };
})();
