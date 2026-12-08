const express = require("express");
const { pool, crearNotificacion } = require("../config/db");
const { autenticarToken } = require("../middleware/auth");

const router = express.Router();

// Obtener reseñas de un profesional
router.get("/resenas/:profesionalId", async (req, res) => {
    try {
        const profesionalId = Number(req.params.profesionalId);
        if (!Number.isInteger(profesionalId) || profesionalId <= 0) {
            return res.status(400).json({ error: "ID de profesional inválido." });
        }

        const q = await pool.query(
            `SELECT r.id, r.calificacion, r.comentario, r.creado_en,
                    u.nombre AS cliente_nombre
             FROM resenas r
             JOIN usuarios u ON u.id = r.cliente_id
             WHERE r.profesional_id = $1
             ORDER BY r.id DESC
             LIMIT 100`,
            [profesionalId]
        );

        res.json(q.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error al obtener reseñas." });
    }
});

// Publicar reseña tras confirmar el servicio realizado
router.post("/resenas", autenticarToken, async (req, res) => {
    try {
        if (req.usuario.tipo !== "cliente") {
            return res.status(403).json({ error: "Solo los clientes pueden publicar reseñas." });
        }

        const solicitudId = Number(req.body.solicitud_id);
        const calificacion = Number(req.body.calificacion);
        const comentario = String(req.body.comentario || "").trim();

        if (
            !Number.isInteger(solicitudId) ||
            solicitudId <= 0 ||
            !Number.isInteger(calificacion) ||
            calificacion < 1 ||
            calificacion > 5
        ) {
            return res.status(400).json({ error: "Datos de calificación inválidos." });
        }
        if (comentario.length > 300) {
            return res.status(400).json({ error: "El comentario no puede superar 300 caracteres." });
        }

        const solQ = await pool.query("SELECT * FROM solicitudes WHERE id = $1", [solicitudId]);
        const sol = solQ.rows[0];

        if (!sol || sol.cliente_id !== req.usuario.id) {
            return res.status(403).json({ error: "No tienes permiso para calificar esta solicitud." });
        }
        if (sol.estado !== "completada" || !sol.confirmada_cliente) {
            return res.status(400).json({ error: "Debes confirmar primero que el servicio fue realizado." });
        }

        const yaCalificadaQ = await pool.query(
            "SELECT id FROM resenas WHERE solicitud_id = $1",
            [solicitudId]
        );
        if (yaCalificadaQ.rows.length > 0) {
            return res.status(409).json({ error: "Ya calificaste este servicio anteriormente." });
        }

        const ins = await pool.query(
            `INSERT INTO resenas (solicitud_id, cliente_id, profesional_id, calificacion, comentario)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING *`,
            [solicitudId, req.usuario.id, sol.profesional_id, calificacion, comentario]
        );

        await crearNotificacion(
            sol.profesional_id,
            "Nueva reseña recibida",
            `${req.usuario.nombre} calificó tu servicio con ${calificacion} estrellas.`
        );

        res.status(201).json(ins.rows[0]);
    } catch (err) {
        if (err.code === "23505") {
            return res.status(409).json({ error: "Ya calificaste este servicio anteriormente." });
        }
        console.error(err);
        res.status(500).json({ error: "Error al guardar la reseña." });
    }
});

// Obtener notificaciones del usuario autenticado
router.get("/notificaciones", autenticarToken, async (req, res) => {
    try {
        const q = await pool.query(
            `SELECT id, titulo, mensaje, leida, creado_en
             FROM notificaciones
             WHERE usuario_id = $1
             ORDER BY id DESC
             LIMIT 50`,
            [req.usuario.id]
        );
        res.json(q.rows);
    } catch {
        res.status(500).json({ error: "Error al cargar notificaciones." });
    }
});

// Marcar todas las notificaciones como leídas
router.put("/notificaciones/leer", autenticarToken, async (req, res) => {
    try {
        await pool.query(
            "UPDATE notificaciones SET leida = TRUE WHERE usuario_id = $1 AND leida = FALSE",
            [req.usuario.id]
        );
        res.json({ mensaje: "Notificaciones marcadas como leídas." });
    } catch {
        res.status(500).json({ error: "Error al actualizar notificaciones." });
    }
});

module.exports = router;