const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { OAuth2Client } = require("google-auth-library");
const { pool } = require("../config/db");
const { enviarCorreoCodigo } = require("../services/email.service");
const {
    cifrarTexto,
    limpiarTelefono10,
    esTelefonoValido10,
    esPasswordSegura
} = require("../utils/seguridad");

const router = express.Router();
const googleClientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
const googleClient = googleClientId ? new OAuth2Client(googleClientId) : null;
const ES_PRODUCCION = process.env.NODE_ENV === "production";
const BCRYPT_ROUNDS = 12;

function esCorreoValido(correo) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo) && correo.length <= 150;
}

function firmarToken(usuario) {
    return jwt.sign(
        {
            id: usuario.id,
            correo: usuario.correo,
            tipo: usuario.tipo,
            token_version: usuario.token_version || 1
        },
        process.env.JWT_SECRET,
        { expiresIn: "7d" }
    );
}

router.get("/config-publica", (_req, res) => {
    res.json({ googleClientId });
});

router.post("/solicitar-codigo", async (req, res) => {
    try {
        const destino = String(req.body.destino || "").trim().toLowerCase();
        const proposito = String(req.body.proposito || "registro").trim().slice(0, 30);

        if (!esCorreoValido(destino)) {
            return res.status(400).json({ error: "Ingresa un correo electrónico válido." });
        }

        const recienteQ = await pool.query(
            `SELECT expira_en FROM codigos_verificacion
             WHERE destino = $1 AND usado = FALSE
             ORDER BY id DESC LIMIT 1`,
            [destino]
        );
        if (recienteQ.rows.length > 0) {
            const creadoAprox = Number(recienteQ.rows[0].expira_en) - 10 * 60 * 1000;
            const segundosTranscurridos = Math.floor((Date.now() - creadoAprox) / 1000);
            if (segundosTranscurridos < 60) {
                return res.status(429).json({
                    error: `Espera ${60 - segundosTranscurridos} segundos antes de solicitar otro código.`
                });
            }
        }

        await pool.query(
            `UPDATE codigos_verificacion
             SET usado = TRUE
             WHERE destino = $1 AND usado = FALSE`,
            [destino]
        );

        const codigo = String(Math.floor(100000 + Math.random() * 900000));
        const expiraEn = Date.now() + 10 * 60 * 1000;

        await pool.query(
            `INSERT INTO codigos_verificacion (canal, destino, codigo, proposito, expira_en)
             VALUES ('email', $1, $2, $3, $4)`,
            [destino, codigo, proposito, expiraEn]
        );

        const envio = await enviarCorreoCodigo(destino, codigo);

        res.json({
            mensaje: envio.enviado
                ? "Código enviado a tu correo electrónico."
                : "Código generado (modo desarrollo local).",
            codigoDemo: !envio.enviado && !ES_PRODUCCION ? codigo : undefined
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error al generar el código de verificación." });
    }
});

router.post("/registro", async (req, res) => {
    try {
        const {
            tipo = "cliente",
            nombre = "",
            correo = "",
            codigo_verificacion = "",
            password = "",
            telefono = "",
            servicio = "",
            descripcion = "",
            ubicacion = "",
            latitud = null,
            longitud = null,
            maps_url = "",
            pregunta_seguridad = "",
            respuesta_seguridad = "",
            acepto_terminos = false
        } = req.body;

        if (!acepto_terminos) {
            return res.status(400).json({
                error: "Debes aceptar los Términos y Condiciones y el Aviso de Privacidad."
            });
        }

        const nombreLimpio = String(nombre).trim();
        const correoLimpio = String(correo).trim().toLowerCase();
        const telLimpio = limpiarTelefono10(telefono);
        const preguntaLimpia = String(pregunta_seguridad).trim().slice(0, 150);
        const respuestaLimpia = String(respuesta_seguridad).trim().toLowerCase();

        if (nombreLimpio.length < 2 || nombreLimpio.length > 100) {
            return res.status(400).json({ error: "El nombre debe tener entre 2 y 100 caracteres." });
        }
        if (!esCorreoValido(correoLimpio)) {
            return res.status(400).json({ error: "Correo electrónico inválido." });
        }
        if (!password || password.length > 128 || !esPasswordSegura(password)) {
            return res.status(400).json({
                error: "La contraseña debe tener entre 8 y 128 caracteres, incluyendo letras y números."
            });
        }
        if (!esTelefonoValido10(telLimpio)) {
            return res.status(400).json({
                error: "El teléfono WhatsApp es obligatorio y debe tener exactamente 10 dígitos."
            });
        }

        const existeQ = await pool.query("SELECT id FROM usuarios WHERE correo = $1", [correoLimpio]);
        if (existeQ.rows.length > 0) {
            return res.status(409).json({ error: "Este correo ya está registrado." });
        }

        const codQ = await pool.query(
            `SELECT id, expira_en FROM codigos_verificacion
             WHERE destino = $1 AND codigo = $2 AND usado = FALSE
             ORDER BY id DESC LIMIT 1`,
            [correoLimpio, String(codigo_verificacion).trim()]
        );

        if (codQ.rows.length === 0 || Number(codQ.rows[0].expira_en) < Date.now()) {
            return res.status(400).json({ error: "Código de verificación inválido o expirado." });
        }

        await pool.query("UPDATE codigos_verificacion SET usado = TRUE WHERE id = $1", [codQ.rows[0].id]);

        const passHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
        const respHash = respuestaLimpia
            ? await bcrypt.hash(respuestaLimpia.slice(0, 150), BCRYPT_ROUNDS)
            : "";

        const tipoFinal = tipo === "profesional" ? "profesional" : "cliente";

        const ins = await pool.query(
            `INSERT INTO usuarios (
                nombre, correo, password_hash, tipo, servicio, descripcion,
                ubicacion, latitud, longitud, maps_url, telefono,
                pregunta_seguridad, respuesta_seguridad_hash,
                aceptado_terminos_en, version_terminos
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW(), 'v2.0-2026')
             RETURNING id, nombre, correo, tipo, servicio, telefono, foto_perfil, disponible, token_version`,
            [
                nombreLimpio,
                correoLimpio,
                passHash,
                tipoFinal,
                tipoFinal === "profesional" ? String(servicio).trim().slice(0, 80) : "",
                tipoFinal === "profesional" ? String(descripcion).trim().slice(0, 500) : "",
                cifrarTexto(String(ubicacion).trim().slice(0, 250)),
                latitud !== null && latitud !== "" && !Number.isNaN(Number(latitud)) ? Number(latitud) : null,
                longitud !== null && longitud !== "" && !Number.isNaN(Number(longitud)) ? Number(longitud) : null,
                cifrarTexto(String(maps_url).trim().slice(0, 400)),
                telLimpio,
                preguntaLimpia,
                respHash
            ]
        );

        const usuario = ins.rows[0];
        const token = firmarToken(usuario);
        res.status(201).json({ token, usuario });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error al registrar la cuenta." });
    }
});

router.post("/login", async (req, res) => {
    try {
        const correo = String(req.body.correo || "").trim().toLowerCase();
        const password = String(req.body.password || "");

        if (!esCorreoValido(correo) || !password || password.length > 128) {
            return res.status(401).json({ error: "Correo o contraseña incorrectos." });
        }

        const q = await pool.query("SELECT * FROM usuarios WHERE correo = $1", [correo]);
        const u = q.rows[0];

        if (!u || !(await bcrypt.compare(password, u.password_hash))) {
            return res.status(401).json({ error: "Correo o contraseña incorrectos." });
        }

        if (u.suspendido) {
            const detalle = u.motivo_suspension
                ? ` Motivo: ${u.motivo_suspension}`
                : "";
            return res.status(403).json({
                error: `Tu cuenta se encuentra suspendida por moderación.${detalle}`
            });
        }

        const token = firmarToken(u);
        res.json({
            token,
            usuario: {
                id: u.id,
                nombre: u.nombre,
                correo: u.correo,
                tipo: u.tipo,
                servicio: u.servicio,
                telefono: u.telefono,
                foto_perfil: u.foto_perfil,
                disponible: u.disponible
            }
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error al iniciar sesión." });
    }
});

router.post("/google", async (req, res) => {
    try {
        const { credential, acepto_terminos = false } = req.body;
        let correo = "";
        let nombre = "";
        let foto = "";
        const tipoSolicitado = req.body.tipo === "profesional" ? "profesional" : "cliente";

        if (credential && googleClient) {
            const ticket = await googleClient.verifyIdToken({
                idToken: String(credential),
                audience: googleClientId
            });
            const payload = ticket.getPayload();
            if (!payload?.email_verified) {
                return res.status(401).json({ error: "El correo de Google no está verificado." });
            }
            correo = String(payload.email || "").trim().toLowerCase();
            nombre = String(payload.name || "Usuario Google").trim().slice(0, 100);
            foto = String(payload.picture || "").trim().slice(0, 400);
        } else if (!ES_PRODUCCION && !googleClient) {
            correo = String(req.body.correo || "").trim().toLowerCase();
            nombre = String(req.body.nombre || "").trim().slice(0, 100);
            if (!esCorreoValido(correo) || nombre.length < 2) {
                return res.status(400).json({ error: "Ingresa tu correo y nombre de Google." });
            }
        } else {
            return res.status(401).json({
                error: "Token de autenticación de Google inválido o no configurado en el servidor."
            });
        }

        const q = await pool.query("SELECT * FROM usuarios WHERE correo = $1", [correo]);
        let u = q.rows[0];

        if (u) {
            if (u.suspendido) {
                const detalle = u.motivo_suspension ? ` Motivo: ${u.motivo_suspension}` : "";
                return res.status(403).json({
                    error: `Tu cuenta se encuentra suspendida por moderación.${detalle}`
                });
            }
        } else {
            if (!acepto_terminos) {
                return res.status(400).json({
                    error: "Marca la casilla de Términos y Condiciones y Aviso de Privacidad para registrarte con Google."
                });
            }
            const passAleatorio = await bcrypt.hash(`google_${Date.now()}_${Math.random()}`, BCRYPT_ROUNDS);
            const ins = await pool.query(
                `INSERT INTO usuarios (
                    nombre, correo, password_hash, tipo, foto_perfil,
                    aceptado_terminos_en, version_terminos
                 )
                 VALUES ($1, $2, $3, $4, $5, NOW(), 'v2.0-2026')
                 RETURNING *`,
                [nombre, correo, passAleatorio, tipoSolicitado, foto]
            );
            u = ins.rows[0];
        }

        const token = firmarToken(u);
        res.json({
            token,
            usuario: {
                id: u.id,
                nombre: u.nombre,
                correo: u.correo,
                tipo: u.tipo,
                servicio: u.servicio,
                telefono: u.telefono,
                foto_perfil: u.foto_perfil,
                disponible: u.disponible
            }
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "No se pudo completar el acceso con Google." });
    }
});

router.post("/pregunta-seguridad", async (req, res) => {
    try {
        const correo = String(req.body.correo || "").trim().toLowerCase();
        if (!esCorreoValido(correo)) {
            return res.status(400).json({ error: "Ingresa un correo electrónico válido." });
        }

        const q = await pool.query(
            "SELECT pregunta_seguridad FROM usuarios WHERE correo = $1",
            [correo]
        );
        if (!q.rows[0]?.pregunta_seguridad) {
            return res.status(400).json({
                error: "No es posible recuperar esta cuenta mediante pregunta de seguridad."
            });
        }
        res.json({ pregunta: q.rows[0].pregunta_seguridad });
    } catch {
        res.status(500).json({ error: "Error al consultar la pregunta de seguridad." });
    }
});

router.post("/restablecer-password", async (req, res) => {
    try {
        const correo = String(req.body.correo || "").trim().toLowerCase();
        const respuesta = String(req.body.respuesta || "").trim().toLowerCase();
        const nueva = String(req.body.nueva_password || "");

        if (!esCorreoValido(correo) || !respuesta || respuesta.length > 150) {
            return res.status(400).json({ error: "Datos de recuperación inválidos." });
        }

        if (!nueva || nueva.length > 128 || !esPasswordSegura(nueva)) {
            return res.status(400).json({
                error: "La nueva contraseña debe tener entre 8 y 128 caracteres, letras y números."
            });
        }

        const q = await pool.query("SELECT * FROM usuarios WHERE correo = $1", [correo]);
        const u = q.rows[0];
        if (!u || !u.respuesta_seguridad_hash) {
            return res.status(400).json({ error: "No se pudo validar la recuperación de la cuenta." });
        }

        const valida = await bcrypt.compare(respuesta, u.respuesta_seguridad_hash);
        if (!valida) {
            return res.status(401).json({ error: "La respuesta de seguridad no coincide." });
        }

        const nuevoHash = await bcrypt.hash(nueva, BCRYPT_ROUNDS);
        await pool.query(
            `UPDATE usuarios
             SET password_hash = $1,
                 token_version = COALESCE(token_version, 1) + 1
             WHERE id = $2`,
            [nuevoHash, u.id]
        );

        res.json({ mensaje: "Contraseña actualizada correctamente. Ya puedes iniciar sesión." });
    } catch {
        res.status(500).json({ error: "Error al restablecer la contraseña." });
    }
});

module.exports = router;