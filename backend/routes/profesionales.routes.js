const express = require("express");
const { pool } = require("../config/db");
const { autenticarToken } = require("../middleware/auth");

const router = express.Router();

router.get("/", async (req, res) => {
    try {
        const q = await pool.query(`
            SELECT u.id, u.nombre, u.servicio, u.latitud, u.longitud,
                   u.telefono, u.descripcion, u.foto_perfil, u.disponible,
                   COALESCE(AVG(r.calificacion), 0) AS promedio_calificacion,
                   COUNT(r.id)::int AS total_resenas
            FROM usuarios u
            LEFT JOIN resenas r ON r.profesional_id = u.id
            WHERE u.tipo = 'profesional' AND u.suspendido = FALSE
            GROUP BY u.id
            ORDER BY u.disponible DESC, promedio_calificacion DESC, u.id DESC
        `);
        res.json({ profesionales: q.rows });
    } catch (error) {
        res.status(500).json({ error: "Error al obtener profesionales." });
    }
});

router.patch("/disponibilidad", autenticarToken, async (req, res) => {
    try {
        const disp = Boolean(req.body.disponible);
        await pool.query(
            "UPDATE usuarios SET disponible = $1 WHERE id = $2 AND tipo = 'profesional'",
            [disp, req.usuario.id]
        );
        res.json({ disponible: disp });
    } catch (error) {
        res.status(500).json({ error: "No se pudo cambiar la disponibilidad." });
    }
});

router.get("/:id/horas-ocupadas", async (req, res) => {
    try {
        const { fecha } = req.query;
        const q = await pool.query(`
            SELECT hora FROM solicitudes
            WHERE profesional_id = $1 AND fecha = $2 AND estado IN ('pendiente', 'aceptada')
        `, [req.params.id, fecha]);
        res.json({ horasOcupadas: q.rows.map(r => r.hora) });
    } catch (error) {
        res.status(500).json({ error: "Error al consultar agenda." });
    }
});

module.exports = router;