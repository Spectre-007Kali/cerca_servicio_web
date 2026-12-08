const express = require("express");
const { pool, crearNotificacion } = require("../config/db");
const { autenticarToken } = require("../middleware/auth");

const router = express.Router();

router.get("/notificaciones", autenticarToken, async (req, res) => {
    try {
        const q = await pool.query(
            `SELECT id, titulo, mensaje, leida, creado_en
             FROM notificaciones
             WHERE usuario_id = $1
             ORDER BY id DESC
             LIMIT 30`,
            [req.usuario.id]
        );
        res.json({ notificaciones: q.rows });
    } catch {
        res.status(500).json({ error: "Error al cargar notificaciones." });
    }
});

router.patch("/notificaciones/:id/leida", autenticarToken, async (req, res) => {
    try {
        const notifId = Number(req.params.id);
        if (!Number.isInteger(notifId) || notifId <= 0) {
            return res.status(400).json({ error: "ID de notificación inválido." });
        }

        const q = await pool.query(
            "UPDATE notificaciones SET leida = TRUE WHERE id = $1 AND usuario_id = $2 RETURNING id",
            [notifId, req.usuario.id]
        );
        if (!q.rows[0]) {
            return res.status(404).json({ error: "Notificación no encontrada." });
        }

        res.json({ ok: true });
    } catch {
        res.status(500).json({ error: "No se pudo marcar como leída." });
    }
});

router.post("/usuarios/:id/reportar", autenticarToken, async (req, res) => {
    try {
        const reportadoId = Number(req.params.id);
        const motivoLimpio = String(req.body.motivo || "Comportamiento indebido").trim().slice(0, 80);
        const detalleLimpio = String(req.body.detalle || "").trim();

        if (!Number.isInteger(reportadoId) || reportadoId <= 0) {
            return res.status(400).json({ error: "ID de usuario inválido." });
        }
        if (reportadoId === Number(req.usuario.id)) {
            return res.status(400).json({ error: "No puedes reportar tu propia cuenta." });
        }
        if (!motivoLimpio || detalleLimpio.length < 5) {
            return res.status(400).json({ error: "Escribe el detalle del reporte (mínimo 5 caracteres)." });
        }
        if (detalleLimpio.length > 300) {
            return res.status(400).json({ error: "El detalle del reporte no puede exceder los 300 caracteres." });
        }

        const existeQ = await pool.query("SELECT id FROM usuarios WHERE id = $1", [reportadoId]);
        if (existeQ.rows.length === 0) {
            return res.status(404).json({ error: "El usuario reportado no existe." });
        }

        await pool.query(
            `INSERT INTO reportes_usuarios (reportante_id, reportado_id, motivo, detalle)
             VALUES ($1, $2, $3, $4)`,
            [req.usuario.id, reportadoId, motivoLimpio, detalleLimpio]
        );

        const cnt = await pool.query(
            "SELECT COUNT(*)::int AS total FROM reportes_usuarios WHERE reportado_id = $1",
            [reportadoId]
        );
        const totalReportes = cnt.rows[0].total;

        const upd = await pool.query(
            `UPDATE usuarios
             SET reportes_count = $1,
                 suspendido = CASE WHEN $1 >= 5 THEN TRUE ELSE suspendido END,
                 motivo_suspension = CASE WHEN $1 >= 5 AND COALESCE(motivo_suspension, '') = ''
                                          THEN 'Suspensión automática por acumulación de reportes'
                                          ELSE motivo_suspension END,
                 token_version = CASE WHEN $1 >= 5 THEN COALESCE(token_version, 1) + 1 ELSE token_version END
             WHERE id = $2
             RETURNING suspendido`,
            [totalReportes, reportadoId]
        );

        await crearNotificacion(
            reportadoId,
            "Aviso de seguridad en tu cuenta",
            "Se ha registrado un reporte sobre tu perfil. Respeta las normas de uso de SEROF."
        );

        res.json({
            mensaje: upd.rows[0]?.suspendido
                ? "Reporte enviado. La cuenta ha sido suspendida automáticamente."
                : "Reporte enviado y registrado para revisión."
        });
    } catch (error) {
        if (error.code === "23505") {
            return res.status(409).json({ error: "Ya habías reportado a este usuario anteriormente." });
        }
        res.status(500).json({ error: "No se pudo procesar el reporte." });
    }
});

module.exports = router;