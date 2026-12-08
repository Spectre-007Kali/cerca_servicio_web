const API = "/api";
let token = localStorage.getItem("serof_token") || "";
let usuarioActual = JSON.parse(localStorage.getItem("serof_user") || "null");
let adminSecretActual = "";
let adminCacheData = null;
let ubicacionCliente = { lat: null, lng: null };
let filtroEstadoSol = "todas";
let categoriaPublicaActiva = "";
let categoriaPrivadaActiva = "";
let deferredPrompt = null;
let imgCropObj = null;

// Control de cambios sin guardar
let perfilSnapshotInicial = "";
let formCitaModificado = false;
let formReportarModificado = false;

const TEXTOS_LEGALES = {
    privacidad: `
        <h4>Aviso de Privacidad Integral de SEROF</h4>
        <p><strong>1. Responsable del tratamiento de tus datos:</strong> La plataforma digital <strong>SEROF</strong> es responsable del resguardo, uso y protección de los datos personales que proporcionas al crear y utilizar tu cuenta.</p>
        <p><strong>2. Datos personales que recabamos:</strong> Nombre completo, correo electrónico, número telefónico de 10 dígitos (WhatsApp), fotografía de perfil, especialidad u oficio, descripción profesional, historial de solicitudes y referencias de ubicación o coordenadas GPS.</p>
        <p><strong>3. Finalidades del uso de información:</strong> Validar la autenticidad de tu cuenta mediante códigos de verificación de un solo uso, calcular distancias aproximadas de búsqueda, habilitar la comunicación directa entre Cliente y Profesional únicamente mientras exista una solicitud activa, y gestionar reseñas y reportes de seguridad.</p>
        <p><strong>4. Protección técnica y confidencialidad:</strong> Tus contraseñas y respuestas de seguridad se protegen mediante cifrado irreversible. Tus referencias de domicilio y enlaces de ubicación se almacenan cifrados en la base de datos y nunca se muestran en el catálogo público. Al completarse o cancelarse un servicio, los datos de contacto y ubicación vuelven a ocultarse automáticamente.</p>
        <p><strong>5. Tus derechos de acceso, rectificación y cancelación:</strong> En cualquier momento puedes consultar o editar tu información desde el módulo <em>Mi perfil</em>, descargar una copia completa de tus datos en formato JSON o solicitar la eliminación definitiva de tu cuenta y registros asociados.</p>
        <p><strong>6. Transferencia de datos:</strong> SEROF no vende, alquila ni cede tus datos personales a terceros con fines comerciales o publicitarios.</p>
    `,
    terminos: `
        <h4>Términos y Condiciones de Uso de SEROF</h4>
        <p><strong>1. Naturaleza de la plataforma:</strong> <strong>SEROF</strong> actúa exclusivamente como un directorio digital y medio de contacto tecnológico entre personas que requieren un servicio (Clientes) y prestadores independientes (Profesionales).</p>
        <p><strong>2. Alcance y responsabilidad de los servicios:</strong> Los Profesionales registrados prestan sus servicios de manera independiente y no mantienen relación laboral ni de subordinación con SEROF. Cada acuerdo sobre alcance del trabajo, materiales, presupuestos, cobros y garantías se establece directamente entre Cliente y Profesional.</p>
        <p><strong>3. Veracidad de datos y uso adecuado:</strong> Al registrarte te comprometes a proporcionar información real, un número telefónico activo de 10 dígitos de tu titularidad y a mantener un trato respetuoso. Queda prohibida la suplantación de identidad, la publicación de información falsa o el uso de la plataforma para fines distintos a la contratación de servicios lícitos.</p>
        <p><strong>4. Citas, reagendamientos y cancelaciones:</strong> Ambas partes se comprometen a respetar los horarios acordados o notificar con anticipación cualquier reagendamiento o cancelación mediante las herramientas disponibles en la aplicación.</p>
        <p><strong>5. Moderación y suspensión de cuentas:</strong> Con el fin de mantener una comunidad confiable, las cuentas que acumulen múltiples reportes verificados o incumplan estas condiciones podrán ser suspendidas temporal o definitivamente por el equipo de moderación.</p>
        <p><strong>6. Aceptación:</strong> El registro en la plataforma o el ingreso mediante cuenta de Google implica la lectura y aceptación expresa de estos Términos y Condiciones y del Aviso de Privacidad vigente.</p>
    `
};

function $(id) {
    return document.getElementById(id);
}

function escaparHtml(valor) {
    return String(valor ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function escaparAtributoJs(valor) {
    return String(valor ?? "")
        .replace(/\\/g, "\\\\")
        .replace(/'/g, "\\'")
        .replace(/"/g, "&quot;")
        .replace(/\r?\n/g, " ");
}

function sanitizarUrlSegura(url) {
    const u = String(url ?? "").trim();
    if (!u) return "";
    if (u.startsWith("https://")) return u;
    return "";
}

function obtenerFechaHoyLocal() {
    const ahora = new Date();
    const y = ahora.getFullYear();
    const m = String(ahora.getMonth() + 1).padStart(2, "0");
    const d = String(ahora.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

function mostrarToast(mensaje, tipo = "info") {
    const cont = $("toastContainer");
    const div = document.createElement("div");
    div.className = `toast ${tipo}`;
    div.textContent = mensaje;
    cont.appendChild(div);
    setTimeout(() => div.remove(), 4200);
}

function claseTagServicio(servicio = "") {
    const s = servicio.toLowerCase();
    if (s.includes("plom")) return "tag-plomero";
    if (s.includes("electr")) return "tag-electricista";
    if (s.includes("refrig") || s.includes("clima")) return "tag-refrigeracion";
    if (s.includes("comput")) return "tag-computacion";
    if (s.includes("celul")) return "tag-celulares";
    if (s.includes("carpint") || s.includes("cerraj")) return "tag-carpinteria";
    if (s.includes("docen") || s.includes("asesor")) return "tag-docente";
    if (s.includes("limp")) return "tag-limpieza";
    return "";
}

async function apiFetch(ruta, opciones = {}) {
    const headers = { ...(opciones.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (!(opciones.body instanceof FormData) && !headers["Content-Type"]) {
        headers["Content-Type"] = "application/json";
    }
    const res = await fetch(`${API}${ruta}`, { ...opciones, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        if (res.status === 401 && token && !ruta.startsWith("/auth")) {
            cerrarSesionLocal();
        }
        throw new Error(data.error || "Error en la solicitud.");
    }
    return data;
}

function abrirModal(id) {
    $(id).classList.remove("hidden");
}

function cerrarModal(id) {
    $(id).classList.add("hidden");
}

function confirmarAccion(titulo, mensaje) {
    return new Promise((resolve) => {
        $("tituloConfirmar").textContent = titulo;
        $("mensajeConfirmar").textContent = mensaje;
        abrirModal("modalConfirmar");

        const btnOk = $("btnAceptarConfirmar");
        const btnCancel = $("btnCancelarConfirmar");
        const btnX = $("btnCerrarConfirmarX");

        const limpiar = (val) => {
            cerrarModal("modalConfirmar");
            btnOk.onclick = null;
            btnCancel.onclick = null;
            btnX.onclick = null;
            resolve(val);
        };

        btnOk.onclick = () => limpiar(true);
        btnCancel.onclick = () => limpiar(false);
        btnX.onclick = () => limpiar(false);
    });
}

async function intentarCerrarModalConGuardado(modalEl) {
    if (!modalEl || modalEl.dataset.noOutside === "true") return;

    if (modalEl.id === "modalCita" && formCitaModificado) {
        const salir = await confirmarAccion(
            "Cambios sin enviar",
            "Ya escribiste detalles en esta solicitud de cita. ¿Seguro que deseas cerrar sin enviarla?"
        );
        if (!salir) return;
        formCitaModificado = false;
    }

    if (modalEl.id === "modalReportar" && formReportarModificado) {
        const salir = await confirmarAccion(
            "Reporte sin enviar",
            "Tienes un reporte redactado sin enviar. ¿Deseas salir y descartarlo?"
        );
        if (!salir) return;
        formReportarModificado = false;
    }

    modalEl.classList.add("hidden");
}

function obtenerSnapshotPerfilForm() {
    return JSON.stringify({
        nombre: $("perfNombre")?.value || "",
        telefono: $("perfTelefono")?.value || "",
        servicio: $("perfServicio")?.value || "",
        descripcion: $("perfDescripcion")?.value || "",
        ubicacion: $("perfUbicacion")?.value || "",
        lat: $("perfLat")?.value || "",
        lng: $("perfLng")?.value || ""
    });
}

function hayCambiosSinGuardarEnPerfil() {
    if ($("panelPerfil").classList.contains("hidden")) return false;
    if (!perfilSnapshotInicial) return false;
    return obtenerSnapshotPerfilForm() !== perfilSnapshotInicial;
}

function avatarUrl(foto, nombre = "U") {
    const f = String(foto || "").trim();
    if (f && (f.startsWith("/uploads/") || f.startsWith("https://") || f.startsWith("data:image/"))) {
        return f;
    }
    const inicial = encodeURIComponent((nombre || "U").charAt(0).toUpperCase());
    return `data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='96' height='96'><rect width='100%' height='100%' fill='%231e3a8a'/><text x='50%' y='54%' font-size='42' fill='white' font-family='sans-serif' text-anchor='middle' dominant-baseline='middle'>${inicial}</text></svg>`;
}

function renderSkeletons(gridId, cantidad = 3) {
    const grid = $(gridId);
    if (!grid) return;
    grid.innerHTML = Array.from({ length: cantidad })
        .map(() => `<div class="skeleton-card"></div>`)
        .join("");
}

function actualizarTextoDisponibilidad(activo) {
    const lbl = $("textoEstadoDisp");
    if (!lbl) return;
    lbl.textContent = activo ? "Disponible para citas" : "No disponible temporalmente";
    lbl.className = activo ? "status-ok" : "status-off";
}

function cerrarSesionLocal() {
    token = "";
    usuarioActual = null;
    perfilSnapshotInicial = "";
    localStorage.removeItem("serof_token");
    localStorage.removeItem("serof_user");
    actualizarInterfazSesion();
}

function actualizarInterfazSesion() {
    const logueado = Boolean(token && usuarioActual);
    $("vistaPublica").classList.toggle("hidden", logueado);
    $("vistaPrivada").classList.toggle("hidden", !logueado);
    $("btnNotificaciones").classList.toggle("hidden", !logueado);
    $("btnCerrarSesion").classList.toggle("hidden", !logueado);

    // El pie de página con Moderación y enlaces legales solo se muestra a visitantes
    $("footerVisitante").classList.toggle("hidden", logueado);

    if (!logueado) {
        $("statsProfesionalBar").classList.add("hidden");
        cargarCatalogoPublico();
        return;
    }

    $("bannerNombre").textContent = usuarioActual.nombre;
    $("bannerRol").textContent =
        usuarioActual.tipo === "profesional"
            ? `Profesional • ${usuarioActual.servicio || "Especialista"}`
            : "Cuenta de Cliente";
    $("bannerAvatar").src = avatarUrl(usuarioActual.foto_perfil, usuarioActual.nombre);

    const esProf = usuarioActual.tipo === "profesional";
    $("bloqueDisponibilidadProf").classList.toggle("hidden", !esProf);
    $("statsProfesionalBar").classList.toggle("hidden", !esProf);

    if (esProf) {
        const disp = Boolean(usuarioActual.disponible);
        $("toggleDisponibilidad").checked = disp;
        actualizarTextoDisponibilidad(disp);
        cargarEstadisticasProfesional();
    }

    const telValido = /^\d{10}$/.test(String(usuarioActual.telefono || "").replace(/\D/g, ""));
    $("alertaTelefonoFaltante").classList.toggle("hidden", telValido);

    cargarProfesionalesPrivado();
    cargarNotificaciones();
}

async function cargarEstadisticasProfesional() {
    try {
        const u = await apiFetch("/usuarios/perfil");
        if (u.estadisticas) {
            $("statProfCompletadas").textContent = u.estadisticas.completadas;
            $("statProfPendientes").textContent = u.estadisticas.pendientes;
            $("statProfCalificacion").textContent = Number(u.estadisticas.promedio).toFixed(1);
        }
    } catch {
        // Silencioso
    }
}

function construirTarjetaEspecialista(p, esPrivado = false) {
    const tagClass = claseTagServicio(p.servicio);
    const nombreEsc = escaparHtml(p.nombre);
    const servicioEsc = escaparHtml(p.servicio || "Especialista");
    const descEsc = escaparHtml(p.descripcion || "Especialista verificado en SEROF.");
    const resenaRecorte = p.ultima_resena
        ? escaparHtml(`${p.ultima_resena.slice(0, 95)}${p.ultima_resena.length > 95 ? "..." : ""}`)
        : "";
    const nombreJs = escaparAtributoJs(p.nombre);
    const servicioJs = escaparAtributoJs(p.servicio || "");
    const idNum = Number(p.id);

    return `
        <article class="pro-card">
            <div class="pro-head">
                <div class="avatar-wrap">
                    <img src="${escaparHtml(avatarUrl(p.foto_perfil, p.nombre))}" alt="${nombreEsc}" class="avatar-sm" />
                    <span class="status-dot ${p.disponible ? "on" : "off"}" title="${p.disponible ? "Disponible" : "No disponible"}"></span>
                </div>
                <div>
                    <h4>${nombreEsc}</h4>
                    <span class="pill ${tagClass}">${servicioEsc}</span>
                </div>
            </div>
            <p class="muted">${descEsc}</p>
            ${resenaRecorte ? `<div class="quote-mini">"${resenaRecorte}"</div>` : ""}
            <div class="pro-meta">
                <span>★ ${Number(p.promedio_calificacion || 0)} (${Number(p.total_resenas || 0)}) • ${Number(p.trabajos_completados || 0)} trabajos</span>
                ${p.distancia_km !== null && p.distancia_km !== undefined ? `<span>A ${Number(p.distancia_km)} km</span>` : ""}
                <span class="${p.disponible ? "status-ok" : "status-off"}">
                    ${p.disponible ? "Disponible" : "Ocupado"}
                </span>
            </div>
            ${!esPrivado ? `<small class="privacy-note">Ubicación y teléfono protegidos hasta solicitar servicio</small>` : ""}
            <div class="pro-actions">
                <button type="button" class="btn-mini" onclick="verResenas(${idNum}, '${nombreJs}')">Reseñas</button>
                ${
                    !esPrivado
                        ? `<a href="#bloqueAcceso" class="btn-primary btn-sm">Ingresar para solicitar</a>`
                        : usuarioActual?.tipo === "cliente" && p.disponible && idNum !== Number(usuarioActual.id)
                          ? `<button type="button" class="btn-primary btn-sm" onclick="abrirModalCita(${idNum}, '${nombreJs}', '${servicioJs}')">Solicitar cita</button>`
                          : ""
                }
                ${
                    esPrivado && idNum !== Number(usuarioActual?.id)
                        ? `<button type="button" class="btn-mini danger-outline" onclick="abrirModalReportar(${idNum}, '${nombreJs}')">Reportar</button>`
                        : ""
                }
            </div>
        </article>
    `;
}

async function cargarCatalogoPublico() {
    renderSkeletons("gridPublico", 3);
    try {
        const params = new URLSearchParams();
        const q = $("busquedaPublica").value.trim();
        if (q) params.set("q", q);
        if (categoriaPublicaActiva) params.set("categoria", categoriaPublicaActiva);

        const lista = await apiFetch(`/usuarios/profesionales?${params.toString()}`);
        const grid = $("gridPublico");
        if (!lista.length) {
            grid.innerHTML = `<p class="muted">No se encontraron especialistas con ese criterio.</p>`;
            return;
        }
        grid.innerHTML = lista.map((p) => construirTarjetaEspecialista(p, false)).join("");
    } catch (err) {
        mostrarToast(err.message, "error");
    }
}

async function cargarProfesionalesPrivado() {
    renderSkeletons("gridProfesionales", 3);
    try {
        const params = new URLSearchParams();
        const q = $("filtroTexto").value.trim();
        const cat = categoriaPrivadaActiva || $("filtroCategoria").value;
        const orden = $("filtroOrden").value;
        const maxKm = $("filtroDistancia").value;

        if (q) params.set("q", q);
        if (cat) params.set("categoria", cat);
        if (orden) params.set("orden", orden);
        if (maxKm && Number(maxKm) > 0) params.set("maxKm", maxKm);
        if (ubicacionCliente.lat !== null && ubicacionCliente.lng !== null) {
            params.set("lat", ubicacionCliente.lat);
            params.set("lng", ubicacionCliente.lng);
        }

        const lista = await apiFetch(`/usuarios/profesionales?${params.toString()}`);
        const grid = $("gridProfesionales");
        if (!lista.length) {
            grid.innerHTML = `<p class="muted">No hay especialistas que coincidan con tus filtros.</p>`;
            return;
        }

        grid.innerHTML = lista.map((p) => construirTarjetaEspecialista(p, true)).join("");
    } catch (err) {
        mostrarToast(err.message, "error");
    }
}

window.verResenas = async function (profId, nombre) {
    try {
        $("tituloVerResenas").textContent = `Reseñas de ${nombre}`;
        const resenas = await apiFetch(`/resenas/${profId}`);

        const total = resenas.length;
        const promedio = total
            ? (resenas.reduce((acc, r) => acc + Number(r.calificacion), 0) / total).toFixed(1)
            : "0.0";

        const conteo = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
        resenas.forEach((r) => {
            const c = Number(r.calificacion);
            if (conteo[c] !== undefined) conteo[c] += 1;
        });

        $("desgloseEstrellasBox").innerHTML = `
            <div><strong>Promedio general: ★ ${promedio} / 5</strong> (${total} reseñas)</div>
            ${[5, 4, 3, 2, 1]
                .map((star) => {
                    const pct = total ? Math.round((conteo[star] / total) * 100) : 0;
                    return `
                    <div class="star-row">
                        <span>${star} ★</span>
                        <div class="star-bar-bg"><div class="star-bar-fill" style="width:${pct}%"></div></div>
                        <span>${conteo[star]}</span>
                    </div>`;
                })
                .join("")}
        `;

        $("contenidoVerResenas").innerHTML = resenas.length
            ? resenas
                  .map(
                      (r) => `
                <div class="item-box">
                    <strong>${escaparHtml(r.cliente_nombre)}</strong> — ★ ${Number(r.calificacion)}/5
                    <p>${escaparHtml(r.comentario || "Sin comentario adicional.")}</p>
                </div>
            `
                  )
                  .join("")
            : `<p class="muted">Este profesional aún no tiene reseñas.</p>`;
        abrirModal("modalVerResenas");
    } catch (err) {
        mostrarToast(err.message, "error");
    }
};

function actualizarResumenCita() {
    const nombre = $("tituloModalCita").dataset.nombre || "";
    const fecha = $("citaFecha").value;
    const hora = $("citaHora").value;
    $("resumenCitaBox").innerHTML = `
        <strong>Resumen de solicitud:</strong>
        <span>Especialista: ${escaparHtml(nombre)} • Fecha: ${escaparHtml(fecha || "Por definir")} • Horario: ${escaparHtml(hora || "Por definir")}</span>
    `;
}

window.abrirModalCita = async function (profId, nombre, servicio = "") {
    $("citaProfId").value = profId;
    $("tituloModalCita").textContent = `Solicitar cita con ${nombre}`;
    $("tituloModalCita").dataset.nombre = `${nombre}${servicio ? ` (${servicio})` : ""}`;
    const hoy = obtenerFechaHoyLocal();
    $("citaFecha").min = hoy;
    $("citaFecha").value = hoy;
    $("citaDescripcion").value = "";
    formCitaModificado = false;
    abrirModal("modalCita");
    await cargarSlotsCita();
    actualizarResumenCita();
};

async function cargarSlotsCita() {
    const profId = $("citaProfId").value;
    const fecha = $("citaFecha").value;
    if (!profId || !fecha) return;
    try {
        const data = await apiFetch(`/solicitudes/disponibilidad/${profId}?fecha=${fecha}`);
        $("citaHora").innerHTML = data.slots
            .map(
                (s) => `
            <option value="${escaparHtml(s.hora)}" ${s.disponible ? "" : "disabled"}>
                ${escaparHtml(s.hora)} ${s.disponible ? "" : `(${escaparHtml(s.motivo)})`}
            </option>
        `
            )
            .join("");
        actualizarResumenCita();
    } catch (err) {
        mostrarToast(err.message, "error");
    }
}

window.abrirModalReagendar = async function (solId, profId, fechaActual) {
    $("reagendarSolId").value = solId;
    $("reagendarProfId").value = profId;
    const hoy = obtenerFechaHoyLocal();
    $("reagendarFecha").min = hoy;
    $("reagendarFecha").value = fechaActual >= hoy ? fechaActual : hoy;
    abrirModal("modalReagendar");
    await cargarSlotsReagendar();
};

async function cargarSlotsReagendar() {
    const profId = $("reagendarProfId").value;
    const fecha = $("reagendarFecha").value;
    if (!profId || !fecha) return;
    try {
        const data = await apiFetch(`/solicitudes/disponibilidad/${profId}?fecha=${fecha}`);
        $("reagendarHora").innerHTML = data.slots
            .map(
                (s) => `
            <option value="${escaparHtml(s.hora)}" ${s.disponible ? "" : "disabled"}>
                ${escaparHtml(s.hora)} ${s.disponible ? "" : `(${escaparHtml(s.motivo)})`}
            </option>
        `
            )
            .join("");
    } catch (err) {
        mostrarToast(err.message, "error");
    }
}

window.abrirModalCancelarCita = function (solId) {
    $("cancelarSolId").value = solId;
    $("motivoCancelacionTexto").value = "";
    abrirModal("modalCancelarCita");
};

window.copiarTextoRapido = async function (texto, etiqueta) {
    try {
        await navigator.clipboard.writeText(texto);
        mostrarToast(`${etiqueta} copiado al portapapeles.`, "ok");
    } catch {
        mostrarToast("No se pudo copiar automáticamente.", "error");
    }
};

async function cargarSolicitudes() {
    try {
        const lista = await apiFetch("/solicitudes/mias");
        const filtrada = lista.filter((s) => {
            if (filtroEstadoSol === "todas") return true;
            if (filtroEstadoSol === "historial") {
                return s.estado === "completada" || s.estado === "cancelada";
            }
            return s.estado === filtroEstadoSol;
        });

        const cont = $("listaSolicitudes");
        if (!filtrada.length) {
            cont.innerHTML = `<p class="muted">No hay solicitudes en esta sección.</p>`;
            return;
        }

        const esCliente = usuarioActual.tipo === "cliente";

        cont.innerHTML = filtrada
            .map((s) => {
                const activa = s.estado === "pendiente" || s.estado === "aceptada";
                const solIdNum = Number(s.id);
                const profIdNum = Number(s.profesional_id);
                const contraparteNombre = esCliente ? s.profesional_nombre : s.cliente_nombre;
                const contraparteId = Number(esCliente ? s.profesional_id : s.cliente_id);
                const telRaw = String(esCliente ? s.profesional_telefono : s.cliente_telefono || "").replace(/\D/g, "");
                const ubiRaw = String(esCliente ? s.profesional_ubicacion : s.cliente_ubicacion || "");
                const mapsSegura = sanitizarUrlSegura(esCliente ? s.profesional_maps_url : s.cliente_maps_url);
                const waUrl = /^\d{10}$/.test(telRaw) ? `https://wa.me/52${telRaw}` : "";

                const contraparteNombreEsc = escaparHtml(contraparteNombre);
                const contraparteNombreJs = escaparAtributoJs(contraparteNombre);
                const servicioEsc = escaparHtml(s.profesional_servicio || "");
                const fechaEsc = escaparHtml(s.fecha);
                const fechaJs = escaparAtributoJs(s.fecha);
                const horaEsc = escaparHtml(s.hora);
                const estadoEsc = escaparHtml(s.estado);
                const descEsc = escaparHtml(s.descripcion);
                const motivoCancEsc = escaparHtml(s.motivo_cancelacion || "");
                const ubiEsc = escaparHtml(ubiRaw);
                const ubiJs = escaparAtributoJs(ubiRaw);

                return `
                <article class="item-box">
                    <div class="item-head">
                        <div>
                            <strong>${contraparteNombreEsc}</strong> ${esCliente ? `(${servicioEsc})` : "(Cliente)"}
                            <div class="muted">Fecha: ${fechaEsc} • Hora: ${horaEsc} ${Number(s.reagendada_conteo) > 0 ? "• (Reagendada)" : ""}</div>
                        </div>
                        <span class="badge-estado estado-${estadoEsc}">${estadoEsc.toUpperCase()}</span>
                    </div>
                    <p>${descEsc}</p>
                    ${s.estado === "cancelada" && motivoCancEsc ? `<small class="muted">Motivo de cancelación: ${motivoCancEsc}</small>` : ""}

                    ${
                        activa
                            ? `<div class="privacy-box">
                                <div><strong>Ubicación:</strong> ${ubiEsc || "Sin referencia textual"}</div>
                                <div class="inline-group wrap-group">
                                    ${ubiRaw ? `<button type="button" class="btn-mini" onclick="copiarTextoRapido('${ubiJs}', 'Dirección')">Copiar dirección</button>` : ""}
                                    ${mapsSegura ? `<a href="${escaparHtml(mapsSegura)}" target="_blank" rel="noopener noreferrer" class="btn-mini">Abrir mapa</a>` : ""}
                                    ${telRaw ? `<button type="button" class="btn-mini" onclick="copiarTextoRapido('${telRaw}', 'Teléfono')">Copiar tel (${telRaw})</button>` : ""}
                                    ${waUrl ? `<a href="${waUrl}" target="_blank" rel="noopener noreferrer" class="btn-mini btn-wa">WhatsApp</a>` : ""}
                                </div>
                               </div>`
                            : `<small class="privacy-note">Ubicación y teléfono ocultos automáticamente por privacidad</small>`
                    }

                    <div class="pro-actions">
                        ${
                            !esCliente && s.estado === "pendiente"
                                ? `<button type="button" class="btn-primary btn-sm" onclick="cambiarEstadoSol(${solIdNum}, 'aceptada')">Aceptar solicitud</button>`
                                : ""
                        }
                        ${
                            !esCliente && s.estado === "aceptada"
                                ? `<button type="button" class="btn-primary btn-sm" onclick="cambiarEstadoSol(${solIdNum}, 'completada')">Marcar completada</button>`
                                : ""
                        }
                        ${
                            activa
                                ? `<button type="button" class="btn-mini" onclick="abrirModalReagendar(${solIdNum}, ${profIdNum}, '${fechaJs}')">Reagendar</button>`
                                : ""
                        }
                        ${
                            activa
                                ? `<button type="button" class="btn-mini danger-outline" onclick="abrirModalCancelarCita(${solIdNum})">Cancelar</button>`
                                : ""
                        }
                        ${
                            esCliente && s.estado === "completada" && !s.confirmada_cliente
                                ? `<button type="button" class="btn-primary btn-sm" onclick="confirmarServicioCliente(${solIdNum})">Confirmar servicio realizado</button>`
                                : ""
                        }
                        ${
                            esCliente && s.estado === "completada" && s.confirmada_cliente && !s.resena_id
                                ? `<button type="button" class="btn-secondary btn-sm" onclick="abrirModalResena(${solIdNum})">Calificar servicio</button>`
                                : ""
                        }
                        ${
                            s.estado === "completada" || s.estado === "cancelada"
                                ? `<button type="button" class="btn-mini" onclick="ocultarSolicitud(${solIdNum})">Eliminar del historial</button>`
                                : ""
                        }
                        <button type="button" class="btn-mini danger-outline" onclick="abrirModalReportar(${contraparteId}, '${contraparteNombreJs}')">Reportar</button>
                    </div>
                </article>
            `;
            })
            .join("");
    } catch (err) {
        mostrarToast(err.message, "error");
    }
}

window.cambiarEstadoSol = async function (id, estado, motivo = "") {
    if (estado !== "cancelada") {
        const ok = await confirmarAccion(
            "Confirmar cambio de estado",
            `¿Deseas marcar esta solicitud como "${estado}"?`
        );
        if (!ok) return;
    }
    try {
        await apiFetch(`/solicitudes/${id}/estado`, {
            method: "PUT",
            body: JSON.stringify({ estado, motivo_cancelacion: motivo })
        });
        mostrarToast("Solicitud actualizada.", "ok");
        cargarSolicitudes();
        if (usuarioActual?.tipo === "profesional") cargarEstadisticasProfesional();
    } catch (err) {
        mostrarToast(err.message, "error");
    }
};

window.confirmarServicioCliente = async function (id) {
    const ok = await confirmarAccion(
        "Confirmar realización",
        "Al confirmar que el servicio fue realizado, las ubicaciones y teléfonos se ocultarán por seguridad y se habilitará la reseña."
    );
    if (!ok) return;
    try {
        const r = await apiFetch(`/solicitudes/${id}/confirmar-cliente`, { method: "PUT" });
        mostrarToast(r.mensaje, "ok");
        cargarSolicitudes();
    } catch (err) {
        mostrarToast(err.message, "error");
    }
};

window.ocultarSolicitud = async function (id) {
    try {
        await apiFetch(`/solicitudes/${id}/ocultar`, { method: "DELETE" });
        mostrarToast("Registro eliminado de tu historial.", "ok");
        cargarSolicitudes();
    } catch (err) {
        mostrarToast(err.message, "error");
    }
};

window.abrirModalResena = function (solId) {
    $("resenaSolId").value = solId;
    $("resenaComentario").value = "";
    abrirModal("modalResena");
};

window.abrirModalReportar = function (userId, nombre) {
    $("reportadoId").value = userId;
    $("tituloModalReportar").textContent = `Reportar a ${nombre}`;
    $("reporteDetalle").value = "";
    $("contadorReporte").textContent = "0";
    formReportarModificado = false;
    abrirModal("modalReportar");
};

function actualizarProgresoYVistaPreviaPerfil(u) {
    let puntos = 0;
    const faltantes = [];

    if ((u.nombre || "").trim()) puntos += 25;
    if (/^\d{10}$/.test(String(u.telefono || ""))) puntos += 25;
    else faltantes.push("teléfono de 10 dígitos");

    if ((u.foto_perfil || "").trim()) puntos += 25;
    else faltantes.push("foto de perfil");

    if ((u.ubicacion || "").trim()) puntos += 25;
    else faltantes.push("referencia de ubicación");

    $("badgeProgresoPerfil").textContent = `Perfil al ${puntos}%`;
    $("barraProgresoPerfil").style.width = `${puntos}%`;
    $("textoProgresoPerfil").textContent =
        puntos === 100
            ? "Tu perfil está completo y genera máxima confianza."
            : `Falta completar: ${faltantes.join(", ")}.`;

    const esProf = u.tipo === "profesional";
    $("previewTarjetaProfBox").classList.toggle("hidden", !esProf);
    if (esProf) {
        $("previewTarjetaProfCard").innerHTML = construirTarjetaEspecialista(
            {
                id: u.id,
                nombre: $("perfNombre").value || u.nombre,
                servicio: $("perfServicio").value || u.servicio,
                descripcion: $("perfDescripcion").value || u.descripcion,
                foto_perfil: u.foto_perfil,
                disponible: u.disponible,
                promedio_calificacion: u.estadisticas?.promedio || 0,
                total_resenas: u.estadisticas?.total_resenas || 0,
                trabajos_completados: u.estadisticas?.completadas || 0,
                distancia_km: null
            },
            true
        );
    }
}

async function cargarPerfil() {
    try {
        const u = await apiFetch("/usuarios/perfil");
        usuarioActual = { ...usuarioActual, ...u };
        localStorage.setItem("serof_user", JSON.stringify(usuarioActual));

        $("perfilFotoPreview").src = avatarUrl(u.foto_perfil, u.nombre);
        $("perfNombre").value = u.nombre || "";
        $("perfTelefono").value = u.telefono || "";
        $("perfUbicacion").value = u.ubicacion || "";
        $("perfLat").value = u.latitud ?? "";
        $("perfLng").value = u.longitud ?? "";
        $("perfMapsUrl").value = u.maps_url || "";

        const esProf = u.tipo === "profesional";
        $("perfCamposProf").classList.toggle("hidden", !esProf);
        if (esProf) {
            $("perfServicio").value = u.servicio || "";
            $("perfDescripcion").value = u.descripcion || "";
        }

        perfilSnapshotInicial = obtenerSnapshotPerfilForm();
        actualizarProgresoYVistaPreviaPerfil(u);
    } catch (err) {
        mostrarToast(err.message, "error");
    }
}

async function cargarNotificaciones() {
    try {
        const lista = await apiFetch("/notificaciones");
        const sinLeer = lista.filter((n) => !n.leida).length;
        $("badgeNotif").textContent = sinLeer;

        $("listaNotificaciones").innerHTML = lista.length
            ? lista
                  .map(
                      (n) => `
                <div class="item-box ${n.leida ? "" : "notif-unread"}" onclick="irDesdeNotificacion()">
                    <strong>${escaparHtml(n.titulo)}</strong>
                    <p>${escaparHtml(n.mensaje)}</p>
                </div>
            `
                  )
                  .join("")
            : `<p class="muted">No tienes notificaciones pendientes.</p>`;
    } catch {
        // Silencioso
    }
}

window.irDesdeNotificacion = function () {
    cerrarModal("modalNotificaciones");
    cambiarPanel("panelSolicitudes");
};

async function cambiarPanel(panelId) {
    if (hayCambiosSinGuardarEnPerfil() && panelId !== "panelPerfil") {
        const salir = await confirmarAccion(
            "Cambios sin guardar en tu perfil",
            "Modificaste tus datos en Mi perfil pero aún no los guardas. ¿Deseas salir y descartar los cambios?"
        );
        if (!salir) return;
        perfilSnapshotInicial = "";
    }

    ["panelExplorar", "panelSolicitudes", "panelPerfil"].forEach((id) => {
        $(id).classList.toggle("hidden", id !== panelId);
    });
    document.querySelectorAll(".pill-nav").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.panel === panelId);
    });
    if (panelId === "panelExplorar") cargarProfesionalesPrivado();
    if (panelId === "panelSolicitudes") cargarSolicitudes();
    if (panelId === "panelPerfil") cargarPerfil();
}

function capturarGps(inputUbi, inputLat, inputLng, inputMaps) {
    if (!navigator.geolocation) {
        mostrarToast("Tu navegador no soporta geolocalización.", "error");
        return;
    }
    navigator.geolocation.getCurrentPosition(
        (pos) => {
            const lat = pos.coords.latitude.toFixed(6);
            const lng = pos.coords.longitude.toFixed(6);
            $(inputLat).value = lat;
            $(inputLng).value = lng;
            $(inputMaps).value = `https://www.google.com/maps?q=${lat},${lng}`;
            if (!$(inputUbi).value.trim()) {
                $(inputUbi).value = `Ubicación GPS (${lat}, ${lng})`;
            }
            mostrarToast("Coordenadas GPS capturadas correctamente.", "ok");
        },
        () => mostrarToast("No se pudo obtener la ubicación GPS.", "error")
    );
}

async function inicializarGoogleOAuth() {
    try {
        const cfg = await apiFetch("/auth/config-publica");
        if (cfg.googleClientId && window.google?.accounts?.id) {
            window.google.accounts.id.initialize({
                client_id: cfg.googleClientId,
                callback: async (response) => {
                    try {
                        const acepto = $("googleAceptoTerminos").checked;
                        const data = await apiFetch("/auth/google", {
                            method: "POST",
                            body: JSON.stringify({
                                credential: response.credential,
                                acepto_terminos: acepto
                            })
                        });
                        token = data.token;
                        usuarioActual = data.usuario;
                        localStorage.setItem("serof_token", token);
                        localStorage.setItem("serof_user", JSON.stringify(usuarioActual));
                        mostrarToast("Sesión iniciada con Google.", "ok");
                        actualizarInterfazSesion();
                    } catch (err) {
                        mostrarToast(err.message, "error");
                    }
                }
            });
            $("googleBtnContainer").innerHTML = "";
            window.google.accounts.id.renderButton($("googleBtnContainer"), {
                theme: "outline",
                size: "large",
                width: 280
            });
        }
    } catch {
        // Mantiene botón fallback
    }
}

function renderUsuariosAdminFiltrados() {
    if (!adminCacheData) return;
    const texto = ($("adminBuscarUsuario").value || "").trim().toLowerCase();
    const rol = $("adminFiltroRol").value;

    const filtrados = adminCacheData.usuarios.filter((u) => {
        if (rol === "cliente" && u.tipo !== "cliente") return false;
        if (rol === "profesional" && u.tipo !== "profesional") return false;
        if (rol === "suspendidos" && !u.suspendido) return false;
        if (texto) {
            const hay = `${u.nombre} ${u.correo} ${u.telefono || ""}`.toLowerCase();
            if (!hay.includes(texto)) return false;
        }
        return true;
    });

    $("adminListaUsuarios").innerHTML = filtrados.length
        ? filtrados
              .map(
                  (u) => `
            <div class="item-box">
                <div class="item-head">
                    <div>
                        <strong>${escaparHtml(u.nombre)}</strong> (${escaparHtml(u.tipo)}) — <span class="muted">${escaparHtml(u.correo)}</span>
                        <div class="muted">Tel: ${escaparHtml(u.telefono || "Sin registrar")} • Completadas: ${Number(u.citas_completadas || 0)} • Canceladas: ${Number(u.citas_canceladas || 0)}</div>
                        ${u.suspendido && u.motivo_suspension ? `<small class="status-off">Motivo suspensión: ${escaparHtml(u.motivo_suspension)}</small>` : ""}
                    </div>
                    <div class="pro-actions">
                        <button type="button" class="btn-mini" onclick="verExpedienteAdmin(${Number(u.id)})">Expediente</button>
                        <button type="button" class="btn-mini ${u.suspendido ? "" : "danger-outline"}"
                            onclick="toggleSuspensionAdmin(${Number(u.id)}, ${!u.suspendido})">
                            ${u.suspendido ? "Reactivar" : "Suspender"}
                        </button>
                    </div>
                </div>
            </div>
        `
              )
              .join("")
        : `<p class="muted">No hay usuarios que coincidan con el filtro.</p>`;
}

async function cargarPanelAdmin() {
    try {
        const data = await apiFetch("/admin/resumen", {
            headers: { "x-admin-secret": adminSecretActual }
        });
        adminCacheData = data;

        $("adminLoginBox").classList.add("hidden");
        $("adminDashboard").classList.remove("hidden");

        const m = data.metricas;
        $("adminMetricas").innerHTML = `
            <div class="metric-card"><strong>${Number(m.usuarios || 0)}</strong><span>Usuarios</span></div>
            <div class="metric-card"><strong>${Number(m.solicitudes || 0)}</strong><span>Solicitudes</span></div>
            <div class="metric-card"><strong>${Number(m.reportesPendientes || 0)}</strong><span>Reportes pendientes</span></div>
            <div class="metric-card"><strong>${Number(m.cuentasSuspendidas || 0)}</strong><span>Suspendidos</span></div>
        `;

        $("adminListaReportes").innerHTML = data.reportes.length
            ? data.reportes
                  .map(
                      (r) => `
                <div class="item-box">
                    <div class="item-head">
                        <strong>${escaparHtml(r.reportado_nombre)} (${escaparHtml(r.reportado_correo)})</strong>
                        <span class="pill">${r.resuelto ? "Revisado" : "Pendiente"}</span>
                    </div>
                    <p><strong>Motivo:</strong> ${escaparHtml(r.motivo)} — ${escaparHtml(r.detalle)}</p>
                    <small class="muted">Reportado por: ${escaparHtml(r.reportante_nombre)} • Total reportes: ${Number(r.reportes_count || 0)}</small>
                    <div class="pro-actions">
                        <button type="button" class="btn-mini" onclick="verExpedienteAdmin(${Number(r.reportado_id)})">Ver expediente</button>
                        ${
                            !r.resuelto
                                ? `<button type="button" class="btn-mini" onclick="resolverReporteAdmin(${Number(r.id)})">Marcar revisado</button>`
                                : ""
                        }
                        <button type="button" class="btn-mini ${r.suspendido ? "" : "danger-outline"}"
                            onclick="toggleSuspensionAdmin(${Number(r.reportado_id)}, ${!r.suspendido})">
                            ${r.suspendido ? "Reactivar cuenta" : "Suspender cuenta"}
                        </button>
                    </div>
                </div>
            `
                  )
                  .join("")
            : `<p class="muted">Sin reportes registrados.</p>`;

        renderUsuariosAdminFiltrados();
    } catch (err) {
        mostrarToast(err.message, "error");
    }
}

window.verExpedienteAdmin = async function (userId) {
    try {
        const exp = await apiFetch(`/admin/usuarios/${userId}/expediente`, {
            headers: { "x-admin-secret": adminSecretActual }
        });
        const u = exp.usuario;
        $("tituloExpedienteAdmin").textContent = `Expediente de ${u.nombre}`;
        $("contenidoExpedienteAdmin").innerHTML = `
            <div class="summary-box">
                <div><strong>Correo:</strong> ${escaparHtml(u.correo)} • <strong>Rol:</strong> ${escaparHtml(u.tipo)}</div>
                <div><strong>Teléfono:</strong> ${escaparHtml(u.telefono || "No registrado")}</div>
                <div><strong>Registro:</strong> ${new Date(u.creado_en).toLocaleDateString("es-MX")} • <strong>Términos:</strong> ${escaparHtml(u.version_terminos || "N/A")}</div>
                <div><strong>Historial de citas:</strong> ${Number(exp.citas.completadas || 0)} completadas, ${Number(exp.citas.canceladas || 0)} canceladas, ${Number(exp.citas.activas || 0)} activas</div>
                <div><strong>Estado:</strong> ${u.suspendido ? `Suspendida (${escaparHtml(u.motivo_suspension || "Sin motivo")})` : "Activa"}</div>
            </div>
            <h4>Reportes recibidos (${exp.reportes_recibidos.length})</h4>
            ${
                exp.reportes_recibidos.length
                    ? exp.reportes_recibidos
                          .map(
                              (r) => `
                        <div class="item-box">
                            <strong>${escaparHtml(r.motivo)}</strong> <small class="muted">por ${escaparHtml(r.reportante_nombre)}</small>
                            <p>${escaparHtml(r.detalle)}</p>
                        </div>
                    `
                          )
                          .join("")
                    : `<p class="muted">Sin reportes registrados contra esta cuenta.</p>`
            }
        `;
        abrirModal("modalExpedienteAdmin");
    } catch (err) {
        mostrarToast(err.message, "error");
    }
};

window.toggleSuspensionAdmin = async function (userId, suspender) {
    let motivo = "";
    if (suspender) {
        motivo = window.prompt("Escribe el motivo administrativo de suspensión (se mostrará al usuario):", "Incumplimiento de normas de uso") || "";
        if (motivo.trim().length < 4) {
            return mostrarToast("Debes indicar un motivo válido de al menos 4 caracteres.", "error");
        }
    }
    try {
        const r = await apiFetch(`/admin/usuarios/${userId}/suspension`, {
            method: "PUT",
            headers: { "x-admin-secret": adminSecretActual },
            body: JSON.stringify({ suspendido: suspender, motivo: motivo.trim() })
        });
        mostrarToast(r.mensaje, "ok");
        cargarPanelAdmin();
    } catch (err) {
        mostrarToast(err.message, "error");
    }
};

window.resolverReporteAdmin = async function (repId) {
    try {
        const r = await apiFetch(`/admin/reportes/${repId}/resolver`, {
            method: "PUT",
            headers: { "x-admin-secret": adminSecretActual }
        });
        mostrarToast(r.mensaje, "ok");
        cargarPanelAdmin();
    } catch (err) {
        mostrarToast(err.message, "error");
    }
};

function aplicarTemaGuardado() {
    const tema = localStorage.getItem("serof_tema") || "oscuro";
    const esClaro = tema === "claro";
    document.body.classList.toggle("light-mode", esClaro);
    $("btnCambiarTema").textContent = esClaro ? "Modo oscuro" : "Modo claro";
}

document.addEventListener("DOMContentLoaded", () => {
    setTimeout(() => $("splashScreen")?.classList.add("fade-out"), 1250);

    aplicarTemaGuardado();

    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        deferredPrompt = e;
        $("btnInstalarApp").hidden = false;
    });

    $("btnInstalarApp").onclick = async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
        deferredPrompt = null;
        $("btnInstalarApp").hidden = true;
    };

    // Panel flotante compacto de accesibilidad
    let fontScale = 100;
    $("btnToggleAccesibilidad").onclick = (e) => {
        e.stopPropagation();
        const panel = $("panelAccesibilidad");
        const abierto = !panel.classList.contains("hidden");
        panel.classList.toggle("hidden", abierto);
        $("btnToggleAccesibilidad").setAttribute("aria-expanded", String(!abierto));
    };

    document.addEventListener("click", (e) => {
        const panel = $("panelAccesibilidad");
        if (panel && !panel.classList.contains("hidden") && !e.target.closest(".acc-dropdown-wrap")) {
            panel.classList.add("hidden");
            $("btnToggleAccesibilidad").setAttribute("aria-expanded", "false");
        }
        if (e.target.classList.contains("modal")) {
            intentarCerrarModalConGuardado(e.target);
        }
    });

    $("btnFontMas").onclick = () => {
        fontScale = Math.min(130, fontScale + 10);
        document.documentElement.style.fontSize = `${fontScale}%`;
    };
    $("btnFontMenos").onclick = () => {
        fontScale = Math.max(90, fontScale - 10);
        document.documentElement.style.fontSize = `${fontScale}%`;
    };
    $("btnCambiarTema").onclick = () => {
        const esClaro = !document.body.classList.contains("light-mode");
        document.body.classList.toggle("light-mode", esClaro);
        localStorage.setItem("serof_tema", esClaro ? "claro" : "oscuro");
        $("btnCambiarTema").textContent = esClaro ? "Modo oscuro" : "Modo claro";
    };
    $("btnAltoContraste").onclick = () => document.body.classList.toggle("high-contrast");

    $("btnLeerPantalla").onclick = () => {
        if (!("speechSynthesis" in window)) return;
        window.speechSynthesis.cancel();
        const texto = document.querySelector("main:not(.hidden)")?.innerText || "Bienvenido a SEROF";
        const utter = new SpeechSynthesisUtterance(texto.slice(0, 700));
        utter.lang = "es-MX";
        utter.onend = () => {
            $("btnPararLectura").disabled = true;
        };
        $("btnPararLectura").disabled = false;
        window.speechSynthesis.speak(utter);
    };

    $("btnPararLectura").onclick = () => {
        if (!("speechSynthesis" in window)) return;
        window.speechSynthesis.cancel();
        $("btnPararLectura").disabled = true;
        mostrarToast("Lectura detenida.", "info");
    };

    $("btnBuscarVoz").onclick = () => {
        const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRec) return mostrarToast("Dictado por voz no disponible en este navegador.", "error");
        const rec = new SpeechRec();
        rec.lang = "es-MX";
        rec.onresult = (e) => {
            const dicho = e.results[0][0].transcript;
            if (token) {
                $("filtroTexto").value = dicho;
                cargarProfesionalesPrivado();
            } else {
                $("busquedaPublica").value = dicho;
                cargarCatalogoPublico();
            }
        };
        rec.start();
    };

    // Píldoras de categorías
    document.querySelectorAll("#catPillsPublico .cat-pill").forEach((btn) => {
        btn.onclick = () => {
            document.querySelectorAll("#catPillsPublico .cat-pill").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            categoriaPublicaActiva = btn.dataset.cat;
            cargarCatalogoPublico();
        };
    });

    document.querySelectorAll("#catPillsPrivado .cat-pill").forEach((btn) => {
        btn.onclick = () => {
            document.querySelectorAll("#catPillsPrivado .cat-pill").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            categoriaPrivadaActiva = btn.dataset.cat;
            $("filtroCategoria").value = btn.dataset.cat;
            cargarProfesionalesPrivado();
        };
    });

    // Tabs Login / Registro
    $("tabLogin").onclick = () => {
        $("tabLogin").classList.add("active");
        $("tabRegistro").classList.remove("active");
        $("formLogin").classList.remove("hidden");
        $("formRegistro").classList.add("hidden");
    };
    $("tabRegistro").onclick = () => {
        $("tabRegistro").classList.add("active");
        $("tabLogin").classList.remove("active");
        $("formRegistro").classList.remove("hidden");
        $("formLogin").classList.add("hidden");
    };
    $("regTipo").onchange = () => {
        $("camposProfesionalReg").classList.toggle("hidden", $("regTipo").value !== "profesional");
    };

    // Enviar código OTP
    $("btnEnviarCodigo").onclick = async () => {
        const destino = $("regCorreo").value.trim();
        if (!destino) return mostrarToast("Escribe primero tu correo electrónico.", "error");
        try {
            const r = await apiFetch("/auth/solicitar-codigo", {
                method: "POST",
                body: JSON.stringify({ destino, proposito: "registro" })
            });
            mostrarToast(
                r.codigoDemo ? `${r.mensaje} Código: ${r.codigoDemo}` : r.mensaje,
                "ok"
            );
        } catch (err) {
            mostrarToast(err.message, "error");
        }
    };

    // Registro
    $("formRegistro").onsubmit = async (e) => {
        e.preventDefault();
        try {
            const payload = {
                tipo: $("regTipo").value,
                nombre: $("regNombre").value,
                correo: $("regCorreo").value,
                codigo_verificacion: $("regCodigo").value,
                password: $("regPassword").value,
                telefono: $("regTelefono").value,
                servicio: $("regServicio").value,
                descripcion: $("regDescripcion").value,
                ubicacion: $("regUbicacion").value,
                latitud: $("regLat").value,
                longitud: $("regLng").value,
                maps_url: $("regMapsUrl").value,
                pregunta_seguridad: $("regPregunta").value,
                respuesta_seguridad: $("regRespuesta").value,
                acepto_terminos: $("regAceptoTerminos").checked
            };
            const data = await apiFetch("/auth/registro", {
                method: "POST",
                body: JSON.stringify(payload)
            });
            token = data.token;
            usuarioActual = data.usuario;
            localStorage.setItem("serof_token", token);
            localStorage.setItem("serof_user", JSON.stringify(usuarioActual));
            mostrarToast("Cuenta creada con éxito.", "ok");
            actualizarInterfazSesion();
        } catch (err) {
            mostrarToast(err.message, "error");
        }
    };

    // Login
    $("formLogin").onsubmit = async (e) => {
        e.preventDefault();
        try {
            const data = await apiFetch("/auth/login", {
                method: "POST",
                body: JSON.stringify({
                    correo: $("loginCorreo").value,
                    password: $("loginPassword").value
                })
            });
            token = data.token;
            usuarioActual = data.usuario;
            localStorage.setItem("serof_token", token);
            localStorage.setItem("serof_user", JSON.stringify(usuarioActual));
            mostrarToast(`Bienvenido, ${usuarioActual.nombre}`, "ok");
            actualizarInterfazSesion();
        } catch (err) {
            mostrarToast(err.message, "error");
        }
    };

    // Google OAuth Fallback
    $("btnGoogleFallback").onclick = () => abrirModal("modalGoogleLocal");
    $("formGoogleLocal").onsubmit = async (e) => {
        e.preventDefault();
        try {
            const acepto = $("googleAceptoTerminos").checked;
            const data = await apiFetch("/auth/google", {
                method: "POST",
                body: JSON.stringify({
                    correo: $("googleLocalCorreo").value,
                    nombre: $("googleLocalNombre").value,
                    tipo: $("googleLocalTipo").value,
                    acepto_terminos: acepto
                })
            });
            token = data.token;
            usuarioActual = data.usuario;
            localStorage.setItem("serof_token", token);
            localStorage.setItem("serof_user", JSON.stringify(usuarioActual));
            cerrarModal("modalGoogleLocal");
            mostrarToast(`Sesión iniciada con Google como ${usuarioActual.nombre}`, "ok");
            actualizarInterfazSesion();
        } catch (err) {
            mostrarToast(err.message, "error");
        }
    };

    // Confirmación al cerrar sesión
    $("btnCerrarSesion").onclick = async () => {
        const ok = await confirmarAccion(
            "Cerrar sesión",
            "¿Estás seguro de que deseas salir de tu cuenta?"
        );
        if (!ok) return;
        cerrarSesionLocal();
        mostrarToast("Sesión cerrada correctamente.", "info");
    };

    // GPS y Búsqueda
    $("btnGpsRegistro").onclick = () => capturarGps("regUbicacion", "regLat", "regLng", "regMapsUrl");
    $("btnGpsPerfil").onclick = () => capturarGps("perfUbicacion", "perfLat", "perfLng", "perfMapsUrl");
    $("btnBuscarPublico").onclick = () => cargarCatalogoPublico();
    $("btnAplicarFiltros").onclick = () => {
        categoriaPrivadaActiva = $("filtroCategoria").value;
        cargarProfesionalesPrivado();
    };
    $("btnCercaDeMi").onclick = () => {
        navigator.geolocation?.getCurrentPosition(
            (pos) => {
                ubicacionCliente = { lat: pos.coords.latitude, lng: pos.coords.longitude };
                if ($("filtroDistancia").value === "0") $("filtroDistancia").value = "15";
                $("filtroOrden").value = "cercania";
                cargarProfesionalesPrivado();
            },
            () => mostrarToast("Activa el permiso de ubicación en tu navegador.", "error")
        );
    };

    // Navegación privada
    document.querySelectorAll(".pill-nav").forEach((btn) => {
        btn.onclick = () => cambiarPanel(btn.dataset.panel);
    });

    document.querySelectorAll("#tabsEstadoSolicitud .tab-mini").forEach((btn) => {
        btn.onclick = () => {
            document.querySelectorAll("#tabsEstadoSolicitud .tab-mini").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            filtroEstadoSol = btn.dataset.estado;
            cargarSolicitudes();
        };
    });

    $("toggleDisponibilidad").onchange = async (e) => {
        const activo = e.target.checked;
        actualizarTextoDisponibilidad(activo);
        try {
            await apiFetch("/usuarios/disponibilidad", {
                method: "PUT",
                body: JSON.stringify({ disponible: activo })
            });
            usuarioActual.disponible = activo;
            localStorage.setItem("serof_user", JSON.stringify(usuarioActual));
            mostrarToast(
                activo ? "Ahora estás visible como disponible." : "Tu estado cambió a no disponible.",
                "ok"
            );
        } catch (err) {
            e.target.checked = !activo;
            actualizarTextoDisponibilidad(!activo);
            mostrarToast(err.message, "error");
        }
    };

    $("citaFecha").onchange = cargarSlotsCita;
    $("citaHora").onchange = actualizarResumenCita;
    $("citaDescripcion").oninput = () => {
        formCitaModificado = $("citaDescripcion").value.trim().length > 0;
    };

    $("formCita").onsubmit = async (e) => {
        e.preventDefault();
        try {
            await apiFetch("/solicitudes", {
                method: "POST",
                body: JSON.stringify({
                    profesional_id: $("citaProfId").value,
                    fecha: $("citaFecha").value,
                    hora: $("citaHora").value,
                    descripcion: $("citaDescripcion").value
                })
            });
            formCitaModificado = false;
            cerrarModal("modalCita");
            mostrarToast("Solicitud enviada correctamente.", "ok");
            cambiarPanel("panelSolicitudes");
        } catch (err) {
            mostrarToast(err.message, "error");
        }
    };

    // Reagendar
    $("reagendarFecha").onchange = cargarSlotsReagendar;
    $("formReagendar").onsubmit = async (e) => {
        e.preventDefault();
        try {
            const r = await apiFetch(`/solicitudes/${$("reagendarSolId").value}/reagendar`, {
                method: "PUT",
                body: JSON.stringify({
                    fecha: $("reagendarFecha").value,
                    hora: $("reagendarHora").value
                })
            });
            cerrarModal("modalReagendar");
            mostrarToast(r.mensaje, "ok");
            cargarSolicitudes();
        } catch (err) {
            mostrarToast(err.message, "error");
        }
    };

    // Cancelar con etiquetas rápidas
    document.querySelectorAll("#tagsMotivoCancelacion button").forEach((btn) => {
        btn.onclick = () => {
            $("motivoCancelacionTexto").value = btn.dataset.motivo;
        };
    });

    $("formCancelarCita").onsubmit = async (e) => {
        e.preventDefault();
        const solId = $("cancelarSolId").value;
        const motivo = $("motivoCancelacionTexto").value.trim();
        cerrarModal("modalCancelarCita");
        await cambiarEstadoSol(solId, "cancelada", motivo);
    };

    $("formResena").onsubmit = async (e) => {
        e.preventDefault();
        try {
            await apiFetch("/resenas", {
                method: "POST",
                body: JSON.stringify({
                    solicitud_id: $("resenaSolId").value,
                    calificacion: Number($("resenaEstrellas").value),
                    comentario: $("resenaComentario").value
                })
            });
            cerrarModal("modalResena");
            mostrarToast("Reseña publicada.", "ok");
            cargarSolicitudes();
        } catch (err) {
            mostrarToast(err.message, "error");
        }
    };

    $("reporteDetalle").oninput = (e) => {
        $("contadorReporte").textContent = e.target.value.length;
        formReportarModificado = e.target.value.trim().length > 0;
    };

    $("formReportar").onsubmit = async (e) => {
        e.preventDefault();
        try {
            const r = await apiFetch("/usuarios/reportar", {
                method: "POST",
                body: JSON.stringify({
                    reportado_id: $("reportadoId").value,
                    motivo: $("reporteMotivo").value,
                    detalle: $("reporteDetalle").value
                })
            });
            formReportarModificado = false;
            cerrarModal("modalReportar");
            mostrarToast(r.mensaje, "ok");
        } catch (err) {
            mostrarToast(err.message, "error");
        }
    };

    // Vista previa en vivo mientras edita perfil
    ["perfNombre", "perfServicio", "perfDescripcion"].forEach((id) => {
        $(id).oninput = () => actualizarProgresoYVistaPreviaPerfil(usuarioActual);
    });

    $("formPerfil").onsubmit = async (e) => {
        e.preventDefault();
        try {
            const u = await apiFetch("/usuarios/perfil", {
                method: "PUT",
                body: JSON.stringify({
                    nombre: $("perfNombre").value,
                    telefono: $("perfTelefono").value,
                    servicio: $("perfServicio").value,
                    descripcion: $("perfDescripcion").value,
                    ubicacion: $("perfUbicacion").value,
                    latitud: $("perfLat").value,
                    longitud: $("perfLng").value,
                    maps_url: $("perfMapsUrl").value
                })
            });
            usuarioActual = { ...usuarioActual, ...u };
            localStorage.setItem("serof_user", JSON.stringify(usuarioActual));
            perfilSnapshotInicial = obtenerSnapshotPerfilForm();
            mostrarToast("Perfil actualizado correctamente.", "ok");
            actualizarInterfazSesion();
            cargarPerfil();
        } catch (err) {
            mostrarToast(err.message, "error");
        }
    };

    // Descarga Derechos ARCO
    $("btnDescargarArco").onclick = async () => {
        try {
            const datos = await apiFetch("/usuarios/mis-datos-arco");
            const blob = new Blob([JSON.stringify(datos, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `SEROF_Mis_Datos_${usuarioActual.id}.json`;
            a.click();
            URL.revokeObjectURL(url);
            mostrarToast("Copia de datos personales descargada.", "ok");
        } catch (err) {
            mostrarToast(err.message, "error");
        }
    };

    $("btnEliminarCuenta").onclick = async () => {
        const ok = await confirmarAccion(
            "Eliminar cuenta permanentemente",
            "Esta acción borrará tu perfil, historial y reseñas de forma irreversible. ¿Deseas continuar?"
        );
        if (!ok) return;
        try {
            await apiFetch("/usuarios/cuenta", { method: "DELETE" });
            mostrarToast("Cuenta eliminada permanentemente.", "ok");
            cerrarSesionLocal();
        } catch (err) {
            mostrarToast(err.message, "error");
        }
    };

    // Editor Canvas para foto
    const dibujarCrop = () => {
        if (!imgCropObj) return;
        const canvas = $("canvasCrop");
        const ctx = canvas.getContext("2d");
        const zoom = Number($("cropZoom").value);
        const offsetX = Number($("cropX").value);
        const offsetY = Number($("cropY").value);

        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const minSide = Math.min(imgCropObj.width, imgCropObj.height);
        const scale = (canvas.width / minSide) * zoom;
        const w = imgCropObj.width * scale;
        const h = imgCropObj.height * scale;
        const x = (canvas.width - w) / 2 + offsetX;
        const y = (canvas.height - h) / 2 + offsetY;
        ctx.drawImage(imgCropObj, x, y, w, h);
    };

    $("inputFotoPerfil").onchange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            const img = new Image();
            img.onload = () => {
                imgCropObj = img;
                $("cropZoom").value = 1;
                $("cropX").value = 0;
                $("cropY").value = 0;
                dibujarCrop();
                abrirModal("modalEditorFoto");
            };
            img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
    };

    ["cropZoom", "cropX", "cropY"].forEach((id) => {
        $(id).oninput = dibujarCrop;
    });

    $("btnGuardarCrop").onclick = () => {
        $("canvasCrop").toBlob(async (blob) => {
            if (!blob) return;
            const fd = new FormData();
            fd.append("foto", blob, "perfil.jpg");
            try {
                const r = await apiFetch("/usuarios/perfil/foto", {
                    method: "POST",
                    body: fd
                });
                usuarioActual.foto_perfil = r.foto_perfil;
                localStorage.setItem("serof_user", JSON.stringify(usuarioActual));
                $("perfilFotoPreview").src = r.foto_perfil;
                $("bannerAvatar").src = r.foto_perfil;
                cerrarModal("modalEditorFoto");
                mostrarToast("Foto de perfil actualizada.", "ok");
                cargarPerfil();
            } catch (err) {
                mostrarToast(err.message, "error");
            }
        }, "image/jpeg", 0.9);
    };

    // Notificaciones
    $("btnNotificaciones").onclick = () => {
        cargarNotificaciones();
        abrirModal("modalNotificaciones");
    };
    $("btnMarcarLeidas").onclick = async () => {
        await apiFetch("/notificaciones/leer", { method: "PUT" });
        cargarNotificaciones();
    };

    // Recuperar contraseña
    $("btnAbrirRecuperar").onclick = () => abrirModal("modalRecuperar");
    $("btnBuscarPregunta").onclick = async () => {
        try {
            const r = await apiFetch("/auth/pregunta-seguridad", {
                method: "POST",
                body: JSON.stringify({ correo: $("recCorreo").value })
            });
            $("textoPreguntaRec").textContent = r.pregunta;
            $("pasoRespuestaRec").classList.remove("hidden");
        } catch (err) {
            mostrarToast(err.message, "error");
        }
    };
    $("btnGuardarNuevaPass").onclick = async () => {
        try {
            const r = await apiFetch("/auth/restablecer-password", {
                method: "POST",
                body: JSON.stringify({
                    correo: $("recCorreo").value,
                    respuesta: $("recRespuesta").value,
                    nueva_password: $("recNuevaPass").value
                })
            });
            cerrarModal("modalRecuperar");
            mostrarToast(r.mensaje, "ok");
        } catch (err) {
            mostrarToast(err.message, "error");
        }
    };

    // Modales legales
    document.querySelectorAll("[data-legal]").forEach((btn) => {
        btn.onclick = () => {
            const tipo = btn.dataset.legal;
            $("tituloModalLegal").textContent =
                tipo === "privacidad"
                    ? "Aviso de Privacidad Integral"
                    : "Términos y Condiciones de Uso";
            $("contenidoModalLegal").innerHTML = TEXTOS_LEGALES[tipo] || "";
            abrirModal("modalLegal");
        };
    });

    // Panel Administración
    $("btnAbrirAdmin").onclick = () => abrirModal("modalAdmin");
    $("btnEntrarAdmin").onclick = () => {
        adminSecretActual = $("inputAdminSecret").value.trim();
        if (!adminSecretActual) return mostrarToast("Ingresa la clave maestra.", "error");
        cargarPanelAdmin();
    };
    $("adminBuscarUsuario").oninput = renderUsuariosAdminFiltrados;
    $("adminFiltroRol").onchange = renderUsuariosAdminFiltrados;

    $("btnExportarAdminCsv").onclick = () => {
        if (!adminCacheData?.usuarios?.length) return;
        const encabezados = ["ID", "Nombre", "Correo", "Rol", "Especialidad", "Telefono", "Completadas", "Canceladas", "Reportes", "Suspendido"];
        const filas = adminCacheData.usuarios.map((u) => [
            u.id,
            `"${(u.nombre || "").replace(/"/g, '""')}"`,
            u.correo,
            u.tipo,
            `"${(u.servicio || "").replace(/"/g, '""')}"`,
            u.telefono || "",
            u.citas_completadas,
            u.citas_canceladas,
            u.reportes_count,
            u.suspendido ? "SI" : "NO"
        ]);
        const csv = [encabezados.join(","), ...filas.map((f) => f.join(","))].join("\n");
        const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `SEROF_Reporte_Administrativo_${new Date().toISOString().split("T")[0]}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        mostrarToast("Archivo CSV exportado correctamente.", "ok");
    };

    // Cerrar modales con botón X
    document.querySelectorAll("[data-close]").forEach((btn) => {
        btn.onclick = () => {
            const modalEl = $(btn.dataset.close);
            if (modalEl?.dataset.noOutside === "true") {
                cerrarModal(btn.dataset.close);
            } else {
                intentarCerrarModalConGuardado(modalEl);
            }
        };
    });

    inicializarGoogleOAuth();
    actualizarInterfazSesion();
});