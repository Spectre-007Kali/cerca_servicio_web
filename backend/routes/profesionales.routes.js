const express = require("express");
const { pool } = require("../config/db");
const { autenticarToken } = require("../middleware/auth");

const router = express.Router();

router.get("/", async (_req, res) => {
    try {
        const q = await pool.query(`
            SELECT u.id, u.nombre, u.servicio, u.latitud, u.longitud,
                   u.descripcion, u.foto_perfil, u.disponible,
                   COALESCE(ROUND(AVG(r.calificacion)::numeric, 1), 0) AS promedio_calificacion,
                   COUNT(r.id)::int AS total_resenas
            FROM usuarios u
            LEFT JOIN resenas r ON r.profesional_id = u.id
            WHERE u.tipo = 'profesional' AND u.suspendido = FALSE
            GROUP BY u.id
            ORDER BY u.disponible DESC, promedio_calificacion DESC, u.id DESC
        `);
        res.json({ profesionales: q.rows });
    } catch {
        res.status(500).json({ error: "Error al obtener profesionales." });
    }
});

router.patch("/disponibilidad", autenticarToken, async (req, res) => {
    try {
        if (req.usuario.tipo !== "profesional") {
            return res.status(403).json({ error: "Solo los profesionales pueden cambiar su disponibilidad." });
        }
        const disp = Boolean(req.body.disponible);
        await pool.query(
            "UPDATE usuarios SET disponible = $1 WHERE id = $2 AND tipo = 'profesional'",
            [disp, req.usuario.id]
        );
        res.json({ disponible: disp });
    } catch {
        res.status(500).json({ error: "No se pudo cambiar la disponibilidad." });
    }
});

router.get("/:id/horas-ocupadas", async (req, res) => {
    try {
        const profesionalId = Number(req.params.id);
        const fecha = String(req.query.fecha || "").trim();

        if (!Number.isInteger(profesionalId) || profesionalId <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
            return res.status(400).json({ error: "Parámetros de profesional o fecha inválidos." });
        }

        const q = await pool.query(
            `SELECT hora FROM solicitudes
             WHERE profesional_id = $1 AND fecha = $2 AND estado IN ('pendiente', 'aceptada')`,
            [profesionalId, fecha]
        );
        res.json({ horasOcupadas: q.rows.map((r) => r.hora) });
    } catch {
        res.status(500).json({ error: "Error al consultar agenda." });
    }
});

module.exports = router;