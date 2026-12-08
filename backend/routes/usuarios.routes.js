const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { pool, crearNotificacion } = require("../config/db");
const { autenticarToken } = require("../middleware/auth");
const {
    cifrarTexto,
    descifrarTexto,
    limpiarTelefono10,
    esTelefonoValido10,
    calcularDistanciaKm
} = require("../utils/seguridad");

const router = express.Router();

const uploadsDir = path.join(__dirname, "..", "..", "uploads");
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

const MIME_A_EXT = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp"
};

const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadsDir),
    filename: (req, file, cb) => {
        const ext = MIME_A_EXT[file.mimetype] || ".jpg";
        cb(null, `perfil_${req.usuario.id}_${Date.now()}${ext}`);
    }
});

const upload = multer({
    storage,
    limits: { fileSize: 3 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        if (MIME_A_EXT[file.mimetype]) cb(null, true);
        else cb(new Error("Formato no permitido. Usa JPG, PNG o WebP."));
    }
});

function eliminarArchivoLocalSiExiste(rutaPublica) {
    if (!rutaPublica || typeof rutaPublica !== "string" || !rutaPublica.startsWith("/uploads/")) {
        return;
    }
    const nombreArchivo = path.basename(rutaPublica);
    const rutaCompleta = path.join(uploadsDir, nombreArchivo);
    if (fs.existsSync(rutaCompleta)) {
        try {
            fs.unlinkSync(rutaCompleta);
        } catch {
            // Ignorar errores al limpiar archivo antiguo
        }
    }
}

function esUrlMapsValida(url) {
    if (!url) return true;
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== "https:") return false;
        const host = parsed.hostname.toLowerCase();
        return (
            host === "maps.google.com" ||
            host === "www.google.com" ||
            host === "maps.app.goo.gl" ||
            host === "goo.gl"
        );
    } catch {
        return false;
    }
}

const SINONIMOS_SERVICIO = {
    plomero: ["plomería", "fuga", "tubería", "baño", "agua", "tinaco", "llave"],
    electricista: ["electricidad", "corto", "luz", "cable", "apagador", "centro de carga"],
    refrigeración: ["clima", "aire acondicionado", "minisplit", "refrigerador", "enfriamiento"],
    computación: ["pc", "laptop", "computadora", "formateo", "software", "red", "wifi"],
    celulares: ["teléfono", "pantalla", "batería", "móvil", "celular"],
    carpintería: ["madera", "puerta", "cerradura", "chapa", "mueble", "cerrajería"],
    docente: ["clases", "asesoría", "matemáticas", "inglés", "tareas", "regularización"],
    limpieza: ["aseo", "hogar", "oficina", "jardín", "mantenimiento"]
};

router.get("/profesionales", async (req, res) => {
    try {
        const q = String(req.query.q || "").trim().toLowerCase().slice(0, 100);
        const categoria = String(req.query.categoria || "").trim().toLowerCase().slice(0, 60);
        const orden = String(req.query.orden || "relevancia").trim();
        const soloDisponibles = req.query.soloDisponibles === "1";
        const latCliente = req.query.lat !== undefined ? Number(req.query.lat) : null;
        const lngCliente = req.query.lng !== undefined ? Number(req.query.lng) : null;
        const maxKm = req.query.maxKm ? Number(req.query.maxKm) : 0;

        const sql = await pool.query(`
            SELECT
                u.id, u.nombre, u.servicio, u.descripcion, u.foto_perfil, u.disponible,
                u.latitud, u.longitud,
                COALESCE(ROUND(AVG(r.calificacion)::numeric, 1), 0) AS promedio_calificacion,
                COUNT(DISTINCT r.id)::int AS total_resenas,
                (
                    SELECT COUNT(*)::int FROM solicitudes s
                    WHERE s.profesional_id = u.id AND s.estado = 'completada'
                ) AS trabajos_completados,
                (
                    SELECT r2.comentario FROM resenas r2
                    WHERE r2.profesional_id = u.id AND TRIM(r2.comentario) <> ''
                    ORDER BY r2.id DESC LIMIT 1
                ) AS ultima_resena
            FROM usuarios u
            LEFT JOIN resenas r ON r.profesional_id = u.id
            WHERE u.tipo = 'profesional' AND u.suspendido = FALSE
            GROUP BY u.id
            ORDER BY u.disponible DESC, promedio_calificacion DESC, u.id DESC
        `);

        let lista = sql.rows.map((p) => {
            let distanciaKm = null;
            if (
                latCliente !== null &&
                lngCliente !== null &&
                !Number.isNaN(latCliente) &&
                !Number.isNaN(lngCliente) &&
                p.latitud !== null &&
                p.longitud !== null
            ) {
                distanciaKm = Number(
                    calcularDistanciaKm(latCliente, lngCliente, p.latitud, p.longitud).toFixed(1)
                );
            }
            return {
                id: p.id,
                nombre: p.nombre,
                servicio: p.servicio,
                descripcion: p.descripcion,
                foto_perfil: p.foto_perfil,
                disponible: p.disponible,
                promedio_calificacion: Number(p.promedio_calificacion),
                total_resenas: p.total_resenas,
                trabajos_completados: p.trabajos_completados,
                ultima_resena: p.ultima_resena || "",
                distancia_km: distanciaKm
            };
        });

        if (soloDisponibles) {
            lista = lista.filter((p) => p.disponible);
        }

        if (categoria) {
            lista = lista.filter(
                (p) =>
                    (p.servicio || "").toLowerCase().includes(categoria) ||
                    (p.descripcion || "").toLowerCase().includes(categoria)
            );
        }

        if (q) {
            const palabrasExtra = [];
            for (const [clave, listaSin] of Object.entries(SINONIMOS_SERVICIO)) {
                if (q.includes(clave) || listaSin.some((s) => q.includes(s))) {
                    palabrasExtra.push(clave, ...listaSin);
                }
            }
            lista = lista.filter((p) => {
                const texto = `${p.nombre} ${p.servicio} ${p.descripcion}`.toLowerCase();
                if (texto.includes(q)) return true;
                return palabrasExtra.some((pal) => texto.includes(pal));
            });
        }

        if (maxKm > 0 && !Number.isNaN(maxKm)) {
            lista = lista.filter((p) => p.distancia_km !== null && p.distancia_km <= maxKm);
        }

        if (orden === "calificacion") {
            lista.sort((a, b) => b.promedio_calificacion - a.promedio_calificacion || b.trabajos_completados - a.trabajos_completados);
        } else if (orden === "cercania") {
            lista.sort((a, b) => (a.distancia_km ?? 9999) - (b.distancia_km ?? 9999));
        } else if (orden === "disponibles") {
            lista.sort((a, b) => Number(b.disponible) - Number(a.disponible) || b.promedio_calificacion - a.promedio_calificacion);
        }

        res.json(lista);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error al consultar especialistas." });
    }
});

router.get("/perfil", autenticarToken, async (req, res) => {
    try {
        const q = await pool.query(
            `SELECT id, nombre, correo, tipo, servicio, descripcion, ubicacion,
                    latitud, longitud, maps_url, telefono, foto_perfil, disponible,
                    aceptado_terminos_en, version_terminos, creado_en
             FROM usuarios WHERE id = $1`,
            [req.usuario.id]
        );
        const u = q.rows[0];
        if (!u) return res.status(404).json({ error: "Usuario no encontrado." });

        u.ubicacion = descifrarTexto(u.ubicacion);
        u.maps_url = descifrarTexto(u.maps_url);

        if (u.tipo === "profesional") {
            const statsQ = await pool.query(
                `SELECT
                    COUNT(*) FILTER (WHERE estado = 'completada')::int AS completadas,
                    COUNT(*) FILTER (WHERE estado = 'pendiente')::int AS pendientes,
                    COUNT(*) FILTER (WHERE estado = 'aceptada')::int AS activas
                 FROM solicitudes WHERE profesional_id = $1`,
                [u.id]
            );
            const revQ = await pool.query(
                `SELECT COALESCE(ROUND(AVG(calificacion)::numeric, 1), 0) AS promedio,
                        COUNT(*)::int AS total
                 FROM resenas WHERE profesional_id = $1`,
                [u.id]
            );
            u.estadisticas = {
                ...statsQ.rows[0],
                promedio: Number(revQ.rows[0].promedio),
                total_resenas: revQ.rows[0].total
            };
        }

        res.json(u);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error al cargar el perfil." });
    }
});

router.put("/perfil", autenticarToken, async (req, res) => {
    try {
        const nombre = String(req.body.nombre || "").trim();
        const telLimpio = limpiarTelefono10(req.body.telefono);
        const servicio = String(req.body.servicio || "").trim();
        const descripcion = String(req.body.descripcion || "").trim();
        const ubicacion = String(req.body.ubicacion || "").trim();
        const mapsUrl = String(req.body.maps_url || "").trim();
        const lat = req.body.latitud !== "" && req.body.latitud !== null && req.body.latitud !== undefined
            ? Number(req.body.latitud)
            : null;
        const lng = req.body.longitud !== "" && req.body.longitud !== null && req.body.longitud !== undefined
            ? Number(req.body.longitud)
            : null;

        if (nombre.length < 2 || nombre.length > 100) {
            return res.status(400).json({ error: "El nombre completo debe tener entre 2 y 100 caracteres." });
        }
        if (!esTelefonoValido10(telLimpio)) {
            return res.status(400).json({
                error: "El teléfono WhatsApp es obligatorio y debe tener exactamente 10 dígitos."
            });
        }
        if (servicio.length > 80) {
            return res.status(400).json({ error: "La especialidad no puede exceder 80 caracteres." });
        }
        if (descripcion.length > 500) {
            return res.status(400).json({ error: "La descripción no puede exceder 500 caracteres." });
        }
        if (ubicacion.length > 250) {
            return res.status(400).json({ error: "La dirección no puede exceder 250 caracteres." });
        }
        if (mapsUrl.length > 400 || !esUrlMapsValida(mapsUrl)) {
            return res.status(400).json({ error: "El enlace de ubicación debe ser una URL válida de Google Maps (https://)." });
        }
        if (lat !== null && (Number.isNaN(lat) || lat < -90 || lat > 90)) {
            return res.status(400).json({ error: "Latitud geográfica inválida." });
        }
        if (lng !== null && (Number.isNaN(lng) || lng < -180 || lng > 180)) {
            return res.status(400).json({ error: "Longitud geográfica inválida." });
        }

        const q = await pool.query(
            `UPDATE usuarios
             SET nombre = $1,
                 telefono = $2,
                 servicio = CASE WHEN tipo = 'profesional' THEN $3 ELSE servicio END,
                 descripcion = CASE WHEN tipo = 'profesional' THEN $4 ELSE descripcion END,
                 ubicacion = $5,
                 latitud = $6,
                 longitud = $7,
                 maps_url = $8
             WHERE id = $9
             RETURNING id, nombre, correo, tipo, servicio, descripcion, ubicacion,
                       latitud, longitud, maps_url, telefono, foto_perfil, disponible`,
            [
                nombre,
                telLimpio,
                servicio,
                descripcion,
                cifrarTexto(ubicacion),
                lat,
                lng,
                cifrarTexto(mapsUrl),
                req.usuario.id
            ]
        );

        const actualizado = q.rows[0];
        actualizado.ubicacion = descifrarTexto(actualizado.ubicacion);
        actualizado.maps_url = descifrarTexto(actualizado.maps_url);
        res.json(actualizado);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error al actualizar el perfil." });
    }
});

router.post("/perfil/foto", autenticarToken, (req, res) => {
    upload.single("foto")(req, res, async (errUpload) => {
        if (errUpload) {
            if (errUpload.code === "LIMIT_FILE_SIZE") {
                return res.status(400).json({ error: "La imagen excede el tamaño máximo permitido de 3 MB." });
            }
            return res.status(400).json({ error: errUpload.message || "Archivo de imagen inválido." });
        }

        try {
            if (!req.file) {
                return res.status(400).json({ error: "No se recibió ninguna imagen válida." });
            }

            const prevQ = await pool.query("SELECT foto_perfil FROM usuarios WHERE id = $1", [req.usuario.id]);
            const fotoAnterior = prevQ.rows[0]?.foto_perfil;

            const rutaPublica = `/uploads/${req.file.filename}`;
            await pool.query("UPDATE usuarios SET foto_perfil = $1 WHERE id = $2", [
                rutaPublica,
                req.usuario.id
            ]);

            eliminarArchivoLocalSiExiste(fotoAnterior);
            res.json({ foto_perfil: rutaPublica });
        } catch (err) {
            console.error(err);
            res.status(500).json({ error: "Error al subir la fotografía." });
        }
    });
});

router.put("/disponibilidad", autenticarToken, async (req, res) => {
    try {
        if (req.usuario.tipo !== "profesional") {
            return res.status(403).json({ error: "Solo los profesionales pueden cambiar su disponibilidad." });
        }
        const disponible = Boolean(req.body.disponible);
        await pool.query("UPDATE usuarios SET disponible = $1 WHERE id = $2", [
            disponible,
            req.usuario.id
        ]);
        res.json({ disponible });
    } catch {
        res.status(500).json({ error: "Error al actualizar disponibilidad." });
    }
});

router.post("/reportar", autenticarToken, async (req, res) => {
    try {
        const reportadoId = Number(req.body.reportado_id);
        const motivo = String(req.body.motivo || "").trim().slice(0, 80);
        const detalle = String(req.body.detalle || "").trim();

        if (!Number.isInteger(reportadoId) || reportadoId <= 0 || reportadoId === req.usuario.id) {
            return res.status(400).json({ error: "Usuario reportado inválido." });
        }
        if (!motivo || detalle.length < 5 || detalle.length > 300) {
            return res.status(400).json({ error: "Describe el motivo con al menos 5 caracteres (máx. 300)." });
        }

        const existeQ = await pool.query("SELECT id FROM usuarios WHERE id = $1", [reportadoId]);
        if (existeQ.rows.length === 0) {
            return res.status(404).json({ error: "El usuario reportado no existe." });
        }

        await pool.query(
            `INSERT INTO reportes_usuarios (reportante_id, reportado_id, motivo, detalle)
             VALUES ($1, $2, $3, $4)`,
            [req.usuario.id, reportadoId, motivo, detalle]
        );

        const upd = await pool.query(
            `UPDATE usuarios
             SET reportes_count = reportes_count + 1,
                 suspendido = CASE WHEN reportes_count + 1 >= 5 THEN TRUE ELSE suspendido END,
                 motivo_suspension = CASE WHEN reportes_count + 1 >= 5 AND COALESCE(motivo_suspension, '') = ''
                                          THEN 'Suspensión automática por acumulación de reportes'
                                          ELSE motivo_suspension END,
                 token_version = CASE WHEN reportes_count + 1 >= 5 THEN COALESCE(token_version, 1) + 1 ELSE token_version END
             WHERE id = $1
             RETURNING reportes_count, suspendido`,
            [reportadoId]
        );

        await crearNotificacion(
            reportadoId,
            "Aviso de seguridad en tu cuenta",
            "Se ha registrado un reporte sobre tu perfil. Respeta las normas de uso de SEROF."
        );

        res.json({
            mensaje: upd.rows[0]?.suspendido
                ? "Reporte enviado. La cuenta ha sido suspendida automáticamente."
                : "Reporte registrado y enviado a moderación."
        });
    } catch (err) {
        if (err.code === "23505") {
            return res.status(409).json({ error: "Ya habías reportado anteriormente a este usuario." });
        }
        console.error(err);
        res.status(500).json({ error: "Error al registrar el reporte." });
    }
});

router.get("/mis-datos-arco", autenticarToken, async (req, res) => {
    try {
        const uQ = await pool.query(
            `SELECT id, nombre, correo, tipo, servicio, descripcion, ubicacion,
                    latitud, longitud, maps_url, telefono, disponible,
                    aceptado_terminos_en, version_terminos, creado_en
             FROM usuarios WHERE id = $1`,
            [req.usuario.id]
        );
        const u = uQ.rows[0];
        if (!u) return res.status(404).json({ error: "Usuario no encontrado." });

        u.ubicacion = descifrarTexto(u.ubicacion);
        u.maps_url = descifrarTexto(u.maps_url);

        const solQ = await pool.query(
            `SELECT id, cliente_id, profesional_id, descripcion, fecha, hora, estado, creado_en
             FROM solicitudes WHERE cliente_id = $1 OR profesional_id = $1 ORDER BY id DESC`,
            [req.usuario.id]
        );
        const resQ = await pool.query(
            `SELECT id, solicitud_id, calificacion, comentario, creado_en
             FROM resenas WHERE cliente_id = $1 OR profesional_id = $1 ORDER BY id DESC`,
            [req.usuario.id]
        );

        res.json({
            exportado_en: new Date().toISOString(),
            titular: u,
            historial_solicitudes: solQ.rows,
            resenas_vinculadas: resQ.rows
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error al generar exportación de datos personales." });
    }
});

router.delete("/cuenta", autenticarToken, async (req, res) => {
    try {
        const prevQ = await pool.query("SELECT foto_perfil FROM usuarios WHERE id = $1", [req.usuario.id]);
        const fotoAnterior = prevQ.rows[0]?.foto_perfil;

        await pool.query("DELETE FROM usuarios WHERE id = $1", [req.usuario.id]);
        eliminarArchivoLocalSiExiste(fotoAnterior);

        res.json({ mensaje: "Tu cuenta y todos tus datos han sido eliminados permanentemente." });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "No se pudo eliminar la cuenta." });
    }
});

module.exports = router;