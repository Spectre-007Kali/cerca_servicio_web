const express = require("express");
const { pool, crearNotificacion } = require("../config/db");
const { autenticarToken } = require("../middleware/auth");

const router = express.Router();

router.post("/", autenticarToken, async (req, res) => {
    try {
        const { solicitudId, calificacion, comentario } = req.body;
        const calNum = Number(calificacion);
        if (!Number.isInteger(calNum) || calNum < 1 || calNum > 5) {
            return res.status(400).json({ error: "La calificación debe ser entre 1 y 5 estrellas." });
        }

        const q = await pool.query("SELECT * FROM solicitudes WHERE id = $1", [solicitudId]);
        const sol = q.rows[0];
        if (!sol) return res.status(404).json({ error: "Solicitud no encontrada." });

        if (Number(sol.cliente_id) !== Number(req.usuario.id)) {
            return res.status(403).json({ error: "Solo el cliente que solicitó el servicio puede calificarlo." });
        }
        if (sol.estado !== "completada") {
            return res.status(400).json({ error: "Solo puedes calificar servicios marcados como completados." });
        }

        await pool.query(`
            INSERT INTO resenas (solicitud_id, cliente_id, profesional_id, calificacion, comentario)
            VALUES ($1, $2, $3, $4, $5)
        `, [sol.id, req.usuario.id, sol.profesional_id, calNum, comentario || ""]);

        await crearNotificacion(
            sol.profesional_id,
            "Nueva reseña recibida",
            `Un cliente te calificó con ${calNum} estrellas.`
        );

        res.status(201).json({ mensaje: "Reseña guardada." });
    } catch (error) {
        if (error.code === "23505") {
            return res.status(400).json({ error: "Ya calificaste este servicio." });
        }
        res.status(500).json({ error: "Error al guardar reseña." });
    }
});

router.get("/profesional/:id", async (req, res) => {
    try {
        const q = await pool.query(`
            SELECT r.*, u.nombre AS cliente_nombre
            FROM resenas r
            JOIN usuarios u ON u.id = r.cliente_id
            WHERE r.profesional_id = $1
            ORDER BY r.id DESC
        `, [req.params.id]);
        res.json({ resenas: q.rows });
    } catch (error) {
        res.status(500).json({ error: "Error al obtener reseñas." });
    }
});

module.exports = router;