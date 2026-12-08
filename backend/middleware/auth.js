const jwt = require("jsonwebtoken");
const { pool } = require("../config/db");

const ES_PRODUCCION = process.env.NODE_ENV === "production";
const JWT_SECRET = String(process.env.JWT_SECRET || (!ES_PRODUCCION ? "serof_clave_secreta_2026" : "")).trim();

if (!JWT_SECRET) {
    throw new Error("Falta definir JWT_SECRET en las variables de entorno.");
}

async function autenticarToken(req, res, next) {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;

    if (!token) {
        return res.status(401).json({ error: "Acceso denegado. Inicia sesión." });
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });
        const userId = Number(decoded.id);

        if (!Number.isInteger(userId) || userId <= 0) {
            return res.status(401).json({ error: "Token de sesión inválido." });
        }

        const q = await pool.query(
            "SELECT id, nombre, correo, tipo, suspendido, token_version FROM usuarios WHERE id = $1",
            [userId]
        );
        const user = q.rows[0];

        if (!user) {
            return res.status(401).json({ error: "La cuenta ya no existe." });
        }
        if (user.suspendido) {
            return res.status(403).json({ error: "Tu cuenta fue suspendida por reportes de moderación." });
        }

        const versionToken = decoded.token_version ?? decoded.tv;
        if (versionToken !== undefined && Number(versionToken) !== Number(user.token_version || 1)) {
            return res.status(401).json({ error: "Tu sesión expiró por seguridad. Inicia sesión nuevamente." });
        }

        req.usuario = user;
        next();
    } catch {
        return res.status(401).json({ error: "Sesión expirada o inválida." });
    }
}

module.exports = { autenticarToken, JWT_SECRET };