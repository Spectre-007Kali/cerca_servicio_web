require("dotenv").config();
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");
const fs = require("fs");

const { pool, inicializarBD } = require("./config/db");
const authRoutes = require("./routes/auth.routes");
const usuariosRoutes = require("./routes/usuarios.routes");
const solicitudesRoutes = require("./routes/solicitudes.routes");
const extrasRoutes = require("./routes/extras.routes");
const adminRoutes = require("./routes/admin.routes");

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.set("trust proxy", 1);

app.use(
    helmet({
        contentSecurityPolicy: false,
        crossOriginEmbedderPolicy: false
    })
);

const origenesPermitidos = String(process.env.CORS_ORIGIN || "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

app.use(
    cors({
        origin: (origin, callback) => {
            if (!origin || origenesPermitidos.includes(origin)) {
                return callback(null, true);
            }
            if (process.env.NODE_ENV !== "production" && origenesPermitidos.length === 0) {
                return callback(null, true);
            }
            return callback(new Error("Origen no permitido por política CORS"));
        },
        credentials: true
    })
);

app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true, limit: "2mb" }));

const apiGeneralLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Demasiadas solicitudes. Espera un momento." }
});

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Demasiados intentos de acceso. Intenta de nuevo en 15 minutos." }
});

const adminLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Demasiados intentos en el módulo administrativo." }
});

app.use("/api", apiGeneralLimiter);

const uploadsDir = path.join(__dirname, "..", "uploads");
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}
app.use("/uploads", express.static(uploadsDir));

const frontendDir = path.join(__dirname, "..", "frontend");
app.use(express.static(frontendDir));

app.get("/api/health", async (_req, res) => {
    try {
        await pool.query("SELECT 1");
        res.json({ status: "ok", servicio: "SEROF API", db: "conectada" });
    } catch {
        res.status(500).json({ status: "error", servicio: "SEROF API", db: "desconectada" });
    }
});

app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/usuarios", usuariosRoutes);
app.use("/api/solicitudes", solicitudesRoutes);
app.use("/api", extrasRoutes);
app.use("/api/admin", adminLimiter, adminRoutes);

app.get("*", (_req, res) => {
    res.sendFile(path.join(frontendDir, "index.html"));
});

app.use((err, _req, res, _next) => {
    if (err && err.message === "Origen no permitido por política CORS") {
        return res.status(403).json({ error: err.message });
    }
    console.error("Error no controlado:", err);
    return res.status(500).json({ error: "Error interno del servidor." });
});

inicializarBD()
    .then(() => {
        app.listen(PORT, () => {
            console.log(`Servidor SEROF activo en http://localhost:${PORT}`);
        });
    })
    .catch((err) => {
        console.error("Error fatal al conectar PostgreSQL:", err);
        process.exit(1);
    });