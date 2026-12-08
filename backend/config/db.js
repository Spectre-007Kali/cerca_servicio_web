const { Pool } = require("pg");

const pool = process.env.DATABASE_URL
    ? new Pool({
          connectionString: process.env.DATABASE_URL,
          ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false
      })
    : new Pool({
          host: process.env.DB_HOST || "localhost",
          port: Number(process.env.DB_PORT || 5432),
          database: process.env.DB_NAME || "serof_db",
          user: process.env.DB_USER || "postgres",
          password: String(process.env.DB_PASSWORD || "")
      });

async function inicializarBD() {
    await pool.query(`
        CREATE TABLE IF NOT EXISTS usuarios (
            id SERIAL PRIMARY KEY,
            nombre VARCHAR(120) NOT NULL,
            correo VARCHAR(150) UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            tipo VARCHAR(20) NOT NULL DEFAULT 'cliente',
            servicio VARCHAR(100) DEFAULT '',
            ubicacion TEXT DEFAULT '',
            latitud DOUBLE PRECISION,
            longitud DOUBLE PRECISION,
            maps_url TEXT DEFAULT '',
            telefono VARCHAR(20) DEFAULT '',
            descripcion TEXT DEFAULT '',
            foto_perfil TEXT DEFAULT '',
            disponible BOOLEAN DEFAULT TRUE,
            pregunta_seguridad TEXT DEFAULT '',
            respuesta_seguridad_hash TEXT DEFAULT '',
            reportes_count INTEGER DEFAULT 0,
            suspendido BOOLEAN DEFAULT FALSE,
            motivo_suspension TEXT DEFAULT '',
            token_version INTEGER DEFAULT 1,
            aceptado_terminos_en TIMESTAMPTZ,
            version_terminos VARCHAR(30) DEFAULT '',
            creado_en TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS motivo_suspension TEXT DEFAULT '';
        ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS token_version INTEGER DEFAULT 1;
        ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS aceptado_terminos_en TIMESTAMPTZ;
        ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS version_terminos VARCHAR(30) DEFAULT '';

        CREATE TABLE IF NOT EXISTS codigos_verificacion (
            id SERIAL PRIMARY KEY,
            canal VARCHAR(20) NOT NULL,
            destino VARCHAR(150) NOT NULL,
            codigo VARCHAR(10) NOT NULL,
            proposito VARCHAR(30) NOT NULL,
            expira_en BIGINT NOT NULL,
            usado BOOLEAN DEFAULT FALSE,
            creado_en TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS solicitudes (
            id SERIAL PRIMARY KEY,
            cliente_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
            profesional_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
            descripcion TEXT NOT NULL,
            fecha VARCHAR(20) NOT NULL,
            hora VARCHAR(10) NOT NULL,
            estado VARCHAR(20) NOT NULL DEFAULT 'pendiente',
            motivo_cancelacion TEXT DEFAULT '',
            confirmada_cliente BOOLEAN DEFAULT FALSE,
            oculta_cliente BOOLEAN DEFAULT FALSE,
            oculta_profesional BOOLEAN DEFAULT FALSE,
            reagendada_conteo INTEGER DEFAULT 0,
            creado_en TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        ALTER TABLE solicitudes ADD COLUMN IF NOT EXISTS reagendada_conteo INTEGER DEFAULT 0;

        CREATE TABLE IF NOT EXISTS resenas (
            id SERIAL PRIMARY KEY,
            solicitud_id INTEGER UNIQUE NOT NULL REFERENCES solicitudes(id) ON DELETE CASCADE,
            cliente_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
            profesional_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
            calificacion INTEGER NOT NULL CHECK (calificacion BETWEEN 1 AND 5),
            comentario TEXT DEFAULT '',
            creado_en TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS reportes_usuarios (
            id SERIAL PRIMARY KEY,
            reportante_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
            reportado_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
            motivo VARCHAR(120) NOT NULL,
            detalle TEXT DEFAULT '',
            resuelto BOOLEAN DEFAULT FALSE,
            creado_en TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (reportante_id, reportado_id)
        );

        CREATE TABLE IF NOT EXISTS notificaciones (
            id SERIAL PRIMARY KEY,
            usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
            titulo VARCHAR(150) NOT NULL,
            mensaje TEXT NOT NULL,
            leida BOOLEAN DEFAULT FALSE,
            creado_en TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
    `);
}

async function crearNotificacion(usuarioId, titulo, mensaje) {
    try {
        await pool.query(
            "INSERT INTO notificaciones (usuario_id, titulo, mensaje) VALUES ($1, $2, $3)",
            [usuarioId, titulo, mensaje]
        );
    } catch (err) {
        console.error("Error creando notificación:", err.message);
    }
}

module.exports = { pool, inicializarBD, crearNotificacion };