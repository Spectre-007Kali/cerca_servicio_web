const jwt = require("jsonwebtoken");
const { pool } = require("../config/db");

const JWT_SECRET = process.env.JWT_SECRET || "serof_clave_secreta_2026";

async function autenticarToken(req, res, next) {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;

    if (!token) {
        return res.status(401).json({ error: "Acceso denegado. Inicia sesión." });
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        const q = await pool.query(
            "SELECT id, nombre, correo, tipo, suspendido, token_version FROM usuarios WHERE id = $1",
            [decoded.id]
        );
        const user = q.rows[0];

        if (!user) {
            return res.status(401).json({ error: "La cuenta ya no existe." });
        }
        if (user.suspendido) {
            return res.status(403).json({ error: "Tu cuenta fue suspendida por reportes de moderación." });
        }
        if (decoded.tv && Number(decoded.tv) !== Number(user.token_version || 1)) {
            return res.status(401).json({ error: "Tu sesión expiró por seguridad. Inicia sesión nuevamente." });
        }

        req.usuario = user;
        next();
    } catch {
        return res.status(401).json({ error: "Sesión expirada o inválida." });
    }
}

module.exports = { autenticarToken, JWT_SECRET };