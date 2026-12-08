const express = require("express");
const crypto = require("crypto");
const { pool, crearNotificacion } = require("../config/db");

const router = express.Router();

function compararSecretoSeguro(recibido, esperado) {
    const bufA = Buffer.from(String(recibido || ""), "utf8");
    const bufB = Buffer.from(String(esperado || ""), "utf8");
    if (bufA.length !== bufB.length || bufA.length === 0) {
        return false;
    }
    return crypto.timingSafeEqual(bufA, bufB);
}

function validarAdmin(req, res, next) {
    const secretoConfigurado = String(process.env.ADMIN_SECRET || "").trim();
    const secretoRecibido = String(req.headers["x-admin-secret"] || "").trim();

    if (!secretoConfigurado) {
        return res.status(503).json({
            error: "El panel administrativo no está habilitado (falta ADMIN_SECRET en el servidor)."
        });
    }
    if (!compararSecretoSeguro(secretoRecibido, secretoConfigurado)) {
        return res.status(401).json({ error: "Clave de administración inválida." });
    }
    next();
}

router.use(validarAdmin);

router.get("/resumen", async (_req, res) => {
    try {
        const [usuariosQ, solicitudesQ, reportesPendQ, suspendidosQ, reportesListaQ, usuariosListaQ] =
            await Promise.all([
                pool.query("SELECT COUNT(*)::int AS total FROM usuarios"),
                pool.query("SELECT COUNT(*)::int AS total FROM solicitudes"),
                pool.query("SELECT COUNT(*)::int AS total FROM reportes_usuarios WHERE resuelto = FALSE"),
                pool.query("SELECT COUNT(*)::int AS total FROM usuarios WHERE suspendido = TRUE"),
                pool.query(`
                    SELECT r.id, r.motivo, r.detalle, r.resuelto, r.creado_en,
                           rep.id AS reportante_id, rep.nombre AS reportante_nombre,
                           obj.id AS reportado_id, obj.nombre AS reportado_nombre,
                           obj.correo AS reportado_correo, obj.suspendido,
                           obj.reportes_count, obj.motivo_suspension
                    FROM reportes_usuarios r
                    JOIN usuarios rep ON rep.id = r.reportante_id
                    JOIN usuarios obj ON obj.id = r.reportado_id
                    ORDER BY r.resuelto ASC, r.id DESC
                    LIMIT 100
                `),
                pool.query(`
                    SELECT u.id, u.nombre, u.correo, u.tipo, u.servicio, u.telefono,
                           u.reportes_count, u.suspendido, u.motivo_suspension,
                           u.aceptado_terminos_en, u.version_terminos, u.creado_en,
                           (SELECT COUNT(*)::int FROM solicitudes s WHERE (s.cliente_id = u.id OR s.profesional_id = u.id) AND s.estado = 'completada') AS citas_completadas,
                           (SELECT COUNT(*)::int FROM solicitudes s WHERE (s.cliente_id = u.id OR s.profesional_id = u.id) AND s.estado = 'cancelada') AS citas_canceladas
                    FROM usuarios u
                    ORDER BY u.id DESC
                    LIMIT 150
                `)
            ]);

        res.json({
            metricas: {
                usuarios: usuariosQ.rows[0].total,
                solicitudes: solicitudesQ.rows[0].total,
                reportesPendientes: reportesPendQ.rows[0].total,
                cuentasSuspendidas: suspendidosQ.rows[0].total
            },
            reportes: reportesListaQ.rows,
            usuarios: usuariosListaQ.rows
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error al cargar el panel administrativo." });
    }
});

router.get("/usuarios/:id/expediente", async (req, res) => {
    try {
        const userId = Number(req.params.id);
        if (!Number.isInteger(userId) || userId <= 0) {
            return res.status(400).json({ error: "ID de usuario inválido." });
        }

        const [uQ, repsQ, statsQ] = await Promise.all([
            pool.query(
                `SELECT id, nombre, correo, tipo, servicio, telefono, reportes_count,
                        suspendido, motivo_suspension, aceptado_terminos_en,
                        version_terminos, creado_en
                 FROM usuarios WHERE id = $1`,
                [userId]
            ),
            pool.query(
                `SELECT r.id, r.motivo, r.detalle, r.resuelto, r.creado_en,
                        rep.nombre AS reportante_nombre
                 FROM reportes_usuarios r
                 JOIN usuarios rep ON rep.id = r.reportante_id
                 WHERE r.reportado_id = $1
                 ORDER BY r.id DESC`,
                [userId]
            ),
            pool.query(
                `SELECT
                    COUNT(*) FILTER (WHERE estado = 'completada')::int AS completadas,
                    COUNT(*) FILTER (WHERE estado = 'cancelada')::int AS canceladas,
                    COUNT(*) FILTER (WHERE estado IN ('pendiente', 'aceptada'))::int AS activas
                 FROM solicitudes
                 WHERE cliente_id = $1 OR profesional_id = $1`,
                [userId]
            )
        ]);

        if (!uQ.rows[0]) {
            return res.status(404).json({ error: "Usuario no encontrado." });
        }

        res.json({
            usuario: uQ.rows[0],
            citas: statsQ.rows[0],
            reportes_recibidos: repsQ.rows
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error al consultar expediente del usuario." });
    }
});

router.put("/usuarios/:id/suspension", async (req, res) => {
    try {
        const userId = Number(req.params.id);
        if (!Number.isInteger(userId) || userId <= 0) {
            return res.status(400).json({ error: "ID de usuario inválido." });
        }

        const suspender = Boolean(req.body.suspendido);
        const motivo = String(req.body.motivo || "").trim().slice(0, 300);

        if (suspender && motivo.length < 4) {
            return res.status(400).json({
                error: "Escribe un motivo breve de suspensión (mínimo 4 caracteres)."
            });
        }

        const q = await pool.query(
            `UPDATE usuarios
             SET suspendido = $1,
                 motivo_suspension = CASE WHEN $1 = TRUE THEN $2 ELSE '' END,
                 token_version = COALESCE(token_version, 1) + 1
             WHERE id = $3
             RETURNING id, nombre, correo, suspendido, motivo_suspension`,
            [suspender, motivo, userId]
        );

        if (!q.rows[0]) {
            return res.status(404).json({ error: "Usuario no encontrado." });
        }

        await crearNotificacion(
            userId,
            suspender ? "Cuenta suspendida" : "Cuenta reactivada",
            suspender
                ? `Tu cuenta fue suspendida por moderación. Motivo: ${motivo}`
                : "Tu cuenta ha sido reactivada por el equipo de moderación."
        );

        res.json({
            mensaje: suspender
                ? `Cuenta de ${q.rows[0].nombre} suspendida.`
                : `Cuenta de ${q.rows[0].nombre} reactivada.`,
            usuario: q.rows[0]
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error al cambiar el estado de suspensión." });
    }
});

router.put("/reportes/:id/resolver", async (req, res) => {
    try {
        const reporteId = Number(req.params.id);
        if (!Number.isInteger(reporteId) || reporteId <= 0) {
            return res.status(400).json({ error: "ID de reporte inválido." });
        }

        const q = await pool.query(
            "UPDATE reportes_usuarios SET resuelto = TRUE WHERE id = $1 RETURNING id",
            [reporteId]
        );
        if (!q.rows[0]) {
            return res.status(404).json({ error: "Reporte no encontrado." });
        }
        res.json({ mensaje: "Reporte marcado como revisado." });
    } catch {
        res.status(500).json({ error: "Error al actualizar reporte." });
    }
});

module.exports = router;