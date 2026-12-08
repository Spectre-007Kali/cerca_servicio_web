const express = require("express");
const { pool, crearNotificacion } = require("../config/db");
const { autenticarToken } = require("../middleware/auth");

const router = express.Router();

router.post("/", autenticarToken, async (req, res) => {
    try {
        if (req.usuario.tipo !== "cliente") {
            return res.status(403).json({ error: "Solo los clientes pueden publicar reseñas." });
        }

        const solicitudId = Number(req.body.solicitudId ?? req.body.solicitud_id);
        const calNum = Number(req.body.calificacion);
        const comentarioLimpio = String(req.body.comentario || "").trim();

        if (!Number.isInteger(solicitudId) || solicitudId <= 0) {
            return res.status(400).json({ error: "ID de solicitud inválido." });
        }
        if (!Number.isInteger(calNum) || calNum < 1 || calNum > 5) {
            return res.status(400).json({ error: "La calificación debe ser entre 1 y 5 estrellas." });
        }
        if (comentarioLimpio.length > 300) {
            return res.status(400).json({ error: "El comentario no puede exceder los 300 caracteres." });
        }

        const q = await pool.query("SELECT * FROM solicitudes WHERE id = $1", [solicitudId]);
        const sol = q.rows[0];
        if (!sol) return res.status(404).json({ error: "Solicitud no encontrada." });

        if (Number(sol.cliente_id) !== Number(req.usuario.id)) {
            return res.status(403).json({ error: "Solo el cliente que solicitó el servicio puede calificarlo." });
        }
        if (sol.estado !== "completada" || !sol.confirmada_cliente) {
            return res.status(400).json({ error: "Debes confirmar primero que el servicio fue realizado." });
        }

        const yaCalificadaQ = await pool.query(
            "SELECT id FROM resenas WHERE solicitud_id = $1",
            [sol.id]
        );
        if (yaCalificadaQ.rows.length > 0) {
            return res.status(409).json({ error: "Ya calificaste este servicio." });
        }

        await pool.query(
            `INSERT INTO resenas (solicitud_id, cliente_id, profesional_id, calificacion, comentario)
             VALUES ($1, $2, $3, $4, $5)`,
            [sol.id, req.usuario.id, sol.profesional_id, calNum, comentarioLimpio]
        );

        await crearNotificacion(
            sol.profesional_id,
            "Nueva reseña recibida",
            `Un cliente te calificó con ${calNum} estrellas.`
        );

        res.status(201).json({ mensaje: "Reseña guardada." });
    } catch (error) {
        if (error.code === "23505") {
            return res.status(409).json({ error: "Ya calificaste este servicio." });
        }
        res.status(500).json({ error: "Error al guardar reseña." });
    }
});

router.get("/profesional/:id", async (req, res) => {
    try {
        const profesionalId = Number(req.params.id);
        if (!Number.isInteger(profesionalId) || profesionalId <= 0) {
            return res.status(400).json({ error: "ID de profesional inválido." });
        }

        const q = await pool.query(
            `SELECT r.id, r.calificacion, r.comentario, r.creado_en, u.nombre AS cliente_nombre
             FROM resenas r
             JOIN usuarios u ON u.id = r.cliente_id
             WHERE r.profesional_id = $1
             ORDER BY r.id DESC
             LIMIT 100`,
            [profesionalId]
        );
        res.json({ resenas: q.rows });
    } catch {
        res.status(500).json({ error: "Error al obtener reseñas." });
    }
});

module.exports = router;