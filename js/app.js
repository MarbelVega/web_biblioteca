/**
 * Biblioteca Web - SPA en JavaScript puro.
 * Rutas: #/dashboard, #/r/<key>, #/settings, #/logs
 * Todo dato de la API se renderiza con textContent (anti-XSS).
 */
(function () {
  "use strict";
  const STORAGE_KEY = "biblioteca-web.resources.v2"; // solo recursos; nada sensible
  const $ = (s) => document.querySelector(s);
  const view = $("#view");

  function el(tag, attrs = {}, ...children) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") n.className = v;
      else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat()) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return n;
  }
  function toast(msg, isError = false) {
    const t = $("#toast"); t.textContent = msg; t.className = "toast show" + (isError ? " error" : "");
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.className = "toast"), 3500);
  }

  // ---------- Configuración ----------
  function loadConfig() {
    const cfg = structuredClone(window.DEFAULT_CONFIG);
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (saved && Array.isArray(saved.resources)) cfg.resources = saved.resources;
      if (saved && ["PATCH", "PUT"].includes(saved.updateMethod)) cfg.updateMethod = saved.updateMethod;
    } catch (_) {}
    return cfg;
  }
  let cfg = loadConfig();
  const resourceByKey = (k) => cfg.resources.find((r) => r.key === k);

  // ---------- Sesión ----------
  let currentUser = null;
  function showLogin(msg) {
    currentUser = null;
    $("#appShell").classList.add("hidden");
    $("#logoutBtn").classList.add("hidden");
    $("#loginScreen").classList.remove("hidden");
    $("#loginError").textContent = msg || "";
    $("#statusDot").className = "dot fail"; $("#statusText").textContent = "Sin sesión";
    if (cfg.auth.autoRedirect && !msg) Auth.login(cfg);
  }
  function showApp(user) {
    currentUser = user;
    $("#loginScreen").classList.add("hidden");
    $("#appShell").classList.remove("hidden");
    $("#logoutBtn").classList.remove("hidden");
    $("#statusDot").className = "dot ok"; $("#statusText").textContent = Auth.displayName(user);
    renderNav(); router();
  }
  async function boot() {
    try {
      const user = await Auth.me(cfg);
      user ? showApp(user) : showLogin();
    } catch (e) {
      showLogin("No se pudo contactar con la API: " + e.message);
    }
  }
  $("#loginBtn").addEventListener("click", () => Auth.login(cfg));
  $("#logoutBtn").addEventListener("click", () => Auth.logout(cfg));
  window.addEventListener("auth:expired", () => { if (currentUser) { toast("La sesión expiró. Vuelve a iniciar sesión.", true); showLogin("Tu sesión expiró."); } });

  // ---------- Campos ----------
  const DATE_RE = /^\d{4}-\d{2}-\d{2}(T.*)?$/;
  function inferType(v) {
    if (typeof v === "number") return "number";
    if (typeof v === "boolean") return "boolean";
    if (v && typeof v === "object") return "json";
    if (typeof v === "string" && DATE_RE.test(v)) return "date";
    if (typeof v === "string" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return "email";
    return "text";
  }
  function fieldsFor(r, rows) {
    if (r.fields && r.fields.length) return r.fields;
    const s = rows && rows.find((x) => x && typeof x === "object");
    if (!s) return r._inferred || [];
    return (r._inferred = Object.keys(s).map((name) => ({ name, type: inferType(s[name]) })));
  }
  const display = (v) => (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

  // ---------- Navegación ----------
  function renderNav() {
    $("#resourceLinks").replaceChildren(...cfg.resources.map((r) =>
      el("a", { href: `#/r/${r.key}`, "data-route": `r/${r.key}` }, `${r.icon || "📄"} ${r.label || r.key}`)));
  }
  function router() {
    if (!currentUser) return;
    const route = location.hash.replace(/^#\/?/, "") || "dashboard";
    document.querySelectorAll(".sidebar a").forEach((a) => a.classList.toggle("active", a.dataset.route === route));
    if (route === "dashboard") return renderDashboard();
    if (route === "settings") return renderSettings();
    if (route === "logs") return renderLogs();
    if (route.startsWith("r/") && resourceByKey(route.slice(2))) return renderResource(resourceByKey(route.slice(2)));
    view.replaceChildren(el("div", { class: "empty" }, "Ruta no encontrada."));
  }
  window.addEventListener("hashchange", router);

  // ---------- Dashboard ----------
  async function renderDashboard() {
    const cards = el("div", { class: "cards" });
    view.replaceChildren(el("h1", {}, "Dashboard"), el("p", {}, "Bienvenido, ", el("strong", {}, Auth.displayName(currentUser))), cards);
    await Promise.all(cfg.resources.map(async (r) => {
      const card = el("a", { class: "card card-link", href: `#/r/${r.key}` }, el("div", { class: "num" }, "…"), el("div", { class: "lbl" }, `${r.icon || ""} ${r.label}`));
      cards.append(card);
      try { card.querySelector(".num").textContent = (await Api.list(cfg, r)).length; }
      catch (e) { card.classList.add("err"); card.querySelector(".num").textContent = e.message; }
    }));
  }

  // ---------- CRUD ----------
  async function renderResource(r) {
    let rows = [], sortKey = null, sortAsc = true, filter = "";
    const box = el("div", {}, el("div", { class: "empty" }, "Cargando…"));
    const search = el("input", { type: "search", placeholder: "Filtrar…", "aria-label": "Filtrar registros" });
    search.addEventListener("input", () => { filter = search.value.toLowerCase(); draw(); });
    view.replaceChildren(el("h1", {}, `${r.icon || ""} ${r.label}`),
      el("div", { class: "toolbar" },
        el("button", { class: "btn", type: "button", onclick: () => openForm(r, null, fieldsFor(r, rows), load) }, "➕ Nuevo"),
        el("button", { class: "btn secondary", type: "button", onclick: () => load() }, "↻ Refrescar"),
        search, el("code", {}, "GET " + Api.join(cfg.apiBase, r.path))),
      box);

    async function load() {
      try { rows = await Api.list(cfg, r); draw(); }
      catch (e) { box.replaceChildren(el("div", { class: "empty" }, el("p", { class: "error" }, e.message), el("p", {}, "Revisa la ruta del recurso en ⚙️ y la 🧾 Bitácora HTTP."))); }
    }
    function draw() {
      const fields = fieldsFor(r, rows);
      let data = rows.filter((x) => !filter || JSON.stringify(x).toLowerCase().includes(filter));
      if (sortKey) data = [...data].sort((a, b) => {
        const x = a[sortKey], y = b[sortKey];
        const c = typeof x === "number" && typeof y === "number" ? x - y : display(x).localeCompare(display(y), "es", { numeric: true });
        return sortAsc ? c : -c;
      });
      if (!data.length) return box.replaceChildren(el("div", { class: "empty" }, rows.length ? "Sin coincidencias." : "No hay registros."));
      const head = el("tr", {}, fields.map((f) => el("th", { scope: "col", onclick: () => { sortAsc = sortKey === f.name ? !sortAsc : true; sortKey = f.name; draw(); } },
        f.name + (sortKey === f.name ? (sortAsc ? " ▲" : " ▼") : ""))), el("th", {}, "Acciones"));
      const body = data.map((row) => el("tr", {},
        fields.map((f) => el("td", { class: f.type === "json" ? "json" : "" }, display(row[f.name]))),
        el("td", { class: "actions" },
          el("button", { class: "btn sm secondary", type: "button", "aria-label": "Editar", onclick: () => openForm(r, row, fields, load) }, "✏️"), " ",
          el("button", { class: "btn sm danger", type: "button", "aria-label": "Eliminar", onclick: () => removeRow(r, row, load) }, "🗑️"))));
      box.replaceChildren(el("table", {}, el("thead", {}, head), el("tbody", {}, body)), el("p", { class: "lbl" }, `${data.length} de ${rows.length} registros`));
    }
    load();
  }
  async function removeRow(r, row, after) {
    const id = row[r.idField];
    if (id == null) return toast(`El registro no tiene el campo "${r.idField}". Ajusta idField en ⚙️.`, true);
    if (!confirm(`¿Eliminar ${r.label} con ${r.idField}=${id}?`)) return;
    try { await Api.remove(cfg, r, id); toast("Registro eliminado"); after(); } catch (e) { toast(e.message, true); }
  }

  // ---------- Formulario ----------
  const dlg = $("#formDialog"), form = $("#recordForm"), fieldsBox = $("#formFields");
  const jsonMode = $("#jsonMode"), jsonEditor = $("#jsonEditor"), formError = $("#formError");
  let ctx = null;
  const SKIP = ["createdAt", "updatedAt", "deletedAt"];
  function openForm(r, row, fields, after) {
    ctx = { r, row, fields, after }; formError.textContent = "";
    $("#formTitle").textContent = (row ? "Editar " : "Nuevo ") + r.label;
    const editable = fields.filter((f) => !(f.name === r.idField && !row) && !SKIP.includes(f.name));
    fieldsBox.replaceChildren(...editable.map((f) => {
      const v = row ? row[f.name] : undefined; let input;
      if (f.type === "boolean") input = el("input", { type: "checkbox", name: f.name, checked: !!v });
      else if (f.type === "json") input = el("textarea", { name: f.name, rows: 3 }, v == null ? "" : JSON.stringify(v, null, 2));
      else {
        input = el("input", { type: ["number", "date", "email"].includes(f.type) ? f.type : "text", name: f.name, step: f.type === "number" ? "any" : null, required: f.required || null });
        input.value = v == null ? "" : f.type === "date" ? String(v).slice(0, 10) : String(v);
      }
      if (row && f.name === r.idField) input.disabled = true;
      return el("label", {}, f.name + (f.required ? " *" : ""), input);
    }));
    jsonMode.checked = !editable.length;
    const base = row ? { ...row } : Object.fromEntries(fields.map((f) => [f.name, f.type === "number" ? 0 : f.type === "boolean" ? false : f.type === "json" ? null : ""]));
    delete base[r.idField]; SKIP.forEach((k) => delete base[k]);
    jsonEditor.value = JSON.stringify(base, null, 2);
    sync(); dlg.showModal();
  }
  function sync() { fieldsBox.classList.toggle("hidden", jsonMode.checked); jsonEditor.classList.toggle("hidden", !jsonMode.checked); }
  jsonMode.addEventListener("change", sync);
  $("#cancelBtn").addEventListener("click", () => dlg.close());
  function collect() {
    if (jsonMode.checked) { try { return JSON.parse(jsonEditor.value || "{}"); } catch (e) { throw new Error("JSON inválido: " + e.message); } }
    const out = {};
    for (const f of ctx.fields) {
      const i = form.elements[f.name]; if (!i || i.disabled) continue;
      if (f.type === "boolean") out[f.name] = i.checked;
      else if (f.type === "number") { if (i.value !== "") out[f.name] = Number(i.value); }
      else if (f.type === "json") { if (i.value.trim()) { try { out[f.name] = JSON.parse(i.value); } catch (_) { throw new Error(`Campo ${f.name}: JSON inválido`); } } }
      else if (i.value !== "") out[f.name] = i.value;
    }
    return out;
  }
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault(); formError.textContent = "";
    let data; try { data = collect(); } catch (e) { formError.textContent = e.message; return; }
    const btn = $("#saveBtn"); btn.disabled = true;
    try {
      ctx.row ? await Api.update(cfg, ctx.r, ctx.row[ctx.r.idField], data) : await Api.create(cfg, ctx.r, data);
      dlg.close(); toast(ctx.row ? "Registro actualizado" : "Registro creado"); ctx.after();
    } catch (e) { formError.textContent = e.message; } finally { btn.disabled = false; }
  });

  // ---------- Configuración (solo recursos; la autenticación NO se configura aquí) ----------
  function renderSettings() {
    const method = el("select", {}, ["PATCH", "PUT"].map((m) => el("option", { value: m, selected: cfg.updateMethod === m }, m)));
    const res = el("textarea", { rows: 16, spellcheck: "false" }, JSON.stringify(cfg.resources.map(({ _inferred, ...x }) => x), null, 2));
    const err = el("p", { class: "error", role: "alert" });
    const save = () => {
      err.textContent = "";
      try {
        const resources = JSON.parse(res.value);
        if (!Array.isArray(resources) || !resources.every((x) => x.key && typeof x.path === "string" && x.path.startsWith("/") && !x.path.startsWith("//")))
          throw new Error("Cada recurso requiere 'key' y un 'path' relativo que empiece con '/'.");
        resources.forEach((x) => { x.idField = x.idField || "id"; x.label = x.label || x.key; x.fields = x.fields || []; });
        cfg.resources = resources; cfg.updateMethod = method.value;
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ resources, updateMethod: method.value }));
        renderNav(); toast("Configuración guardada");
      } catch (e) { err.textContent = e.message; }
    };
    const a = cfg.auth;
    view.replaceChildren(el("h1", {}, "⚙️ Configuración"),
      el("h2", {}, "Conexión y sesión (solo lectura)"),
      el("dl", { class: "kv" },
        el("dt", {}, "Proxy API"), el("dd", {}, el("code", {}, cfg.apiBase + "/*")),
        el("dt", {}, "Login SSO"), el("dd", {}, el("code", {}, Api.join(cfg.apiBase, a.loginPath))),
        el("dt", {}, "Usuario actual"), el("dd", {}, el("code", {}, Auth.displayName(currentUser))),
        el("dt", {}, "Refresh"), el("dd", {}, el("code", {}, a.refreshPath ? Api.join(cfg.apiBase, a.refreshPath) : "deshabilitado")),
        el("dt", {}, "Logout"), el("dd", {}, el("code", {}, `${a.logoutMethod} ${Api.join(cfg.apiBase, a.logoutPath)}`))),
      el("p", { class: "lbl" }, "Estos valores se definen con variables de entorno del contenedor (.env). El token nunca pasa por el navegador."),
      el("h2", {}, "Recursos"),
      el("div", { class: "settings" },
        el("label", {}, "Método de actualización", method),
        el("label", {}, "Recursos (JSON): path relativo al proxy, idField y fields opcionales", res), err,
        el("div", { class: "toolbar" },
          el("button", { class: "btn", type: "button", onclick: save }, "💾 Guardar"),
          el("button", { class: "btn danger", type: "button", onclick: () => { if (confirm("¿Restaurar recursos por defecto?")) { localStorage.removeItem(STORAGE_KEY); cfg = loadConfig(); renderNav(); renderSettings(); } } }, "↺ Restaurar"))));
  }

  // ---------- Bitácora ----------
  function renderLogs() {
    const rows = Api.log.map((l) => el("tr", { class: "log" }, el("td", {}, l.time.slice(11, 19)), el("td", {}, l.method), el("td", {}, l.url),
      el("td", {}, el("span", { class: "badge " + (l.error ? "fail" : l.status ? "ok" : "m") }, l.status ?? "—")), el("td", {}, l.ms + " ms"), el("td", {}, l.error || "")));
    view.replaceChildren(el("h1", {}, "🧾 Bitácora HTTP"), el("p", { class: "lbl" }, "Últimas 200 llamadas de esta sesión, solo en memoria. No se registran cuerpos ni cabeceras."),
      el("button", { class: "btn secondary", type: "button", onclick: renderLogs }, "↻ Actualizar"), el("br"), el("br"),
      rows.length ? el("table", {}, el("thead", {}, el("tr", {}, ["Hora", "Método", "URL", "Estado", "Tiempo", "Error"].map((h) => el("th", {}, h)))), el("tbody", {}, rows)) : el("div", { class: "empty" }, "Aún no hay llamadas."));
  }

  boot();
})();
