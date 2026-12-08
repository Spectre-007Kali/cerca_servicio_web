const express = require("express");
const { pool } = require("../config/db");
const { autenticarToken } = require("../middleware/auth");

const router = express.Router();

router.get("/notificaciones", autenticarToken, async (req, res) => {
    try {
        const q = await pool.query(
            "SELECT * FROM notificaciones WHERE usuario_id = $1 ORDER BY id DESC LIMIT 30",
            [req.usuario.id]
        );
        res.json({ notificaciones: q.rows });
    } catch (error) {
        res.status(500).json({ error: "Error al cargar notificaciones." });
    }
});

router.patch("/notificaciones/:id/leida", autenticarToken, async (req, res) => {
    try {
        await pool.query(
            "UPDATE notificaciones SET leida = TRUE WHERE id = $1 AND usuario_id = $2",
            [req.params.id, req.usuario.id]
        );
        res.json({ ok: true });
    } catch (error) {
        res.status(500).json({ error: "No se pudo marcar como leída." });
    }
});

router.post("/usuarios/:id/reportar", autenticarToken, async (req, res) => {
    try {
        const reportadoId = Number(req.params.id);
        const { motivo, detalle } = req.body;
        const detalleLimpio = String(detalle || "").trim();

        if (!Number.isInteger(reportadoId) || reportadoId === Number(req.usuario.id)) {
            return res.status(400).json({ error: "No puedes reportar tu propia cuenta." });
        }
        if (!detalleLimpio) {
            return res.status(400).json({ error: "Escribe el detalle del reporte." });
        }
        if (detalleLimpio.length > 300) {
            return res.status(400).json({ error: "El detalle del reporte no puede exceder los 300 caracteres." });
        }

        await pool.query(`
            INSERT INTO reportes_usuarios (reportante_id, reportado_id, motivo, detalle)
            VALUES ($1, $2, $3, $4)
        `, [req.usuario.id, reportadoId, motivo || "Comportamiento indebido", detalleLimpio]);

        const cnt = await pool.query(
            "SELECT COUNT(*)::int AS total FROM reportes_usuarios WHERE reportado_id = $1",
            [reportadoId]
        );
        await pool.query("UPDATE usuarios SET reportes_count = $1 WHERE id = $2", [cnt.rows[0].total, reportadoId]);

        res.json({ mensaje: "Reporte enviado y registrado para revisión." });
    } catch (error) {
        if (error.code === "23505") {
            return res.status(400).json({ error: "Ya habías reportado a este usuario anteriormente." });
        }
        res.status(500).json({ error: "No se pudo procesar el reporte." });
    }
});

module.exports = router;