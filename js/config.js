/**
 * Configuración del frontend.
 * - El frontend NO conoce tokens ni la BD: solo llama a rutas relativas bajo /api (mismo origen).
 * - El proxy (Nginx en Docker o dev/dev-server.js en local) reenvía /api/* a la API real
 *   y traduce la cookie de sesión HttpOnly a "Authorization: Bearer <jwt>".
 * Prioridad: window.ENV (variables del contenedor) > este archivo. Los recursos pueden
 * ajustarse además desde la pantalla ⚙️ (se guardan en localStorage, sin datos sensibles).
 */
(function () {
  const E = window.ENV || {};
  const pick = (k, d) => (E[k] !== undefined && E[k] !== "" ? E[k] : d);

  window.DEFAULT_CONFIG = {
    apiBase: pick("API_BASE_PATH", "/api"),

    auth: {
      // Rutas de la API (relativas a apiBase). Ajusta a las de tu backend.
      loginPath:   pick("AUTH_LOGIN_PATH",   "/auth/login"),    // inicia SSO (redirección de navegador)
      logoutPath:  pick("AUTH_LOGOUT_PATH",  "/auth/logout"),   // cierra sesión y borra cookie
      logoutMethod: pick("AUTH_LOGOUT_METHOD", "POST"),         // POST (fetch) o GET (redirección)
      mePath:      pick("AUTH_ME_PATH",      "/auth/me"),       // devuelve el usuario autenticado
      refreshPath: pick("AUTH_REFRESH_PATH", "/auth/refresh"),  // "" si la API no soporta refresh
      returnToParam: pick("AUTH_RETURN_PARAM", "returnTo"),     // parámetro para volver tras el login
      autoRedirect: String(pick("AUTH_AUTO_REDIRECT", "false")) === "true"
    },

    updateMethod: pick("UPDATE_METHOD", "PATCH"),
    timeoutMs: Number(pick("TIMEOUT_MS", 10000)),

    // Recursos REST de la API (rutas relativas a apiBase)
    resources: [
      { key: "libros",     label: "Libros",     icon: "📘", path: "/libros",     idField: "id", fields: [] },
      { key: "autores",    label: "Autores",    icon: "✍️", path: "/autores",    idField: "id", fields: [] },
      { key: "categorias", label: "Categorías", icon: "🏷️", path: "/categorias", idField: "id", fields: [] },
      { key: "usuarios",   label: "Usuarios",   icon: "👤", path: "/usuarios",   idField: "id", fields: [] },
      { key: "prestamos",  label: "Préstamos",  icon: "🔄", path: "/prestamos",  idField: "id", fields: [] }
    ]
  };
})();
