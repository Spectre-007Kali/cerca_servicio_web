const express = require("express");
const { pool, crearNotificacion } = require("../config/db");
const { autenticarToken } = require("../middleware/auth");
const { descifrarTexto, esTelefonoValido10 } = require("../utils/seguridad");

const router = express.Router();

const HORARIOS_DIA = [
    "05:00", "06:00", "07:00", "08:00", "09:00", "10:00",
    "11:00", "12:00", "13:00", "14:00", "15:00", "16:00",
    "17:00", "18:00", "19:00", "20:00", "21:00", "22:00"
];

const MAX_REAGENDADAS = 2;

function obtenerAhoraMexico() {
    const partes = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Mexico_City",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
    }).formatToParts(new Date());

    const map = Object.fromEntries(partes.map((p) => [p.type, p.value]));
    const hoyStr = `${map.year}-${map.month}-${map.day}`;
    const horaActualMin = Number(map.hour) * 60 + Number(map.minute);
    return { hoyStr, horaActualMin };
}

function validarFechaYHoraFutura(fecha, hora) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !HORARIOS_DIA.includes(hora)) {
        return "Selecciona una fecha y horario válidos (05:00 a 22:00).";
    }

    const { hoyStr, horaActualMin } = obtenerAhoraMexico();
    const [hh, mm] = hora.split(":").map(Number);
    const slotMin = hh * 60 + mm;

    if (fecha < hoyStr) {
        return "No puedes seleccionar una fecha pasada.";
    }
    if (fecha === hoyStr && slotMin <= horaActualMin + 30) {
        return "Debes elegir un horario con al menos 30 minutos de anticipación.";
    }

    const limiteMax = new Date(`${hoyStr}T00:00:00Z`);
    limiteMax.setUTCDate(limiteMax.getUTCDate() + 30);
    const maxStr = limiteMax.toISOString().split("T")[0];
    if (fecha > maxStr) {
        return "Solo puedes agendar citas con hasta 30 días de anticipación.";
    }

    return null;
}

router.get("/disponibilidad/:profesionalId", async (req, res) => {
    try {
        const profesionalId = Number(req.params.profesionalId);
        const fecha = String(req.query.fecha || "").trim();

        if (!Number.isInteger(profesionalId) || profesionalId <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
            return res.status(400).json({ error: "Parámetros de fecha o profesional inválidos." });
        }

        const ocupadasQ = await pool.query(
            `SELECT hora FROM solicitudes
             WHERE profesional_id = $1
               AND fecha = $2
               AND estado IN ('pendiente', 'aceptada')`,
            [profesionalId, fecha]
        );
        const horasOcupadas = new Set(ocupadasQ.rows.map((r) => r.hora));

        const { hoyStr, horaActualMin } = obtenerAhoraMexico();

        const slots = HORARIOS_DIA.map((h) => {
            const [hh, mm] = h.split(":").map(Number);
            const slotMin = hh * 60 + mm;

            if (fecha < hoyStr) {
                return { hora: h, disponible: false, motivo: "Fecha pasada" };
            }
            if (fecha === hoyStr && slotMin <= horaActualMin + 30) {
                return { hora: h, disponible: false, motivo: "Horario pasado" };
            }
            if (horasOcupadas.has(h)) {
                return { hora: h, disponible: false, motivo: "Ocupado" };
            }
            return { hora: h, disponible: true, motivo: "" };
        });

        res.json({ fecha, slots });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error al consultar horarios disponibles." });
    }
});

router.post("/", autenticarToken, async (req, res) => {
    try {
        if (req.usuario.tipo !== "cliente") {
            return res.status(403).json({ error: "Solo las cuentas de cliente pueden solicitar citas." });
        }

        const cliQ = await pool.query("SELECT telefono FROM usuarios WHERE id = $1", [req.usuario.id]);
        if (!esTelefonoValido10(cliQ.rows[0]?.telefono)) {
            return res.status(400).json({
                error: "Completa tu teléfono WhatsApp de 10 dígitos en Mi Perfil antes de solicitar un servicio."
            });
        }

        const profesionalId = Number(req.body.profesional_id);
        const fecha = String(req.body.fecha || "").trim();
        const hora = String(req.body.hora || "").trim();
        const descripcion = String(req.body.descripcion || "").trim();

        if (!Number.isInteger(profesionalId) || profesionalId <= 0) {
            return res.status(400).json({ error: "Especialista inválido." });
        }

        const errorHorario = validarFechaYHoraFutura(fecha, hora);
        if (errorHorario) {
            return res.status(400).json({ error: errorHorario });
        }

        if (descripcion.length < 5 || descripcion.length > 500) {
            return res.status(400).json({ error: "La descripción debe tener entre 5 y 500 caracteres." });
        }

        if (profesionalId === req.usuario.id) {
            return res.status(400).json({ error: "No puedes enviarte una solicitud a ti mismo." });
        }

        const profQ = await pool.query(
            "SELECT id, nombre, disponible, suspendido, telefono FROM usuarios WHERE id = $1 AND tipo = 'profesional'",
            [profesionalId]
        );
        const prof = profQ.rows[0];
        if (!prof || prof.suspendido || !prof.disponible) {
            return res.status(400).json({ error: "El especialista no está disponible en este momento." });
        }

        const choqueQ = await pool.query(
            `SELECT id FROM solicitudes
             WHERE profesional_id = $1 AND fecha = $2 AND hora = $3
               AND estado IN ('pendiente', 'aceptada')`,
            [profesionalId, fecha, hora]
        );
        if (choqueQ.rows.length > 0) {
            return res.status(409).json({ error: "Ese horario ya fue reservado por otro cliente." });
        }

        const ins = await pool.query(
            `INSERT INTO solicitudes (cliente_id, profesional_id, descripcion, fecha, hora, estado)
             VALUES ($1, $2, $3, $4, $5, 'pendiente')
             RETURNING *`,
            [req.usuario.id, profesionalId, descripcion, fecha, hora]
        );

        await crearNotificacion(
            profesionalId,
            "Nueva solicitud de servicio",
            `${req.usuario.nombre} solicitó una cita para el ${fecha} a las ${hora}.`
        );

        res.status(201).json(ins.rows[0]);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error al crear la solicitud." });
    }
});

router.get("/mias", autenticarToken, async (req, res) => {
    try {
        const uid = req.usuario.id;
        const q = await pool.query(
            `SELECT
                s.*,
                c.nombre AS cliente_nombre, c.telefono AS cliente_telefono,
                c.ubicacion AS cliente_ubicacion, c.maps_url AS cliente_maps_url,
                p.nombre AS profesional_nombre, p.servicio AS profesional_servicio,
                p.telefono AS profesional_telefono, p.ubicacion AS profesional_ubicacion,
                p.maps_url AS profesional_maps_url,
                r.id AS resena_id
             FROM solicitudes s
             JOIN usuarios c ON c.id = s.cliente_id
             JOIN usuarios p ON p.id = s.profesional_id
             LEFT JOIN resenas r ON r.solicitud_id = s.id
             WHERE (s.cliente_id = $1 AND s.oculta_cliente = FALSE)
                OR (s.profesional_id = $1 AND s.oculta_profesional = FALSE)
             ORDER BY s.id DESC`,
            [uid]
        );

        const filas = q.rows.map((s) => {
            const activa = s.estado === "pendiente" || s.estado === "aceptada";
            return {
                ...s,
                cliente_telefono: activa ? s.cliente_telefono : "",
                cliente_ubicacion: activa ? descifrarTexto(s.cliente_ubicacion) : "",
                cliente_maps_url: activa ? descifrarTexto(s.cliente_maps_url) : "",
                profesional_telefono: activa ? s.profesional_telefono : "",
                profesional_ubicacion: activa ? descifrarTexto(s.profesional_ubicacion) : "",
                profesional_maps_url: activa ? descifrarTexto(s.profesional_maps_url) : ""
            };
        });

        res.json(filas);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error al cargar solicitudes." });
    }
});

router.put("/:id/reagendar", autenticarToken, async (req, res) => {
    try {
        const solId = Number(req.params.id);
        if (!Number.isInteger(solId) || solId <= 0) {
            return res.status(400).json({ error: "ID de solicitud inválido." });
        }

        const nuevaFecha = String(req.body.fecha || "").trim();
        const nuevaHora = String(req.body.hora || "").trim();

        const errorHorario = validarFechaYHoraFutura(nuevaFecha, nuevaHora);
        if (errorHorario) {
            return res.status(400).json({ error: errorHorario });
        }

        const q = await pool.query("SELECT * FROM solicitudes WHERE id = $1", [solId]);
        const sol = q.rows[0];
        if (!sol) return res.status(404).json({ error: "Solicitud no encontrada." });

        const uid = req.usuario.id;
        if (uid !== sol.cliente_id && uid !== sol.profesional_id) {
            return res.status(403).json({ error: "No autorizado." });
        }
        if (sol.estado !== "pendiente" && sol.estado !== "aceptada") {
            return res.status(400).json({ error: "Solo se pueden reagendar solicitudes activas." });
        }
        if (Number(sol.reagendada_conteo || 0) >= MAX_REAGENDADAS) {
            return res.status(400).json({
                error: `Esta cita alcanzó el límite máximo de ${MAX_REAGENDADAS} reagendamientos.`
            });
        }

        const choqueQ = await pool.query(
            `SELECT id FROM solicitudes
             WHERE profesional_id = $1 AND fecha = $2 AND hora = $3
               AND id <> $4 AND estado IN ('pendiente', 'aceptada')`,
            [sol.profesional_id, nuevaFecha, nuevaHora, solId]
        );
        if (choqueQ.rows.length > 0) {
            return res.status(409).json({ error: "El nuevo horario elegido ya está ocupado." });
        }

        const upd = await pool.query(
            `UPDATE solicitudes
             SET fecha = $1,
                 hora = $2,
                 reagendada_conteo = COALESCE(reagendada_conteo, 0) + 1
             WHERE id = $3
             RETURNING *`,
            [nuevaFecha, nuevaHora, solId]
        );

        const destino = uid === sol.cliente_id ? sol.profesional_id : sol.cliente_id;
        await crearNotificacion(
            destino,
            "Cita reagendada",
            `${req.usuario.nombre} cambió la cita #${solId} al ${nuevaFecha} a las ${nuevaHora}.`
        );

        res.json({ mensaje: "Cita reagendada correctamente.", solicitud: upd.rows[0] });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error al reagendar la cita." });
    }
});

router.put("/:id/estado", autenticarToken, async (req, res) => {
    try {
        const solId = Number(req.params.id);
        if (!Number.isInteger(solId) || solId <= 0) {
            return res.status(400).json({ error: "ID de solicitud inválido." });
        }

        const nuevoEstado = String(req.body.estado || "").trim();
        const motivoCancelacion = String(req.body.motivo_cancelacion || "").trim().slice(0, 300);

        const q = await pool.query("SELECT * FROM solicitudes WHERE id = $1", [solId]);
        const sol = q.rows[0];
        if (!sol) return res.status(404).json({ error: "Solicitud no encontrada." });

        const uid = req.usuario.id;
        const esCliente = uid === sol.cliente_id;
        const esProf = uid === sol.profesional_id;

        if (!esCliente && !esProf) {
            return res.status(403).json({ error: "No tienes permiso sobre esta solicitud." });
        }

        if (nuevoEstado === "aceptada") {
            if (!esProf || sol.estado !== "pendiente") {
                return res.status(400).json({ error: "Solo el profesional puede aceptar solicitudes pendientes." });
            }
            const profQ = await pool.query("SELECT telefono FROM usuarios WHERE id = $1", [uid]);
            if (!esTelefonoValido10(profQ.rows[0]?.telefono)) {
                return res.status(400).json({
                    error: "Debes registrar tu teléfono WhatsApp de 10 dígitos en Mi Perfil antes de aceptar citas."
                });
            }
        } else if (nuevoEstado === "completada") {
            if (!esProf || sol.estado !== "aceptada") {
                return res.status(400).json({ error: "Solo se pueden completar citas previamente aceptadas." });
            }
        } else if (nuevoEstado === "cancelada") {
            if (sol.estado !== "pendiente" && sol.estado !== "aceptada") {
                return res.status(400).json({ error: "Esta solicitud ya no puede cancelarse." });
            }
        } else {
            return res.status(400).json({ error: "Estado inválido." });
        }

        const upd = await pool.query(
            `UPDATE solicitudes
             SET estado = $1,
                 motivo_cancelacion = CASE WHEN $1 = 'cancelada' THEN $2 ELSE motivo_cancelacion END
             WHERE id = $3
             RETURNING *`,
            [nuevoEstado, motivoCancelacion, solId]
        );

        const destinoNotif = esProf ? sol.cliente_id : sol.profesional_id;
        const extraMotivo = nuevoEstado === "cancelada" && motivoCancelacion ? ` Motivo: ${motivoCancelacion}` : "";
        await crearNotificacion(
            destinoNotif,
            `Solicitud ${nuevoEstado}`,
            `La cita del ${sol.fecha} (${sol.hora}) cambió a estado: ${nuevoEstado}.${extraMotivo}`
        );

        res.json(upd.rows[0]);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error al actualizar la solicitud." });
    }
});

router.put("/:id/confirmar-cliente", autenticarToken, async (req, res) => {
    try {
        const solId = Number(req.params.id);
        if (!Number.isInteger(solId) || solId <= 0) {
            return res.status(400).json({ error: "ID de solicitud inválido." });
        }

        const q = await pool.query("SELECT * FROM solicitudes WHERE id = $1", [solId]);
        const sol = q.rows[0];

        if (!sol || sol.cliente_id !== req.usuario.id) {
            return res.status(403).json({ error: "No autorizado." });
        }
        if (sol.estado !== "completada") {
            return res.status(400).json({ error: "El profesional debe marcar primero el servicio como completado." });
        }

        await pool.query("UPDATE solicitudes SET confirmada_cliente = TRUE WHERE id = $1", [solId]);
        res.json({ mensaje: "Servicio confirmado. Ya puedes calificar al especialista." });
    } catch {
        res.status(500).json({ error: "Error al confirmar realización del servicio." });
    }
});

router.delete("/:id/ocultar", autenticarToken, async (req, res) => {
    try {
        const solId = Number(req.params.id);
        if (!Number.isInteger(solId) || solId <= 0) {
            return res.status(400).json({ error: "ID de solicitud inválido." });
        }

        const q = await pool.query("SELECT * FROM solicitudes WHERE id = $1", [solId]);
        const sol = q.rows[0];
        if (!sol) return res.status(404).json({ error: "Solicitud no encontrada." });

        if (sol.estado !== "completada" && sol.estado !== "cancelada") {
            return res.status(400).json({ error: "Solo puedes eliminar registros del historial finalizado." });
        }

        const uid = req.usuario.id;
        if (uid === sol.cliente_id) {
            await pool.query("UPDATE solicitudes SET oculta_cliente = TRUE WHERE id = $1", [solId]);
        } else if (uid === sol.profesional_id) {
            await pool.query("UPDATE solicitudes SET oculta_profesional = TRUE WHERE id = $1", [solId]);
        } else {
            return res.status(403).json({ error: "No autorizado." });
        }

        res.json({ mensaje: "Registro eliminado de tu historial." });
    } catch {
        res.status(500).json({ error: "Error al limpiar historial." });
    }
});

module.exports = router;